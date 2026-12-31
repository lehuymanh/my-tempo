# Đồng bộ nội dung lớp vào ứng dụng

Đọc khi cần hiểu điều gì xảy ra sau `npm run build`, hoặc khi sửa `js/domain/content-sync.js`. Mã là chuẩn; tệp này tóm tắt để không phá vỡ nó.

## Luồng dữ liệu

```
content/sessions/<id>/session.json + lesson.md
  → node tools/content.mjs build (kiểm tra schema + quy tắc, gắn hash từng mục)
  → data/content.js (window.TA_CONTENT, nạp bằng <script> nên chạy qua file://)
  → mở hoặc tải lại index.html: TA.content.sync(state, TA_CONTENT) hợp nhất vào dữ liệu trong trình duyệt
```

Agent chỉ ghi được phía `content/`. Dữ liệu người học (localStorage, IndexedDB) chỉ đổi khi người học mở ứng dụng. Có thay đổi thì ứng dụng hiện thông báo "Nội dung lớp: …" kèm nút "Mở".

## Ai sở hữu trường nào

| Nội dung sở hữu (ghi đè khi nguồn đổi) | Người học sở hữu (không bao giờ ghi đè) |
| --- | --- |
| buổi: `title`, `date`, `time`, `parts`, tài liệu (`session.material`: lesson.md, `resources`, `source`), `flags` (ứng dụng hiện "Cần kiểm tra: N mục") | ghi chú Cornell, tự đánh giá, "ghi thêm" bài học, trạng thái buổi |
| từ: nghĩa, phiên âm, loại từ, ví dụ, cụm từ; `note` chỉ khi nguồn có `note`; `audio`, `audioCredit`, `image`, `imageCredit`, `emoji`, `family`; `ipa2`, `ipa2Source`, `dict` (bản 4, nguồn có thì nguồn thắng) | tiến độ ôn (`srs`), lịch thẻ thêm (`cards`), ảnh tự thêm (`imageFile`), số lần gặp, mẹo nhớ tự viết, `dict` người học tra trên thẻ của lớp (giữ khi nguồn không có `dict`) |
| bài: đề, câu hỏi, đoạn văn, đáp án, hạn nộp, hướng dẫn, `origin` (`tro-ly` hiện nhãn "Trợ lý soạn"), `exam` (đề thi thử trên máy, bản 4) | kết quả, lần làm (`attempts`, giữ mọi lần: kể cả điểm ước tính `exam`/`estimate` mà màn kết quả phòng thi dùng để so các lần thi), ngày làm thật (`doneAt`), sổ lỗi sai và lời tự giải thích (`why`), lần thi dở (`examRun`) |
| bài chép chính tả (`dictations`, bản 4): tên, tệp nghe, video hoặc giọng máy, câu và mốc, tóm tắt, câu trọng tâm, nhãn, độ khó | tiến độ chép từng câu (`progress`), mốc và chữ tự sửa (`overrides`); bài tự tạo trong ứng dụng là của người học cả bài |

- `goal` chỉ được điền khi người học chưa tự viết mục tiêu.
- Học từ vựng (Pha 1), đều là **của người học**, đồng bộ không ghi và không xoá: `vocab[].senseTag`, `introDone`, `hardFlag`, `leech`, `contexts`, `wrongChoices`, `suspended`; vùng `state.knownWords` (từ "Đã biết"); `settings.vocabUpgrade`; cùng `badContexts`, `tier`, nhãn `nói-viết` trong `tags` và lịch tầng `cards.context`, `cards.produce` (Pha 3). Riêng `vocab[].meaningLang: 'en'` chỉ đánh dấu nghĩa đang là tiếng Anh: đồng bộ ghi nghĩa mới (tiếng Việt) thì xoá cờ này. Luật làm sạch ở `js/core/store.js` (`VOCAB_RULES`, `known`).
- Học từ vựng (Pha 4): `settings.vocabUpgrade.examBudgetMode` (`'auto'` | `'off'`) và `slashReading` là của người học. Ngân sách ngày thi (`q.exam` của `TA.srs.buildQueue`), tốc độ phản xạ (`TA.stats.reflex`, tính từ `reviewLog[].ms`, `m`) và trang trí đọc (`js/domain/reading-aid.js`) chỉ tính khi hiển thị, không ghi vào dữ liệu.
- Học từ vựng (Pha 2): `knownWords.probeDoneAt`, `knownWords.probeEstimate` (thăm dò 2 phút, của người học; không được làm sạch nên giao diện tự kiểm số 0..1). Thẻ từ khay gợi ý sau bài không có `card.source`, nguồn nằm ở `contexts[].source` (`js/domain/harvest.js`).
- Trường mới của từ, bài, buổi (bản dữ liệu 3): đồng bộ kiểm tra lại trước khi ghi. Đường dẫn `audio` (khoá `us`, `uk`, `au`, `ca`) và `image` phải nằm trong thư mục tai-lieu/, không có `..`, đúng đuôi tệp; `emoji` là một emoji; `family` là `[{ word, pos }]`. Giá trị sai bị bỏ. Trường nguồn bỏ đi thì cũng bị gỡ khỏi thẻ. `mau` không hiện gì trong ứng dụng.
- Bản dữ liệu 4: mục của `dict` không có nguồn hợp lệ bị bỏ; `ipa2Source` chỉ đi cùng `ipa2`; `exam` được chép nguyên như câu hỏi. Bài chép chính tả: tệp phải nằm trong tai-lieu/ (hoặc là tệp giữ chỗ của bài mẫu), câu mang chỉ số `i` theo thứ tự trong `segments`; nguồn đổi thì giữ `progress`, `overrides` của câu còn trong bài, bỏ mục của câu không còn.
- `dict` (bản 4): nguồn có `dict` thì nguồn thắng và ghi đè; nguồn không có `dict` thì **giữ** `dict` mà người học tra bằng nút "Tra từ điển" trên thẻ của lớp (như `note`). Thẻ mang `contentDict: true` khi `dict` của nó do nội dung ghi: nguồn bỏ `dict` thì gỡ (như mọi trường nguồn). `dict` không có cờ này là của người học: người học tra lại (`TA.vocab.update` với `dict`) thì cờ bị gỡ; `dict` có từ trước khi có cờ coi là của người học (giữ, không gỡ).
- `imageFile` chỉ là id tệp trong IndexedDB; dữ liệu ảnh không bao giờ nằm trong state. Xoá từ thì xoá luôn tệp ảnh đó.
- Mỗi mục mang `hash`; mục chỉ được cập nhật khi `hash` nguồn đổi. `data/content.js` có `hash` tổng; trùng thì bỏ qua cả lần đồng bộ.

## Khoá đồng bộ

| Mục | Khoá | Hệ quả |
| --- | --- | --- |
| Buổi | `s:<tên thư mục>` | Đổi tên thư mục = buổi mới, buổi cũ ở lại. Sửa ngày: chỉ sửa `date`, buổi chuyển sang ngày mới và giữ ghi chú, kết quả (xem "Sửa ngày" dưới đây) |
| Từ | `v:<tên thư mục>:<word bỏ dấu, chữ thường>` | Sửa chính tả `word` = thẻ mới |
| Bài | `e:<tên thư mục>:<id bài>` | Đổi `id` bài = bài mới |
| Câu | `id` câu trong bài | Sổ lỗi sai gắn với `id` câu (`qid`); đổi `id` làm mất liên kết |
| Bài chép chính tả | `d:<tên thư mục>:<id bài>` | Đổi `id` = bài mới; tiến độ, mốc tự sửa gắn với vị trí câu trong `segments` |

## Sửa ngày

- Từ và bài do đồng bộ tạo của buổi mà vẫn ở ngày cũ được chuyển sang ngày mới. Mục người học đã tự đổi ngày được giữ. Bài đã làm chỉ chuyển khi ngày mới không sau ngày làm (`doneAt`), cùng quy tắc với lúc làm xong bài.
- `dueDate` không tự đổi theo: hạn nộp là nội dung của bài, agent sửa trong `session.json` nếu cần (hỏi người học).

## Gắn vào buổi đã có

- Buổi nội dung chưa có trong trình duyệt được **gắn vào buổi cùng ngày** do người học tạo (vd. từ lịch lớp) nếu buổi đó chưa gắn nội dung, không phải dữ liệu mẫu và không ở trạng thái "Nghỉ". Không có thì tạo buổi mới.
- Việc gắn chỉ xảy ra ở lần đồng bộ **đầu tiên** của buổi nội dung. Sửa `date` sau khi người học đã mở ứng dụng thì buổi chuyển sang ngày mới; buổi người học có sẵn ở ngày đó (vd. từ lịch lớp, không phải mẫu, không "Nghỉ") mà còn **trống** (không ghi chú, tự đánh giá, mục tiêu, tài liệu, tệp, từ, bài hay bài chép chính tả) thì bị gỡ và giờ học của nó chuyển sang buổi bài học nếu nội dung không ghi giờ (`sessionsMerged`). Buổi đó đã có dữ liệu thì **không** gộp: ngày đó có hai buổi (`sessionsSameDay`, thông báo nhắc người học chép ghi chú sang rồi xoá buổi thừa).
- Buổi mới: ngày đã qua là "Đã học"; hôm nay có `time` chưa tới giờ, hoặc ngày sau hôm nay, là "Sắp học".

## Từ trùng

- Từ đã có trong sổ (người học tự thêm, hoặc thuộc buổi khác) **không bị nội dung lớp chiếm**: bản trùng bị bỏ qua (`vocabSkipped`). Validator cảnh báo từ trùng giữa các buổi; xoá bản ở buổi mới.
- Thẻ mẫu không chặn thẻ lớp: thẻ lớp được thêm riêng và còn lại sau khi xoá dữ liệu mẫu.

## Gỡ mục cũ (prune)

Chạy trước mỗi lần đồng bộ. Mục do đồng bộ tạo (`contentOwned`) mà khoá biến mất khỏi một buổi **vẫn còn** trong `content/` (sửa chính tả `word`, xoá từ hay bài khỏi `session.json`, đổi `id` bài) bị gỡ **chỉ khi người học chưa đụng tới**:

- Thẻ: chưa ôn lần nào, chưa có mẹo nhớ và chưa có ảnh tự thêm (`imageFile`).
- Bài: trạng thái chưa làm, không có lần làm, lỗi sai, kết quả, dự đoán, số phút hay ghi chú.
- Bài chép chính tả: chưa chép câu nào (`progress` trống) và chưa sửa mốc hay chữ (`overrides` trống).

Mục đã ôn hoặc đã làm được giữ lại (nhắc người học tự xoá nếu cần). Mục người học tự tạo không bao giờ bị gỡ. Xoá cả thư mục buổi khỏi `content/` **không** xoá gì trong trình duyệt.

## Đáp án đổi

- Đáp án trong nguồn đổi: đáp án và lời giải của đề ghi trong sổ lỗi sai được cập nhật theo `id` câu. `why`, lựa chọn đã chọn và trạng thái "đã sửa" của người học giữ nguyên. Thẻ ôn tạo từ lỗi ("Tạo thẻ ôn") đi theo đáp án và lời giải mới, trừ trường người học đã tự sửa trên thẻ.
- Đáp án bị rút lại (`answer` về `null`): đáp án trong sổ lỗi sai và trên thẻ để trống, bài hiện nút chấm lại.
- Lần làm cũ **chỉ** được chấm lại khi người học bấm "Chấm lại theo đáp án mới" ở màn hình giới thiệu bài. Khi chấm lại, lỗi mà lựa chọn đã ghi không còn sai theo đáp án mới (khoá đổi thành đúng lựa chọn đó, hoặc bị rút lại) được gỡ khỏi sổ; lỗi người học đã viết lý do hoặc đã tạo thẻ thì giữ, đánh dấu "Đáp án đã đổi" (`voided`, không tính là lỗi).
- Sau đồng bộ, bài đã làm mà kết quả sẽ khác theo đáp án mới được báo trong thông báo khởi động ("… có đáp án mới: mở bài để chấm lại", nút "Mở bài"; báo cáo đồng bộ có `exercisesUpdatedIds`) và hiện nhãn "Có đáp án mới" ở danh sách bài.
- Câu có `answerSource: "tro-ly"` hiện nhãn "Đáp án do trợ lý đề xuất" sau khi kiểm tra câu; màn hình giới thiệu bài nêu số câu như vậy.

## Mục người học đã xoá

Xoá buổi, từ hoặc bài trong ứng dụng ghi khoá vào `state.contentIgnore`; mục đó không được thêm lại ở lần đồng bộ sau, kể cả khi nguồn đổi. Sau "Xoá buổi", từ và bài còn giữ của buổi đó vẫn nhận cập nhật của nội dung (kể cả đáp án đến sau), nhưng không có từ hay bài mới nào được thêm và buổi không được tạo lại. Người học khôi phục trong **Cài đặt → Nội dung lớp → Khôi phục … mục đã xoá**, và có nút "Đồng bộ lại".

## Khi sửa content-sync.js

- Hàm `sync(state, content)` thuần theo `state`, kiểm thử được ngoài trình duyệt; mọi thay đổi cần test trong `tools/test.mjs` (xem các test "Đồng bộ: …").
- Không bao giờ ghi đè trường người học sở hữu; không gỡ mục người học đã đụng tới.

## Từ điển khi chạy

- `GET /api/dict` trả `{ word, cached, view }`, cả phản hồi ≤ 8 KB. `view` chỉ để hiển thị, không ghi thẳng vào thẻ: thẻ chỉ nhận `dict` dựng từ nghĩa người học chọn (`TA.dictEngine.cardDict` → `TA.vocab.dictOf`).
- Luật xếp hạng, ngân sách và lọc câu nằm ở một chỗ: `js/domain/dict-rank.js` (`TA.dictRank`); Node nạp cùng tệp qua `tools/lib/domain-loader.mjs`.
- Câu dán và câu GOV.UK đã chọn nằm ở `contexts[]` của thẻ (`kind: 'press'`, `origin: 'pasted' | 'auto'`).
- Chữ của Merriam-Webster chỉ ở RAM: không ghi đĩa, SQLite, thẻ, sao lưu hay log.

