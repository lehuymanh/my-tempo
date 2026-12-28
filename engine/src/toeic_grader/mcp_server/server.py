"""`toeic-speaking` MCP server.

Stateless: every tool takes `session_id`, `learner_id` or `exam_id`. It reads and writes the same
SQLite database and data folder as the web app. Heavy libraries (faster-whisper, librosa, numpy,
PyAV) are imported only inside the video-frame tool, so starting the server stays fast.
"""

from __future__ import annotations

import contextlib
import json
import math
from collections.abc import Iterable
from datetime import UTC, datetime
from importlib import resources
from pathlib import Path
from typing import Annotated, Any, Literal

from mcp.server import MCPServer
from mcp.server.mcpserver import Image
from mcp.server.mcpserver.exceptions import ResourceNotFoundError, ToolError
from mcp.types import (
    CallToolResult,
    Completion,
    CompletionArgument,
    ImageContent,
    PromptReference,
    TextContent,
    ToolAnnotations,
)
from pydantic import BaseModel, Field, WithJsonSchema

from toeic_grader import __version__
from toeic_grader.config import AppConfig
from toeic_grader.exams import registry
from toeic_grader.exams.common import ExamError, ValidationReport, load_schema, safe_child
from toeic_grader.exams.timings import QUESTIONS, STANDARD
from toeic_grader.exams.writing import SPEC as WRITING_SPEC
from toeic_grader.grading.report import render_report
from toeic_grader.grading.store import GradeStore, GradingError
from toeic_grader.grading.validate import (
    criteria_for,
    item_grade_notes,
    validate_item_grade,
    validate_summary,
)
from toeic_grader.mcp_server.evidence_view import (
    compact_evidence,
    image_files,
    prompt_materials,
    writing_items,
)
from toeic_grader.paths import mcp_last_call_path
from toeic_grader.sessions import DEFAULT_LEARNER, SessionNotFound, SessionStore
from toeic_grader.writing_sessions import WritingGradeError, WritingStore

SERVER_NAME = "toeic-speaking"
WRITING_TASKS = ("write_sentence", "respond_email", "opinion_essay")
TASKS = (
    "read_aloud",
    "describe_picture",
    "respond_questions",
    "respond_info",
    "express_opinion",
    *WRITING_TASKS,
)
TaskName = Literal[
    "read_aloud",
    "describe_picture",
    "respond_questions",
    "respond_info",
    "express_opinion",
    "write_sentence",
    "respond_email",
    "opinion_essay",
]
TEXT_KEYS = ("reference_text", "question_text", "context", "document_text", "sample_answer_text")

READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)
WRITES = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, idempotent_hint=True, open_world_hint=False
)

INSTRUCTIONS = (
    "Local TOEIC practice app (Speaking and Writing) on the learner's computer. Each job has a "
    "prompt with the exact steps: grade_session (grade a Speaking test), grade_writing (grade a "
    "Writing test), fill_writing_exam (complete a Writing test added from Word, PDF, pictures or "
    "a video), mark_video_exam (timing marks of a Speaking exam video). Follow the matching "
    "prompt even when the learner only pastes a short message; to grade, call "
    "get_grading_guide(kind, session_id) first: it returns the same grading rules and steps as "
    "grade_session / grade_writing. Rules for every job: take ids only "
    "from list_sessions, list_writing_sessions, list_writing_exams or list_video_exams, or from "
    "the learner's message, and never invent one; Writing exam ids look like 'writing:<folder>'. "
    "When a save is rejected nothing is stored: fix exactly the listed problems and call again. "
    "You cannot hear audio: grade Speaking only from the measured evidence. The 0-200 range "
    "comes from the app (submit_session_summary / submit_writing_summary); never compute it. "
    "Talk to the learner in Vietnamese; copy English test text exactly."
)


def _arg_schema(name: str) -> WithJsonSchema:
    """Show Claude the real JSON Schema of a dict argument (the server still validates it)."""
    schema = {k: v for k, v in load_schema(f"{name}.schema.json").items() if not k.startswith("$")}
    return WithJsonSchema(schema)


ItemGradeArg = Annotated[dict[str, Any], _arg_schema("item_grade")]
WritingGradeArg = Annotated[dict[str, Any], _arg_schema("writing_grade")]
SummaryArg = Annotated[dict[str, Any], _arg_schema("session_summary")]


class _Server(MCPServer):
    """Notes the time and name of each tool call (never its arguments) so the app's Settings page
    can tell the learner that Claude really reached the app."""

    def __init__(self, *args: Any, last_call: Path, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._last_call = last_call

    async def call_tool(self, name: str, arguments: dict[str, Any], context: Any = None) -> Any:
        stamp = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        with contextlib.suppress(OSError):
            self._last_call.write_text(json.dumps({"at": stamp, "tool": name}), encoding="utf-8")
        return await super().call_tool(name, arguments, context)


def _lines(exc: Exception) -> str:
    # shortcut: WritingStore joins its problems with "; "; split them back for one-per-line output.
    return "\n- " + "\n- ".join(str(exc).split("; "))


def prompt_file(*parts: str) -> str:
    return (resources.files("toeic_grader") / "prompts").joinpath(*parts).read_text("utf-8")


def _already_graded(graded: Iterable[int]) -> str:
    """Tail of the target line on a retry: the grades a stopped run saved are kept."""
    done = sorted(set(graded))
    if not done:
        return ""
    return (
        f" Already graded: {done}. Keep those grades and grade only the remaining questions "
        "(if none remain, go straight to the summary)."
    )


def grading_prompt(
    kind: str, session_id: str = "", feedback_language: str = "vi", graded: Iterable[int] = ()
) -> str:
    """The text of the `grade_session` / `grade_writing` prompts and of the get_grading_guide
    tool; the app also sends it when it runs Claude Code itself (grading/claude_code.py).
    `graded`: questions of `session_id` that already have a grade (a retry grades the rest)."""
    lang = "Vietnamese" if feedback_language == "vi" else feedback_language
    if kind == "speaking":
        target = (
            f"Grade session `{session_id}`.{_already_graded(graded)}"
            if session_id
            else "Grade the most recent session that has 11 analyzed answers "
            "(call list_sessions to find it)."
        )
        workflow = prompt_file("grade_session.md").replace("{feedback_language}", lang)
        return f"{prompt_file('grader_system.md')}\n\n{workflow}\n\n{target}"
    target = (
        f"Grade Writing test `{session_id}`.{_already_graded(graded)}"
        if session_id
        else "Grade the most recent submitted Writing test (call list_writing_sessions)."
    )
    workflow = prompt_file("grade_writing.md").replace("{feedback_language}", lang)
    return f"{workflow}\n\n{target}"  # self-contained: grader_system.md is about Speaking


# --- output models (become each tool's outputSchema) -------------------------------------


class SessionRow(BaseModel):
    session_id: str
    exam_title: str
    taken_at: str
    status: str = Field(description="recorded / analyzed / graded")
    analyzed_questions: int
    graded_questions: int


class SessionList(BaseModel):
    sessions: list[SessionRow]
    note: str


class ItemOverview(BaseModel):
    q: int
    task: str
    status: str
    duration_s: float | None
    expected_resp_s: float | None
    quality_flags: list[str]
    graded: bool


class SessionOverview(BaseModel):
    session_id: str
    learner_id: str
    exam_title: str
    mode: str
    status: str
    taken_at: str
    items: list[ItemOverview]
    ready_to_grade: bool
    not_analyzed: list[int]
    graded_questions: list[int]
    metric_definitions: dict[str, Any]
    next_step: str


class ItemEvidence(BaseModel):
    session_id: str
    q: int
    task: str
    prompt: dict[str, Any]
    images: list[str] = Field(description="Labels of the images attached as image content")
    evidence: dict[str, Any]
    criteria: list[str]
    max_score: int


class Rubric(BaseModel):
    task: str
    questions: list[int]
    criteria: list[str]
    max_score: int
    rubric_markdown: str


class GradeSaved(BaseModel):
    saved: bool
    q: int
    points: int
    replaced_previous_grade: bool
    summary_removed: bool
    graded_questions: list[int]
    remaining_questions: list[int]
    # Advice that did not block saving (e.g. a model answer much shorter than the time allows).
    notes: list[str] = []


class SummarySaved(BaseModel):
    saved: bool
    raw_total: int
    raw_max: int
    scaled_midpoint: int | None = Field(description="None for a practice session")
    scaled_range: list[int] | None = Field(description="None for a practice session")
    ets_levels: list[int] | None
    label: str
    score_text: str = Field(description="Show this to the learner as is")


class WritingRow(BaseModel):
    session_id: str
    exam_title: str
    taken_at: str
    submitted: bool
    answered_questions: int
    graded: bool


class WritingList(BaseModel):
    sessions: list[WritingRow]


class WritingItem(BaseModel):
    q: int
    task: str
    max_score: int
    prompt: dict[str, Any]
    answer: str
    measured: dict[str, Any] = Field(description="Facts the app measured; check them yourself")
    seconds_on_question: float
    graded: bool


class WritingTest(BaseModel):
    session_id: str
    exam_title: str
    submitted: bool
    items: list[WritingItem]
    images: list[str] = Field(description="Labels of the pictures attached as image content")
    next_step: str


class WritingGradeSaved(BaseModel):
    saved: bool
    q: int
    summary_removed: bool
    graded_questions: list[int]
    remaining_questions: list[int]


class WritingSummarySaved(BaseModel):
    saved: bool
    raw_total: int
    raw_max: int
    scaled_midpoint: int | None = Field(description="None for a practice session")
    scaled_range: list[int] | None = Field(description="None for a practice session")
    label: str
    score_text: str = Field(description="Show this to the learner as is")


class WritingExamRow(BaseModel):
    exam_id: str
    title: str
    ready: bool = Field(description="False: the eight questions are not complete yet")
    problems: list[str]
    has_sources: bool = Field(description="Made from files the learner added")


class WritingExamList(BaseModel):
    exams: list[WritingExamRow]


class WritingSources(BaseModel):
    exam_id: str
    title: str
    files: list[str]
    blocks: list[dict[str, Any]] = Field(description="Text and pictures in reading order")
    images: list[str] = Field(description="Pictures attached as image content, in this order")
    draft: dict[str, Any] = Field(description="The pack as saved now (may be incomplete)")
    problems: list[str]


class WritingExamSaved(BaseModel):
    saved: bool
    ready: bool
    problems: list[str]
    pictures: dict[str, str] = Field(description="Question -> picture file the app cut")


class HistoryRow(BaseModel):
    session_id: str
    exam_title: str
    taken_at: str
    graded_at: str | None
    raw_total: int
    scaled_range: list[int] | None
    item_points: dict[int, int]


class LearnerHistory(BaseModel):
    learner_id: str
    sessions: list[HistoryRow]


class VideoExamRow(BaseModel):
    exam_id: str
    title: str
    has_marks: bool
    missing: list[str]


class VideoExamList(BaseModel):
    exams: list[VideoExamRow]


class VideoExamDraft(BaseModel):
    exam_id: str
    title: str
    items: list[dict[str, Any]]
    missing: list[str]


class MarksDraft(BaseModel):
    exam_id: str
    has_marks: bool
    found: int
    missing: list[int]
    message: str
    items: list[dict[str, Any]]
    notes: dict[str, list[str]]
    adjustments: list[dict[str, Any]]


class MarksSaved(BaseModel):
    saved: bool
    exam_id: str
    replaced: bool
    adjustments: list[dict[str, Any]]
    warnings: list[str]


class TextsSaved(BaseModel):
    saved: bool
    exam_id: str
    q: int
    text: dict[str, str]
    warnings: list[str]


# --- helpers ------------------------------------------------------------------------------


def _missing_for_video(items: list[dict[str, Any]]) -> list[str]:
    by_q = {int(i["q"]): i for i in items}
    out = []
    for q, spec in STANDARD.items():
        item = by_q.get(q)
        if item is None or not item.get("play"):
            out.append(f"Q{q}: no marks")
            continue
        text = item.get("text") or {}
        if spec.task == "read_aloud" and not text.get("reference_text"):
            out.append(f"Q{q}: reference_text")
        if spec.task in ("respond_questions", "respond_info", "express_opinion") and not text.get(
            "question_text"
        ):
            out.append(f"Q{q}: question_text")
        if q in (3, 4, 8) and not item.get("image"):
            out.append(f"Q{q}: image")
    return out


def build_server(config: AppConfig) -> MCPServer:
    sessions = SessionStore(config)
    grades = GradeStore(config)
    writing = WritingStore(config)
    exams_dir = config.paths.resolved_exams_dir
    mcp = _Server(
        SERVER_NAME,
        version=__version__,
        instructions=INSTRUCTIONS,
        last_call=mcp_last_call_path(config.paths.data_dir),
    )

    def session_or_error(session_id: str) -> dict[str, Any]:
        try:
            return sessions.get(session_id)
        except SessionNotFound as exc:
            raise ToolError(f"No session '{session_id}'. Call list_sessions to see ids.") from exc

    def check_q(q: int) -> None:
        if q not in QUESTIONS:
            raise ToolError(f"q must be 1-11, got {q}")

    def exam_folder(snapshot: dict[str, Any]) -> Any:
        try:
            return registry.find(exams_dir, snapshot["exam_id"]).folder
        except KeyError:
            return None

    # --- grading tools (SPEC 8) -------------------------------------------------------

    @mcp.tool(title="List practice sessions", annotations=READ_ONLY)
    def list_sessions(
        learner_id: str | None = None,
        status: Literal["recorded", "analyzed", "graded"] | None = None,
        limit: int = 10,
    ) -> SessionList:
        """Recent practice tests, newest first: id, date, exam, status (recorded / analyzed /
        graded) and how many answers are analyzed and graded. A whole test has 11 answers; a
        practice session holds only the questions the learner picked. Only 'analyzed' or
        'graded' sessions can be graded."""
        rows = grades.list_sessions(learner_id, status, limit)
        return SessionList(
            sessions=[
                SessionRow(
                    session_id=r["id"],
                    exam_title=r["exam_title"] or r["test_id"],
                    taken_at=r["created_at"],
                    status=r["status"],
                    analyzed_questions=r["analyzed_count"],
                    graded_questions=r["graded_count"],
                )
                for r in rows
            ],
            note="'The latest test' means the first session here whose answers are all analyzed.",
        )

    @mcp.tool(title="Session overview", annotations=READ_ONLY)
    def get_session_overview(session_id: str) -> SessionOverview:
        """The exam, the session's questions (11, or fewer in a practice session) with status,
        duration vs. the response window and quality
        flags, which questions are already graded, and the definitions of every metric used in
        the evidence (sent once here, not with each question)."""
        s = session_or_error(session_id)
        graded = grades.grades(session_id)
        not_analyzed = [i["q"] for i in s["items"] if i["status"] != "analyzed"]
        definitions: dict[str, Any] = {}
        for i in s["items"]:
            if i["has_evidence"]:
                definitions = sessions.evidence(session_id, i["q"]).get("metric_definitions", {})
                break
        if not_analyzed:
            next_step = (
                "Not ready: questions " + ", ".join(map(str, not_analyzed)) + " are not analyzed. "
                "Tell the learner to wait for the analysis or run `toeic-app analyze` in the app."
            )
        else:
            todo = [i["q"] for i in s["items"] if i["q"] not in graded]
            next_step = (
                f"Grade questions {todo} with get_item_evidence + submit_item_grade, then call "
                "submit_session_summary."
                if todo
                else "All questions graded; call submit_session_summary (again) to finish."
            )
        return SessionOverview(
            session_id=session_id,
            learner_id=s["learner_id"],
            exam_title=s.get("exam_title") or s["test_id"],
            mode=s["mode"],
            status=s["status"],
            taken_at=s["created_at"],
            items=[
                ItemOverview(
                    q=i["q"],
                    task=i["task"],
                    status=i["status"],
                    duration_s=i["duration_s"],
                    expected_resp_s=i["expected_resp_s"],
                    quality_flags=i["flags"],
                    graded=i["q"] in graded,
                )
                for i in s["items"]
            ],
            ready_to_grade=not not_analyzed,
            not_analyzed=not_analyzed,
            graded_questions=sorted(graded),
            metric_definitions=definitions,
            next_step=next_step,
        )

    @mcp.tool(title="Evidence for one answer", annotations=READ_ONLY)
    def get_item_evidence(session_id: str, q: int) -> Annotated[CallToolResult, ItemEvidence]:
        """Everything measured for one answer (ASR transcript with word timings and
        confidences, fluency, intonation, pronunciation proxies, content checks, quality flags,
        measurement limits) plus the task materials. Q3-4 include the picture and Q8-10 the
        document as images. You cannot hear the audio: grade only from this evidence."""
        check_q(q)
        session_or_error(session_id)
        try:
            ev = sessions.evidence(session_id, q)
        except SessionNotFound as exc:
            raise ToolError(f"Q{q} of {session_id} has no evidence yet (not analyzed).") from exc
        snapshot = sessions.exam_snapshot(session_id)
        prompt = prompt_materials(snapshot, q)
        pics = image_files(
            snapshot, q, exam_folder(snapshot), sessions=sessions, session_id=session_id
        )
        if not pics and STANDARD[q].task == "describe_picture":
            prompt["image_note"] = "The picture file is missing: judge content with low confidence."
        crit = criteria_for(q)
        result = ItemEvidence(
            session_id=session_id,
            q=q,
            task=STANDARD[q].task,
            prompt=prompt,
            images=[label for label, _ in pics],
            evidence=compact_evidence(ev, config.asr.low_conf_p),
            criteria=[c for c, _ in crit],
            max_score=max(m for _, m in crit),
        )
        content: list[TextContent | ImageContent] = [
            TextContent(type="text", text=result.model_dump_json(indent=1))
        ]
        for _label, path in pics:
            fmt = path.suffix.lower().lstrip(".").replace("jpg", "jpeg")
            content.append(Image(data=path.read_bytes(), format=fmt).to_image_content())
        return CallToolResult(content=content, structured_content=result.model_dump(mode="json"))

    @mcp.tool(title="Rubric for a task type", annotations=READ_ONLY)
    def get_rubric(task: TaskName) -> Rubric:
        """The paraphrased ETS scoring guide for one task type, with the score scale, the
        capping rules and what to look for. Call once per task type before grading it. Speaking
        tasks: read_aloud ... express_opinion; Writing: write_sentence, respond_email,
        opinion_essay."""
        if task in WRITING_TASKS:
            wqs = [q for q, spec in WRITING_SPEC.items() if spec.task == task]
            return Rubric(
                task=task,
                questions=wqs,
                criteria=["holistic"],
                max_score=WRITING_SPEC[wqs[0]].max_score,
                rubric_markdown=prompt_file("rubrics", f"{task}.md"),
            )
        qs = [q for q, spec in STANDARD.items() if spec.task == task]
        crit = criteria_for(qs[0])
        return Rubric(
            task=task,
            questions=qs,
            criteria=[c for c, _ in crit],
            max_score=max(m for _, m in crit),
            rubric_markdown=prompt_file("rubrics", f"{task}.md"),
        )

    def graded_questions(kind: str, session_id: str) -> list[int]:
        """Questions of the session that already have a grade. Raises SessionNotFound."""
        if kind == "writing":
            writing.questions(session_id)  # unknown id -> SessionNotFound
            return sorted(writing.grades(session_id))
        return sorted(grades.grades(session_id))

    @mcp.tool(title="Grading rules and steps", annotations=READ_ONLY)
    def get_grading_guide(kind: Literal["speaking", "writing"], session_id: str = "") -> str:
        """Call this FIRST when asked to grade a test: the full grading guide (rater rules,
        workflow, rules that take precedence) the app uses for its own grading, the same text as
        the grade_session / grade_writing prompts. kind: 'speaking' or 'writing'. With a
        session_id the last line names it and lists questions already graded, so a retry grades
        only the rest. Follow it exactly."""
        done: list[int] = []
        if session_id:
            try:
                done = graded_questions(kind, session_id)
            except SessionNotFound as exc:
                lister = "list_writing_sessions" if kind == "writing" else "list_sessions"
                raise ToolError(
                    f"No {kind} test '{session_id}'. Call {lister} to see ids."
                ) from exc
        return grading_prompt(kind, session_id, graded=done)

    @mcp.tool(title="Save the grade of one answer", annotations=WRITES)
    def submit_item_grade(
        session_id: str, q: int, grade: ItemGradeArg, model: str | None = None
    ) -> GradeSaved:
        """Validate and store the grade of one answer. `grade` must follow the ItemGrade schema
        (SPEC 11): Q1-2 two scores 'pronunciation' and 'intonation_stress' (0-3) and
        improved_answer_en null; Q3-10 one 'holistic' score 0-3; Q11 one 'holistic' 0-5.
        improved_answer_en must fit the response time (at most 35 words for 15 s, 68 for 30 s,
        135 for 60 s); optional alternative_phrases (at most 3) for Q3-11.
        Feedback in Vietnamese. On error nothing is saved and every problem is listed: fix them
        and call again. `model`: optionally the name of the model doing the grading."""
        check_q(q)
        session_or_error(session_id)
        try:
            stored: dict[str, Any] | None = sessions.evidence(session_id, q)
        except SessionNotFound:
            stored = None  # no evidence yet: save_item_grade refuses with its own message
        errors = validate_item_grade(q, grade, stored)
        if errors:
            raise ToolError(
                f"Grade for Q{q} rejected, nothing saved. Fix and resubmit:\n- "
                + "\n- ".join(errors)
            )
        try:
            res = grades.save_item_grade(session_id, q, grade, "mcp", model)
        except GradingError as exc:
            raise ToolError(str(exc)) from exc
        return GradeSaved(q=q, notes=item_grade_notes(q, grade), **res)

    @mcp.tool(title="Save the session summary", annotations=WRITES)
    def submit_session_summary(session_id: str, summary: SummaryArg) -> SummarySaved:
        """After every question of the session is graded: validate and store the overall
        feedback (SessionSummary schema: overall_strengths and top_priorities at most 3
        Vietnamese strings each, study_plan_7_days, confidence_note, items_needing_human_review).
        Returns the raw total and, for a whole test, the provisional 0-200 range computed by the
        app; show score_text as is."""
        session_or_error(session_id)
        errors = validate_summary(summary)
        if errors:
            raise ToolError(
                "Summary rejected, nothing saved. Fix and resubmit:\n- " + "\n- ".join(errors)
            )
        try:
            res = grades.save_summary(session_id, summary)
        except GradingError as exc:
            raise ToolError(str(exc)) from exc
        return SummarySaved(**res)

    # --- TOEIC Writing -------------------------------------------------------------------------

    def writing_or_error(session_id: str) -> dict[str, Any]:
        try:
            return writing.get(session_id)
        except SessionNotFound as exc:
            raise ToolError(
                f"No Writing test '{session_id}'. Call list_writing_sessions to see ids."
            ) from exc

    @mcp.tool(title="List TOEIC Writing tests", annotations=READ_ONLY)
    def list_writing_sessions(limit: int = 10) -> WritingList:
        """Recent TOEIC Writing practice tests, newest first. Only submitted tests can be
        graded; 'the latest test' means the first submitted one here."""
        return WritingList(
            sessions=[
                WritingRow(
                    session_id=r["id"],
                    exam_title=r["exam_title"] or r["test_id"],
                    taken_at=r["created_at"],
                    submitted=r["completed_at"] is not None,
                    answered_questions=r["answered_count"],
                    graded=r["graded_at"] is not None,
                )
                for r in writing.list(limit)
            ]
        )

    @mcp.tool(title="A TOEIC Writing test to grade", annotations=READ_ONLY)
    def get_writing_test(session_id: str) -> Annotated[CallToolResult, WritingTest]:
        """The session's prompts (8, or fewer in a practice session), the learner's typed answers,
        the facts the app measured (word and sentence counts, whether the given words appear,
        essay length) and the pictures of Questions 1-5 as images, in question order."""
        writing_or_error(session_id)
        w, rows, pic_by_q = writing_items(writing, session_id)
        pics = [(f"Q{q} picture", path) for q, path in pic_by_q.items()]
        submitted = w["completed_at"] is not None
        result = WritingTest(
            session_id=session_id,
            exam_title=w["exam_title"] or w["test_id"],
            submitted=submitted,
            items=[WritingItem(**r) for r in rows],
            images=[label for label, _ in pics],
            next_step="Call get_rubric for each Writing task in it, then submit_writing_grade "
            f"for Q{', Q'.join(str(r['q']) for r in rows)}, then submit_writing_summary."
            if submitted
            else "Not submitted: ask the learner to submit the test in the app first.",
        )
        content: list[TextContent | ImageContent] = [
            TextContent(type="text", text=result.model_dump_json(indent=1))
        ]
        for label, path in pics:
            fmt = path.suffix.lower().lstrip(".").replace("jpg", "jpeg")
            content.append(TextContent(type="text", text=label))
            content.append(Image(data=path.read_bytes(), format=fmt).to_image_content())
        return CallToolResult(content=content, structured_content=result.model_dump(mode="json"))

    @mcp.tool(title="Save the grade of one Writing answer", annotations=WRITES)
    def submit_writing_grade(
        session_id: str, q: int, grade: WritingGradeArg, model: str | None = None
    ) -> WritingGradeSaved:
        """Validate and store the grade of one Writing answer (WritingGrade schema): q, task,
        score (Q1-5 0-3, Q6-7 0-4, Q8 0-5), rationale, confidence, limitations, feedback_vi
        {strengths, issues [{quote, problem, fix}], practice}, corrected_en, sample_en. Each
        issue's quote must copy the learner's words exactly. On error nothing is saved and
        every problem is listed: fix them and call again."""
        writing_or_error(session_id)
        try:
            res = writing.save_grade(session_id, q, grade, "mcp", model)
        except WritingGradeError as exc:
            raise ToolError(
                f"Grade for Q{q} rejected, nothing saved. Fix and resubmit:{_lines(exc)}"
            ) from exc
        return WritingGradeSaved(q=q, **res)

    @mcp.tool(title="Save the Writing test summary", annotations=WRITES)
    def submit_writing_summary(session_id: str, summary: SummaryArg) -> WritingSummarySaved:
        """After every question of the session is graded: store the overall feedback
        (SessionSummary schema:
        overall_strengths and top_priorities at most 3 Vietnamese strings each,
        study_plan_7_days, confidence_note, items_needing_human_review with question numbers
        1-8). Returns the raw total and, for a whole test, the app's provisional 0-200 range;
        show score_text as is."""
        writing_or_error(session_id)
        try:
            res = writing.save_summary(session_id, summary)
        except WritingGradeError as exc:
            raise ToolError(
                f"Summary rejected, nothing saved. Fix and resubmit:{_lines(exc)}"
            ) from exc
        if res["scaled_range"] is None:
            text = f"{res['raw_total']}/{res['raw_max']} điểm thô. {res['label']}"
        else:
            lo, hi = res["scaled_range"]
            text = f"{lo}–{hi} (Writing, thang 0–200). {res['label']}"
        return WritingSummarySaved(**res, score_text=text)

    def writing_exam(exam_id: str) -> registry.ExamEntry:
        try:
            entry = registry.find(exams_dir, exam_id)
        except KeyError as exc:
            raise ToolError(f"No exam '{exam_id}'. Call list_writing_exams.") from exc
        if entry.kind != "writing":
            raise ToolError(f"'{exam_id}' is not a Writing test")
        return entry

    @mcp.tool(title="List TOEIC Writing tests in the app", annotations=READ_ONLY)
    def list_writing_exams() -> WritingExamList:
        """Writing tests the learner can take. ready=false is a draft made from files the
        learner added (Word, PDF, pictures): complete it with get_writing_sources and
        save_writing_exam."""
        from toeic_grader.exams.writing_import import SOURCES

        return WritingExamList(
            exams=[
                WritingExamRow(
                    exam_id=e.id,
                    title=e.title,
                    ready=e.ready,
                    problems=list(e.problems),
                    has_sources=(e.folder / SOURCES).is_dir(),
                )
                for e in registry.discover(exams_dir)
                if e.kind == "writing"
            ]
        )

    @mcp.tool(title="Files a Writing test was made from", annotations=READ_ONLY)
    def get_writing_sources(exam_id: str) -> Annotated[CallToolResult, WritingSources]:
        """The text and page pictures read from the learner's Word/PDF/picture files, or one
        picture per screen of a test video (blocks carry `at_s`, the time in the video), the
        draft of the eight questions as saved now and what is still wrong with it. Each picture
        comes as image content after a text line with its name (use that name in
        save_writing_exam). A video's first screens are usually directions and sample answers
        may follow the questions: take only the prompts."""
        from toeic_grader.exams import writing_import
        from toeic_grader.exams.common import safe_child
        from toeic_grader.exams.writing import validate_writing

        entry = writing_exam(exam_id)
        src = writing_import.sources(entry.folder)
        try:
            draft = writing_import.raw_pack(entry.folder)
        except ExamError as exc:
            raise ToolError(str(exc)) from exc
        names = [b["image"] for b in src["blocks"] if "image" in b]
        names = names[: writing_import.MAX_VIDEO_FRAMES]
        result = WritingSources(
            exam_id=exam_id,
            title=entry.title,
            files=src["files"],
            blocks=src["blocks"],
            images=names,
            draft=draft,
            problems=validate_writing(entry.folder)[0].errors,
        )
        content: list[TextContent | ImageContent] = [
            TextContent(type="text", text=result.model_dump_json(indent=1))
        ]
        for name in names:
            path = safe_child(entry.folder, name)
            if path is None or not path.is_file():
                continue
            fmt = path.suffix.lower().lstrip(".").replace("jpg", "jpeg")
            content.append(TextContent(type="text", text=name))
            content.append(Image(data=path.read_bytes(), format=fmt).to_image_content())
        return CallToolResult(content=content, structured_content=result.model_dump(mode="json"))

    @mcp.tool(title="Save the questions of a Writing test", annotations=WRITES)
    def save_writing_exam(
        exam_id: str, title: str, items: list[dict[str, Any]]
    ) -> WritingExamSaved:
        """Store all eight questions (writing.json items): Q1-5 {q, task: "write_sentence",
        image, words: [two words or phrases]}; Q6-7 {q, task: "respond_email", email: {subject,
        sent, body}, directions} (no from/to: the app leaves them out); Q8 {q, task:
        "opinion_essay", question}. A picture with the two words printed under it is cropped
        above that caption. A Q1-5
        `image` is a picture name from get_writing_sources, or {"source": name, "crop": [left,
        top, right, bottom]} with fractions 0-1 of that picture to cut the question's picture out
        of a page. Copy the test's English text exactly. Returns what is still wrong (saved
        anyway); ready=true means the learner can take the test."""
        from toeic_grader.exams import manage, writing_import  # numpy: keep startup light
        from toeic_grader.exams.split_exam import encode_png

        entry = writing_exam(exam_id)
        if manage.is_builtin(entry):
            raise ToolError("This is the app's built-in sample test; it cannot be changed.")
        pictures: dict[str, str] = {}
        fixed: list[dict[str, Any]] = []
        pending: list[tuple[int, str, list[float]]] = []
        try:
            old = writing_import.raw_pack(entry.folder)
            if not isinstance(items, list):
                raise ValueError("items must be a list")
            for idx, item in enumerate(items):
                if not isinstance(item, dict):
                    raise ValueError(f"item {idx + 1} must be an object")
                image = item.get("image")
                if isinstance(image, dict):
                    raw_q = item.get("q")
                    if (
                        isinstance(raw_q, bool)
                        or not isinstance(raw_q, int)
                        or raw_q not in range(1, 6)
                    ):
                        raise ValueError(f"crop q must be 1-5, got {raw_q!r}")
                    source = str(image.get("source", ""))
                    src_path = safe_child(entry.folder, source)
                    if src_path is None or not src_path.is_file():
                        raise ExamError(f"Không có ảnh {source} trong đề")
                    raw_crop = image.get("crop")
                    crop = [float(v) for v in (raw_crop if raw_crop is not None else [0, 0, 1, 1])]
                    if (
                        len(crop) != 4
                        or not all(math.isfinite(v) for v in crop)
                        or not 0 <= crop[0] < crop[2] <= 1
                        or not 0 <= crop[1] < crop[3] <= 1
                    ):
                        raise ExamError("crop phải là [trái, trên, phải, dưới], mỗi số từ 0 đến 1")
                    name = f"q{raw_q}.png"
                    pending.append((raw_q, source, crop))
                    item = {**item, "image": name}
                    pictures[f"Q{raw_q}"] = name
                fixed.append(item)

            # Decode and encode every crop before modifying any q*.png on disk.
            import numpy as np

            rendered: list[tuple[Path, bytes]] = []
            for q, source, box in pending:
                src_path = safe_child(entry.folder, source)
                assert src_path is not None
                rgb = writing_import.read_rgb(src_path)
                h, w, _ = rgb.shape
                part = rgb[
                    int(box[1] * h) : max(int(box[3] * h), int(box[1] * h) + 1),
                    int(box[0] * w) : max(int(box[2] * w), int(box[0] * w) + 1),
                ]
                png = encode_png(np.ascontiguousarray(part))
                if (
                    len(png) > writing_import.MAX_FILE_BYTES
                    or writing_import.image_ext(png) != "png"
                ):
                    raise ExamError("Ảnh phải là PNG và nhỏ hơn 25 MB")
                rendered.append((entry.folder / f"q{q}.png", png))

            backups: dict[Path, bytes | None] = {}
            try:
                for path, png in rendered:
                    if path not in backups:
                        backups[path] = path.read_bytes() if path.is_file() else None
                    path.write_bytes(png)
                report = writing_import.save_pack(
                    entry.folder, {**old, "title": title, "items": fixed}
                )
            except Exception:
                for path, orig in backups.items():
                    with contextlib.suppress(OSError):
                        if orig is None:
                            path.unlink(missing_ok=True)
                        else:
                            path.write_bytes(orig)
                raise
        except (ExamError, ValueError, TypeError) as exc:
            raise ToolError(f"Nothing saved: {exc}") from exc
        return WritingExamSaved(
            saved=True, ready=report.ok, problems=report.errors, pictures=pictures
        )

    @mcp.tool(title="Learner's past results", annotations=READ_ONLY)
    def get_learner_history(learner_id: str = DEFAULT_LEARNER, limit: int = 10) -> LearnerHistory:
        """Earlier graded tests of a learner (raw total, provisional range, points per question),
        newest first, to comment on progress. The app has one learner by default: 'default'."""
        rows = grades.learner_history(learner_id, limit)
        return LearnerHistory(learner_id=learner_id, sessions=[HistoryRow(**r) for r in rows])

    # --- video exam tools ------------------------------------------------------------------

    def video_entry(exam_id: str) -> registry.ExamEntry:
        try:
            entry = registry.find(exams_dir, exam_id)
        except KeyError as exc:
            raise ToolError(f"No exam '{exam_id}'. Call list_video_exams.") from exc
        if entry.video is None:
            raise ToolError(f"'{exam_id}' is not a video exam")
        return entry

    def timing_data(entry: registry.ExamEntry) -> dict[str, Any]:
        from toeic_grader.exams.timing import timing_path_for

        path = timing_path_for(entry.video)  # type: ignore[arg-type]
        if not path.is_file():
            raise ToolError("This video has no marks yet: mark it in the app first.")
        data: dict[str, Any] = json.loads(path.read_text("utf-8"))
        return data

    @mcp.tool(title="List video exams", annotations=READ_ONLY)
    def list_video_exams() -> VideoExamList:
        """Exam videos imported into the app, whether they have timing marks, and which prompt
        texts or images are still missing (what get_video_frame + save_exam_texts can fill)."""
        rows = []
        for entry in registry.discover(exams_dir):
            if entry.kind != "video":
                continue
            try:
                items = timing_data(entry)["items"]
                rows.append(
                    VideoExamRow(
                        exam_id=entry.id,
                        title=entry.title,
                        has_marks=True,
                        missing=_missing_for_video(items),
                    )
                )
            except (ToolError, json.JSONDecodeError, KeyError):
                rows.append(
                    VideoExamRow(
                        exam_id=entry.id,
                        title=entry.title,
                        has_marks=False,
                        missing=["timing marks"],
                    )
                )
        return VideoExamList(exams=rows)

    @mcp.tool(title="Video exam draft", annotations=READ_ONLY)
    def get_video_exam_draft(exam_id: str) -> VideoExamDraft:
        """Marks and prompt texts of the 11 questions of a video exam (play segments, countdown
        marks, sample-answer segments, texts typed or transcribed so far)."""
        entry = video_entry(exam_id)
        data = timing_data(entry)
        items = [
            {
                "q": i["q"],
                "task": i["task"],
                "play": i.get("play"),
                "prep_video_start": i.get("prep_video_start"),
                "reading_video_start": i.get("reading_video_start"),
                "sample_answer": i.get("sample_answer", []),
                "has_image": bool(i.get("image")),
                "text": i.get("text", {}),
            }
            for i in data["items"]
        ]
        return VideoExamDraft(
            exam_id=exam_id,
            title=data.get("title") or entry.title,
            items=items,
            missing=_missing_for_video(data["items"]),
        )

    @mcp.tool(title="Frame of a video exam", annotations=READ_ONLY)
    def get_video_frame(exam_id: str, q: int, at_s: float | None = None) -> Image:
        """A still of the exam video for question q, by default when its prompt is on screen
        (middle of the preparation countdown; the document for Q8). Read the passage (Q1-2),
        the question and context (Q5-7, Q11) or the document (Q8) from it. `at_s` picks
        another time in seconds."""
        from toeic_grader.exams.split_exam import encode_png, frame_time, grab_frame

        check_q(q)
        entry = video_entry(exam_id)
        t = at_s
        if t is None:  # marks are needed only to find the default moment
            item = next((i for i in timing_data(entry)["items"] if int(i["q"]) == q), None)
            t = frame_time(item) if item else None
        if t is None:
            raise ToolError(f"Q{q} has no marks; pass at_s.")
        try:
            rgb = grab_frame(entry.video, max(0.0, float(t)), max_width=1568)  # type: ignore[arg-type]
        except ExamError as exc:
            raise ToolError(str(exc)) from exc
        return Image(data=encode_png(rgb), format="png")

    @mcp.tool(title="Draft timing marks of a video exam", annotations=READ_ONLY)
    def suggest_video_marks(exam_id: str) -> MarksDraft:
        """Draft the 11 questions' marks from the beeps in the video's soundtrack (a few seconds;
        nothing is saved). Returns timing items for the questions found, per-question notes, the
        questions still missing, and `adjustments`: countdowns the video shows shorter or longer
        than the official time, which the app tops up or cuts during the exam."""
        from toeic_grader.exams.auto_apply import auto_mark
        from toeic_grader.exams.timing import timing_path_for

        entry = video_entry(exam_id)
        video = entry.video
        assert video is not None
        result = auto_mark(video, title=entry.title, save=False)
        if result.status == "error":
            raise ToolError(result.message)
        draft = result.draft or {"items": []}
        return MarksDraft(
            exam_id=exam_id,
            has_marks=timing_path_for(video).is_file(),
            found=result.found,
            missing=result.missing,
            message=result.message,
            items=draft["items"],
            notes=result.notes,
            adjustments=result.adjustments,
        )

    @mcp.tool(title="Save timing marks of a video exam", annotations=WRITES)
    def save_video_marks(
        exam_id: str,
        items: list[dict[str, Any]],
        title: str | None = None,
        replace: bool = False,
    ) -> MarksSaved:
        """Save the marks of all 11 questions (the timing-file items: q, play segments in seconds,
        optional prep_video_start, reading_video_start for Q8, sample_answer). task, prep_s and
        resp_s default to the official values. Checked like the app's Save button; nothing is
        written on an error. A video that already has marks is replaced only with replace=true,
        and then prompt texts, images and teacher-review segments already saved are kept."""
        from toeic_grader.exams.auto_apply import check_and_save, countdown_adjustments
        from toeic_grader.exams.timing import timing_file_lock, timing_path_for

        entry = video_entry(exam_id)
        video = entry.video
        assert video is not None
        path = timing_path_for(video)
        # One read-modify-write across processes so concurrent saves are not lost.
        with timing_file_lock(path):
            old: dict[str, Any] = {}
            if path.is_file():
                if not replace:
                    raise ToolError(
                        "This video already has marks. Pass replace=true to overwrite them "
                        "(prompt texts, images and teacher-review segments are kept)."
                    )
                try:
                    old = json.loads(path.read_text("utf-8"))
                except (json.JSONDecodeError, UnicodeDecodeError):
                    old = {}
            old_items = {int(i["q"]): i for i in old.get("items", []) if "q" in i}
            merged = []
            for raw in items:
                if not isinstance(raw, dict) or "q" not in raw:
                    raise ToolError("Every item needs q (1-11)")
                item = dict(raw)
                q = int(item["q"])
                check_q(q)
                spec = STANDARD[q]
                item["q"] = q
                item.setdefault("task", spec.task)
                item.setdefault("prep_s", spec.prep_s)
                item.setdefault("resp_s", spec.resp_s)
                for key in ("text", "image", "teacher_review"):
                    if key not in item and key in old_items.get(q, {}):
                        item[key] = old_items[q][key]
                merged.append(item)
            data: dict[str, Any] = {"video": video.name}
            for key in ("title", "custom_timing", "timer_mask"):
                if key in old:
                    data[key] = old[key]
            if title:
                data["title"] = title
            data.setdefault("title", entry.title)
            data["items"] = sorted(merged, key=lambda i: i["q"])
            report, saved = check_and_save(video, data, save=True)
            if not saved:
                raise ToolError("Not saved: " + "; ".join(report.errors))
        return MarksSaved(
            saved=True,
            exam_id=exam_id,
            replaced=bool(old),
            adjustments=countdown_adjustments(data["items"]),
            warnings=report.warnings,
        )

    @mcp.tool(title="Save prompt texts of a video exam", annotations=WRITES)
    def save_exam_texts(exam_id: str, q: int, text: dict[str, str]) -> TextsSaved:
        """Write prompt texts for one question of a video exam: reference_text (Q1-2 passage),
        question_text, context (Q5-7), document_text (Q8), sample_answer_text. Copy on-screen
        text verbatim; only the given keys change; an empty string removes a key."""
        from toeic_grader.exams.timing import (
            timing_file_lock,
            timing_path_for,
            validate_timing_data,
            write_timing,
        )

        check_q(q)
        bad = [k for k in text if k not in TEXT_KEYS]
        if bad:
            raise ToolError(f"Unknown text keys {bad}; allowed: {list(TEXT_KEYS)}")
        entry = video_entry(exam_id)
        assert entry.video is not None
        # One read-modify-write across processes so concurrent saves are not lost.
        with timing_file_lock(timing_path_for(entry.video)):
            data = timing_data(entry)
            item = next((i for i in data["items"] if int(i["q"]) == q), None)
            if item is None:
                raise ToolError(f"Q{q} is not in this exam's marks")
            current = dict(item.get("text") or {})
            for key, value in text.items():
                if value.strip():
                    current[key] = value.strip()
                else:
                    current.pop(key, None)
            if current:
                item["text"] = current
            else:
                item.pop("text", None)
            report = ValidationReport()
            validate_timing_data(data, entry.folder, report, probe=False)
            if not report.ok:
                raise ToolError("Not saved: " + "; ".join(report.errors))
            write_timing(entry.video, data)  # type: ignore[arg-type]
        return TextsSaved(saved=True, exam_id=exam_id, q=q, text=current, warnings=report.warnings)

    # --- resources and prompt ---------------------------------------------------------

    @mcp.resource("toeic://rubric/{task}", mime_type="text/markdown", title="TOEIC rubric")
    def rubric_resource(task: str) -> str:
        if task not in TASKS:
            raise ResourceNotFoundError(f"unknown task {task}")
        return prompt_file("rubrics", f"{task}.md")

    @mcp.resource(
        "toeic://sessions/{session_id}/report", mime_type="text/markdown", title="Graded report"
    )
    def report_resource(session_id: str) -> str:
        try:
            s = sessions.get(session_id)
        except SessionNotFound as exc:
            raise ResourceNotFoundError(f"no session {session_id}") from exc
        return render_report(s, grades.grades(session_id), grades.summary(session_id))

    @mcp.prompt(title="Grade a TOEIC Speaking test")
    def grade_session(session_id: str = "", feedback_language: str = "vi") -> str:
        """Grade one practice test end to end (the latest analyzed one if no id is given)."""
        return grading_prompt(
            "speaking", session_id, feedback_language, prompt_graded("speaking", session_id)
        )

    @mcp.prompt(title="Grade a TOEIC Writing test")
    def grade_writing(session_id: str = "", feedback_language: str = "vi") -> str:
        """Grade one Writing practice test end to end (the latest submitted one if no id)."""
        return grading_prompt(
            "writing", session_id, feedback_language, prompt_graded("writing", session_id)
        )

    def prompt_graded(kind: str, session_id: str) -> list[int]:
        # A prompt never fails on a wrong id: the workflow's first tool call reports it.
        if not session_id:
            return []
        try:
            return graded_questions(kind, session_id)
        except SessionNotFound:
            return []

    @mcp.prompt(title="Complete a TOEIC Writing test from its files")
    def fill_writing_exam(exam_id: str = "") -> str:
        """Read the files a Writing test was made from and save its eight questions."""
        target = (
            f"Complete Writing exam `{exam_id}`."
            if exam_id
            else "Complete the Writing exam the learner names; call list_writing_exams and pick "
            "the one with ready=false if only one is incomplete, otherwise ask which one."
        )
        return f"{prompt_file('fill_writing_exam.md')}\n\n{target}"

    @mcp.prompt(title="Mark the timings of a Speaking exam video")
    def mark_video_exam(exam_id: str = "") -> str:
        """Draft, check and save the 11 questions' timing marks and prompt texts of a video."""
        target = (
            f"Mark video exam `{exam_id}`."
            if exam_id
            else "Mark the video exam the learner names (call list_video_exams)."
        )
        return f"{prompt_file('mark_video_exam.md')}\n\n{target}"

    @mcp.completion()
    async def complete_ids(
        ref: Any, argument: CompletionArgument, context: Any
    ) -> Completion | None:
        """Offer real ids for the prompts' session_id / exam_id arguments."""
        if not isinstance(ref, PromptReference):
            return None
        typed = argument.value or ""
        if argument.name == "session_id" and ref.name == "grade_session":
            ids = [r["id"] for r in grades.list_sessions(None, "analyzed", 20)]
        elif argument.name == "session_id" and ref.name == "grade_writing":
            ids = [r["id"] for r in writing.list(20) if r["completed_at"]]
        elif argument.name == "exam_id" and ref.name == "fill_writing_exam":
            ids = [e.id for e in registry.discover(exams_dir) if e.kind == "writing"]
        elif argument.name == "exam_id" and ref.name == "mark_video_exam":
            ids = [e.id for e in registry.discover(exams_dir) if e.kind == "video"]
        else:
            return None
        values = [i for i in ids if typed in i][:100]
        return Completion(values=values, total=len(values), has_more=False)

    return mcp
