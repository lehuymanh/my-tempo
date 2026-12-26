"""Split a newly marked video without a click, and summarise each exam as 11 status cells.

`AutoSplitter.start` runs the split job of `split_exam` (pictures of Q3-4 and Q8, Whisper drafts
of the questions, sample answers and Q1-2 passages) in the background once the marks are saved,
then writes what it found into the timing file. Only empty fields are filled; whatever the user
typed is kept (docs/luu-tru/PLAN_UI_REDESIGN.md §4.3, decision A).

`exam_board` is the "11 cells" board of the import card and the home page: per question, green
(ready), amber (worth a look, with short reasons) or red (no marks yet).
"""

from __future__ import annotations

import json
import logging
import threading
from pathlib import Path
from typing import Any

from toeic_grader.exams.auto_apply import check_and_save, countdown_adjustments
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.split_exam import SplitJobs, Transcribe, plan_steps
from toeic_grader.exams.timing import timing_lock, timing_path_for
from toeic_grader.exams.timings import QUESTIONS
from toeic_grader.exams.video_tools import FRAME_QUESTIONS

log = logging.getLogger(__name__)


def _read_timing(video: Path) -> dict[str, Any] | None:
    path = timing_path_for(video)
    if not path.is_file():
        return None
    try:
        data = json.loads(path.read_text("utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def merge_split_results(video: Path, results: list[dict[str, Any]]) -> list[str]:
    """Write the split drafts into the timing file, filling only empty fields.

    Returns what was filled, e.g. ["Câu 3: ảnh", "Câu 5: chữ câu hỏi"]. Nothing is written when
    the file is missing or the result would not validate.
    """
    names = {
        "question_text": "chữ câu hỏi",
        "sample_answer_text": "trả lời mẫu",
        "reference_text": "đoạn văn",
    }
    with timing_lock:  # read-modify-write: no other in-process save may land in between
        data = _read_timing(video)
        if data is None:
            return []
        by_q = {int(i["q"]): i for i in data.get("items", []) if isinstance(i, dict) and "q" in i}
        filled: list[str] = []
        for res in results:
            item = by_q.get(int(res.get("q", 0)))
            if item is None:
                continue
            if res.get("image") and not item.get("image"):
                item["image"] = res["image"]
                filled.append(f"Câu {item['q']}: ảnh")
            for key, value in (res.get("text") or {}).items():
                text = item.setdefault("text", {})
                if value and not str(text.get(key, "")).strip():
                    text[key] = value
                    filled.append(f"Câu {item['q']}: {names.get(key, key)}")
        if not filled:
            return []
        report, saved = check_and_save(video, data, save=True)
        if not saved:
            log.warning("auto split not saved: %s", "; ".join(report.errors)[:300])
            return []
        return filled


class AutoSplitter:
    """Starts one background split per newly marked video and remembers its job."""

    def __init__(
        self,
        jobs: SplitJobs,
        transcribe: Transcribe,
        *,
        enabled: bool = True,
        low_priority: bool = True,
        background: bool = True,
    ) -> None:
        self.jobs = jobs
        self.background = background
        self.transcribe = transcribe
        self.enabled = enabled
        self.low_priority = low_priority
        self._by_video: dict[str, str] = {}
        self._filled: dict[str, list[str]] = {}
        self._lock = threading.Lock()

    def start(self, video: Path) -> str | None:
        """Start the split of `video` (marks must be saved). While another split runs, this one
        waits for its turn (state "queued"). None when there is nothing to do, auto split is
        off, or this video is already being split or waiting."""
        if not self.enabled:
            return None
        data = _read_timing(video)
        if data is None or not plan_steps(data.get("items", [])):
            return None
        key = str(video.resolve())
        with self._lock:
            known = self._by_video.get(key)
        current = self.jobs.get(known) if known else None
        if current is not None and current["state"] in ("queued", "running"):
            return None

        def done(job: dict[str, Any]) -> None:
            filled = merge_split_results(video, job.get("items", []))
            with self._lock:
                self._filled[key] = filled

        try:
            job_id = self.jobs.submit(
                video,
                data["items"],
                self.transcribe,
                on_done=done,
                low_priority=self.low_priority,
                background=self.background,
                queue=True,
                load_items=lambda: (_read_timing(video) or {}).get("items"),
            )
        except ExamError as exc:
            log.info("auto split skipped: %s", exc)
            return None
        with self._lock:
            self._by_video[key] = job_id
        return job_id

    def status(self, video: Path) -> dict[str, Any] | None:
        """Progress, problems, model_missing and filled of the last automatic split of `video`."""
        key = str(video.resolve())
        with self._lock:
            job_id = self._by_video.get(key)
            filled = list(self._filled.get(key, []))
        job = self.jobs.get(job_id) if job_id else None
        if job is None:
            return None
        return {
            "job_id": job["job_id"],
            "state": job["state"],
            "done": job["done"],
            "total": job["total"],
            "step": job["step"],
            "error": job["error"],
            "problems": list(job.get("problems") or []),
            "model_missing": bool(job.get("model_missing")),
            "filled": filled,
        }


def _content_gaps(item: dict[str, Any]) -> list[str]:
    """Parts the content grading would miss (they do not stop the exam)."""
    q, task = int(item["q"]), item.get("task")
    text = item.get("text") or {}
    has = lambda key: bool(str(text.get(key, "")).strip())  # noqa: E731
    gaps = []
    if q in FRAME_QUESTIONS and not item.get("image"):
        gaps.append("chưa có ảnh tài liệu" if q == 8 else "chưa có ảnh tranh")
    if task == "read_aloud" and not has("reference_text"):
        gaps.append("chưa có chữ đoạn văn")
    if task not in ("read_aloud", "describe_picture") and not has("question_text"):
        gaps.append("chưa có chữ câu hỏi")
    return gaps


def exam_board(video: Path, split: dict[str, Any] | None = None) -> dict[str, Any]:
    """Eleven cells, one per question: level ok | review | missing, reasons and notes.

    Reasons explain an amber cell (content the grader would miss); notes are information the
    exam handles by itself (the app's clock tops up a short countdown in the video).
    """
    data = _read_timing(video)
    splitting = bool(split and split.get("state") in ("running", "queued"))
    waiting = bool(split and split.get("state") == "queued")
    items = {int(i["q"]): i for i in (data or {}).get("items", []) if isinstance(i, dict)}
    notes: dict[int, list[str]] = {}
    if items:
        try:
            for row in countdown_adjustments(list(items.values())):
                notes.setdefault(row["q"], []).append(row["text"])
        except (KeyError, TypeError, ValueError):
            notes = {}
    cells = []
    for q in QUESTIONS:
        item = items.get(q)
        if not item or not item.get("play"):
            cells.append(
                {"q": q, "level": "missing", "reasons": ["chưa có chỗ bắt đầu"], "notes": []}
            )
            continue
        gaps = _content_gaps(item)
        level = "review" if gaps else "ok"
        if gaps and splitting:
            level, gaps = "pending", ["đang chờ tới lượt tách" if waiting else "đang tách đề"]
        cells.append({"q": q, "level": level, "reasons": gaps, "notes": notes.get(q, [])})
    levels = ("ok", "review", "pending", "missing")
    counts = {k: sum(c["level"] == k for c in cells) for k in levels}
    return {"has_marks": data is not None, "cells": cells, "counts": counts, "split": split}
