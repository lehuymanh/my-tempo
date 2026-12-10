"""Inspect uploaded WAV files and run a coarse energy check on the post-window tail."""

from __future__ import annotations

import io
import math
import wave
from array import array
from dataclasses import dataclass

EXPECTED_RATE = 16_000
EXPECTED_CHANNELS = 1
EXPECTED_SAMPLE_WIDTH = 2  # bytes, PCM 16-bit

FRAME_S = 0.02
# Overrun detection is a coarse energy check; Phase 2 replaces it with VAD.
SILENCE_FLOOR_DBFS = -45.0
# Never require more than this to call a frame "voice", even if the main file is loud
# throughout (a speaker who never pauses would otherwise hide any overtime).
VOICE_CEILING_DBFS = -30.0
NOISE_MARGIN_DB = 12.0
FLOOR_PERCENTILE = 10


class WavError(ValueError):
    """Raised for files that are not 16 kHz mono 16-bit PCM WAV."""


@dataclass(frozen=True)
class WavInfo:
    sample_rate: int
    channels: int
    sample_width: int
    n_samples: int

    @property
    def duration_s(self) -> float:
        return self.n_samples / self.sample_rate


def read_wav(data: bytes) -> tuple[WavInfo, array]:
    try:
        with wave.open(io.BytesIO(data), "rb") as wf:
            info = WavInfo(wf.getframerate(), wf.getnchannels(), wf.getsampwidth(), wf.getnframes())
            frames = wf.readframes(info.n_samples)
    except (wave.Error, EOFError) as exc:
        raise WavError(f"không phải file WAV hợp lệ: {exc}") from exc
    if (info.sample_rate, info.channels, info.sample_width) != (
        EXPECTED_RATE,
        EXPECTED_CHANNELS,
        EXPECTED_SAMPLE_WIDTH,
    ):
        raise WavError(
            f"cần WAV 16 kHz mono 16-bit, nhận {info.sample_rate} Hz, {info.channels} kênh, "
            f"{info.sample_width * 8}-bit"
        )
    if len(frames) % EXPECTED_SAMPLE_WIDTH:
        raise WavError("file WAV bị cắt cụt giữa một mẫu âm thanh")
    samples = array("h")
    samples.frombytes(frames)
    return info, samples


def frame_dbfs(samples: array, rate: int = EXPECTED_RATE) -> list[float]:
    """RMS level in dBFS for consecutive 20 ms frames."""
    size = max(1, int(rate * FRAME_S))
    levels: list[float] = []
    for start in range(0, len(samples) - size + 1, size):
        chunk = samples[start : start + size]
        rms = math.sqrt(sum(s * s for s in chunk) / size)
        levels.append(20 * math.log10(rms / 32768) if rms > 0 else -120.0)
    return levels


def _percentile(values: list[float], pct: float) -> float:
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, round(pct / 100 * (len(ordered) - 1))))
    return ordered[idx]


def estimate_overrun_s(main: array, tail: array, min_overrun_s: float) -> float:
    """Seconds of voice-like energy in the tail recorded after the window closed.

    Threshold: the main recording's 10th-percentile frame level + 12 dB (an estimate of the room
    noise floor plus margin), clamped to [-45, -30] dBFS. Returns 0.0 below `min_overrun_s`.
    This is a rough indicator only; `measurement_limits` in Phase 2 must say so.
    """
    tail_levels = frame_dbfs(tail)
    if not tail_levels:
        return 0.0
    main_levels = frame_dbfs(main)
    floor = _percentile(main_levels, FLOOR_PERCENTILE) if main_levels else -120.0
    threshold = min(VOICE_CEILING_DBFS, max(SILENCE_FLOOR_DBFS, floor + NOISE_MARGIN_DB))
    last_active = -1
    for idx, level in enumerate(tail_levels):
        if level > threshold:
            last_active = idx
    overrun = (last_active + 1) * FRAME_S
    return round(overrun, 2) if overrun >= min_overrun_s else 0.0
