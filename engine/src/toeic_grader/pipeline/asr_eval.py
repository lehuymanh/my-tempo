"""WER check on the learner's own voice, to choose small vs small.en (PLAN_PHASE_2 §8).

The folder holds pairs `<name>.wav` + `<name>.txt` (verbatim transcript of what was actually
said). The part is the file-name prefix before the first "_": `A_01.wav` is part A (read
aloud), `B_03.wav` part B (free speech), `C_02.wav` part C (Vietnamese / mixed, used only to
check language identification).
"""

from __future__ import annotations

import random
import time
from dataclasses import dataclass, field
from pathlib import Path

from toeic_grader.config import AppConfig
from toeic_grader.pipeline.align import align, error_counts
from toeic_grader.pipeline.asr import AsrEngine, non_english_suspected
from toeic_grader.pipeline.audio_io import SAMPLE_RATE, load_wav
from toeic_grader.pipeline.text import FILLERS, tokens


@dataclass
class Utterance:
    name: str
    part: str
    wav: Path
    ref: str


@dataclass
class UttResult:
    name: str
    part: str
    ref_words: int
    errors: int
    ref_fillers: int
    hyp_fillers: int
    language: str | None
    language_probability: float | None
    non_english: bool
    hyp: str


@dataclass
class ModelReport:
    model: str
    load_s: float
    audio_s: float = 0.0
    process_s: float = 0.0
    results: list[UttResult] = field(default_factory=list)

    @property
    def rtf(self) -> float:
        return self.process_s / self.audio_s if self.audio_s else 0.0


def find_utterances(folder: Path) -> list[Utterance]:
    out = []
    for wav in sorted(folder.glob("*.wav")):
        txt = wav.with_suffix(".txt")
        if not txt.is_file():
            continue
        part = wav.stem.split("_", 1)[0].upper() if "_" in wav.stem else "?"
        out.append(Utterance(wav.stem, part, wav, txt.read_text("utf-8").strip()))
    return out


def _split(words: list[str]) -> tuple[list[str], int]:
    kept = [w for w in words if w not in FILLERS]
    return kept, len(words) - len(kept)


def score(ref: str, hyp: str) -> tuple[int, int, int, int]:
    """(reference words, edit errors, fillers in ref, fillers in hyp) — fillers excluded."""
    ref_words, ref_fill = _split(tokens(ref))
    hyp_words, hyp_fill = _split(tokens(hyp))
    c = error_counts(align(ref_words, hyp_words))
    return len(ref_words), c["substituted"] + c["deleted"] + c["inserted"], ref_fill, hyp_fill


def corpus_wer(results: list[UttResult]) -> float | None:
    n = sum(r.ref_words for r in results)
    return sum(r.errors for r in results) / n if n else None


def bootstrap_ci(
    results: list[UttResult], rounds: int = 1000, seed: int = 0
) -> tuple[float, float] | None:
    if len(results) < 2:
        return None
    rng = random.Random(seed)
    stats = []
    for _ in range(rounds):
        sample = [rng.choice(results) for _ in results]
        w = corpus_wer(sample)
        if w is not None:
            stats.append(w)
    stats.sort()
    return stats[int(0.025 * len(stats))], stats[int(0.975 * len(stats)) - 1]


def evaluate_model(
    cfg: AppConfig, model: str, utts: list[Utterance], models_dir: Path
) -> ModelReport:
    asr_cfg = cfg.asr.model_copy(update={"model": model})
    engine = AsrEngine(asr_cfg, models_dir, unload_after_idle_s=0)
    report = ModelReport(model, engine.ensure_loaded())
    for u in utts:
        audio = load_wav(u.wav)
        t0 = time.perf_counter()
        res = engine.transcribe(audio)
        report.process_s += time.perf_counter() - t0
        report.audio_s += len(audio) / SAMPLE_RATE
        n, err, rf, hf = score(u.ref, res.text)
        ev = {
            "language": res.language,
            "language_probability": res.language_probability,
            "language_probabilities": res.language_probabilities,
            "words": res.words,
        }
        report.results.append(
            UttResult(
                u.name,
                u.part,
                n,
                err,
                rf,
                hf,
                res.language,
                res.language_probability,
                non_english_suspected(ev),
                res.text,
            )
        )
    engine.unload()
    return report
