"""Load and validate free-video timing sidecars: <video>.timing.json (SPEC 6.2, extended).

Each item lists the prompt segments to play (`play`). Everything else in the video, such as the
sample answer and the teacher's review, is skipped during the exam. `sample_answer` and
`teacher_review` are optional and only used for review after submission.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from toeic_grader.exams.common import (
    ExamError,
    ValidationReport,
    read_json,
    schema_errors,
    write_json_atomic,
)
from toeic_grader.exams.timings import INFO_READING_S, QUESTIONS, STANDARD

TIMING_SUFFIX = ".timing.json"
VIDEO_SUFFIXES = (".mp4", ".webm", ".m4v")
DURATION_TOLERANCE_S = 0.5

Segment = tuple[float, float]


@dataclass(frozen=True)
class VideoExam:
    timing_path: Path
    data: dict[str, Any]

    @property
    def video_path(self) -> Path:
        return self.timing_path.parent / str(self.data["video"])

    @property
    def title(self) -> str:
        return str(self.data.get("title") or self.video_path.stem)

    def item(self, q: int) -> dict[str, Any]:
        for item in self.data["items"]:
            if item["q"] == q:
                return dict(item)
        raise KeyError(q)


@dataclass(frozen=True)
class CountdownPlan:
    """How a countdown that starts inside the video is completed (PLAN_PHASE_2 §12).

    The video shows `shown_s` seconds of countdown (from the mark to the end of its segment).
    If that is shorter than the standard, the app freezes the video and counts `topup_s` more;
    if longer, the segment is cut at `cut_at` so the total is exactly the standard.
    """

    segment: int
    shown_s: float
    topup_s: float
    cut_at: float | None


def countdown_plan(play: list[list[float]], mark: float, target_s: float) -> CountdownPlan | None:
    """None if `mark` lies in no prompt segment."""
    for idx, (start, end) in enumerate(play):
        if start - 1e-6 <= mark < end:
            shown = end - mark
            if shown > target_s:
                return CountdownPlan(idx, round(target_s, 3), 0.0, round(mark + target_s, 3))
            return CountdownPlan(idx, round(shown, 3), round(target_s - shown, 3), None)
    return None


def timing_path_for(video: Path) -> Path:
    return video.with_name(video.stem + TIMING_SUFFIX)


# Serialises in-process writers of timing files (API save, auto marks, the auto split's
# read-modify-write). Re-entrant: the auto split saves through check_and_save while holding it.
timing_lock = threading.RLock()


def write_timing(video: Path, data: dict[str, Any]) -> None:
    """Atomically write the timing file of `video`."""
    with timing_lock:
        write_json_atomic(timing_path_for(video), data)


def probe_duration(video: Path) -> float | None:
    """Video duration via ffprobe, or None when ffprobe is unavailable or fails."""
    exe = shutil.which("ffprobe")
    if exe is None:
        return None
    try:
        out = subprocess.run(
            [exe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(video)],
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        ).stdout
        return float(json.loads(out)["format"]["duration"])
    except (subprocess.SubprocessError, KeyError, ValueError, OSError):
        return None


def validate_timing_data(
    data: Any, video_dir: Path, report: ValidationReport, *, probe: bool = True
) -> None:
    schema_errors(data, "timing.schema.json", report)
    if not report.ok:
        return
    video = video_dir / data["video"]
    if not video.is_file():
        report.error("video", f"không tìm thấy file video {data['video']}")
    items: list[dict[str, Any]] = data["items"]
    seen = [i["q"] for i in items]
    if sorted(seen) != list(QUESTIONS):
        report.error("items", f"phải có đúng các câu 1–11, mỗi câu một lần (đang có {seen})")
        return
    custom = bool(data.get("custom_timing", False))

    duration = probe_duration(video) if probe and video.is_file() else None
    if probe and video.is_file() and duration is None:
        report.warn(
            "video", "không đọc được độ dài video (thiếu ffprobe?), bỏ qua kiểm tra chỗ bắt đầu câu"
        )

    previous_end = -1.0
    previous_where = ""
    skip_segments: list[tuple[str, Segment]] = []
    for item in sorted(items, key=lambda i: i["q"]):
        q = item["q"]
        where = f"câu {q}"
        spec = STANDARD[q]
        if item["task"] != spec.task:
            report.error(where, f"task phải là '{spec.task}', đang là '{item['task']}'")
        if item["prep_s"] not in (0, spec.prep_s):
            message = f"prep_s = {item['prep_s']} khác chuẩn ({spec.prep_s} s) và khác 0"
            _custom_or_error(report, where, message, custom)
        if item["resp_s"] != spec.resp_s:
            message = f"resp_s = {item['resp_s']} khác chuẩn TOEIC ({spec.resp_s} s)"
            _custom_or_error(report, where, message, custom)

        _check_countdown_marks(item, spec.prep_s, report, where)
        if "image" in item:
            image = video_dir / item["image"]
            if not image.resolve().is_relative_to(video_dir.resolve()) or not image.is_file():
                report.error(where, f"không tìm thấy ảnh {item['image']}")

        for kind in ("play", "sample_answer", "teacher_review"):
            for seg_idx, (start, end) in enumerate(item.get(kind, [])):
                seg_where = f"{where}/{kind}[{seg_idx}]"
                if end <= start:
                    report.error(seg_where, f"chỗ kết thúc ({end}) phải sau chỗ bắt đầu ({start})")
                if duration is not None and end > duration + DURATION_TOLERANCE_S:
                    report.error(seg_where, f"vượt quá độ dài video ({duration:.1f} s)")
                if kind == "play":
                    if start < previous_end - 1e-6:
                        report.error(
                            seg_where,
                            f"bắt đầu ({start}) trước khi đoạn đề trước kết thúc "
                            f"({previous_where}, {previous_end})",
                        )
                    previous_end = max(previous_end, end)
                    previous_where = seg_where
                else:
                    skip_segments.append((seg_where, (start, end)))

    play_segments = [
        (f"câu {i['q']}/play[{n}]", (s, e)) for i in items for n, (s, e) in enumerate(i["play"])
    ]
    for play_where, (ps, pe) in play_segments:
        for skip_where, (ss, se) in skip_segments:
            if ps < se - 1e-6 and ss < pe - 1e-6:
                report.error(play_where, f"chồng lên {skip_where}; đoạn đề không được chứa đáp án")


def _check_countdown_marks(
    item: dict[str, Any], standard_prep_s: float, report: ValidationReport, where: str
) -> None:
    play = item["play"]
    if "prep_video_start" in item:
        mark = item["prep_video_start"]
        if item["prep_s"] == 0:
            report.error(
                where, "có prep_video_start thì prep_s phải là thời gian chuẩn, không phải 0"
            )
        plan = countdown_plan(play, mark, item["prep_s"] or standard_prep_s)
        if plan is None or plan.segment != len(play) - 1:
            report.error(where, f"prep_video_start ({mark}) phải nằm trong đoạn đề cuối của câu")
        elif plan.cut_at is not None:
            report.warn(
                where,
                f"đồng hồ chuẩn bị trong video dài hơn chuẩn; app sẽ dừng video ở {plan.cut_at} s",
            )
    if "reading_video_start" in item:
        mark = item["reading_video_start"]
        if item["q"] != 8:
            report.error(where, "reading_video_start chỉ dùng cho câu 8 (thời gian đọc tài liệu)")
            return
        plan = countdown_plan(play, mark, INFO_READING_S)
        if plan is None:
            report.error(where, f"reading_video_start ({mark}) phải nằm trong một đoạn đề")
        elif "prep_video_start" in item and plan.segment == len(play) - 1:
            report.error(where, "đọc tài liệu và chuẩn bị phải nằm ở hai đoạn đề khác nhau")
        elif plan.cut_at is not None:
            report.warn(
                where,
                f"thời gian đọc tài liệu trong video dài hơn 45 s; app sẽ dừng ở {plan.cut_at} s",
            )


def _custom_or_error(report: ValidationReport, where: str, message: str, custom: bool) -> None:
    if custom:
        report.warn(where, message + " (file đánh dấu custom_timing)")
    else:
        report.error(where, message + '; đặt "custom_timing": true nếu cố ý')


def validate_timing_file(path: Path, *, probe: bool = True) -> tuple[ValidationReport, Any]:
    report = ValidationReport()
    data = read_json(path, report)
    if data is None:
        return report, None
    validate_timing_data(data, path.parent, report, probe=probe)
    return report, data


def load_video_exam(path: Path, *, probe: bool = False) -> VideoExam:
    report, data = validate_timing_file(path, probe=probe)
    if data is None or not report.ok:
        raise ExamError(f"File mốc thời gian {path.name} không hợp lệ", report)
    data["items"] = sorted(data["items"], key=lambda i: i["q"])
    return VideoExam(timing_path=path, data=data)
