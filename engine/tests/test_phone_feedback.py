"""Phase 5-PA PA4: phone flags on the review page API and the "Âm này đúng" feedback."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import analyzed_session, fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}

FLAG = {
    "word": "think",
    "word_index": 1,
    "phone": "TH",
    "ipa": "θ",
    "start": 0.92,
    "end": 1.0,
    "heard": "T",
    "p_error": 0.611,
}


def inject_flags(config: AppConfig, sid: str, q: int = 1, flags: list | None = None) -> None:
    """Give an analysed answer the phone level a real phone model would add."""
    path = config.paths.data_dir / "sessions" / sid / "evidence" / f"q{q}.json"
    ev = json.loads(path.read_text("utf-8"))
    ev["pronunciation"]["phone_level"] = {
        "status": "ok",
        "coverage": 1.0,
        "phones_scored": 30,
        "flags": [FLAG] if flags is None else flags,
        "calibration": {"flag_precision": 0.591, "flag_rate": 0.021},
    }
    path.write_text(json.dumps(ev), "utf-8")


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


@pytest.fixture
def client(config: AppConfig) -> TestClient:
    return TestClient(create_app(config, fake_transcriber()), base_url=BASE, headers=ORIGIN)


def _summary(client: TestClient, sid: str, q: int) -> dict:
    items = client.get(f"/api/sessions/{sid}/analysis").json()["items"]
    return next(i for i in items if i["q"] == q)["summary"]


def test_review_summary_carries_phone_flags(client, config):
    sid = analyzed_session(config)
    inject_flags(config, sid)
    level = _summary(client, sid, 1)["phone_level"]
    assert level["status"] == "ok" and level["precision"] == 0.591
    (flag,) = level["flags"]
    assert flag["word_pos"] == 1 and flag["heard_ipa"] == "t" and flag["ipa"] == "θ"
    # Answers analysed without a phone model say why; old evidence has no phone level at all.
    other = _summary(client, sid, 2)["phone_level"]
    assert other["status"] == "unavailable" and other["reason"]


def test_heard_ipa_symbol_is_kept_as_is(client, config):
    sid = analyzed_session(config)
    inject_flags(config, sid, flags=[{**FLAG, "heard": "ɾ"}])
    assert _summary(client, sid, 1)["phone_level"]["flags"][0]["heard_ipa"] == "ɾ"


def test_mark_phone_correct_and_undo(client, config):
    sid = analyzed_session(config)
    body = {"q": 1, "start": 0.92, "phone": "TH", "word": "think", "heard": "T", "p_error": 0.611}
    assert client.put(f"/api/sessions/{sid}/phone-feedback", json=body).json() == {"saved": True}
    assert client.put(f"/api/sessions/{sid}/phone-feedback", json=body).status_code == 200  # again
    got = client.get(f"/api/sessions/{sid}/phone-feedback").json()["correct"]
    assert got == [{"q": 1, "start": 0.92, "phone": "TH"}]
    res = client.delete(
        f"/api/sessions/{sid}/phone-feedback", params={"q": 1, "start": 0.92, "phone": "TH"}
    )
    assert res.json() == {"deleted": True}
    assert client.get(f"/api/sessions/{sid}/phone-feedback").json()["correct"] == []


def test_feedback_is_validated_and_removed_with_the_session(client, config):
    sid = analyzed_session(config)
    bad = {"q": 1, "start": 0.9, "phone": "th; DROP", "word": "think"}
    assert client.put(f"/api/sessions/{sid}/phone-feedback", json=bad).status_code == 422
    good = {"q": 1, "start": 0.9, "phone": "TH", "word": "think"}
    assert client.put("/api/sessions/nope/phone-feedback", json=good).status_code == 404
    client.put(f"/api/sessions/{sid}/phone-feedback", json=good)
    assert client.delete(f"/api/sessions/{sid}").status_code == 200
    from toeic_grader.db import connect
    from toeic_grader.paths import db_path

    conn = connect(db_path(config.paths.data_dir))
    try:
        assert conn.execute("SELECT COUNT(*) FROM phone_feedback").fetchone()[0] == 0
    finally:
        conn.close()
