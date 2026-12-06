/**
 * Các nguyên tắc học tập có bằng chứng được áp dụng trong ứng dụng.
 * Nguồn đã được kiểm chứng (DOI) — xem docs/khoa-hoc-hoc-tap.md.
 * Trang “Phương pháp” đọc dữ liệu từ đây.
 */
(function (TA) {
  'use strict';

  const REFS = {
    roediger2006: 'Roediger, H. L., III, & Karpicke, J. D. (2006). Test-enhanced learning: Taking memory tests improves long-term retention. Psychological Science, 17(3), 249–255. https://doi.org/10.1111/j.1467-9280.2006.01693.x',
    karpicke2008: 'Karpicke, J. D., & Roediger, H. L., III. (2008). The critical importance of retrieval for learning. Science, 319(5865), 966–968. https://doi.org/10.1126/science.1152408',
    adesope2017: 'Adesope, O. O., Trevisan, D. A., & Sundararajan, N. (2017). Rethinking the use of tests: A meta-analysis of practice testing. Review of Educational Research, 87(3), 659–701. https://doi.org/10.3102/0034654316689306',
    cepeda2006: 'Cepeda, N. J., Pashler, H., Vul, E., Wixted, J. T., & Rohrer, D. (2006). Distributed practice in verbal recall tasks: A review and quantitative synthesis. Psychological Bulletin, 132(3), 354–380. https://doi.org/10.1037/0033-2909.132.3.354',
    cepeda2008: 'Cepeda, N. J., Vul, E., Rohrer, D., Wixted, J. T., & Pashler, H. (2008). Spacing effects in learning: A temporal ridgeline of optimal retention. Psychological Science, 19(11), 1095–1102. https://doi.org/10.1111/j.1467-9280.2008.02209.x',
    wozniak1990: 'Wozniak, P. A. (1990). SuperMemo 2: Algorithm. https://super-memory.com/english/ol/sm2.htm',
    dunlosky2013: 'Dunlosky, J., Rawson, K. A., Marsh, E. J., Nathan, M. J., & Willingham, D. T. (2013). Improving students’ learning with effective learning techniques. Psychological Science in the Public Interest, 14(1), 4–58. https://doi.org/10.1177/1529100612453266',
    brunmair2019: 'Brunmair, M., & Richter, T. (2019). Similarity matters: A meta-analysis of interleaved learning and its moderators. Psychological Bulletin, 145(11), 1029–1052. https://doi.org/10.1037/bul0000209',
    rohrer2007: 'Rohrer, D., & Taylor, K. (2007). The shuffling of mathematics problems improves learning. Instructional Science, 35(6), 481–498. https://doi.org/10.1007/s11251-007-9015-8',
    slamecka1978: 'Slamecka, N. J., & Graf, P. (1978). The generation effect: Delineation of a phenomenon. Journal of Experimental Psychology: Human Learning and Memory, 4(6), 592–604. https://doi.org/10.1037/0278-7393.4.6.592',
    bertsch2007: 'Bertsch, S., Pesta, B. J., Wiscott, R., & McDaniel, M. A. (2007). The generation effect: A meta-analytic review. Memory & Cognition, 35(2), 201–210. https://doi.org/10.3758/BF03193441',
    zimmerman2002: 'Zimmerman, B. J. (2002). Becoming a self-regulated learner: An overview. Theory Into Practice, 41(2), 64–70. https://doi.org/10.1207/s15430421tip4102_2',
    bjork2013: 'Bjork, R. A., Dunlosky, J., & Kornell, N. (2013). Self-regulated learning: Beliefs, techniques, and illusions. Annual Review of Psychology, 64, 417–444. https://doi.org/10.1146/annurev-psych-113011-143823',
    metcalfe2017: 'Metcalfe, J. (2017). Learning from errors. Annual Review of Psychology, 68, 465–489. https://doi.org/10.1146/annurev-psych-010416-044022',
    nation2013: 'Nation, I. S. P. (2013). Learning vocabulary in another language (2nd ed.). Cambridge University Press. https://doi.org/10.1017/CBO9781139858656',
    webb2007: 'Webb, S. (2007). The effects of repetition on vocabulary knowledge. Applied Linguistics, 28(1), 46–65. https://doi.org/10.1093/applin/aml048',
    webb2009: 'Webb, S. (2009). The effects of receptive and productive learning of word pairs on vocabulary knowledge. RELC Journal, 40(3), 360–376. https://doi.org/10.1177/0033688209343854',
    nakata2015: 'Nakata, T. (2015). Effects of expanding and equal spacing on second language vocabulary learning. Studies in Second Language Acquisition, 37(4), 677–711. https://doi.org/10.1017/S0272263114000825',
    locke2002: 'Locke, E. A., & Latham, G. P. (2002). Building a practically useful theory of goal setting and task motivation: A 35-year odyssey. American Psychologist, 57(9), 705–717. https://doi.org/10.1037/0003-066X.57.9.705',
    hattie2007: 'Hattie, J., & Timperley, H. (2007). The power of feedback. Review of Educational Research, 77(1), 81–112. https://doi.org/10.3102/003465430298487',
    sweller1988: 'Sweller, J. (1988). Cognitive load during problem solving: Effects on learning. Cognitive Science, 12(2), 257–285. https://doi.org/10.1207/s15516709cog1202_4',
    kobayashi2005: 'Kobayashi, K. (2005). What limits the encoding effect of note-taking? A meta-analytic examination. Contemporary Educational Psychology, 30(2), 242–262. https://doi.org/10.1016/j.cedpsych.2004.10.001',
    morehead2019: 'Morehead, K., Dunlosky, J., & Rawson, K. A. (2019). How much mightier is the pen than the keyboard for note-taking? Educational Psychology Review, 31(3), 753–780. https://doi.org/10.1007/s10648-019-09468-2',
    nation2007: 'Nation, I. S. P. (2007). The four strands. Innovation in Language Learning and Teaching, 1(1), 2–13. https://doi.org/10.2167/illt039.0',
    gollwitzer1999: 'Gollwitzer, P. M. (1999). Implementation intentions: Strong effects of simple plans. American Psychologist, 54(7), 493–503. https://doi.org/10.1037/0003-066X.54.7.493',
    gollwitzer2006: 'Gollwitzer, P. M., & Sheeran, P. (2006). Implementation intentions and goal achievement: A meta-analysis of effects and processes. Advances in Experimental Social Psychology, 38, 69–119. https://doi.org/10.1016/S0065-2601(06)38002-1',
    ets2022: 'ETS. (2022). TOEIC Listening and Reading test examinee handbook: Paper-delivered testing. Educational Testing Service.',
  };

  const PRINCIPLES = [
    {
      id: 'retrieval', icon: 'brain', strength: 'Mạnh',
      title: 'Tự kiểm tra thay vì đọc lại',
      en: 'Retrieval practice',
      finding: 'Cố nhớ lại thông tin giúp nhớ lâu hơn hẳn so với đọc lại. Tổng hợp 272 hiệu ứng cho thấy lợi ích trung bình g = 0,51 so với ôn bằng cách đọc lại.',
      inApp: [
        'Thẻ từ vựng luôn hỏi trước, bạn phải tự nhớ rồi mới lật đáp án.',
        'Ghi chú Cornell có chế độ “Tự kiểm tra”: che phần ghi chú, chỉ để lại câu hỏi gợi ý.',
        'Bài luyện tập trong ứng dụng chấm ngay và giải thích từng câu.',
      ],
      refs: ['roediger2006', 'karpicke2008', 'adesope2017'],
    },
    {
      id: 'spacing', icon: 'repeat', strength: 'Mạnh',
      title: 'Ôn ngắt quãng, giãn dần',
      en: 'Spaced / distributed practice',
      finding: 'Chia nhỏ thời gian ôn và giãn khoảng cách giữa các lần ôn giúp nhớ lâu hơn học dồn. Khoảng cách tối ưu tăng theo thời gian bạn cần nhớ.',
      inApp: [
        'Thuật toán FSRS-6 ước lượng khả năng nhớ từng thẻ và hẹn ôn khi gần quên (mặc định mục tiêu nhớ 90%; vẫn chọn lại được SM-2).',
        'Ghi chú mỗi buổi được nhắc tự kiểm tra lại sau 1, 3, 7 và 21 ngày.',
        'Trang chủ và Lịch hiển thị số thẻ đến hạn và dự báo 14 ngày tới.',
      ],
      refs: ['cepeda2006', 'cepeda2008', 'wozniak1990'],
    },
    {
      id: 'errors', icon: 'flag', strength: 'Trung bình – mạnh',
      title: 'Học từ lỗi sai có phản hồi',
      en: 'Learning from errors',
      finding: 'Mắc lỗi rồi được sửa giúp học tốt hơn. Lỗi bạn rất tự tin mà vẫn sai lại càng dễ sửa và nhớ lâu (hiệu ứng hypercorrection).',
      inApp: [
        'Sổ lỗi sai ghi đáp án đã chọn, đáp án đúng, loại lỗi và lý do đúng.',
        'Lỗi “rất chắc mà vẫn sai” được gắn cờ và ưu tiên làm lại.',
        'Mỗi lỗi có thể chuyển thành thẻ ôn để quay lại theo lịch ngắt quãng.',
      ],
      refs: ['metcalfe2017'],
    },
    {
      id: 'metacognition', icon: 'target', strength: 'Mạnh (về các ảo tưởng); trung bình (về công cụ)',
      title: 'Tự điều chỉnh việc học: lập kế hoạch → làm → tự đánh giá',
      en: 'Self-regulated learning & metacognition',
      finding: 'Người học thường đánh giá sai mức hiểu của mình vì thấy bài “quen quen”. Chu trình lập kế hoạch, thực hiện rồi tự phản tư giúp điều chỉnh đúng hướng.',
      inApp: [
        'Mỗi buổi có một câu mục tiêu trước giờ học và phần tự đánh giá cuối buổi: đã học được gì, còn chưa rõ gì, việc tiếp theo.',
        'Trước khi làm bài bạn dự đoán % đúng; ứng dụng so với kết quả thật để cho biết bạn tự tin quá hay chưa đủ.',
        'Trang chủ hiển thị tỉ lệ nhớ đúng thật, không đếm “số thẻ đã xem”.',
      ],
      refs: ['zimmerman2002', 'bjork2013'],
    },
    {
      id: 'vocab', icon: 'cards', strength: 'Trung bình – mạnh',
      title: 'Từ vựng: gặp đủ nhiều lần, đúng chiều, có ngữ cảnh',
      en: 'L2 vocabulary acquisition',
      finding: 'Biết một từ gồm hình thức, nghĩa và cách dùng. Mức nhớ tăng rõ sau khoảng 10 lần gặp. Học chiều Anh→Việt giúp hiểu khi đọc/nghe; chiều Việt→Anh giúp dùng từ.',
      inApp: [
        'Thẻ lưu từ loại, phiên âm, nghĩa, câu ví dụ từ lớp và cụm từ đi kèm, kèm nút phát âm.',
        'Bộ đếm “số lần gặp” hướng tới mốc 10 lần.',
        'Mặc định chiều Anh→Việt (TOEIC L&R là kỹ năng tiếp nhận); có thể bật thêm thẻ Việt→Anh, nghe→nghĩa, điền từ hoặc họ từ trong Cài đặt.',
      ],
      refs: ['nation2013', 'webb2007', 'webb2009', 'nakata2015'],
    },
    {
      id: 'interleaving', icon: 'layers', strength: 'Không đồng nhất',
      title: 'Trộn dạng bài khi luyện đề, nhưng học từ mới theo khối',
      en: 'Interleaving (với lưu ý)',
      finding: 'Trộn các dạng bài giúp phân biệt dạng nào cần cách giải nào. Nhưng với danh sách từ vựng, học theo khối lại tốt hơn trộn (g = −0,39).',
      inApp: [
        'Từ mới được giới thiệu theo từng ngày hoặc từng buổi, không xáo lẫn.',
        'Bài tập “Trộn nhiều Part” và đề thi thử dùng cho giai đoạn luyện đề.',
      ],
      refs: ['brunmair2019', 'rohrer2007', 'dunlosky2013'],
    },
    {
      id: 'generation', icon: 'pen', strength: 'Trung bình',
      title: 'Tự tạo ra câu, tự giải thích',
      en: 'Generation effect & self-explanation',
      finding: 'Thông tin do chính mình tạo ra được nhớ tốt hơn thông tin chỉ đọc (d = 0,40 qua 86 nghiên cứu).',
      inApp: [
        'Khi thêm từ, bạn được mời viết câu ví dụ của riêng mình.',
        'Mỗi lỗi sai có ô “Vì sao đáp án đúng?” để bạn tự giải thích bằng lời của mình.',
      ],
      refs: ['slamecka1978', 'bertsch2007'],
    },
    {
      id: 'goals', icon: 'cap', strength: 'Mạnh',
      title: 'Mục tiêu cụ thể và phản hồi chỉ ra bước tiếp theo',
      en: 'Goal setting & feedback',
      finding: 'Mục tiêu cụ thể, đủ thách thức hiệu quả hơn mục tiêu kiểu “cố hết sức”. Phản hồi tốt trả lời ba câu hỏi: đang hướng tới đâu, đang tiến thế nào, tiếp theo làm gì.',
      inApp: [
        'Bạn đặt điểm mục tiêu, ngày thi và mục tiêu tuần: số lượt ôn, số từ mới, số bài tập.',
        'Mục “Nên tập trung” nêu cụ thể Part yếu nhất, lỗi hay gặp và việc cần làm, không chỉ khen chung chung.',
      ],
      refs: ['locke2002', 'hattie2007'],
    },
    {
      id: 'notes', icon: 'book', strength: 'Yếu – không đồng nhất',
      title: 'Ghi chép có ích khi được dùng để ôn',
      en: 'Note-taking (Cornell)',
      finding: 'Tự ghi chép có lợi ích vừa phải. Lợi thế “viết tay hơn gõ máy” không được xác nhận khi làm lại nghiên cứu. Giá trị chính nằm ở việc xem lại và tự kiểm tra bằng ghi chú.',
      inApp: [
        'Mẫu Cornell gồm câu hỏi gợi ý, ghi chú và tóm tắt; câu gợi ý trở thành câu hỏi tự kiểm tra.',
        'Gõ phím là đủ, không cần viết tay.',
      ],
      refs: ['kobayashi2005', 'morehead2019'],
    },
    {
      id: 'load', icon: 'grid', strength: 'Mạnh (trong thiết kế bài học); suy rộng cho giao diện',
      title: 'Giảm tải nhận thức',
      en: 'Cognitive load',
      finding: 'Trí nhớ làm việc có giới hạn; những thứ phải xử lý thêm mà không liên quan đến bài học sẽ cản trở việc học.',
      inApp: [
        'Mỗi màn hình ôn chỉ hiện một thẻ.',
        'Thêm từ nhanh chỉ cần 2 trường; các trường khác ẩn trong “Thêm chi tiết”.',
        'Mỗi trang có một hành động chính.',
      ],
      refs: ['sweller1988'],
    },
    {
      id: 'strands', icon: 'layers', strength: 'Khung thực hành chuẩn',
      title: 'Cân bằng 4 mạch học ngôn ngữ (mỗi mạch ~25%)',
      en: 'The Four Strands',
      finding: 'Khoá học ngoại ngữ hiệu quả khi thời lượng chia đều cho 4 mạch: Đầu vào có nghĩa (nghe/đọc), Đầu ra có nghĩa (nói/viết), Học chủ đích (từ vựng/ngữ pháp), và Luyện trôi chảy với kiến thức quen.',
      inApp: [
        'Trang Hành trình theo dõi tỉ lệ 4 mạch trong 14 ngày gần nhất quanh mốc 25%.',
        'Khi một mạch quá mỏng (vd. thiếu Đầu ra), ứng dụng gợi ý đúng bước tiếp theo để bù.',
      ],
      refs: ['nation2007', 'nation2013'],
    },
    {
      id: 'habit', icon: 'clock', strength: 'Mạnh',
      title: 'Kế hoạch Nếu–Thì và nhịp tối thiểu 5 phút',
      en: 'Implementation intentions',
      finding: 'Đặt trước kế hoạch “Nếu gặp tình huống X thì tôi sẽ làm Y” tăng tỉ lệ thực hiện đều đặn (d = 0,65 qua 94 nghiên cứu) mà không phụ thuộc ý chí nhất thời.',
      inApp: [
        'Bạn đặt câu Nếu–Thì và chọn mức tối thiểu 5–15 phút/ngày ngay trên Hành trình hoặc trong Cài đặt.',
        'Trang Ôn tập có nút “Nhịp nhanh 5 phút” giúp bạn giữ chuỗi ngay cả trong ngày bận.',
      ],
      refs: ['gollwitzer1999', 'gollwitzer2006'],
    },
  ];

  TA.principles = { REFS, PRINCIPLES };
})(window.TA);
