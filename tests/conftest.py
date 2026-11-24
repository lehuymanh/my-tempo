from __future__ import annotations

import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest

from toeic_grader.db import connect, migrate


@pytest.fixture(autouse=True)
def isolated_dirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """Keep every test away from the real user data/config directories."""
    data_dir = tmp_path / "data"
    monkeypatch.setenv("TOEIC_DATA_DIR", str(data_dir))
    monkeypatch.setenv("TOEIC_CONFIG", str(tmp_path / "no-such-config.toml"))
    return data_dir


@pytest.fixture
def db(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    conn = connect(tmp_path / "test.sqlite3")
    migrate(conn)
    yield conn
    conn.close()
