"""may-cham: bài Speaking bị ngắt vẫn chấm được (finish-recorded), phân tích chạy tiếp khi bộ máy
mở lại (xem-lai-3), bài Nói giữ bản sao tranh và tài liệu của đề (xem-lai-6)."""

from __future__ import annotations

import json
import shutil
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from audio_synth import silence, to_wav_bytes, voice_like
from helpers import (
    SAMPLE_PACK,
    analyzed_session,
    copy_sample_pack,
    fake_transcriber,
    standard_timing,
    valid_grade,
    valid_summary,
)
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.db import connect
from toeic_grader.exams import registry
from toeic_grader.grading.store import GradeStore
from toeic_grader.paths import db_path
from toeic_grader.pipeline.runner import Analyzer
from toeic_grader.sessions import SessionStore
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}
RESP = {1: 45, 2: 45, 3: 30, 4: 30, 5: 15, 6: 15, 7: 30, 8: 15, 9: 15, 10: 30, 11: 60}


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    copy_sample_pack(cfg.paths.resolved_exams_dir)
    return cfg


def _wav(q: int) -> bytes:
    resp = float(RESP[q])
    return to_wav_bytes(
        np.concatenate([silence(0.8), voice_like(resp - 1.6, seed=q), silence(0.8)])
    )


def _pack_session(config: AppConfig, questions: list[int] | None = None) -> str:
    entry = registry.find(config.paths.resolved_exams_dir, "pack:mock-001")
    return SessionStore(config).create(entry, registry.load(entry), questions)


def _item_rows(config: AppConfig, sid: str) -> dict[int, dict]:
    conn = connect(db_path(config.paths.data_dir))
    try:
        rows = conn.execute("SELECT * FROM items WHERE session_id = ?", (sid,)).fetchall()
    finally:
        conn.close()
    return {int(r["q"]): dict(r) for r in rows}


def _wait_idle(app, timeout: float = 20.0) -> None:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if not app.state.analysis.busy():
            return
        time.sleep(0.05)
    raise AssertionError("hàng đợi phân tích không rảnh")


# --- phong-speaking-1: finish-recorded -------------------------------------------------------


def _client(config: AppConfig) -> TestClient:
    return TestClient(create_app(config, fake_transcriber()), base_url=BASE, headers=ORIGIN)


def _upload(client: TestClient, sid: str, q: int) -> None:
    res = client.post(
        f"/api/sessions/{sid}/items/{q}", files={"main": ("m.wav", _wav(q), "audio/wav")}
    )
    assert res.status_code == 200, res.text


def test_finish_recorded_drops_unrecorded_and_submits(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        for q in (1, 2, 3):
            _upload(client, sid, q)
        res = client.post(f"/api/sessions/{sid}/finish-recorded")
        assert res.status_code == 200, res.text
        assert res.json() == {"questions": [1, 2, 3], "dropped": [4, 5, 6, 7, 8, 9, 10, 11]}
        _wait_idle(client.app)
        info = client.get(f"/api/sessions/{sid}").json()
        assert info["completed_at"] and info["questions"] == [1, 2, 3] and info["practice"]
        assert info["status"] == "analyzed"
        assert [i["status"] for i in info["items"]] == ["analyzed"] * 3
        assert client.get(f"/api/sessions/{sid}/exam").json()["questions"] == [1, 2, 3]
        # đã nộp thì không ghi đè được nữa, và gọi lần hai bị từ chối
        up = client.post(
            f"/api/sessions/{sid}/items/1", files={"main": ("m.wav", _wav(1), "audio/wav")}
        )
        assert up.status_code == 400
        gone = client.post(
            f"/api/sessions/{sid}/items/4", files={"main": ("m.wav", _wav(4), "audio/wav")}
        )
        assert gone.status_code == 404  # the question is no longer part of the attempt
        again = client.post(f"/api/sessions/{sid}/finish-recorded")
        assert again.status_code == 400 and "đã nộp" in again.json()["detail"]


def test_finish_recorded_then_grading_uses_the_practice_scale(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        for q in (1, 5, 11):
            _upload(client, sid, q)
        client.post(f"/api/sessions/{sid}/finish-recorded")
        _wait_idle(client.app)
    store = GradeStore(config)
    assert store.unanalyzed(sid) == []
    for q in (1, 5, 11):
        store.save_item_grade(sid, q, valid_grade(q, 2), "mcp", None)
    out = store.save_summary(sid, valid_summary())
    assert out["scaled_range"] is None and "không quy đổi" in out["score_text"]
    assert out["raw_max"] == 6 + 3 + 5
    assert SessionStore(config).get(sid)["status"] == "graded"


def test_finish_recorded_session_is_gradable_through_mcp(config):
    import asyncio

    from mcp import Client

    from toeic_grader.mcp_server.server import build_server

    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        for q in (3, 4):
            _upload(client, sid, q)
        client.post(f"/api/sessions/{sid}/finish-recorded")
        _wait_idle(client.app)

    async def run() -> None:
        async with Client(build_server(config)) as mcp:
            listed = (await mcp.call_tool("list_sessions", {})).structured_content
            row = next(s for s in listed["sessions"] if s["session_id"] == sid)
            assert row["analyzed_questions"] == 2
            ov = (
                await mcp.call_tool("get_session_overview", {"session_id": sid})
            ).structured_content
            assert ov["ready_to_grade"] and ov["not_analyzed"] == []
            for q in (3, 4):
                res = await mcp.call_tool(
                    "submit_item_grade", {"session_id": sid, "q": q, "grade": valid_grade(q, 2)}
                )
                assert not res.is_error, res
            done = await mcp.call_tool(
                "submit_session_summary", {"session_id": sid, "summary": valid_summary()}
            )
            assert not done.is_error
            assert done.structured_content["scaled_range"] is None

    asyncio.run(run())


def test_finish_recorded_refusals(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        nothing = client.post(f"/api/sessions/{sid}/finish-recorded")
        assert nothing.status_code == 400 and "chưa ghi" in nothing.json()["detail"]
        assert client.get(f"/api/sessions/{sid}").json()["completed_at"] is None
        assert len(client.get(f"/api/sessions/{sid}").json()["items"]) == 11  # nothing dropped
        for q in range(1, 12):
            _upload(client, sid, q)
        full = client.post(f"/api/sessions/{sid}/finish-recorded")
        assert full.status_code == 400 and "đủ" in full.json()["detail"]
        assert client.get(f"/api/sessions/{sid}").json()["completed_at"] is None
        assert (
            client.post("/api/sessions/20200101-000000-abcdef/finish-recorded").status_code == 404
        )
        assert client.post("/api/sessions/..%2Fx/finish-recorded").status_code in (404, 400)
        _wait_idle(client.app)


def test_finish_recorded_refuses_a_submitted_practice_session(config):
    sid = analyzed_session(config, questions=[3, 11])
    with _client(config) as client:
        res = client.post(f"/api/sessions/{sid}/finish-recorded")
        assert res.status_code == 400 and "đã nộp" in res.json()["detail"]


def test_finish_recorded_removes_rows_of_dropped_questions(config):
    sid = _pack_session(config)
    store = SessionStore(config)
    store.save_item(sid, 2, _wav(2), None, {})
    store.save_self_check(sid, 7, ["Đủ ý"], 2, "", False)
    store.save_self_check(sid, 2, ["Đủ ý"], 2, "", False)
    out = store.finish_recorded(sid)
    assert out["questions"] == [2] and 7 in out["dropped"]
    assert sorted(_item_rows(config, sid)) == [2]
    assert list(store.self_checks(sid)) == [2]
    assert store.exam_snapshot(sid)["questions"] == [2]
    # the whole exam stays in the snapshot (a video needs every mark)
    assert len(store.exam_snapshot(sid)["data"]["items"]) == 11


# --- xem-lai-3: phân tích chạy tiếp khi bộ máy mở lại ---------------------------------------


def _recorded_session(config: AppConfig, qs: list[int], *, finish: bool) -> str:
    sid = _pack_session(config, qs)
    store = SessionStore(config)
    for q in qs:
        store.save_item(sid, q, _wav(q), None, {})
    if finish:
        store.finish(sid)
    return sid


def _start(config: AppConfig) -> TestClient:
    return TestClient(create_app(config, fake_transcriber()), base_url=BASE, headers=ORIGIN)


def test_submitted_session_stuck_at_recorded_is_analyzed_after_restart(config):
    sid = _recorded_session(config, [3, 4], finish=True)
    assert {r["status"] for r in _item_rows(config, sid).values()} == {"recorded"}
    with _start(config) as client:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            items = client.get(f"/api/sessions/{sid}/analysis").json()["items"]
            if all(i["status"] == "analyzed" for i in items):
                break
            time.sleep(0.1)
        assert [i["status"] for i in items] == ["analyzed", "analyzed"]
        assert client.get(f"/api/sessions/{sid}").json()["status"] == "analyzed"


def test_restart_does_not_touch_a_session_still_open_in_a_practice_room(config):
    open_now = _recorded_session(config, [3, 4], finish=False)  # vừa ghi, chưa nộp
    with _start(config) as client:
        _wait_idle(client.app)
        time.sleep(0.3)
        _wait_idle(client.app)
    assert {r["status"] for r in _item_rows(config, open_now).values()} == {"recorded"}


def test_restart_resumes_an_old_unsubmitted_session_in_immediate_mode(config):
    sid = _recorded_session(config, [3], finish=False)
    conn = connect(db_path(config.paths.data_dir))
    try:
        with conn:
            conn.execute(
                "UPDATE sessions SET updated_at = '2020-01-01T00:00:00.000000Z' WHERE id = ?",
                (sid,),
            )
    finally:
        conn.close()
    with _start(config) as client:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if _item_rows(config, sid)[3]["status"] == "analyzed":
                break
            time.sleep(0.1)
        assert _item_rows(config, sid)[3]["status"] == "analyzed"
        _wait_idle(client.app)


def test_restart_skips_questions_whose_audio_file_is_gone(config):
    sid = _recorded_session(config, [3, 4], finish=True)
    (config.paths.data_dir / "sessions" / sid / "audio" / "q3.wav").unlink()
    with _start(config) as client:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if _item_rows(config, sid)[4]["status"] == "analyzed":
                break
            time.sleep(0.1)
        _wait_idle(client.app)
    rows = _item_rows(config, sid)
    assert rows[4]["status"] == "analyzed" and rows[3]["status"] == "recorded"


def test_restart_scan_failure_never_stops_the_engine(config, monkeypatch):
    _recorded_session(config, [3], finish=True)

    def boom(*a, **k):
        raise RuntimeError("database is locked")

    monkeypatch.setattr("toeic_grader.pipeline.runner.Analyzer.stranded_jobs", boom)
    with _start(config) as client:
        assert client.get("/api/health").status_code == 200
        time.sleep(0.3)


def test_restart_does_not_delay_the_start(config, monkeypatch):
    _recorded_session(config, [3], finish=True)
    started = {}

    def slow(self, *a, **k):
        started["t"] = time.monotonic()
        time.sleep(1.0)
        return []

    monkeypatch.setattr("toeic_grader.pipeline.runner.Analyzer.stranded_jobs", slow)
    t0 = time.monotonic()
    with _start(config) as client:
        assert time.monotonic() - t0 < 0.8  # the scan runs in the background
        assert client.get("/api/health").status_code == 200


def test_restart_with_missing_model_ends_failed_with_a_reason(config):
    # The fixture refuses to load the ASR model, like a machine that has none and cannot fetch it.
    sid = _recorded_session(config, [3], finish=True)
    app = create_app(config, None)
    app.state.analysis.analyzer = Analyzer(config, None)
    with TestClient(app, base_url=BASE, headers=ORIGIN):
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if _item_rows(config, sid)[3]["status"] == "failed":
                break
            time.sleep(0.1)
    row = _item_rows(config, sid)[3]
    assert row["status"] == "failed" and row["analysis_error"]


# --- xem-lai-6: bản sao tranh và tài liệu trong phiên ---------------------------------------


def test_session_keeps_a_copy_of_pictures_and_document(config):
    sid = _pack_session(config)
    media = config.paths.data_dir / "sessions" / sid / "media"
    assert sorted(p.name for p in media.iterdir()) == [
        "q3_market.png",
        "q4_office.png",
        "q8_agenda.png",
    ]
    assert (media / "q3_market.png").read_bytes() == (SAMPLE_PACK / "q3_market.png").read_bytes()


def test_practice_session_copies_only_what_it_needs(config):
    sid = _pack_session(config, [3, 11])
    media = config.paths.data_dir / "sessions" / sid / "media"
    assert sorted(p.name for p in media.iterdir()) == ["q3_market.png"]
    # Q9 and Q10 share the document that the manifest ties to Q8
    sid = _pack_session(config, [10])
    media = config.paths.data_dir / "sessions" / sid / "media"
    assert sorted(p.name for p in media.iterdir()) == ["q8_agenda.png"]


def test_media_route_serves_the_copy_after_the_exam_is_deleted(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        shutil.rmtree(config.paths.resolved_exams_dir / "mock-001")
        res = client.get(f"/api/sessions/{sid}/media", params={"name": "q3_market.png"})
        assert res.status_code == 200
        assert res.content == (SAMPLE_PACK / "q3_market.png").read_bytes()
        assert (
            client.get(f"/api/sessions/{sid}/media", params={"name": "q8_agenda.png"}).status_code
            == 200
        )
        assert (
            client.get(f"/api/sessions/{sid}/media", params={"name": "nope.png"}).status_code == 404
        )


def test_media_route_refuses_paths_outside_the_copy(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        for bad in ("../exam.json", "..\\exam.json", "/etc/passwd", "audio/q3.wav", ""):
            res = client.get(f"/api/sessions/{sid}/media", params={"name": bad})
            assert res.status_code == 404, bad
        assert (
            client.get(
                "/api/sessions/20200101-000000-abcdef/media", params={"name": "a.png"}
            ).status_code
            == 404
        )


def test_old_session_without_a_copy_falls_back_to_the_library_exam(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        shutil.rmtree(config.paths.data_dir / "sessions" / sid / "media")  # a 2.9.0 session
        res = client.get(f"/api/sessions/{sid}/media", params={"name": "q4_office.png"})
        assert res.status_code == 200
        assert res.content == (SAMPLE_PACK / "q4_office.png").read_bytes()
        # a name the exam does not reference is still refused
        assert (
            client.get(f"/api/sessions/{sid}/media", params={"name": "manifest.json"}).status_code
            == 404
        )
        shutil.rmtree(config.paths.resolved_exams_dir / "mock-001")
        assert (
            client.get(f"/api/sessions/{sid}/media", params={"name": "q4_office.png"}).status_code
            == 404
        )


def test_deleting_a_session_removes_its_copy(config):
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "pack:mock-001"}).json()["session_id"]
        folder = config.paths.data_dir / "sessions" / sid
        assert (folder / "media").is_dir()
        assert client.delete(f"/api/sessions/{sid}").status_code == 200
        assert not folder.exists()


def test_a_picture_that_cannot_be_copied_does_not_stop_the_session(config, monkeypatch):
    real = shutil.copy2

    def flaky(src, dst, *a, **k):
        if Path(src).name == "q3_market.png":
            raise PermissionError("locked")
        return real(src, dst, *a, **k)

    monkeypatch.setattr("toeic_grader.sessions.shutil.copy2", flaky)
    sid = _pack_session(config)  # still created
    media = config.paths.data_dir / "sessions" / sid / "media"
    assert sorted(p.name for p in media.iterdir()) == ["q4_office.png", "q8_agenda.png"]


def test_video_session_copies_question_pictures_but_never_the_video(config):
    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(b"fake")
    assets = vids / "de_assets"
    assets.mkdir()
    shutil.copy(SAMPLE_PACK / "q3_market.png", assets / "q3.png")
    shutil.copy(SAMPLE_PACK / "q8_agenda.png", assets / "q8-0123abcd.png")
    timing = standard_timing("de.mp4")
    timing["items"][2]["image"] = "de_assets/q3.png"
    timing["items"][7]["image"] = "de_assets/q8-0123abcd.png"
    (vids / "de.timing.json").write_text(json.dumps(timing), encoding="utf-8")
    with _client(config) as client:
        sid = client.post("/api/sessions", json={"exam_id": "video:videos/de.mp4"}).json()[
            "session_id"
        ]
        media = config.paths.data_dir / "sessions" / sid / "media"
        assert sorted(p.name for p in media.iterdir()) == ["q3.png", "q8-0123abcd.png"]
        for name in ("q3.png", "q8-0123abcd.png"):
            res = client.get(f"/api/sessions/{sid}/media", params={"name": name})
            assert res.status_code == 200 and res.content[:4] == b"\x89PNG"
        # the exam (and its video) is deleted: the copy still serves
        shutil.rmtree(vids)
        res = client.get(f"/api/sessions/{sid}/media", params={"name": "de_assets/q3.png"})
        assert res.status_code == 200 and res.content[:4] == b"\x89PNG"
