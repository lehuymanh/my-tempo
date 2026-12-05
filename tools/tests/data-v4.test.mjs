/**
 * Bản dữ liệu 4 trong SQLite (tools/lib/db.mjs) và bộ theo dõi của trang (js/core/remote.js): bảng `dictations`
 * (bài nghe chép chính tả, js/domain/dictations.js). Kiểm chứng như tools/tests/server.test.mjs: sau mỗi thao tác,
 * trạng thái dựng lại từ CSDL khớp trạng thái trong bộ nhớ; nhip.db cũ (trước bản 4) vẫn mở được.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const db = sqliteOk ? await import('../lib/db.mjs') : null;

// Cùng thứ tự với index.html (phần core + domain cần cho dữ liệu)
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js',
];
function loadApp() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, Blob: class {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-db4-'));
const opened = [];
const openDb = async (...a) => { const h = await db.openDb(...a); opened.push(h); return h; };
/** Đóng mọi CSDL đã mở rồi xoá thư mục (Windows không cho xoá tệp đang mở). */
function cleanup(dir) {
  for (const h of opened.splice(0)) { try { h.db.close(); } catch { /* đã đóng */ } }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
const stateOf = (h) => JSON.parse(db.assembleState(h).body);
/** So sánh như ứng dụng thấy: bỏ nhật ký ôn (máy chủ giữ nhiều hơn trang). */
const comparable = (s) => { const o = plain(s); delete o.reviewLog; return o; };

const SEGMENTS = [
  { start: 0, end: 3.1, text: 'Hi, Daniel. Did you get the catering quotes?', speaker: 'W' },
  { start: 3.1, end: 7.4, text: 'I did. Harbor Kitchen is the lowest.', speaker: 'M' },
];

test('SQLite bản 4: bảng dictations nhận bản ghi khi nhập, put, del; dựng lại và xuất sao lưu khớp trạng thái', { skip }, async () => {
  const TA = loadApp();
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    const state = TA.store.defaults();
    const ses = TA.sessions.create(state, { date: '2026-10-09' });
    const a = TA.dictations.add(state, { title: 'Hội thoại 1', sessionId: ses.id, media: { path: 'tai-lieu/2026-10-09-p3/p3.mp3' }, segments: SEGMENTS, focus: [1] });
    const b = TA.dictations.add(state, { title: 'Câu ví dụ', segments: [{ text: 'The shipment was delayed.' }] });
    TA.dictations.setProgress(state, a.id, 0, { score: 0.75, wrong: ['catering'] });
    const ex = TA.exercises.add(state, { title: 'Đề thi thử', kind: 'mock', scope: 'full', date: '2026-10-09', sessionId: ses.id });
    ex.examRun = { startedAt: '2026-10-09T19:00:00.000Z', mode: 'that', section: 'reading', idx: 12, answers: { q1: 0 }, marked: ['q3'] };
    assert.equal(db.importState(h, plain(state)), 4, '1 buổi + 1 bài tập + 2 bài chép chính tả');
    assert.deepEqual(stateOf(h), plain(state));
    assert.deepEqual({ ...h.db.prepare('SELECT session_id, pos FROM dictations WHERE id = ?').get(a.id) }, { session_id: ses.id, pos: 0 });
    assert.equal(h.db.prepare('SELECT session_id FROM dictations WHERE id = ?').get(b.id).session_id, null);
    assert.deepEqual(stateOf(h).exercises[0].examRun, plain(ex.examRun), 'lần thi dở nằm trong bản ghi bài tập');

    // put: sửa bài a (giữ vị trí), thêm bài c (cuối); del: xoá bài b
    TA.dictations.setOverride(state, a.id, 1, { start: 3.3 });
    const c = TA.dictations.add(state, { title: 'Video', media: { path: 'tai-lieu/2026-10-09-p3/video/ted.mp4' }, segments: [{ start: 1, end: 4, text: 'Thank you all for coming.' }] });
    db.applyOps(h, plain([{ op: 'put', coll: 'dictations', id: a.id, value: a }, { op: 'put', coll: 'dictations', id: c.id, value: c }]), 'test');
    assert.deepEqual(stateOf(h), plain(state));
    TA.dictations.remove(state, b.id);
    db.applyOps(h, [{ op: 'del', coll: 'dictations', id: b.id }], 'test');
    assert.deepEqual(stateOf(h), plain(state));
    assert.deepEqual(stateOf(h).dictations.map((d) => d.id), [a.id, c.id]);
    const changes = h.db.prepare("SELECT id, op FROM changes WHERE coll = 'dictations' ORDER BY rev").all().map((r) => [r.id, r.op]);
    assert.deepEqual(changes, [[a.id, 'put'], [c.id, 'put'], [b.id, 'del']]);

    // Xuất sao lưu: cùng định dạng "Xuất sao lưu" của ứng dụng, có dictations; nhập lại vào CSDL khác ra đúng trạng thái
    const out = db.exportState(h);
    assert.deepEqual([out.app, out.schema, out.data.dictations], ['nhip-toeic', 4, plain(state.dictations)]);
    const h2 = await openDb(path.join(dir, 'khac.db'));
    db.importState(h2, out.data);
    assert.deepEqual(stateOf(h2), plain(state));

    // Lỗi: bản ghi thiếu id bị từ chối, giao dịch không ghi gì
    const before = db.assembleState(h).body;
    assert.throws(() => db.applyOps(h, [{ op: 'del', coll: 'dictations', id: a.id }, { op: 'put', coll: 'dictations', id: 'x', value: { title: 'thiếu id' } }]), /dictations thiếu id/);
    assert.equal(db.assembleState(h).body, before);
  } finally { cleanup(dir); }
});

test('Bộ theo dõi bản 4: thêm, sửa, xoá bài chép chính tả qua store.update thành thao tác theo bản ghi; CSDL khớp trạng thái', { skip }, async () => {
  const TA = loadApp();
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    const state = TA.store.migrate(TA.seed.build('2026-10-02'));
    db.importState(h, plain(state));
    const tracker = TA.remote.makeTracker();
    TA.storage.main = { name: 'test', async load() { return plain(state); }, async save() {}, bytes: () => 0, async clear() {} };
    await TA.store.init();
    TA.store.setTracker(tracker);
    const S = () => TA.store.get();
    const sync = (label) => {
      const ops = tracker.flush(S());
      db.applyOps(h, plain(ops), 'test');
      assert.deepEqual(comparable(stateOf(h)), comparable(S()), `lệch sau: ${label}`);
      return plain(ops).filter((o) => o.coll !== 'meta').map((o) => [o.op, o.coll, o.id]);
    };
    let d;
    TA.store.update((s) => { d = TA.dictations.add(s, { title: 'Bài 1', media: { path: 'tai-lieu/x/a.mp3' }, segments: SEGMENTS }); });
    assert.deepEqual(sync('thêm bài'), [['put', 'dictations', d.id]]);
    TA.store.update((s) => { TA.dictations.setProgress(s, d.id, 1, { score: 1, hints: 1 }); });
    assert.deepEqual(sync('ghi tiến độ'), [['put', 'dictations', d.id]], 'chỉ gửi đúng bài đó');
    TA.store.update((s) => { TA.dictations.setOverride(s, d.id, 0, { end: 2.9 }); });
    assert.deepEqual(sync('sửa mốc'), [['put', 'dictations', d.id]]);
    assert.equal(stateOf(h).dictations[0].overrides[0].end, 2.9);
    TA.store.update((s) => { TA.dictations.remove(s, d.id); });
    assert.deepEqual(sync('xoá bài'), [['del', 'dictations', d.id]]);
    assert.equal(h.db.prepare('SELECT count(*) AS n FROM dictations').get().n, 0);
    // Đồng bộ nội dung lớp (app.js chạy trong TA.store.track): bài của nội dung thêm rồi gỡ đều thành thao tác theo bản ghi
    const cs = { id: '2026-10-09-ct', date: '2026-10-09', title: 'Chép chính tả', hash: 's1', material: '', resources: [], vocab: [], exercises: [],
      dictations: [{ id: 'ct-1', title: 'Hội thoại', source: 'tts', media: { tts: true }, segments: [{ text: 'Hello there.' }], hash: 'd1' }] };
    TA.store.track((s) => TA.content.sync(s, { hash: 'c1', sessions: [cs] }));
    let rows = sync('đồng bộ nội dung');
    const rec = S().dictations.find((x) => x.contentKey === 'd:2026-10-09-ct:ct-1');
    assert.ok(rec && rows.some(([op, coll, id]) => op === 'put' && coll === 'dictations' && id === rec.id), JSON.stringify(rows));
    TA.store.track((s) => TA.content.sync(s, { hash: 'c2', sessions: [{ ...cs, hash: 's2', dictations: [] }] }));
    rows = sync('gỡ bài của nội dung');
    assert.ok(rows.some(([op, coll, id]) => op === 'del' && coll === 'dictations' && id === rec.id), JSON.stringify(rows));
  } finally { cleanup(dir); }
});

test('SQLite bản 4: nhip.db cũ (chưa có bảng dictations) mở chỉ đọc vẫn dựng được; mở để ghi thì thêm bảng, giữ dữ liệu', { skip }, async () => {
  const dir = tmp();
  try {
    const file = path.join(dir, 'nhip.db');
    const h = await openDb(file);
    db.importState(h, { version: 3, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w1', word: 'agenda', date: '2026-09-25' }], exercises: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });
    h.db.close();
    const { DatabaseSync } = await db.loadSqlite();
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE dictations; DROP INDEX IF EXISTS dictations_session;'); // như nhip.db tạo trước bản 4
    raw.close();
    const ro = await openDb(file, { readOnly: true });
    const back = stateOf(ro);
    assert.deepEqual([back.dictations, back.vocab.map((v) => v.word), back.version], [[], ['agenda'], 3]);
    ro.db.close();
    const rw = await openDb(file);
    assert.ok(rw.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'dictations'").get(), 'bảng được thêm khi mở để ghi');
    db.applyOps(rw, [{ op: 'put', coll: 'dictations', id: 'd1', value: { id: 'd1', title: 'Bài', sessionId: null, segments: [] } }]);
    const now = stateOf(rw);
    assert.deepEqual([now.vocab.map((v) => v.word), now.dictations.map((x) => x.id)], [['agenda'], ['d1']]);
  } finally { cleanup(dir); }
});
