/**
 * Ôn tập ngắt quãng: FSRS-6 mặc định (fsrs.js) hoặc SM-2; thẻ thêm và thẻ tầng lưu ở `item.cards[kind]`, mỗi loại một lịch.
 * Nhật ký ôn (tối đa LOG_CAP): { t, c, g, i, p, r, k?, x?, ms?, m?, late? }.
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
  const TIER_KINDS = ['context', 'produce']; // tầng 2, 3: tự mở theo lịch, không phải thẻ thêm người học chọn
  const ALL_KINDS = [...EXTRA_KINDS, ...TIER_KINDS];
  const EXTRA_LABELS = { rev: 'Việt → Anh', listen: 'Nghe → nghĩa', cloze: 'Điền từ vào câu', forms: 'Dạng từ', context: 'Chọn từ cho câu', produce: 'Gõ từ' };
  const TIER_OPEN_DAILY = 10;   // số thẻ tầng mới mỗi ngày, ngoài dailyNewLimit
  const UP_DEFAULTS = {
    onboarding15s: true, burySiblings: true, autoPauseNewAt: 40, leechLapses: 8, tiersEnabled: true, typingInTier3: true,
    teachMeHint: true, examBudgetMode: 'auto', vacationUntil: '', easyDays: [], lookupInline: true, slashReading: false,
  };
  const INTRO_GAP = 3;          // số mục tối thiểu giữa màn làm quen và lần hỏi đầu
  const LATE_DAYS = 7;          // trễ quá số ngày này là giỏ “trễ lâu”
  const LATE_PER_DAY = 20;      // số thẻ “trễ lâu” mỗi ngày
  const WRONG_DAYS = 14;        // lựa chọn sai trong ngần này ngày được ôn trước khi sắp thi
  const FACE_RANK = { main: 0, context: 1, produce: 2 }; // thẻ thêm đứng sau cùng
  const ANSWER_MODES = ['flip', 'mc', 'type', 'listen', 'teach'];
  const MARK_FIELDS = ['leech', 'introDone', 'wrongChoices', 'tier'];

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

  /** settings.vocabUpgrade đủ khoá; thiếu hoặc sai kiểu thì về mặc định. */
  function up(state) {
    const raw = state?.settings?.vocabUpgrade || {};
    const out = {};
    for (const [k, d] of Object.entries(UP_DEFAULTS)) {
      const v = raw[k];
      out[k] = typeof v === typeof d && Array.isArray(v) === Array.isArray(d) ? v : d;
    }
    const int = (v, lo, hi, d) => (Number.isFinite(v) ? U.clamp(Math.round(v), lo, hi) : d);
    out.autoPauseNewAt = int(out.autoPauseNewAt, 0, 500, UP_DEFAULTS.autoPauseNewAt);
    out.leechLapses = int(out.leechLapses, 3, 20, UP_DEFAULTS.leechLapses);
    if (out.examBudgetMode !== 'off') out.examBudgetMode = 'auto';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(out.vacationUntil)) out.vacationUntil = '';
    out.easyDays = [...new Set(out.easyDays.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
    return out;
  }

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
  const kindOf = (c) => (c && ALL_KINDS.includes(c.kind) ? c.kind : 'main');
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
    // Một kĩ năng một lịch: đã có thẻ tầng thì không mở thêm thẻ cùng kĩ năng
    const tier = kind === 'cloze' ? 'context' : kind === 'rev' || kind === 'forms' ? 'produce' : null;
    if (tier && srsOf(item, tier)) return null;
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

  const sentenceKey = (s) => String(s || '').normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 260);

  /** Có câu chứa từ để hỏi tầng 2 (câu đã duyệt, câu ví dụ, câu trong bài đã làm), trừ badContexts. */
  function hasSentence(item, state) {
    const V = TA.vocab;
    if (!V) return false;
    const word = String(item.word || '').replace(/[★*]/g, '').trim();
    const bad = new Set((item.badContexts || []).map(sentenceKey));
    const usable = (s) => !!s && !bad.has(sentenceKey(s)) && !!V.clozeParts(s, word);
    if ((item.contexts || []).some((c) => c && c.confirmed && usable(c.sentence))) return true;
    if (usable(item.example)) return true;
    return !!TA.contexts && TA.contexts.find(state, word, { limit: 25 }).items.some((c) => usable(c.text));
  }

  /** Tầng mở được hôm nay cho từ ('context' | 'produce'), hoặc null. Chỉ xét tầng chưa có lịch. */
  function tierFor(item, state, today = U.todayISO()) {
    if (!up(state).tiersEnabled || !TA.vocab || TA.vocab.isMistake(item)) return null;
    if (item.suspended || (item.leech && item.leech.paused)) return null;
    const m = item.srs;
    if (!m || !(m.reps > 0)) return null;
    const cards = item.cards || {};
    const before = (s) => !!s.last && s.last < today; // mở từ ngày sau lượt làm đủ điều kiện
    let sentence; // tra câu khá tốn nên chỉ tra khi cần, một lần
    const has = () => (sentence === undefined ? (sentence = hasSentence(item, state)) : sentence);
    if (!cards.context && !cards.cloze && m.interval >= 7 && before(m) && has()) return 'context';
    if (cards.produce || cards.rev || cards.forms) return null;
    if (item.meaningLang === 'en' || !String(item.meaning || '').trim()) return null;
    if (cards.context && cards.context.interval >= 14 && before(cards.context)) return 'produce';
    if ((item.tags || []).includes('nói-viết') && before(m)) return 'produce';
    return m.interval >= 14 && before(m) && !has() ? 'produce' : null;
  }

  /** Tầng cao nhất từ đã có lịch (để hiển thị); không đọc item.tier. */
  function tierOf(item) {
    const c = (item && item.cards) || {};
    if (c.produce || c.rev || c.forms) return 3;
    return c.context || c.cloze ? 2 : 1;
  }

  /** Số thẻ tầng mở hôm nay. */
  function tiersOpenedOn(state, today) {
    let n = 0;
    for (const c of state.vocab) if (c.cards) for (const k of TIER_KINDS) if (c.cards[k] && c.cards[k].introduced === today) n += 1;
    return n;
  }

  /** Các lượt trong nhật ký ôn của ngày today. */
  function logOn(state, today) {
    const from = U.parseISO(today).getTime();
    const to = U.parseISO(U.addDays(today, 1)).getTime();
    return (state.reviewLog || []).filter((r) => r && r.t >= from && r.t < to);
  }

  /**
   * Số lượt ôn thẻ đến hạn đã làm hôm nay (theo nhật ký ôn): không tính thẻ mới (p = 0), lượt học lại trong lượt
   * và "Luyện thêm". Giới hạn lượt ôn mỗi ngày trừ đi số này, để phần tồn đọng chia ra nhiều ngày.
   */
  const reviewsToday = (state, today = U.todayISO()) => logOn(state, today).filter((r) => !r.r && !r.x && r.p > 0).length;

  /** Chôn thẻ anh em: mỗi từ giữ một mặt; mặt khác đã ôn hôm nay thì mặt còn lại chờ. Trả tập mục được giữ. */
  function oneFacePerWord(words, list, today) {
    const byId = new Map(words.map((w) => [w.id, w]));
    const rank = (c) => FACE_RANK[kindOf(c)] ?? 3;
    const best = new Map();
    for (const c of list) {
      const w = byId.get(c.id);
      const done = Object.entries({ ...w.cards, main: w.srs }).filter(([, s]) => s && s.last === today);
      if (done.some(([k]) => k !== kindOf(c))) continue;
      const cur = best.get(c.id);
      if (!cur || rank(c) < rank(cur)) best.set(c.id, c);
    }
    return new Set(best.values());
  }

  /** Ngân sách theo ngày thi; null khi tắt, không có ngày thi, đã qua hoặc còn hơn 30 ngày. */
  function examBudget(st, mode, today) {
    if (mode !== 'auto' || !U.isISODate(st.examDate)) return null;
    const days = U.diffDays(today, st.examDate);
    if (!(days >= 0 && days <= 30)) return null;
    const n = st.dailyNewLimit;
    const cap = days >= 15 ? Math.ceil(n / 2) : days >= 8 ? Math.min(5, n) : 0;
    return { days, cap, dailyNewLimit: n, active: true, prioritize: days <= 14, wrongFilter: days <= 7 };
  }

  /** Xếp ổn định: chọn sai gần đây (rất chắc trước) → từ khó → còn lại. */
  function examOrder(state, list, today) {
    const mistakes = TA.exercises ? TA.exercises.allMistakes(state) : [];
    const sure = new Set();
    for (const m of mistakes) {
      if (!m.confident || !m.qid) continue;
      sure.add(m.qid); // thẻ cũ chỉ ghi qid trần
      sure.add(`${m.exercise.id}:${m.qid}`);
    }
    const rank = (c) => {
      const recent = (c.wrongChoices || []).filter((w) => {
        if (!U.isISODate(w.at)) return false;
        const age = U.diffDays(w.at, today);
        return age >= 0 && age <= WRONG_DAYS;
      });
      if (recent.length) return recent.some((w) => sure.has(w.qid)) ? 0 : 1;
      return c.hardFlag ? 2 : 3;
    };
    return U.sortBy(list, rank);
  }

  /**
   * Hàng đợi ôn:
   *  - thẻ đến hạn (thẻ chính, thẻ thêm và thẻ tầng): mới trễ (1–7 ngày) → đúng hôm nay → trễ lâu (tối đa 20 thẻ/ngày)
   *  - thẻ mới: từ mới giữ theo khối ngày/buổi học (Brunmair & Richter, 2019: trộn lẫn
   *    không có lợi — thậm chí bất lợi — khi học từ vựng), rồi thẻ thêm mới; giới hạn mỗi ngày tính theo thẻ.
   *  - thẻ tầng mới: cuối `fresh`, hạn mức riêng TIER_OPEN_DAILY; tierLeft là số chỗ còn lại hôm nay
   *    (0 khi tắt tầng, đang hold, hoặc hôm nay không có gì liên quan tới việc mở tầng).
   *  - sắp thi (examBudget, trả ở `exam`): bớt thẻ mới, còn ≤ 14 ngày thì đưa từ sai và từ khó lên trước.
   * ignoreLimits: bỏ nghỉ và mọi giới hạn, vẫn chôn thẻ anh em; force: vẫn ôn ngày nghỉ; hold: lý do chặn mạnh nhất
   * ('exam' chỉ chặn từ mới, không chặn thẻ tầng).
   * opts.env: { localVoice } cho thẻ nghe (mặc định hỏi TA.speech).
   */
  function buildQueue(state, { today = U.todayISO(), filter = null, ignoreLimits = false, env = null, force = false } = {}) {
    const st = state.settings;
    const u = up(state);
    let cards = state.vocab.filter((c) => !c.suspended && !(c.leech && c.leech.paused));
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
    const tierDue = [];
    let newTier = [];
    if (u.tiersEnabled) {
      for (const c of cards) {
        for (const k of TIER_KINDS) if (c.srs && c.srs.reps > 0 && srsOf(c, k)) tierDue.push(extraRef(c, k, today));
        const k = tierFor(c, state, today);
        if (k) newTier.push(extraRef(c, k, today));
      }
      newTier = U.sortBy(newTier, (c) => `${c.date}|${c.createdAt || ''}`);
    }
    const tierWaiting = newTier.length;
    let dueAll = U.sortBy([...cards, ...extras, ...tierDue].filter((c) => isDue(c, today)),
      (c) => `${c.srs.due}|${c.date}|${kindOf(c) === 'main' ? 0 : 1}`);
    // Thẻ mới chưa có nghĩa chưa vào ôn (mặt sau trống thì không tự chấm được); thêm nghĩa là vào hàng đợi
    let newMain = U.sortBy(cards.filter((c) => isNew(c) && c.date <= today && String(c.meaning || '').trim()),
      (c) => `${c.date}|${c.sessionId || ''}|${c.createdAt || ''}`);
    if (u.onboarding15s) newMain = U.sortBy(newMain, (c) => (c.introDone ? 0 : 1));
    let newExtra = U.sortBy(extras.filter(isNew), (c) => `${c.date}|${c.createdAt || ''}`);

    const lateDays = (c) => U.diffDays(c.srs.due, today);
    const overdue = dueAll.filter((c) => c.srs.due < today).length;
    const late8 = dueAll.filter((c) => lateDays(c) > LATE_DAYS).length;
    const late7 = overdue - late8;

    let buried = 0;
    if (u.burySiblings) {
      const all = [...dueAll, ...newMain, ...newExtra, ...newTier];
      const keep = oneFacePerWord(cards, all, today);
      buried = all.length - keep.size;
      [dueAll, newMain, newExtra, newTier] = [dueAll, newMain, newExtra, newTier].map((list) => list.filter((c) => keep.has(c)));
    }

    const recent = dueAll.filter((c) => c.srs.due < today && lateDays(c) <= LATE_DAYS);
    const onTime = dueAll.filter((c) => c.srs.due >= today);
    let long = dueAll.filter((c) => lateDays(c) > LATE_DAYS);
    // Công tắc “tự dừng khi trễ” = 0 tắt cả hạn thẻ trễ lâu và việc chia giỏ
    if (!ignoreLimits && u.autoPauseNewAt > 0) long = long.slice(0, Math.max(0, LATE_PER_DAY - logOn(state, today).filter((r) => r.late === 1).length));

    // "Lượt ôn tối đa mỗi ngày": lượt đã ôn hôm nay trừ vào giới hạn (như thẻ mới trừ introducedToday)
    const done = reviewsToday(state, today);
    const reviewLeft = ignoreLimits ? Infinity : Math.max(0, (st.dailyReviewLimit ?? Infinity) - done);
    // Công tắc này tắt thì giữ nguyên thứ tự của 2.13.0 (theo ngày đến hạn), không đẩy thẻ trễ lâu xuống cuối
    const exam = examBudget(st, u.examBudgetMode, today);
    let due = u.autoPauseNewAt > 0 ? [...recent, ...onTime, ...long] : dueAll;
    if (exam && exam.prioritize) due = examOrder(state, due, today);
    due = due.slice(0, reviewLeft);
    // Ngày nhẹ: nửa số lượt của cả ngày, để số còn lại không co thêm sau mỗi lượt
    const easy = !ignoreLimits && u.easyDays.includes(new Date(`${today}T12:00:00`).getDay());
    if (easy) due = due.slice(0, Math.max(0, Math.ceil((due.length + done) / 2) - done));

    const backlog = !ignoreLimits && u.autoPauseNewAt > 0 && overdue > u.autoPauseNewAt;
    const limit = exam ? Math.min(st.dailyNewLimit, exam.cap) : st.dailyNewLimit;
    let newLeft = ignoreLimits ? Infinity : Math.max(0, limit - introducedToday(state, today));
    if (backlog || easy) newLeft = 0;
    let fresh = [...newMain, ...newExtra].slice(0, newLeft);

    const vacation = !ignoreLimits && !force && today <= u.vacationUntil;
    if (vacation) { due = []; fresh = []; }
    const examStop = !ignoreLimits && !!exam && exam.cap === 0;
    const hold = vacation ? 'vacation' : backlog ? 'backlog' : easy ? 'easy' : examStop ? 'exam' : null;

    // Chỉ nghỉ, tồn đọng, ngày nhẹ chặn mở tầng; hết từ mới (newLeft = 0) thì tầng vẫn mở
    const opened = tiersOpenedOn(state, today);
    const blocked = !u.tiersEnabled || vacation || backlog || easy || (!tierWaiting && !opened);
    const tierLeft = blocked ? 0 : Math.max(0, TIER_OPEN_DAILY - opened);
    if (!vacation) fresh = fresh.concat(newTier.slice(0, ignoreLimits ? Infinity : tierLeft));
    return {
      due, fresh, totalDue: dueAll.length, totalNew: newMain.length + newExtra.length,
      overdue, late7, late8, buried, hold, tierLeft, exam,
    };
  }

  const askOf = (c) => ({ id: c.id, kind: kindOf(c), relearn: false, ...(c.as ? { as: c.as } : {}) }); // as: cách hỏi, kind: lịch
  const needsIntro = (c) => kindOf(c) === 'main' && isNew(c) && !c.introDone && !(TA.vocab && TA.vocab.isMistake(c));

  /**
   * Biến { due, fresh } thành các mục của lượt ôn, chèn màn làm quen { id, kind, intro: true } cho từ mới chưa xem.
   * Mảng trả về có thêm .deferredIntro: id các từ chỉ làm quen, chưa hỏi vì lượt không đủ 3 mục xen giữa.
   */
  function planRun(q, state) {
    const due = (q && q.due) || [], fresh = (q && q.fresh) || [];
    if (!up(state).onboarding15s) return Object.assign([...due, ...fresh].map(askOf), { deferredIntro: [] });
    const waiting = fresh.filter(needsIntro);
    const dueAsks = due.map(askOf);
    const ready = fresh.filter((c) => !needsIntro(c)).map(askOf);
    const k = waiting.length;
    const ask = k > 0 && k - 1 + dueAsks.length + ready.length >= INTRO_GAP;
    // Số mục phải để lại sau các màn làm quen; lấy thẻ đến hạn trước để thẻ đã làm quen vẫn đứng trước
    const keepBack = ask ? Math.max(0, INTRO_GAP - (k - 1)) : 0;
    const fromDue = Math.min(keepBack, dueAsks.length);
    const dueCut = dueAsks.length - fromDue, readyCut = ready.length - (keepBack - fromDue);
    const items = [
      ...dueAsks.slice(0, dueCut), ...ready.slice(0, readyCut),
      ...waiting.map((c) => ({ id: c.id, kind: 'main', intro: true })),
      ...dueAsks.slice(dueCut), ...ready.slice(readyCut),
      ...(ask ? waiting.map(askOf) : []),
    ];
    return Object.assign(items, { deferredIntro: ask ? [] : waiting.map((c) => c.id) });
  }

  /** Ôn lọc tạm (không đổi lịch): thẻ đã học, chưa cho nghỉ, khớp mọi bộ lọc; mới ôn gần nhất trước. */
  function buildFilteredQueue(state, { hard = false, leech = false, wrong = false, sessionId = null, pos = '', tag = '', overdue = false, limit = 20, today = U.todayISO() } = {}) {
    const ses = sessionId ? (state.sessions || []).find((x) => x.id === sessionId) : null;
    const posKey = (p) => String(p || '').trim().toLowerCase().replace(/\.$/, '');
    const pool = state.vocab.filter((c) => !c.suspended && !isNew(c)
      && (!hard || c.hardFlag)
      && (!leech || c.leech)
      && (!wrong || (c.wrongChoices || []).length)
      && (!sessionId || c.sessionId === sessionId || (!c.sessionId && ses && c.date === ses.date))
      && (!pos || posKey(c.pos) === posKey(pos))
      && (!tag || (c.tags || []).includes(tag))
      && (!overdue || c.srs.due < today));
    const sorted = overdue ? U.sortBy(pool, (c) => c.srs.due) : U.sortBy(pool, (c) => c.srs.last || '', -1);
    return sorted.slice(0, limit).map((c) => ({ id: c.id, kind: 'main', relearn: true, practice: true }));
  }

  /** Gắn nhãn “hay quên” khi số lần quên của một lịch đạt ngưỡng (tăng thêm nửa ngưỡng sau mỗi lần khám). */
  function flagLeech(state, item, today) {
    const step = up(state).leechLapses;
    const prev = item.leech || {};
    const clinicCount = prev.clinicCount || 0;
    const lapses = Math.max(0, ...[item.srs, ...Object.values(item.cards || {})].map((s) => (s && s.lapses) || 0));
    if (lapses < step + clinicCount * Math.ceil(step / 2)) return;
    item.leech = { flaggedAt: today, note: prev.note || '', clinicCount, paused: true };
  }

  /** Khám xong một từ hay quên: cho ôn lại, giữ nguyên lịch; null nếu từ không chờ khám. */
  function endClinic(state, cardId) {
    const item = state.vocab.find((c) => c.id === cardId);
    if (!item || !item.leech || !item.leech.paused) return null;
    item.leech = { ...item.leech, clinicCount: (item.leech.clinicCount || 0) + 1, paused: false };
    return item;
  }

  /** Ghi một lượt trả lời vào thẻ + nhật ký + tổng hợp theo ngày; relearn hoặc practice thì không đổi lịch. */
  function answer(state, cardId, grade, { today = U.todayISO(), relearn = false, seconds = 0, kind = 'main', practice = false, ms = null, m = null } = {}) {
    const item = state.vocab.find((c) => c.id === cardId);
    if (!item) return null;
    const k = ALL_KINDS.includes(kind) ? kind : 'main';
    const srs = srsOf(item, k) || newSrs(today); // thẻ thêm, thẻ tầng: tạo ở lượt trả lời đầu tiên
    const ref = { id: item.id, kind: k, srs };
    const wasNew = isNew(ref);
    const prevIvl = srs.interval || 0;
    const scheduled = !relearn && !practice;
    const late = scheduled && !wasNew && !!srs.due && U.diffDays(srs.due, today) > LATE_DAYS;
    const F = fsrs();
    let next;
    if (scheduled) {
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
    if (TIER_KINDS.includes(k)) item.tier = tierOf(item); // chỉ cho công cụ ngoài đọc

    const entry = { t: Date.now(), c: cardId, g: grade, i: next.interval, p: prevIvl, r: relearn ? 1 : 0 };
    if (k !== 'main') entry.k = k;
    if (practice) entry.x = 1;
    if (ms != null && Number.isFinite(Number(ms))) entry.ms = Math.round(U.clamp(Number(ms), 0, 60000));
    if (ANSWER_MODES.includes(m)) entry.m = m;
    if (late) entry.late = 1;
    state.reviewLog.push(entry);
    if (state.reviewLog.length > LOG_CAP) state.reviewLog.splice(0, state.reviewLog.length - LOG_CAP);

    const d = state.daily[today] || (state.daily[today] = { rv: 0, ag: 0, nw: 0, sec: 0 });
    d.rv += 1;
    if (grade === 1) d.ag += 1;
    if (wasNew && scheduled && !TIER_KINDS.includes(k)) d.nw += 1;
    d.sec += Math.round(seconds);
    if (scheduled && grade === 1) flagLeech(state, item, today);
    return item;
  }

  const banSao = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const luotCuoi = (state, id) => { for (let i = state.reviewLog.length - 1; i >= 0; i--) if (state.reviewLog[i].c === id) return i; return -1; };
  const khoaLuot = (r) => (r ? [r.t, r.g, r.i, r.p, r.r, r.k].join('|') : '');

  /** Lượt chấm gần nhất của thẻ là "Quên": đang học lại. */
  function justForgot(state, cardId, kind = 'main') {
    const log = state.reviewLog || [];
    for (let i = log.length - 1; i >= 0; i--) if (log[i].c === cardId && (log[i].k || 'main') === kind) return log[i].g === 1;
    return false;
  }

  /** Ảnh chụp trước khi chấm một thẻ, dùng cho undo(). */
  function mark(state, cardId, { today = U.todayISO() } = {}) {
    const item = state.vocab.find((c) => c.id === cardId);
    if (!item) return null;
    const out = { id: cardId, today, srs: banSao(item.srs), cards: banSao(item.cards), daily: banSao(state.daily[today]), last: khoaLuot(state.reviewLog[luotCuoi(state, cardId)]) };
    for (const f of MARK_FIELDS) out[f] = banSao(item[f]);
    return out;
  }

  /** Bỏ lượt chấm vừa rồi, trả sổ về lúc mark(). false: đã có lượt chấm khác sau đó, không đổi gì. */
  function undo(state, m) {
    const item = m && state.vocab.find((c) => c.id === m.id);
    const at = item ? luotCuoi(state, m.id) : -1;
    if (at < 0 || at !== state.reviewLog.length - 1) return false;
    let before = at - 1;
    while (before >= 0 && state.reviewLog[before].c !== m.id) before -= 1;
    if (khoaLuot(state.reviewLog[at]) === m.last || khoaLuot(state.reviewLog[before]) !== m.last) return false;
    state.reviewLog.pop();
    item.srs = banSao(m.srs);
    for (const f of ['cards', ...MARK_FIELDS]) if (m[f] === undefined) delete item[f]; else item[f] = banSao(m[f]);
    if (m.daily === undefined) delete state.daily[m.today]; else state.daily[m.today] = banSao(m.daily);
    return true;
  }

  /** Dự báo số thẻ đến hạn trong N ngày tới (thẻ quá hạn dồn vào hôm nay), gồm thẻ thêm và thẻ tầng đang bật. */
  function forecast(state, days = 14, today = U.todayISO()) {
    const out = Array.from({ length: days }, (_, i) => ({ date: U.addDays(today, i), count: 0 }));
    const kind = extraKind(state);
    const env = kind ? defaultEnv() : null;
    const tiers = up(state).tiersEnabled;
    const add = (s) => {
      const k = Math.max(0, U.diffDays(today, s.due));
      if (k < days) out[k].count += 1;
    };
    for (const c of state.vocab) {
      if (c.suspended || (c.leech && c.leech.paused)) continue;
      if (!isNew(c)) add(c.srs);
      const ex = kind && srsOf(c, kind);
      if (ex && ex.last && TA.vocab && TA.vocab.extraOk(c, kind, env)) add(ex);
      if (tiers && c.srs && c.srs.reps > 0) for (const k of TIER_KINDS) { const t = srsOf(c, k); if (t && t.last) add(t); }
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

  /** Số lần gặp từ: thẻ chính (tính cả lúc thêm từ) cộng các lượt ôn của thẻ thêm, thẻ tầng. */
  function encounters(item) {
    let n = (item.srs && item.srs.seen) || 1;
    if (item.cards) for (const k of ALL_KINDS) if (item.cards[k]) n += Math.max(0, (item.cards[k].seen || 1) - 1);
    return n;
  }

  /** Khả năng nhớ bây giờ (0–1, FSRS) của thẻ chính hoặc thẻ thêm; null khi thẻ chưa ôn lần nào. */
  function recall(state, item, kind = 'main', today = U.todayISO()) {
    const s = srsOf(item, kind);
    if (!s || !s.last || !fsrs()) return null;
    return fsrs().recall(state, { id: item.id, kind, srs: s }, today);
  }

  TA.srs = {
    GRADES, GRADES2, MATURE_DAYS, ENCOUNTER_TARGET, LOG_CAP, RELEARN_GAP, EXTRA_KINDS, TIER_KINDS, ALL_KINDS, EXTRA_LABELS, TIER_OPEN_DAILY,
    algorithms, register, algo, newSrs, preview, isNew, isDue, isMature, status, introducedToday, reviewsToday,
    gradeButtons, gradeForKey, reinsertAt, kindOf, srsOf, extraKind, extraFor,
    buildQueue, answer, justForgot, mark, undo, forecast, retention, encounters, recall,
    up, planRun, buildFilteredQueue, endClinic, tierFor, tierOf,
  };
})(window.TA);
