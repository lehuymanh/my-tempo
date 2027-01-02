# Mẫu Spec tính năng (1 trang — Spec-First Workflow)

Sao chép mẫu này vào `docs/specs/<YYYY-MM-DD>-<slug>.md` *(tạo thư mục `docs/specs/` khi có Spec đầu tiên)* khi đề xuất thay đổi hành vi mới. Chủ dự án chỉ cần **đọc & duyệt tệp Spec này**; agent chỉ được triển khai sau khi `Trạng thái` chuyển sang **`Approved`**.

*(Sửa nhỏ không đổi hành vi không cần Spec — ghi lý do 1 câu trong PR. Đổi hành vi mới với diff < 100 dòng: điền gọn Mục 1–3, bỏ dòng không dùng trong Mục 4, **vẫn giữ Mục 6**.)*

---

## 1. Đầu trang, Phạm vi & Rủi ro

- **Trạng thái:** `Draft` | `Approved` | `Implemented`
- **Người duyệt:** `<chủ dự án>` — kèm liên kết commit hoặc bình luận duyệt *(chỉ chủ dự án được đổi sang `Approved`, agent không tự đổi)*
- **Ngày lập / duyệt:** `YYYY-MM-DD`
- **Mục tiêu (1–2 câu):** giải quyết vấn đề cụ thể nào của người học?
- **Không làm (Non-goals):** liệt kê rõ những gì **chủ động bỏ ngoài phạm vi** để tránh phình việc.
- **Tệp / vùng dự kiến chạm (Blast radius):** liệt kê rõ để đối chiếu với `git status --short` và `git diff --stat main...HEAD` ở Mục 6.
- **Chưa chắc / Hoàn tác (Rollback):** giả định cần chủ dự án chốt; cách quay lui nếu hỏng *(nhất là khi đụng `store.js`, `db.mjs`, `data/`)*.

## 2. Bất biến `ARCHITECTURE.md` liên quan

Chỉ giữ/đánh dấu những bất biến thực sự bị chạm trong [`ARCHITECTURE.md`](../ARCHITECTURE.md#4-mười-bất-biến-kiến-trúc-constitution) (muốn đổi bất biến → **bắt buộc lập ADR mới trước**):

- [ ] `#1` `file://` (L&R, Từ vựng) · `#2` Zero dep / giấy phép · `#3` An toàn cục bộ · `#4` Bảo toàn `du-lieu/` · `#5` Tương thích ngược lược đồ
- [ ] `#6` Định danh & sở hữu · `#7` Trung thực & thi tĩnh · `#8` Dữ liệu ngoài & mạng opt-in · `#9` PC-first (26 cỡ) · `#10` Spec-First & kiểm thử

## 3. Yêu cầu hành vi (`REQ-*`, dạng *Khi → Thì*)

Mỗi yêu cầu phải **đo được, kiểm thử được**, bao gồm cả ca biên và ca lỗi:

- **`REQ-1`:** *Khi* [điều kiện / thao tác người học], *hệ thống* [kết quả quan sát được].
- **`REQ-2`:** *Khi* [dữ liệu lỗi / mất mạng / `file://`], *hệ thống* [hành vi an toàn, không mất dữ liệu].
- **`REQ-3` *(nếu liên quan)*:** *Khi* [đang ở màn Thi thật / phòng Nói & Viết], *hệ thống* [giữ tĩnh, không lộ đáp án/thao tác ngoài luật].

## 4. Hợp đồng dữ liệu / API / Schema

*(Ghi "Không đổi" nếu không chạm; xoá các dòng không dùng.)*

| Hạng mục | Thay đổi | Tương thích ngược & vị trí đồng bộ |
| --- | --- | --- |
| Trạng thái (`store.js`) | | `defaults`, `normalize`, `cleanSettings`, `META_KEYS` / `COLLS`, `assembleState` |
| SQLite (`db.mjs` / `engine/`) | | Cách tự nâng cấp không mất dữ liệu |
| HTTP API (`docs/api-may-chu.md`) | | Method, auth/consent, giới hạn body, mã lỗi |
| Schema nội dung (`session.schema.json`) | | Quy tắc kiểm ở `tools/content.mjs` |

## 5. Ma trận kiểm chứng bắt buộc

- Test mục tiêu (viết đỏ trước nếu sửa lỗi / thêm hành vi): `node --test tools/tests/<tên>.test.mjs`
- Cổng bắt buộc: `npm run check` (thêm `-- --engine` nếu sửa `engine/`)
- Kiểm giao diện PC (nếu sửa `js/` hoặc `css/`): `engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode` *(lưu ý: CI Ubuntu `kiem-tra.yml` chạy không có `--file-mode`, nên kiểm bất biến `#1` `file://` cần chạy cục bộ)*
- Eval (nếu sửa `AGENTS.md`, `docs/agent/`, `tools/content.mjs`): `node tools/evals/grade.mjs selftest` + kịch bản mù tối thiểu

## 6. Bảng Audit sau triển khai *(agent điền khi báo xong)*

| Mã | Tệp thực hiện | Test kiểm chứng | Kết quả thực chạy | Assertion đã đổi / Ghi chú lệch |
| --- | --- | --- | --- | --- |
| `REQ-1` | | | | |
| `REQ-2` | | | | |
| `REQ-3` | | | | |

- **Cổng kiểm chứng chung:** `npm run check` — mã thoát `...`, pass/fail/skip `...`; lệnh nào chưa chạy và vì sao.
- **Ảnh giao diện (nếu sửa `js/` hoặc `css/`):** đính ảnh trước/sau để chủ dự án duyệt không cần đọc code.
- **Xác nhận phạm vi:** `git status --short` kèm `git diff --stat main...HEAD` khớp danh sách tệp ở Mục 1, không có thay đổi ngoài Spec.
- **Vùng đỏ bị chạm (nếu có):** đối chiếu theo danh sách duy nhất ở [`ARCHITECTURE.md`](../ARCHITECTURE.md#5-checklist-audit-nhanh-3-dòng--tham-chiếu).
- **Chủ dự án thử tay (nếu chạm `store.js`, `remote.js`, `db.mjs`, mạng):** đã thử trên bản sao dữ liệu / chưa thử.
