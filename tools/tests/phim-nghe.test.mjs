/** Phím nghe một tay A/S/D/Q (TA.listenKeys) và chỗ gắn: chép chính tả, nhại theo, luyện đề, Thi thật, xem lại đề. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const BASE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
  'js/features/shared/views.js', 'js/features/shared/listen-keys.js',
];
const DICTATION = [...BASE, 'js/domain/dictation-engine.js', 'js/features/session/dictation.js', 'js/features/dictation.js'];
const EXAM = [...BASE, 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js', 'js/features/exam.js'];
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Nạp trang trong vm với document, hẹn giờ giả; tick(ms) chạy các hẹn giờ tới hạn. */
function load(files = BASE) {
  const listeners = new Set();
  const layers = { open: null };
  const timers = new Map();
  let now = 0;
  let seq = 0;
  const document = {
    querySelector: (sel) => (layers.open && sel.split(', ').includes(layers.open) ? {} : null),
    querySelectorAll: () => [],
    addEventListener: (ev, fn) => { if (ev === 'keydown') listeners.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === 'keydown') listeners.delete(fn); },
    body: null,
    activeElement: null,
  };
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, Blob: class {}, Float32Array,
    setTimeout: (fn, ms) => { seq += 1; timers.set(seq, { fn, at: now + (ms || 0) }); return seq; },
    clearTimeout: (id) => timers.delete(id),
    setInterval: () => 0, clearInterval() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
  });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const T = window.TA;
  const toasts = [];
  let locked = false;
  T.ui = { toast: (m) => toasts.push(m), announce() {}, canSpeak: () => true, confirm: async () => true };
  T.router = { isExamLocked: () => locked };
  const st = T.store.defaults();
  T.store.get = () => st;
  T.store.update = (fn) => fn(st);
  const tick = (ms) => {
    now += ms;
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
  };
  const press = (key, extra = {}) => {
    const e = { key, target: { tagName: 'BODY' }, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
    for (const fn of [...listeners]) fn(e);
    return e;
  };
  return { T, st, toasts, listeners, layers, timers, tick, press, lock: (v) => { locked = v; } };
}

/** ctx của trang giả: nhớ trình xử lý theo "sự-kiện bộ-chọn" và hàm dọn. */
function pageCtx(extra = {}) {
  const handlers = {};
  const cleanups = [];
  return {
    handlers,
    params: {}, query: {},
    on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; },
    cleanup: (fn) => cleanups.push(fn),
    navigate() {}, setQuery() {}, rerender() {}, guard() {},
    unmount() { for (const fn of cleanups.splice(0)) fn(); },
    ...extra,
  };
}

function bound(env, opts = {}) {
  const calls = [];
  const ctx = pageCtx();
  const rec = (name) => () => calls.push(name);
  env.T.listenKeys.bind(ctx, { prev: rec('prev'), replay: rec('replay'), next: rec('next'), peek: rec('peek'), ...opts });
  return { calls, ctx };
}

// ---------- TA.listenKeys ----------
test('A S D Q (cả chữ hoa) gọi đúng việc; cleanup gỡ phím', () => {
  const env = load();
  const { calls, ctx } = bound(env);
  for (const k of ['a', 's', 'd', 'q', 'A', 'S', 'D', 'Q']) assert.equal(env.press(k).prevented, true);
  env.press('x');
  assert.deepEqual(calls, ['prev', 'replay', 'next', 'peek', 'prev', 'replay', 'next', 'peek']);
  ctx.unmount();
  assert.equal(env.listeners.size, 0);
});

test('mọi điều kiện bỏ qua phím', () => {
  const env = load();
  let ok = true;
  const { calls } = bound(env, { when: () => ok });
  const field = (tagName) => ({ target: { tagName } });
  const skips = [
    { repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 },
    field('INPUT'), field('TEXTAREA'), field('SELECT'),
    { target: { tagName: 'DIV', isContentEditable: true } },
    { target: { tagName: 'SPAN', closest: (sel) => (sel.includes('contenteditable') ? {} : null) } },
  ];
  for (const extra of skips) for (const k of 'asdq') assert.equal(env.press(k, extra).prevented, false, `${k} ${JSON.stringify(extra)}`);
  for (const layer of ['.panel', '.dialog[open]', 'dialog[open]', '.palette', '.lk']) {
    env.layers.open = layer;
    env.press('a');
  }
  env.layers.open = null;
  env.lock(true);
  env.press('a');
  env.lock(false);
  ok = false;
  env.press('a');
  assert.deepEqual(calls, []);
  ok = true;
  env.press('a');
  assert.deepEqual(calls, ['prev']);
});

test('disable: phím bị tắt không bị chặn; nút bấm theo cùng luật', () => {
  const env = load();
  const { calls, ctx } = bound(env, { disable: ['S'] });
  assert.equal(env.press('s').prevented, false);
  const click = (name) => ctx.handlers['click [data-listen]']({}, { dataset: { listen: name } });
  click('replay');
  click('next');
  env.lock(true);
  click('next');
  assert.deepEqual(calls, ['next']);
});

test('bar: bốn nút, khoá nút chưa hợp lệ, bỏ phím bị tắt; đang thi không vẽ', () => {
  const env = load();
  const all = String(env.T.listenKeys.bar({ next: false }));
  assert.equal(all.match(/data-listen="/g).length, 4);
  assert.match(all, /data-listen="next"[^>]*disabled/);
  assert.doesNotMatch(all, /data-listen="prev"[^>]*disabled/);
  assert.doesNotMatch(String(env.T.listenKeys.bar({ disable: ['s'] })), /data-listen="replay"/);
  env.lock(true);
  assert.equal(String(env.T.listenKeys.bar()), '');
});

test('xem chữ: che sau đúng 2 giây, bấm lại thì gia hạn, cleanup dọn hẹn giờ', () => {
  const env = load();
  const ctx = pageCtx();
  const peek = env.T.listenKeys.peekController(ctx);
  let shown = false;
  const show = () => peek.show('c1', () => { shown = true; }, () => { shown = false; });
  assert.equal(show(), true);
  env.tick(1999);
  assert.equal(shown, true);
  env.tick(1);
  assert.equal(shown, false);
  show();
  env.tick(1500);
  assert.equal(show(), false);
  env.tick(1500);
  assert.equal(shown, true);
  env.tick(500);
  assert.equal(shown, false);
  show();
  ctx.unmount();
  assert.equal(env.timers.size, 0);
});

// ---------- Chép chính tả, nhại theo ----------
const SEGMENTS = ['The office opens at nine.', 'Please send the report today.', 'The meeting was moved to Friday.']
  .map((t, i) => ({ i, text: t, start: null, end: null }));

function dictation({ hints = true } = {}) {
  const env = load(DICTATION);
  const played = [];
  env.T.speech = { say: (t) => { played.push(t); return Promise.resolve({ ok: true }); } };
  const rec = env.T.dictations.add(env.st, { title: 'Bài thử', source: { kind: 'content' }, media: { kind: 'tts' }, segments: SEGMENTS });
  const page = env.T.registry.pages().find((p) => p.id === 'dictation');
  const P = env.T.dictationPage;
  const els = {
    '[data-typed]': { value: '', addEventListener() {} },
    '[data-peek]': { textContent: '', hidden: true },
  };
  const root = { querySelector: (sel) => els[sel] || null, querySelectorAll: () => [] };
  let ctx = null;
  const mount = () => {
    if (ctx) ctx.unmount();
    ctx = pageCtx({ params: { id: rec.id }, state: env.st, rerender: mount, setQuery: mount });
    page.mount(root, ctx);
  };
  const begin = () => { P.begin(rec, 'all', { hints }); mount(); };
  const progress = (i) => (env.st.dictations[0].progress || {})[i];
  return { ...env, rec, P, els, begin, mount, progress, played, render: () => String(page.render({ params: { id: rec.id }, query: {}, state: env.st })) };
}

test('chép chính tả: D không đi tiếp khi chưa kiểm; A, D đi lại không chấm lần hai; S nghe lại', () => {
  const env = dictation();
  env.begin();
  env.press('d');
  assert.equal(env.P.run.pos, 0);
  assert.equal(env.P.run.checked, false);
  assert.equal(env.progress(0), undefined);

  env.played.length = 0;
  env.press('s');
  assert.deepEqual(env.played, [SEGMENTS[0].text]);

  env.P.setTyped(SEGMENTS[0].text);
  env.P.check(env.rec);
  env.press('d');
  assert.equal(env.P.run.pos, 1);
  env.press('a');
  assert.deepEqual([env.P.run.pos, env.P.run.checked, env.P.run.typed], [0, true, SEGMENTS[0].text]);
  assert.equal(env.progress(0).tries, 1);
  env.press('d');
  assert.deepEqual([env.P.run.pos, env.P.run.checked], [1, false]);
  env.press('a', { target: { tagName: 'TEXTAREA' } });
  assert.equal(env.P.run.pos, 1);
});

test('chép chính tả: Q hiện lời 2 giây, tính đúng một lần gợi ý', () => {
  const env = dictation();
  env.begin();
  const box = env.els['[data-peek]'];
  env.press('q');
  env.press('q');
  assert.deepEqual([box.hidden, box.textContent, env.P.run.peeks], [false, SEGMENTS[0].text, 1]);
  env.tick(2000);
  assert.deepEqual([box.hidden, box.textContent], [true, '']);
  env.P.setTyped(SEGMENTS[0].text);
  env.P.check(env.rec);
  assert.equal(env.progress(0).hints, 1);
});

test('chép chính tả: gợi ý đang tắt thì Q không hiện chữ', () => {
  const env = dictation({ hints: false });
  env.begin();
  env.press('q');
  assert.equal(env.els['[data-peek]'].hidden, true);
  assert.equal(env.P.run.peeks, 0);
  assert.match(env.toasts.join(' '), /Gợi ý đang tắt/);
  assert.match(env.render(), /data-listen="peek"[^>]*disabled/);
});

test('nhại theo: S không thuộc phím nghe (giữ Nghe & ghi âm); A, D chuyển câu; Q chỉ khi đang ẩn chữ', () => {
  const env = dictation();
  env.P.beginShadow(env.rec);
  env.mount();
  const run = () => env.P.run;
  const html = env.render();
  assert.match(html, /data-listen="prev"/);
  assert.doesNotMatch(html, /data-listen="replay"/);
  assert.match(html, /<kbd>S<\/kbd> nghe &amp; ghi song song/);
  env.press('d');
  assert.equal(run().shadowPos, 1);
  env.press('a');
  assert.equal(run().shadowPos, 0);
  const box = env.els['[data-peek]'];
  env.press('q');
  assert.equal(box.hidden, true);
  run().shadowBlind = true;
  env.press('q');
  assert.equal(box.textContent, SEGMENTS[0].text);
  env.tick(2000);
  assert.equal(box.hidden, true);
});

// ---------- Phòng thi ----------
const question = (no, extra = {}) => ({ id: `q${no}`, no, answer: 'A', answerSource: 'tai-lieu', prompt: `Câu ${no}?`, options: ['a', 'b', 'c', 'd'], ...extra });
const examOf = () => ({
  id: 'thu', title: 'Đề thử', kind: 'mock', scope: 'full', sessionId: 'buoi-1',
  exam: { layout: 'cbt' },
  passages: [{ id: 'p6', text: 'The office will close early today.' }],
  questions: [
    question(32, { audio: 'tai-lieu/de/q32.mp3', transcript: 'A: Hello.' }),
    question(131, { passage: 'p6' }),
  ],
});

/** Trang thi giả; review: có khối .exam-answers và đoạn văn [data-aid]. */
function exam({ mode = null, review = false, locked = false, slash = false } = {}) {
  const env = load(EXAM);
  const ex = examOf();
  env.st.exercises.push(ex);
  env.st.settings.vocabUpgrade.slashReading = slash;
  if (mode) ex.examRun = env.T.exam.begin(ex, { mode, now: Date.now() });
  env.lock(locked);
  const seen = { bind: [], decorate: [], lookups: [] };
  const realBind = env.T.listenKeys.bind;
  env.T.listenKeys.bind = (ctx, opts) => { seen.bind.push(opts); realBind(ctx, opts); };
  env.T.dict = { ensureCore: () => Promise.resolve({}) };
  env.T.readingAid = {
    decorate: (el, state, opts) => { seen.decorate.push(opts); },
    analyze: () => ({ enabled: true, label: '2 từ TOEIC chưa có trong sổ', note: '' }),
    pickedFrom: () => ({ word: 'office', sentence: 'x' }),
  };
  env.T.lookup = { open: (o) => seen.lookups.push(o) };

  const cards = [0, 1, 2].map((i) => {
    const script = { open: i === 0 };
    const card = { script, scrolled: 0, scrollIntoView() { this.scrolled += 1; } };
    const button = { clicks: 0, click() { this.clicks += 1; }, closest: () => card };
    card.button = button;
    card.querySelector = (sel) => (sel === '[data-replay]' ? button : sel === 'details.exam-script' ? script : null);
    return card;
  });
  const bar = { hidden: true, label: { textContent: '' }, toggle: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } } };
  bar.querySelector = (sel) => (sel === '[data-aid-label]' ? bar.label : bar.toggle);
  const passage = { textContent: 'The office will close early today.' };
  const root = {
    querySelector: (sel) => (!review ? null : sel === '.exam-answers' ? {} : sel === '[data-aid-bar]' ? bar : null),
    querySelectorAll: (sel) => (!review ? [] : sel === '.exam-answer [data-replay]' ? cards.map((c) => c.button) : sel.startsWith('[data-aid]') ? [passage] : []),
  };
  const ctx = pageCtx({ params: { id: ex.id }, state: env.st });
  env.T.registry.pages().find((p) => p.id === 'exam').mount(root, ctx);
  return { ...env, ex, seen, cards, bar, ctx };
}
const settle = () => new Promise((r) => setImmediate(r));

test('luyện đề và Thi thật: không gắn phím nghe, không gọi readingAid; A–D, S giữ nghĩa cũ', async () => {
  for (const mode of ['luyen', 'thi']) {
    const env = exam({ mode, locked: mode === 'thi' });
    await settle();
    assert.equal(env.seen.bind.length, 0, mode);
    assert.equal(env.seen.decorate.length, 0, mode);
  }
  const env = load(EXAM);
  const ex = examOf();
  const X = env.T.exam;
  const item = X.items(ex).find((x) => x.no === 32);
  const run = { ...X.begin(ex, { mode: 'luyen', now: 0 }), phase: 'listening', idx: item.idx, part: item.part };
  for (const [i, key] of ['a', 'b', 'c', 'd'].entries()) {
    const cmd = plain(X.keyCommand(run, ex, key, {}));
    assert.deepEqual([cmd.type, cmd.qid, cmd.chosen], ['answer', 'q32', i], key);
  }
  const chosen = { ...run, answers: { q32: { chosen: 0, confident: false } } };
  assert.equal(X.keyCommand(chosen, ex, 's', {}).type, 'confident');
});

test('xem lại đề: A, S, D đi giữa các câu nghe; Q chỉ khi lời thoại đang đóng và tự che sau 2 giây', () => {
  const env = exam({ review: true });
  assert.equal(env.seen.bind.length, 1);
  const clicks = () => env.cards.map((c) => c.button.clicks);
  env.press('q');
  env.tick(2000);
  assert.equal(env.cards[0].script.open, true, 'lời thoại mở sẵn không bị thu');
  env.press('s');
  env.press('d');
  assert.deepEqual(clicks(), [1, 1, 0]);
  env.press('q');
  assert.equal(env.cards[1].script.open, true);
  env.press('q');
  env.tick(2000);
  assert.equal(env.cards[1].script.open, false);
  env.press('d');
  env.press('d');
  env.press('a');
  assert.deepEqual(clicks(), [1, 2, 2]);
});

test('xem lại đề: đang khoá thi thì không gắn phím nghe, không chạy readingAid', async () => {
  const env = exam({ review: true, locked: true });
  await settle();
  assert.equal(env.seen.bind.length, 0);
  assert.equal(env.seen.decorate.length, 0);
});

test('xem lại đề: readingAid nhận slash từ vocabUpgrade, hiện tóm tắt, bật tắt và bấm tra từ', async () => {
  const env = exam({ review: true, slash: true });
  await settle();
  assert.deepEqual(plain(env.seen.decorate.at(-1)), { slash: true });
  assert.deepEqual([env.bar.hidden, env.bar.label.textContent, env.bar.toggle.attrs['aria-pressed']], [false, '2 từ TOEIC chưa có trong sổ', 'true']);
  env.ctx.handlers['click [data-aid-slash]']({}, {});
  assert.equal(env.st.settings.vocabUpgrade.slashReading, false);
  assert.deepEqual(plain(env.seen.decorate.at(-1)), { slash: false });
  env.ctx.handlers['click [data-ra-word]']({ target: {} }, {});
  assert.deepEqual(plain(env.seen.lookups), [{ word: 'office', sentence: 'x', sessionId: 'buoi-1' }]);
});
