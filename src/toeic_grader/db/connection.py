"""Open SQLite connections with the pragmas the app relies on."""

from __future__ import annotations

import sqlite3
from pathlib import Path


def connect(path: Path) -> sqlite3.Connection:
    """Open the database, enabling foreign keys (needed for cascading session deletes)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    # WAL lets the web app and the MCP server read while the other writes.
    conn.execute("PRAGMA journal_mode = WAL")
    return conn
