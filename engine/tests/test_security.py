from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.web.server import create_app


@pytest.fixture
def app(tmp_path: Path):
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    return create_app(cfg)


def test_get_without_origin_allowed(app):
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    assert client.get("/api/exams").status_code == 200
    assert TestClient(app, base_url="http://localhost:8765").get("/api/health").status_code == 200


def test_foreign_origin_blocked(app):
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    res = client.get("/api/sessions", headers={"Origin": "https://evil.example"})
    assert res.status_code == 403
    res = client.post("/api/sessions", json={}, headers={"Origin": "https://evil.example"})
    assert res.status_code == 403


def test_unsafe_method_requires_origin(app):
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    assert client.post("/api/sessions", json={"exam_id": "x"}).status_code == 403
    assert client.delete("/api/sessions/abc").status_code == 403


def test_dns_rebinding_host_blocked(app):
    client = TestClient(app, base_url="http://attacker.example:8765")
    assert client.get("/api/exams").status_code == 403
    wrong_port = TestClient(app, base_url="http://127.0.0.1:9999")
    assert wrong_port.get("/api/exams").status_code == 403


def test_video_import_routes_require_origin(app):
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    assert client.post("/api/videos/upload?filename=a.mp4", content=b"x").status_code == 403
    body = {"url": "https://www.youtube.com/watch?v=abcdefghijk"}
    assert client.post("/api/videos/import-youtube", json=body).status_code == 403
    assert client.delete("/api/videos/jobs/abc").status_code == 403
    evil = {"Origin": "https://evil.example"}
    res = client.post("/api/videos/upload?filename=a.mp4", content=b"x", headers=evil)
    assert res.status_code == 403
    assert client.get("/api/videos/capabilities").status_code == 200


def test_json_bodies_are_capped(app):
    """Pentest F-14: JSON bodies are read with a cap (413), declared or chunked."""
    client = TestClient(app, base_url="http://127.0.0.1:8765")
    origin = {"Origin": "http://127.0.0.1:8765", "Content-Type": "application/json"}
    big = b'{"exam_id": "' + b"x" * (1024 * 1024 + 10) + b'"}'
    res = client.post("/api/sessions", content=big, headers=origin)
    assert res.status_code == 413
    assert "MB" in res.json()["detail"]

    def chunks():
        for _ in range(40):
            yield b"x" * (64 * 1024)

    res = client.post("/api/sessions", content=chunks(), headers=origin)
    assert res.status_code == 413
    assert client.post("/api/sessions", content=b"{oops", headers=origin).status_code == 400
    small = client.post("/api/sessions", json={"exam_id": "khong-co"}, headers=origin)
    assert small.status_code not in (400, 413)
