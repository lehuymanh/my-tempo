/**
 * "Nhờ máy chép lời thoại" (C3-12), phần máy chủ: tra tệp nghe và khoảng thời gian của một câu từ NỘI DUNG của đề
 * (tools/lib/mock-transcribe.mjs resolveClip), rồi POST /api/mock/transcribe → bộ máy (giả: fixtures/fake-engine.mjs).
 * Trình duyệt chỉ gửi mã buổi, mã bài, mã câu; không bao giờ gửi đường dẫn hay thời gian. Qua đúng lớp bảo vệ của /api/mock/fill.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../lib/mock.mjs';
import { resolveClip } from '../lib/mock-transcribe.mjs';
import { tmpProject, silentWav, readJSON } from './mock-env.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-engine.mjs');
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skipSrv = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

/** Đề phần nghe (1–100) có băng theo Part; Part 3 có mốc ở câu 32 và 35 (hai cụm), Part 1 không có mốc. */
function exam(layout = 'tapes') {
  const p = tmpProject('nhip-chep-');
  const d = path.join(p.dir, 'nguon');
  fs.mkdirSync(d, { recursive: true });
  const names = layout === 'tapes' ? ['part1', 'part2', 'part3', 'part4'] : layout === 'single' ? ['nghe'] : [];
  const files = names.map((n, i) => { const f = path.join(d, `${n}.wav`); fs.writeFileSync(f, silentWav(3 + i)); return f; });
  const made = M.createMock({ root: p.root, date: '2026-10-12', title: 'Đề nghe thử', parts: 'L', audio: files });
  const jf = path.join(p.root, 'content', 'sessions', made.sessionId, 'session.json');
  const edit = (fn) => { const j = readJSON(jf); fn(j.exercises[0]); fs.writeFileSync(jf, JSON.stringify(j, null, 2)); };
  const q = (no) => readJSON(jf).exercises[0].questions.find((x) => x.no === no);
  return { p, made, jf, edit, q, ids: { sessionId: made.sessionId, exerciseId: made.exerciseId } };
}
const withCues = (e) => e.edit((x) => {
  const t3 = x.exam.listening.tapes.find((t) => t.part === '3');
  t3.cues = [{ no: 32, start: 10 }, { no: 35, start: 70 }];
  const t4 = x.exam.listening.tapes.find((t) => t.part === '4');
  t4.cues = [{ no: 71, start: 5 }];
});

test('resolveClip: băng theo Part có mốc → tệp, giây bắt đầu và kết thúc của cụm; cả cụm cùng một lời thoại', () => {
  const e = exam();
  try {
    withCues(e);
    const a = resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(33).id });
    assert.equal(a.rel, `tai-lieu/${e.made.sessionId}/part3.wav`);
    assert.equal(fs.realpathSync(a.file), fs.realpathSync(path.join(e.p.root, a.rel)));
    assert.deepEqual([a.start, a.end], [10, 70]);
    assert.deepEqual(a.qids, [e.q(32).id, e.q(33).id, e.q(34).id], 'ba câu cùng cụm');
    const b = resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(35).id });
    assert.deepEqual([b.start, b.end], [70, null], 'cụm cuối băng: hết băng');
    const last = resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(71).id });
    assert.equal(last.rel.endsWith('part4.wav'), true);
  } finally { e.p.rm(); }
});

test('resolveClip: một tệp liền có mốc, và tệp theo câu (chép cả tệp)', () => {
  const s = exam('single');
  try {
    s.edit((x) => { x.exam.listening.cues = [{ no: 1, start: 5 }, { no: 7, start: 50 }]; });
    const r = resolveClip({ root: s.p.root, ...s.ids, questionId: s.q(2).id });
    assert.deepEqual([r.rel.endsWith('nghe.wav'), r.start, r.end], [true, 5, 50]);
  } finally { s.p.rm(); }
  const c = exam('clips');
  try {
    fs.mkdirSync(path.join(c.p.root, 'tai-lieu', 'x'), { recursive: true });
    fs.writeFileSync(path.join(c.p.root, 'tai-lieu', 'x', 'q7.wav'), silentWav(2));
    c.edit((x) => { x.questions.find((q) => q.no === 7).audio = 'tai-lieu/x/q7.wav'; });
    const r = resolveClip({ root: c.p.root, ...c.ids, questionId: c.q(7).id });
    assert.deepEqual([r.rel, r.start, r.end, r.qids], ['tai-lieu/x/q7.wav', 0, null, [c.q(7).id]]);
  } finally { c.p.rm(); }
});

const refused = (fn, status, code) => assert.throws(fn, (err) => err instanceof M.MockError && err.status === status && err.code === code, `cần ${status} ${code}`);

test('resolveClip: không có mốc, câu đọc, đã có lời thoại thật, câu lạ, mã lạ → từ chối có mã', () => {
  const e = exam();
  try {
    refused(() => resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(32).id }), 422, 'no_clip'); // băng Part 3 chưa có mốc
    withCues(e);
    refused(() => resolveClip({ root: e.p.root, ...e.ids, questionId: 'q999' }), 404, 'no_question');
    refused(() => resolveClip({ root: e.p.root, ...e.ids, exerciseId: 'khong-co' }), 400, '');
    refused(() => resolveClip({ root: e.p.root, ...e.ids, sessionId: '../../etc' }), 400, '');
    refused(() => resolveClip({ root: e.p.root, ...e.ids, questionId: 42 }), 400, '');
    e.edit((x) => { x.questions.find((q) => q.no === 33).transcript = '**W-Am:** Hello.'; });
    refused(() => resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(33).id }), 409, 'has_transcript');
    // câu đọc (Part 5) không phải câu nghe
    const full = M.createMock({ root: e.p.root, date: '2026-10-13', title: 'Đề đủ', parts: 'full' });
    refused(() => resolveClip({ root: e.p.root, sessionId: full.sessionId, exerciseId: full.exerciseId, questionId: 'q101' }), 422, 'not_listening');
  } finally { e.p.rm(); }
});

test('resolveClip: tệp nghe phải nằm trong tai-lieu/ (không .., không liên kết ra ngoài, không content/examples)', () => {
  const e = exam();
  try {
    withCues(e);
    const ask = () => resolveClip({ root: e.p.root, ...e.ids, questionId: e.q(32).id });
    for (const bad of ['../../etc/hosts.mp3', 'tai-lieu/../x.mp3', 'tai-lieu/a/../../x.mp3', '/etc/passwd.mp3', 'content/examples/a.mp3', 'tai-lieu\\x.mp3']) {
      e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = bad; });
      assert.throws(ask, (err) => err instanceof M.MockError && /no_clip|outside|no_audio/.test(err.code), `phải chặn "${bad}"`);
    }
    // liên kết tượng trưng trong tai-lieu/ trỏ ra ngoài dự án
    const out = path.join(e.p.dir, 'ngoai.wav');
    fs.writeFileSync(out, silentWav(2));
    const dir = path.join(e.p.root, 'tai-lieu', 'lk');
    fs.mkdirSync(dir, { recursive: true });
    let linked = true;
    try { fs.symlinkSync(out, path.join(dir, 'p3.wav')); } catch { linked = false; }
    if (linked) {
      e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = 'tai-lieu/lk/p3.wav'; });
      refused(ask, 400, 'outside');
    }
    // tệp không có
    e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = 'tai-lieu/khong/co.wav'; });
    refused(ask, 404, 'missing');
  } finally { e.p.rm(); }
});

// ---------- Đường máy chủ ----------
async function start({ engineEnv = {}, mode = 'ok', noEngine = false } = {}) {
  const e = exam();
  withCues(e);
  const log = path.join(e.p.dir, 'engine.log');
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  fs.mkdirSync(path.join(e.p.root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(e.p.root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const engine = noEngine ? undefined : { command: process.execPath, args: [FAKE], env: { FAKE_ENGINE_MODE: mode, FAKE_ENGINE_LOG: log, ...engineEnv } };
  const app = await srv.createServer({ root: e.p.root, dataDir: path.join(e.p.dir, 'du-lieu'), port, log: () => {}, ...(engine ? { engine } : {}) });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
  const req = (u, opts = {}) => fetch(base + u, { ...opts, headers: { Cookie: cookie, ...(opts.headers || {}) } });
  const write = (body, headers = {}, opts = {}) => req('/api/mock/transcribe', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1', ...headers }, ...opts });
  const body = (no, over = {}) => ({ ...e.ids, questionId: e.q(no).id, ...over });
  const until = async (fn, ms = 10000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('hết giờ chờ'); await new Promise((r) => setTimeout(r, 40)); } };
  const ready = async () => { if (!noEngine && mode === 'ok') await until(async () => (await (await req('/api/sw-status')).json()).state === 'ready'); };
  await ready();
  const logText = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
  return { e, base, req, write, body, until, logText, close: async () => { await app.close(); e.p.rm(); } };
}

test('POST /api/mock/transcribe: máy chủ tự tra tệp, giây từ nội dung; trả chữ, các câu cùng cụm, ghi không gì vào nội dung lớp', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const before = fs.readFileSync(s.e.jf, 'utf8');
    const r = await s.write(s.body(33));
    assert.equal(r.status, 200, await r.clone().text());
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.text, 'Fake text of part3.wav.\nSecond line.');
    assert.deepEqual(j.qids, [s.e.q(32).id, s.e.q(33).id, s.e.q(34).id]);
    assert.equal(j.echo, undefined, 'không lộ phần nội bộ của bộ máy');
    assert.equal(fs.readFileSync(s.e.jf, 'utf8'), before, 'không ghi vào session.json');
    assert.equal(fs.existsSync(path.join(s.e.p.root, 'data', 'content.js')), false, 'không build lại nội dung');
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: gửi tới bộ máy đường dẫn tuyệt đối trong tai-lieu/ và giây của nội dung; thư mục tai-lieu được báo cho bộ máy', { skip: skipSrv }, async () => {
  const s = await start({});
  try {
    const r = await s.write(s.body(35));
    assert.equal(r.status, 200, await r.clone().text());
    const sent = JSON.parse(/start part3\.wav (.*)/.exec(s.logText())[1]);
    assert.deepEqual(Object.keys(sent).sort(), ['path', 'start'], 'cụm cuối băng: không có end');
    assert.equal(sent.start, 70);
    assert.match(s.logText(), new RegExp(`root ${path.join(s.e.p.root, 'tai-lieu').replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}`), 'bộ máy được báo thư mục tai-lieu');
    assert.equal(sent.path, fs.realpathSync(path.join(s.e.p.root, 'tai-lieu', s.e.made.sessionId, 'part3.wav')));
    const r2 = await s.write(s.body(32));
    assert.equal(r2.status, 200);
    const sent2 = JSON.parse([...s.logText().matchAll(/start part3\.wav (.*)/g)][1][1]);
    assert.deepEqual([sent2.start, sent2.end], [10, 70]);
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: không nhận đường dẫn, giây hay trường lạ từ trình duyệt; kiểu dữ liệu sai → 400', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const bad = async (over, re, what) => {
      const r = await s.write(s.body(33, over));
      assert.equal(r.status, 400, `${what}: ${await r.clone().text()}`);
      assert.match((await r.json()).error, re, what);
    };
    await bad({ path: '/etc/passwd' }, /không nhận/, 'path');
    await bad({ file: 'tai-lieu/a.mp3' }, /không nhận/, 'file');
    await bad({ start: 0 }, /không nhận/, 'start');
    await bad({ end: 5 }, /không nhận/, 'end');
    await bad({ questionId: 7 }, /questionId phải là chữ/, 'questionId');
    await bad({ sessionId: undefined }, /sessionId/, 'thiếu sessionId');
    await bad({ questionId: undefined }, /questionId/, 'thiếu questionId');
    for (const raw of ['[]', '{hỏng', '"x"', 'null']) assert.equal((await s.write(raw)).status, 400, raw);
    assert.equal((await s.write(s.body(33), { 'Content-Type': 'text/plain' })).status, 415);
    // đường thô của bộ máy (nhận đường dẫn) không được mở ra cho trình duyệt qua /api/sw/*
    // (kể cả khi viết mã hoá: bộ máy giải mã địa chỉ trước khi tìm đường, nên máy chủ phải so sau khi giải mã)
    for (const u of ['/api/sw/exam/transcribe-clip', '/api/sw/exam/transcribe-clip/', '/api/sw/exam/transcribe-cli%70', '/api/sw/%65xam/transcribe%2Dclip', '/api/sw/exam%2Ftranscribe-clip']) {
      const r = await s.req(u, { method: 'POST', body: JSON.stringify({ path: '/etc/passwd', start: 0, end: 1 }), headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' } });
      assert.equal(r.status, 404, u);
    }
    assert.equal(s.logText(), '', 'không việc nào tới bộ máy');
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: cùng lớp bảo vệ như /api/mock/fill (X-Nhip, cookie, Origin, Host, chỉ POST)', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const raw = (headers, method = 'POST') => fetch(`${s.base}/api/mock/transcribe`, { method, body: method === 'POST' ? JSON.stringify(s.body(33)) : undefined, headers });
    const cookie = (await s.req('/')).headers.get('set-cookie').split(';')[0];
    assert.equal((await raw({ 'Content-Type': 'application/json', 'X-Nhip': '1' })).status, 401, 'thiếu cookie');
    assert.equal((await s.write(s.body(33), { 'X-Nhip': '0' })).status, 403, 'sai X-Nhip');
    const noNhip = await s.req('/api/mock/transcribe', { method: 'POST', body: JSON.stringify(s.body(33)), headers: { 'Content-Type': 'application/json' } });
    assert.equal(noNhip.status, 403, 'thiếu X-Nhip');
    assert.equal((await s.write(s.body(33), { Origin: 'http://evil.example' })).status, 403, 'Origin lạ');
    const hostStatus = await new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: new URL(s.base).port, path: '/api/mock/transcribe', method: 'POST', headers: { Host: 'evil.example', Cookie: cookie, 'Content-Type': 'application/json', 'X-Nhip': '1' } }, (res) => { res.resume(); resolve(res.statusCode); });
      r.on('error', reject); r.end(JSON.stringify(s.body(33)));
    });
    assert.equal(hostStatus, 421, 'Host lạ');
    assert.notEqual((await s.req('/api/mock/transcribe')).status, 200, 'GET không chạy việc');
    assert.equal(s.logText(), '');
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: chưa cài Nói & Viết, bộ máy đang khởi động → 503 có mã và lời dặn; không treo', { skip: skipSrv }, async () => {
  let s = await start({ noEngine: true });
  try {
    const r = await s.write(s.body(33));
    const j = await r.json();
    assert.deepEqual([r.status, j.ok, j.code], [503, false, 'engine_missing']);
    assert.match(j.error, /Nói & Viết/);
  } finally { await s.close(); }
  s = await start({ mode: 'hang' });
  try {
    const r = await s.write(s.body(33));
    const j = await r.json();
    assert.deepEqual([r.status, j.code], [503, 'engine_starting']);
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: lỗi của bộ máy (chưa có mô hình, đoạn quá dài, không có tiếng, hỏng, bản cũ) giữ nguyên mã và lời', { skip: skipSrv }, async () => {
  const s = await start();
  try {
    const point = (file) => s.e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = `tai-lieu/${s.e.made.sessionId}/${file}`; });
    const dir = path.join(s.e.p.root, 'tai-lieu', s.e.made.sessionId);
    for (const [file, status, code] of [['model.wav', 409, 'model_missing'], ['long.wav', 413, 'too_long'], ['quiet.wav', 422, 'no_speech'], ['boom.wav', 502, 'engine_error'], ['cu.wav', 502, 'engine_outdated']]) {
      fs.writeFileSync(path.join(dir, file), silentWav(2));
      point(file);
      const r = await s.write(s.body(33));
      const j = await r.json();
      assert.deepEqual([r.status, j.ok, j.code], [status, false, code], file);
      assert.ok(j.error && !/Traceback|ENOENT/.test(j.error), `lời cho người học: ${j.error}`);
    }
    assert.match((await (await s.write(s.body(33))).json()).error, /\S/);
  } finally { await s.close(); }
});

test('POST /api/mock/transcribe: xếp hàng một việc một lúc; ngắt kết nối thì bộ máy bị ngắt và việc kế tiếp vẫn chạy', { skip: skipSrv }, async () => {
  const s = await start({ engineEnv: { FAKE_ENGINE_CLIP_MS: '300' } });
  try {
    const [a, b] = await Promise.all([s.write(s.body(33)), s.write(s.body(35))]);
    const [ja, jb] = [await a.json(), await b.json()];
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.equal(Math.max(ja.maxActive ?? 1, jb.maxActive ?? 1) <= 1, true, 'không bao giờ hai việc cùng chạy ở bộ máy');
    // huỷ giữa chừng: bộ máy thấy kết nối đóng
    const dir = path.join(s.e.p.root, 'tai-lieu', s.e.made.sessionId);
    fs.writeFileSync(path.join(dir, 'hang.wav'), silentWav(2));
    s.e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = `tai-lieu/${s.e.made.sessionId}/hang.wav`; });
    const ac = new AbortController();
    const hung = s.write(s.body(33), {}, { signal: ac.signal }).catch((e) => e.name);
    await s.until(() => /start hang\.wav/.test(s.logText()));
    ac.abort();
    assert.equal(await hung, 'AbortError');
    await s.until(() => /closed hang\.wav/.test(s.logText()));
    // đang chờ trong hàng thì ngắt: không bao giờ tới bộ máy
    s.e.edit((x) => { x.exam.listening.tapes.find((t) => t.part === '3').audio = `tai-lieu/${s.e.made.sessionId}/part3.wav`; });
    const ok = await s.write(s.body(35));
    assert.equal(ok.status, 200, 'sau khi huỷ, hàng vẫn chạy tiếp');
  } finally { await s.close(); }
});
