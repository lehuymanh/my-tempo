from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, silence, tone, voice_like
from toeic_grader.exams.auto_marks import detect_tones, dominant_beeps, suggest_marks
from toeic_grader.exams.timings import INFO_READING_S, STANDARD

BEEP_HZ = 1000.0
BEEP_S = 0.4


def _build(prep_beeps: bool, sample_answers: bool, jingle: bool = True) -> tuple[np.ndarray, dict]:
    """A synthetic sample-exam soundtrack with beeps at known times.

    Returns the audio and, per question, the true times: response beep onset, preparation /
    reading beep end (if any), and whether the answer window holds speech.
    """
    parts: list[np.ndarray] = []
    truth: dict[int, dict[str, float]] = {}
    t = 0.0

    def add(x: np.ndarray) -> None:
        nonlocal t
        parts.append(x)
        t += len(x) / SR

    if jingle:  # intro music: a different, repeated tone the detector must ignore
        for _ in range(3):
            add(tone(700.0, 0.5, 0.2))
            add(silence(0.3))
    add(silence(2.0))
    for q, spec in STANDARD.items():
        info: dict[str, float] = {}
        add(voice_like(6.0, seed=q))  # directions + prompt
        if q == 8 and prep_beeps:
            add(tone(BEEP_HZ, BEEP_S))
            info["read_end"] = t
            add(silence(INFO_READING_S))
            add(voice_like(5.0, seed=80))  # the question
        if spec.prep_s >= 30 and prep_beeps:
            add(tone(BEEP_HZ, BEEP_S))
            info["prep_end"] = t
            add(silence(spec.prep_s))
        else:
            add(silence(1.0))
        info["resp_onset"] = t
        add(tone(BEEP_HZ, BEEP_S))
        if sample_answers:
            add(voice_like(spec.resp_s - 0.5, seed=100 + q))
            add(silence(0.5))
        else:
            add(silence(spec.resp_s))
        truth[q] = info
        add(silence(1.5))
    return np.concatenate(parts).astype(np.float32), truth


def test_detect_tones_finds_beeps_and_ignores_speech():
    x = np.concatenate(
        [voice_like(3.0), tone(BEEP_HZ, BEEP_S), voice_like(3.0), tone(BEEP_HZ, BEEP_S)]
    )
    events = detect_tones(x)
    assert len(events) == 2
    assert all(abs(e.freq_hz - BEEP_HZ) < 40 for e in events)
    assert abs(events[0].start - 3.0) < 0.05
    assert abs(events[0].duration - BEEP_S) < 0.06


def test_dominant_frequency_beats_a_jingle():
    x = np.concatenate([tone(700.0, 0.5)] * 2 + [silence(0.5), tone(BEEP_HZ, 0.3)] * 5)
    hz, beeps = dominant_beeps(detect_tones(x))
    assert hz is not None and abs(hz - BEEP_HZ) < 40
    assert len(beeps) == 5


@pytest.mark.parametrize(
    ("prep_beeps", "sample_answers"), [(False, False), (True, False), (True, True)]
)
def test_suggest_marks_recovers_the_schedule(prep_beeps: bool, sample_answers: bool):
    audio, truth = _build(prep_beeps, sample_answers)
    result = suggest_marks(audio)
    assert result.missing == [], result.as_dict()
    assert abs(result.beep_hz - BEEP_HZ) < 40
    items = {i["q"]: i for i in result.items}
    for q, info in truth.items():
        item = items[q]
        assert item["task"] == STANDARD[q].task
        play_end = item["play"][-1][1]
        assert abs(play_end - info["resp_onset"]) < 0.3, (q, play_end, info)
        if "prep_end" in info:
            assert abs(item["prep_video_start"] - info["prep_end"]) < 0.3, (q, item)
        else:
            assert "prep_video_start" not in item
        if "read_end" in info:
            assert abs(item["reading_video_start"] - info["read_end"]) < 0.3, item
        assert ("sample_answer" in item) == sample_answers, (q, item)
    # Prompts never overlap the previous question's answer window.
    ends = [items[q]["play"][0][0] for q in sorted(items)]
    assert ends == sorted(ends)


def test_suggestion_is_a_valid_timing_draft(tmp_path):
    """The draft, completed with a video name, passes the timing validator (no probe)."""
    from toeic_grader.exams.common import ValidationReport
    from toeic_grader.exams.timing import validate_timing_data

    audio, _ = _build(prep_beeps=True, sample_answers=True)
    result = suggest_marks(audio)
    (tmp_path / "v.mp4").write_bytes(b"x")
    report = ValidationReport()
    validate_timing_data({"video": "v.mp4", "items": result.items}, tmp_path, report, probe=False)
    assert report.ok, report.errors


def test_missing_beep_is_reported_not_invented():
    audio, truth = _build(prep_beeps=False, sample_answers=False, jingle=False)
    # Silence out Q7's response beep (its 30 s window differs from Q6 and Q8, so the gap is
    # identifiable; Q5/Q6 would be ambiguous and only flagged).
    onset = truth[7]["resp_onset"]
    a, b = int(onset * SR), int((onset + BEEP_S + 0.02) * SR)
    audio = audio.copy()
    audio[a:b] = 0.0
    result = suggest_marks(audio)
    assert result.missing == [7]
    assert {i["q"] for i in result.items} == set(range(1, 12)) - {7}
    assert "7" in result.message
    assert any("câu 7" in n for n in result.notes[6] + result.notes[8])


def test_no_beeps_gives_a_clear_message():
    result = suggest_marks(np.concatenate([voice_like(5.0), silence(3.0), voice_like(5.0)]))
    assert result.items == [] and len(result.missing) == 11
    assert "tiếng bíp" in result.message
