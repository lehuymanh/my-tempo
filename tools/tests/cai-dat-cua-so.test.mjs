/**
 * Nhóm "cai-dat-cua-so": nhiều cửa sổ, Cài đặt, sao lưu, giao diện chung trong vm dùng chung localStorage.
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
const boxKeys = (st) => [...st._map.keys()].filter((k) => k === 'nhip-toeic:outbox' || k.startsWith('nhip-toeic:outbox:'));

/** Máy chủ giả có trạng thái: áp thao tác put/del của vocab, meta. */
function newServer(state) {
  return {
    rev: 1, state: JSON.parse(JSON.stringify(state)), applied: [], cookie: true, offline: false,
    apply(ops) {
      for (const o of ops) {
        this.applied.push(o);
        if (o.op === 'put' && o.coll === 'vocab') {
          const i = this.state.vocab.findIndex((v) => v.id === o.value.id);
          if (i >= 0) this.state.vocab[i] = o.value; else this.state.vocab.push(o.value);
        } else if (o.op === 'put' && o.coll === 'meta') this.state[o.id] = o.value;
        else if (o.op === 'del' && o.coll === 'vocab') this.state.vocab = this.state.vocab.filter((v) => v.id !== o.id);
        else if (o.op === 'setLog' && o.coll === 'reviewLog') this.state.reviewLog = Array.isArray(o.values) ? o.values : [];
        this.rev += 1;
      }
    },
  };
}

function loadTab(server, { storage, extra = [] } = {}) {
  const timers = new Set();
  const winL = new Map(), docL = new Map();
  let disposed = false;
  const toasts = [];
  const window = {
    TA_CONTENT: null,
    addEventListener(t, fn) { if (!winL.has(t)) winL.set(t, []); winL.get(t).push(fn); },
    dispatch(t) { for (const fn of winL.get(t) || []) fn({}); },
  };
  const document = {
    visibilityState: 'visible',
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    addEventListener(t, fn) { if (!docL.has(t)) docL.set(t, []); docL.get(t).push(fn); },
  };
  const resp = (status, json, headers = {}) => ({
    ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k] ?? null },
    async json() { return json; }, async text() { return JSON.stringify(json); },
  });
  const fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    const body = opts.body ? JSON.parse(opts.body) : null;
    if (server.offline) throw new TypeError('Failed to fetch');
    if (typeof server.onFetch === 'function') {
      const custom = await server.onFetch(u, opts, resp);
      if (custom) return custom;
    }
    if (u === '/api/health') return resp(200, { ok: true, rev: server.rev, empty: false });
    if (u === '/api/state') return resp(200, server.state, { 'X-Rev': String(server.rev) });
    if (u === '/api/tx') { server.apply(body.ops); return resp(200, { ok: true, rev: server.rev }); }
    if (u === '/api/export') return resp(200, server.exportBody || { app: 'nhip-toeic', schema: server.state.version, data: server.state });
    if (u === '/api/import') { server.imported = body; return resp(200, { ok: true, rev: server.rev + 1 }); }
    return resp(404, { ok: false, error: '404' });
  };
  const st = storage || makeStorage();
  const ctx = vm.createContext({
    window, document, console: { ...console, warn() {} }, Intl, Date, Math, JSON, URL, URLSearchParams, Proxy, WeakMap, Blob: class {},
    localStorage: st, location: { hash: '#/', protocol: 'http:' }, fetch,
    setTimeout(fn, ms, ...a) { if (disposed) return 0; const id = setTimeout(() => { timers.delete(id); if (!disposed) fn(...a); }, ms); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); clearTimeout(id); },
    EventSource: function EventSource() { return { addEventListener() {}, close() {}, readyState: 1 }; },
  });
  for (const f of [...CORE, ...extra]) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const saves = [];
  TA.bus.on('store:save', (p) => saves.push(p));
  TA.ui = { toast: (m) => toasts.push(m) };
  return { TA, window, storage: st, toasts, saves, dispose() { disposed = true; for (const id of timers) clearTimeout(id); timers.clear(); } };
}

function seedServer() {
  const boot = loadTab({ offline: false, rev: 1, state: {} });
  const s = boot.TA.store.migrate(boot.TA.store.defaults());
  boot.TA.vocab.add(s, { id: 'w-agenda', word: 'agenda', meaning: 'chương trình', date: '2026-12-10' });
  boot.TA.vocab.add(s, { id: 'w-vendor', word: 'vendor', meaning: 'nhà cung cấp', date: '2026-12-10' });
  boot.dispose();
  return newServer(JSON.parse(JSON.stringify(s)));
}
const edit = (tab, id, patch) => tab.TA.store.update((s) => { tab.TA.vocab.update(s, id, patch); });
const word = (server, id) => server.state.vocab.find((v) => v.id === id);

test('giao-dien-chung-1: hai cửa sổ cùng sửa lúc máy chủ tắt, cùng đóng: lần mở sau gửi đủ cả hai phần sửa', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'lịch họp' });
    edit(B, 'w-vendor', { meaning: 'bên bán' });
    await sleep(420);
    A.window.dispatch('pagehide'); B.window.dispatch('pagehide');
    assert.equal(boxKeys(storage).length, 2, 'mỗi cửa sổ một hộp thư đi');
  } finally { A.dispose(); B.dispose(); }
  server.offline = false;
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    assert.equal(word(server, 'w-agenda').meaning, 'lịch họp');
    assert.equal(word(server, 'w-vendor').meaning, 'bên bán');
    assert.deepEqual(boxKeys(storage), [], 'gửi xong thì dọn cả hai hộp');
    assert.deepEqual(C.toasts, [], 'không có gì bị bỏ nên không báo');
  } finally { C.dispose(); }
});

test('giao-dien-chung-1: một cửa sổ gửi được rồi dọn hộp của mình thì không xoá hộp của cửa sổ đã đóng', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'lịch họp' });
    edit(B, 'w-vendor', { meaning: 'bên bán' });
    await sleep(420);
    A.window.dispatch('pagehide');   // A đóng; B còn mở
    await sleep(30);
    server.offline = false;
    B.window.dispatch('online');
    await sleep(60);
    assert.equal(word(server, 'w-vendor').meaning, 'bên bán');
    assert.equal(boxKeys(storage).length, 1, 'hộp của A còn nguyên');
  } finally { A.dispose(); B.dispose(); }
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    assert.equal(word(server, 'w-agenda').meaning, 'lịch họp', 'phần sửa của cửa sổ đã đóng không mất');
    assert.equal(word(server, 'w-vendor').meaning, 'bên bán');
  } finally { C.dispose(); }
});

test('giao-dien-chung-1: cùng một từ, hai ô khác nhau: gộp cả hai, không báo', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'lịch họp' });
    await sleep(5);
    edit(B, 'w-agenda', { note: 'hay gặp ở Part 7' });
    await sleep(420);
    A.window.dispatch('pagehide'); B.window.dispatch('pagehide');
    await sleep(30);
  } finally { A.dispose(); B.dispose(); }
  server.offline = false;
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    const w = word(server, 'w-agenda');
    assert.equal(w.meaning, 'lịch họp');
    assert.equal(w.note, 'hay gặp ở Part 7');
    assert.deepEqual(C.toasts, []);
  } finally { C.dispose(); }
});

test('giao-dien-chung-1: cùng một ô sửa ở hai cửa sổ: giữ bản sau, bản kia được cất và có báo', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'lịch họp' });
    await sleep(5);
    edit(B, 'w-agenda', { meaning: 'chương trình nghị sự' });
    await sleep(420);
    A.window.dispatch('pagehide'); B.window.dispatch('pagehide');
    await sleep(30);
  } finally { A.dispose(); B.dispose(); }
  server.offline = false;
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    await sleep(10);
    const kept0 = word(server, 'w-agenda').meaning;
    assert.ok(['lịch họp', 'chương trình nghị sự'].includes(kept0));
    assert.equal(C.toasts.length, 1);
    assert.match(C.toasts[0], /hai nơi/);
    assert.doesNotMatch(C.toasts[0], /outbox|nhip-toeic/);
    const kept = JSON.parse(storage.getItem('nhip-toeic:outbox-bo-qua') || 'null');
    const other = kept0 === 'lịch họp' ? 'chương trình nghị sự' : 'lịch họp';
    assert.ok(kept && JSON.stringify(kept).includes(other), 'phần sửa bị thay được cất lại');
  } finally { C.dispose(); }
});

test('giao-dien-chung-1: một cửa sổ sửa lúc tắt máy, nơi khác sửa ô khác của cùng từ trên máy chủ: gộp, không bỏ cả bản ghi', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage });
  try {
    await A.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'lịch họp' });
    await sleep(420);
    A.window.dispatch('pagehide');
    await sleep(30);
  } finally { A.dispose(); }
  server.offline = false;
  // nơi khác (cửa sổ khác, trợ lý AI) ghi ghi chú của cùng từ
  const w = word(server, 'w-agenda');
  server.apply([{ op: 'put', coll: 'vocab', id: 'w-agenda', value: { ...w, note: 'từ ở Part 7', updatedAt: '2099-01-01T00:00:00.000Z' } }]);
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    const got = word(server, 'w-agenda');
    assert.equal(got.meaning, 'lịch họp');
    assert.equal(got.note, 'từ ở Part 7');
    assert.deepEqual(C.toasts, []);
  } finally { C.dispose(); }
});

// ---------- giao-dien-chung-5: cài đặt sai kiểu trong tệp sao lưu không làm vỡ trang ----------
function loadStore() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, Proxy, WeakMap, localStorage: makeStorage(), document: { addEventListener() {}, querySelector: () => null } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js']) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const plain = (x) => JSON.parse(JSON.stringify(x));

test('giao-dien-chung-5: classDays, điểm, ngày thi, giờ học, mục tiêu tuần sai kiểu về mặc định; giá trị đúng giữ nguyên', () => {
  const TA = loadStore();
  const d = TA.store.defaults().settings;
  const bad = (patch) => plain(TA.store.migrate({ ...TA.store.defaults(), settings: { ...d, ...patch } }).settings);
  assert.deepEqual(bad({ classDays: null }).classDays, []);
  assert.deepEqual(bad({ classDays: 'T2' }).classDays, []);
  assert.deepEqual(bad({ classDays: [1, '3', 9, -1, 1.5, 'x', 1, 0] }).classDays, [1, 0], 'chỉ giữ số nguyên 0–6, bỏ trùng');
  assert.equal(bad({ targetScore: 'abc' }).targetScore, d.targetScore);
  assert.equal(bad({ targetScore: null }).targetScore, d.targetScore);
  assert.equal(bad({ targetScore: 5000 }).targetScore, d.targetScore);
  assert.equal(bad({ targetScore: 800 }).targetScore, 800);
  assert.equal(bad({ baselineScore: 'abc' }).baselineScore, null);
  assert.equal(bad({ baselineScore: 450 }).baselineScore, 450);
  assert.equal(bad({ examDate: 5 }).examDate, '');
  assert.equal(bad({ examDate: '2027-03-14' }).examDate, '2027-03-14');
  assert.equal(bad({ examDate: 'mai' }).examDate, '');
  assert.equal(bad({ name: null }).name, '');
  assert.equal(bad({ name: 'Linh' }).name, 'Linh');
  assert.equal(bad({ classTime: 7 }).classTime, d.classTime);
  assert.equal(bad({ classTime: '20:30' }).classTime, '20:30');
  assert.deepEqual(bad({ weeklyGoals: null }).weeklyGoals, plain(d.weeklyGoals));
  assert.deepEqual(bad({ weeklyGoals: { reviews: 'x', newWords: -3, exercises: 5 } }).weeklyGoals, { ...plain(d.weeklyGoals), exercises: 5 });
  assert.equal(bad({ dailyNewLimit: 'x' }).dailyNewLimit, d.dailyNewLimit);
  assert.equal(bad({ dailyReviewLimit: null }).dailyReviewLimit, d.dailyReviewLimit);
  assert.equal(bad({ dailyNewLimit: 20 }).dailyNewLimit, 20);
});

// ---------- giao-dien-chung-6: nhập sao lưu lúc máy chủ tắt ----------
const BACKUP_FILES = ['js/domain/backup.js'];
test('giao-dien-chung-6: nhập sao lưu lúc máy chủ tắt: một lời tiếng Việt, không hứa tự gửi, không để nhãn "Lỗi lưu"', async () => {
  const server = seedServer();
  const tab = loadTab(server, { extra: BACKUP_FILES });
  try {
    await tab.TA.store.init();
    const json = { app: 'nhip-toeic', schema: tab.TA.store.SCHEMA, data: JSON.parse(JSON.stringify(server.state)) };
    server.offline = true;
    let err = null;
    await tab.TA.backup.restore({ json }).catch((e) => { err = e; });
    assert.ok(err, 'nhập thất bại thì báo lỗi');
    const say = err.userMessage || err.message;
    assert.match(say, /^Chưa nhập được vì Nhịp đang tắt/);
    assert.match(say, /dữ liệu hiện tại còn nguyên/);
    assert.doesNotMatch(say, /Failed to fetch|tự gửi|kết nối lại/);
    assert.ok(!tab.saves.some((p) => p.state === 'error'), 'không bật nhãn lỗi lưu (app.js sẽ hiện thêm một thông báo thứ hai)');
    assert.notEqual(tab.TA.store.saveState, 'error');
  } finally { tab.dispose(); }
});

// ---------- giao-dien-chung-7: xuất sao lưu lấy đủ nhật ôn từ máy chủ ----------
test('giao-dien-chung-7: ở chế độ máy chủ, tệp sao lưu có đủ lượt ôn dù trang chỉ nhận 5000 lượt gần nhất', async () => {
  const server = seedServer();
  const full = JSON.parse(JSON.stringify(server.state));
  full.reviewLog = Array.from({ length: 5602 }, (_, i) => ({ t: 1000 + i, id: 'w-agenda', g: 3 }));
  server.exportBody = { app: 'nhip-toeic', schema: full.version, data: full };
  server.state.reviewLog = full.reviewLog.slice(-5000);
  const tab = loadTab(server, { extra: BACKUP_FILES });
  try {
    await tab.TA.store.init();
    assert.equal(tab.TA.store.get().reviewLog.length, 5000, 'trang chỉ có 5000 lượt');
    const built = await tab.TA.backup.buildPayload();
    assert.equal(built.payload.data.reviewLog.length, 5602, 'tệp xuất có đủ 5602 lượt');
    assert.equal(built.payload.app, 'nhip-toeic');
    // lúc máy chủ không trả lời: vẫn xuất được từ dữ liệu trong trang (không báo lỗi, không mất bản ghi vừa sửa)
    server.offline = true;
    const fallback = await tab.TA.backup.buildPayload();
    assert.equal(fallback.payload.data.reviewLog.length, 5000);
  } finally { tab.dispose(); }
});

// ---------- giao-dien-chung-8: hộp Khôi phục kể cả ghi chép ----------
test('giao-dien-chung-8: hộp Khôi phục nói cả số ghi chép', () => {
  const tab = loadTab(seedServer(), { extra: BACKUP_FILES });
  try {
    const m = tab.TA.backup.restoreMessage({ sessions: 2, vocab: 1, exercises: 20, dictations: 0, notes: 2, files: 0, filesSkipped: 0 });
    assert.match(m, /2 ghi chép/);
    const none = tab.TA.backup.restoreMessage({ sessions: 2, vocab: 1, exercises: 20, dictations: 0, notes: 0, files: 0, filesSkipped: 0 });
    assert.doesNotMatch(none, /ghi chép/);
  } finally { tab.dispose(); }
});

// ---------- Soát riêng phần lưu dữ liệu (26/12): xoá, thêm vào đầu danh sách, hộp bị cửa sổ khác lấy đi, bộ nhớ trình duyệt đầy ----------
const SKIPPED = 'nhip-toeic:outbox-bo-qua';
const skipped = (st) => JSON.parse(st.getItem(SKIPPED) || 'null');

for (const order of ['A đóng trước', 'B đóng trước']) test(`hai cửa sổ mất kết nối: xoá một từ (splice) rồi sửa từ đứng sau thì phần sửa đó vẫn được lưu (${order})`, async () => {
  const server = seedServer();
  server.state.vocab.push({ ...word(server, 'w-vendor'), id: 'w-ledger', word: 'ledger', meaning: 'sổ cái' });
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-vendor', { meaning: 'bên bán' });
    // B xoá từ đầu danh sách: các từ sau bị dịch chỗ, rồi sửa từ cuối
    B.TA.store.update((s) => { s.vocab.splice(0, 1); });
    edit(B, 'w-ledger', { meaning: 'sổ kế toán' });
    await sleep(420);
    for (const t of order === 'A đóng trước' ? [A, B] : [B, A]) { t.window.dispatch('pagehide'); await sleep(30); }
  } finally { A.dispose(); B.dispose(); }
  server.offline = false;
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    assert.equal(word(server, 'w-ledger').meaning, 'sổ kế toán', 'phần sửa của B ở từ không ai khác đụng');
    assert.equal(word(server, 'w-vendor').meaning, 'bên bán', 'phần sửa của A không bị bản cũ của B đè');
  } finally { C.dispose(); }
});

test('hai cửa sổ mất kết nối: từ mới thêm vào ĐẦU danh sách không bị bỏ khi gộp', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-vendor', { meaning: 'bên bán' });
    B.TA.store.update((s) => { s.vocab.unshift({ ...JSON.parse(JSON.stringify(s.vocab[0])), id: 'w-moi', word: 'invoice', meaning: 'hoá đơn' }); });
    await sleep(420);
    A.window.dispatch('pagehide'); await sleep(30); B.window.dispatch('pagehide'); await sleep(30);
  } finally { A.dispose(); B.dispose(); }
  server.offline = false;
  const C = loadTab(server, { storage });
  try {
    await C.TA.store.init();
    assert.equal(word(server, 'w-moi')?.meaning, 'hoá đơn');
    assert.equal(word(server, 'w-vendor').meaning, 'bên bán');
    assert.equal(skipped(storage), null, 'không có gì phải cất lại');
  } finally { C.dispose(); }
});

/** A sửa lúc mất kết nối; B mở sau, gửi hộ hộp của A rồi sửa tiếp; A (vẫn mở) nối lại. */
async function takenBox(afterB) {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage });
  await A.TA.store.init();
  server.offline = true;
  edit(A, 'w-agenda', { meaning: 'A sửa' });
  await sleep(450);
  server.offline = false;
  const B = loadTab(server, { storage });
  await B.TA.store.init();
  assert.equal(word(server, 'w-agenda').meaning, 'A sửa', 'B gửi hộ hộp của A');
  await afterB({ server, storage, A, B });
  A.window.dispatch('online');
  await sleep(80);
  return { server, storage, A, B, dispose() { A.dispose(); B.dispose(); } };
}

test('cửa sổ cũ còn mở không gửi đè bản mới hơn sau khi cửa sổ khác đã gửi hộ hộp của nó', async () => {
  const r = await takenBox(async ({ server, B }) => {
    edit(B, 'w-agenda', { meaning: 'B sửa sau' });
    await sleep(420);
    assert.equal(word(server, 'w-agenda').meaning, 'B sửa sau');
  });
  try {
    assert.equal(word(r.server, 'w-agenda').meaning, 'B sửa sau');
    assert.equal(r.A.TA.store.get().vocab.find((v) => v.id === 'w-agenda').meaning, 'B sửa sau', 'cửa sổ A nạp lại bản mới');
    assert.deepEqual(boxKeys(r.storage), [], 'không còn hộp nào chờ');
  } finally { r.dispose(); }
});

test('cửa sổ cũ còn mở: phần sửa mới của nó, làm sau khi hộp bị lấy đi, vẫn được lưu và gộp theo ô', async () => {
  const r = await takenBox(async ({ A, B }) => {
    edit(B, 'w-agenda', { meaning: 'B sửa sau' });
    await sleep(420);
    A.TA.store.update((s) => { A.TA.vocab.update(s, 'w-agenda', { note: 'ghi chú của A' }); A.TA.vocab.update(s, 'w-vendor', { meaning: 'A: bên bán' }); });
  });
  try {
    await sleep(420);
    assert.equal(word(r.server, 'w-vendor').meaning, 'A: bên bán');
    assert.equal(word(r.server, 'w-agenda').note, 'ghi chú của A');
    assert.equal(word(r.server, 'w-agenda').meaning, 'B sửa sau');
  } finally { r.dispose(); }
});

test('hộp thư đi biến mất vì người học xoá dữ liệu trang (không phải cửa sổ khác gửi hộ): phần chờ gửi vẫn được lưu', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage });
  try {
    await A.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'A sửa' });
    await sleep(450);
    assert.equal(boxKeys(storage).length, 1);
    storage._map.clear();
    server.offline = false;
    A.window.dispatch('online');
    await sleep(80);
    assert.equal(word(server, 'w-agenda').meaning, 'A sửa');
  } finally { A.dispose(); }
});

test('phần không gửi được cất nối vào phần đã cất, không đè', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage }), C = loadTab(server, { storage });
  try {
    for (const t of [A, B, C]) await t.TA.store.init();
    server.offline = true;
    A.TA.store.update((s) => { s.vocab.splice(0, s.vocab.length); });
    edit(B, 'w-agenda', { note: 'B ghi chú' });
    edit(C, 'w-vendor', { note: 'C ghi chú' });
    await sleep(420);
    for (const t of [A, B, C]) { t.window.dispatch('pagehide'); await sleep(30); }
  } finally { for (const t of [A, B, C]) t.dispose(); }
  server.offline = false;
  const D = loadTab(server, { storage });
  try {
    await D.TA.store.init();
    const notes = skipped(storage).ops.filter((o) => o.op === 'put').map((o) => o.value.note);
    assert.ok(notes.includes('B ghi chú') && notes.includes('C ghi chú'), JSON.stringify(notes));
  } finally { D.dispose(); }
});

test('bộ nhớ trình duyệt gần đầy: hộp thư đi được ghi gọn (không kèm bản gốc) thay vì mất phần sửa', async () => {
  const server = seedServer();
  word(server, 'w-agenda').note = 'x'.repeat(4000);
  const storage = makeStorage();
  const cap = storage.setItem;
  storage.setItem = (k, v) => { if (String(k).startsWith('nhip-toeic:outbox') && String(v).length > 7000) throw new Error('QuotaExceededError'); cap(k, v); };
  const A = loadTab(server, { storage });
  try {
    await A.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'A sửa' });
    await sleep(420);
    A.window.dispatch('pagehide');
    await sleep(30);   // lượt lưu cuối (đang mất kết nối) phải hỏng xong trước khi máy chủ mở lại
  } finally { A.dispose(); }
  server.offline = false;
  const B = loadTab(server, { storage });
  try {
    await B.TA.store.init();
    assert.equal(word(server, 'w-agenda').meaning, 'A sửa');
  } finally { B.dispose(); }
});

test('2 tab đang mở: A mất mạng giữ OWN_BOX, B lưu rev mới, A nối lại 3-way merge không ghi đè B', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage }), B = loadTab(server, { storage });
  try {
    await A.TA.store.init(); await B.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'A sửa nghĩa' });
    await sleep(450);
    assert.equal(boxKeys(storage).length, 1, 'A giữ hộp thư đi riêng');

    server.offline = false;
    edit(B, 'w-agenda', { note: 'B ghi chú' });
    edit(B, 'w-vendor', { meaning: 'B sửa bên bán' });
    await sleep(420);
    const revAfterB = server.rev;
    assert.ok(revAfterB > 1);

    A.window.dispatch('online');
    await sleep(100);
    const agenda = word(server, 'w-agenda');
    assert.equal(agenda.meaning, 'A sửa nghĩa', 'giữ phần sửa của A');
    assert.equal(agenda.note, 'B ghi chú', '3-way merge giữ ghi chú của B');
    assert.equal(word(server, 'w-vendor').meaning, 'B sửa bên bán', 'không ghi đè bản ghi B vừa sửa');
    assert.deepEqual(boxKeys(storage), [], 'đã gửi và dọn hộp thư đi');
  } finally { A.dispose(); B.dispose(); }
});

test('lỗi mạng tạm trong replayOutbox() không mất bases: nối lại vẫn 3-way merge với phần sửa mới của B', async () => {
  const server = seedServer();
  const storage = makeStorage();
  const A = loadTab(server, { storage });
  try {
    await A.TA.store.init();
    server.offline = true;
    edit(A, 'w-agenda', { meaning: 'A sửa offline' });
    await sleep(420);
    A.window.dispatch('pagehide');
    await sleep(30);
  } finally { A.dispose(); }

  // C mở trang lúc vẫn mất mạng: replayOutbox() lỗi mạng, gom vào OWN_BOX của C (phải giữ lại bases!)
  const C = loadTab(server, { storage });
  try {
    await assert.rejects(() => C.TA.store.init());
    const keys = boxKeys(storage);
    assert.equal(keys.length, 1);
    const ownBox = JSON.parse(storage.getItem(keys[0]));
    assert.ok(ownBox.bases && ownBox.bases['vocab\u0001w-agenda'], 'OWN_BOX phải giữ bases sau khi replayOutbox lỗi');

    // Trong lúc C chưa nối lại, máy chủ có thay đổi mới ở ô khác của cùng từ
    server.offline = false;
    const cur = word(server, 'w-agenda');
    server.apply([{ op: 'put', coll: 'vocab', id: 'w-agenda', value: { ...cur, note: 'B sửa sau' } }]);

    C.window.dispatch('online');
    await sleep(100);
    const got = word(server, 'w-agenda');
    assert.equal(got.meaning, 'A sửa offline', 'phần sửa của hộp cũ vẫn được áp');
    assert.equal(got.note, 'B sửa sau', '3-way merge giữ ô khác do B sửa nhờ bases còn nguyên');
    assert.deepEqual(C.toasts, []);
  } finally { C.dispose(); }
});

test('remote.files.get và files.all tự reauth + retry 1 lần khi gặp 401; files.all trả [] khi lỗi', async () => {
  const server = seedServer();
  let cookieValid = false;
  let headCalls = 0;
  let fileFails = false;
  server.onFetch = async (u, opts, resp) => {
    if (u === '/' && opts.method === 'HEAD') {
      headCalls += 1;
      cookieValid = true;
      return resp(200, {});
    }
    if (u === '/api/files') {
      if (fileFails) return resp(500, { ok: false, error: 'lỗi' });
      if (!cookieValid) return resp(401, { ok: false, error: '401' });
      return resp(200, [{ id: 'f1', name: 'a.txt', type: 'text/plain', size: 3 }]);
    }
    if (u === '/api/files/f1') {
      if (!cookieValid) return resp(401, { ok: false, error: '401' });
      return {
        ok: true, status: 200,
        headers: { get: (k) => (k === 'Content-Disposition' ? "inline; filename*=UTF-8''a.txt" : null) },
        async blob() { return { type: 'text/plain', size: 3 }; },
      };
    }
    return null;
  };
  const tab = loadTab(server);
  try {
    const one = await tab.TA.storage.files.get('f1');
    assert.ok(one && one.id === 'f1' && one.name === 'a.txt', 'files.get tự reauth + retry sau 401');
    assert.equal(headCalls, 1);

    cookieValid = false;
    const all = await tab.TA.storage.files.all();
    assert.equal(all.length, 1);
    assert.equal(all[0].id, 'f1');
    assert.equal(headCalls, 2);

    fileFails = true;
    const empty = await tab.TA.storage.files.all();
    assert.deepEqual(plain(empty), [], 'files.all bắt lỗi trả []');
  } finally { tab.dispose(); }
});

test('tải dữ liệu lỗi HTTP 500: init() từ chối rõ và KHÔNG gọi /api/import (không xoá DB)', async () => {
  const server = seedServer();
  let importCalls = 0;
  server.onFetch = async (u, _opts, resp) => {
    if (u === '/api/state') return resp(500, { ok: false, error: 'lỗi DB' });
    if (u === '/api/import') { importCalls += 1; return resp(200, { ok: true, rev: 2 }); }
    return null;
  };
  const tab = loadTab(server);
  try {
    await assert.rejects(() => tab.TA.store.init(), (e) => e.status === 500 && /HTTP 500/.test(e.message));
    assert.equal(importCalls, 0, 'không được ghi đè DB khi tải /api/state thất bại');
    assert.equal(server.imported, undefined);
  } finally { tab.dispose(); }
});

test('/api/state trả 401: tự reauth() đúng 1 lần rồi tải thành công', async () => {
  const server = seedServer();
  let cookieValid = false;
  let headCalls = 0;
  let stateCalls = 0;
  server.onFetch = async (u, opts, resp) => {
    if (u === '/' && opts.method === 'HEAD') {
      headCalls += 1;
      cookieValid = true;
      return resp(200, {});
    }
    if (u === '/api/state') {
      stateCalls += 1;
      if (!cookieValid) return resp(401, { ok: false, error: '401' });
    }
    return null;
  };
  const tab = loadTab(server);
  try {
    await tab.TA.store.init();
    assert.equal(headCalls, 1);
    assert.equal(stateCalls, 2);
    assert.equal(tab.TA.store.get().vocab.length, 2);
  } finally { tab.dispose(); }
});

test('replayOutbox khi rev máy chủ đã tiến vẫn giữ setLog cho thẻ còn sống', async () => {
  const server = seedServer();
  const storage = makeStorage();
  // Máy chủ tiến rev lên 3 sau khi thẻ w-deleted đã bị xoá ở nơi khác
  server.apply([
    { op: 'put', coll: 'vocab', id: 'w-agenda', value: { ...word(server, 'w-agenda'), note: 'ghi chú mới' } },
    { op: 'put', coll: 'vocab', id: 'w-vendor', value: { ...word(server, 'w-vendor'), note: 'đã sửa' } },
  ]);
  const liveRow = { t: 1000, c: 'w-agenda', g: 3 };
  const deadRow = { t: 1001, c: 'w-deleted', g: 3 };
  storage.setItem('nhip-toeic:outbox:old', JSON.stringify({
    at: '2026-12-28T00:00:00.000Z', baseRev: 1, bases: {},
    ops: [{ op: 'setLog', coll: 'reviewLog', values: [liveRow, deadRow] }],
  }));
  const tab = loadTab(server, { storage });
  try {
    await tab.TA.store.init();
    const sent = server.applied.filter((o) => o.op === 'setLog' && o.coll === 'reviewLog');
    assert.equal(sent.length, 1);
    assert.deepEqual(plain(sent[0].values), [liveRow]);
    assert.deepEqual(plain(server.state.reviewLog), [liveRow]);
    assert.deepEqual(boxKeys(storage), []);
  } finally { tab.dispose(); }
});
