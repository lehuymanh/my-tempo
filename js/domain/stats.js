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

  TA.stats = { activityByDay, streak, activeDays, week, latestScore, examCountdown, focus, vocabGrowth };
})(window.TA);
