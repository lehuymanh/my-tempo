# content/_inbox/

Thả tài liệu thô vào đây (BTVN.docx, PDF, ảnh chụp đề, danh sách từ, tệp audio, tệp đáp án…) rồi nhờ agent:

> /them-bai-hoc buổi 02/10, tài liệu trong content/_inbox

Đặt ngày vào tên tệp (vd. `btvn-02-10.docx`) giúp agent chọn đúng buổi khi bạn không nói ngày. `node tools/content.mjs status` liệt kê các tệp đang chờ; tệp đã xử lý (đã có bản chép trong `tai-lieu/`) được ghi `đã chép: tai-lieu/…`.

Agent đọc tài liệu, tạo hoặc cập nhật `content/sessions/<ngày>-<slug>/`, **chép** tệp gốc sang `tai-lieu/<ngày>-<slug>/`, chạy `npm run check` rồi báo lại. Tệp trong thư mục này chỉ bị xoá khi bạn đồng ý. Tệp đã xử lý mà bạn giữ lại sẽ không bị xử lý lại, trừ khi bạn nói rõ. Thư mục này không được đóng gói vào ứng dụng.

Quy trình cho agent: `docs/agent/them-bai-hoc.md`.
