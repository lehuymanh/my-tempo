"""Text normalisation shared by alignment, fluency, content checks and WER.

Hand-written number/time normaliser: `num2words` is LGPL and is not used.
"""

from __future__ import annotations

import re

FILLERS = frozenset({"um", "uh", "er", "ah", "erm", "hmm", "mm", "uhm", "umm", "uhh", "eh"})

CLAUSE_STARTERS = frozenset(
    {
        "and",
        "but",
        "or",
        "so",
        "because",
        "which",
        "that",
        "when",
        "if",
        "while",
        "although",
        "though",
        "since",
        "who",
        "where",
        "then",
        "also",
        "however",
        "after",
        "before",
        "until",
        "unless",
        "as",
        "first",
        "second",
        "finally",
        "for",
    }
)

_ONES = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
]
_TENS = ["_", "_", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]
_ORD_SUFFIX = {
    "one": "first",
    "two": "second",
    "three": "third",
    "five": "fifth",
    "eight": "eighth",
    "nine": "ninth",
    "twelve": "twelfth",
}


def number_words(n: int) -> str:
    if n < 0:
        return "minus " + number_words(-n)
    if n < 20:
        return _ONES[n]
    if n < 100:
        t, o = divmod(n, 10)
        return _TENS[t] + ("" if o == 0 else " " + _ONES[o])
    if n < 1000:
        h, r = divmod(n, 100)
        return _ONES[h] + " hundred" + ("" if r == 0 else " " + number_words(r))
    if n < 1_000_000:
        th, r = divmod(n, 1000)
        return number_words(th) + " thousand" + ("" if r == 0 else " " + number_words(r))
    m, r = divmod(n, 1_000_000)
    return number_words(m) + " million" + ("" if r == 0 else " " + number_words(r))


def ordinal_words(n: int) -> str:
    words = number_words(n).split()
    last = words[-1]
    if last in _ORD_SUFFIX:
        words[-1] = _ORD_SUFFIX[last]
    elif last.endswith("y"):
        words[-1] = last[:-1] + "ieth"
    else:
        words[-1] = last + "th"
    return " ".join(words)


def _year_words(n: int) -> str:
    if 2000 <= n <= 2009:
        return number_words(n)
    hi, lo = divmod(n, 100)
    if lo == 0:
        return number_words(hi) + " hundred"
    return number_words(hi) + " " + (("oh " + _ONES[lo]) if lo < 10 else number_words(lo))


def _time_words(h: int, m: int) -> str:
    if m == 0:
        return number_words(h) + " o'clock"
    if m < 10:
        return number_words(h) + " oh " + _ONES[m]
    return number_words(h) + " " + number_words(m)


_TIME_RE = re.compile(r"\b(\d{1,2}):(\d{2})\b")
# Dotted forms only ("a.m.", "p. m."): plain "am" is usually the verb.
_AMPM_RE = re.compile(r"\b([ap])\.\s?m\b\.?", re.IGNORECASE)
_DIGIT_AMPM_RE = re.compile(r"\b(\d{1,2})(am|pm)\b", re.IGNORECASE)
_MONEY_RE = re.compile(r"\$(\d+(?:,\d{3})*)(?:\.(\d{2}))?")
_PERCENT_RE = re.compile(r"(\d+)\s?%")
_ORD_RE = re.compile(r"\b(\d+)(st|nd|rd|th)\b", re.IGNORECASE)
_NUM_RE = re.compile(r"\b\d+(?:,\d{3})*\b")
_DECIMAL_RE = re.compile(r"\b(\d+)\.(\d+)\b")


def expand_numbers(text: str) -> str:
    text = _AMPM_RE.sub(lambda m: f" {m.group(1).lower()} m ", text)
    text = _DIGIT_AMPM_RE.sub(lambda m: f"{m.group(1)} {m.group(2).lower()}", text)
    text = _TIME_RE.sub(lambda m: _time_words(int(m.group(1)), int(m.group(2))), text)

    def money(m: re.Match[str]) -> str:
        out = number_words(int(m.group(1).replace(",", ""))) + " dollars"
        if m.group(2) and int(m.group(2)):
            out += " " + number_words(int(m.group(2))) + " cents"
        return out

    text = _MONEY_RE.sub(money, text)
    text = _PERCENT_RE.sub(lambda m: number_words(int(m.group(1))) + " percent", text)
    text = _ORD_RE.sub(lambda m: ordinal_words(int(m.group(1))), text)
    text = _DECIMAL_RE.sub(
        lambda m: (
            number_words(int(m.group(1))) + " point " + " ".join(_ONES[int(d)] for d in m.group(2))
        ),
        text,
    )

    def plain(m: re.Match[str]) -> str:
        n = int(m.group(0).replace(",", ""))
        if "," not in m.group(0) and 1100 <= n <= 2099:
            return _year_words(n)
        return number_words(n)

    return _NUM_RE.sub(plain, text)


_CLOCK_WORDS = frozenset(_ONES[1:13]) | frozenset(
    {"o'clock", "thirty", "fifteen", "twenty", "forty", "fifty", "five", "ten", "zero"}
)
_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "`": "'"})
_NON_WORD = re.compile(r"[^a-z0-9' ]+")


def normalize(text: str) -> str:
    """Lowercase, numbers/times to words, punctuation removed, a.m./p.m. -> 'a m'/'p m'."""
    text = text.translate(_APOSTROPHES)
    text = expand_numbers(text)
    text = text.lower().replace("-", " ").replace("o'clock", "oclock")
    text = _NON_WORD.sub(" ", text)
    words = [w.strip("'") for w in text.split()]
    out: list[str] = []
    for w in words:
        if w == "oclock":
            w = "o'clock"
        if w == "pm" or (w == "am" and out and out[-1] in _CLOCK_WORDS):
            out.extend([w[0], "m"])  # "3pm" / "nine am" -> "p m" / "a m"
        elif w:
            out.append(UK_TO_US.get(w, w))
    return " ".join(out)


# British spellings Whisper sometimes outputs, mapped to the US forms used in test packs.
UK_TO_US = {
    "harbour": "harbor",
    "colour": "color",
    "colours": "colors",
    "centre": "center",
    "centres": "centers",
    "theatre": "theater",
    "favourite": "favorite",
    "labour": "labor",
    "neighbour": "neighbor",
    "neighbours": "neighbors",
    "programme": "program",
    "organise": "organize",
    "organised": "organized",
    "travelling": "traveling",
    "cancelled": "canceled",
    "metre": "meter",
    "metres": "meters",
    "behaviour": "behavior",
    "realise": "realize",
    "apologise": "apologize",
    "catalogue": "catalog",
    "cheque": "check",
}


def tokens(text: str) -> list[str]:
    return normalize(text).split()


def strip_word(word: str) -> str:
    """One ASR word ('  Hello,') -> its normalised form ('hello'); may expand to several words."""
    return normalize(word)


def is_filler(word: str) -> bool:
    return strip_word(word) in FILLERS


def ends_clause(raw_word: str) -> bool:
    return raw_word.strip().endswith((".", ",", "?", "!", ";", ":"))


def ends_sentence(raw_word: str) -> bool:
    return raw_word.strip().endswith((".", "?", "!"))
