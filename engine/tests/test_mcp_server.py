"""MCP server `toeic-speaking` (SPEC 8, PLAN_PHASE_3 §10), driven in memory with `mcp.Client`."""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest
from mcp import Client

from helpers import analyzed_session, make_test_video, valid_grade, valid_summary, video_timing
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.mcp_server.server import build_server

pytestmark = pytest.mark.anyio

GRADING_TOOLS = {
    "list_sessions": True,
    "get_session_overview": True,
    "get_item_evidence": True,
    "get_rubric": True,
    "get_grading_guide": True,
    "submit_item_grade": False,
    "submit_session_summary": False,
    "get_learner_history": True,
}
VIDEO_TOOLS = {
    "list_video_exams": True,
    "get_video_exam_draft": True,
    "get_video_frame": True,
    "save_exam_texts": False,
    "suggest_video_marks": True,
    "save_video_marks": False,
}
WRITING_TOOLS = {
    "list_writing_sessions": True,
    "get_writing_test": True,
    "submit_writing_grade": False,
    "submit_writing_summary": False,
    "list_writing_exams": True,
    "get_writing_sources": True,
    "save_writing_exam": False,
}
EVIDENCE_JSON_LIMIT = 20_000  # characters (~5-6k tokens), leaving room for images


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def config(tmp_path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


@pytest.fixture
def session_id(config) -> str:
    return analyzed_session(config)


def _text(result) -> str:
    return "\n".join(c.text for c in result.content if c.type == "text")


async def test_tools_are_declared_with_hints_and_schemas(config):
    async with Client(build_server(config)) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
    assert set(tools) == set(GRADING_TOOLS) | set(VIDEO_TOOLS) | set(WRITING_TOOLS)
    for name, read_only in (GRADING_TOOLS | VIDEO_TOOLS | WRITING_TOOLS).items():
        tool = tools[name]
        assert tool.description, name
        assert tool.annotations.read_only_hint is read_only, name
        assert tool.input_schema["type"] == "object"
        if name != "get_video_frame":  # returns an image, nothing structured
            assert tool.output_schema, name


async def test_grade_arguments_carry_the_real_schema(config):
    """Claude sees every required field of a grade up front instead of guessing them."""
    async with Client(build_server(config)) as client:
        tools = {t.name: t for t in (await client.list_tools()).tools}
    item = tools["submit_item_grade"].input_schema["properties"]["grade"]
    assert "feedback_vi" in item["required"] and "scores" in item["properties"]
    writing = tools["submit_writing_grade"].input_schema["properties"]["grade"]
    assert {"score", "corrected_en", "sample_en"} <= set(writing["required"])
    summary = tools["submit_writing_summary"].input_schema["properties"]["summary"]
    assert "top_priorities" in summary["required"]
    assert "$schema" not in json.dumps(item)


async def test_job_prompts_and_id_completion(config, session_id):
    from mcp.types import PromptReference

    async with Client(build_server(config)) as client:
        fill = await client.get_prompt("fill_writing_exam", {"exam_id": "writing:abc"})
        text = fill.messages[0].content.text
        assert "get_writing_sources" in text and "save_writing_exam" in text
        assert "writing:abc" in text and "From" in text
        mark = await client.get_prompt("mark_video_exam", {})
        assert "suggest_video_marks" in mark.messages[0].content.text
        got = await client.complete(
            PromptReference(type="ref/prompt", name="grade_session"),
            {"name": "session_id", "value": session_id[:4]},
        )
        assert session_id in got.completion.values
        # Every tool call leaves its time and name (never its arguments) for the Settings page.
        await client.call_tool("list_sessions", {})
    last = json.loads((config.paths.data_dir / "mcp_last_call.json").read_text("utf-8"))
    assert last["tool"] == "list_sessions" and set(last) == {"at", "tool"}


async def test_full_grading_flow(config, session_id):
    server = build_server(config)
    async with Client(server) as client:
        listed = (
            await client.call_tool("list_sessions", {"status": "analyzed"})
        ).structured_content
        assert listed["sessions"][0]["session_id"] == session_id
        assert listed["sessions"][0]["analyzed_questions"] == 11

        overview = await client.call_tool("get_session_overview", {"session_id": session_id})
        ov = overview.structured_content
        assert ov["ready_to_grade"] and ov["not_analyzed"] == []
        assert ov["metric_definitions"]
        assert len(ov["items"]) == 11

        rubric = (
            await client.call_tool("get_rubric", {"task": "express_opinion"})
        ).structured_content
        assert rubric["max_score"] == 5 and rubric["questions"] == [11]
        assert "Express an opinion" in rubric["rubric_markdown"]

        # Too-early summary is refused with a clear message.
        early = await client.call_tool(
            "submit_session_summary", {"session_id": session_id, "summary": valid_summary()}
        )
        assert early.is_error and "missing: Q1" in _text(early)

        # A wrong grade is rejected and says why; nothing is saved.
        bad = valid_grade(5)
        bad["scores"][0]["score"] = 4
        res = await client.call_tool(
            "submit_item_grade", {"session_id": session_id, "q": 5, "grade": bad}
        )
        assert res.is_error
        assert "scores[0].score: 4 is above the 0-3 range for Q5" in _text(res)

        for q in range(1, 12):
            res = await client.call_tool(
                "submit_item_grade",
                {"session_id": session_id, "q": q, "grade": valid_grade(q), "model": "claude-x"},
            )
            assert not res.is_error, _text(res)
        assert res.structured_content["remaining_questions"] == []

        done = await client.call_tool(
            "submit_session_summary", {"session_id": session_id, "summary": valid_summary([3])}
        )
        assert not done.is_error, _text(done)
        assert done.structured_content["raw_total"] == 26
        assert done.structured_content["scaled_range"] == [120, 140]
        assert "không phải điểm ETS" in done.structured_content["score_text"]

        history = await client.call_tool("get_learner_history", {})
        assert history.structured_content["sessions"][0]["raw_total"] == 26

        report = await client.read_resource(f"toeic://sessions/{session_id}/report")
        assert "Câu 11: Nêu quan điểm" in report.contents[0].text
        rubric_res = await client.read_resource("toeic://rubric/read_aloud")
        assert "intonation" in rubric_res.contents[0].text.lower()


async def test_item_evidence_is_compact_and_has_images(config, session_id):
    async with Client(build_server(config)) as client:
        for q in range(1, 12):
            res = await client.call_tool("get_item_evidence", {"session_id": session_id, "q": q})
            assert not res.is_error, _text(res)
            data = res.structured_content
            assert len(_text(res)) < EVIDENCE_JSON_LIMIT, (q, len(_text(res)))
            assert "config" not in data["evidence"] and "metric_definitions" not in data["evidence"]
            images = [c for c in res.content if c.type == "image"]
            assert len(images) == len(data["images"])
            if q in (3, 4):
                assert data["images"] == ["picture"] and images[0].mime_type == "image/png"
            if q in (8, 9, 10):
                assert data["images"] == ["document"]
            if q in (1, 2):
                assert data["prompt"]["reference_text"]
                assert data["criteria"] == ["pronunciation", "intonation_stress"]
            if q == 9:
                assert "expected_facts" in data["prompt"]
            words = data["evidence"]["asr"]["words"]
            assert words and len(words[0]) == 3
        missing = await client.call_tool("get_item_evidence", {"session_id": "nope", "q": 1})
        assert missing.is_error and "list_sessions" in _text(missing)


async def test_grade_session_prompt(config, session_id):
    async with Client(build_server(config)) as client:
        prompts = {p.name for p in (await client.list_prompts()).prompts}
        assert prompts == {"grade_session", "grade_writing", "fill_writing_exam", "mark_video_exam"}
        got = await client.get_prompt("grade_session", {"session_id": session_id})
        text = got.messages[0].content.text
    assert "You cannot hear audio" in text
    assert "submit_session_summary" in text and session_id in text
    assert "Never compute or estimate" in text


def test_server_import_does_not_load_heavy_libraries():
    code = (
        "import sys, toeic_grader.mcp_server.server as s; "
        "heavy = ('numpy', 'librosa', 'faster_whisper', 'av', 'scipy'); "
        "print([m for m in heavy if m in sys.modules])"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "[]", out.stdout


@pytest.fixture
def video_exam(config) -> str:
    pytest.importorskip("av")
    folder = config.paths.resolved_exams_dir / "vid"
    folder.mkdir(parents=True)
    video = folder / "mock.webm"
    make_test_video(video)
    timing = video_timing(video.name)
    timing["items"][0]["text"] = {"reference_text": "Typed passage."}
    (folder / "mock.timing.json").write_text(json.dumps(timing), encoding="utf-8")
    return "video:vid/mock.webm"


async def test_video_exam_tools(config, video_exam):
    async with Client(build_server(config)) as client:
        exams = (await client.call_tool("list_video_exams", {})).structured_content["exams"]
        assert exams[0]["exam_id"] == video_exam and exams[0]["has_marks"]
        assert "Q2: reference_text" in exams[0]["missing"]
        assert "Q1: reference_text" not in exams[0]["missing"]

        draft = await client.call_tool("get_video_exam_draft", {"exam_id": video_exam})
        assert draft.structured_content["items"][0]["text"] == {"reference_text": "Typed passage."}

        frame = await client.call_tool("get_video_frame", {"exam_id": video_exam, "q": 5})
        assert not frame.is_error, _text(frame)
        assert frame.content[0].type == "image" and frame.content[0].mime_type == "image/png"

        saved = await client.call_tool(
            "save_exam_texts",
            {
                "exam_id": video_exam,
                "q": 5,
                "text": {"question_text": "Where do you eat?", "context": ""},
            },
        )
        assert not saved.is_error, _text(saved)
        bad = await client.call_tool(
            "save_exam_texts", {"exam_id": video_exam, "q": 5, "text": {"image": "x.png"}}
        )
        assert bad.is_error and "Unknown text keys" in _text(bad)
    data = json.loads(
        (Path(config.paths.resolved_exams_dir) / "vid" / "mock.timing.json").read_text("utf-8")
    )
    assert data["items"][4]["text"] == {"question_text": "Where do you eat?"}


async def test_video_marks_tools(config, video_exam):
    path = Path(config.paths.resolved_exams_dir) / "vid" / "mock.timing.json"
    before = json.loads(path.read_text("utf-8"))
    items = [{"q": i["q"], "play": i["play"]} for i in before["items"]]
    async with Client(build_server(config)) as client:
        draft = await client.call_tool("suggest_video_marks", {"exam_id": video_exam})
        assert not draft.is_error, _text(draft)
        body = draft.structured_content
        assert body["has_marks"] is True and body["found"] + len(body["missing"]) == 11

        kept = await client.call_tool("save_video_marks", {"exam_id": video_exam, "items": items})
        assert kept.is_error and "replace=true" in _text(kept)

        short = await client.call_tool(
            "save_video_marks", {"exam_id": video_exam, "items": items[:10], "replace": True}
        )
        assert short.is_error and "Not saved" in _text(short)

        saved = await client.call_tool(
            "save_video_marks", {"exam_id": video_exam, "items": items, "replace": True}
        )
        assert not saved.is_error, _text(saved)
        assert saved.structured_content["replaced"] is True
    after = json.loads(path.read_text("utf-8"))
    assert after["items"][0]["text"] == {"reference_text": "Typed passage."}  # kept
    assert after["items"][0]["teacher_review"] == before["items"][0]["teacher_review"]
    assert after["items"][4]["resp_s"] == 15 and after["title"] == before["title"]


async def test_video_frame_without_marks(config):
    pytest.importorskip("av")
    folder = config.paths.resolved_exams_dir / "raw"
    folder.mkdir(parents=True)
    make_test_video(folder / "raw.webm")
    async with Client(build_server(config)) as client:
        no_time = await client.call_tool(
            "get_video_frame", {"exam_id": "video:raw/raw.webm", "q": 1}
        )
        assert no_time.is_error
        frame = await client.call_tool(
            "get_video_frame", {"exam_id": "video:raw/raw.webm", "q": 1, "at_s": 1.0}
        )
        assert not frame.is_error, _text(frame)


async def test_writing_grading_flow(config):
    """PLAN_WRITING W3: Claude reads a submitted Writing test (with the pictures) and grades it."""
    import shutil
    from importlib import resources

    from toeic_grader.exams import registry
    from toeic_grader.writing_sessions import WritingStore

    sample = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
    shutil.copytree(sample, config.paths.resolved_exams_dir / "writing-001")
    entry = registry.find(config.paths.resolved_exams_dir, "writing:writing-001")
    store = WritingStore(config)
    sid = store.create(entry, registry.load(entry))
    store.save_answer(sid, 1, "A man reads on a bench.", 30)
    async with Client(build_server(config)) as client:
        test = await client.call_tool("get_writing_test", {"session_id": sid})
        data = test.structured_content
        assert data["submitted"] is False and "submit" in data["next_step"]
        early = await client.call_tool(
            "submit_writing_grade", {"session_id": sid, "q": 1, "grade": {}}
        )
        assert early.is_error
        store.finish(sid)

        test = await client.call_tool("get_writing_test", {"session_id": sid})
        data = test.structured_content
        assert [i["q"] for i in data["items"]] == list(range(1, 9))
        given = data["items"][0]["measured"]["given_words"][0]
        assert given == {"word": "bench", "used_as": "bench"}
        assert data["items"][7]["max_score"] == 5 and "question" in data["items"][7]["prompt"]
        assert data["images"] == [f"Q{q} picture" for q in range(1, 6)]
        assert sum(c.type == "image" for c in test.content) == 5

        rubric = await client.call_tool("get_rubric", {"task": "respond_email"})
        rubric = rubric.structured_content
        assert rubric["questions"] == [6, 7] and rubric["max_score"] == 4

        def grade(q: int, score: int) -> dict:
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

        bad = await client.call_tool(
            "submit_writing_grade", {"session_id": sid, "q": 6, "grade": grade(6, 5)}
        )
        assert bad.is_error and "above the 0-4 range" in _text(bad)
        assert "Fix and resubmit:\n- " in _text(bad)
        for q in range(1, 9):
            res = await client.call_tool(
                "submit_writing_grade", {"session_id": sid, "q": q, "grade": grade(q, 2)}
            )
            assert not res.is_error, _text(res)
        summary = await client.call_tool(
            "submit_writing_summary",
            {"session_id": sid, "summary": valid_summary() | {"items_needing_human_review": []}},
        )
        out = summary.structured_content
        assert out["raw_total"] == 16 and out["raw_max"] == 28 and "0–200" in out["score_text"]
        listed = (await client.call_tool("list_writing_sessions", {})).structured_content
        assert listed["sessions"][0]["graded"] is True
        got = await client.get_prompt("grade_writing", {"session_id": sid})
        assert "submit_writing_grade" in got.messages[0].content.text


async def test_claude_fills_an_imported_writing_draft(config):
    """PLAN_WRITING W4: Claude reads the imported files and saves the eight questions."""
    import json as _json
    from importlib import resources

    from test_writing_import import TEXT, make_docx
    from toeic_grader.exams.writing_import import import_files

    png = (
        Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001")) / "q1_bench.png"
    ).read_bytes()
    name, report = import_files(
        config.paths.resolved_exams_dir, [("de.docx", make_docx([*TEXT, png]))], "Đề nhập"
    )
    assert not report.ok
    exam_id = f"writing:{name}"
    async with Client(build_server(config)) as client:
        listed = (await client.call_tool("list_writing_exams", {})).structured_content
        row = next(e for e in listed["exams"] if e["exam_id"] == exam_id)
        assert row["ready"] is False and row["has_sources"] is True

        src = await client.call_tool("get_writing_sources", {"exam_id": exam_id})
        data = src.structured_content
        assert data["images"] == ["sources/img-01.png"] and data["problems"]
        assert sum(c.type == "image" for c in src.content) == 1
        items = data["draft"]["items"]
        for q in range(1, 6):
            items[q - 1]["image"] = {"source": "sources/img-01.png", "crop": [0, 0, 0.5, 0.5]}
        saved = await client.call_tool(
            "save_writing_exam", {"exam_id": exam_id, "title": "Đề nhập", "items": items}
        )
        out = saved.structured_content
        assert out["ready"] is True, out["problems"]
        assert out["pictures"] == {f"Q{q}": f"q{q}.png" for q in range(1, 6)}
        pack_file = config.paths.resolved_exams_dir / name / "writing.json"
        pack = _json.loads(pack_file.read_text("utf-8"))
        assert pack["items"][0]["image"] == "q1.png" and pack["source"] == "de.docx"

        bad = await client.call_tool(
            "save_writing_exam",
            {
                "exam_id": exam_id,
                "title": "x",
                "items": [{"q": 1, "image": {"source": "../x.png", "crop": [0, 0, 1, 1]}}],
            },
        )
        assert bad.is_error and "Nothing saved" in _text(bad)


def _rename_while_blocked(config, monkeypatch, module, name):
    """From inside a tool, start a rename on another thread (a learner renaming in the app) and wait
    briefly. With the timing file locked for the whole tool the rename waits and lands after it."""
    import threading

    from toeic_grader.exams import manage, registry

    real = getattr(module, name)
    started: list[bool] = []

    def wrapped(*args, **kwargs):
        if started:  # the rename itself validates too: only the tool's own call starts one
            return real(*args, **kwargs)
        started.append(True)
        entry = registry.find(config.paths.resolved_exams_dir, "video:vid/mock.webm")
        worker = threading.Thread(target=manage.rename, args=(entry, "Tên mới của người học"))
        worker.start()
        worker.join(1.5)
        return real(*args, **kwargs)

    monkeypatch.setattr(module, name, wrapped)


async def test_save_exam_texts_does_not_lose_a_rename(config, video_exam, monkeypatch):
    import toeic_grader.exams.timing as timing

    path = Path(config.paths.resolved_exams_dir) / "vid" / "mock.timing.json"
    _rename_while_blocked(config, monkeypatch, timing, "write_timing")
    async with Client(build_server(config)) as client:
        done = await client.call_tool(
            "save_exam_texts", {"exam_id": video_exam, "q": 5, "text": {"question_text": "Hi?"}}
        )
        assert not done.is_error, _text(done)
    import time

    for _ in range(50):  # the rename finishes once the tool lets go of the lock
        if json.loads(path.read_text("utf-8")).get("title") == "Tên mới của người học":
            break
        time.sleep(0.05)
    data = json.loads(path.read_text("utf-8"))
    assert data["title"] == "Tên mới của người học"
    assert data["items"][4]["text"] == {"question_text": "Hi?"}


async def test_save_video_marks_does_not_lose_a_rename(config, video_exam, monkeypatch):
    import toeic_grader.exams.auto_apply as auto_apply

    path = Path(config.paths.resolved_exams_dir) / "vid" / "mock.timing.json"
    items = [{"q": i["q"], "play": i["play"]} for i in json.loads(path.read_text("utf-8"))["items"]]
    _rename_while_blocked(config, monkeypatch, auto_apply, "validate_timing_data")
    async with Client(build_server(config)) as client:
        done = await client.call_tool(
            "save_video_marks", {"exam_id": video_exam, "items": items, "replace": True}
        )
        assert not done.is_error, _text(done)
    import time

    for _ in range(50):
        if json.loads(path.read_text("utf-8")).get("title") == "Tên mới của người học":
            break
        time.sleep(0.05)
    assert json.loads(path.read_text("utf-8"))["title"] == "Tên mới của người học"
