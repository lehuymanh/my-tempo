"""Measure pipeline time per stage and peak RAM on one recorded session (PLAN_PHASE_2 §0).

    uv run python scripts/bench_pipeline.py <session_id> [--model small] [--config copy.toml]

Writes evidence like `toeic-app analyze`. Needs the dev dependency psutil.
"""

from __future__ import annotations

import argparse
import os
import platform
import threading
import time
from pathlib import Path

import psutil

from toeic_grader.cli import ensure_utf8_stdio
from toeic_grader.config import load_config
from toeic_grader.pipeline.asr import resolve_threads
from toeic_grader.pipeline.audio_io import SAMPLE_RATE, load_wav
from toeic_grader.pipeline.evidence import StageTimer
from toeic_grader.pipeline.runner import Analyzer


def cpu_name() -> str:
    if platform.system() == "Windows":
        import winreg

        key = winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0"
        )
        return str(winreg.QueryValueEx(key, "ProcessorNameString")[0]).strip()
    return platform.processor() or platform.machine()


def main() -> None:
    ensure_utf8_stdio()
    ap = argparse.ArgumentParser()
    ap.add_argument("session_id")
    ap.add_argument("--model", default=None)
    ap.add_argument("--config", default=None, help="config.toml (e.g. one pointing at a copy)")
    args = ap.parse_args()
    cfg = load_config(Path(args.config) if args.config else None)
    if args.model:
        cfg = cfg.model_copy(update={"asr": cfg.asr.model_copy(update={"model": args.model})})
    proc = psutil.Process(os.getpid())
    peak = [proc.memory_info().rss]
    stop = threading.Event()

    def sample() -> None:
        while not stop.is_set():
            peak[0] = max(peak[0], proc.memory_info().rss)
            time.sleep(0.05)

    threading.Thread(target=sample, daemon=True).start()
    analyzer = Analyzer(cfg)
    qs = analyzer.recorded_questions(args.session_id)
    audio_s = (
        sum(
            len(load_wav(cfg.paths.data_dir / "sessions" / args.session_id / "audio" / f"q{q}.wav"))
            for q in qs
        )
        / SAMPLE_RATE
    )
    t0 = time.perf_counter()
    load_s = analyzer.engine.ensure_loaded() if analyzer.engine else 0.0
    totals = StageTimer()
    per_q = []
    for q in qs:
        timer = StageTimer()
        tq = time.perf_counter()
        analyzer.analyze(args.session_id, q, timer)
        per_q.append((q, time.perf_counter() - tq))
        for k, v in timer.times.items():
            totals.times[k] = totals.times.get(k, 0.0) + v
    total = time.perf_counter() - t0
    stop.set()
    vm = psutil.virtual_memory()
    print(
        f"CPU: {cpu_name()} ({psutil.cpu_count(logical=False)} nhân / {psutil.cpu_count()} luồng)"
    )
    print(
        f"RAM máy: {vm.total / 2**30:.1f} GB; Python {platform.python_version()}; "
        f"{platform.platform()}"
    )
    print(f"Model: {cfg.asr.model} {cfg.asr.compute_type}, cpu_threads={resolve_threads(cfg.asr)}")
    print(f"Audio: {len(qs)} câu, {audio_s:.1f} s")
    print(f"Nạp model: {load_s:.1f} s")
    for k, v in sorted(totals.times.items(), key=lambda kv: -kv[1]):
        print(f"  {k:<10} {v:7.1f} s")
    print("Từng câu: " + ", ".join(f"q{q} {s:.1f}s" for q, s in per_q))
    print(f"Tổng (kể cả nạp model): {total:.1f} s; hệ số thời gian thực {total / audio_s:.2f}")
    print(f"RAM đỉnh của tiến trình: {peak[0] / 2**20:.0f} MB")


if __name__ == "__main__":
    main()
