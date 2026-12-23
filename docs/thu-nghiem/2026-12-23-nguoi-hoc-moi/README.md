# Kịch bản kiểm thử "người học mới tải Nhịp về", 23/12/2026

43 kịch bản cho ba mảng: Ghi chép; Chép chính tả & shadowing; Luyện đề (Nghe & đọc, Nói & Viết). Dùng lại được cho các đợt sau.

- Vì sao làm, phạm vi, thang mức lỗi: `thiet-ke.md`. Cách chạy: `ke-hoach-chay.md`. Kết quả đợt 23/12: `ket-qua.md`. Phần cần máy thật: `tu-thu-tren-may.md`.
- Không nạp vào ứng dụng, không vào gói tải về, không thuộc `npm run check`.
- Lượt quét mọi nút chạy bằng `tools/nut-bam-e2e.py`; bảng dưới đây là phần cần người (hoặc agent) phán đoán.

## Vai

| Vai | Hoàn cảnh | Bắt đầu với |
| --- | --- | --- |
| **Lan** | Mới học, nghe yếu (~300), lần đầu mở Nhịp, không rành máy | Máy trống |
| **Long** | Đã dùng 3 tháng, hay mở hai cửa sổ, hay bỏ dở | 60 buổi, 300 ghi chú, 1.500 từ, 40 bài chép, 20 đề |
| **Hùng** | Thi sau 5 ngày, làm trọn đề có bấm giờ | Máy trống, rồi năm buổi mẫu |
| **Khoa** | Chỉ dùng bàn phím và trình đọc màn hình | Năm buổi mẫu |
| **Mai** | 15 phút mỗi ngày, hay bị gọi giữa chừng | Năm buổi mẫu |
| **Minh** | Laptop yếu, mạng chập chờn, micro hay bị chặn | Máy trống, bộ máy Nói & Viết chưa cài hoặc chưa tải mô hình |

## Đúng hay sai dựa vào đâu

Không lấy mã làm chuẩn. Cột "Nguồn": **HD** là `huong-dan.html`; **TL** là tài liệu trong `docs/agent/`; **ETS** là cấu trúc đề; **ĐA** là đáp án soạn sẵn;
**CS** là điều một người dùng phần mềm bình thường mong đợi. Kết quả mỗi kịch bản: *Đạt*, *Lỗi*, *Chưa chạy (lý do)*.

## Ghi chép

| Mã | Vai | Bước | Mong đợi | Nguồn |
| --- | --- | --- | --- | --- |
| G1 | Lan | Mở Nhịp → tự tìm Ghi chép → tạo ghi chú đầu tiên, viết 3 dòng → tải lại trang | Trang trống chỉ rõ bước tiếp theo; tìm thấy ghi chú, chữ nguyên vẹn dù chưa bấm Lưu thì phải được báo | CS, HD |
| G2 | Lan | Tạo buổi học → tab Ghi chú → gõ cột gợi ý, cột chính → Xem trước → về sửa → đổi kiểu giấy | Không mất chữ; hai cột cao bằng nhau; chữ nằm trên dòng kẻ | HD, CHANGELOG 2.7.1 |
| G3 | Long | Danh sách 300 ghi chú: lọc Part, chủ đề, thẻ; tìm "dao ngu" không dấu; đổi sắp xếp | Số kết quả đúng với đếm từ dữ liệu; gõ tìm phản hồi dưới 0,3 giây | HD |
| G4 | Long | Đang viết dở → bấm ghi chú khác; → bấm mục điều hướng; → nút Quay lại; → tải lại; → Nhịp bị tắt (M2) rồi mở lại | Chữ được giữ hoặc được hỏi trước khi bỏ | CS |
| G5 | Long | Mở cùng một ghi chú ở hai cửa sổ; sửa A, lưu; sửa B, lưu | Không âm thầm mất bản của A | CS |
| G6 | Lan | Thêm ảnh: chọn tệp, Ctrl V, kéo thả; ảnh 36 triệu điểm ảnh; tệp `.png` giả | Ảnh còn sau tải lại, xem được ở chế độ Đọc; tệp sai báo lỗi dễ hiểu | HD, CS |
| G7 | Long | Sơ đồ: chọn mẫu, gõ mã sai, nhập tệp `.mmd`, sửa khối thứ hai, xoá, phóng to; đổi Mã ↔ Nhánh nhanh | Mã sai có lời chỉ dẫn và không chèn hỏng; sửa đúng khối đã chọn; đổi tab không mất nhánh | HD, CHANGELOG 2.7.2 |
| G8 | Long | Tích checklist ở chế độ Đọc; "Lưu chữ đang chọn thành thẻ"; ghim; xoá ghi chú | Tích xong tải lại vẫn còn; thẻ có trong sổ từ; xoá có hỏi hoặc hoàn tác | HD, CS |

## Chép chính tả và shadowing

| Mã | Vai | Bước | Mong đợi | Nguồn |
| --- | --- | --- | --- | --- |
| C1 | Lan | Tạo bài từ `hoi-thoai-van-phong.wav` không phụ đề → tách lời trên máy → sửa một câu → tạo → chép | Có tiến độ; lời tách gần đúng 6 câu; tạo xong chép được ngay | HD, ĐA |
| C2 | Lan | Kèm phụ đề đúng; phụ đề trống; tệp chữ không có mốc; mốc lệch 3 giây; sai mã chữ | Tệp hỏng báo rõ sai gì, sửa thế nào; lệch mốc sửa được một lần cho cả bài | HD, TL |
| C3 | Lan | Gõ từng câu theo bảng thử: thiếu dấu câu, chữ thường, `dont`, `its`/`it's`, `25`/`twenty-five`, `3:30 pm`, `$12.50`, `Dr`, sai một chữ cái, thừa từ, thiếu từ | Chấm theo từ đúng như HD mô tả (đạt từ 95%); sai được tô đúng chỗ | HD, TL, ĐA |
| C4 | Long | Bỏ dở ở câu 3 → mở lại; làm câu đến hạn; "Làm lại N câu sai"; "Ghi vào sổ lỗi sai" hai lần | Tiếp đúng câu; câu 80–95% hẹn 3 ngày, dưới 80% hẹn hôm sau; không ghi trùng lỗi | HD |
| C5 | Long | Đánh dấu câu: Phát từ đầu, Space mỗi câu, Backspace, mũi tên, Lưu mốc, Bỏ mốc đã sửa | Mốc mới dùng khi nghe; bỏ mốc trả về bản gốc | HD |
| C6 | Lan | "Từ YouTube": địa chỉ sai, địa chỉ đúng, xin phép, dán "Show transcript"; mở bài khi video không phát | Lời báo rõ; vẫn có lối làm tiếp | HD |
| B1 | Lan | Từ trang chủ, tự tìm chỗ luyện shadowing (không ai chỉ); thử cả ô tìm kiếm với "shadowing", "đọc theo", "nói theo" | Tìm được; ghi số lần bấm và chỗ lạc | CS |
| B2 | Lan | Đọc theo: Nghe câu → Ghi âm → Dừng → Nghe bản ghi → ghi lại; làm lại với micro bị chặn, không có micro | Nghe lại được bản ghi có tiếng; lỗi micro có lời chỉ cách sửa | HD, CS |
| B3 | Lan | Đang ghi thì rời trang; đang ghi câu 1 bấm ghi câu 2; đang ghi bấm Nghe câu | Micro tắt; bản ghi không lẫn câu, không thu tiếng loa | CS |
| B4 | Lan | So mục Đọc theo với cách luyện shadowing thông thường (nói chồng lên bản gốc, lặp câu, đổi tốc độ, so sóng âm, lưu tiến bộ) | Khoảng trống ghi thành *Đề xuất* | CS |

## Nghe & đọc

| Mã | Vai | Bước | Mong đợi | Nguồn |
| --- | --- | --- | --- | --- |
| N1 | Hùng | Máy trống: từ trang chủ tìm cách làm một đề ngay | Biết lấy đề ở đâu hoặc có đề mẫu; không gặp ngõ cụt | CS |
| N2 | Hùng | Bài Part 5 (8 câu), Part 6, Part 7: làm sai có chủ đích → kết quả → Sổ lỗi sai → Ôn xoáy → "Làm lại N câu sai" | Số câu đúng khớp khoá; đúng số lỗi vào sổ; làm đúng thì trạng thái đổi như HD | ĐA, HD |
| N3 | Hùng | Bài nghe: phát, 0,75×, 1,15×, Đặt A, Đặt B, Lặp; tệp nghe bị mất | Phát lặp đúng đoạn; tệp mất báo rõ | HD |
| N4 | Hùng | Đề mẫu 10 câu ở Thi thật và Luyện; đề Reading 100 câu (tạo ở N5): nộp thiếu câu; để hết giờ | Số câu đúng khớp đếm tay; hết giờ tự nộp, giữ đáp án; điểm ước tính ghi là ước tính | ĐA, HD |
| N5 | Hùng | Tạo đề từ `de-reading-100.pdf` + `khoa-reading-100.txt`; bốn băng `part1–4.wav`; khoá thiếu 5 câu; khoá có chữ E; xuất gói đề rồi nhập lại | Thiếu gì báo nấy trước khi tạo; đề tạo xong làm được ngay | HD, TL |
| N6 | Hùng | Đang thi: đóng tab 1 phút rồi mở lại; Nhịp bị tắt (M2) | Đúng câu, còn đáp án; giờ còn lại đúng như HD nói | HD |
| N7 | Hùng | Luyện theo Part từ trang Đề & sách | Tìm được trong 3 lần bấm; chấm riêng Part đó | HD |
| N8 | Khoa | Chỉ bàn phím: trọn một bài 8 câu và đề 10 câu, tới Sổ lỗi sai | Tới được mọi nút; tiêu điểm luôn thấy, không kẹt, không rơi về đầu trang; trạng thái câu, giờ, kết quả có tên đọc được | HD (Phím tắt), WCAG 2.2 |
| N9 | Hùng | Bôi đen từ trong bài → tạo thẻ; nút tra Merriam-Webster; làm lại khi mất Internet (M1) và mạng chậm (M3) | Đúng từ, đúng địa chỉ; mất mạng có lời báo | HD |

## Nói & Viết

| Mã | Vai | Bước | Mong đợi | Nguồn |
| --- | --- | --- | --- | --- |
| S1 | Minh | Mở Nói & Viết khi chưa cài bộ máy; khi bộ máy đang khởi động; khi bộ máy lỗi | Nói rõ cần làm gì, đúng hệ điều hành; không để chờ im lặng | CS |
| S2 | Mai | Làm trọn đề Nói mẫu 11 câu | Chuẩn bị/nói: Q1–2 45/45, Q3–4 45/30, Q5–7 3/15-15-30, Q8–10 45 giây đọc rồi 3/15-15-30, Q11 45/60; đủ 11 bản ghi | ETS |
| S3 | Minh | Micro bị chặn; không có micro; mất giữa chừng | Lời báo chỉ cách sửa; không treo "Đang thu âm" | CS |
| S4 | Mai | Đóng tab ở câu 5, mở lại; Nhịp bị tắt khi đang nói | Bản ghi đã có không mất; biết làm tiếp thế nào | CS |
| S5 | Mai | Nộp bản ghi tốt, im lặng, ồn, quá ngắn; chờ phân tích | Bản tốt: lời chép gần đúng; ba bản kia: nói không đủ bằng chứng, không khen, không bịa lời | TL |
| S6 | Mai | Xem lại: nghe bản ghi, bấm từng từ, tua, "Luyện lại câu yếu", tự rà rubric | Nghe đúng chỗ; tự rà được lưu sau tải lại | HD |
| S7 | Minh | Tải giọng đọc Kokoro: xem tiến độ, huỷ, đứt mạng giữa chừng (M3), tải lại; lần phân tích đầu khi chưa có Whisper | Có dung lượng, tiến độ; tải dở không bị coi là xong; mất mạng nói đúng nguyên nhân | HD, CS |
| S8 | Mai | Đề Nói từ `video-de-noi.mp4`: nhập → đánh mốc → làm thử; tệp không phải video | Từng bước rõ; tệp sai báo lỗi | HD |
| V1 | Mai | Làm trọn đề Viết 8 câu | Q1–5 chung 8 phút, Q6–7 mỗi câu 10 phút, Q8 30 phút; đếm từ đúng; lưu nháp | ETS, HD |
| V2 | Mai | Đang viết bài luận: đóng tab; tắt Nhịp rồi mở lại (M2) | Chữ còn nguyên, làm tiếp được | HD, CS |
| V3 | Mai | Chế độ Thi thật: Ctrl C/V/Z, thanh Copy/Cut/Paste/Undo/Redo | Chặn đúng phím đã nói; thanh công cụ dùng được | HD |
| V4 | Mai | Thêm đề từ `de-viet-tu-soan.docx`, `de-viet-kieu-viet-nam.docx`, 5 ảnh, tệp hỏng; sửa đề rồi làm | Nhận đủ 8 câu; thiếu gì báo nấy | HD |
| V5 | Mai, Minh | "Chấm tự động" một bài Nói, một bài Viết; và khi không có Claude | Điểm có dẫn chứng từ bài làm; không có Claude thì chỉ sang tự rà rubric | TL |

## Mạng

| Mã | Tình huống | Cách giả lập | Áp cho |
| --- | --- | --- | --- |
| M1 | Mất Internet, Nhịp vẫn chạy | Chặn mọi địa chỉ ngoài 127.0.0.1 ở trình duyệt, máy chủ, bộ máy | Lượt quét nút; C1, C6, N9, S7 |
| M2 | Nhịp bị tắt khi đang dùng | Tắt máy chủ rồi mở lại cùng cổng, cùng dữ liệu | G4, C4, N6, S4, V2 |
| M3 | Mạng chậm, chập chờn | Trễ mỗi yêu cầu; ngắt giữa lúc tải | S7, N9, C1 |
