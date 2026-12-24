"""Health, setup, Claude Desktop, and public config routes."""

from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from toeic_grader import __version__, claude_desktop
from toeic_grader.exams.timings import as_public_dict
from toeic_grader.grading import api_grader
from toeic_grader.launcher import APP_ID
from toeic_grader.paths import (
    CONFIG_FILE_ENV,
    DATA_DIR_ENV,
    bundle_root,
    db_path,
    default_config_file,
    mcp_last_call_path,
    sessions_dir,
)
from toeic_grader.pipeline.runner import user_models_dir
from toeic_grader.web.routes.common import _CleanJsonRoute, _config

router = APIRouter(route_class=_CleanJsonRoute)


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    """Lets a second `toeic-app serve` recognise this app on a busy port (launcher.py).

    busy: an analysis, grading, YouTube import, split or TTS job is queued or running. Nhịp's
    server, started with --tu-tat, stays up while busy so closing the browser never cuts
    such a job short.
    """
    state = request.app.state
    services = (
        getattr(state, "analysis", None),
        getattr(state, "claude_code", None),
        getattr(state, "api_grader", None),
        getattr(state, "imports", None),
        getattr(state, "splits", None),
        getattr(state, "tts", None),
    )
    busy = any(bool(getattr(svc, "busy", lambda: False)()) for svc in services if svc is not None)
    return {"app": APP_ID, "version": __version__, "busy": busy}


@router.get("/asr")
def asr_status(request: Request) -> dict[str, Any]:
    """Is the speech model on this machine; how far its first download is (never starts one)."""
    engine = getattr(getattr(request.app.state.analysis, "analyzer", None), "engine", None)
    if engine is None:  # a custom transcriber (tests): nothing to download
        return {"model": None, "ready": True, "downloading": False, "total_mb": 0, "done_mb": 0}
    status: dict[str, Any] = engine.status()
    return status


def _claude_entry(request: Request) -> dict[str, Any]:
    return claude_desktop.server_entry(request.app.state.config_file)


@router.get("/claude-desktop")
def claude_desktop_status(request: Request) -> dict[str, Any]:
    """Which Claude Desktop config files would be touched by the connect button."""
    entry = _claude_entry(request)
    targets = claude_desktop.find_targets(entry)
    return {
        "found": bool(targets),
        "connected": bool(targets) and all(t.configured for t in targets),
        "targets": [
            {
                "path": str(t.path),
                "exists": t.exists,
                "configured": bool(t.configured),
                "other_command": (
                    " ".join([str(t.current.get("command", "")), *t.current.get("args", [])])
                    if t.current
                    else None
                ),
                "other_kind": (
                    claude_desktop.install_kind(str(t.current.get("command", "")))
                    if t.current
                    else None
                ),
            }
            for t in targets
        ],
        "command": " ".join([entry["command"], *entry["args"]]),
    }


@router.post("/claude-desktop/connect")
def claude_desktop_connect(request: Request) -> dict[str, Any]:
    entry = _claude_entry(request)
    targets = claude_desktop.find_targets(entry)
    if not targets:
        raise HTTPException(404, "Không thấy Claude Desktop trên máy này")
    results: list[dict[str, Any]] = []
    errors: list[str] = []
    for t in targets:
        try:
            res = claude_desktop.connect(t.path, entry)
        except claude_desktop.ClaudeConfigError as exc:
            errors.append(str(exc))
            continue
        results.append(
            {
                "path": str(res.path),
                "status": res.status,
                "backup": str(res.backup) if res.backup else None,
            }
        )
    if errors and not results:
        raise HTTPException(409, {"message": "Không sửa được file cấu hình", "errors": errors})
    return {"results": results, "errors": errors}


def _setup_folders(request: Request) -> dict[str, Path]:
    """Folders the Settings page may open, by key: never a path sent by the browser."""
    cfg = _config(request)
    config_file = request.app.state.config_file or default_config_file()
    folders = {
        "data": cfg.paths.data_dir,
        "exams": cfg.paths.resolved_exams_dir,
        "sessions": sessions_dir(cfg.paths.data_dir),
        "models": user_models_dir(cfg),
        "config": Path(config_file).parent,
    }
    targets = claude_desktop.find_targets(_claude_entry(request))
    if targets:
        folders["claude"] = targets[0].path.parent
    return folders


@router.get("/setup")
def setup_info(request: Request) -> dict[str, Any]:
    """Where everything is stored and how Claude is wired, for the Settings page."""
    cfg = _config(request)
    config_file = Path(request.app.state.config_file or default_config_file())
    entry = _claude_entry(request)
    last_call = None
    with contextlib.suppress(OSError, ValueError):
        last_call = json.loads(mcp_last_call_path(cfg.paths.data_dir).read_text("utf-8"))
    return {
        "kind": "installed" if bundle_root() else "dev",
        "data_dir": str(cfg.paths.data_dir),
        "exams_dir": str(cfg.paths.resolved_exams_dir),
        "db": str(db_path(cfg.paths.data_dir)),
        "sessions_dir": str(sessions_dir(cfg.paths.data_dir)),
        "models_dir": str(user_models_dir(cfg)),
        "config_file": str(config_file),
        "config_exists": config_file.is_file(),
        "env": {k: os.environ[k] for k in (DATA_DIR_ENV, CONFIG_FILE_ENV) if k in os.environ},
        "mcp_entry": entry,
        "claude_code_command": claude_desktop.claude_code_command(entry),
        "keyring": {"service": api_grader.KEYRING_SERVICE, "user": api_grader.KEYRING_USER},
        "mcp_last_call": last_call,
        "can_open": os.name == "nt",
    }


class OpenFolderBody(BaseModel):
    key: str


@router.post("/setup/open")
def setup_open(request: Request, body: OpenFolderBody) -> dict[str, bool]:
    """Open one of the app's own folders in Explorer (Windows only)."""
    folder = _setup_folders(request).get(body.key)
    if folder is None:
        raise HTTPException(404, "Không có thư mục này")
    if not folder.is_dir():
        raise HTTPException(404, f"Thư mục chưa có: {folder}")
    startfile = getattr(os, "startfile", None)
    if startfile is None:
        raise HTTPException(501, "Chỉ mở được thư mục trên Windows")
    startfile(folder)
    return {"opened": True}


@router.get("/config")
def public_config(request: Request) -> dict[str, Any]:
    cfg = _config(request)
    return {
        "structure": as_public_dict(),
        "recording": {"grace_s": cfg.recording.grace_s, "sample_rate": 16000},
    }
