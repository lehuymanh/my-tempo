"""Phone-level feedback and offline Kokoro neural TTS routes."""

from __future__ import annotations

import math
from typing import Annotated, Any, Literal

import numpy as np
from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader.audio.wav import WavError, frame_dbfs, read_wav
from toeic_grader.db import connect
from toeic_grader.paths import db_path
from toeic_grader.pipeline.vad import has_voice
from toeic_grader.pronunciation import gop, lexicon, phoneset
from toeic_grader.sessions import SessionNotFound
from toeic_grader.tts.kokoro import MAX_TTS_CHARS, TtsBusy, TtsEngine, TtsError, TtsUnavailable
from toeic_grader.tts.phonemize import phonemize as tts_phonemize
from toeic_grader.web.routes.common import MAX_UPLOAD_BYTES, _CleanJsonRoute, _config, _store

router = APIRouter(route_class=_CleanJsonRoute)
MIN_WORD_AUDIO_S = 0.1


def _safe_ipa(symbol: str) -> str:
    try:
        return phoneset.ipa(symbol)
    except KeyError:
        return symbol


class PhoneFeedbackBody(BaseModel):
    q: int = Field(ge=1, le=11)
    start: float = Field(ge=0, le=3600, allow_inf_nan=False)
    phone: str = Field(min_length=1, max_length=4, pattern=r"^[A-Z]{1,2}$")
    word: str = Field(min_length=1, max_length=64)
    heard: str | None = Field(default=None, max_length=8)
    p_error: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)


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
    if not math.isfinite(start) or start < 0:
        raise HTTPException(400, "Mốc thời gian start không hợp lệ")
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


def _phone_engine(request: Request) -> Any:
    phones = getattr(request.app.state, "phones", None)
    if phones is not None:
        return phones
    analysis = getattr(request.app.state, "analysis", None)
    analyzer = getattr(analysis, "analyzer", None)
    return getattr(analyzer, "phones", None)


@router.post("/pronunciation/check-word")
async def check_word_pronunciation(
    request: Request,
    audio: Annotated[UploadFile, File()],
    word: Annotated[str, Form()],
    accent: Annotated[Literal["us", "uk"], Form()] = "us",
) -> dict[str, Any]:
    clean_word = word.strip()
    if not clean_word or len(clean_word) > 64:
        raise HTTPException(400, "Từ cần kiểm tra phải dài từ 1 đến 64 ký tự.")

    data = await audio.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Tệp âm thanh vượt quá giới hạn dung lượng cho phép.")

    try:
        info, samples = read_wav(data)
    except WavError as exc:
        raise HTTPException(400, str(exc)) from exc

    if info.duration_s < MIN_WORD_AUDIO_S:
        raise HTTPException(400, "Đoạn ghi âm quá ngắn (cần ít nhất 0,1 giây).")

    duration_s = round(info.duration_s, 3)
    frames = frame_dbfs(samples, rate=info.sample_rate)
    speech_level_dbfs = round(max(frames), 1) if frames else -60.0
    audio_info = {"duration_s": duration_s, "speech_level_dbfs": speech_level_dbfs}

    wp_list = lexicon.words_with_phones([clean_word])
    measured_words = [w for w in wp_list if w.measured]
    if measured_words:
        expected_phones = [p for w in measured_words for p in w.variants[0]]
        expected_ipa = " ".join(
            "".join(_safe_ipa(p) for p in w.variants[0]) for w in measured_words
        )
    else:
        expected_phones = []
        expected_ipa = tts_phonemize(clean_word, british=(accent == "uk"))

    phones = _phone_engine(request)
    if phones is None or not phones.available():
        return {
            "status": "phoneme_model_missing",
            "word": clean_word,
            "accent": accent,
            "expected_ipa": expected_ipa,
            "phonemes": [
                {
                    "phone": p,
                    "ipa": _safe_ipa(p),
                    "status": "ok",
                    "heard": None,
                    "heard_ipa": None,
                    "score": None,
                    "tip": None,
                }
                for p in expected_phones
            ],
            "audio": audio_info,
            "message": "Chưa tải mô hình nhận diện âm vị (5-PA). Hãy tải mô hình để chấm từng âm.",
        }

    audio_np = np.asarray(samples, dtype=np.float32) / 32768.0
    if not has_voice(audio_np, _config(request).vad):
        # The phone model names some sound for every frame, even silence: never score that.
        return {
            "status": "no_speech",
            "word": clean_word,
            "accent": accent,
            "expected_ipa": expected_ipa,
            "phonemes": [],
            "audio": audio_info,
            "message": "Không nghe thấy giọng bạn trong bản ghi. Xem mic có bật và đúng thiết bị "
            "không, rồi đọc to hơn và thử lại.",
        }
    logits = await run_in_threadpool(phones.logits, audio_np)
    scored = gop.score(logits, wp_list) if measured_words else None
    if not scored:
        return {
            "status": "ok",
            "word": clean_word,
            "accent": accent,
            "expected_ipa": expected_ipa,
            "phonemes": [
                {
                    "phone": p,
                    "ipa": _safe_ipa(p),
                    "status": "ok",
                    "heard": None,
                    "heard_ipa": None,
                    "score": None,
                    "tip": None,
                }
                for p in expected_phones
            ],
            "audio": audio_info,
            "message": "Từ này chưa có trong bộ âm chuẩn trên máy nên chưa chấm được từng âm. "
            "Bạn bấm US hoặc UK để nghe mẫu rồi tự so."
            if not measured_words
            else "Chưa tách được từng âm trong bản ghi này. Bạn đọc chậm và rõ hơn rồi thử lại.",
        }

    flagged_ids = {id(p) for _w, p in gop.flag(scored)}
    phonemes_out: list[dict[str, Any]] = []
    for w_score in scored:
        for p in w_score.phones:
            p_ipa = _safe_ipa(p.phone)
            heard_ipa = _safe_ipa(p.heard) if p.heard else None
            is_flagged = id(p) in flagged_ids
            is_mismatch = bool(p.heard and p.heard != p.phone)
            if is_flagged:
                status = "error"
            elif is_mismatch:
                status = "warn"
            else:
                status = "ok"

            tip: str | None = None
            if status != "ok":
                if heard_ipa and heard_ipa != p_ipa:
                    tip = (
                        f"Âm /{p_ipa}/ nghe giống /{heard_ipa}/; "
                        f"hãy chú ý khẩu hình khi phát âm /{p_ipa}/."
                    )
                else:
                    tip = f"Cần phát âm rõ âm /{p_ipa}/ hơn."

            phonemes_out.append(
                {
                    "phone": p.phone,
                    "ipa": p_ipa,
                    "status": status,
                    "heard": p.heard,
                    "heard_ipa": heard_ipa,
                    "score": round(max(0.0, min(1.0, 1.0 - (p.p_error or 0.0))), 3),
                    "tip": tip,
                }
            )

    return {
        "status": "ok",
        "word": clean_word,
        "accent": accent,
        "expected_ipa": expected_ipa,
        "phonemes": phonemes_out,
        "audio": audio_info,
        # The sound inventory (CMUdict) is American only.
        "message": "Nhịp đang so với cách đọc giọng Mỹ. Giọng Anh có thể khác ở vài âm "
        "(vd. âm /r/ cuối từ), khác như vậy không phải là sai."
        if accent == "uk"
        else None,
    }
