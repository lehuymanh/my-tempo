"""Round 2 (may-de): split without the speech model, /exam/transcribe, picture files that are never
overwritten, duration without ffprobe, Vietnamese export messages, safe re-export."""

from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber, make_test_video, video_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import timing as timing_mod
from toeic_grader.exams import video_tools
from toeic_grader.exams.auto_split import AutoSplitter
from toeic_grader.exams.common import ExamError, ValidationReport
from toeic_grader.exams.split_exam import SplitJobs, encode_png
from toeic_grader.exams.timing import timing_path_for
from toeic_grader.exams.timings import STANDARD
from toeic_grader.exams.video_tools import export_pack, save_frame
from toeic_grader.pipeline.asr import ModelUnavailable
from toeic_grader.web.server import create_app

av = pytest.importorskip("av")
ORIGIN = "http://127.0.0.1:8765"


@pytest.fixture(scope="module")
def _base_video(tmp_path_factory: pytest.TempPathFactory) -> Path:
    path = tmp_path_factory.mktemp("base") / "mock.webm"
    make_test_video(path)
    return path


@pytest.fixture()
def video(tmp_path: Path, _base_video: Path) -> Path:
    folder = tmp_path / "exams" / "videos"
    folder.mkdir(parents=True)
    path = folder / "mock.webm"
    shutil.copy2(_base_video, path)
    return path


def _client(video: Path, tmp_path: Path, transcriber: Any = None) -> TestClient:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=video.parent.parent))
    return TestClient(
        create_app(cfg, transcriber or fake_transcriber("Hello there")),
        base_url=ORIGIN,
        headers={"Origin": ORIGIN},
    )


def _png(color: int) -> bytes:
    import numpy as np

    return encode_png(np.full((6, 8, 3), color, dtype=np.uint8))


def _no_model(calls: list[int] | None = None) -> Any:
    def run(audio: Any) -> Any:
        if calls is not None:
            calls.append(1)
        raise ModelUnavailable("small")

    return run


def _complete(video: Path) -> dict[str, Any]:
    timing = video_timing(video.name)
    for item in timing["items"]:
        q = item["q"]
        item["prep_s"] = STANDARD[q].prep_s
        item["resp_s"] = STANDARD[q].resp_s
        if q in (1, 2):
            item["text"] = {"reference_text": f"Passage {q} to read aloud."}
        elif q in (3, 4, 8):
            item["image"] = save_frame(video, q, _png(q))
        if q >= 5:
            item["text"] = {"question_text": f"What is question {q}?"}
    timing.pop("custom_timing")
    return timing


# --- point 7: split without the speech model -------------------------------------------------


def test_split_without_model_keeps_pictures_and_tries_the_model_once(video: Path) -> None:
    calls: list[int] = []
    items = video_timing(video.name)["items"]
    jobs = SplitJobs()
    job = jobs.get(jobs.submit(video, items, _no_model(calls), background=False))
    assert job is not None and job["state"] == "done", job
    got = {i["q"]: i for i in job["items"]}
    for q in (3, 4, 8):
        assert got[q]["image"].startswith(f"mock_assets/q{q}")
        assert (video.parent / got[q]["image"]).is_file()
    assert len(calls) == 1  # no new try for every clip
    assert job["done"] == job["total"]
    assert job["model_missing"] is True
    assert len(job["problems"]) == 1
    message = job["problems"][0]
    assert "mô hình nghe" in message and "gõ" in message and "sau" in message
    assert "ModelUnavailable" not in message


def test_auto_split_without_model_still_fills_pictures(video: Path) -> None:
    data = video_timing(video.name)
    timing_path_for(video).write_text(json.dumps(data), encoding="utf-8")
    splitter = AutoSplitter(SplitJobs(), _no_model(), background=False, low_priority=False)
    assert splitter.start(video) is not None
    saved = {i["q"]: i for i in json.loads(timing_path_for(video).read_text("utf-8"))["items"]}
    assert all(saved[q].get("image") for q in (3, 4, 8))
    status = splitter.status(video)
    assert status is not None and status["state"] == "done"
    assert status["model_missing"] is True and status["problems"]


# --- point 8 ---------------------------------------------------------------------------------


def test_transcribe_without_model_says_so(video: Path, tmp_path: Path) -> None:
    client = _client(video, tmp_path, _no_model())
    res = client.post(
        "/api/exam/transcribe", params={"id": "video:videos/mock.webm"}, json={"segments": [[0, 1]]}
    )
    assert res.status_code == 503, res.text
    assert "mô hình nghe" in json.dumps(res.json(), ensure_ascii=False)
    assert "Lỗi nội bộ" not in res.text


# --- point 9: pictures never overwritten -----------------------------------------------------


def test_save_frame_names_by_content_and_keeps_older_pictures(video: Path) -> None:
    a = save_frame(video, 3, _png(10))
    b = save_frame(video, 3, _png(20))
    assert a != b and a == save_frame(video, 3, _png(10))
    pattern = r"mock_assets/q3-[0-9a-f]{8}\.png"
    import re

    assert re.fullmatch(pattern, a) and re.fullmatch(pattern, b)
    assert (video.parent / a).is_file() and (video.parent / b).is_file()


def test_frame_routes_keep_old_pictures_and_serve_by_name(video: Path, tmp_path: Path) -> None:
    client = _client(video, tmp_path)
    exam = "video:videos/mock.webm"
    legacy = video.parent / "mock_assets" / "q3.png"
    legacy.parent.mkdir()
    legacy.write_bytes(_png(1))
    full = legacy.with_name("q3_full.png")
    full.write_bytes(_png(2))
    post = {"Content-Type": "image/png", "Origin": ORIGIN}
    r1 = client.post("/api/exam/frame", params={"id": exam, "q": 3}, content=_png(30), headers=post)
    r2 = client.post("/api/exam/frame", params={"id": exam, "q": 3}, content=_png(40), headers=post)
    img1, img2 = r1.json()["image"], r2.json()["image"]
    assert img1 != img2 and full.is_file() and legacy.is_file()
    for img, color in ((img1, 30), (img2, 40)):
        got = client.get("/api/exam/frame", params={"id": exam, "q": 3, "image": img})
        assert got.status_code == 200 and got.content == _png(color)
    # without "image": the one the saved timing file names, else q3.png
    assert client.get("/api/exam/frame", params={"id": exam, "q": 3}).content == _png(1)
    data = _complete(video)
    next(i for i in data["items"] if i["q"] == 3)["image"] = img2
    timing_path_for(video).write_text(json.dumps(data), encoding="utf-8")
    assert client.get("/api/exam/frame", params={"id": exam, "q": 3}).content == _png(40)
    # the uncropped copy and the old q3.png are still reachable by name
    assert client.get(
        "/api/exam/frame", params={"id": exam, "q": 3, "image": "mock_assets/q3.png"}
    ).content == _png(1)
    assert client.get(
        "/api/exam/frame", params={"id": exam, "q": 3, "image": "mock_assets/q3_full.png"}
    ).content == _png(2)


@pytest.mark.parametrize(
    "image",
    [
        "../mock.webm",
        "mock_assets/../mock.timing.json",
        "other_assets/q3.png",
        "mock_assets/q4.png",  # another question's picture
        "mock_assets/q3-zzzzzzzz.png",
        "mock_assets/q3.png/../q3.png",
        "mock_assets\\q3.png",
        "/etc/passwd",
        "mock_assets/q3-0123456789.png",
        "mock_assets/q5.png",
    ],
)
def test_frame_image_name_is_checked(video: Path, tmp_path: Path, image: str) -> None:
    client = _client(video, tmp_path)
    assets = video.parent / "mock_assets"
    assets.mkdir()
    (assets / "q3.png").write_bytes(_png(1))
    (assets / "q4.png").write_bytes(_png(1))
    res = client.get(
        "/api/exam/frame", params={"id": "video:videos/mock.webm", "q": 3, "image": image}
    )
    assert res.status_code == 404, image


def test_old_unreferenced_pictures_are_cleaned_when_a_new_one_is_taken(
    video: Path, tmp_path: Path
) -> None:
    client = _client(video, tmp_path)
    exam = "video:videos/mock.webm"
    assets = video.parent / "mock_assets"
    assets.mkdir()
    old_free, old_used, young_free, draft_free = (
        assets / n
        for n in ("q3-aaaaaaaa.png", "q3-bbbbbbbb.png", "q4-cccccccc.png", "q3-dddddddd.png")
    )
    legacy = assets / "q3.png"
    for p in (old_free, old_used, young_free, draft_free, legacy):
        p.write_bytes(_png(5))
    long_ago = time.time() - 40 * 24 * 3600
    for p in (old_free, old_used, legacy):
        os.utime(p, (long_ago, long_ago))
    days_ago = time.time() - 3 * 24 * 3600  # an unsaved draft in the browser may live this long
    os.utime(draft_free, (days_ago, days_ago))
    data = _complete(video)
    next(i for i in data["items"] if i["q"] == 3)["image"] = "mock_assets/q3-bbbbbbbb.png"
    timing_path_for(video).write_text(json.dumps(data), encoding="utf-8")
    res = client.post(
        "/api/exam/frame",
        params={"id": exam, "q": 3},
        content=_png(99),
        headers={"Content-Type": "image/png", "Origin": ORIGIN},
    )
    assert res.status_code == 200
    assert not old_free.exists()  # 40 days old and nobody refers to it
    assert old_used.exists()  # the saved timing file names it
    assert young_free.exists()  # young: an open page may still need it
    assert draft_free.exists()  # a few days old: the marker page keeps its draft that long
    assert legacy.exists()  # old name pattern: never removed
    assert (video.parent / res.json()["image"]).exists()


# --- point 11: duration without ffprobe ------------------------------------------------------


def test_duration_is_read_with_pyav_when_ffprobe_is_missing(
    video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(timing_mod.shutil, "which", lambda name: None)
    duration = timing_mod.probe_duration(video)
    assert duration is not None and 20 < duration < 400
    data = video_timing(video.name)
    data["items"][10]["play"] = [[duration + 30, duration + 31]]
    data["items"][10]["sample_answer"] = []
    data["items"][10]["teacher_review"] = []
    report = ValidationReport()
    timing_mod.validate_timing_data(data, video.parent, report)
    assert any("vượt quá độ dài video" in e for e in report.errors), report.errors
    assert not any("ffprobe" in w for w in report.warnings)


def test_unreadable_duration_stays_a_plain_warning(
    video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(timing_mod.shutil, "which", lambda name: None)
    monkeypatch.setattr(timing_mod, "_duration_with_pyav", lambda path: None)
    report = ValidationReport()
    timing_mod.validate_timing_data(video_timing(video.name), video.parent, report)
    assert report.ok, report.errors
    assert any("độ dài video" in w for w in report.warnings)
    assert not any("ffprobe" in w for w in report.warnings)


# --- point 13: Vietnamese export messages ----------------------------------------------------


def test_export_messages_use_plain_vietnamese(video: Path, tmp_path: Path) -> None:
    timing_path_for(video).write_text(json.dumps(video_timing(video.name)), encoding="utf-8")
    with pytest.raises(ExamError) as exc:
        export_pack(video, tmp_path / "out")
    errors = exc.value.report.errors
    assert any("câu 1: chưa có đoạn văn để đọc" in e for e in errors), errors
    assert any("câu 5: chưa có câu hỏi" in e for e in errors), errors
    joined = " ".join(errors)
    assert "reference_text" not in joined and "question_text" not in joined


# --- point 18: re-export never destroys the old pack -----------------------------------------


def _export_ready(video: Path) -> Path:
    timing_path_for(video).write_text(json.dumps(_complete(video)), encoding="utf-8")
    out = video.parent.parent
    target, _ = export_pack(video, out)
    return target


def test_reexport_replaces_the_pack_and_leaves_nothing_behind(video: Path) -> None:
    target = _export_ready(video)
    (target / "marker.txt").write_text("old pack", "utf-8")
    target2, _ = export_pack(video, video.parent.parent)
    assert target2 == target and not (target / "marker.txt").exists()
    assert (target / "manifest.json").is_file()
    leftovers = [p.name for p in target.parent.iterdir() if p.name not in ("videos", target.name)]
    assert leftovers == []


def test_reexport_keeps_the_old_pack_when_it_cannot_be_moved(
    video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = _export_ready(video)
    (target / "marker.txt").write_text("old pack", "utf-8")
    real_rename = Path.rename

    def held(self: Path, dest: Any) -> Path:
        if self == target:  # Windows: a file inside is open elsewhere
            raise PermissionError("held open")
        return real_rename(self, dest)

    monkeypatch.setattr(Path, "rename", held)
    with pytest.raises(ExamError) as exc:
        export_pack(video, video.parent.parent)
    assert "đang mở" in str(exc.value) or "đóng" in str(exc.value)
    assert (target / "marker.txt").read_text("utf-8") == "old pack"
    assert (target / "manifest.json").is_file()
    assert not [p for p in target.parent.iterdir() if p.name.endswith((".tmp", ".new", ".old"))]


def test_reexport_puts_the_old_pack_back_when_the_new_one_cannot_be_placed(
    video: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = _export_ready(video)
    (target / "marker.txt").write_text("old pack", "utf-8")
    real_rename = Path.rename

    def flaky(self: Path, dest: Any) -> Path:
        if Path(dest) == target and self != target and not self.name.endswith(".old"):
            raise PermissionError("antivirus")
        return real_rename(self, dest)

    monkeypatch.setattr(Path, "rename", flaky)
    with pytest.raises(ExamError):
        export_pack(video, video.parent.parent)
    assert (target / "marker.txt").read_text("utf-8") == "old pack"


def test_reexport_cleans_leftovers_of_earlier_failures(video: Path) -> None:
    out = video.parent.parent
    target = _export_ready(video)
    legacy_tmp = out / (target.name + ".tmp")
    (legacy_tmp / "x").mkdir(parents=True)
    old = out / f".{target.name}.old"
    old.mkdir()
    (old / "manifest.json").write_text("{}", "utf-8")
    export_pack(video, out)
    assert not legacy_tmp.exists() and not old.exists()
    # the old pack was moved aside and never put back: it is restored before exporting
    shutil.rmtree(target)
    old.mkdir()
    (old / "manifest.json").write_text("{}", "utf-8")
    export_pack(video, out)
    assert (target / "manifest.json").is_file() and not old.exists()


def test_export_route_answers_a_clear_message_when_the_pack_is_held(
    video: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = _export_ready(video)
    client = _client(video, tmp_path)
    real_rename = Path.rename

    def held(self: Path, dest: Any) -> Path:
        if self == target:
            raise PermissionError("held open")
        return real_rename(self, dest)

    monkeypatch.setattr(Path, "rename", held)
    res = client.post("/api/exam/export", params={"id": "video:videos/mock.webm"})
    assert res.status_code == 422, res.text
    assert "Gói cũ vẫn còn nguyên" in json.dumps(res.json(), ensure_ascii=False)
    assert video_tools.assets_dir(video).name == "mock_assets"
