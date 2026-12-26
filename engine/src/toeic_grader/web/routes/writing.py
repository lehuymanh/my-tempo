"""TOEIC Writing sessions, self-checks, and Writing test import/draft routes."""

from __future__ import annotations

import contextlib
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader.exams import manage
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.writing import WritingPack
from toeic_grader.sessions import SessionBusy, SessionError, SessionNotFound
from toeic_grader.web.routes.common import (
    MAX_DRAFT_BYTES,
    SelfCheckBody,
    _active_grader,
    _CleanJsonRoute,
    _config,
    _entry,
    _grading_lock,
    _loaded,
    _read_body,
    _read_json,
    _writing,
)
from toeic_grader.writing_sessions import MAX_ANSWER_CHARS

router = APIRouter(route_class=_CleanJsonRoute)


class WritingStart(BaseModel):
    exam_id: str = Field(min_length=1, max_length=300)
    questions: list[int] | None = Field(default=None, max_length=8)  # practise only these


class WritingAnswer(BaseModel):
    # Limits come from the store: a longer body is refused before it reaches the database.
    answer: str = Field(max_length=MAX_ANSWER_CHARS)
    active_s: float = Field(ge=0, le=4 * 3600)


@router.post("/writing/sessions")
def create_writing_session(request: Request, body: WritingStart) -> dict[str, str]:
    entry = _entry(request, body.exam_id)
    exam = _loaded(entry)
    if not isinstance(exam, WritingPack):
        raise HTTPException(400, "Đề này không phải đề Writing")
    try:
        return {"session_id": _writing(request).create(entry, exam, body.questions)}
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/writing/sessions")
def list_writing_sessions(request: Request) -> list[dict[str, Any]]:
    return _writing(request).list(limit=None)


@router.get("/writing/sessions/{session_id}")
def get_writing_session(request: Request, session_id: str) -> dict[str, Any]:
    try:
        return _writing(request).get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc


@router.put("/writing/sessions/{session_id}/answers/{q}")
def save_writing_answer(
    request: Request, session_id: str, q: int, body: WritingAnswer
) -> dict[str, str]:
    try:
        saved_at = _writing(request).save_answer(session_id, q, body.answer, body.active_s)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    except SessionError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"saved_at": saved_at}


@router.post("/writing/sessions/{session_id}/finish")
def finish_writing_session(request: Request, session_id: str) -> dict[str, bool]:
    try:
        _writing(request).finish(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    return {"finished": True}


@router.get("/writing/sessions/{session_id}/media/{name}")
def writing_media(request: Request, session_id: str, name: str) -> FileResponse:
    try:
        return FileResponse(_writing(request).media_path(session_id, name))
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy ảnh") from exc


@router.get("/writing/sessions/{session_id}/self-checks")
def list_writing_self_checks(request: Request, session_id: str) -> dict[str, Any]:
    try:
        items = _writing(request).self_checks(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    return {"items": {str(q): v for q, v in items.items()}}


@router.put("/writing/sessions/{session_id}/self-checks/{q}")
def save_writing_self_check(
    request: Request, session_id: str, q: int, body: SelfCheckBody
) -> dict[str, Any]:
    try:
        return _writing(request).save_self_check(
            session_id, q, body.checks, body.self_score, body.note, body.needs_retry
        )
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.delete("/writing/sessions/{session_id}/self-checks/{q}")
def delete_writing_self_check(request: Request, session_id: str, q: int) -> dict[str, bool]:
    try:
        _writing(request).delete_self_check(session_id, q)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    return {"deleted": True}


@router.delete("/writing/sessions/{session_id}")
def delete_writing_session(request: Request, session_id: str) -> dict[str, bool]:
    with _grading_lock(request):
        if active := _active_grader(request, "writing", session_id):
            raise HTTPException(409, f"{active} đang chấm bài này, đợi xong rồi xóa")
        try:
            _writing(request).delete(session_id)
        except SessionNotFound as exc:
            raise HTTPException(404, "Không tìm thấy bài") from exc
        except SessionBusy as exc:
            raise HTTPException(409, str(exc)) from exc
    return {"deleted": True}


def _writing_folder(request: Request, exam_id: str) -> Path:
    entry = _entry(request, exam_id)
    if entry.kind != "writing":
        raise HTTPException(404, "Đề này không phải đề Writing")
    return entry.folder


SAMPLE_MESSAGE = (
    "Đây là đề mẫu có sẵn của app nên không sửa được. "
    'Bấm "Tạo bản sao để sửa" để có một đề riêng của bạn.'
)


def _refuse_sample(request: Request, exam_id: str) -> None:
    if manage.is_builtin(_entry(request, exam_id)):
        raise HTTPException(409, SAMPLE_MESSAGE)


@router.post("/writing/import")
async def import_writing(
    request: Request,
    files: Annotated[list[UploadFile], File()],
    title: Annotated[str | None, Form(max_length=200)] = None,
) -> dict[str, Any]:
    """Word, PDF or pictures -> a draft Writing pack; the edit screen completes it."""
    from toeic_grader.exams import writing_import

    if len(files) > writing_import.MAX_FILES:
        raise HTTPException(400, f"Tối đa {writing_import.MAX_FILES} file mỗi lần")
    payload = [
        (f.filename or "file", await f.read(writing_import.MAX_FILE_BYTES + 1)) for f in files
    ]
    exams_dir = _config(request).paths.resolved_exams_dir
    try:
        name, report = await run_in_threadpool(
            writing_import.import_files, exams_dir, payload, title
        )
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"exam_id": f"writing:{name}", "ok": report.ok, "errors": report.errors}


@router.get("/writing/draft")
def writing_draft(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    from toeic_grader.exams import writing_import
    from toeic_grader.exams.writing import validate_writing

    folder = _writing_folder(request, id)
    try:
        data = writing_import.raw_pack(folder)
    except ExamError as exc:
        raise HTTPException(409, str(exc)) from exc
    return {
        "exam_id": id,
        "builtin": manage.is_builtin(_entry(request, id)),
        "data": data,
        "sources": writing_import.sources(folder),
        "errors": validate_writing(folder)[0].errors,
    }


@router.post("/writing/draft/restore-sample")
def restore_writing_sample(request: Request, id: Annotated[str, Query()]) -> dict[str, bool]:
    """Bring a damaged built-in sample back to the shipped questions and pictures."""
    from toeic_grader.exams import writing_import

    folder = _writing_folder(request, id)
    if not manage.is_builtin(_entry(request, id)):
        raise HTTPException(400, "Chỉ khôi phục được đề mẫu có sẵn của app")
    try:
        return {"restored": writing_import.restore_sample(folder)}
    except (OSError, ValueError, ExamError) as exc:
        raise HTTPException(
            409,
            "Chưa khôi phục được đề mẫu. Phần bạn đã sửa vẫn còn nguyên. "
            "Hãy mở lại app rồi thử lại.",
        ) from exc


@router.post("/writing/draft/copy")
def copy_writing_exam(request: Request, id: Annotated[str, Query()]) -> dict[str, str]:
    """A copy of the built-in sample that the learner can edit."""
    from toeic_grader.exams import writing_import

    folder = _writing_folder(request, id)
    if not manage.is_builtin(_entry(request, id)):
        raise HTTPException(400, "Chỉ đề mẫu có sẵn mới cần tạo bản sao")
    try:
        name = writing_import.copy_pack(_config(request).paths.resolved_exams_dir, folder)
    except (OSError, ExamError) as exc:
        raise HTTPException(409, "Không tạo được bản sao. Hãy thử lại.") from exc
    return {"exam_id": f"writing:{name}"}


@router.put("/writing/draft")
async def save_writing_draft(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    from toeic_grader.exams import writing_import

    folder = _writing_folder(request, id)
    _refuse_sample(request, id)
    data = await _read_json(request, MAX_DRAFT_BYTES)
    try:
        report = writing_import.save_pack(folder, data)
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"ok": report.ok, "errors": report.errors}


@router.put("/writing/draft/picture")
async def save_writing_picture(
    request: Request, id: Annotated[str, Query()], q: Annotated[int, Query()]
) -> dict[str, str]:
    """The picture of Q1-5 as cut out on the edit screen (a PNG body)."""
    from toeic_grader.exams import writing_import

    folder = _writing_folder(request, id)
    _refuse_sample(request, id)
    data = await _read_body(request, writing_import.MAX_FILE_BYTES)
    try:
        return {"image": writing_import.save_picture(folder, q, data)}
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/writing/source")
def writing_source(
    request: Request, id: Annotated[str, Query()], name: Annotated[str, Query()]
) -> FileResponse:
    """A page picture of the imported files, or a picture the pack uses (drafts included)."""
    from toeic_grader.exams import writing_import
    from toeic_grader.exams.common import safe_child

    folder = _writing_folder(request, id)
    allowed = {b["image"] for b in writing_import.sources(folder)["blocks"] if "image" in b}
    with contextlib.suppress(ExamError, AttributeError, TypeError):  # no usable draft yet
        allowed |= {i.get("image") for i in writing_import.raw_pack(folder)["items"]}
    path = safe_child(folder, name) if name in allowed else None
    if path is None or not path.is_file():
        raise HTTPException(404, "Không tìm thấy ảnh")
    return FileResponse(path)
