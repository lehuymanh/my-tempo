"""Canonical phones of what was said, from the CMU Pronouncing Dictionary (PLAN_PHASE_5PA PA1).

Nothing is guessed (the project rule for speech-to-text applies here too): a word gets phones only
when the dictionary has it. Every other word is kept with a reason and is "not measured":
- `not_in_dictionary`: names, rare or misheard words;
- `number`: the recogniser wrote digits ("10", "1999") and how they were said is unknown;
- `filler`: um, uh... are not scored.

All dictionary pronunciations are kept ("read" R EH1 D / R IY1 D); the aligner picks the variant
that matches the audio best.
"""

from __future__ import annotations

import gzip
import re
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources

from toeic_grader.pipeline.text import FILLERS, normalize

_DIGIT = re.compile(r"\d")

NOT_IN_DICTIONARY = "not_in_dictionary"
NUMBER = "number"
FILLER = "filler"


@lru_cache(maxsize=1)
def _cmu() -> dict[str, tuple[tuple[str, ...], ...]]:
    data = resources.files("toeic_grader.pipeline") / "resources" / "cmudict_phones.tsv.gz"
    out: dict[str, tuple[tuple[str, ...], ...]] = {}
    with data.open("rb") as raw, gzip.open(raw, "rt", encoding="utf-8") as fh:
        for line in fh:
            word, prons = line.rstrip("\n").split("\t")
            out[word] = tuple(tuple(p.split()) for p in prons.split("|"))
    return out


def lookup(word: str) -> tuple[tuple[str, ...], ...]:
    """All dictionary pronunciations of one normalised word (lowercase); () when unknown."""
    return _cmu().get(word.lower(), ())


@dataclass(frozen=True)
class WordPhones:
    """One spoken word. `source` is the recogniser's word it came from (index into its list)."""

    word: str
    source: int
    variants: tuple[tuple[str, ...], ...] = ()
    reason: str | None = None

    @property
    def measured(self) -> bool:
        return bool(self.variants)


def words_with_phones(raw_words: list[str]) -> list[WordPhones]:
    """Recogniser words (as written, punctuation included) -> words with their phones.

    One recogniser word can give several words ("well-known" -> "well", "known").
    """
    out: list[WordPhones] = []
    for i, raw in enumerate(raw_words):
        if _DIGIT.search(raw):
            out.append(WordPhones(raw.strip(), i, reason=NUMBER))
            continue
        for w in normalize(raw).split():
            if w in FILLERS:
                out.append(WordPhones(w, i, reason=FILLER))
                continue
            variants = lookup(w)
            out.append(WordPhones(w, i, variants, None if variants else NOT_IN_DICTIONARY))
    return out


def coverage(words: list[WordPhones]) -> float:
    """Share of the scorable words (fillers left out) that have phones."""
    scorable = [w for w in words if w.reason != FILLER]
    if not scorable:
        return 1.0
    return sum(w.measured for w in scorable) / len(scorable)
