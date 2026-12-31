/** /api/dict: pv, đệm cũ, hạn 12 giây, view ≤ 8 KB, pos, IPA có mạng (fetch giả, không ra mạng). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fixtureFetch } from '../lib/wikimedia.mjs';
import { PARSER_VERSION, buildView, trimView } from '../lib/dict.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

async function start(fetchFn) {
  const { createServer } = await import('../server.mjs');
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-dict-srv-'));
  const root = path.join(dir, 'app'), dataDir = path.join(dir, 'du-lieu');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const app = await createServer({ root, dataDir, port, log: () => {}, dictNet: { fetch: fetchFn, minIntervalMs: 0 } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  return {
    app,
    get: async (p) => { const res = await fetch(base + p, { headers: { Cookie: cookie } }); return { status: res.status, body: await res.json() }; },
    rows: () => app.db.db.prepare('SELECT word, pos, json, fetched_at FROM dict_cache ORDER BY word, pos').all().map((r) => ({ ...r, data: JSON.parse(r.json) })),
    async close() { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}

const PRON = ['===Pronunciation===', '* {{a|en|noun}}', '** {{IPA|en|/ˈɹɛk.ɚd/|a=US}}', '** {{IPA|en|/ˈɹɛk.ɔːd/|a=UK}}',
  '* {{a|en|verb}}', '** {{IPA|en|/ɹɪˈkɔɹd/|a=US}}', '** {{IPA|en|/ɹɪˈkɔːd/|a=UK}}'];
const RECORD = ['==English==', ...PRON, '===Noun===', '{{en-noun}}', '# An item of information.', '===Verb===', '{{en-verb}}', '# To make a record of.'].join('\n');
const VI = '{{-eng-}}\n{{-noun-}}\n# Hồ sơ.\n{{-verb-}}\n# Ghi lại.';
const data = () => ({ en: { record: RECORD }, vi: { record: VI } });
/** fetch giả có công tắc mất mạng. */
function switchable(d = data()) {
  const inner = fixtureFetch(d);
  const f = async (url) => { if (f.down) { f.tries++; throw new Error('ENOTFOUND'); } return inner(url); };
  Object.assign(f, { down: false, tries: 0, calls: inner.calls });
  return f;
}
const URL_RECORD = '/api/dict?w=record&pos=n&online=1';
const age = (s, patch) => {
  const row = s.rows()[0];
  s.app.db.db.prepare('UPDATE dict_cache SET json = ?').run(JSON.stringify({ ...row.data, ...patch }));
};

test('pv: đệm ghi pv = 2; BB-3: còn hạn thì 0 yêu cầu dù mất mạng; khác pv thì tra lại', { skip }, async () => {
  const f = switchable();
  const s = await start(f);
  try {
    let r = await s.get(URL_RECORD);
    assert.deepEqual([r.status, r.body.cached, r.body.view.status.online], [200, false, 'network']);
    assert.equal(s.rows()[0].data.pv, PARSER_VERSION);
    f.down = true;
    r = await s.get(URL_RECORD);
    assert.deepEqual([r.body.cached, r.body.view.status.online, f.tries], [true, 'cache', 0]);
    f.down = false;
    age(s, { pv: 1 });
    const before = f.calls.length;
    r = await s.get(URL_RECORD);
    assert.equal(r.body.cached, false);
    assert.ok(f.calls.length > before);
    assert.equal(s.rows()[0].data.pv, PARSER_VERSION);
  } finally { await s.close(); }
});

test('BB-2: đệm pv cũ mà mất mạng thì trả đệm cũ, không 502, không đóng dấu pv mới', { skip }, async () => {
  const f = switchable();
  const s = await start(f);
  try {
    await s.get(URL_RECORD);
    age(s, { pv: undefined });
    f.down = true;
    const r = await s.get(URL_RECORD);
    assert.deepEqual([r.status, r.body.cached, r.body.view.senses.some((x) => x.enSource === 'wiktionary')], [200, true, true]);
    assert.equal(s.rows()[0].data.pv, undefined);
    assert.equal((await s.get('/api/dict?w=agenda&online=1')).status, 502, 'không có đệm thì vẫn báo lỗi');
  } finally { await s.close(); }
});

test('BB-1: bản Việt treo thì sau 12 giây trả bản Anh, status.missing ["vi"], không đệm', { skip, timeout: 40000 }, async () => {
  const inner = fixtureFetch(data());
  const s = await start((url) => (new URL(url).hostname === 'vi.wiktionary.org' ? new Promise(() => {}) : inner(url)));
  try {
    const t0 = Date.now();
    const r = await s.get(URL_RECORD);
    const took = Date.now() - t0;
    assert.ok(took >= 11500 && took < 14500, `${took} ms`);
    assert.deepEqual([r.status, r.body.view.status.missing, r.body.view.looseVi], [200, ['vi'], []]);
    assert.ok(r.body.view.senses.length > 0);
    assert.equal(s.rows().length, 0);
  } finally { await s.close(); }
});

test('pos ngoài danh sách bị bỏ, không ghi được dòng "~govuk"; phản hồi chỉ còn word, cached, view (≤ 8 KB)', { skip }, async () => {
  const s = await start(fixtureFetch(data()));
  try {
    const r = await s.get('/api/dict?w=record&pos=~govuk&online=1');
    assert.equal(r.status, 200);
    assert.deepEqual(s.rows().map((x) => x.pos), ['']);
    assert.deepEqual(Object.keys(r.body), ['word', 'cached', 'view']);
    assert.ok(Buffer.byteLength(JSON.stringify(r.body), 'utf8') <= 8192);
    assert.equal((await s.get('/api/dict?w=record')).body.view.status.online, 'none');
  } finally { await s.close(); }
});

test('IPA có mạng: byPos.n khác byPos.v, đúng 1 yêu cầu en.wiktionary, đổi tab 0 yêu cầu', { skip }, async () => {
  const f = fixtureFetch(data());
  const s = await start(f);
  try {
    const r = await s.get(URL_RECORD);
    const { byPos } = r.body.view.pron;
    assert.deepEqual([byPos.n.us, byPos.v.us, byPos.n.uk, byPos.v.uk], ['/ˈrekərd/', '/rɪˈkɔːrd/', '/ˈrekɔːd/', '/rɪˈkɔːd/']);
    assert.deepEqual([r.body.view.pron.usSource, r.body.view.pron.ukSource, byPos.n.safe], ['wiktionary', 'wiktionary', true]);
    assert.equal(f.calls.filter((u) => new URL(u).hostname === 'en.wiktionary.org').length, 1);
    const before = f.calls.length;
    const v = await s.get('/api/dict?w=record&pos=v&online=1');
    assert.deepEqual([v.body.view.tabs[0], v.body.view.pron.us, f.calls.length - before], ['v', byPos.v.us, 0]);
  } finally { await s.close(); }
});

/** Trang lớn: 4 từ loại, nghĩa và bản dịch dài để view vượt 8 KB. */
function bigData() {
  const WORDS = ['alpha', 'bravo', 'carbon', 'delta', 'ember', 'falcon', 'garnet', 'harbor'];
  const long = (p, i) => `${WORDS[i]} ${p} ${'describing something at considerable length '.repeat(3)}`;
  const viLong = (p, i) => `nghĩa ${p} ${'abcdefgh'[i]} ${'diễn giải rất dài dòng '.repeat(5)}`;
  const en = ['==English=='], vn = ['{{-eng-}}'];
  for (const [head, tag, p] of [['Noun', 'noun', 'n'], ['Verb', 'verb', 'v'], ['Adjective', 'adj', 'adj']]) {
    en.push(`===${head}===`, `{{en-${tag}}}`);
    for (let i = 0; i < 8; i++) en.push(`# ${long(p, i)}`, `#: {{ux|en|The office manager asked us to check the bulk order ${p} ${i} today.}}`);
    en.push('====Translations====');
    for (let i = 0; i < 8; i++) en.push(`{{trans-top|${long(p, i)}}}`, `* Vietnamese: {{t|vi|${viLong(p, i)}}}`, '{{trans-bottom}}');
    vn.push(`{{-${tag}-}}`);
    for (let i = 0; i < 4; i++) vn.push(`# khác ${viLong(p, i)}`);
  }
  return { en: { bulk: en.join('\n') }, vi: { bulk: vn.join('\n') } };
}

test('BB-7: view ≤ 8.192 byte, cắt đồng bộ tabs, senses, looseVi, pron.byPos', { skip }, async () => {
  const s = await start(fixtureFetch(bigData()));
  try {
    const { body } = await s.get('/api/dict?w=bulk&pos=n&online=1');
    const { view } = body;
    const size = Buffer.byteLength(JSON.stringify(body), 'utf8'); // tính cả phản hồi
    assert.ok(size <= 8192, `${size}`);
    assert.ok(view.tabs.length < 3, 'đã bớt từ loại');
    assert.equal(view.tabs[0], 'n');
    assert.deepEqual(Object.keys(view.pron.byPos), view.tabs);
    for (const list of [view.senses, view.looseVi]) assert.ok(list.every((x) => view.tabs.includes(x.pos)));
  } finally { await s.close(); }
});

test('trimView: nhỏ thì giữ nguyên; một từ loại mà vẫn lớn thì bớt dần mục', () => {
  const view = buildView({ word: 'x', wikt: { senses: [{ pos: 'n', en: 'a meaning', examples: [] }] } });
  assert.equal(trimView(view), view);
  const cut = trimView(view, 300);
  assert.equal(cut.senses.length, 0);
  assert.equal(view.senses.length, 1, 'không sửa bản gốc');
});
