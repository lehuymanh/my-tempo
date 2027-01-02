# Quy tắc tool của swarm

Phạm vi khoá 3 lớp: frontmatter `.agents/agents/<tên>.md` (`tools`, `permissionMode`, `commandExecutionPolicy`), `OWNS` trong brief, `@coordinator` kiểm `git status --short` & `git diff --stat`. Lệnh ngoài danh sách hỏi `@coordinator`.

## Bảng quyền

| Quyền | coordinator | code | test | security | docs | ui | exec |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Đọc, tìm (`view_file`, `rg`) | có | có | có | có | có | có | có |
| Sửa tệp | `BO-NHO.md` | `OWNS` | `OWNS` | không | `OWNS` | không | format nhờ |
| Lệnh (`run_command`) | `git status/diff/log` | A + B | A | A (sandbox) | A | A + C | A + B |
| `/browser` | không | không | không | không | không | 127.0.0.1 | không |
| Board | brief, quyết | đăng | đăng | đăng | đăng | báo cáo | PASS/FAIL |
| `git commit` nhánh việc | không | có | có | không | có | không | không |
| MCP `nhip`, `toeic-speaking` | đọc | đọc | đọc | đọc | không | không | không |

**Danh sách A (chỉ đọc/kiểm):**
- `npm run check`, `npm run check -- --engine`, `npm test`, `npm run validate`, `npm run list`, `npm run status`
- `node --test` (`tools/test.mjs`, `tools/tests/*`), `node --check <tệp>`
- `node tools/evals/grade.mjs selftest|list|prompt *`
- `engine/.venv/Scripts/python.exe -m pytest|ruff check|ruff format --check` (`uv run --project engine ...`)
- `engine/.venv/Scripts/python.exe tools/ui-smoke.py*`, `engine/.venv/Scripts/python.exe tools/features-e2e.py*`, `engine/.venv/Scripts/python.exe tools/mo-dau-e2e.py*`
- `git status`, `git diff`, `git log`, `rg`

**Danh sách B (dựng):** `npm run build`, `node tools/content.mjs clean`, `uv run --project engine ruff format <OWNS>`.
**Danh sách C (UI):** `node tools/server.mjs --data .tmp/du-lieu --port <cổng>`, `node tools/serve.mjs`.

## Cấm mọi agent

- Tự `git push`, merge `main`, `git tag`, `gh pr merge`, `gh release`, `npm run package` khi chưa yêu cầu.
- Thêm dependency (`npm install`, `uv add`, `pip install`) khi chưa hỏi.
- Gọi mạng (`ipa`, `audio`, `image`, `dict --online`, `setup-ai --apply`, `curl`, `wget`).
- Đọc/ghi `du-lieu/` (dùng `.tmp/du-lieu`); xoá `content/_inbox/`, `tai-lieu/`.
- Sửa `data/content.js`, `.agents/**`, `.claude/**`, `.github/**`, `.mcp.json`.
- Ra ngoài gốc dự án; quét/gửi ra ngoài (`@security` chỉ thử trên `127.0.0.1`).

## Khi tool lỗi

- Lỗi lệnh: đăng nguyên văn, không đoán; `@coordinator` quyết thử lại hay hỏi người học.
- Hết quota: dừng hẳn, `@coordinator` báo người học, không tự chạy lại.
