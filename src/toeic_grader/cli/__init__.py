"""Command-line entry points."""

from __future__ import annotations

import sys


def ensure_utf8_stdio() -> None:
    """Make stdout/stderr UTF-8 so Vietnamese messages never crash the CLI.

    On Windows, when output goes to a pipe or a file (not a console), Python falls back to the
    ANSI code page (e.g. cp1252), which cannot encode Vietnamese letters and raises
    UnicodeEncodeError. A real console already uses UTF-8, so this only changes redirected output.
    """
    for stream in (sys.stdout, sys.stderr):
        encoding = (getattr(stream, "encoding", None) or "").lower().replace("-", "")
        reconfigure = getattr(stream, "reconfigure", None)
        if encoding != "utf8" and reconfigure is not None:
            reconfigure(encoding="utf-8", errors="replace")
