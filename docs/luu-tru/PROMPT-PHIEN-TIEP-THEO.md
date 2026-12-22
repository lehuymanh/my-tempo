# Prompt sẵn dùng cho phiên tiếp theo (Nhịp v8 & lưu trữ v5)

Tài liệu này gom sẵn các mẫu prompt để chạy từng chặng trong `docs/ke-hoach-v8-hoan-thien-toan-dien.md` (phát hành `v2.5.0`) cùng phần lưu trữ lịch sử v5 bên dưới. Chỉ cần sao chép đúng khối prompt của chặng muốn làm vào phiên mới.

---

## 0. Bộ 5 Prompt v8 (`v2.5.0`) — Điều phối Gemini 4 Hydrogen qua `/swarm`

**Quy ước chung cho mọi Chặng 1 → 5:**
- Dùng `/swarm`. `@coordinator` (**Gemini 4 Neon**) chỉ đọc spec, chia lane `OWNS` không chồng lấn, kiểm `git diff --stat`, điều phối và ký duyệt — **không tự sửa mã**. Các worker (`@code-*`, `@test`, `@security`, `@ui`, `@docs`, `@exec-*`) chạy **Gemini 4 Hydrogen**.
- Tối đa 5 sub-agent tầng 2 song song + `@exec-*`; các lane sửa mã song song dùng `workspace: "share"` rồi land lần lượt về nhánh làm việc trước khi gỡ.
- **Nhịp bắt buộc:** (1) `@test` viết test đỏ (xác nhận trượt trên mã hiện tại); (2) các `@code-*` sửa đúng `OWNS`; (3) `@security`/`@ui` kiểm tra và `@exec-1` chạy lại cổng kiểm chứng.
- **Lệnh & môi trường Windows:** đóng stdin cho mọi lệnh Node/CI (`cmd /c "node --test ... < NUL"` hoặc `< /dev/null` trên bash); mọi test chạm SQLite tạm phải đóng kết nối (`try { ... } finally { h?.db?.close(); }`); kiểm thử Python dùng `engine/.venv/Scripts/python.exe` hoặc fallback `uv run --project engine ...`.
- **Cấm:** chạm `du-lieu/`, sửa tay `data/content.js`, đổi sang ES modules/thêm dependency trái phép, nới `127.0.0.1`/Host/Origin/cookie/`X-Engine-Key`, ghi mã định danh model vào commit/PR, tự `git push`/merge.

### Chặng 1 — Vá 19 lỗi thật & Tinh gọn cấu trúc (`v8/chang-1-va-loi-tinh-gon`)

```text
/swarm Đọc AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, docs/agent/sua-ma.md, docs/agent/noi-viet.md và docs/ke-hoach-v8-hoan-thien-toan-dien.md (mục 1.2 lỗi 1–11 & 20, mục 1.3 và mục 4 Chặng 1).

Thực hiện Chặng 1 trên nhánh mới `v8/chang-1-va-loi-tinh-gon` (từ `main`). Bạn là `@coordinator`: không tự sửa mã, chỉ chia lane theo đúng `OWNS` dưới đây, dùng `workspace: "share"` cho các lane sửa mã song song rồi land lần lượt trước khi gỡ.
Nhịp chạy bắt buộc: Nhịp 1 (`@test` viết & chạy test đỏ trên mã hiện tại) → Nhịp 2 (các `@code-*` sửa song song trên `workspace: "share"`) → Nhịp 3 (land lần lượt về nhánh chung, `@security` xác minh lại và `@exec-1` chạy cổng kiểm chứng). Nếu worktree chưa có `engine/.venv`, chạy Python/pytest/ruff qua `uv run --project engine ...`.
Ngoại lệ phạm vi CI đã được người học duyệt riêng cho Chặng 1: được phép sửa đúng `.github/workflows/dong-goi-windows.yml` và `.github/workflows/kiem-thu-cai-dat.yml` (vẫn cấm đụng `.github/workflows/kiem-tra.yml`, `.agents/**`, `.claude/**`, `.mcp.json`).

1. `@test` — OWNS: `tools/tests/v8-c1-*.test.mjs`, `engine/tests/test_v8_c1_*.py`
   - Viết test đỏ trước (xác nhận trượt) cho từng lỗi Chặng 1: XSS `.ttml`/`.dfxp` qua `ACTIVE_MIME`; ZIP 22 byte OOM & rollback hỏng ở `exam-pack.mjs`; path traversal ổ đĩa Windows `D:evil` ở `sessions.py`/`writing_sessions.py`/`runner.py`; payload > `MAX_JSON_BYTES` trên các endpoint Pydantic ở `web/api.py`; symlink/junction qua `projectFile()` trong `mcp-server.mjs`; mất chữ đang gõ khi `+ Thẻ` (`store:change` không quiet) trên `#/notes` & `#/sw/marker`; `backup.js`/`remote.js` nuốt lỗi & đua `outbox`; `cloud-backup.mjs` bỏ qua `noi-viet-YYYY-MM-DD.sqlite3`; `splitJobs` mất khi chuyển tab; concurrency races ở `db/migrate.py` (`BEGIN IMMEDIATE`), `claude_code.py` (`stop()`), `health()` (`tts.busy()`), khoá loại trừ chấm bài/xoá bài, `kokoro.py` race; `renameAtomicSync` retry & `psEnv`.
   - Mọi test SQLite tạm phải đóng `h?.db?.close()` trong `finally`; mọi lệnh chạy Node kèm `< NUL` / `< /dev/null`.

2. `@code-tools` — OWNS: `tools/server.mjs`, `tools/serve.mjs`, `tools/mcp-server.mjs`, `tools/lib/**`, `.github/workflows/dong-goi-windows.yml`, `.github/workflows/kiem-thu-cai-dat.yml`
   - Chặn same-origin XSS cho `.ttml`/`.dfxp` (`application/ttml+xml`) qua hằng số `ACTIVE_MIME` dùng chung ở `server.mjs:1013`, `serve.mjs:43`, `lib/public.mjs:21`, `lib/engine.mjs:21`.
   - Sửa `tools/lib/exam-pack.mjs:112-116, 169-184, 297-362`: kiểm `cdSize`/`cdOffset` hợp lệ trước `Buffer.alloc`, trần tổng dung lượng giải nén, phát hiện trùng đường dẫn không phân biệt hoa/thường trên Windows, sửa rollback `mediaBak` khi `sessionBak` lỗi; gộp `scanZip`/CRC32 dùng chung nếu trùng trong `tools/lib/`.
   - Sửa `tools/mcp-server.mjs:75-83` (`projectFile()`): chuẩn hoá qua `fs.realpathSync.native` (cả cha lẫn đích khi tệp chưa tồn tại) chặn symlink/junction thoát gốc.
   - Sửa `tools/lib/cloud-backup.mjs:492-494` (không bỏ qua `noi-viet-YYYY-MM-DD.sqlite3` trong ngày nếu SQLite thay đổi) và `tools/server.mjs:212-221` (không bỏ quên người chỉ dùng Nói & Viết), `tools/server.mjs:448-451` (thêm `if (resetting)` chặn đua với `youtube-setup`), `tools/server.mjs:92` (`VD_ZIP_MAX` kiểm kích thước luồng thay vì đọc 1 GB vào RAM).
   - Vá Windows/CI: gộp `renameAtomicSync` (retry `EBUSY`/`EPERM` cho `db.mjs:337`, `stream.mjs:227`, `setup-ai.mjs:131-136`) và `psEnv` (gỡ `PSModulePath` cho `win.mjs:284`, `audio.mjs:208`, `spell.mjs:151`, `nhip-setup.ps1`); sửa `spell.mjs:186-188` không chết vĩnh viễn sau 1 lỗi spawn; sửa `docx.mjs:410`/`pptx.mjs:55`, `setup-ai.mjs:108`, `wikimedia.mjs:124`; thêm kiểm `$LASTEXITCODE` trong `.github/workflows/dong-goi-windows.yml:38-40` và lọc `tools/lib/**` trong `.github/workflows/kiem-thu-cai-dat.yml`.

3. `@code-engine` — OWNS: `engine/src/toeic_grader/**`
   - Chuẩn hoá `session_dir()` dùng chung (allowlist `^[A-Za-z0-9_-]{1,64}$` + `is_relative_to`) thay cho kiểm tra ở `sessions.py:160-164`, `writing_sessions.py:58-62`, `pipeline/runner.py:120` để chặn triệt để `D:evil`.
   - Sửa `_CleanJsonRequest.json()` ở `web/api.py:104-123` đọc qua `_read_body(self, MAX_JSON_BYTES)` (khôi phục bảo vệ pentest F-14 cho toàn bộ 18 endpoint).
   - Vá concurrency races: `db/migrate.py:47-62` (`BEGIN IMMEDIATE`); `grading/claude_code.py:268-276` (`stop()`); `web/api.py:175-183` (`health()` kèm `tts.busy()`); khoá loại trừ giữa `ApiGrader`, `ClaudeCodeGrader` và `DELETE session`; `tts/kokoro.py:470-482, 616-660` (tệp `.wav.part` duy nhất, `delete_model` và `_schedule_unload` trong lock); `pipeline/runner.py:149-157, 221-226` (tránh trùng `recorded_at` trong cùng giây và kiểm DB trước khi ghi evidence); `exams/importer.py:828-840` (hỗ trợ huỷ trong trạng thái `checking`); `grading/api_grader.py:341-345` (không báo `done`/`Xong` khi retry tổng kết thất bại).
   - Tinh gọn cấu trúc: tách `web/api.py` (1.561 dòng) thành 6 `APIRouter` theo miền trong `engine/src/toeic_grader/web/routes/` (`health.py`, `sessions.py`, `grading.py`, `pronunciation.py`, `writing.py`, `exams.py`) giữ facade `web/api.py` < 200 dòng (tương thích mọi import hiện có); gộp `self_checks` (~190 dòng) giữa `sessions.py` và `writing_sessions.py` về `engine/src/toeic_grader/self_checks.py`.

4. `@code-js` — OWNS: `js/core/router.js`, `js/core/store.js`, `js/core/remote.js`, `js/core/sw.js`, `js/domain/backup.js`, `js/domain/stats.js`, `js/domain/exercises.js`, `js/features/session/vocab.js`, `js/features/notes.js`, `js/features/sw-library.js`, `js/features/dict-view.js`, `js/features/dictation.js`, `js/features/shared/forms.js`, `css/*.css`
   - Chống mất chữ đang nhập: giữ trạng thái/bỏ qua vẽ lại phá DOM khi có `store:change` cục bộ ở `router.js:372-383`, thêm `{ quiet: true }` hợp lý ở `session/vocab.js:65`, bảo vệ nháp ở `notes.js:90, 221-233, 314-334`.
   - Sửa `store.js:362-376`, `remote.js:270-300`, `backup.js:176-189`: chờ `replace()`/`replaceAll`/`resetAll` đi qua hàng đợi `chain` của `outbox`, báo lỗi rõ thay vì nuốt lỗi.
   - Sửa `sw-library.js:1163, 1411-1465`: đưa `splitJobs` ra cấp module để không huỷ `PUT /exam/timing` khi chuyển tab, không cướp `Ctrl+V` trên ô nhập khác; sửa các lỗi nhỏ `stats.js:196,583` (`s.notes?.summary`, icon `'pen'`), `dict-view.js:91` (icon `'spark'`), `exercises.js:329` (0/8/9), `dictation.js` (dọn audio/mic/guard `mountMark`), `forms.js` (`pos`, `askClose`, `bindSpell`).
   - Tinh gọn: rút helper `req()` nội bộ cho 4× fetch+401 trong `js/core/sw.js`, gộp `countdownPlan` & 3× `isLocked()`, bỏ 16 rule CSS `[hidden]` thừa và mã chết (`sapiToIpa`, `rawYoutubeSetup.status`, `UPLOAD_CHUNK_BYTES`).

5. `@security` (chỉ đọc) & `@exec-1` (kiểm chéo):
   - `@security`: tái hiện cục bộ và xác nhận lại 5 lỗ hổng XSS `.ttml`, ZIP OOM, traversal `D:evil`, `MAX_JSON_BYTES`, symlink MCP đã bị chặn đúng cách trên `127.0.0.1`.
   - `@exec-1`: chạy `cmd /c "npm run check -- --engine < NUL"`, `node --test tools/tests/v8-c1-*.test.mjs`, `ruff check`, `pytest`, và `node tools/content.mjs clean` sau khi mọi lane land về nhánh chung.

DONE MEANS: toàn bộ test đỏ chuyển xanh; 0 lỗi `npm run check -- --engine`, `ruff check`, `pytest`; `git diff --stat` khớp `OWNS`; ghi nối 1 dòng tiến độ vào `docs/swarm/BO-NHO.md` (nêu rõ Chặng 1 xong và Chặng 2 sẵn sàng trong `docs/luu-tru/PROMPT-PHIEN-TIEP-THEO.md`); không ghi mã định danh model vào commit/PR; không tự `git push`/merge/tag.
```

### Chặng 2 — Hoàn thiện Phát âm trong Từ vựng (`v8/chang-2-phat-am-tu-vung`)

```text
/swarm Đọc AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, docs/agent/sua-ma.md, docs/agent/noi-viet.md và docs/ke-hoach-v8-hoan-thien-toan-dien.md (mục 1.2 lỗi 12–13, mục 2.2 và mục 4 Chặng 2).

Thực hiện Chặng 2 trên nhánh mới `v8/chang-2-phat-am-tu-vung` từ Chặng 1. `@coordinator` điều phối các worker **Gemini 4 Hydrogen**, không tự sửa mã.
Nhịp chạy bắt buộc: Nhịp 1 (`@test` viết & chạy test đỏ) → Nhịp 2 (`@code-tts` và `@code-speech` sửa song song trên `workspace: "share"`) → Nhịp 3 (land về nhánh chung, `@ui` kiểm Playwright và `@exec-1` chạy cổng kiểm chứng; fallback `uv run --project engine` nếu worktree thiếu `.venv`).

1. `@test` — OWNS: `tools/tests/v8-c2-*.test.mjs`, `engine/tests/test_v8_c2_*.py`
   - Test đỏ trước cho: `visual-dict.js` phát âm thành công không lỗi `TA.speech.speak is not a function`; `speech.js` phát recording/Kokoro ngay lập tức không bị treo `loadVoices()` 1,5s; tốc độ chậm mặc định `0,85` và đổi được `0,75 / 0,85 / 0,9`; chọn `US`/`UK` trực tiếp; giải phóng Blob URL; `dict.js` `sessionExamples()` đọc đúng `q.prompt` & `ex.passages[].text` khi `status === 'done'`; `kokoro.py` nhớ cache SHA-256 theo `(variant, voice_id)`; `phonemize.py` đọc đúng số thứ tự ≥ 21 (`21st`, `3RD`) và acronym (`CEO`, `KPI`, `FAQ`, `HR`); endpoint `POST /api/pronunciation/check-word`.

2. `@code-tts` — OWNS: `engine/src/toeic_grader/tts/**`, `engine/src/toeic_grader/web/routes/pronunciation.py` (hoặc router pronunciation tương ứng)
   - `kokoro.py:367-375`: đổi `_verified_key` thành tập cache các cặp `(variant, voice_id)` đã xác minh trong tiến trình để đổi US↔UK tức thì không băm lại 156 MB; làm ấm ONNX sau khi tải và tinh chỉnh `intra_op_num_threads` hợp lý.
   - `phonemize.py:235, 283-296, 477, 516`: dùng lại bộ chuyển số thứ tự chuẩn (`ordinal_words`), xử lý chữ hoa trước `lower()` để khôi phục nhánh acronym `CEO/KPI/FAQ/HR`.
   - Thêm `POST /api/pronunciation/check-word`: nhận âm thanh đọc 1 từ + `word` mục tiêu, chạy offline bằng bộ âm vị sẵn có trong `engine/` trả về từng âm vị đạt/lệch và gợi ý phát âm (0 gửi mạng ngoài, giữ nguyên kiểm tra `Host`/`Origin`/`X-Engine-Key`).

3. `@code-speech` — OWNS: `js/core/speech.js`, `js/domain/dict.js`, `js/features/settings.js`, `js/features/visual-dict.js`, `js/features/vocab.js`, `js/features/dict-view.js`, `js/features/shared/word-pronounce.js`, `index.html`, `css/pages.css`, `css/components.css`
   - `js/core/speech.js`: bỏ chặn `loadVoices()` trước recording/Kokoro; đổi `SLOW` mặc định từ `0,6` → `0,85`, hỗ trợ chọn tốc độ chậm `0,75 / 0,85 / 0,9` (lưu `settings.speechSlowRate`, giữ `SCHEMA`); gộp kiểm trạng thái không gửi 2 request tuần tự; sửa `accentsAvailable()`/`env()` tính cả Kokoro `ready`; sửa `resetNeuralCache()` và thu hồi Blob URL kể cả khi lỗi; thêm `prefetchWord()` tải trước audio thẻ tiếp theo khi ôn.
   - `js/features/settings.js`: dọn bộ đếm poll 800ms khi rời `#/settings`; thêm tuỳ chọn tốc độ chậm `0,75× / 0,85× / 0,9×`.
   - `js/features/visual-dict.js`: sửa `TA.speech.play()`/`playWord()`, sửa dialog zoom, IME tiếng Việt `#vd-search`, bỏ rerender kép, gắn chọn US/UK trực tiếp.
   - `js/domain/dict.js:345-351`: sửa `sessionExamples()` đọc `q.prompt` & `ex.passages[].text` và lọc `status === 'done'`.
   - Bổ sung chọn giọng **US / UK** trực tiếp trên thẻ ôn, bảng từ (`vocab.js`), trang tra từ (`dict-view.js`) và `js/features/shared/word-pronounce.js` (nút ghi âm **Tập phát âm offline** gọi `POST /api/pronunciation/check-word`). Cập nhật thứ tự `<script>` ở `index.html` nếu thêm `word-pronounce.js`.

4. `@ui` (chỉ đọc) & `@exec-1` (kiểm chéo):
   - `@ui`: chạy Playwright `tools/ui-smoke.py` + kiểm màn Từ vựng / Từ điển hình ảnh / Cài đặt tốc độ chậm `0,75 / 0,85 / 0,9` ở `1366×768`, `1920×1080`, `375×812` sáng & tối.
   - `@exec-1`: chạy `cmd /c "npm run check -- --engine < NUL"`, `pytest`, `ruff check`, `node tools/content.mjs clean`.

DONE MEANS: test đỏ → xanh; phát âm trên `visual-dict` chạy 100%; chuyển US/UK tức thì; tốc độ chậm mặc định `0,85×` đổi được `0,75/0,85/0,9`; `npm run check -- --engine` & Playwright đạt 0 lỗi; ghi nối 1 dòng tiến độ vào `docs/swarm/BO-NHO.md` (Chặng 2 xong, Chặng 3 sẵn sàng); không ghi mã định danh model vào commit/PR; không tự `git push`/merge/tag.
```

### Chặng 3 — Nâng cấp Luyện đề, Listening, Transcript & Giải thích (`v8/chang-3-luyen-de-listening-transcript`)

```text
/swarm Đọc AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, docs/agent/sua-ma.md, docs/agent/de-thi.md và docs/ke-hoach-v8-hoan-thien-toan-dien.md (mục 1.2 lỗi 14, mục 2.3 và mục 4 Chặng 3).

Thực hiện Chặng 3 trên nhánh mới `v8/chang-3-luyen-de-listening-transcript` từ Chặng 2. `@coordinator` điều phối các worker **Gemini 4 Hydrogen**, không tự sửa mã, giữ tuyệt đối bất biến Q4: chế độ **Thi thật** tĩnh 100% (không transcript, không giải thích, không tua audio).
Nhịp chạy bắt buộc: Nhịp 1 (`@test` viết & chạy test đỏ) → Nhịp 2 (`@code-backend` và `@code-ui` sửa song song trên `workspace: "share"`) → Nhịp 3 (land về nhánh chung, `@ui` kiểm Playwright và `@exec-1` chạy cổng kiểm chứng; fallback `uv run --project engine` nếu worktree thiếu `.venv`).

1. `@test` — OWNS: `tools/tests/v8-c3-*.test.mjs`, `engine/tests/test_v8_c3_*.py`
   - Test đỏ trước cho: `POST /api/mock/fill` nạp transcript + giải thích hợp lệ & từ chối sửa `thi thật`; `POST /api/transcribe-audio` tách transcript offline bằng Whisper; công cụ MCP `nhip_fill_explanations`; chọn nhiều Part bằng checkbox khi Luyện đề; Question Navigator Sidebar; Reading Part 6–7 gom cụm + gạch loại đáp án; màn Xem lại 2 cột lọc Part/Sai/Đánh dấu + hiện thẳng transcript & giải thích (kể cả trang tổng kết câu sai ở `quiz.js`); đảm bảo **Thi thật** vẫn tắt 100% mọi hỗ trợ.

2. `@code-backend` — OWNS: `tools/server.mjs`, `tools/mcp-server.mjs`, `tools/lib/mock.mjs`, `engine/src/toeic_grader/web/routes/exams.py` (hoặc router tương ứng), `engine/src/toeic_grader/transcription/**`
   - `tools/server.mjs` + `tools/lib/mock.mjs`: mở endpoint `POST /api/mock/fill` dùng lại logic chuẩn hoá của `mock fill` (cập nhật transcript, giải thích, lưu ý theo đề/câu mà không bịa đáp án hay đổi ID đã build).
   - `tools/mcp-server.mjs`: thêm công cụ `nhip_fill_explanations` cho phép trợ lý nạp giải thích/transcript hàng loạt từ tệp/cấu trúc có kiểm nguồn.
   - Python `engine`: thêm `POST /api/transcribe-audio` chạy **Whisper offline sẵn có trong `engine/`** để tách transcript kèm mốc thời gian cho audio Part 1–4 (chạy cục bộ, giữ nguyên bảo vệ `Host`/`Origin`/`X-Engine-Key` và khoá an toàn đường dẫn).

3. `@code-ui` — OWNS: `js/domain/exam.js`, `js/features/exam.js`, `js/features/quiz.js`, `js/features/practice.js`, `js/features/mock-new.js`, `css/pages.css`, `css/components.css`
   - `practice.js`: tách khu vực **Đề thi thử (Mock Tests)** riêng biệt khỏi danh sách bài tập về nhà.
   - `exam.js` (màn giới thiệu): thay radio cứng bằng **checkbox chọn nhiều Part** khi chọn chế độ **Luyện**, kèm tuỳ chọn bấm giờ hoặc không bấm giờ.
   - `exam.js` (phòng Luyện theo chuẩn STUDY4 / TestGlider / Migii):
     - **Question Navigator Sidebar** bên phải (1–200, trạng thái đã làm / gắn cờ xem lại / đúng-sai khi xem lại).
     - **Listening Player** cho chế độ Luyện: thanh tua, tốc độ (`0,85× / 1× / 1,15×`), nhảy `-5s / +5s`, nút mở xem transcript ngay cạnh audio (ẩn hoàn toàn ở **Thi thật**).
     - **Reading Part 6–7**: hiển thị trọn cụm đoạn văn kèm các câu hỏi thuộc cụm và nút bấm **gạch loại đáp án** (`strikethrough`).
   - `exam.js` (`?view=review`) & `quiz.js`: bố cục 2 cột (lưới câu sticky + chi tiết câu), lọc theo `Tất cả / Sai / Đánh dấu / Từng Part`, gom cụm Part 3–4 và Part 6–7, hiện trực tiếp transcript + giải thích đáp án (kể cả trong danh sách câu sai ở `quiz.js:268-278`), kèm nút **Sửa / Bổ sung transcript & giải thích tại chỗ** gọi `POST /api/mock/fill` và nút **Tách transcript offline (Whisper)** gọi `POST /api/transcribe-audio`.
   - `mock-new.js`: thêm khu vực dán/tải JSON transcript & giải thích hoặc kích hoạt tách Whisper ngay khi tạo đề.

4. `@ui` (chỉ đọc) & `@exec-1` (kiểm chéo):
   - `@ui`: kiểm Playwright sáng & tối ở `1366×768`, `1920×1080`, `375×812` cho `#/practice`, màn tạo đề, phòng Luyện (Listening + Part 6–7), màn **Thi thật** (xác nhận tĩnh 100%, không lộ transcript/giải thích) và màn Xem lại 2 cột.
   - `@exec-1`: chạy `cmd /c "npm run check -- --engine < NUL"`, `pytest`, `ruff check`, `node tools/content.mjs clean`.

DONE MEANS: test đỏ → xanh; đủ 3 đường nạp transcript/giải thích; UX STUDY4/TestGlider chạy mượt; Thi thật tĩnh 100%; `npm run check -- --engine` & Playwright đạt 0 lỗi; ghi nối 1 dòng tiến độ vào `docs/swarm/BO-NHO.md` (Chặng 3 xong, Chặng 4 sẵn sàng); không ghi mã định danh model vào commit/PR; không tự `git push`/merge/tag.
```

### Chặng 4 — Hoàn thiện Nói & Viết (`v8/chang-4-noi-viet-v7-1-v7-2`)

```text
/swarm Đọc AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, docs/agent/sua-ma.md, docs/agent/noi-viet.md, docs/luu-tru/ke-hoach-v7.md (mục 3 & 4) và docs/ke-hoach-v8-hoan-thien-toan-dien.md (mục 1.2 lỗi 15–19 & mục 4 Chặng 4).

Thực hiện Chặng 4 trên nhánh mới `v8/chang-4-noi-viet-v7-1-v7-2` từ Chặng 3. `@coordinator` điều phối các worker **Gemini 4 Hydrogen**, không tự sửa mã.
Nhịp chạy bắt buộc: Nhịp 1 (`@test` viết & chạy test đỏ) → Nhịp 2 (`@code-grading`, `@code-pron`, `@code-sw-ui` sửa song song trên `workspace: "share"`) → Nhịp 3 (land về nhánh chung, `@ui` kiểm Playwright và `@exec-1` chạy cổng kiểm chứng; fallback `uv run --project engine` nếu worktree thiếu `.venv`).

1. `@test` — OWNS: `tools/tests/v8-c4-*.test.mjs`, `engine/tests/test_v8_c4_*.py`, `engine/tests/fake_claude.py`
   - Test đỏ trước cho: `evidence.py`/`content.py` đọc đúng `item["text"]` trên đề video Q1–2; `sw.js` không kéo bài luyện lẻ lên thang 0–200 ETS và không ghi đè điểm đề đủ; `fluency.py` cắt khoảng lặng theo `[first, last]`; `sw-self-check.js` dùng `{ type: 'error' }`; `gop.py` giữ căn chỉnh pass 1 khi pass 2 `None`; `grading/store.py` không mở lại 151 kết nối SQLite; bộ mẫu vàng 20–30 câu (`v7-1`) chạy với `fake_claude.py` (thêm chế độ hết giờ, hết lượt, MCP lỗi, Writing); `validate.py` kiểm `quote`, `timestamp_s`, `WORD_BUDGETS` đồng bộ nhãn giây JS; khoá theo bài khi chấm đồng thời; thang 0–200 ETS khớp bảng mốc; phát hiện âm cuối VN & tín hiệu GOP thứ hai (`v7-2`); độ dễ hiểu Q1–2 từ Whisper; Top âm vị hay sai; hàng đợi nhiều đề `#/sw/practice` (`v6-B`).

2. `@code-grading` — OWNS: `engine/src/toeic_grader/grading/**`, `engine/src/toeic_grader/prompts/**`, `engine/src/toeic_grader/rubrics/**`, `engine/src/toeic_grader/pipeline/evidence.py`, `engine/src/toeic_grader/pipeline/content.py`, `engine/src/toeic_grader/pipeline/fluency.py`
   - Sửa `evidence.py:413-414` & `content.py:116` đọc đúng `item["text"]`; `fluency.py:37-58` cắt khoảng lặng trong `[first, last]`; `grading/store.py:155-292` tái dùng 1 kết nối SQLite cho `learner_history`.
   - Hoàn thiện `v7-1`: tạo bộ fixture mẫu vàng (20–30 bằng chứng Speaking + Writing) và script đo độ ổn định 2 lần chấm; siết kiểm mã trong `grading/validate.py` (`quote` là chuỗi con thực, `timestamp_s` hợp lệ, Q3–11 có câu mẫu, độ dài bài mẫu Writing, nhận xét tiếng Việt có dấu); hợp nhất `WORD_BUDGETS` làm một nguồn duy nhất sinh bảng prompt; khoá theo bài giữa API / Claude Code / MCP và xoá điểm cũ khi thu âm lại; chuẩn hoá `scale.py` theo bảng mốc mô tả ETS (không cho toàn 3, Q11 = 3 vọt mức 8, ghi rõ "ước tính"); báo đúng lỗi hết giờ / MCP không khởi động được.

3. `@code-pron` — OWNS: `engine/src/toeic_grader/pipeline/gop.py`, `engine/src/toeic_grader/pipeline/runner.py`, `engine/src/toeic_grader/pipeline/phonemes*.py`, `engine/src/toeic_grader/tts/models.py` (hoặc module quản lý tải model sẵn có), `engine/src/toeic_grader/web/routes/pronunciation.py`
   - Sửa `gop.py:228-236` giữ căn chỉnh pass 1 khi pass 2 trả `None`.
   - Hoàn thiện `v7-2`: endpoint + kiểm SHA-256 tải bộ mô hình **5-PA (~355 MB)** từ UI (không auto tải khi chưa yêu cầu); bộ phát hiện **âm cuối & cụm phụ âm tiếng Việt** (`/s z t d k p/`, `/θ/ → /t/`, `/ð/ → /d, z/`); **tín hiệu thứ hai CTC GOP** chỉ gắn cờ khi cả hai tín hiệu đồng thuận; thước đo **độ dễ hiểu Q1–2** từ độ tin cậy từng từ của Whisper (3 mức rõ / nhìn chung rõ / khó nghe, ghi "ước tính", không quy ra điểm 0–200); tổng hợp **Top âm vị hay sai** cho người học.

4. `@code-sw-ui` — OWNS: `js/domain/sw.js`, `js/features/sw.js`, `js/features/sw-self-check.js`, `js/features/sw-recorder.js`, `js/features/sw-marker.js`, `js/features/sw-grade.js`, `js/features/sw-practice.js`, `js/features/sw-speaking-practice.js`, `js/features/sw-writing-practice.js`, `js/features/sw-review.js`, `js/features/sw-writing-review.js`, `js/features/settings.js`, `css/sw.css`
   - Sửa `js/domain/sw.js:633-649, 688-701` (không kéo bài luyện lẻ lên 0–200 ETS, không ghi đè điểm đề đủ) và đồng bộ nhãn giây `:209-212` khớp `WORD_BUDGETS`.
   - Sửa `sw-self-check.js:321,327,344` (`{ type: 'error' }`), `sw-recorder.js:356,614` (không treo `beep()` khi `AudioContext` suspended), `sw-marker.js` (dọn video, chặn phím tắt qua modal, `aria-disabled` bàn phím).
   - UI `v7-2`: nút tải/kiểm trạng thái model **5-PA (355 MB)** trên `#/settings` & `#/sw`; hiển thị 3 mức độ dễ hiểu Q1–2 và thẻ **Top âm vị hay sai** trên màn xem lại Speaking.
   - Hoàn thiện **`v6-B` (`#/sw/practice`)**: hàng đợi luyện nhiều đề / nhiều phần liên tiếp liền mạch.

5. `@ui` (chỉ đọc) & `@exec-1` (kiểm chéo):
   - `@ui`: Playwright sáng & tối `1366`, `1920`, `375` cho `#/sw`, `#/sw/practice`, `#/sw/review`, tải 5-PA (giả lập/trạng thái), Top âm vị hay sai.
   - `@exec-1`: chạy `cmd /c "npm run check -- --engine < NUL"`, `pytest`, `ruff check`, `node tools/content.mjs clean`.

DONE MEANS: toàn bộ test đỏ chuyển xanh; bộ mẫu vàng chạy ổn định; 5-PA + âm cuối + 2nd signal + Q1–2 intelligibility + `#/sw/practice` hoạt động; 0 lỗi `npm run check -- --engine` & Playwright; ghi nối 1 dòng tiến độ vào `docs/swarm/BO-NHO.md` (Chặng 4 xong, Chặng 5 sẵn sàng); không ghi mã định danh model vào commit/PR; không tự `git push`/merge/tag.
```

### Chặng 5 — Khép kín 4 kỹ năng, E2E trên CI & Đồng bộ tài liệu (`v8/chang-5-4-ky-nang-ci-tai-lieu`)

```text
/swarm Đọc AGENTS.md, docs/swarm/SPEC.md, docs/swarm/QUY-TAC-TOOL.md, docs/swarm/BO-NHO.md, docs/agent/sua-ma.md, docs/agent/noi-viet.md và docs/ke-hoach-v8-hoan-thien-toan-dien.md (mục 4 Chặng 5 & mục 5).

Thực hiện Chặng 5 (chặng cuối `v2.5.0`) trên nhánh mới `v8/chang-5-4-ky-nang-ci-tai-lieu` từ Chặng 4. `@coordinator` điều phối các worker **Gemini 4 Hydrogen**, không tự sửa mã.
Nhịp chạy bắt buộc: Nhịp 1 (`@test` viết & chạy test đỏ) → Nhịp 2 (`@code` và `@docs` sửa song song trên `workspace: "share"`) → Nhịp 3 (land về nhánh chung, `@ui` kiểm Playwright toàn bộ và `@exec-1` chạy cổng kiểm chứng; fallback `uv run --project engine` nếu worktree thiếu `.venv`).
Ngoại lệ phạm vi CI đã được người học duyệt riêng cho Chặng 5: được phép sửa `.github/workflows/kiem-tra.yml` để đưa Playwright E2E vào CI.

1. `@test` — OWNS: `tools/tests/v8-c5-*.test.mjs`, `tools/ui-smoke.py`, `tools/features-e2e.py`
   - Viết test đỏ cho: `js/domain/stats.js` tính cả Speaking & Writing vào `streak`, `activeDays` và thẻ **4 kỹ năng** (không làm rụng chuỗi ngày dữ liệu cũ); mở rộng `tools/ui-smoke.py` & `tools/features-e2e.py` phủ đủ luồng mới của v8 (Phát âm Từ vựng US/UK/0,85×, Luyện đề Listening/Transcript + Thi thật tĩnh, Nói & Viết `#/sw/practice` với `fake_claude.py`, sáng & tối ở `1366×768`, `1920×1080`, `375×812`).

2. `@code` — OWNS: `js/domain/stats.js`, `js/features/home.js`, `js/features/stats.js`, `.github/workflows/kiem-tra.yml`
   - Đưa hoạt động Speaking & Writing vào `streak`, `activeDays` và tổng quan **4 kỹ năng** ở `js/domain/stats.js`, cập nhật hiển thị ở `home.js` & `stats.js` (tôn trọng dữ liệu hiện có, không sửa `du-lieu/`, không thay đổi `SCHEMA`).
   - Cập nhật `.github/workflows/kiem-tra.yml` chạy bộ Playwright E2E (`ui-smoke.py` + `features-e2e.py`) tự động sau các bước kiểm thử sẵn có.

3. `@docs` — OWNS: `AGENTS.md`, `README.md`, `huong-dan.html`, `CHANGELOG.md`, `docs/agent/*.md`, `docs/ke-hoach-v8-hoan-thien-toan-dien.md`, `docs/swarm/BO-NHO.md`
   - Đồng bộ toàn bộ tài liệu theo `v2.5.0` (tính năng phát âm US/UK/tập nói offline, Luyện đề & Listening kiểu mới, 3 đường nạp transcript/giải thích, 5-PA & hàng đợi `#/sw/practice`, 4 kỹ năng trong chuỗi ngày).
   - Giữ `AGENTS.md` ≤ 110 dòng và ≤ 6500 byte; đảm bảo 100% tài liệu chuẩn Unicode NFC và qua `tools/tests/harness-v5.test.mjs`.

4. `@ui` (chỉ đọc) & `@exec-1` (kiểm chéo cuối):
   - `@ui`: chạy toàn bộ `ui-smoke.py` & `features-e2e.py` sáng/tối `1366`, `1920`, `375`, xác nhận 0 tràn ngang, 0 lỗi console/HTTP.
   - `@exec-1`: chạy `cmd /c "npm run check -- --engine < NUL"`, `node tools/evals/grade.mjs selftest`, `pytest`, `ruff check`, `node tools/content.mjs clean` và `git status -sb`.

DONE MEANS: 4 kỹ năng khép kín trong `streak`/`activeDays`; CI `.github/workflows/kiem-tra.yml` tích hợp Playwright E2E; `npm run check -- --engine`, `harness-v5.test.mjs`, `evals selftest`, Playwright đạt 0 lỗi; `node tools/content.mjs clean` sạch; ghi nối 1 dòng tổng kết `v2.5.0` vào `docs/swarm/BO-NHO.md`; không ghi mã định danh model vào commit/PR; nộp bản nháp release notes `v2.5.0` chờ người học duyệt (không tự `git push`/merge/tag).
```

---

## 0-cũ. Lưu trữ: Phiên tiếp theo sau P6 (soạn ngày 2026-12-09): audit UX máy tính, audit mã theo `ponytail`, phát hành `v2.2.0`

Tình trạng: P6.2 + P6.4 bước 1 (PR #25), P6.3 (PR #26), P6.1 nhập YouTube (PR #27) đã merge; PR #28 (kiểm thử Speaking đa góc nhìn, lỗi 20–23) và PR #29 (AGENTS.md gọn lại) mở ngày 2026-12-09. P6.4 bước 2 chờ bộ mẫu chấm tay. Chi tiết: `docs/luu-tru/ke-hoach-p6-speaking.md`, `CHANGELOG.md` mục [Chưa phát hành].

```text
Đọc AGENTS.md, docs/agent/sua-ma.md, docs/agent/noi-viet.md, docs/luu-tru/ke-hoach-p6-speaking.md, CHANGELOG.md (mục Chưa phát hành) và .agents/agents/ui.md.

0. PR lehuymanh/TOEIC_GRADER#28 (kiểm thử đa góc nhìn) và #29 (AGENTS.md gọn): còn mở thì xem CI; xanh thì merge (squash), đỏ thì sửa. Mỗi chặng dưới đây là một PR, CI xanh (kiem-tra; kiểm thử cài đặt Windows, macOS khi chạm trình cài) mới sang chặng sau. Mỗi lỗi sửa có test trượt trên mã cũ, đạt trên mã mới, rồi chạy thật trên máy chủ thử `node tools/server.mjs --data .tmp/du-lieu --port <cổng>` bằng Playwright; không đụng du-lieu/.

1. Audit UX, CHỈ màn máy tính (không kiểm màn điện thoại): 1280×800, 1366×768, 1536×864, 1920×1080, sáng và tối. Theo https://github.com/emilkowalski/skills: emil-design-eng, review-animations, interrupt-ui, remove-animations, break-ui (dữ liệu xấu nhất: tên đề dài, danh sách rỗng/1/rất nhiều, số lớn), fix-layout-shift (sau tương tác: nhãn nút đổi rộng, đồng hồ không tabular-nums, toast chèn giữa phiên, scrollbar khi mở hộp thoại). Ưu tiên Nói & Viết (#/sw: thư viện + thêm đề video/YouTube/Writing, phòng luyện Speaking và Writing, xem lại, đánh mốc video, sửa đề Writing), rồi các trang khác.
   - Cách chạy: swarm agent con, Haiku xen kẽ Sonnet. Haiku: quét máy móc theo nhóm trang (chụp ảnh, lỗi console/HTTP, tràn ngang, đo layout shift bằng PerformanceObserver, liệt kê transition/animation trong css/). Sonnet: phán đoán (đối chiếu chuẩn Emil, xếp mức Hỏng/Xấu/Mong manh, đề xuất sửa). Phiên chính tổng hợp, tự kiểm lại từng phát hiện trước khi sửa.
   - Đã thấy trước (chưa sửa): css/components.css:283 và :842 `transition: all`; css/components.css:605–606 `ease-in` khi đóng panel/overlay (nên ease-out, exit nhanh hơn enter); css/tokens.css:125 thời lượng 360ms (kiểm nơi dùng, UI nên ≤ 300ms trừ modal/drawer/toast); kiểm mọi `:hover` đã bọc `@media (hover: hover) and (pointer: fine)` chưa (css/pages.css:1263 đã có mẫu).
   - Báo cáo: bảng | Trước | Sau | Vì sao | kèm file:dòng, kết luận Block/Approve; sửa trong một PR.

2. Audit chất lượng mã nguồn: nhất quán, gọn, đúng theo skill `ponytail` (và `ponytail-review` để review trước merge); nạp skill trước khi làm, không có skill thì hỏi người học nguồn của nó. Phạm vi js/, css/, tools/, engine/src/. Báo cáo trước (bảng: vấn đề, file:dòng, mức, đề xuất); sửa các mục nhỏ, rõ ràng, có test bảo vệ; refactor lớn (đổi cấu trúc nhiều tệp, đổi API) thì hỏi trước. Giữ luật: script cổ điển window.TA, không ES modules, không thêm thư viện.

3. Phát hành v2.2.0 theo skill release-nhip-version: `npm run check -- --engine`, ruff, CHANGELOG, README, test phiên bản; người học tự bấm Publish bản phát hành. Báo cáo bằng tiếng Việt: đã làm gì, kiểm thế nào, lỗi tìm được (bảng), việc còn lại.

Cuối mỗi chặng: `node tools/content.mjs clean`, dừng đúng máy chủ thử mình khởi động. Không ghi mã định danh model vào commit, PR.
```

---

## 1. Checklist bắt buộc cho mọi phiên làm việc

- Luôn đọc `AGENTS.md`, `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` và `docs/swarm/BO-NHO.md` trước khi lên kế hoạch.
- Tuân thủ `docs/agent/sua-ma.md` (script cổ điển `window.TA`, không ES modules/dependency mới, chuẩn UI `emilkowalski/skills` tập con Web/CSS/UX ưu tiên `AGENTS.md` & `sua-ma.md`, dùng `TA.motion` và `ctx.guard`, giữ sáng mặc định, `375 px` không cuộn ngang) và `docs/agent/noi-viet.md` khi chạm `engine/` hoặc `/api/sw/*`.
- Mọi lệnh `node --test`, `npm run check`, `git push`, `gh` trên bash phải kèm `< /dev/null` để tránh treo chờ stdin.
- Mọi test chạm SQLite tạm trên máy phải đóng kết nối trước khi xoá thư mục tạm (`try { ... } finally { h?.db?.close(); }`) để không lỗi `EBUSY` trên CI `windows-latest`.
- Nếu thay đổi giao diện (`js/`, `css/`, `index.html`), mặc định kiểm chứng bằng **Playwright 1-shot** (`engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` hoặc kịch bản Playwright trong `.tmp/`): sáng & tối ở `1366×768`, `1920×1080`, `375×812` (0 tràn ngang, 0 lỗi console/HTTP). Chỉ dùng `agent-browser` khi cần tự khám phá giao diện chưa rõ selector.
- Kết thúc phiên: `node tools/content.mjs clean < /dev/null`, `npm run check < /dev/null` (và pytest `engine/` nếu có sửa `engine/`), mở PR, chờ CI `Kiểm tra` trên `windows-latest` đạt xanh rồi merge và kéo `main` về sạch.

---

## 2. Chặng P1a — Hoàn thiện phòng luyện & chấm điểm Nói & Viết (`G5c + G5d`)

### 2A. Mẫu dùng với luồng 1 agent (Plan → Execute)

```text
Đọc `AGENTS.md`, `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P1a), `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md` (G5c và G5d), `docs/agent/sua-ma.md`, `docs/agent/noi-viet.md` và `docs/swarm/BO-NHO.md`.

Thực hiện trọn vẹn Chặng P1a (`G5c + G5d`) trên nhánh mới tạo từ `main`:
1. `G5c` — Phòng luyện Nói & Viết trong `#/sw`:
   - Speaking (`Q1–Q11`): hiển thị đề, phát audio/video theo mốc thời gian nếu có, đồng hồ chuẩn bị & ghi âm theo từng câu, nộp bài qua `/api/sw/*` (giữ nguyên mọi kiểm tra `Host`, `Origin`, `X-Engine-Key`).
   - Writing (`Q1–Q8`): đồng hồ theo part, đếm từ, lưu nháp cục bộ qua `ctx.guard` và nộp bài vào bộ máy Python.
2. `G5d` — Lịch sử & màn xem chấm điểm rubric:
   - Danh sách các lượt đã nộp theo đề, trạng thái chờ chấm / đã chấm qua MCP `toeic-speaking`, màn chi tiết từng câu + điểm rubric + nhận xét.
3. Kiểm chứng:
   - Viết/cập nhật test JS (`tools/tests/`) và Python (`engine/tests/` nếu chạm engine); nhớ đóng `h?.db?.close()` trước khi dọn thư mục tạm để qua Windows CI.
   - Chạy `npm run check < /dev/null` (và `npm run check -- --engine < /dev/null` nếu có sửa `engine/`).
   - Khởi động máy chủ cục bộ `node tools/server.mjs` và kiểm tra bằng `agent-browser` (sáng/tối, `1366×768`, `1920×1080`, và smoke không cuộn ngang ở `375×812`).
4. Cập nhật `huong-dan.html` (nếu đổi thao tác), ghi nối vào `docs/swarm/BO-NHO.md`, dọn `.tmp/` bằng `node tools/content.mjs clean < /dev/null`, commit, mở PR, theo dõi CI `Kiểm tra` (`windows-latest`) tới khi xanh rồi merge về `main` và báo cáo ngắn gọn bằng tiếng Việt.
```

### 2B. Mẫu dùng với `/swarm`

```text
/swarm Đọc `AGENTS.md`, `docs/swarm/SPEC.md`, `docs/swarm/QUY-TAC-TOOL.md`, `docs/swarm/BO-NHO.md`, `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` (P1a) và `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md` (G5c, G5d).

Triển khai Chặng P1a (`G5c + G5d`) trên nhánh mới từ `main` và điều phối các thành viên theo đúng `QUY-TAC-TOOL.md` (dùng `rg` qua `run_command`, tuyệt đối không gọi `grep_search`):
- `@code`: hoàn thiện phòng luyện Speaking (`Q1–Q11`), Writing (`Q1–Q8`) và màn lịch sử + xem điểm rubric `#/sw/...` đúng chuẩn `window.TA`, `TA.motion`, `ctx.guard`, giữ nguyên kiểm tra `Host`/`Origin`/`X-Engine-Key`.
- `@test`: bổ sung test JS (nhớ `h?.db?.close()` trên Windows) và test E2E/API tương ứng; mọi lệnh CLI kèm `< /dev/null`.
- `@security`: rà soát tuyến `/api/sw/*`, đường dẫn tệp ghi âm/ảnh và không lộ token/bí mật.
- `@ui`: kiểm tra giao diện thật qua `agent-browser` ở chế độ sáng & tối (`1366`, `1920` và smoke không cuộn ngang `375×812`).
- `@docs`: cập nhật `huong-dan.html` nếu cần và ghi nối kết quả vào `docs/swarm/BO-NHO.md`.
- `@exec`: chạy `npm run check < /dev/null` và `node tools/content.mjs clean < /dev/null`.

Chỉ báo cáo hoàn tất sau khi `npm run check` đạt, mở PR, CI `Kiểm tra` trên `windows-latest` xanh và đã merge về `main`.
```

---

## 3. Chặng P1b — Tự học Nói & Viết không cần AI (`G6`)

```text
Đọc `AGENTS.md`, `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P1b — G6), `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`, `docs/agent/sua-ma.md`, `docs/agent/noi-viet.md` và `docs/swarm/BO-NHO.md`.

Thực hiện Chặng P1b (`G6`) trên nhánh mới từ `main`:
1. Bổ sung chế độ tự luyện Nói & Viết không cần bật trợ lý AI: hiển thị gợi ý khung trả lời, cụm từ trọng tâm và bài mẫu đối chiếu theo câu trong phòng luyện `#/sw`.
2. Thêm bảng tự đánh giá theo rubric TOEIC SW (checklist từng tiêu chí) và lưu kết quả tự đánh giá vào SQLite (`du-lieu/` phía runtime) để người học theo dõi trước/sau khi nhờ chấm lại.
3. Thêm nút "Luyện lại câu vừa làm chưa tốt" giữ nguyên ngữ cảnh đề và câu đó.
4. Thêm test JS/Python (nhớ `h?.db?.close()`), chạy `npm run check < /dev/null`, duyệt giao diện `agent-browser` (sáng/tối, `1366`/`1920`/`375`), cập nhật `docs/swarm/BO-NHO.md`, mở PR, chờ CI Windows xanh rồi merge về `main`.
```

---

## 4. Chặng P2 — Nâng cấp vòng lặp tự học hằng ngày (Listening · Reading · Từ vựng)

```text
Đọc `AGENTS.md`, `docs/luu-tru/ke-hoach-v5-hoan-thien-thuc-te.md` (mục P2), `docs/agent/sua-ma.md` (gồm chuẩn UI `emilkowalski/skills`), `docs/agent/dong-bo.md` và `docs/swarm/BO-NHO.md`.

Thực hiện Chặng P2 trên nhánh mới từ `main` (giữ tương thích cả `Nhip.cmd` lẫn mở trực tiếp `index.html` qua `file://`, không gọi mạng nền, không tăng `SCHEMA`, giữ parity `parseVocabLines` app ↔ CLI):
1. **P2.1 — Mistake Drill (`mistakes`)**: lọc theo Part / loại lỗi / "rất chắc mà sai" / "chưa ôn lại" và chạy phiên ôn 5 hoặc 10 câu ngay tại chỗ (câu trắc nghiệm thật nếu có `m.qid` + `options`, thẻ tự nhớ nếu ghi tay); lưu `drillStreak`/`drillLastAt`/`drillCount` trên lỗi sai, đúng 2 lần ở 2 ngày khác nhau mới đánh dấu `fixed = true`.
2. **P2.2 — Phủ rộng `TA.selCard` & ghi chú 1 dòng**: bảo đảm bôi đen tạo thẻ (`js/features/shared/selection-card.js`, `TA.selCard.placePill`) mượt ở màn xem lại đáp án bài tập/thi thử, transcript chép chính tả và bài mẫu/transcript SW (ẩn khi Thi thật và khi in); thêm ghi chú 1 dòng gắn câu lưu vào `state.notes[]` qua `ref` và hiện ngược lại trong `#/notes`.
3. **P2.3 — Bộ từ gốc TOEIC offline & Nhập CSV/TSV/Anki trên UI**: giữ nguyên `parseVocabLines`, thêm nhập tệp/dán CSV/TSV/Anki (`parseDelimited`) kèm xem trước cột & đổi ánh xạ trước khi lưu, không ghi đè mất tiến độ FSRS đang học; thêm 3 bộ từ khởi động TOEIC offline (`js/domain/vocab-packs.js`) tự làm giàu IPA + `dict` từ lõi `data/tu-dien-loi.js` (0 gọi mạng nền).
4. **P2.4 — Audio Loop A–B (`0,75× / 1× / 1,15×`)**: thanh lặp đoạn A–B dùng chung cho chép chính tả, bài tập nghe (`quiz`) và màn Xem lại đề thi thử (`exam?view=review`), tuyệt đối giữ tĩnh màn Thi thật `exam` (Q4).
5. Bổ sung unit test (`tools/tests/p2-daily-loop.test.mjs`, đóng `h?.db?.close()` nếu chạm SQLite), chạy `npm run check < /dev/null`, duyệt bằng Playwright 1-shot (`tools/ui-smoke.py`) theo chuẩn `emilkowalski/skills` (sáng/tối, `1366`/`1920`/`375`, `break-ui`, không layout shift), cập nhật `huong-dan.html` & `docs/swarm/BO-NHO.md`, mở PR, chờ CI Windows xanh rồi merge về `main`.
```
