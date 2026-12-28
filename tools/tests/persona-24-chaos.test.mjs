/** Bộ kiểm thử 24 kịch bản biên (mạng lỗi, bấm đúp, đa tab, mất điện, lùi ngày, dữ liệu lớn, bảo mật). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { ROOT, writeJSON } from '../lib/content.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const srv = sqliteOk ? await import('../server.mjs') : null;
const cloud = sqliteOk ? await import('../lib/cloud-backup.mjs') : null;

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tmp = (p = 'nhip-chaos-') => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

async function startServer(opts = {}) {
  const dir = tmp('nhip-p24-');
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const net = await import('node:net');
  const probe = net.createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => {
    const p = probe.address().port;
    probe.close(() => r(p));
  }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, ...opts });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, o = {}) => fetch(base + p, { ...o, headers: { Cookie: cookie, ...(o.headers || {}) } });
  const write = (p, body = {}, h = {}) => req(p, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...h },
  });
  return { dir, root, port, base, cookie, app, req, write, close: async () => { await app.close(); rm(dir); } };
}

function loadVm(files, { serverMeta = false, fetchImpl, lsInit = {}, XHR } = {}) {
  const ls = new Map(Object.entries(lsInit));
  const listeners = {};
  const doc = {
    visibilityState: 'visible',
    documentElement: { setAttribute() {}, getAttribute: () => null, removeAttribute() {} },
    querySelector: (sel) => (serverMeta && sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    addEventListener(ev, fn) { (listeners[`d:${ev}`] ||= []).push(fn); },
    removeEventListener() {},
    fire(ev) { for (const fn of [...(listeners[`d:${ev}`] || [])]) fn(); },
  };
  const win = {
    location: { protocol: serverMeta ? 'http:' : 'file:', hash: '#/', origin: 'http://127.0.0.1:5180' },
    document: doc,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    addEventListener(ev, fn) { (listeners[`w:${ev}`] ||= []).push(fn); },
    removeEventListener() {},
    fire(ev) { for (const fn of [...(listeners[`w:${ev}`] || [])]) fn(); },
    matchMedia: () => ({ matches: false }),
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: { get: () => '0' }, text: async () => '{"empty":true}', json: async () => ({ rev: 1 }) })),
    XMLHttpRequest: XHR,
    URL, URLSearchParams, Blob, FormData, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout: (fn, ms, ...a) => { const t = setTimeout(fn, ms, ...a); if (t && t.unref) t.unref(); return t; },
    clearTimeout,
    setInterval: (fn, ms, ...a) => { const t = setInterval(fn, ms, ...a); if (t && t.unref) t.unref(); return t; },
    clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  const ctx = vm.createContext(win);
  for (const rel of files) vm.runInContext(read(rel), ctx, { filename: rel });
  return { TA: win.TA, win, doc, ls };
}

// ---------- Mạng 3G / Offline / Outbox / 401 (P01–P04) ----------

test('P01 Persona đi tàu mất mạng: lưu thất bại cất vào outbox, có mạng lại thì gửi lại không mất dữ liệu', async () => {
  let online = false;
  const sent = [];
  const fetchImpl = async (url, opts = {}) => {
    if (url === '/api/health') {
      if (!online) throw new Error('network down');
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true, rev: 1, empty: false }) };
    }
    if (url === '/api/state') return { ok: true, status: 200, headers: { get: () => '1' }, text: async () => '{"empty":true}' };
    if (url === '/api/import') return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 1 }) };
    if (url === '/api/tx') {
      if (!online) throw new Error('network down');
      sent.push(JSON.parse(opts.body));
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 2 }) };
    }
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({}) };
  };
  const env = loadVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js'],
    { serverMeta: true, fetchImpl },
  );
  online = true;
  await env.TA.store.init();
  online = false;
  env.TA.store.update((s) => { s.vocab.push({ id: 'v-off', word: 'commute', meaning: 'đi làm', date: '2026-10-05' }); });
  await assert.rejects(() => env.TA.storage.main.save(env.TA.store.get()));
  // Hộp thư đi: mỗi cửa sổ một khoá (giao-dien-chung-1)
  const ownKey = `nhip-toeic:outbox:${env.TA.remote.client}`;
  assert.ok(env.ls.has(ownKey), 'thao tác khi mất mạng phải được cất vào outbox');
  const box = JSON.parse(env.ls.get(ownKey));
  assert.ok(Array.isArray(box.ops) && box.ops.length > 0);
  assert.equal(typeof box.baseRev, 'number', 'outbox phải lưu baseRev');

  online = true;
  await env.TA.storage.main.save(env.TA.store.get());
  assert.ok(sent.length >= 1, 'có mạng lại thì gửi được thao tác đã cất');
  assert.equal(env.ls.has(ownKey), false, 'gửi xong phải dọn outbox');
});

test('P02 Persona mở lại máy cũ sau 1 tuần: replayOutbox không gửi baseRev: 0 đè mù lên rev máy chủ mới hơn', async () => {
  const txBodies = [];
  const fetchImpl = async (url, opts = {}) => {
    if (url === '/api/state') {
      return {
        ok: true, status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'x-rev' ? '25' : '') },
        text: async () => JSON.stringify({ version: 4, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w-latest', word: 'latest' }], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] }),
      };
    }
    if (url === '/api/tx') {
      txBodies.push(JSON.parse(opts.body));
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 26 }) };
    }
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({}) };
  };
  const env = loadVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js'],
    {
      serverMeta: true, fetchImpl,
      lsInit: { 'nhip-toeic:outbox': JSON.stringify({ at: '2026-10-01T00:00:00.000Z', baseRev: 4, ops: [{ op: 'put', coll: 'vocab', id: 'w-stale', value: { id: 'w-stale', word: 'old' } }] }) },
    },
  );
  await env.TA.storage.main.load();
  assert.equal(txBodies.some((b) => b.baseRev === 0), false, 'không được gửi baseRev: 0 đè mù lên dữ liệu rev=25');
});

test('P03 Persona xoá dữ liệu khi outbox do tab khác để lại: dropOutbox xoá cả khi !stashed', async () => {
  const fetchImpl = async () => ({ ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: 1 }) });
  const env = loadVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js'],
    { serverMeta: true, fetchImpl, lsInit: { 'nhip-toeic:outbox': '{"ops":[{"op":"put"}]}' } },
  );
  await env.TA.storage.main.resetAll(env.TA.store.defaults());
  assert.equal(env.ls.has('nhip-toeic:outbox'), false, 'resetAll phải xoá sạch outbox kể cả khi tab này chưa từng stash');
});

test('P04 Persona mở 2 máy chủ Nhịp nối tiếp làm đổi cookie: 401 tự reauth single-flight và thành công', async () => {
  let heads = 0;
  let authed = false;
  const fetchImpl = async (url, opts = {}) => {
    if (url === '/' && opts.method === 'HEAD') {
      heads++;
      authed = true;
      return { ok: true, status: 200, headers: { get: () => '' } };
    }
    if (!authed) return { ok: false, status: 401, headers: { get: () => 'application/json' }, text: async () => '{"error":"unauthorized"}', json: async () => ({ error: 'unauthorized' }) };
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{"ok":true}', json: async () => ({ ok: true, rev: 2 }) };
  };
  const env = loadVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/sw.js'],
    { serverMeta: true, fetchImpl },
  );
  const [a, b] = await Promise.all([env.TA.sw.api.get('/sessions'), env.TA.sw.api.get('/exams')]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(heads, 1, 'hai yêu cầu 401 đồng thời chỉ xin cookie mới đúng 1 lần (single-flight)');
});

// ---------- Người lớn tuổi bấm đúp / Thao tác lặp nhanh (P05–P07) ----------

test('P05 Persona lớn tuổi bấm đúp nút ôn lỗi sai / làm bài: e.detail > 1 và ctx.guard bảo vệ', () => {
  const mk = read('js/features/mistakes.js');
  const qz = read('js/features/quiz.js');
  assert.match(mk, /e\.detail\s*>\s*1|detail\s*>\s*1/);
  assert.match(mk, /ctx\.guard/);
  assert.match(qz, /e\.detail\s*>\s*1|detail\s*>\s*1|busy|locked/i);
  assert.match(qz, /ctx\.guard/);
});

test('P06 Persona bấm đúp biểu tượng Nhịp TOEIC liên tiếp: launch.mjs có lockfile atomic', () => {
  const src = read('tools/launch.mjs');
  assert.match(src, /['"]wx['"]|O_EXCL/);
  assert.match(src, /lock/i);
});

test('P07 Persona spam nút liên tục: motion.pulse & motion.countUp huỷ timer/rAF cũ không giật chồng', () => {
  let rafCount = 0;
  let cancelled = 0;
  const env = loadVm(['js/core/namespace.js', 'js/core/motion.js'], { serverMeta: false });
  const win = env.win;
  win.requestAnimationFrame = () => ++rafCount;
  win.cancelAnimationFrame = () => { cancelled++; };
  env.TA.motion.apply('full');
  const el = { textContent: '', isConnected: true };
  env.TA.motion.countUp(el, 50, { duration: 200 });
  env.TA.motion.countUp(el, 100, { duration: 200 });
  assert.ok(cancelled >= 1, 'countUp gọi chồng phải gọi cancelAnimationFrame huỷ khung cũ');
});

// ---------- Đa tab / Tranh chấp / visibilitychange / 409 (P08–P10) ----------

test('P08 Persona mở 2 tab cùng lúc: server từ chối ghi sai bảng & /api/tx tăng rev tuần tự', { skip }, async () => {
  const s = await startServer();
  try {
    const init = { version: 4, meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] };
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: init })).status, 200);
    const r1 = await s.write('/api/tx', { client: 'tab-A', ops: [{ op: 'put', coll: 'vocab', id: 'wA', value: { id: 'wA', word: 'alpha', date: '2026-10-05' } }] });
    const r2 = await s.write('/api/tx', { client: 'tab-B', ops: [{ op: 'put', coll: 'vocab', id: 'wB', value: { id: 'wB', word: 'beta', date: '2026-10-05' } }] });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const j1 = await r1.json();
    const j2 = await r2.json();
    assert.ok(j2.rev > j1.rev, 'rev tăng đơn điệu giữa 2 tab');
    const st = await (await s.req('/api/state')).json();
    assert.equal(st.vocab.length, 2, 'cả 2 từ từ tab A và tab B đều được giữ');
    const bad = await s.write('/api/tx', { client: 'tab-B', ops: [{ op: 'put', coll: 'bang_la', id: 'x', value: { id: 'x' } }] });
    assert.ok(bad.status >= 400 && bad.status < 500, `server phải từ chối bảng lạ (nhận ${bad.status})`);
  } finally { await s.close(); }
});

test('P09 Persona ẩn/hiện tab liên tục (Alt+Tab nhanh): store.js bảo vệ race visibilitychange', () => {
  const src = read('js/core/store.js');
  assert.match(src, /visibilitychange/, 'store.js xử lý visibilitychange');
  assert.match(src, /pagehide/, 'store.js xử lý pagehide');
});

test('P10 Persona bấm Khởi động lại / Xoá dữ liệu lúc đang cài yt-dlp: server chặn HTTP 409', { skip }, async () => {
  const fakeEngine = { start() {}, stop: async () => {}, status: () => ({ state: 'ready' }), ready: () => true, probe: () => false, busy: async () => false, restart: async () => ({ state: 'starting' }), proxy: async () => {} };
  const fakeYt = { status: () => ({ running: true, state: 'running' }), start: () => ({ ok: true }), stop: () => {} };
  const s = await startServer({ engine: fakeEngine, youtubeSetup: fakeYt });
  try {
    assert.equal((await s.write('/api/sw-restart', {})).status, 409);
    assert.equal((await s.write('/api/reset', { client: 'c', data: { version: 4, meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] }, sw: true })).status, 409);
  } finally { await s.close(); }
});

// ---------- Mất điện / Tải lại trang / Backup nguyên tử (P11–P13) ----------

test('P11 Persona tải video 20MB bị mất cookie 401 giữa chừng: giữ saved session để tải tiếp sau F5', async () => {
  let deleted = false;
  class FakeXHR {
    constructor() { this.upload = {}; }
    open(m, u) { this.m = m; this.u = u; }
    setRequestHeader() {}
    getResponseHeader(k) { return this.h?.[k.toLowerCase()] || null; }
    send() {
      if (this.m === 'DELETE') deleted = true;
      if (this.m === 'POST') {
        this.status = 201;
        this.h = { location: '/api/upload/abcdef0123456789abcdef0123456789' };
        this.responseText = JSON.stringify({ id: 'abcdef0123456789abcdef0123456789', offset: 0 });
      } else {
        this.status = 401;
        this.responseText = '{"error":"unauthorized"}';
      }
      setTimeout(() => this.onload && this.onload(), 0);
    }
  }
  const env = loadVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js', 'js/core/upload.js'], { serverMeta: true, XHR: FakeXHR });
  env.TA.storage.mode = 'server';
  env.TA.remote = { reauth: async () => false };
  const file = { name: 'big.mp4', type: 'video/mp4', size: 20 * 1024 * 1024, lastModified: 1700000000001, slice: () => new Uint8Array(8) };
  await assert.rejects(() => env.TA.upload.send(file, { target: 'files' }));
  assert.equal(deleted, false, 'không xoá phiên trên máy chủ khi 401');
  assert.equal(JSON.parse(env.ls.get('nhip-toeic:uploads') || '[]').length, 1, 'giữ phiên trong localStorage');
});

test('P12 Persona mất điện / ổ đầy khi sao lưu SQLite: giữ nguyên bản sao lưu cũ, không sót tệp tạm', { skip }, async () => {
  const dir = tmp('nhip-p12-');
  const h = await db.openDb(path.join(dir, 'nhip.db'));
  try {
    db.importState(h, { version: 4, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w1', word: 'power', date: '2026-10-05' }], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });
    const dest = path.join(dir, 'bk', 'nhip-2026-10-05.db');
    db.backupTo(h, dest);
    const snap = fs.readFileSync(dest);
    h.db.close();
    assert.throws(() => db.backupTo(h, dest));
    assert.deepEqual(fs.readFileSync(dest), snap, 'bản sao lưu cũ phải còn nguyên vẹn');
    assert.deepEqual(fs.readdirSync(path.dirname(dest)), ['nhip-2026-10-05.db']);
  } finally {
    try { h.db.close(); } catch { /* đóng */ }
    rm(dir);
  }
});

test('P13 Persona rút điện khi đang ghi JSON: writeJSON ghi tệp tạm rồi đổi tên nguyên tử', () => {
  const dir = tmp('nhip-p13-');
  const calls = [];
  const origWrite = fs.writeFileSync;
  const origRename = fs.renameSync;
  fs.writeFileSync = function (f, ...a) { calls.push(['w', String(f)]); return origWrite.call(this, f, ...a); };
  fs.renameSync = function (a, b) { calls.push(['r', String(a), String(b)]); return origRename.call(this, a, b); };
  try {
    const file = path.join(dir, 'state.json');
    writeJSON(file, { ok: true, count: 42 });
    assert.ok(!calls.some((c) => c[0] === 'w' && c[1] === file), 'không ghi trực tiếp vào tệp đích');
    const mv = calls.find((c) => c[0] === 'r' && c[2] === file);
    assert.ok(mv && path.dirname(mv[1]) === dir, 'phải ghi tệp tạm cùng thư mục rồi đổi tên');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { ok: true, count: 42 });
    assert.deepEqual(fs.readdirSync(dir), ['state.json']);
  } finally {
    fs.writeFileSync = origWrite;
    fs.renameSync = origRename;
    rm(dir);
  }
});

// ---------- Bay sang Tây / Lùi ngày / Thang đo 0..1 (P14–P16) ----------

test('P14 Persona bay từ Việt Nam sang Mỹ (lùi ngày): exercises.recordMistakeDrill không cộng đúp thành vững', () => {
  const env = loadVm(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exercises.js']);
  const st = {
    exercises: [{
      id: 'e1', title: 'P5', date: '2026-10-05',
      questions: [{ id: 'q1', part: 5, options: ['A', 'B'], answer: 0 }],
      mistakes: [{ id: 'm1', qid: 'q1', fixed: false, drillCount: 1, drillStreak: 1, drillLastAt: '2026-10-06' }],
    }],
  };
  const r = env.TA.exercises.recordMistakeDrill(st, 'e1', 'm1', { correct: true, today: '2026-10-05' });
  assert.equal(r.sameDay, true);
  assert.equal(r.mastered, false);
});

test('P15 Persona bay sang Tây ôn lại thẻ quên: srs.answer(relearn) dùng srs.last >= today', () => {
  const env = loadVm([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js',
  ]);
  const st = env.TA.store.defaults();
  const c = env.TA.vocab.add(st, { word: 'timezone', meaning: 'múi giờ', date: '2026-10-05' });
  env.TA.srs.answer(st, c.id, 1, { today: '2026-10-06' });
  const prevS = c.srs.stability;
  assert.ok(Number.isFinite(prevS) && prevS > 0);
  env.TA.srs.answer(st, c.id, 3, { today: '2026-10-05', relearn: true });
  assert.notEqual(c.srs.stability, prevS, 'relearn khi lùi ngày vẫn gọi F.sameDay');
});

test('P16 Persona luyện chép chính tả đạt 91% (0.91): fourStrands cộng điểm Trôi chảy', () => {
  const env = loadVm([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
    'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
  ]);
  const st = env.TA.store.defaults();
  const today = '2026-10-05';
  st.dictations = [{ id: 'd1', title: 'D1', progress: { 0: { tries: 1, best: 0.91, lastAt: `${today}T08:00:00Z` } } }];
  const res = env.TA.stats.fourStrands(st, { days: 14, today });
  assert.ok(res.strands.find((x) => x.id === 'fluency').units > 0);
});

// ---------- Dữ liệu cực đoan: Emoji / 20k ký tự / 0-byte / XSS (P17–P20) ----------

test('P17 Persona dán emoji & ký tự ghép (surrogate pairs): lưu trữ và xử lý không gãy đôi mã', () => {
  const wrSrc = read('js/features/sw-writing-practice.js');
  assert.match(wrSrc, /Array\.from\s*\(/, 'sw-writing-practice.js dùng Array.from bảo vệ surrogate pair');
  const env = loadVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js']);
  const emoji = 'Học TOEIC 🚀👨‍👩‍👧‍👦🇻🇳 990!';
  const rendered = String(env.TA.h.html`<p>${emoji}</p>`);
  assert.ok(rendered.includes(emoji), 'emoji được giữ nguyên qua TA.h.html');
});

test('P18 Persona dán bài viết 20.000 ký tự: /api/tx lưu và /api/state trả về nguyên vẹn', { skip }, async () => {
  const s = await startServer();
  try {
    const init = { version: 4, meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] };
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: init })).status, 200);
    const bigText = 'TOEIC writing essay paragraph. '.repeat(667); // > 20,000 ký tự
    assert.ok(bigText.length >= 20000);
    const r = await s.write('/api/tx', {
      client: 'p18',
      ops: [{ op: 'put', coll: 'notes', id: 'n20k', value: { id: 'n20k', kind: 'journal', date: '2026-10-05', title: 'Bài 20k', body: bigText } }],
    });
    assert.equal(r.status, 200);
    const st = await (await s.req('/api/state')).json();
    const got = st.notes.find((n) => n.id === 'n20k');
    assert.ok(got && got.body.length === bigText.length, 'nội dung 20.000 ký tự phải còn nguyên vẹn sau khi lưu SQLite');
  } finally { await s.close(); }
});

test('P19 Persona chọn tệp 0-byte hoặc thư mục: features/upload.js chặn rõ ràng', () => {
  const src = read('js/features/upload.js');
  assert.match(src, /file\.size\s*===\s*0|size\s*<=\s*0|0\s*byte|rỗng/i, 'features/upload.js phải chặn tệp 0-byte');
});

test('P20 Persona kẻ tấn công chèn XSS: TA.h.html và TA.markdown.render thoát sạch script/onerror/javascript:', () => {
  const env = loadVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js']);
  const payloads = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '[bấm](javascript:alert(1))',
    '" onmouseover="alert(1)',
  ];
  for (const p of payloads) {
    const h = String(env.TA.h.html`<div title="${p}">${p}</div>`);
    assert.doesNotMatch(h, /<script|<img\s+src=x|href="javascript:|" onmouseover=/i, `TA.h.html phải escape: ${p}`);
    assert.doesNotMatch(h.replace(/="[^"]*"/g, '=""'), /<[^>]*\s+on\w+\s*=/i, `TA.h.html không được lọt thuộc tính sự kiện: ${p}`);
    const m = String(env.TA.markdown.render(p));
    assert.doesNotMatch(m, /<script|<img\s+src=x|href="javascript:/i, `TA.markdown.render phải vô hiệu hoá XSS: ${p}`);
    assert.doesNotMatch(m.replace(/="[^"]*"/g, '=""'), /<[^>]*\s+on\w+\s*=/i, `TA.markdown.render không được lọt thuộc tính sự kiện: ${p}`);
  }
});

// ---------- Bảo mật: Symlink / Host-Origin / X-Nhip / Path Traversal (P21–P24) ----------

test('P21 Chaos bảo mật: cloud-backup.mjs chặn symlink/junction thoát vào thư mục dữ liệu gốc', { skip }, () => {
  const dir = tmp('nhip-p21-');
  const root = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  const trap = path.join(dir, 'trap-link');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  let linked = false;
  try {
    fs.symlinkSync(root, trap, process.platform === 'win32' ? 'junction' : 'dir');
    linked = true;
  } catch { /* môi trường không cấp quyền symlink */ }
  try {
    if (linked) {
      const v = cloud.validateSyncDir(trap, { root, dataDir });
      assert.equal(v.ok, false, 'validateSyncDir phải chặn symlink/junction trỏ vào mã nguồn');
    } else {
      assert.match(read('tools/lib/cloud-backup.mjs'), /realpathSync\.native/);
    }
  } finally { rm(dir); }
});

test('P22 Chaos bảo mật: server.mjs chặn Host lạ (DNS rebinding) và Origin ngoài (CSRF)', { skip }, async () => {
  const s = await startServer();
  try {
    // Host giả mạo qua raw http.request
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/state', headers: { Host: 'evil.attacker.example', Cookie: s.cookie } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.ok([403, 421].includes(badHostStatus), `Host lạ phải bị chặn với 403/421 (nhận: ${badHostStatus})`);

    // Origin ngoài trên POST /api/tx
    const badOrigin = await s.write('/api/tx', { client: 'x', ops: [] }, { Origin: 'https://evil.example' });
    assert.equal(badOrigin.status, 403, 'Origin ngoài phải bị chặn với 403');
  } finally { await s.close(); }
});

test('P23 Chaos bảo mật: server.mjs chặn POST thiếu X-Nhip: 1 hoặc thiếu cookie nhip_token', { skip }, async () => {
  const s = await startServer();
  try {
    const noXNhip = await s.req('/api/tx', { method: 'POST', body: '{"client":"x","ops":[]}', headers: { 'Content-Type': 'application/json' } });
    assert.equal(noXNhip.status, 403, 'POST /api/tx thiếu X-Nhip: 1 phải trả 403');

    const noCookie = await fetch(`${s.base}/api/tx`, { method: 'POST', body: '{"client":"x","ops":[]}', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
    assert.equal(noCookie.status, 401, 'POST /api/tx thiếu cookie phải trả 401');
  } finally { await s.close(); }
});

test('P24 Chaos bảo mật: TA.sw.buildUrl chặn mọi đường dẫn traversal, double-encoding và URL tuyệt đối', () => {
  const env = loadVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js'], { serverMeta: true });
  const badPaths = [
    '../secret',
    '/%2e%2e/secret',
    '/%252e%252e/secret',
    '/sessions\n/evil',
    'http://evil.example/steal',
    '//evil.example/steal',
    '/a\\b',
  ];
  for (const p of badPaths) {
    assert.throws(() => env.TA.sw.buildUrl(p), (e) => e && e.name === 'TypeError', `buildUrl phải chặn: ${JSON.stringify(p)}`);
  }
  assert.equal(env.TA.sw.buildUrl('/sessions', { limit: 10 }), '/api/sw/sessions?limit=10');
});
