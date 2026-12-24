"""Noisy recordings (M25), words the recogniser invents (M26), broken voice downloads (M23)."""

from __future__ import annotations

import errno
import http.client
import io
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest

from audio_synth import silence, voice_like, write_wav
from test_v8_c2_tts import _config, _downloadable
from toeic_grader.config import AppConfig, AsrConfig, SignalConfig
from toeic_grader.pipeline.asr import AsrEngine, AsrResult, mark_unheard
from toeic_grader.pipeline.evidence import analyze_answer, validate_evidence
from toeic_grader.pipeline.signal import signal_quality
from toeic_grader.pipeline.vad import VadResult
from toeic_grader.tts.kokoro import TtsEngine

ITEM = {"q": 3, "task": "describe_picture", "prep_s": 45, "resp_s": 6}


def _noise(dur: float, amp: float = 0.07) -> np.ndarray:
    rng = np.random.default_rng(7)
    return (amp * rng.standard_normal(int(dur * 16000))).astype(np.float32)


def _all_speech(x: np.ndarray) -> VadResult:
    n = len(x) // 480
    return VadResult(0.03, np.ones(n, dtype=bool), [(0.0, round(n * 0.03, 3))])


def _asr(words: list[dict[str, Any]]) -> Any:
    text = " ".join(w["w"] for w in words)
    return lambda _audio: AsrResult("en", 0.9, text, words, [])


def test_steady_noise_without_any_silence_is_noisy() -> None:
    cfg = SignalConfig()
    x = _noise(6.0)
    m, flags = signal_quality(x, _all_speech(x), cfg, 0.0)
    assert "noisy" in flags
    assert m["snr_est_db"] is not None and m["snr_est_db"] < 3  # type: ignore[operator]


def test_non_stop_clean_speech_is_not_noisy() -> None:
    # Syllables with short dips, all of it marked as speech
    x = np.concatenate([np.concatenate([voice_like(0.25), silence(0.08)]) for _ in range(12)])
    _, flags = signal_quality(x, _all_speech(x), SignalConfig(), 0.0)
    assert "noisy" not in flags


def test_noise_only_answer_gets_no_intonation_or_overrun_remark(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from toeic_grader.pipeline import evidence as mod

    monkeypatch.setattr(mod, "run_vad", lambda x, _cfg, _offset=0.0: _all_speech(x))
    monkeypatch.setattr(mod, "overrun_from_tail", lambda *_a: 1.98)
    monkeypatch.setattr(
        mod,
        "intonation_evidence",
        lambda *_a: ({"possible_monotone": True, "sentences": []}, np.zeros(1)),
    )
    wav, tail = tmp_path / "q3.wav", tmp_path / "q3_tail.wav"
    write_wav(wav, _noise(6.0))
    write_wav(tail, _noise(2.0))
    ev = analyze_answer(
        session_id="s1",
        item=ITEM,
        mode="pack",
        wav_path=wav,
        tail_path=tail,
        cfg=AppConfig(),
        transcribe=_asr([]),
    )
    assert ev["flags"] == ["noisy"]
    assert ev["intonation"]["possible_monotone"] is False
    assert ev["timing"]["overrun_s"] == 0.0
    limits = " ".join(ev["measurement_limits"])
    assert "Very noisy recording" in limits and "found no words" in limits
    assert validate_evidence(ev) == []


def _w(text: str, start: float, end: float, p: float = 0.9) -> dict[str, Any]:
    return {"w": text, "start": start, "end": end, "p": p}


def test_only_runs_of_words_without_time_are_marked() -> None:
    words = [_w("This", 0.0, 0.58)]
    words += [_w(w, 0.58, 0.58) for w in ("picture", "shows", "a", "market")]
    words += [_w("vegetables.", 0.58, 1.02), _w("a", 2.0, 2.0), _w("man", 2.0, 2.4)]
    out = mark_unheard(words)
    assert [w["w"] for w in out if w.get("unheard")] == ["picture", "shows", "a", "market"]
    assert all("unheard" not in w for w in words), "the input is not changed"
    assert mark_unheard([]) == []


def test_invented_words_are_not_counted_as_the_learners(tmp_path: Path) -> None:
    wav = tmp_path / "q3.wav"
    write_wav(wav, np.concatenate([silence(0.3), voice_like(4.0), silence(1.7)]))
    said = [
        _w(w, 0.4 + i * 0.5, 0.8 + i * 0.5)
        for i, w in enumerate(["a", "man", "is", "near", "the", "car"])
    ]
    ghosts = [_w(w, 0.4, 0.4, 0.3) for w in ["this", "picture", "shows", "a", "busy", "market"]]
    kwargs: dict[str, Any] = {
        "session_id": "s1",
        "item": ITEM,
        "mode": "pack",
        "wav_path": wav,
        "tail_path": None,
        "cfg": AppConfig(),
    }
    ev = analyze_answer(transcribe=_asr(mark_unheard(ghosts + said)), **kwargs)
    clean = analyze_answer(transcribe=_asr(said), **kwargs)
    assert "unheard_words" in ev["flags"] and "unheard_words" not in clean["flags"]
    assert ev["fluency"]["word_count"] == clean["fluency"]["word_count"] == 6
    assert ev["fluency"]["speech_rate_wpm"] == clean["fluency"]["speech_rate_wpm"]
    assert ev["asr"]["low_confidence_words"] == []
    assert any(limit.startswith("6 transcribed words") for limit in ev["measurement_limits"])
    assert validate_evidence(ev) == []


class _Model:
    """Whisper stand-in: with the prompt it opens with an invented sentence."""

    def __init__(self, ghosts_without_prompt: int = 0) -> None:
        self.prompts: list[str | None] = []
        self.ghosts_without_prompt = ghosts_without_prompt

    def detect_language(self, _audio: np.ndarray) -> tuple[str, float, list[tuple[str, float]]]:
        return "en", 0.9, [("en", 0.9)]

    def transcribe(self, _audio: np.ndarray, **kw: Any) -> tuple[list[Any], None]:
        self.prompts.append(kw["initial_prompt"])
        ghosts = 5 if kw["initial_prompt"] else self.ghosts_without_prompt
        words = [SimpleNamespace(word=" x", start=0.5, end=0.5, probability=0.6)] * ghosts
        words.append(SimpleNamespace(word=" vegetables.", start=0.5, end=1.0, probability=0.9))
        text = "".join(w.word for w in words)
        seg = SimpleNamespace(
            words=words,
            text=text,
            start=0.0,
            end=1.0,
            avg_logprob=-0.1,
            no_speech_prob=0.1,
            compression_ratio=1.0,
        )
        return [seg], None


@pytest.mark.parametrize(("ghosts", "kept"), [(0, 1), (3, 4), (6, 6)])
def test_transcribe_again_without_the_prompt_when_words_are_invented(
    tmp_path: Path, ghosts: int, kept: int
) -> None:
    eng = AsrEngine(AsrConfig(), tmp_path, 0)
    model = _Model(ghosts)
    eng._model = model
    res = eng.transcribe(np.zeros(16000, dtype=np.float32))
    assert model.prompts == [AsrConfig().initial_prompt, None]
    assert len(res.words) == kept, "the reading with fewer invented words is used"
    assert res.text.endswith("vegetables.")


def test_one_reading_is_enough_when_every_word_is_heard(tmp_path: Path) -> None:
    eng = AsrEngine(AsrConfig(initial_prompt=""), tmp_path, 0)
    model = _Model()
    eng._model = model
    assert [w["w"] for w in eng.transcribe(np.zeros(16000, dtype=np.float32)).words] == [
        "vegetables."
    ]
    assert len(model.prompts) == 1


class _Cut(io.BytesIO):
    """A response that ends (or breaks) after 100 bytes."""

    def __init__(self, exc: Exception | None = None) -> None:
        super().__init__(b"x" * 100)
        self.exc = exc

    def read(self, *_a: Any) -> bytes:
        data = super().read(50)
        if not data and self.exc:
            raise self.exc
        return data


@pytest.mark.parametrize(
    ("problem", "says"),
    [
        (_Cut(), "Mạng bị ngắt khi đang tải"),
        (_Cut(http.client.IncompleteRead(b"")), "Mạng bị ngắt khi đang tải"),
        (_Cut(ConnectionResetError(104, "reset")), "Mạng bị ngắt khi đang tải"),
        (urllib.error.URLError("Remote end closed connection"), "Không kết nối được"),
        (TimeoutError("timed out"), "Không kết nối được"),
        (urllib.error.HTTPError("u", 503, "busy", None, None), "mã 503"),  # type: ignore[arg-type]
        (OSError(errno.ENOSPC, "No space left on device"), "Ổ đĩa đã đầy"),
    ],
)
def test_voice_download_says_what_went_wrong(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, problem: Any, says: str
) -> None:
    _downloadable(monkeypatch)

    def opener(_url: str, timeout: float = 30.0) -> Any:
        if isinstance(problem, Exception):
            raise problem
        return problem

    cfg = _config(tmp_path)
    eng = TtsEngine(cfg, url_opener=opener)
    eng.start_download("int8")
    assert eng._dl_thread is not None
    eng._dl_thread.join(timeout=5.0)
    msg = eng.status()["message"]
    assert says in msg
    assert "SHA-256" not in msg and "urlopen" not in msg and "Error" not in msg
    assert not list(cfg.paths.data_dir.rglob("*.part"))
