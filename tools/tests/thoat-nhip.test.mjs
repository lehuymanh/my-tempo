/**
 * Nút "Thoát Nhịp" (tools/lib/exit.mjs, POST /api/exit, js/features/thoat.js):
 * - Máy chủ: sao lưu xong rồi MỚI tắt; sao lưu trên máy hỏng thì không tắt (force: tắt); chỉ phần đồng bộ hỏng thì vẫn tắt;
 *   thiếu cookie, X-Nhip, Origin lạ bị từ chối; hai lần gọi cùng lúc chỉ một lượt; không có onShutdown thì 404 và không có thẻ meta.
 * - Giao diện: nút chỉ hiện khi máy chủ nhận lệnh tắt; câu hỏi theo tình huống (thi thật, ghi âm, soạn dở, bộ máy bận, cửa sổ khác).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import { CLOSE_WINDOWS_PS, closeAppWindows } from '../lib/exit.mjs';

const sqliteOk = await import('node:sqlite').then(() => true, () => false);
const srv = sqliteOk ? await import('../server.mjs') : null;
const needSqlite = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const freePort = () => new Promise((r) => { const p = http.createServer(); p.listen(0, '127.0.0.1', () => { const n = p.address().port; p.close(() => r(n)); }); });

/** Máy chủ thử có onShutdown giả; log giờ gọi của onShutdown và closeWindows để kiểm thứ tự. */
async function boot({ hook = true, graceMs = 0, delayMs = 30 } = {}) {
  const dir = tmp('nhip-thoat-');
  const root = path.join(dir, 'app');
  put(root, 'index.html', '<!doctype html><head><title>t</title></head><body></body>');
  put(root, 'data/content.js', 'window.TA_CONTENT = {};');
  const dataDir = path.join(dir, 'du-lieu');
  const port = await freePort();
  const events = [];
  const app = await srv.createServer({
    root, dataDir, port, log: () => {}, setupEnv: { env: {}, home: dir },
    onShutdown: hook ? () => { events.push({ ev: 'shutdown', backups: (() => { try { return fs.readdirSync(path.join(dataDir, 'sao-luu')).filter((f) => f.startsWith('nhip-luc-thoat')); } catch { return []; } })() }); } : null,
    exitOpts: { delayMs, graceMs, closeWindows: (title) => { events.push({ ev: 'close', title }); } },
  });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const call = (p, { method = 'GET', body, headers = {} } = {}) => fetch(`${base}${p}`, {
    method, headers: { Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const learn = () => call('/api/import', { method: 'POST', body: { app: 'nhip-toeic', data: { version: 1, sessions: [], vocab: [{ id: 'v1', word: 'thoat-nhip-thu', meaning: 'x' }], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, settings: {}, meta: {} } } });
  return { dir, root, dataDir, app, base, cookie, call, events, learn, close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } };
}

test('GET|POST /api/exit: cần cookie, X-Nhip, Origin của mình; máy chủ không có onShutdown thì 404 và trang không có thẻ nhip-exit', { skip: needSqlite }, async () => {
  const off = await boot({ hook: false });
  try {
    assert.equal((await off.call('/api/exit')).status, 404);
    assert.equal((await off.call('/api/exit', { method: 'POST', body: {} })).status, 404);
    assert.doesNotMatch(await (await fetch(`${off.base}/`)).text(), /nhip-exit/);
  } finally { await off.close(); }
  const on = await boot();
  try {
    assert.match(await (await fetch(`${on.base}/`)).text(), /<meta name="nhip-exit" content="1">/);
    assert.equal((await fetch(`${on.base}/api/exit`, { method: 'POST', headers: { 'X-Nhip': '1', 'Content-Type': 'application/json' }, body: '{}' })).status, 401, 'thiếu cookie');
    assert.equal((await fetch(`${on.base}/api/exit`, { method: 'POST', headers: { Cookie: on.cookie, 'Content-Type': 'application/json' }, body: '{}' })).status, 403, 'thiếu X-Nhip');
    assert.equal((await on.call('/api/exit', { method: 'POST', body: {}, headers: { Origin: 'http://evil.example' } })).status, 403, 'Origin lạ');
    await sleep(80);
    assert.equal(on.events.length, 0, 'bị từ chối thì không sao lưu, không tắt');
    const st = await (await on.call('/api/exit')).json();
    assert.deepEqual(st, { ok: true, busy: { engine: false, ai: false }, exiting: false });
  } finally { await on.close(); }
});

test('POST /api/exit: sao lưu CSDL Nhịp và Nói & Viết xong rồi MỚI tắt, đóng cửa sổ có tiêu đề riêng; bản sao lưu mở được và có dữ liệu', { skip: needSqlite }, async () => {
  const t = await boot();
  try {
    assert.equal((await t.learn()).status, 200);
    // CSDL Nói & Viết có sẵn (bộ máy ghi): sao lưu lúc thoát phải chép cả nó
    const { DatabaseSync } = await import('node:sqlite');
    fs.mkdirSync(path.join(t.dataDir, 'noi-viet'), { recursive: true });
    const sw = new DatabaseSync(path.join(t.dataDir, 'noi-viet', 'toeic.sqlite3'));
    sw.exec("CREATE TABLE bai (id INTEGER PRIMARY KEY, ten TEXT); INSERT INTO bai (ten) VALUES ('bai-noi-thu')");
    sw.close();
    const r = await t.call('/api/exit', { method: 'POST', body: {} });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.match(j.title, /^Nhịp đã tắt · [0-9a-f]{10}$/);
    assert.equal(j.cloud.state, 'none');
    assert.equal(j.files.length, 2);
    for (const f of j.files) assert.doesNotMatch(f.path, /^(\/|[A-Za-z]:)/, 'đường dẫn tương đối');
    assert.ok(j.files.every((f) => /^du-lieu\/sao-luu\//.test(f.path)), j.files.map((f) => f.path).join());
    await sleep(120);
    const order = t.events.map((e) => e.ev);
    assert.deepEqual(order, ['close', 'shutdown'], 'đóng cửa sổ rồi tắt, đúng một lần mỗi việc');
    assert.equal(t.events[0].title, j.title);
    assert.equal(t.events[1].backups.length, 1, 'lúc tắt, bản sao lưu đã nằm trên đĩa');
    const dir = path.join(t.dataDir, 'sao-luu');
    const main = fs.readdirSync(dir).find((f) => /^nhip-luc-thoat-.*\.db$/.test(f));
    const mdb = new DatabaseSync(path.join(dir, main), { readOnly: true });
    assert.match(JSON.stringify(mdb.prepare('SELECT * FROM cards').all()), /thoat-nhip-thu/);
    mdb.close();
    const swb = fs.readdirSync(dir).find((f) => /^noi-viet-luc-thoat-.*\.sqlite3$/.test(f));
    const sdb = new DatabaseSync(path.join(dir, swb), { readOnly: true });
    assert.equal(sdb.prepare('SELECT ten FROM bai').get().ten, 'bai-noi-thu');
    sdb.close();
    // Gọi lại sau khi đã tắt: cùng kết quả, không sao lưu thêm, không tắt lần hai
    const again = await (await t.call('/api/exit', { method: 'POST', body: {} })).json();
    assert.equal(again.title, j.title);
    await sleep(100);
    assert.equal(fs.readdirSync(dir).filter((f) => /luc-thoat/.test(f)).length, 2);
    assert.equal(t.events.filter((e) => e.ev === 'shutdown').length, 1);
  } finally { await t.close(); }
});

test('POST /api/exit: hai cửa sổ cùng bấm chỉ một lượt (một bản sao lưu, một lần tắt, cùng kết quả)', { skip: needSqlite }, async () => {
  const t = await boot();
  try {
    await t.learn();
    const [a, b] = await Promise.all([t.call('/api/exit', { method: 'POST', body: {} }), t.call('/api/exit', { method: 'POST', body: {} })]);
    const [ja, jb] = [await a.json(), await b.json()];
    assert.equal(ja.ok && jb.ok, true);
    assert.equal(ja.title, jb.title);
    await sleep(120);
    assert.equal(fs.readdirSync(path.join(t.dataDir, 'sao-luu')).filter((f) => /^nhip-luc-thoat/.test(f)).length, 1);
    assert.deepEqual(t.events.map((e) => e.ev), ['close', 'shutdown']);
  } finally { await t.close(); }
});

test('POST /api/exit: sao lưu trên máy hỏng (sao-luu là tệp thường) thì KHÔNG tắt, báo lý do; thử lại sau khi sửa thì tắt; force: vẫn tắt', { skip: needSqlite }, async () => {
  const t = await boot();
  try {
    await t.learn();
    const dir = path.join(t.dataDir, 'sao-luu');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.writeFileSync(dir, 'tệp thường chặn thư mục');
    const r = await t.call('/api/exit', { method: 'POST', body: {} });
    assert.equal(r.status, 500);
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.equal(j.failed[0].part, 'nhip');
    assert.match(j.error, /Nhịp chưa tắt/);
    await sleep(120);
    assert.deepEqual(t.events, [], 'hỏng: không đóng cửa sổ, không tắt');
    // Sửa rồi thử lại
    fs.rmSync(dir, { force: true });
    const ok = await t.call('/api/exit', { method: 'POST', body: {} });
    assert.equal(ok.status, 200);
    await sleep(120);
    assert.deepEqual(t.events.map((e) => e.ev), ['close', 'shutdown']);
  } finally { await t.close(); }
  const f = await boot();
  try {
    await f.learn();
    fs.rmSync(path.join(f.dataDir, 'sao-luu'), { recursive: true, force: true });
    fs.writeFileSync(path.join(f.dataDir, 'sao-luu'), 'x');
    const r = await f.call('/api/exit', { method: 'POST', body: { force: true } });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.skipped.length, 1, 'ghi lại phần chưa sao lưu được');
    await sleep(120);
    assert.deepEqual(f.events.map((e) => e.ev), ['close', 'shutdown']);
  } finally { await f.close(); }
});

test('POST /api/exit: thư mục đồng bộ đám mây: ghi được thì liệt kê; hỏng mà bản trên máy xong thì VẪN tắt và nói rõ', { skip: needSqlite }, async () => {
  const t = await boot();
  const cloud = tmp('nhip-dam-may-');
  try {
    await t.learn();
    fs.writeFileSync(path.join(t.dataDir, '.backup-sync.json'), JSON.stringify({ dir: cloud, autoDaily: false, keep: 14 }));
    const j = await (await t.call('/api/exit', { method: 'POST', body: {} })).json();
    assert.equal(j.ok, true);
    assert.equal(j.cloud.state, 'ok');
    assert.ok(j.cloud.files.some((f) => /^nhip-\d{4}-\d{2}-\d{2}\.db$/.test(f)), j.cloud.files.join());
    assert.ok(fs.readdirSync(cloud).some((f) => /^nhip-\d{4}-\d{2}-\d{2}\.db$/.test(f)));
    assert.doesNotMatch(JSON.stringify(j.cloud), new RegExp(cloud.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')), 'không lộ đường dẫn tuyệt đối');
    await sleep(100);
  } finally { await t.close(); fs.rmSync(cloud, { recursive: true, force: true }); }
  const bad = await boot();
  try {
    await bad.learn();
    fs.writeFileSync(path.join(bad.dataDir, '.backup-sync.json'), JSON.stringify({ dir: path.join(bad.dir, 'khong', 'ton', 'tai', '..', 'x'), autoDaily: false, keep: 14 }));
    const r = await bad.call('/api/exit', { method: 'POST', body: {} });
    assert.equal(r.status, 200, 'chỉ phần đám mây hỏng thì vẫn cho tắt');
    const j = await r.json();
    assert.equal(j.cloud.state, 'error');
    assert.ok(j.cloud.error);
    assert.equal(j.files.length, 1, 'bản trên máy đã xong');
    await sleep(100);
    assert.deepEqual(bad.events.map((e) => e.ev), ['close', 'shutdown']);
  } finally { await bad.close(); }
});

test('POST /api/exit: giữ 14 bản "lúc thoát" mỗi loại, không đụng bản hằng ngày', { skip: needSqlite }, async () => {
  const t = await boot();
  try {
    await t.learn();
    const dir = path.join(t.dataDir, 'sao-luu');
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 1; i <= 16; i++) fs.writeFileSync(path.join(dir, `nhip-luc-thoat-2020-01-${String(i).padStart(2, '0')}-080000.db`), 'cu');
    const daily = fs.readdirSync(dir).filter((f) => /^nhip-\d{4}-\d{2}-\d{2}\.db$/.test(f));
    assert.equal((await t.call('/api/exit', { method: 'POST', body: {} })).status, 200);
    const exits = fs.readdirSync(dir).filter((f) => /^nhip-luc-thoat/.test(f));
    assert.equal(exits.length, 14);
    assert.ok(!exits.includes('nhip-luc-thoat-2020-01-01-080000.db'), 'bản cũ nhất bị dọn');
    assert.deepEqual(fs.readdirSync(dir).filter((f) => /^nhip-\d{4}-\d{2}-\d{2}\.db$/.test(f)), daily);
    await sleep(100);
  } finally { await t.close(); }
});

test('Đóng cửa sổ (Windows): chỉ chạy trên Windows, PowerShell nhận tiêu đề qua biến môi trường, mã C# hợp C# 5, so khớp cả chuỗi', () => {
  const calls = [];
  const fake = (script, opts) => { calls.push({ script, opts }); return { unref() {}, on() {} }; };
  assert.equal(closeAppWindows('Nhịp đã tắt · ab', { platform: 'linux', start: fake }), false);
  assert.equal(calls.length, 0, 'ngoài Windows không chạy PowerShell');
  assert.equal(closeAppWindows('Nhịp đã tắt · ab', { platform: 'win32', start: fake }), true);
  assert.equal(calls[0].opts.env.NHIP_CLOSE_TITLE, 'Nhịp đã tắt · ab', 'tiêu đề đi qua biến môi trường, không ghép vào mã');
  assert.equal(calls[0].opts.detached, true, 'tách rời để sống sau khi máy chủ thoát');
  assert.equal(closeAppWindows('x', { platform: 'win32', start: () => { throw new Error('không có powershell'); } }), false, 'hỏng thì thôi');
  // C# của PowerShell 5.1 chỉ hiểu C# 5
  const cs = CLOSE_WINDOWS_PS.slice(CLOSE_WINDOWS_PS.indexOf("@'") + 2, CLOSE_WINDOWS_PS.indexOf("\n'@"));
  assert.doesNotMatch(cs, /\$"|\?\.|=>|nameof|out var|\bis\s+\w+\s+\w+\b/, 'không dùng cú pháp C# 6 trở lên');
  assert.match(cs, /String\.Equals\(sb\.ToString\(\), title, StringComparison\.Ordinal\)/, 'so khớp cả chuỗi, phân biệt hoa thường');
  assert.match(cs, /0x0010/, 'WM_CLOSE');
  assert.doesNotMatch(CLOSE_WINDOWS_PS, /Stop-Process|taskkill|Kill\(/i, 'chỉ gửi WM_CLOSE, không giết tiến trình');
});

// ---------- Giao diện (vm): nút chỉ hiện khi được, câu hỏi theo tình huống ----------
const UI_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
];
function loadUi({ settle = async () => {}, exitMeta = true, server = true, router = {}, swRecording = false, doc = {} } = {}) {
  const listeners = {};
  const overlays = [];
  const toasts = [];
  const settles = { n: 0 };
  const document = {
    querySelector: (sel) => (sel === 'meta[name="nhip-exit"]' ? (exitMeta ? {} : null) : sel === 'meta[name="nhip-server"]' ? (server ? {} : null) : null),
    querySelectorAll: () => [], addEventListener() {}, body: { children: [], appendChild() {} },
    createElement: () => { const el = { attrs: {}, className: '', innerHTML: '', removed: false, setAttribute(k, v) { this.attrs[k] = v; }, querySelector: () => null, remove() { this.removed = true; } }; overlays.push(el); return el; },
    ...doc,
  };
  const window = { addEventListener(e, f) { (listeners[e] ||= []).push(f); }, document };
  const ctx = vm.createContext({ window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Promise, Proxy, WeakMap, BroadcastChannel: undefined, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of UI_FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TA = window.TA;
  TA.remote = { enabled: server };
  TA.router = { isExamLocked: () => false, pendingGuard: () => null, ...router };
  TA.swRecorder = { recording: () => swRecording };
  TA.ui = { confirm: async () => false, toast: (m) => toasts.push(m) };
  TA.store = { settle: async () => { settles.n++; await settle(); }, get: () => ({}) };
  TA.remote.halt = () => {};
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/features/thoat.js'), 'utf8'), ctx, { filename: 'js/features/thoat.js' });
  TA.__ui = { overlays, listeners, toasts, settles };
  return TA;
}

test('Thoát Nhịp (giao diện): chỉ hiện khi máy chủ nhận lệnh tắt (không hiện ở file:// hay máy chủ phát triển)', () => {
  assert.equal(loadUi({ exitMeta: true, server: true }).exit.available(), true);
  assert.equal(loadUi({ exitMeta: false, server: true }).exit.available(), false, 'máy chủ không nhận lệnh tắt');
  assert.equal(loadUi({ exitMeta: true, server: false }).exit.available(), false, 'file://');
});

test('Thoát Nhịp (giao diện): lệnh Ctrl K, mục menu Khác và Cài đặt chỉ có khi được phép', () => {
  const on = loadUi();
  const cmd = on.registry.commands().find((c) => c.id === 'exit');
  assert.ok(cmd && /Thoát Nhịp/.test(cmd.label) && cmd.icon === 'power');
  assert.equal(cmd.hidden(), false);
  const off = loadUi({ exitMeta: false });
  assert.equal(off.registry.commands().find((c) => c.id === 'exit').hidden(), true, 'ẩn khỏi bảng lệnh khi không được');
});

test('Thoát Nhịp (giao diện): câu hỏi nói rõ thi thật, ghi âm, soạn dở, bộ máy bận, cửa sổ khác', () => {
  const T = loadUi().exit;
  const q = (o) => T.question(o);
  const plain = q({ reasons: [], busy: {}, others: [] });
  assert.equal(plain.title, 'Thoát Nhịp?');
  assert.match(plain.message, /sao lưu dữ liệu rồi mới tắt/i);
  assert.equal(plain.confirmLabel, 'Sao lưu và thoát');
  assert.equal(plain.cancelLabel, 'Ở lại');
  assert.doesNotMatch(plain.message, /thi thật|ghi âm|soạn dở|Nói & Viết|cửa sổ/i, 'không thêm cảnh báo thừa');
  assert.match(q({ reasons: ['exam'], busy: {}, others: [] }).message, /đang thi thật/i);
  assert.match(q({ reasons: ['recording'], busy: {}, others: [] }).message, /đang ghi âm/i);
  assert.match(q({ reasons: ['draft'], busy: {}, others: [] }).message, /soạn dở.*Ở lại để lưu/i);
  assert.match(q({ reasons: ['draft-saved'], busy: {}, others: [] }).message, /lưu nốt/i);
  assert.match(q({ reasons: ['typed'], busy: {}, others: [] }).message, /chép chính tả bạn đang gõ sẽ không được giữ/i);
  assert.match(q({ reasons: [], busy: { engine: true }, others: [] }).message, /Nói & Viết.*đang chạy/i);
  assert.match(q({ reasons: [], busy: { ai: true }, others: [] }).message, /AI.*đang chạy|đang soạn bài/i);
  const two = q({ reasons: [], busy: {}, others: [{ reasons: [] }] }).message;
  assert.match(two, /1 cửa sổ Nhịp khác/);
  assert.match(two, /lưu nốt/);
  assert.match(q({ reasons: [], busy: {}, others: [{ reasons: ['exam'] }, { reasons: [] }] }).message, /2 cửa sổ Nhịp khác.*đang thi thật/is);
});

test('Thoát Nhịp (giao diện): nhận biết bận theo router (thi thật, soạn dở) và bộ ghi âm', () => {
  assert.deepEqual([...loadUi().exit.localReasons()], []);
  assert.deepEqual([...loadUi({ router: { isExamLocked: () => true } }).exit.localReasons()], ['exam']);
  assert.deepEqual([...loadUi({ router: { pendingGuard: () => ({ title: 'x' }) } }).exit.localReasons()], ['draft']);
  assert.deepEqual([...loadUi({ router: { pendingGuard: () => ({ title: 'x', exitSaves: true }) } }).exit.localReasons()], ['draft-saved'], 'ghi chép: được lưu nốt khi thoát');
  assert.deepEqual([...loadUi({ swRecording: true }).exit.localReasons()], ['recording']);
});

// ---------- Cửa sổ quan sát (chỉ nhận SSE, không nằm trong BroadcastChannel) ----------
test('Thoát Nhịp (giao diện): cửa sổ quan sát nhận SSE "exiting" thì lưu nốt ngay (exit:flush và store.settle) trước khi máy chủ sao lưu', async () => {
  const TA = loadUi();
  let flushed = 0;
  TA.bus.on('exit:flush', () => { flushed++; });
  TA.bus.emit('server:exit', { phase: 'exiting' });
  await sleep(5);
  assert.equal(flushed, 1, 'ô đang gõ được lệnh lưu nốt');
  assert.equal(TA.__ui.settles.n, 1, 'gửi nốt tới máy chủ');
  TA.bus.emit('server:exit', { phase: 'exiting' });
  assert.equal(flushed, 1, 'lần "exiting" thứ hai khi đang chạy không lưu lại');
});

test('Thoát Nhịp (giao diện): "bye" chỉ bỏ chặn beforeunload khi đã lưu xong và không còn ô soạn dở', async () => {
  const blocks = (TA) => (TA.__ui.listeners.beforeunload || []).length;
  const ok = loadUi();
  ok.bus.emit('server:exit', { phase: 'bye', files: [] });
  await sleep(5);
  assert.equal(blocks(ok), 1, 'đã lưu xong, sạch: bỏ chặn');
  const unsaved = loadUi({ settle: async () => { throw new Error('chưa lưu'); } });
  unsaved.bus.emit('server:exit', { phase: 'bye', files: [] });
  await sleep(5);
  assert.equal(blocks(unsaved), 0, 'chưa lưu được: để trình duyệt cảnh báo');
  const draft = loadUi({ router: { pendingGuard: () => ({ title: 'x' }) } });
  draft.bus.emit('server:exit', { phase: 'bye', files: [] });
  await sleep(5);
  assert.equal(blocks(draft), 0, 'còn ô soạn dở: để trình duyệt cảnh báo');
});

test('Thoát Nhịp (giao diện): cửa sổ quan sát gặp "exiting" rồi "exit-failed" thì gỡ màn phủ, báo lỗi, không kẹt', async () => {
  const TA = loadUi();
  TA.bus.emit('server:exit', { phase: 'exiting' });
  await sleep(5);
  const screen = TA.__ui.overlays[0];
  assert.ok(screen && !screen.removed, 'đang hiện màn tiến trình');
  TA.bus.emit('server:exit', { phase: 'exit-failed', failed: [] });
  assert.equal(screen.removed, true, 'màn phủ đã gỡ');
  assert.equal(TA.__ui.toasts.length, 1, 'có lời báo thay cho màn kẹt');
  // Thoát lần sau (thử lại ở cửa sổ kia) vẫn vào được màn tiến trình
  TA.bus.emit('server:exit', { phase: 'exiting' });
  await sleep(5);
  assert.equal(TA.__ui.overlays.length, 2, 'không còn bị coi là đang chạy');
});

test('Thoát Nhịp (giao diện): "exit-failed" tới trước khi lưu nốt xong thì lưu nốt xong KHÔNG dựng lại màn phủ', async () => {
  const TA = loadUi({ settle: () => sleep(30) });
  TA.bus.emit('server:exit', { phase: 'exiting' });
  await sleep(5);
  TA.bus.emit('server:exit', { phase: 'exit-failed', failed: [] });
  await sleep(60);
  assert.ok(TA.__ui.overlays.every((o) => o.removed), 'không còn màn phủ nào treo');
});

test('Thoát Nhịp (giao diện): "bye" còn ô soạn dở (kể cả loại tự lưu khi thoát) thì giữ cảnh báo của trình duyệt', async () => {
  const draft = loadUi({ router: { pendingGuard: () => ({ exitSaves: true }) } });
  draft.bus.emit('server:exit', { phase: 'bye', files: [] });
  await sleep(5);
  assert.equal((draft.__ui.listeners.beforeunload || []).length, 0, 'lưu nốt không thành (hộp xung đột): chữ chưa lên máy chủ');
});

// ---------- Máy chủ: chờ lưu nốt, chốt sao lưu ----------
test('POST /api/exit: chờ graceMs sau "exiting" nên thay đổi gửi tới trong khoảng đó vẫn nằm trong bản sao lưu', { skip: needSqlite }, async () => {
  const t = await boot({ graceMs: 400 });
  try {
    await t.learn();
    const run = t.call('/api/exit', { method: 'POST', body: {} });
    await sleep(120);
    const late = { app: 'nhip-toeic', data: { version: 1, sessions: [], vocab: [{ id: 'v2', word: 'tu-den-tre', meaning: 'x' }], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, settings: {}, meta: {} } };
    assert.equal((await t.call('/api/import', { method: 'POST', body: late })).status, 200, 'chưa chốt: còn nhận ghi');
    const j = await (await run).json();
    assert.equal(j.ok, true);
    const { DatabaseSync } = await import('node:sqlite');
    const dir = path.join(t.dataDir, 'sao-luu');
    const main = fs.readdirSync(dir).find((f) => /^nhip-luc-thoat-.*\.db$/.test(f));
    const mdb = new DatabaseSync(path.join(dir, main), { readOnly: true });
    assert.match(JSON.stringify(mdb.prepare('SELECT * FROM cards').all()), /tu-den-tre/);
    mdb.close();
  } finally { await t.close(); }
});

test('POST /api/exit: sau khi chốt sao lưu và trước khi tắt, /api/health trả 503 {exiting} và /api/tx, /api/import bị từ chối', { skip: needSqlite }, async () => {
  const t = await boot({ delayMs: 600 });
  try {
    await t.learn();
    assert.equal((await t.call('/api/health')).status, 200);
    assert.equal((await t.call('/api/exit', { method: 'POST', body: {} })).status, 200);
    const h = await t.call('/api/health');
    assert.equal(h.status, 503);
    assert.equal((await h.json()).exiting, true);
    assert.equal((await t.call('/api/tx', { method: 'POST', body: { client: 'c', ops: [] } })).status, 503);
    assert.equal((await t.call('/api/import', { method: 'POST', body: {} })).status, 503);
    assert.equal((await t.call('/api/exit', { method: 'POST', body: {} })).status, 200, 'gọi lại /api/exit vẫn trả kết quả cũ');
  } finally { await t.close(); }
});

test('POST /api/exit: sao lưu hỏng (không tắt) thì máy chủ vẫn nhận ghi và /api/health vẫn 200', { skip: needSqlite }, async () => {
  const t = await boot();
  try {
    await t.learn();
    fs.rmSync(path.join(t.dataDir, 'sao-luu'), { recursive: true, force: true });
    fs.writeFileSync(path.join(t.dataDir, 'sao-luu'), 'x');
    assert.equal((await t.call('/api/exit', { method: 'POST', body: {} })).status, 500);
    assert.equal((await t.call('/api/health')).status, 200);
  } finally { await t.close(); }
});

test('POST /api/exit: ép đồng bộ đám mây (force) dù bản hằng ngày hôm nay đã có', { skip: needSqlite }, async () => {
  const t = await boot();
  const cloud = tmp('nhip-dam-may-');
  try {
    await t.learn();
    const day = new Date();
    const d = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    fs.writeFileSync(path.join(cloud, `nhip-${d}.db`), 'cu');
    fs.writeFileSync(path.join(cloud, `nhip-${d}.json`), 'cu');
    fs.writeFileSync(path.join(t.dataDir, '.backup-sync.json'), JSON.stringify({ dir: cloud, autoDaily: false, keep: 14 }));
    const j = await (await t.call('/api/exit', { method: 'POST', body: {} })).json();
    assert.equal(j.cloud.state, 'ok');
    assert.ok(j.cloud.files.length > 0, 'ghi lại dù đã có bản hôm nay');
    assert.notEqual(fs.readFileSync(path.join(cloud, `nhip-${d}.db`), 'utf8'), 'cu');
    await sleep(100);
  } finally { await t.close(); fs.rmSync(cloud, { recursive: true, force: true }); }
});
