"""Grading through the learner's own `claude` CLI (`claude -p`).

The app runs the learner's own `claude` CLI headless (`claude -p`), logged in with their Claude
plan, against this app's MCP server only: `--strict-mcp-config` loads no other server, only the
grading tools are allowed and `--permission-mode dontAsk` refuses every other tool instead of
waiting for an answer. Grades still go through submit_item_grade / submit_writing_grade and their
checks; progress is read back from the database.

What leaves the machine is what the paste-into-Claude way sends: the grading prompt, the
transcripts and numbers of a Speaking test (never audio), or the typed answers and pictures of a
Writing test. Claude Code keeps no transcript of the run (`--no-session-persistence`) and the app
does not log the stream. ANTHROPIC_API_KEY is removed from the child's environment, so Claude
Code always uses the plan login, never a billed key.
"""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import signal
import subprocess
import tempfile
import threading
import uuid
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from toeic_grader import claude_desktop
from toeic_grader.config import AppConfig
from toeic_grader.grading.store import GradeStore
from toeic_grader.writing_sessions import WritingStore

SERVER = claude_desktop.SERVER_NAME
TOOLS = {
    "speaking": (
        "get_session_overview",
        "get_rubric",
        "get_item_evidence",
        "get_learner_history",
        "submit_item_grade",
        "submit_session_summary",
    ),
    "writing": ("get_writing_test", "get_rubric", "submit_writing_grade", "submit_writing_summary"),
}
MAX_TURNS = 100  # 11 answers x (evidence + grade + a resend) + rubrics + summary, with room
TIMEOUT_S = 40 * 60
KILL_WAIT_S = 15  # taskkill, and the wait for a killed claude to exit
MAX_JOBS_KEPT = 5
UNATTENDED = (
    "\n\nThe app started you with nobody watching: never ask a question, work to the end, then "
    "reply with one short line in Vietnamese."
)
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
TERMINAL = "PowerShell" if os.name == "nt" else "Terminal"

Argv = list[str]


class ClaudeCodeError(Exception):
    """A problem the learner can fix (Claude Code missing, not logged in); Vietnamese."""


def find_claude() -> Argv | None:
    """The command that runs `claude`, or None when Claude Code is not installed."""
    exe = shutil.which("claude")
    if exe:
        return [exe]
    # The native installer puts claude in ~/.local/bin, which may be missing from PATH when the
    # app starts from its shortcut.
    for name in ("claude.exe", "claude"):
        path = Path.home() / ".local" / "bin" / name
        if path.is_file():
            return [str(path)]
    return None


def child_env() -> dict[str, str]:
    env = dict(os.environ)
    env.pop("ANTHROPIC_API_KEY", None)
    return env


def status(argv: Argv | None) -> dict[str, Any]:
    """Whether Claude Code is installed and logged in with a Claude plan; never the account."""
    out: dict[str, Any] = {
        "installed": argv is not None,
        "version": None,
        "logged_in": False,
        "plan": None,
        "problem": None,
    }
    if argv is None:
        out["problem"] = "Máy chưa cài Claude Code."
        return out
    opts: dict[str, Any] = {
        "capture_output": True,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
        "timeout": 30,
        "env": child_env(),
        "stdin": subprocess.DEVNULL,
        "creationflags": NO_WINDOW,
    }
    try:
        ver = subprocess.run([*argv, "--version"], **opts)
        auth = subprocess.run([*argv, "auth", "status", "--json"], **opts)
    except subprocess.TimeoutExpired:
        out["problem"] = (
            "Claude Code không trả lời sau 30 giây. Thử lại; nếu vẫn vậy, mở "
            f"{TERMINAL}, gõ claude để xem nó có đang chờ bạn trả lời gì không."
        )
        return out
    except OSError as exc:
        out["problem"] = f"Không chạy được Claude Code: {exc}"
        return out
    words = ver.stdout.split()
    out["version"] = words[0] if ver.returncode == 0 and words else None
    try:
        info = json.loads(auth.stdout)
    except ValueError:
        info = {}
    info = info if isinstance(info, dict) else {}
    out["logged_in"] = bool(info.get("loggedIn"))
    if not out["logged_in"]:
        out["problem"] = f"Claude Code chưa đăng nhập. Mở {TERMINAL}, gõ claude rồi đăng nhập."
    elif info.get("authMethod") != "claude.ai":
        out["problem"] = (
            "Claude Code trên máy đang đăng nhập bằng tài khoản API (tính phí theo lượt), nên Nhịp "
            f"không tự chấm. Muốn chấm bằng gói Claude: mở {TERMINAL}, gõ claude auth login và "
            "chọn tài khoản claude.ai."
        )
    else:
        out["plan"] = info.get("subscriptionType")
    return out


def command(argv: Argv, kind: str, mcp_config: Path) -> Argv:
    allowed = ",".join(f"mcp__{SERVER}__{t}" for t in TOOLS[kind])
    return [
        *argv,
        "-p",
        "--strict-mcp-config",
        "--mcp-config",
        str(mcp_config),
        "--allowedTools",
        allowed,
        "--permission-mode",
        "dontAsk",
        "--output-format",
        "stream-json",
        "--verbose",
        "--max-turns",
        str(MAX_TURNS),
        "--no-session-persistence",
        # Only settings of the empty run folder: the learner's own hooks and plugins stay out.
        "--setting-sources",
        "project",
    ]


@dataclass
class CodeJob:
    job_id: str
    kind: str
    session_id: str
    state: str = "running"  # running / done / failed / stopped
    step: str = "Đang mở Claude Code"
    done: int = 0  # questions graded by this run
    total: int = 0  # questions this run has to grade (the session's, minus already_graded)
    summary_saved: bool = False
    error: str | None = None
    stop_requested: bool = False
    # Questions graded before the run started (a retry after a stopped run): kept, not progress.
    already_graded: tuple[int, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "kind": self.kind,
            "session_id": self.session_id,
            "state": self.state,
            "step": self.step,
            "done": self.done,
            "total": self.total,
            "already_graded": list(self.already_graded),
            "summary_saved": self.summary_saved,
            "error": self.error,
        }

    def saved_text(self) -> str:
        rest = " còn lại" if self.already_graded else ""
        return f"{self.done}/{self.total} câu{rest}"


class ClaudeCodeGrader:
    """Runs one `claude -p` at a time in a daemon thread; the last few jobs are kept for polling.
    `find` is swapped for a fake CLI in tests."""

    def __init__(
        self,
        config: AppConfig,
        config_file: Path | None = None,
        find: Callable[[], Argv | None] = find_claude,
    ) -> None:
        self.config = config
        self.config_file = config_file
        self.find = find
        self.grades = GradeStore(config)
        self.writing = WritingStore(config)
        self._lock = threading.Lock()
        self._jobs: dict[str, CodeJob] = {}
        self._procs: dict[str, subprocess.Popen[str]] = {}

    def status(self) -> dict[str, Any]:
        return status(self.find())

    def busy(self) -> bool:
        """A grading job is still running (Nhịp keeps its server up until it ends)."""
        with self._lock:
            return any(j.state == "running" for j in self._jobs.values())

    def is_grading(self, kind: str, session_id: str) -> bool:
        with self._lock:
            return any(
                j.state == "running" and j.kind == kind and j.session_id == session_id
                for j in self._jobs.values()
            )

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.as_dict() if job else None

    def _check_session(self, kind: str, session_id: str) -> tuple[list[int], dict[int, Any]]:
        if kind not in TOOLS:
            raise ClaudeCodeError(f"Không biết loại bài '{kind}'")
        if kind == "writing":
            if self.writing.get(session_id)["completed_at"] is None:
                raise ClaudeCodeError("Bài chưa nộp. Nộp bài trước khi chấm.")
            return self.writing.questions(session_id), self.writing.grades(session_id)
        if missing := self.grades.unanalyzed(session_id):
            raise ClaudeCodeError(
                "Chưa phân tích xong câu "
                + ", ".join(map(str, missing))
                + ". Đợi phân tích xong."
            )
        return self.grades.questions(session_id), self.grades.grades(session_id)

    def ready_argv(self) -> Argv:
        argv = self.find()
        st = status(argv)
        if st["problem"] or argv is None:
            raise ClaudeCodeError(st["problem"] or "Máy chưa cài Claude Code.")
        return argv

    def submit(
        self, kind: str, session_id: str, *, background: bool = True, argv: Argv | None = None
    ) -> str:
        """Grade the questions not graded yet, then the summary. Raises SessionNotFound."""
        questions, graded = self._check_session(kind, session_id)
        if argv is None:
            argv = self.ready_argv()
        # Snapshot at the start: grades a stopped run saved are kept and never counted as progress.
        already = tuple(q for q in questions if q in graded)
        job = CodeJob(
            uuid.uuid4().hex[:12],
            kind,
            session_id,
            total=len(questions) - len(already),
            already_graded=already,
        )
        with self._lock:
            if any(j.state == "running" for j in self._jobs.values()):
                raise ClaudeCodeError("Claude Code đang chấm một bài khác, đợi xong rồi thử lại.")
            self._jobs[job.job_id] = job
            for old in [j for j in self._jobs.values() if j.state != "running"][:-MAX_JOBS_KEPT]:
                del self._jobs[old.job_id]
        if background:
            threading.Thread(target=self._run, args=(job, argv), daemon=True).start()
        else:
            self._run(job, argv)
        return job.job_id

    def stop(self, job_id: str) -> bool:
        """Kill the run (and the MCP server it started). False when nothing is running."""
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None or job.state != "running":
                return False
            job.stop_requested = True
            proc = self._procs.get(job_id)
        if proc is not None:
            _kill_tree(proc)
        return True

    def stop_all(self) -> int:
        """Kill every active `claude -p` run (and its MCP children). Safe to call repeatedly."""
        with self._lock:
            running = [
                (job, self._procs.get(job.job_id))
                for job in self._jobs.values()
                if job.state == "running"
            ]
            for job, _ in running:
                job.stop_requested = True
        killed = 0
        for _, proc in running:
            if proc is not None:
                _kill_tree(proc)
                killed += 1
        return killed

    def _progress(self, job: CodeJob) -> None:
        if job.kind == "writing":
            graded = self.writing.grades(job.session_id)
            saved = self.writing.summary(job.session_id) is not None
        else:
            graded = self.grades.grades(job.session_id)
            saved = self.grades.summary(job.session_id) is not None
        done = len([q for q in graded if q not in job.already_graded])
        with self._lock:
            job.done, job.summary_saved = done, saved
            if job.state == "running":
                job.step = (
                    "Đang viết tổng kết" if done >= job.total else f"Đã chấm {job.saved_text()}"
                )

    def _run(self, job: CodeJob, argv: Argv) -> None:
        tmp = Path(tempfile.mkdtemp(prefix="toeic-claude-"))
        result: dict[str, Any] | None = None
        tail: deque[str] = deque(maxlen=5)  # last non-JSON lines, for an error message
        proc: subprocess.Popen[str] | None = None
        try:
            with self._lock:
                stopped_early = job.stop_requested
            if stopped_early:
                self._progress(job)
                self._finish(job, result, tail)
                return
            mcp_config = tmp / "mcp.json"
            entry = claude_desktop.server_entry(self.config_file)
            mcp_config.write_text(json.dumps({"mcpServers": {SERVER: entry}}), "utf-8")
            from toeic_grader.mcp_server.server import grading_prompt  # MCP SDK: only now

            prompt = (
                grading_prompt(job.kind, job.session_id, graded=job.already_graded) + UNATTENDED
            )
            popen_opts: dict[str, Any] = {}
            if os.name != "nt":
                popen_opts["start_new_session"] = True
            with self._lock:
                stopped_early = job.stop_requested
            if stopped_early:
                self._progress(job)
                self._finish(job, result, tail)
                return
            proc = subprocess.Popen(
                command(argv, job.kind, mcp_config),
                cwd=tmp,
                env=child_env(),
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                creationflags=NO_WINDOW,
                **popen_opts,
            )
            abort_early = False
            mcp_down = False
            with self._lock:
                if job.stop_requested:
                    abort_early = True
                else:
                    self._procs[job.job_id] = proc
                    job.step = "Claude Code đang đọc bài"
            if abort_early:
                _kill_tree(proc)
                proc.wait()
                self._progress(job)
                self._finish(job, result, tail)
                return
            timed_out = threading.Event()

            def cut_off(p: subprocess.Popen[str] = proc) -> None:
                timed_out.set()
                _kill_tree(p)

            timer = threading.Timer(TIMEOUT_S, cut_off)
            timer.daemon = True
            timer.start()
            try:
                assert proc.stdin is not None and proc.stdout is not None
                with contextlib.suppress(OSError):  # it may exit before reading the prompt
                    proc.stdin.write(prompt)
                    proc.stdin.close()
                for line in proc.stdout:
                    try:
                        event = json.loads(line)
                    except ValueError:
                        if line.strip():
                            tail.append(line.strip())
                        continue
                    if not isinstance(event, dict):
                        continue
                    if event.get("type") == "system" and event.get("subtype") == "init":
                        for srv in event.get("mcp_servers") or []:
                            if (
                                isinstance(srv, dict)
                                and srv.get("name") == SERVER
                                and srv.get("status") not in (None, "connected")
                            ):
                                mcp_down = True
                    if event.get("type") == "result":
                        result = event
                    if event.get("type") in ("user", "result"):  # a tool came back
                        self._progress(job)
                proc.wait()
            finally:
                timer.cancel()
            self._progress(job)
            self._finish(job, result, tail, timed_out.is_set(), mcp_down)
        except Exception as exc:
            if proc is not None:  # never leave claude (and its MCP server) running unwatched
                _kill_tree(proc)
                with contextlib.suppress(subprocess.TimeoutExpired):
                    proc.wait(timeout=KILL_WAIT_S)
            with self._lock:
                job.state, job.error = "failed", f"Không chạy được Claude Code: {exc}"
        finally:
            with self._lock:
                self._procs.pop(job.job_id, None)
            shutil.rmtree(tmp, ignore_errors=True)

    def _finish(
        self,
        job: CodeJob,
        result: dict[str, Any] | None,
        tail: deque[str],
        timed_out: bool = False,
        mcp_down: bool = False,
    ) -> None:
        with self._lock:
            if job.stop_requested:
                job.state, job.step = "stopped", "Đã dừng"
                job.error = f"Đã dừng. Lưu được {job.saved_text()}."
                return
            if job.summary_saved and job.done >= job.total:
                job.state, job.step = "done", "Xong"
                return
            job.state, job.step = "failed", "Chưa xong"
            if timed_out:
                error = f"Claude Code chạy quá thời gian ({TIMEOUT_S // 60} phút) nên đã bị dừng."
            elif mcp_down:
                error = (
                    f"Claude Code không kết nối được công cụ chấm ({SERVER}), nên không chấm "
                    "được. Mở lại Nhịp rồi thử lại."
                )
            elif result is not None and result.get("subtype") == "error_max_turns":
                error = "Claude Code dừng vì đã dùng hết số lượt cho phép."
            elif result is not None and isinstance(result.get("result"), str) and result["result"]:
                error = result["result"][:300]
            elif tail:
                error = tail[-1][:300]
            else:
                error = "Claude Code dừng giữa chừng."
            job.error = f"{error} Đã lưu {job.saved_text()}."


def _kill_tree(proc: subprocess.Popen[str]) -> None:
    """Kill claude and its children (the MCP server); Windows does not do it with kill()."""
    if proc.poll() is not None:
        return
    if os.name == "nt":
        with contextlib.suppress(subprocess.TimeoutExpired, OSError):
            subprocess.run(
                ["taskkill", "/T", "/F", "/PID", str(proc.pid)],
                capture_output=True,
                creationflags=NO_WINDOW,
                check=False,
                timeout=KILL_WAIT_S,
            )
        if proc.poll() is None:  # taskkill hung or failed: at least end claude itself
            with contextlib.suppress(OSError):
                proc.kill()
    else:
        with contextlib.suppress(ProcessLookupError, PermissionError, OSError):
            os.killpg(proc.pid, signal.SIGKILL)
        if proc.poll() is None:
            with contextlib.suppress(ProcessLookupError, OSError):
                proc.kill()
