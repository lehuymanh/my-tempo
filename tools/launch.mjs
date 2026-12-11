#!/usr/bin/env node
/**
 * Trình mở Nhịp: biểu tượng "Nhịp TOEIC" (lối tắt Desktop, Start Menu trên Windows; ứng dụng trong Launchpad trên macOS) và
 * Nhip.cmd gọi tệp này. Bấm là mở, không cửa sổ dòng lệnh nào ở lại.
 *   node tools/launch.mjs [--khong-mo] [--tu-tat <giây>] [--port <cổng>]
 *
 * 1. Nhịp của thư mục này đang chạy (cổng trong du-lieu/.cong, /api/health trả lời với mã thông báo du-lieu/.token): chỉ mở
 *    trình duyệt.
 * 2. Chưa chạy: chạy `tools/server.mjs --tu-tat` ẩn, tách khỏi trình mở (nhật ký du-lieu/nhat-ky/may-chu.log), chờ máy chủ
 *    trả lời, mở trình duyệt, thoát. Máy chủ tự tắt khi không còn trang Nhịp nào mở (tools/server.mjs AUTO_EXIT_S giây) và
 *    bộ máy Nói & Viết rảnh, nên không chạy mãi.
 * 3. Cổng 5180 đang bị chương trình khác (hay một bản Nhịp khác) dùng: dùng cổng trống tiếp theo, tới 5189.
 * Lỗi: hộp thoại của hệ điều hành kèm vài dòng cuối nhật ký (tools/lib/dialog.mjs).
 * --khong-mo: không mở trình duyệt (kiểm thử). --tu-tat <giây>: chuyển cho máy chủ (kiểm thử dùng số nhỏ).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alert } from './lib/dialog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'du-lieu');
const APP_ID = 'nhip-toeic';
const FIRST_PORT = 5180, LAST_PORT = 5189;
// Hộp thoại lỗi tự đóng sau ngần này: trình mở không được nằm chờ mãi (giữ khoá tệp chạy và thư mục cài) khi không ai bấm OK
const ALERT_MS = 10 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = String(argv[i]).replace(/^--/, '');
    if (k === 'khong-mo') out[k] = true;
    else if (k === 'tu-tat' || k === 'port') out[k] = argv[++i];
  }
  return out;
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** 'nhip': Nhịp của thư mục này; 'khac': cổng có chương trình khác (kể cả Nhịp của thư mục khác); 'trong': không ai nghe. */
export async function probe(port, token) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: token ? { cookie: `nhip_token=${token}` } : {}, signal: AbortSignal.timeout(1500) });
    if (r.status !== 200) return 'khac';
    const j = await r.json().catch(() => ({}));
    return j.app === APP_ID ? 'nhip' : 'khac';
  } catch { return 'trong'; }
}

export function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* bỏ qua */ }
}

function logTail(file, n = 8) {
  return readText(file).split(/\r?\n/).filter((l) => l && !/ExperimentalWarning|--trace-warnings/.test(l)).slice(-n).join('\n');
}

async function main() {
  // Mọi đường dẫn bên dưới là tuyệt đối (ROOT, DATA, process.execPath): rời thư mục cài ngay, để trình mở không giữ nó làm thư mục
  // làm việc (Windows không xoá được thư mục đang là cwd của một tiến trình)
  try { process.chdir(os.tmpdir()); } catch { /* bỏ qua */ }
  const a = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.join(DATA, 'nhat-ky'), { recursive: true });
  // Kiểm thử cài đặt tự động (tools/install-e2e.mjs) mở Nhịp bằng lối tắt, ứng dụng macOS thật, không truyền được tham số:
  // biến NHIP_KHONG_MO=1 hoặc tệp du-lieu/.khong-mo-trinh-duyet thay cho --khong-mo (trang thật mở ra sẽ giữ máy chủ chạy mãi)
  if (process.env.NHIP_KHONG_MO === '1' || fs.existsSync(path.join(DATA, '.khong-mo-trinh-duyet'))) a['khong-mo'] = true;
  const token = readText(path.join(DATA, '.token'));
  const saved = Number(readText(path.join(DATA, '.cong'))) || 0;
  const wanted = Number(a.port) || 0;
  const order = [...new Set([wanted, saved, ...Array.from({ length: LAST_PORT - FIRST_PORT + 1 }, (_, i) => FIRST_PORT + i)].filter(Boolean))];

  let port = 0;
  for (const p of order) {
    const s = await probe(p, token);
    if (s === 'nhip') {
      if (!a['khong-mo']) openBrowser(`http://127.0.0.1:${p}/`);
      console.log(`Nhịp đang chạy tại http://127.0.0.1:${p}/`);
      return 0;
    }
    if (s === 'trong' && !port) port = p;
    if (port && p !== saved && p !== wanted) break; // đã có cổng trống; cổng đã lưu, cổng được chỉ định đều đã dò
  }
  if (!port) {
    await alert(`Không mở được Nhịp: các cổng ${FIRST_PORT}–${LAST_PORT} đều đang bị chương trình khác dùng. Khởi động lại máy rồi thử lại.`, { kind: 'error', timeoutMs: ALERT_MS });
    return 1;
  }

  const log = path.join(DATA, 'nhat-ky', 'may-chu.log');
  const fd = fs.openSync(log, 'w');
  const args = [path.join(ROOT, 'tools', 'server.mjs'), '--port', String(port), '--tu-tat', ...(a['tu-tat'] ? [String(a['tu-tat'])] : [])];
  // Tách hẳn khỏi trình mở: không cửa sổ (Windows), phiên riêng (macOS, Linux); trình mở thoát mà máy chủ vẫn chạy
  const child = spawn(process.execPath, args, { cwd: ROOT, detached: true, windowsHide: true, stdio: ['ignore', fd, fd] });
  let exited = null;
  child.once('exit', (code) => { exited = code ?? -1; });
  child.once('error', (err) => { exited = -1; fs.appendFileSync(log, `\n${err.message}\n`); });

  const t0 = Date.now();
  let up = false;
  while (Date.now() - t0 < 60000 && exited === null) {
    await sleep(250);
    if (await probe(port, readText(path.join(DATA, '.token'))) === 'nhip') { up = true; break; }
  }
  fs.closeSync(fd);
  if (!up) {
    if (exited === null) { try { child.kill(); } catch { /* bỏ qua */ } }
    await alert(`Không mở được Nhịp${exited !== null ? ` (máy chủ dừng, mã ${exited})` : ' (máy chủ không trả lời sau 60 giây)'}.\n\n${logTail(log)}\n\nNhật ký: ${log}`, { kind: 'error', timeoutMs: ALERT_MS });
    return 1;
  }
  child.unref();
  const url = `http://127.0.0.1:${port}/`;
  if (!a['khong-mo']) openBrowser(url);
  console.log(`Đã mở Nhịp tại ${url} (tự tắt khi bạn đóng mọi trang Nhịp).`);
  return 0;
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, async (e) => { await alert(`Không mở được Nhịp: ${e.message}`, { kind: 'error', timeoutMs: ALERT_MS }); process.exitCode = 1; });
}
