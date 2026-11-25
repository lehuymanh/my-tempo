"""Read recordings, high-pass filter, and detect a leaked beep tail."""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfiltfilt

SAMPLE_RATE = 16000


class AudioError(Exception):
    pass


def load_wav(path: Path) -> np.ndarray:
    """16-bit mono 16 kHz WAV -> float32 in [-1, 1]."""
    with wave.open(str(path), "rb") as wf:
        if wf.getnchannels() != 1 or wf.getsampwidth() != 2 or wf.getframerate() != SAMPLE_RATE:
            raise AudioError(f"{path.name}: cần WAV 16 kHz, mono, 16-bit")
        raw = wf.readframes(wf.getnframes())
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0


def highpass(x: np.ndarray, cutoff_hz: float, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Zero-phase 2nd-order Butterworth high-pass (the only filter SPEC §7.1 allows)."""
    if cutoff_hz <= 0 or len(x) < 32:
        return x
    sos = butter(2, cutoff_hz, btype="highpass", fs=sr, output="sos")
    return sosfiltfilt(sos, x).astype(np.float32)


def _goertzel_ratio(seg: np.ndarray, freq: float, sr: int) -> float:
    """Share of the segment's energy at `freq` (about 1.0 for a pure tone)."""
    n = len(seg)
    energy = float(np.dot(seg, seg))
    if n == 0 or energy <= 1e-12:
        return 0.0
    k = 2.0 * np.cos(2.0 * np.pi * freq / sr)
    s1 = s2 = 0.0
    for v in seg.astype(np.float64):
        s1, s2 = v + k * s1 - s2, s1
    power = s1 * s1 + s2 * s2 - k * s1 * s2
    return float(power / (energy * n / 2.0))


def detect_beep_tail(
    x: np.ndarray, search_s: float, sr: int = SAMPLE_RATE, freq: float = 1000.0
) -> float:
    """Seconds of leaked 1 kHz beep at the start of the window (0.0 if none).

    The exam beep is a 1 kHz tone; speaker-to-mic latency can leak its last ~0.2-0.35 s into
    the recording (found in the Phase 1 real-mic acceptance run).
    """
    frame = int(0.01 * sr)
    limit = min(len(x), int(search_s * sr))
    end_frame = 0
    for i, start in enumerate(range(0, limit - frame + 1, frame)):
        seg = x[start : start + frame]
        rms = float(np.sqrt(np.mean(seg * seg)))
        if rms > 10 ** (-60 / 20) and _goertzel_ratio(seg, freq, sr) > 0.3:
            end_frame = i + 1
        elif i - end_frame >= 3:
            break  # three tone-free frames in a row: the tail is over
    return round(end_frame * frame / sr, 2)


def frame_rms_db(x: np.ndarray, frame: int) -> np.ndarray:
    n = len(x) // frame
    if n == 0:
        return np.zeros(0, dtype=np.float32)
    frames = x[: n * frame].reshape(n, frame).astype(np.float64)
    rms = np.sqrt(np.mean(frames * frames, axis=1))
    return (20 * np.log10(np.maximum(rms, 1e-9))).astype(np.float32)
