"""Red tests (Step 1) — Contract 3 (v2.7.1): Whisper dictation accuracy & subtitle pipeline.

Covers:
  - AsrEngine.transcribe() (Speaking) stays unchanged
    (vad_filter=False, condition_on_previous_text=False).
  - DICTATION_INITIAL_PROMPT exists and is clean (no "Um, uh, er, hmm").
  - AsrEngine.transcribe_dictation(audio, *, quality="standard", initial_prompt=None):
      * vad_filter=True, condition_on_previous_text=True, hallucination_silence_threshold,
        compression_ratio_threshold, word_timestamps=True, language="en".
      * presets fast / standard / accurate with accurate beam_size >= standard >= fast.
      * invalid preset raises ValueError.
      * each segment dict includes "text".
  - toeic_grader.exams.subtitles:
      * preprocess_dictation_audio(audio, sr=16000): DC removal, Butterworth 80 Hz HPF,
        RMS norm ~ -20 dBFS (gain <= +24 dB), limiter <= 0.95, float32, finite,
        safe on silent/short arrays.
      * split_whisper_sentences(segments, *, pause_s=0.7, max_words=22): hallucination filtering,
        splitting on .?! / pause_s / max_words, preserves word start/end/probability.
      * transcribe_video_to_whisper_json(path, analyzer=..., quality="standard") calls
        preprocess_dictation_audio, transcribe_dictation(..., quality=quality) with fallback
        to transcribe(), and split_whisper_sentences.
  - POST /api/dictation/extract-subtitles accepts Form param `quality`,
    returns 400 on invalid value.
"""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber
from toeic_grader.config import AppConfig, AsrConfig, PathsConfig
from toeic_grader.pipeline import asr as asr_mod
from toeic_grader.pipeline.asr import AsrEngine, AsrResult
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}


def _make_fake_model(captured: list[dict[str, Any]], segs: list[Any] | None = None) -> Any:
    if segs is None:
        segs = [
            SimpleNamespace(
                start=0.0,
                end=2.5,
                text="Welcome to the meeting.",
                avg_logprob=-0.2,
                no_speech_prob=0.05,
                compression_ratio=1.1,
                words=[
                    SimpleNamespace(word=" Welcome", start=0.0, end=0.5, probability=0.95),
                    SimpleNamespace(word=" to", start=0.5, end=0.7, probability=0.92),
                    SimpleNamespace(word=" the", start=0.7, end=0.9, probability=0.93),
                    SimpleNamespace(word=" meeting.", start=0.9, end=2.5, probability=0.97),
                ],
            )
        ]

    class FakeModel:
        def detect_language(self, _audio: np.ndarray) -> tuple[str, float, list[tuple[str, float]]]:
            return "en", 0.99, [("en", 0.99), ("vi", 0.01)]

        def transcribe(self, audio: np.ndarray, **kwargs: Any) -> tuple[list[Any], Any]:
            captured.append(dict(kwargs))
            return segs, SimpleNamespace(language="en", language_probability=0.99)

    return FakeModel()


def _make_engine(tmp_path: Path, model: Any) -> AsrEngine:
    cfg = AsrConfig(model="small.en", beam_size=3)
    engine = AsrEngine(cfg, tmp_path / "models", unload_after_idle_s=0)
    engine._model = model
    return engine


def test_asr_transcribe_speaking_keeps_legacy_behavior(tmp_path: Path) -> None:
    captured: list[dict[str, Any]] = []
    engine = _make_engine(tmp_path, _make_fake_model(captured))
    audio = np.zeros(16000, dtype=np.float32)
    res = engine.transcribe(audio)
    assert len(captured) == 1
    kw = captured[0]
    assert kw["vad_filter"] is False
    assert kw["condition_on_previous_text"] is False
    assert res.text == "Welcome to the meeting."


def test_dictation_initial_prompt_exists_and_is_clean() -> None:
    prompt = getattr(asr_mod, "DICTATION_INITIAL_PROMPT", None)
    assert isinstance(prompt, str) and len(prompt.strip()) > 0
    assert "Um, uh, er, hmm" not in prompt
    assert "um, uh" not in prompt.lower()


def test_transcribe_dictation_params_presets_and_segment_text(tmp_path: Path) -> None:
    captured: list[dict[str, Any]] = []
    engine = _make_engine(tmp_path, _make_fake_model(captured))
    audio = np.zeros(16000, dtype=np.float32)

    assert hasattr(engine, "transcribe_dictation"), "AsrEngine thiếu transcribe_dictation()"

    beams: dict[str, int] = {}
    for q in ("fast", "standard", "accurate"):
        captured.clear()
        res = engine.transcribe_dictation(audio, quality=q)
        assert len(captured) == 1
        kw = captured[0]
        assert kw["vad_filter"] is True
        assert kw["condition_on_previous_text"] is True
        assert kw["word_timestamps"] is True
        assert kw["language"] == "en"
        assert "hallucination_silence_threshold" in kw
        assert "compression_ratio_threshold" in kw
        assert isinstance(kw.get("beam_size"), int)
        beams[q] = kw["beam_size"]
        assert len(res.segments) == 1
        assert res.segments[0].get("text") == "Welcome to the meeting."

    assert beams["accurate"] >= beams["standard"] >= beams["fast"]

    with pytest.raises(ValueError):
        engine.transcribe_dictation(audio, quality="ultra-bogus")


def test_preprocess_dictation_audio_signal_quality() -> None:
    from toeic_grader.exams import subtitles

    assert hasattr(subtitles, "preprocess_dictation_audio"), (
        "subtitles thiếu preprocess_dictation_audio()"
    )
    sr = 16000
    t = np.arange(sr * 2, dtype=np.float32) / sr
    # Mix DC offset + 30 Hz rumble + quiet 440 Hz tone
    raw = (0.25 + 0.05 * np.sin(2 * np.pi * 30 * t) + 0.005 * np.sin(2 * np.pi * 440 * t)).astype(
        np.float32
    )
    out = subtitles.preprocess_dictation_audio(raw, sr=sr)
    assert out.dtype == np.float32
    assert np.all(np.isfinite(out))
    assert abs(float(np.mean(out))) < 1e-3, "Chưa khử DC offset"
    assert float(np.max(np.abs(out))) <= 0.95 + 1e-5, "Peak vượt quá limiter 0.95"

    # RMS should be raised towards -20 dBFS (~0.1), capped by +24 dB gain (~15.85x)
    out_rms = float(np.sqrt(np.mean(out**2)))
    assert out_rms > 0.03

    # Silent and very short arrays are handled safely without NaN/Inf
    silent = subtitles.preprocess_dictation_audio(np.zeros(sr, dtype=np.float32), sr=sr)
    assert silent.dtype == np.float32 and np.all(np.isfinite(silent))
    assert float(np.max(np.abs(silent))) == 0.0

    short = subtitles.preprocess_dictation_audio(
        np.array([0.1, -0.1, 0.2], dtype=np.float32), sr=sr
    )
    assert short.dtype == np.float32 and np.all(np.isfinite(short))

    # Loud signal clipped/limited safely <= 0.95
    loud = (3.0 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)
    out_loud = subtitles.preprocess_dictation_audio(loud, sr=sr)
    assert float(np.max(np.abs(out_loud))) <= 0.95 + 1e-5


def test_split_whisper_sentences_filters_hallucinations_and_splits() -> None:
    from toeic_grader.exams import subtitles

    assert hasattr(subtitles, "split_whisper_sentences"), (
        "subtitles thiếu split_whisper_sentences()"
    )
    segs = [
        {
            "start": 0.0,
            "end": 5.0,
            "no_speech_prob": 0.05,
            "words": [
                {"start": 0.0, "end": 0.4, "word": "Hello", "probability": 0.96},
                {"start": 0.4, "end": 0.8, "word": "team.", "probability": 0.94},
                # Pause >= 0.7s without punctuation
                {"start": 1.6, "end": 2.0, "word": "Let", "probability": 0.91},
                {"start": 2.0, "end": 2.4, "word": "us", "probability": 0.92},
                {"start": 2.4, "end": 2.9, "word": "begin", "probability": 0.95},
                # Another pause >= 0.7s
                {"start": 3.8, "end": 4.2, "word": "right", "probability": 0.89},
                {"start": 4.2, "end": 4.7, "word": "now!", "probability": 0.93},
            ],
        },
        {
            "start": 5.5,
            "end": 7.0,
            "no_speech_prob": 0.92,
            "text": "Thanks for watching. Subscribe!",
            "words": [
                {"start": 5.5, "end": 5.9, "word": "Thanks", "probability": 0.2},
                {"start": 5.9, "end": 6.2, "word": "for", "probability": 0.2},
                {"start": 6.2, "end": 6.6, "word": "watching.", "probability": 0.2},
                {"start": 6.6, "end": 7.0, "word": "Subscribe!", "probability": 0.15},
            ],
        },
    ]
    out = subtitles.split_whisper_sentences(segs, pause_s=0.7, max_words=22)
    texts = [s["text"] for s in out]
    assert "Thanks for watching" not in " ".join(texts)
    assert "Subscribe" not in " ".join(texts)
    assert len(out) == 3, f"Kỳ vọng tách thành 3 câu theo .?! và pause_s, nhận {out}"
    assert out[0]["words"][0]["start"] == 0.0
    assert out[0]["words"][0]["end"] == 0.4
    assert out[0]["words"][0]["probability"] == 0.96

    # Long sentence without punctuation splits at max_words
    long_words = [
        {"start": i * 0.2, "end": (i + 1) * 0.2, "word": f"w{i}", "probability": 0.9}
        for i in range(30)
    ]
    long_out = subtitles.split_whisper_sentences(
        [{"start": 0.0, "end": 6.0, "words": long_words}], pause_s=0.7, max_words=12
    )
    assert len(long_out) >= 3
    assert all(len(s["words"]) <= 12 for s in long_out)


def test_transcribe_video_to_whisper_json_uses_preprocess_and_quality(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    from toeic_grader.exams import subtitles, video_tools

    fake_audio = np.ones(16000, dtype=np.float32) * 0.01
    monkeypatch.setattr(video_tools, "extract_audio", lambda *_a, **_kw: fake_audio)

    calls: list[str] = []

    def spy_preprocess(audio: np.ndarray, sr: int = 16000) -> np.ndarray:
        calls.append(f"preprocess:{sr}")
        return audio

    assert hasattr(subtitles, "preprocess_dictation_audio"), (
        "subtitles thiếu preprocess_dictation_audio()"
    )
    assert hasattr(subtitles, "split_whisper_sentences"), (
        "subtitles thiếu split_whisper_sentences()"
    )
    monkeypatch.setattr(subtitles, "preprocess_dictation_audio", spy_preprocess)

    def spy_split(segs: Any, **kwargs: Any) -> list[dict[str, Any]]:
        calls.append("split")
        return list(segs)

    monkeypatch.setattr(subtitles, "split_whisper_sentences", spy_split)

    class DictationAnalyzer:
        def transcribe_dictation(
            self, _audio: np.ndarray, *, quality: str = "standard"
        ) -> AsrResult:
            calls.append(f"dictation:{quality}")
            return AsrResult(
                language="en",
                language_probability=0.99,
                text="Good morning.",
                words=[
                    {"w": "Good", "start": 0.0, "end": 0.4, "p": 0.95},
                    {"w": "morning.", "start": 0.4, "end": 0.9, "p": 0.97},
                ],
                segments=[{"start": 0.0, "end": 0.9, "text": "Good morning."}],
            )

    data, dur = subtitles.transcribe_video_to_whisper_json(
        tmp_path / "dummy.mp4", analyzer=DictationAnalyzer(), quality="accurate"
    )
    assert dur == 1.0
    assert "preprocess:16000" in calls
    assert "dictation:accurate" in calls
    assert "split" in calls
    assert len(data["segments"]) == 1

    # Fallback when mock analyzer only implements transcribe()
    class LegacyAnalyzer:
        def transcribe(self, _audio: np.ndarray) -> AsrResult:
            calls.append("legacy_transcribe")
            return AsrResult(
                language="en",
                language_probability=0.99,
                text="Fallback line.",
                words=[
                    {"w": "Fallback", "start": 0.0, "end": 0.4, "p": 0.9},
                    {"w": "line.", "start": 0.4, "end": 0.8, "p": 0.9},
                ],
                segments=[{"start": 0.0, "end": 0.8}],
            )

    data2, _ = subtitles.transcribe_video_to_whisper_json(
        tmp_path / "dummy.mp4", analyzer=LegacyAnalyzer(), quality="fast"
    )
    assert "legacy_transcribe" in calls
    assert len(data2["segments"]) == 1


def test_api_extract_subtitles_quality_param(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from toeic_grader.exams import subtitles

    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    client = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)

    monkeypatch.setattr(subtitles, "extract_embedded_vtt", lambda _p: (None, 10.0))
    seen_quality: list[str] = []

    def fake_tx(
        _path: Path, _analyzer: Any = None, quality: str = "standard"
    ) -> tuple[dict[str, Any], float]:
        seen_quality.append(quality)
        return {"segments": [{"start": 0.0, "end": 1.0, "text": "Hi.", "words": []}]}, 10.0

    monkeypatch.setattr(subtitles, "transcribe_video_to_whisper_json", fake_tx)

    # Default quality = standard
    r_def = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "whisper"},
    )
    assert r_def.status_code == 200, r_def.text
    assert seen_quality[-1] == "standard"

    # Explicit valid quality
    r_acc = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "whisper", "quality": "accurate"},
    )
    assert r_acc.status_code == 200, r_acc.text
    assert seen_quality[-1] == "accurate"

    # Invalid quality -> 400
    r_bad = client.post(
        "/api/dictation/extract-subtitles",
        files={"file": ("clip.mp4", b"fake", "video/mp4")},
        data={"mode": "whisper", "quality": "invalid"},
    )
    assert r_bad.status_code == 400, f"quality không hợp lệ phải trả 400, nhận {r_bad.status_code}"


def test_subtitles_security_regressions() -> None:
    import time
    import warnings

    from toeic_grader.exams import subtitles

    # ReDoS: decorative characters followed by non-matching token must finish quickly
    t0 = time.perf_counter()
    assert subtitles._is_hallucination_text("♪ " * 10000 + "x") is False
    elapsed = time.perf_counter() - t0
    assert elapsed < 0.5, f"_is_hallucination_text chậm bất thường: {elapsed:.3f}s"

    # Empty-channel 2D array (N, 0) must not emit RuntimeWarning or crash
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        empty_ch = subtitles.preprocess_dictation_audio(
            np.zeros((160, 0), dtype=np.float32), sr=16000
        )
    assert empty_ch.dtype == np.float32
    assert empty_ch.shape == (0,)

    # Huge finite float32 values (~1e38) must stay finite and not collapse to zero
    sr = 16000
    t = np.arange(sr, dtype=np.float32) / sr
    huge = (1e38 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)
    out_huge = subtitles.preprocess_dictation_audio(huge, sr=sr)
    assert out_huge.dtype == np.float32
    assert np.all(np.isfinite(out_huge))
    assert float(np.max(np.abs(out_huge))) > 0.0
    assert float(np.max(np.abs(out_huge))) <= 0.95 + 1e-5


def test_abbreviations_do_not_split_sentences() -> None:
    from toeic_grader.exams import subtitles

    for sentence in (
        "The U.S. economy grew.",
        "In the U.K. market.",
        "A Ph.D. candidate.",
        "She moved to Washington D.C. last year.",
        "He earned a B.A. and an M.S. degree.",
    ):
        tokens = sentence.split()
        words = [
            {"start": i * 0.3, "end": (i + 1) * 0.3, "word": tok, "probability": 0.95}
            for i, tok in enumerate(tokens)
        ]
        out = subtitles.split_whisper_sentences([{"start": 0.0, "end": 3.0, "words": words}])
        assert len(out) == 1, f"Tách sai câu '{sentence}': {out}"
        assert out[0]["text"] == sentence


def test_is_allowed_timedtext_url_rejects_edge_control_chars() -> None:
    from toeic_grader.exams import subtitles

    base = "https://www.youtube.com/api/timedtext?v=abc"
    assert subtitles.is_allowed_timedtext_url(base) is True
    for bad in (
        f"\n{base}",
        f"{base}\n",
        f"\r\n{base}",
        f"{base}\r\n",
        f"\t{base}",
        f"{base}\r",
        f"{base}\x00",
        f"\\{base}",
    ):
        assert subtitles.is_allowed_timedtext_url(bad) is False, f"Phải chặn {bad!r}"


def test_preprocess_dictation_audio_huge_float64_no_overflow_warning() -> None:
    import warnings

    from toeic_grader.exams import subtitles

    huge64 = np.array([1e100, -1e100, 0.5e100], dtype=np.float64)
    with warnings.catch_warnings():
        warnings.simplefilter("error", RuntimeWarning)
        out = subtitles.preprocess_dictation_audio(huge64, sr=16000)
    assert out.dtype == np.float32
    assert np.all(np.isfinite(out))
    assert float(np.max(np.abs(out))) <= 0.95 + 1e-5


def _words(tokens: list[str], start: float = 0.0, step: float = 0.25) -> list[dict[str, Any]]:
    return [
        {
            "start": round(start + i * step, 3),
            "end": round(start + (i + 1) * step, 3),
            "word": tok,
            "probability": 0.95,
        }
        for i, tok in enumerate(tokens)
    ]


def test_split_whisper_sentences_soft_max_and_natural_boundaries() -> None:
    from toeic_grader.exams import subtitles

    # 21-word ended sentence with max_words=20 stays intact (soft_max=24).
    s21 = _words([f"w{i}" for i in range(20)] + ["end."])
    out21 = subtitles.split_whisper_sentences(
        [{"start": 0.0, "end": 6.0, "words": s21}], max_words=20
    )
    assert [len(s["words"]) for s in out21] == [21]

    # 40 words = 18-word sentence + 22-word sentence -> kept as 18 and 22.
    s18 = _words([f"a{i}" for i in range(17)] + ["done."], start=0.0)
    s22 = _words([f"b{i}" for i in range(21)] + ["over."], start=4.6)
    out40 = subtitles.split_whisper_sentences(
        [{"start": 0.0, "end": 12.0, "words": s18 + s22}], max_words=20
    )
    assert [len(s["words"]) for s in out40] == [18, 22]

    # Hesitation lead-in stays attached across 1.0s pause, splits across 2.0s pause.
    lead_kept = _words(["Well,"], start=0.0) + _words(["let", "us", "begin."], start=1.25)
    assert len(subtitles.split_whisper_sentences([{"words": lead_kept}], pause_s=0.7)) == 1
    lead_split = _words(["Well,"], start=0.0) + _words(["let", "us", "begin."], start=2.25)
    assert len(subtitles.split_whisper_sentences([{"words": lead_split}], pause_s=0.7)) == 2

    # Comma/pause balanced split prefers the pause over a bare comma and splits over soft_max.
    toks = [f"w{i}" for i in range(28)]
    toks[9] = "w9,"
    toks[-1] = "end."
    ws = _words(toks, start=0.0, step=0.2)
    for w in ws[16:]:
        w["start"] = round(w["start"] + 0.4, 3)
        w["end"] = round(w["end"] + 0.4, 3)
    out_split = subtitles.split_whisper_sentences([{"words": ws}], max_words=20)
    assert [len(s["words"]) for s in out_split] == [16, 12]


def test_sentence_end_hallucination_counter_and_stuck_clock_times(tmp_path: Path) -> None:
    from toeic_grader.exams import subtitles

    assert subtitles._is_sentence_end("(e.g.", "foo") is False
    assert subtitles._is_sentence_end('"Dr.', "Smith") is False
    assert subtitles._is_sentence_end("1.", "First") is False
    assert subtitles._is_sentence_end("2024.", "Next") is True

    # Hallucination dropped between repeated lines must not reset repeat_count.
    segs = [
        {"start": 0.0, "end": 1.0, "text": "Yes.", "words": _words(["Yes."], 0.0)},
        {
            "start": 1.0,
            "end": 1.5,
            "no_speech_prob": 0.9,
            "text": "[Music]",
            "words": _words(["[Music]"], 1.0),
        },
        {
            "start": 1.5,
            "end": 2.0,
            "no_speech_prob": 0.5,
            "text": "Yes.",
            "words": _words(["Yes."], 1.5),
        },
    ]
    out = subtitles.split_whisper_sentences(segs)
    assert [s["text"] for s in out] == ["Yes."]

    # Stuck clock forms in both text and words.
    clock_in = [
        {
            "start": 0.0,
            "end": 1.0,
            "text": "Meet at 3?",
            "words": _words(["Meet", "at", "3?"], 0.0),
        },
        {
            "start": 1.2,
            "end": 2.0,
            "text": "30p.m.",
            "words": _words(["30p.m."], 1.2),
        },
    ]
    clock_out = subtitles.join_clock_times(clock_in)
    assert clock_out[0]["text"] == "Meet at 3:30p.m.?"
    assert [w["word"] for w in clock_out[0]["words"]] == ["Meet", "at", "3:30p.m.?"]

    clock_inline = [
        {
            "start": 0.0,
            "end": 2.0,
            "text": "At 4 30pm sharp.",
            "words": _words(["At", "4", "30pm", "sharp."], 0.0),
        }
    ]
    inline_out = subtitles.join_clock_times(clock_inline)
    assert inline_out[0]["text"] == "At 4:30pm sharp."
    assert [w["word"] for w in inline_out[0]["words"]] == ["At", "4:30pm", "sharp."]

    # transcribe_dictation keeps per-segment words and attaches 1-char punctuation tokens.
    seg = SimpleNamespace(
        start=0.0,
        end=1.5,
        text="Hello.",
        avg_logprob=-0.1,
        no_speech_prob=0.0,
        compression_ratio=1.0,
        words=[
            SimpleNamespace(word=" Hello", start=0.0, end=0.5, probability=0.95),
            SimpleNamespace(word=".", start=0.5, end=0.6, probability=0.99),
        ],
    )
    engine = _make_engine(tmp_path, _make_fake_model([], segs=[seg]))
    res = engine.transcribe_dictation(np.zeros(16000, dtype=np.float32))
    assert [w["w"] for w in res.words] == ["Hello."]
    assert [w["w"] for w in res.segments[0]["words"]] == ["Hello."]
