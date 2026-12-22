#!/usr/bin/env node
/**
 * Máy chủ tĩnh cho phát triển (không bắt buộc — ứng dụng chạy được bằng cách mở index.html).
 * Tắt cache để luôn thấy mã mới nhất.   node tools/serve.mjs [cổng]   (mặc định 5173)
 *
 * Chỉ nghe 127.0.0.1 và chỉ phục vụ phần công khai của dự án, cùng danh sách với máy chủ thật (tools/lib/public.mjs):
 * không bao giờ du-lieu/, .tmp/, tools/, content/sessions/, .claude/, .git/. Host phải là 127.0.0.1/localhost đúng cổng
 * (421), để trang lạ đổi DNS về 127.0.0.1 (DNS rebinding) không đọc được gì (docs/bao-cao-pentest-2026-12-10.md F-01).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './lib/content.mjs';
import { TYPES, isPublicPath, SECURITY_HEADERS, APP_CSP, allowedHosts, ACTIVE_MIME } from './lib/public.mjs';

/** Tạo máy chủ (chưa nghe). opts: { root, port }: port là cổng sẽ nghe, để kiểm Host (0: lấy cổng thật sau listen, cho test). */
export function createStaticServer({ root = ROOT, port = 5173 } = {}) {
  let hosts = port ? allowedHosts(port) : null;
  let rootReal = root;
  try { rootReal = fs.realpathSync.native(root); } catch { /* giữ root */ }
  const text = (res, status, body) => res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS }).end(body);
  const server = http.createServer((req, res) => {
    hosts ||= allowedHosts(server.address().port);
    if (!hosts.has(String(req.headers.host || '').toLowerCase())) { text(res, 421, 'Host không hợp lệ'); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { text(res, 405, 'chỉ GET'); return; }
    let rel;
    try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html'; } catch { text(res, 400, '400'); return; } // %-mã lỗi
    if (rel.endsWith('/')) rel += 'index.html';
    if (!isPublicPath(rel)) { text(res, 404, '404'); return; }
    let file = path.resolve(root, rel);
    // Liên kết tượng trưng trỏ ra ngoài phần công khai: không phục vụ (như tools/server.mjs)
    try {
      const real = fs.realpathSync.native(file);
      if (!real.startsWith(rootReal + path.sep) || !isPublicPath(path.relative(rootReal, real).split(path.sep).join('/'))) { text(res, 404, '404'); return; }
      file = real;
    } catch { text(res, 404, '404'); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { text(res, 404, '404'); return; }
      const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...SECURITY_HEADERS };
      if (rel === 'index.html') headers['Content-Security-Policy'] = APP_CSP;
      // Tệp người khác soạn trong tai-lieu/: SVG, HTML, XML/TTML không chạy script cùng nguồn với ứng dụng
      if (rel.startsWith('tai-lieu/') && ACTIVE_MIME.test(headers['Content-Type'])) headers['Content-Security-Policy'] = 'sandbox';
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });
  return server;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  const port = Number(process.argv[2] || process.env.PORT || 5173);
  createStaticServer({ port }).listen(port, '127.0.0.1', () => {
    console.log(`Nhịp (máy chủ tĩnh, không SQLite) đang chạy tại http://localhost:${port}  (Ctrl+C để dừng)`);
  });
}
