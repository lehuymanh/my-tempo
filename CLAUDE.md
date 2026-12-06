@AGENTS.md

## Riêng cho Claude Code

- Skill `/them-bai-hoc` (`.claude/skills/them-bai-hoc/SKILL.md`) nạp sẵn kết quả `node tools/content.mjs status` rồi dẫn tới `docs/agent/them-bai-hoc.md`.
- Hook `PostToolUse` (`.claude/settings.json`) chạy `node tools/content.mjs hook` sau mỗi lần Write/Edit; chỉ làm việc với tệp trong `content/` (bỏ qua `content/_inbox/` và `content/schema/`). Build đạt: một dòng ngữ cảnh `✔ build · N buổi · N từ · N bài · N câu · N lưu ý` kèm tối đa 3 lưu ý. Có lỗi: mã 2 kèm tối đa 20 lỗi theo tệp và mẫu gần nhất trong `content/examples/`; sửa đúng các lỗi đó rồi làm tiếp. Sửa tệp trong `content/examples/` thì mẫu phải 0 lỗi và 0 lưu ý. Tệp trong `content/` của một bản sao eval (có tệp `.nhip-eval-copy` do `tools/evals/grade.mjs setup` ghi, và `tools/content.mjs`, `tools/lib/*.mjs` giống hệt dự án này): hook chạy `tools/content.mjs hook` của bản sao đó với biến môi trường tối thiểu. Thư mục khác chỉ có dạng dự án thì bị bỏ qua, kèm một dòng ghi chú trên stderr.
- Tệp vừa được `node tools/content.mjs` tạo hoặc sửa (`new`, `attach`, `answers`, `vocab`, `ipa`, `audio`, `image`): Read lại trước khi Write/Edit, vì công cụ từ chối sửa tệp chưa đọc hoặc đã đổi sau lần đọc.
- `Edit`/`Write` trên `data/content.js`, `data/tu-dien-loi.js` và `Read`/`Edit`/`Write` trên `du-lieu/**` bị chặn trong quyền (deny). `data/content.js` chỉ sinh bằng `npm run build`.
- Chạy `node tools/content.mjs` và `npm` bằng công cụ Bash (Git Bash): PowerShell 5.1 làm hỏng dấu tiếng Việt khi in ra. Các lệnh này (kể cả `node tools/content.mjs clean` xoá `.tmp/`) được phép sẵn trong `.claude/settings.json`, cho cả Bash lẫn PowerShell. Lệnh có `--ngoai-du-an` (đọc tệp ngoài dự án), bốn lệnh gọi mạng `ipa`, `audio`, `image`, `dict --online` và `setup-ai --apply` (sửa cấu hình Claude Desktop, Codex) luôn hỏi người học (quy tắc `ask`).
- Máy chủ MCP `nhip` (`.mcp.json` → `node tools/mcp-server.mjs`) và `toeic-speaking` bật sẵn qua `enabledMcpjsonServers` trong `.claude/settings.json`; ba công cụ chỉ đọc của `nhip` (`nhip_status`, `nhip_list_sessions`, `nhip_get_session`) được phép sẵn; công cụ ghi hỏi trước. Trong Claude Code, dùng lệnh CLI như quy trình vẫn được (hook kiểm tra sau mỗi lần sửa tệp).
- `image --xem` ghép bảng ảnh `.tmp/xem-anh/<từ>.png`: dùng Read để xem ảnh rồi chọn số khớp nghĩa.
- Xem trước giao diện: cấu hình `nhip-dev` trong `.claude/launch.json` (máy chủ tắt cache, cổng 5174).
- Trả lời người học bằng tiếng Việt.
