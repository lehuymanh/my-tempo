/**
 * Sao lưu kèm tệp (js/domain/backup.js) và kho tệp (js/core/storage.js, js/core/remote.js, js/core/upload.js);
 * docs/luu-tru/ke-hoach-v3.md mục 0.2, dòng 1(c) và 10.
 *  - exportData({ includeFiles }): tệp lớn, video, phần vượt tổng bị bỏ qua và ghi vào filesSkipped, KHÔNG BAO GIỜ bị đọc blob;
 *    hỏi lại trước khi đọc tệp nào; parse nhận bản sao lưu có filesSkipped; hộp thoại khôi phục nêu số bài chép và tệp thiếu.
 *  - TA.storage.files.list(): chỉ siêu dữ liệu, ở cả IndexedDB (giả lập) lẫn chế độ máy chủ.
 *  - files.restore (chế độ máy chủ): tệp > 16 MB đi qua TA.upload.send (chia khúc), tệp nhỏ giữ một PUT; tên và kiểu của Blob
 *    không có .name truyền qua tuỳ chọn name, type.
 * Chạy trong vm, không trình duyệt, không mạng: Blob, FileReader, IndexedDB, fetch, XMLHttpRequest đều là bản giả.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const KB = 1024;
const MB = 1024 * KB;
const plain = (o) => JSON.parse(JSON.stringify(o)); // đối tượng từ ngữ cảnh vm → đối tượng thường (deepEqual)
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function load(files, { window: extra = {}, globals = {} } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null, ...extra };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' }, ...globals,
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

// ---------- Đồ giả ----------
/** Blob giả: cỡ khai báo tuỳ ý (không cấp phát thật), nội dung là chữ ngắn. */
class FakeBlob {
  constructor(text, { size = Buffer.byteLength(text), type = '' } = {}) { this.text = text; this.size = size; this.type = type; }
}
/** FileReader giả: readAsDataURL trả data URL base64 của blob.text. */
class FakeFileReader {
  readAsDataURL(blob) { setImmediate(() => { this.result = `data:${blob.type};base64,${Buffer.from(blob.text).toString('base64')}`; this.onload(); }); }
}
/** Blob dựng lúc khôi phục (base64ToBlob): giữ phần dữ liệu để so lại. */
class RebuiltBlob {
  constructor(parts, opts = {}) { this.bytes = Buffer.from(parts[0]); this.size = this.bytes.length; this.type = opts.type || ''; }
}

/** Kho tệp giả theo bảng `rows`; đếm lượt gọi. all() là điều không được xảy ra (nó tải mọi blob). */
function fakeFiles(rows) {
  const calls = { list: 0, get: [], all: 0 };
  const files = {
    restored: [],
    async list() { calls.list++; return rows.map(({ id, name, type, size, addedAt }) => ({ id, name, type, size, addedAt })); },
    async get(id) {
      calls.get.push(id);
      const r = rows.find((x) => x.id === id);
      if (!r || r.fail === 'null') return null;
      if (r.fail === 'throw') throw new Error('đĩa hỏng');
      return { id, name: r.name, type: r.type, size: r.size, blob: new FakeBlob(r.text || '', { size: r.blobSize ?? r.size, type: r.type }) };
    },
    async all() { calls.all++; throw new Error('all() không được gọi: nó tải mọi blob'); },
    async restore(meta, blob) { files.restored.push({ meta, blob }); },
  };
  return { files, calls };
}

const BACKUP_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/domain/dictations.js', 'js/domain/backup.js'];

/** Ứng dụng tối thiểu có TA.backup, store đã khởi tạo, kho tệp giả, tải xuống bị chặn (ghi lại). */
async function backupEnv(rows = []) {
  const T = load(BACKUP_FILES, { globals: { FileReader: FakeFileReader, Blob: RebuiltBlob, atob: (s) => Buffer.from(s, 'base64').toString('latin1') } });
  T.util.readFileAsText = async (o) => JSON.stringify(o); // backup.parse nhận đối tượng thay cho File
  const downloads = [];
  T.util.download = (name, content) => { downloads.push({ name, content }); };
  T.storage.main = { name: 'test', key: 'test', load: async () => null, save: async () => {}, bytes: () => 0, async clear() {} };
  const fake = fakeFiles(rows);
  T.storage.files = fake.files;
  await T.store.init();
  return { T, downloads, ...fake, exported: () => JSON.parse(downloads.at(-1).content) };
}

const row = (id, name, type, size, extra = {}) => ({ id, name, type, size, addedAt: '2026-09-01T00:00:00.000Z', text: `nội dung ${id}`, ...extra });

// ---------- exportData ----------
test('Xuất sao lưu kèm tệp: tệp nhỏ vào JSON; tệp lớn, video (theo type hoặc đuôi) vào filesSkipped và KHÔNG bị đọc blob', async () => {
  const { T, downloads, calls, exported } = await backupEnv([
    row('f1', 'de-thi.pdf', 'application/pdf', 3 * KB),
    row('f2', 'anh-tu.png', 'image/png', 200 * KB),
    row('f3', 'bai-nghe-dai.mp3', 'audio/mpeg', 30 * MB, { text: 'KHÔNG ĐỌC' }),   // lớn hơn 25 MB
    row('f4', 'phim.mp4', 'video/mp4', 2 * MB, { text: 'KHÔNG ĐỌC' }),              // video dù nhỏ
    row('f5', 'bai-quay.MOV', '', 1 * MB, { text: 'KHÔNG ĐỌC' }),                    // video theo đuôi, type rỗng
    row('f6', 'ghi-am.webm', 'audio/webm', 3 * MB),                                  // .webm nhưng là âm thanh: vào
  ]);
  assert.equal(T.backup.FILE_LIMIT, 25 * MB);
  const out = plain(await T.backup.exportData({ includeFiles: true }));
  assert.equal(downloads.length, 1);
  assert.match(downloads[0].name, /^nhip-toeic-sao-luu-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepEqual(calls.get, ['f1', 'f2', 'f6'], 'chỉ get() tệp được nhận');
  assert.equal(calls.all, 0, 'không bao giờ gọi all() (nó tải mọi blob)');
  const json = exported();
  assert.deepEqual(json.files.map((f) => f.id), ['f1', 'f2', 'f6']);
  assert.deepEqual(Object.keys(json.files[0]).sort(), ['addedAt', 'data', 'id', 'name', 'size', 'type']);
  assert.equal(Buffer.from(json.files[0].data, 'base64').toString(), 'nội dung f1');
  assert.deepEqual(json.filesSkipped, [
    { id: 'f3', name: 'bai-nghe-dai.mp3', size: 30 * MB, type: 'audio/mpeg', reason: 'qua-lon' },
    { id: 'f4', name: 'phim.mp4', size: 2 * MB, type: 'video/mp4', reason: 'video' },
    { id: 'f5', name: 'bai-quay.MOV', size: 1 * MB, type: '', reason: 'video' },
  ], 'lớn nhất trước; mỗi mục có id, name, size, type, reason');
  assert.deepEqual(plain(out.filesSkipped), json.filesSkipped, 'exportData trả đúng payload đã xuất');
  assert.ok(!downloads[0].content.includes('KHÔNG ĐỌC'), 'dữ liệu tệp bị bỏ không có trong JSON');
  assert.ok(T.store.get().settings.lastBackupAt, 'đã ghi thời điểm sao lưu');
});

test('Xuất sao lưu: tổng cỡ vượt TOTAL_LIMIT thì bỏ tệp lớn nhất chưa vừa (giữ được nhiều tệp nhất), không đọc blob của nó', async () => {
  const sizes = [24, 23, 22, 21, 20]; // 110 MB: nhận 20 + 21 + 22 + 23 = 86; thêm 24 thì 110 > 100
  const { T, calls, exported } = await backupEnv(sizes.map((n) => row(`t${n}`, `bai-${n}.pdf`, 'application/pdf', n * MB)));
  assert.equal(T.backup.TOTAL_LIMIT, 100 * MB);
  const plan = plain(await T.backup.planFiles());
  assert.deepEqual(plan.include.map((m) => m.id), ['t23', 't22', 't21', 't20'], 'giữ thứ tự trong kho');
  assert.deepEqual(plan.skipped.map((m) => [m.id, m.reason]), [['t24', 'vuot-tong']]);
  await T.backup.exportData({ includeFiles: true });
  assert.deepEqual([...calls.get].sort(), ['t20', 't21', 't22', 't23']);
  assert.deepEqual(exported().filesSkipped.map((m) => m.id), ['t24']);
});

test('Xuất sao lưu: tệp đọc lỗi, tệp trả null, tệp thật lớn hơn siêu dữ liệu nói → vào filesSkipped, không làm hỏng cả bản sao lưu', async () => {
  const { T, calls, exported } = await backupEnv([
    row('ok', 'tot.pdf', 'application/pdf', 1 * KB),
    row('loi', 'hong.pdf', 'application/pdf', 1 * KB, { fail: 'throw' }),
    row('mat', 'mat.pdf', 'application/pdf', 1 * KB, { fail: 'null' }),
    row('cu', 'cu.pdf', 'application/pdf', 1 * KB, { blobSize: 40 * MB, text: 'KHÔNG MÃ HOÁ' }),
  ]);
  const warn = console.warn;
  console.warn = () => {};
  try { await T.backup.exportData({ includeFiles: true }); } finally { console.warn = warn; }
  assert.deepEqual(calls.get, ['ok', 'loi', 'mat', 'cu']);
  const json = exported();
  assert.deepEqual(json.files.map((f) => f.id), ['ok']);
  assert.deepEqual(json.filesSkipped.map((m) => [m.id, m.reason]), [['loi', 'loi-doc'], ['mat', 'loi-doc'], ['cu', 'qua-lon']]);
});

test('Xuất sao lưu: hỏi xác nhận trước khi đọc tệp nào; huỷ thì không xuất, không đọc, không ghi lastBackupAt', async () => {
  const rows = [row('a', 'a.pdf', 'application/pdf', 1 * KB), row('v', 'v.mp4', 'video/mp4', 5 * MB)];
  // Huỷ
  let env = await backupEnv(rows);
  const asked = [];
  let out = await env.T.backup.exportData({ includeFiles: true, confirmSkipped: async (skipped) => { asked.push(plain(skipped)); assert.deepEqual(env.calls.get, [], 'chưa đọc tệp nào lúc hỏi'); return false; } });
  assert.equal(out, null);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].map((m) => [m.id, m.reason]), [['v', 'video']]);
  assert.deepEqual(env.calls.get, []);
  assert.equal(env.downloads.length, 0);
  assert.equal(env.T.store.get().settings.lastBackupAt, null, 'chưa sao lưu thì chưa ghi');
  // Đồng ý
  env = await backupEnv(rows);
  out = await env.T.backup.exportData({ includeFiles: true, confirmSkipped: async () => true });
  assert.ok(out && env.downloads.length === 1);
  assert.deepEqual(env.calls.get, ['a']);
  // Không đưa hàm hỏi: cứ xuất kèm filesSkipped
  env = await backupEnv(rows);
  await env.T.backup.exportData({ includeFiles: true });
  assert.deepEqual(env.exported().filesSkipped.map((m) => m.id), ['v']);
  // Không có tệp nào bị bỏ: không hỏi
  env = await backupEnv([rows[0]]);
  let n = 0;
  await env.T.backup.exportData({ includeFiles: true, confirmSkipped: async () => { n++; return true; } });
  assert.equal(n, 0);
  assert.equal('filesSkipped' in env.exported(), false, 'không có tệp bị bỏ thì không có khoá filesSkipped');
});

test('Xuất sao lưu không kèm tệp: không đụng tới kho tệp; không có kho tệp dùng được thì vẫn xuất dữ liệu', async () => {
  let env = await backupEnv([row('a', 'a.pdf', 'application/pdf', 1 * KB)]);
  await env.T.backup.exportData();
  assert.deepEqual([env.calls.list, env.calls.get, env.calls.all], [0, [], 0]);
  assert.equal('files' in env.exported(), false);
  // list() hỏng (IndexedDB bị tắt): như trước đây, chỉ cảnh báo, dữ liệu học vẫn được xuất
  env = await backupEnv();
  env.T.storage.files.list = async () => { throw new Error('Trình duyệt không hỗ trợ IndexedDB'); };
  const warn = console.warn;
  console.warn = () => {};
  try { await env.T.backup.exportData({ includeFiles: true }); } finally { console.warn = warn; }
  assert.equal(env.downloads.length, 1);
  assert.equal('files' in env.exported(), false);
  assert.ok(Array.isArray(env.exported().data.sessions));
});

// ---------- parse, restore, hộp thoại ----------
test('parse: bản sao lưu có filesSkipped vẫn hợp lệ (đếm được); filesSkipped hỏng không làm bản sao lưu bị từ chối; restore chỉ khôi phục tệp có dữ liệu', async () => {
  const { T, downloads, files } = await backupEnv([
    row('f1', 'Đề thi.pdf', 'application/pdf', 3 * KB),
    row('f2', 'phim.mp4', 'video/mp4', 2 * MB),
  ]);
  await T.backup.exportData({ includeFiles: true });
  const payload = JSON.parse(downloads[0].content);
  assert.equal(payload.files.length, 1);
  assert.equal(payload.filesSkipped.length, 1);
  const parsed = await T.backup.parse(JSON.parse(JSON.stringify(payload)));
  assert.equal(parsed.summary.files, 1);
  assert.equal(parsed.summary.filesSkipped, 1);
  await T.backup.restore(parsed);
  assert.equal(files.restored.length, 1, 'tệp bị bỏ qua không có dữ liệu để khôi phục');
  const r = files.restored[0];
  assert.deepEqual(plain(r.meta), { id: 'f1', name: 'Đề thi.pdf', type: 'application/pdf', size: 3 * KB, addedAt: '2026-09-01T00:00:00.000Z' });
  assert.equal(r.blob.type, 'application/pdf');
  assert.equal(r.blob.bytes.toString(), 'nội dung f1', 'dữ liệu base64 được giải mã đúng');
  // Khoá hỏng: bỏ qua
  assert.equal((await T.backup.parse({ ...payload, filesSkipped: 'không phải mảng' })).summary.filesSkipped, 0);
  assert.equal((await T.backup.parse({ ...payload, filesSkipped: [1, null, 'x', { id: 'a' }] })).summary.filesSkipped, 1);
  // Bản sao lưu cũ (không có khoá)
  const old = { ...payload }; delete old.filesSkipped; delete old.files;
  const p = await T.backup.parse(old);
  assert.deepEqual([p.summary.files, p.summary.filesSkipped], [0, 0]);
});

test('Hộp thoại khôi phục (restoreMessage): nêu số bài chép chính tả và số tệp bị bỏ qua; không nhắc khi bằng 0', async () => {
  const { T, downloads } = await backupEnv();
  T.store.update((s) => {
    T.dictations.add(s, { title: 'Hội thoại 1', media: { path: 'tai-lieu/b/h1.mp3' }, segments: [{ start: 0, end: 2, text: 'Did you call the caterer?' }] });
    T.dictations.add(s, { title: 'Câu ví dụ', segments: [{ text: 'The shipment was delayed.' }] });
  });
  await T.backup.exportData();
  const parsed = await T.backup.parse(JSON.parse(downloads[0].content));
  assert.equal(parsed.summary.dictations, 2);
  const msg = T.backup.restoreMessage(parsed.summary);
  assert.match(msg, /^Bản sao lưu \S.*: 0 buổi học, 0 từ, 0 bài tập, 2 bài chép chính tả\./);
  assert.match(msg, /Dữ liệu hiện tại sẽ bị thay thế\.$/);
  assert.doesNotMatch(msg, /tệp/, 'không có tệp, không nhắc tệp');

  const full = T.backup.restoreMessage({ sessions: 12, vocab: 340, exercises: 9, dictations: 4, files: 7, filesSkipped: 3, exportedAt: '2026-10-02T08:00:00.000Z' });
  assert.match(full, /12 buổi học, 340 từ, 9 bài tập, 4 bài chép chính tả, 7 tệp\./);
  assert.match(full, /3 tệp không nằm trong bản sao lưu này \(lớn, video hoặc không đọc được lúc xuất\) nên sẽ không được khôi phục/);
  assert.match(full, /Dữ liệu hiện tại sẽ bị thay thế\.$/);
  const bare = T.backup.restoreMessage({ sessions: 1, vocab: 2, exercises: 3 });
  assert.equal(bare, 'Bản sao lưu: 1 buổi học, 2 từ, 3 bài tập. Dữ liệu hiện tại sẽ bị thay thế.', 'thiếu ngày xuất, dictations, files, filesSkipped: không để dấu thừa');
});

test('Hộp thoại xuất (skippedMessage): nêu tệp nào, cỡ, lý do và cách sao lưu riêng theo cách mở ứng dụng', async () => {
  const { T } = await backupEnv();
  const skipped = [
    { id: 'a', name: 'bai-nghe.mp3', size: 30 * MB, type: 'audio/mpeg', reason: 'qua-lon' },
    { id: 'b', name: 'phim.mp4', size: 480 * MB, type: 'video/mp4', reason: 'video' },
    { id: 'c', name: 'khong-vua.pdf', size: 24 * MB, type: 'application/pdf', reason: 'vuot-tong' },
    { id: 'd', name: 'hong.pdf', size: 1 * MB, type: 'application/pdf', reason: 'loi-doc' },
  ];
  const browser = T.backup.skippedMessage(skipped, { server: false });
  assert.match(browser, /^4 tệp không vào bản sao lưu này: /);
  assert.match(browser, /phim\.mp4 \(480,00 MB, video\); bai-nghe\.mp3 \(30,00 MB, lớn hơn 25 MB\)/, 'lớn nhất trước');
  assert.match(browser, /khong-vua\.pdf \(24,00 MB, vượt tổng 100 MB của bản sao lưu\)/);
  assert.match(browser, /hong\.pdf \(1,00 MB, không đọc được\)/);
  assert.match(browser, /mở từng tệp ở mục “Tệp đính kèm” của buổi \(nút Mở\)/, 'index.html: tải từng tệp ở trang buổi học');
  assert.match(browser, /giữ bản gốc/, 'video, âm thanh của bài chép: giữ bản gốc');
  assert.doesNotMatch(browser, /du-lieu/);
  const server = T.backup.skippedMessage(skipped, { server: true });
  assert.match(server, /chép cả thư mục du-lieu\/ \(tệp nằm trong du-lieu\/tep\/\)/, 'Nhip.cmd: chép thư mục du-lieu/');
  assert.doesNotMatch(server, /Tệp đính kèm/);
  // Mặc định theo TA.storage.mode
  T.storage.mode = 'server';
  assert.match(T.backup.skippedMessage(skipped), /du-lieu\//);
  T.storage.mode = undefined;
  assert.match(T.backup.skippedMessage(skipped), /Tệp đính kèm/);
  // Nhiều tệp: chỉ liệt kê 5 tệp lớn nhất
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `m${i}`, name: `v${i}.mp4`, size: (i + 1) * MB, type: 'video/mp4', reason: 'video' }));
  const msg = T.backup.skippedMessage(many, { server: false });
  assert.match(msg, /^8 tệp không vào bản sao lưu này: v7\.mp4 .*v3\.mp4 \(4,00 MB, video\) và 3 tệp khác\./);
  assert.doesNotMatch(msg, /v2\.mp4/);
  // Tên tệp không bao giờ được hiểu là HTML ở đây: là chuỗi thuần (hộp thoại tự escape khi dựng)
  assert.equal(typeof T.backup.skippedMessage([{ id: 'x', name: '<b>x</b>.mp4', size: 1, reason: 'video' }]), 'string');
});

// ---------- files.list() ----------
/** IndexedDB giả đủ cho js/core/storage.js: một kho 'files' khoá `id`, giao dịch tự hoàn tất khi hết yêu cầu. */
function fakeIndexedDB() {
  const stores = { files: new Map() };
  const db = {
    objectStoreNames: { contains: (n) => n in stores },
    createObjectStore(n) { stores[n] = new Map(); },
    transaction(name) {
      const rows = stores[name];
      const t = { oncomplete: null, onerror: null, onabort: null, pending: 0 };
      const settle = () => { if (--t.pending === 0) setTimeout(() => t.oncomplete && t.oncomplete(), 0); };
      const issue = (run) => {
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        t.pending++;
        setTimeout(() => { req.result = run(); if (req.onsuccess) req.onsuccess(); settle(); }, 0);
        return req;
      };
      t.objectStore = () => ({
        put: (rec) => issue(() => { rows.set(rec.id, rec); return rec.id; }),
        get: (id) => issue(() => rows.get(id)),
        delete: (id) => issue(() => { rows.delete(id); }),
        clear: () => issue(() => { rows.clear(); }),
        getAll: () => issue(() => [...rows.values()]),
        openCursor: () => {
          const keys = [...rows.keys()].sort();
          let i = 0;
          const req = { result: null, error: null, onsuccess: null, onerror: null };
          const fire = () => {
            t.pending++;
            setTimeout(() => {
              req.result = i < keys.length ? { value: rows.get(keys[i]), continue() { i++; fire(); } } : null;
              if (req.onsuccess) req.onsuccess();
              settle();
            }, 0);
          };
          fire();
          return req;
        },
      });
      return t;
    },
  };
  return { stores, open() { const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null }; setTimeout(() => { if (req.onupgradeneeded) req.onupgradeneeded(); req.onsuccess(); }, 0); return req; } };
}

test('IndexedDB: files.list() chỉ trả siêu dữ liệu (không blob), đủ mọi tệp, bản ghi cũ thiếu cỡ thì lấy cỡ của blob', async () => {
  const idb = fakeIndexedDB();
  const T = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js'], { window: { indexedDB: idb }, globals: { indexedDB: idb } });
  const files = T.storage.files;
  assert.equal(await files.available(), true);
  const a = await files.put({ name: 'de.pdf', type: 'application/pdf', size: 3 * KB });
  const b = await files.put({ name: 'phim.mp4', type: 'video/mp4', size: 200 * MB });
  await files.restore({ id: 'cu_1', name: 'cu.png', addedAt: '2025-01-01T00:00:00Z' }, { size: 777, type: 'image/png' }); // bản ghi cũ: không có type, size
  const list = plain(await files.list());
  assert.equal(list.length, 3);
  const byId = Object.fromEntries(list.map((m) => [m.id, m]));
  assert.deepEqual(byId[a.id], { id: a.id, name: 'de.pdf', type: 'application/pdf', size: 3 * KB, addedAt: a.addedAt });
  assert.deepEqual(byId[b.id], { id: b.id, name: 'phim.mp4', type: 'video/mp4', size: 200 * MB, addedAt: b.addedAt });
  assert.deepEqual(byId.cu_1, { id: 'cu_1', name: 'cu.png', type: 'image/png', size: 777, addedAt: '2025-01-01T00:00:00Z' });
  assert.ok(list.every((m) => !('blob' in m)), 'không có blob trong danh sách');
  assert.equal((await files.get(a.id)).blob.name, 'de.pdf', 'get() vẫn trả bản ghi đầy đủ');
  idb.stores.files.clear();
  assert.deepEqual(plain(await files.list()), [], 'kho trống');
});

// ---------- Chế độ máy chủ: js/core/remote.js ----------
const REMOTE_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/upload.js'];

function loadRemote({ fetch, XMLHttpRequest = null } = {}) {
  const document = { querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? {} : null) };
  return load(REMOTE_FILES, { window: XMLHttpRequest ? { XMLHttpRequest } : {}, globals: { document, fetch } });
}
/** fetch giả: ghi lại yêu cầu, trả kết quả của `answer(url, init)`. */
function fakeFetch(answer = () => ({})) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init });
    const r = answer(url, init);
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json ?? { ok: true }, headers: { get: () => null } };
  };
  return { fetch, calls };
}
/** XMLHttpRequest giả đóng vai máy chủ tải lên chia khúc: ghi lại từng yêu cầu. */
function fakeXhrServer() {
  const log = [];
  let received = 0;
  const sid = 'b'.repeat(32);
  class XHR {
    constructor() { this.upload = {}; this.status = 0; this.responseText = ''; this.headers = {}; this.rh = {}; }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader(k, v) { this.headers[k] = String(v); }
    getResponseHeader(k) { return this.rh[k.toLowerCase()] ?? null; }
    abort() { setTimeout(() => this.onabort && this.onabort(), 0); }
    send(body) {
      const size = body == null ? 0 : typeof body === 'string' ? Buffer.byteLength(body) : body.size;
      const e = { method: this.method, url: this.url, headers: { ...this.headers }, size, json: typeof body === 'string' && body ? JSON.parse(body) : null };
      log.push(e);
      let status = 200;
      let json = { ok: true, id: 'file_x', size };
      if (e.method === 'POST' && e.url === '/api/upload') { status = 201; json = { ok: true, id: sid, offset: 0 }; this.rh.location = `/api/upload/${sid}`; received = 0; }
      else if (e.method === 'PATCH') { received += size; status = 204; json = null; this.rh['upload-offset'] = String(received); }
      else if (e.url.endsWith('/finish')) json = { ok: true, id: 'file_x', size: received };
      setTimeout(() => { this.status = status; this.responseText = json ? JSON.stringify(json) : ''; this.onload(); }, 0);
    }
  }
  return { XHR, log };
}
/** Tệp lớn giả: chỉ có cỡ, kiểu và slice (như Blob dựng từ dữ liệu: KHÔNG có .name). */
const bigBlob = (size, type = '') => ({ size, type, slice: (a, b) => ({ size: Math.min(b, size) - a }) });

test('Máy chủ: files.list() chỉ lấy siêu dữ liệu từ GET /api/files (không tải blob); lỗi HTTP thì ném lỗi', async () => {
  const f = fakeFetch(() => ({ json: [{ id: 'a', name: 'de.pdf', type: 'application/pdf', size: 10, addedAt: '2026-09-01', sha256: 'x'.repeat(64) }, { id: 'b', name: 'v.mp4', type: 'video/mp4', size: 99, addedAt: '2026-09-02' }] }));
  const T = loadRemote({ fetch: f.fetch });
  assert.equal(T.storage.mode, 'server');
  const list = plain(await T.storage.files.list());
  assert.deepEqual(list, [
    { id: 'a', name: 'de.pdf', type: 'application/pdf', size: 10, addedAt: '2026-09-01' },
    { id: 'b', name: 'v.mp4', type: 'video/mp4', size: 99, addedAt: '2026-09-02' },
  ]);
  assert.deepEqual(f.calls.map((c) => c.url), ['/api/files'], 'một yêu cầu, không GET /api/files/<id>');
  const bad = loadRemote({ fetch: fakeFetch(() => ({ ok: false, status: 500 })).fetch });
  await assert.rejects(bad.storage.files.list(), /HTTP 500/);
});

test('Máy chủ: exportData lấy danh sách bằng list(), chỉ GET tệp nhỏ; video và tệp lớn không bao giờ bị tải', async () => {
  const metas = [
    { id: 'a', name: 'de.pdf', type: 'application/pdf', size: 12, addedAt: '2026-09-01' },
    { id: 'v', name: 'phim.mp4', type: 'video/mp4', size: 400 * MB, addedAt: '2026-09-02' },
    { id: 'l', name: 'bai-nghe.mp3', type: 'audio/mpeg', size: 40 * MB, addedAt: '2026-09-03' },
  ];
  const f = fakeFetch((url) => (url === '/api/files' ? { json: metas } : { json: {} }));
  const gets = [];
  const fetch = async (url, init) => {
    const r = await f.fetch(url, init);
    if (url !== '/api/files' && url !== '/api/export') { gets.push(url); r.blob = async () => new FakeBlob('xin chào', { type: 'application/pdf' }); r.headers = { get: () => null }; }
    return r;
  };
  const document = { querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? {} : null), addEventListener() {}, visibilityState: 'visible' };
  const T = load([...REMOTE_FILES, 'js/domain/dictations.js', 'js/domain/backup.js'], { globals: { document, fetch, FileReader: FakeFileReader, Blob: RebuiltBlob } });
  T.storage.main = { name: 'test', key: 'test', load: async () => null, save: async () => {}, bytes: () => 0, async clear() {} };
  T.util.download = (name, content) => { T.__out = content; };
  await T.store.init();
  await T.backup.exportData({ includeFiles: true });
  assert.deepEqual(gets, ['/api/files/a'], 'chỉ tải tệp nhỏ');
  const json = JSON.parse(T.__out);
  assert.deepEqual(json.files.map((x) => x.id), ['a']);
  assert.deepEqual(json.filesSkipped.map((x) => [x.id, x.reason]), [['v', 'video'], ['l', 'qua-lon']]);
});

test('Máy chủ: files.restore — tệp nhỏ giữ một PUT; tệp lớn hơn 16 MB đi qua TA.upload.send kèm id, addedAt, name, type', async () => {
  const f = fakeFetch();
  const x = fakeXhrServer();
  const T = loadRemote({ fetch: f.fetch, XMLHttpRequest: x.XHR });
  assert.equal(T.upload.available(), true);
  const sends = [];
  const realSend = T.upload.send;
  T.upload.send = async (...args) => { sends.push(args); return { ok: true }; };
  const meta = { id: 'file_a', name: 'Đề thi.pdf', type: 'application/pdf', size: 1 * KB, addedAt: '2026-10-01T00:00:00.000Z' };

  // Nhỏ: PUT như cũ
  const small = { size: 1 * KB, type: '' };
  await T.storage.files.restore(meta, small);
  assert.equal(sends.length, 0);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, '/api/files/file_a');
  assert.equal(f.calls[0].init.method, 'PUT');
  assert.equal(f.calls[0].init.body, small);
  assert.deepEqual(plain(f.calls[0].init.headers), {
    'X-Nhip': '1', 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent('Đề thi.pdf'), 'X-Added-At': '2026-10-01T00:00:00.000Z',
  });
  // Đúng 16 MB vẫn là một PUT (chỉ lớn hơn mới chia khúc)
  await T.storage.files.restore(meta, { size: 16 * MB, type: '' });
  assert.equal(sends.length, 0);
  assert.equal(f.calls.length, 2);

  // Lớn: TA.upload.send, không PUT
  const big = bigBlob(16 * MB + 1);
  await T.storage.files.restore({ ...meta, id: 'file_b', name: 'Bài nghe.mp3', type: 'audio/mpeg' }, big);
  assert.equal(f.calls.length, 2, 'không thêm yêu cầu PUT');
  assert.equal(sends.length, 1);
  assert.equal(sends[0][0], big);
  assert.deepEqual(plain(sends[0][1]), { target: 'files', id: 'file_b', addedAt: '2026-10-01T00:00:00.000Z', name: 'Bài nghe.mp3', type: 'audio/mpeg' });

  // put(file) dùng cùng đường (tệp lớn người học thêm vào)
  const file = { ...bigBlob(20 * MB, 'video/mp4'), name: 'bai-giang.mp4' };
  const m = await T.storage.files.put(file);
  assert.equal(sends.length, 2);
  assert.deepEqual(plain(sends[1][1]), { target: 'files', id: m.id, addedAt: m.addedAt, name: 'bai-giang.mp4', type: 'video/mp4' });

  // Lỗi của TA.upload.send được ném ra để nơi gọi (khôi phục sao lưu) biết tệp nào hỏng
  T.upload.send = async () => { throw new Error('Mất kết nối'); };
  await assert.rejects(T.storage.files.restore(meta, bigBlob(17 * MB)), /Mất kết nối/);
  T.upload.send = realSend;
});

test('Máy chủ: restore tệp lớn chạy thật qua TA.upload.send — phiên chia khúc 16 MB mang đúng tên, kiểu, id, ngày thêm của tệp (Blob không có .name)', async () => {
  const f = fakeFetch();
  const x = fakeXhrServer();
  const T = loadRemote({ fetch: f.fetch, XMLHttpRequest: x.XHR });
  const meta = { id: 'file_video', name: 'bai-quay.mp4', type: 'video/mp4', size: 17 * MB, addedAt: '2026-09-30T10:00:00.000Z' };
  await T.storage.files.restore(meta, bigBlob(17 * MB));
  assert.equal(f.calls.length, 0, 'không có PUT bằng fetch');
  assert.deepEqual(x.log.map((e) => [e.method, e.url.replace(/[0-9a-f]{32}/, '<phiên>')]), [
    ['POST', '/api/upload'], ['PATCH', '/api/upload/<phiên>'], ['PATCH', '/api/upload/<phiên>'], ['POST', '/api/upload/<phiên>/finish'],
  ]);
  assert.deepEqual(x.log[0].json, { name: 'bai-quay.mp4', size: 17 * MB, type: 'video/mp4', target: 'files', id: 'file_video', addedAt: '2026-09-30T10:00:00.000Z' });
  assert.deepEqual(x.log.filter((e) => e.method === 'PATCH').map((e) => [e.headers['Upload-Offset'], e.size]), [['0', 16 * MB], [String(16 * MB), 1 * MB]]);
  assert.ok(x.log.every((e) => e.headers['X-Nhip'] === '1'), 'mọi yêu cầu ghi mang X-Nhip');

  // Không có XMLHttpRequest (không có TA.upload dùng được): tệp lớn vẫn PUT như trước đây
  const g = fakeFetch();
  const T2 = loadRemote({ fetch: g.fetch });
  assert.equal(T2.upload.available(), false);
  await T2.storage.files.restore(meta, bigBlob(17 * MB));
  assert.equal(g.calls.length, 1);
  assert.equal(g.calls[0].init.method, 'PUT');
});

test('TA.upload.send: tuỳ chọn name, type thay cho file.name, file.type (cả gửi một lần lẫn chia khúc); không đưa thì lấy của tệp như trước', async () => {
  const x = fakeXhrServer();
  const T = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js', 'js/core/upload.js'], { window: { XMLHttpRequest: x.XHR } });
  T.storage.mode = 'server';
  const small = { size: 5, type: '', slice: () => ({}) };
  await T.upload.send(small, { id: 'file_s', name: 'ghi-am.m4a', type: 'audio/mp4', addedAt: '2026-10-01T00:00:00Z' });
  assert.deepEqual([x.log[0].method, x.log[0].url, x.log[0].headers['X-File-Name'], x.log[0].headers['Content-Type'], x.log[0].headers['X-Added-At']],
    ['PUT', '/api/files/file_s', 'ghi-am.m4a', 'audio/mp4', '2026-10-01T00:00:00Z']);
  await T.upload.send(bigBlob(20 * MB), { id: 'file_l', name: 'Bài 1.mp4', type: 'video/mp4' });
  assert.deepEqual(x.log.find((e) => e.url === '/api/upload').json, { name: 'Bài 1.mp4', size: 20 * MB, type: 'video/mp4', target: 'files', id: 'file_l', addedAt: x.log.find((e) => e.url === '/api/upload').json.addedAt });
  // Không có tuỳ chọn: lấy của tệp; không có gì cả thì tên "tep", kiểu octet-stream
  x.log.length = 0;
  await T.upload.send({ name: 'cu.pdf', type: 'application/pdf', size: 3, slice: () => ({}) }, { id: 'file_c' });
  await T.upload.send({ size: 3, slice: () => ({}) }, { id: 'file_d' });
  assert.deepEqual(x.log.map((e) => [e.headers['X-File-Name'], e.headers['Content-Type']]), [['cu.pdf', 'application/pdf'], ['tep', 'application/octet-stream']]);
  // Trần cỡ theo name, type truyền vào: video không tên trên Blob vẫn được trần 4 GB, tệp thường vượt 200 MB bị chặn với đúng tên
  await assert.rejects(T.upload.send({ size: 201 * MB, type: '', slice() {} }, { name: 'scan.pdf', type: 'application/pdf' }), /"scan\.pdf" lớn hơn 200 MB/);
  const before = x.log.length;
  await T.upload.send(bigBlob(201 * MB), { id: 'file_v', name: 'phim.mkv', type: 'video/x-matroska' });
  assert.ok(x.log.length > before, 'video 201 MB không bị chặn');
});

// ---------- Cài đặt → Dữ liệu: nối giao diện với TA.backup ----------
/** Trang Cài đặt trong vm, chỉ mount (không cần DOM thật): lấy các hàm xử lý đã đăng ký qua ctx.on và ô nhập tệp khôi phục. */
async function settingsEnv(rows = []) {
  const files = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
    'js/core/registry.js', 'js/domain/dictations.js', 'js/domain/backup.js', 'js/features/settings.js'];
  const T = load(files, { globals: { FileReader: FakeFileReader, Blob: RebuiltBlob, atob: (s) => Buffer.from(s, 'base64').toString('latin1'), document: { querySelector: () => null, addEventListener() {} } } });
  T.util.readFileAsText = async (o) => JSON.stringify(o);
  const downloads = [];
  T.util.download = (name, content) => { downloads.push({ name, content }); };
  T.storage.main = { name: 'test', key: 'test', load: async () => null, save: async () => {}, bytes: () => 0, async clear() {} };
  const fake = fakeFiles(rows);
  T.storage.files = fake.files;
  await T.store.init();
  const confirms = [], toasts = [];
  let answer = true;
  T.ui = { confirm: async (o) => { confirms.push(o); return answer; }, toast: (msg, o) => { toasts.push({ msg, ...o }); } };
  const handlers = {};
  const stub = () => ({ addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], isConnected: false, textContent: '', setAttribute() {}, weeks: { value: '' }, start: { value: '' } });
  const withFiles = { checked: true };
  const lastBackup = { textContent: '' };
  let onImport = null;
  const root = {
    querySelector(sel) {
      if (sel === '[data-with-files]') return withFiles;
      if (sel === '[data-last-backup]') return lastBackup;
      if (sel === '[data-import]') return { addEventListener: (ev, fn) => { if (ev === 'change') onImport = fn; } };
      return stub();
    },
    querySelectorAll: () => [],
  };
  const page = T.registry.pages().find((p) => p.id === 'settings');
  page.mount(root, { on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, rerender() {}, navigate() {} });
  return {
    T, downloads, confirms, toasts, lastBackup, withFiles, ...fake,
    answer: (v) => { answer = v; },
    exportClick: () => handlers['click [data-action="export"]'](),
    importFile: (obj) => onImport({ target: { files: [obj], value: 'x' } }),
  };
}

test('Cài đặt → Xuất sao lưu: có tệp bị bỏ qua thì hỏi (nêu tệp nào, nút "Vẫn xuất"); huỷ thì không xuất và không báo gì; đồng ý thì xuất và báo số tệp', async () => {
  const rows = [row('a', 'a.pdf', 'application/pdf', 1 * KB), row('v', 'bai-quay.mp4', 'video/mp4', 80 * MB)];
  const env = await settingsEnv(rows);
  env.answer(false);
  await env.exportClick();
  assert.equal(env.confirms.length, 1);
  assert.equal(env.confirms[0].title, 'Một số tệp không vào bản sao lưu');
  assert.equal(env.confirms[0].confirmLabel, 'Vẫn xuất');
  assert.match(env.confirms[0].message, /^1 tệp không vào bản sao lưu này: bai-quay\.mp4 \(80,00 MB, video\)\./);
  assert.deepEqual([env.downloads.length, env.toasts.length, env.calls.get], [0, 0, []], 'huỷ: không tải xuống, không thông báo, không đọc tệp');
  assert.equal(env.lastBackup.textContent, '');

  env.answer(true);
  await env.exportClick();
  assert.equal(env.downloads.length, 1);
  assert.deepEqual(env.calls.get, ['a']);
  assert.deepEqual(env.toasts.map((t) => t.msg), ['Đã xuất tệp sao lưu, không kèm 1 tệp']);
  assert.match(env.lastBackup.textContent, /\d/, 'ngày sao lưu gần nhất được cập nhật tại chỗ');

  // Không tick "Kèm tệp": không hỏi, không đọc kho tệp
  env.withFiles.checked = false;
  env.confirms.length = 0; env.toasts.length = 0;
  await env.exportClick();
  assert.deepEqual([env.confirms.length, env.toasts.map((t) => t.msg)], [0, ['Đã xuất tệp sao lưu']]);
  assert.equal(env.calls.list, 2, 'list() chỉ gọi ở hai lần có tick (huỷ, đồng ý)');
});

test('Cài đặt → Xuất sao lưu: lỗi bất ngờ thành thông báo lỗi (trước đây không có thông báo nào)', async () => {
  const env = await settingsEnv();
  env.T.util.download = () => { throw new Error('ổ đĩa đầy'); };
  await env.exportClick();
  assert.deepEqual(env.toasts.map((t) => [t.msg, t.type]), [['Không xuất được sao lưu: ổ đĩa đầy', 'error']]);
});

test('Cài đặt → Khôi phục từ tệp: hộp thoại nêu số bài chép chính tả và số tệp bị bỏ qua; huỷ thì không đụng dữ liệu', async () => {
  const src = await settingsEnv([row('a', 'a.pdf', 'application/pdf', 1 * KB), row('v', 'phim.mp4', 'video/mp4', 80 * MB)]);
  src.T.store.update((s) => { src.T.dictations.add(s, { title: 'Hội thoại 1', media: { path: 'tai-lieu/b/h1.mp3' }, segments: [{ start: 0, end: 2, text: 'Did you call?' }] }); });
  await src.exportClick();
  const backup = JSON.parse(src.downloads[0].content);
  assert.equal(backup.filesSkipped.length, 1);

  const env = await settingsEnv();
  env.answer(false);
  await env.importFile(JSON.parse(JSON.stringify(backup)));
  assert.equal(env.confirms.length, 1);
  assert.equal(env.confirms[0].title, 'Khôi phục từ bản sao lưu?');
  assert.equal(env.confirms[0].danger, true);
  assert.match(env.confirms[0].message, /0 buổi học, 0 từ, 0 bài tập, 1 bài chép chính tả, 1 tệp\./);
  assert.match(env.confirms[0].message, /1 tệp không nằm trong bản sao lưu này/);
  assert.deepEqual([env.T.store.get().dictations.length, env.files.restored.length, env.toasts.length], [0, 0, 0], 'huỷ: chưa thay gì');

  env.answer(true);
  await env.importFile(JSON.parse(JSON.stringify(backup)));
  assert.equal(env.T.store.get().dictations.length, 1);
  assert.deepEqual(env.files.restored.map((r) => r.meta.id), ['a'], 'chỉ tệp có trong bản sao lưu được khôi phục');
  assert.deepEqual(env.toasts.map((t) => t.msg), ['Đã khôi phục dữ liệu']);

  // Tệp hỏng: thông báo lỗi, dữ liệu giữ nguyên
  await env.importFile({ app: 'khac', data: {} });
  assert.match(env.toasts.at(-1).msg, /không phải bản sao lưu của Nhịp/);
});
