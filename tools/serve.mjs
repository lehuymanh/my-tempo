#!/usr/bin/env node
/**
 * Máy chủ tĩnh cho phát triển (không bắt buộc — ứng dụng chạy được bằng cách mở index.html).
 * Tắt cache để luôn thấy mã mới nhất.   node tools/serve.mjs [cổng]   (mặc định 5173)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/content.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.pdf': 'application/pdf', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg',
  '.aac': 'audio/aac', '.opus': 'audio/ogg', '.oga': 'audio/ogg', '.webm': 'audio/webm', '.flac': 'audio/flac', '.mp4': 'video/mp4',
  '.avif': 'image/avif', '.bmp': 'image/bmp',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

const port = Number(process.argv[2] || process.env.PORT || 5173);

http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; } // %-mã lỗi
  let file = path.join(ROOT, url === '/' ? 'index.html' : url);
  // So với ROOT + dấu phân cách, để thư mục "Toeic-khac" cạnh dự án không đọc được
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(buf);
  });
}).listen(port, '127.0.0.1', () => {
  console.log(`Nhịp đang chạy tại http://localhost:${port}  (Ctrl+C để dừng)`);
});
