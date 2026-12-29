"""Chia đoạn video thi với nhiều kiểu bíp và nền: không câu nào được đặt sai mà vẫn báo chắc."""

from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, silence, voice_like
from test_tu_danh_moc import _schedule
from toeic_grader.exams.auto_marks import suggest_marks
from toeic_grader.exams.timings import STANDARD

ANSWERS, READ = _schedule()


def _beep(kind: str, seconds: float = 0.4, amp: float = 0.25) -> np.ndarray:
    t = np.arange(round(seconds * SR)) / SR
    wave = {
        "sine": lambda: np.sin(2 * np.pi * 800 * t),
        "two_tone": lambda: 0.5 * np.sin(2 * np.pi * 697 * t) + 0.5 * np.sin(2 * np.pi * 1209 * t),
        "chime": lambda: (
            sum(
                w * np.sin(2 * np.pi * 800 * h * t) for h, w in ((1, 1.0), (2.76, 0.6), (5.4, 0.25))
            )
            * np.exp(-6 * t)
            / 1.4
        ),
    }[kind]()
    edge = np.minimum(1, np.minimum(t, t[::-1]) / 0.008)
    return (amp * wave * edge).astype(np.float32)


def _crowd(n: int) -> np.ndarray:
    voices = sum(voice_like(n / SR, seed=k, f0=95.0 + 23 * k) for k in range(7))
    noise = np.random.default_rng(5).standard_normal(n)
    out = voices / np.std(voices) + 0.6 * noise
    return (out / np.std(out)).astype(np.float32)


def _music(n: int) -> np.ndarray:
    t = np.arange(n) / SR
    step = (t // 0.6).astype(int) % 6
    out = np.sin(2 * np.pi * np.array([262, 330, 392, 523, 440, 349])[step] * t)
    out *= np.exp(-3 * (t % 0.6))
    return (out / np.std(out)).astype(np.float32)


def _video(
    kind: str = "sine",
    seconds: float = 0.4,
    back: str = "",
    snr_db: float = 99.0,
    lost: tuple[int, ...] = (),
    prep_beeps: bool = True,
) -> np.ndarray:
    x = silence(ANSWERS[-1] + 80.0, amp=0.0008)
    beep = _beep(kind, seconds)

    def put(at: float, wave: np.ndarray) -> None:
        a = round(at * SR)
        x[a : a + len(wave)] += wave

    end = 1.0
    for q, answer in zip(STANDARD, ANSWERS, strict=True):
        spec = STANDARD[q]
        countdown = 48.1 if spec.prep_s >= 30 else 2.6
        start = READ[1] + 48.0 if q == 8 else end + 2.0
        put(start, voice_like(max(1.0, answer - countdown - 3.5 - start), amp=0.4, seed=q))
        if prep_beeps:
            put(answer - countdown, beep)
        if q == 8:
            put(READ[1], beep)
        if q not in lost:
            put(answer, beep)
        put(answer + 1.0, voice_like(spec.resp_s - 2.0, amp=0.3, seed=50 + q))
        end = answer + spec.resp_s + 0.5
    if back:
        bed = _crowd(len(x)) if back == "crowd" else _music(len(x))
        x += bed * (0.25 / np.sqrt(2)) / 10 ** (snr_db / 20)
    return x


@pytest.mark.parametrize(
    "case",
    [
        {"kind": "two_tone"},
        {"kind": "chime", "seconds": 0.8},
        {"prep_beeps": False},
        {"back": "music", "snr_db": 15.0},
        {"back": "crowd", "snr_db": 3.0},
        {"lost": (3, 9)},
    ],
    ids=lambda c: "-".join(str(v) for v in c.values()),
)
def test_every_answer_start_is_right_or_reported(case: dict) -> None:
    result = suggest_marks(_video(**case))
    starts = {i["q"]: i["play"][-1][1] for i in result.items}
    assert len(starts) == 11 or set(result.missing) <= set(case.get("lost", ()))
    for q, answer in zip(STANDARD, ANSWERS, strict=True):
        if q in starts:  # the prompt ends at the answer beep or at the video's own countdown
            off = min(abs(starts[q] - t) for t in (answer, answer - 2.6))
            assert off < 0.3, (q, starts[q], answer, result.unsure)


def test_beeps_drowned_in_noise_are_never_placed_wrong_and_called_sure() -> None:
    result = suggest_marks(_video(kind="chime", seconds=0.8, back="crowd", snr_db=12.0))
    starts = {i["q"]: i["play"][-1][1] for i in result.items}
    wrong = [
        q
        for q, a in zip(STANDARD, ANSWERS, strict=True)
        if q in starts and min(abs(starts[q] - t) for t in (a, a - 2.6)) > 0.3
    ]
    assert not wrong or result.unsure


def test_a_video_without_the_exam_timing_is_not_called_sure() -> None:
    x = silence(600.0)
    for k in range(20):
        at = round((10 + 27 * k) * SR)
        x[at : at + round(0.4 * SR)] += _beep("sine")
    result = suggest_marks(x)
    assert result.unsure or result.missing
