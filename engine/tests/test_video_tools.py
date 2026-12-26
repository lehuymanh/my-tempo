"""Video -> practice material tools (PLAN_PHASE_2 §10)."""

from __future__ import annotations

import io
import json
import re
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import SEG_S, fake_transcriber, make_test_video, video_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.timing import validate_timing_file
from toeic_grader.exams.video_tools import (
    export_pack,
    extract_audio,
    question_segments,
    save_frame,
)
from toeic_grader.web.server import create_app

av = pytest.importorskip("av")


def _png(w: int = 32, h: int = 18) -> bytes:
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (w, h), (200, 30, 30)).save(buf, format="PNG")
    return buf.getvalue()


@pytest.fixture(scope="module")
def video(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("exams") / "videos"
    folder.mkdir()
    path = folder / "mock.webm"
    make_test_video(path)
    return path


def _dominant_hz(x: np.ndarray, rate: int = 16000) -> float:
    spec = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    return float(np.argmax(spec) * rate / len(x))


def test_extract_audio_segment(video: Path) -> None:
    blue = extract_audio(video, 0.1, 0.9)  # first segment: 440 Hz
    assert abs(len(blue) / 16000 - 0.8) < 0.03
    assert abs(_dominant_hz(blue) - 440) < 10
    red = extract_audio(video, SEG_S + 0.1, 2 * SEG_S - 0.1)  # 880 Hz
    assert abs(_dominant_hz(red) - 880) < 10


def test_question_segments_drop_reading_and_countdown() -> None:
    item = {"play": [[0, 10], [12, 20]], "reading_video_start": 2, "prep_video_start": 18}
    assert question_segments(item) == [[12, 18]]
    assert question_segments({"play": [[0, 5]]}) == [[0, 5]]


def test_save_frame_rules(video: Path) -> None:
    rel = save_frame(video, 3, _png())
    assert re.fullmatch(r"mock_assets/q3-[0-9a-f]{8}\.png", rel) and (video.parent / rel).is_file()
    with pytest.raises(ExamError):
        save_frame(video, 5, _png())
    with pytest.raises(ExamError):
        save_frame(video, 4, b"not a png")


def _complete_timing(video: Path) -> dict:
    timing = video_timing(video.name)
    for item in timing["items"]:
        q = item["q"]
        from toeic_grader.exams.timings import STANDARD

        item["prep_s"] = STANDARD[q].prep_s
        item["resp_s"] = STANDARD[q].resp_s
        if q in (1, 2):
            item["text"] = {"reference_text": f"Passage number {q} for reading aloud."}
        elif q in (3, 4, 8):
            item["image"] = save_frame(video, q, _png())
        if q >= 5:
            item["text"] = {"question_text": f"What is question {q}?"}
    timing.pop("custom_timing")
    return timing


def test_export_pack(video: Path, tmp_path: Path) -> None:
    timing = video_timing(video.name)
    (video.parent / "mock.timing.json").write_text(json.dumps(timing), encoding="utf-8")
    with pytest.raises(ExamError) as exc:
        export_pack(video, tmp_path)
    assert any("câu 1" in e for e in exc.value.report.errors)

    timing = _complete_timing(video)
    (video.parent / "mock.timing.json").write_text(json.dumps(timing), encoding="utf-8")
    report, _ = validate_timing_file(video.parent / "mock.timing.json", probe=False)
    assert report.ok, report.errors
    target, report = export_pack(video, tmp_path)
    assert report.ok
    manifest = json.loads((target / "manifest.json").read_text("utf-8"))
    q5 = manifest["items"][4]
    assert q5["question_audio"] == "q5_question.wav" and (target / "q5_question.wav").is_file()
    assert manifest["items"][7]["document_image"] == "q8_document.png"
    assert manifest["items"][2]["image"] == "q3.png"  # the pack's own name, not the video's


def test_export_pack_title_uses_the_kept_title(video: Path, tmp_path: Path) -> None:
    folder = tmp_path / "3"
    folder.mkdir()
    clip = folder / "3.webm"
    clip.write_bytes(video.read_bytes())
    (folder / "source.json").write_text('{"title": "Tên gốc"}', "utf-8")
    data = _complete_timing(clip)
    data.pop("title", None)
    (folder / "3.timing.json").write_text(json.dumps(data), encoding="utf-8")
    exams = tmp_path / "out"
    exams.mkdir()
    target, _ = export_pack(clip, exams)
    manifest = json.loads((target / "manifest.json").read_text("utf-8"))
    assert manifest["title"] == "Tên gốc (gói đề từ video)"


def test_api_transcribe_and_frame(video: Path, tmp_path: Path) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=video.parent.parent))
    (video.parent / "mock.timing.json").write_text(
        json.dumps(_complete_timing(video)), encoding="utf-8"
    )
    client = TestClient(
        create_app(cfg, fake_transcriber("Where is the workshop held?")),
        base_url="http://127.0.0.1:8765",
        headers={"Origin": "http://127.0.0.1:8765"},
    )
    exam_id = "video:videos/mock.webm"
    res = client.post("/api/exam/transcribe", params={"id": exam_id}, json={"segments": [[0, 1]]})
    assert res.status_code == 200, res.text
    assert res.json()["text"] == "Where is the workshop held?"
    bad = client.post("/api/exam/transcribe", params={"id": exam_id}, json={"segments": [[2, 1]]})
    assert bad.status_code == 400
    res = client.post(
        "/api/exam/frame",
        params={"id": exam_id, "q": 4},
        content=_png(),
        headers={"Content-Type": "image/png", "Origin": "http://127.0.0.1:8765"},
    )
    assert re.fullmatch(r"mock_assets/q4-[0-9a-f]{8}\.png", res.json()["image"])
    assert client.get("/api/exam/frame", params={"id": exam_id, "q": 4}).status_code == 200
    res = client.post("/api/exam/export", params={"id": exam_id})
    assert res.status_code == 200, res.text
    assert res.json()["pack_id"] == "pack:mock-pack"


def test_prompt_level_measures_the_voiced_part(monkeypatch: pytest.MonkeyPatch) -> None:
    from toeic_grader.exams import video_tools

    sr = video_tools.SAMPLE_RATE
    t = np.arange(sr) / sr
    tone = (0.1 * np.sin(2 * np.pi * 300 * t)).astype(np.float32)  # -23 dBFS RMS
    quiet = np.zeros(2 * sr, dtype=np.float32) + 1e-4
    monkeypatch.setattr(
        video_tools, "segments_audio", lambda *_a: np.concatenate([quiet, tone, quiet, tone])
    )
    items = [{"q": 1, "play": [[0.0, 3.0]]}, {"q": 2, "play": [[5.0, 8.0]]}]
    level = video_tools.prompt_level_dbfs(Path("x.mp4"), items)
    assert level is not None and abs(level - (-23.0)) < 0.3  # the pauses do not pull it down
    assert video_tools.prompt_level_dbfs(Path("x.mp4"), [{"q": 1, "play": []}]) is None


def test_api_loudness(video: Path, tmp_path: Path) -> None:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=video.parent.parent))
    (video.parent / "mock.timing.json").write_text(
        json.dumps(_complete_timing(video)), encoding="utf-8"
    )
    client = TestClient(create_app(cfg, fake_transcriber()), base_url="http://127.0.0.1:8765")
    res = client.get("/api/exam/loudness", params={"id": "video:videos/mock.webm"})
    assert res.status_code == 200, res.text
    level = res.json()["prompt_dbfs"]
    assert level is None or -60 < level < 0
