/**
 * Bộ máy giả cho tools/tests/engine.test.mjs: giữ đúng giao kèo của `toeic-app serve --engine --exit-on-stdin-close`
 * (khoá TOEIC_ENGINE_KEY ≥ 32 ký tự, một dòng JSON sẵn sàng, cần X-Engine-Key, từ chối Origin, tắt khi stdin đóng).
 * FAKE_ENGINE_MODE: ok (mặc định) | die (thoát trước khi sẵn sàng) | hang (không bao giờ sẵn sàng) | garbage (dòng lạ).
 * Đường: /api/exit (thoát mã 1), /api/hang (không bao giờ trả lời), /api/page (trả HTML kèm Set-Cookie), còn lại trả lại yêu cầu dưới dạng JSON.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const key = process.env.TOEIC_ENGINE_KEY || '';
const mode = process.env.FAKE_ENGINE_MODE || 'ok';
process.stdin.on('end', () => process.exit(0));
process.stdin.resume();
if (key.length < 32) { console.error('TOEIC_ENGINE_KEY must hold a key of at least 32 characters'); process.exit(2); }
if (mode === 'die') { console.error('Traceback: không nạp được model'); process.exit(3); }
if (mode === 'garbage') process.stdout.write('xin chào\n');
if (mode === 'ok') {
  const server = http.createServer((req, res) => {
    if (req.headers['x-engine-key'] !== key) { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"detail":"thiếu khoá"}'); return; }
    if (req.headers.origin !== undefined) { res.writeHead(403); res.end(); return; }
    const hash = crypto.createHash('sha256');
    let size = 0;
    req.on('data', (c) => { size += c.length; hash.update(c); });
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/api/exit') { res.end('{}'); setTimeout(() => process.exit(1), 20); return; }
      // Bộ máy treo: nhận yêu cầu mà không bao giờ trả lời (máy chủ Nhịp phải tự cắt sau proxyIdleMs, trả 504)
      if (url.pathname === '/api/hang') return;
      // Như bộ máy thật: busy khi đang phân tích, chấm bài (FAKE_ENGINE_BUSY=1); máy chủ Nhịp --tu-tat hỏi trước khi tự tắt
      if (url.pathname === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ app: 'toeic-grader', version: 'gia', busy: process.env.FAKE_ENGINE_BUSY === '1' })); return; }
      if (url.pathname === '/api/page') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'x=1' }); res.end('<script>alert(1)</script>'); return; }
      res.writeHead(201, { 'content-type': 'application/json', 'x-from': 'engine' });
      res.end(JSON.stringify({ method: req.method, path: url.pathname, query: url.search, headers: req.headers, size, sha: hash.digest('hex'), pid: process.pid, dataDir: process.env.TOEIC_DATA_DIR || '' }));
    });
  });
  server.listen(0, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ engine: 'ready', port: server.address().port, version: '9.9.9-gia' })}\n`));
}
