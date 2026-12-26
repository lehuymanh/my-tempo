/**
 * noi-trang: hai trang xem lại (Speaking, Writing) đo bằng Chromium thật với bộ máy giả (không có Chromium thì bỏ qua):
 *   - xem-lai-6: tranh, ảnh đề video và tài liệu câu 8-10 đọc từ chính bài làm (/sessions/{id}/media), không từ đề trong thư viện;
 *   - phong-speaking-1: bài ngắt giữa chừng có nút "Nộp phần đã nói (N câu)", hỏi trước rồi gọi finish-recorded;
 *   - xem-lai-8: chỉ lỗi phân tích thì "Phân tích lại" là nút chính và chỉ đưa lại các câu lỗi;
 *   - giao-dien-5: tải lỗi có nút Thử lại; bộ máy đang khởi động thì tự tải lại khi sẵn sàng (cả hai trang);
 *   - xem-lai-4: câu Mô tả tranh không có tranh thì khung tự rà không nói "theo tranh".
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
try { playwright = createRequire('/opt/node-tools/package.json')('playwright'); } catch { /* không có */ }
const skip = playwright && fs.existsSync(CHROME) ? false : 'không có Chromium hoặc Playwright';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const fakeEngine = { start() {}, stop: async () => {}, status: () => ({ state: 'ready', message: '' }), ready: () => true, probe: () => false, busy: async () => false, restart: async () => ({ state: 'ready' }), proxy: async () => {} };

let server = null; let browser = null; let base = ''; let tmp = '';
async function setup() {
  if (server) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'noi-trang-xl-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.NOI_TRANG_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
  await new Promise((r) => server.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  browser = await playwright.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}
after(async () => {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server && server.close) await server.close(); } catch { /* ignore */ }
  try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Bộ máy giả cho một bài Speaking. over: items, completed, analysis (q → status), exam, sw (trạng thái bộ máy), sessionFails (số lần lỗi đầu). */
function makeApi(over = {}) {
  const st = {
    calls: [], media: [], finished: false, analyzeQs: [], sessionFails: over.sessionFails || 0, swState: over.swState || 'ready',
    items: over.items || [
      { q: 1, task: 'read_aloud', has_audio: true, duration_s: 10, expected_resp_s: 45, flags: [], status: 'analyzed' },
      { q: 3, task: 'describe_picture', has_audio: true, duration_s: 20, expected_resp_s: 30, flags: [], status: 'analyzed' },
      { q: 6, task: 'respond_questions', has_audio: false, flags: [], status: 'pending' },
      { q: 7, task: 'respond_questions', has_audio: false, flags: [], status: 'pending' },
    ],
    exam: over.exam || { kind: 'pack', exam_id: 'e1', data: { items: [
      { q: 1, task: 'read_aloud', reference_text: 'Hello there.' },
      { q: 3, task: 'describe_picture', image: 'q3.png' },
      { q: 6, task: 'respond_questions', question_text: 'Why?' },
      { q: 7, task: 'respond_questions', question_text: 'How?' },
    ] } },
  };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const handler = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/sw', '');
    const m = req.method();
    st.calls.push(`${m} ${p}${url.search}`);
    if (p === '/sessions/s1/media') { st.media.push(url.searchParams.get('name')); return route.fulfill({ status: 200, contentType: 'image/png', body: PNG }); }
    if (p === '/sessions/s1/finish-recorded' && m === 'POST') {
      st.finished = true;
      st.items = st.items.filter((i) => i.has_audio);
      return json(route, { questions: st.items.map((i) => i.q), dropped: [6, 7] });
    }
    if (p === '/sessions/s1' && m === 'GET') {
      if (st.sessionFails > 0) { st.sessionFails -= 1; return json(route, { error: 'Bộ máy Nói & Viết đang khởi động, vui lòng chờ giây lát.' }, 503); }
      return json(route, { id: 's1', exam_id: 'e1', exam_title: 'Đề thử', created_at: '2026-12-01T10:00:00', completed_at: over.completed || st.finished ? '2026-12-01T10:30:00' : null, practice: st.finished, questions: st.finished ? st.items.map((i) => i.q) : undefined, items: st.items });
    }
    if (p === '/sessions/s1/exam') return json(route, st.exam);
    if (p === '/sessions/s1/analysis') return json(route, { items: st.items.map((i) => ({ q: i.q, status: (over.analysis && over.analysis[i.q]) || i.status, error: (over.analysis && over.analysis[i.q] === 'failed') ? 'transcribe failed' : undefined, summary: i.has_audio && !(over.analysis && over.analysis[i.q] === 'failed') ? { status: 'ok', transcript: 'hello', words: [], phone_level: over.phone || undefined } : null })), queue: { queued: [], running: null } });
    if (p === '/sessions/s1/analyze' && m === 'POST') { st.analyzeQs.push(url.searchParams.get('q')); return json(route, { queued: [] }); }
    if (p === '/sessions/s1/grades') return json(route, { grades: [], summary: null });
    if (p === '/sessions/s1/phone-feedback') return json(route, { correct: [] });
    if (p === '/sessions/s1/self-checks') return json(route, { items: {} });
    if (p === '/asr') return json(route, { ready: true });
    if (p === '/exam/video') return route.fulfill({ status: 404, body: '' });
    return json(route, {});
  };
  return { st, handler };
}

async function open(api, hash = '#/sw/review/s1') {
  await setup();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('**/api/sw/**', api.handler);
  // trạng thái bộ máy do máy chủ thật trả; giả lập bằng route riêng
  await page.route('**/api/sw-status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ state: api.st.swState, message: '' }) }));
  await page.goto(`${base}/${hash}`);
  return { page, ctx, errors };
}
const openRow = (page, q) => page.evaluate((n) => { document.querySelector(`[data-sw-qrow="${n}"]`).open = true; }, q);

test('xem-lai-6: tranh câu 3 của đề gói đọc từ /sessions/{id}/media, không từ đề trong thư viện', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true });
  const { page, ctx, errors } = await open(api);
  try {
    await page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(page, 3);
    await page.waitForFunction(() => { const i = document.querySelector('[data-sw-qrow="3"] img.sw-rev-img'); return i && i.complete && i.naturalWidth > 0; });
    assert.deepEqual(api.st.media, ['q3.png']);
    assert.equal(api.st.calls.filter((c) => c.includes('/exam/media') || c.includes('/exam/frame')).length, 0, 'không còn gọi ảnh của đề trong thư viện');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('xem-lai-6: ảnh đề video và tài liệu câu 8-10 cũng đọc từ bài làm', { skip, timeout: 60000 }, async () => {
  const items = [
    { q: 3, task: 'describe_picture', has_audio: true, duration_s: 20, expected_resp_s: 30, flags: [], status: 'analyzed' },
    { q: 8, task: 'respond_info', has_audio: true, duration_s: 10, expected_resp_s: 15, flags: [], status: 'analyzed' },
  ];
  const video = makeApi({ completed: true, items, exam: { kind: 'video', exam_id: 'e1', data: { items: [{ q: 3, task: 'describe_picture', image: 'de_assets/q3-ab12.png', play: [[1, 2]] }, { q: 8, task: 'respond_info', question_text: 'When?' }] } } });
  const a = await open(video);
  try {
    await a.page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(a.page, 3);
    await a.page.waitForFunction(() => { const i = document.querySelector('[data-sw-qrow="3"] img.sw-rev-img'); return i && i.complete && i.naturalWidth > 0; });
    assert.deepEqual(video.st.media, ['de_assets/q3-ab12.png']);
  } finally { await a.ctx.close(); }
  const pack = makeApi({ completed: true, items, exam: { kind: 'pack', exam_id: 'e1', data: { items: [{ q: 3, task: 'describe_picture', image: 'q3.png' }, { q: 8, task: 'respond_info', question_text: 'When?', document_image: 'doc.png' }] } } });
  const b = await open(pack);
  try {
    await b.page.waitForSelector('[data-sw-qrow="8"]');
    await openRow(b.page, 8);
    await b.page.locator('[data-sw-qrow="8"] details > summary').first().click();
    await b.page.waitForFunction(() => { const i = document.querySelector('[data-sw-qrow="8"] img.sw-rev-img'); return i && i.complete && i.naturalWidth > 0; });
    assert.ok(pack.st.media.includes('doc.png'));
  } finally { await b.ctx.close(); }
});

test('xem-lai-6: khi ảnh không còn thì lời báo đúng với tình trạng mới (bài cũ, đề đã xoá)', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true });
  const { page, ctx } = await open(api);
  try {
    await page.route('**/api/sw/sessions/s1/media**', (route) => route.fulfill({ status: 404, body: '' }));
    await page.reload();
    await page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(page, 3);
    const note = page.locator('[data-sw-qrow="3"] [data-sw-rev-media-gone]').first();
    await note.waitFor({ timeout: 8000 });
    const txt = await note.innerText();
    assert.match(txt, /bài này làm từ bản cũ/i);
    assert.match(txt, /xoá khỏi thư viện/);
  } finally { await ctx.close(); }
});

test('phong-speaking-1: bài ngắt giữa chừng có nút "Nộp phần đã nói (2 câu)"; hỏi trước, đồng ý thì gọi finish-recorded', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx, errors } = await open(api);
  try {
    const btn = page.locator('[data-sw-rev-finish-btn]');
    await btn.waitFor();
    assert.equal((await btn.innerText()).trim(), 'Nộp phần đã nói (2 câu)');
    await btn.click();
    const dlg = page.locator('dialog[open]');
    await dlg.waitFor();
    const txt = await dlg.innerText();
    assert.match(txt, /Câu 6, 7 chưa ghi sẽ bị bỏ khỏi bài này/);
    assert.match(txt, /Nộp những câu đã nói để chấm\?/);
    // Huỷ: không gọi gì
    await page.click('dialog button[value=cancel]');
    await page.waitForTimeout(150);
    assert.equal(api.st.calls.filter((c) => c.includes('finish-recorded')).length, 0);
    await btn.click();
    await page.click('dialog button[value=ok]');
    await page.waitForFunction(() => !document.querySelector('[data-sw-rev-finish-btn]'));
    assert.equal(api.st.calls.filter((c) => c.startsWith('POST /sessions/s1/finish-recorded')).length, 1);
    assert.match(await page.locator('[data-sw-rev-summary]').innerText(), /Bài luyện: câu 1, 3/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('phong-speaking-1: không có nút khi bài đã nộp, khi chưa ghi câu nào, hay khi đã ghi đủ', { skip, timeout: 60000 }, async () => {
  for (const over of [
    { completed: true },
    { items: [{ q: 1, task: 'read_aloud', has_audio: false, flags: [], status: 'pending' }] },
    { items: [{ q: 1, task: 'read_aloud', has_audio: true, duration_s: 5, expected_resp_s: 45, flags: [], status: 'analyzed' }] },
  ]) {
    const api = makeApi(over);
    const { page, ctx } = await open(api);
    try {
      await page.waitForSelector('[data-sw-rev-summary] .chip');
      assert.equal(await page.locator('[data-sw-rev-finish-btn]').count(), 0, JSON.stringify(Object.keys(over)));
    } finally { await ctx.close(); }
  }
});

test('phong-speaking-1: bộ máy từ chối thì hiện nguyên lời báo tiếng Việt và nút còn bấm lại được', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await open(api);
  try {
    await page.route('**/api/sw/sessions/s1/finish-recorded', (route) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ detail: 'Bài này đã nộp rồi.' }) }));
    await page.locator('[data-sw-rev-finish-btn]').click();
    await page.click('dialog button[value=ok]');
    await page.waitForSelector('.toast, [data-toast], [role=status]');
    await page.waitForFunction(() => /đã nộp rồi/i.test(document.body.innerText));
    assert.equal(await page.locator('[data-sw-rev-finish-btn]').isEnabled(), true);
  } finally { await ctx.close(); }
});

test('xem-lai-8: chỉ còn lỗi phân tích thì "Phân tích lại" là nút chính, chỉ đưa lại các câu lỗi', { skip, timeout: 60000 }, async () => {
  const api = makeApi({
    completed: true,
    items: [
      { q: 1, task: 'read_aloud', has_audio: true, duration_s: 10, expected_resp_s: 45, flags: [], status: 'failed' },
      { q: 3, task: 'describe_picture', has_audio: true, duration_s: 20, expected_resp_s: 30, flags: [], status: 'analyzed' },
      { q: 5, task: 'respond_questions', has_audio: true, duration_s: 5, expected_resp_s: 15, flags: [], status: 'failed' },
    ],
    analysis: { 1: 'failed', 5: 'failed' },
    exam: { kind: 'pack', exam_id: 'e1', data: { items: [{ q: 1, task: 'read_aloud', reference_text: 'x' }, { q: 3, task: 'describe_picture' }, { q: 5, task: 'respond_questions', question_text: 'y' }] } },
  });
  const { page, ctx } = await open(api);
  try {
    const re = page.locator('[data-sw-rev-reanalyze-all]');
    await page.waitForFunction(() => { const b = document.querySelector('[data-sw-rev-reanalyze-all]'); return b && !b.hidden && b.classList.contains('btn--primary'); });
    assert.equal(await page.locator('[data-sw-retry-weak]').isVisible(), false, 'không gọi các câu này là câu chưa tốt');
    assert.equal((await re.innerText()).trim(), 'Phân tích lại');
    await re.click();
    await page.waitForFunction(() => /đã đưa câu 1, 5/i.test(document.body.innerText));
    assert.deepEqual(api.st.analyzeQs, ['1', '5']);
  } finally { await ctx.close(); }
});

test('xem-lai-8: không có câu lỗi thì "Phân tích lại" vẫn là nút phụ, đưa lại toàn bộ như cũ', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true, items: [{ q: 1, task: 'read_aloud', has_audio: true, duration_s: 10, expected_resp_s: 45, flags: [], status: 'analyzed' }] });
  const { page, ctx } = await open(api);
  try {
    const re = page.locator('[data-sw-rev-reanalyze-all]');
    await page.waitForFunction(() => { const b = document.querySelector('[data-sw-rev-reanalyze-all]'); return b && !b.hidden; });
    assert.equal(await re.evaluate((b) => b.classList.contains('btn--primary')), false);
    await re.click();
    await page.waitForFunction(() => /toàn bộ câu/i.test(document.body.innerText));
    assert.deepEqual(api.st.analyzeQs, [null]);
  } finally { await ctx.close(); }
});

test('giao-dien-5: tải lỗi có nút Thử lại, dòng phụ không còn "Đang tải"; bấm Thử lại thì tải lại', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true, sessionFails: 1 });
  api.st.swState = 'ready';
  const { page, ctx } = await open(api);
  try {
    const retry = page.locator('[data-sw-rev-summary] [data-sw-rev-reload]');
    await retry.waitFor();
    assert.doesNotMatch(await page.locator('[data-sw-rev-sub]').innerText(), /Đang tải/);
    await retry.click();
    await page.waitForSelector('[data-sw-qrow="1"]');
    assert.equal(await page.locator('[data-sw-rev-reload]').count(), 0);
  } finally { await ctx.close(); }
});

test('giao-dien-5: bộ máy đang khởi động thì trang nói rõ và tự tải lại khi sẵn sàng (Speaking)', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true, sessionFails: 1, swState: 'starting' });
  const { page, ctx } = await open(api);
  try {
    await page.waitForFunction(() => /đang khởi động/i.test(document.querySelector('[data-sw-rev-summary]').innerText));
    assert.match(await page.locator('[data-sw-rev-sub]').innerText(), /Chờ bộ máy/);
    api.st.swState = 'ready';
    await page.waitForSelector('[data-sw-qrow="1"]', { timeout: 15000 });
  } finally { await ctx.close(); }
});

test('giao-dien-5: trang xem lại Writing cũng có nút Thử lại và tự tải lại khi bộ máy sẵn sàng', { skip, timeout: 60000 }, async () => {
  await setup();
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  const page = await ctx.newPage();
  let fails = 1; let sw = 'starting';
  await page.route('**/api/sw-status', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ state: sw, message: '' }) }));
  await page.route('**/api/sw/**', (route) => {
    const p = new URL(route.request().url()).pathname.replace('/api/sw', '');
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(b) });
    if (p === '/writing/sessions/w1') {
      if (fails > 0) { fails -= 1; return json({ error: 'Bộ máy Nói & Viết đang khởi động, vui lòng chờ giây lát.' }, 503); }
      return json({ id: 'w1', exam_id: 'we1', exam_title: 'Đề viết', created_at: '2026-12-01T10:00:00', completed_at: '2026-12-01T10:30:00', answers: [{ q: 1, task: 'write_sentence', answer: 'A man is walking.', evidence: { words: 4 } }], exam: { items: [{ q: 1, task: 'write_sentence' }] }, grades: {} });
    }
    return json({ items: {} });
  });
  try {
    await page.goto(`${base}/#/sw/writing-review/w1`);
    await page.waitForFunction(() => /đang khởi động/i.test(document.querySelector('[data-sw-wr-rev-summary]').innerText));
    assert.equal(await page.locator('[data-sw-wr-rev-summary] [data-sw-rev-reload]').count(), 1);
    assert.doesNotMatch(await page.locator('[data-sw-wr-rev-sub]').innerText(), /Đang tải/);
    sw = 'ready';
    await page.waitForSelector('[data-sw-qrow="1"]', { timeout: 15000 });
  } finally { await ctx.close(); }
});

test('xem-lai-4: câu Mô tả tranh không có tranh thì khung tự rà nói "theo đề", có tranh thì "theo tranh"', { skip, timeout: 60000 }, async () => {
  const withPic = makeApi({ completed: true });
  const a = await open(withPic);
  try {
    await a.page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(a.page, 3);
    assert.match(await a.page.locator('[data-sw-qrow="3"] .sw-sc-list').innerText(), /theo tranh/);
  } finally { await a.ctx.close(); }
  const noPic = makeApi({ completed: true, exam: { kind: 'video', exam_id: 'e1', data: { items: [{ q: 1, task: 'read_aloud', reference_text: 'x' }, { q: 3, task: 'describe_picture', play: [[1, 2]] }] } } });
  const b = await open(noPic);
  try {
    await b.page.waitForSelector('[data-sw-qrow="3"]');
    await openRow(b.page, 3);
    const txt = await b.page.locator('[data-sw-qrow="3"] .sw-sc-list').innerText();
    assert.doesNotMatch(txt, /theo tranh/);
    assert.match(txt, /theo đề/);
  } finally { await b.ctx.close(); }
});

test('giao-dien-18: lý do chưa xét phát âm theo từng âm nói bằng chữ thường ngày, không có "model âm vị"', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ completed: true, phone: { status: 'unavailable', reason: 'không có model âm vị' } });
  const { page, ctx } = await open(api);
  try {
    await page.waitForSelector('[data-sw-qrow="1"]');
    await openRow(page, 1);
    const txt = await page.locator('[data-sw-qrow="1"]').innerText();
    assert.match(txt, /Chưa xét phát âm theo từng âm/);
    assert.doesNotMatch(txt, /model âm vị/);
    assert.match(txt, /mô hình/);
  } finally { await ctx.close(); }
});

test('sua-tiep-3: bài dừng giữa chừng, chưa có điểm: nút nói "Làm nốt N câu chưa ghi", không gọi câu chưa ghi là "chưa tốt"', { skip, timeout: 60000 }, async () => {
  const api = makeApi();
  const { page, ctx } = await open(api);
  try {
    await page.waitForFunction(() => { const b = document.querySelector('[data-sw-retry-weak]'); return b && !b.hidden; });
    const text = (await page.locator('[data-sw-retry-weak]').innerText()).trim();
    assert.match(text, /^Làm nốt 2 câu chưa ghi$/);
    assert.match(await page.locator('[data-sw-retry-weak]').getAttribute('href'), /q=6(%2C|,)7/);
  } finally { await ctx.close(); }
});
