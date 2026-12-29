"""Mark a newly added exam video without a click: draft the marks from its beeps, check them
and save them when all 11 questions were found.

The draft (`auto_marks.suggest_marks`) always carries the official preparation and answer times.
When the video's own countdown is shorter than the official time, the exam page plays the video's
countdown and then tops it up with the app's clock; when it is longer, the page stops the video
at the official time (`timing.countdown_plan`). `countdown_adjustments` lists those cases so the
user (or Claude, through MCP) can see what the app will do.

Nothing is overwritten: when the video already has a timing file, the draft is only returned.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.timing import (
    countdown_plan,
    timing_file_lock,
    timing_path_for,
    validate_timing_data,
    write_timing,
)
from toeic_grader.exams.timings import INFO_READING_S, QUESTIONS

if TYPE_CHECKING:
    from collections.abc import Callable

    import numpy as np

    from toeic_grader.exams.auto_marks import MarkSuggestion

    Listen = Callable[[np.ndarray], list[dict[str, Any]]]

log = logging.getLogger(__name__)

# How the result is reported to the import screen and to MCP.
STATUSES = ("saved", "draft", "no_beeps", "kept", "invalid", "error")
SMALL_GAP_S = 0.5  # differences below this are rounding, not worth a note
THUMB = (64, 36)  # grey thumbnails for finding where a prompt starts
THUMB_STEP_S = 0.1
MAX_SCAN_S = 120.0
MIN_PROMPT_S = 1.0  # a trimmed prompt keeps at least this much before its countdown


@dataclass
class AutoMarkResult:
    status: str
    found: int = 0
    missing: list[int] = field(default_factory=list)
    message: str = ""
    adjustments: list[dict[str, Any]] = field(default_factory=list)
    notes: dict[str, list[str]] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    draft: dict[str, Any] | None = None
    unsure: list[int] = field(default_factory=list)  # questions to look at first, worst first

    def as_dict(self, *, with_draft: bool = False) -> dict[str, Any]:
        out: dict[str, Any] = {
            "status": self.status,
            "found": self.found,
            "missing": self.missing,
            "message": self.message,
            "adjustments": self.adjustments,
            "notes": self.notes,
            "errors": self.errors,
            "warnings": self.warnings,
            "unsure": self.unsure,
        }
        if with_draft:
            out["draft"] = self.draft
        return out


def countdown_adjustments(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Countdowns the video shows with a length other than the official one, and what the app
    does about it: `topup_s` seconds of its own clock, or a stop at `cut_at`."""
    out: list[dict[str, Any]] = []
    for item in sorted(items, key=lambda i: int(i["q"])):
        checks: list[tuple[str, float | None, float]] = []
        if item.get("q") == 8 and item.get("reading_video_start") is not None:
            checks.append(("reading", item["reading_video_start"], float(INFO_READING_S)))
        if item.get("prep_s") and item.get("prep_video_start") is not None:
            checks.append(("prep", item["prep_video_start"], float(item["prep_s"])))
        for phase, mark, target in checks:
            plan = countdown_plan(item["play"], float(mark), target)  # type: ignore[arg-type]
            if plan is None:
                continue
            video_s = plan.shown_s if plan.cut_at is None else None
            if plan.cut_at is None and plan.topup_s < SMALL_GAP_S:
                continue
            if plan.cut_at is not None and float(mark) + target + SMALL_GAP_S > _segment_end(
                item["play"], float(mark)
            ):
                continue  # the video's countdown is the standard one, within rounding
            row: dict[str, Any] = {
                "q": int(item["q"]),
                "phase": phase,
                "standard_s": target,
                "video_s": round(video_s, 1) if video_s is not None else None,
                "topup_s": round(plan.topup_s, 1),
                "cut_at": plan.cut_at,
            }
            row["text"] = describe_adjustment(row)
            out.append(row)
    return out


def _segment_end(play: list[list[float]], mark: float) -> float:
    return next((float(e) for s, e in play if s - 1e-6 <= mark < e), mark)


def describe_adjustment(row: dict[str, Any]) -> str:
    what = "đọc tài liệu" if row["phase"] == "reading" else "chuẩn bị"
    std = f"{row['standard_s']:.0f} s"
    if row["cut_at"] is not None:
        return (
            f"Câu {row['q']}: đồng hồ {what} trong video dài hơn chuẩn; "
            f"app dừng video khi đủ {std}."
        )
    return (
        f"Câu {row['q']}: video cho {what} {row['video_s']:.0f} s, "
        f"app tự đếm thêm {row['topup_s']:.0f} s cho đủ {std}."
    )


def draft_timing(video: Path, items: list[dict[str, Any]], title: str | None) -> dict[str, Any]:
    data: dict[str, Any] = {"video": video.name}
    if title:
        data["title"] = title
    data["items"] = sorted(items, key=lambda i: int(i["q"]))
    return data


def check_and_save(
    video: Path, data: dict[str, Any], *, save: bool
) -> tuple[ValidationReport, bool]:
    """Validate `data` (11 items, official times, marks inside the prompts) and write it."""
    report = ValidationReport()
    validate_timing_data(data, video.parent, report, probe=False)
    if report.ok and save:
        write_timing(video, data)
        return report, True
    return report, False


def _countdown_mark(item: dict[str, Any]) -> float:
    """Where the first countdown of the item's first segment starts (or its last half second)."""
    start, end = item["play"][0]
    marks = [item.get("reading_video_start"), item.get("prep_video_start")]
    inside = [float(m) for m in marks if m is not None and start < float(m) < end]
    return min(inside) if inside else float(end) - 0.5


def trim_prompt_starts(video: Path, items: list[dict[str, Any]]) -> dict[int, float]:
    """Move the start of each prompt (Q2-11) past what the video still shows of the previous
    answer window (`auto_marks.steady_start`). Returns {q: seconds cut}; an unreadable picture
    leaves the items as they are (the beeps alone still give usable marks)."""
    import av  # bundled with faster-whisper (FFmpeg; see LICENSES.md)
    import numpy as np

    from toeic_grader.exams.auto_marks import steady_start

    cut: dict[int, float] = {}
    try:
        with av.open(str(video)) as container:
            if not container.streams.video:
                return cut
            stream = container.streams.video[0]
            stream.thread_type = "AUTO"

            def thumbs(t0: float, t1: float) -> list[tuple[float, np.ndarray]]:
                container.seek(max(0, int((t0 - 1.0) / stream.time_base)), stream=stream)
                out: list[tuple[float, np.ndarray]] = []
                want = t0
                for frame in container.decode(stream):
                    if frame.time is None or frame.time < want - 0.02:
                        continue
                    grey = frame.reformat(width=THUMB[0], height=THUMB[1], format="gray")
                    out.append((float(frame.time), grey.to_ndarray().astype(np.float32)))
                    want = frame.time + THUMB_STEP_S
                    if frame.time >= t1:
                        break
                return out

            prev_sample_end = 0.0
            for item in sorted(items, key=lambda i: int(i["q"])):
                if item["q"] != QUESTIONS[0]:
                    raw_start = float(item["play"][0][0])
                    floor_start = max(raw_start, prev_sample_end)
                    seg_end = float(item["play"][0][1])
                    mark = _countdown_mark(item)
                    new_start = floor_start
                    if mark - floor_start >= MIN_PROMPT_S:
                        ref = thumbs(mark + 0.3, mark + 0.3)
                        if ref:
                            found = steady_start(
                                thumbs(floor_start, min(mark, floor_start + MAX_SCAN_S)),
                                ref[0][1],
                            )
                            if (
                                found is not None
                                and found >= floor_start
                                and found <= mark - MIN_PROMPT_S
                            ):
                                new_start = found
                    if new_start - raw_start >= 0.2 and new_start < seg_end - 0.1:
                        item["play"][0][0] = round(new_start, 2)
                        cut[int(item["q"])] = round(new_start - raw_start, 1)
                    elif floor_start > raw_start and floor_start < seg_end - 0.05:
                        item["play"][0][0] = round(floor_start, 2)
                        if floor_start - raw_start >= 0.2:
                            cut[int(item["q"])] = round(floor_start - raw_start, 1)
                for kind in ("sample_answer", "teacher_review"):
                    for _s, e in item.get(kind) or []:
                        prev_sample_end = max(prev_sample_end, float(e))
    except (av.error.FFmpegError, OSError):
        return {}
    return cut


def suggest_for_video(video: Path, listen: Listen | None = None) -> MarkSuggestion:
    """Draft marks from the beeps, then trim each prompt's start by the picture.

    `listen` (words of the soundtrack, slow) is called only when the beeps are not enough.
    """
    from toeic_grader.exams.auto_marks import suggest_marks
    from toeic_grader.exams.spoken_cues import find_cues
    from toeic_grader.exams.video_tools import extract_audio

    audio = extract_audio(video, 0.0, float("inf"))
    suggestion = suggest_marks(audio)
    if listen is not None and (suggestion.missing or suggestion.unsure):
        try:
            cues = find_cues(listen(audio))
        except Exception as exc:  # keep what the beeps gave
            log.warning("could not listen to the narration: %s", type(exc).__name__)
            cues = []
        if cues:
            again = suggest_marks(audio, cues=cues)
            suggestion = min(suggestion, again, key=lambda s: (len(s.missing), len(s.unsure)))
    for q, seconds in trim_prompt_starts(video, suggestion.items).items():
        suggestion.notes.setdefault(q, []).append(
            f"bỏ {seconds:.1f} s đầu: video còn đang ở cuối câu trước (hết giờ, trả lời mẫu)"
        )
    return suggestion


def auto_mark(
    video: Path, *, title: str | None = None, save: bool = True, listen: Listen | None = None
) -> AutoMarkResult:
    """Draft marks for `video`; save them when all 11 questions were found and they check out
    and the video has no timing file yet."""
    try:
        suggestion = suggest_for_video(video, listen)
    except ExamError as exc:
        return AutoMarkResult(status="error", message=str(exc), missing=list(QUESTIONS))
    items = suggestion.items
    result = AutoMarkResult(
        status="draft",
        found=len(items),
        missing=list(suggestion.missing),
        notes={str(q): n for q, n in sorted(suggestion.notes.items())},
        adjustments=countdown_adjustments(items),
        draft=draft_timing(video, items, title),
    )
    if not items:
        result.status = "no_beeps"
        result.message = suggestion.message or "Không tìm thấy tiếng bíp trong video."
        return result
    if result.missing:
        result.message = suggestion.message or ""
        return result
    if suggestion.unsure:
        # All 11 were found, but several countdowns of the video do not fit the standard ones:
        # the marks are returned for review, not saved and not called ready.
        result.status = "draft"
        result.unsure = list(suggestion.unsure)
        first = ", ".join(str(q) for q in result.unsure[:4])
        result.message = (
            "Nhịp đã gợi ý đủ 11 câu nhưng chưa chắc là đúng, nên chưa lưu. "
            f"Bạn xem lại trước câu {first}."
        )
        return result
    timing_path = timing_path_for(video)
    with timing_file_lock(timing_path):  # do not overwrite a file saved between check and write
        exists = timing_path.is_file()
        report, saved = check_and_save(video, result.draft, save=save and not exists)  # type: ignore[arg-type]
    result.errors, result.warnings = list(report.errors), list(report.warnings)
    if not report.ok:
        result.status = "invalid"
        result.message = (
            "Đã tìm đủ 11 câu nhưng chỗ bắt đầu câu chưa hợp lệ, "
            "cần xem lại trên màn hình đánh dấu."
        )
    elif saved:
        result.status = "saved"
        result.message = "Đã tự đánh dấu đủ 11/11 câu và lưu lại. Có thể thi ngay."
    elif exists:
        result.status = "kept"
        result.message = "Video đã được đánh dấu từ trước; giữ nguyên, không ghi đè."
    else:
        result.message = "Đã tìm đủ 11/11 câu (chưa lưu)."
    return result
