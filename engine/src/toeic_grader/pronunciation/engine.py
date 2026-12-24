"""Phone model in the app (PLAN_PHASE_5PA PA3): where it lives, loading it, and the evidence.

The model file is the INT8 ONNX export of facebook/wav2vec2-xlsr-53-espeak-cv-ft that the flagging
threshold was calibrated on (SPEC 13: calibrate on the exact INT8 file that ships). It is used only
when its SHA-256 matches the calibration table; any other file is refused rather than scored with
thresholds that do not belong to it.

Folder: `<models>/phone-xlsr53-int8/model.int8.onnx`. The installer may ship it in
`<install>/models/` like the Whisper model; a copy in the data folder wins.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.config import AppConfig
from toeic_grader.paths import bundle_root
from toeic_grader.pronunciation import gop, lexicon, phoneset
from toeic_grader.pronunciation.acoustic import SAMPLE_RATE, PhoneModel

log = logging.getLogger(__name__)

MODEL_DIR_NAME = "phone-xlsr53-int8"
MODEL_FILE = "model.int8.onnx"
MODEL_LABEL = "wav2vec2-xlsr-53-espeak-cv-ft (ONNX INT8)"


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def user_model_dir(cfg: AppConfig) -> Path:
    base = cfg.asr.models_dir or cfg.paths.data_dir / "models"
    return base / MODEL_DIR_NAME


def model_dir(cfg: AppConfig) -> Path:
    """The folder to load from: [pronunciation] model_dir, the data folder, then the install."""
    if cfg.pronunciation.model_dir is not None:
        return cfg.pronunciation.model_dir
    user = user_model_dir(cfg)
    root = bundle_root()
    if not (user / MODEL_FILE).is_file() and root is not None:
        bundled = root / "models" / MODEL_DIR_NAME
        if (bundled / MODEL_FILE).is_file():
            return bundled
    return user


class PhoneEngine:
    """One shared phone model; thread-safe; frees RAM after `unload_after_idle_s` without use."""

    def __init__(self, folder: Path, unload_after_idle_s: float = 300.0) -> None:
        self.folder = folder
        self.unload_after_idle_s = unload_after_idle_s
        self._model: PhoneModel | None = None
        self._lock = threading.Lock()
        self._last_used = 0.0
        self._timer: threading.Timer | None = None
        self._verified: bool | None = None
        self.problem: str | None = None

    @property
    def path(self) -> Path:
        return self.folder / MODEL_FILE

    def available(self) -> bool:
        """True when the calibrated model file is here; sets `problem` (Vietnamese) otherwise."""
        if self._verified is not None:
            return self._verified
        if not self.path.is_file():
            log.info("no phone model at %s", self.path)
            self.problem = "máy này chưa cài mô hình phân tích từng âm"
            self._verified = False
            return False
        cal = gop.load_calibration()
        if self.path.stat().st_size != cal.get("model_bytes") or sha256_file(self.path) != cal.get(
            "model_sha256"
        ):
            self.problem = "file model âm vị khác bản đã hiệu chỉnh, nên không dùng"
            self._verified = False
            return False
        self._verified = True
        return True

    def logits(self, audio: np.ndarray) -> np.ndarray:
        with self._lock:
            if self._model is None:
                self._model = PhoneModel(self.path)
            model = self._model
            out = model.logits(audio)
            self._last_used = time.monotonic()
        self._schedule_unload()
        return out

    def unload(self) -> None:
        with self._lock:
            self._model = None
            if self._timer:
                self._timer.cancel()
                self._timer = None

    def _schedule_unload(self) -> None:
        if self.unload_after_idle_s <= 0:
            self.unload()
            return
        if self._timer:
            self._timer.cancel()

        def check() -> None:
            if time.monotonic() - self._last_used >= self.unload_after_idle_s:
                self.unload()

        self._timer = threading.Timer(self.unload_after_idle_s + 1, check)
        self._timer.daemon = True
        self._timer.start()


LIMIT = (
    "Phone-level flags come from an acoustic phone model calibrated on Chinese adult learners "
    "reading aloud (speechocean762): about 4 in 10 flagged phones are pronounced acceptably "
    "(false alarms), and most real errors are not flagged. Treat each flag as 'possibly "
    "mispronounced'; no flag does not mean correct pronunciation."
)


def unavailable(reason: str) -> dict[str, Any]:
    return {"status": "unavailable", "reason": reason, "flags": []}


def phone_evidence(
    logits_fn: Any, audio: np.ndarray, asr_words: list[dict[str, Any]], offset_s: float
) -> dict[str, Any]:
    """`pronunciation.phone_level` of one answer.

    `audio` starts at `offset_s` in the recording (after a trimmed beep); ASR word times are already
    in recording time, so phone times get the same offset.
    """
    words = lexicon.words_with_phones([str(w["w"]) for w in asr_words])
    if not any(w.measured for w in words):
        return {"status": "no_words", "flags": [], "coverage": lexicon.coverage(words)}
    if len(audio) < SAMPLE_RATE // 2:
        return {"status": "too_short", "flags": [], "coverage": lexicon.coverage(words)}
    logits = logits_fn(audio)
    cal = gop.load_calibration()
    scored = gop.score(logits, words, variants=bool(cal.get("variants", True)))
    if scored is None:
        return {"status": "not_aligned", "flags": [], "coverage": lexicon.coverage(words)}
    flags = []
    for w, p in gop.flag(scored, cal):
        flags.append(
            {
                "word": w.word,
                "word_index": w.source,
                "phone": phoneset.base(p.phone),
                "ipa": phoneset.ipa(p.phone),
                "start": round(p.start_s + offset_s, 2),
                "end": round(p.end_s + offset_s, 2),
                "heard": p.heard,
                "p_error": p.p_error,
            }
        )
    flags.sort(key=lambda f: f["start"])
    check = cal.get("check", {}).get("gop+variants" if cal.get("variants") else "gop", {})
    return {
        "status": "ok",
        "model": MODEL_LABEL,
        "coverage": round(lexicon.coverage(words), 3),
        "phones_scored": sum(len(w.phones) for w in scored),
        "not_measured": [
            {"word": w.word, "reason": w.reason}
            for w in words
            if not w.measured and w.reason != lexicon.FILLER
        ][:20],
        "flags": flags,
        "calibration": {
            "data": "speechocean762 (adult learners reading aloud)",
            "flag_precision": check.get("test", {}).get("precision"),
            "flag_rate": check.get("test", {}).get("flag_share"),
        },
    }
