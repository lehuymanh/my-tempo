"""Lời dẫn trong video ("Begin speaking now") thay cho tiếng bíp bị thiếu."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from test_chia_doan import ANSWERS, READ, _video
from toeic_grader.exams import auto_apply
from toeic_grader.exams.auto_marks import suggest_marks
from toeic_grader.exams.spoken_cues import find_cues, listen_in_parts
from toeic_grader.exams.timings import STANDARD


def _say(text: str, end: float) -> list[dict]:
    parts = text.split()
    return [
        {"w": w, "start": end - 0.3 * (len(parts) - i), "end": end - 0.3 * (len(parts) - 1 - i)}
        for i, w in enumerate(parts)
    ]


def _narration(skip: tuple[int, ...] = ()) -> list[dict]:
    words = _say("When you hear the tone, begin speaking. Good luck.", 5.0)
    for q, answer in zip(STANDARD, ANSWERS, strict=True):
        if q == 8:
            words += _say("Begin preparing now.", READ[1] - 0.2)
        if q in skip:
            continue
        words += _say("Begin preparing now.", answer - (48.0 if STANDARD[q].prep_s >= 30 else 5.0))
        words += _say("Begin reading aloud now." if q < 3 else "Begin speaking now.", answer - 0.3)
    return words


def _wrong(result, tolerance: float = 0.6) -> list[int]:
    starts = {i["q"]: i["play"][-1][1] for i in result.items}
    right = {q: (a, a - 2.6, a - 5.0) for q, a in zip(STANDARD, ANSWERS, strict=True)}
    return [q for q, at in starts.items() if min(abs(at - t) for t in right[q]) > tolerance]


def test_only_commands_to_start_now_are_cues() -> None:
    cues = find_cues(
        _say("You will begin speaking after the beep.", 4.0)
        + _say("Begin preparing now.", 10.0)
        + _say("Start speaking now!", 60.0)
    )
    assert [(c.kind, c.at) for c in cues] == [("prep", 10.0), ("resp", 60.0)]


def test_a_video_without_beeps_is_marked_from_its_narration() -> None:
    audio = _video(prep_beeps=False, lost=tuple(STANDARD))
    assert suggest_marks(audio).items == []
    result = suggest_marks(audio, cues=find_cues(_narration()))
    assert (len(result.items), result.missing, result.unsure) == (11, [], [])
    assert _wrong(result) == []


def test_narration_fills_in_the_beeps_a_video_lost() -> None:
    audio = _video(lost=(3, 9))
    assert suggest_marks(audio).missing
    result = suggest_marks(audio, cues=find_cues(_narration(skip=(5,))))
    assert (len(result.items), result.missing) == (11, [])
    assert _wrong(result) == []


@pytest.mark.parametrize(("lost", "calls"), [((), 0), ((3, 9), 1)])
def test_the_app_listens_only_when_beeps_are_not_enough(
    lost: tuple[int, ...], calls: int, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    heard = []

    def listen(audio: np.ndarray) -> list[dict]:
        heard.append(len(audio))
        return _narration()

    monkeypatch.setattr(
        "toeic_grader.exams.video_tools.extract_audio", lambda *_a, **_k: _video(lost=lost)
    )
    monkeypatch.setattr(auto_apply, "trim_prompt_starts", lambda *_a: {})
    result = auto_apply.auto_mark(tmp_path / "de.mp4", save=False, listen=listen)
    assert (result.found, len(heard)) == (11, calls)


def test_a_failure_while_listening_keeps_what_the_beeps_gave(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def listen(_audio: np.ndarray) -> list[dict]:
        raise MemoryError

    monkeypatch.setattr(
        "toeic_grader.exams.video_tools.extract_audio", lambda *_a, **_k: _video(lost=(3, 9))
    )
    monkeypatch.setattr(auto_apply, "trim_prompt_starts", lambda *_a: {})
    assert auto_apply.auto_mark(tmp_path / "de.mp4", save=False, listen=listen).found >= 9


def test_long_audio_is_heard_in_parts_and_a_phrase_on_the_join_counts_once() -> None:
    said = _say("Begin speaking now.", 301.0) + _say("Begin preparing now.", 500.0)

    starts = iter([0.0, 295.0, 590.0])

    def hear(part: np.ndarray) -> list[dict]:
        t0 = next(starts)
        t1 = t0 + len(part) / 16000
        return [
            {"w": w["w"], "start": w["start"] - t0, "end": w["end"] - t0}
            for w in said
            if t0 <= w["start"] and w["end"] <= t1
        ]

    words = listen_in_parts(np.zeros(16000 * 700, dtype=np.float32), hear, part_s=300.0)
    assert [(c.kind, round(c.at, 1)) for c in find_cues(words)] == [
        ("resp", 301.0),
        ("prep", 500.0),
    ]


def test_the_app_remembers_what_it_heard_and_needs_the_model() -> None:
    from toeic_grader.pipeline.runner import Analyzer

    class Engine:
        calls, ready = 0, True

        def model_ready(self) -> bool:
            return self.ready

        def quick_words(self, _audio: np.ndarray) -> list[dict]:
            self.calls += 1
            return _say("Begin speaking now.", 3.0)

    analyzer = Analyzer.__new__(Analyzer)
    analyzer.engine, analyzer._heard = Engine(), None  # type: ignore[assignment]
    audio = np.ones(16000 * 10, dtype=np.float32)
    assert analyzer.narration(audio) == analyzer.narration(audio)
    assert analyzer.engine.calls == 1  # type: ignore[union-attr]
    assert analyzer.narration(audio * 2, lambda: True) == []
    analyzer.engine.ready = False  # type: ignore[union-attr]
    assert analyzer.narration(audio * 3) == []
