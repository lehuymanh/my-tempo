"""Engine mode (ADR-006): the app runs behind Nhịp's server, JSON API only, per-run key required."""

from __future__ import annotations

import json
import os
import queue
import secrets
import subprocess
import sys
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.web.server import ENGINE_KEY_ENV, create_app

BASE = "http://127.0.0.1:8765"
KEY = secrets.token_urlsafe(32)


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


@pytest.fixture
def client(config: AppConfig) -> TestClient:
    return TestClient(create_app(config, fake_transcriber(), engine_key=KEY), base_url=BASE)


def test_requests_need_the_key(client):
    assert client.get("/api/health").status_code == 401
    assert client.get("/api/health", headers={"X-Engine-Key": "wrong"}).status_code == 401
    ok = client.get("/api/health", headers={"X-Engine-Key": KEY})
    assert ok.status_code == 200 and ok.json()["app"] == "toeic-grader"


def test_a_browser_or_another_host_is_refused_even_with_the_key(client):
    key = {"X-Engine-Key": KEY}
    assert client.get("/api/health", headers={**key, "Origin": BASE}).status_code == 403
    other = TestClient(client.app, base_url="http://evil.example:8765")
    assert other.get("/api/health", headers=key).status_code == 403


def test_no_pages_only_the_api(client):
    key = {"X-Engine-Key": KEY}
    assert client.get("/", headers=key).status_code == 404
    assert client.get("/index.html", headers=key).status_code == 404
    # A write without Origin reaches the app (Nhịp's server sends none); here it is a 404 from
    # the route, not a refusal from the guard.
    res = client.post(
        "/api/claude-code/grade", headers=key, json={"kind": "speaking", "session_id": "nope"}
    )
    assert res.status_code == 404


def test_the_normal_app_is_unchanged(config):
    client = TestClient(create_app(config, fake_transcriber()), base_url=BASE)
    assert client.get("/").status_code == 404  # legacy web/static removed in G9
    assert client.get("/api/health").status_code == 200  # no key needed outside engine mode


def _engine_env(tmp_path: Path, key: str | None) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k != ENGINE_KEY_ENV}
    env["TOEIC_DATA_DIR"] = str(tmp_path / "data")
    if key is not None:
        env[ENGINE_KEY_ENV] = key
    return env


def _read_ready_line(proc: subprocess.Popen[str], timeout_s: float = 30.0) -> dict[str, object]:
    assert proc.stdout is not None
    q: queue.Queue[str] = queue.Queue(maxsize=1)

    def _reader() -> None:
        assert proc.stdout is not None
        q.put(proc.stdout.readline())

    threading.Thread(target=_reader, daemon=True).start()
    try:
        line = q.get(timeout=timeout_s)
    except queue.Empty as exc:
        raise TimeoutError(f"engine did not emit ready line within {timeout_s}s") from exc
    if not line:
        stderr = proc.stderr.read() if proc.stderr is not None else ""
        raise AssertionError(f"engine exited before ready (code={proc.poll()}): {stderr}")
    return json.loads(line)


def _stop_proc(proc: subprocess.Popen[str]) -> None:
    if proc.poll() is None:
        proc.kill()
    if proc.stdin is not None and proc.stdin.closed:
        proc.stdin = None  # communicate() would flush it
    try:
        proc.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait(timeout=10)


def test_serve_engine_prints_its_port_and_answers_only_with_the_key(tmp_path):
    proc = subprocess.Popen(
        [sys.executable, "-m", "toeic_grader.cli.app", "serve", "--engine"],
        env=_engine_env(tmp_path, KEY),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    try:
        ready = _read_ready_line(proc)
        assert ready["engine"] == "ready" and ready["port"] > 0
        url = f"http://127.0.0.1:{ready['port']}/api/health"
        req = urllib.request.Request(url, headers={"X-Engine-Key": KEY})
        with urllib.request.urlopen(req, timeout=10) as res:
            assert json.load(res)["version"] == ready["version"]
        with pytest.raises(urllib.error.HTTPError) as refused:
            urllib.request.urlopen(url, timeout=10)
        assert refused.value.code == 401
    finally:
        _stop_proc(proc)


def test_serve_engine_refuses_to_start_without_a_long_key(tmp_path):
    for key in (None, "short"):
        res = subprocess.run(
            [sys.executable, "-m", "toeic_grader.cli.app", "serve", "--engine"],
            env=_engine_env(tmp_path, key),
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )
        assert res.returncode == 2, res.stderr
        assert ENGINE_KEY_ENV in res.stderr and res.stdout == ""


def test_serve_engine_exits_when_its_parent_closes_stdin(tmp_path):
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "toeic_grader.cli.app",
            "serve",
            "--engine",
            "--exit-on-stdin-close",
        ],
        env=_engine_env(tmp_path, KEY),
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
    )
    try:
        assert proc.stdin is not None
        assert _read_ready_line(proc)["engine"] == "ready"
        assert proc.poll() is None  # stays up while the parent's end of stdin is open
        proc.stdin.close()  # what the OS does when Nhịp's server exits or dies
        assert proc.wait(timeout=20) == 0
    finally:
        _stop_proc(proc)
