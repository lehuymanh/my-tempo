"""TOEIC Writing exam screen (docs/PLAN_WRITING.md W1): clocks, navigation rules, editor and
autosave."""

from __future__ import annotations

import json
import shutil
import urllib.request
from importlib import resources
from pathlib import Path

import pytest
from playwright.sync_api import expect

pytestmark = pytest.mark.e2e

SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


def _answers(url: str, sid: str) -> dict[int, dict]:
    with urllib.request.urlopen(f"{url}/api/writing/sessions/{sid}") as res:
        body = json.load(res)
    return {a["q"]: a for a in body["answers"]} | {0: body}


def test_writing_exam_follows_the_real_test(live_server, page):
    shutil.copytree(SAMPLE, live_server.config.paths.resolved_exams_dir / "writing-001")
    # speed=30: Q1-5 get 16 s, Q6-7 20 s each, Q8 60 s.
    page.goto(f"{live_server.url}/writing-exam.html?exam=writing:writing-001&speed=30&noredirect=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")

    title = "Questions 1-5: Write a Sentence Based on a Picture"
    page.get_by_role("heading", name=title).wait_for()
    page.get_by_role("button", name="Continue").click()
    assert page.inner_text("#qnum") == "Question 1 of 8"
    assert page.get_by_role("button", name="Back").is_disabled()
    assert page.get_attribute("#answer-1", "spellcheck") == "false"

    # Typing works; shortcuts do not (Ctrl+A would select, Ctrl+X would cut).
    page.click("#answer-1")
    page.keyboard.type("A woman reads on a bench.")
    page.keyboard.press("Control+a")
    page.keyboard.press("Control+x")
    assert page.input_value("#answer-1") == "A woman reads on a bench."
    assert page.inner_text(".w-count") == "Word Count: 6"
    # The toolbar's Undo / Redo do the job instead.
    page.get_by_role("button", name="Undo").click()
    assert page.input_value("#answer-1") != "A woman reads on a bench."
    page.get_by_role("button", name="Redo").click()
    assert page.input_value("#answer-1") == "A woman reads on a bench."

    # Back and Next move freely inside Questions 1-5 and keep what was typed.
    page.get_by_role("button", name="Next").click()
    assert page.inner_text("#qnum") == "Question 2 of 8"
    page.get_by_role("button", name="Back").click()
    assert page.input_value("#answer-1") == "A woman reads on a bench."
    assert page.locator("#timer").is_visible()
    page.get_by_role("button", name="Hide Time").click()
    assert page.locator("#timer").is_hidden()
    page.get_by_role("button", name="Show Time").click()
    assert page.locator("#timer").is_visible()

    # Leaving Questions 1-5 asks first; Return stays.
    for _ in range(4):
        page.get_by_role("button", name="Next").click()
    page.get_by_role("button", name="Complete and Go to Next").click()
    page.get_by_role("dialog", name="Leave this question?").wait_for()
    page.get_by_role("button", name="Return").click()
    assert page.inner_text("#qnum") == "Question 5 of 8"

    # The 8 minutes (16 s here) run out on their own: on to the e-mail part.
    title = "Questions 6-7: Respond to a Written Request"
    page.get_by_role("heading", name=title).wait_for(timeout=25_000)
    sid = page.evaluate("window.__sessionId")
    assert _answers(live_server.url, sid)[1]["answer"] == "A woman reads on a bench."
    page.get_by_role("button", name="Continue").click()
    expect(page.locator("#qnum")).to_have_text("Question 6 of 8")
    email = page.inner_text(".w-email")
    # From/To are left out of the e-mail
    assert "Your booking for the sales conference" in email and "Linda Park" not in email
    assert page.get_by_role("button", name="Back").count() == 0
    page.fill("#answer-6", "Dear Ms. Park, thank you.")
    page.get_by_role("button", name="Complete and Go to Next").click()
    page.get_by_role("button", name="Continue").click()  # the warning
    expect(page.locator("#qnum")).to_have_text("Question 7 of 8")
    page.get_by_role("button", name="Complete and Go to Next").click()
    page.get_by_role("button", name="Continue").click()

    page.get_by_role("heading", name="Question 8: Write an Opinion Essay").wait_for()
    page.get_by_role("button", name="Continue").click()
    page.fill("#answer-8", "I prefer a small company.")
    page.get_by_role("button", name="Complete and End Writing Test").click()
    page.get_by_role("button", name="Continue").click()
    page.wait_for_function("window.__examState === 'done'", timeout=15_000)
    assert "End of the Writing Test" in page.inner_text("#content")

    saved = _answers(live_server.url, sid)
    assert saved[0]["completed_at"] is not None
    assert saved[6]["answer"] == "Dear Ms. Park, thank you."
    assert saved[8]["answer"] == "I prefer a small company."
    assert saved[1]["active_s"] > 0

    # The review page: answers, measured facts and the invitation to grade.
    page.goto(f"{live_server.url}/writing-review.html?session={sid}")
    page.get_by_role("heading", name="Xem lại: Đề Writing số 1 (đề mẫu tự soạn)").wait_for()
    assert "Đã viết 3/8 câu" in page.inner_text("#summary")
    assert page.get_by_role("button", name="Chép lời nhắn").is_visible()
    page.locator('.qrow[data-q="1"] summary').click()
    row = page.locator('.qrow[data-q="1"]')
    assert "A woman reads on a bench." in row.inner_text()
    assert "Không thấy “read”" not in row.inner_text() and "Có “bench”" in row.inner_text()
    assert "Thiếu từ cho sẵn" not in row.inner_text()
