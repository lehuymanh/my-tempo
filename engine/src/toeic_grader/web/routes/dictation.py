"""Dictation subtitle routes: YouTube captions, embedded subtitles, offline Whisper."""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from starlette.concurrency import run_in_threadpool

from toeic_grader.exams import importer, subtitles
from toeic_grader.web.routes.common import _analysis, _CleanJsonRoute, _config

router = APIRouter(route_class=_CleanJsonRoute)
log = logging.getLogger(__name__)


class DictationYoutubeBody(BaseModel):
    # Forbid extra fields so cookie options are rejected with HTTP 422.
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
            try:
                vtt, duration_s = await run_in_threadpool(subtitles.extract_embedded_vtt, tmp_path)
            except Exception as exc:
                if mode == "embedded":
                    raise
                log.warning(
                    "embedded subtitle extraction failed (%s); falling back to whisper",
                    type(exc).__name__,
                )
                vtt = None
            if vtt is not None:
                return {
                    "source": "embedded",
                    "format": "vtt",
                    "duration_s": duration_s,
                    "content": vtt,
                }
            if mode == "embedded":
                raise HTTPException(404, "Video không có phụ đề nhúng.")

        if await request.is_disconnected():
            raise HTTPException(499, "Kết nối đã đóng trước khi tạo phụ đề.")

        analyzer = _analysis(request).analyzer
        whisper_data, whisper_dur = await run_in_threadpool(
            subtitles.transcribe_video_to_whisper_json, tmp_path, analyzer, quality=quality
        )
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
