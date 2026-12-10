/**
 * Kiểm thử theo vai người dùng (máy chủ): POST /api/tx với dữ liệu sai trả 400 kèm lời ngắn, không lộ lỗi SQLite,
 * không ghi gì; tên bộ sưu tập kiểu "__proto__", "toString" không được dùng làm tên bảng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const srv = sqliteOk ? await import('../server.mjs') : null;

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-may-chu-'));

async function startServer() {
  const dir = tmp();
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  fs.writeFileSync(path.join(root, 'data', 'content.js'), 'window.TA_CONTENT = { hash: "a" };');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const none = path.join(dir, 'khong-co');
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, setupEnv: { env: { APPDATA: none, LOCALAPPDATA: none }, home: none } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (p, opts = {}) => fetch(base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const write = (p, body) => req(p, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
  return { req, write, close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } };
}

test('POST /api/tx: thao tác sai → 400 lời ngắn (không 500, không lộ SQLite), không ghi gì', { skip }, async () => {
  const s = await startServer();
  try {
    const state = { version: 3, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w1', word: 'a', date: '2026-09-25' }], exercises: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] };
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: state })).status, 200);
    const before = await (await s.req('/api/state')).text();
    const bad = [
      { client: 'x', baseRev: 0, ops: 'no' },
      null,
      [1, 2],
      { client: 'x', ops: [{ op: 'append', coll: 'reviewLog', values: 5 }] },
      { client: 'x', ops: [{ op: 'put', coll: '__proto__', id: 'a', value: {} }] },
      { client: 'x', ops: [{ op: 'put', coll: 'toString', id: 'a', value: { id: 'a' } }] },
      { client: 'x', ops: [{ op: 'put', coll: 'constructor', id: 'a', value: { id: 'a' } }] },
      { client: 'x', ops: [{ op: 'del', coll: '__proto__', id: 'a' }] },
      { client: 'x', ops: [{ op: 'put', coll: 'vocab', id: 'a', value: null }] },
      { client: 'x', ops: [null] },
      { client: 'x', ops: [{ op: 'drop', coll: 'vocab' }] },
      { client: 'x', ops: [{ op: 'put', coll: 'meta', id: 'khong-co', value: 1 }] },
    ];
    for (const body of bad) {
      const r = await s.write('/api/tx', body);
      const j = await r.json();
      assert.equal(r.status, 400, `${JSON.stringify(body)} → ${r.status} ${j.error}`);
      assert.doesNotMatch(String(j.error), /no such table|SQLITE|syntax error|lỗi máy chủ|object Object|native code/i, j.error);
    }
    assert.equal(await (await s.req('/api/state')).text(), before, 'không ghi gì');
    // Thao tác đúng vẫn chạy
    const ok = await s.write('/api/tx', { client: 'x', ops: [{ op: 'put', coll: 'vocab', id: 'w2', value: { id: 'w2', word: 'b', date: '2026-09-25' } }] });
    assert.equal(ok.status, 200);
  } finally { await s.close(); }
});

test('applyOps: coll là khoá của Object.prototype bị từ chối trước khi chạm SQL', { skip }, async () => {
  const dir = tmp();
  const h = await db.openDb(path.join(dir, 'nhip.db'));
  try {
    for (const coll of ['__proto__', 'toString', 'constructor', 'hasOwnProperty']) {
      assert.throws(() => db.applyOps(h, [{ op: 'put', coll, id: 'a', value: { id: 'a' } }]), (e) => e.status === 400 && /thao tác không hỗ trợ/.test(e.message), coll);
      assert.throws(() => db.applyOps(h, [{ op: 'del', coll, id: 'a' }]), (e) => e.status === 400, coll);
    }
  } finally {
    h.db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
