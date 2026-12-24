# Sửa mindmap ngay trên sơ đồ

Duyệt ngày 24/12/2026. Cỡ việc: vừa. Tệp này gồm cả thiết kế và kế hoạch làm.

## Vì sao

Trong Studio Sơ đồ Mermaid, muốn sửa mindmap phải gõ mã hoặc dùng form "Nhánh nhanh". Form nằm sau tab mã nên dễ bỏ sót, không đổi được thứ tự nhánh,
chỉ thêm được một tầng ý con. Sơ đồ bên phải chỉ để xem. Người học muốn bấm và kéo thẳng trên sơ đồ.

## Các cách đã cân nhắc

| Cách | Được | Mất |
| --- | --- | --- |
| **Sửa trên sơ đồ trong Studio** (chọn) | Dùng lại hình vẽ sẵn có; mã, form và sơ đồ luôn khớp nhau | Phải mở Studio mới sửa được |
| Sửa thẳng trong trang ghi chép | Ít bấm hơn | Dễ kéo nhầm khi đang đọc |
| Thư viện mindmap ngoài | Nhiều tính năng | Dự án không thêm dependency, phải chạy offline |

## Người học thấy gì

- Bấm một ô: ô được chọn, hàng nút phía trên sơ đồ bật lên: Ý con, Ngang hàng, Sửa chữ, Lên, Xuống, Ra ngoài, Vào trong, Xoá, Hoàn tác.
- Bấm đúp: sửa chữ ngay trên ô. Enter lưu, Esc bỏ. Ô mới thêm mở sẵn chỗ gõ.
- Kéo ô thả lên giữa ô khác: thành ý con. Thả ở mép trên, mép dưới hoặc khe: đổi thứ tự. Cả nhánh đi theo. Không thả được vào chính nhánh đang kéo; ô gốc không kéo.
- Điện thoại: chạm để chọn, giữ rồi kéo; vuốt thường vẫn cuộn sơ đồ.
- Bàn phím: mũi tên đi giữa các ô, Tab thêm ý con, Enter thêm ngang hàng, F2 sửa, Delete xoá, Alt + mũi tên chuyển chỗ, Ctrl Z hoàn tác.
- Không giới hạn số tầng. Mã và form ở cột trái đổi theo ngay.

Giới hạn: vị trí do Nhịp tự xếp vì mã Mermaid không lưu toạ độ. Flowchart và Timeline không đổi trong đợt này.

## Quyết định của người làm

- **Hàng nút đặt cố định ngay trên sơ đồ,** không nổi cạnh ô như hình phác: các ô xếp cách nhau 16 px nên hàng nút nổi sẽ che ô bên cạnh.
- **Tab chỉ thêm ý con khi người học đang thao tác trên sơ đồ** (đã bấm hoặc dùng phím khác). Tab đi ngang qua thì vẫn đi tiếp, để không kẹt bàn phím.
- **Đóng Studio khi đã sửa thì hỏi trước** (Esc, bấm ra ngoài, nút Đóng). Esc giờ dùng nhiều hơn, bấm thừa một lần không được làm mất sơ đồ. Nút Huỷ đóng ngay.
- Ô có hình trong mã (`((…))`, `[…]`) giữ nguyên hình. Chữ có ngoặc, vd. "noun (danh từ)", được bọc `["…"]` để không mất phần ngoài ngoặc.

## Kế hoạch

1. `js/domain/mindmap-edit.js` (`TA.mindmapEdit`): cây ↔ mã, thêm, đổi tên, xoá, chuyển, tính chỗ thả. Test: `tools/tests/mindmap-edit.test.mjs`.
2. `mermaid-lite.js`: `render(code, { edit: true })` gắn vị trí từng ô; form Nhánh nhanh dùng chung cách bọc chữ.
3. `js/features/shared/mindmap-canvas.js` (`TA.mindmapCanvas`): bấm, kéo, gõ, phím, hoàn tác. Nối vào `mermaid-studio.js`.
4. Thử trên trình duyệt thật: chuột, chạm, bàn phím, 1366 và 375 px, sáng và tối; thêm luồng vào `tools/features-e2e.py`.
5. Hướng dẫn, CHANGELOG, `npm run check`.

## Dễ hỏng, phải có bài thử

- Mã có thụt dòng lệch, nhiều gốc, hoặc bốn tầng trở lên: sửa một ô không làm đổi các ô khác.
- Thả một nhánh vào con của chính nó.
- Xoá hết chữ của một ô rồi Enter.
- Sửa trên sơ đồ, gõ thêm ở ô mã, rồi Hoàn tác: không mất phần vừa gõ.
- Dữ liệu có thẻ HTML trong tên ô.
