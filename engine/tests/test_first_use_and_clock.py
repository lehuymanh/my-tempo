"""First use without the speech model, split clock times, dictation presets (M11, M13)."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest

from toeic_grader.config import AsrConfig
from toeic_grader.exams import subtitles
from toeic_grader.pipeline.asr import AsrEngine, AsrResult, ModelUnavailable

REAL_LOAD = AsrEngine._load  # conftest replaces it so that no test loads a real model


def _seg(start: float, end: float, text: str) -> dict[str, Any]:
    parts = text.split()
    step = (end - start) / len(parts)
    words = [
        {"word": w, "start": start + i * step, "end": start + (i + 1) * step}
        for i, w in enumerate(parts)
    ]
    return {"start": start, "end": end, "text": text, "words": words}


def test_clock_time_split_over_two_segments_is_joined() -> None:
    out = subtitles.join_clock_times(
        [
            _seg(11.3, 12.9, "Could you send it to me by 3?"),
            _seg(13.25, 14.1, "30 p.m."),
            _seg(14.4, 15.7, "The meeting starts at 4."),
        ]
    )
    assert [s["text"] for s in out] == [
        "Could you send it to me by 3:30 p.m.?",
        "The meeting starts at 4.",
    ]
    assert [w["word"] for w in out[0]["words"]][-2:] == ["3:30", "p.m.?"]
    assert out[0]["end"] == 14.1


def test_clock_time_split_inside_one_segment_is_joined() -> None:
    out = subtitles.join_clock_times([_seg(0, 4, "Arrive by 9. 15 a.m. and bring 3 copies.")])
    assert out[0]["text"] == "Arrive by 9:15 a.m. and bring 3 copies."
    assert "9:15" in [w["word"] for w in out[0]["words"]]


@pytest.mark.parametrize(
    "pair",
    [
        ("The meeting starts at 4.", "30 people came."),  # not a time
        ("We need 25.", "30 p.m. is wrong."),  # 25 is not an hour
        ("Room 3.", "Please wait."),
    ],
)
def test_other_numbers_are_left_alone(pair: tuple[str, str]) -> None:
    out = subtitles.join_clock_times([_seg(0, 1, pair[0]), _seg(1.2, 2, pair[1])])
    assert [s["text"] for s in out] == list(pair)


def test_a_long_pause_is_not_joined() -> None:
    segs = [_seg(0, 1, "It opens at 3."), _seg(4, 5, "30 p.m. was the old time.")]
    assert len(subtitles.join_clock_times(segs)) == 2


def test_dictation_presets_reach_the_engine_behind_the_queue_analyzer(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The route passes the queue's Analyzer: its presets are in `.engine`, not on itself."""
    from toeic_grader.exams import video_tools

    monkeypatch.setattr(video_tools, "extract_audio", lambda *_a, **_k: np.ones(16000, np.float32))
    seen: list[str] = []

    def dictation(_audio: np.ndarray, *, quality: str) -> AsrResult:
        seen.append(quality)
        words = [{"w": "Hi.", "start": 0.0, "end": 0.5, "p": 0.9}]
        return AsrResult("en", 1.0, "Hi.", words, [{"start": 0.0, "end": 0.5, "text": "Hi."}])

    analyzer = SimpleNamespace(
        engine=SimpleNamespace(transcribe_dictation=dictation),
        transcribe=lambda _a: pytest.fail("phải dùng cấu hình chép chính tả"),
    )
    subtitles.transcribe_video_to_whisper_json(tmp_path / "a.wav", analyzer, quality="accurate")
    assert seen == ["accurate"]


def test_missing_model_says_what_is_needed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import faster_whisper

    def offline(*_a: Any, **_k: Any) -> None:
        raise OSError("Max retries exceeded")

    monkeypatch.setattr(faster_whisper, "WhisperModel", offline)
    monkeypatch.setattr(AsrEngine, "_load", REAL_LOAD)
    engine = AsrEngine(AsrConfig(), tmp_path, 0)
    st = engine.status()
    assert (st["ready"], st["downloading"], st["done_mb"]) == (False, False, 0)
    assert st["total_mb"] > 100
    with pytest.raises(ModelUnavailable, match="Internet"):
        engine.transcribe_dictation(np.zeros(16000, np.float32))
    assert engine.status()["downloading"] is False


def test_status_follows_the_download(tmp_path: Path) -> None:
    engine = AsrEngine(AsrConfig(), tmp_path, 0)
    cache = tmp_path / "models--Systran--faster-whisper-small"
    (cache / "blobs").mkdir(parents=True)
    (cache / "blobs" / "abc.incomplete").write_bytes(b"0" * 3_000_000)
    engine._fetching = True
    assert engine.status()["done_mb"] == 3
    assert engine.status()["downloading"] is True
    snap = cache / "snapshots" / "x"
    snap.mkdir(parents=True)
    (snap / "model.bin").write_bytes(b"1")
    st = engine.status()
    assert st["ready"] is True
    assert st["downloading"] is False


def test_a_word_piece_without_a_space_stays_with_its_word(tmp_path: Path) -> None:
    pieces = [" by", " 3", " p", ".m.", " follow", "-up"]
    words = [
        SimpleNamespace(word=w, start=i, end=i + 1, probability=0.9) for i, w in enumerate(pieces)
    ]
    seg = SimpleNamespace(
        words=words,
        text=" by 3 p.m. follow-up",
        start=0,
        end=6,
        avg_logprob=-0.1,
        no_speech_prob=0.0,
        compression_ratio=1.0,
    )
    engine = AsrEngine(AsrConfig(), tmp_path, 0)
    engine._model = SimpleNamespace(transcribe=lambda *_a, **_k: (iter([seg]), SimpleNamespace()))
    res = engine.transcribe_dictation(np.zeros(16000, np.float32))
    assert [w["w"] for w in res.words] == ["by", "3", "p.m.", "follow-up"]
    assert res.words[2]["end"] == 4
