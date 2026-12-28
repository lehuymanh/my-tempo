"""Rename an exam, move it to the trash and bring it back (the "⋯" menu on the home page).

Deleting never removes files at once: the exam's files move to `<exams_dir>/.trash/<token>/`
together with a `trash.json` saying where they came from, so "Hoàn tác" can put them back.
Trash older than `TRASH_DAYS` is removed when the app starts. The registry skips dot folders, so
exams in the trash are not listed.
"""

from __future__ import annotations

import json
import logging
import math
import os
import re
import shutil
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from importlib import resources
from pathlib import Path
from typing import Any

from toeic_grader.exams.common import write_json_atomic
from toeic_grader.exams.manifest import MANIFEST_NAME
from toeic_grader.exams.registry import ExamEntry
from toeic_grader.exams.timing import (
    SOURCE_NAME,
    TIMING_SUFFIX,
    VIDEO_SUFFIXES,
    timing_file_lock,
    timing_path_for,
)
from toeic_grader.exams.video_tools import assets_dir
from toeic_grader.exams.writing import WRITING_NAME

log = logging.getLogger(__name__)

TRASH_DIR = ".trash"
TRASH_INFO = "trash.json"
TRASH_DAYS = 7
TITLE_MAX = 120
_TOKEN = re.compile(r"^\d{8}T\d{6}Z-[0-9a-f]{8}$")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
BUSY_MESSAGE = (
    "File của đề đang được mở (có thể video đang phát ở một trang khác). Đóng trang đó rồi thử lại."
)


class ManageRejected(Exception):
    """A request the user can fix; `status` is the HTTP status to answer with."""

    def __init__(self, message: str, status: int = 400) -> None:
        super().__init__(message)
        self.status = status


def clean_title(title: str) -> str:
    text = " ".join(str(title).split())
    if not text:
        raise ManageRejected("Tên đề không được để trống")
    if len(text) > TITLE_MAX:
        raise ManageRejected(f"Tên đề dài quá {TITLE_MAX} ký tự")
    if _CONTROL.search(text):
        raise ManageRejected("Tên đề có ký tự không hợp lệ")
    return text


def bundled_sample_names() -> set[str]:
    """Folder names of the sample packs the app installs (they come back on every start)."""
    try:
        source = resources.files("toeic_grader") / "sample_exams"
        return {e.name for e in source.iterdir() if e.is_dir()}
    except (FileNotFoundError, OSError):
        return set()


def is_builtin(entry: ExamEntry) -> bool:
    return entry.kind in ("pack", "writing") and entry.folder.name in bundled_sample_names()


def _source_path(video: Path) -> Path | None:
    """The source.json that holds the title of a video with no timing file yet: the one next to
    it, only for the video named like its folder (the one the import made)."""
    return video.parent / SOURCE_NAME if video.stem == video.parent.name else None


def can_rename(entry: ExamEntry) -> bool:
    if entry.kind in ("pack", "writing"):
        return True
    assert entry.video is not None
    return timing_path_for(entry.video).is_file() or _source_path(entry.video) is not None


def rename(entry: ExamEntry, title: str) -> str:
    """Set the title in manifest.json (pack), writing.json or the timing file (video). A video
    with no marks yet keeps it in the source.json next to it, where the list reads it.
    Returns the new title."""
    text = clean_title(title)
    missing_ok = False
    if entry.kind == "pack":
        path = entry.folder / MANIFEST_NAME
    elif entry.kind == "writing":
        path = entry.folder / WRITING_NAME
    else:
        assert entry.video is not None
        path = timing_path_for(entry.video)
        if not path.is_file():
            source = _source_path(entry.video)
            if source is None:
                raise ManageRejected(
                    "Đề chưa được đánh dấu chỗ bắt đầu câu. Đánh dấu trước rồi đổi tên.", 409
                )
            path, missing_ok = source, True
    with timing_file_lock(path):  # a background auto split may be merging into the same file
        data: Any = {}
        if not (missing_ok and not path.exists()):
            try:
                data = json.loads(path.read_text("utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                raise ManageRejected("File đề đang lỗi, không đổi tên được", 409) from exc
        if not isinstance(data, dict):
            raise ManageRejected("File đề đang lỗi, không đổi tên được", 409)
        data["title"] = text
        try:
            write_json_atomic(path, data)
        except PermissionError as exc:
            raise ManageRejected(BUSY_MESSAGE, 409) from exc
    return text


def _paths_to_move(exams_dir: Path, entry: ExamEntry) -> list[Path]:
    if entry.kind in ("pack", "writing"):
        return [entry.folder]
    assert entry.video is not None
    folder = entry.video.parent
    others = [
        p
        for p in folder.iterdir()
        if p != entry.video and p.is_file() and p.suffix.lower() in VIDEO_SUFFIXES
    ]
    if folder.parent == exams_dir and not others and not (folder / MANIFEST_NAME).exists():
        return [folder]  # the usual layout: one imported video per folder
    paths = [entry.video, timing_path_for(entry.video), assets_dir(entry.video)]
    return [p for p in paths if p.exists()]


def move_to_trash(exams_dir: Path, entry: ExamEntry) -> dict[str, Any]:
    """Move the exam's files to the trash. Returns {token, title} for restore()."""
    if is_builtin(entry):
        raise ManageRejected(
            "Đây là đề mẫu có sẵn của app; mở lại app sẽ có lại nên không xóa.", 409
        )
    paths = _paths_to_move(exams_dir, entry)
    if not paths:
        raise ManageRejected("Không tìm thấy file của đề", 404)
    token = f"{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{uuid.uuid4().hex[:8]}"
    dest = exams_dir / TRASH_DIR / token
    dest.mkdir(parents=True)
    items = [{"name": p.name, "from": p.relative_to(exams_dir).as_posix()} for p in paths]
    info = {
        "exam_id": entry.id,
        "title": entry.title,
        "deleted_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "items": items,
    }
    write_json_atomic(dest / TRASH_INFO, info)
    moved: list[tuple[Path, Path]] = []
    try:
        for p in paths:
            target = dest / p.name
            os.replace(p, target)
            moved.append((target, p))
    except OSError as exc:
        for target, original in reversed(moved):  # put back what already moved
            try:
                os.replace(target, original)
            except OSError:
                log.warning("could not put back %s", original.name)
        shutil.rmtree(dest, ignore_errors=True)
        raise ManageRejected(BUSY_MESSAGE, 409) from exc
    return {"token": token, "title": entry.title, "exam_id": entry.id}


def _trash_entry(exams_dir: Path, token: str) -> tuple[Path, dict[str, Any]]:
    if not _TOKEN.match(token):
        raise ManageRejected("Mã thùng rác không hợp lệ")
    dest = exams_dir / TRASH_DIR / token
    try:
        info = json.loads((dest / TRASH_INFO).read_text("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManageRejected("Không còn đề này trong thùng rác", 404) from exc
    return dest, info


def restore(exams_dir: Path, token: str) -> dict[str, Any]:
    """Put a trashed exam back where it was; when that place is taken, next to it under a free
    name (nothing is overwritten). Returns {exam_id, title, renamed}."""
    dest, info = _trash_entry(exams_dir, token)
    root = exams_dir.resolve()
    dest_root = dest.resolve()
    moves: list[tuple[Path, Path]] = []
    try:
        items = info.get("items", [])
        if not isinstance(items, list):
            raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409)
        for item in items:
            name = item["name"]
            rel_from = item["from"]
            if (
                not isinstance(name, str)
                or not name
                or name in (".", "..")
                or "/" in name
                or "\\" in name
                or "\x00" in name
                or Path(name).name != name
                or not isinstance(rel_from, str)
                or not rel_from
                or "\x00" in rel_from
            ):
                raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409)
            source = (dest / name).resolve()
            original = (exams_dir / rel_from).resolve()
            if source.parent != dest_root or root not in original.parents or not source.exists():
                raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409)
            moves.append((source, original))
    except (KeyError, TypeError, AttributeError) as exc:
        raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409) from exc
    if any(original.exists() for _, original in moves):
        new_id = _restore_beside(exams_dir, info, moves)
        shutil.rmtree(dest, ignore_errors=True)
        return {"exam_id": new_id, "title": info.get("title"), "renamed": True}
    for source, original in moves:
        original.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, original)
    shutil.rmtree(dest, ignore_errors=True)
    return {"exam_id": info.get("exam_id"), "title": info.get("title"), "renamed": False}


def _free_suffix(taken: Callable[[str], bool], base: str) -> str:
    """base-2, base-3, ... the first one that is not taken."""
    n = 2
    while taken(f"{base}-{n}"):
        n += 1
    return f"{base}-{n}"


def _rename_in_json(value: Any, old: str, new: str) -> Any:
    """Every text that starts with the old assets folder name now starts with the new one."""
    if isinstance(value, str):
        prefix = f"{old}_assets/"
        return f"{new}_assets/" + value[len(prefix) :] if value.startswith(prefix) else value
    if isinstance(value, list):
        return [_rename_in_json(v, old, new) for v in value]
    if isinstance(value, dict):
        return {k: _rename_in_json(v, old, new) for k, v in value.items()}
    return value


def _retarget_timing(timing: Path, old_stem: str, new_stem: str, video_name: str) -> None:
    """After a video, its timing file and assets folder got a new name: the timing file names
    the video and its pictures, so those names follow."""
    if not timing.is_file():
        return
    try:
        data = json.loads(timing.read_text("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError):
        return  # a damaged file stays as it is; it was damaged before
    if not isinstance(data, dict):
        return
    data = _rename_in_json(data, old_stem, new_stem)
    if "video" in data:
        data["video"] = video_name
    write_json_atomic(timing, data)


def _fix_test_id(folder: Path, name: str, old: str, new: str) -> None:
    path = folder / name
    try:
        data = json.loads(path.read_text("utf-8"))
        if isinstance(data, dict) and data.get("test_id") == old[:64]:
            data["test_id"] = new[:64]
            write_json_atomic(path, data)
    except (OSError, ValueError):
        pass


def _undo(done: list[tuple[Path, Path]]) -> None:
    for now, before in reversed(done):
        try:
            os.replace(now, before)
        except OSError:
            log.warning("could not put back %s", before.name)


def _restore_beside(
    exams_dir: Path, info: dict[str, Any], moves: list[tuple[Path, Path]]
) -> str | None:
    """The old place is taken: bring the exam back under a free folder or file name."""
    exam_id = str(info.get("exam_id") or "")
    kind, _, rest = exam_id.partition(":")
    done: list[tuple[Path, Path]] = []
    try:
        if kind in ("pack", "writing") and len(moves) == 1:
            source, original = moves[0]
            name = _free_suffix(lambda n: (original.parent / n).exists(), original.name)
            os.replace(source, original.parent / name)
            done.append((original.parent / name, source))
            _fix_test_id(
                original.parent / name,
                MANIFEST_NAME if kind == "pack" else WRITING_NAME,
                original.name,
                name,
            )
            return f"{kind}:{name}"
        if kind == "video":
            folder_name, _, video_name = rest.partition("/")
            suffix = Path(video_name).suffix
            old_stem = Path(video_name).stem
            if len(moves) == 1 and moves[0][0].is_dir() and moves[0][1].name == folder_name:
                return _restore_video_folder(moves[0], done, folder_name, old_stem, suffix)
            parent = moves[0][1].parent
            stem = _free_suffix(
                lambda n: any(
                    (parent / (n + end)).exists() for end in (suffix, TIMING_SUFFIX, "_assets")
                ),
                old_stem,
            )
            for source, original in moves:
                end = original.name[len(old_stem) :] if original.name.startswith(old_stem) else ""
                target = parent / (stem + end) if end else original
                if target.exists():
                    raise ManageRejected("Không khôi phục được vì chỗ đó đã có file", 409)
                os.replace(source, target)
                done.append((target, source))
            video = stem + suffix
            _retarget_timing(parent / (stem + TIMING_SUFFIX), old_stem, stem, video)
            return f"video:{folder_name}/{video}"
    except OSError as exc:
        _undo(done)
        raise ManageRejected(BUSY_MESSAGE, 409) from exc
    except ManageRejected:
        _undo(done)
        raise
    raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409)


def _restore_video_folder(
    move: tuple[Path, Path], done: list[tuple[Path, Path]], old: str, old_stem: str, suffix: str
) -> str:
    source, original = move
    name = _free_suffix(lambda n: (original.parent / n).exists(), old)
    target = original.parent / name
    os.replace(source, target)
    done.append((target, source))
    video = f"{old_stem}{suffix}"
    if old_stem == old:  # the list reads the kept title only from a video named like its folder
        pairs = [
            (f"{old}{suffix}", f"{name}{suffix}"),
            (f"{old}{TIMING_SUFFIX}", f"{name}{TIMING_SUFFIX}"),
            (f"{old}_assets", f"{name}_assets"),
        ]
        for before, after in pairs:
            if (target / before).exists():
                if (target / after).exists():
                    raise ManageRejected("Không khôi phục được vì chỗ đó đã có file", 409)
                os.replace(target / before, target / after)
                done.append((target / after, target / before))
        video = f"{name}{suffix}"
        _retarget_timing(target / f"{name}{TIMING_SUFFIX}", old, name, video)
    return f"video:{name}/{video}"


def list_trash(exams_dir: Path, now: datetime | None = None) -> list[dict[str, Any]]:
    """The exams in the trash, newest first: token, title, exam_id, kind, deleted_at, days_left.
    A broken entry (no readable trash.json) is left out."""
    trash = exams_dir / TRASH_DIR
    if not trash.is_dir():
        return []
    now = now or datetime.now(UTC)
    rows: list[tuple[datetime, dict[str, Any]]] = []
    for entry in trash.iterdir():
        if not entry.is_dir() or not _TOKEN.match(entry.name):
            continue
        try:
            info = json.loads((entry / TRASH_INFO).read_text("utf-8"))
            exam_id = info["exam_id"]
            if not isinstance(exam_id, str) or not isinstance(info.get("items"), list):
                continue
            title = info.get("title")
            deleted = _deleted_at(info, entry)
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue
        left = math.ceil((deleted + timedelta(days=TRASH_DAYS) - now).total_seconds() / 86400)
        rows.append(
            (
                deleted,
                {
                    "token": entry.name,
                    "title": title if isinstance(title, str) and title else exam_id,
                    "exam_id": exam_id,
                    "kind": exam_id.partition(":")[0],
                    "deleted_at": deleted.isoformat(timespec="seconds"),
                    "days_left": max(0, left),
                },
            )
        )
    rows.sort(key=lambda row: row[0], reverse=True)
    return [row for _, row in rows]


def _deleted_at(info: dict[str, Any], entry: Path) -> datetime:
    try:
        deleted = datetime.fromisoformat(info["deleted_at"])
    except (ValueError, KeyError, TypeError):
        return datetime.fromtimestamp(entry.stat().st_mtime, UTC)
    return deleted if deleted.tzinfo else deleted.replace(tzinfo=UTC)


def purge_trash(exams_dir: Path, days: int = TRASH_DAYS, now: datetime | None = None) -> list[str]:
    """Remove trash entries older than `days`. Returns the tokens removed."""
    trash = exams_dir / TRASH_DIR
    if not trash.is_dir():
        return []
    ref = now or datetime.now(UTC)
    if ref.tzinfo is None:
        ref = ref.replace(tzinfo=UTC)
    cutoff = ref - timedelta(days=days)
    removed = []
    for entry in trash.iterdir():
        if not entry.is_dir():
            continue
        try:
            info = json.loads((entry / TRASH_INFO).read_text("utf-8"))
        except (OSError, ValueError, json.JSONDecodeError):
            info = {}
        if not isinstance(info, dict):
            info = {}
        if _deleted_at(info, entry) < cutoff:
            shutil.rmtree(entry, ignore_errors=True)
            removed.append(entry.name)
    return removed
