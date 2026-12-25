"""TOEIC Writing sessions through the API
(docs/luu-tru/PLAN_WRITING.md W1): start, autosave, submit."""

from __future__ import annotations

import shutil
from importlib import resources
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
EXAM = "writing:writing-001"


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    shutil.copytree(SAMPLE, cfg.paths.resolved_exams_dir / "writing-001")
    return TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers={"Origin": BASE})


def test_writing_pack_is_listed_and_served(client: TestClient):
    row = next(e for e in client.get("/api/exams").json() if e["id"] == EXAM)
    assert row["kind"] == "writing" and row["ready"] and row["builtin"] and row["renamable"]
    exam = client.get("/api/exam", params={"id": EXAM}).json()
    assert [i["q"] for i in exam["data"]["items"]] == list(range(1, 9))
    pic = client.get("/api/exam/media", params={"id": EXAM, "name": "q1_bench.png"})
    assert pic.status_code == 200 and pic.content[:4] == b"\x89PNG"
    # A Speaking session cannot be made from a Writing pack, nor the reverse.
    assert client.post("/api/sessions", json={"exam_id": EXAM}).status_code == 400
    assert client.post("/api/writing/sessions", json={"exam_id": "nope"}).status_code == 404


def test_autosave_then_submit(client: TestClient):
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    put = client.put(
        f"/api/writing/sessions/{sid}/answers/1",
        json={"answer": "A man is reading on a bench.", "active_s": 42.5},
    )
    assert put.status_code == 200, put.text
    # Later saves overwrite earlier ones.
    client.put(f"/api/writing/sessions/{sid}/answers/8", json={"answer": "draft", "active_s": 1})
    client.put(f"/api/writing/sessions/{sid}/answers/8", json={"answer": "final", "active_s": 9})

    body = client.get(f"/api/writing/sessions/{sid}").json()
    answers = {a["q"]: a for a in body["answers"]}
    assert answers[1]["answer"] == "A man is reading on a bench." and answers[1]["active_s"] == 42.5
    assert answers[8]["answer"] == "final" and answers[8]["task"] == "opinion_essay"
    assert answers[6]["answer"] == "" and body["completed_at"] is None
    assert body["exam"]["items"][5]["email"]["from"].startswith("Linda Park")
    # The pictures are copied into the session, so the review survives deleting the test.
    assert client.get(f"/api/writing/sessions/{sid}/media/q1_bench.png").status_code == 200
    assert client.get(f"/api/writing/sessions/{sid}/media/..%2Fexam.json").status_code == 404

    listed = client.get("/api/writing/sessions").json()
    assert listed[0]["id"] == sid and listed[0]["answered_count"] == 2

    assert client.post(f"/api/writing/sessions/{sid}/finish").json() == {"finished": True}
    late = client.put(f"/api/writing/sessions/{sid}/answers/1", json={"answer": "x", "active_s": 1})
    assert late.status_code == 409

    assert client.delete(f"/api/writing/sessions/{sid}").status_code == 200
    assert client.get(f"/api/writing/sessions/{sid}").status_code == 404


def test_delete_with_a_locked_folder_keeps_the_row(
    client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import os

    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    folder = tmp_path / "data" / "writing_sessions" / sid
    assert folder.is_dir()
    real_replace = os.replace

    def locked(src, dst):
        if Path(src) == folder:
            raise PermissionError("file in use")
        return real_replace(src, dst)

    monkeypatch.setattr(os, "replace", locked)
    assert client.delete(f"/api/writing/sessions/{sid}").status_code == 409
    assert client.get(f"/api/writing/sessions/{sid}").status_code == 200
    monkeypatch.undo()
    assert client.delete(f"/api/writing/sessions/{sid}").status_code == 200
    assert not folder.exists()
    assert not [p for p in folder.parent.iterdir() if p.name.startswith(".trash-")]


@pytest.mark.parametrize(
    ("q", "body", "status"),
    [
        (9, {"answer": "x", "active_s": 1}, 409),
        (1, {"answer": "x" * 20_001, "active_s": 1}, 422),
        (1, {"answer": "x", "active_s": -1}, 422),
    ],
)
def test_bad_answers_are_refused(client: TestClient, q: int, body: dict, status: int):
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    assert client.put(f"/api/writing/sessions/{sid}/answers/{q}", json=body).status_code == status


def grade_for(q: int, score: int, confidence: str = "high") -> dict:
    task = {1: "write_sentence", 6: "respond_email", 7: "respond_email", 8: "opinion_essay"}
    return {
        "q": q,
        "task": task.get(q, "write_sentence"),
        "score": score,
        "rationale": "ok",
        "confidence": confidence,
        "limitations": [],
        "feedback_vi": {
            "strengths": ["Đúng ngữ pháp"],
            "issues": [{"quote": "", "problem": "Thì", "fix": "is reading"}],
            "practice": [],
        },
        "corrected_en": "A man is reading.",
        "sample_en": None,
    }


SUMMARY = {
    "overall_strengths": ["a"],
    "top_priorities": ["b"],
    "study_plan_7_days": [],
    "confidence_note": "",
    "items_needing_human_review": [],
}


def test_grades_and_summary(client: TestClient):
    from toeic_grader.writing_sessions import WritingGradeError

    store = client.app.state.writing
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    with pytest.raises(WritingGradeError, match="not submitted"):
        store.save_grade(sid, 1, grade_for(1, 3), "mcp", None)
    client.post(f"/api/writing/sessions/{sid}/finish")

    with pytest.raises(WritingGradeError, match="above the 0-3 range"):
        store.save_grade(sid, 1, grade_for(1, 4), "mcp", None)
    with pytest.raises(WritingGradeError, match="task"):
        store.save_grade(sid, 6, {**grade_for(6, 2), "task": "write_sentence"}, "mcp", None)
    with pytest.raises(WritingGradeError, match="Q6"):
        store.save_summary(sid, SUMMARY)

    scores = {1: 3, 2: 2, 3: 3, 4: 1, 5: 2, 6: 4, 7: 3, 8: 4}  # 22 / 28
    for q, s in scores.items():
        grade = grade_for(q, s, "low" if q == 4 else "high")
        progress = store.save_grade(sid, q, grade, "mcp", "m")
    assert progress["remaining_questions"] == []
    saved = store.save_summary(sid, SUMMARY)
    assert saved["raw_total"] == 22 and saved["raw_max"] == 28
    lo, hi = saved["scaled_range"]
    assert (lo, hi) == (150, 170) and "ets_levels" not in saved

    body = client.get(f"/api/writing/sessions/{sid}").json()
    assert body["graded_at"] and body["summary"]["score"]["raw_total"] == 22
    assert body["grades"]["4"]["needs_review"] is True and body["grades"]["1"]["score"] == 3
    # Re-grading one answer drops the summary until it is saved again.
    assert store.save_grade(sid, 8, grade_for(8, 5), "mcp", "m")["summary_removed"] is True
    assert client.get(f"/api/writing/sessions/{sid}").json()["summary"] is None


def test_practice_writing_session(client: TestClient):
    from toeic_grader.writing_sessions import WritingGradeError

    store = client.app.state.writing
    bad = client.post("/api/writing/sessions", json={"exam_id": EXAM, "questions": [9]})
    assert bad.status_code == 400
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM, "questions": [8, 2]}).json()[
        "session_id"
    ]
    body = client.get(f"/api/writing/sessions/{sid}").json()
    assert body["questions"] == [2, 8] and body["practice"]
    assert [a["q"] for a in body["answers"]] == [2, 8]
    off = client.put(f"/api/writing/sessions/{sid}/answers/1", json={"answer": "x", "active_s": 1})
    assert off.status_code == 409  # same as other refused answers
    client.post(f"/api/writing/sessions/{sid}/finish")
    with pytest.raises(WritingGradeError, match="not part of this session"):
        store.save_grade(sid, 1, grade_for(1, 3), "mcp", None)
    store.save_grade(sid, 2, grade_for(2, 3), "mcp", None)
    assert store.save_grade(sid, 8, grade_for(8, 4), "mcp", None)["remaining_questions"] == []
    saved = store.save_summary(sid, SUMMARY)
    assert (saved["raw_total"], saved["raw_max"], saved["scaled_range"]) == (7, 8, None)
    score = client.get(f"/api/writing/sessions/{sid}").json()["summary"]["score"]
    assert score["scaled_range"] is None


def test_writing_history_lists_every_session_not_just_50(client: TestClient):
    for _ in range(52):
        assert client.post("/api/writing/sessions", json={"exam_id": EXAM}).status_code == 200
    assert len(client.get("/api/writing/sessions").json()) == 52


def test_save_grade_rejects_a_quote_not_in_the_answer(client: TestClient):
    from toeic_grader.writing_sessions import WritingGradeError

    store = client.app.state.writing
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    client.put(
        f"/api/writing/sessions/{sid}/answers/1",
        json={"answer": "A man is reading on a bench.", "active_s": 5},
    )
    client.post(f"/api/writing/sessions/{sid}/finish")
    bad = grade_for(1, 2)
    bad["feedback_vi"]["issues"][0]["quote"] = "A man are reading"
    with pytest.raises(WritingGradeError, match="A man are reading.*not in the learner's answer"):
        store.save_grade(sid, 1, bad, "mcp", None)
    bad["feedback_vi"]["issues"][0]["quote"] = "a MAN is   reading, on"  # same words, other form
    assert store.save_grade(sid, 1, bad, "mcp", None)["graded_questions"] == [1]
