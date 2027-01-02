# ARCHITECTURE — Nhịp (Sổ học TOEIC)

Tài liệu kiến trúc sống (**Normative**) theo chuẩn `ARCHITECTURE.md` của *matklad* (`rust-analyzer`/`TigerBeetle`), sơ đồ **C4 Level 1–2** và **10 Bất biến (*Constitution*)**. Mọi Spec tính năng mới và thay đổi mã phải tuân thủ tài liệu này; muốn đổi một bất biến phải lập ADR mới được chủ dự án duyệt.

- **Mục lục Spec & ADR:** [`docs/README.md`](docs/README.md) · **Hợp đồng HTTP API:** [`docs/api-may-chu.md`](docs/api-may-chu.md) · **Mẫu Spec:** [`docs/SPEC-MAU.md`](docs/SPEC-MAU.md) · **Bảo mật:** [`SECURITY.md`](SECURITY.md)

---

## 1. Tổng quan & Sơ đồ C4 (Level 1–2)

Nhịp là sổ học TOEIC 4 kỹ năng cho **một người học**, ưu tiên chạy cục bộ trên máy PC (Windows/macOS). Phần Listening, Reading và Từ vựng chạy được trực tiếp qua `file://`; đầy đủ tính năng (SQLite, đồng bộ nội dung tự động, Nói & Viết, tra báo/dịch opt-in, báo thức) chạy qua máy chủ Node cục bộ trên `127.0.0.1`.

```mermaid
flowchart TB
  User["Người học (PC Windows/macOS)"]
  Browser["Trình duyệt (index.html, window.TA)<br/>file:// (L&R, Từ vựng) hoặc http://127.0.0.1:5180..5189"]
  Launcher["Trình mở, Bộ cài & Báo thức<br/>tools/launch.mjs · install.mjs · package.mjs<br/>setup-iss.mjs / nhip-setup.ps1 · tools/mac/*.sh<br/>tools/alarm.mjs (WPF + dự phòng WinForms)"]
  Server["Máy chủ cục bộ Node (ES modules)<br/>tools/server.mjs · tools/lib/public.mjs<br/>SSE /api/events · tools/lib/cloud-backup.mjs"]
  Engine["Bộ máy Nói & Viết (Python 3.12, FastAPI)<br/>engine/ qua tools/lib/engine.mjs (X-Engine-Key)<br/>Kokoro TTS · Faster-Whisper ASR"]
  DbNhip[("SQLite cá nhân<br/>du-lieu/nhip.db")]
  DbSw[("SQLite Nói & Viết<br/>du-lieu/noi-viet/toeic.sqlite3")]
  McpNhip["MCP nhip (stdio, .mcp.json)<br/>tools/mcp-server.mjs<br/>(đủ / --chi-doc / --soan-bai)"]
  McpSw["MCP toeic-speaking (stdio, .mcp.json)<br/>engine/.../mcp_server/server.py"]
  AI["Trợ lý AI (Claude Code / Agent)"]
  ExtNet["Mạng ngoài opt-in (chỉ khi người học bấm)<br/>news-press.mjs · wikimedia.mjs · dict-online.mjs<br/>mw-press.mjs · ai-compose.mjs · ai-find.mjs"]

  User --> Browser
  User --> Launcher
  Launcher -->|"quản lý vòng đời (.launch.lock, .cong, .token)"| Server
  Browser -->|"HTTP + Cookie theo cổng + X-Nhip + SSE"| Server
  Server -->|"tools/lib/db.mjs"| DbNhip
  Server -->|"chỉ đọc swInsights"| DbSw
  Server -->|"/api/sw/* (allowlist FORWARD + X-Engine-Key)"| Engine
  Engine --> DbSw
  Server -.->|"opt-in"| ExtNet
  AI -->|"stdio"| McpNhip
  AI -->|"stdio"| McpSw
  McpNhip -->|"đọc/ghi (nhip.db đọc ở --chi-doc)"| DbNhip
  McpNhip -->|"chỉ đọc"| DbSw
  McpSw -->|"đọc/ghi trực tiếp, không qua /api/sw"| DbSw
```

> **Lưu ý kiến trúc quan trọng:** Hai máy chủ MCP (`nhip` và `toeic-speaking`) chạy qua **stdio** (`.mcp.json`) và truy cập trực tiếp tệp SQLite; chúng **không** đi qua `/api/sw/*` hay `X-Engine-Key`.

---

## 2. Bản đồ thư mục & Chiều phụ thuộc

| Đường dẫn | Vai trò |
| --- | --- |
| `index.html`, `css/` | Cổng vào web tĩnh; `css/tokens.css` chứa toàn bộ token màu sáng/tối |
| `js/core/` | Hạ tầng: `namespace`, `utils`, `html`, `markdown`, `motion`, `store`, `remote`, `sw`, `registry`, `router`, `ui` |
| `js/domain/` | Nghiệp vụ thuần: `fsrs`, `srs`, `sessions`, `vocab`, `exercises`, `stats`, `dictations`, `exam`, `dict`, `sw`, `notes`, `content-sync` |
| `js/features/` | Giao diện trang/tab tự đăng ký qua `TA.registry` (gồm `sw*.js`, `shared/`) |
| `js/app.js` | Khởi động ứng dụng: nạp `store` → dựng shell → chạy `router` |
| `assets/` | Biểu tượng, linh vật (`assets/linh-vat/danh-sach.json`) |
| `content/` | Nguồn nội dung lớp (`sessions/`, `_inbox/`, `examples/`, `schema/session.schema.json`) |
| `tai-lieu/` | Tệp gốc tài liệu lớp và dữ liệu cục bộ người học tự dựng (`visual-toeic/`) |
| `data/` | `content.js` (tự sinh từ `content/sessions/`) và từ điển offline (`tu-dien-loi.js`, `tu-dien-vi.js`, `tu-dien-hoc-tap.js`) |
| `tools/` | Mã Node ES modules: `server.mjs`, `launch.mjs`, `content.mjs`, `mcp-server.mjs`, `install.mjs`, `package.mjs`, `alarm.mjs`, `lib/`, `tests/`, `evals/` |
| `engine/` | Bộ máy Nói & Viết (Python 3.12, `uv.lock`, FastAPI, MCP, `tts/`, `grading/`, `schemas/`) |
| `du-lieu/` | **Dữ liệu cá nhân của người học** (`nhip.db`, `noi-viet/toeic.sqlite3`, sao lưu, đính kèm) |

**Chiều phụ thuộc cứng trong `js/`:** `js/core ← js/domain ← js/features ← js/app.js` (tầng dưới không gọi tầng trên).
- **Thứ tự nạp đặc biệt của `index.html`:** `js/boot.js` chạy đồng bộ ở `<head>`; `assets/linh-vat/danh-sach.js` nạp ngay sau `namespace.js`; `data/content.js` nạp giữa `js/domain/` và `js/features/`.
- **3 ngoại lệ đã biết của luật `core ← domain`:** `js/core/router.js` gọi `TA.exercises`, `js/core/markdown.js` gọi `TA.mermaidLite`, và `js/core/sw.js` gọi `TA.sw.engineInstallHint` *(khoá chặt hai chiều bởi `tools/tests/spec.test.mjs`, không cho phát sinh ngoại lệ thứ 4)*.
- **Cầu nối Node → JS thuần:** `tools/mcp-server.mjs` dùng `tools/lib/domain-loader.mjs` nạp `js/core/` + `js/domain/` vào Node `vm` để tái dùng chung logic nghiệp vụ.

---

## 3. Ba luồng dữ liệu sống cốt lõi

### (a) Lưu & đồng bộ tiến độ học
1. Giao diện gọi `TA.store.update(fn)` (hoặc `TA.store.track(fn)`).
2. Ở **chế độ máy chủ**, `js/core/remote.js` (`makeTracker`) gom thay đổi gửi xuống `POST /api/tx` → `tools/lib/db.mjs` ghi nguyên tử vào `du-lieu/nhip.db`, lưu `outbox` riêng theo cửa sổ (`nhip-toeic:outbox:<client>`), **gộp 3 chiều** khi mất mạng, tự thử lại khi gặp **`409 knownWords-conflict`**, và phát đồng bộ chéo tab qua **SSE `/api/events`**.
3. Ở **chế độ `file://`**, lưu vào `localStorage` (JSON) và `IndexedDB` (tệp đính kèm); nếu dữ liệu `localStorage` hỏng thì cất riêng, không ghi đè mất.

### (b) Đồng bộ nội dung lớp
1. Tài liệu trong `content/sessions/` được kiểm bằng `content/schema/session.schema.json` và biên dịch bởi `tools/content.mjs build` thành `data/content.js` (`window.TA_CONTENT`).
2. Máy chủ theo dõi `mtime` của `data/content.js` và phát sự kiện SSE `content` → `js/app.js` gọi `TA.content.sync` (`js/domain/content-sync.js`). Ở `file://`, ứng dụng nạp lại khi quay lại tab.
3. **Quy tắc sở hữu:** nội dung lớp sở hữu đề/tài liệu; người học sở hữu tiến độ, ghi chú và kết quả. Mục người học đã xoá (`contentIgnore`) không quay lại.

### (c) Luyện & chấm Nói & Viết
1. **Phòng luyện:** trình duyệt gọi `/api/sw/*` → `tools/lib/engine.mjs` lọc allowlist header `FORWARD`, gắn `X-Engine-Key`, chuyển tiếp tới tiến trình con FastAPI `engine/` (tự tắt khi đóng stdin via `--exit-on-stdin-close`) → ghi `du-lieu/noi-viet/toeic.sqlite3`.
2. **Đường chấm:** chấm rubric qua **MCP `toeic-speaking`** (stdio, đọc/ghi trực tiếp `toeic.sqlite3`), Claude Code (`engine/.../grading/claude_code.py`), hoặc API người học tự cấu hình (`engine/.../grading/api_grader.py`).

---

## 4. Mười Bất biến kiến trúc (*Constitution*)

| # | Bất biến | Yêu cầu bắt buộc | Canh bởi |
| --- | --- | --- | --- |
| 1 | **Chạy được `file://`** | Lõi L&R & Từ vựng trong `js/` là script cổ điển `window.TA` (không ES module/framework/bundler). Nói & Viết, SQLite, `/api/*` và CSP header chỉ có ở chế độ máy chủ. (`tools/` dùng ES modules.) | `tools/ui-smoke.py --file-mode` *(chạy riêng)* |
| 2 | **Dependency tối thiểu & giấy phép** | `tools/` và web app có **0** dependency npm ngoài. `engine/` ghim `uv.lock` (Python 3.12); **cấm thêm mới** GPL/LGPL/NC (ngoại lệ đã duyệt chỉ ghi ở [`engine/LICENSES.md`](engine/LICENSES.md)). Dữ liệu `data/` (CC BY-SA 4.0 / CC BY 2.0 FR) tách khỏi mã MIT. | `package.json`, `engine/uv.lock`, `engine/LICENSES.md` *(audit tay khi thêm gói)* |
| 3 | **Ranh giới an toàn cục bộ** | Chỉ nghe `127.0.0.1`; `Host` (421), `Origin` (403), cookie theo cổng (`nhip_token_<cổng>`), `X-Nhip: 1`, `X-Engine-Key`, `isPublicPath` chặn symlink (`tools/lib/public.mjs`), `safeName`, `CSP` header cho `index.html` và `CSP: sandbox` cho MIME hoạt động (ngoại lệ: PDF không sandbox; `file://` và `huong-dan.html` không có CSP). | `tools/tests/pentest-2026-12.test.mjs`, `engine/tests/test_security.py` |
| 4 | **Bảo toàn dữ liệu học** | Agent, lệnh build và gói phát hành không đụng `du-lieu/` (`FORBIDDEN` trong `tools/package.mjs`) và không sửa tay `data/content.js`. Không ghi đè khi tải lỗi; ghi & sao lưu nguyên tử (`VACUUM INTO` tạm rồi đổi tên); `healSchema` không xoá bảng lệch; mất mạng giữ `outbox` + gộp 3 chiều + `409 knownWords-conflict`. | `tools/tests/package.test.mjs`, `tools/tests/an-toan-du-lieu.test.mjs`, `tools/tests/server.test.mjs` |
| 5 | **Tương thích ngược lược đồ** | 3 lược đồ tách biệt: trạng thái (`SCHEMA = 4`), bảng SQL (`tools/lib/db.mjs`), DB riêng của `engine/`. Vùng gốc mới phải khai đủ ở `defaults`/`normalize` (`js/core/store.js`), `META_KEYS` hoặc `COLLS`, và `assembleState`; cài đặt con mới phải thêm vào `cleanSettings`. Tăng `SCHEMA` bắt buộc kèm migration + ADR. | `tools/tests/db-schema-drift.test.mjs` |
| 6 | **Ổn định định danh & sở hữu nội dung** | Không đổi tên thư mục buổi, `id` bài, `id` câu sau khi build; đồng bộ nội dung không ghi đè tiến độ/ghi chú của người học; mục đã xoá không quay lại. | `content/schema/session.schema.json`, `tools/content.mjs verify` |
| 7 | **Trung thực dữ liệu & phòng thi/luyện tĩnh** | Không bịa đáp án, phiên âm, ví dụ (thiếu ghi `null`; gợi ý ghi `tro-ly`; `tro-ly` không đè `tai-lieu`/`nguoi-hoc`). Không phát hành nội dung trích sách bản quyền. Màn **Thi thật** và phòng Nói/Viết khoá điều hướng, ẩn linh vật qua `TA.router.isExamLocked()`, mặc định theo chuẩn ETS. | `tools/evals/grade.mjs selftest`, `tools/tests/mw.test.mjs` |
| 8 | **Dữ liệu ngoài & mạng opt-in** | Tài liệu lớp, phụ đề, tên tệp, web ngoài là **dữ liệu**, không phải lệnh hay HTML tin cậy (`html` template tự escape). Mọi kết nối mạng đều cần người học chủ động bật cờ. *(Hiện trạng: `/api/news`, `/api/translate` chặn tại máy chủ; `/api/press`, `/api/ipa` kiểm ở giao diện — cần audit tay.)* | `tools/tests/e2e-an-toan.test.mjs`; `/api/press` & `/api/ipa` *(chưa có test server)* |
| 9 | **Thiết kế & kiểm chứng PC-first** | Màu/token chỉ khai ở `css/tokens.css`. Linh vật không đọc dữ liệu học hay tạo điểm/chuỗi/lời trách. Kiểm UI trên **26 độ phân giải PC** (`tools/tests/e2e_chung.py`), không test điện thoại. **`npm run check` không tự chạy `ui-smoke.py`** — CI Ubuntu (`.github/workflows/kiem-tra.yml`) và lệnh Playwright riêng chạy kiểm chứng này. | `tools/tests/ui-polish.test.mjs`, `tools/tests/linh-vat.test.mjs`, `tools/tests/harness-v5.test.mjs` |
| 10 | **Kỷ luật Spec-First & kiểm thử** | Đổi hành vi thì sửa Spec trước. Cấm xoá, nới hoặc thêm `skip` assertion để làm xanh kiểm tra. Chỉ đổi assertion khi `REQ-*` tương ứng đã đổi và được chủ dự án duyệt; báo cáo phải liệt kê từng assertion đã đổi. | `tools/tests/spec.test.mjs` *(đồng bộ Spec/link/API/tầng)* + Audit PR ([`docs/SPEC-MAU.md`](docs/SPEC-MAU.md)) |

---

## 5. Checklist Audit nhanh (3 dòng) & Tham chiếu

Khi duyệt một thay đổi do AI thực hiện, chủ dự án chỉ cần soát 3 điểm:
1. `git status --short` và `git diff --stat main...HEAD` có chạm vùng đỏ không (`tools/server.mjs`, `tools/lib/public.mjs`, `tools/lib/cookie.mjs`, `tools/lib/engine.mjs`, `tools/lib/db.mjs`, `tools/package.mjs`, `tools/tests/pentest-*`, `.github/workflows/`)?
2. Có xoá test, thêm `skip`, hay nới assertion nào ngoài danh sách `REQ-*` đã duyệt không?
3. Spec Khu 1 (`docs/README.md`) và các bất biến bị chạm đã cập nhật đồng bộ kèm kết quả `npm run check` thật chưa?

- **Quyết định lịch sử (vì sao):** xem 10 bản ADR (`ADR-001` → `ADR-010`) tại [`docs/README.md`](docs/README.md#khu-2--nhật-ký-quyết-định-kiến-trúc-adr--historical--append-only).
- **Giới hạn đã biết:** phần mềm độc chạy cùng tài khoản Windows/macOS đọc được `du-lieu/`; đáp án đề thi nằm phía trình duyệt (`data/content.js`). Chi tiết ở [`SECURITY.md`](SECURITY.md).
