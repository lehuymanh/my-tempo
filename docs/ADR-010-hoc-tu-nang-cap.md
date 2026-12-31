# ADR-010: Nâng cấp học từ: mỗi tầng một lịch riêng, từ "Đã biết" nằm ngoài lịch ôn, giữ `SCHEMA = 4`

**Status:** Accepted (2026-12-31). Người học đã chốt đặc tả `docs/dac-ta-nang-cap-hoc-tu-vung.md` (Hướng B).
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-001 (script cổ điển), ADR-002 (dữ liệu), đặc tả mục 3.1–3.4.

## Context

- Sắp tới một từ được hỏi theo ba kiểu khó khác nhau: nhớ nghĩa, chọn đúng trong câu Part 5, tự gõ ra. FSRS ước lượng
  độ bền từ lịch sử của một loại câu hỏi; trộn câu dễ với câu khó vào một lịch làm sai ước lượng.
- Ô tra tại chỗ cần nút "Đã biết" cho từ chưa có thẻ.
- Bản sao lưu phải mở lại được giữa bản Nhịp mới và cũ.

## Decision

1. **Mỗi tầng một lịch.** Tầng 1 là `item.srs`; tầng 2, 3 là `item.cards.context`, `item.cards.produce`. Một lượt trả lời
   chỉ ghi một lịch. Pha 1 chưa mở tầng 2, 3; làm ở Pha 3 cùng `ALL_KINDS`.
2. **"Đã biết" không phải thẻ ôn.** Lưu ở `state.knownWords.words[khoá]`, khoá giữ dấu (`résumé` khác `resume`), là map để
   hai cửa sổ cùng ghi không đè nhau.
3. **`SCHEMA` giữ 4.** Mọi trường mới đều tuỳ chọn, thiếu thì là mặc định; không cần chuyển đổi dữ liệu.

## Consequences

- Sao lưu cũ khôi phục đủ, lịch ôn không đổi.
- Bản Nhịp cũ giữ khoá lạ, **trừ** khi khôi phục bản sao lưu trên máy chủ bằng bản cũ: `knownWords` mất.
- Thêm lịch tầng làm tăng số lượt ôn; hạn mức riêng và "Một ngày một mặt" kìm lại.
- Phải giữ `knownWords` ở cả `META_KEYS` lẫn `assembleState` (`tools/lib/db.mjs`), thiếu một chỗ là tải lại trang thì mất.
