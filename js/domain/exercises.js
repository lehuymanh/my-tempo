/** Bài tập, kết quả, dự đoán % đúng và sổ lỗi sai (gồm mức tự tin để đánh dấu lỗi hypercorrection). */
(function (TA) {
  'use strict';

  const U = TA.util;

  function add(state, data) {
    const now = new Date().toISOString();
    const ex = {
      id: data.id || U.uid('ex'),
      date: data.date || U.todayISO(),
      sessionId: data.sessionId || null,
      title: (data.title || '').trim(),
      kind: data.kind || 'homework',
      scope: data.scope || '5',
      total: data.total ?? null,
      correct: data.correct ?? null,
      predicted: data.predicted ?? null,
      minutes: data.minutes ?? null,
      listening: data.listening ?? null,
      reading: data.reading ?? null,
      status: data.status || 'todo',
      doneAt: data.doneAt || null,       // ngày thực sự làm xong (date = ngày giao/ngày buổi học)
      dueDate: data.dueDate || '',
      note: (data.note || '').trim(),
      mistakes: data.mistakes || [],
      createdAt: now,
      updatedAt: now,
    };
    state.exercises.push(ex);
    return ex;
  }

  function update(state, id, patch) {
    const ex = state.exercises.find((e) => e.id === id);
    if (!ex) return null;
    Object.assign(ex, patch, { updatedAt: new Date().toISOString() });
    return ex;
  }

  function remove(state, id) {
    state.exercises = state.exercises.filter((e) => e.id !== id);
  }

  const get = (state, id) => state.exercises.find((e) => e.id === id) || null;

  /** Ngày tính hoạt động của bài đã làm: ngày làm xong, dữ liệu cũ thì lấy ngày giao. */
  const doneDay = (ex) => ex.doneAt || ex.date;

  /**
   * Khoá xếp "làm gần đây nhất": ngày làm, rồi giờ của lần làm cuối (hai đề cùng ngày thì đề làm sau đứng sau).
   * `date` của bài là ngày giao hoặc ngày của gói đề nên không dùng để xếp.
   */
  function doneKey(ex) {
    const runs = Array.isArray(ex.attempts) ? ex.attempts : [];
    let at = '';
    for (const a of runs) if (a && typeof a.at === 'string' && a.at > at) at = a.at;
    return `${doneDay(ex) || ''} ${at}`;
  }

  /** Số phút ước tính cho bài đã làm mà không có thời gian đo được. */
  const DEFAULT_EX_MIN = 10;
  const ATTEMPT_CAP_MIN = 180;
  const dayOfAt = (x) => { if (typeof x !== 'string') return ''; if (U.isISODate(x)) return x; const t = new Date(x); return Number.isNaN(t.getTime()) ? '' : U.toISO(t); };
  /** Phút thật của một lần làm, có trần: đề để mở qua đêm không tính thành nhiều giờ (trần theo số câu, tối đa 3 giờ). */
  function attemptMinutes(a) {
    const sec = Number(a && a.seconds) || 0;
    if (!(sec > 0)) return 0;
    const cap = Math.min(ATTEMPT_CAP_MIN, Math.max(10, (Number(a.total) || 0) * 1.5));
    return Math.min(sec / 60, cap);
  }
  /**
   * Số phút học của một bài trong các ngày `inWin(iso)`: cộng thời gian thật của các lần làm rơi vào các ngày đó;
   * không có lần nào đo được thì ước tính 10 phút như trước.
   */
  function studyMinutes(ex, inWin) {
    let m = 0;
    for (const a of Array.isArray(ex.attempts) ? ex.attempts : []) if (a && inWin(dayOfAt(a.at))) m += attemptMinutes(a);
    return m > 0 ? m : DEFAULT_EX_MIN;
  }

  /** % đúng; null khi chưa chấm (chưa có số câu đúng, vd. đề chưa có đáp án). */
  function accuracy(ex) {
    if (ex.kind === 'mock' && ex.listening != null && ex.reading != null && !ex.total) return null;
    if (ex.correct == null || ex.correct === '') return null;
    return U.pct(Number(ex.correct) || 0, Number(ex.total) || 0);
  }

  /** Tổng điểm đề thi thử: chỉ khi có đủ cả Listening và Reading. */
  function mockTotal(ex) {
    if (ex.listening == null || ex.reading == null) return null;
    return (Number(ex.listening) || 0) + (Number(ex.reading) || 0);
  }

  function newMistake(data = {}) {
    return {
      id: U.uid('m'),
      q: (data.q || '').trim(),          // câu số / nội dung câu hỏi
      errorType: data.errorType || 'vocab',
      chosen: (data.chosen || '').trim(),
      answer: (data.answer || '').trim(), // đáp án đúng
      why: (data.why || '').trim(),       // vì sao đúng (tự giải thích)
      confident: !!data.confident,        // đã rất chắc chắn khi chọn sai
      fixed: !!data.fixed,                // đã làm lại đúng
      fixedAt: data.fixedAt || null,      // ISO thời điểm đánh dấu đã sửa (bản cũ không có → null)
      cardId: data.cardId || null,
    };
  }

  // ---------- Chấm bài làm trong ứng dụng (dùng chung cho quiz, danh sách bài, khởi động) ----------
  const LETTERS = ['A', 'B', 'C', 'D'];
  const qById = (ex, id) => (ex.questions || []).find((x) => x.id === id);
  const keyIdx = (q) => (q && q.answer ? LETTERS.indexOf(String(q.answer).toUpperCase()) : -1);
  /** true/false theo đáp án hiện tại; null khi câu chưa có đáp án. */
  const gradeOf = (q, chosen) => (keyIdx(q) >= 0 ? chosen === keyIdx(q) : null);

  /** Lần làm chính gần nhất (không tính lần ghi trên giấy) và các lần làm lại sau nó. */
  function latestRun(ex) {
    const atts = ex.attempts || [];
    const from = atts.map((a) => !a.retry && !a.paper).lastIndexOf(true);
    return from < 0 ? [] : atts.slice(from);
  }

  /** Số câu đã làm mà kết quả chấm sẽ khác nếu chấm theo đáp án hiện tại (có đáp án mới, đổi hoặc bị rút lại). */
  function staleCount(ex) {
    const ids = new Set();
    for (const a of latestRun(ex)) {
      for (const [qid, x] of Object.entries(a.answers || {})) {
        if (gradeOf(qById(ex, qid), x.chosen) !== (x.correct ?? null)) ids.add(qid);
      }
    }
    return ids.size;
  }

  // ---------- Sổ lỗi sai từ bài làm trong ứng dụng (dùng chung cho quiz.js và màn thi exam.js) ----------
  // Bỏ dấu markdown nhưng giữ chỗ trống ___, dấu = và mũi tên -> (giống content-sync.js)
  const plain = (md) => String(md || '').replace(/\*\*?|==|`|^#+\s*|^>\s*/gm, '').replace(/\s+/g, ' ').trim();
  /** "(B) until": chữ cái và nội dung lựa chọn i; i < 0 (bỏ trống) thì rỗng. */
  const optLabel = (q, i) => (i >= 0 ? `(${LETTERS[i]})${q.options && q.options[i] ? ` ${q.options[i]}` : ''}` : '');
  const qNo = (ex, q) => q.no ?? ex.questions.indexOf(q) + 1;

  // Câu chứa chỗ trống “(131)” trong đoạn văn, để lỗi sai Part 6 còn ngữ cảnh
  function blankLine(text, no) {
    const t = plain(text);
    const i = no == null ? -1 : t.indexOf(`(${no})`);
    if (i < 0) return '';
    let a = i; while (a > 0 && !/[.!?]/.test(t[a - 1])) a -= 1;
    let b = i + String(no).length + 2; while (b < t.length && !/[.!?]/.test(t[b])) b += 1;
    return t.slice(Math.max(a, i - 120), Math.min(b + 1, i + 140)).trim();
  }

  /** Nhãn câu trong sổ lỗi sai: "Câu 101: đề…", câu Part 6 lấy câu có chỗ trống trong đoạn văn. */
  function mistakeLabel(ex, q) {
    const psg = q.passage ? (ex.passages || []).find((p) => p.id === q.passage) : null;
    const text = plain(q.prompt)
      || (psg && psg.text ? blankLine(psg.text, q.no) || `(đoạn văn: ${psg.title || psg.id})` : '(câu nghe)');
    return `Câu ${qNo(ex, q)}: ${text}`;
  }

  /** Cập nhật sổ lỗi sai từ các câu đã chấm (dùng chung cho kết thúc bài và chấm lại). */
  function applyMistakes(s, e, answers) {
    e.mistakes = e.mistakes || [];
    for (const [qid, a] of Object.entries(answers)) {
      if (a.correct == null) continue;
      const q = qById(e, qid);
      if (!q) continue;
      const existing = e.mistakes.find((m) => m.qid === qid);
      const prev = existing && { answer: existing.answer, explain: existing.explain };
      // Phần của đề luôn lấy theo đáp án hiện tại; `why` là lời tự giải thích của người học
      const key = { answer: optLabel(q, keyIdx(q)) };
      const explain = plain(q.explain);
      if (existing && ('explain' in existing || !existing.why)) key.explain = explain;
      if (!a.correct) {
        const data = { chosen: optLabel(q, a.chosen), confident: !!a.confident, fixed: false, fixedAt: null, drillStreak: 0, ...key };
        if (existing) {
          Object.assign(existing, data);
          delete existing.voided;
        } else {
          // Loại lỗi mặc định theo Part của câu (bài trộn nhiều Part), không có thì theo phạm vi bài
          const errorType = q.errorType || TA.toeic.defaultErrorType(q.part ?? e.scope);
          e.mistakes.push({
            ...newMistake({ q: mistakeLabel(e, q), errorType, why: '', ...data }),
            qid,
            explain,
            drillStreak: 0,
          });
        }
      } else if (existing) {
        // Đúng lại → đã sửa; giữ fixedAt cũ nếu đã sửa từ trước
        Object.assign(existing, key, { fixed: true, fixedAt: existing.fixedAt || new Date().toISOString() });
      }
      if (existing) refreshCard(s, existing, prev);
    }
  }

  /**
   * Chấm lại: lỗi ghi từ chính lựa chọn ở lần làm chính mà theo đáp án hiện tại không còn sai
   * (đáp án đổi thành lựa chọn đó, hoặc bị rút lại) thì bạn chưa từng sai câu này.
   * Gỡ khỏi sổ; lỗi đã có lời tự giải thích hoặc thẻ ôn thì giữ, đánh dấu `voided` (không tính là lỗi).
   */
  function voidMistakes(s, e, answers) {
    e.mistakes = (e.mistakes || []).filter((m) => {
      const x = m.qid && answers[m.qid];
      const q = x && qById(e, m.qid);
      if (!q || x.correct === false || m.chosen !== optLabel(q, x.chosen)) return true;
      const kept = !!(m.why || '').trim() || (!!m.cardId && s.vocab.some((v) => v.id === m.cardId));
      if (kept) Object.assign(m, { voided: true, fixed: true });
      return kept;
    });
  }

  /** Số câu đúng / số câu đã chấm của một lần làm; correct null khi chưa câu nào được chấm. */
  const scoreOf = (answers) => {
    const graded = Object.values(answers).filter((a) => a.correct != null);
    return { correct: graded.length ? graded.filter((a) => a.correct).length : null, total: graded.length };
  };

  /**
   * Chấm lại lần làm chính gần nhất (và các lần làm lại sau nó) theo đáp án hiện tại (sửa `state` tại chỗ,
   * gọi trong TA.store.update). Trả về lần làm chính, hoặc null khi bài chưa có lần làm trong ứng dụng.
   */
  function regrade(s, exId) {
    const e = get(s, exId);
    const run = e ? latestRun(e) : [];
    if (!run.length) return null;
    for (const a of run) {
      for (const [qid, x] of Object.entries(a.answers || {})) x.correct = gradeOf(qById(e, qid), x.chosen);
      Object.assign(a, scoreOf(a.answers || {}));
      if (a === run[0]) voidMistakes(s, e, a.answers || {});
      applyMistakes(s, e, a.answers || {});
    }
    const main = run[0];
    Object.assign(e, {
      status: 'done', correct: main.correct, total: main.total || null,
      doneAt: e.doneAt || U.toISO(new Date(main.at)),
    });
    return main;
  }

  /** Số lỗi còn tính trong sổ (bỏ lỗi đã huỷ vì đáp án đổi). */
  const mistakeCount = (ex) => (ex.mistakes || []).filter((m) => !m.voided).length;

  /**
   * Danh sách phẳng mọi lỗi sai kèm bài tập gốc. `scope` là Part của câu hỏi (trường `part`),
   * không có thì lấy phạm vi của bài. Lỗi đã huỷ vì đáp án đổi (`voided`) chỉ có khi `voided: true`.
   */
  function allMistakes(state, { voided = false } = {}) {
    const out = [];
    for (const ex of state.exercises) {
      for (const m of ex.mistakes || []) {
        if (m.voided && !voided) continue;
        const q = m.qid ? qById(ex, m.qid) : null;
        out.push({ ...m, exercise: ex, scope: String(q && q.part != null ? q.part : ex.scope) });
      }
    }
    return U.sortBy(out, (m) => doneKey(m.exercise), -1);
  }

  /** Lỗi còn đủ điều kiện đưa vào lượt ôn xoáy: chưa sửa và chưa bị huỷ vì đáp án đổi. */
  const mistakeDrillEligible = (m) => !!m && !m.fixed && !m.voided;

  /**
   * Hàng đợi ôn xoáy lỗi sai (Mistake Drill): lọc lỗi chưa sửa theo bộ lọc hiện tại,
   * xếp ưu tiên: (0) rất chắc mà sai chưa ôn hôm nay → (1) chưa đúng ngày nào →
   * (2) đã đúng 1 ngày trước hôm nay (sẵn sàng chốt 2/2) → (3) còn lại, rồi ngày bài mới nhất trước.
   * `exId`: chỉ lỗi của một bài (Sổ lỗi sai lọc theo đề, nút "Lỗi của đề này" ở trang Đề & sách).
   */
  function mistakeDrillQueue(state, { type = '', scope = '', exId = '', confident = false, undrilled = false, limit = 10, today = U.todayISO() } = {}) {
    const sc = scope ? String(scope) : '';
    let list = allMistakes(state).filter(mistakeDrillEligible);
    if (exId) list = list.filter((m) => m.exercise.id === exId);
    if (type) list = list.filter((m) => m.errorType === type);
    if (sc) list = list.filter((m) => m.scope === sc || String(m.exercise.scope) === sc);
    if (confident) list = list.filter((m) => !!m.confident);
    if (undrilled) list = list.filter((m) => !(Number(m.drillCount) > 0));
    const rank = (m) => {
      const streak = Number(m.drillStreak) || 0;
      if (m.confident && !(m.drillLastAt && m.drillLastAt >= today)) return 0;
      if (!(streak > 0)) return 1;
      if (streak === 1 && m.drillLastAt && m.drillLastAt < today) return 2;
      return 3;
    };
    list = [...list].sort((a, b) => rank(a) - rank(b) || doneKey(b.exercise).localeCompare(doneKey(a.exercise)));
    if (limit != null) list = list.slice(0, Math.max(0, Number(limit) || 0));
    return list.map((m) => ({ ...m, question: m.qid ? (qById(m.exercise, m.qid) || null) : null }));
  }

  /**
   * Ghi nhận một lần ôn xoáy cho lỗi `mId` của bài `exId` (gọi trong TA.store.update).
   * Trả lời đúng ở 2 ngày khác nhau (`drillStreak >= 2`) tự đánh dấu `fixed = true`.
   * Làm đúng lặp lại trong cùng ngày chỉ tăng `drillCount`, không cộng đúp thành 2 ngày.
   */
  function recordMistakeDrill(state, exId, mId, { correct, today = U.todayISO() } = {}) {
    const ex = get(state, exId);
    const m = ex && (ex.mistakes || []).find((x) => x.id === mId);
    if (!m) return null;
    m.drillCount = (Number(m.drillCount) || 0) + 1;
    const prevStreak = Number(m.drillStreak) || 0;
    if (correct === true) {
      if (m.drillLastAt && m.drillLastAt >= today && prevStreak >= 1) {
        m.drillStreak = prevStreak;
        return { m, sameDay: true, mastered: !!m.fixed, streak: m.drillStreak };
      }
      m.drillStreak = prevStreak + 1;
      m.drillLastAt = today;
      if (m.drillStreak >= 2) { m.fixed = true; if (!m.fixedAt) m.fixedAt = new Date().toISOString(); }
      return { m, sameDay: false, mastered: !!m.fixed, streak: m.drillStreak };
    }
    m.drillStreak = 0;
    m.drillLastAt = today;
    m.fixed = false;
    m.fixedAt = null; // sai lại thì bỏ mốc đã sửa
    return { m, sameDay: false, mastered: false, streak: 0 };
  }

  /**
   * Thẻ ôn tạo từ lỗi sai đi theo đáp án mới của đề. `prev` = { answer, explain } của lỗi trước khi cập nhật.
   * Chỉ sửa trường còn đúng bằng giá trị cũ, nên chữ người học tự sửa trên thẻ được giữ.
   */
  function refreshCard(state, m, prev) {
    const card = m.cardId && state.vocab.find((v) => v.id === m.cardId);
    if (!card) return false;
    const patch = {};
    if (card.meaning === (prev.answer || '') && (m.answer || '') !== card.meaning) patch.meaning = m.answer || '';
    if (card.example === (prev.explain || '') && (m.explain || '') !== card.example) patch.example = m.explain || '';
    if (!Object.keys(patch).length) return false;
    Object.assign(card, patch, { updatedAt: new Date().toISOString() });
    if ('meaning' in patch) delete card.meaningLang;
    return true;
  }

  /** Tạo thẻ ôn tập từ một lỗi sai (lỗi được quay lại theo lịch ngắt quãng). */
  function mistakeToCard(state, exId, mId) {
    const ex = get(state, exId);
    const m = ex && ex.mistakes.find((x) => x.id === mId);
    if (!m || (m.cardId && state.vocab.some((v) => v.id === m.cardId))) return null;
    const sc = TA.toeic.scopeChip(ex.scope);
    const card = TA.vocab.add(state, {
      word: m.q || `Câu sai — ${ex.title}`,
      meaning: m.answer,
      example: m.why || m.explain || '', // lời tự giải thích; chưa có thì dùng giải thích của đề
      note: `Từ bài: ${ex.title}`,
      tags: ['lỗi sai', sc.text],
      date: U.todayISO(),
      sessionId: ex.sessionId,
      source: { exerciseId: ex.id, mistakeId: m.id },
    });
    m.cardId = card.id;
    return card;
  }

  /**
   * Độ chính xác theo từng Part trong N ngày gần nhất. Bài 1 Part tính theo kết quả của bài;
   * bài nhiều Part (L, R, mix, full) tính từng câu theo `part` của câu hỏi, ở lần làm chính gần nhất.
   */
  function partStats(state, { days = 60, today = U.todayISO() } = {}) {
    const since = U.addDays(today, -days);
    const out = TA.toeic.PARTS.map((p) => ({ part: p, correct: 0, total: 0, n: 0 }));
    for (const ex of state.exercises) {
      if (ex.status !== 'done' || doneDay(ex) < since) continue;
      if (/^[1-7]$/.test(String(ex.scope))) {
        if (!ex.total || accuracy(ex) == null) continue; // bài chưa chấm không tính là 0%
        const row = out[Number(ex.scope) - 1];
        row.correct += Number(ex.correct) || 0;
        row.total += Number(ex.total) || 0;
        row.n += 1;
        continue;
      }
      // Chỉ dùng bài làm trong ứng dụng khi nó còn là kết quả của bài (không bị ghi đè bằng tay)
      const main = latestRun(ex)[0];
      if (!main || main.correct == null || ex.correct == null || Number(main.correct) !== Number(ex.correct)) continue;
      const seen = new Set();
      for (const [qid, x] of Object.entries(main.answers || {})) {
        const q = qById(ex, qid);
        const row = q && q.part != null ? out[Number(q.part) - 1] : null;
        if (!row || x.correct == null) continue;
        row.correct += x.correct ? 1 : 0;
        row.total += 1;
        seen.add(row);
      }
      for (const row of seen) row.n += 1;
    }
    return out.map((r) => ({ ...r, pct: U.pct(r.correct, r.total) }));
  }

  /** Độ lệch giữa dự đoán và thực tế (điểm %). Dương = tự tin quá mức. */
  function calibration(state) {
    const rows = state.exercises.filter((e) => e.status === 'done' && e.predicted != null && e.total && accuracy(e) != null);
    if (rows.length < 2) return null;
    const diffs = rows.map((e) => e.predicted - accuracy(e));
    const bias = U.sum(diffs) / diffs.length;
    return { bias: Math.round(bias * 10) / 10, n: rows.length };
  }

  /**
   * Lúc có điểm của đề thi thử: { day, at }. Không lấy `date` khi đã biết ngày làm: các đề trong một gói cùng một `date` (ngày
   * thêm gói). day: ngày làm xong; đề đã có điểm mà lần sau chỉ luyện vài Part (không có ước tính) thì là ngày của lần thi có
   * điểm, trừ khi người học đã tự sửa Ngày làm (doneAt không còn là ngày của lần luyện cuối). at: thời điểm của lần thi đó ('' khi điểm ghi tay), để xếp hai đề làm trong cùng một ngày.
   */
  function mockTime(ex) {
    const runs = Array.isArray(ex.attempts) ? ex.attempts : [];
    const scored = runs.filter((a) => a && typeof a.at === 'string' && ((a.exam && a.exam.listening != null) || (a.estimate && a.estimate.listening != null))).pop();
    const at = scored ? scored.at : '';
    const dayOf = (x) => { const t = new Date(x); return U.isISODate(x) ? x : Number.isNaN(t.getTime()) ? '' : U.toISO(t); };
    const last = runs[runs.length - 1];
    const later = scored && scored !== last && last && dayOf(last.at) === doneDay(ex);
    return { day: (later && dayOf(at)) || doneDay(ex), at };
  }

  /** Các đề thi thử có điểm, theo thứ tự làm (mới nhất ở cuối). */
  function mocks(state) {
    const key = (e) => { const { day, at } = mockTime(e); return `${day || ''} ${at}`; };
    return U.sortBy(state.exercises.filter((e) => e.kind === 'mock' && mockTotal(e) != null), key);
  }

  function pending(state, today = U.todayISO()) {
    return U.sortBy(state.exercises.filter((e) => e.status !== 'done'), (e) => e.dueDate || e.date)
      .map((e) => ({ ...e, overdue: !!e.dueDate && e.dueDate < today }));
  }

  /** Xoá bài này thì mất gì, một câu có số: "1 lần làm và 3 lỗi sai của bài cũng bị xoá." */
  function lossText(ex) {
    const runs = (ex.attempts || []).length, wrong = (ex.mistakes || []).filter((m) => !m.voided).length;
    const run = ex.examRun || ex.quizRun;
    const parts = [runs ? `${runs} lần làm` : '', wrong ? `${wrong} lỗi sai` : '', run ? 'lượt đang làm dở' : ''].filter(Boolean);
    if (!parts.length) return 'Bài này chưa có lần làm hay lỗi sai nào.';
    const text = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} và ${parts.at(-1)}` : parts[0];
    return `${text[0].toUpperCase()}${text.slice(1)} của bài cũng bị xoá.`;
  }

  TA.exercises = {
    add, update, remove, get, doneDay, doneKey, studyMinutes, accuracy, mockTotal, mockTime, newMistake, allMistakes, mistakeCount, mistakeToCard, refreshCard,
    mistakeDrillEligible, mistakeDrillQueue, recordMistakeDrill,
    qById, keyIdx, gradeOf, latestRun, staleCount, partStats, calibration, mocks, pending,
    optLabel, mistakeLabel, applyMistakes, voidMistakes, scoreOf, regrade, lossText,
  };
})(window.TA);
