/**
 * Chạy Claude Code của chính người học ở chế độ không tương tác (`claude -p`), dùng chung cho "Nhờ AI soạn bài" (ai-compose.mjs)
 * và "Nhờ AI tìm đề" (ai-find.mjs). Mỗi nơi tự chọn cờ giới hạn công cụ; ở đây chỉ dò chương trình, kiểm đăng nhập, chạy, dừng.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync, execFile } from 'node:child_process';

const isWin = process.platform === 'win32';

/** Lệnh chạy Claude Code: [chương trình, ...đối số], hoặc null khi máy chưa cài. */
export function findClaude({ platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync, node = process.execPath } = {}) {
  const win = platform === 'win32';
  const P = win ? path.win32 : path.posix;
  const dirs = String(env.PATH || env.Path || '').split(win ? ';' : ':').filter(Boolean);
  // Trình cài của Claude Code đặt ở ~/.local/bin, có thể thiếu trong PATH khi Nhịp mở từ lối tắt
  dirs.push(P.join(home, '.local', 'bin'));
  if (!win) dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  for (const dir of dirs) {
    const exe = P.join(dir, win ? 'claude.exe' : 'claude');
    if (exists(exe)) return [exe];
    // Cài bằng npm trên Windows: claude.cmd không chạy trực tiếp được (cần shell), nên gọi thẳng chương trình bên trong
    if (win && exists(P.join(dir, 'claude.cmd'))) {
      const pkg = P.join(dir, 'node_modules', '@anthropic-ai', 'claude-code');
      if (exists(P.join(pkg, 'bin', 'claude.exe'))) return [P.join(pkg, 'bin', 'claude.exe')];
      if (exists(P.join(pkg, 'cli.js'))) return [node, P.join(pkg, 'cli.js')];
    }
  }
  return null;
}

export function childEnv(env = process.env) {
  const out = { ...env };
  for (const k of Object.keys(out)) if (k.toUpperCase() === 'ANTHROPIC_API_KEY') delete out[k];
  return out;
}

/** Claude Code đã cài và đăng nhập bằng gói Claude chưa. Không bao giờ trả thông tin tài khoản. */
export function checkClaude(argv, { runFile = execFile } = {}) {
  const out = { installed: !!argv, loggedIn: false, problem: null };
  if (!argv) return Promise.resolve({ ...out, problem: 'Máy chưa cài Claude Code.' });
  return new Promise((resolve) => {
    runFile(argv[0], [...argv.slice(1), 'auth', 'status', '--json'], { timeout: 30000, windowsHide: true, env: childEnv(), encoding: 'utf8' }, (err, stdout) => {
      let info = null;
      try { info = JSON.parse(stdout); } catch { /* bản cũ hoặc lỗi */ }
      if (!info || typeof info !== 'object') {
        return resolve({ ...out, problem: err && err.code === 'ENOENT' ? 'Máy chưa cài Claude Code.' : 'Không kiểm tra được Claude Code. Cập nhật Claude Code lên bản mới rồi thử lại.' });
      }
      if (!info.loggedIn) return resolve({ ...out, problem: 'Claude Code chưa đăng nhập. Mở PowerShell (hoặc Terminal), gõ claude rồi đăng nhập.' });
      if (/api.?key/i.test(String(info.authMethod || ''))) {
        return resolve({ ...out, problem: 'Claude Code đang dùng khoá API (tính phí theo lượt), không phải gói Claude. Đăng nhập lại bằng tài khoản claude.ai.' });
      }
      return resolve({ ...out, loggedIn: true });
    });
  });
}

export function killTree(proc) {
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
  try {
    if (isWin) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 15000 });
    else process.kill(-proc.pid, 'SIGKILL'); // nhóm tiến trình riêng (detached): cả máy chủ MCP con
  } catch { try { proc.kill('SIGKILL'); } catch { /* đã thoát */ } }
}

/** Chạy một lượt, đọc từng dòng stream-json. → { code, tail, timedOut } (không bao giờ ném lỗi vì tiến trình con). */
export function runClaude({ argv, args, prompt, cwd, timeoutMs, onEvent, onSpawn = () => {}, stopped = () => false }) {
  return new Promise((resolve) => {
    let tail = '', timedOut = false, buf = '';
    if (stopped()) { resolve({ code: -1, tail, timedOut }); return; }
    const proc = spawn(argv[0], [...argv.slice(1), ...args], { cwd, windowsHide: true, detached: !isWin, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'] });
    onSpawn(proc);
    const timer = setTimeout(() => { timedOut = true; killTree(proc); }, timeoutMs);
    const done = (code) => { clearTimeout(timer); resolve({ code, tail, timedOut }); };
    proc.stdout.setEncoding('utf8');
    proc.stderr.setEncoding('utf8');
    proc.stdout.on('data', (s) => {
      buf += s;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        try { onEvent(JSON.parse(line)); } catch { tail = (tail + line).slice(-600); }
      }
    });
    proc.stderr.on('data', (s) => { tail = (tail + s).slice(-600); });
    proc.stdin.on('error', () => { /* claude thoát sớm: lỗi hiện ở mã thoát */ });
    proc.on('error', (err) => { tail = err.message; done(-1); });
    proc.on('close', (c) => done(c ?? -1));
    proc.stdin.end(prompt);
  });
}

/** Lời báo cho người học khi một lượt không xong. */
export function failureText({ tail, timedOut, result, timeoutMs, tooLong }) {
  if (timedOut) return `Quá ${Math.round(timeoutMs / 60000)} phút chưa xong nên Nhịp đã dừng.`;
  if (result && result.subtype === 'error_max_turns') return tooLong;
  if (/limit/i.test(String((result && result.result) || tail))) return 'Gói Claude của bạn đã hết lượt dùng. Đợi đến giờ được làm mới rồi thử lại.';
  return 'Claude Code dừng vì lỗi. Thử lại; vẫn lỗi thì cập nhật Claude Code.';
}
