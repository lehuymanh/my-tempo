# Kiểm thử theo vai người học, 16/12/2026

Bảy vai (persona) người học và các kịch bản đi qua bốn mảng: **Nói (Speaking)**, **Viết (Writing)**, **Từ vựng** và **Luyện đề**,
kể cả **thêm đề** và **thêm sách**. Dùng lại được cho các lần kiểm thử sau: chạy lại từng kịch bản, ghi kết quả vào bảng lỗi.

- Không nạp vào ứng dụng, không nằm trong `npm run check`.
- Dữ liệu thử tự soạn (đề, âm thanh, ảnh, danh sách từ), không chép đề ETS hay sách có bản quyền.
- Kết quả lần chạy này ở `ket-qua.md` cùng thư mục; bảng cài đặt Windows, macOS ở `docs/kiem-thu-cai-dat.md`.

## Mức lỗi

| Mức | Nghĩa |
| --- | --- |
| P0 | Mất dữ liệu, không mở được ứng dụng, không làm tiếp được bài. |
| P1 | Tính năng chính hỏng hoặc sai kết quả (chấm sai, lưu sai), có cách vòng nhưng người học khó tự tìm. |
| P2 | Gây bối rối, phải thử nhiều lần, chữ hướng dẫn sai hoặc thiếu. |
| P3 | Đánh bóng: chữ, khoảng cách, thứ tự. |

## Bảy vai

| Mã | Vai | Máy, hoàn cảnh | Điều họ cần nhất |
| --- | --- | --- | --- |
| V1 | **Lan**, mới học, nghe yếu (TOEIC ~300) | Laptop Windows 11 mượn của gia đình, lần đầu mở Nhịp | Biết bắt đầu từ đâu; nghe mẫu chậm, nghe lại nhiều lần; chữ hướng dẫn tiếng Việt dễ hiểu. |
| V2 | **Hùng**, thi sau 5 ngày | Windows 10, học dồn 3 tiếng mỗi tối | Làm trọn đề có bấm giờ, chấm nhanh, xem lại câu sai, làm lại đúng phần yếu. |
| V3 | **Chị Mai**, đi làm, 15 phút mỗi ngày | MacBook, học giờ nghỉ trưa, hay bị gọi giữa chừng | Mở lên là biết hôm nay làm gì; làm dở thì quay lại đúng chỗ; không mất bài đang viết. |
| V4 | **Thầy Tuấn**, giáo viên thêm đề, thêm sách | Windows, soạn đề từ PDF + tệp nghe, gói đề gửi học sinh | Thêm đề, thêm sách, gói đề cho máy khác mà không cần đọc tài liệu kỹ thuật; báo lỗi rõ khi tệp sai. |
| V5 | **Minh**, laptop Windows yếu | 4 GB RAM, ổ C còn ít chỗ, mạng chập chờn, tên người dùng có dấu | Cài được, mở được, chờ lâu thì biết đang làm gì; không có mạng vẫn học được. |
| V6 | **Vy**, dùng Mac | MacBook Air M1 (và một máy Intel cũ của bạn) | Cài trên macOS, Gatekeeper, quyền micro; phím tắt theo kiểu Mac (⌘). |
| V7 | **Khoa**, chỉ dùng bàn phím và trình đọc màn hình | Windows + NVDA, không dùng chuột | Đi hết bài bằng Tab/Enter/phím số; nghe được giờ còn lại, kết quả chấm; hộp thoại giữ tiêu điểm. |

## Kịch bản

Mỗi kịch bản ghi: vai, các bước, điều mong đợi. Khi chạy, ghi thêm: điều thật sự xảy ra, mức, tệp/dòng mã liên quan,
và chạy bằng cách nào (trình duyệt thật, DOM giả jsdom nối máy chủ thật, gọi API, chỉ đọc mã).

### Nói (Speaking), trang `#/sw`

| Mã | Vai | Bước | Mong đợi |
| --- | --- | --- | --- |
| S1 | V1 | Mở Nhịp lần đầu → Nói & Viết → chọn một đề Speaking mẫu → Làm bài → câu 1–2 (đọc to) → nghe giọng mẫu. | Biết ngay đề nào làm được; có giọng mẫu, hoặc có lời giải thích vì sao chưa có (chưa tải giọng Kokoro) kèm cách tải. |
| S2 | V2 | Làm trọn 11 câu có bấm giờ → nộp → chấm. | Giờ chuẩn bị, giờ nói đúng cấu trúc ETS; nộp xong thấy ngay bài ở "Bài đã làm"; chấm được hoặc biết vì sao chưa chấm. |
| S3 | V3 | Đang câu 5 thì đóng tab (bị gọi) → mở lại hôm sau. | Biết bài làm dở ở đâu, làm tiếp hoặc làm lại; không có phiên rỗng treo "Đang làm". |
| S4 | V1, V5 | Micro bị chặn hoặc không có micro → bấm Bắt đầu. | Báo rõ bằng tiếng Việt, chỉ cách cấp quyền (Windows và macOS), không treo "Đang thu âm". |
| S5 | V4 | Thêm đề video Speaking bằng tệp .mp4 tự quay; thử tệp không phải video, tệp rất lớn. | Báo tiến độ, báo lỗi tệp sai rõ ràng; đề mới hiện trong thư viện với trạng thái cần đánh mốc hay sẵn sàng. |
| S6 | V7 | Làm câu 3 (tả ảnh) chỉ bằng bàn phím, nghe giờ còn lại. | Nút ghi/dừng/tiếp đến được bằng Tab, có nhãn; đồng hồ đọc được (aria-live vừa phải, không đọc mỗi giây). |

### Viết (Writing), trang `#/sw`

| Mã | Vai | Bước | Mong đợi |
| --- | --- | --- | --- |
| W1 | V2 | Làm trọn 8 câu Writing có bấm giờ → nộp → xem lại. | Đồng hồ đúng từng phần; đếm từ; nộp xong xem lại được, chấm được hoặc biết vì sao chưa. |
| W2 | V3 | Đang viết câu 8 (email/essay) thì tải lại trang hoặc đóng tab. | Chữ đã viết còn nguyên; có cảnh báo trước khi rời trang khi chưa lưu. |
| W3 | V4 | Thêm đề Writing từ .docx tự soạn, từ ảnh dán Ctrl V, từ tệp hỏng. | Bản nháp 8 câu; tệp hỏng báo lỗi dễ hiểu; sửa đề được trước khi luyện. |
| W4 | V7 | Viết và nộp chỉ bằng bàn phím. | Tab không kẹt trong ô viết; phím tắt không cướp chữ đang gõ. |

### Từ vựng, trang `#/vocab`, `#/review`, `#/visual-dict`

| Mã | Vai | Bước | Mong đợi |
| --- | --- | --- | --- |
| T1 | V1 | Thêm bộ từ gốc TOEIC (400 từ) → ôn 10 thẻ đầu → nghe phát âm. | Biết bấm gì; nghe được (Kokoro hoặc giọng trình duyệt); lịch ôn hợp lý. |
| T2 | V3 | Mở Ôn tập khi có 80 thẻ đến hạn, chỉ có 15 phút. | Có giới hạn số thẻ mỗi lượt hoặc ước lượng thời gian; dừng giữa chừng không mất tiến độ. |
| T3 | V4 | Nhập nhiều từ bằng CSV tự soạn: có dòng trùng, dòng thiếu nghĩa, chữ có dấu, CSV Excel (UTF-8 BOM, dấu chấm phẩy). | Báo trước khi ghi: bao nhiêu từ mới, trùng, lỗi; không nhập đôi. |
| T4 | V4 | **Thêm sách**: nhập gói sách Từ điển Hình ảnh (.zip) tự dựng; thử gói hỏng, gói thay sách cũ. | Báo rõ gói hợp lệ chưa, sẽ thay gì; sách cũ được giữ bản sao; tiến độ của người học không mất. |
| T5 | V7 | Ôn thẻ chỉ bằng bàn phím (lật, chấm mức nhớ bằng phím số). | Phím tắt có ghi chú; tiêu điểm không mất sau mỗi thẻ. |
| T6 | V5 | Mở Từ điển Hình ảnh khi không có mạng, máy chậm. | Trang mở được; ảnh tải dần; tra từ offline được. |

### Luyện đề, trang `#/practice`, `#/mock/new`, `#/exam/:id`, `#/quiz/:id`

| Mã | Vai | Bước | Mong đợi |
| --- | --- | --- | --- |
| D1 | V4 | **Thêm đề**: Tạo đề thi thử từ PDF + tệp nghe + bảng đáp án tự soạn (CSV theo `docs/mau/de-thi.csv`). | Từng bước rõ: thiếu gì, sai gì; xem trước lưới đáp án; đề hiện ở Bài tập. |
| D2 | V4 | Nhập gói đề (.zip do `content.mjs exam-pack` xuất) trên máy khác; gói hỏng; gói trùng ngày. | Hỏi trước khi nhập, báo trùng; gói hỏng không ghi gì. |
| D3 | V2 | Làm trọn đề có bấm giờ (Nghe + Đọc) → nộp → xem điểm, câu sai → làm lại câu sai. | Chuyển phần, nghe băng đúng mốc; điểm quy đổi; câu sai vào Sổ lỗi sai. |
| D4 | V3 | Làm dở đề 20 phút → đóng → mở lại. | Tiếp tục đúng câu, đúng giờ còn lại (hoặc hỏi). |
| D5 | V2 | Luyện theo Part (chỉ Part 5) hoặc mini test. | Chọn Part dễ thấy; chấm riêng phần đó. |
| D6 | V7 | Làm đề chỉ bằng bàn phím: chọn đáp án A–D bằng phím, chuyển câu, nộp. | Phím tắt có ghi chú; nộp có xác nhận; kết quả được đọc. |

### Đa nền tảng (V5, V6)

| Mã | Vai | Bước | Mong đợi |
| --- | --- | --- | --- |
| N1 | V6 | Mở bảng lệnh bằng ⌘K; xem các chỗ chữ ghi "Ctrl". | ⌘ chạy được; chữ hướng dẫn hiện ⌘ trên Mac. |
| N2 | V5 | Mở Nói & Viết khi bộ máy khởi động chậm (máy yếu) hoặc chưa cài. | Báo đang làm gì, ước lượng; chưa cài thì chỉ đúng tệp cài theo hệ điều hành. |
| N3 | V5 | Mất mạng khi đang học. | Mọi thứ trừ tra trực tuyến, YouTube vẫn chạy; báo rõ phần cần mạng. |
| N4 | V5, V6 | Cài, cập nhật, gỡ: xem `docs/kiem-thu-cai-dat.md`. | |

## Cách chạy ở máy không có trình duyệt

Ở máy cloud không tải được Chromium (Playwright) và không tải được mô hình Kokoro (huggingface.co bị chặn). Lần chạy 16/12/2026
dùng DOM giả jsdom (thư viện ngoài, cài ở thư mục riêng ngoài dự án, không vào repo) nạp `index.html` và mã `js/` thật, nối với
`tools/server.mjs` thật cùng bộ máy Nói & Viết thật trên một thư mục dữ liệu tạm. Cách này chạy đúng mã, sự kiện, router và API,
nhưng không đo bố cục, màu, kích thước, không có micro hay âm thanh thật. Các kịch bản cần những thứ đó đánh dấu "chưa chạy" và
nên chạy lại bằng `python tools/features-e2e.py` hoặc tay trên máy thật.
