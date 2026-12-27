/**
 * Trình cài, trình gỡ Nhịp (Windows: Cai-dat-Nhip.cmd, Go-cai-dat-Nhip.cmd; macOS: Cai-dat-Nhip.command, ứng dụng
 * "Gỡ cài đặt Nhịp TOEIC"):
 *   node tools/install.mjs [--target <thư mục>] [--no-shortcuts] [--no-open]
 *   node tools/install.mjs --uninstall [--target <thư mục>] [--hoi | --yes] [--xoa-du-lieu [--thung-rac]]
 *   node tools/install.mjs --chi-tat [--target <thư mục>]   (chỉ tắt Nhịp của thư mục cài này; mã thoát 0, 3, 4: xem stopOnly)
 *
 * Cài (cho riêng người dùng này, không cần quyền quản trị, không sửa PATH):
 * - Thư mục: Windows %LOCALAPPDATA%\Programs\Nhip; macOS, Linux ~/Nhip. Thư mục đã có tệp khác (không phải Nhịp) thì từ chối.
 * - Cài bản mới đè bản cũ: chép tệp ứng dụng, KHÔNG BAO GIỜ đụng dữ liệu học và tài liệu lớp (du-lieu/, content/sessions/,
 *   content/_inbox/, tai-lieu/); dựng lại data/content.js từ content/sessions/ của máy đó. Nhịp đang chạy thì tự tắt trước
 *   (POST /api/shutdown, như bấm tắt: dữ liệu đã lưu, trang đang mở tự gửi lại phần chưa lưu khi Nhịp mở lại).
 * - Tệp được chép theo nội dung (không kèm nhãn "tải từ Internet" của tệp zip), để hệ điều hành không hỏi lại mỗi lần mở.
 * - Dấu nhận bản cài .nhip-cai-dat.json: trình gỡ chỉ chạy trên thư mục có dấu này (hoặc đúng cấu trúc của Nhịp).
 * - Windows: lối tắt "Nhịp TOEIC" trên Desktop và Start Menu chạy tools\launch.mjs (không cửa sổ dòng lệnh ở lại); mục
 *   "Nhịp TOEIC" trong Cài đặt → Ứng dụng (một khoá của riêng người dùng: HKCU\…\Uninstall\NhipTOEIC) để gỡ như mọi ứng dụng.
 * - macOS: ~/Applications/Nhịp TOEIC.app (mở) và ~/Applications/Gỡ cài đặt Nhịp TOEIC.app (gỡ), có trong Launchpad, Spotlight.
 * - Chuyển dữ liệu TOEIC Grader cũ (%LOCALAPPDATA%\toeic-grader) sang du-lieu/noi-viet, một chiều, giữ bản gốc (ADR-006 Q9).
 *
 * Gỡ: tắt Nhịp đang chạy, gỡ lịch báo thức khỏi Windows (sau khi tắt Nhịp, TRƯỚC khi xoá tệp, cả khi thư mục cài không còn; chỉ lịch
 *   trỏ đúng thư mục này; hỏng chỉ ghi một dòng), gỡ lối tắt, mục Ứng dụng, ứng dụng macOS, rồi tệp ứng dụng (kể cả bộ máy Nói & Viết engine/.venv).
 * - Mặc định giữ dữ liệu học trong thư mục cài (cài lại là thấy đủ như cũ).
 * - --hoi (nhấp đúp tệp gỡ, mục Ứng dụng, ứng dụng gỡ): hộp thoại chọn "giữ dữ liệu học", "gỡ sạch" hoặc "huỷ"; gỡ sạch thì
 *   dữ liệu học vào Thùng rác (khôi phục được), không xoá vĩnh viễn; không chuyển được thì giữ nguyên, báo lại.
 * - --xoa-du-lieu: xoá cả dữ liệu học (vĩnh viễn; thêm --thung-rac để chuyển vào Thùng rác). --yes: không hỏi.
 * - Chỉ xoá tệp nằm trong thư mục cài, không đi theo liên kết tượng trưng ra ngoài; từ chối thư mục hệ thống, thư mục nhà.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alert, choose, trash } from './lib/dialog.mjs';
import { runPs } from './lib/ps.mjs';
import { cookieHeaderFor } from './lib/cookie.mjs';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Dữ liệu của người học trong thư mục cài: không ghi đè, không xoá khi cập nhật hay gỡ (trừ khi người học chọn gỡ sạch). */
export const USER_DATA = ['du-lieu', 'content/sessions', 'content/_inbox', 'tai-lieu'];
/** Dấu nhận bản cài (thư mục gốc của bản cài): trình gỡ chỉ chạy trên thư mục có dấu này. Giữ lại khi gỡ mà giữ dữ liệu học. */
export const MARKER = '.nhip-cai-dat.json';
const APP_ID = 'nhip-toeic';
const APP_NAME = 'Nhịp TOEIC';
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const k = a.slice(2);
    if (['no-shortcuts', 'no-open', 'uninstall', 'xoa-du-lieu', 'thung-rac', 'yes', 'hoi', 'chi-tat'].includes(k)) out[k] = true; else out[k] = argv[++i];
  }
  return out;
}

const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function defaultTarget(env = process.env, platform = process.platform) {
  if (platform === 'win32') {
    const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(local, 'Programs', 'Nhip');
  }
  // macOS, Linux: thư mục nhà, dễ thấy; không đặt trong ~/Documents (iCloud có thể đồng bộ dở tệp SQLite) hay ~/Library
  return path.join(env.HOME || os.homedir(), 'Nhip');
}

/** Thư mục dữ liệu của TOEIC Grader độc lập trước đây (%LOCALAPPDATA%\toeic-grader). */
export function legacyGraderDir(env = process.env) {
  const local = env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return path.join(local, 'toeic-grader');
}

/** Mục cấp trên cùng của thư mục Grader cũ KHÔNG phải dữ liệu học: bộ nhớ đệm của nhà phát triển (dev-cache, hàng GB), nhật ký gọi MCP cuối. */
const legacySkip = (name, isDir) => (isDir ? /(^|[-_.])cache$/i.test(name) : /^mcp_last_call\.json$/i.test(name));

/**
 * Chuyển dữ liệu TOEIC Grader cũ sang <target>\du-lieu\noi-viet (ADR-006 Q9).
 * Chỉ sao chép một chiều khi chưa có dữ liệu đích; không xoá hay sửa bản gốc.
 * Bỏ qua (không sao chép): *-cache (dev-cache của nhà phát triển, có thể hàng GB), mcp_last_call.json, .tmp.
 * Giữ models/: engine đọc <dữ liệu>/models (runner.models_dir), có sẵn thì khỏi tải lại mô hình (chạy offline).
 * Trả { migrated, from, to, copied, bytes, skipped: [tên mục bỏ qua] }.
 */
export function migrateLegacyGraderData(target, { legacyDir = null, env = process.env } = {}) {
  const src = legacyDir ? path.resolve(legacyDir) : legacyGraderDir(env);
  const dest = path.join(target, 'du-lieu', 'noi-viet');
  if (!fs.existsSync(path.join(src, 'toeic.sqlite3'))) {
    return { migrated: false, reason: 'no-legacy', copied: 0 };
  }
  if (fs.existsSync(path.join(dest, 'toeic.sqlite3'))) {
    return { migrated: false, reason: 'already-exists', copied: 0 };
  }
  let copied = 0, bytes = 0;
  const skipped = [];
  const walkAndCopy = (fromDir, toDir, top) => {
    fs.mkdirSync(toDir, { recursive: true });
    for (const d of fs.readdirSync(fromDir, { withFileTypes: true })) {
      if (d.name === '.tmp' || d.name.endsWith('.tmp')) continue;
      if (top && legacySkip(d.name, d.isDirectory())) { skipped.push(d.name); continue; }
      const fromPath = path.join(fromDir, d.name);
      const toPath = path.join(toDir, d.name);
      if (d.isDirectory()) {
        walkAndCopy(fromPath, toPath, false);
      } else if (d.isFile()) {
        if (fs.existsSync(toPath)) continue;
        fs.mkdirSync(path.dirname(toPath), { recursive: true });
        fs.copyFileSync(fromPath, toPath);
        copied++;
        try { bytes += fs.statSync(toPath).size; } catch { /* bỏ qua */ }
      }
    }
  };
  walkAndCopy(src, dest, true);
  return { migrated: true, from: src, to: dest, copied, bytes, skipped };
}

const rel = (p) => p.split(path.sep).join('/');
const isUserData = (r) => USER_DATA.some((d) => r === d || r.startsWith(`${d}/`));
/**
 * Thư mục gom "Dữ liệu học Nhịp …" (trashUserData; trình cài một tệp: "Dữ liệu học Nhịp TOEIC …") còn sót khi chuyển vào
 * Thùng rác hỏng mà trả về chỗ cũ cũng hỏng, hay máy tắt giữa chừng: dữ liệu học, trình gỡ không bao giờ xoá (kể cả gỡ sạch).
 */
const STAGE_PREFIX = 'Dữ liệu học ';
const isStage = (r) => r.startsWith(STAGE_PREFIX);
const isKept = (r) => isUserData(r) || r === MARKER || isStage(r);
/** Lượt gỡ này xoá r không: gỡ sạch (wipe) xoá cả dữ liệu học và dấu nhận, nhưng không bao giờ đụng thư mục gom còn sót. */
const removable = (r, wipe) => !isStage(r) && (wipe || !isKept(r));

/**
 * Mọi tệp của gói (đường dẫn tương đối, dấu "/"). links: kể cả liên kết tượng trưng, không đi vào chúng. Môi trường Python
 * của Nói & Viết (engine/.venv) trên macOS, Linux có liên kết (bin/python → python3.12, lib64 → lib); bỏ qua chúng thì gỡ
 * cài đặt để sót engine/.venv và không xoá được thư mục cài, kể cả với --xoa-du-lieu.
 */
function listFiles(dir, base = dir, { links = false } = {}) {
  const out = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...listFiles(p, base, { links }));
    else if (d.isFile() || (links && d.isSymbolicLink())) out.push(rel(path.relative(base, p)));
  }
  return out;
}

/**
 * Chép gói vào target. Tệp trong vùng dữ liệu người học: chỉ chép khi chưa có (README.md giữ chỗ).
 * data/content.js đã có (dựng từ bài của người học) thì giữ, dựng lại sau. Trả { copied, kept }.
 */
/** Ngủ đồng bộ (trình cài chạy tuần tự, không có vòng sự kiện cần giữ). */
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* bỏ qua */ } };

/**
 * Ghi tệp, thử lại khi Windows tạm khoá (EBUSY, EPERM, EACCES): phần mềm diệt virus đang quét node.exe vừa chép, hay tiến trình
 * Nhịp vừa thoát chưa nhả ảnh tệp. Tối đa khoảng 10 giây rồi mới ném lỗi (trình cài báo chưa xong như cũ).
 */
export function writeFileRetry(to, data, { write = fs.writeFileSync, wait = sleepSync, win = isWin, tries = 8 } = {}) {
  for (let i = 0; ; i++) {
    try { write(to, data); return i; } catch (e) {
      if (!win || i >= tries - 1 || !['EBUSY', 'EPERM', 'EACCES'].includes(e && e.code)) throw e;
      wait(Math.min(2000, 250 * 2 ** i));
    }
  }
}

/** Đổi tên tệp, thử lại khi Windows tạm khoá tệp đích (đang chạy, đang bị quét), như writeFileRetry. */
export function renameRetry(from, to, { rename = fs.renameSync, wait = sleepSync, win = isWin, tries = 8 } = {}) {
  for (let i = 0; ; i++) {
    try { rename(from, to); return i; } catch (e) {
      if (!win || i >= tries - 1 || !['EBUSY', 'EPERM', 'EACCES'].includes(e && e.code)) throw e;
      wait(Math.min(2000, 250 * 2 ** i));
    }
  }
}

/**
 * Ghi trọn tệp mới cạnh tệp cũ (<tệp>.moi) rồi đổi tên đè lên: mất điện hay bị tắt giữa chừng thì tệp cũ còn nguyên, không
 * thành tệp ghi dở (index.html, node.exe cụt làm ứng dụng không mở được). Đổi tên hỏng thì xoá tệp tạm và báo lỗi như cũ.
 */
export function writeAtomic(to, data, { write, rename } = {}) {
  const tmp = `${to}.moi`;
  writeFileRetry(tmp, data, write ? { write } : undefined);
  try { renameRetry(tmp, to, rename ? { rename } : undefined); } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* bỏ qua */ }
    throw e;
  }
}

export function copyApp(src, target, { write, rename } = {}) {
  let copied = 0, kept = 0;
  for (const r of listFiles(src)) {
    const to = path.join(target, ...r.split('/'));
    if ((isUserData(r) || r === 'data/content.js') && fs.existsSync(to)) { kept++; continue; }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // Chép theo nội dung, không kèm luồng dữ liệu phụ (Zone.Identifier) hay thuộc tính cách ly (com.apple.quarantine)
    const data = fs.readFileSync(path.join(src, ...r.split('/')));
    // Tệp đã giống hệt (vd. runtime/node.exe cùng phiên bản khi cập nhật) thì không ghi lại: khỏi đụng tệp đang bị quét/khoá
    let same = false;
    try { const cur = fs.readFileSync(to); same = cur.length === data.length && cur.equals(data); } catch { same = false; }
    if (!same) writeAtomic(to, data, { write, rename });
    if (!isWin) { try { fs.chmodSync(to, fs.statSync(path.join(src, ...r.split('/'))).mode & 0o777); } catch { /* bỏ qua */ } }
    copied++;
  }
  return { copied, kept };
}

/**
 * Thư mục mã của gói (cùng danh sách cho phép với INCLUDE_DIRS của tools/package.mjs và APP_DIRS của trình cài một tệp): khi
 * cập nhật, tệp trong các thư mục này mà gói mới không còn thì bị xoá (pruneStale). Ngoài các thư mục này không xoá gì.
 */
export const CODE_DIRS = ['assets', 'css', 'js', 'tools', 'docs', 'content/schema', 'content/examples', 'engine/src', '.claude/skills/them-bai-hoc'];
/** Đoạn đường dẫn không bao giờ dọn, dù nằm trong thư mục mã: dữ liệu học, tệp tạm, mô hình, môi trường Python, kho git. */
const NEVER_PRUNE_SEGMENTS = new Set(['du-lieu', 'tai-lieu', '.tmp', 'models', '.venv', 'node_modules', '__pycache__', '.git']);
/** Tệp riêng của người học hay của máy (gói không bao giờ mang, tools/package.mjs EXCLUDE): không dọn. */
const NEVER_PRUNE = [/\.private\.json$/, /(^|\/)settings\.local\.json$/, /^docs\/thu-nghiem\//];

/** Tệp r (tương đối, dấu "/") được phép dọn khi cập nhật: nằm trong thư mục mã, không chạm vùng cấm. Hàm thuần. */
export function prunable(r) {
  const parts = String(r).split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  if (!CODE_DIRS.some((d) => r.startsWith(`${d}/`))) return false;
  // tools/evals/ của gói 2.8.0 trở về trước chứa dữ liệu giả có thư mục con tên tai-lieu: vẫn là tệp của gói
  if (!r.startsWith('tools/evals/') && parts.some((p) => NEVER_PRUNE_SEGMENTS.has(p))) return false;
  if (NEVER_PRUNE.some((re) => re.test(r))) return false;
  return !isKept(r);
}

/**
 * Cập nhật: xoá tệp mã của bản trước mà gói mới (src) không còn, để không sót tệp đã bỏ (một mô-đun cũ còn được nạp, một công
 * cụ cũ chạy nhầm). Chỉ đi trong CODE_DIRS của thư mục cài, không theo liên kết tượng trưng (xoá liên kết là xoá chính nó), không
 * bao giờ đụng dữ liệu học, du-lieu, tai-lieu, .tmp, models, engine/.venv. Tệp đang bị khoá thì bỏ qua (trả trong failed).
 * Trả { removed, failed } (đường dẫn tương đối). rm để kiểm thử.
 */
export function pruneStale(src, target, { rm = (f) => fs.rmSync(f, { force: true, maxRetries: 3, retryDelay: 200 }) } = {}) {
  const fresh = new Set(listFiles(src));
  const removed = [], failed = [];
  for (const d of CODE_DIRS) {
    const dir = path.join(target, ...d.split('/'));
    let st = null;
    try { st = fs.lstatSync(dir); } catch { /* chưa có */ }
    if (!st || !st.isDirectory()) continue; // liên kết tượng trưng tới thư mục khác: không đi vào
    for (const sub of listFiles(dir, dir, { links: true })) {
      const r = `${d}/${sub}`;
      if (fresh.has(r) || !prunable(r)) continue;
      try { rm(path.join(target, ...r.split('/'))); removed.push(r); } catch { failed.push(r); }
    }
    prune(dir, dir);
  }
  return { removed, failed };
}

/**
 * Ghi dấu nhận bản cài. dangCai: lần cài đầu ghi dấu này TRƯỚC khi chép (kèm dangCai: true), để cài dở (mất điện, ổ đầy, bị tắt
 * giữa chừng) thì chạy lại trình cài hay gỡ vẫn nhận ra thư mục là của Nhịp; cài xong ghi lại dấu đầy đủ, không còn dangCai.
 */
export function writeMarker(target, { version = '', dangCai = false } = {}) {
  const old = readJson(path.join(target, MARKER)) || {};
  const data = { app: APP_ID, version, installedAt: old.installedAt || new Date().toISOString(), updatedAt: new Date().toISOString(), platform: process.platform };
  if (dangCai) data.dangCai = true;
  fs.writeFileSync(path.join(target, MARKER), `${JSON.stringify(data, null, 2)}\n`);
}

// Đường dẫn thật trước khi so: Windows có tên ngắn 8.3 (C:\Users\RUNNER~1\…, os.tmpdir() hay trả kiểu này), macOS có /tmp →
// /private/tmp; so chuỗi thô thì một thư mục được bảo vệ đổi cách viết là lọt qua chốt an toàn
const norm = (p) => {
  let r = path.resolve(p);
  try { r = fs.realpathSync.native(r); } catch { /* chưa có: so theo đường dẫn đã chuẩn hoá */ }
  r = r.replace(/[\\/]+$/, '') || r;
  return isWin || isMac ? r.toLowerCase() : r;
};

/** Thư mục không bao giờ được cài vào hay gỡ (gốc ổ đĩa, thư mục nhà và các thư mục quen thuộc của nó, thư mục hệ thống). */
function protectedDirs(env = process.env) {
  const home = os.homedir();
  const list = [home, ...['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Movies', 'AppData', 'Library', 'Applications', 'OneDrive'].map((d) => path.join(home, d)),
    env.SystemRoot, env.windir, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, env.LOCALAPPDATA, env.APPDATA, env.USERPROFILE,
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'), os.tmpdir(),
    '/', '/Applications', '/System', '/Library', '/Users', '/usr', '/bin', '/sbin', '/etc', '/var', '/opt', '/tmp', '/home', '/root'];
  return new Set(list.filter(Boolean).map(norm));
}

/** Thư mục là bản cài Nhịp: có dấu nhận bản cài, hoặc đúng cấu trúc của Nhịp (bản cài trước khi có dấu, hay bản chạy tại chỗ). */
export function isNhipDir(dir) {
  const m = readJson(path.join(dir, MARKER));
  if (m && m.app === APP_ID) return true;
  const pkg = readJson(path.join(dir, 'package.json'));
  return !!(pkg && pkg.name === 'nhip-toeic' && fs.existsSync(path.join(dir, 'index.html')) && fs.existsSync(path.join(dir, 'tools', 'install.mjs')));
}

/**
 * Lý do không được gỡ thư mục này (null: được). Bản cài dở chưa có dấu nhận bản cài (trình cài 2.4.0 trở về trước bị dừng giữa
 * lúc chép) cũng gỡ được: mọi tệp trong đó là tệp của gói src (isPartialCopy), nên trình gỡ chỉ xoá đúng tệp của Nhịp. Chỉ dò khi
 * src là gói hay bản cài Nhịp: bản sao install.mjs trong thư mục tạm của Go-cai-dat-Nhip.cmd thì src là chính thư mục tạm, không dò.
 */
export function uninstallRefusal(target, { src = SRC } = {}) {
  if (protectedDirs().has(norm(target))) return `${target} là thư mục hệ thống hoặc thư mục cá nhân, không phải thư mục cài Nhịp`;
  if (!fs.existsSync(target)) return `không thấy ${target}`;
  const partial = () => norm(src) !== norm(target) && isNhipDir(src) && isPartialCopy(target, src);
  if (!isNhipDir(target) && !partial()) return `${target} không phải thư mục cài Nhịp (không có ${MARKER})`;
  // Kho mã nguồn (git clone) có cùng cấu trúc với bản cài: không bao giờ gỡ nó
  if (fs.existsSync(path.join(target, '.git'))) return `${target} là kho mã nguồn (có .git), không phải bản cài`;
  return null;
}

/**
 * Bản cài dở chưa có dấu nhận bản cài (trình cài trước 2.5 chép tệp rồi mới ghi dấu; bị tắt ngay sau khi tạo thư mục): mọi tệp
 * trong dir nằm đúng đường dẫn của một tệp trong gói src (hoặc tệp tạm "<tệp>.moi" của writeAtomic), và có ít nhất một tệp trong
 * thư mục mã của Nhịp (CODE_DIRS), không chỉ README.md hay index.html. Không đi vào liên kết tượng trưng; quá limit tệp thì thôi
 * (thư mục lớn của người khác). Cài đè chỉ ghi lên đúng các đường dẫn của gói, gỡ chỉ xoá đúng các tệp đó, nên không đụng tệp nào
 * khác.
 */
export function isPartialCopy(dir, src = SRC, { limit = 20000 } = {}) {
  let pkg;
  try { pkg = new Set(listFiles(src)); } catch { return false; }
  let own = false, n = 0;
  const walk = (d, base) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = base ? `${base}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!walk(path.join(d, e.name), r)) return false; continue; }
      if (!e.isFile() || ++n > limit) return false;
      const f = pkg.has(r) ? r : (r.endsWith('.moi') && pkg.has(r.slice(0, -4)) ? r.slice(0, -4) : '');
      if (!f) return false;
      if (CODE_DIRS.some((c) => f.startsWith(`${c}/`))) own = true;
    }
    return true;
  };
  try { return walk(dir, '') && own; } catch { return false; }
}

/** Lý do không được cài vào thư mục này (null: được). Thư mục rỗng, chưa có, bản cài Nhịp hay bản cài dở thì được. */
export function installRefusal(target, { src = SRC } = {}) {
  if (protectedDirs().has(norm(target))) return `${target} là thư mục hệ thống hoặc thư mục cá nhân: chọn một thư mục riêng cho Nhịp`;
  if (!fs.existsSync(target)) return null;
  if (!fs.statSync(target).isDirectory()) return `${target} là một tệp`;
  if (!fs.readdirSync(target).length || isNhipDir(target) || isPartialCopy(target, src)) return null;
  return `${target} đã có tệp khác (không phải Nhịp): chọn thư mục khác bằng --target`;
}

/**
 * Số byte sắp ghi khi chép gói src vào target: tệp chưa có hoặc khác cỡ (cập nhật); tệp cùng cỡ coi như giống, dữ liệu học đã có
 * được giữ. Hơi dư cho bản cập nhật (tệp cũ chỉ được nhả sau khi đổi tên), như vậy là an toàn.
 */
export function bytesToCopy(src, target) {
  let need = 0;
  for (const r of listFiles(src)) {
    const parts = r.split('/');
    let cur = -1;
    try { cur = fs.statSync(path.join(target, ...parts)).size; } catch { /* chưa có */ }
    if ((isUserData(r) || r === 'data/content.js') && cur >= 0) continue;
    const size = fs.statSync(path.join(src, ...parts)).size;
    if (size !== cur) need += size;
  }
  return need;
}

/** Chừa thêm cho data/content.js dựng lại, cơ sở dữ liệu học, nhật ký những ngày đầu. */
export const SPACE_MARGIN = 32 * 1048576;

/** Chỗ trống (byte) của ổ chứa target, đo ở thư mục cha gần nhất đã có; null khi không đo được (statfs lỗi, Node quá cũ). */
export function freeBytes(target, { statfs = fs.statfsSync } = {}) {
  if (typeof statfs !== 'function') return null;
  let d = path.resolve(target);
  for (;;) {
    try { const st = statfs(d); return Number(st.bavail) * Number(st.bsize); } catch (e) {
      const up = path.dirname(d);
      if (up === d || !e || e.code !== 'ENOENT') return null;
      d = up;
    }
  }
}

/** Lý do không cài vì ổ không đủ chỗ (null: đủ, hoặc không đo được thì cứ cài, ổ đầy giữa chừng vẫn báo rõ). statfs để kiểm thử. */
export function spaceRefusal(src, target, { statfs } = {}) {
  const free = freeBytes(target, statfs ? { statfs } : undefined);
  if (free === null || !Number.isFinite(free)) return null;
  const need = bytesToCopy(src, target) + SPACE_MARGIN;
  if (free >= need) return null;
  return `ổ đĩa chứa ${target} không đủ chỗ trống: cần khoảng ${mb(need)}, còn ${mb(free)}. Dọn bớt tệp trên ổ này rồi chạy lại trình cài`;
}

/** Lời báo khi ổ đầy giữa chừng (lỗi ENOSPC lúc chép, dựng nội dung, ghi dấu): nói rõ việc cần làm, không in mã lỗi trơn. */
export function diskFullText(target, { uninstall = false } = {}) {
  return `Ổ đĩa chứa ${target} đã đầy giữa chừng. Dọn bớt tệp trên ổ này rồi chạy lại ${uninstall ? 'trình gỡ' : 'trình cài: tệp đã chép được giữ, trình cài chép tiếp phần còn lại'}.`;
}

/** Chạy việc cài hay gỡ (job); ổ đầy giữa chừng (ENOSPC) thì in diskFullText và trả mã 1, không in "Lỗi: ENOSPC…" trơn. log để kiểm thử. */
export async function withDiskFullNote(target, uninstall, job, { log = console.log } = {}) {
  try { return await job(); } catch (e) {
    if (!e || e.code !== 'ENOSPC') throw e;
    log(`▲ ${diskFullText(target, { uninstall })}`);
    return 1;
  }
}

/** node dùng cho lối tắt và MCP: runtime\node.exe (runtime/node) của gói nếu có, không thì node trên PATH. */
export function nodeFor(target, { check = !isWin } = {}) {
  const rt = path.join(target, 'runtime', isWin ? 'node.exe' : 'node');
  if (!fs.existsSync(rt)) return 'node';
  // macOS, Linux: runtime/node tải về có thể không chạy được (macOS cũ, sai chip, tệp hỏng): khi đó dùng node trên PATH, không gắn
  // một tệp hỏng vào ứng dụng, MCP, trình gỡ. Windows: runtime\node.exe là của gói, không thử chạy (giữ cách cũ)
  if (check) {
    const r = spawnSync(rt, ['-e', '0'], { stdio: 'ignore', timeout: 15000, windowsHide: true });
    if (r.status !== 0) return 'node';
  }
  return rt;
}
/** Như nodeFor nhưng luôn là đường dẫn đầy đủ (lối tắt, ứng dụng macOS chạy không có PATH của dòng lệnh). */
const nodeAbs = (target) => { const n = nodeFor(target); return n === 'node' ? process.execPath : n; };

/** Cấu hình MCP trong thư mục cài (Claude Code, Cursor, VS Code): trỏ tới node kèm gói khi máy không có node trên PATH.
 * Khi đó trợ lý cũng không chạy được lệnh `node tools/content.mjs …`, nên bỏ --chi-doc: MCP là đường ghi duy nhất, đủ công cụ. */
export function pointMcpToRuntime(target, { onPath = hasNodeOnPath() } = {}) {
  const node = nodeFor(target);
  if (onPath || node === 'node') return 0;
  let n = 0;
  for (const f of ['.mcp.json', '.cursor/mcp.json', '.vscode/mcp.json']) {
    const file = path.join(target, ...f.split('/'));
    if (!fs.existsSync(file)) continue;
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const key of ['mcpServers', 'servers']) {
      const nhip = j[key] && j[key].nhip;
      if (!nhip || nhip.command !== 'node') continue;
      nhip.command = node;
      if (Array.isArray(nhip.args)) nhip.args = nhip.args.filter((x) => x !== '--chi-doc');
      n++;
    }
    fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
  }
  return n;
}

function hasNodeOnPath(env = process.env) {
  const exe = isWin ? ['node.exe'] : ['node'];
  return String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)
    .some((d) => exe.some((e) => { try { return fs.statSync(path.join(d, e)).isFile(); } catch { return false; } }));
}

/** Dựng lại data/content.js trong thư mục cài bằng tools/content.mjs của bản mới. */
function rebuild(target) {
  const r = spawnSync(nodeFor(target), [path.join(target, 'tools', 'content.mjs'), 'build'], { cwd: target, encoding: 'utf8', windowsHide: true, timeout: 120000 });
  return { ok: r.status === 0, text: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

// ---------- Nhịp đang chạy: tìm và tắt ----------

/** Cổng và mã thông báo của Nhịp thuộc thư mục cài này (du-lieu/.cong, du-lieu/.token). */
function serverOf(target) {
  const data = path.join(target, 'du-lieu');
  const saved = Number(readText(path.join(data, '.cong'))) || 0;
  return { token: readText(path.join(data, '.token')), saved, ports: [...new Set([saved, ...Array.from({ length: 10 }, (_, i) => 5180 + i)].filter(Boolean))] };
}

const isSocketReset = (err) => {
  const code = String(err?.cause?.code || err?.code || '');
  const msg = String(err?.cause?.message || err?.message || '');
  return /^(ECONNRESET|EPIPE|UND_ERR_SOCKET|UND_ERR_CLOSED)$/.test(code) || /other side closed|socket/i.test(msg);
};

const isTimeout = (err) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

/** Còn tiến trình nào của bản cài này không (không tắt gì). Không hỏi được danh sách tiến trình thì coi là còn. */
function stillRunning(target) {
  const procs = listProcesses();
  return !procs.length || stopLeftoverProcesses(target, { list: () => procs, kill: () => {} }).length > 0;
}

/** Còn tiến trình máy chủ (tools/server.mjs) của thư mục này không; trình mở (launch.mjs) hỏi trước khi mở thêm máy chủ. */
export function serverRunning(target, { list = listProcesses } = {}) {
  const procs = list() || [];
  if (!procs.length) return true; // không hỏi được: coi là còn
  const servers = procs.filter((p) => /tools[\\/]server\.mjs/i.test(p.cmd || ''));
  return stopLeftoverProcesses(target, { list: () => servers, kill: () => {} }).length > 0;
}

/**
 * Cổng này có Nhịp của mã thông báo này không: 'nhip' | 'khong' | 'im-lang' (nhận kết nối mà quá hạn không trả lời).
 * waitMs > 0: chưa trả lời kịp thì hỏi lại tới hết hạn (máy chậm, ổ đĩa bận, Nhịp đang sao lưu).
 */
async function askHealth(base, headers, waitMs) {
  const end = Date.now() + waitMs;
  for (let resets = 0; ;) {
    try {
      const r = await fetch(`${base}/api/health`, { headers, signal: AbortSignal.timeout(Math.max(1200, waitMs / 4)) });
      if (r.status !== 200) { await r.body?.cancel?.().catch(() => {}); return 'khong'; }
      const j = await r.json().catch((err) => { if (isTimeout(err)) throw err; return {}; });
      return j?.app === APP_ID ? 'nhip' : 'khong';
    } catch (err) {
      if (isTimeout(err)) { if (Date.now() < end) continue; return 'im-lang'; }
      if (isSocketReset(err) && resets++ === 0) continue;
      return 'khong';
    }
  }
}

/**
 * Tắt Nhịp của thư mục cài này nếu đang chạy (máy chủ chạy ẩn, không còn cửa sổ để đóng). Trả 'khong-chay' | 'da-tat' |
 * 'ban-cu' (bản cũ chưa có lệnh tắt: phải đóng cửa sổ Nhịp bằng tay) | 'khong-tat-duoc'.
 * Cổng ghi trong du-lieu/.cong được đợi tới probeMs. Hết hạn mà tiến trình của bản cài vẫn còn (alive) thì trả 'khong-tat-duoc', để
 * nơi gọi báo người học đóng Nhịp chứ không tắt cứng (stopLeftoverProcesses) một máy chủ có thể đang ghi CSDL.
 */
export async function stopRunning(target, { timeoutMs = 25000, probeMs = 20000, alive = stillRunning } = {}) {
  const { token, saved, ports } = serverOf(target);
  if (!token) return 'khong-chay';
  // connection: 'close' tránh giữ socket keep-alive quá keepAliveTimeout (5s) trong pool undici gây ECONNRESET ở lượt gọi sau
  for (const port of ports) {
    const base = `http://127.0.0.1:${port}`;
    // Cookie tên theo cổng kèm tên cũ (tools/lib/cookie.mjs): tắt được cả máy chủ bản trước khi cài đè
    const headers = { cookie: cookieHeaderFor(port, token), connection: 'close' };
    const st = await askHealth(base, headers, port === saved ? probeMs : 0);
    if (st === 'im-lang' && port === saved && alive(target)) return 'khong-tat-duoc';
    if (st !== 'nhip') continue;
    let r;
    try {
      r = await fetch(`${base}/api/shutdown`, { method: 'POST', headers: { ...headers, 'X-Nhip': '1', 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5000) });
      await r.body?.cancel?.().catch(() => {});
    } catch { r = null; }
    if (r && r.status === 404) return 'ban-cu';
    // Tắt xong hẳn khi cổng đã đóng VÀ du-lieu/.cong đã mất: máy chủ đóng cổng trước, rồi chờ bộ máy Nói & Viết thoát, sao lưu,
    // đóng CSDL, cuối cùng mới xoá .cong. Chỉ chờ cổng đóng thì bộ máy (Python) có thể còn ghi tệp (__pycache__) hay giữ khoá
    // tệp (Windows) đúng lúc trình gỡ đang xoá.
    const portFile = path.join(target, 'du-lieu', '.cong');
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      let up = true;
      try {
        const hr = await fetch(`${base}/api/health`, { headers, signal: AbortSignal.timeout(800) });
        await hr.body?.cancel?.().catch(() => {});
      } catch { up = false; }
      if (!up && readText(portFile) !== String(port)) { await sleep(isWin ? 1000 : 200); return 'da-tat'; }
      await sleep(300);
    }
    return 'khong-tat-duoc';
  }
  return 'khong-chay';
}

// ---------- Tiến trình còn sót của bản cài ----------

/**
 * Ghép đầu ra của hai lệnh `ps -axww -o pid=,ppid=,comm=` (tệp chạy, có thể chứa dấu cách: là phần còn lại của dòng) và
 * `ps -axww -o pid=,args=` (dòng lệnh) thành [{ pid, ppid, exe, cmd }], cùng dạng với bản Windows. Hàm thuần (kiểm thử ở mọi hệ điều hành).
 */
export function parsePs(commOut, argsOut) {
  const rows = new Map();
  for (const line of String(commOut || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.*\S)\s*$/);
    if (m) rows.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), exe: m[3], cmd: '' });
  }
  for (const line of String(argsOut || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(.*\S)\s*$/);
    const row = m && rows.get(Number(m[1]));
    if (row) row.cmd = m[2];
  }
  return [...rows.values()];
}

/** Danh sách tiến trình: [{ pid, ppid, exe, cmd }]. Rỗng khi không hỏi được. Windows: CIM; macOS, Linux: ps. */
export function listProcesses() {
  if (!isWin) {
    const ps = (cols) => spawnSync('ps', ['-axww', '-o', cols], { encoding: 'utf8', timeout: 15000, maxBuffer: 64 * 1024 * 1024 });
    const a = ps('pid=,ppid=,comm='), b = ps('pid=,args=');
    return a.status === 0 && b.status === 0 ? parsePs(a.stdout, b.stdout) : [];
  }
  const r = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\nGet-CimInstance Win32_Process | Select-Object @{n='pid';e={[int]$_.ProcessId}}, @{n='ppid';e={[int]$_.ParentProcessId}}, @{n='exe';e={$_.ExecutablePath}}, @{n='cmd';e={$_.CommandLine}} | ConvertTo-Json -Compress");
  try { const j = JSON.parse(String(r.stdout || '').trim() || '[]'); return Array.isArray(j) ? j : [j]; } catch { return []; }
}

/**
 * Tắt một tiến trình cùng cây con của nó. Windows: taskkill /T /F. macOS, Linux: SIGTERM cho cả cây (con trước), chờ tối đa
 * waitMs, tiến trình nào còn sống thì SIGKILL. send, procs, waitMs để kiểm thử.
 */
export function killTree(pid, { send = (p, sig) => process.kill(p, sig), procs = listProcesses, waitMs = 2000, win = isWin } = {}) {
  if (win) { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 30000 }); return; }
  const all = procs() || [];
  const tree = [Number(pid)];
  for (let i = 0; i < tree.length; i++) for (const p of all) if (Number(p.ppid) === tree[i] && !tree.includes(Number(p.pid))) tree.push(Number(p.pid));
  const order = tree.reverse();
  const alive = (p) => { try { send(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  for (const p of order) { try { send(p, 'SIGTERM'); } catch { /* đã thoát hoặc không phải của mình */ } }
  const t0 = Date.now();
  while (order.some(alive) && Date.now() - t0 < waitMs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  for (const p of order) if (alive(p)) { try { send(p, 'SIGKILL'); } catch { /* bỏ qua */ } }
}

/**
 * Tắt tiến trình còn sót của ĐÚNG bản cài này (vd. trình mở launch.mjs đang chờ hộp thoại lỗi, bộ máy Nói & Viết mồ côi): tệp
 * chạy nằm trong thư mục cài, hoặc Node/Python (của máy) có dòng lệnh trỏ tới <cài>\tools\ (không đụng trình soạn thảo hay chương trình khác); kèm mọi tiến trình con (python.exe của .venv sinh ra
 * Python gốc ở ngoài thư mục cài). So đường dẫn không phân biệt hoa thường, theo ranh giới thư mục (Nhip2 không dính "Nhip").
 * Không bao giờ đụng chính mình và tiến trình cha. list, kill, self để kiểm thử. Trả danh sách pid đã tắt.
 */
export function stopLeftoverProcesses(target, { list = listProcesses, kill = killTree, self = process.pid, short = shortPath } = {}) {
  // Windows có thể ghi đường dẫn tiến trình ở dạng 8.3 (C:\Users\NGUYEN~1\…) khi tên có dấu hay dấu cách: so cả dạng đó
  const roots = [path.resolve(target), real(target), short(target)].filter(Boolean);
  const procs = list() || [];
  const { hit, top } = leftoverPids(procs, roots, self);
  for (const pid of top) { try { kill(pid); } catch { /* bỏ qua */ } }
  return hit;
}

/**
 * Dạng 8.3 của đường dẫn trên Windows (rỗng ở hệ khác, khi thư mục không có, hoặc khi ổ đĩa tắt tên ngắn). Đường dẫn đi qua biến môi
 * trường: ghép ("…") vào câu lệnh cho cmd.exe thì Node đổi " thành \" và %~sI trả đường dẫn hỏng. run để kiểm thử.
 */
export function shortPath(p, { win = isWin, run = powershell } = {}) {
  if (!win) return '';
  try {
    const r = run("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\n[Console]::Out.Write((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:NHIP_P).ShortPath)", { NHIP_P: path.resolve(p) });
    const out = String((r && r.stdout) || '').trim().split(/\r?\n/).pop() || '';
    return out && out.toLowerCase() !== path.resolve(p).toLowerCase() ? out : '';
  } catch { return ''; }
}

/**
 * Phần thuần của stopLeftoverProcesses: từ danh sách tiến trình và các đường dẫn của thư mục cài, tính pid cần tắt (hit, gồm cả con
 * cháu) và pid gốc của từng cây (top). Chuẩn hoá dấu phân cách về "/" và chữ thường nên dùng được cho cả đường dẫn Windows và macOS.
 */
export function leftoverPids(procs, rootPaths, self = process.pid) {
  const canon = (s) => String(s || '').replace(/\\/g, '/').toLowerCase();
  const roots = [...new Set(rootPaths.map((p) => canon(p).replace(/\/+$/, '')))];
  const byPid = new Map(procs.map((p) => [Number(p.pid), p]));
  const safe = new Set();
  for (let pid = self; pid && byPid.has(pid) && !safe.has(pid); pid = Number(byPid.get(pid).ppid)) safe.add(pid);
  safe.add(self);
  const inside = (s) => { const t = canon(s); return roots.some((r) => t.startsWith(`${r}/`)); };
  // Dòng lệnh trỏ tới <cài>/tools/ ở đầu dòng, sau dấu cách, nháy hoặc "=" (không phải đuôi của một đường dẫn dài hơn)
  const refs = (s) => {
    const t = canon(s);
    return roots.some((r) => { const k = `${r}/tools/`; for (let i = t.indexOf(k); i >= 0; i = t.indexOf(k, i + 1)) if (i === 0 || /[\s"'=]/.test(t[i - 1])) return true; return false; });
  };
  // Dòng lệnh chỉ tính khi tệp chạy là runtime Nhịp tự dùng (Node, Python): trình soạn thảo mở một tệp trong tools\ không bị tắt
  const ours = (exe) => /^(node|python[0-9.]*|pythonw)(\.exe)?$/.test(canon(exe).split('/').pop());
  const hit = new Set(procs.filter((p) => !safe.has(Number(p.pid)) && (inside(p.exe) || (ours(p.exe) && refs(p.cmd)))).map((p) => Number(p.pid)));
  for (let grew = true; grew;) {
    grew = false;
    for (const p of procs) {
      const pid = Number(p.pid);
      if (!hit.has(pid) && !safe.has(pid) && hit.has(Number(p.ppid))) { hit.add(pid); grew = true; }
    }
  }
  const top = [...hit].filter((pid) => !hit.has(Number(byPid.get(pid)?.ppid)));
  return { hit: [...hit], top };
}

// ---------- Windows: lối tắt, mục Ứng dụng ----------

// Lối tắt qua IShellLinkW (Unicode). WScript.Shell ghi đường dẫn bằng bảng mã ANSI: tên tài khoản có dấu
// (C:\Users\Nguyễn Văn A\…) thành "Nguy?n" và lối tắt hỏng.
const SHELL_LINK_CS = String.raw`
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
namespace NhipLink {
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class CShellLink {}
  [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
  interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder f, int cch, IntPtr fd, uint flags);
    void GetIDList(out IntPtr pidl);
    void SetIDList(IntPtr pidl);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short k);
    void SetHotkey(short k);
    void GetShowCmd(out int c);
    void SetShowCmd(int c);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int cch, out int i);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint r);
    void Resolve(IntPtr hwnd, uint flags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  public static class Link {
    public static void Save(string file, string target, string args, string dir, string icon, int show, string desc) {
      var l = (IShellLinkW)new CShellLink();
      l.SetPath(target); l.SetArguments(args); l.SetWorkingDirectory(dir); l.SetIconLocation(icon, 0); l.SetShowCmd(show); l.SetDescription(desc);
      ((IPersistFile)l).Save(file, true);
    }
    public static string[] Read(string file) {
      var l = (IShellLinkW)new CShellLink();
      ((IPersistFile)l).Load(file, 0);
      var t = new StringBuilder(1024); l.GetPath(t, t.Capacity, IntPtr.Zero, 0);
      var a = new StringBuilder(2048); l.GetArguments(a, a.Capacity);
      var w = new StringBuilder(1024); l.GetWorkingDirectory(w, w.Capacity);
      var ic = new StringBuilder(1024); int i; l.GetIconLocation(ic, ic.Capacity, out i);
      int sc; l.GetShowCmd(out sc);
      return new string[] { t.ToString(), a.ToString(), ic.ToString() + "," + i, sc.ToString(), w.ToString() };
    }
  }
}`;

/** powershell.exe qua tools/lib/ps.mjs (bỏ PSModulePath ở một chỗ). */
const powershell = (script, env = {}) => runPs(script, { env });

function runLinkScript(body, env) {
  const r = powershell(`$ErrorActionPreference = 'Stop'\nAdd-Type -TypeDefinition $env:NHIP_LINK_CS\n[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\n${body}`, { NHIP_LINK_CS: SHELL_LINK_CS, ...env });
  if (r.status !== 0) throw new Error(psError(r.stderr));
  return String(r.stdout || '');
}

/**
 * Lối tắt Desktop và Start Menu: chạy node tools\launch.mjs (cửa sổ thu nhỏ, đóng ngay khi đã mở trình duyệt), biểu tượng
 * assets\nhip.ico. dirs: thư mục khác (test). Trả danh sách tệp .lnk đã tạo.
 */
export function makeShortcuts(target, { dirs = null, node = nodeAbs(target) } = {}) {
  try {
    const out = runLinkScript(`
$dirs = if ($env:NHIP_LNK_DIRS) { $env:NHIP_LNK_DIRS -split '\\|' } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }
$made = @()
foreach ($dir in $dirs) {
  if (-not $dir) { continue }
  $file = Join-Path $dir '${APP_NAME}.lnk'
  [NhipLink.Link]::Save($file, $env:NHIP_NODE, ('"' + (Join-Path $env:NHIP_TARGET 'tools\\launch.mjs') + '"'), $env:NHIP_TARGET, (Join-Path $env:NHIP_TARGET 'assets\\nhip.ico'), 7, 'Sổ học TOEIC')
  $made += $file
}
[Console]::Out.Write(($made -join [char]10))`, { NHIP_TARGET: target, NHIP_NODE: node, NHIP_LNK_DIRS: dirs ? dirs.join('|') : '' });
    return out.split('\n').map((s) => s.trim()).filter(Boolean);
  } catch (e) { throw new Error(`không tạo được lối tắt: ${e.message}`); }
}

/** Đọc lối tắt: [đích, tham số, biểu tượng, kiểu cửa sổ, thư mục làm việc] (test). */
export function readShortcut(file) {
  return runLinkScript("[Console]::Out.Write(([NhipLink.Link]::Read($env:NHIP_LNK)) -join '|')", { NHIP_LNK: file }).split('|');
}

/** Thông báo lỗi của PowerShell (dạng CLIXML "#< CLIXML <Objs>…") thành một dòng chữ. */
function psError(stderr) {
  const t = String(stderr || '');
  const parts = [...t.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => m[1]);
  const text = (parts.length ? parts.join('') : t).replace(/_x000D_/g, '').replace(/_x000A_/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return text.slice(0, 300) || 'PowerShell báo lỗi';
}

// Gỡ lối tắt trên Desktop và Start Menu. NHIP_LNK_DIRS (các thư mục cách nhau bằng |) thay cho hai nơi đó, như makeShortcuts: để
// test chạy trình gỡ thật mà không xoá lối tắt "Nhịp TOEIC" thật của người chạy test. Chỉ xoá đúng tệp "Nhịp TOEIC.lnk".
function removeShortcuts() {
  powershell(`
$dirs = if ($env:NHIP_LNK_DIRS) { $env:NHIP_LNK_DIRS -split '\\|' } else { @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) }
foreach ($dir in $dirs) {
  if (-not $dir) { continue }
  $f = Join-Path $dir '${APP_NAME}.lnk'
  if (Test-Path -LiteralPath $f) { Remove-Item -LiteralPath $f -Force }
}`);
}

// ---------- Lịch báo thức (Windows Task Scheduler) ----------
// Viết thẳng ở đây vì SELF_FILES chỉ có bốn tệp: trình gỡ chạy từ bản sao ở %TEMP% không nạp được tools/lib/alarm-task.mjs.
// Cùng luật với alarm-task.mjs và nhip-setup.ps1 -Viec GoBaoThuc (thiết kế luật 16): KHÔNG tính lại tên lịch; liệt kê các lịch có
// tiền tố "Nhip TOEIC bao thuc", lấy thư mục đích của hành động (phần trước \tools\alarm.mjs), chuẩn hoá (chữ thường, dấu \,
// bỏ dấu \ cuối, thêm dạng 8.3) rồi so với thư mục cài. Chỉ đọc thuộc tính đối tượng, không đọc chữ hiển thị của Windows.

/** Tiền tố tên lịch báo thức; NHIP_TIEN_TO_BAO_THUC đổi được khi kiểm thử (không chạm lịch thật). */
export const ALARM_PREFIX = 'Nhip TOEIC bao thuc';
export const alarmPrefix = (env = process.env) => (/^[A-Za-z0-9 _.-]{1,60}$/.test(String(env.NHIP_TIEN_TO_BAO_THUC || '').trim()) ? String(env.NHIP_TIEN_TO_BAO_THUC).trim() : ALARM_PREFIX);

const canonPath = (p) => String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').normalize('NFC').toLowerCase();

/** Thư mục cài mà hành động của một lịch trỏ tới (phần trước \tools\alarm.mjs trong cặp ngoặc kép); '' nếu không phải lịch của Nhịp. */
export function alarmTarget(args) {
  const m = /"([^"]*)\\tools\\alarm\.mjs"/i.exec(String(args || ''));
  return m ? m[1] : '';
}

/** Trong danh sách lịch [{ name, path, args }], những lịch trỏ vào đúng thư mục cài `target` (short: dạng 8.3 của nó, nếu có). */
export function alarmTasksFor(list, target, { short = '' } = {}) {
  const want = new Set([canonPath(target), canonPath(short)].filter(Boolean));
  return (Array.isArray(list) ? list : []).filter((t) => {
    const root = canonPath(alarmTarget(t && t.args));
    return !!root && want.has(root);
  });
}

/** Hồ sơ trình duyệt riêng của báo thức (nhip-bao-thuc-<8 ký tự>) trong thư mục tạm: xoá, trả số thư mục đã xoá. */
export function sweepAlarmProfiles(tmp = os.tmpdir(), { rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }) } = {}) {
  let n = 0;
  let names = [];
  try { names = fs.readdirSync(tmp, { withFileTypes: true }); } catch { return 0; }
  for (const e of names) {
    if (!e.isDirectory() || !/^nhip-bao-thuc-[0-9a-z]{8}$/i.test(e.name)) continue;
    try { rm(path.join(tmp, e.name)); n++; } catch { /* đang được trình duyệt giữ: để lại */ }
  }
  return n;
}

const ALARM_LIST_PS = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$p = $env:NHIP_PREFIX
$o = @()
foreach ($t in @(Get-ScheduledTask -TaskName ($p + '*') -ErrorAction SilentlyContinue)) {
  if (-not $t.TaskName.StartsWith($p, [StringComparison]::OrdinalIgnoreCase)) { continue }
  $a = @($t.Actions)[0]
  $o += [pscustomobject]@{ name = [string]$t.TaskName; path = [string]$t.TaskPath; args = [string]$a.Arguments }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($o) -Compress))`;

const ALARM_REMOVE_PS = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$n = 0
$bad = 0
foreach ($x in @(ConvertFrom-Json $env:NHIP_TASKS)) {
  try { Unregister-ScheduledTask -TaskName $x.name -TaskPath $x.path -Confirm:$false; $n++ } catch { $bad++ }
}
[Console]::Out.Write((@{ removed = $n; failed = $bad } | ConvertTo-Json -Compress))`;

/**
 * Gỡ các lịch báo thức của thư mục cài `target` (Windows), rồi dọn hồ sơ trình duyệt của báo thức trong thư mục tạm. Làm SAU khi đã
 * tắt Nhịp và TRƯỚC khi xoá tệp (lịch còn mà tệp đã mất là tệp reo vào thư mục xoá dở), cả khi thư mục cài không còn. Hỏng thì ghi
 * một dòng, không ném lỗi: việc gỡ vẫn tiếp tục. Không đặt vào --chi-tat (lệnh đó cũng chạy khi cập nhật). run, short, tmp để kiểm thử.
 * Trả { removed: [tên lịch], failed, profiles, error }.
 */
export function removeAlarmTasks(target, { win = isWin, run = powershell, short = shortPath, tmp = os.tmpdir(), env = process.env, log = console.log } = {}) {
  const res = { removed: [], failed: 0, profiles: 0, error: '' };
  if (!win) return res;
  try {
    const l = run(ALARM_LIST_PS, { NHIP_PREFIX: alarmPrefix(env) });
    if (!l || l.status !== 0) throw new Error(psError(l && l.stderr));
    const line = String(l.stdout || '').trim().split(/\r?\n/).pop() || '[]';
    const mine = alarmTasksFor(JSON.parse(line), target, { short: short(target) });
    if (!mine.length) return res;
    const r = run(ALARM_REMOVE_PS, { NHIP_TASKS: JSON.stringify(mine.map((t) => ({ name: t.name, path: t.path }))) });
    if (!r || r.status !== 0) throw new Error(psError(r && r.stderr));
    const done = JSON.parse(String(r.stdout || '').trim().split(/\r?\n/).pop() || '{}');
    res.failed = Number(done.failed) || 0;
    res.removed = mine.slice(0, Number(done.removed) || 0).map((t) => t.name);
    if (res.removed.length) { res.profiles = sweepAlarmProfiles(tmp); log(`  Đã gỡ ${res.removed.length} lịch báo thức.`); }
    if (res.failed) { res.error = `${res.failed} lịch báo thức chưa gỡ được`; log(`▲ ${res.error}: mở Trình lập lịch của Windows, xoá lịch tên bắt đầu bằng "${alarmPrefix(env)}".`); }
  } catch (e) {
    res.error = e.message;
    log(`▲ Chưa gỡ được lịch báo thức (${e.message}); việc gỡ vẫn tiếp tục.`);
  }
  return res;
}

/** Khoá mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng (của riêng người dùng, không cần quyền quản trị). NHIP_REG_KEY thay khoá (test). */
export const regKey = (env = process.env) => env.NHIP_REG_KEY || 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NhipTOEIC';

/** Ghi mục Ứng dụng: tên, phiên bản, biểu tượng, nơi cài, lệnh gỡ (Go-cai-dat-Nhip.cmd: hộp thoại giữ hay gỡ sạch dữ liệu học). */
export function registerApp(target, { version = '' } = {}) {
  let kb = 0;
  try { for (const r of listFiles(target)) if (!isKept(r)) kb += fs.statSync(path.join(target, ...r.split('/'))).size; } catch { /* bỏ qua */ }
  const r = powershell(`
$ErrorActionPreference = 'Stop'
$k = $env:NHIP_REG
New-Item -Path $k -Force | Out-Null
$go = '"' + (Join-Path $env:NHIP_TARGET 'Go-cai-dat-Nhip.cmd') + '"'
New-ItemProperty -Path $k -Name DisplayName -Value $env:NHIP_NAME -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name DisplayVersion -Value $env:NHIP_VERSION -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name Publisher -Value 'Nhịp' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name DisplayIcon -Value (Join-Path $env:NHIP_TARGET 'assets\\nhip.ico') -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name InstallLocation -Value $env:NHIP_TARGET -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name UninstallString -Value $go -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name QuietUninstallString -Value ($go + ' --yes') -PropertyType String -Force | Out-Null
New-ItemProperty -Path $k -Name NoModify -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $k -Name NoRepair -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $k -Name EstimatedSize -Value ([int]$env:NHIP_KB) -PropertyType DWord -Force | Out-Null`,
  { NHIP_REG: regKey(), NHIP_TARGET: target, NHIP_NAME: APP_NAME, NHIP_VERSION: version, NHIP_KB: String(Math.round(kb / 1024)) });
  if (r.status !== 0) throw new Error(`không ghi được mục Ứng dụng: ${psError(r.stderr)}`);
}

/** Đọc mục Ứng dụng (test, kiểm thử cài đặt): { DisplayName, UninstallString, InstallLocation, … } hoặc null. */
export function readAppEntry() {
  const r = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false\nif (Test-Path -LiteralPath $env:NHIP_REG) { Get-ItemProperty -LiteralPath $env:NHIP_REG | Select-Object DisplayName, DisplayVersion, DisplayIcon, InstallLocation, UninstallString, QuietUninstallString | ConvertTo-Json -Compress }", { NHIP_REG: regKey() });
  const t = String(r.stdout || '').trim();
  return t ? JSON.parse(t) : null;
}

/** Xoá mục Ứng dụng, chỉ khi nó trỏ đúng thư mục cài này (không xoá mục của bản cài ở nơi khác). */
export function unregisterApp(target) {
  powershell(`
$k = $env:NHIP_REG
if (Test-Path -LiteralPath $k) {
  $loc = (Get-ItemProperty -LiteralPath $k).InstallLocation
  if (-not $loc -or ([IO.Path]::GetFullPath($loc).TrimEnd('\\') -ieq [IO.Path]::GetFullPath($env:NHIP_TARGET).TrimEnd('\\'))) { Remove-Item -LiteralPath $k -Recurse -Force }
}`, { NHIP_REG: regKey(), NHIP_TARGET: target });
}

// ---------- macOS: ứng dụng trong ~/Applications ----------

export const MAC_APPS = [
  { name: `${APP_NAME}.app`, id: 'vn.nhip.toeic', exec: 'nhip', run: (node, target) => [node, path.join(target, 'tools', 'launch.mjs')] },
  { name: `Gỡ cài đặt ${APP_NAME}.app`, id: 'vn.nhip.toeic.go-cai-dat', exec: 'go-cai-dat', run: (node, target) => [node, path.join(target, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--hoi'] },
];
export const macAppsDir = (env = process.env) => env.NHIP_MAC_APPS || path.join(env.HOME || os.homedir(), 'Applications');

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const sq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** Biểu tượng .icns cho ứng dụng macOS, dựng từ các ảnh PNG trong assets/nhip.ico (16, 32, 64, 256 px). */
export function icnsFromIco(ico) {
  const types = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 256: 'ic08' };
  const parts = [];
  const n = ico.readUInt16LE(4);
  for (let i = 0; i < n; i++) {
    const o = 6 + 16 * i;
    const w = ico[o] || 256, size = ico.readUInt32LE(o + 8), off = ico.readUInt32LE(o + 12);
    const data = ico.subarray(off, off + size);
    if (!types[w] || data.readUInt32BE(0) !== 0x89504e47) continue; // chỉ ảnh PNG
    const head = Buffer.alloc(8);
    head.write(types[w], 0, 'ascii');
    head.writeUInt32BE(8 + data.length, 4);
    parts.push(head, data);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/** Tạo (hoặc làm mới) hai ứng dụng macOS trỏ vào thư mục cài. Trả danh sách đường dẫn .app. */
export function makeMacApps(target, { appsDir = macAppsDir(), version = '', node = nodeAbs(target) } = {}) {
  const icon = icnsFromIco(fs.readFileSync(path.join(target, 'assets', 'nhip.ico')));
  const made = [];
  for (const a of MAC_APPS) {
    const app = path.join(appsDir, a.name);
    if (fs.existsSync(app) && !isOurMacApp(app)) throw new Error(`đã có ${app} không phải của Nhịp: đổi tên hoặc chuyển nó đi rồi cài lại`);
    fs.rmSync(app, { recursive: true, force: true });
    fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
    fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleExecutable</key><string>${a.exec}</string>
  <key>CFBundleIdentifier</key><string>${a.id}</string>
  <key>CFBundleName</key><string>${xml(a.name.replace(/\.app$/, ''))}</string>
  <key>CFBundleDisplayName</key><string>${xml(a.name.replace(/\.app$/, ''))}</string>
  <key>CFBundleIconFile</key><string>nhip</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${xml(version || '1')}</string>
  <key>CFBundleVersion</key><string>${xml(version || '1')}</string>
  <key>LSMinimumSystemVersion</key><string>13.5</string>
  <key>LSUIElement</key><true/>
  <key>LSArchitecturePriority</key><array><string>arm64</string><string>x86_64</string></array>
  <key>LSRequiresNativeExecution</key><true/>
  <key>NhipThuMucCai</key><string>${xml(target)}</string>
</dict>
</plist>
`;
    fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), plist);
    fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'nhip.icns'), icon);
    const exe = path.join(app, 'Contents', 'MacOS', a.exec);
    fs.writeFileSync(exe, `#!/bin/bash\n# ${a.name}: tạo bởi tools/install.mjs của Nhịp (thư mục cài ${target.replace(/\n/g, ' ')})\nexec ${a.run(node, target).map(sq).join(' ')}\n`);
    fs.chmodSync(exe, 0o755);
    made.push(app);
  }
  // Báo LaunchServices để Launchpad, Spotlight thấy ngay (không có cũng được: macOS tự quét ~/Applications)
  const lsr = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
  if (isMac && fs.existsSync(lsr)) for (const app of made) spawnSync(lsr, ['-f', app], { stdio: 'ignore', timeout: 20000 });
  return made;
}

/** Ứng dụng là của Nhịp (CFBundleIdentifier của MAC_APPS): chỉ những ứng dụng này mới được trình gỡ xoá. */
export function isOurMacApp(app) {
  const plist = readText(path.join(app, 'Contents', 'Info.plist'));
  const m = plist.match(/<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/);
  return !!(m && MAC_APPS.some((a) => a.id === m[1]));
}

/**
 * Info.plist của ứng dụng (văn bản) trỏ vào thư mục cài này? Hàm thuần. strict: ứng dụng không ghi thư mục cài (bản cũ) thì KHÔNG
 * tính là trỏ vào (dùng khi thư mục cài đã mất: chỉ dọn ứng dụng chắc chắn là của thư mục này).
 */
export function macAppPointsTo(plist, target, { strict = false } = {}) {
  const m = String(plist || '').match(/<key>NhipThuMucCai<\/key>\s*<string>([^<]*)<\/string>/);
  const where = m ? m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') : '';
  if (!where) return !strict;
  return norm(where) === norm(target);
}

/** Gỡ hai ứng dụng macOS (chỉ khi đúng là của Nhịp và trỏ vào thư mục cài này). Trả danh sách đã gỡ. */
export function removeMacApps(target, { appsDir = macAppsDir(), strict = false } = {}) {
  const removed = [];
  for (const a of MAC_APPS) {
    const app = path.join(appsDir, a.name);
    if (!fs.existsSync(app) || !isOurMacApp(app)) continue;
    if (!macAppPointsTo(readText(path.join(app, 'Contents', 'Info.plist')), target, { strict })) continue;
    fs.rmSync(app, { recursive: true, force: true });
    removed.push(app);
  }
  return removed;
}

// ---------- Gỡ ----------

/** Cỡ dữ liệu học (byte) trong thư mục cài. */
export function userDataSize(target) {
  let n = 0;
  for (const d of USER_DATA) {
    const p = path.join(target, ...d.split('/'));
    if (!fs.existsSync(p)) continue;
    for (const r of listFiles(p)) { try { n += fs.statSync(path.join(p, ...r.split('/'))).size; } catch { /* bỏ qua */ } }
  }
  return n;
}
const mb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(n < 104857600 ? 1 : 0).replace('.', ',')} MB`);

// Thư mục rỗng bị khoá (Windows: EBUSY, ENOTEMPTY, EPERM) thì bỏ qua: không bao giờ ném lỗi ra ngoài trình gỡ
function prune(dir, root) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const d of list) if (d.isDirectory()) prune(path.join(dir, d.name), root);
  try { if (dir !== root && !fs.readdirSync(dir).length) fs.rmdirSync(dir); } catch { /* còn bị giữ: stillThere báo lại */ }
}

/**
 * install.mjs và mọi mô-đun nó nạp (tương đối với thư mục cài): đủ để chạy install.mjs từ một bản sao ở nơi khác.
 * Go-cai-dat-Nhip.cmd chép chúng sang %TEMP% rồi gỡ; trình cài một tệp giải chúng ra thư mục tạm để tắt Nhịp bản cũ (--chi-tat).
 * tools/tests/cai-dat-chac.test.mjs kiểm danh sách này khớp đúng các import của install.mjs.
 */
export const SELF_FILES = ['tools/install.mjs', 'tools/lib/dialog.mjs', 'tools/lib/ps.mjs', 'tools/lib/cookie.mjs'];

/** Tệp cần để THỬ LẠI việc gỡ (Windows: Go-cai-dat-Nhip.cmd, install.mjs và mô-đun của nó, runtime/node.exe): xoá cuối cùng, và chỉ khi mọi tệp khác đã xoá được. */
const RETRY_FILES = new Set(['Go-cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.command', ...SELF_FILES, 'runtime/node.exe', 'runtime/node']);
// Xoá cuối: tệp gỡ lại và dấu nhận bản cài (thiếu dấu thì lần gỡ lại bị uninstallRefusal từ chối)
const isLast = (r) => RETRY_FILES.has(r) || r === MARKER;

/**
 * Gỡ tệp ứng dụng (giữ dữ liệu học và dấu nhận bản cài, trừ khi wipeData: xoá vĩnh viễn cả dữ liệu học). Từ chối thư mục không
 * phải bản cài Nhịp. Tệp đang bị khoá (Windows) thì thử lại vài lần; còn không xoá được thì bỏ qua, trả trong `failed`.
 * keepRetry: không xoá tệp gỡ lại (lượt đầu của "gỡ sạch": lượt xoá dữ liệu còn phải chạy sau, có thể hỏng và cần thử lại).
 * Tệp gỡ lại và dấu nhận bản cài chỉ bị xoá khi mọi tệp khác thuộc phạm vi lượt này đã hết (kể cả sót từ lượt trước).
 * Trả số tệp đã xoá (thuộc tính failed: danh sách tệp không xoá được).
 */
export function uninstall(target, { wipeData = false, keepRetry = false, src = SRC } = {}) {
  const refused = uninstallRefusal(target, { src });
  if (refused) throw new Error(`không gỡ: ${refused}`);
  // Bản cài dở chưa có dấu (trình cài cũ): ghi dấu "đang cài" trước khi xoá, để lượt sau (lượt xoá dữ liệu của "gỡ sạch", gỡ lại khi
  // còn tệp bị khoá, kể cả bằng Go-cai-dat-Nhip.cmd cũ trong thư mục đó) vẫn nhận ra thư mục là của Nhịp. Dấu được xoá như mọi bản cài.
  if (!isNhipDir(target)) { try { writeMarker(target, { dangCai: true }); } catch { /* không ghi được thì lượt này vẫn gỡ */ } }
  let removed = 0;
  const failed = [];
  // Liên kết tượng trưng: fs.rmSync chỉ xoá chính liên kết, không đụng tới tệp hay thư mục nó trỏ tới
  const rm = (r) => { try { fs.rmSync(path.join(target, ...r.split('/')), { force: true, maxRetries: 5, retryDelay: 300 }); removed++; } catch { failed.push(r); } };
  const todo = listFiles(target, target, { links: true }).filter((r) => removable(r, wipeData));
  for (const r of todo) if (!isLast(r)) rm(r);
  // Còn tệp không xoá được thì giữ tệp gỡ lại: người học thử gỡ lại được (sau khi khởi động lại máy)
  if (!failed.length && !keepRetry) {
    let others = [];
    try { others = listFiles(target, target, { links: true }).filter((r) => !isLast(r) && removable(r, wipeData)); } catch { others = ['?']; }
    if (!others.length) for (const r of todo) if (isLast(r)) rm(r);
  }
  prune(target, target);
  try { if (!fs.readdirSync(target).length) fs.rmdirSync(target); } catch { /* bỏ qua */ }
  const out = new Number(removed);
  out.failed = failed;
  return out;
}

/**
 * Chuyển dữ liệu học vào Thùng rác: gom các thư mục dữ liệu học vào một thư mục "Dữ liệu học Nhịp <ngày giờ>" (cùng ổ đĩa,
 * đổi tên tức thì), rồi chuyển thư mục đó vào Thùng rác (một mục, khôi phục được). Không chuyển được thì trả mọi thứ về chỗ
 * cũ: dữ liệu học không bao giờ mất vì lỗi. Trả { ok, how, name, error }.
 */
export function trashUserData(target, { trashFn = trash } = {}) {
  const d = new Date();
  const p2 = (x) => String(x).padStart(2, '0');
  const base = `Dữ liệu học Nhịp ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}.${p2(d.getMinutes())}.${p2(d.getSeconds())}`;
  let name = base;
  for (let i = 2; fs.existsSync(path.join(target, name)); i++) name = `${base}-${i}`;
  const stage = path.join(target, name);
  const moved = [];
  const back = () => {
    for (const [from, to] of moved.reverse()) { try { fs.mkdirSync(path.dirname(from), { recursive: true }); fs.renameSync(to, from); } catch { /* để nguyên trong thư mục gom */ } }
    try { prune(stage, path.dirname(stage)); } catch { /* bỏ qua */ }
  };
  try {
    fs.mkdirSync(stage);
    for (const u of USER_DATA) {
      const from = path.join(target, ...u.split('/'));
      if (!fs.existsSync(from)) continue;
      const to = path.join(stage, ...u.split('/'));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.renameSync(from, to);
      moved.push([from, to]);
    }
  } catch (e) { back(); return { ok: false, error: `không gom được dữ liệu học: ${e.message}` }; }
  const r = trashFn(stage);
  // nuked: Windows báo đã chuyển nhưng mục không có trong Thùng rác (có thể đã xoá vĩnh viễn): không trả về chỗ cũ được nữa
  if (r.nuked) { return { ok: false, nuked: true, how: r.how, name, error: r.error }; }
  // unsafe: kiểm trước thấy sẽ bị xoá vĩnh viễn; chưa chuyển gì, trả mọi thứ về chỗ cũ
  if (!r.ok) { back(); return { ok: false, how: r.how, unsafe: !!r.unsafe, error: r.error }; }
  return { ok: true, how: r.how, name };
}

/** Câu báo Nhịp đang chạy mà không tắt được. 'ban-cu': bản cũ có cửa sổ riêng; 'khong-tat-duoc': chạy ngầm (không có cửa sổ nào để đóng). */
function runningMsg(st, then) {
  if (st === 'ban-cu') return `Nhịp đang mở bằng bản cũ có cửa sổ riêng. Đóng cửa sổ Nhịp (cửa sổ đen) rồi ${then}.`;
  return `Nhịp đang chạy ngầm và chưa tắt được. Đóng các thẻ trình duyệt đang mở Nhịp (hoặc khởi động lại máy) rồi ${then}.`;
}

/** Mở Nhịp sau khi cài (tools/launch.mjs, tách khỏi trình cài). */
function openAfterInstall(target) {
  try { spawn(nodeAbs(target), [path.join(target, 'tools', 'launch.mjs')], { cwd: target, detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* bỏ qua */ }
}

/** deps (kiểm thử thứ tự): stop, leftovers, removeAlarm thay cho stopRunning, stopLeftoverProcesses, removeAlarmTasks. */
export async function runUninstall(a, target, deps = {}) {
  const { stop = stopRunning, leftovers = (isWin || isMac) ? stopLeftoverProcesses : null, removeAlarm = removeAlarmTasks } = deps;
  const ask = !!a.hoi && !a.yes;
  const icon = path.join(target, 'assets', 'nhip.ico');
  const refused = uninstallRefusal(target);
  if (refused) {
    // Thư mục cài đã mất (hoặc không còn là bản cài): ứng dụng macOS còn sót trỏ vào đúng nó thì dọn, để không còn biểu tượng chết
    let swept = [];
    if (isMac && (!fs.existsSync(target) || !isNhipDir(target))) {
      try { swept = removeMacApps(target, { strict: true }); } catch (e) { console.log(`▲ Chưa dọn hết ứng dụng còn sót: ${e.message}`); }
    }
    const sweptNote = swept.length ? ` Đã dọn ${swept.length} ứng dụng còn sót trong ${macAppsDir()}: ${swept.map((p) => path.basename(p)).join(', ')}.` : '';
    if (!fs.existsSync(target)) {
      // Thư mục cài đã mất mà lịch báo thức còn trỏ vào nó: gỡ lịch (luật 16: cả nhánh này)
      try { removeAlarm(target); } catch (e) { console.log(`▲ Chưa gỡ được lịch báo thức (${e.message}).`); }
      const msg = `Không thấy Nhịp ở ${target}.${sweptNote}`;
      console.log(msg);
      if (ask && swept.length) await alert(msg, { kind: 'info' });
      return 0;
    }
    if (ask) await alert(`Không gỡ: ${refused}.${sweptNote}`, { kind: 'error' }); else console.log(`Không gỡ: ${refused}.${sweptNote}`);
    return 1;
  }
  let wipe = !!a['xoa-du-lieu'], toTrash = !!a['thung-rac'];
  if (ask) {
    const size = userDataSize(target);
    const KEEP = 'Gỡ, giữ dữ liệu học', CLEAN = 'Gỡ sạch (dữ liệu học vào Thùng rác)', CANCEL = 'Huỷ';
    const c = await choose(`Gỡ ${APP_NAME} khỏi máy này?\n\nDữ liệu học của bạn (tiến độ, từ vựng, bài làm, ghi chú, bài học, tài liệu lớp, bản ghi âm): ${mb(size)}, ở\n${target}\n\n• ${KEEP}: gỡ ứng dụng; cài lại sau là thấy đủ dữ liệu như cũ.\n• Gỡ sạch: gỡ ứng dụng và chuyển dữ liệu học vào Thùng rác (khôi phục được cho tới khi bạn dọn Thùng rác).`,
      [KEEP, CLEAN, CANCEL], { def: 0, cancel: 2, icon });
    if (c === null || c === CANCEL) { console.log('Đã huỷ: chưa gỡ gì.'); return 0; }
    wipe = c === CLEAN; toTrash = wipe;
  }

  const st = await stop(target);
  if (st === 'ban-cu' || st === 'khong-tat-duoc') {
    const msg = runningMsg(st, 'gỡ lại');
    if (ask) await alert(msg, { kind: 'error' }); else console.log(`▲ ${msg}`);
    return 1;
  }
  if (st === 'da-tat') console.log('  Đã tắt Nhịp đang chạy.');
  if (leftovers) {
    const left = leftovers(target) || [];
    if (left.length) console.log(`  Đã tắt ${left.length} tiến trình còn sót của Nhịp.`);
  }
  // Lịch báo thức: sau khi đã tắt Nhịp, TRƯỚC khi xoá tệp (báo thức không được reo vào thư mục xoá dở)
  try { removeAlarm(target); } catch (e) { console.log(`▲ Chưa gỡ được lịch báo thức (${e.message}).`); }

  // "Gỡ sạch": lượt đầu giữ tệp gỡ lại (Go-cai-dat-Nhip.cmd, install.mjs…); lượt xoá dữ liệu xoá chúng và dấu nhận CUỐI CÙNG, và chỉ khi mọi thứ khác đã hết
  const n = uninstall(target, { keepRetry: wipe });
  const stuck = [...n.failed];
  let dataNote = `Dữ liệu học vẫn ở ${target} (cài lại là thấy).`;
  let ok = !n.failed.length;
  let dataDone = false;
  if (wipe && fs.existsSync(target)) {
    if (toTrash) {
      const t = trashUserData(target);
      if (t.ok) {
        const m = uninstall(target, { wipeData: true });
        stuck.push(...m.failed);
        dataNote = `Dữ liệu học đã vào ${t.how}: mục "${t.name}". Khôi phục được tới khi bạn dọn Thùng rác.`;
        dataDone = true;
        if (m.failed.length) ok = false;
      } else if (t.nuked) {
        // Windows báo xong mà không thấy trong Thùng rác: KHÔNG nói khôi phục được
        ok = false;
        dataNote = `▲ Dữ liệu học đã rời ${target} nhưng KHÔNG thấy trong Thùng rác: ${t.error}. Mở Thùng rác tìm mục "${t.name}"; nếu không có thì dữ liệu học có thể đã mất vĩnh viễn (hãy dùng bản sao lưu nếu có).`;
      } else if (t.unsafe) {
        ok = false;
        dataNote = `Dữ liệu học vẫn ở ${target}: ${t.error}, nên Windows sẽ xoá vĩnh viễn thay vì cho vào Thùng rác. Chưa xoá gì. Chọn "Gỡ, giữ dữ liệu học" rồi tự xử lý thư mục này nếu chắc chắn không cần nữa.`;
      } else {
        ok = false;
        dataNote = `Dữ liệu học vẫn ở ${target}: chưa chuyển được vào Thùng rác (${t.error}). Không có gì bị xoá.`;
      }
    } else {
      const m = uninstall(target, { wipeData: true });
      stuck.push(...m.failed);
      if (m.failed.length) {
        ok = false;
        dataNote = `Chưa xoá hết dữ liệu học: còn ${m.failed.length} tệp đang bị chương trình khác giữ (vd. ${m.failed[0]}).`;
      } else { dataNote = 'Đã xoá cả dữ liệu học.'; dataDone = true; }
    }
  }
  // Còn gì sót (với "gỡ sạch": kể cả dữ liệu học và dấu nhận) thì chưa xong, dù mọi lệnh xoá không báo lỗi
  let stillThere = [];
  try { stillThere = fs.existsSync(target) ? listFiles(target, target, { links: true }).filter((r) => removable(r, wipe)) : []; } catch { /* bỏ qua */ }
  if (wipe && dataDone && stillThere.length) { dataNote = `Chưa xoá hết dữ liệu học: còn ${stillThere.length} tệp (vd. ${stillThere[0]}).`; dataDone = false; }
  // Thư mục gom còn sót từ lượt gỡ sạch hỏng trước: trình gỡ không xoá, nói rõ để người học tự xử lý
  let stages = [];
  try { stages = fs.existsSync(target) ? fs.readdirSync(target).filter(isStage) : []; } catch { /* bỏ qua */ }
  if (stages.length) dataNote += ` Còn thư mục "${stages[0]}"${stages.length > 1 ? ` (và ${stages.length - 1} thư mục giống vậy)` : ''} trong ${target}: dữ liệu học của lần gỡ trước chưa vào được Thùng rác, trình gỡ không xoá. Mở xem; không cần nữa thì tự xoá.`;
  // Lối tắt, mục Cài đặt → Ứng dụng, ứng dụng macOS chỉ gỡ khi tệp ứng dụng đã hết: còn tệp thì giữ để người học gỡ lại được
  const gone = ok && !stillThere.length;
  if (gone) {
    try { if (isWin) { removeShortcuts(); unregisterApp(target); } if (isMac) removeMacApps(target); } catch (e) { console.log(`▲ Chưa gỡ hết lối tắt: ${e.message}`); }
  }
  const kemDuLieu = wipe && dataDone ? ', kể cả dữ liệu học' : '';
  const head = `${gone ? 'Đã gỡ' : 'Gỡ chưa xong:'} ${APP_NAME} (${n} tệp ứng dụng)${kemDuLieu}.`;
  const tailNote = stuck.length
    ? `\n\n▲ Còn ${stuck.length} tệp đang bị chương trình khác giữ (vd. ${stuck[0]}). Mục Nhịp TOEIC trong Cài đặt → Ứng dụng và lối tắt vẫn còn: khởi động lại máy rồi gỡ lại.`
    : (gone ? '' : '\n\n▲ Mục Nhịp TOEIC trong Cài đặt → Ứng dụng và lối tắt vẫn còn: xử lý điều trên rồi gỡ lại.');
  console.log(`${gone ? 'Đã gỡ Nhịp' : 'Gỡ chưa xong: Nhịp'} (${n} tệp)${kemDuLieu}. ${dataNote}${tailNote}`);
  if (ask) await alert(`${head}\n\n${dataNote}${tailNote}`, { kind: gone ? 'info' : 'error', icon: '' });
  return gone ? 0 : 1;
}

async function runInstall(a, target) {
  const pkg = readJson(path.join(SRC, 'package.json')) || {};
  const version = String(pkg.version || '');
  const inPlace = norm(SRC) === norm(target);
  const refused = inPlace ? null : (installRefusal(target) || spaceRefusal(SRC, target));
  if (refused) { console.log(`▲ Không cài: ${refused}.`); return 1; }
  console.log(`Cài Nhịp ${version} vào ${target}${inPlace ? ' (đang chạy từ chính thư mục này: chỉ tạo lối tắt)' : ''}`);
  const update = !inPlace && fs.existsSync(path.join(target, 'index.html'));
  if (update) {
    const st = await stopRunning(target);
    if (st === 'ban-cu' || st === 'khong-tat-duoc') { console.log(`▲ ${runningMsg(st, 'chạy lại trình cài')}`); return 1; }
    if (st === 'da-tat') console.log('  Đã tắt Nhịp đang mở để cập nhật (trang đang mở sẽ tự kết nối lại).');
    if (isWin || isMac) {
      const left = stopLeftoverProcesses(target);
      if (left.length) {
        console.log(`  Đã tắt ${left.length} tiến trình còn sót của Nhịp.`);
        await sleep(isWin ? 1000 : 200);
      }
    }
  }
  if (!inPlace) {
    fs.mkdirSync(target, { recursive: true });
    // Lần cài đầu (kể cả chạy lại sau lần cài dở chưa có dấu): ghi dấu "đang cài" trước khi chép, xem writeMarker
    if (!isNhipDir(target)) writeMarker(target, { version, dangCai: true });
    const r = copyApp(SRC, target);
    console.log(`  ${update ? 'Cập nhật' : 'Chép'} ${r.copied} tệp${r.kept ? `; giữ nguyên ${r.kept} tệp dữ liệu học và bài học của bạn` : ''}`);
    // Tệp mã của bản trước mà bản mới đã bỏ (gói zip Windows, macOS; trình cài một tệp làm việc này bằng [InstallDelete]).
    // Kho mã nguồn (có .git) không bao giờ bị dọn
    if (update && !fs.existsSync(path.join(target, '.git'))) {
      const p = pruneStale(SRC, target);
      if (p.removed.length) console.log(`  Đã xoá ${p.removed.length} tệp của bản trước không còn dùng`);
      if (p.failed.length) console.log(`  ▲ Chưa xoá được ${p.failed.length} tệp cũ đang bị giữ (vd. ${p.failed[0]}); không ảnh hưởng dữ liệu học`);
    }
  }
  writeMarker(target, { version });
  try {
    const mig = migrateLegacyGraderData(target);
    if (mig.migrated) {
      const skip = mig.skipped.length ? `; bỏ qua ${mig.skipped.join(', ')} (bộ nhớ đệm của nhà phát triển, không phải dữ liệu học)` : '';
      console.log(`  Đã sao chép dữ liệu Nói & Viết cũ (${mig.copied} tệp, ${mb(mig.bytes)}) từ ${mig.from} sang ${mig.to}${skip}. Bản gốc vẫn được giữ nguyên, không bị sửa hay xoá.`);
    }
  } catch (e) { console.log(`  ▲ Chưa sao chép được dữ liệu Nói & Viết cũ: ${e.message}`); }
  const b = rebuild(target);
  console.log(b.ok ? '  Đã dựng lại nội dung lớp (data/content.js)' : `  ▲ Chưa dựng lại được nội dung lớp; giữ bản cũ. Chi tiết:\n${b.text.split('\n').slice(-5).join('\n')}`);
  const m = pointMcpToRuntime(target);
  if (m) console.log(`  Máy chủ MCP cho trợ lý AI dùng Node kèm gói (${m} tệp cấu hình)`);
  let where = '';
  if (!a['no-shortcuts'] && isWin) {
    try {
      const made = makeShortcuts(target);
      console.log(`  Lối tắt "${APP_NAME}": ${made.length ? made.join(', ') : 'không tạo được'}`);
      where = 'lối tắt "Nhịp TOEIC" trên Desktop hoặc Start Menu';
    } catch (e) { console.log(`  ▲ ${e.message}`); }
    try {
      registerApp(target, { version });
      console.log('  Gỡ cài đặt: Cài đặt → Ứng dụng → Nhịp TOEIC');
    } catch (e) { console.log(`  ▲ ${e.message}`); }
  }
  if (!a['no-shortcuts'] && isMac) {
    try {
      const made = makeMacApps(target, { version });
      console.log(`  Ứng dụng: ${made.join(', ')}`);
      where = 'ứng dụng "Nhịp TOEIC" (Launchpad, Spotlight hoặc thư mục Applications của bạn)';
    } catch (e) { console.log(`  ▲ Chưa tạo được ứng dụng macOS: ${e.message}`); }
  }
  if (!where) where = `lệnh: ${nodeFor(target) === 'node' ? 'node' : `"${nodeFor(target)}"`} "${path.join(target, 'tools', 'launch.mjs')}"`;
  console.log(`Xong. Mở Nhịp bằng ${where}. Dữ liệu học lưu trong ${path.join(target, 'du-lieu')}.`);
  if (!a['no-open']) openAfterInstall(target);
  return 0;
}

/** Mã thoát của --chi-tat (trình cài, trình gỡ một tệp đọc; giống mã của nhip-setup.ps1 -Viec Dung trước 2.5). */
export const STOP_CODES = { 'khong-chay': 0, 'da-tat': 0, 'ban-cu': 3, 'khong-tat-duoc': 4 };

/**
 * --chi-tat: một chỗ duy nhất tìm và tắt Nhịp của thư mục cài này (trình cài, trình gỡ Nhip-Setup.exe gọi trước khi cài đè hay
 * xoá tệp; trình cài zip, macOS và --uninstall dùng cùng stopRunning, stopLeftoverProcesses). Tắt đàng hoàng qua /api/shutdown
 * (sao lưu, đóng CSDL), rồi tắt tiến trình còn sót, so cả đường dẫn 8.3 của thư mục cài. Không bao giờ đụng chính mình và tiến
 * trình cha (trình cài, trình gỡ). Trả mã thoát: 0 đã tắt hoặc không chạy; 3 bản cũ có cửa sổ riêng; 4 chạy ngầm mà không tắt được.
 * stop, leftovers, wait để kiểm thử.
 */
export async function stopOnly(target, { stop = stopRunning, leftovers = (isWin || isMac) ? stopLeftoverProcesses : () => [], wait = sleep, log = console.log } = {}) {
  const st = await stop(target);
  if (st === 'ban-cu' || st === 'khong-tat-duoc') { log(`▲ ${runningMsg(st, 'thử lại')}`); return STOP_CODES[st]; }
  if (st === 'da-tat') log('Đã tắt Nhịp đang chạy.');
  const left = leftovers(target) || [];
  if (left.length) {
    log(`Đã tắt ${left.length} tiến trình còn sót của Nhịp.`);
    await wait(isWin ? 1000 : 200); // Windows nhả ảnh tệp (node.exe, python.exe) chậm một nhịp sau khi tiến trình thoát
  }
  return 0;
}

async function main() {
  const a = args(process.argv.slice(2));
  const target = path.resolve(a.target || defaultTarget());
  if (a['chi-tat']) return stopOnly(target);
  return withDiskFullNote(target, !!a.uninstall, () => (a.uninstall ? runUninstall(a, target) : runInstall(a, target)));
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`Lỗi: ${e.message}`); process.exitCode = 1; });
}
