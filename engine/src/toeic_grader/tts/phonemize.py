"""Pure-Python English -> Kokoro/Misaki IPA phonemizer using bundled CMUdict (no espeak/GPL)."""

from __future__ import annotations

import re
import unicodedata

from toeic_grader.pronunciation.lexicon import lookup as cmu_lookup

# Exact 115-entry vocab from onnx-community/Kokoro-82M-v1.0-ONNX
# (commit 1939ad2a8e416c0acfeecc08a694d14ef25f2231, tokenizer.json).
KOKORO_VOCAB: dict[str, int] = {
    "$": 0,
    ";": 1,
    ":": 2,
    ",": 3,
    ".": 4,
    "!": 5,
    "?": 6,
    "—": 9,
    "…": 10,
    '"': 11,
    "(": 12,
    ")": 13,
    "“": 14,
    "”": 15,
    " ": 16,
    "\u0303": 17,
    "\u02a3": 18,
    "\u02a5": 19,
    "\u02a6": 20,
    "\u02a8": 21,
    "\u1d5d": 22,
    "\uab67": 23,
    "A": 24,
    "I": 25,
    "O": 31,
    "Q": 33,
    "S": 35,
    "T": 36,
    "W": 39,
    "Y": 41,
    "\u1d4a": 42,
    "a": 43,
    "b": 44,
    "c": 45,
    "d": 46,
    "e": 47,
    "f": 48,
    "h": 50,
    "i": 51,
    "j": 52,
    "k": 53,
    "l": 54,
    "m": 55,
    "n": 56,
    "o": 57,
    "p": 58,
    "q": 59,
    "r": 60,
    "s": 61,
    "t": 62,
    "u": 63,
    "v": 64,
    "w": 65,
    "x": 66,
    "y": 67,
    "z": 68,
    "ɑ": 69,
    "ɐ": 70,
    "ɒ": 71,
    "æ": 72,
    "β": 75,
    "ɔ": 76,
    "ɕ": 77,
    "ç": 78,
    "ɖ": 80,
    "ð": 81,
    "ʤ": 82,
    "ə": 83,
    "ɚ": 85,
    "ɛ": 86,
    "ɜ": 87,
    "ɟ": 90,
    "ɡ": 92,
    "ɥ": 99,
    "ɨ": 101,
    "ɪ": 102,
    "ʝ": 103,
    "ɯ": 110,
    "ɰ": 111,
    "ŋ": 112,
    "ɳ": 113,
    "ɲ": 114,
    "ɴ": 115,
    "ø": 116,
    "ɸ": 118,
    "θ": 119,
    "œ": 120,
    "ɹ": 123,
    "ɾ": 125,
    "ɻ": 126,
    "ʁ": 128,
    "ɽ": 129,
    "ʂ": 130,
    "ʃ": 131,
    "ʈ": 132,
    "ʧ": 133,
    "ʊ": 135,
    "ʋ": 136,
    "ʌ": 138,
    "ɣ": 139,
    "ɤ": 140,
    "χ": 142,
    "ʎ": 143,
    "ʒ": 147,
    "ʔ": 148,
    "ˈ": 156,
    "ˌ": 157,
    "ː": 158,
    "ʰ": 162,
    "ʲ": 164,
    "↓": 169,
    "→": 171,
    "↗": 172,
    "↘": 173,
    "ᵻ": 177,
}

_ARPA_VOWELS = frozenset(
    {"AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW"}
)

_ARPA_CONS: dict[str, str] = {
    "B": "b",
    "CH": "ʧ",
    "D": "d",
    "DH": "ð",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "JH": "ʤ",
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

_PUNCT_MAP = {
    ";": ";",
    ":": ":",
    ",": ",",
    ".": ".",
    "!": "!",
    "?": "?",
    "—": "—",
    "–": "—",
    "…": "…",
    '"': '"',
    "(": "(",
    ")": ")",
    "“": "“",
    "”": "”",
    "‘": "'",
    "’": "'",
}

_ABBREVS: dict[str, str] = {
    "mr.": "mister",
    "mrs.": "missus",
    "ms.": "miz",
    "dr.": "doctor",
    "prof.": "professor",
    "st.": "street",
    "inc.": "incorporated",
    "ltd.": "limited",
    "co.": "company",
    "corp.": "corporation",
    "dept.": "department",
    "ext.": "extension",
    "approx.": "approximately",
    "e.g.": "for example",
    "i.e.": "that is",
    "etc.": "et cetera",
    "a.m.": "a m",
    "p.m.": "p m",
    "vs.": "versus",
}

_ONES = (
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
)
_TENS = ("", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety")
_ORDINALS = {
    1: "first",
    2: "second",
    3: "third",
    5: "fifth",
    8: "eighth",
    9: "ninth",
    12: "twelfth",
}

# Latin letters of English loanwords (résumé, café, façade); not the Vietnamese-only ones.
_LETTER = "A-Za-zéèêëàâäçîïôöùûüñÉÈÊËÀÂÄÇÎÏÔÖÙÛÜÑ"
_WORD = rf"[{_LETTER}]+(?:['’][{_LETTER}]+)?"
_TOKEN_RE = re.compile(
    r"\$\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?%|\d+(?i:st|nd|rd|th)\b|\d[\d,]*(?:\.\d+)?|"
    rf"{_WORD}(?:-{_WORD})*|"
    r"[;:,.\!\?—–…\"()“”]"
)
_ABBREV_RE = re.compile(
    r"\b(" + "|".join(re.escape(k.rstrip(".")) for k in _ABBREVS) + r")\.",
    re.IGNORECASE,
)


def _int_words(n: int) -> list[str]:
    if n < 0:
        return ["minus", *_int_words(-n)]
    if n < 20:
        return [_ONES[n]]
    if n < 100:
        q, r = divmod(n, 10)
        return [_TENS[q]] if r == 0 else [_TENS[q], _ONES[r]]
    if n < 1000:
        q, r = divmod(n, 100)
        head = [_ONES[q], "hundred"]
        return head if r == 0 else [*head, *_int_words(r)]
    if n < 1_000_000:
        q, r = divmod(n, 1000)
        head = [*_int_words(q), "thousand"]
        return head if r == 0 else [*head, *_int_words(r)]
    if n < 1_000_000_000:
        q, r = divmod(n, 1_000_000)
        head = [*_int_words(q), "million"]
        return head if r == 0 else [*head, *_int_words(r)]
    return [c for ch in str(n) for c in (_ONES[int(ch)],)]


def _number_words(raw: str) -> list[str]:
    clean = raw.replace(",", "")
    if "." in clean:
        whole, frac = clean.split(".", 1)
        words = _int_words(int(whole or "0"))
        return [*words, "point", *(_ONES[int(d)] for d in frac if d.isdigit())]
    val = int(clean)
    if 1900 <= val <= 2099 and val % 100 != 0 and len(clean) == 4:
        hi, lo = divmod(val, 100)
        if lo < 10:
            return [*_int_words(hi), "oh", _ONES[lo]]
        return [*_int_words(hi), *_int_words(lo)]
    return _int_words(val)


def _ordinal_words(n: int) -> list[str]:
    if n in _ORDINALS:
        return [_ORDINALS[n]]
    words = _int_words(n)
    rem100 = n % 100
    rem10 = n % 10
    if rem100 in _ORDINALS:
        words[-1] = _ORDINALS[rem100]
        return words
    if rem10 in _ORDINALS and not (10 <= rem100 < 20):
        words[-1] = _ORDINALS[rem10]
        return words
    last = words[-1]
    if last.endswith("y"):
        words[-1] = f"{last[:-1]}ieth"
    elif last.endswith("ve"):
        words[-1] = f"{last[:-2]}fth"
    elif last.endswith("t"):
        words[-1] = f"{last}h"
    else:
        words[-1] = f"{last}th"
    return words


def _currency_words(raw: str) -> list[str]:
    clean = raw.lstrip("$").replace(",", "")
    if "." in clean:
        d_str, c_str = clean.split(".", 1)
        dollars = int(d_str or "0")
        cents = int((c_str + "00")[:2])
        out: list[str] = []
        if dollars:
            out.extend(_int_words(dollars))
            out.append("dollar" if dollars == 1 else "dollars")
        if cents:
            if out:
                out.append("and")
            out.extend(_int_words(cents))
            out.append("cent" if cents == 1 else "cents")
        return out or ["zero", "dollars"]
    dollars = int(clean)
    return [*_int_words(dollars), "dollar" if dollars == 1 else "dollars"]


def _arpa_to_ipa(phones: tuple[str, ...], *, british: bool = False) -> str:
    out: list[str] = []
    n = len(phones)
    for i, ph in enumerate(phones):
        stress = ph[-1] if ph and ph[-1] in "012" else ""
        base = ph.rstrip("012")
        prev_base = phones[i - 1].rstrip("012") if i > 0 else None
        next_base = phones[i + 1].rstrip("012") if i + 1 < n else None

        if base == "R" and british and prev_base in _ARPA_VOWELS and next_base not in _ARPA_VOWELS:
            if prev_base in {"AA", "AO"} and (not out or not out[-1].endswith("ː")):
                out.append("ː")
            continue

        if base in _ARPA_VOWELS:
            mark = "ˈ" if stress == "1" else "ˌ" if stress == "2" else ""
            if base == "AA":
                sym = "ɑ"
            elif base == "AE":
                sym = "æ"
            elif base == "AH":
                sym = "ə" if stress == "0" else "ʌ"
            elif base == "AO":
                sym = "ɔ"
            elif base == "AW":
                sym = "W"
            elif base == "AY":
                sym = "I"
            elif base == "EH":
                sym = "ɛ"
            elif base == "ER":
                if british:
                    sym = "ə" if stress == "0" else "ɜː"
                else:
                    sym = "ɚ" if stress == "0" else "ɜɹ"
            elif base == "EY":
                sym = "A"
            elif base == "IH":
                sym = "ɪ"
            elif base == "IY":
                sym = "i"
            elif base == "OW":
                sym = "Q" if british else "O"
            elif base == "OY":
                sym = "Y"
            elif base == "UH":
                sym = "ʊ"
            elif base == "UW":
                sym = "u"
            else:
                sym = "ə"
            out.append(mark + sym)
        else:
            out.append(_ARPA_CONS.get(base, ""))
    return "".join(out)


def _fallback_g2p(word: str, *, british: bool = False) -> str:
    """Rule-based English letter-to-Kokoro IPA for words absent from CMUdict."""
    w = word.lower()
    out: list[str] = []
    i = 0
    n = len(w)
    silent_e = n > 2 and w.endswith("e") and w[-2] not in "aeiouy" and w[-3] in "aeiouy"
    while i < n:
        ch = w[i]
        nxt = w[i + 1] if i + 1 < n else ""
        two = w[i : i + 2]
        three = w[i : i + 3]
        if i == n - 1 and ch == "e" and silent_e:
            break
        if three == "tch":
            out.append("ʧ")
            i += 3
        elif two in {"ch", "sh", "th", "ph", "ng", "qu"}:
            out.append(
                {
                    "ch": "ʧ",
                    "sh": "ʃ",
                    "th": "θ",
                    "ph": "f",
                    "ng": "ŋ",
                    "qu": "kw",
                }[two]
            )
            i += 2
        elif two in {"ee", "ea"}:
            out.append("i")
            i += 2
        elif two == "oo":
            out.append("u")
            i += 2
        elif two in {"ai", "ay"}:
            out.append("A")
            i += 2
        elif two in {"oa", "ow"}:
            out.append("Q" if british else "O")
            i += 2
        elif two == "ou":
            out.append("W")
            i += 2
        elif two in {"oi", "oy"}:
            out.append("Y")
            i += 2
        elif two in {"er", "ir", "ur"}:
            out.append("ə" if british else "ɚ")
            i += 2
        elif two == "ar":
            out.append("ɑː" if british else "ɑɹ")
            i += 2
        elif two == "or":
            out.append("ɔː" if british else "ɔɹ")
            i += 2
        elif ch == "c":
            out.append("s" if nxt in "eiy" else "k")
            i += 1
        elif ch == "g":
            out.append("ʤ" if nxt in "eiy" else "ɡ")
            i += 1
        elif ch == "j":
            out.append("ʤ")
            i += 1
        elif ch == "q":
            out.append("k")
            i += 1
        elif ch == "r":
            out.append("ɹ")
            i += 1
        elif ch == "x":
            out.append("ks")
            i += 1
        elif ch == "y":
            out.append("j" if i == 0 else "i")
            i += 1
        elif ch == "a":
            out.append("A" if silent_e and i == n - 3 else "æ")
            i += 1
        elif ch == "e":
            out.append("i" if silent_e and i == n - 3 else "ɛ")
            i += 1
        elif ch == "i":
            out.append("I" if silent_e and i == n - 3 else "ɪ")
            i += 1
        elif ch == "o":
            out.append(("Q" if british else "O") if silent_e and i == n - 3 else "ɑ")
            i += 1
        elif ch == "u":
            out.append("u" if silent_e and i == n - 3 else "ʌ")
            i += 1
        elif ch in "bdfhklmnpstvwz":
            out.append(ch)
            i += 1
        else:
            i += 1
    return "".join(out)


_COMMON_UPPER_WORDS = frozenset(
    {
        "IN",
        "AT",
        "ON",
        "TO",
        "OF",
        "OR",
        "AN",
        "IS",
        "IT",
        "BE",
        "DO",
        "GO",
        "NO",
        "SO",
        "UP",
        "MY",
        "BY",
        "WE",
        "HE",
        "ME",
        "AS",
        "IF",
        "AM",
        "THE",
        "AND",
        "FOR",
        "NOT",
        "YOU",
        "ARE",
        "ALL",
        "NEW",
        "OLD",
        "MAY",
        "CAN",
        "HAS",
        "WAS",
        "ONE",
        "TWO",
        "OUT",
        "DAY",
        "GET",
        "USE",
        "MAN",
        "WAY",
        "OUR",
        "BUT",
        "HIS",
        "HER",
    }
)


# (US, UK) readings of accented loanwords: CMUdict has no accents, and "résumé" is not "resume".
_LOAN_SINGULARS: dict[str, tuple[str, str]] = {
    "résumé": ("ɹˈɛzəmˌA", "ɹˈɛzjʊmˌA"),
    "resumé": ("ɹˈɛzəmˌA", "ɹˈɛzjʊmˌA"),
    "café": ("kæfˈA", "kˈæfˌA"),
    "entrée": ("ˈɑntɹˌA", "ˈɒntɹˌA"),
    "naïve": ("nIˈiv", "nIˈiːv"),
    "fiancé": ("fˌiɑnsˈA", "fiˈɒnsˌA"),
    "fiancée": ("fˌiɑnsˈA", "fiˈɒnsˌA"),
    "cliché": ("kliʃˈA", "klˈiːʃˌA"),
    "façade": ("fəsˈɑd", "fəsˈɑːd"),
    "attaché": ("ˌætəʃˈA", "ətˈæʃˌA"),
}
# Every plural above adds a /z/ sound.
_LOANWORDS = {
    **_LOAN_SINGULARS,
    **{f"{word}s": (us + "z", uk + "z") for word, (us, uk) in _LOAN_SINGULARS.items()},
}


def _strip_accents(word: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", word) if not unicodedata.combining(c))


def _lookup_word(word: str, *, british: bool = False) -> str:
    if (
        2 <= len(word) <= 4
        and word.isascii()
        and word.isalpha()
        and word.isupper()
        and word not in _COMMON_UPPER_WORDS
    ):
        return " ".join(_lookup_word(ch, british=british) for ch in word.lower())

    clean = word.lower().replace("’", "'")
    if not clean.isascii():
        loan = _LOANWORDS.get(clean)
        if loan:
            return loan[british]
        if clean.endswith("'s") and clean[:-2] in _LOANWORDS:
            return _LOANWORDS[clean[:-2]][british] + "z"
        clean = _strip_accents(clean)
    variants = cmu_lookup(clean)
    if variants:
        return _arpa_to_ipa(variants[0], british=british)

    if clean.endswith("'s") and len(clean) > 2:
        stem = _lookup_word(clean[:-2], british=british)
        if stem:
            tail = stem[-1]
            if tail in "sʃzʒʧʤ":
                return stem + "ɪz"
            if tail in "ptkfθ":
                return stem + "s"
            return stem + "z"

    for suffix, ipa_suffix in (
        ("ing", "ɪŋ"),
        ("ness", "nəs"),
        ("ment", "mənt"),
        ("ly", "li"),
        ("ed", "d"),
        ("es", "ɪz"),
        ("s", "s"),
    ):
        if clean.endswith(suffix) and len(clean) > len(suffix) + 2:
            base = clean[: -len(suffix)]
            base_var = cmu_lookup(base)
            if base_var:
                stem = _arpa_to_ipa(base_var[0], british=british)
                if suffix == "s" and stem:
                    if stem[-1] in "sʃzʒʧʤ":
                        return stem + "ɪz"
                    return stem + ("s" if stem[-1] in "ptkfθ" else "z")
                if suffix == "ed" and stem:
                    if stem[-1] in "td":
                        return stem + "ɪd"
                    return stem + ("t" if stem[-1] in "pkfθsʃʧ" else "d")
                return stem + ipa_suffix

    return _fallback_g2p(clean, british=british)


def _expand_abbrevs(text: str) -> str:
    def _sub(m: re.Match[str]) -> str:
        key = m.group(0).lower()
        return _ABBREVS.get(key, m.group(0))

    text = re.sub(r"\b(e\.g\.|i\.e\.|a\.m\.|p\.m\.)", _sub, text, flags=re.IGNORECASE)
    return _ABBREV_RE.sub(_sub, text)


def phonemize(text: str, *, british: bool = False) -> str:
    """Convert English text into a Kokoro-vocab IPA phoneme string."""
    expanded = _expand_abbrevs(unicodedata.normalize("NFC", text.strip()))
    parts: list[str] = []
    need_space = False
    for m in _TOKEN_RE.finditer(expanded):
        tok = m.group(0)
        if tok in _PUNCT_MAP:
            punct = _PUNCT_MAP[tok]
            if punct in KOKORO_VOCAB:
                parts.append(punct)
                need_space = punct not in '("'
            continue

        if need_space and parts:
            parts.append(" ")

        if tok.startswith("$"):
            words = _currency_words(tok)
            parts.append(" ".join(_lookup_word(w, british=british) for w in words))
        elif tok.endswith("%"):
            words = [*_number_words(tok[:-1]), "percent"]
            parts.append(" ".join(_lookup_word(w, british=british) for w in words))
        elif re.fullmatch(r"\d+(?:st|nd|rd|th)", tok, re.IGNORECASE):
            words = _ordinal_words(int(tok[:-2]))
            parts.append(" ".join(_lookup_word(w, british=british) for w in words))
        elif re.fullmatch(r"\d[\d,]*(?:\.\d+)?", tok):
            words = _number_words(tok)
            parts.append(" ".join(_lookup_word(w, british=british) for w in words))
        elif "-" in tok:
            sub = [_lookup_word(seg, british=british) for seg in tok.split("-") if seg]
            parts.append(" ".join(s for s in sub if s))
        else:
            parts.append(_lookup_word(tok, british=british))
        need_space = True

    ipa = "".join(ch for ch in "".join(parts) if ch in KOKORO_VOCAB and ch != "$")
    return re.sub(r" {2,}", " ", ipa).strip()


def text_to_ids(text: str, *, british: bool = False) -> list[int]:
    """Convert English text to Kokoro vocabulary token IDs (without leading/trailing 0 pad)."""
    return [KOKORO_VOCAB[ch] for ch in phonemize(text, british=british) if ch in KOKORO_VOCAB]


def chunk_phonemes(text: str, *, british: bool = False, max_tokens: int = 450) -> list[list[int]]:
    """Split text into sentence/clause chunks each fitting within Kokoro's 510-token limit."""
    sentences = [s.strip() for s in re.split(r"(?<=[.!?\n])\s+", text.strip()) if s.strip()]
    if not sentences:
        return []
    chunks: list[list[int]] = []
    cur_ids: list[int] = []
    space_id = KOKORO_VOCAB[" "]
    for sent in sentences:
        ids = text_to_ids(sent, british=british)
        if not ids:
            continue
        if len(ids) > max_tokens:
            if cur_ids:
                chunks.append(cur_ids)
                cur_ids = []
            clauses = [c.strip() for c in re.split(r"(?<=[,;:])\s+", sent) if c.strip()]
            for clause in clauses:
                c_ids = text_to_ids(clause, british=british)
                if len(c_ids) <= max_tokens:
                    if c_ids:
                        chunks.append(c_ids)
                else:
                    for start in range(0, len(c_ids), max_tokens):
                        chunks.append(c_ids[start : start + max_tokens])
            continue
        extra = len(ids) + (1 if cur_ids else 0)
        if cur_ids and len(cur_ids) + extra > max_tokens:
            chunks.append(cur_ids)
            cur_ids = list(ids)
        else:
            if cur_ids:
                cur_ids.append(space_id)
            cur_ids.extend(ids)
    if cur_ids:
        chunks.append(cur_ids)
    return chunks
