"""FastAPI application factory and server runner."""

from __future__ import annotations

import json
import logging
import os
import socket
import sys
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from toeic_grader import __version__
from toeic_grader.config import AppConfig
from toeic_grader.exams.auto_split import AutoSplitter
from toeic_grader.exams.importer import ImportJobs, YdlFactory, clean_incoming
from toeic_grader.exams.manage import purge_trash
from toeic_grader.exams.split_exam import SplitJobs
from toeic_grader.grading.api_grader import ApiGrader
from toeic_grader.grading.claude_code import ClaudeCodeGrader
from toeic_grader.pipeline.evidence import Transcriber
from toeic_grader.pipeline.runner import AnalysisQueue, Analyzer
from toeic_grader.sessions import SessionStore
from toeic_grader.tts.kokoro import TtsEngine
from toeic_grader.web.api import router
from toeic_grader.web.security import EngineOnlyMiddleware, LocalOnlyMiddleware
from toeic_grader.writing_sessions import WritingStore

log = logging.getLogger(__name__)


def _resume_analysis(app: FastAPI) -> None:
    """Answers recorded before the last stop and never analyzed go back into the queue."""
    try:
        count = app.state.analysis.resume_stranded()
        if count:
            log.info("analysis resumed for %d recorded answers", count)
    except Exception as exc:  # never stops the engine: the learner can still press "Phân tích lại"
        log.warning("could not resume the analysis: %s", type(exc).__name__)


@asynccontextmanager
async def _lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Load Kokoro in the background so the learner's first "listen" does not pay the cold start.
    # No-op when the model is not downloaded or TTS is off.
    app.state.tts.warmup_in_background()
    threading.Thread(
        target=_resume_analysis, args=(app,), name="resume-analysis", daemon=True
    ).start()
    try:
        yield
    finally:
        app.state.claude_code.stop_all()
        app.state.tts.unload()


def create_app(
    config: AppConfig,
    transcriber: Transcriber | None = None,
    *,
    ydl_factory: YdlFactory | None = None,
    config_file: Path | None = None,
    engine_key: str | None = None,
    tts_engine: TtsEngine | None = None,
) -> FastAPI:
    """`ydl_factory` replaces yt-dlp in tests so that no test touches the network.

    `config_file` is the --config the app was started with; the "connect Claude Desktop" button
    passes it on to the MCP server.

    `engine_key` turns on engine mode (ADR-006): JSON API only, no pages, every request must
    carry the key (Nhịp's server calls it server to server).
    """
    app = FastAPI(
        title="TOEIC Speaking Grader",
        version=__version__,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=_lifespan,
    )
    app.state.config = config
    app.state.config_file = config_file
    app.state.store = SessionStore(config)
    app.state.writing = WritingStore(config)
    # The ASR model is only loaded when the first answer is analysed.
    app.state.analysis = AnalysisQueue(
        Analyzer(config, transcriber), low_priority=config.pipeline.low_priority
    )
    exams_dir = config.paths.resolved_exams_dir
    clean_incoming(exams_dir)  # leftovers of an interrupted upload or download
    try:
        purge_trash(exams_dir)  # exams deleted more than TRASH_DAYS ago
    except OSError as exc:
        log.warning("could not empty the exam trash: %s", type(exc).__name__)
    app.state.splits = SplitJobs()
    app.state.api_grader = ApiGrader(config)
    app.state.claude_code = ClaudeCodeGrader(config, config_file)
    app.state.tts = tts_engine or TtsEngine(config)
    # Whisper comes from the analysis worker's engine, loaded on first use.
    app.state.auto_split = AutoSplitter(
        app.state.splits,
        lambda audio: app.state.analysis.analyzer.transcribe(audio).text,
        enabled=config.import_.auto_split,
        low_priority=config.pipeline.low_priority,
    )
    app.state.imports = ImportJobs(
        exams_dir,
        max_minutes=config.import_.max_minutes,
        enabled=config.import_.youtube_enabled,
        auto_marks=config.import_.auto_marks,
        ydl_factory=ydl_factory,
        on_marked=app.state.auto_split.start,
        listen=lambda audio, stop: app.state.analysis.analyzer.narration(audio, stop),
    )
    app.include_router(router)
    if engine_key is None:
        app.add_middleware(LocalOnlyMiddleware, port=config.server.port)
    else:
        app.add_middleware(EngineOnlyMiddleware, port=config.server.port, key=engine_key)
    return app


ENGINE_KEY_ENV = "TOEIC_ENGINE_KEY"
MIN_KEY_CHARS = 32
GRACEFUL_SHUTDOWN_S = 5


def _stop_at_end_of_stdin(server: uvicorn.Server) -> None:
    try:
        while sys.stdin.buffer.read(4096):
            pass  # the parent never writes; anything it does send is ignored
    except (OSError, ValueError):
        pass  # stdin already closed or broken: the parent is gone either way
    server.should_exit = True  # uvicorn checks this every 0.1 s


def run_engine(
    config: AppConfig, config_file: Path | None = None, *, exit_on_stdin_close: bool = False
) -> None:
    """Engine mode: serve the JSON API on a free loopback port and print one JSON ready line
    with that port. The key comes from the environment, never the command line.
    exit_on_stdin_close: Nhịp's server holds the other end of stdin, so end of input means it
    exited or died; the engine then shuts down instead of living on as an orphan."""
    key = os.environ.pop(ENGINE_KEY_ENV, "")
    if len(key) < MIN_KEY_CHARS:
        raise ValueError(f"{ENGINE_KEY_ENV} must hold a key of at least {MIN_KEY_CHARS} characters")
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind((config.server.host, 0))  # host is validated config: always 127.0.0.1
    sock.listen(128)  # connections wait in the backlog until uvicorn accepts them
    port = sock.getsockname()[1]
    cfg = config.model_copy(update={"server": config.server.model_copy(update={"port": port})})
    app = create_app(cfg, config_file=config_file, engine_key=key)
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            log_level="warning",
            access_log=False,
            proxy_headers=False,
            timeout_graceful_shutdown=GRACEFUL_SHUTDOWN_S,
        )
    )
    if exit_on_stdin_close:
        threading.Thread(target=_stop_at_end_of_stdin, args=(server,), daemon=True).start()
    print(json.dumps({"engine": "ready", "port": port, "version": __version__}), flush=True)
    try:
        server.run(sockets=[sock])
    finally:
        app.state.claude_code.stop_all()


def run(config: AppConfig, config_file: Path | None = None) -> None:
    # host comes from validated config and can only be 127.0.0.1.
    uvicorn.run(
        create_app(config, config_file=config_file),
        host=config.server.host,
        port=config.server.port,
        log_level="warning",
        access_log=False,
        proxy_headers=False,
    )
