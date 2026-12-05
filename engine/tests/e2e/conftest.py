"""End-to-end fixtures: a live server on 127.0.0.1 and Chromium with a fake microphone."""

from __future__ import annotations

import os
import shutil
import socket
import sys
import threading
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from helpers import wav_bytes
from toeic_grader.config import AppConfig, PathsConfig, RecordingConfig, ServerConfig

CHROMIUM_CANDIDATES = [
    os.environ.get("TOEIC_E2E_CHROMIUM", ""),
    "/opt/pw-browsers/chromium",
]
GRACE_S = 0.5


def _chromium() -> str | None:
    for candidate in CHROMIUM_CANDIDATES:
        if candidate and Path(candidate).exists():
            return candidate
    return None


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class LiveServer:
    def __init__(self, config: AppConfig) -> None:
        import uvicorn

        from toeic_grader.web.server import create_app

        self.config = config
        self.url = f"http://127.0.0.1:{config.server.port}"
        self.app = create_app(config)
        uv_config = uvicorn.Config(
            self.app, host="127.0.0.1", port=config.server.port, log_level="warning"
        )
        self.server = uvicorn.Server(uv_config)
        self.thread = threading.Thread(target=self.server.run, daemon=True)

    def start(self) -> None:
        self.thread.start()
        deadline = time.time() + 15
        while not self.server.started:
            if time.time() > deadline:
                raise RuntimeError("server did not start")
            time.sleep(0.05)

    def stop(self) -> None:
        self.server.should_exit = True
        self.thread.join(timeout=10)


@pytest.fixture
def live_config(tmp_path: Path) -> AppConfig:
    return AppConfig(
        paths=PathsConfig(data_dir=tmp_path / "data", exams_dir=tmp_path / "exams"),
        server=ServerConfig(port=_free_port()),
        recording=RecordingConfig(grace_s=GRACE_S),
    )


@pytest.fixture
def live_server(live_config: AppConfig) -> Iterator[LiveServer]:
    live_config.paths.resolved_exams_dir.mkdir(parents=True, exist_ok=True)
    server = LiveServer(live_config)
    server.start()
    yield server
    server.stop()


@pytest.fixture(scope="session")
def fake_mic_wav(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Continuous 300 Hz tone at 48 kHz stereo: the browser must resample it to 16 kHz mono."""
    path = tmp_path_factory.mktemp("mic") / "mic.wav"
    path.write_bytes(wav_bytes(30, rate=48000, channels=2, freq=300, amplitude=0.25))
    return path


@pytest.fixture
def browser(fake_mic_wav: Path):
    playwright_sync = pytest.importorskip("playwright.sync_api")
    executable = _chromium()
    if executable is None:
        pytest.skip("Chromium not found (set TOEIC_E2E_CHROMIUM)")
    with playwright_sync.sync_playwright() as p:
        b = p.chromium.launch(
            executable_path=executable,
            args=[
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
                f"--use-file-for-fake-audio-capture={fake_mic_wav}",
                "--autoplay-policy=no-user-gesture-required",
            ],
        )
        yield b
        b.close()


@pytest.fixture
def page(browser):
    context = browser.new_context()
    context.add_init_script("try { sessionStorage.setItem('micChecked', '1'); } catch (e) {}")
    pg = context.new_page()
    errors: list[str] = []
    pg.on("pageerror", lambda exc: errors.append(str(exc)))
    pg.js_errors = errors  # type: ignore[attr-defined]
    yield pg
    context.close()


def ffmpeg_ok() -> bool:
    """The test video can be built with the ffmpeg command or with PyAV."""
    if shutil.which("ffmpeg") is not None:
        return True
    try:
        import av

        return "libvpx-vp9" in av.codecs_available
    except ImportError:
        return False
