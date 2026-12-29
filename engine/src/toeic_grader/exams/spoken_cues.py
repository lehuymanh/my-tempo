"""Spoken directions of an exam video ("Begin speaking now"), used where beeps are missing."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np

SAMPLE_RATE = 16000
PART_S = 300.0  # heard at a time, so that other work can use the speech model in between
OVERLAP_S = 5.0  # each part repeats this much, so that no phrase is cut
SAME_CUE_S = 2.0

Hear = Callable[[np.ndarray], list[dict[str, Any]]]


@dataclass(frozen=True)
class Cue:
    kind: str  # "prep", "resp" or "" ("begin reading now": Q1-2 or the information of Q8)
    at: float  # end of the phrase


def _kind(said: list[str]) -> str | None:
    """Kind of the command in the words after "begin"; None when it is not one."""
    if not said or "now" not in said[1:4]:
        return None
    if said[0] == "reading":
        return "resp" if said[1] == "aloud" else ""
    if said[0] == "preparing":
        return "prep"
    return "resp" if said[0] in ("speaking", "responding", "answering", "recording") else None


def find_cues(words: list[dict[str, Any]]) -> list[Cue]:
    """The commands that start a preparation or an answer, from words with times."""
    said = [re.sub(r"[^a-z]", "", str(w["w"]).lower()) for w in words]
    cues: list[Cue] = []
    for i, word in enumerate(said):
        kind = _kind(said[i + 1 : i + 5]) if word in ("begin", "start") else None
        if kind is None:
            continue
        at = float(words[said.index("now", i)]["end"])
        if not (cues and cues[-1].kind == kind and at - cues[-1].at < SAME_CUE_S):
            cues.append(Cue(kind, at))
    return cues


def listen_in_parts(
    audio: np.ndarray, hear: Hear, stop: Callable[[], bool] = lambda: False, part_s: float = PART_S
) -> list[dict[str, Any]]:
    """Words of a long soundtrack, heard part by part; parts meet in the middle of the overlap."""
    total = len(audio) / SAMPLE_RATE
    out: list[dict[str, Any]] = []
    t0 = 0.0
    while t0 < total and not stop():
        t1 = min(total, t0 + part_s)
        lo = t0 + OVERLAP_S / 2 if t0 > 0 else 0.0
        hi = t1 - OVERLAP_S / 2 if t1 < total else total + 1.0
        for w in hear(audio[round(t0 * SAMPLE_RATE) : round(t1 * SAMPLE_RATE)]):
            start, end = float(w["start"]) + t0, float(w["end"]) + t0
            if lo <= start < hi:
                out.append({"w": w["w"], "start": start, "end": end})
        if t1 >= total:
            break
        t0 = t1 - OVERLAP_S
    return out
