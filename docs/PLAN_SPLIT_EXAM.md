# Kế hoạch: tách đề tự động từ video

Trạng thái: **đã duyệt ngày 25/11/2026, câu A chọn cách (1) không OCR**. Đã làm xong bước 1–3.
Câu B và C chưa trả lời: app vẫn giữ chuẩn 45 s chuẩn bị cho câu 11.

Ngày 25/11/2026. Yêu cầu: "tích hợp tính năng tách đề (phần câu hỏi nhìn ảnh, đọc đề và trả lời)".

Tôi hiểu là: từ một video bài thi mẫu, app tự tách ra cho từng câu
- **ảnh** (tranh câu 3–4, bảng thông tin câu 8–10),
- **đề**: đoạn văn câu 1–2, lời câu hỏi câu 5–11,
- **trả lời mẫu** của giáo viên (đoạn video và lời chép),

rồi bạn chỉ cần xem lại, sửa, và xuất thành bài thi. Nếu bạn muốn hiểu khác, sửa lại mục này trước khi tôi làm.

## 1. Hiện trạng (đã có, nhưng làm tay từng câu)

- Gợi ý mốc từ tiếng bíp (`exams/auto_marks.py`, `POST /api/exam/suggest-marks`).
- Chụp khung hình làm ảnh câu (`POST /api/exam/frame`).
- Chép lời nháp một đoạn (`POST /api/exam/transcribe`).
- Xuất video thành gói đề thường (`POST /api/exam/export`).

Cần bấm từng nút cho từng câu. Gợi ý mốc còn sai với video thầy Long (xem mục 2).

## 2. Kết quả thử với video MOCK TEST 4 (FABqSYiZQkY)

Nhập từ YouTube chạy tốt: 53,7 MB, 1080p, 13:02.

Gợi ý mốc báo đã điền 11/11 câu, nhưng chỉ câu 4–7 và 9 đúng. Tôi đối chiếu với khung hình cắt từ video:

| Câu | App gợi ý | Thực tế trong video |
|---|---|---|
| 1 | chuẩn bị từ 0:57; không có trả lời mẫu | chuẩn bị 0:12–0:57; giáo viên đọc mẫu 1:00–1:31 |
| 2 | chuẩn bị 17 s | chuẩn bị 1:35–2:20; đọc mẫu 2:23–2:57 |
| 3 | không có trả lời mẫu | chuẩn bị 3:14–3:59; trả lời mẫu 4:02–4:32 |
| 8 | đọc tài liệu từ 7:57 | đọc tài liệu 8:22–9:07 (7:57 là lúc câu 7 hết giờ) |
| 10 | đề 10:07–11:30; không có trả lời mẫu | trả lời mẫu 10:29–10:59 |
| 11 | chuẩn bị 2,8 s, app bù 42,2 s | chuẩn bị 11:30–12:00 (30 s); trả lời mẫu 12:03–13:01 |

**Nguyên nhân:** video này dùng **hai tiếng bíp khác nhau**.
- Tiếng 438 Hz báo **bắt đầu** một khoảng giờ (chuẩn bị hoặc trả lời).
- Tiếng 469 Hz báo **hết giờ**.

App gộp cả hai thành một loại (48 tiếng). Thêm nữa, 45 s chuẩn bị im lặng trông giống hệt 45 s trả lời câu 1–2 khi không ai nói, nên bộ ghép lịch gán lệch một nhịp.

## 3. Việc sẽ làm

**Bước 1. Sửa gợi ý mốc cho video có tiếng "hết giờ"**
- Tách các tiếng bíp theo tần số. Nếu có hai nhóm rõ rệt (lệch trên 4 %) xen kẽ nhau, coi nhóm đi sau mỗi khoảng là tiếng "hết giờ".
- Mỗi cặp bắt đầu → hết giờ thành một khoảng có độ dài đo được. Khi ghép lịch, chấm điểm theo độ dài khoảng đó (45/30/15/3 s), thay cho "đoạn im lặng sau tiếng bíp".
- Video chỉ có một loại bíp vẫn chạy như cũ.
- Test: dựng âm thanh giả có hai tần số, theo đúng lịch của video trên, và một ca chỉ có một tần số (đã có).

**Bước 2. Nút "Tách đề tự động" trên màn hình đánh dấu mốc** (chạy sau khi có mốc)
- Ảnh: chụp khung hình giữa khoảng chuẩn bị (câu 3–4) và giữa khoảng đọc tài liệu (câu 8–10), dùng lại `save_frame`.
- Đề câu 5–11: chép lời đoạn đề bằng Whisper đã có.
- Trả lời mẫu: chép lời khoảng trả lời có tiếng nói.
- Đoạn văn câu 1–2: lấy lời chép trả lời mẫu (giáo viên đọc to đoạn văn). Ghi rõ đây là nháp, vì máy nghe có thể sai. Nếu video không có giáo viên đọc thì để trống cho bạn gõ (hoặc dùng OCR, xem câu A).
- Chạy nền như hàng đợi phân tích, có thanh tiến độ. Không ghi đè ô bạn đã sửa tay.

**Bước 3. Bảng kết quả tách đề**
- Một bảng 11 dòng, mỗi dòng có: ảnh thu nhỏ, đề, trả lời mẫu, nút nghe hoặc xem đoạn.
- Sửa được tại chỗ, rồi Lưu và Xuất bài thi (dùng lại nút đã có).

**File dự kiến:** `exams/auto_marks.py`, `exams/video_tools.py`, một module mới `exams/split_exam.py`, `web/api.py` (thêm 1–2 endpoint), `marker.html`/`marker.js`/`app.css`, test tương ứng, README, CHANGELOG.

**Đạt khi:**
- Với video trên, gợi ý mốc đúng cả 11 câu (lệch dưới 0,5 s so với bảng ở mục 2).
- "Tách đề" ra ảnh câu 3–4 và 8–10, lời đề câu 5–11, trả lời mẫu các câu có giáo viên nói.
- Toàn bộ test cũ vẫn qua.

## 4. Cần bạn quyết

- **A. OCR để đọc chữ trên ảnh** (đoạn văn câu 1–2, câu hỏi câu 11, bảng câu 8–10):
  - (1) Không dùng OCR. Lấy chữ từ lời giáo viên đọc, còn lại bạn gõ. Không thêm thư viện.
  - (2) Thêm một thư viện OCR chạy trên máy. Tôi sẽ kiểm tra giấy phép và báo lại trước khi thêm.
  - (3) Để Claude đọc ảnh ở Giai đoạn 3 (MCP).
  - Tôi đề xuất (1) bây giờ, sau đó (3).
- **B. Thời gian chuẩn bị câu 11:** video này ghi 30 s, còn app đang dùng chuẩn 45 s nên sẽ "bù" thêm 15 s khi thi. Giữ 45 s hay theo video?
- **C. Thứ tự:** việc này chen vào trước Giai đoạn 3, hay làm sau khi chốt các câu A–F ở `PLAN_NEXT_PHASES.md`?
