/** /api/mw và /api/mw/audio: khoá không lộ, Range, giới hạn âm thanh, bảo mật (khoá giả, dữ liệu MW tự bịa, không ra mạng). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fixtureFetch, fakeMp3, ALLOWED_HOSTS } from '../lib/wikimedia.mjs';
import { APP_CSP } from '../lib/public.mjs';
import { readMwKeys, lookupMw, fetchMwAudio, mwAudioSub, cleanMw, MW_BAD_KEY } from '../lib/mw-press.mjs';
import { collect, assertClean } from '../package.mjs';
import { tmpProject } from './mock-env.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;

const K1 = 'aaaa1111-gia-learners-khoa', K2 = 'bbbb2222-gia-collegiate-khoa';
const entry = (word, fl, senses, extra = {}) => ({
  meta: { id: word, stems: [word, `${word}s`] },
  hwi: { hw: word.slice(0, 2) + '*' + word.slice(2), prs: [{ ipa: 'ˈfeɪk', mw: 'FAKE-mw', sound: { audio: 'zorbl001' } }] },
  fl,
  def: [{ sseq: senses.map(([def, ex], i) => [['sense', { sn: String(i + 1), dt: [['text', def], ...(ex ? [['vis', [{ t: ex }]]] : [])] }]]) }],
  ...extra,
});
const MW = {
  keys: { learners: K1, collegiate: K2 },
  learners: {
    zorble: [entry('zorble', 'noun', [['{bc}a made-up {it}gadget{/it}', 'The {wi}zorble{/wi} broke.'], ['{bc}a second {sx|thing||}'], ['{bc}third']]),
      entry('zorble', 'verb', [['{bc}to do made-up work']])],
    blarp: ['blap', 'blurb'],
    quux: ['quus'],
  },
  collegiate: { blarp: [entry('blarp', 'noun', [['{bc}invented noise']])] },
  audio: { zorbl001: 100, huge0001: 600 * 1024 },
  redirect: { away0001: 'https://example.com/x.mp3' },
};

function keyDir(files = { '.mw-key': `# khoá giả\nlearners=${K1}\ncollegiate=${K2}\n` }) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-mw-'));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return { dir, rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

test('Khoá MW: .mw-key hoặc .mw-key.txt, bỏ ghi chú và dòng sai dạng, đọc lại mỗi lần', () => {
  const k = keyDir({ '.mw-key.txt': `﻿# ghi chú\r\nlearners = ${K1}\r\ncollegiate=có dấu cách\r\n` });
  try {
    assert.deepEqual(readMwKeys(k.dir), { learners: K1, collegiate: '' });
    fs.writeFileSync(path.join(k.dir, '.mw-key'), `collegiate=${K2}\n`);
    assert.deepEqual(readMwKeys(k.dir), { learners: K1, collegiate: K2 });
  } finally { k.rm(); }
  assert.deepEqual(readMwKeys(path.join(os.tmpdir(), 'khong-co-thu-muc-nay')), { learners: '', collegiate: '' });
});

test('lookupMw: bỏ mã định dạng, tối đa 3 nghĩa, Collegiate khi Learner\'s thiếu, gợi ý, không chép "mw" vào ipa', async () => {
  const k = keyDir();
  try {
    const f = fixtureFetch({ mw: MW });
    const net1 = { dataDir: k.dir, fetch: f, minIntervalMs: 0 };
    let r = await lookupMw('zorble', net1);
    assert.deepEqual(r, { set: 'learners', suggestions: [], entries: [{ hw: 'zorble', pos: 'noun', ipa: '/ˈfeɪk/', audio: 'zorbl001',
      senses: [{ def: 'a made-up gadget', example: 'The zorble broke.' }, { def: 'a second thing', example: '' }, { def: 'third', example: '' }] }] });
    r = await lookupMw('blarp', net1);
    assert.deepEqual([r.set, r.entries[0].ipa, r.entries[0].senses[0].def], ['collegiate', '', 'invented noise']);
    assert.ok(!JSON.stringify(r).includes('FAKE-mw'));
    r = await lookupMw('quux', net1);
    assert.deepEqual([r.set, r.suggestions, r.entries], ['learners', ['quus'], []]);
    assert.ok(f.calls.every((u) => new URL(u).hostname === 'www.dictionaryapi.com'));
    assert.equal(cleanMw('{bc}x {dx}see {dxt|y||}{/dx}{bc}z'), 'x: z');
  } finally { k.rm(); }
});

test('Âm thanh: tên sai mẫu 0 yêu cầu; thư mục con bix/gg/số/chữ đầu; > 512 KB và chuyển hướng ngoài bị chặn', async () => {
  const f = fixtureFetch({ mw: MW });
  const opts = { fetch: f, minIntervalMs: 0 };
  for (const bad of ['', '../x', 'a b', 'a.mp3', 'x'.repeat(65), null]) await assert.rejects(fetchMwAudio(bad, opts), (e) => e.status === 400);
  assert.equal(f.calls.length, 0);
  assert.deepEqual(['bixabc', 'ggabc', '3d000001', '_abc', "'s000001", 'apple001'].map(mwAudioSub), ['bix', 'gg', 'number', 'number', 'number', 'a']);
  assert.equal((await fetchMwAudio('zorbl001', opts)).length, 100);
  assert.equal(f.calls[0], 'https://media.merriam-webster.com/audio/prons/en/us/mp3/z/zorbl001.mp3');
  await assert.rejects(fetchMwAudio('huge0001', opts), (e) => e.status === 502 && /quá lớn/.test(e.message));
  const before = f.calls.length;
  await assert.rejects(fetchMwAudio('away0001', opts), (e) => e.status === 502);
  assert.equal(f.calls.length, before + 1, 'không đi theo ra ngoài');
});

async function start(k, f) {
  const { createServer } = await import('../server.mjs');
  const root = path.join(k.dir, 'app'), dataDir = k.dir;
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const logs = [];
  const app = await createServer({ root, dataDir, port, log: (...a) => logs.push(a.join(' ')), dictNet: { fetch: f, minIntervalMs: 0 } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const raw = (p, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Cookie: cookie, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
  return { app, raw, logs, dataDir };
}

test('Âm thanh: 3 yêu cầu đồng thời khi chưa có đệm chỉ tải một lần; lỗi thì lần sau tải lại', async () => {
  const f = fixtureFetch({ mw: MW });
  const opts = { fetch: f, minIntervalMs: 0 };
  const got = await Promise.all([1, 2, 3].map(() => fetchMwAudio('zorbl001', opts)));
  assert.deepEqual(got.map((b) => b.length), [100, 100, 100]);
  assert.equal(f.calls.length, 1);
  await Promise.all([1, 2].map(() => assert.rejects(fetchMwAudio('away0001', opts), (e) => e.status === 502)));
  const before = f.calls.length;
  await assert.rejects(fetchMwAudio('away0001', opts), (e) => e.status === 502);
  assert.ok(f.calls.length > before, 'lượt hỏng không được giữ lại');
});

test('Máy chủ /api/mw: hasKey không gọi mạng, no-store, không ghi dict_cache, khoá sai báo riêng, khoá không lộ ở đâu', { skip, timeout: 60000 }, async () => {
  const k = keyDir({});
  const f = fixtureFetch({ mw: MW });
  const s = await start(k, f);
  try {
    let r = await s.raw('/api/mw');
    assert.deepEqual(JSON.parse(r.body), { hasKey: { learners: false, collegiate: false } });
    assert.deepEqual(JSON.parse((await s.raw('/api/mw?w=zorble')).body).entries, []);
    fs.writeFileSync(path.join(k.dir, '.mw-key'), `learners=${K1}\ncollegiate=${K2}\n`);
    r = await s.raw('/api/mw');
    assert.deepEqual([JSON.parse(r.body).hasKey, f.calls.length], [{ learners: true, collegiate: true }, 0]);
    const seen = [];
    r = await s.raw('/api/mw?w=zorble');
    seen.push(r);
    assert.deepEqual([r.status, r.headers['cache-control'], JSON.parse(r.body).set], [200, 'no-store', 'learners']);
    assert.equal(s.app.db.db.prepare('SELECT COUNT(*) AS n FROM dict_cache').get().n, 0);
    fs.writeFileSync(path.join(k.dir, '.mw-key'), 'learners=sai-khoa-0000\n');
    r = await s.raw('/api/mw?w=zorble');
    seen.push(r);
    assert.deepEqual([r.status, JSON.parse(r.body).error], [502, MW_BAD_KEY]);
    assert.ok(!/Not subscribed/.test(r.body));
    fs.writeFileSync(path.join(k.dir, '.mw-key'), `learners=${K1}\ncollegiate=${K2}\n`);
    seen.push(await s.raw('/api/mw?w=quux'), await s.raw('/api/export'));
    const all = seen.map((x) => `${x.body}${JSON.stringify(x.headers)}`).join('') + s.logs.join('\n');
    for (const key of [K1, K2, 'sai-khoa-0000']) assert.ok(!all.includes(key), 'phản hồi và nhật ký không có khoá');
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const file of walk(k.dir)) {
      if (path.basename(file) === '.mw-key') continue;
      const text = fs.readFileSync(file);
      assert.ok(!text.includes(K1) && !text.includes(K2), path.basename(file));
    }
  } finally { await s.app.close(); k.rm(); }
});

test('BB-8 /api/mw/audio: Range 206/416, no-store, audio/mpeg, MW chỉ bị gọi một lần', { skip, timeout: 60000 }, async () => {
  const k = keyDir();
  const f = fixtureFetch({ mw: MW });
  const s = await start(k, f);
  try {
    const url = '/api/mw/audio?f=zorbl001';
    let r = await s.raw(url, { headers: { Range: 'bytes=0-1' } });
    assert.deepEqual([r.status, r.headers['content-range'], r.headers['content-type'], r.headers['cache-control'], r.headers['accept-ranges']],
      [206, 'bytes 0-1/100', 'audio/mpeg', 'no-store', 'bytes']);
    assert.deepEqual(r.body, fakeMp3(100).subarray(0, 2));
    r = await s.raw(url);
    assert.deepEqual([r.status, r.body.length], [200, 100]);
    r = await s.raw(url, { headers: { Range: 'bytes=500-' } });
    assert.deepEqual([r.status, r.headers['content-range']], [416, 'bytes */100']);
    assert.equal(f.calls.length, 1);
    assert.equal((await s.raw('/api/mw/audio?f=..%2Fx')).status, 400);
    assert.equal((await s.raw('/api/mw/audio?f=none0001')).status, 404);
  } finally { await s.app.close(); k.rm(); }
});

test('Ba đường mới: sai Host 421, Origin lạ 403, thiếu cookie 401, khác GET bị từ chối, không gọi mạng', { skip, timeout: 60000 }, async () => {
  const k = keyDir();
  const f = fixtureFetch({ mw: MW });
  const s = await start(k, f);
  try {
    for (const p of ['/api/mw?w=zorble', '/api/mw/audio?f=zorbl001', '/api/press?w=invoice']) {
      assert.equal((await s.raw(p, { headers: { Host: 'evil.example' } })).status, 421, p);
      assert.equal((await s.raw(p, { headers: { Origin: 'https://evil.example' } })).status, 403, p);
      assert.equal((await s.raw(p, { headers: { Cookie: '' } })).status, 401, p);
      assert.equal((await s.raw(p, { method: 'POST' })).status, 403, `${p} thiếu X-Nhip`);
      assert.equal((await s.raw(p, { method: 'POST', headers: { 'X-Nhip': '1' } })).status, 405, p);
    }
    assert.equal(f.calls.length, 0);
  } finally { await s.app.close(); k.rm(); }
});

test('CSP, ALLOWED_HOSTS không đổi; tệp khoá không vào gói', () => {
  assert.ok(APP_CSP.includes("media-src 'self' data: blob:;") && APP_CSP.includes("connect-src 'self';") && !/merriam|gov\.uk/.test(APP_CSP));
  assert.deepEqual(ALLOWED_HOSTS, ['en.wiktionary.org', 'commons.wikimedia.org', 'upload.wikimedia.org', 'api.openverse.org', 'www.wikidata.org', 'vi.wiktionary.org', 'api.datamuse.com']);
  const p = tmpProject('nhip-mw-goi-');
  try {
    fs.mkdirSync(path.join(p.root, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(p.root, 'du-lieu', '.mw-key'), `learners=${K1}\n`);
    assert.ok(collect(p.root).every((n) => !n.includes('.mw-key')));
    assert.throws(() => assertClean(['du-lieu/.mw-key']));
  } finally { p.rm(); }
});
