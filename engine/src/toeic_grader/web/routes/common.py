"""Shared request helpers, body limits, scrubbing, and grading locks for web routes."""

from __future__ import annotations

import json
import re
import threading
from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import HTTPException, Request
from fastapi.responses import Response
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field

from toeic_grader.config import AppConfig
from toeic_grader.exams import registry
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.timing import VideoExam
from toeic_grader.exams.writing import WritingPack
from toeic_grader.grading.api_grader import ApiGrader
from toeic_grader.grading.claude_code import ClaudeCodeGrader
from toeic_grader.pipeline.runner import AnalysisQueue
from toeic_grader.sessions import SessionStore
from toeic_grader.writing_sessions import WritingStore

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 60 s of 16 kHz 16-bit mono is ~1.9 MB
# JSON bodies are plain text (timings, a new session, a Writing draft): a few dozen KB at most.
MAX_JSON_BYTES = 1024 * 1024
MAX_DRAFT_BYTES = 2 * 1024 * 1024

_LONE_SURROGATE = re.compile("[\ud800-\udfff]")


def _too_big(limit: int) -> HTTPException:
    return HTTPException(413, f"Dữ liệu gửi lên lớn hơn {limit / (1024 * 1024):g} MB")


async def _read_body(request: Request, limit: int) -> bytes:
    """The request body, capped: a declared Content-Length over the cap is refused before
    reading; an undeclared (chunked) body is read only up to the cap."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise _too_big(limit)
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > limit:
            raise _too_big(limit)
    return bytes(buf)


def _scrub(value: Any) -> Any:
    """Lone UTF-16 halves ("\\ud83d", half an emoji cut by the browser) -> U+FFFD.

    json.loads keeps them, but they cannot be stored as UTF-8: pydantic refused the body and
    even the 422 echoing it crashed (HTTP 500), so an answer could never be saved."""
    if isinstance(value, str):
        return _LONE_SURROGATE.sub("\ufffd", value)
    if isinstance(value, list):
        return [_scrub(v) for v in value]
    if isinstance(value, dict):
        return {_scrub(k): _scrub(v) for k, v in value.items()}
    return value


def _reject_non_finite(token: str) -> Any:
    raise ValueError(f"Non-finite JSON constant: {token}")


async def _read_json(request: Request, limit: int = MAX_JSON_BYTES) -> Any:
    """Capped JSON body, lone UTF-16 halves scrubbed like `_CleanJsonRequest.json()`."""
    try:
        return _scrub(
            json.loads(await _read_body(request, limit), parse_constant=_reject_non_finite)
        )
    except ValueError as exc:  # JSONDecodeError, UnicodeDecodeError, non-finite constant
        raise HTTPException(400, "JSON không hợp lệ") from exc


class _CleanJsonRequest(Request):
    async def json(self) -> Any:
        if not hasattr(self, "_clean_json"):
            raw = await _read_body(self, MAX_JSON_BYTES)
            try:
                self._clean_json = _scrub(json.loads(raw, parse_constant=_reject_non_finite))
            except ValueError as exc:
                raise HTTPException(400, "JSON không hợp lệ") from exc
        return self._clean_json


class _CleanJsonRoute(APIRoute):
    """Every JSON body of this router (pydantic models and request.json()) is scrubbed."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def clean(request: Request) -> Response:
            return await handler(_CleanJsonRequest(request.scope, request.receive))

        return clean


class SelfCheckBody(BaseModel):
    checks: list[Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_-]+$")]] = (
        Field(default_factory=list, max_length=20)
    )
    self_score: int | None = Field(default=None, ge=0, le=6)
    note: str = Field(default="", max_length=2000)
    needs_retry: bool = False


def _config(request: Request) -> AppConfig:
    config: AppConfig = request.app.state.config
    return config


def _store(request: Request) -> SessionStore:
    store: SessionStore = request.app.state.store
    return store


def _writing(request: Request) -> WritingStore:
    writing: WritingStore = request.app.state.writing
    return writing


def _analysis(request: Request) -> AnalysisQueue:
    analysis: AnalysisQueue = request.app.state.analysis
    return analysis


def _entry(request: Request, exam_id: str) -> registry.ExamEntry:
    try:
        return registry.find(_config(request).paths.resolved_exams_dir, exam_id)
    except KeyError as exc:
        raise HTTPException(404, "Không tìm thấy đề") from exc


def _loaded(entry: registry.ExamEntry) -> TestPack | VideoExam | WritingPack:
    try:
        return registry.load(entry)
    except ExamError as exc:
        errors = exc.report.errors if exc.report else []
        # Say what is missing in the message itself: the page shows only the message.
        message = str(exc)
        if errors:
            more = f" (và {len(errors) - 3} lỗi khác)" if len(errors) > 3 else ""
            message = f"{message}: {'; '.join(errors[:3])}{more}"
        raise HTTPException(422, {"message": message, "errors": errors}) from exc


_GRADING_LOCK_GUARD = threading.Lock()


def _grading_lock(request: Request) -> threading.Lock:
    lock = getattr(request.app.state, "grading_lock", None)
    if lock is None:
        with _GRADING_LOCK_GUARD:
            lock = getattr(request.app.state, "grading_lock", None)
            if lock is None:
                lock = threading.Lock()
                request.app.state.grading_lock = lock
    return lock


def _active_grader(request: Request, kind: str, session_id: str) -> str | None:
    api_g: ApiGrader | None = getattr(request.app.state, "api_grader", None)
    if api_g is not None and api_g.is_grading(kind, session_id):
        return "Claude API"
    cc_g: ClaudeCodeGrader | None = getattr(request.app.state, "claude_code", None)
    if cc_g is not None and cc_g.is_grading(kind, session_id):
        return "Claude Code"
    return None
