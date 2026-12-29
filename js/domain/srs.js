/**
 * Ôn tập ngắt quãng: FSRS-6 mặc định (fsrs.js) hoặc SM-2; thẻ thêm lưu ở `item.cards[kind]` (chỉ vào hàng đợi khi reps > 0).
 * Nhật ký ôn (tối đa LOG_CAP): { t, c, g, i, p, r, k?, x? }.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const GRADES = [
    { id: 1, key: '1', label: 'Quên', tone: 'danger' },
    { id: 2, key: '2', label: 'Khó', tone: 'warn' },
    { id: 3, key: '3', label: 'Được', tone: 'good' },
    { id: 4, key: '4', label: 'Dễ', tone: 'info' },
  ];
  // Hai nút: Quên = 1, Nhớ = 3 (Được). Phím 2 hoặc 3 đều là "Nhớ" (quen tay từ chế độ 4 nút).
  const GRADES2 = [
    { id: 1, key: '1', keys: ['1'], label: 'Quên', tone: 'danger' },
    { id: 3, key: '2', keys: ['2', '3'], label: 'Nhớ', tone: 'good' },
  ];
  const MATURE_DAYS = 21;       // thẻ “vững”: khoảng ôn ≥ 21 ngày
  const ENCOUNTER_TARGET = 10;  // Webb (2007): ~10 lần gặp cho mức tăng đáng kể
  /** Giới hạn nhật ký ôn: hằng số duy nhất (nâng khi dữ liệu học chuyển khỏi localStorage). */
  const LOG_CAP = 5000;
  /** Thẻ “Quên” quay lại sau 5–10 thẻ khác trong cùng lượt (successive relearning). */
  const RELEARN_GAP = [5, 10];
  const EXTRA_KINDS = ['rev', 'listen', 'cloze', 'forms'];
  const EXTRA_LABELS = { rev: 'Việt → Anh', listen: 'Nghe → nghĩa', cloze: 'Điền từ vào câu', forms: 'Dạng từ' };

  const algorithms = {};
  function register(id, impl) { algorithms[id] = { id, ...impl }; }

  function newSrs(today = U.todayISO()) {
    return { due: today, interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null, seen: 1, introduced: null };
  }

  // ---------- SM-2 ----------
  register('sm2', {
    label: 'SM-2 (SuperMemo 2)',
    schedule(s, grade, today) {
      const q = { 1: 1, 2: 3, 3: 4, 4: 5 }[grade];
      let { ease = 2.5, reps = 0, interval = 0, lapses = 0 } = s;
      const prev = Math.max(1, interval);
      if (q < 3) {
        reps = 0;
        interval = 1;
        lapses += 1;
      } else {
        ease = Math.max(1.3, ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
        let good = reps === 0 ? 1 : reps === 1 ? 6 : Math.round(prev * ease);
        // “Được” luôn dài hơn “Khó”; “Dễ” dựa trên good đã nâng nên luôn dài hơn “Được”
        if (reps > 0) good = Math.max(good, Math.max(prev + 1, Math.round(prev * 1.2)) + 1);
        if (grade === 2) interval = reps === 0 ? 1 : Math.max(prev + 1, Math.round(prev * 1.2));
        else if (grade === 3) interval = good;
        else interval = reps === 0 ? 4 : Math.round(good * 1.3); // “Dễ”: bỏ qua bước 1 ngày (lựa chọn thiết kế)
        if (grade === 4) interval = Math.max(interval, good + 1);
        reps += 1;
      }
      interval = Math.max(1, interval);
      return {
        ...s, ease: Math.round(ease * 100) / 100, reps, interval, lapses,
        due: U.addDays(today, interval), last: today, seen: (s.seen || 1) + 1,
        introduced: s.introduced || today,
      };
    },
  });

  function algo(state) {
    const id = state?.settings?.srsAlgorithm;
    return algorithms[id] || algorithms.sm2;
  }
  const fsrs = () => TA.fsrs || null;
  const schedOpts = (state) => (fsrs() ? fsrs().optsOf(state && state.settings) : {});

  // ---------- Nút chấm ----------
  /** Các nút chấm theo cài đặt: 2 nút (Quên/Nhớ, mặc định) hoặc 4 nút. */
  const gradeButtons = (settings) => (Number(settings && settings.gradeButtons) === 4 ? GRADES : GRADES2);
  /** Điểm của một phím: chế độ 2 nút và lượt học lại dùng 1 = Quên, 2/3 = Nhớ; 4 nút dùng 1–4. */
  function gradeForKey(key, settings, relearn = false) {
    const set = relearn ? GRADES2 : gradeButtons(settings);
    const g = set.find((x) => (x.keys || [x.key]).includes(String(key)));
    return g ? g.id : null;
  }
  /** Vị trí chèn lại thẻ vừa “Quên”: sau 5–10 thẻ khác (ít hơn thì cuối lượt). rand ∈ [0, 1). */
  function reinsertAt(idx, length, rand = Math.random()) {
    const [lo, hi] = RELEARN_GAP;
    const gap = lo + Math.min(hi - lo, Math.floor(rand * (hi - lo + 1)));
    return Math.min(length, idx + 1 + gap);
  }

  // ---------- Thẻ ----------
  const kindOf = (c) => (c && EXTRA_KINDS.includes(c.kind) ? c.kind : 'main');
  /** Lịch của một thẻ (thẻ chính hoặc thẻ thêm); null nếu thẻ thêm chưa được tạo. */
  const srsOf = (item, kind = 'main') => (kind === 'main' ? item.srs : (item.cards && item.cards[kind]) || null);

  /** Xem trước khoảng ôn của 4 mức: { 1: 1, 2: 3, 3: 6, 4: 9 }. card: từ vựng hoặc mục hàng đợi (thẻ thêm). */
  function preview(card, state, today = U.todayISO()) {
    const a = algo(state);
    const base = fsrs() ? fsrs().withMemory(state, card) : (card.srs || newSrs(today));
    const opts = schedOpts(state);
    const out = {};
    for (const g of GRADES) out[g.id] = a.schedule(base || newSrs(today), g.id, today, opts).interval;
    return out;
  }

  const isNew = (c) => !c.srs || (c.srs.reps === 0 && !c.srs.last);
  const isDue = (c, today = U.todayISO()) => !isNew(c) && c.srs.due <= today;
  const isMature = (c) => !isNew(c) && c.srs.interval >= MATURE_DAYS;
  function status(c) {
    if (isNew(c)) return { id: 'new', label: 'Mới', chip: 'chip--info' };
    if (isMature(c)) return { id: 'mature', label: 'Vững', chip: 'chip--accent' };
    if (c.srs.reps === 0) return { id: 'relearn', label: 'Học lại', chip: 'chip--warn' };
    return { id: 'learning', label: 'Đang nhớ', chip: '' };
  }

  /** Loại thẻ thêm đang bật trong cài đặt, hoặc null. */
  const extraKind = (state) => (EXTRA_KINDS.includes(state?.settings?.extraCard) ? state.settings.extraCard : null);
  /** Môi trường mặc định (thẻ nghe cần bản ghi hoặc giọng tiếng Anh trên máy). */
  const defaultEnv = () => (TA.speech && TA.speech.env ? TA.speech.env() : { localVoice: false });
  /** Mục hàng đợi của thẻ thêm: bản sao của từ với lịch riêng (thẻ chưa tạo thì lịch mới). */
  function extraRef(item, kind, today) {
    return { ...item, kind, key: `${item.id}:${kind}`, srs: srsOf(item, kind) || newSrs(today) };
  }
  /**
   * Thẻ thêm của từ (đang bật và dùng được), hoặc null. Thẻ chưa tạo chỉ mở sau lần nhớ được đầu tiên
   * của thẻ chính (reps > 0) và không mở cùng ngày thẻ chính vừa ôn.
   */
  function extraFor(item, kind, today, env) {
    if (!kind || !TA.vocab || !TA.vocab.extraOk(item, kind, env)) return null;
    if (srsOf(item, kind)) return extraRef(item, kind, today);
    const m = item.srs;
    if (!m || !m.last || !(m.reps > 0) || m.last >= today) return null;
    return extraRef(item, kind, today);
  }

  /** Số thẻ mới (thẻ chính và thẻ thêm) đã bắt đầu học hôm nay. */
  function introducedToday(state, today = U.todayISO()) {
    let n = 0;
    for (const c of state.vocab) {
      if (c.srs && c.srs.introduced === today) n += 1;
      if (c.cards) for (const k of EXTRA_KINDS) if (c.cards[k] && c.cards[k].introduced === today) n += 1;
    }
    return n;
  }

  /**
   * Số lượt ôn thẻ đến hạn đã làm hôm nay (theo nhật ký ôn): không tính thẻ mới (p = 0), lượt học lại trong lượt
   * và "Luyện thêm". Giới hạn lượt ôn mỗi ngày trừ đi số này, để phần tồn đọng chia ra nhiều ngày.
   */
  function reviewsToday(state, today = U.todayISO()) {
    const from = U.parseISO(today).getTime();
    const to = U.parseISO(U.addDays(today, 1)).getTime();
    const log = state.reviewLog || [];
    let n = 0;
    for (const r of log) if (r && r.t >= from && r.t < to && !r.r && !r.x && r.p > 0) n += 1;
    return n;
  }

  /**
   * Hàng đợi ôn:
   *  - thẻ đến hạn (thẻ chính và thẻ thêm): sắp theo hạn (cũ trước)
   *  - thẻ mới: từ mới giữ theo khối ngày/buổi học (Brunmair & Richter, 2019: trộn lẫn
   *    không có lợi — thậm chí bất lợi — khi học từ vựng), rồi thẻ thêm mới; giới hạn mỗi ngày tính theo thẻ.
   * opts.env: { localVoice } cho thẻ nghe (mặc định hỏi TA.speech).
   */
  function buildQueue(state, { today = U.todayISO(), filter = null, ignoreLimits = false, env = null } = {}) {
    const st = state.settings;
    let cards = state.vocab.filter((c) => !c.suspended);
    if (filter) cards = cards.filter(filter);
    const kind = extraKind(state);
    const extras = [];
    if (kind) {
      const e = env || defaultEnv();
      for (const c of cards) {
        const ref = extraFor(c, kind, today, e);
        if (ref) extras.push(ref);
      }
    }
    const dueAll = U.sortBy([...cards.filter((c) => isDue(c, today)), ...extras.filter((c) => isDue(c, today))],
      (c) => `${c.srs.due}|${c.date}|${kindOf(c) === 'main' ? 0 : 1}`);
    const newLeft = ignoreLimits ? Infinity : Math.max(0, st.dailyNewLimit - introducedToday(state, today));
    // Thẻ mới chưa có nghĩa chưa vào ôn (mặt sau trống thì không tự chấm được); thêm nghĩa là vào hàng đợi
    const newMain = U.sortBy(cards.filter((c) => isNew(c) && c.date <= today && String(c.meaning || '').trim()),
      (c) => `${c.date}|${c.sessionId || ''}|${c.createdAt || ''}`);
    const newExtra = U.sortBy(extras.filter(isNew), (c) => `${c.date}|${c.createdAt || ''}`);
    const fresh = [...newMain, ...newExtra].slice(0, newLeft);
    // "Lượt ôn tối đa mỗi ngày": lượt đã ôn hôm nay trừ vào giới hạn (như thẻ mới trừ introducedToday)
    const reviewLeft = ignoreLimits ? Infinity : Math.max(0, (st.dailyReviewLimit ?? Infinity) - reviewsToday(state, today));
    const due = dueAll.slice(0, reviewLeft);
    return { due, fresh, totalDue: dueAll.length, totalNew: newMain.length + newExtra.length };
  }

  /** Ghi một lượt trả lời vào thẻ + nhật ký + tổng hợp theo ngày. opts.kind: loại thẻ ('main' mặc định). */
  function answer(state, cardId, grade, { today = U.todayISO(), relearn = false, seconds = 0, kind = 'main', practice = false } = {}) {
    const item = state.vocab.find((c) => c.id === cardId);
    if (!item) return null;
    const k = EXTRA_KINDS.includes(kind) ? kind : 'main';
    const srs = srsOf(item, k) || newSrs(today); // thẻ thêm: tạo ở lượt trả lời đầu tiên
    const ref = { id: item.id, kind: k, srs };
    const wasNew = isNew(ref);
    const prevIvl = srs.interval || 0;
    const F = fsrs();
    let next;
    if (!relearn) {
      const a = algo(state);
      const opts = schedOpts(state);
      const base = F ? F.withMemory(state, ref) : srs;
      next = a.schedule(base, grade, today, opts);
      // SM-2 xếp lịch nhưng trạng thái nhớ FSRS vẫn được theo dõi: đổi thuật toán không mất gì, luôn có "khả năng nhớ"
      if (F && a.id !== 'fsrs') Object.assign(next, F.memory(base, grade, today, opts));
    } else {
      next = { ...srs, seen: (srs.seen || 1) + 1 };
      // Học lại ngay sau lượt chính cùng ngày (hoặc đồng hồ lùi khi bay sang Tây): FSRS dùng công thức trong ngày; lịch không đổi
      if (F && !practice && srs.last && srs.last >= today) Object.assign(next, F.sameDay(srs, grade, schedOpts(state)));
    }
    if (k === 'main') item.srs = next;
    else (item.cards || (item.cards = {}))[k] = next;

    const entry = { t: Date.now(), c: cardId, g: grade, i: next.interval, p: prevIvl, r: relearn ? 1 : 0 };
    if (k !== 'main') entry.k = k;
    if (practice) entry.x = 1;
    state.reviewLog.push(entry);
    if (state.reviewLog.length > LOG_CAP) state.reviewLog.splice(0, state.reviewLog.length - LOG_CAP);

    const d = state.daily[today] || (state.daily[today] = { rv: 0, ag: 0, nw: 0, sec: 0 });
    d.rv += 1;
    if (grade === 1) d.ag += 1;
    if (wasNew && !relearn) d.nw += 1;
    d.sec += Math.round(seconds);
    return item;
  }

  const banSao = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const luotCuoi = (state, id) => { for (let i = state.reviewLog.length - 1; i >= 0; i--) if (state.reviewLog[i].c === id) return i; return -1; };
  const khoaLuot = (r) => (r ? [r.t, r.g, r.i, r.p, r.r, r.k].join('|') : '');

  /** Lượt chấm gần nhất của thẻ (theo loại) là "Quên": đang học lại, công thức trong ngày cho 100% nhưng nói vậy là sai với người học. */
  function justForgot(state, cardId, kind = 'main') {
    const log = state.reviewLog || [];
    for (let i = log.length - 1; i >= 0; i--) if (log[i].c === cardId && (log[i].k || 'main') === kind) return log[i].g === 1;
    return false;
  }

  /** Ảnh chụp trước khi chấm một thẻ, để undo() trả lại (chấm nhầm Quên thành Nhớ thì lịch lệch hàng tuần). */
  function mark(state, cardId, { today = U.todayISO() } = {}) {
    const item = state.vocab.find((c) => c.id === cardId);
    if (!item) return null;
    return { id: cardId, today, srs: banSao(item.srs), cards: banSao(item.cards), daily: banSao(state.daily[today]), last: khoaLuot(state.reviewLog[luotCuoi(state, cardId)]) };
  }

  /**
   * Bỏ lượt chấm vừa rồi: thẻ, số liệu ngày, nhật ký về như lúc mark(). Chỉ làm khi đó còn là lượt cuối của cả nhật ký và thẻ chưa bị chấm
   * thêm (cửa sổ khác); không thì trả false, không đổi gì.
   */
  function undo(state, m) {
    const item = m && state.vocab.find((c) => c.id === m.id);
    const at = item ? luotCuoi(state, m.id) : -1;
    if (at < 0 || at !== state.reviewLog.length - 1) return false;
    let before = at - 1;
    while (before >= 0 && state.reviewLog[before].c !== m.id) before -= 1;
    if (khoaLuot(state.reviewLog[at]) === m.last || khoaLuot(state.reviewLog[before]) !== m.last) return false;
    state.reviewLog.pop();
    item.srs = banSao(m.srs);
    if (m.cards === undefined) delete item.cards; else item.cards = banSao(m.cards);
    if (m.daily === undefined) delete state.daily[m.today]; else state.daily[m.today] = banSao(m.daily);
    return true;
  }

  /** Dự báo số thẻ đến hạn trong N ngày tới (thẻ quá hạn dồn vào hôm nay), gồm thẻ thêm đang bật. */
  function forecast(state, days = 14, today = U.todayISO()) {
    const out = Array.from({ length: days }, (_, i) => ({ date: U.addDays(today, i), count: 0 }));
    const kind = extraKind(state);
    const env = kind ? defaultEnv() : null;
    const add = (s) => {
      const k = Math.max(0, U.diffDays(today, s.due));
      if (k < days) out[k].count += 1;
    };
    for (const c of state.vocab) {
      if (c.suspended) continue;
      if (!isNew(c)) add(c.srs);
      const ex = kind && srsOf(c, kind);
      if (ex && ex.last && TA.vocab && TA.vocab.extraOk(c, kind, env)) add(ex);
    }
    return out;
  }

  /** Tỉ lệ nhớ đúng thực tế (không tính thẻ mới) trong N ngày gần nhất. */
  function retention(state, days = 30) {
    const since = Date.now() - days * 86400000;
    const rows = state.reviewLog.filter((r) => r.t >= since && r.p > 0 && !r.r);
    if (rows.length < 5) return null;
    const ok = rows.filter((r) => r.g > 1).length;
    return { pct: Math.round((ok / rows.length) * 1000) / 10, n: rows.length };
  }

  /** Số lần gặp từ: thẻ chính (tính cả lúc thêm từ) cộng các lượt ôn của thẻ thêm. */
  function encounters(item) {
    let n = (item.srs && item.srs.seen) || 1;
    if (item.cards) for (const k of EXTRA_KINDS) if (item.cards[k]) n += Math.max(0, (item.cards[k].seen || 1) - 1);
    return n;
  }

  /** Khả năng nhớ bây giờ (0–1, FSRS) của thẻ chính hoặc thẻ thêm; null khi thẻ chưa ôn lần nào. */
  function recall(state, item, kind = 'main', today = U.todayISO()) {
    const s = srsOf(item, kind);
    if (!s || !s.last || !fsrs()) return null;
    return fsrs().recall(state, { id: item.id, kind, srs: s }, today);
  }

  TA.srs = {
    GRADES, GRADES2, MATURE_DAYS, ENCOUNTER_TARGET, LOG_CAP, RELEARN_GAP, EXTRA_KINDS, EXTRA_LABELS,
    algorithms, register, algo, newSrs, preview, isNew, isDue, isMature, status, introducedToday, reviewsToday,
    gradeButtons, gradeForKey, reinsertAt, kindOf, srsOf, extraKind, extraFor,
    buildQueue, answer, justForgot, mark, undo, forecast, retention, encounters, recall,
  };
})(window.TA);
