# Tạo linh vật mới bằng bộ chuẩn

## Khi nào dùng

Người học (hoặc chủ kho) nhờ "thêm một linh vật", "tạo con vật mới", "vẽ con … cho Nhịp". Chỉ cần một mô tả JSON: công cụ tự sinh hình SVG + CSS, tiếng kêu, khung báo thức, rồi tự chấm 26 mục. Không cần vẽ tay, không cần sửa mã. Mọi lệnh chạy ở gốc kho bằng Bash (Node ≥ 18).
Không dùng khi: chỉ sửa chuyển động, âm thanh hay giao diện linh vật đã có (đó là sửa mã: `docs/agent/sua-ma.md`, `docs/ADR-008-linh-vat.md`).

## Các bước

1. Xem lược đồ và ví dụ: `node tools/linh-vat.mjs mo-ta --vi-du`. Kết quả: danh sách khoá, loài chọn sẵn (`mau_san`), nhạc, tiếng kêu, màu, rồi ba ví dụ chạy được.
2. Hỏi người học (nếu hỏi được) loài gì, tên gọi, màu chính. Không hỏi được thì tự chọn một loài không có bản quyền và ghi vào báo cáo.
3. Ghi mô tả vào `.tmp/linh-vat/<mã>.json` (khoá và giá trị liệt kê như `dang`, `mau_san` chữ thường không dấu; `ten`, `loai`, `ta` viết tiếng Việt có dấu, không dùng `< > & " \` hay dấu huyền; mẫu bên dưới). Mã: 2–12 ký tự a–z, 0–9, bắt đầu bằng chữ, không trùng con có sẵn.
4. **Thử trước, chưa vào sản phẩm**: `node tools/linh-vat.mjs tao .tmp/linh-vat/<mã>.json --ra .tmp/linh-vat/ra`. Kết quả mong đợi: dòng `(chế độ thử --ra …)`, các dòng `✔ ghi <thư mục thử>/assets/…` (đường dẫn thật, kho này không đổi), `✔ <mã>: 26/26 kiểm đạt`, dòng `ảnh xem: …/xem/<mã>.png`, mã thoát 0. Công cụ tự tìm Python có Playwright (`engine/.venv`, `NHIP_PYTHON`) và Chromium (Playwright mặc định, rồi `PLAYWRIGHT_BROWSERS_PATH`, `~/.cache/ms-playwright`); không cần đặt biến nếu Playwright đã có Chromium. Lỗi mô tả: in `✘ <khoá>: …` và chưa ghi gì.
5. Mở ảnh bằng `Read` và soát (mục "Tự soát ảnh"). Chưa đẹp: sửa JSON, chạy lại bước 4 (chạy lại ra đúng từng byte; trùng mã của chính lần thử thì thêm `--ghi-de`).
6. Đạt rồi, **hỏi người học** có đưa con vào sản phẩm chính thức không. Chưa được phép (hoặc không hỏi được, vd. agent con) thì dừng ở bước 5 và báo cáo đường dẫn ảnh. Đã được phép rõ ngay từ đầu (người giao việc nói "thêm vào sản phẩm") thì vẫn thử `--ra` trước, soát ảnh, rồi mới: chạy lại như bước 4 nhưng bỏ `--ra`. Kết quả: ghi vào `assets/linh-vat/` (`hinh/`, `mo-ta/`, `keu/`, `danh-sach.json`, `danh-sach.js`) và `assets/bao-thuc/khung/`.
7. Kiểm lại: `node tools/linh-vat.mjs kiem <mã>` (mong đợi `kiem: 1/1 con đạt`), `node --test tools/tests/linh-vat-chuan.test.mjs` (đạt hết; thêm `LINH_VAT_DONG=1` để chạy cả phần dựng thật, 1 mục "bỏ qua" là bình thường), rồi `npm run check` (con mới vào danh sách nên các test báo thức đọc `danh-sach.json` cũng phải đạt).
8. Mở Nhịp bằng `node tools/server.mjs --data .tmp/du-lieu --port 5347` (KHÔNG chạy không kèm `--data`: sẽ ghi vào `du-lieu/` của người học; xong thì tắt máy chủ, `.tmp/du-lieu` là tệp tạm), vào Cài đặt: thẻ con mới hiện, chọn thì linh vật đi dạo. Không lỗi console. Có thể bỏ bước này nếu không có trình duyệt, nhưng phải nói trong báo cáo.
9. Muốn gỡ con do công cụ tạo: `node tools/linh-vat.mjs bo <mã>` (không gỡ được con vẽ tay).

## Chọn bộ phận theo loài

Cách nhanh nhất: `"mau_san"` rồi chỉ ghi đè điều khác. Loài chưa có thì chọn gần nhất rồi đổi các khoá.

| Loài | `mau_san` | Bộ phận đặc trưng |
| --- | --- | --- |
| cáo, chó, sói | `cao` | tai `nhon`, mõm `cho`, đuôi `xu` |
| cáo tuyết, sói trắng | `cao_tuyet` | lông trắng, tai ngắn lòng hồng, đuôi `xu` to, khăn; ở 84 px vẫn dễ nhầm mèo trắng: cho khăn hoặc `nhan` màu nổi |
| thỏ | `tho` | tai `dai`, đuôi `tron` nhỏ trắng, `kich_co` 0.92 |
| mèo | `meo` | tai `nhon`, mom `meo`, đuôi `dai`, vằn (`hoa_van` `soc`) |
| sóc, chuột | `soc` | đuôi `xu` to, thân `trung` |
| gấu, gấu trúc | `gau` | tai `tron`, mắt `hat`; gấu trúc: tai `mau: "phu"` |
| heo | `heo` | mom `heo`, đuôi `xoan`, chân `mong` |
| voi | `voi` | tai `cup` `co` 1.6–1.8, mom `voi` |
| hươu, nai | `huou` | tai `sung`, `hoa_van` `dom` |
| cú, chim | `cu` | tay `canh`, mom `mo_nhon`; vịt: mom `mo_vit`, chan `vit` |
| rùa | `rua` | `hoa_van` `mai_rua`, tai `khong`; đã điền sẵn thân rộng (`than.rong` 1.25), đầu nhỏ (`dau.co` 0.9), `kich_co` 1.15 để thấy mai. Đừng thu đầu lớn lại: mai bị che, hình như đội mũ |
| ếch | `ech` | mat `to`, tai `khong`, mom `khong`, bụng sáng |
| cá, hải cẩu, chim cánh cụt | không có sẵn | tay `vay`, chan `banh` hoặc `khong`, `canh` `bien` |

## Ví dụ chép chạy được ngay

```json
{
  "ma": "thotrang",
  "ten": "Bông",
  "loai": "thỏ trắng",
  "ta": "Thỏ trắng hiền, tai dài vẫy vẫy, hay ngồi cạnh bạn lúc học.",
  "mau_san": "cao",
  "kich_co": 0.9,
  "tai": { "dang": "dai", "co": 0.9 },
  "duoi": { "dang": "tron", "co": 0.7 },
  "mau": { "chinh": "#f4f1ec", "nhan": "#f0687c" },
  "phu_kien": ["no"]
}
```

Tối thiểu: `ma`, `ten`, `loai`, `ta` và `mau_san` hoặc `mau.chinh`. Công cụ nhận cả khoá có dấu và đổi thành không dấu. Có thể thêm `nhac`, `keu`, `canh`, `hoa_van`. `bo_phan_rieng` (SVG tự viết, kiểm chặt) chỉ dùng khi bộ phận có sẵn không đủ; mỗi mục là một bộ phận vẽ THÊM (không thay): `phu_kien` riêng vẫn đứng cạnh kính, khăn có sẵn. Toạ độ khung 400 × 400: mắt ở y khoảng 216, x 168 và 232 khi đầu mặc định; muốn chính xác thì đọc `assets/linh-vat/hinh/<mã>.js` của lần thử trước.
Tiếng kêu tự dựng ra `keu/keu-<mã>.wav` (các con vẽ tay dùng mp3; hai loại đều chạy được). Nhịp nhảy 0,52 giây và thân tiếng cố định cho mọi con: con "chậm" chỉ khác dáng và nhạc.

## Tự soát ảnh (`xem.png`)

Ảnh ghép 8 dáng (idle, ring, sleep, snooze, cheer, hop, held, land) nhiều thời điểm, nền sáng và tối, cỡ thật 84/116/150 px. Nhìn:

- Nhận ra loài ngay ở cỡ 84 px? Không: đổi `mau_san`, tai, mõm, đuôi (khoá `tai.dang`, `mom.dang`, `duoi.dang`).
- Thân, đầu cân đối, đầu to dễ thương? Lệch: `than.rong`/`than.cao`, `dau.co`.
- Có bị cắt mép, bộ phận lìa khỏi thân? Có: giảm `kich_co`, `tai.co`, `duoi.co`.
- Dáng sleep và snooze nhắm mắt, ring/cheer/hop khác idle rõ?
- Viền rõ trên cả nền sáng lẫn tối? Mờ: đổi `mau.vien` hoặc `mau.chinh` bớt nhạt, bớt trùng nền.
- Màu hài hoà, không chói? Chỉnh `mau.phu`, `mau.bung`, `mau.nhan`.
- Tên, tả thân thiện, không trách móc.

## Lỗi hay gặp

| Dấu hiệu | Cách sửa |
| --- | --- |
| `✘ ma: … không hợp lệ` | chỉ a–z, 0–9, 2–12 ký tự, bắt đầu bằng chữ |
| `không chạm mép khung` hỏng (ring, hop, cheer, land) | giảm `kich_co` (0.9), `tai.co`, `duoi.co` |
| mã trùng con có sẵn | đổi `ma`; chỉ thêm `--ghi-de` khi ghi lại chính con do công cụ tạo |
| `cỡ cân` hỏng | chỉnh `kich_co` (0.8–1.15), `than.cao` |
| `nhìn rõ trên nền sáng và tối` hỏng | đổi `mau.vien`/`mau.chinh` |
| `bo_phan_rieng` bị từ chối | chỉ thẻ, thuộc tính trong danh sách của `mo-ta`; tối đa 40 phần tử, 6000 ký tự |
| in "chưa kiểm" (không có Chromium) | chỉ kiểm tĩnh; nói rõ trong báo cáo, đặt `NHIP_PYTHON` trỏ Python có Playwright + Pillow |
| lỗi kiểu `nul`, `con`, `aux` trong tên | không đặt mã như vậy (Windows cấm; `ten-tep-windows.test.mjs` canh) |

## Hoàn thành khi

- [ ] `tao` kết thúc `26/26 kiểm đạt`, mã thoát 0, đã xem ảnh bằng mắt.
- [ ] Đã hỏi người học trước khi thêm vào sản phẩm chính thức; thử thì dùng `--ra`.
- [ ] `node --test tools/tests/linh-vat-chuan.test.mjs` đạt; sửa mã thì `npm run check`.
- [ ] `git status` chỉ có tệp do `tao` sinh và JSON mô tả; không tệp lạ ở gốc; `.tmp/` dọn xong.
- [ ] Báo cáo: mã, tên, loài, đường dẫn ảnh xem, kết quả kiểm, phần chưa kiểm.

## Giới hạn

- Không dựng nhân vật có bản quyền (Pokémon, Disney, Hello Kitty…): chỉ loài thật hoặc nhân vật tự nghĩ.
- Không chữ trong hình; không điểm thưởng, huy hiệu, chuỗi ngày hay lời trách (xem `docs/ADR-008-linh-vat.md`).
- Không tải mạng, không dùng ảnh/âm thanh bên ngoài: hình và tiếng kêu đều dựng bằng mã.
- Hỏi trước khi thêm con vào sản phẩm chính thức (bỏ `--ra`).
- Không sửa tay tệp sinh ra (`assets/linh-vat/hinh/`, `keu/`, `danh-sach.js`, `danh-sach.json`, `assets/bao-thuc/khung/`): sửa JSON mô tả rồi chạy lại `tao`.
- Không sửa `tools/linh-vat/` khi chỉ tạo con mới; công cụ này không vào gói phát hành.
