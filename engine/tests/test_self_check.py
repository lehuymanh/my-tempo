"""P1b / G6: Speaking & Writing rubric self-check persistence (SQLite + API + engine key)."""

from __future__ import annotations

import shutil
from importlib import resources
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.db import connect
from toeic_grader.paths import db_path
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
SP_SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "mock-001"))
WR_SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


def _make_cfg(tmp_path: Path) -> AppConfig:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    shutil.copytree(SP_SAMPLE, cfg.paths.resolved_exams_dir / "mock-001")
    shutil.copytree(WR_SAMPLE, cfg.paths.resolved_exams_dir / "writing-001")
    return cfg


@pytest.fixture
def env(tmp_path: Path) -> tuple[AppConfig, TestClient]:
    cfg = _make_cfg(tmp_path)
    client = TestClient(
        create_app(cfg, fake_transcriber()), base_url=BASE, headers={"Origin": BASE}
    )
    return cfg, client


def test_speaking_self_check_crud_validation_and_cascade(env: tuple[AppConfig, TestClient]):
    cfg, client = env
    sid = client.post(
        "/api/sessions", json={"exam_id": "pack:mock-001", "questions": [1, 3]}
    ).json()["session_id"]

    assert client.get(f"/api/sessions/{sid}/self-checks").json() == {"items": {}}

    # Q1 (read_aloud) accepts self_score 0..6
    saved = client.put(
        f"/api/sessions/{sid}/self-checks/1",
        json={
            "checks": ["clear_words", "intonation", "clear_words"],
            "self_score": 5,
            "note": "Cần nhấn rõ hơn ở danh sách liệt kê.",
            "needs_retry": False,
        },
    )
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["q"] == 1
    assert body["checks"] == ["clear_words", "intonation"]
    assert body["self_score"] == 5
    assert body["needs_retry"] is False

    # Q3 (describe_picture) max is 3 -> score 4 must be rejected
    bad_score = client.put(
        f"/api/sessions/{sid}/self-checks/3",
        json={"checks": ["overview"], "self_score": 4, "note": "", "needs_retry": False},
    )
    assert bad_score.status_code == 400

    # Q5 is not in this practice session ([1, 3]) -> 400
    bad_q = client.put(
        f"/api/sessions/{sid}/self-checks/5",
        json={"checks": [], "self_score": 2, "note": "", "needs_retry": True},
    )
    assert bad_q.status_code == 400

    # Save Q3 validly with needs_retry=True and verify persistence via GET
    ok_q3 = client.put(
        f"/api/sessions/{sid}/self-checks/3",
        json={
            "checks": ["overview"],
            "self_score": 2,
            "note": "Thiếu chi tiết nền",
            "needs_retry": True,
        },
    )
    assert ok_q3.status_code == 200
    listed = client.get(f"/api/sessions/{sid}/self-checks").json()["items"]
    assert set(listed.keys()) == {"1", "3"}
    assert listed["3"]["needs_retry"] is True
    assert listed["3"]["note"] == "Thiếu chi tiết nền"

    # Delete Q1 self-check
    assert client.delete(f"/api/sessions/{sid}/self-checks/1").json() == {"deleted": True}
    assert set(client.get(f"/api/sessions/{sid}/self-checks").json()["items"].keys()) == {"3"}

    # Deleting session cascades speaking_self_checks
    assert client.delete(f"/api/sessions/{sid}").status_code == 200
    conn = connect(db_path(cfg.paths.data_dir))
    try:
        left = conn.execute(
            "SELECT COUNT(*) FROM speaking_self_checks WHERE session_id = ?", (sid,)
        ).fetchone()[0]
    finally:
        conn.close()
    assert left == 0

    # Missing session -> 404
    assert client.get("/api/sessions/does-not-exist/self-checks").status_code == 404
    assert (
        client.put("/api/sessions/does-not-exist/self-checks/1", json={"checks": []}).status_code
        == 404
    )


def test_writing_self_check_crud_validation_and_cascade(env: tuple[AppConfig, TestClient]):
    cfg, client = env
    sid = client.post(
        "/api/writing/sessions", json={"exam_id": "writing:writing-001", "questions": [1, 6, 8]}
    ).json()["session_id"]

    assert client.get(f"/api/writing/sessions/{sid}/self-checks").json() == {"items": {}}

    # Q1 max is 3 -> 4 rejected; Q6 max is 4 -> 5 rejected; Q8 max is 5 -> 5 accepted
    assert (
        client.put(
            f"/api/writing/sessions/{sid}/self-checks/1",
            json={"checks": ["both_words"], "self_score": 4},
        ).status_code
        == 400
    )
    assert (
        client.put(
            f"/api/writing/sessions/{sid}/self-checks/6",
            json={"checks": ["all_tasks"], "self_score": 5},
        ).status_code
        == 400
    )
    r8 = client.put(
        f"/api/writing/sessions/{sid}/self-checks/8",
        json={
            "checks": ["thesis", "developed_reasons", "length_300"],
            "self_score": 4,
            "note": "Thân bài 2 cần thêm ví dụ cụ thể.",
            "needs_retry": True,
        },
    )
    assert r8.status_code == 200, r8.text
    assert r8.json()["self_score"] == 4 and r8.json()["needs_retry"] is True

    # Invalid checklist key pattern rejected by Pydantic (422)
    assert (
        client.put(
            f"/api/writing/sessions/{sid}/self-checks/8",
            json={"checks": ["bad key with space!"], "self_score": 3},
        ).status_code
        == 422
    )

    # Deleting session cascades writing_self_checks
    assert client.delete(f"/api/writing/sessions/{sid}").status_code == 200
    conn = connect(db_path(cfg.paths.data_dir))
    try:
        left = conn.execute(
            "SELECT COUNT(*) FROM writing_self_checks WHERE session_id = ?", (sid,)
        ).fetchone()[0]
    finally:
        conn.close()
    assert left == 0


def test_self_checks_require_engine_key_in_engine_mode(tmp_path: Path):
    cfg = _make_cfg(tmp_path)
    secret = "test-engine-secret-key-0123456789"
    app = create_app(cfg, fake_transcriber(), engine_key=secret)
    client = TestClient(app, base_url=BASE)

    # Without X-Engine-Key -> rejected with 401
    assert client.get("/api/sessions/any/self-checks").status_code == 401
    bad_put = client.put("/api/writing/sessions/any/self-checks/1", json={"checks": []})
    assert bad_put.status_code == 401

    # With X-Engine-Key -> reaches handler (404 because session 'any' does not exist)
    authed = {"X-Engine-Key": secret}
    assert client.get("/api/sessions/any/self-checks", headers=authed).status_code == 404
    assert client.get("/api/writing/sessions/any/self-checks", headers=authed).status_code == 404
