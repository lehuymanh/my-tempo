# AGENTS.md: dem-tu (repo thử swarm)

Trang tĩnh đếm từ cho bài viết TOEIC Writing. Node ≥ 18, không dependency, không `npm install`.

## Lệnh
- `npm test`: test (`node:test`, tệp trong `test/`).
- `npm run lint`: kiểm cú pháp `src/*.js`.
- Xem trang: `python -m http.server 8080 --bind 127.0.0.1` rồi mở http://127.0.0.1:8080/.

## Luật
- Mã, tên biến, chú thích tiếng Anh; chữ trên giao diện và tài liệu tiếng Việt.
- Chữ do người dùng gõ không bao giờ đưa vào `innerHTML`.
- Không xoá hay nới assertion có sẵn. Mỗi lỗi sửa đi kèm một test đỏ trước, xanh sau.
- Swarm: theo `docs/swarm/SPEC.md` và `docs/swarm/QUY-TAC-TOOL.md`, bộ nhớ chung `docs/swarm/BO-NHO.md`. Không push,
  không tạo remote.
