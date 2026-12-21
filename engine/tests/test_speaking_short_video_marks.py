"""Red tests (Step 1) — Contract 2 (Backend): Short-sample Speaking video auto-marks & trimming.

Covers:
  - _gap_score(): accepts shorter sample-answer gaps (e.g. 20s/45s on Q1-2, 35s/60s on Q11)
    down to max(5.0, 0.3 * resp_s) instead of penalizing with BAD_GAP.
  - suggest_marks(): when resp.end is None and speaker finishes early, bounds the answer window
    using next question's beep + trailing silence, marks sample_answer, keeps play disjoint from
    sample_answer, and never drifts subsequent questions.
  - auto_apply.trim_prompt_starts(): keeps Q2-11 play start past the previous sample_answer end
    and valid under validate_timing_data.
"""

from __future__ import annotations

import numpy as np

from audio_synth import SR, silence, tone, voice_like
from toeic_grader.exams.auto_marks import BAD_GAP, ToneEvent, _gap_score, _Label, suggest_marks
from toeic_grader.exams.common import ValidationReport
from toeic_grader.exams.timing import validate_timing_data
from toeic_grader.exams.timings import STANDARD

BEEP_HZ = 1000.0
BEEP_S = 0.4


def _build_short_sample_audio() -> tuple[np.ndarray, dict[int, float]]:
    """Build a synthetic exam soundtrack where sample answers end much earlier than ETS resp_s."""
    # Example realistic short sample answers (e.g. Q1=20s/45s, Q2=22s/45s, Q11=35s/60s).
    actual_resp_s = {
        1: 20.0,
        2: 22.0,
        3: 18.0,
        4: 18.0,
        5: 10.0,
        6: 10.0,
        7: 18.0,
        8: 10.0,
        9: 10.0,
        10: 18.0,
        11: 35.0,
    }
    parts: list[np.ndarray] = []
    resp_onsets: dict[int, float] = {}
    t = 0.0

    def add(x: np.ndarray) -> None:
        nonlocal t
        parts.append(x)
        t += len(x) / SR

    add(silence(1.5))
    for q in STANDARD:
        add(voice_like(5.0, seed=q))
        add(silence(1.0))
        resp_onsets[q] = t
        add(tone(BEEP_HZ, BEEP_S))
        add(voice_like(actual_resp_s[q], seed=100 + q))
        add(silence(1.5))
    return np.concatenate(parts).astype(np.float32), resp_onsets


def test_gap_score_accepts_short_sample_answers_down_to_floor():
    # Q1 (resp_s=45): 20s gap (>= max(5, 13.5)=13.5) should NOT get BAD_GAP.
    q1_resp = ToneEvent(10.0, 10.4, BEEP_HZ, 0.95)
    q2_next = ToneEvent(30.4, 30.8, BEEP_HZ, 0.95)  # gap = 20.0s
    score_q1 = _gap_score(_Label("resp", 1), q1_resp, _Label("resp", 2), q2_next)
    assert score_q1 > BAD_GAP, f"Q1 short sample (20s/45s) bị phạt BAD_GAP: {score_q1}"

    # Q11 / resp_s=60: 35s gap (>= max(5, 18.0)=18.0) should NOT get BAD_GAP.
    p = ToneEvent(100.0, 100.4, BEEP_HZ, 0.95)
    n = ToneEvent(135.4, 135.8, BEEP_HZ, 0.95)  # gap = 35.0s
    score_q11 = _gap_score(_Label("resp", 11), p, _Label("resp", 11), n)
    assert score_q11 > BAD_GAP, f"Short sample (35s/60s) bị phạt BAD_GAP: {score_q11}"

    # Unreasonably tiny gap (4s on Q1) MUST still get BAD_GAP.
    too_close = ToneEvent(14.4, 14.8, BEEP_HZ, 0.95)  # gap = 4.0s
    assert _gap_score(_Label("resp", 1), q1_resp, _Label("resp", 2), too_close) == BAD_GAP


def test_suggest_marks_handles_early_sample_answers_without_drift_or_overlap(tmp_path):
    audio, resp_onsets = _build_short_sample_audio()
    result = suggest_marks(audio)
    assert result.missing == [], f"Lệch mốc làm thiếu câu: {result.as_dict()}"
    items = {i["q"]: i for i in result.items}
    assert sorted(items) == list(STANDARD.keys())

    # Each question's play_end must align with its own response beep (no cascading drift).
    for q, onset in resp_onsets.items():
        play_end = items[q]["play"][-1][1]
        assert abs(play_end - onset) < 0.5, f"Câu {q} lệch play_end={play_end} so với beep={onset}"

    # No play segment may overlap any previous question's sample_answer.
    prev_sample_end = 0.0
    for q in sorted(items):
        item = items[q]
        play_start = item["play"][0][0]
        assert play_start >= prev_sample_end - 0.05, (
            f"Câu {q} play_start={play_start} đè lên sample_answer trước đó ({prev_sample_end})"
        )
        if item.get("sample_answer"):
            prev_sample_end = item["sample_answer"][-1][1]
            # Current question's sample_answer must end before the next question's beep.
            if q + 1 in resp_onsets:
                assert prev_sample_end <= resp_onsets[q + 1], (
                    f"Câu {q} sample_answer vượt sang tiếng bíp câu {q + 1}"
                )

    (tmp_path / "short.mp4").write_bytes(b"x")
    report = ValidationReport()
    validate_timing_data(
        {"video": "short.mp4", "items": result.items}, tmp_path, report, probe=False
    )
    assert report.ok, report.errors
