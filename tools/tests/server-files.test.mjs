/**
 * Máy chủ cục bộ: tệp lớn theo luồng (tools/server.mjs, tools/lib/stream.mjs; docs/luu-tru/ke-hoach-v3.md §2.1).
 * Range cho tệp tĩnh và /api/files/:id (206 đầu, cuối, hậu tố; 416; HEAD; nhiều vùng → 200); tải lên không đệm
 * (ghi dần ra đĩa, SHA-256 khớp, RSS không phình, tệp tạm không bao giờ được liệt kê); tải lên chia khúc kiểu tus (tạo,
 * PATCH, HEAD, 409, finish vào kho tệp hoặc hộp thư, huỷ, tối đa 2 phiên cùng nhận, dọn phiên cũ); trần 413, ổ đầy 507;
 * bảo vệ như mọi API ghi. TA.upload (js/core/upload.js) chạy trong vm với XMLHttpRequest giả nối vào máy chủ thật:
 * gửi một lần, chia khúc 16 MB, tiếp tục sau khi đứt mạng, huỷ. Trang "Gửi tài liệu" vẽ được ở cả hai cách mở.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import * as stream from '../lib/stream.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MB = 1024 * 1024;
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const plain = (o) => JSON.parse(JSON.stringify(o)); // đối tượng từ ngữ cảnh vm → đối tượng thường (so sánh deepEqual)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, label, ms = 4000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`hết giờ chờ: ${label}`);
    await wait(15);
  }
}
/** Tệp tạm ẩn của máy chủ trong một thư mục. */
const temps = (dir) => { try { return fs.readdirSync(dir).filter((f) => f.startsWith('.') && f.endsWith('.part')); } catch { return []; } };
const ago = (f, hours) => { const t = new Date(Date.now() - hours * 3600 * 1000); fs.utimesSync(f, t, t); };

async function freePort() {
  const probe = net.createServer();
  return new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
}

/** Máy chủ trên cổng ngẫu nhiên; gốc (index.html giả, tai-lieu/) và dữ liệu trong thư mục tạm. dir: chạy lại trên dữ liệu cũ. */
async function startServer({ upload, dir: reuse } = {}) {
  const dir = reuse || fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-tep-'));
  const root = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  if (!reuse) {
    fs.mkdirSync(path.join(root, 'tai-lieu', 'buoi'), { recursive: true });
    fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
    fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
    fs.writeFileSync(path.join(root, 'tools', 'bi-mat.mjs'), 'secret');
  }
  const port = await freePort();
  const home = path.join(dir, 'khong-co');
  const app = await srv.createServer({ root, dataDir, port, log: () => {}, upload, setupEnv: { env: { APPDATA: home, LOCALAPPDATA: home }, home } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  await page.text();
  return {
    dir, root, dataDir, port, base, app, cookie,
    tep: path.join(dataDir, 'tep'),
    up: path.join(dataDir, 'tep', '.upload'),
    req: (p, opts = {}) => fetch(base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } }),
    json: (p, body, headers = {}) => fetch(base + p, { method: 'POST', body: JSON.stringify(body), headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Nhip': '1', ...headers } }),
    stop: () => app.close(),
    close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}

/** Yêu cầu gửi thân từng phần (http.request, đường dẫn đã mã hoá): write() chờ drain; response resolve khi có trả lời. */
function open(s, method, p, headers = {}) {
  const req = http.request({ host: '127.0.0.1', port: s.port, method, path: p, headers: { Cookie: s.cookie, 'X-Nhip': '1', ...headers } });
  const response = new Promise((resolve, reject) => {
    req.on('response', (res) => {
      const c = [];
      res.on('data', (d) => c.push(d));
      res.on('end', () => { const text = Buffer.concat(c).toString('utf8'); resolve({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) }); });
    });
    req.on('error', reject);
  });
  response.catch(() => {}); // test tự ngắt yêu cầu: không tính là lỗi chưa xử lý
  return {
    req, response,
    async write(buf) { if (!req.write(buf)) await once(req, 'drain'); },
    end() { req.end(); return response; },
  };
}
/** Một yêu cầu trọn thân (thân nhỏ: ghi một lần, không chờ drain, kể cả khi máy chủ trả lời sớm rồi đóng kết nối). */
function call(s, method, p, { body = Buffer.alloc(0), headers = {} } = {}) {
  const o = open(s, method, p, { 'Content-Length': body.length, ...headers });
  o.req.on('error', () => {}); // EPIPE sau khi máy chủ đã trả lời 413 và đóng kết nối
  o.req.end(body);
  return o.response;
}
/** Chép công cụ vào gốc tạm để GET /api/inbox chạy được `node tools/content.mjs status --json`. */
function copyTools(root) {
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'content', 'schema', 'session.schema.json'), path.join(root, 'content', 'schema', 'session.schema.json'));
}

// ---------- Range ----------
test('Range: một vùng a-b, a-, -n; nhiều vùng, sai cú pháp, b < a → bỏ qua (cả tệp); ngoài tệp, hậu tố 0, tệp rỗng → 416', () => {
  const { parseRange } = stream;
  assert.deepEqual(parseRange('bytes=0-9', 100), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=90-', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
  assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 }, 'hậu tố dài hơn tệp: cả tệp');
  assert.deepEqual(parseRange('bytes=50-5000', 100), { start: 50, end: 99 }, 'cuối vượt tệp: cắt về byte cuối');
  assert.deepEqual(parseRange(' Bytes = 1 - 2 ', 100), { start: 1, end: 2 });
  assert.equal(parseRange('bytes=100-', 100), 'unsatisfiable');
  assert.equal(parseRange('bytes=100-200', 100), 'unsatisfiable');
  assert.equal(parseRange('bytes=-0', 100), 'unsatisfiable');
  assert.equal(parseRange('bytes=0-', 0), 'unsatisfiable');
  for (const h of [undefined, '', 'bytes=', 'bytes=-', 'bytes=0-1,5-6', 'items=0-1', 'bytes=9-2', 'bytes=a-b', 'bytes 0-1']) {
    assert.equal(parseRange(h, 100), null, String(h));
  }
});

test('Tệp tĩnh theo luồng: 206 đầu, cuối, hậu tố; 416; HEAD; nhiều vùng → 200; kiểu MIME video, phụ đề; vẫn chỉ phục vụ tệp của ứng dụng', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(100000);
    fs.writeFileSync(path.join(s.root, 'tai-lieu', 'buoi', 'video.mkv'), data);
    const get = (headers = {}, method = 'GET') => s.req('/tai-lieu/buoi/video.mkv', { method, headers });
    const body = async (r) => Buffer.from(await r.arrayBuffer());
    let r = await get();
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.equal(r.headers.get('content-length'), '100000');
    assert.equal(r.headers.get('content-type'), 'video/x-matroska');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok((await body(r)).equals(data));
    for (const [range, start, end] of [['bytes=0-99', 0, 99], ['bytes=99990-', 99990, 99999], ['bytes=-16', 99984, 99999], ['bytes=5000-5009', 5000, 5009], ['bytes=99000-200000', 99000, 99999]]) {
      r = await get({ Range: range });
      assert.equal(r.status, 206, range);
      assert.equal(r.headers.get('content-range'), `bytes ${start}-${end}/100000`, range);
      assert.equal(r.headers.get('content-length'), String(end - start + 1), range);
      assert.ok((await body(r)).equals(data.subarray(start, end + 1)), `đúng byte ${range}`);
    }
    r = await get({ Range: 'bytes=100000-' });
    assert.equal(r.status, 416);
    assert.equal(r.headers.get('content-range'), 'bytes */100000');
    assert.equal((await body(r)).length, 0);
    r = await get({}, 'HEAD');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), '100000');
    assert.equal((await body(r)).length, 0);
    r = await get({ Range: 'bytes=0-9' }, 'HEAD');
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-length'), '10');
    for (const headers of [{ Range: 'bytes=0-1,5-6' }, { Range: 'bytes=0-9', 'If-Range': '"x"' }, { Range: 'items=0-9' }]) {
      r = await get(headers);
      assert.equal(r.status, 200, JSON.stringify(headers));
      assert.ok((await body(r)).equals(data));
    }
    // Kiểu MIME mới (video, phụ đề)
    const types = { 'a.mov': 'video/quicktime', 'a.m4v': 'video/x-m4v', 'a.srt': 'application/x-subrip', 'a.vtt': 'text/vtt; charset=utf-8',
      'a.ass': 'text/plain; charset=utf-8', 'a.ssa': 'text/plain; charset=utf-8', 'a.sbv': 'text/plain; charset=utf-8',
      'a.ttml': 'application/ttml+xml', 'a.dfxp': 'application/ttml+xml', 'a.json': 'application/json; charset=utf-8', 'a.mp4': 'video/mp4' };
    for (const [f, type] of Object.entries(types)) {
      fs.writeFileSync(path.join(s.root, 'tai-lieu', 'buoi', f), 'x');
      r = await s.req(`/tai-lieu/buoi/${f}`);
      assert.equal(r.headers.get('content-type'), type, f);
      await r.arrayBuffer();
    }
    // Tệp rỗng: 200 với 0 byte; Range trên tệp rỗng: 416
    fs.writeFileSync(path.join(s.root, 'tai-lieu', 'buoi', 'rong.txt'), '');
    r = await s.req('/tai-lieu/buoi/rong.txt');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), '0');
    assert.equal((await s.req('/tai-lieu/buoi/rong.txt', { headers: { Range: 'bytes=0-' } })).status, 416);
    // Vẫn chỉ phục vụ phần công khai; thư mục, tệp không có → 404
    for (const p of ['/tools/bi-mat.mjs', '/du-lieu/nhip.db', '/du-lieu/.token', '/tai-lieu/khong-co.mp4', '/tai-lieu/buoi', '/../package.json']) {
      r = await s.req(p);
      assert.notEqual(r.status, 200, p);
      await r.arrayBuffer();
    }
    // index.html: HEAD có cỡ, vẫn đặt cookie và chèn đánh dấu chế độ máy chủ
    r = await s.req('/', { method: 'HEAD' });
    assert.equal(r.status, 200);
    assert.ok(Number(r.headers.get('content-length')) > 0);
    assert.match(r.headers.get('set-cookie'), new RegExp(`^nhip_token_${s.port}=`), 'cookie tên theo cổng');
  } finally { await s.close(); }
});

test('Kho tệp: GET|HEAD /api/files/:id theo luồng có Range; giữ Content-Disposition, CSP sandbox; tệp mất trên đĩa → 404', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(51200);
    let r = await s.req('/api/files/file_v', { method: 'PUT', body: data, headers: { 'X-Nhip': '1', 'Content-Type': 'video/mp4', 'X-File-Name': encodeURIComponent('Bài 1.mp4') } });
    assert.equal(r.status, 200);
    const meta = await r.json();
    assert.deepEqual([meta.ok, meta.id, meta.size, meta.sha256, meta.name], [true, 'file_v', 51200, sha(data), 'Bài 1.mp4']);
    r = await s.req('/api/files/file_v', { headers: { Range: 'bytes=100-199' } });
    assert.equal(r.status, 206);
    assert.equal(r.headers.get('content-range'), 'bytes 100-199/51200');
    assert.equal(r.headers.get('content-type'), 'video/mp4');
    assert.match(r.headers.get('content-disposition'), /^inline; filename\*=UTF-8''B%C3%A0i%201\.mp4$/);
    assert.equal(r.headers.get('content-security-policy'), 'sandbox');
    assert.equal(r.headers.get('accept-ranges'), 'bytes');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(data.subarray(100, 200)));
    r = await s.req('/api/files/file_v', { method: 'HEAD' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-length'), '51200');
    r = await s.req('/api/files/file_v', { headers: { Range: 'bytes=-1' } });
    assert.deepEqual([r.status, r.headers.get('content-range')], [206, 'bytes 51199-51199/51200']);
    await r.arrayBuffer();
    r = await s.req('/api/files/file_v', { headers: { Range: 'bytes=999999-' } });
    assert.deepEqual([r.status, r.headers.get('content-range')], [416, 'bytes */51200']);
    // Loại có thể chạy mã (HTML): tải về, không mở thẳng
    await s.req('/api/files/file_h', { method: 'PUT', body: '<script>alert(1)</script>', headers: { 'X-Nhip': '1', 'Content-Type': 'text/html' } });
    r = await s.req('/api/files/file_h');
    assert.equal(r.headers.get('content-type'), 'application/octet-stream');
    assert.match(r.headers.get('content-disposition'), /^attachment;/);
    await r.arrayBuffer();
    // Byte trên đĩa bị mất (xoá tay): 404 thay vì lỗi máy chủ
    fs.rmSync(path.join(s.tep, sha(data)));
    r = await s.req('/api/files/file_v');
    assert.equal(r.status, 404);
    assert.equal((await s.req('/api/files/khong-co')).status, 404);
  } finally { await s.close(); }
});

// ---------- Tải lên theo luồng ----------
test('PUT /api/files theo luồng: 24 MB không đệm (ghi dần ra đĩa, SHA-256 khớp, RSS tăng < 60 MB); tệp tạm không được liệt kê', { skip }, async () => {
  const s = await startServer();
  try {
    const total = 24 * MB;
    const piece = 256 * 1024;
    const hash = crypto.createHash('sha256');
    const rss0 = process.memoryUsage().rss;
    let peak = rss0;
    const o = open(s, 'PUT', '/api/files/file_video', { 'Content-Type': 'video/mp4', 'X-File-Name': encodeURIComponent('Bài nghe 1.mp4'), 'Content-Length': total });
    let sent = 0;
    const pumpTo = async (n) => {
      while (sent < n) {
        const b = crypto.randomBytes(piece);
        hash.update(b);
        await o.write(b);
        sent += piece;
        peak = Math.max(peak, process.memoryUsage().rss);
      }
    };
    await pumpTo(total / 2);
    // Đang nhận: byte đã nằm trên đĩa trong tệp tạm ẩn, kho tệp chưa liệt kê
    const tmp = await until(() => { const t = temps(s.tep); return t.length && fs.statSync(path.join(s.tep, t[0])).size > 0 ? t[0] : null; }, 'tệp tạm có dữ liệu');
    assert.match(tmp, /^\.[0-9a-f]{16}\.part$/);
    assert.deepEqual(await (await s.req('/api/files')).json(), [], 'tệp đang nhận không được liệt kê');
    await pumpTo(total);
    const r = await o.end();
    assert.equal(r.status, 200, r.text);
    peak = Math.max(peak, process.memoryUsage().rss);
    const digest = hash.digest('hex');
    const j = r.json();
    assert.deepEqual([j.sha256, j.size, j.name, j.type], [digest, total, 'Bài nghe 1.mp4', 'video/mp4']);
    assert.ok(peak - rss0 < 60 * MB, `RSS tăng ${((peak - rss0) / MB).toFixed(1)} MB khi nhận 24 MB`);
    assert.equal(fs.statSync(path.join(s.tep, digest)).size, total);
    assert.deepEqual(temps(s.tep), [], 'không còn tệp tạm');
    assert.deepEqual((await (await s.req('/api/files')).json()).map((f) => [f.id, f.size]), [['file_video', total]]);
    // Gửi lại cùng nội dung với id khác: dùng chung byte trên đĩa (khử trùng theo SHA-256)
    const again = await call(s, 'PUT', '/api/files/file_copy', { body: Buffer.from('nhỏ'), headers: { 'Content-Type': 'text/plain' } });
    assert.equal(again.status, 200);
    assert.equal(sha(Buffer.from(await (await s.req('/api/files/file_video')).arrayBuffer())), digest, 'tải về đúng byte');
  } finally { await s.close(); }
});

test('POST /api/inbox theo luồng: tệp đang nhận không hiện trong hộp thư; nhận xong mới có tệp và ghi chú', { skip }, async () => {
  const s = await startServer();
  try {
    copyTools(s.root);
    const data = crypto.randomBytes(3 * MB);
    const day = path.join(s.root, 'content', '_inbox', '2026-10-02');
    const q = `date=2026-10-02&name=${encodeURIComponent('Bài nghe.mp3')}&note=${encodeURIComponent('cô gửi, nghe Part 3')}`;
    const o = open(s, 'POST', `/api/inbox?${q}`, { 'Content-Type': 'audio/mpeg', 'Content-Length': data.length });
    await o.write(data.subarray(0, MB));
    await until(() => temps(day).length, 'tệp tạm trong thư mục ngày');
    assert.match(temps(day)[0], /^\.Bài nghe\.mp3\.[0-9a-f]{16}\.part$/);
    let list = await (await s.req('/api/inbox')).json();
    assert.deepEqual(list.files, [], 'tệp đang nhận dở không được liệt kê');
    await o.write(data.subarray(MB));
    const r = await o.end();
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json(), { ok: true, file: 'content/_inbox/2026-10-02/Bài nghe.mp3' });
    assert.deepEqual(fs.readdirSync(day).sort(), ['Bài nghe.mp3', '_meta.json']);
    assert.ok(fs.readFileSync(path.join(day, 'Bài nghe.mp3')).equals(data));
    list = await (await s.req('/api/inbox')).json();
    assert.deepEqual(list.files.map((x) => [x.name, x.note, x.size]), [['2026-10-02/Bài nghe.mp3', 'cô gửi, nghe Part 3', data.length]]);
  } finally { await s.close(); }
});

test('Client ngắt giữa lúc gửi (PUT, hộp thư): tệp tạm bị xoá, không có tệp dở, máy chủ vẫn chạy', { skip }, async () => {
  const s = await startServer();
  try {
    const o = open(s, 'PUT', '/api/files/f1', { 'Content-Type': 'video/mp4', 'Content-Length': 4 * MB });
    await o.write(Buffer.alloc(256 * 1024, 7));
    await until(() => temps(s.tep).length, 'tệp tạm');
    o.req.destroy();
    await until(() => temps(s.tep).length === 0, 'xoá tệp tạm sau khi client ngắt');
    const day = path.join(s.root, 'content', '_inbox', '2026-10-02');
    const p = open(s, 'POST', '/api/inbox?date=2026-10-02&name=v.mp4', { 'Content-Type': 'video/mp4', 'Content-Length': 4 * MB });
    await p.write(Buffer.alloc(256 * 1024, 7));
    await until(() => temps(day).length, 'tệp tạm trong hộp thư');
    p.req.destroy();
    await until(() => temps(day).length === 0, 'xoá tệp tạm trong hộp thư');
    assert.deepEqual(fs.readdirSync(day), [], 'không có tệp dở, không ghi chú');
    assert.deepEqual(await (await s.req('/api/files')).json(), []);
    assert.equal((await s.req('/api/health')).status, 200);
  } finally { await s.close(); }
});

test('Trần cỡ: 413 trước khi nhận (Content-Length) và giữa chừng (không khai cỡ), tệp tạm bị xoá; âm thanh, video có trần riêng; ổ đầy → 507', { skip }, async () => {
  const s = await startServer({ upload: { limits: { file: 1000, media: 5000 } } });
  try {
    const put = (id, size, type, name = 'tep') => call(s, 'PUT', `/api/files/${id}`, { body: Buffer.alloc(size, 1), headers: { 'Content-Type': type, 'X-File-Name': name } });
    let r = await put('f1', 1500, 'application/pdf');
    assert.equal(r.status, 413);
    assert.match(r.json().error, /lớn hơn 1 KB/);
    assert.equal(r.headers.connection, 'close', 'đóng kết nối thay vì đọc bỏ thân lớn');
    assert.equal((await put('f2', 1500, 'audio/mpeg')).status, 200, 'âm thanh: trần riêng');
    assert.equal((await put('f3', 1500, 'application/octet-stream', 'bai.MKV')).status, 200, 'nhận ra video theo đuôi tệp');
    assert.equal((await put('f4', 6000, 'video/mp4')).status, 413);
    // Không khai Content-Length (Transfer-Encoding: chunked): dừng khi vượt trần, xoá tệp tạm
    const o = open(s, 'PUT', '/api/files/f5', { 'Content-Type': 'text/plain' });
    o.req.on('error', () => {});
    await o.write(Buffer.alloc(800, 1));
    await o.write(Buffer.alloc(800, 1));
    r = await o.response;
    o.req.destroy();
    assert.equal(r.status, 413);
    await until(() => temps(s.tep).length === 0, 'xoá tệp tạm khi vượt trần');
    assert.deepEqual((await (await s.req('/api/files')).json()).map((f) => f.id).sort(), ['f2', 'f3']);
    // Hộp thư: từ chối trước khi tạo thư mục ngày
    r = await call(s, 'POST', '/api/inbox?date=2026-10-02&name=a.pdf', { body: Buffer.alloc(1500), headers: { 'Content-Type': 'application/pdf' } });
    assert.equal(r.status, 413);
    assert.equal(fs.existsSync(path.join(s.root, 'content', '_inbox', '2026-10-02')), false);
    // Phiên chia khúc: cỡ khai vượt trần → 413; khúc vượt phần còn lại → 413
    r = await s.json('/api/upload', { name: 'a.pdf', size: 1001, type: 'application/pdf', target: 'files' });
    assert.equal(r.status, 413);
    r = await s.json('/api/upload', { name: 'a.mkv', size: 4000, target: 'inbox', date: '2026-10-02' });
    assert.equal(r.status, 201);
    r = await s.req(r.headers.get('location'), { method: 'PATCH', body: Buffer.alloc(4001), headers: { 'X-Nhip': '1', 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' } });
    assert.equal(r.status, 413);
  } finally { await s.close(); }
  const t = await startServer({ upload: { freeSpace: () => 1500 } });
  try {
    let r = await call(t, 'PUT', '/api/files/f1', { body: Buffer.alloc(1000), headers: { 'Content-Type': 'application/pdf' } });
    assert.equal(r.status, 507);
    assert.match(r.json().error, /không đủ chỗ trống/);
    assert.equal((await call(t, 'PUT', '/api/files/f2', { body: Buffer.alloc(700), headers: { 'Content-Type': 'application/pdf' } })).status, 200, 'còn ≥ 2 × cỡ tệp');
    r = await call(t, 'POST', '/api/inbox?name=a.pdf', { body: Buffer.alloc(1000) });
    assert.equal(r.status, 507);
    assert.equal((await t.json('/api/upload', { name: 'v.mp4', size: 800, target: 'files' })).status, 507);
    assert.deepEqual(temps(t.tep), []);
  } finally { await t.close(); }
});

// ---------- Tải lên chia khúc ----------
test('Tải lên chia khúc: tạo → PATCH 3 khúc → HEAD → offset sai 409 → finish → có trong kho tệp, SHA-256 đúng', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(200 * 1024 + 123);
    const parts = [data.subarray(0, 100000), data.subarray(100000, 200000), data.subarray(200000)];
    let r = await s.json('/api/upload', { name: 'Bài nghe.mp3', size: data.length, type: 'audio/mpeg', target: 'files', id: 'file_nghe', addedAt: '2026-10-02T08:00:00.000Z' });
    assert.equal(r.status, 201, await r.clone().text());
    const created = await r.json();
    assert.match(created.id, /^[0-9a-f]{32}$/);
    assert.equal(created.offset, 0);
    const at = r.headers.get('location');
    assert.equal(at, `/api/upload/${created.id}`);
    const W = { 'X-Nhip': '1' };
    const patch = (offset, body, headers = {}) => s.req(at, { method: 'PATCH', body, headers: { ...W, 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(offset), ...headers } });
    const finish = () => s.req(`${at}/finish`, { method: 'POST', headers: W });
    r = await patch(0, parts[0]);
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('upload-offset'), '100000');
    r = await patch(100000, parts[1]);
    assert.equal(r.headers.get('upload-offset'), '200000');
    r = await s.req(at, { method: 'HEAD' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('upload-offset'), '200000');
    assert.equal(r.headers.get('upload-length'), String(data.length));
    assert.equal(r.headers.get('cache-control'), 'no-store');
    // Offset sai: 409 kèm offset thật, không ghi gì thêm
    r = await patch(0, parts[0]);
    assert.equal(r.status, 409);
    assert.equal(r.headers.get('upload-offset'), '200000');
    assert.equal((await r.json()).offset, 200000);
    assert.equal((await patch(200000, parts[2], { 'Content-Type': 'application/octet-stream' })).status, 415);
    assert.equal((await s.req(at, { method: 'PATCH', body: parts[2], headers: { ...W, 'Content-Type': 'application/offset+octet-stream' } })).status, 400, 'thiếu Upload-Offset');
    // Chưa đủ byte thì chưa hoàn tất được
    r = await finish();
    assert.equal(r.status, 409);
    assert.equal((await r.json()).offset, 200000);
    r = await patch(200000, parts[2]);
    assert.equal(r.headers.get('upload-offset'), String(data.length));
    assert.equal((await patch(data.length, Buffer.from('x'))).status, 413, 'vượt cỡ đã khai');
    r = await finish();
    assert.equal(r.status, 200, await r.clone().text());
    const meta = await r.json();
    assert.deepEqual([meta.ok, meta.id, meta.name, meta.type, meta.size, meta.sha256, meta.addedAt],
      [true, 'file_nghe', 'Bài nghe.mp3', 'audio/mpeg', data.length, sha(data), '2026-10-02T08:00:00.000Z']);
    // Có trong kho tệp, tải về đúng byte; phiên đã xoá
    assert.deepEqual((await (await s.req('/api/files')).json()).map((f) => [f.id, f.size]), [['file_nghe', data.length]]);
    assert.ok(Buffer.from(await (await s.req('/api/files/file_nghe')).arrayBuffer()).equals(data));
    assert.equal((await s.req(at, { method: 'HEAD' })).status, 404);
    assert.equal((await finish()).status, 404);
    assert.deepEqual(fs.readdirSync(s.up), []);
    // Không gửi id: máy chủ tự đặt; tệp 0 byte hoàn tất ngay
    r = await s.json('/api/upload', { name: 'rong.txt', size: 0, target: 'files' });
    r = await s.req(`${r.headers.get('location')}/finish`, { method: 'POST', headers: W });
    const empty = await r.json();
    assert.match(empty.id, /^file_[\w.-]+$/);
    assert.deepEqual([empty.size, empty.sha256], [0, sha(Buffer.alloc(0))]);
    // Kiểm tra đầu vào
    for (const bad of [{ name: 'a', size: 1, target: 'khac' }, { name: 'a', size: -1, target: 'files' }, { name: 'a', size: 1.5, target: 'files' },
      { name: 'a', size: 1, target: 'inbox', date: '../../x' }, { name: 'a', size: 1, target: 'files', id: '../x' }]) {
      assert.equal((await s.json('/api/upload', bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await s.req('/api/upload', { method: 'POST', body: '{}', headers: { ...W, 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await s.req('/api/upload/0123', { method: 'HEAD' })).status, 404, 'id lạ');
  } finally { await s.close(); }
});

test('Tải lên chia khúc vào hộp thư: tệp và _meta.json như POST /api/inbox, tên trùng thêm -2; phiên dở không hiện trong hộp thư', { skip }, async () => {
  const s = await startServer();
  try {
    const day = path.join(s.root, 'content', '_inbox', '2026-10-02');
    fs.mkdirSync(day, { recursive: true });
    fs.writeFileSync(path.join(day, 'De thi.pdf'), 'bản có sẵn của người học');
    const data = crypto.randomBytes(150000);
    let r = await s.json('/api/upload', { name: 'De thi.pdf', size: data.length, type: 'application/pdf', target: 'inbox', date: '2026-10-02', note: 'cô gửi' });
    assert.equal(r.status, 201);
    const at = r.headers.get('location');
    r = await s.req(at, { method: 'PATCH', body: data.subarray(0, 50000), headers: { 'X-Nhip': '1', 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' } });
    assert.equal(r.status, 204);
    assert.deepEqual(fs.readdirSync(day), ['De thi.pdf'], 'byte của phiên dở nằm ở du-lieu/tep/.upload/, không ở hộp thư');
    r = await s.req(at, { method: 'PATCH', body: data.subarray(50000), headers: { 'X-Nhip': '1', 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '50000' } });
    assert.equal(r.status, 204);
    r = await s.req(`${at}/finish`, { method: 'POST', headers: { 'X-Nhip': '1' } });
    assert.equal(r.status, 200, await r.clone().text());
    assert.deepEqual(await r.json(), { ok: true, file: 'content/_inbox/2026-10-02/De thi-2.pdf' });
    assert.equal(fs.readFileSync(path.join(day, 'De thi.pdf'), 'utf8'), 'bản có sẵn của người học', 'không ghi đè');
    assert.ok(fs.readFileSync(path.join(day, 'De thi-2.pdf')).equals(data));
    const meta = JSON.parse(fs.readFileSync(path.join(day, '_meta.json'), 'utf8'));
    assert.equal(meta.date, '2026-10-02');
    assert.deepEqual(meta.files.map((f) => [f.name, f.size, f.note]), [['De thi-2.pdf', data.length, 'cô gửi']]);
    assert.deepEqual(fs.readdirSync(day).sort(), ['De thi-2.pdf', 'De thi.pdf', '_meta.json'], 'không còn tệp tạm');
    assert.deepEqual(fs.readdirSync(s.up), []);
  } finally { await s.close(); }
});

test('Tải lên chia khúc: cùng bảo vệ như mọi API ghi (Host 421, cookie 401, Origin 403, X-Nhip 403)', { skip }, async () => {
  const s = await startServer();
  try {
    let r = await s.json('/api/upload', { name: 'a.mp4', size: 10, target: 'files' });
    const at = r.headers.get('location');
    const body = JSON.stringify({ name: 'a.mp4', size: 10, target: 'files' });
    assert.equal((await s.req('/api/upload', { method: 'POST', body, headers: { 'Content-Type': 'application/json' } })).status, 403, 'thiếu X-Nhip');
    assert.equal((await s.json('/api/upload', JSON.parse(body), { Origin: 'https://evil.example' })).status, 403, 'Origin lạ');
    assert.equal((await s.json('/api/upload', JSON.parse(body), { Origin: 'null' })).status, 403, 'Origin null (file://, iframe)');
    assert.equal((await fetch(`${s.base}/api/upload`, { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } })).status, 401, 'thiếu cookie');
    const P = { 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' };
    assert.equal((await s.req(at, { method: 'PATCH', body: 'x', headers: P })).status, 403, 'PATCH thiếu X-Nhip');
    assert.equal((await s.req(at, { method: 'PATCH', body: 'x', headers: { ...P, 'X-Nhip': '1', Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetch(s.base + at, { method: 'HEAD' })).status, 401, 'HEAD cũng cần cookie');
    assert.equal((await s.req(at, { method: 'DELETE' })).status, 403, 'DELETE thiếu X-Nhip');
    assert.equal((await s.req(`${at}/finish`, { method: 'POST' })).status, 403, 'finish thiếu X-Nhip');
    assert.equal((await s.req('/api/files/f1', { method: 'PUT', body: 'x' })).status, 403, 'PUT thiếu X-Nhip');
    const host = await new Promise((resolve) => {
      const q = http.request({ host: '127.0.0.1', port: s.port, method: 'PATCH', path: at, headers: { ...P, Host: 'evil.example', Cookie: s.cookie, 'X-Nhip': '1', 'Content-Length': 1 } }, (res) => { res.resume(); resolve(res.statusCode); });
      q.end('x');
    });
    assert.equal(host, 421, 'Host lạ (DNS rebinding)');
    r = await s.req(at, { method: 'HEAD' });
    assert.equal(r.headers.get('upload-offset'), '0', 'không yêu cầu nào bị từ chối ghi được byte');
  } finally { await s.close(); }
});

test('Tối đa 2 phiên cùng nhận khúc (503 kèm Retry-After); huỷ phiên đang nhận; client ngắt giữa khúc thì giữ phần đã nhận, gửi tiếp được', { skip }, async () => {
  const s = await startServer();
  try {
    const full = Buffer.alloc(4 * MB, 2);
    const mk = async () => {
      const r = await s.json('/api/upload', { name: 'v.mp4', size: full.length, type: 'video/mp4', target: 'files' });
      assert.equal(r.status, 201);
      return r.headers.get('location');
    };
    const a = await mk(); const b = await mk(); const c = await mk();
    const part = (at) => path.join(s.up, `${at.split('/').pop()}.part`);
    const P = (offset) => ({ 'X-Nhip': '1', 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': String(offset) });
    const pa = open(s, 'PATCH', a, { ...P(0), 'Content-Length': 2 * MB });
    const pb = open(s, 'PATCH', b, { ...P(0), 'Content-Length': 2 * MB });
    await pa.write(full.subarray(0, 64 * 1024));
    await pb.write(full.subarray(0, 64 * 1024));
    await until(() => fs.statSync(part(a)).size > 0 && fs.statSync(part(b)).size > 0, 'hai phiên đang nhận');
    let r = await s.req(c, { method: 'PATCH', body: full.subarray(0, 10), headers: P(0) });
    assert.equal(r.status, 503, 'phiên thứ ba phải chờ');
    assert.equal(r.headers.get('retry-after'), '2');
    r = await s.req(a, { method: 'PATCH', body: full.subarray(0, 10), headers: P(0) });
    assert.equal(r.status, 409, 'một phiên chỉ nhận một khúc một lúc');
    assert.equal(r.headers.get('upload-offset') !== null, true);
    // Huỷ phiên a đang nhận: yêu cầu PATCH bị ngắt, phiên biến mất, .part bị xoá
    r = await s.req(a, { method: 'DELETE', headers: { 'X-Nhip': '1' } });
    assert.deepEqual(await r.json(), { ok: true });
    assert.equal((await s.req(a, { method: 'HEAD' })).status, 404);
    await until(() => !fs.existsSync(part(a)), 'xoá .part của phiên đã huỷ');
    await assert.rejects(pa.response);
    // Client ngắt giữa khúc (phiên b): phần đã ghi được giữ; hỏi HEAD rồi gửi tiếp từ đó
    pb.req.destroy();
    const resumed = await until(async () => {
      const h = await s.req(b, { method: 'HEAD' });
      const off = Number(h.headers.get('upload-offset'));
      const x = await s.req(b, { method: 'PATCH', body: full.subarray(off), headers: P(off) });
      return x.status === 204 ? off : null; // 409 khi máy chủ chưa xử lý xong khúc bị ngắt
    }, 'gửi tiếp phiên b');
    assert.ok(resumed > 0 && resumed <= 64 * 1024, `giữ ${resumed} byte đã nhận`);
    r = await s.req(`${b}/finish`, { method: 'POST', headers: { 'X-Nhip': '1' } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).sha256, sha(full), 'băm lại đúng sau khi khúc bị ngắt');
    // Hết hai phiên bận: phiên c nhận khúc được
    r = await s.req(c, { method: 'PATCH', body: full.subarray(0, 10), headers: P(0) });
    assert.equal(r.status, 204);
    assert.equal(s.app.server.listening, true);
  } finally { await s.close(); }
});

test('Phiên dở quá 24 giờ bị dọn khi tạo phiên mới và khi máy chủ khởi động lại; tệp tạm cũ cũng vậy, tệp của người học thì không', { skip }, async () => {
  let s = await startServer();
  const dir = s.dir;
  try {
    let r = await s.json('/api/upload', { name: 'cu.mp4', size: 10, target: 'files' });
    const a = r.headers.get('location');
    const ida = a.split('/').pop();
    r = await s.req(a, { method: 'PATCH', body: 'abcde', headers: { 'X-Nhip': '1', 'Content-Type': 'application/offset+octet-stream', 'Upload-Offset': '0' } });
    assert.equal(r.status, 204);
    ago(path.join(s.up, `${ida}.json`), 25);
    ago(path.join(s.up, `${ida}.part`), 25);
    r = await s.json('/api/upload', { name: 'moi.mp4', size: 10, target: 'files' });
    const b = r.headers.get('location');
    const idb = b.split('/').pop();
    assert.equal((await s.req(a, { method: 'HEAD' })).status, 404, 'phiên cũ bị dọn khi tạo phiên mới');
    assert.deepEqual(fs.readdirSync(s.up).sort(), [`${idb}.json`, `${idb}.part`]);
    // Sót lại khi máy chủ bị tắt đột ngột: phiên cũ, tệp tạm cũ (kho tệp, hộp thư)
    const idc = 'c'.repeat(32);
    for (const [f, txt] of [[`${idc}.json`, JSON.stringify({ v: 1, id: idc, name: 'x', size: 1, target: 'files' })], [`${idc}.part`, '']]) {
      fs.writeFileSync(path.join(s.up, f), txt);
      ago(path.join(s.up, f), 30);
    }
    const staleTep = path.join(s.tep, '.0123456789abcdef.part');
    const freshTep = path.join(s.tep, '.fedcba9876543210.part');
    fs.writeFileSync(staleTep, 'x'); ago(staleTep, 25);
    fs.writeFileSync(freshTep, 'x');
    const day = path.join(s.root, 'content', '_inbox', '2026-10-01');
    fs.mkdirSync(day, { recursive: true });
    const staleInbox = path.join(day, '.De thi.pdf.0123456789abcdef.part');
    const learner = [path.join(day, '.ghi-chu.part'), path.join(day, 'De thi.pdf'), path.join(day, 'x.0123456789abcdef.part')];
    for (const f of [staleInbox, ...learner]) { fs.writeFileSync(f, 'x'); ago(f, 48); }
    await s.stop();
    s = await startServer({ dir });
    assert.equal(fs.existsSync(path.join(s.up, `${idc}.json`)), false, 'phiên cũ bị dọn khi khởi động');
    assert.equal(fs.existsSync(path.join(s.up, `${idc}.part`)), false);
    assert.equal(fs.existsSync(staleTep), false, 'tệp tạm cũ trong kho tệp');
    assert.equal(fs.existsSync(freshTep), true, 'tệp tạm mới (có thể đang ghi) được giữ');
    assert.equal(fs.existsSync(staleInbox), false, 'tệp tạm cũ trong hộp thư');
    for (const f of learner) assert.equal(fs.existsSync(f), true, `giữ tệp của người học: ${path.basename(f)}`);
    assert.equal((await s.req(b, { method: 'HEAD' })).status, 200, 'phiên còn hạn vẫn tiếp tục được sau khi khởi động lại');
  } finally { await s.close(); }
});

// ---------- TA.upload (js/core/upload.js) ----------
/** XMLHttpRequest giả: gửi thật tới máy chủ test bằng http.request, phát upload.onprogress; faults: đứt mạng giả. */
function fakeXhr(s, faults = []) {
  const log = [];
  class FakeXHR {
    constructor() { this.upload = {}; this.status = 0; this.responseText = ''; this._h = {}; this._res = null; this._done = false; }
    open(method, url) { this._m = method; this._u = url; }
    setRequestHeader(k, v) { this._h[k] = String(v); }
    getResponseHeader(k) { const v = this._res && this._res.headers[k.toLowerCase()]; return v == null ? null : String(v); }
    abort() {
      if (this._done) return;
      this._done = true;
      if (this._req) this._req.destroy();
      setImmediate(() => this.onabort && this.onabort());
    }
    send(body) {
      const buf = body == null ? Buffer.alloc(0) : typeof body === 'string' ? Buffer.from(body) : body._buf;
      const entry = { method: this._m, url: this._u, headers: { ...this._h }, size: buf.length };
      log.push(entry);
      const fault = faults.find((f) => !f.used && f.match(entry));
      const req = http.request({ host: '127.0.0.1', port: s.port, method: this._m, path: this._u, headers: { ...this._h, Cookie: s.cookie, 'Content-Length': String(buf.length) } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (this._done) return;
          this._done = true;
          this._res = res;
          this.status = res.statusCode;
          this.responseText = Buffer.concat(chunks).toString('utf8');
          if (this.onload) this.onload();
        });
      });
      this._req = req;
      req.on('error', () => { if (this._done) return; this._done = true; if (this.onerror) this.onerror(); });
      let sent = 0;
      const step = () => {
        // Yêu cầu không có thân (HEAD, POST …/finish): đứt ngay, không gửi gì tới máy chủ
        if (fault && buf.length === 0) { fault.used = true; req.destroy(new Error('mạng giả bị đứt')); return; }
        while (sent < buf.length) {
          if (this._done) return;
          if (fault && sent >= fault.after) { fault.used = true; req.destroy(new Error('mạng giả bị đứt')); return; }
          const piece = buf.subarray(sent, Math.min(sent + MB, buf.length));
          sent += piece.length;
          const ok = req.write(piece);
          if (this.upload.onprogress) this.upload.onprogress({ loaded: sent, total: buf.length, lengthComputable: true });
          if (!ok) { req.once('drain', step); return; }
        }
        if (!this._done) req.end();
      };
      step();
    }
  }
  return { FakeXHR, log };
}
/**
 * File giả: name, type, size, slice(a, b) như trình duyệt; byte trong _buf (XMLHttpRequest giả đọc). lastModified: có thì giống File
 * chọn từ ổ đĩa (tệp gửi dở nhớ được để tiếp tục sau khi tải lại trang); không đưa thì giống Blob dựng từ dữ liệu.
 */
const fakeFile = (buf, name, type, lastModified) => ({ name, type, size: buf.length, _buf: buf, ...(lastModified == null ? {} : { lastModified }), slice: (a, b) => ({ size: Math.min(b, buf.length) - a, _buf: buf.subarray(a, b) }) });

/** localStorage trong bộ nhớ: dùng chung cho nhiều lần nạp TA (mỗi lần nạp là một lần "tải lại trang"). */
const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; };

function loadUpload({ XMLHttpRequest = null, mode = 'server', localStorage = { getItem: () => null, setItem() {} } } = {}) {
  const window = { addEventListener() {}, ...(XMLHttpRequest ? { XMLHttpRequest } : {}) };
  const ctx = vm.createContext({ window, console, URL, URLSearchParams, setTimeout, clearTimeout, localStorage, location: { hash: '' } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js', 'js/core/upload.js']) vm.runInContext(read(f), ctx, { filename: f });
  if (mode) window.TA.storage.mode = mode;
  return window.TA;
}

test('TA.upload: nạp được khi không có XMLHttpRequest hoặc khi mở bằng index.html (available() false, send() báo lỗi rõ); trần giống máy chủ', async () => {
  const TA = loadUpload();
  assert.equal(TA.upload.available(), false);
  await assert.rejects(TA.upload.send({ name: 'a.pdf', size: 1 }), /biểu tượng Nhịp TOEIC/);
  assert.equal(loadUpload({ XMLHttpRequest: class {}, mode: null }).upload.available(), false, 'file://: không có máy chủ');
  assert.equal(loadUpload({ XMLHttpRequest: class {} }).upload.available(), true);
  assert.deepEqual(plain(TA.upload.LIMITS), plain(stream.LIMITS));
  assert.equal(TA.upload.CHUNK, 16 * MB);
  for (const [n, t] of [['x.MP4', ''], ['x.mov', ''], ['x.flac', ''], ['x.txt', 'audio/ogg'], ['x.pdf', 'video/webm'], ['x.srt', ''], ['x.pdf', 'application/pdf'], ['', '']]) {
    assert.equal(TA.upload.isMedia(n, t), stream.isMedia(n, t), `${n} ${t}`);
    assert.equal(TA.upload.limitFor(n, t), stream.limitFor(n, t), `${n} ${t}`);
  }
  assert.equal(TA.upload.sizeText(200 * MB), '200 MB');
  assert.equal(TA.upload.sizeText(4096 * MB), '4 GB');
});

test('TA.upload: tệp ≤ 16 MB gửi một lần (kho tệp: PUT /api/files/<id>; hộp thư: POST /api/inbox kèm ghi chú); vượt trần bị chặn trước khi gửi', { skip }, async () => {
  const s = await startServer();
  try {
    const { FakeXHR, log } = fakeXhr(s);
    const TA = loadUpload({ XMLHttpRequest: FakeXHR });
    const pdf = crypto.randomBytes(3 * MB + 7);
    const seen = [];
    let out = plain(await TA.upload.send(fakeFile(pdf, 'Đề thi.pdf', 'application/pdf'), { onProgress: (n, t) => seen.push([n, t]) }));
    assert.equal(out.ok, true);
    assert.match(out.id, /^file_/);
    assert.deepEqual([out.name, out.type, out.size, out.sha256], ['Đề thi.pdf', 'application/pdf', pdf.length, sha(pdf)]);
    assert.equal(log.length, 1);
    assert.deepEqual([log[0].method, log[0].url, log[0].headers['X-Nhip'], log[0].headers['X-File-Name']], ['PUT', `/api/files/${out.id}`, '1', encodeURIComponent('Đề thi.pdf')]);
    assert.deepEqual(seen[0], [0, pdf.length]);
    assert.deepEqual(seen.at(-1), [pdf.length, pdf.length]);
    assert.ok(seen.length > 2 && seen.every(([n, t]) => n >= 0 && n <= t), 'có tiến độ giữa chừng');
    out = plain(await TA.upload.send(fakeFile(Buffer.from('docx giả'), 'BTVN buổi 9.docx', ''), { target: 'inbox', date: '2026-10-02', note: 'cô gửi' }));
    assert.deepEqual(out, { ok: true, file: 'content/_inbox/2026-10-02/BTVN buổi 9.docx' });
    const meta = JSON.parse(fs.readFileSync(path.join(s.root, 'content', '_inbox', '2026-10-02', '_meta.json'), 'utf8'));
    assert.deepEqual(meta.files.map((f) => [f.name, f.note]), [['BTVN buổi 9.docx', 'cô gửi']]);
    // Vượt trần: từ chối ngay, không gửi yêu cầu nào
    const n = log.length;
    await assert.rejects(TA.upload.send({ name: 'scan.pdf', type: 'application/pdf', size: 201 * MB, slice() {} }), /lớn hơn 200 MB/);
    await assert.rejects(TA.upload.send({ name: 'phim.mkv', type: '', size: 5 * 1024 * MB, slice() {} }), /lớn hơn 4 GB/);
    assert.equal(log.length, n);
    // Máy chủ từ chối: lỗi mang thông báo của máy chủ
    await assert.rejects(TA.upload.send(fakeFile(Buffer.from('x'), 'a.txt', 'text/plain'), { target: 'inbox', date: '02-10-2026' }), /ngày phải dạng YYYY-MM-DD/);
  } finally { await s.close(); }
});

test('TA.upload: tệp > 16 MB chia khúc 16 MB; một khúc đứt mạng thì hỏi HEAD rồi gửi tiếp; SHA-256 khớp, tiến độ tới 100%', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(33 * MB);
    const faults = [{ match: (e) => e.method === 'PATCH' && e.headers['Upload-Offset'] === String(16 * MB), after: 4 * MB }];
    const { FakeXHR, log } = fakeXhr(s, faults);
    const TA = loadUpload({ XMLHttpRequest: FakeXHR });
    const seen = [];
    const out = plain(await TA.upload.send(fakeFile(data, 'Bài nghe dài.mp3', 'audio/mpeg'), { onProgress: (n, t) => seen.push([n, t]) }));
    assert.deepEqual([out.ok, out.name, out.size, out.sha256], [true, 'Bài nghe dài.mp3', data.length, sha(data)]);
    assert.match(out.id, /^file_/);
    assert.equal(faults[0].used, true, 'đã giả đứt mạng');
    assert.deepEqual([log[0].method, log[0].url], ['POST', '/api/upload']);
    const head = log.findIndex((e) => e.method === 'HEAD');
    assert.ok(head > 0, 'hỏi HEAD sau khi đứt mạng');
    const next = log[head + 1];
    const off = Number(next.headers['Upload-Offset']);
    assert.equal(next.method, 'PATCH');
    assert.ok(off >= 16 * MB && off <= 20 * MB, `gửi tiếp từ offset máy chủ đã nhận (${off})`);
    const patches = log.filter((e) => e.method === 'PATCH');
    assert.ok(patches.every((e) => e.size <= 16 * MB && e.headers['Content-Type'] === 'application/offset+octet-stream'), 'mỗi khúc ≤ 16 MB');
    assert.match(log.at(-1).url, /^\/api\/upload\/[0-9a-f]{32}\/finish$/);
    assert.deepEqual(seen[0], [0, data.length]);
    assert.deepEqual(seen.at(-1), [data.length, data.length]);
    assert.ok(seen.every(([n, t]) => n >= 0 && n <= t));
    assert.deepEqual(fs.readdirSync(s.up), [], 'phiên đã xoá sau khi hoàn tất');
    assert.deepEqual((await (await s.req('/api/files')).json()).map((f) => [f.id, f.size]), [[out.id, data.length]]);
  } finally { await s.close(); }
});

test('TA.upload: huỷ bằng AbortSignal giữa chừng → AbortError, phiên trên máy chủ bị xoá, hộp thư không có tệp dở', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(20 * MB);
    const { FakeXHR, log } = fakeXhr(s);
    const TA = loadUpload({ XMLHttpRequest: FakeXHR });
    const ctrl = new AbortController();
    await assert.rejects(
      TA.upload.send(fakeFile(data, 'video.mp4', 'video/mp4'), { target: 'inbox', date: '2026-10-02', signal: ctrl.signal, onProgress: (n) => { if (n > 5 * MB) ctrl.abort(); } }),
      (err) => err.name === 'AbortError',
    );
    await until(() => log.some((e) => e.method === 'DELETE') && fs.readdirSync(s.up).length === 0, 'phiên bị xoá trên máy chủ');
    assert.equal(fs.existsSync(path.join(s.root, 'content', '_inbox', '2026-10-02')), false, 'hộp thư không có tệp dở');
    await assert.rejects(TA.upload.send(fakeFile(Buffer.alloc(10), 'a.pdf', 'application/pdf'), { signal: AbortSignal.abort() }), (err) => err.name === 'AbortError');
    // Tệp nhỏ huỷ giữa chừng: máy chủ xoá tệp tạm
    const ctrl2 = new AbortController();
    await assert.rejects(TA.upload.send(fakeFile(crypto.randomBytes(8 * MB), 'b.pdf', 'application/pdf'), { signal: ctrl2.signal, onProgress: (n) => { if (n > 2 * MB) ctrl2.abort(); } }), (err) => err.name === 'AbortError');
    await until(() => temps(s.tep).length === 0, 'xoá tệp tạm của tệp nhỏ bị huỷ');
    assert.deepEqual(await (await s.req('/api/files')).json(), []);
  } finally { await s.close(); }
});

// ---------- TA.upload: tiếp tục sau khi tải lại trang (phiên chia khúc nhớ trong localStorage) ----------
const SAVED = 'nhip-toeic:uploads';
const LAST_MODIFIED = 1700000000000;
const savedOf = (storage) => JSON.parse(storage.getItem(SAVED) || '[]');
/** Phiên dở trên máy chủ: [{ id, size }] (size = byte đã nhận). */
const sessionsOn = (s) => fs.readdirSync(s.up).filter((f) => f.endsWith('.part')).map((f) => ({ id: f.slice(0, -5), size: fs.statSync(path.join(s.up, f)).size }));
/**
 * Lần gửi đầu hỏng hẳn: khúc thứ hai (tệp 16 MB + chút) đứt mạng sau nửa MB, và HEAD thử lại cũng đứt (đóng cửa sổ Nhip.cmd, máy ngủ):
 * send() báo lỗi mất kết nối, phiên dở nằm lại trên máy chủ (đã có trọn khúc đầu 16 MB và một phần khúc hai), mã phiên nằm lại trong localStorage.
 */
async function dieMidway(s, storage, file, opts) {
  const faults = [{ match: (e) => e.method === 'PATCH' && e.headers['Upload-Offset'] === String(16 * MB), after: MB / 2 }, { match: (e) => e.method === 'HEAD' }];
  const { FakeXHR } = fakeXhr(s, faults);
  const TA = loadUpload({ XMLHttpRequest: FakeXHR, localStorage: storage });
  await assert.rejects(TA.upload.send(file, opts), (err) => err.network === true && /Mất kết nối/.test(err.message));
  assert.ok(faults.every((f) => f.used), 'đã giả đứt cả khúc lẫn HEAD thử lại');
  await wait(250); // máy chủ xử lý nốt yêu cầu bị ngắt giữa chừng
}
/** "Tải lại trang": nạp lại TA với XMLHttpRequest mới, localStorage còn nguyên. */
const reload = (s, storage) => { const x = fakeXhr(s); return { ...x, TA: loadUpload({ XMLHttpRequest: x.FakeXHR, localStorage: storage }) }; };

test('TA.upload: tải lại trang giữa chừng rồi chọn lại đúng tệp → HEAD hỏi máy chủ nhận tới đâu, gửi tiếp từ đó (không tạo phiên mới); SHA-256 khớp; xong thì quên phiên', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 12345);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02', note: 'video buổi 9' };
    await dieMidway(s, storage, fakeFile(data, 'bai-nghe.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const [live] = sessionsOn(s);
    assert.ok(live && live.size >= 16 * MB && live.size < data.length, `máy chủ giữ phần đã nhận: trọn khúc đầu và một phần khúc hai (${live && live.size} byte)`);
    assert.equal(savedOf(storage).length, 1);
    assert.equal(savedOf(storage)[0].id, live.id, 'localStorage nhớ đúng mã phiên của máy chủ');

    const { TA, log } = reload(s, storage);
    const seen = [];
    const resumed = [];
    const out = plain(await TA.upload.send(fakeFile(data, 'bai-nghe.mp3', 'audio/mpeg', LAST_MODIFIED), { ...opts, onProgress: (n, t) => seen.push([n, t]), onResume: (n, t) => resumed.push([n, t]) }));
    assert.deepEqual([log[0].method, log[0].url], ['HEAD', `/api/upload/${live.id}`], 'hỏi vị trí trước khi gửi');
    assert.equal(log.some((e) => e.method === 'POST' && e.url === '/api/upload'), false, 'không tạo phiên mới');
    assert.equal(log.find((e) => e.method === 'PATCH').headers['Upload-Offset'], String(live.size), 'gửi tiếp đúng từ chỗ máy chủ đã nhận');
    assert.deepEqual(plain(resumed), [[live.size, data.length]]);
    assert.deepEqual(seen[0], [0, data.length]);
    assert.deepEqual(seen[1], [live.size, data.length], 'thanh tiến độ nhảy tới chỗ đã gửi');
    assert.deepEqual(seen.at(-1), [data.length, data.length]);
    assert.ok(seen.every(([n, t]) => n >= 0 && n <= t));
    assert.deepEqual([out.ok, out.file], [true, 'content/_inbox/2026-10-02/bai-nghe.mp3']);
    assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data), 'tệp ghép đủ, đúng từng byte');
    assert.deepEqual(fs.readdirSync(s.up), [], 'phiên đã xoá sau khi hoàn tất');
    assert.deepEqual(savedOf(storage), [], 'xong thì quên phiên');
  } finally { await s.close(); }
});

test('TA.upload: tiếp tục vào kho tệp (target files): kết quả mang id đã khai ở lần gửi đầu, không phải id mới của lần chọn lại', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 99);
    const storage = memStorage();
    await dieMidway(s, storage, fakeFile(data, 'phim.mp4', 'video/mp4', LAST_MODIFIED), { target: 'files', id: 'file_lan_dau' });
    const { TA, log } = reload(s, storage);
    const out = plain(await TA.upload.send(fakeFile(data, 'phim.mp4', 'video/mp4', LAST_MODIFIED), { target: 'files', id: 'file_lan_hai' }));
    assert.equal(log[0].method, 'HEAD');
    assert.equal(log.some((e) => e.method === 'POST' && e.url === '/api/upload'), false);
    assert.deepEqual([out.ok, out.id, out.size, out.sha256], [true, 'file_lan_dau', data.length, sha(data)]);
    assert.deepEqual((await (await s.req('/api/files')).json()).map((f) => f.id), ['file_lan_dau']);
    assert.deepEqual(savedOf(storage), []);
  } finally { await s.close(); }
});

test('TA.upload: phiên đã nhớ mà máy chủ không còn (hết hạn 24 giờ, đã dọn: 404) → HEAD rồi gửi lại từ đầu bằng phiên mới', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 1);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02', note: '' };
    await dieMidway(s, storage, fakeFile(data, 'het-han.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const [old] = sessionsOn(s);
    for (const f of fs.readdirSync(s.up)) fs.rmSync(path.join(s.up, f)); // máy chủ đã dọn
    const { TA, log } = reload(s, storage);
    const resumed = [];
    const out = plain(await TA.upload.send(fakeFile(data, 'het-han.mp3', 'audio/mpeg', LAST_MODIFIED), { ...opts, onResume: (n) => resumed.push(n) }));
    assert.deepEqual(log.slice(0, 2).map((e) => `${e.method} ${e.url}`), [`HEAD /api/upload/${old.id}`, 'POST /api/upload'], 'HEAD (404) rồi tạo phiên mới');
    assert.equal(log[2].method, 'PATCH');
    assert.equal(log[2].headers['Upload-Offset'], '0', 'gửi từ đầu');
    assert.deepEqual(resumed, []);
    assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data));
    assert.deepEqual([fs.readdirSync(s.up), savedOf(storage)], [[], []]);
  } finally { await s.close(); }
});

test('TA.upload: mục nhớ quá 24 giờ (hạn giữ phiên của máy chủ) bị bỏ, không hỏi máy chủ; mục mới ghi giờ lúc gửi', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 1);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02' };
    await dieMidway(s, storage, fakeFile(data, 'qua-han.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const before = savedOf(storage)[0].at;
    storage.setItem(SAVED, JSON.stringify(savedOf(storage).map((e) => ({ ...e, at: Date.now() - 25 * 3600 * 1000 }))));
    const { TA, log } = reload(s, storage);
    const out = plain(await TA.upload.send(fakeFile(data, 'qua-han.mp3', 'audio/mpeg', LAST_MODIFIED), opts));
    assert.deepEqual([log[0].method, log[0].url], ['POST', '/api/upload'], 'không có HEAD nào');
    assert.equal(log.find((e) => e.method === 'PATCH').headers['Upload-Offset'], '0');
    assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data));
    assert.ok(before > Date.now() - 60000, 'mục nhớ ghi giờ lúc gửi');
    assert.deepEqual(savedOf(storage), []);
  } finally { await s.close(); }
});

test('TA.upload: chỉ tiếp tục đúng tệp và đúng đích: khác ngày, ghi chú, tên, cỡ hay lastModified thì gửi bằng phiên mới và giữ nguyên phiên dở của tệp kia', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 5);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02', note: 'ghi chú gốc' };
    await dieMidway(s, storage, fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const [live] = sessionsOn(s);
    const variants = [
      ['khác ngày', fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), { ...opts, date: '2026-10-03' }],
      ['khác ghi chú', fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), { ...opts, note: 'ghi chú khác' }],
      ['khác lastModified', fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED + 1), opts],
      ['khác tên', fakeFile(data, 'bai-khac.mp3', 'audio/mpeg', LAST_MODIFIED), opts],
      ['khác cỡ', fakeFile(Buffer.concat([data, Buffer.from('x')]), 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), opts],
      ['gửi vào kho tệp thay vì hộp thư', fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), { target: 'files' }],
    ];
    for (const [label, file, o] of variants) {
      const { TA, log } = reload(s, storage);
      const out = plain(await TA.upload.send(file, o));
      assert.deepEqual([label, log[0].method, log[0].url], [label, 'POST', '/api/upload'], `${label}: tạo phiên mới, không hỏi phiên dở`);
      assert.equal(out.ok, true, label);
      assert.deepEqual(sessionsOn(s), [live], `${label}: phiên dở của tệp kia còn nguyên`);
      assert.deepEqual(savedOf(storage).map((e) => e.id), [live.id], `${label}: chỉ còn mã phiên dở của tệp kia`);
    }
    // Và đúng tệp, đúng đích thì vẫn tiếp tục được
    const { TA, log } = reload(s, storage);
    await TA.upload.send(fakeFile(data, 'bai.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    assert.equal(log[0].url, `/api/upload/${live.id}`);
    assert.deepEqual(fs.readdirSync(s.up), []);
  } finally { await s.close(); }
});

test('TA.upload: máy chủ đã nhận đủ byte mà /finish chưa tới nơi → lần sau chỉ HEAD rồi finish, không gửi lại byte nào', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 7);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02' };
    const faults = [{ match: (e) => e.method === 'POST' && /\/finish$/.test(e.url) }];
    const first = fakeXhr(s, faults);
    await assert.rejects(loadUpload({ XMLHttpRequest: first.FakeXHR, localStorage: storage }).upload.send(fakeFile(data, 'xong-gan-het.mp3', 'audio/mpeg', LAST_MODIFIED), opts), (err) => err.network === true);
    assert.equal(faults[0].used, true);
    await wait(150);
    assert.deepEqual(sessionsOn(s).map((x) => x.size), [data.length], 'máy chủ có đủ byte, chưa hoàn tất');
    const { TA, log } = reload(s, storage);
    const resumed = [];
    const out = plain(await TA.upload.send(fakeFile(data, 'xong-gan-het.mp3', 'audio/mpeg', LAST_MODIFIED), { ...opts, onResume: (n, t) => resumed.push([n, t]) }));
    assert.deepEqual(log.map((e) => e.method), ['HEAD', 'POST'], 'không có khúc PATCH nào');
    assert.match(log[1].url, /\/finish$/);
    assert.deepEqual(plain(resumed), [[data.length, data.length]]);
    assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data));
    assert.deepEqual([fs.readdirSync(s.up), savedOf(storage)], [[], []]);
  } finally { await s.close(); }
});

test('TA.upload: huỷ thì quên phiên (máy chủ cũng xoá); lần chọn lại sau đó gửi từ đầu', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(20 * MB);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02' };
    const ctrl = new AbortController();
    const first = reload(s, storage);
    await assert.rejects(first.TA.upload.send(fakeFile(data, 'huy.mp4', 'video/mp4', LAST_MODIFIED), { ...opts, signal: ctrl.signal, onProgress: (n) => { if (n > 5 * MB) ctrl.abort(); } }), (err) => err.name === 'AbortError');
    await until(() => first.log.some((e) => e.method === 'DELETE') && fs.readdirSync(s.up).length === 0, 'phiên bị xoá trên máy chủ');
    assert.deepEqual(savedOf(storage), [], 'huỷ thì quên');
    const { TA, log } = reload(s, storage);
    await TA.upload.send(fakeFile(data, 'huy.mp4', 'video/mp4', LAST_MODIFIED), opts);
    assert.deepEqual([log[0].method, log[0].url], ['POST', '/api/upload']);
    assert.equal(log.find((e) => e.method === 'PATCH').headers['Upload-Offset'], '0');
  } finally { await s.close(); }
});

test('TA.upload: không có chỗ nhớ (localStorage bị chặn, chứa chữ hỏng hay mã lạ, Blob không có lastModified) thì vẫn gửi được như trước, chỉ không tiếp tục được', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 3);
    const opts = { target: 'inbox', date: '2026-10-02' };
    const sendWith = async (storage, name, lastModified) => {
      const { TA, log } = reload(s, storage);
      const out = plain(await TA.upload.send(fakeFile(data, name, 'audio/mpeg', lastModified), opts));
      assert.deepEqual([log[0].method, log[0].url], ['POST', '/api/upload'], name);
      assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data), name);
      return log;
    };
    // localStorage ném lỗi ở mọi lần đọc, ghi (cửa sổ riêng tư, chặn dữ liệu trang)
    await sendWith({ getItem() { throw new Error('bị chặn'); }, setItem() { throw new Error('bị chặn'); } }, 'chan.mp3', LAST_MODIFIED);
    // Chữ không phải JSON, và mục có mã phiên không đúng dạng (không bao giờ ghép vào đường dẫn)
    const broken = memStorage();
    broken.setItem(SAVED, 'không phải JSON');
    await sendWith(broken, 'hong.mp3', LAST_MODIFIED);
    const odd = memStorage();
    odd.setItem(SAVED, JSON.stringify([{ fp: '["inbox","la.mp3"]', id: '../../etc/passwd', at: Date.now() }, { fp: 1, id: 'a'.repeat(32), at: Date.now() }, null, 'x']));
    await sendWith(odd, 'la.mp3', LAST_MODIFIED);
    assert.deepEqual(savedOf(odd), [], 'mục lạ bị bỏ khi ghi lại');
    // Blob dựng từ dữ liệu (không có lastModified): không nhớ phiên nào, kể cả khi đứt mạng
    const storage = memStorage();
    await dieMidway(s, storage, fakeFile(data, 'blob.mp3', 'audio/mpeg'), opts);
    assert.deepEqual(savedOf(storage), []);
    await sendWith(storage, 'blob.mp3');
  } finally { await s.close(); }
});

test('TA.upload: mã đã nhớ trỏ tới phiên khác cỡ (không phải tệp này) → bỏ mục nhớ, gửi bằng phiên mới và không đụng phiên kia', { skip }, async () => {
  const s = await startServer();
  try {
    const data = crypto.randomBytes(17 * MB + 11);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02' };
    await dieMidway(s, storage, fakeFile(data, 'a.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const foreign = await (await s.json('/api/upload', { name: 'khac.mp3', size: 5000, type: 'audio/mpeg', target: 'files' })).json();
    storage.setItem(SAVED, JSON.stringify(savedOf(storage).map((e) => ({ ...e, id: foreign.id }))));
    const { TA, log } = reload(s, storage);
    const out = plain(await TA.upload.send(fakeFile(data, 'a.mp3', 'audio/mpeg', LAST_MODIFIED), opts));
    assert.deepEqual(log.slice(0, 2).map((e) => `${e.method} ${e.url}`), [`HEAD /api/upload/${foreign.id}`, 'POST /api/upload']);
    assert.equal(sha(fs.readFileSync(path.join(s.root, out.file))), sha(data));
    assert.ok(sessionsOn(s).some((x) => x.id === foreign.id), 'phiên của tệp khác còn nguyên');
    assert.deepEqual(savedOf(storage), []);
  } finally { await s.close(); }
});

test('TA.upload: máy chủ khởi động lại giữa chừng → phiên còn trên đĩa nên tiếp tục được (SHA-256 băm lại lúc finish); mã thông báo sai (401) thì báo tải lại trang và giữ nguyên mục nhớ lẫn phiên', { skip }, async () => {
  const s = await startServer();
  let s2 = null;
  try {
    const data = crypto.randomBytes(17 * MB + 21);
    const storage = memStorage();
    const opts = { target: 'inbox', date: '2026-10-02' };
    await dieMidway(s, storage, fakeFile(data, 'khoi-dong-lai.mp3', 'audio/mpeg', LAST_MODIFIED), opts);
    const [live] = sessionsOn(s);
    await s.stop(); // đóng cửa sổ Nhip.cmd rồi mở lại: cổng mới, cùng thư mục dữ liệu (mã thông báo nằm trong du-lieu/.token nên vẫn dùng được)
    s2 = await startServer({ dir: s.dir });
    // Trang mang mã thông báo không còn đúng (đổi thư mục dữ liệu, xoá .token): 401, không mất gì
    const stale = reload({ port: s2.port, cookie: `nhip_token=${'0'.repeat(64)}` }, storage);
    await assert.rejects(stale.TA.upload.send(fakeFile(data, 'khoi-dong-lai.mp3', 'audio/mpeg', LAST_MODIFIED), opts), (err) => err.status === 401 && /tải lại trang/.test(err.message));
    assert.deepEqual(savedOf(storage).map((e) => e.id), [live.id], '401: giữ mục nhớ');
    assert.deepEqual(sessionsOn(s2), [live], '401: không xoá phiên');
    // Trang đúng mã thông báo: tiếp tục từ chỗ cũ
    const { TA, log } = reload(s2, storage);
    const out = plain(await TA.upload.send(fakeFile(data, 'khoi-dong-lai.mp3', 'audio/mpeg', LAST_MODIFIED), opts));
    assert.equal(log[0].url, `/api/upload/${live.id}`);
    assert.equal(log.find((e) => e.method === 'PATCH').headers['Upload-Offset'], String(live.size));
    assert.equal(sha(fs.readFileSync(path.join(s2.root, out.file))), sha(data));
    assert.deepEqual([fs.readdirSync(s2.up), savedOf(storage)], [[], []]);
  } finally { if (s2) await s2.close(); else await s.close(); }
});

// ---------- Trang "Gửi tài liệu" ----------
test('Trang Gửi tài liệu: vẽ được ở chế độ máy chủ (trần 4 GB âm thanh, video; chỗ hiện tiến độ) và khi mở bằng index.html (hướng dẫn chép tay)', () => {
  const files = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
    'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/upload.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js',
    'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/stats.js', 'js/domain/seed.js', 'js/features/shared/views.js', 'js/features/upload-ai.js', 'js/features/upload-find.js', 'js/features/upload.js'];
  const listeners = [];
  const window = { addEventListener: (type) => listeners.push(type), TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' } });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const page = TA.registry.pages().find((p) => p.id === 'upload');
  const state = TA.seed.build('2026-10-02');
  TA.storage.mode = 'server';
  let out = String(page.render({ state }));
  assert.match(out, /Tối đa 4 GB mỗi tệp âm thanh, video; 200 MB với tệp khác/);
  assert.match(out, /data-jobs/);
  assert.match(out, /data-upload-form/);
  assert.ok(listeners.includes('beforeunload'), 'hỏi lại khi đóng tab lúc đang gửi');
  TA.storage.mode = undefined;
  out = String(page.render({ state }));
  assert.doesNotMatch(out, /data-upload-form/);
  assert.match(out, /biểu tượng <strong>Nhịp TOEIC<\/strong>/);
});
