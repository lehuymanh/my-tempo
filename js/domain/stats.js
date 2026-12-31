/**
 * Thống kê & phản hồi. Nguyên tắc: phản hồi cụ thể, trả lời 3 câu hỏi
 * “Mình đang hướng tới đâu? Đang tiến thế nào? Tiếp theo làm gì?” (Hattie & Timperley, 2007).
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  /** Đề tự nộp khi hết giờ mà chưa trả lời câu nào: không tính là buổi học. */
  function leftBlank(ex) {
    const a = (ex.attempts || []).at(-1);
    return !!(a && a.exam && a.exam.auto) && !Object.values(a.answers || {}).some((x) => x && x.chosen >= 0);
  }

  /**
   * Số hoạt động theo ngày: lượt ôn + từ mới thêm + bài tập xong + buổi học đã học + ghi chép + chép chính tả.
   * swDays: các ngày 'YYYY-MM-DD' có làm bài Nói & Viết (TA.sw.activityDays(); kể cả bài luyện lẻ), mỗi ngày +1.
   * Bỏ trống thì số liệu như cũ (mở bằng file:// hoặc bộ máy Nói & Viết chưa chạy).
   */
  function activityByDay(state, swDays) {
    const out = {};
    const inc = (d, n = 1) => { if (d) out[d] = (out[d] || 0) + n; };
    if (Array.isArray(swDays)) for (const d of new Set(swDays)) if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) inc(d, 1);
    for (const [d, v] of Object.entries(state.daily || {})) inc(d, v.rv || 0);
    for (const v of state.vocab) inc(v.date);
    for (const e of state.exercises) if (e.status === 'done' && !leftBlank(e)) inc(TA.exercises.doneDay(e), 3); // ngày làm xong, không phải ngày giao
    for (const s of TA.sessions.studied(state)) inc(s.date, 5); // trừ buổi chỉ để cất gói đề
    for (const d of state.dictations || []) {
      for (const p of Object.values((d && d.progress) || {})) {
        if (!p || !(p.tries > 0) || typeof p.lastAt !== 'string') continue;
        const dt = new Date(p.lastAt);
        if (!Number.isNaN(dt.getTime())) inc(U.toISO(dt), 1);
      }
    }
    for (const n of state.notes || []) if (n && n.date) inc(n.date, n.kind === 'journal' ? 3 : 2);
    return out;
  }

  /** Chuỗi ngày học liên tục (tính đến hôm nay, hoặc hôm qua nếu hôm nay chưa học). */
  function streak(state, today = U.todayISO(), swDays) {
    const act = activityByDay(state, swDays);
    let d = act[today] ? today : U.addDays(today, -1);
    let n = 0;
    while (act[d]) { n += 1; d = U.addDays(d, -1); }
    return n;
  }

  function activeDays(state, days = 30, today = U.todayISO(), swDays) {
    const act = activityByDay(state, swDays);
    let n = 0;
    for (let i = 0; i < days; i++) if (act[U.addDays(today, -i)]) n += 1;
    return n;
  }

  /**
   * Ba số tóm tắt cạnh bản đồ ngày học: { active, longest: { n, from, to } | null, best: { date, n } | null }.
   * active (số ngày có học) và best (ngày nhiều hoạt động nhất) nằm trong đúng `weeks` tuần đang vẽ, để người học
   * tìm thấy trên bản đồ. longest tính trên mọi ngày đã ghi: chuỗi đang giữ có thể dài hơn khung, mà "chuỗi dài nhất"
   * thì không được nhỏ hơn "ngày liên tục" ở đầu trang. Bằng nhau thì lấy lần gần nhất. Ngày không có thật (2026-11-31 do gõ nhầm, tệp nhập sửa tay) bỏ qua: bản đồ và
   * streak() không bao giờ tra tới nó.
   */
  function rhythm(state, { weeks = 17, today = U.todayISO(), swDays } = {}) {
    const act = activityByDay(state, swDays);
    const start = U.addDays(U.startOfWeek(today), -(weeks - 1) * 7);   // cùng cột đầu với TA.viz.heatmap
    const days = Object.keys(act).filter((d) => act[d] > 0 && d <= today && U.isISODate(d) && U.addDays(d, 0) === d).sort();
    let active = 0, best = null, longest = null, from = null, n = 0, prev = null;
    for (const d of days) {
      if (d >= start) {
        active += 1;
        if (!best || act[d] >= best.n) best = { date: d, n: act[d] };
      }
      if (prev && U.addDays(prev, 1) === d) n += 1;
      else { from = d; n = 1; }
      if (!longest || n >= longest.n) longest = { n, from, to: d };
      prev = d;
    }
    return { weeks, today, active, longest, best };
  }

  /** Tiến độ tuần này (Thứ Hai → Chủ Nhật) so với mục tiêu. */
  function week(state, today = U.todayISO()) {
    const start = U.startOfWeek(today);
    const end = U.addDays(start, 6);
    const inWeek = (d) => d >= start && d <= end;
    let reviews = 0, seconds = 0;
    for (const [d, v] of Object.entries(state.daily || {})) if (inWeek(d)) { reviews += v.rv || 0; seconds += v.sec || 0; }
    const newWords = state.vocab.filter((v) => inWeek(v.date)).length;
    const exercises = state.exercises.filter((e) => e.status === 'done' && inWeek(TA.exercises.doneDay(e))).length;
    const g = state.settings.weeklyGoals;
    return {
      start, end, seconds,
      items: [
        { id: 'reviews', label: 'Lượt ôn thẻ', value: reviews, goal: g.reviews },
        { id: 'newWords', label: 'Từ mới', value: newWords, goal: g.newWords },
        { id: 'exercises', label: 'Bài tập hoàn thành', value: exercises, goal: g.exercises },
      ],
    };
  }

  /** Đề thi thử có điểm đang hiện: bỏ điểm do lần Luyện vài Part hay làm từng câu bỏ dở ghi (TA.exam.mocks), exam.js nạp sau nên chọn lúc gọi. */
  const mocksOf = (state) => (TA.exam && TA.exam.mocks ? TA.exam.mocks(state) : TA.exercises.mocks(state));

  function latestScore(state) {
    const m = mocksOf(state);
    const last = m[m.length - 1];
    if (last) return { value: TA.exercises.mockTotal(last), date: TA.exercises.mockTime(last).day, ex: last };
    if (state.settings.baselineScore) return { value: state.settings.baselineScore, date: null };
    return null;
  }

  function examCountdown(state, today = U.todayISO()) {
    const d = state.settings.examDate;
    if (!U.isISODate(d)) return null;
    return { days: U.diffDays(today, d), date: d };
  }

  /** Gợi ý tập trung — phản hồi dạng “tiếp theo làm gì”. */
  function focus(state, today = U.todayISO()) {
    const tips = [];
    const q = TA.srs.buildQueue(state, { today });
    // Cùng số với nút Ôn tập; còn dồn lại thì nói cả số dồn
    if (q.due.length) tips.push({ icon: 'repeat', tone: 'accent', text: `${q.due.length} thẻ từ vựng cần ôn hôm nay${q.totalDue > q.due.length ? ` (đang dồn ${q.totalDue} thẻ)` : ''}`, href: '#/review', cta: 'Ôn ngay' });

    const parts = TA.exercises.partStats(state, { today }).filter((p) => p.total >= 10 && p.pct != null);
    if (parts.length) {
      const weakest = U.sortBy(parts, (p) => p.pct)[0];
      const mistakes = TA.exercises.allMistakes(state).filter((m) => m.scope === String(weakest.part.id));
      const byType = U.groupBy(mistakes, (m) => m.errorType);
      const top = [...byType.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      const why = top ? `, lỗi hay gặp: ${TA.toeic.errorType(top[0])?.label.toLowerCase()} (${top[1].length})` : '';
      tips.push({
        icon: 'target', tone: 'warn',
        text: `Part ${weakest.part.id} đang thấp nhất: ${weakest.correct}/${weakest.total} câu đúng (${U.fmtPct(weakest.pct)})${why}`,
        href: `#/mistakes?scope=${weakest.part.id}`, cta: 'Xem lỗi',
      });
    }

    const pend = TA.exercises.pending(state, today);
    const overdue = pend.filter((e) => e.overdue);
    if (overdue.length) tips.push({ icon: 'clipboard', tone: 'danger', text: `${overdue.length} bài tập đã quá hạn`, href: '#/practice?status=todo', cta: 'Mở' });
    else if (pend.length) tips.push({ icon: 'clipboard', tone: '', text: `${pend.length} bài tập chưa làm${pend[0].dueDate ? ` — gần nhất hạn ${U.relativeDay(pend[0].dueDate, today).toLowerCase()}` : ''}`, href: '#/practice?status=todo', cta: 'Mở' });

    const unfixed = TA.exercises.allMistakes(state).filter((m) => m.confident && !m.fixed);
    if (unfixed.length) tips.push({ icon: 'flag', tone: 'warn', text: `${unfixed.length} lỗi “rất chắc mà vẫn sai” chưa làm lại`, href: '#/mistakes?confident=1', cta: 'Sửa' });

    const recall = TA.sessions.recallDue(state, today);
    if (recall.length) tips.push({ icon: 'brain', tone: 'accent', text: `Tự kiểm tra ghi chú: ${TA.sessions.label(state, recall[0].session)}${recall.length > 1 ? ` và ${recall.length - 1} buổi khác` : ''}`, href: `#/session/${recall[0].session.id}?tab=notes&quiz=1`, cta: 'Kiểm tra' });

    // Chờ duyệt: chỗ trợ lý chưa chắc khi soạn bài (session.flags do nội dung lớp sở hữu)
    const flagged = state.sessions.filter((s) => (s.flags || []).length);
    if (flagged.length) {
      const n = flagged.reduce((k, s) => k + s.flags.length, 0);
      tips.push({ icon: 'flag', tone: 'warn', text: `${n} chỗ trợ lý chưa chắc cần bạn đối chiếu: ${TA.sessions.label(state, flagged[0])}${flagged.length > 1 ? ` và ${flagged.length - 1} buổi khác` : ''}`, href: `#/session/${flagged[0].id}`, cta: 'Duyệt' });
    }

    const noReflect = TA.sessions.studied(state, { from: U.addDays(today, -7) }).filter((s) => !((s.reflection?.learned || '') + (s.reflection?.next || '')).trim());
    if (noReflect.length) tips.push({ icon: 'message', tone: '', text: `${noReflect.length} buổi gần đây chưa tự đánh giá`, href: `#/session/${noReflect[0].id}?tab=reflection`, cta: 'Viết' });

    return tips;
  }

  /** Số từ tích luỹ theo ngày (để vẽ đường tăng trưởng). */
  function vocabGrowth(state, days = 60, today = U.todayISO()) {
    const byDay = U.groupBy(state.vocab, (v) => v.date);
    const start = U.addDays(today, -(days - 1));
    let total = state.vocab.filter((v) => v.date < start).length;
    const out = [];
    for (let i = 0; i < days; i++) {
      const d = U.addDays(start, i);
      total += (byDay.get(d) || []).length;
      out.push({ date: d, total });
    }
    return out;
  }

  /**
   * Phút học ước lượng từ từ mới thêm trong một ngày: ~0,5 phút mỗi từ, tối đa 30 từ (15 phút). Nhập cả gói
   * hay tệp CSV hàng trăm từ chỉ mất vài giây, không phải hàng trăm phút học.
   */
  const WORDS_TIMED = 30;
  const wordMinutes = (n) => Math.min(n, WORDS_TIMED) * 0.5;
  const SW_MIN_SPEAKING = 10;   // phút dự phòng cho một bài Speaking khi bản tóm tắt cũ chỉ có số bài (không có recentMin)
  const SW_MIN_WRITING = 15;    // phút dự phòng cho một bài Writing

  /** Tiến độ hôm nay so với nhịp tối thiểu mỗi ngày. */
  function todayProgress(state, today = U.todayISO()) {
    const reviews = state.daily?.[today]?.rv || 0;
    const sec = state.daily?.[today]?.sec || 0;
    const words = state.vocab.filter((v) => v.date === today).length;
    const doneToday = state.exercises.filter((e) => e.status === 'done' && TA.exercises.doneDay(e) === today);
    const exercises = doneToday.length;
    const exMin = doneToday.reduce((n, e) => n + TA.exercises.studyMinutes(e, (d) => d === today), 0); // thời gian làm thật, có trần
    const sessions = TA.sessions.studied(state, { from: today, to: today }).length;
    let dictations = 0;
    for (const d of state.dictations || []) {
      for (const p of Object.values((d && d.progress) || {})) {
        if (!p || !(p.tries > 0) || typeof p.lastAt !== 'string') continue;
        const dt = new Date(p.lastAt);
        if (!Number.isNaN(dt.getTime()) && U.toISO(dt) === today) dictations += 1;
      }
    }
    const todayNotes = (state.notes || []).filter((n) => n && n.date === today);
    const notes = todayNotes.length;
    const journalToday = todayNotes.some((n) => n.kind === 'journal' && (n.wordCount || 0) >= 20);
    const minMinutes = state.settings?.habit?.minMinutes || 5;
    const quickCards = Math.max(10, minMinutes * 3);
    const actions = reviews + words + exercises + sessions + dictations + notes;
    const rawMin = (sec / 60) + (reviews > 0 && !sec ? reviews * 0.25 : 0) + exMin + sessions * 30 + dictations * 1.5 + wordMinutes(words) + (journalToday ? 5 : notes * 3);
    const minutes = actions > 0 ? Math.max(1, Math.round(rawMin)) : 0;
    const hitMin = minutes >= minMinutes || reviews >= quickCards || exercises > 0 || sessions > 0 || journalToday;
    return { done: actions > 0, actions, reviews, words, exercises, sessions, dictations, notes, minutes, minMinutes, quickCards, hitMin };
  }

  /** Cân bằng 4 mạch học ngôn ngữ (Nation, 2007) trong `days` ngày gần nhất (mỗi mạch mục tiêu ~25%). */
  function fourStrands(state, { days = 14, today = U.todayISO() } = {}) {
    const start = U.addDays(today, -(days - 1));
    const inWin = (d) => typeof d === 'string' && d >= start && d <= today;
    const isoOf = (ts) => {
      if (ts == null || ts === '') return null;
      const dt = new Date(ts);
      return Number.isNaN(dt.getTime()) ? null : U.toISO(dt);
    };
    const INPUT_SCOPES = new Set(['1', '2', '3', '4', '6', '7', 'L', 'R', 'full', 'mix']);
    const u = { input: 0, output: 0, language: 0, fluency: 0 };

    for (const e of state.exercises) {
      if (e.status !== 'done' || !inWin(TA.exercises.doneDay(e))) continue;
      const scope = String(e.scope ?? '');
      const w = Math.min(6, Math.max(1, Math.round((e.total || 10) / 10)));
      if (scope === '5') u.language += w;
      else if (INPUT_SCOPES.has(scope)) u.input += w;
      if (e.kind === 'mock') u.fluency += 4;
      for (const m of e.mistakes || []) if (m && m.fixed) u.language += 0.5;
    }

    const studiedIds = new Set(TA.sessions.studied(state).map((x) => x.id));
    for (const s of state.sessions) {
      if (!inWin(s.date)) continue;
      if (studiedIds.has(s.id)) u.input += 2;
      if (((s.reflection?.learned || '') + (s.reflection?.next || '') + (s.notes?.summary || s.summary || '')).trim()) u.output += 2;
    }

    for (const v of state.vocab) {
      if (inWin(v.date) && ((v.example || '') + (v.note || '')).trim()) u.output += 0.5;
    }

    for (const n of state.notes || []) {
      if (!n || !inWin(n.date)) continue;
      if (n.kind === 'journal') u.output += 2 + ((n.wordCount || 0) >= 40 || (n.usedWords || []).length >= 2 ? 1 : 0);
      else u.language += 1;
    }

    for (const d of state.dictations || []) {
      for (const p of Object.values((d && d.progress) || {})) {
        if (!p || !(p.tries > 0)) continue;
        const day = isoOf(p.lastAt);
        if (!inWin(day)) continue;
        u.input += 0.5;
        if (p.best >= 0.9) u.fluency += 0.5;
      }
    }

    let sumRv = 0;
    for (const [d, v] of Object.entries(state.daily || {})) if (inWin(d)) sumRv += v.rv || 0;
    u.language += sumRv / 15;

    let fluentReviews = 0;
    for (const entry of state.reviewLog || []) {
      if (entry && entry.i >= 21 && entry.g > 1 && inWin(isoOf(entry.t))) fluentReviews += 1;
    }
    u.fluency += fluentReviews / 15;

    const defs = [
      { id: 'input', label: 'Đầu vào có nghĩa', short: 'Đầu vào', hint: 'Nghe & Đọc hiểu nội dung' },
      { id: 'output', label: 'Đầu ra có nghĩa', short: 'Đầu ra', hint: 'Nhật ký tiếng Anh, đặt câu & Nói & Viết' },
      { id: 'language', label: 'Học chủ đích', short: 'Học chủ đích', hint: 'Ôn từ, ngữ pháp Part 5 và sửa lỗi' },
      { id: 'fluency', label: 'Luyện trôi chảy', short: 'Trôi chảy', hint: 'Thi thử bấm giờ, thẻ vững & nghe trôi chảy' },
    ];
    const total = defs.reduce((a, x) => a + u[x.id], 0);
    // Chia phần trăm làm tròn tổng đúng 100% theo phần dư lớn nhất
    const pcts = new Map(defs.map((x) => [x.id, 0]));
    if (total > 0) {
      const exact = defs.map((x) => ({ id: x.id, val: (u[x.id] / total) * 100 }));
      let rem = 100;
      for (const x of exact) { const fl = Math.floor(x.val); pcts.set(x.id, fl); rem -= fl; }
      exact.sort((a, b) => (b.val - Math.floor(b.val)) - (a.val - Math.floor(a.val)));
      for (let i = 0; i < rem; i++) pcts.set(exact[i].id, pcts.get(exact[i].id) + 1);
    }

    const strands = defs.map((x) => {
      const pct = pcts.get(x.id);
      const status = total === 0 ? 'empty' : pct < 12 ? 'low' : pct > 45 ? 'high' : 'balanced';
      return { ...x, units: Math.round(u[x.id] * 10) / 10, pct, status };
    });

    const weakest = total > 0 ? [...strands].sort((a, b) => a.units - b.units)[0] : null;
    const SUGGEST = {
      output: { strand: 'output', text: 'Mạch Đầu ra còn mỏng — hãy viết một đoạn nhật ký tiếng Anh 5 phút hoặc luyện Nói & Viết.', href: '#/notes?new=journal', cta: 'Viết nhật ký' },
      input: { strand: 'input', text: 'Mạch Đầu vào còn ít — hãy nghe chép 1 đoạn ngắn hoặc làm thêm bài Nghe / Đọc hiểu.', href: '#/practice', cta: 'Làm bài tập' },
      language: { strand: 'language', text: 'Mạch Học chủ đích còn nhẹ — ôn một lượt thẻ từ vựng hoặc sửa vài lỗi sai chưa vững.', href: '#/review', cta: 'Ôn thẻ' },
      fluency: { strand: 'fluency', text: 'Mạch Trôi chảy cần thêm tốc độ — thử 1 đề mini test bấm giờ hoặc ôn nhanh thẻ đã vững.', href: '#/practice', cta: 'Luyện tốc độ' },
    };
    const suggestion = weakest ? SUGGEST[weakest.id] : null;
    return { days, total: Math.round(total * 10) / 10, strands, weakest: weakest ? weakest.id : null, suggestion };
  }

  /** Chặng hành trình (5 mức) và 4 cột mốc thực tế từ dữ liệu học. swDays: như activityByDay (ngày làm Nói & Viết). */
  function journey(state, today = U.todayISO(), swDays) {
    const act = activityByDay(state, swDays);
    const activeTotal = Object.keys(act).length;
    const wStart = U.startOfWeek(today);
    const activeWeek = Array.from({ length: 7 }, (_, i) => U.addDays(wStart, i)).filter((d) => act[d]).length;
    const mature = state.vocab.filter(TA.srs.isMature).length;
    const latest = latestScore(state);
    const target = state.settings.targetScore;
    const hb = state.settings.habit || {};

    let stage;
    if (latest && latest.value >= target) {
      stage = { index: 5, label: 'Chạm đích & Giữ phong độ', summary: 'Bạn đã đạt điểm mục tiêu — duy trì nhịp đều và nâng chuẩn mới.' };
    } else if (latest && latest.value >= Math.round(target * 0.9)) {
      stage = { index: 4, label: 'Chặng nước rút', summary: 'Chỉ còn cách mục tiêu dưới 10% — ưu tiên sửa lỗi hay lặp và luyện tốc độ.' };
    } else if ((latest && latest.value >= 600) || mature >= 200) {
      stage = { index: 3, label: 'Tăng tốc kỹ năng', summary: 'Nền tảng đã rõ — cân bằng 4 mạch học và luyện đề trộn nhiều Part.' };
    } else if (activeTotal >= 7 || mature >= 50 || (latest && latest.value >= 450)) {
      stage = { index: 2, label: 'Xây nền tảng', summary: 'Nhịp học đang hình thành — giữ thói quen mỗi ngày để từ vựng ngấm sâu.' };
    } else {
      stage = { index: 1, label: 'Khởi động nhịp', summary: 'Bắt đầu thật nhẹ: 5 phút mỗi ngày quan trọng hơn học dồn cuối tuần.' };
    }

    const milestones = [
      { id: 'plan', label: 'Đặt mục tiêu và lời hẹn học', done: !!(hb.cue && hb.action), detail: hb.cue ? hb.cue : 'Chưa đặt' },
      { id: 'rhythm', label: '7 ngày giữ nhịp', done: activeTotal >= 7, detail: `${Math.min(activeTotal, 7)}/7 ngày` },
      { id: 'vocab', label: '100 từ đã nhớ vững', done: mature >= 100, detail: `${mature}/100 từ` },
      { id: 'target', label: `Chạm mốc ${target} điểm`, done: !!(latest && latest.value >= target), detail: latest ? `${latest.value}/${target}` : 'Chưa thi thử' },
    ];
    return { stage, activeTotal, activeWeek, mature, latest, target, milestones };
  }

  function isoOfTs(ts) {
    if (ts == null || ts === '') return null;
    if (typeof ts === 'string' && U.isISODate(ts.trim())) return ts.trim();
    const dt = new Date(ts);
    return Number.isNaN(dt.getTime()) ? null : U.toISO(dt);
  }

  /**
   * Bức tranh 4 kỹ năng TOEIC (Nghe · Đọc · Nói · Viết).
   * Nghe & Đọc lấy từ đề thi thử mới nhất có đủ 2 phần, fallback độ chính xác Part 1–4 / 5–7 trong 90 ngày.
   */
  function fourSkills(state, { swSummary = null, today = U.todayISO() } = {}) {
    const st = (state && state.settings) || {};
    const lrTarget = Math.min(495, Math.round((Number(st.targetScore) || 750) / 2));
    const mocks = mocksOf(state);
    const latestMock = mocks.length ? mocks[mocks.length - 1] : null;
    const parts = TA.exercises.partStats(state, { today, days: 90 });

    const sumParts = (pred) => {
      let correct = 0, total = 0;
      for (const p of parts) {
        if (pred(p.part.id)) {
          correct += Number(p.correct) || 0;
          total += Number(p.total) || 0;
        }
      }
      return { correct, total, pct: total > 0 ? Math.round((correct / total) * 100) : null };
    };

    const lParts = sumParts((id) => id <= 4);
    const rParts = sumParts((id) => id >= 5);
    const hasLR = Boolean(latestMock);
    const lScore = latestMock ? Number(latestMock.listening) : null;
    const rScore = latestMock ? Number(latestMock.reading) : null;

    const listening = {
      id: 'listening',
      label: 'Nghe (Listening)',
      scaleMax: 495,
      score: lScore,
      rangeText: lScore != null ? `${lScore}/495` : '',
      target: lrTarget,
      pct: lScore != null ? Math.round((lScore / 495) * 100) : lParts.pct,
      detail: latestMock
        ? `Thi thử ${U.fmtDate(TA.exercises.mockTime(latestMock).day, 'short')} · ước tính`
        : (lParts.total ? `${lParts.correct}/${lParts.total} câu đúng Part 1–4 (90 ngày)` : 'Chưa có bài Nghe hoặc thi thử'),
      href: '#/practice?scope=L',
      available: true,
    };

    const reading = {
      id: 'reading',
      label: 'Đọc (Reading)',
      scaleMax: 495,
      score: rScore,
      rangeText: rScore != null ? `${rScore}/495` : '',
      target: lrTarget,
      pct: rScore != null ? Math.round((rScore / 495) * 100) : rParts.pct,
      detail: latestMock
        ? `Thi thử ${U.fmtDate(TA.exercises.mockTime(latestMock).day, 'short')} · ước tính`
        : (rParts.total ? `${rParts.correct}/${rParts.total} câu đúng Part 5–7 (90 ngày)` : 'Chưa có bài Đọc hoặc thi thử'),
      href: '#/practice?scope=R',
      available: true,
    };

    const swAvail = Boolean(swSummary && swSummary.available);
    const buildSW = (id, label, targetVal, summaryKind) => {
      const latest = swAvail && summaryKind ? summaryKind.latest : null;
      const score = latest && latest.midpoint != null ? latest.midpoint : null;
      const rangeText = latest && latest.rangeText ? latest.rangeText : '';
      let detail;
      if (!swAvail) detail = TA.sw && TA.sw.enabled ? 'Chưa có số liệu: xem ở trang Nói & Viết' : 'Mở bằng biểu tượng Nhịp TOEIC để xem Nói & Viết';
      else if (latest) detail = [rangeText, latest.levels].filter(Boolean).join(' · ') || 'Đã chấm';
      else if (summaryKind && summaryKind.pending > 0) detail = `${summaryKind.pending} bài đang chờ chấm`;
      else if (summaryKind && summaryKind.graded > 0) detail = `Chưa có đề đủ (${summaryKind.graded} bài luyện lẻ đã chấm)`;
      else if (summaryKind && summaryKind.total > 0) detail = `${summaryKind.total} lượt luyện (chưa chấm)`;
      else detail = `Chưa có bài ${id === 'speaking' ? 'Speaking' : 'Writing'}`;

      return {
        id,
        label,
        scaleMax: 200,
        score,
        rangeText,
        target: targetVal,
        pct: score != null ? Math.round((score / 200) * 100) : null,
        detail,
        href: '#/sw',
        available: swAvail,
      };
    };

    const speaking = buildSW('speaking', 'Nói (Speaking)', st.targetSpeaking ?? 140, swSummary && swSummary.speaking);
    const writing = buildSW('writing', 'Viết (Writing)', st.targetWriting ?? 140, swSummary && swSummary.writing);
    const hasSW = speaking.score != null || writing.score != null;

    return {
      lrTotal: hasLR ? (lScore + rScore) : null,
      swTotal: speaking.score != null && writing.score != null ? (speaking.score + writing.score) : null,
      hasLR,
      hasSW,
      skills: [listening, reading, speaking, writing],
    };
  }

  /**
   * Xếp hạng tối đa `limit` hành động có lợi tức học tập (ROI) cao nhất hôm nay.
   */
  function roiCoach(state, { swSummary = null, today = U.todayISO(), limit = 2 } = {}) {
    const candidates = [];
    const push = (item) => candidates.push({ ...item, _order: candidates.length });

    // 1. Ôn xoáy lỗi sai (hypercorrection / chốt vững 2/2 ngày)
    const openMistakes = TA.exercises.allMistakes(state).filter(TA.exercises.mistakeDrillEligible);
    const readyToMaster = openMistakes.filter((m) => Number(m.drillStreak) === 1 && m.drillLastAt && m.drillLastAt < today);
    const confidentOpen = openMistakes.filter((m) => !!m.confident);
    if (readyToMaster.length) {
      push({
        id: 'mistake-drill',
        title: `Chốt vững ${readyToMaster.length} lỗi sai (đạt 2/2 ngày)`,
        reason: 'Đã làm đúng 1 ngày trước hôm nay — ôn đúng lại 1 lượt nữa để khoá chắc.',
        minutes: 8,
        score: 96,
        tone: 'accent',
        icon: 'target',
        href: '#/mistakes?view=open',
        cta: 'Ôn xoáy ngay',
      });
    } else if (confidentOpen.length) {
      push({
        id: 'mistake-drill',
        title: `Sửa ${confidentOpen.length} lỗi “rất chắc mà vẫn sai”`,
        reason: 'Câu bạn chắc chắn mà vẫn sai: sửa kỹ thì nhớ lâu.',
        minutes: 10,
        score: 92,
        tone: 'warn',
        icon: 'flag',
        href: '#/mistakes?view=open',
        cta: 'Ôn xoáy ngay',
      });
    } else if (openMistakes.length >= 5) {
      push({
        id: 'mistake-drill',
        title: `Ôn xoáy ${openMistakes.length} lỗi sai chưa sửa`,
        reason: 'Làm lại đúng ở 2 ngày khác nhau để chuyển lỗi sang đã sửa.',
        minutes: 10,
        score: 80,
        tone: 'warn',
        icon: 'flag',
        href: '#/mistakes?view=open',
        cta: 'Mở sổ lỗi',
      });
    }

    // 2. Thẻ FSRS đến hạn
    // Số thẻ, phút khớp hàng đợi thật của #/review (giới hạn lượt ôn hôm nay, ~9 s/thẻ; tồn đọng thì nhịp nhanh)
    const q = TA.srs.buildQueue(state, { today });
    const due = q.due.length;
    if (due > 0) {
      const { minMinutes: minM, quickCards: quick } = todayProgress(state, today);
      const big = due > 25 && due + q.fresh.length > quick;
      push({
        id: 'srs-due',
        title: big ? `Ôn nhanh ${quick} thẻ từ vựng (${due} thẻ đến hạn hôm nay)` : `Ôn ${due} thẻ từ vựng đến hạn`,
        reason: big
          ? 'Tồn đọng nhiều — giải quyết một lượt ngắn để giữ nhịp ôn mà không bị quá tải.'
          : 'Ôn đúng thời điểm sắp quên giúp giữ tỉ lệ nhớ với ít thời gian nhất.',
        minutes: big ? minM : Math.max(1, Math.round((due * 9) / 60)),
        score: Math.min(94, 72 + Math.min(22, due)),
        tone: 'accent',
        icon: 'repeat',
        href: big ? '#/review?quick=1' : '#/review',
        cta: 'Ôn ngay',
      });
    }

    // 3. Part yếu nhất (< 80%, tối thiểu 6 câu)
    const weakParts = TA.exercises.partStats(state, { today })
      .filter((p) => p.total >= 6 && p.pct != null && p.pct < 80)
      .sort((a, b) => (a.pct - b.pct) || (a.part.id - b.part.id));
    if (weakParts.length) {
      const w = weakParts[0];
      push({
        id: 'weak-part',
        title: `Củng cố Part ${w.part.id} (${U.fmtPct(w.pct)} đúng)`,
        reason: `Part ${w.part.id} · ${w.part.name} đang thấp nhất (${w.correct}/${w.total} câu).`,
        minutes: 12,
        score: Math.round(90 - w.pct * 0.5),
        tone: 'warn',
        icon: 'target',
        href: `#/mistakes?scope=${w.part.id}`,
        cta: `Xem lỗi Part ${w.part.id}`,
      });
    }

    // 4. Bài tập quá hạn
    const overdue = TA.exercises.pending(state, today).filter((e) => e.overdue);
    if (overdue.length) {
      const first = overdue[0];
      const route = first.kind === 'mock'
        ? `#/exam/${first.id}`
        : (Array.isArray(first.questions) && first.questions.length ? `#/quiz/${first.id}` : '#/practice?status=todo');
      push({
        id: 'overdue-ex',
        title: overdue.length === 1 ? `Làm bài quá hạn: ${first.title}` : `Hoàn thành ${overdue.length} bài tập quá hạn`,
        reason: first.dueDate
          ? `Hạn ${U.relativeDay(first.dueDate, today).toLowerCase()} — xử lý sớm để không dồn bài.`
          : 'Bài đã quá hạn dự kiến.',
        minutes: 15,
        score: 88,
        tone: 'danger',
        icon: 'clipboard',
        href: route,
        cta: 'Mở bài',
      });
    }

    // 5. Chép chính tả đến hạn
    const dueDict = TA.dictations && TA.dictations.dueSegments ? TA.dictations.dueSegments(state, today) : [];
    if (dueDict.length) {
      push({
        id: 'dictation-due',
        title: `Nghe chép lại ${dueDict.length} câu đến hạn`,
        reason: 'Lặp lại các câu chưa đạt 95% giúp tai bắt âm nối và từ chức năng tốt hơn.',
        minutes: 10,
        score: 76,
        tone: 'info',
        icon: 'headphones',
        href: '#/dictation',
        cta: 'Chép ngay',
      });
    }

    // 6. Nói & Viết (chỉ khi bộ máy nền sẵn sàng)
    if (swSummary && swSummary.available) {
      const swPending = (swSummary.speaking ? swSummary.speaking.pending : 0) + (swSummary.writing ? swSummary.writing.pending : 0);
      const spDays = swSummary.speaking ? swSummary.speaking.daysSinceLast : null;
      const wrDays = swSummary.writing ? swSummary.writing.daysSinceLast : null;
      const lastDays = (spDays != null && wrDays != null) ? Math.min(spDays, wrDays) : (spDays ?? wrDays);
      if (swPending > 0) {
        push({
          id: 'sw-practice',
          title: `Rà & chấm ${swPending} bài Nói / Viết chờ xử lý`,
          reason: 'Có bài đã nộp đang chờ chấm hoặc phân tích — mở kiểm tra để chốt điểm.',
          minutes: 10,
          score: 78,
          tone: 'warn',
          icon: 'mic',
          href: '#/sw?tab=attempts',
          cta: 'Mở lịch sử',
        });
      } else if (lastDays == null || lastDays >= 5) {
        push({
          id: 'sw-practice',
          title: lastDays == null ? 'Thử 1 bài TOEIC Nói hoặc Viết đầu tiên' : `Luyện Nói & Viết (${lastDays} ngày chưa luyện)`,
          reason: 'Giữ mạch Đầu ra đều đặn giúp phản xạ nói và viết câu không bị nguội.',
          minutes: 15,
          score: 74,
          tone: 'accent',
          icon: 'mic',
          href: '#/sw',
          cta: 'Vào Nói & Viết',
        });
      }
    }

    // 7. Fallback khi không còn tồn đọng
    if (!candidates.length) {
      if (!state.vocab || state.vocab.length === 0) {
        push({
          id: 'vocab-seed',
          title: 'Thêm những từ đầu tiên để bắt đầu ôn',
          reason: 'Chưa có từ vựng trong sổ — thêm vài từ của buổi học hoặc nhập danh sách CSV/Anki để có lịch ôn.',
          minutes: 5,
          score: 65,
          tone: 'accent',
          icon: 'book',
          href: '#/vocab',
          cta: 'Thêm từ',
        });
      } else {
        push({
          id: 'journal-write',
          title: 'Viết nhật ký tiếng Anh 5 phút',
          reason: 'Không còn việc tồn đọng — dùng 2–3 từ đang học để đặt câu chủ động.',
          minutes: 5,
          score: 55,
          tone: 'accent',
          icon: 'pen',
          href: '#/notes?new=journal',
          cta: 'Viết nhật ký',
        });
      }
    }

    candidates.sort((a, b) => (b.score - a.score) || (a._order - b._order));
    const lim = Math.max(0, Number(limit) || 0);
    return candidates.slice(0, lim).map(({ _order, ...rest }) => rest);
  }

  /**
   * Tổng kết 7 ngày gần nhất (cửa sổ trượt [today - 6 .. today]), tính 100% cục bộ.
   */
  function weeklyDigest(state, { swSummary = null, today = U.todayISO() } = {}) {
    const start = U.addDays(today, -6);
    const end = today;
    const inWin = (d) => typeof d === 'string' && d >= start && d <= end;

    const act = activityByDay(state);
    const swDays = new Set();
    if (swSummary && swSummary.available) {
      // recentItems chỉ giữ 5 lượt mới nhất; bản tóm tắt cũ chưa có recentDays
      const days = swSummary.recentDays || (swSummary.recentItems || []).map((item) => item && item.date);
      for (const d of days) if (inWin(d)) swDays.add(d);
    }
    let activeDaysCount = 0;
    for (let i = 0; i < 7; i++) {
      const d = U.addDays(start, i);
      if (act[d] || swDays.has(d)) activeDaysCount += 1;
    }

    let vocabReviews = 0;
    let secSum = 0;
    for (const [d, v] of Object.entries(state.daily || {})) {
      if (!inWin(d) || !v) continue;
      vocabReviews += Number(v.rv) || 0;
      secSum += Number(v.sec) || 0;
    }

    const retRows = (state.reviewLog || []).filter((r) => r && r.p > 0 && !r.r && inWin(isoOfTs(r.t)));
    const vocabRetentionPct = retRows.length >= 5   // ít hơn thì tỉ lệ chưa nói lên gì (cùng ngưỡng với TA.srs.retention)
      ? Math.round((retRows.filter((r) => r.g > 1).length / retRows.length) * 1000) / 10
      : null;

    const wordsByDay = {};
    for (const v of state.vocab || []) if (v && inWin(v.date)) wordsByDay[v.date] = (wordsByDay[v.date] || 0) + 1;
    const newWords = Object.values(wordsByDay).reduce((a, n) => a + n, 0);
    const doneEx = (state.exercises || []).filter((e) => e && e.status === 'done' && inWin(TA.exercises.doneDay(e)));
    const exercisesDone = doneEx.length;
    const exerciseMinutes = doneEx.reduce((n, e) => n + TA.exercises.studyMinutes(e, inWin), 0); // thời gian làm thật, có trần
    const sessionsDone = TA.sessions.studied(state, { from: start, to: end }).length;

    let dictationSegments = 0;
    for (const d of state.dictations || []) {
      for (const p of Object.values((d && d.progress) || {})) {
        if (!p || !(p.tries > 0)) continue;
        if (inWin(isoOfTs(p.lastAt))) dictationSegments += 1;
      }
    }

    const journalEntries = (state.notes || []).filter((n) => n && n.kind === 'journal' && inWin(n.date)).length;
    // Nói & Viết: bản tóm tắt không có thời gian thật, nên ước lượng như các mục khác (bài tập 10 phút, buổi lớp 30 phút…):
    // theo số câu đã làm (sw.js: ~1,8 phút một câu nói, ~7,5 phút một câu viết). Bản tóm tắt cũ chỉ có số bài thì dùng số cố định.
    const swPart = (k) => {
      const o = swSummary && swSummary.available ? swSummary[k] : null;
      if (!o) return { n: 0, min: 0 };
      const n = Number(o.recent7d) || 0;
      const min = Number.isFinite(Number(o.recentMin)) && o.recentMin != null ? Number(o.recentMin) : n * (k === 'speaking' ? SW_MIN_SPEAKING : SW_MIN_WRITING);
      return { n, min };
    };
    const swSpeaking = swPart('speaking').n;
    const swWriting = swPart('writing').n;
    const rawMin = (secSum / 60)
      + swPart('speaking').min
      + swPart('writing').min
      + (vocabReviews > 0 && !secSum ? vocabReviews * 0.25 : 0)
      + exerciseMinutes
      + sessionsDone * 30
      + dictationSegments * 1.5
      + Object.values(wordsByDay).reduce((a, n) => a + wordMinutes(n), 0)
      + journalEntries * 5;
    const hasLocalActivity = activeDaysCount > 0 || swSpeaking > 0 || swWriting > 0 || vocabReviews > 0 || newWords > 0 || exercisesDone > 0 || sessionsDone > 0 || dictationSegments > 0 || journalEntries > 0;
    const totalMinutes = hasLocalActivity ? Math.max(rawMin > 0 ? 1 : 0, Math.round(rawMin)) : 0;

    let partWindowDays = 7;
    let partList = TA.exercises.partStats(state, { days: 7, today }).filter((p) => p.total > 0 && p.pct != null);
    if (!partList.some((p) => p.total >= 3)) {
      partWindowDays = 30;
      partList = TA.exercises.partStats(state, { days: 30, today }).filter((p) => p.total > 0 && p.pct != null);
    }
    const fmtPart = (p) => ({ part: p.part.id, name: p.part.name, correct: p.correct, total: p.total, pct: p.pct });
    const descParts = [...partList].sort((a, b) => (b.pct - a.pct) || (b.total - a.total) || (a.part.id - b.part.id));
    const ascParts = [...partList].sort((a, b) => (a.pct - b.pct) || (b.total - a.total) || (a.part.id - b.part.id));
    let strongestPart = descParts.length ? fmtPart(descParts[0]) : null;
    let weakestPart = null;
    if (ascParts.length >= 2) {
      weakestPart = fmtPart(ascParts[0]);
    } else if (ascParts.length === 1 && ascParts[0].pct < 80) {
      weakestPart = fmtPart(ascParts[0]);
      strongestPart = null;
    }

    const allM = TA.exercises.allMistakes(state);
    const openM = allM.filter((m) => !m.fixed);
    const confidentOpen = openM.filter((m) => !!m.confident).length;
    const mastered7d = allM.filter((m) => m.fixed && Number(m.drillStreak) >= 2 && inWin(m.drillLastAt)).length;
    const byErr = new Map();
    for (const m of openM) {
      const type = m.errorType || 'khac';
      byErr.set(type, (byErr.get(type) || 0) + 1);
    }
    const topErrorTypes = [...byErr.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([type, count]) => ({
        type,
        label: (TA.toeic.errorType(type) && TA.toeic.errorType(type).label) || type,
        count,
      }));

    const swAvail = Boolean(swSummary && swSummary.available);
    const sw = {
      available: swAvail,
      speakingCount: swAvail && swSummary.speaking ? (swSummary.speaking.recent7d || 0) : 0,
      writingCount: swAvail && swSummary.writing ? (swSummary.writing.recent7d || 0) : 0,
      gradedCount: swAvail ? (swSummary.graded7d || 0) : 0,
      latestSpeaking: swAvail && swSummary.speaking ? (swSummary.speaking.latest || null) : null,
      latestWriting: swAvail && swSummary.writing ? (swSummary.writing.latest || null) : null,
      recentItems: swAvail && Array.isArray(swSummary.recentItems) ? swSummary.recentItems : [],
    };

    const roiNext = roiCoach(state, { swSummary, today, limit: 2 });

    return {
      start,
      end,
      activeDays: activeDaysCount,
      totalMinutes,
      sessionsDone,
      vocabReviews,
      vocabRetentionPct,
      newWords,
      exercisesDone,
      dictationSegments,
      journalEntries,
      partWindowDays,
      strongestPart,
      weakestPart,
      mistakes: {
        openTotal: openM.length,
        confidentOpen,
        mastered7d,
        topErrorTypes,
      },
      sw,
      roiNext,
    };
  }

  /**
   * Xuất chuỗi Markdown tiếng Việt gọn sạch (≤ 25 dòng) từ kết quả weeklyDigest().
   */
  function formatWeeklyDigestText(d) {
    if (!d || typeof d !== 'object') return '';
    const lines = [];
    lines.push(`### Tổng kết 7 ngày (${U.fmtDate(d.start, 'short')} – ${U.fmtDate(d.end, 'short')})`);
    lines.push(`- **Nhịp học:** ${d.activeDays}/7 ngày có hoạt động · ~${U.fmtNum(d.totalMinutes)} phút (ước tính)${d.sessionsDone ? ` · ${d.sessionsDone} buổi lớp` : ''}`);
    lines.push(`- **Từ vựng & luyện tập:** ${U.fmtNum(d.vocabReviews)} lượt ôn${d.vocabRetentionPct != null ? ` (nhớ ${U.fmtPct(d.vocabRetentionPct)})` : ''}, +${U.fmtNum(d.newWords)} từ mới · ${d.exercisesDone} bài tập · ${d.dictationSegments} câu chép · ${d.journalEntries} nhật ký`);

    const partBits = [];
    if (d.strongestPart) partBits.push(`mạnh nhất Part ${d.strongestPart.part} (${U.fmtPct(d.strongestPart.pct)})`);
    if (d.weakestPart) partBits.push(`yếu nhất Part ${d.weakestPart.part} (${U.fmtPct(d.weakestPart.pct)})`);
    lines.push(`- **Theo Part (${d.partWindowDays} ngày):** ${partBits.length ? partBits.join(' · ') : 'chưa đủ dữ liệu bài tập'}`);

    const mk = d.mistakes || {};
    const topErr = (mk.topErrorTypes || []).map((e) => `${e.label} (${e.count})`).join(', ');
    lines.push(`- **Sổ lỗi sai:** ${mk.openTotal || 0} lỗi mở${mk.confidentOpen ? ` (${mk.confidentOpen} lỗi chắc mà sai)` : ''}${mk.mastered7d ? ` · chốt vững ${mk.mastered7d} lỗi trong tuần` : ''}${topErr ? ` · hay gặp: ${topErr}` : ''}`);

    if (d.sw && d.sw.available) {
      const latest = [
        d.sw.latestSpeaking ? `Speaking gần nhất ${d.sw.latestSpeaking.rangeText || 'đã chấm'}` : '',
        d.sw.latestWriting ? `Writing gần nhất ${d.sw.latestWriting.rangeText || 'đã chấm'}` : '',
      ].filter(Boolean);
      lines.push(`- **Nói & Viết (7 ngày):** ${d.sw.speakingCount} Speaking, ${d.sw.writingCount} Writing (${d.sw.gradedCount} đã chấm)${latest.map((x) => ` · ${x}`).join('')}`);
    } else {
      lines.push('- **Nói & Viết:** chưa kết nối bộ máy nền (mở bằng biểu tượng Nhịp TOEIC để đồng bộ)');
    }

    if (Array.isArray(d.roiNext) && d.roiNext.length) {
      lines.push('**Nên làm tuần tới:**');
      for (const act of d.roiNext.slice(0, 2)) {
        lines.push(`- ${act.title} (~${act.minutes} phút) — ${act.reason}`);
      }
    }
    return lines.join('\n');
  }

  const REFLEX_MIN = 20; // ít lượt hơn thì chưa nói lên gì

  /** Tốc độ của các lượt nhớ đúng theo cách hỏi: nhanh < 2,5 s, vừa 2,5–6 s, chậm > 6 s. */
  function reflex(state) {
    const times = { flip: [], mc: [], type: [], listen: [], teach: [] };
    for (const e of state.reviewLog || []) {
      if (!e || !(e.g > 1) || e.r || e.x || !Number.isFinite(e.ms) || e.ms < 0) continue;
      const m = e.m || 'flip';
      if (Object.hasOwn(times, m)) times[m].push(e.ms);
    }
    return Object.fromEntries(Object.entries(times).map(([m, list]) => {
      const count = list.length;
      const sorted = [...list].sort((a, b) => a - b);
      const mid2 = Math.floor(count / 2);
      const medianMs = !count ? null : count % 2 ? sorted[mid2] : Math.round((sorted[mid2 - 1] + sorted[mid2]) / 2);
      const fast = list.filter((ms) => ms < 2500).length;
      const slow = list.filter((ms) => ms > 6000).length;
      const ready = count >= REFLEX_MIN;
      return [m, { count, fast, mid: count - fast - slow, slow, medianMs, ready, note: ready ? '' : 'chưa đủ dữ liệu' }];
    }));
  }

  TA.stats = {
    activityByDay, streak, activeDays, rhythm, week, latestScore, examCountdown, focus, vocabGrowth, todayProgress, fourStrands, journey,
    fourSkills, roiCoach, weeklyDigest, formatWeeklyDigestText, reflex,
  };
})(window.TA);
