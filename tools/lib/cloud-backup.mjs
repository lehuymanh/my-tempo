/**
 * Sao lưu vào thư mục đồng bộ đám mây trên máy (OneDrive, Google Drive, Dropbox…), 0 gọi mạng.
 * Chỉ ghi các tệp sao lưu của Nhịp vào thư mục người học chọn trên máy; ứng dụng đồng bộ của hệ điều hành tự tải lên.
 * Cấu hình lưu cục bộ tại <dataDir>/.backup-sync.json (không đưa đường dẫn cục bộ vào state.settings).
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { exportState, isEmpty, localISO } from './db.mjs';
import { writeJsonAtomic, HttpError } from './stream.mjs';

/** Nguyên nhân lỗi ghi tệp sao lưu bằng lời người học hiểu (không lộ mã lỗi tiếng Anh, đường dẫn tệp tạm). */
export function backupErrorReason(err) {
  const code = String((err && err.code) || '');
  const msg = String((err && err.message) || err || '');
  const errcode = Number(err && err.errcode) & 0xff; // node:sqlite: mã SQLite gốc
  if (code === 'ESYMLINK') return 'phát hiện liên kết (symlink/junction) trỏ ra ngoài thư mục sao lưu';
  if (code === 'ENOSPC' || errcode === 13 || /disk is full|database or disk is full/i.test(msg)) return 'ổ đĩa đã đầy';
  if (['EPERM', 'EACCES', 'EBUSY', 'EISDIR', 'ENOTEMPTY'].includes(code) || errcode === 5 || errcode === 8) {
    return 'tệp sao lưu cũ đang bị chương trình khác giữ (ứng dụng đồng bộ, phần mềm diệt virus) hoặc chỉ đọc';
  }
  if (code === 'ENOENT') return 'không tìm thấy thư mục sao lưu (có thể đã bị xoá, đổi tên hoặc ổ đĩa đã rút ra)';
  if (code === 'ENAMETOOLONG' || errcode === 14 || /unable to open/i.test(msg)) {
    return 'không mở được tệp để ghi (thư mục bị khoá, hoặc đường dẫn quá dài: Windows giới hạn khoảng 260 ký tự)';
  }
  return `lỗi ghi tệp${code ? ` (${code})` : ''}`;
}

export const CONFIG_NAME = '.backup-sync.json';
export const DEFAULT_KEEP = 14;
export const MIN_KEEP = 3;
export const MAX_KEEP = 60;
/** Sao lưu đồng bộ tự động lỗi thì chờ chừng này mới tự thử lại (runCloudBackup, force: false). */
export const AUTO_RETRY_MS = 60 * 60 * 1000;
export const BACKUP_FILE_RE = /^(nhip|noi-viet)-(\d{4}-\d{2}-\d{2})\.(db|json|sqlite3)$/;

const FORBIDDEN_SEGMENTS = new Set(['.git', '.ssh', '.gnupg', '.aws', '.kube']);
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));
const require = createRequire(import.meta.url);
let sqliteMod = null;

function sleepSync(ms) {
  if (ms > 0) Atomics.wait(SLEEP_BUF, 0, 0, ms);
}

function safeRealpath(p) {
  try { return fs.realpathSync.native(p); } catch { return null; }
}

/**
 * Đổi tên nguyên tử một lần (không rename kép); thử lại ngắn khi tệp đích tạm bị khóa trên Windows (EBUSY/EPERM).
 */
export function renameAtomicSync(src, dest, { retries = 4, delayMs = 40 } = {}) {
  let lastErr = null;
  for (let i = 0; i <= retries; i++) {
    try {
      fs.renameSync(src, dest);
      return;
    } catch (err) {
      lastErr = err;
      const code = err && err.code;
      const retryable = (code === 'EBUSY' || code === 'EPERM') && i < retries;
      if (!retryable) throw err;
      if (code === 'EPERM') {
        try { if (fs.lstatSync(dest).isDirectory()) throw err; } catch (e) { if (e === err) throw err; }
      }
      sleepSync(delayMs * (i + 1));
    }
  }
  throw lastErr;
}

function hasSqliteHeader(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const n = fs.readSync(fd, buf, 0, 16, 0);
    return n === 16 && buf.equals(SQLITE_MAGIC);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* đã đóng */ }
    }
  }
}

/**
 * Sao lưu tệp SQLite an toàn bằng VACUUM INTO (giữ đủ khung WAL, không bao giờ dùng copyFileSync trực tiếp lên .db/.sqlite3).
 * Trả true khi ghi xong vào tmpDest; trả false khi tệp nguồn không phải CSDL SQLite hợp lệ.
 */
function vacuumSqliteFile(srcPath, tmpDest, log) {
  if (!hasSqliteHeader(srcPath)) {
    try { log(`[nhip] bỏ qua sao lưu ${path.basename(srcPath)}: không phải tệp SQLite hợp lệ`); } catch { /* bỏ qua */ }
    return false;
  }
  const DatabaseSync = getDatabaseSync();
  const escaped = String(tmpDest).replace(/'/g, "''");
  const attempt = (readOnly) => {
    let db = null;
    try {
      db = new DatabaseSync(srcPath, readOnly ? { readOnly: true } : {});
      db.exec('PRAGMA busy_timeout = 3000;');
      db.exec(`VACUUM INTO '${escaped}'`);
      return true;
    } finally {
      if (db) {
        try { db.close(); } catch { /* đã đóng */ }
      }
    }
  };
  try {
    return attempt(true);
  } catch {
    fs.rmSync(tmpDest, { force: true });
    // CSDL ở chế độ WAL thiếu tệp -shm không mở readOnly được: mở thường để SQLite khôi phục WAL và VACUUM INTO nguyên vẹn
    try {
      return attempt(false);
    } catch (err2) {
      fs.rmSync(tmpDest, { force: true });
      throw err2;
    }
  }
}

function getDatabaseSync() {
  if (sqliteMod && sqliteMod.DatabaseSync) return sqliteMod.DatabaseSync;
  const mod = require('node:sqlite');
  sqliteMod = mod;
  return mod.DatabaseSync;
}

function clampKeep(v) {
  if (v === null || v === undefined || v === '') return DEFAULT_KEEP;
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_KEEP;
  return Math.max(MIN_KEEP, Math.min(MAX_KEEP, Math.trunc(n)));
}

/** Chuẩn hoá cấu hình sao lưu đồng bộ, kẹp keep vào 3..60. */
export function normalizeConfig(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    dir: typeof r.dir === 'string' ? r.dir.trim() : '',
    autoDaily: !!r.autoDaily,
    keep: clampKeep(r.keep),
    lastRunAt: typeof r.lastRunAt === 'string' && r.lastRunAt ? r.lastRunAt : null,
    lastStatus: r.lastStatus === 'ok' || r.lastStatus === 'error' ? r.lastStatus : null,
    lastError: typeof r.lastError === 'string' && r.lastError ? r.lastError : null,
    lastFiles: Array.isArray(r.lastFiles) ? r.lastFiles.filter((x) => typeof x === 'string' && x) : [],
  };
}

/**
 * Đọc <dataDir>/.backup-sync.json; chưa có hoặc JSON hỏng trả mặc định sạch. Tạm không đọc được (tệp bị giữ) thì ném
 * HttpError 503: coi là "chưa cấu hình" thì lần lưu sau ghi đè mặc định lên cấu hình thật.
 */
export function readSyncConfig(dataDir) {
  let text;
  try {
    text = fs.readFileSync(path.join(dataDir, CONFIG_NAME), 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return normalizeConfig(null);
    throw new HttpError(503, 'Không đọc được cấu hình sao lưu đồng bộ (tệp du-lieu/.backup-sync.json đang bị chương trình khác giữ). Thử lại sau ít giây.');
  }
  try {
    return normalizeConfig(JSON.parse(text));
  } catch {
    return normalizeConfig(null);
  }
}

/** Ghi <dataDir>/.backup-sync.json nguyên tử qua tệp tạm. */
export function writeSyncConfig(dataDir, cfg) {
  fs.mkdirSync(dataDir, { recursive: true });
  const next = normalizeConfig(cfg);
  writeJsonAtomic(path.join(dataDir, CONFIG_NAME), next, 2);
  return next;
}

function isSameOrInside(target, base, P, caseInsensitive) {
  if (!base) return false;
  let t = P.resolve(target);
  let b = P.resolve(base);
  if (caseInsensitive) {
    t = t.toLowerCase();
    b = b.toLowerCase();
  }
  if (t === b) return true;
  const prefix = b.endsWith(P.sep) ? b : b + P.sep;
  return t.startsWith(prefix);
}

function checkDangerousPath(candidate, { root, dataDir, P, isWin, env }) {
  if (P.parse(candidate).root === candidate) {
    return 'Không được chọn thư mục gốc của ổ đĩa hoặc hệ thống.';
  }
  const segments = candidate.split(/[\\/]+/).filter(Boolean);
  if (segments.some((s) => FORBIDDEN_SEGMENTS.has(s.toLowerCase()))) {
    return 'Không được sao lưu vào thư mục nhạy cảm (.git, .ssh, .gnupg, .aws, .kube).';
  }
  const systemDirs = isWin
    ? ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData', env.SystemRoot, env.WINDIR]
    : ['/etc', '/usr', '/bin', '/sbin', '/System', '/proc', '/sys'];
  for (const sysDir of systemDirs) {
    if (sysDir && P.isAbsolute(sysDir) && isSameOrInside(candidate, sysDir, P, isWin)) {
      return 'Không được chọn thư mục hệ thống.';
    }
  }
  const roots = [root, root && safeRealpath(root)].filter(Boolean);
  for (const r of roots) {
    if (isSameOrInside(candidate, r, P, isWin) || isSameOrInside(r, candidate, P, isWin)) {
      return 'Không được chọn thư mục mã nguồn Nhịp hoặc thư mục cha chứa mã nguồn.';
    }
  }
  const datas = [dataDir, dataDir && safeRealpath(dataDir)].filter(Boolean);
  for (const d of datas) {
    if (isSameOrInside(candidate, d, P, isWin) || isSameOrInside(d, candidate, P, isWin)) {
      return 'Không được chọn thư mục dữ liệu gốc của Nhịp hoặc thư mục cha chứa nó.';
    }
  }
  return null;
}

/**
 * Kiểm đường dẫn tệp/thư mục đích nằm hoàn toàn trong thư mục thực `baseReal` (dùng fs.realpathSync.native chặn symlink/junction).
 */
function assertInsideRealDir(targetPath, baseReal, { allowSame = false } = {}) {
  const ci = process.platform === 'win32';
  const same = (a, b) => (ci ? a.toLowerCase() === b.toLowerCase() : a === b);
  const resolved = path.resolve(targetPath);
  if (!isSameOrInside(resolved, baseReal, path, ci) || (!allowSame && same(resolved, baseReal))) {
    throw Object.assign(new Error('Đường dẫn đích nằm ngoài thư mục sao lưu.'), { code: 'ESYMLINK' });
  }
  const parentReal = safeRealpath(path.dirname(resolved));
  if (!parentReal || !isSameOrInside(parentReal, baseReal, path, ci)) {
    throw Object.assign(new Error('Thư mục chứa tệp đích thoát khỏi thư mục sao lưu (symlink/junction).'), { code: 'ESYMLINK' });
  }
  let lst = null;
  try { lst = fs.lstatSync(resolved); } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
  if (lst) {
    if (lst.isSymbolicLink()) {
      throw Object.assign(new Error('Đích là liên kết (symlink/junction), từ chối ghi đè.'), { code: 'ESYMLINK' });
    }
    const targetReal = fs.realpathSync.native(resolved);
    if (!isSameOrInside(targetReal, baseReal, path, ci) || (!allowSame && same(targetReal, baseReal))) {
      throw Object.assign(new Error('Đường dẫn đích thoát khỏi thư mục sao lưu (symlink/junction).'), { code: 'ESYMLINK' });
    }
  }
}

/**
 * Kiểm tra đường dẫn thư mục sao lưu đồng bộ (an toàn hệ thống tệp, không chạm repo/dữ liệu/thư mục nhạy cảm, chặn symlink/junction).
 * Trả { ok: true, dir: '', empty: true } khi rỗng; { ok: true, dir, exists } khi hợp lệ; { ok: false, error } khi từ chối.
 */
export function validateSyncDir(rawDir, { root, dataDir, platform = process.platform, env = process.env } = {}) {
  const raw = String(rawDir ?? '');
  if (/[\x00-\x1f\x7f]/.test(raw)) {
    return { ok: false, error: 'Đường dẫn chứa ký tự điều khiển không hợp lệ.' };
  }
  // Explorer "Copy as path" (Ctrl+Shift+chuột phải) bọc đường dẫn trong ngoặc kép: bỏ một cặp ngoặc bao ngoài
  const trimmed = raw.trim().replace(/^(["'])(.*)\1$/s, '$2').trim();
  if (trimmed.length > 400) {
    return { ok: false, error: 'Đường dẫn quá dài (tối đa 400 ký tự).' };
  }
  if (trimmed === '') {
    return { ok: true, dir: '', empty: true };
  }
  if (/^(\\\\|\/\/)/.test(trimmed)) {
    return { ok: false, error: 'Không hỗ trợ đường dẫn mạng (UNC). Hãy chọn thư mục ngay trên máy này.' };
  }
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(trimmed)) {
    return { ok: false, error: 'Đường dẫn không được chứa đoạn "..".' };
  }

  const isWin = platform === 'win32';
  const P = platform === process.platform ? path : (isWin ? path.win32 : path.posix);

  if (!P.isAbsolute(trimmed)) {
    return { ok: false, error: 'Hãy nhập đường dẫn tuyệt đối đầy đủ (ví dụ: C:\\Users\\Ten\\OneDrive\\Nhip-Sao-Luu).' };
  }

  const resolved = P.resolve(trimmed);
  const danger = checkDangerousPath(resolved, { root, dataDir, P, isWin, env });
  if (danger) return { ok: false, error: danger };

  let lst = null;
  try {
    lst = fs.lstatSync(resolved);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { ok: false, error: `Không kiểm tra được thư mục: ${err.message}` };
    }
  }

  if (lst) {
    if (lst.isSymbolicLink()) {
      return { ok: false, error: 'Không hỗ trợ thư mục sao lưu là liên kết (symlink/junction).' };
    }
    let st = null;
    try {
      st = fs.statSync(resolved);
    } catch (err) {
      return { ok: false, error: `Không kiểm tra được thư mục: ${err.message}` };
    }
    if (!st.isDirectory()) {
      return { ok: false, error: 'Đường dẫn đã tồn tại nhưng là tệp, không phải thư mục.' };
    }
    let real;
    try {
      real = fs.realpathSync.native(resolved);
    } catch (err) {
      return { ok: false, error: `Không xác định được đường dẫn thực của thư mục: ${err.message}` };
    }
    const realDanger = checkDangerousPath(real, { root, dataDir, P, isWin, env });
    if (realDanger) return { ok: false, error: realDanger };
    try {
      fs.accessSync(real, fs.constants.W_OK);
    } catch {
      return { ok: false, error: 'Không có quyền ghi vào thư mục đã chọn.' };
    }
    return { ok: true, dir: real, exists: true };
  }

  const parent = P.dirname(resolved);
  let plst = null;
  try {
    plst = fs.lstatSync(parent);
  } catch {
    return { ok: false, error: 'Thư mục cha chưa tồn tại. Hãy chọn thư mục có sẵn hoặc tạo thư mục cha trước.' };
  }
  if (plst.isSymbolicLink()) {
    return { ok: false, error: 'Không hỗ trợ thư mục cha là liên kết (symlink/junction).' };
  }
  let pst = null;
  try {
    pst = fs.statSync(parent);
  } catch {
    return { ok: false, error: 'Thư mục cha chưa tồn tại. Hãy chọn thư mục có sẵn hoặc tạo thư mục cha trước.' };
  }
  if (!pst.isDirectory()) {
    return { ok: false, error: 'Thư mục cha không hợp lệ.' };
  }
  let parentReal;
  try {
    parentReal = fs.realpathSync.native(parent);
  } catch (err) {
    return { ok: false, error: `Không xác định được đường dẫn thực của thư mục cha: ${err.message}` };
  }
  const realTarget = P.join(parentReal, P.basename(resolved));
  const realDanger = checkDangerousPath(realTarget, { root, dataDir, P, isWin, env });
  if (realDanger) return { ok: false, error: realDanger };
  try {
    fs.accessSync(parentReal, fs.constants.W_OK);
  } catch {
    return { ok: false, error: 'Không có quyền ghi vào thư mục cha để tạo thư mục con.' };
  }
  return { ok: true, dir: realTarget, exists: false };
}

/**
 * Phát hiện các thư mục đồng bộ phổ biến trên máy (chỉ đọc, không tự bật sao lưu).
 */
export function detectCloudDirs({ env = process.env, home = os.homedir(), existsSync = fs.existsSync } = {}) {
  const candidates = [
    { label: 'OneDrive', base: env.OneDrive },
    { label: 'OneDrive Cá nhân', base: env.OneDriveConsumer },
    { label: 'OneDrive Công ty', base: env.OneDriveCommercial },
    { label: 'OneDrive', base: home ? path.join(home, 'OneDrive') : '' },
    { label: 'Google Drive', base: home ? path.join(home, 'Google Drive') : '' },
    { label: 'Google Drive (My Drive)', base: home ? path.join(home, 'My Drive') : '' },
    { label: 'Dropbox', base: home ? path.join(home, 'Dropbox') : '' },
    { label: 'iCloud Drive', base: home ? path.join(home, 'iCloudDrive') : '' },
  ];
  const seen = new Set();
  const out = [];
  const ci = process.platform === 'win32';
  for (const c of candidates) {
    if (!c.base || typeof c.base !== 'string') continue;
    const resolved = path.resolve(c.base.trim());
    const key = ci ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    let exists = false;
    try { exists = !!existsSync(resolved); } catch { exists = false; }
    if (!exists) continue;
    seen.add(key);
    out.push({ label: c.label, base: resolved, suggested: path.join(resolved, 'Nhip-Sao-Luu') });
  }
  return out;
}

/**
 * Giữ tối đa `keep` bản mới nhất cho từng loại tệp khớp BACKUP_FILE_RE; tuyệt đối không chạm tệp khác.
 */
export function rotateBackups(dir, keep = DEFAULT_KEEP) {
  const k = Number.isFinite(Number(keep)) && Number(keep) >= 1 ? Math.trunc(Number(keep)) : DEFAULT_KEEP;
  let dirReal;
  try {
    dirReal = fs.realpathSync.native(dir);
  } catch {
    return [];
  }
  let entries;
  try {
    entries = fs.readdirSync(dirReal, { withFileTypes: true });
  } catch {
    return [];
  }
  const ci = process.platform === 'win32';
  const same = (a, b) => (ci ? a.toLowerCase() === b.toLowerCase() : a === b);
  const groups = new Map();
  for (const d of entries) {
    if (!d.isFile() || d.isSymbolicLink()) continue;
    const m = BACKUP_FILE_RE.exec(d.name);
    if (!m) continue;
    const type = `${m[1]}.${m[3]}`;
    if (!groups.has(type)) groups.set(type, []);
    groups.get(type).push({ name: d.name, day: m[2] });
  }
  const removed = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));
    if (list.length <= k) continue;
    for (const item of list.slice(0, list.length - k)) {
      const target = path.join(dirReal, item.name);
      try {
        const lst = fs.lstatSync(target);
        if (lst.isSymbolicLink() || !lst.isFile()) continue;
        const real = fs.realpathSync.native(target);
        if (!isSameOrInside(real, dirReal, path, ci) || same(real, dirReal)) continue;
        fs.rmSync(real, { force: true });
        removed.push(item.name);
      } catch { /* bỏ qua nếu tệp vừa biến mất hoặc không xoá được */ }
    }
  }
  return removed;
}

/**
 * Chạy sao lưu vào thư mục đồng bộ (ghi nguyên tử qua 1 lần đổi tên từ tệp tạm, kiểm symlink/junction, xoay vòng bản cũ).
 */
export function runCloudBackup({ h, dataDir, root, config = null, day = localISO(), force = false, log = console.log } = {}) {
  const cfg = normalizeConfig(config || readSyncConfig(dataDir));
  if (!cfg.dir) {
    return { ok: false, error: 'Chưa cấu hình thư mục sao lưu đồng bộ.' };
  }

  // Lần trước lỗi (ổ đầy, thư mục mất…): lần tự động (mỗi /api/tx) chờ AUTO_RETRY_MS rồi mới thử lại cả bản, khỏi chép
  // lại toàn bộ CSDL sau mỗi lần ghi; bấm tay (force) vẫn chạy ngay
  const sinceFail = cfg.lastStatus === 'error' && cfg.lastRunAt ? Date.now() - Date.parse(cfg.lastRunAt) : NaN;
  if (!force && sinceFail >= 0 && sinceFail < AUTO_RETRY_MS) { // NaN (chưa lỗi, ngày hỏng), giờ máy lùi: không chờ
    return { ok: false, skipped: true, backoff: true, error: cfg.lastError || 'Lần sao lưu đồng bộ trước bị lỗi.' };
  }

  const v = validateSyncDir(cfg.dir, { root, dataDir });
  if (!v.ok) {
    try {
      writeSyncConfig(dataDir, { ...cfg, lastRunAt: new Date().toISOString(), lastStatus: 'error', lastError: v.error });
    } catch { /* bỏ qua */ }
    return { ok: false, error: v.error };
  }

  const dir = v.dir;
  const temps = [];
  let dirReal = dir;
  const tmpPath = () => {
    // Tên tạm ngắn: SQLite trên Windows giới hạn ~260 ký tự
    const p = path.join(dirReal, `.nhip-${crypto.randomBytes(6).toString('hex')}.tmp`);
    temps.push(p);
    return p;
  };

  try {
    fs.mkdirSync(dir, { recursive: true });
    if (fs.lstatSync(dir).isSymbolicLink()) {
      throw Object.assign(new Error('Thư mục sao lưu là liên kết (symlink/junction).'), { code: 'ESYMLINK' });
    }
    dirReal = fs.realpathSync.native(dir);
    const realDanger = checkDangerousPath(dirReal, { root, dataDir, P: path, isWin: process.platform === 'win32', env: process.env });
    if (realDanger) {
      throw Object.assign(new Error(realDanger), { code: 'ESYMLINK' });
    }

    const hasMain = !!(h && !isEmpty(h));
    const dbName = `nhip-${day}.db`;
    const jsonName = `nhip-${day}.json`;
    const dbDest = path.join(dirReal, dbName);
    const jsonDest = path.join(dirReal, jsonName);

    if (!force && fs.existsSync(jsonDest) && (!hasMain || fs.existsSync(dbDest))) {
      return { ok: true, skipped: true, files: [], removed: [] };
    }

    const written = [];
    if (hasMain) {
      assertInsideRealDir(dbDest, dirReal);
      const tmpDb = tmpPath();
      assertInsideRealDir(tmpDb, dirReal);
      h.db.exec(`VACUUM INTO '${String(tmpDb).replace(/'/g, "''")}'`);
      renameAtomicSync(tmpDb, dbDest);
      written.push(dbName);
    }

    if (h) {
      assertInsideRealDir(jsonDest, dirReal);
      const tmpJson = tmpPath();
      assertInsideRealDir(tmpJson, dirReal);
      fs.writeFileSync(tmpJson, JSON.stringify(exportState(h)), { flag: 'wx' });
      renameAtomicSync(tmpJson, jsonDest);
      written.push(jsonName);
    }

    const swSrc = path.join(dataDir, 'noi-viet', 'toeic.sqlite3');
    if (fs.existsSync(swSrc)) {
      const dataReal = safeRealpath(dataDir);
      const swName = `noi-viet-${day}.sqlite3`;
      const swDest = path.join(dirReal, swName);
      assertInsideRealDir(swDest, dirReal);
      if (dataReal) assertInsideRealDir(swSrc, dataReal);
      const tmpSw = tmpPath();
      assertInsideRealDir(tmpSw, dirReal);
      if (vacuumSqliteFile(swSrc, tmpSw, log)) {
        renameAtomicSync(tmpSw, swDest);
        written.push(swName);
      }
    }

    const removed = rotateBackups(dirReal, cfg.keep);
    writeSyncConfig(dataDir, {
      ...cfg,
      dir: dirReal,
      lastRunAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: null,
      lastFiles: written,
    });
    return { ok: true, skipped: false, dir: dirReal, files: written, removed };
  } catch (err) {
    const raw = err && err.message ? err.message : String(err);
    const msg = `Không ghi được bản sao lưu vào thư mục đồng bộ: ${backupErrorReason(err)}. Hãy xử lý rồi bấm “Sao lưu ngay” lại.`;
    try {
      writeSyncConfig(dataDir, {
        ...cfg,
        dir: dirReal,
        lastRunAt: new Date().toISOString(),
        lastStatus: 'error',
        lastError: msg,
      });
    } catch { /* bỏ qua */ }
    try { log(`[nhip] không sao lưu đồng bộ được: ${raw}`); } catch { /* bỏ qua */ }
    return { ok: false, error: msg };
  } finally {
    for (const t of temps) {
      fs.rmSync(t, { force: true });
    }
  }
}
