# Đặc tả nâng cấp học từ vựng cho Nhịp

- **Ngày viết:** 2026-12-31. **Nền mã:** `main` ở `b157420` (PR #86, `2.13.0`). Mọi `tệp:dòng` trong tài liệu này đọc từ đúng mốc đó.
- **Hướng đã chốt:** Hướng B, "Lộ trình đích TOEIC và bậc thang 3 tầng", 4 pha độc lập, khoảng 13–17 ngày làm việc.
- **Trạng thái:** người học đã chốt đặc tả và demo ngày 2026-12-31, sẵn sàng triển khai mã. Chưa sửa mã ứng dụng.
- **Thay thế:** tài liệu này thay bản nháp `docs/thiet-ke-hoc-tu-moi.md`. Tệp cũ vẫn để nguyên, chỉ chuyển vào `docs/luu-tru/` khi người học đồng ý.
- **Đi kèm:** [đặc tả Từ điển và Thêm từ](dac-ta-tu-dien-va-them-tu.md) bổ sung mục 3.2 và **thay một phần mục 4.1.2** của tài liệu này. Chỗ nào hai bên khác nhau về ô tra thì theo đặc tả Từ điển.
- **Nhãn bằng chứng:** `[GỐC]` đọc thẳng mã, dữ liệu hoặc trang gốc · `[THẤY]` tự bấm thử, có ảnh · `[BÁO]` nguồn thứ ba kể lại · `[SUY]` suy luận có căn cứ.

**Đọc phần nào?** Người học chỉ cần đọc mục 1 và mục 7. Người viết mã đọc từ mục 2 tới hết.

---

## 1. Tổng quan cho người học

### 1.1. Sau nâng cấp, việc học từ khác đi thế nào

1. **Gặp từ lạ khi đang đọc:** bôi đen từ, ô nghĩa hiện ngay tại chỗ, bấm một lần là lưu. Không còn cửa sổ trang web nhảy ra che mất bài.
2. **Từ mới được giới thiệu trước:** Nhịp cho xem từ, nghĩa, câu và nghe tiếng khoảng 15 giây. Vài thẻ sau mới hỏi lại. Không còn bị hỏi một từ chưa từng thấy.
3. **Nghỉ vài hôm quay lại không bị ngợp:** thẻ trễ được chia hai giỏ, thẻ mới tự dừng, từ nào quên mãi có chỗ riêng để chữa.
4. **Biết mình đang ở đâu trên đường tới TOEIC:** một bản đồ cho thấy bao nhiêu từ trong danh sách TOEIC đã vững, đang ôn, chưa gặp.
5. **Làm đề xong, từ sai tự gom lại:** bạn duyệt rồi mới thêm vào sổ.
6. **Mỗi từ đi qua ba tầng:** *Nhớ nghĩa*, *Hiểu trong câu Part 5*, *Tự viết ra được*. Tầng sau chỉ mở khi tầng trước đã chắc.
7. **Càng gần ngày thi, Nhịp càng bớt từ mới** và dồn sức cho từ đã học, nhất là từ bạn hay chọn nhầm.

**Những gì giữ nguyên:** toàn bộ từ đã lưu, ngày đến hạn của từng thẻ, cách chấm Quên/Nhớ, chạy không cần mạng. Mỗi thay đổi lớn đều có công tắc tắt trong Cài đặt.

**Một điều cần biết trước:** từ điển có sẵn trên máy hiện **chưa có nghĩa tiếng Việt**, trừ 100 từ Nhịp đã tự soạn `[GỐC]`. Với các từ còn lại, ô tra hiện nghĩa tiếng Anh và một ô để bạn gõ nghĩa Việt; để trống thì thẻ dùng nghĩa tiếng Anh. Muốn có sẵn nghĩa Việt cho nhiều từ TOEIC hơn thì phải soạn thêm; bạn đã duyệt lô thử 50 từ ngày 2026-12-31 (mục 7).

### 1.2. Trước và sau, theo 10 nhóm tính năng

| # | Nhóm | Trước (`main` `b157420`) và chỗ dở | Sau nâng cấp | Căn cứ |
| ---: | --- | --- | --- | --- |
| 1 | **Tra và lưu từ** (Pha 1) | Biểu tượng cạnh chữ bôi đen gọi `window.open` mở trang Merriam-Webster (`js/features/mw.js:228`), mất mạng thì chỉ báo lỗi (`js/features/mw.js:221`). Nút "+ Thẻ" mở biểu mẫu dài (`js/features/shared/selection-card.js:58`). | Ô tra ngay cạnh từ, đọc từ điển trên máy. Bấm **Lưu** một lần, bấm lần nữa để bỏ. Có **Đã biết** và **Hoàn tác**. Merriam-Webster còn là một liên kết tự bấm. | Chú giải khi đọc có ích, chú giải tiếng Việt hơn tiếng Anh (Yanagisawa và cộng sự, 2020, N = 3.802) `[GỐC]` |
| 2 | **Cách trả lời khi ôn** (Pha 3) | Mọi thẻ đều lật rồi tự chấm (`js/features/review.js:323`, `:329`). Bộ so chính tả `osa`, `isTypo` chỉ nằm trong chép chính tả (`js/domain/dictation-engine.js:411`, `:435`). | Có thẻ chọn từ kiểu Part 5 và thẻ gõ từ. Gõ lệch được chỉ chỗ lệch, gõ sai dạng từ được thử lại, bí thì có **Teach Me** lộ dần chữ. | Gợi ý từng nấc giúp sửa lỗi bền hơn (Finn và Metcalfe, 2010) `[GỐC]` |
| 3 | **Hai mặt của một từ** (Pha 1) | Chỉ tránh mở thẻ thêm đúng ngày vừa ôn thẻ chính (`js/domain/srs.js:131`). Khi cả hai mặt đã có lịch và cùng đến hạn thì hiện chung buổi (`js/domain/srs.js:178`), mặt này lộ đáp án mặt kia. | Mỗi ngày một từ chỉ hiện một mặt, mặt còn lại chờ hôm sau. | Cơ chế quen thuộc của Anki `[BÁO]` |
| 4 | **Ôn theo ý mình** (Pha 1) | "Luyện thêm" lấy cứng 20 thẻ gần đây (`js/features/review.js:42`). Không đánh dấu từ khó hay cho nghỉ ngay trên thẻ. Nhật ký không ghi thời gian phản xạ (`js/domain/srs.js:218`). | Lọc theo từ khó, từ hay nhầm, buổi học, loại từ rồi ôn, **không đụng lịch**. Có nút **Từ khó** và **Cho nghỉ** trên thẻ. | Người dùng các ứng dụng khác than mất quyền chủ động `[GỐC]` |
| 5 | **Gom từ sau khi làm đề** (Pha 2) | `contexts.js` chỉ hiện lại câu cũ chứa từ đã có trong sổ (`js/domain/contexts.js:87`), không gợi ý từ mới từ câu sai. | Khay gợi ý sau đề thi và chép chính tả: từ đáp án, từ chọn nhầm, cụm từ, cặp diễn đạt Part 7. Bạn duyệt từng từ. | Sửa lỗi "rất chắc mà sai" hiệu quả nhưng dễ tái phát sau một tuần (Butler và cộng sự, 2011) `[GỐC]` |
| 6 | **Biết mình đã thuộc bao nhiêu** (Pha 2) | Trang Từ vựng chỉ đếm từ trong sổ (`js/features/vocab.js:33`). Không có chỗ ghi "từ này tôi biết rồi", không so với danh sách TOEIC. | Thăm dò 2 phút và bản đồ phủ hai danh sách TSL (1.250 từ TOEIC), BSL (1.744 từ kinh doanh). Nút **Học 5 từ TSL tiếp theo**. | Phản hồi năng lực thật thay cho điểm thưởng (Deci và cộng sự, 1999) `[GỐC]` |
| 7 | **Lần đầu gặp từ mới** (Pha 1) | Thẻ mới trộn thẳng vào thẻ đến hạn (`js/features/review.js:50`), nên bị hỏi một từ chưa từng xem. | Xem trước khoảng 15 giây, sau ít nhất 3 thẻ khác mới hỏi. Không bắt đoán, không bắt đặt câu. | Ép viết ngay làm giảm nhớ từ (Barcroft, 2002, 2004, 2006) `[GỐC]` |
| 8 | **Từ viết giống nhau** (Pha 1) | `sameWord()` trả "trùng" ngay khi chữ giống nhau, trước khi xét loại từ (`js/domain/vocab.js:132`). `address` (địa chỉ) chặn `address` (giải quyết). | Tách theo loại từ và theo nhãn nghĩa. Mỗi nghĩa một thẻ, một lịch. | 378 trong 1.247 từ TSL của lõi có từ hai loại từ trở lên `[GỐC]` |
| 9 | **Chống bỏ cuộc** (Pha 1) | Thẻ mới vẫn nạp dù còn nhiều thẻ trễ (`js/domain/srs.js:180`). Không có chỗ chữa từ quên mãi, không có chế độ nghỉ. | Tự dừng thẻ mới khi quá 40 thẻ trễ, hai giỏ cứu trễ, Phòng khám từ hay quên, **Nghỉ** và **Ngày nhẹ**. | "Tường nợ thẻ" là lời chê lặp lại nhiều trong 1.814 nhận xét `[SUY]` |
| 10 | **Luyện sát đề** (Pha 3, 4) | Không có đáp án nhiễu, không có gợi ý lộ dần, không có phím nghe một tay, không ngắt cụm câu dài. | Nhiễu cùng loại từ kèm lời giải cả 4 đáp án; phím nghe `A` `S` `D` `Q`; ngắt cụm `/`; phần trăm hiểu bài; giảm từ mới theo ngày thi. | Trắc nghiệm có nhiễu cạnh tranh và có phản hồi giúp học (Little và cộng sự, 2012; Butler và Roediger, 2008) `[GỐC]` |

> **Giới hạn chung của bằng chứng:** các nghiên cứu trên chỉ được đọc ở phần tóm tắt, và chưa có thử nghiệm nào đo trực tiếp điểm TOEIC. Các con số 15 giây, 3 thẻ xen giữa, 40 thẻ trễ, 7 và 14 ngày là **lựa chọn thiết kế**, không phải kết quả nghiên cứu.

### 1.3. Khác bản nháp cũ ở sáu điểm

| # | Bản nháp `docs/thiet-ke-hoc-tu-moi.md` | Đặc tả này |
| ---: | --- | --- |
| 1 | Mô tả nhầm hai ứng dụng: nói Vocabulary.com không cho gõ, LingQ không hỏi lại từ sai | Đã thử lại và bỏ mọi lập luận dựa trên hai ý đó |
| 2 | Tin TSL có 1.247 từ | TSL 1.2 có **1.250** từ. Ba từ có dấu bị rơi do đọc sai mã hoá: `résumé` (hạng 26), `café` (105), `entrée` (714) |
| 3 | Thang 5 bậc, gõ ngay buổi đầu, **một lịch chung** cho mọi dạng câu | 3 tầng, **mỗi tầng một lịch riêng**, chỉ gõ ở tầng 3 |
| 4 | Chưa có phản biện độc lập, sót bốn bẫy giấy phép | Đã phản biện độc lập (13 đúng, 7 lệch nhẹ, 0 sai trên 20 mẫu). Bốn bẫy ghi ở mục 3.7 |
| 5 | Chưa đọc nhận xét người dùng thật | Đã đọc 1.814 nhận xét. Nợ thẻ và từ quên mãi lên ưu tiên Pha 1 |
| 6 | Không thấy ba lỗi gốc trong mã | Sửa cả ba: `sameWord()` chặn đồng tự, thiếu bước làm quen, vẫn nạp thẻ mới khi nợ nhiều |

---

## 2. Mục tiêu, triết lý bất biến, ngoài phạm vi

### 2.1. Mục tiêu đo được

| Mục tiêu | Hiện nay | Sau Pha 4 |
| --- | --- | --- |
| Số lần bấm để lưu một từ **đã có nghĩa Việt**, tính từ lúc ô tra mở | Phải qua biểu mẫu dài | 1 |
| Từ TSL có trong lõi từ điển | 1.247 / 1.250 | 1.250 / 1.250 |
| Từ TSL có phiên âm Anh–Anh | 1.008 / 1.250 (80,6%) | Mục tiêu ≥ 95%, ghi số đo thật vào PR |
| Từ mới bị hỏi trước khi được xem | Mọi từ mới | 0 (khi bật Làm quen) |
| Hai mặt của một từ hiện cùng ngày | Có thể xảy ra | 0 (khi bật chôn thẻ anh em) |

### 2.2. Triết lý bất biến

1. **Chạy offline 100%** ở cả `http://127.0.0.1` và `file://`. Không gọi mạng nền. Chỉ mở trang ngoài khi người học tự bấm.
2. **JavaScript cổ điển trong `window.TA`.** Không ES modules, không framework, không bước build mới, không dependency. Không GPL, LGPL, NC.
3. **Thi thật tĩnh hoàn toàn (Q4).** Không ô tra, không khay vớt từ, không phím nghe, không gợi ý. Mọi lớp nổi hỏi `TA.router.isExamLocked()` (`js/core/router.js:437`).
4. **Không trò chơi hoá:** không điểm kinh nghiệm, huy hiệu, bảng xếp hạng, trái tim, phạt đứt chuỗi. Đây là lựa chọn của Nhịp; bằng chứng về trò chơi hoá có hai chiều.
5. **Không ép tạo câu hay chép phạt ngày đầu** (*Barcroft*). Tự đặt câu chỉ là lời mời khi từ đã vững.
6. **Không gom từ đồng nghĩa, trái nghĩa vào cùng lượt học mới** (*Tinkham*, *Waring*).
7. **Không nhồi ảnh AI.** Ảnh, biểu tượng vẫn chỉ hiện ở mặt sau.
8. **Không bịa.** Thiếu nghĩa Việt thì nói thiếu. Lời giải nhiễu chỉ ghép từ dữ liệu có nguồn.
9. **Người học quyết.** Nhịp gợi ý; thêm từ, cho nghỉ, đổi lịch đều do người học bấm hoặc bật.

### 2.3. Ngoài phạm vi

- Kho bài đọc kiểu LingQ, ứng dụng điện thoại, đồng bộ qua mạng.
- Chấm nói tự động cho từ vựng; phát hiện âm cuối (`v7-2` vẫn hoãn).
- Bộ tối ưu tham số FSRS. Vẫn dùng 21 tham số mặc định hoặc tham số người học tự dán.
- Soạn nghĩa Việt cho 1.155 từ TSL còn lại (mục 7, quyết định riêng).
- Chép nội dung từ các ứng dụng đã nghiên cứu.

---

## 3. Kiến trúc dữ liệu, schema và đồng bộ

### 3.1. Quyết định: giữ `SCHEMA = 4`

`SCHEMA` ở `js/core/store.js:8` **không tăng**. Mọi trường mới đều tuỳ chọn, thiếu thì hiểu là mặc định.

- **Vì sao không tăng:** `backup.parse` từ chối tệp có schema lớn hơn bản đang chạy (`js/domain/backup.js:144`). Tăng lên 5 thì bản sao lưu mới không mở lại được bằng Nhịp cũ. Không trường nào ở đây cần tính lại dữ liệu cũ, nên không cần `migrations[5]`.
- **Sao lưu cũ:** khôi phục đủ, giữ nguyên `srs`, `cards`, `reviewLog`. `migrate()` luôn gọi `normalize()` (`js/core/store.js:251`), nên phần thiếu được điền ở đó.
- **Quay về bản Nhịp cũ:** `normalize()` giữ khoá lạ (`js/core/store.js:257`), nên thẻ và cài đặt mới không bị xoá. Riêng ở chế độ máy chủ, `importState` cũ chỉ ghi các khoá trong `META_KEYS` (`tools/lib/db.mjs:248`), nên khôi phục bằng bản cũ sẽ **mất `knownWords`**. Ghi điều này vào `CHANGELOG.md`.

### 3.2. Trường mới trên `state.vocab[]`

Mọi ngày viết `YYYY-MM-DD` theo giờ máy (`U.todayISO()`). Đặc tả Từ điển (mục 6.3) thêm `vocab[].meaningLang` và `dict.senses[].viSource`; làm cùng Pha 1.

| Trường | Kiểu | Mặc định khi thiếu | Ghi bởi | Pha |
| --- | --- | --- | --- | --- |
| `senseTag?` | chuỗi ≤ 40, ví dụ `"giải quyết"` | không có | Ô tra, biểu mẫu từ | 1 |
| `introDone?` | `true` | thẻ đã ôn: coi như đã làm quen; thẻ mới: chưa | Bước Làm quen | 1 |
| `hardFlag?` | `true` | không | Nút Từ khó | 1 |
| `leech?` | `{ flaggedAt, note, clinicCount, paused }` | không | `answer()`, Phòng khám | 1 |
| `contexts?` | tối đa 5 × `{ sentence, translation, source, confirmed, at }` | `[]` | Ô tra, khay vớt từ | 1 |
| `wrongChoices?` | tối đa 5 × `{ word, part, qid, at }` | `[]` | Chấm đề, thẻ Part 5 | 2 |
| `tier?` | `1 \| 2 \| 3` | tính lại từ lịch | `answer()` | 3 |
| `cards.context?` | lịch FSRS như `srs` | chưa mở | `answer()` | 3 |
| `cards.produce?` | lịch FSRS như `srs` | chưa mở | `answer()` | 3 |
| `badContexts?` | tối đa 20 khoá câu rút gọn | `[]` | Nút "Câu này có hai đáp án đúng" | 3 |

Quy tắc:

- `leech.note` ≤ 300 ký tự, `clinicCount` là số nguyên ≥ 0, `paused` là boolean.
- `contexts[].sentence`, `.translation` ≤ 260 ký tự. `source` là đối tượng `{ kind: 'session'|'exam'|'dictation'|'lookup'|'user'|'press', id?, title?, part?, qid?, seg?, start?, end?, url?, outlet?, published?, license?, origin?: 'auto'|'pasted' }`. Năm trường sau `end` dùng cho câu báo và GOV.UK; ý nghĩa và luật làm sạch đồng bộ với `docs/dac-ta-tu-dien-va-them-tu.md` mục 6.3. `confirmed` là `true` khi người học đã duyệt câu dùng được. Trùng câu (so chữ thường, gộp khoảng trắng) thì cập nhật, không thêm dòng.
- Đầy 5 câu thì bỏ câu **chưa** `confirmed` cũ nhất trước, rồi mới tới câu đã duyệt cũ nhất. `wrongChoices` đầy thì bỏ lỗi cũ nhất.
- `tier` **chỉ để hiển thị**. Mã luôn lấy giá trị từ `TA.srs.tierOf(item)`; giá trị đã lưu chỉ để công cụ ngoài đọc.
- Ở `file://`, dữ liệu nằm trong `localStorage` (`js/core/storage.js:13`) và chỉ có vài MB. Khi `TA.storage.main.bytes()` (`js/core/storage.js:16`) vượt 7 MB (đếm theo UTF-16), hàm thêm ngữ cảnh chỉ giữ 2 câu mỗi từ và nhắc sao lưu.

### 3.3. Ba tầng, ba lịch riêng

| Tầng | Lịch thật | Hỏi gì |
| --- | --- | --- |
| 1. Nhớ | `item.srs` (và `item.cards.listen` nếu bật thẻ nghe) | Nghe hoặc thấy từ, nhớ nghĩa |
| 2. Hiểu | `item.cards.context` | Chọn từ đúng cho câu, kiểu Part 5 |
| 3. Vận dụng | `item.cards.produce` | Gõ ra từ |

**Cấm trộn.** Một lượt trả lời chỉ ghi vào đúng một lịch. FSRS ước lượng độ bền từ lịch sử của *một* loại câu hỏi; trộn câu dễ với câu khó làm sai ước lượng.

Trong `js/domain/srs.js`:

```js
const EXTRA_KINDS = ['rev', 'listen', 'cloze', 'forms'];   // giữ nguyên: thẻ thêm người học chọn trong Cài đặt
const TIER_KINDS  = ['context', 'produce'];                // mới
const ALL_KINDS   = [...EXTRA_KINDS, ...TIER_KINDS];
```

> **Bẫy phải tránh.** `answer()` đổi loại thẻ lạ thành thẻ chính: `EXTRA_KINDS.includes(kind) ? kind : 'main'` (`js/domain/srs.js:196`). Quên đổi sang `ALL_KINDS` thì mọi lượt tầng 2, tầng 3 **lặng lẽ ghi đè lịch tầng 1**. Test đầu tiên của Pha 3 phải canh chỗ này. `kindOf` (`:91`), `forecast` (`:266`, để biểu đồ 14 ngày đếm cả thẻ tầng đang bật) và `encounters` (`:295`) đổi cùng lúc.

Các chỗ **không** đổi sang `ALL_KINDS`: `EXTRA_CARDS` trong `store.js:32` và `extraKind` (`srs.js:116`), vì đó là lựa chọn của người học; và `introducedToday` (`srs.js:140`), vì thẻ tầng có hạn mức riêng (mục 4.3.1).

`fsrs.js` không phải sửa: lịch sử thẻ đã lọc theo `kind`, `convertAll` duyệt mọi khoá của `cards` (`js/domain/fsrs.js:275`).

### 3.4. Vùng mới `state.knownWords`

```js
knownWords: {
  words: { [wordKey]: { at: 'YYYY-MM-DD', src: 'probe' | 'lookup' | 'review' | 'exam' } },
  probeDoneAt?: 'YYYY-MM-DD',
  probeEstimate?: { tsl: { low, mid, high }, bsl: { low, mid, high }, n, foils, at }   // 0..1
}
```

- **Khoá `wordKey` ở đây là `TA.known.key(word)`**, cùng luật với `coreKey` (`js/domain/dict.js:97`): chữ thường, NFC, **giữ dấu**. Không dùng `TA.vocab.wordKey` (`js/domain/vocab.js:193`), vì hàm đó bỏ dấu và làm `résumé` trùng `resume`.
- **Dùng map, không dùng mảng**: bộ gộp ba chiều `merge3` gộp được từng khoá của đối tượng (`js/core/remote.js:463`), nên hai cửa sổ cùng đánh dấu "Đã biết" không đè nhau.
- **Vùng này phải có từ Pha 1**, vì nút "Đã biết" của ô tra ghi vào đây. Pha 2 chỉ thêm thăm dò và bản đồ.

Các chỗ bắt buộc sửa, thiếu một chỗ là mất dữ liệu:

| Tệp | Việc |
| --- | --- |
| `js/core/store.js` | Thêm `knownWords: { words: {} }` vào `defaults()` (`:10`); thêm `cleanKnown()` và gọi trong `normalize()` (`:255`) |
| `tools/lib/db.mjs` | Thêm `'knownWords'` vào `META_KEYS` (`:29`). Thiếu: `applyOps` báo "khoá meta lạ" (`:278`) và từ chối cả gói thao tác |
| `tools/lib/db.mjs` | **Thêm `"knownWords"` vào chuỗi `body` của `assembleState` (`:314`–`:316`).** Hàm này ghép tay từng khoá, nên chỉ sửa `META_KEYS` thì ghi được nhưng **tải lại trang là mất** |
| `js/core/remote.js` | Không phải sửa: khoá gốc dạng đối tượng đã đi theo nhánh `meta` của `makeTracker` (`:152`). Phải có test chứng minh |
| `js/domain/backup.js` | `buildPayload` xuất cả `state`, không phải sửa. `parse()` (`:136`): `knownWords` có mà không phải đối tượng thì từ chối như các vùng khác |
| `tools/tests/server.test.mjs` | Thêm vòng ghi, dựng lại, xoá một từ (mục 6.1) |

CSDL cũ chưa có dòng `knownWords` trong bảng `meta`: `assembleState` trả `{"words":{}}`. Không cần đổi bảng SQLite.

`cleanKnown()`: bỏ khoá rỗng hoặc dài quá 60 ký tự, bỏ `__proto__`, `constructor`, `prototype`; `src` lạ đổi thành `'lookup'`; `at` hỏng thì bỏ mục; giữ tối đa 20.000 mục mới nhất.

### 3.5. Nhật ký ôn

Thêm hai trường tuỳ chọn vào bản ghi (`js/domain/srs.js:218`):

- `ms`: số nguyên `0..60000`, từ lúc thẻ hiện tới lúc người học **trả lời** (lật thẻ, chọn đáp án, nộp chữ gõ). Khác `seconds` hiện có, vốn tính cả thời gian đọc đáp án.
- `m`: `'flip' | 'mc' | 'type' | 'listen' | 'teach'`. `teach` là lượt có dùng Teach Me.
- `late?`: `1` khi lượt chấm không phải học lại (`!relearn`) thuộc giỏ **trễ lâu (> 7 ngày)**, để `buildQueue` trừ đúng hạn mức 20 thẻ trễ lâu mỗi ngày kể cả khi người học mở nhiều lượt trong ngày (vẫn giữ `SCHEMA = 4`).

Hai trường ghi **ngay từ Pha 1** (chỉ có `flip`, `listen`), để Pha 4 đã có dữ liệu mà thống kê. Cột `data` của `review_log` là JSON (`tools/lib/db.mjs:62`) nên không đổi bảng. Khoá duy nhất `(t, card_id, grade)` giữ nguyên.

### 3.6. Cài đặt mới `state.settings.vocabUpgrade`

```js
vocabUpgrade: {
  onboarding15s: true,      // bước Làm quen
  burySiblings: true,       // một ngày một mặt
  autoPauseNewAt: 40,       // 0 = không tự dừng; 0..500
  leechLapses: 8,           // 3..20
  tiersEnabled: true,       // tắt: về lật thẻ như cũ
  typingInTier3: true,      // tắt: tầng 3 lật thẻ Việt → Anh
  teachMeHint: true,
  examBudgetMode: 'auto',   // 'auto' | 'off'
  vacationUntil: '',        // ngày nghỉ cuối cùng, tính cả ngày đó
  easyDays: [],             // getDay(): 0 = Chủ Nhật … 6 = Thứ Bảy
  lookupInline: true,       // tắt: về hai nút cũ
  slashReading: false,
}
```

- Thêm vào `defaultSettings()` (`js/core/store.js:49`) và làm sạch trong `cleanSettings()` (`:102`) theo mẫu của `st.mw` (`:157`): sai kiểu về mặc định, số ngoài khoảng thì kẹp, `easyDays` lọc trùng như `classDays` (`:191`), `vacationUntil` kiểm như `examDate` (`:188`).
- Tính năng của pha sau chưa có thì cài đặt tương ứng không hiện, nhưng vẫn nằm trong schema.
- `settings.mw` giữ nguyên. Đây là cài đặt cho việc **tự bấm** mở Merriam-Webster.
- Hàm đọc duy nhất: `TA.srs.up(state)` trả đủ khoá kể cả khi test đưa `settings` thiếu.

### 3.7. Nền dữ liệu sạch

**Sửa trong `tools/dict-build.mjs`:**

| Việc | Chỗ sửa | Chi tiết |
| --- | --- | --- |
| Đọc đúng mã hoá | `parseWordList` (`:222`) đọc cứng UTF-8 | Thử UTF-8 ở chế độ nghiêm (`new TextDecoder('utf-8', { fatal: true })`), lỗi thì đọc `windows-1252`. Tệp TSL gốc có byte `0xE9` ở dòng 27, 106, 715 `[GỐC]` |
| Nhận chữ có dấu | `lemmaKey` (`:172`–`:174`) chỉ nhận `[a-z]` | Nhận chữ Latin có dấu (`\p{Script=Latin}`). `parse2of12id`, `parseAgid` giữ nguyên |
| Ba mục mới | `buildCore` (`:465`) | Khoá giữ dấu: `résumé`, `café`, `entrée`. OEWN chỉ có dạng không dấu `resume`, `cafe`, `entree` `[GỐC]`, nên tra theo dạng bỏ dấu và **chỉ lấy danh từ**. `resume` hạng 1004 vẫn là mục riêng |
| Tra không dấu vẫn thấy | `js/domain/dict.js` (`entryOf`, `:135`) và `tools/lib/dict-core.mjs` | Chỉ mục phụ "bỏ dấu → khoá có dấu". Tra `resume` trả mục chính kèm gợi ý `résumé`; tra `entree` trả `entrée`. Hai tệp sửa giống nhau |
| Bôi đen được từ có dấu | `WORD_RE` ở `js/domain/notes.js:24` và `js/features/mw.js:33` | Hiện chỉ nhận `A–Z`, nên bôi đen `résumé` **không hiện gì**. Thêm đúng các chữ `é è ê à â ç î ï ô û ü ñ`. Chữ Việt như `đ`, `ơ`, `ạ` vẫn bị loại |
| Họ từ bị lặp | `:544`–`:548` khoá theo `từ\|loại từ` | 737 mục của lõi có từ lặp `[GỐC]`, ví dụ `absorb` có `absorbent` hai lần. Gộp theo từ, giữ loại từ đứng đầu theo thứ tự đã sắp |
| Nâng OEWN 2024 lên 2026 | `SOURCES` (`:30`–`:32`), `loadWordNet` (`:359`) | Gói 2026 đã tải để đo là **JSON**, trong khi `loadWordNet` đọc định dạng WNDB. Bước đầu: kiểm bản phát hành 2026 có gói WNDB không; không có thì viết thêm `loadWordNetJson()` trả cùng hình. Ví dụ tiếng Anh cho TSL tăng từ 707 lên 836 từ `[GỐC]` |
| Phiên âm Anh–Anh | Nguồn mới `wikipron`, tệp `eng_latn_uk_broad.tsv`, CC BY-SA 4.0 | Chỉ dùng khi Britfone không có (`:605`). Qua bộ chuẩn hoá và `validateIpa` như hai nguồn cũ. Còn thiếu 242 từ TSL |

**Bảng chính tả Anh–Mỹ:** thêm `js/domain/brit-am.js` sinh từ `english.json` của Whisper (MIT, 1.739 cặp), kèm ghi công và thông báo bản quyền MIT ở đầu tệp `js/domain/brit-am.js` và trang `#/nguon` (`js/features/credits.js`). Bảng tay `BRIT_AM` hiện có (`js/domain/dictation-engine.js:83`) **luôn thắng**; tệp mới chỉ thêm cặp chưa có. Cặp nào cả hai vế đều là từ gốc trong TSL hoặc BSL thì in ra để người viết mã xem tay trước khi nhận.

**Ghi công:** cập nhật `data/tu-dien-loi.NOTICE.md` (tự sinh, `noticeText` ở `:672`) và trang `#/nguon`. Dựng bản phát hành bằng `--khong-bai-hoc`, để từ của buổi học riêng không lọt vào lõi. Tải nguồn là lệnh mạng: **hỏi người học trước**.

**Bốn bẫy giấy phép, cấm dùng** `[GỐC]`:

| Nguồn | Vì sao bị cấm | Dùng thay |
| --- | --- | --- |
| Từ điển Anh–Việt **FVDP / OVDP** | GPL. Thư năm 2006 của tác giả chỉ nói không phản đối GFDL, không nhắc CC BY-SA | Tự soạn (mục 7) |
| **`ipa-dict`**, tệp `en_UK.txt` | Kho ghi MIT nhưng riêng tệp này là GPL-3.0 | Britfone, WikiPron |
| **Piper TTS** | Bản đang bảo trì là GPL-3.0; giọng `lessac`, `ryan`, `libritts_r` vướng nghiên cứu hoặc phi thương mại | Kokoro-82M đã có |
| **`wordfreq`** | Giấy phép sửa đổi, cấm dùng cho AI; dữ liệu dừng ở 2021 | Hạng Google Books đã có trong lõi |

---

## 4. Đặc tả bốn pha

Mỗi pha là **một PR**, dừng sau pha nào cũng dùng được. Thứ tự: 1 → 2 → 3 → 4. Pha 2 và 3 không phụ thuộc nhau; đều cần Pha 1. Cộng từng pha ra 13–18 ngày; con số 13–17 ở đầu tài liệu là ước lượng chung của báo cáo.

### 4.1. Pha 1: Lõi sạch, tra một chạm, chống bỏ cuộc (6–8 ngày)

#### 4.1.1. Dữ liệu và đồng tự

Làm mục 3.7, rồi sửa luật "cùng một từ".

**Luật mới của `sameWord(a, b)`** (`js/domain/vocab.js:127`):

1. Chữ khác nhau theo cả `U.fold` lẫn `wordKey` → khác từ.
2. Hai bên đều có loại từ và khác nhau → **khác từ**.
3. Hai bên đều có `senseTag` và khác nhau → **khác từ**.
4. Còn lại → cùng từ. Một bên thiếu loại từ thì vẫn coi là trùng, để không nhân đôi thẻ cũ.

Phải sửa cùng lúc:

| Chỗ | Vì sao |
| --- | --- |
| `wordIndex` (`js/domain/vocab.js:143`) | `byFold` chỉ giữ **một** mục mỗi chữ và trả về ngay (`:162`–`:163`). Đổi thành danh sách; `find(word, pos, senseTag)` ưu tiên đúng loại từ, rồi mục không ghi loại từ; chỉ có loại từ khác thì trả `null` |
| `findDuplicate` (`:181`) | Nhận thêm `senseTag` |
| Form thêm nhanh của buổi học (`js/features/session/vocab.js:48`, `:56`) | Đang gọi không kèm loại từ. Giữ nguyên hành vi báo trùng, vì form này không hỏi loại từ |
| Đồng bộ nội dung lớp (`js/domain/content-sync.js:162`, `:322`) | Khoá `v:<buổi>:<từ>` không có loại từ, nên `address` (n) và `address` (v) trong **cùng buổi** ghi đè nhau. Từ đầu tiên giữ khoá cũ; từ sau thêm đuôi `#<loại từ>`. Khoá đã phát hành không đổi |
| Bộ kiểm nội dung (`tools/lib/content.mjs:1002`) | Đang báo lỗi "bị lặp trong buổi" với mọi cặp đồng tự. Chỉ báo khi trùng cả loại từ; thiếu loại từ ở một bên thì vẫn báo |
| Bộ từ theo sách, Từ điển Hình ảnh (`js/domain/vocab-packs.js:138`, `js/domain/visual-dict.js:461`) | Dùng chung luật. Chạy lại test để biết số thẻ mỗi Stage có đổi; đổi thì ghi vào PR |
| Test cũ (`tools/tests/vocab-packs.test.mjs:259`) | Đang khẳng định "chữ giống hệt thì luôn trùng". Đổi thành khẳng định luật mới, giữ các dòng còn lại |

Thẻ đã có **không** tự tách. Thẻ gộp nhiều nghĩa có nút "Tách nghĩa này thành thẻ riêng" trong chi tiết từ: thẻ mới bắt đầu lịch mới, thẻ cũ giữ lịch.

#### 4.1.2. Ô tra tại chỗ

**Tệp mới:** `js/features/shared/lookup-card.js` (`TA.lookup`). Dùng lại `contextText`, `resolveSessionId`, `placePill` của `selection-card.js:193`.

**Luồng:** bôi đen 1–4 từ, hoặc chạm giữ trên màn cảm ứng → hiện **một** nút "Tra" (thay cho cả nút "+ Thẻ" lẫn biểu tượng Merriam-Webster) → bấm → ô tra mở cạnh chữ.

```text
┌───────────────────────────────────────────┐
│ address  v.   /əˈdres/   [🔊 US] [🔊 UK]  ✕ │
│ ● giải quyết, xử lý (vấn đề)              │
│ ○ n. địa chỉ                              │
│ "…address the client's complaint today."  │
│ [ Lưu ⏎ ]  [ Đã biết K ]                  │
│ Sửa chi tiết · Mở Merriam-Webster ↗       │
└───────────────────────────────────────────┘
```

**Nghĩa lấy theo thứ tự:** thẻ đã có trong sổ → nội dung buổi học → `TA.dict.lookupLearner` (`js/domain/dict.js:271`) → Từ điển Hình ảnh trên máy → nghĩa tiếng Anh của lõi (`lookupCore`, `:193`). Chỉ hỏi mạng khi người học đã bật `settings.dict.online`.

**Khi chưa có nghĩa Việt** (đã chốt 2026-12-31, đặc tả Từ điển mục 2.3): hiện nghĩa tiếng Anh kèm nhãn nguồn, và một ô "Nghĩa tiếng Việt" ngay trong ô tra. Người học gõ thì chữ đó thắng; để trống thì thẻ tự lấy nghĩa tiếng Anh (`meaningLang: 'en'`) và vào ôn như thường. "Chưa vào ôn" chỉ còn khi không có cả nghĩa Anh lẫn Việt, vì hàng đợi bỏ qua thẻ mới thiếu nghĩa (`js/domain/srs.js:182`). **Không tự dịch.**

**Bố cục, phím, thẻ Merriam-Webster và câu trích** của ô tra: theo đặc tả Từ điển mục 2.5, 3 và 5.3–5.5. Hình ở trên chỉ là khung ban đầu.

**Trạng thái và phím** (chỉ khi tiêu điểm nằm trong ô tra; ô chặn sự kiện lan ra để `R` không chạy cả ở màn ôn):

| Thao tác | Phím | Kết quả |
| --- | --- | --- |
| Lưu | `Enter` | Tạo thẻ kèm `pos`, `senseTag`, câu đang đọc (`example` và `contexts[0]`), buổi học. Nút đổi thành "Đã lưu ✓" |
| Bấm lần hai | `Enter` | Bỏ lưu. Chỉ khi thẻ do chính ô này tạo, chưa ôn, chưa sửa. Ngược lại báo "Từ này đã có lịch ôn" và mở chi tiết |
| Đã biết | `K` | Ghi `knownWords` (`src: 'lookup'`). Bấm lần nữa thì bỏ |
| Nghe | `R` | Như nút nghe hiện có |
| Đóng | `Esc` | Đóng, trả tiêu điểm về chỗ cũ |
| Hoàn tác | nút trong thông báo | Đảo thao tác vừa rồi, 8 giây |

`Enter` khi đang gõ dở bằng bộ gõ (`isComposing` hoặc `keyCode === 229`) không được lưu.

**Ẩn khi:** Thi thật và phòng Nói & Viết (`isExamLocked`), khi in, khi có hộp thoại hoặc bảng lệnh đang mở, trong ô nhập. Màn hình ≤ 560 px: ô trượt lên từ đáy, cao tối đa 70% màn, nội dung cuộn bên trong.

**Merriam-Webster:** khi `lookupInline` bật, biểu tượng `.mw-sel` không hiện. Nút nổi và `Alt+M` vẫn mở ô gõ; `Enter` tra trong Nhịp, nút phụ mở Merriam-Webster. Tắt `lookupInline` thì mọi thứ về như hiện nay.

#### 4.1.3. Bước Làm quen 15 giây

Hàm thuần `TA.srs.planRun(q, state)` biến `{ due, fresh }` thành danh sách mục của lượt ôn, thay cho phép nối ở `js/features/review.js:50` **và áp dụng cho cả nhánh "Học thêm 5 thẻ mới"** (`moreNew` ở `js/features/review.js:46`) để thẻ mới chưa `introDone` không bị nhảy thẳng vào hỏi lật thẻ.

1. Thẻ chính mới, chưa `introDone`, không phải thẻ tạo từ lỗi sai → chèn mục `{ kind: 'main', intro: true }`.
2. Lần hỏi đầu của từ đó đặt sau **ít nhất 3 mục khác**.
3. Lượt không đủ 3 mục xen giữa thì **chưa hỏi trong lượt này**. Từ đã `introDone`, lần ôn sau hỏi bình thường. Màn kết thúc ghi "2 từ vừa làm quen sẽ được hỏi ở lượt sau".
4. Thẻ mới đã `introDone` xếp trước thẻ mới chưa làm quen.

**Màn Làm quen:** từ, phiên âm, loại từ, nghĩa, một câu ví dụ, nút nghe (tự phát một lần nếu được phép). Hai nút: **Đã rõ, tiếp** (`Enter`) và **Tôi biết từ này** (ghi `knownWords`, cho thẻ nghỉ, hoàn tác được). "15 giây" là lượng nội dung vừa đọc, **không có đồng hồ**, không khoá nút.

Làm quen **không** ghi `srs`, `reviewLog`, `daily`, không tính vào hạn mức thẻ mới. Hạn mức chỉ trừ ở lần hỏi đầu, qua `introduced` như hiện nay (`js/domain/srs.js:139`). Tắt `onboarding15s` thì về đúng cách nối cũ.

#### 4.1.4. Hàng đợi mới

`buildQueue` (`js/domain/srs.js:165`) giữ chữ ký, trả thêm `{ overdue, late7, late8, buried, hold, tierLeft }`. Thứ tự xử lý:

1. **Nghỉ:** `today <= vacationUntil` → `due` và `fresh` rỗng, `hold: 'vacation'`. Số trên thanh điều hướng về 0. Nút "Vẫn ôn hôm nay" gọi với `force: true`.
2. **Loại thẻ:** `suspended`, `leech.paused`.
3. **Gom thẻ đến hạn** như cũ, thêm thẻ tầng (Pha 3).
4. **Chôn thẻ anh em** (`burySiblings`): mỗi `item.id` chỉ giữ một thẻ mỗi ngày. Ưu tiên: thẻ chính, tầng 2, tầng 3, thẻ thêm. Loại nào của từ đó đã ôn hôm nay (`last === today`) thì các loại khác chờ. Không sửa `due`; mai chúng tự hiện. Mục học lại trong lượt không bị chôn.
5. **Giới hạn lượt ôn** như cũ (`:187`).
6. **Ngày nhẹ:** `easyDays` chứa thứ hôm nay → 0 thẻ mới và một nửa số lượt ôn. Tính trên tổng cả ngày, tức `⌈(đến hạn còn lại + đã ôn hôm nay) / 2⌉ − đã ôn hôm nay`, để số không co lại sau mỗi lượt.
7. **Hạn mức thẻ mới** là số nhỏ nhất của các ràng buộc: `dailyNewLimit`, tồn đọng, Ngày nhẹ, ngày thi (Pha 4). `hold` ghi lý do mạnh nhất để giao diện nói rõ.

Lọc theo buổi học và nút "Học thêm 5 thẻ mới" (`ignoreLimits: true`) bỏ qua bước 1, 5, 6, 7 vì người học đã chủ động bấm, nhưng vẫn chôn thẻ anh em.

> **"Tồn đọng" là gì.** Tồn đọng = thẻ có `due` **trước hôm nay** mà chưa ôn. Không tính thẻ đến hạn đúng hôm nay: người học 15 từ mới mỗi ngày có thể có hơn 40 thẻ mỗi ngày dù học rất đều, tính cả vào thì thẻ mới bị dừng mãi.

**Tự dừng thẻ mới:** `overdue > autoPauseNewAt` → hạn mức 0, `hold: 'backlog'`. Trang Ôn ghi: "Đang tạm dừng thẻ mới vì còn 52 thẻ trễ. Còn 40 thẻ trở xuống thì mở lại." Mặc định 40, đặt 0 để tắt.

**Hai giỏ cứu trễ**, hiện khi có tồn đọng:

| Giỏ | Điều kiện | Cách ôn |
| --- | --- | --- |
| Mới trễ | trễ 1–7 ngày | Ôn trước, đủ cả giỏ (vẫn theo giới hạn ngày) |
| Trễ lâu | trễ trên 7 ngày | Mỗi ngày tối đa 20 thẻ (đếm trừ các lượt trong ngày đã ghi `late: 1` ở `reviewLog`), sau khi giỏ đầu hết |

**Không dời `due`.** FSRS tính theo số ngày thật kể từ lần ôn cuối (`js/domain/fsrs.js:182`), nên ôn muộn vẫn đúng.

**Hết kỳ nghỉ:** không báo lỗi, không nhắc chuỗi ngày. Thẻ trễ đi vào hai giỏ. Giao diện cho chọn 3, 7, 14 ngày hoặc một ngày cụ thể, tối đa 60 ngày.

#### 4.1.5. Phòng khám từ hay quên

**Phát hiện:** trong `answer()`, sau lượt chấm Quên không phải học lại, lấy `lapses` lớn nhất trong mọi lịch của từ. Đạt `leechLapses + clinicCount × ⌈leechLapses / 2⌉` thì gắn `leech` với `paused: true`. Với mặc định 8: lần đầu ở 8 lần quên, sau khi khám thì 12, rồi 16.

**Báo cho người học** ở màn kết thúc lượt và đầu trang Ôn: "2 từ hay quên cần khám". Không dừng giữa lượt.

**Trang `#/kham-tu`** (`js/features/review-clinic.js`), mỗi lần một từ:

- Cho thấy: số lần quên, từ đã chọn nhầm (`wrongChoices`), từ đồng tự trong sổ, các câu đã gặp.
- Cho làm: sửa nghĩa cho gọn, chọn câu ví dụ khác, viết mẹo nhớ (`leech.note`), tách nghĩa, cho nghỉ, hoặc **Quay lại ôn**.
- "Quay lại ôn": `clinicCount += 1`, `paused = false`. Lịch FSRS **không** bị xoá hay đặt lại.

#### 4.1.6. Ôn lọc tạm, Từ khó, Cho nghỉ

`TA.srs.buildFilteredQueue(state, { hard, leech, wrong, sessionId, pos, tag, overdue, limit = 20 })` trả danh sách mục `{ id, kind: 'main', relearn: true, practice: true }`. Đây đúng là cách "Luyện thêm" đang chạy (`js/features/review.js:43`): `answer()` với `relearn` không đổi `due`, `interval`, `stability`, và ghi `x: 1` vào nhật ký (`js/domain/srs.js:220`). Nút "Luyện thêm 20 thẻ gần đây" thành một mẫu lọc có sẵn.

Trên thẻ đang ôn, thêm menu nhỏ với hai lệnh, dùng được cả trước lẫn sau khi lật:

| Lệnh | Phím | Kết quả |
| --- | --- | --- |
| Từ khó | `H` | Bật/tắt `hardFlag`. Không đổi lịch |
| Cho nghỉ | `N` | `suspended: true`, bỏ mọi mục còn lại của từ trong lượt. Có Hoàn tác |

**Hoàn tác:** tận dụng `mark` / `undo` (`js/domain/srs.js:244`, `:251`). `mark()` phải chụp thêm `leech`, `introDone`, `wrongChoices`, `tier`; nếu không, hoàn tác một lượt Quên thứ 8 vẫn để lại nhãn "hay quên".

### 4.2. Pha 2: Bản đồ phủ TOEIC và vớt từ (3–4 ngày)

#### 4.2.1. Thăm dò 2 phút

**Tệp mới:** `js/domain/known-probe.js`, giao diện ở `js/features/vocab-map.js`.

- **36 từ thật:** 24 từ TSL (8 từ mỗi khoảng hạng 1–416, 417–833, 834–1250) và 12 từ chỉ có trong BSL. Lấy ngẫu nhiên có hạt giống, bỏ từ đã có trong sổ hoặc đã đánh dấu.
- **3 từ mồi:** từ bịa, đúng kiểu chữ tiếng Anh, viết sẵn trong mã. Có test bảo đảm không trùng từ nào trong lõi.
- Mỗi từ hai nút: **Biết nghĩa** (`→`), **Chưa chắc** (`←`). Bỏ dở lúc nào cũng được, bỏ dở thì không lưu.

| Từ mồi bị bấm "Biết" | Xử lý |
| ---: | --- |
| 0 | Dùng kết quả |
| 1 | Ước lượng `(tỉ lệ biết − 1/3) / (2/3)`, không dưới 0; ghi "ước lượng thô" |
| 2–3 | Không lưu. Mời làm lại, lời nhẹ: "Có vài từ bấm nhanh quá, thử lại nhé" |

Kết quả ghi thành **khoảng** (Wilson 95%), ví dụ biết 14/24 từ thì ghi "khoảng 39–76% TSL". Mẫu 24 từ không cho phép nói một con số. Từ bấm "Biết" ghi `knownWords` với `src: 'probe'`.

#### 4.2.2. Bản đồ phủ trên `#/vocab`

Mỗi từ của TSL, BSL thuộc đúng một nhóm, xét theo thứ tự:

| Nhóm | Điều kiện |
| --- | --- |
| Vững | Có thẻ, `TA.srs.isMature` (khoảng ôn ≥ 21 ngày, `js/domain/srs.js:107`) |
| Đang ôn | Có thẻ, chưa vững |
| Tự nhận đã biết | Không có thẻ, có trong `knownWords` |
| Chưa gặp | Còn lại |

Bốn đoạn trên một thanh, mỗi đoạn có số và nhãn chữ, không chỉ dựa vào màu. **"Vững" và "tự nhận đã biết" không bao giờ cộng thành một con số**, vì một bên được kiểm chứng, một bên là tự khai.

Danh sách lấy từ `l.t`, `l.b` của lõi; hiện có 1.247 và 1.744 từ `[GỐC]`, sau Pha 1 là 1.250 và 1.744, trùng nhau 576. Lõi nặng khoảng 4 MB: chỉ nạp khi mở trang Từ vựng, trong lúc chờ giữ sẵn chỗ để trang không nhảy.

**Nút "Học 5 từ TSL tiếp theo":**

1. Lấy theo hạng tăng dần; bỏ từ đã có thẻ, đã biết.
2. Bỏ từ là đồng nghĩa, trái nghĩa hoặc cùng họ (`sy`, `an`, `fa`) với từ đã chọn trong 5 từ này; để dành lần sau.
3. **Ưu tiên từ có nghĩa Việt.** Hiện chỉ 95 từ TSL có. Hết thì hiện từ tiếp theo kèm nghĩa Anh và ô gõ nghĩa Việt.
4. Hiện danh sách cho xem, bỏ chọn, rồi mới thêm. Đang `hold` thì vẫn thêm vào sổ nhưng nói rõ là chưa hỏi ngay.

#### 4.2.3. Khay vớt từ

**Tệp mới:** `js/domain/harvest.js` (tìm ứng viên, hàm thuần) và `js/features/shared/harvest-tray.js` (giao diện).

| Nguồn | Ứng viên | Kèm theo |
| --- | --- | --- |
| Part 5, câu sai hoặc đánh dấu | Từ ở đáp án đúng. Bốn lựa chọn cùng họ từ thì gắn nhãn "dạng từ" | Câu đã điền đáp án; lựa chọn sai thành `wrongChoices` |
| Part 6 | Như Part 5, câu lấy quanh chỗ trống | |
| Part 7, câu sai | Cụm 2–4 từ có trong lõi hoặc kho học tập; **cặp diễn đạt** (đáp án và câu trong bài gần nghĩa nhất) | Hai vế đặt cạnh nhau, người học sửa hoặc bỏ |
| Chép chính tả | Từ nội dung trong `progress[i].wrong` (`js/domain/dictations.js:245`) | Câu, mốc `start`, `end` để nghe lại |

**Tìm cặp diễn đạt Part 7:** điểm = số từ nội dung chung, tính cả dạng biến đổi và đồng nghĩa `sy`, giữa (câu hỏi + đáp án) và từng câu của bài. Lấy câu cao điểm nhất nếu có từ hai từ khớp; không thì **không gợi ý**. Nhãn luôn là "Có thể là cặp diễn đạt".

Lọc: bỏ từ chức năng, tên riêng, số, từ đã biết, từ đã vững. Xếp trước: câu "rất chắc mà sai" (`confident`, `js/domain/exercises.js:103`), rồi từ thuộc TSL, rồi BSL. Tối đa 12 ứng viên.

**Khi nào hiện:** cuối trang kết quả đề (`resultView`, `js/features/exam.js:1100`), cuối bài tập (`js/features/quiz.js:292`), màn xong bài chép (`js/features/dictation.js:699`). Gập sẵn, có số lượng, không tự bật lên. **Không bao giờ** hiện trong Thi thật chưa nộp. Đóng khay không mất gì: ứng viên tính lại từ bài đã lưu.

**Từ đã có trong sổ:** không tạo thẻ mới; thêm `contexts`, `wrongChoices` vào thẻ cũ, lịch giữ nguyên.

### 4.3. Pha 3: Bậc thang 3 tầng, nhiễu cùng loại từ, ô gõ (3–4 ngày)

#### 4.3.1. Mở và đóng tầng

| Tầng | Mở khi | Điều kiện dữ liệu |
| --- | --- | --- |
| 2. Hiểu | `item.srs.interval >= 7` | Có câu chứa từ (`TA.vocab.clozeParts`) |
| 3. Vận dụng | `item.cards.context.interval >= 14`, **hoặc** thẻ có nhãn `nói-viết` | Có nghĩa Việt |

- Không làm được tầng 2 (không có câu) thì tầng 3 xét `item.srs.interval >= 14`.
- Nhãn `nói-viết` do người học bật bằng nút "Tôi cần dùng từ này khi Nói/Viết". Không suy từ `targetSpeaking`, `targetWriting`, vì hai mục tiêu này luôn có sẵn giá trị 140 (`js/core/store.js:53`–`:54`).
- Thẻ tầng mở vào ngày **sau** lượt ôn làm nó đủ điều kiện, như thẻ thêm hiện nay.
- Tầng 1 bị quên (`srs.reps === 0`): tầng 2, 3 tạm ẩn tới khi nhớ lại. Lịch của chúng giữ nguyên.
- **Hạn mức riêng:** tối đa 10 thẻ tầng mới mỗi ngày (`TIER_OPEN_DAILY`), không trừ vào `dailyNewLimit`. Dùng chung thì từ mới luôn chiếm hết chỗ (`js/domain/srs.js:185`), thẻ tầng không bao giờ mở. Đang `hold` thì hạn mức này cũng là 0.
- Thẻ tạo từ lỗi sai (`isMistake`) không có tầng.

**Người đang dùng thẻ thêm:** một kĩ năng chỉ có một lịch. Từ đã có lịch `cloze` thì không mở `context`; đã có `rev` hoặc `forms` thì không mở `produce`. Các thẻ thêm đó chạy tiếp như cũ và được tính là đã ở tầng tương ứng khi hiển thị. `listen` thuộc tầng 1, chạy song song.

**Tắt `tiersEnabled`:** hàng đợi bỏ qua `context`, `produce`; mọi thẻ về lật như trước. Lịch tầng không bị xoá, bật lại thì chạy tiếp.

`tierOf(item)`: có lịch `produce` (hoặc `rev`, `forms`) → 3; có `context` (hoặc `cloze`) → 2; còn lại → 1.

#### 4.3.2. Bộ sinh đáp án nhiễu

**Tệp mới:** `js/domain/vocab-quiz.js`. Vào: thẻ, câu, trạng thái, lõi. Ra: `{ parts, options: [4], answer, reasons: [4] }` hoặc `null`.

**Lọc, theo thứ tự:**

1. Cùng loại từ với từ cần hỏi **trong nghĩa đang hỏi**.
2. **Cùng dạng với chữ trong câu.** Câu cần `addressed` thì nhiễu cũng ở quá khứ (`formsOf`, `js/domain/dict.js:149`). Không có dạng tương ứng thì loại. Bỏ bước này là lộ đáp án.
3. Loại từ đồng nghĩa, trái nghĩa, cùng họ, xét cả hai chiều; loại từ có mặt trong câu; loại biến thể Anh–Mỹ của đáp án.
4. Có nghĩa để giải thích (Việt hoặc Anh).

**Chấm điểm:** gần hạng tần suất (chênh `log2` của hạng Google Books), gần độ dài (chênh ≤ 3 chữ), cùng mức CEFR ± 1. Cộng điểm cho từ người học từng chọn nhầm (`wrongChoices`), rồi từ đã có trong sổ. Lấy 3 từ cao nhất, không để hai nhiễu đồng nghĩa với nhau.

**Thiếu 3 nhiễu sạch → trả `null`**, thẻ lùi về lật thẻ điền từ. Không nới điều kiện để cố đủ 4 lựa chọn.

Thứ tự lựa chọn xáo bằng `TA.fsrs.seeded` (`js/domain/fsrs.js:154`) theo `id thẻ | ngày`, để vẽ lại trang không đổi chỗ đáp án.

**Hiển thị:** câu có chỗ trống, dòng "Ý cần: …" (nghĩa Việt), 4 nút, phím `1`–`4`. Dòng ý cần luôn hiện vì máy không chắc được mọi nhiễu đều sai trong câu. Trả lời xong hiện đủ bốn dòng: từ, loại từ, nghĩa, và một câu theo mẫu "*postpone* nghĩa là *hoãn*, không khớp ý *giải quyết*". Chỉ dùng dữ liệu có nguồn.

Nút "Câu này có hai đáp án đúng": bỏ `confirmed` (nếu câu nằm trong `card.contexts`) **và** lưu khoá rút gọn của câu vào trường tuỳ chọn `card.badContexts[]` (tối đa 20 câu, để chặn cả câu lấy từ `card.example` hoặc `TA.contexts.find`), lượt đó **không ghi lịch**, lần sau bỏ qua các câu nằm trong `badContexts`.

**Phím tắt trên màn ôn (`js/features/review.js:511`):** khi thẻ hiện ở dạng chọn (`mc`, tầng 2) hoặc gõ (`type`, tầng 3), **tắt** phím `Space`/`Enter` lật thẻ thường để không xung đột với phím chọn `1`–`4` hoặc gõ/nộp trong ô nhập.

**Chấm:** đúng → `3`; sai → `1` và ghi `wrongChoices` (`part: ''`, `qid: 'on-tap'`). Có nút "Tôi đoán": người học bấm thì đổi thành `1`.

**Đổi câu:** xoay vòng `contexts` đã `confirmed`, `example`, câu trong bài đã làm (`TA.contexts.find`), để không thuộc câu thay vì thuộc từ.

#### 4.3.3. Ô gõ thông minh

**Tệp mới:** `js/domain/typing.js`, hàm `judge(typed, answer, { forms, variants })`. Trước hết xuất `osa` và `isTypo` ra `TA.dictation`: hiện hai hàm này nằm kín trong tệp, danh sách xuất (`js/domain/dictation-engine.js:1402`) không có.

**Chuẩn hoá:** `trim`, NFC, gộp khoảng trắng, chữ thường, nháy cong thành thẳng, rồi đổi Anh–Mỹ cả hai vế.

| Kết quả | Khi nào | Phản hồi | Điểm |
| --- | --- | --- | --- |
| `trong` | Ô trống | "Gõ từ, hoặc bấm Không nhớ". Không mất lượt | – |
| `bo-go` | Có dấu tiếng Việt (`đ`, `ơ`, dấu thanh) mà đáp án không có | "Bộ gõ tiếng Việt đang bật. Tắt rồi gõ lại nhé". Không mất lượt | – |
| `dung` | Khớp, kể cả khác Anh–Mỹ hoặc thiếu dấu của `résumé` | Đúng | `3` |
| `sai-dang` | Đúng từ, sai dạng (`address` thay `addressed`) | "Đúng từ rồi, câu cần dạng khác". **Một** lần thử lại | `2` nếu sửa đúng |
| `gan` | Lệch ít chữ: từ dưới 5 chữ không cho lệch, 5–8 chữ lệch 1, từ 9 chữ lệch 2 | Chỉ vị trí lệch, chưa lộ chữ. **Một** lần thử lại | `2` nếu sửa đúng |
| `sai` | Còn lại, hoặc bấm Không nhớ | Hiện đáp án, tô chỗ khác | `1` |

Chữ gõ ra là **một từ có thật khác** trong lõi (`affect` và `effect`) thì là `sai`, dù chỉ lệch một chữ.

**Bộ gõ Telex:** theo dõi `compositionstart` / `compositionend` như ô tìm từ hiện có (`js/features/vocab.js:104`). `Enter` khi `isComposing` hoặc `keyCode === 229` bị bỏ qua. Ô có `autocomplete="off" autocapitalize="off" spellcheck="false" lang="en"`. Không tự dịch ngược chữ Telex, vì `address` gõ bằng Telex đã mất thông tin.

**Tô chỗ khác** dùng token mới `--diff-del-bg`, `--diff-del-ink`, `--diff-ins-bg`, `--diff-ins-ink`. `main` **chưa có** các token này, phải thêm vào `css/tokens.css` (mục 5.4). Chữ thừa gạch ngang, chữ thiếu gạch chân, để không chỉ dựa vào màu. Trình đọc màn hình đọc một câu: "Bạn gõ adress, đáp án address, thiếu chữ d".

**Teach Me**, tối đa 2 nấc:

1. Nấc 1: chữ cái đầu và số chữ, `a······`.
2. Nấc 2: nửa đầu của từ, phần sau mờ dần, `addr···`.

Sau mỗi nấc người học gõ lại. Đúng sau khi dùng gợi ý → `2`; hết hai nấc vẫn sai → `1`. Nhật ký ghi `m: 'teach'`. Điểm `2` là mức Khó của FSRS và ghi được kể cả khi người học dùng 2 nút.

Tắt `typingInTier3` thì tầng 3 là lật thẻ Việt → Anh, vẫn trên lịch `produce`.

#### 4.3.4. Từ sai quay lại dễ hơn một nấc

Vẫn chèn sau 5–10 thẻ (`RELEARN_GAP`, `js/domain/srs.js:25`), nhưng đổi cách hỏi:

| Vừa sai ở | Lần gặp lại hỏi bằng |
| --- | --- |
| Gõ (tầng 3) | Chọn 1 trong 4 |
| Chọn 1 trong 4 (tầng 2) | Lật thẻ điền từ, có nghĩa |
| Lật thẻ (tầng 1) | Lật thẻ, thêm câu ví dụ ở mặt trước nếu câu không lộ nghĩa |

Mục học lại là `{ id, kind, relearn: true, as: 'mc' | 'cloze' | 'flip' }`. **`kind` là lịch, `as` chỉ là cách hiện.** Điểm vẫn ghi vào lịch của tầng vừa sai. Mỗi thẻ quay lại tối đa 3 lần trong lượt.

### 4.4. Pha 4: Nhịp thi và ngữ cảnh đọc, nghe (1–2 ngày)

#### 4.4.1. Ngân sách theo ngày thi

Khi `examBudgetMode === 'auto'` và `examDate` chưa qua:

| Còn | Thẻ mới tối đa mỗi ngày | Thứ tự ôn |
| --- | --- | --- |
| Trên 30 ngày | `dailyNewLimit` | Như thường |
| 15–30 ngày | `⌈dailyNewLimit / 2⌉` | Như thường |
| 8–14 ngày | `min(5, dailyNewLimit)` | Từ hay chọn nhầm và từ khó lên trước |
| 0–7 ngày | 0 | Như trên; thêm mẫu lọc "Lỗi hay gặp" |

Trang Ôn ghi một dòng giải thích và nút "Tắt điều chỉnh". Qua ngày thi thì về như thường. Không đổi `retention`, không dời `due`.

**Ưu tiên lỗi "rất chắc mà sai":** thẻ có `wrongChoices` trong 14 ngày gần nhất xếp đầu hàng đợi; trong đó, câu có `confident` ở sổ lỗi (nối qua `qid`) xếp trước. Chỉ đổi thứ tự.

**Tốc độ phản xạ** trong trang Tiến độ, tính từ `ms` của lượt nhớ đúng, không tính học lại: nhanh `< 2,5 s`, vừa `2,5–6 s`, chậm `> 6 s`. Tách theo `m` vì gõ luôn lâu hơn lật. Dưới 20 lượt thì ghi "chưa đủ dữ liệu". Đây là thông tin, **không** ảnh hưởng điểm chấm hay lịch.

#### 4.4.2. Nghe một tay và đọc theo cụm

**Tệp mới:** `js/features/shared/listen-keys.js`.

| Phím | Việc |
| --- | --- |
| `A` | Câu trước |
| `S` | Nghe lại câu này |
| `D` | Câu sau |
| `Q` | *Peek*: hiện lời thoại câu đang nghe trong 2 giây rồi tự che |

Chỗ dùng và xung đột phím phải tránh:

| Màn | Áp dụng | Vì sao |
| --- | --- | --- |
| Chép chính tả, màn từng câu | Chỉ khi tiêu điểm **ngoài** ô gõ; trong ô gõ vẫn dùng `Tab`, `Ctrl+←`, `Ctrl+→` | Trong ô gõ, `a` `s` `d` `q` là chữ |
| Nhại theo (shadowing) | `A`, `D`, `Q`. **Không** `S` | `S` đang là thu âm cùng lúc (`js/features/dictation.js:1801`) |
| Xem lại đề nghe | Cả bốn | Không còn chọn đáp án |
| Phòng luyện đề | **Không** | `A`–`D` là chọn đáp án, `S` là "Mình chắc chắn" (`js/domain/exam.js:1681`, `:1700`) |
| Thi thật | **Không**, tĩnh Q4 | |

Peek trong chép chính tả tính như một lần gợi ý (`hints`), vì đã thấy lời thoại. Có đủ bốn nút bấm tương ứng cho người không dùng bàn phím.

**Tệp mới:** `js/domain/reading-aid.js`, dùng ở **Xem lại Part 7** và **Bài học**, không dùng khi đang làm bài.

- **Phần trăm hiểu bài:** từ đã quen / tổng từ, bỏ tên riêng và số. "Đã quen" gồm từ chức năng, NGSL hạng 1–1000 (giả định, ghi rõ trong chú thích), `knownWords`, thẻ vững. Chưa thăm dò thì không hiện phần trăm, chỉ hiện "6 từ TOEIC chưa có trong sổ".
- **Gạch chân 3 kiểu:** đang ôn là nét liền; từ TOEIC chưa gặp là nét đứt; từ hiếm là chữ xám, không gạch. **Từ hiếm** là từ ngoài TSL, BSL, **và cả NGSL, NAWL**; chỉ xét TSL với BSL thì `the`, `people` cũng bị tô xám.
- **Câu `1T`:** đánh dấu nhỏ ở câu có đúng một từ chưa quen. Bấm mở ô tra của từ đó.
- **Ngắt cụm `/`** (`slashReading`, mặc định tắt): chèn ` / ` trước giới từ, liên từ, đại từ quan hệ và sau dấu phẩy, mỗi cụm 3–7 từ. Dấu `/` là phần tử `aria-hidden`, không nằm trong chữ được chép hay bôi đen.

---

## 5. Bản đồ tệp, thứ tự script, giao diện, tiếp cận

### 5.1. Tệp mới

Thứ tự `<script>` trong `index.html` là thứ tự phụ thuộc: `core` ← `domain` ← `features` ← `app.js`. Tầng dưới không gọi tầng trên.

| Pha | Tệp | Đặt ngay sau | Vào mảng `FILES` (`tools/test.mjs:29`) |
| ---: | --- | --- | --- |
| 1 | `js/domain/known-words.js` (`TA.known`) | `js/domain/vocab.js` | Có |
| 1 | `js/features/shared/lookup-card.js` (`TA.lookup`) | `js/features/shared/selection-card.js` | Không |
| 1 | `js/features/review-clinic.js` | `js/features/review.js` | Không |
| 1 | `css/tu-vung.css` | `css/dict.css` | – |
| 2 | `js/domain/known-probe.js` (`TA.probe`) | `js/domain/dict.js` | Có |
| 2 | `js/domain/harvest.js` (`TA.harvest`) | `js/domain/contexts.js` | Có |
| 2 | `js/features/shared/harvest-tray.js` | `js/features/shared/lookup-card.js` | Không |
| 2 | `js/features/vocab-map.js` | `js/features/vocab.js` | Không |
| 3 | `js/domain/brit-am.js` | ngay **trước** `js/domain/dictation-engine.js` | Có |
| 3 | `js/domain/typing.js` (`TA.typing`) | `js/domain/dictation-engine.js` | Có |
| 3 | `js/domain/vocab-quiz.js` (`TA.vocabQuiz`) | `js/domain/dict.js` | Có |
| 4 | `js/domain/reading-aid.js` (`TA.readingAid`) | `js/domain/harvest.js` | Có |
| 4 | `js/features/shared/listen-keys.js` | `js/features/shared/audio-loop.js` | Không |

Test "`index.html` nạp đủ mọi tệp `js/`" (`tools/test.mjs:1478`) sẽ trượt nếu thiếu `<script>` hoặc sai thứ tự. Một số tệp test có mảng `FILES` riêng (ví dụ `tools/tests/server.test.mjs:16`), nên `srs.js`, `vocab.js` phải chạy được khi `TA.known`, `TA.dict` chưa nạp.

### 5.2. Tệp sửa

| Tệp | Pha | Việc |
| --- | --- | --- |
| `js/core/store.js` | 1 | `knownWords`, `vocabUpgrade`, làm sạch trường thẻ mới |
| `tools/lib/db.mjs` | 1 | `META_KEYS`, `assembleState` |
| `js/domain/backup.js` | 1 | Kiểm hình `knownWords` khi khôi phục |
| `js/domain/srs.js` | 1, 3, 4 | Hàng đợi, `planRun`, `buildFilteredQueue`, leech, `ms`/`m`, tầng, ngân sách |
| `js/domain/vocab.js` | 1 | `sameWord`, `wordIndex`, `findDuplicate`, `addContext`, `addWrongChoice` |
| `js/domain/content-sync.js`, `tools/lib/content.mjs` | 1 | Đồng tự trong cùng buổi |
| `js/domain/notes.js`, `js/features/mw.js` | 1 | Nhận chữ có dấu; ẩn `.mw-sel` khi có ô tra |
| `js/domain/dict.js`, `tools/lib/dict-core.mjs`, `tools/dict-build.mjs` | 1 | Mục 3.7 |
| `js/features/shared/selection-card.js` | 1 | Nút "Tra" thay "+ Thẻ" |
| `js/features/review.js` | 1, 3 | Làm quen, hai giỏ, menu thẻ, dạng câu mới |
| `js/features/settings.js` | 1–4 | Mục "Ôn tập" (`:536`): gom cài đặt mới vào một nhóm "Cách học từ" |
| `js/domain/dictation-engine.js` | 3 | Xuất `osa`, `isTypo`; nhận bảng `brit-am.js` |
| `js/features/exam.js`, `quiz.js`, `dictation.js` | 2, 4 | Gắn khay vớt từ, phím nghe |
| `js/features/progress.js`, `js/domain/stats.js` | 4 | Tốc độ phản xạ |
| `css/tokens.css` | 3 | Token `--diff-*` |

**Tài liệu mỗi pha:** `huong-dan.html`, `CHANGELOG.md`, `docs/agent/dong-bo.md` (trường mới do ai sở hữu), một dòng ở bảng Trạng thái của `docs/ke-hoach.md`. Pha 1 thêm một ADR về lịch tách tầng và `knownWords`.

### 5.3. Không đụng

`du-lieu/`, `content/sessions/`, `data/content.js`, `engine/`. `data/tu-dien-loi.js` chỉ được tạo lại bằng `tools/dict-build.mjs`, không sửa tay.

### 5.4. Chuẩn giao diện và chuyển động

**Token mới** trong `css/tokens.css`, trỏ tới token có sẵn nên tự đổi theo sáng/tối:

```css
--diff-del-bg: var(--danger-soft);  --diff-del-ink: var(--danger);
--diff-ins-bg: var(--good-soft);    --diff-ins-ink: var(--good);
```

Chế độ tối phải đo lại tương phản: `css/dictation.css:107` đã phải pha riêng màu chữ sai vì `--danger` trên nền nhạt chưa đủ. Không đạt 4,5:1 thì khai giá trị riêng trong khối tối.

- **Không màu cứng** ngoài `tokens.css`; `tools/tests/ui-polish.test.mjs` từ chối.
- **Chuyển động (chuẩn Emil):** `var(--ease-out)`, dùng `--dur-1` (120 ms), `--dur-2` (220 ms), tối đa 300 ms. Chỉ đổi `transform` và `opacity`. Nút nhấn `scale(0.97)`.
- **Ô tra** mở từ phía chữ được bôi đen (`transform-origin` theo vị trí), 120 ms. Ngăn kéo đáy 220 ms, đóng nhanh hơn mở.
- **Thao tác lặp và phím tắt không có chuyển động:** chuyển thẻ, chấm, `1`–`4`, `A` `S` `D` `Q`.
- `:hover` đổi hình phải nằm trong `@media (hover: hover) and (pointer: fine)`.
- Tôn trọng `prefers-reduced-motion` và `data-motion="off"` theo mẫu `css/mw.css:176`–`:183`. In thì ẩn lớp nổi (`css/mw.css:189`).
- **Không nhảy bố cục:** nút chấm đứng yên khi hiện lời giải; thanh bản đồ giữ chỗ khi chờ lõi.

### 5.5. Tiếp cận (WCAG 2.2 AA)

- Vùng bấm ≥ 24 × 24 px; nút chính cao 40 px, màn cảm ứng 44 px.
- Ô tra là `role="dialog"` có nhãn, không chặn trang. Mở bằng bàn phím hay chuột thì tiêu điểm vào nút Lưu; đóng thì trả về chỗ cũ.
- Thanh chấm và ngăn kéo không che phần tử đang có tiêu điểm (2.4.11).
- Kết quả gõ, kết quả chọn đáp án đọc qua `TA.ui.announce`.
- Phím một chữ (`H`, `N`, `A`, `S`, `D`, `Q`) chỉ chạy ở đúng màn của nó, không chạy trong ô nhập, và luôn có nút bấm thay thế (2.1.4).
- Trạng thái không chỉ dựa vào màu: thêm chữ, biểu tượng hoặc kiểu gạch chân.
- Chữ tiếng Anh có `lang="en"`.
- Không cuộn ngang ở 375 px, kể cả với chuỗi 200 ký tự không dấu cách (`overflow-wrap: anywhere`).

---

## 6. Kiểm thử, rủi ro, nghiệm thu

### 6.1. Tệp test mới

Tất cả chạy bằng `node --test`, không thêm thư viện. Viết test đỏ trước.

| Pha | Tệp | Canh điều gì |
| ---: | --- | --- |
| 1 | `tools/tests/tu-vung-du-lieu.test.mjs` | Latin-1 ra đủ 3 từ; tệp UTF-8 vẫn đọc đúng; `fa` không lặp; tra `resume` gợi ý `résumé`; lõi có 1.250 từ TSL |
| 1 | `tools/tests/tu-vung-dong-tu.test.mjs` | `address` (n) và (v): `sameWord`, `wordIndex`, nhập CSV, đồng bộ cùng buổi, đồng bộ hai lần không nhân đôi |
| 1 | `tools/tests/tu-vung-hang-doi.test.mjs` | Nghỉ, Ngày nhẹ, chôn anh em, tự dừng ở 41 chứ không ở 40, thẻ đến hạn hôm nay không tính tồn đọng, hai giỏ ở ngày thứ 7 và 8 |
| 1 | `tools/tests/tu-vung-lam-quen.test.mjs` | Đủ 3 thẻ xen giữa; lượt ngắn thì hoãn; Làm quen không ghi `srs`, `reviewLog`, `daily` |
| 1 | `tools/tests/tu-vung-kham.test.mjs` | Ngưỡng 8, 12, 16; hoàn tác gỡ nhãn; khám xong lịch không đổi; ôn lọc không đổi `due`, `interval`, `stability` |
| 1 | `tools/tests/tu-vung-luu-tru.test.mjs` | Làm sạch cài đặt và thẻ hỏng; sao lưu bản cũ khôi phục giữ nguyên từng `srs`, `cards` |
| 1 | `tools/tests/server.test.mjs` (thêm) | `knownWords`: ghi, dựng lại, xoá một từ, CSDL cũ chưa có khoá, hai cửa sổ cùng thêm |
| 1 | `tools/tests/o-tra.test.mjs` | Thứ tự nguồn nghĩa; lưu, bỏ lưu, không xoá thẻ đã ôn; khoá khi Thi thật; `Enter` lúc đang gõ dở |
| 2 | `tools/tests/ban-do-tu.test.mjs` | Từ mồi không có trong lõi; 0, 1, 2 từ mồi; mỗi từ đúng một nhóm, tổng khớp danh sách; 5 từ tiếp theo không đồng nghĩa |
| 2 | `tools/tests/vot-tu.test.mjs` | Part 5 từ vựng và dạng từ; Part 7 không đủ khớp thì im lặng; từ đã có giữ lịch |
| 3 | `tools/tests/ba-tang.test.mjs` | Chấm `context`, `produce` **không đổi `item.srs`**; ngưỡng 7, 14; hạn mức riêng; tắt rồi bật lại; từ đang có `cloze` |
| 3 | `tools/tests/nhieu-cung-loai.test.mjs` | 100% nhiễu cùng loại từ, cùng dạng, không đồng nghĩa trên 100 từ TSL; thiếu thì trả `null`; vẽ lại không đổi thứ tự |
| 3 | `tools/tests/o-go.test.mjs` | Bảng ở mục 4.3.3; `affect`/`effect`; `colour`/`color`; `đ`; chuỗi 200 ký tự |
| 4 | `tools/tests/nhip-thi.test.mjs` | Mốc 31, 30, 15, 14, 8, 7, 0 ngày và đã qua; tắt `auto`; `ms` kẹp `0..60000` |
| 4 | `tools/tests/doc-theo-cum.test.mjs` | Cụm 3–7 từ; bỏ dấu `/` ra đúng câu gốc; `the` không bị coi là hiếm; câu `1T` |

### 6.2. Kịch bản biên bắt buộc

| Kịch bản | Phải thấy |
| --- | --- |
| Telex bật khi gõ `address` | Nhắc tắt bộ gõ, không mất lượt. `Enter` để chốt chữ không nộp bài |
| Chuỗi 200 ký tự không dấu cách ở từ, nghĩa, câu, ghi chú | Không tràn ngang ở 375 px, nút vẫn bấm được |
| `address` (n) có sẵn, lưu `address` (v) | Hai thẻ, hai lịch. Bỏ lưu thẻ mới không đụng thẻ cũ |
| Khôi phục sao lưu của `2.13.0` | Số thẻ, `due`, `stability` giống hệt; nâng cấp chạy với mặc định |
| Mở bằng `file://` | Tra, lưu, ôn, bản đồ chạy được; không có yêu cầu mạng |
| Mở bằng `node tools/server.mjs --data .tmp/du-lieu` | Đánh dấu "Đã biết", tải lại trang, vẫn còn |
| Mất kết nối máy chủ khi đang lưu | Thao tác nằm trong hộp thư đi, tự gửi lại, không nhân đôi |
| Bấm đúp nút Lưu | Lưu rồi bỏ lưu đúng một lần mỗi cú bấm có chủ ý; `e.detail > 1` bị bỏ qua |
| Qua nửa đêm giữa lượt | Hạn mức và `vacationUntil` tính theo ngày mới ở lượt sau |
| Vào Thi thật khi ô tra đang mở | Ô tra đóng ngay |

### 6.3. Lệnh kiểm chung

```bash
node --test tools/tests/<tệp>.test.mjs     # khi đang sửa
npm run check                               # một lần, cuối pha
engine/.venv/Scripts/python.exe tools/ui-smoke.py --file-mode
node tools/server.mjs --data .tmp/du-lieu   # thử tay, không đụng dữ liệu thật
```

Mở Edge ẩn, kể cả qua Playwright, luôn kèm `--disable-features=AutofillAiWalletPrivatePasses`.

### 6.4. Rủi ro

| Rủi ro | Mức | Cách giảm |
| --- | --- | --- |
| Lượt tầng 2, 3 ghi nhầm vào lịch tầng 1 | Cao | `ALL_KINDS`; test `ba-tang` viết đầu tiên |
| `knownWords` ghi được nhưng tải lại là mất | Cao | Sửa cả `assembleState`; test vòng khép kín |
| **Đa số từ TSL chưa có nghĩa Việt**, nên nhiều thẻ dùng nghĩa tiếng Anh hoặc phải gõ tay | Cao | Nói rõ trong giao diện; ưu tiên từ có nghĩa; lô thử 50 từ ở mục 7 |
| Luật đồng tự mới làm bộ từ theo sách tăng số thẻ | Vừa | Không tự tách thẻ cũ; so số thẻ mỗi Stage trước và sau |
| Nhiễu cũng đúng trong câu | Vừa | Luôn hiện ý cần; nút báo hai đáp án; soát tay 100 câu trước khi gộp, ngưỡng ≤ 3 câu tranh cãi |
| Tổng lượt ôn tăng vì thêm hai lịch | Vừa | Hạn mức 10 thẻ tầng mỗi ngày; chôn anh em; sau 4 tuần xem lại số lượt |
| Lõi mới lớn, mở trang chậm | Vừa | Giữ `LIMITS` (`tools/dict-build.mjs:459`); tệp không quá 5 MB |
| `localStorage` đầy ở `file://` | Vừa | Giới hạn ngữ cảnh ở mục 3.2 |
| Nâng OEWN làm đổi nghĩa, ví dụ đang có | Thấp | Thẻ đã lưu giữ khối `dict` riêng; so 50 từ trước và sau |
| Ước lượng công lệch | Vừa | Pha 1 nặng nhất; quá 8 ngày thì tách phần nâng OEWN 2026 ra PR riêng |

### 6.5. Tiêu chí nghiệm thu (`DONE MEANS`)

**Chung cho mọi pha:** `npm run check` đạt; `ui-smoke.py --file-mode` đạt ở 1366, 1920, 375 px, sáng và tối; không thêm dependency; tài liệu đã cập nhật; người học dùng thử và đồng ý trước khi gộp.

**Pha 1**
- [ ] Lõi có đủ 1.250 từ TSL, `fa` không lặp, NOTICE đúng nguồn.
- [ ] Lưu một từ có nghĩa bằng một lần bấm trong ô tra, bằng chuột, bàn phím, màn 375 px, ở cả hai chế độ mở.
- [ ] `address` (n) và (v) là hai thẻ.
- [ ] Không từ mới nào bị hỏi trước khi được xem, khi bật Làm quen.
- [ ] Có 41 thẻ trễ thì 0 thẻ mới, có câu giải thích; còn 40 thì mở lại.
- [ ] Sao lưu `2.13.0` khôi phục không mất lịch thẻ nào.
- [ ] "Đã biết" còn nguyên sau khi tải lại ở chế độ máy chủ.
- [ ] Tắt mọi công tắc thì màn Ôn chạy như `2.13.0`.

**Pha 2**
- [ ] Thăm dò xong trong khoảng 2 phút; bấm bừa thì không lưu.
- [ ] Bốn nhóm cộng lại đúng 1.250 (TSL) và 1.744 (BSL).
- [ ] Làm xong một đề có câu sai Part 5 thì khay có từ đáp án và từ chọn nhầm. Không từ nào tự vào sổ.
- [ ] Từ vớt từ chép chính tả nghe lại được đúng câu.

**Pha 3**
- [ ] Chấm tầng 2, 3 không đổi một trường nào của `item.srs`.
- [ ] 100 câu soát tay: nhiễu cùng loại từ và cùng dạng 100%, tối đa 3 câu tranh cãi.
- [ ] Mọi dòng của bảng chấm gõ (mục 4.3.3) đúng, gồm cả Telex.
- [ ] Tắt `tiersEnabled` về lật thẻ; bật lại lịch tầng còn nguyên.

**Pha 4**
- [ ] Đổi ngày thi thì hạn mức thẻ mới đổi đúng bảng, có lời giải thích và nút tắt.
- [ ] `A` `S` `D` `Q` chạy ở chép chính tả và Xem lại, **không** chạy ở Thi thật và phòng luyện đề.
- [ ] Ngắt cụm bật tắt không làm đổi chữ chép ra.

---

## 7. Hạng mục dữ liệu tuỳ chọn (người học đã duyệt)

> **Đã duyệt.** Ngày `2026-12-31` người học chọn phương án A: mở lại lô thử 50 từ (`v7-4`), ưu tiên 13 từ TOEIC mẫu còn thiếu và 37 từ TSL đầu bảng. Việc mở lại chỉ ở mức thử 50 từ.

**Vì sao nên thử:** `data/tu-dien-hoc-tap.js` có 100 từ, trong đó 95 từ TSL (7,6%). Đây là nguồn nghĩa Việt duy nhất đi kèm Nhịp. Mẫu 30 từ đạt 29, nhưng chỉ một người chấm và biết trước nguồn; tỉ lệ lỗi thật có thể từ gần 0 tới khoảng 17% `[GỐC]`.

**Lô thử 50 từ:**

1. **Chọn:** 13 từ TOEIC mẫu còn thiếu (`address`, `reserve`, `account`, `board`, `charge`, `claim`, `issue`, `post`, `schedule`, `tender`, `reimbursement`, `résumé`, `waive`), rồi 37 từ TSL hạng cao nhất chưa có.
2. **Soạn:** mỗi từ 1–2 nghĩa theo TOEIC, một câu ví dụ có dịch, 2–3 cụm từ. Tự viết, không chép từ điển hay ứng dụng nào. Ghi thời gian thật.
3. **Cổng máy:** `node tools/learner-dict.mjs check` phải 0 lỗi, rồi mới `merge`.
4. **Chấm mù:** trộn 50 mục mới với 50 mục cũ, bỏ nhãn nguồn, xáo thứ tự; người chấm không phải người soạn. Mỗi mục: nghĩa đúng, câu tự nhiên, cụm từ dùng được.
5. **Bạn đọc 10 từ bất kỳ** trước khi gộp.

| Kết quả chấm mù của 50 từ mới | Đề xuất |
| --- | --- |
| 0–2 mục lỗi | Mở rộng theo lô 100 từ, vẫn chấm mẫu mỗi lô |
| 3–5 mục lỗi | Sửa quy trình, thử lại 50 từ khác |
| Trên 5 mục lỗi | Dừng, giữ cách tự gõ nghĩa |

Chỉ ước lượng công cho đủ 1.250 từ **sau khi** có thời gian đo thật. Lô này là PR riêng, tách hẳn tiến độ bốn pha, và không đổi mã ứng dụng.

---

## 8. Hồ sơ đối chiếu nguồn và bằng chứng

### 8.1. Tài liệu gốc

| Tệp | Dùng cho |
| --- | --- |
| `.tmp/nghien-cuu-3/BAO-CAO.md` | Phát hiện chính, bảng chấm ý tưởng, ba hướng A, B, C |
| `.tmp/nghien-cuu-3/HIEN-TRANG-MAIN.md` | Phần đã có và 10 khoảng trống trên `main` |
| `.tmp/nghien-cuu-3/NGUON-TAI-LIEU.md` | Số đo từ điển, xếp loại nguồn, bốn bẫy giấy phép |
| `.tmp/nghien-cuu-3/BUOC-5-PHAN-BIEN.md` | Phản biện độc lập và năm kết luận yếu nhất |

`.tmp/` không nằm trong git và bị `node tools/content.mjs clean` xoá. Muốn giữ bằng chứng lâu dài thì chép bốn tệp này vào `docs/` trước khi dọn.

### 8.2. Nghiên cứu dùng để quyết định

DOI dưới đây khớp thư mục trên Crossref theo báo cáo. Nội dung chỉ được đọc ở tóm tắt.

| Quyết định | Nguồn |
| --- | --- |
| Chú giải tiếng Việt | Yanagisawa, Webb và Uchihara (2020), `10.1017/s0272263119000688` |
| Không ép viết ngày đầu | Barcroft (2002), `10.1111/0023-8333.00186`; (2004), `10.1191/0267658304sr233oa`; (2006), `10.1191/0267658306sr276oa` |
| Không gom đồng nghĩa | Tinkham (1993), `10.1016/0346-251x(93)90027-e`; Waring (1997), `10.1016/s0346-251x(97)00013-4` |
| Nhiễu cạnh tranh, luôn phản hồi | Little và cộng sự (2012), `10.1177/0956797612443370`; Butler và Roediger (2008), `10.3758/mc.36.3.604` |
| Gợi ý từng nấc | Finn và Metcalfe (2010), `10.3758/mc.38.7.951` |
| Lỗi "rất chắc mà sai" | Butterfield và Metcalfe (2001), `10.1037/0278-7393.27.6.1491`; Butler, Fazio và Marsh (2011), `10.3758/s13423-011-0173-y` |
| Gặp lại trong lượt | Rawson và Dunlosky (2011), `10.1037/a0023956` |
| Tách nhận ra và tự viết ra | Webb (2009), `10.1177/0033688209343854` |
| Giãn cách theo ngày thi | Cepeda và cộng sự (2008), `10.1111/j.1467-9280.2008.02209.x` |
| Không nhồi ảnh | Boers và cộng sự (2017), `10.1016/j.system.2017.03.017` |

### 8.3. Giấy phép nguồn dữ liệu

| Nguồn | Giấy phép | Trạng thái |
| --- | --- | --- |
| TSL, BSL, NAWL 1.2 | CC BY-SA 4.0 | Đang dùng, sửa cách đọc TSL |
| NGSL 1.2 | CC BY 3.0 | Đang dùng |
| Open English WordNet 2024 → 2026 | CC BY 4.0 và WordNet License | Nâng bản |
| CMUdict · Britfone | BSD 2 điều khoản · MIT | Đang dùng |
| WikiPron, tiếng Anh–Anh | Dữ liệu CC BY-SA 4.0 | Thêm |
| Bảng chính tả của Whisper | MIT | Thêm |
| Kho học tập của Nhịp | Tự soạn | Mục 7 |

`data/tu-dien-loi.js` đã phân phối theo CC BY-SA 4.0, nên thêm WikiPron không đổi giấy phép của tệp.

### 8.4. Số đã tự kiểm lại khi viết đặc tả

| Điều kiểm trên `b157420` | Kết quả `[GỐC]` |
| --- | --- |
| Lõi từ điển | 11.990 mục; 1.247 từ TSL, 1.744 từ BSL, trùng 575 |
| Từ TSL có phiên âm Anh–Anh | 1.008 |
| Mục có họ từ bị lặp | 737 |
| Từ TSL có từ hai loại từ trở lên | 378 |
| Từ TSL có trong kho học tập | 95 |
| Tệp TSL gốc | 1.250 dòng; `résumé`, `café`, `entrée` hạng 26, 105, 714 |
| OEWN 2026, bản JSON | Có `resume`, `cafe`, `entree`; không có dạng có dấu |

### 8.5. Điểm đặc tả này chốt thêm, ngoài báo cáo

Báo cáo chưa nói rõ, hoặc mã thật khác điều báo cáo giả định. Người duyệt nên xem các điểm này:

1. "Tồn đọng" chỉ tính thẻ trễ từ hôm qua trở về trước (4.1.4).
2. `knownWords` làm từ Pha 1, và phải sửa cả `assembleState` (3.4).
3. `ms`, `m` ghi từ Pha 1, thống kê ở Pha 4 (3.5).
4. Tầng 3 xét khoảng ôn của **tầng 2**, không phải tầng 1 (4.3.1).
5. Thẻ tầng có hạn mức riêng 10 thẻ mỗi ngày (4.3.1).
6. Từ đang có thẻ thêm `cloze`, `rev`, `forms` không mở thêm lịch tầng cùng kĩ năng (4.3.1).
7. "Mục tiêu Nói & Viết" là nhãn trên từng từ, không suy từ cài đặt (4.3.1).
8. Nhiễu phải cùng dạng với chữ trong câu, không chỉ cùng loại từ (4.3.2).
9. `S` không dùng ở màn nhại theo; bốn phím không dùng ở phòng luyện đề (4.4.2).
10. "Từ hiếm" phải loại cả NGSL và NAWL (4.4.2).

### 8.6. Chưa kiểm

- Bản phát hành OEWN 2026 có gói WNDB hay chỉ có JSON.
- Độ phủ phiên âm Anh–Anh thật sau khi thêm WikiPron; con số khoảng 98% trong báo cáo là ước lượng.
- Số cặp chính tả Whisper gây nhầm giữa hai từ TOEIC khác nhau.
- Tỉ lệ nhiễu gây tranh cãi trên câu TOEIC thật.
- Số lượt ôn tăng thêm bao nhiêu khi mỗi từ có tới ba lịch.
