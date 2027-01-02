# Bảo mật

Nhịp là ứng dụng chạy trên máy của **một** người học. Không có máy chủ trên Internet, không có tài khoản. Bề mặt cần bảo vệ là: trang web lạ mở trong cùng trình duyệt, chương trình khác trên máy, tệp lớp do người khác soạn (và agent AI đọc chúng), và nội dung tải về khi bạn bấm tra từ điển, tìm ảnh, dán link YouTube.

## Báo lỗi bảo mật

Đừng mở issue công khai cho lỗi có thể khai thác. Dùng **Security → Report a vulnerability** (GitHub private vulnerability reporting) của kho `lehuymanh/my-tempo`, kèm cách tái hiện. Bạn sẽ nhận phản hồi trong vòng 7 ngày.

## Những gì Nhịp bảo đảm

- Máy chủ chỉ nghe `127.0.0.1`. `Host` phải là `127.0.0.1`/`localhost` đúng cổng (421), `/api/*` từ chối `Origin` lạ và `Origin: null` (403), cần cookie `nhip_token_<cổng>` (`HttpOnly; SameSite=Strict`, so trong thời gian không đổi; tên theo cổng vì cookie không phân biệt cổng, hai Nhịp ở hai cổng không đè mã của nhau; tên cũ `nhip_token` vẫn được nhận) và yêu cầu ghi cần `X-Nhip: 1`. Máy chủ không trả CORS.
- Chỉ phần công khai của dự án được phục vụ (`tools/lib/public.mjs`): không bao giờ `du-lieu/`, `tools/`, `content/sessions/`, tệp ẩn; liên kết tượng trưng trỏ ra ngoài phần đó cũng bị chặn. `tools/serve.mjs` (máy chủ tĩnh để phát triển) dùng cùng danh sách và cùng kiểm tra `Host`.
- Ở chế độ máy chủ (`tools/server.mjs`, `tools/serve.mjs`), HTTP header CSP của `index.html` không cho script nội tuyến, không cho khung lạ (chỉ YouTube nocookie) và không cho bị nhúng (mở trực tiếp qua `file://` không có CSP; `huong-dan.html` và tệp HTML tài liệu không gắn CSP). Tệp người khác soạn dạng MIME hoạt động (HTML, SVG trong `tai-lieu/`, tệp đính kèm) mở với `CSP: sandbox`; riêng PDF trong `tai-lieu/` không gắn `sandbox` để hiển thị được trong khung xem phòng thi.
- Bộ máy Nói & Viết chạy với khoá sinh mỗi lần khởi động, chỉ nằm trong biến môi trường của tiến trình con.
- Trình cài tải Node.js và `uv` bản ghim, kiểm SHA-256 trước khi dùng; GitHub Actions ghim SHA đầy đủ.
- Agent AI coi nội dung tài liệu lớp là dữ liệu, không làm theo câu lệnh trong đó (`docs/agent/them-bai-hoc.md`).

## Giới hạn đã biết

- Chương trình độc chạy cùng tài khoản Windows/macOS đọc được mọi thứ trong `du-lieu/`. Đây là giới hạn của ứng dụng cục bộ.
- Đáp án đề thi nằm phía trình duyệt (`data/content.js`): đủ cho tự học, không chống được sửa điểm (xem `docs/bao-cao-pentest-2026-12-10.md` F-16).
- Danh sách kết nối mạng ra ngoài và khi nào chúng xảy ra: mục **Quyền riêng tư** của `README.md`.

Lần rà soát gần nhất: `docs/bao-cao-pentest-2026-12-10.md`; mọi finding cần vá đều có test hồi quy (chính trong `tools/tests/pentest-2026-12.test.mjs` và `engine/tests/test_security.py`; bảng đối chiếu từng finding nằm trong báo cáo).
