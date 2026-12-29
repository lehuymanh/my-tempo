"""Đợt kiểm thử sâu 29/12/2026, phần Luyện nói (docs/thu-nghiem/2026-12-29-qa/D-luyen-noi.md).

D-01: câu ngắn mà rõ ("Yes, I do.") vẫn được chép lời; tiếng động ngắn không rõ thì bỏ qua.
D-02, D-04, D-05: phát âm từng từ không chấm bừa khi im lặng hay chỉ có ồn, và nói rõ lý do
khi không chấm được.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from audio_synth import silence, to_wav_bytes, voice_like, write_wav
from test_pipeline_evidence import fake_transcriber
from test_v8_c2_tts import HEADERS, _client, _config, _FakePhoneEngine
from toeic_grader.config import AppConfig
from toeic_grader.pipeline.evidence import analyze_answer, validate_evidence

ITEM = {"q": 5, "task": "respond_questions", "prep_s": 3, "resp_s": 15, "question_text": "?"}


def _analyse(tmp_path: Path, x: np.ndarray) -> tuple[dict, list[int]]:
    wav = tmp_path / "q5.wav"
    write_wav(wav, x)
    calls: list[int] = []
    inner = fake_transcriber([("Yes,", 1.0, 1.3), ("I", 1.3, 1.4), ("do.", 1.4, 1.8)])

    def transcribe(audio: np.ndarray):
        calls.append(1)
        return inner(audio)

    ev = analyze_answer(
        session_id="s1",
        item=ITEM,
        mode="pack",
        wav_path=wav,
        tail_path=None,
        cfg=AppConfig(),
        transcribe=transcribe,
    )
    return ev, calls


@pytest.mark.parametrize("seconds", [0.5, 0.8])
def test_a_short_clear_answer_is_transcribed(tmp_path: Path, seconds: float) -> None:
    x = np.concatenate([silence(1.0), voice_like(seconds, amp=0.2), silence(13.0)])
    ev, calls = _analyse(tmp_path, x)
    assert "no_speech" not in ev["flags"]
    assert calls and ev["asr"]["text"].startswith("Yes")
    assert validate_evidence(ev) == []


def test_a_short_faint_noise_is_still_no_speech(tmp_path: Path) -> None:
    """Under a second and barely above the room: Whisper would invent words for it."""
    x = silence(15.0, amp=0.01)
    x[16000 : 16000 + 9600] += voice_like(0.6, amp=0.02)
    ev, calls = _analyse(tmp_path, x)
    assert "no_speech" in ev["flags"] and not calls


def _check(tmp_path: Path, audio: np.ndarray, word: str = "think", accent: str = "us"):
    phones = _FakePhoneEngine([("t", 3), ("a", 3)])
    client = _client(_config(tmp_path), phones)
    res = client.post(
        "/api/pronunciation/check-word",
        headers=HEADERS,
        data={"word": word, "accent": accent},
        files={"audio": ("word.wav", to_wav_bytes(audio), "audio/wav")},
    )
    assert res.status_code == 200, res.text
    return res.json(), phones


@pytest.mark.parametrize(
    "audio",
    [
        np.zeros(32000, dtype=np.float32),
        silence(2.0, amp=0.0005),
        silence(2.0, amp=0.05),
    ],
    ids=["im-lang", "phong-yen", "on-deu"],
)
def test_check_word_does_not_score_a_recording_without_a_voice(
    tmp_path: Path, audio: np.ndarray
) -> None:
    body, phones = _check(tmp_path, audio)
    assert body["status"] == "no_speech"
    assert body["phonemes"] == [] and phones.logit_calls == 0
    assert "nghe" in body["message"]


def test_check_word_says_why_a_word_has_no_sound_by_sound_score(tmp_path: Path) -> None:
    body, _ = _check(tmp_path, voice_like(1.0), word="zxqvonk")
    assert body["phonemes"] == []
    assert "chưa có" in body["message"]


def test_check_word_tells_a_british_learner_that_the_reference_is_american(tmp_path: Path) -> None:
    uk, _ = _check(tmp_path, voice_like(1.0), accent="uk")
    us, _ = _check(tmp_path, voice_like(1.0), accent="us")
    assert "giọng Mỹ" in uk["message"]
    assert not us.get("message")
