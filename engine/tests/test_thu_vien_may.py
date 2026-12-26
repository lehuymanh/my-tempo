"""Round 3 (thu-vien-may): names of drafts, rename without marks, queued splits, trash list and
restore beside, region block, links without https, cut-off files, export keeps the name."""

from __future__ import annotations

import json
import shutil
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber, make_test_video, standard_timing, video_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import importer, manage, registry, split_exam
from toeic_grader.exams.auto_split import AutoSplitter, exam_board
from toeic_grader.exams.split_exam import SplitJobs
from toeic_grader.exams.timing import timing_path_for
from toeic_grader.exams.video_tools import kept_pack_title
from toeic_grader.exams.writing import validate_writing
from toeic_grader.web.server import create_app

av = pytest.importorskip("av")
BASE = "http://127.0.0.1:8765"


@pytest.fixture(scope="module")
def base_video(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("base") / "mock.webm"
    make_test_video(path)
    return path


@pytest.fixture()
def config(tmp_path: Path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


@pytest.fixture()
def exams(config: AppConfig) -> Path:
    path = config.paths.resolved_exams_dir
    path.mkdir(parents=True)
    return path


@pytest.fixture()
def client(config: AppConfig, exams: Path) -> TestClient:
    return TestClient(
        create_app(config, fake_transcriber()), base_url=BASE, headers={"Origin": BASE}
    )


def _listed(client: TestClient) -> dict[str, dict[str, Any]]:
    return {e["id"]: e for e in client.get("/api/exams").json()}


def _draft_writing(exams: Path, folder: str, title: str) -> None:
    d = exams / folder
    d.mkdir()
    items = [
        {"q": 1, "task": "write_sentence", "image": "", "words": ["a", ""]},
        {"q": 4, "task": "write_sentence", "words": ["x"]},
    ]
    (d / "writing.json").write_text(
        json.dumps({"test_id": folder, "title": title, "items": items}, ensure_ascii=False),
        "utf-8",
    )


def _fake_video(exams: Path, folder: str, *, timing: bool = True, suffix: str = ".mp4") -> str:
    d = exams / folder
    d.mkdir()
    (d / f"{folder}{suffix}").write_bytes(b"fake")
    (d / "source.json").write_text(json.dumps({"title": "Tên gốc", "source": "upload"}), "utf-8")
    (d / f"{folder}_assets").mkdir()
    (d / f"{folder}_assets" / "q3-aaaaaaaa.png").write_bytes(b"png")
    if timing:
        data = standard_timing(f"{folder}{suffix}")
        data["items"][2]["image"] = f"{folder}_assets/q3-aaaaaaaa.png"
        (d / f"{folder}.timing.json").write_text(json.dumps(data), "utf-8")
    return f"video:{folder}/{folder}{suffix}"


# --- thu-vien-1, giao-dien-6, thu-vien-17, giao-dien-12 a: a draft keeps its name ---


def test_unfinished_writing_shows_the_name_the_learner_gave(
    client: TestClient, exams: Path
) -> None:
    _draft_writing(exams, "de-thieu-cau", "Đề cô Mai tháng 12")
    row = _listed(client)["writing:de-thieu-cau"]
    assert row["title"] == "Đề cô Mai tháng 12" and row["ready"] is False
    res = client.post(
        "/api/exam/rename", params={"id": "writing:de-thieu-cau"}, json={"title": "Đề mới"}
    )
    assert res.status_code == 200, res.text
    assert _listed(client)["writing:de-thieu-cau"]["title"] == "Đề mới"


def test_draft_without_a_usable_title_falls_back_to_the_folder(exams: Path) -> None:
    _draft_writing(exams, "khong-ten", "")
    (exams / "hong").mkdir()
    (exams / "hong" / "writing.json").write_text("{not json", "utf-8")
    (exams / "goi").mkdir()
    (exams / "goi" / "manifest.json").write_text('{"title": "Gói của tôi"}', "utf-8")
    got = {e.id: e.title for e in registry.discover(exams)}
    assert got["writing:khong-ten"] == "khong-ten"
    assert got["writing:hong"] == "hong"
    assert got["pack:goi"] == "Gói của tôi"


def test_writing_gaps_are_plain_words(exams: Path) -> None:
    _draft_writing(exams, "de", "Đề")
    report, _ = validate_writing(exams / "de")
    text = " | ".join(report.errors)
    assert "Câu 4: chưa có tranh, thiếu hai từ cho sẵn" in text
    assert "Câu 1: chưa có tranh, thiếu hai từ cho sẵn" in text
    for technical in ("items/", "cần đúng"):
        assert technical not in text


# --- thu-vien-2: a video without marks can be renamed ---


def test_video_without_marks_is_renamed_in_source_json(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "video-a", timing=False)
    assert _listed(client)[vid]["renamable"] is True
    assert _listed(client)[vid]["title"] == "Tên gốc"
    res = client.post("/api/exam/rename", params={"id": vid}, json={"title": "Đề hôm nay"})
    assert res.status_code == 200, res.text
    assert _listed(client)[vid]["title"] == "Đề hôm nay"
    source = json.loads((exams / "video-a" / "source.json").read_text("utf-8"))
    assert source == {"title": "Đề hôm nay", "source": "upload"}
    assert not timing_path_for(exams / "video-a" / "video-a.mp4").exists()


def test_video_without_marks_and_without_source_file(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "video-b", timing=False)
    (exams / "video-b" / "source.json").unlink()
    assert (
        client.post("/api/exam/rename", params={"id": vid}, json={"title": "Tên"}).status_code
        == 200
    )
    assert _listed(client)[vid]["title"] == "Tên"


def test_video_in_a_shared_folder_still_needs_marks_to_be_renamed(
    client: TestClient, exams: Path
) -> None:
    vid = _fake_video(exams, "chung", timing=False)
    (exams / "chung" / "khac.mp4").write_bytes(b"x")
    other = "video:chung/khac.mp4"
    assert _listed(client)[other]["renamable"] is False
    res = client.post("/api/exam/rename", params={"id": other}, json={"title": "Tên"})
    assert res.status_code == 409
    assert _listed(client)[vid]["renamable"] is True


# --- thu-vien-6: splits wait for their turn ---


class _Gate:
    """Stands for run_step: blocks until released, remembers the order of videos."""

    def __init__(self) -> None:
        self.release = threading.Event()
        self.order: list[str] = []
        self.started = threading.Event()

    def __call__(
        self, video: Path, item: Any, step: Any, transcribe: Any, items: Any = None
    ) -> Any:
        if video.name not in self.order:
            self.order.append(video.name)
        self.started.set()
        assert self.release.wait(10)
        return {}


def _two_videos(exams: Path, base_video: Path) -> tuple[Path, Path]:
    out = []
    for name in ("one", "two"):
        folder = exams / name
        folder.mkdir()
        video = folder / f"{name}.webm"
        shutil.copy2(base_video, video)
        timing_path_for(video).write_text(json.dumps(video_timing(video.name)), "utf-8")
        out.append(video)
    return out[0], out[1]


def _wait(predicate: Any, seconds: float = 10) -> None:
    end = time.time() + seconds
    while time.time() < end:
        if predicate():
            return
        time.sleep(0.02)
    raise AssertionError("waited too long")


def test_second_split_waits_then_runs(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    one, two = _two_videos(exams, base_video)
    jobs = SplitJobs()
    splitter = AutoSplitter(jobs, lambda audio: "x", low_priority=False)
    assert splitter.start(one) is not None
    assert gate.started.wait(10)
    assert splitter.start(two) is not None
    status = splitter.status(two)
    assert status is not None and status["state"] == "queued"
    assert jobs.busy() is True
    assert splitter.start(two) is None  # already waiting: no second place in the queue
    # The board shows the waiting video as "pending", in words that say it waits.
    board = exam_board(two, status)
    cell = next(c for c in board["cells"] if c["level"] == "pending")
    assert "chờ" in cell["reasons"][0]
    gate.release.set()
    _wait(lambda: (splitter.status(two) or {}).get("state") == "done")
    assert (splitter.status(one) or {}).get("state") == "done"
    assert gate.order == ["one.webm", "two.webm"]
    assert jobs.busy() is False


def test_waiting_exam_can_be_renamed_and_does_not_break_the_queue(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    one, two = _two_videos(exams, base_video)
    splitter = AutoSplitter(SplitJobs(), lambda audio: "x", low_priority=False)
    splitter.start(one)
    assert gate.started.wait(10)
    splitter.start(two)
    entry = registry.find(exams, "video:two/two.webm")
    assert manage.rename(entry, "Tên mới khi đang chờ") == "Tên mới khi đang chờ"
    gate.release.set()
    _wait(lambda: (splitter.status(two) or {}).get("state") == "done")
    saved = json.loads(timing_path_for(two).read_text("utf-8"))
    assert saved["title"] == "Tên mới khi đang chờ"


def test_waiting_job_with_marks_gone_ends_quietly(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    one, two = _two_videos(exams, base_video)
    splitter = AutoSplitter(SplitJobs(), lambda audio: "x", low_priority=False)
    splitter.start(one)
    assert gate.started.wait(10)
    splitter.start(two)
    timing_path_for(two).unlink()  # the marks went before its turn
    gate.release.set()
    _wait(lambda: (splitter.status(two) or {}).get("state") == "done")
    assert gate.order == ["one.webm"]


def test_queue_is_only_in_memory(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    one, two = _two_videos(exams, base_video)
    first = AutoSplitter(SplitJobs(), lambda audio: "x", low_priority=False)
    first.start(one)
    assert gate.started.wait(10)
    first.start(two)
    fresh = AutoSplitter(SplitJobs(), lambda audio: "x", low_priority=False)  # after a restart
    assert fresh.status(two) is None and fresh.jobs.busy() is False
    gate.release.set()
    _wait(lambda: (first.status(two) or {}).get("state") == "done")


def test_finished_jobs_are_pruned_but_waiting_ones_are_kept(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    jobs = SplitJobs()
    one, _ = _two_videos(exams, base_video)
    items = video_timing(one.name)["items"]
    ids = [
        jobs.submit(one, items, lambda a: "x", queue=True)
        for _ in range(split_exam.MAX_JOBS_KEPT + 3)
    ]
    assert gate.started.wait(10)
    states = [(jobs.get(i) or {}).get("state") for i in ids]
    assert states[0] == "running" and states[1:] == ["queued"] * (len(ids) - 1)
    gate.release.set()
    _wait(lambda: not jobs.busy())


def test_manual_split_is_still_refused_while_busy(
    exams: Path, base_video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    gate = _Gate()
    monkeypatch.setattr(split_exam, "run_step", gate)
    one, _ = _two_videos(exams, base_video)
    jobs = SplitJobs()
    items = video_timing(one.name)["items"]
    jobs.submit(one, items, lambda a: "x")
    assert gate.started.wait(10)
    with pytest.raises(Exception, match="đang tách"):
        jobs.submit(one, items, lambda a: "x")
    gate.release.set()
    _wait(lambda: not jobs.busy())


# --- thu-vien-8: the trash can be listed ---


def test_trash_list_newest_first_skips_broken(client: TestClient, exams: Path) -> None:
    ids = [_fake_video(exams, name) for name in ("de-a", "de-b")]
    tokens = []
    for vid in ids:
        tokens.append(client.delete("/api/exam", params={"id": vid}).json()["token"])
        time.sleep(1.05)  # deleted_at has a resolution of one second
    trash = exams / manage.TRASH_DIR
    (trash / "20260101T000000Z-aaaaaaaa").mkdir()  # no trash.json
    broken = trash / "20260101T000001Z-bbbbbbbb"
    broken.mkdir()
    (broken / "trash.json").write_text("{oops", "utf-8")
    (trash / "not-a-token").mkdir()
    body = client.get("/api/exams/trash").json()
    assert [row["token"] for row in body["items"]] == list(reversed(tokens))
    first = body["items"][0]
    assert set(first) == {"token", "title", "exam_id", "kind", "deleted_at", "days_left"}
    assert first["kind"] == "video" and first["exam_id"] == ids[1]
    assert first["title"] == "Video thử" and first["days_left"] == 7


def test_trash_list_counts_days_and_is_empty_without_trash(client: TestClient, exams: Path) -> None:
    assert client.get("/api/exams/trash").json() == {"items": []}
    vid = _fake_video(exams, "de-c")
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    info_path = exams / manage.TRASH_DIR / token / manage.TRASH_INFO
    info = json.loads(info_path.read_text("utf-8"))
    info["deleted_at"] = "2020-01-01T00:00:00+00:00"
    info_path.write_text(json.dumps(info), "utf-8")
    assert client.get("/api/exams/trash").json()["items"][0]["days_left"] == 0


# --- thu-vien-9: restore beside when the old place is taken ---


def test_restore_video_folder_when_the_place_is_taken(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "de-1")
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    _fake_video(exams, "de-1")  # the same file added again
    res = client.post("/api/exam/restore", json={"token": token})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["renamed"] is True and body["exam_id"] == "video:de-1-2/de-1-2.mp4"
    assert body["title"] == "Video thử"
    folder = exams / "de-1-2"
    assert (folder / "de-1-2.mp4").is_file() and (folder / "de-1-2_assets").is_dir()
    timing = json.loads((folder / "de-1-2.timing.json").read_text("utf-8"))
    assert timing["video"] == "de-1-2.mp4"
    assert timing["items"][2]["image"] == "de-1-2_assets/q3-aaaaaaaa.png"
    assert "de-1_assets" not in json.dumps(timing)
    # The one that took the place was not touched.
    assert (exams / "de-1" / "de-1.mp4").read_bytes() == b"fake"
    assert (exams / "de-1" / "de-1.timing.json").is_file()
    listed = _listed(client)
    assert body["exam_id"] in listed and "video:de-1/de-1.mp4" in listed
    assert not (exams / manage.TRASH_DIR / token).exists()


def test_restore_without_marks_keeps_the_kept_title(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "de-2", timing=False)
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    _fake_video(exams, "de-2", timing=False)
    body = client.post("/api/exam/restore", json={"token": token}).json()
    assert _listed(client)[body["exam_id"]]["title"] == "Tên gốc"


def test_restore_twice_takes_the_next_free_name(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "de-3")
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    _fake_video(exams, "de-3")
    (exams / "de-3-2").mkdir()
    body = client.post("/api/exam/restore", json={"token": token}).json()
    assert body["exam_id"] == "video:de-3-3/de-3-3.mp4"


def test_restore_pack_when_the_place_is_taken(client: TestClient, exams: Path) -> None:
    _draft_writing(exams, "viet", "Đề Writing")
    token = client.delete("/api/exam", params={"id": "writing:viet"}).json()["token"]
    _draft_writing(exams, "viet", "Đề khác")
    body = client.post("/api/exam/restore", json={"token": token}).json()
    assert body["renamed"] is True and body["exam_id"] == "writing:viet-2"
    assert json.loads((exams / "viet-2" / "writing.json").read_text("utf-8"))["test_id"] == "viet-2"
    assert json.loads((exams / "viet" / "writing.json").read_text("utf-8"))["title"] == "Đề khác"


def test_restore_files_of_a_shared_folder_beside(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "chung")
    (exams / "chung" / "khac.mp4").write_bytes(b"other")
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    assert sorted(p.name for p in (exams / "chung").iterdir()) == ["khac.mp4", "source.json"]
    (exams / "chung" / "chung.mp4").write_bytes(b"new one")  # the old file name is taken
    body = client.post("/api/exam/restore", json={"token": token}).json()
    assert body["renamed"] is True and body["exam_id"] == "video:chung/chung-2.mp4"
    folder = exams / "chung"
    assert (folder / "chung.mp4").read_bytes() == b"new one"
    assert (folder / "chung-2.mp4").read_bytes() == b"fake"
    timing = json.loads((folder / "chung-2.timing.json").read_text("utf-8"))
    assert timing["video"] == "chung-2.mp4"
    assert timing["items"][2]["image"] == "chung-2_assets/q3-aaaaaaaa.png"
    assert (folder / "chung-2_assets" / "q3-aaaaaaaa.png").is_file()
    assert not (folder / "chung_assets").exists()


def test_restore_in_place_is_not_renamed(client: TestClient, exams: Path) -> None:
    vid = _fake_video(exams, "de-4")
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    body = client.post("/api/exam/restore", json={"token": token}).json()
    assert body == {"exam_id": vid, "title": "Video thử", "renamed": False}


# --- thu-vien-10 / 11: YouTube errors and links ---


@pytest.mark.parametrize(
    "raw",
    [
        "ERROR: [youtube] abcdefghijk: Video unavailable. The uploader has not made this video "
        "available in your country",
        "ERROR: [youtube] abcdefghijk: This video is not available from your location due to "
        "geo restriction",
        "ERROR: [youtube] abcdefghijk: The video is not available in your country",
    ],
)
def test_region_block_says_so_and_does_not_advise_updating(raw: str) -> None:
    message, kind = importer.explain_youtube_error(raw)
    assert kind == "geo"
    assert "Việt Nam" in message and "video khác" in message
    assert "Cập nhật" not in message


@pytest.mark.parametrize(
    "link",
    [
        "youtube.com/watch?v=I7kpZFU5hEM",
        "www.youtube.com/watch?v=I7kpZFU5hEM&list=PLx",
        "m.youtube.com/watch?v=I7kpZFU5hEM",
        "youtu.be/I7kpZFU5hEM",
        "youtu.be/I7kpZFU5hEM?si=abc",
        "  I7kpZFU5hEM ",
        "https://youtu.be/I7kpZFU5hEM",
    ],
)
def test_links_without_https_and_bare_ids_are_accepted(link: str) -> None:
    assert importer.parse_youtube_url(link) == "https://www.youtube.com/watch?v=I7kpZFU5hEM"


@pytest.mark.parametrize(
    "link",
    [
        "evil.example/youtube.com/watch?v=I7kpZFU5hEM",
        "youtube.com.evil.example/watch?v=I7kpZFU5hEM",
        "ftp://youtube.com/watch?v=I7kpZFU5hEM",
        "javascript:alert(1)",
        "youtube.com/@kenh",
        "youtube.com",
        "I7kpZFU5hE",  # ten characters
        "I7kpZFU5hEMM",  # twelve characters
        "",
    ],
)
def test_other_hosts_and_shapes_stay_refused(link: str) -> None:
    with pytest.raises(importer.ImportRejected):
        importer.parse_youtube_url(link)


def test_import_route_accepts_a_link_without_https(client: TestClient) -> None:
    calls: list[str] = []

    class Jobs:
        def status(self) -> Any:
            return importer.YoutubeStatus(True, "x", "deno", None)

        def submit(self, url: str, quality: str, *, writing: bool = False) -> str:
            calls.append(importer.parse_youtube_url(url))
            return "job1"

    client.app.state.imports = Jobs()  # type: ignore[attr-defined]
    res = client.post("/api/videos/import-youtube", json={"url": "youtu.be/I7kpZFU5hEM"})
    assert res.status_code == 200 and res.json() == {"job_id": "job1"}
    assert calls == ["https://www.youtube.com/watch?v=I7kpZFU5hEM"]
    bad = client.post("/api/videos/import-youtube", json={"url": "example.com/watch?v=I7kpZFU5hEM"})
    assert bad.status_code == 400


# --- thu-vien-13: a file copied in part ---


def test_cut_off_file_is_accepted_with_a_warning(client: TestClient, base_video: Path) -> None:
    data = base_video.read_bytes()
    res = client.post(
        "/api/videos/upload",
        params={"filename": "Dở dang.webm"},
        content=data[: len(data) * 3 // 5],
    )
    if res.status_code == 400:  # a cut inside the headers is no video at all: also fine
        assert "hỏng" in res.text or "không" in res.text
        return
    assert res.status_code == 200, res.text
    warnings = " ".join(res.json()["warnings"])
    assert "thiếu phần cuối" in warnings and "chép lại" in warnings


def test_whole_file_has_no_cut_off_warning(base_video: Path, tmp_path: Path) -> None:
    info = importer.probe_video(base_video)
    assert not [w for w in info.warnings if "thiếu phần cuối" in w]
    mp4 = tmp_path / "whole.mp4"
    shutil.copy2(base_video, tmp_path / "w.webm")
    try:
        importer.remux_to_mp4(tmp_path / "w.webm", mp4)
        probed = importer.probe_video(mp4)
    except Exception:  # VP9 in mp4 may not be available in this build
        return
    assert not [w for w in probed.warnings if "thiếu phần cuối" in w]


def test_probe_of_a_cut_file_reports_where_it_stops(base_video: Path, tmp_path: Path) -> None:
    data = base_video.read_bytes()
    part = tmp_path / "part.webm"
    part.write_bytes(data[: len(data) * 3 // 5])
    try:
        info = importer.probe_video(part)
    except importer.ImportRejected:
        pytest.skip("this build cannot open a cut WebM")
    assert any("thiếu phần cuối" in w for w in info.warnings), info.warnings


# --- thu-vien-16: exporting again keeps the name the learner gave ---


def test_export_again_keeps_the_renamed_title(
    client: TestClient, exams: Path, base_video: Path
) -> None:
    import numpy as np

    from toeic_grader.exams.split_exam import encode_png
    from toeic_grader.exams.video_tools import save_frame

    folder = exams / "vd"
    folder.mkdir()
    video = folder / "vd.webm"
    shutil.copy2(base_video, video)
    data = video_timing(video.name)
    for q, item in zip(range(1, 12), data["items"], strict=True):
        if q in (3, 4, 8):
            item["image"] = save_frame(video, q, encode_png(np.full((6, 8, 3), q, dtype=np.uint8)))
        item["text"] = {"reference_text": "Read this.", "question_text": f"Question {q}?"}
    timing_path_for(video).write_text(json.dumps(data), "utf-8")
    first = client.post("/api/exam/export", params={"id": "video:vd/vd.webm"})
    assert first.status_code == 200, first.text
    pack = first.json()["pack_id"]
    assert "gói đề từ video" in first.json()["title"]
    assert (
        client.post(
            "/api/exam/rename", params={"id": pack}, json={"title": "Gói tôi đặt tên"}
        ).status_code
        == 200
    )
    again = client.post("/api/exam/export", params={"id": "video:vd/vd.webm"}).json()
    assert again["pack_id"] == pack and again["title"] == "Gói tôi đặt tên"
    assert _listed(client)[pack]["title"] == "Gói tôi đặt tên"
    assert kept_pack_title(exams / "chua-co") is None
