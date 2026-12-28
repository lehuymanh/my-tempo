from __future__ import annotations

import sqlite3
from pathlib import Path

import pytest

from toeic_grader.db import connect, current_version, latest_version, migrate

EXPECTED_TABLES = {
    "learners",
    "sessions",
    "items",
    "item_grades",
    "session_summaries",
    "api_usage",
    "real_scores",
    "writing_api_usage",
    "speaking_self_checks",
    "writing_self_checks",
}


def _tables(conn: sqlite3.Connection) -> set[str]:
    rows = conn.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
    )
    return {r[0] for r in rows}


def _seed(conn: sqlite3.Connection) -> None:
    conn.execute("INSERT INTO learners (id, display_name) VALUES ('l1', 'Học viên 1')")
    conn.execute(
        "INSERT INTO sessions (id, learner_id, test_id, mode) "
        "VALUES ('s1', 'l1', 'mock-001', 'pack')"
    )
    conn.execute("INSERT INTO items (session_id, q, task) VALUES ('s1', 1, 'read_aloud')")
    conn.execute(
        "INSERT INTO item_grades (session_id, q, grade_json, grader) VALUES ('s1', 1, '{}', 'mcp')"
    )
    conn.commit()


def test_fresh_database_reaches_latest_version(tmp_path: Path):
    conn = connect(tmp_path / "x.sqlite3")
    try:
        assert current_version(conn) == 0
        applied = migrate(conn)
        assert applied == [
            "0001_initial.sql",
            "0002_recording.sql",
            "0003_analysis.sql",
            "0004_grading.sql",
            "0005_phone_feedback.sql",
            "0006_writing.sql",
            "0007_writing_api_usage.sql",
            "0008_self_check.sql",
        ]
        assert current_version(conn) == latest_version() == 8
        assert _tables(conn) >= EXPECTED_TABLES
        assert conn.execute("SELECT id FROM learners").fetchone()[0] == "default"
    finally:
        conn.close()


def test_migrate_twice_is_noop(db: sqlite3.Connection):
    before = _tables(db)
    assert migrate(db) == []
    assert _tables(db) == before


def test_foreign_keys_enabled(db: sqlite3.Connection):
    assert db.execute("PRAGMA foreign_keys").fetchone()[0] == 1


@pytest.mark.parametrize("q", [0, 12])
def test_question_number_out_of_range_rejected(db: sqlite3.Connection, q: int):
    _seed(db)
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("INSERT INTO items (session_id, q, task) VALUES ('s1', ?, 'read_aloud')", (q,))


def test_invalid_session_status_rejected(db: sqlite3.Connection):
    _seed(db)
    with pytest.raises(sqlite3.IntegrityError):
        db.execute("UPDATE sessions SET status = 'done' WHERE id = 's1'")


def test_grade_requires_existing_item(db: sqlite3.Connection):
    _seed(db)
    with pytest.raises(sqlite3.IntegrityError):
        db.execute(
            "INSERT INTO item_grades (session_id, q, grade_json, grader) "
            "VALUES ('s1', 5, '{}', 'api')"
        )


def test_raw_total_capped_at_41(db: sqlite3.Connection):
    _seed(db)
    with pytest.raises(sqlite3.IntegrityError):
        db.execute(
            "INSERT INTO session_summaries (session_id, summary_json, raw_total, scaled_low, "
            "scaled_high) VALUES ('s1', '{}', 42, 100, 130)"
        )


def test_real_score_must_be_multiple_of_ten(db: sqlite3.Connection):
    _seed(db)
    with pytest.raises(sqlite3.IntegrityError):
        db.execute(
            "INSERT INTO real_scores (learner_id, test_date, speaking_score) "
            "VALUES ('l1', '2026-11-01', 155)"
        )


def test_deleting_session_cascades(db: sqlite3.Connection):
    _seed(db)
    db.execute("DELETE FROM sessions WHERE id = 's1'")
    db.commit()
    assert db.execute("SELECT COUNT(*) FROM items").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM item_grades").fetchone()[0] == 0
