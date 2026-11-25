"""ASR words -> normalised tokens that keep the timing of the word they came from."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from toeic_grader.pipeline.text import FILLERS, normalize


@dataclass(frozen=True)
class Token:
    text: str  # normalised ("nine", "o'clock")
    word_index: int  # index into the ASR word list
    start: float
    end: float
    p: float
    is_filler: bool


def to_tokens(words: list[dict[str, Any]]) -> list[Token]:
    out: list[Token] = []
    for i, w in enumerate(words):
        parts = normalize(str(w["w"])).split()
        for part in parts:
            out.append(
                Token(part, i, float(w["start"]), float(w["end"]), float(w["p"]), part in FILLERS)
            )
    return out


def content_tokens(tokens: list[Token]) -> list[Token]:
    return [t for t in tokens if not t.is_filler]


@dataclass(frozen=True)
class RefWord:
    raw: str  # as written in the reference text ("Library.")
    index: int  # 1-based position among whitespace-separated words (phrase_breaks use this)
    tokens: tuple[str, ...]  # normalised tokens ("library",)


def reference_words(text: str) -> list[RefWord]:
    out = []
    for i, raw in enumerate(text.split(), start=1):
        out.append(RefWord(raw, i, tuple(normalize(raw).split())))
    return out
