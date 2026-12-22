# Kế hoạch Nhịp `v2.5.0` — Lộ trình v8 (Hoàn thiện toàn diện)

> Phụ lục chi tiết của [`docs/ke-hoach.md`](ke-hoach.md). Trạng thái từng chặng chỉ ghi ở đó. Tệp này lập trước bản 2.5.0, nên số dòng, phiên bản dự kiến và một số quyết định (vd. tốc độ "Nghe chậm" mặc định) đã khác mã hiện tại.

- **Ngày lập:** 2026-12-14, trên nhánh `plan_luyen_noi_viet` @ `6bdbfda` (sau phát hành `v2.4.0`).
- **Mục tiêu:** Khép kín ứng dụng luyện TOEIC 4 kỹ năng (Từ vựng · Listening & Đề thi · Speaking & Writing) trên nền tảng kiến trúc sạch, vá dứt điểm toàn bộ lỗi bảo mật/dữ liệu/đồng thời phát hiện trong audit mã nguồn, và điều phối **Gemini 4 Hydrogen** qua `/swarm` (`@coordinator` = **Gemini 4 Neon**).
- **Đối chiếu lộ trình `docs/luu-tru/ke-hoach-v7.md` (dừng ở `v2.2.0`):**
  - **Đã hoàn thành (`v2.2.2 → v2.4.0`):** `v7-0` (bản vá không mất dữ liệu, nhãn bộ từ trung thực, `get_grading_guide`, Q8 Writing ~300 từ); `v7-3` (Kokoro-82M ONNX offline + G2P CMUdict thuần Python, 0 GPL); `v7-5` (chuyển động 3 mức, lật thẻ, `countUp`, `scaleX`, View Transitions); phần lớn `v7-6` (`POST /api/sw-restart`, bảo toàn âm lượng `exam.js`, `tools/ui-smoke.py`, `tools/features-e2e.py`).
  - **Gộp vào lộ trình v8:** `v7-1` (chấm bài đáng tin, bộ mẫu vàng, thang 0–200 ETS), `v7-2` (5-PA 355 MB tải từ UI, phát hiện âm cuối VN, tín hiệu GOP thứ hai, độ dễ hiểu Q1–2, Top âm vị hay sai), `v6-B` (hàng đợi nhiều đề `#/sw/practice`), phần còn lại của `v7-6` (Playwright E2E trên CI, tính S&W vào `streak`/`activeDays`, đồng bộ tài liệu).
  - **Tách riêng sau `v2.5.0`:** `v7-4` (biên soạn ~4.000 từ học tập có nghĩa Việt + 2 ví dụ; hiện tại `data/tu-dien-hoc-tap.js` có 100 từ) là giai đoạn mở rộng nội dung, không chặn phát hành `v2.5.0`.

---

## 1. Báo cáo Audit toàn bộ mã nguồn (có căn cứ)

### 1.1 Quy mô & Tình trạng nền

| Lớp | Tệp | Tổng dòng | Ghi chú kiểm tra tự động |
| --- | ---: | ---: | --- |
| `js/core/` | 17 | 3.886 | 0 XSS `innerHTML`; script cổ điển `window.TA` |
| `js/domain/` | 23 | 12.695 | Thuần logic miền; không tự đọc `du-lieu/` |
| `js/features/` | 50 | 24.850 | Rà runtime VM 92 script: 1 lời gọi thiếu `TA.speech.speak` |
| `css/` | 9 | 7.273 | 0 `transition: all`; 0 màu cứng ngoài `tokens.css` |
| `tools/` | 169 | 68.298 | Gồm CLI, máy chủ, MCP, kiểm thử JS, evals |
| `engine/src/toeic_grader/` | 70 | 13.677 | Có 4 chú thích `shortcut:` chủ đích (`writing_import.py`, `api_grader.py`, `server.py`) |

- `npm run validate`: `0 buổi · 0 lỗi · 0 lưu ý` (thoát 0).
- **Chưa kiểm chứng trong phiên audit (Not checked):** worktree hiện chưa có `engine/.venv` nên chưa chạy `pytest` / `ruff` trực tiếp trên máy này; `node --test tools/test.mjs` treo >60s khi gom pipe nên các chặng sẽ chạy test theo tệp mục tiêu (`cmd /c "node --test ... < NUL"`).

### 1.2 20 lỗi thật & điểm yếu đã xác minh (`tệp:dòng`)

| # | Mức | Vấn đề đã xác minh | Căn cứ `tệp:dòng` | Chặng xử lý |
| --- | --- | --- | --- | --- |
| 1 | P0 | Same-origin XSS qua `.ttml`/`.dfxp` (`application/ttml+xml`) lọt regex `CSP: sandbox` (chỉ chặn `text/html\|xml` và `application/xml`) | `tools/server.mjs:1013`, `tools/serve.mjs:43`, `tools/lib/public.mjs:21`, `tools/lib/engine.mjs:21` | Chặng 1 |
| 2 | P0 | Tệp ZIP 22 byte khai `cdSize = 0xFFFFFFFF` gây `Buffer.alloc(cdSize)` OOM; thiếu trần tổng giải nén, thiếu kiểm trùng tên không phân biệt hoa/thường Windows; rollback lỗi ở dòng 357–358 làm hỏng `mediaBak` nếu `sessionBak` lỗi | `tools/lib/exam-pack.mjs:112-116, 169-184, 297-362` | Chặng 1 |
| 3 | P0 | Path traversal ổ đĩa Windows (`D:evil`) trong `session_dir` của engine (`_dir()` chặn `/\.` nhưng không chặn `:`) | `engine/src/toeic_grader/sessions.py:160-164`, `writing_sessions.py:58-62`, `pipeline/runner.py:120` | Chặng 1 |
| 4 | P0 | `MAX_JSON_BYTES` (pentest F-14) bị bỏ qua ở 15/18 endpoint Pydantic do `_CleanJsonRequest.json()` gọi `super().json()` thay vì `_read_body` | `engine/src/toeic_grader/web/api.py:104-123` | Chặng 1 |
| 5 | P1 | Symlink/junction bên trong `content/_inbox/` vượt qua kiểm tra chuỗi của `projectFile()` trong MCP | `tools/mcp-server.mjs:75-83` | Chặng 1 |
| 6 | P1 | Bấm `+ Thẻ` hoặc `autoIpa` kích hoạt `store:change` cục bộ làm `router.js` vẽ lại cả trang (`root.innerHTML`), mất trắng chữ đang gõ ở `#/notes`, `#/sw/writing/:id/edit`, `#/sw/marker/:id` | `js/core/router.js:372-383`, `js/features/session/vocab.js:65`, `js/features/notes.js:90, 221-233, 314-334` | Chặng 1 |
| 7 | P1 | Khôi phục sao lưu nuốt lỗi (`replace()` fire-and-forget) và `replaceAll`/`resetAll` đi vòng hàng đợi `chain` của `outbox` | `js/core/store.js:362-376`, `js/core/remote.js:270-300`, `js/domain/backup.js:176-189` | Chặng 1 |
| 8 | P1 | Cloud backup kiểm tra tồn tại ảnh chụp bằng tên tệp ngày nên bỏ qua `noi-viet-YYYY-MM-DD.sqlite3` suốt cả ngày, và bỏ quên người chỉ dùng Nói & Viết | `tools/lib/cloud-backup.mjs:492-494`, `tools/server.mjs:212-221` | Chặng 1 |
| 9 | P1 | `splitJobs` khai báo cục bộ trong `mount()` làm `!alive` huỷ `PUT /exam/timing` khi chuyển tab; `paste` cướp `Ctrl+V`; `reset()` thiếu `if (resetting)` đua với `youtube-setup` | `js/features/sw-library.js:1163, 1411-1465`, `tools/server.mjs:448-451` | Chặng 1 |
| 10 | P1 | Concurrency races trong Python engine: `db/migrate.py:47-62` dùng `BEGIN;` thay vì `BEGIN IMMEDIATE;`; `claude_code.py:268-276` (`stop()`); `web/api.py:175-183` (`health()` thiếu `tts.busy()`); thiếu khoá loại trừ `ApiGrader` / `ClaudeCodeGrader` / `DELETE`; `tts/kokoro.py:470-482, 616-660`; `pipeline/runner.py:149-157, 221-226`; `exams/importer.py:828-840`; `api_grader.py:341-345` | Nhiều tệp trong `engine/src/toeic_grader/` | Chặng 1 |
| 11 | P1 | Độ tin cậy Windows & CI: thiếu kiểm `$LASTEXITCODE` sau `npm run package`; thiếu lọc `tools/lib/**` ở CI cài đặt; thiếu retry `EBUSY`/`EPERM` khi đổi tên nguyên tử; 4 chỗ gọi PowerShell thiếu gỡ `PSModulePath`; `spell.mjs` chết vĩnh viễn sau 1 lỗi spawn; `docx.mjs`/`pptx.mjs`; `setup-ai.mjs`; `wikimedia.mjs`; `VD_ZIP_MAX` 1 GB sync read | `.github/workflows/dong-goi-windows.yml:38-40`, `.github/workflows/kiem-thu-cai-dat.yml`, `tools/lib/db.mjs:337`, `stream.mjs:227`, `setup-ai.mjs:108,131-136`, `win.mjs:284`, `audio.mjs:208`, `spell.mjs:151,186-188`, `docx.mjs:410`, `pptx.mjs:55`, `wikimedia.mjs:124`, `server.mjs:92` | Chặng 1 |
| 12 | P0 | **Từ điển hình ảnh liệt toàn bộ nút phát âm** vì gọi `TA.speech.speak()` (hàm thật là `TA.speech.play()` / `playWord()`); kèm dialog zoom mồ côi, phím tắt lọt qua dialog, IME tiếng Việt hỏng trên `#vd-search`, rerender kép | `js/features/visual-dict.js:638, 687-706, 715-718, 724-764` | Chặng 2 |
| 13 | P1 | **Độ trễ & chất lượng phát âm:** chờ `loadVoices()` tới 1,5s trước khi phát recording/Kokoro; tốc độ chậm `0,6×` méo tiếng; 2 HTTP tuần tự mỗi 15s; `tts/kokoro.py` băm lại 156 MB ONNX mỗi lần đổi US↔UK; `tts/phonemize.py` đọc `21st` thành `"twenty oneth"` và nhánh acronym CEO/KPI/HR chết hoàn toàn; `settings.js` rò rỉ poll 800ms; `dict.js:345-351` đọc sai `q.stem`/`q.passage` | `js/core/speech.js:16-17, 169-216, 254-282, 360-363, 409`, `js/features/settings.js:725-758`, `engine/src/toeic_grader/tts/kokoro.py:367-375`, `phonemize.py:235, 283-296, 477, 516`, `js/domain/dict.js:345-351` | Chặng 2 |
| 14 | P1 | Nâng cấp Luyện đề & Listening: thiếu UI nạp/sửa transcript & giải thích (`mock-new.js`); `exam.js` & `quiz.js` giấu transcript/giải thích trong `<details>` đóng và bỏ hẳn ở tổng kết câu sai; thiếu sidebar số câu, trình phát Listening trong Luyện, gom cụm Part 6–7, gạch loại đáp án, lọc Part/cụm ở Xem lại | `js/features/exam.js:363-394, 502, 616-634, 931-953`, `js/features/quiz.js:224, 268-278`, `js/features/mock-new.js`, `js/features/practice.js` | Chặng 3 |
| 15 | P0 | **Đề Speaking video Q1–2 không bao giờ đối chiếu chữ đọc to** (`evidence.py` & `content.py` tìm đề ở cấp gốc thay vì `item["text"]`) → `content_evidence` luôn `"weak"` | `engine/src/toeic_grader/pipeline/evidence.py:413-414`, `content.py:116` | Chặng 4 |
| 16 | P0 | **Bài luyện lẻ S&W bị kéo lên thang 0–200 ETS** và ghi đè điểm đề đủ trong `summarizeAttempts()` | `js/domain/sw.js:633-649, 688-701` | Chặng 4 |
| 17 | P1 | `articulation_rate_sps` vọt tới `2_000_000` do `place_pauses` không cắt khoảng lặng theo `[first, last]` | `engine/src/toeic_grader/pipeline/fluency.py:37-58` | Chặng 4 |
| 18 | P1 | `sw-self-check.js` truyền `{ tone: 'error' }` thay vì `{ type: 'error' }` nên lưu thất bại vẫn hiện toast tích xanh | `js/features/sw-self-check.js:321, 327, 344` | Chặng 4 |
| 19 | P1 | `gop.py` bỏ căn chỉnh pass 1 khi pass 2 trả `None`; `grading/store.py` mở tới 151 kết nối SQLite trong `learner_history` | `engine/src/toeic_grader/pipeline/gop.py:228-236`, `grading/store.py:155-292` | Chặng 4 |
| 20 | P2 | Các lỗi nhỏ đi kèm: `stats.js:196` (`s.summary`), `stats.js:583` (`icon: 'edit'`), `dict-view.js:91` (`'sparkle'`), `exercises.js:329` (`/^\d$/`), `dictation.js` (audio/mic/mountMark), `sw-marker.js`, `forms.js`, `sw-recorder.js` (`beep()`) | Các tệp JS tương ứng | Chặng 1 & 4 |

### 1.3 Cơ hội tinh gọn mã nguồn (~650–730 dòng, 0 dependency mới)

| Nhóm | Hiện trạng dư thừa | Hướng gọn | Ước giảm | Chặng |
| --- | --- | --- | --- | --- |
| `engine/src/toeic_grader/web/api.py` (1.561 dòng) | 1 tệp khổng lồ chứa toàn bộ route + helper | Tách thành 6 `APIRouter` theo miền (`health`, `sessions`, `grading`, `pronunciation`, `writing`, `exams`) | Giảm tải đọc hiểu; `api.py` còn <200 dòng | Chặng 1 |
| `self_checks` trong `sessions.py` & `writing_sessions.py` | Trùng ~190 dòng đọc/ghi JSON tự kiểm | Rút về `engine/src/toeic_grader/self_checks.py` | ~150 dòng | Chặng 1 |
| Atomic rename + `psEnv` + `scanZip`/CRC32 trong `tools/lib/` | Mỗi tệp viết lại `renameSync`/env PowerShell/ZIP scanner | Rút về helper dùng chung (`fs-atomic.mjs`, `win.mjs`, `zip.mjs`) | ~180 dòng | Chặng 1 |
| `js/core/sw.js` (4× fetch+401), `countdownPlan`, 3× `isLocked()` | Lặp fetch JSON + bắt 401 ở 4 hàm | Rút helper `req()` nội bộ, gộp `countdownPlan` & `isLocked` | ~110 dòng | Chặng 1 |
| 16 rule CSS `[hidden]` dư + mã chết | `[hidden] { display: none !important }` lặp nhiều nơi; `sapiToIpa`, `rawYoutubeSetup.status`, `UPLOAD_CHUNK_BYTES` | Dùng 1 rule gốc, xoá mã chết | ~110 dòng | Chặng 1 |

---

## 2. Quy ước chung & Quyết định sản phẩm đã chốt

1. **Bất biến dự án (`AGENTS.md`):** script cổ điển `window.TA`, 0 ES modules/framework, 0 dependency JS/Node mới, cấm dependency Python GPL/LGPL/NC; không chạm `du-lieu/`; không sửa tay `data/content.js`; giữ nguyên `127.0.0.1`, Host/Origin/cookie/`X-Engine-Key`; không gửi tài liệu/âm thanh/video của người học ra ngoài; không bịa đáp án, phiên âm, ví dụ.
2. **Phát âm trong Từ vựng (đã chốt với người học):**
   - Tốc độ chậm mặc định **`0,85×`** (thay `0,6×` cũ làm méo tiếng), kèm tuỳ chọn **`0,75× / 0,85× / 0,9×`** trong `#/settings`.
   - Tuỳ chọn giọng **US / UK** trực tiếp ngay trên thẻ ôn, bảng từ, trang tra từ điển và Từ điển hình ảnh.
   - Phát **tức thì** (không chờ `loadVoices()` 1,5s trước khi phát recording/Kokoro; cache kiểm tra SHA-256 theo cặp `(variant, voice_id)` để đổi US↔UK tức thì; làm ấm ONNX + prefetch trước thẻ tiếp theo).
3. **Luyện đề, Listening, Transcript & Giải thích (đã chốt với người học):**
   - Tham chiếu UX của **STUDY4 / TestGlider / Migii TOEIC / Prep**.
   - 3 đường nạp Transcript & Giải thích cho từng đề/câu: (1) nhập JSON qua `POST /api/mock/fill`; (2) tách lời **offline bằng Whisper có sẵn trong `engine/`** qua `POST /api/transcribe-audio`; (3) sửa trực tiếp tại chỗ ở màn Xem lại & Tạo đề + công cụ MCP `nhip_fill_explanations` để trợ lý nạp tự động không bịa đáp án.
   - Giữ **Thi thật** tĩnh 100% theo quy tắc Q4 (không transcript, không giải thích, không nút tua audio, không đồng hồ gây xao nhãng không chuẩn).
4. **Cơ chế điều phối `/swarm`:**
   - `@coordinator` (**Gemini 4 Neon**) chỉ chia lane, viết brief `OWNS`, kiểm `git diff --stat`, điều phối và ký duyệt — **không trực tiếp sửa mã**.
   - Các worker tầng 2 (`@code-*`, `@test`, `@security`, `@ui`, `@docs`) và tầng 3 (`@exec-*`) chạy trên **Gemini 4 Hydrogen**, tuân thủ `docs/swarm/SPEC.md` (≤ 5 sub-agent tầng 2 chạy song song) và `docs/swarm/QUY-TAC-TOOL.md`.
   - Các lane sửa mã song song dùng `workspace: "share"` rồi land lần lượt về nhánh chung trước khi gỡ; luôn viết test đỏ trước khi sửa (`TDD`); mọi lệnh `node --test`/`npm run check` trên Windows đóng stdin (`cmd /c "... < NUL"` hoặc `< /dev/null`); luôn đóng `h?.db?.close()` với SQLite tạm; không ghi mã định danh model vào commit/PR; không tự `git push`/merge.
   - **Ngoại lệ có kiểm soát với `.github/**`:** Chặng 1 được phép sửa đúng `.github/workflows/dong-goi-windows.yml` và `.github/workflows/kiem-thu-cai-dat.yml`; Chặng 5 được phép sửa `.github/workflows/kiem-tra.yml`.

---

## 3. Sơ đồ 5 Chặng (`v2.5.0`)

```mermaid
flowchart LR
    C1["Chặng 1 · Vá 19 lỗi & Tinh gọn\nBảo mật · Race · Windows/CI · Tách api.py"] --> C2["Chặng 2 · Phát âm Từ vựng\nTức thì · US/UK · 0,85× · Tập nói offline"]
    C1 --> C3["Chặng 3 · Luyện đề & Listening\nUX STUDY4/TestGlider · Transcript & Giải thích"]
    C2 --> C4["Chặng 4 · Hoàn thiện Nói & Viết\nv7-1 đáng tin · v7-2 5-PA · Hàng đợi #/sw/practice"]
    C3 --> C4
    C4 --> C5["Chặng 5 · Khép kín 4 kỹ năng\nStreak S&W · E2E CI · Đồng bộ tài liệu"]
```

---

## 4. Chi tiết từng Chặng

### Chặng 1 — Vá 19 lỗi thật & Tinh gọn cấu trúc
- **Trạng thái:** ✅ **Đã hoàn thành** (2026-12-15, merge cục bộ vào `main`, `81edd7d`).
- **Nhánh:** `v8/chang-1-va-loi-tinh-gon`
- **Chia lane (`OWNS` tách bạch):**
  - `@code-tools`: `tools/server.mjs`, `tools/serve.mjs`, `tools/mcp-server.mjs`, `tools/lib/**`, `.github/workflows/dong-goi-windows.yml`, `.github/workflows/kiem-thu-cai-dat.yml` (sửa lỗi 1, 2, 5, 8, 9-server, 11; gộp `renameAtomicSync`, `psEnv`, `scanZip`/CRC32).
  - `@code-engine`: `engine/src/toeic_grader/**` (sửa lỗi 3, 4, 10; tách `web/api.py` thành 6 router theo miền trong `web/routes/` và giữ facade `web/api.py`; gộp `self_checks.py`).
  - `@code-js`: `js/core/router.js`, `js/core/store.js`, `js/core/remote.js`, `js/core/sw.js`, `js/domain/backup.js`, `js/domain/stats.js`, `js/features/session/vocab.js`, `js/features/notes.js`, `js/features/sw-library.js`, `js/features/dict-view.js`, `js/domain/exercises.js`, `js/features/dictation.js`, `js/features/shared/forms.js`, `css/*.css` (sửa lỗi 6, 7, 9-ui, 20; tinh gọn `sw.js`, `countdownPlan`, `isLocked`, 16 rule `[hidden]`, xoá mã chết).
  - `@test`: `tools/tests/v8-c1-*.test.mjs`, `engine/tests/test_v8_c1_*.py` (viết test đỏ trước cho từng lỗi 1–11).
  - `@security`: chỉ đọc, tái hiện cục bộ và xác minh lại XSS `.ttml`, ZIP OOM, traversal `D:evil`, `MAX_JSON_BYTES`, symlink MCP.
  - `@exec-1`: kiểm chéo `npm run check -- --engine`, `ruff check`, `pytest`, `node tools/content.mjs clean`.

### Chặng 2 — Hoàn thiện Phát âm trong Từ vựng
- **Trạng thái:** ✅ **Đã hoàn thành** (2026-12-15, nhánh `v8/chang-2-phat-am-tu-vung`; `npm run check -- --engine`: Node `1271/1294` đạt / `0` trượt, engine `525` đạt / `3` bỏ qua / `0` trượt, `ruff` đạt; `ui-smoke.py --file-mode` `420/420` + Playwright Edge 3 viewport sáng/tối `0` lỗi).
- **Nhánh:** `v8/chang-2-phat-am-tu-vung`
- **Nội dung chính:**
  - Sửa `js/features/visual-dict.js` (`TA.speech.play`/`playWord`, modal chuẩn, hỗ trợ IME tiếng Việt, bỏ rerender kép).
  - Nâng cấp `js/core/speech.js`: không chặn phát âm recording/Kokoro bằng `loadVoices()`; chuyển `SLOW` mặc định từ `0,6` sang **`0,85`** + hỗ trợ cài đặt tốc độ chậm **`0,75 / 0,85 / 0,9`** (`js/features/settings.js`, giữ nguyên `SCHEMA`); gộp kiểm tra trạng thái song song không trùng lặp; giải phóng Blob URL an toàn; prefetch âm thanh cho thẻ tiếp theo trong phiên ôn.
  - Bổ sung chọn giọng **US / UK** trực tiếp trên thẻ ôn, bảng từ vựng, trang tra từ và Từ điển hình ảnh (không phải đi vòng vào Cài đặt); kiểm sửa `js/domain/dict.js:345-351` (`sessionExamples()`).
  - Nâng cấp `engine/src/toeic_grader/tts/kokoro.py` & `phonemize.py`: cache xác minh ONNX theo cặp `(variant, voice_id)` để đổi US↔UK không băm lại 156 MB, làm ấm ONNX sau khi tải, sửa số thứ tự `≥ 21` và nhánh viết tắt `CEO/KPI/FAQ/HR`.
  - Bổ sung **Tập phát âm từ vựng offline** (`js/features/shared/word-pronounce.js` + `POST /api/pronunciation/check-word` dùng bộ âm vị sẵn có trong `engine/`) không gửi âm thanh ra ngoài, kèm phản hồi từng âm vị và nút nghe mẫu US/UK ngay cạnh.

### Chặng 3 — Nâng cấp Luyện đề, Listening, Transcript & Giải thích
- **Nhánh:** `v8/chang-3-luyen-de-listening-transcript`
- **Nội dung chính:**
  - Giao diện tham chiếu **STUDY4 / TestGlider / Migii TOEIC / Prep**:
    - Tách thẻ **Đề thi thử (Mock Tests)** riêng ở `#/practice`, không trộn đề 200 câu vào bảng bài tập về nhà.
    - Màn giới thiệu đề (`exam.js`): chọn **nhiều Part bằng checkbox** để luyện tuỳ chọn thay vì radio cứng, kèm tuỳ chọn bấm giờ hoặc không bấm giờ.
    - **Question Navigator Sidebar** bên phải (1–200, đánh dấu đã làm / đánh dấu xem lại / đúng-sai khi xem lại, cuộn mượt tới câu).
    - **Listening Player** riêng cho chế độ **Luyện**: thanh tua, chọn tốc độ (`0,85× / 1× / 1,15×`), nhảy nhanh `-5s / +5s`, bật/tắt transcript ngay bên cạnh; **Part 6–7** hiển thị trọn cụm văn bản/câu hỏi và cho bấm gạch loại đáp án (`strikethrough`).
    - **Màn Xem lại (`?view=review`)**: bố cục 2 cột với lưới câu sticky + danh sách câu lọc theo Part (`Tất cả / Sai / Đánh dấu / Từng Part`), gom cụm Part 3–4 và Part 6–7, hiện thẳng transcript và giải thích đáp án (không giấu trong `<details>` đóng, giữ nguyên transcript trên tổng kết câu sai của `quiz.js`).
  - **3 đường nạp Transcript & Giải thích:**
    1. `POST /api/mock/fill` (gọi cùng bộ chuẩn hoá của `tools/lib/mock.mjs fill`) từ giao diện `mock-new.js` / Xem lại.
    2. `POST /api/transcribe-audio` chạy **Whisper offline sẵn có trong `engine/`** để tách transcript kèm mốc thời gian theo từng câu/cụm nghe.
    3. Sửa/bổ sung trực tiếp tại chỗ ở Xem lại + công cụ MCP `nhip_fill_explanations` (chỉ nhận dữ liệu đã có hoặc trợ lý soạn đánh dấu nguồn rõ ràng, không bịa).
  - **Ranh giới bất biến:** Chế độ **Thi thật** giữ tĩnh 100% theo Q4 (không transcript, không giải thích, không tua audio, không hiệu ứng dư).

### Chặng 4 — Hoàn thiện Nói & Viết (`v7-1`, `v7-2`, `v6-B`)
- **Nhánh:** `v8/chang-4-noi-viet-v7-1-v7-2`
- **Nội dung chính:**
  - Sửa lỗi nghiêm trọng: `evidence.py:413-414` & `content.py:116` đọc đúng `item["text"]` cho đề video Q1–2; `js/domain/sw.js` không kéo bài luyện lẻ lên thang 0–200 ETS và không để bài lẻ ghi đè điểm đề đủ; `fluency.py` cắt khoảng lặng theo `[first, last]`; `sw-self-check.js` sửa `{ type: 'error' }`; `gop.py` giữ căn chỉnh pass 1 khi pass 2 `None`; `grading/store.py` tái dùng 1 kết nối SQLite; `sw-recorder.js` tránh treo `beep()`.
  - **`v7-1` Chấm bài đáng tin:** bộ mẫu vàng 20–30 bằng chứng cố định + kịch bản kiểm tra độ ổn định (chấm lại so lệch); kiểm `quote` là chuỗi con thật của lời nói/bài viết và `timestamp_s` hợp lệ; **một nguồn duy nhất** cho `WORD_BUDGETS` đồng bộ giữa Python và nhãn giây giao diện; khoá theo bài giữa API / Claude Code / MCP; thang **0–200 ETS** đồng bộ với mô tả mốc ETS (ghim test mốc, ghi rõ ước tính); báo đúng tên lỗi hết giờ / MCP lỗi và mở rộng `fake_claude.py`.
  - **`v7-2` Nhận diện phát âm:** UI quản lý tải bộ mô hình âm vị **5-PA (~355 MB)** + kiểm tra SHA-256 trên `#/settings` & `#/sw`; bộ phát hiện **âm cuối & cụm phụ âm của người Việt** (`/s z t d k p/`, `/θ/ → /t/`, `/ð/ → /d, z/`); **tín hiệu thứ hai CTC GOP** giảm báo nhầm; thước đo **độ dễ hiểu Q1–2** dựa trên độ tin cậy từng từ của Whisper (3 mức rõ / nhìn chung rõ / khó nghe, không quy ra điểm 0–200); tổng hợp **Top âm vị hay sai** theo lịch sử người học.
  - **`v6-B` Hàng đợi nhiều đề (`#/sw/practice`):** tạo phiên luyện gộp hoặc chạy nối tiếp nhiều đề/nhiều phần liền mạch.

### Chặng 5 — Khép kín 4 kỹ năng, E2E trên CI & Đồng bộ tài liệu
- **Nhánh:** `v8/chang-5-4-ky-nang-ci-tai-lieu`
- **Nội dung chính:**
  - Đưa Speaking & Writing vào tính `streak`, `activeDays` và tổng kết **4 kỹ năng** ở `js/domain/stats.js` + hiển thị rõ trên trang chủ & thống kê (giữ tương thích dữ liệu cũ, không làm mất chuỗi ngày hiện có).
  - Bổ sung kiểm thử Playwright E2E (`tools/ui-smoke.py`, `tools/features-e2e.py`, kịch bản phát âm US/UK, Luyện đề Listening/Transcript, Nói & Viết với `fake_claude.py`) vào `.github/workflows/kiem-tra.yml` (chạy headless sáng & tối ở `1366×768`, `1920×1080`, `375×812`).
  - Đồng bộ toàn bộ tài liệu (`AGENTS.md` giữ ≤ 110 dòng và cập nhật bản đồ mới nếu có, `README.md`, `huong-dan.html`, `CHANGELOG.md`, `docs/agent/*.md`, `docs/swarm/BO-NHO.md`) và chạy `node tools/evals/grade.mjs selftest` + `npm run check -- --engine` + `node tools/content.mjs clean`.

---

## 5. Nguyên tắc Review trước khi ký duyệt mỗi Chặng

1. **Test đỏ trước, xanh sau:** mọi lỗi hoặc tính năng mới đều phải có bằng chứng kiểm thử trượt trên mã trước khi vá và đạt sau khi vá; không xoá/nới assertion.
2. **Đúng `OWNS` & Ranh giới:** kiểm `git diff --stat` không vượt `OWNS`, không chạm `du-lieu/`, không sửa tay `data/content.js`, không thêm dependency trái phép, không mở rộng quyền mạng hoặc hạ chuẩn bảo mật `127.0.0.1`/Host/Origin/`X-Engine-Key`.
3. **Bằng chứng thật trên cửa sổ & cổng lệnh:** với chặng có giao diện (Chặng 1 phần UI, 2, 3, 4, 5), phải có kết quả Playwright trên `1366×768`, `1920×1080` và `375×812` ở cả chế độ sáng & tối (0 tràn ngang, 0 lỗi console/HTTP), cùng đầu ra `npm run check -- --engine` đạt và `node tools/content.mjs clean` sạch.
