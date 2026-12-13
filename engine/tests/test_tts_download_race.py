"""Kokoro downloader: cancel-then-restart and unexpected errors must not corrupt the state."""

from __future__ import annotations

import hashlib
import http.client
import io
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from toeic_grader.config import AppConfig, PathsConfig
from toeic_grader.tts.kokoro import VARIANTS, VOICES, TtsEngine


class _Resp(io.BytesIO):
    def __enter__(self) -> _Resp:
        return self

    def __exit__(self, *_a: Any) -> None:
        self.close()


class _StalledResp(_Resp):
    """First read blocks until `release` is set (a stalled network), then returns corrupt bytes."""

    def __init__(self, release: threading.Event, started: threading.Event) -> None:
        super().__init__(b"corrupt-after-stall")
        self._release = release
        self._started = started
        self._first = True

    def read(self, n: int = -1) -> bytes:  # type: ignore[override]
        if self._first:
            self._first = False
            self._started.set()
            self._release.wait(10.0)
        return super().read(n)


@pytest.fixture
def small_artifacts(monkeypatch: pytest.MonkeyPatch) -> dict[str, bytes]:
    payloads: dict[str, bytes] = {}
    model = b"fake-onnx-int8-payload" * 16
    orig = VARIANTS["int8"]
    monkeypatch.setitem(
        VARIANTS,
        "int8",
        type(orig)(
            variant="int8",
            label=orig.label,
            filename=orig.filename,
            repo_path=orig.repo_path,
            size=len(model),
            sha256=hashlib.sha256(model).hexdigest(),
        ),
    )
    payloads[orig.repo_path] = model
    for vid, v in list(VOICES.items()):
        vb = np.full((510, 256), 0.1, dtype=np.float32).tobytes()
        monkeypatch.setitem(
            VOICES,
            vid,
            type(v)(
                voice_id=v.voice_id,
                label=v.label,
                accent=v.accent,
                gender=v.gender,
                repo_path=v.repo_path,
                size=len(vb),
                sha256=hashlib.sha256(vb).hexdigest(),
            ),
        )
        payloads[v.repo_path] = vb
    return payloads


def _cfg(tmp_path: Path) -> AppConfig:
    return AppConfig(paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"))


def test_cancel_then_restart_old_worker_cannot_clobber_new_run(
    tmp_path: Path, small_artifacts: dict[str, bytes]
) -> None:
    release = threading.Event()
    started = threading.Event()
    stalled = {"on": True}

    def opener(url: str, timeout: float = 30.0) -> _Resp:
        if stalled["on"]:
            return _StalledResp(release, started)
        for repo_path, data in small_artifacts.items():
            if url.endswith(repo_path):
                return _Resp(data)
        raise AssertionError(url)

    eng = TtsEngine(_cfg(tmp_path), url_opener=opener)
    eng.start_download("int8")
    old = eng._dl_thread
    assert started.wait(5.0)
    eng.cancel_download()  # the old worker is still blocked in read()
    assert old is not None and old.is_alive()

    stalled["on"] = False
    eng.start_download("int8")
    new = eng._dl_thread
    assert new is not None and new is not old
    new.join(5.0)
    assert eng.status()["state"] == "ready"

    release.set()  # the stalled worker wakes up with corrupt bytes
    old.join(5.0)
    st = eng.status()
    assert st["state"] == "ready", st
    assert st["download"]["running"] is False
    assert st["download"]["error"] == ""


def test_unexpected_download_error_does_not_leave_running_true(
    tmp_path: Path, small_artifacts: dict[str, bytes]
) -> None:
    def opener(url: str, timeout: float = 30.0) -> _Resp:
        raise http.client.IncompleteRead(b"partial")

    eng = TtsEngine(_cfg(tmp_path), url_opener=opener)
    eng.start_download("int8")
    assert eng._dl_thread is not None
    eng._dl_thread.join(5.0)
    st = eng.status()
    assert st["download"]["running"] is False
    assert st["download"]["error"]
    # A new attempt is accepted (no permanent 409)
    eng.start_download("int8")
    assert eng._dl_thread is not None
    eng._dl_thread.join(5.0)
    deadline = time.time() + 2
    while eng.status()["download"]["running"] and time.time() < deadline:
        time.sleep(0.05)
    assert eng.status()["download"]["running"] is False
