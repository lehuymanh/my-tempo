# Changelog

## 0.2.0 – Giai đoạn 1: thi và ghi âm (24/11/2026)

### Thêm
- Giao diện web HTML/JS thuần: trang chủ, kiểm tra mic, thi gói đề, thi video, đánh dấu mốc, xem lại.
- Ghi âm qua AudioWorklet ở 16 kHz mono; file dài đúng thời gian trả lời (cắt theo số mẫu); mic tắt
  ngoài cửa sổ trả lời; tiếng bíp tạo bằng Web Audio.
- Ghi thêm `grace_s` giây (mặc định 2) sau khi hết giờ vào file riêng; cờ `overrun` kèm số giây nói
  quá giờ (ước lượng theo năng lượng).
- Chế độ video: chỉ phát các đoạn đề, bỏ qua trả lời mẫu và phần chữa bài; xem lại chúng sau khi nộp
  bài. Định dạng `<video>.timing.json` mở rộng SPEC 6.2 (`play`, `sample_answer`, `teacher_review`).
- Đọc câu hỏi bằng giọng en-US của hệ điều hành khi đề không có file mp3.
- Lệnh `serve`, `validate-test`, `session-info`; `init` chép đề mẫu `mock-001` (tự soạn).
- Schema `manifest.schema.json`, `timing.schema.json`; migration `0002_recording.sql`.
- Server FastAPI chỉ nghe 127.0.0.1, kiểm tra `Host` và `Origin`; nút xóa bài.
- Test unit, API và e2e (Chromium + mic giả) cho cả chế độ gói đề lẫn video.

### Sửa sau lần chạy đầu tiên trên Windows (24/11/2026)
- CLI (`toeic-app`, `toeic-mcp`, `toeic-grade`) bị lỗi `UnicodeEncodeError` khi output đi qua pipe hay
  file, vì Windows dùng bảng mã cp1252. Nay stdout/stderr luôn là UTF-8.
- Màn hình "Đánh dấu mốc":
  - Phân biệt bắt đầu/kết thúc theo phím Shift chứ không theo chữ hoa/thường. Trước đây bật Caps Lock
    thì `A`/`Shift+A` (và `T`) bị đảo ngược.
  - Nhận `ư`/`ơ` thay cho `[`/`]` (bộ gõ Telex của Unikey/EVKey đổi hai phím này), và báo khi bộ gõ
    tiếng Việt đang bật.
  - Phím tắt vẫn chạy khi focus đang ở ô tích (trước đây bị bỏ qua cho tới khi bấm ra chỗ khác).
- Phiên bản trong `pyproject.toml` và `__version__` nâng lên 0.2.0 cho khớp changelog.
- Thêm test: CLI chạy được khi output không phải UTF-8; phím tắt màn hình đánh dấu mốc với Caps Lock và
  bộ gõ tiếng Việt.

### Hoàn thiện giao diện (24/11/2026)
- Giữ phong cách cũ (nền trắng ngà, xanh dương làm màu chính, đỏ = đang ghi, vàng đất = chuẩn bị), làm rõ
  thứ bậc chữ, thêm trạng thái hover/focus cho mọi nút, màu bôi đen chữ và vòng focus theo bảng màu.
- Trang chủ: danh sách đề và bài đã làm co giãn được trên điện thoại; bài đã làm hiện ngày giờ, chip
  trạng thái và mã bài; bỏ lồng `<a><button>` (mỗi nút một điểm dừng Tab).
- Màn hình thi: cả thanh trạng thái đổi màu khi "Chuẩn bị"/"Trả lời"; đèn mic thành viên đỏ nhấp nháy
  khi đang ghi; màn hình bắt đầu ghi rõ luật thi.
- Kiểm tra mic: chia 3 bước; kiểm tra xong luôn có nút đi tiếp (trước đây mở từ trang chủ thì không có).
- Xem lại: phần tóm tắt (số câu đã ghi, thời gian trả lời, số câu nói quá giờ); trình phát hiện thời
  lượng (trước đây `0:00 / 0:00`); phần ghi thêm sau giờ chỉ hiện ở câu bị nói quá giờ.
- Đánh dấu mốc: đồng hồ lớn dưới video, 11 nút chọn câu trên một hàng, nhắc tắt bộ gõ tiếng Việt.
- Số thập phân dùng dấu phẩy (`45,0 s`); thêm thuộc tính hỗ trợ trình đọc màn hình (`aria-live`, tab).

### Thay đổi so với SPEC / kế hoạch
- JSON schema nằm trong package (`src/toeic_grader/schemas/`) thay vì `schemas/` ở gốc repo, để app
  đọc được khi cài đặt. Đề mẫu nằm ở `src/toeic_grader/sample_exams/` và được `init` chép vào thư mục đề.
- Đề có thời gian khác chuẩn được đánh dấu bằng trường `"custom_timing": true` trong file đề, thay cho
  cờ `--allow-custom-timing`.
- Dùng `httpx2` thay `httpx` cho test (Starlette 1.10 khuyến nghị).

## 0.1.0 – Giai đoạn 0: khung dự án (24/11/2026)

### Thêm
- Project `uv` (Python 3.12), package `src/toeic_grader`, cấu hình `ruff` và `pytest`.
- Ba entry point: `toeic-app` (lệnh `init`, `config show`, `--version`), `toeic-mcp` và `toeic-grade` (stub).
- `config.toml` validate bằng pydantic: từ chối host khác `127.0.0.1`, từ chối key lạ (kể cả `api_key`), giới hạn tối đa 3 request song song.
- SQLite với migration đánh số và `PRAGMA user_version`; lược đồ `0001_initial.sql` gồm learners, sessions, items, item_grades, session_summaries, api_usage, real_scores; xóa session thì xóa cascade.
- `LICENSES.md`, `config.example.toml`, 27 test.
- Thư mục gói đề là `exams/` (đổi từ `tests/` trong SPEC để không trùng thư mục pytest; đã được duyệt).
