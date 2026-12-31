/** Hỗ trợ đọc khi xem lại (TA.readingAid): phần trăm từ đã quen, gạch chân, câu 1T, ngắt cụm "/". Không dùng khi thi. */
(function (TA) {
  'use strict';

  const NGSL_KNOWN = 1000;
  const MIN_CHUNK = 3;
  const MAX_CHUNK = 7;
  const MIN_1T_WORDS = 4;
  const UNKNOWN = ['learning', 'toeic', 'rare'];
  const MARKED = new Set(UNKNOWN);
  const NOTE = 'Giả định bạn đã biết 1000 từ thông dụng nhất (NGSL).';

  const set = (s) => new Set(s.split(/\s+/));
  const PREPOSITIONS = set('about above across after against along among around as at before behind below beneath beside between beyond by despite during except for from in inside into near of off on onto outside over past per regarding since through throughout to toward towards under until upon via with within without');
  const CONJUNCTIONS = set('and or but nor so yet if unless because although though while whereas whether once when whenever');
  const RELATIVES = set('which who whom whose that where when');
  const DETERMINERS = set('a an the');
  const HONORIFICS = set('mr ms mrs dr');
  // NGSL không liệt kê thứ, tháng, số đếm: coi là quen để không bị tô "hiếm"
  const BASIC = set('monday tuesday wednesday thursday friday saturday sunday january february march april june july august september october november december two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion');
  const SKIP_TAGS = set('SCRIPT STYLE CODE PRE KBD BUTTON INPUT TEXTAREA SELECT SVG');
  const BLOCK_TAGS = set('ADDRESS ARTICLE ASIDE BLOCKQUOTE CAPTION DD DETAILS DIV DL DT FIGCAPTION FIGURE FOOTER H1 H2 H3 H4 H5 H6 HEADER HR LI MAIN NAV OL P SECTION SUMMARY TABLE TBODY TD TFOOT TH THEAD TR UL');

  const TOKEN = /\p{N}+(?:[.,:/]\p{N}+)+|[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu;
  const NOISE = /https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:a\.m|p\.m|e\.g|i\.e)\./gi;

  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const isLocked = (locked) => locked === true || !!(TA.router && TA.router.isExamLocked && TA.router.isExamLocked());

  // ---------- Tách chữ và câu ----------
  /** Chữ trong đoạn kèm vị trí; địa chỉ web, email được che để không thành từ. */
  function tokensOf(text) {
    const safe = text.replace(NOISE, (m) => m.replace(/[^.]/g, ' ').replace(/\./g, ' '));
    return [...safe.matchAll(TOKEN)].map((m) => ({ surface: m[0], start: m.index, end: m.index + m[0].length }));
  }

  /** Câu kèm vị trí { start, end } trong đoạn; xuống dòng cũng là hết câu. */
  function sentencesOf(text) {
    const safe = text.replace(/\b(Mr|Ms|Mrs|Dr|Mt|St|Inc|Co|Ltd|No|a\.m|p\.m|e\.g|i\.e)\.(?=[ \t]+\p{N}|[ \t]+\p{Ll})|\b(Mr|Ms|Mrs|Dr|Mt|St)\./gu,
      (m) => m.replace(/\./g, '\u0002'));
    const out = [];
    const push = (a, b) => {
      while (a < b && /\s/.test(text[a])) a++;
      while (b > a && /\s/.test(text[b - 1])) b--;
      if (b > a) out.push({ start: a, end: b, sentence: text.slice(a, b) });
    };
    let from = 0;
    for (const m of safe.matchAll(/[.!?]+["”’)\]]*(?=\s+["“‘(]?[\p{Lu}\p{N}]|\s*$)|\r?\n/gu)) {
      const to = m.index + m[0].length;
      push(from, to);
      from = to;
    }
    push(from, text.length);
    return out;
  }

  // ---------- Phân loại từ ----------
  /** Mục của lemma nhận chữ này làm dạng biến đổi: { key, entry } | null. */
  function formOf(word, core) {
    const key = (TA.dict.inflectionIndex(core).get(word) || []).find((l) => own(core.w, l));
    return key ? { key, entry: core.w[key] } : null;
  }
  /** Chữ có ký tự ngoài ASCII mà lõi không có: coi là tiếng Việt (hoặc chữ lạ), bỏ qua. */
  const isForeign = (surface, core) => /[^\x00-\x7F’]/.test(surface) && !(core && own(core.w, TA.dict.coreKey(surface)));
  /** Đoạn chủ yếu là tiếng Việt thì không trang trí, không ngắt cụm. */
  function isVietnamese(tokens, core) {
    const words = tokens.filter((t) => /\p{L}/u.test(t.surface));
    return !!words.length && words.filter((t) => isForeign(t.surface, core)).length / words.length >= 0.25;
  }

  /** Tên riêng: sau Mr./Ms./Mrs./Dr., hoặc viết hoa giữa câu mà lõi không có chữ thường. */
  function isProper(text, tok, sentenceStart, core) {
    const before = text.slice(sentenceStart, tok.start);
    if (/\b(Mr|Ms|Mrs|Dr)\.?\s+$/.test(before)) return true;
    const head = before.replace(/[\s"“‘(]+$/, '');
    if (!/^\p{Lu}/u.test(tok.surface) || !head || /[.!?:—|]$/.test(head)) return false;
    const key = TA.dict.coreKey(tok.surface).replace(/'s?$/, '');
    return !BASIC.has(key) && !own(core.w, key) && !formOf(key, core);
  }

  const isFunction = (key) => {
    const words = TA.harvest && TA.harvest.FUNCTION_WORDS;
    return /n't$|^(?:i|you|he|she|it|we|they|there|that|what|who|let)'(?:s|re|ve|ll|d|m)$/.test(key) || !!(words && words.has(key));
  };

  function contextOf(state, core) {
    const probe = state && state.knownWords && state.knownWords.probeDoneAt;
    return {
      core,
      cards: TA.probe.cardIndex(state, core),
      known: TA.probe.knownIndex(state, core),
      hasProbe: !!probe && TA.store.known.isDate(probe),
    };
  }

  /** { lemma, status: 'known' | 'learning' | 'toeic' | 'rare' | 'plain' } của một chữ. */
  function classify(surface, ctx) {
    const { core } = ctx;
    const key = TA.dict.coreKey(surface).replace(/'s?$/, (m) => (isFunction(TA.dict.coreKey(surface)) ? m : ''));
    if (isFunction(key) || BASIC.has(key)) return { lemma: key, status: 'known' };
    const hit = TA.dict.entryOf(key, core);
    const form = formOf(key, core);
    const keys = [...new Set([hit && hit.key, form && form.key, key].filter(Boolean))];
    const lemma = keys[0];
    const card = keys.map((k) => ctx.cards.get(k)).find(Boolean);
    if (card) return { lemma, status: card.mature ? 'known' : 'learning' };
    if (keys.some((k) => ctx.known.has(k))) return { lemma, status: 'known' };
    const ranked = (e) => e && e.l && ['t', 'b', 'ng', 'nw'].some((f) => Number.isInteger(e.l[f]));
    const entry = ranked(hit && hit.entry) ? hit.entry : ranked(form && form.entry) ? form.entry : null;
    if (!entry) {
      const parts = hit ? [] : key.split('-');
      return { lemma, status: parts.length > 1 && parts.every((p) => classify(p, ctx).status === 'known') ? 'known' : hit || parts.length < 2 ? 'rare' : 'plain' };
    }
    const l = entry.l;
    if (Number.isInteger(l.ng) && l.ng <= NGSL_KNOWN) return { lemma, status: 'known' };
    if (Number.isInteger(l.t) || Number.isInteger(l.b)) return { lemma, status: 'toeic' };
    return { lemma, status: 'plain' };
  }

  /** Từ và câu của một đoạn (bỏ số, tên riêng, tiếng Việt). */
  function scan(text, ctx) {
    const tokens = tokensOf(text);
    const sentences = sentencesOf(text);
    if (isVietnamese(tokens, ctx.core)) return { words: [], sentences: [] };
    const sentenceAt = (i) => sentences.find((s) => i >= s.start && i < s.end) || { start: 0 };
    const candidates = tokens.filter((t) => /\p{L}/u.test(t.surface) && !/\p{N}/u.test(t.surface) && t.surface.length > 1
      && !HONORIFICS.has(t.surface.toLowerCase()) && !isForeign(t.surface, ctx.core));
    const proper = new Set(candidates.filter((t) => isProper(text, t, sentenceAt(t.start).start, ctx.core)).map((t) => t.surface));
    const words = candidates.filter((t) => !proper.has(t.surface)).map((t) => ({ word: TA.dict.coreKey(t.surface), ...t, ...classify(t.surface, ctx) }));
    const out = sentences.map((s) => {
      const mine = words.filter((w) => w.start >= s.start && w.start < s.end);
      const unknown = [...new Map(mine.filter((w) => UNKNOWN.includes(w.status)).map((w) => [w.lemma, w])).values()];
      const length = tokens.filter((t) => t.start >= s.start && t.start < s.end).length;
      const oneT = unknown.length === 1 && length >= MIN_1T_WORDS;
      return { ...s, unknown: unknown.map((w) => w.word), oneT, targetWord: oneT ? unknown[0].word : null };
    });
    return { words, sentences: out };
  }

  const off = () => ({ enabled: false, hasProbe: false, coveragePct: null, unseenToeic: 0, label: '', note: '', words: [], sentences: [] });

  function summary(ctx, words, sentences) {
    const unseenToeic = new Set(words.filter((w) => w.status === 'toeic').map((w) => w.lemma)).size;
    const coveragePct = ctx.hasProbe && words.length ? Math.round((words.filter((w) => w.status === 'known').length / words.length) * 100) : null;
    const label = coveragePct !== null ? `Bạn đã quen ${coveragePct}% số từ` : ctx.hasProbe ? '' : `${unseenToeic} từ TOEIC chưa có trong sổ`;
    return { enabled: true, hasProbe: ctx.hasProbe, coveragePct, unseenToeic, label, note: coveragePct !== null ? NOTE : '', words, sentences };
  }

  const coreFrom = (core) => core || (TA.dict && TA.dict.current()) || null;

  /** Phân tích một đoạn chữ; đang thi hoặc chưa nạp lõi từ điển thì enabled: false. */
  function analyze(text, state, { core, locked } = {}) {
    const lib = coreFrom(core);
    if (isLocked(locked) || !lib) return off();
    const ctx = contextOf(state, lib);
    const { words, sentences } = scan(String(text || ''), ctx);
    return summary(ctx, words, sentences);
  }

  // ---------- Ngắt cụm ----------
  /** Vị trí ngắt trong một câu, chọn sao cho mỗi cụm 3–7 từ (ưu tiên sau dấu phẩy). */
  function cutsIn(sentence) {
    const tokens = tokensOf(sentence);
    const n = tokens.length;
    if (n < MIN_CHUNK * 2) return [];
    const word = (i) => tokens[i].surface.toLowerCase();
    const marker = (w) => PREPOSITIONS.has(w) || CONJUNCTIONS.has(w) || RELATIVES.has(w);
    const points = [{ i: 0, gain: 0, at: 0 }];
    for (let i = 1; i < n; i++) {
      const gap = sentence.slice(tokens[i - 1].end, tokens[i].start);
      const comma = /[,;:—–()]/.test(gap);
      const prev = word(i - 1);
      const w = word(i);
      let gain = 0;
      if (comma) gain = 3;
      else if (!marker(prev) && !DETERMINERS.has(prev)) gain = RELATIVES.has(w) || CONJUNCTIONS.has(w) ? 2 : PREPOSITIONS.has(w) ? 1 : 0;
      if (!gain) continue;
      const open = /["“‘(]+$/.exec(gap);
      points.push({ i, gain, at: tokens[i].start - (open ? open[0].length : 0) });
    }
    points.push({ i: n, gain: 0, at: sentence.length });
    const cost = (len) => (len < MIN_CHUNK ? 100 * (MIN_CHUNK - len) : len > MAX_CHUNK ? 10 * (len - MAX_CHUNK) : 0);
    const best = [{ score: 0, from: -1 }];
    for (let j = 1; j < points.length; j++) {
      best[j] = { score: Infinity, from: 0 };
      for (let k = 0; k < j; k++) {
        const score = best[k].score + cost(points[j].i - points[k].i) - points[j].gain;
        if (score < best[j].score) best[j] = { score, from: k };
      }
    }
    const cuts = [];
    for (let j = best[points.length - 1].from; j > 0; j = best[j].from) cuts.unshift(points[j].at);
    return cuts;
  }

  /** Vị trí (chỉ số ký tự) cần chèn "/" trong đoạn; đang thi hoặc đoạn tiếng Việt thì []. */
  function slashPoints(text, { core, locked } = {}) {
    if (isLocked(locked)) return [];
    const s = String(text || '');
    if (isVietnamese(tokensOf(s), coreFrom(core))) return [];
    return sentencesOf(s).flatMap((x) => cutsIn(x.sentence).map((at) => at + x.start));
  }

  /** Các cụm của một câu (nối lại đúng bằng câu gốc); đang thi thì []. */
  function chunkSentence(sentence, opts = {}) {
    if (isLocked(opts.locked)) return [];
    const s = String(sentence || '');
    const edges = [0, ...slashPoints(s, opts), s.length];
    return edges.slice(1).map((b, i) => s.slice(edges[i], b)).filter(Boolean);
  }

  // ---------- Gắn vào trang ----------
  const classes = (el) => String((el.getAttribute && el.getAttribute('class')) || el.className || '').split(/\s+/);
  const attr = (el, name) => (el.getAttribute ? el.getAttribute(name) : null);
  const skipped = (el) => SKIP_TAGS.has(String(el.tagName).toUpperCase()) || classes(el).includes('cut')
    || attr(el, 'data-no-aid') !== null || attr(el, 'contenteditable') !== null;

  /** Các đoạn chữ liền mạch (một khối): { text, parts: [{ node, start }] }. */
  function runsOf(container) {
    const runs = [];
    let run = { text: '', parts: [] };
    const flush = () => {
      if (run.parts.length) runs.push(run);
      run = { text: '', parts: [] };
    };
    const walk = (el) => {
      for (const node of [...el.childNodes]) {
        if (node.nodeType === 3) {
          run.parts.push({ node, start: run.text.length });
          run.text += node.nodeValue;
        } else if (node.nodeType === 1) {
          const tag = String(node.tagName).toUpperCase();
          if (tag === 'BR') run.text += '\n';
          else if (skipped(node)) run.text += ' ';
          else if (BLOCK_TAGS.has(tag)) { flush(); walk(node); flush(); } else walk(node);
        }
      }
    };
    walk(container);
    flush();
    return runs;
  }

  /** Gỡ mọi trang trí đã gắn, trả chữ về như cũ. */
  function clear(container, { locked } = {}) {
    if (!container || isLocked(locked)) return false;
    const walk = (el) => {
      let touched = false;
      for (const node of [...el.childNodes]) {
        if (node.nodeType !== 1) continue;
        const c = classes(node);
        if (c.includes('ra-1t') || (c.includes('cut') && attr(node, 'aria-hidden') === 'true' && !node.textContent)) {
          el.removeChild(node);
          touched = true;
        } else if (c.includes('ra-word')) {
          for (const child of [...node.childNodes]) el.insertBefore(child, node);
          el.removeChild(node);
          touched = true;
        } else walk(node);
      }
      if (touched) el.normalize();
    };
    walk(container);
    return true;
  }

  function make(doc, tag, attrs) {
    const el = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }

  /** Thay một nút chữ bằng chữ xen các trang trí; ops: { at, end?, make } theo vị trí trong nút. */
  function splice(node, ops) {
    const doc = node.ownerDocument;
    const parent = node.parentNode;
    const text = node.nodeValue;
    let done = 0;
    const put = (child) => parent.insertBefore(child, node);
    const upTo = (to) => {
      if (to > done) put(doc.createTextNode(text.slice(done, to)));
      done = Math.max(done, to);
    };
    for (const op of ops.sort((a, b) => a.at - b.at || a.order - b.order)) {
      upTo(op.at);
      const el = op.make(doc);
      if (op.end !== undefined) {
        el.appendChild(doc.createTextNode(text.slice(op.at, op.end)));
        done = op.end;
      }
      put(el);
    }
    upTo(text.length);
    parent.removeChild(node);
  }

  /**
   * Gắn gạch chân, nút 1T và dấu ngắt cụm vào container mà không đổi textContent; gọi lại được nhiều lần.
   * slash mặc định theo state.settings.vocabUpgrade.slashReading. Đang thi thì không sửa gì.
   */
  function decorate(container, state, { core, slash, locked, marks = true } = {}) {
    if (!container || isLocked(locked)) return off();
    clear(container);
    const lib = coreFrom(core);
    const wantSlash = slash === undefined
      ? !!(state && state.settings && ((state.settings.vocabUpgrade && state.settings.vocabUpgrade.slashReading) || state.settings.slashReading)) : !!slash;
    const ctx = lib ? contextOf(state, lib) : null;
    const allWords = [];
    const allSentences = [];
    for (const run of runsOf(container)) {
      const found = ctx ? scan(run.text, ctx) : { words: [], sentences: [] };
      allWords.push(...found.words);
      allSentences.push(...found.sentences);
      const ops = new Map();
      const partAt = (i) => run.parts.find((p) => i >= p.start && i < p.start + p.node.nodeValue.length);
      const add = (part, op) => ops.set(part.node, [...(ops.get(part.node) || []), op]);
      const sentenceOf = (i) => (found.sentences.find((s) => i >= s.start && i < s.end) || {}).sentence || '';
      if (wantSlash) {
        for (const at of slashPoints(run.text, { core: lib })) {
          const part = partAt(at);
          if (part) add(part, { at: at - part.start, order: 1, make: (doc) => make(doc, 'span', { class: 'cut', 'aria-hidden': 'true' }) });
        }
      }
      if (marks) {
        for (const w of found.words.filter((x) => MARKED.has(x.status))) {
          const part = partAt(w.start);
          if (!part || w.end > part.start + part.node.nodeValue.length) continue;
          add(part, {
            at: w.start - part.start, end: w.end - part.start, order: 2,
            make: (doc) => make(doc, 'span', { class: `ra-word ra-word--${w.status}`, 'data-ra-word': w.word, 'data-ra-sentence': sentenceOf(w.start) }),
          });
        }
        for (const s of found.sentences.filter((x) => x.oneT)) {
          const part = partAt(s.end - 1);
          if (!part) continue;
          add(part, {
            at: s.end - part.start, order: 0,
            make: (doc) => make(doc, 'button', {
              type: 'button', class: 'ra-1t', 'data-ra-word': s.targetWord, 'data-ra-sentence': s.sentence,
              'aria-label': `Câu có một từ chưa quen: ${s.targetWord}. Bấm để tra.`,
            }),
          });
        }
      }
      for (const [node, list] of ops) splice(node, list);
    }
    return ctx ? summary(ctx, allWords, allSentences) : off();
  }

  /** Từ được bấm (gạch chân hoặc 1T) → đối số cho TA.lookup.open; bấm chỗ khác hoặc đang thi thì null. */
  function pickedFrom(target, { locked } = {}) {
    if (isLocked(locked)) return null;
    const el = target && target.closest ? target.closest('[data-ra-word]') : null;
    if (!el) return null;
    return {
      word: el.getAttribute('data-ra-word'), sentence: el.getAttribute('data-ra-sentence') || '',
      rect: el.getBoundingClientRect ? el.getBoundingClientRect() : null, returnFocus: el,
    };
  }

  /** Gộp tóm tắt của nhiều vùng đã trang trí. */
  function combine(list) {
    const on = list.filter((x) => x.enabled);
    return on.length ? summary(on[0], on.flatMap((x) => x.words), on.flatMap((x) => x.sentences)) : off();
  }

  TA.readingAid = { analyze, slashPoints, chunkSentence, decorate, clear, pickedFrom, combine };
})(window.TA);
