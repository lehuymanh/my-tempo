"""Phase 5-PA, step PA2: calibrate the flagging threshold on speechocean762 and check it.

Calibration uses adult speakers of the *train* split; the check uses adult speakers of the *test*
split, so the numbers reported are not tuned on the data they are measured on. Both use the app's
own code (pronunciation.gop) and the INT8 model exported in PA0.

Writes src/toeic_grader/pronunciation/resources/gop_calibration.json:
- `threshold`: GOP below which a phone may be flagged (chosen so that about `flag_share` of the
  phones of good speakers fall below it),
- `bins`: GOP -> share of real errors (score < 1 of 2), monotone (pool-adjacent-violators),
- `per_phone`: mean and spread of GOP per phone, used to compare a phone with itself (some phones,
  such as the schwa, always score lower).

Run: uv run --no-sync python scripts/pa2_calibrate.py [--n-train 600] [--n-test 300]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pa0_download import default_cache
from pa0_measure import read_wav

from toeic_grader.pronunciation import gop, phoneset
from toeic_grader.pronunciation.acoustic import PhoneModel
from toeic_grader.pronunciation.engine import sha256_file
from toeic_grader.pronunciation.lexicon import WordPhones

OUT = Path(__file__).resolve().parents[1] / "src/toeic_grader/pronunciation/resources"
MODEL = "wav2vec2-xlsr-53-espeak-cv-ft"


def utterances(root: Path, split: str, n: int) -> list[dict[str, Any]]:
    scores = json.loads((root / "resource" / "scores.json").read_text("utf-8"))
    ages = dict(
        (s, int(a))
        for s, a in (ln.split() for ln in (root / split / "spk2age").read_text().splitlines())
    )
    utt2spk = dict(ln.split() for ln in (root / split / "utt2spk").read_text().splitlines())
    wavs = dict(ln.split(maxsplit=1) for ln in (root / split / "wav.scp").read_text().splitlines())
    adults = sorted(u for u in wavs if ages.get(utt2spk[u], 0) >= 16)
    step = max(1, len(adults) // n)
    out = []
    for utt in adults[::step][:n]:
        words = []
        accuracy: list[list[float]] = []
        for i, w in enumerate(scores[utt]["words"]):
            words.append(WordPhones(w["text"].lower(), i, (tuple(w["phones"]),)))
            accuracy.append([float(a) for a in w["phones-accuracy"]])
        out.append({"utt": utt, "wav": root / wavs[utt], "words": words, "accuracy": accuracy})
    return out


def run(model: PhoneModel, utts: list[dict[str, Any]]) -> dict[bool, list[dict[str, Any]]]:
    """Rows per mode: variants on (True) and off (False), from one model pass per sentence."""
    rows: dict[bool, list[dict[str, Any]]] = {True: [], False: []}
    for u in utts:
        logits = model.logits(read_wav(u["wav"]))
        for variants in (True, False):
            scored = gop.score(logits, u["words"], model.vocab, model.blank, variants=variants)
            if scored is None:
                continue
            for ws, acc in zip(scored, u["accuracy"], strict=True):
                for ph, a in zip(ws.phones, acc, strict=True):
                    rows[variants].append(
                        {"utt": u["utt"], "phone": ph.phone, "gop": ph.gop, "acc": a}
                    )
    return rows


def pav(y: np.ndarray) -> np.ndarray:
    """Pool-adjacent-violators: the non-increasing fit of y (errors fall as GOP rises)."""
    blocks = [[v, 1] for v in y]
    out: list[list[float]] = []
    for b in blocks:
        out.append(b)
        while len(out) > 1 and out[-2][0] / out[-2][1] < out[-1][0] / out[-1][1]:
            v, c = out.pop()
            out[-1][0] += v
            out[-1][1] += c
    fit = []
    for v, c in out:
        fit += [v / c] * int(c)
    return np.array(fit)


def per_phone_stats(rows: list[dict[str, Any]]) -> dict[str, list[float]]:
    by: dict[str, list[float]] = {}
    for r in rows:
        if r["acc"] >= 1.5:  # spread of well-pronounced phones only
            by.setdefault(phoneset.key(r["phone"]), []).append(r["gop"])
    return {
        p: [round(float(np.mean(v)), 4), round(float(np.std(v) + 1e-3), 4)]
        for p, v in by.items()
        if len(v) >= 20
    }


def zscore(row: dict[str, Any], stats: dict[str, list[float]]) -> float:
    m, s = stats.get(phoneset.key(row["phone"]), (0.0, 1.0))
    return (row["gop"] - m) / s


def evaluate(
    rows: list[dict[str, Any]], value: str, threshold: float, max_per_utt: int
) -> dict[str, Any]:
    by_utt: dict[str, list[dict[str, Any]]] = {}
    for r in rows:
        by_utt.setdefault(r["utt"], []).append(r)
    flagged = []
    for rs in by_utt.values():
        cand = sorted((r for r in rs if r[value] < threshold), key=lambda r: r[value])
        flagged += cand[:max_per_utt]
    errors = sum(r["acc"] < 1.0 for r in rows)
    hits = sum(r["acc"] < 1.0 for r in flagged)
    return {
        "phones": len(rows),
        "errors": errors,
        "flagged": len(flagged),
        "flag_share": round(len(flagged) / max(1, len(rows)), 4),
        "precision": round(hits / max(1, len(flagged)), 3),
        "recall": round(hits / max(1, errors), 3),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=default_cache())
    ap.add_argument("--n-train", type=int, default=600)
    ap.add_argument("--n-test", type=int, default=300)
    ap.add_argument("--flag-share", type=float, default=0.025)
    ap.add_argument("--max-per-utt", type=int, default=3)
    ap.add_argument("--value", choices=["gop", "z"], default="gop")
    args = ap.parse_args()
    model_path = args.cache / "onnx" / MODEL / "model.int8.onnx"
    model = PhoneModel(model_path)
    root = args.cache / "speechocean762"
    t = time.perf_counter()
    train_modes = run(model, utterances(root, "train", args.n_train))
    test_modes = run(model, utterances(root, "test", args.n_test))
    print(
        f"scored {len(train_modes[True])} train and {len(test_modes[True])} test phones "
        f"in {time.perf_counter() - t:.0f} s",
        flush=True,
    )

    result: dict[str, Any] = {}
    stats_by_mode = {}
    for variants in (True, False):
        train, test = train_modes[variants], test_modes[variants]
        stats = per_phone_stats(train)
        stats_by_mode[variants] = stats
        for rows in (train, test):
            for r in rows:
                r["z"] = zscore(r, stats)
        for value in ("gop", "z"):
            v = np.array([r[value] for r in train])
            thr = float(np.quantile(v, args.flag_share))
            result[f"{value}{'+variants' if variants else ''}"] = {
                "threshold": round(thr, 4),
                "train": evaluate(train, value, thr, args.max_per_utt),
                "test": evaluate(test, value, thr, args.max_per_utt),
            }
    # Per-phone z-scores are fitted on the same train sentences, so their train precision is
    # optimistic (26/11: 0.65 train, 0.55 test). Plain GOP is the default; variants on/off is
    # chosen on train.
    names = [k for k in result if k.split("+")[0] == args.value]
    best_name = max(names, key=lambda k: result[k]["train"]["precision"])
    best = best_name.split("+")[0]
    best_variants = best_name.endswith("+variants")
    train = train_modes[best_variants]
    stats = stats_by_mode[best_variants]

    v = np.array([r[best] for r in train])
    err = np.array([r["acc"] < 1.0 for r in train], dtype=float)
    order = np.argsort(v)
    fit = pav(err[order])
    # Fine at the low end, where flags are decided; coarse above.
    qs = [0.005, 0.01, 0.015, 0.02, 0.03, 0.04, 0.05, 0.075, 0.1, 0.15, 0.2, 0.3, 0.5, 0.7]
    edges = np.quantile(v, qs)
    bins = []
    for e in [*edges, float("inf")]:
        idx = np.searchsorted(v[order], e, side="right") - 1
        bins.append(
            [None if e == float("inf") else round(float(e), 4), round(float(fit[max(0, idx)]), 3)]
        )
    calibration = {
        "model": MODEL,
        "model_file": "model.int8.onnx",
        "model_sha256": sha256_file(model_path),
        "model_bytes": model_path.stat().st_size,
        "data": "speechocean762 (CC BY 4.0), adult speakers; train split for calibration",
        "value": best,
        "variants": best_variants,
        "threshold": result[best_name]["threshold"],
        "max_per_answer": args.max_per_utt,
        "per_phone": stats,
        "bins": bins,
        "check": result,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "gop_calibration.json").write_text(json.dumps(calibration, indent=1), "utf-8")
    print(json.dumps({"chosen": best_name, **result}, indent=1))


if __name__ == "__main__":
    main()
