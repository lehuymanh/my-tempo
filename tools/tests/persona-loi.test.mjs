/**
 * Lỗi lõi do kiểm thử khám phá theo vai (persona) tìm ra, 2026-12-10:
 *   W3-V1. /api/tx lỗi (500, 413, mất mạng) → thao tác được giữ, tự gửi lại (lùi dần), cất vào hộp thư đi qua F5.
 *   W3-V2. 401 (mất cookie) → tự xin lại cookie rồi gửi lại; lời báo không nói sai "máy chủ vừa khởi động lại".
 *   W4-V1. Máy chủ chạy nhưng không ghi được (500) → lời báo nêu đúng nguyên nhân, kèm lỗi máy chủ trả về.
 *   W1-B2. Hai tab cùng ghi: tab có thao tác chờ gửi vẫn nạp thay đổi của tab kia sau khi gửi xong.
 *   W3-V8, W3-V9. Back/Forward lúc đang hỏi rời trang: một hộp hỏi, không ghi đè mục lịch sử trước.
 *   W3-V6, W4-V3. Bảng lệnh: Enter khi đang gõ IME không chạy lệnh; chưa nạp dữ liệu thì không mở.
 * Chạy trong vm với DOM, fetch, EventSource giả.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
];

function makeStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
    _map: map,
  };
}

/**
 * Một tab ở chế độ máy chủ. server: { rev, state, tx(body) → {status, json} } dùng chung giữa các tab.
 * Mỗi yêu cầu được ghi vào calls.
 */
function loadServerTab(server, { storage = makeStorage() } = {}) {
  const calls = [];
  const timers = new Set();
  const winListeners = new Map();
  const docListeners = new Map();
  let es = null;
  let disposed = false;
  const window = {
    TA_CONTENT: null,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatch(t) { for (const fn of winListeners.get(t) || []) fn({}); },
  };
  const document = {
    visibilityState: 'visible',
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    dispatch(t) { for (const fn of docListeners.get(t) || []) fn({}); },
  };
  const resp = (status, json, headers = {}) => ({
    ok: status >= 200 && status < 300, status,
    headers: { get: (k) => headers[k] ?? null },
    async json() { return json; },
    async text() { return JSON.stringify(json); },
  });
  const fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ url: u, method, body });
    if (server.offline) throw new TypeError('Failed to fetch');
    if (u === '/' && method === 'HEAD') { if (!server.blockReauth) server.cookie = true; return resp(200, null); }
    if (u.startsWith('/api/') && !server.cookie) return resp(401, { ok: false, error: 'thiếu mã thông báo: tải lại trang' });
    if (u === '/api/health') return resp(200, { ok: true, rev: server.rev, empty: !server.state });
    if (u === '/api/state') return server.state ? resp(200, server.state, { 'X-Rev': String(server.rev) }) : resp(200, { empty: true }, { 'X-Rev': String(server.rev) });
    if (u === '/api/import') { server.state = body.data; server.rev += 1; return resp(200, { ok: true, rev: server.rev }); }
    if (u === '/api/tx') {
      const r = server.tx ? server.tx(body) : null;
      if (r) return resp(r.status, r.json);
      server.applied.push(...body.ops);
      server.rev += body.ops.length;
      return resp(200, { ok: true, rev: server.rev });
    }
    return resp(404, { ok: false, error: '404' });
  };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, Proxy, WeakMap, Blob: class {},
    localStorage: storage, location: { hash: '#/', protocol: 'http:' }, fetch,
    setTimeout(fn, ms, ...a) { if (disposed) return 0; const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(...a); }, ms); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); clearTimeout(id); },
    EventSource: function EventSource() { es = { handlers: {}, readyState: 1, addEventListener(k, fn) { this.handlers[k] = fn; }, close() {} }; return es; },
  });
  for (const f of CORE) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const saves = [];
  TA.bus.on('store:save', (p) => saves.push(p));
  return {
    TA, calls, saves, storage, window, document,
    get es() { return es; },
    txCalls: () => calls.filter((c) => c.url === '/api/tx'),
    dispose() { disposed = true; for (const id of timers) clearTimeout(id); timers.clear(); },
  };
}

function newServer(TA0) {
  const state = TA0 ? JSON.parse(JSON.stringify(TA0.store.migrate(TA0.store.defaults()))) : null;
  return { rev: 1, state, applied: [], cookie: true, offline: false, tx: null };
}
const addWord = (TA, word) => TA.store.update((s) => { TA.vocab.add(s, { word, meaning: 'nghĩa', date: '2026-12-10' }); });
const opsWords = (ops) => ops.filter((o) => o.op === 'put' && o.coll === 'vocab').map((o) => o.value.word);

test('W3-V1: /api/tx trả 500 → thao tác không mất, tự gửi lại sau khi máy chủ trả lời được, không chồng thông báo', async () => {
  const boot = loadServerTab(newServer(null)); // chỉ để dựng trạng thái mặc định
  const server = newServer(boot.TA);
  boot.dispose();
  const tab = loadServerTab(server);
  try {
    await tab.TA.store.init();
    let fail = true;
    server.tx = () => (fail ? { status: 500, json: { ok: false, error: 'lỗi máy chủ: attempt to write a readonly database' } } : null);
    addWord(tab.TA, 'resilient');
    await sleep(420);
    addWord(tab.TA, 'tenacious');
    await sleep(420);
    const errors = tab.saves.filter((s) => s.state === 'error');
    assert.ok(errors.length >= 1, 'báo lỗi lưu');
    assert.ok(errors.every((e) => e.retry === true), 'giao diện biết thao tác sẽ được gửi lại');
    // W4-V1: lời báo nêu đúng nguyên nhân (máy chủ vẫn chạy, không ghi được), kèm lỗi máy chủ; không nói "Nhịp có thể vừa tắt"
    assert.match(errors[0].error, /không ghi được dữ liệu/);
    assert.match(errors[0].error, /readonly database/);
    assert.doesNotMatch(errors[0].error, /vừa tắt/);
    // Hộp thư đi có cả hai từ (qua được F5)
    const box = JSON.parse(tab.storage.getItem(`nhip-toeic:outbox:${tab.TA.remote.client}`));
    assert.deepEqual(opsWords(box.ops).sort(), ['resilient', 'tenacious']);
    assert.equal(server.applied.length, 0);
    // Máy chủ hết lỗi: lần thử lại tự động (≤ 4 s với lùi dần 2 s, 4 s) gửi đủ, không cần thao tác mới
    fail = false;
    await sleep(4300);
    assert.deepEqual(opsWords(server.applied).sort(), ['resilient', 'tenacious']);
    assert.equal(tab.storage.getItem(`nhip-toeic:outbox:${tab.TA.remote.client}`), null, 'gửi xong thì xoá hộp thư đi');
    assert.equal(tab.saves[tab.saves.length - 1].state, 'saved');
  } finally { tab.dispose(); }
});

test('W3-V1: mất kết nối → có mạng lại (sự kiện online) thì gửi ngay; F5 lúc còn lỗi thì lần mở sau gửi lại hộp thư đi', async () => {
  const boot = loadServerTab(newServer(null));
  const server = newServer(boot.TA);
  boot.dispose();
  const tab = loadServerTab(server);
  try {
    await tab.TA.store.init();
    server.offline = true;
    addWord(tab.TA, 'offlineword');
    await sleep(420);
    const err = tab.saves.filter((s) => s.state === 'error').pop();
    assert.match(err.error, /tự gửi khi kết nối lại/);
    server.offline = false;
    tab.window.dispatch('online');
    await sleep(30);
    assert.deepEqual(opsWords(server.applied), ['offlineword']);
  } finally { tab.dispose(); }

  // F5 khi máy chủ còn lỗi: thao tác nằm trong hộp thư đi, trang mới gửi trước khi nạp trạng thái
  const tab2 = loadServerTab(server);
  let storage;
  try {
    await tab2.TA.store.init();
    server.tx = () => ({ status: 500, json: { ok: false, error: 'lỗi máy chủ: disk I/O error' } });
    addWord(tab2.TA, 'beforereload');
    await sleep(420);
    tab2.document.dispatch('visibilitychange'); // quay lại tab: thử gửi lại ngay (máy chủ vẫn lỗi)
    await sleep(20);
    storage = tab2.storage;
    assert.ok(storage.getItem(`nhip-toeic:outbox:${tab2.TA.remote.client}`));
  } finally { tab2.dispose(); }
  server.tx = null;
  const before = server.applied.length;
  const tab3 = loadServerTab(server, { storage });
  try {
    await tab3.TA.store.init();
    const first = tab3.calls.findIndex((c) => c.url === '/api/tx');
    const stateCall = tab3.calls.findIndex((c) => c.url === '/api/state');
    assert.ok(first >= 0 && first < stateCall, 'gửi hộp thư đi trước khi nạp /api/state');
    assert.deepEqual(opsWords(server.applied.slice(before)), ['beforereload']);
    assert.deepEqual([...storage._map.keys()].filter((k) => k.startsWith('nhip-toeic:outbox')), [], 'hộp của cửa sổ cũ đã dọn');
  } finally { tab3.dispose(); }
});

test('W3-V1: ẩn tab/rời trang lúc thao tác còn chờ debounce → cất vào hộp thư đi (pagehide)', async () => {
  const boot = loadServerTab(newServer(null));
  const server = newServer(boot.TA);
  boot.dispose();
  const tab = loadServerTab(server);
  try {
    await tab.TA.store.init();
    server.offline = true;
    addWord(tab.TA, 'pagehideword');
    tab.window.dispatch('pagehide');
    const box = JSON.parse(tab.storage.getItem(`nhip-toeic:outbox:${tab.TA.remote.client}`));
    assert.deepEqual(opsWords(box.ops), ['pagehideword']);
  } finally { tab.dispose(); }
});

test('W3-V1: 413 → gửi từng nửa, không lặp vô ích cùng một yêu cầu quá cỡ', async () => {
  const boot = loadServerTab(newServer(null));
  const server = newServer(boot.TA);
  boot.dispose();
  const tab = loadServerTab(server);
  try {
    await tab.TA.store.init();
    server.tx = (body) => (body.ops.length > 2 ? { status: 413, json: { ok: false, error: 'quá lớn' } } : null);
    tab.TA.store.update((s) => { for (const w of ['a1', 'a2', 'a3', 'a4']) tab.TA.vocab.add(s, { word: w, meaning: 'x', date: '2026-12-10' }); });
    await sleep(450);
    assert.deepEqual(opsWords(server.applied).sort(), ['a1', 'a2', 'a3', 'a4']);
    assert.equal(tab.saves[tab.saves.length - 1].state, 'saved');
  } finally { tab.dispose(); }
});

test('W3-V2: 401 (mất cookie) → tự xin lại cookie từ trang rồi gửi lại; không báo sai "máy chủ vừa khởi động lại"', async () => {
  const boot = loadServerTab(newServer(null));
  const server = newServer(boot.TA);
  boot.dispose();
  const tab = loadServerTab(server);
  try {
    await tab.TA.store.init();
    server.cookie = false;
    addWord(tab.TA, 'graded');
    await sleep(420);
    assert.ok(tab.calls.some((c) => c.url === '/' && c.method === 'HEAD'), 'xin lại cookie như khi F5');
    assert.deepEqual(opsWords(server.applied), ['graded']);
    assert.equal(tab.saves[tab.saves.length - 1].state, 'saved');
    // Không xin lại được: lời báo nêu đúng nguyên nhân; thao tác được cất trong hộp thư đi nên F5 không làm mất
    server.cookie = false;
    server.blockReauth = true;
    addWord(tab.TA, 'graded2');
    await sleep(420);
    const err = tab.saves.filter((s) => s.state === 'error').pop();
    assert.doesNotMatch(err.error, /vừa khởi động lại/);
    assert.match(err.error, /mất mã kết nối với máy chủ Nhịp/);
    assert.deepEqual(opsWords(JSON.parse(tab.storage.getItem(`nhip-toeic:outbox:${tab.TA.remote.client}`)).ops), ['graded2']);
  } finally { tab.dispose(); }
});

test('W1-B2: tab B có thao tác chờ gửi khi tab A ghi → sau khi B gửi xong vẫn nạp thay đổi của A', async () => {
  const boot = loadServerTab(newServer(null));
  const server = newServer(boot.TA);
  boot.dispose();
  const A = loadServerTab(server);
  const B = loadServerTab(server);
  // Máy chủ giả dựng lại trạng thái từ thao tác (đủ cho vocab)
  server.tx = (body) => {
    server.applied.push(...body.ops);
    server.rev += body.ops.length;
    for (const o of body.ops) if (o.op === 'put' && o.coll === 'vocab') {
      const i = server.state.vocab.findIndex((v) => v.id === o.value.id);
      if (i >= 0) server.state.vocab[i] = o.value; else server.state.vocab.push(o.value);
    }
    return { status: 200, json: { ok: true, rev: server.rev } };
  };
  try {
    await A.TA.store.init();
    await B.TA.store.init();
    addWord(A.TA, 'zA0');
    addWord(B.TA, 'zB0');            // B: thao tác còn chờ (debounce)
    await sleep(380);                 // A gửi trước (A khởi chạy trước), rồi B
    // SSE của A tới B (có thể lúc B còn chờ gửi, hoặc rev đã bị B vượt qua): không được bỏ sót
    await B.es.handlers.change({ data: JSON.stringify({ client: A.TA.remote.client, rev: server.rev - 2 }) });
    await sleep(60);
    const words = B.TA.store.get().vocab.map((v) => v.word).sort();
    assert.deepEqual(words, ['zA0', 'zB0'], 'tab B hội tụ về trạng thái máy chủ');
  } finally { A.dispose(); B.dispose(); }
});

// ---------- Router: Back/Forward khi trang chặn rời (ctx.guard) ----------

/** Lịch sử phiên giả: mục { hash, state }, go() bất đồng bộ như trình duyệt, hashchange khi đổi fragment. */
function loadRouter() {
  const entries = [{ hash: '#/', state: null }];
  let idx = 0;
  const winListeners = new Map();
  const fire = () => { for (const fn of winListeners.get('hashchange') || []) fn({}); };
  const location = {
    get hash() { return entries[idx].hash; },
    set hash(v) {
      const n = String(v).startsWith('#') ? String(v) : `#${v}`;
      if (n === entries[idx].hash) return;
      entries.splice(idx + 1);
      entries.push({ hash: n, state: null });
      idx += 1;
      queueMicrotask(fire);
    },
    get href() { return `http://127.0.0.1:5180/${entries[idx].hash}`; },
    protocol: 'http:',
  };
  const history = {
    get state() { return entries[idx].state; },
    get length() { return entries.length; },
    replaceState(st, _t, url) {
      entries[idx].state = st == null ? null : JSON.parse(JSON.stringify(st));
      if (url != null) { const u = String(url); entries[idx].hash = u.includes('#') ? u.slice(u.indexOf('#')) : '#/'; }
    },
    go(n) {
      setTimeout(() => {
        const t = idx + n;
        if (t < 0 || t >= entries.length) return;
        const old = entries[idx].hash;
        idx = t;
        if (entries[idx].hash !== old) fire();
      }, 0);
    },
  };
  const first = { style: {} };
  const root = {
    innerHTML: '', get firstElementChild() { return first; },
    contains: () => false, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, focus() {},
  };
  const window = {
    scrollY: 0, scrollTo() {},
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
  };
  const document = {
    title: '', activeElement: null, body: { classList: { toggle() {} } },
    addEventListener() {}, getElementById: () => null, querySelector: () => null,
  };
  const ctx = vm.createContext({
    window, document, location, history, console, URL, URLSearchParams, Date, Math, JSON, Intl,
    setTimeout, clearTimeout, requestAnimationFrame: (fn) => fn(0), queueMicrotask,
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/router.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = window.TA;
  const prompts = [];
  TA.ui = { confirm: () => new Promise((resolve) => { prompts.push({ resolve, open: true }); }) };
  TA.store = { get: () => ({}) };
  const renders = {};
  for (const [id, p] of [['home', '/'], ['vocab', '/vocab'], ['sw', '/sw'], ['exam', '/exam']]) {
    TA.registry.page({
      id, path: p, title: id,
      render: () => { renders[id] = (renders[id] || 0) + 1; return TA.h.html`<p>${id}</p>`; },
      mount(_el, c) { if (id === 'exam') c.guard(() => ({ title: 'Rời phòng luyện Speaking?' })); },
    });
  }
  TA.router.start(root);
  return {
    TA, prompts, renders, history,
    hashes: () => entries.map((e) => e.hash),
    get idx() { return idx; },
    async go(hash) { location.hash = hash; await sleep(5); },
    async back() { history.go(-1); await sleep(10); },
    async forward() { history.go(1); await sleep(10); },
    open: () => prompts.filter((p) => p.open).length,
    async answer(ok) { const p = prompts.filter((x) => x.open).pop(); p.open = false; p.resolve(ok); await sleep(15); },
  };
}

test('W3-V9: Back bị chặn rồi "Ở lại" nhiều lần không ghi đè mục lịch sử trước; "Rời" rồi Back về đúng trang trước đó', async () => {
  const r = loadRouter();
  await r.go('#/vocab');
  await r.go('#/sw');
  await r.go('#/exam');
  assert.deepEqual(r.hashes(), ['#/', '#/vocab', '#/sw', '#/exam']);
  const examRenders = r.renders.exam;
  for (let k = 0; k < 3; k++) {
    await r.back();
    assert.equal(r.open(), 1, 'một hộp hỏi');
    await r.answer(false);
  }
  assert.deepEqual(r.hashes(), ['#/', '#/vocab', '#/sw', '#/exam'], 'chuỗi lịch sử giữ nguyên');
  assert.equal(r.idx, 3);
  assert.equal(r.TA.router.current.page.id, 'exam');
  assert.equal(r.renders.exam, examRenders, 'quay về không vẽ lại phòng luyện (giữ bài đang làm)');
  // Back → Rời → tới #/sw; Back tiếp → #/vocab (không rơi lại vào phòng luyện)
  await r.back();
  await r.answer(true);
  assert.equal(r.TA.router.current.page.id, 'sw');
  await r.back();
  assert.equal(r.TA.router.current.page.id, 'vocab');
  assert.deepEqual(r.hashes(), ['#/', '#/vocab', '#/sw', '#/exam']);
});

test('W3-V8: Back lần nữa khi hộp hỏi rời trang đang mở không chồng thêm hộp; "Rời" đi tới đích mới nhất', async () => {
  const r = loadRouter();
  await r.go('#/vocab');
  await r.go('#/exam');
  await r.go('#/sw');                 // rời phòng luyện: hỏi (chưa trả lời)
  assert.equal(r.open(), 1);
  assert.equal(r.TA.router.current.page.id, 'exam');
  await r.back();                     // Back khi đang hỏi
  await r.back();                     // và lần nữa
  assert.equal(r.prompts.length, 1, 'chỉ một hộp hỏi rời trang');
  assert.equal(r.TA.router.current.page.id, 'exam');
  assert.deepEqual(r.hashes(), ['#/', '#/vocab', '#/exam', '#/sw'], 'không nhân đôi mục phòng luyện');
  await r.answer(true);
  assert.equal(r.TA.router.current.page.id, 'vocab', 'đi tới đích của lần rời mới nhất (Back)');
  assert.equal(r.open(), 0);
  await r.forward();
  assert.equal(r.TA.router.current.page.id, 'exam', 'Forward vẫn về phòng luyện (mục giữ nguyên)');
});

// ---------- Bảng lệnh (Ctrl K) ----------

function loadPalette() {
  const docListeners = [];
  const appended = [];
  const stub = (tag) => {
    const attrs = {};
    const ls = {};
    const el = {
      tagName: tag, className: '', value: '', innerHTML: '', removed: false,
      setAttribute(k, v) { attrs[k] = String(v); }, removeAttribute(k) { delete attrs[k]; }, getAttribute: (k) => attrs[k] ?? null,
      addEventListener(t, fn) { (ls[t] = ls[t] || []).push(fn); },
      querySelector(sel) { return sel === 'input' ? el._input : sel === '.palette__list' ? el._list : null; },
      querySelectorAll: () => [], closest: () => null, focus() {}, scrollIntoView() {}, remove() { el.removed = true; },
    };
    return el;
  };
  const document = {
    activeElement: null,
    body: { append(...els) { appended.push(...els); } },
    createElement(tag) {
      const el = stub(tag);
      if (tag === 'div') { el._input = stub('input'); el._list = stub('div'); }
      return el;
    },
    addEventListener(t, fn, capture) { docListeners.push({ t, fn, capture: !!capture }); },
    removeEventListener(t, fn) { const i = docListeners.findIndex((l) => l.t === t && l.fn === fn); if (i >= 0) docListeners.splice(i, 1); },
    querySelector: () => null,
  };
  const window = {};
  const ctx = vm.createContext({ window, document, console, URL, URLSearchParams, Date, Math, JSON, Intl, setTimeout, clearTimeout });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = window.TA;
  const ran = [];
  TA.forms = new Proxy({}, { get: (_t, k) => () => ran.push(`forms.${String(k)}`) });
  TA.router = { navigate: (p) => ran.push(`go ${p}`), current: { page: { id: 'home' }, params: {} } };
  let state = null;
  TA.store = { get: () => state };
  vm.runInContext(read('js/features/palette.js'), ctx, { filename: 'js/features/palette.js' });
  const key = (k, extra = {}) => {
    const e = { key: k, ctrlKey: false, metaKey: false, target: { closest: () => null }, preventDefault() {}, stopPropagation() {}, ...extra };
    for (const l of docListeners.filter((x) => x.t === 'keydown').slice()) l.fn(e);
  };
  return { TA, ran, appended, key, setState: (s) => { state = s; }, isOpen: () => appended.some((el) => el.className === 'palette' && !el.removed) };
}

test('W4-V3: Ctrl K ngay sau F5 (dữ liệu chưa nạp) không mở bảng lệnh, không ném lỗi', async () => {
  const p = loadPalette();
  assert.doesNotThrow(() => { p.key('k', { ctrlKey: true }); p.TA.palette.open(); });
  assert.equal(p.isOpen(), false);
  p.setState({ sessions: [], vocab: [], exercises: [] });
  p.key('k', { ctrlKey: true });
  assert.equal(p.isOpen(), true, 'nạp xong thì mở bình thường');
});

test('W3-V6: Enter/Esc khi đang gõ bằng bộ gõ (IME) không chạy lệnh, không đóng bảng lệnh', async () => {
  const p = loadPalette();
  p.setState({ sessions: [], vocab: [], exercises: [] });
  p.TA.palette.open();
  assert.equal(p.isOpen(), true);
  p.key('Enter', { isComposing: true });
  p.key('Process', { keyCode: 229 });
  p.key('Escape', { isComposing: true });
  await sleep(5);
  assert.deepEqual(p.ran, [], 'chưa chạy lệnh nào');
  assert.equal(p.isOpen(), true, 'bảng lệnh vẫn mở');
  p.key('Enter');
  await sleep(5);
  assert.equal(p.ran.length, 1, 'Enter thường (đã chốt chữ) chạy mục đang chọn');
  assert.equal(p.isOpen(), false);
});
