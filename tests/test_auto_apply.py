"""Automatic marking after a video is added: save only a full, valid draft; never overwrite."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from test_auto_marks import _build
from toeic_grader.exams import auto_marks, video_tools
from toeic_grader.exams.auto_apply import auto_mark, countdown_adjustments
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.timing import timing_path_for


@pytest.fixture
def video(tmp_path: Path) -> Path:
    path = tmp_path / "de" / "de.mp4"
    path.parent.mkdir()
    path.write_bytes(b"not decoded: the soundtrack is patched in")
    return path


@pytest.fixture
def full_soundtrack(monkeypatch):
    audio, _ = _build(prep_beeps=True, sample_answers=True)
    monkeypatch.setattr(video_tools, "extract_audio", lambda *_a, **_k: audio)
    return audio


def test_full_draft_is_saved_once(video: Path, full_soundtrack):
    result = auto_mark(video, title="Đề thử")
    assert result.status == "saved", result.as_dict()
    assert result.found == 11 and result.missing == []
    data = json.loads(timing_path_for(video).read_text("utf-8"))
    assert data["video"] == "de.mp4" and data["title"] == "Đề thử"
    assert [i["q"] for i in data["items"]] == list(range(1, 12))

    # A second run (or a video marked by hand) keeps the file as it is.
    timing_path_for(video).write_text(json.dumps({**data, "title": "Sửa tay"}), encoding="utf-8")
    again = auto_mark(video, title="Đề thử")
    assert again.status == "kept"
    assert json.loads(timing_path_for(video).read_text("utf-8"))["title"] == "Sửa tay"


def test_dry_run_writes_nothing(video: Path, full_soundtrack):
    result = auto_mark(video, save=False)
    assert result.found == 11 and result.status == "draft"
    assert result.draft is not None and len(result.draft["items"]) == 11
    assert not timing_path_for(video).exists()


def test_partial_draft_is_not_saved(video: Path, full_soundtrack, monkeypatch):
    full = auto_marks.suggest_marks(full_soundtrack)
    partial = auto_marks.MarkSuggestion(
        items=[i for i in full.items if i["q"] != 7],
        missing=[7],
        notes={7: ["không thấy tiếng bíp bắt đầu trả lời; đánh dấu tay"]},
        message="Gợi ý được 10/11 câu. Câu 7 cần đánh dấu tay.",
    )
    monkeypatch.setattr(auto_marks, "suggest_marks", lambda *_a, **_k: partial)
    result = auto_mark(video)
    assert result.status == "draft" and result.missing == [7] and result.found == 10
    assert "Câu 7" in result.message
    assert not timing_path_for(video).exists()


def test_no_beeps_and_unreadable_video(video: Path, monkeypatch):
    import numpy as np

    monkeypatch.setattr(
        video_tools, "extract_audio", lambda *_a, **_k: np.zeros(16000 * 30, dtype=np.float32)
    )
    assert auto_mark(video).status == "no_beeps"

    def broken(*_a, **_k):
        raise ExamError("Không đọc được tiếng của video")

    monkeypatch.setattr(video_tools, "extract_audio", broken)
    result = auto_mark(video)
    assert result.status == "error" and "Không đọc được" in result.message
    assert not timing_path_for(video).exists()


def test_countdown_adjustments_top_up_and_cut():
    items = [
        # Q11: the video's countdown runs 30 s; the app adds 15 s.
        {"q": 11, "prep_s": 45, "play": [[600.0, 660.0]], "prep_video_start": 630.0},
        # Q1: 50 s in the video; the app stops it after 45 s.
        {"q": 1, "prep_s": 45, "play": [[0.0, 60.0]], "prep_video_start": 10.0},
        # Q2: matches the official time, so no note.
        {"q": 2, "prep_s": 45, "play": [[70.0, 125.0]], "prep_video_start": 80.0},
        # Q8: 20 s of document reading in the video, 45 s official.
        {
            "q": 8,
            "prep_s": 3,
            "play": [[400.0, 440.0], [440.0, 450.0]],
            "reading_video_start": 420.0,
            "prep_video_start": 447.0,
        },
    ]
    rows = {(r["q"], r["phase"]): r for r in countdown_adjustments(items)}
    assert set(rows) == {(1, "prep"), (8, "reading"), (11, "prep")}
    assert rows[(11, "prep")]["topup_s"] == 15 and rows[(11, "prep")]["video_s"] == 30
    assert rows[(11, "prep")]["text"] == (
        "Câu 11: video cho chuẩn bị 30 s, app tự đếm thêm 15 s cho đủ 45 s."
    )
    assert rows[(1, "prep")]["cut_at"] == 55.0 and "dừng video" in rows[(1, "prep")]["text"]
    assert rows[(8, "reading")]["topup_s"] == 25
