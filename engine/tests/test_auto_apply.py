"""Automatic marking after a video is added: save only a full, valid draft; never overwrite."""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from test_auto_marks import _build
from toeic_grader.exams import auto_marks, video_tools
from toeic_grader.exams.auto_apply import auto_mark, countdown_adjustments, trim_prompt_starts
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


# --- prompt starts from the picture ---------------------------------------------------------

W, H = 64, 36


def _screen(kind: str):
    """Grey thumbnails: the exam screen (title bar on top), a "stop talking" notice over it, and
    a sample answer shown in a small frame (no title bar across the top)."""
    import numpy as np

    img = np.full((H, W), 235.0, dtype=np.float32)
    if kind in ("exam", "notice", "directions"):
        img[:5] = 60.0  # dark-red title bar
    if kind == "notice":
        img[10:28, 16:48] = 120.0  # blue box in the middle
    if kind == "directions":
        img[12:20, 8:56] = 90.0  # a block of text
    if kind == "pip":
        img[4:30, 0:40] = 180.0  # the shrunken exam screen
        img[:, 44:] = 40.0  # the teacher
    return img


def test_steady_start_skips_the_previous_answer_tail():
    ref = _screen("exam")
    plan = [("pip", 0.0, 1.0), ("notice", 1.0, 2.5), ("directions", 2.5, 8.0), ("exam", 8.0, 12.0)]
    samples = [
        (round(t * 0.1, 1), _screen(kind))
        for kind, a, b in plan
        for t in range(int(a * 10), int(b * 10))
    ]
    assert auto_marks.steady_start(samples, ref) == 2.5
    # Only junk before the countdown screen: the last scene (it holds the countdown) wins.
    short = [s for s in samples if s[0] < 2.5] + [(2.5, ref), (2.6, ref)]
    assert auto_marks.steady_start(short, ref) == 2.5
    assert auto_marks.steady_start([], ref) is None


def test_trim_prompt_starts_on_a_real_clip(tmp_path: Path):
    import av
    import numpy as np

    fps, size = 10, (2 * W, 2 * H)
    plan = [("pip", 0.0, 1.0), ("notice", 1.0, 2.5), ("exam", 2.5, 12.0)]
    path = tmp_path / "clip.mp4"
    with av.open(str(path), "w") as out:
        vs = out.add_stream("mpeg4", rate=fps)
        vs.width, vs.height, vs.pix_fmt = size[0], size[1], "yuv420p"
        i = 0
        for kind, a, b in plan:
            big = np.kron(_screen(kind), np.ones((2, 2)))
            rgb = np.repeat(big[:, :, None], 3, axis=2).astype(np.uint8)
            for _ in range(int((b - a) * fps)):
                frame = av.VideoFrame.from_ndarray(rgb, format="rgb24")
                frame.pts = i
                i += 1
                out.mux(vs.encode(frame))
        out.mux(vs.encode(None))

    items = [
        {"q": 1, "play": [[0.0, 11.0]], "prep_video_start": 9.0},
        {"q": 2, "play": [[0.0, 11.0]], "prep_video_start": 9.0},
    ]
    cut = trim_prompt_starts(path, items)
    assert items[0]["play"][0][0] == 0.0  # nothing before Q1 belongs to an earlier answer
    assert abs(items[1]["play"][0][0] - 2.5) <= 0.15, items[1]
    assert set(cut) == {2}
    # A file that is not a video leaves the marks alone.
    bad = tmp_path / "bad.mp4"
    bad.write_bytes(b"not a video")
    assert trim_prompt_starts(bad, [{"q": 2, "play": [[0.0, 11.0]]}]) == {}


# --- atomic timing writes ---------------------------------------------------------------------


def test_write_json_atomic_keeps_the_old_file_when_replace_fails(tmp_path: Path, monkeypatch):
    import os

    from toeic_grader.exams.common import write_json_atomic

    path = tmp_path / "x.json"
    path.write_text('{"old": true}', encoding="utf-8")

    def boom(src, dst):
        raise OSError("disk gone")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        write_json_atomic(path, {"new": "dữ liệu"})
    assert json.loads(path.read_text("utf-8")) == {"old": True}
    assert [p.name for p in tmp_path.iterdir()] == ["x.json"]  # no tmp file left behind


def test_write_json_atomic_retries_a_briefly_locked_file(tmp_path: Path, monkeypatch):
    import os

    from toeic_grader.exams.common import write_json_atomic

    real = os.replace
    calls: list[int] = []

    def locked_once(src, dst):
        calls.append(1)
        if len(calls) == 1:
            raise PermissionError("a reader has the file open")
        real(src, dst)

    monkeypatch.setattr(os, "replace", locked_once)
    path = tmp_path / "x.json"
    write_json_atomic(path, {"q": "Câu 1"})
    assert json.loads(path.read_text("utf-8")) == {"q": "Câu 1"} and len(calls) == 2


def test_check_and_save_never_tears_the_timing_file(video: Path, monkeypatch):
    import os

    from helpers import standard_timing
    from toeic_grader.exams.auto_apply import check_and_save

    path = timing_path_for(video)
    path.write_text('{"keep": 1}', encoding="utf-8")

    def boom(src, dst):
        raise OSError("crash mid-write")

    monkeypatch.setattr(os, "replace", boom)
    with pytest.raises(OSError):
        check_and_save(video, standard_timing("de.mp4"), save=True)
    assert path.read_text("utf-8") == '{"keep": 1}'
    assert sorted(p.name for p in video.parent.iterdir()) == ["de.mp4", "de.timing.json"]


def test_a_file_saved_while_auto_marking_is_not_overwritten(
    video: Path, full_soundtrack, monkeypatch
):
    import threading

    from toeic_grader.exams import auto_apply
    from toeic_grader.exams.timing import write_timing

    real_save = auto_apply.check_and_save

    def manual_save_then_save(v: Path, data: dict, save: bool = False):
        # the learner saves marks by hand right after the "no file yet" check
        worker = threading.Thread(
            target=write_timing,
            args=(v, {"video": v.name, "title": "Sửa tay", "items": []}),
        )
        worker.start()
        worker.join(1.5)
        return real_save(v, data, save=save)

    monkeypatch.setattr(auto_apply, "check_and_save", manual_save_then_save)
    auto_mark(video, title="Đề thử")
    import time

    for _ in range(50):
        if json.loads(timing_path_for(video).read_text("utf-8")).get("title") == "Sửa tay":
            break
        time.sleep(0.05)
    assert json.loads(timing_path_for(video).read_text("utf-8"))["title"] == "Sửa tay"
