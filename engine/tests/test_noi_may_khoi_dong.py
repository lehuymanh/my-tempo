"""Khởi động lại bộ máy: câu kẹt không tự tải mô hình nghe; MCP lấy tranh từ bản sao trong phiên."""

from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack
from test_may_cham import (
    BASE,
    ORIGIN,
    _item_rows,
    _recorded_session,
    fake_transcriber,
)
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.pipeline.asr import AsrEngine
from toeic_grader.pipeline.runner import Analyzer
from toeic_grader.web.server import create_app

INTERRUPTED = "Phân tích bị gián đoạn. Bấm Phân tích lại."


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    return cfg


def _start_with_real_engine(config: AppConfig) -> TestClient:
    app = create_app(config, None)
    app.state.analysis.analyzer = Analyzer(config, None)  # the real AsrEngine, no fake transcriber
    return TestClient(app, base_url=BASE, headers=ORIGIN)


def _wait_status(config: AppConfig, sid: str, q: int, status: str) -> None:
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if _item_rows(config, sid)[q]["status"] == status:
            return
        time.sleep(0.05)


def test_restart_without_the_model_fails_the_questions_and_never_downloads(
    config,
    monkeypatch,
):
    loads: list[bool] = []

    def spy(self, local_only: bool = False):
        loads.append(local_only)
        raise RuntimeError("tải mô hình")

    monkeypatch.setattr(AsrEngine, "_load", spy)
    monkeypatch.setattr(AsrEngine, "model_ready", lambda self: False)
    sid = _recorded_session(config, [3, 4], finish=True)
    with _start_with_real_engine(config):
        _wait_status(config, sid, 3, "failed")
        _wait_status(config, sid, 4, "failed")
        time.sleep(0.3)
    rows = _item_rows(config, sid)
    assert [rows[q]["status"] for q in (3, 4)] == ["failed", "failed"]
    assert {rows[q]["analysis_error"] for q in (3, 4)} == {INTERRUPTED}
    assert loads == [], "the engine must not try to load or download the model by itself"


def test_restart_with_the_model_on_this_computer_analyzes_again(
    config,
    monkeypatch,
):
    monkeypatch.setattr(AsrEngine, "model_ready", lambda self: True)
    sid = _recorded_session(config, [3], finish=True)
    app = create_app(config, fake_transcriber())
    with TestClient(app, base_url=BASE, headers=ORIGIN):
        _wait_status(config, sid, 3, "analyzed")
    assert _item_rows(config, sid)[3]["status"] == "analyzed"


# --- MCP: tranh câu 3, 4, 8 lấy từ bản sao trong phiên trước, rồi mới tới đề ---------------------


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.mark.anyio
async def test_mcp_pictures_come_from_the_copy_kept_with_the_session(tmp_path):
    import shutil

    from mcp import Client

    from helpers import analyzed_session
    from toeic_grader.config import PathsConfig
    from toeic_grader.mcp_server.server import build_server

    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    sid = analyzed_session(cfg)
    shutil.rmtree(cfg.paths.resolved_exams_dir / "mock-001")  # the exam left the library
    async with Client(build_server(cfg)) as client:
        for q, label in ((3, "picture"), (4, "picture"), (8, "document"), (9, "document")):
            res = await client.call_tool("get_item_evidence", {"session_id": sid, "q": q})
            assert not res.is_error
            assert res.structured_content["images"] == [label], q
            assert sum(c.type == "image" for c in res.content) == 1, q


@pytest.mark.anyio
async def test_mcp_pictures_fall_back_to_the_exam_for_an_older_session(tmp_path):
    import shutil

    from mcp import Client

    from helpers import analyzed_session
    from toeic_grader.config import PathsConfig
    from toeic_grader.mcp_server.server import build_server

    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    sid = analyzed_session(cfg)
    shutil.rmtree(cfg.paths.data_dir / "sessions" / sid / "media")  # made by 2.9.0: no copy
    async with Client(build_server(cfg)) as client:
        res = await client.call_tool("get_item_evidence", {"session_id": sid, "q": 3})
        assert res.structured_content["images"] == ["picture"]


# --- YouTube: cảnh báo video bị thiếu phần cuối cũng được trả về ---------------------------------


def test_youtube_import_returns_the_cut_off_warning(tmp_path, monkeypatch):
    import video_gen
    from toeic_grader.exams import importer

    monkeypatch.setattr(importer, "_decoded_until", lambda container, audio, duration: 3.0)
    mgr = importer.ImportJobs(tmp_path / "exams", ydl_factory=video_gen.FakeYdlFactory())
    job_id = mgr.submit("https://www.youtube.com/watch?v=I7kpZFU5hEM", "fast")
    deadline = time.monotonic() + 30
    info = mgr.get(job_id)
    while info["state"] in importer.ACTIVE_STATES and time.monotonic() < deadline:
        time.sleep(0.05)
        info = mgr.get(job_id)
    assert info["state"] == "done", info
    assert any("thiếu phần cuối" in w for w in info["warnings"]), info
    assert "thiếu phần cuối" in info["message"]
