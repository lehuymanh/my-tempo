/**
 * Bộ máy Nói & Viết sau máy chủ Nhịp (tools/lib/engine.mjs, tools/server.mjs; kế hoạch v4 G3): vòng đời của tiến trình
 * (sẵn sàng, chết, khởi động lại một lần, treo, tắt) và chuyển tiếp /api/sw/*, với bộ máy giả tools/tests/fixtures/fake-engine.mjs.
 * Các kiểm tra Host, Origin, cookie, X-Nhip của Nhịp phải chạy trước và không đổi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createEngine } from '../lib/engine.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-engine.mjs');
const fake = (mode = 'ok', extra = {}) => ({ command: process.execPath, args: [FAKE], env: { FAKE_ENGINE_MODE: mode }, ...extra });

async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('hết giờ chờ');
    await new Promise((r) => setTimeout(r, 50));
  }
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function startServer(engine) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-engine-'));
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, engine });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, opts = {}) => fetch(base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const status = async () => (await req('/api/sw-status')).json();
  const close = async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };
  return { dir, port, base, cookie, app, req, status, close };
}

test('Nói & Viết: chuyển tiếp /api/sw/* tới bộ máy kèm khoá, không mang cookie, Origin; kiểm tra của Nhịp giữ nguyên', { skip }, async () => {
  const s = await startServer(fake());
  try {
    const st = await until(async () => { const x = await s.status(); return x.state === 'ready' && x; });
    assert.deepEqual(st, { state: 'ready', message: '', version: '9.9.9-gia' }, 'trạng thái không lộ cổng, khoá');

    const r = await s.req('/api/sw/attempts/7?q=a%20b', { headers: { Origin: s.base, Referer: `${s.base}/`, 'X-Nhip': '1' } });
    assert.equal(r.status, 201);
    assert.equal(r.headers.get('x-from'), 'engine');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    const e = await r.json();
    assert.equal(e.path, '/api/attempts/7');
    assert.equal(e.query, '?q=a%20b');
    assert.ok(e.headers['x-engine-key'].length >= 32, 'khoá sinh mỗi lần chạy');
    for (const h of ['cookie', 'origin', 'referer', 'x-nhip']) assert.equal(e.headers[h], undefined, `không chuyển ${h}`);
    assert.match(e.headers.host, /^127\.0\.0\.1:\d+$/);
    assert.equal(e.dataDir, path.join(s.dir, 'du-lieu', 'noi-viet'), 'dữ liệu Nói & Viết nằm trong thư mục dữ liệu của Nhịp');

    const body = crypto.randomBytes(1024 * 1024 + 7);
    const up = await (await s.req('/api/sw/attempts/7/recording', { method: 'POST', body, headers: { 'Content-Type': 'audio/wav', 'X-Nhip': '1' } })).json();
    assert.equal(up.method, 'POST');
    assert.equal(up.size, body.length);
    assert.equal(up.sha, crypto.createHash('sha256').update(body).digest('hex'), 'thân yêu cầu đi nguyên vẹn');
    assert.equal(up.headers['content-type'], 'audio/wav');

    // Kiểm tra của Nhịp chạy trước bộ máy
    assert.equal((await s.req('/api/sw/x', { method: 'POST', body: '{}' })).status, 403, 'thiếu X-Nhip');
    assert.equal((await fetch(`${s.base}/api/sw/x`)).status, 401, 'thiếu cookie');
    assert.equal((await fetch(`${s.base}/api/sw-status`)).status, 401, 'trạng thái cũng cần cookie');
    assert.equal((await s.req('/api/sw/x', { headers: { Origin: 'https://evil.example' } })).status, 403, 'Origin lạ');
    assert.equal((await s.req('/api/sw/x', { headers: { Origin: 'null' } })).status, 403, 'Origin null');
    const host = await new Promise((resolve) => {
      const q = http.request({ host: '127.0.0.1', port: s.port, path: '/api/sw/x', headers: { Host: 'evil.example', Cookie: s.cookie } }, (res) => { res.resume(); resolve(res.statusCode); });
      q.end();
    });
    assert.equal(host, 421, 'Host lạ');

    const page = await s.req('/api/sw/page');
    assert.equal(page.headers.get('content-security-policy'), 'sandbox', 'HTML của bộ máy không chạy script cùng nguồn với Nhịp');
    assert.equal(page.headers.get('set-cookie'), null, 'bộ máy không đặt cookie cho trang');

    await s.app.close();
    assert.equal(s.app.engine.status().state, 'stopped');
    assert.equal(alive(e.pid), false, 'tắt máy chủ thì bộ máy cũng tắt');
  } finally {
    await s.close();
  }
});

test('Nói & Viết: bộ máy chết thì khởi động lại một lần, chết nữa thì báo lỗi; chưa sẵn sàng trả 503', { skip }, async () => {
  const s = await startServer(fake());
  try {
    await until(async () => (await s.status()).state === 'ready');
    const pid1 = (await (await s.req('/api/sw/x')).json()).pid;
    await s.req('/api/sw/exit');
    const pid2 = await until(async () => {
      const r = await s.req('/api/sw/x');
      if (r.status === 503) { assert.equal((await r.json()).engine.state, 'starting'); return false; }
      const { pid } = await r.json();
      return pid !== pid1 && pid;
    });
    assert.notEqual(pid2, pid1, 'đã khởi động lại');
    await s.req('/api/sw/exit');
    const st = await until(async () => { const x = await s.status(); return x.state === 'error' && x; });
    assert.match(st.message, /dừng \(mã 1\)/);
    const r = await s.req('/api/sw/x');
    assert.equal(r.status, 503);
    const b = await r.json();
    assert.equal(b.ok, false);
    assert.equal(b.engine.state, 'error');
    assert.equal((await s.req('/api/health')).status, 200, 'phần còn lại của Nhịp vẫn chạy');
  } finally {
    await s.close();
  }
});

test('Nói & Viết: chưa cài, chết lúc khởi động, treo, trả lời lạ, không chạy được → trạng thái lỗi rõ', { skip }, async () => {
  const s = await startServer(null);
  try {
    assert.equal((await s.status()).state, 'missing');
    const r = await s.req('/api/sw/x');
    assert.equal(r.status, 503);
    assert.match((await r.json()).error, /Chưa cài/);
  } finally {
    await s.close();
  }
  const cases = [
    [fake('die'), /dừng \(mã 3\): Traceback: không nạp được model/],
    [fake('hang', { startTimeoutMs: 400 }), /khởi động quá/],
    [fake('garbage'), /trả lời lạ/],
    [{ command: path.join(os.tmpdir(), 'khong-co-lenh-nay.exe') }, /Không chạy được/],
  ];
  for (const [opts, want] of cases) {
    const eng = createEngine(opts);
    eng.start();
    try {
      const st = await until(() => eng.status().state === 'error' && eng.status());
      assert.match(st.message, want);
      assert.equal(eng.ready(), false);
    } finally {
      await eng.stop();
    }
  }
});

test('Nói & Viết: busy() hỏi /api/health của bộ máy (máy chủ --tu-tat chờ khi bộ máy đang phân tích, chấm bài); chưa sẵn sàng thì coi như rảnh', async () => {
  for (const [busyEnv, want] of [['0', false], ['1', true]]) {
    const eng = createEngine({ ...fake('ok'), env: { FAKE_ENGINE_MODE: 'ok', FAKE_ENGINE_BUSY: busyEnv } });
    assert.equal(await eng.busy(), false, 'chưa chạy: coi như rảnh');
    eng.start();
    try {
      await until(() => eng.ready());
      assert.equal(await eng.busy(), want, `FAKE_ENGINE_BUSY=${busyEnv}`);
    } finally {
      await eng.stop();
    }
  }
});

test('Nói & Viết: tắt máy chủ ngay sau khi bộ máy chết (Ctrl+C tới cả nhóm tiến trình) thì không khởi động lại', { skip }, async () => {
  const s = await startServer(fake('ok', { restartDelayMs: 300 }));
  try {
    await until(async () => (await s.status()).state === 'ready');
    await s.req('/api/sw/exit');
    await until(() => s.app.engine.status().state === 'starting');
    await s.app.close();
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(s.app.engine.status().state, 'stopped');
  } finally {
    await s.close();
  }
});

test('Nói & Viết: MCP toeic-speaking trong .mcp.json dùng chung dữ liệu với bộ máy của máy chủ (du-lieu/noi-viet)', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (!fs.existsSync(path.join(root, 'engine', 'pyproject.toml'))) return; // bản sao không có engine/
  const s = JSON.parse(fs.readFileSync(path.join(root, '.mcp.json'), 'utf8')).mcpServers['toeic-speaking'];
  assert.deepEqual(s.args, ['run', '--project', 'engine', '--no-sync', 'toeic-mcp'], '--project giữ thư mục làm việc ở gốc dự án');
  assert.equal(s.env.TOEIC_DATA_DIR, 'du-lieu/noi-viet', 'như <dataDir>/noi-viet của tools/server.mjs với dataDir mặc định du-lieu/');
  assert.equal(s.env.TOEIC_CONFIG, 'du-lieu/noi-viet/config.toml');
});

test('Nói & Viết: sau khi cài mới engine/.venv, gọi /api/sw-status tự dò (probe) và khởi động không cần tắt mở lại server', { skip }, async () => {
  let installed = false;
  const s = await startServer({ resolveCommand: () => (installed ? fake() : null) });
  try {
    assert.deepEqual(await s.status(), { state: 'missing', message: 'Chưa cài bộ máy Nói & Viết (engine/.venv).', version: '' });
    installed = true;
    const st = await until(async () => { const x = await s.status(); return x.state === 'ready' && x; });
    assert.deepEqual(st, { state: 'ready', message: '', version: '9.9.9-gia' });
    const r = await s.req('/api/sw/attempts/1');
    assert.equal(r.status, 201);
  } finally {
    await s.close();
  }
});

