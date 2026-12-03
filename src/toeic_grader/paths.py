"""Resolve application directories."""

from __future__ import annotations

import os
import sys
from pathlib import Path

from platformdirs import user_config_path, user_data_path

APP_NAME = "toeic-grader"

DATA_DIR_ENV = "TOEIC_DATA_DIR"
CONFIG_FILE_ENV = "TOEIC_CONFIG"

# The Windows installer lays the app out as <root>/python/python.exe plus <root>/models and
# drops this marker file in <root> (scripts/build_windows.py).
BUNDLE_MARKER = "toeic-bundle.json"


def bundle_root() -> Path | None:
    """Install folder of the packaged app, or None when running from a dev checkout."""
    root = Path(sys.prefix).parent
    return root if (root / BUNDLE_MARKER).is_file() else None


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


def mcp_last_call_path(data_dir: Path) -> Path:
    """Written by the MCP server on every tool call so Settings can show the link works."""
    return data_dir / "mcp_last_call.json"
