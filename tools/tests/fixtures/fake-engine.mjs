/**
 * Bộ máy giả cho tools/tests/engine.test.mjs: giữ đúng giao kèo của `toeic-app serve --engine --exit-on-stdin-close`
 * (khoá TOEIC_ENGINE_KEY ≥ 32 ký tự, một dòng JSON sẵn sàng, cần X-Engine-Key, từ chối Origin, tắt khi stdin đóng).
 * FAKE_ENGINE_MODE: ok (mặc định) | die (thoát trước khi sẵn sàng) | hang (không bao giờ sẵn sàng) | garbage (dòng lạ).
 * Đường: /api/exit (thoát mã 1), /api/hang (không bao giờ trả lời), /api/page (trả HTML kèm Set-Cookie), còn lại trả lại yêu cầu dưới dạng JSON.
 */
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';

const key = process.env.TOEIC_ENGINE_KEY || '';
const mode = process.env.FAKE_ENGINE_MODE || 'ok';
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
if (key.length < 32) { console.error('TOEIC_ENGINE_KEY must hold a key of at least 32 characters'); process.exit(2); }
if (mode === 'die') { console.error('Traceback: không nạp được model'); process.exit(3); }
if (mode === 'garbage') process.stdout.write('xin chào\n');
const log = (line) => { if (process.env.FAKE_ENGINE_LOG) fs.appendFileSync(process.env.FAKE_ENGINE_LOG, `${line}\n`); };
let active = 0, maxActive = 0;
function clip(req, res, raw) {
  let j = {};
  try { j = JSON.parse(raw); } catch { /* để trống */ }
  const name = String(j.path || '').split(/[\\/]/).pop(); // Windows gửi đường dẫn dùng dấu \
  const reply = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const detail = (status, code, message) => reply(status, { detail: { code, message } });
  if (name === 'model.wav') return detail(409, 'model_missing', 'Chưa có mô hình nghe chữ trên máy (khoảng 484 MB). Máy chưa tải gì cả.');
  if (name === 'long.wav') return detail(413, 'too_long', 'Đoạn này dài hơn 4 phút nên máy không chép.');
  if (name === 'quiet.wav') return detail(422, 'no_speech', 'Máy không nghe thấy tiếng nói trong đoạn này.');
  if (name === 'cu.wav') return reply(404, { detail: 'Not Found' }); // bộ máy bản cũ chưa có tuyến này
  if (name === 'boom.wav') return reply(500, { detail: 'hỏng' });
  active += 1; maxActive = Math.max(maxActive, active);
  log(`root ${process.env.NHIP_MEDIA_ROOT || ''}`);
  log(`start ${name} ${raw}`);
  let done = false;
  res.on('close', () => { if (!done) { active -= 1; log(`closed ${name}`); } });
  const wait = name === 'hang.wav' ? 600000 : Number(process.env.FAKE_ENGINE_CLIP_MS || 120);
  setTimeout(() => {
    if (res.destroyed) return;
    done = true; active -= 1; log(`end ${name}`);
    reply(200, { text: `Fake text of ${name}.\nSecond line.`, seconds: 3.5, model: 'small', maxActive, mediaRoot: process.env.NHIP_MEDIA_ROOT || '', echo: j });
  }, wait).unref();
}
if (mode === 'ok') {
  const server = http.createServer((req, res) => {
    if (req.headers['x-engine-key'] !== key) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"detail":"thiếu khoá"}'); return; }
    if (req.headers.origin !== undefined) { res.writeHead(403); res.end(); return; }
    const hash = crypto.createHash('sha256');
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; hash.update(c); chunks.push(c); });
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/exit') { res.end('{}'); setTimeout(() => process.exit(1), 20); return; }
      // Bộ máy treo: nhận yêu cầu mà không bao giờ trả lời (máy chủ Nhịp phải tự cắt sau proxyIdleMs, trả 504)
      if (url.pathname === '/api/hang') return;
      // Như bộ máy thật: busy khi đang phân tích, chấm bài (FAKE_ENGINE_BUSY=1); máy chủ Nhịp --tu-tat hỏi trước khi tự tắt
      if (url.pathname === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ app: 'toeic-grader', version: 'gia', busy: process.env.FAKE_ENGINE_BUSY === '1' })); return; }
      if (url.pathname === '/api/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'x=1' }); res.end('<script>alert(1)</script>'); return; }
      // POST /api/exam/transcribe-clip (C3-12): trả lời theo tên tệp; FAKE_ENGINE_LOG ghi lại việc đã chạy, đã bị ngắt
      if (url.pathname === '/api/exam/transcribe-clip') return clip(req, res, body);
      res.writeHead(201, { 'content-type': 'application/json', 'x-from': 'engine' });
      res.end(JSON.stringify({ method: req.method, path: url.pathname, query: url.search, headers: req.headers, size, sha: hash.digest('hex'), pid: process.pid, dataDir: process.env.TOEIC_DATA_DIR || '' }));
    });
  });
  server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ engine: 'ready', port: server.address().port, version: '9.9.9-gia' })}\n`));
}
