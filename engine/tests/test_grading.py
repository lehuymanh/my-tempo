"""Grade validation (SPEC 11), storage and the provisional 0-200 range (SPEC 12)."""

from __future__ import annotations

import copy
import sqlite3

import pytest

from helpers import analyzed_session, valid_grade, valid_summary
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.db import connect
from toeic_grader.grading import scale
from toeic_grader.grading.report import render_report
from toeic_grader.grading.store import GradeStore, GradingError
from toeic_grader.grading.validate import validate_item_grade, validate_summary
from toeic_grader.paths import db_path
from toeic_grader.sessions import SessionStore


@pytest.fixture
def config(tmp_path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


@pytest.mark.parametrize("q", range(1, 12))
def test_valid_grades_pass(q):
    assert validate_item_grade(q, valid_grade(q)) == []


@pytest.mark.parametrize(
    ("q", "mutate", "needle"),
    [
        (5, lambda g: g["scores"][0].update(score=4), "scores[0].score: 4 is above the 0-3 range"),
        (11, lambda g: g["scores"][0].update(score=5), None),
        (1, lambda g: g["scores"].pop(), "needs exactly one score"),
        (1, lambda g: g.update(improved_answer_en="x"), "improved_answer_en: must be null"),
        (3, lambda g: g.update(task="read_aloud"), "task: Q3 is 'describe_picture'"),
        (3, lambda g: g.update(q=4), "submitted for Q3"),
        (7, lambda g: g.pop("feedback_vi"), "'feedback_vi' is a required property"),
        (7, lambda g: g.update(extra=1), "Additional properties"),
        (7, lambda g: g["scores"].append({"criterion": "holistic", "score": 1}), "exactly one"),
        (8, lambda g: g["scores"][0].update(criterion="pronunciation"), "exactly one"),
        (9, lambda g: g.update(confidence="sure"), "confidence"),
    ],
)
def test_invalid_grades_say_what_is_wrong(q, mutate, needle):
    grade = copy.deepcopy(valid_grade(q))
    mutate(grade)
    errors = validate_item_grade(q, grade)
    if needle is None:
        assert errors == []
    else:
        assert any(needle in e for e in errors), errors


def test_summary_limits():
    assert validate_summary(valid_summary([3])) == []
    s = valid_summary()
    s["top_priorities"] = ["a", "b", "c", "d"]
    assert any("at most 3" in e for e in validate_summary(s))
    assert validate_summary(valid_summary([12]))


def test_scale_is_a_range_with_ets_levels():
    est = scale.estimate(28)  # 136.6 exact
    assert (est.low, est.high, est.midpoint) == (130, 150, 140)
    assert (est.level_low, est.level_high) == (6, 6)
    assert (scale.estimate(0).low, scale.estimate(0).high) == (0, 20)  # 20 wide at both ends
    assert (scale.estimate(41).low, scale.estimate(41).high) == (180, 200)
    assert (scale.estimate(21, raw_max=28).low, scale.estimate(21, raw_max=28).high) == (140, 160)
    assert scale.ets_level(30) == 1 and scale.ets_level(40) == 2 and scale.ets_level(105) == 4
    assert "không phải điểm ETS" in est.text()
    with pytest.raises(ValueError):
        scale.estimate(42)


def test_grading_flow_and_regrade(config):
    sid = analyzed_session(config)
    store = GradeStore(config)
    with pytest.raises(GradingError, match="missing: Q1"):
        store.save_summary(sid, valid_summary())
    for q in range(1, 12):
        res = store.save_item_grade(sid, q, valid_grade(q, 2), "mcp", "claude-sonnet-5-5")
    assert res["remaining_questions"] == []
    out = store.save_summary(sid, valid_summary([4]))
    assert out["raw_total"] == 2 * 13
    assert out["scaled_range"] == [120, 140]
    assert SessionStore(config).get(sid)["status"] == "graded"
    grades = store.grades(sid)
    assert grades[4]["needs_review"] and not grades[5]["needs_review"]
    assert grades[1]["model"] == "claude-sonnet-5-5"

    # Low confidence keeps needs_review True both before and after save_summary.
    low = valid_grade(6, 2)
    low["confidence"] = "low"
    store.save_item_grade(sid, 6, low, "mcp", None)
    assert store.grades(sid)[6]["needs_review"] is True
    store.save_summary(sid, valid_summary([4]))
    assert store.grades(sid)[6]["needs_review"] is True

    # Re-grading keeps the old grade and makes the summary stale.
    res = store.save_item_grade(sid, 5, valid_grade(5, 3), "mcp", None)
    assert res["replaced_previous_grade"] and res["summary_removed"]
    assert store.summary(sid) is None
    assert SessionStore(config).get(sid)["status"] == "analyzed"
    conn = connect(db_path(config.paths.data_dir))
    try:
        rows = conn.execute("SELECT q FROM grade_history").fetchall()
    finally:
        conn.close()
    assert [r["q"] for r in rows] == [5]
    store.save_summary(sid, valid_summary())
    history = store.learner_history("default")
    assert history[0]["raw_total"] == 27 and history[0]["item_points"][5] == 3
    listed = store.list_sessions(status="graded")
    assert listed[0]["id"] == sid and listed[0]["graded_count"] == 11

    report = render_report(SessionStore(config).get(sid), store.grades(sid), store.summary(sid))
    assert "Câu 11: Nêu quan điểm" in report and "Điểm câu 2/5" in report
    assert "không phải điểm ETS" in report


def test_learner_history_uses_one_connection(config, monkeypatch):
    """C4-06: listing the history must not open a connection per session and per read."""
    store = GradeStore(config)
    sid = analyzed_session(config)
    for q in range(1, 12):
        store.save_item_grade(sid, q, valid_grade(q, 3), "mcp", None)
    store.save_summary(sid, valid_summary())
    expected = store.learner_history("default", limit=10)
    opened = []
    real = GradeStore._connect

    def counting(self):
        opened.append(1)
        return real(self)

    monkeypatch.setattr(GradeStore, "_connect", counting)
    assert store.learner_history("default", limit=10) == expected
    assert len(opened) == 1


def test_unanalyzed_session_cannot_be_graded(config):
    sid = analyzed_session(config)
    conn = connect(db_path(config.paths.data_dir))
    try:
        with conn:
            conn.execute(
                "UPDATE items SET status = 'failed' WHERE session_id = ? AND q = 6", (sid,)
            )
    finally:
        conn.close()
    with pytest.raises(GradingError, match="questions 6 have no evidence"):
        GradeStore(config).save_item_grade(sid, 1, valid_grade(1), "mcp", None)


def test_deleting_a_session_removes_its_grades(config):
    sid = analyzed_session(config)
    store = GradeStore(config)
    store.save_item_grade(sid, 1, valid_grade(1), "mcp", None)
    store.save_item_grade(sid, 1, valid_grade(1, 3), "mcp", None)
    SessionStore(config).delete(sid)
    conn = sqlite3.connect(db_path(config.paths.data_dir))
    try:
        assert conn.execute("SELECT COUNT(*) FROM item_grades").fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM grade_history").fetchone()[0] == 0
    finally:
        conn.close()


def test_grades_endpoint_for_the_review_page(config):
    from fastapi.testclient import TestClient

    from helpers import fake_transcriber
    from toeic_grader.web.server import create_app

    sid = analyzed_session(config)
    client = TestClient(
        create_app(config, fake_transcriber()),
        base_url="http://127.0.0.1:8765",
        headers={"Origin": "http://127.0.0.1:8765"},
    )
    empty = client.get(f"/api/sessions/{sid}/grades").json()
    assert empty == {"grades": [], "summary": None}
    store = GradeStore(config)
    alt = {"instead_of": "I very like", "say": "I really like", "note_vi": "very không đi với like"}
    for q in range(1, 12):
        g = valid_grade(q)
        if q == 7:
            g["alternative_phrases"] = [alt]
        store.save_item_grade(sid, q, g, "mcp", None)
    store.save_summary(sid, valid_summary([2]))
    data = client.get(f"/api/sessions/{sid}/grades").json()
    assert [g["q"] for g in data["grades"]] == list(range(1, 12))
    # P6.3: the review page shows the alternative phrases; older grades have none.
    assert data["grades"][6]["alternative_phrases"] == [alt]
    assert data["grades"][0]["alternative_phrases"] == []
    assert data["grades"][1]["needs_review"] is True
    assert data["summary"]["score"]["scaled_range"] == [120, 140]
    assert client.get("/api/sessions/nope/grades").status_code == 404
    listed = client.get("/api/sessions").json()
    assert listed[0]["status"] == "graded"


def test_practice_session_holds_picked_questions_and_has_no_range(config):
    sid = analyzed_session(config, questions=[11, 3])
    sessions, store = SessionStore(config), GradeStore(config)
    got = sessions.get(sid)
    assert got["questions"] == [3, 11] and got["practice"]
    assert next(r for r in sessions.list() if r["id"] == sid)["item_count"] == 2
    assert sessions.exam_snapshot(sid)["questions"] == [3, 11]
    with pytest.raises(GradingError, match="not part of this session"):
        store.save_item_grade(sid, 5, valid_grade(5), "mcp", None)
    res = store.save_item_grade(sid, 3, valid_grade(3, 2), "mcp", None)
    assert res["remaining_questions"] == [11]
    with pytest.raises(GradingError, match="missing: Q11"):
        store.save_summary(sid, valid_summary())
    store.save_item_grade(sid, 11, valid_grade(11, 4), "mcp", None)
    out = store.save_summary(sid, valid_summary())
    assert (out["raw_total"], out["raw_max"], out["scaled_range"]) == (6, 8, None)
    assert "không quy đổi" in out["score_text"]
    assert store.summary(sid)["score"]["scaled_range"] is None
    assert "## Câu 5" not in render_report(got, store.grades(sid), store.summary(sid))


def test_bad_question_picks_are_refused(config):
    from helpers import copy_sample_pack
    from toeic_grader.exams import registry
    from toeic_grader.sessions import SessionError

    copy_sample_pack(config.paths.resolved_exams_dir)
    entry = registry.find(config.paths.resolved_exams_dir, "pack:mock-001")
    store = SessionStore(config)
    for bad, msg in (([], "chưa chọn"), ([3, 3], "hai lần"), ([12], "không có câu")):
        with pytest.raises(SessionError, match=msg):
            store.create(entry, registry.load(entry), bad)


# --- P6.3: model answers that fit the speaking time ------------------------------------------


def _words(n: int) -> str:
    return " ".join(["word"] * n)


@pytest.mark.parametrize(
    ("q", "ok_words", "too_many"),
    [(5, 35, 36), (8, 35, 36), (3, 68, 69), (7, 68, 69), (10, 68, 69), (11, 135, 136)],
)
def test_model_answer_over_the_word_budget_is_rejected(q, ok_words, too_many):
    """15 s: at most 35 words; 30 s: 68; 60 s: 135 (about 118-140 words a minute)."""
    from helpers import valid_grade
    from toeic_grader.grading.validate import validate_item_grade

    g = valid_grade(q)
    g["improved_answer_en"] = _words(ok_words)
    assert validate_item_grade(q, g) == []
    g["improved_answer_en"] = _words(too_many)
    errors = validate_item_grade(q, g)
    assert len(errors) == 1 and "improved_answer_en" in errors[0], errors
    assert f"{too_many} words" in errors[0] and "shorten" in errors[0]


def test_word_count_counts_contractions_and_numbers_once():
    from toeic_grader.grading.validate import count_words

    assert count_words("Well, it's 9 o'clock — I'd say the bus is fine.") == 10
    assert count_words("") == 0 and count_words(None) == 0


def test_short_model_answer_is_a_note_not_an_error():
    from helpers import valid_grade
    from toeic_grader.grading.validate import item_grade_notes, validate_item_grade

    g = valid_grade(11)
    g["improved_answer_en"] = _words(60)
    assert validate_item_grade(11, g) == []
    notes = item_grade_notes(11, g)
    assert notes and "60 words" in notes[0] and "105" in notes[0]
    g["improved_answer_en"] = _words(110)
    assert item_grade_notes(11, g) == []


def test_alternative_phrases_are_optional_and_at_most_three():
    from helpers import valid_grade
    from toeic_grader.grading.validate import validate_item_grade

    g = valid_grade(7)
    assert "alternative_phrases" not in g and validate_item_grade(7, g) == []
    alt = {
        "instead_of": "I very like it",
        "say": "I really like it",
        "note_vi": "very không đứng trước động từ",
    }
    g["alternative_phrases"] = [alt, alt, alt]
    assert validate_item_grade(7, g) == []
    g["alternative_phrases"] = [alt] * 4
    assert any("alternative_phrases" in e and "at most 3" in e for e in validate_item_grade(7, g))
    g["alternative_phrases"] = [{"instead_of": "x", "say": "y"}]
    assert any("note_vi" in e for e in validate_item_grade(7, g))
    g = valid_grade(1)
    g["alternative_phrases"] = [alt]
    assert any("Q1" in e and "alternative_phrases" in e for e in validate_item_grade(1, g))


def test_api_grader_schema_stays_structured_output_friendly():
    """The ItemGrade schema is also the structured-output schema: every object closed, no
    numeric/string/array-length keywords the API does not accept (limits are checked in code)."""
    from toeic_grader.exams.common import load_schema

    schema = load_schema("item_grade.schema.json")
    banned = {"maxItems", "minLength", "maxLength", "minimum", "maximum"}

    def walk(node):
        if isinstance(node, dict):
            if node.get("type") == "object":
                assert node.get("additionalProperties") is False, node
            assert not banned & node.keys(), node
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    walk(schema)
    assert "alternative_phrases" in schema["properties"]
    assert "alternative_phrases" not in schema["required"]


# ---- v7-1 / C4-09: quotes must be in the transcript, timestamps inside the recording ----------

EVIDENCE = {
    "asr": {"text": "I don't know, uh, the Harbor Hotel is near the station."},
    "audio": {"duration_s": 12.0},
}


def _with_issue(q: int, **issue):
    g = valid_grade(q)
    g["feedback_vi"]["issues"] = [
        {"timestamp_s": None, "quote": "", "problem": "p", "fix": "f", **issue}
    ]
    return g


def test_invented_quote_is_rejected_with_a_clear_message():
    errs = validate_item_grade(5, _with_issue(5, quote="the Harbour Hotel is far"), EVIDENCE)
    assert len(errs) == 1
    msg = errs[0]
    assert msg.startswith("feedback_vi.issues[0].quote:") and "the Harbour Hotel is far" in msg
    assert "transcript" in msg and 'set quote to ""' in msg
    assert "closest" in msg  # points at what the learner did say


def test_quote_survives_case_punctuation_curly_quotes_and_spaces():
    for quote in (
        "I DON'T know",
        "i don’t   know,",
        "dont know",
        "Harbor  Hotel is near",
        "I don't know … the station",  # the dots skip words
        "",
        "   ",
    ):
        assert validate_item_grade(5, _with_issue(5, quote=quote), EVIDENCE) == [], quote


def test_timestamp_must_fall_inside_the_recording():
    assert validate_item_grade(5, _with_issue(5, timestamp_s=12.5), EVIDENCE) == []  # slack
    assert validate_item_grade(5, _with_issue(5, timestamp_s=0), EVIDENCE) == []
    late = validate_item_grade(5, _with_issue(5, timestamp_s=40.0), EVIDENCE)
    assert len(late) == 1 and "timestamp_s" in late[0] and "12.0 s" in late[0]
    neg = validate_item_grade(5, _with_issue(5, timestamp_s=-1), EVIDENCE)
    assert len(neg) == 1 and "negative" in neg[0]


def test_without_evidence_quotes_are_not_checked():
    assert validate_item_grade(5, _with_issue(5, quote="anything at all", timestamp_s=99)) == []


def test_silent_answer_cannot_be_quoted():
    silent = {"asr": {"text": ""}, "audio": {"duration_s": 5.0}}
    assert validate_item_grade(5, _with_issue(5, quote="hello"), silent)
    assert validate_item_grade(5, _with_issue(5, quote=""), silent) == []


def test_store_path_rejects_invented_quote(config):
    from toeic_grader.sessions import SessionStore

    sid = analyzed_session(config)
    ev = SessionStore(config).evidence(sid, 5)
    assert validate_item_grade(5, valid_grade(5), ev) == []  # the sample quote "answer" is real
    bad = valid_grade(5)
    bad["feedback_vi"]["issues"][0]["quote"] = "banana split"
    assert validate_item_grade(5, bad, ev)


def test_writing_quote_must_be_in_the_answer():
    from toeic_grader.grading.validate import validate_writing_grade

    answer = "Yesterday I go to the office.  My boss didn’t came."
    g = {
        "q": 1, "task": "write_sentence", "score": 1, "rationale": "r", "confidence": "high",
        "limitations": [], "corrected_en": None, "sample_en": None,
        "feedback_vi": {
            "strengths": [],
            "issues": [{"quote": "I go to", "problem": "tense", "fix": "went"}],
            "practice": [],
        },
    }  # fmt: skip
    assert validate_writing_grade(1, "write_sentence", 3, g, answer) == []
    g["feedback_vi"]["issues"][0]["quote"] = "Didn't came"  # curly vs straight, capital D
    assert validate_writing_grade(1, "write_sentence", 3, g, answer) == []
    g["feedback_vi"]["issues"][0]["quote"] = "I goes to"
    errs = validate_writing_grade(1, "write_sentence", 3, g, answer)
    assert len(errs) == 1 and "I goes to" in errs[0] and "answer to Q1" in errs[0]
    assert validate_writing_grade(1, "write_sentence", 3, g) == []  # no answer text: unchecked
