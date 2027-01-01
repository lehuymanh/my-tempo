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
3. **Nấp hẳn trong phòng thi, lúc ôn thẻ và làm bài** (ôn thẻ, làm bài: từ 2026-12-30, vì con vật đứng đúng chỗ nút chấm và nuốt cú bấm; `body.is-focus`). Khi `TA.router.isExamLocked()` đúng (Thi thật, phòng luyện Nói và Viết), khi đang ghi âm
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
   - Gói cài đã gồm `assets/` (thêm khoảng 7,9 MB chưa nén: linh vật 2,3 MB, khung hình báo thức 5,5 MB). Tám bản nhạc (`assets/linh-vat/nhac/`) và tiếng phụ đã chép sẵn cho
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
- Phải theo dõi: số tệp trong gói (`assets/linh-vat`), CPU lúc ngồi yên (0 lần `requestAnimationFrame` trong 6 giây, khoảng 0,6 % một lõi) và lúc đi dạo (xem "Soát lần hai").

## Soát lần hai: các luật bổ sung

- **Chỗ đang đứng cũng được kiểm.** Trước đây chỉ chỗ *tự chọn* được kiểm (không đè nút bấm, ô nhập). Con vật đã đứng sẵn mà trang vẽ
  lại (lật thẻ ôn từ vựng làm hiện nút chấm điểm, mở phòng luyện, đổi cỡ cửa sổ) thì không ai kiểm lại. Nay mỗi lần trang đổi
  (`route:change`, `store:change`, `MutationObserver` của `#app-main`, cuộn, đổi cỡ) hẹn `kiemChoDau()`: đang đè lên phần tử bấm được
  thì tới chỗ trống gần nhất (`TA.linhVat.chonChoTrong`; đi bộ nếu cùng mép, nhảy nếu khác mép, đặt thẳng khi Nhẹ/Tắt hoặc cửa sổ hẹp).
  Chỗ người học tự thả hoặc cho "Ngồi yên ở đây" (`P.ngoi`) giữ nguyên.
- **Nút tra từ `.mw-fab` luôn được tránh**, kể cả chỗ người học thả hoặc chỗ đã nhớ: vùng bắt chuột con vật nằm trên nút nên bấm nút là
  bấm con vật. Đè lên thì dạt sang trái sát mép nút (`TA.linhVat.lechKhoiNut`).
- **Thẻ trôi khỏi màn hình lúc đang đi** (cuộn) thì rơi ngay như lúc đứng; trước đây nhánh `di` bỏ qua phép kiểm này.
- **Menu chuột phải** dùng class `menu linh-vat__menu`; `bindMenus()` (js/app.js) bỏ qua nó (`.menu:not(.linh-vat__menu)`), vì chạm giữ trên
  cảm ứng sinh click giả lúc nhấc ngón làm menu đóng ngay. Menu cũng đóng khi bảng lệnh hoặc hộp thoại lấy tiêu điểm. Chạm vào con vật
  thì nó đứng lại dưới ngón tay.
- **"Ẩn tới ngày mai"** hẹn đúng 00:00 (`henNuaDem`) để hiện lại dù Nhịp mở xuyên đêm. `anToi` chỉ nhận năm từ 1970 ở cả
  `js/core/store.js` và `TA.linhVat.sach` (trước đó năm 0 đến 99 hai bản hiểu khác nhau).
- **Nạp hình:** `an()` huỷ lần nạp đang chờ (tắt hoặc vào phòng thi lúc tệp đang nạp thì xong cũng không hiện lại); tệp hình lỗi chỉ
  thử lại sau 5 phút, không thử lại mỗi lần đổi trang.
- **CPU (đo bằng CDP `Performance.getMetrics`, Chromium không GPU, 1366 x 768).** Con vật ngồi yên (hình ở dáng đứng, hoạt ảnh thở và chớp mắt
  chạy, không còn `requestAnimationFrame`) tốn khoảng 6 ms CPU mỗi giây (0,6 % một lõi), không phải 16 %. Phần tốn nằm ở lúc đi và
  nhảy: hoạt ảnh SVG chạy trên luồng chính, trung bình khoảng 1,0 đến 2,0 giây trên 15 giây (7 đến 14 %) khi đi dạo tự do, dao động theo
  tỉ lệ thời gian đi so với đứng. Vòng khung hình từng đọc `getBoundingClientRect` ba lần mỗi khung hình (hình SVG đang chạy hoạt ảnh
  làm bố cục bẩn nên mỗi lần đọc là một lần tính lại): nay đo thẻ tối đa mỗi 100 ms (1.500 lần xuống khoảng 300 lần trên 15 giây). Số đo
  tổng không đổi đáng kể vì chi phí chính là vẽ hoạt ảnh; muốn hạ nữa phải giảm số phần tử hoạt hoạ trong từng hình hoặc đi dạo ít
  hơn. Mức Nhẹ và Tắt gần bằng 0. Đã thử `contain: layout style` trên `.linh-vat`: không giảm (đo được cao hơn), không dùng.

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

## Hình mộc, không trang phục (2026-12-30)

Người học yêu cầu: "không cần trang phục, cầu kỳ", "giữ các nét đáng yêu, ngộ nghĩnh, mũm mĩm".

- **Bỏ:** vòng cổ và chuông (Mun), khăn (Bơ, Tuyết, Mật), yếm và trống (Bông), mũ len và chuông lắc (Tuyết), đàn (Cốm, Mật). Dáng `ring` diễn bằng tay, cánh, bụng.
- **Giữ:** gương mặt, mắt long lanh, biểu cảm và cử động của bản cũ; quả quýt của Bưởi, nhánh lúa của Cốm; vài món vui ở dáng riêng (củ cà rốt, cuộn len, đĩa bay, lá sen, hũ mật).
- **Bơm tròn:** thân, bụng, tay chân, má to hơn; Tuyết có chỏm lông thay mũ. Phần phóng nằm ở `<g transform>` bọc trong lớp có hoạt ảnh nên CSS cử động không đổi.
- Mã con, tên, nhạc, tiếng kêu giữ nguyên nên cài đặt của người học không đổi. 32 khung báo thức dựng lại từ hình mới.

## Bộ chuẩn tạo linh vật (`tools/linh-vat.mjs`)

Thêm linh vật mới không cần vẽ tay hay sửa mã: một mô tả JSON → `node tools/linh-vat.mjs tao` sinh hình SVG + CSS, tiếng kêu `.wav` dựng bằng mã, mục trong danh sách và khung báo thức, rồi tự chạy cổng nghiệm thu 28 mục.

- **Nguồn danh sách duy nhất:** `assets/linh-vat/danh-sach.json`; `danh-sach.js` sinh từ đó. `js/domain/linh-vat.js`, `store.js`, `alarm.js`, `tools/lib/alarm*.mjs` và `linh-vat-khung.py` đọc từ danh sách, không giữ bản sao.
- **Bộ xương chuẩn:** 400 × 400, tám dáng, bàn chân ở 86 %; bộ phận có tham số, loài chọn sẵn (`mau_san`), cho model yếu ra con nhận ra được loài. Mã ở `tools/linh-vat/`.
- **Cổng nghiệm thu** (`kiem`): kiểm tĩnh (an toàn, tiền tố, dung lượng, đủ dáng, sinh lại từng byte) và dựng thật bằng Chromium (chân 86 %, không chạm mép, cỡ cân, nền sáng và tối, không nháy quá 3 lần/giây, giảm chuyển động). Không có Chromium thì chỉ kiểm tĩnh và nói rõ.
- **Không vào gói phát hành:** `tools/package.mjs` (`DEV_ONLY`) loại `tools/linh-vat*`; `linh-vat-ds.mjs` và `danh-sach.js` vẫn vào gói. Con do công cụ tạo gỡ bằng `bo`; con vẽ tay không gỡ được bằng công cụ.
- **Quy trình cho agent:** `docs/agent/tao-linh-vat.md` (`/tao-linh-vat`). Thử bằng `--ra`; thêm vào sản phẩm chính thức phải hỏi người học. Test: `tools/tests/linh-vat-chuan.test.mjs`.

## Dáng đi theo loài và đi tuần (2027-01-02)

Trước đây cả tám con dùng chung một kiểu bật nhảy 0,52 giây, cùng vận tốc. Nay mỗi loài một dáng đi:

- **Bảng `DANG_DI`** (`js/domain/linh-vat.js`) là nguồn duy nhất của nhịp, vận tốc, tầm đi, thời gian nghỉ; `dangDi(con)` tra theo `loai`, không chép mã con. Vịt lạch bạch, mèo rón rén, chó lon ton, thỏ nhảy cóc, cánh cụt lắc lư, capybara thong thả, ếch phóng, gấu nặng nề. Loài lạ và con do công cụ tạo dùng dáng `hop` chung.
- **Hình:** mỗi `assets/linh-vat/hinh/<mã>.css` có phần `[data-di]` ghi đè chân, thân, đầu của dáng `hop`; nhịp nhận qua `--di`. Khung báo thức không đổi (không có `data-di`).
- **Đi tuần:** `chonTuan` chọn khoảng nhỏ quanh chỗ đứng, dừng trước nút và chữ; con vật đi, nghỉ, quay đầu vài lượt rồi mới sang việc khác. Mỗi lượt chia thành số bước nguyên (`chiaBuoc`), dời ngang theo pha bước chân (`quangDi`, tích phân của `tocDi`) nên bước cuối đáp đúng đích, không vọt quá khoảng dù máy giật khung. Kéo, menu, rơi, nhảy, nấp thì bỏ lượt tuần.
- **Giới hạn cũ giữ nguyên:** chỉ đi ở mức Đầy đủ và cửa sổ từ 720 px; Nhẹ, Tắt, `prefers-reduced-motion` không dời chỗ (kể cả thẻ xem trước); Thi thật thì nấp hẳn.
- **Xem trước:** tấm khung báo thức 8 cột nhưng số hàng mỗi con một khác, nên `.al-stage__art` dùng `800% auto`, không chép cứng số hàng.
