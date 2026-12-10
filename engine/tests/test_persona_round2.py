"""Persona round 2 (backend): Speaking re-upload onto a locked or read-only recording (W4-B2)."""

from __future__ import annotations

import json
import os
import stat
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber, wav_bytes
from toeic_grader.config import AppConfig, PathsConfig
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


def _session(client: TestClient) -> str:
    res = client.post("/api/sessions", json={"exam_id": "pack:mock-001"})
    assert res.status_code == 200, res.text
    return res.json()["session_id"]


def _upload(client: TestClient, sid: str, q: int, seconds: float, tail: bytes | None = None):
    files = {"main": ("main.wav", wav_bytes(seconds, noise=0.002), "audio/wav")}
    if tail is not None:
        files["tail"] = ("tail.wav", tail, "audio/wav")
    return client.post(
        f"/api/sessions/{sid}/items/{q}", files=files, data={"meta": json.dumps({"x": 1})}
    )


def _assert_unchanged(client: TestClient, sid: str, audio: Path, before: bytes) -> None:
    assert (audio / "q1.wav").read_bytes() == before
    assert not (audio / "q1_tail.wav").exists(), "no orphan tail next to the old take"
    assert not [p.name for p in audio.iterdir() if p.name.startswith(".")], "no temp files left"
    item = next(i for i in client.get(f"/api/sessions/{sid}").json()["items"] if i["q"] == 1)
    assert item["has_tail"] is False
    assert item["duration_s"] == 45.0, "the old take's data stays"


@pytest.mark.skipif(sys.platform != "win32", reason="read-only files block replacement on Windows")
def test_reupload_onto_read_only_recording_is_409_and_changes_nothing(
    client: TestClient, config: AppConfig
):
    sid = _session(client)
    assert _upload(client, sid, 1, 45.0).status_code == 200
    assert client.app.state.analysis.wait_idle(30)
    audio = config.paths.data_dir / "sessions" / sid / "audio"
    before = (audio / "q1.wav").read_bytes()
    os.chmod(audio / "q1.wav", stat.S_IREAD)
    try:
        res = _upload(client, sid, 1, 44.0, tail=wav_bytes(2.0, noise=0.002))
        assert res.status_code == 409, res.text
        assert "mở ở chỗ khác" in res.json()["detail"]
        _assert_unchanged(client, sid, audio, before)
    finally:
        os.chmod(audio / "q1.wav", stat.S_IREAD | stat.S_IWRITE)
    assert _upload(client, sid, 1, 44.0).status_code == 200  # unlocked: the retry goes through


def test_reupload_onto_locked_recording_is_409_and_changes_nothing(
    client: TestClient, config: AppConfig, monkeypatch: pytest.MonkeyPatch
):
    """Antivirus or a media player holds q1.wav open: writing it fails with PermissionError."""
    sid = _session(client)
    assert _upload(client, sid, 1, 45.0).status_code == 200
    assert client.app.state.analysis.wait_idle(30)
    audio = config.paths.data_dir / "sessions" / sid / "audio"
    before = (audio / "q1.wav").read_bytes()
    real_write = Path.write_bytes

    def locked(self: Path, data: bytes) -> int:
        if self.name == "q1.wav":
            raise PermissionError(13, "The process cannot access the file", str(self))
        return real_write(self, data)

    monkeypatch.setattr(Path, "write_bytes", locked)
    res = _upload(client, sid, 1, 44.0, tail=wav_bytes(2.0, noise=0.002))
    assert res.status_code == 409, res.text
    _assert_unchanged(client, sid, audio, before)
