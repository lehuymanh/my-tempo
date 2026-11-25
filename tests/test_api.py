from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import copy_sample_pack, fake_transcriber, standard_timing, wav_bytes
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


RESP = {1: 45, 2: 45, 3: 30, 4: 30, 5: 15, 6: 15, 7: 30, 8: 15, 9: 15, 10: 30, 11: 60}


def test_home_page_and_static(client: TestClient):
    assert "Luyện TOEIC Speaking" in client.get("/").text
    assert client.get("/js/recorder-worklet.js").status_code == 200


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


def test_save_timing_for_video(client: TestClient, config: AppConfig):
    vids = config.paths.resolved_exams_dir / "videos"
    vids.mkdir()
    (vids / "de.mp4").write_bytes(b"fake")
    exam_id = "video:videos/de.mp4"
    assert client.get("/api/exam/timing", params={"id": exam_id}).json()["exists"] is False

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
