"""Run whole exams in Chromium with a fake mic and check the recordings on disk.

Acceptance criteria covered (Phase 1): 11 questions complete, WAV is 16 kHz mono, durations
match the response window within 0.2 s, mic closed while prompts play, and in video mode the
sample answer / teacher review are never played.
"""

from __future__ import annotations

import json
import time
import wave
from pathlib import Path

import pytest

from conftest import GRACE_S, ffmpeg_ok
from helpers import SEG_S, make_test_video, short_pack, video_timing

pytestmark = pytest.mark.e2e

RESP_S = 1.5
TOL_S = 0.2


def _check_recordings(data_dir: Path, session_id: str, resp_s: float) -> None:
    audio = data_dir / "sessions" / session_id / "audio"
    for q in range(1, 12):
        with wave.open(str(audio / f"q{q}.wav"), "rb") as wf:
            assert (wf.getframerate(), wf.getnchannels(), wf.getsampwidth()) == (16000, 1, 2)
            duration = wf.getnframes() / wf.getframerate()
            assert abs(duration - resp_s) <= TOL_S, (q, duration)
            frames = wf.readframes(wf.getnframes())
        peak = max(
            abs(int.from_bytes(frames[i : i + 2], "little", signed=True))
            for i in range(0, len(frames), 2)
        )
        assert peak > 1000, f"q{q} is silent: the fake mic was not captured"
        with wave.open(str(audio / f"q{q}_tail.wav"), "rb") as wf:
            assert abs(wf.getnframes() / 16000 - GRACE_S) <= 0.05


def _check_mic_closed_outside_responses(log: list[dict]) -> None:
    closed_phases = {"reading", "prompt", "prep", "closed"}
    assert any(e["phase"] == "response" for e in log)
    for entry in log:
        if entry["phase"] in closed_phases:
            assert entry["trackEnabled"] is False and entry["micOn"] is False, entry
        if entry["phase"] in {"response", "grace"}:
            assert entry["trackEnabled"] is True, entry
    responses = [e["q"] for e in log if e["phase"] == "response"]
    assert responses == list(range(1, 12))


def test_pack_exam_end_to_end(live_server, page):
    short_pack(live_server.config.paths.resolved_exams_dir, resp_s=RESP_S)
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&noredirect=1&directions=0")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=180_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    session_id = page.evaluate("window.__sessionId")
    log = page.evaluate("window.__phaseLog")
    _check_mic_closed_outside_responses(log)
    _check_recordings(live_server.config.paths.data_dir, session_id, RESP_S)
    detail = page.evaluate(f"fetch('/api/sessions/{session_id}').then(r => r.json())")
    assert detail["completed_at"] is not None
    # A continuous tone in the fake mic means the speaker "talks" through the grace period.
    assert all("overrun" in item["flags"] for item in detail["items"])
    assert not page.js_errors


@pytest.mark.skipif(not ffmpeg_ok(), reason="needs ffmpeg to build the test video")
def test_video_exam_skips_sample_answer_and_review(live_server, page):
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "test.webm")
    timing = video_timing("test.webm", resp_s=RESP_S)
    (folder / "test.timing.json").write_text(json.dumps(timing), encoding="utf-8")
    exam_id = "video:videos/test.webm"

    page.goto(f"{live_server.url}/video-exam.html?exam={exam_id}&noredirect=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=180_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")

    frames = page.evaluate("window.__videoLog")
    assert len(frames) > 100, "video frames were not rendered"
    margin = 0.05
    for q in range(11):
        base = q * 3 * SEG_S
        skipped = (base + SEG_S + margin, base + 3 * SEG_S - margin)
        bad = [t for t in frames if skipped[0] <= t <= skipped[1]]
        assert not bad, f"q{q + 1}: skipped part played at {bad[:3]}"
    log = page.evaluate("window.__phaseLog")
    _check_mic_closed_outside_responses(log)
    assert all(e["videoPaused"] for e in log if e["phase"] == "video-check")

    session_id = page.evaluate("window.__sessionId")
    _check_recordings(live_server.config.paths.data_dir, session_id, RESP_S)

    # After submission the review page offers the sample answer and stops at its end.
    page.goto(f"{live_server.url}/review.html?session={session_id}")
    page.locator(".qrow[data-q='1'] > summary").click()
    page.locator("[data-q='1'] button", has_text="Xem trả lời mẫu").click()
    page.wait_for_function("document.getElementById('player').paused === false", timeout=10_000)
    page.wait_for_function("document.getElementById('player').paused === true", timeout=10_000)
    stopped_at = page.evaluate("document.getElementById('player').currentTime")
    assert SEG_S <= stopped_at <= 2 * SEG_S + 0.3
    assert not page.js_errors


@pytest.mark.skipif(not ffmpeg_ok(), reason="needs ffmpeg to build the test video")
def test_marker_builds_timing_file(live_server, page):
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "raw.webm")
    exam_id = "video:videos/raw.webm"
    page.goto(f"{live_server.url}/marker.html?exam={exam_id}")
    page.wait_for_function("window.__markerReady === true", timeout=20_000)
    page.wait_for_function("document.getElementById('video').readyState >= 1", timeout=20_000)
    keys = {
        1: "1",
        2: "2",
        3: "3",
        4: "4",
        5: "5",
        6: "6",
        7: "7",
        8: "8",
        9: "9",
        10: "0",
        11: "-",
    }

    def at(t: float) -> None:
        page.evaluate(
            "t => new Promise(r => { const v = document.getElementById('video');"
            " v.addEventListener('seeked', () => r(), {once: true}); v.currentTime = t; })",
            t,
        )

    page.click("h1")  # focus the document, not the video controls
    for q in range(1, 12):
        base = (q - 1) * 3 * SEG_S
        page.keyboard.press(keys[q])
        at(base + 0.0)
        page.keyboard.press("[")
        at(base + SEG_S)
        page.keyboard.press("]")
        page.keyboard.press("a")
        at(base + 2 * SEG_S)
        page.keyboard.press("Shift+A")
        page.keyboard.press("t")
        at(base + 3 * SEG_S - 0.1)
        page.keyboard.press("Shift+T")
    page.locator("#advanced summary").click()
    page.check("#custom")
    page.fill("#exam-title", "Đề có chữa bài")
    # No save button: the file is written on its own once it is valid.
    timing_file = folder / "raw.timing.json"
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if timing_file.exists() and '"Đề có chữa bài"' in timing_file.read_text("utf-8"):
            break
        time.sleep(0.2)
    page.locator("#save-status.ok").wait_for(timeout=10_000)
    saved = json.loads(timing_file.read_text("utf-8"))
    assert saved["title"] == "Đề có chữa bài"
    assert saved["items"][10]["play"] == [[30.0, 31.0]]
    assert saved["items"][0]["sample_answer"] == [[1.0, 2.0]]
    assert saved["items"][0]["teacher_review"] == [[2.0, 2.9]]
    assert not page.js_errors


def test_marker_shortcuts_survive_caps_lock_and_vietnamese_ime(live_server, page):
    """Start/end must follow Shift (not letter case), Telex "ư"/"ơ" act as "[" / "]",
    and shortcuts keep working while a checkbox has focus. No playable video needed:
    every mark here sits at time 0."""
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    (folder / "dummy.mp4").write_bytes(b"\0" * 64)
    page.goto(f"{live_server.url}/marker.html?exam=video:videos/dummy.mp4")
    page.wait_for_function("window.__markerReady === true", timeout=20_000)

    def key(key: str, code: str = "", shift: bool = False) -> None:
        page.evaluate(
            "([key, code, shiftKey]) => document.activeElement.dispatchEvent(new KeyboardEvent("
            "'keydown', {key, code, shiftKey, bubbles: true, cancelable: true}))",
            [key, code, shift],
        )

    pending = "document.getElementById('pending').textContent"
    messages = "document.getElementById('messages').textContent"

    page.locator("#advanced summary").click()
    page.focus("#custom")  # a static checkbox keeps focus; shortcuts must still work
    key("5", "Digit5")
    assert page.text_content("#current-q") == "câu 5"
    page.keyboard.press("Space")  # trusted key: Space on a focused checkbox still toggles it
    assert page.is_checked("#custom")

    key("A", "KeyA", shift=False)  # Caps Lock on: plain A gives "A" but means START
    assert "Trả lời mẫu bắt đầu" in page.evaluate(pending)
    key("t", "KeyT", shift=True)  # Caps Lock + Shift gives "t" but means END
    assert "Chưa có mốc bắt đầu" in page.evaluate(messages)

    key("ư")  # Unikey/EVKey Telex turns "[" into "ư" (no physical code)
    assert "Đoạn đề bắt đầu" in page.evaluate(pending)
    key("ơ")  # "]" -> "ơ"; same time as the start, so it is rejected, proving the mapping
    assert "Mốc kết thúc phải sau mốc bắt đầu" in page.evaluate(messages)

    key("â")  # any other Vietnamese letter: tell the user to switch the IME off
    assert "bộ gõ tiếng Việt" in page.evaluate(messages)
    assert not page.js_errors


def test_mic_check_page(live_server, browser):
    context = browser.new_context()
    page = context.new_page()
    page.goto(f"{live_server.url}/mic-check.html?next=/")
    page.click("#enable")
    page.wait_for_selector("#record:not([disabled])")
    assert "16000" in page.inner_text("#rate")
    page.click("#record")
    page.wait_for_function(
        "window.__micCheck.state === 'passed' || window.__micCheck.state === 'failed'",
        timeout=15_000,
    )
    assert page.evaluate("window.__micCheck.state") == "passed", page.inner_text("#result")
    assert page.evaluate("sessionStorage.getItem('micChecked')") == "1"
    context.close()


@pytest.mark.slow
def test_full_sample_exam_real_time(live_server, page):
    """The bundled mock-001 with official timings (about 11 minutes). Run with -m slow."""
    from helpers import copy_sample_pack

    copy_sample_pack(live_server.config.paths.resolved_exams_dir)
    page.goto(f"{live_server.url}/exam.html?exam=pack:mock-001&noredirect=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'",
        timeout=30 * 60_000,
        polling=1000,
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    session_id = page.evaluate("window.__sessionId")
    _check_mic_closed_outside_responses(page.evaluate("window.__phaseLog"))
    audio = live_server.config.paths.data_dir / "sessions" / session_id / "audio"
    expected = {1: 45, 2: 45, 3: 30, 4: 30, 5: 15, 6: 15, 7: 30, 8: 15, 9: 15, 10: 30, 11: 60}
    report = []
    for q, resp in expected.items():
        with wave.open(str(audio / f"q{q}.wav"), "rb") as wf:
            duration = wf.getnframes() / wf.getframerate()
        report.append(f"q{q}: {duration:.3f}s (expected {resp}s)")
        assert abs(duration - resp) <= TOL_S, (q, duration)
    print("\n".join(report))
