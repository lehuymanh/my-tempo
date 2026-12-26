/**
 * Trang xem lại Speaking và Writing, đo bằng trình duyệt thật (Chromium + Playwright), phản hồi của bộ máy giả:
 *   - xem-lai-1: chữ, dấu tích, mức điểm đang gõ dở không mất khi trang tự cập nhật, khi lưu câu khác, phân tích lại,
 *     thêm thẻ từ; rời trang hay vẽ lại khi còn phần chưa lưu thì hỏi trước.
 *   - xem-lai-2: mức gợi ý đi theo dấu tích tới khi người học tự chọn; "Cần luyện lại" do app tích cũng đi theo.
 *   - xem-lai-4/6/7 và phong-video-13: đề video không tranh không chữ có nút Xem lại đề; video hay ảnh đã mất thì nói rõ;
 *     phát đoạn mẫu thì dừng bản ghi và ngược lại; nhiều đoạn phát lần lượt.
 *   - giao-dien-3/14: ảnh đề giữ tỉ lệ, hàng câu có mũi tên.
 * Không có Chromium thì bỏ qua.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.NHIP_CHROMIUM || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';

let playwright = null;
try {
  const req = createRequire('/opt/node-tools/package.json');
  playwright = req('playwright');
} catch { /* không có Playwright */ }
const canRun = Boolean(playwright) && fs.existsSync(CHROME);
const skip = canRun ? false : 'không có Chromium hoặc Playwright';

/** Video 1 giây và ảnh 960x640 thật do ffmpeg tạo; không có ffmpeg thì các thử nghiệm cần chúng bị bỏ qua. */
let media = null;
function makeMedia() {
  if (media !== null) return media;
  media = false;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xem-lai-media-'));
    const run = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'ignore', timeout: 20000 });
    run(['-f', 'lavfi', '-i', 'color=c=blue:s=64x48:d=1', '-c:v', 'libvpx', '-an', path.join(dir, 'v.webm')]);
    run(['-f', 'lavfi', '-i', 'color=c=red:s=960x640', '-frames:v', '1', path.join(dir, 'p.png')]);
    media = { video: fs.readFileSync(path.join(dir, 'v.webm')), png: fs.readFileSync(path.join(dir, 'p.png')) };
    fs.rmSync(dir, { recursive: true, force: true });
  } catch { media = false; }
  return media;
}
const skipMedia = canRun && makeMedia() ? false : 'không có Chromium hoặc ffmpeg';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

const fakeEngine = { start() {}, stop: async () => {}, status: () => ({ state: 'ready', message: '' }), ready: () => true, probe: () => false, busy: async () => false, restart: async () => ({ state: 'ready' }), proxy: async () => {} };

let server = null;
let browser = null;
let base = '';
let tmp = '';

async function setup() {
  if (server) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'xem-lai-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.XEM_LAI_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
  await new Promise((r) => server.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  browser = await playwright.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}

after(async () => {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server && server.close) await server.close(); } catch { /* ignore */ }
  try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
});

const ITEMS = [
  { q: 1, task: 'read_aloud', has_audio: true, duration_s: 10, expected_resp_s: 45, flags: [], status: 'analyzed' },
  { q: 3, task: 'describe_picture', has_audio: true, duration_s: 20, expected_resp_s: 30, flags: [], status: 'analyzed' },
  { q: 5, task: 'respond_questions', has_audio: true, duration_s: 15, expected_resp_s: 15, flags: [], status: 'analyzed' },
];

/** Bộ máy giả: giữ dữ liệu trong bộ nhớ, đếm số lần gọi để test điều khiển được. */
function makeApi(over = {}) {
  const st = {
    queue: { queued: [], running: null },
    selfChecks: {},
    puts: [],
    analysisCalls: 0,
    exam: {
      kind: 'video', exam_id: 'e1',
      data: {
        items: [
          { q: 1, task: 'read_aloud', play: [[1, 3]], text: { reference_text: 'Hello there.' } },
          { q: 3, task: 'describe_picture', play: [[10, 11], [20, 21]], sample_answer: [[30, 31], [40, 41]] },
          { q: 5, task: 'respond_questions', play: [[50, 52]] },
        ],
      },
    },
    ...over,
  };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const handler = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/sw', '');
    const m = req.method();
    if (p === '/sessions/s1' && m === 'GET' && over.sessionMissing) return json(route, { error: 'not found' }, 404);
    if (p === '/sessions/s1' && m === 'GET') {
      return json(route, { id: 's1', exam_id: 'e1', exam_title: 'Đề thử', created_at: '2026-12-01T10:00:00', completed_at: '2026-12-01T10:30:00', items: ITEMS });
    }
    if (p === '/sessions/s1/exam') return json(route, st.exam);
    if (p === '/sessions/s1/analysis') {
      if (m === 'POST') { st.analysisCalls += 1; return json(route, { ok: true }); }
      return json(route, { items: ITEMS.map((i) => ({ q: i.q, status: 'analyzed', summary: { status: 'ok', transcript: over.noTranscript ? '' : 'hello there', words: [] } })), queue: st.queue });
    }
    if (p === '/sessions/s1/analyze') { st.analysisCalls += 1; return json(route, { ok: true }); }
    if (p === '/sessions/s1/grades') return json(route, { grades: [], summary: null });
    if (p === '/sessions/s1/phone-feedback') return json(route, { correct: [] });
    if (p === '/sessions/s1/self-checks') return json(route, { items: st.selfChecks });
    if (p.startsWith('/sessions/s1/self-checks/') && m === 'PUT') {
      const q = Number(p.split('/').pop());
      const body = JSON.parse(req.postData() || '{}');
      st.puts.push({ q, body });
      st.selfChecks[q] = { ...body, updated_at: '2026-12-02T09:00:00' };
      return json(route, st.selfChecks[q]);
    }
    if (p === '/asr') return json(route, { ready: true });
    if (p === '/exam/video' || p === '/exam/frame' || p === '/exam/media' || p === '/sessions/s1/media') {
      const m2 = !over.mediaGone && makeMedia();
      if (m2 && p === '/exam/video') return route.fulfill({ status: 200, contentType: 'video/webm', body: m2.video });
      if (m2) return route.fulfill({ status: 200, contentType: 'image/png', body: m2.png });
      return route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' });
    }
    if (p.startsWith('/sessions/s1/audio/')) return route.fulfill({ status: 404, body: '' });
    return json(route, {});
  };
  return { st, handler };
}

async function openReview(api, { viewport = { width: 1100, height: 900 } } = {}) {
  await setup();
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/sw/**', api.handler);
  await page.goto(`${base}/#/sw/review/s1`);
  await page.waitForSelector('[data-sw-qrow="3"]');
  return { page, ctx, errors };
}

const openRow = (page, q) => page.evaluate((n) => { document.querySelector(`[data-sw-qrow="${n}"]`).open = true; }, q);

test('xem-lai-1: đang phân tích, trang tự cập nhật mỗi 3 giây mà chữ, dấu tích và mức điểm gõ dở vẫn còn', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ queue: { queued: [], running: 1 } });
  api.st.queue = { queued: [3], running: 1 };
  const { page, ctx, errors } = await openReview(api);
  try {
    await openRow(page, 3);
    const note = page.locator('[data-sw-qrow="3"] [data-sw-sc-note]');
    await page.locator('[data-sw-qrow="3"] [data-sw-sc-check]').first().check();
    await note.click();
    await page.keyboard.type('quên âm cuối');
    // đợi ít nhất một vòng tự cập nhật (3 giây)
    let polls = 0;
    page.on('request', (r) => { if (r.url().includes('/analysis')) polls += 1; });
    await page.waitForFunction(() => true);
    await page.waitForTimeout(3600);
    assert.ok(polls >= 1, 'trang đã tự cập nhật');
    assert.equal(await note.inputValue(), 'quên âm cuối');
    assert.equal(await page.locator('[data-sw-qrow="3"] [data-sw-sc-check]').first().isChecked(), true);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-sw-sc-note')), true, 'tiêu điểm vẫn ở ô ghi chú');
    assert.equal(await page.evaluate(() => document.querySelector('[data-sw-qrow="3"]').open), true);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('xem-lai-1: lưu tự rà câu khác không làm mất phần đang gõ ở câu này; ghi chú nhanh cũng giữ', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 1);
    await openRow(page, 3);
    await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').fill('gõ dở ở câu 3');
    await page.locator('[data-sw-qrow="3"] [data-qn-input]').fill('ghi nhanh dở');
    await page.locator('[data-sw-qrow="1"] [data-sw-sc-check]').first().check();
    await page.locator('[data-sw-qrow="1"] [data-sw-sc-save]').click();
    await page.waitForFunction(() => document.querySelector('[data-sw-qrow="1"] [data-sw-sc-chip]'));
    assert.equal(api.st.puts.length, 1);
    assert.equal(await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').inputValue(), 'gõ dở ở câu 3');
    assert.equal(await page.locator('[data-sw-qrow="3"] [data-qn-input]').inputValue(), 'ghi nhanh dở');
    assert.equal(await page.evaluate(() => document.querySelector('[data-sw-qrow="1"]').open), true, 'hàng đang mở vẫn mở');
  } finally { await ctx.close(); }
});

test('xem-lai-1: phân tích lại một câu khác không làm mất phần đang gõ', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').fill('chưa lưu');
    await page.locator('[data-sw-rev-reanalyze-all]').click();
    await page.waitForFunction(() => true);
    await page.waitForTimeout(400);
    assert.equal(api.st.analysisCalls >= 1, true);
    assert.equal(await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').inputValue(), 'chưa lưu');
  } finally { await ctx.close(); }
});

test('xem-lai-1: còn phần chưa lưu thì dữ liệu đổi (thêm thẻ) không vẽ đè trang; rời trang thì hỏi', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').fill('đang gõ');
    // thêm một thẻ từ: store đổi (không êm) làm router vẽ lại trang
    await page.evaluate(() => { TA.store.update((s) => { s.__probe = Date.now(); }); });
    await page.waitForTimeout(500);
    assert.equal(await page.locator('[data-sw-qrow="3"] [data-sw-sc-note]').inputValue(), 'đang gõ');
    // rời sang trang khác: có hộp hỏi
    await page.evaluate(() => { location.hash = '#/sw'; });
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => /sw\/review/.test(location.hash)), true, 'chưa rời trang khi chưa trả lời');
    assert.equal(await page.locator('text=Chưa lưu phần tự rà').count() > 0, true);
  } finally { await ctx.close(); }
});

test('xem-lai-2: mức gợi ý đi theo dấu tích tới khi tự chọn; Cần luyện lại do app tích cũng đi theo', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    const box = page.locator('[data-sw-qrow="3"] [data-sw-sc-box]');
    const checks = box.locator('[data-sw-sc-check]');
    const n = await checks.count();
    const pressed = () => page.evaluate(() => {
      const b = document.querySelector('[data-sw-qrow="3"] [data-sw-sc-score][aria-pressed="true"]');
      return b ? Number(b.dataset.swScScore) : null;
    });
    const retry = () => box.locator('[data-sw-sc-retry]').isChecked();
    await checks.nth(0).check();
    const first = await pressed();
    assert.ok(first !== null && first >= 1);
    assert.equal(await retry(), true, 'điểm thấp thì app tích Cần luyện lại');
    for (let i = 1; i < n; i += 1) await checks.nth(i).check();
    const max = await box.locator('[data-sw-sc-score]').count() - 1;
    assert.equal(await pressed(), max, 'tích đủ thì mức gợi ý lên cao nhất');
    assert.equal(await retry(), false, 'mức cao thì bỏ tích Cần luyện lại do app tích');
    // tự chọn mức 1: không đi theo dấu tích nữa
    await box.locator('[data-sw-sc-score="1"]').click();
    await checks.nth(0).uncheck();
    await checks.nth(0).check();
    assert.equal(await pressed(), 1);
    // tự tích Cần luyện lại rồi chọn mức cao: giữ nguyên lựa chọn của người học
    await box.locator('[data-sw-sc-score="1"]').click(); // bỏ chọn tay: quay lại đi theo dấu tích
    assert.equal(await pressed(), max);
    await box.locator('[data-sw-sc-retry]').check();
    await box.locator('[data-sw-sc-score="2"]').click();
    assert.equal(await retry(), true, 'người học đã tự tích thì không bị bỏ');
  } finally { await ctx.close(); }
});

test('xem-lai-2: mức đã lưu từ lần tích đầu (1/3) vẫn đi theo khi mở lại và tích thêm', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    const box = page.locator('[data-sw-qrow="3"] [data-sw-sc-box]');
    const ids = await box.locator('[data-sw-sc-check]').evaluateAll((els) => els.map((e) => e.dataset.swScCheck));
    api.st.selfChecks[3] = { checks: [ids[0]], self_score: 1, note: '', needs_retry: true, updated_at: '2026-12-01T10:00:00' };
    await page.reload();
    await page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(page, 3);
    const checks = page.locator('[data-sw-qrow="3"] [data-sw-sc-check]');
    for (let i = 1; i < ids.length; i += 1) await checks.nth(i).check();
    const top = await page.evaluate(() => {
      const b = document.querySelector('[data-sw-qrow="3"] [data-sw-sc-score][aria-pressed="true"]');
      return b ? Number(b.dataset.swScScore) : null;
    });
    assert.equal(top, await page.locator('[data-sw-qrow="3"] [data-sw-sc-score]').count() - 1);
  } finally { await ctx.close(); }
});

test('xem-lai-4: đề video không tranh không chữ có nút Xem lại đề', { skip: skipMedia, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    const btn = page.locator('[data-sw-qrow="3"] [data-sw-vid-clip="prompt"]');
    assert.equal(await btn.count(), 1);
    assert.equal(await page.locator('[data-sw-qrow="5"] [data-sw-vid-clip="prompt"]').count(), 1);
    assert.equal(await page.locator('[data-sw-qrow="1"] [data-sw-vid-clip="prompt"]').count(), 0, 'câu có chữ không cần nút');
  } finally { await ctx.close(); }
});

test('phong-video-13, xem-lai-7: nhiều đoạn phát lần lượt; phát video thì dừng bản ghi và ngược lại', { skip: skipMedia, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    await page.evaluate(() => {
      const v = document.querySelector('[data-sw-rev-video]');
      window.__log = [];
      v.play = () => { window.__log.push('video.play'); return Promise.resolve(); };
      v.pause = () => { window.__log.push('video.pause'); };
      let t = 0;
      Object.defineProperty(v, 'currentTime', { get: () => t, set: (x) => { t = x; window.__log.push(`seek ${x}`); }, configurable: true });
      const a = document.querySelector('[data-sw-rev-audio]');
      a.pause = () => { window.__log.push('audio.pause'); };
      window.__setT = (x) => { t = x; v.dispatchEvent(new Event('timeupdate')); };
    });
    await openRow(page, 3);
    await page.locator('[data-sw-qrow="3"] [data-sw-vid-clip="prompt"]').click();
    let log = await page.evaluate(() => window.__log.slice());
    assert.ok(log.includes('seek 10') && log.includes('video.play'));
    assert.ok(log.includes('audio.pause'), 'phát video thì dừng bản ghi của mình');
    await page.evaluate(() => window.__setT(11.1));
    log = await page.evaluate(() => window.__log.slice());
    assert.ok(log.includes('seek 20'), 'hết đoạn một thì sang đoạn hai');
    assert.equal(log.filter((x) => x === 'video.pause').length, 0);
    await page.evaluate(() => window.__setT(21.1));
    log = await page.evaluate(() => window.__log.slice());
    assert.ok(log.includes('video.pause'), 'hết đoạn cuối thì dừng');
    // phát bản ghi thì dừng video
    await page.evaluate(() => { window.__log.length = 0; });
    await page.locator('[data-sw-qrow="3"] [data-sw-listen-q]').click();
    log = await page.evaluate(() => window.__log.slice());
    assert.ok(log.includes('video.pause'), 'phát bản ghi thì dừng video');
  } finally { await ctx.close(); }
});

test('xem-lai-6: video và ảnh của đề đã xoá thì nói rõ, không để khung phát chết hay ảnh hỏng', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ mediaGone: true });
  api.st.exam.data.items[1].image = 'q3.png';
  api.st.exam.kind = 'video';
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    await page.waitForSelector('[data-sw-qrow="3"] [data-sw-rev-media-gone]', { timeout: 8000 });
    await page.waitForFunction(() => !document.querySelector('[data-sw-qrow="3"] img.sw-rev-img') && document.querySelector('[data-sw-rev-video-card]').hidden, null, { timeout: 8000 });
    assert.equal(await page.locator('[data-sw-qrow="3"] img.sw-rev-img').count(), 0, 'không còn ảnh hỏng');
    assert.match(await page.locator('[data-sw-qrow="3"] [data-sw-rev-media-gone]').first().innerText(), /xoá khỏi thư viện/);
    assert.equal(await page.locator('[data-sw-rev-video-card]').isVisible(), false);
  } finally { await ctx.close(); }
});

test('giao-dien-14: hàng câu có mũi tên và đổi nền khi rê chuột', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api);
  try {
    const arrow = await page.evaluate(() => {
      const el = document.querySelector('[data-sw-qrow="1"] .sw-qrow__name');
      const cs = getComputedStyle(el, '::before');
      return { content: cs.content, bg: cs.backgroundImage, w: cs.width };
    });
    assert.notEqual(arrow.bg, 'none');
    assert.equal(arrow.w, '12px');
    const before = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sw-qrow="1"] > summary')).backgroundColor);
    await page.locator('[data-sw-qrow="1"] > summary').hover({ position: { x: 30, y: 10 } });
    const after2 = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sw-qrow="1"] > summary')).backgroundColor);
    assert.notEqual(before, after2);
  } finally { await ctx.close(); }
});

test('giao-dien-3: ảnh đề giữ tỉ lệ khung', { skip: skipMedia, timeout: 60000 }, async () => {
  const api = makeApi();
  await setup();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  api.st.exam.data.items[1].image = 'q3.png';
  await page.route('**/api/sw/**', api.handler);
  await page.goto(`${base}/#/sw/review/s1`);
  try {
    await page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(page, 3);
    await page.waitForFunction(() => { const i = document.querySelector('[data-sw-qrow="3"] img.sw-rev-img'); return i && i.complete && i.naturalWidth > 0; });
    const r = await page.evaluate(() => {
      const i = document.querySelector('[data-sw-qrow="3"] img.sw-rev-img');
      const b = i.getBoundingClientRect();
      return { ratio: b.width / b.height, natural: i.naturalWidth / i.naturalHeight };
    });
    assert.ok(Math.abs(r.ratio - r.natural) < 0.05, `tỉ lệ ${r.ratio} so với ${r.natural}`);
  } finally { await ctx.close(); }
});

test('xem-lai-15: không tìm thấy bài thì bỏ dòng đang tải; câu mô tả tự rà không thừa dấu cách; từ đang học khi chưa có lời chép', { skip, timeout: 60000 }, async () => {
  const missing = makeApi({ sessionMissing: true });
  const a = await openReviewRaw(missing);
  try {
    await a.page.waitForSelector('[data-sw-rev-summary] .sw-error-text');
    // Dòng phụ không còn "Đang tải…" cạnh lời báo lỗi; có nút Thử lại (giao-dien-5)
    assert.doesNotMatch(await a.page.locator('[data-sw-rev-sub]').innerText(), /Đang tải/);
    assert.equal(await a.page.locator('[data-sw-rev-summary] [data-sw-rev-reload]').count(), 1);
  } finally { await a.ctx.close(); }

  const api = makeApi({ noTranscript: true });
  const { page, ctx } = await openReview(api);
  try {
    await openRow(page, 3);
    const desc = (await page.locator('[data-sw-qrow="3"] .sw-selfcheck__head p').innerText()).trim();
    assert.ok(desc.endsWith('tiến bộ.'), desc);
    await page.evaluate(() => { TA.activeVocab.loadForSession = () => [{ word: 'budget', meaning: 'ngân sách' }, { word: 'invoice', meaning: 'hoá đơn' }]; });
    await page.locator('[data-sw-rev-reanalyze-all]').click();
    await page.waitForSelector('[data-sw-rev-targets] .sw-targets-review');
    const txt = await page.locator('[data-sw-rev-targets]').innerText();
    assert.match(txt, /Chưa có lời chép/);
    assert.doesNotMatch(txt, /0\/2/);
  } finally { await ctx.close(); }
});

async function openReviewRaw(api) {
  await setup();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/api/sw/**', api.handler);
  await page.goto(`${base}/#/sw/review/s1`);
  return { page, ctx };
}

test('xem-lai-1, xem-lai-5: bài Writing giữ phần gõ dở khi lưu câu khác; hai lỗi cùng từ được tô hai chỗ', { skip, timeout: 60000 }, async () => {
  await setup();
  const selfChecks = {};
  const session = {
    id: 'w1', exam_id: 'we1', exam_title: 'Đề viết', created_at: '2026-12-01T10:00:00', completed_at: '2026-12-01T10:30:00', summary: null,
    answers: [
      { q: 1, task: 'write_sentence', answer: 'He have a car and she have a dog.', evidence: { words: 9, sentences: 1, given_words: [] }, active_s: 30 },
      { q: 2, task: 'write_sentence', answer: 'I don\u2019t know\nwhat to do.', evidence: { words: 6, sentences: 1, given_words: [] }, active_s: 20 },
    ],
    grades: {
      1: { score: 2, confidence: 'medium', feedback_vi: { strengths: [], practice: [], issues: [{ quote: 'have', problem: 'lỗi một' }, { quote: 'have', problem: 'lỗi hai' }] } },
      2: { score: 2, confidence: 'medium', feedback_vi: { strengths: [], practice: [], issues: [{ quote: "don't know what", problem: 'lỗi ba' }] } },
    },
    exam: { items: [{ q: 1, task: 'write_sentence', words: ['car', 'dog'] }, { q: 2, task: 'write_sentence', words: ['know', 'do'] }] },
  };
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/api/sw/**', async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace('/api/sw', '');
    const j = (b) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/writing/sessions/w1') return j(session);
    if (p === '/writing/sessions/w1/self-checks') return j({ items: selfChecks });
    if (p.startsWith('/writing/sessions/w1/self-checks/') && req.method() === 'PUT') {
      const q = Number(p.split('/').pop());
      selfChecks[q] = { ...JSON.parse(req.postData() || '{}'), updated_at: '2026-12-02T09:00:00' };
      return j(selfChecks[q]);
    }
    return j({});
  });
  await page.goto(`${base}/#/sw/writing-review/w1`);
  try {
    await page.waitForSelector('[data-sw-qrow="2"]');
    await openRow(page, 1);
    await openRow(page, 2);
    assert.equal(await page.locator('[data-sw-qrow="1"] mark.sw-w-err').count(), 2);
    assert.equal(await page.locator('[data-sw-qrow="2"] mark.sw-w-err').count(), 1);
    await page.locator('[data-sw-qrow="1"] [data-sw-sc-note]').fill('đang gõ ở câu 1');
    await page.locator('[data-sw-qrow="2"] [data-sw-sc-check]').first().check();
    await page.locator('[data-sw-qrow="2"] [data-sw-sc-save]').click();
    await page.waitForFunction(() => document.querySelector('[data-sw-qrow="2"] [data-sw-sc-chip]'));
    assert.equal(await page.locator('[data-sw-qrow="1"] [data-sw-sc-note]').inputValue(), 'đang gõ ở câu 1');
    assert.equal(await page.evaluate(() => document.querySelector('[data-sw-qrow="1"]').open), true);
  } finally { await ctx.close(); }
});

test('giao-dien-1: sau khi tải lại trang, bấm Nghe thì thanh nghe dính đáy màn hình', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await openReview(api, { viewport: { width: 1366, height: 700 } });
  try {
    await page.reload();
    await page.waitForSelector('[data-sw-qrow="1"]');
    await page.waitForTimeout(600);
    await page.locator('[data-sw-qrow="1"] [data-sw-listen-q]').click();
    await page.waitForFunction(() => !document.querySelector('[data-sw-rev-audio-bar]').hidden);
    const box = await page.evaluate(() => {
      const b = document.querySelector('[data-sw-rev-audio-bar]').getBoundingClientRect();
      return { bottom: b.bottom, vh: window.innerHeight };
    });
    assert.ok(Math.abs(box.bottom - box.vh) <= 1, `đáy thanh ${box.bottom}, màn hình cao ${box.vh}`);
  } finally { await ctx.close(); }
});
