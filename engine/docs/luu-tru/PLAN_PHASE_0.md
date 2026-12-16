# Kế hoạch Giai đoạn 0: khung dự án

Mục tiêu (SPEC mục 13): repo `uv`, cấu trúc thư mục, `ruff`, `pytest`, `config.toml`, SQLite migration, `LICENSES.md`.
Đạt khi: `uv run pytest` xanh và `uv run toeic-app --help` chạy.

Giai đoạn này **không** có ghi âm, ASR, MCP, gọi Claude hay UI. Chỉ dựng khung để các giai đoạn sau cắm vào.

## 1. File sẽ tạo

```
pyproject.toml              # uv project, Python ==3.12.*, 3 entry point, cấu hình ruff + pytest
.python-version             # 3.12
uv.lock                     # do uv sinh ra
.gitignore                  # .venv, data/, __pycache__, *.wav, models/
config.example.toml         # cấu hình mẫu, có comment tiếng Việt
README.md                   # cài đặt, chạy, chạy test, trạng thái các giai đoạn
CHANGELOG.md                # mục "0.1.0 – Giai đoạn 0"
LICENSES.md                 # giấy phép từng dependency (sinh từ uv.lock, kiểm tra tay)
docs/SPEC.md                # đã lưu
src/toeic_grader/
  __init__.py               # __version__
  config.py                 # đọc config.toml bằng tomllib, validate bằng pydantic, giá trị mặc định
  paths.py                  # thư mục dữ liệu (platformdirs, ghi đè được bằng config/env)
  db/
    __init__.py
    connection.py           # mở SQLite (foreign_keys=ON, WAL), dùng chung cho app/mcp/grade
    migrate.py              # chạy migration theo PRAGMA user_version, idempotent
    migrations/0001_initial.sql
  cli/
    app.py                  # `toeic-app`: --help, --version, `init` (tạo thư mục dữ liệu + chạy migration), `config show`
    mcp.py                  # `toeic-mcp`: stub, in "chưa triển khai (Giai đoạn 3)", exit 0
    grade.py                # `toeic-grade`: stub, "chưa triển khai (Giai đoạn 4)"
schemas/                    # để trống (.gitkeep); schema làm ở GĐ 1 và 3
prompts/                    # để trống (.gitkeep); grader_system.md làm ở GĐ 3
tests/                      # pytest (xem câu hỏi về tên thư mục bên dưới)
  conftest.py               # fixture thư mục dữ liệu tạm
  test_cli.py
  test_config.py
  test_migrations.py
```

### Lược đồ SQLite ban đầu (`0001_initial.sql`)

Chỉ các bảng cốt lõi mà mọi giai đoạn sau cần, theo SPEC mục 4, 8, 11, 12:

- `learners(id, display_name, created_at)`
- `sessions(id, learner_id, test_id, mode['pack'|'video'], status['recorded'|'analyzed'|'graded'], created_at, updated_at)` với CHECK cho status
- `items(session_id, q, task, audio_path, duration_s, quality_flags_json, evidence_path, status)`, khóa chính `(session_id, q)`, CHECK `q BETWEEN 1 AND 11`
- `item_grades(session_id, q, grade_json, grader['mcp'|'api'], model, needs_review, created_at)`
- `session_summaries(session_id, summary_json, raw_total, scaled_low, scaled_high, created_at)`
- `api_usage(session_id, model, input_tokens, output_tokens, cache_read_tokens, est_cost_usd, created_at)`
- `real_scores(learner_id, test_date, speaking_score)` cho màn hình hiệu chỉnh sau này

Xóa session dùng `ON DELETE CASCADE` (SPEC 14.2 yêu cầu nút xóa session). Bảng có thể còn chỉnh ở GĐ 1–4 bằng migration mới, không sửa file 0001.

### `config.toml` (khung, chưa dùng hết)

`[paths] data_dir`, `[asr] model="small"` (để trống quyết định, xem 14.1), `[server] host="127.0.0.1" port`, `[grading] mode="mcp" model="claude-sonnet-5-5"`, `[fluency]` các ngưỡng 0.25 s / 1.0 s. Không có trường API key (key sẽ nằm trong keyring ở GĐ 4). Host khác `127.0.0.1` bị từ chối khi validate.

## 2. Thư viện (đã kiểm tra trên PyPI ngày 24/11/2026)

| Gói | Phiên bản | Giấy phép | Dùng cho |
|---|---|---|---|
| typer | 0.29.2 | MIT | CLI `toeic-app` (sinh `--help`) |
| pydantic | 2.14.4 | MIT | validate config |
| platformdirs | 4.14.8 | MIT | thư mục dữ liệu theo OS |
| ruff (dev) | 0.17.6 | MIT | lint + format |
| pytest (dev) | 9.2.0 | MIT | test |

Dùng thư viện chuẩn cho `sqlite3` và `tomllib`. Không dùng Alembic/SQLAlchemy: migration là file SQL đánh số + `PRAGMA user_version`, đủ cho một DB cục bộ và không thêm dependency. uv dùng bản 0.11.x. Chưa cài FastAPI, faster-whisper, librosa, mcp, anthropic; mỗi thứ vào đúng giai đoạn của nó và được kiểm tra tài liệu lúc đó.

## 3. Cách kiểm thử

- `test_cli.py`: `toeic-app --help` exit 0 và có các lệnh; `--version` khớp `__version__`; `init` tạo DB trong thư mục tạm; stub `toeic-mcp`/`toeic-grade` exit 0.
- `test_config.py`: không có file thì dùng mặc định; file mẫu đọc được; host `0.0.0.0` bị từ chối; key lạ báo lỗi rõ.
- `test_migrations.py`: DB trống lên đúng `user_version`; chạy lại lần hai không đổi gì; CHECK chặn `q=12` và status sai; xóa session xóa cascade items/grades.
- Chạy: `uv run ruff check .`, `uv run ruff format --check .`, `uv run pytest`, `uv run toeic-app --help`.
- Cuối giai đoạn: cập nhật README + CHANGELOG, báo tiêu chí đạt/chưa đạt, rồi dừng.

Lưu ý: tôi chạy test trên Linux trong cloud. Code không dùng gì riêng của OS, nhưng bạn nên chạy lại `uv run pytest` một lần trên Windows của bạn.

## 4. Cần bạn trả lời

1. **Repo đặt ở đâu?** Một repo GitHub bạn tạo sẵn (tôi sẽ đẩy nhánh và mở PR), hay tạm để code trong thư mục dự án này.
2. **Tên thư mục bị trùng:** SPEC dùng `tests/<test_id>/manifest.json` cho gói đề, nhưng `tests/` cũng là chỗ quen thuộc của pytest. Tôi đề xuất gói đề để ở `exams/<test_id>/` và pytest ở `tests/`. Nếu bạn muốn giữ `tests/` cho gói đề, tôi chuyển pytest sang `test_suite/`.
3. Các quyết định ở mục 14.1 chưa cần cho Giai đoạn 0. `[asr] model` trong config mẫu chỉ là giá trị giữ chỗ, sẽ hỏi lại ở Giai đoạn 2.
