"""Check grades against SPEC 11: the JSON schemas plus the per-task rules they cannot express.

Messages are in English because the reader is Claude (the grader prompt is English too); each one
names the field that is wrong so the model can fix it and resubmit.
"""

from __future__ import annotations

from collections.abc import Iterable
from functools import cache
from typing import Any

from jsonschema import Draft202012Validator
from jsonschema.exceptions import ValidationError

from toeic_grader.exams.common import load_schema
from toeic_grader.exams.timings import QUESTIONS, STANDARD

MAX_SUMMARY_POINTS = 3  # overall_strengths / top_priorities (SPEC 11)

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


def criteria_for(q: int) -> tuple[tuple[str, int], ...]:
    return CRITERIA[STANDARD[q].task]


def validate_item_grade(q: int, grade: Any) -> list[str]:
    """All problems with `grade` for question `q`; an empty list means it can be stored."""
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
    if task == "read_aloud" and grade.get("improved_answer_en") is not None:
        errors.append(f"improved_answer_en: must be null for Q{q} (read aloud)")
    return errors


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


def validate_writing_grade(q: int, task: str, max_score: int, grade: Any) -> list[str]:
    """Problems with a TOEIC Writing grade for question `q` (PLAN_WRITING §3.4)."""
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
