"""Load and validate config.toml.

Every section has defaults, so a missing file is valid. Secrets (API keys) never live here;
they are stored in the OS keyring from Phase 4 onward.
"""

from __future__ import annotations

import tomllib
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from toeic_grader.paths import default_config_file, default_data_dir

ALLOWED_HOSTS = frozenset({"127.0.0.1"})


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
    # Placeholder. Choosing small vs small.en is a SPEC §14.1 decision taken in Phase 2.
    model: str = "small"
    compute_type: Literal["int8"] = "int8"


class FluencyConfig(_Section):
    # Provisional, uncalibrated thresholds (SPEC §7.4).
    run_pause_s: float = Field(default=0.25, gt=0)
    long_pause_s: float = Field(default=1.0, gt=0)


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


class AppConfig(_Section):
    paths: PathsConfig = Field(default_factory=PathsConfig)
    server: ServerConfig = Field(default_factory=ServerConfig)
    asr: AsrConfig = Field(default_factory=AsrConfig)
    fluency: FluencyConfig = Field(default_factory=FluencyConfig)
    recording: RecordingConfig = Field(default_factory=RecordingConfig)
    grading: GradingConfig = Field(default_factory=GradingConfig)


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
