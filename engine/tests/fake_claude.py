"""A stand-in for the `claude` CLI (tests/test_claude_code.py).

`--version` and `auth status --json` answer like Claude Code 2.1. With `-p` it records what it was
given in $FAKE_CLAUDE_LOG, then follows $FAKE_CLAUDE_MODE:
- grade: saves a grade for every question the prompt does not list as "Already graded", then the
  summary, through the app's stores (as Claude would through the MCP tools), printing stream-json
  events;
- partial: grades the first question without a grade, then stops like a run that hit its usage
  limit (error result, no summary);
- fail: prints an error result without saving anything;
- hang: waits until it is killed.
$FAKE_CLAUDE_DELAY (seconds) slows the grading down. $FAKE_CLAUDE_SYNC (a folder) makes it wait
after the n-th tool result until the file <folder>/n exists, so a test can read the progress after
each answer without depending on how fast the computer is.
"""

from __future__ import annotations

import json
import os
import re
import sys
import time
from pathlib import Path


def emit(event: dict) -> None:
    print(json.dumps(event, ensure_ascii=False), flush=True)


_tool_results = 0


def tool_came_back() -> None:
    global _tool_results
    emit({"type": "user", "message": {"content": [{"type": "tool_result", "content": "ok"}]}})
    _tool_results += 1
    sync = os.environ.get("FAKE_CLAUDE_SYNC")
    if sync:
        gate = Path(sync) / str(_tool_results)
        end = time.monotonic() + 30.0
        while not gate.exists() and time.monotonic() < end:
            time.sleep(0.01)


def main(args: list[str]) -> int:
    if args == ["--version"]:
        print("2.1.330 (Claude Code)")
        return 0
    if args[:2] == ["auth", "status"]:
        print(
            json.dumps(
                {
                    "loggedIn": os.environ.get("FAKE_CLAUDE_LOGGED_IN", "1") == "1",
                    "authMethod": os.environ.get("FAKE_CLAUDE_AUTH", "claude.ai"),
                    "subscriptionType": "max",
                    "email": "learner@example.com",
                }
            )
        )
        return 0
    assert "-p" in args, args
    prompt = sys.stdin.read()
    mcp = json.loads(Path(args[args.index("--mcp-config") + 1]).read_text("utf-8"))
    Path(os.environ["FAKE_CLAUDE_LOG"]).write_text(
        json.dumps(
            {
                "argv": args,
                "prompt": prompt,
                "mcp": mcp,
                "cwd": os.getcwd(),
                "has_api_key": "ANTHROPIC_API_KEY" in os.environ,
            }
        ),
        "utf-8",
    )
    mode = os.environ.get("FAKE_CLAUDE_MODE", "grade")
    server = {"name": "toeic-speaking"}
    if mode == "mcp_down":
        server["status"] = "failed"  # what claude -p reports when the MCP server did not start
    emit({"type": "system", "subtype": "init", "mcp_servers": [server]})
    if mode == "mcp_down":
        emit(
            {
                "type": "result",
                "subtype": "success",
                "is_error": False,
                "result": "I could not find the grading tools.",
            }
        )
        return 0
    if mode == "max_turns":
        emit({"type": "result", "subtype": "error_max_turns", "is_error": True})
        return 1
    if mode == "hang":
        time.sleep(120)
        return 0
    if mode == "fail":
        print("some warning on stderr")
        emit(
            {
                "type": "result",
                "subtype": "success",
                "is_error": True,
                "result": "Not logged in · Please run /login",
            }
        )
        return 1

    sys.path.insert(0, str(Path(__file__).parent))
    from helpers import valid_grade, valid_summary
    from toeic_grader.config import load_config
    from toeic_grader.grading.store import GradeStore

    sid = re.search(r"Grade session `([^`]+)`", prompt).group(1)  # type: ignore[union-attr]
    store = GradeStore(load_config())
    delay = float(os.environ.get("FAKE_CLAUDE_DELAY", "0"))  # lets a browser test see progress
    kept = re.search(r"Already graded: \[([\d, ]*)\]", prompt)
    skip = {int(x) for x in kept.group(1).split(",") if x.strip()} if kept else set()
    if mode == "partial":
        graded = store.grades(sid)
        q = next(q for q in store.questions(sid) if q not in graded)
        store.save_item_grade(sid, q, valid_grade(q), "mcp", None)
        tool_came_back()
        emit({"type": "result", "subtype": "success", "is_error": True, "result": "Usage limit"})
        return 1
    for q in store.questions(sid):
        if q in skip:
            continue
        time.sleep(delay)
        store.save_item_grade(sid, q, valid_grade(q), "mcp", None)
        tool_came_back()
    store.save_summary(sid, valid_summary())
    tool_came_back()
    emit({"type": "result", "subtype": "success", "is_error": False, "result": "Đã chấm xong."})
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
