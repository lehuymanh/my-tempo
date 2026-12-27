"""Claude API and Claude Code grading routes."""

from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

from toeic_grader.grading import api_grader
from toeic_grader.grading.api_grader import ApiGrader, ApiGradingError
from toeic_grader.grading.claude_code import ClaudeCodeError, ClaudeCodeGrader
from toeic_grader.sessions import SessionNotFound
from toeic_grader.web.routes.common import (
    _active_grader,
    _CleanJsonRoute,
    _config,
    _grading_lock,
)

router = APIRouter(route_class=_CleanJsonRoute)


def _api_grader(request: Request) -> ApiGrader:
    grader: ApiGrader = request.app.state.api_grader
    return grader


def _claude_code(request: Request) -> ClaudeCodeGrader:
    grader: ClaudeCodeGrader = request.app.state.claude_code
    return grader


class ApiKeyBody(BaseModel):
    key: str  # length is checked by set_key, so a 422 never echoes the key back


class ApiGradeBody(BaseModel):
    kind: Literal["writing", "speaking"]
    session_id: str
    model: str | None = None


class CodeGradeBody(BaseModel):
    kind: Literal["writing", "speaking"]
    session_id: str


@router.get("/claude-api")
def claude_api_status(request: Request) -> dict[str, Any]:
    """Whether a key is stored (never the key itself), the default model and the price list."""
    try:
        has_key, problem = api_grader.get_key() is not None, None
    except ApiGradingError as exc:
        has_key, problem = False, str(exc)
    default = _config(request).grading.model
    return {
        "has_key": has_key,
        "problem": problem,
        "model": default if default in api_grader.PRICES else "claude-sonnet-5-5",
        "models": [
            {"id": m, "label": api_grader.MODEL_LABELS[m], "usd_in": p[0], "usd_out": p[1]}
            for m, p in api_grader.PRICES.items()
        ],
    }


@router.put("/claude-api/key")
def save_claude_api_key(body: ApiKeyBody) -> dict[str, bool]:
    try:
        api_grader.set_key(body.key)
    except ApiGradingError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"has_key": True}


@router.delete("/claude-api/key")
def delete_claude_api_key() -> dict[str, bool]:
    try:
        api_grader.delete_key()
    except ApiGradingError as exc:
        raise HTTPException(500, str(exc)) from exc
    return {"has_key": False}


@router.post("/claude-api/grade")
def claude_api_grade(request: Request, body: ApiGradeBody) -> dict[str, Any]:
    """Start grading the questions not graded yet, then the summary; poll the job."""
    grader = _api_grader(request)
    model = body.model or _config(request).grading.model
    with _grading_lock(request):
        if active := _active_grader(request, body.kind, body.session_id):
            raise HTTPException(409, f"{active} đang chấm bài này, đợi xong rồi thử lại.")
        try:
            job_id = grader.submit(body.kind, body.session_id, model)
        except SessionNotFound as exc:
            raise HTTPException(404, "Không tìm thấy bài") from exc
        except ApiGradingError as exc:
            raise HTTPException(409, str(exc)) from exc
    job = grader.get(job_id)
    assert job is not None
    return job


@router.get("/claude-api/jobs/{job_id}")
def claude_api_job(request: Request, job_id: str) -> dict[str, Any]:
    job = _api_grader(request).get(job_id)
    if job is None:
        raise HTTPException(404, "Không thấy lượt chấm này (app vừa khởi động lại?)")
    return job


@router.get("/claude-code")
def claude_code_status(request: Request) -> dict[str, Any]:
    """Installed, version, logged in with a Claude plan, and what to fix; never the account."""
    return _claude_code(request).status()


@router.post("/claude-code/grade")
def claude_code_grade(request: Request, body: CodeGradeBody) -> dict[str, Any]:
    """Start `claude -p` on the whole session; poll the job."""
    grader = _claude_code(request)
    with _grading_lock(request):
        if active := _active_grader(request, body.kind, body.session_id):
            raise HTTPException(409, f"{active} đang chấm bài này, đợi xong rồi thử lại.")
    # Run session checks and slow CLI probes (`--version`, `auth status`) outside _grading_lock.
    try:
        grader._check_session(body.kind, body.session_id)
        argv = grader.ready_argv()
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    except ClaudeCodeError as exc:
        raise HTTPException(409, str(exc)) from exc
    with _grading_lock(request):
        if active := _active_grader(request, body.kind, body.session_id):
            raise HTTPException(409, f"{active} đang chấm bài này, đợi xong rồi thử lại.")
        try:
            job_id = grader.submit(body.kind, body.session_id, argv=argv)
        except SessionNotFound as exc:
            raise HTTPException(404, "Không tìm thấy bài") from exc
        except ClaudeCodeError as exc:
            raise HTTPException(409, str(exc)) from exc
    job = grader.get(job_id)
    assert job is not None
    return job


@router.get("/claude-code/jobs/{job_id}")
def claude_code_job(request: Request, job_id: str) -> dict[str, Any]:
    job = _claude_code(request).get(job_id)
    if job is None:
        raise HTTPException(404, "Không thấy lượt chấm này (app vừa khởi động lại?)")
    return job


@router.post("/claude-code/jobs/{job_id}/stop")
def claude_code_stop(request: Request, job_id: str) -> dict[str, bool]:
    return {"stopped": _claude_code(request).stop(job_id)}
