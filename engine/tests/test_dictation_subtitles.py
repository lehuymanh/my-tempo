"""Red tests (Step 1) — Contract 1 (Backend): YouTube & offline subtitle extraction for dictation.

Covers:
  - POST /api/dictation/youtube-subtitles:
      * Extra fields (cookies, cookiesfrombrowser, cookiefile) -> HTTP 422.
      * Non-YouTube host URL -> HTTP 400 (checked BEFORE yt-dlp availability).
      * Missing yt-dlp -> HTTP 503 with Vietnamese detail.
      * Mock yt-dlp asserts skip_download=True, noplaylist=True, quiet=True, no_warnings=True
        and NEVER passes cookiesfrombrowser or cookiefile.
      * Collects English tracks (en, en-orig, en-US, en-GB, en-AU, en-CA, en-*) from manual & auto.
      * Priority: explicit (lang, kind) -> manual > auto -> accent (us/uk/auto).
      * Format priority: json3 -> srv3 -> vtt, full untruncated content.
      * Security allowlist on HTTPS YouTube/Google timedtext hosts + 8 MB safety cap.
      * No English track -> HTTP 404.
  - POST /api/dictation/extract-subtitles:
      * mode="auto"/"embedded": extracts embedded subtitles via PyAV -> source="embedded", vtt.
      * Fallback to offline Whisper (mode="whisper" or no embedded track) -> source="whisper",
        format="whisper-json" with segments and words timestamps.
"""

from __future__ import annotations

import json
import sys
import types
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    return TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)


def _install_fake_ytdlp(
    monkeypatch: pytest.MonkeyPatch,
    info: dict[str, Any],
    captured_opts: list[dict[str, Any]],
) -> None:
    class FakeYoutubeDL:
        def __init__(self, opts: dict[str, Any]) -> None:
            captured_opts.append(dict(opts))

        def __enter__(self) -> FakeYoutubeDL:
            return self

        def __exit__(self, *_args: Any) -> bool:
            return False

        def extract_info(self, url: str, download: bool = False) -> dict[str, Any]:
            assert download is False, "yt-dlp must never download media for dictation subtitles"
            return info

    mod = types.ModuleType("yt_dlp")
    mod.YoutubeDL = FakeYoutubeDL  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "yt_dlp", mod)


def _sample_info() -> dict[str, Any]:
    return {
        "id": "dQw4w9WgXcQ",
        "title": "TOEIC Office Talk",
        "duration": 182,
        "subtitles": {
            "vi": [{"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=vi"}],
            "en-GB": [
                {"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=en-GB&fmt=vtt"}
            ],
            "en-US": [
                {"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=en-US&fmt=vtt"},
                {"ext": "srv3", "url": "https://www.youtube.com/api/timedtext?lang=en-US&fmt=srv3"},
                {
                    "ext": "json3",
                    "url": "https://www.youtube.com/api/timedtext?lang=en-US&fmt=json3",
                },
            ],
        },
        "automatic_captions": {
            "en": [{"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=en&fmt=vtt"}],
            "en-orig": [
                {
                    "ext": "json3",
                    "url": "https://www.youtube.com/api/timedtext?lang=en-orig&fmt=json3",
                }
            ],
            "en-AU": [
                {"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=en-AU&fmt=vtt"}
            ],
            "ja": [{"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=ja"}],
        },
    }


def test_youtube_subtitles_rejects_extra_cookie_fields(client: TestClient):
    for field in ("cookies", "cookiesfrombrowser", "cookiefile"):
        res = client.post(
            "/api/dictation/youtube-subtitles",
            json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", field: "chrome"},
        )
        assert res.status_code == 422, f"Field {field} phải bị từ chối với 422"


def test_youtube_subtitles_rejects_non_youtube_host_even_without_ytdlp(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setitem(sys.modules, "yt_dlp", None)  # type: ignore[arg-type]
    for bad in (
        "https://evil.example/watch?v=dQw4w9WgXcQ",
        "http://127.0.0.1:9000/video",
        "file:///etc/passwd",
    ):
        res = client.post("/api/dictation/youtube-subtitles", json={"url": bad})
        assert res.status_code == 400, f"URL {bad} phải trả 400 trước khi kiểm yt-dlp"


def test_youtube_subtitles_missing_ytdlp_returns_503_vi(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setitem(sys.modules, "yt_dlp", None)  # type: ignore[arg-type]
    res = client.post(
        "/api/dictation/youtube-subtitles",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
    )
    assert res.status_code == 503
    detail = str(res.json().get("detail", ""))
    assert any(k in detail.lower() for k in ("yt-dlp", "youtube", "cài")), detail


def test_youtube_subtitles_safe_opts_track_selection_and_format_priority(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    from toeic_grader.exams import subtitles

    captured_opts: list[dict[str, Any]] = []
    _install_fake_ytdlp(monkeypatch, _sample_info(), captured_opts)

    payload_json3 = json.dumps(
        {
            "events": [
                {
                    "tStartMs": 1000,
                    "dDurationMs": 2500,
                    "segs": [{"utf8": "Welcome to the meeting."}],
                }
            ]
        }
    )

    def fake_fetch(url: str) -> tuple[bytes, str]:
        if "fmt=json3" in url:
            return payload_json3.encode("utf-8"), "application/json"
        return b"WEBVTT\n\n00:00:01.000 --> 00:00:03.500\nHello UK.\n", "text/vtt"

    monkeypatch.setattr(subtitles, "_download_timedtext", fake_fetch, raising=False)

    res = client.post(
        "/api/dictation/youtube-subtitles",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "accent": "us"},
    )
    assert res.status_code == 200, res.text
    assert len(captured_opts) == 1
    opts = captured_opts[0]
    assert opts.get("skip_download") is True
    assert opts.get("noplaylist") is True
    assert opts.get("quiet") is True
    assert opts.get("no_warnings") is True
    assert "cookiesfrombrowser" not in opts
    assert "cookiefile" not in opts

    data = res.json()
    assert data["video_id"] == "dQw4w9WgXcQ"
    assert data["title"] == "TOEIC Office Talk"
    assert data["duration_s"] == 182
    assert data["selected_track"]["lang"] == "en-US"
    assert data["selected_track"]["kind"] == "manual"
    assert data["format"] == "json3"
    assert data["content"] == payload_json3
    langs = {t["lang"] for t in data["tracks"]}
    assert {"en-US", "en-GB", "en", "en-orig", "en-AU"}.issubset(langs)
    assert "vi" not in langs and "ja" not in langs

    # UK accent picks manual en-GB over manual en-US
    res_uk = client.post(
        "/api/dictation/youtube-subtitles",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "accent": "uk"},
    )
    assert res_uk.status_code == 200
    assert res_uk.json()["selected_track"]["lang"] == "en-GB"
    assert res_uk.json()["format"] == "vtt"

    # Explicit (lang, kind) overrides manual preference
    res_auto = client.post(
        "/api/dictation/youtube-subtitles",
        json={
            "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "lang": "en-orig",
            "kind": "auto",
        },
    )
    assert res_auto.status_code == 200
    assert res_auto.json()["selected_track"]["lang"] == "en-orig"
    assert res_auto.json()["selected_track"]["kind"] == "auto"


def test_youtube_subtitles_no_english_track_returns_404(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    captured: list[dict[str, Any]] = []
    _install_fake_ytdlp(
        monkeypatch,
        {
            "id": "dQw4w9WgXcQ",
            "title": "Vietnamese Only",
            "duration": 60,
            "subtitles": {
                "vi": [{"ext": "vtt", "url": "https://www.youtube.com/api/timedtext?lang=vi"}]
            },
            "automatic_captions": {},
        },
        captured,
    )
    res = client.post(
        "/api/dictation/youtube-subtitles",
        json={"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
    )
    assert res.status_code == 404
    detail = str(res.json().get("detail", ""))
    assert detail and detail != "Not Found", (
        f"404 phải do không có track tiếng Anh, không phải thiếu route: {detail}"
    )


def test_timedtext_allowlist_and_8mb_limit():
    from toeic_grader.exams import subtitles

    assert subtitles.is_allowed_timedtext_url("https://www.youtube.com/api/timedtext?v=abc")
    assert subtitles.is_allowed_timedtext_url("https://timedtext.google.com/api?v=abc")
    for bad in (
        "http://www.youtube.com/api/timedtext?v=abc",
        "https://evil.example/api/timedtext?v=abc",
        "https://youtube.com.evil.example/api/timedtext?v=abc",
        "file:///etc/passwd",
    ):
        assert not subtitles.is_allowed_timedtext_url(bad), f"Phải chặn URL timedtext: {bad}"
    assert subtitles.MAX_SUBTITLE_BYTES == 8 * 1024 * 1024


def test_extract_subtitles_embedded_and_whisper_fallback(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    from toeic_grader.exams import subtitles

    vtt_text = "WEBVTT\n\n00:00:00.500 --> 00:00:03.000\nEmbedded subtitle line.\n"
    monkeypatch.setattr(
        subtitles,
        "extract_embedded_vtt",
        lambda _path: (vtt_text, 45.0),
    )

    res = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake-mp4-data", "video/mp4")},
        data={"mode": "auto"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["source"] == "embedded"
    assert body["format"] == "vtt"
    assert body["duration_s"] == 45.0
    assert body["content"] == vtt_text

    # No embedded subtitle -> Whisper fallback with segments & words timestamps
    monkeypatch.setattr(subtitles, "extract_embedded_vtt", lambda _path: (None, 45.0))
    monkeypatch.setattr(
        subtitles,
        "transcribe_video_to_whisper_json",
        lambda _path, _analyzer=None, quality="standard": (
            {
                "segments": [
                    {
                        "start": 0.2,
                        "end": 2.4,
                        "text": "Fallback whisper sentence.",
                        "words": [
                            {"start": 0.2, "end": 0.9, "word": "Fallback"},
                            {"start": 0.9, "end": 1.6, "word": "whisper"},
                            {"start": 1.6, "end": 2.4, "word": "sentence."},
                        ],
                    }
                ]
            },
            45.0,
        ),
    )

    res_w = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake-mp4-data", "video/mp4")},
        data={"mode": "auto"},
    )
    assert res_w.status_code == 200, res_w.text
    wb = res_w.json()
    assert wb["source"] == "whisper"
    assert wb["format"] == "whisper-json"
    parsed = json.loads(wb["content"])
    assert len(parsed["segments"]) == 1
    assert len(parsed["segments"][0]["words"]) == 3


def test_extract_subtitles_auto_falls_back_on_embedded_error(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    from toeic_grader.exams import subtitles

    def broken(_path: Path) -> tuple[str | None, float | None]:
        raise subtitles.SubtitleError("Track hỏng", status=400)

    monkeypatch.setattr(subtitles, "extract_embedded_vtt", broken)
    monkeypatch.setattr(
        subtitles,
        "transcribe_video_to_whisper_json",
        lambda _path, _analyzer=None, quality="standard": (
            {"segments": [{"start": 0.0, "end": 1.0, "text": "Fallback.", "words": []}]},
            1.0,
        ),
    )
    res_auto = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "auto"},
    )
    assert res_auto.status_code == 200
    assert res_auto.json()["source"] == "whisper"

    res_emb = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "embedded"},
    )
    assert res_emb.status_code == 400


def test_extract_subtitles_stops_before_whisper_when_disconnected(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
):
    from fastapi import Request

    from toeic_grader.exams import subtitles

    called = False

    def spy_whisper(*_a: Any, **_kw: Any) -> tuple[dict[str, Any], float]:
        nonlocal called
        called = True
        return {"segments": []}, 0.0

    async def disconnected(self: Request) -> bool:
        return True

    monkeypatch.setattr(subtitles, "transcribe_video_to_whisper_json", spy_whisper)
    monkeypatch.setattr(Request, "is_disconnected", disconnected)
    res = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "whisper"},
    )
    assert res.status_code == 499
    assert called is False
