"""Practice runs (docs/PLAN_0_7_PRACTICE.md): picked questions only, and a run over two tests
started from the "Luyện câu" page."""

from __future__ import annotations

import json
import shutil
import urllib.request
from importlib import resources
from pathlib import Path

import pytest

from helpers import short_pack

pytestmark = pytest.mark.e2e

SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


def _get(url: str) -> dict:
    with urllib.request.urlopen(url) as r:
        return json.load(r)


def test_pack_practice_runs_only_the_picked_questions(live_server, page):
    short_pack(live_server.config.paths.resolved_exams_dir, resp_s=1.5)
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&q=11,9&noredirect=1&directions=0")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert "Luyện 2 câu (câu 9, 11)" in page.inner_text(".ets-intro")
    page.click("#start")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=120_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    log = page.evaluate("window.__phaseLog")
    assert [e["q"] for e in log if e["phase"] == "response"] == [9, 11]
    # Q9 without Q8 still gets the reading time Q8 would have given.
    assert [e["q"] for e in log if e["phase"] == "reading"] == [9]
    sid = page.evaluate("window.__sessionId")
    detail = _get(f"{live_server.url}/api/sessions/{sid}")
    assert detail["questions"] == [9, 11] and detail["practice"] and detail["completed_at"]
    assert not page.js_errors


def test_practice_run_over_two_tests(live_server, page):
    exams = live_server.config.paths.resolved_exams_dir
    short_pack(exams, resp_s=1.5)
    shutil.copytree(SAMPLE, exams / "writing-001")
    page.goto(f"{live_server.url}/practice.html?directions=0&speed=100")
    pack = page.locator("details.practice-exam[data-exam='pack:short']")
    writing = page.locator("details.practice-exam[data-exam='writing:writing-001']")
    pack.wait_for()
    assert pack.evaluate("d => d.open") and writing.evaluate("d => d.open")  # two tests: both open
    assert "null" not in page.inner_text("#queue")  # the empty list
    pack.get_by_label("Câu 3").check()
    writing.get_by_label("Câu 2").check()
    queue = page.locator("#queue")
    assert queue.locator(".practice-steps > li").count() == 2
    # Put Writing first, then start.
    page.get_by_role("button", name="Đưa Đề Writing số 1 (đề mẫu tự soạn) lên trước").click()
    assert "Writing" in queue.locator(".practice-steps > li").first.inner_text()
    page.get_by_role("button", name="Bắt đầu luyện").click()

    page.wait_for_url("**/writing-exam.html?**queue=1**")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")
    page.wait_for_url("**/exam.html?**queue=1**", timeout=60_000)
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert "Phần luyện 2/2" in page.inner_text(".ets-intro")
    page.click("#start")
    page.wait_for_url("**/practice.html?done=1", timeout=120_000)
    rows = page.locator("#grid .list > li")
    assert rows.count() == 2
    links = [a.get_attribute("href") for a in page.locator("#grid .list a").all()]
    assert links[0].startswith("/writing-review.html") and links[1].startswith("/review.html")
    sid = links[1].split("session=")[1]
    assert _get(f"{live_server.url}/api/sessions/{sid}")["questions"] == [3]
    assert not page.js_errors
