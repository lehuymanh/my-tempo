#!/usr/bin/env node
/**
 * Trình mở Nhịp: biểu tượng "Nhịp TOEIC" (lối tắt Desktop, Start Menu trên Windows; ứng dụng trong Launchpad trên macOS) và
 * Nhip.cmd gọi tệp này. Bấm là mở, không cửa sổ dòng lệnh nào ở lại.
 *   node tools/launch.mjs [--khong-mo] [--tu-tat <giây>] [--port <cổng>]
 *
 * 1. Nhịp của thư mục này đang chạy (cổng trong du-lieu/.cong, /api/health trả lời với mã thông báo du-lieu/.token): chỉ mở
 *    cửa sổ Nhịp (Edge/Chrome chế độ ứng dụng; không có thì trình duyệt mặc định; tệp du-lieu/.mo-bang-tab: luôn thẻ thường).
 * 2. Chưa chạy: chạy `tools/server.mjs --tu-tat` ẩn, tách khỏi trình mở (nhật ký du-lieu/nhat-ky/may-chu.log), chờ máy chủ
 *    trả lời, mở trình duyệt, thoát. Máy chủ tự tắt khi không còn trang Nhịp nào mở (tools/server.mjs AUTO_EXIT_S giây) và
 *    bộ máy Nói & Viết rảnh, nên không chạy mãi.
 * 3. Cổng 5180 đang bị chương trình khác (hay một bản Nhịp khác) dùng: dùng cổng trống tiếp theo, tới 5189. Dò thấy trống mà máy
 *    chủ vẫn không mở được cổng (chương trình khác nghe mà không trả lời kịp, cổng Windows giữ riêng): thử cổng kế (startOnFreePort).
 * Lỗi: hộp thoại của hệ điều hành kèm vài dòng cuối nhật ký (tools/lib/dialog.mjs).
 * --khong-mo: không mở trình duyệt (kiểm thử). --tu-tat <giây>: chuyển cho máy chủ (kiểm thử dùng số nhỏ).
 * --trang <tên>: mở thẳng một trang của Nhịp (báo thức dùng cho nút "Học ngay"). Chỉ nhận ba tên ở PAGES, tên lạ bị bỏ qua và mở
 *   trang Hôm nay. Bấm đúp bị khoá chống trùng (bước 2) không được làm mất lần mở này: lượt đến sau chờ máy chủ sẵn sàng rồi tự mở trang.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alert } from './lib/dialog.mjs';
import { cookieHeaderFor } from './lib/cookie.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'du-lieu');
const APP_ID = 'nhip-toeic';
const FIRST_PORT = 5180, LAST_PORT = 5189;
/** Mã thoát của máy chủ khi cổng bận hay bị chặn (tools/server.mjs PORT_TAKEN_EXIT; test kiểm hai số khớp nhau). */
export const PORT_TAKEN_EXIT = 3;
export const LAUNCH_LOCK = '.launch.lock';
export const LOCK_STALE_MS = 90000;
const SW_STATES = new Set(['missing', 'starting', 'ready', 'stopped', 'error', 'disabled']);
// Hộp thoại lỗi tự đóng sau ngần này: trình mở không được nằm chờ mãi (giữ khoá tệp chạy và thư mục cài) khi không ai bấm OK
const ALERT_MS = 10 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Trang cho phép của --trang → phần "#…" nối vào địa chỉ Nhịp (đúng dạng router nhận: js/core/router.js parseHash). */
export const PAGES = Object.freeze({ 'on-nhanh': '#/review?quick=1', 'hom-nay': '#/', 'bao-thuc': '#/settings#bao-thuc' });
/** Phần "#…" của tên trang; '' khi không có hay tên lạ (không bao giờ ghép chữ người ngoài vào địa chỉ). */
export const pageHash = (name) => (typeof name === 'string' && Object.hasOwn(PAGES, name) ? PAGES[name] : '');
/** Chờ tối đa ngần này cho máy chủ sẵn sàng khi lượt --trang gặp khoá chống bấm đúp. */
export const TRANG_WAIT_MS = 45000;

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const k = String(argv[i]).replace(/^--/, '');
    if (k === 'khong-mo') out[k] = true;
    else if (k === 'tu-tat' || k === 'port' || k === 'trang') out[k] = argv[++i];
  }
  return out;
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/**
 * Khoá chống bấm đúp (lockfile atomic cờ `wx`): kiểm PID còn sống và hạn stale timeout để bấm đúp biểu tượng không mở
 * hai máy chủ hay hai thẻ trình duyệt trùng nhau. Trả `{ acquired, file, pid, release }`.
 */
export function acquireLaunchLock(dataDir = DATA, { pid = process.pid, now = Date.now, staleMs = LOCK_STALE_MS, alive = isPidAlive } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, LAUNCH_LOCK);
  const payload = `${JSON.stringify({ pid, at: now() })}\n`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.writeFileSync(file, payload, { flag: 'wx' });
      let released = false;
      return {
        acquired: true,
        file,
        pid,
        release: () => {
          if (released) return;
          released = true;
          releaseLaunchLock(file, pid);
        },
      };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      let info = null;
      try { info = JSON.parse(readText(file)); } catch { info = null; }
      let mtimeMs = 0;
      try { mtimeMs = fs.statSync(file).mtimeMs; } catch { /* vừa bị giải phóng */ }
      const oldPid = Number(info?.pid) || 0;
      const at = Number(info?.at) || mtimeMs || 0;
      const age = now() - at;
      const freshEmpty = !oldPid && age >= 0 && age < 2000;
      const active = (oldPid > 0 && alive(oldPid) && age >= 0 && age < staleMs) || freshEmpty;
      if (active) return { acquired: false, file, pid: oldPid, release: () => {} };
      try { fs.rmSync(file, { force: true }); } catch { /* tiến trình khác đã dọn */ }
    }
  }
  return { acquired: false, file, pid: 0, release: () => {} };
}

/** Chỉ gỡ tệp khoá nếu đúng PID đang giữ (không bao giờ xoá nhầm khoá của tiến trình khác). */
export function releaseLaunchLock(file, pid = process.pid) {
  try {
    const raw = readText(file);
    if (raw) {
      const info = JSON.parse(raw);
      if (info && Number(info.pid) && Number(info.pid) !== pid) return;
    }
    fs.rmSync(file, { force: true });
  } catch { /* bỏ qua */ }
}

const isSocketReset = (err) => {
  const code = String(err?.cause?.code || err?.code || '');
  const msg = String(err?.cause?.message || err?.message || '');
  return /^(ECONNRESET|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)$/.test(code) || /other side closed|socket/i.test(msg);
};

const isTimeout = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

/**
 * Xác minh chữ ký máy chủ Nhịp trên cổng đang lắng nghe: header `X-Nhip-Server: 1` trên `/` hoặc `/api/sw-status`,
 * thẻ `<meta name="nhip-server">` trong HTML `/`, hoặc JSON `/api/sw-status` hợp lệ. Tránh nhận nhầm dịch vụ lạ trên cổng 5180.
 */
export async function probeNhipSignature(port, token = '', timeoutMs = 1500) {
  // connection: 'close' tránh để lại socket keep-alive quá hạn trong pool undici
  const headers = token ? { cookie: cookieHeaderFor(port, token), connection: 'close' } : { connection: 'close' };
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (r.headers.get('x-nhip-server') === '1') { await r.body?.cancel?.().catch(() => {}); return true; }
    const ct = String(r.headers.get('content-type') || '');
    if (r.status === 200 && /html/i.test(ct)) {
      const html = await r.text().catch(() => '');
      if (/<meta\s[^>]*name=["']nhip-server["']/i.test(html)) return true;
    } else {
      await r.body?.cancel?.().catch(() => {});
    }
  } catch { /* thử tiếp /api/sw-status */ }
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/sw-status`, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (r.headers.get('x-nhip-server') === '1') { await r.body?.cancel?.().catch(() => {}); return true; }
    if (r.status === 200) {
      const j = await r.json().catch(() => null);
      if (j && typeof j === 'object' && typeof j.state === 'string' && SW_STATES.has(j.state)) return true;
    } else {
      await r.body?.cancel?.().catch(() => {});
    }
  } catch { /* bỏ qua */ }
  return false;
}

/** 'nhip': Nhịp của thư mục này; 'khac': cổng có chương trình khác (kể cả Nhịp của thư mục khác); 'trong': không ai nghe,
 * hoặc quá timeoutMs không trả lời (silent: giá trị trả cho trường hợp này). */
export async function probe(port, token, { timeoutMs = 1500, silent = 'trong' } = {}) {
  const headers = token ? { cookie: cookieHeaderFor(port, token), connection: 'close' } : { connection: 'close' };
  let r = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      r = await fetch(`http://127.0.0.1:${port}/api/health`, { headers, signal: AbortSignal.timeout(timeoutMs) });
      break;
    } catch (err) {
      if (attempt === 0 && isSocketReset(err)) continue;
      return isTimeout(err) ? silent : 'trong';
    }
  }
  if (!r) return 'trong';
  try {
    if (r.status !== 200) { await r.body?.cancel?.().catch(() => {}); return 'khac'; }
    const j = await r.json().catch((err) => { if (isTimeout(err)) throw err; return {}; });
    if (j.app !== APP_ID) return 'khac';
    if (r.headers.get('x-nhip-server') === '1') return 'nhip';
    if (await probeNhipSignature(port, token, timeoutMs)) return 'nhip';
    // Tương thích bản máy chủ cũ chưa gửi header X-Nhip-Server: bắt buộc kiểm xác thực cookie bí mật (không có cookie phải trả 401)
    if (token) {
      const anon = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { connection: 'close' }, signal: AbortSignal.timeout(timeoutMs) }).catch(() => null);
      if (anon) {
        const st = anon.status;
        await anon.body?.cancel?.().catch(() => {});
        if (st === 401) return 'nhip';
      }
    }
    return 'khac';
  } catch (err) { return isTimeout(err) ? silent : 'trong'; }
}

/**
 * Dò cổng ghi trong du-lieu/.cong. Như probe, nhưng cổng im lặng mà máy chủ của thư mục này còn chạy (máy chậm, ổ đĩa bận) thì
 * đợi tới waitMs; vẫn im lặng thì trả 'dung-im' để trình mở báo người học, không mở máy chủ thứ hai trên cùng du-lieu/.
 * alive() → có còn tiến trình máy chủ của thư mục này không.
 */
export async function probeSaved(port, token, { waitMs = 20000, stepMs = 5000, alive = ownServerRunning, ask = probe } = {}) {
  let s = await ask(port, token, { silent: 'im-lang' });
  if (s !== 'im-lang') return s;
  const end = Date.now() + waitMs;
  while (await alive()) {
    if (Date.now() >= end) return 'dung-im';
    s = await ask(port, token, { timeoutMs: stepMs, silent: 'im-lang' });
    if (s !== 'im-lang') return s;
  }
  return 'trong';
}

// install.mjs chỉ nạp khi cần: mở Nhịp bình thường không phải đọc nó
async function ownServerRunning() {
  const { serverRunning } = await import('./install.mjs');
  return serverRunning(ROOT);
}

const hasFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const hasDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

/**
 * Lệnh mở Nhịp: cửa sổ ứng dụng riêng (Edge, hoặc Chrome, chế độ --app) khi có, không thì trình duyệt mặc định. Hàm thuần để kiểm
 * thử không mở cửa sổ: { platform, env, exists } thay cho process.platform, process.env, kiểm tra tệp. Trả { cmd, args, fallback }:
 * fallback là lệnh mở trình duyệt mặc định, dùng khi không thấy Edge/Chrome hoặc khi chạy lệnh chính báo lỗi. URL luôn là MỘT phần
 * tử argv (không qua shell). Không truyền --window-size: Edge tự nhớ cỡ cửa sổ ứng dụng, truyền mỗi lần sẽ ghi đè cỡ đã nhớ.
 * Muốn mở thẻ trình duyệt thường: biến NHIP_MO_TAB=1 hoặc tệp du-lieu/.mo-bang-tab.
 */
export function appCommand(url, { platform = process.platform, env = process.env, exists = (p) => hasFile(p) || hasDir(p), home = os.homedir(), dataDir = DATA } = {}) {
  const win = platform === 'win32';
  const mac = platform === 'darwin';
  const plain = win ? { cmd: 'cmd', args: ['/c', 'start', '', url] } : mac ? { cmd: 'open', args: [url] } : { cmd: 'xdg-open', args: [url] };
  const fallback = { ...plain, args: [...plain.args] };
  const tab = env.NHIP_MO_TAB === '1' || exists(path.join(dataDir, '.mo-bang-tab'));
  if (tab) return { ...plain, fallback };
  if (win) {
    const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
    const exes = [['Microsoft', 'Edge', 'msedge.exe'], ['Google', 'Chrome', 'chrome.exe']].map(([a, b, f]) => roots.map((r) => path.win32.join(r, a, b, 'Application', f)));
    const found = exes.flat().find((p) => exists(p));
    if (found) return { cmd: found, args: [`--app=${url}`], fallback };
  } else if (mac) {
    const apps = ['Google Chrome', 'Microsoft Edge'].flatMap((n) => ['/Applications', path.posix.join(home, 'Applications')].map((d) => path.posix.join(d, `${n}.app`)));
    const found = apps.find((p) => exists(p));
    if (found) return { cmd: 'open', args: ['-na', found, '--args', `--app=${url}`], fallback };
  }
  return { ...plain, fallback };
}

/** Chạy một lệnh tách hẳn; onError được gọi (một lần) nếu không khởi động được. */
function run(c, onError, spawnFn) {
  try {
    // windowsHide chỉ cho cmd (giấu cửa sổ đen): với Edge, Chrome, cờ này đặt SW_HIDE nên cửa sổ đầu tiên có thể bị ẩn
    const ch = spawnFn(c.cmd, c.args, { detached: true, stdio: 'ignore', windowsHide: c.cmd === 'cmd' });
    ch.once?.('error', () => onError?.());
    ch.unref?.();
  } catch { onError?.(); }
}

export function openApp(url, { spawnFn = spawn, ...opts } = {}) {
  const c = appCommand(url, opts);
  run(c, () => run(c.fallback, null, spawnFn), spawnFn);
}
export const openBrowser = openApp;

/**
 * Chạy máy chủ ở cổng trống: thử từng cổng trong order từ vị trí from (cổng đã chọn); máy chủ thoát với PORT_TAKEN_EXIT (cổng
 * bận dù dò thấy trống) thì dò tiếp các cổng sau nó, gặp Nhịp của thư mục này thì dùng luôn. probe(p) → 'nhip' | 'khac' | 'trong';
 * start(p) → { up, exited } (up: máy chủ đã trả lời; exited: mã thoát, null nếu chưa thoát). Trả
 * { port, state: 'chay' | 'nhip' | 'loi' | 'het-cong', exited, taken }: taken là các cổng máy chủ báo bận.
 */
export async function startOnFreePort(order, from, { probe: probeFn, start }) {
  const taken = [];
  let i = from;
  while (i >= 0 && i < order.length) {
    const port = order[i];
    const r = await start(port);
    if (r.up) return { port, state: 'chay', exited: null, taken };
    if (r.exited !== PORT_TAKEN_EXIT) return { port, state: 'loi', exited: r.exited, taken };
    taken.push(port);
    let next = -1;
    for (let k = i + 1; k < order.length && next < 0; k++) {
      const s = await probeFn(order[k]);
      if (s === 'nhip') return { port: order[k], state: 'nhip', exited: null, taken };
      if (s === 'trong') next = k;
    }
    i = next;
  }
  return { port: 0, state: 'het-cong', exited: PORT_TAKEN_EXIT, taken };
}

function logTail(file, n = 8) {
  return readText(file).split(/\r?\n/).filter((l) => l && !/ExperimentalWarning|--trace-warnings/.test(l)).slice(-n).join('\n');
}

/**
 * Lượt --trang gặp khoá chống bấm đúp: dò các cổng tới khi thấy Nhịp của thư mục này trả lời (tối đa waitMs) rồi mở đúng trang.
 * probeFn/openFn/sleepFn/nowFn: chỗ cắm kiểm thử. Trả mã thoát (0: đã mở, 1: chờ hết hạn mà máy chủ vẫn chưa lên).
 */
export async function openWhenUp(hash, { ports = Array.from({ length: LAST_PORT - FIRST_PORT + 1 }, (_, i) => FIRST_PORT + i), probeFn = probe, openFn = openApp, sleepFn = sleep, nowFn = Date.now, waitMs = TRANG_WAIT_MS, token = readText(path.join(DATA, '.token')), saved = Number(readText(path.join(DATA, '.cong'))) || 0 } = {}) {
  const order = [...new Set([saved, ...ports].filter(Boolean))];
  const end = nowFn() + waitMs;
  for (;;) {
    for (const p of order) {
      if (await probeFn(p, token, { timeoutMs: 1000 }) === 'nhip') {
        openFn(`http://127.0.0.1:${p}/${hash}`);
        console.log(`Nhịp đang chạy tại http://127.0.0.1:${p}/`);
        return 0;
      }
    }
    if (nowFn() >= end) { console.log('Nhịp chưa lên kịp, không mở trang.'); return 1; }
    await sleepFn(500);
  }
}

async function main() {
  // Mọi đường dẫn bên dưới là tuyệt đối (ROOT, DATA, process.execPath): rời thư mục cài ngay, để trình mở không giữ nó làm thư mục
  // làm việc (Windows không xoá được thư mục đang là cwd của một tiến trình)
  try { process.chdir(os.tmpdir()); } catch { /* bỏ qua */ }
  const a = parseArgs(process.argv.slice(2));
  fs.mkdirSync(path.join(DATA, 'nhat-ky'), { recursive: true });
  const hash = pageHash(a.trang);
  if (a.trang && !hash) console.log(`Trang "${String(a.trang).slice(0, 40)}" không có trong danh sách: mở trang Hôm nay.`);
  const lock = acquireLaunchLock(DATA);
  if (!lock.acquired) {
    // Lần bấm trùng thường không cần mở gì (cửa sổ kia đang lên). Lượt --trang thì khác: người học vừa bấm "Học ngay" ở báo thức,
    // lượt mở kia có thể là chính Nhịp đang khởi động, nên chờ máy chủ trả lời rồi mở đúng trang cho lượt này.
    if (hash && !a['khong-mo']) return openWhenUp(hash);
    console.log('Nhịp đang được mở, bỏ qua lần bấm trùng.');
    return 0;
  }
  try {
    // Kiểm thử cài đặt tự động (tools/install-e2e.mjs) mở Nhịp bằng lối tắt, ứng dụng macOS thật, không truyền được tham số:
    // biến NHIP_KHONG_MO=1 hoặc tệp du-lieu/.khong-mo-trinh-duyet thay cho --khong-mo (trang thật mở ra sẽ giữ máy chủ chạy mãi)
    if (process.env.NHIP_KHONG_MO === '1' || fs.existsSync(path.join(DATA, '.khong-mo-trinh-duyet'))) a['khong-mo'] = true;
    const token = readText(path.join(DATA, '.token'));
    const saved = Number(readText(path.join(DATA, '.cong'))) || 0;
    const wanted = Number(a.port) || 0;
    const order = [...new Set([wanted, saved, ...Array.from({ length: LAST_PORT - FIRST_PORT + 1 }, (_, i) => FIRST_PORT + i)].filter(Boolean))];

    let port = 0, from = -1;
    for (let i = 0; i < order.length; i++) {
      const p = order[i];
      const s = await (p === saved ? probeSaved : probe)(p, token);
      if (s === 'dung-im') {
        lock.release();
        await alert('Nhịp đang chạy nhưng không phản hồi. Nhịp không mở thêm bản thứ hai, để tránh hỏng dữ liệu học.\n\nĐợi một phút rồi mở lại. Nếu vẫn vậy, khởi động lại máy.', { kind: 'error', timeoutMs: ALERT_MS });
        return 1;
      }
      if (s === 'nhip') {
        if (!a['khong-mo']) openApp(`http://127.0.0.1:${p}/${hash}`);
        console.log(`Nhịp đang chạy tại http://127.0.0.1:${p}/`);
        return 0;
      }
      if (s === 'trong' && !port) { port = p; from = i; }
      if (port && p !== saved && p !== wanted) break; // đã có cổng trống; cổng đã lưu, cổng được chỉ định đều đã dò
    }
    const allTaken = async (extra = '') => {
      lock.release();
      await alert(`Không mở được Nhịp: các cổng ${FIRST_PORT}–${LAST_PORT} đều đang bị chương trình khác dùng.${extra} Khởi động lại máy rồi thử lại.`, { kind: 'error', timeoutMs: ALERT_MS });
      return 1;
    };
    if (!port) return allTaken();

    const log = path.join(DATA, 'nhat-ky', 'may-chu.log');
    let child = null;
    // Một lần chạy máy chủ ở cổng p: chờ nó trả lời (tối đa 60 giây) hay thoát. Nhật ký ghi lại từ đầu mỗi lần thử
    const start = async (p) => {
      const fd = fs.openSync(log, 'w');
      const args = [path.join(ROOT, 'tools', 'server.mjs'), '--port', String(p), '--tu-tat', ...(a['tu-tat'] ? [String(a['tu-tat'])] : [])];
      // Tách hẳn khỏi trình mở: không cửa sổ (Windows), phiên riêng (macOS, Linux); trình mở thoát mà máy chủ vẫn chạy
      child = spawn(process.execPath, args, { cwd: ROOT, detached: true, windowsHide: true, stdio: ['ignore', fd, fd] });
      let exited = null;
      child.once('exit', (code) => { exited = code ?? -1; });
      child.once('error', (err) => { exited = -1; fs.appendFileSync(log, `\n${err.message}\n`); });
      const t0 = Date.now();
      let up = false;
      while (Date.now() - t0 < 60000 && exited === null) {
        await sleep(250);
        if (await probe(p, readText(path.join(DATA, '.token'))) === 'nhip') { up = true; break; }
      }
      fs.closeSync(fd);
      if (!up && exited === null) { try { child.kill(); } catch { /* bỏ qua */ } }
      return { up, exited };
    };
    const res = await startOnFreePort(order, from, { probe: (p) => probe(p, readText(path.join(DATA, '.token'))), start });
    if (res.state === 'nhip') {
      if (!a['khong-mo']) openApp(`http://127.0.0.1:${res.port}/${hash}`);
      console.log(`Nhịp đang chạy tại http://127.0.0.1:${res.port}/`);
      return 0;
    }
    if (res.state === 'het-cong') return allTaken(` Máy chủ báo cổng bận ở ${res.taken.join(', ')}.`);
    if (res.state === 'loi') {
      lock.release();
      const exited = res.exited;
      await alert(`Không mở được Nhịp${exited !== null ? ` (máy chủ dừng, mã ${exited})` : ' (máy chủ không trả lời sau 60 giây)'}.\n\n${logTail(log)}\n\nNhật ký: ${log}`, { kind: 'error', timeoutMs: ALERT_MS });
      return 1;
    }
    port = res.port;
    if (res.taken.length) console.log(`Cổng ${res.taken.join(', ')} đang bận: dùng cổng ${port}.`);
    child.unref();
    const url = `http://127.0.0.1:${port}/`;
    if (!a['khong-mo']) openApp(url + hash);
    console.log(`Đã mở Nhịp tại ${url} (tự tắt khi bạn đóng mọi trang Nhịp).`);
    return 0;
  } finally {
    lock.release();
  }
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, async (e) => { await alert(`Không mở được Nhịp: ${e.message}`, { kind: 'error', timeoutMs: ALERT_MS }); process.exitCode = 1; });
}
