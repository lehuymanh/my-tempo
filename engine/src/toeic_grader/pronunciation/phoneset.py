"""ARPAbet (CMU dictionary) -> the IPA symbols of the phone model.

The phone model, facebook/wav2vec2-xlsr-53-espeak-cv-ft (Apache-2.0), was trained on labels written
the way espeak-ng writes en-us IPA. The app never runs espeak (GPL-3): this hand-written table maps
the 39 ARPAbet phones to those symbols. Each phone maps to exactly one token of the model, so a
phone and a model token are the same unit for alignment and GOP (PLAN_PHASE_5PA PA1).

Stress only matters for AH and ER: unstressed AH0 is the schwa /ə/ and ER0 the r-coloured schwa
/ɚ/; stressed AH is /ʌ/ and stressed ER /ɜː/.
"""

from __future__ import annotations

import json
from functools import lru_cache
from importlib import resources

ARPA_TO_IPA: dict[str, str] = {
    # vowels
    "AA": "ɑː",
    "AE": "æ",
    "AH": "ʌ",
    "AH0": "ə",
    "AO": "ɔː",
    "AW": "aʊ",
    "AY": "aɪ",
    "EH": "ɛ",
    "ER": "ɜː",
    "ER0": "ɚ",
    "EY": "eɪ",
    "IH": "ɪ",
    "IY": "iː",
    "OW": "oʊ",
    "OY": "ɔɪ",
    "UH": "ʊ",
    "UW": "uː",
    # consonants
    "B": "b",
    "CH": "tʃ",
    "D": "d",
    "DH": "ð",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "JH": "dʒ",
    "K": "k",
    "L": "l",
    "M": "m",
    "N": "n",
    "NG": "ŋ",
    "P": "p",
    "R": "ɹ",
    "S": "s",
    "SH": "ʃ",
    "T": "t",
    "TH": "θ",
    "V": "v",
    "W": "w",
    "Y": "j",
    "Z": "z",
    "ZH": "ʒ",
}

ARPA_PHONES = frozenset(k for k in ARPA_TO_IPA if not k.endswith("0"))
VOWELS = frozenset(
    {"AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"}
)


def base(phone: str) -> str:
    """'IY1' -> 'IY' (the stress digit removed)."""
    return phone.rstrip("012")


def key(phone: str) -> str:
    """Table key of one ARPAbet phone with stress: AH0/ER0 keep their 0, the rest lose the digit."""
    b = base(phone)
    if b not in ARPA_PHONES:
        raise KeyError(phone)
    return b + "0" if b in ("AH", "ER") and phone.endswith("0") else b


def ipa(phone: str) -> str:
    return ARPA_TO_IPA[key(phone)]


@lru_cache(maxsize=1)
def model_vocab() -> dict[str, int]:
    """Token ids of the phone model (its vocab.json, bundled so that tests need no download)."""
    data = resources.files("toeic_grader.pronunciation") / "resources" / "xlsr53_espeak_vocab.json"
    return dict(json.loads(data.read_text("utf-8")))


def missing_symbols(vocab: dict[str, int]) -> list[str]:
    """IPA symbols of the table that `vocab` lacks; empty when the model matches this table."""
    return sorted({s for s in ARPA_TO_IPA.values() if s not in vocab})


def token_id(phone: str, vocab: dict[str, int] | None = None) -> int:
    return (vocab or model_vocab())[ipa(phone)]


# Normal variants of a phone in connected American English, which must not count as errors:
# flapped and glottal /t/, aspiration, reduced vowels, length differences, the cot-caught merger,
# dark and syllabic /l/. Deliberately absent: anything a learner error looks like (/t/ for /θ/,
# /d/ for /ð/, /s/ for /z/...), so those still show up.
ALLOPHONES: dict[str, tuple[str, ...]] = {
    "T": ("ɾ", "ʔ", "tʰ"),
    "D": ("ɾ",),
    "P": ("pʰ",),
    "K": ("kʰ",),
    "AH": ("ɐ", "ə"),
    "AH0": ("ɐ", "ʌ", "ᵻ", "ɪ"),
    "IH": ("ᵻ",),
    "IY": ("i",),
    "UW": ("u",),
    "AA": ("ɑ", "ɒ"),
    "AO": ("ɔ", "ɑː", "ɑ", "ɒ"),
    "ER": ("ɜ", "ɚ"),
    "ER0": ("ɜː", "ɜ", "ə"),  # ə: the non-rhotic (British) form
    "OW": ("o", "oː", "əʊ"),
    "EY": ("e",),
    "L": ("ɫ", "l̩"),
    "N": ("n̩",),
}
# Unstressed IH0, IY0 and UW0 are reduced too.
_UNSTRESSED = {"IH": ("ᵻ", "ə", "i"), "IY": ("i", "ɪ"), "UW": ("u", "ʊ", "ə")}

# espeak writes some phone pairs as one symbol ("car" k + ɑːɹ). Either phone of the pair accepts it.
MERGED: dict[tuple[str, str], str] = {
    ("AA", "R"): "ɑːɹ",
    ("AO", "R"): "ɔːɹ",
    ("EH", "R"): "ɛɹ",
    ("IH", "R"): "ɪɹ",
    ("IY", "R"): "ɪɹ",
    ("UH", "R"): "ʊɹ",
    ("UW", "R"): "ʊɹ",
    ("AY", "ER0"): "aɪɚ",
    ("AH0", "L"): "əl",
}


def optional_r(phone: str, prev_in_word: str | None, next_in_word: str | None) -> bool:
    """/r/ after a vowel and before a consonant or the end of the word ("car", "start"): British
    and other non-rhotic accents leave it out, and ETS judges intelligibility, not one accent."""
    if base(phone) != "R" or prev_in_word is None or base(prev_in_word) not in VOWELS:
        return False
    return next_in_word is None or base(next_in_word) not in VOWELS


def accepted_ids(
    phone: str,
    prev: str | None,
    nxt: str | None,
    vocab: dict[str, int] | None = None,
    optional: bool = False,
) -> list[int]:
    """Token ids that count as this phone here: its own symbol first, then normal variants.

    An `optional` phone also accepts the CTC blank, so leaving it out costs nothing."""
    vocab = vocab or model_vocab()
    k = key(phone)
    symbols = [ipa(phone), *ALLOPHONES.get(k, ())]
    if phone.endswith("0") and base(phone) in _UNSTRESSED:
        symbols += _UNSTRESSED[base(phone)]
    if nxt is not None and (k, key(nxt)) in MERGED:
        symbols.append(MERGED[(k, key(nxt))])
    if prev is not None and (key(prev), k) in MERGED:
        symbols.append(MERGED[(key(prev), k)])
    if optional:
        symbols.append("<pad>")
    out: list[int] = []
    for s in symbols:
        if s in vocab and vocab[s] not in out:
            out.append(vocab[s])
    return out
