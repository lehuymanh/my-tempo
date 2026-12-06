"""Register the `toeic-speaking` MCP server in Claude Desktop's config file.

Claude Desktop keeps `claude_desktop_config.json` in different folders depending on how it was
installed. Seen on Windows so far:

- `%APPDATA%\\Claude` (classic installer);
- `%LOCALAPPDATA%\\Packages\\<Claude package>\\LocalCache\\Roaming\\Claude` (MSIX, virtualised
  roaming folder);
- `%LOCALAPPDATA%\\Claude-Data\\<package id>` (newer MSIX builds keep all their data there).

On macOS the file lives in `~/Library/Application Support/Claude`. Every existing file gets the
entry (an old, unused copy does no harm); when none exists the file is created in the newest
known Claude folder. The file also holds Claude's own preferences, so it is only ever modified
key by key, with a timestamped backup next to it.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path, PurePath, PureWindowsPath
from typing import Any, Literal

from toeic_grader.paths import BUNDLE_MARKER

CONFIG_NAME = "claude_desktop_config.json"
SERVER_NAME = "toeic-speaking"

Status = Literal["added", "updated", "unchanged"]


class ClaudeConfigError(Exception):
    pass


@dataclass(frozen=True)
class Target:
    path: Path
    exists: bool
    # None when the file does not exist yet; True when our entry already matches.
    configured: bool | None
    # The toeic-speaking entry already in the file when it differs (another copy of the app).
    current: dict[str, Any] | None = None


@dataclass(frozen=True)
class ConnectResult:
    path: Path
    status: Status
    backup: Path | None


def server_entry(config_file: Path | None = None, python: str | None = None) -> dict[str, Any]:
    """Run the MCP server with the interpreter that runs this app (venv or installed copy).

    `python.exe`, never `pythonw.exe`: the MCP server talks over stdin/stdout.
    """
    raw = python or sys.executable
    exe: PurePath = PureWindowsPath(raw) if ("\\" in raw and os.name != "nt") else Path(raw)
    if exe.name.lower() == "pythonw.exe":
        exe = exe.with_name("python.exe")
    args = ["-m", "toeic_grader.cli.mcp"]
    if config_file is not None:
        args += ["--config", str(config_file.resolve())]
    return {"command": str(exe), "args": args}


def claude_code_command(entry: dict[str, Any]) -> str:
    """The `claude mcp add` line that registers the same server in Claude Code (user scope)."""
    argv = ["claude", "mcp", "add", "--scope", "user", SERVER_NAME, "--", entry["command"]]
    return subprocess.list2cmdline([*argv, *entry["args"]])


def install_kind(command: str) -> Literal["installed", "dev"]:
    """Whether a server command runs the installed app (its bundle marker) or a dev checkout."""
    root = Path(command).parent.parent
    return "installed" if (root / BUNDLE_MARKER).is_file() else "dev"


def _claude_dirs(env: dict[str, str] | None = None, home: Path | None = None) -> list[Path]:
    """Known Claude Desktop data folders, newest layout first (they may not exist)."""
    env = dict(os.environ) if env is None else env
    dirs: list[Path] = []
    if sys.platform == "darwin":
        dirs.append((home or Path.home()) / "Library" / "Application Support" / "Claude")
        return dirs
    local = env.get("LOCALAPPDATA")
    if local:
        dirs.extend(sorted((Path(local) / "Claude-Data").glob("*claude*")))
        packages = Path(local) / "Packages"
        for pattern in ("AnthropicPBC.Claude_*", "Claude_*"):
            for pkg in sorted(packages.glob(pattern)):
                dirs.append(pkg / "LocalCache" / "Roaming" / "Claude")
    roaming = env.get("APPDATA")
    if roaming:
        dirs.append(Path(roaming) / "Claude")
    return [d for d in dirs if not d.is_file()]


def find_targets(
    entry: dict[str, Any], env: dict[str, str] | None = None, home: Path | None = None
) -> list[Target]:
    """Config files to write: every existing one, else one new file in the newest Claude folder."""
    dirs = _claude_dirs(env, home)
    existing = [d / CONFIG_NAME for d in dirs if (d / CONFIG_NAME).is_file()]
    if existing:
        targets = []
        for p in existing:
            current = _current_entry(p)
            targets.append(Target(p, True, current == entry, None if current == entry else current))
        return targets
    for d in dirs:
        if d.is_dir():
            return [Target(d / CONFIG_NAME, False, None)]
    return []


def _read(path: Path) -> dict[str, Any]:
    try:
        text = path.read_text(encoding="utf-8-sig")
    except OSError as exc:
        raise ClaudeConfigError(f"không đọc được {path}: {exc}") from exc
    if not text.strip():
        return {}
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ClaudeConfigError(
            f"{path} không phải JSON hợp lệ (dòng {exc.lineno}); không sửa file này"
        ) from exc
    if not isinstance(data, dict):
        raise ClaudeConfigError(f"{path} không chứa một object JSON; không sửa file này")
    return data


def _current_entry(path: Path) -> dict[str, Any] | None:
    try:
        servers = _read(path).get("mcpServers")
    except ClaudeConfigError:
        return None
    if not isinstance(servers, dict):
        return None
    current = servers.get(SERVER_NAME)
    return current if isinstance(current, dict) else None


def connect(target: Path, entry: dict[str, Any]) -> ConnectResult:
    """Add or update our entry; other keys and servers stay exactly as they were."""
    data = _read(target) if target.is_file() else {}
    servers = data.get("mcpServers")
    if servers is None:
        servers = data["mcpServers"] = {}
    if not isinstance(servers, dict):
        raise ClaudeConfigError(
            f"'mcpServers' trong {target} không phải object; không sửa file này"
        )
    if servers.get(SERVER_NAME) == entry:
        return ConnectResult(target, "unchanged", None)
    status: Status = "updated" if SERVER_NAME in servers else "added"
    servers[SERVER_NAME] = entry

    backup: Path | None = None
    if target.is_file():
        stamp = time.strftime("%Y%m%d-%H%M%S")
        backup = target.with_name(f"claude_desktop_config.backup-{stamp}.json")
        shutil.copy2(target, backup)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_name(target.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, target)
    return ConnectResult(target, status, backup)
