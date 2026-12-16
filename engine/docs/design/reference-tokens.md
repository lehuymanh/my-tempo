# Số đo tham chiếu: GOV.UK Design System (T0)

Đo ngày 04/12/2026 trên design-system.service.gov.uk (GOV.UK Frontend v5, giao diện mới 2025) bằng
`getComputedStyle` và đọc luật CSS của trang, cửa sổ 1000 px (desktop, ≥ 641 px) và 375 px (điện thoại).
Kế hoạch: [../luu-tru/PLAN_TASTE_UI.md](../luu-tru/PLAN_TASTE_UI.md). Chỉ lấy số đo; không dùng logo vương miện, font GDS
Transport (font riêng) hay chữ của họ.

Ghi chú đo: màn hình đo có tỉ lệ điểm ảnh 1,5 nên viền hiện thành 0,67 / 2,67 / 4,67 px. Giá trị CSS gốc
lần lượt là 1 / 3 / 5 px (đã đối chiếu với luật CSS).

## 1. Màu

| Vai trò | Giá trị | Dùng ở |
|---|---|---|
| Chữ chính | `#0b0c0c` | mọi chữ, viền ô nhập |
| Chữ phụ | `#484949` | gợi ý (hint), chữ mô tả |
| Nền trang | `#f4f8fb` | `govuk-template`, thanh điều hướng dịch vụ, chân trang |
| Nền khối | `#ffffff` | nội dung chính |
| Nền xám nhạt | `#f3f3f3` | nút phụ, đầu thẻ tóm tắt |
| Viền | `#cecece` | đường kẻ danh sách, bảng, thẻ, khối chèn |
| Viền thanh điều hướng | `#8eb8dc` | đáy thanh điều hướng dịch vụ |
| Xanh thương hiệu | `#1d70b8` | thanh đầu trang (header), banner thông báo |
| Liên kết | `#1a65a6` | link, nút "Thay đổi", tóm tắt của `details` |
| Hành động chính | `#0f7a52`, hover `#0b5c3e`, bóng `#083d29` | nút chính (xanh lá) |
| Nút phụ | nền `#f3f3f3`, hover `#cecece`, bóng `#858686`, chữ `#0b0c0c` | |
| Lỗi / cảnh báo | `#ca3535`, bóng `#651b1b` | nút cảnh báo, viền tóm tắt lỗi, thông báo lỗi |
| Focus | nền `#ffdd00`, chữ `#0b0c0c` | mọi thứ đang được chọn bằng bàn phím |

Tag (badge), chữ trên nền:

| Tag | Chữ | Nền |
|---|---|---|
| mặc định (xanh dương) | `#0f385c` | `#d2e2f1` |
| xanh lá | `#083d29` | `#cfe4dc` |
| vàng | `#7a3c1c` | `#ffee80` |
| cam | `#7a3c1c` | `#fde4d7` |
| đỏ | `#651b1b` | `#f4d7d7` |
| xám | `#0b0c0c` | `#cecece` |
| tím | `#2a1950` | `#ddd6ec` |
| ngọc | `#0b4144` | `#d0e6e7` |
| hồng | `#651b3e` | `#f4d7e5` |

## 2. Chữ

Font của họ: `"GDS Transport", arial, sans-serif`. Bản thân họ lùi về Arial khi không có font riêng.

| Kiểu | Desktop (cỡ / dòng / đậm) | Điện thoại | Lề dưới (desktop / đt) |
|---|---|---|---|
| Tiêu đề XL (h1) | 48 / 50 / 700 | 32 / 35 | 50 / 30 |
| Tiêu đề L | 36 / 40 / 700 | 27 / 30 | 30 / 20 |
| Tiêu đề M (h2) | 24 / 30 / 700 | 21 / 25 | 20 / 15 |
| Tiêu đề S | 19 / 25 / 700 | 19 / 25 | 20 / 15 |
| Chữ thường (body) | 19 / 25 / 400 | 19 / 25 | 20 / 15 |
| Chữ nhỏ (body-s) | 16 / 20 / 400 | 16 / 20 | 20 / 15 |
| Gợi ý (hint) | 19 / 25 / 400, `#484949` | | 15 |
| Thông báo lỗi | 19 / 25 / 700, `#ca3535` | | 15 |
| Nút | 19 / 19 / 400 | | |
| Tag | 19 / 25 / 400 | | |

Độ rộng đọc: h1 tối đa 720 px; cột nội dung chính khoảng 2/3 khung (622–658 px).

## 3. Khoảng cách, khung, hình khối

- Thang khoảng cách (px): **5, 10, 15, 20, 25, 30, 40, 50, 60**.
- Khung: tối đa **960 px**; lề hai bên 15 px (điện thoại), 30 px (≥ 641 px), tự căn giữa từ 1020 px.
- Vùng nội dung: đệm trên và dưới 20 px (điện thoại), 40 px (desktop).
- Bo góc: **0** ở mọi nơi (tag 1 px, biểu tượng cảnh báo tròn 50%).
- Viền: 1 px `#cecece` (danh sách, bảng, thẻ); 2 px `#0b0c0c` (ô nhập); 5 px màu nhấn (banner, tóm tắt
  lỗi, gạch dưới mục điều hướng đang chọn); 10 px `#cecece` bên trái (khối chèn); 5 px `#cecece` bên trái
  (nội dung `details`).
- Bóng: không có bóng mờ. Nút chỉ có một vệt đặc 2 px phía dưới (`0 2px 0` màu đậm hơn).
- Chuyển động: hầu như không có (không fade, không trượt).

## 4. Component

| Component | Số đo |
|---|---|
| Thanh đầu trang | cao 60 px, nền `#1d70b8`, chữ trắng 16 px; logo đệm 16/12 px |
| Điều hướng dịch vụ | nền `#f4f8fb`, viền đáy 1 px `#8eb8dc`; mục 19 px, đệm 15 px trên/dưới; mục đang chọn gạch dưới 5 px `#1a65a6` (điện thoại: vạch trái 5 px); link gạch chân |
| Nút chính | 19 px; đệm 8 / 10 / 7 px; viền 2 px trong suốt; cao 38 px; nền `#0f7a52`; bóng `0 2px 0 #083d29`; lề dưới 32 px; điện thoại rộng 100% |
| Nút phụ | như trên, nền `#f3f3f3`, chữ `#0b0c0c`, bóng `#858686` |
| Nút cảnh báo | nền `#ca3535`, bóng `#651b1b` |
| Focus của nút | nền `#ffdd00`, chữ `#0b0c0c`, bóng `0 2px 0 #0b0c0c` |
| Ô nhập | 19 / 25 px; đệm 5 px; viền 2 px `#0b0c0c`; cao 40 px; focus: viền ngoài 3 px `#ffdd00` + viền trong 2 px `#0b0c0c` |
| Nhãn ô nhập | nhãn thường 19 px đậm; nhãn kiểu trang 36 / 40 px đậm, lề dưới 15 px |
| Tag | đệm 2 / 8 / 3 px; bo 1 px; tối đa 160 px |
| Danh sách tóm tắt | dòng cách nhau bằng viền 1 px `#cecece`; khóa đậm, đệm 10 / 20 / 10 / 0; cột khóa khoảng 30% |
| Thẻ tóm tắt | viền 1 px `#cecece`; đầu thẻ nền `#f3f3f3`, đệm 15 / 20 px, tiêu đề 19 px đậm; thân đệm 15 / 20 px; lề dưới 30 px |
| Banner thông báo | viền 5 px `#1d70b8` (thành công `#0f7a52`); đầu banner nền màu đó, chữ trắng 19 px đậm, đệm 2 / 20 / 5 px; thân nền trắng, đệm 20 px |
| Tóm tắt lỗi | viền 5 px `#ca3535`; đệm 20 px; tiêu đề 24 / 30 px đậm |
| Khối chèn | viền trái 10 px `#cecece`; đệm 15 px; lề 30 px trên/dưới |
| Chữ cảnh báo | biểu tượng "!" tròn 35 px, nền `#0b0c0c`, chữ trắng; nội dung 19 px đậm, thụt 45 px |
| Mở rộng (`details`) | tóm tắt là link `#1a65a6` có tam giác, thụt 25 px; nội dung viền trái 5 px `#cecece`, đệm 15 / 0 / 15 / 20 |
| Danh sách việc (task list) | mỗi việc đệm 10 px trên/dưới, viền 1 px `#cecece`; trạng thái bên phải là chữ hoặc tag |
| Bảng | tiêu đề cột 19 px đậm; ô đệm 10 / 20 / 10 / 0; viền đáy 1 px `#cecece` |
| Khối kết quả (panel) | nền `#0f7a52`, chữ trắng; đệm 35 px; tiêu đề 48 / 50 px đậm; thân 36 / 40 px |

## 5. Đề xuất gán vào token của app (làm ở T1, chờ duyệt)

Giữ tên biến hiện có trong `app.css`, chỉ đổi giá trị:

| Biến của app | Hiện tại | Đề xuất (GOV.UK) |
|---|---|---|
| `--color-bg` | `#f8fafc` | `#f4f8fb` |
| `--color-surface` | `#ffffff` | `#ffffff` |
| `--color-surface-muted` | `#f1f5f9` | `#f3f3f3` |
| `--color-text` | `#0f172a` | `#0b0c0c` |
| `--color-text-muted` | `#475569` | `#484949` |
| `--color-border` | `#e2e8f0` | `#cecece` |
| `--color-border-strong` | `#cbd5e1` | `#0b0c0c` (ô nhập) |
| `--color-primary` (nút chính) | `#4f46e5` | `#0f7a52`, hover `#0b5c3e` |
| màu liên kết (mới) | dùng `--color-primary` | `#1a65a6` |
| thanh đầu trang (mới) | trắng | `#1d70b8`, chữ trắng |
| `--color-success` / soft | `#15803d` / `#dcfce7` | `#083d29` / `#cfe4dc` |
| `--color-warning` / soft | `#92400e` / `#fef3c7` | `#7a3c1c` / `#ffee80` |
| `--color-danger` / fill / soft | `#b91c1c` / `#dc2626` / `#fef2f2` | `#651b1b` / `#ca3535` / `#f4d7d7` |
| `--focus` | vòng chàm mờ | nền `#ffdd00` + gạch `#0b0c0c` (theo GOV.UK) |
| `--radius-*` | 6 / 10 / 14 px | 0 (tag 1 px) |
| `--shadow` | bóng mờ | không (nút: `0 2px 0` đậm) |
| `--space-*` | 4–32 px | 5, 10, 15, 20, 25, 30, 40, 50, 60 |
| chữ thường | 16 px / 1,5 | 19 / 25 px |
| `main` max-width | 1000 px | 960 px |

**Hai chỗ đề nghị lệch có chủ đích so với GOV.UK:**

1. **Nút cao 44 px** (GOV.UK 38 px), vì quy tắc của app là vùng bấm tối thiểu 44 × 44 px
   (PLAN_UI_REDESIGN §3).
2. **Font:** GDS Transport là font riêng. Bản thân GOV.UK lùi về **Arial**, nhưng trên Windows Segoe UI
   hiển thị tiếng Việt có dấu đẹp hơn. Đề xuất giữ font hệ thống `"Segoe UI", Arial, sans-serif` để không
   phải tự host font.

**Màn thi:** không đổi. Các màn thi có biến riêng (`--color-exam-*`). T1 sẽ kiểm chúng không bị token
mới làm lệch.
