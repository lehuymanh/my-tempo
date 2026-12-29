"""Stage 0: signal quality and capture-glitch detection."""

from __future__ import annotations

import numpy as np

from toeic_grader.config import SignalConfig
from toeic_grader.pipeline.audio_io import SAMPLE_RATE
from toeic_grader.pipeline.vad import VadResult


def _db(power: float) -> float:
    return round(10 * float(np.log10(max(power, 1e-12))), 2)


def signal_quality(
    x: np.ndarray,
    vad: VadResult,
    cfg: SignalConfig,
    offset_s: float,
    raw: np.ndarray | None = None,
) -> tuple[dict[str, object], list[str]]:
    """Levels on the high-passed signal `x`; clipping and glitches on the unfiltered `raw`."""
    raw = x if raw is None else raw
    frame = round(vad.frame_s * SAMPLE_RATE)
    n = min(len(vad.mask), len(x) // frame)
    frames = x[: n * frame].reshape(n, frame).astype(np.float64) if n else np.zeros((0, 1))
    power = np.mean(frames * frames, axis=1) if n else np.zeros(0)
    skip = round(offset_s / vad.frame_s)
    analysable = np.arange(n) >= skip
    speech = vad.mask[:n] & analysable
    silence = (~vad.mask[:n]) & analysable
    speech_level = _db(float(np.mean(power[speech]))) if speech.any() else None
    # Median, not mean: VAD "silence" frames still hold breaths and word tails, which would
    # dominate a mean and hide the real background level.
    # No silent frame at all: steady noise that VAD takes for speech, or a short non-stop answer.
    # Speech dips between syllables, steady noise does not, so the quietest tenth tells them apart.
    if silence.any():
        noise_floor = _db(float(np.median(power[silence])))
    elif speech.any():
        noise_floor = _db(float(np.percentile(power[speech], 10)))
    else:
        noise_floor = None
    snr = (
        round(speech_level - noise_floor, 2)
        if speech_level is not None and noise_floor is not None
        else None
    )
    clipping = float(np.mean(np.abs(raw) >= 0.999)) if len(raw) else 0.0
    duration = len(x) / SAMPLE_RATE
    metrics: dict[str, object] = {
        "duration_s": round(duration, 3),
        "rms_dbfs": _db(float(np.mean(x.astype(np.float64) ** 2))) if len(x) else None,
        "speech_level_dbfs": speech_level,
        "noise_floor_dbfs": noise_floor,
        "snr_est_db": snr,
        "clipping_ratio": round(clipping, 6),
        "speech_ratio": round(vad.speech_s / duration, 3) if duration else 0.0,
        "capture_glitches": count_capture_glitches(raw),
    }
    flags: list[str] = []
    clear = (
        speech_level is not None
        and speech_level >= cfg.too_quiet_dbfs
        and snr is not None
        and snr >= cfg.noisy_snr_db
    )
    if vad.speech_s < (cfg.min_clear_speech_s if clear else cfg.min_speech_s):
        flags.append("no_speech")
    if speech_level is not None and speech_level < cfg.too_quiet_dbfs:
        flags.append("too_quiet")
    if clipping > cfg.clipping_ratio:
        flags.append("clipping")
    if snr is not None and snr < cfg.noisy_snr_db:
        flags.append("noisy")
    if int(metrics["capture_glitches"]) >= 5:  # type: ignore[call-overload]
        flags.append("capture_glitch")
    return metrics, flags


def count_capture_glitches(x: np.ndarray, period: int = 160) -> int:
    """Count sample jumps that line up on one phase of a 10 ms (160-sample) grid.

    When the browser's input FIFO drops or repeats 10 ms capture frames, the splices land at
    a fixed offset modulo 160 samples. Random clicks spread over all offsets; we return the
    excess on the most common offset (0 for a clean recording).
    """
    if len(x) < 2 * period:
        return 0
    d = np.abs(np.diff(x.astype(np.float64)))
    win = 256
    n = len(d) // win
    if n == 0:
        return 0
    blocks = d[: n * win].reshape(n, win)
    scale = np.median(blocks, axis=1, keepdims=True) + 1.0 / 32768
    hits = (blocks > 12 * scale) & (blocks > 400 / 32768)
    idx = np.nonzero(hits.reshape(-1))[0] + 1
    if len(idx) < 5:
        return 0
    counts = np.bincount(idx % period, minlength=period)
    expected = len(idx) / period
    top = int(counts.max())
    return max(0, round(top - expected * 3)) if top >= 5 else 0
