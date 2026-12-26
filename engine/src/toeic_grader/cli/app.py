"""`toeic-app`: local web app and management commands.

Phase 0 ships only the management commands; the web UI arrives in Phase 1.
"""

from __future__ import annotations

import shutil
from importlib import resources
from pathlib import Path
from typing import Annotated

import typer

from toeic_grader import __version__
from toeic_grader.cli import ensure_utf8_stdio
from toeic_grader.config import AppConfig, ConfigError, load_config
from toeic_grader.db import connect, current_version, migrate
from toeic_grader.exams.common import ValidationReport
from toeic_grader.exams.manifest import MANIFEST_NAME, validate_pack
from toeic_grader.exams.timing import TIMING_SUFFIX, validate_timing_file
from toeic_grader.exams.writing import WRITING_NAME, validate_writing
from toeic_grader.paths import db_path, sessions_dir

app = typer.Typer(
    name="toeic-app",
    help="Ứng dụng luyện thi TOEIC Speaking (chạy cục bộ, không cần GPU).",
    no_args_is_help=True,
    add_completion=False,
)
config_app = typer.Typer(help="Xem cấu hình.", no_args_is_help=True)
app.add_typer(config_app, name="config")
models_app = typer.Typer(help="Quản lý model nhận dạng giọng nói.", no_args_is_help=True)
app.add_typer(models_app, name="models")

ConfigOption = Annotated[
    Path | None,
    typer.Option(
        "--config", "-c", help="Đường dẫn config.toml (mặc định: thư mục cấu hình của OS)."
    ),
]


def _version_callback(value: bool) -> None:
    if value:
        typer.echo(f"toeic-app {__version__}")
        raise typer.Exit()


@app.callback()
def _root(
    version: Annotated[
        bool,
        typer.Option("--version", callback=_version_callback, is_eager=True, help="In phiên bản."),
    ] = False,
) -> None:
    """Ứng dụng luyện thi TOEIC Speaking (chạy cục bộ, không cần GPU)."""


def _load(config: Path | None) -> AppConfig:
    try:
        return load_config(config)
    except ConfigError as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(code=2) from exc


@app.command()
def init(config: ConfigOption = None) -> None:
    """Tạo thư mục dữ liệu và cơ sở dữ liệu (chạy lại nhiều lần vẫn an toàn)."""
    cfg = _load(config)
    applied, version, copied = init_data(cfg)
    typer.echo(f"Thư mục dữ liệu: {cfg.paths.data_dir}")
    if applied:
        typer.echo(f"Đã áp dụng migration: {', '.join(applied)}")
    else:
        typer.echo("Cơ sở dữ liệu đã ở phiên bản mới nhất.")
    typer.echo(f"Phiên bản lược đồ: {version}")
    typer.echo(f"Thư mục đề: {cfg.paths.resolved_exams_dir}")
    for name in copied:
        typer.echo(f"Đã chép đề mẫu: {name}")


def init_data(cfg: AppConfig) -> tuple[list[str], int, list[str]]:
    """Data folder, database and sample exams; safe to run on every start."""
    data_dir = cfg.paths.data_dir
    sessions_dir(data_dir).mkdir(parents=True, exist_ok=True)
    conn = connect(db_path(data_dir))
    try:
        applied = migrate(conn)
        version = current_version(conn)
    finally:
        conn.close()
    return applied, version, _install_sample_exams(cfg.paths.resolved_exams_dir)


def _install_sample_exams(exams_dir: Path) -> list[str]:
    """Copy bundled sample packs into the exams dir, never overwriting existing folders."""
    exams_dir.mkdir(parents=True, exist_ok=True)
    source = resources.files("toeic_grader") / "sample_exams"
    copied: list[str] = []
    for entry in source.iterdir():
        target = exams_dir / entry.name
        if not entry.is_dir():
            continue
        if target.exists():
            if (target / "writing.json").is_file():  # an older version let the sample be damaged
                from toeic_grader.exams import writing_import

                try:
                    if writing_import.restore_sample(target):
                        copied.append(f"{entry.name} (đã khôi phục bản gốc)")
                except (OSError, ValueError):
                    pass
            continue
        with resources.as_file(entry) as src_path:
            shutil.copytree(src_path, target)
        copied.append(entry.name)
    return copied


@app.command()
def serve(
    config: ConfigOption = None,
    no_browser: Annotated[
        bool,
        typer.Option(
            "--no-browser", help="Giữ để tương thích ngược (giao diện đã chuyển sang Nhịp)."
        ),
    ] = False,
    engine: Annotated[
        bool,
        typer.Option(
            "--engine",
            help="Chế độ bộ máy cho Nhịp (ADR-006): chỉ API, cổng tự chọn, cần khoá trong "
            "biến môi trường TOEIC_ENGINE_KEY; in một dòng JSON khi sẵn sàng.",
        ),
    ] = False,
    exit_on_stdin_close: Annotated[
        bool,
        typer.Option(
            "--exit-on-stdin-close",
            help="Chỉ dùng với --engine: tự tắt khi đầu vào chuẩn đóng (máy chủ Nhịp đã thoát).",
        ),
    ] = False,
) -> None:
    """Chạy bộ máy JSON API cục bộ trên http://127.0.0.1 (giao diện nằm trong Nhịp)."""
    from toeic_grader import launcher

    _ = no_browser  # giữ tham số --no-browser để tương thích ngược; không còn mở trình duyệt vào /
    cfg = _load(config)
    if engine:
        from toeic_grader.web.server import run_engine

        init_data(cfg)
        try:
            run_engine(cfg, config, exit_on_stdin_close=exit_on_stdin_close)
        except ValueError as exc:
            typer.echo(str(exc), err=True)
            raise typer.Exit(code=2) from exc
        return
    host, port = cfg.server.host, cfg.server.port
    state = launcher.port_state(host, port)
    if state == "ours":
        health_url = f"http://{host}:{port}/api/health"
        typer.echo(f"Bộ máy JSON API cục bộ đã đang chạy ở {health_url}.")
        typer.echo("Giao diện người dùng nằm trong Nhịp: mở Nhip.cmd → mục Nói & Viết (#/sw).")
        return
    if state == "other":
        try:
            new_port = launcher.find_free_port(host, port + 1)
        except OSError as exc:
            typer.echo(f"Cổng {port} đang bận và không tìm được cổng trống: {exc}", err=True)
            raise typer.Exit(code=1) from exc
        typer.echo(f"Cổng {port} đang bị chương trình khác dùng, chuyển sang cổng {new_port}.")
        port = new_port
        cfg = cfg.model_copy(update={"server": cfg.server.model_copy(update={"port": port})})

    from toeic_grader.web.server import run

    init_data(cfg)
    health_url = f"http://{host}:{port}/api/health"
    typer.echo(f"Bộ máy chỉ phục vụ JSON API cục bộ tại {health_url}.")
    typer.echo("Giao diện người dùng nằm trong Nhịp: mở Nhip.cmd → mục Nói & Viết (#/sw).")
    typer.echo("Đóng cửa sổ này hoặc bấm Ctrl+C để tắt bộ máy.")
    run(cfg, config)


def _print_report(label: str, report: ValidationReport) -> None:
    status = "HỢP LỆ" if report.ok else "KHÔNG HỢP LỆ"
    typer.echo(f"{label}: {status}")
    for err in report.errors:
        typer.echo(f"  LỖI  {err}")
    for warn in report.warnings:
        typer.echo(f"  CHÚ Ý {warn}")


@app.command("validate-test")
def validate_test(
    path: Annotated[
        Path,
        typer.Argument(
            help="Thư mục gói đề (có manifest.json hoặc writing.json), file <video>.timing.json, "
            "hoặc thư mục chứa các file timing."
        ),
    ],
) -> None:
    """Kiểm tra gói đề hoặc file mốc thời gian của video."""
    targets: list[tuple[str, ValidationReport]] = []
    if path.is_file() and path.name.endswith(TIMING_SUFFIX):
        targets.append((path.name, validate_timing_file(path)[0]))
    elif path.is_dir():
        if (path / MANIFEST_NAME).is_file():
            targets.append((f"{path.name}/{MANIFEST_NAME}", validate_pack(path)[0]))
        if (path / WRITING_NAME).is_file():
            targets.append((f"{path.name}/{WRITING_NAME}", validate_writing(path)[0]))
        for timing in sorted(path.glob(f"*{TIMING_SUFFIX}")):
            targets.append((timing.name, validate_timing_file(timing)[0]))
    if not targets:
        typer.echo(
            f"Không tìm thấy manifest.json, writing.json hay *{TIMING_SUFFIX} ở {path}", err=True
        )
        raise typer.Exit(code=1)
    for label, report in targets:
        _print_report(label, report)
    if not all(report.ok for _, report in targets):
        raise typer.Exit(code=1)


@app.command("session-info")
def session_info(
    session_id: Annotated[str, typer.Argument(help="Mã session (xem ở trang chủ của app).")],
    config: ConfigOption = None,
) -> None:
    """In thời lượng từng file ghi âm so với cửa sổ trả lời."""
    from toeic_grader.sessions import SessionNotFound, SessionStore

    cfg = _load(config)
    try:
        info = SessionStore(cfg).get(session_id)
    except SessionNotFound as exc:
        typer.echo(f"Không tìm thấy session {session_id}", err=True)
        raise typer.Exit(code=1) from exc
    typer.echo(f"Session {info['id']}: {info['exam_title']} ({info['mode']})")
    typer.echo(f"{'Câu':>3}  {'Cửa sổ':>7}  {'File':>7}  {'Lệch':>6}  {'Quá giờ':>7}  Cờ")
    for item in info["items"]:
        if item["duration_s"] is None:
            typer.echo(f"{item['q']:>3}  {item['expected_resp_s']:>6.1f}s  {'—':>7}")
            continue
        diff = item["duration_s"] - item["expected_resp_s"]
        overrun = item["overrun_s"] or 0.0
        typer.echo(
            f"{item['q']:>3}  {item['expected_resp_s']:>6.1f}s  {item['duration_s']:>6.2f}s  "
            f"{diff:>+5.2f}s  {overrun:>6.1f}s  {', '.join(item['flags']) or '-'}"
        )


@app.command()
def analyze(
    session_id: Annotated[str, typer.Argument(help="Mã session.")],
    q: Annotated[int | None, typer.Option("--q", help="Chỉ phân tích một câu.")] = None,
    config: ConfigOption = None,
) -> None:
    """Phân tích lại bài làm (tạo evidence/q<n>.json) và in thời gian từng bước."""
    from toeic_grader.pipeline.evidence import StageTimer
    from toeic_grader.pipeline.runner import AnalysisError, Analyzer

    cfg = _load(config)
    analyzer = Analyzer(cfg)
    questions = [q] if q is not None else analyzer.recorded_questions(session_id)
    if not questions:
        typer.echo(f"Session {session_id} chưa có bản ghi nào (hoặc không tồn tại).", err=True)
        raise typer.Exit(code=1)
    totals = StageTimer()
    failed = 0
    typer.echo(f"Model {cfg.asr.model} ({cfg.asr.compute_type}, CPU)")
    for qn in questions:
        timer = StageTimer()
        try:
            ev = analyzer.analyze(session_id, qn, timer)
        except (AnalysisError, Exception) as exc:  # report and continue with the next answer
            failed += 1
            typer.echo(f"Câu {qn:>2}: LỖI {exc}")
            continue
        for k, v in timer.times.items():
            totals.times[k] = round(totals.times.get(k, 0.0) + v, 3)
        flu = ev.get("fluency") or {}
        steps = ", ".join(f"{k} {v:.2f}s" for k, v in timer.times.items())
        typer.echo(
            f"Câu {qn:>2}: {ev['status']}, {flu.get('word_count', 0)} từ, "
            f"cờ: {', '.join(ev['flags']) or '-'} | {steps}"
        )
    total = sum(totals.times.values())
    typer.echo("Tổng theo bước: " + ", ".join(f"{k} {v:.1f}s" for k, v in totals.times.items()))
    typer.echo(f"Tổng: {total:.1f}s")
    if failed:
        raise typer.Exit(code=1)


@models_app.command("download")
def models_download(
    model: Annotated[
        str | None, typer.Option("--model", help="small, small.en, base hoặc base.en.")
    ] = None,
    config: ConfigOption = None,
) -> None:
    """Tải trước model Whisper về thư mục dữ liệu (chỉ tải model, không gửi dữ liệu của bạn)."""
    from toeic_grader.pipeline.asr import MODEL_REPOS, AsrEngine
    from toeic_grader.pipeline.runner import user_models_dir

    cfg = _load(config)
    name = model or cfg.asr.model
    if name not in MODEL_REPOS:
        typer.echo(f"Model không hợp lệ: {name}. Chọn một trong {', '.join(MODEL_REPOS)}", err=True)
        raise typer.Exit(code=2)
    target = user_models_dir(cfg)
    typer.echo(f"Đang tải {MODEL_REPOS[name]} về {target} ...")
    engine = AsrEngine(cfg.asr.model_copy(update={"model": name}), target, 0)
    engine.download()
    engine.unload()
    size = sum(p.stat().st_size for p in target.rglob("*") if p.is_file())
    typer.echo(f"Xong. Thư mục model hiện chiếm {size / 1e6:.0f} MB.")


@models_app.command("phone")
def models_phone(
    source: Annotated[
        Path, typer.Option("--from", help="File model.int8.onnx đã hiệu chỉnh (Giai đoạn 5-PA).")
    ],
    config: ConfigOption = None,
) -> None:
    """Cài model âm vị (chấm phát âm theo từng âm) từ một file trên máy.

    Chỉ nhận đúng file đã dùng để hiệu chỉnh ngưỡng (so mã SHA-256); file khác bị từ chối.
    """

    from toeic_grader.pronunciation import gop
    from toeic_grader.pronunciation.engine import MODEL_FILE, sha256_file, user_model_dir

    cfg = _load(config)
    cal = gop.load_calibration()
    if not source.is_file():
        typer.echo(f"Không thấy file {source}", err=True)
        raise typer.Exit(code=2)
    if sha256_file(source) != cal["model_sha256"]:
        typer.echo(
            "File này khác bản model đã hiệu chỉnh (mã SHA-256 không khớp), nên không cài.",
            err=True,
        )
        raise typer.Exit(code=1)
    target = user_model_dir(cfg)
    target.mkdir(parents=True, exist_ok=True)
    part = target / (MODEL_FILE + ".part")
    shutil.copyfile(source, part)
    part.replace(target / MODEL_FILE)
    typer.echo(f"Đã cài model âm vị vào {target} ({source.stat().st_size / 1e6:.0f} MB).")


@app.command("asr-eval")
def asr_eval(
    folder: Annotated[Path, typer.Argument(help="Thư mục chứa các cặp x.wav + x.txt.")],
    models: Annotated[
        str, typer.Option("--models", help="Danh sách model, cách nhau bằng dấu phẩy.")
    ] = "small,small.en",
    config: ConfigOption = None,
) -> None:
    """Đo WER trên giọng của bạn để chọn model (PLAN_PHASE_2 mục 8)."""
    from toeic_grader.pipeline.asr_eval import (
        bootstrap_ci,
        corpus_wer,
        evaluate_model,
        find_utterances,
    )
    from toeic_grader.pipeline.runner import models_dir

    cfg = _load(config)
    utts = find_utterances(folder)
    if not utts:
        typer.echo(f"Không có cặp .wav + .txt nào trong {folder}", err=True)
        raise typer.Exit(code=1)
    typer.echo(
        f"{len(utts)} đoạn: "
        + ", ".join(
            f"phần {p}: {sum(u.part == p for u in utts)}" for p in sorted({u.part for u in utts})
        )
    )

    def pct(v: float | None) -> str:
        return "—" if v is None else f"{v * 100:.1f}%"

    for name in [m.strip() for m in models.split(",") if m.strip()]:
        rep = evaluate_model(cfg, name, utts, models_dir(cfg))
        scored = [r for r in rep.results if r.part != "C"]
        ci = bootstrap_ci(scored)
        ci_txt = f" (95% CI {pct(ci[0])}–{pct(ci[1])})" if ci else ""
        typer.echo("")
        typer.echo(f"== {name}: nạp {rep.load_s:.1f}s, hệ số thời gian thực {rep.rtf:.2f}")
        typer.echo(f"WER tổng (trừ phần C): {pct(corpus_wer(scored))}{ci_txt}")
        for part in sorted({r.part for r in scored}):
            typer.echo(f"  phần {part}: {pct(corpus_wer([r for r in scored if r.part == part]))}")
        ref_f = sum(r.ref_fillers for r in scored)
        if ref_f:
            kept = min(ref_f, sum(r.hyp_fillers for r in scored))
            typer.echo(f"  giữ được từ đệm: {kept}/{ref_f}")
        for r in rep.results:
            if r.part == "C":
                typer.echo(
                    f"  {r.name}: ngôn ngữ {r.language or '?'} ({r.language_probability}), "
                    f"cờ non_english_suspected = {r.non_english}"
                )


@app.command("connect-claude")
def connect_claude(
    config: ConfigOption = None,
    yes: Annotated[bool, typer.Option("--yes", "-y", help="Không hỏi lại trước khi ghi.")] = False,
) -> None:
    """Khai báo MCP server toeic-speaking trong Claude Desktop (có sao lưu file cấu hình)."""
    from toeic_grader import claude_desktop as cd

    _load(config)  # refuse to register a config file that does not load
    entry = cd.server_entry(config)
    targets = cd.find_targets(entry)
    if not targets:
        typer.echo(
            "Không thấy Claude Desktop trên máy này. Cài và mở Claude Desktop một lần rồi chạy "
            "lại lệnh này.",
            err=True,
        )
        raise typer.Exit(code=1)
    if all(t.configured for t in targets):
        typer.echo("Claude Desktop đã có server toeic-speaking, không cần làm gì thêm:")
        for t in targets:
            typer.echo(f"  {t.path}")
        return
    typer.echo("Sẽ thêm server toeic-speaking vào:")
    for t in targets:
        typer.echo(f"  {t.path}" + ("" if t.exists else "  (tạo mới)"))
        if t.current:
            typer.echo(f"    (thay mục đang trỏ tới: {t.current.get('command', '?')})")
    typer.echo(f"Lệnh chạy server: {entry['command']} {' '.join(entry['args'])}")
    if not yes and not typer.confirm("Tiếp tục?", default=True):
        raise typer.Exit(code=1)
    failed = False
    for t in targets:
        try:
            res = cd.connect(t.path, entry)
        except cd.ClaudeConfigError as exc:
            failed = True
            typer.echo(f"LỖI  {exc}", err=True)
            continue
        label = {"added": "đã thêm", "updated": "đã cập nhật", "unchanged": "đã có sẵn"}
        typer.echo(f"{label[res.status]}: {res.path}")
        if res.backup:
            typer.echo(f"  bản sao lưu: {res.backup}")
    typer.echo(
        "Thoát hẳn Claude Desktop (chuột phải biểu tượng ở khay hệ thống → Quit) rồi mở lại."
    )
    typer.echo("Dùng với Claude Code: chạy một lần")
    typer.echo(f"  {cd.claude_code_command(entry)}")
    if failed:
        raise typer.Exit(code=1)


@config_app.command("show")
def config_show(config: ConfigOption = None) -> None:
    """In cấu hình đang dùng (đã gộp giá trị mặc định)."""
    from toeic_grader.paths import db_path, default_config_file
    from toeic_grader.pipeline.runner import user_models_dir

    cfg = _load(config)
    config_file = config or default_config_file()
    typer.echo("Nằm ở đâu:")
    missing = "" if config_file.is_file() else " (chưa có: dùng mặc định)"
    typer.echo(f"  File cấu hình: {config_file}{missing}")
    typer.echo(f"  Thư mục dữ liệu: {cfg.paths.data_dir}")
    typer.echo(f"  Đề thi: {cfg.paths.resolved_exams_dir}")
    typer.echo(f"  Cơ sở dữ liệu: {db_path(cfg.paths.data_dir)}")
    typer.echo(f"  Mô hình: {user_models_dir(cfg)}")
    typer.echo("  API key: Windows Credential Manager, mục toeic-grader")
    typer.echo("Cấu hình đang dùng (đã gộp giá trị mặc định):")
    typer.echo(cfg.model_dump_json(indent=2))


def main() -> None:
    ensure_utf8_stdio()
    app()


if __name__ == "__main__":  # the installed app starts with `python -m toeic_grader.cli.app`
    main()
