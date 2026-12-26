# ADR-008: Linh vật đi dạo trong Nhịp: một ngoại lệ có chủ ý, không điểm thưởng, nấp trong phòng thi

**Status:** Accepted (2026-12-26). Người học yêu cầu (2026-12-25): "linh vật tự do nhảy và chuyển động trong khung hoạt động
của app, người dùng có thể kéo thả linh vật sang vị trí khác để tập trung học. có cài đặt tắt trong cấu hình hoặc chuột phải
vào linh vật". Đủ tám con vật; mở đầu là Két.
**Deciders:** người học (chủ dự án).
**Liên quan:** ADR-001 (script cổ điển, chạy ở `file://`), ADR-005 và ADR-006 mục 6 (màn thi không hoạt ảnh),
`docs/khoa-hoc-hoc-tap.md` (không thưởng ngoài, không trách móc).

## Context

- Nhịp là sổ học một người, mặc định tĩnh để dễ tập trung. Người học muốn một bạn đồng hành vui mắt, đi lại trong khung
  làm việc, nhưng tự tay dời được (kéo thả) và tắt được ngay (cài đặt, chuột phải).
- Thêm một thứ luôn chuyển động lên màn hình học là **ngoại lệ có chủ ý** so với tinh thần "tĩnh, tập trung" của app và với
  ADR-005/006. Ngoại lệ này chỉ đúng khi đi kèm các giới hạn dưới đây.
- Trang mẫu chạy được (do người học thử) đã có hình, tiếng, nhạc và luật hành vi; ADR này ghi cách đưa vào Nhịp.

## Decision

1. **Chỉ vì người học yêu cầu, và người học nắm công tắc.** Mặc định bật (đã được chốt), tắt ở Cài đặt → Linh vật hoặc chuột
   phải vào con vật. Mọi lệnh của menu chuột phải đều có ở Cài đặt (người dùng bàn phím không mất gì). Tắt bằng menu thì có
   toast kèm **Hoàn tác**; "Ẩn tới ngày mai" tính theo ngày của Nhịp (`TA.util.todayISO`), qua nửa đêm tự hiện lại.
2. **Không điểm thưởng, huy hiệu, chuỗi ngày, lời trách hay nhắc nhở.** Linh vật không đọc dữ liệu học (không đụng
   `reviewLog`, `TA.srs`, thống kê); không có hàm nào đếm hay đo việc học. Con vật chỉ đi, nhảy, kêu khi được chạm. Test
   `tools/tests/linh-vat.test.mjs` giữ ranh giới này (không các từ thưởng, trách, không tham chiếu dữ liệu học).
3. **Nấp hẳn trong phòng thi.** Khi `TA.router.isExamLocked()` đúng (Thi thật, phòng luyện Nói và Viết), khi đang ghi âm
   chép chính tả (nút ghi `[data-shadow-rec][aria-pressed="true"]`), và khi in (`@media print`): con vật bị `hidden`, dừng
   hẹn giờ và `requestAnimationFrame`, không phát tiếng. Ra khỏi phòng thì hiện lại. Đây là cách giữ ADR-005 và ADR-006 mục 6:
   màn thi vẫn tĩnh hoàn toàn.
4. **Ba mức chuyển động** theo `TA.motion.level()` (cũng tôn trọng `prefers-reduced-motion`): Đầy đủ đi dạo, nhảy, rơi theo vật
   lý; Nhẹ ngồi yên, chỉ thở và chớp mắt (thả ra thì đặt thẳng xuống mép bên dưới); Tắt đứng yên hẳn (CSS `animation: none`).
   Cửa sổ hẹp hơn 720 px: cỡ Nhỏ, ngồi yên ở mép dưới trên thanh điều hướng.
5. **Không cản việc học.**
   - Nằm ngoài `.page` (`.page` giữ `transform` sau hoạt ảnh `page-in`, phần tử `fixed` bên trong sẽ bị neo sai), lớp
     `z-index` bằng `--z-overlay - 1`: hộp thoại, panel, palette, menu mở thì con vật nằm dưới.
   - Vùng bắt chuột chỉ sát thân (`.linh-vat__bat`); khung vẽ `pointer-events: none`, vùng trong suốt không chặn bấm.
   - Tự chọn chỗ đậu thì bỏ chỗ mà khung con vật đè lên phần tử bấm được hoặc ô nhập (`document.elementsFromPoint` vài điểm
     trên thân); người học tự thả thì chấp nhận mọi chỗ. Đang gõ chữ thì dừng ở bước kế và ngồi yên.
   - Ngồi yên thì không còn `requestAnimationFrame` (chỉ hẹn giờ một lần); tab ẩn thì dừng vòng.
   - `aria-hidden="true"`, `tabindex="-1"`.
6. **Đậu trên thẻ thật.** Mép là mép trên của các thẻ có thật đang nhìn thấy (`.card`, bảng, khung… trong `#app-main`) và mép dưới
   khung (trên `.tabbar` khi có). Cuộn trang thì con vật theo thẻ; thẻ ra khỏi màn hình, đổi trang, vẽ lại thì thẻ cũ biến mất và
   con vật rơi êm xuống mép khác (không giật về góc).
7. **Nạp và lưu.**
   - Mã: `js/domain/linh-vat.js` (`TA.linhVat`: dữ liệu, chuẩn hoá, hình học thuần, test được không cần DOM),
     `js/features/linh-vat.js` (`TA.linhVatUI`: vẽ, kéo thả, menu, mục Cài đặt), `css/linh-vat.css` (không mã màu, dùng token).
   - Hình và CSS từng con ở `assets/linh-vat/hinh/<mã>.js` và `.css` (`TA.hinhLinhVat['<mã>']` = chuỗi SVG), **chỉ nạp khi cần**
     bằng thẻ `<script>`, `<link>` chèn lúc chạy (không `fetch`, nên chạy được ở `file://`): lúc mở Nhịp chỉ con đang chọn; mục
     Cài đặt nạp đủ tám khi mục gần hiện ra. Tiếng qua `<audio>` (không `fetch`), chỉ sau cú bấm hoặc kéo của người học.
     Chuỗi SVG là tệp đóng gói sẵn của app (không phải dữ liệu người học), gán bằng `innerHTML`.
   - Cài đặt `state.settings.linhVat = { bat, con, co, keu, anToi }` (mặc định `{ true, 'ket', 116, true, '' }`), chuẩn hoá ở
     `js/core/store.js` cùng luật với `TA.linhVat.sach`; không đổi `SCHEMA`. Đi theo sao lưu, SQLite và đồng bộ hai cửa sổ như
     mọi cài đặt. Chỗ đã thả lưu theo máy ở `localStorage` khoá `nhip-toeic:linh-vat` (tỉ lệ khung nhìn), như vị trí nút tra từ.
   - Gói cài đã gồm `assets/` (thêm khoảng 2,3 MB). Tám bản nhạc (`assets/linh-vat/nhac/`) và tiếng phụ đã chép sẵn cho
     tính năng Báo thức; linh vật đi dạo không phát nhạc.

## Options Considered

| Phương án | Nhận xét |
|---|---|
| Hình ảnh tĩnh ở góc màn hình | Không đúng yêu cầu ("tự do nhảy và chuyển động", kéo thả) |
| `<canvas>` hay thư viện hoạt hình | Thêm dependency hoặc bước build; hình SVG + CSS của trang mẫu đã đủ, chạy ở `file://` |
| Con vật nằm trong `.page` | `transform` còn lại của `page-in` làm `position: fixed` neo sai (cùng gốc lỗi giao-dien-1) |
| Nạp cả tám con lúc mở app | Thêm khoảng 350 KB và tám tệp CSS không dùng; chỉ nạp con đang chọn |
| Hiện cả trong phòng thi | Trái ADR-005/006: màn thi phải tĩnh |

## Consequences

- Dễ: người học có bạn đồng hành vui mắt, tắt được trong một cú bấm, không ảnh hưởng thi.
- Khó hơn: thêm một lớp luôn có mặt trên mọi trang; mọi trang mới có phần tử `fixed` ở góc dưới phải cần nhớ rằng con vật có thể
  ngồi cạnh (nó tránh phần tử bấm được khi tự chọn chỗ).
- Phải theo dõi: số tệp trong gói (`assets/linh-vat`), CPU lúc ngồi yên (test thực tế: 0 lần `requestAnimationFrame` trong 6 giây).

## Nguồn hình, tiếng, nhạc (cũng ghi ở trang Nguồn và giấy phép, `js/features/credits.js`)

- **Hình vẽ và giai điệu:** làm riêng cho Nhịp. Mã dựng nhạc: `docs/linh-vat/nguon-nhac/` (`phoi.py`, `nghe_keu.py`, `soi.py`,
  `dung.py`; xem `README.md` cùng thư mục).
- **Nhạc cụ:** bộ mẫu FluidR3 GM (Frank Wen), bản chuyển của gleitz/midi-js-soundfonts, giấy phép **CC BY 3.0**: phải ghi nguồn.
- **Tiếng kêu:** BigSoundBank, **CC0** ghi trên từng trang. Số hiệu: 0276 (vịt), 1472, 1475, 1477 (mèo), 2954 (chó), 0819 (ếch),
  0585 (lục lạc), 3331, 3332, 3335 (đồ chơi chút chít, dùng cho thỏ và gấu trúc). Tiếng Bưởi, tiếng bị nhấc lên, tiếng rơi:
  dựng bằng mã.

## Action Items

- [x] Mã, CSS, hình, tiếng, nhạc, mục Cài đặt, trang Nguồn, `huong-dan.html`.
- [x] `tools/tests/linh-vat.test.mjs` (domain, cài đặt, hình học, không điểm thưởng, tệp, gói cài).
- [ ] Chưa ai nghe nhạc bằng tai ngoài người học; hình được soi bằng ảnh chụp, lúc chuyển giữa hai dáng có thể giật nhẹ.
- [ ] Báo thức (luồng riêng) dùng lại `TA.linhVat.CON`, `TA.linhVat.NHAC`, `TA.linhVatUI.napCon`, `assets/linh-vat/nhac/`.
