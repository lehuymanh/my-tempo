"""'Xem & sửa đề' (PLAN_UI_REDESIGN R4): fix a mark with buttons, undo, redo, and keep it after a
reload; no save button and no shortcut needed."""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from conftest import ffmpeg_ok
from helpers import make_test_video, video_timing

pytestmark = pytest.mark.e2e


def _wait_for_start(path: Path, expected: float, timeout: float = 15) -> None:
    deadline = time.monotonic() + timeout
    value = None
    while time.monotonic() < deadline:
        value = json.loads(path.read_text("utf-8"))["items"][0]["play"][0][0]
        if abs(value - expected) < 1e-6:
            return
        time.sleep(0.2)
    raise AssertionError(f"q1 start is {value}, expected {expected}")


@pytest.mark.skipif(not ffmpeg_ok(), reason="needs ffmpeg to build the test video")
def test_fix_a_mark_with_buttons_undo_and_reload(live_server, page):
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "raw.webm")
    timing_file = folder / "raw.timing.json"
    timing_file.write_text(json.dumps(video_timing("raw.webm")), encoding="utf-8")
    exam_id = "video:videos/raw.webm"
    page.goto(f"{live_server.url}/marker.html?exam={exam_id}&q=1")
    page.wait_for_function("window.__markerReady === true", timeout=20_000)
    page.wait_for_function("document.getElementById('video').readyState >= 1", timeout=20_000)
    assert page.locator("#save-status").inner_text() == "Đã lưu"
    assert page.get_by_role("link", name="Thi ngay").is_visible()
    # Both timelines are drawn: 11 questions x 3 kinds overall, the current question zoomed.
    assert page.locator("#tl-overview .tl-seg").count() == 33
    assert page.locator("#tl-detail .tl-handle").count() == 6

    later = page.get_by_role("button", name="Đoạn đề 1, bắt đầu muộn hơn 0,5 giây")
    later.click()
    _wait_for_start(timing_file, 0.5)
    page.get_by_text("Đã tự lưu").wait_for()
    assert "0:00.5 → 0:01.0" in page.inner_text("#editor")

    page.click("h1")  # keyboard focus on the page, not a button
    page.keyboard.press("Control+z")
    _wait_for_start(timing_file, 0.0)
    page.get_by_role("button", name="Làm lại").click()
    _wait_for_start(timing_file, 0.5)

    # A start after its end is refused in place; the file keeps the last valid value.
    later.click()
    page.locator("#messages").get_by_text("Mốc kết thúc phải sau mốc bắt đầu").wait_for()

    page.evaluate(
        "() => new Promise(r => { const v = document.getElementById('video');"
        " v.addEventListener('seeked', () => r(), {once: true}); v.currentTime = 0.3; })"
    )
    page.get_by_role("button", name="Đoạn đề 1, bắt đầu: đặt ở vị trí đang phát").click()
    _wait_for_start(timing_file, 0.3)

    page.reload()
    page.wait_for_function("window.__markerReady === true", timeout=20_000)
    assert "0:00.3 → 0:01.0" in page.inner_text("#editor")
    assert not page.js_errors


@pytest.mark.skipif(not ffmpeg_ok(), reason="needs ffmpeg to build the test video")
def test_listen_plays_only_the_prompt_and_help_is_hidden(live_server, page):
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "raw.webm")
    (folder / "raw.timing.json").write_text(json.dumps(video_timing("raw.webm")), encoding="utf-8")
    page.goto(f"{live_server.url}/marker.html?exam=video:videos/raw.webm&q=2")
    page.wait_for_function("window.__markerReady === true", timeout=20_000)
    page.wait_for_function("document.getElementById('video').readyState >= 2", timeout=20_000)
    assert page.locator("#keys").is_hidden()
    page.get_by_role("button", name="Phím tắt (?)").click()
    assert page.locator("#keys").is_visible()

    page.get_by_role("button", name="Nghe thử câu này").click()
    page.locator("#messages").get_by_text("Hết phần đề").wait_for(timeout=15_000)
    stopped = page.evaluate("document.getElementById('video').currentTime")
    # Question 2's prompt is [3, 4]; the sample answer after it is not played.
    assert 3.8 <= stopped <= 4.3, stopped
    assert not page.js_errors
