"""Open SQLite connections with the pragmas the app relies on."""

from __future__ import annotations

import sqlite3
import time
from pathlib import Path

WAL_RETRY_S = 30.0


def _enable_wal(conn: sqlite3.Connection) -> None:
    """WAL lets the web app and the MCP server read while the other writes.

    Switching a new file to WAL ignores busy_timeout when two connections do it at the same
    moment: SQLite refuses one of them at once ("database is locked"), so try again until the
    other one has finished."""
    deadline = time.monotonic() + WAL_RETRY_S
    while True:
        try:
            conn.execute("PRAGMA journal_mode = WAL")
            return
        except sqlite3.OperationalError as exc:
            if "locked" not in str(exc) or time.monotonic() >= deadline:
                raise
            time.sleep(0.02)


def connect(path: Path) -> sqlite3.Connection:
    """Open the database, enabling foreign keys (needed for cascading session deletes)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=30.0)
    try:
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA busy_timeout = 30000")
        conn.execute("PRAGMA foreign_keys = ON")
        _enable_wal(conn)
    except BaseException:
        conn.close()
        raise
    return conn
