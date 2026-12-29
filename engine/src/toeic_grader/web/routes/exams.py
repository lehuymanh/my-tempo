"""Exam library, video timing/splitting/export, and video upload/YouTube import routes."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import math
import os
import threading
import uuid
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader.exams import importer, manage, registry
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.timing import timing_path_for, write_timing
from toeic_grader.exams.writing import WritingPack
from toeic_grader.web.routes.common import (
    _analysis,
    _CleanJsonRoute,
    _config,
    _entry,
    _loaded,
    _read_body,
    _read_json,
)

log = logging.getLogger(__name__)
router = APIRouter(route_class=_CleanJsonRoute)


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
            "renamable": manage.can_rename(e),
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


@router.get("/exams/trash")
def list_trash(request: Request) -> dict[str, Any]:
    """The deleted exams that can still be brought back, newest first."""
    items = manage.list_trash(_config(request).paths.resolved_exams_dir)
    return {"items": items}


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
    from toeic_grader.web import api as web_api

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
        web_api.validate_timing_data(data, video.parent, report)
        if report.ok:
            write_timing(video, data)
        return report

    report = await run_in_threadpool(check_and_write)
    if not report.ok:
        raise HTTPException(
            422, {"message": "Chỗ bắt đầu câu chưa hợp lệ", "errors": report.errors}
        )
    return {"saved": True, "warnings": report.warnings}


def _video_entry(request: Request, exam_id: str) -> registry.ExamEntry:
    entry = _entry(request, exam_id)
    if entry.video is None:
        raise HTTPException(404, "Không phải đề video")
    return entry


@router.post("/exam/frame")
async def save_frame(
    request: Request, id: Annotated[str, Query()], q: Annotated[int, Query()]
) -> dict[str, str]:
    from toeic_grader.exams.video_tools import MAX_FRAME_BYTES, clean_old_frames, save_frame

    entry = _video_entry(request, id)
    body = await _read_body(request, MAX_FRAME_BYTES)
    try:
        # A new file for every capture: the page can undo back to the picture it had before.
        rel = save_frame(entry.video, q, body)  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    # Taking a picture is the moment to tidy: only pictures older than a day that no saved timing
    # file names go, so a page that is open now never loses one.
    await run_in_threadpool(clean_old_frames, entry.video)  # type: ignore[arg-type]
    return {"image": rel}


@router.get("/exam/frame")
def get_frame(
    request: Request,
    id: Annotated[str, Query()],
    q: Annotated[int, Query()],
    full: Annotated[bool, Query()] = False,
    image: Annotated[str | None, Query(max_length=200)] = None,
) -> Response:
    """The question's picture. `image` names one picture as the timing file stores it (a plain
    file name of this video's assets folder for the same question); without it, the picture the
    saved timing file names for the question, else q{q}.png. `full=1` is the uncropped frame
    kept next to an automatic crop.

    Most pictures have no uncropped copy, and the page asks to know: 204, not an error.
    """
    from toeic_grader.exams.video_tools import assets_dir, frame_file

    entry = _video_entry(request, id)
    video: Path = entry.video  # type: ignore[assignment]
    if image is not None:
        named = frame_file(video, q, image)
        if named is None or not named.is_file():
            raise HTTPException(404, "Chưa chụp ảnh")
        return FileResponse(named, media_type="image/png")
    path = assets_dir(video) / (f"q{q}_full.png" if full else f"q{q}.png")
    if not full:
        saved = _saved_frame(video, q)
        if saved is not None:
            path = saved
    if not path.is_file():
        if full:
            return Response(status_code=204)
        raise HTTPException(404, "Chưa chụp ảnh")
    return FileResponse(path, media_type="image/png")


def _saved_frame(video: Path, q: int) -> Path | None:
    """The picture the saved timing file names for question `q`, if that file exists."""
    from toeic_grader.exams.video_tools import frame_file

    try:
        data = json.loads(timing_path_for(video).read_text("utf-8"))
        items = data["items"]
        image = next(i.get("image") for i in items if isinstance(i, dict) and i.get("q") == q)
    except (OSError, ValueError, KeyError, TypeError, StopIteration, AttributeError):
        return None
    named = frame_file(video, q, image)
    return named if named is not None and named.is_file() else None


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
    from toeic_grader.pipeline.asr import ModelUnavailable

    entry = _video_entry(request, id)
    segs = [[s, e] for s, e in body.segments]
    if any(
        not (math.isfinite(s) and math.isfinite(e)) or s < 0 or e <= s or e - s > 180
        for s, e in segs
    ):
        raise HTTPException(400, "mỗi đoạn phải dài 0–180 giây")
    audio = segments_audio(entry.video, segs)  # type: ignore[arg-type]
    if len(audio) < SAMPLE_RATE // 2:
        raise HTTPException(400, "đoạn đã đánh dấu không có tiếng")
    try:
        result = _analysis(request).analyzer.transcribe(audio)
    except ModelUnavailable as exc:
        # Same answer as subtitles.py (503): the message already says what to do.
        raise HTTPException(503, str(exc)) from exc
    return {"text": result.text}


class ClipBody(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str = Field(min_length=1, max_length=1000)
    start: float = Field(ge=0, le=86400)
    end: float | None = Field(default=None, gt=0, le=86400)


@router.post("/exam/transcribe-clip")
async def transcribe_clip(request: Request, body: ClipBody) -> dict[str, Any]:
    """Draft transcript of one clip of a listening file in `tai-lieu/`.

    The Node server resolves file and window from the exam's content. Never downloads the model
    (409 `model_missing`); stops when the caller disconnects (the learner left the page).
    """
    from toeic_grader.exams import clip_transcribe as ct

    cancel = threading.Event()

    def run() -> dict[str, Any]:
        return ct.transcribe_clip(
            _analysis(request).analyzer,
            body.path,
            body.start,
            body.end,
            media_root=ct.media_root(),
            cancel=cancel,
        )

    task = asyncio.ensure_future(run_in_threadpool(run))
    try:
        while True:
            done, _ = await asyncio.wait({task}, timeout=0.5)
            if done:
                break
            if await request.is_disconnected():
                cancel.set()
        return task.result()
    except ct.ClipError as exc:
        raise HTTPException(exc.status, {"code": exc.code, "message": exc.message}) from exc
    finally:
        if not task.done():
            cancel.set()


@router.post("/exam/export")
def export_video_pack(request: Request, id: Annotated[str, Query()]) -> dict[str, Any]:
    from toeic_grader.exams.video_tools import export_pack

    entry = _video_entry(request, id)
    try:
        target, report = export_pack(entry.video, _config(request).paths.resolved_exams_dir)  # type: ignore[arg-type]
    except ExamError as exc:
        detail = {"message": str(exc), "errors": exc.report.errors if exc.report else []}
        raise HTTPException(422, detail) from exc
    except FileNotFoundError as exc:
        raise HTTPException(404, "Video chưa có file mốc thời gian (.timing.json)") from exc
    except (UnicodeDecodeError, ValueError, KeyError, TypeError) as exc:
        raise HTTPException(400, "File mốc thời gian bị hỏng hoặc thiếu câu") from exc
    title = None
    with contextlib.suppress(OSError, ValueError, AttributeError):
        title = json.loads((target / "manifest.json").read_text("utf-8")).get("title")
    return {"pack_id": f"pack:{target.name}", "title": title, "warnings": report.warnings}


class SplitBody(BaseModel):
    # The page's current (possibly unsaved) marks; only the fields used here are read.
    items: list[dict[str, Any]] = Field(min_length=1, max_length=11)


@router.post("/exam/split")
def split_video_exam(
    request: Request, id: Annotated[str, Query()], body: SplitBody
) -> dict[str, Any]:
    """Start drafting pictures, questions and sample answers from the marks."""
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
    """Draft timing marks from the soundtrack's beeps, or its spoken directions (nothing is saved).

    A sync endpoint: it takes seconds (beeps) to minutes (directions), so it runs in a thread.
    """
    from toeic_grader.exams.auto_apply import suggest_for_video

    entry = _video_entry(request, id)
    try:
        listen = request.app.state.analysis.analyzer.narration
        return suggest_for_video(entry.video, listen).as_dict()  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc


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
            listen = request.app.state.analysis.analyzer.narration
            marked = await run_in_threadpool(
                auto_mark, result.video, title=result.title, listen=listen
            )
            marks = marked.as_dict()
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
    # One link the learner pasted; browser cookies are never read (extra fields return 422).
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=1, max_length=2000)
    # "720" | "1080"; "fast" and "best" from older pages still work (720, 1080).
    quality: Literal["720", "1080", "fast", "best"] = "720"
    writing: bool = False  # a TOEIC Writing video: make a Writing draft of its screens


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
