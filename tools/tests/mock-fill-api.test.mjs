/**
 * POST /api/mock/fill (C3-11): dán chữ của đề (đề Part 3–7, lời đọc Part 1–2, lời thoại Part 3–4, đoạn văn Part 6–7) vào đề thi thử đã dựng.
 * Cùng lõi với `node tools/content.mjs mock fill` (tools/lib/mock.mjs fillMock); chỉ nhận CHỮ dán vào (không đọc tệp), không bao giờ ghi
 * đè chữ đã có, không bao giờ đụng đáp án. Qua đúng lớp bảo vệ của /api/mock: Host, Origin, cookie, X-Nhip, Content-Type JSON, trần cỡ thân.
 * Máy chủ tạm trên bản sao tạm của dự án, cổng ngẫu nhiên.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import * as M from '../lib/mock.mjs';
import { tmpProject, tinyPdf, keyText, readJSON } from './mock-env.mjs';
import { loadDomain } from '../lib/domain-loader.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js']);
const partOfNo = (n) => TA.toeic.partOfNo(n);

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skipSrv = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

async function start({ paper = true } = {}) {
  const p = tmpProject('nhip-fill-srv-');
  fs.mkdirSync(path.join(p.root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(p.root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const pdf = path.join(p.dir, 'de.pdf');
  fs.writeFileSync(pdf, tinyPdf());
  const made = M.createMock({ root: p.root, date: '2026-10-12', title: 'Đề thử', parts: 'full', ...(paper ? { pdf } : {}), key: keyText(1, 200, { partOfNo }) });
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  const app = await srv.createServer({ root: p.root, dataDir: path.join(p.dir, 'du-lieu'), port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  const req = (u, opts = {}) => fetch(base + u, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const write = (u, body, headers = {}) => req(u, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...headers } });
  const jf = path.join(p.root, 'content', 'sessions', made.sessionId, 'session.json');
  const q = (no) => readJSON(jf).exercises[0].questions.find((x) => x.no === no);
  const body = (over = {}) => ({ sessionId: made.sessionId, exerciseId: made.exerciseId, ...over });
  return { p, port, base, cookie, req, write, made, jf, q, body, close: async () => { await app.close(); p.rm(); } };
}

const TEXT = [
  'PART 2', '7. Where is the meeting?', '(A) In the lobby.', '(B) At nine.', '(C) Yes, I did.',
  'PART 5', '101. The report ___ ready by Friday.', '(A) is', '(B) are', '(C) be', '(D) been',
].join('\n');

test('POST /api/mock/fill: xem trước không ghi; dán thật điền lời đọc Part 2 và chữ Part 5, build, không đụng đáp án', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const before = { a7: s.q(7).answer, a101: s.q(101).answer, src: s.q(101).answerSource };
    assert.ok(before.a7 && before.a101, 'đề dựng sẵn có khoá đáp án');
    let r = await s.write('/api/mock/fill', s.body({ text: TEXT, dryRun: true }));
    assert.equal(r.status, 200, await r.clone().text());
    let j = await r.json();
    assert.deepEqual([j.ok, j.dryRun, j.transcribed, j.filled], [true, true, [7], [101]]);
    assert.equal(j.built, null, 'xem trước không build');
    assert.equal(s.q(7).transcript, undefined, 'xem trước không ghi');
    r = await s.write('/api/mock/fill', s.body({ text: TEXT }));
    j = await r.json();
    assert.deepEqual([r.status, j.ok, j.transcribed, j.filled, j.built], [200, true, [7], [101], true]);
    assert.equal(s.q(7).transcript, 'Where is the meeting?\n(A) In the lobby.\n(B) At nine.\n(C) Yes, I did.');
    assert.deepEqual(s.q(101).options, ['is', 'are', 'be', 'been']);
    assert.deepEqual([s.q(7).answer, s.q(101).answer, s.q(101).answerSource], [before.a7, before.a101, before.src], 'đáp án nguyên vẹn');
    assert.ok(fs.existsSync(path.join(s.p.root, 'data', 'content.js')), 'đã build lại data/content.js');
    // lần hai: chữ đã có thì giữ nguyên, nói rõ vì sao
    const again = await (await s.write('/api/mock/fill', s.body({ text: TEXT.replace('At nine', 'At ten').replace('(A) is', '(A) was') }))).json();
    assert.deepEqual([again.ok, again.transcribed, again.filled], [true, [], []]);
    assert.ok(again.skipped.some((x) => x.no === 7 && /giữ nguyên/.test(x.why)), JSON.stringify(again.skipped));
    assert.match(s.q(7).transcript, /At nine/);
    assert.equal(s.q(101).options[0], 'is');
  } finally { await s.close(); }
});

test('POST /api/mock/fill: không nhận ghi đè, không nhận đường dẫn tệp, buổi hay bài không có, mã buổi lạ, thiếu chữ → 400 và không ghi gì', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const raw = fs.readFileSync(s.jf, 'utf8');
    const bad = async (over, re, what) => {
      const r = await s.write('/api/mock/fill', s.body(over));
      assert.equal(r.status, 400, `${what}: ${await r.clone().text()}`);
      assert.match((await r.json()).error, re, what);
    };
    await bad({ text: TEXT, overwrite: true }, /không nhận overwrite/, 'overwrite');
    await bad({ file: 'content/_inbox/x.md' }, /chỉ nhận chữ dán vào/, 'file');
    await bad({ text: TEXT, file: '/etc/passwd' }, /chỉ nhận chữ dán vào/, 'file kèm chữ');
    await bad({ text: 42 }, /text phải là chữ/, 'text không phải chữ');
    await bad({ text: '   ' }, /dán chữ/, 'text rỗng');
    await bad({ text: TEXT, exerciseId: 'khong-co-bai' }, /không có bài "khong-co-bai"/, 'bài lạ');
    await bad({ text: TEXT, sessionId: '2026-01-01-khong-co' }, /không có buổi/, 'buổi lạ');
    await bad({ text: TEXT, sessionId: '../../etc' }, /không hợp lệ/, 'mã buổi có ..');
    await bad({ text: TEXT, sessionId: undefined }, /không hợp lệ/, 'thiếu mã buổi');
    await bad({ text: TEXT, exerciseId: 7 }, /exerciseId phải là chữ/, 'mã bài không phải chữ');
    let r = await s.write('/api/mock/fill', '[]');
    assert.equal(r.status, 400);
    r = await s.write('/api/mock/fill', '{hỏng');
    assert.equal(r.status, 400);
    assert.equal(fs.readFileSync(s.jf, 'utf8'), raw, 'mọi lỗi: tệp buổi không đổi');
  } finally { await s.close(); }
});

test('POST /api/mock/fill: có trần cỡ thân (413), và chỉ qua cùng lớp bảo vệ của /api/mock: thiếu X-Nhip, cookie, Origin lạ, Host lạ, sai Content-Type, GET', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const raw = fs.readFileSync(s.jf, 'utf8');
    let r = await s.write('/api/mock/fill', s.body({ text: 'x'.repeat(2.2 * 1024 * 1024) }));
    assert.equal(r.status, 413, 'thân JSON vượt 2 MB');
    r = await s.req('/api/mock/fill', { method: 'POST', body: JSON.stringify(s.body({ text: TEXT })), headers: { 'Content-Type': 'application/json' } });
    assert.equal(r.status, 403, 'thiếu X-Nhip');
    r = await fetch(`${s.base}/api/mock/fill`, { method: 'POST', body: JSON.stringify(s.body({ text: TEXT })), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
    assert.equal(r.status, 401, 'thiếu cookie');
    r = await s.write('/api/mock/fill', s.body({ text: TEXT }), { Origin: 'https://evil.example' });
    assert.equal(r.status, 403, 'Origin lạ');
    r = await s.write('/api/mock/fill', s.body({ text: TEXT }), { Origin: 'null' });
    assert.equal(r.status, 403, 'Origin: null');
    r = await s.req('/api/mock/fill', { method: 'POST', body: '{}', headers: { 'Content-Type': 'text/plain', 'X-Nhip': '1' } });
    assert.equal(r.status, 415, 'sai Content-Type');
    r = await s.req('/api/mock/fill');
    assert.equal(r.status, 404, 'chỉ POST');
    // Host lạ (fetch không cho đặt Host): dùng http thô
    const status = await new Promise((resolve, reject) => {
      const q = http.request({ host: '127.0.0.1', port: s.port, path: '/api/mock/fill', method: 'POST', headers: { Host: 'evil.example', Cookie: s.cookie, 'X-Nhip': '1', 'Content-Type': 'application/json' } }, (res) => { res.resume(); resolve(res.statusCode); });
      q.on('error', reject);
      q.end(JSON.stringify(s.body({ text: TEXT })));
    });
    assert.equal(status, 421, 'Host lạ');
    assert.equal(fs.readFileSync(s.jf, 'utf8'), raw, 'mọi lần bị từ chối: không ghi gì');
  } finally { await s.close(); }
});

test('POST /api/mock/fill: đề không có PDF mà dán thiếu chữ đề (làm hỏng dựng nội dung) thì KHÔNG ghi, trả lỗi tiếng Việt thường; xem trước báo breaksBuild', { skip: skipSrv }, async () => {
  const s = await start({ paper: false });
  try {
    const raw = fs.readFileSync(s.jf, 'utf8');
    // lời thoại thì vẫn điền được (không làm hỏng dựng)
    const part5 = ['PART 5', '101. The report ___ ready.', '(A) is', '(B) are', '(C) be', '(D) been'].join('\n');
    let r = await s.write('/api/mock/fill', s.body({ text: part5, dryRun: true }));
    let j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    assert.equal(j.breaksBuild, true, 'xem trước nói rõ sẽ không ghi');
    r = await s.write('/api/mock/fill', s.body({ text: part5 }));
    j = await r.json();
    assert.equal(r.status, 400, JSON.stringify(j));
    assert.equal(j.ok, false);
    assert.match(j.error, /chưa có bản in \(PDF\)/);
    assert.doesNotMatch(j.error, /exam\.paper|validator|content\/sessions/);
    assert.equal(fs.readFileSync(s.jf, 'utf8'), raw, 'tệp buổi không đổi');
  } finally { await s.close(); }
});

test('POST /api/mock/fill: dryRun phải là true hoặc false; chuỗi "true" hay số 1 bị từ chối và không ghi', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const raw = fs.readFileSync(s.jf, 'utf8');
    for (const v of ['true', 1, 'false', null]) {
      const r = await s.write('/api/mock/fill', s.body({ text: TEXT, dryRun: v }));
      assert.equal(r.status, 400, `dryRun=${JSON.stringify(v)}: ${await r.clone().text()}`);
      assert.match((await r.json()).error, /dryRun phải là true hoặc false/);
    }
    assert.equal(fs.readFileSync(s.jf, 'utf8'), raw, 'không ghi gì');
    const ok = await s.write('/api/mock/fill', s.body({ text: TEXT, dryRun: false }));
    assert.equal(ok.status, 200);
  } finally { await s.close(); }
});
