"""Automatic split of a marked video into pictures, questions and sample answers."""

from __future__ import annotations

import io
import re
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
    crop_box,
    encode_png,
    frame_time,
    plan_steps,
)
from toeic_grader.exams.video_tools import save_frame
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


Q5_SCENARIO = (
    "Imagine that a marketing firm is doing research in your area. You are participating in a "
    "telephone interview. How often do you eat at a restaurant?"
)
Q5_DIRECTIONS = (
    "In this part of the test, you will answer three questions. You will have three seconds to "
    "prepare after you hear each question. You will have 15 seconds to respond to questions five "
    "and six, and 30 seconds to respond to question seven."
)
Q11_QUESTION = (
    "Do you agree or disagree with the following statement? Employees should be allowed to work "
    "from home. Give reasons for your opinion."
)
Q8_DIRECTIONS = (
    "In this part of the test, you will answer three questions based on the information "
    "provided. You will have 45 seconds to read the information before the questions begin. "
    "For each question, you will have three seconds to prepare and 15 seconds to respond to "
    "questions eight and nine, and 30 seconds to respond to question ten."
)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (f"{Q5_DIRECTIONS} {Q5_SCENARIO}", Q5_SCENARIO),
        (f"{Q5_DIRECTIONS} {Q5_SCENARIO} Begin preparing now.", Q5_SCENARIO),
        (
            "In this part of the test, you will give your opinion about a specific topic. Be sure "
            "to say as much as you can in the time allowed. You will have 45 seconds to prepare, "
            f"then you will have 60 seconds to speak. {Q11_QUESTION}",
            Q11_QUESTION,
        ),
        # The speech recogniser writes numbers and punctuation in different ways.
        (
            "In this part of the test you will answer three questions. You'll have 3 seconds to "
            "prepare after you hear each question. You will have fifteen seconds to respond to "
            f"questions 5 and 6 and thirty seconds to respond to question 7! {Q5_SCENARIO}",
            Q5_SCENARIO,
        ),
        (f"in this part of the test, you will answer three questions. {Q5_SCENARIO}", Q5_SCENARIO),
        (f"{Q8_DIRECTIONS} What is the first session about?", "What is the first session about?"),
        (
            "Could you please tell me about the sessions he will be leading? Now listen again. "
            "Could you please tell me about the sessions he will be leading?",
            "Could you please tell me about the sessions he will be leading?",
        ),
        (
            "I'm a huge fan of the speaker. Could you please tell me about the sessions he will "
            "be leading? Now listen again. I'm a huge fan of the speaker. Could you please tell "
            "me about the sessions he will be",
            "I'm a huge fan of the speaker. Could you please tell me about the sessions he will "
            "be leading?",
        ),
        (
            "I'm a huge fan of the speaker. Could you tell me about his sessions? Now listen "
            "again.",
            "I'm a huge fan of the speaker. Could you tell me about his sessions?",
        ),
    ],
)
def test_clean_question_drops_leading_directions_and_repeats(raw: str, expected: str):
    assert clean_question(raw) == expected


def test_clean_question_keeps_what_follows_now_listen_again_when_it_is_new():
    raw = "Where is the meeting held? Now listen again. Who will lead the meeting this week?"
    assert clean_question(raw) == raw


def test_clean_question_returns_none_when_only_directions_remain():
    assert clean_question(Q5_DIRECTIONS) is None
    assert clean_question("In this part of the test, you will answer three questions.") is None


ORDINARY_QUESTIONS = [
    "What's your favorite restaurant and why?",
    "Imagine that a company is conducting a survey. How often do you use public transportation?",
    "Describe a time when you had to learn something new. What made it difficult?",
    "Do you prefer to work alone or in a team? Give reasons for your answer.",
    "In this part of town, which places do tourists visit most? Please give two examples.",
    "In this part of the city there are many parks. Which one do you like best, and why?",
    "You will have a chance to meet the manager. What would you ask her first?",
    "How many hours do you have to prepare for a meeting? You will have to explain your plan.",
    "Be sure to tell me what time the train leaves. Where can I buy a ticket?",
    "When you have 45 seconds to spare, what do you usually do? Explain your habits.",
    "Which part of the test did you find hardest? In this part you will have to guess.",
    "Some people say you will have more friends if you live in a big city. Do you agree?",
    "What is the main topic of the conference? Now listen to the schedule for tomorrow.",
    "Could you tell me when the next shuttle arrives? I need to be at the airport by noon.",
]


@pytest.mark.parametrize("text", ORDINARY_QUESTIONS)
def test_clean_question_leaves_ordinary_questions_byte_identical(text: str):
    assert clean_question(text) == text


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
        assert re.fullmatch(rf"mock_assets/q{q}-[0-9a-f]{{8}}\.png", rel), rel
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
    assert re.fullmatch(r"mock_assets/q3-[0-9a-f]{8}\.png", got[3]["image"])
    assert client.get("/api/exam/split/nope").status_code == 404
    bad = client.post("/api/exam/split", params={"id": exam_id}, json={"items": [{"q": 12}]})
    assert bad.status_code == 400


# --- cropping the picture / document out of the screen (PLAN_VIDEO_FIDELITY §2) --------------


def _screen() -> np.ndarray:
    """A 160x90 exam screen: red title bar, white page, logo and clock box at the bottom."""
    bg = np.full((90, 160, 3), 245, dtype=np.uint8)
    bg[:12] = (150, 20, 30)
    bg[72:86, 4:24] = (200, 40, 40)  # logo
    bg[72:86, 64:96] = (20, 20, 20)  # clock box
    return bg


def test_crop_box_finds_the_picture_and_the_document():
    bg = _screen()
    background = bg.astype(np.int16)
    photo = bg.copy()
    photo[20:65, 40:120] = np.random.default_rng(1).integers(0, 200, (45, 80, 3), dtype=np.uint8)
    assert crop_box(photo, background, "picture") == (38, 18, 122, 67)
    doc = bg.copy()
    for y in range(22, 62, 4):  # lines of dark text, a little shorter at random
        doc[y : y + 2, 30 : 130 - y % 7] = 10
    left, top, right, bottom = crop_box(doc, background, "document")
    assert (left, top, right, bottom) == (28, 20, 132, 62)
    # Nothing new on the screen, or a whole different screen: keep the frame as it is.
    assert crop_box(bg, background, "picture") is None
    assert crop_box(255 - bg, background, "picture") is None
    assert crop_box(photo[:, :100], background, "picture") is None  # other size


def test_full_frame_kept_beside_a_crop_and_kept_by_a_manual_capture(video: Path, tmp_path: Path):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=video.parent.parent))
    client = TestClient(
        create_app(cfg, fake_transcriber()),
        base_url="http://127.0.0.1:8765",
        headers={"Origin": "http://127.0.0.1:8765"},
    )
    params = {"id": "video:videos/mock.webm", "q": 4}
    png = encode_png(np.zeros((4, 4, 3), dtype=np.uint8))
    assert save_frame(video, 4, png, full=True) == "mock_assets/q4_full.png"
    assert client.get("/api/exam/frame", params={**params, "full": 1}).status_code == 200
    posted = client.post("/api/exam/frame", params=params, content=png)
    assert posted.status_code == 200
    # a capture writes a new file and deletes nothing: the page can undo back to the crop
    assert client.get("/api/exam/frame", params={**params, "full": 1}).status_code == 200
    named = {**params, "image": posted.json()["image"]}
    assert client.get("/api/exam/frame", params=named).status_code == 200


@pytest.mark.parametrize(
    "raw",
    [
        "In this part of the test, I will ask you to imagine a city. Describe your ideal city.",
        "You will have 15 minutes to get to work every morning. Describe your commute.",
    ],
)
def test_clean_question_keeps_an_opening_sentence_that_only_looks_like_directions(raw: str):
    assert clean_question(raw) == raw


def test_one_bad_clip_does_not_stop_the_rest_of_the_text(video: Path):
    """A clip the model chokes on is skipped with a plain note; later clips still get text."""
    items = video_timing(video.name)["items"]
    calls: list[int] = []

    def transcribe(audio: np.ndarray) -> str:
        calls.append(len(audio))
        if len(calls) == 1:
            raise RuntimeError("CUDA error: out of memory (internal detail)")
        return "Heard words."

    jobs = SplitJobs()
    job = jobs.get(jobs.submit(video, items, transcribe, background=False))
    assert job is not None and job["state"] == "done", job
    assert len(calls) > 2, "các đoạn sau vẫn được nghe"
    assert len(job["problems"]) == 1
    note = job["problems"][0]
    assert "CUDA" not in note and "RuntimeError" not in note and "internal" not in note
    got = {i["q"]: i for i in job["items"]}
    assert any(i.get("text") for i in got.values()), "có chữ ở các câu sau"
    for q in (3, 4, 8):
        assert got[q]["image"], "ảnh vẫn còn"
