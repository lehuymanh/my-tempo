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
import { backupTo, exportState, isEmpty, localISO } from './db.mjs';
import { writeJsonAtomic, HttpError } from './stream.mjs';

/** Nguyên nhân lỗi ghi tệp sao lưu bằng lời người học hiểu (không lộ mã lỗi tiếng Anh, đường dẫn tệp tạm). */
export function backupErrorReason(err) {
  const code = String((err && err.code) || '');
  const msg = String((err && err.message) || err || '');
  const errcode = Number(err && err.errcode) & 0xff; // node:sqlite: mã SQLite gốc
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
const require = createRequire(import.meta.url);
let sqliteMod = null;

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

/**
 * Kiểm tra đường dẫn thư mục sao lưu đồng bộ (an toàn hệ thống tệp, không chạm repo/dữ liệu/thư mục nhạy cảm).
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
  if (P.parse(resolved).root === resolved) {
    return { ok: false, error: 'Không được chọn thư mục gốc của ổ đĩa hoặc hệ thống.' };
  }

  const segments = resolved.split(/[\\/]+/).filter(Boolean);
  if (segments.some((s) => FORBIDDEN_SEGMENTS.has(s.toLowerCase()))) {
    return { ok: false, error: 'Không được sao lưu vào thư mục nhạy cảm (.git, .ssh, .gnupg, .aws, .kube).' };
  }

  const systemDirs = isWin
    ? ['C:\\Windows', 'C:\\Program Files', 'C:\\Program Files (x86)', 'C:\\ProgramData', env.SystemRoot, env.WINDIR]
    : ['/etc', '/usr', '/bin', '/sbin', '/System', '/proc', '/sys'];

  for (const sysDir of systemDirs) {
    if (sysDir && P.isAbsolute(sysDir) && isSameOrInside(resolved, sysDir, P, isWin)) {
      return { ok: false, error: 'Không được chọn thư mục hệ thống.' };
    }
  }

  if (root && (isSameOrInside(resolved, root, P, isWin) || isSameOrInside(root, resolved, P, isWin))) {
    return { ok: false, error: 'Không được chọn thư mục mã nguồn Nhịp hoặc thư mục cha chứa mã nguồn.' };
  }
  if (dataDir && (isSameOrInside(resolved, dataDir, P, isWin) || isSameOrInside(dataDir, resolved, P, isWin))) {
    return { ok: false, error: 'Không được chọn thư mục dữ liệu gốc của Nhịp hoặc thư mục cha chứa nó.' };
  }

  let st = null;
  try {
    st = fs.statSync(resolved);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      return { ok: false, error: `Không kiểm tra được thư mục: ${err.message}` };
    }
  }

  if (st) {
    if (!st.isDirectory()) {
      return { ok: false, error: 'Đường dẫn đã tồn tại nhưng là tệp, không phải thư mục.' };
    }
    try {
      fs.accessSync(resolved, fs.constants.W_OK);
    } catch {
      return { ok: false, error: 'Không có quyền ghi vào thư mục đã chọn.' };
    }
    return { ok: true, dir: resolved, exists: true };
  }

  const parent = P.dirname(resolved);
  let pst = null;
  try {
    pst = fs.statSync(parent);
  } catch {
    return { ok: false, error: 'Thư mục cha chưa tồn tại. Hãy chọn thư mục có sẵn hoặc tạo thư mục cha trước.' };
  }
  if (!pst.isDirectory()) {
    return { ok: false, error: 'Thư mục cha không hợp lệ.' };
  }
  try {
    fs.accessSync(parent, fs.constants.W_OK);
  } catch {
    return { ok: false, error: 'Không có quyền ghi vào thư mục cha để tạo thư mục con.' };
  }
  return { ok: true, dir: resolved, exists: false };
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
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const groups = new Map();
  for (const d of entries) {
    if (!d.isFile()) continue;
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
      fs.rmSync(path.join(dir, item.name), { force: true });
      removed.push(item.name);
    }
  }
  return removed;
}

/**
 * Chạy sao lưu vào thư mục đồng bộ (ghi nguyên tử qua tệp tạm rồi đổi tên, xoay vòng các bản cũ).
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
  const tmpPath = () => {
    const p = path.join(dir, `.nhip-sync-tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
    temps.push(p);
    return p;
  };

  try {
    fs.mkdirSync(dir, { recursive: true });
    const hasMain = !!(h && !isEmpty(h));
    const dbName = `nhip-${day}.db`;
    const jsonName = `nhip-${day}.json`;
    const dbDest = path.join(dir, dbName);
    const jsonDest = path.join(dir, jsonName);

    if (!force && fs.existsSync(jsonDest) && (!hasMain || fs.existsSync(dbDest))) {
      return { ok: true, skipped: true, files: [], removed: [] };
    }

    const written = [];
    if (hasMain) {
      const tmpDb = tmpPath();
      backupTo(h, tmpDb);
      fs.renameSync(tmpDb, dbDest);
      written.push(dbName);
    }

    if (h) {
      const tmpJson = tmpPath();
      fs.writeFileSync(tmpJson, JSON.stringify(exportState(h)), { flag: 'wx' });
      fs.renameSync(tmpJson, jsonDest);
      written.push(jsonName);
    }

    const swSrc = path.join(dataDir, 'noi-viet', 'toeic.sqlite3');
    if (fs.existsSync(swSrc)) {
      const swName = `noi-viet-${day}.sqlite3`;
      const tmpSw = tmpPath();
      let vacuumed = false;
      let DatabaseSync = null;
      try { DatabaseSync = getDatabaseSync(); } catch { DatabaseSync = null; }
      if (DatabaseSync) {
        let swDb = null;
        try {
          swDb = new DatabaseSync(swSrc, { readOnly: true });
          swDb.exec('PRAGMA busy_timeout = 3000;');
          swDb.exec(`VACUUM INTO '${String(tmpSw).replace(/'/g, "''")}'`);
          vacuumed = true;
        } catch {
          fs.rmSync(tmpSw, { force: true });
        } finally {
          if (swDb) {
            try { swDb.close(); } catch { /* đã đóng */ }
          }
        }
      }
      if (!vacuumed) {
        fs.copyFileSync(swSrc, tmpSw);
      }
      fs.renameSync(tmpSw, path.join(dir, swName));
      written.push(swName);
    }

    const removed = rotateBackups(dir, cfg.keep);
    writeSyncConfig(dataDir, {
      ...cfg,
      dir,
      lastRunAt: new Date().toISOString(),
      lastStatus: 'ok',
      lastError: null,
      lastFiles: written,
    });
    return { ok: true, skipped: false, dir, files: written, removed };
  } catch (err) {
    const raw = err && err.message ? err.message : String(err);
    const msg = `Không ghi được bản sao lưu vào thư mục đồng bộ: ${backupErrorReason(err)}. Hãy xử lý rồi bấm “Sao lưu ngay” lại.`;
    try {
      writeSyncConfig(dataDir, {
        ...cfg,
        dir,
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
