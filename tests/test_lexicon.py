"""Phase 5-PA PA1: canonical phones from the CMU dictionary and the phone model's symbols."""

from __future__ import annotations

import gzip
from importlib import resources

import pytest

from toeic_grader.pronunciation import lexicon, phoneset
from toeic_grader.pronunciation.lexicon import FILLER, NOT_IN_DICTIONARY, NUMBER


def test_lookup_keeps_every_pronunciation_with_stress():
    assert lexicon.lookup("read") == (("R", "EH1", "D"), ("R", "IY1", "D"))
    assert lexicon.lookup("READ") == lexicon.lookup("read")
    assert ("DH", "AH0") in lexicon.lookup("the")
    assert lexicon.lookup("books") == (("B", "UH1", "K", "S"),)
    assert lexicon.lookup("qwzxv") == ()


def test_words_with_phones_never_guesses():
    words = lexicon.words_with_phones(
        ["Welcome", "to", "Riverside,", "um,", "it's", "10", "well-known", "Xyzzyq."]
    )
    got = [(w.word, w.source, w.measured, w.reason) for w in words]
    assert got == [
        ("welcome", 0, True, None),
        ("to", 1, True, None),
        ("riverside", 2, True, None),
        ("um", 3, False, FILLER),
        ("it's", 4, True, None),
        ("10", 5, False, NUMBER),
        ("well", 6, True, None),
        ("known", 6, True, None),
        ("xyzzyq", 7, False, NOT_IN_DICTIONARY),
    ]
    # Fillers do not count against coverage; the number and the unknown word do.
    assert lexicon.coverage(words) == pytest.approx(6 / 8)
    assert lexicon.coverage([]) == 1.0


def test_british_spelling_from_the_recogniser_is_found():
    (w,) = lexicon.words_with_phones(["colour"])
    assert w.word == "color" and w.measured


@pytest.mark.parametrize(
    ("phone", "symbol"),
    [
        ("AH0", "ə"),
        ("AH1", "ʌ"),
        ("AH2", "ʌ"),
        ("ER0", "ɚ"),
        ("ER1", "ɜː"),
        ("IY1", "iː"),
        ("TH", "θ"),
        ("DH", "ð"),
        ("G", "ɡ"),
        ("R", "ɹ"),
        ("CH", "tʃ"),
        ("JH", "dʒ"),
    ],
)
def test_ipa_symbols(phone, symbol):
    assert phoneset.ipa(phone) == symbol


def test_unknown_phone_is_an_error():
    with pytest.raises(KeyError):
        phoneset.ipa("XX")


def test_every_dictionary_phone_maps_to_one_model_token():
    vocab = phoneset.model_vocab()
    assert phoneset.missing_symbols(vocab) == []
    data = resources.files("toeic_grader.pipeline") / "resources" / "cmudict_phones.tsv.gz"
    seen: set[str] = set()
    with data.open("rb") as raw, gzip.open(raw, "rt", encoding="utf-8") as fh:
        for line in fh:
            seen.update(line.rstrip("\n").split("\t")[1].replace("|", " ").split())
    assert {phoneset.base(p) for p in seen} == phoneset.ARPA_PHONES
    ids = {phoneset.token_id(p) for p in seen}
    assert len(ids) == len(set(phoneset.ARPA_TO_IPA.values()))  # one token per table entry
    assert vocab["<pad>"] not in ids  # never the CTC blank


def test_a_model_with_other_symbols_is_detected():
    vocab = dict(phoneset.model_vocab())
    del vocab["θ"]
    assert phoneset.missing_symbols(vocab) == ["θ"]
