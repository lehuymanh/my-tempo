"""Tiny PyAV-generated clips for the import tests (cached per test run, never committed).

H.264/AAC clips are only needed to test .mkv -> .mp4 remuxing; they use the encoders of the
FFmpeg build bundled with PyAV, and the helper returns None when those are missing.
"""

from __future__ import annotations

import atexit
import shutil
import tempfile
import threading
from functools import cache
from pathlib import Path

FPS = 15
RATE = 48000
SIZE = (320, 180)

_tmp = Path(tempfile.mkdtemp(prefix="toeic-clips-"))
atexit.register(shutil.rmtree, _tmp, ignore_errors=True)


def write_clip(
    path: Path,
    *,
    fmt: str,
    vcodec: str | None,
    acodec: str | None,
    seconds: float = 12.0,
    size: tuple[int, int] = SIZE,
) -> None:
    import av
    import numpy as np

    with av.open(str(path), "w", format=fmt) as out:
        vs = aus = None
        if vcodec:
            vs = out.add_stream(vcodec, rate=FPS)
            vs.width, vs.height, vs.pix_fmt = size[0], size[1], "yuv420p"
            if vcodec == "libvpx-vp9":
                vs.options = {"deadline": "realtime", "cpu-used": "8", "g": "15"}
            elif vcodec == "libx264":
                vs.options = {"preset": "ultrafast"}
        if acodec:
            aus = out.add_stream(acodec, rate=RATE)
            aus.layout = "mono"
        n_frames = int(seconds * FPS)
        samples_per_frame = RATE // FPS
        sample_i = 0
        for i in range(n_frames):
            if vs is not None:
                img = np.zeros((size[1], size[0], 3), dtype=np.uint8)
                img[:, :, 2] = (i * 255 // max(1, n_frames)) % 256
                vf = av.VideoFrame.from_ndarray(img, format="rgb24")
                vf.pts = i
                for pkt in vs.encode(vf):
                    out.mux(pkt)
            if aus is not None:
                t = (sample_i + np.arange(samples_per_frame)) / RATE
                tone = (0.3 * np.sin(2 * np.pi * 440 * t)).astype(np.float32)
                af = av.AudioFrame.from_ndarray(tone.reshape(1, -1), format="flt", layout="mono")
                af.sample_rate = RATE
                af.pts = sample_i
                sample_i += samples_per_frame
                for pkt in aus.encode(af):
                    out.mux(pkt)
        for stream in (vs, aus):
            if stream is not None:
                for pkt in stream.encode(None):
                    out.mux(pkt)


@cache
def webm_clip() -> Path:
    path = _tmp / "clip.webm"
    write_clip(path, fmt="webm", vcodec="libvpx-vp9", acodec="libopus")
    return path


@cache
def vp9_video_only() -> Path:
    path = _tmp / "video-only.mp4"
    write_clip(path, fmt="mp4", vcodec="libvpx-vp9", acodec=None)
    return path


@cache
def opus_audio_only() -> Path:
    path = _tmp / "audio-only.mp4"
    write_clip(path, fmt="mp4", vcodec=None, acodec="libopus")
    return path


@cache
def vp9_mkv() -> Path:
    path = _tmp / "vp9.mkv"
    write_clip(path, fmt="matroska", vcodec="libvpx-vp9", acodec="libopus")
    return path


@cache
def h264_mkv() -> Path | None:
    path = _tmp / "h264.mkv"
    try:
        write_clip(path, fmt="matroska", vcodec="libx264", acodec="aac")
    except Exception:
        return None
    return path


def available_encoders() -> dict[str, bool]:
    from av.codec import codecs_available

    names = ("libx264", "aac", "libvpx-vp9", "libopus", "libx265")
    return {name: name in codecs_available for name in names}


class FakeYdlFactory:
    """Stands in for yt_dlp.YoutubeDL: copies generated clips and calls the progress hooks."""

    def __init__(self, *, fail_formats: tuple[str, ...] = (), meta: dict | None = None) -> None:
        from toeic_grader.exams import importer

        self.importer = importer
        # What YouTube says about the video before any download (duration, live_status):
        # passed to params["match_filter"] like yt-dlp does; a string reply skips the download.
        self.meta = dict(meta or {})
        self.downloaded = 0
        self.calls: list[dict] = []
        self.urls: list[str] = []
        self.gate: threading.Event | None = None  # when set, extract_info waits for it
        self.started = threading.Event()
        self.fail_formats = fail_formats

    def __call__(self, params: dict) -> _FakeYdl:
        self.calls.append(params)
        return _FakeYdl(self, params)


class _FakeYdl:
    def __init__(self, owner: FakeYdlFactory, params: dict) -> None:
        self.owner, self.params = owner, params

    def __enter__(self) -> _FakeYdl:
        return self

    def __exit__(self, *exc: object) -> None:
        return None

    def extract_info(self, url: str, download: bool = True) -> dict:
        owner, params = self.owner, self.params
        owner.urls.append(url)
        fmt = params["format"]
        if fmt in owner.fail_formats:
            raise RuntimeError("ERROR: Requested format is not available")
        src = {
            owner.importer.FORMAT_VIDEO_1080: vp9_video_only,
            owner.importer.FORMAT_VIDEO_720: vp9_video_only,
            owner.importer.FORMAT_AUDIO: opus_audio_only,
        }.get(fmt, webm_clip)()
        stem = params["outtmpl"]["default"].split(".")[0]
        out = Path(params["paths"]["home"]) / f"{stem}{src.suffix}"
        info = {"title": "Mẫu đề số 1: Đọc to", "id": "abcdefghijk", **owner.meta}
        match_filter = params.get("match_filter")
        if match_filter is not None and match_filter(info, incomplete=False) is not None:
            return info  # yt-dlp: "[download] <reason>", nothing downloaded
        owner.started.set()
        owner.downloaded += 1
        hooks = params["progress_hooks"]
        total = 3_000_000
        for step in range(1, 4):
            if step == 2 and owner.gate is not None:
                owner.gate.wait(10)
            for hook in hooks:
                hook(
                    {
                        "status": "downloading",
                        "downloaded_bytes": total * step // 3,
                        "total_bytes": total,
                    }
                )
        shutil.copyfile(src, out)
        for hook in hooks:
            hook({"status": "finished", "filename": str(out), "downloaded_bytes": total})
        return {
            "title": "Mẫu đề số 1: Đọc to",
            "id": "abcdefghijk",
            "requested_downloads": [{"filepath": str(out)}],
        }
