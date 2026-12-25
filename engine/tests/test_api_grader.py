"""Grading through the Claude API (SPEC 9, PLAN_WRITING W6) with a fake SDK client: no network,
and an in-memory keyring so the real Windows Credential Manager is never touched."""

from __future__ import annotations

import json
import shutil
import time
from importlib import resources
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import keyring
import pytest
from fastapi.testclient import TestClient
from keyring.backend import KeyringBackend
from keyring.errors import PasswordDeleteError

from helpers import analyzed_session, fake_transcriber, valid_grade, valid_summary
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.db import connect
from toeic_grader.exams import registry
from toeic_grader.grading import api_grader
from toeic_grader.grading.api_grader import ApiGrader, ApiGradingError
from toeic_grader.paths import db_path
from toeic_grader.web.server import create_app
from toeic_grader.writing_sessions import WritingStore

KEY = "test-key-0123456789abcdef"
BASE = "http://127.0.0.1:8765"
SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


class MemoryKeyring(KeyringBackend):
    priority = 1  # type: ignore[assignment]

    def __init__(self) -> None:
        super().__init__()
        self.store: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, username: str) -> str | None:
        return self.store.get((service, username))

    def set_password(self, service: str, username: str, password: str) -> None:
        self.store[(service, username)] = password

    def delete_password(self, service: str, username: str) -> None:
        if self.store.pop((service, username), None) is None:
            raise PasswordDeleteError("not set")


@pytest.fixture(autouse=True)
def memory_keyring():
    old = keyring.get_keyring()
    ring = MemoryKeyring()
    keyring.set_keyring(ring)
    yield ring
    keyring.set_keyring(old)


@pytest.fixture
def config(tmp_path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


class FakeClient:
    """Answers like the SDK's messages.stream(...).get_final_message(); `reply(request)` returns
    the JSON answer, or "refusal"."""

    def __init__(self, reply) -> None:
        self.calls: list[dict[str, Any]] = []
        self.messages = self
        self.reply = reply

    def stream(self, **request: Any) -> Any:
        self.calls.append(request)
        out = self.reply(request)
        usage = SimpleNamespace(
            input_tokens=1000,
            output_tokens=500,
            cache_read_input_tokens=200,
            cache_creation_input_tokens=None,
        )
        msg = SimpleNamespace(
            stop_reason="refusal" if out == "refusal" else "end_turn",
            content=[SimpleNamespace(type="text", text=json.dumps(out))],
            usage=usage,
        )

        class Stream:
            def __enter__(self) -> Any:
                return self

            def __exit__(self, *exc: object) -> None:
                return None

            def get_final_message(self) -> Any:
                return msg

        return Stream()


def asked_q(request: dict[str, Any]) -> int | None:
    """The question of a grading request, None for the summary."""
    if "SessionSummary JSON object" in request["system"][0]["text"]:
        return None
    return int(json.loads(request["messages"][0]["content"][0]["text"])["q"])


def writing_grade(q: int, score: int = 2) -> dict[str, Any]:
    task = "write_sentence" if q <= 5 else "respond_email" if q <= 7 else "opinion_essay"
    return {
        "q": q,
        "task": task,
        "score": score,
        "rationale": "r",
        "confidence": "high",
        "limitations": [],
        "corrected_en": None,
        "sample_en": "Sample.",
        "feedback_vi": {"strengths": [], "issues": [], "practice": []},
    }


def writing_reply(request: dict[str, Any]) -> dict[str, Any]:
    q = asked_q(request)
    return valid_summary() if q is None else writing_grade(q)


def writing_test(config: AppConfig, *, submit: bool = True) -> str:
    folder = config.paths.resolved_exams_dir / "writing-001"
    if not folder.exists():
        shutil.copytree(SAMPLE, folder)
    entry = registry.find(config.paths.resolved_exams_dir, "writing:writing-001")
    store = WritingStore(config)
    sid = store.create(entry, registry.load(entry))
    store.save_answer(sid, 1, "A man reads on a bench.", 30)
    if submit:
        store.finish(sid)
    return sid


def usage_rows(config: AppConfig, table: str) -> list[Any]:
    conn = connect(db_path(config.paths.data_dir))
    try:
        return conn.execute(f"SELECT q, model, est_cost_usd FROM {table} ORDER BY id").fetchall()
    finally:
        conn.close()


def test_prompts_drop_the_mcp_workflow_and_schemas_fit_structured_outputs():
    for name in ("grade_writing.md", "grade_session.md"):
        text = api_grader.without_workflow(api_grader.prompt_file(name))
        assert "## Workflow" not in text and "## Rules" in text
    schema = api_grader._schema("writing_grade.schema.json")
    assert not [k for k in schema if k.startswith("$")] and schema["additionalProperties"] is False


def test_key_lives_in_the_keyring(memory_keyring):
    assert api_grader.get_key() is None
    with pytest.raises(ApiGradingError):
        api_grader.set_key("too short")
    api_grader.set_key(f"  {KEY}\n")
    assert memory_keyring.store == {("toeic-grader", "anthropic-api-key"): KEY}
    api_grader.delete_key()
    api_grader.delete_key()  # deleting twice is fine
    assert api_grader.get_key() is None


def test_writing_graded_with_one_retry_and_a_failed_question(config):
    sid = writing_test(config)
    api_grader.set_key(KEY)
    tries: dict[int, int] = {}

    def reply(request):
        q = asked_q(request)
        if q is None:
            return valid_summary()
        tries[q] = tries.get(q, 0) + 1
        if q == 3:
            return "refusal"
        if q == 6 and tries[q] == 1:
            return writing_grade(6, score=5)  # above the 0-4 range: sent back once
        return writing_grade(q)

    fake = FakeClient(reply)
    grader = ApiGrader(config, client_factory=lambda key: fake)
    job = grader.get(grader.submit("writing", sid, "claude-sonnet-5-5", background=False))
    assert job["state"] == "done" and job["total"] == 9
    assert [f["q"] for f in job["failed"]] == [3] and not job["summary_saved"]
    assert tries[6] == 2
    retry = next(c for c in fake.calls if asked_q(c) == 6 and len(c["messages"]) == 3)
    assert retry["messages"][1]["role"] == "assistant"
    assert "0-4" in retry["messages"][2]["content"]

    q1 = next(c for c in fake.calls if asked_q(c) == 1)
    assert q1["model"] == "claude-sonnet-5-5"
    assert q1["output_config"]["format"]["type"] == "json_schema"
    assert q1["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert api_grader.prompt_file("rubrics", "write_sentence.md") in q1["system"][0]["text"]
    assert "Workflow (MCP" not in q1["system"][0]["text"]
    assert [b["type"] for b in q1["messages"][0]["content"]] == ["text", "text", "image"]
    sent = json.loads(q1["messages"][0]["content"][0]["text"])
    assert sent["answer"] == "A man reads on a bench."
    assert "thinking" not in q1  # adaptive thinking is the models' default
    assert len(WritingStore(config).grades(sid)) == 7

    # Grading again does only what is missing, then the summary.
    fake.calls.clear()
    fake.reply = writing_reply
    job = grader.get(grader.submit("writing", sid, "claude-sonnet-5-5", background=False))
    assert [asked_q(c) for c in fake.calls] == [3, None]
    assert job["summary_saved"] and job["state"] == "done" and job["total"] == 2
    assert WritingStore(config).summary(sid)["score"]["raw_total"] == 16

    rows = usage_rows(config, "writing_api_usage")
    assert [r["q"] for r in rows].count(None) == 1 and len(rows) == 10  # 8 + Q3 again + summary
    q6 = next(r for r in rows if r["q"] == 6)  # two requests: 2000 in, 1000 out, 400 cache reads
    assert q6["est_cost_usd"] == pytest.approx((2000 * 2 + 1000 * 10 + 400 * 0.1) / 1e6)


def test_speaking_graded_from_evidence_and_pictures(config):
    sid = analyzed_session(config)
    api_grader.set_key(KEY)

    def reply(request):
        q = asked_q(request)
        return valid_summary() if q is None else valid_grade(q)

    fake = FakeClient(reply)
    grader = ApiGrader(config, client_factory=lambda key: fake)
    job = grader.get(grader.submit("speaking", sid, "claude-haiku-5-5", background=False))
    assert job["summary_saved"] and not job["failed"] and job["total"] == 12
    q3 = next(c for c in fake.calls if asked_q(c) == 3)
    sent = json.loads(q3["messages"][0]["content"][0]["text"])
    assert sent["evidence"] and sent["criteria"] == ["holistic"]
    assert "image" in [b["type"] for b in q3["messages"][0]["content"]]
    assert "Metric definitions" in q3["system"][0]["text"]
    assert len(usage_rows(config, "api_usage")) == 12


def test_refuses_without_key_or_when_not_ready(config):
    sid = analyzed_session(config)
    grader = ApiGrader(config, client_factory=lambda key: pytest.fail("no request expected"))
    with pytest.raises(ApiGradingError, match="API key"):
        grader.submit("speaking", sid, "claude-sonnet-5-5")
    api_grader.set_key(KEY)
    with pytest.raises(ApiGradingError, match="Model"):
        grader.submit("speaking", sid, "gpt-4")
    with pytest.raises(ApiGradingError, match="chưa nộp"):
        grader.submit("writing", writing_test(config, submit=False), "claude-sonnet-5-5")


def test_web_endpoints(config):
    client = TestClient(
        create_app(config, fake_transcriber()), base_url=BASE, headers={"Origin": BASE}
    )
    assert client.get("/api/claude-api").json()["has_key"] is False
    bad = client.put("/api/claude-api/key", json={"key": "short key"})
    assert bad.status_code == 422 and "short key" not in bad.text
    assert client.put("/api/claude-api/key", json={"key": KEY}).json()["has_key"]
    info = client.get("/api/claude-api").json()
    assert info["has_key"] and KEY not in json.dumps(info)
    assert info["model"] == "claude-sonnet-5-5" and len(info["models"]) == 3

    missing = client.post("/api/claude-api/grade", json={"kind": "writing", "session_id": "x"})
    assert missing.status_code == 404

    sid = writing_test(config)
    client.app.state.api_grader.client_factory = lambda key: FakeClient(writing_reply)
    job = client.post("/api/claude-api/grade", json={"kind": "writing", "session_id": sid}).json()
    deadline = time.monotonic() + 20
    while job["state"] == "running" and time.monotonic() < deadline:
        time.sleep(0.05)
        job = client.get(f"/api/claude-api/jobs/{job['job_id']}").json()
    assert job["summary_saved"], job
    assert client.get("/api/claude-api/jobs/unknown").status_code == 404
    assert client.delete("/api/claude-api/key").json() == {"has_key": False}


def test_quote_error_gets_an_extra_round_then_the_quote_is_dropped_not_the_grade():
    from toeic_grader.grading import api_grader, validate

    bad = {"feedback_vi": {"issues": [{"quote": "zzz qqq"}, {"quote": "hello"}]}}
    saved: list[Any] = []

    def accept(grade: Any) -> list[str]:
        errs = [
            e
            for i, it in enumerate(grade["feedback_vi"]["issues"])
            for e in validate.quote_errors(
                f"feedback_vi.issues[{i}].quote", it["quote"], "hello there", "t", ""
            )
        ]
        if not errs:
            saved.append(grade)
        return errs

    client = FakeClient(lambda request: bad)
    ok, problems, _ = api_grader.ask(
        client, "m", [{"text": "s"}], [{"type": "text", "text": "x"}], {}, accept
    )
    assert ok and problems == []
    assert len(client.calls) == 3
    assert [i["quote"] for i in saved[0]["feedback_vi"]["issues"]] == ["", "hello"]
    assert bad["feedback_vi"]["issues"][0]["quote"] == "zzz qqq"  # the answer itself is untouched

    # another kind of problem is still a failure, with the original text
    client = FakeClient(lambda request: bad)
    ok, problems, _ = api_grader.ask(
        client, "m", [{"text": "s"}], [], {}, lambda g: ["scores: bad"]
    )
    assert not ok and problems == ["scores: bad"] and len(client.calls) == 2
    assert api_grader.only_quote_errors(['feedback_vi.issues[0].quote: "x" is not in y'])
    assert not api_grader.only_quote_errors(["scores: bad"])
