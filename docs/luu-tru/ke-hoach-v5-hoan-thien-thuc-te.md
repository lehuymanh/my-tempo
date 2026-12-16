# Kế hoạch Nhịp v5: Hoàn thiện thực tế cho người tự học TOEIC

- **Ngày lập:** 2026-12-06 (cập nhật hoàn tất toàn bộ lộ trình P1–P4 & phát hành `v2.0.0`: 2026-12-08)
- **Mốc nền hiện tại:** hoàn tất đủ **P1a** (PR #15), **P1b** (PR #16), chuẩn UI Emil (PR #17), **P2** (PR #18), **P3** (PR #19, `e7c3a83`) và **P4** (`feat/p4-marker-backup-v2`, nâng bản `v2.0.0`)
- **Chuẩn UI & kiểm chứng trình duyệt:** bộ skill `emil` (`https://github.com/emilkowalski/skills`, commit `f2a50de0df80`, tập con Web/CSS/UX, ưu tiên `AGENTS.md` + `docs/agent/sua-ma.md`); kiểm chứng giao diện mặc định bằng **Playwright 1-shot (`engine/.venv`, `tools/ui-smoke.py`)** — tiết kiệm ~6–30× token và khớp CI hơn `agent-browser`
- **Tài liệu liên quan:** `AGENTS.md`, `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`, `docs/agent/noi-viet.md`, `docs/agent/sua-ma.md`, `docs/luu-tru/PROMPT-PHIEN-TIEP-THEO.md`

---

## 1. Hiện trạng sản phẩm tại mốc `7fca895`

Nhịp hiện có hai phần chính cùng chạy trên kiến trúc tĩnh offline-first (`index.html` + `file://` hoặc máy chủ cục bộ `tools/server.mjs` + SQLite `du-lieu/nhip.db`):

1. **Vòng học nền Listening · Reading · Từ vựng (v1–v3, đã hoàn thiện cốt lõi):**
   - Lịch buổi học, nội dung bài học Markdown, ghi chú kiểu Cornell (`js/features/notes.js`, `js/domain/notes.js`), trích dẫn nguyên tắc học (`js/domain/principles.js`).
   - Thẻ từ vựng lặp lại giãn cách FSRS-6, lõi từ điển offline (`data/tu-dien-loi.js`, 11.420 từ kèm IPA Mỹ/Anh, dạng biến đổi, họ từ, CEFR, nghĩa tiếng Anh OEWN), tra nhanh IPA/âm thanh/ảnh theo quy trình chuẩn, bôi đen tạo thẻ (`js/features/shared/selection-card.js`).
   - Bài tập Part 1–7, chép chính tả từ bài nghe/video/YouTube (`dictations`), phòng thi thử 100/200 câu (`exam`), sổ lỗi sai (`mistakes`), trang tiến độ (`progress`), chuyển động tôn trọng `prefers-reduced-motion` (`js/core/motion.js`).
2. **Phần Nói & Viết gộp từ bộ máy Python (v4 + P1a + P1b, đã khép kín vòng luyện, chấm điểm & tự học):**
   - Máy chủ cục bộ `tools/server.mjs` chạy ngầm bộ máy Python (`engine/`) và chuyển tiếp `/api/sw/*` qua `js/core/sw.js`, `js/domain/sw.js` (giữ nguyên kiểm tra `Host`/`Origin`/`X-Engine-Key`).
   - Thư viện đề, thêm đề video/Writing, sửa đề Writing (`G5a–G5b`), **phòng luyện Speaking (`Q1–Q11`, AudioWorklet 16 kHz WAV, phát video theo mốc) & Writing (`Q1–Q8`, đồng hồ theo part, đếm từ, lưu nháp `ctx.guard`), lịch sử & xem chấm điểm rubric (`G5c–G5d`, PR #15)**, và **chế độ tự học không cần AI (`G6`, PR #16: gợi ý khung trả lời, bài mẫu, tự rà rubric lưu SQLite migration `0008_self_check.sql`, luyện lại câu chưa tốt)**.
3. **Khoảng trống thực tế còn lại (trọng tâm Chặng P2 → P4):**
   - Vòng lặp tự học hằng ngày (Listening · Reading · Từ vựng) vẫn còn ma sát: câu sai mới liệt kê để đọc lại chứ chưa có **Mistake Drill** luyện xoáy 5–10 câu theo ngưỡng vững; bôi đen `TA.selCard` & ghi chú 1 dòng chưa phủ đều các màn xem lại/transcript/bài mẫu SW; chưa có **bộ từ khởi động TOEIC offline** và trình **nhập CSV/TSV/Anki có xem trước cột** trực tiếp trên UI; chưa có **Audio Loop A–B (`0.75× / 1× / 1.15×`)** khi ôn nghe & chép chính tả.
   - Chưa gộp tiến độ 4 kỹ năng + ROI Coach + kéo từ vựng FSRS sang Nói & Viết (Chặng P3), trang đánh mốc video trực quan `#/sw/marker/:id`, sao lưu thư mục đồng bộ cục bộ và phát hành `v2.0.0` (Chặng P4).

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

### Chặng P1a — Khép kín vòng luyện & chấm Nói & Viết (`G5c + G5d`) — ✅ Hoàn thành (PR #15, `c7b14d2`)

- **Phạm vi đã hoàn thành (nối tiếp `docs/luu-tru/ke-hoach-v4-gop-noi-viet.md`):**
  - `G5c` (Phòng luyện tập): phòng luyện Speaking bấm giờ chuẩn bị/nói theo từng câu (`Q1–Q11`, thu âm `AudioWorklet` 16 kHz WAV, phát audio/video đề có mốc thời gian, nộp bài qua `/api/sw/*`); phòng luyện Writing (`Q1–Q8`, đồng hồ theo part, đếm từ, lưu nháp cục bộ + `ctx.guard`, nộp bài vào bộ máy Python).
  - `G5d` (Lịch sử & chấm điểm): danh sách lượt làm theo đề (`#/sw?tab=attempts`), màn xem điểm từng tiêu chí rubric TOEIC SW và nhận xét theo câu (`sw-review.js`, `sw-writing-review.js`), trạng thái chờ chấm/đã chấm qua MCP `toeic-speaking`, mục Cài đặt `#noi-viet`.
- **Kết quả kiểm chứng:** `sw-p1a.test.mjs` `11/11`, `npm run check` `780/794` đạt (`0` trượt), duyệt trình duyệt Chromium thật (sáng/tối × `1366`/`1920`/`375`), CI `windows-latest` xanh, đã merge về `main`.

### Chặng P1b — Tự học Nói & Viết không cần chờ AI (`G6`) — ✅ Hoàn thành (PR #16, `7fca895`)

- **Phạm vi đã hoàn thành:**
  - Kho khung trả lời, cụm từ ăn điểm, bài mẫu đối chiếu và bảng tự rà rubric bám 8 rubric ETS (`js/domain/sw-guide.js`, `js/features/sw-self-check.js`).
  - Công tắc chế độ tự luyện (`?self=1`) trong phòng luyện Speaking & Writing; lưu tự rà rubric vào SQLite bộ máy (`0008_self_check.sql`, 6 route `/self-checks` giữ nguyên `X-Engine-Key`).
  - Nút "Luyện lại câu chưa tốt" / "Luyện lại câu này" giữ nguyên ngữ cảnh đề trên màn xem lại.
- **Kết quả kiểm chứng:** `sw-p1b.test.mjs` `5/5`, `test_self_check.py` + `test_migrations.py` `13/13`, `npm run check -- --engine` `785/799` JS + `426` Python đạt (`0` trượt), duyệt Chromium thật, CI `windows-latest` xanh, đã merge về `main`.

### Chặng P2 — Nâng cấp vòng lặp tự học hằng ngày (Listening · Reading · Từ vựng) — ✅ Hoàn thành (PR #18, `209954a`)

Đã hoàn thiện đủ 4 hạng mục tháo ma sát vòng tự học Listening · Reading · Từ vựng mà **không đổi `SCHEMA` (`version: 4`)**, **không phá `content-sync`**, **không phá parity `parseVocabLines` giữa app & CLI**, chạy trọn vẹn ở cả `Nhip.cmd` (SQLite) lẫn nhấp đúp `index.html` (`file://`), và đạt chuẩn hoàn thiện giao diện `emilkowalski/skills` (tập con Web/CSS/UX):

1. **P2.1 — Mistake Drill (Ôn xoáy lỗi sai ngay trên `#/mistakes`):**
   - **Bộ lọc bổ sung:** giữ các bộ lọc sẵn có (`Chưa sửa / Tất cả / Đã sửa`, `Loại lỗi`, `Part`, `Chỉ lỗi rất chắc mà sai`) và thêm lọc **"Chưa ôn lại"** (`!m.drillCount`).
   - **Phiên ôn 5 hoặc 10 câu ngay tại chỗ:** nút chính **"Ôn xoáy lỗi sai"** (chọn 5 hoặc 10 câu từ danh sách lỗi chưa sửa đang lọc; xếp ưu tiên: lỗi "rất chắc mà sai" → chưa đúng lần nào → đã đúng 1 ngày khác hôm nay → mới nhất).
   - **Hai chế độ hiển thị tự động theo loại câu:**
     - Câu trắc nghiệm từ bài làm trong app (`m.qid` khớp câu có `options` & đáp án): hiển thị câu hỏi thật (kèm đoạn văn/tranh/âm thanh nếu có), chọn A–D + checkbox "Mình chắc chắn", kiểm tra ngay, hiện giải thích + lý do sai cũ.
     - Câu ghi tay không có `options`: hiển thị kiểu thẻ nhớ (đọc đề → tự nhớ → lật đáp án → chọn "Tôi làm đúng" / "Vẫn sai").
   - **Luật tính vững (khác ngày, tránh học vẹt cùng ngày):** lưu trực tiếp trường tuỳ chọn trên từng lỗi trong `ex.mistakes[]` (`drillStreak`, `drillLastAt`, `drillCount` — không tăng `SCHEMA`, `remote.js` tự đồng bộ vào SQLite và `content-sync` không đụng tới `mistakes`):
     - Trả lời đúng vào **ngày khác** `drillLastAt`: tăng `drillStreak += 1`; khi đạt **`drillStreak >= 2`** (đúng 2 lần ở 2 ngày khác nhau) thì tự đánh dấu `fixed = true` ("Đã vững"). Làm đúng lại trong cùng ngày vẫn ghi nhận `drillCount` nhưng không cộng đúp thành 2 ngày.
     - Trả lời sai: đặt lại `drillStreak = 0`, `fixed = false` (giữ trong hàng đợi nóng).
     - Giữ nút đánh dấu thủ công "Đã làm lại đúng" trên từng thẻ lỗi và hiện nhãn tiến độ nhỏ (vd. `Đúng 1/2 ngày`).
2. **P2.2 — Phủ rộng `TA.selCard` & ghi chú 1 dòng gắn `notes`:**
   - **Phủ rộng bôi đen tạo thẻ (`js/features/shared/selection-card.js`):** kiểm tra & bảo đảm nút nổi `+ Thẻ` (đặt qua `TA.selCard.placePill`, tránh đè `.mw-sel`) hoạt động mượt, chọn được chữ và trích đúng câu ngữ cảnh trên toàn bộ:
     - Màn xem lại đáp án bài tập (`js/features/quiz.js`: khung phản hồi đã kiểm tra & danh sách câu sai cuối bài),
     - Màn xem lại đề thi thử (`js/features/exam.js`: `?view=review`),
     - Lời thoại/kết quả chép chính tả (`js/features/dictation.js`),
     - Bài mẫu, gợi ý & transcript Nói & Viết (`js/features/sw-review.js`, `js/features/sw-writing-review.js`, `js/features/sw-self-check.js`).
     - Truyền đúng `sessionId` khi đang ở bài thuộc buổi học; **tuyệt đối ẩn** khi đang ở chế độ `Thi thật` (`TA.mw.locked()`) và khi in (`@media print`).
   - **Ghi chú 1 dòng gắn câu (liên kết `notes`):** thêm thành phần dùng chung gọn (`TA.quickNote`) cho phép gõ & lưu 1 dòng mẹo nhận diện bẫy ngay tại câu đang xem lại (bài tập, thi thử `?view=review`, câu chép chính tả đã kiểm tra, câu xem lại SW). Dữ liệu lưu thành bản ghi trong `state.notes[]` có trường tuỳ chọn `ref: { kind, targetId, subId, label }` (không tăng `SCHEMA`), hiện lại ngay tại câu đó khi mở lại và xuất hiện trong trang `#/notes` kèm liên kết quay lại nguồn.
3. **P2.3 — Bộ từ gốc TOEIC offline & Nhập CSV/TSV/Anki có xem trước cột trên `#/vocab`:**
   - **Nhập CSV / TSV / Anki trên giao diện:** giữ nguyên lõi `parseVocabLines` (bảo toàn 100% parity với CLI `tools/lib/content.mjs`), bổ sung bộ phân tích định dạng bảng có phân cách (`TA.vocab.parseDelimited`) hỗ trợ:
     - Tải tệp `.csv` / `.tsv` / `.txt` (Anki export có dòng `#separator:`, `#html:`, `#columns:` và thẻ HTML cơ bản) hoặc dán trực tiếp; hỗ trợ RFC-4180 (ngoặc kép chứa dấu phẩy/xuống dòng).
     - **Màn xem trước cột trước khi lưu:** tự đoán dấu phân cách (`,`, `\t`, `;`) và ánh xạ từng cột (`Từ`, `Nghĩa`, `Phiên âm`, `Loại từ`, `Ví dụ`, `Ghi chú`, `Bỏ qua`) để người học kiểm tra/đổi tay trên 5 dòng đầu.
     - **Bảo vệ tiến độ FSRS:** mặc định bỏ qua từ đã có (`TA.vocab.findDuplicate`); tuỳ chọn "Bổ sung ô còn trống cho từ đã có" chỉ điền `ipa`/`pos`/`example`/`note` đang rỗng và **tuyệt đối không reset `srs` / `cards`**.
   - **Bộ từ khởi động TOEIC offline (0 gọi mạng, chia đúng 10 Stage theo `4800 Visual TOEIC Words`):**
     - Cung cấp đủ **10 Stage (`vt-s01`..`vt-s10`, 40 từ trọng tâm/Stage từ 10 trang `확인테스트` của sách, tổng 400 từ)** kèm nghĩa tiếng Việt chuẩn TOEIC và từ loại trong `js/domain/vocab-packs.js`.
     - Khi người học bấm nhập từng Stage, ứng dụng nạp lười `data/tu-dien-loi.js` (`TA.dict.ensureCore()`, chạy cả trên `file://`) để tự làm giàu offline IPA Mỹ/Anh (`pr.us`/`pr.uk`), khối `dict` (nghĩa OEWN, dạng biến đổi, họ từ, đồng nghĩa, mức CEFR) và ví dụ ngắn (`285/400` từ khớp trực tiếp lõi offline) — **0 yêu cầu mạng nền** và không ghi đè thẻ người học đang có.
4. **P2.4 — Audio Loop A–B (`0.75× / 1× / 1.15×`) khi ôn nghe & chép chính tả:**
   - Dựng điều khiển dùng chung gọn (`js/features/shared/audio-loop.js`, `TA.audioLoop`) gắn vào trình phát `<audio>`/`<video>`:
     - Chọn tốc độ nhanh **`0,75× · 1× · 1,15×`** (giữ nguyên độ cao giọng `preservesPitch = true`),
     - Bấm **Đặt A** → **Đặt B** (hiển thị mốc `mm:ss.d – mm:ss.d`), bật/tắt **Lặp A–B** và **Xoá A–B** (tự tua về A khi `currentTime >= B` bằng `timeupdate` + guard nhẹ).
   - **Nơi kích hoạt:**
     - Chép chính tả (`js/features/dictation.js`: lặp chính xác cụm khó ngay trong câu đang nghe; không ảnh hưởng trình phát YouTube hoặc mốc `overrides`),
     - Bài tập nghe (`js/features/quiz.js`: câu/đoạn có `audio`),
     - Màn **Xem lại** đề thi thử (`js/features/exam.js`: `?view=review` khi bấm Nghe lại câu Listening).
   - **Ranh giới bất biến (Q4):** **tuyệt đối không xuất hiện** trong phòng thi `Thi thật` của `exam.js` (phòng thi giữ tĩnh & phát một lần đúng luật ETS).

- **Tệp dự kiến chạm ở Chặng P2:**
  - Domain: `js/domain/exercises.js` (hàm thuần Mistake Drill & luật 2 ngày), `js/domain/notes.js` (hỗ trợ `ref` & `findByRef`), `js/domain/vocab.js` (`parseDelimited` + `importRows` bảo vệ FSRS), `js/domain/vocab-packs.js` (mới: 3 bộ từ khởi động TOEIC offline).
  - Features & shared: `js/features/mistakes.js` (Mistake Drill UI + lọc "Chưa ôn lại"), `js/features/shared/selection-card.js` (`sessionId` theo trang + trích ngữ cảnh sạch ở các màn xem lại), `js/features/shared/quick-note.js` (mới: ghi chú 1 dòng dùng chung), `js/features/shared/audio-loop.js` (mới: thanh Loop A–B + `0,75×/1×/1,15×`), `js/features/shared/forms.js` + `js/features/vocab.js` (nhập CSV/TSV/Anki có xem trước cột + chọn bộ từ khởi động), `js/features/quiz.js`, `js/features/exam.js` (chỉ `?view=review`), `js/features/dictation.js`, `js/features/notes.js`, `js/features/sw-review.js`, `js/features/sw-writing-review.js`, `index.html`, `css/pages.css`, `huong-dan.html`.
  - Test: `tools/test.mjs` (đăng ký `vocab-packs.js` theo đúng thứ tự `<script>`), `tools/tests/p2-daily-loop.test.mjs` (unit test Mistake Drill, `parseDelimited` CSV/TSV/Anki, bảo vệ FSRS, 100% từ gói khởi động khớp `data/tu-dien-loi.js`, `notes.ref`, logic kẹp mốc Audio Loop A–B, và khẳng định phòng thi `Thi thật` không bật A–B/selCard).
- **Tiêu chí hoàn thành Chặng P2:**
  - Chạy trọn vẹn ở cả `Nhip.cmd` (SQLite) và nhấp đúp `index.html` (`file://`), 0 yêu cầu mạng nền, 0 đổi `SCHEMA`, 0 phá `content-sync`, 0 phá parity `parseVocabLines` app ↔ CLI.
  - Đạt chuẩn UI `emilkowalski/skills` + `docs/agent/sua-ma.md`: 0 màu cứng ngoài `css/tokens.css`, chuyển động `ease-out` ≤ 300 ms chỉ dùng `transform`/`opacity` (ngoài phòng thi), không layout shift, kiểm dữ liệu xấu nhất (`break-ui`), `375×812` không cuộn ngang.
  - `npm run check < /dev/null` đạt 0 lỗi, duyệt Chromium thật ở sáng/tối (`1366×768`, `1920×1080`, `375×812`), CI `Kiểm tra` (`windows-latest`) xanh trước khi merge `main`.

### Chặng P3 — Huấn luyện 4 kỹ năng thống nhất (`G7` + ROI Coach + Passive→Active) — ✅ Hoàn thành (PR #19, `e7c3a83`)

1. **Gộp tiến độ 4 kỹ năng (`G7`) & ROI Coach:**
   - Tổng hợp dữ liệu Listening (`/495`), Reading (`/495`), Speaking (`/200`), Writing (`/200`) lên trang Tiến độ (`#/progress`) & Trang chủ (`#/`) cùng mục tiêu Speaking/Writing (`targetSpeaking`, `targetWriting` trong `#/settings`, không tăng `SCHEMA`) và `nhip_learner_insights` có S&W (`tools/lib/db.mjs` `swInsights` + `tools/mcp-server.mjs`).
   - Gợi ý 1–2 hành động có ROI tăng điểm cao nhất cho hôm nay (`TA.stats.roiCoach`: lỗi sắp chốt 2/2 ngày / rất chắc mà sai, thẻ FSRS đến hạn, Part yếu nhất, bài quá hạn, chép chính tả đến hạn, luyện Nói & Viết khi bộ máy sẵn sàng).
2. **Từ vựng Thụ động → Chủ động (Passive → Active):**
   - Chọn 2–3 từ người học đang học hoặc có độ ổn định FSRS trung bình (`TA.notes.activeTargets` + `TA.activeVocab`) hiển thị tĩnh nhẹ ở góc phòng luyện Speaking/Writing (ẩn/hiện & đổi từ được); tự đánh dấu khi xuất hiện trong bài viết và đối chiếu trên màn xem lại Speaking/Writing.
3. **Tổng kết tuần cục bộ (Weekly Digest):**
   - Bảng tóm tắt 7 ngày (`TA.stats.weeklyDigest` + `formatWeeklyDigestText`: số ngày/phút học, ôn thẻ, Part mạnh/yếu, lỗi lặp lại nhiều nhất, bài Nói & Viết 7 ngày, việc ROI tiếp theo) tính 100% cục bộ trên `#/progress`, kèm nút **Sao chép tóm tắt tuần** gọn để dán hỏi AI khi muốn.
- **Kết quả kiểm chứng:** `0` yêu cầu mạng nền, `p3-coach-digest.test.mjs` `14/14`, `tools/ui-smoke.py --file-mode` `42/42` PASS (`9,95 s`) + E2E & `break-ui` `375×812` sáng/tối `0` tràn ngang, `0` lỗi console/HTTP.

### Chặng P4 — Đánh mốc video trực quan, an toàn sao lưu & phát hành `v2.0.0` (`G9`) — ✅ Hoàn thành (nhánh `feat/p4-marker-backup-v2`)

1. **P4.1 — Trang đánh dấu mốc video `#/sw/marker/:id`:** dựng lõi thuần `js/domain/sw-marker.js` (`TA.swMarker`) và giao diện trực quan `js/features/sw-marker.js` (timeline tổng quan + phóng to kéo thả cạnh, vẽ khung che đồng hồ `timer_mask`, gợi ý tiếng bíp, tách đề, chụp khung hình, chép lời Whisper, hoàn tác/làm lại `Ctrl+Z/Y`, tự lưu debounce `700 ms`, phím tắt 0 hoạt ảnh), gắn cổng vào từ mọi thẻ đề video và bảng 11 câu ở `js/features/sw-library.js`.
2. **P4.2 — Sao lưu vào thư mục đồng bộ đám mây trên máy (0 gọi mạng):** dựng `tools/lib/cloud-backup.mjs` (cấu hình riêng máy `<dataDir>/.backup-sync.json`, giữ `SCHEMA = 4`, kiểm đường dẫn an toàn chặn UNC/`..`/hệ thống/`root`/`dataDir`/`.git`, ghi nguyên tử `.db` + `.json` + `noi-viet-*.sqlite3`, xoay vòng 14 bản), 3 route `/api/backup-sync*` trong `tools/server.mjs` + tự chạy hằng ngày khi bật, File System Access API ở `file://` (`js/domain/backup.js`, `js/features/settings.js`).
3. **P4.3 — Gỡ Web tĩnh Grader cũ, chuyển dữ liệu cũ (Q9) & phát hành `v2.0.0` (`G9`):** gỡ toàn bộ 44 tệp `engine/src/toeic_grader/web/static/`, thư mục trùng `engine/toeic-coach-skill/`, và các test HTML tĩnh cũ; thu gọn `engine/` thành JSON API + MCP thuần; thêm `migrateLegacyGraderData` (Q9) vào `tools/install.mjs`; nâng `package.json` lên `2.0.0`, thêm `CHANGELOG.md` vào `tools/package.mjs`, cập nhật `README.md` và `huong-dan.html`.

**Sau P4:** cài, mở, gỡ đơn giản trên Windows và macOS (PR #21, `8e16ef5`); chặng tiếp theo **P5** (phát hành `v2.1.0`, nút cài Nói & Viết, bền vững PowerShell và Mac Intel) ở `docs/luu-tru/ke-hoach-p5-phat-hanh-va-dung-that.md`.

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

### 4.2. Đánh giá hệ thống Skill (Đã chốt chuẩn UI `emil` không xung đột)

| Skill / Nhóm cấu hình | Vị trí | Phán quyết | Lý do & minh chứng |
| --- | --- | --- | --- |
| `emil` (`emilkowalski/skills`, SHA `f2a50de0df80`) | Antigravity (`~/.gemini/config/plugins/emil`) & Claude Code (`emil@emilkowalski`) | **Chốt làm chuẩn UI duy nhất** | Đồng bộ cùng phiên bản trên cả hai môi trường. Nhịp áp dụng tập con Web/CSS/UX (`emil-design-eng`, `animate`, `choreograph`, `animation-performance`, `remove-animations`, `improve-animations`, `find-animation-opportunities`, `break-ui`, `fix-layout-shift`, `mobile-native`, `review-animations`, `learn-taste`, `animation-vocabulary`, `ask-emil`); không dùng phần React/Expo/Swift/thư viện ngoài; `AGENTS.md` + `docs/agent/sua-ma.md` luôn ưu tiên tuyệt đối. |
| `design-taste-frontend` (`tasteskill 2.5.1`) | Antigravity (`~/.gemini/config/.disabled-skills/`) & Claude marketplace `taste-skill` | **Đã tắt / gỡ marketplace** | Chuyên landing page tiếp thị + cài hook Stop `gate.mjs`, xung đột trực tiếp với giao diện học tập tối giản và bộ `emil`. Đã lưu trữ an toàn trên Antigravity và gỡ marketplace trên Claude Code. |
| `ui-ux-pro-max@synced`, `impeccable@synced`, `frontend-design@synced` | Claude Code (`settings.json` `enabledPlugins: false`) | **Đã tắt** | Tránh chồng chéo hướng dẫn thẩm mỹ/CSS với `emil@emilkowalski`. |
| `web-design-guidelines`, `vercel-react-*`, `vercel-composition-patterns`, `vercel-optimize`, `measure-reference-design` | Claude Code (`~/.claude/skills/.archive/`) | **Đã lưu trữ (.archive)** | Nhịp chạy cục bộ (`127.0.0.1` và `file://`), không dùng React/Next.js/Vercel; lưu trữ để không xung đột với `emil` và chuẩn `window.TA`. |
| `them-bai-hoc` | `.claude/skills/them-bai-hoc/SKILL.md` | **Giữ & Đã tối ưu** | Gọn 30 dòng, bám quy trình `docs/agent/them-bai-hoc.md`, được kiểm chứng bởi cả bộ Harness test và eval thực tế (`S1`, `S4`, `S15`); đã thêm dòng phân biệt `dict` offline và `--online`. |
| `toeic-coach` (bản trong `engine/`) vs repo gốc `toeic-coach-skill` | `engine/toeic-coach-skill/` | **Đã xoá ở P4.3 (người học duyệt)** | `diff -rq` với repo gốc `toeic-coach-skill/toeic-coach` cho `0` khác biệt và `0` tham chiếu runtime; đã gỡ gọn ở P4.3. |
| Bộ agent `.agents/agents/*.md` | `.agents/agents/` | **Giữ & Đã đồng bộ chuẩn Emil** | Phân vai rõ ràng cho luồng `/swarm` (`SPEC.md`); `.agents/agents/ui.md` đã gắn checklist tập con Web/CSS/UX của `emil` và khung `1366`/`1920`/`375` px. |
| `ponytail`, `ponytail-review`, `ponytail-*` | Skill môi trường | **Giữ** | Dùng cho kiểm tra code tối giản, review trước merge; không xung đột với `emil`. |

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


