"""Automatic split after the marks are saved, and the 11-cell status board (UI redesign R3)."""

# The `video` and `full_soundtrack` fixtures are imported from test_auto_apply.
# ruff: noqa: F811

from __future__ import annotations

import json
from pathlib import Path

from test_auto_apply import full_soundtrack, video  # noqa: F401  (fixtures)
from toeic_grader.exams import split_exam
from toeic_grader.exams.auto_apply import auto_mark
from toeic_grader.exams.auto_split import AutoSplitter, exam_board, merge_split_results
from toeic_grader.exams.split_exam import SplitJobs
from toeic_grader.exams.timing import timing_path_for


def _marked(video: Path) -> dict:
    assert auto_mark(video, title="Đề thử").status == "saved"
    return json.loads(timing_path_for(video).read_text("utf-8"))


def _items(video: Path) -> dict[int, dict]:
    data = json.loads(timing_path_for(video).read_text("utf-8"))
    return {i["q"]: i for i in data["items"]}


def test_board_without_marks_is_all_red(video):
    board = exam_board(video)
    assert not board["has_marks"]
    assert board["counts"]["missing"] == 11
    first = {"q": 1, "level": "missing", "reasons": ["chưa có chỗ bắt đầu"], "notes": []}
    assert board["cells"][0] == first


def test_board_lists_missing_content_and_clock_top_ups(video, full_soundtrack):
    data = _marked(video)
    # Q11's countdown in the video is 15 s short: a note, not a problem.
    q11 = next(i for i in data["items"] if i["q"] == 11)
    q11["prep_video_start"] = q11["play"][-1][1] - 30.0
    timing_path_for(video).write_text(json.dumps(data), encoding="utf-8")
    cells = {c["q"]: c for c in exam_board(video)["cells"]}
    assert cells[3]["level"] == "review" and cells[3]["reasons"] == ["chưa có ảnh tranh"]
    assert cells[8]["reasons"] == ["chưa có ảnh tài liệu", "chưa có chữ câu hỏi"]
    assert cells[1]["reasons"] == ["chưa có chữ đoạn văn"]
    assert any("app tự đếm thêm 15 s" in n for n in cells[11]["notes"])
    running = exam_board(video, {"state": "running"})
    assert {c["level"] for c in running["cells"]} == {"pending"}


def test_merge_fills_only_empty_fields(video, full_soundtrack):
    data = _marked(video)
    for item in data["items"]:
        if item["q"] == 5:
            item["text"] = {"question_text": "Typed by me?"}
    timing_path_for(video).write_text(json.dumps(data), encoding="utf-8")
    filled = merge_split_results(
        video,
        [
            {"q": 5, "text": {"question_text": "Machine draft?"}},
            {"q": 6, "text": {"question_text": "What do you do?"}},
            {"q": 1, "text": {"reference_text": "A passage.", "sample_answer_text": "A passage."}},
        ],
    )
    assert filled == ["Câu 6: chữ câu hỏi", "Câu 1: đoạn văn", "Câu 1: trả lời mẫu"]
    items = _items(video)
    assert items[5]["text"]["question_text"] == "Typed by me?"
    assert items[6]["text"]["question_text"] == "What do you do?"
    assert json.loads(timing_path_for(video).read_text("utf-8"))["title"] == "Đề thử"
    assert merge_split_results(video, [{"q": 6, "text": {"question_text": "Again?"}}]) == []


def test_auto_splitter_runs_after_marks_and_writes_drafts(video, full_soundtrack, monkeypatch):
    _marked(video)
    seen: list[tuple[int, str]] = []

    def fake_step(_video, item, step, _transcribe, _items=None):
        seen.append((item["q"], step.kind))
        if step.kind == "question_text":
            return {"text": {"question_text": f"Question {item['q']}?"}}
        return {}

    monkeypatch.setattr(split_exam, "run_step", fake_step)
    splitter = AutoSplitter(SplitJobs(), lambda _a: "", background=False, low_priority=False)
    assert splitter.start(video)
    status = splitter.status(video)
    assert status["state"] == "done" and status["done"] == status["total"] == len(seen)
    assert "Câu 11: chữ câu hỏi" in status["filled"]
    assert _items(video)[11]["text"]["question_text"] == "Question 11?"
    cells = {c["q"]: c for c in exam_board(video, status)["cells"]}
    assert cells[11]["level"] == "ok"
    assert cells[3]["level"] == "review"  # the fake step drew no picture


def test_auto_splitter_off_or_unmarked_does_nothing(video, full_soundtrack):
    off = AutoSplitter(SplitJobs(), lambda _a: "", enabled=False)
    assert off.start(video) is None
    assert AutoSplitter(SplitJobs(), lambda _a: "").start(video) is None  # no marks yet
