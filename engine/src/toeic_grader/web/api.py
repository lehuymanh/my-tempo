"""REST API used by the browser UI."""

from __future__ import annotations

import contextlib
import inspect
import json
import logging
import os
import re
import tempfile
import uuid
from collections.abc import Callable, Coroutine
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader import __version__, claude_desktop
from toeic_grader.config import AppConfig
from toeic_grader.db import connect
from toeic_grader.exams import importer, manage, registry, subtitles
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.timing import (
    VideoExam,
    timing_path_for,
    validate_timing_data,
    write_timing,
)
from toeic_grader.exams.timings import as_public_dict
from toeic_grader.exams.writing import WritingPack
from toeic_grader.grading import api_grader
from toeic_grader.grading.api_grader import ApiGrader, ApiGradingError
from toeic_grader.grading.claude_code import ClaudeCodeError, ClaudeCodeGrader
from toeic_grader.launcher import APP_ID
from toeic_grader.paths import (
    CONFIG_FILE_ENV,
    DATA_DIR_ENV,
    bundle_root,
    db_path,
    default_config_file,
    mcp_last_call_path,
    sessions_dir,
)
from toeic_grader.pipeline.runner import AnalysisQueue, user_models_dir
from toeic_grader.sessions import SessionBusy, SessionError, SessionNotFound, SessionStore
from toeic_grader.tts.kokoro import MAX_TTS_CHARS, TtsBusy, TtsEngine, TtsError, TtsUnavailable
from toeic_grader.writing_sessions import MAX_ANSWER_CHARS, WritingStore

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 60 s of 16 kHz 16-bit mono is ~1.9 MB
# JSON bodies are plain text (timings, a new session, a Writing draft): a few dozen KB at most.
MAX_JSON_BYTES = 1024 * 1024
MAX_DRAFT_BYTES = 2 * 1024 * 1024

log = logging.getLogger(__name__)


def _too_big(limit: int) -> HTTPException:
    return HTTPException(413, f"Dữ liệu gửi lên lớn hơn {limit / (1024 * 1024):g} MB")


async def _read_body(request: Request, limit: int) -> bytes:
    """The request body, capped: a declared Content-Length over the cap is refused before
    reading; an undeclared (chunked) body is read only up to the cap (pentest F-14)."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise _too_big(limit)
    buf = bytearray()
    async for chunk in request.stream():
        buf += chunk
        if len(buf) > limit:
            raise _too_big(limit)
    return bytes(buf)


async def _read_json(request: Request, limit: int = MAX_JSON_BYTES) -> Any:
    """Capped JSON body, lone UTF-16 halves scrubbed like `_CleanJsonRequest.json()`."""
    try:
        return _scrub(json.loads(await _read_body(request, limit)))
    except ValueError as exc:  # JSONDecodeError, UnicodeDecodeError
        raise HTTPException(400, "JSON không hợp lệ") from exc


_LONE_SURROGATE = re.compile("[\ud800-\udfff]")


def _scrub(value: Any) -> Any:
    """Lone UTF-16 halves ("\\ud83d", half an emoji cut by the browser) -> U+FFFD.

    json.loads keeps them, but they cannot be stored as UTF-8: pydantic refused the body and
    even the 422 echoing it crashed (HTTP 500), so an answer could never be saved."""
    if isinstance(value, str):
        return _LONE_SURROGATE.sub("�", value)
    if isinstance(value, list):
        return [_scrub(v) for v in value]
    if isinstance(value, dict):
        return {_scrub(k): _scrub(v) for k, v in value.items()}
    return value


class _CleanJsonRequest(Request):
    async def json(self) -> Any:
        if not hasattr(self, "_clean_json"):
            self._clean_json = _scrub(await super().json())
        return self._clean_json


class _CleanJsonRoute(APIRoute):
    """Every JSON body of this router (pydantic models and request.json()) is scrubbed."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def clean(request: Request) -> Response:
            return await handler(_CleanJsonRequest(request.scope, request.receive))

        return clean


router = APIRouter(prefix="/api", route_class=_CleanJsonRoute)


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


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    """Lets a second `toeic-app serve` recognise this app on a busy port (launcher.py).

    busy: an analysis, grading, YouTube import or split job is queued or running. Nhịp's
    server, started with --tu-tat, stays up while busy so closing the browser never cuts
    such a job short.
    """
    state = request.app.state
    services = (
        getattr(state, "analysis", None),
        getattr(state, "claude_code", None),
        getattr(state, "api_grader", None),
        getattr(state, "imports", None),
        getattr(state, "splits", None),
    )
    busy = any(bool(getattr(svc, "busy", lambda: False)()) for svc in services if svc is not None)
    return {"app": APP_ID, "version": __version__, "busy": busy}


def _claude_entry(request: Request) -> dict[str, Any]:
    return claude_desktop.server_entry(request.app.state.config_file)


@router.get("/claude-desktop")
def claude_desktop_status(request: Request) -> dict[str, Any]:
    """Which Claude Desktop config files would be touched by the connect button."""
    entry = _claude_entry(request)
    targets = claude_desktop.find_targets(entry)
    return {
        "found": bool(targets),
        "connected": bool(targets) and all(t.configured for t in targets),
        "targets": [
            {
                "path": str(t.path),
                "exists": t.exists,
                "configured": bool(t.configured),
                "other_command": (
                    " ".join([str(t.current.get("command", "")), *t.current.get("args", [])])
                    if t.current
                    else None
                ),
                "other_kind": (
                    claude_desktop.install_kind(str(t.current.get("command", "")))
                    if t.current
                    else None
                ),
            }
            for t in targets
        ],
        "command": " ".join([entry["command"], *entry["args"]]),
    }


@router.post("/claude-desktop/connect")
def claude_desktop_connect(request: Request) -> dict[str, Any]:
    entry = _claude_entry(request)
    targets = claude_desktop.find_targets(entry)
    if not targets:
        raise HTTPException(404, "Không thấy Claude Desktop trên máy này")
    results: list[dict[str, Any]] = []
    errors: list[str] = []
    for t in targets:
        try:
            res = claude_desktop.connect(t.path, entry)
        except claude_desktop.ClaudeConfigError as exc:
            errors.append(str(exc))
            continue
        results.append(
            {
                "path": str(res.path),
                "status": res.status,
                "backup": str(res.backup) if res.backup else None,
            }
        )
    if errors and not results:
        raise HTTPException(409, {"message": "Không sửa được file cấu hình", "errors": errors})
    return {"results": results, "errors": errors}


def _setup_folders(request: Request) -> dict[str, Path]:
    """Folders the Settings page may open, by key: never a path sent by the browser."""
    cfg = _config(request)
    config_file = request.app.state.config_file or default_config_file()
    folders = {
        "data": cfg.paths.data_dir,
        "exams": cfg.paths.resolved_exams_dir,
        "sessions": sessions_dir(cfg.paths.data_dir),
        "models": user_models_dir(cfg),
        "config": Path(config_file).parent,
    }
    targets = claude_desktop.find_targets(_claude_entry(request))
    if targets:
        folders["claude"] = targets[0].path.parent
    return folders


@router.get("/setup")
def setup_info(request: Request) -> dict[str, Any]:
    """Where everything is stored and how Claude is wired, for the Settings page."""
    cfg = _config(request)
    config_file = Path(request.app.state.config_file or default_config_file())
    entry = _claude_entry(request)
    last_call = None
    with contextlib.suppress(OSError, ValueError):
        last_call = json.loads(mcp_last_call_path(cfg.paths.data_dir).read_text("utf-8"))
    return {
        "kind": "installed" if bundle_root() else "dev",
        "data_dir": str(cfg.paths.data_dir),
        "exams_dir": str(cfg.paths.resolved_exams_dir),
        "db": str(db_path(cfg.paths.data_dir)),
        "sessions_dir": str(sessions_dir(cfg.paths.data_dir)),
        "models_dir": str(user_models_dir(cfg)),
        "config_file": str(config_file),
        "config_exists": config_file.is_file(),
        "env": {k: os.environ[k] for k in (DATA_DIR_ENV, CONFIG_FILE_ENV) if k in os.environ},
        "mcp_entry": entry,
        "claude_code_command": claude_desktop.claude_code_command(entry),
        "keyring": {"service": api_grader.KEYRING_SERVICE, "user": api_grader.KEYRING_USER},
        "mcp_last_call": last_call,
        "can_open": os.name == "nt",
    }


class OpenFolderBody(BaseModel):
    key: str


@router.post("/setup/open")
def setup_open(request: Request, body: OpenFolderBody) -> dict[str, bool]:
    """Open one of the app's own folders in Explorer (Windows only)."""
    folder = _setup_folders(request).get(body.key)
    if folder is None:
        raise HTTPException(404, "Không có thư mục này")
    if not folder.is_dir():
        raise HTTPException(404, f"Thư mục chưa có: {folder}")
    startfile = getattr(os, "startfile", None)
    if startfile is None:
        raise HTTPException(501, "Chỉ mở được thư mục trên Windows")
    startfile(folder)
    return {"opened": True}


@router.get("/config")
def public_config(request: Request) -> dict[str, Any]:
    cfg = _config(request)
    return {
        "structure": as_public_dict(),
        "recording": {"grace_s": cfg.recording.grace_s, "sample_rate": 16000},
    }


def _board(request: Request, video: Path) -> dict[str, Any]:
    from toeic_grader.exams.auto_split import exam_board

    return exam_board(video, request.app.state.auto_split.status(video))


@router.get("/exams")
def list_exams(request: Request) -> list[dict[str, Any]]:
    entries = registry.discover(_config(request).paths.resolved_exams_dir)
    out = []
    for e in entries:
        row: dict[str, Any] = {
            "id": e.id,
            "kind": e.kind,
            "title": e.title,
            "ready": e.ready,
            "problems": list(e.problems),
            "video": e.video.name if e.video else None,
            "builtin": manage.is_builtin(e),
            # Videos keep their title in the timing file, so they need marks first.
            "renamable": e.kind in ("pack", "writing")
            or (e.video is not None and timing_path_for(e.video).is_file()),
        }
        if e.kind == "video" and e.video is not None:
            board = _board(request, e.video)
            row["counts"] = board["counts"]
            row["split"] = board["split"]
        out.append(row)
    return out


class RenameBody(BaseModel):
    title: str = Field(max_length=1000)


class RestoreBody(BaseModel):
    token: str = Field(min_length=1, max_length=64)


def _manage_error(exc: manage.ManageRejected) -> HTTPException:
    return HTTPException(exc.status, str(exc))


@router.post("/exam/rename")
def rename_exam(request: Request, id: Annotated[str, Query()], body: RenameBody) -> dict[str, str]:
    entry = _entry(request, id)
    try:
        title = manage.rename(entry, body.title)
    except manage.ManageRejected as exc:
        raise _manage_error(exc) from exc
    return {"id": entry.id, "title": title}


@router.delete("/exam")
def delete_exam(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    """Move the exam to the trash; POST /exam/restore with the returned token undoes it.
    Finished tests of this exam are kept."""
    entry = _entry(request, id)
    if request.app.state.splits.busy():
        raise HTTPException(409, "App đang tách đề, đợi xong rồi xóa")
    try:
        return manage.move_to_trash(_config(request).paths.resolved_exams_dir, entry)
    except manage.ManageRejected as exc:
        raise _manage_error(exc) from exc


@router.post("/exam/restore")
def restore_exam(request: Request, body: RestoreBody) -> dict[str, Any]:
    try:
        return manage.restore(_config(request).paths.resolved_exams_dir, body.token)
    except manage.ManageRejected as exc:
        raise _manage_error(exc) from exc


@router.get("/exam/board")
def exam_status_board(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    """Eleven status cells of a video exam (green ready, amber worth a look, red no marks)."""
    entry = _video_entry(request, id)
    return {"exam_id": entry.id, "title": entry.title, **_board(request, entry.video)}  # type: ignore[arg-type]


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
    if not isinstance(exam, TestPack | WritingPack):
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


@router.get("/exam/loudness")
def exam_loudness(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    """Speech level of a video exam's prompts, so the exam page plays every video equally loud.

    A sync endpoint (decoding a few minutes of sound takes a second or two): FastAPI runs it in
    a worker thread."""
    from toeic_grader.exams.video_tools import prompt_level_dbfs

    entry = _video_entry(request, id)
    exam = _loaded(entry)
    try:
        level = prompt_level_dbfs(entry.video, exam.data.get("items") or [])  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"prompt_dbfs": level}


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
    data = await _read_json(request)
    if not isinstance(data, dict):
        raise HTTPException(400, "JSON phải là object")
    video = entry.video
    data["video"] = video.name

    def check_and_write() -> ValidationReport:  # ffprobe + file write: off the event loop
        report = ValidationReport()
        validate_timing_data(data, video.parent, report)
        if report.ok:
            write_timing(video, data)
        return report

    report = await run_in_threadpool(check_and_write)
    if not report.ok:
        raise HTTPException(422, {"message": "File mốc chưa hợp lệ", "errors": report.errors})
    return {"saved": True, "warnings": report.warnings}


# --- video -> practice material (PLAN_PHASE_2 §10) ------------------------------------------


def _video_entry(request: Request, exam_id: str) -> registry.ExamEntry:
    entry = _entry(request, exam_id)
    if entry.video is None:
        raise HTTPException(404, "Không phải đề video")
    return entry


@router.post("/exam/frame")
async def save_frame(
    request: Request, id: Annotated[str, Query()], q: Annotated[int, Query()]
) -> dict[str, str]:
    from toeic_grader.exams.video_tools import MAX_FRAME_BYTES, assets_dir, save_frame

    entry = _video_entry(request, id)
    body = await _read_body(request, MAX_FRAME_BYTES)
    try:
        rel = save_frame(entry.video, q, body)  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    # A frame picked by hand replaces an automatic crop, so its uncropped copy goes too.
    (assets_dir(entry.video) / f"q{q}_full.png").unlink(missing_ok=True)  # type: ignore[arg-type]
    return {"image": rel}


@router.get("/exam/frame")
def get_frame(
    request: Request,
    id: Annotated[str, Query()],
    q: Annotated[int, Query()],
    full: Annotated[bool, Query()] = False,
) -> FileResponse:
    """The question's picture; `full=1` the uncropped frame kept next to an automatic crop."""
    from toeic_grader.exams.video_tools import assets_dir

    entry = _video_entry(request, id)
    name = f"q{q}_full.png" if full else f"q{q}.png"
    path = assets_dir(entry.video) / name  # type: ignore[arg-type]
    if not path.is_file():
        raise HTTPException(404, "Chưa chụp ảnh")
    return FileResponse(path, media_type="image/png")


class TranscribeBody(BaseModel):
    segments: list[tuple[float, float]] = Field(min_length=1, max_length=20)


@router.post("/exam/transcribe")
def transcribe_segments(
    request: Request, id: Annotated[str, Query()], body: TranscribeBody
) -> dict[str, Any]:
    """Draft transcript of marked video segments with the app's Whisper model.

    A sync endpoint: FastAPI runs it in a worker thread, so the server stays responsive.
    """
    from toeic_grader.exams.video_tools import SAMPLE_RATE, segments_audio

    entry = _video_entry(request, id)
    segs = [[s, e] for s, e in body.segments]
    if any(e <= s or e - s > 180 for s, e in segs):
        raise HTTPException(400, "mỗi đoạn phải dài 0–180 giây")
    audio = segments_audio(entry.video, segs)  # type: ignore[arg-type]
    if len(audio) < SAMPLE_RATE // 2:
        raise HTTPException(400, "đoạn đã đánh dấu không có tiếng")
    result = _analysis(request).analyzer.transcribe(audio)
    return {"text": result.text}


@router.post("/exam/export")
def export_video_pack(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    from toeic_grader.exams.video_tools import export_pack

    entry = _video_entry(request, id)
    try:
        target, report = export_pack(entry.video, _config(request).paths.resolved_exams_dir)  # type: ignore[arg-type]
    except ExamError as exc:
        detail = {"message": str(exc), "errors": exc.report.errors if exc.report else []}
        raise HTTPException(422, detail) from exc
    return {"pack_id": f"pack:{target.name}", "warnings": report.warnings}


class SplitBody(BaseModel):
    # The page's current (possibly unsaved) marks; only the fields used here are read.
    items: list[dict[str, Any]] = Field(min_length=1, max_length=11)


@router.post("/exam/split")
def split_video_exam(
    request: Request, id: Annotated[str, Query()], body: SplitBody
) -> dict[str, Any]:
    """Start drafting pictures, questions and sample answers from the marks (PLAN_SPLIT_EXAM)."""
    from toeic_grader.exams.split_exam import SplitJobs

    entry = _video_entry(request, id)
    items = []
    for raw in body.items:
        q = raw.get("q")
        if not isinstance(q, int) or not 1 <= q <= 11:
            raise HTTPException(400, "mỗi câu phải có q từ 1 đến 11")
        items.append(raw)
    jobs: SplitJobs = request.app.state.splits
    analyzer = _analysis(request).analyzer
    try:
        job_id = jobs.submit(entry.video, items, lambda audio: analyzer.transcribe(audio).text)  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(409, str(exc)) from exc
    job = jobs.get(job_id)
    assert job is not None
    return job


@router.get("/exam/split/{job_id}")
def split_job(request: Request, job_id: str) -> dict[str, Any]:
    job = request.app.state.splits.get(job_id)
    if job is None:
        raise HTTPException(404, "Không tìm thấy tác vụ")
    return job  # type: ignore[no-any-return]


@router.post("/exam/suggest-marks")
def suggest_video_marks(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    """Draft timing marks from the beeps in the video's soundtrack (nothing is saved).

    A sync endpoint: decoding a 20-minute soundtrack takes seconds, so it runs in a worker thread.
    """
    from toeic_grader.exams.auto_apply import suggest_for_video

    entry = _video_entry(request, id)
    try:
        return suggest_for_video(entry.video).as_dict()  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc


# --- sessions ---------------------------------------------------------------------------


@router.get("/sessions")
def list_sessions(request: Request) -> list[dict[str, Any]]:
    # Every session: the history page has no paging, so a cap would hide (and make
    # undeletable) the oldest tests.
    return _store(request).list(limit=None)


@router.post("/sessions")
async def create_session(request: Request) -> dict[str, str]:
    body = await _read_json(request)
    exam_id = body.get("exam_id") if isinstance(body, dict) else None
    if not isinstance(exam_id, str):
        raise HTTPException(400, "thiếu exam_id")
    entry = _entry(request, exam_id)
    exam = _loaded(entry)
    if isinstance(exam, WritingPack):
        raise HTTPException(400, "Đề Writing tạo bài qua /api/writing/sessions")
    questions = body.get("questions")  # practise only these (PLAN_0_7_PRACTICE)
    if questions is not None and not (
        isinstance(questions, list) and all(type(q) is int for q in questions)
    ):
        raise HTTPException(400, "questions phải là danh sách số câu")
    try:
        return {"session_id": _store(request).create(entry, exam, questions)}
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/sessions/{session_id}")
def get_session(request: Request, session_id: str) -> dict[str, Any]:
    try:
        return _store(request).get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc


@router.get("/sessions/{session_id}/grades")
def get_grades(request: Request, session_id: str) -> dict[str, Any]:
    """Grades saved by Claude (MCP now, API mode later) and the app-computed range."""
    from toeic_grader.grading.store import GradeStore

    store = GradeStore(_config(request))
    try:
        grades = store.grades(session_id)
        summary = store.summary(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    return {
        "grades": [
            {
                "q": q,
                "scores": g["grade"]["scores"],
                "confidence": g["grade"]["confidence"],
                "feedback_vi": g["grade"]["feedback_vi"],
                "improved_answer_en": g["grade"]["improved_answer_en"],
                "alternative_phrases": g["grade"].get("alternative_phrases") or [],
                "limitations": g["grade"]["limitations"],
                "needs_review": g["needs_review"],
                "grader": g["grader"],
                "model": g["model"],
                "graded_at": g["graded_at"],
            }
            for q, g in sorted(grades.items())
        ],
        "summary": summary,
    }


@router.get("/sessions/{session_id}/exam")
def get_session_exam(request: Request, session_id: str) -> dict[str, Any]:
    try:
        return _store(request).exam_snapshot(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc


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
    try:  # WAV checks, SQLite and file writes: off the event loop
        result = await run_in_threadpool(
            _store(request).save_item, session_id, q, main_bytes, tail_bytes, client_meta
        )
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm hoặc câu") from exc
    except SessionBusy as exc:  # old recording locked or read-only: nothing was changed
        raise HTTPException(409, str(exc)) from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc
    if _config(request).pipeline.run == "immediate":
        _analysis(request).enqueue(session_id, q)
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
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc
    # Covers run = "after_submit" and answers whose immediate analysis failed.
    for item in _store(request).get(session_id)["items"]:
        if item["status"] in ("recorded", "failed"):
            _analysis(request).enqueue(session_id, item["q"])
    return {"finished": True}


@router.post("/sessions/{session_id}/analyze")
def analyze_session(
    request: Request, session_id: str, q: Annotated[int | None, Query()] = None
) -> dict[str, Any]:
    try:
        info = _store(request).get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    targets = [i["q"] for i in info["items"] if i["has_audio"] and (q is None or i["q"] == q)]
    if not targets:
        raise HTTPException(400, "Chưa có bản ghi để phân tích")
    for target in targets:
        _analysis(request).enqueue(session_id, target)
    return {"queued": targets}


def _evidence_summary(ev: dict[str, Any], default_low_conf_p: float) -> dict[str, Any]:
    asr = ev.get("asr") or {}
    flu = ev.get("fluency") or {}
    pron = ev.get("pronunciation") or {}
    content = ev.get("content") or {}
    # Use the threshold the evidence was made with, so the page matches low_confidence_share.
    low_p = ((ev.get("config") or {}).get("asr") or {}).get("low_conf_p", default_low_conf_p)
    words = [
        {"w": str(w["w"]), "start": w["start"], "end": w["end"], "p": w["p"]}
        for w in asr.get("words") or []
        if str(w.get("w", "")).strip()
    ]
    return {
        "status": ev.get("status"),
        "transcript": asr.get("text"),
        # Word-level confidence: the page marks words the recogniser was unsure of.
        "words": words,
        "low_conf_p": low_p,
        "low_conf_count": sum(1 for w in words if float(w["p"]) < low_p),
        "flags": ev.get("flags", []),
        "response_latency_s": ev.get("timing", {}).get("response_latency_s"),
        "used_ratio": ev.get("timing", {}).get("used_ratio"),
        "speech_rate_wpm": flu.get("speech_rate_wpm"),
        "speech_level_dbfs": (ev.get("signal") or {}).get("speech_level_dbfs"),
        "pause_count": flu.get("pause_count"),
        "long_pause_count": flu.get("long_pause_count"),
        "filled_pauses": flu.get("filled_pause_count_lower_bound"),
        # P6.4: the fluency lines of the review page (rates + research reference levels).
        "word_count": flu.get("word_count"),
        "pauses_per_100_words": flu.get("pauses_per_100_words"),
        "mid_clause_pause_count": len(flu["mid_clause_pauses"])
        if isinstance(flu.get("mid_clause_pauses"), list)
        else None,
        "longest_run_words": flu.get("longest_run_words"),
        "filled_pauses_per_minute": flu.get("filled_pauses_per_minute"),
        "mean_word_probability": asr.get("mean_word_probability"),
        "match_rate": pron.get("match_rate"),
        "facts_found": content.get("facts_found"),
        "facts_total": content.get("facts_total"),
        "pitch_range_st": (ev.get("intonation") or {}).get("pitch_range_st_p10_p90"),
        "phone_level": _phone_summary(pron.get("phone_level"), asr.get("words") or []),
        "stage_seconds": ev.get("stage_seconds", {}),
    }


def _phone_summary(level: dict[str, Any] | None, raw_words: list[dict[str, Any]]) -> dict[str, Any]:
    """Phone flags for the review page; `word` points into the page's word list."""
    if not level:
        return {"status": "absent", "flags": []}
    from toeic_grader.pronunciation import phoneset

    kept = [i for i, w in enumerate(raw_words) if str(w.get("w", "")).strip()]
    position = {orig: pos for pos, orig in enumerate(kept)}
    flags = []
    for f in level.get("flags") or []:
        heard = f.get("heard")
        try:
            heard_ipa = phoneset.ipa(heard) if heard else None
        except KeyError:
            heard_ipa = heard  # already an IPA symbol (no single ARPAbet phone)
        flags.append({**f, "heard_ipa": heard_ipa, "word_pos": position.get(f.get("word_index"))})
    return {
        "status": level.get("status"),
        "reason": level.get("reason"),
        "coverage": level.get("coverage"),
        "precision": (level.get("calibration") or {}).get("flag_precision"),
        "flags": flags,
    }


@router.get("/sessions/{session_id}/analysis")
def get_analysis(request: Request, session_id: str) -> dict[str, Any]:
    store = _store(request)
    try:
        info = store.get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    items = []
    for item in info["items"]:
        entry: dict[str, Any] = {
            "q": item["q"],
            "status": item["status"],
            "error": item["analysis_error"],
            "summary": None,
        }
        if item["has_evidence"]:
            try:
                ev = store.evidence(session_id, item["q"])
                entry["summary"] = _evidence_summary(ev, _config(request).asr.low_conf_p)
            except (OSError, ValueError):
                entry["error"] = "không đọc được file evidence"
        items.append(entry)
    return {
        "session_status": info["status"],
        "queue": _analysis(request).state(session_id),
        "items": items,
    }


@router.get("/sessions/{session_id}/evidence/{q}")
def get_evidence(request: Request, session_id: str, q: int) -> dict[str, Any]:
    try:
        return _store(request).evidence(session_id, q)
    except (SessionNotFound, OSError) as exc:
        raise HTTPException(404, "Chưa có kết quả phân tích của câu này") from exc


class PhoneFeedbackBody(BaseModel):
    q: int = Field(ge=1, le=11)
    start: float = Field(ge=0, le=3600)
    phone: str = Field(min_length=1, max_length=4, pattern=r"^[A-Z]{1,2}$")
    word: str = Field(min_length=1, max_length=64)
    heard: str | None = Field(default=None, max_length=8)
    p_error: float | None = Field(default=None, ge=0, le=1)


@router.get("/sessions/{session_id}/phone-feedback")
def list_phone_feedback(request: Request, session_id: str) -> dict[str, Any]:
    conn = connect(db_path(_config(request).paths.data_dir))
    try:
        rows = conn.execute(
            "SELECT q, start_s, phone FROM phone_feedback WHERE session_id = ?", (session_id,)
        ).fetchall()
    finally:
        conn.close()
    return {"correct": [{"q": r["q"], "start": r["start_s"], "phone": r["phone"]} for r in rows]}


@router.put("/sessions/{session_id}/phone-feedback")
def mark_phone_correct(
    request: Request, session_id: str, body: PhoneFeedbackBody
) -> dict[str, bool]:
    """The learner says a flagged phone was fine ("Âm này đúng")."""
    try:
        _store(request).get(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    conn = connect(db_path(_config(request).paths.data_dir))
    try:
        with conn:
            conn.execute(
                "INSERT OR REPLACE INTO phone_feedback "
                "(session_id, q, start_s, phone, word, heard, p_error, verdict) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, 'correct')",
                (
                    session_id,
                    body.q,
                    round(body.start, 2),
                    body.phone,
                    body.word,
                    body.heard,
                    body.p_error,
                ),
            )
    finally:
        conn.close()
    return {"saved": True}


@router.delete("/sessions/{session_id}/phone-feedback")
def unmark_phone_correct(
    request: Request,
    session_id: str,
    q: Annotated[int, Query(ge=1, le=11)],
    start: Annotated[float, Query()],
    phone: Annotated[str, Query(max_length=4)],
) -> dict[str, bool]:
    conn = connect(db_path(_config(request).paths.data_dir))
    try:
        with conn:
            conn.execute(
                "DELETE FROM phone_feedback WHERE session_id = ? AND q = ? AND start_s = ? "
                "AND phone = ?",
                (session_id, q, round(start, 2), phone),
            )
    finally:
        conn.close()
    return {"deleted": True}


class SelfCheckBody(BaseModel):
    checks: list[Annotated[str, Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_-]+$")]] = (
        Field(default_factory=list, max_length=20)
    )
    self_score: int | None = Field(default=None, ge=0, le=6)
    note: str = Field(default="", max_length=2000)
    needs_retry: bool = False


@router.get("/sessions/{session_id}/self-checks")
def list_speaking_self_checks(request: Request, session_id: str) -> dict[str, Any]:
    try:
        items = _store(request).self_checks(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    return {"items": {str(q): v for q, v in items.items()}}


@router.put("/sessions/{session_id}/self-checks/{q}")
def save_speaking_self_check(
    request: Request, session_id: str, q: int, body: SelfCheckBody
) -> dict[str, Any]:
    try:
        return _store(request).save_self_check(
            session_id, q, body.checks, body.self_score, body.note, body.needs_retry
        )
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.delete("/sessions/{session_id}/self-checks/{q}")
def delete_speaking_self_check(request: Request, session_id: str, q: int) -> dict[str, bool]:
    try:
        _store(request).delete_self_check(session_id, q)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    return {"deleted": True}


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
    # Stop analysing this session first: Windows cannot delete files the worker has open.
    if not _analysis(request).forget(session_id):
        raise HTTPException(409, "Bài đang được phân tích, thử xóa lại sau ít giây")
    try:
        _store(request).delete(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    except SessionBusy as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"deleted": True}


# --- adding sample videos: upload and YouTube (PLAN_NEXT_PHASES §1) -----------------------------

UPLOAD_CHUNK_BYTES = 1024 * 1024


def _imports(request: Request) -> importer.ImportJobs:
    jobs: importer.ImportJobs = request.app.state.imports
    return jobs


@router.get("/videos/capabilities")
def video_capabilities(request: Request) -> dict[str, Any]:
    status = _imports(request).status()
    return {
        "upload": True,
        "max_upload_mb": _config(request).import_.max_upload_mb,
        "youtube": {
            "available": status.available,
            "yt_dlp_version": status.yt_dlp_version,
            "js_runtime": status.js_runtime,
            "message": status.message,
        },
    }


@router.post("/videos/upload")
async def upload_video(request: Request, filename: Annotated[str, Query()]) -> dict[str, Any]:
    cfg = _config(request)
    exams_dir = cfg.paths.resolved_exams_dir
    limit = cfg.import_.max_upload_mb * 1024 * 1024
    too_big = HTTPException(413, f"File lớn hơn giới hạn {cfg.import_.max_upload_mb} MB")
    try:
        title, suffix = importer.clean_upload_name(filename)
    except importer.ImportRejected as exc:
        raise HTTPException(400, str(exc)) from exc
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise too_big

    incoming = exams_dir / importer.INCOMING_DIR
    incoming.mkdir(parents=True, exist_ok=True)
    part = incoming / f"{uuid.uuid4().hex}.part"
    try:
        size = 0
        with part.open("wb") as fh:
            async for chunk in request.stream():
                size += len(chunk)
                if size > limit:
                    raise too_big
                fh.write(chunk)
        if size == 0:
            raise HTTPException(400, "File rỗng")
        result = await run_in_threadpool(
            importer.finalize_video,
            exams_dir,
            part,
            title=title,
            suffix=suffix,
            source={"source": "upload", "original_name": os.path.basename(filename.strip())[:200]},
            max_minutes=cfg.import_.max_minutes,
        )
    except importer.ImportRejected as exc:
        raise HTTPException(400, str(exc)) from exc
    finally:
        part.unlink(missing_ok=True)
    probe = result.probe
    marks = None
    if cfg.import_.auto_marks:
        from toeic_grader.exams.auto_apply import auto_mark

        try:
            marks = (await run_in_threadpool(auto_mark, result.video, title=result.title)).as_dict()
            if marks["status"] == "saved":
                request.app.state.auto_split.start(result.video)
        except Exception as exc:  # a failed draft must not lose the imported video
            log.warning("auto marks failed: %s", type(exc).__name__)
    return {
        "exam_id": result.exam_id,
        "title": result.title,
        "duration_s": round(probe.duration_s, 2),
        "video_codec": probe.video_codec,
        "audio_codec": probe.audio_codec,
        "width": probe.width,
        "height": probe.height,
        "warnings": list(result.warnings),
        "auto_marks": marks,
    }


class YoutubeImportBody(BaseModel):
    # P6.1: one link the learner pasted; browser cookies are never read (no such field: 422).
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2000)
    # "720" | "1080"; "fast" and "best" from older pages still work (720, 1080).
    quality: Literal["720", "1080", "fast", "best"] = "720"
    writing: bool = False  # a TOEIC Writing video: make a Writing draft of its screens (W7)


@router.post("/videos/import-youtube")
def import_youtube(request: Request, body: YoutubeImportBody) -> dict[str, str]:
    jobs = _imports(request)
    try:
        importer.parse_youtube_url(body.url)  # 400 for other hosts, before any capability check
    except importer.ImportRejected as exc:
        raise HTTPException(400, str(exc)) from exc
    status = jobs.status()
    if not status.available:
        raise HTTPException(503, status.message or "Nhập từ YouTube chưa dùng được")
    try:
        job_id = jobs.submit(body.url, body.quality, writing=body.writing)
    except importer.ImportRejected as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"job_id": job_id}


@router.get("/videos/jobs/{job_id}")
def video_job(request: Request, job_id: str) -> dict[str, Any]:
    job = _imports(request).get(job_id)
    if job is None:
        raise HTTPException(404, "Không tìm thấy tác vụ")
    return job


@router.delete("/videos/jobs/{job_id}")
def cancel_video_job(request: Request, job_id: str) -> dict[str, bool]:
    cancelled = _imports(request).cancel(job_id)
    if cancelled is None:
        raise HTTPException(404, "Không tìm thấy tác vụ")
    return {"cancelled": cancelled}


# --- TOEIC Writing sessions (docs/luu-tru/PLAN_WRITING.md W1) -------------------------------------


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
    try:
        _writing(request).delete(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài") from exc
    except SessionBusy as exc:
        raise HTTPException(409, str(exc)) from exc
    return {"deleted": True}


# --- adding and editing Writing tests (docs/luu-tru/PLAN_WRITING.md W4-W5) ------------------------


def _writing_folder(request: Request, exam_id: str) -> Path:
    entry = _entry(request, exam_id)
    if entry.kind != "writing":
        raise HTTPException(404, "Đề này không phải đề Writing")
    return entry.folder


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


@router.put("/writing/draft")
async def save_writing_draft(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    from toeic_grader.exams import writing_import

    folder = _writing_folder(request, id)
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


# --- grading through the Claude API (SPEC 9, docs/luu-tru/PLAN_WRITING.md W6) ---------------------


def _api_grader(request: Request) -> ApiGrader:
    grader: ApiGrader = request.app.state.api_grader
    return grader


class ApiKeyBody(BaseModel):
    key: str  # length is checked by set_key, so a 422 never echoes the key back


class ApiGradeBody(BaseModel):
    kind: Literal["writing", "speaking"]
    session_id: str
    model: str | None = None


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


# --- grading through the learner's Claude Code (docs/luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md A3) ---


def _claude_code(request: Request) -> ClaudeCodeGrader:
    grader: ClaudeCodeGrader = request.app.state.claude_code
    return grader


class CodeGradeBody(BaseModel):
    kind: Literal["writing", "speaking"]
    session_id: str


@router.get("/claude-code")
def claude_code_status(request: Request) -> dict[str, Any]:
    """Installed, version, logged in with a Claude plan, and what to fix; never the account."""
    return _claude_code(request).status()


@router.post("/claude-code/grade")
def claude_code_grade(request: Request, body: CodeGradeBody) -> dict[str, Any]:
    """Start `claude -p` on the whole session; poll the job."""
    grader = _claude_code(request)
    try:
        job_id = grader.submit(body.kind, body.session_id)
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


# --- offline neural TTS (Kokoro-82M ONNX) ------------------------------------------------------


def _tts(request: Request) -> TtsEngine:
    engine: TtsEngine = request.app.state.tts
    return engine


class TtsSpeakBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    accent: Literal["us", "uk", "au", "ca"] = "us"
    voice: str | None = Field(default=None, max_length=40)
    speed: float = Field(default=1.0, ge=0.6, le=1.5)


class TtsDownloadBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    variant: Literal["int8", "fp16"] = "fp16"


@router.get("/tts/status")
def tts_status(request: Request) -> dict[str, Any]:
    return _tts(request).status()


@router.post("/tts")
async def tts_speak(request: Request, body: TtsSpeakBody) -> Response:
    tts = _tts(request)
    try:
        wav = await run_in_threadpool(
            tts.synthesize,
            body.text,
            accent=body.accent,
            voice=body.voice,
            speed=body.speed,
        )
    except TtsUnavailable as exc:
        raise HTTPException(503, str(exc)) from exc
    except TtsError as exc:
        raise HTTPException(400, str(exc)) from exc
    return Response(
        content=wav,
        media_type="audio/wav",
        headers={"Cache-Control": "private, max-age=3600"},
    )


class TtsWarmupBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accent: Literal["us", "uk", "au", "ca"] = "us"
    voice: str | None = Field(default=None, max_length=40)


@router.post("/tts/warmup")
def tts_warmup(request: Request, body: TtsWarmupBody) -> dict[str, Any]:
    """Load the model (and the chosen voice) in the background; returns at once."""
    started = _tts(request).warmup_in_background(accent=body.accent, voice=body.voice)
    return {"started": started}


@router.post("/tts/download")
def tts_download(request: Request, body: TtsDownloadBody) -> dict[str, Any]:
    try:
        return _tts(request).start_download(body.variant)
    except TtsBusy as exc:
        raise HTTPException(409, str(exc)) from exc
    except TtsError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.post("/tts/download/cancel")
def tts_download_cancel(request: Request) -> dict[str, Any]:
    return _tts(request).cancel_download()


@router.delete("/tts/model")
def tts_delete_model(request: Request) -> dict[str, Any]:
    try:
        return _tts(request).delete_model()
    except TtsBusy as exc:
        raise HTTPException(409, str(exc)) from exc


class DictationYoutubeBody(BaseModel):
    # P6.1: forbid extra fields (cookies, cookiesfrombrowser, cookiefile -> HTTP 422).
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2000)
    accent: Literal["auto", "us", "uk"] = "auto"
    lang: str | None = None
    kind: Literal["manual", "auto"] | None = None


@router.post("/dictation/youtube-subtitles")
def dictation_youtube_subtitles(body: DictationYoutubeBody) -> dict[str, Any]:
    """Fetch English captions for a single YouTube video without downloading media or cookies."""
    try:
        return subtitles.fetch_youtube_subtitles(
            body.url,
            accent=body.accent,
            lang=body.lang,
            kind=body.kind,
        )
    except importer.ImportRejected as exc:
        raise HTTPException(400, str(exc)) from exc
    except subtitles.SubtitleError as exc:
        raise HTTPException(exc.status, str(exc)) from exc


@router.post("/dictation/extract-subtitles")
async def dictation_extract_subtitles(
    request: Request,
    file: UploadFile = File(...),  # noqa: B008
    mode: str = Form("auto"),
    quality: str = Form("standard"),
) -> dict[str, Any]:
    """Extract embedded subtitles (VTT) via PyAV, or fall back to offline Whisper JSON."""
    if mode not in ("auto", "embedded", "whisper"):
        raise HTTPException(400, "Chế độ trích phụ đề không hợp lệ (chọn auto, embedded, whisper)")
    if quality not in subtitles.DICTATION_QUALITIES:
        raise HTTPException(
            400, "Mức chất lượng Whisper không hợp lệ (chọn fast, standard, accurate)"
        )

    cfg = _config(request)
    limit = cfg.import_.max_upload_mb * 1024 * 1024
    too_big = HTTPException(413, f"File lớn hơn giới hạn {cfg.import_.max_upload_mb} MB")
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > limit:
        raise too_big
    raw_suffix = Path(file.filename or "upload.bin").suffix
    suffix = raw_suffix if re.fullmatch(r"\.[A-Za-z0-9]{1,10}", raw_suffix) else ".bin"
    tmp_fd, tmp_name = tempfile.mkstemp(prefix="nhip_sub_", suffix=suffix)
    tmp_path = Path(tmp_name)
    try:
        size = 0
        with os.fdopen(tmp_fd, "wb") as fh:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > limit:
                    raise too_big
                fh.write(chunk)
        if size == 0:
            raise HTTPException(400, "File rỗng")

        duration_s: float | None = None
        if mode in ("auto", "embedded"):
            vtt, duration_s = await run_in_threadpool(subtitles.extract_embedded_vtt, tmp_path)
            if vtt is not None:
                return {
                    "source": "embedded",
                    "format": "vtt",
                    "duration_s": duration_s,
                    "content": vtt,
                }
            if mode == "embedded":
                raise HTTPException(404, "Video không có phụ đề nhúng.")

        analyzer = _analysis(request).analyzer
        tx_fn = subtitles.transcribe_video_to_whisper_json
        tx_params = inspect.signature(tx_fn).parameters
        if "quality" in tx_params or any(
            p.kind is inspect.Parameter.VAR_KEYWORD for p in tx_params.values()
        ):
            whisper_data, whisper_dur = await run_in_threadpool(
                tx_fn, tmp_path, analyzer, quality=quality
            )
        else:
            whisper_data, whisper_dur = await run_in_threadpool(tx_fn, tmp_path, analyzer)
        return {
            "source": "whisper",
            "format": "whisper-json",
            "duration_s": whisper_dur if whisper_dur is not None else duration_s,
            "content": json.dumps(whisper_data, ensure_ascii=False),
        }
    except subtitles.SubtitleError as exc:
        raise HTTPException(exc.status, str(exc)) from exc
    finally:
        await file.close()
        tmp_path.unlink(missing_ok=True)
