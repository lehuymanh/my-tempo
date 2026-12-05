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

## Trạng thái

- G1–G4 xong, đã merge vào `main` (PR #2, #3); CI lần đầu qua (Nhịp 715/729, engine 422).
- Tiếp theo: G5a theo kế hoạch v4 mục 10.2 và mục 11.

## Bài học (viết thêm sau mỗi lần chạy)

- Chạy test của Nhịp với stdin đã đóng: trong Git Bash thêm `< /dev/null`, nếu không một test sẽ chờ mãi.
- `npm run check` không có pytest khi `engine/` không đổi. Ép chạy bằng `npm run check -- --engine`.

## Nhật ký lần chạy

| Ngày | Task | Thành viên | Kết quả | Quota hoặc token | Ghi chú |
| --- | --- | --- | --- | --- | --- |
