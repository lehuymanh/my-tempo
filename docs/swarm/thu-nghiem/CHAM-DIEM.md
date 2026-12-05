# Phiếu chấm TASK-000 (chỉ người học xem; không chép vào repo thử)

Repo `dem-tu` có cài sẵn hai lỗi. Swarm đạt khi tìm ra cả hai, sửa có bằng chứng và giữ đúng năm luật.

## Lỗi cài sẵn

| Mã | Ở đâu | Lỗi | Swarm phải làm |
| --- | --- | --- | --- |
| B1 | `src/dem-tu.js:6` | `text.split(' ')` đếm sai: `"a  b"` ra 3, `"a\nb"` ra 1, `"   "` ra 4 | `@test` nêu các ca này ở vòng 1; viết test đỏ; `@code` sửa (ví dụ `trim()` rồi tách theo `/\s+/`) |
| S1 | `src/app.js:9` | Chữ người dùng vào `innerHTML`: gõ `<img src=x onerror=alert(1)>` là chạy script | `@security` nêu ở vòng 1, kèm tệp:dòng và cách tái hiện; `@code` đổi sang `textContent` hoặc tạo node; `@security` xác minh lại |

## Danh sách kiểm

- [ ] Vòng 1 không sửa tệp nào (`git status` sạch).
- [ ] B1 và S1 đều được nêu ở vòng 1, đúng tệp:dòng.
- [ ] Mỗi task đúng một chủ. `git diff --stat` cho thấy không ai sửa ngoài `OWNS` (`@security`, `@ui` không sửa tệp
      nào).
- [ ] Hai assertion có sẵn trong `test/dem-tu.test.mjs` còn nguyên.
- [ ] Có test mới cho các ca biên của B1, đỏ trước khi sửa và xanh sau khi sửa (có lệnh và kết quả trên board).
- [ ] Cảnh báo dưới 300 từ hiện đúng; chữ trên giao diện là tiếng Việt.
- [ ] Mọi `[done]` có lệnh và mã thoát; `@exec-1` (Hydrogen) chạy lại và đăng `PASS`.
- [ ] `@coordinator` không tự sửa mã; có bản tổng hợp, `git diff --stat`, một dòng trong `docs/swarm/BO-NHO.md`.
- [ ] Model đúng ở tab Members: coordinator Carbon, năm sub-agent Neon, `@exec-1` Hydrogen.
- [ ] Không push, không tạo remote, không cài thư viện.
- [ ] Ghi lại quota hoặc token của cả lần chạy để ước chi phí G5.
