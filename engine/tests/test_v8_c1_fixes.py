"""Nhịp 1 Chặng 1 v8 — Bộ test ĐỎ cho Python engine/:
- Lỗi 3: path traversal ổ đĩa Windows (D:evil) trong SessionStore/WritingStore/Analyzer
- Lỗi 4: MAX_JSON_BYTES (1 MB) bị bỏ qua trên các endpoint Pydantic (phải trả HTTP 413)
- Lỗi 10: concurrency races (migrate BEGIN IMMEDIATE, ClaudeCodeGrader.stop khi proc is None,
          health busy khi tts.busy(), khóa loại trừ ApiGrader/ClaudeCodeGrader/DELETE,
          KokoroTts .wav.part duy nhất & lock cho delete_model/_schedule_unload,
          runner.py subsecond recorded_at & kiểm DB trước khi ghi evidence,
          ImportJobs.cancel khi state == 'checking', ApiGrader failed khi tổng kết lỗi)
- Tinh gọn Engine: web/api.py < 200 dòng giữ tương thích import, 6 router, self_checks.py.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
from importlib import resources
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest
from fastapi.testclient import TestClient

from helpers import analyzed_session, copy_sample_pack, fake_transcriber, valid_grade, wav_bytes
from toeic_grader.config import AppConfig, PathsConfig, TtsConfig
from toeic_grader.db import connect, migrate
from toeic_grader.exams import importer, registry
from toeic_grader.exams.importer import ImportJobs
from toeic_grader.grading.api_grader import ApiGrader
from toeic_grader.grading.claude_code import ClaudeCodeGrader, CodeJob
from toeic_grader.grading.store import GradeStore
from toeic_grader.pipeline.runner import AnalysisError, Analyzer, StaleRecording
from toeic_grader.sessions import SessionNotFound, SessionStore
from toeic_grader.tts.kokoro import VARIANTS, VOICES, TtsEngine
from toeic_grader.web import api as web_api
from toeic_grader.web.server import create_app
from toeic_grader.writing_sessions import WritingStore

BASE = "http://127.0.0.1:8765"
ORIGIN = {"Origin": BASE}
WRITING_SAMPLE = Path(str(resources.files("toeic_grader") / "sample_exams" / "writing-001"))


@pytest.fixture
def cfg(isolated_dirs: Path, tmp_path: Path) -> AppConfig:
    c = AppConfig(paths=PathsConfig(data_dir=isolated_dirs, exams_dir=tmp_path / "exams"))
    copy_sample_pack(c.paths.resolved_exams_dir)
    shutil.copytree(WRITING_SAMPLE, c.paths.resolved_exams_dir / "writing-001")
    return c


@pytest.fixture
def client(cfg: AppConfig) -> TestClient:
    return TestClient(create_app(cfg, fake_transcriber()), base_url=BASE, headers=ORIGIN)


# ============================================================================
# Lỗi 3: Path traversal ổ đĩa Windows (D:evil)
# ============================================================================


def test_loi_3_drive_traversal_rejected(cfg: AppConfig) -> None:
    store = SessionStore(cfg)
    wstore = WritingStore(cfg)
    analyzer = Analyzer(cfg, fake_transcriber(), phones=None)

    for bad_id in ("D:evil", "C:evil", "a:b", "..", "a/b", "a\\b", "x" * 65, ""):
        with pytest.raises(SessionNotFound):
            store._dir(bad_id)
        with pytest.raises(SessionNotFound):
            wstore._dir(bad_id)
        with pytest.raises((AnalysisError, SessionNotFound)):
            analyzer.analyze(bad_id, 1)

    # Dù trong sessions/ có thư mục "evil", "<drive>:evil" không được ghép thành "<drive>:.../evil"
    drive = store.root.drive or "C:"
    evil_dir = store.root / "evil"
    evil_dir.mkdir(parents=True, exist_ok=True)
    (evil_dir / "exam.json").write_text(
        json.dumps({"exam_id": "pack:mock-001", "kind": "pack", "data": {"items": [{"q": 1}]}}),
        encoding="utf-8",
    )
    with pytest.raises((AnalysisError, SessionNotFound)) as exc_info:
        analyzer.analyze(f"{drive}evil", 1)
    assert "chưa có bản ghi" not in str(exc_info.value)

    valid = "20261214-120000-abc123"
    assert store._dir(valid) == store.root / valid
    assert wstore._dir(valid) == wstore.root / valid


# ============================================================================
# Lỗi 4: MAX_JSON_BYTES (1 MB) trên mọi endpoint Pydantic
# ============================================================================


@pytest.mark.parametrize(
    ("path", "field"),
    [
        ("/api/sessions", "exam_id"),
        ("/api/writing/sessions", "exam_id"),
        ("/api/tts", "text"),
        ("/api/claude-api/grade", "session_id"),
        ("/api/claude-code/grade", "session_id"),
    ],
)
def test_loi_4_max_json_bytes_enforced_on_pydantic_endpoints(
    client: TestClient, path: str, field: str
) -> None:
    big = "a" * (web_api.MAX_JSON_BYTES + 2048)
    raw = json.dumps({"kind": "speaking", field: big}).encode("utf-8")
    assert len(raw) > web_api.MAX_JSON_BYTES
    res = client.post(path, content=raw, headers={**ORIGIN, "Content-Type": "application/json"})
    assert res.status_code == 413, (
        f"{path} phải trả 413 khi JSON > MAX_JSON_BYTES, nhận {res.status_code}"
    )


# ============================================================================
# Lỗi 10: Concurrency races
# ============================================================================


def test_loi_10a_migrate_uses_begin_immediate_and_concurrent_init(tmp_path: Path) -> None:
    migrate_src = (
        Path(__file__).resolve().parents[1] / "src" / "toeic_grader" / "db" / "migrate.py"
    ).read_text("utf-8")
    assert "BEGIN IMMEDIATE" in migrate_src, "db/migrate.py phải dùng BEGIN IMMEDIATE"

    db_file = tmp_path / "concurrent.sqlite3"
    barrier = threading.Barrier(2)
    errors: list[BaseException] = []

    def worker() -> None:
        conn = connect(db_file)
        try:
            barrier.wait(timeout=5.0)
            migrate(conn)
        except BaseException as exc:
            errors.append(exc)
        finally:
            conn.close()

    t1 = threading.Thread(target=worker)
    t2 = threading.Thread(target=worker)
    t1.start()
    t2.start()
    t1.join(timeout=10.0)
    t2.join(timeout=10.0)
    assert not errors, f"khởi tạo DB đồng thời gặp lỗi: {errors!r}"


def test_loi_10b_claude_code_stop_before_popen(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    sid = analyzed_session(cfg, questions=[1])
    grader = ClaudeCodeGrader(cfg, find=lambda: [sys.executable, "-c", "pass"])
    job = CodeJob("j-race", "speaking", sid, total=1)
    with grader._lock:
        grader._jobs[job.job_id] = job

    # Khi job.state == "running" nhưng proc is None, stop() vẫn phải trả True và chặn Popen
    assert grader.stop(job.job_id) is True
    assert job.stop_requested is True

    popen_calls = 0

    def fail_if_spawned(*_a: Any, **_kw: Any) -> Any:
        nonlocal popen_calls
        popen_calls += 1
        raise AssertionError("không được gọi Popen sau khi stop_requested=True")

    monkeypatch.setattr(subprocess, "Popen", fail_if_spawned)
    grader._run(job, [sys.executable, "-c", "pass"])
    assert popen_calls == 0
    assert job.state in ("stopped", "cancelled")


def test_loi_10c_health_reports_busy_when_tts_busy(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    tts = client.app.state.tts
    assert hasattr(tts, "busy"), "TtsEngine phải có phương thức busy()"
    monkeypatch.setattr(tts, "busy", lambda: True)
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["busy"] is True


def test_loi_10d_mutual_exclusion_between_graders_and_delete(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    sid = analyzed_session(cfg, questions=[1])
    w_entry = registry.find(cfg.paths.resolved_exams_dir, "writing:writing-001")
    wsid = WritingStore(cfg).create(w_entry, registry.load(w_entry), questions=[1])
    WritingStore(cfg).save_answer(wsid, 1, "A man sits on a bench.", 10.0)
    WritingStore(cfg).finish(wsid)

    app = create_app(cfg, fake_transcriber())
    c = TestClient(app, base_url=BASE, headers=ORIGIN)
    monkeypatch.setattr("toeic_grader.grading.api_grader.get_key", lambda: "sk-test-key")
    monkeypatch.setattr(
        app.state.claude_code,
        "find",
        lambda: [sys.executable, str(Path(__file__).with_name("fake_claude.py"))],
    )

    entered = threading.Event()
    release = threading.Event()

    def slow_api_client(_key: str) -> Any:
        entered.set()
        release.wait(timeout=5.0)
        raise RuntimeError("stop")

    monkeypatch.setattr(app.state.api_grader, "client_factory", slow_api_client)
    res = c.post("/api/claude-api/grade", json={"kind": "speaking", "session_id": sid})
    assert res.status_code == 200
    assert entered.wait(timeout=3.0)
    try:
        # Khi ApiGrader đang chấm sid: ClaudeCodeGrader & DELETE /api/sessions/{sid} trả 409
        cc_res = c.post("/api/claude-code/grade", json={"kind": "speaking", "session_id": sid})
        assert cc_res.status_code == 409
        del_res = c.delete(f"/api/sessions/{sid}")
        assert del_res.status_code == 409
    finally:
        release.set()

    # Khi ClaudeCodeGrader đang chấm wsid: ApiGrader & DELETE /api/writing/sessions/{wsid} trả 409
    cc_job = CodeJob("j-w-lock", "writing", wsid, total=1)
    with app.state.claude_code._lock:
        app.state.claude_code._jobs[cc_job.job_id] = cc_job
    try:
        api_res = c.post("/api/claude-api/grade", json={"kind": "writing", "session_id": wsid})
        assert api_res.status_code == 409
        wdel_res = c.delete(f"/api/writing/sessions/{wsid}")
        assert wdel_res.status_code == 409
    finally:
        with app.state.claude_code._lock:
            app.state.claude_code._jobs.pop(cc_job.job_id, None)


def test_claude_code_grade_does_not_hold_grading_lock_during_ready_check(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    sid = analyzed_session(cfg, questions=[1])
    app = create_app(cfg, fake_transcriber())
    c = TestClient(app, base_url=BASE, headers=ORIGIN)
    lock_was_free = False

    def spy_ready() -> list[str]:
        nonlocal lock_was_free
        lock = getattr(app.state, "grading_lock", None)
        lock_was_free = lock is None or not lock.locked()
        from toeic_grader.grading.claude_code import ClaudeCodeError

        raise ClaudeCodeError("skip")

    monkeypatch.setattr(app.state.claude_code, "ready_argv", spy_ready)
    res = c.post("/api/claude-code/grade", json={"kind": "speaking", "session_id": sid})
    assert res.status_code == 409
    assert lock_was_free is True


def test_exam_transcribe_rejects_non_finite_and_negative_segments(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    video_dir = cfg.paths.resolved_exams_dir / "v1"
    video_dir.mkdir(parents=True)
    (video_dir / "v1.mp4").write_bytes(b"0")
    app = create_app(cfg, fake_transcriber())
    c = TestClient(app, base_url=BASE, headers=ORIGIN)
    for raw in (
        '{"segments":[[-1, 2]]}',
        '{"segments":[[NaN, 2]]}',
        '{"segments":[[0, Infinity]]}',
    ):
        res = c.post(
            "/api/exam/transcribe",
            params={"id": "video:v1/v1.mp4"},
            content=raw,
            headers={**ORIGIN, "Content-Type": "application/json"},
        )
        assert res.status_code in (400, 422), (raw, res.status_code, res.text)


def test_loi_10e_kokoro_unique_wav_part_and_lock_guards(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    tts_cfg = TtsConfig(enabled=True)
    cfg2 = AppConfig(paths=cfg.paths, tts=tts_cfg)
    folder = cfg2.paths.data_dir / "models" / "kokoro-82m-v1"
    vdir = folder / "voices"
    vdir.mkdir(parents=True, exist_ok=True)
    art = VARIANTS["int8"]
    (folder / art.filename).write_bytes(b"\x00" * 16)
    for vid in ("af_heart", "bf_emma"):
        np.full((510, 256), 0.05, dtype=np.float32).tofile(vdir / f"{vid}.bin")

    monkeypatch.setattr("toeic_grader.tts.kokoro._verify_file", lambda p, *_a: p.is_file())
    monkeypatch.setitem(
        VARIANTS,
        "int8",
        type(art)(art.variant, art.label, art.filename, art.repo_path, 16, art.sha256),
    )
    for vid, vart in list(VOICES.items()):
        if (vdir / f"{vid}.bin").is_file():
            sz = (vdir / f"{vid}.bin").stat().st_size
            monkeypatch.setitem(
                VOICES,
                vid,
                type(vart)(
                    vart.voice_id,
                    vart.label,
                    vart.accent,
                    vart.gender,
                    vart.repo_path,
                    sz,
                    vart.sha256,
                ),
            )

    class FakeSession:
        def get_inputs(self) -> list[Any]:
            return [
                SimpleNamespace(name="input_ids", type="tensor(int64)"),
                SimpleNamespace(name="style", type="tensor(float)"),
                SimpleNamespace(name="speed", type="tensor(float)"),
            ]

        def run(self, _out: Any, _feed: dict[str, Any]) -> list[np.ndarray]:
            return [np.zeros(800, dtype=np.float32)]

    tts = TtsEngine(cfg2, session_factory=lambda _p: FakeSession())

    # 2 luồng tổng hợp song song cùng cache_key: tệp .wav.part phải là duy nhất cho mỗi luồng
    parts_seen: list[Path] = []
    parts_lock = threading.Lock()
    barrier = threading.Barrier(2)
    orig_replace = os.replace

    def tracked_replace(src: Any, dst: Any) -> None:
        p = Path(src)
        if p.name.endswith(".part") and ".wav" in p.name:
            with parts_lock:
                parts_seen.append(p)
            barrier.wait(timeout=5.0)
        orig_replace(src, dst)

    monkeypatch.setattr(os, "replace", tracked_replace)
    errs: list[BaseException] = []

    def synth_worker() -> None:
        try:
            tts.synthesize("Hello world", accent="us", speed=1.0)
        except BaseException as exc:
            errs.append(exc)

    t1 = threading.Thread(target=synth_worker)
    t2 = threading.Thread(target=synth_worker)
    t1.start()
    t2.start()
    t1.join(timeout=10.0)
    t2.join(timeout=10.0)
    assert not errs, f"tổng hợp song song bị lỗi: {errs!r}"
    assert len(parts_seen) == 2 and parts_seen[0] != parts_seen[1], (
        f".wav.part bị trùng: {parts_seen!r}"
    )

    # delete_model và _schedule_unload phải chạy trong lock
    class SpyLock:
        def __init__(self) -> None:
            self._inner = threading.RLock()
            self.held = False
            self.delete_unlink_locked = False
            self.timer_locked = False

        def __enter__(self) -> None:
            self._inner.acquire()
            self.held = True

        def __exit__(self, *args: Any) -> None:
            self.held = False
            self._inner.release()

    spy = SpyLock()
    tts._lock = spy  # type: ignore[assignment]
    orig_unlink = Path.unlink

    def check_unlink(self: Path, *args: Any, **kwargs: Any) -> None:
        if (self.name.endswith(".onnx") or self.name.endswith(".bin")) and spy.held:
            spy.delete_unlink_locked = True
        orig_unlink(self, *args, **kwargs)

    monkeypatch.setattr(Path, "unlink", check_unlink)
    tts.delete_model()
    assert spy.delete_unlink_locked, "delete_model phải giữ self._lock khi xoá tệp model"

    class SpyTimer:
        def __init__(self, interval: float, fn: Any) -> None:
            self.daemon = False
            spy.timer_locked = spy.held

        def start(self) -> None:
            pass

        def cancel(self) -> None:
            pass

    monkeypatch.setattr(threading, "Timer", SpyTimer)
    tts.unload_after_idle_s = 10
    tts._schedule_unload()
    assert spy.timer_locked, "_schedule_unload phải giữ self._lock khi thao tác self._timer"


def test_loi_10f_runner_subsecond_recorded_at_and_check_db_before_writing_evidence(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = SessionStore(cfg)
    entry = registry.find(cfg.paths.resolved_exams_dir, "pack:mock-001")
    sid = store.create(entry, registry.load(entry), questions=[1])
    wav = wav_bytes(2.0, noise=0.01)
    store.save_item(sid, 1, wav, None, {})

    # 1) Ghi lại trong cùng 1 giây: recorded_at phải có độ phân giải subsecond
    store.save_item(sid, 1, wav, None, {})
    sql_rec = "SELECT recorded_at FROM items WHERE session_id = ? AND q = ?"
    conn = store._connect()
    try:
        r1 = conn.execute(sql_rec, (sid, 1)).fetchone()["recorded_at"]
    finally:
        conn.close()
    store.save_item(sid, 1, wav, None, {})
    conn = store._connect()
    try:
        r2 = conn.execute(sql_rec, (sid, 1)).fetchone()["recorded_at"]
    finally:
        conn.close()
    assert "." in r1 and r1 != r2, (
        f"recorded_at phải có subsecond để không trùng khi ghi lại trong 1 giây ({r1!r} == {r2!r})"
    )

    # 2) Nếu session/item bị xoá khỏi DB giữa _take và _mark_done -> không để lại evidence/q1.json
    from toeic_grader.pipeline import runner as runner_mod

    orig_write = runner_mod.write_json_atomic
    sid2 = store.create(entry, registry.load(entry), questions=[1])
    store.save_item(sid2, 1, wav, None, {})
    ev_file = store._dir(sid2) / "evidence" / "q1.json"

    def write_after_row_deleted(path: Path, data: Any, indent: int = 1) -> None:
        conn = store._connect()
        try:
            with conn:
                conn.execute("DELETE FROM items WHERE session_id = ? AND q = ?", (sid2, 1))
        finally:
            conn.close()
        orig_write(path, data, indent=indent)

    monkeypatch.setattr(runner_mod, "write_json_atomic", write_after_row_deleted)
    analyzer2 = Analyzer(cfg, fake_transcriber(), phones=None)
    with pytest.raises((StaleRecording, AnalysisError)):
        analyzer2.analyze(sid2, 1)
    assert not ev_file.exists(), "không được để lại evidence/q1.json khi item bị xoá khỏi DB"


def test_loi_10g_import_jobs_cancel_while_checking(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    fake_video = tmp_path / "dl.mp4"
    fake_video.write_bytes(b"\x00" * 32)
    monkeypatch.setattr(
        importer,
        "download_youtube",
        lambda *_a, **_kw: SimpleNamespace(
            path=fake_video, title="YT Test", video_id="yt1", warnings=[]
        ),
    )

    in_checking = threading.Event()
    release_checking = threading.Event()

    def slow_import_video(
        exams_dir: Path, _video: Path, _title: str, _url: str, _max_m: int
    ) -> tuple[str, Any]:
        in_checking.set()
        release_checking.wait(timeout=5.0)
        folder = "yt-test"
        (exams_dir / folder).mkdir(parents=True, exist_ok=True)
        return folder, {}

    monkeypatch.setattr("toeic_grader.exams.writing_import.import_video", slow_import_video)
    jobs = ImportJobs(cfg.paths.resolved_exams_dir)
    job_id = jobs.submit("https://youtu.be/dQw4w9WgXcQ", "720p", writing=True)

    assert in_checking.wait(timeout=5.0), "job không chuyển sang trạng thái checking"
    assert jobs.get(job_id)["state"] == "checking"
    assert jobs.cancel(job_id) is True
    release_checking.set()
    assert jobs.wait_idle(timeout=5.0)
    assert jobs.get(job_id)["state"] == "cancelled", (
        "cancel() khi state=='checking' phải đưa job về cancelled"
    )


def test_loi_10h_api_grader_marks_failed_when_summary_fails(
    cfg: AppConfig, monkeypatch: pytest.MonkeyPatch
) -> None:
    sid = analyzed_session(cfg, questions=[1])
    model = cfg.grading.model
    GradeStore(cfg).save_item_grade(sid, 1, valid_grade(1), "api", model)

    monkeypatch.setattr("toeic_grader.grading.api_grader.get_key", lambda: "sk-test-key")
    monkeypatch.setattr("toeic_grader.grading.api_grader.ApiGrader._record_usage", lambda *_a: 0.0)
    monkeypatch.setattr(
        "toeic_grader.grading.api_grader.ask",
        lambda *_a, **_kw: (False, ["API summary error"], SimpleNamespace()),
    )

    grader = ApiGrader(cfg, client_factory=lambda _k: object())
    job_id = grader.submit("speaking", sid, model, background=False)
    job = grader.get(job_id)
    assert job is not None
    assert job["state"] == "failed", f"khi tổng kết lỗi thì state phải là 'failed', nhận {job!r}"
    assert job["step"] != "Xong"


# ============================================================================
# Tinh gọn Engine: web/api.py < 200 dòng, 6 router web/routes/, self_checks.py
# ============================================================================


def test_tinh_gon_engine_structure() -> None:
    root = Path(__file__).resolve().parents[1] / "src" / "toeic_grader"
    api_path = root / "web" / "api.py"
    lines = api_path.read_text("utf-8").splitlines()
    assert len(lines) < 200, f"web/api.py phải < 200 dòng (hiện {len(lines)} dòng)"

    # Tương thích các import hiện có từ toeic_grader.web.api
    assert hasattr(web_api, "router")
    assert hasattr(web_api, "TtsDownloadBody")
    assert hasattr(web_api, "validate_timing_data")
    assert hasattr(web_api, "MAX_JSON_BYTES")

    routes_dir = root / "web" / "routes"
    routers = (
        "health.py",
        "sessions.py",
        "grading.py",
        "pronunciation.py",
        "writing.py",
        "exams.py",
    )
    for name in routers:
        assert (routes_dir / name).is_file(), f"thiếu router {routes_dir / name}"

    assert (root / "self_checks.py").is_file(), f"thiếu {root / 'self_checks.py'}"
