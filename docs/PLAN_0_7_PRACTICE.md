# Kế hoạch 0.7.0: luyện câu lẻ, luyện nối nhiều đề, cân lại giao diện

Trạng thái: đã duyệt theo đề xuất (05/12/2026). P1–P5 xong (05/12/2026). Lệch so với kế hoạch: lối tắt "Luyện câu này" nằm ở trang Chọn câu luyện
("Luyện ngay" cạnh mỗi câu) thay vì trong "Xem 11 câu" ở trang chủ; Cài đặt giữ khung 960 px như thanh
đầu trang, cho chữ phủ hết thẻ.

Yêu cầu: "Giao diện chưa cân đối, ngoài ra tôi muốn cho phép luyện một câu riêng biệt trong 1 đề, cần linh
hoạt phần này hoặc cho phép luyện nhiều cụm câu nhiều đề liên tiếp, tinh chỉnh và hoàn thiện giao diện,
commit, merge và nâng lên 0.7.0 rồi đóng gói lại nhé".

## 1. Hiện trạng

- Một bài làm (session) luôn gắn với **một đề** và có đủ câu của đề: 11 câu Speaking hoặc 8 câu Writing.
  `SessionStore.create` chép cả đề vào `exam.json` và tạo đủ dòng `items`.
- Màn thi (`exam-runner.js`, `video-runner.js`, `writing-runner.js`) chạy từ câu đầu đến câu cuối. Trước mỗi
  phần có màn Directions.
- Chấm: `submit_*_summary` đòi chấm **đủ** 11 (hoặc 8) câu, rồi app mới tính khoảng 0–200.
- Nhiều chỗ ghi cứng "11 câu" / "8 câu": trang chủ (`Đang làm x/11`), trang Xem lại, `report.py`, MCP.

## 2. Giao diện chưa cân đối (chụp ở 1280 px, bản cài 0.6.0 mới)

| Trang | Chỗ lệch | Sửa |
|---|---|---|
| Trang chủ | Ô "Thi tiếp" (viền xanh dày, nút xanh lá) nặng hơn hẳn ô "Bài vừa làm" (nền xám); tiêu đề và nút hai ô không cùng hàng. | Hai ô cùng khung, cùng cỡ tiêu đề, nút cùng đáy; chỉ ô "Thi tiếp" có viền trái màu nhấn. |
| Trang chủ | Danh sách đề: hàng nào thiếu nút "Xem & sửa đề" thì nút "Làm bài" nhảy sang cột phải, các cột nút lệch nhau. | Cột nút cố định: Làm bài · Luyện câu · Xem & sửa đề · ⋯, ô trống vẫn giữ chỗ. |
| Trang chủ | "Bài vừa làm" và khối "Bài đã làm" lặp lại cùng một bài. | Trang chủ chỉ giữ 3 bài gần nhất, có link "Xem tất cả". |
| Trang chủ | "Thêm đề mới": hai khung cao lệch nhau; ô YouTube của video nằm trong vùng kéo thả, của Writing lại nằm ngoài; nhãn "Thêm đề mới" là chữ xám nhỏ, yếu hơn tiêu đề các khối. | Hai khung cùng cấu trúc (vùng kéo thả, rồi ô link, rồi ghi chú), cao bằng nhau; nhãn mục thành tiêu đề cùng cấp. |
| Cài đặt | Chữ mô tả hẹp khoảng 600 px trong khung rộng 900 px, bên phải trống; cột đường dẫn ở bảng "Dữ liệu" bị ngắt dòng giữa tên thư mục. | Đặt một bề rộng đọc chung cho cả trang; đường dẫn ngắt ở dấu `\`, cột nút canh thẳng. |
| Xem lại | Khối "Chưa chấm điểm" hai cột cao lệch; nhãn câu và nhãn điểm không cùng đường cơ sở. | Hai cột cao bằng nhau, nút cùng đáy; canh lại hàng câu. |

Mọi chỗ sửa dùng token trong `DESIGN.md` và `app.css`. Màn thi không đổi. Chụp lại trước và sau, so bằng
cách so ảnh màn thi đã có.

## 3. Luyện câu lẻ và luyện nối nhiều đề

### Cách dùng

- Ở mỗi đề trên trang chủ có thêm nút **Luyện câu**. Bấm vào mở trang **Chọn câu luyện**
  (`practice.html`):
  - Bên trái: các đề, mỗi đề liệt kê câu theo phần (Speaking: Đọc to 1–2, Tả tranh 3–4, Trả lời 5–7,
    Thông tin 8–10, Quan điểm 11; Writing: Viết câu 1–5, Email 6–7, Luận 8). Có ô chọn từng câu và nút
    "chọn cả phần".
  - Bên phải: **Danh sách luyện**, theo đúng thứ tự sẽ thi. Có nút lên/xuống, nút bỏ, và tổng thời gian dự kiến.
  - Có thể chọn câu ở nhiều đề, ví dụ câu 11 của đề A rồi câu 11 của đề B.
  - Nút "Bắt đầu luyện".
- Lối tắt: trong "Xem 11 câu" ở trang chủ, mỗi câu có link "Luyện câu này", bấm là thi ngay một câu đó.

### Cách chạy (đề xuất)

- **Mỗi đề là một bài làm riêng**: danh sách gồm nhiều đề thì app chia thành nhiều bài làm nối tiếp nhau,
  mỗi bài chỉ có các câu đã chọn của đề đó. Không phải đổi cấu trúc dữ liệu: `items` chỉ có câu được chọn,
  `sessions` thêm cột `practice` (0/1). Màn thi chạy xong bài này thì tự mở bài kế tiếp.
- Màn thi chạy đúng các câu đã chọn, vẫn giữ màn Directions trước câu đầu tiên của mỗi phần, đúng thời gian
  ETS của từng câu. Với đề video, app tua video tới mốc của câu đó.
- Trang chủ và trang Xem lại đếm theo số câu của bài (`Đang làm 1/3`), không cứng 11 hay 8 nữa.
- **Chấm:** Claude chấm từng câu như bây giờ. Tổng kết (3 việc nên luyện, kế hoạch) vẫn có. Bài luyện không đủ
  cả đề thì **không hiện khoảng 0–200**, chỉ hiện điểm từng câu theo thang ETS, vì khoảng 0–200 chỉ có nghĩa
  khi có đủ cả đề.
- Lời nhắn chép sang Claude và MCP (`get_session_overview`, `get_writing_test`, `submit_*_summary`) lấy
  danh sách câu từ bài làm, không giả định 11 hay 8 câu.

## 4. Các phase

| Phase | Việc | Kiểm tra |
|---|---|---|
| P1 | Dữ liệu: cột `practice`, tạo bài làm với danh sách câu (`POST /api/sessions` và `/api/writing/sessions` nhận `questions`), bỏ các chỗ ghi cứng 11/8 ở server, MCP, chấm điểm và report. | Test đơn vị và MCP; bài đủ đề vẫn như cũ. |
| P2 | Màn thi chạy câu lẻ: gói đề, video (tua tới mốc), Writing; Directions theo phần; nối sang bài kế tiếp. | e2e: luyện 1 câu, luyện 1 phần, luyện nối 2 đề. |
| P3 | Trang Chọn câu luyện, nút "Luyện câu" và "Luyện câu này" ở trang chủ; trang Xem lại và trang chủ đếm theo bài. | e2e trang chọn câu; bàn phím đi được hết. |
| P4 | Cân lại giao diện theo bảng ở mục 2. | Chụp trước/sau ở cỡ PC và laptop (1920, 1366, 1280 px; không cần điện thoại); `impeccable detect` không còn lỗi P0–P1; ảnh màn thi không đổi. |
| P5 | Nâng 0.7.0 (`pyproject.toml`, `__init__`, CHANGELOG, README), chạy cả bộ test, commit, merge, đóng gói `TOEIC-Speaking-Setup-0.7.0.exe` rồi cài thử. | Cả bộ test qua; bộ cài chạy, trang chủ mở được. |

**Commit và merge:** làm trên nhánh `feat/0.7-practice`, mỗi phase một commit. Xong P5 thì merge vào `main`
và push lên `lehuymanh/TOEIC_GRADER`.

## 5. Cần bạn quyết

1. **Luyện nối nhiều đề:** mỗi đề một bài làm, chạy nối tiếp (đề xuất, ít đổi dữ liệu), hay gộp tất cả vào
   **một** bài làm duy nhất (một trang Xem lại chung, nhưng phải đổi cấu trúc dữ liệu và cách Claude chấm)?
2. **Writing câu 1–5 khi luyện lẻ:** đề thật cho 8 phút chung cho 5 câu. Luyện ít câu hơn thì chia theo tỷ lệ,
   1 phút 36 giây mỗi câu (đề xuất), hay vẫn cho 8 phút?
3. **Màn Directions khi luyện:** giữ như thi thật (đề xuất), hay có nút "Bỏ qua hướng dẫn"?
4. **Khoảng 0–200 cho bài luyện:** không hiện (đề xuất), hay vẫn hiện một ước tính kèm cảnh báo? Hàm quy đổi
   điểm là mục 14.1 của SPEC, nên tôi không tự chọn.
