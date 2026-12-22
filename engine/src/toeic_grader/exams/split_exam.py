"""Split a marked sample-exam video into its parts (docs/luu-tru/PLAN_SPLIT_EXAM.md §3, step 2).

From the marks of each question this fills, in one go, what the marker page could only do one
button at a time:

- the picture of Q3-4 and the document of Q8 (shared by Q8-10): a frame from the middle of the
  preparation / reading countdown, while the video shows it full screen;
- the spoken question of Q5-11: a Whisper draft of the prompt segments;
- the sample answer: a Whisper draft of the marked sample-answer window;
- the passage of Q1-2: the sample-answer draft, because in these videos the teacher reads the
  passage aloud. No OCR (decision A of the plan): without a sample answer the field stays empty.

Fields the user already filled are never replaced. Everything is a draft that the user reviews;
nothing is written to the timing file here (the page saves it).
"""

from __future__ import annotations

import re
import struct
import threading
import uuid
import zlib
from collections.abc import Callable
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.exams.common import ExamError
from toeic_grader.exams.video_tools import (
    FRAME_QUESTIONS,
    SAMPLE_RATE,
    question_segments,
    save_frame,
    segments_audio,
)

Transcribe = Callable[[np.ndarray], str]

MIN_AUDIO_S = 0.5
MAX_SEGMENT_S = 180.0
MAX_JOBS_KEPT = 5


# --- frames ---------------------------------------------------------------------------------


def encode_png(rgb: np.ndarray) -> bytes:
    """Minimal PNG encoder for an H x W x 3 uint8 image (stdlib zlib, no Pillow at runtime)."""
    h, w, _ = rgb.shape
    raw = b"".join(b"\x00" + rgb[y].tobytes() for y in range(h))  # filter type 0 per row

    def chunk(kind: bytes, data: bytes) -> bytes:
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)  # 8-bit RGB
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )


def grab_frame(video: Path, t: float, max_width: int | None = None) -> np.ndarray:
    """The first video frame at or after `t` seconds, as RGB (PyAV), optionally scaled down so
    it is at most `max_width` pixels wide (aspect ratio kept)."""
    import av  # bundled with faster-whisper (FFmpeg; see LICENSES.md)

    with av.open(str(video)) as container:
        if not container.streams.video:
            raise ExamError("video không có hình")
        stream = container.streams.video[0]
        container.seek(max(0, int(t / stream.time_base)), stream=stream, backward=True)
        last = None
        for frame in container.decode(stream):
            last = frame
            if frame.time is not None and frame.time >= t - 0.02:
                break
        if last is None:
            raise ExamError(f"không lấy được khung hình ở giây {t:.1f}")
        if max_width is not None and last.width > max_width:
            height = max(2, round(last.height * max_width / last.width / 2) * 2)
            last = last.reformat(width=max_width, height=height)
        rgb: np.ndarray = last.to_ndarray(format="rgb24")
        return rgb


# Cropping the picture (Q3-4) / document (Q8) out of the frame (PLAN_VIDEO_FIDELITY §2). The
# "screen background" is the per-pixel median of the countdown frames of the text-only questions:
# the title bar, logo and clock box are the same there, while the text moves. Measured on two
# sample-exam videos (1080p and 360p): pictures cover 31-37 % of the frame, documents 28-41 %.
BACKGROUND_QS = (1, 2, 5, 6, 7, 11)
MIN_BACKGROUND_FRAMES = 3
PLAIN_LEVEL = 225  # the page's own background (white) in every reference frame
CHANGED = 40  # per-channel difference that makes a pixel "content"
LINE_SHARE = {"picture": 0.15, "document": 0.01}  # content share of a row/column to keep it
CROP_SHARE = (0.08, 0.75)  # a "crop" of nearly the whole frame means another screen
CROP_ASPECT = (0.5, 3.0)


def crop_box(
    rgb: np.ndarray, background: np.ndarray, kind: str
) -> tuple[int, int, int, int] | None:
    """(left, top, right, bottom) of the content of `rgb` that is not part of the screen
    `background`, or None when the result does not look like one picture/document."""
    if rgb.shape != background.shape:
        return None
    plain = background.min(axis=2) > PLAIN_LEVEL
    content = (np.abs(rgb.astype(np.int16) - background).max(axis=2) > CHANGED) & plain
    h, w = content.shape
    rows = np.flatnonzero(content.mean(axis=1) > LINE_SHARE[kind])
    cols = np.flatnonzero(content.mean(axis=0) > LINE_SHARE[kind])
    if not len(rows) or not len(cols):
        return None
    pad = max(2, round(0.01 * w))
    left, top = max(0, int(cols[0]) - pad), max(0, int(rows[0]) - pad)
    right, bottom = min(w, int(cols[-1]) + 1 + pad), min(h, int(rows[-1]) + 1 + pad)
    share = (right - left) * (bottom - top) / (w * h)
    aspect = (right - left) / max(1, bottom - top)
    if not (CROP_SHARE[0] <= share <= CROP_SHARE[1] and CROP_ASPECT[0] <= aspect <= CROP_ASPECT[1]):
        return None
    return left, top, right, bottom


@lru_cache(maxsize=2)
def _background(video: str, times: tuple[float, ...]) -> np.ndarray | None:
    frames = []
    for t in times:
        try:
            frames.append(grab_frame(Path(video), t))
        except ExamError:
            continue
    if len(frames) < MIN_BACKGROUND_FRAMES or len({f.shape for f in frames}) != 1:
        return None
    return np.median(np.stack(frames), axis=0).astype(np.int16)


def screen_background(video: Path, items: list[dict[str, Any]]) -> np.ndarray | None:
    """The exam screen without its content, from the text-only questions' countdowns."""
    times = []
    for item in items:
        mark, play = item.get("prep_video_start"), item.get("play") or []
        if item.get("q") in BACKGROUND_QS and mark is not None and play:
            times.append(round(min(float(mark) + 1.0, float(play[-1][1]) - 0.1), 2))
    if len(times) < MIN_BACKGROUND_FRAMES:
        return None
    return _background(str(video), tuple(sorted(times)))


def frame_time(item: dict[str, Any]) -> float | None:
    """When the picture (Q3-4) or the document (Q8) fills the screen in the video.

    Middle of the preparation countdown for Q3-4 and of the reading countdown for Q8; without
    those marks, 2 s before the end of the last prompt segment (the picture is shown while the
    prompt plays).
    """
    play = item.get("play") or []
    if not play:
        return None
    play_end = float(play[-1][1])
    if item["q"] == 8 and item.get("reading_video_start") is not None:
        reading = float(item["reading_video_start"])
        reading_end = next((float(e) for s, e in play if s <= reading < e), play_end)
        return (reading + reading_end) / 2
    if item.get("prep_video_start") is not None:
        return (float(item["prep_video_start"]) + play_end) / 2
    return max(float(play[-1][0]), play_end - 2.0)


# --- plan -----------------------------------------------------------------------------------


@dataclass(frozen=True)
class Step:
    q: int
    kind: str  # "image" | "question_text" | "sample_answer_text"
    label: str


def _has_text(item: dict[str, Any], key: str) -> bool:
    return bool(str((item.get("text") or {}).get(key, "")).strip())


def plan_steps(items: list[dict[str, Any]]) -> list[Step]:
    """What is still missing and can be drafted from the marks, in question order."""
    steps: list[Step] = []
    for item in sorted(items, key=lambda i: i["q"]):
        q, task = item["q"], item.get("task")
        if not item.get("play"):
            continue
        if q in FRAME_QUESTIONS and not item.get("image"):
            what = "ảnh tài liệu" if q == 8 else "ảnh tranh"
            steps.append(Step(q, "image", f"Câu {q}: chụp {what}"))
        if task not in ("read_aloud", "describe_picture") and not _has_text(item, "question_text"):
            steps.append(Step(q, "question_text", f"Câu {q}: chép lời câu hỏi"))
        if item.get("sample_answer"):
            need_sample = not _has_text(item, "sample_answer_text")
            need_passage = task == "read_aloud" and not _has_text(item, "reference_text")
            if need_sample or need_passage:
                steps.append(Step(q, "sample_answer_text", f"Câu {q}: chép lời trả lời mẫu"))
    return steps


# Spoken cues of the test software that are not part of the question.
_CUES = re.compile(
    r"\b(?:please\s+)?begin\s+(?:preparing|speaking)(?:\s+now|\s+after\s+the\s+beep)?\s*[.!]?",
    re.IGNORECASE,
)


def clean_question(text: str | None) -> str | None:
    """Drop 'Begin preparing now.' and similar cues from a question transcript."""
    if not text:
        return None
    cleaned = re.sub(r"\s{2,}", " ", _CUES.sub(" ", text)).strip()
    return cleaned or None


def _transcribe_segments(
    video: Path, segments: list[list[float]], transcribe: Transcribe
) -> str | None:
    segs = [[float(s), min(float(e), float(s) + MAX_SEGMENT_S)] for s, e in segments if e > s]
    if not segs:
        return None
    audio = segments_audio(video, segs)
    if len(audio) < MIN_AUDIO_S * SAMPLE_RATE:
        return None
    text = transcribe(audio).strip()
    return text or None


def run_step(
    video: Path,
    item: dict[str, Any],
    step: Step,
    transcribe: Transcribe,
    items: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """One step's result: {"image": rel, "cropped": bool} or {"text": {key: value}} (may be
    empty). With all `items`, a picture/document is cropped out of the screen; the whole frame
    is kept as q{n}_full.png so the marker page can switch back to it."""
    if step.kind == "image":
        t = frame_time(item)
        if t is None:
            return {}
        rgb = grab_frame(video, t)
        background = screen_background(video, items) if items else None
        box = None
        if background is not None:
            box = crop_box(rgb, background, "document" if step.q == 8 else "picture")
        if box is None:
            return {"image": save_frame(video, step.q, encode_png(rgb)), "cropped": False}
        save_frame(video, step.q, encode_png(rgb), full=True)
        left, top, right, bottom = box
        crop = np.ascontiguousarray(rgb[top:bottom, left:right])
        return {"image": save_frame(video, step.q, encode_png(crop)), "cropped": True}
    if step.kind == "question_text":
        text = clean_question(_transcribe_segments(video, question_segments(item), transcribe))
        return {"text": {"question_text": text}} if text else {}
    text = _transcribe_segments(video, item.get("sample_answer") or [], transcribe)
    if not text:
        return {}
    out: dict[str, str] = {}
    if not _has_text(item, "sample_answer_text"):
        out["sample_answer_text"] = text
    if item.get("task") == "read_aloud" and not _has_text(item, "reference_text"):
        out["reference_text"] = text  # the teacher reads the passage aloud
    return {"text": out}


# --- background jobs ------------------------------------------------------------------------


@dataclass
class SplitJob:
    job_id: str
    total: int
    state: str = "running"  # running | done | failed
    done: int = 0
    step: str = ""
    error: str | None = None
    results: dict[int, dict[str, Any]] = field(default_factory=dict)
    problems: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "state": self.state,
            "done": self.done,
            "total": self.total,
            "step": self.step,
            "error": self.error,
            "items": [{"q": q, **r} for q, r in sorted(self.results.items())],
            "problems": self.problems,
        }


class SplitJobs:
    """At most one split at a time, in a daemon thread; the last few jobs are kept for polling."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, SplitJob] = {}

    def busy(self) -> bool:
        with self._lock:
            return any(j.state == "running" for j in self._jobs.values())

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.as_dict() if job else None

    def submit(
        self,
        video: Path,
        items: list[dict[str, Any]],
        transcribe: Transcribe,
        *,
        background: bool = True,
        on_done: Callable[[dict[str, Any]], None] | None = None,
        low_priority: bool = False,
    ) -> str:
        """`on_done(job_dict)` runs in the worker once every step finished (not on failure)."""
        steps = plan_steps(items)
        job = SplitJob(uuid.uuid4().hex[:12], total=len(steps))
        with self._lock:
            if any(j.state == "running" for j in self._jobs.values()):
                raise ExamError("đang tách một đề khác, đợi xong rồi thử lại")
            self._jobs[job.job_id] = job
            for old in [j for j in self._jobs.values() if j.state != "running"][:-MAX_JOBS_KEPT]:
                del self._jobs[old.job_id]
        by_q = {i["q"]: i for i in items}
        if background:
            threading.Thread(
                target=self._run,
                args=(job, video, by_q, steps, transcribe, on_done, low_priority),
                daemon=True,
            ).start()
        else:
            self._run(job, video, by_q, steps, transcribe, on_done)
        return job.job_id

    def _run(
        self,
        job: SplitJob,
        video: Path,
        by_q: dict[int, dict[str, Any]],
        steps: list[Step],
        transcribe: Transcribe,
        on_done: Callable[[dict[str, Any]], None] | None = None,
        low_priority: bool = False,
    ) -> None:
        if low_priority:
            from toeic_grader.pipeline.runner import lower_process_priority

            lower_process_priority()
        try:
            for step in steps:
                with self._lock:
                    job.step = step.label
                try:
                    out = run_step(video, by_q[step.q], step, transcribe, list(by_q.values()))
                except ExamError as exc:
                    out = {}
                    with self._lock:
                        job.problems.append(f"{step.label}: {exc}")
                with self._lock:
                    res = job.results.setdefault(step.q, {})
                    if "image" in out:
                        res["image"] = out["image"]
                        res["cropped"] = out.get("cropped", False)
                    if out.get("text"):
                        res.setdefault("text", {}).update(out["text"])
                    job.done += 1
            with self._lock:
                job.state, job.step = "done", ""
                finished = job.as_dict()
            if on_done is not None:
                on_done(finished)
        except Exception as exc:  # report any failure to the page
            with self._lock:
                job.state, job.error = "failed", str(exc) or exc.__class__.__name__
