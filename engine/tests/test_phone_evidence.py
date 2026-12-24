"""Phase 5-PA PA3: phone-level evidence inside the analysis (fake model output, no download)."""

from __future__ import annotations

import json

import numpy as np
from typer.testing import CliRunner

from helpers import analyzed_session
from test_gop import fake_logits
from toeic_grader.cli.app import app
from toeic_grader.config import AppConfig, PathsConfig, PronunciationConfig
from toeic_grader.pipeline.evidence import NO_PHONE_LEVEL, PHONE_LEVEL_BASE
from toeic_grader.pronunciation import engine
from toeic_grader.pronunciation.engine import PhoneEngine, phone_evidence


def _words(*ws: tuple[str, float, float]) -> list[dict]:
    return [{"w": f" {w}", "start": a, "end": b, "p": 0.9} for w, a, b in ws]


def test_phone_evidence_flags_with_recording_times():
    logits = fake_logits([("t", 3), ("ɪ", 3), ("ŋ", 3), ("k", 3)])  # "tink"
    ev = phone_evidence(lambda a: logits, np.zeros(16000), _words(("think", 1.0, 1.4)), 0.25)
    assert ev["status"] == "ok" and ev["coverage"] == 1.0 and ev["phones_scored"] == 4
    (flag,) = ev["flags"]
    assert flag["word"] == "think" and flag["phone"] == "TH" and flag["ipa"] == "θ"
    assert flag["heard"] == "T" and flag["p_error"] > 0.3
    assert flag["start"] == 0.27  # 0.02 s into the audio + 0.25 s beep offset
    assert 0.5 < ev["calibration"]["flag_precision"] < 0.7


def test_phone_evidence_without_words_or_audio():
    assert phone_evidence(None, np.zeros(16000), _words(("10", 0, 1)), 0)["status"] == "no_words"
    short = phone_evidence(None, np.zeros(100), _words(("go", 0, 1)), 0)
    assert short["status"] == "too_short"


def test_engine_refuses_missing_or_other_model(tmp_path):
    missing = PhoneEngine(tmp_path / "nothing")
    assert not missing.available() and "chưa cài mô hình" in missing.problem
    (tmp_path / "other").mkdir()
    (tmp_path / "other" / engine.MODEL_FILE).write_bytes(b"not the calibrated model")
    other = PhoneEngine(tmp_path / "other")
    assert not other.available() and "khác bản đã hiệu chỉnh" in other.problem


class FakeEngine:
    problem = None

    def available(self) -> bool:
        return True

    def logits(self, audio: np.ndarray) -> np.ndarray:
        # Says "θ" all the time with blanks: every phone but TH scores low, enough to flag some.
        n = max(4, len(audio) // 320)
        return fake_logits([("θ", 1)] * (n // 2 - 1))


def _config(tmp_path, **pron) -> AppConfig:
    return AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        pronunciation=PronunciationConfig(**pron),
    )


def _evidence(config: AppConfig, sid: str, q: int = 11) -> dict:
    folder = config.paths.data_dir / "sessions" / sid / "evidence"
    return json.loads((folder / f"q{q}.json").read_text("utf-8"))


def test_analysis_without_the_model_says_why(tmp_path):
    config = _config(tmp_path, model_dir=tmp_path / "no-model")
    sid = analyzed_session(config)
    ev = _evidence(config, sid)
    level = ev["pronunciation"]["phone_level"]
    assert level["status"] == "unavailable" and "chưa cài mô hình" in level["reason"]
    assert NO_PHONE_LEVEL in ev["measurement_limits"]
    assert ev["tools"].get("phone_model") is None


def test_analysis_with_the_model_adds_flags_and_limits(tmp_path, monkeypatch):
    from toeic_grader.pipeline import runner

    monkeypatch.setattr(runner.Analyzer, "__init__", _init_with(FakeEngine()), raising=True)
    config = _config(tmp_path)
    sid = analyzed_session(config)
    ev = _evidence(config, sid)
    level = ev["pronunciation"]["phone_level"]
    assert level["status"] == "ok" and 1 <= len(level["flags"]) <= 3
    assert all(f["start"] < ev["audio"]["duration_s"] for f in level["flags"])
    assert PHONE_LEVEL_BASE in ev["measurement_limits"]
    assert engine.LIMIT in ev["measurement_limits"]
    assert NO_PHONE_LEVEL not in ev["measurement_limits"]
    assert ev["tools"]["phone_model"] == engine.MODEL_LABEL
    assert "phones" in ev["stage_seconds"]


def test_disabled_in_config(tmp_path):
    config = _config(tmp_path, enabled=False)
    sid = analyzed_session(config)
    level = _evidence(config, sid)["pronunciation"]["phone_level"]
    assert level["status"] == "unavailable" and "enabled = false" in level["reason"]


def test_failing_model_keeps_the_rest_of_the_analysis(tmp_path, monkeypatch):
    from toeic_grader.pipeline import runner

    class Broken(FakeEngine):
        def logits(self, audio):
            raise RuntimeError("onnx blew up")

    monkeypatch.setattr(runner.Analyzer, "__init__", _init_with(Broken()), raising=True)
    config = _config(tmp_path)
    sid = analyzed_session(config)
    ev = _evidence(config, sid)
    assert ev["status"] == "ok" and ev["asr"]["text"]
    assert ev["pronunciation"]["phone_level"] == {
        "status": "error",
        "reason": "RuntimeError",
        "flags": [],
    }


def _init_with(fake):
    from toeic_grader.pipeline import runner

    original = runner.Analyzer.__init__

    def init(self, cfg, transcriber=None, phones="auto"):
        original(self, cfg, transcriber, phones=fake)

    return init


def test_models_phone_command_refuses_other_files(tmp_path):
    bad = tmp_path / "x.onnx"
    bad.write_bytes(b"nope")
    res = CliRunner().invoke(app, ["models", "phone", "--from", str(bad)])
    assert res.exit_code == 1 and "không khớp" in res.output
