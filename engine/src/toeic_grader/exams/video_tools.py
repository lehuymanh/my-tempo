"""Turn a marked sample video into practice material.

Everything stays in the user's exams folder: captured frames, draft transcripts and exported
test packs are copies of the user's own video and never go into the repository.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import re
import shutil
import time
import wave
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import MANIFEST_NAME, validate_pack
from toeic_grader.exams.timing import timing_path_for, video_title
from toeic_grader.exams.timings import STANDARD

SAMPLE_RATE = 16000
MAX_FRAME_BYTES = 8 * 1024 * 1024
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
# Questions whose captured frame is used: picture for Q3-4, document for Q8 (shared by 8-10).
FRAME_QUESTIONS = (3, 4, 8)


def assets_dir(video: Path) -> Path:
    return video.parent / f"{video.stem}_assets"


# Picture files: "q3-1a2b3c4d.png" (8 hex of the content, a new file for every capture), the
# uncropped "q3_full.png", and the older "q3.png" that exams made before keep using.
FRAME_NAME = re.compile(r"^q(3|4|8)(-[0-9a-f]{8}|_full)?\.png$")
_HASHED_NAME = re.compile(r"^q(?:3|4|8)-[0-9a-f]{8}\.png$")
STALE_FRAME_S = 30 * 24 * 3600  # the marker page keeps an unsaved draft (and its pictures) for days


def frame_file(video: Path, q: int, image: str | None) -> Path | None:
    """The picture file `image` (a path as stored in the timing file) names for question `q`,
    or None when it is not a plain picture name of this video's assets folder for that question."""
    if not isinstance(image, str) or not image or "\\" in image or "\x00" in image:
        return None
    parts = image.split("/")
    if len(parts) == 2 and parts[0] == assets_dir(video).name:
        parts = parts[1:]
    if len(parts) != 1:
        return None
    match = FRAME_NAME.match(parts[0])
    if match is None or int(match.group(1)) != q:
        return None
    return assets_dir(video) / parts[0]


def save_frame(video: Path, q: int, png: bytes, *, full: bool = False) -> str:
    """Store a captured frame; returns its path relative to the video's folder. Every capture is a
    new file named by its content (q{n}-<8 hex>.png), so an earlier picture is never overwritten
    and "undo" can bring it back. `full` stores the uncropped frame next to an automatic crop
    (q{n}_full.png)."""
    if q not in FRAME_QUESTIONS:
        raise ExamError("chỉ chụp ảnh cho câu 3, 4 (tranh) và câu 8 (tài liệu)")
    if not png.startswith(PNG_MAGIC) or len(png) > MAX_FRAME_BYTES:
        raise ExamError("ảnh chụp phải là PNG nhỏ hơn 8 MB")
    folder = assets_dir(video)
    folder.mkdir(exist_ok=True)
    name = f"q{q}_full.png" if full else f"q{q}-{hashlib.sha256(png).hexdigest()[:8]}.png"
    target = folder / name
    if not full and target.is_file():
        with contextlib.suppress(OSError):
            os.utime(target)  # the same picture again: counts as new for the clean-up
    else:
        target.write_bytes(png)
    return f"{folder.name}/{name}"


def clean_old_frames(video: Path) -> int:
    """Remove pictures (new name pattern only) that no saved timing file names and that are older
    than 30 days. Younger ones may still belong to a page's unsaved draft or undo list. Returns how
    many files were removed; never raises."""
    folder = assets_dir(video)
    if not folder.is_dir():
        return 0
    try:
        data = json.loads(timing_path_for(video).read_text("utf-8"))
        items = data.get("items") if isinstance(data, dict) else None
    except (OSError, ValueError):
        return 0  # no readable timing file: do not guess what is in use
    if not isinstance(items, list):
        return 0
    used = set()
    for item in items:
        image = item.get("image") if isinstance(item, dict) else None
        if isinstance(image, str):
            used.add(image.rsplit("/", 1)[-1])
    removed = 0
    cutoff = time.time() - STALE_FRAME_S
    try:
        files = list(folder.iterdir())
    except OSError:
        return 0
    for path in files:
        if not _HASHED_NAME.match(path.name) or path.name in used:
            continue
        try:
            if path.is_file() and path.stat().st_mtime < cutoff:
                path.unlink()
                removed += 1
        except OSError:
            continue
    return removed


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


def _resolve_exam_image(video_dir: Path, q: int, image: Any) -> Path:
    if not isinstance(image, str) or not image or "\x00" in image:
        raise ExamError(f"Đường dẫn ảnh câu {q} không hợp lệ")
    root = video_dir.resolve()
    path = (video_dir / image).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise ExamError(f"Ảnh câu {q} không hợp lệ hoặc nằm ngoài thư mục đề")
    return path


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
            missing.append(f"câu {q}: chưa có đoạn văn để đọc")
        if spec.task == "describe_picture" and not item.get("image"):
            missing.append(f"câu {q}: chưa chụp ảnh tranh")
        if spec.task in ("respond_questions", "respond_info", "express_opinion") and not text.get(
            "question_text"
        ):
            missing.append(f"câu {q}: chưa có câu hỏi")
    if not items_by_q[8].get("image"):
        missing.append("câu 8: chưa chụp ảnh tài liệu")
    if missing:
        report = ValidationReport()
        for m in missing:
            report.error("xuất gói đề", m)
        raise ExamError("Chưa đủ nội dung để xuất gói đề", report)

    image_paths: dict[int, Path] = {}
    for q in FRAME_QUESTIONS:
        image_paths[q] = _resolve_exam_image(video.parent, q, items_by_q[q]["image"])

    target = exams_dir / _pack_id(video.stem)
    tmp = target.with_name(f".{target.name}.new")  # dot folders are skipped by the exam list
    old = target.with_name(f".{target.name}.old")
    _recover_pack(target, old, tmp)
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
            shutil.copy2(image_paths[q], tmp / f"q{q}.png")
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
            shutil.copy2(image_paths[8], tmp / "q8_document.png")
            entry["document_image"] = "q8_document.png"
        out_items.append(entry)
    manifest = {
        "test_id": target.name,
        "title": kept_pack_title(target)
        or f"{timing.get('title') or video_title(video)} (gói đề từ video)",
        "items": out_items,
    }
    (tmp / MANIFEST_NAME).write_text(json.dumps(manifest, ensure_ascii=False, indent=2), "utf-8")
    report, _ = validate_pack(tmp)
    if not report.ok:
        shutil.rmtree(tmp)
        raise ExamError("Gói đề xuất ra không hợp lệ", report)
    _swap_in(tmp, target, old)
    return target, report


def kept_pack_title(target: Path) -> str | None:
    """The title of the pack an earlier export left at `target`, so exporting again does not
    take back the name the learner gave it. None when there is no such pack."""
    try:
        data = json.loads((target / MANIFEST_NAME).read_text("utf-8"))
    except (OSError, ValueError):
        return None
    title = data.get("title") if isinstance(data, dict) else None
    return title.strip() if isinstance(title, str) and title.strip() else None


def _recover_pack(target: Path, old: Path, tmp: Path) -> None:
    """Before a new export: put back an old pack a failed export had moved aside, and drop what
    earlier failed exports left (also the "<name>.tmp" folder older versions used)."""
    if old.exists() and not target.exists():
        with contextlib.suppress(OSError):
            old.rename(target)
    legacy = target.with_name(target.name + ".tmp")
    for leftover in (tmp, old, legacy):
        if leftover.exists():
            shutil.rmtree(leftover, ignore_errors=True)


def _swap_in(tmp: Path, target: Path, old: Path) -> None:
    """Put the finished pack `tmp` in place of `target` without ever losing the old one: the old
    folder is moved aside, the new one renamed in, and only then is the old one removed. A step
    that fails (a file held open on Windows) puts the old pack back."""
    held = ExamError(
        "Không thay được gói đề cũ vì có chương trình khác đang mở một tệp trong đó. "
        "Gói cũ vẫn còn nguyên: đóng chương trình đó rồi xuất lại."
    )
    if not target.exists():
        try:
            tmp.rename(target)
        except OSError as exc:
            shutil.rmtree(tmp, ignore_errors=True)
            raise held from exc
        return
    try:
        target.rename(old)
    except OSError as exc:
        shutil.rmtree(tmp, ignore_errors=True)
        raise held from exc
    try:
        tmp.rename(target)
    except OSError as exc:
        with contextlib.suppress(OSError):
            old.rename(target)  # put the old pack back
        shutil.rmtree(tmp, ignore_errors=True)
        raise held from exc
    shutil.rmtree(old, ignore_errors=True)  # a file still held: the next export cleans up
