/** Kiểm tra máy chủ cục bộ + SQLite (tools/server.mjs, tools/lib/db.mjs) và bộ theo dõi thay đổi (js/core/remote.js). */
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
const srv = sqliteOk ? await import('../server.mjs') : null;

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/core/speech.js',
  'js/domain/known-words.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
];
function loadApp() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, Blob: class {}, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-db-'));
const opened = [];
const openDb = async (...a) => { const h = await db.openDb(...a); opened.push(h); return h; };
/** Đóng mọi CSDL đã mở rồi xoá thư mục (Windows không cho xoá tệp đang mở). */
function cleanup(dir) {
  for (const h of opened.splice(0)) { try { h.db.close(); } catch { /* đã đóng */ } }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
/** So sánh như ứng dụng thấy: bỏ nhật ký ôn (máy chủ giữ nhiều hơn trang, so riêng). */
const comparable = (s) => { const o = plain(s); delete o.reviewLog; return o; };

test('SQLite: nhập cả trạng thái rồi dựng lại đúng từng byte JSON (dữ liệu mẫu của ứng dụng)', { skip }, async () => {
  const TA = loadApp();
  const state = TA.seed.build('2026-09-25');
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    assert.equal(db.isEmpty(h), true);
    db.importState(h, plain(state));
    const back = JSON.parse(db.assembleState(h).body);
    assert.deepEqual(back, plain(state));
    // Sao lưu nhất quán, mở lại được
    const bk = db.backupTo(h, path.join(dir, 'sao-luu', 'b.db'));
    const h2 = await openDb(bk, { readOnly: true });
    assert.deepEqual(JSON.parse(db.assembleState(h2).body), plain(state));
    
  } finally { cleanup(dir); }
});

test('Bộ theo dõi: chỉ gửi bản ghi đã đổi; sau mọi thao tác thật, CSDL dựng lại khớp 100% trạng thái trong bộ nhớ', { skip }, async () => {
  const TA = loadApp();
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    const state = TA.store.migrate(TA.seed.build('2026-09-25'));
    db.importState(h, plain(state));
    const tracker = TA.remote.makeTracker();
    // Store dùng trạng thái này, không lưu đi đâu (chỉ lấy ops từ bộ theo dõi)
    TA.storage.main = { name: 'test', async load() { return plain(state); }, async save() {}, bytes: () => 0, async clear() {} };
    await TA.store.init();
    TA.store.setTracker(tracker);
    const S = () => TA.store.get();
    const sync = (label) => {
      const ops = tracker.flush(S());
      db.applyOps(h, plain(ops), 'test');
      const back = JSON.parse(db.assembleState(h).body);
      assert.deepEqual(comparable(back), comparable(S()), `lệch sau: ${label}`);
      return ops;
    };
    // 1. Chấm vài thẻ: chỉ các thẻ đó + nhật ký + daily + meta
    const cards = S().vocab.filter((c) => !c.srs || !c.srs.last).slice(0, 3);
    TA.store.update((s) => { for (const c of cards) TA.srs.answer(s, c.id, 3, { today: '2026-09-25', seconds: 4 }); });
    const ops = sync('chấm 3 thẻ');
    const puts = ops.filter((o) => o.op === 'put' && o.coll === 'vocab').map((o) => o.id).sort();
    assert.deepEqual(plain(puts), plain(cards.map((c) => c.id)).sort(), 'chỉ gửi đúng các thẻ đã chấm');
    assert.ok(cards.length >= 2);
    assert.ok(ops.some((o) => o.op === 'append' && o.coll === 'reviewLog' && o.values.length === cards.length));
    assert.ok(!ops.some((o) => o.coll === 'sessions' || o.coll === 'exercises'), 'không gửi buổi hay bài không đổi');
    // 2. Thêm từ, sửa từ, xoá từ
    let added;
    TA.store.update((s) => { added = TA.vocab.add(s, { word: 'itinerary', meaning: 'lịch trình', date: '2026-09-25' }); });
    sync('thêm từ');
    TA.store.update((s) => { TA.vocab.update(s, added.id, { meaning: 'lịch trình chuyến đi' }); });
    sync('sửa từ');
    TA.store.update((s) => { TA.vocab.remove(s, added.id); });
    const delOps = sync('xoá từ');
    assert.ok(delOps.some((o) => o.op === 'del' && o.id === added.id));
    // 3. Sửa buổi học (ghi chú), đổi cài đặt, thêm bài và lỗi sai
    const sess = S().sessions[0];
    TA.store.update((s) => { TA.sessions.update(s, sess.id, { notes: { cues: 'x', body: 'Ghi chú mới', summary: '' } }); });
    sync('ghi chú');
    TA.store.update((s) => { s.settings.speech.speed = 0.8; s.settings.dailyNewLimit = 20; });
    sync('cài đặt');
    TA.store.update((s) => {
      const ex = TA.exercises.add(s, { title: 'Bài thử', date: '2026-09-25', scope: '5', total: 10 });
      ex.mistakes = [TA.exercises.newMistake({ q: 'Câu 1', errorType: 'grammar', why: '' })];
    });
    sync('thêm bài và lỗi sai');
    // 3b. Bản sửa giải thích của người học: ex.explainEdits đi cùng thao tác put của bài đó
    const exE = S().exercises.find((x) => x.title === 'Bài thử');
    TA.store.update((s) => {
      const e = s.exercises.find((x) => x.id === exE.id);
      e.questions = [{ id: 'q1', no: 1, prompt: 'x', options: ['a', 'b'], answer: 'A', explain: 'gốc' }];
      e.explainEdits = { q1: { text: 'Lời của tôi', at: '2026-09-25T10:00:00.000Z' } };
    });
    const editOps = sync('sửa giải thích');
    assert.deepEqual(plain(editOps.filter((o) => o.op === 'put' && o.coll === 'exercises').map((o) => `${o.coll}:${o.id}`)), [`exercises:${exE.id}`], 'chỉ gửi bài có bản sửa');
    TA.store.update((s) => { delete s.exercises.find((x) => x.id === exE.id).explainEdits.q1; });
    sync('bỏ bản sửa giải thích');
    // 4. Xoá dữ liệu mẫu (gán lại cả mảng, nhật ký ôn bị lọc)
    TA.store.update((s) => { TA.seed.removeSample(s); });
    sync('xoá dữ liệu mẫu');
    const ids = new Set(S().vocab.map((c) => c.id));
    const orphan = h.db.prepare('SELECT count(*) AS n FROM review_log WHERE card_id NOT IN (SELECT id FROM cards)').get().n;
    assert.equal(orphan, 0, 'nhật ký ôn của thẻ đã xoá cũng bị bỏ');
    const dbCardCount = h.db.prepare('SELECT count(*) AS n FROM cards').get().n;
    assert.equal(dbCardCount, ids.size, 'số thẻ trong SQLite khớp bộ nhớ sau khi xoá dữ liệu mẫu');
    for (const row of h.db.prepare('SELECT DISTINCT card_id FROM review_log').all()) {
      assert.ok(ids.has(row.card_id), `review_log không còn thẻ lạ: ${row.card_id}`);
    }
  } finally { cleanup(dir); }
});

test('SQLite: giao dịch lỗi thì không ghi gì; thao tác lạ bị từ chối', { skip }, async () => {
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    db.importState(h, { version: 3, meta: {}, settings: {}, sessions: [], vocab: [{ id: 'w1', word: 'a', date: '2026-09-25' }], exercises: [], reviewLog: [], daily: {}, contentSync: null, contentIgnore: [] });
    const before = db.assembleState(h).body;
    assert.throws(() => db.applyOps(h, [{ op: 'put', coll: 'vocab', id: 'w2', value: { id: 'w2', word: 'b', date: '2026-09-25' } }, { op: 'drop', coll: 'x' }]));
    assert.equal(db.assembleState(h).body, before);
    assert.throws(() => db.applyOps(h, [{ op: 'put', coll: 'meta', id: '__proto__', value: 1 }]), /khoá meta lạ/);
    assert.throws(() => db.applyOps(h, [{ op: 'put', coll: 'vocab', id: 'x', value: { word: 'thiếu id' } }]), /thiếu id/);
  } finally { cleanup(dir); }
});

/** Máy chủ trên cổng ngẫu nhiên, dữ liệu và gốc (index.html giả, inbox) trong thư mục tạm. */
async function startServer({ setupEnv, words } = {}) {
  const dir = tmp();
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'js'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  fs.writeFileSync(path.join(root, 'js', 'a.js'), 'window.x = 1;');
  fs.writeFileSync(path.join(root, 'data', 'content.js'), 'window.TA_CONTENT = { hash: "a" };');
  fs.mkdirSync(path.join(root, 'tools'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tools', 'bi-mat.mjs'), 'secret');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, words, setupEnv: setupEnv || { env: { APPDATA: path.join(dir, 'khong-co') , LOCALAPPDATA: path.join(dir, 'khong-co') }, home: path.join(dir, 'khong-co') } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  const html = await page.text();
  const req = (p, opts = {}) => fetch(base + p, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const write = (p, body, headers = {}) => req(p, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...headers } });
  return { dir, root, port, base, app, cookie, html, req, write, close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } };
}

test('Máy chủ: bảo vệ (Host, Origin, mã thông báo, X-Nhip, Content-Type) và chỉ phục vụ tệp của ứng dụng', { skip }, async () => {
  const s = await startServer();
  const http = await import('node:http');
  const raw = (headers, p = '/api/health') => new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: s.port, path: p, headers }, (res) => { res.resume(); resolve(res.statusCode); });
    r.end();
  });
  try {
    assert.match(s.cookie, new RegExp(`^nhip_token_${s.port}=[0-9a-f]{64}$`), 'cookie tên theo cổng (tools/lib/cookie.mjs)');
    assert.match(s.html, /<meta name="nhip-server" content="1">/);
    assert.equal(await raw({ Host: 'evil.example:80', Cookie: s.cookie }), 421, 'Host lạ (DNS rebinding)');
    assert.equal((await fetch(`${s.base}/api/health`)).status, 401, 'thiếu cookie');
    assert.equal((await s.req('/api/health', { headers: { Origin: 'null' } })).status, 403, 'Origin null (trang file://, iframe)');
    assert.equal((await s.req('/api/health', { headers: { Origin: 'https://evil.example' } })).status, 403, 'Origin lạ');
    assert.equal((await s.req('/api/health')).status, 200);
    assert.equal((await s.req('/api/tx', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })).status, 403, 'thiếu X-Nhip');
    assert.equal((await s.req('/api/tx', { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain', 'X-Nhip': '1' } })).status, 415, 'form trang lạ');
    for (const p of ['/tools/bi-mat.mjs', '/du-lieu/nhip.db', '/du-lieu/.token', '/../package.json', '/%2e%2e/x']) {
      assert.notEqual((await s.req(p)).status, 200, `không được phục vụ ${p}`);
    }
    assert.equal((await s.req('/js/a.js')).status, 200);
    assert.equal((await s.req('/data/content.js')).status, 200);
  } finally { await s.close(); }
});

test('Máy chủ: CSDL trống → nhập sao lưu → tx → dựng lại; tệp đính kèm; SSE báo tab khác; tải lên vào inbox', { skip }, async () => {
  const s = await startServer();
  try {
    assert.deepEqual(await (await s.req('/api/state')).json(), { empty: true });
    const TA = loadApp();
    const state = plain(TA.store.migrate(TA.seed.build('2026-09-25')));
    let r = await s.write('/api/import', { app: 'nhip-toeic', data: state, files: [{ id: 'file_1', name: 'bai.txt', type: 'text/plain', addedAt: '2026-09-25T00:00:00Z', data: Buffer.from('xin chào').toString('base64') }] });
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal((await r.json()).files, 1);
    r = await s.req('/api/state');
    const rev0 = Number(r.headers.get('x-rev'));
    assert.deepEqual(await r.json(), state);
    // SSE: tab khác nhận "change"
    const ctrl = new AbortController();
    const es = await s.req('/api/events', { signal: ctrl.signal });
    const reader = es.body.getReader();
    const got = (async () => { let t = ''; for (;;) { const { value, done } = await reader.read(); if (done) return t; t += Buffer.from(value).toString(); if (t.includes('event: change')) return t; } })();
    const card = state.vocab[0];
    r = await s.write('/api/tx', { client: 'tab-a', ops: [{ op: 'put', coll: 'vocab', id: card.id, value: { ...card, meaning: 'nghĩa mới' } }] });
    const j = await r.json();
    assert.ok(j.rev > rev0);
    assert.match(await got, /"client":"tab-a"/);
    ctrl.abort();
    const after = await (await s.req('/api/state')).json();
    assert.equal(after.vocab[0].meaning, 'nghĩa mới');
    assert.equal(after.vocab.length, state.vocab.length, 'thứ tự và số thẻ giữ nguyên');
    // Tệp đính kèm: PUT → GET đúng byte; DELETE
    r = await s.req('/api/files/file_2', { method: 'PUT', body: Buffer.from([1, 2, 3]), headers: { 'X-Nhip': '1', 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent('Đề thi.pdf') } });
    assert.equal(r.status, 200);
    r = await s.req('/api/files/file_2');
    assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
    assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''%C4%90%E1%BB%81/);
    assert.equal(await (await s.req('/api/files/file_1')).text(), 'xin chào');
    assert.equal((await (await s.req('/api/files/file_2', { method: 'DELETE', headers: { 'X-Nhip': '1' } })).json()).ok, true);
    assert.equal((await s.req('/api/files/file_2')).status, 404);
    // Sao lưu, xuất
    r = await s.write('/api/backup', {});
    assert.match((await r.json()).file, /nhip-\d{4}-\d{2}-\d{2}\.db$/);
    const exp = await (await s.req('/api/export')).json();
    assert.equal(exp.app, 'nhip-toeic');
    assert.equal(exp.data.vocab.length, state.vocab.length);
    // Tải lên vào content/_inbox/<ngày>/ kèm _meta.json; không ghi đè tệp trùng tên
    for (let i = 0; i < 2; i++) {
      r = await s.req(`/api/inbox?date=2026-09-25&name=${encodeURIComponent('BTVN buổi 12.pdf')}&note=${encodeURIComponent('cô gửi')}`, { method: 'POST', body: Buffer.from('%PDF-1.4 x'), headers: { 'X-Nhip': '1', 'Content-Type': 'application/pdf' } });
      assert.equal(r.status, 200);
    }
    const inbox = path.join(s.root, 'content', '_inbox', '2026-09-25');
    assert.deepEqual(fs.readdirSync(inbox).sort(), ['BTVN buổi 12-2.pdf', 'BTVN buổi 12.pdf', '_meta.json']);
    assert.equal(JSON.parse(fs.readFileSync(path.join(inbox, '_meta.json'), 'utf8')).files[0].note, 'cô gửi');
    r = await s.req('/api/inbox?date=../../x&name=a.pdf', { method: 'POST', body: 'x', headers: { 'X-Nhip': '1' } });
    assert.equal(r.status, 400);
    // Danh sách hộp thư cho trang "Gửi tài liệu": lấy từ node tools/content.mjs status --json (_meta.json không phải tài liệu)
    fs.cpSync(path.join(ROOT, 'tools'), path.join(s.root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
    fs.mkdirSync(path.join(s.root, 'content', 'schema'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'content', 'schema', 'session.schema.json'), path.join(s.root, 'content', 'schema', 'session.schema.json'));
    r = await s.req('/api/inbox');
    assert.equal(r.status, 200);
    const list = await r.json();
    assert.deepEqual(list.files.map((x) => [x.name, x.note, x.done]), [['2026-09-25/BTVN buổi 12-2.pdf', 'cô gửi', false], ['2026-09-25/BTVN buổi 12.pdf', 'cô gửi', false]]);
  } finally { await s.close(); }
});

test('Máy chủ: Cài đặt → Trợ lý AI → Tự cài (GET xem, POST cài; cần X-Nhip), trên thư mục nhà giả', { skip }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-home-'));
  const env = { APPDATA: path.join(home, 'Roaming'), LOCALAPPDATA: path.join(home, 'Local') };
  fs.mkdirSync(path.join(env.APPDATA, 'Claude'), { recursive: true });
  const s = await startServer({ setupEnv: { env, home } });
  try {
    let r = await s.req('/api/setup-ai');
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).rows.map((x) => [x.label, x.status]), [['Claude Desktop', 'missing']]);
    r = await s.req('/api/setup-ai', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } });
    assert.equal(r.status, 403, 'thiếu X-Nhip');
    r = await s.write('/api/setup-ai', {});
    assert.equal(r.status, 200);
    const rows = (await r.json()).rows;
    assert.equal(rows[0].changed, true);
    const cfg = JSON.parse(fs.readFileSync(path.join(env.APPDATA, 'Claude', 'claude_desktop_config.json'), 'utf8'));
    assert.deepEqual(cfg.mcpServers.nhip.args, [path.join(s.root, 'tools', 'mcp-server.mjs')]);
    assert.match(s.html, /<meta name="nhip-root" content="[^"]+">/, 'trang biết thư mục dự án để in cấu hình tự dán');
  } finally { await s.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test('Máy chủ: /api/dict tra lõi offline; chỉ gọi mạng khi online=1 (công cụ giả, đếm lần gọi), đệm SQLite; phục vụ data/tu-dien-loi.js', { skip }, async () => {
  const { serializeCore } = await import('../lib/dict-core.mjs');
  const { NetError } = await import('../lib/wikimedia.mjs');
  const calls = [];
  const words = {
    spell: async () => ({ available: true, results: new Map() }),
    ipa: async () => null,
    dict: async (w, pos) => {
      calls.push([w, pos]);
      if (w === 'mat-mang') throw new NetError('không kết nối được vi.wiktionary.org');
      return { wikt: { senses: [{ pos: 'n', en: 'An item of information put into a medium.', examples: [] }], forms: {}, synonyms: ['log'], antonyms: [], collocations: ['keep a record'] },
        vi: { senses: [{ pos: 'n', vi: 'hồ sơ, biên bản' }] }, datamuse: { syn: ['register'], ant: [], colloc: [{ text: 'criminal record', score: 1 }] } };
    },
  };
  const s = await startServer({ words });
  try {
    fs.writeFileSync(path.join(s.root, 'data', 'tu-dien-loi.js'), serializeCore({ v: 1, w: {
      record: { p: ['n', 'v'], f: { pl: 'records', pa: 'recorded', ing: 'recording', s: 'records' }, g: { n: ['anything providing permanent evidence'], v: ['make a record of'] }, l: { c: 'A2', gb: 1089 } },
    } }));
    let res = await s.req('/api/dict?w=records&pos=n');
    let r = await res.json();
    assert.deepEqual(Object.keys(r), ['word', 'cached', 'view']);
    assert.deepEqual([r.view.lemma, r.view.status.online, r.view.senses[0].enSource, r.view.level.gb], ['record', 'none', 'oewn', 1089]);
    assert.match(res.headers.get('server-timing') || '', /online;desc="none"/);
    assert.equal(calls.length, 0, 'online=0: không gọi mạng');
    res = await s.req('/api/dict?w=record&pos=n&online=1');
    r = await res.json();
    assert.equal(r.cached, false);
    assert.ok(r.view.looseVi.some((x) => x.source === 'vi-wiktionary' && x.vi === 'hồ sơ, biên bản'));
    assert.ok(r.view.extra.collocations.some((x) => x.text === 'keep a record' && x.source === 'wiktionary'));
    assert.ok(Buffer.byteLength(JSON.stringify(r), 'utf8') <= 8192);
    assert.deepEqual(calls, [['record', 'n']]);
    r = await (await s.req('/api/dict?w=Record&pos=n&online=1')).json();
    assert.equal(r.cached, true, 'kết quả trực tuyến đệm trong SQLite (dict_cache)');
    assert.equal(calls.length, 1);
    const row = s.app.db.db.prepare('SELECT word, pos FROM dict_cache').all();
    assert.deepEqual(row.map((x) => [x.word, x.pos]), [['record', 'n']]);
    const bad = await s.req('/api/dict?w=mat-mang&online=1');
    assert.equal(bad.status, 502);
    assert.match((await bad.json()).error, /không kết nối/);
    assert.equal((await s.req('/api/dict')).status, 400);
    assert.equal((await fetch(`${s.base}/api/dict?w=record`)).status, 401, 'cần cookie như mọi API');
    const st = await fetch(`${s.base}/data/tu-dien-loi.js`);
    assert.equal(st.status, 200, 'trang nạp được lõi từ điển');
    assert.match(st.headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${s.base}/data/khac.js`)).status, 404, 'tệp khác trong data/ vẫn không phục vụ');
  } finally { await s.close(); }
});

test('Máy chủ: /api/spell và /api/ipa cho ô nhập từ vựng (công cụ giả, không gọi mạng); lỗi mạng thành 502', { skip }, async () => {
  const calls = [];
  const words = {
    spell: async (texts) => { calls.push(['spell', texts]); return { available: true, results: new Map([[texts[0], texts[0] === 'recieve' ? [{ word: 'recieve', suggestions: ['receive'] }] : []]]) }; },
    ipa: async (w, pos, accent) => {
      calls.push(['ipa', w, pos, accent]);
      if (w === 'mat-mang') { const { NetError } = await import('../lib/wikimedia.mjs'); throw new NetError('không kết nối được en.wiktionary.org'); }
      return w === 'record' ? {
        ipa: pos === 'v' ? '/rɪˈkɔːd/' : '/ˈrekɔːd/', exact: true, accent, ipa2: '/rɪˈkɔːrd/', accent2: 'us',
        check: { ipa: '/rɪˈkɔːd/', status: 'kiem-cheo', code: 'ok', witnesses: [{ source: 'britfone', ipa: '/rɪˈkɔːd/', agree: true, stressOk: true }], notes: [] },
      } : null;
    },
  };
  const s = await startServer({ words });
  try {
    let r = await (await s.req('/api/spell?w=recieve')).json();
    assert.deepEqual(r.errors, [{ word: 'recieve', suggestions: ['receive'] }]);
    assert.equal(r.available, true);
    r = await (await s.req('/api/ipa?w=record&pos=v&accent=uk')).json();
    assert.deepEqual([r.ipa, r.source, r.accent], ['/rɪˈkɔːd/', 'wiktionary', 'uk']);
    assert.deepEqual([r.ipa2, r.accent2, r.check.status, r.check.witnesses[0].source], ['/rɪˈkɔːrd/', 'us', 'kiem-cheo', 'britfone'], 'giọng còn lại và kiểm chéo cho huy hiệu của panel từ');
    r = await (await s.req('/api/ipa?w=xqzt')).json();
    assert.equal(r.ipa, null);
    const bad = await s.req('/api/ipa?w=mat-mang');
    assert.equal(bad.status, 502);
    assert.match((await bad.json()).error, /không kết nối/);
    assert.equal((await s.req('/api/ipa')).status, 400);
    assert.equal((await fetch(s.base + '/api/spell?w=x')).status, 401, 'cần cookie như mọi API');
    assert.deepEqual(calls.filter((c) => c[0] === 'ipa').map((c) => c[3]), ['uk', 'us', 'us']);
  } finally { await s.close(); }
});

test('remote.js: không để SSE adopt ghi đè sửa đổi mới phát sinh trong lúc tải /api/state', async () => {
  const events = new Map();
  let resolveState;
  let stateCalls = 0;
  const timers = new Set();
  const esInstance = {
    addEventListener(type, fn) { events.set(type, fn); },
    set onerror(fn) {},
    set onopen(fn) {},
  };
  const window = { addEventListener() {}, TA_CONTENT: null };
  const document = {
    querySelector(sel) { return sel === 'meta[name="nhip-server"]' ? { content: '1' } : null; },
    addEventListener() {},
  };
  const ctx = vm.createContext({
    window,
    document,
    console,
    Intl,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    setTimeout(fn, ms, ...a) { const id = setTimeout(fn, ms, ...a); timers.add(id); return id; },
    clearTimeout(id) { timers.delete(id); clearTimeout(id); },
    Proxy,
    WeakMap,
    Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '' },
    EventSource: function EventSource() { return esInstance; },
    fetch: async (url) => {
      if (String(url).startsWith('/api/state')) {
        stateCalls += 1;
        if (stateCalls === 1) {
          return { ok: true, status: 200, headers: { get: () => '1' }, async text() { return '{"empty":true}'; } };
        }
        const text = await new Promise((resolve) => { resolveState = resolve; });
        return { ok: true, status: 200, headers: { get: () => '2' }, async text() { return text; } };
      }
      return { ok: true, status: 200, headers: { get: () => '1' }, async text() { return '{"empty":true}'; }, async json() { return { ok: true, rev: 1 }; } };
    },
  });
  try {
    for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    const TA = window.TA;
    await TA.store.init();
    const base = plain(TA.store.get());

    // Tab nhận sự kiện SSE change rev=2 khi chưa có thay đổi
    const onChange = events.get('change');
    assert.equal(typeof onChange, 'function');
    const pendingLoad = onChange({ data: JSON.stringify({ client: 'tab-other', rev: 2 }) });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(typeof resolveState, 'function');

    // Trong khi /api/state đang bay, người học thêm từ mới ở tab này
    TA.store.update((s) => { TA.vocab.add(s, { word: 'resilient', meaning: 'bền bỉ', date: '2026-10-01' }); });
    assert.equal(TA.store.get().vocab.length, 1);

    // /api/state cũ trả về: phải bị bỏ qua, không được adopt đè mất 'resilient'
    resolveState(JSON.stringify(base));
    await pendingLoad;
    assert.equal(TA.store.get().vocab.length, 1);
    assert.equal(TA.store.get().vocab[0].word, 'resilient');
  } finally {
    for (const id of timers) clearTimeout(id);
  }
});

test('Máy chủ: POST /api/import bỏ qua id tệp không hợp lệ, chỉ nhập id khớp FILE_ID_RE', { skip }, async () => {
  const s = await startServer();
  try {
    const TA = loadApp();
    const state = plain(TA.store.defaults());
    const b64 = Buffer.from('hop-le').toString('base64');
    const r = await s.write('/api/import', {
      app: 'nhip-toeic',
      data: state,
      files: [
        { id: '../x', name: 'bad1.txt', type: 'text/plain', data: b64 },
        { id: 'a/b', name: 'bad2.txt', type: 'text/plain', data: b64 },
        { id: 'file_ok1', name: 'ok.txt', type: 'text/plain', data: b64 },
      ],
    });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.files, 1);
    const list = await (await s.req('/api/files')).json();
    assert.deepEqual(list.map((f) => f.id), ['file_ok1']);
  } finally { await s.close(); }
});

test('SQLite: knownWords ghi, dựng lại, xoá một từ; CSDL cũ chưa có khoá thì trả {"words":{}}', { skip }, async () => {
  const TA = loadApp();
  const dir = tmp();
  try {
    const h = await openDb(path.join(dir, 'nhip.db'));
    const read = () => JSON.parse(db.assembleState(h).body).knownWords;
    const state = TA.store.migrate(TA.seed.build('2026-09-25'));
    db.importState(h, plain(state));
    h.db.exec("DELETE FROM meta WHERE key = 'knownWords'");
    assert.deepEqual(read(), { words: {} }, 'CSDL của bản cũ');
    const old = plain(state);
    delete old.knownWords;
    db.importState(h, old);
    assert.deepEqual(read(), { words: {} }, 'nhập trạng thái chưa có vùng này');

    const tracker = TA.remote.makeTracker();
    const live = TA.store.migrate(plain(state));
    const sync = () => { db.applyOps(h, plain(tracker.flush(live)), 'test'); return read(); };
    TA.known.add(tracker.root(live), 'résumé', 'lookup', '2026-09-25');
    TA.known.add(tracker.root(live), 'resume', 'review', '2026-09-26');
    assert.deepEqual(sync(), { words: { résumé: { at: '2026-09-25', src: 'lookup' }, resume: { at: '2026-09-26', src: 'review' } } });
    TA.known.remove(tracker.root(live), 'résumé');
    assert.deepEqual(sync(), { words: { resume: { at: '2026-09-26', src: 'review' } } });
    assert.deepEqual(db.exportState(h).data.knownWords, read(), 'bản xuất sao lưu có đủ');
  } finally { cleanup(dir); }
});

test('Máy chủ: hai cửa sổ cùng đánh dấu "Đã biết" thì gộp cả hai (merge3 khi gửi lại hộp thư đi)', { skip }, async () => {
  const s = await startServer();
  try {
    const TA = loadApp();
    const base = plain(TA.store.migrate(TA.seed.build('2026-09-25')));
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: base })).status, 200);
    const rev0 = Number((await s.req('/api/state')).headers.get('x-rev'));
    // Cửa sổ B sửa lúc mất kết nối: thao tác nằm trong hộp thư đi, kèm bản gốc
    const tracker = TA.remote.makeTracker();
    const copy = TA.store.migrate(plain(base));
    TA.known.add(tracker.root(copy), 'resume', 'lookup', '2026-09-25');
    const ops = tracker.flush(copy);
    const bases = Object.fromEntries(ops.filter((o) => o.base).map((o) => [`${o.coll}\u0001${o.id}`, o.base]));
    // Cửa sổ A ghi trước
    const theirs = { words: { itinerary: { at: '2026-09-25', src: 'review' } } };
    assert.equal((await s.write('/api/tx', { client: 'tab-a', ops: [{ op: 'put', coll: 'meta', id: 'knownWords', value: theirs }] })).status, 200);
    // Cửa sổ B mở lại: remote.js đọc hộp thư đi và gộp
    const mem = new Map([['nhip-toeic:outbox:tab-b', JSON.stringify({ at: '2026-09-25T10:00:00.000Z', baseRev: rev0, ops: plain(ops), bases })]]);
    const localStorage = {
      getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
      key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
    };
    const window = { addEventListener() {}, TA_CONTENT: null };
    const later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; };
    const ctx = vm.createContext({
      window, console: { ...console, warn() {} }, Intl, Date, Math, JSON, URL, URLSearchParams, Proxy, WeakMap, Blob: class {}, localStorage, location: { hash: '' },
      setTimeout: later, clearTimeout, setInterval: () => 0, clearInterval() {},
      document: { querySelector: (q) => (q === 'meta[name="nhip-server"]' ? { content: '1' } : null), addEventListener() {} },
      EventSource: function EventSource() { return { addEventListener() {}, close() {} }; },
      fetch: (url, opts) => s.req(url, opts),
    });
    for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
    await window.TA.store.init();
    const after = await (await s.req('/api/state')).json();
    assert.deepEqual(Object.keys(after.knownWords.words).sort(), ['itinerary', 'resume']);
    assert.deepEqual(Object.keys(plain(window.TA.store.get().knownWords.words)).sort(), ['itinerary', 'resume']);
    assert.equal(mem.has('nhip-toeic:outbox:tab-b'), false, 'hộp thư đã gửi xong');
  } finally { await s.close(); }
});

test('Máy chủ: tx ghi "Đã biết" với baseRev cũ thì 409 và không ghi gì; phiên tự ghi và thao tác khác thì qua', { skip }, async () => {
  const s = await startServer();
  try {
    const TA = loadApp();
    const base = plain(TA.store.migrate(TA.seed.build('2026-09-25')));
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: base })).status, 200);
    const rev0 = Number((await s.req('/api/state')).headers.get('x-rev'));
    const kw = (word) => ({ op: 'put', coll: 'meta', id: 'knownWords', value: { words: { [word]: { at: '2026-09-25', src: 'lookup' } } } });
    const card = { op: 'put', coll: 'vocab', id: base.vocab[0].id, value: { ...base.vocab[0], meaning: 'nghĩa của B' } };
    const tx = (client, ops, baseRev = rev0) => s.write('/api/tx', { client, baseRev, ops });
    assert.equal((await tx('tab-a', [kw('itinerary')])).status, 200);
    const r = await tx('tab-b', [card, kw('resume')]);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, 'knownWords-conflict');
    let state = await (await s.req('/api/state')).json();
    assert.deepEqual(Object.keys(state.knownWords.words), ['itinerary']);
    assert.equal(state.vocab[0].meaning, base.vocab[0].meaning, 'cả gói bị từ chối');
    assert.equal((await tx('tab-a', [kw('itinerary')])).status, 200, 'phiên tự ghi không tự xung đột');
    assert.equal((await tx('tab-b', [card])).status, 200, 'gói không ghi "Đã biết" thì không kiểm');
    state = await (await s.req('/api/state')).json();
    const rev1 = Number((await s.req('/api/state')).headers.get('x-rev'));
    assert.equal((await tx('tab-b', [kw('resume')], rev1)).status, 200);
    // Nhập sao lưu thay cả CSDL cũng tính là đã sửa
    assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: state })).status, 200);
    assert.equal((await tx('tab-b', [kw('resume')], rev1)).status, 409);
  } finally { await s.close(); }
});

/** Một cửa sổ chạy remote.js thật trên máy chủ thử; localStorage chung như hai tab cùng địa chỉ. */
async function openWindow(s, mem, { beforeTx = null } = {}) {
  const localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k),
    key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
  };
  const window = { addEventListener() {}, TA_CONTENT: null };
  const later = (fn, ms) => { const t = setTimeout(fn, ms); t.unref(); return t; };
  const posts = [];
  const ctx = vm.createContext({
    window, console: { ...console, warn() {}, error() {} }, Intl, Date, Math, JSON, URL, URLSearchParams, Proxy, WeakMap, Blob: class {}, localStorage, location: { hash: '' },
    setTimeout: later, clearTimeout, setInterval: () => 0, clearInterval() {},
    document: { querySelector: (q) => (q === 'meta[name="nhip-server"]' ? { content: '1' } : null), addEventListener() {} },
    EventSource: function EventSource() { return { addEventListener() {}, close() {} }; },
    fetch: async (url, opts) => {
      if (url !== '/api/tx') return s.req(url, opts);
      if (beforeTx) await beforeTx(posts.length);
      const r = await s.req(url, opts);
      posts.push(r.status);
      return r;
    },
  });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  await window.TA.store.init();
  return { TA: window.TA, posts };
}
const until = async (ok, what) => {
  for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 15)); }
  assert.fail(`chờ quá lâu: ${what}`);
};
const serverWords = async (s) => Object.keys((await (await s.req('/api/state')).json()).knownWords.words).sort();
const mark = (w, word) => { w.TA.store.update((st) => { w.TA.known.add(st, word, 'lookup'); }); w.TA.store.saveNow(); };
const seedServer = async (s) => {
  const base = plain(loadApp().store.migrate(loadApp().seed.build('2026-09-25')));
  assert.equal((await s.write('/api/import', { app: 'nhip-toeic', data: base })).status, 200);
  return base;
};

for (const gap of [0, 10, 50]) {
  test(`Máy chủ: hai cửa sổ trực tuyến cùng đánh dấu "Đã biết" cách nhau ${gap} ms thì giữ cả hai từ`, { skip }, async () => {
    const s = await startServer();
    try {
      await seedServer(s);
      const mem = new Map();
      const a = await openWindow(s, mem);
      const b = await openWindow(s, mem);
      mark(a, 'itinerary');
      if (gap) await new Promise((r) => setTimeout(r, gap));
      mark(b, 'resume');
      await until(async () => (await serverWords(s)).length === 2, 'đủ hai từ trên máy chủ');
      assert.deepEqual(await serverWords(s), ['itinerary', 'resume']);
      assert.equal([...a.posts, ...b.posts].filter((x) => x === 409).length, 1, 'đúng một bên bị 409 rồi gộp');
      await until(() => Object.keys(b.TA.store.get().knownWords.words).length === 2, 'cửa sổ B nạp lại đủ hai từ');
      assert.deepEqual([...mem.keys()].filter((k) => k.startsWith('nhip-toeic:outbox')), [], 'không còn gì chờ gửi');
    } finally { await s.close(); }
  });
}

test('remote.js: cửa sổ khác ghi "Đã biết" rồi cửa sổ này sửa thẻ trước khi kịp nạp lại, lượt đánh dấu sau vẫn không đè mất', { skip }, async () => {
  const s = await startServer();
  try {
    const base = await seedServer(s);
    const mem = new Map();
    const b = await openWindow(s, mem);
    let hold = null;
    const a = await openWindow(s, mem);
    mark(b, 'resume');
    await until(async () => (await serverWords(s)).length === 1, 'B ghi xong');
    // A chấm thẻ (rev của A nhảy qua lần ghi của B) và đánh dấu ngay trước khi nạp lại xong
    const adopt = a.TA.store.adopt;
    a.TA.store.adopt = () => false;
    a.TA.store.update((st) => { a.TA.vocab.update(st, base.vocab[0].id, { meaning: 'nghĩa của A' }); });
    a.TA.store.saveNow();
    await until(() => a.posts.length === 1, 'A gửi thẻ');
    await new Promise((r) => setTimeout(r, 30));
    a.TA.store.adopt = adopt;
    mark(a, 'itinerary');
    await until(async () => (await serverWords(s)).length === 2, 'đủ hai từ');
    assert.deepEqual(await serverWords(s), ['itinerary', 'resume']);
    assert.deepEqual(a.posts, [200, 409, 200]);
  } finally { await s.close(); }
});

test('remote.js: 409 lặp lại thì gộp lại có giới hạn, không lặp vô hạn, không mất từ', { skip }, async () => {
  const s = await startServer();
  try {
    await seedServer(s);
    const mem = new Map();
    let n = 0, storm = 3;
    const other = () => s.write('/api/tx', { client: 'tab-khac', ops: [{ op: 'put', coll: 'meta', id: 'knownWords', value: { words: { [`khac${n}`]: { at: '2026-09-25', src: 'lookup' } } } }] });
    const a = await openWindow(s, mem, { beforeTx: async () => { if (n < storm) { n += 1; await other(); } } });
    // Ba lần liền bị chen: lần thứ tư lọt
    mark(a, 'itinerary');
    await until(() => a.posts.includes(200), 'lọt sau ba lần bị chen');
    assert.deepEqual(a.posts, [409, 409, 409, 200]);
    assert.deepEqual(await serverWords(s), ['itinerary', 'khac3']);
    // Bị chen mãi: dừng sau 5 lượt, cất vào hộp thư đi rồi chờ lượt thử lại (lùi dần)
    await new Promise((r) => setTimeout(r, 100));
    a.posts.length = 0;
    storm = Infinity;
    mark(a, 'resume');
    await until(() => a.posts.length >= 5, 'đủ 5 lượt');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(a.posts, [409, 409, 409, 409, 409]);
    assert.ok([...mem.keys()].some((k) => k.startsWith('nhip-toeic:outbox:tab-')), 'phần chưa gửi được cất lại');
    storm = 0;
    a.TA.store.saveNow();
    await until(async () => (await serverWords(s)).includes('resume'), 'hết chen thì gửi được');
  } finally { await s.close(); }
});
