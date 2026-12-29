/**
 * Đợt kiểm thử sâu 29/12/2026 (docs/thu-nghiem/2026-12-29-qa/): phần cần trình duyệt thật.
 * Mở thẳng index.html; không có Chromium (NHIP_TEST_CHROMIUM) thì tự bỏ qua. Phần không cần trình duyệt ở kiem-thu-sau.test.mjs.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, open } from './khung-chung-trinh-duyet.mjs';

let b = null;
before(async () => { b = await open(); });
after(async () => { if (b) await b.close(); });

const MAY_BAN = { width: 1366, height: 768 };
const DIEN_THOAI = { width: 375, height: 812 };

/** Mở ứng dụng với sổ trống rồi thêm `n` thẻ đến hạn, `moi` thẻ mới. */
async function moSo(size, { n = 3, moi = 0, linhVat = false } = {}) {
  const ctx = await b.browser.newContext({ viewport: size, hasTouch: size.width < 600 });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.loi = [];
  p.on('pageerror', (e) => p.loi.push(String(e)));
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate(({ n, moi, linhVat }) => {
    TA.store.update((s) => {
      s.vocab = [];
      s.settings.extraCard = 'none';
      s.settings.dailyNewLimit = 15;
      s.settings.notices = [];
      s.settings.linhVat = { ...(s.settings.linhVat || {}), bat: linhVat };
      const base = { pos: 'n', example: '', collocations: '', note: '', tags: [], date: '2026-01-01', sessionId: null, source: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
      for (let i = 0; i < n; i++) s.vocab.push({ ...base, id: `cu${i}`, word: `old${i}`, meaning: `nghĩa cũ ${i}`, srs: { due: `2000-01-0${i + 1}`, interval: 5, ease: 2.5, reps: 2, lapses: 0, last: '2026-01-01', seen: 3, introduced: '2026-01-01', stability: 10, difficulty: 3 } });
      for (let i = 0; i < moi; i++) TA.vocab.add(s, { word: `new${i}`, meaning: `nghĩa mới ${i}`, date: '2026-01-02' });
    });
  }, { n, moi, linhVat });
  return p;
}
async function vaoOn(p) {
  await p.evaluate(() => { location.hash = '#/review'; });
  await p.click('[data-action="start"]');
  await p.waitForSelector('[data-action="flip"]');
}
const lat = async (p) => { await p.keyboard.press('Space'); await p.waitForSelector('[data-grade]'); };
const tieuDiem = (p) => p.evaluate(() => { const a = document.activeElement; return a === document.body ? 'body' : a.dataset.action || a.className || a.tagName; });
const so = (p) => p.evaluate(() => { const s = TA.store.get(); return JSON.parse(JSON.stringify({ v: s.vocab.map((c) => [c.id, c.srs, c.cards || null]), l: s.reviewLog, d: s.daily })); });
const xong = async (p) => { assert.deepEqual(p.loi, []); await p.context().close(); };
const khongMay = (t) => { if (!b) { t.skip('không có Chromium'); return true; } return false; };

test('B-05: chấm bằng bàn phím xong, tiêu điểm nằm ở nút "Hiện đáp án" của thẻ sau, không rơi về <body>', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN);
  await vaoOn(p);
  for (let i = 0; i < 2; i++) {
    await lat(p);
    await p.keyboard.press('2');
    await p.waitForSelector('[data-action="flip"]');
    assert.equal(await tieuDiem(p), 'flip', `sau khi chấm thẻ ${i + 1}`);
  }
  await xong(p);
});

test('B-12: chấm nhầm thì bấm Hoàn tác (hoặc phím Z) về lại mặt sau của thẻ đó, sổ như chưa chấm', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 2 });
  await vaoOn(p);
  assert.equal(await p.$('[data-action="undo"]'), null, 'chưa chấm gì thì chưa có nút Hoàn tác');
  await lat(p);
  const truoc = await so(p);
  await p.keyboard.press('2');
  await p.waitForSelector('[data-action="flip"]');
  await p.click('[data-action="undo"]');
  await p.waitForSelector('[data-grade]');
  assert.match(await p.textContent('.flash'), /old0/);
  assert.deepEqual(await so(p), truoc);
  // Quên rồi hoàn tác: thẻ học lại chèn thêm cũng biến mất
  await p.keyboard.press('1');
  await p.waitForSelector('[data-action="flip"]');
  assert.match(await p.textContent('.review-counts'), /Học lại/);
  await p.keyboard.press('z');
  await p.waitForSelector('[data-grade]');
  assert.doesNotMatch(await p.textContent('.review-counts'), /Học lại/);
  assert.deepEqual(await so(p), truoc);
  // Thẻ cuối: màn "Xong lượt ôn" vẫn hoàn tác được, số liệu của lượt đúng
  await p.keyboard.press('2'); await p.waitForSelector('[data-action="flip"]');
  await lat(p); await p.keyboard.press('2');
  await p.waitForSelector('[data-action="finish"]');
  await p.click('[data-action="undo"]');
  await p.waitForSelector('[data-grade]');
  assert.match(await p.textContent('.flash'), /old1/);
  await p.keyboard.press('2');
  await p.waitForSelector('[data-action="finish"]');
  assert.match(await p.textContent('.stat-row'), /Thẻ đã ôn\s*2/);
  assert.equal((await so(p)).l.length, 2);
  await xong(p);
});

test('B-06: thẻ vừa bấm Quên ghi "Vừa quên · đang học lại", không ghi khả năng nhớ 100%', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 1 });
  await vaoOn(p);
  await lat(p);
  assert.match(await p.textContent('.flash__meta'), /Khả năng nhớ bây giờ: \d+%/);
  await p.keyboard.press('1');
  await p.waitForSelector('[data-action="flip"]');
  await lat(p);
  const meta = await p.textContent('.flash__meta');
  assert.match(meta, /Vừa quên · đang học lại/);
  assert.doesNotMatch(meta, /100%/);
  await xong(p);
});

test('B-08: còn thẻ mới chờ vì giới hạn ngày thì nói rõ, và cho học thêm ngay ở màn xong', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0, moi: 20 });
  await p.evaluate(() => { TA.store.update((s) => { s.settings.dailyNewLimit = 2; }); location.hash = '#/review'; });
  await p.waitForSelector('[data-action="start"]');
  assert.match(await p.textContent('.review-start'), /2 thẻ mới \(còn 18 thẻ chờ, mỗi ngày 2 thẻ\)/);
  await p.click('[data-action="start"]');
  for (let i = 0; i < 2; i++) { await p.waitForSelector('[data-action="flip"]'); await lat(p); await p.keyboard.press('2'); }
  await p.waitForSelector('[data-action="more-new"]');
  assert.match(await p.textContent('.review-shell'), /Còn 18 thẻ mới đang chờ/);
  assert.match(await p.textContent('[data-action="more-new"]'), /Học thêm 5 thẻ mới/);
  await p.click('[data-action="more-new"]');
  await p.waitForSelector('[data-action="flip"]');
  assert.match(await p.textContent('.review-counts'), /Còn 5/);
  await xong(p);
});

test('B-07: nhiều thông báo liên tiếp thì chỉ giữ 3 cái mới nhất; thông báo có nút Hoàn tác được giữ lâu hơn', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => {
    TA.ui.toast('Đã xoá từ', { action: { label: 'Hoàn tác', run() {} } });
    for (let i = 1; i <= 12; i++) TA.ui.toast(`Đã thêm từ ${i}`);
  });
  await p.waitForTimeout(400);
  const chu = await p.$$eval('.toast:not(.is-leaving) > span', (l) => l.map((x) => x.textContent));
  assert.deepEqual(chu, ['Đã xoá từ', 'Đã thêm từ 11', 'Đã thêm từ 12']);
  await xong(p);
});

test('B-02: màn điện thoại, đang ôn thẻ: linh vật và nút tra nhanh không đè lên nút chấm', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(DIEN_THOAI, { linhVat: true });
  // Mặt sau dài hơn màn hình: thanh chấm dính ở đáy, đúng chỗ linh vật và nút nổi hay đậu
  await p.evaluate(() => TA.store.update((s) => { for (const c of s.vocab) Object.assign(c, { example: 'The old9 responsibilities of the department include training new staff. '.repeat(4), note: 'Ghi chú dài về cách dùng của từ này trong đề. '.repeat(12) }); }));
  await p.waitForTimeout(600);
  await vaoOn(p);
  await lat(p);
  await p.waitForTimeout(900);
  const de = await p.evaluate(() => {
    const khung = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width }; };
    const cham = [...document.querySelectorAll('[data-grade]')].map(khung);
    const noi = [...document.querySelectorAll('.mw-fab, .linh-vat')].filter((e) => !e.hidden && e.getClientRects().length).map((e) => ({ ten: e.className, ...khung(e) }));
    return noi.filter((n) => n.w && cham.some((g) => n.x < g.r && n.r > g.x && n.y < g.b && n.b > g.y)).map((n) => n.ten);
  });
  assert.deepEqual(de, []);
  await xong(p);
});

// ---------- Thao tác bỏ, xoá: hỏi trước ----------
test('Chép chính tả: "Bỏ mốc đã sửa" hỏi trước và nói rõ bao nhiêu câu; Huỷ thì mốc còn nguyên', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  const id = await p.evaluate(() => {
    let r = null;
    TA.store.update((s) => {
      r = TA.dictations.add(s, { title: 'Bài thử', media: { kind: 'audio', path: 'tai-lieu/x/a.mp3' }, segments: [{ i: 1, start: 0, end: 2, text: 'One two.' }, { i: 2, start: 2, end: 4, text: 'Three four.' }, { i: 3, start: 4, end: 6, text: 'Five six.' }] });
      TA.dictations.setOverride(s, r.id, 1, { start: 0.2, end: 1.8 });
      TA.dictations.setOverride(s, r.id, 3, { start: 4.1 });
    });
    return r.id;
  });
  await p.evaluate((x) => { location.hash = `#/dictation/${x}`; }, id);
  await p.waitForSelector('[data-action="mark"]', { state: 'attached' });
  await p.evaluate(() => { const m = document.querySelector('[data-action="mark"]'); m.disabled = false; m.click(); });
  await p.waitForSelector('[data-action="mark-reset"]');
  const moc = () => p.evaluate((x) => Object.keys(TA.dictations.get(TA.store.get(), x).overrides).length, id);
  await p.click('[data-action="mark-reset"]');
  await p.waitForSelector('dialog[open]', { timeout: 3000 });
  assert.match(await p.textContent('dialog[open]'), /2 câu/);
  await p.click('dialog[open] button[value=cancel]');
  assert.equal(await moc(), 2);
  await p.click('[data-action="mark-reset"]');
  await p.click('dialog[open] button[value=ok]');
  await p.waitForSelector('[data-action="mark-reset"]', { state: 'detached' });
  assert.equal(await moc(), 0);
  await xong(p);
});

// ---------- Nhập CSV từ Excel ----------
test('B-01: chọn tệp CSV chữ mã Windows-1258: ô xem trước đúng tiếng Việt và nói đã đổi mã chữ', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => TA.forms.bulkVocab({ tab: 'csv' }));
  await p.setInputFiles('[data-csv-file]', { name: 'tu.csv', mimeType: 'text/csv', buffer: Buffer.from([...Buffer.from('coffee;qu', 'latin1'), 0xE1, 0x6E, 0x20, 0x63, 0xE0, 0x20, 0x70, 0x68, 0xEA, 0x0D, 0x0A]) });
  await p.waitForFunction(() => document.querySelector('[name=csvText]').value);
  assert.match(await p.inputValue('[name=csvText]'), /quán cà phê/);
  assert.match(await p.textContent('[data-csv-file-name]'), /không phải UTF-8.*xem lại dấu tiếng Việt/);
  await xong(p);
});

// ---------- "+ Thẻ" trên câu đề còn chỗ trống ----------
test('B-04: tạo thẻ từ câu đề còn ___ thì ô Ví dụ để trống kèm lý do', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => {
    const d = document.createElement('p');
    d.id = 'thu'; d.setAttribute('data-sel-ctx', ''); d.textContent = 'The quarterly report must be submitted ___ Friday at 5 p.m.';
    document.querySelector('#app-main .page').prepend(d);
    const r = document.createRange(); r.setStart(d.firstChild, 4); r.setEnd(d.firstChild, 13);
    getSelection().removeAllRanges(); getSelection().addRange(r);
  });
  await p.waitForSelector('.sel-card-btn:not([hidden])');
  await p.evaluate(() => document.querySelector('.sel-card-btn').click());
  await p.waitForSelector('#vocab-form');
  assert.equal(await p.inputValue('#vocab-form [name=word]'), 'quarterly');
  assert.equal(await p.inputValue('#vocab-form [name=example]'), '');
  assert.ok(await p.isVisible('[data-example-note]'));
  assert.match(await p.textContent('[data-example-note]'), /còn chỗ trống/);
  await xong(p);
});

// ---------- Ghi chép: không mất chữ khi tải lại ----------
test('A-07: đang viết ghi chép mà tải lại trang thì lấy lại được chữ; lưu hoặc bỏ thì hết nhắc', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  p.on('dialog', (d) => d.accept());
  await p.evaluate(() => { location.hash = '#/notes?new=note'; });
  await p.waitForSelector('#note-body');
  await p.fill('#note-title', 'Bài tối nay');
  await p.fill('#note-body', 'chữ viết dở chưa lưu');
  await p.waitForTimeout(700);
  await p.reload();
  await p.waitForSelector('[data-note-draft]');
  assert.equal(await p.inputValue('#note-body'), '', 'chưa tự điền: có thể đang viết ở cửa sổ khác');
  await p.click('[data-note-draft-take]');
  assert.equal(await p.inputValue('#note-body'), 'chữ viết dở chưa lưu');
  assert.equal(await p.inputValue('#note-title'), 'Bài tối nay');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(() => /id=/.test(location.hash));
  await p.evaluate(() => { location.hash = '#/notes?new=note'; });
  await p.waitForSelector('#note-body');
  assert.equal(await p.$('[data-note-draft]'), null, 'đã lưu thì không còn bản dở');
  // Sửa ghi chép đã có rồi chọn "Rời trang": người học đã quyết bỏ, không nhắc lại
  await p.fill('#note-body', 'câu bỏ đi');
  await p.waitForTimeout(700);
  await p.evaluate(() => { location.hash = '#/vocab'; });
  await p.click('dialog[open] button[value=ok]');
  await p.waitForSelector('[data-page="vocab"]');
  await p.evaluate(() => { location.hash = '#/notes?new=note'; });
  await p.waitForSelector('#note-body');
  assert.equal(await p.$('[data-note-draft]'), null);
  await xong(p);
});
test('Xoá dữ liệu học thì chữ ghi chép viết dở giữ riêng ở trình duyệt cũng mất theo', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  const con = await p.evaluate(async () => {
    localStorage.setItem('nhip-toeic:note-draft:moi-note', JSON.stringify({ at: 1, body: 'riêng tư' }));
    localStorage.setItem('nhip-toeic:theme', 'dark');
    await TA.store.reset();
    return [localStorage.getItem('nhip-toeic:note-draft:moi-note'), localStorage.getItem('nhip-toeic:theme')];
  });
  assert.deepEqual(con, [null, 'dark']);
  await xong(p);
});
