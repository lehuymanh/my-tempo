"""Background analysis queue: one worker thread, one shared ASR model."""

from __future__ import annotations

import json
import logging
import os
import queue
import sqlite3
import sys
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from toeic_grader.config import AppConfig
from toeic_grader.db import connect, migrate
from toeic_grader.exams.common import write_json_atomic
from toeic_grader.paths import bundle_root, db_path, sessions_dir
from toeic_grader.pipeline import PIPELINE_VERSION
from toeic_grader.pipeline.asr import MODEL_REPOS, AsrEngine
from toeic_grader.pipeline.evidence import (
    StageTimer,
    Transcriber,
    analyze_answer,
    validate_evidence,
)
from toeic_grader.sessions import SessionNotFound, session_dir

log = logging.getLogger(__name__)

# Upload-time flags that the pipeline does not recompute.
KEEP_UPLOAD_FLAGS = frozenset({"duration_mismatch", "timer_lag", "tab_hidden"})
INTERRUPTED_MESSAGE = "Phân tích bị gián đoạn. Bấm Phân tích lại."
# A session not submitted yet that nothing has touched for this long is not open in a room.
OPEN_SESSION_IDLE_S = 600.0


def _now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ")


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
    repo = MODEL_REPOS.get(cfg.asr.model, cfg.asr.model)
    cache_name = "models--" + repo.replace("/", "--")
    bundled = root / "models"
    if not (user_dir / cache_name).is_dir() and (bundled / cache_name).is_dir():
        return bundled
    return user_dir


def lower_process_priority() -> None:
    """Leave CPU to the browser that may be recording the next answer."""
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


class StaleRecording(AnalysisError):
    """The answer was recorded again while it was analyzed; the result was not stored."""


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
        self._heard: tuple[tuple[int, float], list[dict[str, Any]]] | None = None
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

    def narration(
        self, audio: Any, stop: Callable[[], bool] = lambda: False
    ) -> list[dict[str, Any]]:
        """Words of a whole video; [] when the speech model is not on this computer.

        The last video is remembered: the marking page asks again after an import.
        """
        from toeic_grader.exams.spoken_cues import listen_in_parts

        if self.engine is None or not self.engine.model_ready():
            return []
        key = (len(audio), float(audio[::997].sum()))
        if self._heard is None or self._heard[0] != key:
            words = listen_in_parts(audio, self.engine.quick_words, stop)
            if stop():
                return words
            self._heard = (key, words)
        return self._heard[1]

    def analyze(self, session_id: str, q: int, timer: StageTimer | None = None) -> dict[str, Any]:
        try:
            folder = session_dir(self.root, session_id)
        except SessionNotFound as exc:
            raise AnalysisError(f"không tìm thấy session {session_id}") from exc
        if not folder.is_dir():
            raise AnalysisError(f"không tìm thấy session {session_id}")
        snapshot = json.loads((folder / "exam.json").read_text("utf-8"))
        item = next((i for i in snapshot["data"]["items"] if int(i["q"]) == q), None)
        if item is None:
            raise AnalysisError(f"câu {q} không có trong đề")
        wav = folder / "audio" / f"q{q}.wav"
        if not wav.is_file():
            raise AnalysisError(f"câu {q} chưa có bản ghi")
        tail = folder / "audio" / f"q{q}_tail.wav"
        take = self._take(session_id, q, wav)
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
            if self._take(session_id, q, wav) != take:
                # Re-recorded while this ran: the queue analyzes the new take.
                raise StaleRecording(f"{session_id} q{q} được ghi lại trong lúc phân tích")
            rel = f"evidence/q{q}.json"
            out = folder / rel
            out.parent.mkdir(exist_ok=True)
            write_json_atomic(out, ev, indent=1)  # retries a briefly locked file, no tmp left
            if not self._mark_done(session_id, q, rel, ev, time.perf_counter() - t0, take):
                out.unlink(missing_ok=True)
                raise StaleRecording(f"{session_id} q{q} được ghi lại trong lúc phân tích")
        except StaleRecording:
            raise
        except Exception as exc:  # storing the result fails the answer too, never leaves it hanging
            if self._take(session_id, q, wav) == take:
                self._mark_failed(session_id, q, f"{type(exc).__name__}: {exc}")
            raise
        return ev

    def _take(self, session_id: str, q: int, wav: Path) -> tuple[Any, ...]:
        """Identifies one recording: its upload time and the answer file's size and mtime."""
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT recorded_at FROM items WHERE session_id = ? AND q = ?", (session_id, q)
            ).fetchone()
        finally:
            conn.close()
        try:
            st = wav.stat()
            stamp: tuple[int, int] | None = (st.st_size, st.st_mtime_ns)
        except OSError:
            stamp = None
        return (row["recorded_at"] if row else None, stamp)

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

    def mark_interrupted(self, session_id: str, q: int) -> None:
        """End a recorded answer that was never analyzed as failed, with a plain reason."""
        self._mark_failed(session_id, q, INTERRUPTED_MESSAGE)

    def _mark_done(
        self,
        session_id: str,
        q: int,
        rel: str,
        ev: dict[str, Any],
        seconds: float,
        take: tuple[Any, ...] | None = None,
    ) -> bool:
        """Store the result; False (nothing stored) if the answer was re-recorded meanwhile."""
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT quality_flags_json, recorded_at FROM items WHERE session_id = ? AND q = ?",
                (session_id, q),
            ).fetchone()
            if row is None:
                return False
            if take is not None and row["recorded_at"] != take[0]:
                return False
            upload_flags = json.loads(row["quality_flags_json"])
            keep = [f for f in upload_flags if f in KEEP_UPLOAD_FLAGS]
            flags = keep + [f for f in ev["flags"] if f not in keep]
            expected_rec = take[0] if take is not None else row["recorded_at"]
            with conn:
                if expected_rec is not None:
                    cur = conn.execute(
                        "UPDATE items SET status = 'analyzed', evidence_path = ?, analyzed_at = ?, "
                        "analysis_error = NULL, pipeline_version = ?, analysis_seconds = ?, "
                        "quality_flags_json = ?, overrun_s = ? "
                        "WHERE session_id = ? AND q = ? AND recorded_at = ?",
                        (
                            rel,
                            _now(),
                            PIPELINE_VERSION,
                            round(seconds, 3),
                            json.dumps(flags),
                            ev["timing"]["overrun_s"],
                            session_id,
                            q,
                            expected_rec,
                        ),
                    )
                else:
                    cur = conn.execute(
                        "UPDATE items SET status = 'analyzed', evidence_path = ?, analyzed_at = ?, "
                        "analysis_error = NULL, pipeline_version = ?, analysis_seconds = ?, "
                        "quality_flags_json = ?, overrun_s = ? "
                        "WHERE session_id = ? AND q = ? AND recorded_at IS NULL",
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
                if cur.rowcount != 1:
                    return False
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
        return True

    def stranded_jobs(self, open_idle_s: float = OPEN_SESSION_IDLE_S) -> list[tuple[str, int]]:
        """Answers that were recorded but never analyzed (the engine or the computer stopped
        first) and whose audio file is still there, oldest first.

        A submitted attempt is always included. One not submitted yet may be open in a practice
        room right now, so it is left alone, unless analysis starts at upload time and it has
        been quiet for `open_idle_s` (then nobody is recording into it)."""
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT i.session_id, i.q, s.completed_at, s.updated_at FROM items i "
                "JOIN sessions s ON s.id = i.session_id "
                "WHERE i.status = 'recorded' AND i.audio_path IS NOT NULL "
                "ORDER BY s.created_at, s.id, i.q"
            ).fetchall()
        finally:
            conn.close()
        quiet_before = (datetime.now(UTC) - timedelta(seconds=open_idle_s)).strftime(
            "%Y-%m-%dT%H:%M:%S"
        )
        immediate = self.cfg.pipeline.run == "immediate"
        jobs: list[tuple[str, int]] = []
        for r in rows:
            if r["completed_at"] is None and not (
                immediate and str(r["updated_at"] or "")[:19] < quiet_before
            ):
                continue
            try:
                wav = session_dir(self.root, r["session_id"]) / "audio" / f"q{r['q']}.wav"
            except SessionNotFound:
                continue
            if wav.is_file():
                jobs.append((r["session_id"], int(r["q"])))
        return jobs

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
        # Jobs enqueued again while running (a new take arrived): run once more after.
        self._rerun: set[tuple[str, int]] = set()
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None

    def enqueue(self, session_id: str, q: int) -> None:
        job = (session_id, q)
        with self._lock:
            self._cancelled.discard(session_id)
            if job == self._current:
                self._rerun.add(job)
                return
            if job in self._pending:
                return
            self._pending.add(job)
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._work, name="analysis", daemon=True)
                self._thread.start()
        self._q.put(job)

    def resume_stranded(self) -> int:
        """Queue the answers the last run left recorded but not analyzed; returns how many.

        Starting the engine never downloads the listening model by itself: when it is not on this
        computer, those answers end as "failed" (the learner presses "Phân tích lại" later, which
        may download it like any upload) and nothing is queued."""
        jobs = self.analyzer.stranded_jobs()
        engine = self.analyzer.engine
        if engine is not None and not engine.model_ready():
            for session_id, q in jobs:
                self.analyzer.mark_interrupted(session_id, q)
            return 0
        for session_id, q in jobs:
            self.enqueue(session_id, q)
        return len(jobs)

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
            self._rerun = {job for job in self._rerun if job[0] != session_id}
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
            except StaleRecording as exc:
                log.info("%s", exc)
            except Exception:
                log.exception("analysis failed for %s q%s", *job)
            finally:
                with self._lock:
                    self._current = None
                    again = job in self._rerun and job[0] not in self._cancelled
                    self._rerun.discard(job)
                    if not again:
                        self._pending.discard(job)
                if again:
                    self._q.put(job)
                self._q.task_done()
