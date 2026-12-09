/**
 * Cài hoặc cập nhật trình tải YouTube của bộ máy Nói & Viết (docs/ke-hoach-p6-speaking.md, P6.1).
 * YouTube hay đổi cách phát video nên yt-dlp cần cập nhật thường xuyên; máy đã cài Nói & Viết trước bản 2.2.0 chưa có
 * phần YouTube. Một nút trong trang (POST /api/sw-youtube-setup, tools/server.mjs) chạy, chỉ khi người học bấm:
 *   uv sync --inexact --no-dev --extra youtube --upgrade-package yt-dlp --upgrade-package yt-dlp-ejs   (trong engine/)
 * --inexact: không gỡ gói nào đang có; uv tải gói từ PyPI (yt-dlp: Unlicense, yt-dlp-ejs, deno: MIT; engine/LICENSES.md).
 * uv được dò như trình cài Nói & Viết (Cai-dat-Noi-Viet.cmd, tools/mac/cai-noi-viet.sh).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const SETUP_ARGS = Object.freeze([
  'sync', '--inexact', '--no-dev', '--extra', 'youtube',
  '--upgrade-package', 'yt-dlp', '--upgrade-package', 'yt-dlp-ejs',
]);
export const SETUP_TIMEOUT_MS = 15 * 60 * 1000;

/** Đường tới uv, hoặc null. Thứ tự: NHIP_UV, PATH, rồi các chỗ trình cài uv hay đặt. */
export function findUv({ platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  const win = platform === 'win32';
  const P = win ? path.win32 : path.posix; // đường dẫn theo hệ điều hành đích, không theo máy đang chạy (test)
  const exe = win ? 'uv.exe' : 'uv';
  if (env.NHIP_UV && exists(env.NHIP_UV)) return env.NHIP_UV;
  const sep = win ? ';' : ':';
  for (const dir of String(env.PATH || env.Path || '').split(sep)) {
    if (!dir) continue;
    const p = P.join(dir, exe);
    if (exists(p)) return p;
  }
  const spots = win
    ? [P.join(home, '.local', 'bin', exe), P.join(home, '.cargo', 'bin', exe), env.LOCALAPPDATA ? P.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links', exe) : null]
    : [P.join(home, '.local', 'bin', exe), P.join(home, '.cargo', 'bin', exe), '/opt/homebrew/bin/uv', '/usr/local/bin/uv'];
  for (const p of spots) if (p && exists(p)) return p;
  return null;
}

/** Chạy uv, gom stdout + stderr (giữ 8 KB cuối); quá timeoutMs thì dừng. → { code, out } */
export function runUv(uv, args, { cwd, timeoutMs = SETUP_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    let out = '';
    const keep = (d) => { out = (out + d).slice(-8192); };
    let proc;
    try {
      proc = spawn(uv, args, { cwd, windowsHide: true, env: { ...process.env, NO_COLOR: '1', UV_NO_PROGRESS: '1' } });
    } catch (err) {
      resolve({ code: -1, out: String(err && err.message) });
      return;
    }
    const timer = setTimeout(() => { keep('\n(quá thời gian chờ)'); try { proc.kill(); } catch { /* đã thoát */ } }, timeoutMs);
    timer.unref();
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', keep);
    proc.stderr.on('data', keep);
    proc.on('error', (err) => { clearTimeout(timer); resolve({ code: -1, out: `${out}\n${err.message}` }); });
    proc.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, out }); });
  });
}

/** Lời báo tiếng Việt cho kết quả của uv (chi tiết kỹ thuật để trong `detail`). */
export function explainSetup({ code, out }) {
  const tail = String(out || '').trim().split(/\r?\n/).slice(-6).join('\n');
  if (code === 0) {
    const ver = /^\s*\+ yt-dlp==([\w.]+)/m.exec(out || ''); // khi nâng bản, uv in cả dòng "- yt-dlp==cũ"
    return { ok: true, message: `Đã cài/cập nhật trình tải YouTube${ver ? ` (yt-dlp ${ver[1]})` : ''}. Thử tải lại link.`, detail: tail };
  }
  const low = String(out || '').toLowerCase();
  const busy = /being used by another process|access is denied|permission denied|os error 32|os error 5\b/.test(low);
  const message = busy
    ? 'Chưa cài được trình tải YouTube: có tệp đang bị chương trình khác giữ. Đóng Nhịp rồi chạy lại Cài đặt Nói & Viết.'
    : 'Chưa cài được trình tải YouTube. Kiểm tra mạng rồi bấm lại; vẫn lỗi thì chạy lại Cài đặt Nói & Viết.';
  return { ok: false, message, detail: tail };
}

/**
 * engine: { status, busy, stop, start } (tools/lib/engine.mjs). find, run thay được khi test.
 * run() → { status, body }: 409 khi đang chạy, chưa cài Nói & Viết, bộ máy bận, không có uv; 200 kèm ok true/false.
 */
export function createYoutubeSetup({ root, engine, find = findUv, run = runUv, log = () => {} }) {
  let running = false;
  return {
    running: () => running,
    async run() {
      if (running) return { status: 409, body: { ok: false, error: 'Đang cài trình tải YouTube, chờ một chút.' } };
      if (engine.status().state === 'missing') return { status: 409, body: { ok: false, error: 'Chưa cài bộ máy Nói & Viết. Chạy Cài đặt Nói & Viết trước.' } };
      running = true;
      try {
        if (await engine.busy()) return { status: 409, body: { ok: false, error: 'Bộ máy đang phân tích hoặc chấm bài; bấm lại khi xong.' } };
        const uv = find();
        if (!uv) return { status: 409, body: { ok: false, error: 'Không tìm thấy uv trên máy. Chạy lại Cài đặt Nói & Viết (tự cài uv) rồi thử lại.' } };
        log('[nhip] Cài/cập nhật trình tải YouTube (uv sync --extra youtube)…');
        await engine.stop();
        let result;
        try {
          result = await run(uv, [...SETUP_ARGS], { cwd: path.join(root, 'engine'), timeoutMs: SETUP_TIMEOUT_MS });
        } catch (err) {
          result = { code: -1, out: String(err && err.message) };
        } finally {
          engine.start();
        }
        const body = explainSetup(result);
        log(`[nhip] Trình tải YouTube: ${body.ok ? 'xong' : `lỗi (mã ${result.code})`}`);
        return { status: 200, body };
      } finally {
        running = false;
      }
    },
  };
}
