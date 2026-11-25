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

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.timing import countdown_plan, timing_path_for, validate_timing_data
from toeic_grader.exams.timings import INFO_READING_S, QUESTIONS

# How the result is reported to the import screen and to MCP.
STATUSES = ("saved", "draft", "no_beeps", "kept", "invalid", "error")
SMALL_GAP_S = 0.5  # differences below this are rounding, not worth a note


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
        timing_path_for(video).write_text(
            json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        return report, True
    return report, False


def auto_mark(video: Path, *, title: str | None = None, save: bool = True) -> AutoMarkResult:
    """Draft marks for `video`; save them when all 11 questions were found and they check out
    and the video has no timing file yet."""
    from toeic_grader.exams.auto_marks import suggest_marks
    from toeic_grader.exams.video_tools import extract_audio

    try:
        audio = extract_audio(video, 0.0, float("inf"))
    except ExamError as exc:
        return AutoMarkResult(status="error", message=str(exc), missing=list(QUESTIONS))
    suggestion = suggest_marks(audio)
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
    exists = timing_path_for(video).is_file()
    report, saved = check_and_save(video, result.draft, save=save and not exists)  # type: ignore[arg-type]
    result.errors, result.warnings = list(report.errors), list(report.warnings)
    if not report.ok:
        result.status = "invalid"
        result.message = (
            "Đã tìm đủ 11 câu nhưng mốc chưa hợp lệ, cần xem lại trên màn hình đánh dấu."
        )
    elif saved:
        result.status = "saved"
        result.message = "Đã tự đánh dấu đủ 11/11 câu và lưu file mốc. Có thể thi ngay."
    elif exists:
        result.status = "kept"
        result.message = "Video đã có file mốc; giữ nguyên, không ghi đè."
    else:
        result.message = "Đã tìm đủ 11/11 câu (chưa lưu)."
    return result
