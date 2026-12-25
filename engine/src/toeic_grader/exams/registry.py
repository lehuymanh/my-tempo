"""Discover exams under the exams directory.

Layout: <exams_dir>/<folder>/manifest.json for test packs,
<exams_dir>/<folder>/<video>.mp4 (+ optional <video>.timing.json) for free-video exams, and
<exams_dir>/<folder>/writing.json for TOEIC Writing packs.
Clients only ever pass opaque ids; paths are looked up here, never built from client input.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from toeic_grader.exams.common import ExamError
from toeic_grader.exams.manifest import MANIFEST_NAME, TestPack, load_pack
from toeic_grader.exams.timing import (
    VIDEO_SUFFIXES,
    VideoExam,
    load_video_exam,
    timing_path_for,
)
from toeic_grader.exams.writing import WRITING_NAME, WritingPack, load_writing

ExamKind = Literal["pack", "video", "writing"]


@dataclass(frozen=True)
class ExamEntry:
    id: str
    kind: ExamKind
    title: str
    folder: Path
    video: Path | None = None
    ready: bool = True
    problems: tuple[str, ...] = ()


def _folders(exams_dir: Path) -> list[Path]:
    if not exams_dir.is_dir():
        return []
    return sorted(p for p in exams_dir.iterdir() if p.is_dir() and not p.name.startswith("."))


def discover(exams_dir: Path) -> list[ExamEntry]:
    entries: list[ExamEntry] = []
    for folder in _folders(exams_dir):
        if (folder / WRITING_NAME).is_file():
            try:
                wp = load_writing(folder)
                entries.append(ExamEntry(f"writing:{folder.name}", "writing", wp.title, folder))
            except ExamError as exc:
                problems = tuple(exc.report.errors if exc.report else [str(exc)])
                entries.append(
                    ExamEntry(
                        f"writing:{folder.name}",
                        "writing",
                        folder.name,
                        folder,
                        None,
                        False,
                        problems,
                    )
                )
        if (folder / MANIFEST_NAME).is_file():
            try:
                pack = load_pack(folder)
                entries.append(ExamEntry(f"pack:{folder.name}", "pack", pack.title, folder))
            except ExamError as exc:
                problems = tuple(exc.report.errors if exc.report else [str(exc)])
                entries.append(
                    ExamEntry(
                        f"pack:{folder.name}", "pack", folder.name, folder, None, False, problems
                    )
                )
        for video in sorted(folder.iterdir()):
            if not video.is_file() or video.suffix.lower() not in VIDEO_SUFFIXES:
                continue
            exam_id = f"video:{folder.name}/{video.name}"
            timing = timing_path_for(video)
            if not timing.is_file():
                entries.append(
                    ExamEntry(
                        exam_id,
                        "video",
                        video.stem,
                        folder,
                        video,
                        False,
                        ("chưa đánh dấu chỗ bắt đầu câu",),
                    )
                )
                continue
            try:
                exam = load_video_exam(timing)
                entries.append(ExamEntry(exam_id, "video", exam.title, folder, video))
            except ExamError as exc:
                problems = tuple(exc.report.errors if exc.report else [str(exc)])
                entries.append(
                    ExamEntry(exam_id, "video", video.stem, folder, video, False, problems)
                )
    return entries


def find(exams_dir: Path, exam_id: str) -> ExamEntry:
    for entry in discover(exams_dir):
        if entry.id == exam_id:
            return entry
    raise KeyError(exam_id)


def load(entry: ExamEntry) -> TestPack | VideoExam | WritingPack:
    if entry.kind == "pack":
        return load_pack(entry.folder)
    if entry.kind == "writing":
        return load_writing(entry.folder)
    assert entry.video is not None
    return load_video_exam(timing_path_for(entry.video))
