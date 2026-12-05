#!/usr/bin/env python3
"""Transcribe a TOEIC Speaking recording and compute fluency metrics (Cowork / code-execution only).

Usage:  python3 transcribe.py recording.m4a [--model small] [--expected-seconds 60]

Needs the `faster-whisper` package and a one-time model download (~150 MB for "small").
If the environment cannot install it or download the model, the script exits with code 2 and a
message — then fall back to the learner's own transcript (phone transcription or dictation).

Output: JSON with the verbatim-leaning transcript, duration, word count, words per minute,
articulation rate, pauses (silent gaps >= 0.25 s between words), longest pause, mean length of run,
and a filler count. Fillers from any ASR are a LOWER BOUND (Whisper tends to drop "um/uh" even
when prompted), so never penalize fillers; use WPM, pauses and the cut-off as the delivery evidence.
"""
import argparse
import json
import re
import sys

FILLERS = {"um", "uh", "er", "erm", "hmm", "mm", "mhm", "ah", "eh"}
PAUSE_MIN = 0.25  # seconds; standard silent-pause threshold in fluency research


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("audio")
    ap.add_argument("--model", default="small", help="tiny | base | small | medium (small is a good CPU default)")
    ap.add_argument("--expected-seconds", type=float, default=None, help="official response time, e.g. 60 for Q11")
    args = ap.parse_args()

    try:
        from faster_whisper import WhisperModel  # type: ignore
    except ImportError:
        print("faster-whisper is not installed. Try: pip install faster-whisper --break-system-packages\n"
              "If installation or the model download fails, ask the learner for a transcript instead.", file=sys.stderr)
        sys.exit(2)
    try:
        model = WhisperModel(args.model, device="cpu", compute_type="int8")
    except Exception as exc:  # model download blocked, etc.
        print(f"Could not load the Whisper model ({exc}). Ask the learner for a transcript instead.", file=sys.stderr)
        sys.exit(2)

    segments, info = model.transcribe(
        args.audio,
        language="en",
        word_timestamps=True,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 250},
        initial_prompt="Um, uh, so, like, I think... I mean, uh, let me see. Hmm, well, the, the reason is...",
        condition_on_previous_text=False,
    )
    words = []
    for seg in segments:
        for w in (seg.words or []):
            token = w.word.strip()
            if token:
                words.append({"w": token, "s": round(w.start, 2), "e": round(w.end, 2)})

    duration = float(getattr(info, "duration", 0.0) or (words[-1]["e"] if words else 0.0))
    transcript = " ".join(w["w"] for w in words)
    clean = [re.sub(r"[^a-z']", "", w["w"].lower()) for w in words]
    n_words = sum(1 for c in clean if c)
    fillers = sum(1 for c in clean if c in FILLERS)
    content_words = n_words - fillers

    pauses, runs, run = [], [], 0
    for prev, cur in zip(words, words[1:]):
        gap = cur["s"] - prev["e"]
        run += 1
        if gap >= PAUSE_MIN:
            pauses.append(round(gap, 2))
            runs.append(run)
            run = 0
    runs.append(run + 1 if words else 0)
    speaking_time = max(duration - sum(pauses), 0.01)
    lead_in = words[0]["s"] if words else 0.0

    result = {
        "transcript": transcript,
        "duration_s": round(duration, 1),
        "expected_s": args.expected_seconds,
        "lead_in_silence_s": round(lead_in, 2),
        "words": n_words,
        "content_words": content_words,
        "wpm": round(60 * n_words / duration, 1) if duration else None,
        "articulation_rate_wpm": round(60 * n_words / speaking_time, 1) if duration else None,
        "pauses_ge_0.25s": len(pauses),
        "pauses_ge_1s": sum(1 for p in pauses if p >= 1.0),
        "pause_total_s": round(sum(pauses), 1),
        "longest_pause_s": max(pauses) if pauses else 0.0,
        "mean_length_of_run_words": round(sum(runs) / len(runs), 1) if runs else 0,
        "fillers_lower_bound": fillers,
        "notes": [
            "B2 spontaneous speech ≈ 118 wpm (SD 22); C1 ≈ 142 wpm. Below ~90 wpm usually means long pauses or thin content.",
            "Mid-clause pauses and short runs signal low fluency; filler counts are unreliable and must not be penalized.",
            "ASR word errors on non-native speech are common: treat odd words as possible pronunciation clues, not grammar errors.",
        ],
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
