/**
 * Thư viện đề và danh sách nối tiếp, đợt 3 (nhãn thu-vien-trang), đo bằng trình duyệt thật (Chromium + Playwright),
 * bộ máy giả trả dữ liệu theo từng kịch bản:
 *   - thu-vien-4: làm mới khi có đề đang tách không đóng menu Khác, khối gập, tiêu điểm.
 *   - thu-vien-8, 9, 18: thùng rác thật của bộ máy, một dòng "Đã xoá N đề, giữ 7 ngày", nút Khôi phục trên thông báo xoá.
 *   - thu-vien-7, 16: xuất gói đề nói thiếu gì, hỏi trước khi thay gói cũ, báo tên đề mới.
 *   - thu-vien-12, 20: thả hai video / thả khi đang tải có lời báo; tải YouTube xong ở trang khác có thông báo.
 *   - thu-vien-15, 19, giao-dien-14, 15: hỏi trước khi thay danh sách; từ khoá giữ khi quay lại; mũi tên "Xem 11 câu";
 *     nút nổi không đè nút Bắt đầu; nút Luyện nối tiếp đổi vẻ khi bật; tiêu điểm ở lại đề vừa chuyển.
 * Đặt THU_VIEN_ROOT để chạy trên một bản mã khác (kiểm chứng test đỏ trên mã cũ). Không có Chromium thì bỏ qua.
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

let server = null;
let browser = null;
let base = '';
let tmp = '';
async function setup() {
  if (server) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'thu-vien-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.THU_VIEN_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
  await new Promise((r) => server.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  browser = await playwright.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}
after(async () => {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server && server.close) await server.close(); } catch { /* ignore */ }
  try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
});

const pack = (id, title, extra = {}) => ({ id: `pack:${id}`, kind: 'pack', title, ready: true, problems: [], video: null, builtin: false, renamable: true, ...extra });
const video = (id, title, extra = {}) => ({ id: `video:${id}/${id}.mp4`, kind: 'video', title, ready: true, problems: [], video: `${id}.mp4`, builtin: false, renamable: true, counts: { review: 1 }, split: null, ...extra });

/** Bộ máy giả: dữ liệu trong bộ nhớ, ghi lại mọi lời gọi để test kiểm. */
function makeApi(over = {}) {
  const st = {
    exams: () => [pack('a', 'Đề A'), pack('b', 'Đề B'), video('v1', 'Video V1')],
    trash: [],            // null = bộ máy bản cũ (404)
    calls: [],
    examGets: 0,
    posts: [],
    restoreRes: null,
    exportRes: null,
    exportErr: null,
    jobPolls: 0,
    jobDoneAt: 3,
    uploadGate: null,
    uploads: 0,
    ...over,
  };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const handler = async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/sw', '');
    const m = req.method();
    st.calls.push(`${m} ${p}`);
    const body = () => { try { return JSON.parse(req.postData() || '{}'); } catch { return {}; } };
    if (p === '/exams' && m === 'GET') { st.examGets += 1; return json(route, st.exams()); }
    if (p === '/exams/trash') return st.trash === null ? json(route, { detail: 'Not Found' }, 404) : json(route, { items: st.trash });
    if (p === '/exam' && m === 'DELETE') {
      const id = url.searchParams.get('id');
      const token = `tok-${id}`;
      const gone = st.exams().find((e) => e.id === id);
      const before = st.exams;
      st.exams = () => before().filter((e) => e.id !== id);
      if (Array.isArray(st.trash)) st.trash = [{ token, title: gone ? gone.title : id, exam_id: id, kind: gone ? gone.kind : 'pack', deleted_at: new Date().toISOString(), days_left: 7 }, ...st.trash];
      return json(route, { ok: true, token });
    }
    if (p === '/exam/restore') {
      const b = body();
      st.posts.push({ p, b });
      if (Array.isArray(st.trash)) st.trash = st.trash.filter((x) => x.token !== b.token);
      return json(route, st.restoreRes || { exam_id: 'pack:r', title: 'Đã khôi phục' });
    }
    if (p === '/exam/export') {
      st.posts.push({ p, id: url.searchParams.get('id') });
      if (st.exportErr) return json(route, st.exportErr, 422);
      return json(route, st.exportRes || { pack_id: 'pack:v1-pack', warnings: [] });
    }
    if (p === '/videos/capabilities') return json(route, { max_upload_mb: 500, youtube: { available: true } });
    if (p === '/videos/import-youtube') return json(route, { job_id: 'j1' });
    if (p === '/videos/jobs/j1') {
      st.jobPolls += 1;
      if (st.jobPolls < st.jobDoneAt) return json(route, { state: 'downloading', progress: 0.3 });
      return json(route, { state: 'done', exam_id: 'video:yt/yt.mp4', title: 'Đề YouTube', auto_marks: { status: 'saved' } });
    }
    if (p === '/videos/upload') {
      st.uploads += 1;
      if (st.uploadGate) await st.uploadGate;
      return json(route, { exam_id: 'video:up/up.mp4', title: 'Video tải lên', auto_marks: { status: 'saved' } });
    }
    if (p === '/exam/board') return json(route, { has_marks: true, cells: [], counts: {}, split: null });
    if (p === '/asr') return json(route, { ready: true });
    return json(route, {});
  };
  return { st, handler };
}

async function open(api, { viewport = { width: 1100, height: 900 }, hash = '#/sw', init = null, wait = '[data-exam-id]' } = {}) {
  await setup();
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  if (init) await page.addInitScript(init);
  await page.route('**/api/sw/**', api.handler);
  await page.goto(`${base}/${hash}`);
  await page.waitForSelector(wait);
  return { page, ctx, errors };
}
const toastWith = (page, text) => page.locator('.toast', { hasText: text });

test('thu-vien-4: làm mới mỗi 3 giây khi có đề đang tách không đóng menu Khác, khối gập và không mất tiêu điểm', { skip, timeout: 60000 }, async () => {
  let n = 0;
  const api = makeApi({ exams: () => { n += 1; return [video('v1', 'Video V1', { split: { state: 'running', done: n, total: 9 } }), pack('b', 'Đề B'), video('v2', 'Video V2', { ready: false, counts: null, problems: ['chưa đánh dấu chỗ bắt đầu câu'] })]; } });
  const { page, ctx, errors } = await open(api);
  try {
    const gets0 = api.st.examGets;
    // 1. Menu của một thẻ KHÔNG đổi
    await page.click('[data-exam-id="pack:b"] [data-menu-toggle]');
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-sw-rename')), true, 'tiêu điểm vào mục đầu của menu');
    await page.waitForTimeout(3600);
    assert.ok(api.st.examGets >= gets0 + 1, 'trang đã làm mới');
    assert.equal(await page.locator('[data-exam-id="pack:b"] .menu').isVisible(), true, 'menu vẫn mở');
    assert.equal(await page.getAttribute('[data-exam-id="pack:b"] [data-menu-toggle]', 'aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-sw-rename')), true, 'tiêu điểm vẫn ở mục menu');
    // 2. Khối Nhờ trợ lý AI đánh dấu đang mở không gập lại
    await page.click('[data-exam-id="video:v2/v2.mp4"] details[data-sw-mark-help] summary');
    await page.waitForTimeout(3300);
    assert.equal(await page.evaluate(() => document.querySelector('[data-exam-id="video:v2/v2.mp4"] details[data-sw-mark-help]').open), true, 'khối gập vẫn mở');
    // 3. Menu của chính thẻ đang đổi (số câu đã tách tăng mỗi lần)
    await page.click('[data-exam-id="video:v1/v1.mp4"] [data-menu-toggle]');
    const chipBefore = await page.textContent('[data-exam-id="video:v1/v1.mp4"] .chip');
    await page.waitForTimeout(3300);
    const chipAfter = await page.textContent('[data-exam-id="video:v1/v1.mp4"] .chip');
    assert.notEqual(chipBefore, chipAfter, 'thẻ đang tách có cập nhật tiến độ');
    assert.equal(await page.locator('[data-exam-id="video:v1/v1.mp4"] .menu').isVisible(), true, 'menu của thẻ đang đổi vẫn mở');
    assert.equal(await page.getAttribute('[data-exam-id="video:v1/v1.mp4"] [data-menu-toggle]', 'aria-expanded'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.hasAttribute('data-menu-toggle')), true, 'tiêu điểm ở lại nút Khác (mục đầu của menu đang khoá)');
    assert.equal(await page.evaluate(() => !!document.activeElement.closest('[data-exam-id="video:v1/v1.mp4"]')), true);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-8: thùng rác thật của bộ máy hiện thành một dòng, mở ra có Khôi phục; mở trình duyệt mới vẫn thấy', { skip, timeout: 60000 }, async () => {
  const trash = [
    { token: 't1', title: 'Đề cũ 1', exam_id: 'pack:x1', kind: 'pack', deleted_at: new Date().toISOString(), days_left: 6 },
    { token: 't2', title: 'Đề cũ 2', exam_id: 'writing:x2', kind: 'writing', deleted_at: new Date(Date.now() - 3600e3).toISOString(), days_left: 0 },
  ];
  const api = makeApi({ trash });
  const { page, ctx, errors } = await open(api);
  try {
    const box = page.locator('[data-sw-trash-banner]');
    await page.waitForFunction(() => document.querySelector('[data-sw-trash-banner] summary'));
    assert.match(await box.locator('summary').innerText(), /Đã xoá 2 đề, giữ 7 ngày/);
    assert.equal(await box.locator('details').evaluate((d) => d.open), false, 'gập sẵn: chỉ một dòng nhỏ');
    assert.equal(await box.locator('.btn').first().isVisible(), false);
    await box.locator('summary').click();
    assert.equal(await box.locator('[data-sw-restore]').count(), 2);
    assert.match(await box.innerText(), /còn 6 ngày/);
    assert.match(await box.innerText(), /còn dưới 1 ngày/);
    // làm mới trang không đóng danh sách đang mở
    await page.click('[data-sw-refresh]');
    await page.waitForTimeout(400);
    assert.equal(await box.locator('details').evaluate((d) => d.open), true);
    await box.locator('[data-sw-restore="t1"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-sw-trash-banner] [data-sw-restore]').length === 1);
    assert.deepEqual(api.st.posts.map((x) => x.b.token), ['t1']);
    assert.ok(await toastWith(page, 'Đã khôi phục đề').count() > 0);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-8: bộ máy bản cũ (404 ở /exams/trash) thì giữ cách nhớ mã khôi phục trên máy như trước', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ trash: null });
  const { page, ctx } = await open(api, { init: () => { if (!localStorage.getItem('nhip.sw.examTrash')) localStorage.setItem('nhip.sw.examTrash', JSON.stringify([{ id: 'pack:z', title: 'Đề nhớ trên máy', token: 'loc1', at: Date.now() }])); } });
  try {
    await page.waitForFunction(() => document.querySelector('[data-sw-trash-banner] summary'));
    assert.match(await page.locator('[data-sw-trash-banner] summary').innerText(), /Đã xoá 1 đề, giữ 7 ngày/);
  } finally { await ctx.close(); }
});

test('thu-vien-18, 9: xoá đề có nút Khôi phục ngay trên thông báo; khôi phục sang tên khác thì nói rõ', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ restoreRes: { exam_id: 'pack:a-2', title: 'Đề A (2)', renamed: true } });
  const { page, ctx, errors } = await open(api);
  try {
    await page.click('[data-exam-id="pack:a"] [data-menu-toggle]');
    await page.click('[data-exam-id="pack:a"] [data-sw-delete]');
    await page.click('dialog button[value=ok]');
    const toast = toastWith(page, 'Đã xoá đề "Đề A"');
    await toast.waitFor();
    const btn = toast.locator('[data-toast-action]');
    assert.equal(await btn.innerText(), 'Khôi phục');
    await btn.click();
    await page.waitForFunction(() => document.querySelectorAll('.toast').length > 0 && [...document.querySelectorAll('.toast')].some((t) => /dùng tên mới/.test(t.textContent)));
    assert.deepEqual(api.st.posts.map((x) => x.b.token), ['tok-pack:a']);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-7, 16: xuất gói đề thiếu nội dung nói từng câu; xuất lại hỏi trước khi thay; thành công báo tên đề mới', { skip, timeout: 60000 }, async () => {
  const api = makeApi({
    exams: () => [video('v1', 'Video V1'), pack('v1-pack', 'Video V1 (gói đề từ video)')],
    exportErr: { detail: { message: 'Chưa đủ nội dung để xuất gói đề', errors: ['xuất gói đề: câu 3: chưa chụp ảnh tranh', 'xuất gói đề: câu 8: chưa chụp ảnh tài liệu'] } },
  });
  const { page, ctx, errors } = await open(api);
  try {
    const openExport = async () => { await page.click('[data-exam-id="video:v1/v1.mp4"] [data-menu-toggle]'); await page.click('[data-exam-id="video:v1/v1.mp4"] [data-sw-export]'); };
    // đã có gói cũ: hỏi trước; bấm Giữ thì không gửi
    await openExport();
    await page.waitForSelector('dialog[open]');
    assert.match(await page.locator('dialog .dialog__title').innerText(), /Thay gói đề đã có/);
    await page.click('dialog button[value=cancel]');
    await page.waitForTimeout(200);
    assert.equal(api.st.posts.filter((x) => x.p === '/exam/export').length, 0);
    // đồng ý, nhưng thiếu nội dung: lời báo nói từng câu và có lối sang trang đánh dấu
    await openExport();
    await page.click('dialog button[value=ok]');
    const bad = toastWith(page, 'Câu 3: chưa chụp ảnh tranh');
    await bad.waitFor();
    assert.match(await bad.innerText(), /Câu 8: chưa chụp ảnh tài liệu/);
    assert.equal(await bad.locator('[data-toast-action]').innerText(), 'Mở trang đánh dấu');
    // thành công: báo tên đề mới và nơi tìm
    api.st.exportErr = null;
    await openExport();
    await page.click('dialog button[value=ok]');
    const ok = toastWith(page, 'vào thư viện');
    await ok.waitFor();
    assert.match(await ok.innerText(), /"Video V1 \(gói đề từ video\)"/);
    assert.match(await ok.innerText(), /Gói đề/);
    assert.doesNotMatch(await ok.innerText(), /pack:/, 'không hiện mã kỹ thuật');
    // sua-tiep-3: xuất xong thì nút Xuất gói đề dùng lại được (mở lại menu vẫn xuất lại và hỏi thay gói)
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-exam-id="video:v1/v1.mp4"] [data-sw-export]').isDisabled(), false, 'nút Xuất gói đề không bị khoá mãi');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-12: thả hai video một lúc, hoặc thả khi đang tải, có lời báo thay vì lặng lẽ bỏ tệp', { skip, timeout: 60000 }, async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const api = makeApi({ uploadGate: gate });
  const { page, ctx, errors } = await open(api);
  try {
    const drop = (names, sel) => page.evaluate(({ names, sel }) => {
      const dt = new DataTransfer();
      for (const n of names) dt.items.add(new File(['x'], n, { type: 'video/mp4' }));
      document.querySelector(sel).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, { names, sel });
    await drop(['a.mp4', 'b.mp4'], '[data-sw-video-import]');
    const t1 = toastWith(page, 'Mỗi lần chỉ tải một video');
    await t1.waitFor();
    assert.match(await t1.innerText(), /"a\.mp4"/);
    assert.match(await t1.innerText(), /1 tệp còn lại/);
    await drop(['c.mp4'], '[data-sw-library]'); // thả ra ngoài thẻ, khi đang tải
    const t2 = toastWith(page, 'Đang tải video "a.mp4" lên');
    await t2.waitFor();
    assert.equal(api.st.uploads, 1, 'chỉ một video được gửi');
    release();
    assert.deepEqual(errors, []);
  } finally { release(); await ctx.close(); }
});

test('thu-vien-20: tải YouTube xong khi đang ở trang khác thì có thông báo kèm nút Làm bài; xong thì thôi theo dõi', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ jobDoneAt: 3 });
  const { page, ctx, errors } = await open(api);
  try {
    await page.evaluate(() => { document.querySelector('[data-sw-add]').open = true; });
    await page.fill('[data-sw-yt-url]', 'https://www.youtube.com/watch?v=I7kpZFU5hEM');
    await page.click('[data-sw-yt-submit]');
    await page.waitForFunction(() => sessionStorage.getItem('nhip.sw.ytJob'));
    await page.evaluate(() => { location.hash = '#/'; });
    const toast = toastWith(page, 'Đã thêm đề "Đề YouTube"');
    await toast.waitFor({ timeout: 15000 });
    assert.equal(await toast.locator('[data-toast-action]').innerText(), 'Làm bài');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('nhip.sw.ytJob')), null, 'xong thì xoá dấu lượt tải');
    const polls = api.st.jobPolls;
    await page.waitForTimeout(2500);
    assert.equal(api.st.jobPolls, polls, 'đã thôi theo dõi sau khi xong');
    assert.equal(await toastWith(page, 'Đã thêm đề').count(), 1, 'chỉ một thông báo');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-20: ở lại trang thư viện thì không báo thêm bằng thông báo (thẻ đã hiện kết quả)', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ jobDoneAt: 2 });
  const { page, ctx } = await open(api);
  try {
    await page.evaluate(() => { document.querySelector('[data-sw-add]').open = true; });
    await page.fill('[data-sw-yt-url]', 'https://www.youtube.com/watch?v=I7kpZFU5hEM');
    await page.click('[data-sw-yt-submit]');
    await page.waitForFunction(() => /Đã thêm "Đề YouTube"/.test(document.querySelector('[data-sw-video-status]').textContent), null, { timeout: 15000 });
    assert.equal(await toastWith(page, 'Đã thêm đề').count(), 0);
  } finally { await ctx.close(); }
});

test('thu-vien-15: bắt đầu danh sách mới khi còn danh sách làm dở thì hỏi trước; Giữ lại thì danh sách cũ còn nguyên', { skip, timeout: 60000 }, async () => {
  const old = { v: 1, items: [{ id: 'pack:a', kind: 'pack', title: 'Đề A' }, { id: 'pack:b', kind: 'pack', title: 'Đề B' }, { id: 'pack:c', kind: 'pack', title: 'Đề C' }], active: '', results: { 'pack:a': { status: 'done', sessionId: 's1' } } };
  const api = makeApi({ exams: () => [pack('a', 'Đề A'), pack('b', 'Đề B'), pack('c', 'Đề C')] });
  const { page, ctx, errors } = await open(api, { init: `if (!sessionStorage.getItem('nhip.sw.queue.v1')) sessionStorage.setItem('nhip.sw.queue.v1', ${JSON.stringify(JSON.stringify(old))});` });
  try {
    await page.click('[data-sw-pick-toggle]');
    await page.check('[data-sw-pick="pack:b"]');
    await page.check('[data-sw-pick="pack:c"]');
    await page.click('[data-sw-pick-start]');
    await page.waitForSelector('dialog[open]');
    assert.match(await page.locator('dialog').innerText(), /còn 2 đề chưa nộp/);
    await page.click('dialog button[value=cancel]');
    await page.waitForTimeout(200);
    assert.equal(await page.evaluate(() => location.hash), '#/sw', 'ở lại thư viện');
    assert.equal(JSON.parse(await page.evaluate(() => sessionStorage.getItem('nhip.sw.queue.v1'))).items.length, 3, 'danh sách cũ còn nguyên');
    await page.click('[data-sw-pick-start]');
    await page.click('dialog button[value=ok]');
    await page.waitForFunction(() => location.hash === '#/sw/practice');
    assert.deepEqual(JSON.parse(await page.evaluate(() => sessionStorage.getItem('nhip.sw.queue.v1'))).items.map((i) => i.id), ['pack:b', 'pack:c']);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-19: từ khoá tìm bỏ qua dấu # và còn nguyên khi mở trang khác rồi quay lại', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ exams: () => [pack('m1', 'TOEIC SPEAKING MOCK TEST #1', { id: 'pack:toeic-speaking-mock-test-1-pack' }), pack('b', 'Đề B')] });
  const { page, ctx } = await open(api);
  try {
    await page.fill('[data-sw-search]', 'mock test 1');
    assert.equal(await page.locator('[data-exam-id]').count(), 1);
    await page.click('[data-sw-kind="pack"]');
    await page.evaluate(() => { location.hash = '#/'; });
    await page.waitForTimeout(300);
    await page.goBack();
    await page.waitForSelector('[data-sw-search]');
    await page.waitForSelector('[data-exam-id]');
    assert.equal(await page.inputValue('[data-sw-search]'), 'mock test 1');
    assert.equal(await page.locator('[data-exam-id]').count(), 1);
    assert.equal(await page.getAttribute('[data-sw-kind="pack"]', 'aria-pressed'), 'true');
  } finally { await ctx.close(); }
});

test('giao-dien-14: "Xem 11 câu" có mũi tên mở/đóng và đổi nền khi rê chuột', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ exams: () => [video('v1', 'Video V1')] });
  const { page, ctx } = await open(api);
  try {
    const sum = page.locator('[data-exam-id="video:v1/v1.mp4"] .sw-board-details summary');
    const arrow = () => sum.evaluate((el) => { const cs = getComputedStyle(el, '::before'); return { content: cs.content, w: cs.width, t: cs.transform, bg: cs.backgroundImage }; });
    const closed = await arrow();
    assert.notEqual(closed.content, 'none', 'có mũi tên');
    assert.match(closed.bg, /url\(/);
    const bg0 = await sum.evaluate((el) => getComputedStyle(el).backgroundColor);
    await sum.hover();
    const bg1 = await sum.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.notEqual(bg0, bg1, 'rê chuột đổi nền');
    await sum.click();
    const opened = await arrow();
    assert.notEqual(opened.t, closed.t, 'mở ra thì mũi tên đổi hướng');
    const box = await sum.boundingBox();
    assert.ok(box.height >= 24, 'vùng bấm đủ cao');
  } finally { await ctx.close(); }
});

test('giao-dien-15: nút Luyện nối tiếp đổi vẻ khi bật; dòng Làm bài / Luyện câu ẩn; nút tra từ nổi không đè nút Bắt đầu ở 854 px', { skip, timeout: 60000 }, async () => {
  const api = makeApi({ exams: () => [pack('a', 'Đề A'), pack('b', 'Đề B'), pack('c', 'Đề C')] });
  for (const width of [854, 430]) {
    const { page, ctx } = await open(api, { viewport: { width, height: 800 } });
    try {
      const tog = page.locator('[data-sw-pick-toggle]');
      const look = () => tog.evaluate((el) => { const c = getComputedStyle(el); return `${c.backgroundColor}|${c.borderColor}|${c.color}`; });
      const off = await look();
      assert.equal(await page.locator('[data-sw-lib-hint]').isVisible(), true);
      await tog.click();
      await page.check('[data-sw-pick="pack:a"]');
      await page.check('[data-sw-pick="pack:b"]');
      assert.notEqual(await look(), off, `nút bật khác nút tắt (${width})`);
      assert.equal(await page.locator('[data-sw-lib-hint]').isVisible(), false, 'dòng Làm bài… Luyện câu… ẩn khi hai nút đó ẩn');
      await page.waitForSelector('.mw-fab');
      const start = await page.locator('[data-sw-pick-start]').boundingBox();
      const fab = await page.locator('.mw-fab').boundingBox();
      const overlap = Math.min(start.x + start.width, fab.x + fab.width) > Math.max(start.x, fab.x) && Math.min(start.y + start.height, fab.y + fab.height) > Math.max(start.y, fab.y);
      assert.equal(overlap, false, `nút nổi không đè nút Bắt đầu ở ${width} px (nút ${JSON.stringify(start)}, nổi ${JSON.stringify(fab)})`);
    } finally { await ctx.close(); }
  }
});

test('giao-dien-15: đổi thứ tự bằng phím, tiêu điểm ở lại đề vừa chuyển, không nhảy sang nút Bắt đầu', { skip, timeout: 60000 }, async () => {
  const q = { v: 1, items: [{ id: 'pack:a', kind: 'pack', title: 'Đề A' }, { id: 'pack:b', kind: 'pack', title: 'Đề B' }, { id: 'pack:c', kind: 'pack', title: 'Đề C' }], active: '', results: {} };
  const api = makeApi({ exams: () => [pack('a', 'Đề A'), pack('b', 'Đề B'), pack('c', 'Đề C')] });
  const { page, ctx, errors } = await open(api, { hash: '#/sw/practice', wait: '[data-sw-queue-item]', init: `if (!sessionStorage.getItem('nhip.sw.queue.v1')) sessionStorage.setItem('nhip.sw.queue.v1', ${JSON.stringify(JSON.stringify(q))});` });
  try {
    await page.waitForSelector('[data-sw-queue-item]');
    await page.focus('[data-sw-queue-down="pack:a"]');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    const order = await page.$$eval('[data-sw-queue-item]', (els) => els.map((e) => e.dataset.swQueueItem));
    assert.deepEqual(order, ['pack:b', 'pack:c', 'pack:a']);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-sw-queue-up')), 'pack:a', 'tiêu điểm ở nút Đưa lên của đề vừa chuyển');
    await page.keyboard.press('Enter'); // Enter tiếp theo đưa đề lên, không mở phòng luyện
    assert.equal(await page.evaluate(() => location.hash), '#/sw/practice');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('thu-vien-6, 5: thẻ đề đang chờ tách ghi Đang chờ tách đề; tách hỏng thì nói vì sao và cách làm lại', { skip, timeout: 60000 }, async () => {
  const api = makeApi({
    exams: () => [
      video('q1', 'Video chờ', { split: { state: 'queued', done: 0, total: 0 } }),
      video('f1', 'Video hỏng', { split: { state: 'failed', error: 'Chưa có mô hình nghe và không có mạng' } }),
      { id: 'writing:w1', kind: 'writing', title: 'Writing thiếu', ready: false, builtin: false, renamable: true, problems: ['items/3 (câu 4): chưa có tranh, cần đúng hai từ cho sẵn', 'items/4 (câu 5): a', 'items/5 (câu 6): b', 'items/6 (câu 7): c'] },
    ],
  });
  const { page, ctx } = await open(api);
  try {
    assert.match(await page.locator('[data-exam-id="video:q1/q1.mp4"]').innerText(), /Đang chờ tách đề/);
    await page.click('[data-exam-id="video:q1/q1.mp4"] [data-menu-toggle]');
    assert.equal(await page.locator('[data-exam-id="video:q1/q1.mp4"] [data-sw-split]').isDisabled(), true);
    const failed = await page.locator('[data-exam-id="video:f1/f1.mp4"] [data-sw-autosplit-note]').innerText();
    assert.match(failed, /Chưa có mô hình nghe/);
    assert.match(failed, /Khác, rồi Tách đề/);
    const w = await page.locator('[data-exam-id="writing:w1"] .sw-exam-card__problems').innerText();
    assert.match(w, /^Câu 4: chưa có tranh/);
    assert.doesNotMatch(w, /items\//);
    assert.match(w, /Còn 1 chỗ nữa/);
  } finally { await ctx.close(); }
});
