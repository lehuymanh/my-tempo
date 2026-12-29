/**
 * Phòng luyện Writing (js/features/sw-writing-practice.js), đợt 2 phiên thử máy thật:
 *   - Hết giờ có báo trong trang, chữ đang gõ không rơi sang câu sau (điểm 2).
 *   - "Chỉ làm tiếp Câu …" giữ giờ còn lại của nháp (7); quay lại câu: con trỏ ở cuối bài (8).
 *   - Tự luyện: nút và phím Ctrl dùng chung một bộ nhớ, Undo không nhân đôi chữ (9).
 *   - Bấm đúp Tiếp tục không nhảy qua câu (11); Directions đúng với số câu luyện (12);
 *     chuyển phần/nộp có nhắc câu còn trống (13); "Bỏ chọn hết" không đóng khung chọn (17);
 *     thoát khi chưa viết gì thì xoá lượt trống (14).
 * Chạy trong vm với DOM giả và đồng hồ giả (không chờ thật).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-writing-practice.js',
];
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => setImmediate(r)); };

function makeNode(name, kind) {
  const listeners = {};
  let html = '';
  let cache = new Map();
  const attrs = {};
  const n = {
    name, hidden: false, textContent: '', value: '', className: '', dataset: {}, style: {}, disabled: false, checked: false,
    isConnected: true, readOnly: false, classList: { toggle() {}, add() {}, remove() {} },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(ev, fn, opts) { (listeners[ev] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((l) => l.fn !== fn); },
    fire(ev, arg = {}) {
      const e = { preventDefault() { e.defaultPrevented = true; }, defaultPrevented: false, ...arg };
      for (const l of [...(listeners[ev] || [])]) { if (l.once) n.removeEventListener(ev, l.fn); l.fn(e); }
      return e;
    },
    focus() { n.focused = true; }, select() {}, contains: () => true, closest: () => null,
    get innerHTML() { return html; },
    set innerHTML(v) { html = String(v); cache = new Map(); },
    querySelector(sel) {
      if (kind !== 'box') return null;
      const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
      if (!m || !html.includes(m[1])) return null;
      if (!cache.has(sel)) {
        let node;
        if (m[1] === 'data-sw-wr-textarea') {
          node = makeArea();
          const body = /data-sw-wr-textarea\s*>([\s\S]*?)<\/textarea>/.exec(html);
          node.value = body ? body[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') : '';
        } else node = makeNode(sel);
        cache.set(sel, node);
      }
      return cache.get(sel);
    },
    querySelectorAll(sel) {
      if (kind !== 'box') return [];
      const m = /^\[([\w-]+)\]$/.exec(sel);
      if (!m) return [];
      const re = new RegExp(`${m[1]}="([^"]*)"`, 'g');
      const out = [];
      let x;
      while ((x = re.exec(html))) {
        const key = `${sel}#${out.length}`;
        if (!cache.has(key)) {
          const b = makeNode(key);
          b.dataset[m[1].replace(/^data-/, '').replace(/-(\w)/g, (_, c) => c.toUpperCase())] = x[1];
          cache.set(key, b);
        }
        out.push(cache.get(key));
      }
      return out;
    },
  };
  return n;
}

/** Ô viết giả: giữ chữ, vùng chọn, setRangeText. */
function makeArea() {
  const a = makeNode('textarea', 'leaf');
  a.selectionStart = 0;
  a.selectionEnd = 0;
  a.setSelectionRange = (s, e) => { a.selectionStart = s; a.selectionEnd = e; };
  a.setRangeText = (txt, s, e, mode) => {
    a.value = a.value.slice(0, s) + txt + a.value.slice(e);
    if (mode === 'end') { a.selectionStart = a.selectionEnd = s + txt.length; }
  };
  a.scrollTop = 0;
  a.scrollHeight = 100;
  a.type = (text) => { // gõ như người: ghi vào chỗ con trỏ rồi bắn input
    a.value = a.value.slice(0, a.selectionStart) + text + a.value.slice(a.selectionEnd);
    a.selectionStart = a.selectionEnd = a.selectionStart + text.length;
    a.fire('input', { inputType: 'insertText', data: text });
  };
  a.nativeCut = () => { // Ctrl X của trình duyệt: xoá vùng chọn rồi bắn input
    a.value = a.value.slice(0, a.selectionStart) + a.value.slice(a.selectionEnd);
    a.selectionEnd = a.selectionStart;
    a.fire('input', { inputType: 'deleteByCut' });
  };
  return a;
}

function setup({ query = {}, items, storageSeed = {}, clipboard, execCommand } = {}) {
  const store = new Map(Object.entries(storageSeed));
  const timers = [];
  let t = 1000;
  let seq = 0;
  const doc = {
    documentElement: {}, title: '', activeElement: null,
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    querySelectorAll: () => [], getElementById: () => null,
    addEventListener() {}, removeEventListener() {},
    execCommand: execCommand || (() => false),
  };
  const winListeners = {};
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    navigator: { clipboard },
    performance: { now: () => t },
    scrollY: 0, scrollTo() {},
    addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn); },
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl, AbortController, console,
    setInterval: (fn, ms) => { const id = ++seq; timers.push({ id, fn, every: ms, due: t + ms }); return id; },
    clearInterval: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    setTimeout: (fn, ms) => { const id = ++seq; timers.push({ id, fn, every: 0, due: t + (ms || 0) }); return id; },
    clearTimeout: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const vmctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(read(rel), vmctx, { filename: rel });
  const TA = win.TA;
  const confirms = [];
  const toasts = [];
  TA.ui = { toast: (m) => toasts.push(String(m)), confirm: async (o) => { confirms.push(o); return true; } };
  TA.router = { navigate() {} };
  const exam = {
    kind: 'writing', title: 'Đề thử',
    data: {
      items: items || Array.from({ length: 8 }, (_, i) => ({
        q: i + 1,
        task: i < 5 ? 'write_sentence' : i < 7 ? 'respond_email' : 'opinion_essay',
        words: ['a', 'b'], image: `p${i + 1}.png`, email: { subject: 'S', body: 'B' }, directions: 'D', question: 'Q?',
      })),
    },
  };
  const calls = { put: [], del: [], post: [] };
  TA.sw.api.get = async (p) => (p === '/exam' ? exam : {});
  TA.sw.api.post = async (p, body) => { calls.post.push([p, body]); return p === '/writing/sessions' ? { session_id: 'S1' } : { finished: true }; };
  TA.sw.api.put = async (p, body) => { calls.put.push({ p, body }); return { saved_at: 'x' }; };
  TA.sw.api.del = async (p) => { calls.del.push(p); return { deleted: true }; };

  const page = TA.registry.pages().find((p) => p.id === 'sw-writing-practice');
  const plain = new Map();
  const stage = makeNode('stage', 'box');
  const nav = makeNode('nav', 'box');
  const root = {
    querySelector(sel) {
      if (sel === '[data-sw-wr-stage]') return stage;
      if (sel === '[data-sw-wr-nav]') return nav;
      if (!plain.has(sel)) plain.set(sel, makeNode(sel, 'leaf'));
      return plain.get(sel);
    },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  const cleanups = [];
  const ctx = {
    params: { id: 'writing:w1' }, query: { directions: '0', ...query }, state: {},
    on(ev, sel, fn) { handlers.set(`${ev}:${sel}`, fn); },
    guard() {}, cleanup(fn) { cleanups.push(fn); },
  };
  page.mount(root, ctx);

  async function advance(ms) {
    const end = t + ms;
    while (t < end) {
      t = Math.min(end, t + 100);
      for (const tm of [...timers].sort((x, y) => x.due - y.due)) {
        if (tm.due <= t && timers.includes(tm)) {
          if (tm.every) tm.due += tm.every; else timers.splice(timers.indexOf(tm), 1);
          tm.fn();
        }
      }
      await flush();
    }
  }
  const api = {
    TA, win, store, calls, confirms, toasts, stage, nav, root, advance, winListeners,
    el: (sel) => root.querySelector(sel),
    html: () => String(stage.innerHTML),
    navHtml: () => String(nav.innerHTML),
    area: () => stage.querySelector('[data-sw-wr-textarea]'),
    click: (sel) => handlers.get(`click:${sel}`)({}, makeNode(sel)),
    change: (sel, checked) => { const n = makeNode(sel); n.checked = checked; handlers.get(`change:${sel}`)({}, n); },
    navClick: (sel) => { const b = nav.querySelector(sel); assert.ok(b, `không có nút ${sel}`); b.fire('click'); },
    tool: (action) => { const b = stage.querySelectorAll('[data-sw-wr-tool]').find((x) => x.dataset.swWrTool === action); b.fire('click'); },
    unmount: () => cleanups.forEach((fn) => fn()),
    now: () => t,
  };
  return api;
}

async function begin(env) {
  await flush();
  assert.match(env.html(), /data-sw-wr-begin/);
  env.click('[data-sw-wr-begin]');
  await flush();
}

const heading = (env) => env.el('[data-sw-wr-heading]').textContent;

test('điểm 2: hết giờ Câu 6 có báo trong trang, ô Câu 7 khoá ngắn rồi mở, không hộp thoại', async () => {
  const env = setup({ query: { q: '6,7' } });
  await begin(env);
  assert.equal(heading(env), 'Câu 6 / 8');
  env.area().type('Could you tell me what time the room opens');
  await env.advance(600 * 1000 + 400);
  assert.equal(heading(env), 'Câu 7 / 8', 'sang Câu 7 khi hết giờ');
  assert.match(env.html(), /Hết giờ Câu 6/, 'báo trong trang');
  assert.match(env.html(), /Câu 7/);
  assert.equal(env.confirms.length, 0, 'không hộp thoại chiếm thời gian');
  assert.equal(env.area().readOnly, true, 'chữ đang gõ không rơi vào ô mới');
  assert.equal(env.area().value, '');
  await env.advance(1200);
  assert.equal(env.area().readOnly, false, 'sau ~1 giây ô mở lại');
  assert.equal(env.area().focused, true);
  assert.equal(env.calls.put.some((c) => c.p.endsWith('/answers/6') && /what time the room opens/.test(c.body.answer)), true, 'Câu 6 đã lưu đủ');
  // đồng hồ Câu 7 chạy từ lúc đổi câu: đủ 10 phút, trừ chừng 1 giây
  const left = env.el('[data-sw-wr-timer]').textContent;
  assert.match(left, /^09:5\d$/);
  env.unmount();
});

test('điểm 2: hết giờ Câu 1–5 sang Part 2 có Directions: báo trong trang, nút Tiếp tục không bị bấm nhầm', async () => {
  const env = setup({ query: { q: '5,6', directions: '1' } });
  await begin(env);
  await env.advance(1000);
  env.navClick('[data-sw-wr-continue]');
  await flush();
  assert.equal(heading(env), 'Câu 5 / 8');
  await env.advance(96 * 1000 + 300);
  assert.match(env.html(), /Hết giờ Câu 5/);
  assert.equal(env.confirms.length, 0);
  env.nav.querySelector('[data-sw-wr-continue]').fire('click'); // gõ tiếp dư một cú ngay sau khi đổi
  await flush();
  assert.match(env.html(), /Questions 6-7/, 'vẫn ở Directions, chưa vào Câu 6');
  env.unmount();
});

test('điểm 2: hết giờ Câu 8 báo "Hết giờ" khi nộp', async () => {
  const env = setup({ query: { q: '8' } });
  await begin(env);
  await env.advance(1800 * 1000 + 400);
  await flush();
  assert.equal(env.calls.post.some(([p]) => p.endsWith('/finish')), true);
  assert.equal(env.toasts.some((m) => /Hết giờ/.test(m)), true, `toast: ${env.toasts}`);
  env.unmount();
});

test('điểm 7: "Chỉ làm tiếp Câu 1" giữ giờ còn lại của nháp, không tính lại từ đầu', async () => {
  const draft = { updatedAt: new Date().toISOString(), answers: { 1: 'A man is reading' }, left: { '1,2,3,4,5': 40 } };
  const env = setup({ storageSeed: { 'nhip-sw-writing-draft:writing:w1': JSON.stringify(draft) } });
  await flush();
  assert.match(env.html(), /Câu 1–5 còn 01:00/);
  env.click('[data-sw-wr-draft-only]');
  assert.match(env.html(), /Đồng hồ chạy tiếp: Câu 1 còn 01:00/, 'dòng giờ còn lại phải ở lại sau khi bấm');
  env.click('[data-sw-wr-begin]');
  await flush();
  assert.equal(env.el('[data-sw-wr-timer]').textContent, '01:00');
  env.unmount();
});

test('điểm 7: nháp còn nhiều giờ thì làm tiếp một câu cũng không bị rút còn 96 giây', () => {
  const env = setup();
  const W = env.TA.swWritingPractice;
  const d = { answers: { 1: 'x' }, left: { '1,2,3,4,5': 300 } };
  assert.equal(W.draftClock(d, [1], 96), 300);
  assert.equal(W.draftClock({ answers: { 1: 'x' }, left: { '1,2,3,4,5': 40 } }, [1], 96), 60);
  assert.equal(W.draftClock({ answers: { 7: 'x' }, left: { '1,2,3,4,5': 40 } }, [7], 600), null, 'phần khác thì tính từ đầu');
  assert.equal(W.draftClock({ answers: { 1: 'x', 6: 'y' }, left: { '1,2,3,4,5': 40 } }, [1, 2, 3, 4, 5], 480), 60);
});

test('điểm 8: quay lại câu đã viết, con trỏ ở cuối bài', async () => {
  const env = setup({ query: { q: '1,2' } });
  await begin(env);
  env.area().type('A man is reading');
  await env.advance(1000);
  env.navClick('[data-sw-wr-next]');
  await env.advance(1000);
  env.navClick('[data-sw-wr-back]');
  const a = env.area();
  assert.equal(a.value, 'A man is reading');
  assert.equal(a.selectionStart, a.value.length);
  assert.equal(a.selectionEnd, a.value.length);
  a.type(' a book');
  assert.equal(a.value, 'A man is reading a book');
  env.unmount();
});

test('điểm 8: khôi phục nháp, chữ mới vào cuối bài', async () => {
  const draft = { updatedAt: new Date().toISOString(), answers: { 8: 'Long essay text' } };
  const env = setup({ query: { q: '8' }, storageSeed: { 'nhip-sw-writing-draft:writing:w1': JSON.stringify(draft) } });
  await flush();
  env.click('[data-sw-wr-begin]');
  await flush();
  env.area().type(' more');
  assert.equal(env.area().value, 'Long essay text more');
  env.unmount();
});

// ---- điểm 9: tự luyện ----
function selfEnv(extra = {}) {
  return setup({ query: { q: '1,2', self: '1' }, ...extra });
}
const select = (a, s, e) => a.setSelectionRange(s, e);

test('điểm 9a: Ctrl C rồi nút Paste dán đúng, kể cả khi trình duyệt không cho đọc clipboard', async () => {
  const env = selfEnv({ clipboard: { readText: async () => { throw new Error('denied'); }, writeText: async () => { throw new Error('denied'); } } });
  await begin(env);
  const a = env.area();
  a.type('one two three');
  select(a, 0, 3);
  a.fire('copy'); // Ctrl C của trình duyệt
  select(a, 13, 13);
  env.tool('paste');
  await flush();
  assert.equal(a.value, 'one two threeone');
  env.unmount();
});

test('điểm 9b: nút Copy rồi Ctrl V dán đúng đoạn vừa copy dù clipboard thật bị từ chối', async () => {
  const env = selfEnv({ clipboard: { readText: async () => 'cũ', writeText: async () => { throw new Error('denied'); } } });
  await begin(env);
  const a = env.area();
  a.type('one two three');
  select(a, 4, 7);
  env.tool('copy');
  await flush();
  select(a, 13, 13);
  const ev = a.fire('paste', { clipboardData: { getData: () => 'đoạn cũ khác' } });
  assert.equal(ev.defaultPrevented, true, 'dán từ bộ nhớ trong của Nhịp');
  assert.equal(a.value, 'one two threetwo');
  env.unmount();
});

test('E-07: ô viết không tự chặn theo UTF-16 (emoji đếm đôi); quá giới hạn thì báo và giữ đủ chữ', async () => {
  const env = setup(selfEnv());
  await begin(env);
  if (!env.area()) { env.click('[data-sw-wr-next]'); await flush(); }
  assert.doesNotMatch(env.html(), /maxlength=/);
  env.area().value = '😀'.repeat(20001);
  env.area().fire('input', { inputType: 'insertFromPaste' });
  assert.match(env.el('[data-sw-wr-note]').textContent, /quá giới hạn 20\.000 ký tự/);
});

test('điểm 9: Copy ở Câu 1 dán được ở Câu 2', async () => {
  const env = selfEnv({ clipboard: { readText: async () => { throw new Error('denied'); }, writeText: async () => { throw new Error('denied'); } } });
  await begin(env);
  env.area().type('hello world');
  select(env.area(), 0, 5);
  env.tool('copy');
  await env.advance(1000);
  env.navClick('[data-sw-wr-next]');
  await env.advance(1000);
  env.tool('paste');
  await flush();
  assert.equal(env.area().value, 'hello');
  env.unmount();
});

test('điểm 9c: nút Cut rồi Ctrl Z lấy lại chữ vừa cắt', async () => {
  const env = selfEnv({ clipboard: { writeText: async () => { throw new Error('denied'); } } });
  await begin(env);
  const a = env.area();
  a.type('one two three');
  select(a, 4, 8);
  env.tool('cut');
  await flush();
  assert.equal(a.value, 'one three');
  const ev = a.fire('keydown', { key: 'z', ctrlKey: true });
  assert.equal(ev.defaultPrevented, true);
  assert.equal(a.value, 'one two three');
  env.unmount();
});

test('điểm 9d: Ctrl X của trình duyệt, nút Undo rồi Ctrl Z không nhân đôi bài', async () => {
  const env = selfEnv();
  await begin(env);
  const a = env.area();
  a.type('one two three');
  select(a, 0, 13);
  a.fire('copy');
  a.nativeCut();
  assert.equal(a.value, '');
  env.tool('undo');
  assert.equal(a.value, 'one two three');
  a.fire('keydown', { key: 'z', ctrlKey: true });
  assert.equal(a.value, 'one two three', 'không thành "one two threeone two three"');
  a.fire('keydown', { key: 'y', ctrlKey: true });
  assert.equal(a.value, '', 'Ctrl Y làm lại phép cắt');
  env.unmount();
});

test('điểm 9: chế độ Thi thật giữ nguyên: chặn phím Ctrl, nút dùng bộ nhớ riêng', async () => {
  const env = setup({ query: { q: '1,2' } });
  await begin(env);
  const a = env.area();
  a.type('abc def');
  for (const key of ['c', 'x', 'v', 'z', 'y']) assert.equal(a.fire('keydown', { key, ctrlKey: true }).defaultPrevented, true, key);
  select(a, 0, 3);
  env.tool('copy');
  select(a, 7, 7);
  env.tool('paste');
  assert.equal(a.value, 'abc defabc');
  env.tool('undo');
  assert.equal(a.value, 'abc def');
  env.unmount();
});

test('điểm 11: bấm đúp Tiếp tục không nhảy qua Câu 1', async () => {
  const env = setup({ query: { directions: '1' } });
  await begin(env);
  await env.advance(1000); // đọc Directions
  env.navClick('[data-sw-wr-continue]');
  await flush();
  assert.equal(heading(env), 'Câu 1 / 8');
  env.navClick('[data-sw-wr-next]'); // cú bấm thứ hai, vài chục mili giây sau
  await flush();
  assert.equal(heading(env), 'Câu 1 / 8', 'bị bỏ qua');
  await env.advance(1000);
  env.navClick('[data-sw-wr-next]');
  await flush();
  assert.equal(heading(env), 'Câu 2 / 8', 'bấm thật sau đó vẫn chạy');
  env.unmount();
});

test('điểm 11: Part 2 bấm đúp không mở hộp Chuyển sang phần tiếp theo', async () => {
  const env = setup({ query: { q: '6,7', directions: '1' } });
  await begin(env);
  await env.advance(1000);
  env.navClick('[data-sw-wr-continue]');
  await flush();
  env.navClick('[data-sw-wr-complete]');
  await flush();
  assert.equal(env.confirms.length, 0);
  env.unmount();
});

test('điểm 12: luyện một câu thì Directions không nói 8 phút / năm câu', async () => {
  const env = setup({ query: { q: '3', directions: '1' } });
  await begin(env);
  const out = env.html();
  assert.doesNotMatch(out, /8 minutes|five questions|Back and Next/);
  assert.match(out, /1 minute 36 seconds/);
  assert.doesNotMatch(env.html(), /Câu trước/, 'một câu thì không có nút chuyển câu để nhắc');
  env.unmount();
});

test('điểm 12: đủ Câu 1–5 vẫn nói 8 phút và gọi đúng tên nút', async () => {
  const env = setup({ query: { directions: '1' } });
  await begin(env);
  assert.match(env.html(), /8 minutes for Questions 1-5/);
  assert.match(env.html(), /Câu trước/);
  env.unmount();
});

test('điểm 13: chuyển phần khi còn câu trống thì hộp xác nhận nêu câu nào chưa viết', async () => {
  const env = setup({ query: { q: '3' } });
  await begin(env);
  await env.advance(1000);
  env.navClick('[data-sw-wr-complete]');
  await flush();
  assert.match(env.confirms[0].message, /Chưa viết: Câu 3/);
  env.unmount();
});

test('điểm 13: đã viết đủ thì không nhắc', async () => {
  const env = setup({ query: { q: '3' } });
  await begin(env);
  env.area().type('A cat sleeps.');
  await env.advance(1000);
  env.navClick('[data-sw-wr-complete]');
  await flush();
  assert.doesNotMatch(env.confirms[0].message, /Chưa viết/);
  env.unmount();
});

test('điểm 17: Bỏ chọn hết không đóng khung chọn câu', async () => {
  const env = setup();
  await flush();
  assert.doesNotMatch(env.html(), /data-sw-wr-picker\s+open/);
  env.click('[data-sw-wr-pick-clear]');
  assert.match(env.html(), /data-sw-wr-picker\s+open/);
  env.unmount();
});

test('điểm 14: thoát khi chưa viết gì thì xoá lượt trống; đã viết thì giữ', async () => {
  const empty = setup({ query: { q: '7' } });
  await begin(empty);
  empty.unmount();
  await flush();
  assert.deepEqual(empty.calls.del, ['/writing/sessions/S1']);

  const used = setup({ query: { q: '7' } });
  await begin(used);
  used.area().type('Dear Sir');
  used.unmount();
  await flush();
  assert.deepEqual(used.calls.del, []);
});

test('điểm 1: thanh đồng hồ phòng Writing dính dưới thanh đầu trang, không đè lên', () => {
  const css = read('css/sw.css');
  const m = /\.sw-room--writing \.sw-room__bar \{([^}]*)\}/.exec(css);
  assert.ok(m);
  assert.match(m[1], /top:\s*var\(--header-h\)/);
});

test('vòng 2: hết giờ đổi câu cũng báo bằng thông báo nổi (dòng đầu trang có thể nằm sau thanh đồng hồ)', async () => {
  const env = setup({ query: { q: '6,7' } });
  await begin(env);
  env.area().type('Could you tell me what time the room opens');
  await env.advance(600 * 1000 + 400);
  assert.equal(heading(env), 'Câu 7 / 8');
  assert.equal(env.toasts.some((m) => /Hết giờ Câu 6/.test(m)), true, `toast: ${env.toasts}`);
  env.unmount();
});

test('vòng 2: Directions nói đúng giờ còn lại khi đồng hồ chạy tiếp từ nháp', async () => {
  const draft = { updatedAt: new Date().toISOString(), answers: { 1: 'A man is reading' }, left: { '1,2,3,4,5': 98 } };
  const env = setup({ query: { directions: '1' }, storageSeed: { 'nhip-sw-writing-draft:writing:w1': JSON.stringify(draft) } });
  await flush();
  env.click('[data-sw-wr-draft-only]');
  env.click('[data-sw-wr-begin]');
  await flush();
  assert.match(env.html(), /You have 1 minute 38 seconds for Question 1\./, 'đúng với đồng hồ sắp chạy');
  assert.doesNotMatch(env.html(), /1 minute 36 seconds/);
  env.unmount();
});

test('vòng 2: Directions đủ năm câu mà đồng hồ chạy tiếp thì nói giờ còn lại, không nói 8 phút', async () => {
  const draft = { updatedAt: new Date().toISOString(), answers: { 1: 'A man is reading' }, left: { '1,2,3,4,5': 398 } };
  const env = setup({ query: { directions: '1' }, storageSeed: { 'nhip-sw-writing-draft:writing:w1': JSON.stringify(draft) } });
  await flush();
  env.click('[data-sw-wr-begin]');
  await flush();
  assert.match(env.html(), /You have 6 minutes 38 seconds for Questions 1-5\./);
  env.unmount();
});

test('vòng 2: đồng hồ mới (không chạy tiếp nháp) vẫn nói 8 phút', async () => {
  const env = setup({ query: { directions: '1' } });
  await begin(env);
  assert.match(env.html(), /You have 8 minutes for Questions 1-5\./);
  env.unmount();
});
