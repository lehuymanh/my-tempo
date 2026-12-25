"""Check grades against SPEC 11: the JSON schemas plus the per-task rules they cannot express.

Messages are in English because the reader is Claude (the grader prompt is English too); each one
names the field that is wrong so the model can fix it and resubmit.
"""

from __future__ import annotations

import difflib
import re
import unicodedata
from collections.abc import Iterable
from functools import cache
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from toeic_grader.exams.common import load_schema
from toeic_grader.exams.timings import QUESTIONS, STANDARD

MAX_SUMMARY_POINTS = 3  # overall_strengths / top_priorities (SPEC 11)
MAX_ALTERNATIVE_PHRASES = 3

# P6.3: a model answer must fit the response time. Planned at about 118 words a minute (CEFR B2
# learners, research average) with a second or two to spare; the maximum allows a faster
# speaker (about 135-140 words a minute). Keys are the response time in seconds:
# (target low, target high, maximum).
WORD_BUDGETS: dict[float, tuple[int, int, int]] = {
    15: (25, 30, 35),
    30: (50, 60, 68),
    60: (105, 120, 135),
}
_WORD = re.compile(r"[A-Za-z0-9]+(?:['’][A-Za-z]+)*")


def count_words(text: Any) -> int:
    """Spoken words: "it's" and "o'clock" are one word each, a number is one word."""
    return len(_WORD.findall(text)) if isinstance(text, str) else 0


def word_budget(q: int) -> tuple[int, int, int] | None:
    """(target low, target high, maximum) words of the model answer for question q."""
    if q not in QUESTIONS or STANDARD[q].task == "read_aloud":
        return None
    return WORD_BUDGETS.get(float(STANDARD[q].resp_s))


# Criteria and maximum score per task (SPEC 3 and 11).
CRITERIA: dict[str, tuple[tuple[str, int], ...]] = {
    "read_aloud": (("pronunciation", 3), ("intonation_stress", 3)),
    "describe_picture": (("holistic", 3),),
    "respond_questions": (("holistic", 3),),
    "respond_info": (("holistic", 3),),
    "express_opinion": (("holistic", 5),),
}


@cache
def _validator(name: str) -> Draft202012Validator:
    return Draft202012Validator(load_schema(name))


def _path(err: ValidationError) -> str:
    out = ""
    for part in err.absolute_path:
        out += f"[{part}]" if isinstance(part, int) else (f".{part}" if out else str(part))
    return out or "(top level)"


def _schema_errors(name: str, data: Any) -> list[str]:
    errors = sorted(_validator(name).iter_errors(data), key=lambda e: list(e.absolute_path))
    return [f"{_path(e)}: {e.message}" for e in errors]


# ---- quotes and timestamps (v7-1): an issue must point at something the learner really said ------

_QUOTE_GAP = re.compile(r"\s*(?:…|\.{3,})\s*")  # "a … b": two pieces of the same answer
_NOT_WORD = re.compile(r"[^\w\s]", re.UNICODE)
TIMESTAMP_SLACK_S = 1.0  # the recording may run a little past its last word


def normalize_quote(text: str) -> str:
    """Comparable form of a quote or a transcript: lower case, no punctuation or curly quotes,
    one space between words ("Don't  stop." and "dont stop" are the same words)."""
    t = unicodedata.normalize("NFKC", text).casefold()
    t = re.sub(r"[\u2018\u2019\u02bc'`´]", "", t)  # apostrophes join the word: don't = dont
    t = _NOT_WORD.sub(" ", t.replace("_", " "))
    return " ".join(t.split())


def _shown(text: str, limit: int = 80) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _closest(pieces: list[str], hay: str) -> str | None:
    """The stretch of `hay` that looks most like the first missing piece (for the message)."""
    words = hay.split()
    n = max(1, len(pieces[0].split()))
    grams = [" ".join(words[i : i + n]) for i in range(max(1, len(words) - n + 1))]
    near = difflib.get_close_matches(pieces[0], grams, n=1, cutoff=0.5)
    return near[0] if near else None


def quote_errors(path: str, quote: Any, source: str, where: str, empty_hint: str) -> list[str]:
    """Problem with one `quote`: an empty one is fine; otherwise every piece must be in `source`.

    The comparison ignores capitals, punctuation, curly quotes and extra spaces; "…" lets a quote
    skip words. The message says which quote, where it is expected and how to fix it."""
    if not isinstance(quote, str) or not quote.strip():
        return []
    hay = normalize_quote(source)
    pieces = [p for p in (normalize_quote(x) for x in _QUOTE_GAP.split(quote)) if p]
    glued = hay.replace(" ", "")  # "e-mail" and "email", "T-shirt" and "tshirt" are the same word
    missing = [p for p in pieces if p not in hay and p.replace(" ", "") not in glued]
    if not missing:
        return []
    near = _closest(missing, hay)
    return [
        f'{path}: "{_shown(quote)}" is not in {where}. Copy the learner\'s words as they appear '
        "there (capitals, punctuation, curly quotes and extra spaces do not matter; use … to skip "
        "words)."
        + (f' The closest words there are: "{_shown(near)}".' if near else "")
        + f" {empty_hint}"
    ]


def _speaking_issue_errors(grade: dict[str, Any], evidence: dict[str, Any]) -> list[str]:
    issues = (grade.get("feedback_vi") or {}).get("issues")
    if not isinstance(issues, list):
        return []
    asr = evidence.get("asr") or {}
    text = asr.get("text")
    if not isinstance(text, str):
        text = " ".join(
            str(w.get("w", w.get("word", "")))
            for w in asr.get("words") or []
            if isinstance(w, dict)
        )
    duration = (evidence.get("audio") or {}).get("duration_s")
    errors: list[str] = []
    for i, issue in enumerate(issues):
        if not isinstance(issue, dict):
            continue
        base = f"feedback_vi.issues[{i}]"
        errors += quote_errors(
            f"{base}.quote",
            issue.get("quote"),
            text,
            "the learner's transcript (evidence.asr.text)",
            "If the issue is about delivery rather than words (pace, pauses, a metric), set quote "
            'to "" and give timestamp_s or the metric in problem.',
        )
        t = issue.get("timestamp_s")
        if isinstance(t, (int, float)) and not isinstance(t, bool):
            if t < 0:
                errors.append(
                    f"{base}.timestamp_s: {t:g} is negative; use null or a time in seconds"
                )
            elif isinstance(duration, (int, float)) and t > duration + TIMESTAMP_SLACK_S:
                errors.append(
                    f"{base}.timestamp_s: {t:g} s is after the end of the recording "
                    f"({duration:.1f} s long); use a start time from evidence.asr.words or null"
                )
    return errors


def criteria_for(q: int) -> tuple[tuple[str, int], ...]:
    return CRITERIA[STANDARD[q].task]


def validate_item_grade(q: int, grade: Any, evidence: dict[str, Any] | None = None) -> list[str]:
    """All problems with `grade` for question `q`; an empty list means it can be stored.

    `evidence`: the stored evidence of the answer; with it the quotes must come from the
    transcript and timestamps must fall inside the recording."""
    if q not in QUESTIONS:
        return [f"q: {q} is not a TOEIC Speaking question number (1-11)"]
    errors = _schema_errors("item_grade.schema.json", grade)
    if not isinstance(grade, dict):
        return errors
    task = STANDARD[q].task
    if grade.get("q") != q:
        errors.append(f"q: the grade says {grade.get('q')!r} but it was submitted for Q{q}")
    if grade.get("task") != task:
        errors.append(f"task: Q{q} is '{task}', not {grade.get('task')!r}")
    scores = grade.get("scores")
    if isinstance(scores, list):
        errors.extend(_score_errors(q, task, scores))
    if evidence:
        errors.extend(_speaking_issue_errors(grade, evidence))
    if task == "read_aloud" and grade.get("improved_answer_en") is not None:
        errors.append(f"improved_answer_en: must be null for Q{q} (read aloud)")
    budget = word_budget(q)
    answer = grade.get("improved_answer_en")
    if budget and isinstance(answer, str):
        n, top = count_words(answer), budget[2]
        if n > top:
            errors.append(
                f"improved_answer_en: {n} words, at most {top} for the "
                f"{STANDARD[q].resp_s:g}-second answer of Q{q} (aim for {budget[0]}-{budget[1]}, "
                "about 118 words a minute); "
                "shorten it: keep the learner's ideas, drop extra detail"
            )
    alts = grade.get("alternative_phrases")
    if isinstance(alts, list):
        if task == "read_aloud":
            errors.append(f"alternative_phrases: leave it out for Q{q} (read aloud)")
        elif len(alts) > MAX_ALTERNATIVE_PHRASES:
            errors.append(
                f"alternative_phrases: at most {MAX_ALTERNATIVE_PHRASES} items, got {len(alts)}"
            )
    return errors


def item_grade_notes(q: int, grade: Any) -> list[str]:
    """Advice that does not block saving (a model answer much shorter than the time allows)."""
    budget = word_budget(q)
    answer = grade.get("improved_answer_en") if isinstance(grade, dict) else None
    if not budget or not isinstance(answer, str):
        return []
    n = count_words(answer)
    if n < budget[0] * 0.75:
        return [
            f"improved_answer_en has {n} words; a {STANDARD[q].resp_s:g}-second answer can hold "
            f"{budget[0]}-{budget[1]}. Next time use more of the time with the learner's own ideas."
        ]
    return []


def _score_errors(q: int, task: str, scores: list[Any]) -> list[str]:
    expected = dict(CRITERIA[task])
    names = [s.get("criterion") for s in scores if isinstance(s, dict)]
    wanted = " and ".join(f"'{c}' (0-{m})" for c, m in CRITERIA[task])
    errors: list[str] = []
    if sorted(n for n in names if n is not None) != sorted(expected):
        errors.append(f"scores: Q{q} needs exactly one score for each of {wanted}; got {names}")
    for i, s in enumerate(scores):
        if not isinstance(s, dict):
            continue
        crit, score = s.get("criterion"), s.get("score")
        top = expected.get(crit) if isinstance(crit, str) else None
        if top is not None and isinstance(score, int) and score > top:
            errors.append(f"scores[{i}].score: {score} is above the 0-{top} range for Q{q}")
    return errors


def validate_writing_grade(
    q: int, task: str, max_score: int, grade: Any, answer: str | None = None
) -> list[str]:
    """Problems with a TOEIC Writing grade for question `q` (PLAN_WRITING §3.4).

    `answer`: the learner's text; with it every quote must come from it (the app highlights
    the quote in the answer)."""
    errors = _schema_errors("writing_grade.schema.json", grade)
    if not isinstance(grade, dict):
        return errors
    if grade.get("q") != q:
        errors.append(f"q: the grade says {grade.get('q')!r} but it was submitted for Q{q}")
    if grade.get("task") != task:
        errors.append(f"task: Q{q} is '{task}', not {grade.get('task')!r}")
    score = grade.get("score")
    if isinstance(score, int) and score > max_score:
        errors.append(f"score: {score} is above the 0-{max_score} range for Q{q}")
    issues = (grade.get("feedback_vi") or {}).get("issues")
    if answer is not None and isinstance(issues, list):
        for i, issue in enumerate(issues):
            if isinstance(issue, dict):
                errors += quote_errors(
                    f"feedback_vi.issues[{i}].quote",
                    issue.get("quote"),
                    answer,
                    f"the learner's answer to Q{q}",
                    'If the problem is something missing from the answer, set quote to "" and '
                    "say what is missing in problem.",
                )
    return errors


def validate_summary(summary: Any) -> list[str]:
    errors = _schema_errors("session_summary.schema.json", summary)
    if not isinstance(summary, dict):
        return errors
    for key in ("overall_strengths", "top_priorities"):
        value = summary.get(key)
        if isinstance(value, list) and len(value) > MAX_SUMMARY_POINTS:
            errors.append(f"{key}: at most {MAX_SUMMARY_POINTS} points, got {len(value)}")
    return errors


def score_points(grade: dict[str, Any]) -> int:
    """Raw points of one stored (valid) grade: the sum of its scores."""
    return sum(int(s["score"]) for s in grade["scores"])


def total_raw(grades: Iterable[dict[str, Any]]) -> int:
    return sum(score_points(g) for g in grades)
