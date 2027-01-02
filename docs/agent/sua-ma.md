# Sửa mã ứng dụng (js/, css/)

Đọc trước khi sửa `js/`, `css/` hoặc `index.html`. Nhiệm vụ chỉ là thêm nội dung lớp thì **không** sửa mã; hỏi người học trước. Kiến trúc: `ARCHITECTURE.md` (tổng thể & bất biến), `docs/ADR-001-kien-truc.md`.

## Quy trình Spec-First

- Sửa nhỏ không đổi hành vi (chữ, lỗi đánh máy, vá lỗi về đúng hành vi đã có) không cần Spec — ghi lý do 1 câu trong PR. Đổi hành vi hoặc tính năng mới (kể cả diff < 100 dòng): lập Spec theo `docs/SPEC-MAU.md` (lưu ở thư mục docs/specs/ theo mẫu `<YYYY-MM-DD>-<slug>.md`), đối chiếu `ARCHITECTURE.md` và `docs/api-may-chu.md`.
- Khi Spec ở `Draft`: tự do đọc mã, thử nghiệm và đo đạc trong `.tmp/` (chưa sửa mã sản phẩm).
- Khi chủ dự án đổi trạng thái sang `Approved`: triển khai đúng `REQ-*` đã duyệt; cấm xoá, nới hay thêm `skip` assertion để làm xanh test (đổi `REQ-*` phải hỏi duyệt lại).
- Báo xong bằng **Bảng Audit (Mục 6 `docs/SPEC-MAU.md`)**: mã `REQ-*`, tệp sửa, kết quả `npm run check`, xác nhận `git status --short` + `git diff --stat main...HEAD`, và mọi assertion đã đổi.

## Ràng buộc

- Chạy được cả `file://` (`index.html`): script cổ điển, mỗi tệp là một IIFE đăng ký vào `window.TA`. Không ES modules, framework, bundler hay dependency.
- **Tầng**: `core` ← `domain` ← `features` ← `app.js`. Tầng dưới không gọi tầng trên; thứ tự `<script>` trong `index.html` là thứ tự phụ thuộc.
- Thêm tệp: thêm `<script>` vào `index.html` đúng tầng (có test kiểm mọi tệp `js/`). Muốn test tệp `js/core` hoặc `js/domain` mới thì thêm vào mảng `FILES` trong `tools/test.mjs` cùng thứ tự.

## Mở rộng qua registry

Chữ ký đầy đủ ở đầu `js/core/registry.js` và `js/domain/srs.js`.

- `TA.registry.page({ id, path, title, nav?, render(ctx), mount?(root, ctx), focus?(ctx) })`: `focus` trả `true` bật chế độ tập trung (ẩn điều hướng, chân trang, tab bar).
- `TA.registry.sessionSection({ id, label, icon, order, count?(state, session), render({ state, session, query, today }), mount?(panelEl, routerCtx, session) })`: tab trong buổi học.
- `TA.registry.widget({ id, order, span, render({ state, today, ctx }), mount?(el, { state, today, ctx }) })`: khối trang chủ.
- `TA.registry.command({ id, label, icon, group, run })`: bảng lệnh Ctrl K.
- `TA.srs.register('fsrs', { label, schedule(srs, grade, today) })`: trả đủ `due, interval, reps, last, lapses`.

## Giao diện

- Dựng HTML bằng `` html`…` `` (tự escape). `raw()` chỉ cho chuỗi do mã tạo, không dùng cho dữ liệu người học/nội dung lớp.
- Gắn sự kiện qua `ctx.on(event, selector, fn)` (tự gỡ khi rời trang).
- Liên kết ngoài: khi lưu qua `TA.util.normalizeLink`, khi đặt `href` qua `TA.util.safeUrl`; trang ngoài chỉ mở bằng bấm trực tiếp từ gốc cố định + `encodeURIComponent` (mẫu: `js/features/mw.js`), không iframe/gọi mạng nền.
- Màu, cỡ chữ, khoảng cách lấy từ `css/tokens.css` (sáng + tối); `tools/tests/ui-polish.test.mjs` từ chối `#hex`, `rgb()`, `hsl()`, `%23` ở mọi `css/` khác. Dùng `var(--viz-1)`/`var(--viz-2)`, `var(--heat-0)`…`4`, `var(--scrim)`, `var(--shade)`, `var(--btn-shine)`, `var(--paper)`, `var(--chevron)`, `var(--track)`. Chữ ngữ nghĩa đạt ≥ 4,5:1 trên cả hai chế độ.
- Vùng bấm ≥ 24 × 24 px (WCAG 2.2 AA 2.5.8); nút cao 40 px (nhỏ 32 px). Vòng `:focus-visible` 2 px `var(--accent)` (`css/base.css`; sát nhau dùng `outline-offset: -2px`; ẩn trong nhãn dùng `:has(input:focus-visible)`).
- Bảng thu gọn cho cửa sổ PC hẹp/nửa màn hình (`<= 1040 px`): `class="table table--cards"` (`td-main`, `td-act`, `data-label`, `data-empty`). Thẻ giới thiệu rộng: `card--roomy`. Danh sách `.resource`: tên 1 dòng cắt `…`, dòng phụ xuống dòng đủ chữ. **Nhịp là ứng dụng PC (Windows/macOS), không thiết kế hay test kích thước điện thoại**: không cuộn ngang và không cắt `#main-nav` trên đủ độ phân giải PC (Zoom `683×384`, nửa màn hình `960×1080`, `1024×768`, dọc `1080×1920`, laptop `1280`–`1728` @100–150%/Retina, `1920×1080`/`1920×1200`, 2K `2560×1440`, Ultrawide `2560`/`3440`/`5120`, 4K `3840×2160`); mặc định nền sáng tĩnh.
- Nổi mọi trang ẩn khi Thi thật/in; bôi đen tạo thẻ (`js/features/shared/selection-card.js`) đặt pill tránh `.mw-sel` qua `TA.selCard.placePill`.
- Chuyển động (`js/core/motion.js`, `TA.motion`): tôn trọng `prefers-reduced-motion` và cài đặt; `ctx.animate` chỉ `true` khi chuyển route thật; màn thi tĩnh hoàn toàn.

### Chuẩn UI & chuyển động (`emilkowalski/skills`)

- `emil` (`https://github.com/emilkowalski/skills`) là chuẩn UI duy nhất; tập con áp dụng: `emil-design-eng`, `animate`, `choreograph`, `animation-performance`, `remove-animations`, `improve-animations`, `find-animation-opportunities`, `break-ui`, `fix-layout-shift`, `review-animations`, `learn-taste`, `animation-vocabulary`, `ask-emil` (bỏ phần di động vì là app PC).
- `AGENTS.md` và `docs/agent/sua-ma.md` **luôn thắng** ví dụ thư viện trong `emil`: **không dùng** `pick-ui-library`, `ask-sonner`, `animate-expo`, `write-swift`, React, Tailwind, Framer Motion, Base UI hay Vaul.
- Chuyển động UI: `ease-out` khi xuất hiện, ≤ 300 ms, chỉ animate `transform`/`opacity`, tắt trên thao tác lặp/phím tắt và giữ Thi thật tĩnh (Q4).
- Cảm giác chạm & ổn định bố cục: nhấn nhẹ (`scale(0.97)`), bọc `:hover` có đổi thị giác trong `@media (hover: hover) and (pointer: fine)`, tránh layout shift (`fix-layout-shift`), kiểm dữ liệu xấu nhất (`break-ui`).

## Dữ liệu & khoa học học tập

- Sửa state qua `TA.store.update(fn)` (ô tự lưu dùng `{ quiet: true }`). Bảo vệ biểu mẫu đang soạn bằng `ctx.guard(...)` (mẫu: `js/features/notes.js`).
- Đổi schema: tăng `SCHEMA` và thêm `migrations[SCHEMA]` trong `js/core/store.js`, kèm test.
- Chế độ máy chủ (`Nhip.cmd`, `js/core/remote.js`): chỉ `TA.store.update(fn)` / `TA.store.track(fn)` gửi ngay xuống SQLite theo bản ghi; thêm vùng dữ liệu gốc cần cập nhật `makeTracker` (`remote.js`), `tools/lib/db.mjs` và `tools/tests/server.test.mjs`.
- Bản ghi mới cần `id` ổn định; `reviewLog` chỉ `push`. Bài tập dùng `TA.exercises.doneDay(e)`; `correct == null` là chưa chấm (hiện `–`). Đồng bộ xem `docs/agent/dong-bo.md`.
- Kiểm thử cả `file://` và `node tools/server.mjs --data .tmp/du-lieu`.
- Tính năng học tập phải hợp `js/domain/principles.js` và `docs/khoa-hoc-hoc-tap.md` (tự kiểm tra, ôn giãn cách, phản hồi cụ thể, học từ lỗi).

## Kiểm thử

- `tools/test.mjs` chạy `js/core` + `js/domain` trong `vm` qua `loadApp({ files, window, globals })`. Test dùng `openDb()` phải đóng `h?.db?.close()` trong `finally` trước khi xoá thư mục với `maxRetries` (tránh `EPERM` Windows).
- Sửa `parseVocabLines` trong `js/domain/vocab.js` thì sửa đồng bộ `tools/lib/content.mjs`.
- **Nhịp kiểm thử nhanh**: khi đang lặp, chạy file test mục tiêu trước (`node --test tools/tests/<tệp>.test.mjs`, `node --test tools/test.mjs`); khi xong hẳn mới chạy `npm run check` 1 lần cuối.
- Kiểm UI mặc định bằng **Playwright 1-shot**: `engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` (26 độ phân giải PC + DPI/Zoom ở `tools/tests/e2e_chung.py`, sáng/tối + `file://`; lặp nhanh: `tools/ui-smoke.py --profile core`) và `engine/.venv/Scripts/python.exe tools/features-e2e.py` (4 khung PC: `960×1080`, `1366×768`, `1920×1080`, `2560×1440`); xem thủ công: `node tools/serve.mjs` (http://localhost:5173).
