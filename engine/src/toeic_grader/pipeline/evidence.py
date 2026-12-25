"""Run all stages for one answer and assemble evidence/q<n>.json (PLAN_PHASE_2 §2-3)."""

from __future__ import annotations

import hashlib
import logging
import time
from collections.abc import Callable
from importlib import metadata
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader import __version__
from toeic_grader.config import AppConfig
from toeic_grader.exams.common import ValidationReport, schema_errors
from toeic_grader.pipeline import PIPELINE_VERSION
from toeic_grader.pipeline.asr import AsrResult, asr_evidence, non_english_suspected
from toeic_grader.pipeline.audio_io import SAMPLE_RATE, detect_beep_tail, highpass, load_wav
from toeic_grader.pipeline.content import content_evidence, prompt_item
from toeic_grader.pipeline.fluency import fluency_evidence
from toeic_grader.pipeline.intonation import intonation_evidence, pitch_track, read_aloud_prosody
from toeic_grader.pipeline.pronunciation import (
    list_item_end_times,
    low_confidence_words,
    read_aloud_alignment,
)
from toeic_grader.pipeline.signal import signal_quality
from toeic_grader.pipeline.vad import overrun_from_tail, run_vad, timing_evidence
from toeic_grader.pipeline.words import content_tokens, reference_words, to_tokens

SCHEMA_VERSION = "1.0"
log = logging.getLogger(__name__)

NO_PHONE_LEVEL = (
    "Pronunciation evidence is indirect (ASR confidence and word matching); "
    "no phoneme-level scoring."
)
PHONE_LEVEL_BASE = (
    "Pronunciation evidence: ASR confidence, word matching, and phone-level flags "
    "(pronunciation.phone_level)."
)
EVIDENCE_SCHEMA = "evidence.schema.json"

Transcriber = Callable[[np.ndarray], AsrResult]

METRIC_DEFINITIONS: dict[str, dict[str, str]] = {
    # audio / signal
    "duration_s": {"unit": "s", "method": "samples / 16000"},
    "beep_tail_s": {
        "unit": "s",
        "method": "leaked 1 kHz beep at window start (Goertzel, 10 ms frames); "
        "excluded from analysis",
    },
    "rms_dbfs": {"unit": "dBFS", "method": "RMS of the whole file"},
    "speech_level_dbfs": {
        "unit": "dBFS",
        "method": "mean power of VAD speech frames (80 Hz high-passed)",
    },
    "noise_floor_dbfs": {
        "unit": "dBFS",
        "method": "median power of VAD non-speech frames; without any, the 10th percentile of all",
    },
    "snr_est_db": {"unit": "dB", "method": "speech_level_dbfs - noise_floor_dbfs"},
    "clipping_ratio": {"unit": "ratio", "method": "samples with |x| >= 0.999 FS / all samples"},
    "speech_ratio": {"unit": "ratio", "method": "VAD speech time / duration"},
    "capture_glitches": {
        "unit": "count",
        "method": "excess sample jumps on one phase of the 10 ms capture grid "
        "(browser dropped/repeated audio frames)",
    },
    # timing
    "response_latency_s": {
        "unit": "s",
        "method": "window open (after beep tail) to first VAD speech",
    },
    "speech_start_s": {"unit": "s", "method": "first VAD speech frame"},
    "speech_end_s": {"unit": "s", "method": "last VAD speech frame"},
    "used_ratio": {"unit": "ratio", "method": "speech_end_s / response window length"},
    "speech_s": {"unit": "s", "method": "total VAD speech time"},
    "overrun_s": {
        "unit": "s",
        "method": "end of VAD speech in the post-window grace recording (never transcribed)",
    },
    "dur": {"unit": "s", "method": "end - start"},
    "start": {"unit": "s", "method": "seconds from window open"},
    "end": {"unit": "s", "method": "seconds from window open"},
    # asr
    "language_probability": {
        "unit": "probability",
        "method": "faster-whisper detect_language on the answer (top language)",
    },
    "en": {"unit": "probability", "method": "detect_language probability of English"},
    "vi": {"unit": "probability", "method": "detect_language probability of Vietnamese"},
    "p": {"unit": "probability", "method": "faster-whisper word probability"},
    "unheard": {
        "unit": "bool",
        "method": "one of 3 or more consecutive words that together take no time in the audio",
    },
    "mean_word_probability": {"unit": "probability", "method": "mean of word p"},
    "low_confidence_share": {
        "unit": "ratio",
        "method": "words with p < asr.low_conf_p / all words",
    },
    "avg_logprob": {"unit": "log-probability", "method": "faster-whisper segment avg_logprob"},
    "no_speech_prob": {"unit": "probability", "method": "faster-whisper segment no_speech_prob"},
    "compression_ratio": {
        "unit": "ratio",
        "method": "faster-whisper segment gzip compression ratio (high = repetition)",
    },
    # fluency
    "word_count": {"unit": "words", "method": "ASR words excluding fillers"},
    "syllable_count": {
        "unit": "syllables",
        "method": "CMU Pronouncing Dictionary, vowel-group heuristic for unknown words",
    },
    "syllable_dictionary_coverage": {
        "unit": "ratio",
        "method": "words found in CMU dictionary / words",
    },
    "speaking_span_s": {"unit": "s", "method": "last word end - first word start"},
    "speech_rate_wpm": {
        "unit": "words/min",
        "method": "word_count / speaking_span_s * 60",
        "reference": "Research reference, not an ETS cut-off: L2 learners about 118 wpm at CEFR "
        "B2 and about 142 wpm at C1 (Huang & Graf, secondary summary; methods differ across "
        "studies). Prepared speech runs about 9% faster than unprepared. Pace alone never "
        "decides a score.",
    },
    "articulation_rate_sps": {
        "unit": "syllables/s",
        "method": "syllable_count / (speaking_span_s - pauses >= run_pause_s)",
    },
    "mean_length_of_run_words": {
        "unit": "words",
        "method": "mean words between pauses >= run_pause_s",
    },
    "longest_run_words": {
        "unit": "words",
        "method": "most words spoken between two pauses >= run_pause_s",
    },
    "phonation_time_ratio": {
        "unit": "ratio",
        "method": "(speaking_span_s - pause time) / speaking_span_s",
    },
    "pause_count": {
        "unit": "count",
        "method": "VAD silences >= run_pause_s inside the speaking span; silences split by a "
        "breath at the same word boundary count once",
    },
    "pauses_per_100_words": {
        "unit": "pauses/100 words",
        "method": "pause_count / word_count * 100",
        "reference": "Research reference, not an ETS cut-off: silent pauses about 14 per 100 "
        "words at CEFR B2 and about 11 at C1 (Huang & Graf, secondary summary; their pause "
        "threshold may differ from run_pause_s). Pauses at clause ends are natural; "
        "mid-clause pauses matter more.",
    },
    "pauses_per_minute": {"unit": "pauses/min", "method": "pause_count / speaking_span_s * 60"},
    "clause_end_pause_count": {
        "unit": "count",
        "method": "pauses after a clause-ending punctuation mark or before a clause starter "
        "(and, but, because...); ASR guesses punctuation",
    },
    "long_pause_count": {"unit": "count", "method": "pauses >= long_pause_s"},
    "pause_ratio": {"unit": "ratio", "method": "total pause time / speaking_span_s"},
    "longest_pause_s": {"unit": "s", "method": "longest pause"},
    "filled_pause_count_lower_bound": {
        "unit": "count",
        "method": "fillers kept by ASR (um, uh, er...); Whisper drops many",
    },
    "stray_words_excluded": {
        "unit": "words",
        "method": "at most 2 ASR words at each end lying inside a VAD silence >= 1 s or more than "
        "1 s outside the VAD speech (likely "
        "hallucinated, e.g. 'You'); left out of every fluency measure, kept in the transcript",
    },
    "filled_pauses_per_minute": {
        "unit": "fillers/min",
        "method": "filled_pause_count_lower_bound / speaking_span_s * 60 (a lower bound)",
    },
    # intonation
    "f0_median_hz": {"unit": "Hz", "method": "median pyin F0 over voiced frames"},
    "voiced_frame_ratio": {"unit": "ratio", "method": "voiced pyin frames / analysed frames"},
    "pitch_range_st_p10_p90": {
        "unit": "semitones",
        "method": "p90 - p10 of F0 in semitones re. the speaker median",
    },
    "range_st_p10_p90": {"unit": "semitones", "method": "p90 - p10 of F0 within the sentence"},
    "final_slope_st_per_s": {
        "unit": "semitones/s",
        "method": "linear-regression slope over the last final_window_ms of voiced frames",
    },
    "break_precision": {
        "unit": "ratio",
        "method": "observed breaks that match expected breaks / observed breaks",
    },
    "break_recall": {
        "unit": "ratio",
        "method": "expected breaks (annotations + punctuation) observed / expected breaks",
    },
    # pronunciation / content
    "match_rate": {
        "unit": "ratio",
        "method": "reference words read correctly (word alignment) / reference words",
    },
    "reference_token_count": {"unit": "tokens", "method": "normalised reference tokens"},
    "facts_found": {
        "unit": "count",
        "method": "expected facts with a matching spoken form in the transcript",
    },
    "facts_total": {"unit": "count", "method": "expected facts for this question"},
    "index": {"unit": "position", "method": "1-based word position in the reference text"},
}

BASE_LIMITS = [
    "All thresholds are provisional and uncalibrated against examiner scores.",
    "Filled-pause count is a lower bound: Whisper drops many fillers.",
    "Punctuation is guessed by ASR, so mid_clause_pauses is an estimate.",
    "Pitch measures are coarse indicators; pyin can make octave errors; "
    "word stress is not measured.",
    NO_PHONE_LEVEL,
]


def _phone_level(
    phones: Any,
    cfg: AppConfig,
    audio: np.ndarray,
    words: list[dict[str, Any]],
    offset: float,
    timer: StageTimer,
) -> dict[str, Any]:
    """pronunciation.phone_level; never makes the analysis fail."""
    from toeic_grader.pronunciation import engine

    if not cfg.pronunciation.enabled:
        return engine.unavailable("tắt trong cấu hình ([pronunciation] enabled = false)")
    if phones is None:
        return engine.unavailable("không có model âm vị")
    if not phones.available():
        return engine.unavailable(phones.problem or "không có model âm vị")
    try:
        return timer.run(
            "phones", lambda: engine.phone_evidence(phones.logits, audio, words, offset)
        )
    except Exception as exc:  # phone evidence is optional: keep the rest of the analysis
        log.warning("phone-level evidence failed: %s", type(exc).__name__)
        return {"status": "error", "reason": type(exc).__name__, "flags": []}


def _version(dist: str) -> str | None:
    try:
        return metadata.version(dist)
    except metadata.PackageNotFoundError:
        return None


def tool_versions(cfg: AppConfig) -> dict[str, Any]:
    return {
        "toeic_grader": __version__,
        "pipeline": PIPELINE_VERSION,
        "faster_whisper": _version("faster-whisper"),
        "ctranslate2": _version("ctranslate2"),
        "asr_model": cfg.asr.model,
        "compute_type": cfg.asr.compute_type,
        "device": cfg.asr.device,
        "librosa": _version("librosa"),
        "webrtcvad": _version("webrtcvad-wheels"),
        "numpy": _version("numpy"),
    }


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class StageTimer:
    def __init__(self) -> None:
        self.times: dict[str, float] = {}

    def run(self, name: str, fn: Callable[[], Any]) -> Any:
        t0 = time.perf_counter()
        try:
            return fn()
        finally:
            self.times[name] = round(self.times.get(name, 0.0) + time.perf_counter() - t0, 3)


def analyze_answer(
    *,
    session_id: str,
    item: dict[str, Any],
    mode: str,
    wav_path: Path,
    tail_path: Path | None,
    cfg: AppConfig,
    transcribe: Transcriber,
    timer: StageTimer | None = None,
    upload_flags: list[str] | None = None,
    phones: Any = None,
) -> dict[str, Any]:
    """`phones`: a pronunciation.engine.PhoneEngine (None when phone-level evidence is off)."""
    timer = timer or StageTimer()
    item = prompt_item(item, mode)
    q = int(item["q"])
    resp_s = float(item["resp_s"])
    # Browser-side problems seen while recording (PLAN_PHASE_2 §13.2).
    flags: list[str] = [f for f in (upload_flags or []) if f in ("timer_lag", "tab_hidden")]
    limits = list(BASE_LIMITS)
    if "timer_lag" in flags:
        limits.append(
            "The browser delivered audio slower than real time while recording; "
            "parts of the answer may be missing or time-stretched."
        )
    if "tab_hidden" in flags:
        limits.append("The exam tab was hidden during this answer; timing measures may be off.")

    raw = timer.run("load", lambda: load_wav(wav_path))
    x = timer.run("highpass", lambda: highpass(raw, cfg.signal.highpass_hz))
    offset = timer.run("beep", lambda: detect_beep_tail(raw, cfg.signal.beep_search_s))
    if offset > 0:
        flags.append("beep_tail_trimmed")
    vad = timer.run("vad", lambda: run_vad(x, cfg.vad, offset))
    signal, sig_flags = timer.run("signal", lambda: signal_quality(x, vad, cfg.signal, offset, raw))
    flags += sig_flags
    if "capture_glitch" in flags:
        limits.append(
            "The recording has periodic 10 ms splices (browser dropped audio frames); "
            "pronunciation and pitch evidence may be degraded."
        )
    timing = timing_evidence(vad, resp_s, offset)
    overrun = 0.0
    if tail_path is not None and tail_path.is_file():
        tail = load_wav(tail_path)
        overrun = timer.run(
            "overrun",
            lambda: overrun_from_tail(
                highpass(tail, cfg.signal.highpass_hz), cfg.vad, cfg.recording.overrun_min_s
            ),
        )
    if overrun > 0 and "noisy" in flags and vad.speech_s >= 0.98 * (len(x) / SAMPLE_RATE - offset):
        # VAD hears the room noise as speech from start to end, so also after time-up.
        overrun = 0.0
        limits.append("Overrun not measured: steady noise cannot be told apart from speech.")
    timing["overrun_s"] = overrun
    if overrun > 0:
        flags.append("overrun")

    ev: dict[str, Any] = {
        "schema_version": SCHEMA_VERSION,
        "session_id": session_id,
        "q": q,
        "task": item["task"],
        "mode": mode,
        "audio": {
            "file": f"audio/{wav_path.name}",
            "sha256": _sha256(wav_path),
            "duration_s": round(len(raw) / SAMPLE_RATE, 3),
            "beep_tail_s": offset,
        },
        "tools": tool_versions(cfg),
        "config": {
            "fluency": cfg.fluency.model_dump(),
            "vad": cfg.vad.model_dump(),
            "signal": cfg.signal.model_dump(),
            "intonation": cfg.intonation.model_dump(),
            "asr": {k: v for k, v in cfg.asr.model_dump(mode="json").items() if k != "models_dir"},
        },
        "signal": signal,
        "flags": flags,
        "timing": timing,
        "asr": None,
        "fluency": {},
        "intonation": {},
        "pronunciation": {},
        "content": {},
        "metric_definitions": METRIC_DEFINITIONS,
        "measurement_limits": limits,
        "status": "ok",
        "errors": [],
        "stage_seconds": timer.times,
    }

    if "no_speech" in flags:
        limits.append("No speech detected: ASR was skipped to avoid hallucinated text.")
        ev["status"] = "no_speech"
        return ev

    start = round(offset * SAMPLE_RATE)
    res = timer.run("asr", lambda: transcribe(raw[start:].astype(np.float32)))
    asr = asr_evidence(res, offset, cfg.asr.low_conf_p)
    asr["low_confidence_words"] = low_confidence_words(
        [w for w in asr["words"] if not w.get("unheard")], cfg.asr.low_conf_p
    )
    ev["asr"] = asr
    lost = sum(1 for w in asr["words"] if w.get("unheard"))
    if lost:
        flags.append("unheard_words")
        limits.append(
            f"{lost} transcribed words take no time in the audio (marked `unheard`): the "
            "recogniser probably invented them. Do not credit them to the learner; they are left "
            "out of the fluency and pronunciation figures."
        )
    if not asr["words"]:
        limits.append("ASR found no words although sound was detected (noise or unclear speech).")
    if "noisy" in flags:
        limits.append(
            "Very noisy recording: the transcript, word confidence and pitch figures are "
            "unreliable; do not judge intonation from them."
        )
    if non_english_suspected(asr):
        flags.append("non_english_suspected")
    if cfg.asr.model.endswith(".en"):
        limits.append(
            "English-only ASR model: language identification is based on word confidence only."
        )

    words = [w for w in asr["words"] if not w.get("unheard")]
    tokens = to_tokens(words)
    ev["fluency"] = timer.run(
        "fluency",
        lambda: fluency_evidence(
            tokens,
            words,
            timing["silences"],
            cfg.fluency,
            (timing.get("speech_start_s"), timing.get("speech_end_s")),
        ),
    )
    track = timer.run("pitch", lambda: pitch_track(x, vad.segments, cfg.intonation))
    inton, st = intonation_evidence(track, tokens, words, cfg.intonation, cfg.fluency.long_pause_s)
    ev["intonation"] = inton
    if not tokens or "noisy" in flags:
        inton["possible_monotone"] = False  # the pitch track follows the noise, not a voice
    if inton["possible_monotone"]:
        flags.append("possible_monotone")

    pron: dict[str, Any] = {
        "mean_word_probability": asr["mean_word_probability"],
        "low_confidence_words": asr["low_confidence_words"],
    }
    if item["task"] == "read_aloud" and item.get("reference_text"):
        ref = reference_words(str(item["reference_text"]))
        aligned = read_aloud_alignment(
            ref, content_tokens(tokens), timing["silences"], cfg.intonation.read_aloud_break_s
        )
        observed = aligned.pop("_observed_breaks")
        punct = aligned.pop("_punct_breaks")
        pron.update(aligned)
        ann = item.get("annotations") or {}
        list_ends = list_item_end_times(list(ann.get("list_items") or []), aligned["words"])
        ev["intonation"]["read_aloud"] = read_aloud_prosody(
            list(ann.get("phrase_breaks") or []),
            punct,
            observed,
            list_ends,
            track.times,
            st,
            cfg.intonation,
        )
    pron["phone_level"] = _phone_level(phones, cfg, raw[start:], asr["words"], offset, timer)
    if pron["phone_level"]["status"] == "ok":
        from toeic_grader.pronunciation.engine import LIMIT, MODEL_LABEL

        limits[:] = [PHONE_LEVEL_BASE if lim == NO_PHONE_LEVEL else lim for lim in limits]
        limits.append(LIMIT)
        ev["tools"]["phone_model"] = MODEL_LABEL
    ev["pronunciation"] = pron
    ev["content"] = content_evidence(item, asr["text"], mode)
    if ev["content"].get("content_evidence") == "weak":
        limits.append("Video mode without question text: content evidence is weak (SPEC 6.2).")
    ev["stage_seconds"] = timer.times
    return ev


def validate_evidence(ev: dict[str, Any]) -> list[str]:
    report = ValidationReport()
    schema_errors(ev, EVIDENCE_SCHEMA, report)
    return report.errors
