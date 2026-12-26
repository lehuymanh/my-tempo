/**
 * Buổi học: tạo/sửa/xoá, đánh số, lịch lớp định kỳ, và lịch tự kiểm tra ghi chú
 * theo khoảng giãn dần (Cepeda et al., 2006; 2008).
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const RECALL_STEPS = [1, 3, 7, 21]; // ngày sau buổi học / lần tự kiểm tra trước

  function blank(date) {
    const now = new Date().toISOString();
    return {
      id: U.uid('ses'),
      date,
      time: '',
      title: '',
      parts: [],
      status: U.diffDays(U.todayISO(), date) > 0 ? 'planned' : 'done',
      goal: '',
      lesson: { content: '', resources: [] },
      notes: { cues: '', main: '', summary: '' },
      reflection: { learned: '', unclear: '', next: '', confidence: null },
      attachments: [],
      recalls: [],
      contentId: null,   // id thư mục trong content/sessions (nếu buổi đến từ nội dung lớp)
      material: null,    // { content, resources, source } — do nội dung lớp sở hữu, chỉ đọc
      createdAt: now,
      updatedAt: now,
    };
  }

  const sorted = (state) => U.sortBy(state.sessions, (s) => `${s.date}|${s.time || ''}|${s.createdAt}`);
  const get = (state, id) => state.sessions.find((s) => s.id === id) || null;
  const byDate = (state, iso) => sorted(state).filter((s) => s.date === iso);

  /** Số thứ tự buổi (bỏ qua buổi “Nghỉ”). */
  function number(state, id) {
    const list = sorted(state).filter((s) => s.status !== 'off');
    const i = list.findIndex((s) => s.id === id);
    return i >= 0 ? i + 1 : null;
  }

  function label(state, s) {
    const n = number(state, s.id);
    return s.title || (n ? `Buổi ${n}` : 'Buổi học');
  }

  function neighbors(state, id) {
    const list = sorted(state);
    const i = list.findIndex((s) => s.id === id);
    return { prev: list[i - 1] || null, next: list[i + 1] || null };
  }

  /** Buổi còn chưa diễn ra: ngày sau hôm nay, hoặc hôm nay mà có giờ học và chưa tới giờ. */
  function upcoming(cs) {
    const today = U.todayISO();
    if (cs.date !== today) return cs.date > today;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return !!cs.time && cs.time > hhmm;
  }

  function create(state, patch = {}) {
    const date = patch.date || U.todayISO();
    // Không truyền trạng thái thì xét cả ngày lẫn giờ: buổi tối nay chưa tới giờ là “Sắp học”
    const status = patch.status || (upcoming({ date, time: patch.time || '' }) ? 'planned' : 'done');
    const s = { ...blank(date), ...patch, status };
    state.sessions.push(s);
    return s;
  }

  function update(state, id, patch) {
    const s = get(state, id);
    if (!s) return null;
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) {
        s[k] = { ...s[k], ...v };
      } else {
        s[k] = v;
      }
    }
    s.updatedAt = new Date().toISOString();
    return s;
  }

  /** Xoá buổi học; từ vựng, bài tập & bài chép chính tả gắn với buổi được giữ lại (bỏ liên kết). */
  function remove(state, id) {
    const s = get(state, id);
    state.sessions = state.sessions.filter((x) => x.id !== id);
    state.vocab.forEach((v) => { if (v.sessionId === id) v.sessionId = null; });
    state.exercises.forEach((e) => { if (e.sessionId === id) e.sessionId = null; });
    (state.dictations || []).forEach((d) => { if (d.sessionId === id) d.sessionId = null; });
    return s;
  }

  /** Tạo các buổi theo thứ trong tuần, bỏ qua ngày đã có buổi. Ngày đã qua → “Đã học” (như settlePast). */
  function generateSchedule(state, { start, weeks, days, time }) {
    const created = [];
    const today = U.todayISO();
    const taken = new Set(state.sessions.map((s) => s.date));
    for (let i = 0; i < weeks * 7; i++) {
      const iso = U.addDays(start, i);
      if (!days.includes(U.dow(iso)) || taken.has(iso)) continue;
      created.push(create(state, { date: iso, time: time || '', status: iso < today ? 'done' : 'planned' }));
    }
    return created;
  }

  /**
   * Buổi “Sắp học” đã qua ngày → coi như đã học, để lịch tự kiểm tra ghi chú, nhắc tự đánh giá
   * và chuỗi ngày học chạy mà không cần bấm tay. Buổi hôm nay giữ nguyên (lớp có thể học buổi tối).
   * “Vắng”/“Nghỉ” không bị đụng tới; người học vẫn đổi lại được. Trả về số buổi đã đổi.
   */
  function settlePast(state, today = U.todayISO()) {
    let n = 0;
    for (const s of state.sessions) if (s.status === 'planned' && s.date < today) { s.status = 'done'; n += 1; }
    return n;
  }

  const has = (v) => !!String(v || '').trim();

  /**
   * Buổi chỉ để cất đề thi thử (gói đề nhập vào): mọi bài gắn với buổi là đề thi thử, buổi không có giờ học, mục tiêu,
   * ghi chú, tự đánh giá, tệp, từ hay bài chép chính tả nào do người học ghi. Ngày của buổi là ngày của gói, không phải
   * ngày đã học nên không tính là ngày có học.
   */
  function examOnly(state, s, exercisesOf) {
    if (!s || s.time || has(s.goal)) return false;
    const n = s.notes || {}, r = s.reflection || {};
    if (has(n.cues) || has(n.main) || has(n.summary) || has(r.learned) || has(r.unclear) || has(r.next) || r.confidence != null) return false;
    if (has(s.lesson && s.lesson.content) || (s.attachments || []).length || (s.recalls || []).length) return false;
    const exs = exercisesOf ? exercisesOf(s) : state.exercises.filter((e) => e.sessionId === s.id);
    if (!exs.length || !exs.every((e) => e.kind === 'mock')) return false;
    if (state.vocab.some((v) => v.sessionId === s.id)) return false;
    return !(state.dictations || []).some((d) => d.sessionId === s.id);
  }

  /** Buổi đã học thật: trạng thái “Đã học”, trừ buổi chỉ để cất đề thi thử. Dùng cho chuỗi ngày, ngày có học, phút học. */
  function studied(state, { from = '', to = '' } = {}) {
    const bySession = new Map();
    for (const e of state.exercises) if (e.sessionId) { if (!bySession.has(e.sessionId)) bySession.set(e.sessionId, []); bySession.get(e.sessionId).push(e); }
    return state.sessions.filter((s) => s && s.status === 'done' && (!from || s.date >= from) && (!to || s.date <= to)
      && !examOnly(state, s, (x) => bySession.get(x.id) || []));
  }

  /** Mức hoàn thiện chu trình học của một buổi: mục tiêu → ghi chú → từ vựng → bài tập → tự đánh giá. */
  function completeness(state, s) {
    const vocab = vocabOf(state, s).length;
    const ex = state.exercises.filter((e) => e.sessionId === s.id);
    const r = s.reflection || {};
    const steps = [
      { id: 'goal', label: 'Mục tiêu buổi học', done: !!(s.goal || '').trim(), tab: 'lesson' },
      { id: 'lesson', label: 'Nội dung bài học', done: !!(s.lesson?.content || s.material?.content || '').trim() || (s.attachments || []).length > 0, tab: 'lesson' },
      { id: 'notes', label: 'Ghi chú', done: !!((s.notes?.main || '') + (s.notes?.cues || '')).trim(), tab: 'notes' },
      { id: 'vocab', label: `Từ vựng mới (${vocab})`, done: vocab > 0, tab: 'vocab' },
      { id: 'exercises', label: `Bài tập (${ex.filter((e) => e.status === 'done').length}/${ex.length})`, done: ex.length > 0 && ex.every((e) => e.status === 'done'), tab: 'exercises' },
      { id: 'reflection', label: 'Tự đánh giá cuối buổi', done: !!(r.learned || r.unclear || r.next || '').trim(), tab: 'reflection' },
    ];
    return { steps, done: steps.filter((x) => x.done).length, total: steps.length };
  }

  /** Từ vựng của buổi: gắn trực tiếp, hoặc cùng ngày mà chưa gắn buổi nào. */
  function vocabOf(state, s) {
    return state.vocab.filter((v) => v.sessionId === s.id || (!v.sessionId && v.date === s.date));
  }

  /** Bài chép chính tả của buổi (gắn trực tiếp; bài không có ngày nên không gom theo ngày như từ vựng). */
  function dictationsOf(state, s) {
    return (state.dictations || []).filter((d) => s && d.sessionId === s.id);
  }

  /** Buổi có ghi chú đến lượt tự kiểm tra lại. */
  function recallDue(state, today = U.todayISO()) {
    const out = [];
    for (const s of state.sessions) {
      if (s.status !== 'done') continue;
      if (!((s.notes?.cues || '') + (s.notes?.main || '')).trim()) continue;
      const recalls = s.recalls || [];
      if (recalls.length >= RECALL_STEPS.length) continue;
      const base = recalls.length ? recalls[recalls.length - 1] : s.date;
      const dueDate = U.addDays(base, RECALL_STEPS[recalls.length]);
      if (dueDate <= today) out.push({ session: s, dueDate, step: recalls.length + 1, of: RECALL_STEPS.length });
    }
    return U.sortBy(out, (x) => x.dueDate);
  }

  function markRecall(state, id, today = U.todayISO()) {
    const s = get(state, id);
    if (!s) return;
    s.recalls = [...(s.recalls || []), today];
  }

  TA.sessions = {
    RECALL_STEPS, blank, sorted, get, byDate, number, label, neighbors,
    upcoming, examOnly, studied, create, update, remove, generateSchedule, settlePast, completeness, vocabOf, dictationsOf, recallDue, markRecall,
  };
})(window.TA);
