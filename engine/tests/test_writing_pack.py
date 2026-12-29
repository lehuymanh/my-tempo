"""TOEIC Writing packs
: format, checks, official timing, rubrics."""

from __future__ import annotations

import json
import shutil
from importlib import resources
from pathlib import Path

import pytest

from toeic_grader.exams.common import ExamError
from toeic_grader.exams.writing import (
    ESSAY_MIN_WORDS,
    SECTIONS,
    SPEC,
    WRITING_NAME,
    find_given,
    load_writing,
    measure,
    sentence_count,
    validate_writing,
    word_count,
)
from toeic_grader.mcp_server.server import prompt_file

SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


@pytest.fixture
def pack(tmp_path: Path) -> Path:
    target = tmp_path / "w"
    shutil.copytree(SAMPLE, target)
    return target


def _edit(pack: Path, change) -> None:
    path = pack / WRITING_NAME
    data = json.loads(path.read_text("utf-8"))
    change(data)
    path.write_text(json.dumps(data), encoding="utf-8")


def test_sample_pack_is_valid():
    wp = load_writing(SAMPLE)
    assert [i["q"] for i in wp.data["items"]] == list(range(1, 9))
    assert all(len(wp.item(q)["words"]) == 2 for q in range(1, 6))
    assert wp.media_path("q1_bench.png") == (SAMPLE / "q1_bench.png").resolve()
    assert wp.media_path("writing.json") is None  # only referenced pictures are served
    assert wp.media_path("../mock-001/manifest.json") is None


def test_official_structure():
    # 8 minutes for Q1-5 together, 10 + 10 for the e-mails, 30 for the essay: 58 timed minutes
    # (the handbook gives the whole Writing section as 60 minutes, directions screens included).
    assert SECTIONS[0] == ((1, 2, 3, 4, 5), 480)
    assert sum(seconds for _, seconds in SECTIONS) == 58 * 60
    assert [SPEC[q].max_score for q in range(1, 9)] == [3, 3, 3, 3, 3, 4, 4, 5]


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda d: d["items"].pop(), "còn thiếu câu 8"),
        (lambda d: d["items"][0]["words"].append("extra"), "Câu 1: thiếu hai từ"),
        (lambda d: d["items"][0].update(words=["bench", "Bench"]), "trùng"),
        (lambda d: d["items"][1].update(image="missing.png"), "không tìm thấy"),
        (lambda d: d["items"][2].update(image="../outside.png"), "ngoài thư mục"),
        (lambda d: d["items"][5].update(task="opinion_essay"), "Câu 6: thiếu câu hỏi"),
        (lambda d: d["items"][7].pop("question"), "Câu 8: thiếu câu hỏi"),
    ],
)
def test_broken_packs_are_rejected(pack: Path, change, message: str):
    _edit(pack, change)
    report, _ = validate_writing(pack)
    assert not report.ok
    assert any(message in e for e in report.errors), report.errors
    with pytest.raises(ExamError):
        load_writing(pack)


@pytest.mark.parametrize("task", ["write_sentence", "respond_email", "opinion_essay"])
def test_every_writing_task_has_a_rubric(task: str):
    text = prompt_file("rubrics", f"{task}.md")
    assert "| Score |" in text and "app's own paraphrase" in text


@pytest.mark.parametrize(
    ("text", "given", "found"),
    [
        ("A man is reading a book.", "read", "reading"),
        ("She pushed the boxes onto the cart.", "box", "boxes"),
        ("He is running to the bus.", "run", "running"),
        ("Two women sat on the bench.", "sit", "sat"),
        ("The cup is next to the laptop.", "next to", "next to"),
        ("The cup is next of the laptop.", "next to", None),
        ("The children's toys are here.", "child", "children's"),
        ("He carried the umbrella.", "carry", "carried"),
        ("A box is on the table.", "push", None),
        ("The flowers are dying in the sun.", "die", "dying"),
        ("They built a house last year.", "build", "built"),
        ("He broke the vase.", "break", "broke"),
        ("The show began at noon.", "begin", "began"),
        ("Two mice eat the cheese.", "mouse", "mice"),
        ("This option is better.", "good", "better"),
        ("A cup is next-to a laptop.", "next to", "next to"),
        ("The check in desk is busy.", "check-in", "check in"),
        ("She is a well-known author.", "well", None),
    ],
)
def test_given_words_are_found_in_any_form(text: str, given: str, found: str | None):
    assert find_given(text, given) == found


@pytest.mark.parametrize(
    ("text", "count"),
    [
        ("Mr. Smith sits on a bench.", 1),
        ("The meeting starts at 9:30 a.m. in room 2.", 1),
        ("The meeting starts at 9 a.m. We should hurry.", 2),
        ("She works at U.S. Bank in New York.", 1),
        ("Dr. Lee read the chart, e.g. the sales figures.", 1),
        ("He waits... and then he leaves.", 1),
        ("No. I do not agree.", 2),
        ("he sits. she reads.", 2),
        ("", 0),
    ],
)
def test_abbreviations_do_not_end_a_sentence(text: str, count: int):
    assert sentence_count(text) == count


def test_words_are_counted_without_loose_punctuation():
    assert word_count("hello - world ... ! ?") == 2
    assert word_count("I don't have 3 e-mails.") == 5


def test_measure_reports_facts_per_task():
    wp = load_writing(SAMPLE)
    one = measure(wp.item(1), "A woman reads a book. She sits on a bench.")
    assert one["words"] == 10 and one["sentences"] == 2 and one["one_sentence"] is False
    assert [g["used_as"] for g in one["given_words"]] == ["bench", "reads"]
    reply = "Dear Ms. Park,\n\nCould you add a projector? Is lunch included?\n\nThanks"
    mail = measure(wp.item(6), reply)
    assert mail["question_marks"] == 2 and mail["paragraphs"] == 3
    essay = measure(wp.item(8), " ".join(["word"] * 300))
    assert essay["meets_min_words"] is True and essay["min_words"] == ESSAY_MIN_WORDS
    assert measure(wp.item(8), "")["words"] == 0
    assert sentence_count('He said "Go." Then he left!') == 2
