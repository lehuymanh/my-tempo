@AGENTS.md

## Riêng cho Claude Code

- Skill `/them-bai-hoc` (`.claude/skills/them-bai-hoc/SKILL.md`) nạp sẵn `status`, dẫn tới `docs/agent/them-bai-hoc.md`.
- Hook `PostToolUse` (`.claude/settings.json`) chạy `node tools/content.mjs hook` sau `Write`/`Edit` trong `content/` (trừ `content/_inbox/`, `content/schema/`): đạt in `✔ build · N buổi · N từ · N bài · N câu · N lưu ý` (tối đa 3 lưu ý); đáp án `tai-lieu` khác khoá tệp gốc là lỗi (`▲ CHƯA đối chiếu`: tự so); lỗi thoát mã 2 (tối đa 20 lỗi + gợi ý `content/examples/`; bài mẫu phải 0 lỗi/0 lưu ý; bản sao eval có `.nhip-eval-copy` chạy hook bản sao đó).
- Tệp do `node tools/content.mjs` vừa tạo/sửa (`new`, `attach`, `answers`, `vocab`, `ipa`, `audio`, `image`): `Read` lại trước khi `Write`/`Edit`.
- Quyền `.claude/settings.json`: chặn `data/content.js`, `data/tu-dien-loi.js`, `du-lieu/**`; hỏi với `--ngoai-du-an`, `ipa`, `audio`, `image`, `dict --online`, `setup-ai --apply`.
- Chạy `node tools/content.mjs` và `npm` qua Bash (Git Bash), tránh PowerShell 5.1 làm hỏng dấu tiếng Việt UTF-8.
- MCP `nhip` và `toeic-speaking` (`.mcp.json`): `nhip` ở đây chỉ đọc: 3 tool đọc (`nhip_status`, `nhip_list_sessions`, `nhip_get_session`) được phép sẵn, `nhip_learner_insights` hỏi trước. Đọc tài liệu, thêm và sửa nội dung bằng lệnh `node tools/content.mjs`. Bản cài trên máy không có Node trên PATH thì MCP có đủ tool ghi: dùng các tool đó, hỏi quyền khi cần.
- `image --xem` ghép bảng ảnh `.tmp/xem-anh/<từ>.png` để mở bằng `Read`; xem trước giao diện qua `nhip-dev` (`.claude/launch.json`, cổng 5174).
