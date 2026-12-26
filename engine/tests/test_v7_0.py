"""v7-0 grading fixes (docs/luu-tru/ke-hoach-v7.md 2.4, 2.5).

- 2.4: the get_grading_guide tool hands the pasted-message way the same grading guide that the
  Claude Code and MCP-prompt ways use (grading_prompt()).
- 2.5: Question 8 asks for one thing (a full model essay of about 300 words); a retry after a
  stopped Claude Code run grades only the questions still without a grade, and the run's progress
  never counts the grades it found at the start.
"""

from __future__ import annotations

import json
import shutil
import sys
from importlib import resources
from pathlib import Path

import pytest
from mcp import Client

from helpers import analyzed_session, valid_grade
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import registry
from toeic_grader.grading.claude_code import ClaudeCodeGrader
from toeic_grader.grading.store import GradeStore
from toeic_grader.grading.validate import validate_writing_grade
from toeic_grader.mcp_server.server import build_server, grading_prompt, prompt_file
from toeic_grader.writing_sessions import WritingStore

FAKE = [sys.executable, str(Path(__file__).with_name("fake_claude.py"))]


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def config(isolated_dirs: Path, tmp_path: Path) -> AppConfig:
    # The fake claude loads the default config, which reads TOEIC_DATA_DIR: the same database.
    return AppConfig(paths=PathsConfig(data_dir=isolated_dirs, exams_dir=tmp_path / "exams"))


@pytest.fixture
def log(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "fake-claude.json"
    monkeypatch.setenv("FAKE_CLAUDE_LOG", str(path))
    return path


def _text(result) -> str:
    return "\n".join(c.text for c in result.content if c.type == "text")


def _writing_session(config: AppConfig) -> str:
    sample = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
    shutil.copytree(sample, config.paths.resolved_exams_dir / "writing-001")
    entry = registry.find(config.paths.resolved_exams_dir, "writing:writing-001")
    store = WritingStore(config)
    sid = store.create(entry, registry.load(entry))
    store.save_answer(sid, 1, "A man reads on a bench.", 30)
    store.finish(sid)
    return sid


def _writing_grade(q: int, sample: str = "Sample.") -> dict:
    task = "write_sentence" if q <= 5 else "respond_email" if q <= 7 else "opinion_essay"
    return {
        "q": q,
        "task": task,
        "score": 2,
        "rationale": "r",
        "confidence": "high",
        "limitations": [],
        "corrected_en": None,
        "sample_en": sample,
        "feedback_vi": {"strengths": [], "issues": [], "practice": []},
    }


# --- 2.4 get_grading_guide ------------------------------------------------------------------


@pytest.mark.anyio
async def test_grading_guide_is_the_grading_prompt(config):
    sid = analyzed_session(config, questions=[3, 11])
    GradeStore(config).save_item_grade(sid, 3, valid_grade(3), "mcp", None)
    wid = _writing_session(config)
    async with Client(build_server(config)) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
        assert tools["get_grading_guide"].annotations.read_only_hint is True
        assert "FIRST" in tools["get_grading_guide"].description

        for kind in ("speaking", "writing"):
            res = await client.call_tool("get_grading_guide", {"kind": kind})
            assert not res.is_error, _text(res)
            assert _text(res) == grading_prompt(kind)

        speaking = await client.call_tool(
            "get_grading_guide", {"kind": "speaking", "session_id": sid}
        )
        assert _text(speaking) == grading_prompt("speaking", sid, graded=[3])
        assert prompt_file("grader_system.md") in _text(speaking)  # the rater rules arrive
        assert "Already graded: [3]" in _text(speaking)

        writing = await client.call_tool(
            "get_grading_guide", {"kind": "writing", "session_id": wid}
        )
        assert _text(writing) == grading_prompt("writing", wid)
        assert "Already graded" not in _text(writing)

        # The MCP prompts hand out the same text.
        prompt = await client.get_prompt("grade_session", {"session_id": sid})
        assert prompt.messages[0].content.text == _text(speaking)

        missing = await client.call_tool(
            "get_grading_guide", {"kind": "writing", "session_id": "nope"}
        )
        assert missing.is_error and "list_writing_sessions" in _text(missing)
        bad_kind = await client.call_tool("get_grading_guide", {"kind": "reading"})
        assert bad_kind.is_error


def test_server_instructions_point_at_the_guide(config):
    assert "get_grading_guide" in (build_server(config).instructions or "")


# --- 2.5 Question 8: a full model essay of about 300 words ------------------------------------


def test_question_8_asks_for_a_full_essay_everywhere():
    rubric = " ".join(prompt_file("rubrics", "opinion_essay.md").split())
    assert "outline" not in rubric.replace("not an outline", "")
    assert "full essay of about 300 words" in rubric
    assert "full essay of about 300 words" in " ".join(prompt_file("grade_writing.md").split())


def test_a_300_word_model_essay_passes_the_checks():
    essay = " ".join(["word"] * 320)
    assert validate_writing_grade(8, "opinion_essay", 5, _writing_grade(8, essay)) == []


# --- 2.5 a retry grades only what is left ------------------------------------------------------


def test_target_line_lists_the_questions_already_graded():
    assert grading_prompt("speaking", "s1").endswith("Grade session `s1`.")
    line = grading_prompt("speaking", "s1", graded=[5, 3]).splitlines()[-1]
    assert line.startswith("Grade session `s1`. Already graded: [3, 5].")
    assert "grade only the remaining questions" in line
    line = grading_prompt("writing", "w1", graded=[1]).splitlines()[-1]
    assert line.startswith("Grade Writing test `w1`. Already graded: [1].")
    # the workflow steps say the same, so Claude does not start again from Q1
    assert "not graded yet" in prompt_file("grade_session.md")
    assert "not graded yet" in prompt_file("grade_writing.md")


def test_a_retry_after_a_stopped_run_grades_only_the_rest(config, log, monkeypatch, tmp_path):
    sid = analyzed_session(config, questions=[3, 5, 11])
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)

    monkeypatch.setenv("FAKE_CLAUDE_MODE", "partial")  # hits the usage limit after one answer
    first = grader.get(grader.submit("speaking", sid, background=False))
    assert first is not None and first["state"] == "failed"
    assert (first["done"], first["total"], first["already_graded"]) == (1, 3, [])
    assert "Đã lưu 1/3 câu." in first["error"]
    store = GradeStore(config)
    assert list(store.grades(sid)) == [3]
    store.save_item_grade(sid, 3, valid_grade(3), "mcp", "first-run")  # a mark to find it again

    seen: list[tuple[int, int]] = []
    real = grader._progress
    gate = tmp_path / "gate"
    gate.mkdir()

    def watch(job):
        real(job)
        seen.append((job.done, job.total))
        (gate / str(len(seen))).touch()  # lets the fake Claude go on to its next answer

    monkeypatch.setattr(grader, "_progress", watch)
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "grade")
    # Claude waits after each answer until the progress was read, so the first reading really is
    # "one answer of two", however busy the computer is.
    monkeypatch.setenv("FAKE_CLAUDE_SYNC", str(gate))
    second = grader.get(grader.submit("speaking", sid, background=False))
    assert second is not None and second["state"] == "done", second
    assert second["already_graded"] == [3]
    assert (second["done"], second["total"], second["summary_saved"]) == (2, 2, True)
    assert seen and seen[0] == (1, 2)  # the old grade of Q3 is never counted as progress
    assert all(done <= total for done, total in seen)

    prompt = json.loads(log.read_text("utf-8"))["prompt"]
    assert f"Grade session `{sid}`. Already graded: [3]." in prompt
    assert "grade only the remaining questions" in prompt
    assert store.grades(sid)[3]["model"] == "first-run"  # Q3 was not graded again


def test_a_stopped_retry_reports_only_this_runs_answers(config, log, monkeypatch):
    sid = analyzed_session(config, questions=[3, 5, 11])
    GradeStore(config).save_item_grade(sid, 3, valid_grade(3), "mcp", None)
    monkeypatch.setenv("FAKE_CLAUDE_MODE", "fail")
    grader = ClaudeCodeGrader(config, find=lambda: FAKE)
    job = grader.get(grader.submit("speaking", sid, background=False))
    assert job is not None and job["state"] == "failed"
    assert (job["done"], job["total"]) == (0, 2)
    assert "Đã lưu 0/2 câu còn lại." in job["error"]
