"""Home page "⋯" menu: rename and delete an exam, with Undo (server trash)."""

from __future__ import annotations

import json

import pytest

from helpers import copy_sample_pack, standard_timing

pytestmark = pytest.mark.e2e


def _video_exam(live_server, folder: str = "de-thu") -> str:
    d = live_server.config.paths.resolved_exams_dir / folder
    d.mkdir(parents=True)
    (d / f"{folder}.mp4").write_bytes(b"fake")
    data = standard_timing(f"{folder}.mp4")
    data["title"] = "Đề video thử"
    (d / f"{folder}.timing.json").write_text(json.dumps(data), "utf-8")
    return f"video:{folder}/{folder}.mp4"


def test_rename_with_keyboard_and_undo(live_server, page):
    exam_id = _video_exam(live_server)
    page.goto(live_server.url + "/")
    row = page.locator(f"#exams li[data-exam='{exam_id}']")
    menu = row.get_by_role("button", name="Thao tác khác với đề Đề video thử")
    menu.focus()
    page.keyboard.press("Enter")
    assert menu.get_attribute("aria-expanded") == "true"
    items = row.get_by_role("menuitem")
    assert items.all_inner_texts() == ["Xem thử (không ghi âm)", "Đổi tên", "Xóa đề"]
    assert page.evaluate("document.activeElement.textContent") == "Xem thử (không ghi âm)"
    page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")

    box = row.get_by_role("textbox", name="Tên đề mới")
    assert box.evaluate("e => e === document.activeElement")
    box.fill("Đề số 7")
    page.keyboard.press("Enter")
    page.locator(".toast:not(.leaving)").wait_for()
    assert row.locator(".title").inner_text() == "Đề số 7"
    page.locator(".toast:not(.leaving)").get_by_role("button", name="Hoàn tác").click()
    page.wait_for_function(
        f"document.querySelector(\"#exams li[data-exam='{exam_id}'] .title\").textContent"
        " === 'Đề video thử'"
    )
    # Escape closes the menu and gives focus back to the button.
    menu = row.get_by_role("button", name="Thao tác khác với đề Đề video thử")
    menu.click()
    page.keyboard.press("Escape")
    assert row.get_by_role("menu").is_hidden()
    assert menu.evaluate("e => e === document.activeElement")
    assert not page.js_errors


def test_delete_exam_and_undo(live_server, page):
    exam_id = _video_exam(live_server)
    exams = live_server.config.paths.resolved_exams_dir
    page.goto(live_server.url + "/")
    row = page.locator(f"#exams li[data-exam='{exam_id}']")
    row.get_by_role("button", name="Thao tác khác với đề Đề video thử").click()
    row.get_by_role("menuitem", name="Xóa đề").click()
    toast = page.locator(".toast:not(.leaving)")
    toast.wait_for()
    assert row.count() == 0 and not (exams / "de-thu").exists()
    toast.get_by_role("button", name="Hoàn tác").click()
    row.wait_for()
    assert (exams / "de-thu" / "de-thu.timing.json").is_file()

    # Deleted for good once the toast closes; the files stay in the trash for a week.
    row.get_by_role("button", name="Thao tác khác với đề Đề video thử").click()
    row.get_by_role("menuitem", name="Xóa đề").click()
    page.locator(".toast:not(.leaving)").get_by_role("button", name="Đóng thông báo").click()
    assert row.count() == 0
    assert any((exams / ".trash").iterdir())
    assert not page.js_errors


def test_builtin_sample_has_no_delete(live_server, page):
    copy_sample_pack(live_server.config.paths.resolved_exams_dir)
    page.goto(live_server.url + "/")
    rows = page.locator("#exams li[data-exam^='pack:']")
    rows.first.wait_for()
    for i in range(rows.count()):
        menu = rows.nth(i).locator(".menu-button")
        menu.click()
        labels = rows.nth(i).get_by_role("menuitem").all_inner_texts()
        page.keyboard.press("Escape")
        assert "Xóa đề" not in labels and "Đổi tên" in labels
