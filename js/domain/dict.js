/**
 * Từ điển offline trong ứng dụng (nạp lười bằng <script> để chạy cả file://) và chuẩn hoá/kiểm chéo IPA.
 * Giữ khớp logic với tools/lib/dict-core.mjs, tools/lib/dict.mjs và tools/lib/ipa.mjs.
 */
(function (TA) {
  'use strict';

  const CORE_SRC = 'data/tu-dien-loi.js';
  const LEARNER_SRC = 'data/tu-dien-hoc-tap.js';
  const VI_SRC = 'data/tu-dien-vi.js';
  const POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr'];
  const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

  // ---------- Nạp lõi ----------
  /** Lõi đã nạp (window.TA_DICT_CORE đúng dạng) hoặc null. */
  function current() {
    const c = window.TA_DICT_CORE;
    return c && typeof c === 'object' && c.w && typeof c.w === 'object' ? c : null;
  }
  const isLoaded = () => !!current();

  /** Kho từ điển học tập có cấu trúc (data/tu-dien-hoc-tap.js: window.TA_DICT_LEARNER) hoặc null. */
  function currentLearner() {
    const c = window.TA_DICT_LEARNER;
    return c && typeof c === 'object' && c.w && typeof c.w === 'object' ? c : null;
  }

  /** Từ điển Anh–Việt offline (data/tu-dien-vi.js: window.TA_DICT_VI) hoặc null; thiếu tệp thì mọi hàm tra chạy như cũ. */
  function currentVi() {
    const c = window.TA_DICT_VI;
    return c && typeof c === 'object' && c.entries && typeof c.entries === 'object' ? c : null;
  }

  let pending = null;
  let pendingLearner = null;
  let pendingVi = null;
  /**
   * Nạp lõi một lần → Promise của lõi: chèn <script src="data/tu-dien-loi.js" async> vào trang. Tệp thiếu hoặc hỏng thì
   * Promise bị từ chối (gỡ thẻ; lần gọi sau thử lại). Nạp xong báo TA.bus 'dict:core' để trang đang mở vẽ lại nhãn mức độ.
   * doc, src: thay được khi test.
   */
  function ensureCore({ doc = typeof document === 'undefined' ? null : document, src = CORE_SRC } = {}) {
    const ready = current();
    if (ready) return Promise.resolve(ready);
    if (pending) return pending;
    if (!doc || typeof doc.createElement !== 'function') return Promise.reject(new Error('không có trang để nạp lõi từ điển'));
    pending = new Promise((resolve, reject) => {
      const s = doc.createElement('script');
      const fail = (msg) => {
        pending = null;
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error(msg));
      };
      s.onload = () => {
        const c = current();
        if (!c) { fail('tệp lõi từ điển không đúng dạng'); return; }
        resolve(c);
        if (TA.bus) TA.bus.emit('dict:core', c);
      };
      s.onerror = () => {
        console.warn(`[dict] không tải được ${src}; thiếu tệp thì dựng lại: node tools/dict-build.mjs`);
        fail('Nhịp chưa đọc được từ điển trên máy. Kiểm tra Nhịp còn đang chạy (mở lại bằng biểu tượng Nhịp TOEIC), rồi thử lại.');
      };
      s.async = true;
      s.src = src;
      s.setAttribute('data-dict-core', '1');
      (doc.head || doc.body || doc.documentElement).appendChild(s);
    });
    return pending;
  }

  /**
   * Nạp lười kho từ điển học tập TOEIC (data/tu-dien-hoc-tap.js) bằng thẻ <script async> (chạy cả khi mở bằng file://).
   * Thiếu tệp hoặc lỗi thì trả Promise bị từ chối gọn (caller dùng .catch(() => null) để lùi mượt về lõi mở).
   */
  function ensureLearner({ doc = typeof document === 'undefined' ? null : document, src = LEARNER_SRC } = {}) {
    const ready = currentLearner();
    if (ready) return Promise.resolve(ready);
    if (pendingLearner) return pendingLearner;
    if (!doc || typeof doc.createElement !== 'function') return Promise.reject(new Error('không có trang để nạp từ điển học tập'));
    pendingLearner = new Promise((resolve, reject) => {
      const s = doc.createElement('script');
      const fail = (msg) => {
        pendingLearner = null;
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error(msg));
      };
      s.onload = () => {
        const c = currentLearner();
        if (!c) { fail('tệp từ điển học tập không đúng dạng'); return; }
        resolve(c);
        if (TA.bus) TA.bus.emit('dict:learner', c);
      };
      s.onerror = () => fail(`không tải được ${src}`);
      s.async = true;
      s.src = src;
      s.setAttribute('data-dict-learner', '1');
      (doc.head || doc.body || doc.documentElement).appendChild(s);
    });
    return pendingLearner;
  }

  /** Nạp lười từ điển Anh–Việt như ensureLearner; xong thì báo 'dict:vi'. Đã có sẵn nhờ thẻ <script> trong trang thì trả ngay. */
  function ensureVi({ doc = typeof document === 'undefined' ? null : document, src = VI_SRC } = {}) {
    const ready = currentVi();
    if (ready) return Promise.resolve(ready);
    if (pendingVi) return pendingVi;
    if (!doc || typeof doc.createElement !== 'function') return Promise.reject(new Error('không có trang để nạp từ điển Anh–Việt'));
    pendingVi = new Promise((resolve, reject) => {
      const s = doc.createElement('script');
      const fail = (msg) => {
        pendingVi = null;
        if (s.parentNode) s.parentNode.removeChild(s);
        reject(new Error(msg));
      };
      s.onload = () => {
        const c = currentVi();
        if (!c) { fail('tệp từ điển Anh–Việt không đúng dạng'); return; }
        resolve(c);
        if (TA.bus) TA.bus.emit('dict:vi', c);
      };
      s.onerror = () => fail(`không tải được ${src}`);
      s.async = true;
      s.src = src;
      s.setAttribute('data-dict-vi', '1');
      (doc.head || doc.body || doc.documentElement).appendChild(s);
    });
    return pendingVi;
  }

  // ---------- Tra lõi (như tools/lib/dict-core.mjs; lõi là tham số cuối, mặc định lõi đã nạp) ----------
  /** Khoá tra: chữ thường, bỏ khoảng trắng thừa, nháy cong → nháy thẳng. */
  const coreKey = (w) => String(w || '').normalize('NFC').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  const stripMarks = (w) => String(w || '').normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
  const arr = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]);
  const FORM_SLOTS = ['pl', 's', 'pa', 'pp', 'ing', 'cmp', 'sup'];

  const ACCENTS = new WeakMap();
  /** Dạng bỏ dấu → [khoá có dấu] (resume → ["résumé"]); dựng một lần cho mỗi lõi. */
  function accentIndex(core) {
    if (ACCENTS.has(core)) return ACCENTS.get(core);
    const m = new Map();
    for (const k of Object.keys(core.w)) {
      const bare = stripMarks(k);
      if (bare !== k) m.set(bare, [...(m.get(bare) || []), k]);
    }
    ACCENTS.set(core, m);
    return m;
  }

  const INDEX = new WeakMap();
  /** Dạng biến đổi → [lemma] (went → ["go"], analyses → ["analysis"]); dựng một lần cho mỗi lõi. */
  function inflectionIndex(core = current()) {
    if (!core || !core.w) return new Map();
    if (INDEX.has(core)) return INDEX.get(core);
    const m = new Map();
    for (const [lemma, e] of Object.entries(core.w)) {
      const f = e && e.f;
      if (!f) continue;
      for (const k of [...FORM_SLOTS, 'x']) {
        for (const form of arr(f[k])) {
          const key = coreKey(form);
          if (!key || key === lemma) continue;
          const list = m.get(key) || [];
          if (!list.includes(lemma)) list.push(lemma);
          m.set(key, list);
        }
      }
    }
    // Một dạng thuộc nhiều lemma (analyses: analysis, analyse): lemma thường gặp hơn (hạng Google Books nhỏ hơn) trước
    const gb = (l) => (core.w[l] && core.w[l].l && Number.isInteger(core.w[l].l.gb) ? core.w[l].l.gb : Infinity);
    for (const list of m.values()) list.sort((a, b) => gb(a) - gb(b) || (a < b ? -1 : a > b ? 1 : 0));
    INDEX.set(core, m);
    return m;
  }

  /** Lemma nhận word làm dạng biến đổi: { key, entry, via: 'form' } | null. */
  function formEntry(word, core = current()) {
    if (!core || !core.w) return null;
    for (const l of inflectionIndex(core).get(coreKey(word)) || []) if (core.w[l]) return { key: l, entry: core.w[l], via: 'form' };
    return null;
  }

  /**
   * Mục từ của một từ: chính nó, không có thì lemma của dạng biến đổi, rồi khoá có dấu (entree → entrée).
   * { key, entry, via: 'lemma' | 'form' | 'accent', also?: [khoá có dấu khác để gợi ý] } | null.
   */
  function entryOf(word, core = current()) {
    if (!core || !core.w) return null;
    const key = coreKey(word);
    if (!key) return null;
    const own = Object.prototype.hasOwnProperty.call(core.w, key) ? core.w[key] : null;
    let hit = own ? { key, entry: own, via: 'lemma' } : formEntry(word, core);
    const also = (accentIndex(core).get(key) || []).filter((k) => !hit || k !== hit.key);
    if (!hit && also.length) { const k = also.shift(); hit = { key: k, entry: core.w[k], via: 'accent' }; }
    return hit && also.length ? { ...hit, also } : hit;
  }

  /**
   * Dạng biến đổi đầy đủ tên: { lemma, plural, thirdPerson, past, pastParticiple, ing, comparative, superlative, variants,
   * uncountable, all } | null. Mục riêng không có dạng (criteria, có trong danh sách CEFR) mà là dạng của lemma khác: lấy
   * dạng của lemma đó (criterion).
   */
  function formsOf(word, core = current()) {
    let hit = entryOf(word, core);
    if (hit && !hit.entry.f) hit = formEntry(word, core) || hit;
    if (!hit || !hit.entry.f) return null;
    const f = hit.entry.f;
    const first = (k) => arr(f[k])[0] || '';
    const out = {
      lemma: hit.key,
      plural: first('pl'), thirdPerson: first('s'), past: first('pa'), pastParticiple: first('pp') || first('pa'), ing: first('ing'),
      comparative: first('cmp'), superlative: first('sup'), variants: arr(f.x), uncountable: f.u === 1,
    };
    out.all = [...new Set([hit.key, ...FORM_SLOTS.flatMap((k) => arr(f[k])), ...arr(f.x)].map(coreKey).filter(Boolean))];
    return out;
  }

  /** Họ từ [{ word, pos }]. */
  function familyOf(word, core = current()) {
    const hit = entryOf(word, core);
    return hit ? arr(hit.entry.fa).filter((x) => Array.isArray(x) && x[0]).map(([w, p]) => ({ word: w, pos: p || '' })) : [];
  }

  /** Mức độ { cefr?, gb?, tsl?, ngsl?, bsl?, nawl? } (chỉ trường có) | null. */
  function levelOf(word, core = current()) {
    const hit = entryOf(word, core);
    const l = hit && hit.entry.l;
    if (!l) return null;
    const out = {};
    if (l.c) out.cefr = l.c;
    for (const [k, name] of [['gb', 'gb'], ['t', 'tsl'], ['ng', 'ngsl'], ['b', 'bsl'], ['nw', 'nawl']]) if (Number.isInteger(l[k])) out[name] = l[k];
    return Object.keys(out).length ? out : null;
  }

  /** Phiên âm nhân chứng của chính từ đó (không lấy của lemma) theo giọng 'us' | 'uk': ['/…/', …]. */
  function pronOf(word, accent = 'us', core = current()) {
    if (!core || !core.w) return [];
    const e = core.w[coreKey(word)];
    const list = e && e.pr ? arr(e.pr[accent === 'uk' ? 'uk' : 'us']) : [];
    return list.map((x) => `/${x}/`);
  }

  /**
   * Mọi thứ lõi biết về một từ: { word, lemma, via, also?, pos: [...], senses: [{ pos, en }], forms, family, synonyms,
   * antonyms, examples, level, pron: { us, uk, ukw? } } | null. pos (tuỳ chọn): nghĩa của từ loại này lên đầu. pron.ukw:
   * giọng Anh không ghi trọng âm (WikiPron), chỉ có khi không có uk và chỉ để hiển thị.
   * Có từ điển Anh–Việt (vi) thì nghĩa Anh khớp có thêm vi, viSource, và kết quả có thêm viSource, looseVi, viExamples (xem
   * lookupVi); không có thì kết quả y như trước. vi: null để tắt (vd. khi đã có bảng dịch Wiktionary trực tuyến).
   */
  function lookupCore(word, pos = '', core = current(), vi = currentVi()) {
    const hit = entryOf(word, core);
    if (!hit) return null;
    const e = hit.entry;
    const g = e.g && typeof e.g === 'object' ? e.g : {};
    let senses = Object.entries(g).flatMap(([p, list]) => arr(list).map((en) => ({ pos: p, en })));
    if (pos) senses = [...senses.filter((s) => s.pos === pos), ...senses.filter((s) => s.pos !== pos)];
    const ukw = arr(e.pr && e.pr.ukw).map((x) => `/${x}/`);
    const v = vi ? lookupVi(hit.key, pos, { core, vi }) : null;
    const merged = v ? attachVi(senses, v) : null;
    if (merged) senses = merged.senses;
    return {
      word: String(word || '').trim(), lemma: hit.key, via: hit.via, ...(hit.also ? { also: hit.also } : {}),
      pos: arr(e.p), senses,
      forms: formsOf(hit.key, core),
      family: familyOf(hit.key, core),
      synonyms: arr(e.sy), antonyms: arr(e.an), examples: arr(e.x),
      level: levelOf(hit.key, core),
      pron: { us: lemmaPron(hit, 'us', pos, core), uk: lemmaPron(hit, 'uk', pos, core), ...(ukw.length ? { ukw } : {}) },
      ...(v ? { viSource: v.viSource, looseVi: merged.looseVi, viExamples: v.examples } : {}),
    };
  }

  // ---------- Từ điển Anh–Việt ----------
  const posFirst = (list, pos) => (pos ? [...list.filter((s) => s.pos === pos), ...list.filter((s) => s.pos !== pos)] : list);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /**
   * Nghĩa Việt và câu song ngữ của một từ trong TA_DICT_VI: { word, lemma, viSource, looseVi, examples } | null.
   * looseVi: [{ pos, vi, en?, viSource: 'wiktionary', reverse? }]; en: chú nghĩa của bảng dịch; reverse: suy từ mục từ tiếng Việt có
   * chú nghĩa đúng bằng từ này. examples: [{ en, vi, source: 'tatoeba', license, licenseUrl, credit, url, viUrl }].
   * viSource là '' khi chỉ có câu ví dụ. Dạng biến đổi dùng mục của lemma.
   */
  function lookupVi(word, pos = '', { core = current(), vi = currentVi() } = {}) {
    if (!vi || !vi.entries) return null;
    const key = coreKey(word);
    if (!key) return null;
    let lemma = hasOwn(vi.entries, key) ? key : '';
    if (!lemma && core) {
      const hit = entryOf(word, core);
      if (hit && hasOwn(vi.entries, hit.key)) lemma = hit.key;
    }
    const e = lemma ? vi.entries[lemma] : null;
    if (!e) return null;
    const looseVi = [];
    for (const [p, list] of Object.entries(e.m || {})) for (const [text, en] of arr(list)) looseVi.push({ pos: p, vi: text, ...(en ? { en } : {}), viSource: 'wiktionary' });
    for (const [p, list] of Object.entries(e.r || {})) for (const text of arr(list)) looseVi.push({ pos: p, vi: text, viSource: 'wiktionary', reverse: true });
    const meta = arr(vi.sources).find((s) => s && s.id === 'tatoeba') || {};
    const page = meta.sentenceUrl || 'https://tatoeba.org/en/sentences/show/';
    const name = (i) => arr(vi.authors)[i] || '';
    const examples = arr(e.x).map((i) => arr(vi.examples)[i]).filter(Array.isArray).map(([en, text, idEn, idVi, byEn, byVi]) => ({
      en, vi: text, source: 'tatoeba', license: meta.license || 'CC BY 2.0 FR', licenseUrl: meta.licenseUrl || 'https://creativecommons.org/licenses/by/2.0/fr/',
      credit: `Tatoeba #${idEn} (${name(byEn)}), #${idVi} (${name(byVi)})`, url: `${page}${idEn}`, viUrl: `${page}${idVi}`,
    }));
    return { word: String(word || '').trim(), lemma, viSource: looseVi.length ? 'wiktionary' : '', looseVi: posFirst(looseVi, pos), examples };
  }

  const GLOSS_STOP = new Set('the and for with that this from someone something somebody one not used which who its his her their being been are was has have into other than'.split(' '));
  const glossWords = (s) => new Set((String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !GLOSS_STOP.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)));
  /**
   * Gắn mỗi nghĩa Việt có chú nghĩa vào nghĩa Anh cùng từ loại giống nhất (Jaccard ≥ 0,25; mỗi nghĩa Anh nhận một nhóm). Không đủ giống
   * thì để ở looseVi: không đặt nghĩa Việt cạnh nghĩa Anh khi chưa chắc.
   */
  function attachVi(senses, v) {
    const out = senses.map((s) => ({ ...s }));
    const words = out.map((s) => glossWords(s.en));
    const pairs = [];
    v.looseVi.forEach((t, i) => {
      if (!t.en) return;
      const a = glossWords(t.en);
      out.forEach((s, j) => {
        if (s.pos !== t.pos) return;
        const inter = [...a].filter((w) => words[j].has(w)).length;
        const score = inter ? inter / (a.size + words[j].size - inter) : 0;
        if (score >= 0.25) pairs.push({ i, j, score });
      });
    });
    const used = new Set();
    for (const { i, j } of pairs.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j)) {
      if (used.has(i) || out[j].vi) continue;
      used.add(i);
      Object.assign(out[j], { vi: v.looseVi[i].vi, viSource: v.looseVi[i].viSource });
    }
    return { senses: out, looseVi: v.looseVi.filter((_, i) => !used.has(i)) };
  }

  /**
   * Tra gộp mọi kho offline, nghĩa Việt theo thứ tự ưu tiên kho học tập → từ điển Anh–Việt, rồi nghĩa Anh của lõi. Kho nào chưa nạp thì bỏ.
   * → { word, lemma, via, viSource, vi: [{ pos, vi, en?, viSource, tag?, explain?, reverse? }], senses, looseVi,
   *     examples: [{ en, vi, source, license?, licenseUrl?, credit?, url?, viUrl? }], core, learner } | null.
   * vi: mọi nghĩa Việt (đã bỏ trùng), để hiển thị ngay. senses, looseVi: như lookupCore, để ghép theo nghĩa. viSource: nguồn của vi[0].
   */
  function lookup(word, pos = '', { core = current(), learner = currentLearner(), vi = currentVi() } = {}) {
    const c = core ? lookupCore(word, pos, core, vi) : null;
    const l = lookupLearner(word, pos, learner, core);
    const v = lookupVi(word, pos, { core, vi });
    if (!c && !l && !v) return null;
    const all = [], seen = new Set();
    const add = (x) => {
      const k = `${x.pos}|${x.vi.normalize('NFC').toLowerCase()}`;
      if (!seen.has(k)) { seen.add(k); all.push(x); }
    };
    for (const s of (l && l.senses) || []) add({ pos: s.pos, vi: s.vi, viSource: 'nhip-toeic', ...(s.tag ? { tag: s.tag } : {}), ...(s.explain ? { explain: s.explain } : {}) });
    for (const s of (v && v.looseVi) || []) add(s);
    const ranked = posFirst(all, pos);
    return {
      word: String(word || '').trim(), lemma: (c || l || v).lemma, via: c ? c.via : 'lemma',
      viSource: ranked.length ? ranked[0].viSource : '', vi: ranked,
      senses: c ? c.senses : [], looseVi: c ? c.looseVi || [] : (v && v.looseVi) || [],
      examples: [...((l && l.senses) || []).flatMap((s) => s.examples.map((x) => ({ ...x, source: 'nhip-toeic' }))), ...((v && v.examples) || [])],
      core: c, learner: l,
    };
  }

  /** Phiên âm của đầu mục để hiển thị: động từ resume không nhận cách đọc của résumé. */
  function lemmaPron(hit, accent, pos, core) {
    const list = pronOf(hit.key, accent, core);
    if (!TA.dictRank) return list;
    return TA.dictRank.verbPron(list, { word: hit.key, also: accentIndex(core).get(hit.key), pos, parts: arr(hit.entry.p) });
  }

  // ---------- Khối "dict" từ lõi (như mergeDict({ core }) của tools/lib/dict.mjs) ----------
  const cut = (s, n) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    if (t.length <= n) return t;
    const c = t.slice(0, n - 1);
    return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)).replace(/[,;:\s]+$/, '')}…`;
  };
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const near = (a, b) => { const x = norm(a), y = norm(b); return x === y || (x.length > 25 && y.length > 25 && (x.startsWith(y.slice(0, 25)) || y.startsWith(x.slice(0, 25)))); };
  const ARCHAIC_EX_RE = /\b(thou|thee|thy|thine|hath|doth|shalt|ere|quoth|alas|hark|forsooth|betwixt|wherefore)\b/i;
  const OFFDOMAIN_EX_RE = /\b(terrorist|terrorists|murder|murdered|parole|hijab|algeria|commute with each other|eigenvalue|polynomial|homomorphism|theorem)\b/i;
  const GENERIC_NAME_EX_RE = /\b(Tom|Mary|Sami|Yanni|Janos|Layla)\b/;
  const VAGUE_START_EX_RE = /^(This|That|It|They)\s+(whole\s+thing|is|was|are|were)\b/i;
  const PRACTICAL_EX_RE = /\b(office|company|meeting|client|customer|schedule|flight|train|hotel|airport|report|budget|contract|manager|employee|staff|department|project|delivery|shipment|order|invoice|receipt|conference|branch|service|policy|ticket|passenger|station|street|traffic|parking|building|store|price|payment|email|document|team|work|business|travel|trip|room|fee|cost|deadline|plan|system|equipment|product|venue|expenses|refund|seminar|applicant|warehouse)\b/i;
  const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function scoreExample(text, word = '', { forms = null, collocations = null } = {}) {
    // Bản chung ở dict-rank.js; phần dưới chỉ chạy khi trang hoặc test không nạp tệp đó
    if (TA.dictRank) return TA.dictRank.scoreExample(text, word, forms, { collocations });
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    if (!s) return -100;
    const words = s.split(/\s+/).filter(Boolean);
    let score = 0;
    if (/^[A-Z“"']/.test(s)) score += 2;
    if (/[.?!]["”']?$/.test(s)) score += 3; else score -= 3;
    if (words.length >= 6 && words.length <= 24) score += 3;
    else if (words.length === 5 || (words.length > 24 && words.length <= 28)) score += 1;
    else if (words.length < 5) score -= 6;
    else score -= 3;
    const ns = norm(s);
    const w = norm(word);
    const validForms = Array.isArray(forms) && forms.length ? [...new Set(forms.map(norm).filter(Boolean))] : (w ? [w] : []);
    if (validForms.length) {
      const exactHit = validForms.some((f) => new RegExp(`\\b${escRe(f)}\\b`).test(ns));
      if (exactHit) score += 4;
      else if (w && ns.includes(w.length > 4 ? w.slice(0, -1) : w)) score += (Array.isArray(forms) && forms.length ? -4 : 1);
    }
    if (PRACTICAL_EX_RE.test(s)) score += 3;
    if (Array.isArray(collocations) && collocations.length) {
      const hitCol = collocations.some((c) => {
        const nc = norm(typeof c === 'string' ? c : c && c.text);
        return nc && nc.includes(' ') && ns.includes(nc);
      });
      if (hitCol) score += 3;
    }
    if (ARCHAIC_EX_RE.test(s)) score -= 8;
    if (OFFDOMAIN_EX_RE.test(s)) score -= 7;
    if (GENERIC_NAME_EX_RE.test(s)) score -= 4;
    if (words.length < 9 && VAGUE_START_EX_RE.test(s)) score -= 3;
    if (/\[[^\]]{12,}\]|\([^)]{24,}\)/.test(s)) score -= 2;
    return score;
  }
  function rankExamples(list, word = '', opts = {}) {
    return [...(list || [])]
      .map((item, idx) => ({ item, idx, sc: scoreExample(typeof item === 'string' ? item : item && item.en, word, opts) }))
      .sort((a, b) => b.sc - a.sc || a.idx - b.idx)
      .map((x) => x.item);
  }

  /**
   * Tra kho học tập có cấu trúc (data/tu-dien-hoc-tap.js): nhận cả dạng biến đổi (reimbursed → reimburse qua lõi).
   * Trả { word, lemma, senses: [{ pos, tag, vi, explain, examples: [{ en, vi }] }], phrases: [{ en, vi }], note } | null.
   */
  function lookupLearner(word, pos = '', learner = currentLearner(), core = current()) {
    if (!learner || !learner.w) return null;
    const key = coreKey(word);
    if (!key) return null;
    let lemma = Object.prototype.hasOwnProperty.call(learner.w, key) ? key : '';
    if (!lemma && core) {
      const hit = entryOf(word, core);
      if (hit && Object.prototype.hasOwnProperty.call(learner.w, hit.key)) lemma = hit.key;
    }
    if (!lemma) return null;
    const raw = learner.w[lemma];
    if (!raw || typeof raw !== 'object') return null;
    let senses = (Array.isArray(raw.s) ? raw.s : []).map((s) => ({
      pos: POS.includes(s.p) ? s.p : '',
      tag: String(s.t || '').trim(),
      vi: String(s.v || '').trim(),
      explain: String(s.d || '').trim(),
      examples: (Array.isArray(s.x) ? s.x : [])
        .map((pair) => (Array.isArray(pair) ? { en: String(pair[0] || '').trim(), vi: String(pair[1] || '').trim() } : null))
        .filter((x) => x && x.en),
    })).filter((s) => s.vi);
    if (pos) senses = [...senses.filter((s) => s.pos === pos), ...senses.filter((s) => s.pos !== pos)];
    const phrases = (Array.isArray(raw.c) ? raw.c : [])
      .map((pair) => (Array.isArray(pair) ? { en: String(pair[0] || '').trim(), vi: String(pair[1] || '').trim() } : null))
      .filter((p) => p && p.en);
    const note = String(raw.n || '').trim();
    if (!senses.length && !phrases.length && !note) return null;
    return { word: String(word || '').trim(), lemma, senses, phrases, note };
  }

  /**
   * Trích tối đa `max` câu ví dụ có thật từ chính buổi học, bài tập, bài chép chính tả của người học (source: "tai-lieu").
   * 100% offline, tái hiện lợi thế ngữ cảnh thật kiểu eJOY từ chính tài liệu đang học.
   */
  function sessionExamples(word, state, { max = 2, core = current() } = {}) {
    const w = coreKey(word);
    if (!w || !state || typeof state !== 'object') return [];
    const formSet = new Set([w]);
    const cf = formsOf(word, core);
    if (cf && Array.isArray(cf.all)) for (const f of cf.all) formSet.add(coreKey(f));
    if (TA.vocab && typeof TA.vocab.inflections === 'function') {
      for (const f of TA.vocab.inflections(word)) formSet.add(coreKey(f));
    }
    const forms = [...formSet].filter(Boolean);
    // \b chỉ hiểu A–Z nên trượt với résumé, café: biên là chữ cái và số Unicode
    const matchRe = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${forms.map(escRe).join('|')})(?![\\p{L}\\p{N}_])`, 'iu');
    const cands = [];
    const seen = new Set();
    const pushSent = (rawText, from) => {
      const s = String(rawText || '').replace(/\s+/g, ' ').trim();
      if (!s || s.length < 24 || s.length > 260) return;
      const wc = s.split(/\s+/).length;
      if (wc < 6 || wc > 28) return;
      if (!matchRe.test(s)) return;
      if (!/^[A-Z“"']/.test(s) || !/[.?!]["”']?$/.test(s)) return;
      const k = norm(s);
      if (!k || seen.has(k)) return;
      seen.add(k);
      cands.push({ en: cut(s, 260), from, source: 'tai-lieu' });
    };
    const splitSentences = (block, from) => {
      const clean = String(block || '').replace(/\s+/g, ' ').trim();
      if (!clean || !matchRe.test(clean)) return;
      for (const part of clean.split(/(?<=[.?!])\s+(?=[A-Z“"'])/)) pushSent(part, from);
    };
    for (const d of state.dictations || []) {
      const label = d.title ? `Chép chính tả · ${d.title}` : 'Chép chính tả';
      for (const seg of d.segments || []) splitSentences(seg && seg.text, label);
    }
    for (const ex of state.exercises || []) {
      if (!ex || ex.status !== 'done') continue;
      const label = ex.title ? `Bài tập · ${ex.title}` : 'Bài tập';
      for (const p of ex.passages || []) {
        if (p && p.text) splitSentences(p.text, label);
      }
      for (const q of ex.questions || []) {
        if (q && q.prompt) splitSentences(q.prompt, label);
        if (q && q.passage) splitSentences(q.passage, label);
        if (q && q.stem) splitSentences(q.stem, label);
      }
    }
    for (const v of state.vocab || []) {
      if (v && v.example && coreKey(v.word) !== w) pushSent(v.example, 'Sổ từ của bạn');
    }
    return rankExamples(cands, word, { forms }).slice(0, max);
  }
  const plainForm = (x) => (/^[A-Za-z][A-Za-z'’ -]*$/.test(String(x || '').trim()) ? String(x).trim() : '');
  const FORM_KEYS = ['plural', 'past', 'pastParticiple', 'ing', 'comparative', 'superlative'];
  const FORM_RE = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;

  /**
   * Khối dict của một từ chỉ từ lõi offline (nguồn oewn cho nghĩa, ví dụ; agid cho dạng biến đổi), đúng hình
   * vocab[].dict: { retrieved?, senses: [{ pos, en, source }], forms, family, synonyms, antonyms, examples, level } | null.
   * today: ngày tra (YYYY-MM-DD) ghi vào retrieved.
   */
  function fromCore(word, pos = '', { today = '', core = current() } = {}) {
    const c = lookupCore(word, pos, core);
    if (!c) return null;
    const out = {};
    if (/^\d{4}-\d{2}-\d{2}$/.test(today)) out.retrieved = today;
    const order = [...new Set([pos, ...c.pos])].filter((p) => POS.includes(p));
    const senses = [];
    for (const p of order) {
      const en = [];
      for (const s of c.senses.filter((x) => x.pos === p)) if (en.length < 3 && !en.some((e) => near(e.en, s.en))) en.push({ pos: p, en: cut(s.en, 300), source: 'oewn' });
      senses.push(...en);
    }
    if (senses.length) out.senses = senses.slice(0, 30);
    const pick = (f) => Object.fromEntries(FORM_KEYS.map((k) => [k, plainForm(f[k])]).filter(([, v]) => v && FORM_RE.test(v)));
    const cf = c.forms ? pick({ plural: c.forms.uncountable ? '' : c.forms.plural, past: c.forms.past, pastParticiple: c.forms.past ? c.forms.pastParticiple : '', ing: c.forms.ing, comparative: c.forms.comparative, superlative: c.forms.superlative }) : {};
    if (Object.keys(cf).length) out.forms = { ...cf, source: 'agid' };
    const fam = c.family.filter((f) => f.word && POS.includes(f.pos)).slice(0, 12).map((f) => ({ word: cut(f.word, 60), pos: f.pos }));
    if (fam.length) out.family = fam;
    const list = (xs) => [...new Set(xs.map((x) => cut(x, 80)).filter(Boolean))].slice(0, 30);
    const syn = list(c.synonyms).slice(0, 12);
    if (syn.length) out.synonyms = syn;
    const ant = list(c.antonyms).slice(0, 8);
    if (ant.length) out.antonyms = ant;
    const ex = [];
    const exOpts = { forms: c.forms && c.forms.all };
    for (const e of rankExamples(c.examples, c.word, exOpts)) if (ex.length < 4 && !ex.some((x) => near(x.en, e))) ex.push({ en: cut(e, 300), source: 'oewn' });
    if (ex.length) out.examples = rankExamples(ex, c.word, exOpts);
    if (c.level) {
      const level = {};
      if (CEFR.includes(c.level.cefr)) level.cefr = c.level.cefr;
      for (const k of ['gb', 'tsl', 'ngsl', 'bsl', 'nawl']) if (Number.isInteger(c.level[k]) && c.level[k] > 0) level[k] = c.level[k];
      if (Object.keys(level).length) out.level = level;
    }
    return Object.keys(out).some((k) => k !== 'retrieved') ? out : null;
  }

  // Phiên âm: từ đây tới hết regularSuffix chép nguyên từ tools/lib/ipa.mjs (bộ tách, chuẩn hoá, so sánh, kiểm tra hợp lệ,
  // dạng biến đổi đều); sửa bên đó thì chép lại sang đây.

  // ---------- Bảng ký hiệu và bộ tách ----------
  /** Phụ âm của quy ước đích (24). */
  const CONSONANTS = ['p', 'b', 't', 'd', 'k', 'g', 'tʃ', 'dʒ', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'm', 'n', 'ŋ', 'l', 'r', 'j', 'w'];
  /** Nguyên âm của quy ước đích theo giọng (Mỹ: ɜː chỉ đứng trước r; ɪr er ʊr là nguyên âm + r). */
  const VOWELS = {
    uk: ['ɪ', 'e', 'æ', 'ɒ', 'ʌ', 'ʊ', 'ə', 'iː', 'ɑː', 'ɔː', 'uː', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'əʊ', 'aʊ', 'ɪə', 'eə', 'ʊə', 'i', 'u'],
    us: ['ɪ', 'e', 'æ', 'ɑː', 'ʌ', 'ʊ', 'ə', 'iː', 'ɔː', 'uː', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'oʊ', 'aʊ', 'i', 'u'],
  };
  // Mọi ký hiệu mà bộ tách nhận ra (đích và nguồn: Wiktionary rộng/hẹp, Britfone, CMUdict đã đổi); nhiều ký tự khớp trước
  const SRC_VOWELS = [
    'eɪ', 'aɪ', 'ɔɪ', 'oʊ', 'əʊ', 'aʊ', 'ɪə', 'eə', 'ɛə', 'ʊə', 'ɑɪ', 'ɑʊ', 'ɐʊ', 'ɛɪ', 'əɪ', 'oɪ', 'ɔʊ',
    'ɜː', 'ɑː', 'ɔː', 'iː', 'uː', 'ɛː', 'ɒː', 'æː', 'ɪː', 'ʊː', 'oː', 'eː', 'ʌː', 'əː', 'ɐː', 'ɝː', 'ʉː', 'ɨː',
    'i', 'ɪ', 'e', 'ɛ', 'æ', 'a', 'ɑ', 'ɒ', 'ɔ', 'o', 'ʌ', 'ɐ', 'ə', 'ɜ', 'ɝ', 'ɚ', 'ʊ', 'u', 'ɨ', 'ᵻ', 'ʉ', 'ᵿ', 'ɵ', 'ɘ', 'ɞ', 'ɯ', 'ɤ', 'ø', 'œ',
  ];
  const SRC_CONSONANTS = ['tʃ', 'dʒ', 'p', 'b', 't', 'd', 'k', 'g', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'ɦ', 'm', 'ɱ', 'n', 'ɲ', 'ŋ', 'l', 'ɫ', 'ɬ', 'r', 'ɹ', 'ɻ', 'ɾ', 'ʁ', 'j', 'w', 'ʍ', 'x', 'ç', 'ʔ'];
  const VOWEL_SET = new Set(SRC_VOWELS);
  const CONS_SET = new Set(SRC_CONSONANTS);
  const SYMBOLS = [...SRC_VOWELS, ...SRC_CONSONANTS].sort((a, b) => b.length - a.length);
  const SKIP = new Set(['.', '‿', '|', '‖', '-', '·', '/', '[', ']']);

  /** Loại của một ký hiệu: 'V' nguyên âm (hạt nhân), 'C' phụ âm, 'S' trọng âm, 'W' ranh giới từ, '?' lạ. */
  function ipaKind(t) {
    if (t === 'ˈ' || t === 'ˌ') return 'S';
    if (t === ' ') return 'W';
    if (VOWEL_SET.has(t)) return 'V';
    if (CONS_SET.has(t)) return 'C';
    return '?';
  }

  /**
   * Tách chuỗi IPA thành ký hiệu theo khớp dài nhất trên bảng cố định: "eɪ", "tʃ", "iː" là một ký hiệu; dấu chấm âm tiết
   * là ranh giới nên "t.ʃ" (nutshell) thành t + ʃ, không thành tʃ. Dấu dài, dấu phụ đi theo ký hiệu trước ("nː" là ký hiệu
   * lạ để kiểm tra hợp lệ bắt). Kết quả không có dấu chấm và / [ ].
   */
  function tokenizeIpa(s) {
    const t = String(s ?? '').normalize('NFC').trim();
    const out = [];
    for (let i = 0; i < t.length;) {
      const ch = t[i];
      if (SKIP.has(ch)) { i++; continue; }
      if (ch === 'ˈ' || ch === 'ˌ' || ch === '(' || ch === ')') { out.push(ch); i++; continue; }
      if (/\s/.test(ch)) { if (out.length && out[out.length - 1] !== ' ') out.push(' '); i++; continue; }
      if (ch === 'ː' || ch === 'ˑ' || /\p{M}/u.test(ch)) {
        if (out.length && out[out.length - 1] !== ' ') out[out.length - 1] += ch; else out.push(ch);
        i++;
        continue;
      }
      const sym = SYMBOLS.find((x) => t.startsWith(x, i));
      if (sym) { out.push(sym); i += sym.length; continue; }
      out.push(ch);
      i++;
    }
    while (out[out.length - 1] === ' ') out.pop();
    return out;
  }

  // Dấu phụ bỏ khi chuẩn hoá: mũi hoá, vô thanh, hữu thanh (t̬), rất ngắn, lưỡi, nâng/hạ, trung tâm hoá (ɪ̈), phi âm tiết,
  // bật hơi, hút môi, nối…
  const DROP_MARKS = /[̴̥̬̘̙̝̞̟̠̯̰̃̆̈̽͜͡ʰʼʷˠˤ̢͈͓̹̜̤̚]/g;

  /** Bước 1 của chuẩn hoá: NFC, bỏ / [ ], chữ ghép, dấu nối, âm tuỳ chọn, phụ âm âm tiết, dấu phụ. */
  function cleanIpa(s, accent) {
    let t = String(s ?? '').normalize('NFC').trim().replace(/^[/[]+|[/\]]+$/g, '');
    t = t.replace(/ʧ/g, 'tʃ').replace(/ʤ/g, 'dʒ').replace(/ɡ/g, 'g').replace(/[͜͡‿ˑ]/g, '');
    t = t.replace(/ᵊ/g, '').replace(/ʳ/g, '(r)'); // âm chèn ᵊ (Cambridge) bỏ; r nhỏ là r tuỳ chọn
    // (ɹ), (r): giọng Mỹ giữ r, giọng Anh (và không rõ giọng) bỏ r nối
    t = t.replace(/\((ɹ|r)\)/g, accent === 'us' ? 'r' : '');
    // Âm tuỳ chọn khác: mở thành dạng đầy đủ (quy tắc chữ nghiêng của Longman Pronunciation Dictionary)
    t = t.replace(/[()]/g, '');
    // Phụ âm âm tiết: n̩ l̩ m̩ → ən əl əm; ɹ̩ → ər
    t = t.replace(/([nlmŋɫ])̩/g, 'ə$1').replace(/[ɹr]̩/g, 'ər').replace(/̩/g, '');
    return t.replace(DROP_MARKS, '');
  }

  const CONS_MAP = { 'ɹ': 'r', 'ɻ': 'r', 'ʁ': 'r', 'ɫ': 'l', 'ɬ': 'l', 'ɾ': 't', 'ʔ': 't', 'ʍ': 'w', 'ɦ': 'h', 'ɱ': 'm', 'x': 'k', 'ç': 'h' };
  const US_V = {
    'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɒ': 'ɑː', 'ɒː': 'ɑː', 'əʊ': 'oʊ', 'ɐʊ': 'oʊ', 'ɔʊ': 'oʊ', 'ɛ': 'e', 'a': 'æ', 'æː': 'æ', 'ɐ': 'ʌ', 'ɐː': 'ɑː',
    'ʌː': 'ʌ', 'ɑɪ': 'aɪ', 'ɑʊ': 'aʊ', 'ɛɪ': 'eɪ', 'əɪ': 'aɪ', 'oɪ': 'ɔɪ', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ɘ': 'ɪ', 'ᵿ': 'ʊ', 'ɵ': 'ʊ', 'ɪː': 'iː',
    'ʊː': 'uː', 'eː': 'e', 'oː': 'ɔː', 'ɨː': 'iː', 'ʉː': 'uː',
  };
  const UK_V = {
    'ɝ': 'ɜː', 'ɝː': 'ɜː', 'ɜ': 'ɜː', 'əː': 'ɜː', 'ɚ': 'ə', 'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɒː': 'ɒ', 'ɛ': 'e', 'ɛə': 'eə', 'ɛː': 'eə', 'eː': 'eə',
    'a': 'æ', 'æː': 'æ', 'ɐ': 'ʌ', 'ɐː': 'ɑː', 'ʌː': 'ʌ', 'oʊ': 'əʊ', 'ɐʊ': 'əʊ', 'ɔʊ': 'əʊ', 'o': 'əʊ', 'ɑɪ': 'aɪ', 'ɑʊ': 'aʊ',
    'ɛɪ': 'eɪ', 'əɪ': 'aɪ', 'oɪ': 'ɔɪ', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ɘ': 'ɪ', 'ᵿ': 'ʊ', 'ɵ': 'ʊ', 'ɪː': 'iː', 'ʊː': 'uː', 'oː': 'ɔː', 'ɨː': 'iː', 'ʉː': 'uː',
  };
  const ANY_V = { 'ɛ': 'e', 'ɛə': 'eə', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ᵿ': 'ʊ' };

  /** Trọng âm của từng nguyên âm: nguyên âm đầu tiên sau ˈ (1) hoặc ˌ (2); từ một nguyên âm không có dấu thì coi là nhấn. */
  function stressOf(toks) {
    const st = new Array(toks.length).fill(0);
    let pending = 0, start = 0;
    const finish = (to) => {
      const vs = [];
      let marked = false;
      for (let j = start; j < to; j++) { const k = ipaKind(toks[j]); if (k === 'V') vs.push(j); if (k === 'S') marked = true; }
      if (!marked && vs.length === 1) st[vs[0]] = 1;
    };
    toks.forEach((t, i) => {
      const k = ipaKind(t);
      if (k === 'W') { finish(i); start = i + 1; pending = 0; } else if (k === 'S') pending = t === 'ˈ' ? 1 : 2;
      else if (k === 'V' && pending) { st[i] = pending; pending = 0; }
    });
    finish(toks.length);
    return st;
  }

  /** Ký hiệu âm kế tiếp trong cùng từ (bỏ qua dấu trọng âm), hoặc null. */
  function nextPhone(toks, i) {
    for (let j = i + 1; j < toks.length; j++) {
      const k = ipaKind(toks[j]);
      if (k === 'W') return null;
      if (k !== 'S') return toks[j];
    }
    return null;
  }
  const isR = (t) => t === 'r' || t === 'ɹ' || t === 'ɻ';
  const isV = (t) => t != null && ipaKind(t) === 'V';

  /** Bước 3: ánh xạ ký hiệu nguồn (Wiktionary RP, GA hoặc không rõ giọng) sang quy ước đích. */
  function mapTokens(toks, accent) {
    const st = stressOf(toks);
    const out = [];
    toks.forEach((t, i) => {
      const k = ipaKind(t);
      if (k !== 'V') { out.push(k === 'C' ? CONS_MAP[t] || t : t); return; }
      const next = nextPhone(toks, i);
      if (accent === 'us') {
        if (t === 'ɝ' || t === 'ɝː') { out.push('ɜː', 'r'); return; }
        if (t === 'ɚ') { out.push('ə', 'r'); return; }
        if (t === 'ɜ' || t === 'ɜː' || t === 'əː') { out.push('ɜː'); if (!isR(next)) out.push('r'); return; }
        if (t === 'ɪə') { out.push('ɪ'); if (!isR(next)) out.push('r'); return; }
        if (t === 'eə' || t === 'ɛə' || t === 'ɛː') { out.push('e'); if (!isR(next)) out.push('r'); return; }
        if (t === 'ʊə') { out.push('ʊ'); if (!isR(next)) out.push('r'); return; }
        if (t === 'o') { out.push(isR(next) ? 'ɔː' : 'oʊ'); return; }
        if (t === 'i') { out.push(st[i] ? 'iː' : 'i'); return; }
        // u yếu chỉ đứng trước nguyên âm (situation, influence); chỗ khác giữ uː (schedule /ˈskedʒuːl/, value /ˈvæljuː/)
        if (t === 'u' || t === 'ʉ') { out.push(st[i] ? 'uː' : isV(next) ? 'u' : 'uː'); return; }
        out.push(US_V[t] || t);
        return;
      }
      if (accent === 'uk') {
        if (t === 'i') { out.push(st[i] ? 'iː' : 'i'); return; }
        if (t === 'u' || t === 'ʉ') { out.push(st[i] ? 'uː' : 'u'); return; }
        // RP kiểu cũ ghi -ɪ cuối từ (privacy /ˈpɹɪv.ə.sɪ/): OALD viết i
        if (t === 'ɪ' && next === null && toks.slice(0, i).some(isV)) { out.push('i'); return; }
        out.push(UK_V[t] || t);
        return;
      }
      if (t === 'ɚ') { out.push('ə', 'r'); return; }
      if (t === 'ɝ' || t === 'ɝː') { out.push('ɜː', 'r'); return; }
      out.push(ANY_V[t] || t);
    });
    return accent === 'uk' ? dropCodaR(out) : out;
  }

  /** Giọng Anh không đọc r cuối âm tiết: bỏ r không đứng trước nguyên âm, nguyên âm trước đó thành dạng đôi (er → eə…). */
  function dropCodaR(toks) {
    const out = [];
    toks.forEach((t, i) => {
      if (t !== 'r' || isV(nextPhone(toks, i))) { out.push(t); return; }
      let j = out.length - 1;
      while (j >= 0 && ipaKind(out[j]) === 'S') j--;
      const prev = out[j];
      const LONG = { 'e': 'eə', 'ɪ': 'ɪə', 'ʊ': 'ʊə', 'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɜ': 'ɜː' };
      if (prev && LONG[prev]) out[j] = LONG[prev];
      else if (prev && ['aɪ', 'aʊ', 'eɪ', 'ɔɪ', 'əʊ'].includes(prev)) out.splice(j + 1, 0, 'ə');
      else if (!prev || ipaKind(prev) !== 'V') out.splice(j + 1, 0, 'ə');
    });
    return out;
  }

  /** Bước cuối: ghép lại; một từ chỉ có một hạt nhân thì bỏ dấu trọng âm (OALD không ghi trọng âm từ một âm tiết). */
  function finish(toks) {
    const words = [];
    let cur = [];
    for (const t of toks) { if (t === ' ') { words.push(cur); cur = []; } else cur.push(t); }
    words.push(cur);
    if (words.length === 1 && words[0].filter(isV).length === 1) cur = words[0].filter((t) => ipaKind(t) !== 'S');
    else cur = null;
    const s = (cur ? cur.join('') : words.map((w) => w.join('')).join(' ')).trim();
    return s ? `/${s}/` : '';
  }

  /**
   * Chuẩn hoá về quy ước đích (kiểu OALD). accent: 'us' | 'uk' | '' (không rõ giọng: chỉ phần chung).
   * Bước: NFC; bỏ / [ ]; mở ngoặc (riêng (r): Mỹ giữ, Anh bỏ); bỏ dấu chấm, dấu nối, dấu phụ; phụ âm âm tiết → ə + phụ âm;
   * tách ký hiệu (khớp dài nhất); ánh xạ theo giọng của Wiktionary (RP: ɹ→r, ɛ→e, ɛə→eə, a→æ, ɨ ᵻ→ɪ, ᵿ→ʊ, -ɪ cuối→i;
   * GA: ɝ→ɜːr, ɚ→ər, ɑ→ɑː, ɔ→ɔː, i→iː khi nhấn, u→uː trừ vị trí yếu, ɾ→t, ɫ→l, ɛr→er, eə→er); bỏ trọng âm từ một âm tiết.
   * Chạy lại trên kết quả cho đúng kết quả đó.
   */
  function normalizeIpa(s, { accent = '' } = {}) {
    const t = cleanIpa(s, accent);
    if (!t.trim()) return '';
    return finish(mapTokens(tokenizeIpa(t), accent === 'us' || accent === 'uk' ? accent : ''));
  }

  // ---------- So sánh, kiểm tra hợp lệ ----------
  /** Âm (không dấu trọng âm), trọng âm từng hạt nhân, số hạt nhân, chỉ số hạt nhân mang trọng âm chính. */
  function analyzeIpa(ipa, accent) {
    const toks = tokenizeIpa(String(normalizeIpa(ipa, { accent }) || '').replace(/^\/|\/$/g, ''));
    const units = [];
    let pending = 0;
    for (const t of toks) {
      const k = ipaKind(t);
      if (k === 'S') { pending = t === 'ˈ' ? 1 : 2; continue; }
      if (k === 'W') { units.push({ s: ' ' }); pending = 0; continue; }
      if (k === 'V') { units.push({ s: t, v: true, st: pending }); pending = 0; continue; }
      units.push({ s: t });
    }
    const vs = units.filter((u) => u.v);
    if (vs.length === 1 && !vs[0].st) vs[0].st = 1;
    return { units, phones: units.map((u) => u.s), nuclei: vs.length, primary: vs.findIndex((u) => u.st === 1) };
  }
  const primaryOf = (units) => { const vs = units.filter((u) => u.v); return vs.length === 1 ? 0 : vs.findIndex((u) => u.st === 1); };

  /** Dạng "bỏ quy ước" để so: bỏ dấu dài; ʌ ɪ i ʊ u ɜ không nhấn ≡ ə; giọng Mỹ ɔ ≡ ɑ (cot–caught). */
  function lenientUnits(units, accent) {
    return units.map((u) => {
      if (!u.v) return u;
      let s = u.s.replace(/ː/g, '');
      if (!u.st && ['ʌ', 'ɪ', 'i', 'ʊ', 'u', 'ɜ'].includes(s)) s = 'ə';
      if (accent === 'us' && s === 'ɔ') s = 'ɑ';
      return { ...u, s };
    });
  }
  const keyOf = (units) => units.map((u) => u.s).join(' ');

  /**
   * So hai cách đọc cùng giọng → { segStrict, segLenient, stressOk, nuclei: [a, b] }.
   * segStrict: cùng dãy âm (sau chuẩn hoá). segLenient: cùng dãy âm khi bỏ quy ước (dấu dài, nguyên âm yếu ʌ ɪ i ʊ u
   * không nhấn ≡ ə, ɔ ≡ ɑ giọng Mỹ), cho phép lược một ə không nhấn (ˈfæməli ≡ ˈfæmli). stressOk: cùng số hạt nhân và trọng
   * âm chính ở cùng hạt nhân (khi lược ə thì so trên dãy đã lược).
   */
  function compareIpa(a, b, { accent = '' } = {}) {
    const A = analyzeIpa(a, accent), B = analyzeIpa(b, accent);
    const segStrict = A.phones.join(' ') === B.phones.join(' ');
    const LA = lenientUnits(A.units, accent), LB = lenientUnits(B.units, accent);
    let segLenient = keyOf(LA) === keyOf(LB);
    let stressOk = A.nuclei === B.nuclei && A.primary === B.primary && A.primary >= 0;
    if (!segLenient && Math.abs(A.nuclei - B.nuclei) === 1) {
      const [long, short] = A.nuclei > B.nuclei ? [LA, LB] : [LB, LA];
      for (let i = 0; i < long.length; i++) {
        if (!long[i].v || long[i].s !== 'ə' || long[i].st) continue;
        const cut = [...long.slice(0, i), ...long.slice(i + 1)];
        if (keyOf(cut) === keyOf(short)) { segLenient = true; stressOk = primaryOf(cut) === primaryOf(short) && primaryOf(short) >= 0; break; }
      }
    }
    return { segStrict, segLenient, stressOk, nuclei: [A.nuclei, B.nuclei] };
  }

  /**
   * Kiểm tra một phiên âm đã lưu theo quy ước đích → [{ level: 'error' | 'warn', code, msg }].
   * Lỗi (✖): ký hiệu ngoài bảng (y c q x ' : chữ số…), ɒ əʊ ɪə eə ʊə hoặc ɜː không có r trong giọng Mỹ, r cuối âm tiết
   * hoặc oʊ trong giọng Anh, dấu dài sau phụ âm hay sau ə ɪ ʊ æ e ʌ ɒ, ngoặc không cân, khoảng trắng trong phiên âm của
   * một từ. Lưu ý (▲): từ nhiều âm tiết không có đúng một ˈ, dấu trọng âm không đứng trước nguyên âm, từ trong cụm không có
   * nguyên âm. word (tuỳ chọn): từ được phiên âm, để biết là từ đơn hay cụm.
   */
  function validateIpa(ipa, accent = '', { word = '' } = {}) {
    const problems = [];
    const E = (code, msg) => problems.push({ level: 'error', code, msg });
    const W = (code, msg) => problems.push({ level: 'warn', code, msg });
    const raw = String(ipa ?? '').normalize('NFC').trim();
    if (!raw) return problems;
    const body = raw.replace(/^\/|\/$/g, '');
    const bad = [...new Set(body.match(/[ycqx':0-9"]/g) || [])];
    if (bad.length) E('ky-hieu', `có ký tự không dùng trong phiên âm: ${bad.join(' ')} (trọng âm viết ˈ ˌ, dấu dài viết ː)`);
    let depth = 0, broken = false;
    for (const ch of body) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) broken = true; }
    if (depth || broken) E('ngoac', 'ngoặc ( ) không cân');
    if (word && !/\s/.test(String(word).trim()) && /\s/.test(body.trim())) E('khoang-trang', 'phiên âm của một từ không có khoảng trắng');
    const toks = tokenizeIpa(body.replace(/[()]/g, ''));
    const vowels = accent === 'uk' ? VOWELS.uk : accent === 'us' ? VOWELS.us : [...new Set([...VOWELS.uk, ...VOWELS.us])];
    const allowed = new Set([...CONSONANTS, ...vowels]);
    const unknown = new Set(), longBad = new Set(), accentBad = new Set();
    toks.forEach((t, i) => {
      const k = ipaKind(t);
      if (k === 'S' || k === 'W') return;
      if (accent === 'us') {
        if (['ɒ', 'əʊ', 'ɪə', 'eə', 'ʊə'].includes(t)) { accentBad.add(t); return; }
        if (t === 'ɜː' && nextPhone(toks, i) !== 'r') { accentBad.add('ɜː (thiếu r)'); return; }
      }
      if (accent === 'uk') {
        if (t === 'oʊ') { accentBad.add(t); return; }
        if (t === 'r' && !isV(nextPhone(toks, i))) { accentBad.add('r cuối âm tiết'); return; }
      }
      if (allowed.has(t)) return;
      if (/[ːˑ]/.test(t)) longBad.add(t); else if (!bad.includes(t)) unknown.add(t);
    });
    if (accentBad.size) E(accent === 'us' ? 'giong-my' : 'giong-anh', accent === 'us'
      ? `ký hiệu giọng Anh trong phiên âm giọng Mỹ: ${[...accentBad].join(', ')} (Mỹ: ɑː, oʊ, ɪr, er, ʊr, ɜːr)`
      : `giọng Anh không viết ${[...accentBad].join(', ')} (Anh: əʊ; r chỉ đứng trước nguyên âm)`);
    if (longBad.size) E('dau-dai', `dấu dài ː chỉ đi sau i u ɑ ɔ ɜ: ${[...longBad].join(', ')}`);
    if (unknown.size) E('ky-hieu', `ký hiệu ngoài bảng phiên âm${accent ? ` giọng ${accent === 'us' ? 'Mỹ' : 'Anh'}` : ''}: ${[...unknown].join(' ')}`);
    // Trọng âm theo từng từ
    const words = [[]];
    for (const t of toks) { if (t === ' ') words.push([]); else words[words.length - 1].push(t); }
    const phrase = words.length > 1;
    let anyPrimary = false, noVowel = false, misplaced = false, twoPrimary = false;
    for (const w of words) {
      const n = w.filter(isV).length;
      const prim = w.filter((t) => t === 'ˈ').length;
      if (prim) anyPrimary = true;
      if (prim > 1) twoPrimary = true;
      if (!n) noVowel = true;
      if (!phrase && n >= 2 && prim === 0) W('trong-am', 'từ nhiều âm tiết cần đúng một trọng âm chính ˈ');
      w.forEach((t, i) => {
        if (ipaKind(t) !== 'S') return;
        const rest = w.slice(i + 1);
        const end = rest.findIndex((x) => ipaKind(x) === 'S');
        if (!(end < 0 ? rest : rest.slice(0, end)).some(isV)) misplaced = true;
      });
    }
    if (twoPrimary) W('trong-am', 'có hơn một trọng âm chính ˈ trong một từ');
    if (phrase && !anyPrimary && words.some((w) => w.filter(isV).length >= 2)) W('trong-am', 'cụm từ chưa có trọng âm chính ˈ nào');
    if (misplaced) W('dau-trong-am', 'dấu trọng âm phải đứng trước một nguyên âm (đầu âm tiết), không đứng cuối từ');
    if (noVowel) W(phrase ? 'cum' : 'nguyen-am', phrase ? 'mỗi từ trong cụm cần ít nhất một nguyên âm' : 'phiên âm không có nguyên âm nào');
    // Một mục cho mỗi loại lỗi (gộp lời nhắn)
    const merged = new Map();
    for (const p of problems) {
      const k = `${p.level}:${p.code}`;
      if (merged.has(k)) merged.get(k).msg += `; ${p.msg}`; else merged.set(k, { ...p });
    }
    return [...merged.values()];
  }

  const SIBILANT = new Set(['s', 'z', 'ʃ', 'ʒ', 'tʃ', 'dʒ']);
  const VOICELESS = new Set(['p', 't', 'k', 'f', 'θ', 's', 'ʃ', 'tʃ']);

  /**
   * Dạng biến đổi đều: -s/-es → /ɪz/ sau s z ʃ ʒ tʃ dʒ, /s/ sau âm vô thanh khác, /z/ còn lại; -ed → /ɪd/ sau t d, /t/ sau
   * vô thanh, /d/ còn lại; -ing → /ɪŋ/. Không đổi trọng âm; từ một âm tiết thành hai âm tiết thì thêm ˈ đầu từ.
   * Giọng Anh: từ viết tận cùng r (offer /ˈɒfə/) có r nối trước -ing (/ˈɒfərɪŋ/). word: từ gốc (để biết chữ r).
   */
  function inflectIpa(baseIpa, suffix, { accent = '', word = '' } = {}) {
    let b = String(normalizeIpa(baseIpa, { accent }) || '').replace(/^\/|\/$/g, '');
    if (!b || /\s/.test(b)) return '';
    const toks = tokenizeIpa(b);
    const phones = toks.filter((t) => ['V', 'C'].includes(ipaKind(t)));
    const last = phones[phones.length - 1];
    const sfx = String(suffix || '').replace(/^-/, '');
    let add;
    if (sfx === 's' || sfx === 'es') add = SIBILANT.has(last) ? 'ɪz' : VOICELESS.has(last) ? 's' : 'z';
    else if (sfx === 'ed' || sfx === 'd') add = last === 't' || last === 'd' ? 'ɪd' : VOICELESS.has(last) ? 't' : 'd';
    else if (sfx === 'ing') add = 'ɪŋ';
    else return '';
    if (accent === 'uk' && add[0] === 'ɪ' && /r(e)?$/i.test(word) && isV(last) && last !== 'i') b += 'r';
    if (add[0] === 'ɪ' && phones.filter(isV).length === 1 && !/[ˈˌ]/.test(b)) b = `ˈ${b}`;
    return `/${b}${add}/`;
  }

  /** Dạng biến đổi đều (không phải bất quy tắc) của lemma → hậu tố 's' | 'es' | 'ed' | 'ing'; không phải → ''. */
  function regularSuffix(lemma, form) {
    const l = String(lemma || '').toLowerCase(), f = String(form || '').toLowerCase();
    if (!l || !f || l === f) return '';
    const stemY = l.endsWith('y') && !/[aeiou]y$/.test(l) ? l.slice(0, -1) : null;
    const stemE = l.endsWith('e') ? l.slice(0, -1) : null;
    const dbl = /[^aeiou][aeiou]([bdgklmnprtv])$/.test(l) ? l + l.slice(-1) : null;
    if (f === `${l}s` || (stemY && f === `${stemY}ies`)) return 's';
    if (f === `${l}es`) return 'es';
    if (f === `${l}ed` || (stemE && f === `${l}d`) || (stemY && f === `${stemY}ied`) || (dbl && f === `${dbl}ed`)) return 'ed';
    if (f === `${l}ing` || (stemE && f === `${stemE}ing`) || (dbl && f === `${dbl}ing`) || (l.endsWith('ie') && f === `${l.slice(0, -2)}ying`)) return 'ing';
    return '';
  }

  // ---------- Nhân chứng, kiểm chéo (như tools/lib/ipa.mjs) ----------
  /** Phiên âm nhân chứng của một từ trong lõi: chính nó, hoặc suy từ lemma khi là dạng biến đổi đều (records ← record). */
  function witnessesFor(word, accent = 'us', core = current()) {
    const source = accent === 'uk' ? 'britfone' : 'cmudict';
    if (!core) return [];
    const direct = pronOf(word, accent, core);
    if (direct.length) return direct.map((ipa) => ({ source, ipa }));
    const key = coreKey(word);
    for (const lemma of inflectionIndex(core).get(key) || []) {
      const suffix = regularSuffix(lemma, key);
      if (!suffix) continue;
      const base = pronOf(lemma, accent, core);
      const list = base.map((b) => ({ source, ipa: inflectIpa(b, suffix, { accent, word: lemma }), derived: lemma })).filter((x) => x.ipa);
      if (list.length) return list;
    }
    return [];
  }

  const SOURCE_NAME = { cmudict: 'CMUdict', britfone: 'Britfone' };

  /**
   * Cặp đồng tự (record, present, increase): CMUdict và Britfone không ghi từ loại nên một từ có hai kiểu nhấn, danh từ nhấn âm
   * đầu (ˈrekərd) và động từ nhấn âm sau (rɪˈkɔːrd). Từ loại là n hoặc v mà nhân chứng có đủ cả hai kiểu → mảng boolean theo
   * wit, true ở cách đọc đúng kiểu nhấn của từ loại. Từ loại khác hoặc không rõ (adj: content nhấn âm sau, present nhấn âm
   * đầu), hoặc nhân chứng chỉ có một kiểu nhấn → null: khớp cách đọc nào của nhân chứng cũng tính là khớp. parts: các từ loại
   * của từ trong lõi (entry.p; null khi chưa biết): nhấn khác nhau theo danh từ, động từ chỉ có ở từ vừa là danh từ vừa là
   * động từ, còn từ chỉ một loại (decade, emergency) thì hai kiểu nhấn là cách đọc khác nhau của cùng nghĩa → null. Giống hệt
   * posFit trong tools/lib/ipa.mjs.
   */
  function posFit(pos, wit, acc, parts = null) {
    if (pos !== 'n' && pos !== 'v') return null;
    if (parts && !(parts.includes('n') && parts.includes('v'))) return null;
    const prim = wit.map((w) => analyzeIpa(w.ipa, acc).primary);
    const first = prim.map((p) => p === 0), later = prim.map((p) => p > 0);
    if (!first.includes(true) || !later.includes(true)) return null;
    return pos === 'n' ? first : later;
  }

  /** Lời nhắn khi cách đọc nhấn kiểu của từ loại khác (cặp đồng tự): kiểu của từ loại, nhân chứng, cách đọc đang xét. */
  function homographNote(pos, source, wit, label, ipa) {
    const [posName, mine, theirs] = pos === 'n' ? ['danh từ', 'đầu', 'sau'] : ['động từ', 'sau', 'đầu'];
    return `${source} có hai cách nhấn (${wit.map((w) => w.ipa).join(', ')}); ${posName} thường nhấn âm ${mine}, mà ${label} ${ipa} nhấn âm ${theirs}: kiểm tra trọng âm theo từ loại đang học`;
  }

  /**
   * Kiểm chéo một cách đọc đã chọn (chosen: { ipa, exact?, ambiguous?, rule? }) với nhân chứng cùng giọng của lõi (CMUdict
   * cho 'us', Britfone cho 'uk'); giống crossCheck của tools/lib/ipa.mjs khi không có danh sách Wiktionary (nên không có mã
   * 'variant'). label: tên nguồn của cách đọc trong lời nhắn ("Wiktionary", "phiên âm đang có"). Nhân chứng không ghi từ
   * loại nên cặp đồng tự (record) có hai cách đọc: pos rỗng hoặc không phải n, v thì khớp cách đọc nào cũng tính; pos là n
   * hoặc v và nhân chứng có cả hai kiểu nhấn thì so theo kiểu nhấn của từ loại (posFit; chỉ với từ mà lõi ghi vừa là danh từ
   * vừa là động từ), chỉ khớp kiểu kia thì 'homograph'.
   * → { ipa, status: 'kiem-cheo' | 'mot-nguon' | 'xem-lai', code, witnesses: [{ source, ipa, agree, stressOk }], notes: [] }
   */
  function crossCheck(word, pos = '', accent = 'us', { chosen = null, core = current(), witnesses = null, label = 'Wiktionary' } = {}) {
    const acc = accent === 'uk' ? 'uk' : 'us';
    const source = acc === 'uk' ? 'britfone' : 'cmudict';
    const wit = (witnesses || witnessesFor(word, acc, core)).map((w) => (typeof w === 'string' ? { source, ipa: w } : w)).filter((w) => w && w.ipa);
    const name = SOURCE_NAME[(wit[0] && wit[0].source) || source] || source;
    if (!chosen || !chosen.ipa) {
      return { ipa: '', status: 'xem-lai', code: 'none', witnesses: wit.map((w) => ({ ...w, agree: false, stressOk: false })), notes: [`${label} không có cách đọc cho giọng này`] };
    }
    const ipa = chosen.ipa;
    const cmps = wit.map((w) => ({ w, c: compareIpa(ipa, w.ipa, { accent: acc }) }));
    const annotated = cmps.map(({ w, c }) => ({ ...w, agree: c.segLenient && c.stressOk, stressOk: c.stressOk }));
    const out = (status, code, notes) => ({ ipa, status, code, witnesses: annotated, notes });
    if (!wit.length) return out('mot-nguon', 'no-witness', [`${name} không có từ này: chưa kiểm chéo được`]);
    if (annotated.some((w) => w.agree)) {
      // Cặp đồng tự: pos n hoặc v và nhân chứng có cả hai kiểu nhấn thì phải khớp kiểu nhấn của từ loại; không thì khớp
      // cách đọc nào của nhân chứng cũng được
      const hit = entryOf(word, core);
      const fit = posFit(pos, wit, acc, hit && Array.isArray(hit.entry.p) ? hit.entry.p : null);
      if (fit && !annotated.some((w, i) => fit[i] && w.agree)) return out('xem-lai', 'homograph', [homographNote(pos, name, wit, label, ipa)]);
      if (chosen.ambiguous ?? chosen.exact === false) return out('xem-lai', 'inexact', [`trang Wiktionary có nhiều cách đọc theo nghĩa (${chosen.rule}): kiểm tra theo nghĩa đang học`]);
      return out('kiem-cheo', 'ok', []);
    }
    const stress = cmps.find(({ c }) => c.segLenient && !c.stressOk);
    if (stress) return out('xem-lai', 'stress', [`lệch trọng âm: ${label} ${ipa}, ${name} ${stress.w.ipa}`]);
    if (cmps.every(({ c }) => c.nuclei[0] !== c.nuclei[1])) {
      return out('xem-lai', 'syllables', [`khác số âm tiết: ${label} ${ipa} (${cmps[0].c.nuclei[0]}), ${name} ${cmps[0].w.ipa} (${cmps[0].c.nuclei[1]})`]);
    }
    const same = cmps.find(({ c }) => c.nuclei[0] === c.nuclei[1]) || cmps[0];
    return out('xem-lai', 'segments', [`khác âm: ${label} ${ipa}, ${name} ${same.w.ipa}`]);
  }

  /**
   * Huy hiệu cạnh ô "Phiên âm" (A2): kiểm tra hợp lệ (validateIpa, không theo giọng) rồi kiểm chéo phiên âm đang có (của tài
   * liệu, tự gõ hoặc tự lấy) với nhân chứng của lõi: giọng accent trước, khớp giọng kia cũng tính (sách in giọng Anh). Cặp đồng
   * tự (record, present): pos rỗng thì khớp kiểu nhấn nào của nhân chứng cũng tính, pos n hoặc v thì so theo kiểu nhấn của từ
   * loại (crossCheck), kể cả phiên âm của giáo viên. Lỗi ký hiệu (ký tự lạ, ngoặc, dấu dài sai chỗ) → xem lại, mã 'invalid'.
   * Thiếu từ, thiếu phiên âm hoặc lõi chưa nạp: null.
   * → { ipa, status: 'kiem-cheo' | 'mot-nguon' | 'xem-lai', code, accent, witnesses, notes } | null
   */
  function checkIpa(ipa, { word = '', pos = '', accent = 'us', core = current() } = {}) {
    const s = String(ipa || '').trim();
    if (!s || !String(word || '').trim() || !core) return null;
    const acc = accent === 'uk' ? 'uk' : 'us';
    const label = 'phiên âm đang có';
    let r = { ...crossCheck(word, pos, acc, { chosen: { ipa: s }, core, label }), accent: acc };
    if (r.status !== 'kiem-cheo') {
      // Giọng kia khớp (đủ, hoặc khớp một nhân chứng mà vẫn cần xem trọng âm) thì lấy kết quả giọng kia: lời nhắn đúng hơn
      const other = acc === 'us' ? 'uk' : 'us';
      const r2 = crossCheck(word, pos, other, { chosen: { ipa: s }, core, label });
      const agrees = (x) => x.witnesses.some((w) => w.agree);
      if (r2.status === 'kiem-cheo' || (agrees(r2) && !agrees(r))) r = { ...r2, accent: other };
    }
    const problems = validateIpa(s, '', { word });
    const errors = problems.filter((p) => p.level === 'error');
    if (errors.length) return { ...r, status: 'xem-lai', code: 'invalid', notes: [...errors.map((p) => p.msg), ...(r.status === 'kiem-cheo' ? [] : r.notes)] };
    if (r.status === 'kiem-cheo') return r;
    return { ...r, notes: [...r.notes, ...problems.map((p) => p.msg)] };
  }

  TA.dict = {
    CORE_SRC, LEARNER_SRC, VI_SRC, ensureCore, isLoaded, current, ensureLearner, currentLearner, ensureVi, currentVi,
    coreKey, inflectionIndex, entryOf, lookup, lookupCore, lookupLearner, lookupVi, sessionExamples, formsOf, familyOf, levelOf, pronOf, fromCore,
    scoreExample, rankExamples,
    tokenizeIpa, normalizeIpa, compareIpa, validateIpa, inflectIpa, witnessesFor, crossCheck, checkIpa,
  };
})(window.TA);
