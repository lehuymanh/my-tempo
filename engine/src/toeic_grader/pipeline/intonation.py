"""Pitch evidence with librosa.pyin (SPEC §7.5, PLAN_PHASE_2 §2.5). Coarse indicators only."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from toeic_grader.config import IntonationConfig
from toeic_grader.pipeline.audio_io import SAMPLE_RATE
from toeic_grader.pipeline.text import ends_sentence
from toeic_grader.pipeline.words import Token

FRAME_LENGTH = 1024


@dataclass
class PitchTrack:
    times: np.ndarray  # seconds from window start
    f0: np.ndarray  # Hz, NaN where unvoiced

    @property
    def voiced(self) -> np.ndarray:
        return ~np.isnan(self.f0)


def pitch_track(
    x: np.ndarray, segments: list[tuple[float, float]], cfg: IntonationConfig
) -> PitchTrack:
    """Run pyin on each VAD speech segment only (faster, and no jumps across silences)."""
    import librosa  # heavy import (numba); only when needed

    hop = round(cfg.hop_ms / 1000 * SAMPLE_RATE)
    times: list[np.ndarray] = []
    f0s: list[np.ndarray] = []
    for start, end in segments:
        a, b = int(start * SAMPLE_RATE), int(end * SAMPLE_RATE)
        seg = x[a:b]
        if len(seg) < FRAME_LENGTH:
            continue
        f0, _, _ = librosa.pyin(
            seg.astype(np.float32),
            fmin=cfg.fmin_hz,
            fmax=cfg.fmax_hz,
            sr=SAMPLE_RATE,
            frame_length=FRAME_LENGTH,
            hop_length=hop,
            resolution=cfg.resolution,
            center=True,
        )
        times.append(start + np.arange(len(f0)) * hop / SAMPLE_RATE)
        f0s.append(f0)
    if not times:
        return PitchTrack(np.zeros(0), np.zeros(0))
    return PitchTrack(np.concatenate(times), np.concatenate(f0s))


def _semitones(track: PitchTrack) -> tuple[np.ndarray, float | None]:
    v = track.voiced
    if v.sum() < 5:
        return np.full(len(track.f0), np.nan), None
    median = float(np.median(track.f0[v]))
    return 12 * np.log2(track.f0 / median), median


def _range(st: np.ndarray) -> float | None:
    v = st[~np.isnan(st)]
    if len(v) < 5:
        return None
    return round(float(np.percentile(v, 90) - np.percentile(v, 10)), 2)


def final_contour(
    times: np.ndarray, st: np.ndarray, end_s: float, cfg: IntonationConfig
) -> dict[str, Any]:
    """Linear-regression slope over the last voiced `final_window_ms` before `end_s`."""
    win = cfg.final_window_ms / 1000
    sel = (times >= end_s - win - 0.05) & (times <= end_s + 0.05) & ~np.isnan(st)
    if sel.sum() < 5:
        return {"final_slope_st_per_s": None, "final_contour": "unknown"}
    slope = float(np.polyfit(times[sel], st[sel], 1)[0])
    level = cfg.slope_level_st_per_s
    label = "rising" if slope > level else "falling" if slope < -level else "level"
    return {"final_slope_st_per_s": round(slope, 2), "final_contour": label}


def split_sentences(
    tokens: list[Token], raw_words: list[dict[str, Any]], long_pause_s: float
) -> list[list[Token]]:
    sentences: list[list[Token]] = []
    cur: list[Token] = []
    for i, t in enumerate(tokens):
        cur.append(t)
        last_of_word = i + 1 >= len(tokens) or tokens[i + 1].word_index != t.word_index
        gap = tokens[i + 1].start - t.end if i + 1 < len(tokens) else 0.0
        if last_of_word and (
            ends_sentence(str(raw_words[t.word_index]["w"])) or gap >= long_pause_s
        ):
            sentences.append(cur)
            cur = []
    if cur:
        sentences.append(cur)
    return sentences


def intonation_evidence(
    track: PitchTrack,
    tokens: list[Token],
    raw_words: list[dict[str, Any]],
    cfg: IntonationConfig,
    long_pause_s: float,
) -> tuple[dict[str, Any], np.ndarray]:
    st, median = _semitones(track)
    overall = _range(st)
    sentences = []
    for sent in split_sentences([t for t in tokens if not t.is_filler], raw_words, long_pause_s):
        a, b = sent[0].start, sent[-1].end
        sel = (track.times >= a) & (track.times <= b)
        sentences.append(
            {
                "start": a,
                "end": b,
                "text": " ".join(t.text for t in sent),
                "range_st_p10_p90": _range(st[sel]),
                **final_contour(track.times, st, b, cfg),
            }
        )
    voiced_ratio = float(track.voiced.mean()) if len(track.f0) else 0.0
    ev = {
        "f0_median_hz": round(median, 1) if median else None,
        "voiced_frame_ratio": round(voiced_ratio, 3),
        "pitch_range_st_p10_p90": overall,
        "possible_monotone": overall is not None and overall < cfg.monotone_range_st,
        "sentences": sentences,
    }
    return ev, st


def read_aloud_prosody(
    ref_breaks: list[int],
    punct_breaks: list[int],
    observed_breaks: list[int],
    list_item_ends: list[tuple[str, float | None]],
    times: np.ndarray,
    st: np.ndarray,
    cfg: IntonationConfig,
) -> dict[str, Any]:
    """Compare observed phrase breaks with the annotated ones; check 3-item list intonation.

    Breaks are 1-based reference word positions after which a pause is expected/observed.
    `list_item_ends` gives each list item's text and the end time of its last word (None if
    the item was not matched in the transcript).
    """
    expected = set(ref_breaks) | set(punct_breaks)
    observed = set(observed_breaks)
    hit = expected & observed
    out: dict[str, Any] = {
        "expected_breaks": sorted(expected),
        "observed_breaks": sorted(observed),
        "break_precision": round(len(hit) / len(observed), 3) if observed else None,
        "break_recall": round(len(hit) / len(expected), 3) if expected else None,
        "missed_breaks": sorted(expected - observed),
        "unexpected_breaks": sorted(observed - expected),
    }
    if list_item_ends:
        items = []
        for i, (text, end) in enumerate(list_item_ends):
            want = "falling" if i == len(list_item_ends) - 1 else "rising"
            got = (
                final_contour(times, st, end, cfg)["final_contour"]
                if end is not None
                else "not_found"
            )
            items.append({"item": text, "expected": want, "observed": got})
        out["list_intonation"] = items
    return out
