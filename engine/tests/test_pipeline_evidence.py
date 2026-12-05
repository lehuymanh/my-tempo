import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from audio_synth import silence, tone, voice_like, write_wav
from toeic_grader.config import AppConfig, IntonationConfig
from toeic_grader.pipeline.asr import AsrResult
from toeic_grader.pipeline.evidence import METRIC_DEFINITIONS, analyze_answer, validate_evidence
from toeic_grader.pipeline.intonation import final_contour, pitch_track


def test_pitch_track_and_contours() -> None:
    cfg = IntonationConfig()
    rising = voice_like(1.0, f0=150, glide_st=10)
    falling = voice_like(1.0, f0=150, glide_st=-10)
    x = np.concatenate([rising, silence(0.5), falling])
    track = pitch_track(x, [(0.0, 1.0), (1.5, 2.5)], cfg)
    v = track.voiced
    assert v.mean() > 0.7
    assert np.nanmedian(track.f0[track.times < 1.0]) == pytest.approx(150 * 2 ** (5 / 12), rel=0.1)
    st = 12 * np.log2(track.f0 / np.nanmedian(track.f0))
    assert final_contour(track.times, st, 1.0, cfg)["final_contour"] == "rising"
    assert final_contour(track.times, st, 2.5, cfg)["final_contour"] == "falling"


def fake_transcriber(words: list[tuple[str, float, float]], language: str = "en"):
    def run(audio: np.ndarray) -> AsrResult:
        # times are relative to the trimmed audio, like real ASR output
        return AsrResult(
            language=language,
            language_probability=0.97,
            text=" ".join(w for w, _, _ in words),
            words=[{"w": w, "start": s, "end": e, "p": 0.9} for w, s, e in words],
            segments=[
                {
                    "start": 0.0,
                    "end": words[-1][2],
                    "avg_logprob": -0.2,
                    "no_speech_prob": 0.01,
                    "compression_ratio": 1.3,
                }
            ],
        )

    return run


def _numeric_keys(obj: Any, out: set[str], skip: frozenset[str]) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in skip:
                continue
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                out.add(k)
            _numeric_keys(v, out, skip)
    elif isinstance(obj, list):
        for v in obj:
            _numeric_keys(v, out, skip)


def test_read_aloud_evidence_end_to_end(tmp_path: Path) -> None:
    cfg = AppConfig()
    # 0.25 s beep tail, 0.75 s silence, speech 1.0-3.0, pause, speech 3.6-5.0, silence to 6 s
    audio = np.concatenate(
        [
            tone(1000, 0.25, amp=0.4),
            silence(0.75),
            voice_like(2.0, glide_st=-3),
            silence(0.6),
            voice_like(1.4, seed=2, glide_st=-3),
            silence(1.0),
        ]
    )
    wav = tmp_path / "audio" / "q1.wav"
    write_wav(wav, audio)
    tail = tmp_path / "audio" / "q1_tail.wav"
    write_wav(tail, np.concatenate([voice_like(0.7, seed=3), silence(1.3)]))
    item = {
        "q": 1,
        "task": "read_aloud",
        "prep_s": 45,
        "resp_s": 6,
        "reference_text": "Welcome to the library. Please enjoy your visit.",
        "annotations": {"phrase_breaks": [4], "list_items": []},
    }
    # words relative to the trimmed audio (offset 0.25 s is added back by the pipeline)
    words = [
        ("Welcome", 0.75, 1.2),
        ("to", 1.2, 1.4),
        ("the", 1.4, 1.6),
        ("library.", 1.6, 2.75),
        ("Please", 3.35, 3.7),
        ("enjoy", 3.7, 4.1),
        ("your", 4.1, 4.3),
        ("visit.", 4.3, 4.75),
    ]
    ev = analyze_answer(
        session_id="s1",
        item=item,
        mode="pack",
        wav_path=wav,
        tail_path=tail,
        cfg=cfg,
        transcribe=fake_transcriber(words),
    )
    assert validate_evidence(ev) == []
    assert ev["audio"]["beep_tail_s"] == pytest.approx(0.25, abs=0.02)
    assert "beep_tail_trimmed" in ev["flags"] and "overrun" in ev["flags"]
    assert ev["timing"]["response_latency_s"] == pytest.approx(0.75, abs=0.1)
    assert ev["asr"]["words"][0]["start"] == pytest.approx(1.0)
    assert ev["pronunciation"]["match_rate"] == 1.0
    ra = ev["intonation"]["read_aloud"]
    assert 4 in ra["observed_breaks"] and ra["break_recall"] == 1.0
    # every numeric metric in the evidence has a definition
    keys: set[str] = set()
    _numeric_keys(
        ev,
        keys,
        frozenset(
            {"config", "tools", "stage_seconds", "metric_definitions", "token_error_counts", "q"}
        ),
    )
    missing = keys - METRIC_DEFINITIONS.keys()
    assert not missing, f"metrics without definition: {sorted(missing)}"
    json.dumps(ev)  # serialisable


def test_no_speech_skips_asr(tmp_path: Path) -> None:
    wav = tmp_path / "q5.wav"
    write_wav(wav, silence(15.0))
    called = []

    def never(audio: np.ndarray) -> AsrResult:
        called.append(1)
        raise AssertionError("ASR must not run on silence")

    item = {"q": 5, "task": "respond_questions", "prep_s": 3, "resp_s": 15, "question_text": "?"}
    ev = analyze_answer(
        session_id="s1",
        item=item,
        mode="pack",
        wav_path=wav,
        tail_path=None,
        cfg=AppConfig(),
        transcribe=never,
    )
    assert ev["status"] == "no_speech" and ev["asr"] is None and not called
    assert validate_evidence(ev) == []


def test_non_english_flag(tmp_path: Path) -> None:
    wav = tmp_path / "q11.wav"
    write_wav(wav, np.concatenate([silence(0.5), voice_like(3.0), silence(0.5)]))
    item = {"q": 11, "task": "express_opinion", "prep_s": 45, "resp_s": 4, "question_text": "?"}
    ev = analyze_answer(
        session_id="s1",
        item=item,
        mode="pack",
        wav_path=wav,
        tail_path=None,
        cfg=AppConfig(),
        transcribe=fake_transcriber([("xin", 0.5, 1.0), ("chào", 1.0, 2.0)], "vi"),
    )
    assert "non_english_suspected" in ev["flags"]
    assert validate_evidence(ev) == []
