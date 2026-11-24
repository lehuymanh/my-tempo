"""REST API used by the browser UI."""

from __future__ import annotations

import json
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse

from toeic_grader.config import AppConfig
from toeic_grader.exams import registry
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.timing import VideoExam, timing_path_for, validate_timing_data
from toeic_grader.exams.timings import as_public_dict
from toeic_grader.sessions import SessionError, SessionNotFound, SessionStore

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 60 s of 16 kHz 16-bit mono is ~1.9 MB

router = APIRouter(prefix="/api")


def _config(request: Request) -> AppConfig:
    config: AppConfig = request.app.state.config
    return config


def _store(request: Request) -> SessionStore:
    store: SessionStore = request.app.state.store
    return store


def _entry(request: Request, exam_id: str) -> registry.ExamEntry:
    try:
        return registry.find(_config(request).paths.resolved_exams_dir, exam_id)
    except KeyError as exc:
        raise HTTPException(404, "Không tìm thấy đề") from exc


def _loaded(entry: registry.ExamEntry) -> TestPack | VideoExam:
    try:
        return registry.load(entry)
    except ExamError as exc:
        detail = {"message": str(exc), "errors": exc.report.errors if exc.report else []}
        raise HTTPException(422, detail) from exc


@router.get("/config")
def public_config(request: Request) -> dict[str, Any]:
    cfg = _config(request)
    return {
        "structure": as_public_dict(),
        "recording": {"grace_s": cfg.recording.grace_s, "sample_rate": 16000},
    }


@router.get("/exams")
def list_exams(request: Request) -> list[dict[str, Any]]:
    entries = registry.discover(_config(request).paths.resolved_exams_dir)
    return [
        {
            "id": e.id,
            "kind": e.kind,
            "title": e.title,
            "ready": e.ready,
            "problems": list(e.problems),
            "video": e.video.name if e.video else None,
        }
        for e in entries
    ]


@router.get("/exam")
def get_exam(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    entry = _entry(request, id)
    exam = _loaded(entry)
    return {"id": entry.id, "kind": entry.kind, "title": exam.title, "data": exam.data}


@router.get("/exam/media")
def exam_media(
    request: Request, id: Annotated[str, Query()], name: Annotated[str, Query()]
) -> FileResponse:
    entry = _entry(request, id)
    exam = _loaded(entry)
    if not isinstance(exam, TestPack):
        raise HTTPException(404, "Không có media")
    path = exam.media_path(name)
    if path is None or not path.is_file():
        raise HTTPException(404, "Không tìm thấy media")
    return FileResponse(path)


@router.get("/exam/video")
def exam_video(request: Request, id: Annotated[str, Query()]) -> FileResponse:
    entry = _entry(request, id)
    if entry.video is None or not entry.video.is_file():
        raise HTTPException(404, "Không tìm thấy video")
    return FileResponse(entry.video)


@router.get("/exam/timing")
def get_timing(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    """Raw timing file for the marker screen (may be absent or invalid)."""
    entry = _entry(request, id)
    if entry.video is None:
        raise HTTPException(404, "Không phải đề video")
    path = timing_path_for(entry.video)
    if not path.is_file():
        return {"exists": False, "video": entry.video.name, "data": None}
    try:
        data = json.loads(path.read_text("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        data = None
    return {"exists": True, "video": entry.video.name, "data": data}


@router.put("/exam/timing")
async def save_timing(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    entry = _entry(request, id)
    if entry.video is None:
        raise HTTPException(404, "Không phải đề video")
    try:
        data = await request.json()
    except json.JSONDecodeError as exc:
        raise HTTPException(400, "JSON không hợp lệ") from exc
    if not isinstance(data, dict):
        raise HTTPException(400, "JSON phải là object")
    data["video"] = entry.video.name
    report = ValidationReport()
    validate_timing_data(data, entry.video.parent, report)
    if not report.ok:
        raise HTTPException(422, {"message": "File mốc chưa hợp lệ", "errors": report.errors})
    timing_path_for(entry.video).write_text(
        json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    return {"saved": True, "warnings": report.warnings}


# --- sessions ---------------------------------------------------------------------------


@router.get("/sessions")
def list_sessions(request: Request) -> list[dict[str, Any]]:
    return _store(request).list()


@router.post("/sessions")
async def create_session(request: Request) -> dict[str, str]:
    body = await request.json()
    exam_id = body.get("exam_id") if isinstance(body, dict) else None
    if not isinstance(exam_id, str):
        raise HTTPException(400, "thiếu exam_id")
    entry = _entry(request, exam_id)
    exam = _loaded(entry)
    return {"session_id": _store(request).create(entry, exam)}


@router.get("/sessions/{session_id}")
def get_session(request: Request, session_id: str) -> dict[str, Any]:
    try:
        return _store(request).get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session") from exc


@router.get("/sessions/{session_id}/exam")
def get_session_exam(request: Request, session_id: str) -> dict[str, Any]:
    try:
        return _store(request).exam_snapshot(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session") from exc


async def _read_limited(upload: UploadFile) -> bytes:
    data = await upload.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "File ghi âm quá lớn")
    return data


@router.post("/sessions/{session_id}/items/{q}")
async def upload_item(
    request: Request,
    session_id: str,
    q: int,
    main: Annotated[UploadFile, File()],
    tail: Annotated[UploadFile | None, File()] = None,
    meta: Annotated[str | None, Form()] = None,
) -> dict[str, Any]:
    main_bytes = await _read_limited(main)
    tail_bytes = await _read_limited(tail) if tail is not None else None
    client_meta: dict[str, Any] | None = None
    if meta:
        try:
            parsed = json.loads(meta)
        except json.JSONDecodeError as exc:
            raise HTTPException(400, "meta không phải JSON") from exc
        client_meta = parsed if isinstance(parsed, dict) else None
    try:
        result = _store(request).save_item(session_id, q, main_bytes, tail_bytes, client_meta)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session hoặc câu") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {
        "q": result.q,
        "duration_s": result.duration_s,
        "expected_resp_s": result.expected_resp_s,
        "flags": result.flags,
        "overrun_s": result.overrun_s,
    }


@router.post("/sessions/{session_id}/finish")
def finish_session(request: Request, session_id: str) -> dict[str, bool]:
    try:
        _store(request).finish(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"finished": True}


@router.get("/sessions/{session_id}/audio/{q}")
def session_audio(
    request: Request, session_id: str, q: int, tail: Annotated[bool, Query()] = False
) -> FileResponse:
    try:
        path = _store(request).audio_path(session_id, q, tail=tail)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không có bản ghi") from exc
    return FileResponse(path, media_type="audio/wav")


@router.delete("/sessions/{session_id}")
def delete_session(request: Request, session_id: str) -> dict[str, bool]:
    try:
        _store(request).delete(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session") from exc
    return {"deleted": True}
