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


def _split_sql(sql: str) -> list[str]:
    """Split SQL into individual statements without using executescript (which auto-commits)."""
    stmts: list[str] = []
    buf: list[str] = []
    in_single = False
    i = 0
    n = len(sql)
    while i < n:
        ch = sql[i]
        if ch == "-" and not in_single and i + 1 < n and sql[i + 1] == "-":
            nl = sql.find("\n", i)
            if nl == -1:
                break
            i = nl + 1
            continue
        if ch == "'":
            if in_single and i + 1 < n and sql[i + 1] == "'":
                buf.append("''")
                i += 2
                continue
            in_single = not in_single
        elif ch == ";" and not in_single:
            stmt = "".join(buf).strip()
            if stmt:
                stmts.append(stmt)
            buf.clear()
            i += 1
            continue
        buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        stmts.append(tail)
    return stmts


def migrate(conn: sqlite3.Connection) -> list[str]:
    """Apply pending migrations. Returns the names applied (empty if already up to date)."""
    applied: list[str] = []
    migrations = load_migrations()
    conn.execute("BEGIN IMMEDIATE")
    try:
        version = current_version(conn)
        for migration in migrations:
            if migration.version <= version:
                continue
            for stmt in _split_sql(migration.sql):
                conn.execute(stmt)
            conn.execute(f"PRAGMA user_version = {migration.version}")
            applied.append(migration.name)
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    return applied
