from __future__ import annotations

import json
import sys
import threading
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import video_gen
from helpers import copy_sample_pack, fake_transcriber, standard_timing, wav_bytes
from toeic_grader.config import AppConfig, ImportConfig, PathsConfig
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


RESP = {1: 45, 2: 45, 3: 30, 4: 30, 5: 15, 6: 15, 7: 30, 8: 15, 9: 15, 10: 30, 11: 60}


def test_no_legacy_static_ui(client: TestClient):
    for path in ("/", "/index.html", "/js/recorder-worklet.js"):
        assert client.get(path).status_code == 404, path
    assert client.get("/api/health").status_code == 200


def test_health_reports_busy_while_a_job_runs(client: TestClient):
    """Nhịp's server (--tu-tat) stays up while the engine is busy: /api/health says so."""
    state = client.app.state
    first = client.get("/api/health").json()
    assert first["busy"] is False and first["app"] and first["version"]
    state.analysis._pending.add(("s1", 1))
    assert client.get("/api/health").json()["busy"] is True
    state.analysis._pending.clear()
    assert client.get("/api/health").json()["busy"] is False

    class Running:
        state = "running"

    state.claude_code._jobs["j1"] = Running()
    assert client.get("/api/health").json()["busy"] is True
    state.claude_code._jobs.clear()
    state.api_grader._jobs["j2"] = Running()
    assert client.get("/api/health").json()["busy"] is True
    state.api_grader._jobs.clear()
    assert client.get("/api/health").json()["busy"] is False


def test_health_busy_while_an_import_or_split_runs(client: TestClient):
    """A YouTube import or an auto split in progress must keep Nhịp from stopping the engine."""
    from toeic_grader.exams.importer import JobInfo
    from toeic_grader.exams.split_exam import SplitJob

    state = client.app.state
    assert client.get("/api/health").json()["busy"] is False
    state.imports._jobs["i1"] = JobInfo("i1", "u", "fast", state="downloading")
    assert client.get("/api/health").json()["busy"] is True
    state.imports._jobs["i1"].state = "done"
    assert client.get("/api/health").json()["busy"] is False
    state.splits._jobs["s1"] = SplitJob("s1", total=3)
    assert client.get("/api/health").json()["busy"] is True
    state.splits._jobs["s1"].state = "done"
    assert client.get("/api/health").json()["busy"] is False


def test_save_timing_writes_atomically(config: AppConfig, monkeypatch: pytest.MonkeyPatch):
    import os

    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(b"fake")
    (vids / "de.timing.json").write_text('{"keep": 1}', encoding="utf-8")

    def boom(src, dst):
        raise OSError("crash mid-write")

    monkeypatch.setattr(os, "replace", boom)
    app = create_app(config, fake_transcriber())
    client = TestClient(app, base_url=BASE, headers=ORIGIN, raise_server_exceptions=False)
    res = client.put(
        "/api/exam/timing", params={"id": "video:videos/de.mp4"}, json=standard_timing("de.mp4")
    )
    assert res.status_code >= 500
    assert (vids / "de.timing.json").read_text("utf-8") == '{"keep": 1}'
    assert sorted(p.name for p in vids.iterdir()) == ["de.mp4", "de.timing.json"]


def test_bad_requests_are_400_not_500(client: TestClient):
    res = client.post(
        "/api/sessions", content=b"{not json", headers={"Content-Type": "application/json"}
    )
    assert res.status_code == 400, res.text
    sid = _session(client)
    files = {"main": ("main.wav", wav_bytes(1.0)[:-1], "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/1", files=files).status_code == 400


def test_blocking_handlers_run_off_the_event_loop(
    client: TestClient, config: AppConfig, monkeypatch: pytest.MonkeyPatch
):
    """ffprobe, SQLite and file writes must not stall every other request (threadpool)."""
    import asyncio

    from toeic_grader.sessions import SessionStore
    from toeic_grader.web import api

    on_loop: dict[str, bool] = {}

    def loop_running() -> bool:
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            return False
        return True

    real_validate = api.validate_timing_data
    real_save = SessionStore.save_item

    def validate(*args, **kwargs):
        on_loop["save_timing"] = loop_running()
        return real_validate(*args, **kwargs)

    def save_item(self, *args, **kwargs):
        on_loop["upload_item"] = loop_running()
        return real_save(self, *args, **kwargs)

    monkeypatch.setattr(api, "validate_timing_data", validate)
    monkeypatch.setattr(SessionStore, "save_item", save_item)
    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(b"fake")
    res = client.put(
        "/api/exam/timing", params={"id": "video:videos/de.mp4"}, json=standard_timing("de.mp4")
    )
    assert res.status_code == 200, res.text
    assert _upload(client, _session(client), 1, 2.0).status_code == 200
    assert on_loop == {"save_timing": False, "upload_item": False}


def test_config_exposes_structure(client: TestClient):
    data = client.get("/api/config").json()
    assert data["structure"]["questions"]["11"]["resp_s"] == 60
    assert data["recording"]["grace_s"] == 2.0


def test_list_and_get_exam(client: TestClient):
    exams = client.get("/api/exams").json()
    assert [e["id"] for e in exams] == ["pack:mock-001"]
    exam = client.get("/api/exam", params={"id": "pack:mock-001"}).json()
    assert exam["data"]["items"][0]["q"] == 1
    assert client.get("/api/exam", params={"id": "pack:nope"}).status_code == 404


def test_media_only_serves_referenced_files(client: TestClient, config: AppConfig):
    ok = client.get("/api/exam/media", params={"id": "pack:mock-001", "name": "q3_market.png"})
    assert ok.status_code == 200 and ok.headers["content-type"] == "image/png"
    for name in ("manifest.json", "../mock-001/q3_market.png", "/etc/passwd"):
        res = client.get("/api/exam/media", params={"id": "pack:mock-001", "name": name})
        assert res.status_code == 404, name


def test_full_session_flow(client: TestClient, config: AppConfig):
    sid = _session(client)
    for q in range(1, 12):
        res = _upload(client, sid, q, RESP[q])
        assert res.status_code == 200, res.text
        assert res.json()["flags"] == []
    detail = client.get(f"/api/sessions/{sid}").json()
    assert detail["mode"] == "pack" and detail["status"] == "recorded"
    # Analysis runs in the background, so the status may already be "analyzed".
    assert all(i["has_audio"] for i in detail["items"])
    assert client.post(f"/api/sessions/{sid}/finish").json() == {"finished": True}
    audio = client.get(f"/api/sessions/{sid}/audio/3")
    assert audio.status_code == 200 and audio.content[:4] == b"RIFF"
    assert (config.paths.data_dir / "sessions" / sid / "exam.json").is_file()
    listed = client.get("/api/sessions").json()
    assert listed[0]["id"] == sid and listed[0]["recorded_count"] == 11
    # Re-recording after submission is refused.
    assert _upload(client, sid, 1, 45).status_code == 400


def test_finish_requires_all_items(client: TestClient):
    sid = _session(client)
    _upload(client, sid, 1, 45)
    res = client.post(f"/api/sessions/{sid}/finish")
    assert res.status_code == 400
    assert "2" in res.json()["detail"]


def test_duration_mismatch_flagged_not_rejected(client: TestClient):
    sid = _session(client)
    res = _upload(client, sid, 5, 15.3)
    assert res.status_code == 200
    assert res.json()["flags"] == ["duration_mismatch"]
    assert _upload(client, sid, 6, 15.15).json()["flags"] == []


def test_overrun_detected_from_tail(client: TestClient):
    sid = _session(client)
    talking = wav_bytes(2.0, tone_from=0, tone_to=1.0, noise=0.002)
    res = _upload(client, sid, 5, 15, tail=talking)
    body = res.json()
    assert body["flags"] == ["overrun"]
    assert body["overrun_s"] == pytest.approx(1.0, abs=0.05)
    silent = wav_bytes(2.0, freq=None, noise=0.002)
    assert _upload(client, sid, 6, 15, tail=silent).json()["flags"] == []
    tail = client.get(f"/api/sessions/{sid}/audio/5", params={"tail": "true"})
    assert tail.status_code == 200


def test_rejects_bad_audio(client: TestClient):
    sid = _session(client)
    files = {"main": ("main.wav", wav_bytes(15, rate=44100), "audio/wav")}
    res = client.post(f"/api/sessions/{sid}/items/5", files=files)
    assert res.status_code == 400 and "16 kHz" in res.json()["detail"]
    files = {"main": ("main.wav", b"garbage", "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/5", files=files).status_code == 400


def test_unknown_session_or_question(client: TestClient):
    assert _upload(client, "nope", 1, 45).status_code == 404
    sid = _session(client)
    assert _upload(client, sid, 12, 45).status_code == 400
    # Path-like ids never reach the filesystem.
    for bad in ("a.b", "..", "x%5Cy"):
        assert client.get(f"/api/sessions/{bad}").status_code == 404, bad


def test_delete_session_with_a_locked_folder_keeps_the_row(
    client: TestClient, config: AppConfig, monkeypatch: pytest.MonkeyPatch
):
    """Windows: a file open inside the folder blocks the delete. Answer 409 and keep the session
    listed rather than drop the row and orphan the audio."""
    import os

    sid = _session(client)
    _upload(client, sid, 1, 2.0)
    assert client.app.state.analysis.wait_idle(30)
    folder = config.paths.data_dir / "sessions" / sid
    real_replace = os.replace

    def locked(src, dst):
        if Path(src) == folder:
            raise PermissionError("file in use")
        return real_replace(src, dst)

    monkeypatch.setattr(os, "replace", locked)
    assert client.delete(f"/api/sessions/{sid}").status_code == 409
    assert client.get(f"/api/sessions/{sid}").status_code == 200
    assert any(folder.iterdir())  # the recordings are still there


def test_delete_session_leftover_folder_is_swept_at_start(
    client: TestClient, config: AppConfig, monkeypatch: pytest.MonkeyPatch
):
    from toeic_grader import sessions

    sid = _session(client)
    _upload(client, sid, 1, 2.0)
    assert client.app.state.analysis.wait_idle(30)
    root = config.paths.data_dir / "sessions"
    monkeypatch.setattr(sessions.shutil, "rmtree", lambda *a, **k: None)  # rmtree "fails"
    assert client.delete(f"/api/sessions/{sid}").json() == {"deleted": True}
    assert client.get(f"/api/sessions/{sid}").status_code == 404
    assert not (root / sid).exists()
    leftovers = [p for p in root.iterdir() if p.name.startswith(".trash-")]
    assert len(leftovers) == 1
    monkeypatch.undo()
    sessions.SessionStore(config)  # the next start empties the tombstones
    assert not leftovers[0].exists()


def test_delete_session_removes_files(client: TestClient, config: AppConfig):
    sid = _session(client)
    _upload(client, sid, 1, 45)
    folder = config.paths.data_dir / "sessions" / sid
    assert folder.is_dir()
    assert client.delete(f"/api/sessions/{sid}").json() == {"deleted": True}
    assert not folder.exists()
    assert client.app.state.analysis.wait_idle(30)
    assert not folder.exists(), "analysis must not recreate a deleted session"
    assert client.get(f"/api/sessions/{sid}").status_code == 404
    assert client.delete(f"/api/sessions/{sid}").status_code == 404


def test_missing_session_message_is_vietnamese(client: TestClient):
    """Trang xem lại hiện nguyên lời báo 404: không lẫn chữ "session" tiếng Anh."""
    for res in (
        client.get("/api/sessions/20990101-000000-abcdef"),
        client.get("/api/sessions/20990101-000000-abcdef/evidence/5"),
    ):
        assert res.status_code == 404
        detail = res.json()["detail"].lower()
        assert "session" not in detail and "evidence" not in detail, detail


def test_save_timing_for_video(client: TestClient, config: AppConfig):
    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(b"fake")
    exam_id = "video:videos/de.mp4"
    assert client.get("/api/exam/timing", params={"id": exam_id}).json()["exists"] is False
    board = client.get("/api/exam/board", params={"id": exam_id}).json()
    assert board["has_marks"] is False and board["counts"]["missing"] == 11

    bad = standard_timing("de.mp4")
    bad["items"][0]["play"] = [[0.0, 1.5]]
    res = client.put("/api/exam/timing", params={"id": exam_id}, json=bad)
    assert res.status_code == 422
    assert res.json()["detail"]["errors"]

    good = standard_timing("whatever-the-client-says.mp4")
    res = client.put("/api/exam/timing", params={"id": exam_id}, json=good)
    assert res.status_code == 200, res.text
    saved = json.loads((vids / "de.timing.json").read_text("utf-8"))
    assert saved["video"] == "de.mp4"  # server pins the video name
    exams = {e["id"]: e for e in client.get("/api/exams").json()}
    assert exams[exam_id]["ready"] is True
    # The status board: marks for all 11, content still to draft (no auto split here).
    assert exams[exam_id]["counts"]["missing"] == 0 and exams[exam_id]["split"] is None
    board = client.get("/api/exam/board", params={"id": exam_id}).json()
    assert board["has_marks"] and [c["q"] for c in board["cells"]] == list(range(1, 12))
    assert board["counts"]["missing"] == 0

    sid = client.post("/api/sessions", json={"exam_id": exam_id}).json()["session_id"]
    assert client.get(f"/api/sessions/{sid}").json()["mode"] == "video"
    assert client.get("/api/exam/video", params={"id": exam_id}).content == b"fake"


def test_video_range_requests(client: TestClient, config: AppConfig):
    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(bytes(range(256)) * 10)
    res = client.get(
        "/api/exam/video", params={"id": "video:videos/de.mp4"}, headers={"Range": "bytes=0-9"}
    )
    assert res.status_code == 206
    assert res.content == bytes(range(10))


def _voice_wav(seconds: float) -> bytes:
    import numpy as np

    from audio_synth import silence, to_wav_bytes, voice_like

    return to_wav_bytes(np.concatenate([silence(1.0), voice_like(seconds - 2.0), silence(1.0)]))


def test_upload_triggers_background_analysis(client: TestClient, config: AppConfig):
    sid = _session(client)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/5", files=files).status_code == 200
    assert client.app.state.analysis.wait_idle(30)
    body = client.get(f"/api/sessions/{sid}/analysis").json()
    q5 = next(i for i in body["items"] if i["q"] == 5)
    assert q5["status"] == "analyzed", q5
    assert q5["summary"]["transcript"] == "I think the answer is yes."
    assert q5["summary"]["speech_rate_wpm"] > 0
    ev = client.get(f"/api/sessions/{sid}/evidence/5").json()
    assert ev["q"] == 5 and ev["tools"]["device"] == "cpu"
    assert (config.paths.data_dir / "sessions" / sid / "evidence" / "q5.json").is_file()
    # Re-run on request
    assert client.post(f"/api/sessions/{sid}/analyze", params={"q": 5}).json() == {"queued": [5]}
    assert client.app.state.analysis.wait_idle(30)
    # Nothing recorded for q6 yet
    assert client.get(f"/api/sessions/{sid}/evidence/6").status_code == 404
    assert client.post(f"/api/sessions/{sid}/analyze", params={"q": 6}).status_code == 400


def test_analysis_summary_marks_unsure_words(config: AppConfig):
    transcriber = fake_transcriber("I think the answer is yes.", frozenset({"answer"}))
    client = TestClient(create_app(config, transcriber), base_url=BASE, headers=ORIGIN)
    sid = _session(client)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    client.post(f"/api/sessions/{sid}/items/5", files=files)
    assert client.app.state.analysis.wait_idle(30)
    items = client.get(f"/api/sessions/{sid}/analysis").json()["items"]
    summary = next(i for i in items if i["q"] == 5)["summary"]
    assert summary["low_conf_p"] == config.asr.low_conf_p
    assert summary["low_conf_count"] == 1
    assert [w["w"] for w in summary["words"]] == ["I", "think", "the", "answer", "is", "yes."]
    unsure = [w for w in summary["words"] if w["p"] < summary["low_conf_p"]]
    assert [w["w"] for w in unsure] == ["answer"]
    assert 0 <= unsure[0]["start"] < unsure[0]["end"]


def test_failed_analysis_is_reported(config: AppConfig):
    def broken(audio):
        raise RuntimeError("boom")

    client = TestClient(create_app(config, broken), base_url=BASE, headers=ORIGIN)
    sid = _session(client)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    client.post(f"/api/sessions/{sid}/items/6", files=files)
    assert client.app.state.analysis.wait_idle(30)
    q6 = next(i for i in client.get(f"/api/sessions/{sid}/analysis").json()["items"] if i["q"] == 6)
    assert q6["status"] == "failed" and "boom" in q6["error"]
    # The history list carries failed_count, so the app shows "Lỗi phân tích"
    # instead of polling forever.
    row = next(r for r in client.get("/api/sessions").json() if r["id"] == sid)
    assert (row["recorded_count"], row["analyzed_count"], row["failed_count"]) == (1, 0, 1)


def test_failure_while_storing_evidence_is_reported(
    client: TestClient, config: AppConfig, monkeypatch: pytest.MonkeyPatch
):
    """Writing the evidence file is part of the analysis: if it fails (Windows: file locked)
    the answer is marked failed, not left "recorded" for the page to poll forever."""
    import os

    real_replace = os.replace

    def locked(src, dst):
        if Path(dst).name == "q6.json":
            raise PermissionError("evidence file in use")
        return real_replace(src, dst)

    monkeypatch.setattr(os, "replace", locked)
    sid = _session(client)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/6", files=files).status_code == 200
    assert client.app.state.analysis.wait_idle(30)
    q6 = next(i for i in client.get(f"/api/sessions/{sid}/analysis").json()["items"] if i["q"] == 6)
    assert q6["status"] == "failed" and "PermissionError" in q6["error"]
    evidence = config.paths.data_dir / "sessions" / sid / "evidence"
    assert not evidence.is_dir() or not any(evidence.iterdir())  # no half-written file


def test_rerecord_during_analysis_is_analyzed_again(config: AppConfig):
    """P6 lỗi 9: a new recording arriving while the old one is being analyzed must be analyzed
    too, and the old analysis must not be stored for the new recording."""
    from helpers import fake_transcriber as make

    started = threading.Event()
    release = threading.Event()
    calls: list[int] = []
    old, new = make("the old answer"), make("my new answer is better")

    def transcriber(audio):
        calls.append(1)
        if len(calls) == 1:
            started.set()
            assert release.wait(30)
            return old(audio)
        return new(audio)

    client = TestClient(create_app(config, transcriber), base_url=BASE, headers=ORIGIN)
    sid = _session(client)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/5", files=files).status_code == 200
    assert started.wait(30)
    files = {"main": ("main.wav", _voice_wav(15), "audio/wav")}
    assert client.post(f"/api/sessions/{sid}/items/5", files=files).status_code == 200
    release.set()
    assert client.app.state.analysis.wait_idle(30)
    q5 = next(i for i in client.get(f"/api/sessions/{sid}/analysis").json()["items"] if i["q"] == 5)
    assert q5["status"] == "analyzed", q5
    assert q5["summary"]["transcript"] == "my new answer is better"
    assert len(calls) == 2


def test_rerecord_without_tail_drops_the_old_tail(client: TestClient, config: AppConfig):
    """P6 lỗi 10: the tail of an earlier take must not make a new take look over time."""
    sid = _session(client)
    talking = wav_bytes(2.0, tone_from=0, tone_to=1.0, noise=0.002)
    assert _upload(client, sid, 5, 15, tail=talking).json()["flags"] == ["overrun"]
    assert _upload(client, sid, 5, 15).json()["flags"] == []
    tail_file = config.paths.data_dir / "sessions" / sid / "audio" / "q5_tail.wav"
    assert not tail_file.exists()
    assert client.get(f"/api/sessions/{sid}/audio/5", params={"tail": "true"}).status_code == 404
    assert client.app.state.analysis.wait_idle(30)
    q5 = next(i for i in client.get(f"/api/sessions/{sid}/analysis").json()["items"] if i["q"] == 5)
    assert "overrun" not in q5["summary"]["flags"], q5


def test_history_lists_every_session_not_just_50(client: TestClient):
    # The history page has no paging: a cap would hide (and make undeletable) the oldest tests.
    ids = {_session(client) for _ in range(55)}
    listed = [r["id"] for r in client.get("/api/sessions").json()]
    assert len(listed) == 55 and set(listed) == ids
    assert len(client.app.state.store.list()) == 50  # other callers (MCP) keep the default cap


def test_client_diagnostics_become_flags(client: TestClient):
    sid = _session(client)
    files = {"main": ("main.wav", wav_bytes(15, noise=0.002), "audio/wav")}
    meta = {"shortfall_s": 0.6, "hidden_ms": 1200}
    res = client.post(f"/api/sessions/{sid}/items/5", files=files, data={"meta": json.dumps(meta)})
    assert set(res.json()["flags"]) == {"timer_lag", "tab_hidden"}
    files = {"main": ("main.wav", wav_bytes(15, noise=0.002), "audio/wav")}
    meta = {"shortfall_s": 0.05, "hidden_ms": 0}
    res = client.post(f"/api/sessions/{sid}/items/6", files=files, data={"meta": json.dumps(meta)})
    assert res.json()["flags"] == []


# --- video import (Phase 2b) --------------------------------------------------------------

WATCH_URL = "https://www.youtube.com/watch?v=abcdefghijk"


def _post_video(client: TestClient, name: str, data, **kw):
    return client.post(
        "/api/videos/upload",
        params={"filename": name},
        content=data,
        headers={**ORIGIN, "Content-Type": "application/octet-stream"},
        **kw,
    )


def _incoming(config: AppConfig) -> list[Path]:
    inc = config.paths.resolved_exams_dir / ".incoming"
    return [p for p in inc.rglob("*") if p.is_file()] if inc.is_dir() else []


@pytest.fixture
def vclient(config: AppConfig) -> TestClient:
    factory = video_gen.FakeYdlFactory()
    app = create_app(config, fake_transcriber(), ydl_factory=factory)
    c = TestClient(app, base_url=BASE, headers=ORIGIN)
    c.factory = factory  # type: ignore[attr-defined]
    return c


def _wait_job(client: TestClient, job_id: str, state: str) -> dict:
    stop = threading.Event()
    info: dict = {}
    for _ in range(1000):
        info = client.get(f"/api/videos/jobs/{job_id}").json()
        if info["state"] == state:
            return info
        stop.wait(0.02)
    raise AssertionError(info)


def test_upload_valid_video_is_listed(vclient: TestClient, config: AppConfig):
    res = _post_video(vclient, "Đề mẫu 1.webm", video_gen.webm_clip().read_bytes())
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["exam_id"] == "video:de-mau-1/de-mau-1.webm"
    assert body["title"] == "Đề mẫu 1"
    assert body["video_codec"] == "vp9" and body["audio_codec"] == "opus"
    assert body["width"] == 320 and body["height"] == 180
    assert 11 < body["duration_s"] < 13
    assert any("180p" in w for w in body["warnings"])
    listed = {e["id"]: e for e in vclient.get("/api/exams").json()}
    assert listed[body["exam_id"]]["ready"] is False
    assert _incoming(config) == []
    source = config.paths.resolved_exams_dir / "de-mau-1" / "source.json"
    assert json.loads(source.read_text("utf-8"))["original_name"] == "Đề mẫu 1.webm"
    assert vclient.get("/api/exam/video", params={"id": body["exam_id"]}).status_code == 200


def test_upload_name_collision_gets_suffix(vclient: TestClient):
    data = video_gen.webm_clip().read_bytes()
    first = _post_video(vclient, "same.webm", data).json()["exam_id"]
    second = _post_video(vclient, "same.webm", data).json()["exam_id"]
    assert first == "video:same/same.webm" and second == "video:same-2/same-2.webm"


def test_upload_sanitises_filename(vclient: TestClient, config: AppConfig, tmp_path: Path):
    data = video_gen.webm_clip().read_bytes()
    for name in ("../../evil name.webm", "..\\..\\evil2.webm", "/etc/passwd.webm"):
        res = _post_video(vclient, name, data)
        assert res.status_code == 200, res.text
    exams = config.paths.resolved_exams_dir
    folders = {p.name for p in exams.iterdir() if p.is_dir() and not p.name.startswith(".")}
    assert {"evil-name", "evil2", "passwd"} <= folders
    # nothing was written outside the exams folder
    assert {p.name for p in tmp_path.iterdir()} <= {"data", "exams"}
    assert not (tmp_path.parent / "evil name.webm").exists()


def test_upload_rejects_text_named_mp4(vclient: TestClient, config: AppConfig):
    res = _post_video(vclient, "fake.mp4", b"hello, I am not a video\n" * 500)
    assert res.status_code == 400
    assert "video" in res.json()["detail"]
    assert _incoming(config) == []
    assert not (config.paths.resolved_exams_dir / "fake").exists()


def test_upload_rejects_unknown_extension_and_empty_body(vclient: TestClient):
    assert _post_video(vclient, "x.exe", b"abc").status_code == 400
    assert _post_video(vclient, "x.mp4", b"").status_code == 400


def test_upload_over_limit_is_413_and_cleans_part(tmp_path: Path):
    cfg = AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        import_=ImportConfig(max_upload_mb=1),
    )
    client = TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)
    blob = b"\0" * (1024 * 1024 + 10)
    # Declared Content-Length is checked up front...
    assert _post_video(client, "big.mp4", blob).status_code == 413
    assert _incoming(cfg) == []

    # ...and a chunked body (no Content-Length) is cut off while streaming.
    def chunks():
        for _ in range(3):
            yield blob[: 600 * 1024]

    res = _post_video(client, "big.mp4", chunks())
    assert res.status_code == 413
    assert _incoming(cfg) == []
    assert not (tmp_path / "exams" / "big").exists()


def test_capabilities_with_injected_downloader(vclient: TestClient):
    caps = vclient.get("/api/videos/capabilities").json()
    assert caps["upload"] is True and caps["max_upload_mb"] == 4096
    assert caps["youtube"]["available"] is True and caps["youtube"]["message"] is None


def test_capabilities_without_yt_dlp(config: AppConfig, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setitem(sys.modules, "yt_dlp", None)
    client = TestClient(create_app(config, fake_transcriber()), base_url=BASE, headers=ORIGIN)
    yt = client.get("/api/videos/capabilities").json()["youtube"]
    assert yt["available"] is False and yt["yt_dlp_version"] is None
    assert "Cài trình tải YouTube" in yt["message"]
    res = client.post("/api/videos/import-youtube", json={"url": WATCH_URL})
    assert res.status_code == 503 and "trình tải YouTube" in res.json()["detail"]


def test_youtube_disabled_in_config(tmp_path: Path):
    cfg = AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        import_=ImportConfig(youtube_enabled=False),
    )
    factory = video_gen.FakeYdlFactory()
    client = TestClient(
        create_app(cfg, fake_transcriber(), ydl_factory=factory), base_url=BASE, headers=ORIGIN
    )
    assert client.get("/api/videos/capabilities").json()["youtube"]["available"] is False
    assert client.post("/api/videos/import-youtube", json={"url": WATCH_URL}).status_code == 503


def test_youtube_import_job_flow(vclient: TestClient):
    res = vclient.post(
        "/api/videos/import-youtube",
        json={"url": WATCH_URL + "&list=PLxyz", "quality": "fast"},
    )
    assert res.status_code == 200, res.text
    job_id = res.json()["job_id"]
    done = _wait_job(vclient, job_id, "done")
    assert set(done) == {
        "job_id",
        "state",
        "progress",
        "downloaded_mb",
        "total_mb",
        "message",
        "exam_id",
        "title",
        "warnings",
        "auto_marks",
        "writing",
        "error_kind",
    }
    assert done["error_kind"] is None
    assert done["writing"] is False
    # The test clip's soundtrack is one long tone: marking ran and found no beeps.
    assert done["auto_marks"]["status"] == "no_beeps"
    assert len(done["warnings"]) == 2  # the test clip is short and low-resolution
    assert done["exam_id"] in {e["id"] for e in vclient.get("/api/exams").json()}
    factory = vclient.factory  # type: ignore[attr-defined]
    assert factory.urls == [WATCH_URL, WATCH_URL]  # picture, sound; playlist parameter dropped
    assert all(call["noplaylist"] is True for call in factory.calls)


def test_youtube_rejects_other_hosts(vclient: TestClient):
    for url in (
        "https://vimeo.com/123456",
        "https://youtube.com.evil.example/watch?v=abcdefghijk",
        "https://www.youtube.com/playlist?list=PLabcdefghijk",
    ):
        res = vclient.post("/api/videos/import-youtube", json={"url": url})
        assert res.status_code == 400, url
    bad = vclient.post("/api/videos/import-youtube", json={"url": WATCH_URL, "quality": "x"})
    assert bad.status_code == 422
    # P6.1: no browser-cookie option any more, for any browser.
    for browser in ("safari", "firefox", None):
        bad = vclient.post(
            "/api/videos/import-youtube", json={"url": WATCH_URL, "cookies_from_browser": browser}
        )
        assert bad.status_code == 422, browser
    for url in (
        "https://www.youtube.com/@SomeChannel",
        "https://www.youtube.com/channel/UCabcdefghijk",
        "https://www.youtube.com/c/SomeChannel/videos",
    ):
        assert vclient.post("/api/videos/import-youtube", json={"url": url}).status_code == 400


def test_youtube_cancel_via_api(vclient: TestClient, config: AppConfig):
    factory = vclient.factory  # type: ignore[attr-defined]
    factory.gate = threading.Event()
    job_id = vclient.post("/api/videos/import-youtube", json={"url": WATCH_URL}).json()["job_id"]
    assert factory.started.wait(10)
    res = vclient.delete(f"/api/videos/jobs/{job_id}")
    assert res.status_code == 200 and res.json() == {"cancelled": True}
    factory.gate.set()
    _wait_job(vclient, job_id, "cancelled")
    assert _incoming(config) == []
    assert [e["id"] for e in vclient.get("/api/exams").json()] == ["pack:mock-001"]
    assert vclient.get("/api/videos/jobs/nope").status_code == 404
    assert vclient.delete("/api/videos/jobs/nope").status_code == 404


def test_startup_cleans_stale_part_files(config: AppConfig):
    inc = config.paths.resolved_exams_dir / ".incoming"
    inc.mkdir(parents=True)
    (inc / "old.part").write_bytes(b"x")
    create_app(config, fake_transcriber())
    assert list(inc.iterdir()) == []


def test_suggest_marks_on_an_imported_video(vclient: TestClient):
    """Wiring only (the beep fitting is tested in test_auto_marks): a clip with one long tone
    has no beeps, so the draft is empty with a message, and nothing is saved."""
    res = _post_video(vclient, "khong co bip.webm", video_gen.webm_clip().read_bytes())
    exam_id = res.json()["exam_id"]
    # Marking already ran during the upload; with no beeps the user goes to the marker page.
    assert res.json()["auto_marks"]["status"] == "no_beeps"
    draft = vclient.post("/api/exam/suggest-marks", params={"id": exam_id})
    assert draft.status_code == 200, draft.text
    body = draft.json()
    assert body["items"] == [] and len(body["missing"]) == 11
    assert "tiếng bíp" in body["message"]
    assert vclient.get("/api/exam/timing", params={"id": exam_id}).json()["data"] is None
    assert (
        vclient.post("/api/exam/suggest-marks", params={"id": "pack:mock-001"}).status_code == 404
    )
