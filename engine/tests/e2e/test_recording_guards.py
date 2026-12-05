"""Recorder fixes of PLAN_PHASE_2 §7A and §13: beep guard, sample-driven clock, diagnostics."""

from __future__ import annotations

from itertools import pairwise

import pytest

from helpers import short_pack

pytestmark = pytest.mark.e2e

# Runs the real worklet in an OfflineAudioContext: 0.25 s of 1 kHz beep tail, then a
# 200 Hz "voice". The guard must open the window right after the tone.
WORKLET_PROBE = """
async (args) => {
  const rate = 16000;
  const ctx = new OfflineAudioContext(1, rate * 2, rate);
  await ctx.audioWorklet.addModule('/js/recorder-worklet.js');
  const buf = ctx.createBuffer(1, rate * 2, rate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    data[i] = t < args.toneS ? 0.3 * Math.sin(2 * Math.PI * 1000 * t)
                             : 0.3 * Math.sin(2 * Math.PI * 200 * t);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const start = {
    samples: rate, marks: [rate / 2],
    guard: args.guard
      ? {freq: 1000, noToneSamples: 0.15 * rate, maxSamples: 0.6 * rate} : undefined,
  };
  const node = new AudioWorkletNode(ctx, 'gate-recorder', {processorOptions: {start}});
  const events = [];
  let first = null;
  node.port.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'chunk') {
      if (first === null) first = Array.from(m.data.slice(0, 128));
      return;
    }
    if (m.type !== 'level') events.push(m);
  };
  src.connect(node).connect(ctx.destination);
  src.start();
  await ctx.startRendering();
  await new Promise((r) => setTimeout(r, 200));  // let queued port messages arrive
  return {events, first};
}
"""


def _types(events):
    return [e["type"] for e in events]


def test_worklet_beep_guard_waits_for_tone_to_end(live_server, page):
    page.goto(f"{live_server.url}/")
    res = page.evaluate(WORKLET_PROBE, {"toneS": 0.25, "guard": True})
    opened = next(e for e in res["events"] if e["type"] == "opened")
    assert opened["toneSeen"] is True
    assert abs(opened["waited"] / 16000 - 0.25) <= 0.02, opened
    types = _types(res["events"])
    assert types.count("progress") == 10  # every 100 ms of a 1 s window
    assert types.count("mark") == 1 and types[-1] == "done"
    # The guard works per 128-sample block (8 ms): at most the first part of the first block
    # holds tone, the rest is the 200 Hz voice. Count zero crossings in the second half.
    first = res["first"][64:]
    crossings = sum(1 for a, b in pairwise(first) if (a < 0) != (b < 0))
    assert crossings <= 3, crossings


def test_worklet_guard_opens_quickly_without_tone(live_server, page):
    page.goto(f"{live_server.url}/")
    res = page.evaluate(WORKLET_PROBE, {"toneS": 0.0, "guard": True})
    opened = next(e for e in res["events"] if e["type"] == "opened")
    assert opened["toneSeen"] is False
    assert opened["waited"] / 16000 <= 0.16


def test_exam_sends_diagnostics_and_warns_when_hidden(live_server, page):
    short_pack(live_server.config.paths.resolved_exams_dir, resp_s=1.5)
    page.goto(f"{live_server.url}/exam.html?exam=pack:short&noredirect=1&noredo=1&directions=0")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    page.click("#start")
    page.wait_for_function("window.__phaseLog.some(e => e.phase === 'response')", timeout=60_000)
    # Simulate hiding and showing the tab.
    page.evaluate(
        """() => {
          Object.defineProperty(document, 'hidden', {configurable: true, get: () => true});
          document.dispatchEvent(new Event('visibilitychange'));
          Object.defineProperty(document, 'hidden', {configurable: true, get: () => false});
          document.dispatchEvent(new Event('visibilitychange'));
        }"""
    )
    assert page.evaluate("document.getElementById('note').classList.contains('warn-note')")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=180_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    closed = [e for e in page.evaluate("window.__phaseLog") if e["phase"] == "closed"]
    assert len(closed) == 11
    for entry in closed:
        diag = entry["diag"]
        # The response clock and the file come from the same sample count.
        assert abs(diag["recorded_s"] - (1.5 + 0.5)) < 0.01, diag
        assert diag["shortfall_s"] is not None and diag["beep_guard_waited_s"] is not None
    assert not page.js_errors


def test_video_prep_topup_and_timer_mask(live_server, page):
    """PLAN_PHASE_2 §12: the video shows only 0.5 s of a 2 s prep countdown; the app adds 1.5 s."""
    import json

    from conftest import ffmpeg_ok
    from helpers import SEG_S, make_test_video, video_timing

    if not ffmpeg_ok():
        pytest.skip("needs ffmpeg or PyAV to build the test video")
    folder = live_server.config.paths.resolved_exams_dir / "videos"
    folder.mkdir()
    make_test_video(folder / "cut.webm")
    timing = video_timing("cut.webm", resp_s=1.0)
    q3 = timing["items"][2]
    base = q3["play"][0][0]
    q3["prep_s"] = 2.0
    q3["prep_video_start"] = base + SEG_S - 0.5
    timing["timer_mask"] = {"x": 0.7, "y": 0.0, "w": 0.3, "h": 0.2}
    (folder / "cut.timing.json").write_text(json.dumps(timing), encoding="utf-8")

    page.goto(f"{live_server.url}/video-exam.html?exam=video:videos/cut.webm&noredirect=1&noredo=1")
    page.wait_for_function("window.__examState === 'ready'", timeout=20_000)
    assert page.evaluate("!document.getElementById('timer-mask').hidden")
    page.click("#start")
    page.wait_for_function(
        "window.__examState === 'done' || window.__examState === 'error'", timeout=240_000
    )
    assert page.evaluate("window.__examState") == "done", page.evaluate("window.__examError")
    log = page.evaluate("window.__phaseLog")
    q3_log = [e for e in log if e["q"] == 3]
    prep = next(e for e in q3_log if e["phase"] == "prep")
    topup = next(e for e in q3_log if e["phase"] == "prep_topup")
    beep = next(e for e in q3_log if e["phase"] == "beep")
    assert prep["from_video"] is True
    assert abs(topup["topup_s"] - 1.5) < 0.05
    total = (beep["t"] - prep["t"]) / 1000
    assert abs(total - 2.0) <= 0.3, total
    assert not page.js_errors
