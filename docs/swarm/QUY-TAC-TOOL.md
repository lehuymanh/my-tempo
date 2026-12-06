# Quy tắc tool của swarm

Mỗi agent chỉ dùng tool và lệnh trong phạm vi của nó (luật 2 ở `docs/swarm/SPEC.md`). Có ba lớp khoá:
1. Frontmatter của `.agents/agents/<tên>.md`: `tools`, `permissionMode`, `commandExecutionPolicy`.
2. `OWNS` trong brief.
3. `@coordinator` kiểm `git diff --stat` của từng working copy.

Cần tool hay lệnh ngoài danh sách thì hỏi `@coordinator`; `@coordinator` hỏi người học.

## Bảng quyền

| Quyền | coordinator | code | test | security | docs | ui | exec |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Đọc tệp, tìm (`view_file`, `rg` qua `run_command`) | có | có | có | có | có | có | có |
| Sửa tệp | chỉ `docs/swarm/BO-NHO.md` | trong `OWNS` | test trong `OWNS` | không | tài liệu trong `OWNS` | không | không (trừ format theo lời nhờ) |
| Chạy lệnh (`run_command`) | `git status`, `git diff` | danh sách A + B | danh sách A | danh sách A (sandbox) | danh sách A | danh sách A + C | danh sách A + B |
| Trình duyệt (`/browser`) | không | không | không | không | không | có (127.0.0.1) | không |
| Board | đăng brief, quyết | đăng | đăng | đăng | đăng | đăng ảnh | đăng PASS/FAIL |
| `git commit` trên nhánh làm việc hoặc working copy | không | có | có | không | có | không | không |
| MCP `nhip`, `toeic-speaking` | chỉ các tool đọc | chỉ các tool đọc | chỉ các tool đọc | chỉ các tool đọc | không | không | không |

**Danh sách A (kiểm tra, chỉ đọc):**
- `npm run check`, `npm test`, `npm run validate`, `npm run list`, `npm run status`;
- `node --test <tệp>`, `node --check <tệp>`;
- `cd engine; uv run pytest [-k <tên>] [<tệp>]`, `cd engine; uv run ruff check`, `cd engine; uv run ruff format --check`;
- `git status`, `git diff`, `git log`, `rg`.

**Danh sách B (dựng):**
- `npm run build`;
- `node tools/content.mjs clean`;
- `cd engine; uv run ruff format <tệp trong OWNS>`.

**Danh sách C (giao diện):**
- `node tools/server.mjs --data .tmp/du-lieu --port <cổng>`;
- `node tools/serve.mjs`.

## Cấm mọi agent

- `git push`, merge vào `main`, `git tag`, `gh pr merge`, `gh release`, `npm run package`, đóng gói hay phát hành nói
  chung (luật 5: người học quyết deploy).
- Thêm thư viện: `npm install`, `uv add`, `pip install` (AGENTS.md: không dependency mới khi chưa hỏi).
- Các lệnh gọi mạng: `node tools/content.mjs ipa|audio|image`, `dict --online`, `setup-ai --apply`, tải tệp từ Internet.
- Đọc hay ghi `du-lieu/` (dữ liệu học thật); chỉ dùng `.tmp/du-lieu`. Xoá tệp của người học trong `content/_inbox/`,
  `tai-lieu/`.
- Sửa `data/content.js` (tự sinh), `.agents/**`, `.claude/**`, `.github/**`, `.mcp.json` (chỉ người học sửa).
- Làm việc ngoài thư mục gốc dự án hiện tại (hoặc ngoài repo thử nghiệm khi chạy task mẫu).
- Quét, tấn công hay gửi dữ liệu tới máy khác. `@security` chỉ tái hiện trên 127.0.0.1.

## Khi tool lỗi

- Tool hay lệnh không chạy được: đăng nguyên văn lỗi, không đoán. `@coordinator` quyết thử lại, đổi người hay hỏi
  người học.
- Hết quota: thành viên dừng hẳn (PDF §IV-E). `@coordinator` báo người học, không tự chạy lại.
