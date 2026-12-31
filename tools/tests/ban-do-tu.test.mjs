/** Bản đồ phủ TOEIC, thăm dò 2 phút, học 5 từ TSL tiếp theo (js/domain/known-probe.js, js/features/vocab-map.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html');
// index.html chưa gắn hai tệp mới (Lane 3B làm), nên test tự nạp thêm
const FILES = [...new Set([...html.matchAll(/<script src="(js\/(?:core|domain)\/[^"]+)"/g)].map((m) => m[1]).filter((f) => f !== 'js/core/ui.js')
  .concat(['js/domain/known-probe.js', 'js/features/shared/dict-engine.js', 'js/features/vocab-map.js']))];
const DATA = ['data/tu-dien-loi.js', 'data/tu-dien-hoc-tap.js'].map((f) => new vm.Script(read(f), { filename: f }));
const SCRIPTS = FILES.map((f) => new vm.Script(read(f), { filename: f }));
const TODAY = '2026-12-31';
const j = (x) => JSON.parse(JSON.stringify(x));

function load() {
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), TA_CONTENT: null };
  const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, append() {}, addEventListener() {} });
  const keys = new Set();
  const document = {
    documentElement: el(), body: el(), head: el(), activeElement: null, querySelector: () => null, querySelectorAll: () => [], createElement: el,
    addEventListener: (t, f) => { if (t === 'keydown') keys.add(f); },
    removeEventListener: (t, f) => { if (t === 'keydown') keys.delete(f); },
  };
  const ctx = vm.createContext({ window, document, navigator: {}, location: { protocol: 'file:', hash: '' }, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, Blob: class {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  for (const s of [...DATA, ...SCRIPTS]) s.runInContext(ctx);
  const TA = window.TA;
  const st = TA.store.defaults();
  let updates = 0;
  TA.store.get = () => st;
  TA.store.update = (fn) => { updates++; fn(st); };
  return { TA, st, P: TA.probe, M: TA.vocabMap, document, keys, core: window.TA_DICT_CORE, learner: window.TA_DICT_LEARNER, updates: () => updates };
}
const app = load();
const { TA, P, core, learner } = app;
const fresh = () => TA.store.defaults();
const card = (st, word, extra = {}) => TA.vocab.add(st, { word, meaning: 'x', date: TODAY, ...extra });
const mature = (c) => { Object.assign(c.srs, { reps: 5, interval: 30, last: TODAY }); return c; };
const know = (st, w) => TA.known.add(st, w, 'lookup', TODAY);
const words = (st, n = 5) => P.nextFive(st, { core, learner, n }).map((x) => x.word);
const viWord = (w) => !!learner.w[w]?.s?.some((s) => s.v);
/** Trả lời mọi mục: từ thật theo yes(item), từ mồi: số từ đầu tiên bấm "Biết". */
function answers(items, yes = () => false, foils = 0) {
  let left = foils;
  return Object.fromEntries(items.map((x) => [x.word, x.kind === 'foil' ? left-- > 0 : !!yes(x)]));
}

test('1. lõi: TSL 1.250, BSL 1.744, bslOnly = bsl − tsl, sắp theo hạng', () => {
  const L = P.lists(core);
  assert.equal(L.tsl.length, 1250);
  assert.equal(L.bsl.length, 1744);
  const t = new Set(L.tsl.map((x) => x.key));
  assert.deepEqual(j(L.bslOnly), j(L.bsl.filter((x) => !t.has(x.key))));
  assert.ok(L.bslOnly.length > 0 && L.bslOnly.length < L.bsl.length);
  for (const list of [L.tsl, L.bsl, L.bslOnly]) assert.ok(list.every((x, i) => !i || list[i - 1].rank < x.rank));
  assert.equal(P.lists(core), L);
  assert.deepEqual(j([P.BANDS, P.PER_BAND, P.BSL_ONLY, P.FOIL_COUNT, P.NEXT]), [[[1, 416], [417, 833], [834, 1250]], 8, 12, 3, 5]);
});

test('known-probe.js nạp được khi không có DOM và không có TA khác', () => {
  const ctx = vm.createContext({ window: { TA: {} } });
  vm.runInContext(read('js/domain/known-probe.js'), ctx);
  assert.equal(typeof ctx.window.TA.probe.sample, 'function');
});

test('2. 6 từ mồi không phải từ thật trong lõi và kho học tập', () => {
  assert.deepEqual(j(P.FOILS), ['blorent', 'cromptive', 'deprovate', 'frontible', 'quandel', 'sollance']);
  const real = new Set();
  const strip = (w) => w.normalize('NFD').replace(/\p{M}/gu, '');
  for (const [k, e] of Object.entries(core.w)) {
    real.add(k); real.add(strip(k));
    for (const v of Object.values(e.f || {})) for (const f of [].concat(v)) if (typeof f === 'string') real.add(f.toLowerCase());
    for (const f of e.fa || []) real.add(String(f[0]).toLowerCase());
  }
  for (const k of Object.keys(learner.w)) real.add(k);
  for (const w of P.FOILS) {
    assert.ok(!real.has(w), w);
    assert.equal(TA.dict.lookupCore(w), null, w);
    assert.equal(TA.dict.lookupLearner(w), null, w);
  }
});

test('3. sample: 39 mục 8/8/8 + 12 + 3, không trùng; cùng seed cùng kết quả', () => {
  const st = fresh();
  const a = P.sample(st, { core, seed: 'a' });
  assert.equal(a.seed, 'a');
  assert.equal(a.items.length, 39);
  assert.equal(new Set(a.items.map((x) => x.word)).size, 39);
  const L = P.lists(core);
  const rank = new Map(L.tsl.map((x) => [x.key, x.rank]));
  P.BANDS.forEach(([lo, hi], b) => {
    const got = a.items.filter((x) => x.kind === 'tsl' && x.band === b);
    assert.equal(got.length, 8);
    assert.ok(got.every((x) => rank.get(x.word) >= lo && rank.get(x.word) <= hi));
  });
  const only = new Set(L.bslOnly.map((x) => x.key));
  const bsl = a.items.filter((x) => x.kind === 'bsl');
  assert.equal(bsl.length, 12);
  assert.ok(bsl.every((x) => only.has(x.word)));
  const foils = a.items.filter((x) => x.kind === 'foil');
  assert.equal(foils.length, 3);
  assert.ok(foils.every((x) => P.FOILS.includes(x.word)));
  assert.deepEqual(j(P.sample(st, { core, seed: 'a' })), j(a));
  assert.notDeepEqual(j(P.sample(st, { core, seed: 'b' }).items), j(a.items));
});

test('4. sample bỏ từ đã có thẻ (cả dạng biến đổi) và đã biết; khoảng cạn thì không lỗi', () => {
  const st = fresh();
  const L = P.lists(core);
  const band0 = L.tsl.filter((x) => x.rank <= 416);
  const inflected = band0.find((x) => {
    const pl = [].concat(core.w[x.key].f?.pl || [])[0];
    return pl && pl !== x.key && !core.w[pl];
  });
  assert.ok(inflected);
  card(st, core.w[inflected.key].f.pl instanceof Array ? core.w[inflected.key].f.pl[0] : core.w[inflected.key].f.pl);
  assert.ok(P.cardIndex(st, core).has(inflected.key));
  const left = band0.filter((x) => x.key !== inflected.key);
  for (const x of left.slice(3)) know(st, x.key);
  for (let i = 0; i < 20; i++) {
    const got = P.sample(st, { core, seed: i }).items.filter((x) => x.band === 0).map((x) => x.word);
    assert.deepEqual(j(got).sort(), j(left.slice(0, 3).map((x) => x.key)).sort());
  }
  // TSL và BSL đều hết thì không có gì để thử, kể cả từ mồi
  const all = fresh();
  const known = Object.fromEntries([...L.tsl, ...L.bsl].map((x) => [x.key, { at: TODAY, src: 'lookup' }]));
  all.knownWords = { words: known };
  assert.equal(P.sample(all, { core, seed: 1 }).items.length, 0);
});

test('5. Wilson và hiệu chỉnh: đúng bảng ở bản thiết kế', () => {
  const table = [
    [14, 24, [0.3883, 0.5833, 0.7553], [0.0825, 0.375, 0.633]],
    [4, 24, [0.0668, 0.1667, 0.3585], [0, 0, 0.0378]],
    [0, 24, [0, 0, 0.138], [0, 0, 0]],
    [6, 12, [0.2538, 0.5, 0.7462], [0, 0.25, 0.6193]],
  ];
  const four = (v) => Number(v.toFixed(4));
  for (const [k, n, plain, one] of table) {
    const w = P.wilson(k, n);
    assert.deepEqual([w.low, w.mid, w.high].map(four), plain, `${k}/${n}`);
    assert.deepEqual([w.low, w.mid, w.high].map((v) => four(P.adjust(v, 1))), one, `${k}/${n} 1 mồi`);
    assert.equal(P.adjust(w.mid, 0), w.mid);
  }
  assert.equal(P.wilson(0, 0), null);
  for (let n = 1; n <= 40; n++) {
    assert.ok(Object.is(P.wilson(0, n).low, 0), `0/${n}`);
    for (let k = 0; k <= n; k++) { const w = P.wilson(k, n); assert.ok(w.low >= 0 && w.high <= 1); }
  }
});

test('6. 0/1 mồi chấm được; 2–3 mồi và thiếu câu trả lời không ghi một byte', () => {
  const st = fresh();
  know(st, 'airport');
  const { items } = P.sample(st, { core, seed: 7 });
  const yes = (x) => x.kind === 'tsl' && x.band === 0;
  const r0 = P.score(items, answers(items, yes, 0));
  assert.deepEqual([r0.ok, r0.rough, r0.foils], [true, false, 0]);
  assert.deepEqual(j(r0.n), { tsl: 24, bsl: 12 });
  assert.deepEqual(j(r0.tsl), j(P.wilson(8, 24)));
  assert.equal(r0.known.length, 8);
  const r1 = P.score(items, answers(items, yes, 1));
  assert.deepEqual([r1.ok, r1.rough, r1.foils], [true, true, 1]);
  for (const k of ['low', 'mid', 'high']) assert.equal(r1.tsl[k], P.adjust(r0.tsl[k], 1));
  assert.ok(!r1.known.some((w) => P.FOILS.includes(w)));
  const before = JSON.stringify(st.knownWords);
  for (const foils of [2, 3]) {
    const r = P.score(items, answers(items, yes, foils));
    assert.deepEqual(j(r), { ok: false, reason: 'foils', foils });
    assert.equal(P.save(st, r, { today: TODAY }), false);
  }
  const partial = answers(items, yes);
  delete partial[items[5].word];
  const inc = P.score(items, partial);
  assert.deepEqual(j(inc), { ok: false, reason: 'incomplete' });
  assert.equal(P.save(st, inc, { today: TODAY }), false);
  assert.equal(JSON.stringify(st.knownWords), before);
});

test('7. save: ghi từ đã biết src probe, không ghi từ mồi, sống qua làm sạch', () => {
  const st = fresh();
  const { items } = P.sample(st, { core, seed: 3 });
  const r = P.score(items, answers(items, () => true, 1));
  assert.equal(P.save(st, r, { today: TODAY }), true);
  const saved = Object.entries(st.knownWords.words);
  assert.equal(saved.length, 36);
  assert.ok(saved.every(([w, v]) => v.src === 'probe' && v.at === TODAY && !P.FOILS.includes(w)));
  assert.equal(st.knownWords.probeDoneAt, TODAY);
  assert.deepEqual(j(st.knownWords.probeEstimate), j({ tsl: r.tsl, bsl: r.bsl, n: r.n, foils: 1, at: TODAY }));
  const clean = TA.store.migrate(j(st));
  assert.deepEqual(j(clean.knownWords), j(st.knownWords));
});

test('8. groups: mỗi từ đúng một nhóm, không trường cộng gộp, không ghi state', () => {
  const st = fresh();
  mature(card(st, 'airport'));
  card(st, 'client');
  know(st, 'airport');
  know(st, 'memo');
  const before = JSON.stringify(st);
  const g = P.groups(st, core);
  assert.equal(JSON.stringify(st), before);
  assert.deepEqual(Object.keys(g), ['tsl', 'bsl']);
  for (const [k, total] of [['tsl', 1250], ['bsl', 1744]]) {
    assert.deepEqual(Object.keys(g[k]), ['total', 'mature', 'learning', 'known', 'unseen']);
    assert.equal(g[k].total, total);
    assert.equal(g[k].mature + g[k].learning + g[k].known + g[k].unseen, total);
  }
  assert.deepEqual([g.tsl.mature, g.tsl.learning, g.tsl.known], [1, 1, 1]);
  const ix = { cards: P.cardIndex(st, core), known: P.knownIndex(st, core) };
  assert.deepEqual(['airport', 'client', 'memo', 'vacation'].map((w) => P.groupOf(w, ix)), ['mature', 'learning', 'known', 'unseen']);
});

test('9. thẻ dạng biến đổi → lemma; một thẻ vững thì Vững; thẻ lỗi sai và khác dấu không tính', () => {
  const st = fresh();
  card(st, 'airports');
  mature(card(st, 'airport', { pos: 'n', meaning: 'y' }));
  card(st, 'client', { tags: ['lỗi sai'] });
  card(st, 'memo', { source: { exerciseId: 'e1' } });
  card(st, 'cafe');
  const m = P.cardIndex(st, core);
  assert.deepEqual(j(m.get('airport')), { mature: true });
  assert.ok(!m.has('airports') && !m.has('client') && !m.has('memo') && !m.has('café'));
  know(st, 'resume');
  know(st, 'invoices');
  const k = P.knownIndex(st, core);
  assert.ok(k.has('invoice') && !k.has('résumé'));
});

test('10. nextFive: ba lô đầu, ưu tiên nghĩa Việt, từ liên quan không chung lô (cả hai chiều)', () => {
  const L = P.lists(core);
  const st = fresh();
  const seen = new Set();
  const expectedVi = (pool, skip) => {
    const picked = [];
    for (const x of pool) {
      if (skip.has(x.key)) continue;
      if (picked.some((w) => P.related(w, x.key, core))) continue;
      picked.push(x.key);
      if (picked.length === 5) break;
    }
    return picked;
  };
  const viPool = L.tsl.filter((x) => viWord(x.key));
  for (let i = 0; i < 3; i++) {
    const lotFull = P.nextFive(st, { core, learner });
    const lot = lotFull.map((x) => x.word);
    assert.equal(lot.length, 5);
    assert.ok(lotFull.every((x) => x.hasVi === true));
    assert.deepEqual(j(lot), expectedVi(viPool, seen));
    for (let a = 0; a < lot.length; a++) {
      assert.ok(!seen.has(lot[a]));
      for (let b = a + 1; b < lot.length; b++) assert.ok(!P.related(lot[a], lot[b], core));
    }
    for (const w of lot) { seen.add(w); card(st, w); }
  }

  const allVi = fresh();
  for (const x of L.tsl) if (viWord(x.key)) know(allVi, x.key);
  const rest = P.nextFive(allVi, { core, learner });
  const noViExpected = [];
  for (const x of L.tsl.filter((y) => !viWord(y.key))) {
    if (noViExpected.some((y) => P.related(y.key, x.key, core))) continue;
    noViExpected.push(x);
    if (noViExpected.length === 5) break;
  }
  assert.deepEqual(j(rest.map((x) => `${x.word} (${x.rank})`)), noViExpected.map((x) => `${x.key} (${x.rank})`));
  assert.ok(rest.every((x) => x.hasVi === false));

  assert.ok(P.related('receipt', 'reception', core) && P.related('reception', 'receipt', core));
  const oneWay = { w: { a: { sy: ['b'] }, b: {}, c: { fa: [['d', 'n']] }, d: {}, e: {}, f: { an: ['e'] } } };
  for (const [a, b] of [['a', 'b'], ['b', 'a'], ['c', 'd'], ['d', 'c'], ['e', 'f'], ['f', 'e']]) assert.ok(P.related(a, b, oneWay), a + b);
  assert.ok(!P.related('a', 'c', oneWay));
  const syn = fresh();
  // Biết hết từ đứng trước reception trừ receipt, để cả hai cùng vào tầm chọn của một lô
  const limit = L.tsl.find((x) => x.key === 'reception').rank;
  for (const x of L.tsl) if (x.rank < limit && x.key !== 'receipt' && viWord(x.key)) know(syn, x.key);
  const lot = words(syn);
  assert.ok(lot.includes('receipt') && !lot.includes('reception'), lot.join(' '));
  for (const w of lot) card(syn, w);
  assert.ok(words(syn).includes('reception'));
});

/** Như giao diện: nghĩa đầu của bộ máy từ điển, chữ người học gõ thắng. */
function fillOf(st, word, userVi = '') {
  const E = TA.dictEngine;
  const m = E.build(st, word, { core: TA.dict.lookupCore(word), learner: TA.dict.lookupLearner(word) });
  const s = m.senses[0] || null;
  const pos = s?.pos || '';
  return { ...E.planSave(s, userVi), pos, ...E.ipaFor(m, pos), example: s?.example?.en || '', dict: E.cardDict(m, s) };
}

test('11. addWords: 4/5 → 4 thẻ mới; nghĩa gõ không meaningLang, để trống nghĩa Anh thì en; 41 thẻ trễ vẫn thêm', () => {
  const st = fresh();
  for (let i = 0; i < 41; i++) {
    const c = card(st, `zz${i}`);
    Object.assign(c.srs, { reps: 1, interval: 1, last: '2020-01-01', due: '2020-01-02' });
  }
  const L = P.lists(core);
  const noVi = L.tsl.filter((x) => !viWord(x.key) && Object.values(core.w[x.key]?.g || {}).some((a) => a.length)).slice(0, 2).map((x) => x.key);
  assert.equal(noVi.length, 2);
  const before = st.vocab.length;
  const picks = ['vacation', noVi[0], noVi[1], 'client'];
  const rows = picks.map((w, i) => ({ word: w, fill: { ...fillOf(st, w, i === 1 ? 'nghĩa tự gõ' : ''), source: { exerciseId: 'e' }, tags: ['lỗi sai'] } }));
  const ids = P.addWords(st, rows, { today: TODAY, core });
  assert.equal(ids.length, 4);
  assert.equal(st.vocab.length, before + 4);
  const made = st.vocab.filter((v) => ids.includes(v.id));
  for (const c of made) {
    assert.deepEqual([c.srs.reps, c.srs.last, c.source, c.date], [0, null, null, TODAY]);
    assert.ok(!TA.vocab.isMistake(c));
  }
  const by = Object.fromEntries(made.map((c) => [c.word, c]));
  assert.equal(by.vacation.meaningLang, undefined);
  assert.equal(by[noVi[0]].meaning, 'nghĩa tự gõ');
  assert.equal(by[noVi[0]].meaningLang, undefined);
  assert.equal(by[noVi[1]].meaningLang, 'en');
  assert.equal(TA.srs.buildQueue(st, { today: TODAY }).hold, 'backlog');
  assert.equal(P.addWords(st, rows, { today: TODAY, core }).length, 0);
  assert.equal(P.addWords(st, [{ word: 'memos', fill: {} }, { word: 'memo', fill: {} }], { today: TODAY, core }).length, 1);
});

const BANNED = /probe|foil|mồi|undefined|null|NaN/i;
const shape = (s) => (String(s).replace(/ vmap__off/g, '').match(/<[a-z0-9]+(?: class="[^"]*")?/gi) || []).join('');

test('12. view: chưa nạp, đã nạp, lỗi cùng cấu trúc; không chữ cấm, không tổng Vững + Tự nhận', () => {
  const M = app.M;
  const est = { tsl: P.wilson(14, 24), bsl: P.wilson(6, 12), n: { tsl: 24, bsl: 12 }, foils: 1, at: TODAY };
  const g = { tsl: { total: 1250, mature: 111, learning: 7, known: 222, unseen: 910 }, bsl: { total: 1744, mature: 13, learning: 5, known: 29, unseen: 1697 } };
  const off = String(M.view({ loaded: false, error: false, groups: null, estimate: est, doneAt: TODAY }));
  const on = String(M.view({ loaded: true, error: false, groups: g, estimate: est, doneAt: TODAY }));
  const bad = String(M.view({ loaded: false, error: true, groups: null, estimate: est, doneAt: TODAY }));
  assert.equal(shape(off), shape(on));
  assert.equal(shape(off), shape(bad));
  for (const s of [off, on, bad]) assert.ok(!BANNED.test(s), (s.match(BANNED) || [])[0]);
  assert.match(on, /role="img" aria-label="TSL: Vững 111, Đang ôn 7, Tự nhận đã biết 222, Chưa gặp 910"/);
  assert.match(off, /aria-label="TSL: Vững –, Đang ôn –, Tự nhận đã biết –, Chưa gặp –"/);
  assert.ok(!/\b(333|42)\b/.test(on));
  assert.match(on, /39–76%|8–63%/);
  assert.match(on, /BSL ngoài TSL/);
  assert.match(on, /ước lượng thô/);
  assert.match(on, /trong số từ chưa có trong sổ và chưa đánh dấu/);
  assert.match(bad, /data-vmap-act="retry"/);
  // Ước lượng hỏng (không được store làm sạch) thì không vẽ số
  for (const broken of [{ tsl: { low: -1, mid: 0, high: 2 } }, { tsl: { low: '<b>', mid: 1, high: 1 }, bsl: null }, 'x', 5]) {
    const s = String(M.view({ loaded: true, error: false, groups: g, estimate: broken, doneAt: '<i>' }));
    assert.ok(!/\d%/.test(s) && !/&lt;|<i>/.test(s) && !BANNED.test(s), JSON.stringify(broken));
  }
  const st = fresh();
  assert.match(String(M.render(st)), /data-vmap\b/);
  assert.ok(!BANNED.test(String(M.render(st))));
});

// ---------- Hai hộp thoại, chạy trên DOM giả ----------
function ui() {
  const a = load();
  const handlers = {};
  const toasts = [];
  let opened = null;
  const node = () => {
    const kids = new Map();
    const on = {};
    const n = {
      innerHTML: '', textContent: '', value: '', checked: true, dataset: {},
      addEventListener: (t, f) => { on[t] = f; },
      fire: (t, e) => on[t]?.(e),
      contains: () => false,
      focus() {},
      querySelector(sel) { if (!kids.has(sel)) kids.set(sel, node()); return kids.get(sel); },
    };
    return n;
  };
  a.TA.ui = {
    toast: (m) => toasts.push(m),
    panel(opts) {
      const el = node();
      const api = { el, close() { if (opened.closed) return; opened.closed = true; opts.onClose?.(); } };
      opened = { opts, el, api, closed: false };
      opts.onMount?.(el, api);
      return api;
    },
  };
  const root = { querySelector: () => null };
  const ctx = { on: (t, sel, f) => { handlers[sel] = f; }, cleanup() {}, rerender() {} };
  a.M.mount(root, ctx);
  const click = async (act) => { await handlers[`[data-vmap-act="${act}"]`]({ detail: 1 }, {}); };
  const body = () => opened.el.querySelector('.panel__body');
  const stage = () => body().querySelector('[data-vq-stage]');
  const word = () => (/class="vquiz__word" lang="en">([^<]+)</.exec(stage().innerHTML) || [])[1]?.replace(/&#39;/g, "'");
  const key = (k, extra = {}) => { for (const f of a.keys) f({ key: k, preventDefault() {}, ...extra }); };
  const press = (vq, detail = 1) => body().fire('click', { detail, target: { closest: () => ({ dataset: { vq } }) } });
  return { ...a, click, stage, word, key, press, toasts, opened: () => opened };
}

test('hộp thăm dò: chỉ ghi một lần khi trả lời đủ; đóng giữa chừng, lặp phím, bấm đúp không tính', async () => {
  const u = ui();
  await u.click('check');
  assert.match(u.stage().innerHTML, />1\/39</);
  u.key('ArrowRight', { repeat: true });
  u.press('yes', 2);
  assert.match(u.stage().innerHTML, />1\/39</);
  u.key('ArrowRight');
  assert.match(u.stage().innerHTML, />2\/39</);
  u.opened().api.close();
  assert.equal(u.keys.size, 0);
  assert.equal(u.updates(), 0);
  assert.equal(Object.keys(u.st.knownWords.words).length, 0);

  await u.click('check');
  for (let i = 0; i < 39; i++) {
    assert.ok(!BANNED.test(u.stage().innerHTML.replace(u.word(), '')));
    u.key('ArrowRight');
  }
  // Bấm "Biết" hết nghĩa là cả 3 từ mồi: không ghi gì
  assert.equal(u.updates(), 0);
  assert.match(u.stage().innerHTML, /Có vài từ bấm nhanh quá, thử lại nhé/);
  assert.ok(!BANNED.test(u.stage().innerHTML) && !/%/.test(u.stage().innerHTML));

  u.press('again');
  for (let i = 0; i < 39; i++) u.press(u.P.FOILS.includes(u.word()) ? 'no' : 'yes');
  u.key('ArrowRight');
  assert.equal(u.updates(), 1);
  assert.equal(Object.keys(u.st.knownWords.words).length, 36);
  assert.match(u.stage().innerHTML, /BSL ngoài TSL/);
  assert.match(u.stage().innerHTML, /trong số từ chưa có trong sổ và chưa đánh dấu/);
  assert.ok(!BANNED.test(u.stage().innerHTML));
});

test('hộp học 5 từ: chưa bấm Thêm thì không ghi; thêm đúng từ được tick và nghĩa đã gõ', async () => {
  const u = ui();
  await u.click('next');
  const { opts, el } = u.opened();
  assert.equal((String(opts.body).match(/data-vn-pick=/g) || []).length, 5);
  assert.ok(!BANNED.test(String(opts.body) + String(opts.foot)));
  assert.equal(u.updates(), 0);
  el.querySelector('[data-vn-pick="4"]').checked = false;
  el.querySelector('[data-vn-add]').fire('click', { detail: 1 });
  assert.equal(u.updates(), 1);
  const expected4 = j(P.nextFive(fresh(), { core, learner }).slice(0, 4).map((x) => x.word));
  assert.deepEqual(j(u.st.vocab.map((v) => v.word)), expected4);
  assert.ok(u.opened().closed);
  assert.match(u.toasts.at(-1), /Đã thêm 4 từ/);
});

test('hộp học 5 từ: cú bấm thứ hai sau khi bấm Thêm bị chặn trong chốc lát rồi gỡ; bàn phím không bị chặn', async () => {
  const u = ui();
  const clicks = new Set();
  const { addEventListener: add, removeEventListener: remove } = u.document;
  u.document.addEventListener = (t, f, c) => (t === 'click' && c ? clicks.add(f) : add(t, f));
  u.document.removeEventListener = (t, f, c) => (t === 'click' && c ? clicks.delete(f) : remove(t, f));
  const blocked = (detail) => {
    let n = 0;
    for (const f of clicks) f({ detail, preventDefault() { n++; }, stopPropagation() {} });
    return n > 0;
  };
  await u.click('next');
  const addBtn = () => u.opened().el.querySelector('[data-vn-add]');
  addBtn().fire('click', { detail: 1 });
  assert.ok(blocked(2));
  assert.ok(blocked(1), 'chạm đúp trên điện thoại');
  assert.ok(!blocked(0));
  await new Promise((r) => setTimeout(r, 700)); // GUARD_MS 550
  assert.equal(clicks.size, 0);
});
