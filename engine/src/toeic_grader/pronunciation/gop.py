"""Phone alignment and goodness of pronunciation (PLAN_PHASE_5PA PA2), numpy only.

Input: the phone model's logits for one answer ([frames, vocab], 20 ms per frame) and the words with
their dictionary phones (lexicon.words_with_phones). Steps:

1. CTC Viterbi alignment of the canonical phones. A word that is "not measured" (digits, unknown
   word, filler) still took time, so it becomes one wildcard state that accepts any phone; the
   phones around it are not pulled out of place.
2. A word with several dictionary pronunciations gets the one that fits its stretch of audio best.
3. GOP of each phone = mean log posterior of its token over its frames (PA0: better than MaxLogit
   and margins for this model). The strongest other phone in the same frames is noted when it is
   clearly more likely ("/θ/ may have been heard as /t/").

Nothing here decides what to show; see `flag()` and the calibration table.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from functools import lru_cache
from importlib import resources
from typing import Any

import numpy as np

from toeic_grader.pronunciation import phoneset
from toeic_grader.pronunciation.lexicon import WordPhones

FRAME_S = 0.02  # wav2vec2: one frame per 320 samples at 16 kHz
HEARD_MARGIN = 1.0  # a competitor must be e^1 ≈ 2.7 times more likely to be reported
_NEG = -1e30
_BLANK, _TOKEN, _WILD = 0, 1, 2


@dataclass
class PhoneScore:
    phone: str  # ARPAbet with stress, e.g. "TH" or "IY1"
    start_s: float
    end_s: float
    gop: float  # mean log posterior, <= 0; lower = less like the expected phone
    heard: str | None = None  # ARPAbet (base) or IPA of a clearly stronger phone
    p_error: float | None = None  # filled in by calibration


@dataclass
class WordScore:
    word: str
    source: int  # index into the recogniser's word list
    reason: str | None  # why it was not measured; None when it was
    pronunciation: tuple[str, ...] = ()
    phones: list[PhoneScore] = field(default_factory=list)


def log_softmax(x: np.ndarray) -> np.ndarray:
    x = x.astype(np.float64)
    m = x.max(axis=1, keepdims=True)
    return x - m - np.log(np.exp(x - m).sum(axis=1, keepdims=True))


def _emissions(logp: np.ndarray, units: list[tuple[int, list[int]]], blank: int) -> np.ndarray:
    """[frames, units]: log of the summed posterior of the unit's accepted tokens; the wildcard
    takes the best non-blank token of each frame."""
    non_blank = np.delete(logp, blank, axis=1).max(axis=1)
    cols = []
    for kind, ids in units:
        if kind == _WILD:
            cols.append(non_blank)
        elif len(ids) == 1:
            cols.append(logp[:, ids[0]])
        else:
            cols.append(np.logaddexp.reduce(logp[:, ids], axis=1))
    return np.stack(cols, axis=1)


def _viterbi(
    logp: np.ndarray, units: list[tuple[int, list[int]]], blank: int
) -> tuple[float, np.ndarray] | None:
    """CTC Viterbi over `units` = [(kind, accepted token ids)], kind _TOKEN or _WILD.

    Returns (best path log score, state per frame) where state 2k+1 is unit k; None when the audio
    is too short for the units.
    """
    n_frames = logp.shape[0]
    if n_frames < len(units) or not units:
        return None
    unit_emit = _emissions(logp, units, blank)
    n_states = 2 * len(units) + 1
    emit = np.empty((n_frames, n_states))
    emit[:, 0::2] = logp[:, [blank]]
    emit[:, 1::2] = unit_emit
    can_skip = np.zeros(n_states, dtype=bool)
    for k in range(1, len(units)):
        (ka, ia), (kb, ib) = units[k - 1], units[k]
        same = ka == _TOKEN and kb == _TOKEN and ia[0] == ib[0]
        can_skip[2 * k + 1] = not same  # a repeated label needs a blank in between
    score = np.full(n_states, _NEG)
    score[0] = emit[0, 0]
    score[1] = emit[0, 1]
    back = np.zeros((n_frames, n_states), dtype=np.int8)
    neg1 = np.array([_NEG])
    neg2 = np.array([_NEG, _NEG])
    for f in range(1, n_frames):
        prev1 = np.concatenate([neg1, score[:-1]])
        prev2 = np.where(can_skip, np.concatenate([neg2, score[:-2]]), _NEG)
        cand = np.stack([score, prev1, prev2])
        step = cand.argmax(axis=0)
        back[f] = step
        score = cand[step, np.arange(n_states)] + emit[f]
    last = n_states - 1 if score[-1] >= score[-2] else n_states - 2
    total = float(score[last])
    if total <= _NEG / 2:
        return None
    path = np.empty(n_frames, dtype=np.int64)
    s = last
    for f in range(n_frames - 1, -1, -1):
        path[f] = s
        s -= int(back[f, s])
    return total, path


def _units(
    words: list[WordPhones], choice: dict[int, int], vocab: dict[str, int], variants: bool
) -> tuple[list[tuple[int, list[int]]], list[tuple[int, int]]]:
    """Alignment units and, per unit, (word index, phone index or -1 for a wildcard).

    With `variants`, each phone also accepts its normal variants (phoneset.accepted_ids).
    """
    seq: list[tuple[int, int, str | None]] = []
    for wi, w in enumerate(words):
        if not w.measured:
            seq.append((wi, -1, None))
            continue
        for pi, ph in enumerate(w.variants[choice.get(wi, 0)]):
            seq.append((wi, pi, ph))
    units: list[tuple[int, list[int]]] = []
    owner: list[tuple[int, int]] = []
    for i, (wi, pi, ph) in enumerate(seq):
        owner.append((wi, pi))
        if ph is None:
            units.append((_WILD, []))
            continue
        if variants:
            prev = seq[i - 1][2] if i > 0 else None
            nxt = seq[i + 1][2] if i + 1 < len(seq) else None
            prev_w = prev if i > 0 and seq[i - 1][0] == wi else None
            next_w = nxt if i + 1 < len(seq) and seq[i + 1][0] == wi else None
            optional = phoneset.optional_r(ph, prev_w, next_w)
            units.append((_TOKEN, phoneset.accepted_ids(ph, prev, nxt, vocab, optional)))
        else:
            units.append((_TOKEN, [phoneset.token_id(ph, vocab)]))
    return units, owner


def _spans(path: np.ndarray, n_units: int) -> list[tuple[int, int]]:
    """[start, end) frames of each unit from the state path."""
    spans = [(-1, -1)] * n_units
    unit_of_frame = np.where(path % 2 == 1, path // 2, -1)
    for k in range(n_units):
        idx = np.nonzero(unit_of_frame == k)[0]
        spans[k] = (int(idx[0]), int(idx[-1]) + 1)
    return spans


def _best_variant(
    logp: np.ndarray,
    word: WordPhones,
    span: tuple[int, int],
    vocab: dict[str, int],
    blank: int,
    variants: bool,
) -> int:
    lo, hi = max(0, span[0] - 2), min(logp.shape[0], span[1] + 2)
    window = logp[lo:hi]
    best, best_score = 0, _NEG
    for vi, variant in enumerate(word.variants):
        units, _ = _units([WordPhones(word.word, 0, (variant,))], {}, vocab, variants)
        res = _viterbi(window, units, blank)
        if res is not None and res[0] > best_score:
            best, best_score = vi, res[0]
    return best


def _inverse_symbols() -> dict[str, str]:
    out: dict[str, str] = {}
    for key, symbol in phoneset.ARPA_TO_IPA.items():
        out.setdefault(symbol, key.rstrip("0"))
    # A variant symbol names its phone when only one phone has it (ɾ belongs to T and D: kept IPA).
    owners: dict[str, set[str]] = {}
    for key, symbols in phoneset.ALLOPHONES.items():
        for symbol in symbols:
            owners.setdefault(symbol, set()).add(key.rstrip("0"))
    for symbol, keys in owners.items():
        if len(keys) == 1:
            out.setdefault(symbol, next(iter(keys)))
    return out


def score(
    logits: np.ndarray,
    words: list[WordPhones],
    vocab: dict[str, int] | None = None,
    blank: int | None = None,
    frame_s: float = FRAME_S,
    variants: bool = True,
) -> list[WordScore] | None:
    """Align and score one answer. None when nothing could be aligned (too short, no phones).

    `variants=False` scores against the dictionary symbol only (kept to measure what the variant
    tables bring)."""
    vocab = vocab or phoneset.model_vocab()
    blank = vocab["<pad>"] if blank is None else blank
    if not any(w.measured for w in words):
        return None
    logp = log_softmax(logits)
    choice: dict[int, int] = {}
    units, owner = _units(words, choice, vocab, variants)
    res = _viterbi(logp, units, blank)
    if res is None:
        return None
    spans = _spans(res[1], len(units))

    # Words with several pronunciations: pick per word on its stretch of audio, then realign.
    word_span: dict[int, tuple[int, int]] = {}
    for (wi, _pi), sp in zip(owner, spans, strict=True):
        a, b = word_span.get(wi, (sp[0], sp[1]))
        word_span[wi] = (min(a, sp[0]), max(b, sp[1]))
    for wi, w in enumerate(words):
        if w.measured and len(w.variants) > 1:
            choice[wi] = _best_variant(logp, w, word_span[wi], vocab, blank, variants)
    if any(choice.values()):
        units2, owner2 = _units(words, choice, vocab, variants)
        res2 = _viterbi(logp, units2, blank)
        if res2 is None:
            # The realignment failed: keep the first pass and its dictionary pronunciations.
            choice = {}
        else:
            units, owner, res = units2, owner2, res2
            spans = _spans(res[1], len(units))

    symbols = {i: s for s, i in vocab.items()}
    inverse = _inverse_symbols()
    out = [
        WordScore(
            w.word,
            w.source,
            w.reason,
            w.variants[choice.get(wi, 0)] if w.measured else (),
        )
        for wi, w in enumerate(words)
    ]
    for (kind, ids), (wi, pi), (a, b) in zip(units, owner, spans, strict=True):
        if kind != _TOKEN:
            continue
        seg = logp[a:b]
        gop = float(np.logaddexp.reduce(seg[:, ids], axis=1).mean())
        mean = seg.mean(axis=0)
        rival = mean.copy()
        rival[[*ids, blank]] = -np.inf
        best = int(rival.argmax())
        heard = None
        if rival[best] > gop + HEARD_MARGIN:
            sym = symbols.get(best, "?")
            heard = inverse.get(sym, sym)
        out[wi].phones.append(
            PhoneScore(out[wi].pronunciation[pi], a * frame_s, b * frame_s, round(gop, 4), heard)
        )
    return out


# ---- what to show (calibrated on speechocean762, scripts/pa2_calibrate.py) --------------------


@lru_cache(maxsize=1)
def load_calibration() -> dict[str, Any]:
    data = resources.files("toeic_grader.pronunciation") / "resources" / "gop_calibration.json"
    return dict(json.loads(data.read_text("utf-8")))


def _value(phone: PhoneScore, cal: dict[str, Any]) -> float:
    if cal.get("value") != "z":
        return phone.gop
    mean, spread = cal["per_phone"].get(phoneset.key(phone.phone), (0.0, 1.0))
    return (phone.gop - mean) / spread


def _p_error(value: float, bins: list[list[float | None]]) -> float:
    for upper, rate in bins:
        if upper is None or value <= upper:
            return float(rate)  # type: ignore[arg-type]
    return float(bins[-1][1])  # type: ignore[arg-type]


def flag(
    words: list[WordScore], cal: dict[str, Any] | None = None, max_flags: int | None = None
) -> list[tuple[WordScore, PhoneScore]]:
    """Fill in p_error for every phone and return the few to show, least likely first.

    A phone is shown only below the calibrated threshold, and at most `max_flags` per answer
    (PLAN_PHASE_5PA E4: fewer false alarms rather than more errors found).
    """
    cal = cal or load_calibration()
    limit = cal.get("max_per_answer", 3) if max_flags is None else max_flags
    candidates: list[tuple[float, WordScore, PhoneScore]] = []
    for w in words:
        for p in w.phones:
            v = _value(p, cal)
            p.p_error = round(_p_error(v, cal["bins"]), 3)
            if v < cal["threshold"]:
                candidates.append((v, w, p))
    candidates.sort(key=lambda c: c[0])
    return [(w, p) for _, w, p in candidates[:limit]]
