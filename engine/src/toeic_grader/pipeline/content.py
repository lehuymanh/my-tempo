"""Content checks for Q8-10 against `expected_facts` (PLAN_PHASE_2 §2.7)."""

from __future__ import annotations

import re
from typing import Any

from toeic_grader.pipeline.text import normalize, number_words

# Fields of a question's own text. A pack manifest keeps them on the item; a video exam keeps
# them under item["text"] (exams/video_tools.py), so every reader goes through prompt_item().
PROMPT_TEXT_FIELDS = (
    "reference_text",
    "question_text",
    "context",
    "document_text",
    "document_data",
    "scene_notes",
    "expected_facts",
    "false_premise",
)


def prompt_item(item: dict[str, Any], mode: str) -> dict[str, Any]:
    """The item with a video exam's typed text lifted to the top level (a pack item as is).

    A field already on the item wins over the same field under item["text"].
    """
    text = item.get("text")
    if mode != "video" or not isinstance(text, dict):
        return item
    merged = dict(item)
    for key in (*PROMPT_TEXT_FIELDS, "annotations"):
        if key in text and merged.get(key) in (None, "", [], {}):
            merged[key] = text[key]
    return merged


FALSE_PREMISE_CUES = (
    "actually",
    "i'm afraid",
    "im afraid",
    "it's not",
    "its not",
    "that's not",
    "thats not",
    "not quite",
    "not true",
    "not correct",
    "incorrect",
    "no",
    "unfortunately",
    "in fact",
    "included",
    "don't need",
    "dont need",
    "doesn't",
    "isn't",
    "wasn't",
    "won't",
)

_HOURS = [number_words(h) for h in range(1, 13)]
_HOUR_RE = "|".join(sorted(_HOURS, key=len, reverse=True))
_TIME_MENTION = re.compile(
    rf"\b({_HOUR_RE})(?: (o'clock|thirty|fifteen|forty five|oh \w+|twenty|ten|forty|fifty))?"
    rf"(?: (a m|p m|in the morning|in the afternoon|in the evening))?\b"
)
_CLOCK = re.compile(r"^(\d{1,2}):(\d{2})$")


def _variants(value: str) -> set[str]:
    """Spoken forms of one expected value: '9:00' -> 'nine', "nine o'clock", 'nine a m'..."""
    out = {normalize(value)}
    m = _CLOCK.match(value.strip())
    if m:
        h, mm = int(m.group(1)), int(m.group(2))
        hw = number_words(h)
        if mm == 0:
            out |= {
                hw,
                f"{hw} o'clock",
                f"{hw} a m",
                f"{hw} p m",
                f"{hw} in the morning",
                f"{hw} in the afternoon",
                f"{hw} in the evening",
            }
        elif mm == 30:
            out |= {f"half past {hw}"}
        elif mm == 15:
            out |= {f"quarter past {hw}"}
    return {v for v in out if v}


def _contains(haystack: str, needle: str) -> bool:
    return re.search(rf"(?:^| ){re.escape(needle)}(?: |$)", haystack) is not None


def _is_time_fact(values: list[str]) -> bool:
    return any(
        _CLOCK.match(v.strip()) or re.search(r"\b(a\.?m|p\.?m|o'clock)\b", v, re.I) for v in values
    )


def check_facts(transcript: str, facts: list[dict[str, Any]]) -> list[dict[str, Any]]:
    heard = normalize(transcript)
    times_heard = [m.group(0) for m in _TIME_MENTION.finditer(heard)]
    out = []
    for fact in facts:
        values = [str(v) for v in fact["values"]]
        matched = [v for v in values if any(_contains(heard, var) for var in _variants(v))]
        entry: dict[str, Any] = {"label": fact["label"], "expected": values}
        if matched:
            entry["status"] = "found"
            entry["matched"] = matched
        elif _is_time_fact(values) and times_heard:
            entry["status"] = "possibly_wrong"
            entry["heard_times"] = times_heard
        else:
            entry["status"] = "missing"
        out.append(entry)
    return out


def false_premise_cues(transcript: str) -> list[str]:
    heard = normalize(transcript)
    return [c for c in FALSE_PREMISE_CUES if _contains(heard, normalize(c))]


def content_evidence(item: dict[str, Any], transcript: str, mode: str) -> dict[str, Any]:
    task = item.get("task")
    out: dict[str, Any] = {}
    if task == "respond_info":
        facts = item.get("expected_facts") or []
        if facts:
            out["facts"] = check_facts(transcript, facts)
            out["facts_found"] = sum(1 for f in out["facts"] if f["status"] == "found")
            out["facts_total"] = len(facts)
        if item.get("false_premise"):
            out["false_premise"] = True
            out["correction_cues_heard"] = false_premise_cues(transcript)
    elif task == "describe_picture":
        out["note"] = "Content is judged against the image and scene_notes in the grading step."
    if mode == "video" and not item.get("question_text") and not item.get("reference_text"):
        out["content_evidence"] = "weak"
    return out
