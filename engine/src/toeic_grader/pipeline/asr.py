"""faster-whisper wrapper: lazy load, CPU int8 only, unload after idle.

API checked against faster-whisper 1.2.1:
  WhisperModel(model_size_or_path, device, compute_type, cpu_threads, download_root,
               local_files_only)
  model.transcribe(audio, language, beam_size, condition_on_previous_text, initial_prompt,
                   word_timestamps, vad_filter) -> (segments, info)
  model.detect_language(audio) -> (language, probability, all_probs)
"""

from __future__ import annotations

import contextlib
import hashlib
import importlib.util
import logging
import os
import threading
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.config import AsrConfig

MODEL_REPOS = {
    "small": "Systran/faster-whisper-small",
    "small.en": "Systran/faster-whisper-small.en",
    "base": "Systran/faster-whisper-base",
    "base.en": "Systran/faster-whisper-base.en",
    "medium": "Systran/faster-whisper-medium",
    # faster-whisper's own "large-v3-turbo" alias points at another repository: pass this id.
    "large-v3-turbo": "dropbox-dash/faster-whisper-large-v3-turbo",
}

# Download size of each model, for the "first use" message (MB, measured on Hugging Face).
MODEL_MB = {
    "small": 484,
    "small.en": 484,
    "base": 145,
    "base.en": 145,
    "medium": 1528,
    "large-v3-turbo": 1618,
}
MODEL_LABELS = {
    "small": "Small: mặc định, cân bằng",
    "small.en": "Small: chỉ tiếng Anh",
    "base": "Base: nhẹ, cho máy yếu",
    "base.en": "Base: nhẹ, chỉ tiếng Anh",
    "medium": "Medium: nặng, chậm; chưa thấy tốt hơn Small",
    "large-v3-turbo": "Large v3 Turbo: chính xác nhất, cần máy khỏe",
}
log = logging.getLogger(__name__)
_silero_warned = False


def _silero_vad_available() -> bool:
    """True when faster-whisper's bundled Silero VAD ONNX file is present (stripped in builds)."""
    try:
        spec = importlib.util.find_spec("faster_whisper")
        if spec is None or not spec.origin:
            return False
        return any((Path(spec.origin).parent / "assets").glob("silero_vad*.onnx"))
    except Exception:
        return False


class Cancelled(RuntimeError):
    """The caller stopped waiting (the learner left the page)."""


class ModelUnavailable(RuntimeError):
    """The speech model is not on this machine and could not be downloaded."""

    def __init__(self, model: str) -> None:
        super().__init__(
            f"Chưa tải được mô hình nghe (khoảng {MODEL_MB.get(model, 484)} MB). Lần đầu dùng cần "
            "Internet: kiểm tra mạng rồi thử lại. Sau lần đó không cần mạng nữa."
        )


DICTATION_INITIAL_PROMPT = (
    "Welcome to the morning briefing. Please review the quarterly report, "
    "schedule a follow-up meeting, and confirm all travel arrangements. "
    "For customer inquiries, call extension 402 or send an email."
)

# Tuned for faster-whisper 1.2.1 on CPU int8 (clean TOEIC dictation transcripts).
DICTATION_PRESETS: dict[str, dict[str, Any]] = {
    "fast": {
        "beam_size": 2,
        "patience": 1.0,
        "temperature": 0.0,
        "compression_ratio_threshold": 2.4,
        "log_prob_threshold": -1.0,
        "no_speech_threshold": 0.6,
        "hallucination_silence_threshold": 1.5,
        "vad_parameters": {
            "threshold": 0.45,
            "min_speech_duration_ms": 200,
            "min_silence_duration_ms": 500,
            "speech_pad_ms": 250,
        },
    },
    "standard": {
        "beam_size": 5,
        "patience": 1.0,
        "temperature": (0.0, 0.2, 0.4),
        "compression_ratio_threshold": 2.4,
        "log_prob_threshold": -1.0,
        "no_speech_threshold": 0.6,
        "hallucination_silence_threshold": 2.0,
        "vad_parameters": {
            "threshold": 0.45,
            "min_speech_duration_ms": 200,
            "min_silence_duration_ms": 500,
            "speech_pad_ms": 250,
        },
    },
    "accurate": {
        "beam_size": 8,
        "patience": 1.2,
        "temperature": (0.0, 0.2, 0.4, 0.6, 0.8),
        "compression_ratio_threshold": 2.4,
        "log_prob_threshold": -1.0,
        "no_speech_threshold": 0.6,
        "hallucination_silence_threshold": 2.0,
        "vad_parameters": {
            "threshold": 0.45,
            "min_speech_duration_ms": 200,
            "min_silence_duration_ms": 500,
            "speech_pad_ms": 250,
        },
    },
}


def resolve_threads(cfg: AsrConfig) -> int:
    if cfg.cpu_threads > 0:
        return cfg.cpu_threads
    return max(1, (os.cpu_count() or 4) - 2)


def model_cached(models_dir: Path, model: str) -> bool:
    """Model đã nằm trên đĩa (hoặc là một thư mục người dùng trỏ tới)."""
    if Path(model).is_dir():
        return True
    return any(_cache_path(models_dir, model).glob("snapshots/*/model.bin"))


def _cache_path(models_dir: Path, model: str) -> Path:
    return models_dir / ("models--" + MODEL_REPOS.get(model, model).replace("/", "--"))


@contextlib.contextmanager
def _reuse_encoder(model: Any) -> Iterator[None]:
    """Trong khối này, `model.encode` gặp lại cùng một tensor thì trả kết quả đã tính."""
    encode = getattr(model, "encode", None)
    if not callable(encode) or not hasattr(model, "__dict__"):
        yield
        return
    own = vars(model)
    had_own, previous = "encode" in own, own.get("encode")
    cache: dict[tuple[Any, ...], Any] = {}

    def cached(features: Any) -> Any:
        if not isinstance(features, np.ndarray):
            return encode(features)
        data = np.ascontiguousarray(features).view(np.uint8)
        digest = hashlib.blake2b(data, digest_size=16).digest()
        key = (features.shape, str(features.dtype), digest)
        if key not in cache:
            cache[key] = encode(features)
        return cache[key]

    model.encode = cached
    try:
        yield
    finally:
        if had_own:
            model.encode = previous
        else:
            del model.encode
        cache.clear()


def _detect_language(model: Any, audio: np.ndarray) -> Any:
    """Nhận ngôn ngữ trên đúng các khung mel mà `transcribe` sẽ đưa vào encoder."""
    extractor = getattr(model, "feature_extractor", None)
    if callable(extractor):
        # transcribe() drops the last mel frame; without this the first window is encoded twice.
        features = extractor(audio)[..., :-1]
        if features.shape[-1] > 0:
            return model.detect_language(features=features)
    return model.detect_language(audio)


@dataclass
class AsrResult:
    language: str | None
    language_probability: float | None
    text: str
    words: list[dict[str, Any]]
    segments: list[dict[str, Any]]
    # English and Vietnamese probabilities from detect_language (multilingual models only).
    language_probabilities: dict[str, float] | None = None


class AsrEngine:
    """One shared model; thread-safe; frees RAM after `unload_after_idle_s`."""

    def __init__(self, cfg: AsrConfig, models_dir: Path, unload_after_idle_s: float) -> None:
        self.cfg = cfg
        self.models_dir = models_dir
        self.unload_after_idle_s = unload_after_idle_s
        self._model: Any = None
        self._lock = threading.Lock()
        self._last_used = 0.0
        self._timer: threading.Timer | None = None
        self._fetching = False
        # Guards starting a download and switching models (never held while either runs long).
        self._guard = threading.Lock()
        self._job: threading.Thread | None = None
        self.download_error: str | None = None

    def _cache_dir(self) -> Path:
        return _cache_path(self.models_dir, self.cfg.model)

    def model_ready(self) -> bool:
        """The model is on disk (or is a folder the user pointed to): no download needed."""
        return model_cached(self.models_dir, self.cfg.model)

    @property
    def downloading(self) -> bool:
        """Đang tải model (tải nền hoặc tải khi dùng lần đầu)."""
        return self._fetching or (self._job is not None and self._job.is_alive())

    def status(self) -> dict[str, Any]:
        """For the UI: is the model here, is it being downloaded, how far. Takes no lock."""
        ready = self._model is not None or self.model_ready()
        done = 0
        if not ready:
            for f in self._cache_dir().glob("blobs/*"):
                with contextlib.suppress(OSError):
                    done += f.stat().st_size
        total = MODEL_MB.get(self.cfg.model, 484)
        return {
            "model": self.cfg.model,
            "ready": ready,
            "downloading": self.downloading and not ready,
            "total_mb": total,
            "done_mb": min(total, round(done / 1e6)),
            "download_error": self.download_error,
        }

    @property
    def multilingual(self) -> bool:
        return not self.cfg.model.endswith(".en")

    def _load(self, local_only: bool = False) -> Any:
        # Windows without Developer Mode cannot create symlinks; the HF cache still works.
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        from faster_whisper import WhisperModel

        self.models_dir.mkdir(parents=True, exist_ok=True)
        missing = not self.model_ready()
        self._fetching = missing and not local_only
        try:
            return WhisperModel(
                MODEL_REPOS.get(self.cfg.model, self.cfg.model),
                device=self.cfg.device,
                compute_type=self.cfg.compute_type,
                cpu_threads=resolve_threads(self.cfg),
                download_root=str(self.models_dir),
                local_files_only=local_only,
            )
        except Exception as exc:
            if missing and not self.model_ready():
                raise ModelUnavailable(self.cfg.model) from exc
            raise
        finally:
            self._fetching = False

    def ensure_loaded(self) -> float:
        """Load the model if needed; returns seconds spent loading."""
        with self._lock:
            if self._model is not None:
                return 0.0
            t0 = time.perf_counter()
            self._model = self._load()
            return time.perf_counter() - t0

    def download(self) -> None:
        with self._lock:
            self._model = self._model or self._load()

    def start_download(self) -> bool:
        """Tải model đang chọn ở luồng nền; False nếu đang tải."""
        with self._guard:
            if self.downloading:
                return False
            self.download_error = None
            self._job = threading.Thread(
                target=self._download_job, name="asr-download", daemon=True
            )
            self._job.start()
        return True

    def _download_job(self) -> None:
        try:
            self.download()
        except Exception as exc:  # shown by GET /asr; the thread has no caller to raise to
            log.warning("speech model download failed: %s", type(exc).__name__)
            self.download_error = (
                str(exc)
                if isinstance(exc, ModelUnavailable)
                else f"Không nạp được mô hình nghe ({type(exc).__name__})."
            )
        else:
            self._last_used = time.monotonic()
            self._schedule_unload()

    def switch(self, cfg: AsrConfig, models_dir: Path, commit: Callable[[], None]) -> bool:
        """Đổi model khi máy nghe đang rảnh (`commit` lỗi thì giữ nguyên); False nếu đang bận."""
        with self._guard:
            if self.downloading or not self._lock.acquire(blocking=False):
                return False
            try:
                commit()
                self.cfg, self.models_dir = cfg, models_dir
                self.download_error = None
                self._drop()
            finally:
                self._lock.release()
        return True

    def _drop(self) -> None:
        self._model = None
        if self._timer:
            self._timer.cancel()
            self._timer = None

    def unload(self) -> None:
        with self._lock:
            self._drop()

    def _schedule_unload(self) -> None:
        if self.unload_after_idle_s <= 0:
            return
        if self._timer:
            self._timer.cancel()

        def check() -> None:
            if time.monotonic() - self._last_used >= self.unload_after_idle_s:
                self.unload()

        self._timer = threading.Timer(self.unload_after_idle_s + 1, check)
        self._timer.daemon = True
        self._timer.start()

    def transcribe(self, audio: np.ndarray) -> AsrResult:
        with self._lock:
            if self._model is None:
                self._model = self._load()
            model = self._model
            with _reuse_encoder(model):
                language = prob = None
                lang_probs: dict[str, float] | None = None
                if self.multilingual:
                    language, prob, all_probs = _detect_language(model, audio)
                    table = dict(all_probs)
                    lang_probs = {k: round(float(table.get(k, 0.0)), 3) for k in ("en", "vi")}

                def decode(prompt: str | None) -> tuple[list[Any], list[dict[str, Any]]]:
                    segments, _info = model.transcribe(
                        audio,
                        language="en",
                        beam_size=self.cfg.beam_size,
                        condition_on_previous_text=False,
                        initial_prompt=prompt,
                        word_timestamps=True,
                        vad_filter=False,
                    )
                    found = list(segments)  # the generator does the actual decoding
                    return found, mark_unheard(_word_dicts(found))

                segs, words = decode(self.cfg.initial_prompt)
                lost = sum(1 for w in words if w.get("unheard"))
                if lost and self.cfg.initial_prompt:
                    # The prompt (there to keep "um, uh") can make Whisper open an answer that
                    # starts mid-sentence with a whole invented sentence; without it the text
                    # is right.
                    segs2, words2 = decode(None)
                    if sum(1 for w in words2 if w.get("unheard")) < lost:
                        segs, words = segs2, words2
            self._last_used = time.monotonic()
        self._schedule_unload()
        return AsrResult(
            language=language,
            language_probability=round(float(prob), 3) if prob is not None else None,
            text=" ".join(s.text.strip() for s in segs).strip(),
            words=words,
            segments=[
                {
                    "start": round(s.start, 3),
                    "end": round(s.end, 3),
                    "avg_logprob": round(s.avg_logprob, 3),
                    "no_speech_prob": round(s.no_speech_prob, 3),
                    "compression_ratio": round(s.compression_ratio, 3),
                }
                for s in segs
            ],
            language_probabilities=lang_probs,
        )

    def quick_words(self, audio: np.ndarray) -> list[dict[str, Any]]:
        """Words with times, decoded fast; not for grading."""
        with self._lock:
            if self._model is None:
                self._model = self._load()
            segments, _info = self._model.transcribe(
                audio,
                language="en",
                beam_size=1,
                temperature=0.0,
                condition_on_previous_text=False,
                word_timestamps=True,
                vad_filter=_silero_vad_available(),
            )
            words = _word_dicts(list(segments))
            self._last_used = time.monotonic()
        self._schedule_unload()
        return words

    def transcribe_dictation(
        self,
        audio: np.ndarray,
        *,
        quality: str = "standard",
        initial_prompt: str | None = None,
        cancel: threading.Event | None = None,
    ) -> AsrResult:
        """Transcribe English audio for dictation using VAD, clean prompt, and quality preset.

        `cancel`: when set (the page left), decoding stops at the next segment with `Cancelled`.
        """
        if quality not in DICTATION_PRESETS:
            allowed = ", ".join(DICTATION_PRESETS)
            raise ValueError(f"Mức chất lượng Whisper không hợp lệ: {quality!r} (chọn {allowed})")
        preset = DICTATION_PRESETS[quality]
        global _silero_warned
        use_vad = _silero_vad_available()
        kwargs: dict[str, Any] = {
            **preset,
            "language": "en",
            "word_timestamps": True,
            "vad_filter": use_vad,
            "condition_on_previous_text": True,
            "initial_prompt": initial_prompt or DICTATION_INITIAL_PROMPT,
        }
        if use_vad:
            kwargs["vad_parameters"] = dict(preset["vad_parameters"])
        else:
            kwargs.pop("vad_parameters", None)
            if not _silero_warned:
                log.warning("Silero VAD ONNX missing; falling back to vad_filter=False")
                _silero_warned = True
        with self._lock:
            if self._model is None:
                self._model = self._load()
            model = self._model
            segments, info = model.transcribe(audio, **kwargs)
            segs = []
            for seg in segments:
                if cancel is not None and cancel.is_set():
                    raise Cancelled("transcription cancelled")
                segs.append(seg)
            self._last_used = time.monotonic()
        self._schedule_unload()
        words: list[dict[str, Any]] = []
        segments_out: list[dict[str, Any]] = []
        for s in segs:
            seg_words: list[dict[str, Any]] = []
            first = True
            for w in s.words or []:
                raw = w.word
                stripped = raw.strip()
                if not stripped:
                    continue
                # Whisper starts a new word with a space; suffixes (".m.", "-up") and single
                # punctuation tokens attach to the previous word.
                if not first and raw[0] in ".-'’:;,!?" and stripped != "-":
                    seg_words[-1]["w"] += stripped
                    seg_words[-1]["end"] = round(w.end, 3)
                    continue
                first = False
                seg_words.append(
                    {
                        "w": stripped,
                        "start": round(w.start, 3),
                        "end": round(w.end, 3),
                        "p": round(w.probability, 3),
                    }
                )
            words.extend(seg_words)
            segments_out.append(
                {
                    "start": round(s.start, 3),
                    "end": round(s.end, 3),
                    "text": s.text.strip(),
                    "words": seg_words,
                    "avg_logprob": round(s.avg_logprob, 3),
                    "no_speech_prob": round(s.no_speech_prob, 3),
                    "compression_ratio": round(s.compression_ratio, 3),
                }
            )
        language = getattr(info, "language", None) or "en"
        prob = getattr(info, "language_probability", None)
        return AsrResult(
            language=language,
            language_probability=round(float(prob), 3) if prob is not None else None,
            text=" ".join(s.text.strip() for s in segs).strip(),
            words=words,
            segments=segments_out,
        )


def _word_dicts(segs: list[Any]) -> list[dict[str, Any]]:
    return [
        {
            "w": w.word.strip(),
            "start": round(w.start, 3),
            "end": round(w.end, 3),
            "p": round(w.probability, 3),
        }
        for s in segs
        for w in (s.words or [])
        if w.word.strip()
    ]


def mark_unheard(words: list[dict[str, Any]], min_run: int = 3) -> list[dict[str, Any]]:
    """Mark runs of `min_run` or more consecutive words that take no time (`unheard: True`).

    Whisper always places a word somewhere; words that are in its text but not in the audio pile up
    on one instant. One or two such words are ordinary rounding, three in a row cannot be spoken.
    """
    out = [dict(w) for w in words]
    i = 0
    while i < len(out):
        j = i
        while j < len(out) and out[j]["end"] - out[j]["start"] <= 0.01:
            j += 1
        if j - i >= min_run:
            for w in out[i:j]:
                w["unheard"] = True
        i = max(j, i + 1)
    return out


def asr_evidence(res: AsrResult, offset_s: float, low_conf_p: float) -> dict[str, Any]:
    """Shift times so 0 = window open (audio was cut at the beep tail); add summary numbers."""
    words = [
        {**w, "start": round(w["start"] + offset_s, 3), "end": round(w["end"] + offset_s, 3)}
        for w in res.words
    ]
    segs = [
        {**s, "start": round(s["start"] + offset_s, 3), "end": round(s["end"] + offset_s, 3)}
        for s in res.segments
    ]
    probs = [w["p"] for w in words]
    return {
        "language": res.language,
        "language_probability": res.language_probability,
        "language_probabilities": res.language_probabilities,
        "text": res.text,
        "words": words,
        "segments": segs,
        "mean_word_probability": round(float(np.mean(probs)), 3) if probs else None,
        "low_confidence_share": round(sum(p < low_conf_p for p in probs) / len(probs), 3)
        if probs
        else None,
    }


def non_english_suspected(ev: dict[str, Any]) -> bool:
    """Vietnamese (or mostly unintelligible) speech.

    Language ID is unreliable on Vietnamese-accented English (Whisper small may mislabel it as
    Malay), so only Vietnamese beating English or mostly very low-confidence words count.
    """
    probs = ev.get("language_probabilities") or {}
    vi, en = probs.get("vi"), probs.get("en")
    if vi is not None and en is not None and vi >= 0.5 and vi > en:
        return True
    if ev.get("language") == "vi" and (ev.get("language_probability") or 0) >= 0.5:
        return True
    words = [w["p"] for w in ev.get("words", [])]
    return bool(words) and sum(p < 0.3 for p in words) / len(words) > 0.6
