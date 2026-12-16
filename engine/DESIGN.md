# DESIGN.md: hệ giao diện của Luyện TOEIC

Nguồn sự thật cho mọi trang **ngoài màn thi**. Mọi lần sửa giao diện đọc file này trước. Tham chiếu:
**GOV.UK Design System**, số đo ở [docs/design/reference-tokens.md](docs/design/reference-tokens.md); kế
hoạch ở [docs/luu-tru/PLAN_TASTE_UI.md](docs/luu-tru/PLAN_TASTE_UI.md). Thay cho §3 của
[docs/luu-tru/PLAN_UI_REDESIGN.md](docs/luu-tru/PLAN_UI_REDESIGN.md).

## 1. Phong cách

Rõ ràng trước, đẹp sau, giống một dịch vụ công tốt: chữ to, nhãn nói đúng việc, mỗi trang một việc
chính, không trang trí. Người dùng là học viên Việt Nam luyện thi một mình trên laptop Windows; họ cần
biết ngay **làm gì tiếp**, **kết quả ra sao**, **sửa ở đâu**.

- Nền xám xanh rất nhạt, khối nội dung trắng, góc vuông, viền mảnh, không bóng mờ.
- Một màu cho hành động (xanh lá), một màu cho liên kết và thương hiệu (xanh dương), vàng chỉ để báo
  đang focus.
- Hầu như không có chuyển động: trạng thái đổi ngay, chỉ giữ chuyển màu ngắn khi hover.

**Màn thi** (`body.exam-page`: `exam.html`, `video-exam.html`, `writing-exam.html`) **không theo file
này**. Màn thi bắt chước đề thật ETS và giữ bộ giá trị riêng trong `app.css` (khối `.exam-page`).

## 2. Màu (token trong `:root` của `app.css`)

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--color-text` | `#0b0c0c` | chữ chính, viền ô nhập |
| `--color-text-muted` | `#484949` | gợi ý, chữ mô tả, ngày giờ |
| `--color-bg` | `#f4f8fb` | nền trang |
| `--color-surface` | `#ffffff` | thẻ, khối nội dung |
| `--color-surface-muted` | `#f3f3f3` | nút phụ, đầu thẻ, dòng được chọn |
| `--color-border` | `#cecece` | đường kẻ, viền thẻ, bảng |
| `--color-border-strong` | `#0b0c0c` | viền ô nhập |
| `--color-primary` / `-hover` | `#0f7a52` / `#0b5c3e` | nút hành động chính (mỗi khối tối đa một) |
| `--color-primary-shadow` | `#083d29` | vệt 2 px dưới nút chính |
| `--color-link` / `-hover` | `#1a65a6` / `#0f385c` | liên kết, nút chữ |
| `--color-brand` | `#1d70b8` | thanh đầu trang, banner thông tin |
| `--color-focus` / `--color-on-focus` | `#ffdd00` / `#0b0c0c` | trạng thái focus bàn phím |
| `--color-success` / `-soft` | `#083d29` / `#cfe4dc` | đã xong, sẵn sàng |
| `--color-warning` / `-soft` | `#7a3c1c` / `#ffee80` | cần xem |
| `--color-danger` / `-fill` / `-soft` | `#651b1b` / `#ca3535` / `#f4d7d7` | lỗi, xóa, đang ghi âm |

Quy tắc:

1. Không viết mã màu ngoài `:root` (test `test_ui_tokens.py` chặn).
2. Mọi cặp chữ/nền đạt tương phản ≥ 4,5:1 (test kiểm).
3. Trạng thái luôn có **chữ** (và icon nếu có), không chỉ dựa vào màu.
4. Xanh lá chỉ cho hành động chính và "đã xong"; liên kết luôn xanh dương có gạch chân.

## 3. Chữ

Font hệ thống `"Segoe UI", Arial, sans-serif`. GOV.UK dùng GDS Transport, một font riêng, và chính họ
lùi về Arial; Segoe UI hiển thị tiếng Việt có dấu tốt hơn trên Windows.

| Kiểu | Desktop | Điện thoại (< 641 px) | Độ đậm |
|---|---|---|---|
| Tiêu đề trang (h1) | 36 / 40 px | 27 / 30 px | 700 |
| Tiêu đề khối (h2) | 24 / 30 px | 21 / 25 px | 700 |
| Tiêu đề nhỏ (h3) | 19 / 25 px | 19 / 25 px | 700 |
| Chữ thường | 19 / 25 px | 19 / 25 px | 400 |
| Chữ nhỏ (`.small`, ghi chú) | 16 / 22 px | 16 / 22 px | 400 |

Chữ nhỏ dùng dòng 22 px thay vì 20 px của GOV.UK: tiếng Việt có dấu cần thoáng hơn (lệch có chủ đích). Dòng đọc tối đa khoảng 68 ký tự. Số liệu dùng chữ số đều (`tabular-nums`).

## 4. Khoảng cách, khung, hình khối

- Thang khoảng cách: `--space-1` 5, `-2` 10, `-3` 15, `-4` 20, `-5` 25, `-6` 30, `-8` 40 px.
- Khung nội dung tối đa 960 px; lề 15 px (điện thoại) / 30 px.
- Bo góc: 0. Chỉ dấu tròn (bước, chấm trạng thái) dùng `--radius-pill`.
- Viền: 1 px `--color-border` cho thẻ và đường kẻ; 2 px `--color-border-strong` cho ô nhập; 5 px màu nhấn
  cho banner và khối cần chú ý.
- Không bóng mờ trên trang. Nút có vệt đặc 2 px phía dưới. Menu nổi và hộp thoại có viền 1 px và một
  bóng duy nhất `--shadow-raised` để tách khỏi nền.
- Vùng bấm tối thiểu 44 × 44 px (lệch có chủ đích: GOV.UK để nút cao 38 px).

## 5. Nguyên tắc giao diện

1. **Tự chạy, báo rõ:** việc máy làm được thì làm ngay; luôn nói đang làm gì và kết quả.
2. **Sửa tại chỗ:** nút chữ rõ ngay cạnh chỗ cần sửa; phím tắt chỉ là đường tắt.
3. **Không sợ bấm nhầm:** tự lưu và có Hoàn tác; chỉ xóa hẳn mới hỏi lại.
4. **Một việc chính mỗi khối:** tối đa một nút xanh lá; việc phụ dùng nút phụ hoặc liên kết.
5. **Lỗi ngay cạnh chỗ sai**, chữ đậm đỏ; tóm tắt lỗi ở đầu khối khi có nhiều lỗi.
6. **Thứ gì gửi lên mạng thì nói rõ** trước khi gửi (SPEC 14.2).

Điều cấm: emoji làm icon; chữ xám trên nền xám; nhiều nút chính trong một khối; hiệu ứng trang trí (gradient,
kính mờ, bóng lớn); chữ tiếng Anh trên giao diện (trừ màn thi và chữ đang dạy).

## 6. Component

Thư viện sống: `/styleguide.html` (T2). Mỗi component đã duyệt được ghi ở đây kèm tên lớp CSS.

Đã duyệt ở T2 (mọi luật nằm trong khối "GOV.UK components" của `app.css`, khoanh bằng
`body:not(.exam-page)`):

| Component | Lớp / cách dựng | Quy tắc |
|---|---|---|
| Nút chính | `button.primary`, `a.button.primary` | nền `--color-primary`, chữ trắng 19 px, vệt `0 2px 0 --color-primary-shadow`; tối đa một nút mỗi khối |
| Nút phụ | `button`, `a.button` | nền `--color-surface-muted`, vệt `--color-secondary-shadow`; hover `--color-surface-pressed` |
| Nút xóa | `.danger` | nền `--color-danger-fill`, vệt `--color-danger`; chỉ cho việc xóa |
| Nút chữ | `.quiet` | màu liên kết, gạch chân; `.quiet.icon-only` không gạch (nút ⋯) |
| Mọi nút | | cao 44 px, góc vuông, focus nền vàng + vệt đen 2 px, nhấn xuống 2 px; tắt thì mờ 50% |
| Liên kết | `a` trong nội dung | `--color-link`, gạch chân 1 px, hover gạch 3 px, focus nền vàng |
| Ô nhập | `input`, `select`, `textarea` | viền 2 px `--color-border-strong`, cao 44 px; focus viền ngoài 3 px vàng + viền trong 2 px |
| Nhãn trạng thái | `.chip` / `.badge` + `ok` `warn` `rec` `accent` | 16 px, đệm 2/8/3, bo 1 px; xanh lá xong, vàng cần xem, đỏ lỗi, xanh dương đang chạy, xám là loại |
| Thẻ | `section.card` | nền trắng, viền 1 px, không bóng, góc vuông |
| Việc tiếp theo | `.next` > `.next-block` (`.next-kicker`, `.next-title`) | khối đầu là banner thông báo GOV.UK: viền 5 px `--color-brand`, đầu banner nền xanh chữ trắng 19 px đậm; khối sau là thẻ tóm tắt: đầu thẻ nền `--color-surface-muted`; tiêu đề 24 px đậm |
| Nút bắt đầu | `a.button.primary.start` + icon `chevron-right` | 24 px đậm, mũi tên bên phải; chỉ một nút trên trang chủ |
| Mở rộng | `details` > `summary` (vd. `.exam-board`) | tóm tắt là liên kết có tam giác; nội dung viền trái 5 px `--color-border` |
| Vùng kéo thả file | `.vi-zone` | nền trắng, viền nét đứt 2 px `--color-secondary-shadow`; khi kéo file vào: viền `--color-link`, nền `--color-info-soft` |
| Trường nhập | `.vi-field` > `label` + ô | nhãn 19 px đậm phía trên ô |
| Danh sách | `ul.list` > `li` (`.what`, `.title`, `.meta`, `.actions`) | dòng cách bằng viền 1 px; tên 19 px đậm; nút trong dòng là nút phụ không icon (nút xanh dành cho khối "việc tiếp theo"); xóa là nút chữ đỏ |
| 11 ô đề video | `.board-cells` > `a.cell.ok/review/pending/missing` | màu theo trạng thái, luôn kèm chữ |
| Các bước | `ol.setup-steps` > `li.setup-step(.done)` | kiểu step-by-step GOV.UK: dấu tròn 35 px viền 2 px có số (xong: dấu tích, viền `--color-success`), nối bằng vạch dọc 2 px `--color-border`; tiêu đề bước 19 px đậm |
| Xem trước lời nhắn | `details.ask-preview`, `details.manual` | như Mở rộng: liên kết 19 px có tam giác, nội dung vạch trái 5 px |
| Khối lệnh | `pre.command`, `pre` trong hai khối trên | mono 14/20 px, nền `--color-surface-muted`, không viền, góc vuông |
| Nhóm cài đặt | `h2.settings-group` | kiểu caption GOV.UK: 19 px thường, `--color-text-muted`, không viết hoa |
| Bảng đường dẫn | `table.paths` | summary list GOV.UK: tên 19 px đậm, đường dẫn mono 14 px, ghi chú 16 px; viền 1 px dưới mỗi dòng; nút chữ Chép / Mở thư mục; điện thoại: mỗi dòng xếp dọc |
| Thông báo | `toast()` trong `ui.js` | nền `--color-toast`, nút Hoàn tác vàng |
| Menu ⋯ | `actionMenu()` trong `menu.js` | |
| Thanh đầu trang | `header.top` > `.brand` | dải `--color-brand` cao 60 px, tên app trắng 24 px đậm; chữ thẳng hàng với nội dung (khung 960 px) |
| Điều hướng | `nav.main-nav` trong `header.top` | nền `--color-bg`, viền đáy 1 px `--color-primary-soft-strong`; link 19 px không gạch chân (hover gạch 3 px); trang đang mở gạch dưới 5 px (điện thoại: vạch trái 5 px, lưới 2 cột); icon ẩn |
| Khối điểm | `.score-block` (`.score-range .big`, `.priorities` có h2 19 px) | kiểu "inset text" GOV.UK: nền trắng, vạch trái 5 px `--color-brand`; khoảng điểm 48 px đậm (điện thoại 36), là số to duy nhất trang; nhãn "ước tính" đậm |
| Mời chấm | `.grade-invite` > `.grade-way` | cùng kiểu inset với khối điểm; tiêu đề 24 px; hai cách chấm cách nhau bằng viền 1 px |
| Dòng câu | `details.qrow` > `summary` (`.qrow-name`, `.qrow-chips`, `.listen`, `.qrow-caret`) | như dòng "summary list": viền 1 px trên/dưới, tên câu 19 px đậm màu liên kết, mũi tên màu liên kết; điện thoại: tên + Nghe + mũi tên một hàng, nhãn xuống hàng dưới |
| Mở rộng trong Xem lại | `details` trong `.score-block`, `.qrow-body` | tóm tắt là liên kết 19 px có tam giác; nội dung có vạch trái 5 px `--color-border` liền mạch |
| Thanh nghe | `#answer-bar.answer-bar` | ghim đáy, nền trắng, viền trên 2 px `--color-text`, không bóng |
| Bài làm Writing | `.w-label` + `.w-answer` (`mark.w-err`) | nhãn 19 px đậm; bài 19/30 px trên nền `--color-surface-muted`, vạch trái 5 px `--color-border`; lỗi tô `--color-danger-soft` + gạch sóng đỏ |
| Tab câu | `.we-tabs` > `button.we-tab` (`.gap`, `aria-selected`) | tab GOV.UK: tab đóng nền `--color-surface-muted`, chữ liên kết gạch chân 19 px; tab mở nền trắng, viền 1 px nối liền khung, chữ đen không gạch; chấm vàng = câu còn thiếu |
| Ô chọn ảnh | `button.we-thumb` | ô trắng viền 1 px, không vệt 2 px; hover viền `--color-link` |
| Bước kiểm tra mic | `ol.steps` > `li` > `h2` | như Các bước: dấu tròn 35 px có số, vạch dọc nối; tiêu đề 24 px (điện thoại 19); thanh mức âm vuông, viền 2 px |
| Bảng kết quả | `table.results` | bảng GOV.UK 16/22 px, đầu cột đậm, viền 1 px dưới mỗi dòng; điện thoại cuộn ngang |
| Chọn câu (video) | `#qtabs` > `button.qtab(.done, .active)` | ô vuông nền trắng viền 1 px, số đậm màu liên kết, dấu tích khi có đoạn đề; câu đang mở nền `--color-text` chữ trắng |
| Đoạn (video) | `.seg-block(.sample, .teacher)` | inset: nền trắng, vạch trái 5 px cùng màu trục thời gian (xanh lá đoạn đề, đỏ trả lời mẫu, xanh đậm giáo viên); nút −0,5 s / +0,5 s / Đặt ở đây là nút chữ 16 px |
| Cột video | `.marker-left` | màn rộng: đứng yên khi cuộn cột sửa bên phải |
| Hai ô việc tiếp theo (0.7) | `.next` > `.next-block` | cùng khung viền 1 px, vạch trái 5 px (ô "Thi tiếp" vạch `--color-brand`, đầu ô nền xanh), tiêu đề 24 px tối đa 3 dòng, nút luôn ở đáy |
| Cột nút ở danh sách đề | `.exam-actions` (`.slot-empty`) | lưới 4 cột cố định: Làm bài · Luyện câu · Xem & sửa đề · ⋯; ô trống vẫn giữ chỗ để các hàng thẳng cột |
| Chọn câu luyện | `.practice-grid` > `details.practice-exam` + `.practice-queue` | trái: mỗi đề một thẻ mở rộng, mỗi phần là `fieldset` có `legend` 19 px đậm, ô đánh dấu 24 px kèm "Luyện ngay"; phải: thẻ "Danh sách luyện" dính khi cuộn, nút xanh duy nhất "Bắt đầu luyện" |
| Đoạn mở đầu | `p.lead` | 19/25 px, tối đa 68 ký tự |
| Nút có style riêng | thông báo, menu ⋯, tab, từ trong bản chép lời, công cụ đoạn video | giữ style riêng, không có vệt 2 px |
