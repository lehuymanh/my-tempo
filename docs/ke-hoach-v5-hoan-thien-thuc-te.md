# Kế hoạch Nhịp v5: Hoàn thiện thực tế cho người tự học TOEIC

- **Ngày lập:** 2026-12-06
- **Mốc nền:** nhánh `main` tại `3fb705e` (bản phát hành thử `v2.0.0-beta.1`, kèm `Cai-dat-Noi-Viet.cmd`)
- **Tài liệu liên quan:** `AGENTS.md`, `docs/ke-hoach-v4-gop-noi-viet.md`, `docs/agent/noi-viet.md`, `docs/agent/sua-ma.md`, `docs/PROMPT-PHIEN-TIEP-THEO.md`

---

## 1. Hiện trạng sản phẩm tại mốc `3fb705e`

Nhịp hiện có hai phần chính cùng chạy trên kiến trúc tĩnh offline-first (`index.html` + `file://` hoặc máy chủ cục bộ `tools/server.mjs` + SQLite `du-lieu/nhip.db`):

1. **Vòng học nền Listening · Reading · Từ vựng (v1–v3, đã hoàn thiện cốt lõi):**
   - Lịch buổi học, nội dung bài học Markdown, ghi chú kiểu Cornell (`js/features/notes.js`, `js/domain/notes.js`), trích dẫn nguyên tắc học (`js/domain/principles.js`).
   - Thẻ từ vựng lặp lại giãn cách FSRS-6, lõi từ điển offline (`data/tu-dien-loi.js`), tra nhanh IPA/âm thanh/ảnh theo quy trình chuẩn, bôi đen tạo thẻ (`js/features/shared/selection-card.js`).
   - Bài tập Part 1–7, chép chính tả từ bài nghe/video/YouTube (`dictations`), phòng thi thử 100/200 câu (`exam`), sổ lỗi sai (`mistakes`), trang tiến độ (`progress`), chuyển động tôn trọng `prefers-reduced-motion` (`js/core/motion.js`).
2. **Phần Nói & Viết gộp từ bộ máy Python (v4, đã hoàn thành tới `G5b` và đóng gói thử `v2.0.0-beta.1`):**
   - Máy chủ cục bộ `tools/server.mjs` chạy ngầm bộ máy Python (`engine/`) và chuyển tiếp `/api/sw/*` qua `js/core/sw.js`, `js/domain/sw.js`.
   - Đã có khung trang `#/sw` (`js/features/sw.js`), thư viện đề, thêm đề video/Writing và sửa đề Writing (`js/features/sw-library.js`, `js/features/sw-writing-edit.js`), MCP `toeic-speaking` và trình cài `Cai-dat-Noi-Viet.cmd` cho người dùng Windows.
3. **Khoảng trống thực tế còn lại:**
   - Phần Nói & Viết mới dừng ở thư viện & biên tập đề (`G5a–G5b`), chưa có phòng luyện bấm giờ & nộp bài (`G5c`) và lịch sử/chấm điểm rubric (`G5d`), cũng chưa có chế độ tự luyện không cần AI (`G6`).
   - Vòng lặp tự học hằng ngày vẫn còn ma sát: câu sai mới liệt kê để đọc lại chứ chưa luyện lại thành lượt ngắn; từ vựng FSRS chưa nối sang thực hành nói/viết; chưa có bộ từ gốc TOEIC hoặc nhập CSV/Anki trực tiếp trên giao diện; sao lưu còn phụ thuộc thao tác xuất thủ công.

---

## 2. Tham chiếu các ứng dụng hiện có & 5 nhu cầu cốt lõi của người học

| Nhóm ứng dụng tham chiếu | Điểm làm rất tốt nên học | Điểm còn thiếu khi dùng thực tế dài hạn | Nhịp giải quyết thế nào |
| --- | --- | --- | --- |
| **STUDY4, Migii, Prep, Santa TOEIC** | Phân tích tỷ lệ đúng theo từng Part, làm lại câu sai theo nhóm, canh tốc độ từng câu | Dữ liệu khoá theo tài khoản thuê bao, không gắn được trực tiếp tài liệu lớp học riêng của người học | Giữ toàn bộ tài liệu & tiến độ trên máy người học; bổ sung Mistake Drill và đề xuất việc có ROI cao nhất |
| **Anki (FSRS), MochiVocab** | Lịch ôn FSRS chuẩn xác, nhập deck CSV/Anki nhanh, nhắc từ sắp quên | Thẻ dễ tách khỏi ngữ cảnh câu nghe/đọc thực tế; ít chuyển từ "biết nghĩa" sang "nói/viết được" | Giữ FSRS-6, thêm bộ từ gốc offline + nhập CSV/Anki trên UI, gắn `TA.selCard` toàn app và kéo từ vào lúc Nói & Viết |
| **ELSA Speak, TOAST, Giáo viên AI** | Bấm giờ chuẩn bị/trả lời sát đề thật, chấm theo rubric rõ từng tiêu chí, lưu lịch sử để soi tiến bộ | Thu phí định kỳ, rời rạc với phần Listening/Reading và sổ từ vựng của người học | Chạy Nói & Viết ngay tại `#/sw` trên máy chủ cục bộ, chấm qua bộ máy + MCP `toeic-speaking` và gộp về bảng tiến độ chung |

Từ đối chiếu trên và thói quen học thực tế của người tự học TOEIC, chặng v5 tập trung vào **5 nhu cầu thiết thực nhất**:

1. **Mở app là biết hôm nay làm gì để tăng điểm nhanh nhất (ROI cao, ít ma sát):** nhìn ngay Part đang hổng nhiều nhất, số thẻ đến hạn và việc cần làm trong 15–20 phút.
2. **Ôn xoáy đúng lỗi sai cho tới khi hết sai (Mistake Drill):** câu sai không chỉ để "xem lại đáp án", mà phải bật thành phiên ôn ngắn theo Part/bẫy và chỉ gỡ khỏi hàng đợi nóng khi trả lời đúng lặp lại.
3. **Đưa từ vựng từ thụ động sang chủ động:** bôi đen tạo thẻ được ở mọi màn hình (kể cả xem lại đáp án, transcript, đề SW), kèm ghi chú 1 dòng gắn câu và gợi ý dùng từ vừa học ngay khi tập Nói & Viết.
4. **Nghe lại đúng đoạn vấp & khởi động không cần CLI:** lặp đoạn âm thanh A–B khi luyện nghe/chép chính tả, có sẵn bộ từ gốc TOEIC offline hoặc nhập CSV/Anki ngay trên UI.
5. **Khép kín Nói & Viết, an toàn sao lưu & phát hành Windows ổn định:** đủ phòng luyện, tự học không cần AI, sao lưu vào thư mục đồng bộ đám mây trên máy và bản phát hành `v2.0.0` hoàn chỉnh.

---

## 3. Lộ trình 4 chặng hoàn thiện thực tế (v5)

### Chặng P1a — Khép kín vòng luyện & chấm Nói & Viết (`G5c + G5d`)

- **Phạm vi (nối tiếp `docs/ke-hoach-v4-gop-noi-viet.md`):**
  - `G5c` (Phòng luyện tập): phòng luyện Speaking bấm giờ chuẩn bị/nói theo từng câu (`Q1–Q11`), phát audio/video đề có mốc thời gian, ghi âm trình duyệt và nộp bài về `/api/sw/...`; phòng luyện Writing (`Q1–Q8`) có đồng hồ, đếm từ, lưu nháp tự động và nộp bài.
  - `G5d` (Lịch sử & chấm điểm): danh sách lượt làm theo đề, màn xem điểm từng tiêu chí rubric TOEIC SW và nhận xét theo câu, trạng thái chờ chấm/đã chấm khi dùng MCP `toeic-speaking` hoặc bộ máy.
- **Ràng buộc kỹ thuật:** giữ tương thích script cổ điển `window.TA`, kiểm `ctx.guard` và `TA.motion` khi chuyển màn, giữ nguyên kiểm tra `Host`/`Origin`/`X-Engine-Key` của máy chủ cục bộ.
- **Tiêu chí hoàn thành:** người học mở `#/sw`, làm trọn một đề Speaking hoặc Writing, lưu bài làm, xem kết quả rubric; test Node + Python + duyệt giao diện `agent-browser` (sáng/tối, `1366`/`1920`/`375` px) đạt 0 lỗi.

### Chặng P1b — Tự học Nói & Viết không cần chờ AI (`G6`)

- **Phạm vi:**
  - Hiển thị gợi ý cấu trúc câu trả lời, từ/cụm ăn điểm và bài mẫu đối chiếu theo từng câu Speaking/Writing.
  - Bảng tự rà rubric (self-check) để người học tự chấm nhanh sau khi thu âm hoặc viết xong ngay cả khi không bật trợ lý AI.
  - Luồng làm lại chính câu vừa sai/điểm thấp để giữ nhịp cải thiện trước khi nhờ chấm lại.
- **Tiêu chí hoàn thành:** tắt MCP vẫn mở phòng luyện, xem gợi ý/bài mẫu và lưu tự đánh giá vào SQLite bình thường.

### Chặng P2 — Nâng cấp vòng lặp tự học hằng ngày (Listening · Reading · Từ vựng)

1. **Mistake Drill (Ôn xoáy lỗi sai):**
   - Thêm nút bắt đầu phiên ôn 5–10 câu trực tiếp trên trang Sổ lỗi sai (`mistakes`), lọc theo Part, dạng bẫy hoặc "chưa ôn lại".
   - Theo dõi số lần làm đúng liên tiếp của từng câu sai (ví dụ đúng 2 lần cách ngày mới đánh dấu đã vững).
2. **Phủ rộng `TA.selCard` & ghi chú 1 dòng:**
   - Kích hoạt bôi đen tạo thẻ (`js/features/shared/selection-card.js`) thống nhất trên: màn xem lại đáp án bài tập/thi thử, transcript bài chép chính tả và bài mẫu Nói & Viết (vẫn ẩn khi Thi thật và khi in).
   - Cho phép gắn ghi chú ngắn 1 dòng từ `notes` vào câu đang xem lại để lưu mẹo nhận diện bẫy.
3. **Bộ từ gốc TOEIC offline & Nhập CSV/Anki trên giao diện:**
   - Cho phép nhập trực tiếp danh sách từ dạng CSV/TSV/từ-nghĩa trên màn Từ vựng (kèm xem trước cột trước khi lưu) và 1–2 bộ từ khởi động dựng từ lõi offline `data/tu-dien-loi.js`, không gọi mạng nền.
4. **Audio Loop A–B khi ôn nghe & chép chính tả:**
   - Chọn hai mốc A–B để phát lặp một đoạn nghe khó kèm tốc độ `0.75x / 1x / 1.15x` (chỉ bật ở màn luyện/xem lại, giữ tĩnh hoàn toàn trong màn Thi thật `exam`).
- **Tiêu chí hoàn thành:** chạy tốt ở cả hai chế độ `Nhip.cmd` (SQLite) và `index.html` (`file://`), không phá schema hoặc đồng bộ `content-sync`, đạt kiểm tra `375 px` không cuộn ngang.

### Chặng P3 — Huấn luyện 4 kỹ năng thống nhất (`G7` + ROI Coach + Passive→Active)

1. **Gộp tiến độ 4 kỹ năng (`G7`) & ROI Coach:**
   - Tổng hợp dữ liệu Listening, Reading, Speaking, Writing lên trang Tiến độ & Trang chủ dưới một thước đo rõ ràng.
   - Gợi ý 1–2 hành động có ROI tăng điểm cao nhất cho hôm nay (dựa trên Part hay sai gần đây, độ trễ ôn, số thẻ FSRS đến hạn và lịch làm Nói & Viết).
2. **Từ vựng Thụ động → Chủ động (Passive → Active):**
   - Chọn 2–3 từ người học đang học hoặc có độ ổn định FSRS trung bình làm "từ mục tiêu" hiển thị nhẹ ở góc phòng luyện Speaking/Writing; đánh dấu khi xuất hiện trong bài làm.
3. **Tổng kết tuần cục bộ (Weekly Digest):**
   - Bảng tóm tắt 7 ngày (số phút/buổi, Part mạnh/yếu, lỗi lặp lại nhiều nhất, bài Nói & Viết đã chấm) tính 100% cục bộ, có nút sao chép gọn để người học hỏi AI khi muốn.
- **Tiêu chí hoàn thành:** `0` yêu cầu mạng nền, có unit test cho công thức ROI và tổng kết tuần, thời gian tải trang chính giữ mượt.

### Chặng P4 — Đánh mốc video trực quan, an toàn sao lưu & phát hành `v2.0.0` (`G9`)

1. **Trang đánh dấu mốc video `#/sw/marker/:id`:** giúp người học tự căn mốc câu hỏi cho đề video Speaking ngay trong Nhịp bằng giao diện bấm mốc theo thanh phát video.
2. **Sao lưu vào thư mục đồng bộ đám mây (tùy chọn):** hỗ trợ lưu một bản dự phòng tự động hoặc 1 chạm vào thư mục trên máy do người học chọn (như thư mục OneDrive/Google Drive đồng bộ cục bộ), app vẫn không tự kết nối đám mây.
3. **Gỡ bỏ phần Web tĩnh Grader cũ & đóng gói Windows `v2.0.0` (`G9`):** dọn mã giao diện web tĩnh dư thừa của bộ cũ sau khi mọi luồng đã chạy qua `#/sw`, rà lại `tools/package.mjs`, `Cai-dat-Nhip.cmd`, `Cai-dat-Noi-Viet.cmd`, và phát hành bản `v2.0.0` qua CI `windows-latest`.

---

## 4. Kiểm toán Harness, đánh giá Skill & bằng chứng Eval

### 4.1. Các lỗ hổng Harness đã vá và khoá bằng test

| Hạng mục kiểm toán | Lỗ hổng trước khi sửa | Đã sửa & khoá lại |
| --- | --- | --- |
| `.claude/settings.json` | Thiếu `dict*--online*` ở `permissions.ask`; thiếu `Write(data/content.js)`, `Edit/Write(data/tu-dien-loi.js)`, `Read/Edit/Write(du-lieu/**)` ở `permissions.deny`; thiếu `toeic-speaking` ở `enabledMcpjsonServers` | Đã bổ sung đủ `ask`, `deny` và bật cả `["nhip", "toeic-speaking"]`; khoá trong `tools/tests/harness-v5.test.mjs` |
| `.agents/agents/exec.md`, `security.md` & `docs/swarm/QUY-TAC-TOOL.md` | Khai báo tool không tồn tại `grep_search` (dễ làm agent con treo theo `docs/swarm/SPEC.md`); `QUY-TAC-TOOL.md` còn đường dẫn cứng `E:\TOEIC_GRADER` | Xoá `grep_search`, hướng dẫn dùng `rg` qua `run_command` (và đưa `rg` vào Bảng A), thay đường dẫn cứng bằng thư mục gốc dự án hiện tại |
| `.agents/agents/ui.md` | Mâu thuẫn với `docs/agent/sua-ma.md` và test `ui-polish` về kiểm `375 px` | Căn chỉnh: trọng tâm desktop `1366`/`1920` px sáng & tối, kèm kiểm tra nhanh không cuộn ngang ở `375×812` px |
| Bộ tài liệu hướng dẫn (`AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `sua-ma.md`, `noi-viet.md`) | `CLAUDE.md` còn ghi 3 lệnh gọi mạng (thiếu `dict --online`); `AGENTS.md` & `sua-ma.md` chưa cập nhật `motion`, `notes`, `principles`, `selection-card.js`, `Cai-dat-Noi-Viet.cmd`, quy tắc `h?.db?.close()` trên Windows | Đã cập nhật đồng nhất toàn bộ tài liệu (giữ `AGENTS.md` ≤ 110 dòng) và bổ sung `tools/tests/harness-v5.test.mjs` |
| `tools/lib/extract.mjs`, `tools/content.mjs` (`cmdVerify`), `SKILL.md`, `docs/agent/them-bai-hoc.md` | `verify` gọi `extractFile(..., { cache: true })`, nếu chạy sau `clean` sẽ ghi lại `.tmp/extract/` (làm eval `S1` sót tệp tạm `14/15`) | Thêm `cache: 'read'` (chỉ đọc cache nếu có, không ghi `.tmp/extract/`) cho `cmdVerify`; nhấn mạnh `clean` sau cả `verify` & `npm run check`; khoá bằng test trong `tools/tests/harness-v5.test.mjs` |
| `tools/tests/package.test.mjs` (trong bản sao eval) | Bản sao eval (`tools/evals/grade.mjs setup`) cố ý bỏ `engine/`, khiến `package.test.mjs:65` trượt 1 test giả (`745/781`) khi agent chạy `npm run check` trong `/tmp/nhip-eval-*` | Dùng `COPY_MARKER` + `fs.existsSync('engine')`: repo thật & CI `windows-latest` luôn kiểm chặt gói `engine/`, bản sao eval đạt `0` trượt |

### 4.2. Đánh giá hệ thống Skill (Giữ / Tối ưu / Có thể bỏ)

| Skill / Nhóm cấu hình | Vị trí | Phán quyết | Lý do & minh chứng |
| --- | --- | --- | --- |
| `them-bai-hoc` | `.claude/skills/them-bai-hoc/SKILL.md` | **Giữ & Đã tối ưu** | Gọn 30 dòng, bám quy trình `docs/agent/them-bai-hoc.md`, được kiểm chứng bởi cả bộ Harness test và eval thực tế (`S1`, `S4`, `S15`); đã thêm dòng phân biệt `dict` offline và `--online`. |
| `toeic-coach` (bản trong `engine/`) vs repo gốc `toeic-coach-skill` | `engine/toeic-coach-skill/` | **Đề xuất xoá bản trùng trong `engine/` (hỏi người học trước)** | `diff -rq` với `/home/antigravity/lehuymanh/toeic-coach-skill/toeic-coach` cho `0` khác biệt; rà mã `engine/src/`, `tools/`, `js/`, `.claude/` cho `0` tham chiếu runtime tới bản trong `engine/toeic-coach-skill/`. Giữ repo gốc `toeic-coach-skill`. |
| Bộ agent `.agents/agents/*.md` | `.agents/agents/` | **Giữ & Đã tối ưu** | Phân vai rõ ràng cho luồng `/swarm` (`SPEC.md`); đã vá lỗi `grep_search` và quy tắc `375 px`. |
| `github`, `ponytail`, `ponytail-review` | Skill môi trường | **Giữ** | Dùng trực tiếp cho kiểm tra code tối giản, review trước merge, mở PR và theo dõi CI `windows-latest`. |
| `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help` | Skill môi trường | **Giữ (tùy chọn)** | Không gây nhiễu luồng thường ngày, chỉ kích hoạt khi gọi đúng lệnh. |
| `impeccable` | Skill môi trường | **Đã tắt** | Đã tắt sẵn, không tham gia ngữ cảnh thực thi. |
| `vercel-optimize` | Skill môi trường | **Có thể bỏ / Tắt** | Không dùng được vì Nhịp chạy cục bộ (`127.0.0.1` và `file://`), không triển khai trên Vercel. |
| `web-app-development`, `migrate-workflows`, `generative_ui`, `env-setup` | Skill môi trường | **Không dùng cho Nhịp (nên tránh/tắt bớt)** | Dễ gợi ES modules/React/Vite hoặc luồng khác trái chuẩn script cổ điển `window.TA` của `AGENTS.md`. |

### 4.3. Bằng chứng đo kiểm (Baseline → Phát hiện qua Eval mù → Đã vá & kiểm chứng lại)

| Loại kiểm chứng | Mốc đo | Kết quả đo được | Ghi chú |
| --- | --- | --- | --- |
| `node tools/evals/grade.mjs selftest` | Trước & sau khi vá harness | `12/12` kịch bản đạt (`S1` 15/15+22/22, `S2` 14/14+8/8, `S3` 10/10+1v+3/3, `S4` 12/12+10/10, `S5` 12/12+7/7, `S6` 11/11+3/3, `S7` 6/6+3/3, `S8` 15/15+7/7, `S9` 13/13+5/5, `S13` 15/15+4v+32/32, `S14` 16/16+17/17, `S15` 10/10+3v+17/17) | Bộ chấm & toàn bộ đột biến lỗi giữ nguyên độ nhạy |
| `harness-v5` + `package` + `extract` + `evals-fixtures` | Sau khi vá `cache: 'read'` & `COPY_MARKER` | `22/36` đạt, `0` trượt, `14` bỏ qua có lý do (trong đó `harness-v5.test.mjs` **`5/5`**) | `14` bỏ qua: `12` Poppler `pdftotext` ở `extract.test.mjs` + `2` Windows-only ở `package.test.mjs` |
| `PostToolUse` hook (`node tools/content.mjs hook`) | Trước khi sửa harness | Thoát `0`, build sạch `0` lưu ý | Chạy tự động sau mỗi lần sửa trong `content/` |
| `S1` (`docx-co-dap-an`, eval mù) | **Trước** khi vá `cache: 'read'` & `COPY_MARKER` | `14/15` đạt (14/14 tiêu chí nội dung đạt; trừ `1` sót `.tmp/extract/380dfd4c-btvn-buoi-10.docx.json`), `npm run check` trong bản sao bị `1` trượt ở `package.test.mjs:65` | Phơi bày hai lỗi thật của harness & bộ test trong bản sao eval |
| `S4` (`dap-an-den-muon`, eval mù) | Sau khi vá cấu hình Harness | **`12/12` đạt** (`0` lỗi, `0` lưu ý, `answerSource: "nguoi-hoc"`) | Trước vá `COPY_MARKER`, `npm run check` trong bản sao eval chỉ vấp đúng `package.test.mjs:65` |
| `S15` (`dien-dict`, eval mù) | Sau khi vá cấu hình Harness | **`10/10` đạt** (20/20 từ offline từ `data/tu-dien-loi.js`, giữ 5 `pos` cũ + 5 cờ `flags`) | Không gọi `--online`, tuân thủ nguyên tắc offline-first |
| `S1` (`docx-co-dap-an`, eval mù chạy lại) | **Sau** khi vá `cache: 'read'` & `COPY_MARKER` | **`15/15` đạt (`EXIT 0`)**; `npm run check` bên trong `/tmp/nhip-eval-s1-v2` đạt **`748/783` đạt, `0` trượt, `35` bỏ qua** | Khoá bằng `node tools/content.mjs verify` + `npm run check` + `clean`; 0 sót tệp tạm |
| `npm run check` & `validate --examples` (repo gốc) | Cổng cuối trước commit | Chạy ngay sau bước cập nhật tài liệu này trước khi commit/PR | Kèm `node tools/content.mjs clean` và CI `windows-latest` |

**Tóm tắt bài học đã khắc phục ngay trong đợt này:**

1. **`verify` tái tạo `.tmp/extract/` (`tools/content.mjs:656`, `tools/lib/extract.mjs`):** trước đây `cmdVerify` truyền `cache: true`, khiến chạy `verify` sau `clean` tạo lại `.tmp/extract/` và làm `S1` trượt `14/15`. Đã chuyển `cmdVerify` sang `cache: 'read'` (chỉ đọc bản lưu nếu có, không bao giờ tự ghi `.tmp/extract/`), đồng thời ghi rõ thứ tự `clean` cuối cùng trong `SKILL.md` và `docs/agent/them-bai-hoc.md`.
2. **`package.test.mjs:65` trong bản sao eval (`tools/evals/grade.mjs setup`):** bản sao eval cố ý bỏ thư mục `engine/`, khiến `npm run check` trong eval copy trước đây trượt `1` test giả (`745/781`). Đã bổ sung kiểm tra `COPY_MARKER` + tồn tại `engine/` để repo thật & CI Windows vẫn kiểm chặt đóng gói `engine/`, còn bản sao eval đạt `0` trượt (`748/783 đạt, 0 trượt`).


