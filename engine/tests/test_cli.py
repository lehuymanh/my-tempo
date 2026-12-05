from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from typer.testing import CliRunner

from toeic_grader import __version__
from toeic_grader.cli.app import app
from toeic_grader.paths import db_path

runner = CliRunner()


def test_help_lists_commands():
    result = runner.invoke(app, ["--help"])
    assert result.exit_code == 0
    assert "init" in result.output
    assert "config" in result.output


def test_no_args_shows_help():
    result = runner.invoke(app, [])
    assert "Usage" in result.output


def test_version():
    result = runner.invoke(app, ["--version"])
    assert result.exit_code == 0
    assert __version__ in result.output


def test_init_creates_database_and_is_idempotent(isolated_dirs: Path):
    first = runner.invoke(app, ["init"])
    assert first.exit_code == 0, first.output
    assert db_path(isolated_dirs).exists()
    assert (isolated_dirs / "sessions").is_dir()
    assert "0001_initial.sql" in first.output

    second = runner.invoke(app, ["init"])
    assert second.exit_code == 0
    assert "mới nhất" in second.output


def test_config_show_defaults():
    result = runner.invoke(app, ["config", "show"])
    assert result.exit_code == 0
    assert '"host": "127.0.0.1"' in result.output


def test_invalid_config_exits_with_code_2(tmp_path: Path):
    bad = tmp_path / "bad.toml"
    bad.write_text('[server]\nhost = "0.0.0.0"\n', encoding="utf-8")
    result = runner.invoke(app, ["config", "show", "--config", str(bad)])
    assert result.exit_code == 2
    assert "127.0.0.1" in result.output


def test_installed_entry_points_run():
    """The console scripts declared in pyproject.toml are installed and start."""
    bin_dir = Path(sys.executable).parent
    for name in ("toeic-app", "toeic-mcp", "toeic-grade"):
        exe = next(bin_dir.glob(f"{name}*"), None)
        assert exe is not None, f"{name} not installed in {bin_dir}"
        args = [str(exe), "--help"] if name == "toeic-app" else [str(exe)]
        completed = subprocess.run(
            args, capture_output=True, encoding="utf-8", timeout=60, check=False
        )
        assert completed.returncode == 0, completed.stderr


def test_entry_points_survive_non_utf8_pipe():
    """Windows pipes default to the ANSI code page; Vietnamese output must not crash."""
    import os

    bin_dir = Path(sys.executable).parent
    env = {**os.environ, "PYTHONIOENCODING": "cp1252"}
    env.pop("PYTHONUTF8", None)
    for name, args in (("toeic-app", ["--help"]), ("toeic-mcp", ["--help"]), ("toeic-grade", [])):
        exe = next(bin_dir.glob(f"{name}*"))
        completed = subprocess.run(
            [str(exe), *args], capture_output=True, timeout=60, check=False, env=env
        )
        assert completed.returncode == 0, completed.stderr.decode("utf-8", "replace")
        output = (completed.stdout + completed.stderr).decode("utf-8")
        assert "Giai đoạn" in output or "Ứng dụng" in output


def test_init_installs_sample_exam(isolated_dirs: Path):
    result = runner.invoke(app, ["init"])
    assert result.exit_code == 0
    assert (isolated_dirs / "exams" / "mock-001" / "manifest.json").is_file()
    again = runner.invoke(app, ["init"])
    assert "Đã chép đề mẫu" not in again.output  # never overwrites


def test_validate_test_sample_ok():
    from helpers import SAMPLE_PACK

    result = runner.invoke(app, ["validate-test", str(SAMPLE_PACK)])
    assert result.exit_code == 0, result.output
    assert "HỢP LỆ" in result.output


def test_validate_test_reports_errors(tmp_path: Path):
    import json

    from helpers import copy_sample_pack

    pack = copy_sample_pack(tmp_path)
    data = json.loads((pack / "manifest.json").read_text("utf-8"))
    data["items"][0]["resp_s"] = 40
    (pack / "manifest.json").write_text(json.dumps(data), encoding="utf-8")
    result = runner.invoke(app, ["validate-test", str(pack)])
    assert result.exit_code == 1
    assert "LỖI" in result.output and "resp_s" in result.output


def test_validate_timing_file(tmp_path: Path):
    import json

    from helpers import standard_timing

    (tmp_path / "de.mp4").write_bytes(b"x")
    timing = tmp_path / "de.timing.json"
    timing.write_text(json.dumps(standard_timing("de.mp4")), encoding="utf-8")
    result = runner.invoke(app, ["validate-test", str(timing)])
    assert result.exit_code == 0, result.output
    # The directory form finds the same file.
    assert runner.invoke(app, ["validate-test", str(tmp_path)]).exit_code == 0


def test_validate_test_nothing_found(tmp_path: Path):
    assert runner.invoke(app, ["validate-test", str(tmp_path)]).exit_code == 1


def test_session_info(isolated_dirs: Path):
    from helpers import copy_sample_pack, wav_bytes
    from toeic_grader.config import load_config
    from toeic_grader.exams import registry
    from toeic_grader.sessions import SessionStore

    cfg = load_config()
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    store = SessionStore(cfg)
    entry = registry.find(cfg.paths.resolved_exams_dir, "pack:mock-001")
    sid = store.create(entry, registry.load(entry))
    store.save_item(sid, 5, wav_bytes(15.05), None, None)
    result = runner.invoke(app, ["session-info", sid])
    assert result.exit_code == 0, result.output
    assert "15.05s" in result.output
    assert runner.invoke(app, ["session-info", "nope"]).exit_code == 1
