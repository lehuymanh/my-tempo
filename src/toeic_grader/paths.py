"""Resolve application directories."""

from __future__ import annotations

import os
from pathlib import Path

from platformdirs import user_config_path, user_data_path

APP_NAME = "toeic-grader"

DATA_DIR_ENV = "TOEIC_DATA_DIR"
CONFIG_FILE_ENV = "TOEIC_CONFIG"


def default_data_dir() -> Path:
    """Data directory: $TOEIC_DATA_DIR if set, else the per-user OS data dir."""
    override = os.environ.get(DATA_DIR_ENV)
    if override:
        return Path(override).expanduser()
    return user_data_path(APP_NAME, appauthor=False)


def default_config_file() -> Path:
    """Config file: $TOEIC_CONFIG if set, else config.toml in the per-user OS config dir."""
    override = os.environ.get(CONFIG_FILE_ENV)
    if override:
        return Path(override).expanduser()
    return user_config_path(APP_NAME, appauthor=False) / "config.toml"


def db_path(data_dir: Path) -> Path:
    return data_dir / "toeic.sqlite3"


def sessions_dir(data_dir: Path) -> Path:
    return data_dir / "sessions"
