"""faster-whisper wrapper: lazy load, CPU int8 only, unload after idle (PLAN_PHASE_2 §2.3).

API checked against faster-whisper 1.2.1:
  WhisperModel(model_size_or_path, device, compute_type, cpu_threads, download_root,
               local_files_only)
  model.transcribe(audio, language, beam_size, condition_on_previous_text, initial_prompt,
                   word_timestamps, vad_filter) -> (segments, info)
  model.detect_language(audio) -> (language, probability, all_probs)
"""

from __future__ import annotations

import os
import threading
import time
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
}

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

    @property
    def multilingual(self) -> bool:
        return not self.cfg.model.endswith(".en")

    def _load(self, local_only: bool = False) -> Any:
        # Windows without Developer Mode cannot create symlinks; the HF cache still works.
        os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
        from faster_whisper import WhisperModel

        self.models_dir.mkdir(parents=True, exist_ok=True)
        return WhisperModel(
            self.cfg.model,
            device=self.cfg.device,
            compute_type=self.cfg.compute_type,
            cpu_threads=resolve_threads(self.cfg),
            download_root=str(self.models_dir),
            local_files_only=local_only,
        )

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

    def unload(self) -> None:
        with self._lock:
            self._model = None
            if self._timer:
                self._timer.cancel()
                self._timer = None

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
            language = prob = None
            lang_probs: dict[str, float] | None = None
            if self.multilingual:
                language, prob, all_probs = model.detect_language(audio)
                table = dict(all_probs)
                lang_probs = {k: round(float(table.get(k, 0.0)), 3) for k in ("en", "vi")}
            segments, _info = model.transcribe(
                audio,
                language="en",
                beam_size=self.cfg.beam_size,
                condition_on_previous_text=False,
                initial_prompt=self.cfg.initial_prompt,
                word_timestamps=True,
                vad_filter=False,
            )
            segs = list(segments)  # the generator does the actual decoding
            self._last_used = time.monotonic()
        self._schedule_unload()
        words = [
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

    def transcribe_dictation(
        self,
        audio: np.ndarray,
        *,
        quality: str = "standard",
        initial_prompt: str | None = None,
    ) -> AsrResult:
        """Transcribe English audio for dictation using VAD, clean prompt, and quality preset."""
        if quality not in DICTATION_PRESETS:
            allowed = ", ".join(DICTATION_PRESETS)
            raise ValueError(f"Mức chất lượng Whisper không hợp lệ: {quality!r} (chọn {allowed})")
        preset = DICTATION_PRESETS[quality]
        kwargs: dict[str, Any] = {
            **preset,
            "vad_parameters": dict(preset["vad_parameters"]),
            "language": "en",
            "word_timestamps": True,
            "vad_filter": True,
            "condition_on_previous_text": True,
            "initial_prompt": initial_prompt or DICTATION_INITIAL_PROMPT,
        }
        with self._lock:
            if self._model is None:
                self._model = self._load()
            model = self._model
            segments, info = model.transcribe(audio, **kwargs)
            segs = list(segments)
            self._last_used = time.monotonic()
        self._schedule_unload()
        words = [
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
        language = getattr(info, "language", None) or "en"
        prob = getattr(info, "language_probability", None)
        return AsrResult(
            language=language,
            language_probability=round(float(prob), 3) if prob is not None else None,
            text=" ".join(s.text.strip() for s in segs).strip(),
            words=words,
            segments=[
                {
                    "start": round(s.start, 3),
                    "end": round(s.end, 3),
                    "text": s.text.strip(),
                    "avg_logprob": round(s.avg_logprob, 3),
                    "no_speech_prob": round(s.no_speech_prob, 3),
                    "compression_ratio": round(s.compression_ratio, 3),
                }
                for s in segs
            ],
        )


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

    Language ID is unreliable on Vietnamese-accented English: on the Phase 1 acceptance run
    Whisper small labelled clear English answers as "ms" (Malay) with p 0.4-0.74. So only
    Vietnamese beating English counts, or a majority of very low-confidence words.
    """
    probs = ev.get("language_probabilities") or {}
    vi, en = probs.get("vi"), probs.get("en")
    if vi is not None and en is not None and vi >= 0.5 and vi > en:
        return True
    if ev.get("language") == "vi" and (ev.get("language_probability") or 0) >= 0.5:
        return True
    words = [w["p"] for w in ev.get("words", [])]
    return bool(words) and sum(p < 0.3 for p in words) / len(words) > 0.6
