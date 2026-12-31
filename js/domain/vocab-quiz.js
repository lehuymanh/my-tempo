/** Câu chọn từ 4 phương án (tầng 2, kiểu Part 5): chọn câu, sinh nhiễu cùng từ loại và dạng từ, ghi kết quả. */
(function (TA) {
  'use strict';

  const OPEN_POS = ['n', 'v', 'adj', 'adv'];
  const POS_SLOTS = { n: ['pl'], v: ['s', 'pa', 'pp', 'ing'], adj: ['cmp', 'sup'], adv: ['cmp', 'sup'] };
  const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const CONTEXT_LIMIT = 6;
  const NO_GB = 10000;

  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const arr = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]);
  const inter = (a, b) => { for (const x of a) if (b.has(x)) return true; return false; };
  // Cùng cách làm sạch với badContexts ở store.js
  const oneLine = (x) => String(x || '').normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260);
  const loose = (x) => oneLine(x).toLowerCase();
  const cardOf = (state, id) => arr(state && state.vocab).find((c) => c.id === id) || null;
  const badSet = (card) => new Set(arr(card && card.badContexts).map(loose));

  /** Câu để hỏi: câu đã xác nhận, ví dụ của thẻ, câu trong bài đã làm; xoay theo offset (không có thì theo ngày). */
  function pickSentence(card, state, { today, offset } = {}) {
    if (!card || !card.word) return null;
    const bad = badSet(card);
    const seen = new Set();
    const list = [];
    const push = (text, source) => {
      const badKey = oneLine(text);
      const k = badKey.toLowerCase();
      if (!k || bad.has(k) || seen.has(k)) return;
      const sentence = String(text).trim();
      if (!TA.vocab.clozeParts(sentence, card.word)) return;
      seen.add(k);
      list.push({ sentence, source, badKey });
    };
    for (const c of arr(card.contexts)) if (c && c.confirmed === true) push(c.sentence, 'context');
    push(card.example, 'example');
    if (TA.contexts) for (const it of TA.contexts.find(state, card.word, { limit: CONTEXT_LIMIT }).items) push(it.text, 'done');
    if (!list.length) return null;
    const day = Math.floor(Date.parse(today) / 864e5);
    const turn = Number.isInteger(offset) ? offset : Number.isFinite(day) ? day : 0;
    return list[((turn % list.length) + list.length) % list.length];
  }

  // ---------- Tra lõi (bộ nhớ đệm theo lõi) ----------
  const CACHE = new WeakMap();
  function cacheOf(core) {
    if (!CACHE.has(core)) CACHE.set(core, { pools: new Map(), forms: new Map() });
    return CACHE.get(core);
  }
  /** Ứng viên nhiễu: từ một chữ, loại từ chính là pos, có hạng Google Books và nằm trong một bậc từ vựng. */
  function poolOf(core, pos) {
    const { pools } = cacheOf(core);
    if (!pools.has(pos)) {
      pools.set(pos, Object.keys(core.w).filter((k) => {
        const e = core.w[k], l = e.l;
        return !!(l && l.gb && (l.t || l.ng || l.b || l.c)) && arr(e.p)[0] === pos && /^[a-z]{2,}(-[a-z]+)?$/.test(k);
      }));
    }
    return pools.get(pos);
  }
  function allForms(core, word) {
    const { forms } = cacheOf(core);
    if (!forms.has(word)) forms.set(word, new Set([word, ...((TA.dict.formsOf(word, core) || {}).all || [])]));
    return forms.get(word);
  }
  const slotForms = (e, slot) => {
    const f = (e && e.f) || {};
    return arr(slot === 'pp' && !f.pp ? f.pa : f[slot]);
  };
  /** Dạng của một mục theo ô biến đổi; '' nếu mục không có dạng đó. */
  const formIn = (word, e, slot) => (slot === 'base' ? word : slotForms(e, slot)[0] || '');
  const samePaPp = (e) => formIn('', e, 'pa') === formIn('', e, 'pp');
  const uncountable = (e) => !!(e.f && e.f.u === 1);
  /** Danh từ chỉ dùng số nhiều (goods, premises): tận "s" mà không có dạng số nhiều riêng. */
  const pluralOnly = (word, e) => /[^s]s$/.test(word) && !slotForms(e, 'pl').length;

  function vowelSound(word, e) {
    const ipa = arr(e && e.pr && e.pr.us)[0];
    if (ipa) return /^[aeiouæɑɒɔəɜɚɝɛɪʊʌ]/.test(String(ipa).replace(/^[ˈˌ/]+/, ''));
    if (/^(hour|honest|honou?r|heir)/.test(word)) return true;
    if (/^(uni(?![nm])|use|usu|util|euro|one|once)/.test(word)) return false;
    return /^[aeiou]/.test(word);
  }

  const relOf = (e) => new Set([...arr(e.sy), ...arr(e.an)].map((x) => String(x).toLowerCase()));
  const famOf = (e) => new Set(arr(e.fa).map((x) => String(x[0]).toLowerCase()));
  const glossOf = (e) => new Set(Object.values(e.g || {}).flatMap(arr));
  const american = (w) => {
    for (const map of [TA.dictation && TA.dictation.BRIT_AM, TA.britAm && TA.britAm.MAP]) if (own(map, w)) return map[w];
    return w;
  };

  /** Hai từ quá gần nhau để cùng nằm trong một câu hỏi. */
  function near(core, a, b) {
    const x = core.w[a], y = core.w[b];
    const fa = allForms(core, a), fb = allForms(core, b);
    const ra = relOf(x), rb = relOf(y), ma = famOf(x), mb = famOf(y);
    if (inter(ra, fb) || inter(rb, fa) || inter(ma, fb) || inter(mb, fa) || inter(fa, fb)) return true;
    if (american(a) === american(b) || arr(x.f && x.f.x).includes(b) || arr(y.f && y.f.x).includes(a)) return true;
    if (inter(ra, rb) || inter(ma, mb) || inter(glossOf(x), glossOf(y))) return true;
    const n = Math.min(a.length, b.length);
    let p = 0;
    while (p < n && a[p] === b[p]) p++;
    return p >= 5 && p >= n - 3;
  }

  /** Nghĩa ngắn của một từ: sổ của người học, kho học tập, rồi định nghĩa trong lõi. */
  function glossFor(core, book, word, pos) {
    const card = book.get(word);
    let text = card && card.meaning;
    if (!text) {
      const learner = TA.dict.currentLearner && TA.dict.currentLearner();
      const senses = arr(learner && own(learner.w, word) && learner.w[word].s);
      text = (senses.find((s) => s.p === pos) || senses[0] || {}).v;
    }
    if (!text) text = arr(core.w[word].g && core.w[word].g[pos])[0] || '';
    text = String(text).replace(/\s+/g, ' ').trim();
    return text.length > 90 ? `${text.slice(0, 89).replace(/\s+\S*$/, '')}…` : text;
  }

  /** Ô biến đổi của chữ trong câu so với từ gốc, đúng loại từ của thẻ; '' nếu không khớp. */
  function slotOf(word, e, pos, surface) {
    if (surface === word) return 'base';
    return POS_SLOTS[pos].find((s) => slotForms(e, s).includes(surface)) || '';
  }

  /**
   * { parts, options[4], answer, answerIndex, reasons[4], sentence, wordForm, meaning, meaningLang } hoặc null khi không
   * dựng được câu hỏi sạch (lùi về thẻ điền từ).
   */
  function make({ card, sentence, state, core, today = TA.util.todayISO() } = {}) {
    if (!card || !sentence || !core || !core.w || TA.vocab.isMistake(card)) return null;
    const text = typeof sentence === 'string' ? sentence : sentence.sentence;
    const word = TA.dict.coreKey(card.word);
    const pos = TA.vocab.normPos(card.pos);
    if (!OPEN_POS.includes(pos) || !word || /\s/.test(word) || !own(core.w, word) || !String(card.meaning || '').trim()) return null;
    const parts = TA.vocab.clozeParts(text, card.word);
    if (!parts) return null;
    const wordForm = parts[1];
    const surface = wordForm.toLowerCase();
    if (parts.some((p, i) => i % 2 && p.toLowerCase() !== surface)) return null;

    const entry = core.w[word];
    const slot = slotOf(word, entry, pos, surface);
    if (!slot || (pos === 'n' && slot === 'base' && pluralOnly(word, entry))) return null;

    const needArticle = parts.some((p, i) => i % 2 === 0 && i + 1 < parts.length && /\b(a|an)\s+$/i.test(p));
    const vowel = vowelSound(word, entry);
    const tokens = new Set(text.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) || []);
    const book = new Map(arr(state && state.vocab).filter((c) => c !== card).map((c) => [TA.dict.coreKey(c.word), c]));
    const missed = new Set(arr(card.wrongChoices).map((w) => String(w.word || '').toLowerCase()));
    const bothPaPp = (slot === 'pa' || slot === 'pp') && samePaPp(entry);
    const level = entry.l || {};
    const rank = Math.log2(level.gb || NO_GB);

    const scored = [];
    for (const c of poolOf(core, pos)) {
      if (c === word) continue;
      const e = core.w[c];
      const form = formIn(c, e, slot);
      if (!form || /\s/.test(form) || form.toLowerCase() === surface) continue;
      if (slot !== 'base' && slot !== 'pa' && slot !== 'pp' && form === c) continue;
      if (bothPaPp && !samePaPp(e)) continue;
      if (pos === 'n' && (uncountable(e) !== uncountable(entry) || (slot === 'base' && pluralOnly(c, e)))) continue;
      if (needArticle && vowelSound(c, e) !== vowel) continue;
      const gap = Math.abs(c.length - word.length);
      const cefr = level.c && e.l.c ? Math.abs(CEFR.indexOf(level.c) - CEFR.indexOf(e.l.c)) : 0;
      let score = Math.abs(Math.log2(e.l.gb) - rank) + (gap > 3 ? 2 : gap * 0.1) + (cefr > 1 ? 1 : 0)
        + TA.fsrs.seeded(`${word}|${today}|${c}`) * 0.6;
      if (missed.has(c) || missed.has(form.toLowerCase())) score -= 3;
      else if (book.has(c)) score -= 0.5;
      scored.push([score, c, form]);
    }
    scored.sort((a, b) => a[0] - b[0]);

    // Loại gần nghĩa sau khi xếp điểm: chỉ xét vài ứng viên đầu nên nhanh
    const learner = TA.dict.currentLearner && TA.dict.currentLearner();
    const picked = [];
    for (const [, c, form] of scored) {
      const e = core.w[c];
      if (!arr(e.g && e.g[pos]).length && !(learner && own(learner.w, c)) && !(book.get(c) || {}).meaning) continue;
      if (inter(allForms(core, c), tokens) || near(core, word, c)) continue;
      if (picked.some((p) => p.form.toLowerCase() === form.toLowerCase() || near(core, p.word, c))) continue;
      picked.push({ word: c, form });
      if (picked.length === 3) break;
    }
    if (picked.length < 3) return null;

    const answerIndex = Math.floor(TA.fsrs.seeded(`${card.id}|${today}`) * 4);
    const choices = picked.slice();
    choices.splice(answerIndex, 0, { word, form: wordForm, right: true });
    const capital = wordForm[0] !== wordForm[0].toLowerCase();
    const options = choices.map((o) => (o.right || !capital ? o.form : o.form[0].toUpperCase() + o.form.slice(1)));
    const meaningLang = card.meaningLang === 'en' ? 'en' : 'vi';
    // Nghĩa tiếng Anh hay chứa chính từ đó: che đi để dòng "Ý cần" không lộ đáp án
    const meaning = meaningLang === 'en' ? TA.vocab.maskWord(card.meaning, card.word) : String(card.meaning).trim();
    // Chữ trong phương án trùng từ gốc thì chỉ ghi loại từ, không lặp lại chữ
    const fullPos = (TA.toeic && TA.toeic.pos && TA.toeic.pos(pos) || {}).full || pos;
    const tagOf = (o) => (o.form.toLowerCase() === o.word.toLowerCase() ? fullPos : `${o.word}, ${pos}`);
    const reasons = choices.map((o, i) => (o.right
      ? `Đúng: “${options[i]}” (${tagOf(o)}) khớp ý cần “${meaning}”.`
      : `“${options[i]}” (${tagOf(o)}) nghĩa là “${glossFor(core, book, o.word, pos)}”, không khớp ý “${meaning}”.`));
    return { parts, options, answer: wordForm, answerIndex, reasons, sentence: text, wordForm, meaning, meaningLang };
  }

  /** "Câu này có hai đáp án đúng": bỏ xác nhận câu, chặn câu đó, không ghi lượt ôn. */
  function reportDualAnswer(state, cardId, sentence) {
    const card = cardOf(state, cardId);
    const line = oneLine(typeof sentence === 'string' ? sentence : sentence && sentence.sentence);
    if (!card || !line) return false;
    const key = line.toLowerCase();
    if (Array.isArray(card.contexts)) {
      card.contexts = card.contexts.map((c) => (c && loose(c.sentence) === key ? { ...c, confirmed: false } : c));
    }
    card.badContexts = [...arr(card.badContexts).filter((x) => loose(x) !== key), line].slice(-20);
    card.updatedAt = new Date().toISOString();
    return true;
  }

  /** Ghi phương án đã chọn nhầm (không chấm điểm). */
  function recordWrong(state, cardId, chosenWord, today) {
    const card = cardOf(state, cardId);
    return !!card && TA.vocab.addWrongChoice(card, { word: chosenWord, part: '', qid: 'on-tap', at: today });
  }

  TA.vocabQuiz = { pickSentence, make, reportDualAnswer, recordWrong };
})(window.TA);
