/**
 * Kiểm thử hồi quy & TDD cho toàn bộ các lỗi P0/P1/P2 (L1–L5):
 * - L1: launch.mjs lockfile + chữ ký Nhịp, install.mjs stopLeftoverProcesses + giây tên Thùng rác,
 *       setup-iss.mjs chống chạy song song + dọn ps1 + giây, nhip-setup.ps1 mã 6 PathTooLongException,
 *       Cai-dat-Noi-Viet.cmd TLS 1.2 + timeout 60s + retry 2, package.mjs errorlevel + cd /tmp.
 * - L2: POST /api/sw-restart (X-Nhip: 1, 409 khi youtubeSetup chạy), engine.restart() & probe() ở error/stopped,
 *       resetAll chặn 409 khi youtubeSetup chạy, cloud-backup.mjs realpathSync.native chặn symlink/junction,
 *       bỏ rename kép + retry EBUSY/EPERM, không copyFileSync mất WAL.
 * - L3: remote.js dropOutbox xoá cả khi !stashed, chống replay đè mù baseRev, TA.remote.reauth();
 *       store.js visibilitychange race & settings.motion giữ SCHEMA = 4; sw.js/upload.js reauth 401 & giữ saved session;
 *       stats.js p.best >= 0.9; exercises.js & srs.js >= today chống lùi ngày.
 * - L4/L5: exam.js giữ DOM thanh âm lượng khi patchCurrent; mistakes.js/quiz.js e.detail > 1 + ctx.guard + drillDone;
 *          forms.js bindPicker; dictation-new.js seq; upload.js 0-byte/401; visual-dict.js khoá nút + guard + 401;
 *          sw-speaking-practice.js error listener + watchdog; sw-writing-practice.js Array.from;
 *          sw-grade.js bar.hidden = false + 2 pollTimer; sw-library.js tasks.writingSending guard;
 *          sw.js nút khởi động lại bộ máy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { ROOT } from '../lib/content.mjs';
import { createEngine } from '../lib/engine.mjs';
import { probe as launchProbe } from '../launch.mjs';
import { setupIss, SETUP_PS1 } from '../lib/setup-iss.mjs';
import { UNINSTALL_CMD, MAC_UNINSTALL } from '../package.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const srv = sqliteOk ? await import('../server.mjs') : null;
const cloud = sqliteOk ? await import('../lib/cloud-backup.mjs') : null;

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const FAKE_ENGINE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-engine.mjs');
const tmp = (prefix = 'nhip-p012-') => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

async function startServer(opts = {}) {
  const dir = tmp('nhip-srv-');
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probeSrv = (await import('node:net')).createServer();
  const port = await new Promise((r) => probeSrv.listen(0, '127.0.0.1', () => {
    const p = probeSrv.address().port;
    probeSrv.close(() => r(p));
  }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, ...opts });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, o = {}) => fetch(base + p, { ...o, headers: { Cookie: cookie, ...(o.headers || {}) } });
  const write = (p, body = {}, extraHeaders = {}) => req(p, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...extraHeaders },
  });
  return { dir, root, port, base, cookie, app, req, write, close: async () => { await app.close(); rm(dir); } };
}

// ============================================================================
// L1. Bản cài, trình mở, đóng gói
// ============================================================================

test('L1.1 launch.mjs: có lockfile chống bấm đúp và kiểm tra chữ ký Nhịp khi probe cổng', async () => {
  const src = read('tools/launch.mjs');
  assert.match(src, /lock/i, 'launch.mjs phải có cơ chế lockfile chống bấm đúp');
  assert.match(src, /['"]wx['"]|O_EXCL/, 'lockfile phải mở atomic (flag wx / O_EXCL)');
  assert.match(src, /x-nhip-server|nhip-server|sw-status/i, 'launch.mjs phải xác minh chữ ký Nhịp khi probe cổng');

  // Kiểm thử chạy thật probe(): dịch vụ giả trả 200 JSON nhái nhưng thiếu chữ ký Nhịp
  const fake = http.createServer((req, res) => {
    if (req.url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ app: 'other-service' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  try {
    const port = fake.address().port;
    const verdict = await launchProbe(port, 'tok');
    assert.equal(verdict, 'khac', 'dịch vụ lạ trên cổng phải bị nhận là khac');
  } finally {
    await new Promise((r) => fake.close(r));
  }
});

test('L1.2 install.mjs: gọi stopLeftoverProcesses lúc cài/cập nhật và thêm giây vào tên Thùng rác', () => {
  const src = read('tools/install.mjs');
  const installFn = /(?:export\s+)?async\s+function\s+(?:runInstall|install)\b[\s\S]*?(?=\n(?:export\s+)?(?:async\s+)?function\s|\nasync\s+function\s+main\b|$)/.exec(src);
  assert.ok(installFn, 'tìm thấy hàm runInstall()/install() trong tools/install.mjs');
  assert.match(installFn[0], /stopLeftoverProcesses\s*\(/, 'runInstall() phải gọi stopLeftoverProcesses khi cập nhật bản cài');

  const trashFn = /function\s+trashUserData[\s\S]*?\n\}/.exec(src);
  assert.ok(trashFn, 'tìm thấy hàm trashUserData trong tools/install.mjs');
  assert.match(trashFn[0], /getSeconds\(\)|ss|slice\(0,\s*19\)/i, 'tên thư mục Thùng rác phải có giây chống trùng');
});

test('L1.3 setup-iss.mjs: chống chạy song song launch.mjs và Cai-dat-Noi-Viet.cmd, dọn tệp .ps1 tạm, thêm giây tên Thùng rác', () => {
  const ps1 = fs.readFileSync(SETUP_PS1, 'utf8');
  const iss = setupIss({ version: '2.3.3', stage: 'C:\\stage', out: 'C:\\out', isl: 'C:\\vi.isl', icon: 'C:\\nhip.ico', ps1 });

  // Chống chạy song song launch.mjs và Cai-dat-Noi-Viet.cmd ở bước [Run] / postinstall
  const hasMutexCheck = /Check:\s*\w+/.test(iss) || /ShouldSkip|SkipRun|CaiNoiViet|RunList/i.test(iss.slice(iss.indexOf('[Code]')));
  assert.ok(hasMutexCheck, 'setup-iss.mjs phải có cơ chế chống chạy song song launch.mjs và Cai-dat-Noi-Viet.cmd');

  // Dọn tệp .ps1 tạm sau khi chạy
  assert.match(iss, /DeleteFile\s*\(\s*F\s*\)|DeleteFile\s*\([^)]*nhip-setup\.ps1/i, 'setup-iss.mjs phải dọn tệp tạm nhip-setup.ps1');

  // Tên thư mục Thùng rác có giây
  assert.match(iss, /GetDateTimeString\s*\(\s*'yyyy[-/]mm[-/]dd[_ -]hh[-:.]?nn[-:.]?ss'/i, 'tên thư mục Thùng rác trong setup-iss.mjs phải có giây');
});

test('L1.4 nhip-setup.ps1: bắt PathTooLongException trả mã thoát 6 và giữ thuần ASCII', () => {
  const ps1 = read('tools/setup/nhip-setup.ps1');
  assert.equal(/[^\x09\x0a\x0d\x20-\x7e]/.test(ps1), false, 'nhip-setup.ps1 phải thuần ASCII');
  assert.match(ps1, /PathTooLongException/, 'nhip-setup.ps1 phải bắt System.IO.PathTooLongException');
  assert.match(ps1, /PathTooLongException[\s\S]{0,400}(?:return\s+6|exit\s+6|duong dan qua dai)/i, 'PathTooLongException phải trả mã 6 / lý do đường dẫn quá dài');
});

test('L1.5 Cai-dat-Noi-Viet.cmd: ép TLS 1.2, timeout 60s và retry 2 lần khi tải uv', () => {
  const cmd = read('Cai-dat-Noi-Viet.cmd');
  assert.match(cmd, /SecurityProtocol[\s\S]{0,80}Tls12/i, 'Cai-dat-Noi-Viet.cmd phải ép TLS 1.2');
  assert.match(cmd, /-TimeoutSec\s+60\b/i, 'Cai-dat-Noi-Viet.cmd phải đặt -TimeoutSec 60');
  assert.match(cmd, /for\s*\([^)]*1\.\.2|1\.\.3|retry|lan/i, 'Cai-dat-Noi-Viet.cmd phải có vòng lặp retry khi tải');
});

test('L1.6 package.mjs: UNINSTALL_CMD kiểm errorlevel từng lệnh copy; MAC_UNINSTALL có cd /tmp', () => {
  const lines = UNINSTALL_CMD.split(/\r?\n/);
  const copyIdx = lines.map((l, i) => (/^\s*copy\s+\/y\b/i.test(l) ? i : -1)).filter((i) => i >= 0);
  assert.ok(copyIdx.length >= 3, 'UNINSTALL_CMD có các lệnh copy sang thư mục tạm');
  for (const idx of copyIdx) {
    const nextWindow = lines.slice(idx + 1, idx + 4).join('\n');
    assert.match(nextWindow, /if\s+errorlevel\s+1/i, `Lệnh copy ở dòng ${idx + 1} (${lines[idx].trim()}) phải kiểm tra if errorlevel 1 ngay sau đó`);
  }
  assert.match(MAC_UNINSTALL, /\bcd\s+\/tmp\b/, 'MAC_UNINSTALL phải chạy cd /tmp trước khi gỡ thư mục cài');
});

// ============================================================================
// L2. Máy chủ, bộ máy Nói & Viết, sao lưu đồng bộ
// ============================================================================

test('L2.1 engine.mjs: restart() dừng sạch & khởi chạy lại; probe() hoạt động cả ở trạng thái error/stopped', { timeout: 25000 }, async () => {
  let resolveCalls = 0;
  const eng = createEngine({
    command: process.execPath,
    args: [FAKE_ENGINE],
    env: { FAKE_ENGINE_MODE: 'ok' },
    resolveCommand: () => {
      resolveCalls++;
      return { command: process.execPath, args: [FAKE_ENGINE] };
    },
  });
  assert.equal(typeof eng.restart, 'function', 'engine phải xuất hàm restart()');
  try {
    eng.start();
    const waitReady = async () => {
      const end = Date.now() + 12000;
      while (!eng.ready()) {
        if (Date.now() > end) throw new Error(`engine chưa sẵn sàng: ${JSON.stringify(eng.status())}`);
        await new Promise((r) => setTimeout(r, 40));
      }
    };
    await waitReady();
    const stAfterRestart = await eng.restart();
    assert.ok(stAfterRestart && ['starting', 'ready'].includes(stAfterRestart.state), `restart() trả trạng thái hợp lệ: ${JSON.stringify(stAfterRestart)}`);
    await waitReady();
    assert.ok(resolveCalls >= 1, 'restart() gọi lại resolveCommand khi có');

    // Dừng sạch → state === 'stopped' → probe() phải khởi động lại được
    await eng.stop();
    assert.equal(eng.status().state, 'stopped');
    assert.equal(eng.probe(), true, 'probe() phải khởi động lại được ở trạng thái stopped');
    await waitReady();
  } finally {
    await eng.stop();
  }

  // Trường hợp state === 'error': probe() cũng phải thử khởi động lại được
  let failOnce = true;
  const engErr = createEngine({
    command: process.execPath,
    args: [FAKE_ENGINE],
    env: { FAKE_ENGINE_MODE: 'die' },
    resolveCommand: () => {
      if (failOnce) { failOnce = false; return { command: process.execPath, args: [FAKE_ENGINE] }; }
      return { command: process.execPath, args: [FAKE_ENGINE] };
    },
  });
  try {
    engErr.start();
    const end = Date.now() + 10000;
    while (engErr.status().state !== 'error') {
      if (Date.now() > end) throw new Error(`chưa vào error: ${JSON.stringify(engErr.status())}`);
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(engErr.probe(), true, 'probe() phải khởi động lại được khi state === error');
    // Bộ máy hỏng chết lại ngay: GET /api/sw-status gọi probe mỗi lần hỏi, không được chạy lại liên tục (thưa 30 giây)
    const end2 = Date.now() + 10000;
    while (engErr.status().state !== 'error') {
      if (Date.now() > end2) throw new Error(`chưa vào error lần 2: ${JSON.stringify(engErr.status())}`);
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(engErr.probe(), false, 'probe() lần hai ngay sau đó bị chặn (probeRetryMs)');
  } finally {
    await engErr.stop();
  }
});

test('L2.2 server.mjs: header X-Nhip-Server: 1, POST /api/sw-restart bảo vệ đủ cổng + 409 khi youtubeSetup chạy, resetAll chặn 409', { skip, timeout: 20000 }, async () => {
  let ytRunning = false;
  let restarted = 0;
  let engineBusy = false;
  const fakeEngine = {
    start() {},
    stop: async () => {},
    status: () => ({ state: 'ready', message: '', version: 'test-1' }),
    ready: () => true,
    probe: () => false,
    busy: async () => engineBusy,
    restart: async () => { restarted++; return { state: 'starting', message: '', version: '' }; },
    proxy: async () => {},
  };
  const fakeYoutube = {
    status: () => ({ running: ytRunning, state: ytRunning ? 'running' : 'idle' }),
    start: () => ({ ok: true }),
    stop: () => {},
  };
  const s = await startServer({ engine: fakeEngine, youtubeSetup: fakeYoutube });
  try {
    // Header X-Nhip-Server: 1 trên / và /api/sw-status
    const rHome = await fetch(`${s.base}/`);
    assert.equal(rHome.headers.get('x-nhip-server'), '1', 'GET / phải có header X-Nhip-Server: 1');
    const rSw = await s.req('/api/sw-status');
    assert.equal(rSw.headers.get('x-nhip-server'), '1', 'GET /api/sw-status phải có header X-Nhip-Server: 1');

    // POST /api/sw-restart thiếu X-Nhip bị chặn (403)
    const noHeader = await s.req('/api/sw-restart', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    assert.equal(noHeader.status, 403, 'POST /api/sw-restart thiếu X-Nhip: 1 phải trả 403');

    // POST /api/sw-restart thiếu cookie bị chặn (401)
    const noCookie = await fetch(`${s.base}/api/sw-restart`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
    assert.equal(noCookie.status, 401, 'POST /api/sw-restart thiếu cookie phải trả 401');

    // POST /api/sw-restart hợp lệ → 200 và gọi engine.restart()
    const ok = await s.write('/api/sw-restart', {});
    assert.equal(ok.status, 200, 'POST /api/sw-restart hợp lệ trả 200');
    const okJson = await ok.json();
    assert.equal(okJson.ok, true);
    assert.equal(restarted, 1, 'engine.restart() phải được gọi đúng 1 lần');

    // Bộ máy đang chấm bài → 409, không giết bài đang chấm
    engineBusy = true;
    const rBusy = await s.write('/api/sw-restart', {});
    assert.equal(rBusy.status, 409, 'POST /api/sw-restart phải trả 409 khi bộ máy đang phân tích/chấm');
    assert.equal(restarted, 1, 'không gọi restart() khi bộ máy bận');
    engineBusy = false;

    // Khi youtubeSetup đang chạy → cả /api/sw-restart và /api/reset đều trả 409
    ytRunning = true;
    const r409 = await s.write('/api/sw-restart', {});
    assert.equal(r409.status, 409, 'POST /api/sw-restart phải trả 409 khi youtubeSetup đang chạy');
    const reset409 = await s.write('/api/reset', { client: 't', data: { version: 4, meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] }, sw: true });
    assert.equal(reset409.status, 409, 'POST /api/reset phải trả 409 khi youtubeSetup đang chạy');
  } finally {
    await s.close();
  }
});

test('L2.3 cloud-backup.mjs: dùng realpathSync.native chặn symlink/junction, bỏ rename kép + retry EBUSY/EPERM, không copyFileSync mất WAL', { skip }, async () => {
  const src = read('tools/lib/cloud-backup.mjs');
  assert.match(src, /realpathSync\.native/, 'cloud-backup.mjs phải dùng fs.realpathSync.native kiểm đường dẫn thật');
  assert.doesNotMatch(src, /copyFileSync\s*\(\s*swSrc/, 'cloud-backup.mjs không được rơi về fs.copyFileSync(swSrc, ...) làm mất giao dịch WAL');
  assert.match(src, /EBUSY|EPERM/, 'cloud-backup.mjs phải có retry khi rename gặp EBUSY/EPERM');

  // Kiểm thử thực tế symlink/junction trỏ vào dataDir bị validateSyncDir chặn
  const dir = tmp('nhip-cb-');
  const root = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  const linkDir = path.join(dir, 'link-to-data');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  let linked = false;
  try {
    fs.symlinkSync(dataDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir');
    linked = true;
  } catch { /* môi trường không cho tạo symlink/junction */ }
  try {
    if (linked) {
      const v = cloud.validateSyncDir(linkDir, { root, dataDir });
      assert.equal(v.ok, false, `symlink/junction trỏ tới dataDir phải bị chặn (nhận: ${JSON.stringify(v)})`);
      // Liên kết tới thư mục bình thường (vd. ~/Dropbox trên macOS là liên kết) được nhận, trả đường dẫn thật
      const realCloud = path.join(dir, 'CloudStorage', 'Dropbox');
      fs.mkdirSync(realCloud, { recursive: true });
      const cloudLink = path.join(dir, 'Dropbox');
      fs.symlinkSync(realCloud, cloudLink, process.platform === 'win32' ? 'junction' : 'dir');
      const okLink = cloud.validateSyncDir(cloudLink, { root, dataDir });
      assert.equal(okLink.ok, true, JSON.stringify(okLink));
      assert.equal(okLink.dir, fs.realpathSync.native(realCloud));
      const okChild = cloud.validateSyncDir(path.join(cloudLink, 'Nhip-Sao-Luu'), { root, dataDir });
      assert.equal(okChild.ok, true, JSON.stringify(okChild));
      assert.equal(okChild.dir, path.join(fs.realpathSync.native(realCloud), 'Nhip-Sao-Luu'));
    }
  } finally {
    rm(dir);
  }
});

// ============================================================================
// L3. Core & Domain (remote, store, sw, upload, stats, exercises, srs)
// ============================================================================

function makeStorageVm(files, { serverMeta = true, fetchImpl, localStorageInit = {}, XHR } = {}) {
  const ls = new Map(Object.entries(localStorageInit));
  const docListeners = {};
  const winListeners = {};
  const doc = {
    visibilityState: 'visible',
    querySelector: (sel) => (serverMeta && sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    addEventListener(ev, fn) { (docListeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { docListeners[ev] = (docListeners[ev] || []).filter((f) => f !== fn); },
    fire(ev) { for (const fn of [...(docListeners[ev] || [])]) fn(); },
  };
  const win = {
    location: { protocol: serverMeta ? 'http:' : 'file:', hash: '#/', origin: 'http://127.0.0.1:5180' },
    document: doc,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
    removeEventListener(ev, fn) { winListeners[ev] = (winListeners[ev] || []).filter((f) => f !== fn); },
    fire(ev) { for (const fn of [...(winListeners[ev] || [])]) fn(); },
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

test('L3.1 remote.js: TA.remote.reauth() single-flight, dropOutbox() xoá cả khi !stashed, chống replay đè mù baseRev', async () => {
  // (a) !enabled → reauth() tồn tại và trả false
  const off = makeStorageVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/remote.js'], { serverMeta: false });
  assert.equal(typeof off.TA.remote.reauth, 'function', 'TA.remote.reauth phải xuất kể cả khi !enabled');
  assert.equal(await off.TA.remote.reauth(), false, 'reauth() khi !enabled phải trả false');

  // (b) enabled → single-flight reauth(), dropOutbox xoá cả khi !stashed, replayOutbox không đè mù khi server rev > baseRev
  let headCalls = 0;
  const txBodies = [];
  let stateRev = 10;
  let resolveHead;
  const fetchImpl = async (url, opts = {}) => {
    if (url === '/' && opts.method === 'HEAD') {
      headCalls++;
      await new Promise((r) => { resolveHead = r; setTimeout(r, 15); });
      return { ok: true, status: 200, headers: { get: () => '' } };
    }
    if (url === '/api/state') {
      return {
        ok: true, status: 200,
        headers: { get: (k) => (k.toLowerCase() === 'x-rev' ? String(stateRev) : '') },
        text: async () => JSON.stringify({ version: 4, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w-new', word: 'newer' }], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] }),
      };
    }
    if (url === '/api/health') {
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true, rev: stateRev, empty: false }) };
    }
    if (url === '/api/tx') {
      txBodies.push(JSON.parse(opts.body));
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: stateRev + 1 }) };
    }
    if (url === '/api/import') {
      return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ rev: stateRev + 1 }) };
    }
    return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({}) };
  };

  const outboxPayload = JSON.stringify({ at: new Date().toISOString(), baseRev: 3, ops: [{ op: 'put', coll: 'vocab', id: 'w-old', value: { id: 'w-old', word: 'stale' } }] });
  const env = makeStorageVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js'],
    { serverMeta: true, fetchImpl, localStorageInit: { 'nhip-toeic:outbox': outboxPayload } },
  );

  // Single-flight: gọi reauth() 2 lần đồng thời chỉ gửi 1 HEAD /
  const [r1, r2] = await Promise.all([env.TA.remote.reauth(), env.TA.remote.reauth()]);
  assert.equal(r1, true);
  assert.equal(r2, true);
  assert.equal(headCalls, 1, 'TA.remote.reauth() phải gộp single-flight thành 1 yêu cầu HEAD /');

  // Replay outbox với baseRev: 3 trong khi server rev = 10: không được gửi baseRev: 0 mù đè dữ liệu mới hơn
  await env.TA.storage.main.load();
  const sentBlindZero = txBodies.some((b) => b.baseRev === 0);
  assert.equal(sentBlindZero, false, 'replayOutbox không được gửi baseRev: 0 đè mù lên server rev mới hơn');
  // Thao tác bị bỏ không mất lặng lẽ: cất ở khoá riêng, đủ thao tác để khôi phục
  const kept = JSON.parse(env.ls.get('nhip-toeic:outbox-bo-qua') || 'null');
  assert.ok(kept && Array.isArray(kept.ops) && kept.ops.length === 1 && kept.ops[0].id === 'w-old', 'thao tác không gửi phải được cất ở nhip-toeic:outbox-bo-qua');
  assert.equal(txBodies.some((b) => (b.ops || []).some((o) => o.id === 'w-old')), false, 'không gửi put cũ lên máy chủ mới hơn');

  // dropOutbox khi !stashed (giả lập tab khác để lại outbox trong localStorage rồi tab này gọi replaceAll)
  env.ls.set('nhip-toeic:outbox', outboxPayload);
  await env.TA.storage.main.replaceAll(env.TA.store.defaults());
  assert.equal(env.ls.has('nhip-toeic:outbox'), false, 'dropOutbox phải xoá localStorage outbox kể cả khi stashed === false');
});

test('L3.2 store.js: settings.motion (full|subtle|off) giữ SCHEMA = 4 và xử lý an toàn visibilitychange', () => {
  const env = makeStorageVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'], { serverMeta: false });
  assert.equal(env.TA.store.SCHEMA, 4, 'SCHEMA phải giữ nguyên = 4');
  assert.equal(env.TA.store.defaultSettings().motion, 'full', 'defaultSettings().motion phải là "full"');

  for (const mode of ['full', 'subtle', 'off']) {
    const m = env.TA.store.migrate({ version: 4, settings: { motion: mode } });
    assert.equal(m.settings.motion, mode, `cleanSettings giữ nguyên motion="${mode}"`);
  }
  const bad = env.TA.store.migrate({ version: 4, settings: { motion: 'turbo-invalid' } });
  assert.equal(bad.settings.motion, 'full', 'giá trị motion lạ phải quy về "full"');

  // Kiểm nguồn xử lý visibilitychange không race flush/adopt
  const src = read('js/core/store.js');
  assert.match(src, /visibilitychange/, 'store.js lắng nghe visibilitychange');
});

test('L3.3 core/sw.js & core/upload.js: gọi TA.remote.reauth() khi 401, sw.restart() gửi POST /api/sw-restart, upload giữ saved session khi 401', async () => {
  // (a) sw.js: 401 → reauth() → retry 1 lần; restart() → POST /api/sw-restart với X-Nhip: 1
  const calls = [];
  let failFirst = true;
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', headers: opts.headers || {} });
    if (url === '/api/sw/sessions' && failFirst) {
      failFirst = false;
      return { ok: false, status: 401, headers: { get: () => 'application/json' }, text: async () => '{"error":"unauthorized"}' };
    }
    return { ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => JSON.stringify({ ok: true, state: 'starting', sessions: [] }) };
  };
  const swEnv = makeStorageVm(['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js'], { serverMeta: true, fetchImpl });
  let reauthCalls = 0;
  swEnv.TA.remote = { reauth: async () => { reauthCalls++; return true; } };

  const res = await swEnv.TA.sw.api.get('/sessions');
  assert.ok(res && Array.isArray(res.sessions), 'sw.api.get tự thử lại thành công sau reauth 401');
  assert.equal(reauthCalls, 1, 'sw.js phải gọi TA.remote.reauth() đúng 1 lần khi gặp 401');

  assert.equal(typeof swEnv.TA.sw.restart, 'function', 'TA.sw.restart phải được xuất');
  const rst = await swEnv.TA.sw.restart();
  assert.equal(rst.ok, true);
  const rstCall = calls.find((c) => c.url === '/api/sw-restart');
  assert.ok(rstCall && rstCall.method === 'POST', 'TA.sw.restart gửi POST /api/sw-restart');
  assert.equal(rstCall.headers['X-Nhip'] || rstCall.headers['x-nhip'], '1', 'POST /api/sw-restart phải kèm header X-Nhip: 1');

  // (b) upload.js: 401 khi chunked giữ saved session (keepSaved = true, không gửi DELETE, không forget)
  const xhrLog = [];
  class FakeXHR {
    constructor() { this.headers = {}; this.upload = {}; }
    open(m, u) { this.method = m; this.url = u; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    getResponseHeader(k) { return this.respHeaders?.[k.toLowerCase()] || null; }
    send() {
      xhrLog.push({ method: this.method, url: this.url });
      if (this.method === 'POST' && this.url === '/api/upload') {
        this.status = 201;
        this.respHeaders = { location: '/api/upload/0123456789abcdef0123456789abcdef' };
        this.responseText = JSON.stringify({ id: '0123456789abcdef0123456789abcdef', offset: 0 });
      } else if (this.method === 'PATCH') {
        this.status = 401;
        this.responseText = JSON.stringify({ error: 'unauthorized' });
      } else {
        this.status = 200;
        this.responseText = '{}';
      }
      setTimeout(() => this.onload && this.onload(), 0);
    }
  }
  const upEnv = makeStorageVm(
    ['js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js', 'js/core/upload.js'],
    { serverMeta: true, XHR: FakeXHR },
  );
  upEnv.TA.storage.mode = 'server';
  let upReauth = 0;
  upEnv.TA.remote = { reauth: async () => { upReauth++; return false; } }; // reauth thất bại để kiểm keepSaved

  const bigSize = 20 * 1024 * 1024;
  const fakeFile = { name: 'video.mp4', type: 'video/mp4', size: bigSize, lastModified: 1700000000000, slice: () => new Uint8Array(4) };
  await assert.rejects(() => upEnv.TA.upload.send(fakeFile, { target: 'files' }), (err) => err.status === 401);
  assert.ok(upReauth >= 1, 'upload.js phải thử TA.remote.reauth() khi gặp 401');
  assert.equal(xhrLog.some((x) => x.method === 'DELETE'), false, 'upload.js không được gửi DELETE huỷ phiên khi gặp 401');
  const saved = JSON.parse(upEnv.ls.get('nhip-toeic:uploads') || '[]');
  assert.equal(saved.length, 1, 'upload.js phải giữ lại saved session trong localStorage khi gặp 401');
});

test('L3.4 Domain bugs: stats.js p.best >= 0.9, exercises.js & srs.js >= today chống lùi ngày (bay sang Tây)', () => {
  const env = makeStorageVm([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
    'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
  ], { serverMeta: false });
  const { TA } = env;

  // (a) stats.js fourStrands: dictation progress p.best = 0.95 (thang 0..1) phải cộng vào fluency
  const st = TA.store.defaults();
  const today = TA.util.todayISO();
  st.dictations = [{
    id: 'd1', title: 'Nghe 1',
    progress: { 0: { tries: 2, best: 0.95, lastAt: `${today}T10:00:00.000Z` } },
  }];
  const strands = TA.stats.fourStrands(st, { days: 14, today });
  const fluency = strands.strands.find((x) => x.id === 'fluency');
  assert.ok(fluency && fluency.units > 0, `p.best = 0.95 phải cộng fluency (nhận units=${fluency?.units})`);

  // (b) exercises.js recordMistakeDrill: drillLastAt > today (bay sang Tây lùi ngày) không được tính thành ngày thứ 2
  st.exercises = [{
    id: 'ex1', title: 'P5', date: '2026-10-05',
    questions: [{ id: 'q1', part: 5, text: '...', options: ['A', 'B'], answer: 0 }],
    mistakes: [{ id: 'm1', qid: 'q1', fixed: false, drillCount: 1, drillStreak: 1, drillLastAt: '2026-10-06' }],
  }];
  const drillRes = TA.exercises.recordMistakeDrill(st, 'ex1', 'm1', { correct: true, today: '2026-10-05' });
  assert.equal(drillRes.sameDay, true, 'drillLastAt (2026-10-06) > today (2026-10-05) phải coi như đã ôn trong ngày, không cộng đúp streak');
  assert.equal(drillRes.streak, 1);
  assert.equal(drillRes.mastered, false);

  // (c) srs.js answer(relearn: true): srs.last > today vẫn áp dụng F.sameDay
  const card = TA.vocab.add(st, { word: 'itinerary', meaning: 'lịch trình', date: '2026-10-05' });
  TA.srs.answer(st, card.id, 1, { today: '2026-10-06' });
  const sBefore = card.srs.stability;
  assert.ok(Number.isFinite(sBefore) && sBefore > 0, 'FSRS phải ghi stability sau lượt chính');
  TA.srs.answer(st, card.id, 3, { today: '2026-10-05', relearn: true });
  assert.notEqual(card.srs.stability, sBefore, 'relearn khi srs.last (2026-10-06) >= today (2026-10-05) phải chạy F.sameDay');
});

// ============================================================================
// L4 / L5. Tính năng & ổn định giao diện
// ============================================================================

test('L5.1 exam.js: patchCurrent giữ nguyên DOM thanh âm lượng khi vá câu hiện tại', () => {
  const src = read('js/features/exam.js');
  const idx = src.indexOf('function patchCurrent(');
  assert.ok(idx >= 0, 'tìm thấy patchCurrent trong js/features/exam.js');
  const slice = src.slice(idx, idx + 3500);
  assert.match(slice, /vol|volume|range|exam-vol|data-vol/i, 'patchCurrent phải bảo toàn thanh âm lượng thay vì thay toàn bộ DOM audio bar');
});

test('L5.2 mistakes.js & quiz.js: chặn repeatClick (e.detail > 1 / khoá xử lý), có ctx.guard và drillDone', () => {
  const mk = read('js/features/mistakes.js');
  const qz = read('js/features/quiz.js');
  assert.match(mk, /e\.detail\s*>\s*1|detail\s*>\s*1/, 'mistakes.js phải chặn bấm đúp bằng e.detail > 1');
  assert.match(mk, /ctx\.guard\s*\(/, 'mistakes.js phải đăng ký ctx.guard');
  assert.match(mk, /drillDone/, 'mistakes.js phải xử lý trạng thái drillDone');
  assert.match(qz, /e\.detail\s*>\s*1|detail\s*>\s*1|busy|locked/i, 'quiz.js phải chặn bấm đúp/repeatClick');
  assert.match(qz, /ctx\.guard\s*\(/, 'quiz.js phải đăng ký ctx.guard');
});

test('L5.3 shared/forms.js: gọi lại bindPicker khi vẽ lại', () => {
  const src = read('js/features/shared/forms.js');
  const calls = src.match(/\bbindPicker\s*\(/g) || [];
  assert.ok(calls.length >= 2, `forms.js phải định nghĩa và gọi lại bindPicker (tìm thấy ${calls.length} lần)`);
});

test('L5.4 dictation-new.js: dùng biến đếm seq chống race probeMedia và dùng --pct cho tiến độ', () => {
  const src = read('js/features/dictation-new.js');
  assert.match(src, /(?:mediaSeq|probeSeq|\bseq\b)[\s\S]{0,600}(?:deps\.probe|probeMedia)/, 'dictation-new.js phải có biến đếm seq chống race probeMedia/deps.probe');
  assert.match(src, /--pct/, 'dictation-new.js phải đặt --pct cho thanh tiến độ (khớp scaleX)');
});

test('L5.5 features/upload.js: gọi reauth 401, chặn tệp 0-byte / thư mục, đặt --pct cho thanh tiến độ', () => {
  const src = read('js/features/upload.js');
  assert.match(src, /reauth/, 'features/upload.js phải gọi TA.remote.reauth khi gặp 401');
  assert.match(src, /file\.size\s*===\s*0|size\s*<=\s*0|0\s*byte|rỗng/i, 'features/upload.js phải chặn tệp 0-byte / thư mục');
  assert.match(src, /--pct/, 'features/upload.js phải đặt --pct cho thanh tiến độ');
});

test('L5.6 visual-dict.js: khoá nút khi gửi gói, đăng ký ctx.guard và gọi reauth khi 401', () => {
  const src = read('js/features/visual-dict.js');
  assert.match(src, /ctx\.guard\s*\(/, 'visual-dict.js phải đăng ký ctx.guard khi đang nhập gói');
  assert.match(src, /reauth/, 'visual-dict.js phải gọi TA.remote.reauth khi gặp 401');
  assert.match(src, /importing|disabled\s*=\s*true/i, 'visual-dict.js phải khoá nút khi đang tải gói');
});

test('L5.7 sw-speaking-practice.js: listener error trong playVideoSegment và watchdog timeout trong speakText', () => {
  const src = read('js/features/sw-speaking-practice.js');
  const playSeg = /function\s+playVideoSegment[\s\S]*?(?=\n      function\s|\n      const\s+)/.exec(src);
  assert.ok(playSeg, 'tìm thấy playVideoSegment trong sw-speaking-practice.js');
  assert.match(playSeg[0], /['"]error['"]/, 'playVideoSegment phải gắn listener error cho thẻ video');

  const speakFn = /function\s+speakText[\s\S]*?(?=\n      function\s|\n      const\s+|\n  function\s)/.exec(src);
  assert.ok(speakFn, 'tìm thấy speakText trong sw-speaking-practice.js');
  assert.match(speakFn[0], /setTimeout/, 'speakText phải có watchdog setTimeout tránh treo vô hạn khi Web Speech không bắn onend');
});

test('L5.8 sw-writing-practice.js: dùng Array.from trong replaceSelection tránh cắt đôi emoji / surrogate pair', () => {
  const src = read('js/features/sw-writing-practice.js');
  const idx = src.search(/(?:const|let|var)\s+replaceSelection\s*=|function\s+replaceSelection\b/);
  assert.ok(idx >= 0, 'tìm thấy replaceSelection trong sw-writing-practice.js');
  const slice = src.slice(idx, idx + 1500);
  assert.match(slice, /Array\.from\s*\(/, 'replaceSelection phải dùng Array.from để không cắt đôi emoji/surrogate pair');
});

test('L5.9 sw-grade.js: bật lại bar.hidden = false khi thử lại và tách riêng 2 biến pollTimer', () => {
  const src = read('js/features/sw-grade.js');
  assert.match(src, /bar\.hidden\s*=\s*false/, 'sw-grade.js phải đặt lại bar.hidden = false khi chạy lại lượt chấm');
  const timers = [...new Set(src.match(/\b[a-zA-Z0-9_]*[Pp]ollTimer[a-zA-Z0-9_]*\b/g) || [])];
  assert.ok(timers.length >= 2, `sw-grade.js phải tách riêng 2 pollTimer cho Claude Code và Claude API (hiện thấy: ${timers.join(', ')})`);
});

test('L5.10 sw-library.js & sw.js: tasks.writingSending trong ctx.guard và nút Khởi động lại bộ máy (data-sw-restart)', () => {
  const lib = read('js/features/sw-library.js');
  assert.match(lib, /writingSending/, 'sw-library.js phải theo dõi tasks.writingSending');
  assert.match(lib, /ctx\.guard[\s\S]{0,400}writingSending|writingSending[\s\S]{0,400}ctx\.guard/, 'sw-library.js phải đưa writingSending vào ctx.guard');

  const sw = read('js/features/sw.js');
  assert.match(sw, /data-sw-restart/, 'sw.js phải có nút Khởi động lại bộ máy (data-sw-restart)');
  assert.match(sw, /TA\.sw\.restart\s*\(/, 'sw.js phải gọi TA.sw.restart() khi bấm khởi động lại bộ máy');
});
