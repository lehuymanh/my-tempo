"""Round 4 fixes (label sua-tiep-3): implausible auto-marks must not be called ready."""

from __future__ import annotations

import numpy as np
import pytest

from audio_synth import SR, tone, voice_like
from test_may_cham import config  # noqa: F401  (fixture used below)
from toeic_grader.exams.auto_marks import suggest_marks

# (prep beep, answer beep, response seconds); like a Lien TOEIC video.
LIEN = {
    1: (17.7, 66.9, 45), 2: (119.2, 168.1, 45), 3: (234.2, 282.9, 30), 4: (319.3, 367.5, 30),
    5: (432.2, 438.1, 15), 6: (463.7, 469.7, 15), 7: (496.4, 502.5, 30), 8: (636.2, 643.1, 15),
    9: (673.1, 679.4, 15), 10: (708.2, 714.6, 30), 11: (774.2, 823.6, 60),
}  # fmt: skip
READ = (563.6, 608.6)


def _lien(gap11: float | None = None) -> np.ndarray:
    plan = dict(LIEN)
    if gap11 is not None:
        plan[11] = (774.2, 774.2 + gap11, 60)
    total = plan[11][1] + 60 + 3
    a = np.zeros(int(total * SR), np.float32)

    def put(t0: float, x: np.ndarray) -> None:
        i = int(t0 * SR)
        a[i : i + len(x)] += x[: len(a) - i]

    def talk(t0: float, t1: float, seed: int) -> None:
        if t1 - t0 > 0.2:
            put(t0, voice_like(t1 - t0, seed=seed))

    prev_end = 0.5
    for q, (pb, ab, resp) in plan.items():
        if q == 8:
            talk(prev_end + 1, READ[0] - 0.5, 80)
            put(READ[0], tone(1000.0, 0.4))
            prev_end = READ[1]
        talk(prev_end + 1, pb - 0.5, q)
        put(pb, tone(1000.0, 0.4))
        if 5 <= q <= 10:
            talk(pb + 3.3, ab - 0.3, 50 + q)  # "Begin speaking now"
        put(ab, tone(1000.0, 0.4))
        prev_end = ab + resp
    return a


def test_a_lien_like_video_is_still_accepted():
    s = suggest_marks(_lien())
    assert s.missing == [] and s.unsure == []


def test_a_long_last_preparation_does_not_slip_the_beep_pairs():
    s = suggest_marks(_lien(51.2))  # Q11's preparation is 51.2 s
    starts = {i["q"]: i["play"][-1][1] for i in s.items}
    for q, (prep, answer, _) in LIEN.items():
        want = 774.2 + 51.2 if q == 11 else prep if q in range(5, 11) else answer
        assert abs(starts[q] - want) < 0.2, (q, starts[q])


# --- finish_recorded writes exam.json before it commits ------------------------------------


def test_finish_recorded_can_be_repeated_when_exam_json_cannot_be_written(
    config,  # noqa: F811
    monkeypatch,
):
    import toeic_grader.sessions as sessions_mod
    from test_may_cham import _item_rows, _pack_session, _wav
    from toeic_grader.sessions import SessionStore

    sid = _pack_session(config)
    store = SessionStore(config)
    store.save_item(sid, 2, _wav(2), None, {})
    real = sessions_mod.write_json_atomic

    def broken(*args, **kwargs):
        raise OSError("held by another program")

    monkeypatch.setattr(sessions_mod, "write_json_atomic", broken)
    with pytest.raises(OSError):
        store.finish_recorded(sid)
    # nothing was committed: the attempt is still open and the dropped questions are still there
    assert len(_item_rows(config, sid)) == 11
    monkeypatch.setattr(sessions_mod, "write_json_atomic", real)
    out = store.finish_recorded(sid)  # a second press works
    assert out["questions"] == [2]
    assert store.exam_snapshot(sid)["questions"] == [2]


# --- restore_sample must not overwrite an edited sample when the backup copy fails -----------


def test_edited_sample_is_not_overwritten_when_its_copy_fails(tmp_path, monkeypatch):
    import json
    import shutil
    from importlib import resources
    from pathlib import Path

    from toeic_grader.exams import writing_import

    sample = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
    folder = tmp_path / "exams" / "writing-001"
    shutil.copytree(sample, folder)
    data = json.loads((folder / "writing.json").read_text("utf-8"))
    data["items"][5]["email"]["subject"] = "Chữ tôi đã sửa"
    (folder / "writing.json").write_text(json.dumps(data, ensure_ascii=False), "utf-8")
    edited = (folder / "writing.json").read_bytes()

    def no_space(*args, **kwargs):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(writing_import, "copy_pack", no_space)
    with pytest.raises(OSError):
        writing_import.restore_sample(folder)
    assert (folder / "writing.json").read_bytes() == edited, "đề đã sửa còn nguyên"


def test_copy_of_a_copy_does_not_stack_the_suffix(tmp_path):
    import json
    import shutil
    from importlib import resources
    from pathlib import Path

    from toeic_grader.exams import writing_import

    sample = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))
    exams = tmp_path / "exams"
    shutil.copytree(sample, exams / "writing-001")
    first = writing_import.copy_pack(exams, exams / "writing-001")
    second = writing_import.copy_pack(exams, exams / first)
    title = json.loads((exams / second / "writing.json").read_text("utf-8"))["title"]
    assert title.count("(bản sao)") == 1, title
