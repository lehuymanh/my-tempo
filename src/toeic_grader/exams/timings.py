"""Official TOEIC Speaking structure (SPEC §3). Single source of truth for server and UI."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

Task = Literal[
    "read_aloud", "describe_picture", "respond_questions", "respond_info", "express_opinion"
]

QUESTIONS: tuple[int, ...] = tuple(range(1, 12))

# Q8-10 start with a document-reading period shared by the three questions.
INFO_READING_S = 45
# Q10's question is played twice.
REPEATED_QUESTION = 10


@dataclass(frozen=True)
class QuestionSpec:
    q: int
    task: Task
    prep_s: int
    resp_s: int
    max_score: int


STANDARD: dict[int, QuestionSpec] = {
    1: QuestionSpec(1, "read_aloud", 45, 45, 3),
    2: QuestionSpec(2, "read_aloud", 45, 45, 3),
    3: QuestionSpec(3, "describe_picture", 45, 30, 3),
    4: QuestionSpec(4, "describe_picture", 45, 30, 3),
    5: QuestionSpec(5, "respond_questions", 3, 15, 3),
    6: QuestionSpec(6, "respond_questions", 3, 15, 3),
    7: QuestionSpec(7, "respond_questions", 3, 30, 3),
    8: QuestionSpec(8, "respond_info", 3, 15, 3),
    9: QuestionSpec(9, "respond_info", 3, 15, 3),
    10: QuestionSpec(10, "respond_info", 3, 30, 3),
    11: QuestionSpec(11, "express_opinion", 45, 60, 5),
}

TOTAL_RESPONSE_S = sum(spec.resp_s for spec in STANDARD.values())


def task_for(q: int) -> Task:
    return STANDARD[q].task


def as_public_dict() -> dict[str, object]:
    """Structure exposed to the browser so the UI never hard-codes timings."""
    return {
        "info_reading_s": INFO_READING_S,
        "repeated_question": REPEATED_QUESTION,
        "questions": {
            str(q): {"task": s.task, "prep_s": s.prep_s, "resp_s": s.resp_s}
            for q, s in STANDARD.items()
        },
    }
