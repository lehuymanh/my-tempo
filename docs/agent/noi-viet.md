# Nói & Viết (bộ máy `engine/`)

Đọc khi làm việc với Speaking, Writing (chấm bài, hoàn thiện đề Writing, đánh mốc video đề Speaking) hoặc sửa `engine/`. Kiến trúc: `docs/ADR-006-gop-noi-viet.md`; kế hoạch hiện hành: `docs/ke-hoach.md`.

## Bộ máy & TTS

- `engine/` (Python 3.12, FastAPI, faster-whisper, …) là ngoại lệ dependency duy nhất (ADR-006); phần Nhịp giữ 0 dependency, script cổ điển.
- `tools/server.mjs` (`Nhip.cmd`) khởi chạy `serve --engine --exit-on-stdin-close` bằng `engine/.venv` (cài qua `Cai-dat-Noi-Viet.cmd`), chuyển tiếp `/api/sw/<x>` tới `/api/<x>` sau kiểm tra Host, Origin, cookie, `X-Nhip` (`tools/lib/engine.mjs`). Trạng thái: `GET /api/sw-status` (tự dò `engine/.venv` qua `probe()`). Khởi động lại bộ máy từ giao diện: `POST /api/sw-restart` (đủ kiểm tra ghi; trả `409` khi bộ máy đang phân tích/chấm hoặc đang tải YouTube/xoá dữ liệu). Mở `file://` thì không có Nói & Viết.
- **TTS offline** (`engine/src/toeic_grader/tts/`: `kokoro.py`, `phonemize.py`): dùng Kokoro-82M ONNX, mặc định biến thể `fp16` (có `int8`), 6 route `GET /api/tts/status`, `POST /api/tts`, `POST /api/tts/warmup`, `POST /api/tts/download`, `POST /api/tts/download/cancel`, `DELETE /api/tts/model` (Nhịp chuyển tiếp qua `/api/sw/tts*`). Tập phát âm một từ: `POST /api/pronunciation/check-word`.
- **Phụ đề Chép chính tả** (`exams/subtitles.py`, `web/routes/dictation.py`): `POST /api/dictation/youtube-subtitles` dùng `yt-dlp` chỉ lấy phụ đề (`skip_download=True`, không tải video/cookie; host allowlist, ≤ 8 MB; `400` host lạ, `404` thiếu track `en`, `422` trường thừa, `503` thiếu `yt-dlp`). `POST /api/dictation/extract-subtitles` (`mode`, `quality`): phụ đề nhúng qua PyAV, không có thì Whisper offline. `GET /api/asr`: mô hình Whisper đã có trên máy chưa, đang tải tới đâu; chưa có và mất mạng thì `503` kèm lời dặn (`ModelUnavailable`).
- Dữ liệu nằm ở `du-lieu/noi-viet/`. Agent không đọc/ghi thẳng `du-lieu/`; mọi thao tác qua MCP `toeic-speaking`.

## Việc cho agent

| Việc | Cách |
| --- | --- |
| Chấm Speaking / Writing | Bấm "Chấm tự động" ở trang xem lại (`claude -p`), hoặc `/mcp__toeic-speaking__grade_session`, `/mcp__toeic-speaking__grade_writing` |
| Chấm từ lời nhắn người học dán | Gọi `get_grading_guide(kind, session_id)` đầu tiên (`speaking`/`writing`); giữ nguyên các câu đã chấm ở dòng cuối, chỉ chấm phần còn lại |
| Hoàn thiện đề Writing / Đánh mốc video Speaking | `/mcp__toeic-speaking__fill_writing_exam`, `/mcp__toeic-speaking__mark_video_exam` |

Tool `toeic-speaking` (21): Speaking `list_sessions`, `get_session_overview`, `get_item_evidence`, `get_rubric`, `get_grading_guide`, `submit_item_grade`, `submit_session_summary`, `get_learner_history`; Writing `list_writing_sessions`, `get_writing_test`, `submit_writing_grade`, `submit_writing_summary`, `list_writing_exams`, `get_writing_sources`, `save_writing_exam`; video `list_video_exams`, `get_video_exam_draft`, `get_video_frame`, `save_exam_texts`, `suggest_video_marks`, `save_video_marks`. Đổi tool thì sửa cả danh sách này và `engine/tests/test_mcp_server.py`.

`toeic-speaking` khai trong `.mcp.json` (`uv run --project engine --no-sync toeic-mcp`, đọc `du-lieu/noi-viet/`). Nếu người học chạy `node tools/server.mjs --data <thư-mục>` khác thì báo lại, không đoán đường dẫn.

Khi chấm:
- Chỉ ghi điểm qua `submit_*`, không sửa SQLite; sai quy định thì sửa đúng trường được báo.
- Mỗi lỗi (`issues`) phải trỏ vào lời thật: `quote` là chữ có trong lời chép (Nói) hoặc bài viết (Viết), không phân biệt hoa thường, dấu câu, nháy cong, khoảng trắng; `…` cho phép bỏ quãng giữa; lỗi về nhịp hay âm không có chữ để trích thì để `quote` là `""` kèm `timestamp_s` (nằm trong độ dài bản ghi). Lời từ chối nói rõ quote nào, câu nào, sửa sao (và gợi ý chữ gần nhất); chỉ sửa đúng chỗ đó rồi nộp lại.
- Không bịa điểm/nhận xét ngoài `get_item_evidence`; thiếu bằng chứng thì nói rõ; mặc định tiếng Việt (`feedback_language: vi`).
- Âm thanh, video, bài làm không rời máy. Đề Speaking YouTube và phụ đề Chép chính tả chỉ do người học kích hoạt trong ứng dụng (`#/sw`, `#/dictation/new`); agent không gọi `/videos/import-youtube`, `/dictation/youtube-subtitles`, không chạy `yt-dlp`, không bấm Cài/Cập nhật trình tải YouTube. Không hỏi được: chỉ chấm bài được chỉ định, ghi câu hỏi vào báo cáo.

## Sửa mã `engine/`

- Thời gian thi theo ETS, nguồn duy nhất ở `engine/src/toeic_grader/exams/timings.py`; màn thi giữ tĩnh hoàn toàn.
- Speaking video ngắn: `auto_marks.py` nhận cửa sổ trả lời ngắn (`≥ max(5, 0.3·resp_s)`), `auto_apply.py` tránh chồng `sample_answer`; giao diện (`sw-speaking-practice.js`) đếm bù đủ ETS, mặc định tắt tiếng pha đọc/chuẩn bị/trả lời.
- API chia theo miền trong `web/routes/*.py`; `web/api.py` chỉ gom lại để tương thích import, không thêm route vào đó.
- Không nới kiểm tra `X-Engine-Key`, `Origin`, `Host` trong `engine/src/toeic_grader/web/security.py`. Khoá đi qua biến môi trường `TOEIC_ENGINE_KEY`, không vào CLI/log; Node không chuyển cookie, Origin, Referer sang bộ máy.
- Chấm qua Claude Code (`engine/src/toeic_grader/grading/claude_code.py`) giữ nguyên các cờ `claude -p --strict-mcp-config --allowedTools … --permission-mode dontAsk --no-session-persistence --setting-sources project` và bỏ `ANTHROPIC_API_KEY` khỏi môi trường.
- Không ghi lời làm bài vào log hay lưu khoá API dạng chữ thường. Thêm thư viện Python: hỏi trước, cấm GPL/LGPL/NC, ghi vào `engine/LICENSES.md`.
- Mã ở `engine/src/toeic_grader/`, test ở `engine/tests/` (e2e cần Chromium qua `TOEIC_E2E_CHROMIUM`); đặc tả `engine/docs/SPEC.md`, kế hoạch cũ `engine/docs/luu-tru/`.

Kiểm tra:
- Lặp nhanh: `uv run pytest -k <tên>`, `uv run ruff check` trong `engine/`. Cuối tác vụ: `npm run check -- --engine` (nếu cài qua `Cai-dat-Noi-Viet.cmd`, lệnh tự chạy `uv sync --locked --inexact --group dev`).
- `uv` ghim bản `0.12.20` kèm SHA-256 ở `Cai-dat-Noi-Viet.cmd` và `tools/mac/cai-noi-viet.sh`; nâng bản phải sửa cả hai tệp và đối chiếu digest phát hành GitHub.
