/** Bản đồ phủ TOEIC: lấy mẫu và chấm thăm dò từ đã biết, bốn nhóm TSL/BSL, chọn từ TSL học tiếp. */
(function (TA) {
  'use strict';

  const BANDS = [[1, 416], [417, 833], [834, 1250]];
  const PER_BAND = 8;
  const BSL_ONLY = 12;
  const FOIL_COUNT = 3;
  const NEXT = 5;
  const FOILS = ['blorent', 'cromptive', 'deprovate', 'frontible', 'quandel', 'sollance'];

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const arr = (x) => (Array.isArray(x) ? x : []);

  const LISTS = new WeakMap();
  /** Danh sách TSL, BSL và BSL ngoài TSL của lõi, sắp theo hạng. */
  function lists(core) {
    if (LISTS.has(core)) return LISTS.get(core);
    const tsl = [], bsl = [], bslOnly = [];
    for (const [key, e] of Object.entries(core.w)) {
      const l = e && e.l;
      if (!l) continue;
      if (Number.isInteger(l.t)) tsl.push({ key, rank: l.t });
      if (Number.isInteger(l.b)) {
        bsl.push({ key, rank: l.b });
        if (!Number.isInteger(l.t)) bslOnly.push({ key, rank: l.b });
      }
    }
    for (const list of [tsl, bsl, bslOnly]) list.sort((a, b) => a.rank - b.rank);
    const out = { tsl, bsl, bslOnly };
    LISTS.set(core, out);
    return out;
  }

  /** Từ gốc của một chữ (giữ dấu: cafe không về café). */
  function lemmaOf(word, core) {
    const k = TA.dict.coreKey(word);
    if (!k || !core || has(core.w, k)) return k;
    const hit = TA.dict.entryOf(word, core);
    return hit && hit.via !== 'accent' ? hit.key : k;
  }

  /** Từ gốc → { mature } của các thẻ, bỏ thẻ lỗi sai. */
  function cardIndex(state, core) {
    const out = new Map();
    for (const c of arr(state && state.vocab)) {
      if (TA.vocab.isMistake(c)) continue;
      const lemma = lemmaOf(c.word, core);
      if (!lemma) continue;
      const mature = !!(c.srs && TA.srs.isMature(c));
      out.set(lemma, { mature: mature || !!(out.get(lemma) || {}).mature });
    }
    return out;
  }

  /** Từ gốc của các từ "Đã biết". */
  function knownIndex(state, core) {
    const words = (state && state.knownWords && state.knownWords.words) || {};
    return new Set(Object.keys(words).map((w) => lemmaOf(w, core)));
  }

  /** Mẫu thăm dò: 8 từ mỗi khoảng TSL, 12 từ BSL ngoài TSL, 3 từ mồi; cùng seed cùng mẫu. */
  function sample(state, { core, seed = Date.now() } = {}) {
    const cards = cardIndex(state, core), known = knownIndex(state, core);
    const open = (x) => !cards.has(x.key) && !known.has(x.key);
    let i = 0;
    const shuffled = (list) => {
      const a = list.slice();
      for (let n = a.length - 1; n > 0; n--) {
        const m = Math.floor(TA.fsrs.seeded(`${seed}|${i++}`) * (n + 1));
        [a[n], a[m]] = [a[m], a[n]];
      }
      return a;
    };
    const L = lists(core);
    const real = [];
    BANDS.forEach(([lo, hi], band) => {
      const pool = L.tsl.filter((x) => x.rank >= lo && x.rank <= hi && open(x));
      for (const x of shuffled(pool).slice(0, PER_BAND)) real.push({ word: x.key, kind: 'tsl', band });
    });
    for (const x of shuffled(L.bslOnly.filter(open)).slice(0, BSL_ONLY)) real.push({ word: x.key, kind: 'bsl' });
    if (!real.length) return { seed, items: [] };
    const foils = shuffled(FOILS).slice(0, FOIL_COUNT).map((word) => ({ word, kind: 'foil' }));
    return { seed, items: shuffled([...real, ...foils]) };
  }

  /** Khoảng tin cậy Wilson của k/n; n = 0 thì null. */
  function wilson(k, n, z = 1.959963984540054) {
    if (!n) return null;
    const p = k / n, z2 = z * z, d = 1 + z2 / n;
    const centre = (p + z2 / (2 * n)) / d;
    const half = (z / d) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
    const low = centre - half;
    return { low: low > 1e-12 ? low : 0, mid: p, high: Math.min(1, centre + half) };
  }

  /** Trừ phần đoán mò khi đúng một từ mồi bị bấm "Biết". */
  const adjust = (v, foils) => (foils === 1 ? Math.max(0, (v - 1 / 3) / (2 / 3)) : v);

  /** Chấm lượt thăm dò; answers: { [từ]: boolean }. */
  function score(items, answers) {
    const got = (x) => (has(answers || {}, x.word) ? answers[x.word] : undefined);
    if (!items.length || items.some((x) => typeof got(x) !== 'boolean')) return { ok: false, reason: 'incomplete' };
    const foils = items.filter((x) => x.kind === 'foil' && got(x)).length;
    if (foils > 1) return { ok: false, reason: 'foils', foils };
    const of = (kind) => items.filter((x) => x.kind === kind);
    const n = {}, est = {};
    for (const kind of ['tsl', 'bsl']) {
      const list = of(kind);
      n[kind] = list.length;
      const w = wilson(list.filter(got).length, list.length);
      est[kind] = w && { low: adjust(w.low, foils), mid: adjust(w.mid, foils), high: adjust(w.high, foils) };
    }
    return { ok: true, rough: foils === 1, foils, n, ...est, known: items.filter((x) => x.kind !== 'foil' && got(x)).map((x) => x.word) };
  }

  /** Ghi từ đã biết và ước lượng của một lượt chấm được. */
  function save(state, result, { today = TA.util.todayISO() } = {}) {
    if (!result || !result.ok || !TA.store.known.isDate(today)) return false;
    for (const w of result.known) TA.known.add(state, w, 'probe', today);
    if (!state.knownWords) state.knownWords = { words: {} };
    state.knownWords.probeDoneAt = today;
    state.knownWords.probeEstimate = { tsl: result.tsl, bsl: result.bsl, n: result.n, foils: result.foils, at: today };
    return true;
  }

  /** Nhóm của một từ gốc: 'mature' | 'learning' | 'known' | 'unseen'. */
  function groupOf(word, { cards, known }) {
    const c = cards.get(word);
    if (c) return c.mature ? 'mature' : 'learning';
    return known.has(word) ? 'known' : 'unseen';
  }

  /** Số từ TSL và BSL trong từng nhóm. */
  function groups(state, core) {
    const index = { cards: cardIndex(state, core), known: knownIndex(state, core) };
    const L = lists(core);
    const tally = (list) => {
      const out = { total: list.length, mature: 0, learning: 0, known: 0, unseen: 0 };
      for (const x of list) out[groupOf(x.key, index)]++;
      return out;
    };
    return { tsl: tally(L.tsl), bsl: tally(L.bsl) };
  }

  /** Hai từ đồng nghĩa, trái nghĩa hoặc cùng họ (xét cả hai chiều). */
  function related(a, b, core) {
    const links = (x, y) => {
      const e = core.w[x] || {};
      return arr(e.sy).includes(y) || arr(e.an).includes(y) || arr(e.fa).some((f) => f && f[0] === y);
    };
    return links(a, b) || links(b, a);
  }

  /** Từ TSL nên học tiếp: hạng thấp trước, ưu tiên có nghĩa Việt, không hai từ liên quan trong một lô. */
  function nextFive(state, { core, learner, n = NEXT } = {}) {
    const cards = cardIndex(state, core), known = knownIndex(state, core);
    const hasVi = (k) => !!(learner && learner.w && has(learner.w, k) && arr(learner.w[k].s).some((s) => s && s.v));
    const open = lists(core).tsl.filter((x) => !cards.has(x.key) && !known.has(x.key)).map((x) => ({ word: x.key, rank: x.rank, hasVi: hasVi(x.key) }));
    const out = [];
    for (const vi of [true, false]) {
      for (const x of open) {
        if (out.length >= n) return out;
        if (x.hasVi === vi && !out.some((o) => related(o.word, x.word, core))) out.push(x);
      }
    }
    return out;
  }

  /** Tạo thẻ cho các dòng đã chọn, bỏ từ đã có thẻ; trả id đã tạo. */
  function addWords(state, rows, { today = TA.util.todayISO(), core = TA.dict.current() } = {}) {
    const cards = cardIndex(state, core);
    const ids = [];
    for (const { word, fill } of arr(rows)) {
      const lemma = lemmaOf(word, core);
      if (!lemma || cards.has(lemma)) continue;
      const { id, source, tags, ...data } = fill || {};
      ids.push(TA.vocab.add(state, { ...data, word, date: today }).id);
      cards.set(lemma, { mature: false });
    }
    return ids;
  }

  TA.probe = {
    BANDS, PER_BAND, BSL_ONLY, FOIL_COUNT, NEXT, FOILS,
    lists, cardIndex, knownIndex, sample, wilson, adjust, score, save, groupOf, groups, related, nextFive, addWords,
  };
})(window.TA);
