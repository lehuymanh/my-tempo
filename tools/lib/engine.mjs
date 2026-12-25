/**
 * Bộ máy Nói & Viết (engine/, Python; docs/ADR-006-gop-noi-viet.md, docs/luu-tru/ke-hoach-v4-gop-noi-viet.md G3).
 * Máy chủ Nhịp khởi động tiến trình `toeic-app serve --engine --exit-on-stdin-close`, đọc dòng JSON sẵn sàng
 * {"engine":"ready","port":…,"version":…}, theo dõi, tự khởi động lại một lần nếu nó chết, tắt khi máy chủ tắt.
 * Chuyển tiếp /api/sw/<x> → http://127.0.0.1:<cổng>/api/<x>, máy chủ-tới-máy chủ, kèm khoá X-Engine-Key sinh mỗi lần
 * chạy (chỉ nằm trong biến môi trường của tiến trình con). Trình duyệt không gọi thẳng bộ máy: các kiểm tra Host,
 * Origin, cookie, X-Nhip của tools/server.mjs chạy trước; cookie, Origin không được chuyển đi.
 * Máy chủ Nhịp chết bất ngờ: hệ điều hành đóng stdin của bộ máy, bộ máy tự tắt (engine/src/toeic_grader/web/server.py).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ACTIVE_MIME } from './public.mjs';

export const KEY_HEADER = 'x-engine-key';
// Chỉ những đầu mục bộ máy cần; không bao giờ chuyển cookie (nhip_token), Origin, Referer, X-Nhip
const FORWARD = ['content-type', 'content-length', 'range', 'if-range', 'accept'];
const DROP = new Set(['set-cookie', 'connection', 'keep-alive', 'transfer-encoding', 'server', 'date']);
// Trang lạ chạy script cùng nguồn với Nhịp (gọi /api/* kèm cookie): dùng ACTIVE_MIME từ public.mjs, cho xem trong sandbox

/** Lệnh mặc định: Python của engine/.venv (bản cài trỏ tới Python đi kèm ở G9). null khi chưa cài. */
export function defaultCommand(root) {
  const py = process.platform === 'win32'
    ? path.join(root, 'engine', '.venv', 'Scripts', 'python.exe')
    : path.join(root, 'engine', '.venv', 'bin', 'python');
  if (!fs.existsSync(py)) return null;
  return { command: py, args: ['-m', 'toeic_grader.cli.app', 'serve', '--engine', '--exit-on-stdin-close'], cwd: path.join(root, 'engine') };
}

/**
 * Chuyển tiếp tới bộ máy im lặng (không byte nào đi hay về) quá chừng này thì cắt: 504 nếu chưa trả đầu mục. Thời gian
 * CHỜ RẢNH, không phải tổng: tải lên, tải xuống, video dài vẫn chạy được vì còn dữ liệu đi. Không có đường nào của bộ máy
 * là luồng mở lâu (SSE, long-poll; việc dài như tách đề, chấm bài là job hỏi lại). 30 phút chứ không 10: POST /exam/transcribe
 * chạy Whisper đồng bộ trên tới 20 đoạn × 180 giây, máy chậm có thể im lặng nhiều phút trước khi trả lời.
 */
export const PROXY_IDLE_MS = 30 * 60 * 1000;

/**
 * Lời báo khi bộ máy dừng lúc khởi động (UX-02): lỗi thiếu thư viện Python (cài chưa xong, bản cài cũ) thành hướng dẫn chạy
 * lại trình cài; các lỗi khác giữ dòng cuối như trước. detail: các dòng stderr cuối cho "Xem chi tiết".
 */
export function explainExit(code, lines = []) {
  const detail = lines.join('\n');
  if (lines.some((l) => /\b(ModuleNotFoundError|ImportError)\b|No module named/.test(l))) {
    return { message: 'Bộ máy Nói & Viết thiếu thư viện (cài chưa xong hoặc bản cài cũ). Nhấp đúp Cai-dat-Noi-Viet.cmd trong thư mục Nhịp (macOS: Cai-dat-Noi-Viet.command), xong quay lại bấm Kiểm tra lại.', detail };
  }
  return { message: `Bộ máy Nói & Viết dừng (mã ${code})${lines.length ? `: ${lines[lines.length - 1]}` : ''}`, detail };
}

/**
 * opts: { command, args, cwd, env, log, startTimeoutMs, stopTimeoutMs, restartWindowMs, restartDelayMs, proxyIdleMs }. Không có command: trạng thái
 * "missing", không chạy gì. Trả về { start, stop, restart, status, ready, proxy, probe, busy }.
 * Trạng thái: missing | stopped | starting | ready | error (status() kèm message, version; không lộ cổng, khoá).
 */
export function createEngine({ command, args = [], cwd, resolveCommand = null, env = {}, log = () => {}, startTimeoutMs = 120000, stopTimeoutMs = 8000, restartWindowMs = 10 * 60 * 1000, restartDelayMs = 1000, proxyIdleMs = PROXY_IDLE_MS, probeRetryMs = 30000 } = {}) {
  let cmd = command, cmdArgs = args, cmdCwd = cwd, cmdEnv = null;
  let state = cmd ? 'stopped' : 'missing';
  let message = cmd ? '' : 'Chưa cài bộ máy Nói & Viết (engine/.venv).';
  let detail = ''; // chi tiết kỹ thuật của lỗi gần nhất (stderr), chỉ hiện khi người học mở "Xem chi tiết"
  let child = null, port = 0, version = '', key = '', timer = null, again = null, stopping = false, lastRestart = 0;
  let stopGen = 0, restarting = null;
  const tail = []; // vài dòng stderr cuối, để báo lỗi khởi động

  function fail(msg, det = '') {
    state = 'error'; message = msg; detail = det;
    log(`[nhip] ${msg}`);
  }

  function start() {
    if (!cmd || child) return;
    stopping = false;
    key = crypto.randomBytes(32).toString('base64url');
    state = 'starting'; message = ''; detail = ''; port = 0; version = ''; tail.length = 0;
    const proc = spawn(cmd, cmdArgs, {
      cwd: cmdCwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env, ...(cmdEnv || {}), TOEIC_ENGINE_KEY: key, PYTHONUTF8: '1' },
    });
    child = proc;
    proc.stdin.on('error', () => { /* EPIPE khi bộ máy thoát trước */ });
    proc.on('error', (err) => { // không chạy được (ENOENT…): có thể không có sự kiện exit
      if (child !== proc) return;
      child = null; clearTimeout(timer);
      fail(`Không chạy được bộ máy Nói & Viết: ${err.message}`);
    });
    let out = '';
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      if (child !== proc || state !== 'starting') return;
      out += d;
      const nl = out.indexOf('\n');
      if (nl < 0 && out.length < 4096) return;
      let r = null;
      try { r = JSON.parse(out.slice(0, nl < 0 ? undefined : nl)); } catch { /* không phải JSON */ }
      clearTimeout(timer);
      if (r && r.engine === 'ready' && Number.isInteger(r.port) && r.port > 0 && r.port < 65536) {
        port = r.port; version = String(r.version || ''); state = 'ready';
        log(`[nhip] Bộ máy Nói & Viết ${version} sẵn sàng`);
      } else {
        child = null; proc.kill();
        fail('Bộ máy Nói & Viết trả lời lạ khi khởi động');
      }
    });
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (d) => {
      for (const line of String(d).split(/\r?\n/)) if (line.trim()) { tail.push(line.slice(0, 300)); if (tail.length > 20) tail.shift(); }
    });
    proc.on('exit', (code, signal) => {
      if (child !== proc) return;
      child = null; clearTimeout(timer);
      if (stopping) { state = 'stopped'; return; }
      const { message: why, detail: det } = explainExit(code ?? signal, tail.slice());
      // Chết khi đang chạy: khởi động lại một lần mỗi restartWindowMs; chết ngay lúc khởi động thì báo lỗi luôn.
      // Chờ restartDelayMs trước: Ctrl+C gửi tới cả nhóm tiến trình, bộ máy có thể chết trước khi stop() kịp chạy.
      if (state === 'ready' && Date.now() - lastRestart > restartWindowMs) {
        lastRestart = Date.now();
        state = 'starting'; message = '';
        log(`[nhip] ${why}; khởi động lại`);
        again = setTimeout(() => { again = null; if (!stopping) start(); }, restartDelayMs);
        again.unref();
        return;
      }
      fail(why, det);
    });
    timer = setTimeout(() => {
      if (child !== proc || state !== 'starting') return;
      child = null; proc.kill();
      fail(`Bộ máy Nói & Viết khởi động quá ${Math.round(startTimeoutMs / 1000)} giây`);
    }, startTimeoutMs);
    timer.unref();
  }

  function stopProc() {
    stopping = true; clearTimeout(timer); clearTimeout(again); again = null;
    const proc = child;
    if (!proc) {
      if (state !== 'missing') state = 'stopped';
      stopping = false;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => { stopping = false; resolve(); };
      const kill = setTimeout(() => { try { proc.kill(); } catch { /* đã thoát */ } setTimeout(done, 2000).unref(); }, stopTimeoutMs);
      kill.unref();
      proc.once('exit', () => { clearTimeout(kill); done(); });
      try { proc.stdin.end(); } catch { /* đã đóng */ }
    });
  }

  /** Đóng stdin (bộ máy tự tắt êm), quá stopTimeoutMs thì giết. */
  function stop() {
    stopGen++;
    return stopProc();
  }

  /** Dừng tiến trình con sạch nếu đang chạy, huỷ timer hẹn khởi động lại, dò lại lệnh (nếu có) và khởi chạy lại. */
  function restart() {
    if (restarting) return restarting;
    const g = stopGen;
    restarting = (async () => {
      clearTimeout(timer); clearTimeout(again); again = null;
      if (child) await stopProc();
      else {
        stopping = false;
        if (state !== 'missing') state = 'stopped';
      }
      if (stopGen !== g) return status();
      lastRestart = 0;
      if (typeof resolveCommand === 'function') {
        const next = resolveCommand();
        if (next && next.command) {
          cmd = next.command;
          cmdArgs = next.args || [];
          cmdCwd = next.cwd;
          cmdEnv = next.env && typeof next.env === 'object' ? next.env : null;
        } else {
          cmd = null;
          cmdArgs = [];
          cmdCwd = undefined;
          cmdEnv = null;
          state = 'missing';
          message = 'Chưa cài bộ máy Nói & Viết (engine/.venv).';
          detail = '';
          stopping = false;
          return status();
        }
      }
      if (!cmd) {
        state = 'missing';
        message = 'Chưa cài bộ máy Nói & Viết (engine/.venv).';
        detail = '';
        stopping = false;
        return status();
      }
      start();
      return status();
    })().finally(() => { restarting = null; });
    return restarting;
  }

  /** Dò lại engine/.venv khi chưa cài, gặp lỗi hoặc đang dừng (chặn khi tiến trình đang chạy, đang tắt hay đã hẹn khởi động lại). */
  let lastProbe = 0;
  function probe() {
    if ((state !== 'missing' && state !== 'error' && state !== 'stopped') || child || stopping || again || restarting || typeof resolveCommand !== 'function') return false;
    // Lỗi/đã dừng: thử lại thưa (mỗi lần GET /api/sw-status gọi probe), để venv hỏng không bị chạy lại liên tục
    if (state !== 'missing' && Date.now() - lastProbe < probeRetryMs) return false;
    if (state !== 'missing') lastProbe = Date.now();
    const next = resolveCommand();
    if (!next || !next.command) return false;
    cmd = next.command;
    cmdArgs = next.args || [];
    cmdCwd = next.cwd;
    cmdEnv = next.env && typeof next.env === 'object' ? next.env : null;
    state = 'stopped';
    message = '';
    detail = '';
    start();
    return true;
  }

  const status = () => ({ state, message, version, ...(detail ? { detail } : {}) });
  const ready = () => state === 'ready' && !!child;

  /**
   * Bộ máy đang phân tích hay chấm bài (GET /api/health → busy). Máy chủ chạy với --tu-tat hỏi trước khi tự tắt, để đóng
   * trình duyệt không cắt ngang lượt chấm. Bộ máy chưa sẵn sàng, không trả lời hay trả lời lạ: coi như rảnh.
   */
  function busy({ timeoutMs = 3000 } = {}) {
    if (!ready()) return Promise.resolve(false);
    return new Promise((resolve) => {
      const r = http.get({ host: '127.0.0.1', port, path: '/api/health', headers: { host: `127.0.0.1:${port}`, [KEY_HEADER]: key }, timeout: timeoutMs }, (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { body += c; if (body.length > 65536) res.destroy(); });
        res.on('end', () => { try { resolve(JSON.parse(body).busy === true); } catch { resolve(false); } });
        res.on('error', () => resolve(false));
      });
      r.on('timeout', () => { r.destroy(); resolve(false); });
      r.on('error', () => resolve(false));
    });
  }

  /**
   * Chuyển một yêu cầu đã qua kiểm tra của Nhịp tới bộ máy. target: đường sau /api/sw (vd "/health?x=1").
   * Gọi khi ready(). Thân yêu cầu và trả lời đi theo luồng (bản ghi âm, video); client ngắt thì huỷ yêu cầu tới bộ máy.
   */
  function proxy(req, res, target) {
    return new Promise((resolve) => {
      const headers = { host: `127.0.0.1:${port}`, [KEY_HEADER]: key };
      for (const h of FORWARD) if (req.headers[h] !== undefined) headers[h] = req.headers[h];
      let idle = false;
      const up = http.request({ host: '127.0.0.1', port, method: req.method, path: `/api${target}`, headers, timeout: proxyIdleMs }, (r) => {
        const out = {};
        for (const [k, v] of Object.entries(r.headers)) if (!DROP.has(k)) out[k] = v;
        out['x-content-type-options'] = 'nosniff';
        if (!out['cache-control']) out['cache-control'] = 'no-store';
        if (ACTIVE_MIME.test(out['content-type'] || '')) out['content-security-policy'] = 'sandbox';
        res.writeHead(r.statusCode, out);
        r.pipe(res);
        r.on('error', () => res.destroy());
      });
      // Ổ cắm tới bộ máy im lặng quá proxyIdleMs: bộ máy treo thì cắt. Trừ khi trang đọc chậm (video tạm dừng, mạng
      // chậm): luồng đứng vì res đang đầy, không phải vì bộ máy; trang đọc tiếp thì ổ cắm có dữ liệu, đồng hồ chạy lại.
      up.on('timeout', () => {
        if (res.headersSent && res.writableNeedDrain) return;
        idle = true;
        up.destroy(Object.assign(new Error('quá thời gian chờ'), { code: 'ETIMEDOUT' }));
      });
      up.on('error', (err) => {
        if (!res.headersSent) {
          res.writeHead(idle ? 504 : 502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Connection: 'close' });
          res.end(JSON.stringify({ ok: false, error: idle ? `bộ máy Nói & Viết không trả lời sau ${Math.round(proxyIdleMs / 60000) || '<1'} phút chờ` : `bộ máy Nói & Viết không trả lời: ${err.code || err.message}` }));
        } else res.destroy();
      });
      res.on('close', () => { if (!res.writableFinished) up.destroy(); resolve(); });
      req.pipe(up);
    });
  }

  /**
   * Gọi bộ máy từ chính máy chủ Nhịp (không phải chuyển tiếp yêu cầu của trình duyệt): JSON đi, JSON về, kèm khoá. Dùng cho việc máy chủ
   * tự quyết nội dung gửi đi (vd. /api/mock/transcribe: tệp nghe và giây do máy chủ tra, không do trình duyệt gửi). `signal` huỷ thì ổ cắm
   * bị đóng: bộ máy thấy ngắt kết nối và dừng việc đang chạy. → { status, json, text }; ném lỗi { code: 'NOT_READY' | 'ABORTED' | …}.
   */
  function request(method, target, body = null, { signal, timeoutMs = 15 * 60 * 1000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!ready()) return reject(Object.assign(new Error('bộ máy chưa sẵn sàng'), { code: 'NOT_READY' }));
      if (signal && signal.aborted) return reject(Object.assign(new Error('đã huỷ'), { code: 'ABORTED' }));
      const payload = body == null ? null : Buffer.from(JSON.stringify(body), 'utf8');
      const headers = { host: `127.0.0.1:${port}`, [KEY_HEADER]: key, accept: 'application/json', ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}) };
      let aborted = false;
      const up = http.request({ host: '127.0.0.1', port, method, path: `/api${target}`, headers, timeout: timeoutMs }, (r) => {
        const chunks = [];
        let size = 0;
        r.on('data', (c) => { size += c.length; if (size > 4 * 1024 * 1024) up.destroy(Object.assign(new Error('trả lời quá lớn'), { code: 'TOO_BIG' })); else chunks.push(c); });
        r.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch { /* không phải JSON */ }
          resolve({ status: r.statusCode, json, text });
        });
        r.on('error', reject);
      });
      const onAbort = () => { aborted = true; up.destroy(Object.assign(new Error('đã huỷ'), { code: 'ABORTED' })); };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      up.on('timeout', () => up.destroy(Object.assign(new Error('quá thời gian chờ'), { code: 'ETIMEDOUT' })));
      up.on('error', (err) => { if (signal) signal.removeEventListener('abort', onAbort); reject(aborted ? Object.assign(err, { code: 'ABORTED' }) : err); });
      up.on('close', () => { if (signal) signal.removeEventListener('abort', onAbort); });
      if (payload) up.write(payload);
      up.end();
    });
  }

  return { start, stop, restart, status, ready, proxy, probe, busy, request };
}
