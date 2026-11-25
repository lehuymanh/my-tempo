"""Phase 2b in the browser: add a video from the home page, land on the marker, ask for marks."""

from __future__ import annotations

import pytest

import video_gen

pytestmark = pytest.mark.e2e


def test_upload_opens_marker_and_suggests_marks(live_server, page):
    page.goto(f"{live_server.url}/")
    page.wait_for_selector("#video-import h2")
    assert page.locator("#video-import").get_by_text("Thêm đề video").count() == 1

    page.set_input_files("#vi-file", str(video_gen.webm_clip()))
    # The clip is short and low-resolution, so warnings are shown before the redirect.
    page.wait_for_selector(".vi-warnings li", timeout=15000)
    page.wait_for_url("**/marker.html?exam=video*", timeout=15000)
    page.wait_for_function("window.__markerReady === true", timeout=10000)

    page.click("#suggest")
    notes = page.locator("#suggest-notes")
    # The clip's soundtrack is one long 440 Hz tone: no beeps, so no draft and a clear message.
    notes.get_by_text("Không tìm thấy tiếng bíp").wait_for(timeout=20000)
    assert page.locator(".qtab.done").count() == 0
    assert page.js_errors == []  # type: ignore[attr-defined]


def test_youtube_box_explains_when_unavailable(live_server, page):
    page.goto(f"{live_server.url}/")
    page.wait_for_selector("#video-import h2")
    caps = page.evaluate("fetch('/api/videos/capabilities').then((r) => r.json())")
    url_box = page.locator("#vi-url")
    if caps["youtube"]["available"]:
        assert url_box.is_enabled()
        page.locator(".vi-version").get_by_text("yt-dlp").wait_for()
    else:
        assert url_box.is_disabled()
        page.locator(".vi-ytnote").wait_for()
    assert "Điều khoản YouTube" in page.locator(".vi-tos").inner_text()
    assert page.js_errors == []  # type: ignore[attr-defined]


def test_marker_applies_a_draft_and_keeps_manual_text(live_server, page):
    """The draft fills play/prep marks; text typed by hand stays. Nothing is saved yet."""
    import json
    import shutil

    exams = live_server.config.paths.resolved_exams_dir
    folder = exams / "draft"
    folder.mkdir()
    shutil.copy(video_gen.webm_clip(), folder / "draft.webm")
    draft = {
        "items": [
            {
                "q": 1,
                "task": "read_aloud",
                "play": [[0.5, 5.0]],
                "prep_s": 45,
                "resp_s": 45,
                "prep_video_start": 3.0,
            },
            {
                "q": 2,
                "task": "read_aloud",
                "play": [[6.0, 9.0]],
                "prep_s": 45,
                "resp_s": 45,
                "sample_answer": [[9.5, 11.0]],
            },
        ],
        "beep_hz": 1000,
        "beeps_found": 4,
        "notes": {"1": ["đồng hồ chuẩn bị trong video: 2 s"], "2": []},
        "missing": list(range(3, 12)),
        "message": "Gợi ý được 2/11 câu. Câu 3, 4, 5, 6, 7, 8, 9, 10, 11 cần đánh dấu tay.",
    }
    page.route(
        "**/api/exam/suggest-marks**",
        lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps(draft)
        ),
    )
    page.goto(f"{live_server.url}/marker.html?exam=video:draft/draft.webm")
    page.wait_for_function("window.__markerReady === true", timeout=10000)
    page.locator("#editor details summary").click()
    page.fill("#editor textarea[placeholder=reference_text]", "My own reference text.")

    page.click("#suggest")
    page.locator("#suggest-notes").get_by_text("Đã điền mốc cho 2/11 câu").wait_for()
    assert page.locator(".qtab.done").count() == 2
    editor = page.locator("#editor")
    assert "0:00.5 → 0:05.0" in editor.inner_text()
    assert "Chuẩn bị bắt đầu ở 0:03.0" in editor.inner_text()
    assert (
        page.input_value("#editor textarea[placeholder=reference_text]") == "My own reference text."
    )
    timing = page.evaluate(
        "fetch('/api/exam/timing?id=' + encodeURIComponent('video:draft/draft.webm'))"
        ".then((r) => r.json())"
    )
    assert timing["data"] is None  # a draft is not saved until the user presses Lưu
    assert page.js_errors == []  # type: ignore[attr-defined]
