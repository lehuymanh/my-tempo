"""Exam screen laid out like the real test (PLAN_UI_REDESIGN R2, §4.5)."""

from __future__ import annotations

import json
import re

import pytest

from conftest import ffmpeg_ok
from helpers import make_test_video, short_pack, video_timing

pytestmark = pytest.mark.e2e

CLOCK = re.compile(r"^\d\d:\d\d:\d\d$")

# A stand-in for the Web Speech API: every sentence "ends" after 20 ms, so the directions and
# questions run fast and the screen never falls back to showing the question text.
# While `window.__ttsHold` is set, a sentence does not end until `window.__releaseTts()`, so a
# test can look around a screen that would otherwise last only a few milliseconds.
FAKE_TTS = """
(() => {
  const voice = { lang: 'en-US', localService: true, name: 'Fake', voiceURI: 'fake' };
  window.__spoken = [];
  window.__ttsHold = false;
  let held = [];
  window.__releaseTts = () => { window.__ttsHold = false; held.forEach((f) => f()); held = []; };
  class FakeUtterance { constructor(text) { this.text = text; } }
  window.SpeechSynthesisUtterance = FakeUtterance;
  Object.defineProperty(window, 'speechSynthesis', { value: {
    speaking: false, pending: false,
    getVoices: () => [voice],
    addEventListener() {}, cancel() {},
    speak(u) {
      window.__spoken.push(u.text);
      const end = () => u.onend && u.onend();
      setTimeout(() => { u.onstart && u.onstart(); window.__ttsHold ? held.push(end) : setTimeout(end, 20); }, 5);
    },
  }});
})();
"""


def _phase_seen(page, phase: str, q: int, timeout: int = 60_000) -> None:
    page.wait_for_function(
        f"window.__phaseLog.some(e => e.phase === '{phase}' && e.q === {q})", timeout=timeout
    )


def test_pack_exam_follows_the_real_test_screens(live_server, page):
    short_pack(live_server.config.paths.resolved_exams_dir, resp_s=1.0)
    page.add_init_script(FAKE_TTS)
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&noredirect=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert page.get_by_role("button", name="Bắt đầu thi").is_visible()
    assert page.get_by_text("Mic đã kiểm tra hôm nay").is_visible()
    # Hold the narrator on the first Directions screen: the pause menu does not stop the exam.
    page.evaluate("window.__ttsHold = true")
    page.click("#start")

    # Part 1 starts with its Directions screen, read aloud, with the exam's real times.
    page.get_by_role("heading", name="Questions 1-2: Read a Text Aloud").wait_for()
    assert page.inner_text("#qnum") == "TOEIC Speaking"
    assert page.locator("#clock").is_hidden()
    # Nothing in Vietnamese on the running exam screen: the mic pill is for screen readers only,
    # and Esc opens the pause menu instead of a button on the screen.
    assert page.locator("#mic").bounding_box()["width"] <= 1
    page.keyboard.press("Escape")
    page.get_by_role("dialog", name="Tạm dừng bài thi?").wait_for()
    page.get_by_role("button", name="Tiếp tục thi").click()
    assert page.locator("dialog").count() == 0
    assert "You will have 0.5 seconds to prepare" in page.inner_text(".directions")
    page.evaluate("window.__releaseTts()")

    _phase_seen(page, "prep", 1)
    assert page.inner_text("#qnum") == "Question 1 of 11"
    assert page.inner_text("#clock-label") == "PREPARATION TIME"
    assert CLOCK.match(page.inner_text("#timer"))
    _phase_seen(page, "response", 1)
    assert page.inner_text("#clock-label") == "RESPONSE TIME"

    # Questions 8-10 are heard, not shown; question 11 is shown.
    _phase_seen(page, "prep", 8)
    assert page.locator("#content .question").count() == 0
    assert page.locator("#content .doc-table, #content img.doc").count() == 1
    _phase_seen(page, "prep", 11)
    assert page.locator("#content .question").count() == 1

    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=120_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    log = page.evaluate("window.__phaseLog")
    assert [e["q"] for e in log if e["phase"] == "directions"] == [1, 3, 5, 8, 11]
    assert [e["q"] for e in log if e["phase"] == "context"] == [5]
    spoken = page.evaluate("window.__spoken")
    assert any(s.startswith("Question 11: Express an Opinion") for s in spoken)
    assert page.get_by_text("End of the Speaking Test").is_visible()
    assert not page.js_errors


def test_start_runs_the_mic_check_once_a_day(live_server, browser):
    short_pack(live_server.config.paths.resolved_exams_dir)
    context = browser.new_context()  # no "mic already checked" flag
    page = context.new_page()
    page.add_init_script(FAKE_TTS)
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&noredirect=1&directions=0")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert "kiểm tra mic 3 giây" in page.inner_text(".mic-line")
    page.click("#start")
    page.get_by_text("Đang kiểm tra mic").wait_for()
    page.wait_for_function("window.__examState === 'running'", timeout=20_000)
    assert page.evaluate("localStorage.getItem('micCheckedOn')")
    # Later the same day the start screen skips the check.
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&noredirect=1&directions=0")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert page.get_by_text("Mic đã kiểm tra hôm nay").is_visible()
    context.close()


@pytest.mark.skipif(not ffmpeg_ok(), reason="needs ffmpeg to build the test video")
def test_video_exam_lays_the_clock_over_the_video(live_server, page):
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "test.webm")
    timing = video_timing("test.webm", resp_s=1.0)
    (folder / "test.timing.json").write_text(json.dumps(timing), encoding="utf-8")

    page.goto(f"{live_server.url}/video-exam.html?exam=video:videos/test.webm&preview=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert page.locator("#video-wrap").is_hidden()
    page.click("#start")
    assert page.locator("#video-wrap").is_visible()
    _phase_seen(page, "prompt", 1)
    _phase_seen(page, "response-preview", 1)
    clock = page.locator("#clock")
    assert clock.is_visible()
    assert page.inner_text("#clock-label") == "RESPONSE TIME"
    assert CLOCK.match(page.inner_text("#timer"))
    # The clock sits inside the picture, over the bottom centre where ETS-style videos print it.
    box = clock.bounding_box()
    video = page.locator("#video").bounding_box()
    assert box and video
    centre = box["x"] + box["width"] / 2
    assert abs(centre - (video["x"] + video["width"] / 2)) < video["width"] * 0.03
    assert video["y"] + video["height"] * 0.75 < box["y"] < video["y"] + video["height"]
    _phase_seen(page, "prompt", 2)
    assert clock.is_hidden()
    assert not page.js_errors
