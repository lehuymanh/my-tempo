/**
 * Báo thức học: lõi dùng chung cho máy chủ Nhịp (API /api/alarm*), lịch Windows (tools/lib/alarm-task.mjs) và cửa sổ báo thức
 * (tools/alarm.mjs). Hợp đồng ở docs/ADR-009-bao-thuc.md. Không đụng Windows ở đây: chỉ đọc, ghi tệp trong <dataDir>, tính giờ và
 * quyết định "có reo không". Mọi hàm nhận `now` (mili giây hoặc Date) để kiểm thử bằng đồng hồ giả; ngày giờ theo giờ máy.
 *
 * Tệp trong <dataDir> (không vào sao lưu JSON, không đổi theo khôi phục: lịch Windows là của từng máy):
 *   .alarm.json        cấu hình; chỉ máy chủ ghi (báo thức chỉ đọc)
 *   .alarm-today.json  tin từ trang: ngày, học đủ chưa, đang bận tới lúc nào, thao tác gần nhất, giao diện
 *   .alarm-test.json   dấu "reo thử" (máy chủ ghi, báo thức xoá; quá 60 giây coi như không có)
 *   .alarm.lock        ai đang reo (báo thức ghi lại mỗi 5 giây; quá 30 giây coi như bỏ)
 *   nhat-ky/bao-thuc.jsonl  200 lần gần nhất
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn as spawnChild } from 'node:child_process';
import { writeJsonAtomic, HttpError } from './stream.mjs';
import { renameAtomicSync } from './fs-atomic.mjs';
import { ds, maCon, maNhac } from './linh-vat-ds.mjs';

export const CONFIG_NAME = '.alarm.json';
export const TODAY_NAME = '.alarm-today.json';
export const TEST_NAME = '.alarm-test.json';
export const LOCK_NAME = '.alarm.lock';
export const LOG_FILE = 'nhat-ky/bao-thuc.jsonl';

/** Mã linh vật và mã nhạc theo assets/linh-vat/danh-sach.json (nguồn duy nhất). 'khong' là "không nhạc", không nằm trong TUNES. */
export const MASCOTS = Object.freeze(maCon());
export const TUNES = Object.freeze(maNhac());
export const NO_TUNE = 'khong';
export const MOTIONS = Object.freeze(['theo-nhip', 'full', 'subtle', 'off']);
export const SNOOZES = Object.freeze([5, 10, 15]);

export const LATE_MS = 3 * 60_000;          // quá chừng này thì reo muộn (có cửa sổ, không nhạc)
export const MAX_LATE_MS = 75 * 60_000;     // quá chừng này thì bỏ lượt (Windows chạy bù có thể chậm khoảng 10 phút)
export const MAX_SNOOZE = 3;
export const AUTO_REPEAT_MS = 10 * 60_000;  // không ai bấm: tự báo lại một lần
export const HOLD_MS = 60 * 60_000;         // rồi thu nhỏ, im tiếng, giữ tới hết chừng này
export const BUSY_MS = 90_000;              // tin "đang bận" của trang sống chừng này (trang nhắc lại mỗi 60 giây)
export const ACTIVE_MS = 3 * 60_000;        // thao tác trên trang học trong chừng này thì coi là đang học
export const TEST_MS = 60_000;
export const LOCK_STALE_MS = 30_000;
export const LOG_KEEP = 200;

export const DEFAULT_LINES = Object.freeze([
  'Vài phút thôi cũng được, mình ôn nhé?',
  'Một thẻ cũng tính. Mình ôn một chút nhé?',
  'Đến giờ mình hẹn rồi. Ôn nhẹ vài thẻ nhé?',
  'Hôm nay bận cũng không sao, mình học một chút thôi.',
  'Ngồi xuống một lát, ôn vài từ cho nóng máy nhé?',
  'Mình ôn chung một chút, rồi nghỉ nhé?',
  'Vài phút thôi, rồi bạn muốn làm gì cũng được.',
  'Sẵn sàng chưa? Mình mở vài thẻ cho nhẹ nhàng.',
]);

export const DEFAULTS = Object.freeze({
  v: 1, on: false, times: Object.freeze(['20:00']), days: Object.freeze([0, 1, 2, 3, 4, 5, 6]),
  mascot: ds().con[0].ma, motion: 'theo-nhip', tune: ds().nhac[0].ma, volume: 55, snoozeMin: 10, lines: Object.freeze([]),
  skipWhenDone: true, ringFullscreen: false, skipDay: null, changedAt: null, machine: null,
  task: Object.freeze({ name: '', root: '', fingerprint: '', state: 'none', error: null, nextRunAt: null }),
});

const TASK_STATES = ['none', 'ok', 'error', 'disabled', 'copy', 'other-machine'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const toMs = (now) => (now instanceof Date ? now.getTime() : Number.isFinite(Number(now)) ? Number(now) : Date.now());
const pad = (n) => String(n).padStart(2, '0');
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** YYYY-MM-DD theo giờ máy. */
export function dayOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function validDay(s) {
  if (typeof s !== 'string' || !DAY_RE.test(s)) return null;
  const d = new Date(`${s}T12:00:00`);
  return Number.isNaN(d.getTime()) || dayOf(d) !== s ? null : s;
}
function isoOrNull(s) {
  if (typeof s !== 'string' || !s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : s;
}
function cleanTime(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${pad(Number(m[1]))}:${m[2]}`;
}
function cleanLine(s) {
  if (typeof s !== 'string') return '';
  const t = s.normalize('NFC').replace(/[\r\n\t]+/g, ' ').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim();
  return Array.from(t).slice(0, 120).join('').trim();
}
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Mọi thứ rác thành cấu hình hợp lệ; không ném lỗi. */
export function cleanConfig(raw) {
  const r = isObj(raw) ? raw : {};
  const times = [...new Set((Array.isArray(r.times) ? r.times : []).map(cleanTime).filter(Boolean))].sort().slice(0, 4);
  const days = [...new Set((Array.isArray(r.days) ? r.days : []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b);
  const vol = Number(r.volume);
  const lines = (Array.isArray(r.lines) ? r.lines : []).map(cleanLine).filter(Boolean).slice(0, 5);
  const t = isObj(r.task) ? r.task : {};
  return {
    v: 1,
    on: r.on === true,
    times: times.length ? times : [...DEFAULTS.times],
    days: days.length ? days : [...DEFAULTS.days],
    mascot: MASCOTS.includes(r.mascot) ? r.mascot : DEFAULTS.mascot,
    motion: MOTIONS.includes(r.motion) ? r.motion : DEFAULTS.motion,
    tune: TUNES.includes(r.tune) || r.tune === NO_TUNE ? r.tune : DEFAULTS.tune,
    volume: Number.isFinite(vol) && typeof r.volume !== 'boolean' && r.volume !== null && r.volume !== '' ? Math.max(10, Math.min(100, Math.round(vol))) : DEFAULTS.volume,
    snoozeMin: SNOOZES.includes(Number(r.snoozeMin)) ? Number(r.snoozeMin) : DEFAULTS.snoozeMin,
    lines,
    skipWhenDone: typeof r.skipWhenDone === 'boolean' ? r.skipWhenDone : DEFAULTS.skipWhenDone,
    ringFullscreen: r.ringFullscreen === true,
    skipDay: validDay(r.skipDay),
    changedAt: isoOrNull(r.changedAt),
    machine: typeof r.machine === 'string' && /^[0-9a-f]{12}$/.test(r.machine) ? r.machine : null,
    task: {
      name: str(t.name, 200), root: str(t.root, 500), fingerprint: str(t.fingerprint, 200),
      state: TASK_STATES.includes(t.state) ? t.state : 'none',
      error: typeof t.error === 'string' && t.error ? t.error.slice(0, 500) : null,
      nextRunAt: isoOrNull(t.nextRunAt),
    },
  };
}

/** Đọc cấu hình. Tệp thiếu, hỏng → mặc định (KHÔNG ghi đè tệp hỏng: người học còn cứu được). */
export function readConfig(dataDir) {
  try { return cleanConfig(JSON.parse(fs.readFileSync(path.join(dataDir, CONFIG_NAME), 'utf8'))); } catch { return cleanConfig({}); }
}
export function writeConfig(dataDir, cfg) {
  const c = cleanConfig(cfg);
  writeJsonAtomic(path.join(dataDir, CONFIG_NAME), c, 2);
  return c;
}

const EDITABLE = ['on', 'times', 'days', 'mascot', 'motion', 'tune', 'volume', 'snoozeMin', 'lines', 'skipWhenDone', 'ringFullscreen', 'skipDay'];
/**
 * Áp phần đổi từ trang lên cấu hình hiện có. Trang chỉ đổi được trường người học chỉnh; `task`, `machine`, `changedAt`, `v` do máy
 * chủ giữ. Đổi bật/tắt, giờ hoặc ngày thì đặt changedAt (lần hẹn kế tiếp luôn reo) và xoá skipDay.
 */
export function mergeConfig(cur, patch, now = Date.now()) {
  const base = cleanConfig(cur);
  if (!isObj(patch)) return base;
  const raw = { ...base };
  for (const k of EDITABLE) if (k in patch) raw[k] = patch[k];
  const next = cleanConfig(raw);
  next.changedAt = base.changedAt;
  next.machine = base.machine;
  next.task = base.task;
  const sig = (c) => JSON.stringify([c.on, c.times, c.days]);
  if (sig(next) !== sig(base)) {
    next.changedAt = new Date(toMs(now)).toISOString();
    if (!('skipDay' in patch)) next.skipDay = null;
    else if (!validDay(patch.skipDay)) next.skipDay = null;
  }
  return next;
}

// ---------- Tin từ trang ----------
const blankToday = () => ({ day: null, done: false, busyUntil: 0, activeAt: 0, theme: 'light', motion: 'full' });
function cleanToday(raw) {
  const r = isObj(raw) ? raw : {};
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : 0);
  return {
    day: validDay(r.day), done: r.done === true, busyUntil: n(r.busyUntil), activeAt: n(r.activeAt),
    theme: r.theme === 'dark' ? 'dark' : 'light', motion: ['full', 'subtle', 'off'].includes(r.motion) ? r.motion : 'full',
  };
}
export function readToday(dataDir) {
  try { return cleanToday(JSON.parse(fs.readFileSync(path.join(dataDir, TODAY_NAME), 'utf8'))); } catch { return blankToday(); }
}
/**
 * Ghi tin từ trang: { day, done, busy, active, theme, motion }. busy true → busyUntil = now + 90 giây, false → 0; active → activeAt = now.
 * Tin mang ngày cũ hơn ngày đã lưu (trang mở từ hôm qua) bị bỏ; sang ngày mới thì "học đủ", "đang bận", "đang học" đặt lại.
 * Ngày không nằm trong khoảng hôm qua tới ngày mai theo đồng hồ máy chủ là ngày lạ (đồng hồ từng sai, pin CMOS hết, đổi múi giờ):
 * ngày trong tin lạ thì dùng ngày của máy chủ, ngày đã lưu lạ thì bỏ, để một lần sai không nuốt tin của những ngày thật sau đó.
 */
export function writeToday(dataDir, patch, now = Date.now()) {
  const ms = toMs(now);
  const p = isObj(patch) ? patch : {};
  const near = (off) => dayOf(new Date(ms + off * 86_400_000));
  const sane = (d) => !!d && d >= near(-1) && d <= near(1);
  let cur = readToday(dataDir);
  if (cur.day && !sane(cur.day)) cur = { ...blankToday(), theme: cur.theme, motion: cur.motion };
  const given = validDay(p.day);
  const day = (sane(given) ? given : null) || cur.day || dayOf(ms);
  if (cur.day && day < cur.day) return cur;
  if (cur.day !== day) cur = { ...blankToday(), day, theme: cur.theme, motion: cur.motion };
  if (typeof p.done === 'boolean') cur.done = p.done;
  if (typeof p.busy === 'boolean') cur.busyUntil = p.busy ? ms + BUSY_MS : 0;
  if (p.active) cur.activeAt = ms;
  if (p.theme === 'dark' || p.theme === 'light') cur.theme = p.theme;
  if (['full', 'subtle', 'off'].includes(p.motion)) cur.motion = p.motion;
  writeJsonAtomic(path.join(dataDir, TODAY_NAME), cur);
  return cur;
}

/** Lúc Nhịp thoát: xoá "đang bận", "đang học" của phiên vừa đóng (giữ "học đủ" và giao diện) để lịch Windows không bị chặn oan. */
export function clearTransient(dataDir) {
  const cur = readToday(dataDir);
  if (!cur.busyUntil && !cur.activeAt) return cur;
  const next = { ...cur, busyUntil: 0, activeAt: 0 };
  try { writeJsonAtomic(path.join(dataDir, TODAY_NAME), next); } catch { /* bỏ: không chặn việc thoát */ }
  return next;
}

// ---------- Dấu reo thử ----------
export function putTest(dataDir, now = Date.now()) {
  writeJsonAtomic(path.join(dataDir, TEST_NAME), { until: toMs(now) + TEST_MS });
}
/** Có dấu reo thử còn hạn thì xoá dấu và trả true. Quá hạn hay hỏng: false. */
export function takeTest(dataDir, now = Date.now()) {
  const f = path.join(dataDir, TEST_NAME);
  let until = 0;
  try { until = Number(JSON.parse(fs.readFileSync(f, 'utf8')).until); } catch { return false; }
  const ms = toMs(now);
  try { fs.rmSync(f, { force: true }); } catch { /* bỏ qua */ }
  return Number.isFinite(until) && until > ms && until - ms <= 2 * TEST_MS;
}

// ---------- Giờ hẹn ----------
function dueList(cfg, centerMs, backDays, fwdDays) {
  const c = cleanConfig(cfg);
  const day0 = new Date(centerMs); day0.setHours(12, 0, 0, 0);
  const list = [];
  for (let off = -backDays; off <= fwdDays; off++) {
    const d = new Date(day0.getFullYear(), day0.getMonth(), day0.getDate() + off, 12, 0, 0, 0);
    if (!c.days.includes(d.getDay())) continue;
    for (const t of c.times) {
      const [h, m] = t.split(':').map(Number);
      list.push(new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0));
    }
  }
  return list.sort((a, b) => a - b);
}

/** Lần hẹn gần nhất ≤ now + 60 giây (theo giờ × ngày). null khi không có. */
export function lastDue(cfg, now = Date.now()) {
  const ms = toMs(now);
  const hit = dueList(cfg, ms, 9, 1).filter((d) => d.getTime() <= ms + 60_000);
  return hit.length ? hit[hit.length - 1] : null;
}

/** Lần hẹn `due` có phải lần đầu sau khi người học đổi bật/giờ/ngày không (khi đó bỏ qua "học đủ", "đang học"). */
function firstAfterChange(cfg, due) {
  if (!cfg.changedAt) return false;
  const changed = new Date(cfg.changedAt).getTime();
  const prev = dueList(cfg, due.getTime(), 9, 0).filter((d) => d.getTime() < due.getTime());
  const last = prev.length ? prev[prev.length - 1] : null;
  return !last || last.getTime() <= changed;
}

/** Lần reo kế tiếp thật sự sẽ reo (tính skipDay, học đủ). null khi tắt hoặc không có trong 15 ngày. */
export function nextDue(cfg, now = Date.now(), today = null) {
  const c = cleanConfig(cfg);
  if (!c.on) return null;
  const ms = toMs(now);
  const t = today && typeof today === 'object' ? today : blankToday();
  for (const d of dueList(c, ms, 0, 15)) {
    if (d.getTime() <= ms + 60_000) continue;
    const day = dayOf(d);
    if (c.skipDay === day) continue;
    if (c.skipWhenDone && t.day === day && t.done && !firstAfterChange(c, d)) continue;
    return d;
  }
  return null;
}

/**
 * Có reo lần hẹn `due` không. Thứ tự: thử → tắt → không phải ngày → bỏ qua → đã reo lần hẹn này → quá muộn → học đủ → đang bận →
 * đang học → reo. Lần hẹn đầu tiên sau changedAt bỏ qua "học đủ" và "đang học" (vẫn tôn trọng "đang bận").
 * → { ring: 'co' | 'co-im' | 'khong', why, late }. `why` là một `result` của nhật ký, hoặc '' khi không có gì để ghi (đang reo, đã tắt,
 * không phải ngày, lần hẹn đã xử lý rồi).
 */
export function decide({ cfg, today, now, due, kind = 'lich', lastRung = null }) {
  const c = cleanConfig(cfg);
  const t = today && typeof today === 'object' ? today : blankToday();
  const ms = toMs(now);
  const dueMs = toMs(due);
  const late = ms - dueMs > LATE_MS;
  if (kind === 'thu') return { ring: 'co', why: '', late: false };
  if (!c.on) return { ring: 'khong', why: '', late };
  if (!c.days.includes(new Date(dueMs).getDay())) return { ring: 'khong', why: '', late };
  const day = dayOf(dueMs);
  if (c.skipDay === day) return { ring: 'khong', why: 'im-bo-qua', late };
  if (lastRung && new Date(lastRung).getTime() >= dueMs) return { ring: 'khong', why: '', late };
  if (ms - dueMs > MAX_LATE_MS) return { ring: 'khong', why: 'qua-muon', late: true };
  const first = firstAfterChange(c, new Date(dueMs));
  if (!first && c.skipWhenDone && t.day === day && t.done) return { ring: 'khong', why: 'im-hoc-du', late };
  if (t.busyUntil > ms) return { ring: 'khong', why: 'im-dang-ban', late };
  if (!first && t.activeAt > 0 && ms - t.activeAt < ACTIVE_MS) return { ring: 'khong', why: 'im-dang-hoc', late };
  return { ring: late ? 'co-im' : 'co', why: '', late };
}

/** Câu nhắc: xoay vòng theo ngày của lần hẹn; `lines` rỗng thì 8 câu có sẵn. */
export function messageFor(cfg, due = new Date()) {
  const c = cleanConfig(cfg);
  const list = c.lines.length ? c.lines : DEFAULT_LINES;
  const d = new Date(due);
  const n = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  return list[((n % list.length) + list.length) % list.length];
}

// ---------- Nhật ký ----------
const logFile = (dataDir) => path.join(dataDir, LOG_FILE);
function parseLog(dataDir) {
  let text = '';
  try { text = fs.readFileSync(logFile(dataDir), 'utf8'); } catch { return []; }
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (isObj(r)) rows.push(r); } catch { /* dòng hỏng: bỏ */ }
  }
  return rows;
}
export function appendLog(dataDir, row) {
  const f = logFile(dataDir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const rows = parseLog(dataDir);
  const r = isObj(row) ? row : {};
  rows.push({ at: typeof r.at === 'string' ? r.at : new Date().toISOString(), due: typeof r.due === 'string' ? r.due : null, kind: r.kind === 'thu' ? 'thu' : 'lich', result: str(r.result, 40), detail: str(r.detail, 300) });
  const tmp = `${f}.${crypto.randomBytes(6).toString('hex')}.part`;
  try {
    fs.writeFileSync(tmp, rows.slice(-LOG_KEEP).map((x) => JSON.stringify(x)).join('\n') + '\n', { flag: 'wx' });
    renameAtomicSync(tmp, f);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
/** `n` dòng gần nhất, mới nhất đứng đầu. */
export function readLog(dataDir, n = 7) {
  return parseLog(dataDir).slice(-Math.max(0, n)).reverse();
}
/** ISO `due` lớn nhất trong các dòng do lịch (kind 'lich') đã xử lý; null khi chưa có. */
export function lastRung(dataDir) {
  let best = null;
  let bestMs = -Infinity;
  for (const r of parseLog(dataDir)) {
    if (r.kind !== 'lich' || typeof r.due !== 'string') continue;
    const t = new Date(r.due).getTime();
    if (Number.isFinite(t) && t > bestMs) { best = r.due; bestMs = t; }
  }
  return best;
}

/** Dấu máy và tài khoản: băm 12 ký tự từ tên máy, tài khoản, thư mục người dùng (không lộ các giá trị đó). */
export function machineId() {
  let user = '';
  try { user = os.userInfo().username; } catch { /* bỏ */ }
  let home = '';
  try { home = os.homedir(); } catch { /* bỏ */ }
  return crypto.createHash('sha256').update(`nhip-bao-thuc|${os.hostname()}|${user}|${home}`).digest('hex').slice(0, 12);
}

/** Hệ số khuếch đại theo dB: mức 100 là 1, mỗi bước 1 là 0,36 dB. */
export function gainOf(volume) {
  const v = Math.max(0, Math.min(100, Number(volume)));
  return 10 ** (((Number.isFinite(v) ? v : 55) - 100) * 0.36 / 20);
}

// ---------- Dịch vụ cho máy chủ ----------
const TEST_GAP_MS = 4000;

/** Bộ đặt lịch có thể trả boolean hoặc { ok | supported, reason }: đưa về { ok, reason }. */
function supportOf(r) {
  if (r === true) return { ok: true, reason: '' };
  if (r && typeof r === 'object') return { ok: r.ok === true || r.supported === true || r.schedulable === true, reason: String(r.reason || r.error || '') };
  return { ok: false, reason: '' };
}
const failText = (e) => String((e && e.message) || e || 'không rõ nguyên nhân').replace(/\s+/g, ' ').slice(0, 300);

/** Mở tiến trình báo thức ở chế độ thử (khi chưa có lịch Windows): tách hẳn, không cửa sổ đen. */
function spawnTestDefault({ root, dataDir }) {
  const file = path.join(root, 'tools', 'alarm.mjs');
  if (!fs.existsSync(file)) throw new HttpError(501, 'Bản này chưa có tệp báo thức (tools/alarm.mjs).');
  const child = spawnChild(process.execPath, [file, '--thu', '--data', dataDir], { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => { /* không mở được: người học thấy không có cửa sổ, "Thử lại" được */ });
  child.unref();
  return { pid: child.pid };
}

/**
 * Báo thức ở phía máy chủ. `alarm` là đối tượng có các hàm của tools/lib/alarm-task.mjs (schedulable, setTask, readTask, removeTask,
 * runTask, reconcile; tuỳ chọn ps, spawnTest). Không có `alarm` (kiểm thử, bản không có lịch) thì supported: false và không đụng
 * lịch thật. Mọi lệnh ghi chạy lần lượt (hai lần bấm cùng lúc không đặt lịch chồng nhau).
 */
export function createAlarmService({ alarm = null, dataDir, root, log = () => {}, now = Date.now, platform = process.platform, node = process.execPath } = {}) {
  let chain = Promise.resolve();
  const serial = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  let lastTestAt = 0;
  const ps = alarm && alarm.ps;

  function support() {
    if (!alarm) return { ok: false, reason: platform === 'win32' ? 'Chưa nạp được bộ đặt lịch của Windows.' : 'Báo thức hiện chỉ có trên Windows.' };
    if (typeof alarm.schedulable !== 'function') return { ok: true, reason: '' };
    try {
      const r = supportOf(alarm.schedulable({ root, dataDir, platform }));
      return r.ok ? r : { ok: false, reason: r.reason || (platform === 'win32' ? 'Bản này không đặt được lịch Windows.' : 'Báo thức hiện chỉ có trên Windows.') };
    } catch (e) { return { ok: false, reason: failText(e) }; }
  }

  /** Lần hẹn gần đây (≥ 5 phút trước, trong 3 ngày, sau lần đổi cuối) mà nhật ký không có dòng nào: người học thấy "không có ghi chép". */
  function missedOf(cfg) {
    if (!cfg.on || cfg.task.state !== 'ok' || !cfg.changedAt) return null;
    const ms = toMs(now());
    const due = lastDue(cfg, ms - 5 * 60_000);
    if (!due || due.getTime() <= new Date(cfg.changedAt).getTime() || due.getTime() < ms - 3 * 86_400_000) return null;
    const rung = lastRung(dataDir);
    return rung && new Date(rung).getTime() >= due.getTime() ? null : due.toISOString();
  }

  function view(cfg) {
    const sup = support();
    const t = readToday(dataDir);
    const nd = cfg.on && cfg.task.state === 'ok' && sup.ok ? nextDue(cfg, toMs(now()), t) : null;
    return { ok: true, supported: sup.ok, reason: sup.ok ? '' : sup.reason, platform, config: cfg, next: nd ? nd.toISOString() : null, recent: readLog(dataDir, 7), missed: missedOf(cfg) };
  }

  /** Gỡ lịch, không ném lỗi. Trả { ok, error }: ok false khi Windows từ chối hoặc không trả lời (đã ghi log). */
  async function removeQuietly(name, rootOf) {
    if (!alarm || typeof alarm.removeTask !== 'function' || !name) return { ok: true };
    let r;
    try { r = await alarm.removeTask({ name, root: rootOf || root, ps }); } catch (e) { r = { ok: false, error: failText(e) }; }
    if (r && r.ok === false) {
      const error = failText(r.error);
      log(`[nhip] không gỡ được lịch báo thức: ${error}`);
      return { ok: false, error };
    }
    return { ok: true };
  }

  /** GET. check: hỏi Windows lịch còn không, có bị tắt tay không (chậm hơn một chút: chỉ trang Cài đặt hỏi, một lần). */
  async function get({ check = false } = {}) {
    let cfg = readConfig(dataDir);
    if (check && cfg.on && cfg.task.name && support().ok && alarm && typeof alarm.readTask === 'function' && cfg.task.state !== 'other-machine' && cfg.task.state !== 'copy') {
      try {
        const r = await alarm.readTask({ root, name: cfg.task.name, ps });
        const task = { ...cfg.task };
        if (r && r.error) throw new Error(r.error); // Windows không trả lời (chậm, PowerShell hỏng): không kết luận gì, giữ trạng thái cũ
        if (!r || !r.exists) { task.state = 'error'; task.error = 'Windows không còn lịch báo thức này.'; }
        else if (r.enabled === false) { task.state = 'disabled'; task.error = null; }
        else { task.state = 'ok'; task.error = null; if (r.nextRunAt) task.nextRunAt = r.nextRunAt; }
        if (JSON.stringify(task) !== JSON.stringify(cfg.task)) cfg = writeConfig(dataDir, { ...readConfig(dataDir), task });
      } catch (e) { log(`[nhip] không đọc được lịch báo thức: ${failText(e)}`); }
    }
    return view(cfg);
  }

  /** POST /api/alarm: phần đổi từ trang. `redo: true` đặt lại lịch dù giờ không đổi (Thử lại, Bật lại, Chuyển về bản này, Bật trên máy này). */
  function post(patch) {
    if (!isObj(patch)) throw new HttpError(400, 'cần JSON cấu hình báo thức');
    return serial(async () => {
      const ms = toMs(now());
      const cfg0 = readConfig(dataDir);
      let cfg1 = mergeConfig(cfg0, patch, ms);
      const redo = patch.redo === true;
      const sup = support();
      const sig = (c) => JSON.stringify([c.on, c.times, c.days]);
      const changed = sig(cfg0) !== sig(cfg1);
      if (cfg1.on && !sup.ok) {
        cfg1 = { ...cfg1, on: false, task: { ...cfg1.task, state: 'none', error: sup.reason || 'Báo thức chưa đặt được trên máy này.' } };
      } else if (cfg1.on && sup.ok && (redo || changed)) {
        if (redo && (cfg0.task.state === 'copy' || cfg0.task.state === 'other-machine')) await removeQuietly(cfg0.task.name, cfg0.task.root);
        let res;
        try { res = await alarm.setTask({ root, node, cfg: cfg1, ps, now: ms }); } catch (e) { res = { ok: false, error: failText(e) }; }
        if (res && res.ok) {
          cfg1 = { ...cfg1, machine: machineId(), task: { name: String(res.name || ''), root, fingerprint: String(res.fingerprint || ''), state: 'ok', error: null, nextRunAt: res.nextRunAt || null } };
        } else {
          // Windows có thể đã nhận lịch rồi mới báo lỗi (đọc lại không thấy lần chạy tới): gỡ cả lịch vừa đặt, không để mồ côi
          if (cfg0.task.name && cfg0.task.state === 'ok') await removeQuietly(cfg0.task.name, cfg0.task.root);
          if (res && res.name && res.name !== cfg0.task.name) await removeQuietly(res.name, root);
          cfg1 = { ...cfg1, on: false, task: { ...cfg1.task, name: '', fingerprint: '', state: 'error', error: failText(res && res.error), nextRunAt: null } };
        }
      } else if (!cfg1.on && sup.ok) {
        const canRemove = cfg0.task.state === 'ok' || cfg0.task.state === 'disabled' || cfg0.task.state === 'error';
        if (cfg0.on || (cfg0.task.name && canRemove)) {
          const gone = canRemove ? await removeQuietly(cfg0.task.name, cfg0.task.root) : { ok: true };
          // Gỡ không được thì giữ tên lịch để start() và lần tắt sau thử lại.
          cfg1 = gone.ok
            ? { ...cfg1, task: { name: '', root: '', fingerprint: '', state: 'none', error: null, nextRunAt: null } }
            : { ...cfg1, task: { ...cfg0.task, state: 'error', error: `Chưa gỡ được lịch trong Windows (${gone.error.replace(/[.。]+$/, '')}). Lịch này không reo vì báo thức đã tắt, Nhịp sẽ thử gỡ lại.`, nextRunAt: null } };
        }
      }
      return view(writeConfig(dataDir, cfg1));
    });
  }

  /** POST /api/alarm/test: có lịch thì dấu thử + chạy lịch (thử cả chuỗi), chưa có thì chạy thẳng. */
  function test() {
    return serial(async () => {
      const sup = support();
      if (!sup.ok) throw new HttpError(409, sup.reason || 'Báo thức chưa dùng được trên máy này.');
      const ms = toMs(now());
      try {
        const lock = JSON.parse(fs.readFileSync(path.join(dataDir, LOCK_NAME), 'utf8'));
        if (Number(lock.at) && ms - Number(lock.at) < LOCK_STALE_MS) throw new HttpError(409, 'Báo thức đang reo.');
      } catch (e) { if (e instanceof HttpError) throw e; }
      if (ms - lastTestAt < TEST_GAP_MS) throw new HttpError(429, 'Vừa bấm xong, chờ vài giây rồi thử lại.');
      lastTestAt = ms;
      const cfg = readConfig(dataDir);
      if (cfg.on && cfg.task.state === 'ok' && cfg.task.name && typeof alarm.runTask === 'function') {
        putTest(dataDir, ms);
        let r = null;
        try { r = await alarm.runTask({ name: cfg.task.name, ps }); } catch (e) { r = { ok: false, error: failText(e) }; }
        if (r && r.ok !== false) return { ok: true, mode: 'lich' };
        fs.rmSync(path.join(dataDir, TEST_NAME), { force: true });
        log(`[nhip] chạy lịch báo thức không được, chạy thẳng: ${failText(r && r.error)}`);
      }
      const spawnTest = typeof alarm.spawnTest === 'function' ? alarm.spawnTest : spawnTestDefault;
      spawnTest({ root, dataDir, node });
      return { ok: true, mode: 'thang' };
    });
  }

  /** POST /api/alarm/skip: { day } hoặc { day: null }. Chỉ nhận hôm qua tới ngày kia (theo giờ máy). */
  function skip(body) {
    if (!isObj(body) || !('day' in body)) throw new HttpError(400, 'cần { day }');
    return serial(async () => {
      const ms = toMs(now());
      let day = null;
      if (body.day !== null) {
        day = validDay(body.day);
        const near = (off) => dayOf(new Date(ms + off * 86_400_000));
        if (!day || day < near(-1) || day > near(2)) throw new HttpError(400, 'ngày không hợp lệ');
      }
      const cfg = readConfig(dataDir);
      return view(writeConfig(dataDir, { ...cfg, skipDay: day }));
    });
  }

  /** POST /api/alarm/today: tin từ trang (ghi tệp nhỏ, không chờ hàng đợi). */
  function today(body) {
    if (!isObj(body)) throw new HttpError(400, 'cần JSON');
    writeToday(dataDir, body, toMs(now()));
    return { ok: true };
  }

  /** Lúc Nhịp khởi động: so cấu hình với lịch thật (luật 16–19). Máy khác (dữ liệu chép sang) thì để tắt và hỏi. */
  function start() {
    return serial(async () => {
      if (!support().ok || !alarm) return;
      let cfg = readConfig(dataDir);
      const me = machineId();
      if (cfg.machine && cfg.machine !== me) {
        if (cfg.on || cfg.task.state !== 'other-machine') writeConfig(dataDir, { ...cfg, on: false, task: { ...cfg.task, state: 'other-machine', error: null, nextRunAt: null } });
        return;
      }
      if (!cfg.on && !cfg.task.name) return;
      if (typeof alarm.reconcile !== 'function') return;
      if (!cfg.machine) cfg = { ...cfg, machine: me };
      let task = null;
      try { task = await alarm.reconcile({ root, dataDir, node, cfg, ps, now: toMs(now()) }); } catch (e) { log(`[nhip] không đối chiếu được lịch báo thức: ${failText(e)}`); }
      const fresh = readConfig(dataDir);
      const next = { ...fresh, machine: fresh.machine || me };
      if (isObj(task)) next.task = cleanConfig({ task }).task;
      if (JSON.stringify(next) !== JSON.stringify(fresh)) writeConfig(dataDir, next);
    });
  }

  return { support, get, post, test, skip, today, start };
}
