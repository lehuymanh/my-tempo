"""Quote checks (v7-1): normalisation and the evidence fallback."""

from pathlib import Path

from toeic_grader.grading import validate


def test_dash_and_glued_spellings_match():
    assert not validate.quote_errors("p", "e-mail", "please send an email", "t", "")
    assert not validate.quote_errors("p", "email", "please send an e-mail", "t", "")
    assert not validate.quote_errors("p", "T-shirt", "I bought a tshirt", "t", "")
    assert validate.quote_errors("p", "send the", "please send an email", "t", "")


def test_transcript_rebuilt_from_asr_words_uses_the_w_key():
    ev = {"asr": {"words": [{"w": "hello"}, {"w": "there"}]}, "audio": {"duration_s": 10}}
    grade = {"feedback_vi": {"issues": [{"quote": "hello there", "timestamp_s": None}]}}
    assert validate._speaking_issue_errors(grade, ev) == []


def test_prompts_tell_to_quote_the_learner_not_the_reference():
    root = Path(__file__).resolve().parents[1] / "src" / "toeic_grader" / "prompts"
    for rel in ("grader_system.md", "rubrics/read_aloud.md"):
        text = (root / rel).read_text(encoding="utf-8")
        assert "skipped or misread word" in text, rel
