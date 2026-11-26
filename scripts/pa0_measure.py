"""Phase 5-PA, step PA0: measure phone models before any of them goes into the app.

For each model variant (two wav2vec2 phone models in fp32 and INT8, ZIPA-CR small in fp32 and INT8):
- speed (real-time factor) and peak RAM, also on a 60 s answer of yours;
- phone deviation rate: greedy CTC decode vs the canonical phones (an upper bound, since learners'
  real errors count too), and how much INT8 changes things vs fp32;
- GOP vs the experts' phone scores of speechocean762 (CC BY 4.0): Pearson correlation, AUC for
  clear errors (score < 1), and precision when only the 5 % least sure phones are flagged.

Each variant runs in its own process so that its RAM peak is its own. Run:
    uv run --no-sync python scripts/pa0_measure.py [--n 300] [--session-wav path]
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
import unicodedata
import wave
from pathlib import Path
from typing import Any, ClassVar

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from pa0_download import ZIPA, default_cache

# ARPAbet (CMU, stress removed except where it changes the vowel) -> IPA as espeak en-us writes it.
ARPA_IPA = {
    "AA": "ɑː",
    "AE": "æ",
    "AH0": "ə",
    "AH": "ʌ",
    "AO": "ɔː",
    "AW": "aʊ",
    "AY": "aɪ",
    "EH": "ɛ",
    "ER0": "ɚ",
    "ER": "ɜː",
    "EY": "eɪ",
    "IH": "ɪ",
    "IY": "iː",
    "OW": "oʊ",
    "OY": "ɔɪ",
    "UH": "ʊ",
    "UW": "uː",
    "B": "b",
    "CH": "tʃ",
    "D": "d",
    "DH": "ð",
    "F": "f",
    "G": "ɡ",
    "HH": "h",
    "JH": "dʒ",
    "K": "k",
    "L": "l",
    "M": "m",
    "N": "n",
    "NG": "ŋ",
    "P": "p",
    "R": "ɹ",
    "S": "s",
    "SH": "ʃ",
    "T": "t",
    "TH": "θ",
    "V": "v",
    "W": "w",
    "Y": "j",
    "Z": "z",
    "ZH": "ʒ",
}
# When a model has no token for a symbol, try these spellings in order.
FALLBACK = {
    "ɡ": ["g"],
    "ɚ": ["əɹ", "ə˞", "ər"],
    "ɜː": ["ɜ", "ɝ", "ɚ"],
    "ɑː": ["ɑ", "a"],
    "ɔː": ["ɔ"],
    "iː": ["i"],
    "uː": ["u"],
    "ɹ": ["r", "ɻ"],
    "tʃ": ["t͡ʃ"],
    "dʒ": ["d͡ʒ"],
    "eɪ": ["e"],
    "oʊ": ["o"],
    "ɪ": ["ɪ"],
    "ʌ": ["ɐ", "ə"],
}


def arpa_key(phone: str) -> str:
    base = phone.rstrip("012")
    if base in ("AH", "ER") and phone.endswith("0"):
        return base + "0"
    return base


def read_wav(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as w:
        assert w.getframerate() == 16000 and w.getsampwidth() == 2, path
        x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
        if w.getnchannels() > 1:
            x = x.reshape(-1, w.getnchannels()).mean(axis=1)
    return x / 32768.0


# ---- models ---------------------------------------------------------------------------------


class Model:
    name: str
    vocab: dict[str, int]
    blank: int
    drop_length = False  # ZIPA writes English mostly without the length mark
    spelling: ClassVar[dict[str, str]] = {}  # model-specific IPA for some ARPAbet keys

    def logits(self, audio: np.ndarray) -> np.ndarray:  # [frames, vocab]
        raise NotImplementedError


def _session(path: Path) -> Any:
    import onnxruntime as ort

    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    return ort.InferenceSession(str(path), opts, providers=["CPUExecutionProvider"])


class Wav2Vec2(Model):
    def __init__(self, folder: Path, int8: bool) -> None:
        self.name = f"{folder.name}{' INT8' if int8 else ' fp32'}"
        self.sess = _session(folder / ("model.int8.onnx" if int8 else "model.onnx"))
        self.vocab = json.loads((folder / "vocab.json").read_text("utf-8"))
        cfg = json.loads((folder / "config.json").read_text("utf-8"))
        self.blank = int(cfg.get("pad_token_id", self.vocab.get("<pad>", 0)))

    def logits(self, audio: np.ndarray) -> np.ndarray:
        x = (audio - audio.mean()) / np.sqrt(audio.var() + 1e-7)
        return self.sess.run(None, {"input_values": x[None, :].astype(np.float32)})[0][0]


class Zipa(Model):
    def __init__(self, files: dict[str, Path], int8: bool) -> None:
        self.name = f"zipa-small-crctc-500k{' INT8' if int8 else ' fp32'}"
        self.drop_length = True
        self.spelling = {"ER0": "ə˞", "ER": "ɜ˞"}  # ZIPA writes r-coloured vowels with a hook
        self.sess = _session(files["model.int8.onnx" if int8 else "model.onnx"])
        self.vocab = {}
        for line in files["tokens.txt"].read_text("utf-8").splitlines():
            parts = line.rsplit(" ", 1)
            if len(parts) == 2:
                self.vocab[parts[0]] = int(parts[1])
        self.blank = self.vocab.get("<blk>", 0)

    def logits(self, audio: np.ndarray) -> np.ndarray:
        import torch
        import torchaudio

        # As ZIPA's own extractor (lhotse Fbank, 80 bins, snip_edges=False): float samples in
        # [-1, 1], not int16-scaled; lhotse's default upper mel edge is Nyquist - 400 Hz.
        feats = (
            torchaudio.compliance.kaldi.fbank(
                torch.from_numpy(audio)[None, :],
                num_mel_bins=80,
                dither=0.0,
                snip_edges=False,
                high_freq=-400.0,
                energy_floor=1e-10,
                sample_frequency=16000,
            )
            .numpy()[None]
            .astype(np.float32)
        )
        lens = np.array([feats.shape[1]], dtype=np.int64)
        out = self.sess.run(None, {"x": feats, "x_lens": lens})
        logp = out[0][0][: int(out[1][0])].astype(np.float64)
        # "▁" marks word boundaries; the canonical phones have none, so it counts as blank.
        sep = self.vocab.get("▁")
        if sep is not None:
            logp[:, self.blank] = np.logaddexp(logp[:, self.blank], logp[:, sep])
            logp[:, sep] = -1e9
        return logp


def load_model(variant: str, cache: Path) -> Model:
    kind, _, prec = variant.partition(":")
    if kind == "zipa":
        from huggingface_hub import hf_hub_download

        names = ["model.int8.onnx", "model.onnx", "tokens.txt"]
        files = {
            n: Path(hf_hub_download(ZIPA, n, cache_dir=cache / "hf", local_files_only=True))
            for n in names
        }
        return Zipa(files, prec == "int8")
    return Wav2Vec2(cache / "onnx" / kind, prec == "int8")


# ---- phones -> tokens -----------------------------------------------------------------------


def tokenize_ipa(ipa: str, vocab: dict[str, int]) -> list[int] | None:
    """Greedy longest match of an IPA string on the model's tokens; None when it cannot."""
    ipa = unicodedata.normalize("NFC", ipa)
    out: list[int] = []
    i = 0
    longest = max(len(t) for t in vocab)
    while i < len(ipa):
        for n in range(min(longest, len(ipa) - i), 0, -1):
            piece = ipa[i : i + n]
            if piece in vocab:
                out.append(vocab[piece])
                i += n
                break
        else:
            return None
    return out


def phone_tokens(
    phone: str,
    vocab: dict[str, int],
    drop_length: bool = False,
    spelling_map: dict[str, str] | None = None,
) -> list[int] | None:
    key = arpa_key(phone)
    ipa = ARPA_IPA.get(key)
    if ipa is None:
        return None
    first = (spelling_map or {}).get(key)
    for spelling in [*([first] if first else []), ipa, *FALLBACK.get(ipa, [])]:
        if drop_length:
            spelling = spelling.replace("ː", "")
        toks = tokenize_ipa(spelling, vocab)
        if toks:
            return toks
    return None


# ---- CTC alignment and GOP -------------------------------------------------------------------


def log_softmax(x: np.ndarray) -> np.ndarray:
    m = x.max(axis=1, keepdims=True)
    return x - m - np.log(np.exp(x - m).sum(axis=1, keepdims=True))


def ctc_align(logp: np.ndarray, tokens: list[int], blank: int) -> list[tuple[int, int]] | None:
    """Viterbi CTC alignment; [start, end) frames of each token, or None if it does not fit."""
    n_frames, n_tok = logp.shape[0], len(tokens)
    states = [blank]
    for t in tokens:
        states += [t, blank]
    n_states = len(states)
    if n_frames < n_tok:
        return None
    neg = -1e30
    score = np.full(n_states, neg)
    score[0] = logp[0, states[0]]
    score[1] = logp[0, states[1]]
    back = np.zeros((n_frames, n_states), dtype=np.int8)  # 0 stay, 1 from s-1, 2 from s-2
    st = np.array(states)
    can_skip = np.zeros(n_states, dtype=bool)
    for s in range(2, n_states):
        can_skip[s] = st[s] != blank and st[s] != st[s - 2]
    for f in range(1, n_frames):
        prev1 = np.concatenate([[neg], score[:-1]])
        prev2 = np.where(can_skip, np.concatenate([[neg, neg], score[:-2]]), neg)
        cand = np.stack([score, prev1, prev2])
        back[f] = cand.argmax(axis=0)
        score = cand.max(axis=0) + logp[f, st]
    s = n_states - 1 if score[-1] >= score[-2] else n_states - 2
    path = np.zeros(n_frames, dtype=np.int64)
    for f in range(n_frames - 1, -1, -1):
        path[f] = s
        s -= int(back[f, s])
    spans: list[tuple[int, int]] = []
    for k in range(n_tok):
        frames = np.nonzero(path == 2 * k + 1)[0]
        if len(frames) == 0:
            return None
        spans.append((int(frames[0]), int(frames[-1]) + 1))
    return spans


def gop_scores(
    logits: np.ndarray, logp: np.ndarray, tok: int, span: tuple[int, int], blank: int
) -> dict[str, float]:
    seg_l = logits[span[0] : span[1]]
    seg_p = logp[span[0] : span[1]]
    others = seg_l.copy()
    others[:, [tok, blank]] = -np.inf
    competitor = others.max(axis=1)
    return {
        "posterior": float(seg_p[:, tok].mean()),
        "maxlogit": float(seg_l[:, tok].max()),
        "margin": float((seg_l[:, tok] - competitor).mean()),
        "peak_margin": float(seg_l[:, tok].max() - competitor.max()),
    }


def greedy(logits: np.ndarray, blank: int) -> list[int]:
    ids = logits.argmax(axis=1)
    out, prev = [], -1
    for i in ids:
        if i != prev and i != blank:
            out.append(int(i))
        prev = i
    return out


def edit_distance(a: list[int], b: list[int]) -> int:
    d = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(b) + 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
            prev, d[j] = d[j], cur
    return d[-1]


# ---- speechocean762 --------------------------------------------------------------------------


def speechocean(root: Path, n: int) -> list[dict[str, Any]]:
    """`n` adult test utterances, spread evenly over the test set (deterministic)."""
    scores = json.loads((root / "resource" / "scores.json").read_text("utf-8"))
    ages = {}
    for line in (root / "test" / "spk2age").read_text("utf-8").splitlines():
        spk, age = line.split()
        ages[spk] = int(age)
    wavs = {}
    for line in (root / "test" / "wav.scp").read_text("utf-8").splitlines():
        utt, path = line.split(maxsplit=1)
        wavs[utt] = root / path
    utt2spk = dict(
        line.split() for line in (root / "test" / "utt2spk").read_text("utf-8").splitlines()
    )
    adults = sorted(u for u in wavs if ages.get(utt2spk[u], 0) >= 16)
    step = max(1, len(adults) // n)
    picked = adults[::step][:n]
    out = []
    for utt in picked:
        phones, acc = [], []
        for w in scores[utt]["words"]:
            phones += w["phones"]
            acc += [float(a) for a in w["phones-accuracy"]]
        out.append({"utt": utt, "wav": wavs[utt], "phones": phones, "accuracy": acc})
    return out


# ---- one variant (child process) -------------------------------------------------------------


def _rss_peak(stop: threading.Event, box: list[int]) -> None:
    import psutil

    proc = psutil.Process()
    while not stop.is_set():
        box[0] = max(box[0], proc.memory_info().rss)
        time.sleep(0.05)


def run_variant(variant: str, cache: Path, n: int, session_wav: Path | None, out: Path) -> None:
    box = [0]
    stop = threading.Event()
    threading.Thread(target=_rss_peak, args=(stop, box), daemon=True).start()
    t0 = time.perf_counter()
    model = load_model(variant, cache)
    load_s = time.perf_counter() - t0
    utts = speechocean(cache / "speechocean762", n)
    audio_s = infer_s = 0.0
    dev_err = dev_len = unmapped = 0
    rows: list[dict[str, Any]] = []
    decoded: dict[int, int] = {}
    for u in utts:
        audio = read_wav(u["wav"])
        t = time.perf_counter()
        logits = model.logits(audio).astype(np.float64)
        infer_s += time.perf_counter() - t
        audio_s += len(audio) / 16000
        seq: list[int] = []
        owner: list[int] = []
        for k, ph in enumerate(u["phones"]):
            toks = phone_tokens(ph, model.vocab, model.drop_length, model.spelling)
            if toks is None:
                unmapped += 1
                continue
            seq += toks
            owner += [k] * len(toks)
        if not seq:
            continue
        hyp = greedy(logits, model.blank)
        for t in hyp:
            decoded[t] = decoded.get(t, 0) + 1
        dev_err += edit_distance(hyp, seq)
        dev_len += len(seq)
        logp = log_softmax(logits)
        spans = ctc_align(logp, seq, model.blank)
        if spans is None:
            continue
        per_phone: dict[int, list[dict[str, float]]] = {}
        for tok, span, k in zip(seq, spans, owner, strict=True):
            per_phone.setdefault(k, []).append(gop_scores(logits, logp, tok, span, model.blank))
        for k, gs in per_phone.items():
            rows.append(
                {
                    "utt": u["utt"],
                    "k": k,
                    "phone": u["phones"][k],
                    "accuracy": u["accuracy"][k],
                    **{m: float(np.mean([g[m] for g in gs])) for m in gs[0]},
                }
            )
    long = None
    if session_wav is not None:
        audio = read_wav(session_wav)[: 60 * 16000]
        t = time.perf_counter()
        model.logits(audio)
        seconds = round(time.perf_counter() - t, 2)
        long = {"audio_s": round(len(audio) / 16000, 1), "seconds": seconds}
    stop.set()
    time.sleep(0.1)
    inv = {v: k for k, v in model.vocab.items()}
    result = {
        "variant": variant,
        "name": model.name,
        "load_s": round(load_s, 2),
        "rtf": round(infer_s / audio_s, 3),
        "utterances": len(utts),
        "audio_s": round(audio_s, 1),
        "deviation_rate": round(dev_err / max(1, dev_len), 3),
        "unmapped_phones": unmapped,
        "peak_rss_mb": round(box[0] / 1e6),
        "long_answer": long,
        "top_decoded": [
            [inv.get(t, str(t)), c] for t, c in sorted(decoded.items(), key=lambda x: -x[1])[:40]
        ],
        "rows": rows,
    }
    out.write_text(json.dumps(result), "utf-8")


# ---- summary (parent) ------------------------------------------------------------------------


def auc(scores: np.ndarray, positive: np.ndarray) -> float:
    """P(score of an error < score of a correct phone): low GOP should mean error."""
    order = np.argsort(scores, kind="mergesort")
    ranks = np.empty(len(scores))
    ranks[order] = np.arange(1, len(scores) + 1)
    n_pos, n_neg = positive.sum(), (~positive).sum()
    if n_pos == 0 or n_neg == 0:
        return float("nan")
    return float(1 - (ranks[positive].sum() - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg))


def summarise(results: list[dict[str, Any]]) -> dict[str, Any]:
    table = []
    by_name = {r["name"]: r for r in results}
    for r in results:
        rows = r["rows"]
        acc = np.array([x["accuracy"] for x in rows])
        errors = acc < 1.0
        metrics = {}
        for m in ("posterior", "maxlogit", "margin", "peak_margin"):
            s = np.array([x[m] for x in rows])
            k = max(1, int(0.05 * len(s)))
            flagged = np.argsort(s)[:k]
            metrics[m] = {
                "pcc": round(float(np.corrcoef(s, acc)[0, 1]), 3),
                "auc_errors": round(auc(s, errors), 3),
                "precision_at_5pct": round(float(errors[flagged].mean()), 3),
            }
        agree = None
        if r["name"].endswith("INT8"):
            ref = by_name.get(r["name"].replace("INT8", "fp32"))
            if ref:
                a = {(x["utt"], x["k"]): x["margin"] for x in ref["rows"]}
                keys = [(x["utt"], x["k"]) for x in rows]
                pairs = [(a[k], x["margin"]) for k, x in zip(keys, rows, strict=True) if k in a]
                if pairs:
                    p = np.array(pairs)
                    agree = round(float(np.corrcoef(p[:, 0], p[:, 1])[0, 1]), 3)
        table.append(
            {
                "model": r["name"],
                "rtf": r["rtf"],
                "seconds_per_60s": r["long_answer"]["seconds"] if r["long_answer"] else None,
                "peak_rss_mb": r["peak_rss_mb"],
                "load_s": r["load_s"],
                "deviation_rate": r["deviation_rate"],
                "unmapped_phones": r["unmapped_phones"],
                "phones_scored": len(rows),
                "error_share": round(float(errors.mean()), 3),
                "int8_vs_fp32_margin_pcc": agree,
                "top_decoded": " ".join(f"{t}:{c}" for t, c in r["top_decoded"]),
                "gop": metrics,
            }
        )
    return {"models": table}


VARIANTS = [
    "wav2vec2-xlsr-53-espeak-cv-ft:fp32",
    "wav2vec2-xlsr-53-espeak-cv-ft:int8",
    "wav2vec2-lv-60-espeak-cv-ft:fp32",
    "wav2vec2-lv-60-espeak-cv-ft:int8",
    "zipa:fp32",
    "zipa:int8",
]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=Path, default=default_cache())
    ap.add_argument("--n", type=int, default=300)
    ap.add_argument("--session-wav", type=Path, default=None)
    ap.add_argument("--only", default=None, help="run one variant in this process")
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--variants", default=",".join(VARIANTS))
    args = ap.parse_args()
    if args.only:
        run_variant(args.only, args.cache, args.n, args.session_wav, args.out)
        return
    work = args.cache / "pa0"
    work.mkdir(parents=True, exist_ok=True)
    results = []
    for v in args.variants.split(","):
        out = work / (v.replace(":", "_") + ".json")
        cmd = [sys.executable, __file__, "--only", v, "--out", str(out), "--n", str(args.n)]
        cmd += ["--cache", str(args.cache)]
        if args.session_wav:
            cmd += ["--session-wav", str(args.session_wav)]
        t = time.perf_counter()
        subprocess.run(cmd, check=True, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        print(f"done {v} in {time.perf_counter() - t:.0f} s", flush=True)
        results.append(json.loads(out.read_text("utf-8")))
    summary = summarise(results)
    (work / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), "utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
