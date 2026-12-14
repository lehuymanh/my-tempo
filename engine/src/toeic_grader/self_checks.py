"""Shared self-check rubric persistence for Speaking and Writing sessions."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class SelfCheckTable:
    session_table: str
    item_table: str
    checks_table: str
    valid_questions: frozenset[int]
    max_score_for: Callable[[int], int]


def list_self_checks(
    connect_db: Callable[[], sqlite3.Connection],
    spec: SelfCheckTable,
    session_id: str,
) -> dict[int, dict[str, Any]]:
    from toeic_grader.sessions import SessionNotFound

    conn = connect_db()
    try:
        exists = conn.execute(
            f"SELECT 1 FROM {spec.session_table} WHERE id = ?", (session_id,)
        ).fetchone()
        if exists is None:
            raise SessionNotFound(session_id)
        rows = conn.execute(
            f"SELECT q, checks_json, self_score, note, needs_retry, updated_at "
            f"FROM {spec.checks_table} WHERE session_id = ? ORDER BY q",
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
    connect_db: Callable[[], sqlite3.Connection],
    now_fn: Callable[[], str],
    spec: SelfCheckTable,
    session_id: str,
    q: int,
    checks: list[str],
    self_score: int | None,
    note: str,
    needs_retry: bool,
) -> dict[str, Any]:
    from toeic_grader.sessions import SessionError, SessionNotFound

    if q not in spec.valid_questions:
        raise SessionError(f"câu {q} không tồn tại")
    max_score = spec.max_score_for(q)
    if self_score is not None and not (0 <= self_score <= max_score):
        raise SessionError(f"điểm tự rà câu {q} phải trong khoảng 0..{max_score}")
    clean_checks = list(dict.fromkeys(str(c).strip() for c in checks if str(c).strip()))[:20]
    clean_note = str(note or "").strip()[:2000]
    now = now_fn()
    conn = connect_db()
    try:
        item = conn.execute(
            f"SELECT 1 FROM {spec.item_table} WHERE session_id = ? AND q = ?", (session_id, q)
        ).fetchone()
        if item is None:
            exists = conn.execute(
                f"SELECT 1 FROM {spec.session_table} WHERE id = ?", (session_id,)
            ).fetchone()
            if exists is None:
                raise SessionNotFound(session_id)
            raise SessionError(f"câu {q} không có trong bài này")
        with conn:
            conn.execute(
                f"INSERT OR REPLACE INTO {spec.checks_table} "
                f"(session_id, q, checks_json, self_score, note, needs_retry, updated_at) "
                f"VALUES (?, ?, ?, ?, ?, ?, ?)",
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


def delete_self_check(
    connect_db: Callable[[], sqlite3.Connection],
    spec: SelfCheckTable,
    session_id: str,
    q: int,
) -> None:
    from toeic_grader.sessions import SessionNotFound

    conn = connect_db()
    try:
        exists = conn.execute(
            f"SELECT 1 FROM {spec.session_table} WHERE id = ?", (session_id,)
        ).fetchone()
        if exists is None:
            raise SessionNotFound(session_id)
        with conn:
            conn.execute(
                f"DELETE FROM {spec.checks_table} WHERE session_id = ? AND q = ?",
                (session_id, q),
            )
    finally:
        conn.close()
