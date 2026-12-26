"""Speaking practice sessions, uploads, analysis, evidence, and self-checks routes."""

from __future__ import annotations

import json
import re
from typing import Annotated, Any

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from toeic_grader.exams.writing import WritingPack
from toeic_grader.sessions import SessionBusy, SessionError, SessionNotFound
from toeic_grader.web.routes.common import (
    MAX_UPLOAD_BYTES,
    SelfCheckBody,
    _active_grader,
    _analysis,
    _CleanJsonRoute,
    _config,
    _entry,
    _grading_lock,
    _loaded,
    _read_json,
    _store,
)

router = APIRouter(route_class=_CleanJsonRoute)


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


@router.post("/sessions/{session_id}/finish-recorded")
def finish_recorded_session(request: Request, session_id: str) -> dict[str, list[int]]:
    """Submit an attempt that was cut short, for the questions that were recorded."""
    try:
        result = _store(request).finish_recorded(session_id)
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy bài làm (có thể đã bị xoá)") from exc
    except SessionError as exc:
        raise HTTPException(400, str(exc)) from exc
    for item in _store(request).get(session_id)["items"]:
        if item["status"] in ("recorded", "failed"):
            _analysis(request).enqueue(session_id, item["q"])
    return result


@router.get("/sessions/{session_id}/media")
def session_media(request: Request, session_id: str, name: Annotated[str, Query()]) -> FileResponse:
    """A picture or document of the session's questions, kept in the session (see
    SessionStore.media_path): the review page still has it when the exam leaves the library."""
    try:
        return FileResponse(_store(request).media_path(session_id, name))
    except SessionNotFound as exc:
        raise HTTPException(404, "Không tìm thấy tranh hoặc tài liệu") from exc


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
        | ({"unheard": True} if w.get("unheard") else {})
        for w in asr.get("words") or []
        if str(w.get("w", "")).strip()
    ]
    return {
        "status": ev.get("status"),
        "transcript": asr.get("text"),
        # Word-level confidence: the page marks words the recogniser was unsure of.
        "words": words,
        "low_conf_p": low_p,
        "low_conf_count": sum(1 for w in words if float(w["p"]) < low_p and "unheard" not in w),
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
        # Analyses saved by older versions carry the model's path on this computer.
        "reason": re.sub(r"\s*\([^()]*[/\\][^()]*\)", "", level.get("reason") or "") or None,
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
    with _grading_lock(request):
        if active := _active_grader(request, "speaking", session_id):
            raise HTTPException(409, f"{active} đang chấm bài này, đợi xong rồi xóa")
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
