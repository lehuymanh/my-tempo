"""Health, setup, Claude Desktop, and public config routes."""

from __future__ import annotations

import contextlib
import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict

from toeic_grader import __version__, claude_desktop
from toeic_grader.config import AppConfig, AsrModel, ConfigError, save_asr_model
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
from toeic_grader.pipeline.asr import (
    MODEL_LABELS,
    MODEL_MB,
    MODEL_REPOS,
    AsrEngine,
    model_cached,
)
from toeic_grader.pipeline.runner import models_dir, user_models_dir
from toeic_grader.web.routes.common import _CleanJsonRoute, _config

router = APIRouter(route_class=_CleanJsonRoute)


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    """Lets a second `toeic-app serve` recognise this app on a busy port (launcher.py).

    busy: an analysis, grading, YouTube import, split, TTS or speech-model download job is queued
    or running. Nhịp's server, started with --tu-tat, stays up while busy so closing the browser
    never cuts such a job short.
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
    engine = _asr_engine(request)
    busy = busy or (engine is not None and engine.downloading)
    return {"app": APP_ID, "version": __version__, "busy": busy}


@router.get("/asr")
def asr_status(request: Request) -> dict[str, Any]:
    """Is the speech model on this machine; how far its first download is (never starts one)."""
    engine = _asr_engine(request)
    if engine is None:  # a custom transcriber (tests): nothing to download
        return {
            "model": None,
            "ready": True,
            "downloading": False,
            "total_mb": 0,
            "done_mb": 0,
            "download_error": None,
            "available_models": [],
        }
    return {**engine.status(), "available_models": _available_models(_config(request))}


def _asr_engine(request: Request) -> AsrEngine | None:
    analysis = getattr(request.app.state, "analysis", None)
    return getattr(getattr(analysis, "analyzer", None), "engine", None)


def _with_model(cfg: AppConfig, model: str) -> AppConfig:
    return cfg.model_copy(update={"asr": cfg.asr.model_copy(update={"model": model})})


def _available_models(cfg: AppConfig) -> list[dict[str, Any]]:
    """Các model chọn được và model nào đã có trên đĩa."""
    return [
        {
            "id": name,
            "label": MODEL_LABELS[name],
            "mb": MODEL_MB[name],
            "multilingual": not name.endswith(".en"),
            "ready": model_cached(models_dir(_with_model(cfg, name)), name),
        }
        for name in MODEL_REPOS
    ]


def _idle_engine(request: Request, *services: str) -> AsrEngine:
    """Máy nghe, hoặc 409 khi không có hay các việc nêu tên đang chạy."""
    engine = _asr_engine(request)
    if engine is None:
        raise HTTPException(409, "Bản này không dùng mô hình nghe")
    if any(getattr(request.app.state, name).busy() for name in services):
        raise HTTPException(409, "Đang xử lý bài. Đợi xong rồi thử lại.")
    return engine


class AsrModelBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model: AsrModel


@router.post("/asr/model")
def asr_set_model(request: Request, body: AsrModelBody) -> dict[str, Any]:
    """Đổi model nghe và ghi vào config.toml."""
    # imports and splits listen with the same engine between jobs of their own.
    engine = _idle_engine(request, "analysis", "imports", "splits")
    cfg = _config(request)
    changed = _with_model(cfg, body.model)
    config_file = Path(request.app.state.config_file or default_config_file())

    def commit() -> None:
        save_asr_model(config_file, body.model)
        cfg.asr = changed.asr  # every service holds this same AppConfig

    try:
        switched = engine.switch(changed.asr, models_dir(changed), commit)
    except ConfigError as exc:
        raise HTTPException(409, str(exc)) from exc
    except OSError as exc:
        raise HTTPException(500, f"Không ghi được file cấu hình: {config_file}") from exc
    if not switched:
        raise HTTPException(409, "Máy nghe đang bận hoặc đang tải. Đợi xong rồi thử lại.")
    return engine.status()


@router.post("/asr/download")
def asr_download(request: Request) -> dict[str, Any]:
    """Tải model đang chọn ở nền; trả trạng thái ngay."""
    engine = _idle_engine(request, "analysis", "imports", "splits")
    if not engine.model_ready() and not engine.start_download():
        raise HTTPException(409, "Đang tải mô hình nghe")
    return engine.status()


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
