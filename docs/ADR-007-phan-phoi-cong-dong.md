# ADR-007: Phân phối Nhịp cho cộng đồng: giữ kiến trúc, gỡ rào cản cài đặt trước khi đổi khung

**Status:** Proposed (2026-12-10). Người học hỏi: "audit kiến trúc chương trình, có phù hợp cho toàn bộ cộng đồng sử
dụng, dễ cài đặt chưa, có xem xét chuyển sang electron, tauri hay fluter không", rồi duyệt: "Có, lưu thành ADR".
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-001 (web tĩnh, script cổ điển, chạy được `file://`), ADR-003 (máy chủ cục bộ, SQLite, MCP),
ADR-004 (gói cài), ADR-005 (YouTube lỗi 153 trong webview không có Referer), ADR-006 (bộ máy Nói & Viết Python),
`engine/LICENSES.md` (FFmpeg trong PyAV, quyết định A1).

## Context

Số đo trên máy Windows ngày 2026-12-10 (bản 2.1.0). Mục ghi "ước tính" là giả định chưa kiểm chứng.

| Hạng mục | Hiện trạng |
| --- | --- |
| Gói Windows | `Nhip-2.1.0-windows-x64.zip` 42 MB, kèm Node.js (`runtime/` 90 MB khi giải nén) |
| Gói macOS | `Nhip-2.1.0-macos.zip` 6 MB; trình cài tự tải Node.js |
| Nói & Viết | Bước cài thứ hai (`Cai-dat-Noi-Viet.cmd`): tải `uv` (astral.sh hoặc winget), Python 3.12, thư viện từ PyPI. `engine/` sau khi cài: 639 MB (chỉ runtime, đo trên gói đã cài thật; venv có nhóm dev là 761 MB) |
| Mô hình Whisper | `small`, tải lần đầu dùng, nằm trong `du-lieu/` (cả thư mục 476 MB cùng dữ liệu học) |
| Tổng khi có Nói & Viết | khoảng 1,2 GB trên đĩa |
| Ký số | Không: Windows SmartScreen cảnh báo ("More info → Run anyway"); macOS phải chạy `bash` + kéo tệp `.command` vào Terminal |
| Cập nhật | Không tự động: người dùng tải gói mới, cài đè |
| Người dùng | Giao diện tiếng Việt; **một** người học mỗi máy; thêm bài học đi qua agent lập trình (Claude Code, Codex) hoặc nhập tay trong ứng dụng; chấm Speaking/Writing cần tài khoản Claude (MCP) hoặc khoá API |
| Cỡ mã | `js/` 40,8 nghìn dòng, `css/` 7,6 nghìn, `tools/` (không tính test) 57,3 nghìn, `engine/src` 14,3 nghìn |

Rào cản với một người học bất kỳ trong cộng đồng (xếp theo mức chặn):

1. **Gói chưa ký số**: cảnh báo bảo mật ở bước đầu tiên làm nhiều người bỏ cài.
2. **Nói & Viết cần mạng và khoảng 1 GB tải về** qua công cụ dòng lệnh, mô hình tải không có thanh tiến độ riêng.
3. **Thêm nội dung phụ thuộc agent lập trình**, chấm điểm phụ thuộc tài khoản Claude trả phí.
4. **Không có đường cập nhật**: bản sửa lỗi không tới được người đã cài.
5. **Giấy phép**: FFmpeg trong PyAV có thành phần GPL (libx264, libx265). Hiện mỗi máy tự tải PyAV từ PyPI nên gói Nhịp
   không phân phối lại FFmpeg; quyết định A1 chỉ cho phép bộ cài kèm FFmpeg trong phạm vi "bạn và người quen".

## Decision

1. **Giữ kiến trúc hiện tại** (web tĩnh + máy chủ Node cục bộ + bộ máy Python). Nó đúng mục tiêu offline, dữ liệu ở
   máy người học, không tài khoản; vấn đề phân phối không nằm ở khung giao diện.
2. **Gỡ rào cản cài đặt trước, theo thứ tự:**
   1. Ký số: Windows (ước tính: Azure Trusted Signing khoảng 10 USD/tháng, hoặc chứng chỉ OV), macOS ký + notarize
      (ước tính: Apple Developer Program 99 USD/năm). Kiểm giá trước khi mua.
   2. Một trình cài (Inno Setup, như ADR-006/Q2) có tuỳ chọn Nói & Viết, tải runtime Python dựng sẵn theo hệ điều hành
      từ GitHub Releases thay vì `uv` + PyPI trên máy người dùng; mô hình Whisper tải có tiến độ, kiểm SHA-256.
      **Điều kiện:** runtime dựng sẵn chứa FFmpeg GPL, nên phải quyết lại phạm vi A1 (phát hành công khai theo GPL v3,
      kèm nguồn tương ứng) hoặc dùng bản FFmpeg chỉ LGPL (phương án đã ghi trong PLAN_PHASE_2 mục 6).
   3. Ứng dụng tự kiểm bản mới trên GitHub Releases và báo cho người học (không cần khung desktop).
3. **Sẵn sàng cho cộng đồng** (sau bước 2): cách thêm bài học không cần agent lập trình (biểu mẫu nhập đề, đáp án
   trong ứng dụng đã có một phần), nói rõ khi nào cần tài khoản Claude, cân nhắc nhiều hồ sơ người học và giao diện
   tiếng Anh.
4. **Khung desktop: chưa đổi.** Nếu sau này cần cửa sổ ứng dụng thật, khay hệ thống, tự cập nhật nền thì chọn
   **Electron**, không chọn Tauri hay Flutter (lý do ở dưới).

## Options Considered

### Electron

- **Gỡ được:** `node.exe` đi kèm (Electron có sẵn Node), `tools/server.mjs` chạy trong tiến trình chính gần như
  nguyên vẹn; có cửa sổ riêng, khay, tự cập nhật (electron-updater), ký số qua electron-builder.
- **Thêm:** gói lớn hơn khoảng 60–80 MB mỗi hệ điều hành (ước tính, Chromium thay cho 90 MB Node hiện có); cần
  kiểm `node:sqlite` chạy trong bản Node của Electron; bỏ chế độ `file://` hay giữ song song.
- **Không gỡ:** ký số, runtime Python + mô hình, tài khoản Claude.

### Tauri

- **Gỡ được:** dùng webview của hệ điều hành nên vỏ chỉ vài MB.
- **Thêm:** máy chủ Node vẫn phải chạy bên cạnh (sidecar 90 MB, mất lợi thế dung lượng) hoặc viết lại máy chủ bằng
  Rust; cần Rust toolchain để dựng; YouTube nhúng lỗi 153 trong webview không gửi Referer (ADR-005).
- **Kết luận:** không hợp.

### Flutter

- **Thêm:** viết lại toàn bộ giao diện (khoảng 41 nghìn dòng JS, 7,6 nghìn dòng CSS) bằng Dart; mất chế độ nhấp đúp
  `index.html`; không giúp gì cho bộ máy Python và quy trình nội dung của agent.
- **Kết luận:** không.

### PWA (bản web cài được)

- **Gỡ được:** không cần trình cài cho phần sổ học, từ vựng, bài tập (dữ liệu ở trình duyệt như chế độ `file://`).
- **Không có:** SQLite, sao lưu máy chủ, Nói & Viết.
- **Kết luận:** hợp làm bản "dùng thử trên trình duyệt" cho cộng đồng, song song với bản cài.

## Consequences

- Làm được ngay, không đổi kiến trúc: kiểm bản mới, trình cài một bước, thanh tiến độ tải mô hình.
- Cần chi phí và quyết định của người học: ký số (tiền, tài khoản), phạm vi giấy phép FFmpeg trước khi phát hành
  runtime dựng sẵn công khai.
- Electron để ngỏ: xem lại khi bước 2 xong và có nhu cầu cửa sổ riêng hay tự cập nhật nền.
