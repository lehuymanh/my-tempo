/**
 * Mở nhiều cửa sổ Nhịp cùng lúc (docs/thu-nghiem/2026-12-29-qa/G-persona-nhieu-viec.md): trình duyệt chỉ cho 6 kết nối tới một máy chủ,
 * nên các cửa sổ dùng chung một luồng sự kiện; thao tác chưa gửi của cửa sổ đã đóng được cửa sổ còn mở gửi thay.
 * Cần Chromium thật (NHIP_TEST_CHROMIUM), không có thì tự bỏ qua.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './mock-env.mjs';
import { ROOT, open } from './khung-chung-trinh-duyet.mjs';

let coSqlite = true;
try { await import('node:sqlite'); } catch { coSqlite = false; }
let b = null;
before(async () => { b = coSqlite ? await open() : null; });
after(async () => { if (b) await b.close(); });

async function mayChu({ tuDien = false } = {}) {
  const { createServer } = await import('../server.mjs');
  const p = tmpProject('nhip-nhieu-the-');
  for (const f of ['index.html', 'css', 'assets', 'data']) fs.cpSync(path.join(ROOT, f), path.join(p.root, f), { recursive: true, filter: (x) => !(tuDien ? /content\.js/ : /tu-dien|content\.js/).test(path.basename(x)) });
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  const s = { p, base: `http://127.0.0.1:${port}`, app: null };
  s.mo = async () => { s.app = await createServer({ root: p.root, dataDir: path.join(p.dir, 'du-lieu'), port, log: () => {}, closeGraceMs: 200 }); await new Promise((r) => s.app.server.listen(port, '127.0.0.1', r)); };
  s.tat = async () => { if (s.app) { await s.app.close(); s.app = null; } };
  s.dong = async () => { await s.tat(); p.rm(); };
  await s.mo();
  return s;
}
const vao = async (ctx, base, hash = '#/') => {
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  await p.goto(`${base}/${hash}`, { timeout: 6000 });
  await p.waitForFunction(() => window.TA && TA.store && TA.store.get() && document.querySelector('#app-main .page'));
  return p;
};
const them = (p, w) => p.evaluate((x) => { TA.store.update((s) => { TA.vocab.add(s, { word: x, meaning: 'nghĩa', date: '2026-12-29' }); }); }, w);
const coTu = (p, w) => p.waitForFunction((x) => TA.store.get().vocab.some((v) => v.word === x), w, { timeout: 6000 });

test('G-01: mở 8 cửa sổ cùng lúc vẫn tải, lưu và thấy thay đổi của nhau; đóng cửa sổ giữ luồng sự kiện thì cửa sổ khác nhận thay', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu();
  const ctx = await b.browser.newContext();
  try {
    const the = [];
    for (let i = 0; i < 8; i++) the.push(await vao(ctx, s.base));
    assert.equal(s.app.activity().pages, 1, 'cả trình duyệt chỉ giữ một kết nối sự kiện');
    await them(the[7], 'wordfromeight');
    for (const p of the.slice(0, 7)) await coTu(p, 'wordfromeight');
    await the[0].close();
    await them(the[3], 'afterleader');
    for (const p of the.slice(1)) await coTu(p, 'afterleader');
    assert.equal(s.app.activity().pages, 1);
  } finally { await ctx.close(); await s.dong(); }
});

test('G-01: Nhịp tắt rồi mở lại thì mọi cửa sổ đều biết và tự gửi phần còn chờ', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu();
  const ctx = await b.browser.newContext();
  try {
    const a = await vao(ctx, s.base), c = await vao(ctx, s.base), d = await vao(ctx, s.base);
    for (const p of [a, c, d]) await p.evaluate(() => { window.__tt = []; TA.bus.on('sync:state', (x) => window.__tt.push(x.state)); });
    await s.tat();
    for (const p of [a, c, d]) await p.waitForFunction(() => window.__tt.includes('offline'));
    await them(c, 'typedoffline');
    await s.mo();
    for (const p of [a, c, d]) await p.waitForFunction(() => ['online', 'synced'].includes(window.__tt.at(-1)), null, { timeout: 12000 });
    for (const p of [a, d]) await coTu(p, 'typedoffline');
  } finally { await ctx.close(); await s.dong(); }
});

test('G-03: cửa sổ đóng khi Nhịp đang tắt: cửa sổ còn mở gửi thay phần chưa lưu ngay khi có lại kết nối', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu();
  const ctx = await b.browser.newContext();
  try {
    const a = await vao(ctx, s.base), c = await vao(ctx, s.base);
    await s.tat();
    await them(c, 'orphanword');
    await c.waitForFunction(() => Object.keys(localStorage).some((k) => /outbox|thu-di/.test(k) && localStorage[k].includes('orphanword')));
    await c.close();
    await s.mo();
    await a.waitForFunction(() => TA.store.get().vocab.some((v) => v.word === 'orphanword'), null, { timeout: 15000 });
    const left = await a.evaluate(() => Object.keys(localStorage).filter((k) => localStorage[k].includes('orphanword')));
    assert.deepEqual(left, [], 'gửi xong thì dọn hộp thư đi');
  } finally { await ctx.close(); await s.dong(); }
});

test('G-02: hai cửa sổ cùng làm một bài, mỗi bên một câu: đáp án của cả hai đều còn', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu();
  const ctx = await b.browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await vao(ctx, s.base);
    const id = await a.evaluate(() => {
      let e = null;
      const q = (i) => ({ id: `q${i}`, no: i, prompt: `Câu ${i}`, options: ['a', 'b', 'c', 'd'], answer: 'A' });
      TA.store.update((st) => { e = TA.exercises.add(st, { title: 'Bài thử', kind: 'homework', scope: '5', date: '2026-12-29' }); e.questions = [q(1), q(2), q(3)]; });
      return e.id;
    });
    await a.evaluate(() => TA.store.settle());
    await a.evaluate((x) => { location.hash = `#/quiz/${x}`; }, id);
    const c = await vao(ctx, s.base, `#/quiz/${id}`);
    for (const p of [a, c]) await p.click('[data-start] button[type=submit]');
    const lam = async (p) => { await p.click('button[data-opt="0"]'); await p.click('[data-action="check"]'); await p.evaluate(() => TA.store.settle()); };
    await lam(a);
    await c.waitForFunction((x) => Object.keys((TA.exercises.get(TA.store.get(), x).quizRun || {}).answers || {}).includes('q1'), id);
    await c.click('[data-goto="1"]');
    await lam(c);
    await a.waitForTimeout(600);   // hai bên gửi sát nhau: bên bị đè nhận tin rồi gửi bù
    const dap = () => a.evaluate(async (x) => Object.keys((await (await fetch('/api/state', { headers: { 'X-Nhip': '1' } })).json()).exercises.find((e) => e.id === x).quizRun.answers).sort(), id);
    assert.deepEqual(await dap(), ['q1', 'q2']);
  } finally { await ctx.close(); await s.dong(); }
});

test('G-08: cửa sổ này bấm nghe thì cửa sổ kia đang đọc phải im, không có hai tiếng cùng lúc', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu();
  const ctx = await b.browser.newContext();
  try {
    const a = await vao(ctx, s.base), c = await vao(ctx, s.base);
    for (const p of [a, c]) await p.evaluate(() => {
      const n = 8000 * 6, buf = new DataView(new ArrayBuffer(44 + n)), chu = (o, x) => [...x].forEach((k, i) => buf.setUint8(o + i, k.charCodeAt(0)));
      chu(0, 'RIFF'); buf.setUint32(4, 36 + n, true); chu(8, 'WAVEfmt '); buf.setUint32(16, 16, true); buf.setUint16(20, 1, true); buf.setUint16(22, 1, true);
      buf.setUint32(24, 8000, true); buf.setUint32(28, 8000, true); buf.setUint16(32, 1, true); buf.setUint16(34, 8, true); chu(36, 'data'); buf.setUint32(40, n, true);
      for (let i = 0; i < n; i++) buf.setUint8(44 + i, 128);
      const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
      window.__a = [];
      window.Audio = function () { const x = document.createElement('audio'); x.src = url; x.muted = true; window.__a.push(x); return x; };   // tệp câm 6 giây, tắt tiếng để được tự phát
      window.__nghe = () => TA.speech.say({ word: 'apple', audio: { us: 'tai-lieu/x/apple.mp3' } }, { accent: 'us' });
      window.__keu = () => window.__a.filter((x) => !x.paused && !x.ended).length;
    });
    assert.equal((await a.evaluate(() => window.__nghe())).source, 'file');
    assert.equal(await a.evaluate(() => window.__keu()), 1);
    await c.evaluate(() => window.__nghe());
    await a.waitForFunction(() => window.__keu() === 0, null, { timeout: 2000 });
    assert.equal(await c.evaluate(() => window.__keu()), 1, 'cửa sổ vừa bấm vẫn đọc tiếp');
  } finally { await ctx.close(); await s.dong(); }
});

test('G-07: tra trực tuyến lúc mạng yếu: thấy ngay phần tra trên máy, huỷ được; lỗi thì có nút Thử lại tại chỗ', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu({ tuDien: true });
  const ctx = await b.browser.newContext();
  try {
    const p = await vao(ctx, s.base);
    let kieu = 'treo';
    const goi = [];
    await p.route('**/api/dict?*', async (r) => {
      goi.push(kieu);
      if (kieu === 'treo') return;                       // mạng yếu: không bao giờ trả lời
      if (kieu === 'loi') { await r.abort('internetdisconnected'); return; }
      await r.fulfill({ json: { word: 'budget', core: null, merged: { senses: [{ pos: 'n', vi: ['ngân sách'], source: 'vi-wiktionary' }], sources: ['vi-wiktionary'] }, online: true } });
    });
    await p.evaluate(() => TA.forms.vocab());
    await p.fill('[name=word]', 'budget');
    await p.click('[data-dict-lookup]');
    await p.click('[data-dict-online]');
    await p.waitForSelector('[data-dict-net="wait"]');
    assert.match(await p.textContent('[data-dict-net]'), /Đang tra trực tuyến/);
    assert.ok(await p.$('[data-dict-box] .dict-entry'), 'phần tra trên máy vẫn xem và chọn được trong lúc chờ');
    await p.click('[data-dict-net-cancel]');
    await p.waitForSelector('[data-dict-net]', { state: 'detached' });
    assert.equal(await p.$eval('[data-dict-lookup]', (x) => x.disabled), false);
    assert.equal(await p.$('.toast--error'), null, 'tự huỷ thì không báo lỗi');
    kieu = 'loi';
    await p.click('[data-dict-online]');
    await p.waitForSelector('[data-dict-net="error"]');
    assert.match(await p.textContent('[data-dict-net]'), /không kết nối được mạng/);
    kieu = 'duoc';
    await p.click('[data-dict-net-retry]');
    await p.waitForSelector('[data-dict-net]', { state: 'detached' });
    assert.match(await p.textContent('[data-dict-box]'), /ngân sách/);
    assert.deepEqual(goi, ['treo', 'loi', 'duoc']);
  } finally { await ctx.close(); await s.dong(); }
});
