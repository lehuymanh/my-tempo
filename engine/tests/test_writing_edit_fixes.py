"""Writing edit screen, engine side: built-in sample guard and repair, short messages for a wrong
number of questions, plain message for an empty title."""

from __future__ import annotations

import json
import shutil
from importlib import resources
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from helpers import fake_transcriber
from toeic_grader.cli.app import _install_sample_exams
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import registry
from toeic_grader.exams.writing import validate_writing
from toeic_grader.web.server import create_app

BASE = "http://127.0.0.1:8765"
SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
EXAM = "writing:writing-001"
FORBIDDEN = ("is too short", "is too long", "non-empty", "items/", "{'", "[{")


@pytest.fixture
def config(tmp_path: Path) -> AppConfig:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    cfg.paths.resolved_exams_dir.mkdir(parents=True)
    shutil.copytree(SAMPLE, cfg.paths.resolved_exams_dir / "writing-001")
    return cfg


@pytest.fixture
def client(config: AppConfig) -> TestClient:
    return TestClient(
        create_app(config, fake_transcriber()), base_url=BASE, headers={"Origin": BASE}
    )


def _folder(config: AppConfig) -> Path:
    return config.paths.resolved_exams_dir / "writing-001"


def _raw(config: AppConfig) -> dict:
    return json.loads((_folder(config) / "writing.json").read_text("utf-8"))


def _write(config: AppConfig, data: dict) -> None:
    (_folder(config) / "writing.json").write_text(json.dumps(data, ensure_ascii=False), "utf-8")


# --- point 4: the built-in sample ------------------------------------------------------------


def test_builtin_sample_cannot_be_overwritten_by_draft_or_picture(
    client: TestClient, config: AppConfig
):
    before = (_folder(config) / "writing.json").read_bytes()
    pic = (_folder(config) / "q1_bench.png").read_bytes()
    draft = client.get("/api/writing/draft", params={"id": EXAM}).json()
    assert draft["builtin"] is True
    draft["data"]["items"] = draft["data"]["items"][:7]
    res = client.put("/api/writing/draft", params={"id": EXAM}, json=draft["data"])
    assert res.status_code == 409 and "đề mẫu" in res.json()["detail"]
    res = client.put("/api/writing/draft/picture", params={"id": EXAM, "q": 1}, content=pic)
    assert res.status_code == 409 and "đề mẫu" in res.json()["detail"]
    assert (_folder(config) / "writing.json").read_bytes() == before
    assert (_folder(config) / "q1_bench.png").read_bytes() == pic


def test_damaged_sample_is_repaired_at_start_and_keeps_the_title(config: AppConfig):
    data = _raw(config)
    data["title"] = "Đề mẫu của tôi"
    data["items"] = data["items"][:7]
    _write(config, data)
    (_folder(config) / "q2_bus.png").unlink()
    (_folder(config) / "q3_cart.png").write_bytes(b"damaged")
    assert not validate_writing(_folder(config))[0].ok

    _install_sample_exams(config.paths.resolved_exams_dir)

    report, _ = validate_writing(_folder(config))
    assert report.ok, report.errors
    fixed = _raw(config)
    assert len(fixed["items"]) == 8 and fixed["title"] == "Đề mẫu của tôi"
    assert (_folder(config) / "q3_cart.png").read_bytes() == (SAMPLE / "q3_cart.png").read_bytes()
    assert (_folder(config) / "q2_bus.png").is_file()


def test_untouched_sample_is_left_alone_even_when_renamed(config: AppConfig):
    data = _raw(config)
    data["title"] = "Tên khác"
    _write(config, data)
    stamp = (_folder(config) / "writing.json").stat().st_mtime_ns
    _install_sample_exams(config.paths.resolved_exams_dir)
    assert (_folder(config) / "writing.json").stat().st_mtime_ns == stamp
    assert _raw(config)["title"] == "Tên khác"


def test_title_lost_in_a_damaged_sample_gets_the_original_title(config: AppConfig):
    data = _raw(config)
    data["title"] = ""
    data["items"] = data["items"][:3]
    _write(config, data)
    _install_sample_exams(config.paths.resolved_exams_dir)
    assert (
        _raw(config)["title"] == json.loads((SAMPLE / "writing.json").read_text("utf-8"))["title"]
    )


def test_restore_route_brings_the_sample_back(client: TestClient, config: AppConfig):
    data = _raw(config)
    data["items"] = data["items"][:2]
    _write(config, data)
    res = client.post("/api/writing/draft/restore-sample", params={"id": EXAM})
    assert res.status_code == 200 and res.json() == {"restored": True}
    assert validate_writing(_folder(config))[0].ok
    again = client.post("/api/writing/draft/restore-sample", params={"id": EXAM})
    assert again.json() == {"restored": False}


def test_copy_route_makes_an_editable_copy_and_only_for_the_sample(
    client: TestClient, config: AppConfig
):
    res = client.post("/api/writing/draft/copy", params={"id": EXAM})
    assert res.status_code == 200, res.text
    new_id = res.json()["exam_id"]
    assert new_id.startswith("writing:") and new_id != EXAM
    row = next(e for e in client.get("/api/exams").json() if e["id"] == new_id)
    assert row["ready"] is True and row["builtin"] is False and "bản sao" in row["title"]
    draft = client.get("/api/writing/draft", params={"id": new_id}).json()
    draft["data"]["items"][7]["question"] = "Changed question for the copy, do you agree?"
    assert client.put("/api/writing/draft", params={"id": new_id}, json=draft["data"]).json()["ok"]
    assert client.post("/api/writing/draft/copy", params={"id": new_id}).status_code == 400
    assert validate_writing(_folder(config))[0].ok  # the original is untouched


# --- point 6 and 16: plain messages ------------------------------------------------------------


def _errors(config: AppConfig, mutate) -> list[str]:
    data = _raw(config)
    mutate(data)
    _write(config, data)
    return validate_writing(_folder(config))[0].errors


def test_five_questions_say_which_are_missing(config: AppConfig):
    errors = _errors(config, lambda d: d.update(items=d["items"][:5]))
    assert errors == ["Đề mới có 5 trên 8 câu, còn thiếu câu 6, 7, 8"]


def test_nine_questions_say_which_is_extra(config: AppConfig):
    def add(d):
        d["items"].append({"q": 9, "task": "opinion_essay", "question": "Another question here?"})

    errors = _errors(config, add)
    assert errors == ["Đề có 9 câu, nhiều hơn 8. Câu thừa: câu 9"]


def test_repeated_question_is_called_extra_and_missing_one_is_named(config: AppConfig):
    def dup(d):
        d["items"] = [d["items"][0], d["items"][1], d["items"][2], dict(d["items"][2])]

    errors = _errors(config, dup)
    assert errors == [
        "Đề mới có 3 trên 8 câu, còn thiếu câu 4, 5, 6, 7, 8",
        "Câu thừa: câu 3 (bị lặp)",
    ]


def test_empty_title_is_plain_vietnamese(config: AppConfig):
    errors = _errors(config, lambda d: d.update(title=""))
    assert errors == ["Tên đề đang để trống"]


def test_library_and_practice_messages_have_no_raw_data(client: TestClient, config: AppConfig):
    data = _raw(config)
    data["items"] = data["items"][:5]
    _write(config, data)
    row = next(e for e in client.get("/api/exams").json() if e["id"] == EXAM)
    text = json.dumps(row, ensure_ascii=False)
    assert "còn thiếu câu 6, 7, 8" in text
    assert not any(bad in text for bad in FORBIDDEN)
    res = client.post("/api/writing/sessions", json={"exam_id": EXAM})
    text = json.dumps(res.json(), ensure_ascii=False)
    assert not any(bad in text for bad in FORBIDDEN)
    assert registry.find(config.paths.resolved_exams_dir, EXAM).problems == (
        "Đề mới có 5 trên 8 câu, còn thiếu câu 6, 7, 8",
    )


# --- round 2: a valid sample the learner edited in 2.9.0 is kept as a copy before the repair --


def test_edited_sample_is_copied_before_it_is_restored(config: AppConfig):
    data = _raw(config)
    data["items"][5]["email"]["subject"] = "Chữ tôi đã sửa"
    _write(config, data)
    assert validate_writing(_folder(config))[0].ok

    _install_sample_exams(config.paths.resolved_exams_dir)

    original = json.loads((SAMPLE / "writing.json").read_text("utf-8"))
    assert _raw(config)["items"] == original["items"], "đề mẫu về bản gốc"
    copies = [
        p
        for p in config.paths.resolved_exams_dir.iterdir()
        if p.is_dir() and p.name not in ("writing-001", "mock-001")
    ]
    assert len(copies) == 1, "chữ đã sửa được giữ lại ở một bản sao"
    kept = json.loads((copies[0] / "writing.json").read_text("utf-8"))
    assert kept["items"][5]["email"]["subject"] == "Chữ tôi đã sửa"
    assert "bản sao" in kept["title"]

    _install_sample_exams(config.paths.resolved_exams_dir)  # mở app lần nữa: không thêm bản sao
    assert len([p for p in config.paths.resolved_exams_dir.iterdir() if p.is_dir()]) == 3


def test_damaged_sample_leaves_no_broken_copy(config: AppConfig):
    data = _raw(config)
    data["items"] = data["items"][:7]
    _write(config, data)
    _install_sample_exams(config.paths.resolved_exams_dir)
    names = sorted(p.name for p in config.paths.resolved_exams_dir.iterdir())
    assert names == ["mock-001", "writing-001"]
