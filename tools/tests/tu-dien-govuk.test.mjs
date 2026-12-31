/** /api/press: 1 lượt tìm + ≤ 4 trang GOV.UK, lọc câu, đệm "~govuk", ghi công OGL (fetch giả, không ra mạng). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { fixtureFetch } from '../lib/wikimedia.mjs';
import { splitSentences, gdexPress, isDuplicate, OGL_CREDIT } from '../lib/mw-press.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

const GOOD_A = 'You must send the customer an invoice within thirty days of the delivery.';
const GOOD_B = 'Your company should keep a copy of every invoice for its tax records.';
const page = (title, body, extra = {}) => ({ title, public_updated_at: '2026-05-04T10:00:00Z', details: { body, ...extra } });
const hits = Array.from({ length: 6 }, (_, i) => ({ title: `Guide ${i}`, link: `/guidance/g${i}`, public_timestamp: '2026-01-02T00:00:00Z' }));
const GOV = {
  search: { invoice: hits, record: [] },
  pages: {
    '/guidance/g0': page('Invoicing', `<h2>Invoices</h2><p>${GOOD_A}</p><p>Short invoice.</p>`),
    '/guidance/g1': page('Copy', `<ul><li>${GOOD_A}</li></ul>`),
    '/guidance/g2': page('Records', '', { parts: [{ body: `<p>${GOOD_B}</p>` }] }),
    '/guidance/g3': page('Nothing', '<p>Nothing here.</p>'),
  },
};

test('Tách câu: 16 ca của đặc tả mục 3.5', () => {
  for (const [text, n] of [['Mr. Lee signed the contract. It starts today.', 2], ['The U.S. office closed early.', 1],
    ['She works in the U.S. The team is small.', 2], ['Dr. Kim will speak at 9 a.m. Monday.', 1],
    ['The store opens at 9 a.m. Please arrive early.', 2], ['Sales rose to $2.5 million. Costs fell 3.5 percent.', 2],
    ['See Fig. 3 for details.', 1], ['Invoice No. 45 is overdue.', 1],
    ['Acme Inc. announced a refund.', 1], ['We hired Acme Inc. The work begins in May.', 2],
    ['J. K. Tan manages the branch.', 1], ['Bring ID, e.g. a passport.', 1],
    ['“Please confirm by Friday.” The client agreed.', 2], ['Is it late? Yes! Call them.', 3],
    ['Budget approved\nMeeting moved to June.', 2], ['Offices in Paris, Rome, etc. will close.', 1]]) {
    assert.equal(splitSentences(text).length, n, text);
  }
});

test('Lọc "press": loại câu cụt, phụ thuộc, chỉ là tên riêng; khử trùng', () => {
  const forms = ['invoice', 'invoices'];
  assert.ok(gdexPress(GOOD_A, { forms }).score >= 12);
  assert.equal(gdexPress('He sent the invoice to the customer before the end of the month.', { forms }).ok, false);
  assert.equal(gdexPress('Staff at the Office for Budget Responsibility publish a report every single year.', { forms: ['office'] }).why, 'chỉ là tên riêng');
  assert.equal(gdexPress('Staff at the head office publish a budget report for managers every year.', { forms: ['office'] }).ok, true);
  assert.ok(isDuplicate(GOOD_A, GOOD_A.replace('thirty', '30')));
  assert.ok(!isDuplicate(GOOD_A, GOOD_B));
});

async function start(f) {
  const { createServer } = await import('../server.mjs');
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-gov-'));
  const root = path.join(dir, 'app'), dataDir = path.join(dir, 'du-lieu');
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const app = await createServer({ root, dataDir, port, log: () => {}, dictNet: { fetch: f, minIntervalMs: 0 } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  return {
    app,
    get: async (p) => { const res = await fetch(base + p, { headers: { Cookie: cookie } }); return { status: res.status, body: await res.json() }; },
    async close() { await app.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); },
  };
}

test('/api/press: 1 tìm + 4 trang, ≤ 2 câu từ hai bài, nhãn và ghi công OGL, đệm "~govuk", ca 0 câu', { skip, timeout: 60000 }, async () => {
  const inner = fixtureFetch({ govuk: GOV });
  const f = async (url) => { if (f.down) throw new Error('ENOTFOUND'); return inner(url); };
  const s = await start(f);
  try {
    let r = await s.get('/api/press?w=invoice');
    assert.equal(r.status, 200);
    const paths = inner.calls.map((u) => new URL(u).pathname);
    assert.deepEqual(paths, ['/api/search.json', ...[0, 1, 2, 3].map((i) => `/api/content/guidance/g${i}`)]);
    assert.deepEqual([r.body.word, r.body.cached, r.body.label, r.body.credit], ['invoice', false, 'Văn bản chính phủ Anh', OGL_CREDIT]);
    assert.deepEqual(r.body.items.map((x) => x.sentence).sort(), [GOOD_A, GOOD_B].sort());
    assert.deepEqual(r.body.items.find((x) => x.sentence === GOOD_B), {
      sentence: GOOD_B, en: GOOD_B, title: 'Records', url: 'https://www.gov.uk/guidance/g2', published: '2026-05-04', outlet: 'GOV.UK', license: 'OGL-3.0', origin: 'auto',
    });
    const row = s.app.db.db.prepare('SELECT pos, json FROM dict_cache').get();
    assert.deepEqual([row.pos, JSON.parse(row.json).pv], ['~govuk', 2]);
    r = await s.get('/api/press?w=invoice');
    assert.deepEqual([r.body.cached, r.body.items.length, inner.calls.length], [true, 2, 5]);
    s.app.db.db.prepare('UPDATE dict_cache SET json = ?').run(JSON.stringify({ items: JSON.parse(row.json).items }));
    f.down = true;
    r = await s.get('/api/press?w=invoice');
    assert.deepEqual([r.status, r.body.cached, r.body.items.length], [200, true, 2], 'mất mạng còn đệm cũ');
    assert.equal((await s.get('/api/press?w=agenda')).status, 502);
    f.down = false;
    r = await s.get('/api/press?w=record');
    assert.deepEqual([r.status, r.body.items], [200, []]);
    const before = inner.calls.length;
    assert.deepEqual((await s.get('/api/press?w=%3Cx%3E')).body.items, []);
    assert.equal(inner.calls.length, before);
    assert.equal((await s.get('/api/press')).status, 400);
  } finally { await s.close(); }
});
