"""Tự đánh mốc: tiếng bíp thật của các video mẫu, chuẩn bị 3 s câu 5-10, trả lời mẫu, chốt chặn.

Các ví dụ thật (giây): Liên TOEIC và Summit TOEIC lấy từ danh sách tiếng bíp đo trên máy thật;
Gwen TV, Thầy Long, Summer chỉ có vài mốc nên phần còn lại dựng theo cùng kiểu.
"""

from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, silence, tone, voice_like
from test_auto_marks import sample_voice
from toeic_grader.exams.auto_marks import (
    ToneEvent,
    fit_schedule,
    suggest_marks,
)
from toeic_grader.exams.timing import countdown_plan, validate_timing_data
from toeic_grader.exams.timings import INFO_READING_S, STANDARD

HZ = 531.0
BEEP_S = 0.12

LIEN_BEEPS = [
    17.7, 66.9, 119.2, 168.1, 234.2, 282.9, 319.3, 367.5, 432.2, 438.1, 463.7, 469.7, 496.4,
    502.5, 563.6, 636.2, 643.1, 673.1, 679.4, 708.2, 714.6, 774.2, 823.6,
]  # fmt: skip
LIEN_ANSWERS = [66.9, 168.1, 282.9, 367.5, 438.1, 469.7, 502.5, 643.1, 679.4, 714.6, 823.6]

SUMMIT_BEEPS = [
    24.1, 69.2, 72.5, 117.6, 123.2, 168.2, 171.5, 216.7, 237.5, 282.7, 286.0, 316.2, 321.9, 367.0,
    370.3, 400.6, 408.5, 411.2, 413.2, 444.6, 447.8, 451.1, 466.3, 479.5, 482.7, 486.0, 501.2,
    516.8, 522.8, 526.0, 529.2, 559.5, 590.9, 636.1, 661.5, 664.8, 668.1, 683.3, 699.3, 702.5,
    705.8, 721.0, 737.1, 740.3, 743.6, 773.8, 801.0, 840.9, 844.2, 904.0,
]  # fmt: skip
SUMMIT_ANSWERS = [72.5, 171.5, 286.0, 370.3, 451.1, 486.0, 529.2, 668.1, 705.8, 743.6, 844.2]

SUMMER_ANSWERS = [60.3, 157.1, 265.6, 346.2, 410.1, 438.2, 470.6, 592.4, 625.6, 668.6, 773.2]
LONG_ANSWERS = [82.7, 177.5, 286.5, 366.4, 435.7, 463.0, 492.3, 621.6, 652.5, 691.3, 797.3]
# (end of Q7's answer window, start of Q8's reading time) measured in the videos
SUMMER_READ = (500.64, 520.30)
LONG_READ = (521.65, 554.24)
GWEN_READ = (520.61, 553.77)


def _events(times: list[float]) -> list[ToneEvent]:
    return [ToneEvent(t, t + BEEP_S, HZ, 0.95) for t in sorted(times)]


def _answers(beeps: list[ToneEvent]) -> list[float]:
    got = fit_schedule(beeps)
    return [got[lab].start for lab in sorted(got, key=lambda lab: lab.q) if lab.kind == "resp"]


def test_real_lien_beeps_give_the_right_answer_starts():
    assert _answers(_events(LIEN_BEEPS)) == LIEN_ANSWERS


def test_real_summit_beeps_give_the_right_answer_starts():
    assert _answers(_events(SUMMIT_BEEPS)) == SUMMIT_ANSWERS


# --- a video built from a list of answer starts ---------------------------------------------


def _video_beeps(
    answers: list[float], read: tuple[float, float], *, end_of_reading: bool = True
) -> tuple[list[float], dict[str, float]]:
    """Beep times of a Gwen/Long/Summer-like video: a beep when each long preparation starts, a
    beep 2.6 s before the answer beep of Q5-10 (the end of the video's 3 s preparation), and a
    beep when each answer window ends. Q8 has a reading beep and, 47.5 s later, its end."""
    out: list[float] = []
    info: dict[str, float] = {"read": read[1]}
    for q, a in zip(range(1, 12), answers, strict=True):
        spec = STANDARD[q]
        out.append(a)
        if q != 7:
            out.append(a + spec.resp_s + 0.04)
        if spec.prep_s >= 30:
            out.append(a - 48.1)
        else:
            out.append(a - 2.6)
    out += list(read)
    if end_of_reading:
        out.append(read[1] + 47.5)
    return sorted(out), info


@pytest.mark.parametrize(
    ("answers", "read"),
    [(SUMMER_ANSWERS, SUMMER_READ), (LONG_ANSWERS, LONG_READ)],
    ids=["summer", "long"],
)
def test_q8_reading_beep_is_the_one_with_the_end_of_reading_behind_it(answers, read):
    times, _ = _video_beeps(answers, read)
    got = fit_schedule(_events(times))
    by = {(lab.kind, lab.q): ev.start for lab, ev in got.items()}
    assert by[("read", 8)] == read[1], "must not take the beep that ended Q7's answer window"
    assert [by[("resp", q)] for q in range(1, 12)] == answers


@pytest.mark.parametrize(
    "read", [SUMMER_READ, LONG_READ, GWEN_READ], ids=["summer", "long", "gwen"]
)
def test_q8_still_fits_without_an_end_of_reading_beep(read):
    times, _ = _video_beeps(SUMMER_ANSWERS, read, end_of_reading=False)
    got = fit_schedule(_events(times))
    by = {(lab.kind, lab.q): ev.start for lab, ev in got.items()}
    assert [by[("resp", q)] for q in range(1, 12)] == SUMMER_ANSWERS
    assert ("read", 8) in by


# --- audio: the video's own 3 s preparation of Q5-10 ------------------------------------------


def _schedule(prep_gap: float = 48.1) -> tuple[list[float], tuple[float, float]]:
    """Answer starts (and Q7's end and Q8's reading beeps) with room for every spoken question."""
    t, answers, read = 3.0, [], (0.0, 0.0)
    for q, spec in STANDARD.items():
        if q == 8:
            read = (t - 25.0, t + 5.0)  # Q7's end beep, then the reading beep after the directions
            t += 5.0 + INFO_READING_S + 3.0
        t += 9.0  # the spoken question
        t += prep_gap + 0.5 if spec.prep_s >= 30 else spec.prep_s + 0.3 + 2.6
        answers.append(round(t, 2))
        t += spec.resp_s + 3.0
    return answers, read


def _build_audio(
    answers: list[float],
    read: tuple[float, float],
    *,
    prep_gap: float = 48.1,
    answer_audio: str = "quiet",
    short_prep_gap: float | dict[int, float] = 2.6,
    announce_s: float = 0.0,
) -> tuple[np.ndarray, dict[int, dict[str, float]]]:
    """Audio laid out on an absolute timeline. Spoken questions end 3.4 s before the end of the
    video's 3 s preparation (Q5-10) or before its preparation beep (Q1-4, 11)."""
    total = answers[-1] + 80.0
    x = silence(total, amp=0.001)
    truth: dict[int, dict[str, float]] = {}

    def put(at: float, wave: np.ndarray) -> None:
        a = round(at * SR)
        x[a : a + len(wave)] += wave[: len(x) - a]

    def beep(at: float) -> None:
        put(at, tone(HZ, BEEP_S, 0.3))

    prev_end = 1.0
    for q, a in zip(range(1, 12), answers, strict=True):
        spec = STANDARD[q]
        info: dict[str, float] = {"answer": a}
        long_prep = spec.prep_s >= 30
        if long_prep:
            p_start = a - prep_gap
            info["prep_beep"] = p_start
            q_end = p_start - 0.5
            beep(p_start)
        else:
            gap_q = (
                short_prep_gap.get(q, 2.6) if isinstance(short_prep_gap, dict) else short_prep_gap
            )
            p_end = a - gap_q
            info["prep_beep"] = p_end
            if announce_s:  # "Begin speaking now" between the two beeps
                put(p_end + 3.2, voice_like(announce_s, seed=300 + q))
            q_end = p_end - spec.prep_s - 0.3
            beep(p_end)
        if q == 8:
            beep(read[1])
            beep(read[1] + INFO_READING_S + 2.5)
            q_start = read[1] + INFO_READING_S + 3.0
            put(prev_end + 1.0, voice_like(5.0, seed=80))  # the directions
        else:
            q_start = prev_end + 2.0
        put(q_start, voice_like(max(1.0, q_end - q_start), seed=q))
        info["question_end"] = q_end
        beep(a)
        if answer_audio == "voice":
            put(a + 0.5, sample_voice(spec.resp_s - 1.0, 100 + q))
        elif answer_audio == "bed":
            rng = np.random.default_rng(q)
            bed = sum(
                voice_like(spec.resp_s - 1.0, amp=0.1, seed=10 * q + k, f0=110.0 + 17 * k)
                for k in range(6)
            )
            put(a + 0.5, (bed + 0.01 * rng.standard_normal(len(bed))).astype(np.float32))
        if q != 7:
            beep(a + spec.resp_s + 0.04)
        prev_end = a + spec.resp_s + 0.5
        truth[q] = info
    return x.astype(np.float32), truth


def _validate(items, tmp_path):
    from toeic_grader.exams.common import ValidationReport

    (tmp_path / "v.mp4").write_bytes(b"x")
    report = ValidationReport()
    validate_timing_data({"video": "v.mp4", "items": items}, tmp_path, report, probe=False)
    return report


def test_short_preparation_uses_the_videos_countdown_and_nothing_else(tmp_path):
    audio, truth = _build_audio(*_schedule())
    result = suggest_marks(audio)
    assert result.missing == [], result.as_dict()
    assert result.unsure == []
    items = {i["q"]: i for i in result.items}
    for q in (5, 6, 7, 8, 9, 10):
        item = items[q]
        p_end = truth[q]["prep_beep"]
        # the prompt stops where the video's end-of-preparation beep is: the app beeps instead
        assert abs(item["play"][-1][1] - p_end) < 0.05, (q, item)
        assert item["play"][-1][1] > truth[q]["question_end"], "the spoken question must stay"
        assert abs(item["prep_video_start"] - (p_end - 3.0)) < 0.05, (q, item)
        plan = countdown_plan(item["play"][-1:], item["prep_video_start"], item["prep_s"])
        assert plan is not None and plan.topup_s == 0.0 and plan.cut_at is None, (q, plan)
        assert item["prep_s"] == 3
    assert _validate(result.items, tmp_path).ok


def test_q8_has_its_reading_countdown_and_its_own_3_s_preparation(tmp_path):
    answers, read = _schedule()
    audio, truth = _build_audio(answers, read)
    item = {i["q"]: i for i in suggest_marks(audio).items}[8]
    assert abs(item["reading_video_start"] - read[1]) < 0.2
    assert len(item["play"]) == 2
    assert item["play"][0][1] == pytest.approx(
        item["reading_video_start"] + INFO_READING_S, abs=0.2
    )
    assert item["play"][1][0] <= item["prep_video_start"] < item["play"][1][1]
    assert abs(item["play"][1][1] - truth[8]["prep_beep"]) < 0.05


@pytest.mark.parametrize("gap", [1.5, 4.0, 8.0])
def test_a_beep_not_2_to_3_5_s_before_the_answer_is_not_a_cut_point(gap):
    audio, truth = _build_audio(*_schedule(), short_prep_gap=gap)
    result = suggest_marks(audio)
    items = {i["q"]: i for i in result.items}
    for q in (5, 6, 9):
        assert "prep_video_start" not in items[q], (gap, items[q])
        assert abs(items[q]["play"][-1][1] - truth[q]["answer"]) < 0.2


def test_long_preparations_keep_their_start_beeps_on_the_same_video():
    audio, truth = _build_audio(*_schedule())
    items = {i["q"]: i for i in suggest_marks(audio).items}
    for q in (1, 2, 3, 4, 11):
        item = items[q]
        assert abs(item["prep_video_start"] - (truth[q]["prep_beep"] + BEEP_S)) < 0.3
        plan = countdown_plan(item["play"][-1:], item["prep_video_start"], item["prep_s"])
        assert plan is not None and plan.topup_s < 5.0, (q, plan)


@pytest.mark.parametrize("gap", [48.4, 49.0, 49.6])
def test_summer_q4_and_long_q11_are_not_shown_twice_the_preparation(gap):
    """Real gaps a little over 48 s (phong-video-4): the start beep is the start, not the end."""
    audio, truth = _build_audio(*_schedule(gap), prep_gap=gap)
    items = {i["q"]: i for i in suggest_marks(audio).items}
    for q in (4, 11):
        item = items[q]
        assert abs(item["prep_video_start"] - (truth[q]["prep_beep"] + BEEP_S)) < 0.3, item
        plan = countdown_plan(item["play"][-1:], item["prep_video_start"], item["prep_s"])
        assert plan is not None and plan.topup_s == 0.0, (q, plan)


# --- sample answer or steady noise ------------------------------------------------------------


def test_a_voice_with_pauses_in_the_answer_window_is_a_sample_answer():
    audio, _ = _build_audio(*_schedule(), answer_audio="voice")
    result = suggest_marks(audio)
    assert result.missing == []
    assert all("sample_answer" in i for i in result.items), result.items


def test_steady_crowd_noise_in_every_answer_window_is_not_a_sample_answer():
    audio, _ = _build_audio(*_schedule(), answer_audio="bed")
    result = suggest_marks(audio)
    assert result.missing == []
    assert not [i["q"] for i in result.items if "sample_answer" in i], result.as_dict()["notes"]
    assert any("tiếng ồn" in n for notes in result.notes.values() for n in notes)


def test_quiet_answer_windows_have_no_sample_answer():
    audio, _ = _build_audio(*_schedule(), answer_audio="quiet")
    assert not [i for i in suggest_marks(audio).items if "sample_answer" in i]


# --- not sure ---------------------------------------------------------------------------------


def _wide_gap_video(gap: float) -> np.ndarray:
    """Long preparations whose start beep is `gap` s before the answer beep and which also have a
    beep 3 s before the answer beep (the end of preparation)."""
    audio, truth = _build_audio(*_schedule(56.0), prep_gap=56.0)
    audio = audio.copy()
    for q in (1, 2, 3, 4, 11):
        a = truth[q]["answer"]
        # remove the start beep, put one `gap` before, add the end-of-preparation beep
        lo = round(truth[q]["prep_beep"] * SR)
        audio[lo : lo + round(BEEP_S * SR) + 8] = 0.0
        for at in (a - gap, a - 3.3):
            b = round(at * SR)
            audio[b : b + round(BEEP_S * SR)] += tone(HZ, BEEP_S, 0.3)
    return audio


def test_marks_that_do_not_fit_are_returned_but_flagged_as_not_sure():
    result = suggest_marks(_wide_gap_video(53.0))
    assert result.missing == []
    assert len(result.unsure) >= 3
    assert set(result.unsure) <= {1, 2, 3, 4, 11}
    assert "chưa chắc" in (result.message or "")
    assert len(result.items) == 11


def test_a_clean_video_is_sure():
    result = suggest_marks(_build_audio(*_schedule())[0])
    assert result.unsure == []


def test_auto_mark_does_not_say_ready_when_not_sure(tmp_path, monkeypatch):
    from toeic_grader.exams import auto_apply, auto_marks

    video = tmp_path / "v.mp4"
    video.write_bytes(b"x")
    bad = auto_marks.suggest_marks(_wide_gap_video(53.0))
    monkeypatch.setattr(auto_apply, "suggest_for_video", lambda *_a: bad)
    result = auto_apply.auto_mark(video, title="Đề thử")
    assert result.status == "draft"
    assert result.found == 11 and result.missing == []
    assert result.unsure and "chưa chắc" in result.message
    assert "Có thể thi ngay" not in result.message
    assert not (tmp_path / "v.timing.json").exists()
    assert result.as_dict(with_draft=True)["draft"]["items"]
    assert result.as_dict()["unsure"] == result.unsure


def test_auto_mark_still_saves_a_sure_video(tmp_path, monkeypatch):
    from toeic_grader.exams import auto_apply, auto_marks

    video = tmp_path / "v.mp4"
    video.write_bytes(b"x")
    good = auto_marks.suggest_marks(_build_audio(*_schedule())[0])
    monkeypatch.setattr(auto_apply, "suggest_for_video", lambda *_a: good)
    result = auto_apply.auto_mark(video, title="Đề thử")
    assert result.status == "saved", result.as_dict()
    assert result.unsure == []
    # the video's own 3 s countdown is the standard one: nothing to report about it
    assert not [a for a in result.adjustments if a["q"] in (5, 6, 7, 9, 10)], result.adjustments
