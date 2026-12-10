"""Exam sessions: create, store recordings, list, delete.

Disk layout: <data_dir>/sessions/<session_id>/
    exam.json          snapshot of the manifest or timing file used
    evidence/q<n>.json pipeline output (Phase 2)
    audio/q<n>.wav     response window, cut exactly at resp_s like the real test
    audio/q<n>_tail.wav  grace period after the window (overrun check only, never graded)
"""

from __future__ import annotations

import contextlib
import json
import os
import secrets
import shutil
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from toeic_grader.audio.wav import WavError, estimate_overrun_s, read_wav
from toeic_grader.config import AppConfig
from toeic_grader.db import connect, migrate
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.registry import ExamEntry
from toeic_grader.exams.timing import VideoExam
from toeic_grader.exams.timings import QUESTIONS
from toeic_grader.paths import db_path, sessions_dir

DURATION_TOLERANCE_S = 0.2
DEFAULT_LEARNER = "default"


class SessionError(Exception):
    """Client-facing error (bad request)."""


class SessionNotFound(SessionError):
    pass


class SessionBusy(SessionError):
    """The session folder cannot be moved (Windows: a file inside is open); retry later."""


TOMBSTONE_PREFIX = ".trash-"  # session ids never contain "." (_dir refuses them)


def remove_session(
    connect_db: Callable[[], sqlite3.Connection],
    delete_sql: str,
    root: Path,
    session_id: str,
    folder: Path,
) -> None:
    """Delete a session's row and folder without ever keeping one and losing the other.

    The folder is first renamed to a tombstone; when that fails (Windows: a file inside is
    open) SessionBusy is raised and nothing changed. Then the row goes, then the tombstone,
    best effort: what is left is removed by sweep_tombstones at the next start.
    """
    existed = folder.is_dir()
    tomb: Path | None = None
    if existed and folder.resolve().is_relative_to(root.resolve()):
        tomb = root / f"{TOMBSTONE_PREFIX}{folder.name}-{secrets.token_hex(4)}"
        try:
            os.replace(folder, tomb)
        except OSError as exc:
            raise SessionBusy("Bài đang được mở ở chỗ khác, thử xóa lại sau ít giây") from exc
    conn = connect_db()
    try:
        with conn:
            cur = conn.execute(delete_sql, (session_id,))
    except BaseException:
        if tomb is not None:  # the row stays, so its files come back
            with contextlib.suppress(OSError):
                os.replace(tomb, folder)
        raise
    finally:
        conn.close()
    if tomb is not None:
        shutil.rmtree(tomb, ignore_errors=True)
    if cur.rowcount == 0 and not existed:
        raise SessionNotFound(session_id)


def sweep_tombstones(root: Path) -> None:
    """Remove folders of deleted sessions that could not be removed at the time."""
    for leftover in root.glob(f"{TOMBSTONE_PREFIX}*"):
        shutil.rmtree(leftover, ignore_errors=True)


@dataclass
class UploadResult:
    q: int
    duration_s: float
    expected_resp_s: float
    flags: list[str]
    overrun_s: float


# Browser diagnostics (PLAN_PHASE_2 §13.2) that turn into flags.
MAX_SHORTFALL_S = 0.2


def client_flags(meta: dict[str, Any]) -> list[str]:
    """`timer_lag`: the audio clock delivered noticeably fewer samples than real time.
    `tab_hidden`: the exam tab was hidden while this answer was being recorded."""
    flags = []
    shortfall = meta.get("shortfall_s")
    if isinstance(shortfall, (int, float)) and shortfall > MAX_SHORTFALL_S:
        flags.append("timer_lag")
    hidden = meta.get("hidden_ms")
    if isinstance(hidden, (int, float)) and hidden > 0:
        flags.append("tab_hidden")
    return flags


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _new_session_id() -> str:
    return datetime.now(UTC).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3)


def pick_questions(available: list[int], questions: list[int] | None) -> list[int]:
    """The questions a session holds, in test order. Refuses unknown or repeated numbers."""
    if questions is None:
        return sorted(available)
    if not questions:
        raise SessionError("chưa chọn câu nào")
    if len(set(questions)) != len(questions):
        raise SessionError("có câu bị chọn hai lần")
    unknown = sorted(set(questions) - set(available))
    if unknown:
        raise SessionError(f"đề không có câu {unknown}")
    return sorted(questions)


class SessionStore:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self.data_dir = config.paths.data_dir
        self.root = sessions_dir(self.data_dir)
        self.root.mkdir(parents=True, exist_ok=True)
        sweep_tombstones(self.root)
        conn = self._connect()
        try:
            migrate(conn)
        finally:
            conn.close()

    def _connect(self) -> sqlite3.Connection:
        return connect(db_path(self.data_dir))

    def _dir(self, session_id: str) -> Path:
        # Session ids are generated by us; still refuse anything path-like.
        if not session_id or any(c in session_id for c in "/\\.") or len(session_id) > 64:
            raise SessionNotFound(session_id)
        return self.root / session_id

    # --- create -------------------------------------------------------------------------

    def create(
        self, entry: ExamEntry, exam: TestPack | VideoExam, questions: list[int] | None = None
    ) -> str:
        """`questions`: practise only these (PLAN_0_7_PRACTICE); None means the whole test."""
        items = exam.data["items"]
        qs = pick_questions([i["q"] for i in items], questions)
        session_id = _new_session_id()
        folder = self._dir(session_id)
        (folder / "audio").mkdir(parents=True)
        # The whole exam stays in the snapshot: a video needs every mark to seek and play.
        snapshot = {"exam_id": entry.id, "kind": entry.kind, "data": exam.data, "questions": qs}
        (folder / "exam.json").write_text(
            json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        test_id = exam.test_id if isinstance(exam, TestPack) else entry.id
        conn = self._connect()
        try:
            with conn:
                conn.execute(
                    "INSERT INTO sessions (id, learner_id, test_id, mode, exam_title) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (session_id, DEFAULT_LEARNER, test_id, entry.kind, exam.title),
                )
                for item in (i for i in items if i["q"] in qs):
                    conn.execute(
                        "INSERT INTO items (session_id, q, task, expected_resp_s) "
                        "VALUES (?, ?, ?, ?)",
                        (session_id, item["q"], item["task"], float(item["resp_s"])),
                    )
        finally:
            conn.close()
        return session_id

    # --- upload -------------------------------------------------------------------------

    def save_item(
        self,
        session_id: str,
        q: int,
        main_wav: bytes,
        tail_wav: bytes | None,
        client_meta: dict[str, Any] | None,
    ) -> UploadResult:
        if q not in QUESTIONS:
            raise SessionError(f"câu {q} không tồn tại")
        folder = self._dir(session_id)
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT i.expected_resp_s, s.completed_at FROM items i "
                "JOIN sessions s ON s.id = i.session_id WHERE i.session_id = ? AND i.q = ?",
                (session_id, q),
            ).fetchone()
            if row is None:
                raise SessionNotFound(session_id)
            if row["completed_at"] is not None:
                raise SessionError("bài đã nộp, không ghi đè được")
            expected = float(row["expected_resp_s"])
            try:
                info, samples = read_wav(main_wav)
            except WavError as exc:
                raise SessionError(f"file chính: {exc}") from exc

            flags: list[str] = []
            if abs(info.duration_s - expected) > DURATION_TOLERANCE_S:
                flags.append("duration_mismatch")
            flags += client_flags(client_meta or {})

            tail_rel: str | None = None
            tail_duration: float | None = None
            overrun = 0.0
            if tail_wav:
                try:
                    tail_info, tail_samples = read_wav(tail_wav)
                except WavError as exc:
                    raise SessionError(f"file ghi thêm: {exc}") from exc
                tail_duration = tail_info.duration_s
                overrun = estimate_overrun_s(
                    samples, tail_samples, self.config.recording.overrun_min_s
                )
                if overrun > 0:
                    flags.append("overrun")
                tail_rel = f"audio/q{q}_tail.wav"

            main_rel = f"audio/q{q}.wav"
            tail_file = folder / "audio" / f"q{q}_tail.wav"
            # Main first, overwritten in place: a locked or read-only old take fails before anything
            # is written (no orphan tail), and the analysis worker may still have the old file open.
            try:
                (folder / main_rel).write_bytes(main_wav)
                if tail_wav:
                    tail_file.write_bytes(tail_wav)
                else:  # an earlier take's tail would make this one look over time (P6 lỗi 10)
                    tail_file.unlink(missing_ok=True)
            except PermissionError as exc:  # Windows: sharing violation or read-only file
                raise SessionBusy(
                    "Không ghi được bản ghi âm: tệp cũ đang được mở ở chỗ khác (trình phát "
                    "nhạc, phần mềm diệt virus) hoặc chỉ đọc. Đóng chương trình đó rồi thử nộp "
                    "lại sau ít giây."
                ) from exc
            with conn:
                conn.execute(
                    "UPDATE items SET audio_path = ?, duration_s = ?, quality_flags_json = ?, "
                    "tail_path = ?, tail_duration_s = ?, overrun_s = ?, client_meta_json = ?, "
                    "recorded_at = ?, status = 'recorded', evidence_path = NULL, "
                    "analyzed_at = NULL, analysis_error = NULL WHERE session_id = ? AND q = ?",
                    (
                        main_rel,
                        round(info.duration_s, 4),
                        json.dumps(flags),
                        tail_rel,
                        tail_duration,
                        overrun,
                        json.dumps(client_meta or {}),
                        _now(),
                        session_id,
                        q,
                    ),
                )
                conn.execute(
                    "UPDATE sessions SET updated_at = ?, status = 'recorded', analyzed_at = NULL "
                    "WHERE id = ?",
                    (_now(), session_id),
                )
        finally:
            conn.close()
        return UploadResult(q, round(info.duration_s, 4), expected, flags, overrun)

    def finish(self, session_id: str) -> None:
        conn = self._connect()
        try:
            missing = [
                r["q"]
                for r in conn.execute(
                    "SELECT q FROM items WHERE session_id = ? AND audio_path IS NULL ORDER BY q",
                    (session_id,),
                )
            ]
            if (
                conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone()
                is None
            ):
                raise SessionNotFound(session_id)
            if missing:
                raise SessionError(f"còn thiếu bản ghi câu {missing}")
            with conn:
                conn.execute(
                    "UPDATE sessions SET completed_at = COALESCE(completed_at, ?), updated_at = ? "
                    "WHERE id = ?",
                    (_now(), _now(), session_id),
                )
        finally:
            conn.close()

    # --- read ---------------------------------------------------------------------------

    def list(self, limit: int | None = 50) -> list[dict[str, Any]]:
        """Newest first. `limit=None` returns every session (the app's history page)."""
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT s.id, s.test_id, s.exam_title, s.mode, s.status, s.created_at, "
                "s.completed_at, (SELECT COUNT(*) FROM items i WHERE i.session_id = s.id "
                "AND i.audio_path IS NOT NULL) AS recorded_count, "
                "(SELECT COUNT(*) FROM items i WHERE i.session_id = s.id) AS item_count, "
                "(SELECT COUNT(*) FROM items i WHERE i.session_id = s.id "
                "AND i.status = 'analyzed') AS analyzed_count, "
                "(SELECT COUNT(*) FROM items i WHERE i.session_id = s.id "
                "AND i.status = 'failed') AS failed_count "
                "FROM sessions s ORDER BY s.created_at DESC, s.id DESC LIMIT ?",
                (-1 if limit is None else limit,),
            ).fetchall()
        finally:
            conn.close()
        return [dict(r) for r in rows]

    def get(self, session_id: str) -> dict[str, Any]:
        folder = self._dir(session_id)
        conn = self._connect()
        try:
            row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if row is None:
                raise SessionNotFound(session_id)
            items = conn.execute(
                "SELECT q, task, status, duration_s, expected_resp_s, quality_flags_json, "
                "overrun_s, tail_duration_s, audio_path, tail_path, evidence_path, "
                "analysis_error, analyzed_at FROM items "
                "WHERE session_id = ? ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        snapshot = json.loads((folder / "exam.json").read_text("utf-8"))
        result = dict(row)
        result["exam_id"] = snapshot["exam_id"]
        result["questions"] = [i["q"] for i in items]
        result["practice"] = len(items) < len(QUESTIONS)
        result["items"] = [
            {
                "q": i["q"],
                "task": i["task"],
                "status": i["status"],
                "duration_s": i["duration_s"],
                "expected_resp_s": i["expected_resp_s"],
                "flags": json.loads(i["quality_flags_json"]),
                "overrun_s": i["overrun_s"],
                "tail_duration_s": i["tail_duration_s"],
                "has_audio": i["audio_path"] is not None,
                "has_tail": i["tail_path"] is not None,
                "has_evidence": i["evidence_path"] is not None,
                "analysis_error": i["analysis_error"],
                "analyzed_at": i["analyzed_at"],
            }
            for i in items
        ]
        return result

    def exam_snapshot(self, session_id: str) -> dict[str, Any]:
        folder = self._dir(session_id)
        path = folder / "exam.json"
        if not path.is_file():
            raise SessionNotFound(session_id)
        data: dict[str, Any] = json.loads(path.read_text("utf-8"))
        return data

    def audio_path(self, session_id: str, q: int, *, tail: bool = False) -> Path:
        if q not in QUESTIONS:
            raise SessionNotFound(session_id)
        path = self._dir(session_id) / "audio" / (f"q{q}_tail.wav" if tail else f"q{q}.wav")
        if not path.is_file():
            raise SessionNotFound(session_id)
        return path

    def evidence(self, session_id: str, q: int) -> dict[str, Any]:
        if q not in QUESTIONS:
            raise SessionNotFound(session_id)
        path = self._dir(session_id) / "evidence" / f"q{q}.json"
        if not path.is_file():
            raise SessionNotFound(session_id)
        data: dict[str, Any] = json.loads(path.read_text("utf-8"))
        return data

    # --- self-check (G6 / P1b) ----------------------------------------------------------

    def self_checks(self, session_id: str) -> dict[int, dict[str, Any]]:
        conn = self._connect()
        try:
            exists = conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if exists is None:
                raise SessionNotFound(session_id)
            rows = conn.execute(
                "SELECT q, checks_json, self_score, note, needs_retry, updated_at "
                "FROM speaking_self_checks WHERE session_id = ? ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        return {
            int(r["q"]): {
                "q": int(r["q"]),
                "checks": json.loads(r["checks_json"]),
                "self_score": r["self_score"],
                "note": r["note"],
                "needs_retry": bool(r["needs_retry"]),
                "updated_at": r["updated_at"],
            }
            for r in rows
        }

    def save_self_check(
        self,
        session_id: str,
        q: int,
        checks: list[str],
        self_score: int | None,
        note: str,
        needs_retry: bool,
    ) -> dict[str, Any]:
        if q not in QUESTIONS:
            raise SessionError(f"câu {q} không tồn tại")
        from toeic_grader.grading.validate import criteria_for

        max_score = sum(points for _name, points in criteria_for(q))
        if self_score is not None and not (0 <= self_score <= max_score):
            raise SessionError(f"điểm tự rà câu {q} phải trong khoảng 0..{max_score}")
        clean_checks = list(dict.fromkeys(str(c).strip() for c in checks if str(c).strip()))[:20]
        clean_note = str(note or "").strip()[:2000]
        now = _now()
        conn = self._connect()
        try:
            item = conn.execute(
                "SELECT 1 FROM items WHERE session_id = ? AND q = ?", (session_id, q)
            ).fetchone()
            if item is None:
                exists = conn.execute(
                    "SELECT 1 FROM sessions WHERE id = ?", (session_id,)
                ).fetchone()
                if exists is None:
                    raise SessionNotFound(session_id)
                raise SessionError(f"câu {q} không có trong bài này")
            with conn:
                conn.execute(
                    "INSERT OR REPLACE INTO speaking_self_checks "
                    "(session_id, q, checks_json, self_score, note, needs_retry, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        session_id,
                        q,
                        json.dumps(clean_checks, ensure_ascii=False),
                        self_score,
                        clean_note,
                        int(bool(needs_retry)),
                        now,
                    ),
                )
        finally:
            conn.close()
        return {
            "q": q,
            "checks": clean_checks,
            "self_score": self_score,
            "note": clean_note,
            "needs_retry": bool(needs_retry),
            "updated_at": now,
        }

    def delete_self_check(self, session_id: str, q: int) -> None:
        conn = self._connect()
        try:
            exists = conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone()
            if exists is None:
                raise SessionNotFound(session_id)
            with conn:
                conn.execute(
                    "DELETE FROM speaking_self_checks WHERE session_id = ? AND q = ?",
                    (session_id, q),
                )
        finally:
            conn.close()

    # --- delete -------------------------------------------------------------------------

    def delete(self, session_id: str) -> None:
        remove_session(
            self._connect,
            "DELETE FROM sessions WHERE id = ?",
            self.root,
            session_id,
            self._dir(session_id),
        )
