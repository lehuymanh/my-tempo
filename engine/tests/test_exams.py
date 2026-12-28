from __future__ import annotations

import json
from pathlib import Path

import pytest

from helpers import (
    copy_sample_pack,
    ffmpeg_available,
    load_manifest,
    make_test_video,
    standard_timing,
    video_timing,
    write_manifest,
)
from toeic_grader.exams import registry
from toeic_grader.exams.common import ValidationReport
from toeic_grader.exams.manifest import validate_pack
from toeic_grader.exams.timing import validate_timing_data
from toeic_grader.exams.timings import STANDARD, TOTAL_RESPONSE_S


def test_official_structure():
    assert TOTAL_RESPONSE_S == 330
    assert [STANDARD[q].task for q in (1, 3, 5, 8, 11)] == [
        "read_aloud",
        "describe_picture",
        "respond_questions",
        "respond_info",
        "express_opinion",
    ]
    # Q1-2 each carry two 0-3 scores (pronunciation, intonation), hence +3 twice.
    assert sum(s.max_score for s in STANDARD.values()) + 3 + 3 == 41


@pytest.fixture
def pack(tmp_path: Path) -> Path:
    return copy_sample_pack(tmp_path)


def test_sample_pack_is_valid(pack: Path):
    report, data = validate_pack(pack)
    assert report.ok, report.errors
    assert report.warnings == []
    assert data is not None and len(data["items"]) == 11


def _errors_after(pack: Path, mutate) -> ValidationReport:
    data = load_manifest(pack)
    mutate(data)
    write_manifest(pack, data)
    return validate_pack(pack)[0]


def test_missing_question(pack: Path):
    def drop(d):
        d["items"] = d["items"][:-1]

    report = _errors_after(pack, drop)
    assert not report.ok


def test_duplicate_question(pack: Path):
    def dup(d):
        d["items"][10] = {**d["items"][9]}

    report = _errors_after(pack, dup)
    assert any("1–11" in e for e in report.errors)


def test_wrong_task_for_question(pack: Path):
    def swap(d):
        d["items"][10]["task"] = "respond_questions"

    report = _errors_after(pack, swap)
    assert any("express_opinion" in e for e in report.errors)


def test_non_standard_timing_is_error_unless_custom(pack: Path):
    def slow(d):
        d["items"][0]["resp_s"] = 50

    report = _errors_after(pack, slow)
    assert any("resp_s" in e for e in report.errors)

    def custom(d):
        d["custom_timing"] = True

    report = _errors_after(pack, custom)
    assert report.ok
    assert any("resp_s" in w for w in report.warnings)


def test_missing_media_file(pack: Path):
    (pack / "q3_market.png").unlink()
    report = validate_pack(pack)[0]
    assert any("q3_market.png" in e for e in report.errors)


def test_media_outside_pack_rejected(pack: Path, tmp_path: Path):
    (tmp_path / "secret.png").write_bytes(b"x")

    def escape(d):
        d["items"][2]["image"] = "../secret.png"

    report = _errors_after(pack, escape)
    assert any("ngoài thư mục" in e for e in report.errors)


def test_schema_requires_reference_text(pack: Path):
    def strip(d):
        del d["items"][0]["reference_text"]

    report = _errors_after(pack, strip)
    assert any("reference_text" in e for e in report.errors)


def test_info_questions_need_a_document(pack: Path):
    def strip(d):
        for item in d["items"]:
            item.pop("document_image", None)
            item.pop("document_data", None)

    report = _errors_after(pack, strip)
    assert any("document" in e for e in report.errors)


def test_missing_scene_notes_is_warning(pack: Path):
    def strip(d):
        del d["items"][2]["scene_notes"]

    report = _errors_after(pack, strip)
    assert report.ok
    assert any("scene_notes" in w for w in report.warnings)


def test_invalid_json(pack: Path):
    (pack / "manifest.json").write_text("{", encoding="utf-8")
    assert not validate_pack(pack)[0].ok


# --- timing files ----------------------------------------------------------------------


@pytest.fixture
def video_dir(tmp_path: Path) -> Path:
    folder = tmp_path / "videos"
    folder.mkdir()
    (folder / "de.mp4").write_bytes(b"not really a video")
    return folder


def _timing_report(video_dir: Path, data: dict, probe: bool = False) -> ValidationReport:
    report = ValidationReport()
    validate_timing_data(data, video_dir, report, probe=probe)
    return report


def test_standard_timing_valid(video_dir: Path):
    report = _timing_report(video_dir, standard_timing("de.mp4"))
    assert report.ok, report.errors


def test_custom_timing_needs_flag(video_dir: Path):
    data = video_timing("de.mp4")
    assert _timing_report(video_dir, data).ok
    data.pop("custom_timing")
    assert any("resp_s" in e for e in _timing_report(video_dir, data).errors)


def test_play_segment_may_not_overlap_sample_answer(video_dir: Path):
    data = standard_timing("de.mp4")
    data["items"][0]["play"] = [[0.0, 1.5]]  # runs into the sample answer at 1.0
    report = _timing_report(video_dir, data)
    assert any("đáp án" in e for e in report.errors)


def test_play_segments_must_be_in_order(video_dir: Path):
    data = standard_timing("de.mp4")
    data["items"][1]["play"] = [[0.2, 0.5]]  # Q2 prompt before Q1's ends
    report = _timing_report(video_dir, data)
    assert any("trước khi đoạn đề trước" in e for e in report.errors)


def test_segment_end_after_start(video_dir: Path):
    data = standard_timing("de.mp4")
    data["items"][0]["play"] = [[1.0, 1.0]]
    data["items"][0].pop("sample_answer")
    assert any("phải sau" in e for e in _timing_report(video_dir, data).errors)


def test_prep_zero_allowed_other_values_not(video_dir: Path):
    data = standard_timing("de.mp4")
    data["items"][0]["prep_s"] = 45
    assert _timing_report(video_dir, data).ok
    data["items"][0]["prep_s"] = 10
    assert any("prep_s" in e for e in _timing_report(video_dir, data).errors)


def test_missing_video_file(video_dir: Path):
    data = standard_timing("missing.mp4")
    assert any("video" in e for e in _timing_report(video_dir, data).errors)


@pytest.mark.skipif(not ffmpeg_available(), reason="needs ffmpeg/ffprobe")
def test_segments_beyond_video_end(tmp_path: Path):
    make_test_video(tmp_path / "real.webm")
    data = standard_timing("real.webm")
    assert _timing_report(tmp_path, data, probe=True).ok
    data["items"][10]["teacher_review"] = [[32.0, 99.0]]
    report = _timing_report(tmp_path, data, probe=True)
    assert any("độ dài video" in e for e in report.errors)


# --- discovery -------------------------------------------------------------------------


def test_registry_discovers_packs_and_videos(tmp_path: Path):
    exams = tmp_path / "exams"
    copy_sample_pack(exams)
    vids = exams / "videos"
    vids.mkdir()
    (vids / "a.mp4").write_bytes(b"x")
    (vids / "b.mp4").write_bytes(b"x")
    (vids / "b.timing.json").write_text(json.dumps(standard_timing("b.mp4")), encoding="utf-8")
    entries = {e.id: e for e in registry.discover(exams)}
    assert entries["pack:mock-001"].ready
    assert not entries["video:videos/a.mp4"].ready
    assert entries["video:videos/b.mp4"].ready
    with pytest.raises(KeyError):
        registry.find(exams, "pack:../etc")


def test_video_without_marks_shows_the_title_kept_at_import(tmp_path: Path):
    exams = tmp_path / "exams"
    folder = exams / "3"
    folder.mkdir(parents=True)
    (folder / "3.mp4").write_bytes(b"x")
    (folder / "source.json").write_text(
        json.dumps({"source": "youtube", "title": "한국어 시험 3"}, ensure_ascii=False), "utf-8"
    )
    (folder / "other.mp4").write_bytes(b"x")  # a second video must not borrow that title
    entries = {e.id: e for e in registry.discover(exams)}
    assert entries["video:3/3.mp4"].title == "한국어 시험 3"
    assert entries["video:3/other.mp4"].title == "other"


@pytest.mark.parametrize("content", ["{not json", "[]", '{"title": 5}', '{"title": "  "}', ""])
def test_damaged_source_file_falls_back_to_the_file_name(tmp_path: Path, content: str):
    folder = tmp_path / "exams" / "3"
    folder.mkdir(parents=True)
    (folder / "3.mp4").write_bytes(b"x")
    (folder / "source.json").write_text(content, "utf-8")
    assert registry.discover(tmp_path / "exams")[0].title == "3"
    (folder / "source.json").write_bytes(b"\xff\xfe\x00bad")
    assert registry.discover(tmp_path / "exams")[0].title == "3"


def test_timing_without_title_uses_the_kept_title_and_a_saved_title_wins(tmp_path: Path):
    exams = tmp_path / "exams"
    folder = exams / "3"
    folder.mkdir(parents=True)
    (folder / "3.mp4").write_bytes(b"x")
    (folder / "source.json").write_text('{"title": "Tên gốc"}', "utf-8")
    data = standard_timing("3.mp4")
    data.pop("title")
    (folder / "3.timing.json").write_text(json.dumps(data), "utf-8")
    assert registry.discover(exams)[0].title == "Tên gốc"
    data["title"] = "Tên đã đổi"
    (folder / "3.timing.json").write_text(json.dumps(data), "utf-8")
    assert registry.discover(exams)[0].title == "Tên đã đổi"


# --- countdown top-up for truncated sample videos ------------------------------------------


def test_countdown_plan_topup_exact_cut_none():
    from toeic_grader.exams.timing import countdown_plan

    play = [[10.0, 20.0], [30.0, 50.0]]
    short = countdown_plan(play, 30.0, 45)  # video shows 20 s of a 45 s countdown
    assert (short.segment, short.shown_s, short.topup_s, short.cut_at) == (1, 20.0, 25.0, None)
    exact = countdown_plan(play, 5.0 + 0, 45)
    assert exact is None  # not inside any prompt segment
    full = countdown_plan([[0.0, 45.0]], 0.0, 45)
    assert (full.topup_s, full.cut_at) == (0.0, None)
    long = countdown_plan([[0.0, 60.0]], 5.0, 45)
    assert (long.shown_s, long.topup_s, long.cut_at) == (45, 0.0, 50.0)


def test_prep_video_start_validation(video_dir: Path):
    data = standard_timing("de.mp4")
    item = data["items"][2]  # q3, play [[x, x+SEG]]
    start, end = item["play"][0]
    item["prep_s"] = 45
    item["prep_video_start"] = (start + end) / 2
    assert _timing_report(video_dir, data).ok
    item["prep_video_start"] = end + 0.5
    assert any("prep_video_start" in e for e in _timing_report(video_dir, data).errors)
    item["prep_video_start"] = start
    item["prep_s"] = 0
    assert any("prep_s" in e for e in _timing_report(video_dir, data).errors)


def test_reading_video_start_only_for_q8(video_dir: Path):
    data = standard_timing("de.mp4")
    q8 = data["items"][7]
    s8, e8 = q8["play"][0]
    q8["play"] = [[s8, s8 + 0.5], [s8 + 0.6, e8]]
    q8["reading_video_start"] = s8 + 0.1
    assert _timing_report(video_dir, data).ok
    q5 = data["items"][4]
    q5["reading_video_start"] = q5["play"][0][0]
    assert any("câu 8" in e for e in _timing_report(video_dir, data).errors)


def test_timer_mask_schema(video_dir: Path):
    data = standard_timing("de.mp4")
    data["timer_mask"] = {"x": 0.8, "y": 0.02, "w": 0.15, "h": 0.08}
    assert _timing_report(video_dir, data).ok
    data["timer_mask"]["w"] = 1.5
    assert not _timing_report(video_dir, data).ok


def test_kept_title_is_cleaned_like_a_typed_title(tmp_path: Path):
    folder = tmp_path / "exams" / "long"
    folder.mkdir(parents=True)
    (folder / "long.mp4").write_bytes(b"x")
    source = folder / "source.json"
    for raw, expected in [
        ("A" * 5000, "A" * 120),
        ("line1\nline2", "line1 line2"),
        ("Test \u202e evil", "Test evil"),
        ("  한국어   시험 3 ", "한국어 시험 3"),
        ("\u202e\x00", "long"),  # nothing left: fall back to the file name
    ]:
        source.write_text(json.dumps({"title": raw}), "utf-8")
        assert registry.discover(tmp_path / "exams")[0].title == expected
