"""TOEIC Writing test packs: <dir>/writing.json plus the Q1-5 pictures.

The official structure (ETS Global Examinee Handbook, Writing section):

- Questions 1-5, write a sentence based on a picture with two given words; 8 minutes shared by the
  five questions, which can be visited in any order (Back / Next); rated 0-3.
- Questions 6-7, respond to a written request (an e-mail); 10 minutes each; rated 0-4.
- Question 8, write an opinion essay (typically at least 300 words); 30 minutes; rated 0-5.

After Q5 (or when its time runs out) the test never goes back to an earlier question.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from toeic_grader.exams.common import (
    ExamError,
    ValidationReport,
    read_json,
    safe_child,
    schema_errors,
)

WRITING_NAME = "writing.json"
WRITING_QUESTIONS = tuple(range(1, 9))


@dataclass(frozen=True)
class WritingSpec:
    task: str
    max_score: int


SPEC: dict[int, WritingSpec] = {
    **{q: WritingSpec("write_sentence", 3) for q in range(1, 6)},
    6: WritingSpec("respond_email", 4),
    7: WritingSpec("respond_email", 4),
    8: WritingSpec("opinion_essay", 5),
}

# Timed sections: the questions that share one clock, and its length in seconds.
SECTIONS: tuple[tuple[tuple[int, ...], int], ...] = (
    ((1, 2, 3, 4, 5), 8 * 60),
    ((6,), 10 * 60),
    ((7,), 10 * 60),
    ((8,), 30 * 60),
)
ESSAY_MIN_WORDS = 300  # "Typically, an effective essay will contain a minimum of 300 words."


@dataclass(frozen=True)
class WritingPack:
    directory: Path
    data: dict[str, Any]

    @property
    def test_id(self) -> str:
        return str(self.data["test_id"])

    @property
    def title(self) -> str:
        return str(self.data["title"])

    def item(self, q: int) -> dict[str, Any]:
        for item in self.data["items"]:
            if item["q"] == q:
                return dict(item)
        raise KeyError(q)

    def media_path(self, name: str) -> Path | None:
        """Path of a picture referenced by this pack, or None if not referenced/unsafe."""
        if name not in {item.get("image") for item in self.data["items"]}:
            return None
        return safe_child(self.directory, name)


def validate_writing(directory: Path) -> tuple[ValidationReport, dict[str, Any] | None]:
    report = ValidationReport()
    data = read_json(directory / WRITING_NAME, report)
    if data is None:
        return report, None
    for where, gaps in _gaps(data):  # what an imported draft still lacks, said plainly
        report.error(where, ", ".join(gaps))
    if not report.ok:
        return report, None
    schema_errors(data, "writing.schema.json", report)
    if not report.ok:
        return report, None
    seen = [item["q"] for item in data["items"]]
    if sorted(seen) != list(WRITING_QUESTIONS):
        report.error("items", f"phải có đúng các câu 1–8, mỗi câu một lần (đang có {seen})")
    for idx, item in enumerate(data["items"]):
        where = f"items/{idx} (câu {item['q']})"
        if "image" in item:
            path = safe_child(directory, item["image"])
            if path is None:
                report.error(where, f"image trỏ ra ngoài thư mục đề: {item['image']}")
            elif not path.is_file():
                report.error(where, f"image: không tìm thấy file {item['image']}")
        words = item.get("words") or []
        if len(words) == 2 and words[0].strip().lower() == words[1].strip().lower():
            report.error(where, "hai từ cho sẵn trùng nhau")
    return report, data


def _gap_label(idx: int, item: dict[str, Any]) -> str:
    """ "Câu 4" for a question that has a number, else "Câu thứ 4 trong danh sách"."""
    q = item.get("q")
    return f"Câu {q}" if isinstance(q, int) else f"Câu thứ {idx + 1} trong danh sách"


def _gaps(data: Any) -> list[tuple[str, list[str]]]:
    """Empty or missing fields per question, before the schema's less readable messages."""
    items = data.get("items") if isinstance(data, dict) else None
    out = []
    for idx, item in enumerate(items if isinstance(items, list) else []):
        if not isinstance(item, dict):
            continue
        filled = lambda v: isinstance(v, str) and v.strip() != ""  # noqa: E731
        task = item.get("task")
        if task == "write_sentence":
            words = item.get("words")
            gaps = [] if filled(item.get("image")) else ["chưa có tranh"]
            if not (isinstance(words, list) and len(words) == 2 and all(map(filled, words))):
                gaps.append("thiếu hai từ cho sẵn")
        elif task == "respond_email":
            email = item.get("email") if isinstance(item.get("email"), dict) else {}
            gaps = [] if filled(email.get("body")) else ["thiếu nội dung email"]
            if not filled(item.get("directions")):
                gaps.append("thiếu yêu cầu trả lời")
        elif task == "opinion_essay":
            gaps = [] if filled(item.get("question")) else ["thiếu câu hỏi"]
        else:
            continue
        if gaps:
            out.append((_gap_label(idx, item), gaps))
    return out


def load_writing(directory: Path) -> WritingPack:
    report, data = validate_writing(directory)
    if data is None or not report.ok:
        raise ExamError(f"Đề Writing {directory.name} chưa hoàn chỉnh", report)
    data["items"] = sorted(data["items"], key=lambda i: i["q"])
    return WritingPack(directory=directory, data=data)


# --- evidence the app measures itself ----------------------------------------------------------

_TOKEN = re.compile(r"[a-z0-9]+(?:['’-][a-z0-9]+)*")
_SENTENCE_END = re.compile(r"(?<=[.!?])[\"'”’)]*\s+")
# Common irregular forms, so "sit" also finds "sat" (a sentence may change the word's form).
_IRREGULAR = {
    "bad": "worse worst",
    "be": "am is are was were been being",
    "begin": "began begun",
    "bite": "bit bitten",
    "blow": "blew blown",
    "break": "broke broken",
    "bring": "brought",
    "build": "built",
    "buy": "bought",
    "carry": "carried carries",
    "catch": "caught",
    "child": "children",
    "choose": "chose chosen",
    "come": "came",
    "do": "did done does",
    "draw": "drew drawn",
    "drink": "drank drunk",
    "drive": "drove driven",
    "eat": "ate eaten",
    "fall": "fell fallen",
    "feel": "felt",
    "fight": "fought",
    "find": "found",
    "fly": "flew flown flies",
    "foot": "feet",
    "forget": "forgot forgotten",
    "freeze": "froze frozen",
    "get": "got gotten",
    "give": "gave given",
    "go": "went gone goes",
    "good": "better best",
    "grow": "grew grown",
    "half": "halves",
    "hang": "hung",
    "have": "has had",
    "hear": "heard",
    "hide": "hid hidden",
    "hold": "held",
    "keep": "kept",
    "knife": "knives",
    "know": "knew known",
    "lay": "laid",
    "lead": "led",
    "leaf": "leaves",
    "leave": "left",
    "lend": "lent",
    "lie": "lay lain",
    "life": "lives",
    "light": "lit",
    "loaf": "loaves",
    "lose": "lost",
    "make": "made",
    "man": "men",
    "mean": "meant",
    "meet": "met",
    "mouse": "mice",
    "pay": "paid",
    "person": "people",
    "ride": "rode ridden",
    "ring": "rang rung",
    "rise": "rose risen",
    "run": "ran",
    "say": "said",
    "see": "saw seen",
    "sell": "sold",
    "send": "sent",
    "shake": "shook shaken",
    "shelf": "shelves",
    "show": "shown",
    "sing": "sang sung",
    "sit": "sat",
    "sleep": "slept",
    "speak": "spoke spoken",
    "spend": "spent",
    "stand": "stood",
    "steal": "stole stolen",
    "stick": "stuck",
    "sweep": "swept",
    "swim": "swam swum",
    "take": "took taken",
    "teach": "taught",
    "tell": "told",
    "think": "thought",
    "throw": "threw thrown",
    "tooth": "teeth",
    "understand": "understood",
    "wake": "woke woken",
    "wear": "wore worn",
    "wife": "wives",
    "win": "won",
    "woman": "women",
    "write": "wrote written",
}


def word_count(text: str) -> int:
    """Runs of non-space characters with a letter or digit, so a loose "-" or "..." is no word."""
    return sum(1 for token in text.split() if any(c.isalnum() for c in token))


# A full stop that does not end the sentence: titles, "e.g.", initials such as "U.S." or "J."
_INNER_STOP = re.compile(r"(?:^|[\s(\"“])(?:mrs?|ms|dr|prof|e\.g|i\.e|vs)\.$", re.IGNORECASE)
_INITIAL = re.compile(r"(?:^|[\s.(])[A-HJ-Z]\.$")
# These may end one: only when the next sentence starts with a capital ("at 9 a.m. We ...").
_MAYBE_STOP = re.compile(
    r"(?:\b(?:a\.m|p\.m|etc|inc|ltd|co|jr|sr|st|approx)\.|\.\.\.|…)$", re.IGNORECASE
)


def _ends_sentence(before: str, after: str) -> bool:
    if _INNER_STOP.search(before) or _INITIAL.search(before):
        return False
    if re.search(r"(?:^|\s)no\.$", before, re.IGNORECASE) and after[:1].isdigit():
        return False  # "No. 5"
    return not (_MAYBE_STOP.search(before) and after[:1].islower())


def sentence_count(text: str) -> int:
    text = text.strip()
    if not text:
        return 0
    return 1 + sum(
        1
        for m in _SENTENCE_END.finditer(text)
        if text[m.end() :] and _ends_sentence(text[: m.start()], text[m.end() :])
    )


def _forms(word: str) -> set[str]:
    """The given word and its regular (and common irregular) inflections."""
    w = word.lower()
    forms = {w, w + "s", w + "es", w + "ed", w + "d", w + "ing", w + "er", w + "est", w + "ly"}
    if w.endswith("ie"):
        forms.add(w[:-2] + "ying")  # die -> dying
    if w.endswith("e"):
        forms |= {w[:-1] + "ing", w[:-1] + "er", w[:-1] + "est"}
    if w.endswith("y") and len(w) > 2 and w[-2] not in "aeiou":
        forms |= {w[:-1] + "ies", w[:-1] + "ied", w[:-1] + "ier", w[:-1] + "iest", w[:-1] + "ily"}
    if len(w) >= 3 and w[-1] not in "aeiouwxy" and w[-2] in "aeiou" and w[-3] not in "aeiou":
        forms |= {w + w[-1] + "ing", w + w[-1] + "ed", w + w[-1] + "er"}  # run -> running
    forms |= set(_IRREGULAR.get(w, "").split())
    return forms


def find_given(text: str, given: str) -> str | None:
    """Where the answer uses the given word or phrase (any form, any case), or None."""
    text = text.lower().replace("’", "'")
    found = _find_run(_TOKEN.findall(text), given.lower().split())
    if found is None and len(re.split(r"[\s-]+", given.strip())) > 1:
        # "next to" and "next-to", "check-in" and "check in" are the same given phrase
        found = _find_run(
            _TOKEN.findall(text.replace("-", " ")), given.lower().replace("-", " ").split()
        )
    return found


def _find_run(tokens: list[str], words: list[str]) -> str | None:
    wanted = [_forms(w) for w in words]
    for i in range(len(tokens) - len(words) + 1):
        if all(
            tokens[i + k] in wanted[k] or tokens[i + k].removesuffix("'s") in wanted[k]
            for k in range(len(words))
        ):
            return " ".join(tokens[i : i + len(words)])
    return None


def measure(item: dict[str, Any], answer: str) -> dict[str, Any]:
    """Facts about one answer that need no judgement; Claude grades with them, never from them
    alone (an irregular form the table lacks is reported as missing)."""
    text = answer.strip()
    out: dict[str, Any] = {"words": word_count(text), "sentences": sentence_count(text)}
    paragraphs = len([p for p in re.split(r"\n\s*\n", text) if p.strip()])
    if item["task"] == "write_sentence":
        out["given_words"] = [{"word": w, "used_as": find_given(text, w)} for w in item["words"]]
        out["one_sentence"] = out["sentences"] == 1
    elif item["task"] == "respond_email":
        out["paragraphs"] = paragraphs
        out["question_marks"] = text.count("?")
    else:
        out["paragraphs"] = paragraphs
        out["min_words"] = ESSAY_MIN_WORDS
        out["meets_min_words"] = out["words"] >= ESSAY_MIN_WORDS
    return out
