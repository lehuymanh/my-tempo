/**
 * openDb chịu được nhip.db do ứng dụng khác (MyTempo) tạo trước: bảng trùng tên nhưng khác cột được đổi tên
 * thành <bảng>_cu_<ngày giờ> (không xoá dữ liệu), bảng Nhịp tạo mới, dòng chép sang theo khả năng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;
const { DatabaseSync } = sqliteOk ? await import('node:sqlite') : {};

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-drift-'));
const opened = [];
const openDb = async (...a) => { const h = await db.openDb(...a); opened.push(h); return h; };
function cleanup(dir) {
  for (const h of opened.splice(0)) { try { h.db.close(); } catch { /* đã đóng */ } }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const cols = (d, t) => d.prepare('SELECT name FROM pragma_table_info(?)').all(t).map((r) => r.name);
const tables = (d) => d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name);
const quiet = async (fn) => { const w = console.warn; const lines = []; console.warn = (...a) => lines.push(a.join(' ')); try { return [await fn(), lines]; } finally { console.warn = w; } };

/** Tạo nhip.db đúng như MyTempo để lại. */
function makeMyTempo(file, { clashIndex = false } = {}) {
  const d = new DatabaseSync(file);
  d.exec(`CREATE TABLE notes (id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT, updated_at TEXT, pos INTEGER NOT NULL, data TEXT NOT NULL CHECK (json_valid(data)));
    CREATE INDEX notes_ref ON notes(kind, ref_id);
    CREATE TABLE sources (id TEXT PRIMARY KEY, name TEXT);`);
  if (clashIndex) d.exec('CREATE INDEX notes_date ON notes(updated_at);');
  d.prepare('INSERT INTO notes (id, kind, ref_id, updated_at, pos, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run('n1', 'highlight', 'r1', '2026-10-20T10:00:00Z', 0, JSON.stringify({ id: 'n1', text: 'Xin chào' }));
  d.prepare('INSERT INTO notes (id, kind, ref_id, updated_at, pos, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run('n2', 'note', null, '2026-10-21T10:00:00Z', 1, JSON.stringify({ text: 'thiếu id' }));
  d.prepare('INSERT INTO sources (id, name) VALUES (?, ?)').run('s1', 'Nguồn');
  d.close();
}

test('nhip.db của MyTempo: notes được nâng cấp, bản gốc giữ lại, bảng lạ không bị đụng', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    makeMyTempo(file);
    const [h, warns] = await quiet(() => openDb(file));
    assert.deepEqual(cols(h.db, 'notes').sort(), ['data', 'date', 'id', 'kind', 'pos']);
    const row = h.db.prepare('SELECT id, date, kind, data FROM notes').all();
    assert.equal(row.length, 1, 'dòng thiếu id ở lại bản gốc');
    assert.equal(row[0].id, 'n1'); assert.equal(row[0].date, '2026-10-20'); assert.equal(row[0].kind, 'highlight');
    const bak = tables(h.db).filter((t) => /^notes_cu_\d{14}$/.test(t));
    assert.equal(bak.length, 1);
    assert.equal(h.db.prepare(`SELECT count(*) AS n FROM "${bak[0]}"`).get().n, 2);
    assert.deepEqual({ ...h.db.prepare('SELECT * FROM sources').get() }, { id: 's1', name: 'Nguồn' });
    assert.ok(warns.some((l) => l.includes('notes') && l.includes(bak[0]) && l.includes('1/2')), warns.join('|'));
    assert.equal(h.migrated.length, 1);
    assert.doesNotThrow(() => JSON.parse(db.assembleState(h).body));
    assert.equal(JSON.parse(db.assembleState(h).body).notes.length, 1);
  } finally { cleanup(dir); }
});

test('mở lại lần hai: không nâng cấp thêm, không thêm bảng sao lưu', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    makeMyTempo(file);
    const [h1] = await quiet(() => openDb(file));
    const before = tables(h1.db).sort();
    h1.db.close();
    const [h2, warns] = await quiet(() => openDb(file));
    assert.deepEqual(tables(h2.db).sort(), before);
    assert.deepEqual(h2.migrated, []);
    assert.equal(warns.length, 0);
    assert.equal(h2.db.prepare('SELECT count(*) AS n FROM notes').get().n, 1);
  } finally { cleanup(dir); }
});

test('CSDL mới vẫn tạo bình thường; bảng cột bắt buộc khớp SCHEMA', { skip }, async () => {
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    assert.deepEqual(h.migrated, []);
    const req = db.requiredColumns();
    assert.deepEqual(Object.keys(req).sort(), ['cards', 'changes', 'daily', 'dictations', 'exercises', 'files', 'meta', 'mistakes', 'notes', 'review_log', 'sessions']);
    for (const [t, c] of Object.entries(req)) assert.deepEqual([...c].sort(), cols(h.db, t).sort(), t);
    assert.equal(JSON.parse(db.assembleState(h).body).notes.length, 0);
  } finally { cleanup(dir); }
});

test('chỉ mục bảng cũ trùng tên chỉ mục Nhịp (notes_date): vẫn nâng cấp được', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    makeMyTempo(file, { clashIndex: true });
    await quiet(() => openDb(file));
    const h = await openDb(file);
    assert.deepEqual(cols(h.db, 'notes').sort(), ['data', 'date', 'id', 'kind', 'pos']);
    const idx = h.db.prepare("SELECT tbl_name FROM sqlite_master WHERE name = 'notes_date'").get();
    assert.equal(idx.tbl_name, 'notes');
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM notes').get().n, 1);
  } finally { cleanup(dir); }
});

test('mở chỉ đọc (MCP) không nâng cấp gì', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    makeMyTempo(file);
    const h = await openDb(file, { readOnly: true });
    assert.deepEqual(cols(h.db, 'notes').sort(), ['data', 'id', 'kind', 'pos', 'ref_id', 'updated_at']);
    assert.ok(!tables(h.db).some((t) => t.includes('_cu_')));
  } finally { cleanup(dir); }
});

test('meta và daily (WITHOUT ROWID) lệch cột: vẫn mở được, chép được dòng hợp lệ, giữ bản sao lưu', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    const d = new DatabaseSync(file);
    d.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, val TEXT) WITHOUT ROWID;
      CREATE TABLE daily (date TEXT PRIMARY KEY, note TEXT) WITHOUT ROWID;`);
    d.prepare('INSERT INTO meta (key, val) VALUES (?, ?)').run('k', 'v');
    d.prepare('INSERT INTO daily (date, note) VALUES (?, ?)').run('2026-10-20', 'x');
    d.close();
    const [h] = await quiet(() => openDb(file));
    assert.deepEqual(h.migrated.map((m) => m.table).sort(), ['daily', 'meta']);
    for (const t of ['meta', 'daily']) {
      const bak = tables(h.db).filter((n) => n.startsWith(`${t}_cu_`));
      assert.equal(bak.length, 1, t);
      assert.equal(h.db.prepare(`SELECT count(*) AS n FROM "${bak[0]}"`).get().n, 1);
    }
    assert.deepEqual([...cols(h.db, 'meta')].sort(), ['key', 'value']);
    assert.doesNotThrow(() => JSON.parse(db.assembleState(h).body));
  } finally { cleanup(dir); }
});

test('hai lần mở liên tiếp trên CSDL lệch: chỉ một bản sao lưu (kiểm tra lại trong giao dịch)', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    makeMyTempo(file);
    // Hai kết nối cùng thấy cột lệch trước khi giao dịch; kết nối sau phải thấy bảng đã nâng cấp trong giao dịch
    const [[a, b]] = await quiet(() => Promise.all([openDb(file), openDb(file)]));
    assert.equal(tables(a.db).filter((t) => t.startsWith('notes_cu_')).length, 1);
    assert.equal(a.migrated.length + b.migrated.length, 1);
  } finally { cleanup(dir); }
});
