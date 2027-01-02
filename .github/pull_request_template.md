## Audit Spec-First (chủ dự án soát nhanh)

1. **Spec đã duyệt:**
   - [ ] Liên kết tệp Spec (`Trạng thái: Approved`) **kèm liên kết commit/bình luận duyệt của chủ dự án**: `docs/specs/...`
   - [ ] Hoặc sửa nhỏ không đổi hành vi *(ghi lý do 1 câu)*:
2. **Bất biến kiến trúc ([`ARCHITECTURE.md`](../ARCHITECTURE.md#4-mười-bất-biến-kiến-trúc-constitution)):**
   - Bất biến bị chạm: `#...` (hoặc *không*)
   - [ ] Không vi phạm bất biến nào *(nếu đổi bất biến → đã kèm ADR mới)*
3. **Vùng đỏ ([`ARCHITECTURE.md`](../ARCHITECTURE.md#5-checklist-audit-nhanh-3-dòng--tham-chiếu)):**
   - [ ] Không chạm vùng đỏ
   - [ ] Có chạm vùng đỏ *(liệt kê tệp và lý do)*:
4. **Bảng Audit (`REQ-*`) & kỷ luật test ([`docs/SPEC-MAU.md`](../docs/SPEC-MAU.md)):**
   - [ ] Đã dán/dẫn Mục 6 của Spec (mã `REQ-*`, tệp thực hiện, test, kết quả thực chạy)
   - [ ] Tuân thủ Bất biến `#10` *(mọi assertion đổi đã được duyệt và liệt kê)*
   - [ ] `git status --short` và `git diff --stat main...HEAD` khớp phạm vi Spec
5. **Cổng kiểm chứng:**
   - [ ] `npm run check` *(đã gồm `spec.test.mjs`, `selftest`)*: mã thoát `...`, pass/fail/skip `...`
   - [ ] Sửa `js/`/`css/`: `tools/ui-smoke.py --file-mode` (26 cỡ PC) + ảnh trước/sau
   - [ ] Sửa `engine/`: `npm run check -- --engine` (pytest + ruff)
   - [ ] Sửa `AGENTS.md`/`docs/agent/`/`tools/content.mjs`: `node tools/evals/grade.mjs selftest` + kịch bản mù `S1`/`S4`/`S7`

> Mục lục Spec & ADR: [`docs/README.md`](../docs/README.md)
