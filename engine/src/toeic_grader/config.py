"""Load and validate config.toml.

Every section has defaults, so a missing file is valid. Secrets (API keys) never live here;
they are stored in the OS keyring.
"""

from __future__ import annotations

import contextlib
import os
import re
import tempfile
import time
import tomllib
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from toeic_grader.paths import default_config_file, default_data_dir

ALLOWED_HOSTS = frozenset({"127.0.0.1"})

AsrModel = Literal["small", "small.en", "base", "base.en", "medium", "large-v3-turbo"]


class _Section(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PathsConfig(_Section):
    data_dir: Path = Field(default_factory=default_data_dir)
    # Where test packs and exam videos live. Default: <data_dir>/exams.
    exams_dir: Path | None = None

    @field_validator("data_dir", "exams_dir", mode="after")
    @classmethod
    def _expand(cls, value: Path | None) -> Path | None:
        return value.expanduser() if value is not None else None

    @property
    def resolved_exams_dir(self) -> Path:
        return self.exams_dir if self.exams_dir is not None else self.data_dir / "exams"


class ServerConfig(_Section):
    host: str = "127.0.0.1"
    port: int = Field(default=8765, ge=1024, le=65535)

    @field_validator("host")
    @classmethod
    def _loopback_only(cls, value: str) -> str:
        if value not in ALLOWED_HOSTS:
            raise ValueError("server.host must be 127.0.0.1 (the app only listens locally)")
        return value


class AsrConfig(_Section):
    model: AsrModel = "small"
    compute_type: Literal["int8"] = "int8"
    # CPU only: any other device is rejected by the Literal.
    device: Literal["cpu"] = "cpu"
    # 0 = number of cores minus 2 (leave room for the browser that is recording).
    cpu_threads: int = Field(default=0, ge=0, le=64)
    beam_size: int = Field(default=5, ge=1, le=10)
    low_conf_p: float = Field(default=0.5, gt=0, lt=1)
    initial_prompt: str = "Um, uh, er, hmm... I mean, like, you know."
    # Model files: default <data_dir>/models.
    models_dir: Path | None = None


class FluencyConfig(_Section):
    # Provisional, uncalibrated thresholds.
    run_pause_s: float = Field(default=0.25, gt=0)
    long_pause_s: float = Field(default=1.0, gt=0)


class SignalConfig(_Section):
    # Provisional, uncalibrated thresholds.
    too_quiet_dbfs: float = -45.0
    clipping_ratio: float = Field(default=0.001, ge=0, le=1)
    noisy_snr_db: float = 15.0
    min_speech_s: float = Field(default=1.0, ge=0)
    # A shorter answer ("Yes, I do.") still counts when it is this long and clear.
    min_clear_speech_s: float = Field(default=0.3, ge=0)
    highpass_hz: float = Field(default=80.0, ge=0, le=300)
    # Look for a leaked beep tail in the first beep_search_s seconds.
    beep_search_s: float = Field(default=0.5, ge=0, le=2)


class VadConfig(_Section):
    aggressiveness: int = Field(default=2, ge=0, le=3)
    frame_ms: Literal[10, 20, 30] = 30
    min_speech_ms: int = Field(default=120, ge=0)
    min_silence_ms: int = Field(default=150, ge=0)


class IntonationConfig(_Section):
    fmin_hz: float = Field(default=65.0, gt=20)
    fmax_hz: float = Field(default=400.0, gt=50)
    hop_ms: float = Field(default=10.0, gt=1)
    resolution: float = Field(default=0.1, gt=0, le=1)
    final_window_ms: float = Field(default=300.0, gt=50)
    monotone_range_st: float = Field(default=3.0, gt=0)
    slope_level_st_per_s: float = Field(default=2.0, gt=0)
    read_aloud_break_s: float = Field(default=0.15, gt=0)


class PipelineConfig(_Section):
    # "immediate": analyse each answer right after upload.
    # "after_submit": wait until the exam is submitted (slow machines, noisy fans).
    run: Literal["immediate", "after_submit"] = "immediate"
    unload_after_idle_s: float = Field(default=300.0, ge=0)
    low_priority: bool = True


class RecordingConfig(_Section):
    # Keep recording this long after the response window closes, to detect speaking overtime.
    # The main file still stops exactly at the window end, like the real test.
    grace_s: float = Field(default=2.0, ge=0, le=5)
    # Overtime shorter than this is ignored (coarse energy check, not VAD).
    overrun_min_s: float = Field(default=0.3, ge=0, le=5)


class GradingConfig(_Section):
    mode: Literal["mcp", "api"] = "mcp"
    model: str = "claude-sonnet-5-5"
    max_parallel_requests: int = Field(default=3, ge=1, le=3)


class ImportConfig(_Section):
    # Sample-exam video import (upload or YouTube).
    max_upload_mb: int = Field(default=4096, ge=1, le=65536)
    max_minutes: float = Field(default=60.0, ge=1, le=600)
    youtube_enabled: bool = True
    # Draft the marks from the video's beeps right after adding it; save when all 11 are found.
    auto_marks: bool = True
    # After the marks are saved, draft pictures, questions and sample answers in the background.
    auto_split: bool = True


class PronunciationConfig(_Section):
    # Phone-level evidence from the calibrated phone model.
    enabled: bool = True
    # Folder holding model.int8.onnx; default <models>/phone-xlsr53-int8 (or the installed copy).
    model_dir: Path | None = None


class TtsConfig(_Section):
    # Offline neural TTS (Kokoro-82M ONNX, Apache-2.0, zero GPL dependencies).
    enabled: bool = True
    # Folder holding model_q8f16.onnx / model_fp16.onnx / model_quantized.onnx and voices/*.bin.
    model_dir: Path | None = None
    cache_max_mb: int = Field(default=80, ge=5, le=1024)


class AppConfig(_Section):
    # `import` is a Python keyword, so the field is import_ (TOML key stays [import]).
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    paths: PathsConfig = Field(default_factory=PathsConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)
    asr: AsrConfig = Field(default_factory=AsrConfig)
    fluency: FluencyConfig = Field(default_factory=FluencyConfig)
    signal: SignalConfig = Field(default_factory=SignalConfig)
    vad: VadConfig = Field(default_factory=VadConfig)
    intonation: IntonationConfig = Field(default_factory=IntonationConfig)
    pipeline: PipelineConfig = Field(default_factory=PipelineConfig)
    recording: RecordingConfig = Field(default_factory=RecordingConfig)
    grading: GradingConfig = Field(default_factory=GradingConfig)
    pronunciation: PronunciationConfig = Field(default_factory=PronunciationConfig)
    tts: TtsConfig = Field(default_factory=TtsConfig)
    import_: ImportConfig = Field(default_factory=ImportConfig, alias="import")


class ConfigError(Exception):
    """Raised when config.toml cannot be read or is invalid."""


def load_config(path: Path | None = None) -> AppConfig:
    """Load config from `path` (or the default location). A missing file yields defaults."""
    config_path = path if path is not None else default_config_file()
    if not config_path.exists():
        if path is not None:
            raise ConfigError(f"Không tìm thấy file cấu hình: {config_path}")
        return AppConfig()
    try:
        with config_path.open("rb") as fh:
            raw = tomllib.load(fh)
    except tomllib.TOMLDecodeError as exc:
        raise ConfigError(f"File cấu hình {config_path} sai cú pháp TOML: {exc}") from exc
    try:
        return AppConfig.model_validate(raw)
    except ValidationError as exc:
        raise ConfigError(f"File cấu hình {config_path} không hợp lệ:\n{exc}") from exc


_ASR_HEADER = re.compile(r"^\s*\[\s*asr\s*\]\s*(#.*)?$")
_MODEL_LINE = re.compile(r"""^(\s*model\s*=\s*)(?:"[^"\n]*"|'[^'\n]*')(.*)$""", re.DOTALL)


def _with_asr_model(text: str, model: str) -> str:
    """Nội dung TOML sau khi đặt `model` trong [asr]."""
    nl = "\r\n" if "\r\n" in text else "\n"
    lines = text.splitlines(keepends=True)
    start = next((i for i, ln in enumerate(lines) if _ASR_HEADER.match(ln.rstrip("\r\n"))), None)
    if start is None:
        if text and not text.endswith("\n"):
            text += nl
        return f'{text}{nl if text.strip() else ""}[asr]{nl}model = "{model}"{nl}'
    for i in range(start + 1, len(lines)):
        if lines[i].lstrip().startswith("["):
            break
        found = _MODEL_LINE.match(lines[i])
        if found:
            lines[i] = f'{found[1]}"{model}"{found[2]}'
            return "".join(lines)
    if not lines[start].endswith("\n"):
        lines[start] += nl
    lines.insert(start + 1, f'model = "{model}"{nl}')
    return "".join(lines)


def save_asr_model(path: Path, model: str) -> None:
    """Ghi nguyên tử [asr] model vào config.toml; không giữ được phần còn lại thì không ghi."""
    path = path.resolve()
    try:
        text = path.read_bytes().decode("utf-8") if path.exists() else ""
        expected = tomllib.loads(text)
        new = _with_asr_model(text, model)
        expected["asr"] = {**expected.get("asr", {}), "model": model}
        if tomllib.loads(new) != expected:
            raise ValueError("unexpected change")
    except (ValueError, TypeError) as exc:
        raise ConfigError(
            f'Không tự sửa được {path}. Mở file và đặt model = "{model}" trong mục [asr].'
        ) from exc
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    tmp = Path(name)
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(new.encode("utf-8"))
        for attempt in range(3):  # Windows refuses os.replace while the target is open
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if attempt == 2:
                    raise
                time.sleep(0.05 * (attempt + 1))
    finally:
        with contextlib.suppress(OSError):
            tmp.unlink()
