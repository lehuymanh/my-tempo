"""Shared page shell (PLAN_UI_REDESIGN R1): main navigation, icons, delete with Undo."""

from __future__ import annotations

import pytest

from helpers import short_pack

pytestmark = pytest.mark.e2e


def _new_session(page) -> str:
    return page.evaluate(
        "fetch('/api/sessions', {method: 'POST', headers: {'Content-Type': 'application/json'},"
        " body: JSON.stringify({exam_id: 'pack:short'})}).then(r => r.json())"
        ".then(d => d.session_id)"
    )


def _status(page, session_id: str) -> int:
    return page.evaluate(f"fetch('/api/sessions/{session_id}').then(r => r.status)")


def test_navigation_and_icons_on_every_page(live_server, page):
    for path, current in [
        ("/", "Luyện thi"),
        ("/practice.html", "Luyện câu"),
        ("/settings.html", "Cài đặt"),
        ("/mic-check.html", "Cài đặt"),
        ("/stability.html", "Cài đặt"),
    ]:
        page.goto(live_server.url + path)
        nav = page.get_by_role("navigation", name="Trang chính")
        links = nav.get_by_role("link")
        assert links.all_inner_texts() == ["Luyện thi", "Luyện câu", "Đề thi", "Bài đã làm", "Cài đặt"]
        assert nav.locator("[aria-current=page]").inner_text() == current
        # Placeholders became SVG icons; none are left behind.
        assert nav.locator("svg.icon").count() == 5
        assert page.locator("i[data-icon]").count() == 0
    page.goto(live_server.url + "/settings.html")
    assert page.get_by_role("link", name="Kiểm tra mic").is_visible()
    page.get_by_role("heading", name="Kết nối Claude Desktop").wait_for()


def test_delete_session_with_undo(live_server, page):
    short_pack(live_server.config.paths.resolved_exams_dir)
    page.goto(live_server.url + "/")
    session_id = _new_session(page)
    page.reload()
    row = page.locator("#sessions li").filter(has_text=session_id)
    row.get_by_role("button", name="Xóa").click()

    toast = page.locator(".toast:not(.leaving)")
    assert row.is_hidden() and toast.is_visible()
    toast.get_by_role("button", name="Hoàn tác").click()
    assert row.is_visible()
    assert _status(page, session_id) == 200  # nothing was deleted

    row.get_by_role("button", name="Xóa").click()
    page.locator(".toast:not(.leaving)").get_by_role("button", name="Đóng thông báo").click()
    page.get_by_text("Chưa có bài nào").wait_for()  # shown once the delete went through
    assert _status(page, session_id) == 404
