# Kết quả sửa sau đợt kiểm thử 29/12/2026

Bảy báo cáo tìm lỗi: [A](A-tinh-nang.md) từng tính năng, [B](B-persona.md) sáu vai người học, [C](C-hoc-tu-moi.md) học từ mới, [D](D-luyen-noi.md) luyện nói, [E](E-luyen-viet.md) luyện viết, [F](F-xoa-va-cai-goi.md) xoá và cài gói, [G](G-persona-nhieu-viec.md) người làm nhiều việc một lúc, mạng yếu. Giao diện: [H](H-giao-dien.md).

Mọi lỗi mức P0 và P1 đã sửa, kèm test. Các lỗi dưới đây còn lại hoặc xử lý khác đề nghị.

| Mã | Mức | Tình trạng |
| --- | --- | --- |
| A-10 | P3 | Chưa sửa: vài nút ở Cài đặt, Từ điển Hình ảnh làm mất tiêu điểm bàn phím |
| A-14 | P3 | Không sửa: ô ngày theo ngôn ngữ của trình duyệt |
| B-11, B-14 | P2, P3 | Để dành cho phần học từ mới (`docs/nghien-cuu-hoc-tu-chu-dong.md`), chờ chốt cách làm |
| B-13, B-15 | P2, P3 | Chưa sửa, xem [H](H-giao-dien.md) |
| B-17, G-13 | P3 | Không phải lỗi: bản chép mã chưa chạy `npm run build` |
| C-14 | P2 | Cắt 120 ký tự: đã sửa. Dòng `time: slot - nghĩa` vẫn tách ở dấu hai chấm; đổi thì hỏng dòng `từ: nghĩa - nghĩa` |
| C-18 | P3 | Giữ nguyên: thông báo mất kết nối đã nói thay đổi được cất trong trình duyệt và tự gửi lại |
| G-09 | P2 | Sửa một phần, số đo ở [H](H-giao-dien.md) |
| G-10 | P3 | Giữ nguyên: hai cửa sổ cùng sửa một cài đặt thì lần lưu sau thắng |

## Chia đoạn video thi

Bàn thử dựng 18 kiểu video giả (bíp một tần số, hai tần số, tiếng chuông, nhạc nền, ồn phòng thi, mất bíp, bỏ phần chuẩn bị), mỗi video 11 câu.

| | Trước | Sau |
| --- | --- | --- |
| Kiểu video có câu đặt sai hoặc không tìm ra bíp | 8 / 18 | 0 / 18 |
| Video không có bíp, chỉ có lời dẫn | 0 / 11 câu | 11 / 11 câu |

Trường hợp khó nhất (tiếng chuông trong phòng rất ồn) máy có thể không tìm ra hoặc đặt sai, nhưng khi đó luôn báo "chưa chắc" và không tự lưu.

**Chưa thử với video thật** của Gwen TV, Liên TOEIC, Summer TOEIC, Summit TOEIC, TOEIC thầy Long.
