"""REST API used by the browser UI."""

from __future__ import annotations

import json
import logging
import os
import uuid
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader import __version__, claude_desktop
from toeic_grader.config import AppConfig
from toeic_grader.db import connect
from toeic_grader.exams import importer, manage, registry
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.manifest import TestPack
from toeic_grader.exams.timing import VideoExam, timing_path_for, validate_timing_data
from toeic_grader.exams.timings import as_public_dict
from toeic_grader.launcher import APP_ID
from toeic_grader.paths import db_path
from toeic_grader.pipeline.runner import AnalysisQueue
from toeic_grader.sessions import SessionError, SessionNotFound, SessionStore

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 60 s of 16 kHz 16-bit mono is ~1.9 MB

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api")


def _config(request: Request) -> AppConfig:
    config: AppConfig = request.app.state.config
    return config


def _store(request: Request) -> SessionStore:
    store: SessionStore = request.app.state.store
    return store


def _analysis(request: Request) -> AnalysisQueue:
    analysis: AnalysisQueue = request.app.state.analysis
    return analysis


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


@router.get("/health")
def health() -> dict[str, str]:
    """Lets a second `toeic-app serve` recognise this app on a busy port (launcher.py)."""
    return {"app": APP_ID, "version": __version__}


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
            "renamable": e.kind == "pack"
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
    from toeic_grader.exams.video_tools import MAX_FRAME_BYTES, save_frame

    entry = _video_entry(request, id)
    body = await request.body()
    if len(body) > MAX_FRAME_BYTES:
        raise HTTPException(413, "Ảnh quá lớn")
    try:
        rel = save_frame(entry.video, q, body)  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"image": rel}


@router.get("/exam/frame")
def get_frame(
    request: Request, id: Annotated[str, Query()], q: Annotated[int, Query()]
) -> FileResponse:
    from toeic_grader.exams.video_tools import assets_dir

    entry = _video_entry(request, id)
    path = assets_dir(entry.video) / f"q{q}.png"  # type: ignore[arg-type]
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
    from toeic_grader.exams.auto_marks import suggest_marks
    from toeic_grader.exams.video_tools import extract_audio

    entry = _video_entry(request, id)
    try:
        # The whole soundtrack (decoding stops at the end of the stream).
        audio = extract_audio(entry.video, 0.0, float("inf"))  # type: ignore[arg-type]
    except ExamError as exc:
        raise HTTPException(400, str(exc)) from exc
    return suggest_marks(audio).as_dict()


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


@router.get("/sessions/{session_id}/grades")
def get_grades(request: Request, session_id: str) -> dict[str, Any]:
    """Grades saved by Claude (MCP now, API mode later) and the app-computed range."""
    from toeic_grader.grading.store import GradeStore

    store = GradeStore(_config(request))
    try:
        grades = store.grades(session_id)
        summary = store.summary(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy session") from exc
    return {
        "grades": [
            {
                "q": q,
                "scores": g["grade"]["scores"],
                "confidence": g["grade"]["confidence"],
                "feedback_vi": g["grade"]["feedback_vi"],
                "improved_answer_en": g["grade"]["improved_answer_en"],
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
        raise HTTPException(404, "Không tìm thấy session") from exc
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
        raise HTTPException(404, "Không tìm thấy session") from exc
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
        "pause_count": flu.get("pause_count"),
        "long_pause_count": flu.get("long_pause_count"),
        "filled_pauses": flu.get("filled_pause_count_lower_bound"),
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
        raise HTTPException(404, "Không tìm thấy session") from exc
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
        raise HTTPException(404, "Chưa có evidence") from exc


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
        raise HTTPException(404, "Không tìm thấy session") from exc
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
        raise HTTPException(404, "Không tìm thấy session") from exc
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
    url: str = Field(min_length=1, max_length=2000)
    quality: Literal["fast", "best"] = "fast"
    cookies_from_browser: Literal["firefox", "edge", "chrome"] | None = None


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
        job_id = jobs.submit(body.url, body.quality, body.cookies_from_browser)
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
