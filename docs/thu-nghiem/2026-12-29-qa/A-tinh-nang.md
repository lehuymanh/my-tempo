# Báo cáo QA A — Độ phủ tính năng & Luồng người học mới

Ngày: **2026-12-29** · Bản **2.13.0** (worktree `t3-128375a7-67ec5d3f0497cd1c`) · Chỉ tìm lỗi, không sửa mã.

## 1. Kết luận (5 dòng)

1. **Chưa thấy lỗi P0 hay P1:** không mất dữ liệu trong cả chuỗi tạo mới → sao lưu → xoá → khôi phục → tắt/mở lại máy chủ; `npm run check` đạt **2240/2402** (0 trượt, 162 bỏ qua có lý do).
2. **Phần lớn tính năng chính chạy ổn và nhiều lỗi cũ đã hết:** `ui-smoke.py` đạt 546/546 lượt (CLS 0.0, 0 tràn ngang, 0 lỗi console/HTTP/mạng ngoài), `nut-bam-e2e.py` bấm 633 nút với **0 nút chết**, và các lỗi cũ **M4** (Đọc theo), **M6** (lối vào chép chính tả), **M7** (lọc Part), **M8** (sơ đồ Mermaid hỏng), **M12** (từ thừa chép chính tả) đều đã sửa.
3. **Luồng người học mới (16 bước trên dữ liệu trống) thông suốt từ đầu đến cuối:** `#/bat-dau` dẫn thẳng từ 3 câu hỏi → 8 câu Part 5 → 5 từ trong bài → lịch ôn; đề mẫu có sẵn nút mở ngay khi Đề & sách trống; sao lưu, khôi phục và khởi động lại máy chủ khớp 100% số lượng bản ghi.
4. **Còn 7 lỗi P2 và 7 lỗi P3 cần lưu ý:** nổi bật là nút tải Kokoro vẫn bật khi thiếu bộ máy Nói & Viết (bấm vào báo HTTP 503), lời báo sai nguyên nhân `"Mở bằng biểu tượng Nhịp TOEIC"` trên máy chủ khi thiếu bộ máy, tab đang chọn bị cắt chữ ở 375 px, và `nut-bam-e2e.py` thiếu chặn `data-ai-apply` / `data-tts-download` trong `KHONG_BAM`.
5. **Bị ảnh hưởng ngoài ý muốn từ script có sẵn:** khi chạy `tools/nut-bam-e2e.py`, script đã bấm nút `data-ai-apply` vì `KHONG_BAM` dòng 27 chỉ chặn chữ `setup-ai` (xem mục **A-02** và mục **6. Chưa chắc** để khôi phục tệp sao lưu `.nhip-bak-20261229-130450`).

---

## 2. Bảng độ phủ tính năng

Tổng hợp từ mọi `TA.registry.page`, `TA.registry.command`, `TA.registry.widget` trong `js/features/*.js` và `js/features/session/*.js`. Mỗi mục chỉ dùng đúng 3 nhãn: **Đạt**, **Lỗi**, **Chưa chạy**. (Các bước bị script `features-e2e.py` bỏ qua hoặc làm 0 câu đều được tự kiểm lại hoặc ghi rõ ở cột kết quả.)

### 2.1 Kiểm thử tự động có sẵn & nền tảng

| # | Tính năng / Bộ kiểm | Cách kiểm | Kết quả | Ghi chú |
| --- | --- | --- | --- | --- |
| 1 | `npm run check` (build + unit/integration test) | Chạy `npm run check` (bên ngoài sandbox) | Đạt | Build `0 buổi · 0 từ · 0 bài tập · 0 câu hỏi · 0 lưu ý`; test **2240/2402 đạt, 0 trượt, 162 bỏ qua** (lý do: `NHIP_TEST_WINDOWS=1`, không có `ffmpeg`/`pdftotext`/`ipa-gold.private.json`/`.tmp/goi-sach-visual-toeic.zip`, v.v.); `engine/` không đổi nên chưa chạy `pytest`. |
| 2 | `tools/ui-smoke.py --file-mode` | Chạy với Chromium `NHIP_E2E_CHROMIUM` | Đạt | **546 lượt** (15 viewport × 3 mức chuyển động chọn lọc × sáng/tối × 13 route), `max_cls=0.0`, 0 tràn ngang, 0 lỗi console/page/HTTP/mạng ngoài, `file_mode_ok=true`, 71,83 s. |
| 3 | `tools/features-e2e.py` | Chạy với Chromium `NHIP_E2E_CHROMIUM`, log `.tmp/qa-a/features-e2e.json` | Lỗi | Báo `ok: true` (55 trang × 4 = 220 lượt, 126,1 s) **nhưng có 3 bước bỏ qua / không làm thật**: `so-loi-sai-on-xoay` (trả lời 0 câu), `chep-chinh-ta` (bỏ qua vì dữ liệu độc lập chưa có bài nghe), `noi-viet` (bộ máy `missing`). Không tính đạt các phần này nhờ script. |
| 4 | `tools/nut-bam-e2e.py` | Quét 18 màn hình (`.tmp/qa-a/man-hinh.json`, `--tho 2`) | Lỗi | 633 mục: `phan-hoi=325`, **`khong-phan-hoi=0`**, `loi=1` (**A-01**), `khong-bam=307`, 8 cảnh báo (5 mất tiêu điểm **A-10**, 3 vùng bấm `1x1 px` **A-13**). Lỗi script: `KHONG_BAM` thiếu `data-ai-apply` (**A-02**). |

### 2.2 Trang, widget, lệnh và tính năng (từ `js/features/*.js`)

| # | Tính năng (route / registry) | Cách kiểm | Kết quả | Ghi chú |
| --- | --- | --- | --- | --- |
| 5 | Hôm nay (`#/`, 8 widget: `hero`, `roi-coach`, `week`, `strands`, `focus`, `recent-vocab`, `sessions`, `consistency`) | Playwright Phần 2 + `gap2` + dark/375px | Lỗi | Trống và có dữ liệu đều rõ, gọn. Riêng thẻ Nói/Viết trên máy chủ khi thiếu bộ máy ghi sai `"Mở bằng biểu tượng Nhịp TOEIC"` (**A-03**). |
| 6 | Phiên học đầu (`#/bat-dau`) | Playwright Phần 2 từ dữ liệu trống | Đạt | Đủ 3 bước: hỏi mục tiêu/ngày thi/cách học → 8 câu Part 5 → màn kết quả có nút `Học 5 từ trong bài →` → thêm đủ 5 từ vào lịch ôn. Lưu ý nhỏ: ô ngày hiện `mm/dd/yyyy` (**A-14**). |
| 7 | Lịch & buổi học (`#/calendar`) | Playwright Phần 2 + `features-e2e` | Đạt | Lưới tháng hiện đúng số từ mới/bài tập từng ngày, tạo buổi học từ hộp thoại lưu đúng và mở `#/session/:id`. |
| 8 | Buổi học (`#/session/:id`, đủ 6 tab: `lesson`, `notes`, `vocab`, `exercises`, `dictation`, `reflection`) | Playwright `part1-gaps.mjs` + Phần 2 | Đạt | Đủ 6 tab, chu trình 6 bước tự tích (`1/6` khi có từ mới), tự lưu `reflection` bền qua tải lại trang (`reflectionReload=true`). |
| 9 | Đề & sách (`#/de-sach`, `#/practice`, 3 tab `de`/`bai`/`sach`, menu `+ Thêm`) | Playwright Phần 2 + `part1-gaps.mjs` | Lỗi | Trạng thái trống có nút làm thử đề mẫu ngay; đủ 3 tab và 5 mục trong menu `+ Thêm`. Lỗi hiển thị bề ngang 375 px cắt chữ tab/subnav (**A-04**). |
| 10 | Tạo đề thi thử (`#/mock/new`, `#/mock/new?nguon=bang`) | `part1-gaps.mjs` + `features-e2e` | Đạt | Cả hai chế độ dựng từ tệp và bảng Excel mở sạch, không lỗi console/HTTP. Chưa nạp tệp MP3/PDF/Excel thật để dựng xong đề (ghi ở Chưa chạy). |
| 11 | Bài tập từng câu (`#/quiz/:id`) | Playwright Phần 2 + `part1-gaps.mjs` | Đạt | Thanh tiến độ, câu hỏi, chọn đáp án, tích `Mình chắc chắn [S]`, `Kiểm tra [Enter]`, giải thích tức thì, hộp xác nhận rời bài đang làm, tự ghi lỗi sai và hiện ghi chú nhanh 1 dòng. |
| 12 | Phòng thi (`#/exam/:id` — Luyện & Thi thật) | Playwright `part1-gaps.mjs`, `part1-gaps-2.mjs`, Phần 2 | Đạt | Màn Directions đúng giờ; phím `A–D` chọn đáp án, `M` đánh dấu cờ (`Mark item for review`), sheet `Review` hiện `✓ 🏳`, bàn phím mũi tên + `Enter` và trả tiêu điểm về `Finish test` đều đạt; màn xem lại từng câu có đủ 15 ô ghi chú nhanh. Lưu ý đề mẫu có 15 câu Reading và nhãn `Cả đề` (**A-06**). |
| 13 | Sổ lỗi sai & Ôn xoáy (`#/mistakes`) | Playwright Phần 2 (tự làm 10 câu ôn xoáy) | Đạt | Lỗi từ `#/bat-dau` (4) + `miniEx` (2) + `sampleExam` (15) tổng 21 khớp chính xác; bộ lọc loại/Part/chưa sửa và Ôn xoáy hoạt động, giải thích rõ quy tắc 2 ngày khác nhau mới đánh dấu đã sửa. |
| 14 | Từ vựng (`#/vocab`, thêm tay & nhập nhiều từ) | Playwright Phần 2 + `features-e2e` | Lỗi | Thêm tay và nhập nhiều từ bằng ` - ` đủ 10 từ, hiển thị nhãn CEFR/TSL. Tuy nhiên dán dạng `từ | nghĩa` không tách được và không cảnh báo định dạng rõ ràng (**A-05**). (Không đào sâu tra từ/thêm sách — phạm vi agent khác.) |
| 15 | Ôn tập (`#/review`, widget `notice-fsrs`) | Playwright Phần 2 (ôn hết 10 thẻ) | Đạt | Đếm 10 thẻ mới, biểu đồ 14 ngày tới, lật thẻ (`Space`), chấm 2 nút (`Vẫn chưa nhớ`/`Nhớ rồi`), kết thúc đúng màn `Xong lượt ôn`, lưu đủ 10 dòng `reviewLog`. |
| 16 | Từ điển Hình ảnh (`#/visual-dict`) | `features-e2e` + `nut-bam-e2e` | Lỗi | Trang mở được, điều khiển nhập gói hiển thị sạch, 0 lỗi console. Nút `Kiểm tra lại` làm mất tiêu điểm bàn phím (**A-10**). Chưa kiểm với gói sách `.zip` thật (ghi ở Chưa chạy). |
| 17 | Ghi chép (`#/notes`, Markdown, sơ đồ Mermaid, Studio, lọc Part, nháp) | Playwright Phần 2 + `part1-gaps.mjs` + `part1-gaps-2.mjs` + `features-e2e` | Lỗi | Tạo/lưu/tải lại giữ nguyên tiêu đề & SVG Mermaid; sơ đồ lỗi báo rõ dòng hỏng (M8 đã sửa); lọc Part 5 theo buổi học hoạt động (M7 đã sửa); kéo thả mindmap Studio đạt; nhấp đúp chọn từ chế độ Đọc đạt; chặn `beforeunload` khi F5 lúc đang sửa dở. Còn thiếu tự lưu nháp (**A-07**) và cắt chữ tab `Ghi chép` ở 375 px (**A-04**). |
| 18 | Chép chính tả & Đọc theo (`#/dictation`, `#/dictation/new`, `#/dictation/:id`, widget `dictation-today`) | Playwright Phần 2 + `check-dictation-and-file.mjs` + `verify-findings.mjs` | Lỗi | Luồng 4 bước tạo bài từ WAV+SRT chạy đủ; chấm từ thừa báo `46% từ đúng · 7 từ thừa (tính như từ sai)` (M12 đã sửa); `Đọc theo` giữ ghi âm >1,6 s và có nút `Nghe bản ghi` / `So sánh` (M4 đã sửa). Lỗi: bước 2 gọi thẳng `/api/sw/asr` gây **HTTP 503** khi chưa cài bộ máy (**A-08**), và toast tạm che nút `Bỏ qua câu này` (**A-12**). |
| 19 | Nói & Viết (`#/sw`, `#/sw/speaking/:id`, `#/sw/writing/:id/practice`, `#/sw/practice`, `#/sw/marker`, `#/sw/review`, `#/sw/writing-review`) | Máy chủ gốc `my-tempo` cổng `5205` (`part1-sw.mjs`) | Lỗi | Bộ máy Python `0.7.1` sẵn sàng trong ~15 s, thư viện có `pack:mock-001` & `writing:writing-001`, các tab `Thư viện`, `Bài đã làm`, `Cấu trúc`, phòng Speaking (xem thử, 375 px `overflow=-15px`), phòng Writing (màn bắt đầu), `Luyện nối tiếp`, 0 lỗi console/HTTP/mạng ngoài. Lỗi copy nhỏ `"chỗ bắt đầu từng câu"` (**A-11**), mất tiêu điểm nút `Kiểm tra lại` (**A-10**), và linh vật che mô tả (**A-09**). |
| 20 | Tiến độ (`#/progress`, 4 tab lịch sử, xuất tóm tắt tuần) | Playwright Phần 2 + `part1-gaps-2.mjs` | Lỗi | Đủ 4 tab `Gần nhất`/`Theo Part`/`Theo bộ đề`/`Hay sai`, nút `Sao chép tóm tắt tuần` và `Nhờ AI phân tích`, biểu đồ đúng/sai, heatmap 26 tuần khớp dữ liệu. Lỗi nhãn `"Mở bằng biểu tượng Nhịp TOEIC"` (**A-03**) và nhãn `Cả đề` cho đề mẫu Reading 15 câu (**A-06**). |
| 21 | Cài đặt (`#/settings` — đủ 18 mục) | Playwright `part1-gaps-2.mjs` + Phần 2 + `nut-bam-e2e` | Lỗi | Đủ 18 mục (`muc-tieu`, `lich-lop`, Mục tiêu tuần thiếu `id`, `nhip-hoc`, `bao-thuc` chỉ xem, `on-tap`, `phat-am`, `thi-thu`, `tu-dien`, `tra-nhanh`, `chep-chinh-ta`, `giao-dien`, `linh-vat`, `noi-dung`, `tro-ly`, `noi-viet`, `du-lieu`, `phien-ban`). Lỗi **A-01** (nút tải Kokoro bật khi thiếu bộ máy → 503), **A-10** (mất tiêu điểm ở `Tự cài` và `Lưu thư mục`), **A-12** (thiếu `id` ở Mục tiêu tuần), **A-14** (`mm/dd/yyyy`). |
| 22 | Báo thức học (`alarm.js`, widget `alarm-note`, lệnh `alarm-settings`) | Chỉ xem giao diện tại `#/settings#bao-thuc` (KHÔNG lưu) | Đạt | Mục `#bao-thuc` tự nhận biết kho mã phát triển (`.git`) và khoá đặt lịch thật kèm giải thích rõ. Chưa tạo báo thức thật theo ràng buộc. |
| 23 | Gửi tài liệu (`#/tai-len`, upload `.txt`, chuyển `"Chưa, tìm giúp tôi"`) | Playwright `part1-gaps-2.mjs` (KHÔNG bấm `"Nhờ AI"`) | Đạt | Tải tệp `qa-buoi-1.txt` thành công, hiện ngay trong mục `2. Nhờ AI soạn bài`; chuyển sang `"Chưa, tìm giúp tôi"` sạch sẽ. |
| 24 | Bảng lệnh `Ctrl+K` (`palette.js`) | Playwright `part1-gaps-2.mjs` | Đạt | Mở bằng `Control+k`, tìm không dấu `bao thuc` ra đúng `Báo thức học`, đóng bằng `Escape`. |
| 25 | Ghi chú nhanh 1 dòng (`shared/quick-note.js`) | Playwright `part1-gaps.mjs` & `part1-gaps-2.mjs` | Đạt | Hiện trong `#/quiz/:id` (lưu thành công vào sổ `Ghi chú`), màn kết quả `#/quiz`, xem lại chi tiết `#/exam/:id` (15 ô), và `#/dictation/:id`. |
| 26 | Linh vật (`linh-vat.js`, lệnh ẩn/bật) | Playwright `verify-findings.mjs` + xem ảnh chụp | Lỗi | Tải lười 8 ảnh minh hoạ đẹp khi cuộn tới `#linh-vat`, ẩn đúng khi vào Thi thật và phòng Nói & Viết. Lỗi vị trí đậu/đi dạo che chữ, nút và ô đáp án ở nhiều màn (**A-09**). |
| 27 | Sao lưu, xoá dữ liệu & khôi phục (`#/settings#du-lieu`) | Playwright Phần 2 (xuất JSON → xoá → khôi phục → tắt/mở lại) | Đạt | Tệp JSON 31.448 byte; hộp xoá giữ an toàn Nói & Viết / Visual Dict / sao lưu mặc định; hộp khôi phục liệt kê đủ số mục, chủ bản sao lưu và cảnh báo đính kèm; khớp 100% sau khôi phục và sau khởi động lại máy chủ. |
| 28 | Xuất dữ liệu (sao lưu JSON, tóm tắt tuần) | Playwright Phần 2 + `part1-gaps-2.mjs` | Đạt | Xuất JSON hoạt động; nút `Sao chép tóm tắt tuần` có mặt trên `#/progress`. |
| 29 | Nền tối & bề ngang 375 px | `ui-smoke.py` + `part1-gaps-2.mjs` + ảnh chụp dark 375 px | Lỗi | Không tràn ngang (`overflow=0`), tương phản tốt, thanh điều hướng đáy rõ. Lỗi cắt chữ tab/subnav ở 375 px (**A-04**). |
| 30 | Trang phụ (`#/method`, `#/nguon`, 404 `#/khong-ton-tai-qa`, `huong-dan.html`) | Playwright `part1-gaps-2.mjs` | Đạt | Cả 4 trang mở sạch, đúng nội dung tiếng Việt, 0 lỗi console/HTTP. |
| 31 | Chế độ `file://` (`index.html`) | `ui-smoke.py --file-mode` + `check-dictation-and-file.mjs` | Đạt | `file_mode_ok=true`, trang chủ hiện đủ (`TA.storage` hoạt động cục bộ, không có `TA.storage.mode='server'`). |
| 32 | Thoát Nhịp (`thoat.js`, lệnh `exit`) | Kiểm sự có mặt của menu & mã nguồn | Chưa chạy | Không bấm tắt tiến trình máy chủ qua UI trong lượt tự động (chỉ kiểm tắt/mở lại theo PID trong Phần 2). |
| 33 | Tra nhanh Merriam-Webster (`mw.js`, lệnh `mw-lookup`) | Kiểm mục cài đặt `#tra-nhanh` và nút nổi `Aa` | Chưa chạy | Không mở trang ngoài Merriam-Webster để giữ phạm vi offline/không gửi mạng ngoài. |
| 34 | Đánh mốc video (`#/sw/marker/:id`), sửa đề Writing (`#/sw/writing/:id/edit`), chấm rubric (`#/sw/review/:id`, `#/sw/writing-review/:id`) | Chỉ đọc đăng ký route | Chưa chạy | Chưa có video thử/bài đã nộp và không bấm `"Chấm tự động"` theo ràng buộc. |

**Tổng kết bảng độ phủ (34 mục):** **Đạt: 19 · Lỗi: 12 · Chưa chạy: 3** *(riêng các giới hạn chưa chạy sâu như `pytest` engine, tải model Kokoro/Whisper, micro thật, YouTube… được liệt kê đầy đủ ở mục 5).*

---

## 3. Nhật ký luồng trọn vẹn (Phần 2 — từ dữ liệu trống, cổng `5201`)

| Bước | Thao tác | Số lần bấm | Chỗ phải đoán / Chỗ vướng | Kết quả & Bằng chứng |
| --- | --- | --- | --- | --- |
| 1 | Mở lần đầu `#/` | 0 | Rất rõ ràng: 1 khối chính, 2 nút (`Bắt đầu (khoảng 5 phút)` và `Xem thử với dữ liệu mẫu`). | **Đạt** · `.tmp/qa-a/anh/p2-01-lan-dau-home.png` |
| 2 | Đi trọn `#/bat-dau` (3 câu hỏi → 8 câu Part 5 → xem kết quả → học 5 từ → xong) | 30 | Ô ngày hiện `mm/dd/yyyy` (**A-14**). Màn kết quả có ngay nút `Học 5 từ trong bài →`, không phải đoán đường về. | **Đạt** · 8 câu, 4/8 đúng, thêm đủ 5 từ · `p2-02`..`p2-06` |
| 3 | Đặt mục tiêu ở `#/settings` (`Minh QA`, 750, đầu vào 450, `2027-06-15`, lời hẹn) | 9 | Mục tiêu chia 3 form có 3 nút `Lưu` riêng; phải bấm `Lưu` từng khối (đã có guard khi chưa lưu). | **Đạt** · `p2-07-cai-dat-muc-tieu.png` |
| 4 | Tạo 1 buổi học (`Buổi 1: Từ loại & Giới từ Part 5`) | 4 | Rõ ràng; lịch tự mở sang `#/session/:id?tab=lesson`, tự tích `1/6` vì đã có từ mới hôm nay. | **Đạt** · `p2-08-lich-trong.png`, `p2-09-buoi-hoc.png` |
| 5 | Thêm 5 từ (2 gõ tay + 3 nhập nhiều từ) | 12 | Ô ví dụ trong form thêm từ gập sẵn; lần thử đầu gõ `từ | nghĩa` bị coi là 3 từ không có nghĩa (**A-05**), đổi sang ` - ` thì đúng. | **Đạt (có vướng UX)** · 10 từ tổng · `p2-10`..`p2-12` |
| 6 | Ôn thẻ tới hết lượt (`#/review`) | 21 | Nút chấm sau khi lật là `Vẫn chưa nhớ` / `Nhớ rồi` (rõ, dễ hiểu). | **Đạt** · 10 thẻ, `reviewLog=10` · `p2-13-on-tap-bat-dau.png` |
| 7a | Mở `#/de-sach` trống, bấm lấy đề mẫu | 1 | Rất tốt: có ngay nút làm thử đề mẫu 15 câu Reading. | **Đạt** · `p2-15`, `p2-16` |
| 7b | Làm 1 bài tập Part 5 (5 câu), cố ý sai 2 câu (`q2`, `q4`) | 16 | Nút làm bài mượt, ghi đúng 2 lỗi sai vào sổ. | **Đạt** · `miniEx mistakes=2` · `p2-17`, `p2-19` |
| 8 | Mở `#/mistakes` & chạy Ôn xoáy (10 câu) | 32 | Có ghi rõ `Làm lại đúng ở 2 ngày khác nhau để chuyển lỗi sang đã sửa` nên `Đã sửa: 0` là hợp lý. | **Đạt** · `p2-20-so-loi-sai.png` |
| 9 | Tạo ghi chép có sơ đồ Mermaid, lưu, bấm F5 | 3 | Tiêu đề và sơ đồ SVG còn nguyên sau khi tải lại trang. (Lưu ý script đo `innerText` không đọc `<textarea>`, kiểm lại bằng ảnh.) | **Đạt** · `p2-24-ghi-chep-sau-reload.png` |
| 10 | Tạo bài chép chính tả WAV+SRT (4 bước) → chép 2 câu → mở `Đọc theo` | 8 | Wizard 4 bước rõ (`1 Video → 2 Phụ đề → 3 Chọn đoạn → 4 Tạo bài`), nhưng bước 2 sinh lỗi đỏ HTTP 503 `/api/sw/asr` trong console (**A-08**). | **Đạt (có lỗi console)** · 100% đúng 2 câu · `p2-25`..`p2-27` |
| 11 | Làm đề mẫu trong phòng thi (`#/exam/:id`) | 21 | Đề mẫu là **15 câu** Reading (không phải 10 câu như kỳ vọng trong đề bài). Chế độ Thi thật nộp sạch, ghi lượt thi. | **Đạt** · `attempts=1` · `p2-28`, `p2-29` |
| 12 | Xem `#/progress` | 1 | Hai thẻ Nói/Viết ghi sai `"Mở bằng biểu tượng Nhịp TOEIC"` (**A-03**); đề mẫu Reading 15 câu mang nhãn `Cả đề` (**A-06**). | **Đạt (có lỗi chữ/nhãn)** · `p2-30-tien-do.png` |
| 13 | Sao lưu tại `#/settings#du-lieu` | 1 | Tải xuống ngay `nhip-toeic-sao-luu-2026-12-29.json` (31.448 byte). | **Đạt** · `sessions=1, vocab=10, exercises=3, notes=1, dictations=1, reviewLog=10, attempts=3` |
| 14 | Xoá dữ liệu | 2 | Hộp hỏi rõ 4 tuỳ chọn giữ lại Nói & Viết / Visual Dict / sách / sao lưu. Sau xoá toàn bộ về 0. | **Đạt** · `p2-31-hop-xoa-du-lieu.png` |
| 15 | Khôi phục từ tệp vừa sao lưu | 2 | Hộp xác nhận liệt kê đúng số lượng mục, tên chủ bản sao lưu (`Minh QA`), cảnh báo 1 tệp đính kèm thiếu. Khớp 100%. | **Đạt** · `p2-32-hop-khoi-phuc.png` |
| 16 | Tắt máy chủ (PID `5760`), mở lại cùng thư mục dữ liệu | 0 | Mở lại khớp 100% toàn bộ số đếm (`matchBefore=true`), 0 lỗi `pageerror`, 0 mạng ngoài. | **Đạt** · `p2-33-sau-mo-lai.png` |

---

## 4. Danh sách lỗi (xếp nặng trước)

*Đối chiếu với `docs/thu-nghiem/2026-12-16-persona/ket-qua.md` và `docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md`.*

| Mã | Mức | Trạng thái | Mô tả | Cách tái hiện chính xác | Thực tế / Mong đợi | Bằng chứng | Tệp:dòng nghi ngờ |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A-01 | P2 | Mới | Nút **Tải giọng đọc tự nhiên** (Kokoro) vẫn bật khi chưa cài bộ máy Nói & Viết; bấm vào báo HTTP 503 | Mở `#/settings#phat-am` trên bản chưa cài `engine/.venv` → xem khối Kokoro → bấm `Tải giọng đọc tự nhiên`. | **Thực tế:** hiện `"Chưa tải (chỉ tải một lần, ~158 MB)"`, nút bật (`disabled: false`); bấm vào bắn `POST /api/sw/tts/download` HTTP 503 rồi mới báo thiếu bộ máy.<br>**Mong đợi:** khoá nút và báo `"Chưa cài bộ máy Nói & Viết"` ngay từ đầu. | `TTS_CHECK`: `GET /api/sw/tts/status` → `503 {"engine":{"state":"missing"}}`; ảnh `.tmp/qa-a/nut-bam/anh/settings-Tải-giọng-đọc-tự-nhiên-6809.png` | `js/core/speech.js:284` và `js/features/settings.js:30,87` |
| A-02 | P2 | Mới | `tools/nut-bam-e2e.py` không chặn `data-ai-apply` và `data-tts-download` trong `KHONG_BAM` | Chạy `tools/nut-bam-e2e.py` có màn `#/settings` trên máy đã cài Claude Desktop hoặc Codex. | **Thực tế:** bấm `button[data-ai-apply]` (`Tự cài cho Claude Desktop và Codex`) → sửa `config.toml` & `claude_desktop_config.json` lúc `13:04:50` (đã tạo `.nhip-bak-20261229-130450`); bấm `data-tts-download`.<br>**Mong đợi:** `KHONG_BAM` phải bỏ qua mọi nút đổi cấu hình máy hoặc tải model lớn. | `.tmp/qa-a/nut-bam/nut.json` (`data-ai-apply`, `data-tts-download`) | `tools/nut-bam-e2e.py:25-29` |
| A-03 | P2 | Mới (gần nhóm NOI-7) | Thẻ Nói và Viết ở `#/progress` và `#/` ghi sai `"Mở bằng biểu tượng Nhịp TOEIC"` khi đang chạy bằng máy chủ nhưng chưa cài bộ máy | Chạy `node tools/server.mjs --port 5201 --data …` (chưa cài `engine/.venv`) → mở `#/progress` hoặc `#/`. | **Thực tế:** thẻ Nói & Viết hiện `"Mở bằng biểu tượng Nhịp TOEIC để xem Nói & Viết"`.<br>**Mong đợi:** phân biệt `file://` với máy chủ thiếu bộ máy (`"Chưa cài bộ máy Nói & Viết"`). | `.tmp/qa-a/anh/p2-30-tien-do.png`, `.tmp/qa-a/anh/p2-33-sau-mo-lai.png` | `js/features/progress.js:35-37`, `js/features/dashboard.js:170` |
| A-04 | P2 | Mới (liên quan UX 23/12) | Ở bề ngang 375 px, thanh điều hướng con (`.subnav`) và hàng tab bị cắt cụt giữa chữ, kể cả tab đang chọn | Đặt viewport `375×812` → mở `#/notes` và `#/de-sach`. | **Thực tế:** ở `#/notes`, mục đang chọn `Ghi chép` bị cắt thành `Ghi c`; ở `#/de-sach`, subnav cắt `Chép ch` và tab cắt biểu tượng `Sách`, không có dấu hiệu cuộn.<br>**Mong đợi:** tự cuộn mục đang chọn trọn vẹn vào khung và có mờ/dấu cuộn. | `.tmp/qa-a/anh/gap2-dark-375-notes.png`, `.tmp/qa-a/anh/gap2-dark-375-de-sach.png` | Chưa kiểm dòng mã cụ thể (đoán: `TA.nav.reveal` ở `js/features/shared/nav.js:90`) |
| A-05 | P2 | Mới | Hộp **Nhập nhiều từ** không nhận dấu ngăn `|` (`từ | nghĩa`) phổ biến | Mở `#/vocab` → `Nhập nhiều từ / CSV` → dán `merchandise | hàng hoá` (mỗi dòng một từ). | **Thực tế:** giữ nguyên cả chuỗi thành `word` và để rỗng `meaning` (`"3 từ chưa có nghĩa (chưa vào ôn tập)"`).<br>**Mong đợi:** hỗ trợ `|` hoặc cảnh báo rõ hơn ngay cạnh nút `Thêm vào sổ`. | `.tmp/qa-a/anh/p2-11-nhap-nhieu-tu.png` | Chưa kiểm dòng mã (đoán: trình tách dòng trong `js/features/shared/forms.js`) |
| A-06 | P2 | Mới | Đề mẫu có **15 câu** Reading (không phải 10 câu); lịch sử `#/progress` gắn nhãn `Cả đề` | Lấy đề mẫu tại `#/de-sach` → thi xong → mở `#/progress` → tab `Gần nhất`. | **Thực tế:** đề mẫu có 15 câu Reading, nhãn lượt thi ghi `Thi thật | Cả đề`.<br>**Mong đợi:** ghi rõ phạm vi (`Reading · 15 câu`) để tránh nhầm với đề đủ 200 câu Listening + Reading. | `.tmp/qa-a/anh/p2-30-tien-do.png`, `js/domain/sample-exam.js` | `js/domain/exam.js:1386` |
| A-07 | P2 | Tái phát một phần (M1) | `#/notes` chặn `beforeunload` khi F5 nhưng **chưa tự lưu bản nháp** | Mở `#/notes?new=note` → gõ tiêu đề và nội dung → bấm F5 → chọn Reload. | **Thực tế:** hộp hỏi trình duyệt có bật (`firedBeforeUnload=true`), nhưng nếu bấm Reload thì chữ gõ dở mất sạch (`bodyVal=''`, không có biểu ngữ khôi phục nháp).<br>**Mong đợi:** tự lưu nháp cục bộ giống phòng Viết. | `part1-gaps2-log.json`, `.tmp/qa-a/anh/gap2-01-notes-draft.png` | `js/features/notes.js:719-723` |
| A-08 | P3 | Mới | `#/dictation/new` (bước 2) gọi thẳng `GET /api/sw/asr` → HTTP 503 đỏ trong console khi thiếu bộ máy | Mở `#/dictation/new` trên bản chưa cài `engine/.venv` → chọn WAV → bấm `Tiếp: phụ đề`. | **Thực tế:** console ghi `Failed to load resource: 503 (Service Unavailable)` cho `/api/sw/asr` (tái hiện 2/2 lần từ trạng thái sạch).<br>**Mong đợi:** kiểm `TA.sw.status()` trước giống `speech.js:281`. | `part2-log.json`, `verify-findings.mjs` | `js/features/dictation-new.js:87,329` |
| A-09 | P3 | Mới | **Linh vật** đậu lên mép `.card` hoặc đi dạo che chữ, nút bấm và ô đáp án | Mở `#/sw`, `#/dictation/new` (bước 3), `#/exam` xem lại, `#/notes?new=note`, `#/progress` khi linh vật đang bật. | **Thực tế:** che mô tả `"thư viện đề, phòng luyện bấm"` (`sw-01-main.png`), đè góc trái nút `Tiếp: đặt tên` (`dict-step3.png`), che số `8`/`4` cột `Bỏ trống` (`gap-05-exam-review.png`), đè lựa chọn `(C)/(D)` (`gap2-04-exam-review-detail.png`), nằm giữa giấy ghi chép (`gap2-01-notes-draft.png`).<br>**Mong đợi:** né text/nút/bảng/textarea. | Các ảnh vừa nêu trong `.tmp/qa-a/anh/` | Đoán: `LEDGE_SEL` trong `js/features/linh-vat.js:14` |
| A-10 | P3 | Tái phát một phần (M9) | 5 nút làm mất tiêu điểm bàn phím về đầu trang sau khi vẽ lại | Chạy `nut-bam-e2e.py` trên `#/visual-dict`, `#/dictation`, `#/settings`, `#/sw`. | **Thực tế:** `Kiểm tra lại` (`visual-dict`, `sw`), `Có video hoặc âm thanh` (`dictation`), `Tự cài cho Claude Desktop và Codex` và `Lưu thư mục` (`settings`) trả tiêu điểm về `document.body`.<br>**Mong đợi:** giữ/chuyển tiêu điểm hợp lý. | `.tmp/qa-a/nut-bam/nut.json` | Chưa kiểm từng dòng mã |
| A-11 | P3 | Mới | Màn bắt đầu Speaking cho **gói đề chuẩn** dùng lời `"chỗ bắt đầu từng câu"` | Mở `#/sw/speaking/pack:mock-001?preview=1&q=1`. | **Thực tế:** hiện `"Chế độ xem thử chạy đúng chỗ bắt đầu từng câu và đồng hồ..."`.<br>**Mong đợi:** chỉ dùng cụm `"chỗ bắt đầu từng câu"` cho đề video có đánh mốc. | `.tmp/qa-a/anh/sw-02-speaking-start.png` | Chưa kiểm dòng mã (`js/features/sw-speaking-practice.js`) |
| A-12 | P3 | Mới | Toast `"Đã tạo 1 bài chép chính tả"` che tạm nút `Bỏ qua câu này`; mục **Mục tiêu tuần** thiếu `id` | Tạo bài chép xong trả lời câu 1 sai; mở `#/settings` kiểm thuộc tính `id` các `.settings-section`. | **Thực tế:** toast chồng lên nút đáy giữa trong vài giây; mục Mục tiêu tuần không có `id` để liên kết neo.<br>**Mong đợi:** đặt toast lệch/trên không che nút chính; thêm `id="muc-tieu-tuan"`. | `.tmp/qa-a/anh/dict-m12.png`, `part1-gaps2-log.json` | `js/features/settings.js:507` (Mục tiêu tuần) |
| A-13 | P3 | Mới | 3 `input[type="file"]` ẩn (`sr-only`) bị công cụ đo báo vùng bấm `1x1 px` | Chạy `nut-bam-e2e.py` tại `#/dictation-new`, `#/settings`, `#/tai-len`. | **Thực tế:** cảnh báo `vùng bấm nhỏ 1x1 px` (chuột vẫn bấm được nhãn bọc ngoài).<br>**Mong đợi:** chấp nhận được hoặc điều chỉnh kiểm thử bỏ qua `sr-only` có `<label>`. | `.tmp/qa-a/nut-bam/nut.json` | Chưa kiểm dòng mã |
| A-14 | P3 | Mới | Ô ngày (`input[type="date"]`) hiển thị `mm/dd/yyyy` theo locale `en-US` của trình duyệt | Mở `#/bat-dau` hoặc `#/settings` trên Chromium locale `en-US`. | **Thực tế:** hiện `mm/dd/yyyy` (vd `12/29/2026`), khác thói quen ngày/tháng Việt Nam.<br>**Mong đợi:** ghi chú định dạng hoặc hiển thị theo tiếng Việt. | `.tmp/qa-a/anh/p2-02-bat-dau-b1.png`, `.tmp/qa-a/anh/gap2-dark-375-settings.png` | Giới hạn mặc định của `<input type="date">` HTML |

### Các lỗi cũ đã xác nhận ĐÃ SỬA ở bản 2.13.0
- **M4** (Đọc theo tự dừng ghi ngay): **Đã sửa** — giữ ghi âm >1,6 s, dừng lại có đủ `Nghe bản ghi` & `So sánh` (`verify-m4-shadow.png`).
- **M6** (thiếu lối vào Chép chính tả): **Đã sửa** — có sẵn trên thanh nhóm `Luyện`.
- **M7** (lọc Part bỏ sót ghi chú buổi học): **Đã sửa** (`M7_found=true`).
- **M8** (sơ đồ Mermaid hỏng vẫn báo hợp lệ): **Đã sửa** — báo rõ `"Dòng 2 chưa đúng: mũi tên thiếu ô ở một đầu ở “A -->”."` (`gap-06-notes-mermaid.png`).
- **M12** (gõ thừa từ vẫn 100% đúng): **Đã sửa** — báo `"46% từ đúng · 7 từ thừa (tính như từ sai)"` (`dict-m12.png`).
- **M15, M19, M27, M34**: đều đã có test đạt trong `features-e2e.py` (`thi-ban-phim`) và phòng luyện Speaking 375 px (`overflow=-15px`).

---

## 5. Mục "Chưa chạy" kèm lý do

- **`pytest` / `ruff` trong `engine/`**: `npm run check` bỏ qua vì `engine/` không đổi trong đợt này và không truyền `--engine`.
- **162 test bỏ qua trong `npm run check`**: lý do do công cụ in ra — các test cần `NHIP_TEST_WINDOWS=1`, `ffmpeg`, `pdftotext`, `ipa-gold.private.json`, `.tmp/goi-sach-visual-toeic.zip`, `VD_PARITY_ROOT`, `LINH_VAT_DONG=1`, quyền Unix/symlink, hoặc bộ dữ liệu thật của người học.
- **Tải & dùng model Kokoro-82M / Whisper thật**: bị ràng buộc không bấm tải model và không gọi mạng ngoài.
- **Ghi âm micro thật, chất lượng giọng `speechSynthesis` Windows, trình đọc màn hình NVDA**: môi trường headless dùng fake audio device/mic giả.
- **YouTube (`yt-dlp`, nhúng YouTube), nút `"Nhờ AI"`, `"Chấm tự động"`**: bị ràng buộc không chạy.
- **Tạo báo thức thật**: bị ràng buộc (đăng ký tác vụ Windows); ngoài ra kho mã có `.git` nên UI tự khoá.
- **Dựng đề từ MP3/PDF/Excel thật, nhập gói đề/sách `.zip` thật (`#/visual-dict`, `#/de-sach`), xuất gói đề**: chưa chuẩn bị gói tệp mẫu thật trong đợt QA này.
- **`#/sw/marker/:id`, `#/sw/writing/:id/edit`, `#/sw/review/:id`, `#/sw/writing-review/:id`**: chưa có video thử và bài nộp thật.
- **Lệnh `Thoát Nhịp` (`thoat.js`) và tra nhanh Merriam-Webster (`mw.js`)**: không tắt tiến trình qua UI và không gọi trang web ngoài.

---

## 6. Mục "Chưa chắc" & việc cần bạn khôi phục

- **Cần khôi phục ngay sau đợt chạy `tools/nut-bam-e2e.py` (do lỗi A-02):** `nut-bam-e2e.py` đã bấm nút `data-ai-apply` lúc `2026-12-29 13:04:50`, làm thêm/cập nhật mục `nhip` trỏ tới worktree trong:
  - `%USERPROFILE%\.codex\config.toml` → bản sao lưu ngay cạnh: **`config.toml.nhip-bak-20261229-130450`** (4.651 byte, bản gốc ngày 14/12/2026).
  - `%LOCALAPPDATA%\Packages\*Claude*\...\claude_desktop_config.json` (bản mới 416 byte lúc `13:04:50`, bản sao lưu ngày 14/12/2026 là 409 byte nằm cùng thư mục).
  *(Do ràng buộc không sửa tệp ngoài báo cáo và `.tmp/`, tôi không tự ghi đè hai tệp cấu hình trên.)*
- **Toast `"Chưa phát được tệp..."` trong `verify-m4-shadow.png`**: có thể do Chromium headless tự phát tệp WAV tổng hợp không có user gesture hợp lệ hoặc định dạng mẫu, cần kiểm lại trên máy thật với MP3/WAV thường.
- **Ảnh chụp `fullPage: true` ở `gap-06-notes-mermaid.png`**: `subnav` hiện phía trên thanh header chính do cách Chromium chụp ảnh cuộn với `position: sticky`; đã kiểm lại viewport thường (`gap2-01-notes-draft.png`) thì thứ tự đúng, nên không xếp thành lỗi.
- **`A-09` (Linh vật che chữ/nút)**: chỉ mới xác nhận qua ảnh chụp; chưa kiểm kỹ liệu `pointer-events` có xuyên qua để người dùng vẫn bấm được nút bị che hay không.
