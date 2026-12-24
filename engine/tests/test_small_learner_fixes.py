"""Messages a learner reads: no file paths (M36), one clear next step for Claude Code (M38)."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest

from toeic_grader.grading import claude_code
from toeic_grader.pronunciation.engine import PhoneEngine
from toeic_grader.web.routes.sessions import _phone_summary


def test_missing_phone_model_is_reported_without_a_path(tmp_path: Path) -> None:
    engine = PhoneEngine(tmp_path / "phone")
    assert engine.available() is False
    assert engine.problem == "máy này chưa cài mô hình phân tích từng âm"


@pytest.mark.parametrize(
    ("saved", "shown"),
    [
        ("chưa có model âm vị (/home/a/models/phone/model.int8.onnx)", "chưa có model âm vị"),
        ("chưa có model âm vị (C:\\Users\\a\\model.int8.onnx)", "chưa có model âm vị"),
        ("tắt trong cấu hình ([pronunciation] enabled = false)",) * 2,
        (None, None),
    ],
)
def test_older_analyses_lose_the_path_too(saved: str | None, shown: str | None) -> None:
    out = _phone_summary({"status": "unavailable", "reason": saved, "flags": []}, [])
    assert out["reason"] == shown


@pytest.mark.parametrize(
    ("auth", "says"),
    [
        ({"loggedIn": True, "authMethod": "api_key"}, "claude auth login"),
        ({"loggedIn": False}, "chưa đăng nhập"),
    ],
)
def test_claude_code_problem_names_one_next_step(
    monkeypatch: pytest.MonkeyPatch, auth: dict[str, Any], says: str
) -> None:
    def run(argv: list[str], **_kw: Any) -> subprocess.CompletedProcess[str]:
        out = "2.0.0 (Claude Code)" if argv[-1] == "--version" else json.dumps(auth)
        return subprocess.CompletedProcess(argv, 0, stdout=out, stderr="")

    monkeypatch.setattr(claude_code.subprocess, "run", run)
    info = claude_code.status(["claude"])
    assert says in info["problem"]
    assert claude_code.TERMINAL in info["problem"]
