"""Synthetic test signals (numpy only): tones, voice-like buzz, silence, WAV writing."""

from __future__ import annotations

import wave
from pathlib import Path

import numpy as np

SR = 16000


def tone(freq: float, dur: float, amp: float = 0.3) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    return (amp * np.sin(2 * np.pi * freq * t)).astype(np.float32)


def voice_like(
    dur: float, amp: float = 0.3, seed: int = 0, f0: float = 140.0, glide_st: float = 0.0
) -> np.ndarray:
    """Harmonic buzz with a wobbling pitch (webrtcvad calls it speech).

    `glide_st` adds a linear pitch glide over the whole segment, in semitones.
    """
    rng = np.random.default_rng(seed)
    t = np.arange(int(dur * SR)) / SR
    pitch = f0 * (1 + 0.04 * np.sin(2 * np.pi * 3 * t)) * 2 ** (glide_st * t / dur / 12)
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    x = sum(np.sin(k * phase) / k for k in range(1, 12))
    x = x * (0.6 + 0.4 * np.sin(2 * np.pi * 4 * t) ** 2)
    x = x + 0.01 * rng.standard_normal(len(t))
    return (amp * x / np.max(np.abs(x))).astype(np.float32)


def silence(dur: float, amp: float = 0.001, seed: int = 1) -> np.ndarray:
    rng = np.random.default_rng(seed)
    return (amp * rng.standard_normal(int(dur * SR))).astype(np.float32)


def write_wav(path: Path, x: np.ndarray, sr: int = SR) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def to_wav_bytes(x: np.ndarray, sr: int = SR) -> bytes:
    import io

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()
