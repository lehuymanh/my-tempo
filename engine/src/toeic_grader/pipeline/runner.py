"""Background analysis queue: one worker thread, one shared ASR model (PLAN_PHASE_2 §1)."""

from __future__ import annotations

import json
import logging
import os
import queue
import sqlite3
import sys
import threading
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from toeic_grader.config import AppConfig
from toeic_grader.db import connect, migrate
from toeic_grader.paths import bundle_root, db_path, sessions_dir
from toeic_grader.pipeline import PIPELINE_VERSION
from toeic_grader.pipeline.asr import MODEL_REPOS, AsrEngine
from toeic_grader.pipeline.evidence import (
    StageTimer,
    Transcriber,
    analyze_answer,
    validate_evidence,
)

log = logging.getLogger(__name__)

# Upload-time flags that the pipeline does not recompute.
KEEP_UPLOAD_FLAGS = frozenset({"duration_mismatch", "timer_lag", "tab_hidden"})


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def user_models_dir(cfg: AppConfig) -> Path:
    """Where models are downloaded: [asr] models_dir, default <data_dir>/models."""
    return cfg.asr.models_dir or cfg.paths.data_dir / "models"


def models_dir(cfg: AppConfig) -> Path:
    """Model folder to load from.

    The installer ships the default model in <install>/models. It is used unless the user set
    [asr] models_dir or already has the configured model in the data folder.
    """
    user_dir = user_models_dir(cfg)
    root = bundle_root()
    if cfg.asr.models_dir is not None or root is None:
        return user_dir
    cache_name = "models--" + MODEL_REPOS[cfg.asr.model].replace("/", "--")
    bundled = root / "models"
    if not (user_dir / cache_name).is_dir() and (bundled / cache_name).is_dir():
        return bundled
    return user_dir


def lower_process_priority() -> None:
    """Leave CPU to the browser that may be recording the next answer (PLAN_PHASE_2 §13.3)."""
    try:
        if sys.platform == "win32":
            import ctypes

            below_normal = 0x00004000
            kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
            kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), below_normal)
        else:
            os.nice(5)
    except OSError:  # pragma: no cover - best effort
        log.warning("could not lower process priority")


class AnalysisError(Exception):
    pass


class Analyzer:
    """Synchronous analysis of stored answers. Used by the worker and by the CLI."""

    def __init__(
        self, cfg: AppConfig, transcriber: Transcriber | None = None, phones: Any = "auto"
    ) -> None:
        """`phones`: a PhoneEngine, None for no phone-level evidence, "auto" to use the
        configured model folder."""
        self.cfg = cfg
        if phones == "auto":
            from toeic_grader.pronunciation.engine import PhoneEngine, model_dir

            phones = (
                PhoneEngine(model_dir(cfg), cfg.pipeline.unload_after_idle_s)
                if cfg.pronunciation.enabled
                else None
            )
        self.phones = phones
        self.root = sessions_dir(cfg.paths.data_dir)
        self.engine: AsrEngine | None = None
        if transcriber is None:
            self.engine = AsrEngine(cfg.asr, models_dir(cfg), cfg.pipeline.unload_after_idle_s)
            transcriber = self.engine.transcribe
        self.transcribe = transcriber
        conn = self._connect()
        try:
            migrate(conn)
        finally:
            conn.close()

    def _connect(self) -> sqlite3.Connection:
        return connect(db_path(self.cfg.paths.data_dir))

    def analyze(self, session_id: str, q: int, timer: StageTimer | None = None) -> dict[str, Any]:
        folder = self.root / session_id
        if not session_id or any(c in session_id for c in "/\\.") or not folder.is_dir():
            raise AnalysisError(f"không tìm thấy session {session_id}")
        snapshot = json.loads((folder / "exam.json").read_text("utf-8"))
        item = next((i for i in snapshot["data"]["items"] if int(i["q"]) == q), None)
        if item is None:
            raise AnalysisError(f"câu {q} không có trong đề")
        wav = folder / "audio" / f"q{q}.wav"
        if not wav.is_file():
            raise AnalysisError(f"câu {q} chưa có bản ghi")
        tail = folder / "audio" / f"q{q}_tail.wav"
        timer = timer or StageTimer()
        t0 = time.perf_counter()
        try:
            ev = analyze_answer(
                upload_flags=self._upload_flags(session_id, q),
                session_id=session_id,
                item=item,
                mode=snapshot.get("kind", "pack"),
                wav_path=wav,
                tail_path=tail if tail.is_file() else None,
                cfg=self.cfg,
                transcribe=self.transcribe,
                timer=timer,
                phones=self.phones,
            )
            errors = validate_evidence(ev)
            if errors:
                raise AnalysisError("evidence không qua schema: " + "; ".join(errors[:5]))
        except Exception as exc:
            self._mark_failed(session_id, q, f"{type(exc).__name__}: {exc}")
            raise
        rel = f"evidence/q{q}.json"
        out = folder / rel
        out.parent.mkdir(exist_ok=True)
        tmp = out.with_suffix(".json.tmp")
        tmp.write_text(json.dumps(ev, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(out)
        self._mark_done(session_id, q, rel, ev, time.perf_counter() - t0)
        return ev

    def _upload_flags(self, session_id: str, q: int) -> list[str]:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT quality_flags_json FROM items WHERE session_id = ? AND q = ?",
                (session_id, q),
            ).fetchone()
        finally:
            conn.close()
        return (
            [f for f in json.loads(row["quality_flags_json"]) if f in KEEP_UPLOAD_FLAGS]
            if row
            else []
        )

    def _mark_failed(self, session_id: str, q: int, message: str) -> None:
        conn = self._connect()
        try:
            with conn:
                conn.execute(
                    "UPDATE items SET status = 'failed', analysis_error = ? "
                    "WHERE session_id = ? AND q = ?",
                    (message[:500], session_id, q),
                )
        finally:
            conn.close()

    def _mark_done(
        self, session_id: str, q: int, rel: str, ev: dict[str, Any], seconds: float
    ) -> None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT quality_flags_json FROM items WHERE session_id = ? AND q = ?",
                (session_id, q),
            ).fetchone()
            upload_flags = json.loads(row["quality_flags_json"]) if row else []
            keep = [f for f in upload_flags if f in KEEP_UPLOAD_FLAGS]
            flags = keep + [f for f in ev["flags"] if f not in keep]
            with conn:
                conn.execute(
                    "UPDATE items SET status = 'analyzed', evidence_path = ?, analyzed_at = ?, "
                    "analysis_error = NULL, pipeline_version = ?, analysis_seconds = ?, "
                    "quality_flags_json = ?, overrun_s = ? WHERE session_id = ? AND q = ?",
                    (
                        rel,
                        _now(),
                        PIPELINE_VERSION,
                        round(seconds, 3),
                        json.dumps(flags),
                        ev["timing"]["overrun_s"],
                        session_id,
                        q,
                    ),
                )
                left = conn.execute(
                    "SELECT COUNT(*) FROM items WHERE session_id = ? AND status != 'analyzed'",
                    (session_id,),
                ).fetchone()[0]
                if left == 0:
                    conn.execute(
                        "UPDATE sessions SET status = 'analyzed', analyzed_at = ?, updated_at = ? "
                        "WHERE id = ? AND status = 'recorded'",
                        (_now(), _now(), session_id),
                    )
        finally:
            conn.close()

    def recorded_questions(self, session_id: str) -> list[int]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT q FROM items WHERE session_id = ? AND audio_path IS NOT NULL ORDER BY q",
                (session_id,),
            ).fetchall()
        finally:
            conn.close()
        return [int(r["q"]) for r in rows]


class AnalysisQueue:
    """One daemon worker; jobs are (session_id, q); duplicates are skipped."""

    def __init__(self, analyzer: Analyzer, low_priority: bool = True) -> None:
        self.analyzer = analyzer
        self.low_priority = low_priority
        self._q: queue.Queue[tuple[str, int]] = queue.Queue()
        self._pending: set[tuple[str, int]] = set()
        self._cancelled: set[str] = set()
        self._current: tuple[str, int] | None = None
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def enqueue(self, session_id: str, q: int) -> None:
        job = (session_id, q)
        with self._lock:
            self._cancelled.discard(session_id)
            if job in self._pending:
                return
            self._pending.add(job)
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._work, name="analysis", daemon=True)
                self._thread.start()
        self._q.put(job)

    def enqueue_session(self, session_id: str) -> list[int]:
        qs = self.analyzer.recorded_questions(session_id)
        for q in qs:
            self.enqueue(session_id, q)
        return qs

    def state(self, session_id: str) -> dict[str, Any]:
        with self._lock:
            return {
                "queued": sorted(q for s, q in self._pending if s == session_id),
                "running": self._current[1]
                if self._current and self._current[0] == session_id
                else None,
            }

    def forget(self, session_id: str, timeout: float = 120.0) -> bool:
        """Drop queued jobs of a session and wait for its running job (before deleting it).

        On Windows a file that the worker has open cannot be deleted.
        """
        with self._lock:
            self._cancelled.add(session_id)
            self._pending = {
                job for job in self._pending if job[0] != session_id or job == self._current
            }
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self._lock:
                if not self._current or self._current[0] != session_id:
                    return True
            time.sleep(0.05)
        return False

    def busy(self) -> bool:
        """A job is queued or running (Nhịp keeps its server up until the queue is empty)."""
        with self._lock:
            return bool(self._pending) or self._current is not None

    def wait_idle(self, timeout: float = 60.0) -> bool:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self._lock:
                if not self._pending:
                    return True
            time.sleep(0.05)
        return False

    def _work(self) -> None:
        if self.low_priority:
            lower_process_priority()
        while True:
            job = self._q.get()
            with self._lock:
                skip = job[0] in self._cancelled or job not in self._pending
                self._current = None if skip else job
            if skip:
                self._q.task_done()
                continue
            try:
                self.analyzer.analyze(*job)
            except Exception:
                log.exception("analysis failed for %s q%s", *job)
            finally:
                with self._lock:
                    self._pending.discard(job)
                    self._current = None
                self._q.task_done()
