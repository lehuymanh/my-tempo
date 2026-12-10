/**
 * Persona vòng 2: sao lưu, khôi phục và tệp tĩnh (tools/server.mjs, tools/lib/stream.mjs, tools/lib/cloud-backup.mjs,
 * js/features/settings.js).
 *   W4-B7  client ngắt yêu cầu tệp tĩnh: FileHandle luôn được đóng (GC đóng hộ là Node ném ERR_INVALID_STATE, máy chủ chết).
 *   W4-B6  khôi phục hai lần trong ngày: bản tự lưu trước khi nhập không bị lần sau ghi đè.
 *   W4-B1  sao lưu tự động hỏng: GET /api/backup và Cài đặt nói ra; nhập dữ liệu nêu đúng nguyên nhân.
 *   W4-B3  lỗi sao lưu đồng bộ bằng tiếng Việt, không lộ EPERM và tên tệp tạm.
 *   W4-B4  .backup-sync.json tạm không đọc được: báo lỗi, không coi là "chưa cấu hình", không ghi đè cấu hình.
 *   W2-B3 / W4-B5  đường dẫn dán kèm dấu ngoặc kép (Explorer "Copy as path") được nhận.
 *   W2-S1 / W2-B1 / W2-B2 / W4-V2  hộp khôi phục và mục Dữ liệu nói rõ bản sao lưu có gì, thiếu gì.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import vm from 'node:vm';
import v8 from 'node:v8';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { sendFile } from '../lib/stream.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;
const cloud = sqliteOk ? await import('../lib/cloud-backup.mjs') : null;
const db = sqliteOk ? await import('../lib/db.mjs') : null;

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-sao-luu-'));
const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const STATE = (words) => ({ version: 4, meta: {}, settings: {}, sessions: [], vocab: words.map((w, i) => ({ id: `w${i}`, word: w, date: '2026-09-25' })), exercises: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });

async function startServer(opts = {}) {
  const dir = tmp();
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  fs.writeFileSync(path.join(root, 'assets', 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg">${'<g/>'.repeat(4000)}</svg>`);
  const probe = net.createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, ...opts });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, o = {}) => fetch(base + p, { ...o, headers: { Cookie: cookie, ...(o.headers || {}) } });
  const write = (p, body) => req(p, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
  return { dir, root, port, base, app, req, write, data: path.join(dir, 'du-lieu'), close: async () => { await app.close(); rm(dir); } };
}

/** Số thẻ từ trong một bản sao lưu SQLite. */
async function cardsIn(file) {
  const { DatabaseSync } = await import('node:sqlite');
  const d = new DatabaseSync(file, { readOnly: true });
  try { return d.prepare('SELECT COUNT(*) AS n FROM cards').get().n; } finally { d.close(); }
}

// ---------- W4-B7 ----------
test('W4-B7 sendFile: client đã ngắt trước khi luồng đọc chạy thì FileHandle vẫn được đóng', async () => {
  const realOpen = fs.promises.open;
  const handles = [];
  fs.promises.open = async (...a) => { const fh = await realOpen(...a); handles.push(fh); return fh; };
  try {
    const res = new Writable({ write(c, e, cb) { cb(); } });
    res.writeHead = () => res;
    res.destroy();
    const ok = await sendFile({ method: 'GET', headers: {} }, res, path.join(ROOT, 'index.html'));
    assert.equal(ok, true);
  } finally { fs.promises.open = realOpen; }
  assert.equal(handles.length, 1);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(handles[0].fd, -1, 'FileHandle đã đóng, không để GC đóng hộ');
});

test('W4-B7 máy chủ: hàng trăm yêu cầu tệp tĩnh bị ngắt ngang + GC không làm sập tiến trình', { skip }, async () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const crashes = [];
  const onCrash = (err) => { crashes.push(err); };
  process.on('uncaughtException', onCrash);
  const s = await startServer();
  try {
    const t0 = Date.now();
    const paths = ['/assets/favicon.svg', '/index.html'];
    let n = 0;
    while (Date.now() - t0 < 2500 && !crashes.length) {
      await Promise.all(Array.from({ length: 40 }, (_, i) => new Promise((r) => {
        const sock = net.connect(s.port, '127.0.0.1', () => {
          sock.write(`GET ${paths[i % 2]} HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\n\r\n`);
          setTimeout(() => { sock.destroy(); r(); }, i % 4);
        });
        sock.on('error', () => r());
      })));
      n += 40;
      gc();
      await new Promise((r) => setImmediate(r));
    }
    for (let i = 0; i < 3; i++) { gc(); await new Promise((r) => setTimeout(r, 20)); }
    assert.deepEqual(crashes.map((e) => e.code || e.message), [], `không lỗi FileHandle sau ${n} yêu cầu bị ngắt`);
    assert.equal((await s.req('/api/health')).status, 200, 'máy chủ vẫn trả lời');
  } finally {
    process.off('uncaughtException', onCrash);
    await s.close();
  }
});

// ---------- W4-B6 ----------
test('W4-B6 khôi phục hai lần trong ngày: bản tự lưu dữ liệu thật trước lần nhập đầu vẫn còn', { skip }, async () => {
  const s = await startServer();
  try {
    const mine = Array.from({ length: 28 }, (_, i) => `word${i}`);
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: STATE(mine) })).status, 200);
    let r = await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['a', 'b', 'c']) });
    assert.equal(r.status, 200);
    r = await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['x']) });
    assert.equal(r.status, 200);
    const bk = path.join(s.data, 'sao-luu');
    const counts = [];
    for (const f of fs.readdirSync(bk).filter((x) => x.endsWith('.db'))) counts.push(await cardsIn(path.join(bk, f)));
    assert.ok(counts.includes(28), `còn một bản giữ 28 từ của người học (các bản: ${counts.join(', ')})`);
    assert.ok(counts.includes(3), 'bản trước lần nhập thứ hai cũng còn');
  } finally { await s.close(); }
});

// ---------- W4-B1 ----------
test('W4-B1 sao lưu tự động hỏng: GET /api/backup báo lỗi bằng tiếng Việt; nhập dữ liệu không đổ cho ổ đầy', { skip }, async () => {
  const s = await startServer();
  try {
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['agenda']) })).status, 200);
    let st = await (await s.req('/api/backup')).json();
    assert.equal(st.ok, true);
    assert.equal(st.error, null);
    const bk = path.join(s.data, 'sao-luu');
    rm(bk);
    fs.writeFileSync(bk, 'không phải thư mục'); // không mở được tệp sao lưu (như đường dẫn quá dài, thư mục bị khoá)
    const run = await (await s.write('/api/backup', {})).json();
    assert.equal(run.ok, false);
    assert.match(run.error, /sao lưu/i);
    st = await (await s.req('/api/backup')).json();
    assert.ok(st.error && st.error.message, 'lỗi sao lưu được giữ lại để Cài đặt hiện');
    assert.doesNotMatch(st.error.message, /unable to open|SQLITE|EPERM/i, 'không lộ lỗi tiếng Anh thô');
    const r = await s.write('/api/import', { app: 'nhip-toeic', data: STATE(['budget']) });
    assert.equal(r.status, 500);
    const j = await r.json();
    assert.match(j.error, /chưa nhập/);
    assert.doesNotMatch(j.error, /còn chỗ trống/, 'nguyên nhân không phải ổ đầy');
  } finally { await s.close(); }
});

// ---------- W4-B3 ----------
test('W4-B3 sao lưu đồng bộ lỗi ghi đè (tệp bị giữ, chỉ đọc): lời tiếng Việt, không lộ EPERM hay tên tệp tạm', { skip }, async () => {
  const dir = tmp();
  const dataDir = path.join(dir, 'du-lieu');
  const sync = path.join(dir, 'Đồng bộ');
  fs.mkdirSync(sync, { recursive: true });
  const h = await db.openDb(path.join(dataDir, 'nhip.db'));
  try {
    db.importState(h, STATE(['agenda']));
    const day = '2026-12-10';
    fs.mkdirSync(path.join(sync, `nhip-${day}.db`)); // đích không ghi đè được (như tệp đang bị chương trình khác giữ)
    cloud.writeSyncConfig(dataDir, { dir: sync, autoDaily: false });
    const out = cloud.runCloudBackup({ h, dataDir, root: path.join(dir, 'app'), day, force: true, log: () => {} });
    assert.equal(out.ok, false);
    assert.doesNotMatch(out.error, /EPERM|EISDIR|EACCES|nhip-sync-tmp|rename/i);
    assert.match(out.error, /Không ghi được/);
    const cfg = cloud.readSyncConfig(dataDir);
    assert.equal(cfg.lastStatus, 'error');
    assert.equal(cfg.lastError, out.error);
  } finally {
    h.db.close();
    rm(dir);
  }
});

// ---------- W4-B4 ----------
test('W4-B4 .backup-sync.json không đọc được: báo lỗi (503), không trả cấu hình mặc định, lưu không ghi đè', { skip }, async () => {
  const s = await startServer();
  try {
    const cfgFile = path.join(s.data, cloud.CONFIG_NAME);
    // Chưa có tệp: mặc định sạch; JSON hỏng: mặc định sạch (như trước)
    assert.equal(cloud.readSyncConfig(s.data).dir, '');
    fs.writeFileSync(cfgFile, '{hỏng');
    assert.equal(cloud.readSyncConfig(s.data).dir, '');
    // Không đọc được (tệp bị giữ độc quyền): giả bằng một thư mục cùng tên
    fs.rmSync(cfgFile);
    fs.mkdirSync(cfgFile);
    assert.throws(() => cloud.readSyncConfig(s.data), /Không đọc được cấu hình sao lưu đồng bộ/);
    let r = await s.req('/api/backup-sync');
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /Không đọc được cấu hình/);
    r = await s.write('/api/backup-sync/run', { force: true });
    assert.equal(r.status, 503);
    assert.doesNotMatch((await r.json()).error, /Chưa cấu hình/);
    r = await s.write('/api/backup-sync', { dir: '', autoDaily: false });
    assert.equal(r.status, 503);
    assert.ok(fs.statSync(cfgFile).isDirectory(), 'không ghi gì đè lên cấu hình đang không đọc được');
  } finally { await s.close(); }
});

// ---------- W2-B3 / W4-B5 ----------
test('W2-B3 / W4-B5 đường dẫn dán kèm ngoặc kép (Explorer "Copy as path") được nhận như không có ngoặc', { skip }, () => {
  const dir = tmp();
  try {
    const target = path.join(dir, 'Nguyễn Văn Khoa', 'OneDrive', 'Nhịp');
    fs.mkdirSync(target, { recursive: true });
    const opts = { root: path.join(dir, 'app'), dataDir: path.join(dir, 'du-lieu') };
    const plain = cloud.validateSyncDir(target, opts);
    assert.equal(plain.ok, true);
    for (const v of [`"${target}"`, ` "${target}" `, `'${target}'`]) {
      const out = cloud.validateSyncDir(v, opts);
      assert.equal(out.ok, true, `${v}: ${out.error}`);
      assert.equal(out.dir, plain.dir);
    }
    assert.equal(cloud.validateSyncDir('""', opts).empty, true, 'chỉ có ngoặc = để trống');
    assert.equal(cloud.validateSyncDir(`"${target}`, opts).ok, false, 'ngoặc lẻ không bị cắt');
  } finally { rm(dir); }
});

// ---------- Giao diện: Cài đặt → Dữ liệu ----------
function loadSettings({ server = false, fetchImpl = null, localFiles = [] } = {}) {
  const files = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
    'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js',
    'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
    'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/backup.js', 'js/features/shared/views.js', 'js/features/shared/forms.js',
    'js/features/settings.js'];
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'http:' },
    atob: (s) => Buffer.from(s, 'base64').toString('latin1'), Blob: class { constructor(p, o = {}) { this.size = 0; this.type = o.type || ''; } },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, activeElement: null },
    fetch: fetchImpl || (async () => ({ ok: false, json: async () => null })),
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  const T = window.TA;
  if (server) T.storage.mode = 'server';
  T.router = { focusKey: () => null, findByKey: () => null };
  T.util.readFileAsText = async (o) => JSON.stringify(o);
  T.storage.main = { name: 'test', key: 'test', load: async () => null, save: async () => {}, bytes: () => 0, async clear() {} };
  T.storage.files = { list: async () => localFiles, restore: async () => {}, get: async () => null };
  return T;
}

async function settingsEnv(opts = {}) {
  const T = loadSettings(opts);
  await T.store.init();
  if (opts.state) T.store.update(opts.state);
  const confirms = [];
  const toasts = [];
  T.ui = { confirm: async (o) => { confirms.push(o); return false; }, toast: (msg, o) => { toasts.push({ msg, ...o }); }, canSpeak: () => false };
  const els = {};
  const el = (sel) => (els[sel] ||= { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], isConnected: true, textContent: '', innerHTML: '', setAttribute() {}, weeks: { value: '' }, start: { value: '' } });
  let onImport = null;
  const root = {
    querySelector(sel) {
      if (sel === '[data-import]') return { addEventListener: (ev, fn) => { if (ev === 'change') onImport = fn; } };
      return el(sel);
    },
    querySelectorAll: () => [],
  };
  const page = T.registry.pages().find((p) => p.id === 'settings');
  page.mount(root, { on() {}, cleanup() {}, rerender() {}, navigate() {}, guard() {}, state: T.store.get() });
  return { T, page, confirms, toasts, els, importFile: (obj) => onImport({ target: { files: [obj], value: 'x' } }) };
}

const backupJson = (data, extra = {}) => ({ app: 'nhip-toeic', schema: 4, exportedAt: '2026-12-09T10:00:00Z', data: { ...STATE([]), ...data }, ...extra });

test('W2-S1 / W4-V2 hộp khôi phục: nêu dữ liệu hiện có sẽ bị thay, của ai, bản tự lưu, và bài Nói & Viết không nằm trong tệp', async () => {
  const env = await settingsEnv({
    server: true,
    state: (s) => { s.settings.name = 'Bà Tư'; s.vocab = Array.from({ length: 60 }, (_, i) => ({ id: `v${i}`, word: `w${i}`, date: '2026-12-01' })); },
  });
  await env.importFile(backupJson({ vocab: STATE(['a', 'b', 'c']).vocab, settings: { name: 'Cháu Bin' } }));
  assert.equal(env.confirms.length, 1);
  const msg = String(env.confirms[0].message);
  assert.match(msg, /3 từ/);
  assert.match(msg, /60 từ/, 'nêu số từ hiện có trên máy');
  assert.match(msg, /Cháu Bin/, 'nêu bản sao lưu của ai');
  assert.match(msg, /du-lieu\/sao-luu\//, 'chỉ chỗ bản tự lưu trước khi khôi phục');
  assert.match(msg, /Nói & Viết/, 'nói rõ bài Nói & Viết không nằm trong tệp');
  assert.match(msg, /du-lieu\//);
  assert.equal(msg, msg.normalize('NFC'));
});

test('W2-B2 hộp khôi phục: tệp đính kèm dữ liệu nhắc tới mà bản sao lưu không có (và máy này cũng không có) thì báo', async () => {
  const data = {
    dictations: [{ id: 'd1', title: 'Ghi âm', media: { kind: 'audio', fileId: 'file_a' }, segments: [{ start: 0, end: 1, text: 'Hi' }], createdAt: '2026-12-01T00:00:00Z' }],
    vocab: [{ id: 'v1', word: 'agenda', date: '2026-12-01', imageFile: 'file_b' }],
    sessions: [{ id: 's1', date: '2026-12-01', attachments: [{ id: 'file_c', name: 'bai.pdf' }] }],
  };
  // Máy mới, bản sao lưu không kèm tệp (sao lưu đồng bộ, hoặc xuất không tích "Kèm tệp")
  let env = await settingsEnv({ server: true });
  await env.importFile(backupJson(data));
  assert.match(String(env.confirms[0].message), /3 tệp đính kèm/);
  // Bản có kèm file_a, máy này đã có file_b: chỉ còn thiếu file_c
  env = await settingsEnv({ server: true, localFiles: [{ id: 'file_b', name: 'anh.png', size: 10 }] });
  await env.importFile(backupJson(data, { files: [{ id: 'file_a', name: 'a.wav', type: 'audio/wav', size: 4, data: 'AAAA' }] }));
  assert.match(String(env.confirms[0].message), /1 tệp đính kèm/);
  // Đủ cả: không nhắc
  env = await settingsEnv({ server: true, localFiles: [{ id: 'file_b' }, { id: 'file_c' }] });
  await env.importFile(backupJson(data, { files: [{ id: 'file_a', name: 'a.wav', type: 'audio/wav', size: 4, data: 'AAAA' }] }));
  assert.doesNotMatch(String(env.confirms[0].message), /tệp đính kèm/);
});

test('W2-S1 / W2-B1 / W2-B2 / W4-B1 mục Dữ liệu (máy chủ): nói rõ sao lưu không gồm bài Nói & Viết, bản ghi âm; báo khi tự sao lưu hỏng', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url) === '/api/backup') return { ok: true, json: async () => ({ ok: true, error: { message: 'Không mở được tệp sao lưu để ghi.' } }) };
    return { ok: false, json: async () => null };
  };
  const env = await settingsEnv({ server: true, fetchImpl, state: (s) => { s.vocab = [{ id: 'v1', word: 'agenda', date: '2026-12-01' }]; } });
  const out = String(env.page.render({ state: env.T.store.get(), query: {} }));
  assert.match(out, /không gồm bài Nói &amp; Viết|không gồm bài Nói & Viết/);
  assert.match(out, /bản ghi âm/);
  assert.match(out, /noi-viet-/, 'hộp sao lưu đồng bộ nói rõ tệp noi-viet-*.sqlite3 chỉ có gì');
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(calls.includes('/api/backup'), 'Cài đặt hỏi tình trạng sao lưu tự động');
  const info = env.els['[data-storage-info]'];
  assert.match(info.textContent, /Chưa sao lưu tự động được/);
  assert.match(info.textContent, /Không mở được tệp sao lưu/);
});
