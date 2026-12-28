"""POST /api/exam/transcribe-clip: draft transcript of one listening clip."""

from __future__ import annotations

import threading
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from audio_synth import silence, voice_like, write_wav
from helpers import fake_transcriber
from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.exams import clip_transcribe as ct
from toeic_grader.web.server import create_app

av = pytest.importorskip("av")

ORIGIN = "http://127.0.0.1:8765"


@pytest.fixture
def media(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "tai-lieu"
    (root / "buoi").mkdir(parents=True)
    monkeypatch.setenv(ct.MEDIA_ROOT_ENV, str(root))
    return root


def _client(tmp_path: Path, transcriber: object | None) -> TestClient:
    cfg = AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))
    return TestClient(
        create_app(cfg, transcriber),  # type: ignore[arg-type]
        base_url=ORIGIN,
        headers={"Origin": ORIGIN},
    )


def _speech(path: Path, seconds: float = 3.0) -> Path:
    write_wav(path, voice_like(seconds))
    return path


def test_transcribes_a_window_of_a_file_inside_the_media_folder(
    tmp_path: Path, media: Path
) -> None:
    wav = _speech(media / "buoi" / "part3.wav", 6.0)
    client = _client(tmp_path, fake_transcriber("Where is the meeting? In the lobby."))
    res = client.post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 1.0, "end": 5.0}
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["text"] == "Where is the meeting?\nIn the lobby."
    assert 3.5 < body["seconds"] < 4.5


def test_end_may_be_missing_and_means_until_the_file_ends(tmp_path: Path, media: Path) -> None:
    wav = _speech(media / "q7.wav", 2.0)
    res = _client(tmp_path, fake_transcriber("Yes, I did.")).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0}
    )
    assert res.status_code == 200, res.text
    assert 1.5 < res.json()["seconds"] < 2.5


def test_refuses_files_outside_the_media_folder(tmp_path: Path, media: Path) -> None:
    outside = _speech(tmp_path / "ngoai.wav")
    client = _client(tmp_path, fake_transcriber("x"))
    for bad in (outside, media / "buoi" / ".." / ".." / "ngoai.wav"):
        res = client.post(
            "/api/exam/transcribe-clip", json={"path": str(bad), "start": 0, "end": 2}
        )
        assert res.status_code == 400, (bad, res.text)
        assert res.json()["detail"]["code"] == "path"
    rel = client.post(
        "/api/exam/transcribe-clip", json={"path": "buoi/q7.wav", "start": 0, "end": 2}
    )
    assert rel.status_code == 400


def test_refuses_symlink_outside_the_media_folder(tmp_path: Path, media: Path) -> None:
    outside = _speech(tmp_path / "ngoai.wav")
    link = media / "buoi" / "link.wav"
    try:
        link.symlink_to(outside)
    except OSError as exc:
        pytest.skip(f"symlink not permitted on this system: {exc}")
    client = _client(tmp_path, fake_transcriber("x"))
    res = client.post("/api/exam/transcribe-clip", json={"path": str(link), "start": 0, "end": 2})
    assert res.status_code == 400, res.text
    assert res.json()["detail"]["code"] == "path"


def test_refuses_when_the_media_folder_is_not_configured(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(ct.MEDIA_ROOT_ENV, raising=False)
    wav = _speech(tmp_path / "a.wav")
    res = _client(tmp_path, fake_transcriber("x")).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0, "end": 2}
    )
    assert res.status_code == 503


def test_missing_file_wrong_kind_and_bad_window(tmp_path: Path, media: Path) -> None:
    client = _client(tmp_path, fake_transcriber("x"))
    wav = _speech(media / "a.wav")
    txt = media / "a.txt"
    txt.write_text("hi")

    def post(path: Path, start: float, end: float | None):
        return client.post(
            "/api/exam/transcribe-clip", json={"path": str(path), "start": start, "end": end}
        )

    assert post(media / "khong-co.wav", 0, 2).status_code == 404
    assert post(txt, 0, 2).status_code == 400
    assert post(wav, 3, 3).status_code == 400
    assert post(wav, -1, 3).status_code == 422  # pydantic: ge=0
    assert post(wav, 2, 1).status_code == 400
    too_long = post(wav, 0, ct.MAX_CLIP_S + 1)
    assert too_long.status_code == 413
    assert too_long.json()["detail"]["code"] == "too_long"


def test_a_clip_longer_than_the_limit_is_refused_when_end_is_missing(
    tmp_path: Path, media: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ct, "MAX_CLIP_S", 2.0)
    wav = _speech(media / "dai.wav", 5.0)
    res = _client(tmp_path, fake_transcriber("x")).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0}
    )
    assert res.status_code == 413
    assert res.json()["detail"]["code"] == "too_long"


def test_silence_says_there_is_no_speech(tmp_path: Path, media: Path) -> None:
    wav = media / "lang.wav"
    write_wav(wav, silence(3.0))
    res = _client(tmp_path, fake_transcriber("x")).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0, "end": 3}
    )
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "no_speech"


def test_model_missing_answers_409_and_never_loads_or_downloads(
    tmp_path: Path, media: Path
) -> None:
    # transcriber=None: bộ máy thật; conftest làm AsrEngine._load nổ nếu có ai gọi
    wav = _speech(media / "a.wav")
    res = _client(tmp_path, None).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0, "end": 2}
    )
    assert res.status_code == 409, res.text
    detail = res.json()["detail"]
    assert detail["code"] == "model_missing"
    assert "MB" in detail["message"]


def test_extra_fields_are_refused(tmp_path: Path, media: Path) -> None:
    wav = _speech(media / "a.wav")
    res = _client(tmp_path, fake_transcriber("x")).post(
        "/api/exam/transcribe-clip", json={"path": str(wav), "start": 0, "end": 2, "model": "big"}
    )
    assert res.status_code == 422


def test_sentence_lines_keep_abbreviations_together() -> None:
    assert ct.sentence_lines("Mr. Kim called. Did you see it? Yes! OK") == (
        "Mr. Kim called.\nDid you see it?\nYes!\nOK"
    )
    assert ct.sentence_lines("  The  total is $4.50 today.  ") == "The total is $4.50 today."
    assert ct.sentence_lines("") == ""


def test_cancel_event_stops_the_run(tmp_path: Path, media: Path) -> None:
    wav = _speech(media / "a.wav")
    cancel = threading.Event()
    cancel.set()
    with pytest.raises(ct.ClipError) as err:
        ct.transcribe_clip(_Analyzer(), wav, 0.0, 2.0, media_root=media, cancel=cancel)
    assert err.value.code == "cancelled"
    assert isinstance(np.zeros(1), np.ndarray)


class _Analyzer:
    engine = None

    @staticmethod
    def transcribe(audio: object) -> object:  # pragma: no cover - never reached when cancelled
        raise AssertionError("cancelled before decoding")
