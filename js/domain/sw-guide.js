/**
 * Khung tự học, cụm từ ăn điểm, bài mẫu đối chiếu và bảng tự rà rubric (G6 / P1b).
 *
 * Thuần dữ liệu + hàm tinh khiết (không chạm DOM, chạy được cả trong test VM và trình duyệt),
 * bám sát 8 rubric ETS trong engine/src/toeic_grader/prompts/rubrics/*.md để người học tự luyện
 * và tự đánh giá trọn vẹn ngay cả khi tắt MCP / không dùng trợ lý AI.
 */
(function (TA) {
  'use strict';

  const GUIDES = Object.freeze({
    read_aloud: {
      task: 'read_aloud',
      kind: 'speaking',
      title: 'Đọc to đoạn văn (Câu 1–2)',
      goal: 'Đọc trôi chảy, rõ âm cuối và ngắt cụm tự nhiên trong 45 giây (khoảng 120–150 từ/phút).',
      maxScore: 6,
      scaleDesc: {
        6: 'Xuất sắc (Phát âm 3 + Ngữ điệu 3): rõ từng từ, nhấn trọng âm & ngắt cụm tự nhiên.',
        5: 'Tốt: dễ hiểu toàn bài, chỉ vấp rất nhẹ ở 1–2 âm hoặc chỗ ngắt.',
        4: 'Khá (Phát âm 2 + Ngữ điệu 2): nhìn chung hiểu được nhưng vài từ mờ hoặc giọng hơi đều.',
        3: 'Trung bình: có nhiều chỗ ngắt sai cụm hoặc tốc độ quá nhanh/chậm.',
        2: 'Còn yếu: đọc rời từng từ, nhiều âm khó nghe làm người nghe phải đoán.',
        1: 'Rất yếu: bỏ sót nhiều câu hoặc khó hiểu phần lớn đoạn văn.',
        0: 'Chưa đọc hoặc không đúng văn bản.',
      },
      outline: [
        '45 giây chuẩn bị: đọc lướt xác định tên riêng, số liệu, từ nhiều âm tiết và chỗ liệt kê.',
        'Đánh dấu ngắt nhịp tại dấu phẩy, dấu chấm và trước liên từ (however, whether, alternatively).',
        'Khi đọc danh sách A, B, or C: lên giọng nhẹ ở A, B và hạ giọng ở C.',
        'Giữ hơi đều, không chạy quá nhanh; bật rõ âm cuối (-s, -ed, -t, -d).',
      ],
      phrases: [
        { en: 'Welcome to [Place] / Thank you for calling [Company].', vi: 'Mở đầu giọng thân thiện, nhấn tên địa điểm/công ty' },
        { en: 'A (↗), B (↗), or C (↘)', vi: 'Lên giọng mục đầu, hạ giọng mục cuối khi liệt kê' },
        { en: 'Please note that… / However, … / Alternatively, …', vi: 'Ngắt nhẹ sau từ nối để làm rõ ý chuyển' },
      ],
      sampleLabel: 'Cách đánh dấu ngắt cụm mẫu (45 giây)',
      sample: 'Welcome to Riverside Community Library. / Whether you are here to study (↗), / borrow books (↗), / or attend one of our free workshops (↘), / our staff are happy to help. / Please note that the second floor / will be closed for repairs this weekend. / However, / the reading room and the children’s area / will remain open as usual.',
      checklist: [
        { id: 'clear_words', label: 'Phát âm rõ các từ khoá, tên riêng và âm cuối (-s, -ed, -t/d)', hint: 'Không nuốt âm cuối hoặc đọc lướt từ dài.' },
        { id: 'chunking', label: 'Ngắt nhịp theo cụm nghĩa & dấu câu (không đọc rời từng từ)', hint: 'Tránh dừng đột ngột giữa cụm danh từ.' },
        { id: 'intonation', label: 'Lên giọng ở mục liệt kê/câu hỏi và hạ giọng cuối câu trần thuật', hint: 'Tránh đọc đều một tông (monotone).' },
        { id: 'steady_pace', label: 'Tốc độ vừa phải, không ngập ngừng kéo dài và đọc đủ cả đoạn', hint: 'Không bị cắt ngang khi hết 45 giây.' },
      ],
    },

    describe_picture: {
      task: 'describe_picture',
      kind: 'speaking',
      title: 'Mô tả tranh (Câu 3–4)',
      goal: 'Mô tả bao quát và chính xác chi tiết chính trong 30 giây (khoảng 50–60 từ, tối đa 68: người học nói khoảng 118 từ/phút).',
      maxScore: 3,
      scaleDesc: {
        3: 'Tốt (3/3): nêu đủ điểm chính của tranh, diễn đạt rõ ràng, từ vựng & cấu trúc hợp lý.',
        2: 'Khá (2/3): bám tranh nhưng còn thiếu ý chính hoặc vài chỗ diễn đạt/ngữ pháp khó theo.',
        1: 'Yếu (1/3): chỉ liệt kê vài từ rời rạc, khó hiểu hoặc sai nhiều so với tranh.',
        0: 'Chưa trả lời hoặc không liên quan tới tranh.',
      },
      outline: [
        'Câu 1 — Toàn cảnh: nêu đây là cảnh ở đâu (trong văn phòng, ngoài chợ, trên đường…).',
        'Câu 2–3 — Chủ thể chính: người/vật nổi bật nhất đang làm gì (dùng thì hiện tại tiếp diễn), mặc gì.',
        'Câu 4 — Bối cảnh xung quanh: đồ vật ở phía trước, bên trái/phải hoặc phía sau.',
        'Câu 5 — Cảm nhận ngắn: bầu không khí chung (busy, peaceful, sunny, focused).',
      ],
      phrases: [
        { en: 'This picture shows an outdoor / indoor scene of…', vi: 'Mở đầu nêu toàn cảnh & bối cảnh' },
        { en: 'In the foreground / In the center of the picture, …', vi: 'Chỉ vị trí chủ thể chính' },
        { en: 'A man/woman is [V-ing] while [S] is [V-ing]…', vi: 'Mô tả hành động đang diễn ra' },
        { en: 'In the background / On the left / Next to…, there is/are…', vi: 'Bổ sung chi tiết nền xung quanh' },
        { en: 'It looks like a busy, friendly place.', vi: 'Chốt gọn nếu còn 3–5 giây cuối' },
      ],
      phrasesNote: 'Chọn 2–3 cụm hợp với tranh; đừng dùng hết cả khuôn trong một bài, nghe như học thuộc.',
      sampleLabel: 'Bài mẫu 30 giây (60 từ, nói trong khoảng 30 giây)',
      sample: 'This is an outdoor market on a sunny day. In the middle, a vendor\'s standing behind a wooden stall, under a red-and-white awning. The table\'s full of fresh fruit and vegetables, and there\'s a price sign on it. On the right, a woman with a shopping bag is walking toward the stall. It looks like a busy, friendly place.',
      checklist: [
        { id: 'overview', label: 'Nêu rõ địa điểm / toàn cảnh ngay câu mở đầu', hint: 'Giúp người nghe hình dung khung cảnh trước.' },
        { id: 'main_action', label: 'Mô tả chủ thể chính và hành động bằng thì hiện tại tiếp diễn', hint: 'Ví dụ: is standing, are sitting around a table.' },
        { id: 'accuracy', label: 'Chi tiết chính xác theo tranh, không suy đoán trái với hình', hint: 'Kiểm tra giới từ vị trí (on, behind, next to).' },
        { id: 'delivery', label: 'Nói mạch lạc, tận dụng tốt 25–30 giây (không quá ngắn 1–2 câu)', hint: 'Mục tiêu khoảng 50–60 từ.' },
      ],
    },

    respond_questions: {
      task: 'respond_questions',
      kind: 'speaking',
      title: 'Trả lời câu hỏi nhanh (Câu 5–7)',
      goal: 'Trả lời trực tiếp đủ mọi vế hỏi và có chi tiết mở rộng (15 giây ≈ 25–30 từ; Câu 7: 30 giây ≈ 50–60 từ).',
      maxScore: 3,
      scaleDesc: {
        3: 'Tốt (3/3): trả lời đầy đủ mọi vế câu hỏi, tự nhiên, rõ ràng, phù hợp ngữ cảnh.',
        2: 'Khá (2/3): có trả lời nhưng thiếu một vế hoặc Câu 7 còn quá ngắn/vấp.',
        1: 'Yếu (1/3): chưa trả lời đúng trọng tâm hoặc chỉ nói cụm từ rời rạc.',
        0: 'Chưa trả lời hoặc lạc đề.',
      },
      outline: [
        'Bắt đầu ngay trong 1–2 giây: trả lời thẳng câu hỏi (chú ý câu có 2 vế như "How often... and what type?").',
        'Thêm 1 câu lý do hoặc thói quen cụ thể để câu trả lời tự nhiên (Q5–Q6: 2–3 câu).',
        'Riêng Câu 7 (30 giây): nêu rõ 1 đề xuất/lựa chọn → giải thích "vì sao" → thêm ví dụ thực tế (4–5 câu).',
      ],
      phrases: [
        { en: 'I usually take the [bus/subway] about [five times a week].', vi: 'Trả lời tần suất + phương tiện ngay câu đầu' },
        { en: 'It typically takes me around [25 minutes] to get there.', vi: 'Trả lời thời lượng gọn, rõ' },
        { en: 'One improvement that would really help is [V-ing/noun].', vi: 'Mở đầu Câu 7 nêu đề xuất cụ thể' },
        { en: 'This is mainly because… / For instance, …', vi: 'Giải thích lý do và đưa ví dụ cho Câu 7' },
      ],
      phrasesNote: 'Đây là gợi ý để chọn, đừng dùng hết trong một câu trả lời; nói câu ngắn, có "it\'s", "I\'d" cho tự nhiên.',
      sampleLabel: 'Bài mẫu đối chiếu (Q5–6: 15 giây, khoảng 25 từ · Q7: 30 giây, khoảng 50 từ)',
      sample: '[Q5 · 15 s] I take the bus about five days a week, mostly to get to work. There\'s a stop right outside my apartment, so it\'s really convenient.\n\n[Q7 · 30 s] I think the best change would be more buses during rush hour. Right now, I often wait fifteen or twenty minutes, and when the bus finally comes, it\'s packed. If buses came every five minutes, people could get to work on time, and the ride would be a lot more comfortable.',
      checklist: [
        { id: 'direct_answer', label: 'Trả lời thẳng vào câu hỏi và đủ TẤT CẢ các vế (what / how often / why)', hint: 'Không bỏ sót vế thứ hai của câu hỏi ghép.' },
        { id: 'support', label: 'Có chi tiết hoặc lý do giải thích (riêng Câu 7 nói đủ 3–5 câu)', hint: 'Tránh trả lời Câu 7 chỉ bằng một câu ngắn.' },
        { id: 'natural_vocab', label: 'Từ vựng và cấu trúc câu tự nhiên, đúng thì với ngữ cảnh phỏng vấn', hint: 'Lặp từ trong câu hỏi là bình thường miễn có thêm thông tin mới.' },
        { id: 'fluency', label: 'Phản xạ nhanh sau tiếng bíp, ít ngập ngừng dài hoặc từ đệm (um/uh)', hint: 'Giữ nhịp nói ổn định tới hết ý.' },
      ],
    },

    respond_info: {
      task: 'respond_info',
      kind: 'speaking',
      title: 'Trả lời dựa trên thông tin cho sẵn (Câu 8–10)',
      goal: 'Đọc chính xác dữ kiện từ bảng/lịch trình, đính chính lịch sự nếu người hỏi nhầm (Q9) và liệt kê đủ mục (Q10).',
      maxScore: 3,
      scaleDesc: {
        3: 'Tốt (3/3): thông tin chính xác & đầy đủ (đính chính đúng ở Q9, đủ mọi mục ở Q10), diễn đạt rõ.',
        2: 'Khá (2/3): thiếu hoặc nhầm 1 dữ kiện quan trọng, hoặc chưa đính chính rõ thông tin sai.',
        1: 'Yếu (1/3): phần lớn thông tin sai/thiếu hoặc quá khó hiểu.',
        0: 'Chưa trả lời hoặc lạc đề.',
      },
      outline: [
        '45 giây đọc bảng: khoanh nhanh Tiêu đề, Ngày/Địa điểm, Phí/Lưu ý trong ngoặc (hay là bẫy Q9) và tên diễn giả xuất hiện ≥ 2 lần (hay là Q10).',
        'Q8 (15s): trả lời đúng 2–3 thông tin cơ bản (ngày, giờ, địa điểm) thành câu hoàn chỉnh.',
        'Q9 (15s — bẫy sai thông tin): đính chính lịch sự ("Actually, that’s not quite right…") rồi đọc lại thông tin đúng trên bảng.',
        'Q10 (30s — nhiều mục): nói tổng số mục ("There are two sessions…"), rồi đọc rõ từng mục (tên + giờ + địa điểm/người phụ trách).',
      ],
      phrases: [
        { en: 'Sure, it will be held at [Place], and it starts at [Time].', vi: 'Trả lời lịch sự Q8' },
        { en: 'Actually, according to the schedule, [correct fact].', vi: 'Đính chính lịch sự khi người gọi hiểu nhầm (Q9)' },
        { en: 'There are [two] sessions led by [Name].', vi: 'Mở đầu liệt kê nhiều mục ở Q10' },
        { en: 'First, at [time], there is [session]. Second, at [time], she will lead [session].', vi: 'Liệt kê mạch lạc từng mục trong Q10' },
      ],
      phrasesNote: 'Chọn cụm hợp với câu hỏi; đừng dùng hết trong một câu trả lời. Chỉ nói thông tin có trong bảng.',
      sampleLabel: 'Bài mẫu đối chiếu (Q8, Q9 đính chính, Q10 đủ 2 mục)',
      sample: '[Q8 · 15 s] Sure. The workshop\'s at the Harbor Hotel, in Conference Room B. Registration starts at nine a.m., so it\'s a good idea to get there a few minutes early.\n\n[Q9 · 15 s] Actually, lunch doesn\'t cost extra. The forty-dollar registration fee already includes lunch, so you won\'t need to pay anything else on the day.\n\n[Q10 · 30 s] Sure. Laura Chen is leading two sessions. First, at nine-thirty, she\'s giving the keynote speech, called Finding Your First Customers. Then, at three p.m., she\'s running a workshop on Hiring Your First Employee. So there\'s one session in the morning and one in the afternoon.',
      checklist: [
        { id: 'accurate_facts', label: 'Đọc chính xác ngày, giờ, địa điểm, giá tiền và tên mục từ bảng', hint: 'Không nhầm giờ A.M./P.M. hay tên phòng.' },
        { id: 'correction', label: 'Đính chính lịch sự khi người gọi nêu sai thông tin (Câu 9)', hint: 'Dùng "Actually..." hoặc "I’m afraid that’s not right...".' },
        { id: 'complete_list', label: 'Nêu đủ TẤT CẢ các mục được hỏi kèm giờ/tên (Câu 10)', hint: 'Thiếu 1 trong 2–3 mục sẽ bị giới hạn tối đa 2 điểm.' },
        { id: 'clear_delivery', label: 'Đọc rõ ràng, tốc độ vừa phải, không bỏ sót thông tin vì hết giờ', hint: 'Được phép đọc nguyên văn tên mục trên bảng.' },
      ],
    },

    express_opinion: {
      task: 'express_opinion',
      kind: 'speaking',
      title: 'Nêu quan điểm (Câu 11)',
      goal: 'Nêu rõ lập trường kèm 2 lý do + ví dụ cụ thể, nói liên mạch trong 60 giây (khoảng 105–120 từ, tối đa 135).',
      maxScore: 5,
      scaleDesc: {
        5: 'Xuất sắc (5/5): lập trường rõ, 2+ lý do thuyết phục có ví dụ, mạch lạc, ngôn ngữ linh hoạt & rõ ràng.',
        4: 'Tốt (4/5): quan điểm rõ và đủ ý hỗ trợ, mạch nối tốt, vài lỗi nhỏ không cản hiểu.',
        3: 'Khá (3/5): có quan điểm nhưng lý do/ví dụ còn mỏng hoặc lặp, vài đoạn hơi vấp.',
        2: 'Trung bình–yếu (2/5): lập luận mờ nhạt hoặc lặp lại, khó hiểu nhiều chỗ.',
        1: 'Yếu (1/5): chỉ lặp lại đề hoặc nói rời rạc ít từ.',
        0: 'Chưa trả lời hoặc lạc đề.',
      },
      outline: [
        'Mở đầu (10s): khẳng định rõ 1 lựa chọn/quan điểm ngay câu đầu (không lấp lửng cả hai bên).',
        'Lý do 1 (20s): nêu luận điểm đầu tiên + giải thích tại sao điều đó quan trọng.',
        'Lý do 2 + Ví dụ (25s): nêu luận điểm thứ hai + 1 ví dụ cụ thể (từ bản thân hoặc thực tế).',
        'Kết ngắn (5s): chốt lại quan điểm bằng 1 câu súc tích.',
      ],
      phrases: [
        { en: 'I’d rather [A] than [B]. / I think [A] is better.', vi: 'Nêu thẳng lựa chọn ngay câu đầu' },
        { en: 'The main reason is that…', vi: 'Lý do thứ nhất' },
        { en: 'Plus, … / On top of that, …', vi: 'Thêm lý do thứ hai, tự nhiên hơn "Another reason is that"' },
        { en: 'For example, my friend… / Last year, I…', vi: 'Ví dụ cụ thể giúp lên mức 4–5' },
        { en: 'So overall, [A] just fits me better.', vi: 'Chốt gọn trong một câu' },
      ],
      phrasesNote: 'Chọn 2–3 cụm; đừng dùng hết cả khuôn "In my opinion… First of all… For these reasons…" trong một bài, nghe như học thuộc.',
      sampleLabel: 'Bài mẫu 60 giây (115 từ, nói trong khoảng 58 giây)',
      sample: 'I\'d rather work for a small company. The main reason is that you get to do a lot of different things. Instead of doing the same task every day, you learn how the whole business works, and I think that helps you grow faster. Plus, it\'s much easier to talk to your manager. For example, my friend works at a small design company. Last month she had an idea for a new ad. She told her boss in the morning, and they tried it the next week. At a big company, that could take months. So overall, a small company just fits me better, because I\'d learn more and feel more involved in my work.',
      checklist: [
        { id: 'clear_position', label: 'Nêu rõ lập trường ngay đầu bài, không chỉ đọc lặp lại đề', hint: 'Chọn một hướng rõ ràng để phát triển sâu.' },
        { id: 'two_reasons', label: 'Có ít nhất 2 lý do hợp lý và khác nhau (không lặp lại 1 ý)', hint: 'Mỗi lý do kèm 1–2 câu giải thích.' },
        { id: 'example', label: 'Có ít nhất 1 ví dụ hoặc tình huống thực tế minh hoạ', hint: 'Ví dụ cụ thể giúp phân biệt điểm 4–5 với điểm 3.' },
        { id: 'cohesion', label: 'Dùng từ nối rõ ràng và duy trì dòng nói suốt ~50–60 giây', hint: 'Tránh im lặng kéo dài giữa bài.' },
        { id: 'lang_delivery', label: 'Phát âm dễ hiểu, từ vựng & ngữ pháp kiểm soát tốt', hint: 'Lỗi nhỏ không che nghĩa vẫn đạt mức cao.' },
      ],
    },

    write_sentence: {
      task: 'write_sentence',
      kind: 'writing',
      title: 'Viết câu theo tranh (Câu 1–5)',
      goal: 'Viết ĐÚNG 1 câu hoàn chỉnh đúng ngữ pháp, khớp tranh và dùng cả 2 từ gợi ý (trung bình ~1,5 phút/câu).',
      maxScore: 3,
      scaleDesc: {
        3: 'Tốt (3/3): đúng 1 câu, chuẩn ngữ pháp, dùng đúng chức năng cả 2 từ gợi ý và khớp tranh.',
        2: 'Khá (2/3): khớp tranh và có đủ 2 từ nhưng có lỗi ngữ pháp nhỏ, tách thành 2 câu, hoặc sai dạng từ.',
        1: 'Yếu (1/3): thiếu 1 trong 2 từ, không khớp tranh, hoặc lỗi ngữ pháp làm mờ nghĩa.',
        0: 'Bỏ trống hoặc không có nghĩa.',
      },
      outline: [
        'Nhìn tranh xác định nhanh: Ai / cái gì đang làm gì và 2 từ gợi ý đóng vai trò từ loại nào.',
        'Ghép thành 1 câu duy nhất (có thể đổi thì động từ, số nhiều/số ít và đổi thứ tự 2 từ).',
        'Nếu có liên từ (while, because, before, although): nhớ viết ĐỦ 2 mệnh đề có chủ ngữ + động từ.',
        'Rà 10 giây cuối: đúng 1 dấu chấm, chia động từ khớp chủ ngữ, mạo từ a/an/the và giới từ.',
      ],
      phrases: [
        { en: 'A [person] is [V-ing] on/at/near a [object].', vi: 'Mẫu chuẩn tả hành động đang diễn ra' },
        { en: 'While [S1 + be V-ing], [S2 + be V-ing].', vi: 'Mẫu với liên từ while (đủ 2 mệnh đề)' },
        { en: '[S + be V-ing] because [it is raining / clause].', vi: 'Mẫu với liên từ because' },
        { en: 'There is a [object] next to the [object] on the [table].', vi: 'Mẫu với giới từ chỉ vị trí' },
      ],
      sampleLabel: 'Câu mẫu đối chiếu theo từng mẫu từ gợi ý',
      sample: '• (bench / read): A person is sitting on a park bench and reading a book.\n• (bus / while): Two people are waiting at the stop while a yellow bus is arriving.\n• (umbrella / because): The pedestrian is holding a red umbrella because it is raining heavily.',
      checklist: [
        { id: 'both_words', label: 'Dùng đủ cả 2 từ cho sẵn với đúng nghĩa & từ loại phù hợp', hint: 'Được đổi dạng (read → reading, box → boxes).' },
        { id: 'one_sentence', label: 'Viết ĐÚNG 1 câu hoàn chỉnh (không tách thành 2 câu riêng)', hint: 'Kiểm tra chỉ có 1 dấu chấm cuối câu.' },
        { id: 'matches_picture', label: 'Nội dung khớp hoàn toàn với tranh, không mâu thuẫn chi tiết nào', hint: 'Không bịa hành động trái ngược hình.' },
        { id: 'grammar', label: 'Chuẩn chia động từ, mạo từ (a/an/the), giới từ và chính tả', hint: 'Rà kỹ hoà hợp chủ ngữ số ít/số nhiều.' },
      ],
    },

    respond_email: {
      task: 'respond_email',
      kind: 'writing',
      title: 'Trả lời email (Câu 6–7)',
      goal: 'Hoàn thành ĐỦ từng yêu cầu trong Directions với văn phong email công việc chuẩn mực trong 10 phút (~100–150 từ).',
      maxScore: 4,
      scaleDesc: {
        4: 'Xuất sắc (4/4): hoàn thành ĐỦ mọi yêu cầu trong Directions, liên kết mạch lạc, văn phong đúng người nhận, hầu như không lỗi.',
        3: 'Tốt (3/4): hoàn thành phần lớn nhưng sót hoặc làm chưa rõ 1 yêu cầu, hoặc có vài lỗi ngữ pháp dễ thấy.',
        2: 'Trung bình (2/4): chỉ làm được 1 yêu cầu hoặc làm dở dang nhiều yêu cầu, thiếu liên kết.',
        1: 'Yếu (1/4): không hoàn thành yêu cầu nào, nhiều lỗi gây khó hiểu.',
        0: 'Bỏ trống hoặc chỉ chép lại đề.',
      },
      outline: [
        'Đọc kỹ câu cuối Directions và đếm chính xác số nhiệm vụ (ví dụ: 2 questions + 1 request = 3 mục bắt buộc).',
        'Mở thư lịch sự (Dear Ms. Park, / Hi Tom,) + 1 câu cảm ơn & nêu mục đích hồi âm.',
        'Viết từng ý rõ ràng bằng từ nối (First, … Additionally, … Finally, …); câu hỏi nhớ có dấu chấm hỏi (?).',
        'Kết thư phù hợp mức độ trang trọng (Best regards, / Looking forward to your reply,) + ký tên.',
      ],
      phrases: [
        { en: 'Dear Ms. [Name], / Thank you for your email regarding…', vi: 'Mở thư trang trọng với khách hàng/đối tác' },
        { en: 'First, could you please let me know whether…?', vi: 'Đặt câu hỏi lịch sự (question)' },
        { en: 'In addition, I would like to request that you…', vi: 'Đưa ra yêu cầu lịch sự (request)' },
        { en: 'One option I would suggest is [V-ing] because…', vi: 'Đưa ra gợi ý có lý do (suggestion)' },
        { en: 'Thank you in advance for your assistance. Best regards,', vi: 'Kết thư công việc chuẩn mực' },
      ],
      sampleLabel: 'Email mẫu chuẩn 4/4 (~120 từ · 2 questions + 1 request)',
      sample: 'Dear Ms. Park,\n\nThank you for confirming our reservation for the sales conference on April 18. We appreciate your help in preparing the main meeting room.\n\nFirst, could you please let me know whether a projector and wireless microphones are included in the room package? Second, will complimentary parking be available for attendees who drive to the hotel?\n\nIn addition, I would like to request that the seating be arranged in a classroom style with power strips on every table, as most guests will be using laptops during the workshops.\n\nPlease let me know if you need any further details from our team.\n\nBest regards,\nMinh Nguyen',
      checklist: [
        { id: 'all_tasks', label: 'Đếm và hoàn thành ĐỦ 100% số nhiệm vụ trong Directions', hint: 'Ví dụ TWO questions = đúng 2 câu hỏi riêng biệt.' },
        { id: 'register', label: 'Đủ lời chào, mục đích, kết thư và giọng văn hợp người nhận', hint: 'Tránh viết tắt kiểu tin nhắn.' },
        { id: 'cohesion', label: 'Ý sắp xếp hợp lý theo đoạn, có từ nối giữa các yêu cầu', hint: 'Mỗi nhóm yêu cầu tách câu/đoạn rõ ràng.' },
        { id: 'accuracy', label: 'Ngữ pháp, chính tả, dấu câu (đặc biệt dấu ? ở câu hỏi) chuẩn xác', hint: 'Không có câu sai làm người đọc hiểu nhầm.' },
      ],
    },

    opinion_essay: {
      task: 'opinion_essay',
      kind: 'writing',
      title: 'Bài luận nêu quan điểm (Câu 8)',
      goal: 'Viết bài luận 4 đoạn chặt chẽ, bảo vệ quan điểm bằng ≥ 2 luận điểm có ví dụ trong 30 phút (mục tiêu ≥ 300 từ).',
      maxScore: 5,
      scaleDesc: {
        5: 'Xuất sắc (5/5): lập trường rõ, luận điểm & ví dụ sắc nét, bố cục chặt, câu đa dạng & từ vựng chuẩn.',
        4: 'Tốt (4/5): trả lời tốt câu hỏi, tổ chức rõ, có vài lỗi nhỏ về từ loại/cấu trúc không cản hiểu.',
        3: 'Khá (3/5): có lý do nhưng phát triển còn nông hoặc liên kết chưa mượt, vài câu lỗi.',
        2: 'Trung bình–yếu (2/5): triển khai hạn chế, tổ chức lỏng, nhiều lỗi cấu trúc/từ vựng.',
        1: 'Yếu (1/5): rất ngắn, rời rạc hoặc sai trọng tâm.',
        0: 'Bỏ trống hoặc chỉ chép lại đề.',
      },
      outline: [
        'Phút 1–4 (Lập dàn ý): chọn 1 quan điểm rõ → gạch 2 lý do mạnh + 1 ví dụ cụ thể cho mỗi lý do.',
        'Đoạn 1 — Mở bài (~50 từ): dẫn nhập chủ đề + câu luận điểm (thesis) nêu rõ quan điểm và hé lộ 2 lý do.',
        'Đoạn 2 & 3 — Thân bài (~100–120 từ/đoạn): Câu chủ đề (Topic sentence) → Giải thích cơ chế → Ví dụ cụ thể → Chốt liên hệ câu hỏi.',
        'Đoạn 4 — Kết bài (~40–50 từ): diễn đạt lại lập trường & tóm tắt 2 lý do (không đưa lý do mới). Dành 3 phút cuối rà lỗi.',
      ],
      phrases: [
        { en: 'While both options offer clear benefits, I firmly believe that…', vi: 'Câu luận điểm mở bài cân bằng, sắc nét' },
        { en: 'First and foremost, [Reason 1]. Specifically, …', vi: 'Mở thân bài 1 & triển khai sâu' },
        { en: 'To illustrate this point, consider a situation where…', vi: 'Đưa ví dụ thuyết phục trong thân bài' },
        { en: 'Equally important is the fact that [Reason 2].', vi: 'Mở thân bài 2 bằng cấu trúc nâng cao' },
        { en: 'In conclusion, due to [A] and [B], I am convinced that…', vi: 'Kết bài gom đủ 2 luận điểm' },
      ],
      sampleLabel: 'Dàn ý & đoạn mẫu chuẩn mức 5/5 (theo tiêu chí chấm của ETS)',
      sample: '[Mở bài]\nChoosing between a large corporation and a small business is a pivotal career decision. While major firms often provide higher starting salaries and recognizable brand names, I strongly prefer working for a small company because it accelerates skill development and fosters more meaningful collaboration.\n\n[Thân bài 1 — Luận điểm + Ví dụ]\nFirst and foremost, small companies expose employees to a much broader range of responsibilities. Unlike large organizations where roles are narrowly specialized, a compact team requires members to participate in planning, execution, and client communication alike. For instance, when my colleague joined a twenty-person software firm, she managed both customer onboarding and product feedback within her first year—experience that would have taken several years to earn at a multinational corporation.\n\n[Thân bài 2 — Gợi ý triển khai]\n• Câu chủ đề: tốc độ ra quyết định nhanh và giao tiếp trực tiếp với lãnh đạo.\n• Giải thích & ví dụ: đề xuất cải tiến được thử nghiệm sớm, tăng động lực gắn bó.\n\n[Kết bài]\nIn conclusion, although large companies offer stability, the hands-on learning opportunities and agile teamwork found in small businesses make them far more rewarding in the long run.',
      checklist: [
        { id: 'thesis', label: 'Mở bài nêu rõ quan điểm trả lời đúng trọng tâm câu hỏi', hint: 'Không trả lời sang một vấn đề gần giống.' },
        { id: 'developed_reasons', label: 'Có ít nhất 2 luận điểm riêng biệt, mỗi ý có giải thích & ví dụ cụ thể', hint: 'Chất lượng lập luận quan trọng hơn đếm đoạn.' },
        { id: 'length_300', label: 'Độ dài đủ phát triển ý (mục tiêu từ 300 từ trở lên)', hint: 'Bài quá ngắn dưới ~220 từ thường khó phát triển đủ ý.' },
        { id: 'structure', label: 'Bố cục 4 đoạn mạch lạc (Mở – Thân 1 – Thân 2 – Kết) và có từ nối', hint: 'Mỗi đoạn thân bài tập trung 1 ý chính.' },
        { id: 'grammar_vocab', label: 'Đa dạng cấu trúc câu (câu ghép, mệnh đề quan hệ) & ít lỗi ngữ pháp/chính tả', hint: 'Rà thì động từ, dạng từ và dấu câu ở 3 phút cuối.' },
      ],
    },
  });

  function guideForTask(task) {
    return GUIDES[task] || null;
  }

  /**
   * Bảng tiêu chí tự rà của một dạng câu. Câu Mô tả tranh của đề video có thể không có tranh (chỉ có đoạn đề trong video):
   * khi biết chắc không có tranh (hasPicture === false) thì "theo tranh" đổi thành "theo đề". id tiêu chí giữ nguyên.
   */
  function checklistFor(task, { hasPicture } = {}) {
    const g = GUIDES[task];
    if (!g) return [];
    if (task !== 'describe_picture' || hasPicture !== false) return g.checklist;
    return g.checklist.map((c) => ({
      ...c,
      label: c.label.replace('theo tranh, không suy đoán trái với hình', 'theo đề, không suy đoán thêm').replace(/theo tranh/g, 'theo đề'),
    }));
  }

  function maxScoreForTask(task) {
    const g = GUIDES[task];
    return g ? g.maxScore : 3;
  }

  /**
   * Trích các gợi ý sát với đúng câu đang làm (nếu đề có sẵn metadata: scene_notes, expected_facts,
   * false_premise, annotations, words, directions, hoặc bài mẫu của đề video).
   */
  function itemHints(item, timingItem) {
    const out = { bullets: [], sampleText: '', sampleTitle: '' };
    if (!item || typeof item !== 'object') return out;

    if (item.task === 'read_aloud' && item.annotations) {
      const lists = Array.isArray(item.annotations.list_items) ? item.annotations.list_items : [];
      if (lists.length) {
        out.bullets.push(`Cụm liệt kê cần lên giọng mục đầu & hạ giọng mục cuối: ${lists.join(' · ')}.`);
      }
      const qs = Array.isArray(item.annotations.question_sentences) ? item.annotations.question_sentences : [];
      if (qs.length) {
        out.bullets.push(`Chú ý ngữ điệu câu hỏi (${qs.length} câu trong đoạn).`);
      }
    }

    if (item.task === 'describe_picture' && item.scene_notes) {
      const main = Array.isArray(item.scene_notes.main_features) ? item.scene_notes.main_features : [];
      const avoid = Array.isArray(item.scene_notes.must_not_claim) ? item.scene_notes.must_not_claim : [];
      if (main.length) out.bullets.push(`Chi tiết chính nên nhắc: ${main.join('; ')}.`);
      if (avoid.length) out.bullets.push(`Tránh nói sai với tranh: ${avoid.join('; ')}.`);
    }

    if (item.task === 'respond_info') {
      if (item.false_premise) {
        out.bullets.push('Câu này có thông tin sai (false premise): hãy đính chính lịch sự ("Actually…") rồi nêu đúng dữ kiện.');
      }
      const facts = Array.isArray(item.expected_facts) ? item.expected_facts : [];
      if (facts.length) {
        const labels = facts.map((f) => {
          const vals = Array.isArray(f.values) && f.values.length ? ` (${f.values[0]})` : '';
          return `${f.label || 'Ý chính'}${vals}`;
        });
        out.bullets.push(`Dữ kiện cần nêu đủ: ${labels.join(' · ')}.`);
      }
    }

    if (item.task === 'write_sentence') {
      const words = Array.isArray(item.words) ? item.words.filter(Boolean) : [];
      if (words.length) out.bullets.push(`Hai từ bắt buộc dùng trong ĐÚNG 1 câu: ${words.join(' / ')}.`);
      const notes = Array.isArray(item.scene_notes) ? item.scene_notes.filter(Boolean) : [];
      if (notes.length) out.bullets.push(`Gợi ý nội dung tranh: ${notes.join('; ')}.`);
    }

    if (item.task === 'respond_email' && item.directions) {
      out.bullets.push(`Rà kỹ từng nhiệm vụ trong yêu cầu đề: ${item.directions}`);
    }

    // Bài mẫu riêng của đề (nếu có) ưu tiên hơn bài mẫu chung theo dạng câu
    const vidSample = timingItem && timingItem.text && timingItem.text.sample_answer_text;
    const itemSample = item.sample_answer || item.sample_en || vidSample;
    if (typeof itemSample === 'string' && itemSample.trim()) {
      out.sampleText = itemSample.trim();
      out.sampleTitle = 'Bài mẫu đi kèm đề này';
    }

    return out;
  }

  /** Ước lượng gợi ý mức điểm từ số tiêu chí checklist đã tích. */
  function suggestScore(task, checkedIds) {
    const g = GUIDES[task];
    if (!g || !g.checklist.length) return 0;
    const valid = new Set(g.checklist.map((c) => c.id));
    let hit = 0;
    for (const id of Array.isArray(checkedIds) ? checkedIds : []) {
      if (valid.has(id)) hit += 1;
    }
    if (hit === 0) return 0;
    return Math.min(g.maxScore, Math.max(1, Math.round((hit / g.checklist.length) * g.maxScore)));
  }

  /**
   * Tổng hợp các câu làm chưa tốt / cần luyện lại (chạy tốt cả khi tắt AI lẫn khi đã có điểm AI).
   * Tiêu chí chọn:
   *  1. Người học đánh dấu "Cần luyện lại" (selfCheck.needs_retry === true);
   *  2. Tự chấm điểm thấp hơn ngưỡng (self_score / maxScore < thresholdRatio);
   *  3. Hoặc điểm AI rubric thấp hơn ngưỡng / có cờ needs_review;
   *  4. Hoặc câu bỏ trống (Writing trống chữ / Speaking chưa ghi âm). Lỗi phân tích không tính.
   */
  function weakQuestions({ kind = 'speaking', items = [], gradesMap = {}, selfChecksMap = {}, thresholdRatio = 0.7 } = {}) {
    const out = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || !Number.isInteger(Number(item.q))) continue;
      const q = Number(item.q);
      const maxS = maxScoreForTask(item.task);
      const sc = selfChecksMap[q] || selfChecksMap[String(q)] || null;
      const g = gradesMap[q] || gradesMap[String(q)] || null;

      let weak = false;
      if (sc && sc.needs_retry) weak = true;
      if (!weak && sc && sc.self_score !== null && sc.self_score !== undefined && maxS > 0) {
        if (Number(sc.self_score) / maxS < thresholdRatio) weak = true;
      }
      if (!weak && g) {
        if (g.needs_review) weak = true;
        if (kind === 'writing' && g.score != null && maxS > 0) {
          if (Number(g.score) / maxS < thresholdRatio) weak = true;
        } else if (kind === 'speaking' && Array.isArray(g.scores) && g.scores.length && maxS > 0) {
          const sum = g.scores.reduce((acc, s) => acc + (Number(s && s.score) || 0), 0);
          if (sum / maxS < thresholdRatio) weak = true;
        }
      }
      if (!weak) {
        if (kind === 'writing' && !String(item.answer || '').trim()) weak = true;
        // Chỉ câu chưa ghi âm mới là câu bỏ trống. "Đang phân tích" và "lỗi phân tích" là tình trạng của máy, không nói gì về
        // chất lượng bài nói (người học có thể đã tự chấm cao): không tính là câu chưa tốt.
        if (kind === 'speaking' && item.has_audio === false) weak = true;
      }
      if (weak) out.push(q);
    }
    return [...new Set(out)].sort((a, b) => a - b);
  }

  /** Tóm tắt tiến độ tự đánh giá của một lượt bài làm. */
  function summarizeSelfChecks(items, selfChecksMap) {
    const list = Array.isArray(items) ? items : [];
    let checkedCount = 0;
    let scoredCount = 0;
    let rawScore = 0;
    let rawMax = 0;
    let retryCount = 0;
    for (const item of list) {
      if (!item) continue;
      const q = Number(item.q);
      const sc = selfChecksMap && (selfChecksMap[q] || selfChecksMap[String(q)]);
      if (!sc) continue;
      checkedCount += 1;
      if (sc.needs_retry) retryCount += 1;
      if (sc.self_score !== null && sc.self_score !== undefined) {
        scoredCount += 1;
        rawScore += Number(sc.self_score) || 0;
        rawMax += maxScoreForTask(item.task);
      }
    }
    return { total: list.length, checkedCount, scoredCount, rawScore, rawMax, retryCount };
  }

  /** Đường dẫn luyện lại đúng ngữ cảnh đề & danh sách câu (tự bật chế độ tự luyện ?self=1). */
  function retryRoute(kind, examId, qs, { selfStudy = true } = {}) {
    if (!examId) return '#/sw';
    const enc = encodeURIComponent(String(examId));
    const params = new URLSearchParams();
    const list = Array.isArray(qs) ? [...new Set(qs.map(Number).filter(Number.isInteger))].sort((a, b) => a - b) : [];
    if (list.length) params.set('q', list.join(','));
    if (selfStudy) params.set('self', '1');
    const qsStr = params.toString();
    const base = kind === 'writing' ? `#/sw/writing/${enc}/practice` : `#/sw/speaking/${enc}`;
    return qsStr ? `${base}?${qsStr}` : base;
  }

  TA.swGuide = {
    GUIDES,
    guideForTask,
    checklistFor,
    maxScoreForTask,
    itemHints,
    suggestScore,
    weakQuestions,
    summarizeSelfChecks,
    retryRoute,
  };
})(window.TA);
