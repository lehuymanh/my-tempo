"""Store grades and session summaries in SQLite (shared by toeic-mcp, toeic-grade and the web app).

Rules:
- a session can be graded only when all its answers are analyzed (evidence exists); a practice
  session holds only the questions the learner picked, and gets no 0-200 range;
- re-grading a question keeps the previous grade in `grade_history`;
- changing a question after the summary was saved removes the summary (its total would be
  stale), so the session goes back to `analyzed` until a new summary is submitted.
"""

from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from typing import Any

from toeic_grader.config import AppConfig
from toeic_grader.db import connect, migrate
from toeic_grader.exams.timings import QUESTIONS
from toeic_grader.grading import scale
from toeic_grader.grading.validate import criteria_for, score_points, total_raw
from toeic_grader.paths import db_path
from toeic_grader.sessions import SessionNotFound


class GradingError(Exception):
    """The request cannot be carried out in the session's current state (message for Claude)."""


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class GradeStore:
    def __init__(self, config: AppConfig) -> None:
        self.config = config
        conn = self._connect()
        try:
            migrate(conn)
        finally:
            conn.close()

    def _connect(self) -> sqlite3.Connection:
        return connect(db_path(self.config.paths.data_dir))

    # --- reading ------------------------------------------------------------------------

    def _session_row(self, conn: sqlite3.Connection, session_id: str) -> sqlite3.Row:
        row = conn.execute("SELECT * FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            raise SessionNotFound(session_id)
        return row  # type: ignore[no-any-return]

    def questions(self, session_id: str, conn: sqlite3.Connection | None = None) -> list[int]:
        """`conn`: reuse an open connection (the caller closes it) instead of opening one."""
        own = conn is None
        conn = conn or self._connect()
        try:
            self._session_row(conn, session_id)
            rows = conn.execute(
                "SELECT q FROM items WHERE session_id = ? ORDER BY q", (session_id,)
            ).fetchall()
        finally:
            if own:
                conn.close()
        return [int(r["q"]) for r in rows]

    def _score(
        self, session_id: str, raw: int, conn: sqlite3.Connection | None = None
    ) -> tuple[dict[str, Any], str]:
        qs = self.questions(session_id, conn)
        if len(qs) == len(QUESTIONS):
            est = scale.estimate(raw)
            return est.as_dict(), est.text()
        top = sum(points for q in qs for _name, points in criteria_for(q))
        return scale.practice(raw, top), scale.practice_text(raw, top)

    def unanalyzed(self, session_id: str) -> list[int]:
        """Questions whose evidence is missing (not recorded, pending or failed analysis)."""
        conn = self._connect()
        try:
            self._session_row(conn, session_id)
            rows = conn.execute(
                "SELECT q FROM items WHERE session_id = ? AND status != 'analyzed' ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        return [int(r["q"]) for r in rows]

    def grades(
        self, session_id: str, conn: sqlite3.Connection | None = None
    ) -> dict[int, dict[str, Any]]:
        own = conn is None
        conn = conn or self._connect()
        try:
            self._session_row(conn, session_id)
            rows = conn.execute(
                "SELECT q, grade_json, grader, model, needs_review, created_at FROM item_grades "
                "WHERE session_id = ? ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            if own:
                conn.close()
        return {
            int(r["q"]): {
                "grade": json.loads(r["grade_json"]),
                "grader": r["grader"],
                "model": r["model"],
                "needs_review": bool(r["needs_review"]),
                "graded_at": r["created_at"],
            }
            for r in rows
        }

    def summary(
        self, session_id: str, conn: sqlite3.Connection | None = None
    ) -> dict[str, Any] | None:
        own = conn is None
        conn = conn or self._connect()
        try:
            self._session_row(conn, session_id)
            row = conn.execute(
                "SELECT * FROM session_summaries WHERE session_id = ?", (session_id,)
            ).fetchone()
        finally:
            if own:
                conn.close()
        if row is None:
            return None
        score, text = self._score(session_id, int(row["raw_total"]), None if own else conn)
        return {
            "summary": json.loads(row["summary_json"]),
            "score": score,
            "score_text": text,
            "created_at": row["created_at"],
        }

    def list_sessions(
        self, learner_id: str | None = None, status: str | None = None, limit: int = 10
    ) -> list[dict[str, Any]]:
        sql = (
            "SELECT s.id, s.learner_id, s.test_id, s.exam_title, s.mode, s.status, s.created_at, "
            "s.completed_at, s.graded_at, "
            "(SELECT COUNT(*) FROM items i WHERE i.session_id = s.id AND i.status = 'analyzed') "
            "AS analyzed_count, "
            "(SELECT COUNT(*) FROM item_grades g WHERE g.session_id = s.id) AS graded_count "
            "FROM sessions s WHERE 1 = 1"
        )
        args: list[Any] = []
        if learner_id:
            sql += " AND s.learner_id = ?"
            args.append(learner_id)
        if status:
            sql += " AND s.status = ?"
            args.append(status)
        sql += " ORDER BY s.created_at DESC, s.id DESC LIMIT ?"
        args.append(max(1, min(int(limit), 100)))
        conn = self._connect()
        try:
            rows = conn.execute(sql, args).fetchall()
        finally:
            conn.close()
        return [dict(r) for r in rows]

    def learner_history(self, learner_id: str, limit: int = 10) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT s.id, s.exam_title, s.test_id, s.created_at, s.graded_at, ss.raw_total "
                "FROM sessions s JOIN session_summaries ss ON ss.session_id = s.id "
                "WHERE s.learner_id = ? ORDER BY s.created_at DESC LIMIT ?",
                (learner_id, max(1, min(int(limit), 50))),
            ).fetchall()
            out = []
            for r in rows:
                grades = self.grades(r["id"], conn)
                summ = self.summary(r["id"], conn)
                out.append(
                    {
                        "session_id": r["id"],
                        "exam_title": r["exam_title"] or r["test_id"],
                        "taken_at": r["created_at"],
                        "graded_at": r["graded_at"],
                        "raw_total": int(r["raw_total"]),
                        "scaled_range": summ["score"]["scaled_range"] if summ else None,
                        "item_points": {q: score_points(g["grade"]) for q, g in grades.items()},
                    }
                )
        finally:
            conn.close()
        return out

    # --- writing ------------------------------------------------------------------------

    def save_item_grade(
        self, session_id: str, q: int, grade: dict[str, Any], grader: str, model: str | None
    ) -> dict[str, Any]:
        """Store a validated grade. Returns progress: graded questions and what remains."""
        held = self.questions(session_id)
        if q not in held:
            raise GradingError(f"Q{q} is not part of this session; it holds {held}.")
        missing = self.unanalyzed(session_id)
        if missing:
            raise GradingError(
                "This session is not fully analyzed yet; questions "
                + ", ".join(map(str, missing))
                + " have no evidence. Ask the learner to finish the analysis in the app first."
            )
        now = _now()
        conn = self._connect()
        try:
            with conn:
                old = conn.execute(
                    "SELECT grade_json, grader, model, created_at FROM item_grades "
                    "WHERE session_id = ? AND q = ?",
                    (session_id, q),
                ).fetchone()
                if old is not None:
                    conn.execute(
                        "INSERT INTO grade_history (session_id, q, grade_json, grader, model, "
                        "graded_at) VALUES (?, ?, ?, ?, ?, ?)",
                        (
                            session_id,
                            q,
                            old["grade_json"],
                            old["grader"],
                            old["model"],
                            old["created_at"],
                        ),
                    )
                conn.execute(
                    "INSERT OR REPLACE INTO item_grades (session_id, q, grade_json, grader, model, "
                    "needs_review, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        session_id,
                        q,
                        json.dumps(grade, ensure_ascii=False),
                        grader,
                        model,
                        int(grade.get("confidence") == "low"),
                        now,
                    ),
                )
                stale = conn.execute(
                    "DELETE FROM session_summaries WHERE session_id = ?", (session_id,)
                ).rowcount
                conn.execute(
                    "UPDATE sessions SET updated_at = ?, "
                    "status = CASE WHEN status = 'graded' THEN 'analyzed' ELSE status END, "
                    "graded_at = CASE WHEN ? THEN NULL ELSE graded_at END WHERE id = ?",
                    (now, stale > 0, session_id),
                )
                graded = [
                    int(r["q"])
                    for r in conn.execute(
                        "SELECT q FROM item_grades WHERE session_id = ? ORDER BY q", (session_id,)
                    )
                ]
        finally:
            conn.close()
        return {
            "saved": True,
            "replaced_previous_grade": old is not None,
            "summary_removed": stale > 0,
            "graded_questions": graded,
            "remaining_questions": [x for x in self.questions(session_id) if x not in graded],
            "points": score_points(grade),
        }

    def save_summary(self, session_id: str, summary: dict[str, Any]) -> dict[str, Any]:
        grades = self.grades(session_id)
        missing = [q for q in self.questions(session_id) if q not in grades]
        if missing:
            raise GradingError(
                "Grade every question before the summary; missing: "
                + ", ".join(f"Q{q}" for q in missing)
            )
        raw = total_raw(g["grade"] for g in grades.values())
        score, text = self._score(session_id, raw)
        low, high = score["scaled_range"] or (0, 0)  # practice: no range, columns need a value
        review = set(summary.get("items_needing_human_review", []))
        now = _now()
        conn = self._connect()
        try:
            with conn:
                conn.execute(
                    "INSERT OR REPLACE INTO session_summaries (session_id, summary_json, "
                    "raw_total, scaled_low, scaled_high, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        session_id,
                        json.dumps(summary, ensure_ascii=False),
                        raw,
                        low,
                        high,
                        now,
                    ),
                )
                for q, g in grades.items():
                    conn.execute(
                        "UPDATE item_grades SET needs_review = ? WHERE session_id = ? AND q = ?",
                        (int(q in review or g["grade"].get("confidence") == "low"), session_id, q),
                    )
                conn.execute(
                    "UPDATE sessions SET status = 'graded', graded_at = ?, updated_at = ? "
                    "WHERE id = ?",
                    (now, now, session_id),
                )
        finally:
            conn.close()
        return {"saved": True, **score, "score_text": text}
