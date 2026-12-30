# Tra từ, lưu từ và học từ chủ động hơn: báo cáo để bàn

- **Ngày:** 2026-12-29, trên bản 2.13.0 (commit `b131b9a`).
- **Cập nhật cùng ngày:** đã dùng thử năm ứng dụng (mục 4), sửa đề xuất ở mục 3, 6, 9 theo kết quả đó.
- **Đã thay một đề xuất:** bậc 1 không còn "đoán nghĩa trước", vì bằng chứng không ủng hộ. Bản thiết kế mới nhất: `docs/thiet-ke-hoc-tu-moi.md`.
- **Trạng thái:** bản để bàn. Chưa sửa mã phần học từ. Việc nào được chốt sẽ thành dòng mới trong `docs/ke-hoach.md`.
- **Nối tiếp:** `docs/nghien-cuu-on-tu-vung.md` (13/12), `docs/khoa-hoc-hoc-tap.md`.

## 1. Kết luận

1. **Cửa sổ tra nhanh bung toàn màn hình là do Windows trên máy này, không phải do kích thước Nhịp đặt.** Nhịp đã xin cửa sổ 520 × 720, nhưng máy phóng to mọi cửa sổ mới, kể cả cửa sổ không liên quan tới trình duyệt. Vì vậy tra từ nên nằm **trong Nhịp**, không dựa vào cửa sổ của hệ điều hành.
2. **Từ cửa sổ đó không thể thêm từ**, vì nó là trang của Merriam-Webster. Nhịp không đọc hay gắn nút vào trang của người khác được. Ô tra trong Nhịp giải quyết luôn việc này.
3. **Chỗ yếu nhất là dữ liệu, không phải giao diện.** Trong 1.247 từ của danh sách TOEIC (TSL), Nhịp chỉ có nghĩa tiếng Việt cho 95 từ (7,6%) và câu ví dụ trọn vẹn cho 127 từ (10,2%).
4. **Ôn từ thấy đơn giản vì mặc định chỉ có một kiểu thẻ:** nhìn từ, lật, tự chấm. Bốn kiểu khó hơn đã có trong mã nhưng đang tắt, và chỉ bật được một kiểu cho cả sổ từ.
5. **Đề xuất:** giữ FSRS để xếp lịch, thay cách hỏi. Mỗi từ đi qua năm bậc, từ nhận ra tới dùng được, và máy chấm thay cho tự chấm ở phần lớn lượt.

## 2. Cửa sổ tra nhanh

### Đã thử gì

Mở cửa sổ 520 × 720 đúng như `js/features/mw.js` đang làm, trên máy của bạn, với hồ sơ trình duyệt tạm:

| Trường hợp | Kích thước thật |
| --- | --- |
| Edge, Nhịp mở kiểu ứng dụng, cửa sổ Nhịp cỡ thường | Phóng to, 1722 × 1034 |
| Edge, Nhịp mở kiểu ứng dụng, cửa sổ Nhịp phóng to | Phóng to, 1722 × 1034 |
| Edge, Nhịp mở trong thẻ thường | Phóng to, 1722 × 1034 |
| Chromium, cả hai kiểu mở | Phóng to, 1722 × 1034 |
| Mở xong rồi ra lệnh thu nhỏ (`resizeTo`) | Vẫn phóng to |
| Cửa sổ Windows thuần 520 × 400, không có trình duyệt | Phóng to, 1723 × 1035 |
| Cửa sổ nổi "Document Picture-in-Picture", xin 420 × 560 | **Đúng 420 × 560** |

**Nguyên nhân nhiều khả năng:** Windows đang coi laptop này là máy tính bảng. Giá trị `ConvertibleSlateMode` trên máy là 0, trong khi Microsoft khuyên đặt 1 cho laptop. Tôi chưa đổi giá trị này để thử, nên mối liên hệ với việc phóng to vẫn là suy luận. Máy khác có thể không gặp lỗi.

### Ba cách làm

| | Cách | Được | Mất |
| --- | --- | --- | --- |
| **A (đề xuất)** | Ô tra nhỏ nằm trong trang Nhịp | Luôn đúng cỡ, thấy câu đang đọc, lưu từ được, chạy khi mất mạng | Chỉ dùng được khi đang ở trong Nhịp |
| B | Cửa sổ nổi Picture-in-Picture, nội dung giống A | Nổi trên mọi ứng dụng, dùng khi đọc PDF hay web khác; chạy cả khi mở bằng `index.html` | Safari không có; mỗi lần mở phải bấm |
| C | Giữ cửa sổ Merriam-Webster, chỉnh kích thước | Ít việc | Không sửa được trên máy này, và vẫn không lưu được từ |

Đề xuất làm A trước, rồi thêm nút "Tách ra" dùng B. Merriam-Webster, Cambridge, Oxford còn là liên kết phụ ở cuối ô.

```
 … please submit the form to be [reimbursed] for travel …
                                 ┌──────────────────────────────────┐
                                 │ reimburse  v.   🔊 US  🔊 UK   ✕ │
                                 │ /ˌriːɪmˈbɜːrs/     (reimbursed)  │
                                 ├──────────────────────────────────┤
                                 │ ◉ hoàn trả chi phí               │
                                 │ ○ bồi hoàn                       │
                                 │                                  │
                                 │ Câu ví dụ                        │
                                 │ ◉ Câu bạn đang đọc               │
                                 │   "…to be reimbursed for travel" │
                                 │ ○ Từ điển · có bản dịch          │
                                 ├──────────────────────────────────┤
                                 │ [ Lưu vào sổ từ · Enter ]  Sửa   │
                                 │ Merriam-Webster · Cambridge   ⧉  │
                                 └──────────────────────────────────┘
```

Lưu một lần là có đủ từ, nghĩa, câu, nguồn câu và buổi học. Có nút Hoàn tác, vì lưu một chạm thì dễ chạm nhầm (LingQ không có nút này trong màn đã thử). Không mở biểu mẫu dài. Từ đã có trong sổ thì ô hiện "Đã có", kèm mức nhớ và nút thêm câu mới.

## 3. Nghĩa và câu ví dụ

### Đo trên dữ liệu đang có

| Danh sách | Số từ | Có nghĩa tiếng Việt | Có ví dụ (chỉ tiếng Anh) | Ví dụ là câu trọn vẹn 6–24 từ |
| --- | --- | --- | --- | --- |
| TSL (TOEIC) | 1.247 | 95 (7,6%) | 707 (56,7%) | 127 (10,2%) |
| BSL (thương mại) | 1.744 | 55 (3,2%) | 1.094 (62,7%) | 212 (12,2%) |
| Cả từ điển | 11.990 | 98 (0,8%) | 7.237 (60,4%) | 1.293 (10,8%) |

Không có câu ví dụ nào cho *deadline*, *shipment*, *itinerary*, *venue*, *warranty*, *applicant* trong từ điển lõi. *Attire* chỉ có "formal attire". Lõi lấy từ WordNet, vốn không viết cho người học. Kho 100 từ biên soạn riêng (`data/tu-dien-hoc-tap.js`) thì tốt: 205 ví dụ, câu nào cũng có bản dịch.

Tra trực tuyến (Wiktionary, vi.wiktionary) đã có nhưng mặc định tắt. Tôi chưa đo độ phủ của nó, vì lệnh mạng cần bạn đồng ý trước.

### Thứ tự lấy câu ví dụ nên dùng

1. **Câu người học vừa đọc**, kèm tên bài. `selection-card.js` đã tách được câu này, nhưng chưa ghi nguồn.
2. Câu khác trong bài, đề, bài chép đã làm (`sessionExamples` trong `js/domain/dict.js`).
3. Kho học tập có bản dịch.
4. WordNet, chỉ khi là câu trọn vẹn.
5. Tra trực tuyến, khi người học cho phép.

**Không nên lấy Tatoeba làm nguồn chính.** Clozemaster dùng kho này, nên tôi xem được chất lượng thật qua 18 câu Anh – Việt: có câu sai ngữ pháp ("How to say XXX in Dutch?"), văn nói ("I wanna come back to Lucca"), và thành ngữ bị dịch từng chữ ("set the world on fire" thành "nhấn chìm cả thế giới trong biển lửa"). Khoá Anh – Việt có 4.595 câu, trong đó nhóm từ 5.000–10.000 chỉ có 630 câu. Khớp với nhận xét cũ ở `docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md`: giọng đời thường, cần lọc.

### Lấy nghĩa tiếng Việt ở đâu

| | Cách | Được | Mất |
| --- | --- | --- | --- |
| **A (đề xuất)** | Biên soạn tiếp kho học tập, từ 100 lên đủ 1.247 từ TSL, theo lô, qua cổng kiểm `tools/learner-dict.mjs check` | Đúng nghĩa TOEIC, ví dụ có dịch, dùng khi mất mạng | Nghĩa do AI soạn, cần bạn duyệt mẫu từng lô |
| B | Đóng gói nghĩa từ vi.wiktionary (CC BY-SA) | Phủ rộng ngay | Nghĩa dài, có mục cũ, lẫn nghĩa hiếm; chưa đo chất lượng |
| C | Bật tra trực tuyến mặc định | Ít việc nhất | Gửi từ ra mạng, chậm, mất mạng là hết |

A và B bổ sung cho nhau: A cho từ TOEIC cốt lõi, B làm lớp dự phòng có nhãn nguồn.

## 4. Các ứng dụng khác làm gì

### Năm ứng dụng đã dùng thử

Dùng bản web ngày 29/12/2026, tài khoản mới, gói miễn phí, mỗi ứng dụng một hoặc hai lượt ngắn. Phần lớn đáp án do máy điền, nên không kết luận được về độ khó hay cảm giác mỏi. Chưa xem: trò chơi và lưu từ trong video của Parroto, nhập bài riêng của LingQ, vòng thứ hai của Vocabulary.com.

| Ứng dụng | Đã thử | Nên học | Nên tránh |
| --- | --- | --- | --- |
| [LingQ](https://www.lingq.com/) | Đọc một bài, lưu 2 từ, ôn 4 câu | Chạm một lần là lưu đủ nghĩa Việt, câu đang đọc và bản dịch câu; từ đang học được tô màu ở mọi trang; ôn ngay cạnh bài, hỏi xen kẽ các từ | Nghĩa máy gán sai (*the* = "câu chuyện", *are* = "rất"); *customer* và *customers* tính là hai từ; tô cả bài rất rối |
| [MochiVocab](https://mochidemy.com/en/) | Học 11 từ TOEIC, rồi ôn sau 1 giờ | Thấy từ trong câu trước khi thấy nghĩa; sau đó nghe rồi gõ, nhìn nghĩa rồi gõ. Lượt ôn trộn năm dạng câu, có dạng đáp án **chỉ có tiếng**; từ đúng lên cấp, từ sai ở lại | Hỏi một từ ba lần liền; dạy cùng lúc *compare, comparable, comparative*; trắc nghiệm chỉ hai đáp án; quảng cáo và quà chen giữa |
| [Clozemaster](https://www.clozemaster.com/) | Điền từ 10 câu (gõ), nghe 10 câu | Chữ đổi đỏ ngay khi gõ lệch, sai một chữ thì báo "Off by 1 letter" và cho sửa; nghe hết câu mới hiện chữ; từ bị che là từ ít gặp nhất trong câu | Đáp án nhiễu quá lộ (*Millie has a ___: postpone, nephews, threatens, cat*); lịch ôn cố định 1, 10, 30, 180 ngày |
| [Vocabulary.com](https://www.vocabulary.com/) | Một vòng 10 câu | Bốn dạng câu; câu lấy từ sách báo thật, có ghi nguồn; đáp án nhiễu cùng loại từ; mỗi từ có mức thuộc | Chỉ trắc nghiệm; từ quá dễ (*laptop*) vì không hỏi trình độ |
| [Parroto](https://parroto.app/) | Học một từ trong bộ 600 từ TOEIC | Vào là gõ, có hình, định nghĩa và câu che từ; gợi ý chữ cái đầu | Gõ xong vẫn phải tự chấm bốn mức; bấm "Again" vẫn tính xong 1/22 thẻ |

**Trả lời sai thì sao?** Đây là chỗ năm ứng dụng khác nhau nhất.

| | Khi gõ gần đúng | Hỏi lại từ sai trong lượt |
| --- | --- | --- |
| Clozemaster | Chỉ ra lệch một chữ, cho sửa | Có, sau khoảng 9 câu, cùng dạng câu |
| MochiVocab | Tính sai, hiện đáp án | Có, bằng dạng câu khác |
| Parroto | Chỉ báo sai, cho gõ lại | Không thấy trong lượt thử |
| LingQ | Tính sai, hiện đáp án | Không |
| Vocabulary.com | Không có câu gõ | Không |

Nhịp nên lấy cách báo lỗi của Clozemaster và cách đổi dạng câu của MochiVocab.

### Chỉ đọc trang giới thiệu

| Ứng dụng | Cách học đáng chú ý | Nên học | Không nên theo |
| --- | --- | --- | --- |
| [4English](https://apps.apple.com/vn/app/4english-learn-english-words/id1287426517) | Lưu một chạm khi đọc, xem; "hiểu nghĩa, rồi dùng trong ngữ cảnh". App Store chỉ ghi bản iPhone, iPad | Hai bước hiểu rồi dùng | Phụ thuộc AI trực tuyến |
| [WaniKani](https://knowledge.wanikani.com/wanikani/srs-stages/) | 9 giai đoạn, sai thì lùi theo số lần sai | Đặt tên giai đoạn dễ hiểu | Khoảng ôn cố định |
| [Migaku](https://migaku.com/faq/features) | Một cú bấm tạo thẻ có câu, âm thanh, hình và định nghĩa | Thẻ luôn mang theo ngữ cảnh gốc | – |
| [Anki](https://docs.ankiweb.net/templates/fields.html) | Có ô gõ đáp án, chỉ chỗ sai, nhưng vẫn tự chấm | Chỉ rõ chữ nào sai | Tự chấm khi máy chấm được |

**Khoảng trống Nhịp có thể làm tốt hơn:** không ứng dụng nào tôi thử hay đọc cho thấy lỗi chép chính tả, lỗi trong đề hay lỗi khi nói tự quay lại thành từ cần ôn. Nhịp có đủ cả bốn kỹ năng trên cùng máy, nên nối được vòng này.

## 5. Bằng chứng, và chỗ nó không ủng hộ

Tôi đọc tóm tắt, không đọc toàn văn.

| Câu hỏi | Kết quả | Áp dụng |
| --- | --- | --- |
| Nên gõ hay chọn? | Bài tập phải tự tạo ra từ cho kết quả dùng từ cao hơn bài nhận diện (Teng & Xu, 2022). Nhưng khi không cần chính tả, dạng nhận diện lại phù hợp hơn (Nakata, 2016) | TOEIC Nghe & Đọc không bắt viết. Chỉ gõ ở bậc 3 và 4, và cho qua lỗi gõ nhỏ |
| Bài sâu hay nhiều lần nhớ lại? | Ba lần điền từ giúp nhớ tốt hơn một lần viết câu (Folse, 2006) | Nhiều câu hỏi ngắn hơn là bắt đặt câu |
| Trắc nghiệm có đo đúng không? | Trắc nghiệm ước lượng cao hơn khoảng 20% so với điền từ (Sevigny và cộng sự, 2024) | Chọn đúng chưa tính là vững |
| Tự chấm có đáng tin không? | Học thẻ một mình, người học đoán điểm cao hơn thật khoảng 20%; nói đáp án thành lời thì hết chênh (Imundo và cộng sự, 2024) | Phải trả lời ra trước khi thấy đáp án |
| Hình ảnh giúp hay hại? | Hình làm lộ đáp án trước khi nhớ thì nhớ kém đi (van den Broek và cộng sự, 2021) | Giữ luật hiện tại: hình chỉ ở mặt sau |
| Ôn dồn bao nhiêu là đủ? | Nên nhớ đúng 3 lần ở buổi đầu rồi ôn lại 3 lần cách xa (Rawson & Dunlosky, 2011). Lợi ích của việc dồn buổi đầu mất dần khi có ôn lại (Vaughn và cộng sự, 2016) | Buổi đầu ngắn, dành thời gian cho lần ôn sau |
| Một câu hay nhiều câu ví dụ? | Nhiều ngữ cảnh tốt hơn về lâu dài, nhưng có thể bất lợi với người vốn từ còn ít (Oikawa & Uchihara, 2026) | Từ mới giữ một câu; từ đã nhớ mới đổi câu |
| Mẹo nhớ | Mẹo liên tưởng cộng tự nhớ lại hơn tự nhớ lại đơn thuần sau 4 tuần; mẫu nhỏ, 42 học sinh (Chiu & Hawkins, 2023) | Ô mẹo nhớ hiện khi quên |

Chưa có nghiên cứu nào thử đúng thang năm bậc dưới đây. Đó là thiết kế của tôi, ghép từ các kết quả trên.

## 6. Đề xuất: thang năm bậc

FSRS vẫn quyết định **khi nào** gặp lại. Bậc quyết định **hỏi thế nào**.

| Bậc | Người học làm gì | Ai chấm | Nền có sẵn trong Nhịp |
| --- | --- | --- | --- |
| 1. Gặp | Nghe và đọc từ trong câu, xem nghĩa ngay | Không chấm | Câu nguồn, giọng đọc |
| 2. Nhận ra | Chọn nghĩa đúng trong 4, hoặc chọn từ điền vào câu kiểu Part 5; đáp án nhiễu cùng loại từ, gồm từ dễ nhầm trong sổ | Máy | Sổ từ, từ đồng nghĩa |
| 3. Nhớ ra | Gõ từ vào chỗ trống; bí thì xin chữ cái đầu; gõ lệch thì chỉ đúng chữ sai | Máy | Thẻ "Điền từ vào câu" |
| 4. Nghe ra | Nghe hết câu rồi mới thấy chữ, gõ từ còn thiếu; hoặc đọc câu, chọn giữa các đáp án chỉ có tiếng | Máy | Thẻ "Nghe → nghĩa", chép chính tả |
| 5. Dùng được | Chọn dạng từ kiểu Part 5, chọn cụm từ đi kèm, nói hoặc viết có từ đó | Máy, phần nói và viết thì tự rà | Thẻ "Dạng từ", bài Nói & Viết |

**Chấm:** đúng ngay là *Nhớ*, đúng sau gợi ý là *Khó*, sai là *Quên*. Người học sửa được kết quả khi máy chấm oan. Gõ lệch một chữ hoặc sai dạng từ (*customer*, *customers*) thì báo "gần đúng" và cho sửa, không tính là quên.

**Bốn luật cho một lượt, rút ra từ mục 4:**

1. Không hỏi một từ nhiều lần liền; giữa hai lần hỏi có ít nhất ba từ khác.
2. Từ sai quay lại trong cùng lượt, bằng dạng câu khác. Lượt kết thúc khi từ nào cũng đúng một lần, tối đa ba lần hỏi lại.
3. Từ cùng gốc hoặc trái nghĩa không dạy mới trong cùng một buổi. Khi đã học cả hai mà vẫn lẫn thì mới đặt cạnh nhau.
4. Từ mới có nút "Đã biết" để bỏ qua. Từ chấm *Quên* không được tính vào phần đã xong.

**Khi quên:** hiện nay thẻ quay lại y hệt sau 5–10 thẻ. Đề xuất đổi manh mối: lần đầu hiện câu gốc, lần sau cho nghe, rồi mời ghi mẹo nhớ. Từ hay nhầm với nhau thì đặt cạnh nhau để phân biệt.

**Một lượt 10 phút:**

```
Khởi động        3 từ đã vững, trả lời nhanh
Đến hạn          12 câu, trộn bậc 2 đến 5 theo mức nhớ của từng từ
Từ mới           5 từ: gặp → nhận ra → nhớ ra, xen giữa các câu đến hạn
Gặp lại thật     1 đoạn ngắn từ bài đã học có chứa từ hôm nay
Kết quả          từ lên bậc, từ còn yếu và lý do
```

**Khép vòng bốn kỹ năng:** từ gõ sai khi chép chính tả, từ trong câu làm sai ở đề, từ Whisper nghe chưa chắc khi nói được đưa vào "Từ nên ôn". Người học bấm một lần để nhận, không tự thêm.

**Trò chơi:** chỉ hai loại có ích rõ. "Trả lời nhanh" cho từ đã vững để luyện tốc độ đọc đề, và "Xếp lại câu" để luyện trật tự từ Part 5, 6. Cả hai không đổi lịch ôn.

## 7. Ba cách xây phần học từ

| | Cách | Được | Mất |
| --- | --- | --- | --- |
| 1 | Bật và trộn bốn kiểu thẻ đang có, thêm ô gõ và chọn có chấm máy | Nhỏ, chắc, thấy khác ngay | Chưa có bậc, chưa thấy tiến bộ |
| **2 (đề xuất)** | Thang năm bậc như mục 6, làm bước 1 trước | Học chủ động hẳn, tận dụng dữ liệu bốn kỹ năng | Đụng `srs.js`, `review.js` và dữ liệu thẻ cũ, cần chuyển đổi cẩn thận |
| 3 | Học qua bài đọc kiểu LingQ: tô màu mọi từ theo mức nhớ, học ngay trong bài | Tự nhiên nhất | Lớn nhất, cần nhiều bài đọc; Nhịp phát hành không kèm bài |

### Thứ tự làm

1. ~~Sửa hai lỗi P1 của đợt kiểm thử này (mục 8): A-02, B-01.~~ Đã xong, đã gộp ở PR #83.
2. Ô tra trong Nhịp và lưu một lần bấm.
3. Mở rộng kho nghĩa và ví dụ cho danh sách TSL.
4. Trộn kiểu thẻ, chấm máy.
5. Thang năm bậc, xử lý khi quên.
6. Khép vòng bốn kỹ năng, "Trả lời nhanh", "Xếp lại câu".

Bước 2 đứng trước bước 3 để từ mới lưu có câu gốc ngay. Bước 3 đứng trước bước 4 vì câu hỏi điền từ cần có câu tốt.

## 8. Kết quả kiểm thử

### Sáu persona, mảng từ vựng (Antigravity 2, Gemini Helium)

Báo cáo đầy đủ: `docs/thu-nghiem/2026-12-29-qa/B-persona.md`. Không ai mất dữ liệu, nhưng cả sáu persona đều gặp ít nhất một chỗ vướng.

| Đo được | Kết quả |
| --- | --- |
| Lưu một từ đủ từ, nghĩa Việt, câu ví dụ | Bôi đen rồi "+ Thẻ": 4 lần bấm với từ có trong kho 100 từ; từ ngoài kho phải tự gõ nghĩa. Từ ô Merriam-Webster: không lưu được |
| 40 từ TOEIC, tra ngoại tuyến | 17 có nghĩa Việt, 28 có ví dụ, 17 có ví dụ kèm bản dịch; 0 trong 6 cụm từ tìm thấy; 5 từ hiện nghĩa hoặc ví dụ lệch |
| 20 thẻ ôn | 0 lần phải gõ hay chọn; 20 lần lật rồi tự chấm, kể cả khi bật thẻ thêm |
| Thẻ quên | Gặp lại sau 5–10 thẻ, giống hệt lần trước |

Ví dụ lệch: *quarterly* cho câu "two coats of arms borne quarterly", *subsidiary* hiện nghĩa "phụ tá" trước "công ty con".

Tôi tái hiện độc lập các lỗi chính và xếp lại mức:

| Mã | Lỗi | Agent xếp | Tôi xếp | Lý do |
| --- | --- | --- | --- | --- |
| B-01 | Nhập CSV mã Windows-1258 (Excel tiếng Việt) lưu chữ hỏng, không cảnh báo. Đã báo ngày 16/12 (TV-1) | P1 | **P1** | Tái hiện được; làm hỏng dữ liệu người học nhập vào |
| B-02 | Bề ngang 375 px: linh vật che nút "Quên", nút `Aa` che nút "Nhớ" | P1 | P2 | Tái hiện 4/4 lượt, che khoảng 15% và 5%. Nhịp chỉ mở được trên chính máy tính, nên chỉ gặp khi thu hẹp cửa sổ |
| B-03 | Mất mạng thì tra từ báo lỗi kỹ thuật | P1 | P3 | Chỉ mất Internet thì tra vẫn chạy. Lời báo này hiện khi Nhịp đã tắt, và đã có lời báo đúng bên cạnh |
| B-05 | Ôn bằng bàn phím: chấm xong thì tiêu điểm rơi khỏi thẻ | P2 | P2 | Tái hiện được |
| B-06 | Vừa bấm "Quên" mà thẻ ghi "Khả năng nhớ bây giờ: 100%" | P2 | P2 | Tái hiện được |
| B-07 | Thêm nhiều từ liền nhau thì các thông báo xếp chồng, che nút | P2 | P2 | Tái hiện được, 8 thông báo cùng lúc |
| B-08 | Có 28 từ mới, chỉ báo 15, không nói 13 từ đang chờ. Đã báo ngày 16/12 (TV-9) | P2 | P2 | Tái hiện được |
| B-12 | Bấm Space rồi 2 liền tay là chấm "Nhớ" ngay; không có Hoàn tác | P2 | P2 | Tái hiện được |

B-04, B-09, B-10, B-11, B-13 (P2) và bốn lỗi P3 tôi chưa tự tái hiện, xem báo cáo của agent. B-11 khớp với số đo riêng ở mục 3.

Agent đo cửa sổ Merriam-Webster đúng 520 × 720 vì chạy trình duyệt ẩn. Trên màn hình thật của bạn thì bị phóng to như mục 2.

### Từng tính năng và một luồng trọn vẹn (Antigravity 1, Gemini Helium)

Báo cáo đầy đủ: `docs/thu-nghiem/2026-12-29-qa/A-tinh-nang.md`.

- **34 mục tính năng:** 19 Đạt, 12 Lỗi, 3 Chưa chạy. Không có P0, P1 theo cách xếp của agent.
- **Luồng 16 bước từ máy trống:** đi hết, từ phiên học đầu tới sao lưu, xoá, khôi phục và mở lại máy chủ; số bản ghi khớp sau khôi phục.
- **`npm run check`** (agent chạy, tôi chưa chạy lại): 2.240 đạt, 0 trượt, 162 bỏ qua trên 2.402.
- **Bấm nút tự động:** 633 nút, không có nút chết.
- **Lỗi cũ đã sửa thật:** M4, M6, M7, M8, M12, M15, M19, M27, M34.
- **Chưa kiểm:** tải và dùng mô hình Kokoro, Whisper; micro thật; YouTube; chấm bằng AI; đặt báo thức; nhập gói đề và gói sách thật; trang xem lại bài Nói, bài Viết; NVDA.

| Mã | Lỗi | Agent xếp | Tôi xếp | Lý do |
| --- | --- | --- | --- | --- |
| A-02 | `tools/nut-bam-e2e.py` bấm cả nút "Tự cài" cho trợ lý AI, nên sửa cấu hình thật của Claude Desktop và Codex trên máy chạy thử | P2 | **P1** | Đã xảy ra thật lúc 13:04:50 ngày 29/12. Danh sách không bấm chỉ chặn chữ `setup-ai`, không chặn `data-ai-apply` |
| A-07 | Ghi chép đang gõ: tải lại trang có hỏi, nhưng bấm đồng ý thì mất hết, không có bản nháp | P2 | P2 | Tái hiện được |
| A-01 | Nút "Tải giọng đọc tự nhiên" vẫn bật khi chưa cài bộ máy Nói & Viết | P2 | P2 | Tái hiện được |
| A-03 | Tiến độ ghi "Mở bằng biểu tượng Nhịp TOEIC" dù đang mở đúng cách, chỉ thiếu bộ máy | P2 | P2 | Tái hiện được |
| A-05 | "Nhập nhiều từ" không nhận dấu `\|`, cả dòng thành một từ không có nghĩa | P2 | P2 | Tái hiện được |
| A-06 | Đề mẫu 15 câu Reading ghi là "Cả đề" trong lịch sử | P2 | P3 | Đọc mã thấy đúng (`js/domain/exam.js`), chỉ sai nhãn |
| A-04 | Bề ngang 375 px: hàng tab bị cắt chữ, không có dấu cuộn | P2 | P3 | Thấy trong ảnh của agent; chỉ gặp khi thu hẹp cửa sổ |

Bảy lỗi P3 (A-08 đến A-14) tôi chưa tự tái hiện. A-09, linh vật che chữ và nút ở nhiều trang, cùng gốc với B-02.

## 9. Cần bạn quyết

| # | Câu hỏi | Lựa chọn | Đề xuất | Nếu chọn sai |
| --- | --- | --- | --- | --- |
| 1 | Tra nhanh mở ở đâu? | (a) ô trong Nhịp, chạm một lần là lưu, sau thêm nút tách ra; (b) làm cửa sổ nổi ngay; (c) giữ Merriam-Webster | a | Chọn b trước thì người dùng Safari không có |
| 2 | Nghĩa tiếng Việt lấy từ đâu? | (a) AI soạn cho 1.247 từ, bạn duyệt mẫu từng lô; (b) vi.wiktionary; (c) a rồi b làm dự phòng | c | Chỉ chọn b thì dễ học nhầm nghĩa hiếm |
| 3 | Học từ xây theo cách nào? | (1) trộn thẻ; (2) thang năm bậc; (3) học qua bài đọc | 2 | Chọn 3 trước thì lâu mới có thứ để dùng |
| 4 | Gõ đáp án nhiều hay ít? | (a) chỉ bậc 3 và 4; (b) mọi từ; (c) không gõ, chỉ chọn | a | b làm lượt ôn dài và dễ nản; c dễ tưởng đã nhớ |
| 5 | Thẻ đang có chuyển thế nào? | (a) suy bậc từ khoảng ôn hiện tại, giữ nguyên lịch; (b) tất cả về bậc 1 | a | b làm mất cảm giác tiến bộ đã có |
| 6 | Một lượt dài bao lâu? | (a) khoảng 5 phút; (b) khoảng 10 phút; (c) 15–20 phút | b | Dài quá thì dễ bỏ; ngắn quá thì từ đến hạn dồn lại |

## 10. Chưa chắc

- `ConvertibleSlateMode` có đúng là thứ gây phóng to không: chưa đổi thử, vì đó là thiết lập hệ thống của bạn.
- Chất lượng và độ phủ của vi.wiktionary cho từ TOEIC: chưa đo.
- Mỗi ứng dụng mới thử một hoặc hai lượt ngắn; 4English, WaniKani, Migaku, Anki chỉ đọc trang giới thiệu.
- Số "ba từ khác" và "ba lần hỏi lại" ở mục 6 là tôi chọn, chưa có nghiên cứu nào thử đúng con số đó.
- Trộn nhiều kiểu hỏi trên một lịch FSRS có thể làm lệch ước lượng nhớ, vì chọn dễ hơn gõ. Hiện Nhịp giữ lịch riêng cho thẻ chính và thẻ thêm; khi thiết kế cần quyết giữ hay gộp.

## Nguồn

- Chiu, C. H., & Hawkins, C. F. (2023). The effectiveness of combining the keyword mnemonic with retrieval practice on L2 vocabulary learning in Taiwanese EFL classes. *Journal on English as a Foreign Language, 13*(2), 452–474. https://doi.org/10.23971/jefl.v13i2.6313
- Folse, K. S. (2006). The effect of type of written exercise on L2 vocabulary retention. *TESOL Quarterly, 40*(2), 273. https://doi.org/10.2307/40264523
- Imundo, M. N., Zung, I., Whatley, M. C., & Pan, S. C. (2024). When two learners are better than one: Using flashcards with a partner improves metacognitive accuracy. *Metacognition and Learning, 20*(1), 3. https://doi.org/10.1007/s11409-024-09406-w
- Nakata, T. (2016). Effects of retrieval formats on second language vocabulary learning. *International Review of Applied Linguistics in Language Teaching, 54*(3), 257–289. https://doi.org/10.1515/iral-2015-0022
- Oikawa, G., & Uchihara, T. (2026). The effects of contextual diversity on incidental vocabulary learning. *Studies in Second Language Acquisition, 48*(3), 757–783. https://doi.org/10.1017/s0272263126101818
- Rawson, K. A., & Dunlosky, J. (2011). Optimizing schedules of retrieval practice for durable and efficient learning: How much is enough? *Journal of Experimental Psychology: General, 140*(3), 283–302. https://doi.org/10.1037/a0023956
- Sevigny, P., và cộng sự (2024). High-frequency vocabulary: Moving from recognition to recall level on Quizlet. *SAGE Open*. DOI chưa đối chiếu được; [bản ghi trên Consensus](https://consensus.app/papers/details/w:6a992ac7-4c35-4150-b5a2-3517198d64ab/?utm_source=claude_desktop).
- Teng, M., & Xu, J. (2022). Pushing vocabulary knowledge from receptive to productive mastery: Effects of task type and repetition frequency. *Language Teaching Research, 29*(2), 588–606. https://doi.org/10.1177/13621688221077028
- van den Broek, G. S. E., van Gog, T., Jansen, E., Pleijsant, M., & Kester, L. (2021). Multimedia effects during retrieval practice: Images that reveal the answer reduce vocabulary learning. *Journal of Educational Psychology, 113*(8), 1587–1608. https://doi.org/10.1037/edu0000499
- Vaughn, K. E., Dunlosky, J., & Rawson, K. A. (2016). Effects of successive relearning on recall: Does relearning override the effects of initial learning criterion? *Memory & Cognition, 44*(6), 897–909. https://doi.org/10.3758/s13421-016-0606-y
- Microsoft: [Recommended settings for better tablet experiences](https://learn.microsoft.com/en-us/windows-hardware/customize/desktop/settings-for-better-tablet-experiences). MDN: [requestWindow()](https://developer.mozilla.org/en-US/docs/Web/API/DocumentPictureInPicture/requestWindow). Chrome: [Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture).

*Có dùng công cụ AI để tìm và đối chiếu nguồn. Bài báo tìm qua Consensus; DOI đối chiếu với Crossref, trừ mục ghi rõ là chưa.*
