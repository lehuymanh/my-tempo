"""FastAPI application factory and server runner."""

from __future__ import annotations

from importlib import resources
from pathlib import Path

import uvicorn
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from toeic_grader import __version__
from toeic_grader.config import AppConfig
from toeic_grader.exams.importer import ImportJobs, YdlFactory, clean_incoming
from toeic_grader.exams.split_exam import SplitJobs
from toeic_grader.pipeline.evidence import Transcriber
from toeic_grader.pipeline.runner import AnalysisQueue, Analyzer
from toeic_grader.sessions import SessionStore
from toeic_grader.web.api import router
from toeic_grader.web.security import LocalOnlyMiddleware


def static_dir() -> Path:
    return Path(str(resources.files("toeic_grader.web") / "static"))


def create_app(
    config: AppConfig,
    transcriber: Transcriber | None = None,
    *,
    ydl_factory: YdlFactory | None = None,
    config_file: Path | None = None,
) -> FastAPI:
    """`ydl_factory` replaces yt-dlp in tests so that no test touches the network.

    `config_file` is the --config the app was started with; the "connect Claude Desktop" button
    passes it on to the MCP server.
    """
    app = FastAPI(
        title="TOEIC Speaking Grader",
        version=__version__,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.config = config
    app.state.config_file = config_file
    app.state.store = SessionStore(config)
    # The ASR model is only loaded when the first answer is analysed.
    app.state.analysis = AnalysisQueue(
        Analyzer(config, transcriber), low_priority=config.pipeline.low_priority
    )
    exams_dir = config.paths.resolved_exams_dir
    clean_incoming(exams_dir)  # leftovers of an interrupted upload or download
    app.state.imports = ImportJobs(
        exams_dir,
        max_minutes=config.import_.max_minutes,
        enabled=config.import_.youtube_enabled,
        auto_marks=config.import_.auto_marks,
        ydl_factory=ydl_factory,
    )
    app.state.splits = SplitJobs()
    app.include_router(router)
    app.mount("/", StaticFiles(directory=static_dir(), html=True), name="static")
    app.add_middleware(LocalOnlyMiddleware, port=config.server.port)
    return app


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
