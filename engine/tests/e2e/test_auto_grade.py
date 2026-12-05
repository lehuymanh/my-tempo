"""The "Chấm tự động" block of the review page (docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md A2), with the
fake `claude` CLI of tests/fake_claude.py: no network, no Claude plan used."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from helpers import analyzed_session

pytestmark = pytest.mark.e2e

FAKE = [sys.executable, str(Path(__file__).parent.parent / "fake_claude.py")]


@pytest.fixture
def fake_claude(live_server, tmp_path, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_LOG", str(tmp_path / "fake-claude.json"))
    live_server.app.state.claude_code.find = lambda: FAKE
    return live_server


def test_auto_grade_is_the_main_action_and_shows_progress(fake_claude, page, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_DELAY", "1")
    sid = analyzed_session(fake_claude.config, questions=[3, 11])
    page.goto(f"{fake_claude.url}/review.html?session={sid}")
    start = page.get_by_role("button", name="Chấm tự động")
    start.wait_for()
    block = page.locator(".auto-grade")
    assert "gói Max" in block.inner_text() and "bản ghi âm không được gửi" in block.inner_text()
    # One main action: the copy button steps down once Claude Code can grade.
    assert "primary" in (start.get_attribute("class") or "")
    copy = page.get_by_role("button", name="Chép lời nhắn")
    assert copy.is_visible() and "primary" not in (copy.get_attribute("class") or "")

    start.click()
    assert page.get_by_role("button", name="Dừng").is_visible()
    page.locator(".auto-grade progress").wait_for()
    page.get_by_text("Đã chấm 1/2 câu").wait_for(timeout=15_000)
    page.locator(".score-block").wait_for(timeout=30_000)
    assert page.locator(".auto-grade").count() == 0  # graded: the invite is gone
    assert not page.js_errors


def test_stop_and_retry_message(fake_claude, page, monkeypatch):
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "hang")
    sid = analyzed_session(fake_claude.config, questions=[3])
    page.goto(f"{fake_claude.url}/review.html?session={sid}")
    page.get_by_role("button", name="Chấm tự động").click()
    page.get_by_text("Claude Code đang đọc bài").wait_for(timeout=15_000)
    page.get_by_role("button", name="Dừng").click()
    page.get_by_text("Đã dừng. Lưu được 0/1 câu.").wait_for(timeout=15_000)
    assert page.get_by_role("button", name="Dừng").is_hidden()
    assert page.get_by_role("button", name="Chấm tự động").is_enabled()
    assert not page.js_errors


def test_without_claude_code_the_copy_way_stays_main(live_server, page):
    live_server.app.state.claude_code.find = lambda: None
    sid = analyzed_session(live_server.config, questions=[3])
    page.goto(f"{live_server.url}/review.html?session={sid}")
    page.get_by_text("Máy chưa cài Claude Code.").wait_for()
    assert page.get_by_role("button", name="Chấm tự động").count() == 0
    copy = page.get_by_role("button", name="Chép lời nhắn")
    assert "primary" in (copy.get_attribute("class") or "")
    assert not page.js_errors
