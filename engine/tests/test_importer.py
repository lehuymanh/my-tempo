from __future__ import annotations

import importlib.metadata
import importlib.util
import json
import shutil
import sys
import threading
import time
from pathlib import Path

import pytest

import video_gen
from toeic_grader.exams import importer
from toeic_grader.exams.importer import ImportJobs, ImportRejected

WATCH = "https://www.youtube.com/watch?v=abcdefghijk"


def _duration(path: Path) -> float:
    import av

    with av.open(str(path)) as c:
        assert c.duration is not None
        return c.duration / av.time_base


def test_available_encoders_reported():
    # Informational: which encoders the PyAV build in this environment offers.
    enc = video_gen.available_encoders()
    assert enc["libvpx-vp9"] and enc["libopus"]


def test_safe_slug():
    assert importer.safe_slug("Đề thi TOEIC Speaking số 1!") == "de-thi-toeic-speaking-so-1"
    assert importer.safe_slug("") == "video"
    assert importer.safe_slug("日本語") == "video"
    assert importer.safe_slug("CON") == "con-video"
    assert len(importer.safe_slug("a" * 200)) <= 60
    assert importer.safe_slug("../../etc/passwd") == "etc-passwd"


def test_unique_folder(tmp_path: Path):
    a = importer.unique_folder(tmp_path, "x")
    b = importer.unique_folder(tmp_path, "x")
    c = importer.unique_folder(tmp_path, "x")
    assert [p.name for p in (a, b, c)] == ["x", "x-2", "x-3"]


def test_clean_upload_name():
    assert importer.clean_upload_name("..\\..\\evil/My Test.MP4") == ("My Test", ".mp4")
    assert importer.clean_upload_name("a.mkv")[1] == ".mkv"
    for bad in ("noext", "a.exe", "a.mp4.txt", ".mp4x"):
        with pytest.raises(ImportRejected):
            importer.clean_upload_name(bad)


def test_probe_valid_webm_warns_about_size():
    info = importer.probe_video(video_gen.webm_clip())
    assert (info.video_codec, info.audio_codec) == ("vp9", "opus")
    assert info.height == 180 and 11.5 < info.duration_s < 12.5
    text = " ".join(info.warnings)
    assert "180p" in text and "ngắn hơn" in text


def test_probe_rejects(tmp_path: Path):
    junk = tmp_path / "a.mp4"
    junk.write_text("this is not a video " * 100)
    with pytest.raises(ImportRejected, match="không phải video"):
        importer.probe_video(junk)
    with pytest.raises(ImportRejected, match="không có tiếng"):
        importer.probe_video(video_gen.vp9_video_only())
    with pytest.raises(ImportRejected, match="không có hình"):
        importer.probe_video(video_gen.opus_audio_only())
    with pytest.raises(ImportRejected, match="vượt giới hạn"):
        importer.probe_video(video_gen.webm_clip(), max_minutes=0.1)
    short = tmp_path / "short.webm"
    video_gen.write_clip(short, fmt="webm", vcodec="libvpx-vp9", acodec="libopus", seconds=4)
    with pytest.raises(ImportRejected, match="quá ngắn"):
        importer.probe_video(short)


def test_probe_rejects_hevc(tmp_path: Path):
    if not video_gen.available_encoders()["libx265"]:
        pytest.skip("this PyAV build has no libx265 encoder")
    path = tmp_path / "hevc.mp4"
    try:
        video_gen.write_clip(path, fmt="mp4", vcodec="libx265", acodec="libopus")
    except Exception:
        pytest.skip("could not encode a HEVC clip here")
    with pytest.raises(ImportRejected, match="HEVC"):
        importer.probe_video(path)


def test_remux_av_keeps_duration(tmp_path: Path):
    out = tmp_path / "merged.mp4"
    importer.remux_av(video_gen.vp9_video_only(), video_gen.opus_audio_only(), out)
    info = importer.probe_video(out)
    assert (info.video_codec, info.audio_codec) == ("vp9", "opus")
    assert abs(_duration(out) - _duration(video_gen.vp9_video_only())) <= 0.1


def test_mkv_h264_aac_is_remuxed_to_mp4(tmp_path: Path):
    mkv = video_gen.h264_mkv()
    if mkv is None:
        pytest.skip("this PyAV build cannot encode H.264 + AAC")
    work = tmp_path / "in.mkv"
    shutil.copyfile(mkv, work)
    result = importer.finalize_video(
        tmp_path / "exams",
        work,
        title="Từ MKV",
        suffix=".mkv",
        source={"source": "upload", "original_name": "x.mkv"},
        max_minutes=60,
    )
    assert result.video.suffix == ".mp4" and result.video.is_file()
    assert result.exam_id == "video:tu-mkv/tu-mkv.mp4"
    assert (result.probe.video_codec, result.probe.audio_codec) == ("h264", "aac")
    assert not work.exists()


def test_mkv_other_codecs_rejected(tmp_path: Path):
    work = tmp_path / "in.mkv"
    shutil.copyfile(video_gen.vp9_mkv(), work)
    exams = tmp_path / "exams"
    with pytest.raises(ImportRejected, match=r"H\.264"):
        importer.finalize_video(exams, work, title="x", suffix=".mkv", source={}, max_minutes=60)
    assert not work.exists()
    assert not list(exams.glob("*"))


def test_finalize_keeps_the_original_title_in_source_json(tmp_path: Path):
    exams = tmp_path / "exams"
    work = tmp_path / "a.part"
    shutil.copyfile(video_gen.webm_clip(), work)
    result = importer.finalize_video(
        exams,
        work,
        title="한국어 시험",
        suffix=".webm",
        source={"source": "upload", "original_name": "한국어 시험.webm"},
        max_minutes=60,
    )
    meta = json.loads((result.folder / "source.json").read_text("utf-8"))
    assert meta["title"] == "한국어 시험"


def test_too_long_message_is_plain_and_keeps_the_numbers():
    text = importer.too_long_message(95 * 60, 60)
    assert "95 phút" in text and "60 phút" in text and "20 phút" in text
    assert "config" not in text and "max_minutes" not in text
    assert "cắt" in text


def test_finalize_writes_source_json(tmp_path: Path):
    work = tmp_path / "a.part"
    shutil.copyfile(video_gen.webm_clip(), work)
    result = importer.finalize_video(
        tmp_path / "exams",
        work,
        title="Mẫu",
        suffix=".webm",
        source={"source": "upload", "original_name": "Mẫu.webm"},
        max_minutes=60,
    )
    meta = json.loads((result.folder / "source.json").read_text("utf-8"))
    assert meta["source"] == "upload" and meta["original_name"] == "Mẫu.webm"
    assert meta["imported_at"].endswith("Z") and "pyav" in meta["tool_versions"]


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com/watch?v=abcdefghijk",
        "https://youtube.com.evil.example/watch?v=abcdefghijk",
        "ftp://www.youtube.com/watch?v=abcdefghijk",
        "https://www.youtube.com/playlist?list=PLabcdefghijk",
        "https://www.youtube.com/@channel",
        "https://www.youtube.com/watch",
        "not a url",
    ],
)
def test_parse_youtube_url_rejects(url: str):
    with pytest.raises(ImportRejected):
        importer.parse_youtube_url(url)


def test_parse_youtube_url_drops_playlist_params():
    for url in (
        "https://www.youtube.com/watch?v=abcdefghijk&list=PLxyz&index=3",
        "https://youtu.be/abcdefghijk?list=PLxyz",
        "https://m.youtube.com/watch?v=abcdefghijk",
    ):
        assert importer.parse_youtube_url(url) == WATCH


def test_status_without_yt_dlp(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setitem(sys.modules, "yt_dlp", None)
    status = importer.youtube_status()
    assert not status.available and "Cài trình tải YouTube" in (status.message or "")
    off = importer.youtube_status(enabled=False)
    assert not off.available and "youtube_enabled" in (off.message or "")


def test_status_without_js_runtime(monkeypatch: pytest.MonkeyPatch):
    if importlib.util.find_spec("yt_dlp") is None:
        pytest.skip("yt-dlp is not installed")
    monkeypatch.setattr(importer, "find_js_runtime", lambda: None)
    status = importer.youtube_status()
    assert not status.available and "JavaScript" in (status.message or "")


# --- jobs (fake downloader, no network) -----------------------------------------------------


@pytest.fixture
def jobs(tmp_path: Path):
    factory = video_gen.FakeYdlFactory()
    return ImportJobs(tmp_path / "exams", ydl_factory=factory), factory


def _wait_for(jobs: ImportJobs, job_id: str, state: str, timeout: float = 20.0) -> dict:
    pause = threading.Event()
    waited = 0.0
    while waited < timeout:
        info = jobs.get(job_id)
        assert info is not None
        if info["state"] == state:
            return info
        pause.wait(0.02)
        waited += 0.02
    raise AssertionError(f"job stayed in {jobs.get(job_id)}")


def test_job_runs_through_states(jobs, monkeypatch: pytest.MonkeyPatch):
    mgr, factory = jobs
    seen: list[str] = []
    original = ImportJobs._update

    def spy(self, job, **fields):
        if "state" in fields:
            seen.append(fields["state"])
        original(self, job, **fields)

    monkeypatch.setattr(ImportJobs, "_update", spy)
    job_id = mgr.submit(WATCH + "&list=PL123", "fast")
    done = _wait_for(mgr, job_id, "done")
    # Picture and sound come separately and are merged into one mp4
    assert done["exam_id"] == "video:mau-de-so-1-doc-to/mau-de-so-1-doc-to.mp4"
    assert done["title"].startswith("Mẫu đề số 1")
    assert seen[0] == "downloading" and seen[-1] == "done"
    assert seen.index("downloading") < seen.index("checking") < seen.index("done")
    assert factory.urls == [WATCH, WATCH]  # picture, sound; playlist parameters dropped
    assert all(p["noplaylist"] is True for p in factory.calls)
    assert not (mgr.exams_dir / ".incoming" / job_id).exists()
    meta = json.loads((mgr.exams_dir / "mau-de-so-1-doc-to" / "source.json").read_text("utf-8"))
    assert meta["source"] == "youtube" and meta["url"] == WATCH


def test_job_queued_then_second_job_waits(jobs):
    mgr, factory = jobs
    factory.gate = threading.Event()
    first = mgr.submit(WATCH, "fast")
    assert factory.started.wait(10)
    second = mgr.submit(WATCH, "fast")
    assert mgr.get(first)["state"] == "downloading"
    assert mgr.get(second)["state"] == "queued"
    factory.gate.set()
    _wait_for(mgr, second, "done")
    assert mgr.get(first)["state"] == "done"
    assert mgr.get(second)["exam_id"].endswith("-2.mp4")


def test_progress_is_reported(jobs):
    mgr, factory = jobs
    factory.gate = threading.Event()
    job_id = mgr.submit(WATCH, "fast")
    assert factory.started.wait(10)
    pause = threading.Event()
    for _ in range(500):  # the first hook call happens just after `started`
        info = mgr.get(job_id)
        if info["progress"] is not None:
            break
        pause.wait(0.01)
    assert info["state"] == "downloading"
    assert info["progress"] == pytest.approx(0.9 / 3, abs=0.01)  # picture is the first 90 %
    assert info["total_mb"] == pytest.approx(2.9, abs=0.1)
    factory.gate.set()
    _wait_for(mgr, job_id, "done")


def test_no_browser_cookies_are_ever_read(jobs):
    """P6.1: the app never offers to read browser cookies (privacy): no option, no parameter."""
    import inspect

    mgr, factory = jobs
    job_id = mgr.submit(WATCH, "fast")
    _wait_for(mgr, job_id, "done")
    assert "cookiesfrombrowser" not in factory.calls[0]
    assert "cookie" not in " ".join(inspect.signature(mgr.submit).parameters)
    assert "cookie" not in " ".join(inspect.signature(importer.download_youtube).parameters)


@pytest.mark.parametrize(
    ("quality", "video_format"),
    [
        ("1080", importer.FORMAT_VIDEO_1080),
        ("720", importer.FORMAT_VIDEO_720),
        ("best", importer.FORMAT_VIDEO_1080),  # older pages and MCP clients
        ("fast", importer.FORMAT_VIDEO_720),
    ],
)
def test_quality_merges_video_and_audio(jobs, quality: str, video_format: str):
    mgr, factory = jobs
    job_id = mgr.submit(WATCH, quality)
    done = _wait_for(mgr, job_id, "done")
    formats = [c["format"] for c in factory.calls]
    assert formats == [video_format, importer.FORMAT_AUDIO]
    assert "+" not in "".join(formats)  # nothing that needs ffmpeg to merge
    video = mgr.exams_dir / done["exam_id"].split(":", 1)[1]
    assert video.suffix == ".mp4"
    info = importer.probe_video(video)
    assert info.audio_codec == "opus" and info.video_codec == "vp9"


def test_1080_falls_back_to_720_with_warning(tmp_path: Path):
    factory = video_gen.FakeYdlFactory(fail_formats=(importer.FORMAT_VIDEO_1080,))
    mgr = ImportJobs(tmp_path / "exams", ydl_factory=factory)
    job_id = mgr.submit(WATCH, "1080")
    done = _wait_for(mgr, job_id, "done")
    assert [c["format"] for c in factory.calls] == [
        importer.FORMAT_VIDEO_1080,
        importer.FORMAT_VIDEO_720,
        importer.FORMAT_AUDIO,
    ]
    assert "720p" in done["message"]


def test_720_failure_is_an_error_not_a_lower_quality(tmp_path: Path):
    factory = video_gen.FakeYdlFactory(fail_formats=(importer.FORMAT_VIDEO_720,))
    mgr = ImportJobs(tmp_path / "exams", ydl_factory=factory)
    info = _wait_for(mgr, mgr.submit(WATCH, "720"), "error")
    assert [c["format"] for c in factory.calls] == [importer.FORMAT_VIDEO_720]
    assert info["error_kind"] == "format"


def test_formats_never_ask_for_a_progressive_file():
    """YouTube stopped serving picture+sound (format 18) for most videos: never need one."""
    for fmt in (importer.FORMAT_VIDEO_720, importer.FORMAT_VIDEO_1080):
        assert fmt.startswith("bv[") and "acodec!=none" not in fmt
    assert importer.normalize_quality("garbage") == "720"


def test_cancel_leaves_no_files(jobs):
    mgr, factory = jobs
    factory.gate = threading.Event()
    job_id = mgr.submit(WATCH, "fast")
    assert factory.started.wait(10)
    assert mgr.cancel(job_id) is True
    factory.gate.set()
    _wait_for(mgr, job_id, "cancelled")
    assert mgr.wait_idle()
    assert [p for p in mgr.exams_dir.rglob("*") if p.is_file()] == []
    assert not [p for p in mgr.exams_dir.iterdir() if not p.name.startswith(".")]
    assert mgr.cancel(job_id) is False
    assert mgr.cancel("nope") is None


def test_import_jobs_busy_while_active(jobs):
    mgr, factory = jobs
    assert mgr.busy() is False
    factory.gate = threading.Event()
    job_id = mgr.submit(WATCH, "fast")
    assert factory.started.wait(10)
    assert mgr.busy() is True
    factory.gate.set()
    _wait_for(mgr, job_id, "done")
    assert mgr.busy() is False


def test_cancel_while_checking_removes_the_imported_video(jobs, monkeypatch: pytest.MonkeyPatch):
    """cancel() answers True in "checking": the job must end cancelled, not done."""
    mgr, _ = jobs
    original = importer.finalize_video
    ids: list[str] = []

    def finalize_then_cancel(*args, **kwargs):
        result = original(*args, **kwargs)
        assert mgr.cancel(ids[0]) is True
        return result

    monkeypatch.setattr(importer, "finalize_video", finalize_then_cancel)
    ids.append(mgr.submit(WATCH, "fast"))
    _wait_for(mgr, ids[0], "cancelled")
    assert mgr.wait_idle()
    assert not [p for p in mgr.exams_dir.iterdir() if not p.name.startswith(".")]


def test_cancel_while_marking_removes_the_imported_video(jobs, monkeypatch: pytest.MonkeyPatch):
    from toeic_grader.exams import auto_apply

    mgr, _ = jobs
    ids: list[str] = []
    marked: list[Path] = []
    mgr.on_marked = marked.append

    class Saved:
        def as_dict(self) -> dict:
            return {"status": "saved"}

    def mark_then_cancel(video: Path, **kwargs):
        assert mgr.cancel(ids[0]) is True
        return Saved()

    monkeypatch.setattr(auto_apply, "auto_mark", mark_then_cancel)
    ids.append(mgr.submit(WATCH, "fast"))
    _wait_for(mgr, ids[0], "cancelled")
    assert mgr.wait_idle()
    assert marked == []  # no auto split started for a cancelled import
    assert not [p for p in mgr.exams_dir.iterdir() if not p.name.startswith(".")]


def test_cancel_queued_job(jobs):
    mgr, factory = jobs
    factory.gate = threading.Event()
    first = mgr.submit(WATCH, "fast")
    assert factory.started.wait(10)
    second = mgr.submit(WATCH, "fast")
    assert mgr.cancel(second) is True
    assert mgr.get(second)["state"] == "cancelled"
    factory.gate.set()
    _wait_for(mgr, first, "done")
    assert mgr.wait_idle()
    assert len([p for p in mgr.exams_dir.iterdir() if not p.name.startswith(".")]) == 1


def test_download_error_is_explained_in_vietnamese(tmp_path: Path):
    def boom(params: dict):
        raise RuntimeError("ERROR: Sign in to confirm you're not a bot")

    mgr = ImportJobs(tmp_path / "exams", ydl_factory=boom)
    job_id = mgr.submit(WATCH, "fast")
    info = _wait_for(mgr, job_id, "error")
    assert "bot" in info["message"] and "cookie" not in info["message"].lower()
    assert info["error_kind"] == "login"
    assert not (tmp_path / "exams" / ".incoming" / job_id).exists()


@pytest.mark.parametrize(
    ("raw", "kind"),
    [
        ("ERROR: Sign in to confirm your age", "login"),
        ("ERROR: Private video", "login"),
        ("ERROR: Video unavailable", "unavailable"),
        ("ERROR: HTTP Error 429: Too Many Requests", "rate_limit"),
        ("ERROR: Requested format is not available", "format"),
        (
            "ERROR: [youtube] x: Unable to download API page: [Errno -3] Temporary failure in "
            "name resolution",
            "network",
        ),
        ("ERROR: Unable to connect to proxy: Tunnel connection failed: 503 Unavailable", "network"),
        ("ERROR: Unable to download webpage: The read operation timed out", "network"),
        ("ERROR: unable to extract player response; nsig extraction failed", "update"),
    ],
)
def test_youtube_errors_have_a_kind_and_no_cookie_advice(raw, kind):
    """P6.1: the page shows "Cập nhật trình tải YouTube" only for errors an update can fix."""
    message, got = importer.explain_youtube_error(raw)
    assert got == kind
    assert "cookie" not in message.lower()
    assert ("Cập nhật trình tải YouTube" in message) == (kind == "update")


@pytest.mark.parametrize(
    ("raw", "kind", "needle"),
    [
        # yt-dlp's real wording: private videos also say "Sign in", but waiting does not help
        (
            "ERROR: [youtube] abcdefghijk: Private video. Sign in if you've been granted access "
            "to this video",
            "login",
            "riêng tư",
        ),
        ("ERROR: [youtube] abcdefghijk: Sign in to confirm you’re not a bot.", "login", "bot"),
        ("ERROR: [youtube] abcdefghijk: Sign in to confirm your age.", "login", "độ tuổi"),
        (
            "ERROR: [youtube] abcdefghijk: Join this channel to get access to members-only content",
            "login",
            "hội viên",
        ),
    ],
)
def test_youtube_login_errors_name_the_real_reason(raw: str, kind: str, needle: str):
    message, got = importer.explain_youtube_error(raw)
    assert got == kind
    assert needle in message
    if needle != "bot":
        assert "bot" not in message


def test_rejected_download_becomes_error(tmp_path: Path):
    mgr = ImportJobs(tmp_path / "exams", max_minutes=0.1, ydl_factory=video_gen.FakeYdlFactory())
    job_id = mgr.submit(WATCH, "fast")
    info = _wait_for(mgr, job_id, "error")
    assert "vượt giới hạn" in info["message"]
    assert not [p for p in (tmp_path / "exams").iterdir() if not p.name.startswith(".")]


@pytest.mark.parametrize("quality", ["720", "1080"])
def test_too_long_video_is_refused_before_downloading(tmp_path: Path, quality: str):
    """P6.1: a 3-hour link is refused from YouTube's own duration, not after a full download."""
    factory = video_gen.FakeYdlFactory(meta={"duration": 3 * 3600})
    mgr = ImportJobs(tmp_path / "exams", max_minutes=60, ydl_factory=factory)
    info = _wait_for(mgr, mgr.submit(WATCH, quality), "error")
    assert "180 phút" in info["message"] and "60 phút" in info["message"]
    assert "cắt video cho ngắn lại" in info["message"]
    assert factory.downloaded == 0
    assert info["downloaded_mb"] is None
    assert len(factory.calls) == 1  # 1080 does not fall back to 720 for a refusal


@pytest.mark.parametrize("status", ["is_live", "is_upcoming"])
def test_live_stream_is_refused_before_downloading(tmp_path: Path, status: str):
    factory = video_gen.FakeYdlFactory(meta={"live_status": status, "duration": None})
    mgr = ImportJobs(tmp_path / "exams", ydl_factory=factory)
    info = _wait_for(mgr, mgr.submit(WATCH, "fast"), "error")
    assert "trực tiếp" in info["message"]
    assert factory.downloaded == 0


def test_short_video_still_downloads_with_a_warning(tmp_path: Path):
    """Short clips (one question) are allowed: the duration gate only refuses what is too long."""
    factory = video_gen.FakeYdlFactory(meta={"duration": 95})
    mgr = ImportJobs(tmp_path / "exams", max_minutes=60, ydl_factory=factory)
    job_id = mgr.submit(WATCH, "fast")
    deadline = time.time() + 30
    while time.time() < deadline:
        info = mgr.get(job_id)
        if info["state"] not in importer.ACTIVE_STATES:
            break
        time.sleep(0.05)
    assert factory.downloaded == 2  # picture, then sound
    assert "trước khi tải" not in (info["message"] or "")


def test_clean_incoming(tmp_path: Path):
    inc = tmp_path / ".incoming"
    (inc / "job").mkdir(parents=True)
    (inc / "job" / "x.mp4").write_bytes(b"x")
    (inc / "a.part").write_bytes(b"x")
    importer.clean_incoming(tmp_path)
    assert list(inc.iterdir()) == []


def test_writing_video_becomes_a_writing_draft(jobs):
    """PLAN_WRITING W7: a YouTube Writing video is turned into pictures; the video is not kept."""
    mgr, _ = jobs
    job_id = mgr.submit(WATCH, "fast", writing=True)
    done = _wait_for(mgr, job_id, "done")
    assert done["writing"] and done["exam_id"].startswith("writing:")
    folder = mgr.exams_dir / done["exam_id"].split(":", 1)[1]
    src = json.loads((folder / "sources" / "sources.json").read_text("utf-8"))
    assert src["files"] == [WATCH] and src["blocks"] and "at_s" in src["blocks"][0]
    assert mgr.wait_idle()
    left = {p.suffix for p in mgr.exams_dir.rglob("*") if p.is_file()}
    assert left <= {".png", ".json"}


def test_challenge_solver_matches_yt_dlp():
    """2.6.0 shipped yt-dlp 2026.12.6 with yt-dlp-ejs 0.8.0: YouTube hid formats, downloads failed.

    Each yt-dlp release supports exactly one yt-dlp-ejs version; the lock must pair them.
    """
    vendor = pytest.importorskip("yt_dlp.extractor.youtube.jsc._builtin.vendor._info")
    assert importlib.metadata.version("yt-dlp-ejs") == vendor.VERSION
    pyproject = (Path(__file__).resolve().parents[1] / "pyproject.toml").read_text("utf-8")
    assert '"yt-dlp-ejs==' not in pyproject, "a hard pin blocks the in-app updater"


def test_status_asks_to_update_when_solver_does_not_match(monkeypatch: pytest.MonkeyPatch):
    """A machine updated from 2.6.0 keeps yt-dlp-ejs 0.8.0: say so before any download fails."""
    monkeypatch.setattr(importer, "solver_mismatch", lambda: ("0.8.0", "0.9.0"))
    monkeypatch.setattr(importer.importlib.util, "find_spec", lambda name: object())
    status = importer.youtube_status()
    assert status.available is False
    assert "0.8.0" in (status.message or "") and "0.9.0" in (status.message or "")
    assert "Cập nhật trình tải YouTube" in (status.message or "")


def test_solver_mismatch_is_none_when_versions_agree():
    pytest.importorskip("yt_dlp.extractor.youtube.jsc._builtin.vendor._info")
    assert importer.solver_mismatch() is None
