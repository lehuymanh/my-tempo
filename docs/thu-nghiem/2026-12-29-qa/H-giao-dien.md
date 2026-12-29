# H. Giao diện từng màn đã kiểm thử (29/12/2026)

- **Cách làm:** 22 màn, dữ liệu xấu nhất (từ 45 chữ cái, nghĩa hai dòng, tên bài rất dài, sổ 3.000 từ), ở 1366×768 sáng, 375×812 cảm ứng, 911×512 tối (Windows phóng 150%). Chấm theo cẩm nang thiết kế của Emil Kowalski.
- **Phần chuyển động:** quét toàn bộ CSS không thấy `transition: all`, `ease-in` hay `scale(0)`; hiệu ứng rê chuột chỉ chạy trên máy có chuột; nút có phản hồi khi bấm; có chế độ giảm chuyển động. Không phải sửa.
- **Test giữ kết quả:** `tools/tests/kiem-thu-sau-giao-dien.test.mjs`.

| Màn | Before | After | Why |
| --- | --- | --- | --- |
| Ôn thẻ, chi tiết từ, Tập phát âm | Từ rất dài đẩy trang tràn ngang trên điện thoại (H-01) | Từ xuống dòng trong thẻ | Trang trượt ngang làm nút chấm chạy khỏi màn hình |
| Nhập CSV | Bảng xem trước lệch lề với các ô khác (H-02) | Cùng một lề trái | Lệch lề làm bảng trông như phần khác của trang |
| Sổ lỗi sai | Tổng các dòng ít hơn số ở đầu thẻ (H-03) | Thêm dòng "Khác, chưa chọn loại" | Số không khớp thì người học không tin số nào |
| Hộp xoá từ | Từ cũ báo "chưa ôn lần nào" (H-04) | Lấy số lần gặp ghi ở thẻ | Báo thiếu làm người học xoá nhầm từ đã ôn nhiều |
| Ôn thẻ, màn cảm ứng | Vẫn hiện gợi ý phím tắt (H-05) | Ẩn khi không có chuột và bàn phím | Chỉ dẫn không dùng được là chữ thừa |
| Ôn thẻ, màn thấp 512 px | Hàng nút chấm che mặt sau thẻ (C-15) | Hàng nút mỏng, chữ và phím cùng hàng | Người học cần đọc đáp án trước khi chấm |
| Ôn thẻ | Chấm nhầm thì không sửa được (B-12) | Nút Hoàn tác và phím `Z` | Phím chấm bấm rất nhiều lần mỗi ngày, bấm nhầm là chuyện thường |
| Ôn thẻ, dùng bàn phím | Chấm xong, tiêu điểm rơi về đầu trang (B-05) | Tiêu điểm vào nút "Hiện đáp án" của thẻ sau | Người dùng bàn phím không phải bấm Tab lại từ đầu |
| Ôn thẻ, điện thoại | Linh vật và nút `Aa` đè lên nút chấm (B-02) | Linh vật nấp, nút `Aa` đứng trên hàng chấm | Vật trang trí không được che việc chính |
| Mọi trang | Linh vật đứng lên chữ (A-09) | Chọn chỗ trống, không che chữ | Như trên |
| Mọi trang | 12 thông báo xếp chồng che nút (B-07) | Nhiều nhất 3, giữ lỗi và cái có Hoàn tác | Thông báo cũ hết giá trị khi có cái mới |
| Nhập gói đề, sách | Chỉ có chữ "đang nhập" (F-07) | Thẻ tiến độ 3 bước, có phần trăm thật, huỷ được, đổi trang vẫn còn | Gói vài trăm MB, đứng im là tưởng treo |
| Nhập gói đề, sách | Không nói gói mới hay cũ (F-05) | Hộp hỏi nói Mới, Giống hệt, Mới hơn, Cũ hơn; cũ hơn thì nút sẵn là "Không nhập" | Nút sẵn phải là lựa chọn không gây hại |
| Hộp xoá | "Xoá dữ liệu mẫu" để sẵn nút Xoá, Enter là mất (F-01) | Để sẵn nút Huỷ, nêu tên và số lượng sẽ mất | Thao tác mất dữ liệu phải chậm lại một nhịp |
| Tra từ trực tuyến | Mạng yếu: chỉ quay, không huỷ được (G-07) | Hiện ngay kết quả trên máy; có Huỷ, Thử lại tại chỗ | Có gì hiện nấy thì cảm giác nhanh hơn |
| Viết câu 6, 7 | Email và ô viết xếp dọc, không thấy cùng lúc (E-10) | Hai cột cạnh nhau | Phải nhìn email khi trả lời |
| Kiểm tra mic | Chỉ có ồn vẫn báo xanh "sẵn sàng" (D-09) | Nói rõ: không nghe thấy tiếng, giọng nhỏ, quá to, chỉ có tiếng nền | Biết hỏng ở đâu trước khi thi, không phải sau |
| Nói & Viết | Thẻ bộ máy to, đoạn giải thích hiện mãi | Mọi thứ ổn thì còn một dòng | Trạng thái bình thường không cần chiếm chỗ |

## Chưa sửa

- **B-13:** ở 375 px, ô tra Merriam-Webster vẫn có thể che nút "Kiểm tra". Bấm Đóng hoặc kéo nút `Aa` sang chỗ khác là được.
- **B-15:** mặt sau thẻ ôn có hai hàng nút US, UK (của thẻ và của Tập phát âm) nên thẻ cao trên điện thoại.
- **G-09:** sổ 3.000 từ trên máy yếu (giả lập chậm 4 lần): Ghi chép 0,9 giây, Từ vựng 0,7 giây. Phần lớn là trình duyệt tính lại bố cục khi đặt tiêu điểm.
