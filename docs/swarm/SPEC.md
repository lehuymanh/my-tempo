# Spec swarm cho Nhịp TOEIC

Cấu hình agent: `.agents/agents/<tên>.md`. Quy tắc tool: `docs/swarm/QUY-TAC-TOOL.md`.

## 1. Ba tầng vai trò

| Tầng | Thành viên | SL | Vai trò |
| --- | --- | --- | --- |
| 1 Orchestrator | `@coordinator` | 1 | Cầm spec, chia lane, viết brief, quyết, tổng hợp, ký duyệt. Không sửa mã |
| 2 Sub-agent | `@code`, `@test`, `@security`, `@docs`, `@ui` | ≤ 5 | Mỗi agent một mảng độc lập (mục 2) |
| 3 Executor | `@exec-1` … `@exec-N` | 1–3 | Lint, format, test, kiểm chéo `[done]`, tóm tắt log. Không sửa mã |

Mọi `[done]` của sub-agent phải được một `@exec-N` chạy lại lệnh kiểm tra độc lập trước khi `@coordinator` duyệt.

## 2. Năm sub-agent và lane

| Agent | `OWNS` (được sửa) | Không đụng | Xong khi |
| --- | --- | --- | --- |
| `@code` | Mã trong brief (`js/**`, `css/**`, `index.html`, `tools/*.mjs`, `tools/lib/**`, `engine/src/**`) | test, tài liệu, `.agents/**` | Lệnh brief thoát 0 & `@exec` `PASS` |
| `@test` | `tools/test.mjs`, `tools/tests/**`, `engine/tests/**` | mã sản phẩm | Test đỏ trước, xanh sau sửa; giữ assertion |
| `@security` | không (chỉ đọc) | mọi tệp | Có tệp:dòng, tái hiện cục bộ, đề xuất vá; xác minh lại |
| `@docs` | `docs/**`, `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `huong-dan.html`, `AGENTS.md`, `engine/README.md`, `engine/CHANGELOG.md` | mã, test | Khớp diff, NFC, Harness + `spec.test.mjs` qua |
| `@ui` | không (chỉ đọc) | mã (báo `@code`) | Kiểm đa màn hình PC (960/1366/1920/2560/Ultrawide/4K + DPI/Zoom, sáng/tối; không test điện thoại); lỗi kèm ảnh |

Không đụng `content/sessions/**`, `content/_inbox/**`, `tai-lieu/**` (trừ khi giao theo `docs/agent/them-bai-hoc.md`) hay `du-lieu/**`.

## 3. Luật chạy

1. **Chỉ swarm khi tách độc lập được.** Việc nối tiếp (bước sau cần kết quả bước trước) chạy một agent; chỉ mở swarm cho lane song song độc lập.
2. **Mỗi task một chủ, `OWNS` không chồng lấn.** Brief ghi `OWNS`, `MUST NOT TOUCH`, `DONE MEANS`. Hai lane không sửa chung tệp. Nhiều worker cùng sửa dùng working copy riêng (worktree / `workspace: "share"`) và land trước khi gỡ.
3. **Tool theo phạm vi.** Chỉ dùng tool/lệnh trong `QUY-TAC-TOOL.md`; agent chỉ đọc khoá bằng `permissionMode: plan` + `tools`. `@coordinator` kiểm `git status --short` và `git diff --stat` khớp `OWNS`.
4. **Mọi output kèm bằng chứng.** `[done]` gồm lệnh, mã thoát, dòng tóm tắt, tệp:dòng (từ 1), diff tóm tắt. Không nêu số liệu nếu thiếu lệnh; không xoá/nới assertion hay bỏ qua test.
5. **Ngữ cảnh chuẩn.** Đọc `AGENTS.md`, `docs/swarm/SPEC.md`, `docs/swarm/QUY-TAC-TOOL.md`, `docs/swarm/BO-NHO.md` và spec việc; board là kênh trao đổi duy nhất.
6. **Không tự deploy, push hay merge khi chưa được yêu cầu.** Cấm tự `git push`, merge, tag, phát hành, `npm run package`, `setup-ai --apply`, hay gọi mạng ngoài danh sách. `@coordinator` chỉ nộp tổng hợp, diff và nháp PR.

## 4. Vòng chạy & điều kiện dừng

1. `@coordinator` đọc spec, chia lane không chồng lấn, đăng brief (mục 5).
2. Lần đầu chạm phần mới: chạy vòng đọc trước khi sửa.
3. Sub-agent sửa trong `OWNS`, đăng `[done]` (≤ 15 dòng + bằng chứng), nhắc `@exec-N` kiểm chéo.
4. `@exec-N` báo `PASS`/`FAIL` kèm 10–20 dòng log; `FAIL` trả tác giả, `PASS` gửi `@coordinator`.
5. Xong thì gỡ worker sau khi land; test theo bậc (test hẹp khi sửa, `npm run check` 1 lần cuối; pytest `engine/` khi `engine/` đổi).
6. `@coordinator` tổng hợp, ghi 1 dòng vào `docs/swarm/BO-NHO.md`, dừng chờ người học.

**Dừng khi:** mọi lane `PASS` đạt `DONE MEANS`; vượt ngân sách; 1 lane `FAIL` 3 vòng liên tiếp; hoặc hết quota (báo người học, không tự chạy lại).

## 5. Mẫu brief

```
@<tên>: <tiêu đề task>
OWNS: <glob tệp sửa, hoặc "không (chỉ đọc)">
MUST NOT TOUCH: <glob>
READ FIRST: AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, <spec việc>
DO: <3–6 gạch đầu dòng>
DONE MEANS: <lệnh> thoát 0 và <kiểm tra thấy được>
EVIDENCE: lệnh + mã thoát + tóm tắt; tệp:dòng (từ 1); không xoá assertion
REPORT TO: @exec-<n> chạy lại <lệnh>; PASS báo @coordinator
BUDGET: tối đa <n> vòng sửa; báo cáo ≤ 15 dòng
```

## 6. Tệp liên quan

- `.agents/agents/`: `coordinator.md`, `code.md`, `test.md`, `security.md`, `docs.md`, `ui.md`, `exec.md`.
- `docs/swarm/`: `QUY-TAC-TOOL.md`, `BO-NHO.md`, `PROMPT-G5.md`, `thu-nghiem/`.
