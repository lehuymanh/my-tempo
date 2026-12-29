"""Import sample-exam videos: upload or YouTube.

Everything lands in the user's exams folder as `<exams_dir>/<slug>/<slug>.<ext>` plus a
`source.json`; nothing goes into the repository. PyAV (bundled with faster-whisper) is used to
probe the file and to copy streams between containers. Streams are never re-encoded: the only
encoder the app could use for that (libx264) is GPL, so unsupported codecs are rejected instead.

yt-dlp is optional (`uv sync --extra youtube`) and imported lazily. Option names below were
checked against the installed yt-dlp 2026.11.23 (`yt_dlp/YoutubeDL.py` docstring):
  format, outtmpl, paths['home'], progress_hooks (dict: status, downloaded_bytes, total_bytes,
  total_bytes_estimate), noplaylist, playlist_items (browser cookies are never read),
  js_runtimes={"deno": {"path": ...}} (EJS challenge solver; yt-dlp-ejs is installed with the
  extra, so no remote_components are needed), logger, quiet, noprogress, retries,
  socket_timeout, overwrites, restrictfilenames; cancel by raising
  `yt_dlp.utils.DownloadCancelled` from a progress hook.
"""

from __future__ import annotations

import heapq
import importlib.metadata
import importlib.util
import json
import logging
import os
import queue
import re
import shutil
import sys
import threading
import unicodedata
import uuid
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

from toeic_grader.exams.common import ExamError
from toeic_grader.exams.timing import SOURCE_NAME, VIDEO_SUFFIXES

log = logging.getLogger(__name__)

INCOMING_DIR = ".incoming"
MIN_DURATION_S = 10.0
SHORT_WARN_S = 300.0
LOW_HEIGHT = 480
# Browsers (Chrome/Edge) play these; HEVC is unreliable and cannot be transcoded without GPL code.
BROWSER_VIDEO_CODECS = frozenset({"h264", "vp8", "vp9", "av1"})
BROWSER_AUDIO_CODECS = frozenset({"aac", "mp3", "opus", "vorbis"})
# Containers kept as they are, and containers that are remuxed to .mp4 (stream copy).
KEEP_SUFFIXES = frozenset(VIDEO_SUFFIXES)
REMUX_SUFFIXES = frozenset({".mov", ".mkv"})
UPLOAD_SUFFIXES = KEEP_SUFFIXES | REMUX_SUFFIXES
REMUX_VIDEO = frozenset({"h264"})
REMUX_AUDIO = frozenset({"aac", "mp3"})
YOUTUBE_HOSTS = frozenset({"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"})
YOUTUBE_ID = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
_BARE_ID = re.compile(r"^[A-Za-z0-9_-]{11}$")
WINDOWS_RESERVED = frozenset(
    {
        "con",
        "prn",
        "aux",
        "nul",
        *(f"com{i}" for i in range(1, 10)),
        *(f"lpt{i}" for i in range(1, 10)),
    }
)
# Updater (tools/lib/youtube-setup.mjs): uv sync --no-dev --extra youtube
# --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs.
# Progressive 360p (format 18) is largely gone on YouTube; fetch H.264/mp4 video + audio and remux.
QUALITIES = ("720", "1080")
# Values from older pages and MCP clients.
LEGACY_QUALITY = {"fast": "720", "best": "1080"}


def video_format(height: int) -> str:
    return f"bv[ext=mp4][vcodec^=avc1][height<={height}]/bv[ext=mp4][height<={height}]"


FORMAT_VIDEO_720 = video_format(720)
FORMAT_VIDEO_1080 = video_format(1080)
FORMAT_AUDIO = "ba[ext=m4a]/ba"


def normalize_quality(quality: str) -> str:
    """Return "720" or "1080"; the old "fast" and "best" map to them, anything else is 720."""
    q = LEGACY_QUALITY.get(str(quality), str(quality))
    return q if q in QUALITIES else "720"


MAX_JOBS_KEPT = 50


class ImportRejected(Exception):
    """The video cannot be imported; the message is Vietnamese and safe to show."""


@dataclass(frozen=True)
class ProbeInfo:
    duration_s: float
    video_codec: str
    audio_codec: str | None
    width: int
    height: int
    warnings: tuple[str, ...] = ()


@dataclass(frozen=True)
class ImportResult:
    exam_id: str
    title: str
    folder: Path
    video: Path
    probe: ProbeInfo
    warnings: tuple[str, ...] = ()


# --- naming ---------------------------------------------------------------------------------


def safe_slug(title: str, max_len: int = 60) -> str:
    """ASCII lowercase [a-z0-9-] slug; Vietnamese diacritics are stripped."""
    text = title.replace("đ", "d").replace("Đ", "D")
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:max_len].strip("-")
    if not slug:
        return "video"
    return f"{slug}-video" if slug in WINDOWS_RESERVED else slug


def unique_folder(exams_dir: Path, slug: str) -> Path:
    """Create and return `<exams_dir>/<slug>`, or `<slug>-2`, `-3`... when taken."""
    exams_dir.mkdir(parents=True, exist_ok=True)
    n = 1
    while True:
        folder = exams_dir / (slug if n == 1 else f"{slug}-{n}")
        try:
            folder.mkdir()  # atomic: fails when it exists
        except FileExistsError:
            n += 1
            continue
        return folder


def clean_upload_name(filename: str) -> tuple[str, str]:
    """(title, suffix) from a client-supplied name: path parts, control characters and
    unsupported extensions are dropped. Raises ImportRejected for an unsupported extension."""
    base = filename.replace("\\", "/").rsplit("/", 1)[-1]
    base = "".join(ch for ch in base if ch.isprintable()).strip()
    stem, dot, ext = base.rpartition(".")
    suffix = f".{ext.lower()}" if dot else ""
    if suffix not in UPLOAD_SUFFIXES:
        raise ImportRejected("Chỉ nhận file video .mp4, .m4v, .webm, .mov hoặc .mkv")
    title = re.sub(r"\s+", " ", stem).strip(" .")[:100] or "video"
    return title, suffix


# --- probing and stream copy ----------------------------------------------------------------


_CODEC_ALIASES = {
    "libvpx": "vp8",
    "libvpx-vp9": "vp9",
    "libdav1d": "av1",
    "libaom-av1": "av1",
    "av1_cuvid": "av1",
    "libopus": "opus",
    "libvorbis": "vorbis",
    "mp3float": "mp3",
    "libmp3lame": "mp3",
    "hevc": "hevc",
}


def _codec_name(stream: Any) -> str:
    name = str(stream.codec_context.name)
    return _CODEC_ALIASES.get(name, name)


def too_long_message(duration_s: float, max_minutes: float, note: str | None = None) -> str:
    """Plain words for a video over the length limit: its length, the limit and what to do."""
    if note is None:
        note = "Một đề Speaking chỉ dài khoảng 20 phút. "
    return (
        f"Video dài {duration_s / 60:.0f} phút, vượt giới hạn {max_minutes:g} phút. {note}"
        "Hãy chọn video chỉ có một đề, hoặc cắt video cho ngắn lại rồi thêm bằng cách chọn tệp."
    )


NEAR_END_S = 3.0  # how far before the end the cut-off check starts reading
CUT_OFF_TOLERANCE_S = 5.0  # sound may end a little before the picture without the file being cut


def _decoded_until(container: Any, audio: Any, duration: float) -> float:
    """How far (seconds) the sound can be decoded when reading the last seconds of the file.

    A file copied only in part keeps the full length in its header, but its data stops early; so
    the last decodable sound is far before the length the container claims. 0 when nothing near
    the end can be read."""
    import av

    reached = 0.0
    try:
        container.seek(int(max(0.0, duration - NEAR_END_S) * av.time_base))
        for packet in container.demux(audio):
            for frame in packet.decode():
                if frame.time is not None and frame.sample_rate:
                    reached = max(reached, float(frame.time) + frame.samples / frame.sample_rate)
    except (av.FFmpegError, OSError, ValueError):
        pass  # a damaged tail: what was read until then is what counts
    return reached


def cut_off_warning(duration: float, reached: float) -> str:
    return (
        f"Video có vẻ bị thiếu phần cuối: tệp ghi dài {duration / 60:.1f} phút nhưng chỉ đọc được "
        f"tới phút {reached / 60:.1f}. Có thể tệp chép chưa xong. Nên chép lại video rồi thêm lại"
    )


def probe_video(path: Path, max_minutes: float = 60.0) -> ProbeInfo:
    """Check that `path` is a playable video with sound. Raises ImportRejected otherwise."""
    import av

    try:
        with av.open(str(path)) as container:
            if not container.streams.video:
                raise ImportRejected("File không có hình ảnh, không phải video")
            if not container.streams.audio:
                raise ImportRejected("Video không có tiếng, không dùng được để luyện nói")
            vs = container.streams.video[0]
            aus = container.streams.audio[0]
            duration: float | None = None
            if container.duration:
                duration = container.duration / av.time_base
            elif vs.duration and vs.time_base:
                duration = float(vs.duration * vs.time_base)
            vcodec, acodec = _codec_name(vs), _codec_name(aus)
            width, height = int(vs.codec_context.width), int(vs.codec_context.height)
            reached = (
                _decoded_until(container, aus, duration)
                if duration and duration >= MIN_DURATION_S
                else None
            )
    except ImportRejected:
        raise
    except Exception as exc:
        raise ImportRejected("File này không phải video hợp lệ hoặc bị hỏng") from exc

    if duration is None or duration <= 0:
        raise ImportRejected("Không đọc được độ dài của video")
    if duration < MIN_DURATION_S:
        raise ImportRejected(f"Video quá ngắn ({duration:.0f} giây), cần ít nhất 10 giây")
    if duration > max_minutes * 60:
        raise ImportRejected(too_long_message(duration, max_minutes))
    if vcodec not in BROWSER_VIDEO_CODECS:
        raise ImportRejected(
            f"Video dùng codec hình {vcodec.upper()}, trình duyệt không phát ổn định. "
            "Hãy dùng bản H.264, VP9 hoặc AV1 (app không chuyển mã để tránh phần mềm GPL)"
        )
    if acodec not in BROWSER_AUDIO_CODECS:
        raise ImportRejected(
            f"Video dùng codec tiếng {acodec.upper()}, trình duyệt không phát ổn định. "
            "Hãy dùng bản AAC, MP3, Opus hoặc Vorbis"
        )
    warnings: list[str] = []
    if duration < SHORT_WARN_S:
        warnings.append(
            f"Video chỉ dài {duration / 60:.1f} phút, ngắn hơn một đề đầy đủ (khoảng 20 phút)"
        )
    if height < LOW_HEIGHT:
        warnings.append(f"Độ phân giải thấp ({height}p): chữ tài liệu câu 8 có thể khó đọc")
    if reached is not None and reached < duration - CUT_OFF_TOLERANCE_S:
        warnings.append(cut_off_warning(duration, reached))
    return ProbeInfo(duration, vcodec, acodec, width, height, tuple(warnings))


def _timed_packets(container: Any, stream: Any, index: int) -> Iterator[tuple[float, int, Any]]:
    for packet in container.demux(stream):
        if packet.dts is None or packet.size == 0:
            continue
        yield float(packet.dts * stream.time_base), index, packet


def _copy_streams(sources: list[tuple[Path, str]], out_path: Path) -> None:
    """Stream-copy one stream of each kind ("video"/"audio"/"both") into an mp4."""
    import av

    containers = [av.open(str(path)) for path, _ in sources]
    try:
        with av.open(str(out_path), "w", format="mp4", options={"movflags": "+faststart"}) as out:
            feeds = []
            for container, (_, kinds) in zip(containers, sources, strict=True):
                for kind in ("video", "audio"):
                    if kinds not in (kind, "both"):
                        continue
                    streams = getattr(container.streams, kind)
                    if not streams:
                        raise ImportRejected(f"Thiếu luồng {kind} để ghép")
                    src = streams[0]
                    dst = out.add_stream_from_template(src)
                    feeds.append((container, src, dst))
            merged = heapq.merge(
                *(_timed_packets(c, s, i) for i, (c, s, _) in enumerate(feeds)),
                key=lambda item: (item[0], item[1]),
            )
            for _, index, packet in merged:
                packet.stream = feeds[index][2]
                out.mux(packet)
    finally:
        for container in containers:
            container.close()


def remux_av(video_path: Path, audio_path: Path, out_path: Path) -> None:
    """Merge a video-only and an audio-only file into one mp4 without re-encoding."""
    _copy_streams([(video_path, "video"), (audio_path, "audio")], out_path)


def remux_to_mp4(src: Path, out_path: Path) -> None:
    """Rewrap .mov/.mkv as .mp4 without re-encoding."""
    _copy_streams([(src, "both")], out_path)


# --- storing the video ----------------------------------------------------------------------


def _now_iso() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _pkg_version(name: str) -> str | None:
    try:
        return importlib.metadata.version(name)
    except importlib.metadata.PackageNotFoundError:
        return None


def tool_versions() -> dict[str, str]:
    import av

    versions = {"pyav": str(av.__version__)}
    for pkg in ("yt-dlp", "yt-dlp-ejs", "deno"):
        found = _pkg_version(pkg)
        if found:
            versions[pkg] = found
    return versions


def finalize_video(
    exams_dir: Path,
    src: Path,
    *,
    title: str,
    suffix: str,
    source: dict[str, Any],
    max_minutes: float,
) -> ImportResult:
    """Validate `src`, move it to `<exams_dir>/<slug>/<slug>.<ext>` and write source.json.

    Consumes `src` (it is removed on success and on rejection). `suffix` is the container the
    client claimed (".mp4", ".mkv", ...); the content is what gets checked.
    """
    remuxed: Path | None = None
    folder: Path | None = None
    try:
        probe = probe_video(src, max_minutes)
        final_suffix = suffix
        move_from = src
        if suffix in REMUX_SUFFIXES:
            if probe.video_codec not in REMUX_VIDEO or probe.audio_codec not in REMUX_AUDIO:
                raise ImportRejected(
                    f"File {suffix} dùng codec {probe.video_codec.upper()} + "
                    f"{str(probe.audio_codec).upper()}; chỉ ghép lại được khi là H.264 + AAC/MP3. "
                    "Hãy xuất sang .mp4 trước khi thêm"
                )
            remuxed = src.with_name(src.name + ".mp4.part")
            remux_to_mp4(src, remuxed)
            move_from, final_suffix = remuxed, ".mp4"
        elif suffix not in KEEP_SUFFIXES:
            raise ImportRejected("Định dạng file không được hỗ trợ")
        slug = safe_slug(title)
        folder = unique_folder(exams_dir, slug)
        target = folder / f"{folder.name}{final_suffix}"
        os.replace(move_from, target)
        (folder / SOURCE_NAME).write_text(
            json.dumps(
                {
                    "title": title,
                    **source,
                    "imported_at": _now_iso(),
                    "tool_versions": tool_versions(),
                },
                ensure_ascii=False,
                indent=2,
            ),
            "utf-8",
        )
        return ImportResult(
            f"video:{folder.name}/{target.name}",
            title,
            folder,
            target,
            probe,
            probe.warnings,
        )
    except BaseException:
        if folder is not None:
            shutil.rmtree(folder, ignore_errors=True)
        raise
    finally:
        for leftover in (src, remuxed):
            if leftover is not None:
                leftover.unlink(missing_ok=True)


def clean_incoming(exams_dir: Path) -> None:
    """Remove stale partial uploads/downloads (called at startup)."""
    incoming = exams_dir / INCOMING_DIR
    if not incoming.is_dir():
        return
    for item in incoming.iterdir():
        try:
            if item.is_dir():
                shutil.rmtree(item, ignore_errors=True)
            else:
                item.unlink()
        except OSError:  # pragma: no cover - best effort
            log.warning("could not remove stale file %s", item.name)


# --- YouTube --------------------------------------------------------------------------------


@dataclass(frozen=True)
class YoutubeStatus:
    available: bool
    yt_dlp_version: str | None
    js_runtime: str | None
    message: str | None


def find_js_runtime() -> str | None:
    """Path of a `deno` executable: next to this Python (pip `deno` package) or on PATH.

    In a venv the binary sits beside python.exe (Scripts/). In the installed app Python is a
    plain interpreter folder, so the pip package puts it in <prefix>/Scripts instead.
    """
    name = "deno.exe" if sys.platform == "win32" else "deno"
    for folder in (Path(sys.executable).parent, Path(sys.prefix) / "Scripts"):
        if (folder / name).is_file():
            return str(folder / name)
    return shutil.which("deno")


def solver_mismatch() -> tuple[str, str] | None:
    """(installed, wanted) yt-dlp-ejs versions when they differ, else None.

    Each yt-dlp release accepts one challenge-solver version; with another one YouTube hides
    formats and downloads fail at random (2.6.0 shipped yt-dlp 2026.12.6 with yt-dlp-ejs 0.8.0).
    An update keeps engine/.venv, so a machine updated from 2.6.0 still has the old pair until
    the learner runs the updater.
    """
    try:
        from yt_dlp.extractor.youtube.jsc._builtin.vendor import _info
    except Exception:  # an older or newer yt-dlp without this module: nothing to compare
        return None
    want = getattr(_info, "VERSION", None)
    have = _pkg_version("yt-dlp-ejs")
    if isinstance(want, str) and have and have != want:
        return have, want
    return None


def youtube_status(enabled: bool = True) -> YoutubeStatus:
    if not enabled:
        return YoutubeStatus(
            False, None, None, "Nhập từ YouTube đã bị tắt (youtube_enabled = false trong [import])"
        )
    try:
        has_module = importlib.util.find_spec("yt_dlp") is not None
    except (ImportError, ValueError):
        has_module = False
    if not has_module:
        return YoutubeStatus(
            False,
            None,
            None,
            "Chưa cài trình tải YouTube. Bấm Cài trình tải YouTube (cần mạng, khoảng 60 MB) rồi "
            "thử lại",
        )
    version = _pkg_version("yt-dlp")
    mismatch = solver_mismatch()
    if mismatch is not None:
        have, want = mismatch
        return YoutubeStatus(
            False,
            version,
            None,
            f"Trình tải YouTube cần cập nhật (bộ giải mã của YouTube đang là bản {have}, bản "
            f"yt-dlp này cần {want}). Bấm Cập nhật trình tải YouTube (cần mạng) rồi thử lại",
        )
    runtime = find_js_runtime()
    if runtime is None:
        return YoutubeStatus(
            False,
            version,
            None,
            "Thiếu trình chạy JavaScript (deno) mà YouTube yêu cầu. Bấm Cài trình tải YouTube "
            "để cài lại",
        )
    return YoutubeStatus(True, version, runtime, None)


def parse_youtube_url(url: str) -> str:
    """Return a canonical single-video URL, dropping playlist parameters.

    Raises ImportRejected unless the host is YouTube and the link points at one video.
    """
    text = url.strip()
    if _BARE_ID.match(text):  # only the 11 characters of the video
        return f"https://www.youtube.com/watch?v={text}"
    if "://" not in text and not text.startswith("//"):
        text = f"https://{text}"  # "youtube.com/watch?v=…" without the scheme
    try:
        parts = urlparse(text)
        host = (parts.hostname or "").lower()
    except ValueError as exc:
        raise ImportRejected("Link không hợp lệ") from exc
    if parts.scheme not in ("http", "https") or host not in YOUTUBE_HOSTS:
        raise ImportRejected("Chỉ nhận link YouTube (youtube.com hoặc youtu.be)")
    segments = [s for s in parts.path.split("/") if s]
    video_id: str | None = None
    if host == "youtu.be":
        video_id = segments[0] if segments else None
    elif segments[:1] == ["watch"]:
        video_id = (parse_qs(parts.query).get("v") or [None])[0]
    elif segments[:1] in (["shorts"], ["live"], ["embed"]) and len(segments) > 1:
        video_id = segments[1]
    if not video_id or not YOUTUBE_ID.match(video_id):
        raise ImportRejected("Link phải trỏ tới một video cụ thể (không nhận playlist hay kênh)")
    return f"https://www.youtube.com/watch?v={video_id}"


ProgressFn = Callable[[str, float | None, int | None, int | None], None]


class JobCancelled(Exception):
    pass


@dataclass
class DownloadResult:
    path: Path
    title: str
    video_id: str | None
    warnings: list[str] = field(default_factory=list)


UPDATE_ADVICE = (
    "Có thể YouTube vừa đổi cách phát video nên trình tải đã cũ: bấm Cập nhật trình tải YouTube "
    "rồi thử lại"
)


_NO_NETWORK_RE = re.compile(
    r"getaddrinfo|name resolution|name or service not known|failed to resolve|nodename nor servname"
    r"|connection refused|connection reset|connection aborted|remote end closed"
    r"|network is unreachable|no route to host|unable to connect to proxy|cannot connect to proxy"
    r"|tunnel connection failed|timed out|timeout|errno 11001|errno 10051|errno 10061"
)


# yt-dlp's words when the uploader does not open a video in this country: "The uploader has not
# made this video available in your country", "This video is not available from your location
# due to geo restriction" (its GeoRestrictedError), and the older "not available in your country".
_GEO_RE = re.compile(
    r"available in your country|available from your location|in your country"
    r"|geo[- ]?(?:restrict|block)|blocked it in your"
)


def explain_youtube_error(message: str) -> tuple[str, str]:
    """Vietnamese explanation of a yt-dlp error and its kind; never echoes the raw text.

    Kinds: login (age limit, bot check, private), network (no Internet), geo, unavailable,
    rate_limit, format, update (anything else: usually a yt-dlp that YouTube has outdated). The
    app never reads browser cookies, so a video that needs signing in cannot be imported.
    """
    low = message.lower()
    login = "Video này cần đăng nhập YouTube mới xem được; Nhịp chỉ tải video công khai"
    if "confirm your age" in low or "age-restricted" in low or "age restricted" in low:
        return f"Video giới hạn độ tuổi. {login}", "login"
    # Private videos also say "Sign in if you've been granted access": check before the bot check.
    if "private video" in low or "members-only" in low or "members only" in low:
        return f"Video riêng tư hoặc chỉ dành cho hội viên. {login}", "login"
    if "not a bot" in low:
        return (
            "YouTube đang yêu cầu xác nhận không phải bot. Đợi một lúc rồi thử lại, hoặc chọn "
            "video khác",
            "login",
        )
    if "sign in" in low:
        return login, "login"
    if _NO_NETWORK_RE.search(low):
        return "Không kết nối được tới YouTube. Kiểm tra Internet rồi thử lại", "network"
    if _GEO_RE.search(low):
        return (
            "Chủ video không mở video này cho Việt Nam nên không tải được. Hãy chọn một video khác",
            "geo",
        )
    if "unavailable" in low or "removed" in low or "does not exist" in low:
        return "Video không còn xem được (đã xoá hoặc không công khai)", "unavailable"
    if "http error 429" in low or "too many requests" in low:
        return "YouTube đang giới hạn tốc độ truy cập, hãy đợi vài phút rồi thử lại", "rate_limit"
    if "requested format" in low or "format is not available" in low:
        return "YouTube không cấp định dạng phù hợp. Thử chất lượng khác", "format"
    return f"Tải từ YouTube không được. {UPDATE_ADVICE}", "update"


def _quiet_logger() -> Any:
    class _Quiet:
        def debug(self, msg: str) -> None:
            pass

        def warning(self, msg: str) -> None:
            pass

        def error(self, msg: str) -> None:
            log.warning("yt-dlp error (details hidden)")

    return _Quiet()


def _real_factory(params: dict[str, Any]) -> Any:
    import yt_dlp

    return yt_dlp.YoutubeDL(params)


YdlFactory = Callable[[dict[str, Any]], Any]


def download_youtube(
    url: str,
    dest_dir: Path,
    quality: str,
    on_progress: ProgressFn,
    cancel_event: threading.Event,
    ydl_factory: YdlFactory | None = None,
    max_minutes: float | None = None,
) -> DownloadResult:
    """Download one video into `dest_dir` at "720" or "1080"; 1080 falls back to 720 with a warning.

    Links that are too long (over `max_minutes`) or still live are refused from YouTube's own
    metadata through yt-dlp's `match_filter`, before anything is downloaded.

    `ydl_factory(params)` must return a context manager with `extract_info(url, download=True)`;
    the default builds a `yt_dlp.YoutubeDL`. Browser cookies are never read or passed to yt-dlp.
    """
    url = parse_youtube_url(url)
    factory = ydl_factory or _real_factory
    dest_dir.mkdir(parents=True, exist_ok=True)
    warnings: list[str] = []
    refused: list[str] = []

    def gate(info: dict[str, Any], *, incomplete: bool = False) -> str | None:
        """yt-dlp match_filter: a string skips the download (recorded, then raised below)."""
        if incomplete:
            return None
        reason = refuse_before_download(info, max_minutes)
        if reason:
            refused.append(reason)
        return reason

    def run(fmt: str, stem: str, lo: float, hi: float) -> tuple[Path, str, str | None]:
        def hook(d: dict[str, Any]) -> None:
            if cancel_event.is_set():
                _raise_cancelled()
            if d.get("status") != "downloading":
                return
            done = d.get("downloaded_bytes")
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            frac: float | None = None
            if done is not None and total:
                frac = lo + (hi - lo) * min(1.0, done / total)
            on_progress("downloading", frac, done, total)

        params: dict[str, Any] = {
            "ignoreconfig": True,
            "format": fmt,
            "outtmpl": {"default": f"{stem}.%(ext)s"},
            "paths": {"home": str(dest_dir)},
            "progress_hooks": [hook],
            "match_filter": gate,
            "noplaylist": True,
            "playlist_items": "1",
            "quiet": True,
            "no_warnings": True,
            "noprogress": True,
            "logger": _quiet_logger(),
            "retries": 3,
            "socket_timeout": 30,
            "overwrites": True,
            "restrictfilenames": True,
        }
        runtime = find_js_runtime()
        if runtime:
            params["js_runtimes"] = {"deno": {"path": runtime}}
        try:
            with factory(params) as ydl:
                info = ydl.extract_info(url, download=True)
        except BaseException as exc:
            if cancel_event.is_set():
                raise JobCancelled from exc
            raise
        if cancel_event.is_set():
            raise JobCancelled
        if refused:
            raise ImportRejected(refused[0])
        downloads = (info or {}).get("requested_downloads") or []
        path = Path(downloads[0]["filepath"]) if downloads else None
        if path is None or not path.is_file():
            matches = sorted(dest_dir.glob(f"{stem}.*"))
            path = matches[0] if matches else None
        if path is None:
            raise RuntimeError("yt-dlp finished without a file")
        return path, str((info or {}).get("title") or ""), (info or {}).get("id")

    heights = (1080, 720) if normalize_quality(quality) == "1080" else (720,)
    for n, height in enumerate(heights):
        try:
            vpath, title, video_id = run(video_format(height), "video", 0.0, 0.9)
            apath, _, _ = run(FORMAT_AUDIO, "audio", 0.9, 1.0)
            on_progress("merging", None, None, None)
            final = dest_dir / "merged.mp4"
            remux_av(vpath, apath, final)
            vpath.unlink(missing_ok=True)
            apath.unlink(missing_ok=True)
            return DownloadResult(final, title, video_id, warnings)
        except (JobCancelled, ImportRejected):
            raise
        except Exception as exc:
            if cancel_event.is_set():
                raise JobCancelled from exc
            if n == len(heights) - 1:
                raise
            log.info("%sp failed (%s), falling back to 720p", height, type(exc).__name__)
            for leftover in dest_dir.iterdir():
                leftover.unlink(missing_ok=True)
            warnings.append("Không tải được bản 1080p, đã dùng bản 720p")
    raise RuntimeError("no quality to download")  # unreachable: heights is never empty


def refuse_before_download(info: dict[str, Any], max_minutes: float | None) -> str | None:
    """Why a video must not be downloaded, from what YouTube says about it; None to go on."""
    if info.get("is_live") or info.get("live_status") in ("is_live", "is_upcoming"):
        return (
            "Video đang hoặc sắp phát trực tiếp, chưa tải được; chờ buổi phát kết thúc "
            "rồi dán lại link"
        )
    duration = info.get("duration")
    if max_minutes and isinstance(duration, (int, float)) and duration > max_minutes * 60:
        return too_long_message(duration, max_minutes)
    return None


def _raise_cancelled() -> None:
    try:
        from yt_dlp.utils import DownloadCancelled
    except ImportError:  # only reachable with an injected factory
        raise JobCancelled from None
    raise DownloadCancelled("cancelled by user")


# --- background jobs ------------------------------------------------------------------------

JOB_STATES = (
    "queued",
    "downloading",
    "merging",
    "checking",
    "marking",
    "done",
    "error",
    "cancelled",
)
ACTIVE_STATES = frozenset({"queued", "downloading", "merging", "checking", "marking"})


def _drop_if_cancelled(job: JobInfo, folder: Path) -> None:
    """cancel() answers True while checking or marking: the already imported exam goes too."""
    if job.cancel.is_set():
        shutil.rmtree(folder, ignore_errors=True)
        raise JobCancelled


@dataclass
class JobInfo:
    job_id: str
    url: str
    quality: str
    state: str = "queued"
    progress: float | None = None
    downloaded_mb: float | None = None
    total_mb: float | None = None
    message: str | None = None
    exam_id: str | None = None
    title: str | None = None
    warnings: list[str] = field(default_factory=list)
    auto_marks: dict[str, Any] | None = None
    writing: bool = False  # a TOEIC Writing video: becomes a Writing draft
    error_kind: str | None = None  # explain_youtube_error kinds; "update": offer the updater
    cancel: threading.Event = field(default_factory=threading.Event)

    def public(self) -> dict[str, Any]:
        return {
            "job_id": self.job_id,
            "state": self.state,
            "progress": self.progress,
            "downloaded_mb": self.downloaded_mb,
            "total_mb": self.total_mb,
            "message": self.message,
            "exam_id": self.exam_id,
            "title": self.title,
            "warnings": list(self.warnings),
            "auto_marks": self.auto_marks,
            "writing": self.writing,
            "error_kind": self.error_kind,
        }


class ImportJobs:
    """In-memory YouTube import jobs processed in order by one daemon worker thread."""

    def __init__(
        self,
        exams_dir: Path,
        *,
        max_minutes: float = 60.0,
        enabled: bool = True,
        auto_marks: bool = True,
        ydl_factory: YdlFactory | None = None,
        on_marked: Callable[[Path], object] | None = None,
        listen: Callable[[Any, Callable[[], bool]], list[dict[str, Any]]] | None = None,
    ) -> None:
        """`on_marked(video)` runs after automatic marks were saved (starts the auto split);
        `listen(audio, stop)` gives the words of a soundtrack."""
        self.exams_dir = exams_dir
        self.max_minutes = max_minutes
        self.enabled = enabled
        self.auto_marks = auto_marks
        self.ydl_factory = ydl_factory
        self.on_marked = on_marked
        self.listen = listen
        self._jobs: dict[str, JobInfo] = {}
        self._lock = threading.Lock()
        self._queue: queue.Queue[str] = queue.Queue()
        self._worker: threading.Thread | None = None

    def status(self) -> YoutubeStatus:
        if self.ydl_factory is not None and self.enabled:
            return YoutubeStatus(True, _pkg_version("yt-dlp"), find_js_runtime(), None)
        return youtube_status(self.enabled)

    def submit(self, url: str, quality: str, *, writing: bool = False) -> str:
        """Queue a download; raises ImportRejected for a bad URL. `writing`: make a TOEIC Writing
        draft from the video's screens instead of a Speaking video exam."""
        canonical = parse_youtube_url(url)
        job = JobInfo(uuid.uuid4().hex, canonical, normalize_quality(quality), writing=writing)
        with self._lock:
            self._jobs[job.job_id] = job
            self._prune()
            if self._worker is None or not self._worker.is_alive():
                self._worker = threading.Thread(target=self._run, name="import-worker", daemon=True)
                self._worker.start()
        self._queue.put(job.job_id)
        return job.job_id

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            job = self._jobs.get(job_id)
            return job.public() if job else None

    def cancel(self, job_id: str) -> bool | None:
        """True when an active job was cancelled, False when it had already finished,
        None for an unknown id."""
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                return None
            if job.state not in ACTIVE_STATES:
                return False
            job.cancel.set()
            if job.state == "queued":
                job.state, job.message = "cancelled", "Đã hủy"
            return True

    def busy(self) -> bool:
        """A job is queued or in progress (keeps Nhịp from stopping the engine)."""
        with self._lock:
            return any(j.state in ACTIVE_STATES for j in self._jobs.values())

    def wait_idle(self, timeout: float = 10.0) -> bool:
        """Block until no job is active (used by tests)."""
        pause = threading.Event()
        waited = 0.0
        while waited < timeout:
            with self._lock:
                if not any(j.state in ACTIVE_STATES for j in self._jobs.values()):
                    return True
            pause.wait(0.02)
            waited += 0.02
        return False

    def _prune(self) -> None:
        finished = [j for j in self._jobs.values() if j.state not in ACTIVE_STATES]
        for job in finished[: max(0, len(self._jobs) - MAX_JOBS_KEPT)]:
            self._jobs.pop(job.job_id, None)

    def _update(self, job: JobInfo, **fields: Any) -> None:
        with self._lock:
            for key, value in fields.items():
                setattr(job, key, value)

    def _run(self) -> None:
        while True:
            job_id = self._queue.get()
            with self._lock:
                job = self._jobs.get(job_id)
            if job is None or job.state != "queued":
                continue
            try:
                self._process(job)
            except JobCancelled:
                self._update(job, state="cancelled", message="Đã hủy", progress=None)
            except ImportRejected as exc:
                self._update(job, state="error", message=str(exc), progress=None)
            except Exception as exc:
                log.warning("import job failed: %s", type(exc).__name__)
                message, kind = explain_youtube_error(str(exc))
                self._update(job, state="error", message=message, error_kind=kind, progress=None)

    def _writing_draft(self, job: JobInfo, video: Path, title: str) -> None:
        """One picture per screen of the downloaded video, kept as a Writing draft; the video
        itself is not kept (the caller removes the download folder)."""
        from toeic_grader.exams import writing_import  # imports this module

        if job.cancel.is_set():
            raise JobCancelled
        self._update(job, state="checking", message="Đang lấy khung hình từng màn", progress=1.0)
        try:
            folder, _ = writing_import.import_video(
                self.exams_dir, video, title, job.url, self.max_minutes
            )
        except ExamError as exc:
            if job.cancel.is_set():
                raise JobCancelled from exc
            raise ImportRejected(str(exc)) from exc
        if job.cancel.is_set():
            shutil.rmtree(self.exams_dir / folder, ignore_errors=True)
            raise JobCancelled
        self._update(job, state="done", message="Xong", exam_id=f"writing:{folder}", title=title)

    def _process(self, job: JobInfo) -> None:
        work = self.exams_dir / INCOMING_DIR / job.job_id
        self._update(job, state="downloading", message="Đang tải video")

        def on_progress(
            state: str, frac: float | None, done: int | None, total: int | None
        ) -> None:
            fields: dict[str, Any] = {"state": state}
            if frac is not None:
                fields["progress"] = round(frac, 4)
            if done is not None:
                fields["downloaded_mb"] = round(done / 1_048_576, 1)
            if total:
                fields["total_mb"] = round(total / 1_048_576, 1)
            if state == "merging":
                fields["message"] = "Đang ghép hình và tiếng"
            self._update(job, **fields)

        try:
            result = download_youtube(
                job.url,
                work,
                job.quality,
                on_progress,
                job.cancel,
                self.ydl_factory,
                self.max_minutes,
            )
            if job.cancel.is_set():
                raise JobCancelled
            title = result.title or result.video_id or "video"
            if job.writing:
                self._writing_draft(job, result.path, title)
                return
            self._update(job, state="checking", message="Đang kiểm tra video", progress=1.0)
            if job.cancel.is_set():
                raise JobCancelled
            source = {"source": "youtube", "url": job.url, "title": title}
            done = finalize_video(
                self.exams_dir,
                result.path,
                title=title,
                suffix=result.path.suffix.lower(),
                source=source,
                max_minutes=self.max_minutes,
            )
        finally:
            shutil.rmtree(work, ignore_errors=True)
        warnings = result.warnings + list(done.warnings)
        _drop_if_cancelled(job, done.folder)
        marks = None
        if self.auto_marks:
            from toeic_grader.exams.auto_apply import auto_mark

            self._update(
                job, state="marking", message="Đang tự đánh dấu chỗ bắt đầu từng câu từ tiếng bíp"
            )

            def listen(audio: Any) -> list[dict[str, Any]]:
                self._update(
                    job,
                    message="Tiếng bíp chưa đủ, đang nghe lời dẫn trong video (mất vài phút)",
                )
                return self.listen(audio, job.cancel.is_set) if self.listen is not None else []

            try:
                marks = auto_mark(done.video, title=done.title, listen=listen).as_dict()
            except Exception as exc:  # a failed draft must not lose the imported video
                log.warning("auto marks failed: %s", type(exc).__name__)
            _drop_if_cancelled(job, done.folder)
            if marks is not None and marks["status"] == "saved" and self.on_marked is not None:
                try:
                    self.on_marked(done.video)
                except Exception as exc:
                    log.warning("auto split could not start: %s", type(exc).__name__)
        self._update(
            job,
            state="done",
            message=" ".join(warnings) or "Xong",
            warnings=warnings,
            exam_id=done.exam_id,
            title=done.title,
            auto_marks=marks,
            progress=1.0,
        )
