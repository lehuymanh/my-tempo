"""Voice activity (webrtcvad) and the timing evidence derived from it."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import webrtcvad

from toeic_grader.config import VadConfig
from toeic_grader.pipeline.audio_io import SAMPLE_RATE


@dataclass
class VadResult:
    frame_s: float
    mask: np.ndarray  # bool per frame, after smoothing
    segments: list[tuple[float, float]]  # speech segments, seconds from window start

    @property
    def speech_s(self) -> float:
        return float(sum(e - s for s, e in self.segments))


def _to_pcm16(x: np.ndarray) -> bytes:
    return (np.clip(x, -1.0, 1.0) * 32767.0).astype("<i2").tobytes()


def _runs(mask: np.ndarray, value: bool) -> list[tuple[int, int]]:
    runs: list[tuple[int, int]] = []
    start = None
    for i, v in enumerate(mask):
        if bool(v) == value and start is None:
            start = i
        elif bool(v) != value and start is not None:
            runs.append((start, i))
            start = None
    if start is not None:
        runs.append((start, len(mask)))
    return runs


def run_vad(x: np.ndarray, cfg: VadConfig, offset_s: float = 0.0) -> VadResult:
    """Classify 10/20/30 ms frames, then fill short gaps and drop short blips.

    `offset_s` skips the start of the window (leaked beep tail); returned times still count
    from the window start.
    """
    vad = webrtcvad.Vad(cfg.aggressiveness)
    frame = SAMPLE_RATE * cfg.frame_ms // 1000
    frame_s = cfg.frame_ms / 1000
    skip = round(offset_s / frame_s)
    pcm = _to_pcm16(x)
    n = len(x) // frame
    mask = np.zeros(n, dtype=bool)
    for i in range(skip, n):
        chunk = pcm[i * frame * 2 : (i + 1) * frame * 2]
        mask[i] = vad.is_speech(chunk, SAMPLE_RATE)
    min_sil = max(1, round(cfg.min_silence_ms / cfg.frame_ms))
    for s, e in _runs(mask, False):
        if s > 0 and e < n and e - s < min_sil:
            mask[s:e] = True
    min_sp = max(1, round(cfg.min_speech_ms / cfg.frame_ms))
    for s, e in _runs(mask, True):
        if e - s < min_sp:
            mask[s:e] = False
    segments = [(round(s * frame_s, 3), round(e * frame_s, 3)) for s, e in _runs(mask, True)]
    return VadResult(frame_s, mask, segments)


VOICED_FLATNESS = 0.15  # spectral flatness 100-4000 Hz: voices measured <= 0.01, noise 0.37-0.57
MIN_VOICED_FRAMES = 3


def has_voice(x: np.ndarray, cfg: VadConfig) -> bool:
    """Is somebody speaking at all? webrtcvad calls steady noise speech, so a few of its speech
    frames must also have the harmonic spectrum of a vowel."""
    frame = SAMPLE_RATE * cfg.frame_ms // 1000
    mask = run_vad(x, cfg).mask
    frames = x[: len(mask) * frame].reshape(len(mask), frame)[mask]
    if len(frames) < MIN_VOICED_FRAMES:
        return False
    power = np.abs(np.fft.rfft(frames * np.hanning(frame), axis=1)) ** 2 + 1e-12
    freqs = np.fft.rfftfreq(frame, 1 / SAMPLE_RATE)
    band = power[:, (freqs >= 100) & (freqs <= 4000)]
    flatness = np.exp(np.log(band).mean(axis=1)) / band.mean(axis=1)
    return int(np.sum(flatness < VOICED_FLATNESS)) >= MIN_VOICED_FRAMES


def timing_evidence(vad: VadResult, resp_s: float, offset_s: float) -> dict[str, object]:
    """Latency after the beep, used share of the window, and the list of silences."""
    if not vad.segments:
        return {
            "response_latency_s": None,
            "speech_start_s": None,
            "speech_end_s": None,
            "used_ratio": 0.0,
            "speech_s": 0.0,
            "silences": [],
        }
    start = vad.segments[0][0]
    end = vad.segments[-1][1]
    silences = [
        {"start": a_end, "end": b_start, "dur": round(b_start - a_end, 3)}
        for (_, a_end), (b_start, _) in zip(vad.segments, vad.segments[1:], strict=False)
    ]
    return {
        "response_latency_s": round(max(0.0, start - offset_s), 3),
        "speech_start_s": start,
        "speech_end_s": end,
        "used_ratio": round(min(1.0, end / resp_s), 3) if resp_s > 0 else None,
        "speech_s": round(vad.speech_s, 3),
        "silences": silences,
    }


def overrun_from_tail(tail: np.ndarray, cfg: VadConfig, min_overrun_s: float) -> float:
    """Seconds of speech after time-up (VAD on the grace recording). Never transcribed."""
    if len(tail) == 0:
        return 0.0
    res = run_vad(tail, cfg)
    if not res.segments:
        return 0.0
    last = res.segments[-1][1]
    return round(last, 2) if res.speech_s >= min_overrun_s else 0.0
