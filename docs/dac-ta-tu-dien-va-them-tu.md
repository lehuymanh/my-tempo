# Đặc tả làm lại Từ điển và Thêm từ vựng cho Nhịp

- **Ngày viết:** 2026-12-31. **Nền mã:** `main` ở `b157420`. Mọi `tệp:dòng` trong tài liệu này đọc từ đúng mốc đó.
- **Trạng thái:** người học đã chốt đặc tả và demo ngày 2026-12-31 (A, A, A, A, mục 8), sẵn sàng triển khai mã. Chưa sửa mã ứng dụng.
- **Nguồn chốt:** bản tư vấn kiến trúc của đợt nghiên cứu ngày 2026-12-31. Chỗ nào các báo cáo nghiên cứu trước đó nói khác thì theo bản chốt, và tài liệu này đã theo bản chốt.
- **Quan hệ với [đặc tả nâng cấp học từ vựng](dac-ta-nang-cap-hoc-tu-vung.md):** tài liệu này **chỉ bổ sung mục 3.2 (trường mới trên thẻ) và mục 4.1.2 (ô tra tại chỗ)** của đặc tả đó. Phần còn lại giữ nguyên.
- **Nhãn:** `[ĐO]` đã chạy thử hoặc đọc trang gốc · `[SUY]` suy luận · `[CHỐT THÊM]` chi tiết tài liệu này tự quyết vì bản chốt không nói tới (gom ở mục 7.5). Phần bản quyền không phải tư vấn pháp lý.

**Đọc phần nào?** Người học đọc mục 1 và mục 8. Người viết mã đọc từ mục 2 tới hết.

---

## 1. Tóm tắt cho người học, chẩn đoán và bảng Trước → Sau

### 1.1. Bạn sẽ thấy gì khác

1. **Lấy một từ bằng một chạm.** Mỗi nghĩa có nút **Lưu nghĩa này**: ghi luôn nghĩa, loại từ, câu ví dụ và phiên âm.
2. **Ít chữ hơn hẳn.** Mở ra thấy 3 nghĩa, mỗi nghĩa tối đa 1 câu ví dụ. Phần còn lại gập lại.
3. **Câu từ báo do bạn chọn.** Đọc bài nào thì dán một câu và link của bài đó. Nhịp không tự tải trang báo. Nhịp cũng tự gợi ý thêm câu từ trang chính phủ Anh (GOV.UK). Đó là văn bản chính phủ, không phải báo.
4. **Merriam-Webster chỉ để xem** (cần khoá bạn tự đăng ký). Nhịp không lưu chữ của Merriam-Webster vào sổ.
5. **Nghĩa tiếng Việt vẫn chưa đủ cho mọi từ.** Nhiều từ TOEIC chỉ có nghĩa Việt ở nguồn "chưa khớp nghĩa": Nhịp hiện riêng một nhóm, bạn bấm chọn. Nếu không chọn, thẻ lấy nghĩa tiếng Anh.

### 1.2. Bảng Trước → Sau

| Chỉ số | Trước (`main` `b157420`) | Sau |
| --- | ---: | ---: |
| Số khối xếp chồng trong khung kết quả (`.dict-entry`) | 11 khối | 4 tầng |
| Số khối khi tra trong hộp **Thêm mới** | 17 khối | 5 khối |
| Hộp **Sửa từ** (lặp nút Merriam-Webster và dải liên kết 2 lần) | hơn 22 khối | 1 khung thống nhất |
| Số nghĩa đổ ra cùng lúc khi tra mạng | 31–33 | 3 |
| Số cụm từ đổ ra cùng lúc | 18 | 5 (gập sẵn) |
| Số câu ví dụ khi tra | 11 | ≤ 4 (mở hết ≤ 8); thẻ ôn đúng 1 |
| Số cú bấm để lưu một từ | 4–8 | 1–2 |

Cách đếm cú bấm: tính từ lúc kết quả đã hiện. Nếu chưa bật "tra trực tuyến mỗi lần" thì thêm 1 bấm để tra mạng. Từ chỉ có nghĩa OEWN thì phải tự chọn nghĩa trước (mục 2.2), nên là 2 bấm.

### 1.3. Tám lỗi bộ đọc từ điển (`tools/lib/dict.mjs`)

| # | Lỗi | Vị trí | Hậu quả thấy được |
| ---: | --- | --- | --- |
| 1 | Không hiểu cú pháp mới của vi.wiktionary (`=={{langname\|en}}==`, `==={{section\|n}}===`) | `:192`, `:213`–`:216` | `issue` ra 0 nghĩa dù trang có 10 nghĩa |
| 2 | Xoá nhãn chuyên ngành, từ hiếm | `:18` | Nghĩa hiếm, nghĩa quân sự đứng ngang nghĩa thường |
| 3 | Cắt 3 nghĩa đầu rồi cắt còn 2 | `:218`, `:338` | `charge` mất "tính phí", `account` mất "tài khoản" |
| 4 | Đếm lại từ đầu ở mỗi tiêu đề con, không khử trùng | `:214`, `:216` | `post` ra 20 nghĩa; `tender` lặp "Bỏ thầu" |
| 5 | Không dọn rác từ bộ từ điển cũ FVDP | `:219` | Ngoặc kép đôi `((…))`, dòng thành ngữ lạc |
| 6 | Trang chỉ trỏ cách viết khác (`alt sp`) thì bỏ cuộc | `:39`, `:138` | `résumé` ra 0 nghĩa |
| 7 | Hai danh sách Anh, Việt nối đuôi nhau, không ghép cặp | `:334`–`:340` | Nghĩa Việt thứ nhất không ứng với nghĩa Anh thứ nhất |
| **8** | **Bộ đọc tiếng Anh bỏ nghĩa con `##` và chỉ lấy 4 nghĩa đầu** | `:40`, `:134`, `:141` | `address` chỉ còn 4 nghĩa động từ, **cả 4 đều là nghĩa cổ** `[ĐO]` |

Về lỗi 6 `[ĐO]`: trang `vi.wiktionary` của `résumé` chỉ có mục tiếng Pháp, nên không góp nghĩa là đúng. Nghĩa mất ở bộ đọc **tiếng Anh**: trang Wiktionary tiếng Anh chỉ có một dòng nghĩa `{{alt sp|en|resume#Etymology_2|…}}`, quy tắc `FORM_OF` (`tools/lib/dict.mjs:39`) bỏ dòng đó (`:138`).

### 1.4. Tám bẫy kỹ thuật đã đo

| # | Bẫy | Bằng chứng `[ĐO]` | Phải làm |
| ---: | --- | --- | --- |
| 1 | Bộ lọc câu kiểu báo chí giết gần hết ví dụ từ điển | Chỉ 3/1.098 ví dụ OEWN của từ TSL qua lọc; kho học tập thì 146/205 câu đạt ngưỡng 12 | Hai hồ sơ lọc (mục 3.4) |
| 2 | Bộ đọc tiếng Anh cũng cắt mù, bỏ `##` | 12/24 trang thử có `##`; `tools/lib/dict.mjs:134`, `:141` | Đọc cả `#` và `##`, xếp hạng rồi mới cắt |
| 3 | Sau `1/2/2027`, thiếu khoá Datamuse là hỏng cả lượt tra | `tools/lib/dict-online.mjs:119`–`:124` ném lỗi, mất luôn Wiktionary vừa tải | Bỏ Datamuse khỏi `/api/dict` |
| 4 | Trường mới từ máy chủ bị xoá trước khi tới giao diện | `js/features/shared/word-tools.js:81` cho kết quả qua `dictOf` (`js/domain/vocab.js:735`), hàm chỉ giữ trường đã khai | Tách `view` (hiển thị) khỏi `dict` (lưu) |
| 5 | Phiên âm trên máy sai trọng âm với từ hai loại từ | `record` có 3 bản Mỹ, bản đầu là của động từ; 55 từ TSL vừa nhiều bản Mỹ vừa nhiều từ loại | Luật điền IPA (mục 2.4) |
| 6 | Nghĩa tiếng Anh làm lộ đáp án thẻ ngược | 147/1.247 từ TSL có định nghĩa chứa chính từ đó; `js/features/review.js:225` lấy `meaning` làm câu hỏi | `meaningLang` và che từ (mục 6.4) |
| 7 | Trích dẫn báo trong Wiktionary gần như không dùng được | 24 từ thử: chỉ 7 câu qua lọc, phần lớn lạc nghĩa | Không làm khối riêng |
| 8 | Mã lọc câu và bộ tách câu chỉ nằm trong `.tmp/` | Lệnh `clean` xoá `.tmp/` | Chép vào `js/domain/`; bản gốc lưu ở Phụ lục B |

---

## 2. Kiến trúc nguồn mở và lấy nhanh một chạm

### 2.1. Đường mở: lưu được

Một chạm lấy đủ **Nghĩa, Loại từ, Ví dụ, IPA**. Nguồn, theo thứ tự ưu tiên:

1. Thẻ đã có trong sổ.
2. `tai-lieu` / `nguoi-hoc` (nội dung buổi học).
3. `data/tu-dien-hoc-tap.js` (`nhip-toeic`), rồi Từ điển Hình ảnh trên máy.
4. Wiktionary tiếng Anh, đã lọc và xếp hạng (mục 4).
5. OEWN. Lõi hiện dựng từ OEWN 2024 (`tools/dict-build.mjs:30`–`:32`); nâng lên OEWN 2026 theo mục 3.7 của đặc tả nâng cấp.

**GOV.UK chỉ góp câu, không góp nghĩa.** Chỉ hỏi mạng khi người học bấm "Tra trực tuyến" hoặc đã bật `settings.dict.online`, như hiện nay.

### 2.2. `planFill` thay `planSense`

`planSense()` (`js/features/shared/dict-view.js:150`–`:165`) cấm nghĩa tiếng Anh thay chữ đã có. Bỏ rào đó, thay bằng hàm thuần:

```js
// sense: một phần tử view.senses; cur, auto: { meaning, pos, example, ipa }
// auto = chữ máy vừa điền lần trước; mode: 'vi' | 'en'
planFill(sense, cur, auto, mode)
// → { values: { meaning, pos, example, ipa }, fill: ['pos', …], ask: ['meaning', …], meaningLang: 'en' | '' }
// meaningLang đi cùng ô Nghĩa: chỉ áp dụng khi ô đó thực sự được điền (luật 5)
```

Xét từng ô Nghĩa, Từ loại, Ví dụ, IPA. Ô nguồn không có giá trị, hoặc ô đã đúng giá trị đó, thì bỏ qua.

1. **Ô trống, hoặc còn đúng chữ máy vừa điền:** điền luôn (`fill`).
2. **Ô có chữ người học gõ:** gom **mọi** ô như vậy vào **một** hộp hỏi (`ask`): `Thay hết` · `Chỉ điền ô trống` · `Huỷ`. `Huỷ` thì không ô nào đổi.
3. Điền xong hiện **Hoàn tác trong 8 giây**: chỉ trả lại những ô lượt điền đã đổi và còn đúng chữ máy điền. Ô người học đã gõ tiếp sau lượt điền giữ nguyên chữ mới.
4. Không tự ghi bản dịch vào ô Ghi chú, không tự thêm cụm từ, không tự mở `<details>`.
5. Chỉ đặt `meaningLang: 'en'` khi ô Nghĩa **thực sự được điền mới** bằng nghĩa Anh. Chọn `Chỉ điền ô trống` mà ô Nghĩa đã có chữ Việt, hoặc chọn `Huỷ`, thì không đặt.

`planSense` và `tools/tests/dict-app.test.mjs:413` đang khoá luật cũ: viết lại test theo năm luật trên, **không xoá**.

**Một chạm:** trong ô tra, nghĩa 1 được chọn sẵn để `Enter` lưu ngay, **trừ khi chỉ có OEWN** (mọi nghĩa đều `enSource: 'oewn'`). Lúc đó người học phải tự bấm, vì 8/14 từ thử có nghĩa OEWN đầu tiên lệch TOEIC.

### 2.3. Công tắc `settings.dict.fillMode`

Công tắc nằm ở đầu khung tra, nhớ lựa chọn.

| Giá trị | Ô Nghĩa | Kèm theo |
| --- | --- | --- |
| `'vi'` (mặc định) | Nghĩa Việt. Thiếu thì tự lấy nghĩa Anh (đặt `meaningLang: 'en'`) | Nghĩa Anh lưu ở `dict.senses[0].en`, hiện nhỏ ở mặt sau |
| `'en'` | Nghĩa Anh–Anh, tối đa 140 ký tự | Nghĩa Việt (nếu có) lưu ở `dict.senses[0].vi` |

**Bổ sung cho mục 4.1.2 của đặc tả nâng cấp:** ở đó, thiếu nghĩa Việt thì lưu thẻ trống nghĩa ("chưa vào ôn") và có nút phụ "Dùng nghĩa tiếng Anh". Nay chế độ `'vi'` tự lấy nghĩa Anh, nên thẻ vào ôn được. Ô gõ nghĩa Việt vẫn còn; người học gõ thì chữ đó thắng. "Chưa vào ôn" chỉ còn khi không có cả nghĩa Anh lẫn Việt. **Vẫn không tự dịch.**

### 2.4. Luật IPA, an toàn với từ đồng tự nhiều trọng âm

| Tình huống | Làm gì |
| --- | --- |
| Có mạng | Đọc từ chính trang Wiktionary vừa tải, truyền qua tham số `pages` của `lookupIpa` (`tools/lib/ipa.mjs:939`). Không tải trang đó lần hai |
| Mất mạng, giọng đó chỉ có **một** bản trong CMUdict/Britfone | Điền |
| Mất mạng, từ chỉ có **một** từ loại | Điền |
| Mất mạng, còn lại (ví dụ `record`) | **Để trống**, ghi "Cần mạng để chọn đúng trọng âm" |

- Thêm `cmudict`, `britfone` vào `IPA_SOURCES` (`js/domain/vocab.js:9`) và hai `enum` ở `content/schema/session.schema.json:54`, `:56`.
- `js/features/shared/forms.js:745` và `:748` đang gắn cứng nguồn `wiktionary`: phải ghi đúng nguồn của bản đã điền.
- `js/features/shared/views.js:203` (`ipaText`) chỉ đánh dấu phiên âm tự lấy khi nguồn là `wiktionary`: thêm hai nguồn mới, chú thích đúng tên nguồn.
- `js/features/shared/forms.js:301` (`autoIpa`) cùng lỗi: bản `cmudict`, `britfone` đang có cũng là bản tự lấy.
- `js/domain/vocab.js:834` (`ipaCredits`, đếm để ghi công) chỉ đếm `wiktionary`: đếm và ghi công riêng cho từng nguồn.
- `[CHỐT THÊM]` IPA được tính ngay lúc tải trang (`lookupOnline`, vì bộ đệm không giữ wikitext), cho từng từ loại trong `tabs`, và đệm cùng kết quả. Nhờ vậy đổi tab `n.`/`v.` không gọi mạng lại.

### 2.5. Đường Merriam-Webster (MW): chỉ xem

Đã chốt ở câu hỏi 1 (mục 8).

| Mục | Chốt |
| --- | --- |
| Đường gọi | `GET /api/mw?w=…`, **chỉ khi người học bấm thẻ MW**. Không theo `dict.online`, `autoLookup`, CLI hay MCP |
| Bộ dữ liệu | Learner's trước. Collegiate chỉ khi Learner's không có mục và có khoá thứ hai |
| Hiển thị | Thẻ riêng, **thay chỗ** kết quả nguồn mở, **không đặt cạnh Wiktionary** (điều khoản 5(i)). Trong hộp Thêm/Sửa, form bên cạnh chỉ hiện ô Từ và Từ loại (mục 5.3). Logo 50×50 nguyên bản trong `assets/`, không đổi màu ở chế độ tối, có link về trang MW |
| Nút lưu | Chỉ **Thêm từ này**: điền từ và loại từ. **Không lưu nghĩa hay ví dụ**; không có "Lưu nghĩa này", "Dùng câu này" |
| Lưu trữ | **Chỉ RAM, không ghi đĩa:** giữ trong RAM trang (và đệm phát lại tối đa 60 giây, ≤ 10 tệp trong RAM máy chủ phục vụ `Range` trên Safari). Không vào `dict_cache`, thẻ, sao lưu, nhật ký, MCP, AI, dữ liệu test |
| Ngân sách | ≤ 3 nghĩa, 1 ví dụ mỗi nghĩa; bớt theo **mục**, không cắt giữa câu |
| Khoá sai | MW trả **HTTP 200 `text/plain`** `[ĐO]`; `getJSON` sẽ báo "không phải JSON". Đổi thành "Khoá MW không hợp lệ cho bộ này", không in thân phản hồi |

`[CHỐT THÊM]` hình dữ liệu:

```js
// GET /api/mw            (không có w, không gọi MW) → { hasKey: { learners: true, collegiate: false } }
// GET /api/mw?w=address  → { set: 'learners', suggestions: [],
//   entries: [{ hw, pos, ipa, audio: 'tên_tệp', senses: [{ def, example }] }] }
```

Bỏ các thẻ định dạng `{bc}`, `{it}`, `{wi}`… trước khi trả. Ký hiệu `mw` của Collegiate **không phải IPA**, không đặt vào trường `ipa`. Phản hồi mang `Cache-Control: no-store`.

**Âm thanh: proxy `GET /api/mw/audio?f=…`, không sửa CSP.**

- `media-src 'self'` (`tools/lib/public.mjs:46`) đã cho phép; `<audio>` cùng nguồn tự gửi cookie nên vẫn qua kiểm tra của máy chủ.
- `f` phải khớp `^[A-Za-z0-9_'-]{1,64}$`. Máy chủ tự ghép địa chỉ, không nhận URL từ trang: `media.merriam-webster.com/audio/prons/en/us/mp3/<thư mục>/<f>.mp3` với

  ```js
  const sub = f.startsWith('bix') ? 'bix' : f.startsWith('gg') ? 'gg' : /^[^a-z]/i.test(f) ? 'number' : f[0];
  ```

- Tối đa 512 KB, luôn trả `Content-Type: audio/mpeg` và `Cache-Control: no-store`, không ghi đĩa. Tệp MW mở được mà không cần khoá `[ĐO]`, nên **không gắn khoá** vào.
- Nhận đầu mục `Range` (Safari cần để phát `<audio>`): trả `206` kèm `Content-Range` và `Accept-Ranges: bytes`; khoảng không hợp lệ trả `416`. Không chuyển `Range` lên MW. Dùng lại cách đọc `Range` của đường trả tệp (`tools/server.mjs:1261`). `[CHỐT THÊM]` Safari gửi nhiều yêu cầu `Range` cho một lượt phát, nên máy chủ giữ tệp vừa tải trong RAM tối đa 60 giây, ≤ 10 tệp để MW chỉ bị gọi một lần; không ghi đĩa.
- Âm thanh MW chỉ phát trong thẻ MW. Chuỗi nghe chung ở mọi chỗ khác: bản ghi Commons → Kokoro → Web Speech.

**Hai điều khoản phải giữ** `[ĐO]`:

- **5(a)** cấm "automated or recorded queries". Một cú bấm, một lượt gọi; không đệm đĩa, không gọi trước, không chạy lô. Coi cách này là hợp lệ vẫn là `[SUY]`.
- **5(i)** cấm dùng để so sánh hoặc đo với sản phẩm khác. Không có màn "MW và Wiktionary", không dùng MW làm đáp án chấm bộ đọc hay lô 50 từ.

Điều kiện khoá miễn phí: phi thương mại, 1.000 lượt/ngày/khoá, 2 bộ. Người học **tự đăng ký**; agent không làm thay.

**Nếu vẫn muốn có chữ MW trong thẻ, có ba cách:** (A) đọc rồi quay về Nguồn mở và tự gõ theo ý mình, đó là chữ của người học; (B) gửi thư xin MW, có văn bản đồng ý mới thêm nút lưu; (C) lưu luôn một nghĩa và một ví dụ, tự chịu rủi ro mất khoá, và nội dung sẽ theo vào sao lưu, MCP. **Đã chốt: A, làm B song song** (người học tự gửi thư xin quyền lưu cá nhân; agent không gửi thay). **Không viết sẵn mã cho C.**

---

## 3. Ví dụ từ báo, tạp chí và lọc câu

### 3.1. Ô "Dán câu và link"

Đường **duy nhất** cho báo lớn: Economist, Financial Times, Guardian, NYT, BBC, HBR và mọi báo khác. Nhịp **không tải trang**, chỉ nhận chữ người học dán. Chạy được cả khi mất mạng và `file://`.

| Trường | Luật |
| --- | --- |
| Câu | Tối đa 260 ký tự. Phải chứa một dạng của từ; không chứa thì **nhắc nhưng vẫn cho lưu**. Câu như vậy **không dùng làm thẻ điền chỗ trống** |
| Link | Chỉ `https`. Lưu qua `TA.util.normalizeLink`, đặt `href` qua `TA.util.safeUrl`, mở tab mới với `rel="noopener noreferrer"` |
| Tên báo | Tự suy từ tên miền (`economist.com` → The Economist, `ft.com` → Financial Times, `theguardian.com` → The Guardian, `nytimes.com` → The New York Times, `bbc.com`/`bbc.co.uk` → BBC, `hbr.org` → Harvard Business Review; lạ thì giữ tên miền). **Sửa được** |
| Năm | Tuỳ chọn |

**Miễn lọc câu**, vì người học đã tự chọn. Lưu vào `contexts[]` với `source: { kind: 'press', origin: 'pasted', … }`, `confirmed: true` (mục 6.3), đồng thời điền ô Ví dụ theo luật `planFill`.

`contexts[]` giữ tối đa 5 câu (mục 3.2 đặc tả nâng cấp): thêm câu thứ 6 thì bỏ câu **chưa** `confirmed` cũ nhất trước, rồi mới tới câu đã duyệt cũ nhất.

### 3.2. GOV.UK, nguồn câu tự động duy nhất

Đã chốt ở câu hỏi 2 (mục 8).

- Search API (`www.gov.uk/api/search.json`) và Content API (`www.gov.uk/api/content/…`), giấy phép **OGL v3.0**, không cần khoá `[ĐO]`.
- Nhãn bắt buộc **"Văn bản chính phủ Anh"**. **Không gọi là báo.** Kèm câu ghi công "Contains public sector information licensed under the Open Government Licence v3.0." và link trang gốc. Ngày hiện ra là ngày cập nhật trang.
- Đường riêng `GET /api/press?w=…`, **tải sau, không chặn nghĩa**. Mỗi từ: **1 lượt tìm và tối đa 4 trang**. Cùng điều kiện đồng ý như tra trực tuyến.
- Thân bài ở `details.body` hoặc `details.parts[].body` (HTML): bỏ thẻ, tách theo khối, tách câu (Phụ lục B), lọc hồ sơ `press`, khử trùng (Jaccard tập từ ≥ 0,7 hoặc trùng 40 ký tự đầu), tối đa 1 câu mỗi trang.
- Trần chung của tầng Câu trích (mục 5.1) là **1 câu mặc định, mở hết tối đa 2 câu**, gộp mọi nguồn. GOV.UK chỉ lấp chỗ còn trống sau câu đã dán và câu trong bài học. Hai câu cùng là GOV.UK thì lấy từ hai bài khác nhau. Không có câu GOV.UK đạt thì bỏ phần GOV.UK và **không tải quá 4 trang để cố tìm**. Đo ngày 2026-12-31 với trần 4 trang `[ĐO]`: `address` 1 trang có câu đạt, `invoice` 3, `record` 0, `reimbursement` 0 (`negotiate` cũng từng ra 0). Nhiều từ sẽ không có câu GOV.UK; đó là kết quả bình thường, không phải lỗi.
- Đệm trong `dict_cache`, cột `pos` = `~govuk`, 180 ngày và đúng `pv`.

`[CHỐT THÊM]` phản hồi: `{ word, cached, items: [{ en, url, outlet: 'GOV.UK', title, published, license: 'OGL-3.0' }] }`, `items` tối đa 2.

### 3.3. Nguồn đã loại và lý do

| Nguồn | Quyết định | Lý do |
| --- | --- | --- |
| Trích dẫn báo trong Wiktionary | Không làm khối riêng | 24 từ thử: chỉ 7 câu qua lọc, phần lớn lạc nghĩa. CC BY-SA phủ trang Wiktionary, còn câu báo bên trong vẫn của chủ gốc `[SUY]` |
| **The Guardian** API | **Không làm trong đợt này** | Phải xoá sau 24 giờ; cấm sửa, dịch nội dung |
| NYT API | Loại | Đóng đăng ký |
| Wikinews | Loại | Đã đóng, chỉ đọc |
| VOA Learning English | Loại | Mục đã kiểm dừng từ 2025-03-05 |
| OpenStax | Loại | Vướng NC, tự mâu thuẫn về giấy phép, cấm đưa vào LLM |
| Wordnik | Loại | Cấm lưu ngoài phiên |

**Nếu sau này làm Guardian:** chỉ hiện **danh sách bài** (đủ tiêu đề, tác giả, dòng bản quyền, logo, link); giữ trong RAM và **xoá đúng mốc 24 giờ** kể cả khi trang vẫn mở; **cấm nút `Dùng câu này`**, thay bằng `Mở bài ↗` và `Dán câu`. Tách một câu ra có thể bị coi là sửa nội dung `[SUY]`.

### 3.4. Lọc câu: hai hồ sơ trong `js/domain/dict-rank.js` (`TA.dictRank`)

| Luật | `press` (GOV.UK) | `dict` (Wiktionary, OEWN) |
| --- | --- | --- |
| Độ dài | 10–24 từ | 6–20 từ |
| Thiếu dạng từ đích · chủ đề chặn · văn cổ · rác giao diện | Loại | Loại |
| Không hoa đầu, không dấu kết, ngoặc lệch, mở bằng đại từ, > 3 tên riêng, > 3 số | Loại | **Không áp** (ví dụ OEWN là cụm ngắn, trung vị 6 từ) |
| Ngưỡng điểm | **≥ 12** | Không có ngưỡng; xếp bằng `scoreExample` |

- **Miễn lọc:** kho học tập, câu trong bài đã học, câu người học dán hoặc đã duyệt.
- Hồ sơ `dict`: 436/1.247 từ TSL có ví dụ OEWN đạt `[ĐO]`; phần còn lại để trống cho tới khi có mạng.
- **Không có câu đạt thì không hiện gì.**
- `[CHỐT THÊM]` luật "có từ in hoa từ 6 chữ" trong mã gốc chỉ áp cho `press`.

### 3.5. Tách câu: 16 ca bắt buộc

Chuỗi → số câu. Chép nguyên vào test. Mã ở Phụ lục B đạt **16/16** `[ĐO]`; bộ ca do chính người soạn mã viết, chưa phải bằng chứng tổng quát.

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

### 3.6. Việc phải làm trước khi chạy `clean`

Chép mã lọc câu và bộ tách câu (Phụ lục B) vào `js/domain/dict-rank.js`. Mã gốc viết kiểu ES module (`export function`): đổi thành IIFE đăng ký vào `window.TA.dictRank`, không dùng `import`/`export`.

---

## 4. Đường ống Anh–Việt ba tầng và vá bộ đọc

### 4.1. Ba tầng

| Tầng | Nguồn, theo thứ tự | Nhãn `source` |
| --- | --- | --- |
| 1. Trên máy | Thẻ đã có → `tai-lieu`/`nguoi-hoc` → `tu-dien-hoc-tap.js` → Từ điển Hình ảnh | nguồn gốc, `nhip-toeic` |
| 2. Mạng, nguồn mở | **2A** → **2B** → **2C** | `wiktionary`, `vi-wiktionary`, `wikidata` |
| 3. Con người | Gõ tay; trợ lý chọn nghĩa có `basedOn`, **người học duyệt mới lưu** | `nguoi-hoc`, `tro-ly` |

**2A. en.wiktionary `Translations: Vietnamese`** (hàm mới `parseEnTranslationsVi`):

- Mở khối bằng `{{trans-top|…}}` hoặc `{{trans-top-also|…}}`; lấy tham số vị trí đầu làm nghĩa Anh, bỏ qua tham số có tên như `id=`.
- Dòng `* Vietnamese:`; nhận mẫu `t`, `t+`, `tt`, `tt+`, `t-simple`, `l` có mã `vi`, dự phòng link `[[…]]`. Bỏ `t-needed`, `t-check`, bỏ chữ Hán và tham số `tr=`.
- **Ghép theo nghĩa:** so từ khoá của `trans-top` với các nghĩa cùng từ loại; **Jaccard ≥ 0,25** thì gắn vào nghĩa đó. Không khớp thì dùng chính dòng `trans-top` làm nghĩa Anh của cặp.
- **Không bao giờ** đặt nghĩa Việt cạnh một nghĩa Anh chưa khớp.

**2B. `parseViWiktionaryV2`:** nghĩa Việt không có nghĩa Anh đi kèm thì vào nhóm riêng **"Nghĩa Việt chưa khớp"** (`view.looseVi`), **không đánh số chung**. `[CHỐT THÊM]` nghĩa 2B trùng nghĩa 2A đã ghép (sau chuẩn hoá) thì gộp, không lặp; mỗi dòng của nhóm có nút **Dùng**, chỉ điền Nghĩa và Từ loại; nhóm tối đa 6 dòng.

**2C. Wikidata (CC0):** chỉ **danh từ**, chỉ khi **2A và 2B đều trống**; khớp chặt mô tả tiếng Anh để chặn nhiễu.

Ví dụ: danh từ `résumé` là mục Wikidata `Q950511`, nhãn Việt "Lý lịch trích ngang" `[ĐO]`.

Đo trên 15 từ TOEIC: 2A có nghĩa Việt cho 10/15 từ, trống ở `tender`, `reimbursement`, `résumé`, `waive`, `accommodate`.

### 4.2. Vá đủ 8 lỗi

| # | Lỗi (mục 1.3) | Cách vá | Test tối thiểu |
| ---: | --- | --- | --- |
| 1 | Bỏ trắng trang cú pháp mới | Nhận thêm `=={{langname\|en}}==`, `==={{section\|n}}===` | Trang giả kiểu mới ra đủ nghĩa |
| 2 | Mất nhãn | Đọc `term`, `context`, `nhãn`, `cx`, `lb` thành `labels[]` **trước** `stripMarkup` | Nhãn còn trong `labels` |
| 3 | Cắt 3 rồi cắt 2 | Gom hết, chấm điểm, **rồi mới cắt** theo mục 5.1 | Nghĩa công sở ở dòng 6–7 lọt vào top |
| 4 | Đếm lại, trùng nghĩa | Gom theo từ loại qua mọi tiêu đề con; khử trùng sau chuẩn hoá | Không có hai "Bỏ thầu" |
| 5 | Rác FVDP | `((…))` → `(…)`, bỏ dòng thành ngữ lạc | Chuỗi sạch |
| 6 | `résumé` ra 0 nghĩa | Bộ đọc tiếng Anh: nghĩa chỉ là `alt sp` / `alternative spelling of` thì theo tới trang đích **đúng một bước**, giữ neo `#Etymology_2` (chỉ đọc mục từ nguyên đó, không lấy động từ `resume`). Các mẫu `FORM_OF` khác (số nhiều, quá khứ…) vẫn bỏ | Trang giả `alt sp` ra nghĩa danh từ; không theo bước thứ hai |
| 7 | Hai danh sách không ghép | Trả cặp `{ en, vi }` theo mục 4.1 | Không có cặp chưa khớp |
| 8 | Bỏ `##`, cắt 4 nghĩa đầu | Đọc cả `#` và `##`, nghĩa con thừa hưởng nhãn dòng cha; xếp hạng rồi mới cắt; bỏ `SENSE_MAX` làm trần lúc đọc | `address` kiểu giả có nghĩa hiện đại ở `##` đứng đầu |

`mergeDict` (dùng cho CLI, MCP) giữ hình `dict` cũ nhưng cắt sau xếp hạng: ≤ 6 nghĩa mỗi từ loại, ≤ 2 ví dụ (thay `tools/lib/dict.mjs:336`–`:338`, `:371`–`:372`).

### 4.3. Trọng số xếp hạng TOEIC (chung cho Anh và Việt)

| Tín hiệu | Điểm |
| --- | ---: |
| Nhãn cổ, hiếm, quân sự, hàng hải, thể thao, lóng | **−8** |
| Nhãn kế toán, ngân hàng, kinh doanh, luật, bảo hiểm, du lịch | **+4** |
| Mỗi từ khoá công sở (tối đa 3 từ) | **+1,5** |
| Nghĩa Việt trùng với 2A | **+5** |
| Văn phong FVDP cũ | **−2** |
| Mỗi bậc thứ tự gốc | **−0,3** |
| Nhãn tin học | 0 |

**Đọc đúng con số đo** `[ĐO]`: trên 17 từ, 27 cặp từ và từ loại, nghĩa TOEIC đứng **đầu** tăng từ 12 lên **19**/27; trong 3 nghĩa đầu từ 20 lên 21; trong 6 nghĩa đầu từ 23 lên 24. **Người chấm cũng là người chọn trọng số**, nên đây chưa phải bằng chứng tổng quát. Vẫn trượt `accommodate` (v.), `post` (n.), `issue` (n.): các từ này cần kho tự soạn (câu hỏi 4).

### 4.4. `PARSER_VERSION = 2`

Bộ đệm giữ **kết quả đã đọc**, nên sửa bộ đọc mà không đánh phiên bản thì từ đã tra vẫn hiện kết quả cũ tới 180 ngày.

- Hằng số trong `tools/lib/dict.mjs`, ghi thành `pv` ngay trong JSON đã đệm.
- Thiếu hoặc khác `pv` thì coi như hết hạn và tra lại.
- Hết hạn hoặc `pv` cũ chỉ nghĩa là **nên tra lại**: tra lại không được (mất mạng, quá hạn chờ) thì máy chủ và `lookupOnline` trả bản đệm cũ với `cached: true`, **không trả 502**, và không đóng dấu `pv` mới lên bản cũ. Đệm còn hợp lệ thì trả luôn, không gọi mạng.
- Kiểm ở **cả hai** nơi đọc: `tools/server.mjs:899` và `tools/lib/dict-online.mjs:90`.
- Không đổi bảng `dict_cache` (`tools/server.mjs:118`).

### 4.5. Cấm dùng

| Nguồn | Vì sao |
| --- | --- |
| FVDP / OVDP | GPL |
| `undertheseanlp/dictionary` | Chứa FVDP |
| PanLex | NC |
| PhoMT | Cấm phát lại |
| VWN / VCL | Không có giấy phép mở |
| FreeDict | 0 bộ Anh–Việt |
| Mọi từ điển thương mại | Không được phép sao chép |

**vi.wiktionary:** dữ liệu này gốc FVDP, thư năm 2006 của tác giả chỉ nói tới GFDL. Chốt: được **tra từng từ và lưu vào thẻ cá nhân** kèm nguồn; **không** biên dịch thành `data/tu-dien-vi.js` để phát hành (`tools/package.mjs:34` và `tools/lib/public.mjs:23` cũng đang chặn tệp này).

### 4.6. Bỏ Datamuse khỏi `/api/dict`, sửa ngày hạn

Datamuse bắt buộc khoá từ **`1/2/2027`** `[ĐO]`, không phải `1/1/2027`.

| Chỗ | Việc |
| --- | --- |
| `tools/lib/dict-online.mjs:115`–`:128` | Đường của máy chủ không gọi Datamuse. CLI/MCP chỉ gọi khi có khoá; lỗi thì bỏ qua phần đó, không ném |
| `tools/lib/wikimedia.mjs:15` | Sửa ngày thành `1/2/2027` |
| `tools/lib/wikimedia.mjs:373` | Lời "không khoá tới hết 2026" đổi thành "không khoá tới trước `1/2/2027`" |
| `tools/lib/wikimedia.mjs:375` | Sửa ngày thành `1/2/2027` |
| `tools/lib/dict-online.mjs:118`, `:120` | Sửa ngày và lời báo |
| `js/features/settings.js:291`–`:292` | Dòng này **không ghi ngày**; chỉ bỏ Datamuse khỏi lời mô tả |

---

## 5. Ngân sách cứng và giao diện mới

### 5.1. `TA.dictRank.LIMITS`

**Một** hằng duy nhất; giao diện, máy chủ và test cùng đọc từ đó.

| Mục | Con số |
| --- | --- |
| Nghĩa hiện ngay (từ loại đang chọn) | 3 |
| Nghĩa khi bấm "Xem thêm" | 6 mỗi từ loại, tối đa 3 từ loại |
| Ví dụ mỗi nghĩa | 1, nằm trong thẻ nghĩa; không có câu đạt thì để trống |
| Câu trích ở tầng 3 (đã dán, bài học, GOV.UK gộp chung) | 1 câu mặc định, mở hết tối đa 2; ưu tiên **đã dán → bài học → GOV.UK** |
| Tổng ví dụ khi tra | ≤ 4 mặc định (3 thẻ nghĩa + 1 câu trích), ≤ 8 khi mở hết (6 + 2) |
| Ví dụ trên thẻ ôn | 1 |
| Cụm từ | 5, trong `<details>` đóng sẵn, chỉ lưu cụm người học bấm `+` |
| Họ từ · đồng nghĩa · trái nghĩa | 6 · 5 · 3, cùng `<details>` |
| Độ dài nghĩa Anh · Việt | 140 · 120 ký tự |
| Lưu vào `card.dict` | 1 nghĩa đã chọn, 1 ví dụ, dạng từ, họ từ, mức độ |
| CLI và MCP ghi vào nội dung buổi | Hình `dict` cũ, ≤ 6 nghĩa mỗi từ loại, ≤ 2 ví dụ |
| Thẻ MW | ≤ 3 nghĩa, 1 ví dụ mỗi nghĩa |
| Phản hồi `/api/dict` | **≤ 8 KB**, chỉ trả `view`; bỏ `core`, `online`, `merged` khi giao diện đã chuyển xong (mục 7.2). 6 nghĩa đo được khoảng 2,6 KB |
| Chờ tra từ điển phía trang | **15 giây**, có nút Huỷ: thêm hằng riêng `LIMIT.dict = 15000` cạnh `js/features/shared/word-tools.js:13`, chỉ dùng cho `/api/dict` (`:80`). Giữ nguyên `LIMIT.net` (90 giây) vì IPA (`:57`), POST (`:128`) và ảnh (`:154`) dùng chung |
| Chờ Wiktionary phía máy chủ | **12 giây** (mục 6.1) |
| Ngăn kéo ở 375 px | Cao tối đa **70%** màn hình |

**Không hạ trần đọc 30/30/20** của `dictOf` (`js/domain/vocab.js:740`, `:761`, `:766`): hạ là cắt dữ liệu thẻ cũ. Chỉ siết lúc **ghi mới**. Sửa thẻ cũ mà không chọn nghĩa mới thì giữ nguyên khối `dict`.

### 5.2. Một bộ máy, hai điểm vào

```text
js/domain/dict-rank.js  (TA.dictRank, hàm thuần: LIMITS, xếp hạng, lọc câu, tách câu, dựng view)
   ├── trình duyệt nạp bằng <script>, chạy được ở file://
   └── máy chủ nạp qua loadDomain (tools/lib/domain-loader.mjs)
        ▼
js/features/shared/dict-engine.js  (TA.dictEngine: view, vẽ, điền, phím)
   ├── lookup-card.js   ô tra tại chỗ (đặc tả nâng cấp 4.1.2)
   └── forms.js         hộp Thêm / Sửa từ
```

- `dict-rank.js` thay hai bản `scoreExample` chép đôi (`tools/lib/dict.mjs:269`, `js/domain/dict.js:226`); `dict.mjs` và `dict.js` **xuất lại tên cũ** để test cũ còn chạy.
- Tệp mới phải có trong `index.html` và mảng `FILES` (`tools/test.mjs:29`).
- `dict-view.js` giữ các hàm thuần còn dùng (`senseOf`, `ipaBadge`, `extUrl`); phần vẽ kết quả chuyển sang `dict-engine.js`.
- `[CHỐT THÊM]` `TA.dictRank.buildView({ core, wikt, vi, wikidata, pos })` dùng chung cho máy chủ (khi online) và trình duyệt (offline, `file://`). `TA.dictEngine` ghép thêm nguồn tầng 1 (thẻ, buổi học, kho học tập, Từ điển Hình ảnh) lên đầu rồi áp ngân sách.

### 5.3. Bố cục bốn tầng

| Tầng | Nội dung |
| --- | --- |
| 1. Đầu thẻ | Từ, chip mức độ (CEFR, NGSL, TSL, BSL: từ thuộc danh sách nào thì hiện danh sách đó), tab từ loại, IPA US/UK, nút nghe US/UK, công tắc Việt/Anh, chọn **Nguồn mở · MW** (MW chỉ hiện khi có khoá) |
| 2. Thẻ nghĩa | ≤ 3 thẻ (bấm phím 1–3 theo thứ tự từ trên xuống): nghĩa Việt, nghĩa Anh, 1 câu ví dụ, nguồn, nút chọn. Nghĩa Việt và nghĩa Anh khác nguồn thì ghi **cả hai** tên nguồn. Dưới đó: "Xem thêm", nhóm "Nghĩa Việt chưa khớp" |
| 3. Câu trích | Câu đã dán → câu từ bài đã học → câu GOV.UK; hiện 1, mở hết tối đa 2 (gộp mọi nguồn), nút **Dán câu và link** |
| 4. Mở rộng | `<details>` **đóng sẵn**: dạng từ, họ từ, đồng/trái nghĩa, cụm từ, liên kết ngoài (chỉ ở đây, không lặp) |

`[CHỐT THÊM]` Khi chọn MW: tầng 2–4, IPA, chip mức độ và nút nghe nguồn mở đều ẩn; chỉ còn từ, bộ chọn nguồn, thẻ MW và nút đóng. Trong ô tra, bấm vào thẻ nghĩa là chọn, nút trên thẻ là **Lưu nghĩa này** (lưu thẳng nghĩa đó); trong hộp Thêm/Sửa là **Chọn nghĩa này** (chạy `planFill`).

**Khi thẻ MW đang mở, cột form bên cạnh chỉ hiển thị ô Từ và Từ loại.** Mọi trường có thể chứa nghĩa, ví dụ hay ghi chú từ nguồn mở (Nghĩa, Ví dụ và dòng ghi nguồn, Cụm từ, Ghi chú, phần "Tuỳ chọn khác") tạm cất khỏi tầm mắt, để không đặt hai nguồn song song (điều khoản 5(i)). Chỉ ẩn, không xoá: chữ trong `draft` và trên thẻ đang sửa giữ nguyên, hiện lại khi về Nguồn mở.

**Ô tra cạnh chữ (desktop):**

```text
┌──────────────────────────────────────────────────┐
│ address  A1 · NGSL #558  [Việt|Anh] [Nguồn mở|MW] ✕ │
│ [v.●][n.]  US /əˈdres/ 🔊   UK /əˈdres/ 🔊        │
├──────────────────────────────────────────────────┤
│ 1 giải quyết (vấn đề)                 Nhịp TOEIC │
│   to deal with a problem or situation            │
│   │ We need to address this complaint today.     │
│                                 [Lưu nghĩa này]  │
│ 2 phát biểu trước …                  Wiktionary  │
├──────────────────────────────────────────────────┤
│ Câu trích · [Dán câu và link]                    │
│ ▸ Mở rộng: dạng từ · họ từ · cụm từ (5)          │
├──────────────────────────────────────────────────┤
│ [Lưu ⏎]   [Đã biết K]              Sửa chi tiết  │
└──────────────────────────────────────────────────┘
```

Mức độ trên chip lấy đúng từ `data/tu-dien-loi.js` `[ĐO]`:

| Từ | Mức độ |
| --- | --- |
| `address` | A1 · NGSL #558 (không thuộc TSL) |
| `invoice` | C1 · TSL #19 · BSL #295 |
| `reimbursement` | TSL #938 |
| `record` | A2 · NGSL #344 (không thuộc TSL) |
| `resume` | B2 · TSL #1004 · BSL #903 |
| `résumé` | TSL #26 theo tệp TSL gốc; **chưa có** trong `data/tu-dien-loi.js` (đọc sai mã hoá, đặc tả nâng cấp sửa khi dựng lại lõi) |
| `issue` | A2 · NGSL #218 |
| `charge` | B1 · NGSL #498 |

**Hộp Thêm / Sửa (≥ 900 px hai cột, hẹp hơn thì một cột):** trái là bốn tầng trên, phải là form lưu.

**Form lưu: 4 nhóm trường luôn hiện**, cả khi Thêm lẫn khi Sửa.

| # | Nhóm | Ô trong nhóm |
| ---: | --- | --- |
| 1 | Từ | `word` + nút Tra, cảnh báo chính tả và trùng gọn một dòng |
| 2 | Từ loại + Nghĩa | `pos` + `meaning` |
| 3 | Câu ví dụ | `example` (1 câu), ghi nguồn bên dưới |
| 4 | Cụm từ / Ghi chú | `collocations` và `note` `[CHỐT THÊM]`: giữ hai ô vì là hai trường riêng, gộp một ô sẽ làm mất dữ liệu thẻ cũ |

Gập trong `<details>` "Tuỳ chọn khác": ảnh, IPA, ngày học, buổi học, kèm dòng tóm tắt. Hộp Sửa: khối chi tiết cũ (`js/features/shared/forms.js:149`–`:183`) thu thành một dòng thống kê ôn; ảnh, họ từ, ghi công, thẻ thêm chuyển vào phần gập; nút Xoá giữ nguyên. Không còn dải liên kết và nút MW lặp (`js/features/shared/dict-view.js:283`).

Bản nháp form gom thành một đối tượng `draft`, có `resetDraft()` thay đoạn xoá tay ở `forms.js:801`–`:815`. Hoàn tác 8 giây chụp `draft` trước lượt điền, nhưng chỉ trả lại các ô lượt điền đã đổi mà người học chưa gõ tiếp (mục 2.2).

### 5.4. Trạng thái biên

| Trạng thái | Hiện gì | Đi tiếp |
| --- | --- | --- |
| Đang tải | Dữ liệu trên máy hiện ngay; chỉ báo nhỏ, không nhảy bố cục; chờ tối đa 15 giây | Nút **Huỷ**; vẫn gõ và lưu được |
| Mất mạng, `file://` | Chỉ tầng 1, OEWN, IPA theo mục 2.4. Ẩn MW và GOV.UK; **giữ link ngoài và ô dán câu**. **Không báo lỗi đỏ** | Lưu bình thường |
| Một nguồn mạng lỗi | Hiện phần lấy được; **không đệm** lượt thiếu nguồn | Lần sau tự tra lại |
| Bản Việt quá 12 giây | Hiện bản Anh, `status.missing: ['vi']`; không đệm | Lần sau tự tra lại |
| Tra lại không được nhưng còn đệm (kể cả `pv` cũ) | Hiện bản đệm, không báo lỗi đỏ | Lưu bình thường |
| Chưa có khoá MW | Không hiện thẻ MW, không cảnh báo; còn liên kết "Mở MW ↗" tự bấm | — |
| Khoá MW sai | "Khoá MW không hợp lệ cho bộ này" trong thẻ MW | Quay về Nguồn mở |
| Chỉ có nghĩa OEWN | Không chọn sẵn nghĩa nào | Người học tự bấm |
| Thiếu nghĩa Việt | Chế độ `'vi'`: lấy nghĩa Anh, có ô gõ nghĩa Việt | Bấm ở nhóm "chưa khớp" hoặc gõ |
| Không tìm thấy gì | "Chưa có trong từ điển", nút tra trực tuyến (nếu được), ô dán câu | Tự gõ nghĩa |
| Từ đã có, cùng từ loại | Chip "Đã có · v." | Mở thẻ cũ (phụ: vẫn thêm) |
| Từ đã có, khác từ loại | Chip trung tính "Đã có n." | Thêm thẻ riêng, theo mục 4.1.1 đặc tả nâng cấp |
| Sửa bị đổi ở cửa sổ khác | Đối chiếu **từng trường** thay vì một đoạn chữ (`forms.js:40`–`:50`) | Chọn từng trường rồi lưu |
| Thi thật | Không ô tra, không phím, đóng ngay nếu đang mở (`TA.router.isExamLocked()`), tĩnh hoàn toàn (Q4) | — |

### 5.5. Phím

Chỉ chạy khi tiêu điểm nằm trong ô tra hoặc hộp; chặn sự kiện lan ra màn ôn.

| Phím | Ô tra | Hộp Thêm / Sửa |
| --- | --- | --- |
| `Enter` | **Lưu** (bấm lần hai: bỏ lưu, theo mục 4.1.2 đặc tả nâng cấp); bỏ qua khi tiêu điểm ở nút Đóng hoặc nút điều khiển phụ | **Thêm từ** (hộp Sửa: Lưu thay đổi `[CHỐT THÊM]`); trong `<textarea>` là xuống dòng |
| `Ctrl+Enter` | — | **Lưu & thêm từ khác** |
| `1` `2` `3` | Chọn nghĩa | Chọn nghĩa (chạy `planFill`) |
| `R` | Nghe | Nghe |
| `K` | Đã biết | — |
| `Esc` | Đóng, trả tiêu điểm | Đóng; còn chữ gõ dở thì hỏi |
| `Alt+M` | Mở ô tra (thay cho bật cửa sổ ngoài) | — |

`1`–`3`, `R`, `K` không chạy trong ô nhập hay khi giữ `Ctrl`/`Alt`/`Meta`. **Mọi phím `Enter` bỏ qua khi `isComposing` hoặc `keyCode === 229`** (bộ gõ Telex), bỏ qua `e.repeat`.

Trong ô tra, phím `Enter` **bỏ qua** khi tiêu điểm đang nằm trên nút `Đóng` (`×`) hoặc nút điều khiển phụ (tab từ loại, nút nghe, công tắc Việt/Anh, chọn nguồn, Xem thêm, Dán câu, liên kết, `<summary>`): lúc đó `Enter` chỉ kích hoạt đúng nút ấy, không lưu thẻ. Phím `K` chỉ chạy khi tiêu điểm nằm **bên trong ô tra**.

### 5.6. Chuyển động và tiếp cận (chuẩn Emil, WCAG 2.2 AA)

- `var(--ease-out)`, `--dur-1` cho ô tra, `--dur-2` cho ngăn kéo, tối đa 300 ms, chỉ `transform`/`opacity`; đóng nhanh hơn mở. Ô tra mở từ phía chữ được bôi đen.
- Đổi tab, phím tắt, thao tác lặp: **không chuyển động**. Nút nhấn `scale(0.97)`. `:hover` đổi hình nằm trong `@media (hover: hover) and (pointer: fine)`.
- Tắt chuyển động theo `prefers-reduced-motion` và `data-motion="off"`; ẩn khi in.
- Vùng bấm ≥ 24×24 px; nút 40 px (nhỏ 32 px), cảm ứng 44 px. Tương phản ≥ 4,5:1 cả sáng và tối. Chỉ dùng token trong `css/tokens.css`. `:focus-visible` 2 px `var(--accent)`.
- Ô tra là `role="dialog"` có nhãn; tab từ loại là `tablist`; cập nhật đọc qua `TA.ui.announce`; chữ tiếng Anh có `lang="en"`; trạng thái không chỉ dựa vào màu.
- Không cuộn ngang ở 375 px kể cả chuỗi 200 ký tự không dấu cách (`overflow-wrap: anywhere`); ô nhập trên cảm ứng cỡ chữ 16 px.

---

## 6. Bảo mật mạng, CSP, dữ liệu và hợp đồng

### 6.1. Mạng và CSP

- **Không thêm máy chủ nào vào `ALLOWED_HOSTS`** (`tools/lib/wikimedia.mjs:9`): danh sách đó dùng chung cho CLI, MCP, tìm ảnh. Tạo máy khách riêng bằng tham số `hosts` sẵn có (`:80`):

  | Máy khách | `hosts` | Thiết lập |
  | --- | --- | --- |
  | MW | `www.dictionaryapi.com`, `media.merriam-webster.com` | `minIntervalMs: 250`, `timeoutMs: 8000`, `maxRetries: 0` |
  | Câu trích | `www.gov.uk` | như trên |

- **CSP giữ nguyên hoàn toàn**: `media-src` (`tools/lib/public.mjs:46`) và `connect-src` (`:49`).
- Wiktionary Anh và Việt gọi **song song** (hiện tuần tự, `tools/lib/dict-online.mjs:107`–`:108`). Giữ giãn 6 giây.
- Máy chủ chốt hạn gọi Wiktionary ở **12 giây** (trang chờ 15 giây). Bản Việt treo hoặc lỗi thì vẫn trả bản Anh đã lấy được, kèm `status.missing: ['vi']`, không làm hỏng cả lượt tra; lượt thiếu nguồn không được đệm. `[CHỐT THÊM]` 12 giây là hạn tổng tính từ lúc máy chủ nhận yêu cầu, gồm cả lúc chờ giãn và bước theo `alt sp`. Máy khách hiện mặc định `timeoutMs = 30000`, `maxRetries = 2` (`tools/lib/wikimedia.mjs:80`).
- Kiểm `pos` theo danh sách cố định `'' n v adj adv prep conj phr` (hiện chỉ cắt 5 ký tự, `tools/server.mjs:906`). `~govuk` chỉ do máy chủ tự ghi.
- MW và GOV.UK là **dịch vụ mạng mới**: người học đã đồng ý (mục 8, câu 1 và 2); điều kiện gọi vẫn theo mục 2.5 và 3.2.

### 6.2. Khoá cá nhân

- Tệp `du-lieu/.mw-key`, nhận thêm `.mw-key.txt` (Notepad hay tự thêm đuôi và Windows giấu đuôi tệp). Mỗi dòng `learners=…` hoặc `collegiate=…`, `#` là chú thích. Đọc theo mẫu `readDatamuseKey` (`tools/lib/dict-online.mjs:25`), **đọc lại mỗi lần tra**.
- **Người học tự tạo tệp. Không có ô nhập khoá trong trang.** Trình duyệt chỉ nhận `hasKey: true/false`.
- Khoá chỉ đi trong tham số truy vấn tới `www.dictionaryapi.com`.
- `du-lieu/.datamuse-key` giữ như cũ, chỉ còn CLI/MCP dùng (mục 4.6). Nếu sau này làm Guardian: `du-lieu/.guardian-key`, cùng luật.
- Test bắt buộc: khoá **không có** trong phản hồi, nhật ký, lời lỗi, SQLite, sao lưu, gói phát hành. Agent không đọc `du-lieu/`; test dùng thư mục dữ liệu tạm và khoá giả.

### 6.3. Dữ liệu: giữ `SCHEMA = 4`

Mọi trường đều tuỳ chọn, thiếu thì như cũ.

| Trường | Ý nghĩa |
| --- | --- |
| `vocab[].meaningLang: 'en'` | Ô Nghĩa là tiếng Anh. Chỉ đặt khi ô Nghĩa thực sự được điền mới bằng nghĩa Anh (mục 2.2). Xoá ở **mọi** đường ghi, sửa hoặc nối thêm nghĩa Việt |
| `dict.senses[].viSource` | Cặp Anh–Việt lấy từ hai nguồn (`source` là nguồn của `en`) |
| `contexts[].source` | Thêm `kind: 'press'`, `url`, `outlet`, `title`, `published`, `license`, `origin: 'auto' \| 'pasted'`. Câu dán: `published` là năm; câu GOV.UK: ngày cập nhật trang. Làm sạch theo bảng dưới |
| `settings.dict.fillMode` | `'vi' \| 'en'`, mặc định `'vi'` |

**Sửa cùng lúc; thiếu một chỗ là mất dữ liệu trong im lặng:**

| Chỗ | Việc |
| --- | --- |
| `js/domain/vocab.js:17` (`add`) | Giữ `meaningLang` |
| `js/domain/vocab.js:76` (`addSense`, nối nghĩa bằng `; `) | Nối thêm nghĩa Việt thì xoá `meaningLang` |
| `js/domain/vocab.js:634` (nhập tệp, chế độ `fill`) | Điền nghĩa Việt vào ô trống thì xoá `meaningLang` |
| `js/features/shared/forms.js` (lưu hộp Thêm / Sửa) | Người học tự sửa nghĩa hoặc chọn nghĩa Việt thì xoá `meaningLang` |
| `js/domain/vocab.js:735` (`dictOf`) | Giữ `viSource` |
| `js/domain/vocab.js:11` (`DICT_SOURCES`) | Thêm `nhip-toeic`, `wikidata` |
| `tools/lib/dict.mjs:249` (`DICT_SOURCES`) | Thêm `nhip-toeic`, `wikidata` |
| `js/core/store.js:154` (`cleanSettings` đang dựng lại `st.dict` với đúng hai khoá) và `defaultSettings()` | Thêm `fillMode` |
| `content/schema/session.schema.json:109`, `:125`, `:153`, `:168` | Thêm hai nguồn mới vào bốn `enum`; khai `viSource` trong `senses` |
| `js/features/shared/dict-view.js:11` | Nhãn cho `wikidata` |
| `js/features/mw.js:16` | Địa chỉ Learner's đã chuyển sang `www.britannica.com/dictionary/` |

`[CHỐT THÊM]` câu ví dụ lấy từ Từ điển Hình ảnh ghi `source: 'tai-lieu'`.

**Làm sạch `contexts[].source`** khi thêm câu, trong `normalize()` và khi khôi phục sao lưu (`contexts` chưa có trong mã, mục 7.1). Giới hạn độ dài và cách xử lý giá trị lạ là `[CHỐT THÊM]`.

| Trường | Luật |
| --- | --- |
| `kind` | `session`, `exam`, `dictation`, `lookup`, `user`, `press`; giá trị lạ đổi thành `user` |
| `url` | Chỉ `https`, qua `TA.util.normalizeLink`, ≤ 2.000 ký tự; hỏng thì bỏ riêng `url`, giữ câu. Với `origin: 'auto'` phải thuộc `www.gov.uk` |
| `outlet`, `title` | Bỏ ký tự điều khiển, gộp khoảng trắng, ≤ 80 và ≤ 160 ký tự |
| `published` | `YYYY` (câu dán) hoặc `YYYY-MM-DD` (GOV.UK); khác thì bỏ |
| `license` | Chỉ `'OGL-3.0'`, và chỉ khi `origin: 'auto'` |
| `origin` | `'auto'` hoặc `'pasted'`; khác thì bỏ. Nhãn "Văn bản chính phủ Anh" chỉ hiện khi `origin: 'auto'` |
| Khoá khác | Chỉ giữ khoá có ở mục 3.2 đặc tả nâng cấp và bảng này |

### 6.4. Che đáp án theo nội dung nghĩa

Bất kể `meaningLang` (tránh lộ đáp án cả khi thẻ nghĩa Anh được nối thêm nghĩa Việt khiến `meaningLang` bị xoá theo mục 6.3):

- Thẻ ngược (`js/features/review.js:225`) **luôn** thay mọi dạng của từ đích xuất hiện trong `meaning` bằng `____`.
- `[CHỐT THÊM]` dòng gợi ý của thẻ điền chỗ trống (`js/features/review.js:243`) và mọi chỗ mới dùng `meaning` làm câu hỏi (dòng "Ý cần" của Pha 3) cũng **luôn** che như vậy.

Riêng khi `meaningLang === 'en'`:

- Đặt `lang="en"` trên phần nghĩa câu hỏi.
- **Không tính là "có nghĩa Việt"** cho tầng 3 của Pha 3 (mục 4.3.1 đặc tả nâng cấp).

### 6.5. Hợp đồng JSON `view`

Ranh giới giữa hai gói việc. `view` chỉ để **hiển thị**, không đi qua `dictOf`.

```js
// GET /api/dict?w=address&pos=v&online=1 → { word, cached, view }
view = {
  word: 'address', lemma: 'address',
  tabs: ['v', 'n'],                       // ≤ 3, từ loại đang chọn đứng đầu
  level: { cefr, tsl, bsl, gb, ngsl, nawl } /* thiếu thì bỏ khoá */,
  pron: { us: '', uk: '', safe: false,    // safe=false: không tự điền
          usSource: '', ukSource: '',     // 'wiktionary' | 'cmudict' | 'britfone'  [CHỐT THÊM]
          byPos: { v: { us, uk, safe } } },                                   // [CHỐT THÊM]
  senses: [{ pos, en, enSource, vi, viSource, labels: [],
             example: { en, vi, source } /* hoặc null */ }],                  // ≤ 6 mỗi từ loại
  looseVi: [{ pos, vi, source }],
  extra: { forms /* hình dict.forms, có source */, family: [{ word, pos }],
           synonyms: [], antonyms: [], collocations: [{ text, source }] },
  status: { online: 'none' | 'cache' | 'network', missing: ['vi'] }, // nguồn chưa trả lời
}
```

- Phản hồi vượt 8 KB thì bớt từ loại cuối trước, cắt **đồng bộ**: từ loại bị bớt không còn trong `tabs`, `senses`, `looseVi`, `pron.byPos` hay phần `extra` riêng của nó `[CHỐT THÊM]`.
- Thẻ lưu: `card.dict = { retrieved, senses: [nghĩa đã chọn], forms, family, examples: [1 câu], level }`. Ngày `retrieved` do trang đặt.

---

## 7. Kế hoạch triển khai, kiểm thử, `DONE MEANS`

### 7.1. Phụ thuộc vào đặc tả nâng cấp

`main` `b157420` **chưa có** `js/features/shared/lookup-card.js`, `contexts[]` (mục 3.2) và `state.knownWords` (mục 3.4). Ô tra, nút "Đã biết" và ô dán câu cần cả ba. Nên làm Pha 1 của đặc tả nâng cấp trước hoặc cùng lúc. Nếu làm đợt này trước, Gói A phải làm luôn mục 3.2 (`contexts`) và 3.4 (`knownWords`, đủ mọi chỗ ở bảng của mục đó) trước khi Gói B bắt đầu phần ô tra.

### 7.2. Hai gói

| Gói | Tệp sở hữu | Xong khi |
| --- | --- | --- |
| **A. Dữ liệu** | `js/domain/dict-rank.js`, `js/domain/dict.js`, `js/domain/vocab.js`, `js/core/store.js`, `tools/lib/*`, `tools/server.mjs`, schema | `view` đúng hợp đồng; test 8 lỗi, `pv`, khoá, hạn lưu |
| **B. Giao diện** | `js/features/**`, `css/` (`css/dict.css`), `index.html` | Một chạm, hoàn tác, 375 px, khoá khi Thi thật. Dùng `view` giả trong lúc chờ A |

`[CHỐT THÊM]` Gói A được thêm đúng một dòng `<script>` cho `dict-rank.js` vào `index.html` và một mục vào `FILES` (`tools/test.mjs:29`), để test "nạp đủ mọi tệp `js/`" không trượt. Mỗi gói sửa test của phần mình.

**Chuyển tiếp hợp đồng `/api/dict`:** Gói A thêm `view` nhưng **giữ lại khoá cũ `merged`** (cùng `core`, `online`, `cached`, vì `js/features/shared/word-tools.js:81` đọc cả bốn) cho tới khi Gói B xong, hoặc gộp hai gói chung một PR. Bỏ khoá cũ, áp trần 8 KB và sửa hai test `/api/dict` (mục 7.4) là việc cuối.

Cả bốn câu hỏi đã chốt (mục 8), không còn phần nào chờ duyệt. Riêng thẻ MW cần người học tự đăng ký khoá; chưa có khoá thì thẻ ẩn (mục 5.4).

### 7.3. Hạn lưu

| Nguồn | Lưu ở đâu | Hạn |
| --- | --- | --- |
| Wiktionary Anh/Việt, Wikidata | `dict_cache` | 180 ngày và đúng `pv`; chỉ đệm khi **đủ** nguồn trả lời |
| GOV.UK | `dict_cache`, `pos` = `~govuk` | 180 ngày và đúng `pv` |
| Merriam-Webster, chữ | RAM của trang, không đĩa | Tới khi tải lại trang |
| Merriam-Webster, âm thanh | RAM của máy chủ, ≤ 10 tệp, không đĩa | ≤ 60 giây (mục 2.5) |
| Guardian (nếu sau này làm) | RAM của trang, không đĩa | ≤ 24 giờ |
| Wordnik | Không dùng | 0 |

### 7.4. Ma trận kiểm thử

Tất cả **offline 100%**: `NHIP_NET_FIXTURE` (CLI, MCP) hoặc `fetch` tiêm qua `dictNet` (máy chủ). `fixtureFetch` (`tools/lib/wikimedia.mjs:385`) phải thêm Wikidata, GOV.UK, MW (cả ca `text/plain` và MP3). Dữ liệu MW giả **tự bịa theo cấu trúc**, không chép nội dung thật.

**Test cũ phải sửa:**

| Test | Vì sao |
| --- | --- |
| `tools/tests/dict-app.test.mjs:413` | Khoá luật `planSense` → viết lại cho `planFill` |
| `tools/tests/dict-app.test.mjs:536` | `/api/dict` không còn trả `merged` (sau khi Gói B xong, mục 7.2) |
| `tools/tests/server.test.mjs:278` | `/api/dict` trả `view`; bỏ `core`/`online`/`merged` sau khi Gói B xong (mục 7.2) |
| `tools/tests/datamuse-key.test.mjs:202` | `/api/dict?online=1` không gọi Datamuse nữa: khẳng định **0** yêu cầu tới `api.datamuse.com` |

**Test mới hoặc bổ sung:**

| Mảng | Canh điều gì |
| --- | --- |
| Tách câu | 16 ca ở mục 3.5 |
| Lọc và xếp hạng | Hai hồ sơ; kho học tập và câu dán được miễn; trọng số mục 4.3; `LIMITS` |
| 8 lỗi bộ đọc | Một ca mỗi lỗi ở bảng 4.2; ghép 2A ở ngưỡng Jaccard 0,25; nghĩa 2B không đứng cạnh nghĩa Anh chưa khớp; 2C chỉ danh từ |
| `pv` | Thiếu hoặc khác `pv` thì tra lại, ở cả máy chủ lẫn `lookupOnline`; lượt thiếu nguồn không được đệm |
| `/api/dict` | ≤ 8 KB; `pos` lạ bị loại; bản Việt lỗi vẫn trả bản Anh |
| `planFill`, `fillMode` | Năm luật (mục 2.2), gồm cả lúc nào đặt `meaningLang`; `Huỷ` không đổi gì; Hoàn tác; chỉ OEWN thì không chọn sẵn |
| IPA | `record` mất mạng để trống; một từ loại thì điền; nguồn ghi đúng |
| Khoá và CSP | Khoá giả không lộ ở phản hồi, log, lỗi, SQLite, sao lưu, gói; `APP_CSP` không đổi; `.mw-key.txt` đọc được |
| Proxy MW | `f` sai mẫu bị từ chối; luật `bix`/`gg`/số/chữ đầu; > 512 KB bị từ chối; `audio/mpeg`, `no-store`; không gắn khoá; không ghi `dict_cache`; không gọi khi chỉ tra nguồn mở |
| GOV.UK | 1 lượt tìm + ≤ 4 trang; đệm `~govuk`; nhãn và ghi công |
| Dữ liệu | `meaningLang` và che `____`; `dictOf` giữ `viSource`, nguồn mới; `fillMode` sống qua `cleanSettings`; sao lưu cũ khôi phục nguyên; thẻ cũ 30 nghĩa không bị cắt |

**Tám ca bắt buộc thêm:**

1. Bản Việt treo 30 giây: sau 12 giây trả bản Anh kèm `status.missing: ['vi']`, không đệm.
2. Đệm mang `pv` cũ và mất mạng: vẫn trả dữ liệu đệm cũ, không trả 502.
3. Mất mạng nhưng còn đệm hợp lệ: trả đệm, không có yêu cầu mạng nào.
4. Điền, người học gõ tiếp, rồi bấm Hoàn tác: phần chữ mới gõ không mất.
5. Câu dán không chứa dạng nào của từ đích: vẫn lưu, không được chọn làm thẻ điền chỗ trống.
6. Thêm câu thứ 6 vào `contexts[]`: còn 5 câu; bỏ câu chưa `confirmed` cũ nhất, hết loại đó mới bỏ câu đã duyệt cũ nhất.
7. Cắt bớt từ loại để giữ phản hồi ≤ 8 KB: `tabs`, `senses`, `looseVi`, `pron.byPos` cắt đồng bộ.
8. `/api/mw/audio` với `Range` (kiểu Safari, `bytes=0-1`): `206`, `Content-Range` đúng; khoảng ngoài tệp trả `416`; MW chỉ bị gọi một lần.

**Kiểm chung:**

```bash
node --test tools/tests/<tệp>.test.mjs      # khi đang sửa
npm run check                                # một lần, cuối mỗi gói
engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode
node tools/server.mjs --data .tmp/du-lieu    # thử tay, không đụng dữ liệu thật
```

Thử tay thêm: chuỗi 200 ký tự, bộ gõ Telex, Thi thật khi ô tra đang mở, 375 px sáng và tối. Mở Edge ẩn, kể cả qua Playwright, luôn kèm `--disable-features=AutofillAiWalletPrivatePasses`.

### 7.5. Chi tiết chốt thêm so với bản chốt

Các mục đánh dấu `[CHỐT THÊM]`: thời điểm tính và đệm IPA (2.4); hình phản hồi `/api/mw` (2.5) và `/api/press` (3.2); luật in hoa chỉ cho `press` (3.4); cách gộp và dùng nhóm "chưa khớp" (4.1); `buildView` dùng chung (5.2); ẩn gì khi xem MW, tên nút (5.3); hai ô ở nhóm trường 4 (5.3); `Enter` ở hộp Sửa (5.5); nguồn của ví dụ Từ điển Hình ảnh (6.3); che thêm ở `review.js:243` (6.4); giữ âm thanh MW trong RAM cho `Range` (2.5); 12 giây là hạn tổng (6.1); giới hạn khi làm sạch `contexts[].source` (6.3); trường phụ của `pron` và cách bớt khi quá 8 KB (6.5); ngoại lệ tệp của Gói A (7.2). Người duyệt đổi được mà không ảnh hưởng các quyết định chính.

### 7.6. `DONE MEANS`

- [ ] `npm run check` đạt; `ui-smoke.py --file-mode` đạt ở 1366, 1920, 375 px, sáng và tối.
- [ ] 8 lỗi bộ đọc, 16 ca tách câu và 8 ca bắt buộc thêm (mục 7.4) có test xanh; 4 test cũ đã cập nhật, không xoá.
- [ ] `/api/dict` ≤ 8 KB sau khi đã bỏ khoá cũ (mục 7.2); không còn gọi Datamuse; ngày hạn đã sửa ở mọi chỗ mục 4.6.
- [ ] Lưu một từ có nghĩa: 1–2 bấm; hoàn tác được; không tự ghi Ghi chú.
- [ ] CSP và `ALLOWED_HOSTS` không đổi; không lộ khoá; không chữ MW nào nằm trên đĩa.
- [ ] Sao lưu cũ khôi phục nguyên; mở `file://` tra, dán câu, lưu được, không có yêu cầu mạng.
- [ ] Không thêm dependency; mã lọc câu đã ở `js/domain/` trước khi chạy `clean`.
- [ ] `huong-dan.html`, `CHANGELOG.md`, `docs/agent/dong-bo.md`, trang `#/nguon`, một dòng ở bảng Trạng thái của `docs/ke-hoach.md` đã cập nhật; người học dùng thử và đồng ý trước khi gộp.

---

## 8. Bốn quyết định đã chốt

**Đã chốt bởi người học (A, A, A, A)** ngày `2026-12-31`.

**1. Merriam-Webster: A.** Xem trực tiếp trong RAM: thẻ MW thay chỗ nguồn mở, form bên cạnh chỉ hiện ô Từ và Từ loại, nghe qua proxy `/api/mw/audio`, không lưu chữ MW. Đồng thời gửi thư xin MW quyền lưu cá nhân (người học tự gửi). Không chọn: chỉ mở trang MW (B); lưu chữ MW vào thẻ (C).

**2. Ví dụ báo chí: A.** Dán câu và link cho mọi báo, kèm lấy tự động từ GOV.UK (OGL v3.0, ghi rõ "Văn bản chính phủ Anh"). Tầng 3: 1 câu mặc định, mở hết tối đa 2; ưu tiên đã dán → bài học → GOV.UK. Không chọn: chỉ ô dán (B); thêm danh sách bài Guardian (C).

**3. Kiểu điền nghĩa mặc định: A.** Ưu tiên nghĩa Việt (`fillMode: 'vi'`), thiếu thì điền nghĩa Anh (`meaningLang: 'en'`, che từ khoá trên cả thẻ ngược và thẻ điền chỗ trống). Không chọn: luôn điền nghĩa Anh (B).

**4. Lô thử 50 từ nghĩa Việt (`v7-4`): A.** Mở lại lô 50 từ: ưu tiên 13 từ TOEIC mẫu còn thiếu (`address`, `reserve`, `account`, `board`, `charge`, `claim`, `issue`, `post`, `schedule`, `tender`, `reimbursement`, `résumé`, `waive`) và 37 từ TSL đầu bảng chưa có. PR riêng, chấm mù như mục 7 của đặc tả nâng cấp. Không chọn: chỉ dựa vào Wiktionary và tự gõ (B).

### Chưa kiểm

- Phản hồi thật của MW Learner's (chưa có khoá). Proxy MP3 và cách hiểu "automated" đều là `[SUY]`; nên hỏi luôn trong thư gửi MW, cùng quyền kèm logo trong gói Nhịp.
- Trọng số xếp hạng và ngưỡng 12 chưa có người thứ hai chấm. `parseViWiktionaryV2` mới có thuật toán, chưa có bản chạy thử.
- Số câu GOV.UK đạt cho từng từ ngoài các từ đã thử (`negotiate`, `record`, `reimbursement` ra 0 câu trong 4 trang đầu).
- Ngoài 4 test ở mục 7.4, có thể còn test phải cập nhật (`dict.test.mjs`, `learner-dict.test.mjs`); chỉ biết khi chạy sau khi sửa.

---

## 9. Bổ sung Track B: Từ điển Anh–Việt offline, `/api/news`, `/api/translate`

- **`data/tu-dien-vi.js`** (nạp lười qua `TA.dict.ensureVi()`, phục vụ trong `PUBLIC` của `tools/lib/public.mjs`, không nhúng tĩnh trong `index.html`):
  - Nguồn nghĩa Việt: Wiktionary tiếng Anh qua kaikki.org (**CC BY-SA 4.0**); nguồn câu song ngữ: **Tatoeba (CC BY 2.0 FR)** kèm `credit` và `url` từng câu.
  - Khi giao diện nhận được `dict:vi` trên `TA.bus`, ô tra tự vẽ lại để hiện nghĩa Việt và câu Tatoeba (chạy cả `file://` lẫn chế độ máy chủ; thiếu tệp thì bỏ qua gọn).
  - Khi kết quả trực tuyến Wiktionary đã có nghĩa tiếng Việt thì truyền `vi = null` vào `TA.dict.lookupCore(...)` để tránh lặp. Khi chỉ có bản offline thì truyền `{ looseVi: core.looseVi }` vào `TA.dictRank.buildView(...)`.
  - Nghĩa suy ngược (`reverse: true`) mang nhãn nhẹ `suy ngược`. Câu Tatoeba trùng nguyên văn với ví dụ biên soạn `nhip-toeic` được loại bỏ.
- **`/api/news` & `/api/news/status`** (chỉ chế độ máy chủ, không gọi nền, không hiện trên `file://` hay khi Thi thật):
  - Nút **“Tải câu báo thật”** trong tab **Ví dụ thật** kèm bộ chọn nguồn (`Tất cả | VOA | Global Voices | Wikinews | Guardian`). Chỉ gọi `GET /api/news?w=<từ>&src=<nguồn>&online=1` khi người học bấm.
  - Khoá cá nhân The Guardian đặt tại `du-lieu/.guardian-key` (hoặc `.guardian-key.txt`); trạng thái hiển thị chỉ đọc ở **Cài đặt → Từ điển** qua `GET /api/news/status`.
  - Với mục có `ephemeral: true` (The Guardian): **ẩn** nút *“Dùng làm ví dụ”* và mọi nút dịch — chỉ hiển thị đọc tại chỗ kèm liên kết gốc (`TA.util.safeUrl`).
- **`/api/translate`** (MyMemory, chỉ chế độ máy chủ, chỉ gọi khi bấm, ≤ 500 byte UTF-8):
  - Nút **“Dịch nhanh (gợi ý máy)”** trong ô nháp nghĩa của ngăn **Tra nhanh**. Kết quả luôn mang nhãn **“Gợi ý dịch máy (MyMemory)”** kèm nút **“Điền vào ô nghĩa”** (không tự lưu, không gắn nhãn nội dung lớp).
  - Báo rõ bằng tiếng Việt khi gặp `429` (hết lượt miễn phí hôm nay), `403 online-off` hoặc lỗi mạng.

## Phụ lục A. Tệp nghiên cứu đã dùng

Nằm trong `.tmp/nghien-cuu-tu-dien/` (bị `clean` xoá): `01` từ điển Anh uy tín, `02` nguồn mở Anh–Việt, `03` ví dụ báo và lọc câu, `04` thiết kế lại UX, `05` bản chốt kiến trúc. Muốn giữ lâu dài thì chuyển vào `docs/luu-tru/` khi người học đồng ý.

## Phụ lục B. Mã lọc câu và tách câu (bản nháp đã chạy thử)

Chép nguyên từ báo cáo `03`, mục 3.5. **Đây là hồ sơ `press`.** Khi đưa vào `dict-rank.js`: đổi sang IIFE, tách hồ sơ `dict` theo mục 3.4, đối chiếu 16 ca ở mục 3.5.

```js
const TITLE = new Set('mr mrs ms mx dr prof sr jr st mt gen sen rep gov rev hon capt lt col sgt fr messrs vs v e.g i.e cf viz approx'.split(' '));
const NUMREF = new Set('no nos fig p pp vol ch art sec para reg cl'.split(' '));
const MAYBE = new Set('inc ltd co corp plc llc llp bros etc al a.m p.m u.s u.k e.u u.n jan feb mar apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat sun ave rd blvd dept est min max tel ext'.split(' '));
const CLOCK_TAIL = /^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|^(January|February|March|April|May|June|July|August|September|October|November|December|GMT|BST|UTC|EST|EDT|ET|PT)\b/;
const STARTER = /^["“‘'(\[]*(The|A|An|It|He|She|They|We|You|I|This|That|These|Those|There|In|On|At|For|But|And|So|If|When|While|However|Our|Its|Their|His|Her|As|To|After|Before|Please|All|Each|Some|Many|Most|No|New)\b/;
const END = /([.!?…]+)(["”’')\]]*)(\s+)/g;

export function splitSentences(text) {
  const out = [];
  for (const block of String(text || '').replace(/\r/g, '').split(/\n+/)) {
    const line = block.replace(/[\u00a0\s]+/g, ' ').trim();
    if (!line) continue;
    let start = 0, m;
    END.lastIndex = 0;
    while ((m = END.exec(line))) {
      const after = line.slice(m.index + m[0].length);
      if (!/^["“‘'(\[]*[A-Z0-9£$€]/.test(after)) continue;
      if (m[1] === '.') {
        const tok = (/([A-Za-z.]+)$/.exec(line.slice(start, m.index)) || [])[1] || '';
        const t = tok.toLowerCase().replace(/^\.+/, '');
        if (TITLE.has(t)) continue;
        if (NUMREF.has(t) && /^\d/.test(after)) continue;
        if (/^[A-Z]$/.test(tok) && tok !== 'I') continue;
        if ((t === 'a.m' || t === 'p.m') ? CLOCK_TAIL.test(after) : (MAYBE.has(t) || /^([a-z]\.)+[a-z]$/.test(t)) && !STARTER.test(after)) continue;
      }
      out.push(line.slice(start, m.index + m[1].length + m[2].length).trim());
      start = m.index + m[0].length;
    }
    const rest = line.slice(start).trim();
    if (rest) out.push(rest);
  }
  return out;
}

const BIZ = /\b(offices?|compan(?:y|ies)|business(?:es)?|meetings?|clients?|customers?|suppliers?|schedules?|flights?|hotels?|airports?|reports?|budgets?|contracts?|managers?|employees?|employers?|staff|departments?|projects?|deliver(?:y|ies)|shipments?|orders?|invoices?|receipts?|conferences?|services?|polic(?:y|ies)|payments?|emails?|documents?|sales|fees?|costs?|deadlines?|products?|venues?|expenses?|refunds?|applicants?|warehouses?|salar(?:y|ies)|tax(?:es)?|VAT|goods|accounts?|banks?|insurance|warrant(?:y|ies)|travel|trips?|bookings?|reservations?|agreements?|proposals?|training|interviews?|markets?|revenue|profits?)\b/gi;
const BLOCK = /\b(kill(?:s|ed|ing)?|murder\w*|dead|death toll|shoot(?:ing|s)?|shot dead|bomb\w*|war|troops|missiles?|terror\w*|rape\w*|abuse\w*|suicide|massacre|genocide|election|ballot|parliament|MPs?|Trump|Biden|Putin|shock\w*|slams?|blasts?|outrage\w*|scandal|horror|thou|thee|thy|hath|doth|shalt|quoth|forsooth)\b/i;
// Phân biệt hoa thường để giữ "labour costs", "conservative estimate"
const PARTY = /\b(Labour (Party|MP|government)|Conservative (Party|MP|government)|Tory|Tories|Republicans?|Democrats?)\b/;
const DEPENDENT = /^["“‘']?(He|She|They|It|This|That|These|Those|Such|However|But|And|So|Also|Meanwhile|Instead|Otherwise|Then|Here|There)\b/;
const JUNK = /(https?:|www\.|@\w|_{2,}|\bclick\b|read more|sign up|cookie|\[|\]|\||•|…|\.\.\.)/i;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function gdexToeicV2(sentence, { forms = [], collocations = [] } = {}) {
  const s = String(sentence || '').replace(/\s+/g, ' ').trim();
  const no = (why) => ({ ok: false, score: -Infinity, why });
  const words = s.split(' ').filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length < 10 || words.length > 24) return no('độ dài');
  if (!forms.some((f) => new RegExp(`(?<![A-Za-z'’-])${esc(f)}(?![A-Za-z'’-])`, 'i').test(s))) return no('không có dạng từ đích');
  if (!/^["“‘']?[A-Z]/.test(s) || !/[.?!]["”’']?$/.test(s)) return no('mảnh cụt');
  const n = (re) => (s.match(re) || []).length;
  if (n(/\(/g) !== n(/\)/g) || n(/“/g) !== n(/”/g) || n(/"/g) % 2) return no('ngoặc lệch');
  if (JUNK.test(s)) return no('rác giao diện');
  if (BLOCK.test(s) || PARTY.test(s)) return no('chủ đề chặn');
  if (DEPENDENT.test(s)) return no('phụ thuộc câu trước');
  const proper = words.slice(1).filter((w) => /^["“‘'(]?[A-Z][a-z]/.test(w)).length;
  if (proper > 3) return no('quá nhiều tên riêng');
  if (n(/\d[\d,.]*/g) > 3) return no('quá nhiều số');
  if (words.some((w) => /^[A-Z]{6,}$/.test(w.replace(/\W/g, '')))) return no('chữ in hoa');
  let score = 10;
  score += Math.min(3, new Set((s.match(BIZ) || []).map((x) => x.toLowerCase())).size);
  if (words.length >= 12 && words.length <= 20) score += 2;
  if (collocations.some((c) => c.includes(' ') && s.toLowerCase().includes(c.toLowerCase()))) score += 3;
  score -= proper;
  score -= 2 * (s.match(/\b[A-Z]{2,6}s?\b/g) || []).filter((a) => !/^(VAT|UK|US|EU|HR|CEO|PDF|ID)s?$/.test(a)).length;
  if (/[();:]/.test(s)) score -= 1;
  return { ok: true, score, why: '' };
}

const bag = (s) => new Set(s.toLowerCase().match(/[a-z0-9]+/g) || []);
export function isDuplicate(a, b) {
  const x = bag(a), y = bag(b);
  const inter = [...x].filter((w) => y.has(w)).length;
  const na = [...x].join(' '), nb = [...y].join(' ');
  return inter / (x.size + y.size - inter || 1) >= 0.7 || na.startsWith(nb.slice(0, 40)) && Math.min(na.length, nb.length) >= 40;
}
```
