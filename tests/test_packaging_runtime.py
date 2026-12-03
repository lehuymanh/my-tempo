"""Runtime pieces added for the Windows installer (docs/PLAN_PACKAGING.md)."""

from __future__ import annotations

import json
import socket
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader import claude_desktop as cd
from toeic_grader import launcher
from toeic_grader.config import AppConfig, AsrConfig, PathsConfig
from toeic_grader.pipeline import runner
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}
ENTRY = {"command": r"C:\App\python\python.exe", "args": ["-m", "toeic_grader.cli.mcp"]}


# --- Claude Desktop config -------------------------------------------------------------------


def _env(tmp_path: Path) -> dict[str, str]:
    return {"LOCALAPPDATA": str(tmp_path / "Local"), "APPDATA": str(tmp_path / "Roaming")}


@pytest.fixture
def windows(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "platform", "win32")


def test_server_entry_uses_console_python(tmp_path: Path):
    entry = cd.server_entry(python=r"C:\App\python\pythonw.exe")
    assert entry["command"].endswith("python.exe")
    assert entry["args"] == ["-m", "toeic_grader.cli.mcp"]
    cfg = tmp_path / "my config.toml"
    assert cd.server_entry(cfg)["args"][-2:] == ["--config", str(cfg.resolve())]


def test_no_claude_installed(tmp_path: Path, windows: None):
    assert cd.find_targets(ENTRY, _env(tmp_path)) == []


def test_every_existing_config_is_targeted(tmp_path: Path, windows: None):
    env = _env(tmp_path)
    new = tmp_path / "Local" / "Claude-Data" / "anthropicpbc.claude_abc"
    old = tmp_path / "Local" / "Packages" / "Claude_xyz" / "LocalCache" / "Roaming" / "Claude"
    for d in (new, old):
        d.mkdir(parents=True)
        (d / cd.CONFIG_NAME).write_text("{}", encoding="utf-8")
    paths = [t.path for t in cd.find_targets(ENTRY, env)]
    assert paths == [new / cd.CONFIG_NAME, old / cd.CONFIG_NAME]


def test_creates_file_in_newest_claude_folder(tmp_path: Path, windows: None):
    env = _env(tmp_path)
    (tmp_path / "Roaming" / "Claude").mkdir(parents=True)
    newest = tmp_path / "Local" / "Claude-Data" / "anthropicpbc.claude_abc"
    newest.mkdir(parents=True)
    [target] = cd.find_targets(ENTRY, env)
    assert target.path == newest / cd.CONFIG_NAME and not target.exists


def test_connect_keeps_other_keys_and_backs_up(tmp_path: Path):
    path = tmp_path / "Thư mục có dấu" / cd.CONFIG_NAME
    path.parent.mkdir()
    original = {
        "preferences": {"sidebarMode": "x", "nested": [1, 2]},
        "mcpServers": {"nhip": {"command": "node", "args": ["a.mjs"]}},
    }
    path.write_text(json.dumps(original), encoding="utf-8")

    res = cd.connect(path, ENTRY)
    assert res.status == "added" and res.backup and res.backup.is_file()
    assert json.loads(res.backup.read_text(encoding="utf-8")) == original
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["preferences"] == original["preferences"]
    assert data["mcpServers"]["nhip"] == original["mcpServers"]["nhip"]
    assert data["mcpServers"][cd.SERVER_NAME] == ENTRY

    again = cd.connect(path, ENTRY)
    assert again.status == "unchanged" and again.backup is None
    moved = {**ENTRY, "command": r"D:\New\python.exe"}
    assert cd.connect(path, moved).status == "updated"


def test_target_reports_entry_of_another_copy(tmp_path: Path, windows: None):
    claude = tmp_path / "Roaming" / "Claude"
    claude.mkdir(parents=True)
    old = {"command": r"E:\TOEIC_GRADER\.venv\Scripts\toeic-mcp.exe"}
    (claude / cd.CONFIG_NAME).write_text(
        json.dumps({"mcpServers": {cd.SERVER_NAME: old}}), encoding="utf-8"
    )
    [target] = cd.find_targets(ENTRY, _env(tmp_path))
    assert target.configured is False and target.current == old
    cd.connect(target.path, ENTRY)
    [target] = cd.find_targets(ENTRY, _env(tmp_path))
    assert target.configured is True and target.current is None


def test_connect_refuses_broken_json(tmp_path: Path):
    path = tmp_path / cd.CONFIG_NAME
    path.write_text('{"mcpServers": {', encoding="utf-8")
    with pytest.raises(cd.ClaudeConfigError, match="không phải JSON"):
        cd.connect(path, ENTRY)
    assert path.read_text(encoding="utf-8") == '{"mcpServers": {'
    assert not list(tmp_path.glob("*.backup-*"))


def test_connect_accepts_bom_and_creates_new_file(tmp_path: Path):
    bom = tmp_path / "a" / cd.CONFIG_NAME
    bom.parent.mkdir()
    bom.write_bytes(b"\xef\xbb\xbf{}")
    assert cd.connect(bom, ENTRY).status == "added"
    fresh = tmp_path / "b" / cd.CONFIG_NAME
    fresh.parent.mkdir()
    res = cd.connect(fresh, ENTRY)
    assert res.status == "added" and res.backup is None
    assert json.loads(fresh.read_text(encoding="utf-8"))["mcpServers"][cd.SERVER_NAME] == ENTRY


def test_api_connect_flow(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, windows: None):
    claude = tmp_path / "Roaming" / "Claude"
    claude.mkdir(parents=True)
    for key, value in _env(tmp_path).items():
        monkeypatch.setenv(key, value)
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    client = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)

    status = client.get("/api/claude-desktop").json()
    assert status["found"] and not status["connected"]
    assert status["targets"][0]["path"] == str(claude / cd.CONFIG_NAME)
    assert "toeic_grader.cli.mcp" in status["command"]

    res = client.post("/api/claude-desktop/connect")
    assert res.status_code == 200, res.text
    assert res.json()["results"][0]["status"] == "added"
    assert client.get("/api/claude-desktop").json()["connected"]
    # Writing another app's config is a state change: no Origin, no write.
    bare = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE)
    assert bare.post("/api/claude-desktop/connect").status_code == 403


def test_setup_info_and_open_folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    client = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)
    (tmp_path / "data").mkdir(exist_ok=True)
    (tmp_path / "data" / "mcp_last_call.json").write_text(
        '{"at": "2026-12-03T10:42:00Z", "tool": "list_sessions"}', encoding="utf-8"
    )
    info = client.get("/api/setup").json()
    assert info["data_dir"] == str(tmp_path / "data")
    assert info["exams_dir"] == str(tmp_path / "exams")
    assert info["db"].endswith("toeic.sqlite3")
    assert info["keyring"] == {"service": "toeic-grader", "user": "anthropic-api-key"}
    assert info["mcp_last_call"]["tool"] == "list_sessions"
    cmd = info["claude_code_command"]
    assert cmd.startswith("claude mcp add --scope user toeic-speaking -- ")
    assert "toeic_grader.cli.mcp" in cmd
    # Only the app's own folders, by key, can be opened.
    opened: list[Path] = []
    monkeypatch.setattr("os.startfile", opened.append, raising=False)
    monkeypatch.setattr("os.name", "nt")
    assert client.post("/api/setup/open", json={"key": "C:/Windows"}).status_code == 404
    assert client.post("/api/setup/open", json={"key": "data"}).status_code == 200
    assert opened == [tmp_path / "data"]


def test_install_kind(tmp_path: Path):
    (tmp_path / "python").mkdir()
    exe = tmp_path / "python" / "python.exe"
    assert cd.install_kind(str(exe)) == "dev"
    (tmp_path / "toeic-bundle.json").write_text("{}", encoding="utf-8")
    assert cd.install_kind(str(exe)) == "installed"


# --- start-up ----------------------------------------------------------------------------------


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def test_health_identifies_the_app(tmp_path: Path):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    client = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE)
    assert client.get("/api/health").json()["app"] == launcher.APP_ID
    # After an update the browser must not mix a new page with a cached old script.
    for path in ("/", "/css/app.css", "/js/ui.js"):
        assert client.get(path).headers["cache-control"] == "no-cache", path


def test_port_state_free_other_ours():
    port = _free_port()
    assert launcher.port_state("127.0.0.1", port) == "free"

    class Handler(BaseHTTPRequestHandler):
        body = b"{}"

        def do_GET(self) -> None:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(self.body)

        def log_message(self, *args: object) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        busy = server.server_address[1]
        assert launcher.port_state("127.0.0.1", busy) == "other"
        Handler.body = json.dumps({"app": launcher.APP_ID}).encode()
        assert launcher.port_state("127.0.0.1", busy) == "ours"
        assert launcher.find_free_port("127.0.0.1", busy) != busy
    finally:
        server.shutdown()
        server.server_close()


# --- bundled Whisper model ---------------------------------------------------------------------


def _bundle(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "Cài đặt" / "TOEIC Speaking"
    (root / "python").mkdir(parents=True)
    (root / "toeic-bundle.json").write_text("{}", encoding="utf-8")
    monkeypatch.setattr(sys, "prefix", str(root / "python"))
    return root


def test_models_dir_prefers_bundled_model(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data"))
    user_dir = tmp_path / "data" / "models"
    assert runner.models_dir(cfg) == user_dir  # dev checkout: no bundle

    root = _bundle(tmp_path, monkeypatch)
    assert runner.models_dir(cfg) == user_dir  # bundle without the model
    (root / "models" / "models--Systran--faster-whisper-small").mkdir(parents=True)
    assert runner.models_dir(cfg) == root / "models"
    # A model the user downloaded into the data folder wins.
    (user_dir / "models--Systran--faster-whisper-small").mkdir(parents=True)
    assert runner.models_dir(cfg) == user_dir


def test_models_dir_respects_config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    root = _bundle(tmp_path, monkeypatch)
    (root / "models" / "models--Systran--faster-whisper-small.en").mkdir(parents=True)
    custom = tmp_path / "my-models"
    cfg = AppConfig(asr=AsrConfig(model="small.en", models_dir=custom))
    assert runner.models_dir(cfg) == custom
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "d"), asr=AsrConfig(model="small.en"))
    assert runner.models_dir(cfg) == root / "models"
