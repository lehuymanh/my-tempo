"""Builders for test data: WAV bytes, exam folders, test videos."""

from __future__ import annotations

import copy
import io
import json
import math
import shutil
import subprocess
import wave
from importlib import resources
from pathlib import Path
from typing import Any

SAMPLE_PACK = Path(str(resources.files("toeic_grader") / "sample_exams" / "mock-001"))


def wav_bytes(
    seconds: float,
    *,
    rate: int = 16000,
    channels: int = 1,
    freq: float | None = 440.0,
    amplitude: float = 0.3,
    tone_from: float = 0.0,
    tone_to: float | None = None,
    noise: float = 0.0,
) -> bytes:
    """Mono/stereo 16-bit WAV with an optional tone between tone_from and tone_to seconds."""
    n = round(seconds * rate)
    tone_to = seconds if tone_to is None else tone_to
    frames = bytearray()
    seed = 12345
    for i in range(n):
        t = i / rate
        value = 0.0
        if freq is not None and tone_from <= t < tone_to:
            value += amplitude * math.sin(2 * math.pi * freq * t)
        if noise:
            seed = (1103515245 * seed + 12345) & 0x7FFFFFFF
            value += noise * ((seed / 0x7FFFFFFF) * 2 - 1)
        sample = max(-32768, min(32767, int(value * 32767)))
        frames += sample.to_bytes(2, "little", signed=True) * channels
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(rate)
        wf.writeframes(bytes(frames))
    return buf.getvalue()


def copy_sample_pack(exams_dir: Path, name: str = "mock-001") -> Path:
    target = exams_dir / name
    shutil.copytree(SAMPLE_PACK, target)
    return target


def load_manifest(folder: Path) -> dict[str, Any]:
    return json.loads((folder / "manifest.json").read_text("utf-8"))


def write_manifest(folder: Path, data: dict[str, Any]) -> None:
    (folder / "manifest.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")


def short_pack(
    exams_dir: Path,
    name: str = "short",
    resp_s: float = 1.5,
    prep_s: float = 0.5,
    reading_s: float = 0.5,
) -> Path:
    """Sample pack with tiny timings, for fast end-to-end runs."""
    folder = copy_sample_pack(exams_dir, name)
    data = load_manifest(folder)
    data["test_id"] = name
    data["custom_timing"] = True
    data["info_reading_s"] = reading_s
    for item in data["items"]:
        item["prep_s"] = prep_s
        item["resp_s"] = resp_s
        if "question_text" in item:
            item["question_text"] = "Short question?"
    write_manifest(folder, data)
    return folder


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None and shutil.which("ffprobe") is not None


# Video layout per question: prompt (blue, 440 Hz), sample answer (red, 880 Hz),
# teacher review (green, 660 Hz); each SEG_S long.
SEG_S = 1.0
COLOURS = (((0, 0, 255), 440), ((255, 0, 0), 880), ((0, 128, 0), 660))


def _make_test_video_pyav(path: Path) -> None:
    """Same layout as the ffmpeg version: 11 x (blue 440 Hz, red 880 Hz, green 660 Hz)."""
    import av
    import numpy as np

    fps, rate, size = 30, 48000, (320, 180)
    with av.open(str(path), "w", format="webm") as out:
        vs = out.add_stream("libvpx-vp9", rate=fps)
        vs.width, vs.height, vs.pix_fmt = size[0], size[1], "yuv420p"
        vs.options = {"deadline": "realtime", "cpu-used": "8", "g": "15"}
        aus = out.add_stream("libopus", rate=rate)
        aus.layout = "mono"
        frame_i = 0
        sample_i = 0
        for _ in range(11):
            for rgb, freq in COLOURS:
                img = np.zeros((size[1], size[0], 3), dtype=np.uint8)
                img[:, :] = rgb
                for _ in range(int(SEG_S * fps)):
                    vf = av.VideoFrame.from_ndarray(img, format="rgb24")
                    vf.pts = frame_i
                    frame_i += 1
                    for pkt in vs.encode(vf):
                        out.mux(pkt)
                n = int(SEG_S * rate)
                t = (sample_i + np.arange(n)) / rate
                tone = (0.3 * np.sin(2 * np.pi * freq * t)).astype(np.float32)
                for off in range(0, n, 960):
                    chunk = tone[off : off + 960]
                    af = av.AudioFrame.from_ndarray(
                        chunk.reshape(1, -1), format="flt", layout="mono"
                    )
                    af.sample_rate = rate
                    af.pts = sample_i + off
                    for pkt in aus.encode(af):
                        out.mux(pkt)
                sample_i += n
        for pkt in vs.encode(None):
            out.mux(pkt)
        for pkt in aus.encode(None):
            out.mux(pkt)


def make_test_video(path: Path) -> None:
    """WebM (VP9/Opus): Playwright's Chromium has no H.264, real Chrome/Edge play both.

    Uses the ffmpeg command when installed, otherwise PyAV (bundled with faster-whisper).
    """
    if shutil.which("ffmpeg") is None:
        _make_test_video_pyav(path)
        return
    parts = []
    for colour, freq in (("blue", 440), ("red", 880), ("green", 660)):
        parts.append((colour, freq))
    inputs: list[str] = []
    filters = []
    idx = 0
    for _ in range(11):
        for colour, freq in parts:
            inputs += ["-f", "lavfi", "-i", f"color=c={colour}:s=320x180:r=30:d={SEG_S}"]
            inputs += ["-f", "lavfi", "-i", f"sine=frequency={freq}:duration={SEG_S}"]
            filters.append(f"[{idx}:v][{idx + 1}:a]")
            idx += 2
    n = len(filters)
    filter_complex = "".join(filters) + f"concat=n={n}:v=1:a=1[v][a]"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            *inputs,
            "-filter_complex",
            filter_complex,
            "-map",
            "[v]",
            "-map",
            "[a]",
            "-c:v",
            "libvpx-vp9",
            "-b:v",
            "200k",
            "-g",
            "15",
            "-deadline",
            "realtime",
            "-c:a",
            "libopus",
            str(path),
        ],
        check=True,
        timeout=180,
    )


def video_timing(video_name: str, resp_s: float = 1.5, prep_s: float = 0) -> dict[str, Any]:
    from toeic_grader.exams.timings import STANDARD

    items = []
    for q in range(1, 12):
        base = (q - 1) * 3 * SEG_S
        items.append(
            {
                "q": q,
                "task": STANDARD[q].task,
                "play": [[base, base + SEG_S]],
                "prep_s": prep_s,
                "resp_s": resp_s,
                "sample_answer": [[base + SEG_S, base + 2 * SEG_S]],
                "teacher_review": [[base + 2 * SEG_S, base + 3 * SEG_S]],
            }
        )
    return {"video": video_name, "title": "Video thử", "custom_timing": True, "items": items}


def standard_timing(video_name: str) -> dict[str, Any]:
    from toeic_grader.exams.timings import STANDARD

    data = video_timing(video_name)
    data.pop("custom_timing")
    for item in data["items"]:
        item["resp_s"] = STANDARD[item["q"]].resp_s
        item["prep_s"] = 0
    return copy.deepcopy(data)


def fake_transcriber(
    text: str = "I think the answer is yes.", unsure: frozenset[str] = frozenset()
) -> Any:
    """Stand-in for faster-whisper: one word every 0.4 s from t = 0.5 s.

    Words listed in `unsure` get probability 0.2, the others 0.9.
    """
    from toeic_grader.pipeline.asr import AsrResult

    def run(audio: Any) -> AsrResult:
        words = [
            {
                "w": w,
                "start": 0.5 + 0.4 * i,
                "end": 0.85 + 0.4 * i,
                "p": 0.2 if w in unsure else 0.9,
            }
            for i, w in enumerate(text.split())
        ]
        return AsrResult(
            "en",
            0.99,
            text,
            words,
            [
                {
                    "start": 0.5,
                    "end": words[-1]["end"],
                    "avg_logprob": -0.2,
                    "no_speech_prob": 0.01,
                    "compression_ratio": 1.2,
                }
            ],
        )

    return run
