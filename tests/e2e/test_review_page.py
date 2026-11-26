"""Compact review page (PLAN_UI_REDESIGN R5): grade invite, 11 rows, bottom player, score block."""

from __future__ import annotations

import pytest

from helpers import analyzed_session, valid_grade, valid_summary
from toeic_grader.grading.store import GradeStore

pytestmark = pytest.mark.e2e


def test_ungraded_review_rows_and_bottom_player(live_server, page):
    sid = analyzed_session(live_server.config)
    page.goto(f"{live_server.url}/review.html?session={sid}")
    rows = page.locator(".qrow")
    rows.nth(10).wait_for()
    assert rows.count() == 11
    # Rows start closed; the invite to grade is the main action.
    assert page.locator(".qrow[open]").count() == 0
    assert page.get_by_role("button", name="Chấm bằng Claude").is_visible()
    assert page.get_by_text("Chưa chấm điểm").is_visible()

    # "Nghe" plays in the bar at the bottom without opening the row.
    assert page.locator("#answer-bar").is_hidden()
    page.get_by_role("button", name="Nghe bản ghi câu 3").click()
    page.locator("#answer-bar").wait_for()
    assert page.locator("#answer-title").inner_text() == "Câu 3: bản ghi của bạn"
    assert page.locator(".qrow[data-q='3'][open]").count() == 0
    page.wait_for_function("document.getElementById('answer').dataset.q === '3'")
    page.get_by_role("button", name="Đóng trình nghe").click()
    assert page.locator("#answer-bar").is_hidden()

    # A row opens with the keyboard and shows the analysis; "Mở tất cả" opens every row.
    summary = page.locator(".qrow[data-q='2'] > summary")
    summary.focus()
    page.keyboard.press("Enter")
    assert page.locator(".qrow[data-q='2'][open] .qrow-body").is_visible()
    page.get_by_role("button", name="Mở tất cả").click()
    assert page.locator(".qrow[open]").count() == 11
    page.get_by_role("button", name="Đóng tất cả").click()
    assert page.locator(".qrow[open]").count() == 0
    assert not page.js_errors


def test_graded_review_shows_score_and_priorities(live_server, page):
    sid = analyzed_session(live_server.config)
    store = GradeStore(live_server.config)
    for q in range(1, 12):
        store.save_item_grade(sid, q, valid_grade(q, 2), "mcp", None)
    store.save_summary(sid, valid_summary([4]))
    page.goto(f"{live_server.url}/review.html?session={sid}")
    page.locator(".score-block").wait_for()
    assert page.locator(".score-range .big").inner_text() == "110–150"
    priorities = page.locator(".priorities li")
    assert priorities.all_inner_texts() == ["Giảm ngập ngừng", "Nói đủ giờ"]
    assert page.get_by_role("button", name="Chấm bằng Claude").count() == 0
    assert "Cần giáo viên xem lại" in page.locator(".qrow[data-q='4'] > summary").inner_text()
    assert not page.js_errors


def test_skip_link_moves_focus_to_main(live_server, page):
    page.goto(live_server.url + "/")
    page.keyboard.press("Tab")
    skip = page.get_by_role("link", name="Tới nội dung chính")
    assert skip.evaluate("e => e === document.activeElement")
    assert skip.is_visible()  # shown while focused
    page.keyboard.press("Enter")
    assert page.evaluate("document.activeElement.id") == "main"


def test_flagged_sounds_listen_and_mark_correct(live_server, page):
    from test_phone_feedback import inject_flags

    sid = analyzed_session(live_server.config)
    inject_flags(live_server.config, sid)
    page.goto(f"{live_server.url}/review.html?session={sid}")
    row = page.locator(".qrow[data-q='1']")
    row.wait_for()
    assert "1 âm nên nghe lại" in row.locator("> summary").inner_text()
    row.locator("> summary").click()

    box = row.locator(".phone-flags")
    assert box.get_by_role("heading", name="Âm có thể chưa chuẩn").is_visible()
    assert "think" in box.inner_text() and "/θ/" in box.inner_text() and "/t/" in box.inner_text()
    assert "Gợi ý:" in box.inner_text()
    # The word is marked in the transcript (wavy underline), not by colour alone: it is a button
    # whose name says why.
    word = row.get_by_role("button", name="think, có âm có thể chưa chuẩn /θ/. Nghe lại")
    assert word.is_visible()

    box.get_by_role("button", name="Nghe lại âm /θ/ trong từ think").click()
    page.locator("#answer-bar").wait_for()

    box.get_by_role("button", name="Âm này đúng").click()
    toast = page.locator(".toast:not(.leaving)")
    toast.wait_for()
    row.get_by_text("bạn đã đánh dấu là đúng").wait_for()
    assert word.count() == 0  # no longer marked in the transcript
    page.reload()
    row = page.locator(".qrow[data-q='1']")
    row.locator("> summary").click()
    row.get_by_text("bạn đã đánh dấu là đúng").wait_for()  # saved on the server

    row.get_by_role("button", name="Bỏ đánh dấu").click()
    row.get_by_role("button", name="Âm này đúng").wait_for()
    assert not page.js_errors
