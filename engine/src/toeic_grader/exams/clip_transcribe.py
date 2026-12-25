"""Draft transcript of one listening clip of a mock exam (C3-12).

The page asks for a clip of an audio file the learner already has in `tai-lieu/`; this module cuts
the clip, checks it, and runs the speech model that is *already on the machine*. It never
downloads a model: when the model is missing the caller gets `model_missing` and tells the learner.

The Node server resolves the file and the time window from the exam's own content and passes an
absolute path; the folder it may come from is still checked here (`NHIP_MEDIA_ROOT`), so a leaked
engine key cannot read other files.
"""

from __future__ import annotations

import math
import os
import re
import threading
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.exams.common import ExamError

MEDIA_ROOT_ENV = "NHIP_MEDIA_ROOT"
MAX_CLIP_S = (
    240.0  # about four minutes: the longest group of questions on a real tape is far shorter
)
AUDIO_EXT = frozenset({".mp3", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".flac"})
SAMPLE_RATE = 16000
MIN_PEAK = 0.01  # quieter than this is silence or hiss, not speech
_ABBREVIATIONS = frozenset(
    {
        "mr.",
        "mrs.",
        "ms.",
        "dr.",
        "prof.",
        "st.",
        "jr.",
        "sr.",
        "inc.",
        "co.",
        "ltd.",
        "corp.",
        "vs.",
        "no.",
        "a.m.",
        "p.m.",
        "etc.",
    }
)


class ClipError(Exception):
    """A refusal the learner can act on: `code` is for the page, `message` is Vietnamese."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def media_root() -> Path:
    raw = os.environ.get(MEDIA_ROOT_ENV, "").strip()
    if not raw:
        raise ClipError(503, "no_media_root", "Bộ máy chưa biết thư mục tệp nghe của Nhịp.")
    return Path(raw).resolve()


def check_path(path: str, root: Path) -> Path:
    """The real file behind `path`: absolute, inside `root`, no `..`, no link leading out."""
    if not isinstance(path, str) or not path or "\x00" in path or not os.path.isabs(path):
        raise ClipError(400, "path", "Đường dẫn tệp nghe không hợp lệ.")
    real = Path(os.path.realpath(path))
    root_real = Path(os.path.realpath(root))
    if real != root_real and root_real not in real.parents:
        raise ClipError(400, "path", "Tệp nghe phải nằm trong thư mục tai-lieu của Nhịp.")
    if real.suffix.lower() not in AUDIO_EXT:
        raise ClipError(400, "path", "Đây không phải tệp âm thanh.")
    if not real.is_file():
        raise ClipError(404, "missing", "Không thấy tệp nghe này.")
    return real


def sentence_lines(text: str) -> str:
    """One sentence per line (reads better as a conversation); "Mr. Kim", "9 a.m." stay whole."""
    words = str(text or "").split()
    out: list[str] = []
    for i, word in enumerate(words):
        out.append(word)
        if i + 1 >= len(words):
            continue
        ends = re.search(r"[.?!][\"')\]]*$", word) is not None
        nxt = words[i + 1]
        starts = re.match(r"[\"'(\[]*[A-Z0-9]", nxt) is not None
        out.append("\n" if ends and starts and word.lower() not in _ABBREVIATIONS else " ")
    return "".join(out)


def _too_long() -> ClipError:
    minutes = round(MAX_CLIP_S / 60)
    return ClipError(
        413, "too_long", f"Đoạn này dài hơn {minutes} phút nên máy không chép. Hãy dán lời thoại."
    )


def check_window(start: float, end: float | None) -> tuple[float, float]:
    if not isinstance(start, (int, float)) or isinstance(start, bool) or not math.isfinite(start):
        raise ClipError(400, "window", "Thời gian bắt đầu không hợp lệ.")
    if start < 0:
        raise ClipError(400, "window", "Thời gian bắt đầu không hợp lệ.")
    if end is None:
        return float(start), float(start) + MAX_CLIP_S + 1.0
    if not isinstance(end, (int, float)) or isinstance(end, bool) or not math.isfinite(end):
        raise ClipError(400, "window", "Thời gian kết thúc không hợp lệ.")
    if end <= start:
        raise ClipError(400, "window", "Đoạn nghe rỗng: chỗ kết thúc phải sau chỗ bắt đầu.")
    if end - start > MAX_CLIP_S:
        raise _too_long()
    return float(start), float(end)


def _model_missing(engine: Any) -> ClipError:
    mb = 0
    try:
        mb = int(engine.status().get("total_mb") or 0)
    except Exception:
        mb = 0
    size = f" (khoảng {mb} MB)" if mb else ""
    return ClipError(
        409,
        "model_missing",
        f"Chưa có mô hình nghe chữ trên máy{size}. Máy chưa tải gì cả: "
        "mở Nói & Viết để tải một lần, rồi thử lại.",
    )


def transcribe_clip(
    analyzer: Any,
    path: str | Path,
    start: float,
    end: float | None,
    *,
    media_root: Path,
    cancel: threading.Event | None = None,
) -> dict[str, Any]:
    """{ text, seconds, model } of [start, end] in `path`. Raises ClipError; never downloads."""
    from toeic_grader.exams.subtitles import preprocess_dictation_audio
    from toeic_grader.exams.video_tools import extract_audio
    from toeic_grader.pipeline.asr import Cancelled, ModelUnavailable

    cancel = cancel or threading.Event()

    def stop_if_cancelled() -> None:
        if cancel.is_set():
            raise ClipError(499, "cancelled", "Đã dừng.")

    stop_if_cancelled()
    file = check_path(str(path), media_root)
    lo, hi = check_window(start, end)
    engine = getattr(analyzer, "engine", None)
    if engine is not None and not engine.status().get("ready"):
        raise _model_missing(engine)
    try:
        audio = extract_audio(file, lo, hi)
    except ExamError as exc:
        raise ClipError(400, "decode", "Tệp này không có tiếng để chép.") from exc
    except Exception as exc:
        raise ClipError(400, "decode", "Không đọc được tệp nghe này.") from exc
    stop_if_cancelled()
    if len(audio) > MAX_CLIP_S * SAMPLE_RATE:
        raise _too_long()
    seconds = round(len(audio) / SAMPLE_RATE, 2)
    if len(audio) < SAMPLE_RATE // 2 or float(np.max(np.abs(audio))) < MIN_PEAK:
        raise ClipError(422, "no_speech", "Máy không nghe thấy tiếng nói trong đoạn này.")
    audio = preprocess_dictation_audio(audio, sr=SAMPLE_RATE)
    fn = getattr(engine, "transcribe_dictation", None)
    try:
        res = (
            fn(audio, quality="standard", cancel=cancel)
            if callable(fn)
            else analyzer.transcribe(audio)
        )
    except ModelUnavailable as exc:
        raise _model_missing(engine) from exc
    except Cancelled as exc:
        raise ClipError(499, "cancelled", "Đã dừng.") from exc
    stop_if_cancelled()
    text = sentence_lines(getattr(res, "text", "") or "")
    if not text.strip():
        raise ClipError(422, "no_speech", "Máy không nghe thấy tiếng nói trong đoạn này.")
    model = getattr(getattr(engine, "cfg", None), "model", None)
    return {"text": text, "seconds": seconds, "model": model}
