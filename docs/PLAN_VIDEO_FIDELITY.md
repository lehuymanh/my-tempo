# Đề video: cắt đúng, ảnh gọn, âm lượng và màn thi giống đề thật

Trạng thái: **F1–F5 đã làm (2/12/2026); F6 (bộ cài) chưa làm.**

## 1. Đã sửa

**Lỗi:** khi thi đề video nhập từ YouTube (Mock Test 4, Mock Test 5), đầu câu 2–11 vẫn hiện màn "Stop
Talking" và nghe 1–2 giây cô giáo đọc bài mẫu của câu trước.

**Nguyên nhân:** tiếng bíp chỉ cho biết lúc mỗi đồng hồ bắt đầu. App đặt mốc bắt đầu câu sau ngay lúc đồng
hồ trả lời của video hết. Nhưng video kênh này, sau giờ trả lời, còn chiếu khung nhỏ có giáo viên đọc bài
mẫu, rồi tới thông báo "Stop Talking", rồi mới sang màn đề. Ảnh tại các mốc cũ:

| Câu | Mốc cũ | Lúc đó video đang chiếu | Mốc mới |
|---|---|---|---|
| 2 | 96,54 | "Stop Talking" | 98,33 (màn đề câu 2) |
| 3 | 187,94 | khung giáo viên, rồi "Stop Talking" | 189,53 (màn hướng dẫn câu 3–4) |
| 7 | 440,48 | giáo viên đang đọc "so I prefer buying it myself…" | 441,87 (màn đề câu 7) |
| 8 | 484,50 | giáo viên + "Stop Talking" | 486,90 (màn hướng dẫn câu 8–10) |

(Mock Test 5; Mock Test 4 lệch y như vậy.)

**Cách sửa** (`auto_marks.steady_start`, `auto_apply.trim_prompt_starts`):
- Sau khi khớp tiếng bíp, app xem hình từ mốc cũ tới đồng hồ của câu, mỗi 0,1 giây một ảnh nhỏ 64×36.
- Ảnh được chia thành từng cảnh. Cảnh nào có phần đầu màn hình khác màn đề thì bỏ (khung giáo viên lệch
  khoảng 105, màn đề lệch dưới 5). Cảnh nào ngắn hơn 2,5 giây cũng bỏ (thông báo "Stop Talking" dài 0,6–1,8
  giây).
- Đoạn đề bắt đầu ở cảnh đầu tiên đứng yên. Câu 1 giữ nguyên, vì trước nó không có câu nào.
- Kết quả đo: Mock Test 4 và Mock Test 5 đều tìm đủ 11/11 câu, cả 10 mốc mới đều đúng màn đề hoặc màn hướng
  dẫn (đã xem từng ảnh). Mỗi đề mất thêm khoảng 1 giây.
- Video không đọc được hình thì giữ mốc theo tiếng bíp như trước.

**Thêm:** tải YouTube mặc định chọn **Nét**. Hai bản Mock Test 5 nhập hôm nay chỉ là 640×360 vì mặc định
đang là "Nhanh". Ở độ phân giải đó, chữ tài liệu câu 8 khó đọc và ảnh mờ.

**Đề đã nhập:** file mốc đã lưu không bị ghi đè (luật cũ). Ngày 2/12, theo yêu cầu của bạn, mốc bắt đầu
câu 2–11 của Mock Test 4, Mock Test 5 (bản 2) và Mock Test 5 (bản 3) đã được cắt lại bằng cách trên. Bản
cũ được giữ ở `<video>.timing.backup-20261202-225551.json`. Chỉ mốc bắt đầu thay đổi; file mới vẫn hợp lệ.
Gói đề "…m-pack" xuất từ Mock Test 4 trước đó vẫn chứa tiếng đề cắt theo mốc cũ.

**App bạn đang dùng là bản cài 0.5.1**, nên chỉ nhận bản sửa khi có bộ cài mới (0.5.2).

## 2. Cắt ảnh câu 3–4 và câu 8 cho gọn (đề xuất)

**Hiện nay:** ảnh lưu là nguyên khung hình, gồm cả thanh "Question 3 of 11", logo và Facebook của kênh, và
ô đồng hồ đang chạy (ảnh bị đóng băng ở "00:00:23"). Ảnh này dùng ở gói đề xuất ra và khi Claude chấm
qua MCP.

**Đã thử** (script nháp, chưa vào app):
- Lấy khung chuẩn bị của các câu chỉ có chữ (1, 2, 5, 6, 7, 11) và tính trung vị từng điểm ảnh, ra "khung
  nền" gồm thanh tiêu đề, logo và ô đồng hồ.
- Chỉ xét vùng nền trắng của khung nền. Điểm ảnh nào của câu 3/4/8 khác khung nền thì là nội dung. Cắt theo
  hình chữ nhật bao các hàng và cột có nhiều điểm nội dung, cộng thêm 1% lề.
- Kết quả trên Mock Test 4 (1080p) và Mock Test 5 (360p): cả 6 ảnh đều chỉ còn tranh hoặc tài liệu, không
  còn thanh tiêu đề, logo hay đồng hồ. Tranh chiếm 31–37% khung, tài liệu 28–41%.

**Kế hoạch:**
- C1. Thêm hàm cắt ảnh vào `split_exam` (bước "ảnh" của Tách đề).
  - Chụp khung ở độ phân giải gốc của video, không thu nhỏ.
  - Kiểm tra kết quả: vùng cắt phải chiếm từ 8% tới 90% khung và tỉ lệ khung từ 0,5 tới 3. Không đạt thì lưu
    nguyên khung như hiện nay, kèm ghi chú "chưa cắt được, hãy xem lại".
- C2. Màn **Xem & sửa đề** hiện ảnh đã cắt, có nút "Dùng nguyên khung" và "Chụp lại khung này" (đã có).
- C3. Test với khung giả lập, có cả trường hợp không cắt được.

## 3. Âm lượng (nghiên cứu và đề xuất)

**Số đo bài thi ngày 2/12 (Mock Test 5, câu 1–8):**
- Mức tiếng nói khoảng −39 đến −40 dBFS ở câu 1–7, nền ồn −59 đến −62 dBFS, tỉ số tín hiệu/ồn 19–23 dB,
  không bị rè.
- Tức là nói khá nhỏ so với mức nên có (khoảng −26 đến −18 dBFS), nhưng vẫn sạch: transcript câu 1 gần
  đúng từng chữ.
- Cờ "nghi không phải tiếng Anh" ở câu 3 và 8 không phải do tiếng nhỏ. App đã ép nhận dạng tiếng Anh; cờ
  này đến từ bộ đoán ngôn ngữ khi nghe giọng Việt.
- Câu 8 có giọng lạ ("I don't want to do this, but my parents are leaving", "Oh. Oh."), to hơn hẳn
  (−30 dBFS). Có thể là tiếng từ loa (một video hay tab khác) lọt vào mic. Câu 3 có cờ "đã chuyển tab".

**Không nên:** bật tự động tăng âm của trình duyệt (AGC). Nó làm sai số đo ngắt nghỉ và độ to mà phần chấm
lưu loát dùng (vì vậy app đang tắt AGC). Tăng âm bằng phần mềm sau khi ghi cũng không giúp nhận dạng: tỉ
số ồn không đổi, và Whisper vốn đã tự cân mức.

**Kế hoạch:**
- V1. Kiểm tra mic trước khi thi: đo mức nói trên các đoạn có tiếng thay vì cả 3 giây. Báo "nói hơi nhỏ"
  khi dưới −35 dBFS, kèm cách tăng mic trong Windows (Cài đặt → Âm thanh → Mic → Âm lượng). Hiện app chỉ báo
  khi dưới −45 dBFS tính trên cả 3 giây.
- V2. Trang Xem lại: thêm một dòng "Mức nói: nhỏ / vừa / to" cho từng câu (số đo đã có sẵn trong
  evidence).
- V3. Âm lượng video lúc thi: đo độ to của các đoạn đề trong mỗi video rồi đặt `video.volume` để đề nào cũng
  to như nhau, và tiếng bíp của app cùng mức với tiếng đề.
- V4. Lúc trả lời, nếu mic thu được tiếng trùng với tiếng đang phát ra loa (dấu hiệu tiếng loa lọt vào), ghi
  cờ "có thể lẫn tiếng loa" ở trang Xem lại. Bước này cần đo thử trước, nên để sau V1–V3.

## 4. Màn thi giống đề thật: audit bằng impeccable

Mục tiêu đối chiếu là §4.5 của PLAN_UI_REDESIGN (bạn chốt 26/11): toàn màn hình, chữ tiếng Anh như đề
thật, thanh "Question N of 11", nội dung giữa nền trắng, ô PREPARATION/RESPONSE TIME ở dưới giữa, không có
chữ tiếng Việt hay nút chen vào lúc thi (trừ "Thoát" nhỏ ở góc), chấm đỏ cạnh đồng hồ khi đang ghi, đề video
chiếm trọn khung.

Đã chụp đề video (Mock Test 4, chế độ xem thử) ở pha đề, chuẩn bị và trả lời, và đề soạn sẵn (mock-001,
mic giả) ở pha hướng dẫn, chuẩn bị và trả lời, ở cỡ 1280×800. Bộ dò của impeccable không thấy lỗi nào trên
trang đã dựng.

### Điểm

| # | Mặt | Điểm | Điểm chính |
|---|---|---|---|
| 1 | Trợ năng | 3 | Thanh tiêu đề là h1 `lang="en"`, đồng hồ `role="timer"`, pha được đọc qua `aria-live`; thiếu thông báo khi mic bị chặn |
| 2 | Hiệu năng | 4 | Ảnh nhỏ, không có hiệu ứng nặng; đồng hồ phủ chỉ tính lại khi đổi cỡ |
| 3 | Theme | 3 | Gần như dùng token; còn `#000` cứng ở `.video-wrap` |
| 4 | Responsive | 3 | Ổn ở máy tính; đề video bị thu nhỏ vì thanh trên và chân trang chiếm chỗ |
| 5 | Độ khớp với đề thật | 2 | Đề video có hai thanh "Question 1 of 11"; còn chữ tiếng Việt lúc thi |
| | **Tổng** | **15/20** | **Tốt, còn vài chỗ cần sửa** |

### Lỗi theo mức

- **[P1] Đề video không chiếm trọn khung, và có hai thanh tiêu đề**
  - `video-exam.html`, `app.css:262` (`max-height: calc(100vh - 190px)`).
  - Ở 1280×800, video chỉ rộng khoảng 65% màn, có viền trắng lớn. Thanh của app ghi "Question 1 of 11" nằm
    ngay trên thanh đỏ "Question 1 of 11" của video.
  - Sửa: ở đề video, thanh của app thu thành một dải mỏng chỉ có nút "Thoát" ở góc (hoặc ẩn đi và hiện khi
    rê chuột lên), để video lấp đầy chiều cao màn hình.
  - Lệnh impeccable: `adapt`, `layout`.
- **[P1] Chữ tiếng Việt và nút chen vào lúc thi**
  - Viên "Mic tắt / Mic đang ghi" ở góc phải thanh trên. Nút "Tạm dừng khẩn cấp (làm lại câu này)" dưới
    video và dưới đề.
  - §4.5 không cho chữ tiếng Việt lúc thi, và chấm đỏ cạnh đồng hồ đã báo đang ghi, nên viên mic là thừa.
  - Sửa: ẩn viên mic khi bài đang chạy (giữ thông báo cho trình đọc màn hình). Gom "tạm dừng" vào phím Esc
    và vào hộp xác nhận của nút "Thoát" ("Làm lại câu này / Thoát hẳn / Tiếp tục thi").
  - Lệnh: `distill`.
- **[P1] Mic bị chặn chỉ hiện "Lỗi: Permission denied"**
  - `recorder.js:64` không bắt lỗi `NotAllowedError`.
  - Hậu quả: người dùng không biết phải làm gì, nút Bắt đầu cũng không hiện.
  - Sửa: báo bằng tiếng Việt cách cho phép mic trong trình duyệt, kèm liên kết "Kiểm tra mic".
  - Lệnh: `harden`.
- **[P2] Đề soạn sẵn và đề video trông như hai bài thi khác nhau**
  - Đề soạn sẵn: chữ trên nền trắng, đồng hồ dính đáy màn, cách đoạn văn khoảng 300 px ở 1280×800, và khoảng
    cách này lớn dần theo cỡ màn.
  - Đề video: màn của kênh (thanh đỏ, khung xám).
  - Sửa: dựng chung một "khung đề" tỉ lệ 16:9 giữa màn hình, thanh tiêu đề và ô đồng hồ nằm trong khung đó,
    cho cả hai loại đề. Như vậy vị trí đồng hồ cố định như trên máy thi.
  - Lệnh: `layout`.
- **[P2] Màn hướng dẫn đổi thanh tiêu đề thành "Directions"**
  - Các câu khác đều ghi "Question N of 11". Nên giữ "TOEIC Speaking" (hoặc số câu sắp tới) cho liền mạch.
  - Lệnh: `clarify`.
- **[P3] Logo và trang Facebook của kênh hiện suốt bài thi**
  - Đây là nội dung của video. Có thể che bằng cách tương tự "che đồng hồ" đã có (`timer_mask`), nếu bạn
    muốn.

### Phần đang làm tốt
- Ô đồng hồ phủ lên đúng chỗ đồng hồ của video, khít cả viền và cỡ chữ. Đồng hồ luôn đếm theo giờ chuẩn ETS,
  kể cả lúc app đếm bù.
- RESPONSE TIME có chấm đỏ nhấp nháy; khi máy bật "giảm chuyển động", chấm đứng yên chứ không mất.
- Đề video câu 8–10 không hiện chữ câu hỏi, đúng như đề thật.

### Thứ tự đề xuất
1. [P1] `distill`: bỏ chữ tiếng Việt và nút lúc thi, gom vào Esc và nút Thoát.
2. [P1] `adapt`: đề video chiếm trọn màn, chỉ còn một thanh tiêu đề.
3. [P1] `harden`: báo lỗi khi mic bị chặn.
4. [P2] `layout`: một khung đề chung cho cả đề soạn sẵn và đề video.
5. [P2] `clarify`: giữ thanh tiêu đề thống nhất ở màn hướng dẫn.
6. `polish`: rà lại lần cuối.

## 5. Thứ tự làm (mỗi bước chạy test, cập nhật README/CHANGELOG)

| Bước | Việc | Ghi chú |
|---|---|---|
| F1 | Áp mốc mới cho 3 đề đã nhập (có sao lưu file mốc cũ) | đã làm 2/12 |
| F2 | Màn thi: các mục P1 ở trên | đã làm 2/12 |
| F3 | Cắt ảnh tự động C1–C3 | đã làm 2/12 |
| F4 | Âm lượng V1–V3 | đã làm 2/12; V4 để sau |
| F5 | Khung đề chung (P2) | đã làm 2/12 |
| F6 | Bộ cài 0.5.2 và chạy thử bộ cài | |

## 6. Cần bạn quyết

- **A.** ~~Áp mốc bắt đầu mới cho 3 đề đã nhập?~~ Bạn đồng ý; đã làm 2/12.
- **B.** Hai bản Mock Test 5 nhập hôm nay chỉ có 360p, và bản 3 chưa có ảnh câu 3, 4, 8. Nên xóa hai bản này
  rồi tải lại một lần ở chế độ Nét?
- **C.** ~~Duyệt các bước F2–F5 như trên, hay đổi thứ tự hoặc bỏ bước nào?~~ Bạn duyệt; đã làm 2/12.
