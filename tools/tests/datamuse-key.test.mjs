/**
 * Khoá API Datamuse từ 2027 (docs/luu-tru/ke-hoach-v3.md mục 10, quyết định 10): người học tạo khoá, lưu ở du-lieu/.datamuse-key; công cụ
 * (lệnh dict, MCP nhip_lookup_word, máy chủ Nhip.cmd) đọc tệp và gửi khoá tới api.datamuse.com trong tham số truy vấn, KHÔNG BAO
 * GIỜ in ra nhật ký hay báo cáo, không đưa vào bộ đệm, header hay lời nhắn lỗi. Đọc tệp bằng fs giả; mạng giả (fixtureFetch, fetch
 * tiêm); không gọi mạng, không đọc du-lieu/ thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import util from 'node:util';
import { ROOT } from '../lib/content.mjs';
import { readDatamuseKey, onlineClients, clientsFromEnv, lookupOnline, DATAMUSE_KEY_FILE } from '../lib/dict-online.mjs';
import { datamuseWords, createClient, fixtureFetch, NetError, DATAMUSE_KEY_PARAM } from '../lib/wikimedia.mjs';
import { tmpProject, cliAt } from './mock-env.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

const KEY = 'khoa-gia-0123456789';
const SECRET = 'BI-MAT-SECRET-9876';
const FILE = path.join(ROOT, 'du-lieu', '.datamuse-key'); // chỉ là tên khoá của fs giả: test không đọc tệp này
const BOM = String.fromCharCode(0xfeff);
const WIKI = '==English==\n===Noun===\n{{en-noun}}\n# An item of [[information]].\n';

/** fs giả: chỉ có các tệp trong files; ghi lại tệp đã đọc. */
function fakeFs(files) {
  return {
    reads: [],
    readFileSync(f) {
      this.reads.push(f);
      if (Object.prototype.hasOwnProperty.call(files, f)) return files[f];
      throw Object.assign(new Error(`ENOENT: ${f}`), { code: 'ENOENT' });
    },
  };
}
const read = (content) => readDatamuseKey(fakeFs({ [FILE]: content }), FILE);
const hostOf = (u) => new URL(u).hostname;

test('Khoá Datamuse: tên tệp mặc định là du-lieu/.datamuse-key của dự án; tên tham số là hằng số ghi chú trong wikimedia.mjs', () => {
  assert.equal(path.relative(ROOT, DATAMUSE_KEY_FILE).split(path.sep).join('/'), 'du-lieu/.datamuse-key');
  assert.match(DATAMUSE_KEY_PARAM, /^[a-z][a-z_]{0,15}$/);
  // Tên tham số chưa kiểm chứng được với tài liệu Datamuse (www.datamuse.com bị chặn khỏi môi trường dựng): phải ghi rõ ngay trên hằng số
  const src = fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'wikimedia.mjs'), 'utf8');
  const at = src.indexOf('export const DATAMUSE_KEY_PARAM');
  assert.ok(at > 0 && src.slice(Math.max(0, at - 800), at).includes('CHƯA kiểm chứng'), 'hằng số DATAMUSE_KEY_PARAM phải ghi tên tham số chưa kiểm chứng');
});

test('Khoá Datamuse: đọc tệp (fs giả): một dòng là khoá, "tên=khoá", bỏ ghi chú, dòng trống, BOM, CRLF; sai dạng thì không gửi và không lộ nội dung tệp', () => {
  const ok = { param: DATAMUSE_KEY_PARAM, value: KEY };
  assert.equal(readDatamuseKey(fakeFs({}), FILE), null, 'không có tệp: không gửi khoá (Datamuse không cần khoá tới hết 2026)');
  assert.equal(read(''), null);
  assert.equal(read('\n   \n# chỉ có ghi chú\n'), null);
  assert.deepEqual(read(KEY), ok);
  assert.deepEqual(read(`${KEY}\n`), ok);
  assert.deepEqual(read(`# khoá Datamuse của tôi\r\n\r\n  ${KEY}  \r\ndòng sau bỏ qua\r\n`), ok, 'dòng đầu không phải ghi chú');
  assert.deepEqual(read(`${BOM}${KEY}`), ok, 'BOM của Notepad');
  assert.deepEqual(read('QUJDREVGR0hJSktM=='), { param: DATAMUSE_KEY_PARAM, value: 'QUJDREVGR0hJSktM==' }, 'khoá base64 có = đệm cuối');
  // Tài liệu Datamuse ghi tên tham số khác thì người học ghi "tên=khoá"
  assert.deepEqual(read(`key=${KEY}`), { param: 'key', value: KEY });
  assert.deepEqual(read(`api_key=${KEY}`), { param: 'api_key', value: KEY });
  // Sai dạng: không có value, lời nhắn không chứa bất cứ phần nào của tệp
  const bads = [`${SECRET} có dấu cách`, `"${SECRET}-0123"`, `${SECRET}&max=1000`, 'ngắn', `max=${SECRET}-0123`, `rel_syn=${SECRET}-0123`, `ml=${SECRET}-0123`,
    `${'a'.repeat(17)}=${SECRET}-0123`, `khoá-có-dấu-${SECRET}`, `k=${SECRET}-0123=x`, `${SECRET}\u0000-0123`];
  for (const content of bads) {
    const r = read(content);
    assert.ok(r && r.bad && !('value' in r), content);
    assert.ok(!JSON.stringify(r).includes(SECRET), `lời nhắn lộ nội dung tệp: ${content}`);
    assert.match(r.bad, /^tệp khoá Datamuse \(du-lieu\/\.datamuse-key\) sai dạng: ghi một dòng là khoá, hoặc "tên-tham-số=khoá" theo tài liệu Datamuse; chưa gửi khoá$/);
  }
});

test('Khoá Datamuse: datamuseWords gửi khoá trong tham số truy vấn tới api.datamuse.com, header vẫn hai mục, không khoá thì như cũ', async () => {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }); };
  const client = createClient({ fetch, minIntervalMs: 0 });
  await datamuseWords(client, { rel_syn: 'record' }, { key: { param: DATAMUSE_KEY_PARAM, value: KEY } });
  await datamuseWords(client, { rel_syn: 'record' });
  await datamuseWords(client, { rel_ant: 'record' }, { key: { param: 'key', value: KEY } });
  await datamuseWords(client, { rel_ant: 'record' }, { key: { value: '' } });
  await datamuseWords(client, { rel_jjb: 'record' }, { key: null });
  await datamuseWords(client, { rel_bga: 'record' }, { key: { value: KEY } });
  const q = calls.map((c) => new URL(c.url).searchParams);
  assert.deepEqual(calls.map((c) => hostOf(c.url)), Array(6).fill('api.datamuse.com'));
  assert.deepEqual([q[0].get(DATAMUSE_KEY_PARAM), q[0].get('rel_syn'), q[0].get('max')], [KEY, 'record', '20']);
  assert.equal(q[1].has(DATAMUSE_KEY_PARAM), false, 'không có khoá thì không có tham số');
  assert.deepEqual([q[2].get('key'), q[2].has(DATAMUSE_KEY_PARAM)], [KEY, false], 'tên tham số theo tệp');
  assert.deepEqual([q[3].has(DATAMUSE_KEY_PARAM), q[4].has(DATAMUSE_KEY_PARAM)], [false, false], 'khoá rỗng hoặc null: không gửi');
  assert.equal(q[5].get(DATAMUSE_KEY_PARAM), KEY, 'không ghi tên: dùng DATAMUSE_KEY_PARAM');
  for (const c of calls) {
    assert.deepEqual(Object.keys(c.init.headers).sort(), ['Accept', 'User-Agent'], 'khoá không đi trong header');
    assert.ok(!JSON.stringify(c.init.headers).includes(KEY));
    assert.equal(c.init.method, 'GET');
    assert.equal(c.init.body, undefined);
  }
});

test('Khoá Datamuse: lookupOnline chỉ gửi khoá tới Datamuse (Wiktionary không nhận), đọc lại khoá mỗi lần tra; đối tượng máy khách và kết quả không chứa khoá', async () => {
  let current = { param: DATAMUSE_KEY_PARAM, value: KEY };
  const f = fixtureFetch({ en: { record: WIKI, agenda: WIKI }, vi: {}, datamuse: {} });
  const clients = onlineClients({ fetch: f, minIntervalMs: 0, datamuseKey: () => current });
  const res = await lookupOnline(clients, [{ word: 'record', pos: 'n' }]);
  const urls = f.calls.map((u) => new URL(u));
  const dm = urls.filter((u) => u.hostname === 'api.datamuse.com');
  const wiki = urls.filter((u) => /wiktionary\.org$/.test(u.hostname));
  assert.equal(dm.length, 4, 'đồng nghĩa, trái nghĩa, tính từ đứng trước, từ đứng trước');
  assert.ok(dm.every((u) => u.searchParams.get(DATAMUSE_KEY_PARAM) === KEY));
  assert.equal(wiki.length, 2);
  assert.ok(wiki.every((u) => !u.search.includes(KEY) && !u.searchParams.has(DATAMUSE_KEY_PARAM)), 'Wiktionary không nhận khoá');
  assert.ok(res.get('record').wikt.senses.length, 'tra vẫn ra kết quả');
  // Không lộ khoá khi in hay ghi JSON
  for (const shown of [JSON.stringify(clients), util.inspect(clients, { depth: 8, showHidden: true }), JSON.stringify([...res]), String(clients.datamuseKey)]) {
    assert.ok(!shown.includes(KEY), shown.slice(0, 200));
  }
  // Tệp đổi giữa hai lần tra: lần sau theo tệp mới (không có khoá thì không gửi; "tên=khoá" thì đúng tên)
  const before = f.calls.length;
  current = null;
  await lookupOnline(clients, [{ word: 'agenda', pos: 'n' }]);
  const second = f.calls.slice(before).map((u) => new URL(u)).filter((u) => u.hostname === 'api.datamuse.com');
  assert.equal(second.length, 4);
  assert.ok(second.every((u) => !u.searchParams.has(DATAMUSE_KEY_PARAM)));
  current = { param: 'key', value: KEY };
  const mid = f.calls.length;
  await lookupOnline(clients, [{ word: 'agenda2', pos: 'v' }]);
  const third = f.calls.slice(mid).map((u) => new URL(u)).filter((u) => u.hostname === 'api.datamuse.com');
  assert.ok(third.length >= 3 && third.every((u) => u.searchParams.get('key') === KEY && !u.searchParams.has(DATAMUSE_KEY_PARAM)));
  // Tệp sai dạng ({ bad }) coi như không có khoá
  current = { bad: 'sai dạng' };
  const last = f.calls.length;
  await lookupOnline(clients, [{ word: 'agenda3', pos: 'v' }]);
  assert.ok(f.calls.slice(last).map((u) => new URL(u)).filter((u) => u.hostname === 'api.datamuse.com').every((u) => !u.search.includes('sai')));
  // Bộ máy khách không có khoá (mặc định): như trước
  const plain = fixtureFetch({ en: { record: WIKI }, vi: {}, datamuse: {} });
  await lookupOnline(onlineClients({ fetch: plain, minIntervalMs: 0 }), [{ word: 'record', pos: 'n' }]);
  assert.ok(plain.calls.filter((u) => hostOf(u) === 'api.datamuse.com').every((u) => !new URL(u).searchParams.has(DATAMUSE_KEY_PARAM)));
});

test('Khoá Datamuse: lỗi mạng, lỗi HTTP và URL hỏng không đưa khoá vào lời nhắn', async () => {
  const key = { param: DATAMUSE_KEY_PARAM, value: KEY };
  // fetch lỗi mà thông báo chứa cả URL (như một số bản Node)
  const failing = createClient({ fetch: async (url) => { throw new Error(`request to ${url} failed`); }, minIntervalMs: 0 });
  await assert.rejects(datamuseWords(failing, { rel_syn: 'record' }, { key }), (e) => e instanceof NetError && /api\.datamuse\.com/.test(e.message) && !e.message.includes(KEY) && !e.message.includes('rel_syn'));
  // HTTP lỗi (khoá sai: 401, 403)
  for (const status of [401, 403, 429]) {
    const c = createClient({ fetch: async () => new Response('', { status, headers: { 'retry-after': '9999' } }), minIntervalMs: 0, maxRetries: 0 });
    await assert.rejects(datamuseWords(c, { rel_syn: 'record' }, { key }), (e) => e instanceof NetError && !e.message.includes(KEY), String(status));
  }
  // URL không hợp lệ: không in phần truy vấn
  const c = createClient({ fetch: async () => new Response('[]'), minIntervalMs: 0 });
  await assert.rejects(c.getJSON(`không-phải-url?${DATAMUSE_KEY_PARAM}=${KEY}`), (e) => e.code === 'url' && !e.message.includes(KEY) && /không-phải-url/.test(e.message));
  // Chuyển hướng ra ngoài danh sách bị chặn, khoá không đi theo
  const seen = [];
  const redirect = createClient({ fetch: async (url) => { seen.push(String(url)); return new Response(null, { status: 302, headers: { location: `https://example.com/x?${DATAMUSE_KEY_PARAM}=${KEY}` } }); }, minIntervalMs: 0 });
  await assert.rejects(datamuseWords(redirect, { rel_syn: 'record' }, { key }), (e) => e.code === 'url' && !e.message.includes(KEY));
  assert.deepEqual(seen.map(hostOf), ['api.datamuse.com'], 'chỉ một yêu cầu, tới Datamuse');
});

test('Khoá Datamuse: Datamuse trả 401 hoặc 403 (từ 2027 thiếu khoá, khoá sai hoặc sai tên tham số) thì lời nhắn chỉ cách sửa, không có khoá', async () => {
  const deny = (status) => async (url) => (hostOf(String(url)) === 'api.datamuse.com' ? new Response('', { status }) : fixtureFetch({ en: { record: WIKI }, vi: {}, datamuse: {} })(url));
  for (const status of [401, 403]) {
    // Có khoá: nhắc kiểm tra khoá và tên tham số (cách ghi "tên=khoá")
    const withKey = onlineClients({ fetch: deny(status), minIntervalMs: 0, datamuseKey: { param: DATAMUSE_KEY_PARAM, value: KEY } });
    await assert.rejects(lookupOnline(withKey, [{ word: 'record', pos: 'n' }]), (e) => e instanceof NetError && e.status === status
      && /api\.datamuse\.com trả HTTP \d+: Datamuse từ chối yêu cầu \(từ 2027 cần khoá API\); kiểm tra khoá trong du-lieu\/\.datamuse-key và tên tham số theo tài liệu Datamuse \(ghi "tên-tham-số=khoá" trong tệp\)$/.test(e.message)
      && !e.message.includes(KEY), String(status));
    // Chưa có khoá: nhắc tạo khoá
    const noKey = onlineClients({ fetch: deny(status), minIntervalMs: 0 });
    await assert.rejects(lookupOnline(noKey, [{ word: 'record', pos: 'n' }]), (e) => e instanceof NetError && /tạo khoá rồi lưu vào du-lieu\/\.datamuse-key$/.test(e.message), `không khoá ${status}`);
  }
  // Lỗi khác (500) giữ nguyên lời nhắn gốc
  const boom = onlineClients({ fetch: deny(500), minIntervalMs: 0, datamuseKey: { value: KEY } });
  await assert.rejects(lookupOnline(boom, [{ word: 'record', pos: 'n' }]), (e) => e instanceof NetError && e.status === 500 && !/khoá/.test(e.message));
});

test('Khoá Datamuse: clientsFromEnv đọc tệp (fs giả) mỗi lần tra; sai dạng thì báo không in; chế độ giả vẫn không ra mạng', async () => {
  const files = { [FILE]: `${KEY}\n` };
  const fs1 = fakeFs(files);
  let c = clientsFromEnv(fs1, { env: {}, keyFile: FILE });
  assert.deepEqual([c.fixture, c.hasKey, c.keyProblem], [false, true, '']);
  assert.deepEqual(c.datamuseKey(), { param: DATAMUSE_KEY_PARAM, value: KEY });
  assert.ok(!JSON.stringify(c).includes(KEY) && !util.inspect(c, { depth: 8, showHidden: true }).includes(KEY));
  delete files[FILE];
  assert.equal(c.datamuseKey(), null, 'xoá tệp: lần tra sau không gửi khoá');
  files[FILE] = `${SECRET} có dấu cách`;
  assert.ok(c.datamuseKey().bad && !JSON.stringify(c.datamuseKey()).includes(SECRET));
  // Tệp sai dạng lúc tạo: báo bằng lời nhắn cố định, không có nội dung tệp
  c = clientsFromEnv(fakeFs({ [FILE]: `${SECRET} có dấu cách` }), { env: {}, keyFile: FILE });
  assert.deepEqual([c.hasKey, /sai dạng/.test(c.keyProblem), c.keyProblem.includes(SECRET)], [false, true, false]);
  // Không có tệp: không khoá, không lời nhắn
  c = clientsFromEnv(fakeFs({}), { env: {}, keyFile: FILE });
  assert.deepEqual([c.hasKey, c.keyProblem, c.datamuseKey()], [false, '', null]);
  // Chế độ giả (NHIP_NET_FIXTURE): dữ liệu giả, không ra mạng; khoá vẫn được đọc và gửi vào yêu cầu giả để test kiểm
  const FIX = path.join(os.tmpdir(), 'nhip-fixture-gia.json');
  c = clientsFromEnv(fakeFs({ [FILE]: KEY, [FIX]: JSON.stringify({ en: { record: WIKI }, vi: {}, datamuse: {} }) }), { env: { NHIP_NET_FIXTURE: FIX }, keyFile: FILE });
  assert.deepEqual([c.fixture, c.hasKey], [true, true]);
  const out = await lookupOnline(c, [{ word: 'record', pos: 'n' }]);
  assert.ok(out.get('record').wikt.senses.length);
  const dm = c.calls().map((u) => new URL(u)).filter((u) => u.hostname === 'api.datamuse.com');
  assert.ok(dm.length === 4 && dm.every((u) => u.searchParams.get(DATAMUSE_KEY_PARAM) === KEY));
  assert.equal(c.requests(), c.calls().length);
});

test('Khoá Datamuse: máy chủ /api/dict?online=1 gửi khoá từ <thư mục dữ liệu>/.datamuse-key (đọc lại mỗi lần tra), không lộ khoá trong phản hồi, bộ đệm SQLite hay tệp khác', { skip, timeout: 60000 }, async () => {
  const srv = await import('../server.mjs');
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-dm-srv-'));
  const root = path.join(dir, 'app');
  const dataDir = path.join(dir, 'du-lieu');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const f = fixtureFetch({ en: { record: WIKI, agenda: WIKI }, vi: {}, datamuse: {} });
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root, dataDir, port, log: () => {}, dictNet: { fetch: f, minIntervalMs: 0 } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  try {
    const base = `http://127.0.0.1:${port}`;
    const page = await fetch(`${base}/`);
    const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
    const req = (p) => fetch(base + p, { headers: { Cookie: cookie } });
    const datamuseCalls = (from) => f.calls.slice(from).map((u) => new URL(u)).filter((u) => u.hostname === 'api.datamuse.com');
    // Chưa có tệp khoá: Datamuse không nhận tham số khoá (tới hết 2026 chưa bắt buộc)
    let res = await req('/api/dict?w=record&pos=n&online=1');
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual([datamuseCalls(0).length, datamuseCalls(0).some((u) => u.searchParams.has(DATAMUSE_KEY_PARAM))], [4, false]);
    // Người học tạo tệp khoá khi máy chủ đang chạy: lần tra sau (từ khác) gửi khoá
    fs.writeFileSync(path.join(dataDir, '.datamuse-key'), `# khoá của tôi\n${KEY}\n`);
    const before = f.calls.length;
    res = await req('/api/dict?w=agenda&pos=n&online=1');
    const body = await res.text();
    assert.equal(res.status, 200, body);
    const sent = datamuseCalls(before);
    assert.ok(sent.length === 4 && sent.every((u) => u.searchParams.get(DATAMUSE_KEY_PARAM) === KEY), 'Datamuse nhận khoá');
    assert.ok(f.calls.slice(before).filter((u) => hostOf(u) !== 'api.datamuse.com').every((u) => !u.includes(KEY)), 'Wiktionary không nhận khoá');
    assert.ok(!body.includes(KEY) && !JSON.stringify([...res.headers]).includes(KEY), 'phản hồi không lộ khoá');
    const rows = app.db.db.prepare('SELECT word, pos, json FROM dict_cache').all();
    assert.deepEqual(rows.map((r) => r.word).sort(), ['agenda', 'record']);
    assert.ok(!JSON.stringify(rows.map((r) => ({ ...r }))).includes(KEY), 'bộ đệm SQLite không chứa khoá');
    // Tệp sai dạng: không gửi
    fs.writeFileSync(path.join(dataDir, '.datamuse-key'), `${SECRET} có dấu cách\n`);
    const again = f.calls.length;
    res = await req('/api/dict?w=schedule&pos=n&online=1');
    assert.equal(res.status, 200);
    assert.ok(datamuseCalls(again).every((u) => !u.search.includes(SECRET) && !u.searchParams.has(DATAMUSE_KEY_PARAM)));
    // Khoá không nằm ở nơi nào khác trong thư mục dữ liệu ngoài chính tệp khoá
    for (const name of fs.readdirSync(dataDir)) {
      if (name === '.datamuse-key') continue;
      const p = path.join(dataDir, name);
      if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p).includes(KEY), name);
    }
  } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

test('Khoá Datamuse: lệnh dict --online chỉ nói có hay không có khoá (không in khoá, không ghi vào buổi học hay bộ đệm); tệp sai dạng thì ▲', { timeout: 120000 }, () => {
  const p = tmpProject('nhip-dm-cli-');
  try {
    const dir = path.join(p.root, 'content', 'sessions', '2026-10-01-tu');
    fs.mkdirSync(dir, { recursive: true });
    const session = path.join(dir, 'session.json');
    fs.writeFileSync(session, `${JSON.stringify({ date: '2026-10-01', title: 'Từ vựng', vocab: [{ word: 'record', meaning: 'hồ sơ', pos: 'n' }] }, null, 2)}\n`);
    const fixture = path.join(p.dir, 'mang.json');
    fs.writeFileSync(fixture, JSON.stringify({ en: { record: WIKI }, vi: {}, datamuse: {} }));
    const keyFile = path.join(p.root, 'du-lieu', '.datamuse-key');
    const cli = cliAt(p.root);
    const run = () => cli(['dict', '2026-10-01-tu', '--online', '--word', 'record', '--overwrite'], { env: { NHIP_NET_FIXTURE: fixture } });
    const everything = (r) => `${r.stdout}\n${r.stderr}\n${fs.readFileSync(session, 'utf8')}\n${fs.existsSync(path.join(p.root, '.tmp', 'dict-cache.json')) ? fs.readFileSync(path.join(p.root, '.tmp', 'dict-cache.json'), 'utf8') : ''}`;
    // Không có tệp khoá: không nhắc gì về khoá
    let r = run();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.doesNotMatch(r.stdout, /Datamuse: gửi kèm khoá|khoá Datamuse/);
    // Có khoá: một dòng báo, không có khoá ở bất cứ đâu
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    fs.writeFileSync(keyFile, `${KEY}\n`);
    r = run();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /Datamuse: gửi kèm khoá trong du-lieu\/\.datamuse-key \(không in ra\)/);
    assert.ok(!everything(r).includes(KEY), 'khoá không có trong đầu ra, buổi học, bộ đệm');
    // Tệp sai dạng: ▲, vẫn tra bằng Wiktionary, không có nội dung tệp trong đầu ra
    fs.writeFileSync(keyFile, `${SECRET} có dấu cách\n`);
    r = run();
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    assert.match(r.stdout, /▲ tệp khoá Datamuse \(du-lieu\/\.datamuse-key\) sai dạng/);
    assert.ok(!everything(r).includes(SECRET));
  } finally { p.rm(); }
});
