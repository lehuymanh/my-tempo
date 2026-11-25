from pathlib import Path

import numpy as np
import pytest

from audio_synth import silence, tone, voice_like, write_wav
from toeic_grader.config import SignalConfig, VadConfig
from toeic_grader.pipeline.audio_io import (
    AudioError,
    detect_beep_tail,
    highpass,
    load_wav,
)
from toeic_grader.pipeline.signal import count_capture_glitches, signal_quality
from toeic_grader.pipeline.vad import overrun_from_tail, run_vad, timing_evidence


def test_load_wav_roundtrip(tmp_path: Path) -> None:
    x = tone(440, 0.5)
    write_wav(tmp_path / "a.wav", x)
    y = load_wav(tmp_path / "a.wav")
    assert y.dtype == np.float32 and len(y) == len(x)
    assert np.max(np.abs(y - x)) < 1e-3


def test_load_wav_rejects_wrong_rate(tmp_path: Path) -> None:
    write_wav(tmp_path / "b.wav", tone(440, 0.2), sr=44100)
    with pytest.raises(AudioError):
        load_wav(tmp_path / "b.wav")


def test_highpass_removes_rumble_keeps_voice() -> None:
    rumble = highpass(tone(30, 1.0), 80)
    voice = highpass(tone(300, 1.0), 80)
    assert np.std(rumble[1000:-1000]) < 0.05 * 0.3
    assert np.std(voice[1000:-1000]) > 0.9 * 0.3 / np.sqrt(2)


def test_detect_beep_tail() -> None:
    x = np.concatenate([tone(1000, 0.25), silence(0.3), voice_like(1.0)])
    assert detect_beep_tail(x, 0.5) == pytest.approx(0.25, abs=0.02)
    assert detect_beep_tail(np.concatenate([silence(0.3), voice_like(1.0)]), 0.5) == 0.0
    # A 1 kHz tone later than the search window is not a beep tail.
    assert detect_beep_tail(np.concatenate([silence(0.6), tone(1000, 0.3)]), 0.5) == 0.0


def test_vad_segments_and_timing() -> None:
    x = np.concatenate([silence(1.0), voice_like(2.0), silence(1.2), voice_like(1.5), silence(0.5)])
    res = run_vad(x, VadConfig())
    assert len(res.segments) == 2
    (s1, e1), (s2, e2) = res.segments
    assert s1 == pytest.approx(1.0, abs=0.15) and e1 == pytest.approx(3.0, abs=0.15)
    assert s2 == pytest.approx(4.2, abs=0.15) and e2 == pytest.approx(5.7, abs=0.15)
    ev = timing_evidence(res, resp_s=6.2, offset_s=0.0)
    assert ev["response_latency_s"] == pytest.approx(1.0, abs=0.15)
    assert len(ev["silences"]) == 1  # type: ignore[arg-type]
    assert ev["silences"][0]["dur"] == pytest.approx(1.2, abs=0.2)  # type: ignore[index]


def test_vad_offset_skips_beep() -> None:
    x = np.concatenate([tone(1000, 0.3, amp=0.5), silence(0.7), voice_like(1.0)])
    res = run_vad(x, VadConfig(), offset_s=0.3)
    assert res.segments and res.segments[0][0] >= 0.9


def test_timing_without_speech() -> None:
    res = run_vad(silence(2.0), VadConfig())
    ev = timing_evidence(res, 2.0, 0.0)
    assert ev["response_latency_s"] is None and ev["used_ratio"] == 0.0


def test_overrun_from_tail() -> None:
    cfg = VadConfig()
    assert overrun_from_tail(np.concatenate([voice_like(0.8), silence(1.2)]), cfg, 0.3) > 0.6
    assert overrun_from_tail(silence(2.0), cfg, 0.3) == 0.0


def test_signal_quality_flags() -> None:
    cfg = SignalConfig()
    clean = np.concatenate([silence(0.5), voice_like(3.0), silence(0.5)])
    m, flags = signal_quality(clean, run_vad(clean, VadConfig()), cfg, 0.0)
    assert flags == []
    assert m["snr_est_db"] is not None and m["snr_est_db"] > 30  # type: ignore[operator]

    quiet = clean * 0.003
    _, flags = signal_quality(quiet, run_vad(quiet * 300, VadConfig()), cfg, 0.0)
    assert "too_quiet" in flags

    clipped = np.clip(clean * 10, -1, 1)
    _, flags = signal_quality(clipped, run_vad(clipped, VadConfig()), cfg, 0.0)
    assert "clipping" in flags

    empty = silence(3.0)
    _, flags = signal_quality(empty, run_vad(empty, VadConfig()), cfg, 0.0)
    assert "no_speech" in flags


def test_capture_glitch_detector() -> None:
    clean = voice_like(4.0)
    assert count_capture_glitches(clean) == 0
    # Drop 10 ms frames repeatedly: splices land on one phase of the 160-sample grid.
    frames = clean[: len(clean) // 160 * 160].reshape(-1, 160)
    keep = [i for i in range(len(frames)) if i % 7 != 3]
    glitchy = frames[keep].reshape(-1)
    assert count_capture_glitches(glitchy) >= 5
