/**
 * Phiên học đầu cho người mới (#/bat-dau, js/features/first-session.js): 8 câu Part 5 tự soạn (TA.seed.QUIZ), rồi 5 từ lấy từ chính
 * các câu đó. Không cần mạng, tài liệu hay AI.
 *  - Bài là một bài tập thường (`firstSession: true`): phòng làm bài lưu lượt dở, chấm, ghi sổ lỗi sai như mọi bài khác.
 *  - Bước đang ở suy từ dữ liệu (stage), không lưu riêng: thoát lúc nào, mở lại cũng đúng chỗ.
 *  - kind 'self' nên không vào điểm thi thử, điểm ước tính.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const TITLE = 'Làm quen với Nhịp: 8 câu Part 5';
  const TAG = 'làm quen';

  /** Từ trong 8 câu, không phải lựa chọn của câu nào. Ví dụ là câu đã điền đáp án: chỉ thêm sau khi làm bài. */
  const WORDS = [
    { word: 'submit', pos: 'v', ipa: '/səbˈmɪt/', meaning: 'nộp, gửi (báo cáo, hồ sơ)', example: 'The quarterly report must be submitted by Friday at 5 p.m.' },
    { word: 'branch', pos: 'n', ipa: '/bræntʃ/', meaning: 'chi nhánh', example: 'Ms. Tran has worked at the Hanoi branch since 2019.' },
    { word: 'receipt', pos: 'n', ipa: '/rɪˈsiːt/', meaning: 'biên lai, hoá đơn mua hàng', example: 'Please keep your receipt in case you need to return the item.' },
    { word: 'applicant', pos: 'n', ipa: '/ˈæplɪkənt/', meaning: 'người nộp đơn, ứng viên', example: 'Applicants will be contacted as soon as their documents have been reviewed.' },
    { word: 'attend', pos: 'v', ipa: '/əˈtend/', meaning: 'tham dự', example: 'All employees, including part-time staff, must attend the safety training.' },
  ];

  const find = (state) => state.exercises.find((e) => e.firstSession === true) || null;
  const tried = (ex) => !!ex && (ex.attempts || []).some((a) => !a.retry);
  /** Các từ chưa có trong sổ (người học có thể đã tự thêm một từ trùng). */
  const missingWords = (state) => WORDS.filter((w) => !TA.vocab.findDuplicate(state, w.word, null, w.pos));

  /** 'chua' (chưa bắt đầu) | 'lam' (đang làm 8 câu) | 'tu' (chờ học 5 từ) | 'xong'. */
  function stage(state) {
    const ex = find(state);
    if (!ex) return 'chua';
    if (!tried(ex)) return 'lam';
    return ex.firstWords ? 'xong' : 'tu';
  }

  /** Tạo bài 8 câu (đã có thì dùng lại). */
  function start(state) {
    const old = find(state);
    if (old) return old;
    const ex = TA.exercises.add(state, { title: TITLE, kind: 'self', scope: '5', total: TA.seed.QUIZ.length });
    ex.firstSession = true;
    ex.questions = JSON.parse(JSON.stringify(TA.seed.QUIZ));
    return ex;
  }

  /** Thêm các từ còn thiếu vào sổ; từ đã có giữ nguyên lịch ôn. Trả số từ vừa thêm. */
  function addWords(state) {
    const ex = find(state);
    const list = missingWords(state);
    for (const w of list) TA.vocab.add(state, { ...w, tags: [TAG], date: U.todayISO() });
    if (ex) TA.exercises.update(state, ex.id, { firstWords: true });
    state.settings.onboarded = true;
    return list.length;
  }

  /** Các dạng lỗi của lần làm đầu: [{ label, n }], nhiều trước. */
  function wrongTypes(ex) {
    const a = (ex.attempts || []).find((x) => !x.retry);
    const n = new Map();
    for (const [id, r] of Object.entries((a && a.answers) || {})) {
      const q = r.correct === false && TA.exercises.qById(ex, id);
      if (q) n.set(q.errorType, (n.get(q.errorType) || 0) + 1);
    }
    return [...n].map(([id, count]) => ({ label: (TA.toeic.errorType(id) || {}).label || id, n: count })).sort((x, y) => y.n - x.n);
  }

  TA.firstSession = { TITLE, WORDS, find, stage, start, addWords, missingWords, wrongTypes };
})(window.TA);
