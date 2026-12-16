# Nghiên cứu: gộp TOEIC Grader với Nhịp (dữ kiện cho kế hoạch)

**Ngày:** 2026-12-05. **Loại:** nghiên cứu, chưa phải quyết định (không sửa mã, cấu hình của dự án nào).
**Yêu cầu của người học:** "gộp vào chương trình này, tái cấu trúc toàn bộ chương trình cũ, xây dựng bao quanh harness và architect mới nhưng giao diện theo hơi hướng này, … chuyển động hiệu ứng đẹp, sinh động như game". Chiều gộp (bên nào nhận bên nào) chưa chốt; mục 4.1 gom dữ kiện liên quan.

**Quy ước trích dẫn:** `tệp:dòng`. Đường dẫn bắt đầu bằng `G/` là `E:\TOEIC_GRADER\`; còn lại tính từ gốc Nhịp (`E:\english-journal-main\english-journal-main\`). "(chưa xác minh)" = không kiểm được trong phiên này. Nguồn ngoài chỉ là tài liệu chính thức (MDN, kho mã của thư viện), ghi ở mục 9. `du-lieu/` không được đọc (chỉ thấy có `nhip.db`, tệp WAL, `tep/` và một tệp mã thông báo; không in nội dung).

## 0. Tóm tắt điều ảnh hưởng quyết định

1. **Hai chương trình gần như không trùng tính năng:** Nhịp là sổ học + Listening & Reading (Part 1–7, `js/domain/toeic.js:1-17`); TOEIC Grader là Speaking & Writing (`G/src/toeic_grader/exams/timings.py:29-41`, `G/README.md:421-429`). Nhịp không có Speaking/Writing; chỉ có ghi âm "Đọc theo" không chấm trong chép chính tả (`js/features/dictation.js:1175-1180`, `docs/luu-tru/ke-hoach-v3.md:306`).
2. **Khác runtime tận gốc:** Nhịp = Node, 0 dependency, không `npm install` (`AGENTS.md:17`); Grader = Python 3.12 + faster-whisper, librosa, webrtcvad, onnxruntime, PyAV (`G/pyproject.toml:6-24`). Pipeline âm thanh không có bản Node tương đương sẵn (mục 5.3).
3. **Harness trưởng thành nằm ở Nhịp:** AGENTS.md dạng bản đồ, skill, hook PostToolUse, quyền deny, eval chấm bằng mã, CI Windows (`docs/harness.html:233-280`, `.github/workflows/dong-goi-windows.yml:7-36`). Grader không có `AGENTS.md`, `CLAUDE.md`, `.github/` (đã `ls`), chỉ có 8 skill trong `G/.claude/skills/` (chưa commit, `git status`).
4. **Xung đột chính sách cứng:** Nhịp cấm tải video/phụ đề YouTube (`AGENTS.md:86`); Grader tải YouTube bằng yt-dlp + deno (`G/pyproject.toml:27-40`, `G/README.md:527-535`). Nhịp cấm ES modules và framework (`AGENTS.md:87`); trang của Grader là `<script type="module">` (`G/src/toeic_grader/web/static/index.html:24`).
5. **Xung đột giấy phép phạm vi phát hành:** Nhịp là MIT, phát hành công khai qua GitHub Releases (`LICENSE:1-3`, `README.md:13`). Bộ cài Grader kèm FFmpeg có phần GPL và soxr/libsndfile LGPL, chỉ được duyệt cho phạm vi "chỉ bạn và người quen, miễn phí" (`G/LICENSES.md:147-153`, `G/LICENSES.md:283-286`). Gói chung phát hành công khai cần quyết lại.
6. **Hướng giao diện đang ngược nhau:** Nhịp chủ trương "nền tĩnh, ít trang trí" (`docs/agent/sua-ma.md:32`, `docs/khoa-hoc-hoc-tap.md:18`); Grader đang theo GOV.UK "hầu như không có chuyển động" (`G/DESIGN.md:17`) và có kế hoạch 0.8 đã duyệt chuyển sang kiểu Duolingo, mới xong D0 (`G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:3-11`). Hai bên đều cấm hoạt ảnh ở màn thi (`css/exam.css:7-8`, `G/DESIGN.md:19-20`).
7. **Không bên nào dùng thư viện hoạt ảnh;** đủ API nền tảng: CSS transitions/animations, Web Animations API, View Transitions cùng tài liệu (Baseline 2025, "Newly available"), `prefers-reduced-motion` (Baseline "Widely available") (mục 6). Nhịp đã có token chuyển động và khối giảm chuyển động toàn cục (`css/tokens.css:120-125`, `css/base.css:388-395`).
8. **Bảo mật cổng cục bộ chặn gọi chéo:** Grader từ chối `Origin` không phải chính nó (`G/src/toeic_grader/web/security.py:1-6`); Nhịp từ chối `Origin` lạ, cần cookie `nhip_token` và header `X-Nhip` (`tools/server.mjs:8-10`), và cấm nới các kiểm tra này (`AGENTS.md:77`). Mọi phương án "gọi qua HTTP" phải đi máy chủ-tới-máy chủ hoặc chấp nhận nới kiểm tra.

## 1. Nhịp hiện trạng (câu hỏi A)

### 1.1 Phạm vi và tính năng

| Mảng | Có gì | Nguồn |
| --- | --- | --- |
| Sổ học | Lịch buổi học, ghi chú Cornell, tự đánh giá, sổ lỗi sai, tiến độ so với điểm mục tiêu, chuỗi ngày học | `README.md:3`, `README.md:25-33`, `js/domain/stats.js:21-22` |
| Từ vựng | Ôn giãn cách FSRS-6 (SM-2 cũ được chuyển), từ điển offline 11.420 từ, phiên âm kiểm chéo CMUdict/Britfone | `AGENTS.md:7`, `docs/luu-tru/ke-hoach-v3.md:31`, `data/tu-dien-loi.NOTICE.md:11-14` |
| Bài tập | Làm bài có chấm, "Chấm lại theo đáp án mới" | `AGENTS.md:9`, `README.md:56` |
| Nghe chép chính tả | Từ âm thanh lớp, video + phụ đề (15 định dạng), YouTube nhúng (chỉ mã video + lời thoại người học dán) | `docs/luu-tru/ke-hoach-v3.md:28`, `docs/luu-tru/ke-hoach-v3.md:32`, `docs/luu-tru/ke-hoach-v3.md:34` |
| Phòng thi L&R | `#/exam/:id`: Thi thật/Luyện, băng nghe, đếm ngược, Review, Mark, phiếu trả lời, điểm quy đổi ước tính, mini test 100 câu | `docs/luu-tru/ke-hoach-v3.md:29-30`, `docs/luu-tru/ke-hoach-v3.md:40` |
| Tạo đề | Trang Tạo đề thi thử, `mock new/import/fill/audio/cues` | `AGENTS.md:32`, `docs/luu-tru/ke-hoach-v3.md:33` |
| Speaking/Writing | **Không có.** ADR-005 chỉ nhắc một trình mô phỏng Speaking nguồn mở khi khảo sát | `docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md:435` |

### 1.2 Công nghệ và runtime

- Web tĩnh, offline-first, một người học; mở bằng `Nhip.cmd` (máy chủ `tools/server.mjs`, `http://127.0.0.1:5180`) hoặc nhấp đúp `index.html` (`file://`); vì vậy mã là script cổ điển trên `window.TA` (`AGENTS.md:7`, `docs/ADR-001-kien-truc.md:20`).
- Công cụ cần Node ≥ 18; máy chủ SQLite cần Node ≥ 22.13 (`README.md:90`, `tools/lib/db.mjs:2`). `Nhip.cmd` dùng `runtime\node.exe` kèm gói nếu có (`Nhip.cmd:6-7`).
- Ba máy chủ: `tools/server.mjs` cổng 5180 (`tools/server.mjs:59`); `tools/serve.mjs` tĩnh, tắt cache, cổng 5173, **không SQLite** (`tools/serve.mjs:2-4`, `AGENTS.md:41`); cấu hình `nhip-dev` cổng 5174 (`.claude/launch.json:5-8`).
- Phông Be Vietnam Pro, Newsreader, JetBrains Mono tải từ Google Fonts, offline thì dùng phông hệ thống (`index.html:17-21`).

### 1.3 Tầng kiến trúc và luật

- Tầng `core ← domain ← features ← app.js`; tầng dưới không gọi tầng trên; thứ tự `<script>` trong `index.html` là thứ tự phụ thuộc, có test kiểm (`docs/agent/sua-ma.md:7-9`, `index.html:105-177`).
- Mở rộng qua registry: `TA.registry.page`, `.sessionSection`, `.widget`, `.command`, `TA.srs.register` (`docs/agent/sua-ma.md:13-19`). `focus(ctx)` trả `true` thì bật `body.is-focus` (ẩn điều hướng) (`js/core/router.js:175`).
- Dữ liệu sửa qua `TA.store.update(fn)`; đổi cấu trúc thì tăng `SCHEMA` (hiện 4) kèm migration và test (`docs/agent/sua-ma.md:37-40`, `js/core/store.js:20`).
- Giao diện: chỉ dựng HTML bằng `` html`…` `` tự escape; màu chỉ từ `css/tokens.css`, test `ui-polish` từ chối màu cứng; vùng bấm ≥ 24 px; giao diện sáng mặc định, nền tĩnh, ít trang trí; kiểm cả 375 px và chế độ tối (`docs/agent/sua-ma.md:23-32`, `docs/agent/sua-ma.md:54`).
- Tính năng mới phải hợp nguyên tắc học (tự kiểm tra, giãn cách, phản hồi cụ thể, học từ lỗi) (`docs/agent/sua-ma.md:47`).

### 1.4 Dữ liệu nằm ở đâu

| Cách mở | Kho | Nguồn |
| --- | --- | --- |
| `Nhip.cmd` / `tools/server.mjs` | `du-lieu/nhip.db` (SQLite WAL, `node:sqlite`), tệp đính kèm `du-lieu/tep/<sha256>`, sao lưu hằng ngày `du-lieu/sao-luu/` giữ 14 bản | `AGENTS.md:8`, `docs/ADR-003-nhip-v2.md:84-91` |
| `index.html` (`file://`) | localStorage (JSON) + IndexedDB (tệp) | `AGENTS.md:8`, `docs/ADR-001-kien-truc.md:21` |
| `tools/serve.mjs` | Không có kho máy chủ (chỉ phục vụ tệp tĩnh) | `tools/serve.mjs:2-4` |
| Nội dung lớp | `content/sessions/` → `npm run build` → `data/content.js` | `AGENTS.md:9` |

Bảng SQLite: `meta, sessions, cards, exercises, dictations, mistakes, review_log, daily, files, changes` (`tools/lib/db.mjs:36-69`). Trang gửi thay đổi bằng `POST /api/tx`, nhận sự kiện qua SSE `/api/events` (`tools/server.mjs:11-12`).

### 1.5 AI trong Nhịp

- ADR-002 (bốn mức kết nối Claude) **đã bị thay** bởi ADR-003, chưa từng được chấp nhận (`docs/ADR-002-du-lieu-va-ai.md:3`, `docs/ADR-002-du-lieu-va-ai.md:22`).
- ADR-003 chọn MCP stdio mỏng + trang Tải lên + một cú nhấp; **không** chọn "Claude API trong ứng dụng" (`docs/ADR-003-nhip-v2.md:93-115`, `docs/ADR-003-nhip-v2.md:172-177`).
- Nguyên tắc tiếp nhận: "máy chép, AI hiểu, máy đối chiếu, người duyệt cờ"; không bịa đáp án (`docs/ADR-003-nhip-v2.md:57-71`, `AGENTS.md:85`).
- Năm 2026-09 `claude -p` trên tài khoản đó trả 403 (`docs/ADR-002-du-lieu-va-ai.md:14`, `docs/harness.html:486`); Grader 0.7.1 đã chấm thật qua `claude -p` với gói Max (`G/README.md:24`, `G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:33`). Môi trường có thể đã đổi (chưa xác minh trên máy của Nhịp).

### 1.6 Máy chủ MCP `nhip`

- `tools/mcp-server.mjs`: stdio, JSON-RPC 2.0, 0 thư viện, mọi thao tác ghi gọi lệnh đã kiểm tra của `tools/content.mjs`; không có công cụ xoá, không ghi đè đáp án (`tools/mcp-server.mjs:2-21`).
- 13 công cụ: `nhip_status`, `nhip_list_sessions`, `nhip_get_session`, `nhip_read_material`, `nhip_create_session`, `nhip_save_draft`, `nhip_set_answers`, `nhip_publish`, `nhip_learner_insights`, `nhip_lookup_word`, `nhip_create_dictation`, `nhip_create_mock`, `nhip_fill_mock` (`tools/mcp-server.mjs:104-237`, `AGENTS.md:38`). `nhip_learner_insights` đọc `du-lieu/nhip.db` chỉ đọc (`tools/mcp-server.mjs:17-18`).
- Bản giao thức hỗ trợ: `2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05` (`tools/mcp-server.mjs:30`). Cấu hình dự án `.mcp.json`, bật sẵn trong `.claude/settings.json:63`.

### 1.7 Đóng gói và cài đặt (ADR-004)

- Chọn **zip kèm Node.js + trình cài riêng**; Inno Setup, NSIS, WiX, MSIX "Không chọn" (`docs/ADR-004-phien-am-anh-dong-goi.md:80-85`).
- `npm run package` → `dist/Nhip-<phiên bản>-windows-x64.zip` + `.sha256`, chỉ chép theo danh sách cho phép, không bao giờ có `du-lieu/`, bài học, tài liệu lớp (`tools/package.mjs:1-12`, `tools/package.mjs:25-31`). Lần CI gần nhất: 297 tệp, 37,9 MB (`docs/luu-tru/ke-hoach-v3.md:54`).
- `tools/install.mjs`: cài vào `%LOCALAPPDATA%\Programs\Nhip`, không quyền quản trị, không registry/PATH; dữ liệu học nằm **trong thư mục cài** (`du-lieu`, `content/sessions`, …) và được giữ khi cài đè/gỡ (`tools/install.mjs:5-12`, `tools/install.mjs:22`).
- CI: tag `v*` → `npm run check` → `npm run package` → GitHub Release (`.github/workflows/dong-goi-windows.yml:7-36`).

### 1.8 Harness

- `docs/harness.html` định nghĩa harness là "mọi thứ quanh mô hình quyết định agent làm đúng hay sai: lời dặn…, công cụ…, hàng rào…, bài mẫu…, và phép đo" (`docs/harness.html:212`), xếp năm lớp:

| Lớp | Thành phần | Nguồn |
| --- | --- | --- |
| L1 Ngữ cảnh luôn nạp | `AGENTS.md` (bản đồ), `CLAUDE.md` = `@AGENTS.md` + phần riêng Claude Code | `CLAUDE.md:1-13` |
| L2 Quy trình, bài mẫu | `docs/agent/*.md` (một quy trình chuẩn mỗi việc), `content/examples/` | `AGENTS.md:98-109` |
| L3 Công cụ tất định | `tools/content.mjs` (read, attach, answers, verify, mock, dictation…), skill `/them-bai-hoc` | `AGENTS.md:19-41`, `.claude/skills/them-bai-hoc/SKILL.md:1-6` |
| L4 Hàng rào tự động | schema + validator, hook `PostToolUse` chạy `content.mjs hook`, quyền allow/ask/deny (`Edit(data/content.js)` bị chặn) | `.claude/settings.json:3-62` |
| L5 Đo lường | `npm run check` = build + mọi test, dòng cuối tóm tắt; eval S1–S9, S13–S15 chấm bằng mã, `selftest` chạy trong check | `tools/check.mjs:1-7`, `tools/evals/README.md:1-29` |

- Luật hoàn thành: `npm run check` đạt, không đáp án bịa, xoá `.tmp/` (`AGENTS.md:89-96`). Đổi `AGENTS.md`, `docs/agent/`, skill hay `tools/` thì chạy lại eval (`AGENTS.md:109`).

### 1.9 Dependency và giấy phép của Nhịp

| Thành phần | Giấy phép | Nguồn |
| --- | --- | --- |
| Mã Nhịp | MIT | `LICENSE:1-3` |
| Node.js kèm gói | MIT | `tools/package.mjs:5`, `docs/ADR-004-phien-am-anh-dong-goi.md:90` |
| Lõi từ điển `data/tu-dien-loi.js` | **CC BY-SA 4.0** (vì có Octanove); nguồn: OEWN CC BY 4.0, CMUdict BSD-2, Britfone MIT, CEFR-J, AGID, Google Books Ngram CC BY 3.0 | `data/tu-dien-loi.NOTICE.md:5-7`, `data/tu-dien-loi.NOTICE.md:18-25` |
| Phông Google Fonts | OFL (chưa xác minh trong phiên) | `index.html:21` |

Không có GPL, LGPL hay NC trong Nhịp theo các tệp đã đọc.

## 2. Giao diện Nhịp (câu hỏi B)

### 2.1 Token (`css/tokens.css`)

| Nhóm | Giá trị (sáng) | Dòng |
| --- | --- | --- |
| Nền, bề mặt | `--bg #f7f6f2`, lưới `--bg-grid rgb(60 55 40 / .028)`, `--surface #fff`, `--surface-2 #f3f2ed`, `--surface-3 #ebe9e2`, `--line #e7e4dc`, `--line-strong #d7d3c8` | 10-16 |
| Mực | `--ink #1b1e21`, `--ink-2 #464b52`, `--ink-3 #60656d`, `--ink-4 #9a9ea5` | 20-23 |
| Nhấn (một màu, xanh mòng két) | `--accent-50 #eef7f3` … `--accent-500 #0f8a70`, `--accent-600 #0f7a63` (= `--accent`), `--accent-700 #0d6a56`, `--accent-800 #0b5445` | 26-38 |
| Ngữ nghĩa | `--danger #ac4630`, `--warn #8c5c0e`, `--info #3b5ba5`, `--good` = accent-700 (mỗi màu có `*-soft`) | 42-50 |
| Biểu đồ, lịch nhiệt | `--viz-1 #0f8a70` (L), `--viz-2 #c96f1c` (R), `--heat-0…4` | 68-78 |
| Chữ | `--font-sans "Be Vietnam Pro", "Segoe UI"…`, `--font-serif "Newsreader"…`, `--font-mono "JetBrains Mono"…`; cỡ 12/13/15/17/21/28/38/52 px | 81-92 |
| Khoảng cách | 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px | 95-104 |
| Bo góc | 4, 7, 10, 16, 22 px, pill 999 px | 107-112 |
| Bóng (ấm) | `--shadow-1…3` (vd. `0 1px 2px rgb(60 50 30 / .05), 0 8px 24px -12px rgb(60 50 30 / .18)`), `--ring 0 0 0 3px rgb(15 122 99 / .28)` | 115-118 |
| Chuyển động | `--ease-out cubic-bezier(.22,1,.36,1)`, `--ease-spring cubic-bezier(.34,1.4,.64,1)`, `--dur-1 120ms`, `--dur-2 220ms`, `--dur-3 360ms` | 121-125 |
| Khung | `--container 1240px`, `--header-h 60px`, z-index header 10 … toast 60 | 128-137 |
| Chế độ tối | khối `prefers-color-scheme` và `[data-theme="dark"]` (vd. `--bg #131517`, `--accent #2cb08f`) | 141-235 |
| Phòng thi | nhóm `--exam-*` riêng: nền trắng, thanh `#1d3461`, chọn `#1f5bb5`, chữ 18 px, thanh 52 px | 239-259 |

### 2.2 Component và bố cục

- Component trong `css/components.css`: `.btn` (+ `--primary`, `--ghost`, `--danger`, `--sm`, `--lg`, `--icon`), `.card` (+ `--flat`, `--tint`, `--roomy`, `--lift`), `.field/.input/.writing`, `.chip`, `.part`, `.toggle`, `.tabs/.segmented`, thanh bước, `.stat/.meter`, `.list`, `.table`, `.empty`, `.skeleton`, `.callout`, `.overlay/.panel`, `.dialog`, `.toast`, `.menu`, `.palette` (Ctrl K), `.prose` (`css/components.css:5-816`, theo các tiêu đề khối).
- Nút cao 40 px, nút chính có vạch sáng và bóng nhuộm màu nhấn (`css/components.css:14`, `css/components.css:34-40`). Thẻ bo `--r-lg`, bóng `--shadow-1` + viền 1 px (`css/components.css:102-108`).
- Khung: header + `main-nav`, `app-main`, footer, `tabbar` cho màn hẹp (`index.html:35-100`); nền giấy kẻ ô 28 px (`css/base.css:24-28`).

### 2.3 Chuyển động đang có

| Hiệu ứng | Nơi | Ghi chú |
| --- | --- | --- |
| Trang vào: mờ dần + trượt 6 px, `--dur-3` | `css/base.css:291-295` | mọi `.page` |
| Nút: chuyển nền, nhấn xuống 1 px + `scale(.985)` | `css/components.css:26`, `css/components.css:31` | |
| Thẻ nổi khi rê (`card--lift`) | `css/components.css:119-120` | |
| Skeleton shimmer | `css/components.css:547-549` | lúc tải |
| Panel trượt, overlay mờ, hộp thoại `dialog-in` | `css/components.css:576-611`, `css/components.css:624-625` | |
| Toast bật lò xo (`--ease-spring`) | `css/components.css:661`, `css/components.css:679` | |
| Thẻ ôn vào (`card-in`), lật thẻ tĩnh | `css/pages.css:483-486` | |
| Biểu tượng loa nhịp khi phát | `css/dictation.css:70-71` | tắt khi giảm chuyển động (`css/dictation.css:184-185`) |
| Nút nổi Merriam-Webster bật ra | `css/mw.css:57-61` | tắt khi giảm chuyển động (`css/mw.css:124-128`) |
| Phòng thi: **cấm mọi hoạt ảnh và transition** | `css/exam.css:1-8` | theo giao diện thi thật (ADR-005 §3.1, §3.3) |
| Giảm chuyển động toàn cục: animation/transition 0,01 ms, cuộn không mượt | `css/base.css:388-395` | |

Không có View Transitions, Web Animations API (`.animate()`) hay thư viện hoạt ảnh (đã grep `startViewTransition`, `.animate(` trong `js/`, không kết quả).

## 3. TOEIC Grader: phần phải giữ (câu hỏi C)

Trạng thái: bản 0.7.1, nhánh `feat/0.8-autograde-duolingo`, tag `v0.7.0`, `v0.7.1`, commit đầu 2026-11-24 (`G/pyproject.toml:3`, `git log`). Khoảng 13,3 nghìn dòng Python, 6,6 nghìn dòng JS giao diện, 7,9 nghìn dòng test (đếm `wc -l`).

| Thành phần | Có gì | Ràng buộc runtime | Nguồn |
| --- | --- | --- | --- |
| Màn thi Speaking | 11 câu liên tục, Directions, "Question N of 11", ô PREPARATION/RESPONSE TIME; thời gian ETS là nguồn sự thật chung server + UI (Q11 chuẩn bị 45 s, trả lời 60 s) | Trình duyệt Chrome/Edge | `G/README.md:120-133`, `G/src/toeic_grader/exams/timings.py:14-45` |
| Ghi âm | `getUserMedia` + AudioWorklet, WAV 16 kHz mono cắt theo số mẫu, đuôi 2 s riêng, chống lọt bíp | Cần trang phục vụ từ máy chủ cục bộ | `G/README.md:155-170`, `G/src/toeic_grader/web/static/js/recorder.js:96-104` |
| Pipeline bằng chứng | VAD → ASR faster-whisper `small` INT8 → trôi chảy → ngữ điệu (pyin) → phát âm → đối chiếu nội dung, chạy nền trên CPU | Python-only: `faster_whisper`, `librosa`, `webrtcvad`, `onnxruntime`; 0,23× thời lượng audio, RAM đỉnh 1.877 MB | `G/README.md:178-218`, `G/src/toeic_grader/pipeline/asr.py:68`, `G/src/toeic_grader/pipeline/intonation.py:32`, `G/src/toeic_grader/pipeline/vad.py:8` |
| Phát âm theo âm | wav2vec2-xlsr-53-espeak ONNX INT8 356 MB, chỉ nhận đúng tệp đã hiệu chỉnh (SHA-256) | onnxruntime (Python) | `G/README.md:221-251`, `G/src/toeic_grader/pronunciation/acoustic.py:49` |
| Chấm qua MCP | Server `toeic-speaking`: 20 công cụ, 2 resource, 4 prompt; khoảng 0–200 do app tính | Python MCP SDK v2 | `G/src/toeic_grader/mcp_server/server.py:50`, `G/src/toeic_grader/mcp_server/server.py:414-1074`, `G/README.md:253-267` |
| Chấm qua Claude Code | `claude -p` headless, `--strict-mcp-config`, `dontAsk`, bỏ `ANTHROPIC_API_KEY`, dừng sau 40 phút | Claude Code đã đăng nhập gói | `G/src/toeic_grader/grading/claude_code.py:1-13`, `G/README.md:365-376` |
| Chấm qua Claude API | Messages API, key trong Windows Credential Manager (`keyring`), ghi chi phí | Mạng, tính phí | `G/README.md:378-402` |
| Luyện câu lẻ, luyện nối nhiều đề | Chọn câu ở nhiều đề, chạy lần lượt, giữ thời gian ETS | | `G/README.md:404-419` |
| Writing | 8 câu, 58 phút, ô soạn chặn phím tắt, tự lưu, chấm MCP/API; nhập đề từ DOCX, PDF, ảnh, video YouTube | pypdf, PyAV | `G/README.md:421-481` |
| Nhập video đề | Upload hoặc YouTube, tự đánh dấu mốc từ tiếng bíp | yt-dlp + deno (nhóm tuỳ chọn), PyAV | `G/README.md:519-535`, `G/pyproject.toml:27-40` |
| Bộ cài | Inno Setup, Python 3.12 standalone + model; tệp 0.7.1 là 875.905.007 byte (README còn ghi "khoảng 650 MB"); cài `%LOCALAPPDATA%\Programs\TOEIC Speaking`; dữ liệu `%LOCALAPPDATA%\toeic-grader`; VC++ Runtime cần quyền quản trị | Windows 10/11 x64; chưa thử CPU không AVX2 | `G/README.md:29-60`, `G/dist/` (đo bằng `ls`), `G/src/toeic_grader/paths.py:11-32` |
| Máy chủ | FastAPI/uvicorn 127.0.0.1:8765, tự chọn cổng khác khi bận; kiểm Host + Origin | | `G/src/toeic_grader/config.py:41`, `G/README.md:43`, `G/src/toeic_grader/web/server.py:100` |

Ràng buộc của chủ dự án ghi trong SPEC: Claude không nhận âm thanh nên app tự sinh bằng chứng chữ/số; giọng nói không rời máy; không LLM cục bộ; không GPL/NC khi chưa duyệt; không hiện 0–200 như điểm chính thức (`G/docs/SPEC.md:37-40`, `G/docs/SPEC.md:508-523`).

## 4. Chồng lấn và xung đột (câu hỏi D)

### 4.1 Dữ kiện về chiều gộp (trung lập)

| Dữ kiện | Nhịp | TOEIC Grader |
| --- | --- | --- |
| Mốc thời gian | ADR 2026-09-24 … kế hoạch cập nhật 2026-10-03 (`docs/ADR-001-kien-truc.md:4`, `docs/luu-tru/ke-hoach-v3.md:18`) | commit 2026-11-24 … 2026-12-05 (`git log`) |
| Harness cho agent | Đủ 5 lớp, CI (mục 1.8) | Không `AGENTS.md`/`CLAUDE.md`/CI; 8 skill chưa commit |
| Kiến trúc tầng, registry | Có, có test thứ tự tầng (`docs/agent/sua-ma.md:8-9`) | Gói Python theo mô-đun (`G/docs/SPEC.md:136-140`); trang HTML riêng mỗi màn (`G/src/toeic_grader/web/static/`) |
| Hướng giao diện đã ghi | Sáng, nền tĩnh, ít trang trí (`docs/agent/sua-ma.md:32`) | GOV.UK hiện tại; kế hoạch Duolingo D1–D6 đã duyệt, chưa làm (`G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:3-11`, `:104-112`) |
| Kiểm thử giao diện | Cả 375 px và chế độ tối (`docs/agent/sua-ma.md:54`) | Người học dặn chỉ PC/laptop (bộ nhớ dự án "desktop-only-testing", 2026-12-05) |

### 4.2 Bảng chồng lấn

| Chủ đề | Nhịp | TOEIC Grader | Va chạm |
| --- | --- | --- | --- |
| Kỹ năng | L&R | S&W | Không trùng; bổ sung nhau |
| Màn thi | `#/exam` L&R kiểu IIG, không hoạt ảnh (`css/exam.css:1-8`) | `exam.html` S&W kiểu ETS, không hoạt ảnh (`G/DESIGN.md:19-20`) | Cùng nguyên tắc; khác bộ token (`--exam-*` vs khối `.exam-page`) |
| Từ "session" | Buổi học (`tools/lib/db.mjs:38-40`) | Một lần làm bài (`G/src/toeic_grader/db/migrations/0001_initial.sql:9-18`) | **Trùng tên, khác nghĩa** |
| Kết quả làm bài | `exercises` + `attempts[]` + `mistakes` (`docs/ADR-001-kien-truc.md:103-108`) | `items`, `item_grades`, `writing_*`, `grade_history` (`G/src/toeic_grader/db/migrations/`) | Hai mô hình khác hẳn |
| Điểm quy đổi | `estimateScaled` L&R 10–990 (`docs/luu-tru/ke-hoach-v3.md:29`) | `scale.py` 0–200 dạng khoảng (`G/README.md:348-357`) | Bổ sung nhau |
| Điểm mục tiêu, chuỗi ngày | Có (`docs/khoa-hoc-hoc-tap.md:17`, `js/features/dashboard.js:75`) | Điểm mục tiêu trong kế hoạch 0.8; người học **không** chọn chuỗi ngày (`G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:9-11`) | Cần chốt |
| Lịch sử người học cho AI | `nhip_learner_insights` (chỉ đọc) | `get_learner_history` | Hai nguồn |
| Đọc tài liệu | `tools/lib/docx.mjs`, `pdf.mjs` (pdftotext) (`AGENTS.md:22`) | zipfile/xml, pypdf (`G/LICENSES.md:143-145`) | Trùng chức năng |
| CMUdict | Trong lõi từ điển (BSD-2) | Âm tiết, âm vị (BSD-2) (`G/LICENSES.md:268`) | Cùng nguồn |
| YouTube | Chỉ nhúng, không tải (`AGENTS.md:86`, `docs/luu-tru/ke-hoach-v3.md:34`) | Tải bằng yt-dlp (`G/README.md:527-535`) | **Trái chính sách** |
| AI | MCP + một cú nhấp; không có API trong app (`docs/ADR-003-nhip-v2.md:175-177`) | MCP + Claude Code + Claude API trả phí | Thêm dịch vụ mạng = "hỏi trước" (`AGENTS.md:77`) |
| Mã giao diện | Script cổ điển, chạy được `file://` (`AGENTS.md:7`) | ES modules (`G/src/toeic_grader/web/static/index.html:24`), đường dẫn tuyệt đối `/api/…`, `/css/…` (`G/src/toeic_grader/web/static/index.html:6`) | Cấm ES modules (`AGENTS.md:87`) |

### 4.3 Hai MCP, hai CSDL, hai trình khởi động

| Mục | Nhịp | TOEIC Grader |
| --- | --- | --- |
| MCP | `nhip`, Node stdio, phạm vi dự án `.mcp.json` | `toeic-speaking`, Python stdio, `claude mcp add --scope user` (`G/src/toeic_grader/claude_desktop.py:74`) |
| CSDL | `du-lieu/nhip.db` trong thư mục cài | `%LOCALAPPDATA%\toeic-grader` (`G/README.md:57-58`) |
| Trình khởi động | `Nhip.cmd` → `tools/server.mjs --open` (`Nhip.cmd:17`) | lối tắt "TOEIC Speaking", cửa sổ dòng lệnh thu nhỏ (`G/README.md:40-43`) |
| Bộ cài | zip + `Cai-dat-Nhip.cmd`, ~38 MB | Inno Setup `.exe`, ~876 MB |
| Cổng | 5180 / 5173 / 5174 | 8765 (+ tự đổi), dev 8795–8799 (`G/.claude/launch.json`) |
| Bảo vệ máy chủ | Host 421, Origin 403, cookie `nhip_token` 401, `X-Nhip: 1` 403 (`tools/server.mjs:8-10`) | Host + Origin, không token (`G/src/toeic_grader/web/security.py:1-6`) |

Cổng không đụng nhau. Hai CSDL đều là SQLite nên đọc chéo chỉ đọc được bằng `node:sqlite` hoặc `sqlite3` của Python, như tiền lệ `nhip_learner_insights`.

### 4.4 Giấy phép (luật người học: không thêm GPL, LGPL, NC khi chưa duyệt)

| Thành phần của Grader | Giấy phép | Trạng thái | Nguồn |
| --- | --- | --- | --- |
| soxr; libsndfile trong wheel soundfile | LGPL-2.1+ | Đã duyệt 2026-11-24, liên kết động | `G/LICENSES.md:78-81`, `G/LICENSES.md:149-150` |
| FFmpeg trong PyAV (x264/x265) | thực chất GPL | Duyệt **chỉ phạm vi A1** (bạn và người quen, miễn phí); công khai/thương mại phải quyết lại | `G/LICENSES.md:151-164` |
| certifi, tqdm | MPL-2.0 (copyleft yếu) | Dùng nguyên | `G/LICENSES.md:59-63` |
| Silero VAD (trong wheel faster-whisper) | MIT/CC BY-NC mâu thuẫn | Bị xoá khỏi bộ cài | `G/LICENSES.md:165-167` |
| Inno Setup 6.7 | Inno Setup License | Chỉ lúc dựng | `G/LICENSES.md:182-184` |
| Giấy phép của chính Grader | **Chưa chọn** | Chờ quyết định thương mại | `G/LICENSES.md:288` |

Gộp vào gói Nhịp (MIT, phát hành công khai ở Releases) sẽ đưa phần GPL/LGPL ra ngoài phạm vi A1. Lõi từ điển của Nhịp là CC BY-SA 4.0 (share-alike cho dữ liệu, không thuộc danh sách cấm nhưng cần giữ ghi công).

## 5. Phương án tích hợp (câu hỏi E)

Công sức là **ước lượng thô theo kích thước mã** (mục 3, Nhịp ~22 nghìn dòng JS, ~21 nghìn dòng công cụ), chưa đo.

### 5.1 Phương án 1: Nhịp là vỏ, Grader chạy như tiến trình phụ (sidecar)

- **Cách làm:** `tools/server.mjs` khởi động Grader (Python kèm gói, `serve --no-browser`, cổng riêng) như tiến trình con; Nhịp đã dùng `node:child_process` (`tools/server.mjs:46`). Trang Nhịp thêm trang "Nói & Viết" qua registry, mở màn thi của Grader.
- **Hai biến thể:** (1a) mở trang Grader ở origin riêng (127.0.0.1:8765) trong tab/cửa sổ, Nhịp chỉ đọc CSDL Grader chỉ đọc để vẽ tiến độ; (1b) Nhịp chuyển tiếp `/api/…` của Grader qua máy chủ của mình (máy chủ-tới-máy chủ nên không vướng Origin). 1b vướng đường dẫn tuyệt đối của Grader (`/api/…`, `/css/…`) nếu đặt dưới tiền tố.
- **Được:** giữ nguyên pipeline, thời gian ETS, bộ test Python; harness Nhịp bao phần Node.
- **Mất/khó:** hai runtime, gói ~38 MB + ~876 MB; vòng đời tiến trình; nới Origin (nếu gọi thẳng từ trình duyệt) trái `AGENTS.md:77`; đường `file://` không có Speaking; trang Grader vẫn là ES modules, ngoài luật `AGENTS.md:87` trừ khi coi là khu riêng.
- **Công sức:** vừa–lớn. **Rủi ro:** vừa (tiến trình, cổng, cài đặt hai phần, giấy phép gói chung).

### 5.2 Phương án 2: chuyển giao diện và harness của Nhịp vào repo Grader, FastAPI phục vụ

- **Cách làm:** FastAPI phục vụ `index.html`, `js/`, `css/` của Nhịp; viết lại API đồng bộ của Nhịp (`/api/state`, `/api/tx`, SSE, files, upload kiểu tus, inbox, mock, dict) bằng Python (`tools/server.mjs:11-35`).
- **Vướng:** lớp công cụ L3 và eval L5 của harness là Node (`tools/content.mjs` 111 KB, `tools/lib/*.mjs`, `tools/evals/grade.mjs`), MCP `nhip` cũng Node; nên repo vẫn cần Node, hoặc phải viết lại ~21 nghìn dòng công cụ và ~22 nghìn dòng test. `js/core/remote.js` gắn với giao thức máy chủ Node (`docs/ADR-003-nhip-v2.md:88`).
- **Được:** một tiến trình, một bộ cài (Inno Setup), một cổng.
- **Công sức:** lớn–rất lớn. **Rủi ro:** cao (mất test, lệch hành vi đồng bộ, phá luật "0 dependency, Node" của Nhịp).

### 5.3 Phương án 3: viết lại Grader bằng Node

| Phần Python | Thay thế Node đã biết | Đánh giá |
| --- | --- | --- |
| faster-whisper (CTranslate2, Python; INT8 CPU, `word_timestamps`) | whisper.cpp (MIT, có binding JavaScript, mốc từng từ "experimental") | Khác engine: phải đo lại WER, mốc từ (mục 9) |
| Model âm vị ONNX | `onnxruntime-node` (Windows x64 CPU có bản dựng sẵn) | Khả thi kỹ thuật; bảng hiệu chỉnh gắn với pipeline cũ, phải hiệu chỉnh lại (`G/README.md:247-248`) |
| librosa `pyin`, webrtcvad | Không tìm thấy bản chính thức (chưa xác minh) | Phải tự viết lại DSP |
| PyAV (tách tiếng video), yt-dlp | Không có trong Node chuẩn | yt-dlp còn trái `AGENTS.md:86` |

Mọi lựa chọn trên đều là gói npm có mã gốc, trái "0 dependency, không npm install" (`AGENTS.md:17`, `AGENTS.md:77`). **Công sức:** rất lớn. **Rủi ro:** rất cao (mất hiệu chỉnh, mất số đo đã nghiệm thu).

### 5.4 Phương án 4: một "vỏ" chung về thiết kế, hai ứng dụng ghép lỏng

- **Cách làm:** giữ hai chương trình riêng; Grader đổi giao diện các trang ngoài màn thi sang token và component của Nhịp (thay chỗ D1–D6 kiểu Duolingo đã lên lịch, `G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:104-112`); Nhịp thêm widget/trang đọc CSDL Grader chỉ đọc và liên kết sang `127.0.0.1:8765`; khai cả hai MCP trong `.mcp.json` để Claude dùng chung; harness kiểu Nhịp (AGENTS.md bản đồ, hook, eval) dựng thêm cho repo Grader.
- **Được:** ít rủi ro nhất, không đụng giấy phép phát hành của Nhịp, giữ nguyên pipeline.
- **Không đạt:** chưa thành "một chương trình"; hai bộ cài, hai cửa sổ.
- **Công sức:** nhỏ–vừa. **Rủi ro:** thấp.

### 5.5 So sánh

| Tiêu chí | 1 Sidecar | 2 Vào repo Grader | 3 Port Node | 4 Ghép lỏng |
| --- | --- | --- | --- | --- |
| Một chương trình với người học | Gần (1b) | Có | Có | Không |
| Giữ pipeline đã nghiệm thu | Có | Có | Không | Có |
| Giữ luật Nhịp (0 dep, script cổ điển, không tải YouTube) | Phần lớn; khu Grader là ngoại lệ | Không | Không | Có (phía Nhịp) |
| Kích thước gói | ~38 MB + ~876 MB | ~876 MB + Node | Chưa biết | Như hiện nay |
| Giấy phép phát hành công khai | Phải quyết lại A1 nếu gói chung | Phải quyết lại | Tuỳ thư viện mới | Không đổi |
| Công sức / rủi ro | Vừa–lớn / vừa | Lớn–rất lớn / cao | Rất lớn / rất cao | Nhỏ–vừa / thấp |

## 6. Chuyển động "như game" trong ngăn xếp hiện có (câu hỏi F)

### 6.1 Tính năng nền tảng phù hợp (không cần thư viện)

| Tính năng | Dùng cho | Trạng thái theo MDN | Ghi chú cho Nhịp |
| --- | --- | --- | --- |
| CSS transitions, `@keyframes` | Nút lún, thẻ bật, thanh tiến độ chạy, rung khi sai | Đã dùng khắp Nhịp (mục 2.3) | Thêm token độ dài/đường cong vào `css/tokens.css` (luật một nơi, `css/tokens.css:2-3`) |
| Web Animations API: `Element.animate()`, `Animation`, `KeyframeEffect`, `document.getAnimations()` | Hiệu ứng theo sự kiện từ mã (đếm điểm tăng dần, pháo giấy bằng phần tử DOM, chuỗi hoạt ảnh nối nhau) | Trang tổng quan không ghi Baseline (mục 9) | Gọi được từ script cổ điển; không cần ES modules |
| View Transitions cùng tài liệu: `document.startViewTransition(cb)`, `view-transition-name`, `::view-transition-*` | Chuyển trang mượt trong hash router, thẻ "bay" từ danh sách sang chi tiết | "Baseline 2025", "Newly available" từ 10/2025 | Phải có nhánh dự phòng khi không hỗ trợ (mẫu của MDN); chạy được trên `file://` hay không: chưa xác minh |
| View Transitions khác tài liệu: `@view-transition { navigation: auto }` | Các trang HTML riêng của Grader | "Limited availability", cần cùng origin | Chỉ hợp nếu giữ Grader dạng nhiều trang |
| `prefers-reduced-motion` (CSS + `matchMedia`) | Tắt/thay hoạt ảnh lớn bằng mờ dần | "Widely available" từ 01/2020 | Nhịp đã có khối toàn cục (`css/base.css:388-395`); hiệu ứng WAAPI phải tự kiểm `matchMedia` vì không chịu ảnh hưởng của luật CSS đó (suy luận từ cơ chế, chưa thử) |

MDN về Web Animations khuyên "Consider providing a mechanism for pausing or disabling animation"; trang `prefers-reduced-motion` nêu phóng to, lia khung lớn có thể gây khó chịu cho người rối loạn tiền đình (mục 9).

### 6.2 Ranh giới đã có trong hai dự án

- Màn thi của cả hai không có hoạt ảnh (`css/exam.css:7-8`, `G/DESIGN.md:19-20`, `G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:112`); người học muốn màn thi giống ngày thi thật (bộ nhớ dự án "ets-fidelity", 2026-11-26).
- Chế độ tập trung của Nhịp (ôn thẻ, làm bài, chép chính tả) ẩn điều hướng để giảm phân tán (`README.md:35`, `docs/khoa-hoc-hoc-tap.md:18`).
- Kế hoạch 0.8 của Grader ghi: không đặt huy hiệu, bảng xếp hạng, chuỗi ngày "khi chưa có dữ liệu thật" (`G/docs/PLAN_0_8_AUTOGRADE_DUOLINGO.md:161-162`).
- Nhịp đã có `--ease-spring` và hoạt ảnh lò xo cho toast, nút MW (`css/tokens.css:122`, `css/components.css:661`, `css/mw.css:57`): chất liệu sẵn cho cảm giác "nảy".

### 6.3 Thư viện hoạt ảnh

- Nhịp: không có, 0 dependency (`AGENTS.md:17`). Grader: "Giao diện web không dùng thư viện JavaScript nào", trừ dữ liệu biểu tượng Lucide (ISC) và Feather (MIT) (`G/LICENSES.md:187-193`).
- **Không đề xuất dependency mới.** Các API nền tảng ở 6.1 đủ cho mọi hiệu ứng nêu trên; thêm thư viện (kể cả MIT/BSD/Apache/ISC/OFL) cần người học duyệt theo `AGENTS.md:77`.

## 7. Câu hỏi mở cho người học (câu hỏi G)

1. **Chiều gộp:** chương trình nào là nơi người học mở hằng ngày (Nhịp nhận Grader, Grader nhận Nhịp, hay hai app ghép lỏng)?
2. **"Giao diện theo hơi hướng này"** chỉ giao diện của Nhịp (sáng, giấy kẻ ô, xanh mòng két), hay kiểu Duolingo trong kế hoạch 0.8 của Grader? Kế hoạch D1–D6 có còn giữ không?
3. **Mức "như game":** chỉ ở khoảnh khắc phản hồi (đúng/sai, xong thẻ, lên điểm) hay cả điều hướng, trang chủ? Có thêm huy hiệu, XP, chuỗi ngày không (Nhịp đang có chuỗi ngày; người học từng từ chối chuỗi ngày cho Grader)?
4. **Màn thi** (L&R và S&W) giữ tĩnh như thi thật như cả hai dự án đang làm?
5. **Đường `file://` của Nhịp:** chấp nhận Speaking/Writing chỉ chạy khi mở bằng máy chủ cục bộ?
6. **Nhập video YouTube của Grader:** giữ (trái luật hiện tại của Nhịp), bỏ, hay chỉ cho tệp người học tự đưa?
7. **Chấm qua Claude API trả phí** của Grader có vào chương trình chung không (Nhịp hiện không có dịch vụ mạng trả phí)?
8. **Phạm vi phát hành:** gói chung có lên GitHub Releases công khai không? Nếu có, quyết lại FFmpeg GPL (A1→A2/A3) và chọn giấy phép cho mã Grader.
9. **Một hay hai bộ cài**, và dữ liệu học nằm trong thư mục cài (kiểu Nhịp) hay `%LOCALAPPDATA%\toeic-grader` (kiểu Grader)?
10. **Kiểm thử giao diện:** theo Nhịp (có 375 px, chế độ tối) hay theo dặn dò của Grader (chỉ PC/laptop)?

## 8. Chưa xác minh, giới hạn

- Không chạy ứng dụng nào, không chạy `npm run check` hay `pytest` (tránh ghi `data/content.js` và dữ liệu); mọi nhận định lấy từ tệp.
- Giấy phép phông Google Fonts của Nhịp; View Transitions trên `file://`; bản Node của `pyin`, webrtcvad; độ chính xác của whisper.cpp so với faster-whisper trên giọng Việt.
- Lỗi 403 của `claude -p` (2026-09) còn hay không trên tài khoản dùng cho Nhịp.
- WCAG 2.3.3 (Animation from Interactions): trang W3C trả 403 khi tải, không trích được.
- Tệp này nằm trong `docs/` nên `npm run package` sẽ đưa vào gói (`tools/package.mjs:27`); không nằm trong danh sách tài liệu harness mà test kiểm (`tools/test.mjs:3222-3223`).

## 9. Nguồn ngoài (tài liệu chính thức, đọc 2026-12-05)

- MDN, View Transition API: https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API
- MDN, `Document.startViewTransition()` (Baseline 2025, Newly available): https://developer.mozilla.org/en-US/docs/Web/API/Document/startViewTransition
- MDN, `@view-transition` (Limited availability, cùng origin): https://developer.mozilla.org/en-US/docs/Web/CSS/@view-transition
- MDN, Web Animations API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API
- MDN, `prefers-reduced-motion` (Widely available từ 01/2020): https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion
- ONNX Runtime, Node.js (`onnxruntime-node`, Windows x64 CPU): https://onnxruntime.ai/docs/get-started/with-javascript/node.html
- whisper.cpp (MIT, CPU, binding JavaScript, mốc từng từ thử nghiệm): https://github.com/ggml-org/whisper.cpp
- faster-whisper (CTranslate2, Python, MIT, INT8 CPU, `word_timestamps`): https://github.com/SYSTRAN/faster-whisper
