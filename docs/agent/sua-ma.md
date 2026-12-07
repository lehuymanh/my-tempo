# Sửa mã ứng dụng (js/, css/)

Đọc trước khi sửa `js/`, `css/` hoặc `index.html`. Nhiệm vụ chỉ là thêm nội dung lớp thì **không** sửa mã; hỏi người học trước. Lý do kiến trúc: `docs/ADR-001-kien-truc.md`.

## Ràng buộc

- Chạy bằng nhấp đúp `index.html` (`file://`): script cổ điển, mỗi tệp là một IIFE tự đăng ký vào `window.TA`. Không ES modules, không framework, không bundler, không dependency.
- **Tầng**: `core` ← `domain` ← `features` ← `app.js`. Tầng dưới không gọi tầng trên. Thứ tự `<script>` trong `index.html` là thứ tự phụ thuộc (core → domain → `data/content.js` → features → app).
- Thêm tệp: thêm đúng một `<script>` vào `index.html` đúng tầng (có test kiểm tra mọi tệp `js/` và thứ tự tầng). Muốn test tệp `js/core` hoặc `js/domain` mới thì thêm vào mảng `FILES` trong `tools/test.mjs`, cùng thứ tự với `index.html`.

## Mở rộng qua registry, không sửa lõi

Chữ ký đầy đủ ở đầu `js/core/registry.js` và `js/domain/srs.js`.

- `TA.registry.page({ id, path, title, nav?, render(ctx), mount?(root, ctx), focus?(ctx) })`. `focus` trả về `true` thì bật chế độ tập trung (ẩn điều hướng, chân trang, tab bar), như khi ôn thẻ hoặc đang làm bài.
- `TA.registry.sessionSection({ id, label, icon, order, count?(state, session), render({ state, session, query, today }), mount?(panelEl, routerCtx, session) })`: tab trong trang buổi học.
- `TA.registry.widget({ id, order, span, render({ state, today, ctx }), mount?(el, { state, today, ctx }) })`: khối trên trang chủ.
- `TA.registry.command({ id, label, icon, group, run })`: bảng lệnh Ctrl K.
- `TA.srs.register('fsrs', { label, schedule(srs, grade, today) })`: thuật toán ôn khác. `schedule` phải trả về đủ `due, interval, reps, last, lapses`, vì các hàm thống kê đọc những trường này.

## Giao diện

- Chỉ dựng HTML bằng thẻ mẫu `` html`…` `` (tự escape). `raw()` chỉ cho chuỗi do mã tạo ra, không bao giờ cho dữ liệu người học hay nội dung lớp.
- Gắn sự kiện bằng `ctx.on(event, selector, fn)`; tự gỡ khi rời trang.
- Liên kết do người học hoặc nội dung đưa vào: khi lưu dùng `TA.util.normalizeLink` (thêm `https://`, từ chối `C:…`, `javascript:`), khi đặt vào `href` luôn qua `TA.util.safeUrl` (Markdown cũng dùng hàm này).
- Màu, cỡ chữ, khoảng cách lấy từ `css/tokens.css` (sáng + tối); không hard-code màu nơi khác (test trong `tools/tests/ui-polish.test.mjs` từ chối `#hex`, `rgb()`, `hsl()`, `%23` trong ảnh nhúng ở mọi tệp `css/` khác). Một màu nhấn (xanh mòng két). Màu biểu đồ `--viz-1`/`--viz-2` đã kiểm tra an toàn cho người mù màu; lịch nhiệt `--heat-0…4` một sắc, bậc 1 ≥ 2:1 so với nền thẻ.
- Lớp phủ và vật liệu dùng chung, cũng ở `tokens.css`: `var(--scrim)` (nền mờ sau panel, hộp thoại), `var(--shade)` (pha tối nút đặc khi rê chuột), `var(--btn-shine)`, `var(--paper)` (giấy in, luôn trắng), `var(--chevron)` (mũi tên của `<select>`, đổi theo chế độ), `var(--track)` (phần trống của thanh tiến độ).
- Chữ ngữ nghĩa (`var(--danger)`, `var(--warn)`, `var(--good)`, `var(--info)`, `var(--accent-text)`) đạt 4,5:1 trên mọi bề mặt ở cả hai chế độ, kể cả chip nền `*-soft` chồng lên `--surface-3`; đổi một màu thì chạy lại test `ui-polish` (tính tương phản thật).
- Vùng bấm ≥ 24 × 24 px (WCAG 2.2 AA 2.5.8) cho mọi thứ bấm được, kể cả liên kết chữ đứng riêng (đường dẫn, chân trang), `summary`, ô tick; nút cao bằng ô nhập (40 px, bản nhỏ 32 px).
- Vòng focus: `:focus-visible` 2 px `var(--accent)` (`css/base.css`); phần tử nằm sát nhau (tab, mục menu) dùng `outline-offset: -2px` để vòng không bị cắt hay đè mục bên cạnh; ô nhập ẩn trong nhãn (`label.btn`, `.dropzone`) dùng `:has(input:focus-visible)`.
- Bảng nhiều cột thành thẻ trên điện thoại: `class="table table--cards"`, ô chính `td-main`, ô nút `td-act`, ô số liệu có `data-label` (ô trống thêm `data-empty`). Thẻ nội dung chính của trang giới thiệu (làm bài, chép chính tả): `card--roomy`. Danh sách tệp `.resource`: chỉ tên chính một dòng cắt bằng …, dòng phụ xuống dòng đủ chữ.
- Mặc định giao diện **sáng**, nền tĩnh, ít trang trí để dễ tập trung; chế độ tối vẫn giữ cho ai chọn. Không có cuộn ngang ở 375 px.
- Trang ngoài chỉ mở bằng liên kết hoặc cửa sổ do người học bấm, từ gốc cố định cộng `encodeURIComponent` của chữ đã làm sạch (mẫu: `js/features/mw.js`, tra nhanh Merriam-Webster); không iframe trang lạ, không gọi mạng nền.
- Tính năng nổi trên mọi trang ẩn khi Thi thật và khi in. Bôi đen tạo thẻ (`js/features/shared/selection-card.js`) đặt pill tránh đè `.mw-sel` (qua `TA.selCard.placePill`).
- Chuyển động (`js/core/motion.js`, `TA.motion`): tôn trọng `prefers-reduced-motion` và cài đặt hiệu ứng; `ctx.animate` chỉ là `true` khi chuyển route thật (không animate lại khi đồng bộ nền hay lưu tại chỗ); màn thi giữ tĩnh hoàn toàn.

### Chuẩn UI & chuyển động (`emilkowalski/skills`)

- Bộ kỹ năng `emil` (`https://github.com/emilkowalski/skills`, đồng bộ trên cả Antigravity và Claude Code) là **chuẩn thiết kế & hoàn thiện UI duy nhất** cho Nhịp.
- **Tập con Web/CSS/UX áp dụng:** `emil-design-eng`, `animate`, `choreograph`, `animation-performance`, `remove-animations`, `improve-animations`, `find-animation-opportunities`, `break-ui`, `fix-layout-shift`, `mobile-native`, `review-animations`, `learn-taste`, `animation-vocabulary`, `ask-emil`.
- **Nguyên tắc chống xung đột (ưu tiên tuyệt đối):** `AGENTS.md` và `docs/agent/sua-ma.md` **luôn thắng** mọi ví dụ thư viện/framework mặc định trong `emil`.
  - **Không dùng** `pick-ui-library`, `ask-sonner`, `animate-expo`, `write-swift`; không đưa React, Tailwind, Framer Motion, Base UI hay Vaul vào Nhịp. Mọi nguyên tắc của Emil được dịch sang CSS thuần + `css/tokens.css` + WAAPI / `TA.motion`.
  - Chuyển động UI: `ease-out` cho phần tử xuất hiện, thời lượng ≤ 300 ms, chỉ animate thuộc tính composite (`transform`, `opacity`), tắt chuyển động trên thao tác lặp tần suất cao/phím tắt và giữ màn Thi thật tĩnh hoàn toàn (Q4).
  - Cảm giác chạm & ổn định bố cục: phản hồi nhấn nhẹ (`scale(0.97)`), bọc `:hover` bằng `@media (hover: hover)` khi có thay đổi thị giác, tránh layout shift khi dữ liệu/ảnh nạp (`fix-layout-shift`), kiểm dữ liệu xấu nhất (tên dài, nhãn dài, số lớn, danh sách rỗng theo `break-ui`).

## Dữ liệu

- Sửa state qua `TA.store.update(fn)`. Ô gõ tự lưu dùng `{ quiet: true }` để trang không vẽ lại. Bảo vệ biểu mẫu đang soạn dở khỏi rời trang hoặc đồng bộ nền bằng `ctx.guard(...)` (mẫu: `js/features/notes.js`).
- Đổi cấu trúc dữ liệu: tăng `SCHEMA` và thêm `migrations[SCHEMA]` trong `js/core/store.js`, kèm test.
- Chế độ máy chủ (`Nhip.cmd`, `js/core/remote.js`): chỉ những gì ghi qua `TA.store.update(fn)` hoặc `TA.store.track(fn)` được gửi ngay xuống SQLite theo bản ghi; sửa trạng thái ở chỗ khác chỉ được bắt bởi lượt quét lúc rảnh (≥ 60 giây). Hàm đổi hàng loạt ngoài `update` (như content-sync) bọc trong `TA.store.track`.
- Bản ghi mới cần `id` ổn định; `reviewLog` chỉ `push` thêm (thay cả mảng là ghi lại toàn bộ). Thêm vùng dữ liệu mới ở gốc trạng thái thì thêm cả vào bộ theo dõi (`makeTracker` trong `remote.js`), `tools/lib/db.mjs` và `tools/tests/server.test.mjs`.
- Kiểm tra cả hai cách mở: `file://` (localStorage) và `node tools/server.mjs --data .tmp/du-lieu`.
- Bài tập: `doneAt` là ngày làm thật (thống kê hoạt động dùng `TA.exercises.doneDay(e)` = `doneAt || date`). `correct == null` nghĩa là **chưa chấm**: không tính vào tỉ lệ đúng và hiện `–` thay cho 0.
- Đồng bộ nội dung lớp và quy tắc sở hữu: `docs/agent/dong-bo.md`.

## Khoa học học tập

Tính năng mới phải hợp với các nguyên tắc trong `js/domain/principles.js` và `docs/khoa-hoc-hoc-tap.md`: tự kiểm tra, ôn giãn cách, phản hồi cụ thể, học từ lỗi. Không lấy "đọc lại / tô sáng" làm cách ôn chính (Dunlosky et al., 2013 xếp loại hiệu quả thấp).

## Kiểm thử

- `tools/test.mjs` nạp `js/core` + `js/domain` vào ngữ cảnh `vm` qua `loadApp({ files, window, globals })`; không cần trình duyệt. Test mở SQLite tạm trên đĩa qua `openDb()` phải đóng `h?.db?.close()` trong `finally` rồi mới xoá thư mục với `maxRetries` (tránh `EPERM` trên Windows).
- Có thay đổi ở `js/core` hoặc `js/domain` thì thêm test. Công cụ trong `tools/` được test trên bản sao tạm của dự án.
- `parseVocabLines` trong `js/domain/vocab.js` (ô "Nhập nhiều từ") và trong `tools/lib/content.mjs` (lệnh `vocab`) là cùng một lõi: sửa bên này thì sửa bên kia; test "Nhập nhiều từ: app và CLI đọc giống nhau" so hai bên.
- Chạy `npm run check`. Kiểm tra giao diện mặc định bằng **Playwright 1-shot** (`engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` — tự mở máy chủ tạm, quét sáng/tối × `1366`/`1920`/`375` px + `file://`, tiết kiệm token ~6–30× và khớp `engine/uv.lock`/CI; chỉ dùng `agent-browser` khi cần khám phá tương tác từng bước chưa biết selector). Xem thủ công: `node tools/serve.mjs`, mở http://localhost:5173.
