# Nói & Viết (bộ máy `engine/`)

Đọc khi làm Speaking, Writing (chấm bài, hoàn thiện đề, đánh mốc video) hoặc sửa `engine/`. Kiến trúc: `docs/ADR-006-gop-noi-viet.md`; kế hoạch: `docs/ke-hoach.md`.

## Bộ máy & TTS

- `engine/` (Python 3.12, FastAPI, faster-whisper, …) là ngoại lệ dependency duy nhất (ADR-006); phần Nhịp giữ 0 dependency, script cổ điển.
- `tools/server.mjs` (`Nhip.cmd`) khởi chạy `serve --engine --exit-on-stdin-close` bằng `engine/.venv` (cài qua `Cai-dat-Noi-Viet.cmd`), chuyển tiếp `/api/sw/<x>` tới `/api/<x>` sau kiểm tra Host, Origin, cookie, `X-Nhip` (`tools/lib/engine.mjs`). Trạng thái: `GET /api/sw-status` (tự dò `engine/.venv` qua `probe()`). Khởi động lại: `POST /api/sw-restart` (`409` khi bộ máy đang bận). Mở `file://` thì không có Nói & Viết.
- **TTS offline** (`engine/src/toeic_grader/tts/`: `kokoro.py`, `phonemize.py`): Kokoro-82M ONNX, mặc định `q8f16` (có `fp16`, `int8`), 6 route `/api/tts*` (status, warmup, download, download/cancel, `DELETE model`; qua Nhịp: `/api/sw/tts*`). Phát âm một từ: `POST /api/pronunciation/check-word`.
- **Phụ đề Chép chính tả** (`exams/subtitles.py`, `web/routes/dictation.py`): `POST /api/dictation/youtube-subtitles` dùng `yt-dlp` chỉ lấy phụ đề (`skip_download=True`, không video/cookie; host allowlist, ≤ 8 MB; `400` host lạ, `404` thiếu track `en`, `422` trường thừa, `503` thiếu `yt-dlp`). `POST /api/dictation/extract-subtitles` (`mode`, `quality`): phụ đề nhúng qua PyAV, không có thì Whisper offline. Whisper: `GET /api/asr`, `POST /api/asr/model` (ghi `config.toml`), `POST /api/asr/download`; `503` khi thiếu và mất mạng, `409` khi bận.
- Dữ liệu ở `du-lieu/noi-viet/`; agent không đọc/ghi thẳng, chỉ qua MCP `toeic-speaking`.

## Việc cho agent

| Việc | Cách |
| --- | --- |
| Chấm Speaking / Writing | Bấm "Chấm tự động" ở trang xem lại (`claude -p`) hoặc `/mcp__toeic-speaking__grade_session`, `/mcp__toeic-speaking__grade_writing` |
| Chấm từ lời nhắn người học dán | Gọi `get_grading_guide(kind, session_id)` đầu tiên (`speaking`/`writing`); giữ nguyên các câu đã chấm ở dòng cuối, chỉ chấm phần còn lại |
| Hoàn thiện đề Writing / Đánh mốc video Speaking | `/mcp__toeic-speaking__fill_writing_exam`, `/mcp__toeic-speaking__mark_video_exam` |

Tool `toeic-speaking` (21): Speaking `list_sessions`, `get_session_overview`, `get_item_evidence`, `get_rubric`, `get_grading_guide`, `submit_item_grade`, `submit_session_summary`, `get_learner_history`; Writing `list_writing_sessions`, `get_writing_test`, `submit_writing_grade`, `submit_writing_summary`, `list_writing_exams`, `get_writing_sources`, `save_writing_exam`; video `list_video_exams`, `get_video_exam_draft`, `get_video_frame`, `save_exam_texts`, `suggest_video_marks`, `save_video_marks`. Đổi tool: sửa cả đây và `engine/tests/test_mcp_server.py`.

`toeic-speaking` khai ở `.mcp.json` (`uv run --project engine --no-sync toeic-mcp`). Chạy `tools/server.mjs --data <thư-mục>` khác thì báo lại, không đoán đường dẫn.

Khi chấm:
- Chỉ ghi điểm qua `submit_*`, không sửa SQLite; sai quy định thì sửa đúng trường được báo.
- Mỗi lỗi (`issues`): `quote` có thật trong lời chép/bài viết (bỏ qua hoa thường, dấu câu, khoảng trắng), lỗi nhịp thì `""` + `timestamp_s`; bị từ chối: sửa đúng chỗ nêu.
- Không bịa điểm/nhận xét ngoài `get_item_evidence`; thiếu bằng chứng thì nói rõ; tiếng Việt (`feedback_language: vi`).
- Âm thanh, video, bài làm không rời máy. Đề YouTube và phụ đề Chép chính tả chỉ do người học kích hoạt trong ứng dụng; agent không gọi `/videos/import-youtube`, `/dictation/youtube-subtitles`, không chạy `yt-dlp`, không bấm Cài/Cập nhật trình tải. Không hỏi được: chỉ chấm bài được chỉ định, ghi câu hỏi vào báo cáo.

## Sửa mã `engine/`

- Thời gian thi theo ETS, nguồn duy nhất ở `engine/src/toeic_grader/exams/timings.py`; màn thi giữ tĩnh hoàn toàn.
- Speaking video ngắn: `auto_marks.py` nhận cửa sổ trả lời ngắn (`≥ max(5, 0.3·resp_s)`), `auto_apply.py` tránh chồng `sample_answer`; giao diện (`sw-speaking-practice.js`) đếm bù đủ ETS, mặc định tắt tiếng pha đọc/chuẩn bị/trả lời.
- Tự đánh mốc (`auto_marks.py`): thử từng nhóm bíp, khớp ba kiểu video (`STYLES`); bíp chuẩn bị 3 s cần ≥ 5/6 câu (`LATE_PREP_*`). Chưa đủ thì nghe lời dẫn (`spoken_cues.py`); còn ngờ thì vào `unsure`, không lưu. Test: `test_chia_doan.py`.
- Khởi động bộ máy đưa lại hàng đợi các câu chưa phân tích (`AnalysisQueue.resume_stranded`); thiếu mô hình nghe thì chúng `failed` ("Phân tích bị gián đoạn…"). Phiên mới chép tranh vào `media/` (`SessionStore.media_path`), MCP và chấm bằng API lấy ảnh ở đó trước. `POST /api/sessions/{id}/finish-recorded` nộp phần đã ghi.
- API chia theo miền ở `web/routes/*.py`; không thêm route vào `web/api.py`.
- Không nới kiểm tra `X-Engine-Key`, `Origin`, `Host` trong `web/security.py`. Khoá đi qua biến môi trường `TOEIC_ENGINE_KEY`, không vào CLI/log; Node không chuyển cookie, Origin, Referer sang bộ máy.
- Chấm qua Claude Code (`grading/claude_code.py`) giữ nguyên các cờ `claude -p --strict-mcp-config --allowedTools … --permission-mode dontAsk --no-session-persistence --setting-sources project` và bỏ `ANTHROPIC_API_KEY` khỏi môi trường.
- Không ghi lời làm bài vào log hay lưu khoá API chữ thường. Thêm thư viện Python: hỏi trước, cấm GPL/LGPL/NC, ghi `engine/LICENSES.md`.
- Mã ở `engine/src/toeic_grader/`, test ở `engine/tests/` (e2e cần `TOEIC_E2E_CHROMIUM`); đặc tả `engine/docs/SPEC.md`.

Kiểm tra:
- Lặp nhanh: `uv run pytest -k <tên>`, `uv run ruff check` trong `engine/`. Cuối tác vụ: `npm run check -- --engine` (nếu cài qua `Cai-dat-Noi-Viet.cmd`, lệnh tự chạy `uv sync --locked --inexact --group dev`).
- `uv` ghim `0.12.20` kèm SHA-256 ở `Cai-dat-Noi-Viet.cmd` và `tools/mac/cai-noi-viet.sh`; nâng bản phải sửa cả hai và đối chiếu digest GitHub.
