"""Automatic split of a marked video into pictures, questions and sample answers."""

from __future__ import annotations

import io
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber, make_test_video, video_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.split_exam import (
    SplitJob,
    SplitJobs,
    clean_question,
    encode_png,
    frame_time,
    plan_steps,
)
from toeic_grader.web.server import create_app

av = pytest.importorskip("av")


@pytest.fixture(scope="module")
def video(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("exams") / "videos"
    folder.mkdir()
    path = folder / "mock.webm"
    make_test_video(path)
    return path


def _decode(png: bytes) -> np.ndarray:
    from PIL import Image

    return np.asarray(Image.open(io.BytesIO(png)).convert("RGB"))


def test_encode_png_round_trips():
    rgb = (np.arange(4 * 5 * 3, dtype=np.uint8) * 7).reshape(4, 5, 3)
    assert np.array_equal(_decode(encode_png(rgb)), rgb)


def test_clean_question_drops_test_cues():
    assert clean_question("What's your favorite restaurant and why? Begin preparing now.") == (
        "What's your favorite restaurant and why?"
    )
    assert clean_question("Begin speaking after the beep.") is None
    assert clean_question(None) is None


def test_frame_time_prefers_countdown_middles():
    assert frame_time({"q": 3, "play": [[10, 70]], "prep_video_start": 25.0}) == 47.5
    q8 = {"q": 8, "play": [[100, 160], [160, 175]], "reading_video_start": 110.0}
    assert frame_time(q8) == 135.0
    assert frame_time({"q": 4, "play": [[10, 20]]}) == 18.0
    assert frame_time({"q": 4, "play": []}) is None


def test_plan_skips_what_the_user_already_has():
    items = video_timing("v.webm")["items"]
    items[2]["image"] = "v_assets/q3.png"
    items[4]["text"] = {"question_text": "Typed by hand"}
    items[0]["text"] = {"reference_text": "Passage", "sample_answer_text": "Read"}
    steps = {(s.q, s.kind) for s in plan_steps(items)}
    assert (3, "image") not in steps and (4, "image") in steps and (8, "image") in steps
    assert (5, "question_text") not in steps and (6, "question_text") in steps
    assert (1, "sample_answer_text") not in steps and (2, "sample_answer_text") in steps
    # No question text for read-aloud or picture questions (nothing to hear but directions).
    assert not {(q, "question_text") for q in (1, 2, 3, 4)} & steps


def test_split_fills_pictures_questions_and_sample_answers(video: Path):
    items = video_timing(video.name)["items"]
    items[5]["text"] = {"question_text": "Kept as typed"}
    heard: list[float] = []

    def transcribe(audio: np.ndarray) -> str:
        heard.append(len(audio) / 16000)
        return "Heard words."

    jobs = SplitJobs()
    job = jobs.get(jobs.submit(video, items, transcribe, background=False))
    assert job is not None and job["state"] == "done", job
    assert job["done"] == job["total"] and not job["problems"]
    got = {i["q"]: i for i in job["items"]}
    for q in (3, 4, 8):
        rel = got[q]["image"]
        assert rel == f"mock_assets/q{q}.png"
        pixels = _decode((video.parent / rel).read_bytes())
        r, g, b = pixels.reshape(-1, 3).mean(axis=0)
        assert b > 150 and r < 80, (q, r, g, b)  # the prompt segment is blue
    assert "question_text" not in got[6].get("text", {})
    assert got[7]["text"]["question_text"] == "Heard words."
    assert got[1]["text"] == {
        "sample_answer_text": "Heard words.",
        "reference_text": "Heard words.",
    }
    assert "reference_text" not in got[9]["text"]
    assert all(0.8 < s < 1.2 for s in heard)  # each marked segment is 1 s long


def test_only_one_split_at_a_time(video: Path):
    jobs = SplitJobs()
    jobs._jobs["x"] = SplitJob("x", total=1)  # a split that is still running
    with pytest.raises(ExamError):
        jobs.submit(video, video_timing(video.name)["items"], lambda a: "", background=False)


def test_api_split_runs_in_the_background(video: Path, tmp_path: Path):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=video.parent.parent))
    client = TestClient(
        create_app(cfg, fake_transcriber("Where is the workshop held?")),
        base_url="http://127.0.0.1:8765",
        headers={"Origin": "http://127.0.0.1:8765"},
    )
    exam_id = "video:videos/mock.webm"
    items = video_timing(video.name)["items"]
    res = client.post("/api/exam/split", params={"id": exam_id}, json={"items": items})
    assert res.status_code == 200, res.text
    job = res.json()
    deadline = time.monotonic() + 60
    while job["state"] == "running" and time.monotonic() < deadline:
        time.sleep(0.2)
        job = client.get(f"/api/exam/split/{job['job_id']}").json()
    assert job["state"] == "done", job
    got = {i["q"]: i for i in job["items"]}
    assert got[5]["text"]["question_text"] == "Where is the workshop held?"
    assert got[3]["image"] == "mock_assets/q3.png"
    assert client.get("/api/exam/split/nope").status_code == 404
    bad = client.post("/api/exam/split", params={"id": exam_id}, json={"items": [{"q": 12}]})
    assert bad.status_code == 400
