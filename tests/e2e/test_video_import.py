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


def test_fully_marked_upload_offers_the_exam(live_server, page):
    """When the server saved all 11 marks during the upload, the card shows the 11-cell board,
    offers the exam right away and lists the countdowns the app will complete (no trip to the
    marker page). PLAN_UI_REDESIGN R3: add a video -> 11 cells -> "Thi ngay"."""
    import json

    from helpers import standard_timing

    # The exam the mocked upload "created": the board is read from the real API.
    folder = live_server.config.paths.resolved_exams_dir / "de"
    folder.mkdir(parents=True)
    (folder / "de.mp4").write_bytes(b"fake")
    (folder / "de.timing.json").write_text(json.dumps(standard_timing("de.mp4")), "utf-8")

    body = {
        "exam_id": "video:de/de.mp4",
        "title": "Đề có bíp",
        "warnings": [],
        "auto_marks": {
            "status": "saved",
            "found": 11,
            "missing": [],
            "message": "Đã tự đánh dấu đủ 11/11 câu và lưu file mốc. Có thể thi ngay.",
            "adjustments": [
                {
                    "q": 11,
                    "text": "Câu 11: video cho chuẩn bị 30 s, app tự đếm thêm 15 s cho đủ 45 s.",
                }
            ],
            "notes": {},
            "errors": [],
            "warnings": [],
        },
    }
    page.route(
        "**/api/videos/upload**",
        lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps(body)
        ),
    )
    page.goto(f"{live_server.url}/")
    page.wait_for_selector("#video-import h2")
    page.set_input_files("#vi-file", str(video_gen.webm_clip()))
    ready = page.locator(".vi-ready")
    ready.get_by_text("app tự đếm thêm 15 s").wait_for(timeout=15000)
    start = ready.get_by_role("link", name="Thi ngay")
    assert start.get_attribute("href") == "/video-exam.html?exam=video%3Ade%2Fde.mp4"
    cells = ready.locator(".board-cells .cell")
    cells.first.wait_for()
    assert cells.count() == 11
    # Text drafts are missing (no split ran), so content questions are flagged with a reason.
    assert "chưa có chữ câu hỏi" in ready.locator(".board-notes").inner_text()
    assert cells.nth(4).get_attribute("href") == "/marker.html?exam=video%3Ade%2Fde.mp4&q=5"
    page.locator(".stepper li.current").get_by_text("Sẵn sàng").wait_for()
    assert page.locator(".stepper li.done").count() == 4
    page.wait_for_timeout(500)
    assert "marker.html" not in page.url
    assert page.js_errors == []  # type: ignore[attr-defined]


def test_marker_applies_a_partial_draft_on_arrival(live_server, page):
    import json
    import shutil

    folder = live_server.config.paths.resolved_exams_dir / "partial"
    folder.mkdir()
    shutil.copy(video_gen.webm_clip(), folder / "partial.webm")
    draft = {
        "items": [
            {"q": 1, "task": "read_aloud", "play": [[0.5, 5.0]], "prep_s": 45, "resp_s": 45},
        ],
        "beep_hz": 1000,
        "beeps_found": 4,
        "notes": {"1": []},
        "missing": list(range(2, 12)),
        "message": "Gợi ý được 1/11 câu.",
    }
    page.route(
        "**/api/exam/suggest-marks**",
        lambda route: route.fulfill(
            status=200, content_type="application/json", body=json.dumps(draft)
        ),
    )
    page.goto(f"{live_server.url}/marker.html?exam=video:partial/partial.webm&suggest=1")
    page.wait_for_function("window.__markerReady === true", timeout=10000)
    page.locator("#suggest-notes").get_by_text("Đã điền mốc cho 1/11 câu").wait_for()
    assert page.locator(".qtab.done").count() == 1
    assert page.js_errors == []  # type: ignore[attr-defined]
