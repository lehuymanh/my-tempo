"""Rename, trash and restore exams (home page "⋯" menu)."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber, standard_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import manage, registry
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    return cfg


@pytest.fixture
def client(config: AppConfig) -> TestClient:
    return TestClient(create_app(config, fake_transcriber()), base_url=BASE, headers=ORIGIN)


def _video(exams: Path, folder: str = "de-1", timing: bool = True) -> str:
    d = exams / folder
    d.mkdir()
    (d / f"{folder}.mp4").write_bytes(b"fake")
    (d / "source.json").write_text("{}", "utf-8")
    (d / f"{folder}_assets").mkdir()
    (d / f"{folder}_assets" / "q3.png").write_bytes(b"png")
    if timing:
        (d / f"{folder}.timing.json").write_text(
            json.dumps(standard_timing(f"{folder}.mp4")), "utf-8"
        )
    return f"video:{folder}/{folder}.mp4"


def _exams(client: TestClient) -> dict[str, dict]:
    return {e["id"]: e for e in client.get("/api/exams").json()}


def test_clean_title():
    assert manage.clean_title("  Đề   số 2 ") == "Đề số 2"
    for bad in ["", "   ", "a" * 121, "x\x07y"]:
        with pytest.raises(manage.ManageRejected):
            manage.clean_title(bad)


def test_rename_pack_and_video(client: TestClient, config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams)
    res = client.post("/api/exam/rename", params={"id": "pack:mock-001"}, json={"title": " Đề A "})
    assert res.status_code == 200 and res.json()["title"] == "Đề A"
    res = client.post("/api/exam/rename", params={"id": vid}, json={"title": "Đề video B"})
    assert res.status_code == 200, res.text
    listed = _exams(client)
    assert listed["pack:mock-001"]["title"] == "Đề A"
    assert listed[vid]["title"] == "Đề video B" and listed[vid]["ready"] is True
    timing = json.loads((exams / "de-1" / "de-1.timing.json").read_text("utf-8"))
    assert timing["title"] == "Đề video B"

    bad = client.post("/api/exam/rename", params={"id": vid}, json={"title": "  "})
    assert bad.status_code == 400
    unknown = client.post("/api/exam/rename", params={"id": "video:x/y.mp4"}, json={"title": "a"})
    assert unknown.status_code == 404


def test_rename_wins_over_the_kept_title(client: TestClient, config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams, folder="3", timing=False)
    (exams / "3" / "source.json").write_text('{"title": "Tên gốc"}', "utf-8")
    assert _exams(client)[vid]["title"] == "Tên gốc"
    data = standard_timing("3.mp4")
    data.pop("title")
    (exams / "3" / "3.timing.json").write_text(json.dumps(data), "utf-8")
    assert _exams(client)[vid]["title"] == "Tên gốc"
    assert (
        client.post("/api/exam/rename", params={"id": vid}, json={"title": "Tên mới"}).status_code
        == 200
    )
    assert _exams(client)[vid]["title"] == "Tên mới"
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    assert vid not in _exams(client)
    assert client.post("/api/exam/restore", json={"token": token}).status_code == 200
    assert _exams(client)[vid]["title"] == "Tên mới"


def test_video_without_marks_is_renamed_in_its_source_file(client: TestClient, config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams, timing=False)
    res = client.post("/api/exam/rename", params={"id": vid}, json={"title": "Tên mới"})
    assert res.status_code == 200 and _exams(client)[vid]["title"] == "Tên mới"
    # A video that shares its folder has no source file of its own: it still needs marks.
    (exams / "de-1" / "khac.mp4").write_bytes(b"other")
    res = client.post(
        "/api/exam/rename", params={"id": "video:de-1/khac.mp4"}, json={"title": "Tên"}
    )
    assert res.status_code == 409 and "đánh dấu chỗ bắt đầu câu" in res.json()["detail"]


def test_delete_and_restore_video_exam(client: TestClient, config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams)
    sid = client.post("/api/sessions", json={"exam_id": vid}).json()["session_id"]

    res = client.delete("/api/exam", params={"id": vid})
    assert res.status_code == 200, res.text
    token = res.json()["token"]
    assert not (exams / "de-1").exists()  # the whole folder moved
    trashed = exams / manage.TRASH_DIR / token
    assert (trashed / "de-1" / "de-1.mp4").is_file()
    assert vid not in _exams(client)
    assert client.get(f"/api/sessions/{sid}").status_code == 200  # tests are kept

    res = client.post("/api/exam/restore", json={"token": token})
    assert res.status_code == 200 and res.json()["exam_id"] == vid
    assert (exams / "de-1" / "de-1_assets" / "q3.png").is_file()
    assert not trashed.exists()
    assert _exams(client)[vid]["ready"] is True
    # A second restore has nothing left to restore.
    assert client.post("/api/exam/restore", json={"token": token}).status_code == 404


def test_video_sharing_a_folder_moves_only_its_files(config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams, "chung")
    (exams / "chung" / "khac.mp4").write_bytes(b"other")
    entry = registry.find(exams, vid)
    out = manage.move_to_trash(exams, entry)
    left = sorted(p.name for p in (exams / "chung").iterdir())
    assert left == ["khac.mp4", "source.json"]
    manage.restore(exams, out["token"])
    assert (exams / "chung" / "chung.timing.json").is_file()


def test_builtin_sample_cannot_be_deleted(client: TestClient):
    assert _exams(client)["pack:mock-001"]["builtin"] is True
    res = client.delete("/api/exam", params={"id": "pack:mock-001"})
    assert res.status_code == 409 and "đề mẫu" in res.json()["detail"]


def test_restore_refuses_bad_tokens_and_taken_places(client: TestClient, config: AppConfig):
    exams = config.paths.resolved_exams_dir
    for bad in ["../x", "20260101T000000Z-zzzzzzzz", "abc"]:
        assert client.post("/api/exam/restore", json={"token": bad}).status_code in (400, 404)
    vid = _video(exams)
    token = client.delete("/api/exam", params={"id": vid}).json()["token"]
    (exams / "de-1").mkdir()  # something new took the old place
    res = client.post("/api/exam/restore", json={"token": token})
    assert res.status_code == 200 and res.json()["renamed"] is True  # comes back beside it
    assert list((exams / "de-1").iterdir()) == []  # what took the place was not touched
    assert (exams / "de-1-2" / "de-1-2.mp4").is_file()


def test_trash_is_purged_after_a_week(config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams)
    out = manage.move_to_trash(exams, registry.find(exams, vid))
    now = datetime.now(UTC)
    assert manage.purge_trash(exams, now=now + timedelta(days=6)) == []
    assert manage.purge_trash(exams, now=now + timedelta(days=8)) == [out["token"]]
    assert not (exams / manage.TRASH_DIR / out["token"]).exists()


def test_purge_trash_handles_naive_datetime(config: AppConfig):
    exams = config.paths.resolved_exams_dir
    vid = _video(exams)
    out = manage.move_to_trash(exams, registry.find(exams, vid))
    info_path = exams / manage.TRASH_DIR / out["token"] / manage.TRASH_INFO
    info = json.loads(info_path.read_text("utf-8"))
    info["deleted_at"] = "2020-01-01T00:00:00"
    info_path.write_text(json.dumps(info), "utf-8")
    assert manage.purge_trash(exams, now=datetime(2020, 1, 20, tzinfo=UTC)) == [out["token"]]
