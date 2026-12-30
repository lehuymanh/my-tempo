# Thiết kế: học từ mới chủ động hơn

- **Ngày:** 2026-12-29. **Trạng thái:** chờ người học duyệt, chưa sửa mã ứng dụng.
- **Demo bấm được:** `docs/thiet-ke-hoc-tu-moi.html` (mở thẳng bằng trình duyệt, không ghi vào sổ thật).
- **Căn cứ:** `docs/nghien-cuu-hoc-tu-chu-dong.md` (dùng thử năm ứng dụng), `docs/khoa-hoc-hoc-tap.md` và `docs/nghien-cuu-on-tu-vung.md` (triết lý, bằng chứng), `docs/ADR-005-tu-dien-chep-chinh-ta-de-thi.md` (nguồn từ điển).

## 1. Muốn đạt gì

Người học gặp từ khi đang đọc, lưu trong một lần bấm, rồi được **hỏi** thay vì lật thẻ tự chấm, cho tới khi nghe ra và dùng được từ đó trong đề TOEIC.

**Giữ nguyên triết lý:** tự nhớ lại trước khi thấy đáp án; ôn giãn cách bằng FSRS; mỗi màn một việc; chạy khi mất mạng; không điểm thưởng, không lời trách; nghĩa và ví dụ luôn có nguồn.

**Không làm trong đợt này:** học qua bài đọc kiểu LingQ (cần kho bài lớn), trò chơi, chấm nói tự động cho từ vựng, bản điện thoại.

## 2. Chắt lọc

| Ý | Lấy từ | Bằng chứng | Nhịp làm khác ở đâu |
| --- | --- | --- | --- |
| Tra tại chỗ, lưu một lần bấm | LingQ | Chú nghĩa khi đọc có lợi ở mức trung bình, g = 0,63–0,76 (Mahdi và cộng sự, 2024); chú bằng tiếng mẹ đẻ hơn tiếng Anh, g = 0,33 (Kim và cộng sự, 2020) | Mở ô trước, bấm mới lưu; hoàn tác được; nghĩa có nguồn |
| Gõ lệch thì chỉ đúng chỗ | Clozemaster | Phản hồi cụ thể (Hattie & Timperley, 2007); tự tạo ra từ giúp dùng từ tốt hơn nhận diện (Teng & Xu, 2022) | Chỉ vị trí, không lộ chữ; nhận ra sai dạng từ |
| Điền từ kiểu Part 5 | Vocabulary.com | "Đánh giá" là thành phần đóng góp nhiều nhất của bài tập từ (Yanagisawa & Webb, 2021) | Câu lấy từ bài và đề đã học; luôn kèm nghĩa để chỉ có một đáp án |
| Nghe hết rồi mới thấy chữ | Clozemaster, Mochi | Vốn từ nghe và vốn từ đọc liên quan nhưng không trùng; loại nào báo trước điểm nghe tốt hơn thì còn trái chiều (Zhang & Zhang, 2020; Hamada & Yanagawa, 2023) | Dùng tiếng thu sẵn hoặc Kokoro, không cần mạng |
| Từ sai quay lại, đổi cách hỏi | Mochi, Clozemaster | Học lại liên tiếp (Rawson & Dunlosky, 2011) | Tối đa ba lần mỗi lượt |
| Năm bậc, đường nhịp | Riêng | Chưa có nghiên cứu nào thử đúng thang này | Thay cho điểm, hạng |
| Biến lỗi thành từ cần ôn | Riêng | Gặp lại trong ngữ cảnh thật, r = 0,34 (Uchihara và cộng sự, 2019) | Nối chép chính tả, đề và bài nói |

**Đã bỏ "đoán nghĩa trước khi xem".** Bản nghiên cứu trước đề xuất ý này theo Mochi. Hai nghiên cứu sát tình huống nhất cho kết quả ngược: đoán nghĩa từ câu nhớ kém hơn đọc nghĩa ngay (Dessenberger và cộng sự, 2022), và đoán không giúp nhớ cặp từ–nghĩa (Butowska và cộng sự, 2022). Cũng có nghiên cứu thấy lợi (Potts & Shanks, 2014; Chua & Pan, 2026), nên đây là chỗ còn tranh cãi, không phải chỗ để đặt cược.

Cũng bỏ: tự chấm sau khi gõ; hạng, quà, chuỗi ngày; lịch cố định; tô màu mọi từ; dạy cùng lúc từ cùng gốc hay trái nghĩa.

## 3. Cách hoạt động

### Năm bậc

| Bậc | Câu hỏi | Khi nào |
| --- | --- | --- |
| 1. Gặp | Thấy từ, nghĩa, câu, nghe tiếng | Buổi đầu |
| 2. Nhận ra | Chọn từ điền vào câu, có nghĩa làm gợi ý | Buổi đầu, sau ít nhất ba câu khác |
| 3. Nhớ ra | Gõ từ còn thiếu | Buổi đầu và lần đến hạn thứ nhất |
| 4. Nghe ra | Nghe hết câu, rồi gõ từ còn thiếu | Lần đến hạn sau khi qua bậc 3 |
| 5. Dùng được | Chọn cụm từ hoặc dạng từ đúng | Lần đến hạn sau khi qua bậc 4 |

- **Buổi đầu đi hết bậc 1–3.** FSRS của Nhịp hẹn lại sau 2, 11, 46, 163 ngày nếu trả lời đúng đều. Nếu mỗi lần chỉ lên một bậc từ đầu thì nhiều người thi xong vẫn chưa tới bậc nghe.
- **Trần 30 ngày** cho tới khi qua bậc 5. Mỗi từ thêm nhiều nhất một lượt ôn.
- **Đúng ngay** là *Nhớ*, lên bậc. **Đúng nhờ gợi ý hoặc sau khi sửa lệch** là *Khó*, giữ bậc. **Sai** là *Quên*, lùi một bậc, không thấp hơn bậc 2.
- **Chọn đúng không được tính là đã vững:** trắc nghiệm ở bậc 2 chỉ cho *Khó*, vì trắc nghiệm đo cao hơn thực tế khoảng 20%.
- **Thiếu dữ liệu thì bỏ qua bậc đó:** không có câu thì hỏi nghĩa → từ; máy không có tiếng thì bỏ bậc 4; không có cụm và dạng từ thì dừng ở bậc 4.
- Máy chấm oan thì sửa được, và luôn có Hoàn tác như hiện nay.

### Một lịch hay nhiều lịch cho mỗi từ

Một agent rà soát (Gemini Helium) khuyên giữ lịch riêng cho từng dạng câu, vì trộn dạng dễ và dạng khó vào một lịch làm FSRS ước lượng nhầm. Lời khuyên đúng về nguyên tắc, nhưng tốn gần gấp đôi lượt ôn. Tôi đề xuất **một lịch cho mỗi từ**, giảm rủi ro bằng ba cách: câu chấm vào lịch luôn là dạng phải tự nhớ ra (bậc 3 trở lên, trừ khi vừa lùi bậc); trắc nghiệm không bao giờ cho *Nhớ* ở bậc 2; nhật ký ghi thêm dạng câu để sau bốn tuần so tỉ lệ nhớ thật với dự đoán. Lệch quá 5 điểm phần trăm thì tách lịch. Con số 5 là tôi chọn.

### Đường nhịp

Mỗi câu trong lượt là một chấm, càng cao càng khó, nối bằng một nét như biểu tượng của Nhịp. Câu sai có nét đứt nối tới chỗ từ đó được hỏi lại. Nhìn vào là biết còn bao nhiêu câu, và sai không phải là hết.

## 4. Nguồn: tận dụng, nguồn mở, tự xây

Cả năm ứng dụng đều cấm chép lại nội dung trong điều khoản sử dụng. Nhịp chỉ học cách làm.

| Họ dùng gì | Nhịp thay bằng gì |
| --- | --- |
| Clozemaster: câu Tatoeba (CC BY), danh sách tần suất từ Wiktionary, tiếng tổng hợp, giải thích bằng ChatGPT; web Ruby on Rails | Câu từ bài đã học và kho tự biên soạn; danh sách TSL; Kokoro; nút nhờ trợ lý đã có |
| Vocabulary.com: câu trích từ sách báo, định nghĩa tự viết và một phần WordNet, tiếng thu người thật | Câu từ đề đã làm; Open English WordNet đã có trong lõi |
| LingQ: nghĩa do người học và AI góp, từ điển ngoài, tiếng tổng hợp | Nghĩa có nguồn, người học duyệt |
| MochiVocab: khoá học, ảnh và tiếng cho từng từ, không nói nguồn; web Next.js | Kho học tập 100 từ, mở rộng dần |
| Parroto: video YouTube, bộ từ không nói nguồn; web Next.js, đăng nhập Firebase | Phụ đề YouTube cho chép chính tả đã có |

| Cần | Dùng ngay | Nguồn mở bổ sung (giấy phép đã đọc) | Phải tự xây |
| --- | --- | --- | --- |
| Danh sách từ | TSL 1.247 từ, BSL (CC BY-SA 4.0) | Không cần | |
| Nghĩa Việt | 95 từ TSL trong kho học tập | vi.wiktionary (CC BY-SA), chỉ dự phòng: *shipment* ghi "sự xếp hàng xuống tàu", thiếu "lô hàng" | 1.152 từ |
| Câu ví dụ | Câu đang đọc, đề đã làm, 205 câu có dịch | VOA Learning English (phạm vi công cộng, trừ tin hãng khác), GOV.UK (OGL 3.0), *Communication at Work* (CC BY 4.0), OpenStax *Introduction to Business* (CC BY) | Câu ngắn 8–15 từ, bản dịch |
| Âm thanh | Kokoro (Apache-2.0), giọng máy, tệp thu | Không cần | |
| Hình | Biểu tượng cảm xúc, ảnh người học thêm | Openverse lọc CC0, CC BY | Bỏ qua từ trừu tượng |
| Cụm từ | Cụm của 100 từ đã biên soạn | Không có danh sách mở sạch giấy phép | Soạn cùng nghĩa và câu |
| Kỹ thuật chấm, chọn nhiễu, lọc câu | `osa`, `isTypo`, `alignWords`, `inflections`, `formsOf`, `clozeParts`, `rankExamples`, `reinsertAt` | Không cần thư viện | Khoảng 200–250 dòng |

Không dùng: Tatoeba làm nguồn chính (chất lượng không đều), FVDP gốc (GPL), danh sách cụm từ Pearson (có bản quyền), Datamuse (phi thương mại, cần mạng).

## 5. Kế hoạch

Mỗi đợt là một PR riêng, dùng được ngay, và dừng lại sau đợt nào cũng được.

| Đợt | Làm gì | Tệp chính | Xong khi |
| --- | --- | --- | --- |
| 1. Ô tra tại chỗ | Ô nhỏ thay cửa sổ Merriam-Webster; lưu một lần bấm; hoàn tác; ghi câu và tên bài; từ đang học tô nhẹ trong bài | `selection-card.js`, `dict-view.js`, tệp mới `lookup-card.js` | Từ có nghĩa lưu xong trong 2 lần bấm (hiện 4); từ thiếu nghĩa chỉ phải gõ nghĩa; không mở cửa sổ mới; dùng được bằng bàn phím và ở 375 px |
| 2. Máy hỏi, máy chấm | Bốn dạng câu; chấm gõ; chọn đáp án nhiễu; từ sai quay lại bằng dạng khác | tệp mới `js/domain/vocab-quiz.js`, `review.js` | Lượt 20 thẻ: ít nhất 15 thẻ máy chấm (hiện 0); công tắc về kiểu lật thẻ cũ chạy đúng |
| 3. Năm bậc, đường nhịp | Trường `step` cho từ, trần 30 ngày, màn kết quả, ghi dạng câu vào nhật ký | `srs.js`, `review.js`, `stats.js` | Thẻ cũ giữ nguyên ngày đến hạn; tắt đi bật lại không mất gì; sao lưu cũ khôi phục được |
| 4. Nghĩa và câu cho 1.152 từ | Mỗi lô 100 từ qua cổng `tools/learner-dict.mjs check`; người học duyệt mẫu 10 từ trước mỗi lô | `data/tu-dien-hoc-tap.js` (tự sinh) | Mỗi từ có nghĩa, một câu có dịch, một cụm; 0 lỗi ở cổng kiểm |
| 5. Biến lỗi thành từ cần ôn | "Từ nên ôn" lấy từ chép chính tả, đề, bài nói; bấm mới thêm | `dictation-engine.js`, `exam.js`, `sw.js`, `review.js` | Mỗi gợi ý ghi rõ lỗi gốc; không tự thêm |

Đợt 4 độc lập với mã nên chạy song song. Đợt 1 làm trước vì từ lưu khi đọc luôn có câu, và mọi dạng câu ở đợt 2 cần câu.

**Thẻ cũ:** suy bậc từ khoảng ôn hiện tại (mới → 1; dưới 7 ngày → 2; 7–20 ngày → 3; từ 21 ngày → 4). Lịch ôn và lịch của thẻ thêm giữ nguyên trong dữ liệu.

## 6. Rủi ro

| Rủi ro | Cách giảm |
| --- | --- |
| Đáp án nhiễu cũng đúng trong câu | Luôn hiện nghĩa của từ cần tìm; loại từ đồng nghĩa; đo trên 100 câu trước khi bật |
| Gõ nhiều làm nản | Chỉ gõ ở bậc 3 và 4; có nút Không nhớ; lượt mặc định 10 phút |
| Nghĩa do AI soạn bị sai | Nhãn nguồn, cổng kiểm, người học duyệt mẫu từng lô, nút báo sai |
| Một lịch cho nhiều dạng câu làm lệch FSRS | Xem mục 3; đo sau bốn tuần |
| Ô tra che bài đọc | Tự đóng sau khi lưu; Esc để đóng |

## 7. Chưa chắc

- Các con số ba câu xen giữa, ba lần hỏi lại, trần 30 ngày, ngưỡng lệch (dưới 5 chữ: 0; 5–8 chữ: 1; từ 9 chữ: 2) là lựa chọn thiết kế, chưa có nghiên cứu nào thử đúng.
- Đa số nghiên cứu chỉ được đọc ở tóm tắt.
- Chưa đo tỉ lệ đáp án nhiễu gây tranh cãi trên câu TOEIC thật.

## Nguồn mới

Các nguồn khác ở `docs/khoa-hoc-hoc-tap.md`, `docs/nghien-cuu-on-tu-vung.md` và `docs/nghien-cuu-hoc-tu-chu-dong.md`.

- Butowska, E., Hanczakowski, M., & Zawadzka, K. (2022). You won't guess that: On the limited benefits of guessing when learning a foreign language. *Memory & Cognition, 50*(5), 1033–1047. https://doi.org/10.3758/s13421-021-01254-2
- Chua, T. J. E., & Pan, S. C. (2026). Duolingo-inspired pretesting with words and pictures improves vocabulary learning. *Cognitive Research: Principles and Implications, 11*(1), 20. https://doi.org/10.1186/s41235-026-00708-y
- Dessenberger, S., Wang, K., Jordan, E., & Sommers, M. (2022). Lexical inferencing as a generation effect for foreign language vocabulary learning. *Memory & Cognition, 51*(2), 273–289. https://doi.org/10.3758/s13421-022-01348-5
- Hamada, Y., & Yanagawa, K. (2023). Aural vocabulary, orthographic vocabulary, and listening comprehension. *International Review of Applied Linguistics in Language Teaching, 62*(2), 953–975. https://doi.org/10.1515/iral-2022-0100
- Kim, H. S., Lee, J. H., & Lee, H. (2020). The relative effects of L1 and L2 glosses on L2 learning: A meta-analysis. *Language Teaching Research, 28*(1), 7–28. https://doi.org/10.1177/1362168820981394
- Mahdi, H. S., Mohsen, M. A., & Almanea, M. (2024). Multimedia glosses and second language vocabulary learning: A second-round meta-analysis. *Acta Psychologica, 248*, 104341. https://doi.org/10.1016/j.actpsy.2024.104341
- Potts, R., & Shanks, D. R. (2014). The benefit of generating errors during learning. *Journal of Experimental Psychology: General, 143*(2), 644–667. https://doi.org/10.1037/a0033194
- Zhang, S., & Zhang, X. (2020). The relationship between vocabulary knowledge and L2 reading/listening comprehension: A meta-analysis. *Language Teaching Research, 26*(4), 696–725. https://doi.org/10.1177/1362168820913998

*Có dùng công cụ AI để tìm nguồn. Năm ghi theo lần đăng đầu, tập và số theo bản in trên Crossref; riêng Butowska ghi theo bản in.*
