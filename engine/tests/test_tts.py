"""Offline tests for Kokoro-82M ONNX TTS phonemizer, engine, downloader, cache, and API."""

from __future__ import annotations

import hashlib
import inspect
import io
import secrets
import time
import unicodedata
import wave
from dataclasses import replace
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig, TtsConfig
from toeic_grader.tts import kokoro
from toeic_grader.tts.kokoro import (
    MAX_TTS_CHARS,
    SAMPLE_RATE,
    VARIANTS,
    VOICES,
    TtsEngine,
    TtsError,
    TtsUnavailable,
)
from toeic_grader.tts.phonemize import KOKORO_VOCAB, chunk_phonemes, phonemize, text_to_ids
from toeic_grader.web.api import TtsDownloadBody
from toeic_grader.web.server import create_app


class _FakeInput:
    def __init__(self, name: str, typ: str) -> None:
        self.name = name
        self.type = typ


class _FakeSession:
    def __init__(
        self, *, tokens_name: str = "input_ids", speed_type: str = "tensor(float)"
    ) -> None:
        self.tokens_name = tokens_name
        self.speed_type = speed_type
        self.calls: list[dict[str, Any]] = []

    def get_inputs(self) -> list[_FakeInput]:
        return [
            _FakeInput(self.tokens_name, "tensor(int64)"),
            _FakeInput("style", "tensor(float)"),
            _FakeInput("speed", self.speed_type),
        ]

    def run(self, _outputs: Any, feed: dict[str, Any]) -> list[np.ndarray]:
        self.calls.append(feed)
        n = max(1, int(feed[self.tokens_name].shape[1]))
        t = np.linspace(0, 0.08, SAMPLE_RATE // 10, dtype=np.float32)
        wave_out = 0.25 * np.sin(2 * np.pi * 220.0 * t + n * 0.01)
        return [wave_out.astype(np.float32)]


def _install_fake_model(
    cfg: AppConfig, variant: str = "int8", voice_ids: tuple[str, ...] = ("af_heart", "bf_emma")
) -> Path:
    folder = cfg.paths.data_dir / "models" / "kokoro-82m-v1"
    vdir = folder / "voices"
    vdir.mkdir(parents=True, exist_ok=True)
    art = VARIANTS[variant]
    (folder / art.filename).write_bytes(b"\x00" * 16)
    for vid in voice_ids:
        vec = np.full((510, 256), 0.05, dtype=np.float32)
        vec.tofile(vdir / f"{vid}.bin")
    return folder


def _install_verified_artifacts(
    monkeypatch: pytest.MonkeyPatch,
    cfg: AppConfig,
    variant: str = "int8",
) -> Path:
    folder = _install_fake_model(cfg, variant=variant, voice_ids=tuple(VOICES.keys()))
    monkeypatch.setattr("toeic_grader.tts.kokoro._verify_file", lambda p, *_a: p.is_file())
    orig = VARIANTS[variant]
    monkeypatch.setitem(
        VARIANTS,
        variant,
        type(orig)(
            variant=orig.variant,
            label=orig.label,
            filename=orig.filename,
            repo_path=orig.repo_path,
            size=(folder / orig.filename).stat().st_size,
            sha256=orig.sha256,
        ),
    )
    for vid, vart in list(VOICES.items()):
        sz = (folder / "voices" / f"{vid}.bin").stat().st_size
        monkeypatch.setitem(
            VOICES,
            vid,
            type(vart)(
                voice_id=vart.voice_id,
                label=vart.label,
                accent=vart.accent,
                gender=vart.gender,
                repo_path=vart.repo_path,
                size=sz,
                sha256=vart.sha256,
            ),
        )
    return folder


def test_phonemize_maps_english_and_numbers_into_kokoro_vocab() -> None:
    us = phonemize("Please review the itinerary for $45.50 at 15% off on May 3rd, 2026.")
    uk = phonemize("Go home by car and check the schedule.", british=True)
    assert us and uk
    assert "Q" in uk  # British goat vowel in "go" / "home"
    assert "O" in phonemize("Go home.", british=False)
    for txt in (us, uk, phonemize("supercalifragilistic fallback-word")):
        for ch in txt:
            assert ch in KOKORO_VOCAB and ch != "$"
    ids = text_to_ids("The quarterly report is ready.")
    assert ids and all(0 < i <= 177 for i in ids)


def test_chunk_phonemes_respects_max_tokens_for_long_text() -> None:
    long_text = " ".join(
        f"Sentence number {i}: please confirm the shipping schedule before Friday."
        for i in range(40)
    )
    chunks = chunk_phonemes(long_text, max_tokens=200)
    assert len(chunks) >= 2
    assert all(0 < len(c) <= 200 for c in chunks)


def test_tts_engine_synthesizes_wav_caches_and_unloads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    fake_sess = _FakeSession(tokens_name="tokens", speed_type="tensor(int32)")
    eng = TtsEngine(cfg, unload_after_idle_s=60.0, session_factory=lambda _p: fake_sess)

    st = eng.status()
    assert st["state"] == "ready"
    assert st["variant"] == "int8"

    wav1 = eng.synthesize("Please check the itinerary.", accent="us", speed=0.8)
    assert len(fake_sess.calls) == 1
    assert "tokens" in fake_sess.calls[0]
    assert fake_sess.calls[0]["tokens"][0][0] == 0 and fake_sess.calls[0]["tokens"][0][-1] == 0
    assert fake_sess.calls[0]["speed"].dtype == np.int32

    with wave.open(io.BytesIO(wav1), "rb") as wf:
        assert (wf.getnchannels(), wf.getsampwidth(), wf.getframerate()) == (1, 2, SAMPLE_RATE)
        assert wf.getnframes() > 0

    # Disk cache hit avoids invoking ONNX session again.
    wav2 = eng.synthesize("Please check the itinerary.", accent="us", speed=0.8)
    assert wav1 == wav2
    assert len(fake_sess.calls) == 1
    assert eng.status()["cache"]["files"] == 1

    eng.unload()
    assert eng._session is None


def test_tts_downloader_verifies_sha256_and_handles_corrupt_or_cancel(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    payloads: dict[str, bytes] = {}
    model_bytes = b"fake-onnx-int8-payload" * 16
    model_sha = hashlib.sha256(model_bytes).hexdigest()
    orig = VARIANTS["int8"]
    monkeypatch.setitem(
        VARIANTS,
        "int8",
        type(orig)(
            variant="int8",
            label=orig.label,
            filename=orig.filename,
            repo_path=orig.repo_path,
            size=len(model_bytes),
            sha256=model_sha,
        ),
    )
    payloads[orig.repo_path] = model_bytes

    for vid, vart in list(VOICES.items()):
        vb = np.full((510, 256), 0.1, dtype=np.float32).tobytes()
        monkeypatch.setitem(
            VOICES,
            vid,
            type(vart)(
                voice_id=vart.voice_id,
                label=vart.label,
                accent=vart.accent,
                gender=vart.gender,
                repo_path=vart.repo_path,
                size=len(vb),
                sha256=hashlib.sha256(vb).hexdigest(),
            ),
        )
        payloads[vart.repo_path] = vb

    class _FakeResp(io.BytesIO):
        def __enter__(self) -> _FakeResp:
            return self

        def __exit__(self, *_a: Any) -> None:
            self.close()

    def opener(url: str, timeout: float = 30.0) -> _FakeResp:
        for repo_path, data in payloads.items():
            if url.endswith(repo_path):
                return _FakeResp(data)
        raise AssertionError(f"unexpected URL: {url}")

    eng = TtsEngine(cfg, url_opener=opener)
    eng.start_download("int8")
    assert eng._dl_thread is not None
    eng._dl_thread.join(timeout=5.0)
    st = eng.status()
    assert st["state"] == "ready"
    assert st["download"]["running"] is False

    # Corrupt SHA-256 must be rejected and leave no .part files.
    eng.delete_model()
    assert eng.status()["state"] == "missing"
    payloads[orig.repo_path] = b"x" * len(model_bytes)  # full length, wrong content
    eng.start_download("int8")
    assert eng._dl_thread is not None
    eng._dl_thread.join(timeout=5.0)
    st_bad = eng.status()
    assert st_bad["state"] == "error"
    assert "SHA-256" in st_bad["message"]
    assert not list((cfg.paths.data_dir / "models" / "kokoro-82m-v1").glob("*.part"))


def test_tts_missing_model_raises_unavailable(tmp_path: Path) -> None:
    cfg = AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        tts=TtsConfig(enabled=True),
    )
    eng = TtsEngine(cfg)
    assert eng.status()["state"] == "missing"
    with pytest.raises(TtsUnavailable):
        eng.synthesize("Hello")


def test_tts_routes_enforce_engine_key_and_return_wav(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    fake_sess = _FakeSession()
    tts = TtsEngine(cfg, session_factory=lambda _p: fake_sess)
    key = secrets.token_urlsafe(32)
    client = TestClient(
        create_app(cfg, fake_transcriber(), engine_key=key, tts_engine=tts),
        base_url="http://127.0.0.1:8765",
    )
    headers = {"X-Engine-Key": key}

    # Key required
    assert client.get("/api/tts/status").status_code == 401
    assert client.post("/api/tts", json={"text": "hello"}).status_code == 401

    st = client.get("/api/tts/status", headers=headers)
    assert st.status_code == 200
    assert st.json()["state"] == "ready"

    res = client.post("/api/tts", headers=headers, json={"text": "Good morning.", "accent": "uk"})
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("audio/wav")
    assert res.content[:4] == b"RIFF"

    too_long = client.post("/api/tts", headers=headers, json={"text": "a" * (MAX_TTS_CHARS + 1)})
    assert too_long.status_code == 422

    # Busy delete returns 409
    with tts._dl_lock:
        tts._dl_state["running"] = True
    try:
        assert client.delete("/api/tts/model", headers=headers).status_code == 409
    finally:
        with tts._dl_lock:
            tts._dl_state["running"] = False

    # Default variant is q8f16; the others can still be asked for by name
    assert TtsDownloadBody().variant == "q8f16"
    assert inspect.signature(TtsEngine.start_download).parameters["variant"].default == "q8f16"
    for variant in ("fp16", "int8"):
        assert TtsDownloadBody(variant=variant).variant == variant

    # Cancel and delete work cleanly
    assert client.post("/api/tts/download/cancel", headers=headers).status_code == 200
    deleted = client.delete("/api/tts/model", headers=headers)
    assert deleted.status_code == 200
    assert deleted.json()["state"] == "missing"
    assert time.monotonic() > 0


# ---------- v8-1 Giọng đọc nhanh ----------


def test_tts_warmup_loads_model_and_status_reports_warm(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    fake_sess = _FakeSession()
    eng = TtsEngine(cfg, session_factory=lambda _p: fake_sess)
    assert eng.status()["warm"] is False
    assert eng.warmup(accent="uk") is True
    assert eng.status()["warm"] is True
    assert len(fake_sess.calls) == 1, (
        "one tiny synthesis so the first real click skips the cold start"
    )
    # Warm-up writes nothing to the learner's cache.
    assert eng.status()["cache"]["files"] == 0
    eng.unload()
    assert eng.status()["warm"] is False


def test_tts_warmup_never_raises_and_skips_without_model(tmp_path: Path) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    eng = TtsEngine(cfg, session_factory=lambda _p: _FakeSession())
    assert eng.warmup() is False
    assert eng.warmup_in_background() is False


def test_tts_warmup_in_background_runs_once_at_a_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import threading

    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    gate = threading.Event()
    fake_sess = _FakeSession()

    def slow_factory(_p: Path) -> _FakeSession:
        gate.wait(5)
        return fake_sess

    eng = TtsEngine(cfg, session_factory=slow_factory)
    assert eng.warmup_in_background() is True
    assert eng.warmup_in_background() is False, (
        "a second call while loading does not start another thread"
    )
    gate.set()
    assert eng._warm_thread is not None
    eng._warm_thread.join(5)
    assert eng.status()["warm"] is True


def test_tts_hashes_model_once_until_file_changes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    folder = _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    checked: list[str] = []

    def counting_verify(p: Path, *_a: Any) -> bool:
        checked.append(p.name)
        return p.is_file()

    monkeypatch.setattr("toeic_grader.tts.kokoro._verify_file", counting_verify)
    eng = TtsEngine(cfg, session_factory=lambda _p: _FakeSession())
    eng.synthesize("First sentence.", accent="us")
    first = len(checked)
    assert first >= 2  # model + voice
    # Reload after unload (idle timeout) no longer re-hashes 80-160 MB of model.
    eng.unload()
    eng.synthesize("Second sentence.", accent="us")
    assert len(checked) == first
    # A changed file is checked again.
    model = folder / VARIANTS["int8"].filename
    before = model.stat()
    model.write_bytes(b"\x01" * 16)
    # Coarse file-system clocks may keep the same mtime: move it on explicitly.
    import os

    os.utime(model, ns=(before.st_atime_ns, before.st_mtime_ns + 2_000_000_000))
    eng.unload()
    eng.synthesize("Third sentence.", accent="us")
    assert len(checked) == first + 1


def test_tts_disk_cache_hit_skips_phonemizer(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    eng = TtsEngine(cfg, session_factory=lambda _p: _FakeSession())
    wav1 = eng.synthesize("The invoice is attached.", accent="us")

    def boom(*_a: Any, **_k: Any) -> Any:
        raise AssertionError("phonemizer should not run on a cache hit")

    monkeypatch.setattr("toeic_grader.tts.kokoro.chunk_phonemes", boom)
    assert eng.synthesize("The invoice is attached.", accent="us") == wav1


def test_tts_onnx_threads_are_capped() -> None:
    from toeic_grader.tts.kokoro import ONNX_MAX_THREADS, _onnx_threads

    assert 1 <= _onnx_threads() <= ONNX_MAX_THREADS


def test_tts_warmup_route_needs_key_and_validates_body(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    tts = TtsEngine(cfg, session_factory=lambda _p: _FakeSession())
    key = secrets.token_urlsafe(32)
    client = TestClient(
        create_app(cfg, fake_transcriber(), engine_key=key, tts_engine=tts),
        base_url="http://127.0.0.1:8765",
    )
    headers = {"X-Engine-Key": key}
    assert client.post("/api/tts/warmup", json={}).status_code == 401
    assert client.post("/api/tts/warmup", headers=headers, json={"accent": "fr"}).status_code == 422
    res = client.post("/api/tts/warmup", headers=headers, json={"accent": "uk", "voice": "bf_emma"})
    assert res.status_code == 200
    assert res.json()["started"] in (True, False)
    if tts._warm_thread is not None:
        tts._warm_thread.join(5)
    assert tts.status()["warm"] is True


# ---------- Giọng nam câm: model fp16 trả NaN (2026-12-18) ----------


class _NanSession(_FakeSession):
    """Returns NaN for every speed listed in `bad`, like the fp16 model on a few inputs."""

    def __init__(self, bad: set[float]) -> None:
        super().__init__()
        self.bad = bad

    def run(self, outputs: Any, feed: dict[str, Any]) -> list[np.ndarray]:
        out = super().run(outputs, feed)[0]
        if round(float(feed["speed"][0]), 2) in self.bad:
            out = np.full_like(out, np.nan)
        return [out]


def test_tts_nan_chunk_is_retried_at_a_nearby_speed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="fp16")
    sess = _NanSession({0.8})
    eng = TtsEngine(cfg, session_factory=lambda _p: sess)
    wav = eng.synthesize("invoice", voice="bm_george", speed=0.8)
    with wave.open(io.BytesIO(wav)) as w:
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    assert np.abs(pcm).max() > 0, "the learner hears the word, not silence"
    speeds = [round(float(c["speed"][0]), 2) for c in sess.calls]
    assert speeds == [0.8, 0.82]


def test_tts_all_nan_refuses_and_caches_nothing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant="fp16")
    sess = _NanSession({0.76, 0.78, 0.8, 0.82, 0.84, 0.86})
    eng = TtsEngine(cfg, session_factory=lambda _p: sess)
    with pytest.raises(TtsError):
        eng.synthesize("invoice", voice="am_michael", speed=0.8)
    assert eng.status()["cache"]["files"] == 0, "silence must never be cached"


def test_tts_session_options_avoid_enable_all() -> None:
    import onnxruntime as ort

    from toeic_grader.tts.kokoro import _session_options, optimized_model_name

    opts = _session_options(ort)
    assert opts.graph_optimization_level == ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    # Graphs saved at ORT_ENABLE_ALL by older versions have another name, so they are not reused.
    assert "-ext-" in optimized_model_name(VARIANTS["fp16"], "1.2.3")


# ---------- Từ vay mượn có dấu + biến thể q8f16 (2027-01-01) ----------


LOANWORDS = (
    "résumé",
    "résumés",
    "resumé",
    "café",
    "cafés",
    "entrée",
    "entrées",
    "naïve",
    "fiancé",
    "fiancée",
    "cliché",
    "clichés",
    "façade",
    "façades",
    "attaché",
    "attachés",
)


@pytest.mark.parametrize("british", [False, True])
def test_resume_with_accents_is_read_as_the_noun(british: bool) -> None:
    noun = phonemize("résumé", british=british)
    assert noun == ("ɹˈɛzjʊmˌA" if british else "ɹˈɛzəmˌA")
    assert noun != phonemize("resume", british=british)
    for spelling in (unicodedata.normalize("NFD", "résumé"), "Résumé", "RÉSUMÉ", "resumé"):
        assert phonemize(spelling, british=british) == noun, ascii(spelling)


@pytest.mark.parametrize("british", [False, True])
@pytest.mark.parametrize("word", LOANWORDS)
def test_loanwords_are_read_as_one_word(word: str, british: bool) -> None:
    out = phonemize(word, british=british)
    assert out and " " not in out, f"{word} bị chẻ vụn: {out!r}"
    assert all(ch in KOKORO_VOCAB for ch in out)
    assert phonemize(unicodedata.normalize("NFD", word), british=british) == out
    assert phonemize(word.upper(), british=british) == out, "chữ hoa có dấu không phải viết tắt"


def test_accented_possessive_and_unknown_accented_words_stay_whole() -> None:
    assert phonemize("résumé's") == phonemize("résumé’s") == phonemize("résumé") + "z"
    # Words missing from the hand table lose the accent, then go through CMUdict.
    assert phonemize("jalapeño") == phonemize("jalapeno")
    assert phonemize("Zoë") == phonemize("zoe")
    assert phonemize("Send your résumé to the café.") == ("sˈɛnd jˈɔɹ ɹˈɛzəmˌA tˈu ðə kæfˈA.")


def test_vietnamese_text_does_not_break_the_phonemizer() -> None:
    for text in ("từ điển", unicodedata.normalize("NFD", "từ điển")):
        out = phonemize(text)
        assert all(ch in KOKORO_VOCAB for ch in out)
    assert phonemize("Open the từ điển app.")


def test_q8f16_variant_is_pinned_and_accepted_by_the_api() -> None:
    art = VARIANTS["q8f16"]
    assert (art.filename, art.repo_path) == ("model_q8f16.onnx", "onnx/model_q8f16.onnx")
    assert art.size == 86033585
    assert art.sha256 == "04c658aec1b6008857c2ad10f8c589d4180d0ec427e7e6118ceb487e215c3cd0"
    assert len(art.sha256) == 64
    assert kokoro.CACHE_TAG == "v4"
    assert TtsDownloadBody(variant="q8f16").variant == "q8f16"
    with pytest.raises(ValueError):
        TtsDownloadBody(variant="q4")


@pytest.mark.parametrize("variant", ["int8", "fp16", "q8f16"])
def test_each_installed_variant_is_ready_and_speaks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, variant: str
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    _install_verified_artifacts(monkeypatch, cfg, variant=variant)
    eng = TtsEngine(cfg, unload_after_idle_s=0, session_factory=lambda _p: _FakeSession())
    st = eng.status()
    assert (st["state"], st["variant"]) == ("ready", variant)
    assert {v["id"] for v in st["variants"]} == {"int8", "fp16", "q8f16"}
    assert eng.synthesize("Good morning.")[:4] == b"RIFF"
    assert eng.delete_model()["state"] == "missing"


def test_downloading_q8f16_replaces_the_older_model(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    folder = _install_verified_artifacts(monkeypatch, cfg, variant="fp16")
    payload = b"fake-onnx-q8f16-payload" * 16
    art = replace(VARIANTS["q8f16"], size=len(payload), sha256=hashlib.sha256(payload).hexdigest())
    monkeypatch.setitem(VARIANTS, "q8f16", art)

    def opener(url: str, timeout: float = 30.0) -> io.BytesIO:
        assert url.endswith(art.repo_path), "giọng đã có sẵn thì không tải lại"
        return io.BytesIO(payload)

    eng = TtsEngine(cfg, url_opener=opener, session_factory=lambda _p: _FakeSession())
    try:
        eng.start_download("q8f16")
        assert eng._dl_thread is not None
        eng._dl_thread.join(timeout=10.0)
        assert eng.status()["variant"] == "q8f16"
        assert sorted(p.name for p in folder.glob("*.onnx")) == ["model_q8f16.onnx"]
    finally:
        eng.unload()
