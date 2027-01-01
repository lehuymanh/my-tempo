"""Kokoro-82M ONNX offline neural TTS engine, SHA-256 downloader, and disk WAV cache."""

from __future__ import annotations

import contextlib
import errno
import hashlib
import http.client
import io
import logging
import os
import platform
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
import wave
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.config import AppConfig
from toeic_grader.paths import bundle_root
from toeic_grader.pronunciation.engine import sha256_file
from toeic_grader.tts.phonemize import chunk_phonemes

log = logging.getLogger(__name__)

MODEL_DIR_NAME = "kokoro-82m-v1"
HF_REPO = "onnx-community/Kokoro-82M-v1.0-ONNX"
HF_COMMIT = "1939ad2a8e416c0acfeecc08a694d14ef25f2231"
SAMPLE_RATE = 24000
MAX_TTS_CHARS = 800
CACHE_MAX_FILES = 400
# Part of the WAV cache key: "v2" dropped audio cached before the NaN fix (some of it was silent);
# "v3" drops audio cached before acronyms (KPI) and ordinals (21st) were phonemized correctly;
# "v4" drops audio cached while accented loanwords (résumé, café, entrée) were split apart.
CACHE_TAG = "v4"
# Speed offsets tried when the fp16 model returns NaN for a chunk (see TtsEngine._speak_chunk).
NAN_SPEED_NUDGES = (0.02, -0.02, 0.04, -0.04, 0.06)
VOICE_PACK_BYTES = 510 * 256 * 4  # 522240 bytes: (510, 256) float32


@dataclass(frozen=True)
class ModelArtifact:
    variant: str
    label: str
    filename: str
    repo_path: str
    size: int
    sha256: str


@dataclass(frozen=True)
class VoiceArtifact:
    voice_id: str
    label: str
    accent: str
    gender: str
    repo_path: str
    size: int
    sha256: str


VARIANTS: dict[str, ModelArtifact] = {
    "q8f16": ModelArtifact(
        variant="q8f16",
        label="Gọn & rõ (Q8F16, ~86 MB, khuyên dùng)",
        filename="model_q8f16.onnx",
        repo_path="onnx/model_q8f16.onnx",
        size=86033585,
        sha256="04c658aec1b6008857c2ad10f8c589d4180d0ec427e7e6118ceb487e215c3cd0",
    ),
    "int8": ModelArtifact(
        variant="int8",
        label="Nhẹ & nhanh (INT8, ~91 MB)",
        filename="model_quantized.onnx",
        repo_path="onnx/model_quantized.onnx",
        size=92361116,
        sha256="fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478",
    ),
    "fp16": ModelArtifact(
        variant="fp16",
        label="Chất lượng cao (FP16, ~158 MB)",
        filename="model_fp16.onnx",
        repo_path="onnx/model_fp16.onnx",
        size=163234740,
        sha256="ba4527a874b42b21e35f468c10d326fdff3c7fc8cac1f85e9eb6c0dfc35c334a",
    ),
}

VOICES: dict[str, VoiceArtifact] = {
    "af_heart": VoiceArtifact(
        voice_id="af_heart",
        label="Heart (Nữ Mỹ, tự nhiên nhất)",
        accent="us",
        gender="female",
        repo_path="voices/af_heart.bin",
        size=VOICE_PACK_BYTES,
        sha256="d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b",
    ),
    "af_bella": VoiceArtifact(
        voice_id="af_bella",
        label="Bella (Nữ Mỹ, ấm)",
        accent="us",
        gender="female",
        repo_path="voices/af_bella.bin",
        size=VOICE_PACK_BYTES,
        sha256="f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b",
    ),
    "am_michael": VoiceArtifact(
        voice_id="am_michael",
        label="Michael (Nam Mỹ)",
        accent="us",
        gender="male",
        repo_path="voices/am_michael.bin",
        size=VOICE_PACK_BYTES,
        sha256="1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1",
    ),
    "bf_emma": VoiceArtifact(
        voice_id="bf_emma",
        label="Emma (Nữ Anh)",
        accent="uk",
        gender="female",
        repo_path="voices/bf_emma.bin",
        size=VOICE_PACK_BYTES,
        sha256="669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73",
    ),
    "bm_george": VoiceArtifact(
        voice_id="bm_george",
        label="George (Nam Anh)",
        accent="uk",
        gender="male",
        repo_path="voices/bm_george.bin",
        size=VOICE_PACK_BYTES,
        sha256="c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc",
    ),
}

DEFAULT_VOICE_BY_ACCENT: dict[str, str] = {
    "us": "af_heart",
    "ca": "af_heart",
    "uk": "bf_emma",
    "au": "bf_emma",
}


class TtsError(Exception):
    pass


class TtsUnavailable(TtsError):
    pass


class TtsBusy(TtsError):
    pass


def hf_url(repo_path: str) -> str:
    return f"https://huggingface.co/{HF_REPO}/resolve/{HF_COMMIT}/{repo_path}"


def user_tts_dir(cfg: AppConfig) -> Path:
    if cfg.tts.model_dir is not None:
        return cfg.tts.model_dir
    base = cfg.asr.models_dir or cfg.paths.data_dir / "models"
    return base / MODEL_DIR_NAME


def tts_model_dir(cfg: AppConfig) -> Path:
    if cfg.tts.model_dir is not None:
        return cfg.tts.model_dir
    user = user_tts_dir(cfg)
    if _installed_variant(user) is not None:
        return user
    root = bundle_root()
    if root is not None:
        bundled = root / "models" / MODEL_DIR_NAME
        if _installed_variant(bundled) is not None:
            return bundled
    return user


def _installed_variant(folder: Path) -> ModelArtifact | None:
    # If several are present, prefer q8f16, then fp16, then int8.
    for key in ("q8f16", "fp16", "int8"):
        art = VARIANTS[key]
        path = folder / art.filename
        if path.is_file() and path.stat().st_size == art.size:
            return art
    return None


def _verify_file(path: Path, expected_size: int, expected_sha256: str) -> bool:
    if not path.is_file():
        return False
    if path.stat().st_size != expected_size:
        return False
    return sha256_file(path) == expected_sha256


def _encode_wav(samples: np.ndarray, sample_rate: int = SAMPLE_RATE) -> bytes:
    pcm = np.asarray(samples, dtype=np.float32).reshape(-1)
    if pcm.size == 0:
        pcm = np.zeros(int(sample_rate * 0.1), dtype=np.float32)
    peak = float(np.max(np.abs(pcm)))
    if peak > 0.95:
        pcm = pcm * (0.95 / peak)
    int16 = np.clip(np.round(pcm * 32767.0), -32768, 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(int16.tobytes())
    return buf.getvalue()


# Kokoro is small: past ~4 threads ONNX gains little on a laptop CPU but takes cores away from
# recording and Whisper. Spinning threads also burn CPU between requests, so they are turned off.
ONNX_MAX_THREADS = 4
# Keep the model in memory this long after the last request (was 5 minutes): reloading costs the
# learner the whole cold start again in the middle of a study session.
DEFAULT_IDLE_UNLOAD_S = 1800.0
WARMUP_TEXT = "Hello."


def _onnx_threads() -> int:
    return max(1, min(ONNX_MAX_THREADS, os.cpu_count() or 1))


def _session_options(ort: Any) -> Any:
    opts = ort.SessionOptions()
    # Not ORT_ENABLE_ALL: its layout passes (NchwcTransformer) made the fp16 model return NaN, which
    # plays as silence, for most sentences with the male voices on a learner's machine (8 of 8 test
    # sentences, against 1 of 8 at EXTENDED; measured 2026-12-18 on x86-64 Windows).
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_EXTENDED
    opts.intra_op_num_threads = _onnx_threads()
    opts.inter_op_num_threads = 1
    opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return opts


def _open_session(ort: Any, path: Path, opts: Any) -> Any:
    return ort.InferenceSession(str(path), sess_options=opts, providers=["CPUExecutionProvider"])


def _default_session_factory(model_path: Path) -> Any:
    import onnxruntime as ort

    return _open_session(ort, model_path, _session_options(ort))


# Cache the ORT-optimized graph per (model SHA-256, ort version, OS, CPU) to halve cold loads.
# Falls back to the original model if loading the cached graph fails.
OPTIMIZED_DIR_NAME = "tts-optimized"


def optimized_model_name(art: ModelArtifact, ort_version: str) -> str:
    machine = (platform.machine() or "cpu").lower()
    # "ext": built at ORT_ENABLE_EXTENDED. Graphs saved at ORT_ENABLE_ALL (no tag) are pruned.
    return f"{art.variant}-{art.sha256[:16]}-ort{ort_version}-ext-{sys.platform}-{machine}.ort"


def _remove_quietly(path: Path) -> None:
    with contextlib.suppress(OSError):
        path.unlink(missing_ok=True)


def _prune_optimized(folder: Path, variant: str, keep: Path) -> None:
    for p in folder.glob(f"{variant}-*"):
        if p != keep:
            _remove_quietly(p)


def load_session_with_optimized_cache(
    model_path: Path, art: ModelArtifact, folder: Path, ort: Any = None
) -> tuple[Any, str]:
    """Open an ONNX session, preferring the saved optimized graph and making it on first use.

    Returns (session, source): source is "optimized" (loaded the saved graph), "optimized-new"
    (built and saved it now) or "original" (saving failed; the plain model is used). Never
    raises for a problem with the saved graph; only a broken original model raises.
    """
    if ort is None:
        import onnxruntime as ort

    cached = folder / optimized_model_name(art, ort.__version__)
    if cached.is_file():
        try:
            opts = _session_options(ort)
            # Already optimized: loading it again with optimizations on would redo the work.
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_DISABLE_ALL
            opts.add_session_config_entry("session.load_model_format", "ORT")
            return _open_session(ort, cached, opts), "optimized"
        except Exception as exc:
            log.info("Optimized Kokoro model unusable, rebuilding: %s", type(exc).__name__)
            _remove_quietly(cached)

    tmp = folder / f"{cached.name}.{os.getpid()}.tmp"
    try:
        folder.mkdir(parents=True, exist_ok=True)
        opts = _session_options(ort)
        opts.optimized_model_filepath = str(tmp)
        # ORT format, not .onnx: an fp16 graph saved as .onnx after full optimization plays
        # different audio (measured max difference 0.27-0.57); the .ort file plays the same.
        opts.add_session_config_entry("session.save_model_format", "ORT")
        sess = _open_session(ort, model_path, opts)
    except Exception as exc:
        _remove_quietly(tmp)
        log.info("Could not save optimized Kokoro model: %s", type(exc).__name__)
        return _open_session(ort, model_path, _session_options(ort)), "original"
    try:
        if tmp.is_file() and tmp.stat().st_size > 0:
            os.replace(tmp, cached)
            _prune_optimized(folder, art.variant, cached)
            return sess, "optimized-new"
    except OSError as exc:
        log.info("Could not keep optimized Kokoro model: %s", type(exc).__name__)
    finally:
        _remove_quietly(tmp)
    return sess, "original"


NET_LOST = (
    "Mạng bị ngắt khi đang tải giọng đọc. Kiểm tra Internet rồi bấm Tải lần nữa "
    "(các tệp đã tải xong được giữ lại)."
)


def _download_error(exc: BaseException) -> str:
    """What stopped a download, in the learner's words (no class names, no "urlopen error")."""
    if isinstance(exc, urllib.error.HTTPError):
        return (
            f"Máy chủ tải giọng đọc đang từ chối (mã {exc.code}). Chờ vài phút rồi bấm Tải lần nữa."
        )
    if isinstance(exc, OSError) and exc.errno == errno.ENOSPC:
        return "Ổ đĩa đã đầy nên chưa tải được giọng đọc. Dọn bớt chỗ trống rồi bấm Tải lần nữa."
    if isinstance(exc, PermissionError):
        return "Không ghi được tệp giọng đọc vào thư mục dữ liệu của Nhịp (thiếu quyền ghi)."
    if isinstance(exc, (http.client.HTTPException, ConnectionResetError)):
        return NET_LOST
    if isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError)):
        return "Không kết nối được để tải giọng đọc. Kiểm tra Internet rồi bấm Tải lần nữa."
    return "Chưa tải được giọng đọc. Kiểm tra Internet rồi bấm Tải lần nữa."


def _default_opener(url: str, timeout: float = 30.0) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "Nhip-TOEIC-TTS/1.0"})
    return urllib.request.urlopen(req, timeout=timeout)


class TtsEngine:
    """Thread-safe Kokoro-82M ONNX synthesizer with optional downloader and disk WAV cache."""

    def __init__(
        self,
        cfg: AppConfig,
        *,
        unload_after_idle_s: float = DEFAULT_IDLE_UNLOAD_S,
        session_factory: Callable[[Path], Any] | None = None,
        url_opener: Callable[..., Any] | None = None,
    ) -> None:
        self.cfg = cfg
        self.enabled = cfg.tts.enabled
        self.unload_after_idle_s = unload_after_idle_s
        # A custom factory (tests) gets the plain model path; the default path also keeps the
        # optimized graph described above load_session_with_optimized_cache().
        self._session_factory = session_factory
        self._url_opener = url_opener or _default_opener
        # Reentrant: _schedule_unload() and unload() also run while the lock is already held.
        self._lock = threading.RLock()
        self._busy_lock = threading.Lock()
        self._synthesizing = 0
        self._session: Any = None
        self._session_variant: str | None = None
        self._session_source: str | None = None
        self._voice_packs: dict[str, np.ndarray] = {}
        # Files whose SHA-256 already matched, by path -> (size, mtime_ns). Hashing the ~160 MB
        # model took most of a cold start, and the old single (variant, voice) key re-hashed it
        # on every voice switch and after every idle unload. A file that changes on disk has a
        # new size or mtime and is hashed again; downloads and deletes clear the memo.
        self._verified: dict[str, tuple[int, int]] = {}
        self._warm_thread: threading.Thread | None = None
        self._last_used = 0.0
        self._timer: threading.Timer | None = None
        self._error: str = ""

        # Download state
        self._dl_lock = threading.Lock()
        # Each run gets its own cancel Event and generation id: a cancelled worker still blocked
        # in read() can never clear the next run's flag, overwrite its .part files or its state.
        self._dl_cancel = threading.Event()
        self._dl_gen = 0
        self._dl_thread: threading.Thread | None = None
        self._dl_state: dict[str, Any] = {
            "running": False,
            "variant": None,
            "downloaded_bytes": 0,
            "total_bytes": 0,
            "file": "",
            "message": "",
            "error": "",
        }

    def busy(self) -> bool:
        """True while downloading model files or synthesizing audio."""
        with self._dl_lock:
            if self._dl_state["running"]:
                return True
        with self._busy_lock:
            return self._synthesizing > 0

    @property
    def folder(self) -> Path:
        return tts_model_dir(self.cfg)

    @property
    def cache_dir(self) -> Path:
        return self.cfg.paths.data_dir / "tts-cache"

    @property
    def optimized_dir(self) -> Path:
        return self.cfg.paths.data_dir / OPTIMIZED_DIR_NAME

    def _cache_stats(self) -> dict[str, int]:
        if not self.cache_dir.is_dir():
            return {"files": 0, "bytes": 0}
        files = 0
        total = 0
        for p in self.cache_dir.glob("*.wav"):
            if p.is_file():
                files += 1
                total += p.stat().st_size
        return {"files": files, "bytes": total}

    def _installed_voices(self, folder: Path) -> set[str]:
        vdir = folder / "voices"
        if not vdir.is_dir():
            return set()
        found: set[str] = set()
        for vid, art in VOICES.items():
            p = vdir / f"{vid}.bin"
            if p.is_file() and p.stat().st_size == art.size:
                found.add(vid)
        return found

    def status(self) -> dict[str, Any]:
        folder = self.folder
        art = _installed_variant(folder)
        installed_voices = self._installed_voices(folder)
        with self._dl_lock:
            dl = dict(self._dl_state)
        total = dl["total_bytes"]
        dl["progress"] = round(dl["downloaded_bytes"] / total, 4) if total > 0 else 0.0

        if not self.enabled:
            state = "disabled"
            message = "Giọng đọc tự nhiên offline đang tắt trong cấu hình."
        elif dl["running"]:
            state = "downloading"
            message = dl["message"] or "Đang tải giọng đọc tự nhiên Kokoro-82M…"
        elif art is not None and installed_voices:
            state = "ready"
            message = f"Sẵn sàng · {art.label} · {len(installed_voices)} giọng."
        elif dl["error"]:
            state = "error"
            message = dl["error"]
        elif self._error:
            state = "error"
            message = self._error
        else:
            state = "missing"
            message = "Chưa tải giọng đọc tự nhiên offline (Kokoro-82M)."

        return {
            "state": state,
            "variant": art.variant if art else None,
            "variant_label": art.label if art else None,
            "message": message,
            "voices": [
                {
                    "id": v.voice_id,
                    "label": v.label,
                    "accent": v.accent,
                    "gender": v.gender,
                    "installed": v.voice_id in installed_voices,
                }
                for v in VOICES.values()
            ],
            "variants": [
                {
                    "id": v.variant,
                    "label": v.label,
                    "bytes": v.size + sum(va.size for va in VOICES.values()),
                }
                for v in VARIANTS.values()
            ],
            "download": dl,
            "cache": self._cache_stats(),
            # The model is loaded and the next request skips the cold start.
            "warm": self._session is not None,
            # The loaded model came from the saved optimized graph (faster next load).
            "optimized": self._session_source in ("optimized", "optimized-new"),
        }

    def resolve_voice(self, accent: str = "us", voice: str | None = None) -> VoiceArtifact:
        if voice and voice in VOICES:
            return VOICES[voice]
        vid = DEFAULT_VOICE_BY_ACCENT.get(accent, "af_heart")
        return VOICES[vid]

    def _ensure_loaded(self, voice_id: str) -> tuple[Any, np.ndarray, str]:
        folder = self.folder
        art = _installed_variant(folder)
        if art is None:
            raise TtsUnavailable("Chưa tải giọng đọc tự nhiên offline (Kokoro-82M).")
        model_path = folder / art.filename
        voice_art = VOICES[voice_id]
        voice_path = folder / "voices" / f"{voice_id}.bin"
        if not voice_path.is_file():
            raise TtsUnavailable(f"Thiếu tệp giọng đọc {voice_id}.")

        # Verify integrity once per file (and again only when the file changes on disk).
        if not self._verify_once(model_path, art.size, art.sha256):
            self._error = "Tệp model Kokoro bị lỗi hoặc sai SHA-256. Hãy xoá và tải lại."
            raise TtsUnavailable(self._error)
        if not self._verify_once(voice_path, voice_art.size, voice_art.sha256):
            self._error = f"Tệp giọng {voice_id} bị lỗi hoặc sai SHA-256."
            raise TtsUnavailable(self._error)

        if self._session is None or self._session_variant != art.variant:
            if self._session_factory is not None:
                self._session = self._session_factory(model_path)
                self._session_source = "custom"
            else:
                self._session, self._session_source = load_session_with_optimized_cache(
                    model_path, art, self.optimized_dir
                )
            self._session_variant = art.variant
        if voice_id not in self._voice_packs:
            raw = np.fromfile(voice_path, dtype=np.float32)
            if raw.size != 510 * 256:
                raise TtsUnavailable(f"Tệp giọng {voice_id} sai kích thước.")
            self._voice_packs[voice_id] = raw.reshape(510, 256)
        self._error = ""
        return self._session, self._voice_packs[voice_id], art.variant

    def _verify_once(self, path: Path, size: int, sha256: str) -> bool:
        try:
            st = path.stat()
        except OSError:
            return False
        stamp = (st.st_size, st.st_mtime_ns)
        key = str(path)
        if self._verified.get(key) == stamp:
            return True
        if not _verify_file(path, size, sha256):
            self._verified.pop(key, None)
            return False
        self._verified[key] = stamp
        return True

    def warmup(self, accent: str = "us", voice: str | None = None) -> bool:
        """Load the model and run one tiny synthesis so the learner's first click is fast.

        Never raises: a missing or broken model just means the first click does the work (and
        reports the error) as before. Returns True when the model is loaded and warm.
        """
        if not self.enabled or _installed_variant(self.folder) is None:
            return False
        try:
            voice_art = self.resolve_voice(accent=accent, voice=voice)
            ids = chunk_phonemes(WARMUP_TEXT, british=voice_art.accent == "uk")
            with self._lock:
                sess, pack, _ = self._ensure_loaded(voice_art.voice_id)
                if ids:
                    self._run_chunk(sess, pack, ids[0], 1.0)
                self._last_used = time.monotonic()
            self._schedule_unload()
            return True
        except Exception as exc:  # warm-up is best effort
            log.info("TTS warm-up skipped: %s", type(exc).__name__)
            return False

    def warmup_in_background(self, accent: str = "us", voice: str | None = None) -> bool:
        """Start warmup() on a daemon thread unless one is already running. True if started."""
        t = self._warm_thread
        if t is not None and t.is_alive():
            return False
        if not self.enabled or _installed_variant(self.folder) is None:
            return False
        t = threading.Thread(
            target=self.warmup,
            kwargs={"accent": accent, "voice": voice},
            name="tts-warmup",
            daemon=True,
        )
        self._warm_thread = t
        t.start()
        return True

    def _run_chunk(
        self, sess: Any, voice_pack: np.ndarray, ids: list[int], speed: float
    ) -> np.ndarray:
        tokens = np.array([[0, *ids, 0]], dtype=np.int64)
        idx = max(0, min(len(ids) - 1, 509))
        style = voice_pack[idx][None, :].astype(np.float32)

        tokens_name = "input_ids"
        speed_dtype: Any = np.float32
        get_inputs = getattr(sess, "get_inputs", None)
        if callable(get_inputs):
            for inp in get_inputs():
                name = getattr(inp, "name", "")
                typ = str(getattr(inp, "type", ""))
                if name in ("tokens", "input_ids"):
                    tokens_name = name
                if name == "speed" and "int32" in typ:
                    speed_dtype = np.int32

        spd = np.array([round(speed) if speed_dtype is np.int32 else speed], dtype=speed_dtype)
        out = sess.run(None, {tokens_name: tokens, "style": style, "speed": spd})
        return np.asarray(out[0], dtype=np.float32).reshape(-1)

    def _speak_chunk(
        self, sess: Any, voice_pack: np.ndarray, ids: list[int], speed: float
    ) -> np.ndarray:
        """One chunk of audio that is not NaN: the fp16 model overflows on a few inputs.

        The same input gives the same NaN every time, so a run that fails is tried again at a
        speed a little off (not audible); if every try fails the request is refused, so the app
        falls back to the browser voice instead of playing (and caching) silence.
        """
        for nudge in (0.0, *NAN_SPEED_NUDGES):
            sp = min(1.5, max(0.6, speed + nudge))
            out = self._run_chunk(sess, voice_pack, ids, sp)
            if out.size and np.isfinite(out).all():
                return out
        log.warning("Kokoro returned NaN for one chunk at every speed tried")
        raise TtsError("Giọng này chưa đọc được câu này. Thử giọng hoặc tốc độ khác.")

    def _prune_cache(self) -> None:
        if not self.cache_dir.is_dir():
            return
        files = [p for p in self.cache_dir.glob("*.wav") if p.is_file()]
        files.sort(key=lambda p: p.stat().st_mtime)
        max_bytes = max(1, int(self.cfg.tts.cache_max_mb)) * 1024 * 1024
        total = sum(p.stat().st_size for p in files)
        while files and (len(files) > CACHE_MAX_FILES or total > max_bytes):
            victim = files.pop(0)
            sz = victim.stat().st_size
            victim.unlink(missing_ok=True)
            total -= sz

    def synthesize(
        self,
        text: str,
        *,
        accent: str = "us",
        voice: str | None = None,
        speed: float = 1.0,
    ) -> bytes:
        if not self.enabled:
            raise TtsUnavailable("Giọng đọc tự nhiên offline đang tắt trong cấu hình.")
        clean = " ".join(str(text or "").split()).strip()
        if not clean:
            raise TtsError("Thiếu nội dung cần đọc.")
        if len(clean) > MAX_TTS_CHARS:
            raise TtsError(f"Đoạn văn quá dài (tối đa {MAX_TTS_CHARS} ký tự).")

        sp = min(1.5, max(0.6, float(speed)))
        voice_art = self.resolve_voice(accent=accent, voice=voice)
        british = voice_art.accent == "uk"

        # Look in the disk cache before phonemizing: a repeat costs a file read, nothing more.
        art_info = _installed_variant(self.folder)
        variant_tag = art_info.variant if art_info else "missing"
        cache_key = hashlib.sha256(
            f"{CACHE_TAG}:{variant_tag}:{voice_art.voice_id}:{sp:.2f}:{british}:{clean}".encode()
        ).hexdigest()
        cache_path = self.cache_dir / f"{cache_key}.wav"
        if art_info is not None and cache_path.is_file():
            try:
                os.utime(cache_path, None)
                return cache_path.read_bytes()
            except OSError:
                pass

        chunks = chunk_phonemes(clean, british=british)
        if not chunks:
            raise TtsError("Không có nội dung tiếng Anh đọc được.")

        with self._busy_lock:
            self._synthesizing += 1
        try:
            with self._lock:
                sess, pack, _ = self._ensure_loaded(voice_art.voice_id)
                segments: list[np.ndarray] = []
                gap = np.zeros(int(SAMPLE_RATE * 0.15), dtype=np.float32)
                for idx, ids in enumerate(chunks):
                    if idx > 0:
                        segments.append(gap)
                    segments.append(self._speak_chunk(sess, pack, ids, sp))
                self._last_used = time.monotonic()
                self._schedule_unload()
        finally:
            with self._busy_lock:
                self._synthesizing -= 1
        audio = np.concatenate(segments) if len(segments) > 1 else segments[0]
        wav_bytes = _encode_wav(audio, SAMPLE_RATE)

        # Unique name: two requests for the same sentence must not write the same .part file.
        part = self.cache_dir / f"{cache_key}.{uuid.uuid4().hex[:8]}.wav.part"
        try:
            self.cache_dir.mkdir(parents=True, exist_ok=True)
            part.write_bytes(wav_bytes)
            os.replace(part, cache_path)
            self._prune_cache()
        except OSError as exc:
            _remove_quietly(part)
            log.warning("could not cache TTS audio: %s", type(exc).__name__)
        return wav_bytes

    def start_download(self, variant: str = "q8f16") -> dict[str, Any]:
        if variant not in VARIANTS:
            raise TtsError("Chỉ hỗ trợ bản 'q8f16', 'int8' hoặc 'fp16'.")
        with self._dl_lock:
            if self._dl_state["running"]:
                raise TtsBusy("Đang tải giọng đọc tự nhiên rồi.")
            art = VARIANTS[variant]
            total = art.size + sum(v.size for v in VOICES.values())
            self._dl_gen += 1
            gen = self._dl_gen
            cancel = threading.Event()
            self._dl_cancel = cancel
            self._dl_state = {
                "running": True,
                "variant": variant,
                "downloaded_bytes": 0,
                "total_bytes": total,
                "file": art.filename,
                "message": f"Đang tải {art.label}…",
                "error": "",
            }
            t = threading.Thread(
                target=self._download_worker,
                args=(variant, cancel, gen),
                daemon=True,
                name="kokoro-tts-download",
            )
            self._dl_thread = t
            t.start()
        return self.status()

    def _set_state(self, gen: int, **fields: Any) -> None:
        """Update the download state only if `gen` is still the current run."""
        with self._dl_lock:
            if gen == self._dl_gen:
                self._dl_state.update(fields)

    def _download_worker(
        self, variant: str, cancel: threading.Event | None = None, gen: int | None = None
    ) -> None:
        cancel = cancel or self._dl_cancel
        gen = self._dl_gen if gen is None else gen
        dest = user_tts_dir(self.cfg)
        voices_dir = dest / "voices"
        art = VARIANTS[variant]
        targets: list[tuple[str, Path, int, str]] = [
            (art.repo_path, dest / art.filename, art.size, art.sha256),
            *(
                (v.repo_path, voices_dir / f"{v.voice_id}.bin", v.size, v.sha256)
                for v in VOICES.values()
            ),
        ]
        done_bytes = 0
        parts: list[Path] = []
        try:
            dest.mkdir(parents=True, exist_ok=True)
            voices_dir.mkdir(parents=True, exist_ok=True)
            for repo_path, target, expected_size, expected_sha in targets:
                if cancel.is_set():
                    raise TtsError("Đã huỷ tải giọng đọc tự nhiên.")
                if _verify_file(target, expected_size, expected_sha):
                    done_bytes += expected_size
                    self._set_state(gen, downloaded_bytes=done_bytes, file=target.name)
                    continue

                part = target.with_name(f"{target.name}.{gen}.part")
                parts.append(part)
                url = hf_url(repo_path)
                h = hashlib.sha256()
                got = 0
                self._set_state(gen, file=target.name, message=f"Đang tải {target.name}…")

                with self._url_opener(url, timeout=60.0) as resp, part.open("wb") as fh:
                    while True:
                        if cancel.is_set():
                            raise TtsError("Đã huỷ tải giọng đọc tự nhiên.")
                        chunk = resp.read(256 * 1024)
                        if not chunk:
                            break
                        fh.write(chunk)
                        h.update(chunk)
                        got += len(chunk)
                        self._set_state(gen, downloaded_bytes=done_bytes + got)

                if got < expected_size:
                    raise TtsError(NET_LOST)
                if got != expected_size or h.hexdigest() != expected_sha:
                    raise TtsError(
                        f"Tệp {target.name} tải về bị hỏng hoặc sai mã kiểm tra SHA-256."
                    )
                if cancel.is_set():
                    raise TtsError("Đã huỷ tải giọng đọc tự nhiên.")
                os.replace(part, target)
                done_bytes += got

            # Switching variants: remove the other model files to save disk space.
            for other_key, other_art in VARIANTS.items():
                if other_key != variant:
                    (dest / other_art.filename).unlink(missing_ok=True)
            with self._lock:
                self._session = None
                self._session_variant = None
                self._session_source = None
                self._voice_packs.clear()
                self._verified.clear()
                self._error = ""
            self._set_state(gen, running=False, message=f"Đã tải xong {art.label}.", error="")
            self.warmup()  # never raises; the first "listen" after a download is then fast
        except TtsError as exc:
            self._set_state(
                gen, running=False, error="" if cancel.is_set() else str(exc), message=str(exc)
            )
        except Exception as exc:  # whatever happens, never leave running=True
            err_msg = _download_error(exc)
            log.warning("TTS download failed: %s: %s", type(exc).__name__, exc)
            self._set_state(gen, running=False, error=err_msg, message=err_msg)
        finally:
            for p in parts:
                p.unlink(missing_ok=True)

    def cancel_download(self) -> dict[str, Any]:
        self._dl_cancel.set()
        t = self._dl_thread
        if t is not None and t.is_alive():
            t.join(timeout=2.0)
        with self._dl_lock:
            self._dl_state["running"] = False
            self._dl_state["message"] = "Đã huỷ tải."
        return self.status()

    def delete_model(self) -> dict[str, Any]:
        with self._dl_lock:
            if self._dl_state["running"]:
                raise TtsBusy("Đang tải giọng đọc; hãy huỷ tải trước khi xoá.")
            # Both locks: no download can start and no synthesis can load a file being deleted.
            with self._lock:
                self._unload_locked()
                self._verified.clear()
                dest = user_tts_dir(self.cfg)
                for art in VARIANTS.values():
                    (dest / art.filename).unlink(missing_ok=True)
                    if dest.is_dir():
                        for p in dest.glob(f"{art.filename}*.part"):
                            p.unlink(missing_ok=True)
                vdir = dest / "voices"
                if vdir.is_dir():
                    for p in vdir.glob("*.bin*"):
                        p.unlink(missing_ok=True)
                if self.cache_dir.is_dir():
                    for p in self.cache_dir.glob("*.wav*"):
                        p.unlink(missing_ok=True)
                if self.optimized_dir.is_dir():
                    for p in self.optimized_dir.iterdir():
                        if p.is_file():
                            p.unlink(missing_ok=True)
                self._error = ""
        return self.status()

    def _unload_locked(self) -> None:
        self._session = None
        self._session_variant = None
        self._session_source = None
        self._voice_packs.clear()
        if self._timer:
            self._timer.cancel()
            self._timer = None

    def unload(self) -> None:
        with self._lock:
            self._unload_locked()

    def _schedule_unload(self) -> None:
        with self._lock:
            if self.unload_after_idle_s <= 0:
                self._unload_locked()
                return
            if self._timer:
                self._timer.cancel()

            def check() -> None:
                if time.monotonic() - self._last_used >= self.unload_after_idle_s:
                    self.unload()

            self._timer = threading.Timer(self.unload_after_idle_s + 1, check)
            self._timer.daemon = True
            self._timer.start()
