"""Offline neural text-to-speech (Kokoro-82M ONNX, Apache-2.0, zero GPL dependencies)."""

from toeic_grader.tts.kokoro import (
    DEFAULT_VOICE_BY_ACCENT,
    HF_COMMIT,
    MAX_TTS_CHARS,
    SAMPLE_RATE,
    VARIANTS,
    VOICES,
    TtsEngine,
    TtsError,
    TtsUnavailable,
)
from toeic_grader.tts.phonemize import KOKORO_VOCAB, chunk_phonemes, phonemize, text_to_ids

__all__ = [
    "DEFAULT_VOICE_BY_ACCENT",
    "HF_COMMIT",
    "KOKORO_VOCAB",
    "MAX_TTS_CHARS",
    "SAMPLE_RATE",
    "VARIANTS",
    "VOICES",
    "TtsEngine",
    "TtsError",
    "TtsUnavailable",
    "chunk_phonemes",
    "phonemize",
    "text_to_ids",
]
