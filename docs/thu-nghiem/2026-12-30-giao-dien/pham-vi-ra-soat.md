# Rà soát giao diện và chuyển động: phạm vi và cách làm (30/12/2026)

- **Trạng thái:** đã duyệt (mục 1 chọn B, mục 2 chọn A), đã rà xong ngày 30/12. Kết quả: `bao-cao.html`, `bao-cao.md`. Chưa sửa mã.
- **Bản được rà:** mã nguồn ở `main`, commit `f8145ed` (trùng `origin/main` ngày 30/12). Không phải bản Nhịp đã cài trên máy.
- **Kết quả:** một báo cáo xếp lỗi theo mức nặng, kèm ảnh. Đợt này không sửa `js/`, `css/`.
- **Chuẩn chấm:** `emil` (chuyển động, popup, phản hồi khi bấm) và `taste-skill` (chữ, bố cục, màu, câu chữ). Hai bên lệch nhau, hoặc lệch `docs/agent/sua-ma.md`, thì `sua-ma.md` thắng. Góp ý thẩm mỹ của `taste-skill` ghi riêng là "đề xuất", không tính là lỗi.

## 1. Màn hình được rà

Có 30 trang. `tools/ui-smoke.py` hiện chỉ tự mở 12 trang; 18 trang đánh dấu * chưa nằm trong danh sách đó.

| Nhóm | Trang | Trạng thái phải chụp |
| --- | --- | --- |
| A. Hằng ngày | Hôm nay, Ôn tập, Từ vựng, Sổ lỗi sai, Tiến độ, Lịch | Trống, có dữ liệu, dữ liệu rất dài; thẻ ôn trước và sau khi lật |
| B. Buổi học, ghi chép | Buổi học* (6 tab), Ghi chép, Gửi tài liệu*, Bắt đầu* | Từng tab; đang soạn; lưu lỗi |
| C. Luyện nghe, đọc | Đề & sách, Làm bài*, Phòng thi*, Tạo đề*, Chép chính tả, Bài chép*, Tạo bài chép*, Từ điển Hình ảnh | Luyện và Thi thật; đúng, sai; đang phát tiếng |
| D. Nói & Viết | Trang chính, Luyện nối tiếp*, Phòng Speaking*, Phòng Writing*, Xem lại Speaking*, Xem lại Writing*, Sửa đề Writing*, Đánh dấu video* | Chưa bật bộ máy, sẵn sàng, đang ghi âm, đã chấm |
| E. Khác | Cài đặt, Phương pháp học*, Nguồn và giấy phép*, Không tìm thấy trang* | Từng phần của Cài đặt |
| F. Ngoài trang | `huong-dan.html`, màn Thoát Nhịp, cửa sổ báo thức Windows, cửa sổ trình cài | Báo thức và trình cài chỉ xem qua mã và ảnh khung có sẵn |

## 2. Lớp nổi được rà

Panel trượt, hộp xác nhận, thông báo góc màn (toast), bảng lệnh Ctrl K, menu Khác, nút `Aa` và ô tra Merriam-Webster, nút tạo thẻ khi bôi đen, cửa sổ Sửa sơ đồ, phóng to ảnh, hộp thoại phòng thi, menu và bong bóng của linh vật, khối mở/đóng (`<details>`), ô chọn, chú thích khi rê chuột.

Danh sách này chưa chắc đủ: lệnh liệt kê mọi lớp nổi trong mã bị chặn quyền lúc khảo sát. Việc đầu tiên của bước 1 là lập lại cho đủ.

Mỗi lớp nổi được kiểm: mở ra từ đâu; mở và đóng nhanh hay chậm; bấm dồn dập có giật không; phím Esc, Tab và chỗ tiêu điểm quay về; che nội dung nào; ở màn 375 px; ở chế độ tối.

## 3. Tiêu chí

| Mặt | Kiểm gì |
| --- | --- |
| Chuyển động | Có cần không (việc làm hàng trăm lần mỗi ngày thì không); đường cong, thời lượng (nút 100–160 ms, popup nhỏ 125–200 ms, panel 200–500 ms, còn lại dưới 300 ms); ngắt giữa chừng; chỉ đổi `transform`, `opacity` |
| Ba mức chuyển động | Đầy đủ, Nhẹ, Tắt và "giảm chuyển động" của Windows; Thi thật phải đứng yên |
| Phông chữ | Phông thật sự hiện ra, dấu tiếng Việt, phiên âm, cỡ chữ nhỏ, độ đậm, giãn dòng, số nhảy bề rộng |
| Bố cục, thẩm mỹ | Việc chính có nổi nhất không, mật độ, khoảng cách, bo góc, bóng, màu nhấn, nhất quán giữa các trang |
| Trải nghiệm | Câu chữ nút và lỗi, màn trống, đang tải, lỗi, đường quay lại |
| Tiếp cận | Tương phản 4,5:1, vùng bấm, bàn phím, vòng tiêu điểm |
| Ổn định | Trang nhảy khi tải, chữ tràn khi dữ liệu xấu nhất, khung hình rớt |

## 4. Manh mối từ lần khảo sát đầu

Đây là chỗ cần nhìn kỹ, chưa phải kết luận.

| Manh mối | Bằng chứng | Phải kiểm |
| --- | --- | --- |
| Phông đơn cách khai báo nhưng không có tệp | `css/tokens.css:149` gọi "JetBrains Mono"; `assets/fonts/` chỉ có Be Vietnam Pro | Đồng hồ, phụ đề hiện bằng phông nào trên Windows và macOS |
| Chữ nhỏ dùng rất nhiều | 154 chỗ 12 px, 158 chỗ 13 px; chỉ 59 chỗ 15 px | Chỗ nào là nội dung phải đọc chứ không phải nhãn phụ |
| Chuyển động "Tắt" xoá gần hết phản hồi | `css/base.css:483-513` | `emil` khuyên giữ mờ dần nhẹ; "Tắt" có thể là chủ ý |
| Đổi trang có thể chạy hai hiệu ứng chồng nhau | `css/base.css:336` và `js/core/router.js:283` | Trang mới có vừa mờ dần vừa trượt lên không |
| Đường cong viết tay ngoài bộ chung | 5 chỗ ở `css/pages.css:2972-3032` (Từ điển Hình ảnh) | Có lệch cảm giác với phần còn lại không |
| Chú thích kiểu trình duyệt | 183 chỗ dùng `title=` | Chỗ nào chứa thông tin mà màn cảm ứng không xem được |

Đã thấy ổn, không rà lại từ đầu: không có `transition: all`, `ease-in`, `scale(0)`; hiệu ứng rê chuột đã bọc cho máy có chuột (3 chỗ ngoài chỉ bỏ gạch chân).

Đợt 29/12 (`docs/thu-nghiem/2026-12-29-qa/H-giao-dien.md`) đã rà 22 màn. Đợt này không báo lại lỗi đã sửa ở đó, chỉ kiểm lại ba mục còn treo: B-13, B-15, G-09.

## 5. Các bước

1. **Chuẩn bị.** Liệt kê đủ lớp nổi. Mở máy chủ với dữ liệu giả ở `.tmp/`, không đụng `du-lieu/`. Mở Edge ẩn luôn kèm cờ `--disable-features=AutofillAiWalletPrivatePasses`.
2. **Chụp và đo.** Mỗi trang ở năm khung: 1366×768 sáng và tối, 1920×1080 sáng, 911×512 tối (Windows phóng 150%), 375×812 cảm ứng. Đo trang nhảy, tràn ngang, tương phản, phông thật, cỡ vùng bấm.
3. **Xem chuyển động.** Mở, đóng, bấm dồn từng lớp nổi; chụp nhiều khung liên tiếp; thử ba mức chuyển động.
4. **Đọc mã theo tám mục của `emil`.** Tám agent phụ chỉ đọc: bốn agent theo mục chuyển động, lớp nổi, hiệu năng, phông chữ; bốn agent theo cụm màn hình.
5. **Kiểm lại.** Tự mở từng dòng mã và ảnh của mọi phát hiện; bỏ phát hiện sai, trùng, hoặc đã có quyết định trong tài liệu.
6. **Báo cáo.** Bảng Before, After, Why; mức Nặng, Vừa, Nhẹ; vị trí mã; ảnh; công sửa ước lượng. Cuối báo cáo: tối đa 4 chỗ nên thêm chuyển động, các điểm đã tốt, việc chưa kiểm được.

Xong bước 6 thì dừng để người học chọn mục cần sửa.

## 6. Giới hạn biết trước

- Cảm giác vuốt, kéo trên điện thoại thật không kiểm được bằng trình duyệt ẩn.
- Khung hình rớt đo trên máy này, không đại diện cho máy yếu.
- Phòng Speaking dùng mic giả; phần chấm dùng dữ liệu mẫu.

## 7. Cần người học chốt

1. **Độ sâu.** A (đề xuất): ba khung, bốn agent phụ. **B (đã chọn):** thêm màn 1920 px và Windows phóng 150%, tám agent phụ; kỹ hơn, tốn hơn nhiều. C: chỉ 12 trang hay dùng; nhanh, nhưng bỏ sót phòng thi, Nói & Viết.
2. **Dạng báo cáo.** **A (đề xuất, đã chọn):** một trang HTML có ảnh, kèm bản Markdown trong thư mục này. B: chỉ Markdown; gọn, nhưng khó hình dung lỗi nhìn bằng mắt.
