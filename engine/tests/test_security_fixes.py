"""Regression tests for security and robustness fixes in engine/."""

from __future__ import annotations

import json
import os
import sys
import time
import types
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber, make_test_video, video_timing
from toeic_grader.config import AppConfig, AsrConfig, PathsConfig
from toeic_grader.exams import importer, manage, subtitles, video_tools
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.timing import timing_file_lock
from toeic_grader.exams.timings import STANDARD
from toeic_grader.grading.claude_code import child_env
from toeic_grader.pipeline import asr as asr_mod
from toeic_grader.pipeline import evidence as evidence_mod
from toeic_grader.pipeline import runner
from toeic_grader.pipeline.asr import AsrEngine, AsrResult
from toeic_grader.pipeline.fluency import fluency_evidence, place_pauses
from toeic_grader.pipeline.words import to_tokens
from toeic_grader.web import server as server_mod
from toeic_grader.web.security import EngineOnlyMiddleware

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}


def _png(color: tuple[int, int, int] = (200, 30, 30)) -> bytes:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (32, 18), color).save(buf, format="PNG")
    return buf.getvalue()


def test_engine_only_middleware_fails_closed_on_empty_or_whitespace_key() -> None:
    async def ok_app(scope: Any, receive: Any, send: Any) -> None:
        await send(
            {"type": "http.response.start", "status": 200, "headers": [(b"content-length", b"2")]}
        )
        await send({"type": "http.response.body", "body": b"ok"})

    for bad_key in ("", "   ", "\t\n"):
        with pytest.raises(ValueError):
            EngineOnlyMiddleware(ok_app, 8765, bad_key)

    mw = EngineOnlyMiddleware(ok_app, 8765, "x" * 32)
    mw.key = b""  # simulate corrupted runtime state

    client = TestClient(mw, base_url=BASE)
    assert client.get("/api/health").status_code == 401
    assert client.get("/api/health", headers={"X-Engine-Key": ""}).status_code == 401


def test_engine_key_not_leaked_to_child_env_or_os_environ(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("TOEIC_ENGINE_KEY", "secret-" + "k" * 32)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")
    env = child_env()
    assert "TOEIC_ENGINE_KEY" not in env
    assert "ANTHROPIC_API_KEY" not in env

    # run_engine() pops TOEIC_ENGINE_KEY from os.environ after reading it.
    class FakeServer:
        def __init__(self, _cfg: Any) -> None:
            self.should_exit = False

        def run(self, sockets: Any = None) -> None:
            for s in sockets or []:
                s.close()

    monkeypatch.setattr(server_mod.uvicorn, "Server", FakeServer)
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    server_mod.run_engine(cfg)
    assert "TOEIC_ENGINE_KEY" not in os.environ


def test_ytdlp_always_sets_ignoreconfig(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    captured_download: list[dict[str, Any]] = []

    def fake_dl_factory(params: dict[str, Any]) -> Any:
        captured_download.append(dict(params))

        class _Ydl:
            def __enter__(self) -> _Ydl:
                return self

            def __exit__(self, *_a: Any) -> bool:
                return False

            def extract_info(self, _url: str, download: bool = True) -> dict[str, Any]:
                stem = "video" if "video" in params["outtmpl"]["default"] else "audio"
                p = tmp_path / f"{stem}.mp4"
                p.write_bytes(b"0")
                return {
                    "id": "dQw4w9WgXcQ",
                    "title": "Test",
                    "requested_downloads": [{"filepath": str(p)}],
                }

        return _Ydl()

    monkeypatch.setattr(importer, "remux_av", lambda _v, _a, out: out.write_bytes(b"0"))
    import threading

    importer.download_youtube(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        tmp_path,
        "720",
        lambda *_a: None,
        threading.Event(),
        ydl_factory=fake_dl_factory,
    )
    assert captured_download and all(p.get("ignoreconfig") is True for p in captured_download)

    captured_sub: list[dict[str, Any]] = []

    class FakeYoutubeDL:
        def __init__(self, opts: dict[str, Any]) -> None:
            captured_sub.append(dict(opts))

        def __enter__(self) -> FakeYoutubeDL:
            return self

        def __exit__(self, *_a: Any) -> bool:
            return False

        def extract_info(self, _url: str, download: bool = False) -> dict[str, Any]:
            assert download is False
            return {
                "id": "dQw4w9WgXcQ",
                "title": "T",
                "duration": 10,
                "subtitles": {
                    "en": [{"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=en"}]
                },
                "automatic_captions": {},
            }

    mod = types.ModuleType("yt_dlp")
    mod.YoutubeDL = FakeYoutubeDL  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "yt_dlp", mod)
    monkeypatch.setattr(subtitles, "_download_timedtext", lambda _u: (b"WEBVTT\n", "text/vtt"))
    subtitles.fetch_youtube_subtitles("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assert len(captured_sub) == 1 and captured_sub[0].get("ignoreconfig") is True


def test_restore_blocks_item_name_path_traversal(tmp_path: Path) -> None:
    exams = tmp_path / "exams"
    exams.mkdir()
    outside = tmp_path / "secret.txt"
    outside.write_text("do-not-move", "utf-8")
    token = "20261201T000000Z-abcdef01"
    dest = exams / manage.TRASH_DIR / token
    dest.mkdir(parents=True)
    for bad_name in ("../../../secret.txt", "sub/file", "sub\\file", "..", ".", "C:evil"):
        info = {
            "exam_id": "pack:evil",
            "title": "Evil",
            "deleted_at": "2026-12-01T00:00:00+00:00",
            "items": [{"name": bad_name, "from": "evil"}],
        }
        (dest / manage.TRASH_INFO).write_text(json.dumps(info), "utf-8")
        with pytest.raises(manage.ManageRejected) as exc:
            manage.restore(exams, token)
        assert exc.value.status == 409
    assert outside.read_text("utf-8") == "do-not-move"


def test_export_pack_blocks_image_path_traversal(tmp_path: Path) -> None:
    exams = tmp_path / "exams"
    folder = exams / "vid"
    folder.mkdir(parents=True)
    outside_png = tmp_path / "outside.png"
    outside_png.write_bytes(_png())
    video = folder / "mock.webm"
    make_test_video(video)
    timing = video_timing(video.name)
    timing.pop("custom_timing", None)
    for item in timing["items"]:
        q = item["q"]
        item["prep_s"] = STANDARD[q].prep_s
        item["resp_s"] = STANDARD[q].resp_s
        if q in (1, 2):
            item["text"] = {"reference_text": f"Passage {q}."}
        elif q in (3, 4):
            item["image"] = (
                "../../outside.png" if q == 3 else video_tools.save_frame(video, q, _png())
            )
        elif q == 8:
            item["image"] = video_tools.save_frame(video, q, _png())
        if q >= 5:
            item["text"] = {"question_text": f"Question {q}?"}
    (folder / "mock.timing.json").write_text(json.dumps(timing), "utf-8")
    out_dir = tmp_path / "out"
    out_dir.mkdir()
    with pytest.raises(ExamError, match="nằm ngoài thư mục đề"):
        video_tools.export_pack(video, out_dir)
    assert list(out_dir.iterdir()) == []


def test_timing_file_lock_reentrant_timeout_and_stale_cleanup(tmp_path: Path) -> None:
    target = tmp_path / "sample.timing.json"
    target.write_text("{}", "utf-8")
    lock_path = target.with_name(f".{target.name}.lock")
    with timing_file_lock(target):
        assert lock_path.is_file()
        with timing_file_lock(target):
            assert lock_path.is_file()
    assert not lock_path.exists()

    # Fresh lock blocks until timeout.
    lock_path.write_text("99999", "utf-8")
    with pytest.raises(TimeoutError), timing_file_lock(target, timeout_s=0.1, stale_s=60.0):
        pass
    assert lock_path.exists()

    # Stale lock is reclaimed.
    old_t = time.time() - 120.0
    os.utime(lock_path, (old_t, old_t))
    with timing_file_lock(target, timeout_s=1.0, stale_s=60.0):
        pass
    assert not lock_path.exists()


def test_transcribe_dictation_falls_back_when_silero_missing(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    captured: list[dict[str, Any]] = []

    class FakeModel:
        def transcribe(self, _audio: np.ndarray, **kwargs: Any) -> tuple[list[Any], Any]:
            captured.append(dict(kwargs))
            return [], types.SimpleNamespace(language="en", language_probability=0.99)

    monkeypatch.setattr(asr_mod, "_silero_vad_available", lambda: False)
    engine = AsrEngine(AsrConfig(model="small.en"), tmp_path / "models", unload_after_idle_s=0)
    engine._model = FakeModel()
    engine.transcribe_dictation(np.zeros(16000, dtype=np.float32))
    assert len(captured) == 1
    assert captured[0]["vad_filter"] is False
    assert "vad_parameters" not in captured[0]


def test_evidence_filters_unheard_words_before_phone_level(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen_words: list[list[dict[str, Any]]] = []

    class SpyPhoneEngine:
        problem = None

        def available(self) -> bool:
            return True

        def logits(self, _audio: np.ndarray) -> np.ndarray:
            return np.zeros((10, 4), dtype=np.float32)

    def fake_phone_ev(
        _logits: Any, _audio: Any, words: list[dict[str, Any]], _offset: float
    ) -> dict[str, Any]:
        seen_words.append(words)
        return {"status": "ok", "flags": []}

    monkeypatch.setattr("toeic_grader.pronunciation.engine.phone_evidence", fake_phone_ev)
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    wav = tmp_path / "q1.wav"
    from audio_synth import voice_like, write_wav

    write_wav(wav, voice_like(2.0))
    res = AsrResult(
        language="en",
        language_probability=0.99,
        text="ghost one two hello world",
        words=[
            {"w": "ghost", "start": 0.1, "end": 0.1, "p": 0.1, "unheard": True},
            {"w": "one", "start": 0.1, "end": 0.1, "p": 0.1, "unheard": True},
            {"w": "two", "start": 0.1, "end": 0.1, "p": 0.1, "unheard": True},
            {"w": "hello", "start": 0.4, "end": 0.8, "p": 0.9},
            {"w": "world", "start": 0.9, "end": 1.3, "p": 0.9},
        ],
        segments=[
            {
                "start": 0.1,
                "end": 1.3,
                "avg_logprob": -0.2,
                "no_speech_prob": 0.0,
                "compression_ratio": 1.0,
            }
        ],
    )
    evidence_mod.analyze_answer(
        session_id="s1",
        item={
            "q": 1,
            "task": "read_aloud",
            "prep_s": 45,
            "resp_s": 45,
            "reference_text": "hello world",
        },
        mode="pack",
        wav_path=wav,
        tail_path=None,
        cfg=cfg,
        transcribe=lambda _a: res,
        phones=SpyPhoneEngine(),
    )
    assert len(seen_words) == 1
    assert [w["w"] for w in seen_words[0]] == ["hello", "world"]


def test_fluency_merges_and_clamps_overlapping_silences() -> None:
    words = [
        {"w": "I", "start": 1.0, "end": 1.2, "p": 0.9},
        {"w": "like", "start": 1.2, "end": 1.5, "p": 0.9},
        {"w": "reading", "start": 3.0, "end": 3.4, "p": 0.9},
        {"w": "books", "start": 3.4, "end": 4.0, "p": 0.9},
    ]
    silences = [
        {"start": 1.5, "end": 2.6, "dur": 1.1},
        {"start": 2.0, "end": 3.0, "dur": 1.0},  # overlaps [1.5, 2.6] by 0.6 s
    ]
    toks = to_tokens(words)
    pauses = place_pauses(toks, silences, 0.25)
    assert len(pauses) == 1
    assert pauses[0]["dur"] == pytest.approx(1.5)  # merged [1.5, 3.0], not 2.1

    from toeic_grader.config import FluencyConfig

    ev = fluency_evidence(toks, words, silences, FluencyConfig())
    assert ev["pause_ratio"] == pytest.approx(1.5 / 3.0, abs=0.001)
    assert ev["articulation_rate_sps"] is not None and 0 < ev["articulation_rate_sps"] < 10

    full_cover = [{"start": 0.0, "end": 10.0, "dur": 10.0}]
    ev_full = fluency_evidence(toks, words, full_cover, FluencyConfig())
    assert ev_full["pause_ratio"] == 1.0
    assert ev_full["phonation_time_ratio"] == 0.0
    assert ev_full["articulation_rate_sps"] is None


def test_models_dir_supports_custom_model_name(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    root = tmp_path / "bundle"
    (root / "python").mkdir(parents=True)
    (root / "toeic-bundle.json").write_text("{}", "utf-8")
    monkeypatch.setattr(sys, "prefix", str(root / "python"))
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data"))
    cfg = cfg.model_copy(
        update={"asr": cfg.asr.model_copy(update={"model": "myorg/custom-whisper"})}
    )
    assert runner.models_dir(cfg) == tmp_path / "data" / "models"


def test_phone_feedback_rejects_nan_and_inf_and_export_handles_bad_timing(
    tmp_path: Path,
) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    vdir = cfg.paths.resolved_exams_dir / "v1"
    vdir.mkdir()
    (vdir / "v1.mp4").write_bytes(b"fake")
    client = TestClient(
        server_mod.create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN
    )

    for bad in ("nan", "inf", "-inf", "-1"):
        res = client.delete(
            "/api/sessions/s1/phone-feedback",
            params={"q": 1, "start": bad, "phone": "AA"},
        )
        assert res.status_code == 400, (bad, res.status_code, res.text)

    res_put = client.put(
        "/api/sessions/s1/phone-feedback",
        content='{"q":1,"start":NaN,"phone":"AA","word":"cat"}',
        headers={**ORIGIN, "Content-Type": "application/json"},
    )
    assert res_put.status_code in (400, 422)

    # Missing timing file -> 404.
    r_missing = client.post("/api/exam/export", params={"id": "video:v1/v1.mp4"})
    assert r_missing.status_code == 404

    # Corrupt timing JSON -> 400.
    (vdir / "v1.timing.json").write_text("{broken", "utf-8")
    r_corrupt = client.post("/api/exam/export", params={"id": "video:v1/v1.mp4"})
    assert r_corrupt.status_code == 400


def test_save_writing_exam_validates_all_items_before_overwriting_png(
    tmp_path: Path,
) -> None:
    import asyncio
    import shutil
    from importlib import resources

    from mcp import Client

    from toeic_grader.mcp_server.server import build_server

    exams = tmp_path / "exams"
    exams.mkdir()
    sample = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
    pack = exams / "w-custom"
    shutil.copytree(sample, pack)
    (pack / "sources").mkdir()
    (pack / "sources" / "page.png").write_bytes(_png((10, 200, 10)))
    original_q1 = _png((1, 2, 3))
    (pack / "q1.png").write_bytes(original_q1)

    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=exams))
    mcp = build_server(cfg)

    async def call_save() -> Any:
        async with Client(mcp) as c:
            return await c.call_tool(
                "save_writing_exam",
                {
                    "exam_id": "writing:w-custom",
                    "title": "Test",
                    "items": [
                        {
                            "q": 1,
                            "task": "write_sentence",
                            "image": {"source": "sources/page.png", "crop": [0, 0, 0.5, 0.5]},
                            "words": ["a", "b"],
                        },
                        {
                            "q": 2,
                            "task": "write_sentence",
                            "image": {"source": "sources/missing.png", "crop": [0, 0, 1, 1]},
                            "words": ["c", "d"],
                        },
                    ],
                },
            )

    res = asyncio.run(call_save())
    assert res.is_error is True
    assert (pack / "q1.png").read_bytes() == original_q1
