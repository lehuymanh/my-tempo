"""Findings of the persona testers (Speaking & Writing backend), each a regression test.

B1: a lone UTF-16 surrogate in a JSON body ("\\ud83d", which JSON.stringify sends for half an
    emoji) gave HTTP 500 on every save, so a Writing test could never be submitted.
B4: a broken .png was told "only Word, PDF or PNG/JPG accepted"; Word/PDF errors lacked the name.
B5: an incomplete Writing test answered 422 with the disk path and without what is missing.
"""

from __future__ import annotations

import json
import shutil
from importlib import resources
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams.common import ExamError
from toeic_grader.exams.writing_import import read_blocks
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
EXAM = "writing:writing-001"
OWN = "writing:writing-own"  # the built-in sample cannot be saved over, so edits go to a copy
JSON = {"Content-Type": "application/json"}


@pytest.fixture
def client(tmp_path: Path) -> TestClient:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    shutil.copytree(SAMPLE, cfg.paths.resolved_exams_dir / "writing-001")
    shutil.copytree(SAMPLE, cfg.paths.resolved_exams_dir / "writing-own")
    return TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers={"Origin": BASE})


def raw(body: str) -> bytes:
    """JSON text as a browser sends it: lone surrogates stay escaped (ASCII-only)."""
    return body.encode("ascii")


def test_lone_surrogate_in_writing_answer_is_saved_not_500(client: TestClient):
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    put = client.put(
        f"/api/writing/sessions/{sid}/answers/1",
        content=raw('{"answer": "Good answer \\ud83d", "active_s": 1}'),
        headers=JSON,
    )
    assert put.status_code == 200, put.text
    # A valid pair still arrives as one emoji; a lone half becomes U+FFFD.
    client.put(
        f"/api/writing/sessions/{sid}/answers/2",
        content=raw('{"answer": "ok \\ud83d\\ude00 \\udc00x", "active_s": 1}'),
        headers=JSON,
    )
    answers = {a["q"]: a for a in client.get(f"/api/writing/sessions/{sid}").json()["answers"]}
    assert answers[1]["answer"] == "Good answer �"
    assert answers[2]["answer"] == "ok \U0001f600 �x"
    assert client.post(f"/api/writing/sessions/{sid}/finish").json() == {"finished": True}


def test_lone_surrogate_in_self_check_rename_and_draft(client: TestClient):
    sid = client.post("/api/writing/sessions", json={"exam_id": EXAM}).json()["session_id"]
    check = client.put(
        f"/api/writing/sessions/{sid}/self-checks/1",
        content=raw('{"checks": [], "note": "ghi ch\\u00fa \\ud83d"}'),
        headers=JSON,
    )
    assert check.status_code == 200, check.text
    items = client.get(f"/api/writing/sessions/{sid}/self-checks").json()["items"]
    assert items["1"]["note"] == "ghi chú �"

    renamed = client.post(
        "/api/exam/rename", params={"id": EXAM}, content=raw('{"title": "T\\ud83d"}'), headers=JSON
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["title"] == "T�"

    draft = client.get("/api/writing/draft", params={"id": OWN}).json()["data"]
    draft["items"][7]["question"] = "Do you agree? \ud83d"
    body = json.dumps(draft)  # ensure_ascii: the lone half stays "\\ud83d"
    saved = client.put("/api/writing/draft", params={"id": OWN}, content=raw(body), headers=JSON)
    assert saved.status_code == 200, saved.text
    again = client.get("/api/writing/draft", params={"id": OWN}).json()["data"]
    assert again["items"][7]["question"] == "Do you agree? �"


@pytest.mark.parametrize("name", ["fake.png", "anh.JPG", "x.jpeg", "y.gif", "z.webp"])
def test_broken_picture_is_called_broken(name: str):
    with pytest.raises(ExamError) as err:
        read_blocks(name, b"\x00garbage bytes")
    msg = str(err.value)
    assert msg.startswith(f"{name}: ") and "hỏng" in msg and "chỉ nhận" not in msg


def test_word_and_pdf_errors_name_the_file():
    with pytest.raises(ExamError, match=r"^fake\.docx: .*không phải \.docx"):
        read_blocks("fake.docx", b"not a zip")
    with pytest.raises(ExamError, match=r"^de\.pdf: .*PDF"):
        read_blocks("de.pdf", b"%PDF-1.4 broken")
    with pytest.raises(ExamError, match=r"^notes\.txt: chỉ nhận"):
        read_blocks("notes.txt", b"hello")


def test_broken_png_upload_says_broken(client: TestClient):
    bad = client.post(
        "/api/writing/import", files=[("files", ("fake.png", b"\x00junk", "image/png"))]
    )
    assert bad.status_code == 400
    assert bad.json()["detail"].startswith("fake.png: ") and "hỏng" in bad.json()["detail"]


def test_incomplete_writing_exam_says_what_is_missing_without_the_path(
    client: TestClient, tmp_path: Path
):
    draft = client.get("/api/writing/draft", params={"id": OWN}).json()["data"]
    draft["items"][7]["question"] = ""
    assert client.put("/api/writing/draft", params={"id": OWN}, json=draft).json()["ok"] is False

    res = client.get("/api/exam", params={"id": OWN})
    assert res.status_code == 422
    detail = res.json()["detail"]
    text = json.dumps(detail, ensure_ascii=False)
    assert str(tmp_path) not in text and str(tmp_path).replace("\\", "\\\\") not in text
    assert "exams" not in detail["message"]
    assert "Câu 8" in detail["message"] and "thiếu câu hỏi" in detail["message"]
    assert detail["errors"]
    # Starting a test from it is refused the same way.
    start = client.post("/api/writing/sessions", json={"exam_id": OWN})
    assert start.status_code == 422 and str(tmp_path) not in start.text
