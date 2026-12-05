from __future__ import annotations

import re
from pathlib import Path

import pytest

from toeic_grader.config import AppConfig, ConfigError, load_config

REPO_ROOT = Path(__file__).resolve().parents[1]


def test_missing_default_file_gives_defaults(isolated_dirs: Path):
    cfg = load_config()
    assert cfg == AppConfig()
    assert cfg.server.host == "127.0.0.1"
    assert cfg.grading.mode == "mcp"
    assert cfg.paths.data_dir == isolated_dirs


def test_explicit_missing_file_is_an_error(tmp_path: Path):
    with pytest.raises(ConfigError, match="Không tìm thấy"):
        load_config(tmp_path / "missing.toml")


def test_example_config_is_valid():
    cfg = load_config(REPO_ROOT / "config.example.toml")
    assert cfg.fluency.long_pause_s == 1.0
    assert cfg.asr.compute_type == "int8"


def _write(tmp_path: Path, text: str) -> Path:
    path = tmp_path / "config.toml"
    path.write_text(text, encoding="utf-8")
    return path


@pytest.mark.parametrize("host", ["0.0.0.0", "localhost", "192.168.1.10"])
def test_non_loopback_host_rejected(tmp_path: Path, host: str):
    with pytest.raises(ConfigError, match=re.escape("127.0.0.1")):
        load_config(_write(tmp_path, f'[server]\nhost = "{host}"\n'))


def test_unknown_key_rejected(tmp_path: Path):
    with pytest.raises(ConfigError, match="api_key"):
        load_config(_write(tmp_path, '[grading]\napi_key = "sk-..."\n'))


def test_bad_toml_rejected(tmp_path: Path):
    with pytest.raises(ConfigError, match="TOML"):
        load_config(_write(tmp_path, "[server\n"))


def test_parallel_requests_capped_at_three(tmp_path: Path):
    with pytest.raises(ConfigError):
        load_config(_write(tmp_path, "[grading]\nmax_parallel_requests = 4\n"))


def test_data_dir_expands_user(tmp_path: Path):
    cfg = load_config(_write(tmp_path, '[paths]\ndata_dir = "~/toeic-data"\n'))
    assert "~" not in str(cfg.paths.data_dir)
