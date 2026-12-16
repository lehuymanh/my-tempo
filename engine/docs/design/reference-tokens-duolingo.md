# Số đo tham chiếu: Duolingo (D0)

Đo ngày 05/12/2026 trên duolingo.com (trang chủ và trang `/courses`, chế độ sáng) bằng `getComputedStyle`
của phần tử và của lớp giả `::before`, cửa sổ 1024 px, tỉ lệ điểm ảnh 1,5. Kế hoạch:
[../luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md](../luu-tru/PLAN_0_8_AUTOGRADE_DUOLINGO.md) (B, D0). Chỉ lấy số đo; không dùng
logo, linh vật, hình minh họa hay font riêng của Duolingo (Feather, duolingo-sans).

Số đo trước của app (GOV.UK) vẫn ở [reference-tokens.md](reference-tokens.md); file đó thành lịch sử khi
D1 thay `DESIGN.md`.

## 1. Màu

| Vai trò | Giá trị | Đo ở | Tương phản trên trắng |
|---|---|---|---|
| Chữ chính | `#4b4b4b` | h1 trang chủ, h1 `/courses` | 8,7:1 |
| Chữ phụ | `#777777` | đoạn mô tả, "41.9M learners" | 4,5:1 |
| Nền trang | `#ffffff` | `body` (chế độ sáng) | |
| Nền khối nhạt | `#f7f7f7` | thẻ khóa học không bấm được | |
| Viền | `#e5e5e5`, 2 px | thẻ khóa học, nút phụ | |
| Xanh lá chính | `#58cc02`, vệt đáy `#58a700` | nút "Get started", chữ nhấn h2 | chữ trắng trên nền này 2,1:1 |
| Xanh dương | `#1cb0f6` | chữ nút phụ | 2,4:1 |
| Nền xanh nhạt | `#ddf4ff` | khối thông tin (đo ở lần trước, 05/12) | |

Chế độ tối của họ (đo nhầm trước khi đặt chế độ sáng, ghi lại để biết): nền `#131f24`, thẻ `#202f36`,
viền `#37464f`. App không làm chế độ tối.

## 2. Chữ

Font của họ: `feather` (tiêu đề lớn) và `duolingo-sans` cho mọi chữ khác: cả hai là font riêng.

| Kiểu | Cỡ / dòng / đậm | Đo ở |
|---|---|---|
| Tiêu đề trang chủ (h1) | 32 / normal / 700, `#4b4b4b` | trang chủ |
| Tiêu đề trang (h1) | 24 / 40 / 700 | `/courses` |
| Chữ nhấn lớn | 48 / normal / 700, `#58cc02`, Feather | h2 trang chủ |
| Chữ thường | 17 / 24 / 400, `#777777` | đoạn mô tả |
| Chữ phụ trong thẻ | 17 / 20 / 400, `#777777` | "41.9M learners" |
| Chữ nút | 15 / 700, IN HOA, giãn chữ 0,8 px | mọi nút |

## 3. Hình khối

- Bo góc: **12 px** cho nút, **16 px** cho thẻ (cả ảnh trong thẻ).
- Viền: **2 px** `#e5e5e5` cho thẻ và nút phụ.
- Bóng: không có bóng mờ. Nút có **vệt đặc phía dưới**: `0 4px 0` màu đậm hơn (nút chính), `0 2px 0
  #e5e5e5` (nút phụ). Thẻ không có bóng.
- Thẻ khóa học: đệm 12 / 12 / 24 px.

## 4. Component

| Component | Số đo |
|---|---|
| Nút chính | cao 50 px; đệm ngang 16 px; chữ trắng 15 px đậm 700, in hoa, giãn 0,8 px. Nền nằm ở lớp `::before` (phủ kín nút): `#58cc02`, bo 12 px, bóng `0 4px 0 #58a700`. Bản thân nút có viền đáy trong suốt 4 px chừa chỗ cho vệt đáy. |
| Nút phụ | cao 50 px; chữ `#1cb0f6`. Lớp `::before` lấn ra ngoài 2 px mỗi phía: nền trắng, viền 2 px `#e5e5e5`, bo 12 px, bóng `0 2px 0 #e5e5e5`. |
| Thẻ (khóa học) | viền 2 px `#e5e5e5`, bo 16 px, nền trắng (thẻ không bấm được: `#f7f7f7`), đệm 12 / 12 / 24 px; ảnh bo 16 px. |

## 5. Chưa đo được

- **Phần học sau đăng nhập** (`/learn`: thanh bên, thẻ bài học, thanh tiến độ, bảng xếp hạng): trang đòi
  đăng nhập. Nếu bạn đăng nhập Duolingo trong khung trình duyệt, tôi đo bổ sung.
- **Trạng thái hover / nhấn / focus của nút:** các file CSS của họ nằm trên miền khác (cloudfront), trình
  duyệt chặn đọc luật CSS (`cssRules`). Theo thói quen của Duolingo, khi nhấn, nút lún xuống bằng đúng vệt
  đáy và vệt đáy biến mất; app sẽ làm vậy và **ghi rõ là không đo**.
- Khung nội dung tối đa: trang chủ dùng ảnh tràn màn hình, không đo được một khung chung. Giữ đề xuất 1056 px
  ở plan B2.

## 6. Gán vào token của app (làm ở D1)

Đã duyệt ở mục E của plan: nút xanh đậm hơn cho đủ tương phản, liên kết xanh đậm hơn, chữ nút viết thường
như câu, font Nunito (SIL OFL 1.1, có tiếng Việt) thay font riêng của họ.

| Biến của app | Hiện tại (GOV.UK) | D1 (Duolingo) |
|---|---|---|
| `--color-text` | `#0b0c0c` | `#4b4b4b` |
| `--color-text-muted` | `#484949` | `#777777` |
| `--color-bg` | `#f4f8fb` | `#ffffff` |
| `--color-surface-muted` | `#f3f3f3` | `#f7f7f7` |
| `--color-border` | `#cecece` | `#e5e5e5` (2 px) |
| `--color-primary` (nút chính) | `#0f7a52` | `#2f7a00`, vệt đáy tối hơn (lệch có chủ đích: `#58cc02` chỉ 2,1:1) |
| màu nhấn lớn (mới) | | `#58cc02`: dấu tích, thanh tiến độ, chữ nhấn cỡ lớn |
| màu liên kết | `#1a65a6` | `#1077b0` (lệch có chủ đích: `#1cb0f6` chỉ 2,4:1) |
| nền khối thông tin | | `#ddf4ff` |
| `--radius-*` | 0 | nút 12 px, thẻ 16 px |
| bóng nút | `0 2px 0` | `0 4px 0` (nút chính), `0 2px 0 #e5e5e5` (nút phụ) |
| chữ thường | 19 / 25 px | 17 / 24 px |
| tiêu đề trang | 36 px | 32 px |
| nút | 44 px, chữ 19 px | 50 px nút chính, 44 px nút trong danh sách; chữ 15–17 px đậm, viết thường như câu |
| font | `"Segoe UI", Arial` | `Nunito`, lùi về `"Segoe UI", Arial` |

**Màn thi:** không đổi (biến riêng `--color-exam-*`, giữ giống máy thi ETS).
