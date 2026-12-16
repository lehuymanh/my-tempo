# Nói & Viết (bộ máy `engine/`)

Đọc khi việc liên quan tới Speaking, Writing: chấm bài làm, hoàn thiện đề Writing từ tệp gốc, đánh mốc video đề
Speaking, hoặc sửa mã `engine/`. Kiến trúc và lý do: `docs/ADR-006-gop-noi-viet.md`; kế hoạch hiện hành:
`docs/ke-hoach.md` (lịch sử gộp: `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`).

## Bộ máy chạy thế nào

- `engine/` là TOEIC Grader cũ (Python 3.12, FastAPI, faster-whisper, …): ngoại lệ dependency duy nhất của dự án
  (ADR-006). Phần Nhịp vẫn 0 dependency, script cổ điển.
- `tools/server.mjs` (mở bằng `Nhip.cmd`) chạy `serve --engine --exit-on-stdin-close` bằng Python của
  `engine/.venv` (cài một nhấp bằng `Cai-dat-Noi-Viet.cmd`), khoá mới mỗi lần, rồi chuyển tiếp `/api/sw/<x>` tới `/api/<x>` của bộ máy sau các kiểm tra Host,
  Origin, cookie, `X-Nhip` của Nhịp (`tools/lib/engine.mjs`). Trạng thái: `GET /api/sw-status` (tự dò `engine/.venv` qua `probe()` nếu mới cài xong mà chưa khởi động lại `Nhip.cmd`). Mở bằng
  `index.html` (`file://`) thì không có Nói & Viết.
- Dữ liệu (đề, bản ghi âm, bài làm, điểm) nằm ở `du-lieu/noi-viet/`. Như mọi thứ trong `du-lieu/`, agent không đọc,
  không ghi thẳng; xem và ghi điểm qua MCP `toeic-speaking`.
- Giao diện web cũ của TOEIC Grader (`uv run toeic-app serve` trong `engine/`) vẫn chạy, với dữ liệu riêng của nó,
  cho tới khi màn mới trong Nhịp xong (G9).

## Việc cho agent

| Việc | Cách |
| --- | --- |
| Chấm bài làm Speaking | Người học bấm "Chấm tự động" ở trang xem lại (ứng dụng tự chạy `claude -p`); hoặc trong Claude Code ở gốc repo: prompt `/mcp__toeic-speaking__grade_session` (bỏ trống mã thì chấm bài mới nhất đã phân tích) |
| Chấm bài làm Writing | `/mcp__toeic-speaking__grade_writing` |
| Chấm từ lời nhắn người học dán (nút "Sao chép lời nhắn"; Claude Desktop không tự mở prompt) | Gọi tool `get_grading_guide(kind, session_id)` đầu tiên (`kind`: `speaking` hoặc `writing`): nó trả đúng văn bản prompt `grade_session` / `grade_writing`, cũng là văn bản lượt "Chấm tự động" gửi Claude Code. Dòng cuối ghi các câu đã chấm: giữ chúng, chỉ chấm phần còn lại |
| Hoàn thiện đề Writing từ tệp gốc | `/mcp__toeic-speaking__fill_writing_exam` |
| Đánh mốc thời gian, ghi chữ đề cho video đề Speaking | `/mcp__toeic-speaking__mark_video_exam` |

Tool của `toeic-speaking` (21): chấm Speaking `list_sessions`, `get_session_overview`, `get_item_evidence`,
`get_rubric`, `get_grading_guide`, `submit_item_grade`, `submit_session_summary`, `get_learner_history`; Writing
`list_writing_sessions`, `get_writing_test`, `submit_writing_grade`, `submit_writing_summary`, `list_writing_exams`,
`get_writing_sources`, `save_writing_exam`; đề video `list_video_exams`, `get_video_exam_draft`, `get_video_frame`,
`save_exam_texts`, `suggest_video_marks`, `save_video_marks`. Thêm hay bớt tool thì sửa cả danh sách này và
`engine/tests/test_mcp_server.py`.

Mỗi prompt mang sẵn đủ quy trình; làm đúng theo nó. `toeic-speaking` khai trong `.mcp.json`
(`uv run --project engine --no-sync toeic-mcp`, dữ liệu `du-lieu/noi-viet/`), cần `uv` và `engine/.venv`
(`cd engine; uv sync`). Người học chạy Nhịp bằng `node tools/server.mjs --data <thư-mục>` khác thì MCP không thấy
cùng dữ liệu: báo lại, đừng đoán đường dẫn.

Khi chấm:
- Điểm chỉ ghi qua các tool `submit_*` của MCP, không sửa SQLite. Tool từ chối điểm sai quy định: sửa đúng trường
  được báo.
- Không bịa điểm hay nhận xét ngoài bằng chứng (`get_item_evidence`); thiếu bằng chứng thì nói rõ.
- Bản ghi âm không rời máy: MCP chỉ đưa bằng chứng (lời nhận dạng, số đo, ảnh đề), không đưa tệp âm thanh. Không
  gửi âm thanh, video hay bài làm của người học đi đâu.
- Đề Speaking từ YouTube: chỉ người học tự dán link trong trang Thêm đề (`#/sw`). Agent không gọi
  `/videos/import-youtube`, không chạy `yt-dlp`, không bấm Cài/Cập nhật trình tải YouTube thay người học.
- Nhận xét bằng tiếng Việt (mặc định `feedback_language: vi`).
- Không hỏi được (`claude -p`, agent con): chỉ chấm bài người học đã chỉ định, ghi câu hỏi vào báo cáo.

## Sửa mã `engine/`

- Thời gian thi theo đúng ETS. Nguồn duy nhất: `engine/src/toeic_grader/exams/timings.py`, dùng cho cả máy chủ lẫn
  giao diện; không chép số giây sang chỗ khác. Màn thi không có hoạt ảnh, giống máy thi thật.
- Chế độ bộ máy: không nới kiểm tra khoá `X-Engine-Key`, `Origin`, `Host` trong
  `engine/src/toeic_grader/web/security.py`. Khoá chỉ đi qua biến môi trường `TOEIC_ENGINE_KEY`, không vào dòng lệnh
  hay log. Phía Node không chuyển cookie, Origin, Referer sang bộ máy.
- Chấm qua Claude Code (`engine/src/toeic_grader/grading/claude_code.py`) giữ nguyên các cờ của
  `claude -p --strict-mcp-config --allowedTools … --permission-mode dontAsk --no-session-persistence --setting-sources project`
  (`--allowedTools` chỉ gồm tool của ứng dụng) và bỏ `ANTHROPIC_API_KEY` khỏi môi trường.
- Không ghi lời làm bài vào log; không lưu khoá API dạng chữ thường.
- Thêm thư viện Python: hỏi trước; không thành phần GPL, LGPL, NC; ghi vào `engine/LICENSES.md`.
- Mã ở `engine/src/toeic_grader/`, test ở `engine/tests/` (e2e trong `engine/tests/e2e/` cần Chromium, đặt
  `TOEIC_E2E_CHROMIUM`), đặc tả của Grader ở `engine/docs/SPEC.md`, kế hoạch cũ ở `engine/docs/luu-tru/`.

Kiểm tra trước khi báo xong:
- `npm run check` tự chạy pytest của engine khi `engine/` có thay đổi chưa commit (khoảng 5–6 phút); ép chạy:
  `npm run check -- --engine`. Chưa cài `engine/.venv` thì bước này được bỏ qua, có ghi ở dòng cuối.
- Chạy riêng trong `engine/`: `uv run pytest` (thêm `-k <tên>` cho một nhóm), `uv run ruff check`.
- Máy cài Nói & Viết bằng `Cai-dat-Noi-Viet.cmd` (`uv sync --no-dev`) chưa có pytest, ruff: `npm run check -- --engine` tự chạy
  `uv sync --locked --inexact --group dev` (giữ yt-dlp; lần đầu cần mạng), hoặc tự chạy lệnh đó trong `engine/`.
- Trình cài tải `uv` bản ghim `0.12.20` và kiểm SHA-256 (`Cai-dat-Noi-Viet.cmd`, `tools/mac/cai-noi-viet.sh`); đổi phiên bản thì
  sửa cả hai tệp, lấy SHA-256 từ tệp `.sha256` của bản phát hành và đối chiếu với API GitHub (`digest` của tệp).
