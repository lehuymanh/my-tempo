# Kế hoạch: nâng cấp toàn bộ giao diện theo quy trình "taste"

Trạng thái: **tham chiếu C (GOV.UK Design System)**, bạn chọn và xác nhận lại ngày 04/12/2026. T0 xong
([design/reference-tokens.md](../design/reference-tokens.md)); T1 xong ([../DESIGN.md](../../DESIGN.md), token trong
`app.css`). T2 xong (`/styleguide.html`, component theo GOV.UK). T3 xong (thanh đầu trang, điều hướng,
thông báo). T4 xong (trang chủ). T5 xong (Xem lại Speaking). T6 xong (Xem lại và
Xem & sửa đề Writing). T7 xong (Cài đặt). T8 xong (Xem & sửa đề video,
kiểm tra mic, độ ổn định). T9 xong (test, README/CHANGELOG, báo cáo ở mục 6), chờ duyệt. Nối tiếp
[PLAN_UI_REDESIGN.md](PLAN_UI_REDESIGN.md) (hệ hiện tại) và [PLAN_UX_MCP.md](PLAN_UX_MCP.md) (Cài đặt,
lời nhắn Claude).

Yêu cầu gốc: "Nâng cấp toàn bộ giao diện với taste-skill", kèm quy trình 7 bước: viết style.md, dùng thư
viện component thật, chọn một website tham chiếu và dựng lại từng phần, ghi token chính xác, vòng review
tự động sau mỗi phần, lưu phần đã duyệt vào thư viện component riêng, (3D nếu cần).

## 0. Về các skill "taste"

Ba skill `ecc:taste`, `ecc:taste-application`, `ecc:taste-distillation` đều dành cho **video**: đo màu
thành LUT, đo nhịp cắt cảnh, sinh b-roll. Chúng không có gì cho giao diện web. Vì vậy kế hoạch giữ đúng
**quy trình** bạn gửi, nhưng làm bằng công cụ hợp với web:

| Bước của bạn | Làm bằng |
|---|---|
| 1. style.md | `DESIGN.md` ở gốc repo. impeccable tự đọc file này, nên mọi lần sửa giao diện sau đều theo nó. |
| 2. Thư viện component thật | Các component đang có trong `app.css` và `js/` (nút, thẻ, badge, toast, menu, dòng danh sách, bước, khối chấm điểm…), gom vào một trang `styleguide.html`. |
| 3. Một website tham chiếu, dựng từng phần | Bạn chọn ở mục 3. Dựng lại từng phần (thanh trên, khối "việc tiếp theo", danh sách đề…), không làm cả trang một lúc. |
| 4. Token chính xác | Mở trang tham chiếu trong trình duyệt, đọc `getComputedStyle` (cỡ chữ, độ đậm, màu, khoảng cách, bo góc, viền, bóng, độ rộng khung), ghi vào `docs/design/reference-tokens.md`, rồi gán vào biến `:root` của `app.css`. |
| 5. Vòng review tự động | Sau mỗi phần: chụp cùng cỡ màn hình bên cạnh tham chiếu; chạy `impeccable detect` (desktop + 375 px); `tests/test_ui_tokens.py` kiểm độ tương phản; checklist chữ / khoảng cách / màu / bố cục / chuyển động. Sửa và kiểm lại tới khi đạt. |
| 6. Lưu phần đã duyệt | Thêm vào `styleguide.html` (thư viện sống, mở trong app) và mục "Component" của `DESIGN.md`. |
| 7. 3D (Three.js) | Không làm: app luyện thi không cần, và thêm thư viện nặng. |

## 1. Phạm vi

- **Có:** trang chủ, Xem lại Speaking, Xem lại Writing, Xem & sửa đề Writing, Cài đặt, Đánh dấu mốc,
  Kiểm tra mic, Độ ổn định, cùng thanh trên và toast dùng chung.
- **Không:** màn thi (`exam.html`, `video-exam.html`, `writing-exam.html`). Màn thi phải giống đề thật
  ETS; chỉ được đổi nếu token dùng chung vô tình làm lệch, và khi đó phải giữ nguyên như cũ.
- Không thêm thư viện JS. Font chỉ dùng loại có giấy phép OFL/MIT/Apache (không GPL/LGPL/NC); nếu font
  của trang tham chiếu là font độc quyền, dùng font miễn phí gần nhất và ghi vào LICENSES.md.
- Không chép logo, hình minh họa hay chữ của trang tham chiếu: chỉ lấy số đo (cỡ, màu, khoảng cách).

## 2. Hiện trạng

- `app.css` 920 dòng, đã có token (53 biến: màu, khoảng cách 4–32 px, bo góc 6/10/14, chuyển động
  150–250 ms). Hệ hiện tại: tối giản kiểu Swiss, nền sáng, chàm `#4F46E5`, font hệ thống.
- Component có sẵn (dựng bằng `el()` trong `ui.js`): nút primary/secondary/quiet/danger/icon-only,
  thẻ `section.card`, badge trạng thái, toast có Hoàn tác, menu `actionMenu`, dòng danh sách đề/bài,
  khối "việc tiếp theo", bảng 11 ô, các bước có dấu xong (`setup-step`), khối hai cách chấm
  (`gradeWays`), khung lời nhắn (`askBlock`), bảng đường dẫn, vùng kéo thả file.
- Chưa có `DESIGN.md`, chưa có trang tổng hợp component, chưa có số đo của một trang tham chiếu cụ thể.

## 3. Chọn trang tham chiếu (cần bạn chọn)

Mỗi lựa chọn đổi cảm giác cả app. Tôi đề xuất **A**.

| | Trang | Hợp ở chỗ | Cần lưu ý |
|---|---|---|---|
| **A** | **Duolingo** (duolingo.com, phần học trên web) | Đúng tinh thần "thân thiện" bạn muốn: app luyện ngôn ngữ, nút to bo tròn, màu tươi, chữ tròn dễ đọc, từng bước rõ. | Font Feather là font riêng: thay bằng **Nunito** (OFL, có tiếng Việt). Giảm bớt màu cho trang dữ liệu (Xem lại, Đánh dấu mốc) để không rối. |
| **B** | **Linear** (linear.app) | Gọn, chính xác, mật độ cao; hợp các trang nhiều dữ liệu như Đánh dấu mốc, Xem lại. | Cảm giác "công cụ làm việc", ít thân thiện; trang chủ của họ tối, phải lấy số đo từ phần app sáng. |
| **C** | **GOV.UK Design System** (design-system.service.gov.uk) | Dễ dùng nhất cho người không rành máy: chữ to, nhãn rõ, lỗi ngay cạnh ô, kiểm tra truy cập kỹ; mã nguồn mở (MIT). | Trông nghiêm, ít "vui"; font Transport là font riêng (dùng font hệ thống thay). |

Bạn cũng có thể đưa một trang khác. Nếu trang cần đăng nhập, tôi chỉ đo phần công khai.

## 4. Các phase

Mỗi phase xong thì dừng, gửi ảnh trước/sau và chờ bạn duyệt.

**T0. Đo tham chiếu** (sau khi bạn chọn):
- Mở 3–4 trang của web tham chiếu ở 1280 px và 375 px.
- Đọc số đo của tiêu đề, chữ thường, nút, thẻ, ô nhập, danh sách, thanh trên, badge.
- Ghi vào `docs/design/reference-tokens.md` (bảng: thành phần → cỡ chữ / dòng / độ đậm / màu / padding
  / bo góc / viền / bóng), kèm ảnh chụp để đối chiếu.

**T1. DESIGN.md + token:**
- Viết `DESIGN.md`: phong cách, quy tắc màu (màu nào cho việc gì, mỗi khối tối đa một nút chính), thang
  chữ, thang khoảng cách, bo góc, bóng, chuyển động, nguyên tắc giao diện (tự chạy báo rõ, sửa tại chỗ,
  có Hoàn tác), điều cấm (emoji làm icon, chữ xám trên xám, màu rải rác ngoài token).
- Đổi **giá trị** các biến `:root` trong `app.css` theo số đo; giữ tên biến nên component không phải
  sửa.
- Thêm font nếu cần (tự host trong `static/fonts/`, không gọi Google Fonts vì app chạy offline).
- Kiểm lại tương phản bằng `test_ui_tokens.py`, rồi kiểm màn thi không đổi.

**T2. Thư viện component (`styleguide.html`):**
- Một trang trong app (không có trên thanh điều hướng, mở bằng `/styleguide.html`) hiện mọi component ở
  mọi trạng thái: thường, hover/focus, tắt, lỗi, rỗng, đang tải.
- Dựng component theo số đo T0 trên trang này trước, rồi mới áp vào các trang thật.

**T3–T8. Dựng lại từng phần, mỗi phần một vòng review:**
1. T3 thanh trên + điều hướng + toast (dùng ở mọi trang);
2. T4 trang chủ: "Hôm nay luyện gì?", việc tiếp theo, danh sách đề, bài đã làm, thêm đề;
3. T5 Xem lại Speaking: điểm, 3 việc nên luyện, 11 dòng câu, thanh nghe;
4. T6 Xem lại Writing và Xem & sửa đề Writing;
5. T7 Cài đặt (4 bước kết nối, Claude Code, API, bảng đường dẫn, thu âm);
6. T8 Đánh dấu mốc, Kiểm tra mic, Độ ổn định.

Vòng review của mỗi phần:
1. Chụp phần đó và phần tương ứng của web tham chiếu, cùng cỡ màn hình.
2. So theo checklist: chữ (cỡ, độ đậm, dòng), khoảng cách (giữa và trong khối), màu (đúng token, tương
   phản), bố cục (lưới, căn hàng, độ rộng), chuyển động (thời gian, giảm chuyển động).
3. Chạy `impeccable detect` ở desktop và 375 px; không còn lỗi P0–P1.
4. Lệch thì sửa rồi lặp lại từ bước 1. Đạt thì thêm vào `styleguide.html` và `DESIGN.md`.
5. Chạy e2e của trang đó.

**T9. Kết thúc:** chạy toàn bộ test (cả e2e), cập nhật README/CHANGELOG ("Chưa phát hành"), LICENSES (nếu
thêm font), ảnh trước/sau trong báo cáo.

## 5. Cần bạn quyết

1. **Trang tham chiếu:** ~~A, B~~ → **C (GOV.UK Design System)**, bạn chọn ngày 04/12/2026.
2. **Font:** chấp nhận tự host một font OFL (vd. Nunito cho A), hay giữ font hệ thống (Segoe UI)?
   Đề xuất: **tự host Nunito** nếu chọn A (khoảng 100–200 KB, có tiếng Việt).
3. **Mức đổi:** đổi cả cảm giác (màu chính, bo góc, font) theo tham chiếu, hay chỉ tinh chỉnh trên hệ
   chàm hiện tại? Đề xuất: **đổi theo tham chiếu**, vì bạn muốn nâng cấp toàn bộ.

Không có quyết định nào thuộc SPEC 14.1.

## 6. Kết quả (T9, 04/12/2026)

Mỗi ảnh: bên trái là CSS trước khi làm (bản trong git lúc bắt đầu), bên phải là CSS mới; cùng dữ liệu,
màn 1280×800 (thu nhỏ một nửa) và 375×812.

| Trang | Màn rộng | Điện thoại |
|---|---|---|
| Trang chủ | [home](../design/shots/home.png) | [home](../design/shots/home-mobile.png) |
| Xem lại Speaking | [review](../design/shots/review.png) | [review](../design/shots/review-mobile.png) |
| Xem lại Writing | [writing-review](../design/shots/writing-review.png) | [writing-review](../design/shots/writing-review-mobile.png) |
| Xem & sửa đề Writing | [writing-edit](../design/shots/writing-edit.png) | [writing-edit](../design/shots/writing-edit-mobile.png) |
| Cài đặt | [settings](../design/shots/settings.png) | [settings](../design/shots/settings-mobile.png) |
| Xem & sửa đề video | [marker](../design/shots/marker.png) | [marker](../design/shots/marker-mobile.png) |
| Kiểm tra mic | [mic-check](../design/shots/mic-check.png) | [mic-check](../design/shots/mic-check-mobile.png) |
| Màn thi (không đổi) | [exam](../design/shots/exam.png) | |

![Trang chủ trước và sau](../design/shots/home.png)

Kiểm tra:
- `impeccable detect` sạch ở mọi trang trên, desktop và 375 px, trừ 3 cảnh báo cố ý ở Xem & sửa đề video
  (nút −0,5 s / +0,5 s / Đặt ở đây lặp lại cho từng mốc).
- Style tính được của từng phần tử trong 3 màn thi giống hệt bản trước: 0 khác biệt.
- Không thêm thư viện hay font (giữ Segoe UI), nên LICENSES.md không đổi.

Còn lại (nhỏ, chưa làm):
- Xem & sửa đề Writing: câu "Chọn một ảnh…" vẫn hiện khi tài liệu không có ảnh; khung cắt tranh vẽ màu
  chàm cũ vì màu viết trong JS.
- Xem & sửa đề video: mỗi mốc Bắt đầu/Kết thúc chia hai dòng vì cột hẹp.
- Cài đặt: hướng dẫn trong các bước vẫn là chữ 16 px.
