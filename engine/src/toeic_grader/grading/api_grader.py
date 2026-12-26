"""Grading mode "api"
(SPEC 9, docs/luu-tru/PLAN_WRITING.md W6): the app calls the Claude Messages API.

One request per question, at most `grading.max_parallel_requests` at a time, then one for the
summary; each answer must pass the same checks as an MCP grade, else it is sent back once with
the problems. What leaves the machine: the grading prompt and rubric, each question's materials
and pictures, and the learner's typed answer (Writing) or the measured evidence (Speaking:
transcript and numbers, never audio). None of it is logged. The API key lives in the OS keyring
(Windows Credential Manager), never in a file.
"""

from __future__ import annotations

import base64
import json
import re
import threading
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from importlib import resources
from pathlib import Path
from typing import Any

import keyring
from keyring.errors import KeyringError, PasswordDeleteError

from toeic_grader.config import AppConfig
from toeic_grader.db import connect
from toeic_grader.exams import registry
from toeic_grader.exams.timings import STANDARD
from toeic_grader.grading.store import GradeStore
from toeic_grader.grading.validate import criteria_for, validate_item_grade, validate_summary
from toeic_grader.mcp_server.evidence_view import (
    compact_evidence,
    image_files,
    prompt_materials,
    writing_items,
)
from toeic_grader.paths import db_path
from toeic_grader.sessions import SessionStore
from toeic_grader.writing_sessions import WritingGradeError, WritingStore

KEYRING_SERVICE = "toeic-grader"
KEYRING_USER = "anthropic-api-key"
# USD per million tokens: input, output, cache read (claude-api skill, 12/2026); cache writes
# cost 1.25x input. shortcut: Haiku's higher price above 100K prompt tokens is ignored, a
# grading prompt is far smaller.
PRICES: dict[str, tuple[float, float, float]] = {
    "claude-haiku-5-5": (0.10, 0.50, 0.01),
    "claude-sonnet-5-5": (2.00, 10.00, 0.10),
    "claude-opus-5-5": (4.00, 20.00, 0.20),
}
MODEL_LABELS = {
    "claude-haiku-5-5": "Haiku 5.5 (rẻ nhất)",
    "claude-sonnet-5-5": "Sonnet 5.5 (cân bằng)",
    "claude-opus-5-5": "Opus 5.5 (kỹ nhất)",
}
MAX_TOKENS = 16000  # thinking + one grade (Q8 carries a ~300-word sample essay)
MAX_JOBS_KEPT = 5
USAGE_SQL = (
    "INSERT INTO {table} (session_id, q, model, input_tokens, output_tokens, cache_read_tokens, "
    "cache_write_tokens, est_cost_usd) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
)

API_NOTE = {
    "writing": (
        "## API mode\n\nThe app calls you directly, once per question; there are no tools. The "
        "message holds one question: its prompt, the learner's answer, the facts the app "
        "measured and, for Questions 1-5, the picture. Answer with one WritingGrade JSON object "
        "for that question, feedback in Vietnamese."
    ),
    "speaking": (
        "## API mode\n\nThe app calls you directly, once per question; there are no tools. The "
        "message holds one answer: the prompt materials (pictures and documents as images) and "
        "the measured evidence. Answer with one ItemGrade JSON object for that question, "
        "feedback in Vietnamese."
    ),
    "summary": (
        "## API mode\n\nThe app calls you directly; there are no tools. The message holds every "
        "grade of this test. Answer with one SessionSummary JSON object in Vietnamese. The app "
        "computes the score range itself: never state a scaled score."
    ),
}


class ApiGradingError(Exception):
    """A problem the learner can fix (no key, test not ready); the message is Vietnamese."""


def prompt_file(*parts: str) -> str:
    return (resources.files("toeic_grader") / "prompts").joinpath(*parts).read_text("utf-8")


def without_workflow(text: str) -> str:
    """The prompt minus its MCP tool workflow section."""
    return re.sub(r"^## Workflow \(MCP mode\).*?(?=^## )", "", text, flags=re.S | re.M)


def _schema(name: str) -> dict[str, Any]:
    raw = (resources.files("toeic_grader") / "schemas" / name).read_text("utf-8")
    return {k: v for k, v in json.loads(raw).items() if not k.startswith("$")}


# --- API key (keyring) -------------------------------------------------------------------------


def get_key() -> str | None:
    try:
        return keyring.get_password(KEYRING_SERVICE, KEYRING_USER)
    except KeyringError as exc:
        raise ApiGradingError(f"Không đọc được Windows Credential Manager: {exc}") from exc


def set_key(key: str) -> None:
    key = key.strip()
    if not 20 <= len(key) <= 400 or any(c.isspace() for c in key):
        raise ApiGradingError("API key không hợp lệ: dán đúng một key, không có dấu cách.")
    try:
        keyring.set_password(KEYRING_SERVICE, KEYRING_USER, key)
    except KeyringError as exc:
        raise ApiGradingError(f"Không lưu được vào Windows Credential Manager: {exc}") from exc


def delete_key() -> None:
    try:
        keyring.delete_password(KEYRING_SERVICE, KEYRING_USER)
    except PasswordDeleteError:
        pass  # nothing stored
    except KeyringError as exc:
        raise ApiGradingError(f"Không xóa được khỏi Windows Credential Manager: {exc}") from exc


def make_client(key: str) -> Any:
    import anthropic  # heavy: only when grading starts

    # The SDK retries 429 / 5xx with backoff itself (SPEC 9).
    return anthropic.Anthropic(api_key=key, max_retries=3, timeout=300.0)


# --- one request -------------------------------------------------------------------------------


@dataclass
class Usage:
    input: int = 0
    output: int = 0
    cache_read: int = 0
    cache_write: int = 0

    def add(self, u: Any) -> None:
        self.input += u.input_tokens
        self.output += u.output_tokens
        self.cache_read += u.cache_read_input_tokens or 0
        self.cache_write += u.cache_creation_input_tokens or 0

    def cost(self, model: str) -> float | None:
        p = PRICES.get(model)
        if p is None:
            return None
        paid = self.input * p[0] + self.cache_write * p[0] * 1.25
        return (paid + self.cache_read * p[2] + self.output * p[1]) / 1e6


def system_blocks(text: str) -> list[dict[str, Any]]:
    return [{"type": "text", "text": text, "cache_control": {"type": "ephemeral"}}]


def image_block(path: Path) -> dict[str, Any]:
    ext = path.suffix.lower().lstrip(".")
    media = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp"}.get(ext, "image/png")
    data = base64.standard_b64encode(path.read_bytes()).decode("ascii")
    return {"type": "image", "source": {"type": "base64", "media_type": media, "data": data}}


MAX_QUOTE_RETRIES = 3
QUOTE_FAILED_VI = "Claude trích sai lời bạn, hãy chấm lại câu này"
_QUOTE_PROBLEM = re.compile(r"^feedback_vi\.issues\[(\d+)\]\.quote: ")


def only_quote_errors(problems: list[str]) -> bool:
    """Every problem is a quote that is not in the learner's words (validate.quote_errors)."""
    return bool(problems) and all(_QUOTE_PROBLEM.match(p) for p in problems)


def blank_quotes(answer: Any, problems: list[str]) -> dict[str, Any] | None:
    """A copy of the grade with the rejected quotes set to "" (the issue stays, only its
    highlight goes); None when the answer has no such issues."""
    if not isinstance(answer, dict):
        return None
    issues = (answer.get("feedback_vi") or {}).get("issues")
    if not isinstance(issues, list):
        return None
    out = json.loads(json.dumps(answer))
    for p in problems:
        i = int(_QUOTE_PROBLEM.match(p).group(1))  # type: ignore[union-attr]
        if i >= len(out["feedback_vi"]["issues"]) or not isinstance(
            out["feedback_vi"]["issues"][i], dict
        ):
            return None
        out["feedback_vi"]["issues"][i]["quote"] = ""
    return out


def ask(
    client: Any,
    model: str,
    system: list[dict[str, Any]],
    content: list[dict[str, Any]],
    schema: dict[str, Any],
    accept: Callable[[Any], list[str]],
) -> tuple[bool, list[str], Usage]:
    """One structured-output request. `accept(answer)` checks and saves it, returning the
    problems; on problems the answer goes back once with them (SPEC 9)."""
    usage = Usage()
    messages: list[dict[str, Any]] = [{"role": "user", "content": content}]
    problems: list[str] = []
    answer: Any = None
    attempt = 0
    # Two tries; a third only when the last one failed on quotes alone (a quote is a highlight,
    # not worth losing the whole question for).
    while attempt < 2 or (attempt < MAX_QUOTE_RETRIES and only_quote_errors(problems)):
        attempt += 1
        with client.messages.stream(
            model=model,
            max_tokens=MAX_TOKENS,
            system=system,
            messages=messages,
            output_config={"format": {"type": "json_schema", "schema": schema}},
        ) as stream:
            msg = stream.get_final_message()
        usage.add(msg.usage)
        if msg.stop_reason == "refusal":
            return False, ["Claude từ chối chấm phần này"], usage
        if msg.stop_reason == "max_tokens":
            return False, ["câu trả lời của Claude quá dài, bị cắt giữa chừng"], usage
        text = next((b.text for b in msg.content if b.type == "text"), "")
        try:
            answer = json.loads(text)
            problems = accept(answer)
        except ValueError:
            answer, problems = None, ["Claude không trả về JSON hợp lệ"]
        if not problems:
            return True, [], usage
        messages += [
            {"role": "assistant", "content": msg.content},
            {
                "role": "user",
                "content": "The app rejected this answer, nothing was saved. Fix "
                "exactly these problems and answer again:\n- " + "\n- ".join(problems),
            },
        ]
    if answer is not None and only_quote_errors(problems):
        cleaned = blank_quotes(answer, problems)
        if cleaned is not None and not accept(cleaned):
            return True, [], usage
    return False, problems, usage


def api_error_text(exc: Exception) -> str:
    """A Vietnamese line for an SDK error; never includes what was sent."""
    import anthropic

    kept = " Các câu đã chấm được giữ, bấm chấm lại để làm tiếp."
    if isinstance(exc, anthropic.AuthenticationError):
        return "API key không đúng hoặc đã bị thu hồi. Sửa key trong Cài đặt."
    if isinstance(exc, anthropic.PermissionDeniedError):
        return "API key này không được dùng model đã chọn."
    if isinstance(exc, anthropic.BadRequestError):  # the API's own reason, e.g. a model id
        return f"Anthropic từ chối yêu cầu (400): {exc.message[:300]}"
    if isinstance(exc, anthropic.RateLimitError):
        return "Anthropic đang giới hạn số yêu cầu (429)." + kept
    if isinstance(exc, anthropic.APIConnectionError):
        return "Không kết nối được tới Anthropic. Kiểm tra mạng." + kept
    if isinstance(exc, anthropic.APIStatusError):
        return f"Anthropic báo lỗi {exc.status_code}." + kept
    return f"Lỗi khi chấm: {type(exc).__name__}." + kept


# --- jobs --------------------------------------------------------------------------------------


@dataclass
class GradeJob:
    job_id: str
    kind: str  # "writing" | "speaking"
    session_id: str
    model: str
    state: str = "running"  # running / done / failed
    step: str = "Đang chuẩn bị"
    done: int = 0
    total: int = 0  # questions to grade + the summary
    failed: dict[int, str] = field(default_factory=dict)
    summary_saved: bool = False
    cost_usd: float = 0.0
    error: str | None = None

    def as_dict(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "kind": self.kind,
            "session_id": self.session_id,
            "model": self.model,
            "state": self.state,
            "step": self.step,
            "done": self.done,
            "total": self.total,
            "failed": [{"q": q, "problem": p} for q, p in sorted(self.failed.items())],
            "summary_saved": self.summary_saved,
            "cost_usd": round(self.cost_usd, 4),
            "error": self.error,
        }


class ApiGrader:
    """Grades one session at a time through the API in a daemon thread; the last few jobs are
    kept for polling. `client_factory(key)` is swapped out in tests."""

    def __init__(
        self, config: AppConfig, client_factory: Callable[[str], Any] = make_client
    ) -> None:
        self.config = config
        self.client_factory = client_factory
        self.sessions = SessionStore(config)
        self.grades = GradeStore(config)
        self.writing = WritingStore(config)
        self._lock = threading.Lock()
        self._jobs: dict[str, GradeJob] = {}

    def busy(self) -> bool:
        """A grading job is still running (Nhịp keeps its server up until it ends)."""
        with self._lock:
            return any(j.state == "running" for j in self._jobs.values())

    def is_grading(self, kind: str, session_id: str) -> bool:
        with self._lock:
            return any(
                j.state == "running" and j.kind == kind and j.session_id == session_id
                for j in self._jobs.values()
            )

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.as_dict() if job else None

    def submit(self, kind: str, session_id: str, model: str, *, background: bool = True) -> str:
        """Grade every question not graded yet, then the summary. Raises SessionNotFound."""
        if kind not in ("writing", "speaking"):
            raise ApiGradingError(f"Không biết loại bài '{kind}'")
        if model not in PRICES:
            raise ApiGradingError(f"Model không có trong danh sách: {model}")
        key = get_key()
        if not key:
            raise ApiGradingError("Chưa có API key. Thêm key trong Cài đặt.")
        if kind == "writing":
            if self.writing.get(session_id)["completed_at"] is None:
                raise ApiGradingError("Bài chưa nộp. Nộp bài trước khi chấm.")
        elif missing := self.grades.unanalyzed(session_id):
            raise ApiGradingError(
                "Chưa phân tích xong câu " + ", ".join(map(str, missing)) + ". Đợi phân tích xong."
            )
        job = GradeJob(uuid.uuid4().hex[:12], kind, session_id, model)
        with self._lock:
            if any(j.state == "running" for j in self._jobs.values()):
                raise ApiGradingError("Đang chấm một bài khác, đợi xong rồi thử lại.")
            self._jobs[job.job_id] = job
            for old in [j for j in self._jobs.values() if j.state != "running"][:-MAX_JOBS_KEPT]:
                del self._jobs[old.job_id]
        if background:
            threading.Thread(target=self._run, args=(job, key), daemon=True).start()
        else:
            self._run(job, key)
        return job.job_id

    def _run(self, job: GradeJob, key: str) -> None:
        try:
            client = self.client_factory(key)
            if job.kind == "writing":
                self._grade_writing(job, client)
            else:
                self._grade_speaking(job, client)
        except Exception as exc:
            with self._lock:
                job.state, job.error = "failed", api_error_text(exc)
            return
        with self._lock:
            if job.failed and len(job.failed) >= job.total - 1:  # not one question went through
                job.state, job.step = "failed", "Chưa xong"
                job.error = next(iter(job.failed.values()))
            elif job.total == 1 and not job.summary_saved:
                job.state, job.step = "failed", "Chưa xong"
            else:
                job.state, job.step = "done", "Xong"

    def _record_usage(self, job: GradeJob, q: int | None, usage: Usage) -> float:
        cost = usage.cost(job.model)
        table = "writing_api_usage" if job.kind == "writing" else "api_usage"
        conn = connect(db_path(self.config.paths.data_dir))
        try:
            with conn:
                conn.execute(
                    USAGE_SQL.format(table=table),
                    (
                        job.session_id,
                        q,
                        job.model,
                        usage.input,
                        usage.output,
                        usage.cache_read,
                        usage.cache_write,
                        cost,
                    ),
                )
        finally:
            conn.close()
        return cost or 0.0

    def _each(
        self,
        job: GradeJob,
        qs: list[int],
        grade_one: Callable[[int], tuple[bool, list[str], Usage]],
    ) -> None:
        """Grade questions in parallel; an API error fails only that question."""

        def run(q: int) -> None:
            try:
                ok, problems, usage = grade_one(q)
            except Exception as exc:
                ok, problems, usage = False, [api_error_text(exc)], Usage()
            cost = self._record_usage(job, q, usage)
            with self._lock:
                job.done += 1
                job.cost_usd += cost
                if not ok:
                    job.failed[q] = (
                        QUOTE_FAILED_VI if only_quote_errors(problems) else "; ".join(problems)
                    )
                job.step = f"Đã chấm {job.done}/{job.total - 1} câu"

        with ThreadPoolExecutor(max_workers=self.config.grading.max_parallel_requests) as pool:
            list(pool.map(run, qs))

    def _summary(
        self,
        job: GradeJob,
        client: Any,
        system: str,
        grades: dict[int, Any],
        accept: Callable[[Any], list[str]],
    ) -> None:
        with self._lock:
            job.step = "Đang viết tổng kết"
        content = [{"type": "text", "text": json.dumps(grades, ensure_ascii=False, indent=1)}]
        blocks = system_blocks(f"{system}\n\n{API_NOTE['summary']}")
        try:
            ok, problems, usage = ask(
                client, job.model, blocks, content, _schema("session_summary.schema.json"), accept
            )
        except Exception as exc:
            ok, problems, usage = False, [api_error_text(exc)], Usage()
        cost = self._record_usage(job, None, usage)
        with self._lock:
            job.done += 1
            job.cost_usd += cost
            job.summary_saved = ok
            if not ok:
                job.error = "Chưa lưu được tổng kết: " + "; ".join(problems)

    # --- Writing ---

    def _grade_writing(self, job: GradeJob, client: Any) -> None:
        sid, model = job.session_id, job.model
        _, rows, pics = writing_items(self.writing, sid)
        todo = {r["q"]: r for r in rows if not r["graded"]}
        with self._lock:
            job.total = len(todo) + 1
        base = without_workflow(prompt_file("grade_writing.md")).replace(
            "{feedback_language}", "Vietnamese"
        )
        schema = _schema("writing_grade.schema.json")

        def grade_one(q: int) -> tuple[bool, list[str], Usage]:
            row = todo[q]
            rubric = prompt_file("rubrics", f"{row['task']}.md")
            system = system_blocks(f"{base}\n\n## Rubric\n\n{rubric}\n\n{API_NOTE['writing']}")
            data = {k: v for k, v in row.items() if k != "graded"}
            content: list[dict[str, Any]] = [
                {"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=1)}
            ]
            if q in pics:
                content += [{"type": "text", "text": f"Q{q} picture"}, image_block(pics[q])]

            def accept(grade: Any) -> list[str]:
                try:
                    self.writing.save_grade(sid, q, grade, "api", model)
                except WritingGradeError as exc:
                    return [str(exc)]
                return []

            return ask(client, model, system, content, schema, accept)

        self._each(job, sorted(todo), grade_one)
        graded = self.writing.grades(sid)
        if any(q not in graded for q in self.writing.questions(sid)):
            return
        brief = {
            q: {k: v for k, v in g.items() if k not in ("sample_en", "corrected_en")}
            for q, g in graded.items()
        }

        def accept(summary: Any) -> list[str]:
            try:
                self.writing.save_summary(sid, summary)
            except WritingGradeError as exc:
                return [str(exc)]
            return []

        self._summary(job, client, base, brief, accept)

    # --- Speaking ---

    def _grade_speaking(self, job: GradeJob, client: Any) -> None:
        sid, model = job.session_id, job.model
        done = self.grades.grades(sid)
        qs = self.grades.questions(sid)
        todo = [q for q in qs if q not in done]
        with self._lock:
            job.total = len(todo) + 1
        snapshot = self.sessions.exam_snapshot(sid)
        try:
            folder = registry.find(self.config.paths.resolved_exams_dir, snapshot["exam_id"]).folder
        except KeyError:
            folder = None
        definitions = self.sessions.evidence(sid, qs[0]).get("metric_definitions", {})
        rules = without_workflow(prompt_file("grade_session.md")).replace(
            "{feedback_language}", "Vietnamese"
        )
        base = f"{prompt_file('grader_system.md')}\n\n{rules}"
        schema = _schema("item_grade.schema.json")

        def grade_one(q: int) -> tuple[bool, list[str], Usage]:
            task = STANDARD[q].task
            pics = image_files(snapshot, q, folder, sessions=self.sessions, session_id=sid)
            prompt = prompt_materials(snapshot, q)
            if not pics and task == "describe_picture":
                prompt["image_note"] = (
                    "The picture file is missing: judge content with low confidence."
                )
            crit = criteria_for(q)
            stored = self.sessions.evidence(sid, q)
            evidence = compact_evidence(stored, self.config.asr.low_conf_p)
            data = {
                "q": q,
                "task": task,
                "prompt": prompt,
                "evidence": evidence,
                "criteria": [c for c, _ in crit],
                "max_score": max(m for _, m in crit),
            }
            system = system_blocks(
                f"{base}\n\n## Rubric\n\n{prompt_file('rubrics', f'{task}.md')}\n\n"
                f"## Metric definitions\n\n{json.dumps(definitions, ensure_ascii=False)}\n\n"
                f"{API_NOTE['speaking']}"
            )
            content: list[dict[str, Any]] = [
                {"type": "text", "text": json.dumps(data, ensure_ascii=False, indent=1)}
            ]
            for label, path in pics:
                content += [{"type": "text", "text": label}, image_block(path)]

            def accept(grade: Any) -> list[str]:
                errors = validate_item_grade(q, grade, stored)
                if not errors:
                    self.grades.save_item_grade(sid, q, grade, "api", model)
                return errors

            return ask(client, model, system, content, schema, accept)

        self._each(job, todo, grade_one)
        graded = self.grades.grades(sid)
        if any(q not in graded for q in qs):
            return
        brief = {
            q: {k: v for k, v in g["grade"].items() if k != "improved_answer_en"}
            for q, g in graded.items()
        }

        def accept(summary: Any) -> list[str]:
            errors = validate_summary(summary)
            if not errors:
                self.grades.save_summary(sid, summary)
            return errors

        self._summary(job, client, base, brief, accept)
