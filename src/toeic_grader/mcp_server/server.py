"""`toeic-speaking` MCP server (SPEC 8, PLAN_PHASE_3).

Stateless: every tool takes `session_id`, `learner_id` or `exam_id`. It reads and writes the same
SQLite database and data folder as the web app. Heavy libraries (faster-whisper, librosa, numpy,
PyAV) are imported only inside the video-frame tool, so starting the server stays fast.
"""

from __future__ import annotations

import json
from importlib import resources
from typing import Annotated, Any, Literal

from mcp.server import MCPServer
from mcp.server.mcpserver import Image
from mcp.server.mcpserver.exceptions import ResourceNotFoundError, ToolError
from mcp.types import CallToolResult, ImageContent, TextContent, ToolAnnotations
from pydantic import BaseModel, Field

from toeic_grader import __version__
from toeic_grader.config import AppConfig
from toeic_grader.exams import registry
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.timings import QUESTIONS, STANDARD
from toeic_grader.grading.report import render_report
from toeic_grader.grading.store import GradeStore, GradingError
from toeic_grader.grading.validate import criteria_for, validate_item_grade, validate_summary
from toeic_grader.mcp_server.evidence_view import compact_evidence, image_files, prompt_materials
from toeic_grader.sessions import DEFAULT_LEARNER, SessionNotFound, SessionStore

SERVER_NAME = "toeic-speaking"
TASKS = ("read_aloud", "describe_picture", "respond_questions", "respond_info", "express_opinion")
TaskName = Literal[
    "read_aloud", "describe_picture", "respond_questions", "respond_info", "express_opinion"
]
TEXT_KEYS = ("reference_text", "question_text", "context", "document_text", "sample_answer_text")

READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)
WRITES = ToolAnnotations(
    read_only_hint=False, destructive_hint=False, idempotent_hint=True, open_world_hint=False
)

INSTRUCTIONS = (
    "Local TOEIC Speaking practice app. To grade a test: list_sessions (status 'analyzed'), "
    "get_session_overview, then for each question get_rubric (once per task), get_item_evidence "
    "and submit_item_grade, and finally submit_session_summary. You cannot hear audio: grade only "
    "from the measured evidence. The app computes the 0-200 range; never compute it yourself. "
    "To mark a video exam: suggest_video_marks drafts the marks from the video's beeps; for "
    "questions it could not find, look at stills with get_video_frame(at_s=...) (the on-screen "
    "countdown tells where a period starts), then save all 11 items with save_video_marks. Keep "
    "the official prep_s/resp_s: the app tops up or cuts the video's own countdowns itself."
)


def prompt_file(*parts: str) -> str:
    return (resources.files("toeic_grader") / "prompts").joinpath(*parts).read_text("utf-8")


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


class SummarySaved(BaseModel):
    saved: bool
    raw_total: int
    raw_max: int
    scaled_midpoint: int
    scaled_range: list[int]
    ets_levels: list[int]
    widened_for_uncertainty: bool
    label: str
    score_text: str = Field(description="Show this range to the learner as is")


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
    exams_dir = config.paths.resolved_exams_dir
    mcp = MCPServer(SERVER_NAME, version=__version__, instructions=INSTRUCTIONS)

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
        graded) and how many of the 11 answers are analyzed and graded. Only 'analyzed' or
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
            note="'The latest test' means the first session here with 11 analyzed questions.",
        )

    @mcp.tool(title="Session overview", annotations=READ_ONLY)
    def get_session_overview(session_id: str) -> SessionOverview:
        """The exam, the 11 questions with status, duration vs. the response window and quality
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
            todo = [q for q in QUESTIONS if q not in graded]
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
        pics = image_files(snapshot, q, exam_folder(snapshot))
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
        capping rules and what to look for. Call once per task type before grading it."""
        qs = [q for q, spec in STANDARD.items() if spec.task == task]
        crit = criteria_for(qs[0])
        return Rubric(
            task=task,
            questions=qs,
            criteria=[c for c, _ in crit],
            max_score=max(m for _, m in crit),
            rubric_markdown=prompt_file("rubrics", f"{task}.md"),
        )

    @mcp.tool(title="Save the grade of one answer", annotations=WRITES)
    def submit_item_grade(
        session_id: str, q: int, grade: dict[str, Any], model: str | None = None
    ) -> GradeSaved:
        """Validate and store the grade of one answer. `grade` must follow the ItemGrade schema
        (SPEC 11): Q1-2 two scores 'pronunciation' and 'intonation_stress' (0-3) and
        improved_answer_en null; Q3-10 one 'holistic' score 0-3; Q11 one 'holistic' 0-5.
        Feedback in Vietnamese. On error nothing is saved and every problem is listed: fix them
        and call again. `model`: optionally the name of the model doing the grading."""
        check_q(q)
        session_or_error(session_id)
        errors = validate_item_grade(q, grade)
        if errors:
            raise ToolError(
                f"Grade for Q{q} rejected, nothing saved. Fix and resubmit:\n- "
                + "\n- ".join(errors)
            )
        try:
            res = grades.save_item_grade(session_id, q, grade, "mcp", model)
        except GradingError as exc:
            raise ToolError(str(exc)) from exc
        return GradeSaved(q=q, **res)

    @mcp.tool(title="Save the session summary", annotations=WRITES)
    def submit_session_summary(session_id: str, summary: dict[str, Any]) -> SummarySaved:
        """After all 11 grades: validate and store the overall feedback (SessionSummary schema:
        overall_strengths and top_priorities at most 3 Vietnamese strings each,
        study_plan_7_days, confidence_note, items_needing_human_review). Returns the raw total
        and the provisional 0-200 range computed by the app; show that range as is."""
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

    @mcp.tool(title="Learner's past results", annotations=READ_ONLY)
    def get_learner_history(learner_id: str = DEFAULT_LEARNER, limit: int = 10) -> LearnerHistory:
        """Earlier graded tests of a learner (raw total, provisional range, points per question),
        newest first, to comment on progress. The app has one learner by default: 'default'."""
        rows = grades.learner_history(learner_id, limit)
        return LearnerHistory(learner_id=learner_id, sessions=[HistoryRow(**r) for r in rows])

    # --- video exam tools (PLAN_PHASE_3 §8, decision B) ----------------------------------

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
        from toeic_grader.exams.timing import timing_path_for

        entry = video_entry(exam_id)
        video = entry.video
        assert video is not None
        path = timing_path_for(video)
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
        from toeic_grader.exams.timing import timing_path_for, validate_timing_data

        check_q(q)
        bad = [k for k in text if k not in TEXT_KEYS]
        if bad:
            raise ToolError(f"Unknown text keys {bad}; allowed: {list(TEXT_KEYS)}")
        entry = video_entry(exam_id)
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
        path = timing_path_for(entry.video)  # type: ignore[arg-type]
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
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
        target = (
            f"Grade session `{session_id}`."
            if session_id
            else "Grade the most recent session that has 11 analyzed answers "
            "(call list_sessions to find it)."
        )
        lang = "Vietnamese" if feedback_language == "vi" else feedback_language
        workflow = prompt_file("grade_session.md").replace("{feedback_language}", lang)
        return f"{prompt_file('grader_system.md')}\n\n{workflow}\n\n{target}"

    return mcp
