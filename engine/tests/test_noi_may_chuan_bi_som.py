"""Liên TOEIC kiểu: tiếng bíp bắt đầu chuẩn bị 3 s nằm 5,9 đến 6,9 s trước bíp trả lời (câu 5-10).

Đề dừng ở tiếng bíp đó để chỉ còn đồng hồ 3 s của app. Không bao giờ cắt câu hỏi: nếu có tiếng
nói lâu hoặc sát tiếng bíp thì giữ mốc như cũ.
"""

from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, silence, tone, voice_like
from test_tu_danh_moc import (
    BEEP_S,
    GWEN_READ,
    HZ,
    LIEN_ANSWERS,
    LIEN_BEEPS,
    LONG_ANSWERS,
    LONG_READ,
    SUMMER_ANSWERS,
    SUMMER_READ,
    SUMMIT_BEEPS,
    _build_audio,
    _schedule,
)
from toeic_grader.exams import auto_marks
from toeic_grader.exams.auto_marks import suggest_marks
from toeic_grader.exams.timings import INFO_READING_S, STANDARD

LIEN_PREP_GAPS = {5: 5.9, 6: 6.0, 7: 6.1, 8: 6.9, 9: 6.3, 10: 6.4}  # measured in the real video


def _lien_audio(*, announce_s: float = 1.4, question_after_beep: dict[int, float] | None = None):
    """The real Liên beep list with voices laid out around it: a spoken question that ends before
    the preparation beep and a short "begin speaking now" between the two beeps."""
    x = silence(LIEN_ANSWERS[-1] + 60.0, amp=0.001)
    after = question_after_beep or {}

    def put(at: float, wave: np.ndarray) -> None:
        a = round(at * SR)
        x[a : a + len(wave)] += wave[: len(x) - a]

    for t in LIEN_BEEPS:
        put(t, tone(HZ, BEEP_S, 0.3))
    prev_end = 1.0
    for q, a in zip(range(1, 12), LIEN_ANSWERS, strict=True):
        spec = STANDARD[q]
        if q in LIEN_PREP_GAPS:
            b = a - LIEN_PREP_GAPS[q]
        else:
            b = next(t for t in reversed(LIEN_BEEPS) if t < a - 40.0)
        q_start = prev_end + 2.0
        if q == 8:
            put(prev_end + 1.0, voice_like(4.0, seed=80))
            q_start = 563.6 + INFO_READING_S + 1.0
        put(q_start, voice_like(max(1.0, b - 0.6 - q_start), seed=q))
        if q in LIEN_PREP_GAPS:
            put(b + 3.3, voice_like(announce_s, seed=300 + q))
            if after.get(q):  # the spoken question goes on after the early beep
                put(b + 0.4, voice_like(after[q], seed=400 + q))
        prev_end = a + spec.resp_s + 0.5
    return x.astype(np.float32)


def test_real_lien_beeps_end_the_prompt_at_the_start_of_the_short_preparation():
    result = suggest_marks(_lien_audio())
    assert result.missing == [], result.as_dict()
    items = {i["q"]: i for i in result.items}
    for q, gap in LIEN_PREP_GAPS.items():
        item = items[q]
        b = LIEN_ANSWERS[q - 1] - gap
        assert item["play"][-1][1] == pytest.approx(b - 0.05, abs=0.06), (q, item)
        assert "prep_video_start" not in item, (q, item)  # the app's own 3 s follows
        assert item["prep_s"] == 3
    for q in (1, 2, 3, 4, 11):  # long preparations stay as they were
        assert "prep_video_start" in items[q]


def test_lien_marks_before_and_after_differ_only_in_the_prompt_end(monkeypatch):
    audio = _lien_audio()
    after = {i["q"]: i for i in suggest_marks(audio).items}
    monkeypatch.setattr(auto_marks, "LATE_PREP_MIN_Q", 99)
    before = {i["q"]: i for i in suggest_marks(audio).items}
    for q in (1, 2, 3, 4, 11):
        assert after[q] == before[q]
    for q in LIEN_PREP_GAPS:
        assert after[q]["play"][-1][1] < before[q]["play"][-1][1] - 5.0
        assert {k: v for k, v in after[q].items() if k != "play"} == {
            k: v for k, v in before[q].items() if k != "play"
        }


def test_a_question_that_goes_on_after_the_beep_is_not_cut(monkeypatch):
    audio = _lien_audio(question_after_beep={q: 6.0 for q in LIEN_PREP_GAPS})
    after = suggest_marks(audio).as_dict()
    monkeypatch.setattr(auto_marks, "LATE_PREP_MIN_Q", 99)
    assert suggest_marks(audio).as_dict() == after


# --- synthetic videos --------------------------------------------------------------------


def _late(gaps: float | dict[int, float], announce_s: float = 1.4):
    answers, read = _schedule()
    return _build_audio(answers, read, short_prep_gap=gaps, announce_s=announce_s)


@pytest.mark.parametrize("gap", [5.9, 6.4, 6.9])
def test_five_or_six_questions_with_an_early_beep_use_the_apps_countdown(gap):
    audio, truth = _late(gap)
    items = {i["q"]: i for i in suggest_marks(audio).items}
    for q in (5, 6, 7, 8, 9, 10):
        item = items[q]
        assert abs(item["play"][-1][1] - (truth[q]["prep_beep"] - 0.05)) < 0.06, (q, item)
        assert item["play"][-1][1] > truth[q]["question_end"], "the spoken question must stay"
        assert "prep_video_start" not in item


def test_five_of_six_is_enough():
    audio, truth = _late({**{q: 6.3 for q in range(5, 10)}, 10: 9.0})
    items = {i["q"]: i for i in suggest_marks(audio).items}
    assert abs(items[5]["play"][-1][1] - (truth[5]["prep_beep"] - 0.05)) < 0.06
    assert items[10]["play"][-1][1] > truth[10]["answer"] - 0.2


def test_only_four_of_six_keeps_todays_marks():
    audio, truth = _late({**{q: 6.3 for q in range(5, 9)}, 9: 9.0, 10: 9.0})
    for q, item in {i["q"]: i for i in suggest_marks(audio).items}.items():
        if 5 <= q <= 10:
            assert item["play"][-1][1] > truth[q]["answer"] - 0.2, (q, item)


def test_distances_that_differ_by_more_than_1_5_s_keep_todays_marks():
    audio, truth = _late({5: 5.6, 6: 5.7, 7: 5.8, 8: 7.4, 9: 7.4, 10: 7.4})
    for q, item in {i["q"]: i for i in suggest_marks(audio).items}.items():
        if 5 <= q <= 10:
            assert item["play"][-1][1] > truth[q]["answer"] - 0.2, (q, item)


def test_a_long_voice_between_the_beeps_keeps_todays_marks():
    audio, truth = _late(6.5, announce_s=0.0)
    audio = audio.copy()
    for q in (5, 6, 7, 8, 9, 10):  # the question itself goes on after the early beep
        at = round((truth[q]["prep_beep"] + 0.4) * SR)
        audio[at : at + 5 * SR] += voice_like(5.0, seed=q)
    for q, item in {i["q"]: i for i in suggest_marks(audio).items}.items():
        if 5 <= q <= 10:
            assert item["play"][-1][1] > truth[q]["answer"] - 0.2, (q, item)


# --- the other videos must not change ------------------------------------------------------


@pytest.mark.parametrize("gap", [2.6, 3.2])
def test_two_to_three_and_a_half_second_videos_do_not_change(monkeypatch, gap):
    audio, _ = _build_audio(*_schedule(), short_prep_gap=gap)
    after = suggest_marks(audio).as_dict()
    monkeypatch.setattr(auto_marks, "LATE_PREP_MIN_Q", 99)
    assert suggest_marks(audio).as_dict() == after


@pytest.mark.parametrize(
    ("answers", "read"),
    [(SUMMER_ANSWERS, SUMMER_READ), (LONG_ANSWERS, LONG_READ), (SUMMER_ANSWERS, GWEN_READ)],
    ids=["summer", "long", "gwen"],
)
def test_summer_long_gwen_like_videos_do_not_change(monkeypatch, answers, read):
    audio, _ = _build_audio(answers, read)
    after = suggest_marks(audio).as_dict()
    monkeypatch.setattr(auto_marks, "LATE_PREP_MIN_Q", 99)
    assert suggest_marks(audio).as_dict() == after


def test_summit_like_video_does_not_change(monkeypatch):
    x = silence(SUMMIT_BEEPS[-1] + 30.0, amp=0.001)
    for t in SUMMIT_BEEPS:
        a = round(t * SR)
        x[a : a + round(BEEP_S * SR)] += tone(HZ, BEEP_S, 0.3)
    for t0 in (5.0, 90.0, 200.0, 300.0, 420.0, 540.0, 610.0, 700.0, 860.0):
        a = round(t0 * SR)
        x[a : a + 5 * SR] += voice_like(5.0, seed=int(t0))
    after = suggest_marks(x.astype(np.float32)).as_dict()
    monkeypatch.setattr(auto_marks, "LATE_PREP_MIN_Q", 99)
    assert suggest_marks(x.astype(np.float32)).as_dict() == after
