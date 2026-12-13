# Cơ sở khoa học của Nhịp

Bản tóm tắt nghiên cứu nhanh, dùng làm căn cứ thiết kế. Mọi trích dẫn đã được đối chiếu DOI/siêu dữ liệu (Crossref, PubMed, trang nhà xuất bản). Số liệu TOEIC lấy từ tài liệu chính thức của ETS. Mức bằng chứng ghi theo đánh giá của các bài tổng quan.

> **Giới hạn.** Đây là bản rà soát nhanh: kết quả lấy từ tóm tắt và siêu dữ liệu, không đọc toàn văn. Phần lớn mẫu nghiên cứu là sinh viên Mỹ hoặc người học tiếng Anh ở Nhật, nên việc áp dụng cho người học TOEIC Việt Nam là suy rộng. Chưa có nghiên cứu nào kiểm định trực tiếp các tính năng này trong một ứng dụng theo dõi TOEIC. Ánh xạ từ lý thuyết tải nhận thức sang thiết kế giao diện là suy luận.

| # | Nguyên tắc | Bằng chứng | Áp dụng trong ứng dụng |
| --- | --- | --- | --- |
| 1 | **Tự kiểm tra** (retrieval practice) | Mạnh. g = 0,51 so với đọc lại, qua 272 hiệu ứng (Adesope et al., 2017) | Thẻ hỏi trước, lật sau. Chế độ "Tự kiểm tra" che ghi chú Cornell. Làm bài có chấm ngay |
| 2 | **Ôn giãn cách** (spacing) | Mạnh. Khoảng tối ưu tăng theo thời gian cần nhớ; với bài thi sau 1 tuần là khoảng 20–40% (Cepeda et al., 2006; 2008) | SM-2: 1 → 6 ngày → × hệ số dễ (2,5; tối thiểu 1,3). Tự kiểm tra ghi chú sau 1 → 3 → 7 → 21 ngày |
| 3 | Xếp hạng kỹ thuật học | Mạnh. Hiệu quả cao: tự kiểm tra, ôn giãn cách. Thấp: đọc lại, tô sáng, tóm tắt (Dunlosky et al., 2013) | Ưu tiên xây bộ máy ôn tập. Không lấy "đọc lại" làm cách ôn chính |
| 4 | **Trộn dạng bài** (interleaving) | Không đồng nhất. g = 0,42 chung, nhưng **âm** (−0,39) với danh sách từ (Brunmair & Richter, 2019) | Từ mới giới thiệu theo khối ngày/buổi. Trộn nhiều Part khi luyện đề |
| 5 | **Tự tạo ra** (generation) | Trung bình. d = 0,40 qua 86 nghiên cứu (Bertsch et al., 2007) | Mời tự đặt câu ví dụ. Ô "Vì sao đáp án đúng?" |
| 6 | **Tự điều chỉnh việc học** và ảo tưởng "đã hiểu" | Mạnh (Zimmerman, 2002; Bjork et al., 2013) | Mục tiêu trước buổi, tự đánh giá cuối buổi. Dự đoán % đúng rồi so với kết quả thật. Hiển thị tỉ lệ nhớ đúng thật |
| 7 | **Học từ lỗi** và hiệu ứng hypercorrection | Trung bình – mạnh (Metcalfe, 2017) | Sổ lỗi sai ghi mức tự tin. Lỗi "rất chắc mà sai" được ưu tiên. Lỗi có thể chuyển thành thẻ ôn |
| 8 | **Từ vựng L2** | Trung bình – mạnh. Mức nhớ tăng rõ sau khoảng 10 lần gặp (Webb, 2007). Chiều học quyết định loại kiến thức thu được (Webb, 2009) | Bộ đếm 10 lần gặp. Mặc định Anh → Việt, thẻ đã vững hỏi thêm Việt → Anh. Lưu cụm từ và ví dụ |
| 9 | **Mục tiêu và phản hồi** | Mạnh (Locke & Latham, 2002; Hattie & Timperley, 2007) | Điểm mục tiêu, ngày thi, mục tiêu tuần. "Nên tập trung" chỉ rõ Part yếu nhất và lỗi hay gặp |
| 10 | **Tải nhận thức** | Mạnh trong thiết kế bài học; suy rộng sang giao diện (Sweller, 1988) | Mỗi màn một thẻ. Thêm nhanh 2 trường. Mỗi trang một hành động chính. Khi ôn thẻ và làm bài, ẩn điều hướng (chế độ tập trung). Giao diện sáng mặc định, ít trang trí |
| 11 | **Ghi chép** / Cornell | Yếu – không đồng nhất. Lợi ích mã hoá vừa phải (Kobayashi, 2005). Lợi thế viết tay không được xác nhận khi làm lại (Morehead et al., 2019) | Dùng mẫu Cornell để biến câu gợi ý thành câu hỏi tự kiểm tra. Gõ phím là đủ |
| 12 | Cấu trúc đề TOEIC L&R | Chính thức (ETS, 2022) | 7 Part: 6/25/39/30/30/16/54 câu. Mỗi phần 5–495 điểm, bước 5, tổng 10–990 |

Ôn từ vựng ngoài thẻ lật (gặp lại trong đề, câu dạng Part 5, ôn trên tranh, gõ đáp án…): `docs/nghien-cuu-on-tu-vung.md`.

## Tham số mặc định trong mã

| Tham số | Giá trị | Nguồn |
| --- | --- | --- |
| Thuật toán mặc định | FSRS-6, 21 tham số mặc định (`js/domain/fsrs.js`) | Wiki "The Algorithm" của open-spaced-repetition; đối chiếu ts-fsrs, py-fsrs, fsrs-rs (34 kiểm tra trong `tools/tests/app-v2.test.mjs`) |
| Mục tiêu nhớ | 0,90 (chọn 0,85–0,95) | Mặc định của FSRS/Anki. Mô phỏng 15 từ mới/ngày: 85% ≈ 68, 90% ≈ 89, 95% ≈ 145 lượt/ngày (`docs/thiet-ke-v2.html`) |
| Nút chấm | 2 nút: Quên = 1, Nhớ = 3 (Được); 4 nút tuỳ chọn | Lời khuyên dùng FSRS chỉ với Again/Good; lựa chọn thiết kế |
| Chuyển thẻ SM-2 sang FSRS | giữ ngày đến hạn; phát lại nhật ký nếu đủ từ lượt đầu, không thì suy từ hệ số dễ và khoảng ôn với r = 0,9 | fsrs-rs `memory_state_from_sm2` (cách Anki làm) |
| Thẻ quên gặp lại | sau 5–10 thẻ khác trong cùng lượt | lựa chọn thiết kế (successive relearning; trước đây 4) |
| Thẻ mỗi từ | tối đa 2: Anh → Việt và một thẻ thêm (Việt → Anh, nghe → nghĩa, điền từ, dạng từ); thẻ thêm mở từ hôm sau lần nhớ được đầu tiên | Webb (2009); nghiên cứu về thẻ nghe và dạng từ dẫn trong `docs/thiet-ke-v2.html`, mục 5; lựa chọn thiết kế |
| Thẻ mới/ngày = 15 (tính cả thẻ thêm) | lựa chọn thiết kế | Chỉnh được trong Cài đặt |
| Tốc độ đọc 0,6 / 0,8 / 1 / 1,2 | tệp: playbackRate (tối thiểu 0,6); giọng Windows: rate 0,28 / 0,56 / 1 / 1,78 (nấc SAPI −5 / −2 / 0 / +2) | Đo trên Chrome, Edge 153 (`docs/thiet-ke-v2.html`, mục 2); dưới 0,6× tệp ghi âm bắt đầu méo |
| SM-2 (chọn lại được): hệ số dễ khởi đầu / tối thiểu | 2,5 / 1,3 | Wozniak (1990) |
| SM-2: khoảng ôn lần 1, lần 2 | 1 ngày, 6 ngày | Wozniak (1990) |
| SM-2: thưởng "Dễ" | × 1,3 | Anki manual, Deck options |
| SM-2: "Dễ" với thẻ mới = 4 ngày; "Khó" = × 1,2 | lựa chọn thiết kế | Chưa có nguồn gốc kiểm chứng. Ghi rõ trong `js/domain/srs.js` |
| Thẻ "vững" | khoảng ôn ≥ 21 ngày | Quy ước của Anki (lựa chọn thiết kế) |
| Mục tiêu số lần gặp | 10 (tính cả lượt ôn thẻ thêm) | Webb (2007) |

Nhật ký ôn (`reviewLog`) giữ tối đa 5.000 lượt (hằng số `LOG_CAP` trong `js/domain/srs.js`, nâng khi dữ liệu học chuyển khỏi localStorage) để tối ưu tham số FSRS về sau. Khi xếp lịch bằng SM-2, trạng thái nhớ FSRS vẫn được cập nhật, nên đổi thuật toán không mất gì.

- **Về dự đoán nhớ/quên:** FSRS vượt SM-2 rõ rệt. Theo bộ chấm srs-benchmark (khoảng 10.000 người dùng Anki, 350 triệu lượt ôn), log loss của FSRS-6 là 0,346 (tham số mặc định: 0,366), của SM-2 là 0,722. FSRS-6 thắng trên 99,6% số bộ thẻ.
- **Về kết quả học:** chưa có thử nghiệm ngẫu nhiên có đối chứng nào.
- **Nguồn số liệu:** bộ chấm do chính nhóm tác giả FSRS làm, trên dữ liệu Anki.
- **Khối lượng ôn:** mô phỏng 15 từ mới mỗi ngày cho thấy FSRS với mục tiêu nhớ 90% ôn ít hơn SM-2 khoảng 8–11% ở cùng mức nhớ.
- **Đề xuất chuyển sang FSRS-6:** `docs/ADR-003-nhip-v2.md`.

## Tài liệu tham khảo (APA 7)

- Adesope, O. O., Trevisan, D. A., & Sundararajan, N. (2017). Rethinking the use of tests: A meta-analysis of practice testing. *Review of Educational Research, 87*(3), 659–701. https://doi.org/10.3102/0034654316689306
- Anki. (n.d.). Deck options. In *Anki manual*. https://docs.ankiweb.net/deck-options.html
- Bertsch, S., Pesta, B. J., Wiscott, R., & McDaniel, M. A. (2007). The generation effect: A meta-analytic review. *Memory & Cognition, 35*(2), 201–210. https://doi.org/10.3758/BF03193441
- Bjork, R. A., Dunlosky, J., & Kornell, N. (2013). Self-regulated learning: Beliefs, techniques, and illusions. *Annual Review of Psychology, 64*, 417–444. https://doi.org/10.1146/annurev-psych-113011-143823
- Brunmair, M., & Richter, T. (2019). Similarity matters: A meta-analysis of interleaved learning and its moderators. *Psychological Bulletin, 145*(11), 1029–1052. https://doi.org/10.1037/bul0000209
- Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. *Psychological Bulletin, 132*(3), 354–380. https://doi.org/10.1037/0033-2909.132.3.354
- Cepeda, N. J., Vul, E., Rohrer, D., Wixted, J. T., & Pashler, H. (2008). Spacing effects in learning: A temporal ridgeline of optimal retention. *Psychological Science, 19*(11), 1095–1102. https://doi.org/10.1111/j.1467-9280.2008.02209.x
- Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). Improving students' learning with effective learning techniques. *Psychological Science in the Public Interest, 14*(1), 4–58. https://doi.org/10.1177/1529100612453266
- ETS. (2022). *TOEIC Listening and Reading test examinee handbook: Paper-delivered testing*. Educational Testing Service.
- Hattie, J., & Timperley, H. (2007). The power of feedback. *Review of Educational Research, 77*(1), 81–112. https://doi.org/10.3102/003465430298487
- Karpicke, J. D., & Roediger, H. L., III. (2008). The critical importance of retrieval for learning. *Science, 319*(5865), 966–968. https://doi.org/10.1126/science.1152408
- Kobayashi, K. (2005). What limits the encoding effect of note-taking? A meta-analytic examination. *Contemporary Educational Psychology, 30*(2), 242–262. https://doi.org/10.1016/j.cedpsych.2004.10.001
- Locke, E. A., & Latham, G. P. (2002). Building a practically useful theory of goal setting and task motivation: A 35-year odyssey. *American Psychologist, 57*(9), 705–717. https://doi.org/10.1037/0003-066X.57.9.705
- Metcalfe, J. (2017). Learning from errors. *Annual Review of Psychology, 68*, 465–489. https://doi.org/10.1146/annurev-psych-010416-044022
- Morehead, K., Dunlosky, J., & Rawson, K. A. (2019). How much mightier is the pen than the keyboard for note-taking? A replication and extension of Mueller and Oppenheimer (2014). *Educational Psychology Review, 31*(3), 753–780. https://doi.org/10.1007/s10648-019-09468-2
- Nakata, T. (2015). Effects of expanding and equal spacing on second language vocabulary learning. *Studies in Second Language Acquisition, 37*(4), 677–711. https://doi.org/10.1017/S0272263114000825
- Nation, I. S. P. (2013). *Learning vocabulary in another language* (2nd ed.). Cambridge University Press. https://doi.org/10.1017/CBO9781139858656
- Roediger, H. L., III, & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. *Psychological Science, 17*(3), 249–255. https://doi.org/10.1111/j.1467-9280.2006.01693.x
- Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. *Instructional Science, 35*(6), 481–498. https://doi.org/10.1007/s11251-007-9015-8
- Slamecka, N. J., & Graf, P. (1978). The generation effect: Delineation of a phenomenon. *Journal of Experimental Psychology: Human Learning and Memory, 4*(6), 592–604. https://doi.org/10.1037/0278-7393.4.6.592
- Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. *Cognitive Science, 12*(2), 257–285. https://doi.org/10.1207/s15516709cog1202_4
- Webb, S. (2007). The effects of repetition on vocabulary knowledge. *Applied Linguistics, 28*(1), 46–65. https://doi.org/10.1093/applin/aml048
- Webb, S. (2009). The effects of receptive and productive learning of word pairs on vocabulary knowledge. *RELC Journal, 40*(3), 360–376. https://doi.org/10.1177/0033688209343854
- Wozniak, P. A. (1990). *SuperMemo 2: Algorithm*. https://super-memory.com/english/ol/sm2.htm
- Zimmerman, B. J. (2002). Becoming a self-regulated learner: An overview. *Theory Into Practice, 41*(2), 64–70. https://doi.org/10.1207/s15430421tip4102_2

*Có sử dụng công cụ AI hỗ trợ tìm kiếm và kiểm tra nguồn; mọi trích dẫn đều được đối chiếu với siêu dữ liệu gốc.*
