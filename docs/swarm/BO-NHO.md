# Bộ nhớ chung của swarm

Mọi thành viên đọc tệp này trước khi làm (luật 4). Chỉ `@coordinator` ghi, một lần ở cuối mỗi lần chạy, và chỉ viết thêm
vào cuối các mục. Không sửa dòng cũ.

## Quyết định đã chốt

- Kiến trúc và Q1–Q11: `docs/ADR-006-gop-noi-viet.md`, `docs/ke-hoach-v4-gop-noi-viet.md` mục 8.
  - Nhịp là chương trình chính; bộ máy Python nằm trong `engine/`, chạy sau `tools/server.mjs`, gọi qua `/api/sw/*`.
  - Màn thi tĩnh; thời gian thi theo đúng ETS.
  - Kiểm giao diện ở 1366 và 1920 px, sáng và tối.
- Quyết định G4:
  - `.claude/` chỉ giữ phần dùng chung trong git;
  - pytest của engine chạy khi `engine/` đổi, khi gõ `--engine`, hoặc trên CI;
  - MCP `toeic-speaking` dùng dữ liệu `du-lieu/noi-viet/`;
  - CI chạy khi có PR vào `main`.
- Swarm (2026-12-05): ba lớp Carbon, Neon, Hydrogen theo `docs/swarm/SPEC.md`; người học duyệt và quyết deploy.
- G5: Q12–Q16 ở kế hoạch v4 mục 10.5, **chờ người học trả lời** (ghi vào đây khi có).
- G5 đã duyệt Q12–Q16 (2026-12-05) theo đề xuất mục 10.5: Q12 dữ liệu giả tự sinh; Q13 luyện câu và đánh mốc video sang G6; Q14 mục mới "Nói & Viết" sau "Bài tập" (`order: 55`); Q15 cài đặt gộp vào Cài đặt ở G5d; Q16 duyệt từng bước G5a–G5d.

## Trạng thái

- G1–G4 xong, đã merge vào `main` (PR #2, #3); CI lần đầu qua (Nhịp 715/729, engine 422).
- Tiếp theo: G5a theo kế hoạch v4 mục 10.2 và mục 11.
- G5a (2026-12-05): xong nền móng (`js/core/sw.js`, `js/domain/sw.js`, `js/features/sw.js`, `css/sw.css`, icon `mic`, `tools/tests/sw.test.mjs`, `AGENTS.md`, `README.md`), chờ người học duyệt trước khi sang G5b.
- G5b (2026-12-05): xong thư viện đề, thêm đề video/Writing, sửa đề Writing (`js/features/sw-library.js`, `js/features/sw-writing-edit.js`, móc section `js/features/sw.js`, `css/sw.css`, `index.html`, `tools/tests/sw-library.test.mjs`, `engine/tests/e2e/test_nhip_sw_library.py`, `huong-dan.html`, `AGENTS.md`), chờ người học duyệt trước khi sang G5c.
- Hoàn tất UI & phát hành beta (2026-12-06): đã qua O1a/O1b, sửa giao diện sau rà soát trình duyệt (PR #7–#13) và phát hành `v2.0.0-beta.1` trên `main` (`3fb705e`) kèm `Cai-dat-Noi-Viet.cmd`.
- Lập kế hoạch v5 & tối ưu Harness (2026-12-06): xong `docs/ke-hoach-v5-hoan-thien-thuc-te.md`, `docs/PROMPT-PHIEN-TIEP-THEO.md`, vá `.claude/settings.json` / `.agents/agents/*` / `QUY-TAC-TOOL.md` / `AGENTS.md` / `extractFile(..., { cache: 'read' })` / `COPY_MARKER` trong `package.test.mjs`, khoá bằng `tools/tests/harness-v5.test.mjs` (`5/5`), kèm chứng minh Before → After (`selftest` `12/12`; live mù `S4` `12/12`, `S15` `10/10`, `S1` trước vá `14/15` → sau vá **`15/15`** với `npm run check` **`748/783` đạt, `0` trượt** trong bản sao eval). Sẵn sàng bước sang P1a (`G5c+G5d`).

## Bài học (viết thêm sau mỗi lần chạy)

- Chạy test của Nhịp với stdin đã đóng: trong Git Bash thêm `< /dev/null`, nếu không một test sẽ chờ mãi.
- `npm run check` không có pytest khi `engine/` không đổi. Ép chạy bằng `npm run check -- --engine`.
- Test `vm.createContext` với `node:assert/strict`: chuẩn hoá dữ liệu (`JSON.parse(JSON.stringify(...))`) trước `assert.deepEqual` để tránh lệch prototype cross-realm.
- `TA.sw.buildUrl`: chặn ký tự điều khiển `[\x00-\x1f\x7f]`, `%25` (double-encoding) và kiểm hậu bằng `new URL(url, 'http://localhost')` vì WHATWG URL tự xoá `\n\t\r` trước khi chuẩn hoá `..`.
- Thêm mục thứ 9 ("Nói & Viết") vào `#main-nav`: `css/sw.css` cần đặt `flex-shrink: 0` cho `.nav-link, .nav-link svg` và thu gọn khoảng cách desktop; `index.html` giữ `css/dictation.css` ở cuối và `css/mw.css` ngay sau `css/dict.css` theo test hiện có.
- Quy tắc `.btn` / `display: flex` ghi đè thuộc tính HTML `[hidden]` — luôn thêm `[hidden] { display: none !important; }` trong vùng trang mới (`css/sw.css`).
- `writing_import` chỉ trả tiêu đề `wp.title` khi đề Writing đạt `ready=True` (đủ 5 tranh Q1–5); khi thiếu tranh `registry.py` trả `folder.name`.
- Trên Linux VM, lệnh gộp `npm run check -- --engine` chạm trần 600 s/lệnh và 2 test Windows-only ở `engine/tests/test_packaging_runtime.py` (`WindowsPath`) chỉ chạy trên Windows (CI `windows-latest`).
- Lệnh `node tools/content.mjs verify` ghi bản đệm `.tmp/extract/<sha8>-<tên>.json` nếu truyền `cache: true`; đã chuyển `cmdVerify` (`tools/content.mjs:656`) sang `cache: 'read'` (chỉ đọc cache nếu có, không ghi `.tmp/extract/`) và quy định `clean` chạy cuối cùng sau cả `verify` & `npm run check`.
- Bản sao eval tạo bởi `tools/evals/grade.mjs setup` bỏ `engine/`; `tools/tests/package.test.mjs` đã kiểm `COPY_MARKER` + tồn tại `engine/` để repo thật & CI Windows vẫn kiểm chặt đóng gói `engine/`, còn eval copy đạt `0` trượt (`748/783`).
- Agent con không có tool `grep_search`; dùng `rg` qua `run_command` và luôn thêm `< /dev/null` cho lệnh `node --test`, `npm run check`, `gh`, `git push` để không treo stdin.

## Nhật ký lần chạy

| Ngày | Task | Thành viên | Kết quả | Quota hoặc token | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| 2026-12-05 | G5a | `@coordinator`, `@code`, `@test`, `@security`, `@docs`, `@ui`, `@exec-1` | PASS: `sw.test.mjs` 13/13; `npm run check` 720/742 đạt (22 bỏ qua, 0 trượt); 0 phát hiện bảo mật; 0 lỗi UI cao/vừa/thấp | Không rõ từ CLI | Chưa push/merge; chờ duyệt |
| 2026-12-05 | G5b | `@coordinator`, `@code-b`, `@test-b`, `@security-b`, `@docs-b`, `@ui-b`, `@exec-b` | PASS: Nhịp `730/752` đạt (22 bỏ qua, `sw-library.test.mjs` 10/10); E2E `test_nhip_sw_library.py` `1/1` (Chrome thật); 7 suite engine liên quan `90/90`; 0 phát hiện bảo mật; 0 lỗi UI cao/vừa/thấp | Không rõ từ CLI | Trên Linux VM lệnh gộp chạm trần 600 s và 2 test Windows-only ở `test_packaging_runtime.py` không chạy trên Linux; chưa push/merge, chờ duyệt |
| 2026-12-06 | Kế hoạch v5 & Harness + Eval mù | Agent chính + 4 agent con cô lập (`S1`, `S4`, `S15`, `S1-v2`) | PASS: `selftest` `12/12`; `harness-v5` (`5/5`) + `package` + `extract` + `evals-fixtures` = `22/36` đạt (`0` trượt, `14` bỏ qua); eval mù `S4` `12/12`, `S15` `10/10`, `S1` trước vá `14/15` → sau vá **`15/15`** (`npm run check` `748/783` đạt, `0` trượt trong eval copy) | Không rõ từ CLI | Cổng cuối `npm run check` trên repo gốc chạy ngay sau cập nhật này trước khi đẩy PR & chờ CI `windows-latest` |
