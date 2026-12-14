"""Phone-level feedback and offline Kokoro neural TTS routes."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader.db import connect
from toeic_grader.paths import db_path
from toeic_grader.sessions import SessionNotFound
from toeic_grader.tts.kokoro import MAX_TTS_CHARS, TtsBusy, TtsEngine, TtsError, TtsUnavailable
from toeic_grader.web.routes.common import _CleanJsonRoute, _config, _store

router = APIRouter(route_class=_CleanJsonRoute)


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
