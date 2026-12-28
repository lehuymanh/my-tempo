/** Kiểm thử ổn định máy chủ và công cụ: sao lưu an toàn, đóng êm, ghi nguyên tử, EPIPE chính tả, timeout proxy. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { PATHS, writeJSON, writeOut } from '../lib/content.mjs';
import { createSpellWorker } from '../lib/spell.mjs';
import { isWindows } from '../lib/win.mjs';
import { createEngine } from '../lib/engine.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const srv = sqliteOk ? await import('../server.mjs') : null;
const cloud = sqliteOk ? await import('../lib/cloud-backup.mjs') : null;

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-engine.mjs');
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-on-dinh-'));
const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const STATE = (words) => ({ version: 4, meta: {}, settings: {}, sessions: [], vocab: words.map((w, i) => ({ id: `w${i}`, word: w, date: '2026-09-25' })), exercises: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });

/** Máy chủ trên cổng ngẫu nhiên, dữ liệu và gốc trong thư mục tạm. */
async function startServer(opts = {}) {
  const dir = tmp();
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, ...opts });
  try {
    await new Promise((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(port, '127.0.0.1', resolve);
    });
  } catch (err) {
    await app.close().catch(() => {});
    rm(dir);
    throw err;
  }
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, o = {}) => fetch(base + p, { ...o, headers: { Cookie: cookie, ...(o.headers || {}) } });
  const write = (p, body) => req(p, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
  return { dir, root, port, base, cookie, app, req, write, close: async () => { await app.close(); rm(dir); } };
}

test('backupTo: VACUUM INTO lỗi thì bản sao lưu cũ còn nguyên, không sót tệp tạm', { skip }, async () => {
  const dir = tmp();
  const h = await db.openDb(path.join(dir, 'nhip.db'));
  try {
    db.importState(h, STATE(['agenda']));
    const dest = path.join(dir, 'sao-luu', 'nhip-2026-10-01.db');
    db.backupTo(h, dest);
    const good = fs.readFileSync(dest);
    db.importState(h, STATE(['agenda', 'invoice']));
    assert.equal(db.backupTo(h, dest), dest, 'chạy lại ghi đè được bản cùng ngày');
    assert.notDeepEqual(fs.readFileSync(dest), good, 'bản mới thay bản cũ');
    const now = fs.readFileSync(dest);
    h.db.close(); // CSDL không dùng được: VACUUM INTO ném lỗi (như ổ đầy)
    assert.throws(() => db.backupTo(h, dest));
    assert.ok(fs.existsSync(dest), 'bản sao lưu tốt của hôm nay không bị xoá');
    assert.deepEqual(fs.readFileSync(dest), now);
    assert.deepEqual(fs.readdirSync(path.dirname(dest)), ['nhip-2026-10-01.db'], 'không sót tệp tạm');
  } finally {
    try { h.db.close(); } catch { /* đã đóng */ }
    rm(dir);
  }
});

test('/api/import: không sao lưu được dữ liệu hiện có thì trả 500 và không nhập gì', { skip }, async () => {
  const s = await startServer();
  try {
    let r = await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['agenda']) });
    assert.equal(r.status, 200, 'CSDL trống: nhập không cần sao lưu');
    const before = await (await s.req('/api/state')).text();
    // Thư mục sao lưu thành một tệp: VACUUM INTO không ghi được (như ổ đầy, thư mục bị khoá)
    const bk = path.join(s.dir, 'du-lieu', 'sao-luu');
    rm(bk);
    fs.writeFileSync(bk, 'không phải thư mục');
    r = await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['budget', 'invoice']) });
    assert.equal(r.status, 500);
    const j = await r.json();
    assert.equal(j.ok, false);
    assert.match(j.error, /sao lưu/i);
    assert.match(j.error, /chưa nhập/i);
    assert.equal(await (await s.req('/api/state')).text(), before, 'dữ liệu cũ còn nguyên');
  } finally { await s.close(); }
});

test('Hộp thư: tệp tên _meta.json không đè lên tệp ghi chú của ngày', { skip }, async () => {
  const s = await startServer();
  try {
    const up = (name, body, note) => s.req(`/api/inbox?date=2026-10-01&name=${encodeURIComponent(name)}&note=${encodeURIComponent(note)}`, { method: 'POST', body, headers: { 'Content-Type': 'application/octet-stream', 'X-Nhip': '1' } });
    let r = await up('_meta.json', 'noi dung cua nguoi hoc', 'tệp lạ');
    assert.equal(r.status, 200);
    const out = await r.json();
    assert.equal(out.file, 'content/_inbox/2026-10-01/tep-_meta.json');
    r = await up('_META.JSON. ', 'x', 'chữ hoa, dấu chấm cuối (Windows coi là cùng tệp)');
    assert.equal(r.status, 200);
    assert.notEqual(path.basename((await r.json()).file).toLowerCase().replace(/[. ]+$/, ''), '_meta.json');
    const dir = path.join(s.root, 'content', '_inbox', '2026-10-01');
    assert.equal(fs.readFileSync(path.join(dir, 'tep-_meta.json'), 'utf8'), 'noi dung cua nguoi hoc', 'tệp người học còn nguyên');
    const meta = JSON.parse(fs.readFileSync(path.join(dir, '_meta.json'), 'utf8'));
    assert.equal(meta.files.length, 2);
    assert.equal(meta.files[0].name, 'tep-_meta.json');
    assert.equal(meta.files[0].note, 'tệp lạ');
  } finally { await s.close(); }
});

test('close(): kết nối còn đang gửi dở không giữ máy chủ mãi (closeAllConnections sau thời gian chờ)', { skip, timeout: 20000 }, async () => {
  const s = await startServer({ closeGraceMs: 200 });
  let r = null;
  let closed = false;
  try {
    // PUT nói 1000 byte nhưng chỉ gửi 10: yêu cầu còn đang chạy, server.close() một mình chờ tới requestTimeout (30 phút)
    r = http.request({ host: '127.0.0.1', port: s.port, method: 'PUT', path: '/api/files/treo', headers: { Cookie: s.cookie, 'X-Nhip': '1', 'Content-Type': 'application/pdf', 'Content-Length': '1000', 'X-File-Name': 'a.pdf' } });
    r.on('error', () => { /* máy chủ cắt kết nối: đúng ý */ });
    r.write(Buffer.alloc(10));
    await new Promise((res) => setTimeout(res, 200));
    const t0 = Date.now();
    await s.app.close();
    closed = true;
    assert.ok(Date.now() - t0 < 5000, `tắt trong ${Date.now() - t0} ms`);
  } finally {
    if (r) r.destroy();
    if (!closed) await s.app.close();
    rm(s.dir);
  }
});

test('createStopper: tắt một lần; tín hiệu lần hai khi đang tắt dở thì đóng CSDL rồi thoát ngay', { skip }, async () => {
  const exits = [], forced = [];
  let closes = 0;
  const st = srv.createStopper({ close: () => { closes++; return new Promise(() => {}); }, force: () => forced.push(1), exit: (c) => exits.push(c), log: () => {} });
  const p1 = st.signal();
  assert.equal(st.stop('lệnh tắt'), p1, 'gọi lại trả cùng lời hứa, không đóng hai lần');
  assert.equal(closes, 1);
  assert.deepEqual(exits, [], 'close() còn treo: chưa thoát');
  st.signal();
  assert.deepEqual(forced, [1], 'đóng CSDL trước khi thoát');
  assert.deepEqual(exits, [1]);
  // Tắt êm: close() xong thì thoát mã 0
  const ok = [];
  const st2 = srv.createStopper({ close: async () => {}, exit: (c) => ok.push(c), log: () => {} });
  await st2.stop();
  assert.deepEqual(ok, [0]);
});

test('Sao lưu đồng bộ: lần tự động lỗi thì 1 giờ sau mới tự thử lại; bấm tay (force) vẫn chạy ngay', { skip }, async () => {
  const dir = tmp();
  const projRoot = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  const syncDir = path.join(dir, 'dong-bo');
  fs.mkdirSync(projRoot, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const h = await db.openDb(path.join(dataDir, 'nhip.db'));
  const files = () => (fs.existsSync(syncDir) ? fs.readdirSync(syncDir).filter((f) => f.startsWith('nhip-')) : []);
  const failedAt = (ms) => cloud.writeSyncConfig(dataDir, { dir: syncDir, autoDaily: true, lastRunAt: new Date(Date.now() - ms).toISOString(), lastStatus: 'error', lastError: 'ổ đầy' });
  try {
    db.importState(h, STATE(['agenda']));
    failedAt(10 * 60 * 1000);
    let out = cloud.runCloudBackup({ h, dataDir, root: projRoot, force: false, log: () => {} });
    assert.equal(out.ok, false);
    assert.equal(out.skipped, true);
    assert.equal(out.backoff, true);
    assert.deepEqual(files(), [], 'không ghi gì trong lúc chờ');
    assert.equal(cloud.readSyncConfig(dataDir).lastError, 'ổ đầy', 'giữ nguyên trạng thái lỗi để trang hiện');

    out = cloud.runCloudBackup({ h, dataDir, root: projRoot, force: true, log: () => {} });
    assert.equal(out.ok, true, 'bấm tay không bị chặn');
    assert.ok(files().length >= 2);

    for (const f of files()) fs.rmSync(path.join(syncDir, f));
    failedAt(2 * 60 * 60 * 1000);
    out = cloud.runCloudBackup({ h, dataDir, root: projRoot, force: false, log: () => {} });
    assert.equal(out.ok, true, 'quá 1 giờ: tự động chạy lại');
    assert.ok(files().length >= 2);
  } finally {
    try { h.db.close(); } catch { /* đã đóng */ }
    rm(dir);
  }
});

test('writeJSON, writeOut: ghi qua tệp tạm cùng thư mục rồi đổi tên (trang, máy chủ không đọc phải tệp ghi dở)', () => {
  const dir = tmp();
  const calls = [];
  const { writeFileSync, renameSync } = fs;
  const oldOut = PATHS.out;
  fs.writeFileSync = function (f, ...a) { calls.push(['w', String(f)]); return writeFileSync.call(this, f, ...a); };
  fs.renameSync = function (a, b) { calls.push(['r', String(a), String(b)]); return renameSync.call(this, a, b); };
  try {
    const file = path.join(dir, 'session.json');
    const out = path.join(dir, 'data', 'content.js');
    PATHS.out = out;
    writeJSON(file, { id: 'a', n: 1 });
    writeOut({ version: 1, hash: 'x', sessions: [] });
    for (const dest of [file, out]) {
      assert.ok(!calls.some((c) => c[0] === 'w' && c[1] === dest), `không ghi thẳng vào ${path.basename(dest)}`);
      const mv = calls.find((c) => c[0] === 'r' && c[2] === dest);
      assert.ok(mv, `đổi tên vào ${path.basename(dest)}`);
      assert.equal(path.dirname(mv[1]), path.dirname(dest), 'tệp tạm cùng thư mục (đổi tên nguyên tử)');
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { id: 'a', n: 1 });
    assert.match(fs.readFileSync(out, 'utf8'), /^\/\* TỰ SINH[^\n]*\nwindow\.TA_CONTENT = \{/);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['data', 'session.json'], 'không sót tệp tạm');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'data')), ['content.js']);
  } finally {
    fs.writeFileSync = writeFileSync;
    fs.renameSync = renameSync;
    PATHS.out = oldOut;
    rm(dir);
  }
});

test('Chính tả: stdin của PowerShell lỗi EPIPE thì yêu cầu đang chờ nhận lỗi, máy chủ không sập', { skip: isWindows ? false : 'chỉ Windows có bộ kiểm tra chính tả', timeout: 10000 }, async () => {
  let spawned = 0;
  const fakeSpawn = () => {
    spawned++;
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    // Tiến trình đã chết: ghi vào ống thì lỗi EPIPE (sự kiện 'error' trên stdin)
    c.stdin = new Writable({ write(chunk, enc, cb) { cb(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })); } });
    c.kill = () => setImmediate(() => c.emit('exit', 1, null));
    setImmediate(() => c.stdout.write('{"ready":true}\n'));
    return c;
  };
  const w = createSpellWorker({ spawn: fakeSpawn });
  try {
    const r = await w.check(['recieve']);
    assert.equal(r.available, false);
    assert.match(r.error, /dừng|lỗi/);
    // Lần sau khởi động tiến trình mới
    await w.check(['warehose']);
    assert.equal(spawned, 2);
  } finally { w.stop(); }
});

test('Bộ máy Nói & Viết: yêu cầu chuyển tiếp mà bộ máy im lặng quá proxyIdleMs thì trả 504, không treo', { timeout: 30000 }, async () => {
  const eng = createEngine({ command: process.execPath, args: [FAKE], env: { FAKE_ENGINE_MODE: 'ok' }, proxyIdleMs: 300 });
  eng.start();
  const front = http.createServer((req, res) => { eng.proxy(req, res, new URL(req.url, 'http://x').pathname); });
  try {
    const end = Date.now() + 15000;
    while (!eng.ready()) { if (Date.now() > end) throw new Error('bộ máy giả không sẵn sàng'); await new Promise((r) => setTimeout(r, 50)); }
    await new Promise((r) => front.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${front.address().port}`;
    assert.equal((await fetch(`${base}/echo`)).status, 201, 'yêu cầu bình thường vẫn qua');
    const t0 = Date.now();
    const r = await fetch(`${base}/hang`, { signal: AbortSignal.timeout(10000) });
    assert.equal(r.status, 504);
    assert.match((await r.json()).error, /không trả lời/);
    assert.ok(Date.now() - t0 < 5000);
  } finally {
    if (front.listening) await new Promise((resolve) => front.close(resolve));
    await eng.stop();
  }
});
