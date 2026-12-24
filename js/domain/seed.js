/**
 * Dữ liệu mẫu để xem thử ứng dụng. Mọi bản ghi mẫu có cờ `sample: true`
 * và có thể xoá một lần trong Cài đặt → Dữ liệu.
 * Ngày được tính tương đối so với hôm nay để bản mẫu luôn “đang diễn ra”.
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  const TOPICS = [
    { title: 'Tổng quan đề TOEIC & bài chẩn đoán', parts: [1, 2, 3, 4, 5, 6, 7] },
    { title: 'Part 1 — Tranh tả người và vật', parts: [1] },
    { title: 'Part 5 — Từ loại: danh, động, tính, trạng', parts: [5] },
    { title: 'Part 2 — Câu hỏi Wh- và bẫy âm giống nhau', parts: [2] },
    { title: 'Part 5–6 — Thì động từ & câu bị động', parts: [5, 6] },
    { title: 'Part 3 — Hội thoại: đọc câu hỏi trước khi nghe', parts: [3] },
    { title: 'Part 7 — Đọc lướt và đọc tìm thông tin', parts: [7] },
    { title: 'Part 4 — Thông báo, quảng cáo, tin nhắn thoại', parts: [4] },
    { title: 'Part 5 — Giới từ và liên từ', parts: [5] },
    { title: 'Ôn tập giữa khoá + thi thử', parts: [1, 2, 3, 4, 5, 6, 7] },
    { title: 'Part 6 — Chọn câu phù hợp ngữ cảnh', parts: [6] },
  ];

  // Emoji và họ từ cho vài từ mẫu (trường của nội dung lớp, hiện ở mặt sau thẻ)
  const SAMPLE_MEDIA = {
    competitive: {
      emoji: '🏆',
      family: [{ word: 'compete', pos: 'v' }, { word: 'competition', pos: 'n' }, { word: 'competitor', pos: 'n' }, { word: 'competitive', pos: 'adj' }, { word: 'competitively', pos: 'adv' }],
    },
    invoice: { emoji: '🧾' },
    warehouse: { emoji: '📦' },
  };

  const WORDS = [
    [
      ['agenda', 'n', '/əˈdʒendə/', 'chương trình nghị sự, danh sách việc cần bàn', "Let's move on to the next item on the agenda.", 'on the agenda · set the agenda'],
      ['itinerary', 'n', '/aɪˈtɪnəreri/', 'lịch trình chuyến đi', 'The travel agent emailed me the final itinerary.', 'travel itinerary'],
      ['invoice', 'n', '/ˈɪnvɔɪs/', 'hoá đơn', 'Please send the invoice to the accounting department.', 'issue an invoice · pay an invoice'],
      ['reimburse', 'v', '/ˌriːɪmˈbɜːrs/', 'hoàn trả chi phí', 'The company will reimburse you for travel expenses.', 'reimburse sb for sth'],
    ],
    [
      ['stack', 'v', '/stæk/', 'xếp chồng lên nhau', 'Boxes have been stacked against the wall.', 'be stacked on · a stack of'],
      ['lean against', 'phr', '', 'dựa vào', 'A bicycle is leaning against the fence.', ''],
      ['pedestrian', 'n', '/pəˈdestriən/', 'người đi bộ', 'Some pedestrians are crossing the street.', 'pedestrian crossing'],
      ['scaffolding', 'n', '/ˈskæfəldɪŋ/', 'giàn giáo', 'Scaffolding has been set up around the building.', ''],
      ['unload', 'v', '/ʌnˈloʊd/', 'dỡ hàng xuống', 'A worker is unloading boxes from a truck.', 'unload a vehicle'],
    ],
    [
      ['competitive', 'adj', '/kəmˈpetətɪv/', 'cạnh tranh; có tính cạnh tranh', 'We offer highly competitive salaries.', 'competitive price · highly competitive'],
      ['considerable', 'adj', '/kənˈsɪdərəbl/', 'đáng kể', 'The project required a considerable amount of time.', 'a considerable amount of'],
      ['efficiently', 'adv', '/ɪˈfɪʃntli/', 'một cách hiệu quả', 'The new system processes orders more efficiently.', 'work efficiently'],
      ['consistently', 'adv', '/kənˈsɪstəntli/', 'một cách đều đặn, nhất quán', 'Sales have consistently increased this year.', ''],
    ],
    [
      ['postpone', 'v', '/poʊˈspoʊn/', 'hoãn lại', 'The meeting has been postponed until Friday.', 'postpone sth until'],
      ['supervisor', 'n', '/ˈsuːpərvaɪzər/', 'người giám sát, quản lý trực tiếp', 'You should ask your supervisor for approval.', ''],
      ['mandatory', 'adj', '/ˈmændətɔːri/', 'bắt buộc', 'Attendance at the safety training is mandatory.', 'mandatory for'],
    ],
    [
      ['implement', 'v', '/ˈɪmplɪment/', 'triển khai, thực hiện', 'The new policy will be implemented next month.', 'implement a plan'],
      ['renovation', 'n', '/ˌrenəˈveɪʃn/', 'sự cải tạo, sửa sang', 'The lobby is closed for renovation.', 'under renovation'],
      ['be scheduled to', 'phr', '', 'được lên lịch để', 'The shipment is scheduled to arrive on Monday.', ''],
    ],
    [
      ['inventory', 'n', '/ˈɪnvəntɔːri/', 'hàng tồn kho; việc kiểm kê', 'We need to check the inventory before we order more.', 'take inventory'],
      ['shipment', 'n', '/ˈʃɪpmənt/', 'lô hàng', 'The shipment was delayed due to bad weather.', ''],
      ['out of stock', 'phr', '', 'hết hàng', 'That model is currently out of stock.', ''],
      ['warehouse', 'n', '/ˈwerhaʊs/', 'nhà kho', 'Extra chairs are kept in the warehouse.', ''],
    ],
    [
      ['applicant', 'n', '/ˈæplɪkənt/', 'người nộp đơn, ứng viên', 'All applicants must submit a résumé by May 3.', 'job applicant'],
      ['eligible', 'adj', '/ˈelɪdʒəbl/', 'đủ điều kiện', 'Full-time employees are eligible for the bonus.', 'be eligible for · eligible to do'],
      ['qualification', 'n', '/ˌkwɑːlɪfɪˈkeɪʃn/', 'bằng cấp, trình độ chuyên môn', 'She has the right qualifications for the position.', ''],
      ['in accordance with', 'phr', '', 'theo đúng, phù hợp với', 'Refunds are issued in accordance with company policy.', ''],
    ],
    [
      ['complimentary', 'adj', '/ˌkɑːmplɪˈmentri/', 'miễn phí (tặng kèm)', 'Guests will receive a complimentary breakfast.', 'complimentary ticket'],
      ['venue', 'n', '/ˈvenjuː/', 'địa điểm tổ chức', 'The venue can hold up to 300 people.', ''],
      ['attendee', 'n', '/əˌtenˈdiː/', 'người tham dự', 'Each attendee will get a name badge.', ''],
      ['regarding', 'prep', '/rɪˈɡɑːrdɪŋ/', 'về, liên quan đến', "I'm calling regarding your recent order.", ''],
      ['extension', 'n', '/ɪkˈstenʃn/', 'số máy lẻ; sự gia hạn', 'Please call me at extension 204.', 'deadline extension'],
    ],
  ];

  /** Câu hỏi Part 5 tự soạn (không sao chép đề ETS) — minh hoạ tính năng làm bài, và phiên học đầu (js/domain/first-session.js). */
  const QUIZ = [
    { id: 'q1', no: 101, prompt: 'The quarterly report must be submitted ___ Friday at 5 p.m.', options: ['by', 'until', 'within', 'since'], answer: 'A', errorType: 'grammar',
      explain: '**by + mốc thời gian** = hạn chót, không muộn hơn mốc đó. *until* diễn tả hành động kéo dài liên tục đến mốc (vd. *The office is open until 6 p.m.*).' },
    { id: 'q2', no: 102, prompt: 'Ms. Tran has worked at the Hanoi branch ___ 2019.', options: ['for', 'since', 'during', 'from'], answer: 'B', errorType: 'grammar',
      explain: '**since + mốc thời điểm**, dùng với thì hoàn thành (*has worked*). *for* đi với khoảng thời gian (*for five years*).' },
    { id: 'q3', no: 103, prompt: '___ the heavy rain, the outdoor product launch went ahead as planned.', options: ['Although', 'Despite', 'Because', 'However'], answer: 'B', errorType: 'grammar',
      explain: 'Sau chỗ trống là **cụm danh từ** (*the heavy rain*) → cần giới từ **Despite**. *Although* là liên từ, phải theo sau bởi mệnh đề có chủ ngữ + động từ.' },
    { id: 'q4', no: 104, prompt: 'The new printer is fast, ___ it uses more ink than the old model.', options: ['but', 'so', 'or', 'because'], answer: 'A', errorType: 'grammar',
      explain: 'Hai vế trái ngược nhau (nhanh ↔ tốn mực) → **but**.' },
    { id: 'q5', no: 105, prompt: 'Please keep your receipt ___ you need to return the item.', options: ['unless', 'in case', 'so that', 'even though'], answer: 'B', errorType: 'vocab',
      explain: '**in case** = phòng khi. *unless* = trừ khi (mang nghĩa phủ định) nên không hợp nghĩa câu.' },
    { id: 'q6', no: 106, prompt: 'The conference room is located ___ the second floor, next to the elevators.', options: ['in', 'at', 'on', 'by'], answer: 'C', errorType: 'grammar',
      explain: 'Tầng của toà nhà dùng **on**: *on the second floor*.' },
    { id: 'q7', no: 107, prompt: 'Applicants will be contacted ___ their documents have been reviewed.', options: ['as soon as', 'as long as', 'as well as', 'so as to'], answer: 'A', errorType: 'grammar',
      explain: '**as soon as + mệnh đề** = ngay khi. *as well as* nối hai danh từ/cụm từ; *so as to* + động từ nguyên mẫu.' },
    { id: 'q8', no: 108, prompt: 'All employees, ___ part-time staff, must attend the safety training.', options: ['including', 'included', 'include', 'inclusion'], answer: 'A', errorType: 'grammar',
      explain: '**including** là giới từ (= bao gồm), đứng trước cụm danh từ để bổ sung thông tin.' },
  ];

  function classDates(today, days, back, ahead) {
    const out = [];
    for (let i = -back; i <= ahead; i++) {
      const d = U.addDays(today, i);
      if (days.includes(U.dow(d))) out.push(d);
    }
    return out;
  }

  function simulate(state, card, today, pattern) {
    let d = card.date;
    let step = 0;
    const alg = TA.srs.algorithms.sm2;
    while (d < today || (step === 0 && d <= today && d !== today)) {
      const grade = pattern[step % pattern.length];
      const wasNew = card.srs.reps === 0 && !card.srs.last;
      const prev = card.srs.interval;
      card.srs = alg.schedule(card.srs, grade, d);
      const dayRec = state.daily[d] || (state.daily[d] = { rv: 0, ag: 0, nw: 0, sec: 0, s: 1 });
      dayRec.rv += 1;
      if (grade === 1) dayRec.ag += 1;
      if (wasNew) dayRec.nw += 1;
      dayRec.sec += 7 + (step % 3) * 3;
      state.reviewLog.push({ t: U.parseISO(d).getTime() + 20 * 3600000 + step * 1000, c: card.id, g: grade, i: card.srs.interval, p: prev, r: 0 });
      d = card.srs.due;
      step += 1;
      if (step > 12) break;
    }
  }

  function build(today = U.todayISO()) {
    const state = TA.store.defaults();
    const classDays = [1, 3, 5];
    // 8 buổi đã học gần nhất + 3 buổi sắp tới
    const all = classDates(today, classDays, 35, 14);
    const dates = [...all.filter((d) => d < today).slice(-8), ...all.filter((d) => d >= today).slice(0, TOPICS.length - 8)];
    Object.assign(state.settings, {
      targetScore: 750,
      baselineScore: 485,
      examDate: U.addDays(today, 79),
      classDays,
      classTime: '19:00',
      onboarded: true,
    });

    const sessions = dates.map((date, i) => {
      const done = date < today;
      const s = TA.sessions.create(state, {
        date, time: '19:00', title: TOPICS[i].title, parts: TOPICS[i].parts,
        status: done ? 'done' : 'planned', sample: true,
      });
      return s;
    });

    // Nội dung mẫu cho vài buổi
    const S = (i) => sessions[i];
    if (S(2)) {
      Object.assign(S(2), {
        goal: 'Nhận diện đúng từ loại cần điền dựa vào vị trí trong câu, làm Part 5 dạng từ loại dưới 20 giây/câu.',
        lesson: {
          content: [
            '## Vị trí quyết định từ loại',
            '',
            '| Vị trí | Cần | Ví dụ |',
            '| --- | --- | --- |',
            '| Sau mạo từ / tính từ sở hữu | Danh từ | *the **competition*** |',
            '| Trước danh từ | Tính từ | *a **considerable** amount* |',
            '| Giữa be và V3 | Trạng từ | *will be **fully** implemented* |',
            '| Sau động từ nối (be, seem, become) | Tính từ | *prices are **competitive*** |',
            '',
            '## Hậu tố thường gặp',
            '- Danh từ: **-tion, -ment, -ness, -ity, -ance**',
            '- Tính từ: **-ive, -able, -ful, -ous, -al**',
            '- Trạng từ: thường **-ly** (cẩn thận: *friendly, costly* là tính từ)',
            '',
            '> Mẹo của cô: đọc 2 từ trước và 2 từ sau chỗ trống trước khi nhìn đáp án.',
          ].join('\n'),
          resources: [{ label: 'Bảng hậu tố từ loại (tự tổng hợp)', url: 'tai-lieu/hau-to-tu-loai.pdf' }],
        },
        notes: {
          cues: 'Giữa be và V3 cần gì?\nSau "highly" + be cần gì?\n3 hậu tố danh từ?\nTính từ có đuôi -ly?',
          main: 'Trạng từ chen giữa be + V3 (bị động) hoặc have + V3.\nhighly/very + ADJ → be highly competitive.\nDanh từ: -tion, -ment, -ness.\n-ly nhưng là tính từ: friendly, costly, timely, lively.',
          summary: 'Nhìn vị trí trước, nghĩa sau. Hầu hết câu từ loại giải được trong 10–15 giây nếu nhận ra khung câu.',
        },
        reflection: {
          learned: 'Vị trí giữa be và V3 luôn cần trạng từ.',
          unclear: 'Còn nhầm khi nào dùng danh từ chỉ người (applicant) và chỉ vật (application).',
          next: 'Làm thêm 20 câu từ loại có danh từ người/vật.',
          confidence: 3,
        },
        recalls: [U.addDays(S(2).date, 1)],
      });
    }
    if (S(0)) {
      Object.assign(S(0), {
        goal: 'Hiểu cấu trúc 7 Part và biết điểm xuất phát của mình.',
        lesson: {
          content: '## Cấu trúc đề\n- **Listening** (~45 phút, 100 câu): Part 1–4\n- **Reading** (75 phút, 100 câu): Part 5–7\n- Mỗi phần 5–495 điểm, tổng 10–990.\n\n## Kế hoạch khoá\n1. Tuần 1–2: nền tảng Part 1, 2, 5\n2. Tuần 3–4: Part 3, 4, 6, 7\n3. Tuần 5+: luyện đề, sửa lỗi',
          resources: [],
        },
        notes: { cues: 'Part nào nhiều câu nhất?\nReading bao nhiêu phút?', main: 'Part 7 có 54 câu — nhiều nhất.\nReading 75 phút cho 100 câu → Part 5 nên dưới 10 phút.', summary: 'Điểm yếu ban đầu: Reading (220). Cần tăng tốc Part 5 để dành thời gian cho Part 7.' },
        reflection: { learned: 'Thời gian là vấn đề lớn nhất ở Reading.', unclear: '', next: 'Bấm giờ khi làm bài tập Part 5.', confidence: 3 },
        recalls: [U.addDays(S(0).date, 1), U.addDays(S(0).date, 4)],
      });
    }
    if (S(3)) {
      Object.assign(S(3), {
        goal: 'Không bị lừa bởi đáp án có từ phát âm giống câu hỏi.',
        notes: { cues: 'Câu hỏi Wh- có trả lời Yes/No được không?\nĐáp án lặp âm của câu hỏi thì sao?', main: 'Wh- → không chọn Yes/No.\nĐáp án lặp lại từ/âm giống câu hỏi thường là bẫy (copy → copier, meeting → meat).', summary: 'Nghe từ để hỏi đầu câu là quan trọng nhất.' },
        reflection: { learned: 'Loại được đáp án Yes/No cho câu Wh-.', unclear: 'Câu hỏi gián tiếp (Do you know when…?) vẫn khó.', next: 'Luyện 20 câu hỏi gián tiếp.', confidence: 4 },
      });
    }
    if (S(5)) {
      Object.assign(S(5), {
        goal: 'Đọc trước 3 câu hỏi trong lúc nghe hướng dẫn.',
        notes: { cues: 'Làm gì trong thời gian đọc hướng dẫn?\nCâu hỏi "next" thường ở đâu?', main: 'Dùng ~30 giây hướng dẫn để đọc trước câu hỏi của đoạn 1.\nCâu hỏi "What will the man do next?" → nghe cuối đoạn.', summary: '' },
        reflection: { learned: 'Đọc trước câu hỏi giúp biết cần nghe gì.', unclear: 'Giọng Anh–Úc còn khó nghe.', next: 'Nghe lại đoạn 7–9 và chép chính tả.', confidence: 3 },
      });
    }
    if (S(6)) {
      Object.assign(S(6), {
        goal: 'Làm 1 bài đọc đơn trong tối đa 5 phút.',
        notes: { cues: 'Câu hỏi NOT true xử lý thế nào?', main: 'Đối chiếu từng đáp án với bài, loại 3 đáp án có trong bài.\nĐọc câu hỏi trước, gạch từ khoá, rồi mới quét bài.', summary: '' },
      });
    }
    if (S(7)) {
      Object.assign(S(7), {
        goal: 'Nhận diện 3 dạng bài nói: thông báo, quảng cáo, tin nhắn thoại.',
        notes: { cues: 'Tin nhắn thoại thường có mấy phần?', main: 'Người gọi – lý do gọi – yêu cầu (gọi lại / email).\nQuảng cáo: sản phẩm – ưu đãi – cách nhận ưu đãi.', summary: '' },
      });
    }

    // Từ vựng + mô phỏng lịch ôn
    const patterns = [[3, 3, 3], [3, 2, 3, 3], [3, 3, 1, 3], [3, 3, 4], [2, 3, 3]];
    let k = 0;
    WORDS.forEach((group, gi) => {
      const s = sessions[gi];
      if (!s || s.date >= today) return;
      group.forEach(([word, pos, ipa, meaning, example, collocations], wi) => {
        const card = TA.vocab.add(state, { word, pos, ipa, meaning, example, collocations, date: s.date, sessionId: s.id });
        card.sample = true;
        if (SAMPLE_MEDIA[word]) TA.vocab.applyMedia(card, TA.vocab.contentMedia(SAMPLE_MEDIA[word]));
        const isLatest = gi === WORDS.length - 1 || !sessions[gi + 1] || sessions[gi + 1].date >= today;
        if (isLatest && wi >= 3) { k++; return; } // vài từ mới chưa học
        simulate(state, card, today, patterns[k % patterns.length]);
        k++;
      });
    });

    // Thẻ mẫu có trạng thái nhớ FSRS (phát lại nhật ký vừa mô phỏng), như dữ liệu thật sau khi nâng lên bản 3
    if (TA.fsrs) TA.fsrs.convertAll(state);

    // Bài tập & lỗi sai
    const M = TA.exercises.newMistake;
    const ex = (i, data) => {
      const s = sessions[i];
      if (!s) return null;
      const e = TA.exercises.add(state, { date: s.date, sessionId: s.id, ...data });
      e.sample = true;
      return e;
    };
    ex(0, { title: 'Bài chẩn đoán đầu vào', kind: 'mock', scope: 'full', listening: 265, reading: 220, minutes: 120, status: 'done' });
    ex(1, {
      title: 'Part 1 — 3 bộ đề (18 câu)', kind: 'homework', scope: '1', total: 18, correct: 14, predicted: 90, minutes: 12, status: 'done',
      mistakes: [
        M({ q: 'Câu 4 — tranh công nhân trên đường', errorType: 'listening', chosen: "(B) He's walking along the road.", answer: "(C) He's working on the road.", why: 'Nghe nhầm walking / working. Chú ý âm /r/ trong working.' }),
        M({ q: 'Câu 11 — tranh chỉ có đồ vật', errorType: 'trap', chosen: '(A) Chairs are being arranged.', answer: '(D) Chairs have been arranged in rows.', why: 'Không có người trong tranh → loại "is being + V3" (hành động đang diễn ra). Chọn "have been + V3" (trạng thái).', confident: true }),
      ],
    });
    ex(2, {
      title: 'Part 5 — 40 câu từ loại', kind: 'homework', scope: '5', total: 40, correct: 26, predicted: 85, minutes: 25, status: 'done',
      mistakes: [
        M({ q: 'The new policy will be ___ implemented next month.', errorType: 'grammar', chosen: 'full', answer: 'fully', why: 'Giữa be và V3 cần trạng từ bổ nghĩa cho động từ.', confident: true }),
        M({ q: 'Our prices are highly ___.', errorType: 'grammar', chosen: 'competition', answer: 'competitive', why: 'be + highly + TÍNH TỪ.' }),
        M({ q: 'The project required a ___ amount of time.', errorType: 'vocab', chosen: 'considerably', answer: 'considerable', why: 'Tính từ đứng trước danh từ "amount".', fixed: true }),
        M({ q: 'All ___ must submit a résumé.', errorType: 'vocab', chosen: 'applications', answer: 'applicants', why: '"submit a résumé" là việc của người → applicant (người), application (đơn).', confident: true }),
      ],
    });
    ex(3, {
      title: 'Part 2 — 25 câu', kind: 'homework', scope: '2', total: 25, correct: 16, predicted: 75, minutes: 10, status: 'done',
      mistakes: [
        M({ q: 'When is the report due?', errorType: 'trap', chosen: "(A) Yes, it's due.", answer: '(B) By Friday afternoon.', why: 'Câu hỏi Wh- không trả lời bằng Yes/No.', confident: true }),
        M({ q: "Why don't we take a short break?", errorType: 'trap', chosen: '(C) Because it was broken.', answer: '(A) Sounds good to me.', why: '"Why don\'t we…?" là lời đề nghị, không hỏi lý do. "break/broken" là bẫy âm giống.' }),
      ],
    });
    ex(4, { title: 'Part 5–6 — Thì & bị động (30 câu)', kind: 'homework', scope: '5', total: 30, correct: 22, predicted: 80, minutes: 18, status: 'done' });
    ex(5, {
      title: 'Part 3 — 13 đoạn hội thoại (39 câu)', kind: 'class', scope: '3', total: 39, correct: 24, predicted: 70, minutes: 20, status: 'done',
      mistakes: [
        M({ q: 'Câu 52 — What will the man probably do next?', errorType: 'listening', chosen: 'Send an e-mail', answer: 'Call the supplier', why: 'Đáp án nằm ở câu cuối của người nam. Cần giữ tập trung đến hết đoạn.' }),
      ],
    });
    ex(6, {
      title: 'Part 7 — 5 bài đọc đơn (20 câu)', kind: 'homework', scope: '7', total: 20, correct: 13, predicted: 75, minutes: 24, status: 'done',
      mistakes: [
        M({ q: 'Câu 168 — What is NOT mentioned about the event?', errorType: 'reading', chosen: '(B)', answer: '(D)', why: 'Câu hỏi NOT: đánh dấu 3 đáp án có trong bài, còn lại là đáp án.' }),
        M({ q: 'Câu 175 — đoán vì hết giờ', errorType: 'time', answer: '(A)', why: 'Mất 9 phút cho bài đầu tiên. Giới hạn 5 phút/bài đơn.' }),
      ],
    });
    ex(6, { title: 'Đề thi thử số 2', kind: 'mock', scope: 'full', listening: 310, reading: 250, minutes: 120, predicted: null, status: 'done' });
    const next = sessions.find((s) => s.date >= today);
    ex(7, { title: 'Part 4 — 10 bài nói (30 câu)', kind: 'homework', scope: '4', total: 30, status: 'todo', dueDate: next ? next.date : U.addDays(today, 1) });
    const quiz = ex(7, { title: 'Part 5 — Giới từ & liên từ (8 câu, làm trong ứng dụng)', kind: 'self', scope: '5', total: QUIZ.length, status: 'todo', dueDate: U.addDays(today, 3) });
    if (quiz) {
      quiz.instructions = 'Chọn đáp án đúng. Trước khi xem đáp án, bật **Mình chắc chắn** nếu bạn thật sự chắc.';
      quiz.questions = QUIZ;
    }
    if (TA.sampleExam) TA.sampleExam.add(state, { sample: true, date: today });

    return state;
  }

  // Cài đặt mà bản mẫu điền vào (chỉ khi người học chưa tự đặt)
  const SAMPLE_SETTINGS = ['targetScore', 'baselineScore', 'examDate', 'classDays', 'classTime'];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function load() {
    const data = build();
    // Giữ hồ sơ người học: chỉ điền giá trị mẫu vào ô còn mặc định, và ghi lại để gỡ khi xoá mẫu
    const prev = (TA.store.get() || {}).settings || TA.store.defaultSettings();
    const def = TA.store.defaultSettings();
    const old = prev.sampleSettings || {}; // lần tải mẫu trước, nếu chưa xoá
    const applied = {};
    for (const k of SAMPLE_SETTINGS) {
      const untouched = same(prev[k], def[k]) || (k in old && same(prev[k], old[k]));
      if (untouched && !same(data.settings[k], def[k])) applied[k] = data.settings[k];
    }
    data.settings = { ...prev, ...applied, sampleSettings: applied };
    // Giữ nội dung lớp (content/) khi chuyển sang dữ liệu mẫu
    if (TA.content && TA.content.available()) TA.content.sync(data, window.TA_CONTENT, { force: true });
    TA.store.replace(data);
  }

  /** Xoá mọi bản ghi mẫu, giữ nguyên dữ liệu người dùng. */
  function removeSample(state) {
    const sampleCards = new Set(state.vocab.filter((v) => v.sample).map((v) => v.id));
    // Buổi mẫu đã gắn nội dung lớp (dữ liệu cũ) được giữ lại, chỉ bỏ cờ mẫu:
    // không xoá ghi chú/tự đánh giá vì có thể do người học viết
    state.sessions.forEach((s) => { if (s.sample && s.contentId) delete s.sample; });
    // Xoá qua sessions.remove để từ/bài của người học gắn với buổi mẫu được bỏ liên kết
    state.sessions.filter((s) => s.sample).forEach((s) => TA.sessions.remove(state, s.id));
    state.vocab = state.vocab.filter((v) => !v.sample);
    state.exercises = state.exercises.filter((e) => !e.sample);
    state.notes = (state.notes || []).filter((n) => !n.sample);
    state.reviewLog = state.reviewLog.filter((r) => !sampleCards.has(r.c));
    for (const [d, v] of Object.entries(state.daily)) if (v.s) delete state.daily[d];
    // Gỡ cài đặt mẫu mà người học chưa sửa lại
    const applied = (state.settings && state.settings.sampleSettings) || {};
    const def = TA.store.defaultSettings();
    for (const [k, v] of Object.entries(applied)) if (same(state.settings[k], v)) state.settings[k] = def[k];
    if (state.settings) delete state.settings.sampleSettings;
    // Thêm lại thẻ lớp từng bị thẻ mẫu chiếm (dữ liệu cũ); không có nội dung thì để lần mở sau
    if (TA.content && TA.content.available()) TA.content.sync(state, window.TA_CONTENT, { force: true });
    else if (state.contentSync) state.contentSync.hash = null;
  }

  const hasSample = (state) => state.sessions.some((s) => s.sample) || state.vocab.some((v) => v.sample)
    || state.exercises.some((e) => e.sample) || (state.notes || []).some((n) => n.sample)
    || Object.keys((state.settings || {}).sampleSettings || {}).length > 0;

  TA.seed = { QUIZ, build, load, removeSample, hasSample };
})(window.TA);
