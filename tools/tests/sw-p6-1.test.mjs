/**
 * Chặng P6.1 (docs/luu-tru/ke-hoach-p6-speaking.md): nhập đề Speaking từ link YouTube.
 *   - tools/lib/youtube-setup.mjs: dò uv như trình cài Nói & Viết; lệnh cài/cập nhật trình tải YouTube.
 *   - POST /api/sw-youtube-setup (máy chủ Nhịp, chỉ khi người học bấm): đủ kiểm tra cookie, X-Nhip; từ chối khi bộ máy
 *     đang bận hoặc không có uv; dừng bộ máy, chạy uv trong engine/, khởi động lại bộ máy kể cả khi uv lỗi; một lượt mỗi lúc.
 *   - Trình cài Nói & Viết (Windows, macOS) cài sẵn phần YouTube (--extra youtube).
 *   - Giao diện: ô dán link, chất lượng, tiến độ, Huỷ, lời nhắc điều khoản, nút Cài/Cập nhật trình tải YouTube; không có cookie.
 * Phía bộ máy (bỏ tuỳ chọn cookie, loại lỗi, link playlist/kênh): engine/tests/test_importer.py, test_api.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SETUP_ARGS, findUv } from '../lib/youtube-setup.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;
const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-engine.mjs');

async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('hết giờ chờ');
    await new Promise((r) => setTimeout(r, 50));
  }
}

async function startServer({ busy = false, youtubeSetup }) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-yt-'));
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'engine'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const engine = { command: process.execPath, args: [FAKE], env: { FAKE_ENGINE_MODE: 'ok', FAKE_ENGINE_BUSY: busy ? '1' : '0' } };
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, engine, youtubeSetup });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, opts = {}) => fetch(base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const status = async () => (await req('/api/sw-status')).json();
  await until(async () => (await status()).state === 'ready');
  const close = async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };
  return { root, req, status, close };
}

const post = (s) => s.req('/api/sw-youtube-setup', { method: 'POST', headers: { 'X-Nhip': '1' } });

test('dò uv như trình cài: biến NHIP_UV, PATH, rồi ~/.local/bin, ~/.cargo/bin, WinGet Links', () => {
  const home = '/h';
  const have = (set) => (p) => set.has(p);
  assert.equal(findUv({ platform: 'linux', env: { NHIP_UV: '/x/uv' }, home, exists: have(new Set(['/x/uv'])) }), '/x/uv');
  assert.equal(findUv({ platform: 'linux', env: { PATH: '/a:/b' }, home, exists: have(new Set(['/b/uv'])) }), '/b/uv');
  assert.equal(findUv({ platform: 'darwin', env: { PATH: '' }, home, exists: have(new Set(['/opt/homebrew/bin/uv'])) }), '/opt/homebrew/bin/uv');
  assert.equal(findUv({ platform: 'linux', env: { PATH: '' }, home, exists: have(new Set(['/h/.local/bin/uv'])) }), '/h/.local/bin/uv');
  const winLinks = 'C:\\L\\Microsoft\\WinGet\\Links\\uv.exe';
  assert.equal(findUv({ platform: 'win32', env: { PATH: 'C:\\a;C:\\b' }, home: 'C:\\h', exists: have(new Set(['C:\\b\\uv.exe'])) }), 'C:\\b\\uv.exe');
  assert.equal(findUv({ platform: 'win32', env: { PATH: '', LOCALAPPDATA: 'C:\\L' }, home, exists: have(new Set([winLinks])) }), winLinks);
  assert.equal(findUv({ platform: 'linux', env: { PATH: '' }, home, exists: () => false }), null);
});

test('lệnh cài/cập nhật: chỉ thêm phần YouTube, không gỡ gói nào, nâng yt-dlp và yt-dlp-ejs', () => {
  assert.deepEqual([...SETUP_ARGS], ['sync', '--inexact', '--no-dev', '--extra', 'youtube', '--upgrade-package', 'yt-dlp', '--upgrade-package', 'yt-dlp-ejs']);
});

test('POST /api/sw-youtube-setup: dừng bộ máy, chạy uv trong engine/, khởi động lại; cần X-Nhip; một lượt mỗi lúc', { skip }, async () => {
  const calls = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  let stateDuringRun = null;
  const s = await startServer({
    youtubeSetup: {
      findUv: () => '/fake/uv',
      run: async (uv, args, opts) => {
        calls.push({ uv, args, cwd: opts.cwd });
        stateDuringRun = (await s.status()).state;
        await gate;
        return { code: 0, out: 'Installed 2 packages\n + yt-dlp==2027.1.1' };
      },
    },
  });
  try {
    assert.equal((await s.req('/api/sw-youtube-setup', { method: 'POST' })).status, 403, 'thiếu X-Nhip');
    const first = post(s);
    await until(() => calls.length === 1);
    const second = await post(s);
    assert.equal(second.status, 409, 'đang cài thì từ chối lượt thứ hai');
    release();
    const r = await first;
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.match(body.message, /Đã cài\/cập nhật trình tải YouTube/);
    assert.equal(calls[0].uv, '/fake/uv');
    assert.deepEqual(calls[0].args, [...SETUP_ARGS]);
    assert.equal(calls[0].cwd, path.join(s.root, 'engine'));
    assert.equal(stateDuringRun, 'stopped', 'bộ máy dừng trong lúc uv chạy');
    await until(async () => (await s.status()).state === 'ready');
  } finally {
    await s.close();
  }
});

test('POST /api/sw-youtube-setup: uv lỗi vẫn khởi động lại bộ máy; không có uv hoặc bộ máy bận thì từ chối', { skip }, async () => {
  let s = await startServer({ youtubeSetup: { findUv: () => '/fake/uv', run: async () => ({ code: 2, out: 'error: Failed to fetch: https://pypi.org/simple/yt-dlp/' }) } });
  try {
    const r = await post(s);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, false);
    assert.match(body.message, /mạng/);
    assert.match(body.detail, /Failed to fetch/);
    await until(async () => (await s.status()).state === 'ready');
  } finally { await s.close(); }

  s = await startServer({ youtubeSetup: { findUv: () => null, run: async () => { throw new Error('không được chạy'); } } });
  try {
    const r = await post(s);
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /Không tìm thấy uv/);
  } finally { await s.close(); }

  s = await startServer({ busy: true, youtubeSetup: { findUv: () => '/fake/uv', run: async () => { throw new Error('không được chạy'); } } });
  try {
    const r = await post(s);
    assert.equal(r.status, 409);
    assert.match((await r.json()).error, /đang phân tích hoặc chấm bài/);
  } finally { await s.close(); }
});

test('trình cài Nói & Viết cài sẵn phần YouTube trên Windows và macOS', () => {
  assert.match(read('Cai-dat-Noi-Viet.cmd'), /"%UV%" sync --locked --no-dev --extra youtube/);
  assert.match(read('tools/mac/cai-noi-viet.sh'), /"\$UV" sync --locked --no-dev --extra youtube/);
});

test('giao diện thẻ đề video: ô dán link, chất lượng, Huỷ, điều khoản, Cài/Cập nhật; không có cookie', () => {
  const src = read('js/features/sw-library.js');
  for (const s of ['data-sw-yt-form', 'data-sw-yt-url', 'data-sw-yt-quality', 'data-sw-yt-cancel', 'data-sw-yt-setup', '/videos/import-youtube', '/videos/jobs/', "'/api/sw-youtube-setup'"]) {
    assert.ok(src.includes(s), `thiếu ${s}`);
  }
  assert.match(src, /chỉ tải video bạn có quyền dùng/i);
  assert.match(src, /Cập nhật trình tải YouTube/);
  assert.doesNotMatch(src, /cookie/i, 'không có tuỳ chọn cookie trình duyệt');
  // Bước sau khi tải dùng chung với tệp video (tự đánh mốc, mở trang đánh mốc).
  assert.match(src, /function showImportResult\(/);
  assert.equal((src.match(/showImportResult\(/g) || []).length >= 3, true);
});

test('lỗi 503 của bộ máy kèm lời báo (FastAPI: "detail") hiện đúng lời báo, không phải "chưa sẵn sàng"', async () => {
  const vm = await import('node:vm');
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, URL, URLSearchParams, setTimeout, clearTimeout, JSON, Math, Date, Intl,
    document: { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, documentElement: { dataset: {} } },
    location: { hash: '', protocol: 'http:' },
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js']) vm.runInContext(read(f), ctx, { filename: f });
  const t = window.TA.sw.translateError;
  const msg = 'Chưa cài trình tải YouTube. Bấm Cài trình tải YouTube (cần mạng, khoảng 60 MB) rồi thử lại';
  assert.equal(t(503, { detail: msg }).message, msg);
  // Máy chủ Nhịp báo bộ máy chưa chạy: giữ như cũ
  assert.match(t(503, { engine: { state: 'starting' } }).message, /đang khởi động/);
  assert.match(t(503, null).message, /chưa sẵn sàng/);
});

test('CSS: mọi var(--…) không có giá trị dự phòng đều được định nghĩa (bắt token gõ sai như --space-2 thay cho --sp-2)', () => {
  const cssDir = path.join(ROOT, 'css');
  const css = fs.readdirSync(cssDir).filter((f) => f.endsWith('.css')).map((f) => [f, fs.readFileSync(path.join(cssDir, f), 'utf8')]);
  const defined = new Set();
  for (const [, s] of css) for (const m of s.matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1]);
  const jsDir = path.join(ROOT, 'js');
  for (const f of fs.readdirSync(jsDir, { recursive: true }).filter((n) => String(n).endsWith('.js'))) {
    const s = fs.readFileSync(path.join(jsDir, String(f)), 'utf8'); // biến đặt từ JS (style.setProperty, style="--x: …")
    for (const m of s.matchAll(/['"`](--[\w-]+)['"`]/g)) defined.add(m[1]);
    for (const m of s.matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1]);
  }
  const missing = [];
  for (const [f, s] of css) for (const m of s.matchAll(/var\((--[\w-]+)\s*\)/g)) if (!defined.has(m[1])) missing.push(`${f}: ${m[1]}`);
  assert.deepEqual([...new Set(missing)], []);
});

test('Tải đề YouTube chỉ có 720p (mặc định) và 1080p: YouTube không còn cấp tệp 360p gộp sẵn hình và tiếng', () => {
  const src = read('js/features/sw-library.js');
  const sel = src.slice(src.indexOf('<select id="sw-yt-quality"'), src.indexOf('</select>', src.indexOf('<select id="sw-yt-quality"')));
  assert.deepEqual([...sel.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]), ['720', '1080']);
  assert.match(src, /ytQuality: '720'/);
  assert.doesNotMatch(src, /360p/);
  assert.match(read('engine/src/toeic_grader/web/routes/exams.py'), /quality: Literal\["720", "1080", "fast", "best"\] = "720"/);
});
