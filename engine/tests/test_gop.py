"""Phase 5-PA PA2: phone alignment, GOP, normal variants and flagging, on synthetic model output."""

from __future__ import annotations

import itertools

import numpy as np
import pytest

from toeic_grader.pronunciation import gop, lexicon, phoneset
from toeic_grader.pronunciation.acoustic import HOP, SAMPLE_RATE, split_points
from toeic_grader.pronunciation.lexicon import WordPhones

VOCAB = phoneset.model_vocab()
BLANK = VOCAB["<pad>"]


def fake_logits(symbols: list[tuple[str, int]], gap: int = 1) -> np.ndarray:
    """Model output that says each symbol for n frames, with `gap` blank frames around each."""
    rows: list[int] = []
    for sym, n in symbols:
        rows += [BLANK] * gap + [VOCAB[sym]] * n
    rows += [BLANK] * gap
    x = np.zeros((len(rows), len(VOCAB)))
    x[np.arange(len(rows)), rows] = 8.0
    return x


def words(*specs: str | tuple[str, ...]) -> list[WordPhones]:
    out = []
    for i, s in enumerate(specs):
        if isinstance(s, tuple):  # (word, reason) = not measured
            out.append(WordPhones(s[0], i, reason=s[1]))
        else:
            out.append(WordPhones(s, i, lexicon.lookup(s)))
    return out


def phones_of(scored: list[gop.WordScore]) -> list[tuple[str, str, bool]]:
    return [(w.word, p.phone, p.gop > -0.5) for w in scored for p in w.phones]


def test_clean_speech_aligns_in_order_with_good_scores():
    logits = fake_logits([("θ", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])
    scored = gop.score(logits, words("think"))
    (w,) = scored
    assert w.pronunciation == ("TH", "IH1", "NG", "K")
    assert [p.phone for p in w.phones] == ["TH", "IH1", "NG", "K"]
    assert all(p.gop > -0.5 and p.heard is None for p in w.phones)  # synthetic max is p=0.88
    starts = [p.start_s for p in w.phones]
    assert starts == sorted(starts) and starts[0] == pytest.approx(0.02)
    assert gop.flag(scored) == []


def test_substitution_is_scored_low_and_named():
    logits = fake_logits([("t", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])  # "tink"
    scored = gop.score(logits, words("think"))
    th = scored[0].phones[0]
    assert th.gop < -5 and th.heard == "T"
    flagged = gop.flag(scored)
    assert [p.phone for _, p in flagged] == ["TH"]
    assert flagged[0][1].p_error > 0.3


def test_unmeasured_word_does_not_pull_neighbours():
    # "I [four] go": the number is a wildcard; "go" keeps its own frames.
    logits = fake_logits([("aɪ", 3), ("f", 2), ("ɔː", 3), ("ɡ", 3), ("oʊ", 3)])
    scored = gop.score(logits, words("i", ("4", lexicon.NUMBER), "go"))
    assert [w.reason for w in scored] == [None, lexicon.NUMBER, None]
    assert scored[1].phones == []
    assert all(ok for _, _, ok in phones_of(scored))


def test_best_dictionary_pronunciation_is_chosen():
    present = gop.score(fake_logits([("ɹ", 2), ("iː", 3), ("d", 2)]), words("read"))
    past = gop.score(fake_logits([("ɹ", 2), ("ɛ", 3), ("d", 2)]), words("read"))
    assert present[0].pronunciation == ("R", "IY1", "D")
    assert past[0].pronunciation == ("R", "EH1", "D")
    assert all(ok for _, _, ok in phones_of(present) + phones_of(past))


def test_flapped_t_is_a_normal_variant():
    logits = fake_logits([("p", 2), ("ʊ", 3), ("ɾ", 2), ("ɪ", 3), ("t", 2)])  # "put it"
    with_variants = gop.score(logits, words("put", "it"))
    plain = gop.score(logits, words("put", "it"), variants=False)
    t_with = with_variants[0].phones[2]
    t_plain = plain[0].phones[2]
    assert t_with.phone == "T" and t_with.gop > -0.5
    assert t_plain.gop < -5


def test_merged_r_coloured_vowel_counts_for_both_phones():
    logits = fake_logits([("k", 2), ("ɑːɹ", 4)])  # espeak writes "car" as k + ɑːɹ
    scored = gop.score(logits, words("car"))
    assert scored[0].pronunciation == ("K", "AA1", "R")
    assert all(ok for _, _, ok in phones_of(scored))


def test_th_is_never_accepted_as_t_or_d():
    for phone in ("TH", "DH", "Z", "V"):
        ids = phoneset.accepted_ids(phone, None, None)
        assert ids == [phoneset.token_id(phone)]


def test_nothing_to_align():
    assert gop.score(fake_logits([("a", 1)]), words(("10", lexicon.NUMBER))) is None
    assert gop.score(np.zeros((2, len(VOCAB))), words("think")) is None  # too short


def test_at_most_three_flags_per_answer():
    logits = fake_logits([("t", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)] * 5)
    scored = gop.score(logits, words("think", "think", "think", "think", "think"))
    assert len(gop.flag(scored)) == 3
    assert len(gop.flag(scored, max_flags=1)) == 1


def test_split_points_cut_long_audio_at_quiet_places():
    rng = np.random.default_rng(0)
    audio = rng.normal(0, 0.3, 40 * SAMPLE_RATE).astype(np.float32)
    audio[int(13.5 * SAMPLE_RATE) : int(13.8 * SAMPLE_RATE)] = 0.0  # a pause near 15 s
    cuts = split_points(audio)
    assert cuts and all(c % HOP == 0 for c in cuts)
    assert 13.4 * SAMPLE_RATE <= cuts[0] <= 13.9 * SAMPLE_RATE
    bounds = [0, *cuts, len(audio)]
    pieces = [b - a for a, b in itertools.pairwise(bounds)]
    assert max(pieces) <= 16 * SAMPLE_RATE and min(pieces) >= SAMPLE_RATE
    assert split_points(audio[: 10 * SAMPLE_RATE]) == []


def test_post_vocalic_r_may_be_left_out():
    # "car" said without r (British): the R is not scored as an error.
    scored = gop.score(fake_logits([("k", 2), ("ɑː", 4)]), words("car"))
    assert [p.phone for p in scored[0].phones] == ["K", "AA1", "R"]
    assert all(ok for _, _, ok in phones_of(scored))
    assert gop.flag(scored) == []
    # Without the variant tables (no optional r) the missing r scores low.
    plain = gop.score(fake_logits([("k", 2), ("ɑː", 4)]), words("car"), variants=False)
    assert plain[0].phones[2].gop < -5


def test_r_between_vowels_is_still_required():
    assert phoneset.optional_r("R", "EH1", "IY0") is False  # "very"
    assert phoneset.optional_r("R", None, "EH1") is False  # "red"
    assert phoneset.optional_r("R", "AA1", "T") is True  # "start"
    assert phoneset.optional_r("R", "AA1", None) is True  # "car"


def test_failed_second_pass_keeps_the_first_alignment(monkeypatch):
    """C4-05: when realigning with the chosen variants fails, the first pass still counts."""
    real_viterbi, real_units = gop._viterbi, gop._units
    state = {"units_calls": 0, "second_pass_tried": False}

    def units(*args, **kwargs):
        if any(args[1].values()):  # the realignment with the chosen variants
            state["units_calls"] += 1
        return real_units(*args, **kwargs)

    def viterbi(logp, units_, blank):
        if state["units_calls"]:
            state["second_pass_tried"] = True
            return None
        return real_viterbi(logp, units_, blank)

    monkeypatch.setattr(gop, "_units", units)
    monkeypatch.setattr(gop, "_viterbi", viterbi)
    scored = gop.score(fake_logits([("ɹ", 2), ("iː", 3), ("d", 2)]), words("read"))
    assert state["second_pass_tried"]
    assert scored is not None and len(scored) == 1
    assert [p.phone for p in scored[0].phones]
