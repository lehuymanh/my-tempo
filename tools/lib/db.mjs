/**
 * Dữ liệu học trong SQLite (`node:sqlite`, Node ≥ 22.13, WAL): importState, applyOps (1 giao dịch), assembleState, backupTo, exportState.
 * Nhật ký ôn không giới hạn phía máy chủ (`assembleState` trả `logWindow` lượt cuối); nội dung lớp vẫn nằm ở content/ → data/content.js.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { renameAtomicSync } from './fs-atomic.mjs';
import { createRequire } from 'node:module';
import path from 'node:path';

let sqlite = null;
const require = createRequire(import.meta.url);
/** Nạp node:sqlite; Node quá cũ thì ném lỗi tiếng Việt dễ hiểu. */
export async function loadSqlite() {
  if (sqlite) return sqlite;
  try { sqlite = await import('node:sqlite'); } catch {
    throw new Error(`Node ${process.version} chưa có SQLite (node:sqlite). Cài Node 24 LTS từ https://nodejs.org rồi chạy lại.`);
  }
  return sqlite;
}
function getDatabaseSync() {
  if (sqlite && sqlite.DatabaseSync) return sqlite.DatabaseSync;
  const mod = require('node:sqlite');
  sqlite = mod;
  return mod.DatabaseSync;
}

export const COLLS = ['sessions', 'vocab', 'exercises', 'dictations', 'notes'];
export const META_KEYS = ['version', 'meta', 'settings', 'contentSync', 'contentIgnore', 'knownWords'];
export const LOG_WINDOW = 5000;
const J = JSON.stringify;
const hasTable = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL CHECK (json_valid(value))) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, status TEXT NOT NULL, content_id TEXT, pos INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS sessions_date ON sessions(date);
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY, session_id TEXT, date TEXT NOT NULL, due TEXT, is_new INTEGER NOT NULL, pos INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS cards_queue ON cards(is_new, due);
CREATE INDEX IF NOT EXISTS cards_session ON cards(session_id);
CREATE TABLE IF NOT EXISTS exercises (
  id TEXT PRIMARY KEY, session_id TEXT, date TEXT NOT NULL, status TEXT NOT NULL, due_date TEXT, done_at TEXT,
  kind TEXT, scope TEXT, pos INTEGER NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS exercises_session ON exercises(session_id);
CREATE INDEX IF NOT EXISTS exercises_todo ON exercises(status, due_date);
CREATE TABLE IF NOT EXISTS dictations (
  id TEXT PRIMARY KEY, session_id TEXT, pos INTEGER NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS dictations_session ON dictations(session_id);
CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, kind TEXT NOT NULL, pos INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS notes_date ON notes(date);
CREATE TABLE IF NOT EXISTS mistakes (
  id TEXT PRIMARY KEY, exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE, n INTEGER NOT NULL,
  qid TEXT, error_type TEXT, fixed INTEGER NOT NULL DEFAULT 0, confident INTEGER NOT NULL DEFAULT 0, at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data)));
CREATE INDEX IF NOT EXISTS mistakes_open ON mistakes(fixed, error_type);
CREATE TABLE IF NOT EXISTS review_log (
  id INTEGER PRIMARY KEY, t INTEGER NOT NULL, card_id TEXT NOT NULL, grade INTEGER NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)), UNIQUE (t, card_id, grade));
CREATE INDEX IF NOT EXISTS review_log_card ON review_log(card_id, t);
CREATE TABLE IF NOT EXISTS daily (date TEXT PRIMARY KEY, data TEXT NOT NULL CHECK (json_valid(data))) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, added_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS changes (rev INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, client TEXT, coll TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL);
`;

/**
 * Cột bắt buộc của từng bảng Nhịp, đọc thẳng từ SCHEMA (CSDL tạm trong bộ nhớ) nên không thể lệch SCHEMA.
 * → { bảng: [cột…] }; kèm tên các chỉ mục của Nhịp (để tránh trùng khi đổi tên bảng cũ).
 */
let schemaInfo = null;
function readSchema() {
  if (schemaInfo) return schemaInfo;
  const m = new (getDatabaseSync())(':memory:');
  try {
    m.exec(SCHEMA);
    const columns = {};
    for (const { name } of m.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
      columns[name] = m.prepare('SELECT name FROM pragma_table_info(?)').all(name).map((r) => r.name);
    }
    const indexes = m.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL").all().map((r) => r.name);
    schemaInfo = { columns, indexes: new Set(indexes) };
  } finally { m.close(); }
  return schemaInfo;
}
export const requiredColumns = () => readSchema().columns;

const stamp = () => new Date().toISOString().replace(/\D/g, '').slice(0, 14);

/**
 * nhip.db có thể do ứng dụng khác (vd. MyTempo) tạo trước, bảng trùng tên nhưng khác cột: CREATE TABLE IF NOT EXISTS
 * bỏ qua rồi CREATE INDEX báo "no such column". Với mỗi bảng thiếu cột: đổi tên thành <bảng>_cu_<ngày giờ> (không xoá
 * dữ liệu), tạo bảng Nhịp mới, chép lại các dòng có data JSON hợp lệ và có id. Một giao dịch; lỗi thì không đổi gì.
 * Trả về [{ table, backup, copied, total }] (rỗng nếu không có gì lệch).
 */
function healSchema(db) {
  const { columns, indexes } = readSchema();
  const findDrift = () => Object.keys(columns).filter((t) => hasTable(db, t)
    && !columns[t].every((c) => db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(t, c)));
  if (!findDrift().length) return [];
  const ts = stamp();
  const report = [];
  // Đổi tên bảng cha (exercises) không được kéo khoá ngoại của bảng con sang tên cũ
  db.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;');
  db.exec('BEGIN IMMEDIATE');
  try {
    // Tính lại trong giao dịch: tiến trình khác mở cùng lúc có thể đã nâng cấp xong (tránh sao lưu thừa _cu_…_2)
    const drift = findDrift();
    if (!drift.length) { db.exec('COMMIT'); return []; }
    const olds = {};
    for (const t of drift) {
      let backup = `${t}_cu_${ts}`;
      for (let i = 2; hasTable(db, backup); i++) backup = `${t}_cu_${ts}_${i}`;
      // Tên chỉ mục đi theo bảng khi đổi tên: chỉ mục cũ trùng tên chỉ mục Nhịp thì bỏ (dữ liệu vẫn nguyên ở bảng sao lưu)
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND sql IS NOT NULL AND tbl_name = ?").all(t)) {
        if (indexes.has(name)) db.exec(`DROP INDEX "${name}"`);
      }
      db.exec(`ALTER TABLE "${t}" RENAME TO "${backup}"`);
      olds[t] = backup;
    }
    db.exec(SCHEMA);
    const st = prepare(db);
    for (const t of drift) {
      // meta, daily là WITHOUT ROWID: không có cột rowid để sắp xếp
      const noRowid = /WITHOUT\s+ROWID/i.test(db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(olds[t])?.sql || '');
      const rows = db.prepare(`SELECT * FROM "${olds[t]}"${noRowid ? '' : ' ORDER BY rowid'}`).all();
      let copied = 0;
      const coll = Object.keys(TABLE).find((k) => TABLE[k] === t);
      if (coll) {
        rows.forEach((r, i) => {
          let rec; try { rec = JSON.parse(r.data); } catch { return; }
          if (!rec || typeof rec !== 'object' || Array.isArray(rec) || rec.id == null || rec.id === '') return;
          // Bảng cũ có cột riêng thì bù vào chỗ bản ghi thiếu (notes MyTempo: kind, updated_at → date)
          if (t === 'notes') rec = { ...rec, date: rec.date || str(r.updated_at)?.slice(0, 10) || '', kind: rec.kind || r.kind || 'note' };
          try { PUT[coll](st, rec, Number.isInteger(r.pos) ? r.pos : i); copied++; } catch { /* dòng hỏng ở lại bản sao lưu */ }
        });
      } else {
        // Bảng không có hàm put: chép các cột chung, dòng vi phạm ràng buộc bị bỏ qua
        const common = columns[t].filter((c) => db.prepare('SELECT 1 FROM pragma_table_info(?) WHERE name = ?').get(olds[t], c));
        if (common.length) {
          const list = common.map((c) => `"${c}"`).join(', ');
          db.exec(`INSERT OR IGNORE INTO "${t}" (${list}) SELECT ${list} FROM "${olds[t]}"`);
          copied = db.prepare(`SELECT count(*) AS n FROM "${t}"`).get().n;
        }
      }
      report.push({ table: t, backup: olds[t], copied, total: rows.length });
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* đã huỷ */ }
    throw err;
  } finally { db.exec('PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;'); }
  return report;
}

export async function openDb(file, { readOnly = false } = {}) {
  const { DatabaseSync } = await loadSqlite();
  if (!readOnly) fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file, readOnly ? { readOnly: true } : {});
  let migrated = [];
  try {
    if (!readOnly) {
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
      migrated = healSchema(db);
      db.exec(SCHEMA);
    } else db.exec('PRAGMA busy_timeout = 3000;'); // chỉ đọc (MCP): không bao giờ nâng cấp bảng
  } catch (err) {
    try { db.close(); } catch { /* đã đóng */ }
    throw new Error(`Không mở được cơ sở dữ liệu ${file}: ${err.message}`);
  }
  for (const m of migrated) console.warn(`Đã nâng cấp bảng ${m.table} cũ (lưu bản gốc ở ${m.backup}; chép ${m.copied}/${m.total} dòng)`);
  return { db, st: readOnly ? null : prepare(db), file, migrated };
}

function prepare(db) {
  const up = (table, cols) => db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
    ON CONFLICT(${cols[0]}) DO UPDATE SET ${cols.slice(1).filter((c) => c !== 'pos').map((c) => `${c} = excluded.${c}`).join(', ')}`);
  return {
    meta: up('meta', ['key', 'value']),
    session: up('sessions', ['id', 'date', 'status', 'content_id', 'pos', 'data']),
    card: up('cards', ['id', 'session_id', 'date', 'due', 'is_new', 'pos', 'data']),
    exercise: up('exercises', ['id', 'session_id', 'date', 'status', 'due_date', 'done_at', 'kind', 'scope', 'pos', 'data']),
    dictation: up('dictations', ['id', 'session_id', 'pos', 'data']),
    note: up('notes', ['id', 'date', 'kind', 'pos', 'data']),
    daily: up('daily', ['date', 'data']),
    delMistakes: db.prepare('DELETE FROM mistakes WHERE exercise_id = ?'),
    mistake: db.prepare('INSERT OR REPLACE INTO mistakes (id, exercise_id, n, qid, error_type, fixed, confident, at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    log: db.prepare('INSERT OR IGNORE INTO review_log (t, card_id, grade, data) VALUES (?, ?, ?, ?)'),
    del: Object.fromEntries(Object.values(TABLE).map((t) => [t, db.prepare(`DELETE FROM ${t} WHERE id = ?`)])),
    nextPos: Object.fromEntries(Object.values(TABLE).map((t) => [t, db.prepare(`SELECT coalesce(max(pos), -1) + 1 AS p FROM ${t}`)])),
    change: db.prepare('INSERT INTO changes (at, client, coll, id, op) VALUES (?, ?, ?, ?, ?)'),
    // "Đã biết" (hoặc cả CSDL, qua import) được phiên khác ghi sau một rev
    knownSince: db.prepare("SELECT 1 FROM changes WHERE rev > ? AND client IS NOT ? AND (op = 'import' OR (coll = 'meta' AND id = 'knownWords')) LIMIT 1"),
    rev: db.prepare('SELECT coalesce(max(rev), 0) AS rev FROM changes'),
  };
}

const TABLE = { sessions: 'sessions', vocab: 'cards', exercises: 'exercises', dictations: 'dictations', notes: 'notes' };
const str = (v) => (v == null ? null : String(v));
// Mã lỗi 409 của applyOps; js/core/remote.js nhận đúng mã này để gộp rồi gửi lại
export const KNOWN_CONFLICT = 'knownWords-conflict';
const isKnownPut = (o) => !!o && o.op === 'put' && o.coll === 'meta' && o.id === 'knownWords';
// Lỗi do dữ liệu gửi lên (máy chủ trả 400 kèm lời này), khác lỗi của máy chủ (500)
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const list = (v) => { if (v == null) return []; if (!Array.isArray(v)) throw bad('values phải là mảng'); return v; };
function need(rec, coll) {
  if (!rec || typeof rec !== 'object' || rec.id == null || rec.id === '') throw bad(`bản ghi ${coll} thiếu id`);
}
function putSession(st, s, pos) { need(s, 'sessions'); st.session.run(String(s.id), str(s.date) || '', str(s.status) || 'planned', str(s.contentId), pos, J(s)); }
function putCard(st, c, pos) {
  need(c, 'vocab');
  const srs = c.srs || {};
  const isNew = !c.srs || (!srs.reps && !srs.last) ? 1 : 0;
  st.card.run(String(c.id), str(c.sessionId), str(c.date) || '', str(srs.due), isNew, pos, J(c));
}
function putExercise(st, e, pos) {
  need(e, 'exercises');
  st.exercise.run(String(e.id), str(e.sessionId), str(e.date) || '', str(e.status) || 'todo', str(e.dueDate), str(e.doneAt), str(e.kind), str(e.scope ?? ''), pos, J(e));
  // Bản sao lỗi sai để truy vấn nhanh (AI/MCP: lỗi chưa sửa theo loại); bản chính vẫn nằm trong data
  st.delMistakes.run(String(e.id));
  (Array.isArray(e.mistakes) ? e.mistakes : []).forEach((m, n) => {
    if (!m || typeof m !== 'object') return;
    st.mistake.run(str(m.id) || `${e.id}#${n}`, String(e.id), n, str(m.qid), str(m.errorType), m.fixed ? 1 : 0, m.confident ? 1 : 0, str(m.at || m.date), J(m));
  });
}
function putDictation(st, d, pos) { need(d, 'dictations'); st.dictation.run(String(d.id), str(d.sessionId), pos, J(d)); }
function putNote(st, n, pos) { need(n, 'notes'); st.note.run(String(n.id), str(n.date) || '', str(n.kind) || 'note', pos, J(n)); }
const PUT = { sessions: putSession, vocab: putCard, exercises: putExercise, dictations: putDictation, notes: putNote };
const putLog = (st, r) => { if (r && typeof r === 'object' && r.t != null && r.c != null) st.log.run(Number(r.t), String(r.c), Number(r.g) || 0, J(r)); };

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (err) { try { db.exec('ROLLBACK'); } catch { /* đã huỷ */ } throw err; }
}

export const currentRev = (h) => h.st.rev.get().rev;
export function isEmpty(h) {
  return !h.db.prepare('SELECT 1 FROM meta LIMIT 1').get();
}

/** Thay toàn bộ dữ liệu học bằng `state` (hình TA.store), kể cả nhật ký ôn (lấy từ state.reviewLog). */
export function importState(h, state, { client = 'import' } = {}) {
  if (!state || typeof state !== 'object') throw new Error('dữ liệu nhập không phải đối tượng');
  const { db, st } = h;
  return tx(db, () => {
    for (const t of ['mistakes', 'exercises', 'cards', 'sessions', 'dictations', 'notes', 'daily', 'meta', 'review_log']) db.exec(`DELETE FROM ${t}`);
    for (const k of META_KEYS) st.meta.run(k, J(state[k] ?? null));
    let n = 0;
    for (const coll of COLLS) (Array.isArray(state[coll]) ? state[coll] : []).forEach((r, i) => { PUT[coll](st, r, i); n++; });
    for (const r of Array.isArray(state.reviewLog) ? state.reviewLog : []) putLog(st, r);
    for (const [d, v] of Object.entries(state.daily || {})) st.daily.run(d, J(v ?? {}));
    st.change.run(Date.now(), client, '*', '*', 'import');
    return n;
  });
}

/**
 * ops: [{ op: 'put', coll: 'sessions'|'vocab'|'exercises'|'dictations'|'notes', id, value } | { op: 'put', coll: 'meta'|'daily', id, value }
 *       | { op: 'del', coll: 'sessions'|'vocab'|'exercises'|'dictations'|'notes', id } | { op: 'append', coll: 'reviewLog', values: [...] }
 *       | { op: 'del', coll: 'reviewLog', id: 't|c' }
 *       | { op: 'setLog', coll: 'reviewLog', values: [...] }]   (setLog: bỏ lượt ôn của thẻ đã xoá, thêm lượt còn thiếu)
 * Mỗi thao tác ghi một dòng vào bảng `changes` (coll, id, op) để tab khác biết có thay đổi.
 * baseRev: rev mà bên gửi đã thấy. Gói có ghi meta knownWords mà phiên khác đã ghi vùng này sau baseRev thì ném lỗi 409
 * và không ghi gì (vùng này ghi cả khối, ghi đè là mất từ).
 */
export function applyOps(h, ops, client = null, { baseRev = null } = {}) {
  if (!Array.isArray(ops)) throw bad('ops phải là mảng');
  const { db, st } = h;
  return tx(db, () => {
    const now = Date.now();
    if (Number.isFinite(baseRev) && ops.some(isKnownPut) && st.knownSince.get(baseRev, client ?? '')) {
      throw Object.assign(new Error('danh sách "Đã biết" vừa được sửa ở cửa sổ khác'), { status: 409, body: { code: KNOWN_CONFLICT } });
    }
    for (const o of ops) {
      if (!o || typeof o !== 'object') throw bad('thao tác không hợp lệ');
      // coll chỉ là khoá riêng của TABLE ("__proto__", "toString"… không thành tên bảng trong câu SQL)
      if (o.op === 'put' && own(PUT, o.coll)) {
        const table = TABLE[o.coll];
        const exists = db.prepare(`SELECT pos FROM ${table} WHERE id = ?`).get(String(o.value && o.value.id));
        PUT[o.coll](st, o.value, exists ? exists.pos : st.nextPos[table].get().p);
      } else if (o.op === 'put' && o.coll === 'meta') {
        if (!META_KEYS.includes(o.id)) throw bad(`khoá meta lạ: ${o.id}`);
        st.meta.run(o.id, J(o.value ?? null));
      } else if (o.op === 'put' && o.coll === 'daily') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(o.id))) throw bad(`ngày lạ: ${o.id}`);
        st.daily.run(String(o.id), J(o.value ?? {}));
      } else if (o.op === 'del' && o.coll === 'reviewLog') { // hoàn tác một lượt chấm nhầm: id "thời điểm|thẻ"
        const m = /^(\d+)\|(.+)$/.exec(String(o.id));
        if (!m) throw bad(`lượt ôn lạ: ${String(o.id).slice(0, 60)}`);
        db.prepare('DELETE FROM review_log WHERE t = ? AND card_id = ?').run(Number(m[1]), m[2]);
      } else if (o.op === 'del' && own(TABLE, o.coll)) {
        st.del[TABLE[o.coll]].run(String(o.id));
      } else if (o.op === 'del' && o.coll === 'daily') {
        db.prepare('DELETE FROM daily WHERE date = ?').run(String(o.id));
      } else if (o.op === 'append' && o.coll === 'reviewLog') {
        for (const r of list(o.values)) putLog(st, r);
      } else if (o.op === 'setLog' && o.coll === 'reviewLog') {
        db.exec('DELETE FROM review_log WHERE card_id NOT IN (SELECT id FROM cards)');
        for (const r of list(o.values)) putLog(st, r);
      } else throw bad(`thao tác không hỗ trợ: ${String(o.op).slice(0, 40)} ${String(o.coll).slice(0, 40)}`);
      st.change.run(now, client, String(o.coll), String(o.id ?? ''), String(o.op));
    }
    return st.rev.get().rev;
  });
}

/** Chuỗi JSON đúng hình TA.store; nối chuỗi `data` sẵn có (không JSON.parse từng dòng). */
export function assembleState(h, { logWindow = LOG_WINDOW } = {}) {
  const { db } = h;
  const meta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]));
  // CSDL cũ mở chỉ đọc (MCP) chưa có bảng của bản mới (vd. dictations, notes): coi là trống
  const has = (table) => hasTable(db, table);
  const col = (table) => (has(table) ? db.prepare(`SELECT data FROM ${table} ORDER BY pos, rowid`).all().map((r) => r.data).join(',') : '');
  // Đúng thứ tự ghi (như mảng reviewLog của ứng dụng), `logWindow` lượt cuối
  const log = db.prepare(`SELECT data FROM (SELECT id, data FROM review_log ORDER BY id DESC LIMIT ?) ORDER BY id`).all(logWindow).map((r) => r.data).join(',');
  const daily = db.prepare('SELECT date, data FROM daily ORDER BY date').all().map((r) => `${J(r.date)}:${r.data}`).join(',');
  const rev = h.st ? currentRev(h) : db.prepare('SELECT coalesce(max(rev), 0) AS rev FROM changes').get().rev;
  // Khoá meta ghép tay từng cái: thiếu ở đây thì ghi được nhưng tải lại trang là mất. CSDL cũ (hay importState ghi 'null') → rỗng.
  const knownWords = meta.knownWords && meta.knownWords !== 'null' ? meta.knownWords : '{"words":{}}';
  const body = `{"version":${meta.version ?? 'null'},"meta":${meta.meta ?? '{}'},"settings":${meta.settings ?? '{}'},`
    + `"sessions":[${col('sessions')}],"vocab":[${col('cards')}],"exercises":[${col('exercises')}],"dictations":[${col('dictations')}],"notes":[${col('notes')}],`
    + `"reviewLog":[${log}],"daily":{${daily}},"contentSync":${meta.contentSync ?? 'null'},"contentIgnore":${meta.contentIgnore ?? '[]'},"knownWords":${knownWords}}`;
  return { rev, body };
}

/**
 * Bản sao lưu nhất quán (chạy được khi WAL đang mở). VACUUM INTO vào tệp tạm cùng thư mục rồi đổi tên đè lên `dest`:
 * lỗi giữa chừng (ổ đầy…) thì bản cũ ở `dest` còn nguyên, không để lại tệp ghi dở; lỗi được ném ra cho nơi gọi.
 */
export function backupTo(h, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // Tên tạm ngắn: SQLite (khác fs của Node) không mở được đường dẫn quá ~260 ký tự trên Windows (du-lieu/ nằm sâu)
  const tmp = path.join(path.dirname(dest), `.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    h.db.exec(`VACUUM INTO '${String(tmp).replace(/'/g, "''")}'`);
    renameAtomicSync(tmp, dest);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
  return dest;
}

/** JSON cùng định dạng "Xuất sao lưu" của ứng dụng (mở lại được bằng bản file://), kèm toàn bộ nhật ký ôn. */
export function exportState(h) {
  const data = JSON.parse(assembleState(h, { logWindow: 1e9 }).body);
  return { app: 'nhip-toeic', schema: data.version, exportedAt: new Date().toISOString(), source: 'sqlite', data };
}

// ---------- Chép chính tả cho AI ----------
/** Câu chép từ mức này là xong: cùng ngưỡng PASS với TA.dictations.dueSegments (js/domain/dictations.js); test canh lệch. */
const DICTATION_PASS = 0.95;
const RECENT_DAYS = 30;
const HARDEST_MAX = 5;
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const pad2 = (n) => String(n).padStart(2, '0');
/** Hôm nay theo giờ máy (ngày thẻ, ngày chép trong ứng dụng cũng là giờ máy), không phải UTC. */
export const localISO = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * Tóm tắt chép chính tả từ bảng dictations (hình bản ghi: js/domain/dictations.js). Không ghi chú, không người nói, không mốc,
 * không đường dẫn tệp. { total (bài), practiced (bài đã chép ≥ 1 câu), segments, practicedSegments, dueToday (câu đến hạn chép
 * lại; null khi chưa có hàm dueSegments), recent { days, segments, avgScore (0–1, điểm lần chép gần nhất của các câu chép
 * trong `days` ngày tính đến `today`; null nếu chưa có) }, hardest (≤ 5 câu đã chép mà chưa xong, điểm cao nhất thấp nhất trước:
 * { dictation, segment, text, best, last, tries, wrong }) }.
 * dueSegments(state, today): hàm TA.dictations.dueSegments của ứng dụng (do nơi gọi nạp bằng domain-loader), để "đến hạn" chỉ
 * có một định nghĩa; db.mjs không tự nạp mã ứng dụng.
 */
function dictationInsights(db, { today, limit, dueSegments }) {
  const recs = hasTable(db, 'dictations')
    ? db.prepare('SELECT data FROM dictations ORDER BY pos, rowid').all().map((r) => { try { return JSON.parse(r.data); } catch { return null; } }).filter(isObj)
    : [];
  const out = { total: recs.length, practiced: 0, segments: 0, practicedSegments: 0, dueToday: recs.length ? null : 0, recent: { days: RECENT_DAYS, segments: 0, avgScore: null }, hardest: [] };
  const since = Date.parse(`${today}T00:00:00`) - (RECENT_DAYS - 1) * 86400000;
  let sum = 0;
  const hard = [];
  for (const d of recs) {
    const segs = Array.isArray(d.segments) ? d.segments.filter(isObj) : [];
    const progress = isObj(d.progress) ? d.progress : {};
    const overrides = isObj(d.overrides) ? d.overrides : {};
    out.segments += segs.length;
    let did = 0;
    for (const s of segs) {
      const p = progress[s.i];
      if (!isObj(p) || !(p.tries > 0)) continue;
      did++;
      const best = typeof p.best === 'number' ? p.best : 0;
      const last = typeof p.last === 'number' ? p.last : 0;
      if (typeof p.lastAt === 'string' && Date.parse(p.lastAt) >= since) { out.recent.segments++; sum += last; }
      if (best < DICTATION_PASS) {
        const ov = overrides[s.i];
        const text = isObj(ov) && typeof ov.text === 'string' && ov.text.trim() ? ov.text : s.text; // chữ người học đã sửa là chữ họ được chấm theo
        hard.push({ dictation: d.title || d.id, segment: s.i, text: clip(text, 200), best, last, tries: p.tries, wrong: (Array.isArray(p.wrong) ? p.wrong : []).filter((w) => typeof w === 'string').slice(0, 10) });
      }
    }
    out.practicedSegments += did;
    if (did) out.practiced++;
  }
  if (out.recent.segments) out.recent.avgScore = Math.round((sum / out.recent.segments) * 100) / 100;
  hard.sort((a, b) => a.best - b.best || b.tries - a.tries || a.last - b.last || String(a.dictation).localeCompare(String(b.dictation)) || a.segment - b.segment);
  out.hardest = hard.slice(0, Math.max(1, Math.min(limit, HARDEST_MAX)));
  if (recs.length && typeof dueSegments === 'function') {
    try { out.dueToday = dueSegments({ dictations: recs }, today).length; } catch { out.dueToday = null; }
  }
  return out;
}

/**
 * Tổng hợp lỗi sai, thẻ khó và chép chính tả cho AI (MCP, chỉ đọc): không có ghi chú, không có tên người học.
 * { mistakesByType, recentMistakes (≤ limit), hardCards (nhiều lần quên nhất), reviews30d, dueToday, dictations }
 * (`dictations`: xem dictationInsights). today: ngày theo giờ máy (mặc định hôm nay); dueSegments: xem dictationInsights.
 */
export function learnerInsights(h, { limit = 30, today = localISO(), dueSegments = null } = {}) {
  const { db } = h;
  const byType = db.prepare(`SELECT coalesce(error_type, 'khac') AS type, count(*) AS n FROM mistakes WHERE fixed = 0 GROUP BY 1 ORDER BY n DESC`).all();
  const recent = db.prepare(`SELECT m.data AS m, e.data AS e FROM mistakes m JOIN exercises e ON e.id = m.exercise_id WHERE m.fixed = 0 ORDER BY m.rowid DESC LIMIT ?`).all(limit)
    .map((r) => {
      const m = JSON.parse(r.m), e = JSON.parse(r.e);
      return { exercise: e.title || e.id, part: e.scope ?? null, qid: m.qid ?? null, question: m.q ?? m.prompt ?? null, chosen: m.chosen ?? null, answer: m.answer ?? null, errorType: m.errorType ?? null, confident: !!m.confident };
    });
  const hard = db.prepare(`SELECT data FROM cards ORDER BY json_extract(data, '$.srs.lapses') DESC LIMIT ?`).all(Math.min(limit, 20))
    .map((r) => JSON.parse(r.data)).filter((c) => c.srs && c.srs.lapses > 0)
    .map((c) => ({ word: c.word, meaning: c.meaning, lapses: c.srs.lapses, due: c.srs.due }));
  const since = Date.now() - 30 * 86400000;
  const rv = db.prepare('SELECT count(*) AS n, sum(CASE WHEN grade > 1 THEN 1 ELSE 0 END) AS ok FROM review_log WHERE t >= ?').get(since);
  const due = db.prepare('SELECT count(*) AS n FROM cards WHERE is_new = 0 AND due <= ?').get(today);
  return {
    mistakesByType: byType, recentMistakes: recent, hardCards: hard, reviews30d: { total: rv.n, remembered: rv.ok || 0 }, dueToday: due.n,
    dictations: dictationInsights(db, { today, limit, dueSegments }),
  };
}

/**
 * Tóm tắt Nói & Viết từ CSDL riêng của bộ máy engine (`du-lieu/noi-viet/toeic.sqlite3`) ở chế độ chỉ đọc.
 * An toàn với CSDL cũ thiếu bảng/cột và luôn đóng kết nối trong `finally` (tránh khoá tệp trên Windows).
 */
export function swInsights(swDbPath, { today = localISO() } = {}) {
  if (!swDbPath || !fs.existsSync(swDbPath)) return { available: false };
  let DatabaseSync;
  try { DatabaseSync = getDatabaseSync(); } catch { return { available: false }; }

  let swDb;
  try {
    swDb = new DatabaseSync(swDbPath, { readOnly: true });
    swDb.exec('PRAGMA busy_timeout = 3000;');
    const hasSp = hasTable(swDb, 'sessions');
    const hasWr = hasTable(swDb, 'writing_sessions');
    if (!hasSp && !hasWr) return { available: false };

    const since7 = Date.parse(`${today}T00:00:00`) - 6 * 86400000;
    const countRecent = (rows) => rows.filter((r) => typeof r.created_at === 'string' && Date.parse(r.created_at) >= since7).length;

    let speaking = { total: 0, graded: 0, recent7d: 0, latest: null };
    if (hasSp) {
      const hasSpSum = hasTable(swDb, 'session_summaries');
      const spCols = new Set(swDb.prepare('PRAGMA table_info(sessions)').all().map((r) => r.name));
      const total = swDb.prepare('SELECT count(*) AS n FROM sessions').get().n || 0;
      const graded = hasSpSum
        ? (swDb.prepare("SELECT count(DISTINCT s.id) AS n FROM sessions s LEFT JOIN session_summaries ss ON ss.session_id = s.id WHERE s.status = 'graded' OR ss.session_id IS NOT NULL").get().n || 0)
        : (swDb.prepare("SELECT count(*) AS n FROM sessions WHERE status = 'graded'").get().n || 0);
      const recent7d = countRecent(swDb.prepare('SELECT created_at FROM sessions').all());
      let latest = null;
      if (hasSpSum) {
        const titleExpr = spCols.has('exam_title') ? 'coalesce(s.exam_title, s.test_id)' : 's.test_id';
        const row = swDb.prepare(
          `SELECT s.id, ${titleExpr} AS exam_title, ss.raw_total, ss.scaled_low, ss.scaled_high, coalesce(ss.created_at, s.created_at) AS created_at `
          + 'FROM session_summaries ss JOIN sessions s ON s.id = ss.session_id '
          + 'ORDER BY coalesce(ss.created_at, s.created_at) DESC, s.id DESC LIMIT 1'
        ).get();
        if (row) {
          latest = {
            id: row.id,
            examTitle: row.exam_title || '',
            raw_total: Number(row.raw_total),
            scaled_low: Number(row.scaled_low),
            scaled_high: Number(row.scaled_high),
            created_at: row.created_at || '',
          };
        }
      }
      speaking = { total, graded, recent7d, latest };
    }

    let writing = { total: 0, graded: 0, recent7d: 0, latest: null };
    if (hasWr) {
      const hasWrSum = hasTable(swDb, 'writing_summaries');
      const total = swDb.prepare('SELECT count(*) AS n FROM writing_sessions').get().n || 0;
      const graded = hasWrSum
        ? (swDb.prepare('SELECT count(DISTINCT w.id) AS n FROM writing_sessions w LEFT JOIN writing_summaries ws ON ws.session_id = w.id WHERE w.graded_at IS NOT NULL OR ws.session_id IS NOT NULL').get().n || 0)
        : (swDb.prepare('SELECT count(*) AS n FROM writing_sessions WHERE graded_at IS NOT NULL').get().n || 0);
      const recent7d = countRecent(swDb.prepare('SELECT created_at FROM writing_sessions').all());
      let latest = null;
      if (hasWrSum) {
        const row = swDb.prepare(
          'SELECT w.id, coalesce(w.exam_title, w.test_id, w.exam_id) AS exam_title, ws.raw_total, ws.scaled_low, ws.scaled_high, coalesce(ws.created_at, w.created_at) AS created_at '
          + 'FROM writing_summaries ws JOIN writing_sessions w ON w.id = ws.session_id '
          + 'ORDER BY coalesce(ws.created_at, w.created_at) DESC, w.id DESC LIMIT 1'
        ).get();
        if (row) {
          latest = {
            id: row.id,
            examTitle: row.exam_title || '',
            raw_total: Number(row.raw_total),
            scaled_low: Number(row.scaled_low),
            scaled_high: Number(row.scaled_high),
            created_at: row.created_at || '',
          };
        }
      }
      writing = { total, graded, recent7d, latest };
    }

    return { available: true, speaking, writing };
  } catch {
    return { available: false };
  } finally {
    if (swDb) { try { swDb.close(); } catch { /* đã đóng */ } }
  }
}
