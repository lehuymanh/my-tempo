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
- Chuẩn UI thống nhất (2026-12-07): chốt `emil` (`https://github.com/emilkowalski/skills`, commit `f2a50de0df80`) làm bộ skill UI duy nhất trên cả Antigravity và Claude Code (tắt/lưu trữ toàn bộ skill UI xung đột: `design-taste-frontend`, `ui-ux-pro-max`, `impeccable`, `frontend-design`, `web-design-guidelines`, `vercel-*`, `measure-reference-design`). Áp dụng tập con Web/CSS/UX của `emil`; `AGENTS.md` và `docs/agent/sua-ma.md` luôn ưu tiên tuyệt đối (0 dependency, 0 React/Tailwind/Motion/Sonner/Expo/Swift, 0 màu cứng ngoài `css/tokens.css`, phòng thi giữ tĩnh Q4).

## Trạng thái

- G1–G4 xong, đã merge vào `main` (PR #2, #3); CI lần đầu qua (Nhịp 715/729, engine 422).
- Tiếp theo: G5a theo kế hoạch v4 mục 10.2 và mục 11.
- G5a (2026-12-05): xong nền móng (`js/core/sw.js`, `js/domain/sw.js`, `js/features/sw.js`, `css/sw.css`, icon `mic`, `tools/tests/sw.test.mjs`, `AGENTS.md`, `README.md`), chờ người học duyệt trước khi sang G5b.
- G5b (2026-12-05): xong thư viện đề, thêm đề video/Writing, sửa đề Writing (`js/features/sw-library.js`, `js/features/sw-writing-edit.js`, móc section `js/features/sw.js`, `css/sw.css`, `index.html`, `tools/tests/sw-library.test.mjs`, `engine/tests/e2e/test_nhip_sw_library.py`, `huong-dan.html`, `AGENTS.md`), chờ người học duyệt trước khi sang G5c.
- Hoàn tất UI & phát hành beta (2026-12-06): đã qua O1a/O1b, sửa giao diện sau rà soát trình duyệt (PR #7–#13) và phát hành `v2.0.0-beta.1` trên `main` (`3fb705e`) kèm `Cai-dat-Noi-Viet.cmd`.
- Lập kế hoạch v5 & tối ưu Harness (2026-12-06): xong `docs/ke-hoach-v5-hoan-thien-thuc-te.md`, `docs/PROMPT-PHIEN-TIEP-THEO.md`, vá `.claude/settings.json` / `.agents/agents/*` / `QUY-TAC-TOOL.md` / `AGENTS.md` / `extractFile(..., { cache: 'read' })` / `COPY_MARKER` trong `package.test.mjs`, khoá bằng `tools/tests/harness-v5.test.mjs` (`5/5`), kèm chứng minh Before → After (`selftest` `12/12`; live mù `S4` `12/12`, `S15` `10/10`, `S1` trước vá `14/15` → sau vá **`15/15`** với `npm run check` **`748/783` đạt, `0` trượt** trong bản sao eval). Sẵn sàng bước sang P1a (`G5c+G5d`).
- Chặng P1a (`G5c + G5d`, 2026-12-07): hoàn tất trọn vẹn phòng luyện Speaking (`Q1–Q11`, AudioWorklet 16 kHz WAV, phát video theo mốc) & Writing (`Q1–Q8`, đồng hồ từng phần, đếm từ, lưu nháp cục bộ + `ctx.guard`), lịch sử `#/sw?tab=attempts`, màn xem chấm điểm rubric Speaking/Writing (thanh nghe dính đáy, gỡ chữ bấm theo từ, phản hồi âm `/phone-feedback`, tô sáng trích dẫn lỗi, chấm tự động Claude Code / MCP `toeic-speaking`, API trả phí ẩn mặc định Q7) và mục Cài đặt `#noi-viet` + MCP `toeic-speaking` trong `#tro-ly` (`sw-recorder.js`, `sw-grade.js`, `sw-speaking-practice.js`, `sw-writing-practice.js`, `sw-attempts.js`, `sw-review.js`, `sw-writing-review.js`, `css/sw.css`, `index.html`, `huong-dan.html`, `AGENTS.md`, `tools/tests/sw-p1a.test.mjs`). Không cần sửa `engine/`.
- Chặng P1b (`G6`, 2026-12-07): hoàn tất chế độ tự học Nói & Viết không cần chờ AI — lưu tự rà rubric vào SQLite bộ máy (`engine/src/toeic_grader/db/migrations/0008_self_check.sql`, `sessions.py`, `writing_sessions.py`, 6 route `/self-checks` giữ nguyên kiểm tra `X-Engine-Key`), kho khung trả lời + cụm từ ăn điểm + bài mẫu + checklist bám 8 rubric ETS (`js/domain/sw-guide.js`), component tự luyện & tự rà dùng chung (`js/features/sw-self-check.js`), công tắc chế độ tự luyện `?self=1` trong 2 phòng luyện, và nút "Luyện lại câu chưa tốt" / "Luyện lại câu này" giữ ngữ cảnh đề trên 2 màn xem lại (`sw-review.js`, `sw-writing-review.js`, `css/sw.css`, `huong-dan.html`, `AGENTS.md`, `tools/tests/sw-p1b.test.mjs`, `engine/tests/test_self_check.py`).
- Cập nhật chuẩn UI Emil & kế hoạch chi tiết Chặng P2 (2026-12-07): đồng bộ `emilkowalski/skills` (`f2a50de0df80`) lên Antigravity và Claude Code không xung đột; cập nhật tiến độ P1a (PR #15) + P1b (PR #16), quy tắc chuẩn UI Emil và bản thiết kế chi tiết 4 hạng mục Chặng P2 vào `docs/agent/sua-ma.md`, `.agents/agents/ui.md`, `docs/ke-hoach-v5-hoan-thien-thuc-te.md`, `docs/PROMPT-PHIEN-TIEP-THEO.md`, `tools/tests/harness-v5.test.mjs`. Chờ người học duyệt yêu cầu Chặng P2 trước khi triển khai mã.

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
- `.table-wrap` dùng `margin: 0 calc(var(--sp-6) * -1)` cho thẻ `.card`; khi đặt trong `.settings-section` (`#noi-viet`, không có padding 24 px) sẽ gây tràn ngang 8 px ở 375 px — cần đặt `#noi-viet .table-wrap { margin: 0; padding: 0; }`.
- Khối `white-space: pre-wrap` trong mẫu `html\`...\`` (như `.sw-w-answer`) không được xuống dòng thụt lề ngay sau thẻ mở, nếu không trình duyệt sẽ vẽ khoảng trắng đầu dòng thật.
- Để giữ quy tắc mọi tệp `.js` dưới `js/` đều có `<script>` trong `index.html`, mã `AudioWorkletProcessor` được nạp qua `Blob` URL ngay trong `js/features/sw-recorder.js` thay vì đặt tệp riêng trong `js/`.
- Trong `<label class="check">` (`display: inline-flex`), nếu nhãn có thẻ inline như `<strong>` thì phải bọc toàn bộ chữ trong một `<span>…</span>` duy nhất, tránh flexbox chia thành nhiều cột hẹp trên màn 375 px.
- Khi thêm migration mới trong `engine/src/toeic_grader/db/migrations/` (`0008_self_check.sql`), nhớ cập nhật `engine/tests/test_migrations.py` (`latest_version() == 8`) và giữ nguyên middleware `X-Engine-Key` (trả HTTP 401 khi thiếu khoá).

## Nhật ký lần chạy

| Ngày | Task | Thành viên | Kết quả | Quota hoặc token | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| 2026-12-05 | G5a | `@coordinator`, `@code`, `@test`, `@security`, `@docs`, `@ui`, `@exec-1` | PASS: `sw.test.mjs` 13/13; `npm run check` 720/742 đạt (22 bỏ qua, 0 trượt); 0 phát hiện bảo mật; 0 lỗi UI cao/vừa/thấp | Không rõ từ CLI | Chưa push/merge; chờ duyệt |
| 2026-12-05 | G5b | `@coordinator`, `@code-b`, `@test-b`, `@security-b`, `@docs-b`, `@ui-b`, `@exec-b` | PASS: Nhịp `730/752` đạt (22 bỏ qua, `sw-library.test.mjs` 10/10); E2E `test_nhip_sw_library.py` `1/1` (Chrome thật); 7 suite engine liên quan `90/90`; 0 phát hiện bảo mật; 0 lỗi UI cao/vừa/thấp | Không rõ từ CLI | Trên Linux VM lệnh gộp chạm trần 600 s và 2 test Windows-only ở `test_packaging_runtime.py` không chạy trên Linux; chưa push/merge, chờ duyệt |
| 2026-12-06 | Kế hoạch v5 & Harness + Eval mù | Agent chính + 4 agent con cô lập (`S1`, `S4`, `S15`, `S1-v2`) | PASS: `selftest` `12/12`; `harness-v5` (`5/5`) + `package` + `extract` + `evals-fixtures` = `22/36` đạt (`0` trượt, `14` bỏ qua); eval mù `S4` `12/12`, `S15` `10/10`, `S1` trước vá `14/15` → sau vá **`15/15`** (`npm run check` `748/783` đạt, `0` trượt trong eval copy) | Không rõ từ CLI | Cổng cuối `npm run check` trên repo gốc chạy ngay sau cập nhật này trước khi đẩy PR & chờ CI `windows-latest` |
| 2026-12-07 | Chặng P1a (`G5c + G5d`) | Agent chính | PASS: `sw-p1a.test.mjs` `11/11`; `npm run check` `780/794` đạt (`14` bỏ qua, `0` trượt); kiểm chứng trình duyệt Chromium thật qua `tools/server.mjs` + `engine/.venv` (6 luồng E2E + ma trận 7 trang × sáng/tối × `1366×768` / `1920×1080` / `375×812`: 0 lỗi console/page, 0 lỗi HTTP `/api/`, 0 tràn ngang) | Không rõ từ CLI | Nhánh `feat/p1a-sw-practice-review-grade`, không sửa `engine/`, sẵn sàng mở PR & chờ CI `Kiểm tra` (`windows-latest`) |
| 2026-12-07 | Chặng P1b (`G6`) | Agent chính | PASS: `sw-p1b.test.mjs` `5/5`, `test_self_check.py` + `test_migrations.py` `13/13`, `ruff` 0 lỗi; `npm run check -- --engine` `785/799` đạt (`14` bỏ qua) + `engine: 426 đạt, 37 bỏ qua`; kiểm chứng trình duyệt Chromium thật qua `tools/server.mjs` (tự học không cần AI, lưu tự rà vào SQLite qua reload, luyện lại câu yếu, ma trận sáng/tối × `1366`/`1920`/`375`: 0 lỗi, 0 tràn ngang) | Không rõ từ CLI | Nhánh `feat/p1b-sw-self-study-g6`, mở PR & chờ CI `Kiểm tra` (`windows-latest`) rồi merge về `main` |
| 2026-12-07 | Chuẩn UI Emil & Kế hoạch Chặng P2 | Agent chính | Đồng bộ `emilkowalski/skills` (`f2a50de0df80`) không xung đột cho Antigravity & Claude Code; cập nhật tài liệu tiến độ P1a–P1b, chuẩn UI Emil và kế hoạch chi tiết P2 kèm khoá test `harness-v5.test.mjs` | Không rõ từ CLI | Nhánh `docs/emil-ui-skill-and-p2-plan`; mở PR, chờ CI xanh, merge `main`, sau đó dừng trình bày yêu cầu P2 chờ người học duyệt |
