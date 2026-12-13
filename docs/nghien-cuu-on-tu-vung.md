# Ôn từ vựng ngoài thẻ lật và ôn giãn cách: phương pháp nào đáng làm

Bản rà soát nhanh ngày 2026-12-13, bổ sung cho `docs/khoa-hoc-hoc-tap.md` (mục 1–8 ở đó đã có: tự kiểm tra, giãn cách, sinh ra, 10 lần gặp, trộn dạng bài âm với danh sách từ). Trích dẫn đã đối chiếu DOI qua Crossref, nhưng nhận định phần lớn lấy từ tóm tắt hoặc bản mô tả thứ cấp, không đọc toàn văn; chỗ nào chưa chắc thì ghi rõ.

## Nhịp đang có gì

- **Thẻ ôn FSRS-6**, tối đa 2 thẻ mỗi từ: Anh → Việt và một thẻ thêm (Việt → Anh, nghe → nghĩa, điền từ vào câu, bảng dạng từ).
- **Bộ đếm 10 lần gặp** (Webb, 2007); thẻ quên gặp lại sau 5–10 thẻ (học lại liên tiếp).
- **Từ điển Hình ảnh**: chế độ Tấm lọc đỏ che nghĩa trên tranh; chưa nối với lịch ôn.
- **Đề ETS 2026** (10 đề, chữ Part 1–7 và lời thoại): khoảng 115 nghìn từ chữ tiếng Anh trên máy.

## Bằng chứng

| Phương pháp | Bằng chứng | Ghi chú cho Nhịp |
| --- | --- | --- |
| Gặp lại từ trong ngữ cảnh thật | Tương quan giữa số lần gặp và mức học r = .34 (26 nghiên cứu, N = 1.918) (Uchihara et al., 2019) | Đề ETS trên máy là kho ngữ cảnh đúng dạng TOEIC: 2.104/4.503 từ của 4800 Visual TOEIC có trong chữ đề (1.366 từ gặp ≥ 3 lần); Oxford 799/3.188 |
| Mức "dấn thân" của bài tập (cần, tìm, đánh giá) | Dự đoán đúng nhưng khiêm tốn: 15% phương sai ngay sau học, 5,1% sau một thời gian; thành phần "đánh giá" đóng góp nhiều nhất, "tìm" không đóng góp (Yanagisawa & Webb, 2021; khung lý thuyết: Laufer & Hulstijn, 2001) | Bài bắt người học **chọn giữa các từ gần nghĩa/đúng dạng** (đánh giá) đáng làm hơn bài chỉ tra nghĩa |
| Viết câu với từ mới | **Hại** việc nhớ mặt chữ khi viết câu ngay lúc mới học (Barcroft, 2004) | Chỉ mời đặt câu khi từ đã nhớ được (thẻ đã qua lần ôn đầu), không bắt khi vừa thêm |
| Nhóm từ theo nghĩa giống nhau | Học cùng lúc các từ cùng loại (màu sắc, họ hàng, đồ bếp) chậm hơn (Tinkham, 1993; Waring, 1997); nhóm theo **cảnh/chủ đề** thì có lợi (Tinkham, 1997). Bằng chứng mới hơn hỗn hợp: không khác về điểm, nhưng nhiều lỗi nhầm lẫn hơn (Nakata & Suzuki, 2019) | Trang Oxford kiểu danh sách cùng loại (màu, số, quan hệ gia đình) nên đưa vào thẻ mới xen với chủ đề khác; trang cảnh (ngã tư, nhà bếp) giữ nguyên khối |
| Ôn giãn cách cho L2 | Giãn cách hơn dồn, hiệu quả "trung bình đến lớn" (98 hiệu ứng, N = 3.411); giãn đều và giãn tăng dần ngang nhau (Kim & Webb, 2022) | FSRS đã lo; không cần thêm |
| Đọc to | Đọc to nhớ tốt hơn đọc thầm, chủ yếu khi trộn từ đọc to và đọc thầm trong cùng danh sách (MacLeod et al., 2010) | Nói từ ra khi ôn (có ghi âm/nhận giọng) là lợi ích nhỏ, chi phí trung bình |
| Từ khoá liên tưởng (mnemonic) | 72% so với 46% nhớ đúng ở bài kiểm tra chính (Atkinson & Raugh, 1975) | Ô "mẹo nhớ" do người học tự viết, hiện khi bấm Quên |
| Tranh + chữ | Lý thuyết mã kép: hình ảnh và lời là hai kênh nhớ (Paivio, 1991); bằng chứng về "hình nhớ hơn chữ" là dự đoán chuẩn của lý thuyết, chưa đối chiếu trong tóm tắt | Hai sách tranh trên máy là lợi thế; 4800 có khung từng từ (bbox) nên che được |
| Luyện trôi chảy | Một trong bốn mạch học của Nation: dùng nhanh, tự động những gì đã biết (Nation, 2007) | Ôn tốc độ cho thẻ đã vững (TOEIC đọc 100 câu/75 phút) |
| Xử lý khớp với lúc thi | Nhớ tốt nhất khi cách xử lý lúc học khớp lúc kiểm tra (Morris et al., 1977) | Câu hỏi dạng Part 5 sinh từ thẻ |

## Đề xuất, xếp theo hiệu quả trên chi phí

1. **Gặp lại trong đề ETS** (chi phí thấp, bằng chứng tốt). *Đã làm phần hiện câu (2026-12-13, `js/domain/contexts.js`): chỉ bài đã làm xong; 10 đề ETS cho khoảng 4.950 câu. Chưa làm kiểu thẻ riêng và chưa đếm vào bộ đếm 10 lần.* Mỗi thẻ hiện 1–3 câu thật từ đề trên máy có chứa từ (kèm Part, đề); một kiểu thẻ thêm "đọc câu đề thật → chọn nghĩa" hoặc "điền từ vào câu đề thật". Đếm cả lần gặp này vào bộ đếm 10 lần. Chỉ đọc nội dung trên máy, không gửi đi đâu.
2. **Câu hỏi dạng Part 5 sinh từ thẻ** (thấp–trung bình). Câu ví dụ có chỗ trống, 4 lựa chọn: dạng từ cùng họ (đã có bảng dạng từ) hoặc từ cùng loại trong cùng Stage làm phương án nhiễu. Chấm tự động, ghi vào FSRS như thẻ thêm. Thành phần "đánh giá" của mức dấn thân.
3. **Ôn trên tranh** (trung bình, chỉ 4800 có khung từ). Nối Tấm lọc đỏ với lịch ôn: trang hiện các ô che, người học bấm từng ô, tự chấm Nhớ/Quên, kết quả ghi vào FSRS của thẻ. Oxford chưa có khung từ nên chưa làm được.
4. **Gõ đáp án có chấm** cho thẻ Việt → Anh và nghe → từ (thấp). So khớp theo luật cùng-từ, gợi ý chữ cái đầu khi sai; chấm khách quan thay vì tự đánh giá, luyện chính tả cho Part 5/6.
5. **Xen thẻ mới theo loại trang** (thấp). Trang danh sách cùng loại không ra thẻ mới cả khối trong một ngày.
6. **Mẹo nhớ của người học** (thấp). Một ô ghi chú riêng, hiện khi bấm Quên.
7. **Đặt câu sau lần nhớ đầu** (thấp; chấm bằng bộ máy Viết là trung bình). Không mời lúc vừa thêm từ (Barcroft, 2004).
8. **Ôn tốc độ cho thẻ vững** (trung bình). Chọn nghĩa trong vài giây, không ảnh hưởng FSRS.

Không nên ưu tiên: trò chơi ghép cặp kiểu Quizlet (chủ yếu nhận diện, ít đánh giá), học theo danh sách cùng nghĩa, bắt viết câu ngay khi vừa học.

## Tài liệu tham khảo (APA 7)

- Atkinson, R. C., & Raugh, M. R. (1975). An application of the mnemonic keyword method to the acquisition of a Russian vocabulary. *Journal of Experimental Psychology: Human Learning and Memory, 1*(2), 126–133. https://doi.org/10.1037/0278-7393.1.2.126
- Barcroft, J. (2004). Effects of sentence writing in second language lexical acquisition. *Second Language Research, 20*(4), 303–334. https://doi.org/10.1191/0267658304sr233oa
- Kim, S. K., & Webb, S. (2022). The effects of spaced practice on second language learning: A meta-analysis. *Language Learning, 72*(1), 269–319. https://doi.org/10.1111/lang.12479
- Laufer, B., & Hulstijn, J. (2001). Incidental vocabulary acquisition in a second language: The construct of task-induced involvement. *Applied Linguistics, 22*(1), 1–26. https://doi.org/10.1093/applin/22.1.1
- MacLeod, C. M., Gopie, N., Hourihan, K. L., Neary, K. R., & Ozubko, J. D. (2010). The production effect: Delineation of a phenomenon. *Journal of Experimental Psychology: Learning, Memory, and Cognition, 36*(3), 671–685. https://doi.org/10.1037/a0018785
- Morris, C. D., Bransford, J. D., & Franks, J. J. (1977). Levels of processing versus transfer appropriate processing. *Journal of Verbal Learning and Verbal Behavior, 16*(5), 519–533. https://doi.org/10.1016/S0022-5371(77)80016-9
- Nakata, T., & Suzuki, Y. (2019). Effects of massing and spacing on the learning of semantically related and unrelated words. *Studies in Second Language Acquisition, 41*(2), 287–311. https://doi.org/10.1017/S0272263118000219
- Nation, I. S. P. (2007). The four strands. *Innovation in Language Learning and Teaching, 1*(1), 2–13. https://doi.org/10.2167/illt039.0
- Paivio, A. (1991). Dual coding theory: Retrospect and current status. *Canadian Journal of Psychology, 45*(3), 255–287. https://doi.org/10.1037/h0084295
- Tinkham, T. (1993). The effect of semantic clustering on the learning of second language vocabulary. *System, 21*(3), 371–380. https://doi.org/10.1016/0346-251X(93)90027-E
- Tinkham, T. (1997). The effects of semantic and thematic clustering on the learning of second language vocabulary. *Second Language Research, 13*(2), 138–163. (DOI chưa đối chiếu được.)
- Uchihara, T., Webb, S., & Yanagisawa, A. (2019). The effects of repetition on incidental vocabulary learning: A meta-analysis of correlational studies. *Language Learning, 69*(3), 559–599. https://doi.org/10.1111/lang.12343
- Waring, R. (1997). The negative effects of learning words in semantic sets: A replication. *System, 25*(2), 261–274. https://doi.org/10.1016/S0346-251X(97)00013-4
- Yanagisawa, A., & Webb, S. (2021). To what extent does the involvement load hypothesis predict incidental L2 vocabulary learning? A meta-analysis. *Language Learning, 71*(2), 487–536. https://doi.org/10.1111/lang.12444
