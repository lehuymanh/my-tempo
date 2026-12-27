---
name: tao-linh-vat
description: Tạo linh vật (thú cưng đi dạo và hiện ở báo thức) mới cho Nhịp từ một mô tả JSON, không cần vẽ tay. Dùng khi người học nói "thêm linh vật", "tạo con vật mới", "vẽ con … cho Nhịp", "thêm thú cưng", hoặc nhờ thêm một loài (cáo, thỏ, rùa, voi…).
argument-hint: "[loài] [tên] [màu]"
allowed-tools: Bash(node tools/linh-vat.mjs *) Bash(node --test tools/tests/linh-vat-chuan.test.mjs) Bash(npm run *)
---

# Tạo linh vật mới

Quy trình chuẩn: đọc `docs/agent/tao-linh-vat.md` trước khi làm.

Yêu cầu: $ARGUMENTS

## Lược đồ và ví dụ

!`node tools/linh-vat.mjs mo-ta || true`

## Kiểm tra nhanh

- [ ] Đọc `docs/agent/tao-linh-vat.md`; ghi mô tả JSON vào `.tmp/linh-vat/<mã>.json`.
- [ ] Thử bằng `node tools/linh-vat.mjs tao <tệp> --ra .tmp/linh-vat/ra`: phải `28/28 kiểm đạt`; mở `xem.png` bằng `Read` và soát theo danh sách trong tài liệu.
- [ ] Hỏi người học trước khi thêm vào sản phẩm chính thức (chạy `tao` không `--ra`).
- [ ] Không nhân vật có bản quyền, không chữ trong hình, không điểm thưởng, không tải mạng; không sửa tay tệp sinh ra.
- [ ] `node --test tools/tests/linh-vat-chuan.test.mjs` đạt; báo cáo theo mục "Hoàn thành khi".
