/**
 * luyen-diem, đo bằng trình duyệt thật (Chromium + Playwright): làm từng câu ở #/quiz.
 *   - luyen-chep-1: câu cuối mà còn câu trống thì hỏi "Còn N câu chưa làm" (Làm tiếp / Kết thúc); Kết thúc sớm không quy điểm.
 *   - luyen-chep-12: bấm ô số câu bằng chuột rồi chọn đáp án thì Enter vẫn kiểm tra.
 * Không có Chromium thì bỏ qua.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.NHIP_CHROMIUM || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
let playwright = null;
try { playwright = createRequire('/opt/node-tools/package.json')('playwright'); } catch { /* không có Playwright */ }
const skip = playwright && fs.existsSync(CHROME) ? false : 'không có Chromium hoặc Playwright';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const fakeEngine = { start() {}, stop: async () => {}, status: () => ({ state: 'ready', message: '' }), ready: () => true, probe: () => false, busy: async () => false, restart: async () => ({ state: 'ready' }), proxy: async () => {} };

let server = null, browser = null, base = '', tmp = '';
async function setup() {
  if (server) return;
  tmp = fs.mkdtempSync(path.join(process.env.LUYEN_DIEM_TMP || os.tmpdir(), 'luyen-diem-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.LUYEN_DIEM_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
  await new Promise((r) => server.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  browser = await playwright.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}
after(async () => {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server && server.close) await server.close(); } catch { /* ignore */ }
  try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
});

async function openQuiz() {
  await setup();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}/#/hom-nay`);
  await page.waitForFunction(() => window.TA && TA.store && TA.exercises);
  const id = await page.evaluate(() => {
    const spec = [[1, '1'], [2, '1'], [7, '2'], [101, '5'], [102, '5'], [147, '7']];
    let id = null;
    TA.store.update((s) => {
      const e = TA.exercises.add(s, { title: 'Đề thử điểm', kind: 'mock', scope: 'full' });
      e.questions = spec.map(([no, part]) => ({ id: `q${no}`, no, part, options: ['a', 'b', 'c', 'd'], answer: 'A', answerSource: 'tai-lieu' }));
      id = e.id;
    });
    return id;
  });
  await page.goto(`${base}/#/quiz/${id}`);
  await page.waitForSelector('[data-start]');
  await page.click('[data-start] button[type=submit]');
  await page.waitForSelector('.options');
  return { page, ctx, errors, id };
}
const stateOf = (page, id) => page.evaluate((i) => { const e = TA.exercises.get(TA.store.get(), i); return JSON.parse(JSON.stringify({ l: e.listening, r: e.reading, n: e.attempts.length, est: e.attempts[0] && e.attempts[0].estimate || null, correct: e.correct, total: e.total })); }, id);

test('luyen-chep-1: nhảy tới câu cuối, làm 2 câu: hỏi "Còn 4 câu chưa làm"; Làm tiếp về câu trống đầu tiên; Kết thúc chỉ ghi số câu đúng, không điểm', { skip, timeout: 60000 }, async () => {
  const { page, ctx, errors, id } = await openQuiz();
  await page.keyboard.press('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // Câu tiếp (hộp thoại chưa hiện: chưa phải câu cuối)
  await page.click('[data-goto="5"]');
  await page.keyboard.press('a');
  await page.keyboard.press('Enter'); // kiểm tra câu 6
  await page.click('[data-action="next"]'); // Xem kết quả
  const dlg = page.locator('dialog[open]');
  await dlg.waitFor();
  assert.match(await dlg.innerText(), /Còn 4 câu chưa làm/);
  assert.equal(await dlg.locator('button', { hasText: 'Làm tiếp' }).count(), 1);
  await dlg.locator('button', { hasText: 'Làm tiếp' }).click();
  assert.match(await page.locator('h1.sr-only').innerText(), /câu 2\/6/);
  assert.equal(await page.locator('.hero__title').count(), 0, 'chưa kết thúc');
  await page.click('[data-goto="5"]');
  await page.click('[data-action="next"]');
  await page.locator('dialog[open] button', { hasText: 'Kết thúc' }).click();
  await page.waitForSelector('.hero__title');
  assert.match(await page.locator('.hero__title').innerText(), /2\/2 câu đúng/);
  assert.doesNotMatch(await page.locator('.hero__meta').innerText(), /Điểm quy đổi/);
  assert.match(await page.locator('.hero__meta').innerText(), /Chưa làm hết đề nên chưa quy ra điểm cả đề/);
  const st = await stateOf(page, id);
  assert.deepEqual([st.l, st.r, st.est, st.correct, st.total], [null, null, null, 2, 2]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('luyen-chep-1: làm đủ 6 câu thì không hỏi và có điểm ước tính', { skip, timeout: 60000 }, async () => {
  const { page, ctx, id } = await openQuiz();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('a');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
  }
  await page.waitForSelector('.hero__title');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  const st = await stateOf(page, id);
  assert.ok(st.l > 0 && st.r > 0, 'điểm ước tính được ghi khi đủ câu');
  await ctx.close();
});

test('luyen-chep-12: bấm ô số câu bằng chuột, nhấn A rồi Enter thì kiểm tra câu đó', { skip, timeout: 60000 }, async () => {
  const { page, ctx } = await openQuiz();
  for (const i of [3, 4, 2]) {
    await page.click(`[data-goto="${i}"]`);
    await page.keyboard.press('a');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.feedback');
    assert.equal(await page.locator('.q-dot.is-current').innerText(), String(i + 1));
    assert.equal(await page.locator('.feedback--ok').count(), 1, `ô ${i + 1}: đã kiểm tra`);
  }
  await ctx.close();
});

// ---------- Phòng thi, đề băng theo câu: đo bằng Chromium thật ----------
/** Tệp WAV im lặng 8 kHz, 8 bit, mono, dài `sec` giây. */
function silentWav(sec) {
  const n = Math.round(8000 * sec);
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  return b;
}

async function openRoom(width = 1100) {
  await setup();
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const wav = silentWav(30);
  // Tệp nghe có hỗ trợ Range như máy chủ thật: không thì trình duyệt không cho tua
  await page.route('**/tai-lieu-thu/**', (route) => {
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '');
    if (!m) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes' }, body: wav });
    const a = Number(m[1]), z = m[2] ? Number(m[2]) : wav.length - 1;
    return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${z}/${wav.length}` }, body: wav.subarray(a, z + 1) });
  });
  await page.addInitScript(() => {
    const A = window.Audio;
    window.__auds = [];
    window.Audio = function (...args) { const o = new A(...args); window.__auds.push(o); return o; };
    window.Audio.prototype = A.prototype;
  });
  await page.goto(`${base}/#/hom-nay`);
  await page.waitForFunction(() => window.TA && TA.store && TA.exercises);
  const id = await page.evaluate(() => {
    let id = null;
    const q = (no, part) => ({ id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu', audio: `tai-lieu-thu/c${no}.wav` });
    TA.store.update((s) => {
      const e = TA.exercises.add(s, { title: 'Đề băng theo câu', kind: 'mock', scope: 'full' });
      e.exam = { layout: 'cbt' };
      e.questions = [q(1, '1'), q(2, '1'), q(7, '2'), q(8, '2')];
      id = e.id;
    });
    return id;
  });
  await page.goto(`${base}/#/exam/${id}?mode=luyen`);
  await page.waitForSelector('[data-exam-start]');
  await page.click('[data-exam-start] button[type=submit]');
  await page.waitForSelector('[data-action="audio-toggle"]');
  return { page, ctx, errors, id };
}

for (const width of [375, 1100]) {
  test(`luyen-chep-7: Luyện băng theo câu, bề rộng ${width}: có Lùi, Tiến 5 giây, không tràn ngang, nút đủ lớn; bấm tua trong tệp đang phát`, { skip, timeout: 60000 }, async () => {
    const { page, ctx, errors } = await openRoom(width);
    for (const sel of ['audio-toggle', 'audio-replay', 'audio-back', 'audio-fwd']) {
      const box = await page.locator(`[data-action="${sel}"]`).boundingBox();
      assert.ok(box && box.width >= 24 && box.height >= 24, `${sel} đủ lớn: ${JSON.stringify(box)}`);
      assert.ok(box.x >= 0 && box.x + box.width <= width + 0.5, `${sel} nằm trong màn ${width}: ${JSON.stringify(box)}`);
    }
    const over = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, foot: (() => { const f = document.querySelector('.exam-foot'); return f ? f.scrollWidth - f.clientWidth : 0; })() }));
    assert.ok(over.sw <= over.iw, `không cuộn ngang: ${JSON.stringify(over)}`);
    assert.ok(over.foot <= 1, `thanh dưới không tràn: ${JSON.stringify(over)}`);
    // tua: tệp đang phát là tệp của câu 1 (băng theo câu)
    await page.waitForFunction(() => window.__auds.length && window.__auds[0].readyState >= 1 && window.__auds[0].duration > 20);
    await page.evaluate(() => { window.__auds[0].currentTime = 10; });
    await page.click('[data-action="audio-fwd"]');
    const t1 = await page.evaluate(() => window.__auds[0].currentTime);
    assert.ok(Math.abs(t1 - 15) < 1.2, `tiến 5 giây: ${t1}`);
    await page.click('[data-action="audio-back"]');
    const t2 = await page.evaluate(() => window.__auds[0].currentTime);
    assert.ok(Math.abs(t2 - 10) < 1.4, `lùi 5 giây: ${t2}`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}
