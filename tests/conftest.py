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


@pytest.fixture(autouse=True)
def no_model_download(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """Unit tests never load or download Whisper; only tests marked `asr` may."""
    if request.node.get_closest_marker("asr"):
        return

    def refuse(self: object, local_only: bool = False) -> None:
        raise RuntimeError("loading the ASR model is disabled in unit tests")

    monkeypatch.setattr("toeic_grader.pipeline.asr.AsrEngine._load", refuse)


@pytest.fixture
def db(tmp_path: Path) -> Iterator[sqlite3.Connection]:
    conn = connect(tmp_path / "test.sqlite3")
    migrate(conn)
    yield conn
    conn.close()
