"""A stand-in for the `claude` CLI (tests/test_claude_code.py).

`--version` and `auth status --json` answer like Claude Code 2.1. With `-p` it records what it was
given in $FAKE_CLAUDE_LOG, then follows $FAKE_CLAUDE_MODE:
- grade: saves a grade for every question and the summary through the app's stores (as Claude
  would through the MCP tools), printing stream-json events;
- fail: prints an error result without saving anything;
- hang: waits until it is killed.
$FAKE_CLAUDE_DELAY (seconds) slows the grading down.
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


def tool_came_back() -> None:
    emit({"type": "user", "message": {"content": [{"type": "tool_result", "content": "ok"}]}})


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
    emit({"type": "system", "subtype": "init", "mcp_servers": [{"name": "toeic-speaking"}]})
    mode = os.environ.get("FAKE_CLAUDE_MODE", "grade")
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
    for q in store.questions(sid):
        time.sleep(delay)
        store.save_item_grade(sid, q, valid_grade(q), "mcp", None)
        tool_came_back()
    store.save_summary(sid, valid_summary())
    tool_came_back()
    emit({"type": "result", "subtype": "success", "is_error": False, "result": "Đã chấm xong."})
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
