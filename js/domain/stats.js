/**
 * Thống kê & phản hồi. Nguyên tắc: phản hồi cụ thể, trả lời 3 câu hỏi
 * “Mình đang hướng tới đâu? Đang tiến thế nào? Tiếp theo làm gì?” (Hattie & Timperley, 2007).
 */
(function (TA) {
  'use strict';

  const U = TA.util;

  /** Số hoạt động theo ngày: lượt ôn + từ mới thêm + bài tập xong + buổi học đã học. */
  function activityByDay(state) {
    const out = {};
    const inc = (d, n = 1) => { if (d) out[d] = (out[d] || 0) + n; };
    for (const [d, v] of Object.entries(state.daily || {})) inc(d, v.rv || 0);
    for (const v of state.vocab) inc(v.date);
    for (const e of state.exercises) if (e.status === 'done') inc(TA.exercises.doneDay(e), 3); // ngày làm xong, không phải ngày giao
    for (const s of state.sessions) if (s.status === 'done') inc(s.date, 5);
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
  function streak(state, today = U.todayISO()) {
    const act = activityByDay(state);
    let d = act[today] ? today : U.addDays(today, -1);
    let n = 0;
    while (act[d]) { n += 1; d = U.addDays(d, -1); }
    return n;
  }

  function activeDays(state, days = 30, today = U.todayISO()) {
    const act = activityByDay(state);
    let n = 0;
    for (let i = 0; i < days; i++) if (act[U.addDays(today, -i)]) n += 1;
    return n;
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

  function latestScore(state) {
    const m = TA.exercises.mocks(state);
    const last = m[m.length - 1];
    if (last) return { value: TA.exercises.mockTotal(last), date: last.date, ex: last };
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
    if (q.totalDue) tips.push({ icon: 'repeat', tone: 'accent', text: `${q.totalDue} thẻ từ vựng đến hạn ôn`, href: '#/review', cta: 'Ôn ngay' });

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

    const noReflect = state.sessions.filter((s) => s.status === 'done' && s.date >= U.addDays(today, -7) && !((s.reflection?.learned || '') + (s.reflection?.next || '')).trim());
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

  /** Tiến độ hôm nay so với nhịp tối thiểu mỗi ngày. */
  function todayProgress(state, today = U.todayISO()) {
    const reviews = state.daily?.[today]?.rv || 0;
    const sec = state.daily?.[today]?.sec || 0;
    const words = state.vocab.filter((v) => v.date === today).length;
    const exercises = state.exercises.filter((e) => e.status === 'done' && TA.exercises.doneDay(e) === today).length;
    const sessions = state.sessions.filter((s) => s.status === 'done' && s.date === today).length;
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
    const rawMin = (sec / 60) + (reviews > 0 && !sec ? reviews * 0.25 : 0) + exercises * 10 + sessions * 30 + dictations * 1.5 + words * 0.5 + (journalToday ? 5 : notes * 3);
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

    for (const s of state.sessions) {
      if (!inWin(s.date)) continue;
      if (s.status === 'done') u.input += 2;
      if (((s.reflection?.learned || '') + (s.reflection?.next || '') + (s.summary || '')).trim()) u.output += 2;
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
        if (p.best >= 90) u.fluency += 0.5;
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
      { id: 'output', label: 'Đầu ra có nghĩa', short: 'Đầu ra', hint: 'Nhật ký viết, đặt câu & Nói & Viết' },
      { id: 'language', label: 'Học chủ đích', short: 'Học chủ đích', hint: 'Ôn thẻ FSRS, ngữ pháp Part 5 & sửa lỗi' },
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

  /** Chặng hành trình (5 mức) và 4 cột mốc thực tế từ dữ liệu học. */
  function journey(state, today = U.todayISO()) {
    const act = activityByDay(state);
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
      { id: 'plan', label: 'Đặt mục tiêu & Nếu–Thì', done: !!(hb.cue && hb.action), detail: hb.cue ? hb.cue : 'Chưa đặt' },
      { id: 'rhythm', label: '7 ngày giữ nhịp', done: activeTotal >= 7, detail: `${Math.min(activeTotal, 7)}/7 ngày` },
      { id: 'vocab', label: '100 từ vững FSRS', done: mature >= 100, detail: `${mature}/100 từ` },
      { id: 'target', label: `Chạm mốc ${target} điểm`, done: !!(latest && latest.value >= target), detail: latest ? `${latest.value}/${target}` : 'Chưa thi thử' },
    ];
    return { stage, activeTotal, activeWeek, mature, latest, target, milestones };
  }

  TA.stats = { activityByDay, streak, activeDays, week, latestScore, examCountdown, focus, vocabGrowth, todayProgress, fourStrands, journey };
})(window.TA);
