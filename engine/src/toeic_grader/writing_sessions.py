"""TOEIC Writing practice sessions
(docs/luu-tru/PLAN_WRITING.md W1): create, autosave answers, finish.

Disk layout: <data_dir>/writing_sessions/<session_id>/
    exam.json   snapshot of the writing.json used (the test may later be edited or deleted)
    media/      copies of the Q1-5 pictures, for the review page and for grading
"""

from __future__ import annotations

import json
import shutil
import sqlite3
from pathlib import Path
from typing import Any

from toeic_grader.config import AppConfig
from toeic_grader.db import connect, migrate
from toeic_grader.exams.registry import ExamEntry
from toeic_grader.exams.writing import SPEC, WritingPack, measure
from toeic_grader.grading import scale
from toeic_grader.grading.validate import validate_summary, validate_writing_grade
from toeic_grader.paths import db_path
from toeic_grader.self_checks import (
    SelfCheckTable,
    delete_self_check,
    list_self_checks,
    save_self_check,
)
from toeic_grader.sessions import (
    DEFAULT_LEARNER,
    SessionError,
    SessionNotFound,
    _new_session_id,
    _now,
    pick_questions,
    remove_session,
    session_dir,
    sweep_tombstones,
)

MAX_ANSWER_CHARS = 20_000  # ~3,000 words: more than anyone types in 30 minutes
MAX_ACTIVE_S = 4 * 3600
RAW_MAX = sum(spec.max_score for spec in SPEC.values())  # 5 x 3 + 2 x 4 + 5 = 28


class WritingGradeError(SessionError):
    """A grade or summary that cannot be stored; the message tells Claude what to fix."""


class WritingStore:
    def __init__(self, config: AppConfig) -> None:
        self.data_dir = config.paths.data_dir
        self.root = self.data_dir / "writing_sessions"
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
        return session_dir(self.root, session_id)

    def create(
        self, entry: ExamEntry, pack: WritingPack, questions: list[int] | None = None
    ) -> str:
        """`questions`: practise only these (PLAN_0_7_PRACTICE); None means the whole test."""
        qs = pick_questions(list(SPEC), questions)
        session_id = _new_session_id()
        folder = self._dir(session_id)
        (folder / "media").mkdir(parents=True)
        for item in (i for i in pack.data["items"] if i["q"] in qs):
            src = pack.media_path(item["image"]) if "image" in item else None
            if src is not None:
                shutil.copy2(src, folder / "media" / src.name)
        snapshot = {"exam_id": entry.id, "kind": "writing", "data": pack.data, "questions": qs}
        (folder / "exam.json").write_text(
            json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        conn = self._connect()
        try:
            with conn:
                conn.execute(
                    "INSERT INTO writing_sessions (id, learner_id, exam_id, test_id, exam_title) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (session_id, DEFAULT_LEARNER, entry.id, pack.test_id, pack.title),
                )
                conn.executemany(
                    "INSERT INTO writing_answers (session_id, q, task) VALUES (?, ?, ?)",
                    [(session_id, q, SPEC[q].task) for q in qs],
                )
        finally:
            conn.close()
        return session_id

    def save_answer(self, session_id: str, q: int, answer: str, active_s: float) -> str:
        """Autosave of one answer; refused once the test is submitted. Returns saved_at."""
        if q not in SPEC:
            raise SessionError(f"câu {q} không tồn tại")
        if len(answer) > MAX_ANSWER_CHARS:
            raise SessionError("bài viết quá dài")
        self._dir(session_id)
        saved_at = _now()
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT completed_at FROM writing_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row is None:
                raise SessionNotFound(session_id)
            if row["completed_at"] is not None:
                raise SessionError("bài đã nộp, không sửa được")
            with conn:
                cur = conn.execute(
                    "UPDATE writing_answers SET answer = ?, active_s = ?, saved_at = ? "
                    "WHERE session_id = ? AND q = ?",
                    (answer, min(max(0.0, active_s), MAX_ACTIVE_S), saved_at, session_id, q),
                )
                if cur.rowcount == 0:
                    raise SessionError(f"bài này không có câu {q}")
                conn.execute(
                    "UPDATE writing_sessions SET updated_at = ? WHERE id = ?",
                    (saved_at, session_id),
                )
        finally:
            conn.close()
        return saved_at

    def finish(self, session_id: str) -> None:
        conn = self._connect()
        try:
            with conn:
                cur = conn.execute(
                    "UPDATE writing_sessions SET completed_at = COALESCE(completed_at, ?), "
                    "updated_at = ? WHERE id = ?",
                    (_now(), _now(), session_id),
                )
        finally:
            conn.close()
        if cur.rowcount == 0:
            raise SessionNotFound(session_id)

    def list(self, limit: int | None = 50) -> list[dict[str, Any]]:
        """Newest first. `limit=None` returns every session (the app's history page)."""
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT s.id, s.exam_id, s.test_id, s.exam_title, s.created_at, s.completed_at, "
                "s.graded_at, (SELECT COUNT(*) FROM writing_answers a WHERE a.session_id = s.id "
                "AND TRIM(a.answer) != '') AS answered_count, "
                "(SELECT COUNT(*) FROM writing_answers a WHERE a.session_id = s.id) AS item_count "
                "FROM writing_sessions s ORDER BY s.created_at DESC, s.id DESC LIMIT ?",
                (-1 if limit is None else limit,),
            ).fetchall()
        finally:
            conn.close()
        return [dict(r) for r in rows]

    def get(self, session_id: str) -> dict[str, Any]:
        folder = self._dir(session_id)
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT * FROM writing_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row is None:
                raise SessionNotFound(session_id)
            answers = conn.execute(
                "SELECT q, task, answer, active_s, saved_at FROM writing_answers "
                "WHERE session_id = ? ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        snapshot = json.loads((folder / "exam.json").read_text("utf-8"))
        items = {i["q"]: i for i in snapshot["data"]["items"]}
        out = [{**dict(a), "evidence": measure(items[a["q"]], a["answer"])} for a in answers]
        return {
            **dict(row),
            "exam": snapshot["data"],
            "questions": [a["q"] for a in answers],
            "practice": len(answers) < len(SPEC),
            "answers": out,
            "grades": self.grades(session_id),
            "summary": self.summary(session_id),
        }

    # --- grades (PLAN_WRITING W3) ------------------------------------------------------------

    def grades(self, session_id: str) -> dict[int, dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT q, grade_json, grader, model, needs_review, created_at FROM writing_grades "
                "WHERE session_id = ? ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        return {
            int(r["q"]): {
                **json.loads(r["grade_json"]),
                "grader": r["grader"],
                "model": r["model"],
                "needs_review": bool(r["needs_review"]),
                "graded_at": r["created_at"],
            }
            for r in rows
        }

    def questions(self, session_id: str) -> list[int]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT q FROM writing_answers WHERE session_id = ? ORDER BY q", (session_id,)
            ).fetchall()
        finally:
            conn.close()
        if not rows:  # every session holds at least one question
            raise SessionNotFound(session_id)
        return [int(r["q"]) for r in rows]

    def summary(self, session_id: str) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT summary_json, raw_total FROM writing_summaries WHERE session_id = ?",
                (session_id,),
            ).fetchone()
        finally:
            conn.close()
        if row is None:
            return None
        summary = json.loads(row["summary_json"])
        qs = self.questions(session_id)
        return {"summary": summary, "score": _score(int(row["raw_total"]), qs)}

    def _answer_text(self, session_id: str, q: int) -> str:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT answer FROM writing_answers WHERE session_id = ? AND q = ?",
                (session_id, q),
            ).fetchone()
        finally:
            conn.close()
        return str(row["answer"] or "") if row else ""

    def save_grade(
        self, session_id: str, q: int, grade: Any, grader: str, model: str | None
    ) -> dict[str, Any]:
        """Store one validated grade (replacing an earlier one, which drops the summary)."""
        if q not in SPEC:
            raise WritingGradeError(f"q: {q} is not a TOEIC Writing question number (1-8)")
        if q not in self.questions(session_id):
            raise WritingGradeError(
                f"Q{q} is not part of this session; it holds {self.questions(session_id)}"
            )
        errors = validate_writing_grade(
            q, SPEC[q].task, SPEC[q].max_score, grade, self._answer_text(session_id, q)
        )
        if errors:
            raise WritingGradeError("; ".join(errors))
        now = _now()
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT completed_at FROM writing_sessions WHERE id = ?", (session_id,)
            ).fetchone()
            if row is None:
                raise SessionNotFound(session_id)
            if row["completed_at"] is None:
                raise WritingGradeError(
                    "This test is not submitted yet. Ask the learner to submit it in the app."
                )
            with conn:
                conn.execute(
                    "INSERT OR REPLACE INTO writing_grades (session_id, q, grade_json, grader, "
                    "model, needs_review, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        session_id,
                        q,
                        json.dumps(grade, ensure_ascii=False),
                        grader,
                        model,
                        int(grade["confidence"] == "low"),
                        now,
                    ),
                )
                stale = conn.execute(
                    "DELETE FROM writing_summaries WHERE session_id = ?", (session_id,)
                ).rowcount
                conn.execute(
                    "UPDATE writing_sessions SET graded_at = NULL, updated_at = ? WHERE id = ?",
                    (now, session_id),
                )
                graded = [
                    int(r["q"])
                    for r in conn.execute(
                        "SELECT q FROM writing_grades WHERE session_id = ? ORDER BY q",
                        (session_id,),
                    )
                ]
        finally:
            conn.close()
        return {
            "saved": True,
            "summary_removed": stale > 0,
            "graded_questions": graded,
            "remaining_questions": [x for x in self.questions(session_id) if x not in graded],
        }

    def save_summary(self, session_id: str, summary: Any) -> dict[str, Any]:
        errors = validate_summary(summary)
        if isinstance(summary, dict):
            bad = [q for q in summary.get("items_needing_human_review", []) if q not in SPEC]
            if bad:
                errors.append(f"items_needing_human_review: {bad} are not Writing questions (1-8)")
        if errors:
            raise WritingGradeError("; ".join(errors))
        grades = self.grades(session_id)
        qs = self.questions(session_id)
        missing = [q for q in qs if q not in grades]
        if missing:
            raise WritingGradeError(
                "Grade every question before the summary; missing: "
                + ", ".join(f"Q{q}" for q in missing)
            )
        raw = sum(int(g["score"]) for g in grades.values())
        score = _score(raw, qs)
        low, high = score["scaled_range"] or (0, 0)  # practice: no range, columns need a value
        review = set(summary.get("items_needing_human_review", []))
        now = _now()
        conn = self._connect()
        try:
            with conn:
                conn.execute(
                    "INSERT OR REPLACE INTO writing_summaries (session_id, summary_json, "
                    "raw_total, scaled_low, scaled_high, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (session_id, json.dumps(summary, ensure_ascii=False), raw, low, high, now),
                )
                for q, g in grades.items():
                    conn.execute(
                        "UPDATE writing_grades SET needs_review = ? WHERE session_id = ? AND q = ?",
                        (int(q in review or g["confidence"] == "low"), session_id, q),
                    )
                conn.execute(
                    "UPDATE writing_sessions SET graded_at = ?, updated_at = ? WHERE id = ?",
                    (now, now, session_id),
                )
        finally:
            conn.close()
        return {"saved": True, **score}

    _SELF_CHECK_SPEC = SelfCheckTable(
        session_table="writing_sessions",
        item_table="writing_answers",
        checks_table="writing_self_checks",
        valid_questions=frozenset(SPEC),
        max_score_for=lambda q: SPEC[q].max_score,
    )

    def self_checks(self, session_id: str) -> dict[int, dict[str, Any]]:
        return list_self_checks(self._connect, self._SELF_CHECK_SPEC, session_id)

    def save_self_check(
        self,
        session_id: str,
        q: int,
        checks: list[str],
        self_score: int | None,
        note: str,
        needs_retry: bool,
    ) -> dict[str, Any]:
        return save_self_check(
            self._connect,
            _now,
            self._SELF_CHECK_SPEC,
            session_id,
            q,
            checks,
            self_score,
            note,
            needs_retry,
        )

    def delete_self_check(self, session_id: str, q: int) -> None:
        delete_self_check(self._connect, self._SELF_CHECK_SPEC, session_id, q)

    def media_path(self, session_id: str, name: str) -> Path:
        folder = self._dir(session_id) / "media"
        path = folder / name
        if Path(name).name != name or not path.is_file():
            raise SessionNotFound(session_id)
        return path

    def delete(self, session_id: str) -> None:
        remove_session(
            self._connect,
            "DELETE FROM writing_sessions WHERE id = ?",
            self.root,
            session_id,
            self._dir(session_id),
        )


def _score(raw: int, qs: list[int]) -> dict[str, Any]:
    """The 0-200 range, computed by the app (never by the model); none for a practice session.
    ETS levels are left out: the Speaking level table does not apply to Writing."""
    if len(qs) < len(SPEC):
        out = scale.practice(raw, sum(SPEC[q].max_score for q in qs))
        return {k: v for k, v in out.items() if k != "ets_levels"}
    est = scale.estimate(raw, raw_max=RAW_MAX)
    return {k: v for k, v in est.as_dict().items() if k != "ets_levels"}
