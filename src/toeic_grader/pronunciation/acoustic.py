"""Run the phone model (wav2vec2-xlsr-53-espeak-cv-ft, ONNX INT8) on 16 kHz mono audio.

Long answers are cut into pieces of at most `max_chunk_s` at the quietest point of the last few
seconds, so that peak RAM stays near 1 GB instead of growing with the square of the length
(PLAN_PHASE_5PA §6b: 60 s in one go peaks at 2.2 GB, 15 s pieces at 1.1 GB).
"""

from __future__ import annotations

import itertools
import json
from pathlib import Path
from typing import Any

import numpy as np

from toeic_grader.pronunciation import phoneset

SAMPLE_RATE = 16000
HOP = 320  # samples per output frame (20 ms)


def split_points(audio: np.ndarray, max_chunk_s: float = 15.0, search_s: float = 3.0) -> list[int]:
    """Sample offsets where the audio is cut (multiples of HOP), excluding 0 and the end."""
    n = len(audio)
    max_len = int(max_chunk_s * SAMPLE_RATE) // HOP * HOP
    search = int(search_s * SAMPLE_RATE)
    win = 160  # 10 ms energy windows
    cuts: list[int] = []
    start = 0
    while n - start > max_len:
        lo, hi = start + max_len - search, start + max_len
        seg = audio[lo:hi]
        frames = len(seg) // win
        energy = (seg[: frames * win].reshape(frames, win) ** 2).mean(axis=1)
        cut = lo + int(energy.argmin()) * win + win // 2
        cut = max(start + HOP, cut // HOP * HOP)
        if n - cut < SAMPLE_RATE:  # never leave a sliver of less than 1 s at the end
            break
        cuts.append(cut)
        start = cut
    return cuts


class PhoneModel:
    """ONNX phone model with its vocabulary; `logits(audio)` gives [frames, vocab]."""

    def __init__(self, model_path: Path, vocab_path: Path | None = None, threads: int = 0) -> None:
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        if threads:
            opts.intra_op_num_threads = threads
        self.session: Any = ort.InferenceSession(
            str(model_path), opts, providers=["CPUExecutionProvider"]
        )
        self.vocab = (
            json.loads(vocab_path.read_text("utf-8")) if vocab_path else phoneset.model_vocab()
        )
        missing = phoneset.missing_symbols(self.vocab)
        if missing:
            raise ValueError(f"phone model lacks symbols {missing}")
        self.blank = int(self.vocab["<pad>"])

    def _run(self, piece: np.ndarray) -> np.ndarray:
        x = (piece - piece.mean()) / np.sqrt(piece.var() + 1e-7)
        out = self.session.run(None, {"input_values": x[None, :].astype(np.float32)})[0][0]
        want = len(piece) // HOP
        if out.shape[0] < want:  # the conv stack drops the last partial frame
            out = np.concatenate([out, np.repeat(out[-1:], want - out.shape[0], axis=0)])
        return out[:want]

    def logits(self, audio: np.ndarray, max_chunk_s: float = 15.0) -> np.ndarray:
        audio = np.asarray(audio, dtype=np.float32)
        bounds = [0, *split_points(audio, max_chunk_s), len(audio)]
        parts = [self._run(audio[a:b]) for a, b in itertools.pairwise(bounds)]
        return np.concatenate(parts, axis=0)
