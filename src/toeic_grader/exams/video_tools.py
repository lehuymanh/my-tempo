"""Turn a marked sample video into practice material (PLAN_PHASE_2 §10).

Everything stays in the user's exams folder: captured frames, draft transcripts and exported
test packs are copies of the user's own video and never go into the repository.
"""

from __future__ import annotations

import json
import re
import shutil
import wave
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import MANIFEST_NAME, validate_pack
from toeic_grader.exams.timing import timing_path_for
from toeic_grader.exams.timings import STANDARD

SAMPLE_RATE = 16000
MAX_FRAME_BYTES = 8 * 1024 * 1024
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
# Questions whose captured frame is used: picture for Q3-4, document for Q8 (shared by 8-10).
FRAME_QUESTIONS = (3, 4, 8)


def assets_dir(video: Path) -> Path:
    return video.parent / f"{video.stem}_assets"


def save_frame(video: Path, q: int, png: bytes, *, full: bool = False) -> str:
    """Store a captured frame; returns its path relative to the video's folder. `full` stores
    the uncropped frame next to an automatic crop (q{n}_full.png)."""
    if q not in FRAME_QUESTIONS:
        raise ExamError("chỉ chụp ảnh cho câu 3, 4 (tranh) và câu 8 (tài liệu)")
    if not png.startswith(PNG_MAGIC) or len(png) > MAX_FRAME_BYTES:
        raise ExamError("ảnh chụp phải là PNG nhỏ hơn 8 MB")
    folder = assets_dir(video)
    folder.mkdir(exist_ok=True)
    name = f"q{q}_full.png" if full else f"q{q}.png"
    (folder / name).write_bytes(png)
    return f"{folder.name}/{name}"


def extract_audio(video: Path, start: float, end: float) -> np.ndarray:
    """Decode [start, end] of the video's audio as 16 kHz mono float32 (PyAV)."""
    import av  # bundled with faster-whisper (FFmpeg; see LICENSES.md)

    out: list[np.ndarray] = []
    with av.open(str(video)) as container:
        if not container.streams.audio:
            raise ExamError("video không có tiếng")
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
        container.seek(max(0, int((start - 1.0) / stream.time_base)), stream=stream)
        for frame in container.decode(stream):
            if frame.time is None:
                continue
            if frame.time > end:
                break
            for res in resampler.resample(frame):
                t0 = float(res.time) if res.time is not None else frame.time
                data = res.to_ndarray().reshape(-1)
                times = t0 + np.arange(len(data)) / SAMPLE_RATE
                keep = (times >= start) & (times < end)
                if keep.any():
                    out.append(data[keep])
    if not out:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(out).astype(np.float32)


def question_segments(item: dict[str, Any]) -> list[list[float]]:
    """Prompt segments that hold the spoken question: without Q8's document-reading part and
    without the preparation countdown at the end."""
    play = [list(s) for s in item["play"]]
    reading = item.get("reading_video_start")
    if reading is not None:
        idx = next((i for i, (s, e) in enumerate(play) if s <= reading < e), None)
        if idx is not None:
            play = play[idx + 1 :]
    prep = item.get("prep_video_start")
    if prep is not None and play and play[-1][0] <= prep < play[-1][1]:
        play[-1][1] = prep
    return [s for s in play if s[1] - s[0] > 0.05]


def segments_audio(video: Path, segments: list[list[float]]) -> np.ndarray:
    parts = [extract_audio(video, s, e) for s, e in segments]
    gap = np.zeros(int(0.3 * SAMPLE_RATE), dtype=np.float32)
    joined: list[np.ndarray] = []
    for p in parts:
        if joined:
            joined.append(gap)
        joined.append(p)
    return np.concatenate(joined) if joined else np.zeros(0, dtype=np.float32)


LOUDNESS_MAX_S = 240.0  # enough prompt speech for a stable level, decoded in a second or two


def prompt_level_dbfs(video: Path, items: list[dict[str, Any]]) -> float | None:
    """Speech level of the prompt segments (dBFS over 20 ms frames more than 10 dB above the
    quietest fifth), so the exam page can play every video at the same loudness."""
    segments: list[list[float]] = []
    total = 0.0
    for item in sorted(items, key=lambda i: int(i["q"])):
        for start, end in item.get("play") or []:
            if total < LOUDNESS_MAX_S and float(end) > float(start):
                segments.append([float(start), float(end)])
                total += float(end) - float(start)
    if not segments:
        return None
    x = segments_audio(video, segments)
    frame = SAMPLE_RATE // 50
    n = len(x) // frame
    if n == 0:
        return None
    power = np.mean(x[: n * frame].reshape(n, frame).astype(np.float64) ** 2, axis=1)
    floor = float(np.percentile(power, 20))
    voiced = power[(power > floor * 10) & (power > 1e-7)]
    return round(10 * float(np.log10(voiced.mean())), 1) if len(voiced) else None


def write_wav(path: Path, x: np.ndarray) -> None:
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def _pack_id(stem: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9_.-]+", "-", stem).strip("-.") or "video"
    return f"{clean[:50]}-pack"


def export_pack(video: Path, exams_dir: Path) -> tuple[Path, ValidationReport]:
    """Write <exams_dir>/<video>-pack/ with manifest.json, images and question audio.

    Question audio is cut from the marked prompt segments; text comes from the marker's text
    fields. Raises ExamError listing what is missing when the pack would be invalid.
    """
    timing = json.loads(timing_path_for(video).read_text("utf-8"))
    items_by_q = {int(i["q"]): i for i in timing["items"]}
    missing: list[str] = []
    for q, spec in STANDARD.items():
        item = items_by_q[q]
        text = item.get("text") or {}
        if spec.task == "read_aloud" and not text.get("reference_text"):
            missing.append(f"câu {q}: thiếu đoạn văn (reference_text)")
        if spec.task == "describe_picture" and not item.get("image"):
            missing.append(f"câu {q}: chưa chụp ảnh tranh")
        if spec.task in ("respond_questions", "respond_info", "express_opinion") and not text.get(
            "question_text"
        ):
            missing.append(f"câu {q}: thiếu câu hỏi (question_text)")
    if not items_by_q[8].get("image"):
        missing.append("câu 8: chưa chụp ảnh tài liệu")
    if missing:
        report = ValidationReport()
        for m in missing:
            report.error("xuất gói đề", m)
        raise ExamError("Chưa đủ nội dung để xuất gói đề", report)

    target = exams_dir / _pack_id(video.stem)
    tmp = target.with_name(target.name + ".tmp")
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir(parents=True)
    out_items: list[dict[str, Any]] = []
    for q, spec in STANDARD.items():
        item = items_by_q[q]
        text = item.get("text") or {}
        entry: dict[str, Any] = {
            "q": q,
            "task": spec.task,
            "prep_s": spec.prep_s,
            "resp_s": spec.resp_s,
        }
        if spec.task == "read_aloud":
            entry["reference_text"] = text["reference_text"]
        if spec.task == "describe_picture":
            shutil.copy2(video.parent / item["image"], tmp / f"q{q}.png")
            entry["image"] = f"q{q}.png"
        if spec.task in ("respond_questions", "respond_info", "express_opinion"):
            entry["question_text"] = text["question_text"]
            audio = segments_audio(video, question_segments(item))
            if len(audio):
                write_wav(tmp / f"q{q}_question.wav", audio)
                entry["question_audio"] = f"q{q}_question.wav"
        if spec.task == "respond_questions" and text.get("context"):
            entry["context"] = text["context"]
        if q == 8:
            shutil.copy2(video.parent / items_by_q[8]["image"], tmp / "q8_document.png")
            entry["document_image"] = "q8_document.png"
        out_items.append(entry)
    manifest = {
        "test_id": target.name,
        "title": f"{timing.get('title') or video.stem} (gói đề từ video)",
        "items": out_items,
    }
    (tmp / MANIFEST_NAME).write_text(json.dumps(manifest, ensure_ascii=False, indent=2), "utf-8")
    report, _ = validate_pack(tmp)
    if not report.ok:
        shutil.rmtree(tmp)
        raise ExamError("Gói đề xuất ra không hợp lệ", report)
    if target.exists():
        shutil.rmtree(target)
    tmp.rename(target)
    return target, report
