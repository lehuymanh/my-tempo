# ADR-001: Kiến trúc web tĩnh, offline-first, dạng mô-đun cho Sổ học TOEIC

**Status:** Accepted
**Date:** 2026-09-24
**Deciders:** Chủ dự án (người học)

## Context

Cần một ứng dụng cá nhân để theo dõi khoá học TOEIC: lịch buổi học, nội dung bài học, ghi chú, bài tập + kết quả, sổ lỗi sai, từ vựng mới mỗi ngày và ôn tập ngắt quãng.

Ràng buộc:

- **Không build step, không server.** Mở bằng cách nhấp đúp `index.html` trên Windows (giao thức `file://`), chạy trên Edge/Chrome/Firefox.
- **Offline-first.** Dữ liệu ở máy người học; không tài khoản, không backend.
- **Dễ mở rộng.** Thêm trang, thêm mục trong buổi học, thêm widget trang chủ mà không phải sửa lõi.
- Một người dùng, dữ liệu dạng văn bản là chính (ước tính < 2 MB/năm), có thể đính kèm tệp (PDF, ảnh, audio).

## Decision

1. **Script cổ điển + namespace `window.TA`** thay cho ES modules. Mỗi tệp là một IIFE tự đăng ký vào `TA`.
2. **localStorage cho dữ liệu JSON** (qua một adapter lưu trữ có giao diện async), **IndexedDB cho tệp đính kèm**. Có xuất/nhập JSON để sao lưu.
3. **Hash router** (`#/calendar`, `#/session/:id`…).
4. **Registry cho tính năng:** `TA.registry.page()`, `.sessionSection()`, `.widget()`, `.command()`. Mỗi tính năng là một tệp tự đăng ký.
5. **Tầng nội dung dạng tệp cho agent** (bổ sung 2026-09-24). Agent không ghi được vào `localStorage`, nên nội dung lớp (bài học, từ vựng, bài tập có câu hỏi) được viết thành `content/sessions/<YYYY-MM-DD>-<slug>/session.json + lesson.md`. Tệp được kiểm tra bằng JSON Schema và quy tắc ngữ nghĩa (`tools/content.mjs`), rồi biên dịch thành `data/content.js` (`window.TA_CONTENT`, nạp bằng `<script>` nên chạy được qua `file://`). Khi khởi động, `content-sync.js` hợp nhất vào dữ liệu theo **quy tắc sở hữu**: nội dung sở hữu đề và tài liệu; người học sở hữu ghi chú, tiến độ ôn và kết quả. So sánh bằng `hash` từng mục; mục người học đã xoá thì bỏ qua. Chi tiết: `docs/agent/dong-bo.md`.
6. **Harness cho agent dạng bản đồ + công cụ tất định** (bổ sung 2026-09-24, bản 2). Xem mục "Harness cho agent" bên dưới.

## Options Considered

### Hệ mô-đun

#### Option A: ES modules (`<script type="module">`)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Thấp |
| Chạy qua `file://` | **Không.** Chrome/Edge chặn module script có origin `null` (CORS) |
| Scalability | Cao (import rõ ràng) |

**Pros:** Phụ thuộc tường minh, chuẩn hiện đại.
**Cons:** Bắt buộc chạy server cục bộ (Python/Node), trái ràng buộc "nhấp đúp là chạy".

#### Option B: Script cổ điển + namespace + registry ✅
| Dimension | Assessment |
|-----------|------------|
| Complexity | Thấp |
| Chạy qua `file://` | Có |
| Scalability | Trung bình–cao nhờ registry; thứ tự nạp nằm trong `index.html` |

**Pros:** Chạy mọi nơi (file://, GitHub Pages, server bất kỳ); không công cụ.
**Cons:** Phụ thuộc ngầm theo thứ tự `<script>`; không tree-shaking.

#### Option C: ES modules + bundler (Vite/esbuild) xuất 1 tệp
**Pros:** Tốt nhất về tổ chức mã. **Cons:** Thêm Node toolchain và bước build cho người dùng không lập trình.

### Lưu trữ

#### Option A: localStorage (JSON một khoá) ✅ cho dữ liệu chính
Đồng bộ, đơn giản, ~5 MB/origin — đủ cho vài năm dữ liệu văn bản. Được bọc trong `TA.storage` (async `load/save`) để đổi sang IndexedDB mà không chạm vào tính năng.

#### Option B: IndexedDB cho mọi thứ
Dung lượng lớn nhưng mã async phức tạp hơn và khó debug hơn cho dữ liệu nhỏ. **Dùng riêng cho tệp đính kèm** (Blob) — nơi dung lượng thực sự cần.

#### Option C: Backend/đồng bộ đám mây
Loại: vi phạm ràng buộc offline, không server.

## Trade-off Analysis

- Mất tính tường minh của `import` nhưng giữ được trải nghiệm "nhấp đúp là chạy". Bù lại bằng quy ước: tầng `core → domain → features → app`, mỗi tầng chỉ dùng tầng dưới, thứ tự nạp trong `index.html` phản ánh đúng tầng.
- localStorage có thể bị xoá khi người dùng dọn dữ liệu trình duyệt → trang chủ nhắc sao lưu nếu > 7 ngày chưa xuất; xuất/nhập JSON có kiểm tra phiên bản schema.
- Dữ liệu `file://` gắn với trình duyệt; đổi trình duyệt cần xuất/nhập.

## Kiến trúc tầng

```
index.html
└─ css/  tokens → base → components → pages
└─ js/
   core/     namespace, utils, html (template an toàn), markdown, events,
             storage (localStorage + IndexedDB files), store (state + migrations),
             registry, router, ui (toast, panel, confirm), charts (SVG)
   domain/   toeic (metadata 7 Part), srs (thuật toán), sessions, vocab,
             exercises, stats, backup, seed
   features/ dashboard, calendar, session/* (các section), vocab, review,
             practice, mistakes, progress, method, settings, not-found
   app.js    khởi động: load store → dựng shell → start router
```

### Mô hình dữ liệu

Phiên bản hiện tại là hằng `SCHEMA` trong `js/core/store.js`. Nguồn chuẩn của từng phần: `store.defaults()` và `store.defaultSettings()`, `sessions.blank()`, `vocab.add()`, `exercises.add()` và `exercises.newMistake()`, `srs.js` (`newSrs`, `reviewLog`), `content-sync.js` (các trường `content*`). Khối dưới đây chỉ là bản tóm tắt; khi lệch nhau, mã là chuẩn.

```
state = {
  version: SCHEMA, meta{ createdAt, updatedAt },
  settings:  { name, targetScore, baselineScore, examDate, classDays[], classTime, weeklyGoals{…},
               dailyNewLimit, dailyReviewLimit, reviewDirection, srsAlgorithm,
               theme /* 'light' mặc định | 'dark' | 'system' */, lastBackupAt, onboarded },
  sessions:  [{ id, date, time, title, parts[], status, goal, lesson{ content, resources[] },
               notes{ cues, main, summary }, reflection{ learned, unclear, next, confidence },
               attachments[], recalls[], contentId, material, contentHash, createdAt, updatedAt }],
  vocab:     [{ id, word, meaning, ipa, pos, example, collocations, note, tags[], date, sessionId, source,
               srs{ due, interval, ease, reps, lapses, last, seen, introduced },
               contentKey?, contentHash?, contentOwned?, createdAt, updatedAt }],
  exercises: [{ id, date, doneAt? /* ngày làm thật */, sessionId, title, kind, scope, total,
               correct /* null = chưa chấm */, predicted, minutes, listening, reading, status, dueDate, note,
               mistakes[{ id, q, qid?, errorType, chosen, answer, why /* người học tự viết */,
                          explain? /* giải thích của đề */, confident, fixed, cardId }],
               attempts[]?, instructions?, questions[]?, passages[]?,
               contentKey?, contentHash?, contentOwned?, createdAt, updatedAt }],
  reviewLog: [{ t, c /* cardId */, g /* grade */, i /* interval */, p /* interval trước */, r /* 1 = học lại */ }],
  daily:     { 'YYYY-MM-DD': { rv, ag, nw, sec } },
  contentSync: { hash, at }, contentIgnore: []
}
```

### Điểm mở rộng

| Muốn thêm | Làm gì |
|-----------|--------|
| Trang mới | Tạo `js/features/x.js` gọi `TA.registry.page({ id, path, nav, render })`, thêm 1 thẻ `<script>` |
| Mục mới trong buổi học | `TA.registry.sessionSection({ id, label, order, render })` |
| Widget trang chủ | `TA.registry.widget({ id, order, span, render })` |
| Lệnh trong bảng lệnh (Ctrl K) | `TA.registry.command({ id, label, run })` |
| Chế độ tập trung cho một trang | Thêm `focus(ctx) → boolean` vào định nghĩa trang; router bật `body.is-focus` khi hàm trả về `true` |
| Thuật toán ôn tập khác (vd. FSRS) | `TA.srs.register('fsrs', { schedule })`, chọn trong Cài đặt |
| Nâng schema | Tăng `SCHEMA` trong `js/core/store.js` và thêm `migrations[SCHEMA]` ngay trong tệp đó, kèm test trong `tools/test.mjs` |

## Harness cho agent

Việc agent làm nhiều nhất là đưa tài liệu lớp (DOCX, PDF, ảnh, đáp án đến sau) vào đúng buổi học. Bản 1 dồn mọi quy tắc vào một `AGENTS.md` dài khoảng 200 dòng, chép lại một phần trong `SKILL.md`, và dựa vào pandoc hoặc Python để đọc DOCX. Hệ quả: quy tắc trùng lặp dễ lệch nhau, bước dễ sai (đọc DOCX, chép tệp gốc, điền đáp án) phụ thuộc vào việc agent làm đúng từng chữ trong văn xuôi.

**Quyết định (bản 2):**

| Thành phần | Cách làm |
| --- | --- |
| `AGENTS.md` | Bản đồ khoảng 100 dòng, luôn được nạp (`CLAUDE.md` nhập bằng `@AGENTS.md`): dự án, lệnh, thư mục, ranh giới, điều kiện hoàn thành, và trỏ tới tài liệu chi tiết |
| `docs/agent/them-bai-hoc.md` | Quy trình chuẩn **duy nhất** cho thêm nội dung; `docs/agent/dong-bo.md`, `docs/agent/sua-ma.md` chỉ đọc khi cần (nạp dần theo nhu cầu) |
| Skill `/them-bai-hoc` | Nạp sẵn `node tools/content.mjs status` và một danh sách kiểm tra trỏ về quy trình chuẩn; không chép lại quy tắc |
| Công cụ tất định | `status`, `read` (DOCX → Markdown bằng zip/deflate có sẵn trong Node, không cần pandoc/Python), `attach` (chép tệp gốc + `resources`), `answers` (điền đáp án theo số câu, ghi `answerSource`) |
| Quy tắc cứng được máy kiểm tra | Quyền `deny` cho `Edit(data/content.js)`; validator bắt `answerSource: "tro-ly"` phải có tiền tố cảnh báo trong `explain`; lỗi schema nói cách sửa và trỏ tới mẫu |
| Hook `PostToolUse` | Build sau mỗi lần sửa `content/`; đạt thì trả một dòng ngữ cảnh, lỗi thì tối đa 20 dòng theo tệp |
| Mẫu chuẩn | `content/examples/` phủ Part 1–7 thay cho văn xuôi dài về trường hợp đặc biệt |
| Eval | `tools/evals/`: 8 kịch bản (S1–S8), chấm bằng mã; bộ chấm được kiểm tra với lời giải mẫu, lời giải thay thế hợp lệ và lỗi cố ý trong `npm run check` |

**Không làm** (quá mức cho ứng dụng một người dùng): tệp tiến độ nhiều phiên, CI, chấm bằng LLM, hook `SessionStart` (skill đã nạp `status`), máy chủ MCP riêng (cần cấu hình và không dùng chung được cho Codex, Cursor).

**Căn cứ:** Anthropic, "Building effective agents" (2024), "Writing effective tools for AI agents", "Effective context engineering for AI agents", "Equipping agents for the real world with Agent Skills", "Effective harnesses for long-running agents" (2025), "Demystifying evals for AI agents" (2026); OpenAI, "Harness engineering" (2026); tài liệu Claude Code (best practices, memory, skills, hooks); agents.md.

**Hệ quả:** sửa quy trình chỉ ở một tệp; bước dễ sai được công cụ làm và test giữ đúng. Đổi `AGENTS.md`, `docs/agent/`, skill hoặc `tools/` thì chạy lại eval (`tools/evals/README.md`) và giữ tài liệu khớp với `node tools/content.mjs help`.

## Consequences

- **Dễ hơn:** thêm tính năng bằng một tệp; chạy ở bất kỳ đâu; không phụ thuộc.
- **Khó hơn:** đồng bộ nhiều thiết bị (phải xuất/nhập); kiểm thử tự động cần trình duyệt.
- **Cần xem lại:** nếu dữ liệu vượt ~3 MB → chuyển adapter chính sang IndexedDB; nếu cần đồng bộ → thêm adapter đồng bộ (vd. tệp JSON qua File System Access API).
- **Đã xem lại (2026-09-25, ADR-003 quyết định 3):** đo được dữ liệu vượt trần `localStorage` ở khoảng buổi 76, nên thêm adapter thứ hai: máy chủ cục bộ `tools/server.mjs` + `node:sqlite` (`js/core/remote.js` thay `TA.storage.main`, `TA.storage.files` khi trang được phục vụ từ máy chủ). Kiến trúc script cổ điển và đường mở bằng `file://` giữ nguyên.

## Action Items

1. [x] Dựng core (namespace, store, router, registry, ui)
2. [x] Domain: SRS, sessions, vocab, exercises, stats, backup
3. [x] Features: trang chủ, lịch, buổi học, từ vựng, ôn tập, bài tập, lỗi sai, tiến độ, phương pháp, cài đặt
4. [x] Theo dõi dung lượng localStorage (hiển thị trong Cài đặt)
5. [x] Tầng nội dung + harness cho agent (content/, tools/, AGENTS.md, hook, skill)
6. [x] Harness bản 2: AGENTS.md dạng bản đồ, `docs/agent/`, lệnh `status`/`read`/`attach`/`answers`, mẫu Part 1–7, eval có bộ chấm bằng mã
7. [ ] Cân nhắc thuật toán FSRS khi có đủ lịch sử ôn tập (> 1.000 lượt)
8. [ ] Nếu cần dùng nhiều thiết bị: adapter đồng bộ qua tệp JSON (File System Access API)
