# tai-lieu/

Tệp gốc của từng buổi học (DOCX, PDF, audio, ảnh), mỗi buổi một thư mục trùng tên với `content/sessions/<id>/`:

```
tai-lieu/2026-10-02-part-6-cau-noi/btvn-buoi-9.pdf
tai-lieu/2026-10-02-part-6-cau-noi/hinh/p1-q1.png
```

Cách đưa tệp vào: `node tools/content.mjs attach <session-id> <tệp…> [--label "…"]`. Lệnh chép (không di chuyển) tệp vào đây với tên ASCII không dấu, thêm liên kết vào `resources` của `session.json` và in đường dẫn để dùng cho `audio` hoặc `image` của câu hỏi. Ảnh trong DOCX: `node tools/content.mjs read <tệp.docx> --media tai-lieu/<session-id>/hinh`.

Trong `session.json`, tham chiếu bằng đường dẫn tương đối từ gốc dự án, ví dụ `"url": "tai-lieu/2026-10-02-part-6-cau-noi/btvn-buoi-9.pdf"` (thêm `#page=40` để mở PDF ở trang 40). Không dùng đường dẫn tuyệt đối kiểu `C:\…`. Ứng dụng mở tệp trực tiếp khi bấm vào liên kết.

Âm thanh nên là `.mp3` và ảnh nên là `.jpg` hoặc `.png`, để trình duyệt nào cũng mở được. Các định dạng như `.amr`, `.wma`, `.heic` cần chuyển đổi trước.

Tệp chỉ chứa đáp án hoặc lời thoại (`--no-resource`) vẫn được chép vào đây nhưng không hiện trong danh sách tài liệu, để không lộ đáp án trước khi làm bài. Thay một tệp (vd. audio hỏng): `attach` tệp mới; tệp khác nội dung mà trùng tên được đặt tên có hậu tố (`-2`), tệp cũ giữ lại.

Tệp ở đây là của người học: agent không xoá khi chưa hỏi.
