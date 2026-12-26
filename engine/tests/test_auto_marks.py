from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, silence, tone, voice_like
from toeic_grader.exams.auto_marks import detect_tones, dominant_beeps, suggest_marks
from toeic_grader.exams.timings import INFO_READING_S, STANDARD

BEEP_HZ = 1000.0
BEEP_S = 0.4


def sample_voice(dur: float, seed: int) -> np.ndarray:
    """One teacher voice: phrases of about 2 s, a short pause after each (a sample answer)."""
    parts: list[np.ndarray] = []
    left, k = dur, 0
    while left > 0.05:
        phrase = min(2.0, left)
        parts.append(voice_like(phrase, seed=seed + k))
        left -= phrase
        pause = min(0.4, left)
        if pause > 0:
            parts.append(silence(pause, seed=seed + k))
            left -= pause
        k += 1
    return np.concatenate(parts)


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
            add(sample_voice(spec.resp_s - 0.5, seed=100 + q))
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


# --- Two-tone videos: one tone starts each countdown, another (one FFT bin higher) ends it ---

START_HZ = 1000.0
END_HZ = 1031.25  # one 31.25 Hz FFT bin above START_HZ, like the 438/469 Hz pair seen in the wild


def _build_two_tone(sample_answers: bool, short_q1: bool = False) -> tuple[np.ndarray, dict]:
    """Every countdown (reading, preparation incl. the 3 s ones, answer) is framed by two tones."""
    parts: list[np.ndarray] = []
    truth: dict[int, dict[str, float]] = {}
    t = 0.0

    def add(x: np.ndarray) -> None:
        nonlocal t
        parts.append(x)
        t += len(x) / SR

    def countdown(length: float, talk: bool, seed: int) -> tuple[float, float]:
        add(tone(START_HZ, 0.16))
        begin = t
        add(sample_voice(length - 0.5, seed) if talk else silence(length - 0.5))
        add(silence(0.5))
        end = t
        add(tone(END_HZ, 0.12))
        return begin, end

    add(silence(2.0))
    for q, spec in STANDARD.items():
        info: dict[str, float] = {}
        add(voice_like(6.0, seed=q))
        if q == 8:
            info["read_end"], _ = countdown(INFO_READING_S, False, 0)
            add(voice_like(5.0, seed=80))
        info["prep_end"], prep_tone = countdown(spec.prep_s, False, 0)
        info["prompt_end"] = prep_tone + 0.12  # the prompt stops after the "time is up" tone
        add(silence(3.0))
        info["resp_onset"] = t
        resp_s = 30.0 if (short_q1 and q == 1) else spec.resp_s
        info["answer_start"], info["answer_end"] = countdown(resp_s, sample_answers, 100 + q)
        truth[q] = info
        add(silence(1.5))
    return np.concatenate(parts).astype(np.float32), truth


@pytest.mark.parametrize(
    ("sample_answers", "short_q1"), [(True, False), (False, False), (True, True)]
)
def test_two_tone_video_is_split_into_countdowns(sample_answers: bool, short_q1: bool):
    audio, truth = _build_two_tone(sample_answers, short_q1)
    result = suggest_marks(audio)
    assert result.missing == [], result.as_dict()
    assert result.end_beep_hz is not None and result.end_beep_hz > result.beep_hz
    items = {i["q"]: i for i in result.items}
    for q, info in truth.items():
        item = items[q]
        assert abs(item["play"][-1][1] - info["prompt_end"]) < 0.3, (q, item, info)
        assert item["play"][-1][1] < info["resp_onset"]
        assert abs(item["prep_video_start"] - info["prep_end"]) < 0.3, (q, item, info)
        if "read_end" in info:
            assert abs(item["reading_video_start"] - info["read_end"]) < 0.3, item
        if sample_answers:
            ((a, b),) = item["sample_answer"]
            assert abs(a - info["answer_start"]) < 0.3 and abs(b - info["answer_end"]) < 0.3
        else:
            assert "sample_answer" not in item
    if short_q1:
        assert any("30 s" in n for n in result.notes[1])
    starts = [items[q]["play"][0][0] for q in sorted(items)]
    assert starts == sorted(starts)


def test_two_tone_draft_is_a_valid_timing_file(tmp_path):
    from toeic_grader.exams.common import ValidationReport
    from toeic_grader.exams.timing import validate_timing_data

    audio, _ = _build_two_tone(sample_answers=True)
    result = suggest_marks(audio)
    (tmp_path / "v.mp4").write_bytes(b"x")
    report = ValidationReport()
    validate_timing_data({"video": "v.mp4", "items": result.items}, tmp_path, report, probe=False)
    assert report.ok, report.errors


# Beeps measured in a real two-tone sample-exam video (start s, frequency Hz, tonality), including
# two weaker 406 Hz tones that are not exam beeps. Only times and frequencies, no video content.
REAL_TWO_TONE = [
    (12.1, 438, 0.95),
    (57.1, 469, 0.96),
    (60.4, 438, 0.95),
    (90.9, 469, 0.96),
    (94.8, 438, 0.96),
    (139.8, 469, 0.96),
    (142.6, 438, 0.96),
    (176.8, 469, 0.97),
    (194.1, 438, 0.96),
    (239.1, 469, 0.96),
    (241.9, 438, 0.96),
    (271.9, 469, 0.95),
    (275.7, 438, 0.94),
    (320.7, 469, 0.96),
    (323.5, 438, 0.96),
    (353.5, 469, 0.98),
    (382.5, 438, 0.96),
    (385.6, 469, 0.95),
    (388.7, 438, 0.97),
    (395.9, 406, 0.76),
    (403.8, 469, 0.97),
    (411.1, 438, 0.96),
    (414.1, 469, 0.98),
    (416.9, 438, 0.96),
    (431.9, 469, 0.95),
    (440.9, 438, 0.96),
    (443.9, 469, 0.96),
    (446.7, 438, 0.96),
    (476.7, 469, 0.98),
    (501.9, 438, 0.96),
    (546.9, 469, 0.96),
    (553.3, 438, 0.96),
    (556.4, 469, 0.95),
    (559.1, 438, 0.96),
    (574.1, 469, 0.97),
    (586.4, 438, 0.95),
    (589.4, 469, 0.96),
    (592.1, 438, 0.96),
    (607.1, 469, 0.97),
    (623.2, 438, 0.96),
    (626.2, 469, 0.95),
    (629.0, 438, 0.96),
    (659.0, 469, 0.97),
    (689.7, 438, 0.96),
    (719.7, 469, 0.98),
    (722.7, 438, 0.96),
    (770.8, 406, 0.76),
    (780.7, 469, 0.94),
]


def test_real_two_tone_beeps_fit_the_schedule():
    from toeic_grader.exams.auto_marks import (
        ToneEvent,
        fit_periods,
        make_periods,
        split_start_end,
    )

    beeps = [
        ToneEvent(t, t + (0.16 if hz == 438 else 0.12), float(hz), ton)
        for t, hz, ton in REAL_TWO_TONE
    ]
    split = split_start_end(beeps)
    assert split is not None
    starts, ends = split
    assert {e.freq_hz for e in starts} == {438.0} and {e.freq_hz for e in ends} == {469.0}
    fitted = {
        (lab.kind, lab.q): p.start.start
        for lab, p in fit_periods(make_periods(starts, ends)).items()
    }
    expected_resp = {
        1: 60.4,
        2: 142.6,
        3: 241.9,
        4: 323.5,
        5: 388.7,
        6: 416.9,
        7: 446.7,
        8: 559.1,
        9: 592.1,
        10: 629.0,
        11: 722.7,
    }
    assert {q: fitted[("resp", q)] for q in expected_resp} == expected_resp
    assert fitted[("read", 8)] == 501.9
    assert fitted[("prep", 1)] == 12.1 and fitted[("prep", 11)] == 689.7


def test_single_tone_flickering_between_bins_is_not_split():
    from toeic_grader.exams.auto_marks import ToneEvent, split_start_end

    rng = np.random.default_rng(3)
    beeps = [
        ToneEvent(10.0 * k, 10.0 * k + 0.3, float(rng.choice([437.5, 468.75])), 0.95)
        for k in range(30)
    ]
    assert split_start_end(beeps) is None


# --- Preparation beep followed by the answer beep after a gap a little longer than the standard ---

PREP_QUESTIONS = [q for q, spec in STANDARD.items() if spec.prep_s >= 30]


def _build_prep_gap(gaps: dict[int, float], end_beep: bool) -> tuple[np.ndarray, dict]:
    """One tone everywhere. A beep starts each long preparation; with `end_beep` a second beep
    marks its end (about 3 s before the answer beep). `gaps[q]` is the quiet time from the end of
    the preparation-start beep to the start of the answer beep."""
    parts: list[np.ndarray] = []
    truth: dict[int, dict[str, float]] = {}
    t = 0.0

    def add(x: np.ndarray) -> None:
        nonlocal t
        parts.append(x)
        t += len(x) / SR

    add(silence(2.0))
    for q, spec in STANDARD.items():
        info: dict[str, float] = {}
        add(voice_like(6.0, seed=q))
        if q == 8:
            add(tone(BEEP_HZ, BEEP_S))
            add(silence(INFO_READING_S))
            add(voice_like(5.0, seed=80))
        if q in gaps:
            add(tone(BEEP_HZ, BEEP_S))
            info["prep_end"] = t
            if end_beep:
                add(silence(gaps[q] - 3.0))
                add(tone(BEEP_HZ, BEEP_S))
                add(silence(3.0 - BEEP_S))
            else:
                add(silence(gaps[q]))
        else:
            add(silence(1.0))
        info["resp_onset"] = t
        add(tone(BEEP_HZ, BEEP_S))
        add(silence(spec.resp_s))
        truth[q] = info
        add(silence(1.5))
    return np.concatenate(parts).astype(np.float32), truth


def _check_prep_marks(audio: np.ndarray, truth: dict) -> None:
    from toeic_grader.exams.timing import countdown_plan

    result = suggest_marks(audio)
    assert result.missing == [], result.as_dict()
    items = {i["q"]: i for i in result.items}
    for q in PREP_QUESTIONS:
        item = items[q]
        assert abs(item["play"][-1][1] - truth[q]["resp_onset"]) < 0.3, (q, item, truth[q])
        # The mark is the true start of the preparation, not the end-of-preparation beep.
        assert abs(item["prep_video_start"] - truth[q]["prep_end"]) < 0.3, (q, item, truth[q])
        plan = countdown_plan(item["play"][-1:], item["prep_video_start"], item["prep_s"])
        assert plan is not None
        assert plan.shown_s == item["prep_s"] and plan.topup_s == 0.0, (q, plan)
        assert plan.shown_s + plan.topup_s == STANDARD[q].prep_s


@pytest.mark.parametrize("end_beep", [False, True])
@pytest.mark.parametrize("gap", [47.9, 48.0, 48.01, 48.2, 49.0])
def test_preparation_gap_a_little_over_standard_keeps_the_start_beep(gap: float, end_beep: bool):
    audio, truth = _build_prep_gap(dict.fromkeys(PREP_QUESTIONS, gap), end_beep)
    _check_prep_marks(audio, truth)


def test_preparation_gaps_may_differ_between_questions():
    gaps = {1: 48.0, 2: 48.01, 3: 47.9, 4: 48.2, 11: 49.0}
    audio, truth = _build_prep_gap(gaps, end_beep=True)
    _check_prep_marks(audio, truth)


def test_short_preparation_still_works_without_an_earlier_beep():
    """A video whose preparation really is about 3 s long keeps its short gap."""
    from toeic_grader.exams.timing import countdown_plan

    audio, truth = _build_prep_gap(dict.fromkeys(PREP_QUESTIONS, 3.0), end_beep=False)
    result = suggest_marks(audio)
    assert result.missing == []
    items = {i["q"]: i for i in result.items}
    for q in PREP_QUESTIONS:
        assert abs(items[q]["prep_video_start"] - truth[q]["prep_end"]) < 0.3
        plan = countdown_plan(items[q]["play"][-1:], items[q]["prep_video_start"], 45)
        assert plan is not None and plan.topup_s > 30


@pytest.mark.parametrize(
    ("gap", "accepted"),
    [(3.0, True), (47.9, True), (48.0, True), (48.01, True), (48.2, True), (49.0, True),
     (50.0, True), (50.2, False), (60.0, False), (1.0, False)],
)  # fmt: skip
def test_prep_gap_allowance_for_a_45_second_preparation(gap: float, accepted: bool):
    from toeic_grader.exams.auto_marks import BAD_GAP, ToneEvent, _gap_score, _Label

    prep = ToneEvent(10.0, 10.4, BEEP_HZ, 0.95)
    answer = ToneEvent(10.4 + gap, 10.8 + gap, BEEP_HZ, 0.95)
    score = _gap_score(_Label("prep", 1), prep, _Label("resp", 1), answer)
    assert (score > BAD_GAP) is accepted


def test_a_start_beep_beats_the_end_of_preparation_beep_as_the_start():
    """With beeps at the start, the end of the preparation and the answer, a gap of about 3 s
    must not win over the longer, plausible one."""
    from toeic_grader.exams.auto_marks import ToneEvent, _gap_score, _Label

    start = ToneEvent(10.0, 10.4, BEEP_HZ, 0.95)
    end = ToneEvent(55.4, 55.8, BEEP_HZ, 0.95)
    answer = ToneEvent(58.4, 58.8, BEEP_HZ, 0.95)
    p, r = _Label("prep", 1), _Label("resp", 1)
    assert _gap_score(p, start, r, answer) > _gap_score(p, end, r, answer)
