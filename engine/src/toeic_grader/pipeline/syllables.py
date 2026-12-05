"""Syllable counts: CMU Pronouncing Dictionary first, vowel-group heuristic otherwise."""

from __future__ import annotations

import gzip
import re
from functools import lru_cache
from importlib import resources

_VOWEL_GROUPS = re.compile(r"[aeiouy]+")


@lru_cache(maxsize=1)
def _cmu() -> dict[str, int]:
    data = resources.files("toeic_grader.pipeline") / "resources" / "cmudict_syllables.tsv.gz"
    with data.open("rb") as raw, gzip.open(raw, "rt", encoding="utf-8") as fh:
        return {w: int(n) for w, n in (line.rstrip("\n").split("\t") for line in fh)}


def heuristic_syllables(word: str) -> int:
    w = re.sub(r"[^a-z]", "", word.lower())
    if not w:
        return 0
    n = len(_VOWEL_GROUPS.findall(w))
    if w.endswith("e") and not w.endswith(("le", "ee", "ye")) and n > 1:
        n -= 1  # silent final e: "make", "time"
    if w.endswith(("ed",)) and not w.endswith(("ted", "ded")) and n > 1:
        n -= 1  # "walked", "played"
    return max(1, n)


def syllables(word: str) -> tuple[int, bool]:
    """(count, from_dictionary) for one normalised word."""
    w = word.lower()
    hit = _cmu().get(w)
    if hit is not None:
        return hit, True
    return heuristic_syllables(w), False


def count_syllables(words: list[str]) -> tuple[int, float]:
    """Total syllables and the share of words found in the dictionary."""
    if not words:
        return 0, 1.0
    total = 0
    found = 0
    for w in words:
        n, ok = syllables(w)
        total += n
        found += ok
    return total, found / len(words)
