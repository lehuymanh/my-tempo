# Kế hoạch thiết kế lại giao diện: tự động trước, sửa nhanh sau

Trạng thái: **đã duyệt theo đề xuất A–F** (26/11/2026). R1–R5 xong (26/11/2026).

## 1. Mục tiêu

Bạn muốn gần như mọi việc tự chạy; khi xem lại thấy chưa ổn thì sửa được ngay, dễ hiểu và nhanh.
Ba nguyên tắc cho mọi màn hình:

1. **Tự chạy, báo rõ:** việc máy làm được thì làm ngay, không cần bấm; luôn nói đang làm gì, còn bao lâu,
   kết quả ra sao (đủ / cần xem / thiếu).
2. **Sửa tại chỗ, không học phím:** mỗi chỗ cần sửa có nút chữ rõ ràng ngay bên cạnh (Đặt ở đây, Sớm hơn
   0,5 s, Nghe thử). Phím tắt vẫn còn nhưng là đường tắt, không bắt buộc.
3. **Không sợ bấm nhầm:** tự lưu và có **Hoàn tác** thay cho hộp "Bạn có chắc?" (trừ việc xóa hẳn).

## 2. Hiện trạng (đã xem ngày 26/11)

| Màn hình | Vấn đề chính |
|---|---|
| Trang chủ | Mỗi đề có 1–3 nút ngang hàng; đề video mới hiện tên file thô (MOCK TEST 5); thẻ Thêm video, Chấm bằng Claude nằm cuối trang dài; chưa có "việc nên làm tiếp". |
| Đánh dấu mốc | Thẻ phím tắt chiếm chỗ lớn nhất; trình chỉnh từng câu nằm tận cuối trang; bảng tách đề bị bóp còn một cột chữ; phải bấm Lưu (quên là mất); tiêu đề là tên file; chưa thấy cả 11 câu trên trục thời gian. |
| Thêm video | Chạy nền đã tự động (vừa làm), nhưng "Tách đề" vẫn phải bấm riêng ở màn hình khác. |
| Xem lại bài | Mỗi câu một khối dài; nhận xét của Claude, chỉ số, transcript xếp chồng; chưa có "câu nào cần luyện nhất". |
| Kiểm tra mic | Ba bước tay; làm lại mỗi lần thi. |

## 3. Hướng thiết kế (tra bằng skill ui-ux-pro-max, đã lọc cho hợp app)

> Đã được thay bằng [DESIGN.md](../../DESIGN.md) (giao diện theo GOV.UK, 04/12/2026). Phần dưới giữ để tra lịch sử.

- **Phong cách:** tối giản kiểu Swiss: nền sáng, nhiều khoảng trắng, chữ rõ, lưới đều. Hợp công cụ luyện
  tập dùng lâu; rủi ro truy cập thấp. Bỏ gợi ý landing page/testimonial và font trẻ em của công cụ (không hợp).
- **Màu (token CSS, không viết mã màu rải rác):** chàm `#4F46E5` cho hành động chính; xanh lá `#16A34A`
  cho "đã xong / sẵn sàng"; hổ phách cho "cần xem"; đỏ `#DC2626` cho lỗi, ghi âm. Chữ đạt tương phản 4.5:1.
  Trạng thái luôn có chữ + biểu tượng, không chỉ dựa vào màu.
- **Chữ:** giữ font hệ thống (Segoe UI trên Windows hiển thị tiếng Việt tốt, không phải tải). Cỡ thân 16 px,
  dòng 1.5; số liệu dùng chữ số đều (tabular).
- **Biểu tượng:** SVG nội tuyến (bộ Lucide, giấy phép ISC), không dùng emoji làm biểu tượng.
- **Chuyển động:** nhẹ, 150–250 ms, tôn trọng `prefers-reduced-motion`.
- **Thao tác:** vùng bấm tối thiểu 44×44 px, vòng focus rõ, dùng được hoàn toàn bằng bàn phím.

## 4. Thiết kế từng phần

### 4.1 Khung chung
- Thanh trên cùng: **Luyện thi · Đề thi · Bài đã làm · Cài đặt** (Cài đặt gồm kiểm tra mic, độ ổn định
  ghi âm, kết nối Claude). Trang hiện tại được đánh dấu.
- Thông báo nhỏ góc dưới (toast) cho việc vừa xong, có nút **Hoàn tác** khi đảo ngược được.
- Bộ nút thống nhất: chính (đặc), phụ (viền), nhẹ (chữ); tối đa **một** nút chính trên mỗi khối.

### 4.2 Trang chủ = "việc tiếp theo"
- Khối đầu: **Thi tiếp** (đề chưa làm gần nhất, một nút lớn) và **Bài vừa làm** (điểm, trạng thái chấm,
  nút Xem lại).
- Ô **Thêm đề video** gộp làm một: kéo thả file **hoặc dán link YouTube** vào cùng một ô; app tự nhận.
- Danh sách đề dạng thẻ: tên đẹp (lấy từ tiêu đề video, không phải tên file), chip trạng thái (Sẵn sàng /
  Đang xử lý 60% / Cần xem 2 câu), **một** nút chính theo trạng thái (Làm bài hoặc Xem & sửa); việc
  khác vào menu "⋯" (Xem thử, Đổi tên, Xóa với Hoàn tác).

### 4.3 Thêm video: chạy hết một mạch
Một thanh tiến trình nhiều bước, chạy liền không cần bấm:
**Tải lên → Kiểm tra video → Đánh dấu mốc (vài giây) → Tách đề (ảnh câu 3–4, 8; chữ câu hỏi, trả lời mẫu
bằng Whisper; vài phút) → Sẵn sàng.**
- Đánh dấu xong là thi được ngay; tách đề tiếp tục chạy nền (chỉ ảnh hưởng chấm nội dung, không chặn thi).
- Kết quả là **bảng 11 ô** (mỗi câu một ô): xanh = ổn, vàng = nên xem (kèm lý do ngắn: "thiếu tiếng bíp",
  "đồng hồ video 30 s, app bù 15 s"), đỏ = thiếu mốc. Bấm một ô là mở đúng câu đó để sửa.

### 4.4 "Xem & sửa đề" (thay màn hình Đánh dấu mốc)
Bố cục hai cột trên màn rộng, một cột trên màn hẹp:
- **Trái:** video lớn; ngay dưới là **trục thời gian 11 câu**: mỗi câu là một dải màu (đề / chuẩn bị / trả
  lời mẫu / giáo viên chữa), kéo hai đầu dải để chỉnh; bấm vào trục để tua.
- **Phải:** danh sách 11 câu dạng tab dọc có chấm trạng thái; câu đang chọn hiện:
  - **Nghe thử câu này** (phát đúng phần sẽ phát khi thi, rồi giả lập chuẩn bị);
  - mốc Bắt đầu / Kết thúc, mỗi mốc có **Đặt ở đây** (theo vị trí đang phát), **−0,5 s / +0,5 s**;
  - dòng giải thích thời gian: "Video có 30 s chuẩn bị, app bù 15 s";
  - chữ đề, ảnh (có nút **Chụp lại khung này**), trả lời mẫu — các ô do máy điền có nhãn "máy điền, hãy
    kiểm tra" và nút **Tách lại câu này**.
- **Tự lưu** mỗi lần sửa (chỉ khi hợp lệ; lỗi hiện ngay cạnh mốc sai), có **Hoàn tác / Làm lại**
  (Ctrl+Z / Ctrl+Y). Bỏ nút "Lưu file mốc".
- Phím tắt gom vào nút **?** (bảng nhỏ bật/tắt). "Che đồng hồ", "thời gian tùy chỉnh", "xuất gói đề" vào
  mục **Nâng cao** đóng sẵn.

### 4.5 Thi: mô phỏng màn hình thi thật (bạn chốt 26/11)
Đúng kết cấu đề ETS (SPEC §3, `timings.py`: câu 11 chuẩn bị **45 s**, video ngắn hơn thì app đếm bù).
Bố cục lấy theo màn hình thi trên máy của ETS mà các đề mô phỏng (như Mock Test 4) đang chép lại; không
dùng logo, tên thương hiệu hay màu riêng của ETS hoặc của thầy/cô làm video.

- **Toàn màn hình, chữ tiếng Anh như đề thật:** một thanh đầu ghi **Question 3 of 11**; giữa là nội dung đề
  trên nền trắng; dưới cùng chính giữa là ô đồng hồ **PREPARATION TIME / RESPONSE TIME 00:00:45**. Không
  có menu, nút hay chữ tiếng Việt chen vào trong lúc thi (chỉ một nút nhỏ "Thoát" ở góc, hỏi lại trước khi
  thoát).
- **Màn hướng dẫn trước mỗi phần** (1–2, 3–4, 5–7, 8–10, 11): tiêu đề "Questions 1-2: Read a Text Aloud",
  đoạn **Directions** nêu đúng thời gian chuẩn bị / trả lời; đọc bằng giọng máy tiếng Anh (như giọng hướng
  dẫn của đề thật) rồi tự sang câu, không cần bấm.
- **Từng dạng câu như đề thật:**
  - 1–2: hiện đoạn văn; chuẩn bị 45 s, bíp, trả lời 45 s.
  - 3–4: hiện tranh; chuẩn bị 45 s, trả lời 30 s.
  - 5–7: hiện tình huống (đọc to), rồi từng câu hỏi hiện trên màn và được đọc; 3 s, bíp, 15/15/30 s.
  - 8–10: hiện tài liệu, đọc 45 s; câu hỏi **chỉ nghe, không hiện chữ**; câu 10 nghe hai lần; tài liệu
    vẫn hiện suốt 3 câu.
  - 11: hiện câu hỏi và đọc; chuẩn bị 45 s, trả lời 60 s.
- **Tiếng bíp** trước mỗi lần trả lời; đồng hồ chuyển sang RESPONSE TIME; mic chỉ bật lúc trả lời (dấu
  chấm đỏ nhỏ cạnh đồng hồ để biết đang ghi).
- **Đề video:** video chiếm trọn khung; khi video hết đồng hồ mà app còn phải đếm bù (ví dụ câu 11: video
  30 s, chuẩn 45 s), app phủ ô đồng hồ cùng kiểu lên đúng chỗ đồng hồ của video, để nhìn liền mạch như
  một bài thi.
- **Trước khi thi** (màn bắt đầu, có chữ tiếng Việt): kiểm tra mic tự động 3 giây; đạt thì nút **Bắt đầu
  thi** sáng; nhớ kết quả trong ngày. Hết bài: màn "End of the test" rồi tự sang trang xem lại.
- Giữ nguyên cách ghi âm, khoảng ân hạn, làm lại khi bản ghi hỏng (đã có test thời gian thật).

### 4.6 Xem lại bài
- Đầu trang: điểm (khi Claude đã chấm), **3 việc nên luyện nhất**, nút **Chấm bằng Claude** (hướng dẫn
  một dòng nếu chưa kết nối).
- Danh sách 11 câu gọn: mỗi dòng gồm điểm, 1–2 chip vấn đề, nút nghe. Bấm để mở chi tiết (transcript có từ
  tô vàng, nhận xét, bài mẫu, trả lời mẫu của video).
- Trình phát cố định ở cuối màn khi đang nghe.

## 5. Phạm vi kỹ thuật

- Vẫn HTML/CSS/JS thuần như hiện nay (không thêm framework, không bước build). Gom CSS về hệ token
  (`--color-*`, `--space-*`, `--radius-*`), tách thành phần dùng chung trong `ui.js` (toast + hoàn tác,
  stepper, thẻ trạng thái 11 câu, menu ⋯, hộp trợ giúp).
- Server: thêm bước **tách đề tự chạy** sau khi đánh dấu xong (dùng lại job tách đề có sẵn); API "tách lại
  một câu"; lưu nháp tự động dùng lại `PUT /api/exam/timing`. Không đổi định dạng file mốc.
- Lucide (ISC) chỉ chép các SVG cần dùng vào một file; ghi vào LICENSES.

## 6. Các bước (mỗi bước chạy test, cập nhật README/CHANGELOG, commit riêng)

| Bước | Nội dung | Kiểm chứng |
|---|---|---|
| R1 | Token CSS, nút, toast + hoàn tác, thanh điều hướng, biểu tượng | e2e cũ vẫn qua; tương phản ≥ 4.5:1 |
| R2 | Màn thi mô phỏng đề thật (§4.5): khung Question N of 11, màn hướng dẫn từng phần, ô đồng hồ, đề video có ô đồng hồ bù, kiểm tra mic tự động | e2e: thứ tự pha và thời gian mỗi câu đúng bảng ETS; câu 8–10 không hiện chữ câu hỏi; ô đồng hồ bù đúng 15 s ở câu 11 video |
| R3 | Trang chủ mới + ô thêm video gộp + tách đề tự chạy + bảng 11 ô | e2e: thêm video → bảng 11 ô → Thi ngay |
| R4 | "Xem & sửa đề": trục thời gian, Đặt ở đây, ±0,5 s, Nghe thử câu, tự lưu + hoàn tác | e2e: sửa mốc bằng nút, hoàn tác, tải lại vẫn còn |
| R5 | Xem lại bài gọn; rà soát truy cập (bàn phím, focus, màn 375 px), ảnh chụp trước/sau | e2e review; danh sách kiểm tra của skill |

Cập nhật 26/11: menu "⋯" đã làm (Xem thử, Đổi tên, Xóa đề vào thùng rác `exams/.trash/` với Hoàn tác
thật trên server, dọn sau 7 ngày). Ghi chú R3 cũ: menu "⋯" với Đổi tên / Xóa đề chưa làm vì cần API mới (xóa đề là xóa video của bạn,
nên phải có Hoàn tác thật trên server); mỗi đề hiện dùng nút Làm bài, Xem & sửa đề, Xem thử. Tên đề video
mới vẫn lấy theo tiêu đề video lúc thêm (không đổi).

Ghi chú R5 (26/11): rà soát bằng script Playwright (chỉ đọc) trên 8 trang ở 375 px và 1280 px: vùng bấm
≥ 44 px, có tên cho mọi nút, viền focus, không tràn ngang; thêm liên kết "Tới nội dung chính" và
`lang="en"` cho phần đề tiếng Anh. Kéo trên trục thời gian phóng to vẫn chưa thử bằng tay.

## 7. Tiêu chí nghiệm thu

1. Thêm một video có tiếng bíp: từ lúc thả file đến lúc bấm **Thi ngay** không cần bấm thêm nút nào.
2. Sửa một mốc lệch: chọn câu → Nghe thử → bấm Đặt ở đây hoặc ±0,5 s; không cần nhớ phím; không có nút Lưu;
   Ctrl+Z hoàn tác được.
3. Mỗi màn hình có đúng một hành động chính dễ thấy; trạng thái luôn có chữ + biểu tượng.
4. Dùng được toàn bộ bằng bàn phím; vùng bấm ≥ 44 px; tương phản ≥ 4.5:1; không cuộn ngang ở 375 px.
5. Toàn bộ test (kể cả e2e) qua.
6. Màn thi trông và chạy như đề thật: Question N of 11, màn Directions mỗi phần, ô PREPARATION /
   RESPONSE TIME; thời gian đúng bảng ETS (câu 11: 45 s chuẩn bị, 60 s trả lời); trong lúc thi không cần
   bấm gì.

## 8. Cần bạn quyết

- **A.** Tách đề (Whisper, vài phút) tự chạy sau khi thêm video? Đề xuất: **có**, chạy nền, không chặn thi.
- **B.** Màn sửa đề **tự lưu + Hoàn tác** thay nút Lưu? Đề xuất: **có**.
- **C.** Biểu tượng Lucide (ISC, chép SVG vào app)? Đề xuất: **có**.
- **D.** Chế độ tối: làm cùng đợt này hay để sau? Đề xuất: **để sau** (token đã sẵn nên thêm dễ).
- **E.** Thứ tự: R1 → R2 (màn thi) → R3 → R4 → R5, mỗi bước một commit. Đồng ý?
- **F.** Màn hướng dẫn đọc bằng giọng máy tiếng Anh có sẵn của Windows (như giọng hướng dẫn đề thật)?
  Đề xuất: **có**; nếu máy không có giọng tiếng Anh thì chỉ hiện chữ trong thời gian tương đương.
- Đã chốt (26/11): theo đúng kết cấu ETS; câu 11 chuẩn bị 45 s; màn thi mô phỏng đề thật.
