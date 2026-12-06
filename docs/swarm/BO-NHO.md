# Bộ nhớ chung của swarm

Mọi thành viên đọc tệp này trước khi làm (luật 4). Chỉ `@coordinator` ghi, một lần ở cuối mỗi lần chạy, và chỉ viết thêm
vào cuối các mục. Không sửa dòng cũ.

## Quyết định đã chốt

- Kiến trúc và Q1–Q11: `docs/ADR-006-gop-noi-viet.md`, `docs/ke-hoach-v4-gop-noi-viet.md` mục 8.
  - Nhịp là chương trình chính; bộ máy Python nằm trong `engine/`, chạy sau `tools/server.mjs`, gọi qua `/api/sw/*`.
  - Màn thi tĩnh; thời gian thi theo đúng ETS.
  - Kiểm giao diện ở 1366 và 1920 px, sáng và tối.
- Quyết định G4:
  - `.claude/` chỉ giữ phần dùng chung trong git;
  - pytest của engine chạy khi `engine/` đổi, khi gõ `--engine`, hoặc trên CI;
  - MCP `toeic-speaking` dùng dữ liệu `du-lieu/noi-viet/`;
  - CI chạy khi có PR vào `main`.
- Swarm (2026-12-05): ba lớp Carbon, Neon, Hydrogen theo `docs/swarm/SPEC.md`; người học duyệt và quyết deploy.
- G5: Q12–Q16 ở kế hoạch v4 mục 10.5, **chờ người học trả lời** (ghi vào đây khi có).
- G5 đã duyệt Q12–Q16 (2026-12-05) theo đề xuất mục 10.5: Q12 dữ liệu giả tự sinh; Q13 luyện câu và đánh mốc video sang G6; Q14 mục mới "Nói & Viết" sau "Bài tập" (`order: 55`); Q15 cài đặt gộp vào Cài đặt ở G5d; Q16 duyệt từng bước G5a–G5d.

## Trạng thái

- G1–G4 xong, đã merge vào `main` (PR #2, #3); CI lần đầu qua (Nhịp 715/729, engine 422).
- Tiếp theo: G5a theo kế hoạch v4 mục 10.2 và mục 11.
- G5a (2026-12-05): xong nền móng (`js/core/sw.js`, `js/domain/sw.js`, `js/features/sw.js`, `css/sw.css`, icon `mic`, `tools/tests/sw.test.mjs`, `AGENTS.md`, `README.md`), chờ người học duyệt trước khi sang G5b.

## Bài học (viết thêm sau mỗi lần chạy)

- Chạy test của Nhịp với stdin đã đóng: trong Git Bash thêm `< /dev/null`, nếu không một test sẽ chờ mãi.
- `npm run check` không có pytest khi `engine/` không đổi. Ép chạy bằng `npm run check -- --engine`.
- Test `vm.createContext` với `node:assert/strict`: chuẩn hoá dữ liệu (`JSON.parse(JSON.stringify(...))`) trước `assert.deepEqual` để tránh lệch prototype cross-realm.
- `TA.sw.buildUrl`: chặn ký tự điều khiển `[\x00-\x1f\x7f]`, `%25` (double-encoding) và kiểm hậu bằng `new URL(url, 'http://localhost')` vì WHATWG URL tự xoá `\n\t\r` trước khi chuẩn hoá `..`.
- Thêm mục thứ 9 ("Nói & Viết") vào `#main-nav`: `css/sw.css` cần đặt `flex-shrink: 0` cho `.nav-link, .nav-link svg` và thu gọn khoảng cách desktop; `index.html` giữ `css/dictation.css` ở cuối và `css/mw.css` ngay sau `css/dict.css` theo test hiện có.

## Nhật ký lần chạy

| Ngày | Task | Thành viên | Kết quả | Quota hoặc token | Ghi chú |
| --- | --- | --- | --- | --- | --- |
| 2026-12-05 | G5a | `@coordinator`, `@code`, `@test`, `@security`, `@docs`, `@ui`, `@exec-1` | PASS: `sw.test.mjs` 13/13; `npm run check` 720/742 đạt (22 bỏ qua, 0 trượt); 0 phát hiện bảo mật; 0 lỗi UI cao/vừa/thấp | Không rõ từ CLI | Chưa push/merge; chờ duyệt |
