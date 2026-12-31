# Kế hoạch kiểm thử toàn diện đa persona: học từ vựng và từ điển

- **Phạm vi:** nâng cấp toàn diện học từ vựng (Hướng B, 4 pha), làm lại Từ điển & Thêm từ vựng (Gói A, Gói B) và lô thử 50 từ `v7-4`.
- **Tài liệu gốc:** **ĐT-NC** = [đặc tả nâng cấp học từ vựng](dac-ta-nang-cap-hoc-tu-vung.md), **ĐT-TĐ** = [đặc tả từ điển và thêm từ](dac-ta-tu-dien-va-them-tu.md). Chỗ hai bản khác nhau về ô tra thì theo ĐT-TĐ.
- **Trạng thái mã:** `main` `93eb6ba` (mã ứng dụng giống `b157420`, `package.json` ghi `2.13.0`). Chưa có ô tra, `knownWords`, `vocabUpgrade`, tầng, thăm dò, khay vớt. Ca `Pha` và `Gói` chỉ chạy sau khi phần tương ứng được triển khai; ca `Nền` chạy được ngay.
- **Trạng thái tài liệu:** lập ngày 2026-12-31, chờ người học duyệt. Chưa chạy ca nào. Các script ở mục 3 chưa chạy thử lần nào.

## Tổng quan nhanh

| Hạng mục | Con số |
| --- | --- |
| Persona | 8 (`V1`–`V8`) |
| Ca kiểm thử | 239 (`P0` 59 · `P1` 153 · `P2` 27) |
| Tầng kiểm thử | 4 (test tự động, quét UI, persona trên trình duyệt thật, kiểm chứng độc lập và thử tay) |
| Sóng điều phối | 3 (Sóng 0 trưởng nhóm; Sóng 1 bốn lane Sonnet; Sóng 2 một lane Opus) |

| Persona | Hồ sơ | Số ca | Lane |
| --- | --- | ---: | --- |
| V1 Lan | Mất gốc, TOEIC 300–400 | 31 | A |
| V2 Hùng | Nước rút, TOEIC 700 → 850+ | 43 | A |
| V3 Mai | Đi làm, 10–15 phút, điện thoại `375 px` | 18 | B |
| V4 Long | Dùng lâu, 2.000–5.000 từ, hai cửa sổ, đồng tự và từ hay quên, nâng cấp từ `2.13.0` | 35 | B |
| V5 Minh | Ngoại tuyến, `file://`, mạng chập chờn, máy yếu | 18 | C |
| V6 Khoa | Chỉ bàn phím, Telex, phóng 150%, WCAG 2.2 AA | 23 | C |
| V7 Linh | Chất lượng nghĩa và nguồn (`planFill`, bộ đọc ba tầng, câu báo, GOV.UK, MW) | 42 | D |
| V8 Kẻ phá hoại và kiểm toán viên | An toàn, biên dữ liệu, giao diện và tải, giấy phép, gói, lô `v7-4` | 29 | D |

**Mục lục:** [1. Quy ước](#1-quy-ước-chung) · [2. Số ca](#2-tổng-hợp-số-ca) · [3. Hạ tầng](#3-kiến-trúc-kiểm-thử-và-hạ-tầng) · [4. 239 ca](#4-chi-tiết-239-ca-kiểm-thử) · [5. Điều phối](#5-điều-phối-ba-sóng-subagent-claude) · [6. Cổng và hồi quy](#6-mức-lỗi-cổng-phát-hành-truy-xuất-và-hồi-quy) · [7. Thử tay](#7-kiểm-thử-tay-bắt-buộc-trên-máy-thật) · [8. Điểm cần chốt](#8-điểm-cần-chốt-trước-khi-viết-mã-và-bẫy-kỹ-thuật)

---

## 1. Quy ước chung

### 1.1. Nhãn, mức và mã

**Cột "Pha / Gói"** chỉ dùng chín nhãn:

| Nhãn | Nghĩa |
| --- | --- |
| `Pha 1`, `Pha 2`, `Pha 3`, `Pha 4` | Bốn pha của ĐT-NC mục 4 |
| `Gói A`, `Gói B` | Dữ liệu và máy chủ; giao diện (ĐT-TĐ mục 7.2) |
| `v7-4` | Lô thử 50 từ nghĩa Việt, PR riêng |
| `Xuyên pha` | Ca đi qua cả bốn pha |
| `Nền` | Chạy được ngay trên `main` |

- Ca ghi nhiều nhãn (vd. `Pha 1 · Gói B`) được đếm ở **nhãn đầu**, và chỉ chạy khi mọi phần trong nhãn đã có. Trước đó ghi `Chưa chạy (chờ <phần>)`.
- Ca `Xuyên pha` chạy lại ở mỗi cổng pha trên phần đã có; chỉ ghi `Đạt` khi đủ bốn pha `[ĐỀ XUẤT]`. Chưa đủ bốn pha mà phần đã có không lỗi thì ghi `Chưa chạy (chờ Pha n; phần đã có: không thấy lỗi)`; thấy lỗi thì ghi `Lỗi <mã lỗi>` ngay.
- **Mã ca:** `KT-V<persona>-<số>`.
- **Mức:** `P0` mất hoặc hỏng dữ liệu, lộ khoá, không học tiếp được; `P1` tính năng chính sai; `P2` gây bối rối. Định nghĩa đầy đủ ở mục 6.1.
- **Hồi quy:** mã `B-xx` ở [B-persona](thu-nghiem/2026-12-29-qa/B-persona.md), `C-xx` ở [C-hoc-tu-moi](thu-nghiem/2026-12-29-qa/C-hoc-tu-moi.md), tình trạng sửa ở [ket-qua-sua](thu-nghiem/2026-12-29-qa/ket-qua-sua.md).
- `[ĐỀ XUẤT]`: người lập kế hoạch tự chọn, đổi được. `[CHƯA CHẠY]`: mã hoặc lệnh mới, chưa chạy thử.

### 1.2. An toàn và cô lập (bắt buộc)

1. **Không đọc, không ghi `du-lieu/` thật.** Mọi máy chủ QA dùng `--data` trong `.tmp/qa-*`. `node tools/server.mjs` không có `--help`, cờ lạ vẫn mở máy chủ, thiếu `--data` là chạm sổ thật: **luôn ghi đủ `--port` và `--data`**.
2. **Không ra mạng thật.** Chặn mọi host ngoài `127.0.0.1` ở cả trình duyệt và máy chủ. Đặt proxy hỏng không chặn được `fetch` của Node; phải thay `globalThis.fetch` trong script khởi động.
3. **Máy chủ thật không đọc `NHIP_NET_FIXTURE`.** Biến đó chỉ có tác dụng ở CLI và MCP (`tools/lib/dict-online.mjs:65`). Máy chủ chỉ nhận dữ liệu giả qua `dictNet` của `createServer` (`tools/server.mjs:111`), nên QA qua trình duyệt dùng máy chủ giả ở mục 3.8.
4. **Gói A phải dựng máy khách Merriam-Webster (MW) và GOV.UK từ cùng `dictNet`.** Nếu không, hai đường này không kiểm được offline và cổng Gói A không đạt.
5. **Mở Edge ẩn luôn kèm `--disable-features=AutofillAiWalletPrivatePasses`** (`CO_TRINH_DUYET` trong `tools/tests/e2e_chung.py`), kể cả Playwright `channel: 'msedge'` và script tạm. Thiếu cờ, mỗi lần mở là một lần đăng nhập Windows sai; 10 lần trong 10 phút thì khoá tài khoản. Máy chủ thử dùng `moi_truong_rieng` cùng tệp.
6. **Không chạy `node tools/content.mjs clean` trong đợt QA.** Lệnh này xoá toàn bộ `.tmp/` (`tools/content.mjs:1288`): bằng chứng QA, bản nháp, `.tmp/nghien-cuu-*` mà ĐT-NC mục 8.1 còn trỏ vào. Ghi lý do hoãn trong báo cáo.
7. **Không sửa mã khi đang QA.** Cả đợt chạy trên bản đóng gói cố định ở `.tmp/qa-goi/`, ghi SHA.
8. Cổng đang bận thì dừng và báo; không tự đổi cổng, không tắt tiến trình không do mình mở.
9. Lane không chạy `npm run check` (lệnh này ghi `data/content.js` của kho, và test theo giờ dễ trượt khi máy tải nặng).
10. Dữ liệu thử tự soạn, không chép đề ETS. Khoá MW là khoá giả, dữ liệu MW giả tự bịa. Không gọi `alert`, `confirm` gốc trong payload thử; dùng cờ `window.__xss`.
11. **Đổi ngày:** ưu tiên nạp dữ liệu tương đối theo hôm nay (`due = hôm nay − n`); cần qua nửa đêm thì dùng đồng hồ giả của Playwright.

| Vai | Cổng | `--data` |
| --- | ---: | --- |
| Sóng 0 | 5310 | `.tmp/qa-0/du-lieu` |
| Lane A | 5311 | `.tmp/qa-a/du-lieu` |
| Lane B | 5312 | `.tmp/qa-b/du-lieu` |
| Lane C | 5313 | `.tmp/qa-c/du-lieu` |
| Lane D | 5314 | `.tmp/qa-d/du-lieu` |
| Sóng 2 (Opus) | 5321 | `.tmp/qa-opus/du-lieu` |
| Ca tắt máy chủ của lane C | 5322 | `.tmp/qa-tat/du-lieu` |

Số `5180` trong hồ sơ persona là cổng mặc định của Nhịp. Khi chạy theo sóng, thay bằng cổng của lane. Ca cần thư mục riêng thì tạo thư mục con trong `.tmp/qa-<lane>/`.

### 1.3. Bản chạy thử, ảnh dữ liệu mẫu và sổ mẫu

**Bản nền** là **nền `b157420`, sau tag `v2.13.0`**. `package.json` của nó vẫn ghi `2.13.0`, nhưng tag `v2.13.0` cũ hơn 4 PR `#83`–`#86` và chưa có `mark`/`undo`. Chữ `2.13.0` khi đứng một mình trong tài liệu (kể cả trong tên `nen-2.13.0`, `lau-2.13.0`) chỉ bản nền này; bản theo tag luôn ghi rõ `tag v2.13.0` hoặc `tag-2.13.0`.

**Ba bản giải nén** (chỉ đọc đối với lane):

| Thư mục | Nội dung | Dùng cho |
| --- | --- | --- |
| `.tmp/qa-goi/app` | Bản đóng gói đang kiểm, **không** có nội dung lớp | `trong`, `lau-2.13.0`, ca bấm "Xem thử" ở trang chủ |
| `.tmp/qa-goi/app-noidung` | Bản đóng gói đang kiểm, đã chép 5 buổi `content/examples/` vào `content/sessions/` và build tại chỗ | `mau`, `thi-14-ngay` |
| `.tmp/qa-goi/nen-2.13.0` | Nền `b157420`, sau tag `v2.13.0`, đã build | Tạo `lau-2.13.0`; đối chứng KT-V4-04, KT-V4-05, KT-V5-17 |

Phải tách hai bản đang kiểm: khi đã có nội dung lớp, trang chủ **ẩn** nút "Xem thử với dữ liệu mẫu" (`js/features/dashboard.js:526`), và sổ `trong` sẽ không còn trống.

**Bốn ảnh dữ liệu**, sinh bằng `.tmp/qa-bo/sinh-anh.mjs --ngay YYYY-MM-DD --hat 20261231` `[ĐỀ XUẤT]` `[CHƯA CHẠY]`: cùng ngày và hạt giống thì ra cùng nội dung (không dùng `Math.random`, `Date.now`; `id` suy từ số thứ tự). Đầu ra là `.tmp/qa-bo/anh/<tên>/` (thư mục `--data` đã nhập xong) và `<tên>.json` (tệp sao lưu). Nạp: `GET /` lấy cookie, rồi `POST /api/import` với `{ "client": "qa", "data": … }`, header `X-Nhip: 1`, `Origin` đúng (cách làm của `tools/nut-bam-e2e.py`). Tắt máy chủ sạch rồi mới chép thư mục. Qua nửa đêm giữa đợt thì **sinh lại** mọi ảnh.

| Ảnh | Nội dung | Dùng để |
| --- | --- | --- |
| `trong` | Hồ sơ trình duyệt sạch, không `localStorage`, thư mục dữ liệu trống: 0 từ, 0 buổi, cài đặt mặc định | Lần đầu mở, trạng thái trống, bản đồ toàn "Chưa gặp", thăm dò |
| `mau` | Hồ sơ sạch mở trên `app-noidung`, rồi Cài đặt → **Tải dữ liệu mẫu** (`js/domain/seed.js`; ngày thi = hôm nay + 79; nội dung lớp được giữ) | Ô tra trong bài, Part 5–7, chép chính tả, đề thi thử, Thi thật, phím nghe, ngắt cụm |
| `lau-2.13.0` | Sao lưu `SCHEMA = 4` xuất từ bản nền (bảng dưới) | Khôi phục, nâng cấp, hàng đợi, từ hay quên, hiệu năng |
| `thi-14-ngay` | `mau` + phần thêm bên dưới | Ngân sách ngày thi, tầng 2 và 3, khay vớt từ, ưu tiên lỗi |

**`tag-2.13.0.json`** là một bản sao lưu nhỏ xuất từ **tag `v2.13.0`** (cách tạo ở mục 5.2), để KT-V4-01 thử cả tệp của bản cũ hơn nền.

**`lau-2.13.0`** phải được tạo bằng **nền `b157420`, sau tag `v2.13.0`**: nạp dữ liệu sinh sẵn vào máy chủ nền rồi xuất bằng chức năng sao lưu của ứng dụng. Sinh bằng mã đang kiểm thì không chứng minh được gì. Lưu tệp cùng báo cáo để dùng lại.

| Thành phần | Yêu cầu |
| --- | --- |
| Số từ | 2.000, học ≥ 3 tháng |
| Lịch sử | Có `reviewLog`; thẻ thêm `cloze`, `rev`, `forms`, `listen`; thẻ `suspended` |
| Quá hạn | ≥ 300 thẻ trễ, gồm thẻ trễ đúng 7 và đúng 8 ngày |
| Thẻ nhiều nghĩa | ≥ 3 thẻ gộp có khối `dict` **30 nghĩa** kiểu cũ |
| Từ hay quên | Vài thẻ quên **7 lần** |
| Đồng tự | `address` chỉ có (n); `resume`; một thẻ gộp nhiều nghĩa để thử "Tách nghĩa" |
| Lỗi sai | Có mục `confident` trong sổ lỗi, nối `qid` |
| Phải vắng | `knownWords`, `vocabUpgrade`, `contexts`, `cards.context`, `cards.produce` |

| Biến thể | Khác ảnh gốc | Dùng để |
| --- | --- | --- |
| `lau-2.13.0-45tre` | Đúng 45 thẻ trễ: 25 thẻ trễ 1–7 ngày, 20 thẻ trễ > 7 ngày | Ngưỡng 40: ôn 5 thẻ thì về đúng 40 |
| `lau-2.13.0-3k`, `-5k` | 3.000 và 5.000 từ | KT-V4-33, đo tải |

Kèm `lau-2.13.0.dau.json`: mỗi thẻ ghi `id`, `srs` và `cards.*` (`due`, `interval`, `stability`, `reps`, `lapses`). Sau khôi phục và nâng cấp, so từng trường: **khác một trường là P0**.

**`thi-14-ngay`** là `mau` cộng:

- Ngày thi = hôm nay + 14. Biến thể `+31`, `+14`, `+7`, `0`, `-1`.
- Một đề nhỏ tự soạn đã làm sai: Part 5 (một câu 4 lựa chọn cùng họ từ), Part 6, Part 7 (một cặp diễn đạt khớp ≥ 2 từ, một câu chỉ khớp 1 từ); có câu bật **Mình chắc chắn**.
- Một bài chép chính tả có `progress[i].wrong` và âm thanh.
- Trường của lược đồ mới: thẻ đến hạn; thẻ đủ mở tầng 2 (`srs.interval >= 7`, có câu) và tầng 3 (`cards.context.interval >= 14`, có nghĩa Việt), cả thẻ ngay dưới ngưỡng; thẻ nhãn `nói-viết`; `wrongChoices` rải trong 14 ngày và một mục ở ngày thứ 15; thẻ `meaningLang: 'en'`.

**Sổ mẫu `KHO-x`**, sinh tất định, nạp qua `TA.store.update` hoặc khôi phục sao lưu:

| Mã | Nội dung |
| --- | --- |
| `KHO-30` | 30 thẻ: 10 mới, 10 đến hạn, 10 có lịch chưa đến hạn; nghĩa Việt; vài thẻ có 2 câu trong `contexts` `[ĐỀ XUẤT]` |
| `KHO-ôn` | ≥ 9 thẻ đến hạn, ≥ 1 thẻ mới, ≥ 1 thẻ đã quên 7 lần `[ĐỀ XUẤT]` |
| `KHO-tầng` | Thẻ tầng 2 đến hạn; thẻ có `context.interval >= 14` ở hai dạng: (a) nghĩa Việt, (b) `meaningLang: 'en'` `[ĐỀ XUẤT]` |
| `KHO-7MB` | Độn `note` để `raw.length` khoảng 3,8 triệu (`bytes()` > 7 MB); đối chứng khoảng 3,3 triệu (KT-V5-05) |
| `KHO-C10` | 12 từ, `dailyNewLimit=2`, `dailyReviewLimit=3`, `extraCard='rev'`, 1 thẻ `suspended` đến hạn (KT-V8-18) |
| `KHO-5000` | 5.000 thẻ: đến hạn, vững, mới, trùng lõi TSL và BSL (KT-V8-20) |

Biến thể khác của một ảnh (thêm 41 thẻ trễ, đặt `interval`…) được nạp bằng `TA.store.update` trong trang.

### 1.4. Ký hiệu cột "Thiết lập / Giả lập"

| Ký hiệu | Cách dựng |
| --- | --- |
| `trong`, `mau`, `thi-14-ngay`, `lau-2.13.0` | Ảnh dữ liệu ở mục 1.3. `mau + 4 từ mới` là ảnh cộng biến thể |
| `KHO-x` | Sổ mẫu ở mục 1.3 |
| `PW` | Playwright, `args=CO_TRINH_DUYET`, hồ sơ trình duyệt tạm. Ghi mọi request, chặn và đếm mọi địa chỉ không phải `file://`, `127.0.0.1`. Ghi `console` và `pageerror` |
| `FILE` | `PW` mở `index.html` qua `file://` |
| `SRV` | Máy chủ giả ở mục 3.8 (`createServer` với `dictNet: { fetch: fixtureFetch, … }`, đếm `.calls`, bật được chế độ treo và lỗi). Ca cần đổi chế độ lúc đang chạy hoặc đồng hồ giả phía máy chủ thì viết script riêng gọi `createServer` trong `.tmp/qa-<lane>/script/` |
| `CLI`, `MCP` | Lệnh `tools/content.mjs`, `tools/mcp-server.mjs` với `NHIP_NET_FIXTURE=<tệp.json>`, trên bản sao trong `.tmp/` |
| `như trên`, `Như KT-…`, `Tiếp KT-…` | Dùng lại thiết lập, hoặc trạng thái sau khi chạy, của ca được dẫn |
| Mô tả bằng chữ (vd. "thẻ tầng 2") | Tự dựng bằng `TA.store.update` trên ảnh gốc của persona: V1 `mau`, V2 `thi-14-ngay`, V3 `mau`, V4 `lau-2.13.0`; V5–V8 dùng sổ mới |
| `Đọc mã`, `test đơn vị` | Soát tệp được nêu hoặc chạy `node --test`. Bằng chứng là lệnh và kết quả |

Từ viết tắt trong ca: **TSL, BSL, NGSL, NAWL** là các danh sách từ của lõi từ điển; **OEWN** là Open English WordNet; **Q4** là quyết định "Thi thật tĩnh hoàn toàn" (ĐT-NC mục 2.2); **câu `1T`** là câu có đúng một từ chưa quen.

### 1.5. Ký hiệu ở các cột điều kiện đạt

| Ký hiệu | Nghĩa |
| --- | --- |
| `S` | `TA.store.get()` |
| `T(w)` | `S.vocab.filter(c => c.word === w)` |
| `SNAP` | `JSON.stringify(S.vocab.map(c => [c.id, c.srs, c.cards]))`, chụp trước và sau |
| `LOG`, `D` | `S.reviewLog`, `S.daily[TA.util.todayISO()]` |
| `Q` | `TA.srs.buildQueue(S)` |
| **Bền** | Máy chủ: chờ hộp thư đi trống, tải lại, `GET /api/state` còn đúng. `file://`: `JSON.parse(localStorage.getItem('nhip-toeic:data'))` còn đúng |
| `.calls` | Số URL máy khách giả đã nhận |
| `0 lỗi console` | 0 `console.error` và 0 `pageerror`. Bản chưa `npm run build` có 404 `data/content.js` (B-17): build trước khi chạy |

### 1.6. Ghi kết quả

Cột **Kết quả** trong mục 4 để trống. Mỗi ca chỉ nhận một trong ba trạng thái:

- `Đạt`: đã chạy đủ bước, có bằng chứng.
- `Lỗi <mã lỗi>`: trỏ tới mã lỗi.
- `Chưa chạy (<lý do>)`. Ca `Xuyên pha` khi chưa đủ bốn pha: `Chưa chạy (chờ Pha n; phần đã có: không thấy lỗi)`.

Không có "đạt một phần", "có lẽ đạt", "đạt theo đọc mã". Ca mà thao tác trong bảng **chỉ là** soát mã hoặc giấy phép thì soát đủ các bước mới tính là đã chạy; ca đòi thao tác trên ứng dụng mà mới đọc mã thì ghi `Chưa chạy (chỉ đọc mã)`.

Lane ghi vào `.tmp/qa-<lane>/ket-qua.json`, không sửa tài liệu này. Biên bản tổng hợp nằm ở `docs/thu-nghiem/<ngày>-qa-tu-vung/`.

---

## 2. Tổng hợp số ca

### 2.1. Theo persona × mức

| Persona | P0 | P1 | P2 | Tổng |
| --- | ---: | ---: | ---: | ---: |
| V1 Lan | 2 | 23 | 6 | 31 |
| V2 Hùng | 3 | 38 | 2 | 43 |
| V3 Mai | 1 | 14 | 3 | 18 |
| V4 Long | 9 | 18 | 8 | 35 |
| V5 Minh | 6 | 9 | 3 | 18 |
| V6 Khoa | 7 | 13 | 3 | 23 |
| V7 Linh | 14 | 26 | 2 | 42 |
| V8 Kẻ phá hoại | 17 | 12 | 0 | 29 |
| **Tổng** | **59** | **153** | **27** | **239** |

### 2.2. Theo persona × Pha/Gói

Mỗi ô ghi `P0/P1/P2`; `–` là không có ca. Ca nhiều nhãn đếm ở nhãn đầu (mục 1.1).

| Persona | Pha 1 | Pha 2 | Pha 3 | Pha 4 | Gói A | Gói B | v7-4 | Xuyên pha | Nền | Tổng |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| V1 Lan | 2/13/1 | 0/10/2 | – | – | – | 0/0/1 | – | 0/0/1 | 0/0/1 | **31** |
| V2 Hùng | 0/1/0 | 1/5/0 | 2/19/0 | 0/12/2 | – | – | – | 0/1/0 | – | **43** |
| V3 Mai | 1/13/2 | – | 0/1/0 | – | – | – | – | – | 0/0/1 | **18** |
| V4 Long | 7/15/6 | – | 0/1/0 | – | 1/0/0 | 1/0/0 | – | 0/1/0 | 0/1/2 | **35** |
| V5 Minh | 2/2/0 | 0/1/0 | – | – | 3/3/1 | 1/3/2 | – | – | – | **18** |
| V6 Khoa | 1/4/0 | – | 2/1/0 | 0/1/0 | – | 4/7/3 | – | – | – | **23** |
| V7 Linh | 3/0/0 | – | 1/0/0 | – | 5/17/2 | 5/9/0 | – | – | – | **42** |
| V8 Kẻ phá hoại | 6/4/0 | 0/1/0 | 0/2/0 | – | 7/2/0 | 2/1/0 | 2/2/0 | – | – | **29** |
| **Tổng (P0/P1/P2)** | 22/52/9 | 1/17/2 | 5/24/0 | 0/13/2 | 16/22/3 | 13/20/6 | 2/2/0 | 0/2/1 | 0/1/4 | **239** |
| **Số ca** | 83 | 20 | 29 | 15 | 41 | 39 | 4 | 3 | 5 | **239** |

**Thứ tự chạy đề xuất:** toàn bộ `P0` sau mỗi PR có chạm phần đó; `P1` trước khi người học dùng thử; `P2` gom một đợt trước khi phát hành. Ca đủ mã để tự động hoá (đơn vị, `server.test.mjs`) viết thành test trước, ca còn lại chạy bằng `PW`.

---

## 3. Kiến trúc kiểm thử và hạ tầng

### 3.1. Bốn tầng

| Tầng | Ai chạy | Bắt loại lỗi | Không bắt được |
| --- | --- | --- | --- |
| 1. Unit & Integration (`node --test`) | Author, Sóng 0 | Luật dữ liệu, lịch ôn, bộ đọc, hợp đồng API | Bố cục, tiêu điểm, chạm, âm thanh |
| 2. Quét tự động UI/E2E | Sóng 0 | Lỗi console, HTTP ≥ 400, tràn ngang, CLS, mạng lạ, nút chết | Người học bối rối, trạng thái phải thao tác nhiều bước |
| 3. Theo 8 persona trên Edge/Chromium thật | Sóng 1 | Luồng đứt, sai kết quả, tiêu điểm, chữ khó hiểu | Thiết bị, bộ gõ, trình đọc màn hình thật |
| 4. Kiểm chứng độc lập và thử tay | Sóng 2, người học | Báo động giả, lỗi trùng, phần cứng và phần mềm thật | — |

`ui-smoke.py` chỉ mở route: không mở ô tra, ngăn kéo, màn Làm quen, thẻ chọn từ, ô gõ, và danh sách route mặc định chưa có `#/kham-tu`. **"`ui-smoke` đạt" không chứng minh giao diện mới đạt.**

### 3.2. Tầng 1: Unit & Integration

Tệp `tools/tests/*.test.mjs` tự được `npm run check` nhặt (`testFiles()` trong `tools/check.mjs:103`). Viết test đỏ trước.

#### a) 15 mục ở ĐT-NC mục 6.1 (14 tệp mới và 1 tệp bổ sung)

| # | Pha | Tệp | Canh điều gì |
| ---: | ---: | --- | --- |
| 1 | 1 | `tu-vung-du-lieu.test.mjs` | Latin-1 ra đủ 3 từ, UTF-8 vẫn đúng; `fa` không lặp; `resume` gợi ý `résumé`; 1.250 từ TSL |
| 2 | 1 | `tu-vung-dong-tu.test.mjs` | `address` n/v: `sameWord`, `wordIndex`, CSV, đồng bộ cùng buổi, đồng bộ hai lần không nhân đôi |
| 3 | 1 | `tu-vung-hang-doi.test.mjs` | Nghỉ, Ngày nhẹ, chôn thẻ anh em, dừng ở 41 không dừng ở 40, đến hạn hôm nay không tính tồn đọng, hai giỏ ngày 7 và 8 |
| 4 | 1 | `tu-vung-lam-quen.test.mjs` | 3 thẻ xen giữa; lượt ngắn thì hoãn; không ghi `srs`, `reviewLog`, `daily` |
| 5 | 1 | `tu-vung-kham.test.mjs` | Ngưỡng 8, 12, 16; hoàn tác gỡ nhãn; ôn lọc không đổi `due`, `interval`, `stability` |
| 6 | 1 | `tu-vung-luu-tru.test.mjs` | Làm sạch cài đặt và thẻ hỏng; khôi phục sao lưu cũ giữ nguyên từng `srs`, `cards` |
| 7 | 1 | `server.test.mjs` (**bổ sung**) | `knownWords`: ghi, dựng lại, xoá một từ, CSDL cũ chưa có khoá, hai cửa sổ cùng thêm |
| 8 | 1 | `o-tra.test.mjs` | Thứ tự nguồn nghĩa; lưu, bỏ lưu, không xoá thẻ đã ôn; khoá khi Thi thật; `Enter` lúc gõ dở |
| 9 | 2 | `ban-do-tu.test.mjs` | Từ mồi không có trong lõi; 0, 1, 2 từ mồi; mỗi từ đúng một nhóm, tổng khớp; 5 từ tiếp theo không đồng nghĩa |
| 10 | 2 | `vot-tu.test.mjs` | Part 5 từ vựng và dạng từ; Part 7 không đủ khớp thì im lặng; từ đã có giữ lịch |
| 11 | 3 | `ba-tang.test.mjs` | Chấm `context`, `produce` không đổi `item.srs`; ngưỡng 7, 14; hạn mức riêng; tắt rồi bật; từ đang có `cloze`. **Viết đầu tiên trong Pha 3** (bẫy `answer()`, ĐT-NC 3.3) |
| 12 | 3 | `nhieu-cung-loai.test.mjs` | 100% nhiễu cùng loại và dạng, không đồng nghĩa trên 100 từ TSL; thiếu thì `null`; vẽ lại không đổi thứ tự |
| 13 | 3 | `o-go.test.mjs` | Bảng chấm ĐT-NC 4.3.3; `affect`/`effect`; `colour`/`color`; `đ`; chuỗi 200 ký tự |
| 14 | 4 | `nhip-thi.test.mjs` | Mốc 31, 30, 15, 14, 8, 7, 0 ngày và đã qua; tắt `auto`; `ms` kẹp `0..60000` |
| 15 | 4 | `doc-theo-cum.test.mjs` | Cụm 3–7 từ; bỏ `/` ra đúng câu gốc; `the` không là từ hiếm; câu `1T` |

#### b) Nhóm test mới của từ điển (ĐT-TĐ mục 7.4)

Đặc tả không đặt tên tệp; tên dưới đây là `[ĐỀ XUẤT]`. Tránh trùng `mw.test.mjs` đang có.

| Tệp đề xuất | Gói | Canh điều gì |
| --- | --- | --- |
| `tu-dien-tach-cau.test.mjs` | A | **16 ca tách câu**, chép nguyên mảng ở ĐT-TĐ 3.5 |
| `tu-dien-xep-hang.test.mjs` | A | **Lọc và xếp hạng 2 hồ sơ** `press`/`dict`; kho học tập và câu dán được miễn lọc; trọng số 4.3; `TA.dictRank.LIMITS` |
| `tu-dien-bo-doc.test.mjs` | A | **8 lỗi bộ đọc**, mỗi lỗi một ca; ghép 2A ở Jaccard 0,25; nghĩa 2B không đứng cạnh nghĩa Anh chưa khớp; 2C chỉ danh từ |
| `tu-dien-may-chu.test.mjs` | A | **`pv`** (thiếu hoặc khác thì tra lại ở cả máy chủ và `lookupOnline`; lượt thiếu nguồn không đệm); **riêng `view` ≤ 8 KB** (toàn phản hồi `/api/dict` đo ở cuối Gói B), `pos` lạ bị loại; bản Việt lỗi vẫn trả bản Anh; **IPA** (mất mạng với `record` để trống, một từ loại thì điền, ghi đúng nguồn); **IPA có mạng** (ĐT-TĐ 2.4: `record` cho `pron.byPos.n` khác `byPos.v`, đúng 1 request `en.wiktionary`, không tải trang lần hai, đọc lại từ đệm cho từ loại kia thì `.calls` tăng 0) |
| `tu-dien-mw.test.mjs` | A | **Khoá MW & CSP**: khoá giả không lộ ở phản hồi, log, lỗi, SQLite, sao lưu, gói; `APP_CSP` không đổi; `.mw-key.txt` đọc được. **Proxy MW + `Range`**: `f` sai mẫu bị từ chối; `bix`/`gg`/số/chữ đầu; > 512 KB bị từ chối; `audio/mpeg`, `no-store`; không gắn khoá; không ghi `dict_cache`; `206`/`416`; MW bị gọi một lần |
| `tu-dien-govuk.test.mjs` | A | **GOV.UK**: 1 lượt tìm + ≤ 4 trang; đệm `~govuk`; nhãn "Văn bản chính phủ Anh" và ghi công; ca 0 câu |
| `tu-dien-dien.test.mjs` | B | **`planFill`/`fillMode`**: 5 luật ĐT-TĐ 2.2; `Huỷ` không đổi gì; Hoàn tác; chỉ OEWN thì không chọn sẵn |
| `tu-dien-du-lieu.test.mjs` | A (phần lưu), B (phần che) | **`meaningLang`/che `____`** (thẻ ngược và `review.js:243`); `dictOf` giữ `viSource` và nguồn mới; `fillMode` sống qua `cleanSettings`; sao lưu cũ nguyên vẹn; thẻ 30 nghĩa không bị cắt |

**8 ca bắt buộc** (mỗi ca phải có tên riêng trong test để tra được, `[ĐỀ XUẤT]` tiền tố `BB-`):

| Mã | Ca | Tệp |
| --- | --- | --- |
| BB-1 | Bản Việt treo 30 s: sau 12 s trả bản Anh kèm `status.missing: ['vi']`, không đệm | `tu-dien-may-chu` |
| BB-2 | Đệm `pv` cũ và mất mạng: trả đệm cũ, không 502 | `tu-dien-may-chu` |
| BB-3 | Mất mạng, còn đệm hợp lệ: trả đệm, 0 yêu cầu mạng | `tu-dien-may-chu` |
| BB-4 | Điền, gõ tiếp, Hoàn tác: chữ mới gõ không mất | `tu-dien-dien` |
| BB-5 | Câu dán không chứa dạng từ đích: vẫn lưu, không làm thẻ điền chỗ trống | `tu-dien-du-lieu` |
| BB-6 | Câu thứ 6 vào `contexts[]`: còn 5, bỏ đúng thứ tự ưu tiên | `tu-dien-du-lieu` |
| BB-7 | Cắt từ loại để ≤ 8 KB: `tabs`, `senses`, `looseVi`, `pron.byPos` cắt đồng bộ | `tu-dien-may-chu` |
| BB-8 | `/api/mw/audio` `Range: bytes=0-1` → `206` + `Content-Range`; ngoài tệp → `416`; MW bị gọi một lần | `tu-dien-mw` |

#### c) 4 test cũ phải sửa (không được xoá)

| Test | Việc | Thuộc gói, thời điểm |
| --- | --- | --- |
| `tools/tests/dict-app.test.mjs:413` | Luật `planSense` → `planFill` | B |
| `tools/tests/dict-app.test.mjs:536` | Không còn `merged` | **Sau khi B xong** |
| `tools/tests/server.test.mjs:278` | `/api/dict` trả `view` | A thêm khẳng định `view`; bỏ `core`/`online`/`merged` sau B |
| `tools/tests/datamuse-key.test.mjs:202` | `/api/dict?online=1` gọi Datamuse **0** lần | A |

#### d) Chỗ dễ trượt khác

- `tools/tests/vocab-packs.test.mjs:259`: đang khẳng định "chữ giống hệt thì luôn trùng"; đổi theo luật đồng tự mới, giữ các dòng còn lại. Ghi vào PR số thẻ mỗi Stage trước và sau.
- `tools/tests/dict.test.mjs`, `tools/tests/learner-dict.test.mjs`: ĐT-TĐ mục 8 "Chưa kiểm" báo có thể phải cập nhật; chỉ biết khi chạy.
- **Mảng `FILES` (`tools/test.mjs:29`)**: thêm `known-words.js`, `known-probe.js`, `harvest.js`, `brit-am.js`, `typing.js`, `vocab-quiz.js`, `reading-aid.js`, `dict-rank.js` đúng thứ tự `index.html` (test ở `tools/test.mjs:1478`). Tệp `js/features/**` mới không vào `FILES`.
- `tools/tests/server.test.mjs:16` có `FILES` riêng: `srs.js`, `vocab.js` phải chạy được khi `TA.known`, `TA.dict` chưa nạp.
- Test máy chủ có `{ skip }`. **Bỏ qua không phải đạt**: ghi số bỏ qua và lý do; ca của `knownWords`, `/api/dict` mà bị bỏ qua thì cổng chưa đạt.

```powershell
node --test tools/tests/ba-tang.test.mjs   # khi đang sửa
npm.cmd run check                          # một lần, cuối pha hoặc gói
npm.cmd run check -- --engine              # chỉ khi có sửa engine/
```

Ngoài bốn test ở phần c), `tools/tests/kiem-thu-sau-giao-dien.test.mjs:540` (C-03) đang khoá hành vi mà luật 4 của `planFill` đảo lại; `:530` (C-02) không xung đột trực tiếp, chỉ cần đổi bộ chọn và thêm một khẳng định. Xem mục 8.4.

**Test cũ dễ trượt.** Quy tắc chung: **sửa kỳ vọng theo đặc tả, không xoá test, không tắt `onboarding15s` cho qua**.

| Khi nào | Test (`tools/tests/`) | Vì sao dễ trượt |
| --- | --- | --- |
| Pha 1 | `kiem-thu-sau-giao-dien.test.mjs:134` (B-08), `:560` (C-04) | Sổ thử chỉ có thẻ mới, nay gặp màn Làm quen trước khi có nút "Hiện đáp án" |
| Pha 1 | `kiem-thu-sau-giao-dien.test.mjs:226` (B-04) | Bấm nút `+ Thẻ`, ô tra thay bằng nút **Tra** |
| Gói B | `nhieu-the.test.mjs:156` | Bấm `data-dict-lookup` rồi `data-dict-online` trong form cũ |
| Gói B | `v7-0-forms.test.mjs:158` | Khoá vị trí nút "Tra từ điển" và "Tìm ảnh" |
| Gói B | `learner-dict.test.mjs:201` | Đòi khối `data-dict-learner-box` của giao diện cũ |
| Gói B | `mw.test.mjs:1137` | Đòi nút MW đứng trước "Tra trực tuyến" |

### 3.3. Tầng 2: Quét tự động UI/E2E

Lệnh dưới đây viết cho **Windows PowerShell 5.1**: nối lệnh bằng `;` và kiểm `$LASTEXITCODE`, gọi `npm.cmd` để `--` không bị nuốt. `CLAUDE.md` của dự án dặn chạy `node tools/content.mjs` và `npm` qua Git Bash để khỏi hỏng dấu tiếng Việt; nếu chạy trong PowerShell 5.1 thì đặt trước:

```powershell
[Console]::OutputEncoding = [Text.Encoding]::UTF8; $env:PYTHONUTF8 = '1'
```

**Chặn mạng cho ba script sẵn có.** `ui-smoke.py`, `features-e2e.py`, `nut-bam-e2e.py` tự mở `tools/server.mjs` thật, không qua máy chủ giả; nút quét trúng "Tra trực tuyến" sẽ làm máy chủ gọi ra mạng. Sóng 0 viết `.tmp/qa-bo/chan-mang.mjs` `[CHƯA CHẠY]`:

```js
const that = globalThis.fetch;
globalThis.fetch = (u, o) => (new URL(u?.url ?? u).hostname === '127.0.0.1'
  ? that(u, o) : Promise.reject(new Error('QA chặn mạng')));
```

Nạp qua `NODE_OPTIONS` (cần Node ≥ 20.6; `moi_truong_rieng` chép biến này sang máy chủ con), đặt **sau** `npm run check` và gỡ ngay khi xong. Thử trước rằng một lượt `online=1` bị chặn. Lượt quét cần dữ liệu giả nhiều trạng thái (ô tra trực tuyến, thẻ MW) làm qua máy chủ giả, không qua ba script này.

```powershell
# 1. Build + toàn bộ test (làm trước: thiếu data/content.js thì ui-smoke báo lỗi console giả)
npm.cmd run check; if ($LASTEXITCODE -ne 0) { throw 'npm run check trượt' }

try {
  # Chặn mạng cho mọi máy chủ Node mở từ đây (đường dẫn có dấu cách nên đổi thành URL)
  $env:NODE_OPTIONS = "--import=$(([Uri](Resolve-Path .tmp/qa-bo/chan-mang.mjs).Path).AbsoluteUri)"

  # 2. Route × 15 viewport (có 1366x768, 1920x1080, 911x512, 375x812) × sáng/tối × chuyển động, kèm file://
  engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode; if ($LASTEXITCODE -ne 0) { throw 'ui-smoke trượt' }

  # 3. Lượt đầy đủ cho màn từ vựng: 3 mức chuyển động ở mọi viewport, có route mới
  engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode --all-motion-viewports --routes "#/,#/vocab,#/review,#/kham-tu,#/mistakes,#/progress,#/settings,#/dictation,#/de-sach" --screenshot-dir .tmp/qa-0/anh; if ($LASTEXITCODE -ne 0) { throw 'ui-smoke màn từ vựng trượt' }

  # 4. Luồng tính năng (tự mở máy chủ tạm)
  engine/.venv/Scripts/python.exe tools/features-e2e.py --json .tmp/qa-0/features.json; if ($LASTEXITCODE -ne 0) { Write-Warning 'features-e2e có ca trượt' }

  # 5. Quét nút và bố cục
  engine/.venv/Scripts/python.exe tools/nut-bam-e2e.py --tu-kiem; if ($LASTEXITCODE -ne 0) { throw 'nut-bam tự kiểm trượt' }
  foreach ($rong in '1366x768', '1920x1080', '911x512', '375x812') {
    foreach ($nen in 'light', 'dark') {
      engine/.venv/Scripts/python.exe tools/nut-bam-e2e.py --man-hinh .tmp/qa-bo/man-hinh.json --ra ".tmp/qa-0/nut-$rong-$nen" --goi .tmp/qa-goi/app-noidung --du-lieu .tmp/qa-bo/anh/mau --rong $rong --nen $nen --mang mat-internet
      if ($LASTEXITCODE -ne 0) { throw "quét nút $rong $nen không chạy được" }
      # Script luôn thoát 0 kể cả khi có mục lỗi: phải đếm trong nut.json
      $muc = Get-Content -LiteralPath ".tmp/qa-0/nut-$rong-$nen/nut.json" -Raw -Encoding UTF8 | ConvertFrom-Json
      $ngo = @($muc | Where-Object { $_.ket_qua -in 'loi', 'khong-phan-hoi' }).Count
      if ($ngo -gt 0) { Write-Warning "quét nút $rong $nen có $ngo mục đáng ngờ" }
    }
  }
}
finally {
  # 6. Gỡ chặn mạng khỏi phiên
  Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
}
```

Ghi chú bắt buộc:

- `ui-smoke.py` và `features-e2e.py` chạy mã của kho, nên chỉ chạy khi kho đang ở đúng SHA được kiểm.
- Quét nút luôn giữ `--mang mat-internet` (chặn phía trình duyệt); các lượt so khác biệt dùng `--cap 1`.
- `tools/nut-bam-e2e.py` cần tệp màn hình JSON; **kho hiện không có tệp nào**, Sóng 0 phải viết `.tmp/qa-bo/man-hinh.json`. Mỗi phần tử: `{ "ma", "mang", "dia_chi", "buoc": [mã JS chạy trước khi quét] }`. Dùng `buoc` để mở ô tra, ngăn kéo, màn Làm quen, thẻ chọn từ, ô gõ, Phòng khám, bản đồ, khay vớt từ, hộp Thêm/Sửa.
- `ui-smoke.py` đổi chuyển động bằng `data-motion`, **không giả lập `prefers-reduced-motion`**. Kiểm "giảm chuyển động" phải mở thêm context Playwright `reduced_motion="reduce"` (lane C, KT-V6-20).
- `features-e2e.py` (`flow_review`, `flow_add_word`, `flow_read_select`) sẽ lệch khi luồng ôn và thêm từ đổi. **Author cập nhật script trong cùng PR**; không được coi ca trượt do script là "đạt".
- Tiêu chí: `ui-smoke` in `"ok": true`, `max_cls < 0.05`, `external_reqs: []`, `file_mode_ok: true`.

### 3.4. Tầng 3: Theo 8 persona trên trình duyệt thật

Chạy trên **Edge (hoặc Chromium) thật, headless, context riêng**, qua Playwright của `engine/.venv`, luôn `args=CO_TRINH_DUYET`. **Không dùng DOM giả (jsdom)** để kết luận về giao diện, tiêu điểm, bố cục.

| Persona | Trọng tâm | Dữ liệu gốc | Lane, cổng |
| --- | --- | --- | --- |
| V1 Lan | Lần đầu mở, thăm dò 2 phút, bản đồ, Làm quen, tra một chạm | `trong` → `mau` | A, 5311 |
| V2 Hùng | Ngân sách ngày thi, khay vớt từ sau đề, ba tầng, ô gõ, phím nghe | `mau` → `thi-14-ngay` | A, 5311 |
| V3 Mai | `375 px`, ngăn kéo, ôn dở rồi quay lại, hai giỏ, nghỉ, Ngày nhẹ | `mau` + biến thể tồn đọng | B, 5312 |
| V4 Long | Nâng cấp không mất lịch, hai cửa sổ, đồng tự, từ hay quên, 2.000–5.000 từ | `lau-2.13.0` và biến thể | B, 5312 |
| V5 Minh | Mất mạng, `file://`, nguồn chậm, tắt máy chủ, máy yếu | `FILE`, `SRV`, `KHO-30`, `KHO-7MB` | C, 5313 |
| V6 Khoa | Tiêu điểm, `aria`, Telex, phím tắt, tương phản, giảm chuyển động | `FILE`, `KHO-30`, `KHO-ôn`, `KHO-tầng` | C, 5313 |
| V7 Linh | `planFill`, bộ đọc, tách và lọc câu, GOV.UK, MW | `SRV` với fixture, `KHO-tầng` | D, 5314 |
| V8 Kẻ phá hoại | Dữ liệu độc, khoá, CSP, giấy phép, gói, tải, lô `v7-4` | Sao lưu sửa tay, `KHO-C10`, `KHO-5000` | D, 5314 |

### 3.5. Tầng 4: Kiểm chứng độc lập và thử tay

Sóng 2 (mục 5.4) tái hiện lỗi mà không nhận chẩn đoán. Người học chạy danh sách ở mục 7.

### 3.6. Mở rộng `fixtureFetch` (`tools/lib/wikimedia.mjs:385`)

Hiện chỉ trả `en.wiktionary.org`, `vi.wiktionary.org`, `api.datamuse.com`; host khác nhận `404`. Gói A phải thêm (test và QA dùng chung):

```js
// [ĐỀ XUẤT] hình tệp fixture
{ "en": {}, "vi": {}, "datamuse": {},
  "wikidata": { "search": { "résumé": {} }, "entities": { "Q950511": {} } },
  "govuk":    { "search": { "address": {} }, "content": { "/duong-dan-gia": {} } },
  "mw":       { "learners": { "address": [], "qasuggest": [], "qabadkey": { "text": "…", "status": 200 } }, "collegiate": {} },
  "mwAudio":  { "address01": { "base64": "…" }, "toobig01": { "size": 600000 } },
  "cham":     { "vi.wiktionary.org": 30000 },
  "loi":      ["en.wiktionary.org"] }
```

Bốn yêu cầu kỹ thuật cho `fetch` giả:

1. Ca chậm (`cham`) **phải nghe `init.signal`** và ném lỗi khi bị huỷ; nếu không, ca "12 giây" không kiểm được gì.
2. Trả đúng `Content-Type` (MW khoá sai: **HTTP 200 `text/plain`**) và thân nhị phân cho MP3.
3. `f.calls` tiếp tục ghi mọi URL để đếm số lượt. Nhật ký ghi ra đĩa phải che `key=…`.
4. Host nằm trong `loi` thì ném lỗi mạng (KT-V5-09, KT-V5-10) `[ĐỀ XUẤT]`.

| Nguồn | Ca bắt buộc trong fixture |
| --- | --- |
| Wiktionary Anh | `record` có phát âm riêng cho danh từ và động từ, khác trọng âm; `address` với `#` và `##` (nghĩa cổ đứng trước, nghĩa hiện đại ở `##`); nhãn `lb`/`term`; `résumé` chỉ có `{{alt sp\|en\|resume#Etymology_2}}`; `resume` hai mục từ nguyên (động từ, danh từ); trang `alt sp` trỏ tiếp `alt sp` (không theo bước hai); khối `trans-top` với `Translations: Vietnamese` gồm `t+`, `t-needed`, `t-check`, chữ Hán, `tr=` |
| Wiktionary Việt | Cú pháp mới `=={{langname\|en}}==`, `==={{section\|n}}===`; cú pháp cũ; rác FVDP `((…))` và dòng thành ngữ lạc; nghĩa trùng giữa tiêu đề con; chậm 30 s |
| Wikidata | `Q950511` (danh từ `résumé`, nhãn Việt "Lý lịch trích ngang"); một mục mô tả lệch để thử chặn nhiễu; một danh từ không có nhãn `vi` |
| GOV.UK | `search.json` + `content` với `details.body` và `details.parts[].body`; ca có câu đạt; ca **0 câu**; ca **> 4 trang** (ví dụ 7 kết quả, chỉ được tải 4); hai câu gần trùng (Jaccard ≥ 0,7); một trang lỗi 500 |
| MW | Ca thường; `suggestions` (mảng chuỗi); khoá sai **HTTP 200 `text/plain`**; MP3 giả tên `bixqa001`, `ggqa001`, `3dqa01`, `_qa01`, `address01`; `toobig01` > 512 KB; `f` sai mẫu (`../x`, 65 ký tự) |

**MW giả hoàn toàn tự bịa theo cấu trúc** (`meta`, `hwi.hw`, `hwi.prs[].ipa/sound.audio`, `fl`, `def[].sseq`, `dt` với `{bc}`, `{it}`, `{wi}`): định nghĩa dạng `invented QA meaning A`. **Tuyệt đối không chép nội dung MW thật**, không lưu phản hồi MW thật vào kho, fixture, ảnh hay báo cáo. Cấu trúc này chưa đối chiếu phản hồi thật (ĐT-TĐ "Chưa kiểm"), nên đúng-sai với MW thật chỉ biết ở bước thử tay.

### 3.7. Khoá giả

Đặt trong thư mục dữ liệu tạm, không bao giờ trong `du-lieu/`:

```text
.tmp/qa-d/du-lieu/.mw-key          learners=QA-GIA-LEARNERS-0000
.tmp/qa-d/du-lieu/.mw-key.txt      (ca riêng: chỉ có tệp .txt)
                                   collegiate=QA-GIA-COLLEGIATE-0000
```

Kiểm rò rỉ: tìm chuỗi `QA-GIA-` trong phản hồi API, stdout/stderr máy chủ, tệp SQLite, tệp xuất sao lưu, gói phát hành. Chỉ được thấy ở chính hai tệp khoá.

### 3.8. Script khởi động máy chủ giả `[CHƯA CHẠY]`

`.tmp/qa-bo/may-gia.mjs`: chặn mạng, tiêm fixture, không đặt báo thức Windows, không chạy bộ máy Python.

```js
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (k) => process.argv[process.argv.indexOf(k) + 1];
const goc = path.resolve(arg('--goc'));
const port = Number(arg('--port'));
const dataDir = path.resolve(arg('--data'));
if (!/[\\/]\.tmp[\\/]qa-/.test(dataDir)) throw new Error('--data phải nằm trong .tmp/qa-*');

const gianCach = process.argv.includes('--gian-cach') ? Number(arg('--gian-cach')) : 0; // KT-V5-11: 6000

const that = globalThis.fetch;
globalThis.fetch = (u, o) => {
  const host = new URL(u?.url ?? u).hostname;
  return host === '127.0.0.1' ? that(u, o) : Promise.reject(new Error(`QA chặn mạng: ${host}`));
};

const nap = (p) => import(pathToFileURL(path.join(goc, p)).href);
const { fixtureFetch } = await nap('tools/lib/wikimedia.mjs');
const { createServer } = await nap('tools/server.mjs');
const f = fixtureFetch(JSON.parse(fs.readFileSync(arg('--fixture'), 'utf8')));
let app;
app = await createServer({
  root: goc, dataDir, port, dictNet: { fetch: f, minIntervalMs: gianCach },
  onShutdown: async () => { await app.close(); process.exit(0); },
});
app.server.listen(port, '127.0.0.1', () => console.log(`QA ${port} ${dataDir}`));
```

`.tmp/qa-bo/may.py`: mở tiến trình với môi trường người dùng giả.

```python
import subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "tests"))
from e2e_chung import CO_TRINH_DUYET, moi_truong_rieng  # noqa: E402  (CO_TRINH_DUYET dùng khi mở trình duyệt)


def mo_may(goc: Path, port: int, du_lieu: Path, fixture: Path, *them: str) -> subprocess.Popen:
    goc, du_lieu, fixture = goc.resolve(), du_lieu.resolve(), fixture.resolve()  # tiến trình con chạy ở cwd=goc
    du_lieu.mkdir(parents=True, exist_ok=True)
    nhat_ky = open(du_lieu.parent / "may.log", "a", encoding="utf-8")
    return subprocess.Popen(
        ["node", str(ROOT / ".tmp/qa-bo/may-gia.mjs"), "--goc", str(goc), "--port", str(port),
         "--data", str(du_lieu), "--fixture", str(fixture), *them],
        cwd=str(goc), env=moi_truong_rieng(du_lieu), stdin=subprocess.DEVNULL, stdout=nhat_ky, stderr=nhat_ky,
    )
```

Phía trình duyệt, chặn mọi host ngoài `127.0.0.1` và ghi lại:

```python
ngoai = []
def loc(route):
    u = route.request.url
    if u.startswith(("http://127.0.0.1:", "data:", "blob:", "file:")):
        return route.continue_()
    ngoai.append(u)
    return route.abort()
context.route("**/*", loc)
```

`ngoai` khác rỗng là lỗi, trừ liên kết ngoài do ca thử **tự bấm** (ghi rõ địa chỉ, không mở thật).

### 3.9. Ma trận cổng kiểm thử theo pha

Mọi hàng đều cần thêm: `npm run check` đạt, `ui-smoke.py --file-mode` đạt, 0 lỗi P0/P1 còn mở, không thêm dependency, người học dùng thử và đồng ý trước khi gộp. Cột persona liệt kê mọi persona có ca gắn nhãn đó.

| Cổng | Tệp test | Persona | Lệnh thêm | Tiêu chí qua cổng |
| --- | --- | --- | --- | --- |
| **Pha 1** | `tu-vung-{du-lieu,dong-tu,hang-doi,lam-quen,kham,luu-tru}`, `server.test.mjs`, `o-tra`; sửa `vocab-packs.test.mjs:259` | V1–V8 (chính: V1, V3, V4) | `ui-smoke` thêm `#/kham-tu`; khôi phục `lau-2.13.0` rồi so `.dau.json`; `file://` | Đủ `DONE MEANS` Pha 1 (ĐT-NC 6.5): 1.250 TSL; lưu một chạm bằng chuột, bàn phím, 375 px; `address` n/v hai thẻ; không hỏi từ chưa xem; 41 thẻ trễ dừng, 40 mở; lịch không đổi sau khôi phục; `knownWords` còn sau tải lại; tắt mọi công tắc thì như 2.13.0. Mười kịch bản biên (ĐT-NC 6.2) có kết quả |
| **Pha 2** | `ban-do-tu`, `vot-tu` | V1, V2, V4, V5, V8 | Làm một đề `mau` sai Part 5/7 rồi mở khay | Thăm dò khoảng 2 phút, bấm bừa không lưu; bốn nhóm cộng đúng 1.250 và 1.744; không từ nào tự vào sổ; khay không hiện trong Thi thật chưa nộp; từ chép chính tả nghe lại đúng câu; bản đồ giữ chỗ khi chờ lõi |
| **Pha 3** | `ba-tang` (viết đầu tiên), `nhieu-cung-loai`, `o-go` | V2, V3, V4, V6, V7, V8 | Đo tương phản token `--diff-*` sáng và tối | Chấm tầng 2/3 không đổi trường nào của `item.srs`; bảng chấm gõ đúng hết; thiếu nhiễu thì lùi về lật thẻ; `Space`/`Enter` không lật thẻ chọn và thẻ gõ; tắt `tiersEnabled` về lật thẻ, bật lại còn lịch. **Thủ công:** 100 câu, cùng loại và dạng 100%, ≤ 3 câu tranh cãi |
| **Pha 4** | `nhip-thi`, `doc-theo-cum` | V2, V6 | Năm biến thể `thi-14-ngay` | Đổi ngày thi thì hạn mức đúng bảng, có giải thích và nút tắt; `A S D Q` chạy ở chép chính tả và Xem lại, **không** ở Thi thật; phòng luyện đề giữ `A`–`D`, `S` theo nghĩa cũ; nhại theo không có `S`; ngắt cụm không đổi chữ chép ra |
| **Gói A** | `tu-dien-{tach-cau,xep-hang,bo-doc,may-chu,mw,govuk,du-lieu}`; sửa `datamuse-key.test.mjs:202`; thêm `view` vào `server.test.mjs:278` | V4, V5, V7, V8 | `ALLOWED_HOSTS` và CSP không đổi (so `git diff`); tìm `QA-GIA-` | **Chuyển tiếp:** phản hồi `/api/dict` có `view` **và vẫn có** `merged`, `core`, `online`, `cached` (`js/features/shared/word-tools.js:81` đọc cả bốn); chưa ép 8 KB cho toàn phản hồi. 8 lỗi bộ đọc, 16 ca tách câu, BB-1, 2, 3, 6, 7, 8 xanh; MW và GOV.UK đi qua `dictNet` |
| **Gói B** | `tu-dien-dien`; sửa `dict-app.test.mjs:413`; rồi `:536` và `server.test.mjs:278` | V1, V3, V4, V5, V6, V7, V8 | Script trạng thái: ô tra, ngăn kéo 375 px, hộp Thêm/Sửa, thẻ MW (khoá giả) | **Cuối gói:** bỏ `merged`/`core`/`online`, `/api/dict` ≤ 8 KB, chỉ `{ word, cached, view }`. Lưu 1–2 bấm, hoàn tác được; thẻ MW thay chỗ nguồn mở, form chỉ còn Từ và Từ loại; ô tra đóng ngay khi vào Thi thật; `file://` 0 yêu cầu mạng; BB-4, 5 xanh |
| **`v7-4`** (PR riêng) | `learner-dict.test.mjs` | V8 (KT-V8-26…29); V1 xem 10 từ trong ô tra `[ĐỀ XUẤT]` | `node tools/learner-dict.mjs check` rồi mới `merge` | `check` 0 lỗi; không đổi mã ứng dụng; đủ 13 từ ưu tiên + 37 TSL; chấm mù 50 mục mới trộn 50 cũ, người chấm khác người soạn: 0–2 lỗi thì mở rộng, 3–5 sửa quy trình và thử lại, > 5 dừng; người học đọc 10 từ. Không dùng MW làm đáp án |

**Ca nhiều nhãn ở các cổng:** ca nhiều nhãn (như `Pha 1 · Gói B`, `Gói A · Gói B`) không tính vào cổng đầu và bắt buộc ở cổng cuối ghi trên nhãn (khi chưa đủ gói thì ghi `Chưa chạy (chờ <cổng>)`). Riêng ở cổng Gói A, phần dữ liệu của các ca `Gói A · Gói B` được kiểm bằng test tự động: IPA (V5-06, V5-07) → `tu-dien-may-chu`; `fillMode` (V7-06) → `tu-dien-du-lieu`; nghĩa chưa khớp (V7-23) → `tu-dien-bo-doc`; GOV.UK (V7-33, V7-34) → `tu-dien-govuk`; MW (V7-40, V7-41) → `tu-dien-mw`; riêng `view` ≤ 8 KB và Mốc 1 (V8-13, V8-14) → `tu-dien-may-chu` & `server.test.mjs`. Vế giao diện của V7-19, V7-24 và Mốc 2 của V8-13, V8-14 kiểm ở cổng Gói B.

**Phụ thuộc:**

- Ô tra, nút "Đã biết", ô dán câu của Gói B cần `js/features/shared/lookup-card.js`, `contexts[]`, `state.knownWords`, hiện **chưa có** trên `main`. Cổng Gói B chỉ mở khi Pha 1 đã qua, **hoặc** Gói A đã làm đủ ĐT-NC mục 3.2 và 3.4 (mọi chỗ trong bảng 3.4, gồm `assembleState`).
- Pha 2 và Pha 3 không phụ thuộc nhau; cả hai cần Pha 1. Pha 4 cần dữ liệu `ms` ghi từ Pha 1.
- Gói A và B gộp chung một PR thì bỏ qua bước chuyển tiếp, áp thẳng tiêu chí cuối.
- Mỗi cổng sau chạy lại toàn bộ test của cổng trước (đã nằm trong `npm run check`) và ca khôi phục `lau-2.13.0` của V4 (KT-V4-01).

---

## 4. Chi tiết 239 ca kiểm thử

Mỗi bảng có cùng các cột. Cột **Kết quả** điền theo mục 1.6.

### 4.1. V1 — Lan: mất gốc, TOEIC 300–400 (31 ca)

| Mục | Hồ sơ |
| --- | --- |
| Trình độ | TOEIC 300–400, nghe yếu, không đọc nổi định nghĩa tiếng Anh. |
| Hoàn cảnh | Lần đầu mở Nhịp trên laptop gia đình, không biết thuật ngữ máy tính. |
| Thiết bị | Windows 11, `1366×768`, chuột; `127.0.0.1:5180`, kiểm lại bằng `file://`. |
| Gói dữ liệu | `trong` → `mau`. |
| Cần nhất | Biết bắt đầu từ đâu; nghĩa tiếng Việt; một chạm là lưu; không bị hỏi thứ chưa được xem. |
| Dễ bỏ cuộc khi | Gặp chữ kỹ thuật; bị hỏi từ lạ ngay; thấy con số "chấm điểm" mình quá thấp; bấm nhầm không quay lại được. |

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V1-01 | Pha 1 | P1 | — | `trong` | 1. Mở trang.<br>2. Bấm **Xem thử với dữ liệu mẫu**.<br>3. Vào `#/vocab`, `#/review`, Cài đặt → Ôn tập. | Không lỗi console mới; nhóm **Cách học từ** có công tắc của các pha đã làm, chữ dễ hiểu. | `S.knownWords.words` là `{}`; `TA.srs.up(S)` đủ khoá với mặc định ĐT-NC §3.6; `S.version === 4`. | |
| KT-V1-02 | Pha 2 | P1 | — | `mau` | 1. `#/vocab` → bắt đầu thăm dò.<br>2. Trả lời hết bằng `→` và `←`, ghi lại từng từ hiện ra. | 39 từ, mỗi từ hai nút **Biết nghĩa** / **Chưa chắc**; chuột và phím đều chạy; làm xong trong khoảng 2 phút. | 36 từ thật: 24 TSL (8 ở mỗi khoảng hạng 1–416, 417–833, 834–1250) và 12 chỉ có trong BSL; không từ nào đã có trong sổ hoặc `knownWords`. 3 từ mồi: `TA.dict.lookupCore(w) === null`. | |
| KT-V1-03 | Pha 2 | P1 | — | `mau` | Thăm dò: 0 từ mồi bấm Biết; đúng 14/24 từ TSL bấm Biết. | Ghi **khoảng 39–76% TSL**, không ghi một con số; BSL cũng là khoảng. | `knownWords.probeDoneAt` = hôm nay; `probeEstimate.tsl` ≈ `{low 0,39; mid 0,58; high 0,76}`, có `bsl`, `n`, `foils: 0`, `at`; mỗi từ bấm Biết có `words[k].src === 'probe'`. **Bền**. | |
| KT-V1-04 | Pha 2 | P1 | — | `mau` | 1. Đúng 1 từ mồi bấm Biết, 14/24 TSL.<br>2. Làm lại với 4/24 TSL. | Có chữ **ước lượng thô**. Lượt 1 lấy `(14/24 − 1/3)/(2/3)` = 37,5%; lượt 2 ra 0%, không số âm. | `probeEstimate.foils === 1`; `tsl.mid` ≈ 0,375 rồi 0; `low ≥ 0`, `high ≤ 1`. | |
| KT-V1-05 | Pha 2 | P1 | — | `mau` | 1. Bấm Biết ở 2 từ mồi.<br>2. Làm lại, bấm Biết cả 3. | Không hiện phần trăm; lời mời nhẹ "Có vài từ bấm nhanh quá, thử lại nhé"; không trách, không chữ "foil". | `S.knownWords` giống hệt trước khi thăm dò (không `probeDoneAt`, không từ mới). | |
| KT-V1-06 | Pha 2 | P1 | — | `mau` | Bỏ dở ở từ 20 bằng ba cách: nút đóng hoặc `Esc`; bấm sang trang khác; tải lại trang. | Không báo lỗi; mở lại thì làm từ đầu. | `S.knownWords` không đổi ở cả ba cách. | |
| KT-V1-07 | Pha 2 | P1 | — | `mau` sau KT-V1-03 | 1. Mở `#/vocab` ở 1366, sáng và tối.<br>2. Cộng 4 nhóm của từng danh sách.<br>3. Trong trang, xếp từng từ `l.t`, `l.b` của lõi vào nhóm. | Hai thanh TSL và BSL, 4 đoạn **Vững / Đang ôn / Tự nhận đã biết / Chưa gặp**, có số và nhãn chữ (không chỉ màu). | Tổng 4 nhóm = 1.250 (TSL) và 1.744 (BSL); mỗi từ đúng một nhóm, xét đúng thứ tự ĐT-NC §4.2.2. | |
| KT-V1-08 | Pha 2 | P1 | — | `mau` | 1. Đặt 3 thẻ TSL `interval ≥ 21`, 2 thẻ `< 21`.<br>2. Đánh dấu 4 từ khác đã biết và 1 từ trong số thẻ vững.<br>3. Quét mọi chữ, `title`, `aria-label` của bản đồ. | Vững 3, Đang ôn 2, Tự nhận 4. **Không nơi nào** có con số bằng Vững + Tự nhận (không "đã biết 7 từ"). Từ có cả thẻ lẫn `knownWords` chỉ đếm theo thẻ. | `knownWords` và `vocab` giữ riêng; vẽ bản đồ không ghi gì (`SNAP` không đổi). | |
| KT-V1-09 | Pha 2 | P2 | — | `mau` | Làm chậm `data/tu-dien-loi.js` 3 giây, mở `#/vocab`; thử thêm trang `#/` trước đó. | Có khung giữ chỗ, khi lõi về trang không nhảy (vị trí danh sách từ lệch 0 px); các trang khác không nạp lõi vì bản đồ. | `TA.dict.isLoaded()` còn `false` khi chưa vào trang Từ vựng. | |
| KT-V1-10 | Pha 2 | P1 | — | `mau` sau KT-V1-03 | 1. Bấm **Học 5 từ TSL tiếp theo**.<br>2. Bỏ chọn 1 từ.<br>3. Xác nhận thêm. | Danh sách xem trước 5 từ theo hạng tăng dần, bỏ từ đã có thẻ và đã biết, ưu tiên từ có nghĩa Việt; chưa bấm xác nhận thì chưa thêm. | Đúng 4 thẻ mới, `srs.reps === 0`, `last === null`; không thêm khi đóng hộp. **Bền**. | |
| KT-V1-11 | Pha 2 | P1 | — | `mau` | Đánh dấu đã biết để 5 ứng viên đầu chứa một cặp đồng nghĩa, trái nghĩa hoặc cùng họ; bấm **Học 5 từ TSL tiếp theo** hai lượt. | 5 từ không chứa hai từ quan hệ `sy`, `an`, `fa` với nhau (xét hai chiều); từ bị gạt hiện ở lượt sau. | Với mọi cặp trong 5 từ, `lookupCore` không liệt kê từ kia trong đồng nghĩa, trái nghĩa, họ từ. | |
| KT-V1-12 | Pha 2 | P1 | — | `mau` | Đánh dấu đã biết mọi từ TSL có nghĩa Việt; bấm **Học 5 từ**; gõ nghĩa Việt cho 1 từ, để trống 4. | Hiện nghĩa tiếng Anh kèm nguồn và ô gõ nghĩa Việt; không tự dịch. | Từ đã gõ: `meaning` là chữ gõ, không `meaningLang`. Từ để trống: `meaning` là nghĩa Anh, `meaningLang: 'en'`. | |
| KT-V1-13 | Pha 2 | P2 | — | `mau` + 41 thẻ trễ | Bấm **Học 5 từ TSL tiếp theo** và thêm. | Vẫn thêm được, có câu nói rõ chưa hỏi ngay vì còn thẻ trễ. | 5 thẻ có trong `S.vocab`; `Q.fresh` rỗng, `Q.hold === 'backlog'`. | |
| KT-V1-14 | Pha 1 | P1 | — | `mau` + 4 từ mới | **Bắt đầu ôn**, xem màn Làm quen đầu tiên, chờ 30 giây, nghe lại, `Enter`. | Có từ, phiên âm, loại từ, nghĩa, một câu, nút nghe (tự phát tối đa một lần); hai nút **Đã rõ, tiếp** và **Tôi biết từ này**; không đồng hồ đếm ngược, nút không bị khoá, không tự chuyển thẻ. | Sau `Enter`: từ có `introDone === true`. | |
| KT-V1-15 | Pha 1 | P1 | — | `mau` + 3 từ mới, ≥ 6 thẻ đến hạn, thêm 1 thẻ mới tạo từ sổ lỗi sai (`#/mistakes`) | Làm trọn lượt, ghi thứ tự mục. | Mỗi từ mới: thấy Làm quen trước, câu hỏi đầu cách ít nhất 3 mục khác; không từ nào bị hỏi trước khi được xem. Riêng thẻ tạo từ sổ lỗi sai được hỏi luôn, không qua Làm quen. | `planRun` cho khoảng cách ≥ 4 vị trí giữa mục `intro` và mục hỏi của cùng `id`; thẻ `isMistake` không có mục `intro`. | |
| KT-V1-16 | Pha 1 | P1 | — | 3 từ mới, 0 đến hạn (rồi thử 4 từ) | 1. Làm trọn lượt 3 từ.<br>2. Mở lượt sau.<br>3. Lặp với 4 từ mới. | Lượt 3 từ: không hỏi từ nào, màn cuối ghi các từ vừa làm quen sẽ hỏi ở lượt sau, không hiện "Nhớ ngay 0%". Lượt sau hỏi luôn, không làm quen lại. Mọi câu hỏi giữ đúng khoảng cách 3 mục. | Sau lượt 1: `introDone` = true, `reps === 0`, `LOG` không thêm; `Q.fresh` còn đủ 3 từ, xếp trước từ chưa làm quen. | |
| KT-V1-17 | Pha 1 | P0 | — | `mau` + 2 từ mới | Chụp `SNAP`, `LOG.length`, `D`; bấm qua hai màn Làm quen rồi kết thúc lượt. | Số thẻ mới còn lại trong ngày không giảm. | `SNAP`, `LOG.length`, `D` giữ nguyên; `srs.introduced === null`. Chỉ `introDone` đổi. **Bền**. | |
| KT-V1-18 | Pha 1 | P1 | B-08 | `dailyNewLimit = 2`, 8 từ mới | Ôn hết; bấm **Học thêm 5 thẻ mới**. | Từ chưa làm quen vẫn qua màn Làm quen trước khi bị hỏi; đủ điều kiện 3 mục như lượt thường. | Không mục nào hỏi một `id` có `introDone` rỗng; `D.nw` chỉ tăng ở lần hỏi đầu. | |
| KT-V1-19 | Pha 1 | P1 | — | `mau` + 2 từ mới | 1. Ở màn Làm quen bấm **Tôi biết từ này**.<br>2. Bấm **Hoàn tác** trong 8 giây.<br>3. Làm lại, để quá 8 giây. | Thẻ rời lượt; hoàn tác đưa về đúng chỗ; hết 8 giây thì thông báo tự tắt. | Có `knownWords.words[k]` (`src: 'review'`), thẻ `suspended: true`; sau hoàn tác cả hai trở lại như cũ. **Bền**. | |
| KT-V1-20 | Pha 1 | P2 | — | `mau` + 4 từ mới | Tắt `onboarding15s`; bắt đầu ôn. | Không có màn Làm quen, thứ tự như `2.13.0` (`js/features/review.js:50`). | Không ghi `introDone`. | |
| KT-V1-21 | Pha 1 · Gói B | P1 | B-14 | `mau`, buổi có bài đọc; câu Part 5 mẫu | 1. Bôi đen 1 từ, 4 từ, 5 từ, chữ tiếng Việt.<br>2. Bấm **Tra**. | 1–4 từ tiếng Anh: đúng **một** nút "Tra", không còn "+ Thẻ" và biểu tượng `.mw-sel`; ô nghĩa mở cạnh chữ, là `role="dialog"`; không mở cửa sổ trình duyệt mới. 5 từ và tiếng Việt: không có nút. | `settings.vocabUpgrade.lookupInline === true`; chưa bấm Lưu thì `S.vocab` không đổi. | |
| KT-V1-22 | Pha 1 · Gói B | P1 | — | `mau` | Mở bài học buổi mẫu `2026-09-25` (Part 5 giới từ), bôi đen `umbrella` trong câu "Bring an umbrella in case it rains this afternoon." (từ chưa có thẻ; nghĩa Việt lấy từ `data/tu-dien-hoc-tap.js`) → **Tra** → bấm **Lưu** một lần. | Nghĩa Việt hiện sẵn; IPA giọng Mỹ để trống, ghi "Cần mạng để chọn đúng trọng âm"; một chạm là nút thành **Đã lưu ✓**; không biểu mẫu nào bật ra; vẫn ở trang đang đọc. | 1 thẻ mới: `word`, `meaning` (Việt), `pos`, `example` = câu đang đọc, `contexts[0].sentence` = câu đó, `sessionId` đúng buổi, `srs.reps === 0`; `ipa` để trống khi không tra mạng. **Bền**. | |
| KT-V1-23 | Pha 1 · Gói B | P1 | B-04, B-11 | `mau`, bài Part 5 mẫu | 1. Trong câu "Ms. Tran has worked at the Hanoi branch ___ 2019." bôi đen `branch` (chỉ có nghĩa OEWN) → **Tra**.<br>2. Bấm chọn nghĩa đầu (không nghĩa nào chọn sẵn).<br>3. Để trống ô nghĩa Việt → **Lưu**.<br>4. Mở `#/review`. | Nghĩa tiếng Anh có nhãn nguồn, nghĩa đầu là nghĩa tổ chức (chi nhánh), không phải cành cây; có ô gõ nghĩa Việt; **không** ghi "chưa vào ôn"; câu khuyết `___` không thành ví dụ trần và **nói rõ lý do bỏ trống ví dụ**. Thẻ vào ôn. | `meaning` = nghĩa Anh ≤ 140 ký tự, `meaningLang: 'en'`; `Q.fresh` có `id` này. Gõ nghĩa Việt thì chữ gõ thắng, không `meaningLang`. | |
| KT-V1-24 | Pha 1 · Gói B | P1 | — | `mau` | Tra một chuỗi không có trong mọi nguồn (`zqorvex`) → **Lưu** không gõ nghĩa; sau đó thêm nghĩa. | "Chưa có trong từ điển"; sau Lưu ghi rõ **chưa vào ôn** vì thiếu nghĩa; thêm nghĩa thì vào ôn. | `meaning === ''`, không có trong `Q.fresh`; sau khi thêm nghĩa thì có. | |
| KT-V1-25 | Gói B | P2 | — | `mau`, ngoại tuyến | Tra một từ chỉ có nghĩa OEWN, nhấn `Enter` ngay; rồi bấm chọn một nghĩa, `Enter`. | Không nghĩa nào chọn sẵn; `Enter` đầu không lưu; nói được phải chọn nghĩa (ĐT-TĐ §2.2). | Sau `Enter` đầu `T(w)` rỗng; sau khi chọn có đúng 1 thẻ, đúng nghĩa đã chọn. | |
| KT-V1-26 | Pha 1 | P0 | — | `mau` | 1. Lưu từ bằng ô tra, bấm lần hai.<br>2. Lưu lại, ôn 1 lượt, mở ô tra, bấm nút đã lưu.<br>3. Lưu từ khác, sửa nghĩa ở `#/vocab`, bấm nút đã lưu trong ô tra.<br>4. Thử trên từ có sẵn từ trước. | Chỉ bước 1 bỏ lưu. Bước 2–4 báo **Từ này đã có lịch ôn** và mở chi tiết; không hỏi xoá ngầm. | Bước 1: `T(w)` rỗng. Bước 2–4: thẻ còn nguyên `srs`, `contexts`, nghĩa đã sửa. **Bền**. | |
| KT-V1-27 | Pha 1 | P1 | — | `mau` | 1. Trong ô tra bấm `K`.<br>2. **Hoàn tác**.<br>3. `K` hai lần.<br>4. Đóng ô, gõ `K` ngoài ô; gõ `K` trong ô nghĩa Việt. | **Đã biết** bật/tắt đúng; Hoàn tác trong 8 giây; `K` ngoài ô không làm gì; trong ô nhập là chữ. | `knownWords.words[k] = {at, src:'lookup'}` rồi bị bỏ; khoá giữ dấu, chữ thường. Không tạo thẻ. **Bền**. | |
| KT-V1-28 | Pha 1 · Gói B | P1 | B-12 | `mau` | 1. Mở ô tra, `Esc`.<br>2. Bật Telex, gõ nghĩa Việt, `Enter` chốt chữ.<br>3. Bấm đúp nút **Lưu**.<br>4. Đang ở `#/review`, mở ô tra, bấm `R`, `1`, `Space`. | Mở: tiêu điểm vào **Lưu**; `Esc` trả tiêu điểm chỗ cũ; `Enter` khi đang gõ dở không lưu; bấm đúp không thành lưu rồi bỏ; phím trong ô không lật hay chấm thẻ phía sau. | Đúng 1 thẻ sau bấm đúp; `LOG.length` không đổi ở bước 4. | |
| KT-V1-29 | Pha 1 | P1 | B-03 | `mau`, `file://` | Ngắt mạng; tra, lưu, ôn, mở bản đồ (khi có Pha 2); theo dõi yêu cầu mạng. | Mọi việc chạy, không báo lỗi đỏ, ẩn phần cần mạng. | 0 yêu cầu `http(s)`; **Bền** qua `localStorage` (`js/core/storage.js:5`). | |
| KT-V1-30 | Nền | P2 | B-03 | `mau`, `127.0.0.1` | Chưa mở từ điển lần nào; tắt máy chủ; bấm **Tra từ điển**. | Báo bằng lời thường (mất kết nối, thử lại); không chữ `node tools/…`, `data/…js`. | Không mất chữ đang gõ; không thêm thẻ. | |
| KT-V1-31 | Xuyên pha · Gói B | P2 | B-09 | `mau`, `trong` | 1. Trên `mau`: đi qua thăm dò, bản đồ, Làm quen, ô tra, Cách học từ, toast, màn cuối lượt, Phòng khám.<br>2. Trên `trong`: mở `#/visual-dict`, rồi `#/vocab` → hộp **Bộ từ theo sách**.<br>3. Gom toàn bộ chữ hiển thị và `aria-label`. | Không có `introDone`, `knownWords`, `meaningLang`, `vocabUpgrade`, `tier`, `cloze`, `produce`, `leech`, `hold`, `backlog`, `probe`, `foil`, `null`, `undefined`, đường dẫn tệp hay lệnh. Ở `#/visual-dict` và hộp Bộ từ theo sách: không lộ `tai-lieu/visual-toeic/`, không chữ `Stage`. Câu ngắn, tiếng Việt thường. | — (chỉ kiểm chữ). | |

### 4.2. V2 — Hùng: nước rút, TOEIC 700 → 850+ (43 ca)

| Mục | Hồ sơ |
| --- | --- |
| Trình độ | TOEIC 700, đích 850+. |
| Hoàn cảnh | Thi sau 14 ngày, rồi 7, 0 và cả khi đã qua ngày thi; học 2–3 giờ mỗi tối. |
| Thiết bị | Windows, `1920×1080` và `1366×768`, bàn phím là chính; `127.0.0.1:5180`. |
| Gói dữ liệu | `mau` → `thi-14-ngay`. |
| Cần nhất | Bớt từ mới đúng lúc; sửa đúng từ hay chọn nhầm; luyện sát Part 5; nghe lại nhanh. |
| Dễ bỏ cuộc khi | Lịch bị xáo; máy chấm oan; đáp án nhiễu lộ liễu hoặc hai đáp án đúng; gợi ý chen vào lúc thi. |

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V2-01 | Pha 4 | P1 | — | `thi-14-ngay`, `dailyNewLimit 15`, 40 từ mới | Đặt ngày thi = hôm nay + 31, rồi + 30; mỗi lần mở `#/review`. | +31: tối đa 15 thẻ mới, không dòng giải thích. +30: tối đa 8, có dòng giải thích và nút **Tắt điều chỉnh**. | `Q.fresh.length` = 15 rồi 8; `SNAP` không đổi. | |
| KT-V2-02 | Pha 4 | P1 | — | như trên | Ngày thi + 15 rồi + 14. | +15: 8 thẻ mới. +14: 5 thẻ; từ hay chọn nhầm và từ khó lên trước. | `Q.fresh.length` = 8 rồi 5; đổi thứ tự, không đổi `due`. Với `dailyNewLimit 3` thì +14 ra 3. | |
| KT-V2-03 | Pha 4 | P1 | — | như trên | Ngày thi + 8, + 7, + 0. | +8: 5 thẻ. +7 và 0: **0 thẻ mới**, có lý do; có mẫu lọc **Lỗi hay gặp**. | `Q.fresh` = 5, 0, 0; `settings.fsrs.retention` và mọi `due` không đổi. | |
| KT-V2-04 | Pha 4 | P1 | — | như trên | Ngày thi = hôm qua; rồi để trống. | Về như thường, không dòng giải thích, không nhắc trễ thi. | `Q.fresh.length === 15`; `examBudgetMode` vẫn `'auto'`. | |
| KT-V2-05 | Pha 4 | P1 | — | ngày thi + 7 | Bấm **Tắt điều chỉnh**; tải lại; bật lại trong Cài đặt. | Thẻ mới trở lại ngay; bật lại thì về 0. | `settings.vocabUpgrade.examBudgetMode` `'off'` rồi `'auto'`. **Bền**. | |
| KT-V2-06 | Pha 4 | P1 | — | +14 ngày, 41 thẻ trễ, hôm nay là Ngày nhẹ | Mở `#/review`; gỡ lần lượt từng ràng buộc. | Hạn mức là số nhỏ nhất (0); câu giải thích đúng ràng buộc đang chặn; gỡ hết thì ra 5. | `Q.hold` đổi theo lý do mạnh nhất; `due` không đổi. | |
| KT-V2-07 | Pha 4 | P1 | — | 4 thẻ đến hạn: A `wrongChoices` 3 ngày có lỗi `confident`; B 10 ngày không; C 15 ngày; D không lỗi | Mở lượt ôn, ghi thứ tự. | A trước, rồi B; C và D theo thứ tự thường. | Nối `wrongChoices[].qid` với sổ lỗi; chỉ đổi thứ tự, `SNAP` không đổi trước khi chấm. | |
| KT-V2-08 | Pha 2 | P1 | — | `thi-14-ngay` | Nộp đề; cuối trang kết quả mở khay. | Khay gập sẵn, có số lượng, không tự bật; câu cùng họ từ có nhãn **dạng từ**; câu đã điền đáp án. Duyệt từng từ mới thêm. | Chưa bấm thì `S.vocab` không đổi. Thêm xong: thẻ từ đáp án có `contexts[]`, `wrongChoices[{word, part, qid, at}]`. | |
| KT-V2-09 | Pha 2 | P1 | — | `thi-14-ngay` | Mở khay với câu sai Part 6; làm cả bài tập ở `#/quiz/:id`. | Ứng viên Part 6 kèm câu quanh chỗ trống; cuối bài tập cũng có khay. | `contexts[].sentence` ≤ 260 ký tự, có dạng của từ. | |
| KT-V2-10 | Pha 2 | P1 | — | `thi-14-ngay`, Part 7 | Xem câu khớp ≥ 2 từ và câu chỉ khớp 1 từ; sửa một vế, bỏ cặp kia. | Cụm 2–4 từ; cặp ghi **Có thể là cặp diễn đạt**, hai vế sửa được; câu khớp 1 từ không gợi ý gì. | Chỉ cặp đã duyệt được ghi; chữ đã sửa được giữ. | |
| KT-V2-11 | Pha 2 | P1 | — | bài chép có từ sai | Làm xong bài; mở khay; bấm nghe lại ở một ứng viên; thêm. | Chỉ từ nội dung; nghe đúng đoạn câu đó. | `contexts[0].source` = `{kind:'dictation', id, seg, start, end}`, `start < end`. | |
| KT-V2-12 | Pha 2 | P1 | — | đề có ≥ 20 từ ứng viên | Mở khay; đóng; mở lại; tải lại. | Tối đa 12; không từ chức năng, tên riêng, số, từ đã biết, từ vững; thứ tự: rất chắc mà sai → TSL → BSL. Đóng không mất gì. | Ứng viên tính lại giống nhau; không ghi gì khi chỉ xem. | |
| KT-V2-13 | Pha 2 | P0 | — | đáp án đúng đã có thẻ có lịch; thẻ đủ 5 `wrongChoices` | Thêm từ khay. | Báo từ đã có; không sinh thẻ thứ hai. | Số thẻ không đổi; `srs`, `cards` giống hệt; `wrongChoices.length ≤ 5`, bỏ lỗi cũ nhất; `contexts.length ≤ 5`. **Bền**. | |
| KT-V2-14 | Xuyên pha | P1 | — | `thi-14-ngay` | Mở ô tra rồi vào **Thi thật**; trong khi thi: bôi đen, `Alt+M`, `A` `S` `D` `Q`, xem cuối phần. | Ô tra đóng ngay; không nút Tra, không khay, không gạch chân, không `/`; trang tĩnh (Q4). Khay chỉ hiện sau khi nộp. | `TA.router.isExamLocked() === true`; `S.vocab`, `knownWords` không đổi. | |
| KT-V2-15 | Pha 3 | P0 | — | thẻ `srs.interval 20`, đã mở `context`, `produce` | Ôn thẻ tầng 2 (đúng, sai, Tôi đoán) và tầng 3 (đúng, sai, Teach Me, học lại), rồi Hoàn tác một lượt. | Thẻ ghi rõ đang luyện kiểu nào; hoàn tác được. | `JSON.stringify(item.srs)` **giống hệt** trước; chỉ `cards.context` / `cards.produce` đổi; `LOG[].k` là `'context'` / `'produce'` (bẫy `js/domain/srs.js:196`). | |
| KT-V2-16 | Pha 3 | P1 | — | 3 thẻ `interval` 6, 7 (có câu), 7 (không câu) | Ôn; chuyển sang hôm sau. | Chỉ thẻ thứ hai mở tầng 2, từ **ngày sau**. | `TA.srs.tierOf`: 1 cho tới khi có lịch; `item.tier` không được mã dùng để quyết định. | |
| KT-V2-17 | Pha 3 | P1 | — | (a) `context.interval` 13 và 14; (b) không câu, `srs.interval` 14; (c) bật **Tôi cần dùng từ này khi Nói/Viết**; (d) như (c) nhưng chỉ có nghĩa Anh; (e) chỉ đặt `targetSpeaking` | Ôn qua hai ngày. | Mở tầng 3 ở 14, (b), (c); không mở ở 13, (d), (e). | `cards.produce` chỉ xuất hiện sau lượt trả lời ở (14), (b), (c); (d) có `meaningLang: 'en'`. | |
| KT-V2-18 | Pha 3 | P1 | — | thẻ có đủ 3 tầng | Quên thẻ tầng 1; hôm sau nhớ lại. | Tầng 2, 3 tạm ẩn rồi hiện lại. | `srs.reps === 0` khi ẩn; `cards.context`, `cards.produce` không đổi một trường. | |
| KT-V2-19 | Pha 3 | P1 | — | 25 thẻ đủ điều kiện tầng 2, `dailyNewLimit 15` có 20 từ mới | Ôn cả ngày; thêm 41 thẻ trễ, hôm sau mở. | Mỗi ngày tối đa 10 thẻ tầng mới; thẻ mới thường vẫn đủ 15; đang tạm dừng thì 0 thẻ tầng mới. | Đếm lịch tầng có `introduced === hôm nay` ≤ 10; `Q.tierLeft` đúng; `TIER_OPEN_DAILY === 10`. | |
| KT-V2-20 | Pha 3 | P1 | — | từ có `cards.cloze`; từ có `cards.rev`; từ có `cards.forms`; một thẻ từ lỗi sai | Ôn qua hai ngày, `interval ≥ 21`. | Không hai thẻ cùng một kĩ năng; thẻ lỗi sai không có tầng. | `cloze` → không `context`; `rev`/`forms` → không `produce`; `tierOf` 2, 3, 3; `isMistake` giữ 1. | |
| KT-V2-21 | Pha 3 | P0 | — | thẻ đã có lịch tầng | Tắt `tiersEnabled`, ôn một ngày; bật lại. | Tắt: mọi thẻ lật như cũ. Bật: dạng Part 5 và gõ trở lại. | `cards.context`, `cards.produce` còn nguyên từng trường suốt lúc tắt. **Bền**. | |
| KT-V2-22 | Pha 3 | P1 | — | 100 từ TSL có câu | Trong trang, sinh đề bằng `TA.vocabQuiz` cho cả 100 từ; soát tay 20 câu cần `-ed`, `-s`, `-ing`. | 4 lựa chọn cùng loại từ và cùng dạng với chữ trong câu (`addressed` → ba nhiễu quá khứ); tối đa 3/100 câu tranh cãi. | Không nhiễu nào đồng/trái nghĩa, cùng họ (hai chiều), biến thể Anh–Mỹ, có sẵn trong câu, hoặc thiếu nghĩa; không hai nhiễu đồng nghĩa nhau. | |
| KT-V2-23 | Pha 3 | P1 | — | một thẻ tầng 2 | Vẽ lại 10 lần (tải lại, đổi trang). | Thứ tự 4 đáp án không đổi trong ngày. | `options` cố định theo `seeded(id thẻ, ngày)` (`js/domain/fsrs.js:154`). | |
| KT-V2-24 | Pha 3 | P1 | — | từ không đủ 3 nhiễu sạch | Ôn thẻ tầng 2 đó. | Lùi về lật thẻ điền từ, có nghĩa; không hiện 2–3 lựa chọn. | `TA.vocabQuiz` trả `null`; chấm vẫn ghi `cards.context`. | |
| KT-V2-25 | Pha 3 | P1 | — | thẻ tầng 2 | Xem trước khi trả lời; bấm `Space`, `Enter`; rồi phím `1`–`4`; xem lời giải. | Luôn có dòng **Ý cần**; `Space`/`Enter` không lật; sau trả lời đủ 4 dòng (từ, loại, nghĩa, câu giải thích), nút không nhảy chỗ; trình đọc màn hình đọc kết quả. | Đúng → `g: 3`, sai → `g: 1`, `m: 'mc'`; sai thì thêm `wrongChoices {part:'', qid:'on-tap'}`. | |
| KT-V2-26 | Pha 3 | P1 | — | thẻ tầng 2 | Chọn đúng rồi bấm **Tôi đoán**. | Ghi nhận là quên, từ sẽ quay lại. | Lượt đó `g: 1`, chỉ một bản ghi `LOG` cho lượt. | |
| KT-V2-27 | Pha 3 | P1 | — | thẻ tầng 2 có câu `confirmed`; thẻ đã có 20 `badContexts`; một thẻ tầng 2 khác có ≥ 2 câu `confirmed` | 1. Bấm **Câu này có hai đáp án đúng**; ôn lại hôm sau.<br>2. Với thẻ thứ hai, ôn hai lượt đến hạn liên tiếp, ghi câu hiện. | Sang thẻ kế; câu đó không hiện lại (kể cả câu lấy từ `example` hay đề đã làm). Thẻ thứ hai xoay vòng câu: lượt sau không lặp ngay câu vừa hỏi. | Câu `confirmed: false`; khoá câu vào `badContexts` (≤ 20); `LOG.length`, `cards.context` không đổi. **Bền**. | |
| KT-V2-28 | Pha 3 | P1 | — | thẻ tầng 3 | 1. `Enter` khi ô trống.<br>2. Bật Telex gõ `address`, `Enter` chốt chữ.<br>3. Gõ có `đ`/dấu thanh. | (1) **Gõ từ, hoặc bấm Không nhớ**. (3) Nhắc tắt bộ gõ. Không mất lượt; `Enter` lúc đang ghép chữ không nộp. Ô `lang="en"`, tắt tự sửa. | `TA.typing.judge` trả `trong` / `bo-go`; `LOG.length` không đổi. | |
| KT-V2-29 | Pha 3 | P1 | — | đáp án `colour`, `color`, `résumé` | Gõ `color`, `colour`, `resume`, `  RÉSUMÉ `. | Đều đúng. | `dung`, `g: 3`, `m: 'type'`. | |
| KT-V2-30 | Pha 3 | P1 | — | từ trong sổ là `address` | Gõ `addressed`, rồi `address`; lần khác gõ sai dạng hai lần. | **Đúng từ rồi, câu cần dạng khác**; đúng một lần thử lại. | Sửa đúng → `g: 2`; hai lần sai → `g: 1`; một bản ghi `LOG`. | |
| KT-V2-31 | Pha 3 | P1 | — | `fee` (3), `agenda` (6), `negotiate` (9) | Gõ `fea`; `agnda`, `agnd`; `negotaite`, `negoiat`, `negoat`. | `fea` sai ngay; `agnda`, `negotaite`, `negoiat` được **chỉ vị trí lệch**, chưa lộ chữ, thử lại một lần; `agnd`, `negoat` sai. | `gan` sửa đúng → `g: 2`; `sai` → `g: 1`. | |
| KT-V2-32 | Pha 3 | P1 | — | đáp án `effect` | Gõ `affect`; gõ từ vô nghĩa; bấm **Không nhớ**. | `affect` là sai dù lệch 1 chữ; hiện đáp án, chữ thừa gạch ngang, chữ thiếu gạch chân (sáng/tối ≥ 4,5:1); đọc một câu "Bạn gõ…, đáp án…". | `sai`, `g: 1`, lịch `cards.produce`. | |
| KT-V2-33 | Pha 3 | P1 | — | đáp án `address` | Bấm **Teach Me** → gõ; bấm lần hai → gõ. Làm một lượt đúng sau gợi ý, một lượt sai hết. | Nấc 1 `a······`, nấc 2 `addr···`; không có nấc 3. | Đúng sau gợi ý `g: 2`; sai hết `g: 1`; `m: 'teach'`. Chế độ 2 nút vẫn ghi được 2. | |
| KT-V2-34 | Pha 3 | P1 | — | thẻ tầng 3 đã mở | Tắt `typingInTier3`, ôn. | Lật thẻ Việt → Anh, không ô gõ, đáp án không lộ ở mặt trước. | Ghi vào `cards.produce`, `m: 'flip'`. | |
| KT-V2-35 | Pha 3 | P1 | B-06 | lượt ≥ 30 thẻ, đủ 3 tầng | Sai ở gõ, ở chọn, ở lật; theo dõi tới khi gặp lại; cố sai liên tiếp. | Gặp lại sau 5–10 thẻ, dễ hơn một nấc: Gõ → Chọn 4; Chọn 4 → Lật điền từ; Lật → Lật kèm câu (câu không lộ nghĩa). Tối đa 3 lần/lượt; không ghi "nhớ 100%" khi vừa quên. | Mục `{kind, relearn:true, as}`: `kind` giữ lịch vừa sai; `due`, `interval`, `stability` không đổi vì học lại. | |
| KT-V2-36 | Pha 4 | P1 | — | chép chính tả màn từng câu | Tiêu điểm ngoài ô gõ: `A` `S` `D` `Q`. Trong ô gõ: gõ `asdq`. Bấm 4 nút tương ứng. | Câu trước, nghe lại, câu sau, Peek 2 giây rồi che; trong ô gõ là chữ, `Tab`, `Ctrl+←/→` vẫn chạy; không chuyển động. | Mỗi lần Peek tăng `hints` của câu đó. | |
| KT-V2-37 | Pha 4 | P1 | — | xem lại đề nghe; màn nhại theo | Xem lại: `A` `S` `D` `Q`. Nhại theo: cả bốn. | Xem lại chạy đủ. Nhại theo: `A` `D` `Q`; `S` vẫn là thu âm (`js/features/dictation.js:1801`), không phát lại chồng. | Nghe lại không ghi `LOG`, không đổi bài đã nộp. | |
| KT-V2-38 | Pha 4 | P1 | — | phòng luyện đề Part nghe; Thi thật Q4 | Bấm `A`–`D`, `S`, `Q`. | Luyện: `A`–`D` chọn đáp án, `S` là **Mình chắc chắn** (`js/domain/exam.js:1681`, `:1700`), `Q` không hiện lời. Thi thật: không phím nghe nào. | Đáp án và cờ `confident` ghi đúng như `2.13.0`. | |
| KT-V2-39 | Pha 4 | P1 | — | bài học dài, xem lại Part 7 | Bật `slashReading`; bôi đen đoạn có `/`, sao chép, bấm **Tra**; tắt bật lại. | Cụm 3–7 từ; `/` là `aria-hidden`; không dùng khi đang làm bài. | `getSelection().toString()` và chữ dán ra không có ` / ` thừa; `contexts[].sentence` là câu gốc. | |
| KT-V2-40 | Pha 4 | P1 | — | `mau` trước và sau thăm dò | Mở Xem lại Part 7 và bài học. | Chưa thăm dò: không phần trăm, chỉ **N từ TOEIC chưa có trong sổ**. Sau thăm dò: có phần trăm, bỏ tên riêng và số, có ghi chú giả định. Đang làm bài: không hiện. | Chỉ đọc; `knownWords`, `SNAP` không đổi. | |
| KT-V2-41 | Pha 4 | P2 | — | bài có từ đang ôn, từ TSL chưa gặp, từ hiếm, `the`, `people` | Xem ở sáng và tối; bấm câu có đúng một từ chưa quen. | Nét liền / nét đứt / chữ xám không gạch; `the`, `people` không xám; câu `1T` có dấu, bấm mở ô tra đúng từ. | Từ hiếm = ngoài TSL, BSL, NGSL, NAWL. | |
| KT-V2-42 | Pha 1 · Pha 4 | P1 | — | mọi kiểu thẻ | Lật/chọn/gõ/nghe; để một thẻ 70 giây mới trả lời. | Không đồng hồ trên thẻ. | Mỗi bản ghi mới có `ms` nguyên trong `0..60000` (tính tới lúc trả lời, không gồm đọc đáp án), `m` ∈ `flip, mc, type, listen, teach`; khoá `(t, card_id, grade)` không trùng. | |
| KT-V2-43 | Pha 4 | P2 | — | `LOG` dựng sẵn: 19 rồi 20 lượt đúng mỗi loại `m`, `ms` 2400/2500/6000/6001, có lượt `r:1` | Mở Tiến độ. | Nhanh `< 2,5 s`, vừa `2,5–6 s`, chậm `> 6 s`, tách theo `m`; dưới 20 lượt ghi **chưa đủ dữ liệu**. | Bỏ lượt học lại và lượt quên; mở trang không đổi lịch hay điểm. | |

### 4.3. V3 — Mai: đi làm, 10–15 phút, điện thoại `375 px` (18 ca)

| Mục | Hồ sơ |
| --- | --- |
| Trình độ | TOEIC khoảng 500–600. |
| Hoàn cảnh | Học giờ nghỉ, hay bị gọi giữa chừng; có đợt nghỉ 10 ngày rồi quay lại. |
| Thiết bị | Giả lập `375×812`, cảm ứng (`hasTouch`, `isMobile`), sáng và tối; `127.0.0.1:5180`. |
| Gói dữ liệu | `mau` + biến thể tồn đọng. |
| Cần nhất | Mở lên biết làm gì; một tay bấm được; dở dang thì làm tiếp; nghỉ không bị phạt. |
| Dễ bỏ cuộc khi | Nút chấm bị che; thấy "tường nợ thẻ"; mất tiến độ; bị nhắc đứt chuỗi. |

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V3-01 | Pha 1 · Gói B | P1 | B-13 | `mau`, từ nhiều nghĩa; ghi chú 200 ký tự liền | Chạm giữ một từ → **Tra** → **Xem thêm**, mở phần **Mở rộng**; sáng và tối. | Ngăn kéo đáy cao ≤ 70% màn (≤ 568 px), cuộn bên trong, trang sau không trôi theo; không cuộn ngang; nút ≥ 44 px; đóng trả đúng vị trí đọc. | Chỉ xem thì `S.vocab` không đổi. | |
| KT-V3-02 | Pha 1 · Gói B | P1 | B-13 | bài Part 5, câu gần đáy màn | Chạm bôi đen từ ở đầu, giữa, sát đáy; mở ô tra. | Nút **Tra** và ngăn kéo không đè **Kiểm tra**, **Mình chắc chắn**, thanh tab, nút chọn của hệ điều hành; phần tử đang có tiêu điểm không bị che. | Đáp án đã chọn còn nguyên. | |
| KT-V3-03 | Pha 1 | P1 | B-02 | `mau`, linh vật bật, nút `Aa` bật | `#/review` → lật 8 thẻ; chế độ 2 nút và 4 nút; sáng và tối; thử kéo `Aa` sát đáy. | `elementFromPoint` tại tâm và 4 góc mỗi nút chấm trả đúng nút đó; không bị linh vật (`kiemChoDau`, `js/features/linh-vat.js:250`) hay `Aa` (`js/features/mw.js:274`) đè. | Chạm **Nhớ** ghi đúng `g: 3`. | |
| KT-V3-04 | Pha 1 · Pha 3 | P1 | B-15 | thẻ dài: ảnh, họ từ, 5 ngữ cảnh, Tập phát âm | Lật thẻ; làm màn Làm quen, thẻ chọn 4, thẻ gõ (mở bàn phím ảo, chiều cao còn ~450 px). | Mọi nút chấm, **Đã rõ, tiếp**, 4 đáp án, ô gõ và nút nộp cuộn tới được, không mất; thẻ gọn: hai hàng US/UK (B-15, chưa sửa) không được đẩy nút chấm khỏi tầm. | Không lượt nào bị ghi khi chỉ cuộn. | |
| KT-V3-05 | Pha 1 | P1 | B-10 | 5 từ mới, 6 đến hạn | Xem 2 màn Làm quen rồi tải lại; lần khác đóng tab, mở lại. | Không xem lại màn đã làm quen; biết còn việc và có nút ôn tiếp; từ đã làm quen vẫn được hỏi. | `introDone` của 2 từ còn `true` (**Bền**), `LOG` không thêm, hạn mức thẻ mới không trừ. | |
| KT-V3-06 | Pha 1 | P0 | B-10 | 8 thẻ đến hạn | Chấm 4 (1 quên); tải lại; lần khác đóng tab rồi mở. | Sau tải lại: **Ôn tiếp** và câu "Lượt ôn trước dừng giữa chừng" (`js/features/review.js:12`, `OPEN_KEY`). Đóng tab: vẫn thấy số thẻ còn đúng và đường ôn tiếp rõ ràng. | 4 lượt còn trong `LOG`, `D.rv === 4`, lịch đã đổi giữ nguyên. **Bền**. | |
| KT-V3-07 | Pha 3 | P1 | B-10 | thẻ gõ tầng 3, thẻ chọn tầng 2 | Gõ dở nửa từ (hoặc dùng Teach Me nấc 1) rồi chuyển ứng dụng, tải lại. | Mở lại thẻ đó được hỏi lại đúng kiểu; không chấm sai vì bỏ dở. | Không bản ghi `LOG`, `cards.produce` không đổi. | |
| KT-V3-08 | Pha 1 | P1 | — | mọi lịch đẩy quá hạn như nghỉ 10 ngày: 12 thẻ trễ 1–7, 45 trễ > 7, 10 đến hạn | Mở `#/` rồi `#/review`. | Hai giỏ, câu giải thích tạm dừng thẻ mới; không báo lỗi, không nhắc đứt chuỗi, không lời trách. | `Q.hold === 'backlog'`, `Q.fresh` rỗng; không `due` nào bị dời. | |
| KT-V3-09 | Pha 1 | P1 | — | `mau` | Cài đặt: đặt nghỉ 3, 7, 14 ngày, một ngày cụ thể +60, thử +61; ngày cuối đúng bằng hôm nay. | Lưu được tới 60 ngày, +61 bị chặn hoặc kẹp có báo; số trên thanh điều hướng = 0; trang Ôn nói đang nghỉ tới ngày nào. | `vocabUpgrade.vacationUntil` đúng `YYYY-MM-DD`; `Q.due`, `Q.fresh` rỗng, `hold: 'vacation'`, kể cả ngày cuối. **Bền**. | |
| KT-V3-10 | Pha 1 | P1 | — | đang nghỉ | Bấm **Vẫn ôn hôm nay**, ôn 3 thẻ, quay ra. | Có thẻ để ôn; chế độ nghỉ không tự tắt. | `buildQueue(…, {force: true})` có thẻ; `vacationUntil` không đổi; 3 lượt ghi bình thường. | |
| KT-V3-11 | Pha 1 | P1 | — | `vacationUntil` = hôm qua | Mở `#/`, `#/review`, `#/progress`. | Trở lại bình thường, thẻ trễ vào hai giỏ; không phạt, không nhắc chuỗi. | `SNAP` không đổi trước khi ôn; `due` cũ giữ nguyên. | |
| KT-V3-12 | Pha 1 | P1 | — | (a) 41 thẻ trễ; (b) 40 trễ + 30 đến hạn hôm nay; (c) `autoPauseNewAt = 0` với 200 trễ; có từ mới | Mở `#/review` từng biến thể. | (a) 0 thẻ mới, câu "còn 41 thẻ trễ… còn 40 thẻ trở xuống thì mở lại". (b), (c) vẫn có thẻ mới. | `Q.overdue` = 41, 40, 200; thẻ đến hạn hôm nay không tính; `hold` chỉ ở (a). | |
| KT-V3-13 | Pha 1 | P1 | — | 5 thẻ trễ 1–7 ngày, 35 thẻ trễ > 7 ngày | Ôn 5 thẻ mới trễ + 8 thẻ trễ lâu; thoát; tải lại; ôn tiếp; sang hôm sau. | Giỏ mới trễ đi trước đủ 5; tổng trễ lâu trong ngày đúng 20 dù mở nhiều lượt; hôm sau còn 15. | Đúng 20 bản ghi `late: 1` trong ngày; học lại trong lượt không có `late`. **Bền**. | |
| KT-V3-14 | Pha 1 | P2 | — | một thẻ trễ 7 ngày, một thẻ trễ 8 ngày | Mở trang Ôn. | Thẻ 7 ngày ở giỏ mới trễ, thẻ 8 ngày ở giỏ trễ lâu. | `Q.late7`, `Q.late8` phản ánh đúng. | |
| KT-V3-15 | Pha 1 | P1 | — | hôm nay trong `easyDays`; 20 đến hạn; có từ mới | Ôn 4 thẻ, thoát, mở lại; ôn đủ. | 0 thẻ mới; lúc đầu 10 thẻ, sau 4 còn 6, sau 10 hết; số không co thêm. | `Q.due.length` = 10, 6, 0 theo `⌈(còn + đã ôn)/2⌉ − đã ôn`; `Q.fresh` rỗng. | |
| KT-V3-16 | Nền | P2 | B-07 | 40 thẻ đến hạn | Thêm liên tiếp 15 từ rồi mở `#/review`; bấm **Nhịp nhanh 5 phút**. | Tối đa 3 toast (`js/core/ui.js:22`), không che nút bắt đầu ở 375 px; lượt 15 thẻ, xong ghi còn bao nhiêu. | `LOG` thêm đúng số thẻ đã chấm. | |
| KT-V3-17 | Pha 1 | P2 | B-08 | `dailyNewLimit 2`, 7 từ mới | Xem màn đầu; ôn hết; xem màn cuối. | Ghi rõ còn 5 thẻ mới chờ, có **Học thêm 5 thẻ mới** (`js/features/review.js:33`). Khi tạm dừng vì tồn đọng thì nói đúng lý do đó, không nói "giới hạn mỗi ngày". | `Q.totalNew − Q.fresh.length === 5`. | |
| KT-V3-18 | Pha 1 | P1 | C-04 | đồng hồ 23:59; `vacationUntil` = hôm nay; đang giữa lượt `force` | Qua 00:00, chấm thẻ, kết thúc lượt, mở lại. | Lượt sau tính theo ngày mới: hết nghỉ, hạn mức mới; không kẹt màn "Xong lượt ôn". | `daily` ghi đúng ngày của từng lượt; không mất lượt. | |

### 4.4. V4 — Long: dùng lâu, 2.000–5.000 từ (35 ca)

| Mục | Hồ sơ |
| --- | --- |
| Trình độ | TOEIC 750+, học hơn 3 tháng. |
| Hoàn cảnh | Vừa nâng cấp từ `2.13.0`; hay mở 2 cửa sổ; nhiều từ đồng tự và từ quên mãi. |
| Thiết bị | Windows, `1366×768`; `127.0.0.1:5180` hai cửa sổ; thử khôi phục cả ở `file://`. |
| Gói dữ liệu | `lau-2.13.0`. |
| Cần nhất | Không mất một lịch ôn nào; chữa được từ hay quên; lọc ôn mà không phá lịch. |
| Dễ bỏ cuộc khi | Dữ liệu cũ đổi hoặc mất; hai cửa sổ đè nhau; trang chậm. |

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V4-01 | Pha 1 | P0 | — | `lau-2.13.0`; `tag-2.13.0.json` (mục 1.3) | Cài đặt → Dữ liệu → **Khôi phục từ tệp**; làm ở máy chủ và `file://`, với cả hai tệp. | Khôi phục xong, số từ đúng, không lỗi. | Từng `srs` (kể cả `due`, `stability`), `cards`, `reviewLog` giống tệp sao lưu; `version === 4` (`js/core/store.js:8`); `knownWords: {words:{}}`; `vocabUpgrade` mặc định. **Bền** (máy chủ: `reviewLog` đủ trong CSDL). | |
| KT-V4-02 | Gói A | P0 | — | thẻ gộp 30 nghĩa | Mở thẻ, sửa ghi chú, lưu; không chọn nghĩa mới. Thẻ khác: chọn nghĩa mới. | Sửa được, không cảnh báo sai. | Thẻ 1: `dict.senses.length === 30` (`js/domain/vocab.js:740`). Thẻ 2: `dict.senses.length === 1`. **Bền**. | |
| KT-V4-03 | Pha 1 | P0 | — | `lau-2.13.0`, máy chủ | Đánh dấu **Đã biết** 3 từ; tắt máy chủ; mở lại; xuất sao lưu; khôi phục vào thư mục trống. | Từ đã biết còn đó ở mọi bước. | `GET /api/state` có `knownWords.words` đủ 3 (`tools/lib/db.mjs:29`, `:304`); tệp sao lưu có `data.knownWords`. | |
| KT-V4-04 | Pha 1 | P2 | — | sao lưu sau nâng cấp | Đọc `CHANGELOG.md`; khôi phục tệp này bằng bản `2.13.0` chế độ máy chủ. | `CHANGELOG.md` nói rõ quay về bản cũ sẽ mất danh sách **Đã biết**. | Bản cũ giữ thẻ và lịch; `knownWords` mất đúng như ghi chú (`tools/lib/db.mjs:248`). | |
| KT-V4-05 | Xuyên pha | P1 | — | `lau-2.13.0` | Tắt mọi công tắc `vocabUpgrade`; ôn 30 thẻ; đối chiếu với bản `2.13.0` cùng dữ liệu. | Màn Ôn chạy như `2.13.0`: thứ tự, nút, hai nút cũ khi bôi đen. | Cùng chuỗi chấm cho cùng `srs`; không trường tầng, `introDone`, `leech` mới. | |
| KT-V4-06 | Pha 1 | P1 | — | tệp sao lưu sửa tay: `knownWords: []`; khoá `__proto__`, khoá 61 ký tự, `src` lạ, `at` hỏng | Khôi phục từng tệp. | Tệp `knownWords` không phải đối tượng bị từ chối, dữ liệu đang có giữ nguyên. | Khoá xấu bị bỏ; `src` lạ thành `'lookup'`; mục `at` hỏng bị bỏ; ≤ 20.000 mục. | |
| KT-V4-07 | Pha 1 | P1 | — | lõi mới | Trong trang đếm `l.t`; tra `résumé`, `café`, `entrée`, `resume`, `entree`. | `resume` ra mục chính kèm gợi ý `résumé`; `entree` trả `entrée`. | 1.250 từ TSL; `résumé` #26, `café` #105, `entrée` #714; `resume` #1004 vẫn là mục riêng. | |
| KT-V4-08 | Pha 1 | P1 | — | bài đọc có `résumé`, `café`, `naïve`, `đơn`, `bơm`, `hạn` | Bôi đen từng chữ. | Chữ Anh có dấu hiện **Tra**; chữ Việt `đ`, `ơ`, `ạ` không. | `WORD_RE` (`js/domain/notes.js:24`, `js/features/mw.js:33`) thêm đúng `é è ê à â ç î ï ô û ü ñ`. | |
| KT-V4-09 | Pha 1 | P2 | — | lõi mới | Tra `absorb`; quét cả lõi. | `absorbent` hiện một lần trong họ từ. | 0 mục có từ lặp trong `fa`. | |
| KT-V4-10 | Pha 1 | P2 | — | lõi cũ và mới | Đếm từ TSL có ví dụ tiếng Anh; so 50 từ trước và sau; xem `#/nguon` và NOTICE. | Ghi công đúng bản OEWN. | Đo thật: mốc cũ 707, kỳ vọng 836; ghi số đo vào PR. Thẻ đã lưu giữ khối `dict` cũ. | |
| KT-V4-11 | Pha 1 | P2 | — | lõi mới | Đếm từ TSL có phiên âm Anh–Anh; soát tay 20 từ lấy từ WikiPron. | Phiên âm hợp lệ; `#/nguon` ghi công WikiPron CC BY-SA 4.0. | ≥ 95% (≥ 1.188/1.250), nếu không thì ghi số đo thật; mốc cũ 1.008; Britfone vẫn thắng. | |
| KT-V4-12 | Pha 1 | P1 | — | có `address` (n.) đang học | Lưu `address` (v.) bằng ô tra, form, **Thêm nhanh** buổi học; lưu lại `address` (n.). | (v.) thành thẻ riêng, chip **Đã có n.**; (n.) báo trùng; thêm nhanh không loại từ vẫn báo trùng; `find` mở đúng thẻ theo loại. | 2 thẻ, 2 `srs` độc lập; `sameWord`, `wordIndex`, `findDuplicate` trả đúng theo `pos`, `senseTag` (`js/domain/vocab.js:127`, `:143`, `:181`). | |
| KT-V4-13 | Pha 1 | P0 | — | `address` (n.) đã ôn nhiều lần | Lưu `address` (v.) từ ô tra rồi bấm lần hai để bỏ; thử thêm Hoàn tác của toast. | Chỉ thẻ (v.) mới mất. | Thẻ (n.) giống hệt (`srs`, `cards`, `contexts`, `meaning`). **Bền**. | |
| KT-V4-14 | Pha 1 | P1 | — | `record` (n.) | Thêm `record` (v.); thêm hai thẻ cùng loại khác `senseTag`; thêm thẻ thiếu `pos`. | Khác loại hoặc khác nhãn nghĩa là hai thẻ; thiếu loại thì báo trùng. IPA ngoại tuyến để trống, ghi cần mạng để chọn đúng trọng âm. | `senseTag` ≤ 40 ký tự; không lấy trọng âm động từ cho danh từ (ĐT-TĐ §2.4). | |
| KT-V4-15 | Pha 1 | P1 | — | nội dung tạm có buổi chứa `address` (n.) và (v.); thẻ cũ khoá `v:<buổi>:address` | Đồng bộ hai lần; xoá một thẻ; đồng bộ lại. | Đủ 2 từ, không nhân đôi, từ đã xoá không quay lại. | Từ đầu giữ khoá cũ, từ sau thêm `#v` (`js/domain/content-sync.js:162`); lịch thẻ cũ giữ nguyên. | |
| KT-V4-16 | Pha 1 | P2 | — | thư mục nội dung tạm | `validate` ba biến thể: cùng chữ khác loại; cùng loại; một bên thiếu loại. | Chỉ biến thể 2, 3 báo "bị lặp trong buổi" (`tools/lib/content.mjs:1002`). | Không sửa `content/sessions/` thật. | |
| KT-V4-17 | Pha 1 | P1 | — | gói sách và CSV tự soạn có đồng tự; CSV nhập hai lần | Nhập, đếm thẻ mỗi Stage trước và sau, nhập lại, gỡ bộ. | Xem trước đếm đúng mới/trùng; nhập lại không nhân đôi; gỡ bộ giữ thẻ đã sửa. | Số thẻ đổi thì có giải thích trong PR; thẻ cũ không tự tách, lịch nguyên. | |
| KT-V4-18 | Pha 1 | P1 | — | thẻ cũ gộp "địa chỉ; giải quyết" | Chi tiết từ → **Tách nghĩa này thành thẻ riêng**. | Thẻ mới xuất hiện với nghĩa đã tách; thẻ cũ còn. | Thẻ mới `reps === 0`; thẻ cũ giữ nguyên `srs`, `cards`. **Bền**. | |
| KT-V4-19 | Pha 1 | P1 | — | 2 thẻ `lapses 7` | Trong lượt bấm Quên cả hai; làm tiếp hết lượt. | Không ngắt giữa lượt; màn cuối và đầu `#/review` ghi **2 từ hay quên cần khám**, dẫn tới `#/kham-tu`. | `leech = {flaggedAt, note, clinicCount: 0, paused: true}`; thẻ không còn trong `Q`; quên ở lượt học lại không tính. | |
| KT-V4-20 | Pha 1 | P1 | — | thẻ vừa khám | `#/kham-tu` → sửa nghĩa, viết mẹo 300 rồi 301 ký tự → **Quay lại ôn**; quên tiếp tới ngưỡng. | Mỗi lần một từ; thấy số lần quên, từ nhầm, đồng tự, câu đã gặp. Gắn lại ở 12, sau khám nữa ở 16, không phải 9. | `clinicCount` tăng 1, `paused: false`, `srs` không đổi khi bấm; `leech.note.length ≤ 300`. **Bền**. | |
| KT-V4-21 | Pha 1 | P0 | — | thẻ `lapses 7`, có `wrongChoices`, `tier` | Bấm Quên (lần thứ 8), bấm `Z`; lặp lại ở lần thứ 12. | Hoàn tác xong không còn nhãn hay quên. | `leech`, `introDone`, `wrongChoices`, `tier`, `srs`, `cards`, `daily` giống hệt trước (`js/domain/srs.js:244`, `:251`); `LOG` bớt đúng 1. **Bền**. | |
| KT-V4-22 | Pha 1 · Pha 3 | P1 | — | từ đến hạn cả thẻ chính, `context`, `produce`, thẻ thêm | Ôn hôm nay; cố ý quên; hôm sau, hôm sau nữa. | Mỗi ngày một mặt, ưu tiên chính → tầng 2 → tầng 3 → thẻ thêm; mặt đã quên vẫn quay lại trong lượt. | `Q.due` mỗi `id` một mục; đã ôn mặt nào hôm nay thì mặt khác chờ; `due` của mặt bị chôn không đổi. | |
| KT-V4-23 | Pha 1 | P1 | — | `burySiblings: false`; lọc theo buổi; **Học thêm 5 thẻ mới** | Mở lượt ba kiểu. | Tắt: hiện đủ các mặt. Bật lại: lọc theo buổi và học thêm vẫn chôn. | Không `due` nào đổi khi bật/tắt. | |
| KT-V4-24 | Pha 1 | P0 | — | `lau-2.13.0` | Lọc từng loại: từ khó, hay quên, hay nhầm, buổi, loại từ, nhãn, trễ; và mẫu "Luyện thêm 20 thẻ gần đây"; chấm Quên lẫn Nhớ. | Tối đa 20 thẻ; nói rõ không đổi lịch. | 0 thay đổi `due`, `interval`, `stability`; mỗi bản ghi mới `x: 1`, `r: 1`; không trừ hạn mức, không gắn `leech`. **Bền**. | |
| KT-V4-25 | Pha 1 | P1 | — | lượt đang ôn | `H` trước và sau lật; `N` rồi **Hoàn tác**; gõ `h`, `n` trong ô gõ; thẻ có thêm mặt trong lượt. | Menu thẻ có nút thay phím; `N` bỏ mọi mục còn lại của từ; hoàn tác trả đúng chỗ. | `hardFlag` bật/tắt; `suspended` bật rồi bỏ; lịch không đổi; không bản ghi `LOG` mới. | |
| KT-V4-26 | Pha 1 | P0 | — | 2 cửa sổ A, B | Gần đồng thời: A **Đã biết** từ 1, B **Đã biết** từ 2; một cửa sổ tắt mạng rồi nối lại. | Cả hai cửa sổ thấy cả hai từ. | `knownWords.words` có cả hai (`merge3`, `js/core/remote.js:463`); hộp thư đi trống, không nhân đôi. **Bền**. | |
| KT-V4-27 | Gói B | P0 | — | cùng một từ mở hộp Sửa ở A và B | A sửa nghĩa + ví dụ, lưu; B sửa nghĩa + ghi chú, lưu. | Đối chiếu **từng trường**: chọn riêng cho từng ô xung đột (hiện một hộp chọn chung, `js/features/shared/forms.js:40`); ô không xung đột tự gộp. | Kết quả đúng lựa chọn từng ô; ghi chú của B và ví dụ của A đều còn. **Bền**. | |
| KT-V4-28 | Pha 1 · Gói B | P1 | — | A đang ôn thẻ X / mở ô tra X / hộp Sửa X | B xoá X; quay lại A, chấm hoặc lưu. | A bỏ qua thẻ đã xoá, không trắng trang; lưu thì hỏi **Thêm lại thành từ mới?** | X không tự sống lại; không bản ghi mồ côi làm hỏng `Q`. | |
| KT-V4-29 | Nền | P1 | B-01, C-01 | CSV Windows-1258; PNG đổi đuôi `.csv`; UTF-16LE không BOM; UTF-8 BOM `;` | Nhập nhiều từ → tab CSV; chọn từng tệp. | Tệp hỏng bị cảnh báo hoặc từ chối, không thẻ rác; UTF-8 hợp lệ vào đúng. | 0 thẻ chứa `\uFFFD` hoặc `\u0000` (`js/core/utils.js:207`). | |
| KT-V4-30 | Nền | P2 | C-05 | form Thêm từ | Chọn từ loại `n` → **Lưu & thêm từ khác**. | Ô Từ loại trống, cùng mọi ô khác (`js/features/shared/forms.js:801`); công tắc Việt/Anh được nhớ. | Từ thứ hai `pos === ''`, không thừa `meaningLang`, `senseTag`. | |
| KT-V4-31 | Nền | P2 | C-08 | `extraCard: 'rev'`, từ vừa nhớ hôm nay | Mở chi tiết từ; hôm sau mở lại. | "mở từ ngày mai (hôm nay đã ôn thẻ chính)" (`js/features/shared/forms.js:139`), khớp hàng đợi; khi chôn anh em thì câu vẫn đúng. | `Q` hôm nay không có thẻ `rev` của từ; hôm sau có. | |
| KT-V4-32 | Pha 3 | P1 | C-09 | thẻ `go` với câu có `went`; (a) `extraCard: 'cloze'`; (b) `extraCard: 'none'`, thẻ tầng 2 đến hạn | Tải thẳng `#/review`, chưa mở trang khác. | Cả (a) lẫn (b) che đúng `went`; không bỏ sót thẻ. | `TA.dict.isLoaded()` thành `true` trước khi dựng lượt. Lưu ý: `js/features/review.js:425` chỉ nạp lõi khi `cloze`, nên (b) dễ tái lỗi. | |
| KT-V4-33 | Pha 1 · Pha 2 | P2 | — | 3.000 và 5.000 từ; CPU chậm 4× | Mở `#/vocab` (bản đồ), tìm từ, mở `#/review`, **Học 5 từ**, ôn lọc. | Không treo; trang phản hồi trong lúc nạp lõi; ghi số đo, so mốc `2.13.0`. | `GET /api/state` đầy đủ; không lỗi hạn mức lưu. | |
| KT-V4-34 | Pha 1 | P1 | — | `file://`, `localStorage` > 7 MB | Lưu từ kèm câu cho thẻ đã có 5 câu; lưu thêm tới gần đầy. | Nhắc sao lưu; không mất âm thầm. | Mỗi từ còn giữ 2 câu khi thêm mới (ĐT-NC §3.2); `srs` mọi thẻ nguyên; dữ liệu đọc lại được. | |
| KT-V4-35 | Pha 1 · Pha 3 | P0 | — | máy chủ, đang ôn | Tắt máy chủ; chấm thẻ tầng, **Đã biết**, gắn Từ khó; mở lại máy chủ; tải lại. | Báo chưa lưu, rồi đồng bộ đủ. | Mỗi thao tác đúng một lần trong `GET /api/state`; `cards.context`, `knownWords`, `hardFlag` còn; hộp thư đi trống. | |

### 4.5. V5 — Minh: ngoại tuyến, `file://`, mạng chập chờn, máy yếu (18 ca)

**Hồ sơ.** Học trên laptop cũ, hay mất mạng hoặc dùng Wi-Fi treo. Có lúc mở thẳng `index.html`, có lúc mở bằng biểu tượng Nhịp TOEIC (`http://127.0.0.1`).

- **Môi trường:** `file://` và `http://127.0.0.1`; mạng tắt hẳn hoặc treo 30 giây; `1366×768` và `375×812`; Chromium/Edge với `CO_TRINH_DUYET`; CPU bóp 4–6 lần (CDP `Emulation.setCPUThrottlingRate`).
- **Mục tiêu:** tra, lưu, ôn được mà không cần mạng.
- **Rủi ro chính:** treo vô hạn, lỗi đỏ khó hiểu, IPA sai trọng âm, đầy `localStorage`, mất hoặc nhân đôi dữ liệu khi máy chủ tắt.

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V5-01 | Gói B | P0 | B-03 | `FILE`, sổ trống | 1. Mở `index.html`. 2. Mở ô tra, tra `accommodate` (tầng 1), rồi `agenda` (chỉ OEWN). 3. Lưu cả hai | `accommodate` có nghĩa Việt, ví dụ; `agenda` có nghĩa Anh, **không chọn sẵn**, phải bấm chọn. Không MW, không GOV.UK; còn liên kết ngoài và ô dán câu; không lỗi đỏ | 0 request ngoài `file://`; 0 lỗi console; thẻ `agenda` có `meaningLang: 'en'` | |
| KT-V5-02 | Pha 1 · Gói B | P0 | B-03 | `FILE`, tiếp KT-V5-01 | 1. Dán một câu chứa `agenda` kèm link `https` vào ô dán câu, lưu. 2. Vào `#/review` lượt 1: qua màn Làm quen (sổ trống chỉ có 2 từ mới nên **lượt 1 chỉ làm quen, lượt 2 mới hỏi**). 3. Mở lượt 2, ôn hết. 4. Tải lại trang | Cả hai lượt chạy trọn; từ mới được xem trước khi bị hỏi; sau tải lại còn đủ thẻ, lịch, câu | `contexts[0].source.kind = 'press'`, `origin: 'pasted'`, `confirmed: true`; dữ liệu trong khoá `nhip-toeic:data`; 0 request ngoài | |
| KT-V5-03 | Pha 2 | P1 | — | `FILE`, `KHO-30` | 1. Mở `#/vocab`. 2. Chờ bản đồ phủ. 3. Làm thăm dò 2 phút, không bấm từ mồi | Chỗ bản đồ được giữ sẵn, không nhảy trang; 4 nhóm có số và chữ; "Vững" và "Tự nhận đã biết" không cộng gộp; kết quả ghi dạng khoảng | Tổng 4 nhóm = 1.250 (TSL) và 1.744 (BSL); 0 request ngoài; 0 lỗi console | |
| KT-V5-04 | Gói B | P1 | B-03 | `SRV`, chưa mở hộp tra lần nào; sau khi trang tải xong gọi `context.setOffline(true)` | `#/vocab` → Thêm từ → gõ `reimburse` → Tra từ điển; gõ nghĩa tay, lưu | Lời báo bằng tiếng thường (mẫu ở `js/domain/dict.js:54`), **không** bảo chạy `node tools/…`; vẫn lưu được | Thao tác nằm trong outbox (`nhip-toeic:outbox…`); 0 request ngoài `127.0.0.1` | |
| KT-V5-05 | Pha 1 · Gói B | P1 | — | `FILE`, `KHO-7MB`: độn `note` sao cho `raw.length` khoảng 3,8 triệu (`bytes()` > 7 MB, `js/core/storage.js:16`); đối chứng khoảng 3,3 triệu | 1. Chọn thẻ đã có 2 câu trong `contexts`. 2. Lưu thêm câu thứ 3 từ ô dán. 3. Lặp ở kho đối chứng | Kho lớn: hiện nhắc sao lưu. Kho đối chứng: không nhắc | Kho lớn: từ vừa thêm còn đúng 2 câu (giữ theo luật bỏ câu chưa `confirmed` cũ nhất trước); các thẻ khác không đổi. Đối chứng: 3 câu. Không `QuotaExceededError` | |
| KT-V5-06 | Gói A · Gói B | P1 | — | `FILE`; kiểm trước trong lõi rằng `record` có nhiều bản giọng Mỹ và nhiều từ loại | Thêm từ → `record` → chọn một nghĩa → lưu | Ô IPA giọng nhiều bản để trống, ghi đúng "Cần mạng để chọn đúng trọng âm"; giọng kia xét riêng theo cùng luật | Thẻ không được ghi `ipa`, `ipaSource` cho giọng đó; `view.pron.safe = false` | |
| KT-V5-07 | Gói A · Gói B | P1 | — | `FILE`; chọn (a) một từ có đúng 1 bản giọng nhưng nhiều từ loại, (b) một từ chỉ 1 từ loại, mỗi loại có bản từ CMUdict và từ Britfone | Tra và lưu từng từ | IPA được điền | `ipaSource` là `cmudict` hoặc `britfone` đúng bản đã điền; hai giá trị này có trong `IPA_SOURCES` (`js/domain/vocab.js:9`) và hai `enum` của schema | |
| KT-V5-08 | Gói B | P1 | — | `FILE`, tiếp KT-V5-07; thêm một thẻ nguồn `wiktionary` để đối chứng | 1. Xem thẻ ở `#/vocab` (`ipaText`, `js/features/shared/views.js:203`). 2. Mở Sửa (`autoIpa`, `js/features/shared/forms.js:301`), lưu không đổi gì. 3. Sửa tay IPA rồi lưu (`forms.js:745`, `:748`). 4. Mở `#/nguon` (`ipaCredits`, `js/domain/vocab.js:834`) | Cả ba nguồn đều có gạch chấm và chú thích đúng tên nguồn; Sửa nhận là phiên âm tự lấy | Bước 2 giữ nguyên `ipaSource`; bước 3 xoá `ipaSource`; giọng 2 ghi đúng `ipa2Source`; ghi công đếm riêng từng nguồn | |
| KT-V5-09 | Gói A | P1 | — | `SRV`: tra `invoice` khi mạng giả tốt để có đệm; chuyển `fetch` sang ném lỗi | `GET /api/dict?w=invoice&online=1` rồi tra lại trên UI | Hiện như lúc có mạng, không lỗi đỏ | `cached: true`; `.calls` tăng 0 | |
| KT-V5-10 | Gói A | P0 | — | `SRV`; sửa bản đệm của `invoice` trong `dict_cache` cho `pv` cũ (và một ca xoá hẳn `pv`), `fetch` ném lỗi | Gọi `/api/dict?w=invoice&online=1`; rồi gọi `lookupOnline` qua `CLI` với đệm tương tự | Hiện bản đệm cũ, lưu được | HTTP 200, **không 502**, `cached: true`; JSON trong `dict_cache` **không** bị đóng dấu `pv` mới | |
| KT-V5-11 | Gói A | P0 | — | `SRV` với `minIntervalMs: 6000`; `vi.wiktionary` treo 30 giây, `en.wiktionary` trả ngay | 1. `/api/dict?w=address&online=1`, bấm giờ. 2. Gọi lại ngay lần hai (từ khác) | Hiện bản Anh sau khoảng 12 giây; nghĩa Việt trên máy (nếu có) vẫn hiện | Cả hai lượt trả trong 12 giây **tổng** (gồm chờ giãn; dung sai đề xuất +1 giây); `status.missing: ['vi']`; không có dòng đệm mới | |
| KT-V5-12 | Gói B | P1 | — | `SRV`; bọc API cho `/api/dict` treo vô hạn | 1. Tra một từ. 2. Trong lúc chờ gõ nghĩa và lưu. 3. Lượt khác bấm Huỷ. 4. Lượt khác chờ hết hạn | Dữ liệu trên máy hiện ngay, chỉ báo nhỏ, không nhảy bố cục; nút Huỷ dùng được; chữ đang gõ còn nguyên; hết 15 giây dừng chờ, không lỗi đỏ | `LIMIT.dict = 15000` chỉ dùng cho `/api/dict` (`js/features/shared/word-tools.js:80`); request bị `abort` khi Huỷ | |
| KT-V5-13 | Gói B | P2 | — | Đọc mã và test đơn vị với đồng hồ giả | Kích IPA (`word-tools.js:57`), POST (`:128`), ảnh (`:154`) cho chạy 20 giây | Không bị cắt ở 15 giây | `LIMIT.net` vẫn 90000 (`word-tools.js:13`) | |
| KT-V5-14 | Gói A | P0 | — | `SRV` không có `.datamuse-key`, rồi lặp với khoá Datamuse giả | 1. `/api/dict?w=record&online=1`. 2. `CLI`: lệnh `dict --online` không khoá; rồi có khoá và Datamuse trả 401 | Kết quả có Wiktionary đầy đủ, không lỗi | Đường máy chủ: **0** request tới `api.datamuse.com` cả khi có khoá; CLI không khoá không gọi; CLI lỗi 401 bỏ riêng phần Datamuse, không ném | |
| KT-V5-15 | Gói A | P2 | — | Đọc mã; `FILE` và `SRV` mở Cài đặt | Kiểm `tools/lib/wikimedia.mjs:15`, `:373`, `:375`; `tools/lib/dict-online.mjs:118`, `:120`; `js/features/settings.js:291`–`:292` | Mô tả cài đặt và câu `file://` không còn nhắc Datamuse | Ngày hạn là `1/2/2027`; `:373` ghi "không khoá tới trước `1/2/2027`" | |
| KT-V5-16 | Pha 1 | P0 | C-18 | `SRV`, `KHO-30` | 1. Đang ôn, tắt tiến trình máy chủ. 2. Chấm 3 thẻ, lưu 1 từ, bấm 1 "Đã biết". 3. Mở lại máy chủ cùng `dataDir`, tải lại | Lúc tắt: thanh đầu báo chưa lưu; lời báo mất kết nối nói rõ thay đổi **được cất trong trình duyệt** và tự gửi lại (toast xanh "Đã thêm" được giữ theo quyết định ở `ket-qua-sua.md`) | Sau khi nối lại: đúng 3 dòng `reviewLog`, 1 thẻ, 1 mục `knownWords`; outbox rỗng; không bản ghi nhân đôi | |
| KT-V5-17 | Pha 1 | P1 | — | `FILE` và `SRV`; khôi phục sao lưu `2.13.0`; đồng hồ giả | 1. Tắt mọi công tắc `vocabUpgrade` (`onboarding15s`, `burySiblings`, `autoPauseNewAt: 0`, `tiersEnabled`, `typingInTier3`, `teachMeHint`, `examBudgetMode: 'off'`, `vacationUntil: ''`, `easyDays: []`, `lookupInline`, `slashReading`). 2. So hàng đợi và màn Ôn với bản `b157420` cùng sổ | Màn Ôn như `2.13.0`: không Làm quen, chỉ lật thẻ, bôi đen ra hai nút cũ | Danh sách `{id, kind}` của hàng đợi trùng bản cũ; `srs`, `cards` sau cùng chuỗi chấm giống hệt (trừ trường mới `ms`, `m`) | |
| KT-V5-18 | Gói B | P2 | — | `FILE`, CPU bóp 6×, `375×812` | 1. Tải trang, bôi đen từ, mở ô tra lần đầu (nạp lõi khoảng 4 MB). 2. Bấm Lưu nhiều lần trong lúc chờ | Có chỉ báo, không đứng hình không phản hồi, không nhảy bố cục; ngăn kéo ≤ 70% màn | Đúng 1 thẻ; ghi số đo thời gian mở ô tra vào báo cáo; 0 lỗi console | |

### 4.6. V6 — Khoa: chỉ bàn phím, Telex, phóng 150%, WCAG 2.2 AA (23 ca)

**Hồ sơ.** Không dùng chuột, gõ tiếng Việt bằng Telex, phóng trình duyệt 150%, bật giảm chuyển động, thỉnh thoảng in trang.

- **Môi trường:** `http://127.0.0.1` và `file://`; `911×512`, thêm `375×812` cho chuỗi dài; sáng và tối; `prefers-reduced-motion: reduce`, `data-motion="off"`, giả lập `print`; Chromium/Edge với `CO_TRINH_DUYET`.
- **Mục tiêu:** làm trọn vòng tra, lưu, ôn ba tầng bằng phím.
- **Rủi ro chính:** phím tắt cướp chữ đang gõ, `Enter` lưu nhầm, tiêu điểm rơi về `<body>`, chữ mờ, lớp dính che nội dung.

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V6-01 | Gói B | P1 | — | `FILE`, trang bài học có đoạn văn tự chèn chứa `address` (buổi mẫu không có từ này; hoặc dùng `umbrella` của buổi `2026-09-25`), `lookupInline` bật | 1. Bôi đen `address`, bấm `Alt+M`. 2. `Esc`. 3. `Alt+M` khi không bôi đen, gõ từ, `Enter`. 4. Tắt `lookupInline`, lặp lại. 5. Chặn `window.open`, ghi địa chỉ của liên kết ngoài MW Learner's | Bật: ô tra trong Nhịp, tiêu điểm vào ô hoặc nút Lưu; `Esc` trả về đúng chỗ cũ; MW chỉ mở khi bấm nút phụ. Tắt: như `2.13.0`. Liên kết ngoài MW Learner's trỏ `www.britannica.com/dictionary/`, không còn `learnersdictionary.com` (`js/features/mw.js:16`) | Bật: không `window.open`, 0 request ngoài | |
| KT-V6-02 | Gói B | P1 | — | `FILE`, ô tra mở trên `address`, `KHO-30` | Bấm lần lượt `1`, `2`, `3`, `R`, `K`, `K`, `Enter`, `Enter` | `1`–`3` chọn nghĩa theo thứ tự trên xuống; `R` phát đúng một lần; `K` bật rồi bỏ "Đã biết"; `Enter` lưu, `Enter` lần hai bỏ lưu | `knownWords` thêm rồi bỏ, `src: 'lookup'`; sự kiện không lan ra màn ôn (`R` không phát thẻ ôn) | |
| KT-V6-03 | Gói B | P0 | — | `FILE`; một thẻ cũ đã có lịch và một thẻ mới lưu từ ô tra | 1. Ở ô tra của từ đã có lịch, `Enter` hai lần. 2. Sửa thẻ vừa lưu rồi quay lại ô tra, `Enter` | Báo "Từ này đã có lịch ôn", mở chi tiết | Không thẻ nào bị xoá; `srs` không đổi | |
| KT-V6-04 | Gói B | P0 | — | `FILE`, ô tra mở | `Tab` tới lần lượt: `×`, tab từ loại, nút nghe, công tắc Việt/Anh, chọn nguồn, Xem thêm, Dán câu, liên kết, `<summary>`; ở mỗi nút bấm `Enter` | Chỉ nút đó được kích hoạt | Sau 9 lần `Enter`: số thẻ trong sổ không đổi | |
| KT-V6-05 | Gói B | P1 | — | `FILE`, ô tra và hộp Thêm | 1. Đặt tiêu điểm trong ô nghĩa, ô từ; gõ `1 2 3 r k`. 2. Ngoài ô, giữ `Ctrl`, `Alt`, `Meta` cùng các phím đó. 3. Phát `keydown` `Enter` với `repeat: true`. 4. Bấm `K` khi tiêu điểm ngoài ô tra | Chữ vào ô bình thường; phím kèm bổ trợ giữ nghĩa trình duyệt | Không chọn nghĩa, không phát âm, không ghi `knownWords`; `e.repeat` không lưu | |
| KT-V6-06 | Gói B | P1 | — | `FILE`, hộp Thêm và hộp Sửa | 1. `Enter` ở ô một dòng (Thêm, rồi Sửa). 2. `Enter` trong `<textarea>`. 3. `Ctrl+Enter`. 4. `Esc` khi còn chữ gõ dở, chọn ở lại rồi chọn đóng. 5. `Esc` khi chưa gõ gì | Lần lượt: Thêm từ; Lưu thay đổi; xuống dòng; Lưu & thêm từ khác; hỏi trước khi đóng; đóng ngay. Đóng thì trả tiêu điểm | Mỗi thao tác lưu ghi đúng 1 lần; ở lại thì chữ còn nguyên | |
| KT-V6-07 | Pha 1 | P1 | — | `FILE`, `KHO-ôn` | 1. Ôn, bấm `H` trước và sau khi lật. 2. Bấm `N`, rồi Hoàn tác. 3. Bấm `H`, `N` ở `#/vocab` và trong ô nhập | `H` bật tắt Từ khó; `N` cho nghỉ, có Hoàn tác; cả hai có nút bấm tương đương | `hardFlag`, `suspended` đúng; `due` không đổi; ngoài màn ôn không tác dụng | |
| KT-V6-08 | Pha 3 | P0 | — | `FILE`, `KHO-tầng` (thẻ tầng 2 đến hạn) | 1. Ở câu 4 lựa chọn bấm `Space`, `Enter` (khi tiêu điểm không ở nút). 2. Bấm `1`–`4`. 3. Giữ `Enter` | `Space`/`Enter` không lật thẻ; `1`–`4` chọn đáp án; hiện đủ 4 lời giải; nút chấm đứng yên | Ghi đúng 1 lượt vào `cards.context`; `item.srs` không đổi một trường | |
| KT-V6-09 | Pha 4 | P1 | — | `FILE`, dữ liệu chép chính tả và đề mẫu có câu nghe | Bấm `A`, `S`, `D`, `Q` ở: chép chính tả (ngoài ô gõ, trong ô gõ), nhại theo, xem lại đề nghe, phòng luyện đề, Thi thật | Ngoài ô gõ: đủ 4; trong ô gõ: ra chữ; nhại theo: `S` không chạy; xem lại: đủ 4; luyện đề: `A`–`D` chọn đáp án, `S` là "Mình chắc chắn"; Thi thật: không. Có 4 nút bấm tương ứng; `Q` che lại sau 2 giây | Peek trong chép chính tả tăng `hints` đúng 1 | |
| KT-V6-10 | Pha 1 | P0 | B-05 | `FILE`, `KHO-ôn` 9 thẻ, chỉ phím | `Enter` bắt đầu → `Space` lật → `2`, lặp 9 thẻ, ghi `document.activeElement` sau mỗi bước; thêm màn Làm quen | Sau lật tiêu điểm ở thẻ đáp án (`js/features/review.js:315`), `Tab` tới được nút chấm; `Enter`/`Space` thừa không chấm; thẻ mới ở "Hiện đáp án"; không bao giờ `<body>`; `aria-live` đọc từ và nghĩa | 0 lỗi console | |
| KT-V6-11 | Pha 1 | P1 | B-12 | `FILE`, `KHO-ôn` | 1. `Space` rồi `2` cách nhau dưới 50 ms; đối chứng: chờ 500 ms rồi bấm `2`. 2. Bấm `Z` hoặc nút hoàn tác. 3. Lặp với thẻ Quên lần thứ 8 rồi hoàn tác | **Đạt:** hoàn tác trả đúng mọi trường về trước lượt. **Trượt:** không hoàn tác được. Việc chặn phím chấm trong 350 ms sau lật chỉ ghi `[ĐỀ XUẤT]` (lưu ý có thể làm trượt 6 test bấm phím ngay sau lật ở `kiem-thu-sau-giao-dien.test.mjs`) | Hoàn tác trả `srs`, `reviewLog`, `leech`, `introDone`, `wrongChoices`, `tier` về trước lượt | |
| KT-V6-12 | Gói B | P0 | — | `FILE`; phát `compositionstart`, `keydown Enter` (`isComposing: true`; rồi `keyCode: 229`), `compositionend` | Ở ô tra và hộp Thêm/Sửa: đang soạn chữ thì `Enter`; kết thúc soạn rồi `Enter` | Lần đầu chỉ chốt chữ, không nộp, không đóng; lần sau mới lưu | 0 thẻ khi đang soạn; 1 thẻ sau đó, đủ dấu NFC | |
| KT-V6-13 | Pha 1 | P1 | C-06 | `SRV` hoặc `FILE`, `#/session/<id>?tab=vocab` | Phát `Enter` khi đang soạn ở `#quick-word`, rồi `#quick-meaning` | Tiêu điểm không nhảy, form không nộp (đã sửa: `js/features/session/vocab.js:73`, `:75`; không được mất khi đổi luật đồng tự) | 0 thẻ mới | |
| KT-V6-14 | Pha 3 | P0 | — | `FILE`, thẻ tầng 3 đáp án `address` | 1. Phát chuỗi soạn Telex, `Enter` khi đang soạn. 2. Nộp `ađress`, `addrẻss`, chuỗi có `ơ`. 3. Nộp ô trống. 4. Đáp án `résumé`, gõ `resume` | Nộp sớm không xảy ra; `bo-go`: "Bộ gõ tiếng Việt đang bật. Tắt rồi gõ lại nhé", không mất lượt; trống: nhắc, không mất lượt; `resume` đúng. Ô có `lang="en"`, tắt tự sửa | Không dòng `reviewLog` cho `bo-go`, ô trống | |
| KT-V6-15 | Gói B | P0 | — | `FILE`, hộp Thêm, ô Ví dụ có chữ cũ | 1. Chọn nghĩa, `Thay hết`. 2. Trong 8 giây gõ thêm vào ô Nghĩa và đang gõ ở ô Ghi chú. 3. Kích Hoàn tác. 4. Lượt khác để quá 8 giây | Tiêu điểm vẫn ở ô đang gõ, con trỏ không nhảy; ô gõ thêm giữ nguyên; ô chưa đụng về chữ cũ; quá 8 giây hết nút | `draft` chỉ hoàn những ô còn đúng chữ máy điền; `meaningLang` khớp nội dung ô Nghĩa sau hoàn tác | |
| KT-V6-16 | Gói B | P1 | — | `PW` đo `getBoundingClientRect` ở ô tra, hộp Thêm/Sửa, khay vớt, bản đồ, màn chọn/gõ; lặp với `hasTouch: true` | Duyệt mọi nút, liên kết, ô chọn | Vùng bấm ≥ 24×24 px; nút chính 40 px; cảm ứng 44 px; thanh chấm, ngăn kéo không che phần tử đang có tiêu điểm | Lưu bảng phần tử vi phạm (phải rỗng) | |
| KT-V6-17 | Pha 3 | P1 | — | `FILE`, sáng và tối | Đo tương phản chữ, nhãn nguồn, chip mức độ, viền tiêu điểm; gõ sai để ra `--diff-del-*`, `--diff-ins-*`; bật giả lập thang xám | Chữ ≥ 4,5:1; chữ thừa gạch ngang, chữ thiếu gạch chân; trạng thái đọc được không cần màu; `:focus-visible` 2 px `var(--accent)` | Token nằm ở `css/tokens.css`; `tools/tests/ui-polish.test.mjs` xanh; `announce` đọc câu lệch ("Bạn gõ adress, đáp án address, thiếu chữ d") | |
| KT-V6-18 | Gói B | P1 | — | `PW`, cây tiếp cận | Mở ô tra, đổi tab `v.`/`n.`, lưu, bỏ lưu, điền, hoàn tác | `role="dialog"` có nhãn, không khoá trang; `tablist` có `aria-selected`; mỗi thay đổi được đọc qua `TA.ui.announce`; chữ Anh `lang="en"` | Nút chỉ có biểu tượng đều có nhãn; 0 ô thiếu label | |
| KT-V6-19 | Gói B | P2 | C-17 | `FILE`, panel Nhập nhiều từ | Kiểm `[role="tab"]` và `[role="tabpanel"]`; `←`, `→` giữa tab | Đổi tab bằng phím được | Mỗi tab có `aria-controls` trỏ tới `id` panel có thật | |
| KT-V6-20 | Gói B | P2 | — | `reduce`; rồi `data-motion="off"`; rồi bình thường | Mở, đóng ô tra và ngăn kéo; đổi tab; chấm thẻ; bấm `1`–`4` | Tắt: không chuyển động. Bình thường: chỉ `transform`/`opacity`, ≤ 300 ms, đóng nhanh hơn mở; phím lặp không chuyển động | Đọc CSS: mọi `:hover` đổi hình nằm trong `@media (hover: hover) and (pointer: fine)` | |
| KT-V6-21 | Gói B | P2 | — | `emulateMedia({ media: 'print' })` khi ô tra, ngăn kéo, khay đang mở | In trang bài học | Lớp nổi ẩn, chữ bài không bị che; dấu `/` ngắt cụm không làm đổi chữ chép | `display: none` cho lớp nổi | |
| KT-V6-22 | Pha 1 | P1 | C-15 | `911×512`, sáng và tối | Lật thẻ dài (câu ví dụ, tập phát âm, menu thẻ); `Tab` tới phần tử cuối; cuộn đáy | `.grades` dính đáy không che nút cuối; phần tử có tiêu điểm luôn thấy trọn | `scrollWidth <= clientWidth` | |
| KT-V6-23 | Gói B | P1 | C-14 | `375×812` và `911×512`, sáng và tối; chuỗi 200 ký tự không dấu cách ở từ, nghĩa, câu, ghi chú (nạp qua sao lưu để giữ đủ 200) | Mở ô tra, hộp Sửa, `#/vocab`, `#/review`, khay vớt, `#/kham-tu` | 0 tràn ngang; nút vẫn bấm được; ô nhập cảm ứng cỡ chữ 16 px | Từ nhập tay mới bị cắt 120 ký tự (đã sửa ở C-14) | |

### 4.7. V7 — Linh: chất lượng nghĩa và nguồn (42 ca)

**Hồ sơ.** Đọc Economist và tài liệu công việc, kén nghĩa Việt, có khoá MW riêng ở một số ca. Dùng `http://127.0.0.1`, thỉnh thoảng `file://`.

- **Môi trường:** `SRV` (mạng giả cho Wiktionary, Wikidata, GOV.UK, MW), `FILE`, `CLI`; `1366×768`, `375×812`; thêm WebKit cho ca `Range`.
- **Mục tiêu:** một chạm lấy đúng nghĩa TOEIC, có nguồn rõ.
- **Rủi ro chính:** ghi đè chữ tự gõ, lộ đáp án trên thẻ ngược, nghĩa sai hoặc lạc, giữ chữ MW trái điều khoản.

#### 4.7.1. `planFill`, `fillMode`, che đáp án

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V7-01 | Gói B | P1 | — | `FILE`, hộp Thêm trống; test đơn vị cho `planFill` | 1. Chọn nghĩa 1. 2. Không gõ gì, chọn nghĩa 2 (luật 1) | Cả 4 ô điền ngay, không hộp hỏi; nghĩa 2 thay chữ máy vừa điền | `fill` gồm các ô đổi, `ask: []`; ô nguồn rỗng hoặc đã đúng giá trị thì bỏ qua | |
| KT-V7-02 | Gói B | P0 | — | Hộp Thêm, tự gõ Nghĩa và Ví dụ | Chọn nghĩa → ở hộp hỏi chọn `Thay hết`; lặp và chọn `Chỉ điền ô trống` (luật 2) | **Một** hộp hỏi duy nhất liệt kê mọi ô; đúng ba nút `Thay hết`, `Chỉ điền ô trống`, `Huỷ` | `Thay hết` đổi mọi ô; `Chỉ điền` giữ nguyên chữ người học | |
| KT-V7-03 | Gói B | P0 | C-03 | Như KT-V7-02, Ghi chú trống | Chọn nghĩa → `Huỷ` | Không ô nào đổi, kể cả ô trống | `draft` trước = sau; không có "Dịch VD: …" trong `note`; không `meaningLang` | |
| KT-V7-04 | Gói B | P1 | C-02 | `FILE`, `accommodate`, mọi `<details>` đóng | Chọn nghĩa và lưu | Không `<details>` nào tự mở (cả "Tuỳ chọn khác", cụm từ) | `note`, `collocations` rỗng; không thẻ cụm từ tự sinh | |
| KT-V7-05 | Gói B | P1 | — | `SRV`; từ chỉ có nghĩa OEWN (vd. `agenda`); đối chứng một từ có nguồn khác | Mở ô tra, bấm `Enter` ngay (luật một chạm) | Chỉ OEWN: không thẻ nào chọn sẵn, `Enter` không lưu nghĩa tuỳ ý. Đối chứng: nghĩa 1 chọn sẵn, `Enter` lưu | Số thẻ đúng theo hai nhánh; từ có nghĩa lưu được bằng 1–2 bấm | |
| KT-V7-06 | Gói A · Gói B | P1 | — | `SRV`; `settings.dict.fillMode` lần lượt thiếu, `'vi'`, `'en'`, giá trị lạ | Đổi công tắc, tải lại, xuất và khôi phục sao lưu | Công tắc nhớ lựa chọn | Thiếu hoặc lạ → `'vi'`; `cleanSettings` giữ `fillMode` (`js/core/store.js:154` hiện chỉ dựng hai khoá) | |
| KT-V7-07 | Gói B | P1 | — | `SRV`; từ có cả hai nghĩa; từ chỉ có nghĩa Anh | Ở mỗi `fillMode`, lưu cả hai từ rồi ôn | `'vi'`: nghĩa Việt, nghĩa Anh nhỏ ở mặt sau; thiếu Việt thì lấy Anh, còn ô gõ Việt. `'en'`: nghĩa Anh ≤ 140 ký tự. Thẻ vào ôn, không "Chưa vào ôn" | `'vi'` thiếu Việt: `meaningLang: 'en'`; `'en'`: nghĩa Việt ở `dict.senses[0].vi`; không tự dịch | |
| KT-V7-08 | Gói B | P0 | — | Hộp Sửa thẻ đã có nghĩa Việt | 1. `fillMode: 'en'`, chọn nghĩa → `Chỉ điền ô trống`. 2. → `Huỷ`. 3. → `Thay hết`. 4. Hoàn tác (luật 5) | Theo đúng lựa chọn | 1, 2: không có `meaningLang`; 3: `'en'`; 4: trở lại không có | |
| KT-V7-09 | Gói A | P0 | — | Thẻ `meaningLang: 'en'`; CSV một dòng nghĩa Việt | Ghi nghĩa Việt qua từng đường: `add` (`js/domain/vocab.js:17`), `addSense` (`:76`), nhập CSV `fill` (`:634`), sửa form, ô nghĩa Việt của ô tra, đồng bộ nội dung lớp | Thẻ hiện nghĩa mới | `meaningLang` bị xoá ở **mọi** đường; đường không đổi nghĩa thì giữ; sống qua `normalize`, sao lưu | |
| KT-V7-10 | Pha 1 | P0 | — | `FILE`; thẻ `reimbursement` nghĩa Anh chứa `reimbursement`, `reimbursements` và `reimburse` | 1. Ôn thẻ ngược (`js/features/review.js:225`). 2. Ôn thẻ cloze, xem dòng gợi ý (`review.js:243`) | Bắt buộc: `reimbursement` và `reimbursements` thành `____`; phần nghĩa Anh có `lang="en"`. Ghi riêng, không tính trượt: `reimburse` là **họ từ**, có che hay không cần chốt thêm | Che theo nội dung, không sửa `card.meaning` | |
| KT-V7-11 | Pha 1 | P0 | — | Tiếp KT-V7-10 | Nối thêm nghĩa Việt chứa chính từ đích (làm mất `meaningLang`), ôn lại hai kiểu thẻ | Vẫn che đủ `____` | `meaningLang` không còn; `announce` và `aria-label` cũng không đọc lộ từ ở mặt trước | |
| KT-V7-12 | Pha 3 | P0 | — | `KHO-tầng`: (a) nghĩa Việt, (b) `meaningLang: 'en'` | Ôn tầng 2, tầng 3, xem dòng "Ý cần" | "Ý cần" che `____`; (b) có `lang="en"` | (b) **không** được mở tầng 3 (không tính là có nghĩa Việt); (a) mở khi `context.interval >= 14` | |

#### 4.7.2. Bộ đọc, đường ống ba tầng, hợp đồng `view`

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V7-13 | Gói A | P1 | — | Lỗi 1: trang `vi` giả `issue` cú pháp `=={{langname\|en}}==`, `==={{section\|n}}===`, 10 nghĩa | Đọc bằng bộ đọc | `issue` có nghĩa Việt | Đủ 10 nghĩa gom được trước khi cắt | |
| KT-V7-14 | Gói A | P1 | — | Lỗi 2: dòng nghĩa có `term`, `context`, `nhãn`, `cx`, `lb` | Đọc, xếp hạng | Nghĩa quân sự, hiếm xếp dưới | `labels[]` còn nhãn, lấy trước `stripMarkup` | |
| KT-V7-15 | Gói A | P1 | B-11 | Lỗi 3: `charge`, `account` giả với "tính phí", "tài khoản" ở dòng 6–7; bảng trọng số mục 4.3 | Đọc, dựng `view` | Hai nghĩa công sở nằm trong 3 nghĩa đầu | Cắt **sau** khi chấm điểm; test trọng số từng tín hiệu (−8, +4, +1,5 tối đa 3 từ, +5, −2, −0,3) | |
| KT-V7-16 | Gói A | P1 | — | Lỗi 4: `tender`, `post` nhiều tiêu đề con, "Bỏ thầu" lặp | Đọc | Không có hai "Bỏ thầu"; đánh số liên tục theo từ loại | Khử trùng sau chuẩn hoá | |
| KT-V7-17 | Gói A | P2 | — | Lỗi 5: chuỗi FVDP `((…))`, dòng thành ngữ lạc | Đọc | Chỉ còn `(…)`, không dòng lạc | Ngoặc cân | |
| KT-V7-18 | Gói A | P1 | — | Lỗi 6: `résumé` chỉ có `alt sp` tới `resume#Etymology_2`; trang đích có cả động từ; thêm ca trang đích lại `alt sp` | Tra `résumé`; tra một từ số nhiều kiểu `FORM_OF` khác | `résumé` ra nghĩa danh từ, không nghĩa động từ "tiếp tục"; đúng **một** bước | Giữ neo `#Etymology_2`; không request bước hai; `FORM_OF` khác vẫn bỏ | |
| KT-V7-19 | Gói A | P1 | — | Lỗi 7: trang `en` có `Translations`, trang `vi` không khớp thứ tự | Dựng `view` | Mỗi thẻ nghĩa là một cặp đúng; không nghĩa Việt cạnh nghĩa Anh chưa khớp | `senses[]` có `enSource`, `viSource`; hai nguồn khác nhau thì UI ghi cả hai tên | |
| KT-V7-20 | Gói A | P1 | — | Lỗi 8: `address` giả: 4 nghĩa `#` cổ (có nhãn), nghĩa hiện đại ở `##` thừa hưởng nhãn dòng cha | Đọc, dựng `view` | Nghĩa hiện đại đứng đầu | Đọc cả `#`, `##`; con thừa hưởng nhãn; không còn trần `SENSE_MAX` lúc đọc; `mergeDict` ≤ 6 nghĩa mỗi từ loại, ≤ 2 ví dụ | |
| KT-V7-21 | Gói A | P0 | — | `SRV` và `CLI`; đệm thiếu `pv`, `pv: 1`, `pv: 2`; mạng tốt | Tra lại cùng từ ở máy chủ (`tools/server.mjs:899`) và `lookupOnline` (`tools/lib/dict-online.mjs:90`) | Kết quả mới sau khi vá | Thiếu/cũ → có request và ghi `pv: 2`; đúng và còn hạn → 0 request; lượt thiếu nguồn không đệm; bảng `dict_cache` không đổi cột | |
| KT-V7-22 | Gói A | P1 | — | 2A: khối `trans-top`, `trans-top-also`, có `id=`, `t`, `t+`, `tt`, `tt+`, `t-simple`, `l`, `[[…]]`, `t-needed`, `t-check`, `tr=`, chữ Hán; cặp nghĩa Jaccard 0,24 / 0,25 | `parseEnTranslationsVi` | Không chữ Hán, không phiên âm kèm | ≥ 0,25 gắn vào nghĩa; 0,24 dùng dòng `trans-top` làm nghĩa Anh; bỏ `t-needed`, `t-check`, `tr=`, tham số có tên | |
| KT-V7-23 | Gói A · Gói B | P1 | — | 2B: trang `vi` 8 nghĩa không kèm Anh, 1 trùng 2A | `parseViWiktionaryV2`, mở ô tra, bấm `Dùng` một dòng | Nhóm "Nghĩa Việt chưa khớp" ≤ 6 dòng, **không** đánh số chung; `Dùng` chỉ điền Nghĩa và Từ loại (chữ tự gõ vẫn theo `planFill`) | Nằm ở `view.looseVi`; nghĩa trùng 2A được gộp; Ví dụ, IPA không đổi | |
| KT-V7-24 | Gói A | P2 | — | 2C: danh từ `résumé` không có 2A, 2B; Wikidata giả `Q950511`; thêm ca động từ, ca đã có 2B | Tra | "Lý lịch trích ngang", nhãn nguồn Wikidata | Chỉ danh từ và chỉ khi 2A+2B trống mới gọi `www.wikidata.org`; mô tả Anh không khớp thì bỏ; `wikidata`, `nhip-toeic` có trong hai `DICT_SOURCES` và bốn `enum` | |
| KT-V7-25 | Gói B | P1 | — | `SRV`, từ có 3 từ loại và nhiều nghĩa, cụm từ, họ từ; `record` có mạng, fixture hai từ loại khác trọng âm | 1. Tra, mở Xem thêm, mở `<details>`, mở hết câu trích.<br>2. Tra `record`, ghi `.calls`, đổi tab `n.`/`v.`. | Mặc định 3 nghĩa, 1 ví dụ mỗi nghĩa, ≤ 4 ví dụ; mở hết ≤ 6 nghĩa mỗi từ loại, ≤ 8 ví dụ; cụm từ 5 trong `<details>` đóng; họ từ · đồng · trái 6 · 5 · 3; liên kết ngoài chỉ ở tầng 4; thẻ ôn 1 ví dụ. `record`: mỗi tab hiện đúng trọng âm của từ loại đó | Số lấy từ `TA.dictRank.LIMITS`; Anh ≤ 140, Việt ≤ 120 ký tự; `card.dict` chỉ 1 nghĩa, 1 ví dụ. `record`: `view.pron.byPos.n` khác `view.pron.byPos.v`; đúng **1** request tới `en.wiktionary` (không tải trang lần hai); đổi tab thì `.calls` tăng 0 (ĐT-TĐ 2.4) | |
| KT-V7-26 | Gói A | P0 | — | Sao lưu có thẻ 30 nghĩa, `meaningLang`, `viSource` | Khôi phục; sửa thẻ không chọn nghĩa mới; lưu | Thẻ hiển thị đủ | `dictOf` giữ trần đọc 30/30/20 (`js/domain/vocab.js:740`, `:761`, `:766`) và `viSource`; khối `dict` cũ y nguyên | |

#### 4.7.3. Tách câu, lọc câu, dán câu báo, GOV.UK

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V7-27 | Gói A | P1 | — | Test đơn vị, 16 ca ở khối dưới bảng này | `splitSentences` từng chuỗi | — | **16/16** đúng số câu | |
| KT-V7-28 | Gói A | P1 | — | Cùng một tập câu cho hai hồ sơ: dài 5, 6, 9, 10, 20, 21, 24, 25 từ; không hoa đầu, không dấu kết, ngoặc lệch, mở bằng đại từ, 4 tên riêng, 4 số, chữ in hoa 6 ký tự, chủ đề chặn, văn cổ, rác giao diện, thiếu dạng từ | Lọc bằng `press` và `dict` | — | `press` 10–24 từ, điểm ≥ 12; `dict` 6–20 từ, không ngưỡng, **không** áp luật hoa/chấm/ngoặc/đại từ/tên riêng/số/in hoa; cả hai loại thiếu dạng từ, chủ đề chặn, văn cổ, rác; không câu đạt thì không hiện gì | |
| KT-V7-29 | Gói A | P1 | — | Câu từ kho học tập, câu bài học đã học, câu người học dán/đã duyệt, đều trượt luật `press`; thêm một mục Từ điển Hình ảnh tự soạn có câu ví dụ đạt luật | Dựng `view` | Vẫn hiện | Ba loại được miễn lọc; câu ví dụ lấy từ Từ điển Hình ảnh ghi `source: 'tai-lieu'` | |
| KT-V7-30 | Gói B | P1 | — | `FILE`; dán câu với link `economist.com`, `ft.com`, `theguardian.com`, `nytimes.com`, `bbc.co.uk`, `hbr.org`, một tên miền lạ | Dán link, xem tên báo; sửa tay tên; đổi link; nhập năm, rồi để trống | Tên báo tự suy đúng (lạ giữ tên miền); đã sửa tay thì **không bị ghi đè**; năm tuỳ chọn | Không tải trang: 0 request tới báo; `published` là `YYYY` hoặc không có | |
| KT-V7-31 | Gói B | P1 | — | `FILE` | Dán câu 260 và 261 ký tự; link `http://`, `javascript:`; câu không chứa dạng nào của từ đích rồi lưu, ôn | 260 nhận, 261 chặn; link xấu bị từ chối; câu thiếu từ: nhắc nhưng vẫn cho lưu; link mở tab mới `rel="noopener noreferrer"` | Câu thiếu từ nằm trong `contexts[]`, **không** được chọn làm thẻ cloze hay câu tầng 2; ô Ví dụ điền theo `planFill` | |
| KT-V7-32 | Pha 1 | P0 | — | Thẻ có 5 câu: hai bộ (có câu chưa `confirmed`; toàn `confirmed`) | Thêm câu thứ 6; thêm câu trùng (khác hoa thường, thừa khoảng trắng) | Câu mới hiện | Còn 5; bỏ câu **chưa** `confirmed` cũ nhất, hết loại đó mới bỏ câu duyệt cũ nhất; câu trùng chỉ cập nhật | |
| KT-V7-33 | Gói A · Gói B | P1 | — | `SRV`; GOV.UK giả: tìm ra 6 trang, có trang `details.body`, có trang `details.parts[].body`, hai câu gần trùng | `GET /api/press?w=invoice`; gọi lại; đổi `pv` đệm, gọi lại | Nghĩa hiện trước, câu GOV.UK tới sau | Lần đầu 1 lượt tìm + ≤ 4 trang; `items` ≤ 2, từ hai bài khác nhau, khử trùng (Jaccard ≥ 0,7 hoặc 40 ký tự đầu); đệm `pos = '~govuk'`, 180 ngày, có `pv`; lần hai 0 request | |
| KT-V7-34 | Gói A · Gói B | P1 | — | `SRV`; `record`, `reimbursement` mà cả 4 trang không câu đạt | `GET /api/press?w=record` | Không khối GOV.UK, **không lỗi đỏ**; nghĩa và ô dán câu vẫn dùng được | `items: []`; đúng ≤ 4 trang rồi dừng | |
| KT-V7-35 | Gói B | P1 | — | `SRV`; có câu dán, câu bài học, 2 câu GOV.UK; rồi bỏ dần | Mở tầng 3, mở hết | Mặc định **1**, mở hết **tối đa 2** gộp mọi nguồn; thứ tự dán → bài học → GOV.UK; câu GOV.UK mang nhãn **"Văn bản chính phủ Anh"** (không gọi là báo), câu "Contains public sector information licensed under the Open Government Licence v3.0.", link trang gốc, ngày cập nhật | `source.origin: 'auto'`, `license: 'OGL-3.0'`; câu dán không mang nhãn chính phủ; `FILE` ẩn GOV.UK; chưa đồng ý tra trực tuyến thì 0 request | |

**16 ca tách câu** (ĐT-TĐ mục 3.5, chép nguyên; chuỗi → số câu):

```js
[['Mr. Lee signed the contract. It starts today.', 2], ['The U.S. office closed early.', 1],
 ['She works in the U.S. The team is small.', 2], ['Dr. Kim will speak at 9 a.m. Monday.', 1],
 ['The store opens at 9 a.m. Please arrive early.', 2], ['Sales rose to $2.5 million. Costs fell 3.5 percent.', 2],
 ['See Fig. 3 for details.', 1], ['Invoice No. 45 is overdue.', 1],
 ['Acme Inc. announced a refund.', 1], ['We hired Acme Inc. The work begins in May.', 2],
 ['J. K. Tan manages the branch.', 1], ['Bring ID, e.g. a passport.', 1],
 ['“Please confirm by Friday.” The client agreed.', 2], ['Is it late? Yes! Call them.', 3],
 ['Budget approved\nMeeting moved to June.', 2], ['Offices in Paris, Rome, etc. will close.', 1]]
```

#### 4.7.4. Merriam-Webster: chỉ xem, chỉ RAM

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V7-36 | Gói A | P0 | — | `SRV` có `.mw-key` giả, `dict.online` bật; `CLI`, MCP | Tra nhiều từ, bật `autoLookup`, chạy `dict --online`, **không** bấm thẻ MW | Chỉ nguồn mở | 0 request tới `dictionaryapi.com` | |
| KT-V7-37 | Gói B | P1 | — | `SRV`: không khoá; khoá `learners`; `.mw-key.txt`; dòng `#`; sửa tệp khi đang chạy; thêm khoá `collegiate`, MW giả có một từ Learner's thiếu mục mà Collegiate có, và `qasuggest` trả mảng chuỗi | 1. `GET /api/mw` (không `w`); mở ô tra, hộp Thêm, Cài đặt.<br>2. Bấm thẻ MW với từ Learner's thiếu mục, rồi `qasuggest`. | Chỉ khi có khoá mới hiện lựa chọn MW; không cảnh báo khi thiếu; còn liên kết "Mở MW ↗"; **0** `<input>` nhập khoá ở mọi trang. Learner's thiếu mục thì lùi sang Collegiate; `qasuggest` hiện các gợi ý `suggestions` | Trả `{ hasKey: {…} }` chỉ boolean, không gọi MW; đọc lại tệp mỗi lần | |
| KT-V7-38 | Gói B | P0 | — | `SRV`, hộp Sửa thẻ có đủ Nghĩa, Ví dụ, Cụm từ, Ghi chú; thêm hộp Thêm đang gõ dở | Chọn MW, chờ kết quả, về Nguồn mở | Khi MW mở: thẻ MW **thay chỗ** tầng 2–4, IPA, chip, nút nghe nguồn mở; form chỉ hiện **Từ** và **Từ loại**; logo 50×50 có link, không đổi màu ở chế độ tối; ≤ 3 nghĩa, 1 ví dụ mỗi nghĩa, bớt theo mục; nút lưu duy nhất **Thêm từ này** | `draft` và thẻ không mất chữ; về Nguồn mở hiện lại đủ | |
| KT-V7-39 | Gói B | P0 | — | Tiếp KT-V7-38, MW giả có `{bc}`, `{it}`, `{wi}`, phiên âm Collegiate `mw` | Bấm **Thêm từ này**; xuất sao lưu; mở `dict_cache`, `localStorage`, IndexedDB; tải lại trang | Thẻ chỉ có từ và loại từ; không còn thẻ định dạng; không "Lưu nghĩa này", "Dùng câu này" | Chuỗi đánh dấu trong MW giả **không** xuất hiện ở đĩa, `dict_cache`, thẻ, sao lưu, log, MCP; không lấy `mw` làm IPA; `/api/mw` có `Cache-Control: no-store` | |
| KT-V7-40 | Gói A · Gói B | P0 | — | `SRV`, MW giả trả HTTP 200 `text/plain` cho khoá sai, thân chứa chuỗi đánh dấu và khoá | Bấm thẻ MW | "Khoá MW không hợp lệ cho bộ này" trong thẻ MW; quay về Nguồn mở được | Phản hồi, log không chứa thân, khoá, URL có truy vấn; `maxRetries: 0`, đúng 1 request | |
| KT-V7-41 | Gói A · Gói B | P1 | — | `SRV`; `f` là `bixby01`, `gg_abc`, `123abc`, `_x01`, `address01` | `GET /api/mw/audio?f=…`, ghi URL gọi ra | Nghe được trong thẻ MW; ngoài MW dùng Commons → Kokoro → Web Speech | Thư mục lần lượt `bix`, `gg`, `number`, `number`, `a`; `Content-Type: audio/mpeg`, `no-store`; không khoá trên URL | |
| KT-V7-42 | Gói A | P1 | — | `SRV` đồng hồ giả, MP3 giả N byte; thêm một lượt WebKit | `Range: bytes=0-1`, `bytes=2-`, không `Range`, `bytes=N-`, `bytes=5-2`; 12 tệp khác nhau; chờ 61 giây rồi gọi lại | Safari/WebKit phát được | `206` + `Content-Range: bytes 0-1/N` + `Accept-Ranges: bytes`; ngoài biên `416`; MW bị gọi **1 lần** mỗi tệp trong 60 giây; RAM ≤ 10 tệp; không chuyển `Range` lên MW; 0 ghi đĩa, 0 `dict_cache` | |

### 4.8. V8 — Kẻ phá hoại và kiểm toán viên (29 ca)

**Hồ sơ.** Cố nhét dữ liệu độc qua mọi cửa nhập, gọi thẳng API, sửa tệp sao lưu, bấm dồn dập, và soát giấy phép trước khi phát hành.

- **Môi trường:** `SRV` (gọi HTTP trực tiếp), `FILE`, `CLI`, gói `package.mjs` dựng trong `.tmp/`; `375×812`; đồng hồ giả.
- **Mục tiêu:** tìm đường thoát dữ liệu, mã, khoá; số liệu mâu thuẫn; giấy phép bẩn.
- **Rủi ro chính:** prototype pollution, XSS, SSRF, lộ khoá MW, đóng gói nhầm, nghĩa Việt tự soạn sai.

#### 4.8.1. An toàn và biên dữ liệu

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V8-01 | Pha 1 | P0 | — | Sao lưu sửa tay: `knownWords.words` có `__proto__`, `constructor`, `prototype`, `""`, khoá 60 và 61 ký tự, `src: 'x'`, `at: '2026-13-40'` và `at` là số | Khôi phục ở `FILE` và `SRV`; gửi cùng khoá qua API ghi | Trang chạy bình thường | `({}).src`, `({}).at` là `undefined`; bỏ khoá rỗng, > 60, ba khoá cấm; `src` lạ → `'lookup'`; `at` hỏng → bỏ mục; `knownWords` không phải đối tượng → từ chối cả tệp | |
| KT-V8-02 | Pha 1 | P1 | — | 20.001 mục hợp lệ, ngày khác nhau | Khôi phục, tải lại | Không treo | Còn 20.000 mục **mới nhất**; `SRV` còn sau khởi động lại (`assembleState`) | |
| KT-V8-03 | Gói B | P0 | — | Payload `<img src=x onerror="window.__xss=1">`, `<svg onload=…>`, `"><script>` ở câu dán, tên báo, tiêu đề, `senseTag`, `leech.note`, `translation` | Dán/nhập rồi xem ô tra, hộp Sửa, `#/review`, `#/kham-tu`, khay vớt, `#/nguon`, `file://` | Hiện nguyên văn là chữ | `window.__xss` không đặt; không phần tử lạ trong DOM; 0 request ảnh lạ | |
| KT-V8-04 | Gói A | P0 | — | Wiktionary Anh/Việt, Wikidata, GOV.UK giả chứa payload trong nghĩa, nhãn, bản dịch, `title`, `details.body` (cả dạng `&lt;script&gt;`) | Tra, lưu một nghĩa, ôn; `CLI` ghi vào bản sao nội dung trong `.tmp/` rồi build | Không thẻ HTML, không chạy mã | `view` chỉ chữ thuần; `window.__xss` không đặt | |
| KT-V8-05 | Pha 1 | P1 | C-13 | CSV `#html:true` có `<script>window.__csvxss=1</script>`, `<style>` trong Example; tab Dán có `<b>…</b>` | Nhập cả hai | Ví dụ không còn chữ mã trong `<script>`/`<style>` | `__csvxss` không đặt; tab Dán: không thực thi, còn thẻ `<b>` trong từ hoặc nghĩa là **trượt** (`tools/tests/kiem-thu-sau.test.mjs:185`, C-13) | |
| KT-V8-06 | Pha 1 | P0 | — | Sao lưu có `contexts[].source`: `url` `javascript:…`, `http://…`, dài 2.001; `origin: 'auto'` với `www.gov.uk.evil.example`, `gov.uk`; `outlet` 81 ký tự, `title` 161; ký tự điều khiển; `published: '31/12/2026'`; `license: 'MIT'`, `'OGL-3.0'` với `origin: 'pasted'`; `kind: 'x'`; `origin: 'bot'`; khoá lạ; 6 câu; câu 261 ký tự | Khôi phục; thêm câu; `normalize` | Câu vẫn hiện; chỉ `origin: 'auto'` mới có nhãn chính phủ | URL xấu bị bỏ riêng, giữ câu; cắt 80/160; bỏ `published`, `license`, `origin` sai; `kind` lạ → `user`; khoá lạ bị bỏ; câu ≤ 260; tối đa 5 | |
| KT-V8-07 | Gói A | P0 | — | `SRV`, khoá MW giả chuỗi dễ tìm, đặt ở `.mw-key` rồi `.mw-key.txt` trong `dataDir` tạm | Tra MW thành công, khoá sai, hết giờ, DNS lỗi, HTTP 500, chuyển hướng ra host khác; xuất sao lưu; chạy sao lưu ngày | Không lời báo nào chứa khoá | Tìm chuỗi khoá (cả dạng mã hoá URL) trong **6 kênh**: phản hồi HTTP, log console/server, lời lỗi, SQLite (`nhip.db`, `-wal`), tệp sao lưu (JSON và `sao-luu/*.db`), gói phát hành → **0** | |
| KT-V8-08 | Gói A | P0 | — | Bản sao kho trong `.tmp/` có `du-lieu/.mw-key` và `.mw-key.txt` giả | `node tools/package.mjs` trên bản sao; gọi `assertClean(['du-lieu/.mw-key'])`; `GET /du-lieu/.mw-key`, biến thể `%2e` | Gói dựng được | Gói không có `du-lieu/`, không chuỗi khoá; `assertClean` ném (`tools/package.mjs:34`); HTTP từ chối | |
| KT-V8-09 | Gói A | P0 | — | `SRV`, đếm request ra | `f=` `../x`, `%2e%2e%2f`, `%252e%252e`, `a/b`, `a\b`, `a.mp3`, `%00`, `ả`, 65 ký tự, rỗng, `https://evil.example/x`, `//evil`, `f=a&f=../x`; MP3 giả 512 KB và 512 KB + 1; MW chuyển hướng sang host lạ, `127.0.0.1` | Không phát, không lỗi trang | Mọi `f` sai bị từ chối với **0** request ra; > 512 KB bị từ chối; chuyển hướng ngoài `hosts` bị chặn; không có khoá trên URL media | |
| KT-V8-10 | Gói A | P0 | — | `SRV`; `/api/mw`, `/api/mw/audio`, `/api/press`, `/api/dict` | Gọi với `Host` lạ, `Origin` lạ, thiếu cookie, phương thức POST | — | Bị từ chối như các API hiện có; 0 request ra | |
| KT-V8-11 | Gói A | P0 | — | Đọc mã; `SRV` đọc header `index.html` | So `tools/lib/public.mjs:46` (`media-src`), `:49` (`connect-src`), toàn `APP_CSP`; so `tools/lib/wikimedia.mjs:9` (`ALLOWED_HOSTS`) với `b157420`; kiểm `hosts` máy khách MW, GOV.UK | — | CSP và `ALLOWED_HOSTS` **không đổi một ký tự**; MW chỉ `www.dictionaryapi.com`, `media.merriam-webster.com`; câu trích chỉ `www.gov.uk`; 250 ms, 8 s, 0 lần thử lại | |
| KT-V8-12 | Gói A | P1 | — | `SRV` | `/api/dict?w=x&pos=` với `''`, `n`, `v`, `adj`, `adv`, `prep`, `conj`, `phr`, `~govuk`, `~gov`, `xxxxx`, `n' OR 1`; `w` rỗng, 200 ký tự, `%00` | — | Chỉ danh sách trắng được nhận (hiện chỉ cắt 5 ký tự, `tools/server.mjs:906`); không lời gọi nào của trang ghi được dòng `~govuk`; `w` rỗng 400 | |
| KT-V8-13 | Gói A · Gói B | P1 | — | `SRV`, từ giả 3 từ loại, nghĩa Việt dài có dấu, đủ `extra` để > 8 KB | Ở Gói A đo riêng `Buffer.byteLength(JSON.stringify(body.view))`; ở cuối Gói B đo toàn phản hồi `/api/dict` | Ô tra không có tab trỏ tới dữ liệu rỗng | Gói A: riêng `view` ≤ 8.192 byte UTF-8; cuối Gói B: toàn phản hồi ≤ 8.192 byte UTF-8; từ loại cuối bị bớt **đồng bộ** ở `tabs`, `senses`, `looseVi`, `pron.byPos`, `extra` riêng; từ loại đang chọn luôn còn | |
| KT-V8-14 | Gói A · Gói B | P0 | — | Hai mốc: **Mốc 1 (cổng Gói A):** chỉ Gói A; **Mốc 2 (cổng Gói B):** sau khi Gói B xong | Gọi `/api/dict`, mở ô tra và form cũ | Mốc 1 (cổng Gói A): giao diện cũ tra và lưu `dict` bình thường | Mốc 1 (cổng Gói A): còn `core`, `online`, `merged`, `cached` và có `view` (trần 8 KB chưa áp cho toàn phản hồi); Mốc 2 (cổng Gói B): chỉ `word`, `cached`, `view`, toàn phản hồi ≤ 8 KB; `dict-app.test.mjs:536`, `server.test.mjs:278`, `datamuse-key.test.mjs:202` cập nhật, không xoá | |

#### 4.8.2. Biên giao diện, thời gian, số liệu, chịu tải

Chuỗi 200 ký tự không dấu cách ở từ, nghĩa, câu, ghi chú tại `375 px` (hồi quy C-14): chạy ở **KT-V6-23**, không đếm lại ở đây.

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V8-15 | Pha 1 | P1 | C-04 | Đồng hồ `23:59:30`, `dailyNewLimit = 1`, 2 từ mới; `vacationUntil` = hôm nay | 1. Ôn xong, để màn "Xong lượt ôn", tua qua 0 giờ. 2. Ca nghỉ: tua qua 0 giờ sau ngày cuối. 3. Ca giữa lượt: qua 0 giờ khi đang chấm | Không kẹt màn hôm qua; hết nghỉ thì hàng đợi về, không nhắc chuỗi ngày | Lượt sau tính hạn mức và `vacationUntil` theo ngày mới; `reviewLog` ghi đúng ngày chấm | |
| KT-V8-16 | Pha 1 · Pha 2 · Gói B | P0 | C-07 | `FILE` và `SRV`; bấm đúp, bấm ba trong < 160 ms | Ở nút Lưu của ô tra, `Lưu nghĩa này`, hộp Thêm, khay vớt, `Hoàn tác` | Không hộp "đã có trong sổ" do chính mình; không lưu rồi bỏ lưu ngay | `e.detail > 1` bị bỏ qua; đúng 1 thẻ | |
| KT-V8-17 | Gói B | P0 | — | Ô tra, ngăn kéo, khay, hộp Thêm đang mở; rồi vào phòng thi Thi thật (đổi hash) và phòng luyện Nói & Viết | Bấm `Alt+M`, bôi đen, `1`–`3`, `R`, `K`, `A`/`S`/`D`/`Q` | Ô tra đóng **ngay**, không hiệu ứng; không nút nổi, khay, gợi ý; đang dở trong hộp Thêm không mất chữ sau khi rời phòng | `TA.router.isExamLocked()` (`js/core/router.js:437`) đúng; 0 ghi `knownWords`, 0 request | |
| KT-V8-18 | Pha 1 | P1 | C-10 | `KHO-C10`: 12 từ, `dailyNewLimit=2`, `dailyReviewLimit=3`, `extraCard='rev'`, 1 thẻ `suspended` đến hạn; chấm 3 đến hạn + 1 học lại + 2 Luyện thêm + 1 `rev` | So `#/`, `#/review`, `#/vocab`, `#/progress`, `#/calendar` | Cùng khái niệm thì cùng số, hoặc có chú thích rõ ("gồm luyện thêm") | `#/vocab` lọc `!suspended`; `due` và `totalDue` không lẫn; tỉ lệ nhớ chỉ hiện khi ≥ 5 lượt ở mọi màn | |
| KT-V8-19 | Pha 3 | P1 | C-10 | `KHO-C10` thêm thẻ tầng, đang `hold`, có thẻ anh em cùng đến hạn | So 5 màn, huy hiệu điều hướng, biểu đồ 14 ngày | Số "đến hạn" khớp số thẻ lượt ôn thực hỏi; `hold` nói lý do | `forecast` đếm cả thẻ tầng đang bật; thẻ bị chôn không tính hai lần | |
| KT-V8-20 | Pha 2 | P1 | — | `KHO-5000` (tất định: đến hạn, vững, mới, trùng lõi TSL/BSL), `FILE` và `SRV` | Mở `#/vocab`; tìm tiếng Việt không dấu; lọc; mở bản đồ; xuất sao lưu; khôi phục vào kho trống | Không đứng trang; ngưỡng **đề xuất** (chưa có trong đặc tả): mở ≤ 1 s, tìm ≤ 1 s trên máy kiểm (mốc B-persona: 1.500 từ 104 ms / 502 ms) | Sau khôi phục đủ 5.000, `srs` y nguyên; `FILE`: vượt hạn mức `localStorage` thì phải báo, không mất im lặng | |

#### 4.8.3. Giấy phép, gói, dữ liệu dựng

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V8-21 | Pha 1 | P0 | — | Diff toàn PR, `SOURCES` của `tools/dict-build.mjs`, `package.json`, `engine/` | Tìm FVDP/OVDP, `ipa-dict` `en_UK.txt`, Piper, `wordfreq`, `undertheseanlp`, PanLex, PhoMT, VWN/VCL, FreeDict, Wordnik; soát giấy phép mọi nguồn mới | — | **0** nguồn GPL/LGPL/NC hoặc nguồn cấm; không dependency mới; chữ trong câu cấm của đặc tả không tính là vi phạm | |
| KT-V8-22 | Pha 1 | P0 | — | `node tools/dict-build.mjs --khong-bai-hoc --no-download`, nguồn đã tải sẵn, `--out .tmp/…` | Đọc `data/tu-dien-loi.NOTICE.md` sinh ra; soát mục lõi | — | NOTICE nêu đủ nguồn gồm WikiPron CC BY-SA 4.0; 0 từ chỉ có ở `content/sessions/`; 1.250 TSL; tệp ≤ 5 MB | |
| KT-V8-23 | Gói B | P1 | — | `FILE` | Mở `#/nguon` | Đủ bản quyền MIT của bảng Whisper, WikiPron, OGL v3.0, Wikidata CC0; logo MW theo KT-V7-38 | Đầu tệp `js/domain/brit-am.js` có thông báo MIT | |
| KT-V8-24 | Pha 1 | P0 | — | Đọc mã; gói dựng thử | Đặt `data/tu-dien-vi.js` giả trên bản sao trong `.tmp/`; chạy `package.mjs`; `GET /data/tu-dien-vi.js` | — | `tools/package.mjs:34` vẫn chặn; `tools/lib/public.mjs:23` không cho phục vụ; không mã nào sinh tệp này từ vi.wiktionary | |
| KT-V8-25 | Pha 3 | P1 | — | `brit-am.js` và lõi | Liệt kê cặp Anh–Mỹ mà cả hai vế là từ gốc TSL hoặc BSL; soát tay; thử ô gõ với từng cặp, thêm `colour`/`color`, `affect`/`effect` | Cặp khác nghĩa bị chấm `sai` | Danh sách cặp giao được in và có quyết định từng cặp; `BRIT_AM` tay (`js/domain/dictation-engine.js:83`) thắng | |

#### 4.8.4. Lô thử 50 từ nghĩa Việt TSL (`v7-4`)

PR riêng, không đổi mã ứng dụng. 13 từ mẫu: `address`, `reserve`, `account`, `board`, `charge`, `claim`, `issue`, `post`, `schedule`, `tender`, `reimbursement`, `résumé`, `waive`; thêm **37 từ TSL hạng cao nhất chưa có** trong `data/tu-dien-hoc-tap.js` (chốt danh sách bằng script trước khi soạn).

| Mã | Pha / Gói | Mức | Hồi quy | Thiết lập / Giả lập | Các bước thao tác | Đạt trên UI | Đạt dữ liệu / mạng / header / console | Kết quả |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| KT-V8-26 | v7-4 | P0 | B-11 | Người soạn A; bảng ghi giờ | Soạn mỗi từ 1–2 nghĩa TOEIC, 1 câu có dịch, 2–3 cụm từ; ghi giờ bắt đầu, kết thúc | — | Đúng 50 mục; tự viết, không chép từ điển hay ứng dụng, không dùng chữ MW; có **thời gian đo thật** | |
| KT-V8-27 | v7-4 | P1 | — | Tệp lô trong `.tmp/` | `node tools/learner-dict.mjs check <tệp>`; chỉ khi đạt mới `merge` | — | **0 lỗi**; sau `merge`, `check` kho đích vẫn 0 lỗi; 100 mục cũ không đổi | |
| KT-V8-28 | v7-4 | P0 | — | 50 mục mới + 50 mục cũ, bỏ nhãn nguồn, xáo có hạt giống; người chấm B khác người soạn | B chấm mỗi mục: nghĩa đúng, câu tự nhiên, cụm từ dùng được (sai một tiêu chí là mục lỗi); mở nhãn sau khi chấm xong; không dùng MW làm đáp án (điều khoản 5(i)) | — | Phiếu chấm lưu; đếm lỗi của **50 mục mới** (ghi kèm số lỗi 50 mục cũ để đối chiếu) | |
| KT-V8-29 | v7-4 | P1 | — | Sau chấm mù | Người học đọc 10 từ bất kỳ; áp bảng quyết định | — | `0–2` lỗi: mở rộng lô 100 từ, vẫn chấm mẫu; `3–5`: sửa quy trình, thử 50 từ khác; `> 5`: dừng, giữ cách tự gõ. Ước lượng công cho 1.250 từ chỉ sau khi có giờ đo thật | |

---

## 5. Điều phối ba sóng subagent Claude

```mermaid
flowchart LR
  S0["Sóng 0<br/>Trưởng nhóm<br/>đóng băng SHA, 4 ảnh,<br/>máy chủ giả, chạy khói"] --> A["Lane A · sonnet<br/>5311 · V1+V2 · 74 ca"]
  S0 --> B["Lane B · sonnet<br/>5312 · V3+V4 · 53 ca"]
  S0 --> C["Lane C · sonnet<br/>5313 · V5+V6 · 41 ca"]
  S0 --> D["Lane D · sonnet<br/>5314 · V7+V8 · 71 ca"]
  A --> K["Sóng 2 · opus<br/>5321 · tái hiện mù, bốc mẫu,<br/>tấn công cạnh, hồi quy"]
  B --> K
  C --> K
  D --> K
  K --> G{"Cổng<br/>phát hành"}
  G -- "đạt" --> R["Báo cáo<br/>docs/thu-nghiem/"]
  G -- "không đạt" --> F["Author sửa<br/>+ test"]
  F --> S0b["Đóng gói lại<br/>SHA mới"]
  S0b --> L["Chạy lại lane<br/>bị ảnh hưởng"]
  L --> K
```

### 5.1. Luật giao việc

- **Chỉ dùng subagent Claude qua `providerInstanceId: "claudeAgent"`**, giao bằng `delegate_task`, chế độ `async`:

  ```json
  { "target": { "providerInstanceId": "claudeAgent", "model": "claude-sonnet-5-6", "options": { "effort": "high" } }, "mode": "async" }
  ```

- **Không** dùng Antigravity, không dùng công cụ subagent sẵn của phiên (native), không dùng nhà cung cấp khác. Chú ý `claude_fpt` cũng có `driverKind: "claudeAgent"` nhưng chạy model khác: phải khớp đúng `providerInstanceId`.
- Trước lần giao đầu tiên, gọi `orchestrator_capabilities` để xác nhận `claude-sonnet-5-6`, `claude-opus-5-6` và `effort: "high"` còn dùng được (đã thấy có ngày 2026-12-31). Thiếu thì **dừng và báo người học**, không tự đổi.
- Subagent không được gọi subagent khác.

### 5.2. Sóng 0: trưởng nhóm (không giao subagent)

- [ ] `git status --porcelain` sạch; ghi SHA được kiểm và phạm vi (pha hoặc gói nào).
- [ ] `npm run check` lấy mốc: số đạt, trượt, bỏ qua kèm lý do, dòng `engine:`.
- [ ] Đóng gói `node tools/package.mjs --no-runtime --out .tmp/qa-goi/dist`, giải nén thành `.tmp/qa-goi/app/` và `.tmp/qa-goi/app-noidung/`. Chạy trên gói để lộ lỗi thiếu tệp. Zip có thư mục gốc `Nhip/`, phải đưa nội dung ra ngoài **trước** khi truyền `--goc` `[CHƯA CHẠY]`:

  ```powershell
  $zip = @(Get-ChildItem -Path .tmp/qa-goi/dist -Filter *.zip)
  if ($zip.Count -ne 1) { throw "cần đúng 1 tệp zip, thấy $($zip.Count)" }
  foreach ($ten in 'app', 'app-noidung') {
    $dich = ".tmp/qa-goi/$ten"
    Expand-Archive -LiteralPath $zip[0].FullName -DestinationPath $dich
    Get-ChildItem -LiteralPath "$dich/Nhip" -Force | Move-Item -Destination $dich
    Remove-Item -LiteralPath "$dich/Nhip" -Confirm:$false
  }
  ```

- [ ] Ở `app-noidung`, chép 5 buổi `content/examples/` vào `content/sessions/` rồi build tại đó.
- [ ] Dựng bản nền (`b157420`, sau tag `v2.13.0`) và bản theo tag `v2.13.0` `[CHƯA CHẠY]`:

  ```powershell
  New-Item -ItemType Directory -Force .tmp/qa-goi | Out-Null
  git archive --format=zip --output=.tmp/qa-goi/nen-2.13.0.zip b157420; if ($LASTEXITCODE -ne 0) { throw 'git archive trượt' }
  Expand-Archive -Path .tmp/qa-goi/nen-2.13.0.zip -DestinationPath .tmp/qa-goi/nen-2.13.0
  node .tmp/qa-goi/nen-2.13.0/tools/content.mjs build; if ($LASTEXITCODE -ne 0) { throw 'build bản nền trượt' }
  git archive --format=zip --output=.tmp/qa-goi/tag-2.13.0.zip v2.13.0; if ($LASTEXITCODE -ne 0) { throw 'git archive tag trượt' }
  Expand-Archive -Path .tmp/qa-goi/tag-2.13.0.zip -DestinationPath .tmp/qa-goi/tag-2.13.0
  node .tmp/qa-goi/tag-2.13.0/tools/content.mjs build; if ($LASTEXITCODE -ne 0) { throw 'build bản theo tag trượt' }
  ```

- [ ] Viết `chan-mang.mjs`, `may-gia.mjs`, `may.py`, `sinh-anh.mjs`, fixture, `man-hinh.json` trong `.tmp/qa-bo/`; sinh 4 ảnh và các biến thể.
- [ ] Tạo bản sao lưu từ tag: mở máy chủ giả ở cổng 5310 với `--goc .tmp/qa-goi/tag-2.13.0`, `--data .tmp/qa-0/tag-du-lieu`; thêm vài từ, ôn vài thẻ, xuất sao lưu thành `.tmp/qa-bo/anh/tag-2.13.0.json`; tắt máy.
- [ ] Chạy khói: mở máy 5310, `/api/dict?w=address&online=1` trả dữ liệu giả, một yêu cầu ra ngoài bị chặn, khoá giả không lộ.
- [ ] `ui-smoke.py --file-mode` và quét nút (mục 3.3); gom danh sách đáng ngờ vào `.tmp/qa-0/dang-ngo-<lane>.md`.
- [ ] Lập danh sách mã ca trong phạm vi cho từng lane từ mục 4.

Sóng 0 trượt ở bất kỳ bước nào thì sửa trước; không mở lane trên bộ công cụ hỏng.

### 5.3. Sóng 1: bốn lane `claude-sonnet-5-6` song song, `effort: "high"`

| Lane | Cổng | `--data` | Persona | Số ca | Phần thêm |
| --- | ---: | --- | --- | ---: | --- |
| A | 5311 | `.tmp/qa-a/du-lieu` | V1 + V2 | 74 | Thăm dò, khay vớt từ, Thi thật |
| B | 5312 | `.tmp/qa-b/du-lieu` | V3 + V4 | 53 | `375 px`, khôi phục và nâng cấp `2.13.0`, hai cửa sổ, đồng tự, CSV, bộ từ theo sách |
| C | 5313 | `.tmp/qa-c/du-lieu` | V5 + V6 | 41 | Mất mạng, `file://`, ca tắt máy chủ (cổng 5322), chỉ bàn phím, giảm chuyển động, tương phản |
| D | 5314 | `.tmp/qa-d/du-lieu` | V7 + V8 | 71 | Nguồn và nghĩa, an toàn, giấy phép, gói; soát ảnh UI/UX của Sóng 0 |

- Một lane một cổng, một `--data`. Đổi persona: tắt máy chủ của mình, xoá `du-lieu` của lane, chép lại từ ảnh, mở lại.
- Lane D đọc ảnh của Sóng 0, không chờ ảnh của lane khác.
- KT-V8-26, KT-V8-28, KT-V8-29 cần người soạn, người chấm và người học: lane D ghi `Chưa chạy (cần người)`. KT-V8-27 chạy `check` và `merge` trên **bản sao** trong `.tmp/qa-d/`.
- Máy chậm hoặc test theo giờ trượt thì chạy 2 lane một lúc; ghi lại quyết định.

### 5.4. Sóng 2: một lane `claude-opus-5-6` độc lập, `effort: "high"`, cổng 5321

- Nhận **bước tái hiện và mong đợi**, không nhận chẩn đoán, không nhận chỗ trong mã.
- **Tái hiện:** mọi P0, P1 và ít nhất một phần ba số P2, mỗi lỗi 3 lần từ ảnh dữ liệu sạch, ghi `n/3`. `≥ 1/3` là lỗi có thật (ghi "chập chờn" nếu < 3/3); `0/3` là "chưa xác nhận", không xoá.
- **Bốc mẫu:** chạy lại ca mà lane ghi `Đạt`, mỗi lane ít nhất 5 ca, ưu tiên P0, để bắt "đạt giả" `[ĐỀ XUẤT]`.
- **Tấn công cạnh:** tự nghĩ biến thể quanh các ca P0 (dữ liệu biên, bấm dồn, hai cửa sổ, mất máy chủ giữa chừng).
- Khử trùng lỗi giữa bốn lane, đối chiếu bảng hồi quy (mục 6.4).
- Phán quyết theo cổng phát hành (mục 6.2): `QUA` hoặc `KHÔNG QUA`, kèm lý do.

### 5.5. Vòng sửa và tái kiểm

1. Trưởng nhóm mở lại bằng chứng của mọi P0, P1 trước khi giao sửa.
2. Chờ **mọi** lane dừng, rồi giao lỗi cho **Author** (agent hoặc phiên sở hữu mã, tách khỏi QA): bước tái hiện, mong đợi, thực tế, bằng chứng. Không để QA tự sửa.
3. Author viết test đỏ, sửa, `npm run check` đạt.
4. Trưởng nhóm đóng gói lại (SHA mới), chạy lại quét tự động, **chạy lại lane bị ảnh hưởng** (theo mảng tệp đã sửa; sửa `store.js`, `db.mjs`, `srs.js`, `vocab.js` thì luôn chạy lại lane B), rồi Sóng 2 kiểm lại lỗi đã sửa và hồi quy.
5. Quá **2 vòng** vẫn còn P0/P1: dừng, hỏi người học `[ĐỀ XUẤT]`.

### 5.6. Mẫu brief Sóng 1 (`claude-sonnet-5-6`, `effort: "high"`)

Thay mọi `<…>` trước khi giao; còn `<…>` thì chưa được giao. Lấy giá trị từ bảng lane:

| Chỗ thay | Lane A | Lane B | Lane C | Lane D |
| --- | --- | --- | --- | --- |
| `<LANE>` / `<lane>` | A / a | B / b | C / c | D / d |
| `<CỔNG>` | 5311 | 5312 | 5313 (thêm 5322) | 5314 |
| `<PERSONA>` | V1 và V2 | V3 và V4 | V5 và V6 | V7 và V8 |
| `<MỤC CA>` | 4.1, 4.2 | 4.3, 4.4 | 4.5, 4.6 | 4.7, 4.8 |
| `<VIỆC RIÊNG>` | Thăm dò, khay vớt từ, Thi thật | `375 px`; khôi phục và đối chứng bằng `nen-2.13.0`; hai cửa sổ; đồng tự | Ca tắt máy chủ dùng cổng 5322, `--data .tmp/qa-tat/du-lieu`; `file://`; `reduced_motion="reduce"` | Đọc ảnh Sóng 0, mỗi mảng nêu điều đang tốt và tối đa 5 vấn đề; KT-V8-26, 28, 29 ghi `Chưa chạy (cần người)`; KT-V8-08, 22, 24, 27 chạy trên bản sao trong `.tmp/qa-d/` |

```text
Bạn là lane QA <LANE> của đợt kiểm thử từ vựng và từ điển Nhịp.
Bạn là subagent Claude (providerInstanceId "claudeAgent", model claude-sonnet-5-6, effort high).
Persona: <PERSONA>. SHA được kiểm: <sha>. Phạm vi: <Pha n / Gói X>. Ngày của ảnh dữ liệu: <YYYY-MM-DD>.
Mục tiêu: tìm lỗi có thể tái hiện. Bạn không sửa lỗi.

OWNS (chỉ ghi vào đây)
- .tmp/qa-<lane>/  (du-lieu/, anh/, script/, may.log, ket-qua.json, bao-cao.md)
- Cổng <CỔNG> (lane C: ca tắt máy chủ dùng thêm .tmp/qa-tat/)

MUST NOT TOUCH
- du-lieu/ của kho (không đọc, không ghi), js/, css/, tools/, engine/, docs/, data/, content/, index.html
- .tmp/qa-goi/ và .tmp/qa-bo/ (chỉ đọc), .tmp/qa-* của lane khác, .tmp/nghien-cuu-*
- Không git commit/push; không chạy npm run check, content.mjs clean, yt-dlp; không gọi mạng thật;
  không tạo subagent (kể cả native hay Antigravity); không tắt tiến trình không do bạn mở.

READ FIRST
- AGENTS.md
- docs/ke-hoach-kiem-thu-hoc-tu-vung.md: mục 1, 3.4, 3.6–3.8, <MỤC CA>, 6.1
- docs/dac-ta-nang-cap-hoc-tu-vung.md mục <…>; docs/dac-ta-tu-dien-va-them-tu.md mục <…>
- tools/tests/e2e_chung.py, .tmp/qa-bo/may.py
- Danh sách đáng ngờ của lane: .tmp/qa-0/dang-ngo-<lane>.md

DO
1. Chép ảnh dữ liệu của persona từ .tmp/qa-bo/anh/ vào .tmp/qa-<lane>/du-lieu; mở máy bằng may.py ở cổng của bạn,
   --goc là bản giải nén đúng với ảnh (mục 1.3).
2. Lái Edge/Chromium thật bằng Playwright của engine/.venv, luôn args=CO_TRINH_DUYET, chặn mọi host ngoài 127.0.0.1.
   Không dùng jsdom hay DOM giả.
3. Đi từng mã ca. Đúng/sai dựa vào đặc tả và chữ ứng dụng hứa với người học, KHÔNG lấy mã đang chạy làm chuẩn.
   Không nguồn nào nói tới thì ghi De-xuat hoặc P2 "gây bối rối", không ghi P1.
4. Đổi persona: tắt máy của bạn, xoá du-lieu, chép lại ảnh, mở lại.
5. Kiểm từng mục đáng ngờ được giao: lỗi thật, báo động giả, hay do máy thử.
6. Việc riêng của lane: <VIỆC RIÊNG>.
7. Xong thì tắt máy chủ của bạn.

BA TRẠNG THÁI KẾT QUẢ DUY NHẤT cho mỗi mã ca:
- "Đạt"                  (đã chạy đủ bước, có bằng chứng)
- "Lỗi <mã lỗi>"
- "Chưa chạy (<lý do>)"  (gồm "ngoài phạm vi", "chờ <pha>", "cần người", "chỉ đọc mã")
Không có "đạt một phần", "có lẽ đạt", "đạt theo đọc mã".

CHUẨN BẰNG CHỨNG
- Mỗi lỗi trong ket-qua.json: { ma: "<lane>-nn", muc: "P0|P1|P2|P3|De-xuat", persona, kich_ban, anh_du_lieu,
  buoc: [bước đánh số, người khác làm lại được từ ảnh sạch], mong_doi, nguon_mong_doi, thuc_te,
  bang_chung: ["anh/….png", đoạn JSON/console], cho_trong_ma: "tệp:dòng" hoặc "",
  chan_doan: "tách riêng khỏi bước tái hiện" }
- Ảnh chụp đúng khoảnh khắc sai; lỗi dữ liệu kèm JSON trước và sau.
- Không dán khoá, không dán nhật ký dài.

DONE MEANS
- Mọi mã ca của <PERSONA> có đúng một trong ba trạng thái.
- ket-qua.json đọc được; bao-cao.md gồm: bảng ca, bảng lỗi (nặng trước), phần "Chưa chạy", phần "Chưa chắc"
  (điều bạn phải đoán: ghi ra, không tự quyết thay người học).
- Không tệp nào ngoài OWNS bị đổi; máy chủ của bạn đã tắt.
Trả lời ngắn: số Đạt/Lỗi/Chưa chạy, số lỗi theo mức, 3 lỗi nặng nhất, đường dẫn báo cáo.
```

### 5.7. Mẫu brief Sóng 2 (`claude-opus-5-6`, `effort: "high"`)

```text
Bạn là người kiểm chứng độc lập của đợt QA từ vựng và từ điển Nhịp.
Bạn là subagent Claude (providerInstanceId "claudeAgent", model claude-opus-5-6, effort high).
SHA: <sha>. Phạm vi: <…>. Bốn lane Sóng 1: A (V1+V2), B (V3+V4), C (V5+V6), D (V7+V8).
Bạn KHÔNG nhận chẩn đoán: đừng đọc trường chan_doan, cho_trong_ma hay bao-cao.md của lane.

OWNS
- .tmp/qa-opus/ (du-lieu/, anh/, script/, phan-quyet.json, phan-quyet.md); cổng 5321

MUST NOT TOUCH
- du-lieu/ của kho, mã, docs/, data/, .tmp/qa-goi/, .tmp/qa-bo/, .tmp/qa-{a,b,c,d}/ (chỉ đọc), .tmp/nghien-cuu-*
- Không sửa lỗi, không commit/push, không gọi mạng thật, không tạo subagent (kể cả native hay Antigravity).

READ FIRST
- AGENTS.md
- .tmp/qa-0/can-tai-hien.json (trưởng nhóm lọc sẵn: ma, muc, persona, anh_du_lieu, buoc, mong_doi, nguon_mong_doi)
- .tmp/qa-0/can-boc-mau.json (mã ca các lane ghi "Đạt", kèm lane)
- docs/ke-hoach-kiem-thu-hoc-tu-vung.md: mục 1, 4 (ca được bốc), 6
- Đặc tả ở các mục mà nguon_mong_doi trỏ tới
- docs/thu-nghiem/2026-12-29-qa/{B-persona,C-hoc-tu-moi,ket-qua-sua}.md

DO
1. Tái hiện mọi P0, P1 và >= 1/3 số P2, mỗi lỗi 3 lần, mỗi lần từ ảnh dữ liệu sạch, bằng script của chính bạn.
2. Phán: "xac-nhan", "khong-tai-hien" hoặc "khac-mo-ta", kèm n/3 và bằng chứng mới của bạn. Được hạ hoặc nâng mức,
   phải nêu lý do.
3. Tự hỏi mong đợi có đúng đặc tả không; sai thì ghi "không phải lỗi" kèm trích mục.
4. Bốc mẫu: chạy lại ít nhất 5 ca "Đạt" của mỗi lane, ưu tiên P0. Lệch thì ghi lỗi mới và bốc thêm 5 ca ở lane đó.
5. Tấn công cạnh quanh các ca P0: dữ liệu biên, bấm dồn, hai cửa sổ, tắt máy chủ giữa thao tác.
6. Khử trùng: gộp lỗi cùng gốc, giữ mã cũ trong danh sách gop_tu.
7. Chạy bảng hồi quy (mục 6.4), mỗi mã một trong: "Đã hết", "Còn", "Tái phát", "Chưa chạy (lý do)"; lỗi phát hiện
   thêm ghi "Mới". Màn cũ đã bị thay thì kiểm hành vi tương đương ở giao diện mới.
8. Kiểm bốn quyết định A, A, A, A (mục 6.2).
9. Phán quyết cổng: "QUA" hoặc "KHÔNG QUA" theo từng tiêu chí mục 6.2.

BA TRẠNG THÁI cho mỗi ca phải chạy: "Đạt" · "Lỗi <mã>" · "Chưa chạy (<lý do>)".

DONE MEANS
- Mọi P0, P1 có phán quyết kèm n/3; mẫu P2 và mẫu "Đạt" ghi rõ đã lấy mã nào.
- Đủ 34 dòng hồi quy; bảng cổng điền đủ; phần "Chưa chắc" tách riêng.
- Máy chủ cổng 5321 đã tắt; không tệp ngoài OWNS bị đổi.
Trả lời ngắn: QUA/KHÔNG QUA, P0/P1 xác nhận, hồi quy còn hoặc tái phát, đường dẫn phan-quyet.md.
```

### 5.8. Dọn dẹp

- Tắt mọi máy chủ QA do đợt này mở (cổng 5310–5322).
- Viết `docs/thu-nghiem/<ngày>-qa-tu-vung/`: `README.md` (SHA, môi trường, kịch bản), `ket-qua.md` (kết luận cổng, bảng lỗi, hồi quy, ma trận truy xuất, phần chưa chạy), `tu-thu-tren-may.md`; chép `sinh-anh.mjs`, `lau-2.13.0.json` và `tag-2.13.0.json` để dùng lại.
- Sau khi người học đã xem báo cáo: **chỉ xoá `.tmp/qa-*`**. Không dùng `clean` (mục 1.2). Ảnh bằng chứng mặc định không đưa vào kho; muốn giữ ảnh P0/P1 thì hỏi người học.
- `git status --porcelain` chỉ còn thư mục báo cáo mới. Không commit, không push khi chưa được yêu cầu.

---

## 6. Mức lỗi, cổng phát hành, truy xuất và hồi quy

### 6.1. Thang P0–P3

Giữ thang của đợt 16/12 và 23/12, thêm `Đề xuất` cho tính năng còn thiếu.

| Mức | Nghĩa | Ví dụ ở mảng Từ vựng & Từ điển |
| --- | --- | --- |
| **P0** | Mất hoặc hỏng dữ liệu, lộ khoá, mở lỗ an toàn, vi phạm giấy phép, không mở được, không học tiếp được, lõi ngoại tuyến không chạy, làm sai hoặc mất bài Thi thật | Khôi phục `lau-2.13.0` đổi `due`/`stability`; lượt tầng 2 ghi đè `item.srs`; "Đã biết" mất sau tải lại; khoá MW xuất hiện trong sao lưu hay phản hồi; thẻ 30 nghĩa bị cắt khi sửa; bỏ lưu xoá thẻ đã có lịch; ghi vào `du-lieu/` ngoài ý muốn |
| **P1** | Tính năng chính hỏng hoặc sai kết quả; vi phạm quyết định đã chốt | `address` (v) không lưu được vì đã có (n); 41 thẻ trễ vẫn nạp thẻ mới; ô tra hoặc phím nghe chạy trong Thi thật; thẻ ngược lộ đáp án; chữ MW ghi xuống đĩa; bản Việt treo làm hỏng cả lượt tra; `file://` phát yêu cầu mạng; `Enter` khi đang gõ Telex nộp bài; nhiễu khác dạng làm lộ đáp án |
| **P2** | Gây bối rối, phải thử nhiều lần, có cách vòng | Không nói vì sao thẻ mới bị dừng; tiêu điểm rơi về `<body>` sau khi đóng ô tra; ngăn kéo che nút ở 375 px nhưng cuộn được; thiếu nghĩa Việt mà không nói; số đếm lệch giữa các màn; bố cục nhảy khi chờ lõi |
| **P3** | Đánh bóng | Chữ rớt dòng, khoảng cách lệch, chuyển động đóng chậm hơn mở, linh vật che phụ đề trống |

Phân vân giữa hai mức thì lấy mức nặng hơn và ghi lý do.

### 6.2. Cổng phát hành (Exit Gate)

| # | Tiêu chí | Đạt khi |
| ---: | --- | --- |
| 1 | P0 | **0** còn mở |
| 2 | P1 | **0** còn mở. P1 "chưa xác nhận" (`0/3`) phải được trưởng nhóm mở bằng chứng và giải thích, hoặc người học chấp nhận bằng văn bản |
| 3 | Tái hiện | 100% P0/P1 và ≥ 1/3 P2 có kết quả `n/3` |
| 4 | Test tự động | `npm run check` đạt; 15 mục ở ĐT-NC 6.1 và nhóm từ điển của phạm vi đang phát hành đều có và xanh; 8 ca bắt buộc (nếu có gói từ điển); 4 test cũ, hai test ở mục 8.4 và các test dễ trượt ở mục 3.2 d) của phạm vi đang phát hành đã sửa, không xoá; số bỏ qua không tăng so với mốc Sóng 0 mà không giải thích |
| 5 | Quét UI | `ui-smoke.py --file-mode` `ok: true` ở 1366, 1920, 911×512, 375 px, sáng và tối; quét nút không còn mục đáng ngờ chưa phân loại |
| 6 | Kịch bản | Mọi mã ca trong phạm vi có một trong ba trạng thái; mỗi "Chưa chạy" có lý do và nằm trong danh sách thử tay, hoặc được người học chấp nhận |
| 7 | P2/P3 | Từng P2 có quyết định ghi tên: sửa trước khi gộp, hoãn (kèm chỗ theo dõi), hay giữ nguyên (kèm lý do). P3 gom một danh sách. P2 của luồng lưu từ, ôn thẻ, khôi phục mặc định phải sửa |
| 8 | Hồi quy | Không mã `B-`/`C-` nào "Tái phát" ở mức P0/P1 |
| 9 | Thử tay | Mục 7 đã chạy, hoặc người học ký chấp nhận phần chưa chạy |
| 10 | Người học | Đã dùng thử và đồng ý gộp |

**Bốn quyết định `A, A, A, A` không được phá** (ĐT-TĐ mục 8):

| QĐ | Phải thấy | Vi phạm (P1 trở lên) |
| --- | --- | --- |
| 1. MW chỉ xem | Chỉ gọi khi bấm thẻ MW; chỉ RAM (âm thanh ≤ 60 s, ≤ 10 tệp); nút chỉ "Thêm từ này"; không đặt cạnh Wiktionary | Chữ MW trong thẻ, `dict_cache`, sao lưu, log, fixture; gọi trước hoặc chạy lô |
| 2. Ví dụ báo chí | Dán câu + link cho mọi báo; tự động chỉ GOV.UK, ghi "Văn bản chính phủ Anh" và OGL v3.0 | Tải trang báo; gọi GOV.UK là "báo"; thêm Guardian hay nguồn khác |
| 3. `fillMode: 'vi'` | Ưu tiên nghĩa Việt; thiếu thì nghĩa Anh, `meaningLang: 'en'`, che `____` ở thẻ ngược và điền chỗ trống | Tự dịch; lộ đáp án; mặc định thành `'en'` |
| 4. Lô `v7-4` | 50 từ, PR riêng, chấm mù, không đổi mã | Trộn vào PR tính năng; mở rộng quá 50 khi chưa chấm |

### 6.3. Ma trận truy xuất

Tên tệp test bỏ đuôi `.test.mjs`. Ca chỉ kiểm được bằng tay ghi `TT-n` (mục 7). Người tổng hợp kết quả điền cột cuối.

| HM | Hạng mục đặc tả | Pha/Gói | Test tự động | Tầng 2 / thủ công | Mã ca persona | Kết quả |
| --- | --- | --- | --- | --- | --- | --- |
| NC-01 | ĐT-NC 3.1 giữ `SCHEMA = 4` | Pha 1 | `tu-vung-luu-tru` | so `.dau.json` | KT-V1-01, KT-V4-01, KT-V4-04 | |
| NC-02 | 3.2 trường mới, giới hạn `contexts` | Pha 1 | `tu-vung-luu-tru`, `tu-dien-du-lieu` | — | KT-V2-13, KT-V4-34, KT-V5-05, KT-V7-32, KT-V8-06 | |
| NC-03 | 3.3 ba lịch riêng | Pha 3 | `ba-tang` | — | KT-V2-15, KT-V2-18, KT-V2-21 | |
| NC-04 | 3.4 `knownWords` | Pha 1 | `server`, `tu-vung-luu-tru` | tải lại trang | KT-V1-27, KT-V4-03, KT-V4-06, KT-V4-26, KT-V8-01, KT-V8-02, KT-V4-35 | |
| NC-05 | 3.5 nhật ký `ms`, `m`, `late` | Pha 1, Pha 4 | `tu-vung-hang-doi`, `nhip-thi` | — | KT-V2-42, KT-V2-43, KT-V3-13 | |
| NC-06 | 3.6 cài đặt `vocabUpgrade` | Pha 1–4 | `tu-vung-luu-tru` | quét nút Cài đặt | KT-V1-01, KT-V2-05, KT-V3-09, KT-V4-05, KT-V5-17 | |
| NC-07 | 3.7 dữ liệu sạch, từ có dấu, `brit-am` | Pha 1, Pha 3 | `tu-vung-du-lieu`, `o-go` | TT-9 | KT-V2-29, KT-V4-07…11, KT-V4-29, KT-V8-22, KT-V8-25 | |
| NC-08 | 4.1.1 đồng tự | Pha 1 | `tu-vung-dong-tu`, `vocab-packs` | — | KT-V4-12…18, KT-V6-13 | |
| NC-09 | 4.1.2 ô tra tại chỗ | Pha 1 | `o-tra` | script trạng thái; TT-4 | KT-V1-21…29, KT-V3-01, KT-V3-02, KT-V6-01…05, KT-V8-16, KT-V8-17, KT-V2-14 | |
| NC-10 | 4.1.3 Làm quen | Pha 1 | `tu-vung-lam-quen` | `features-e2e` | KT-V1-14…20, KT-V3-05 | |
| NC-11 | 4.1.4 hàng đợi, hai giỏ, nghỉ, Ngày nhẹ | Pha 1 | `tu-vung-hang-doi` | — | KT-V2-06, KT-V3-08…15, KT-V3-17, KT-V3-18, KT-V4-22, KT-V4-23, KT-V8-15, KT-V3-06, KT-V4-31, KT-V8-18, KT-V8-19 | |
| NC-12 | 4.1.5 Phòng khám | Pha 1 | `tu-vung-kham` | `ui-smoke` `#/kham-tu` | KT-V4-19…21 | |
| NC-13 | 4.1.6 ôn lọc, Từ khó, Cho nghỉ, hoàn tác | Pha 1 | `tu-vung-kham` | quét nút | KT-V4-24, KT-V4-25, KT-V6-07, KT-V6-11 | |
| NC-14 | 4.2.1 thăm dò | Pha 2 | `ban-do-tu` | — | KT-V1-02…06, KT-V5-03 | |
| NC-15 | 4.2.2 bản đồ phủ, Học 5 từ | Pha 2 | `ban-do-tu` | `ui-smoke` `#/vocab` | KT-V1-07…13, KT-V4-33, KT-V8-20 | |
| NC-16 | 4.2.3 khay vớt từ | Pha 2 | `vot-tu` | — | KT-V2-08…13 | |
| NC-17 | 4.3.1 mở và đóng tầng | Pha 3 | `ba-tang` | — | KT-V2-16…21, KT-V7-12, KT-V4-32 | |
| NC-18 | 4.3.2 nhiễu, "hai đáp án đúng", phím | Pha 3 | `nhieu-cung-loai` | TT-6 | KT-V2-22…27, KT-V6-08 | |
| NC-19 | 4.3.3 ô gõ, Teach Me | Pha 3 | `o-go` | TT-1 | KT-V2-28…34, KT-V6-14, KT-V3-07 | |
| NC-20 | 4.3.4 quay lại dễ hơn | Pha 3 | `ba-tang` | — | KT-V2-35 | |
| NC-21 | 4.4.1 ngân sách ngày thi, tốc độ | Pha 4 | `nhip-thi` | 5 biến thể ảnh | KT-V2-01…07, KT-V2-43 | |
| NC-22 | 4.4.2 phím nghe | Pha 4 | chưa có tệp trong ĐT-NC 6.1; `[ĐỀ XUẤT]` thêm vào `doc-theo-cum` hoặc tệp riêng | script bàn phím | KT-V2-36…38, KT-V6-09 | |
| NC-23 | 4.4.2 đọc theo cụm, `1T`, % hiểu | Pha 4 | `doc-theo-cum` | — | KT-V2-39…41 | |
| NC-24 | 5.4 giao diện, chuyển động, token | Pha 1–4 | `ui-polish` | `ui-smoke`, ảnh; TT-8 | KT-V6-17, KT-V6-20…23, KT-V1-31, KT-V3-04, KT-V3-16 | |
| NC-25 | 5.5 tiếp cận | Pha 1–4 | — | quét nút; TT-2 | KT-V3-03, KT-V6-10, KT-V6-16, KT-V6-18, KT-V6-19 | |
| NC-26 | 6.2 mười kịch bản biên | Pha 1 | rải ở trên | script trạng thái | KT-V6-14, KT-V6-23, KT-V4-12, KT-V4-01, KT-V5-01, KT-V4-03, KT-V5-16, KT-V8-16, KT-V3-18, KT-V8-17 | |
| TD-01 | ĐT-TĐ 2.2 `planFill`, một chạm | Gói B | `tu-dien-dien`, `dict-app` | — | KT-V1-22, KT-V1-25, KT-V6-15, KT-V7-01…05, KT-V4-30 | |
| TD-02 | 2.3 `fillMode` | Gói B | `tu-dien-dien`, `tu-dien-du-lieu` | — | KT-V1-23, KT-V7-06…09 | |
| TD-03 | 2.4 luật IPA | Gói A | `tu-dien-may-chu` | — | KT-V4-14, KT-V5-06…08, KT-V7-25 | |
| TD-04 | 2.5 MW và proxy | Gói A, B | `tu-dien-mw` | TT-3, TT-5 | KT-V7-36…42, KT-V8-07, KT-V8-09 | |
| TD-05 | 3.1 dán câu và link | Gói B | `tu-dien-du-lieu` | chạy cả `file://` | KT-V5-02, KT-V7-30…32 | |
| TD-06 | 3.2 GOV.UK | Gói A | `tu-dien-govuk` | — | KT-V7-33…35 | |
| TD-07 | 3.4–3.6 lọc và tách câu | Gói A | `tu-dien-tach-cau`, `tu-dien-xep-hang` | — | KT-V7-27…29 | |
| TD-08 | 4.1–4.3 ba tầng, 8 lỗi, trọng số | Gói A | `tu-dien-bo-doc`, `tu-dien-xep-hang` | — | KT-V7-13…20, KT-V7-22…25 | |
| TD-09 | 4.4 `PARSER_VERSION` | Gói A | `tu-dien-may-chu` | — | KT-V5-10, KT-V7-21 | |
| TD-10 | 4.5 nguồn cấm | Gói A | `package` | soát diff, NOTICE | KT-V8-21, KT-V8-23, KT-V8-24 | |
| TD-11 | 4.6 bỏ Datamuse, ngày hạn | Gói A | `datamuse-key` | tìm ngày cũ | KT-V5-14, KT-V5-15 | |
| TD-12 | 5.1 ngân sách | Gói A, B | `tu-dien-xep-hang`, `tu-dien-may-chu` | — | KT-V5-11…13, KT-V7-25, KT-V8-13 | |
| TD-13 | 5.3–5.4 bố cục, trạng thái biên | Gói B | `tu-dien-dien` | script trạng thái, ảnh | KT-V3-01, KT-V5-01, KT-V5-04, KT-V5-09, KT-V5-18, KT-V1-30 | |
| TD-14 | 5.5–5.6 phím, tiếp cận | Gói B | `o-tra` | TT-1, TT-2 | KT-V6-01…06, KT-V6-12, KT-V6-16, KT-V6-18 | |
| TD-15 | 6.1–6.2 mạng, CSP, khoá | Gói A | `tu-dien-mw`, `security` | tìm `QA-GIA-` | KT-V8-07…12 | |
| TD-16 | 6.3–6.4 dữ liệu, che đáp án | Gói A, B | `tu-dien-du-lieu` | so `.dau.json` | KT-V7-10, KT-V7-11, KT-V7-26, KT-V8-03…06, KT-V4-02, KT-V4-27, KT-V4-28 | |
| TD-17 | 7.2 chuyển tiếp `merged` | Gói A, B | `server`, `dict-app` | — | KT-V8-14 | |
| LO-01 | ĐT-NC 7, lô `v7-4` | `v7-4` | `learner-dict` | chấm mù; TT-6 | KT-V8-26…29 | |

### 6.4. Bảng hồi quy `B-01..B-15`, `C-01..C-19`

"Trước đợt" lấy từ [ket-qua-sua.md](thu-nghiem/2026-12-29-qa/ket-qua-sua.md): mọi P0/P1 đã sửa kèm test; mã không được liệt kê ở đó coi là đã sửa. "Mã ca" là mọi ca ở mục 4 có ghi mã đó ở cột Hồi quy. Sóng 2 điền "Lần này": `Đã hết` · `Còn` (chưa từng sửa, vẫn thấy) · `Tái phát` (đã sửa, lại thấy) · `Chưa chạy (lý do)`. Lỗi không có trong bảng ghi `Mới`.

| Mã | Mức | Tóm tắt | Trước đợt | Mã ca | Test có sẵn (`tools/tests/`) | Lần này |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | P1 | CSV Windows-1258 thành chữ hỏng | Đã sửa | KT-V4-29 | `kiem-thu-sau.test.mjs:29`, `kiem-thu-sau-giao-dien.test.mjs:214` | |
| B-02 | P1 | Linh vật và nút `Aa` che Quên/Nhớ ở 375 px | Đã sửa | KT-V3-03 | `kiem-thu-sau-giao-dien.test.mjs:164` | |
| B-03 | P1 | Mất mạng hiện lời lỗi bảo chạy lệnh dev | Đã sửa | KT-V1-29, KT-V1-30, KT-V5-01, KT-V5-02, KT-V5-04 | — | |
| B-04 | P2 | `+ Thẻ` trên câu `___` để trống Ví dụ, không giải thích | Đã sửa | KT-V1-23 | `kiem-thu-sau-giao-dien.test.mjs:226` | |
| B-05 | P2 | Tiêu điểm rơi về `<body>` sau khi chấm | Đã sửa | KT-V6-10 | `kiem-thu-sau-giao-dien.test.mjs:49` | |
| B-06 | P2 | Thẻ Quên hiện "100%", gặp lại y hệt | Đã sửa | KT-V2-35 | `kiem-thu-sau-giao-dien.test.mjs:119` | |
| B-07 | P2 | 12 toast xếp chồng che `#/review` | Đã sửa | KT-V3-16 | `kiem-thu-sau-giao-dien.test.mjs:151` | |
| B-08 | P2 | Không báo số thẻ mới đang chờ | Đã sửa | KT-V1-18, KT-V3-17 | `kiem-thu-sau-giao-dien.test.mjs:134` | |
| B-09 | P2 | Lộ đường dẫn `tai-lieu/visual-toeic/`, chữ `Stage` | Đã sửa | KT-V1-31 | `kiem-thu-sau-giao-dien.test.mjs:470` | |
| B-10 | P2 | Tải lại giữa lượt mất "Ôn tiếp" | Đã sửa | KT-V3-05, KT-V3-06, KT-V3-07 | `kiem-thu-sau-giao-dien.test.mjs:97` | |
| B-11 | P2 | Từ điển offline mỏng, ví dụ lộ lệch nghĩa | **Để dành** cho đợt này (Pha 1, từ điển, `v7-4`) | KT-V1-23, KT-V7-15, KT-V8-26 | — | |
| B-12 | P2 | Phím `1`/`2` chấm tức thì, không hoàn tác | Đã sửa bằng hoàn tác | KT-V1-28, KT-V6-11 | `kiem-thu-sau.test.mjs:55`, `kiem-thu-sau-giao-dien.test.mjs:62` | |
| B-13 | P2 | Hộp tra nhanh che nút "Kiểm tra" ở 375 px | **Chưa sửa** | KT-V3-01, KT-V3-02 | — | |
| B-14 | P3 | Popover MW không lưu, không tra tại chỗ | **Để dành** cho ô tra Pha 1 | KT-V1-21 | — | |
| B-15 | P3 | Mặt sau thẻ lặp đôi nút US/UK | **Chưa sửa** | KT-V3-04 | — | |
| C-01 | P1 | Tệp nhị phân `.csv`, UTF-16 thành thẻ rác | Đã sửa | KT-V4-29 | `kiem-thu-sau.test.mjs:173` | |
| C-02 | P1 | "Dùng nghĩa & VD" mở nhầm khung | Đã sửa; kiểm lại bằng luồng `planFill` | KT-V7-04 | `kiem-thu-sau-giao-dien.test.mjs:530` | |
| C-03 | P1 | Huỷ thay ví dụ mà vẫn ghi "Dịch VD" vào Ghi chú | Đã sửa; kiểm lại theo luật 4 của `planFill` | KT-V7-03 | `kiem-thu-sau-giao-dien.test.mjs:540` | |
| C-04 | P1 | Màn "Xong lượt ôn" kẹt qua nửa đêm | Đã sửa | KT-V3-18, KT-V8-15 | `kiem-thu-sau-giao-dien.test.mjs:560` | |
| C-05 | P2 | "Lưu & thêm từ khác" không xoá Từ loại | Đã sửa; kiểm `resetDraft()` | KT-V4-30 | `kiem-thu-sau-giao-dien.test.mjs:583` | |
| C-06 | P2 | Thêm nhanh ở buổi học không chặn `isComposing` | Đã sửa | KT-V6-13 | — | |
| C-07 | P2 | Bấm đúp Lưu bật hộp trùng | Đã sửa | KT-V8-16 | `kiem-thu-sau-giao-dien.test.mjs:583` | |
| C-08 | P2 | Trạng thái thẻ thêm báo sai | Đã sửa | KT-V4-31 | — | |
| C-09 | P2 | `cloze` bỏ sót dạng bất quy tắc | Đã sửa | KT-V4-32 | — | |
| C-10 | P2 | Số đếm từ vựng lệch giữa 5 màn | Đã sửa; kiểm lại với bản đồ phủ, hai giỏ | KT-V8-18, KT-V8-19 | `kiem-thu-sau.test.mjs:211` | |
| C-11 | P2 | Tóm tắt phân cách sai với `#separator:pipe` | Đã sửa | — (không có ca) | — | |
| C-12 | P2 | Tạo thẻ từ lỗi rỗng vẫn báo thành công | Đã sửa | — (không có ca) | `kiem-thu-sau-giao-dien.test.mjs:600` | |
| C-13 | P2 | `<script>` trong CSV còn chữ mã trong ví dụ | Đã sửa | KT-V8-05 | `kiem-thu-sau.test.mjs:185` | |
| C-14 | P2 | Không cắt 120 ký tự; `time: slot - …` tách sai | **Sửa một phần** (tách ở `:` giữ nguyên có chủ ý) | KT-V6-23 | `kiem-thu-sau.test.mjs:195` | |
| C-15 | P2 | `.grades` che nút ở 911×512 | Đã sửa | KT-V6-22 | — | |
| C-16 | P3 | Ngoặc kép không đóng nuốt dòng | Đã sửa | — (không có ca) | `kiem-thu-sau.test.mjs:195` | |
| C-17 | P3 | Tab nhập nhiều từ thiếu `aria-controls` | Đã sửa | KT-V6-19 | — | |
| C-18 | P3 | Hai toast trái nhau khi máy chủ tắt | **Giữ nguyên có chủ ý** | KT-V5-16 | — | |
| C-19 | P3 | Linh vật che nút thẻ ở 1920×1080 | Đã sửa | — (không có ca) | — | |

(`B-16`, `B-17` nằm ngoài phạm vi: lỗi trình bày P3 và lỗi do chưa build.)

Bốn mã không có ca persona nào: **C-11, C-12, C-16, C-19**. Sóng 2 vẫn phải điền: C-12 và C-16 dựa vào test có sẵn; C-11 và C-19 không có test tự động nên kiểm tay theo bước trong [C-hoc-tu-moi](thu-nghiem/2026-12-29-qa/C-hoc-tu-moi.md).

---

## 7. Kiểm thử tay bắt buộc trên máy thật

Người học chạy, hoặc ghi *Chưa chạy (lý do)*. **Sao lưu trước**; nên chạy trên thư mục dữ liệu thử (`node tools/server.mjs --port 5190 --data <thư mục thử>`).

| Mã | Việc | Vì sao giả lập không thay được | Đạt khi |
| --- | --- | --- | --- |
| TT-1 | Bộ gõ Telex: Unikey, EVKey, bộ gõ Windows. Gõ `address`, `resume`, `toefl` ở ô gõ tầng 3, ô tra, thêm nhanh; bấm `Enter` lúc đang gõ dở | Playwright chỉ phát `keydown` với `isComposing` giả; Unikey/EVKey chèn phím kiểu khác IME hệ thống, không phát sự kiện composition | Nhắc tắt bộ gõ, không mất lượt; `Enter` chốt chữ không nộp; chữ không bị nhân đôi |
| TT-2 | NVDA thật trên Windows: ô tra, Làm quen, ôn tầng 2/3, thăm dò, bản đồ | Cây trợ năng không cho biết NVDA đọc gì, theo thứ tự nào, chế độ duyệt có nuốt phím một chữ không | Đọc được từ, nghĩa, kết quả chấm, chỗ lệch; `lang="en"` đổi giọng; phím tắt không bị mất |
| TT-3 | Safari thật trên macOS (chạy Nhịp trên chính máy Mac): phát `/api/mw/audio`, bôi đen, phím ⌘, `file://` | Chromium không gửi `Range` như Safari; WebKit của Playwright không phải Safari | Âm thanh phát, tua được; `206` đúng; MW chỉ bị gọi một lần mỗi lượt |
| TT-4 | Điện thoại cảm ứng thật, 375 px: chạm giữ bôi đen, ngăn kéo đáy, bàn phím ảo che ô nhập | Giả lập không có tay cầm chọn chữ, menu chạm giữ của hệ điều hành, bàn phím ảo đổi chiều cao khung nhìn | Nút "Tra" không bị menu hệ thống che; ô nhập hiện trên bàn phím; không phóng to khi chạm ô (chữ 16 px) |
| TT-5 | Khoá MW thật do **người học tự đặt** ở `<thư mục thử>/.mw-key` (hoặc `.mw-key.txt`), đúng thư mục truyền cho `--data`, vì máy chủ thử không đọc `du-lieu/`; tra vài từ, nghe, thử khoá sai | Fixture tự bịa theo cấu trúc, chưa đối chiếu phản hồi thật. Agent không đọc, không đăng ký, không tạo khoá | Thẻ MW hiện đúng; không có chữ MW hay khoá trong tệp sao lưu. Không lưu ảnh chụp chữ MW, không dùng MW để chấm Wiktionary |
| TT-6 | Soát tay **100 câu nhiễu Tầng 2**; đọc **10 từ ngẫu nhiên** của lô 50 `v7-4` | Máy chỉ kiểm được loại và dạng từ, không biết nhiễu có hợp nghĩa câu hay nghĩa Việt có tự nhiên | ≤ 3 câu tranh cãi; 10 từ không lỗi nghĩa, câu, cụm |
| TT-7 | Mất mạng thật, chuyển Wi-Fi, mạng có trang đăng nhập (nếu có) | Chặn route khác với DNS treo, TCP không trả lời, chuyển mạng giữa lượt tải | Hiện phần lấy được, không lỗi đỏ, không đệm lượt thiếu; thêm từ vẫn lưu |
| TT-8 | In giấy hoặc xem trước in (`Ctrl+P`) ở Ôn, Từ vựng, bài học có gạch chân | `ui-smoke` không kiểm bản in | Ẩn lớp nổi; gạch chân và chỗ lệch còn phân biệt được khi in đen trắng |
| TT-9 | Nếu có: soát **18 cặp chính tả Whisper đã loại** (mục 1.4 bản thiết kế Pha 3: `tonne`/`tonnes`, `gage`/`gaged`/`gages`/`gaging`, `groyne(s)`, `philtre(s)`, `pummelled`, `snowploughs`, `tranquilly`, `bevvy`/`bevvies`, `mhm`, `mmm`; khoá hỏng `flyer / flier`). Trong cả hai vế đều là từ gốc TSL/BSL chỉ có **1** cặp giao (`tonne → ton`), đã loại | Cần người hiểu nghĩa để biết hai từ có phải cùng một từ Anh–Mỹ không | Cặp khác nghĩa bị loại khỏi `brit-am.js` |

**Điện thoại và `127.0.0.1`:** máy chủ chỉ nghe `127.0.0.1` và **không được nới**. Android: nối cáp, `adb reverse tcp:5190 tcp:5190` (cần bật gỡ lỗi USB), mở `http://127.0.0.1:5190` trên điện thoại (cùng cổng với máy chủ thử ở trên). **iPhone thật không có đường tương đương**: dùng Safari trên Simulator của máy Mac (không phải cảm ứng thật) và ghi phần iPhone là *Chưa chạy (không nới 127.0.0.1)*.

---

## 8. Điểm cần chốt trước khi viết mã và bẫy kỹ thuật

### 8.1. Từ luồng học (V1–V4): 11 điểm

| # | Chưa rõ trong đặc tả | Giả định dùng trong ca | Ca bị ảnh hưởng |
| ---: | --- | --- | --- |
| 1 | `résumé` và `resume` cùng loại từ có trùng không? ĐT-NC §4.1.1 luật 1 so bằng `U.fold`, bỏ dấu (`js/domain/vocab.js:132`), nên không thêm được `résumé` khi đã có `resume` (n.), trong khi `knownWords` giữ dấu. | Chưa viết ca đạt/trượt; cần chốt. Đề xuất: hai mục riêng trong lõi thì là hai từ. | KT-V4-07, KT-V4-12 |
| 2 | Màn Làm quen có tính là "mục khác" không? | Có. Lượt chỉ toàn từ mới cần ≥ 4 từ mới hỏi được. | KT-V1-15, 16 |
| 3 | `src` của **Tôi biết từ này** | `'review'` | KT-V1-19 |
| 4 | 1 từ mồi: khoảng Wilson tính trên tỉ lệ đã hiệu chỉnh hay thô; từ bấm Biết có ghi `knownWords` không | Hiệu chỉnh cả ước lượng giữa; có ghi. Chỉ kiểm `mid`, `low ≥ 0`. | KT-V1-04 |
| 5 | Một chữ có nhiều thẻ (đồng tự) hoặc thẻ ghi dạng biến đổi thì bản đồ xếp nhóm nào | Theo lemma; có thẻ nào vững thì là Vững. | KT-V1-07, 08 |
| 6 | Tồn đọng có đếm thẻ tầng, thẻ thêm không; `hold` nào "mạnh nhất" khi nhiều ràng buộc | Không đếm thẻ `suspended`/`paused`; thứ tự `hold` chưa giả định. | KT-V2-06, KT-V3-12 |
| 7 | Sai tiếp ở lượt học lại có hạ thêm nấc không | Không; `as` theo tầng của `kind`. | KT-V2-35 |
| 8 | Nhãn Nói/Viết có cần nghĩa Việt không | Cần (bảng ĐT-NC §4.3.1). | KT-V2-17 |
| 9 | Tra trong câu `___`: ghi ví dụ gì | Không ghi câu còn `___` nếu không báo (giữ luật `js/domain/notes.js:315`). | KT-V1-23 |
| 10 | `aria-hidden` không tự loại dấu `/` khỏi chữ bôi đen | Đòi hỏi kết quả; người viết mã cần thêm `user-select: none` hoặc cách tương đương. | KT-V2-39 |
| 11 | "Ôn tiếp" dựa vào `sessionStorage`, đóng tab là mất nhãn | Chấp nhận mất nhãn nếu vẫn thấy rõ số thẻ còn và nút ôn. | KT-V3-06 |

Hai điểm cần chú ý nhất:

- **`résumé` và `resume` (điểm 1).** `sameWord` so bằng `U.fold`, bỏ dấu (`js/domain/vocab.js:132`), và luật 1 của ĐT-NC 4.1.1 chỉ tách hai chữ khi khác theo cả `U.fold` lẫn `wordKey`. Cùng là danh từ thì không thêm được `résumé` khi đã có `resume`, trong khi lõi và `knownWords` coi là hai từ. **Cần người học chốt trước khi viết mã đồng tự.**
- **Dấu `/` ngắt cụm (điểm 10).** `aria-hidden` chỉ ẩn với trình đọc màn hình, không loại dấu khỏi chữ bôi đen và sao chép. Cần thêm `user-select: none` (hoặc cách tương đương) và kiểm bằng `getSelection().toString()` (KT-V2-39).

### 8.2. Từ từ điển, ngoại tuyến, an toàn (V5–V8): 8 điểm

1. **B-12** là lỗi phím `1`/`2` không chặn `justFlipped` và thiếu hoàn tác, **không phải** lỗi tiêu điểm. `js/features/review.js:473`–`:474` hiện chỉ chặn ở cú bấm vào nút `[data-grade]`; nhánh phím `:518`–`:520` chưa chặn. Phần hoàn tác nay đã có (phím `Z`, test ở `tools/tests/kiem-thu-sau-giao-dien.test.mjs:62`), nên KT-V6-11 chốt đạt/trượt theo hoàn tác; việc chặn phím chấm trong 350 ms sau lật chỉ ghi `[ĐỀ XUẤT]` (không bắt buộc, vì có thể làm mất phím người ôn nhanh và nhiều khả năng làm trượt 6 test bấm phím ngay sau lật ở `kiem-thu-sau-giao-dien.test.mjs`: B-05, B-06, B-08, B-10, B-12, C-04). Đã tách: B-05 ở KT-V6-10, B-12 ở KT-V6-11.
2. **C-18:** `ket-qua-sua.md` ghi "Giữ nguyên". KT-V5-16 chỉ đòi lời báo mất kết nối nói rõ lưu tạm, không tính toast xanh là trượt.
3. **C-02:** kỳ vọng cũ là mở đúng khung "Thêm chi tiết"; ĐT-TĐ mục 2.2 luật 4 nay cấm tự mở. KT-V7-04 theo đặc tả mới.
4. **B-03** xảy ra ở chế độ máy chủ, không phải `file://`. Đã kiểm cả hai (KT-V5-01, KT-V5-04).
5. **`brit-am.js`:** ĐT-NC mục 3.7 nằm trong việc của Pha 1, còn bảng tệp mục 5.1 ghi Pha 3. Ca kiểm xếp ở Pha 3 (KT-V8-25).
6. **12 giây và giãn 6 giây:** `onlineClients` (`tools/lib/dict-online.mjs:43`) tạo **hai máy khách riêng** cho `en` và `vi`, mỗi host giãn 6 giây độc lập, nên lượt tra đầu bản Việt không phải chờ giãn theo bản Anh. Chỉ lượt tra liền sau và bước theo `alt sp` (yêu cầu thứ hai tới cùng host) mới phải chờ giãn. Mã hiện gọi `en` rồi mới gọi `vi` (`:107`–`:108`). KT-V5-11 đo hạn 12 giây tổng; nếu trượt cần sửa thiết kế, không sửa ca.
7. **7 MB:** đặc tả không nói `10⁶` hay `1024²`; KT-V5-05 chọn hai mốc nằm ngoài vùng mơ hồ.
8. **Ngưỡng chưa có trong đặc tả** (đề xuất): dung sai +1 giây (KT-V5-11), thời gian ở 5.000 từ (KT-V8-20).

### 8.3. Từ hạ tầng: 6 điểm

1. **Phím nghe `A S D Q` chưa có tệp test** trong ĐT-NC 6.1 (NC-22). Đề xuất bổ sung test tự động ngay trong PR Pha 4.
2. **Không chạy `content.mjs clean` khi đang QA** (mục 1.2). `AGENTS.md` yêu cầu `clean` khi báo xong việc nội dung, nên báo cáo phải ghi rõ lý do hoãn.
3. **`may-gia.mjs` có giới hạn:** chưa tồn tại, chưa chạy; không đổi được chế độ mạng khi đang chạy (phải tắt rồi mở lại cùng `--data`) và không giả được đồng hồ phía máy chủ. KT-V5-09, KT-V5-10 cần mở lại với fixture khác; KT-V7-42 cần script riêng hoặc test đơn vị.
4. **Đóng gói `--no-runtime` chưa chạy thử.** Nếu gói cần mạng hoặc thiếu `tools/lib`, `content/schema` thì dùng bản chép mã đóng băng và ghi rõ trong báo cáo.
5. **iOS Simulator, WebKit:** máy hiện tại là Windows; mọi ca cần macOS phụ thuộc người học có máy Mac. WebKit của Playwright không thay được Safari.
6. **Tên tệp test từ điển và mã `BB-`** là đề xuất, đặc tả không đặt tên. Đổi được, miễn ma trận 6.3 đổi theo.

### 8.4. Phát hiện thêm khi gộp ba bản nháp

1. **Hai test cũ cần sửa ở Gói B, chưa có trong danh sách "4 test cũ phải sửa":**
   - `tools/tests/kiem-thu-sau-giao-dien.test.mjs:530` (C-02) **không xung đột trực tiếp** với luật 4: giữ khẳng định ba ô `example`, `collocations`, `note` nhìn thấy được (ĐT-TĐ 5.3: bốn nhóm trường luôn hiện), đổi bộ chọn nút "Dùng nghĩa & VD" và thêm kiểm "không `<details>` nào tự mở".
   - `:540` (C-03) là test **duy nhất phải đổi kỳ vọng**: dòng cuối đòi Ghi chú khớp `/^Dịch VD/`, trái luật 4 của `planFill` (ĐT-TĐ 2.2). Viết lại theo `planFill`, không xoá.

   Các test cũ khác dễ trượt do đổi màn hình xem mục 3.2 d).
2. **Mức của cùng một mảng lệch nhau:** phá Thi thật là P0 ở KT-V8-17 nhưng P1 ở KT-V2-14. Giữ nguyên mức ghi ở ca; khi ghi lỗi, ô tra hoặc phím nghe lọt vào Thi thật là P1, làm sai hoặc mất bài thi là P0.
3. **`mau` và `lau-2.13.0` từng được định nghĩa hai kiểu.** Mục 1.3 đã gộp: `mau` là nội dung lớp mẫu cộng dữ liệu mẫu; `lau-2.13.0` là 2.000 từ với ≥ 300 thẻ trễ, biến thể `-45tre` cho ca ngưỡng 40.
4. **`KHO-30`, `KHO-ôn`, `KHO-tầng` chưa được định nghĩa ở bản nháp.** Định nghĩa ở mục 1.3 là đề xuất; người viết `sinh-anh.mjs` chỉnh nếu một ca cần thêm.
5. **Cổng `v7-4` có hai ca P0 chỉ người làm được** (KT-V8-26, KT-V8-28). Cần người soạn và người chấm khác nhau trước khi mở cổng này.
