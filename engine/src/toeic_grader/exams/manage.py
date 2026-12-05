"""Rename an exam, move it to the trash and bring it back (the "⋯" menu on the home page).

Deleting never removes files at once: the exam's files move to `<exams_dir>/.trash/<token>/`
together with a `trash.json` saying where they came from, so "Hoàn tác" can put them back.
Trash older than `TRASH_DAYS` is removed when the app starts. The registry skips dot folders, so
exams in the trash are not listed.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import uuid
from datetime import UTC, datetime, timedelta
from importlib import resources
from pathlib import Path
from typing import Any

from toeic_grader.exams.manifest import MANIFEST_NAME
from toeic_grader.exams.registry import ExamEntry
from toeic_grader.exams.timing import VIDEO_SUFFIXES, timing_path_for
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


def _write_json(path: Path, data: dict[str, Any]) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def rename(entry: ExamEntry, title: str) -> str:
    """Set the title in manifest.json (pack) or the timing file (video). Returns the new title."""
    text = clean_title(title)
    if entry.kind == "pack":
        path = entry.folder / MANIFEST_NAME
    elif entry.kind == "writing":
        path = entry.folder / WRITING_NAME
    else:
        assert entry.video is not None
        path = timing_path_for(entry.video)
        if not path.is_file():
            raise ManageRejected(
                "Đề chưa có file mốc. Mở Xem & sửa đề để đánh dấu mốc trước rồi đổi tên.", 409
            )
    try:
        data = json.loads(path.read_text("utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ManageRejected("File đề đang lỗi, không đổi tên được", 409) from exc
    if not isinstance(data, dict):
        raise ManageRejected("File đề đang lỗi, không đổi tên được", 409)
    data["title"] = text
    try:
        _write_json(path, data)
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
    _write_json(dest / TRASH_INFO, info)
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
    """Put a trashed exam back where it was. Returns {exam_id, title}."""
    dest, info = _trash_entry(exams_dir, token)
    root = exams_dir.resolve()
    moves: list[tuple[Path, Path]] = []
    for item in info.get("items", []):
        source = dest / str(item["name"])
        original = (exams_dir / str(item["from"])).resolve()
        if root not in original.parents or not source.exists():
            raise ManageRejected("Dữ liệu thùng rác bị hỏng, không khôi phục được", 409)
        if original.exists():
            raise ManageRejected("Chỗ cũ của đề đã có file khác, không khôi phục được", 409)
        moves.append((source, original))
    for source, original in moves:
        original.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, original)
    shutil.rmtree(dest, ignore_errors=True)
    return {"exam_id": info.get("exam_id"), "title": info.get("title")}


def purge_trash(exams_dir: Path, days: int = TRASH_DAYS, now: datetime | None = None) -> list[str]:
    """Remove trash entries older than `days`. Returns the tokens removed."""
    trash = exams_dir / TRASH_DIR
    if not trash.is_dir():
        return []
    cutoff = (now or datetime.now(UTC)) - timedelta(days=days)
    removed = []
    for entry in trash.iterdir():
        if not entry.is_dir():
            continue
        try:
            info = json.loads((entry / TRASH_INFO).read_text("utf-8"))
            deleted = datetime.fromisoformat(info["deleted_at"])
        except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError):
            deleted = datetime.fromtimestamp(entry.stat().st_mtime, UTC)
        if deleted < cutoff:
            shutil.rmtree(entry, ignore_errors=True)
            removed.append(entry.name)
    return removed
