# content/sessions/

Mỗi buổi học là một thư mục `YYYY-MM-DD-slug/` gồm:

- `session.json`: thông tin buổi, tài liệu, từ vựng, bài tập (schema: `../schema/session.schema.json`)
- `lesson.md`: nội dung bài học (Markdown, tuỳ chọn)

Tạo nhanh: `node tools/content.mjs new --date 2026-10-02 --title "Part 6: Câu nối" --parts 6`
Mẫu đầy đủ cho từng dạng câu (Part 1–7): `../examples/`
Sau khi sửa: `npm run check`, rồi tải lại `index.html`.

Tên thư mục, `id` bài và `id` câu là khoá đồng bộ: không đổi sau khi đã build. Nhầm ngày thì chỉ sửa `date` trong `session.json` và giữ nguyên tên thư mục.

Quy trình cho agent: `docs/agent/them-bai-hoc.md`.
