"""Grading through the learner's Claude Code
(docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md A3), with a
fake `claude` CLI (tests/fake_claude.py): no network and no Claude plan used."""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import analyzed_session, fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.grading import claude_code
from toeic_grader.grading.claude_code import ClaudeCodeError, ClaudeCodeGrader
from toeic_grader.web.server import create_app

FAKE = [sys.executable, str(Path(__file__).with_name("fake_claude.py"))]
BASE = "http://127.0.0.1:8765"


@pytest.fixture
def config(isolated_dirs: Path, tmp_path: Path) -> AppConfig:
    # The fake loads the default config, which reads TOEIC_DATA_DIR: the same database.
    return AppConfig(paths=PathsConfig(data_dir=isolated_dirs, exams_dir=tmp_path / "exams"))


@pytest.fixture
def log(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "fake-claude.json"
    monkeypatch.setenv("FAKE_CLAUDE_LOG", str(path))
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-should-not-reach-claude")
    return path


def test_status_says_what_to_fix_and_never_the_account(monkeypatch):
    st = claude_code.status(FAKE)
    assert st == {
        "installed": True,
        "version": "2.1.330",
        "logged_in": True,
        "plan": "max",
        "problem": None,
    }
    assert "example.com" not in json.dumps(st)
    monkeypatch.setenv("FAKE_CLAUDE_LOGGED_IN", "0")
    assert "chưa đăng nhập" in claude_code.status(FAKE)["problem"]
    monkeypatch.setenv("FAKE_CLAUDE_LOGGED_IN", "1")
    monkeypatch.setenv("FAKE_CLAUDE_AUTH", "console")
    assert "tính phí" in claude_code.status(FAKE)["problem"]
    assert claude_code.status(None)["problem"] == "Máy chưa cài Claude Code."


def test_grades_the_whole_session_with_only_the_app_tools(config, log):
    sid = analyzed_session(config, questions=[3, 11])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    job = grader.get(grader.submit("speaking", sid, background=False))
    assert job is not None
    assert job["state"] == "done", job
    assert (job["done"], job["total"], job["summary_saved"]) == (2, 2, True)

    seen = json.loads(log.read_text("utf-8"))
    argv = seen["argv"]
    assert argv[argv.index("--permission-mode") + 1] == "dontAsk"
    assert "--strict-mcp-config" in argv and "--no-session-persistence" in argv
    allowed = argv[argv.index("--allowedTools") + 1].split(",")
    assert allowed and all(t.startswith("mcp__toeic-speaking__") for t in allowed)
    assert "mcp__toeic-speaking__submit_item_grade" in allowed
    assert list(seen["mcp"]["mcpServers"]) == ["toeic-speaking"]
    assert not seen["has_api_key"]  # always the plan login, never a billed key
    assert f"Grade session `{sid}`" in seen["prompt"] and "nobody watching" in seen["prompt"]
    assert not Path(seen["cwd"]).exists()  # the run folder is removed


def test_a_failed_run_says_why_and_what_was_saved(config, log, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "fail")
    sid = analyzed_session(config, questions=[3, 11])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    job = grader.get(grader.submit("speaking", sid, background=False))
    assert job is not None and job["state"] == "failed"
    assert "Not logged in" in job["error"] and "Đã lưu 0/2 câu" in job["error"]


def _failed_job(config, log, monkeypatch, mode: str) -> dict:
    monkeypatch.setenv("FAKE_CLAUDE_MODE", mode)
    sid = analyzed_session(config, questions=[3, 11])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    job = grader.get(grader.submit("speaking", sid, background=False))
    assert job is not None and job["state"] == "failed", job
    return job


def test_running_out_of_time_is_named(config, log, monkeypatch):
    """C4-11: a run cut off by the time limit says so, not just "stopped half way"."""
    monkeypatch.setattr(claude_code, "TIMEOUT_S", 1)
    error = _failed_job(config, log, monkeypatch, "hang")["error"]
    assert "quá thời gian" in error and "Đã lưu 0/2 câu" in error


def test_running_out_of_turns_is_named(config, log, monkeypatch):
    error = _failed_job(config, log, monkeypatch, "max_turns")["error"]
    assert "hết số lượt" in error and "Đã lưu 0/2 câu" in error


def test_a_grading_server_that_did_not_start_is_named(config, log, monkeypatch):
    error = _failed_job(config, log, monkeypatch, "mcp_down")["error"]
    assert "công cụ chấm" in error and "toeic-speaking" in error and "Đã lưu 0/2 câu" in error


def test_status_names_a_timeout(monkeypatch):
    import subprocess

    def slow(cmd, **_kw):
        raise subprocess.TimeoutExpired(cmd, 30)

    monkeypatch.setattr(claude_code.subprocess, "run", slow)
    problem = claude_code.status(["claude"])["problem"]
    assert "không trả lời" in problem and "30 giây" in problem


def test_an_internal_error_still_kills_the_run(config, log, monkeypatch):
    """If the app fails while claude runs (e.g. reading progress from SQLite), the claude
    process must not be left running on its own."""
    import subprocess

    monkeypatch.setenv("FAKE_CLAUDE_DELAY", "3")
    sid = analyzed_session(config, questions=[3, 11])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    runs: list[subprocess.Popen] = []
    real_popen = subprocess.Popen

    class Recording(real_popen):  # type: ignore[misc, valid-type]
        def __init__(self, args, *rest, **kwargs):
            super().__init__(args, *rest, **kwargs)
            if "-p" in args:
                runs.append(self)

    def broken(job):
        raise RuntimeError("database is locked")

    monkeypatch.setattr(subprocess, "Popen", Recording)
    monkeypatch.setattr(grader, "_progress", broken)
    job = grader.get(grader.submit("speaking", sid, background=False))
    assert job is not None and job["state"] == "failed" and "database is locked" in job["error"]
    assert len(runs) == 1 and runs[0].poll() is not None, "claude was left running"
    assert not grader.busy()


def test_stop_kills_the_run(config, log, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "hang")
    sid = analyzed_session(config, questions=[3])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    job_id = grader.submit("speaking", sid)
    deadline = time.monotonic() + 30
    while not log.exists() and time.monotonic() < deadline:  # the fake got the prompt
        time.sleep(0.1)
    with pytest.raises(ClaudeCodeError, match="đang chấm"):
        grader.submit("speaking", sid)
    assert grader.stop(job_id)
    while grader.get(job_id)["state"] == "running" and time.monotonic() < deadline:  # type: ignore[index]
        time.sleep(0.1)
    job = grader.get(job_id)
    assert job is not None and job["state"] == "stopped", job


def test_refuses_before_starting_when_claude_code_cannot_grade(config, log, monkeypatch):
    sid = analyzed_session(config, questions=[3])
    monkeypatch.setenv("FAKE_CLAUDE_LOGGED_IN", "0")
    with pytest.raises(ClaudeCodeError, match="chưa đăng nhập"):
        ClaudeCodeGrader(config, find=lambda: FAKE).submit("speaking", sid)
    with pytest.raises(ClaudeCodeError, match="chưa cài"):
        ClaudeCodeGrader(config, find=lambda: None).submit("speaking", sid)
    assert not log.exists()


def test_api_routes(config, log):
    sid = analyzed_session(config, questions=[3])
    app = create_app(config, fake_transcriber())
    app.state.claude_code.find = lambda: FAKE
    client = TestClient(app, base_url=BASE, headers={"Origin": BASE})
    assert client.get("/api/claude-code").json()["plan"] == "max"
    assert (
        client.post(
            "/api/claude-code/grade", json={"kind": "speaking", "session_id": "nope"}
        ).status_code
        == 404
    )
    job = client.post("/api/claude-code/grade", json={"kind": "speaking", "session_id": sid}).json()
    deadline = time.monotonic() + 60
    while job["state"] == "running" and time.monotonic() < deadline:
        time.sleep(0.2)
        job = client.get(f"/api/claude-code/jobs/{job['job_id']}").json()
    assert job["state"] == "done", job
    assert client.get(f"/api/sessions/{sid}/grades").json()["grades"]
    assert client.get("/api/claude-code/jobs/nope").status_code == 404
    assert client.post("/api/claude-code/jobs/nope/stop").json() == {"stopped": False}


def test_shutdown_kills_running_claude_job(config, log, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "hang")
    sid = analyzed_session(config, questions=[3])
    app = create_app(config, fake_transcriber())
    app.state.claude_code.find = lambda: FAKE
    with TestClient(app, base_url=BASE, headers={"Origin": BASE}) as client:
        res = client.post("/api/claude-code/grade", json={"kind": "speaking", "session_id": sid})
        assert res.status_code == 200
        job_id = res.json()["job_id"]
        deadline = time.monotonic() + 30
        while not log.exists() and time.monotonic() < deadline:
            time.sleep(0.05)
        assert log.exists()

    deadline = time.monotonic() + 10
    while (
        (job := app.state.claude_code.get(job_id)) is not None
        and job["state"] == "running"
        and time.monotonic() < deadline
    ):
        time.sleep(0.05)
    job = app.state.claude_code.get(job_id)
    assert job is not None and job["state"] == "stopped", job
    assert app.state.claude_code._procs == {}
