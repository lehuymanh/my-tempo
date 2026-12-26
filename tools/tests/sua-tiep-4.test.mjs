/**
 * sua-tiep-4: các lỗi còn lại của đợt 4.
 *  - Chép chính tả: số đọc bằng chữ kèm một từ thừa không được làm chấm câu bị lỗi.
 *  - Lịch: dòng "Đã làm ngày này" hiện điểm, không hiện mã HTML.
 *  - Điểm lỗi 2.8.0 không hiện ở danh sách bài và thẻ đề.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import os from 'node:os';
import net from 'node:net';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// ---------- Chép chính tả ----------
test('số đọc bằng chữ kèm từ thừa vẫn chấm được', () => {
  const E = loadDomain().dictation;
  for (const [ref, typed] of [
    ['Room two oh four is open', 'Room 204 is open extra'],
    ['Call five five five one two three four now', 'Call 555-1234 now please'],
    ['Call five five five, one two three four now.', 'Call 555 1234 now please'],
  ]) {
    const r = plain(E.compare(ref, typed));
    assert.ok(r, ref);
    assert.equal(r.marks.filter((m) => m.status === 'ok').length >= 4, true, ref);
    assert.equal(r.extras.length, 1, `${ref}: một từ thừa`);
  }
});

// ---------- Điểm lỗi 2.8.0 ở danh sách bài và thẻ đề; dòng Lịch ----------
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function load(extra = []) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const TODAY = '2026-12-26';

/** Đề thi thử hai câu, một lần thi đủ (580 điểm) rồi một lần Luyện Part 5 mà bản 2.8.0 ghi 30 + 10 đè lên bài. */
function oldBugExam() {
  const q = (n) => ({ id: `q${n}`, no: n, prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 'B', part: 5 });
  const full = { at: `${TODAY}T08:00:00.000Z`, answers: { q1: { chosen: 1, correct: true }, q2: { chosen: 1, correct: true } }, correct: 2, total: 2, seconds: 600, exam: { mode: 'that', listening: 290, reading: 290 } };
  const part = { at: `${TODAY}T09:00:00.000Z`, answers: { q1: { chosen: 1, correct: true } }, correct: 1, total: 1, seconds: 60, exam: { mode: 'luyen', parts: [5], listening: 30, reading: 10 } };
  return { id: 'ex1', title: 'ETS Test 1', kind: 'mock', scope: 'full', status: 'done', date: '2026-12-19', doneAt: TODAY, listening: 30, reading: 10, questions: [q(1), q(2)], attempts: [full, part] };
}

test('thẻ đề và danh sách bài không hiện điểm lỗi 2.8.0 (40 điểm)', () => {
  const T = load(['js/features/shared/views.js']);
  const ex = oldBugExam();
  const out = String(T.views.scoreText(ex));
  assert.match(out, />580</, 'tổng là điểm lần thi đủ');
  assert.doesNotMatch(out, />40</);

  // Thẻ đề ở trang Đề & sách
  const P = load(['js/features/shared/views.js', 'js/features/practice.js']);
  P.storage = {};
  P.viz = { bindTips() {} };
  const page = P.registry.pages().find((p) => p.id === 'practice');
  const card = String(page.render({ state: { exercises: [oldBugExam()], sessions: [] }, query: {}, on() {}, setQuery() {} }));
  assert.doesNotMatch(card, /<b class="num">40<\/b>/, 'không có 40 điểm ước tính');
  assert.doesNotMatch(card, /<b class="num">990<\/b>/);
  assert.match(card, /Lần gần nhất/);
});

test('Lịch: dòng "Đã làm ngày này" hiện điểm, không hiện mã HTML', () => {
  const T = load(['js/features/shared/views.js', 'js/features/calendar.js']);
  const s = T.store.defaults();
  const ses = T.sessions.create(s, { id: 'gd', date: '2026-12-19', title: 'Gói', status: 'done' });
  ses.material = { content: 'x', resources: [], source: '' };
  const ex = T.exercises.add(s, { id: 'ex1', sessionId: 'gd', date: '2026-12-19', title: 'ETS Test 1', kind: 'mock', scope: 'full', status: 'todo' });
  ex.questions = [{ id: 'q1', no: 1, prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 'B', part: 5 }];
  ex.attempts = [{ at: new Date(`${TODAY}T09:00:00`).toISOString(), answers: { q1: { chosen: 1, correct: true } }, correct: 1, total: 1, seconds: 60, exam: { mode: 'that' } }];
  Object.assign(ex, { status: 'done', correct: 1, total: 1, doneAt: TODAY });
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'calendar');
  const out = String(page.render({ state: s, query: { m: '2026-12', d: TODAY } }));
  assert.match(out, /Đã làm ngày này/);
  assert.doesNotMatch(out, /&lt;b/);
  assert.match(out, /<b class="num">1\/1<\/b>/);
});

// ---------- Trình duyệt thật ----------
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
  tmp = fs.mkdtempSync(path.join(process.env.SUA_TIEP_4_TMP || os.tmpdir(), 'sua-tiep-4-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.SUA_TIEP_4_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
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


test('hộp "Còn N câu chưa làm": Enter liên tiếp bấm Làm tiếp, không kết thúc đề', { skip, timeout: 60000 }, async () => {
  const { page, ctx, errors } = await openQuiz();
  await page.click('[data-goto="5"]');
  await page.keyboard.press('a');
  await page.keyboard.press('Enter'); // Kiểm tra
  await page.keyboard.press('Enter'); // Xem kết quả: hộp hỏi mở ra
  await page.locator('dialog[open]').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.textContent.trim()), 'Làm tiếp');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await page.locator('.hero__title').count(), 0, 'đề chưa kết thúc');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// ---------- Biểu đồ nhịp học: đủ tên tháng ----------
function loadCharts() {
  const window = { addEventListener() {}, innerWidth: 1280, TA_CONTENT: null };
  const fakeSvg = () => ({ querySelector: () => ({ addEventListener() {}, setAttribute() {} }), getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const document = { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {} } };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/charts.js']) vm.runInContext(read(f), ctx, { filename: f });
  const el = (width) => ({ clientWidth: width, innerHTML: '', __tipsBound: false, addEventListener() {}, removeEventListener() {}, get firstElementChild() { return fakeSvg(); } });
  return { viz: window.TA.viz, el };
}

test('lịch nhiệt: tháng có từ 4 cột trở lên luôn có tên (26/12/2026 từng thiếu Th7)', () => {
  const { viz, el } = loadCharts();
  const day = 86400000;
  for (const [W, weeks] of [[343, 26], [520, 26], [1100, 26], [520, 17], [1100, 17]]) {
    for (let t = Date.UTC(2026, 11, 26); t < Date.UTC(2027, 11, 31); t += 3 * day) {
      const end = new Date(t).toISOString().slice(0, 10);
      const box = el(W);
      viz.heatmap(box, { counts: {}, weeks, end });
      const shown = new Set([...box.innerHTML.matchAll(/>Th(\d+)</g)].map((m) => Number(m[1])));
      const endD = new Date(`${end}T00:00:00Z`);
      const monday = new Date(endD.getTime() - ((endD.getUTCDay() + 6) % 7) * day);
      const cols = {};
      for (let c = 0; c < weeks - 1; c++) { const m = new Date(monday.getTime() - (weeks - 1 - c) * 7 * day).getUTCMonth() + 1; cols[m] = (cols[m] || 0) + 1; }
      for (const [m, n] of Object.entries(cols)) if (n >= 4) assert.ok(shown.has(Number(m)), `${end}, W=${W}, ${weeks} tuần: thiếu Th${m} (có ${[...shown]})`);
    }
  }
});

// ---------- Từ điển Hình ảnh: gõ liền ----------
test('Từ điển Hình ảnh: gõ liền "email", "xray", "checkin" ra e-mail, x-ray, check-in', () => {
  const T = load(['js/domain/visual-dict.js']);
  const V = T.visualDict;
  const w = (id, word, page) => ({ id, word, page, no: 1, stage: 1, unit: 1, vi: '' });
  const cat = { pages: { 1: {}, 2: {}, 3: {} }, words: [w('a', 'check email', 1), w('b', 'e-mail', 2), w('c', 'x-ray', 2), w('d', 'check-in', 3), w('e', 'office', 3), w('f', 'checking account number', 3)], units: [], stages: [] };
  assert.equal(V.search('email', {}, cat)[0].word, 'e-mail');
  assert.equal(V.search('xray', {}, cat)[0].word, 'x-ray');
  assert.equal(V.search('checkin', {}, cat)[0].word, 'check-in');
  assert.equal(V.search('office', {}, cat)[0].word, 'office');
  assert.equal(V.search('e-mail', {}, cat)[0].word, 'e-mail');
  assert.ok(V.expandKeys('e-mail').includes('e mail') && V.expandKeys('e-mail').includes('email'));
});

// ---------- Từ điển Hình ảnh: Back, Forward, Back ----------
function vdCatalog() {
  const words = [];
  for (let i = 1; i <= 100; i++) words.push({ id: `table-${i}`, word: `table ${i}`, key: `table ${i}`, vi: `cái bàn số ${i}` });
  const full = words.map((w) => ({ ipa: '', pos: 'n', collocation: '', example: '', exampleVi: '', note: '', stage: 1, unit: '001', unitTitle: 'Khu phố', page: 3, bookPage: 2, bbox: null, meaningBbox: null, cropId: '', ...w }));
  return {
    version: 1, source: 'fixture', totalPages: 1,
    stages: [{ stage: 1, title: 'Đô thị', subtitle: '', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: full.length }],
    units: [{ stage: 1, code: '001', title: 'Khu phố', pageStart: 3, pageEnd: 3 }],
    pages: { 3: { page: 3, bookPage: 2, stage: 1, unit: '001', unitTitle: 'Khu phố', kind: 'content', sections: [], w: 1000, h: 1000,
      origSrc: 'tai-lieu/visual-toeic/pages/p003.webp', viSrc: 'tai-lieu/visual-toeic/vi/p003.webp', localized: true, wordIds: full.map((w) => w.id), cropIds: [] } },
    crops: {}, words: full,
  };
}

test('Từ điển Hình ảnh: Back, Forward, Back lần nữa vẫn giữ số thẻ đã Hiện thêm', { skip, timeout: 60000 }, async () => {
  await setup();
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await page.route('**/tai-lieu/visual-toeic/catalog.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.TA_VISUAL_DICT = ${JSON.stringify(vdCatalog())};` }));
    await page.route('**/tai-lieu/visual-toeic/**/*.webp', (r) => r.fulfill({ status: 404, body: '' }));
    await page.goto(`${base}/#/visual-dict?q=table`);
    await page.waitForSelector('.vd-hit');
    await page.click('[data-vd-more-hits]');
    await page.waitForFunction(() => document.querySelectorAll('.vd-hit').length === 72);
    await page.locator('.vd-hit').nth(60).click();
    await page.waitForFunction(() => !location.hash.includes('q=table'));
    for (let round = 0; round < 3; round++) {
      await page.goBack();
      await page.waitForSelector('.vd-hit');
      await page.waitForTimeout(300);
      assert.equal(await page.locator('.vd-hit').count(), 72, `lần Back thứ ${round + 1}`);
      await page.goForward();
      await page.waitForFunction(() => !location.hash.includes('q=table'));
    }
  } finally { await page.close(); }
});
