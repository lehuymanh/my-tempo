"""Nhịp 1 Chặng 2 v8: bộ test ĐỎ cho phần Python của "Phát âm Từ vựng".

- `tts/kokoro.py`: cache SHA-256 theo `(variant, voice_id)` (đổi US <-> UK không băm lại ONNX),
  cache bị xoá khi `unload()` / `delete_model()`, session factory đặt `intra_op_num_threads`,
  `_download_worker` làm ấm model sau khi tải (an toàn khi lỗi).
- `tts/phonemize.py`: số thứ tự >= 21 và chữ hoa (`21st`, `3RD`), viết tắt (`KPI`, `FAQ`...).
- `POST /api/pronunciation/check-word` (multipart: `word` + `audio` WAV 16 kHz mono):
  engine key / Origin, kiểm tra đầu vào, trần 413, kết quả theo từng âm vị khi có model 5-PA,
  `status: "phoneme_model_missing"` khi chưa có model. 0 gọi mạng ngoài.

Hợp đồng bộ máy âm vị trong test: `app.state.analysis.analyzer.phones` (và/hoặc `app.state.phones`)
là một `PhoneEngine` (hoặc đối tượng có `available()`, `problem`, `logits(audio)`).
"""

from __future__ import annotations

import http.client
import os
import re
import secrets
import socket
import sys
import types
import urllib.request
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from audio_synth import to_wav_bytes, voice_like
from helpers import fake_transcriber
from test_gop import fake_logits
from test_tts import (
    _FakeSession,
    _install_fake_model,
    _install_verified_artifacts,
)
from toeic_grader.config import AppConfig, PathsConfig, PronunciationConfig
from toeic_grader.tts import kokoro
from toeic_grader.tts.kokoro import VARIANTS, VOICES, TtsEngine
from toeic_grader.tts.phonemize import phonemize
from toeic_grader.web.routes.common import MAX_UPLOAD_BYTES
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
VIETNAMESE = re.compile(
    r"[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]", re.IGNORECASE
)


def _config(tmp_path: Path, **pron: Any) -> AppConfig:
    return AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        pronunciation=PronunciationConfig(**pron),
    )


# ---------------------------------------------------------------------------------------------
# kokoro.py: cache SHA-256 theo (variant, voice_id)
# ---------------------------------------------------------------------------------------------


def _counting_verify(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    seen: list[str] = []

    def verify(path: Path, *_a: Any) -> bool:
        seen.append(path.name)
        return path.is_file()

    monkeypatch.setattr("toeic_grader.tts.kokoro._verify_file", verify)
    return seen


def test_switching_us_uk_does_not_rehash_the_onnx_model(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _config(tmp_path)
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    seen = _counting_verify(monkeypatch)
    eng = TtsEngine(cfg, unload_after_idle_s=600.0, session_factory=lambda _p: _FakeSession())
    try:
        sentences = [
            ("Open the window please.", "af_heart"),  # US
            ("Close the door quietly.", "bf_emma"),  # UK
            ("Review the quarterly report.", "af_heart"),  # US
            ("Confirm the shipping schedule.", "bf_emma"),  # UK
            ("Sign the final agreement.", "af_heart"),  # US
        ]
        for text, voice in sentences:
            eng.synthesize(text, voice=voice)
        model = VARIANTS["int8"].filename
        assert seen.count(model) == 1, f"model ONNX bị băm {seen.count(model)} lần: {seen}"
        assert seen.count("af_heart.bin") == 1
        assert seen.count("bf_emma.bin") == 1
    finally:
        eng.unload()


def test_verification_cache_survives_unload_but_not_a_changed_or_deleted_model(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _config(tmp_path)
    _install_verified_artifacts(monkeypatch, cfg, variant="int8")
    seen = _counting_verify(monkeypatch)
    eng = TtsEngine(cfg, unload_after_idle_s=600.0, session_factory=lambda _p: _FakeSession())
    model = VARIANTS["int8"].filename
    try:
        eng.synthesize("First sentence for the cache.", voice="af_heart")
        eng.synthesize("Second sentence for the cache.", voice="bf_emma")
        assert seen.count(model) == 1

        # 2.7.2: nhả model khi rảnh không băm lại 80-160 MB; chỉ băm lại khi tệp trên đĩa đổi.
        eng.unload()
        eng.synthesize("Third sentence after unload.", voice="af_heart")
        assert seen.count(model) == 1, "sau unload() không băm lại model chưa đổi"
        assert seen.count("af_heart.bin") == 1

        model_file = eng.folder / model
        st = model_file.stat()
        os.utime(model_file, ns=(st.st_atime_ns, st.st_mtime_ns + 1_000_000_000))
        eng.unload()
        eng.synthesize("Another sentence after the file changed.", voice="af_heart")
        assert seen.count(model) == 2, "tệp model đổi trên đĩa thì phải xác minh lại"

        eng.delete_model()
        assert eng.status()["state"] == "missing"
        _install_fake_model(cfg, variant="int8", voice_ids=tuple(VOICES.keys()))
        eng.synthesize("Fourth sentence after delete.", voice="af_heart")
        assert seen.count(model) == 3, "sau delete_model() phải xác minh lại model"
    finally:
        eng.unload()


# ---------------------------------------------------------------------------------------------
# kokoro.py: session factory + warm-up sau khi tải
# ---------------------------------------------------------------------------------------------


def test_default_session_factory_sets_reasonable_intra_op_threads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: dict[str, Any] = {}

    class _Options:
        def add_session_config_entry(self, _key: str, _value: str) -> None:
            pass

    class _Level:
        ORT_ENABLE_EXTENDED = "extended"  # 2.7.2: not ORT_ENABLE_ALL (NaN with the fp16 model)

    class _Session:
        def __init__(self, path: str, sess_options: Any = None, providers: Any = None) -> None:
            captured["options"] = sess_options
            captured["providers"] = providers

    fake_ort = types.SimpleNamespace(
        SessionOptions=_Options, GraphOptimizationLevel=_Level, InferenceSession=_Session
    )
    monkeypatch.setitem(sys.modules, "onnxruntime", fake_ort)
    kokoro._default_session_factory(tmp_path / "model.onnx")

    threads = getattr(captured["options"], "intra_op_num_threads", None)
    assert isinstance(threads, int), "phải đặt intra_op_num_threads cho session ONNX"
    assert 1 <= threads <= max(1, os.cpu_count() or 1)
    assert captured["options"].graph_optimization_level == "extended"
    assert captured["providers"] == ["CPUExecutionProvider"]


def _downloadable(monkeypatch: pytest.MonkeyPatch) -> Any:
    """Thay VARIANTS/VOICES bằng nội dung nhỏ có SHA-256 thật; trả về url_opener giả (offline)."""
    import hashlib
    import io

    import numpy as np

    payloads: dict[str, bytes] = {}
    model_bytes = b"fake-onnx-int8-payload" * 16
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
            sha256=hashlib.sha256(model_bytes).hexdigest(),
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

    class _Resp(io.BytesIO):
        def __enter__(self) -> _Resp:
            return self

        def __exit__(self, *_a: Any) -> None:
            self.close()

    def opener(url: str, timeout: float = 30.0) -> _Resp:
        for repo_path, data in payloads.items():
            if url.endswith(repo_path):
                return _Resp(data)
        raise AssertionError(f"unexpected URL: {url}")

    return opener


def test_download_worker_warms_up_the_model_after_download(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _config(tmp_path)
    opener = _downloadable(monkeypatch)
    fake = _FakeSession()
    eng = TtsEngine(cfg, url_opener=opener, session_factory=lambda _p: fake)
    try:
        eng.start_download("int8")
        assert eng._dl_thread is not None
        eng._dl_thread.join(timeout=10.0)
        st = eng.status()
        assert st["state"] == "ready"
        assert st["download"]["running"] is False
        assert fake.calls, "phải chạy 1 lần suy luận thử (warm-up) ngay sau khi tải xong"
    finally:
        eng.unload()


def test_warm_up_failure_never_breaks_a_finished_download(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _config(tmp_path)
    opener = _downloadable(monkeypatch)

    def broken(_path: Path) -> Any:
        raise RuntimeError("onnxruntime không khởi tạo được")

    eng = TtsEngine(cfg, url_opener=opener, session_factory=broken)
    try:
        eng.start_download("int8")
        assert eng._dl_thread is not None
        eng._dl_thread.join(timeout=10.0)
        st = eng.status()
        assert st["state"] == "ready"
        assert st["download"]["running"] is False
        assert not st["download"]["error"]
    finally:
        eng.unload()


# ---------------------------------------------------------------------------------------------
# phonemize.py
# ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("digits", "spelled"),
    [
        ("21st", "twenty first"),
        ("22nd", "twenty second"),
        ("23rd", "twenty third"),
        ("31st", "thirty first"),
        ("101st", "one hundred first"),
        ("112th", "one hundred twelfth"),
        ("3RD", "third"),
        ("3rd", "third"),
        ("21ST", "twenty first"),
        ("2ND", "second"),
        ("1st", "first"),
        ("12th", "twelfth"),
        ("20th", "twentieth"),
    ],
)
def test_ordinals_are_read_like_their_spelled_out_form(digits: str, spelled: str) -> None:
    assert phonemize(digits) == phonemize(spelled)
    assert phonemize(digits) != phonemize("twenty oneth"), "không còn đọc 'twenty oneth'"


@pytest.mark.parametrize("digits", ["21st", "22nd", "23rd", "31st", "101st"])
def test_compound_ordinals_do_not_end_in_a_cardinal(digits: str) -> None:
    for bad in (
        "twenty oneth",
        "twenty twoth",
        "twenty threeth",
        "thirty oneth",
        "one hundred oneth",
    ):
        assert phonemize(digits) != phonemize(bad)


@pytest.mark.parametrize(("acronym", "letters"), [("KPI", "K P I"), ("FAQ", "F A Q")])
def test_short_uppercase_acronyms_are_spelled_letter_by_letter(acronym: str, letters: str) -> None:
    assert phonemize(acronym) == phonemize(letters)
    assert phonemize(acronym) != phonemize(acronym.lower())


@pytest.mark.parametrize("acronym", ["CEO", "HR", "KPI", "FAQ"])
def test_acronyms_are_spoken_as_several_syllables(acronym: str) -> None:
    out = phonemize(acronym)
    assert out and out.count("ˈ") + out.count("ˌ") >= 2, f"{acronym} phải đánh vần: {out!r}"


@pytest.mark.parametrize("word", ["go", "in", "the", "at", "it", "am", "and", "for", "not", "all"])
def test_common_words_keep_their_normal_reading_in_any_case(word: str) -> None:
    assert phonemize(word.upper()) == phonemize(word)
    assert phonemize(word.title()) == phonemize(word)


def test_acronym_in_a_sentence_does_not_change_the_other_words() -> None:
    plain = phonemize("Please send the report to the")
    mixed = phonemize("Please send the report to the KPI")
    assert mixed.startswith(plain)
    assert mixed != plain


# ---------------------------------------------------------------------------------------------
# POST /api/pronunciation/check-word
# ---------------------------------------------------------------------------------------------


class _FakePhoneEngine:
    """Thay PhoneEngine: model đã 'hiệu chỉnh', logits tổng hợp (không tải model thật)."""

    problem = None

    def __init__(self, spoken: list[tuple[str, int]]) -> None:
        self.spoken = spoken
        self.logit_calls = 0

    def available(self) -> bool:
        return True

    def logits(self, audio: Any) -> Any:
        self.logit_calls += 1
        return fake_logits(self.spoken)


@pytest.fixture
def no_network(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Mọi cách gọi mạng ngoài đều làm hỏng test (loopback in-process không dùng các hàm này)."""
    calls: list[str] = []

    def refuse(name: str) -> Any:
        def _raise(*_a: Any, **_k: Any) -> Any:
            calls.append(name)
            raise AssertionError(f"gọi mạng ngoài bị cấm: {name}")

        return _raise

    monkeypatch.setattr(socket, "create_connection", refuse("socket.create_connection"))
    monkeypatch.setattr(urllib.request, "urlopen", refuse("urllib.request.urlopen"))
    monkeypatch.setattr(http.client.HTTPConnection, "connect", refuse("HTTPConnection.connect"))
    return calls


KEY = secrets.token_urlsafe(32)
HEADERS = {"X-Engine-Key": KEY}


def _client(cfg: AppConfig, phones: Any = None) -> TestClient:
    app = create_app(cfg, fake_transcriber(), engine_key=KEY)
    if phones is not None:
        app.state.analysis.analyzer.phones = phones
        app.state.phones = phones
    return TestClient(app, base_url=BASE)


def _wav(seconds: float = 1.5) -> bytes:
    return to_wav_bytes(voice_like(seconds))


def _check(
    client: TestClient,
    word: str = "think",
    audio: bytes | None = None,
    headers: dict[str, str] | None = None,
) -> Any:
    return client.post(
        "/api/pronunciation/check-word",
        headers=HEADERS if headers is None else headers,
        data={"word": word},
        files={"audio": ("word.wav", _wav() if audio is None else audio, "audio/wav")},
    )


def test_check_word_requires_engine_key_and_refuses_browsers(
    tmp_path: Path, no_network: list[str]
) -> None:
    client = _client(_config(tmp_path, model_dir=tmp_path / "no-model"))
    assert _check(client, headers={}).status_code == 401
    assert _check(client, headers={"X-Engine-Key": "wrong"}).status_code == 401
    assert _check(client, headers={**HEADERS, "Origin": BASE}).status_code == 403
    assert _check(client, headers={**HEADERS, "Origin": "http://evil.example"}).status_code == 403
    assert not no_network


@pytest.mark.parametrize("word", ["", "   ", "a" * 80])
def test_check_word_rejects_empty_or_too_long_words(
    tmp_path: Path, no_network: list[str], word: str
) -> None:
    client = _client(_config(tmp_path, model_dir=tmp_path / "no-model"))
    assert _check(client, word=word).status_code in (400, 422)


def test_check_word_rejects_audio_over_the_ceiling_and_non_audio(
    tmp_path: Path, no_network: list[str]
) -> None:
    client = _client(_config(tmp_path, model_dir=tmp_path / "no-model"))
    huge = _check(client, audio=b"\x00" * (MAX_UPLOAD_BYTES + 1))
    assert huge.status_code == 413
    junk = _check(client, audio=b"this is not a wav file")
    assert junk.status_code in (400, 415, 422)


def test_check_word_with_phone_model_scores_every_phoneme(
    tmp_path: Path, no_network: list[str]
) -> None:
    phones = _FakePhoneEngine([("θ", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])  # nói đúng "think"
    client = _client(_config(tmp_path), phones)
    res = _check(client, word="think")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "ok"
    assert body["word"] == "think"
    assert "θ" in body["expected_ipa"] and "ŋ" in body["expected_ipa"]
    assert [p["ipa"] for p in body["phonemes"]] == ["θ", "ɪ", "ŋ", "k"]
    assert {p["status"] for p in body["phonemes"]} == {"ok"}
    assert phones.logit_calls == 1
    assert body["audio"]["duration_s"] == pytest.approx(1.5, abs=0.1)
    assert not no_network


def test_check_word_names_the_wrong_phoneme_with_a_vietnamese_hint(
    tmp_path: Path, no_network: list[str]
) -> None:
    phones = _FakePhoneEngine([("t", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])  # nói "tink" thay "think"
    client = _client(_config(tmp_path), phones)
    res = _check(client, word="think")
    assert res.status_code == 200, res.text
    body = res.json()
    first, rest = body["phonemes"][0], body["phonemes"][1:]
    assert first["ipa"] == "θ"
    assert first["status"] in ("warn", "error")
    assert first["heard_ipa"] == "t"
    hint = next((first[k] for k in ("hint_vi", "hint", "tip_vi", "tip") if first.get(k)), "")
    assert isinstance(hint, str) and VIETNAMESE.search(hint), "cần gợi ý tiếng Việt cho âm sai"
    assert all(p["status"] in ("ok", "warn", "error") for p in body["phonemes"])
    assert {p["status"] for p in rest} == {"ok"}
    assert not no_network


def test_check_word_without_the_phone_model_still_answers_offline(
    tmp_path: Path, no_network: list[str]
) -> None:
    client = _client(_config(tmp_path, model_dir=tmp_path / "no-model"))
    res = _check(client, word="think")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "phoneme_model_missing"
    assert body["word"] == "think"
    assert "θ" in body["expected_ipa"]
    assert [p["ipa"] for p in body["phonemes"]] == ["θ", "ɪ", "ŋ", "k"]
    assert all(p["status"] != "error" and not p.get("heard_ipa") for p in body["phonemes"])
    assert body["audio"]["duration_s"] == pytest.approx(1.5, abs=0.1)
    assert not no_network


def test_check_word_safe_ipa_short_wav_and_multiword(
    tmp_path: Path, no_network: list[str]
) -> None:
    # Non-ARPAbet heard symbol (e.g. "ɾ") must not raise KeyError / HTTP 500.
    phones = _FakePhoneEngine([("ɾ", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])
    client = _client(_config(tmp_path), phones)
    res = _check(client, word="think")
    assert res.status_code == 200, res.text
    assert res.json()["phonemes"][0]["heard_ipa"] == "ɾ"

    # Too-short WAV returns friendly 400.
    short = _check(client, word="think", audio=_wav(0.02))
    assert short.status_code == 400

    # Hyphenated / multi-word phrases score every measured word, not just [0].
    client_missing = _client(_config(tmp_path, model_dir=tmp_path / "no-model"))
    multi = _check(client_missing, word="well-known")
    assert multi.status_code == 200, multi.text
    assert " " in multi.json()["expected_ipa"]
    assert len(multi.json()["phonemes"]) > 3
