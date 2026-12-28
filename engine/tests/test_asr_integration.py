"""Real faster-whisper run (downloads the model on first use). Run with: pytest -m asr"""

from __future__ import annotations

import numpy as np
import pytest

from audio_synth import silence, voice_like
from toeic_grader.config import AppConfig
from toeic_grader.pipeline.asr import AsrEngine
from toeic_grader.pipeline.runner import models_dir

pytestmark = pytest.mark.asr


def test_real_model_runs_on_cpu(monkeypatch: pytest.MonkeyPatch) -> None:
    # Use the real data dir so the downloaded model is reused.
    monkeypatch.delenv("TOEIC_DATA_DIR", raising=False)
    cfg = AppConfig()
    engine = AsrEngine(cfg.asr, models_dir(cfg), unload_after_idle_s=0)
    load_s = engine.ensure_loaded()
    assert engine._model.model.device == "cpu"
    audio = np.concatenate([silence(0.5), voice_like(2.0), silence(0.5)])
    res = engine.transcribe(audio)
    assert res.language_probabilities is not None
    assert set(res.language_probabilities) == {"en", "vi"}
    assert isinstance(res.text, str)
    engine.unload()
    assert load_s < 120
