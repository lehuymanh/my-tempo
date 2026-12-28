"""Fluency evidence from word timestamps and VAD silences."""

from __future__ import annotations

from typing import Any

from toeic_grader.config import FluencyConfig
from toeic_grader.pipeline.syllables import count_syllables
from toeic_grader.pipeline.text import CLAUSE_STARTERS, ends_clause
from toeic_grader.pipeline.words import Token, content_tokens

CORRECTION_MARKERS = (("i", "mean"), ("sorry",), ("no", "i"), ("i", "meant"))


def _merged_duration(intervals: list[tuple[float, float]]) -> float:
    """Total covered time of possibly overlapping (start, end) intervals."""
    merged: list[list[float]] = []
    for lo, hi in sorted(intervals):
        if hi <= lo:
            continue
        if merged and lo <= merged[-1][1]:
            merged[-1][1] = max(merged[-1][1], hi)
        else:
            merged.append([lo, hi])
    return sum(hi - lo for lo, hi in merged)


def place_pauses(
    tokens: list[Token], silences: list[dict[str, float]], min_pause_s: float
) -> list[dict[str, Any]]:
    """VAD silences inside the speech span, each placed at the closest word boundary.

    Whisper word timestamps often stretch a word into the following pause, so the boundary
    (midpoint between a word's end and the next word's start) nearest to the silence is used
    rather than "the last word that starts before the silence".
    """
    if len(tokens) < 2:
        return []
    first, last = tokens[0].start, tokens[-1].end
    # Boundaries only between different ASR words ("nine thirty" from "9:30" is one word).
    bounds = [
        (i, (tokens[i].end + tokens[i + 1].start) / 2)
        for i in range(len(tokens) - 1)
        if tokens[i + 1].word_index != tokens[i].word_index
    ]
    if not bounds:
        return []
    out: list[dict[str, Any]] = []
    at: dict[int, dict[str, Any]] = {}
    at_intervals: dict[int, list[tuple[float, float]]] = {}
    for s in silences:
        if s["dur"] < min_pause_s or s["end"] <= first or s["start"] >= last:
            continue
        lo, hi = max(first, s["start"]), min(last, s["end"])
        if hi - lo < min_pause_s:
            continue
        mid = (lo + hi) / 2

        def distance(
            b: tuple[int, float], lo: float = lo, hi: float = hi, mid: float = mid
        ) -> tuple[float, float]:
            t = b[1]
            return max(0.0, lo - t, t - hi), abs(t - mid)

        i, _ = min(bounds, key=distance)
        if i in at:
            # A breath or click split one pause: keep one pause and deduplicate any overlap.
            p = at[i]
            at_intervals[i].append((lo, hi))
            p["start"], p["end"] = min(p["start"], lo), max(p["end"], hi)
            p["dur"] = round(_merged_duration(at_intervals[i]), 4)
            continue
        at_intervals[i] = [(lo, hi)]
        at[i] = {"start": lo, "end": hi, "dur": round(hi - lo, 4), "after_token": i}
        out.append(at[i])
    return out


def _repetitions(toks: list[Token]) -> list[dict[str, Any]]:
    words = [t.text for t in toks]
    found: list[dict[str, Any]] = []
    i = 0
    while i < len(words):
        hit = 0
        for n in (3, 2, 1):
            if i + 2 * n <= len(words) and words[i : i + n] == words[i + n : i + 2 * n]:
                hit = n
                break
        if hit:
            found.append({"phrase": " ".join(words[i : i + hit]), "start": toks[i].start})
            i += 2 * hit
        else:
            i += 1
    return found


def _self_corrections(toks: list[Token], raw_words: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    words = [t.text for t in toks]
    for i in range(1, len(words)):
        for marker in CORRECTION_MARKERS:
            if tuple(words[i : i + len(marker)]) == marker:
                out.append({"type": "marker", "text": " ".join(marker), "start": toks[i].start})
    for w in raw_words:
        raw = str(w["w"]).strip()
        if raw.endswith("-") and len(raw) > 1:
            out.append({"type": "cut_off_word", "text": raw, "start": float(w["start"])})
    return out


MAX_STRAY_WORDS = 2  # at each end


def stray_word_indices(
    tokens: list[Token],
    silences: list[dict[str, float]],
    min_silence_s: float,
    speech_bounds: tuple[float | None, float | None] | None = None,
) -> set[int]:
    """ASR words at the very start or end that sit inside a VAD silence.

    Whisper sometimes writes "You" or "Thank you" in a silent stretch; counting such a word
    stretches the speaking span to the end of the window and halves the speech rate. Only up to
    MAX_STRAY_WORDS words at each end are dropped, and only when the middle of the word lies in a
    silence of at least `min_silence_s` or more than `min_silence_s` outside the VAD speech
    (`speech_bounds`: first and last speech frame), so a real sentence said after a pause is kept.
    """
    lo, hi = speech_bounds or (None, None)
    order: list[int] = []
    span: dict[int, tuple[float, float]] = {}
    for t in tokens:
        if t.word_index not in span:
            order.append(t.word_index)
            span[t.word_index] = (t.start, t.end)
        else:
            a, b = span[t.word_index]
            span[t.word_index] = (min(a, t.start), max(b, t.end))
    long_sil = [x for x in silences if x["dur"] >= min_silence_s]

    def silent(i: int) -> bool:
        mid = sum(span[i]) / 2
        if hi is not None and mid > hi + min_silence_s:
            return True
        if lo is not None and mid < lo - min_silence_s:
            return True
        return any(x["start"] <= mid <= x["end"] for x in long_sil)

    drop: set[int] = set()
    for seq in (order, order[::-1]):
        for i in seq[:MAX_STRAY_WORDS]:
            if len(order) - len(drop) <= MAX_STRAY_WORDS or not silent(i):
                break
            drop.add(i)
    return drop


def fluency_evidence(
    tokens: list[Token],
    raw_words: list[dict[str, Any]],
    silences: list[dict[str, float]],
    cfg: FluencyConfig,
    speech_bounds: tuple[float | None, float | None] | None = None,
) -> dict[str, Any]:
    strays = stray_word_indices(tokens, silences, max(1.0, cfg.long_pause_s), speech_bounds)
    stray_info = [
        {"w": str(raw_words[i]["w"]).strip(), "start": float(raw_words[i]["start"])}
        for i in sorted(strays)
    ]
    tokens = [t for t in tokens if t.word_index not in strays]
    content = content_tokens(tokens)
    fillers = [t for t in tokens if t.is_filler]
    if not content:
        return {
            "word_count": 0,
            "filled_pause_count_lower_bound": len(fillers),
            "speech_rate_wpm": None,
            "articulation_rate_sps": None,
        }
    pauses = place_pauses(tokens, silences, cfg.run_pause_s)
    first, last = tokens[0].start, tokens[-1].end
    span = max(1e-6, last - first)
    clamped_silences = [
        (max(first, s["start"]), min(last, s["end"]))
        for s in silences
        if s["dur"] >= cfg.run_pause_s
        and s["end"] > first
        and s["start"] < last
        and min(last, s["end"]) - max(first, s["start"]) >= cfg.run_pause_s
    ]
    pause_total = min(span, _merged_duration(clamped_silences))
    phonation = max(0.0, span - pause_total)
    syl, dict_cov = count_syllables([t.text for t in content])

    # Runs: content words between pauses >= run_pause_s.
    breaks = {p["after_token"] for p in pauses}
    runs, cur = [], 0
    for i, t in enumerate(tokens):
        if not t.is_filler:
            cur += 1
        if i in breaks:
            runs.append(cur)
            cur = 0
    runs.append(cur)
    runs = [r for r in runs if r > 0]

    mid_clause = []
    clause_end = 0
    for p in pauses:
        prev, nxt = tokens[p["after_token"]], tokens[p["after_token"] + 1]
        prev_raw = str(raw_words[prev.word_index]["w"])
        last_token_of_word = (
            p["after_token"] + 1 >= len(tokens)
            or tokens[p["after_token"] + 1].word_index != prev.word_index
        )
        if last_token_of_word and (ends_clause(prev_raw) or nxt.text in CLAUSE_STARTERS):
            clause_end += 1
        elif last_token_of_word and not nxt.is_filler:
            mid_clause.append(
                {"start": p["start"], "dur": p["dur"], "between": [prev.text, nxt.text]}
            )

    long_pauses = [p for p in pauses if p["dur"] >= cfg.long_pause_s]
    return {
        "word_count": len(content),
        "syllable_count": syl,
        "syllable_dictionary_coverage": round(dict_cov, 3),
        "speaking_span_s": round(span, 3),
        "speech_rate_wpm": round(len(content) / span * 60, 1),
        "articulation_rate_sps": round(syl / phonation, 2) if phonation > 1e-6 else None,
        "mean_length_of_run_words": round(sum(runs) / len(runs), 2) if runs else None,
        "longest_run_words": max(runs) if runs else None,
        "phonation_time_ratio": round(phonation / span, 3),
        "pause_count": len(pauses),
        "pauses_per_100_words": round(len(pauses) / len(content) * 100, 1),
        "pauses_per_minute": round(len(pauses) / span * 60, 1),
        "clause_end_pause_count": clause_end,
        "long_pause_count": len(long_pauses),
        "pause_ratio": round(pause_total / span, 3),
        "longest_pause_s": round(max((p["dur"] for p in pauses), default=0.0), 3),
        "pauses": [{k: p[k] for k in ("start", "end", "dur")} for p in pauses],
        "mid_clause_pauses": mid_clause,
        "filled_pause_count_lower_bound": len(fillers),
        "filled_pauses_per_minute": round(len(fillers) / span * 60, 1),
        "filled_pauses": [{"w": t.text, "start": t.start} for t in fillers],
        "repetitions": _repetitions(content),
        "self_corrections_lower_bound": _self_corrections(content, raw_words),
        "stray_words_excluded": stray_info,
    }
