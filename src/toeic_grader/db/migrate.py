"""Numbered SQL migrations tracked with PRAGMA user_version.

Files are named NNNN_description.sql. Applied migrations are never edited; schema changes
go into a new file.
"""

from __future__ import annotations

import re
import sqlite3
from dataclasses import dataclass
from importlib import resources

_NAME_RE = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


@dataclass(frozen=True)
class Migration:
    version: int
    name: str
    sql: str


def load_migrations() -> list[Migration]:
    folder = resources.files("toeic_grader.db") / "migrations"
    found: list[Migration] = []
    for entry in folder.iterdir():
        match = _NAME_RE.match(entry.name)
        if match:
            found.append(Migration(int(match.group(1)), entry.name, entry.read_text("utf-8")))
    found.sort(key=lambda m: m.version)
    expected = list(range(1, len(found) + 1))
    if [m.version for m in found] != expected:
        raise RuntimeError(f"Migrations must be numbered 1..N without gaps, got {found!r}")
    return found


def current_version(conn: sqlite3.Connection) -> int:
    return int(conn.execute("PRAGMA user_version").fetchone()[0])


def latest_version() -> int:
    migrations = load_migrations()
    return migrations[-1].version if migrations else 0


def migrate(conn: sqlite3.Connection) -> list[str]:
    """Apply pending migrations. Returns the names applied (empty if already up to date)."""
    applied: list[str] = []
    version = current_version(conn)
    for migration in load_migrations():
        if migration.version <= version:
            continue
        # Each migration runs in one transaction together with the version bump.
        script = f"BEGIN;\n{migration.sql}\nPRAGMA user_version = {migration.version};\nCOMMIT;"
        try:
            conn.executescript(script)
        except sqlite3.Error:
            conn.rollback()
            raise
        applied.append(migration.name)
    return applied
