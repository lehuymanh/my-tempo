"""YouTube and offline subtitle extraction for the dictation feature.

Fetches English captions via yt-dlp (metadata only, never downloading media and never reading
browser cookies) with a strict HTTPS allowlist for YouTube/Google timedtext hosts and an 8 MB
download cap. For local videos, extracts embedded subtitle streams via PyAV to WebVTT and falls
back to offline Whisper transcription with word timestamps.
"""

from __future__ import annotations

import logging
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from toeic_grader.exams import importer
from toeic_grader.exams.common import ExamError
from toeic_grader.pipeline.asr import ModelUnavailable

log = logging.getLogger(__name__)

MAX_SUBTITLE_BYTES = 8 * 1024 * 1024
FORMAT_PRIORITY = ("json3", "srv3", "vtt")
TIMEOUT_S = 20.0
MAX_REDIRECTS = 3
DICTATION_QUALITIES = ("fast", "standard", "accurate")
MAX_DICTATION_AUDIO_S = 3600  # 60 minutes cap to avoid excessive RAM in sosfiltfilt/Whisper

_TARGET_RMS = 10.0 ** (-20.0 / 20.0)  # -20 dBFS = 0.1
_MAX_GAIN = 10.0 ** (24.0 / 20.0)  # +24 dB cap
_LIMITER_CEIL = 0.95
_SILENCE_RMS_FLOOR = 1e-6
_DECORATIVE_CHARS = " \t\r\n.!?,;:-♪♫"

# Anchored without overlapping decorative prefixes/suffixes (callers strip them first).
_HALLUCINATION_CLAUSE_RE = re.compile(
    r"^(?:"
    r"thanks?(?:\s+you)?\s+for\s+watching"
    r"|please\s+(?:like\s+and\s+)?subscribe"
    r"|subscribe(?:\s+to\s+(?:my|the)\s+channel)?"
    r"|like\s+and\s+subscribe"
    r"|don'?t\s+forget\s+to\s+subscribe"
    r"|see\s+you\s+(?:in\s+the\s+next\s+video|next\s+time)"
    r"|subtitles?\s+by\s+\S+"
    r"|transcribed\s+by\s+\S+"
    r"|captions?\s+by\s+\S+"
    r"|www\.\S+"
    r"|https?://\S+"
    r"|\[[^\]]*\]"
    r"|\([^)]*\)"
    r")$",
    re.IGNORECASE,
)

_ABBREVIATIONS = frozenset(
    {
        "mr.",
        "mrs.",
        "ms.",
        "dr.",
        "prof.",
        "sr.",
        "jr.",
        "st.",
        "ave.",
        "inc.",
        "ltd.",
        "co.",
        "corp.",
        "dept.",
        "ext.",
        "vs.",
        "etc.",
        "e.g.",
        "i.e.",
        "a.m.",
        "p.m.",
        "no.",
        "jan.",
        "feb.",
        "mar.",
        "apr.",
        "aug.",
        "sept.",
        "oct.",
        "nov.",
        "dec.",
        "u.s.",
        "u.s.a.",
        "u.k.",
        "ph.d.",
        "m.s.",
        "b.a.",
        "m.a.",
        "d.c.",
    }
)

_CONJUNCTIONS = frozenset(
    {
        "and",
        "but",
        "or",
        "so",
        "because",
        "although",
        "though",
        "while",
        "when",
        "where",
        "if",
        "unless",
        "until",
        "since",
        "before",
        "after",
        "however",
        "therefore",
        "which",
        "that",
    }
)

ALLOWED_TIMEDTEXT_HOSTS = frozenset(
    {
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "s.youtube.com",
        "timedtext.google.com",
        "video.google.com",
    }
)

_ACCENT_ORDER: dict[str, tuple[str, ...]] = {
    "us": ("en-us", "en", "en-orig", "en-gb"),
    "uk": ("en-gb", "en", "en-orig", "en-us"),
    "auto": ("en-us", "en-gb", "en", "en-orig"),
}

_ASS_TAG_RE = re.compile(r"\{[^}]*\}")
_VTT_TAG_NEWLINE_RE = re.compile(r"\\[Nn]")
_CTRL_OR_BACKSLASH_RE = re.compile(r"[\x00-\x1f\x7f\\]")


class SubtitleError(Exception):
    """Subtitle fetch or extraction failed; carries a Vietnamese message and HTTP status."""

    def __init__(self, message: str, status: int = 502) -> None:
        super().__init__(message)
        self.status = status


class YtdlpUnavailable(SubtitleError):
    def __init__(self, message: str = "Chưa cài yt-dlp để tự lấy phụ đề YouTube.") -> None:
        super().__init__(message, status=503)


class SubtitleNotFound(SubtitleError):
    def __init__(self, message: str = "Video không có phụ đề tiếng Anh.") -> None:
        super().__init__(message, status=404)


@dataclass(frozen=True)
class SubtitleTrack:
    lang: str
    kind: str  # "manual" | "auto"
    label: str
    formats: tuple[tuple[str, str], ...]  # ordered (ext, url)

    def public(self) -> dict[str, Any]:
        return {
            "lang": self.lang,
            "kind": self.kind,
            "label": self.label,
            "formats": [fmt for fmt, _ in self.formats],
        }


def is_allowed_timedtext_url(url: str) -> bool:
    """Allow only HTTPS URLs on YouTube/Google timedtext hosts without credentials."""
    if not isinstance(url, str) or _CTRL_OR_BACKSLASH_RE.search(url):
        return False
    cleaned = url.strip()
    if not cleaned:
        return False
    try:
        parts = urlparse(cleaned)
        port = parts.port
    except ValueError:
        return False
    if parts.scheme != "https":
        return False
    if parts.username is not None or parts.password is not None:
        return False
    if port not in (None, 443):
        return False
    host = (parts.hostname or "").lower().rstrip(".")
    return host in ALLOWED_TIMEDTEXT_HOSTS


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def __init__(self, max_redirects: int = MAX_REDIRECTS) -> None:
        super().__init__()
        self._remaining = max_redirects

    def redirect_request(
        self,
        req: urllib.request.Request,
        fp: Any,
        code: int,
        msg: str,
        headers: Any,
        newurl: str,
    ) -> urllib.request.Request | None:
        if self._remaining <= 0:
            raise SubtitleError("Quá nhiều chuyển hướng khi tải phụ đề.", status=502)
        if not is_allowed_timedtext_url(newurl):
            raise SubtitleError(
                "Từ chối chuyển hướng phụ đề sang máy chủ không hợp lệ.", status=502
            )
        self._remaining -= 1
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _download_timedtext(url: str) -> tuple[bytes, str]:
    """Download caption bytes from an allowlisted HTTPS timedtext URL, capped at 8 MB."""
    if not is_allowed_timedtext_url(url):
        raise SubtitleError("Địa chỉ phụ đề không thuộc máy chủ YouTube/Google hợp lệ.", status=502)
    opener = urllib.request.build_opener(_SafeRedirectHandler())
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "NhipTOEIC/1.0", "Accept-Encoding": "identity"},
    )
    try:
        with opener.open(req, timeout=TIMEOUT_S) as resp:
            content_type = str(resp.headers.get("Content-Type") or "")
            declared = resp.headers.get("Content-Length")
            if declared and declared.isdigit() and int(declared) > MAX_SUBTITLE_BYTES:
                raise SubtitleError("Tệp phụ đề quá lớn (vượt quá 8 MB).", status=413)
            buf = bytearray()
            while True:
                chunk = resp.read(64 * 1024)
                if not chunk:
                    break
                buf.extend(chunk)
                if len(buf) > MAX_SUBTITLE_BYTES:
                    raise SubtitleError("Tệp phụ đề quá lớn (vượt quá 8 MB).", status=413)
            return bytes(buf), content_type
    except SubtitleError:
        raise
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise SubtitleError(
                "YouTube đang giới hạn tốc độ tải phụ đề, hãy đợi vài phút rồi thử lại.", status=429
            ) from exc
        raise SubtitleError(f"Không tải được phụ đề (HTTP {exc.code}).", status=502) from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise SubtitleError("Không tải được nội dung phụ đề từ YouTube.", status=502) from exc


def _is_english_lang(lang: str) -> bool:
    low = lang.lower()
    return low == "en" or low.startswith("en-")


def _track_label(lang: str, kind: str) -> str:
    kind_vi = "thủ công" if kind == "manual" else "tự động"
    return f"{lang} ({kind_vi})"


def _collect_english_tracks(info: dict[str, Any]) -> list[SubtitleTrack]:
    tracks: list[SubtitleTrack] = []
    sources = (
        ("manual", info.get("subtitles") or {}),
        ("auto", info.get("automatic_captions") or {}),
    )
    for kind, mapping in sources:
        if not isinstance(mapping, dict):
            continue
        for lang, entries in mapping.items():
            if not isinstance(lang, str) or not _is_english_lang(lang):
                continue
            if not isinstance(entries, list):
                continue
            by_ext: dict[str, str] = {}
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                ext = str(entry.get("ext") or "").lower()
                url = str(entry.get("url") or "").strip()
                if ext not in FORMAT_PRIORITY or not url:
                    continue
                if not is_allowed_timedtext_url(url):
                    continue
                by_ext.setdefault(ext, url)
            ordered = tuple((ext, by_ext[ext]) for ext in FORMAT_PRIORITY if ext in by_ext)
            if ordered:
                tracks.append(
                    SubtitleTrack(
                        lang=lang,
                        kind=kind,
                        label=_track_label(lang, kind),
                        formats=ordered,
                    )
                )
    return tracks


def _accent_rank(lang: str, accent: str) -> int:
    order = _ACCENT_ORDER.get(accent, _ACCENT_ORDER["auto"])
    low = lang.lower()
    try:
        return order.index(low)
    except ValueError:
        return len(order)


def _select_track(
    tracks: list[SubtitleTrack],
    *,
    accent: str = "auto",
    lang: str | None = None,
    kind: str | None = None,
) -> SubtitleTrack:
    if lang is not None or kind is not None:
        want_lang = lang.lower() if lang is not None else None
        exact = [
            t
            for t in tracks
            if (want_lang is None or t.lang.lower() == want_lang)
            and (kind is None or t.kind == kind)
        ]
        if exact:
            return min(
                exact,
                key=lambda t: (
                    0 if t.kind == "manual" else 1,
                    _accent_rank(t.lang, accent),
                    t.lang.lower(),
                ),
            )
    return min(
        tracks,
        key=lambda t: (
            0 if t.kind == "manual" else 1,
            _accent_rank(t.lang, accent),
            t.lang.lower(),
        ),
    )


def _video_id_from_canonical(canonical_url: str) -> str:
    return (parse_qs(urlparse(canonical_url).query).get("v") or [""])[0]


def fetch_youtube_subtitles(
    url: str,
    *,
    accent: str = "auto",
    lang: str | None = None,
    kind: str | None = None,
) -> dict[str, Any]:
    """Fetch English captions for one YouTube video using safe yt-dlp metadata options."""
    canonical = importer.parse_youtube_url(url)
    try:
        import yt_dlp
    except ImportError as exc:
        raise YtdlpUnavailable() from exc

    opts: dict[str, Any] = {
        "ignoreconfig": True,
        "skip_download": True,
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "socket_timeout": 30,
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(canonical, download=False)
    except Exception as exc:
        msg, err_kind = importer.explain_youtube_error(str(exc))
        status = 404 if err_kind == "unavailable" else 429 if err_kind == "rate_limit" else 502
        raise SubtitleError(msg, status=status) from exc

    if not isinstance(info, dict):
        raise SubtitleError("Không đọc được thông tin video từ YouTube.", status=502)

    tracks = _collect_english_tracks(info)
    if not tracks:
        raise SubtitleNotFound("Video này không có phụ đề tiếng Anh (thủ công hoặc tự động).")

    selected = _select_track(tracks, accent=accent, lang=lang, kind=kind)
    fmt, sub_url = selected.formats[0]
    raw, _content_type = _download_timedtext(sub_url)
    if len(raw) > MAX_SUBTITLE_BYTES:
        raise SubtitleError("Tệp phụ đề quá lớn (vượt quá 8 MB).", status=413)
    content = raw.decode("utf-8-sig", errors="replace")

    return {
        "video_id": str(info.get("id") or _video_id_from_canonical(canonical)),
        "title": str(info.get("title") or ""),
        "duration_s": info.get("duration"),
        "tracks": [t.public() for t in tracks],
        "selected_track": {
            "lang": selected.lang,
            "kind": selected.kind,
            "label": selected.label,
        },
        "format": fmt,
        "content": content,
    }


def _fmt_vtt_ts(seconds: float) -> str:
    total_ms = max(0, round(seconds * 1000))
    ms = total_ms % 1000
    total_s = total_ms // 1000
    s = total_s % 60
    total_m = total_s // 60
    m = total_m % 60
    h = total_m // 60
    return f"{h:02d}:{m:02d}:{s:02d}.{ms:03d}"


def _clean_subtitle_text(raw: str) -> str:
    text = _VTT_TAG_NEWLINE_RE.sub("\n", raw)
    text = _ASS_TAG_RE.sub("", text)
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return "\n".join(lines).strip()


def _extract_rect_text(rect: Any) -> str:
    ass = getattr(rect, "ass", None)
    if ass:
        raw = ass.decode("utf-8", errors="replace") if isinstance(ass, bytes) else str(ass)
        # ASS Dialogue payload may have comma-separated metadata before the text.
        if raw.startswith("Dialogue:"):
            parts = raw.split(",", 9)
            raw = parts[9] if len(parts) >= 10 else raw
        elif "," in raw and raw.split(",", 1)[0].isdigit():
            # PyAV SubtitleRect.ass format: "ReadOrder,Layer,Style,Name,ML,MR,MV,Effect,Text"
            parts = raw.split(",", 8)
            raw = parts[8] if len(parts) >= 9 else raw
        return _clean_subtitle_text(raw)
    txt = getattr(rect, "text", None)
    if txt:
        raw = txt.decode("utf-8", errors="replace") if isinstance(txt, bytes) else str(txt)
        return _clean_subtitle_text(raw)
    return ""


def _pick_embedded_stream(streams: Any) -> Any:
    for s in streams:
        lang = str((s.metadata or {}).get("language") or "").lower()
        if lang in ("eng", "en", "en-us", "en-gb") or lang.startswith("en-"):
            return s
    return streams[0]


def _container_duration(container: Any, av_mod: Any) -> float | None:
    if container.duration:
        return round(float(container.duration / av_mod.time_base), 3)
    for stream in container.streams:
        if stream.duration and stream.time_base:
            return round(float(stream.duration * stream.time_base), 3)
    return None


def extract_embedded_vtt(path: Path) -> tuple[str | None, float | None]:
    """Extract an embedded subtitle stream to WebVTT using PyAV; (None, duration_s) if absent."""
    import av

    try:
        with av.open(str(path)) as container:
            duration_s = _container_duration(container, av)
            sub_streams = list(container.streams.subtitles)
            if not sub_streams:
                return None, duration_s
            stream = _pick_embedded_stream(sub_streams)
            cues: list[str] = []
            for packet in container.demux(stream):
                if packet.size == 0:
                    continue
                base_s = (
                    float(packet.pts * stream.time_base)
                    if packet.pts is not None and stream.time_base
                    else 0.0
                )
                dur_s = (
                    float(packet.duration * stream.time_base)
                    if packet.duration is not None and stream.time_base
                    else 0.0
                )
                for sub in packet.decode():
                    pts_s = base_s
                    if getattr(sub, "pts", None) is not None:
                        pts_s = float(sub.pts / av.time_base)
                    start_ms = getattr(sub, "start_display_time", None) or 0
                    end_ms = getattr(sub, "end_display_time", None) or 0
                    start_s = pts_s + start_ms / 1000.0
                    end_s = pts_s + end_ms / 1000.0 if end_ms > start_ms else start_s + dur_s
                    if end_s <= start_s:
                        end_s = start_s + 2.0
                    texts = [
                        t
                        for r in (getattr(sub, "rects", None) or ())
                        if (t := _extract_rect_text(r))
                    ]
                    if not texts:
                        continue
                    cues.append(
                        f"{_fmt_vtt_ts(start_s)} --> {_fmt_vtt_ts(end_s)}\n" + "\n".join(texts)
                    )
            if not cues:
                return None, duration_s
            return "WEBVTT\n\n" + "\n\n".join(cues) + "\n", duration_s
    except (av.error.FFmpegError, OSError) as exc:
        log.warning("embedded subtitle extraction failed: %s", type(exc).__name__)
        raise SubtitleError("Không đọc được tệp video/âm thanh.", status=400) from exc


def preprocess_dictation_audio(audio: Any, sr: int = 16000) -> Any:
    """Clean mono dictation audio: NaN/Inf guard, DC removal, 80 Hz HPF, RMS norm, limiter."""
    import numpy as np
    from scipy.signal import butter, sosfiltfilt

    raw = np.asarray(audio)
    if raw.ndim == 0 or raw.size == 0:
        return np.zeros(0, dtype=np.float32)
    if raw.ndim == 2 and raw.shape[1] == 0:
        return np.zeros(0, dtype=np.float32)

    if np.issubdtype(raw.dtype, np.floating) and raw.dtype.itemsize > 4:
        x64 = np.nan_to_num(raw.astype(np.float64, copy=False), nan=0.0, posinf=0.0, neginf=0.0)
        peak_f64 = float(np.max(np.abs(x64)))
        if peak_f64 > 1e30:
            x64 = x64 / peak_f64
        if x64.ndim == 2:
            x64 = np.mean(x64, axis=-1, dtype=np.float64)
        elif x64.ndim > 2:
            x64 = x64.reshape(-1)
        x = np.ascontiguousarray(x64, dtype=np.float32)
    else:
        x = np.asarray(raw, dtype=np.float32)
        if x.ndim == 2:
            x = np.mean(x, axis=-1, dtype=np.float32)
        elif x.ndim > 2:
            x = x.reshape(-1)
        x = np.ascontiguousarray(x, dtype=np.float32)
    if x.size == 0:
        return x

    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
    x = x - np.float32(np.mean(x, dtype=np.float64))

    if sr > 0 and sr / 2.0 > 80.0:
        sos = butter(4, 80.0, btype="highpass", fs=sr, output="sos")
        # sosfiltfilt requires len(x) > padlen (default 3 * (2 * n_sections + 1 - n_zeros)).
        padlen = 3 * (2 * sos.shape[0] + 1)
        if x.size > padlen:
            x = np.asarray(sosfiltfilt(sos, x), dtype=np.float32)
            x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)

    rms = float(np.sqrt(np.mean(np.square(x, dtype=np.float64))))
    if rms >= _SILENCE_RMS_FLOOR:
        gain = min(_TARGET_RMS / rms, _MAX_GAIN)
        if rms > 1e15:
            x = (x.astype(np.float64) * gain).astype(np.float32)
        else:
            x = x * np.float32(gain)

    peak = float(np.max(np.abs(x)))
    if peak > _LIMITER_CEIL:
        x = _LIMITER_CEIL * np.tanh(x / _LIMITER_CEIL)
        x = np.clip(x, -_LIMITER_CEIL, _LIMITER_CEIL)

    return np.ascontiguousarray(np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0), dtype=np.float32)


def _is_hallucination_text(text: str) -> bool:
    stripped = text.strip()
    if not stripped or not stripped.strip(_DECORATIVE_CHARS):
        return True
    cleaned = stripped.strip(_DECORATIVE_CHARS)
    if _HALLUCINATION_CLAUSE_RE.match(cleaned):
        return True
    clauses = [c.strip(_DECORATIVE_CHARS) for c in re.split(r"[.?!]+", stripped)]
    clauses = [c for c in clauses if c]
    return bool(clauses) and all(_HALLUCINATION_CLAUSE_RE.match(c) for c in clauses)


def _is_repeated_nonsense(text: str) -> bool:
    tokens = re.findall(r"[a-z0-9']+", text.lower())
    if len(tokens) < 4:
        return False
    # Same single token dominates or identical short phrase loops back-to-back.
    if len(set(tokens)) == 1:
        return True
    for size in (2, 3):
        if len(tokens) >= size * 3 and len(tokens) % size == 0:
            unit = tokens[:size]
            if all(tokens[i : i + size] == unit for i in range(0, len(tokens), size)):
                return True
    return False


def _normalize_word(
    raw: dict[str, Any], default_start: float, default_end: float
) -> dict[str, Any] | None:
    word_text = str(raw.get("word") if "word" in raw else raw.get("w", "")).strip()
    if not word_text:
        return None
    entry: dict[str, Any] = {
        "start": round(float(raw.get("start", default_start)), 3),
        "end": round(float(raw.get("end", default_end)), 3),
        "word": word_text,
    }
    prob = raw.get("probability") if "probability" in raw else raw.get("p")
    if prob is not None:
        entry["probability"] = round(float(prob), 3)
    return entry


def _is_sentence_end(word: str, next_word: str | None) -> bool:
    core = word.strip("\"'“‘”’()[]{}")
    if not core:
        return False
    if core.endswith(("?", "!")):
        return True
    if not core.endswith(".") or core.endswith(".."):
        return False
    if core.lower() in _ABBREVIATIONS:
        return False
    # Single-letter initial like "A.", decimal fragment, or numbered item like "1. First".
    if len(core) == 2 and core[0].isalpha():
        return False
    stem = core[:-1]
    if stem.isdigit():
        if next_word and next_word[:1].isdigit():
            return False
        if len(stem) <= 2 and next_word and next_word[:1].isupper():
            return False
    return True


def _build_sentence(words: list[dict[str, Any]]) -> dict[str, Any]:
    joined = " ".join(w["word"] for w in words)
    text = re.sub(r"\s+([.,!?;:])", r"\1", joined).strip()
    return {
        "start": words[0]["start"],
        "end": words[-1]["end"],
        "text": text,
        "words": words,
    }


def _should_drop_segment(
    seg: dict[str, Any],
    seg_text: str,
    seg_words: list[dict[str, Any]],
    last_norm_text: str,
    repeat_count: int,
) -> bool:
    if not seg_text:
        return True
    no_speech = float(seg.get("no_speech_prob") or 0.0)
    avg_logprob = seg.get("avg_logprob")
    compression = seg.get("compression_ratio")
    probs = [float(w["probability"]) for w in seg_words if "probability" in w]
    mean_prob = sum(probs) / len(probs) if probs else None

    if _is_hallucination_text(seg_text) and (
        no_speech >= 0.5 or (mean_prob is not None and mean_prob < 0.5) or len(seg_words) <= 6
    ):
        return True
    if no_speech >= 0.85 and (
        (avg_logprob is not None and float(avg_logprob) < -0.5)
        or (mean_prob is not None and mean_prob < 0.35)
    ):
        return True
    if compression is not None and float(compression) > 2.6 and _is_repeated_nonsense(seg_text):
        return True
    norm = re.sub(r"\s+", " ", seg_text.lower()).strip()
    return bool(
        norm
        and norm == last_norm_text
        and len(seg_words) <= 8
        and (
            repeat_count >= 3
            or (
                repeat_count >= 2
                and (no_speech >= 0.4 or (mean_prob is not None and mean_prob < 0.6))
            )
        )
    )


def _split_long_utterance(
    words: list[dict[str, Any]],
    *,
    max_words: int,
    max_dur_s: float,
    soft_max: int,
) -> list[list[dict[str, Any]]]:
    n = len(words)
    if n < 2:
        return [words]
    dur = float(words[-1]["end"]) - float(words[0]["start"])
    over_dur = max_dur_s > 0 and dur > max_dur_s + 2.5
    ends_sentence = _is_sentence_end(words[-1]["word"], None)
    limit = soft_max if ends_sentence else max_words
    over_words = max_words > 0 and n > limit
    if not over_words and not over_dur:
        return [words]

    min_tail = 3 if n >= 8 else (2 if n >= 4 else 1)
    best_i = n // 2
    best_score = float("-inf")
    for i in range(min_tail, n - min_tail + 1):
        prev_w = words[i - 1]
        next_w = words[i]
        gap = float(next_w["start"]) - float(prev_w["end"])
        score = min(120.0, 80.0 + (gap - 0.3) * 100.0) if gap >= 0.3 else 0.0
        prev_raw = prev_w["word"].strip()
        prev_core = prev_raw.rstrip("\"'”’)]}")
        if prev_core.endswith((";", ":", "—", "–")) or prev_raw in ("—", "–", "--"):
            score += 70.0
        elif prev_core.endswith(","):
            score += 50.0
        next_token = next_w["word"].strip("\"'“‘”’()[]{}.,!?;:").lower()
        if next_token in _CONJUNCTIONS:
            score += 25.0
        score -= abs(i - (n - i)) * 3.5
        if score > best_score:
            best_score = score
            best_i = i

    return [
        *_split_long_utterance(
            words[:best_i], max_words=max_words, max_dur_s=max_dur_s, soft_max=soft_max
        ),
        *_split_long_utterance(
            words[best_i:], max_words=max_words, max_dur_s=max_dur_s, soft_max=soft_max
        ),
    ]


def split_whisper_sentences(
    segments: list[dict[str, Any]],
    *,
    pause_s: float = 0.7,
    max_words: int = 22,
    max_dur_s: float = 12.0,
) -> list[dict[str, Any]]:
    """Filter common hallucinations and regroup Whisper words into natural dictation sentences."""
    out: list[dict[str, Any]] = []
    current: list[dict[str, Any]] = []
    last_norm = ""
    repeat_count = 0
    soft_max = min(40, max_words + max(3, round(max_words * 0.2))) if max_words > 0 else 0
    hesitation_pause = max(1.5, pause_s * 2)

    def flush() -> None:
        if not current:
            return
        chunks = _split_long_utterance(
            list(current), max_words=max_words, max_dur_s=max_dur_s, soft_max=soft_max
        )
        for chunk in chunks:
            out.append(_build_sentence(chunk))
        current.clear()

    # Collect items as either normalized word dicts or standalone text-only segments.
    items: list[tuple[str, dict[str, Any]]] = []
    for seg in segments:
        seg_start = round(float(seg.get("start", 0.0)), 3)
        seg_end = round(float(seg.get("end", seg_start)), 3)
        seg_words = [
            nw
            for raw_w in (seg.get("words") or [])
            if (nw := _normalize_word(raw_w, seg_start, seg_end)) is not None
        ]
        seg_text = str(seg.get("text") or "").strip() or " ".join(w["word"] for w in seg_words)
        norm = re.sub(r"\s+", " ", seg_text.lower()).strip()
        next_repeat = repeat_count + 1 if norm and norm == last_norm else 1
        if _should_drop_segment(seg, seg_text, seg_words, last_norm, next_repeat):
            if norm and norm == last_norm:
                repeat_count = next_repeat
            continue
        last_norm = norm
        repeat_count = next_repeat
        if seg_words:
            for w in seg_words:
                items.append(("word", w))
        else:
            items.append(
                (
                    "seg",
                    {"start": seg_start, "end": seg_end, "text": seg_text, "words": []},
                )
            )

    for idx, (kind, payload) in enumerate(items):
        if kind == "seg":
            flush()
            out.append(payload)
            continue
        if current:
            gap = float(payload["start"]) - float(current[-1]["end"])
            # Keep 1-2 word lead-ins ("Well,", "However,") attached across short hesitations.
            is_lead_in = len(current) <= 2 and not _is_sentence_end(
                current[-1]["word"], payload["word"]
            )
            if gap >= (hesitation_pause if is_lead_in else pause_s):
                flush()
        current.append(payload)
        next_word = (
            items[idx + 1][1]["word"]
            if idx + 1 < len(items) and items[idx + 1][0] == "word"
            else None
        )
        if _is_sentence_end(payload["word"], next_word):
            flush()

    flush()
    return out


_HOUR_END_RE = re.compile(r"\b(1[0-2]|[1-9])[?.,!]$")
_MINUTES_AMPM_RE = re.compile(r"^([0-5]\d)\s*[ap]\.?\s?m\b\.?", re.IGNORECASE)
_CLOCK_RE = re.compile(r"\b(1[0-2]|[1-9])[?.,!]?\s+([0-5]\d)(?=\s*[ap]\.?\s?m\b)", re.IGNORECASE)
_MINUTE_ONLY_RE = re.compile(r"[0-5]\d")
_MINUTE_AMPM_WORD_RE = re.compile(r"[0-5]\d[ap]\.?\s?m\b[?.,!]*", re.IGNORECASE)
_AMPM_WORD_RE = re.compile(r"[ap]\.?\s?m\b", re.IGNORECASE)
_HOUR_WORD_RE = re.compile(r"(1[0-2]|[1-9])[?.,!]?")


def join_clock_times(segments: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Whisper may hear "by 3:30 p.m.?" as "by 3?" + "30 p.m.": put the time back together.

    Only an hour followed at once by two-digit minutes and a.m./p.m. is joined.
    """
    out: list[dict[str, Any]] = []
    for seg in segments:
        prev = out[-1] if out else None
        text = str(seg.get("text") or "")
        minutes = _MINUTES_AMPM_RE.match(text)
        near = prev is not None and float(seg["start"]) - float(prev["end"]) < 1.0
        if prev is not None and near and minutes and _HOUR_END_RE.search(str(prev["text"])):
            asked = str(prev["text"]).endswith("?") and not text[minutes.end() :].strip()
            prev["text"] = f"{prev['text']} {text}" + ("?" if asked else "")
            prev["words"] = [*prev.get("words", []), *seg.get("words", [])]
            if asked and prev["words"]:
                prev["words"][-1] = {**prev["words"][-1], "word": prev["words"][-1]["word"] + "?"}
            prev["end"] = seg["end"]
        else:
            out.append(dict(seg))
    for seg in out:
        fixed = _CLOCK_RE.sub(r"\1:\2", str(seg["text"]))
        if fixed == seg["text"]:
            continue
        seg["text"] = fixed
        words: list[dict[str, Any]] = []
        src = list(seg.get("words", []))
        for i, w in enumerate(src):
            after = src[i + 1]["word"] if i + 1 < len(src) else ""
            stuck = bool(_MINUTE_AMPM_WORD_RE.fullmatch(w["word"]))
            separate = bool(_MINUTE_ONLY_RE.fullmatch(w["word"]) and _AMPM_WORD_RE.match(after))
            if words and (stuck or separate) and _HOUR_WORD_RE.fullmatch(words[-1]["word"]):
                hour = words[-1]
                words[-1] = {
                    **hour,
                    "word": f"{hour['word'].rstrip('?.,!')}:{w['word']}",
                    "end": w["end"],
                }
                continue
            words.append(w)
        seg["words"] = words
    return out


def transcribe_video_to_whisper_json(
    path: Path, analyzer: Any = None, quality: str = "standard"
) -> tuple[dict[str, Any], float | None]:
    """Decode audio (16 kHz mono), preprocess, and run offline Whisper for dictation JSON."""
    from toeic_grader.exams.video_tools import SAMPLE_RATE, extract_audio

    if quality not in DICTATION_QUALITIES:
        raise SubtitleError(
            f"Mức chất lượng Whisper không hợp lệ: {quality} (chọn fast, standard, accurate).",
            status=400,
        )
    if analyzer is None:
        raise SubtitleError("Chưa sẵn sàng bộ máy nhận dạng giọng nói offline.", status=503)
    try:
        audio = extract_audio(path, 0.0, float(MAX_DICTATION_AUDIO_S + 1))
    except ExamError as exc:
        raise SubtitleError(str(exc), status=400) from exc
    except Exception as exc:
        raise SubtitleError("Không giải mã được âm thanh từ tệp tải lên.", status=400) from exc

    duration_s = round(len(audio) / SAMPLE_RATE, 3) if len(audio) else 0.0
    if len(audio) < SAMPLE_RATE // 4:
        raise SubtitleError("Tệp không có đủ âm thanh để tạo phụ đề.", status=400)
    if len(audio) > MAX_DICTATION_AUDIO_S * SAMPLE_RATE:
        raise SubtitleError(
            "Tệp âm thanh dài quá 60 phút, hãy cắt nhỏ trước khi tạo phụ đề.", status=400
        )

    audio = preprocess_dictation_audio(audio, sr=SAMPLE_RATE)
    # The queue's Analyzer holds the AsrEngine in `.engine`; the dictation presets live there.
    dictation_fn = getattr(analyzer, "transcribe_dictation", None) or getattr(
        getattr(analyzer, "engine", None), "transcribe_dictation", None
    )
    try:
        res = (
            dictation_fn(audio, quality=quality)
            if callable(dictation_fn)
            else analyzer.transcribe(audio)
        )
    except ModelUnavailable as exc:
        raise SubtitleError(str(exc), status=503) from exc

    raw_words: list[dict[str, Any]] = []
    for w in getattr(res, "words", None) or []:
        word_text = str(w.get("word") if "word" in w else w.get("w", "")).strip()
        if not word_text:
            continue
        entry: dict[str, Any] = {
            "start": round(float(w["start"]), 3),
            "end": round(float(w["end"]), 3),
            "word": word_text,
        }
        prob = w.get("probability") if "probability" in w else w.get("p")
        if prob is not None:
            entry["probability"] = round(float(prob), 3)
        raw_words.append(entry)

    raw_segs = list(getattr(res, "segments", None) or [])
    grouped_segments: list[dict[str, Any]] = []
    if raw_segs:
        word_idx = 0
        for s_idx, seg in enumerate(raw_segs):
            seg_start = round(float(seg.get("start", 0.0)), 3)
            seg_end = round(float(seg.get("end", seg_start)), 3)
            if "words" in seg and seg["words"] is not None:
                seg_words = [
                    nw
                    for raw_w in seg["words"]
                    if (nw := _normalize_word(raw_w, seg_start, seg_end)) is not None
                ]
            else:
                seg_words = []
                while word_idx < len(raw_words):
                    w = raw_words[word_idx]
                    mid = (w["start"] + w["end"]) / 2.0
                    if s_idx == len(raw_segs) - 1 or mid <= seg_end + 0.05:
                        seg_words.append(w)
                        word_idx += 1
                    else:
                        break
            text = str(seg.get("text") or "").strip() or " ".join(w["word"] for w in seg_words)
            item: dict[str, Any] = {
                "start": seg_start,
                "end": seg_end,
                "text": text,
                "words": seg_words,
            }
            for key in ("avg_logprob", "no_speech_prob", "compression_ratio"):
                if key in seg:
                    item[key] = seg[key]
            grouped_segments.append(item)
    elif raw_words:
        grouped_segments.append(
            {
                "start": raw_words[0]["start"],
                "end": raw_words[-1]["end"],
                "text": str(getattr(res, "text", "") or "").strip()
                or " ".join(w["word"] for w in raw_words),
                "words": raw_words,
            }
        )
    grouped_segments = join_clock_times(grouped_segments)
    return {"segments": split_whisper_sentences(grouped_segments)}, duration_s
