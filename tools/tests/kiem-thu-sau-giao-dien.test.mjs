/** Đợt kiểm thử 29/12/2026 (docs/thu-nghiem/2026-12-29-qa/), phần cần Chromium (NHIP_TEST_CHROMIUM). */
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

test('B-10: tải lại trang giữa lượt ôn thì màn bắt đầu nói còn lượt dở và nút là "Ôn tiếp"', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN);
  await vaoOn(p);
  await lat(p);
  await p.keyboard.press('3');
  await p.waitForSelector('[data-action="flip"]');
  await p.evaluate(() => TA.store.saveNow());
  await p.reload();
  await p.waitForSelector('[data-action="start"]');
  assert.match(await p.textContent('[data-action="start"]'), /Ôn tiếp/);
  assert.match(await p.textContent('#app-main'), /Lượt ôn trước dừng giữa chừng/);
  await p.click('[data-action="start"]');
  await p.waitForSelector('[data-action="flip"]');
  await p.click('[data-action="exit"]');
  await p.evaluate(() => { location.hash = '#/'; });
  await p.waitForFunction(() => !document.querySelector('.review-start'));
  await p.evaluate(() => { location.hash = '#/review'; });
  assert.match(await p.textContent('[data-action="start"]'), /Bắt đầu ôn/, 'tự thoát thì không còn là lượt dở');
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
  // Chỉ có 2 từ mới, không đủ 3 thẻ xen giữa: lượt này chỉ làm quen, hỏi ở lượt sau
  for (let i = 0; i < 2; i++) { await p.waitForSelector('[data-action="intro-ok"]'); await p.keyboard.press('Enter'); }
  await p.waitForSelector('[data-action="continue"]');
  assert.match(await p.textContent('.review-shell'), /2 từ vừa làm quen sẽ được hỏi ở lượt sau/);
  await p.click('[data-action="continue"]');
  await p.click('[data-action="start"]');
  for (let i = 0; i < 2; i++) { await p.waitForSelector('[data-action="flip"]'); await lat(p); await p.keyboard.press('2'); }
  await p.waitForSelector('[data-action="more-new"]');
  assert.match(await p.textContent('.review-shell'), /Còn 18 thẻ mới đang chờ/);
  assert.match(await p.textContent('[data-action="more-new"]'), /Học thêm 5 thẻ mới/);
  await p.click('[data-action="more-new"]');
  await p.waitForSelector('[data-action="intro-ok"]');
  assert.match(await p.textContent('.review-counts'), /Còn 10/, '5 màn làm quen và 5 lượt hỏi');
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
  assert.match(await p.textContent('.sel-card-btn'), /Tra/);
  await p.evaluate(() => document.querySelector('.sel-card-btn').click());
  await p.waitForSelector('.lk [data-lk-edit]');
  await p.waitForFunction(() => !/Đang tra/.test(document.querySelector('.lk').textContent));
  assert.match(await p.textContent('.lk'), /còn chỗ trống \(___\)/);
  assert.equal(await p.$('.lk__ex'), null, 'câu còn ___ không thành ví dụ trần');
  await p.click('[data-lk-edit]');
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

// ---------- Hộp hỏi: nói rõ mất gì, mặc định là không xoá ----------
const hop = async (p) => { await p.waitForSelector('dialog[open]'); return { chu: (await p.textContent('dialog[open]')).replace(/\s+/g, ' '), nut: await p.evaluate(() => document.activeElement.value) }; };
test('F-01, F-11: hộp xoá nêu tên và số lượng sẽ mất; Enter ngay lúc hộp mở không xoá', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 2 });
  const id = await p.evaluate(() => {
    let ex = null, note = null;
    TA.store.update((s) => {
      TA.srs.answer(s, 'cu0', 3); TA.srs.answer(s, 'cu0', 1);
      ex = TA.exercises.add(s, { title: 'Part 5 tuần 3', kind: 'homework', scope: '5', date: '2026-12-29' });
      ex.questions = [{ id: 'q1', no: 1, prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 'A' }];
      ex.attempts = [{ at: '2026-12-29T01:00:00Z', correct: 0, total: 1, answers: { q1: { value: 'B', correct: false } } }];
      ex.mistakes = [TA.exercises.newMistake({ question: 'x' })];
      note = TA.notes.add(s, { title: 'Giới từ', body: 'một hai ba bốn', kind: 'note' });
    });
    TA.forms.vocab({ card: TA.store.get().vocab.find((c) => c.id === 'cu0') });
    return { ex: ex.id, note: note.id };
  });
  await p.click('.panel [data-delete]');
  let h = await hop(p);
  assert.match(h.chu, /Xoá “old0”\?.*đã ôn 4 lượt/);   // 2 lượt cũ + 2 lượt vừa ôn
  assert.equal(h.nut, 'cancel');
  await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(() => TA.store.get().vocab.length), 2);
  await p.click('.panel [data-close]');
  await p.evaluate((x) => TA.forms.exercise({ ex: TA.exercises.get(TA.store.get(), x) }), id.ex);
  await p.click('.panel [data-delete]');
  h = await hop(p);
  assert.match(h.chu, /Xoá “Part 5 tuần 3”\?.*1 lần làm và 1 lỗi sai/);
  await p.keyboard.press('Escape');
  await p.click('.panel [data-close]');
  await p.evaluate((x) => { location.hash = `#/notes?id=${x}`; }, id.note);
  await p.click('[data-note-delete]');
  h = await hop(p);
  assert.match(h.chu, /Xoá “Giới từ”\?.*4 từ/);
  await p.keyboard.press('Escape');
  await p.evaluate(() => { TA.seed.load(); location.hash = '#/settings'; });
  await p.click('[data-action="remove-sample"]');
  h = await hop(p);
  assert.match(h.chu, /\d+ buổi học, \d+ từ/);
  assert.equal(h.nut, 'cancel', 'Enter theo quán tính không được xoá dữ liệu mẫu');
  await xong(p);
});
test('F-08: huỷ hộp xoá mở từ menu ⋯ thì tiêu điểm về nút ⋯, không rơi về đầu trang', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => { TA.store.update((s) => { TA.sampleExam.add(s); }); location.hash = '#/de-sach?tab=de'; });
  const nut = await p.waitForSelector('.exam-card [data-menu-toggle][aria-label], .exam-card [data-menu-toggle]');
  const menu = await p.evaluate(() => document.querySelector('[data-de-delete]').closest('.menu').id);
  await p.click(`[aria-controls="${menu}"]`);
  await p.click('[data-de-delete]');
  assert.match((await hop(p)).chu, /15 câu/);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await p.evaluate(() => document.activeElement.getAttribute('aria-controls')), menu);
  assert.ok(nut);
  await xong(p);
});
// ---------- Việc dở dang ----------
test('G-05: Hôm nay nhắc đề đang thi dở và bài tập đang làm dở, bấm vào về đúng chỗ', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => {
    TA.store.update((s) => {
      const de = TA.sampleExam.add(s);
      TA.exam.begin ? 0 : 0;
      de.examRun = { mode: 'luyen', startedAt: Date.now() - 60000, answers: {}, idx: 0 };
      const ex = TA.exercises.add(s, { title: 'Part 5 tuần 3', kind: 'homework', scope: '5', date: '2026-12-29' });
      ex.questions = [1, 2, 3].map((i) => ({ id: `q${i}`, no: i, prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 'A' }));
      ex.quizRun = { v: 1, order: ['q1', 'q2', 'q3'], idx: 1, answers: { q1: { value: 'A', correct: true } }, startedAt: Date.now(), savedAt: new Date().toISOString() };
    });
    location.hash = '#/vocab'; location.hash = '#/';
  });
  await p.waitForSelector('[data-exam-shortcut]');
  assert.match(await p.textContent('[data-exam-shortcut]'), /Đề đang thi dở/);
  const quiz = (await p.textContent('[data-quiz-shortcut]')).replace(/\s+/g, ' ');
  assert.match(quiz, /Bài đang làm dở: Part 5 tuần 3.*đã làm 1\/3 câu/);
  await xong(p);
});
test('G-06: chép chính tả đang gõ dở rồi rời trang: quay lại đúng câu thì chữ còn nguyên; kiểm tra xong thì thôi giữ', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  const id = await p.evaluate(() => {
    let r = null;
    TA.speech.env = () => ({ localVoice: true });
    TA.store.update((s) => { r = TA.dictations.add(s, { title: 'Bài đọc', media: { kind: 'tts' }, segments: [{ i: 1, text: 'One two three.' }, { i: 2, text: 'Four five.' }] }); });
    return r.id;
  });
  const vaoBai = async () => {
    await p.evaluate((x) => { location.hash = `#/dictation/${x}`; }, id);
    await p.waitForSelector('[data-start]');
    await p.evaluate(() => { const b = document.querySelector('[data-start] button[type=submit]'); b.disabled = false; b.click(); });
    await p.waitForSelector('[data-typed]');
  };
  await vaoBai();
  await p.fill('[data-typed]', 'one two');
  await p.evaluate(() => { location.hash = '#/vocab'; });
  await p.waitForFunction(() => /vocab/.test(location.hash));
  const hoi = await p.$('dialog[open] button[value=ok]');
  if (hoi) await hoi.click();
  await p.waitForSelector('[data-page="vocab"]');
  await p.evaluate((x) => { location.hash = `#/dictation/${x}`; }, id);
  assert.equal(await p.inputValue('[data-typed]'), 'one two', 'đổi trang rồi quay lại');
  await p.reload();
  await p.waitForSelector('#app-main .page');
  await p.evaluate(() => { TA.speech.env = () => ({ localVoice: true }); location.hash = '#/vocab'; });
  await p.waitForSelector('[data-page="vocab"]');
  await vaoBai();
  assert.equal(await p.inputValue('[data-typed]'), 'one two', 'tải lại trang');
  await p.keyboard.press('Control+Enter');
  await p.evaluate(() => { const c = document.querySelector('[data-action="check"]'); if (c) c.click(); });
  assert.equal(await p.evaluate(() => Object.keys(sessionStorage).filter((k) => /dict-typed/.test(k)).length), 0);
  await xong(p);
});
test('G-06: đang dán danh sách từ mà bấm Back hoặc tải lại thì được hỏi trước', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => { location.hash = '#/vocab'; });
  await p.waitForSelector('[data-page="vocab"]');
  await p.evaluate(() => TA.forms.bulkVocab({}));
  await p.fill('[name=bulk]', 'agenda - chương trình');
  assert.equal(await p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), false, 'tải lại: trình duyệt hỏi');
  await p.goBack();
  assert.match((await hop(p)).chu, /chưa được thêm vào sổ/);
  await p.click('dialog[open] button[value=cancel]');
  assert.equal(await p.inputValue('[name=bulk]'), 'agenda - chương trình');
  assert.match(await p.evaluate(() => location.hash), /vocab/);
  await p.goBack();
  await hop(p);
  await p.click('dialog[open] button[value=ok]');
  await p.waitForSelector('[data-page="dashboard"], [data-page="home"]');
  assert.equal(await p.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true, 'đóng rồi thì thôi hỏi');
  await xong(p);
});

test('F-10: xoá nhầm nhánh hay bước ở "Nhánh nhanh" trong Vẽ sơ đồ thì nút Hoàn tác trên sơ đồ trả lại, kể cả flowchart', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  const mo = (code) => p.evaluate((c) => { TA.mermaidStudio.open({ mode: 'edit', code: c, onCommit() {} }); }, code);
  const ma = async () => { await p.click('[data-mm-left-mode="code"]'); const x = await p.inputValue('.mm-studio-dialog textarea'); await p.click('[data-mm-left-mode="quick"]'); return x; };
  for (const [code, nut, chu] of [
    ['mindmap\n  root((Gốc))\n    Nhánh A\n      Ý một\n    Nhánh B', 'mm-del-branch', /Nhánh A[\s\S]*Ý một/],
    ['flowchart TD\n  A["Bước đầu"] --> B["Bước sau"]', 'fc-del-node', /Bước đầu/],
  ]) {
    await mo(code);
    assert.match(await ma(), chu);
    await p.click(`[data-mm-qact="${nut}"]`);
    assert.doesNotMatch(await ma(), chu);
    await p.click('[data-mm-act="undo"]');
    assert.match(await ma(), chu);
  }
  await xong(p);
});

test('F-10: chép chính tả, "Dùng lại mốc gốc của câu" có Hoàn tác trả lại mốc đã chỉnh', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  const id = await p.evaluate(() => {
    let r = null;
    TA.store.update((s) => { r = TA.dictations.add(s, { title: 'Bài thử', media: { kind: 'audio', path: 'tai-lieu/x/a.mp3' }, segments: [{ i: 1, start: 1, end: 3, text: 'One two.' }, { i: 2, start: 3, end: 5, text: 'Three four.' }] }); });
    return r.id;
  });
  const moc = () => p.evaluate((x) => { const o = TA.dictations.get(TA.store.get(), x).overrides[1]; return o ? o.start : null; }, id);
  await p.evaluate((x) => { location.hash = `#/dictation/${x}`; }, id);
  await p.waitForSelector('[data-start]');
  await p.evaluate(() => { const x = document.querySelector('[data-start] button[type=submit]'); x.disabled = false; x.click(); });
  const goc = await moc();
  await p.click('.dict-nudge summary');
  await p.click('[data-nudge="start:0.2"]');
  await p.click('[data-nudge="start:0.2"]');
  const chinh = await moc();
  assert.notEqual(chinh, goc);
  await p.click('[data-nudge-reset]');
  assert.equal(await moc(), goc);
  await p.click('.toast [data-toast-action]');
  assert.equal(await moc(), chinh);
  await xong(p);
});

test('B-09: máy chưa có sách tranh thì lời báo là lời thường, không lộ đường dẫn thư mục hay từ "catalog"', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => { location.hash = '#/visual-dict'; });
  await p.waitForSelector('[data-page="visual-dict"], .vd-page, #app-main .page');
  await p.waitForTimeout(400);
  const chu = await p.innerText('#app-main');
  assert.doesNotMatch(chu, /tai-lieu\/|catalog|\.js\b|Việt hoá tiếng Hàn/);
  await p.evaluate(() => { location.hash = '#/vocab'; });
  await p.waitForSelector('[data-page="vocab"]');
  await p.evaluate(() => TA.forms.vocabPacks());
  await p.waitForSelector('[data-book-empty]');
  assert.doesNotMatch(await p.innerText('.panel'), /tai-lieu\/|catalog|Stage/);
  await xong(p);
});

test('A-09, D-11, E-12: linh vật đậu ở chỗ trống, không che chữ trên trang', async (t) => {
  if (khongMay(t)) return;
  const ctx = await b.browser.newContext({ viewport: { width: 911, height: 512 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate(() => TA.store.update((s) => {
    s.settings.notices = [];
    s.settings.linhVat = { ...(s.settings.linhVat || {}), bat: true };
    for (let i = 0; i < 12; i++) TA.vocab.add(s, { word: `word${i}`, meaning: `nghĩa ${i}`, date: '2026-12-20', example: `This is an example sentence number ${i}.` });
  }));
  await p.waitForSelector('.linh-vat', { state: 'attached' });
  const che = () => p.evaluate(() => {
    const r = document.querySelector('.linh-vat').getBoundingClientRect(), c = r.width;
    const x1 = r.left + c * 0.3, x2 = r.right - c * 0.3, y1 = r.top + c * 0.25, y2 = r.bottom - c * 0.14, chu = [];
    const w = document.createTreeWalker(document.querySelector('#app-main'), NodeFilter.SHOW_TEXT);
    while (w.nextNode()) {
      if (!w.currentNode.data.trim()) continue;
      const g = document.createRange();
      g.selectNodeContents(w.currentNode);
      if ([...g.getClientRects()].some((q) => q.width && q.right > x1 && q.left < x2 && q.bottom > y1 && q.top < y2)) chu.push(w.currentNode.data.trim().slice(0, 30));
    }
    return chu;
  });
  const loi = [];
  for (const h of ['#/', '#/vocab', '#/review', '#/progress', '#/calendar', '#/notes']) {
    await p.evaluate((x) => { location.hash = x; }, h);
    await p.waitForTimeout(700);
    const chu = await che();
    if (chu.length) loi.push(`${h}: ${chu.join(' | ')}`);
  }
  assert.deepEqual(loi, []);
  await ctx.close();
});

// ---------- C-hoc-tu-moi.md ----------
const KET_QUA = { word: 'accommodate', core: null, merged: { senses: [{ pos: 'v', en: 'be agreeable or acceptable to', source: 'oewn' }], sources: ['oewn'] }, online: false, sessionEx: [], learner: { word: 'accommodate', phrases: [{ en: 'accommodate a request', vi: 'đáp ứng yêu cầu' }], senses: [{ pos: 'v', vi: 'đáp ứng', examples: [{ en: 'We can accommodate your request.', vi: 'Chúng tôi có thể đáp ứng yêu cầu.' }] }] } };
async function moThemTu(p) {
  await p.evaluate((k) => { TA.wordTools.dict = async () => k; TA.forms.vocab(); }, KET_QUA);
  await p.fill('[name=word]', 'accommodate');
  await p.click('[data-dict-lookup]');
  await p.waitForSelector('.dict-ref-more');   // khung thu gọn khác nằm trên khung "Thêm chi tiết"
}

test('C-02: "Dùng nghĩa & VD" mở đúng khung chi tiết để thấy câu ví dụ vừa điền', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await moThemTu(p);
  await p.click('[data-dict-learner-use]');
  await p.waitForFunction(() => document.querySelector('[name=example]').value);
  for (const n of ['example', 'collocations', 'note']) assert.equal(await p.isVisible(`[name=${n}]`), true, n);
  await xong(p);
});

test('C-03: từ chối thay câu ví dụ thì ghi chú không nhận bản dịch của câu đã từ chối', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await moThemTu(p);
  await p.evaluate(() => { document.querySelector('[name=example]').value = 'MY OWN EXAMPLE'; });
  for (const nut of ['[data-dict-learner-use]', '[data-dict-learner-ex]']) {
    await p.click(nut);
    await p.click('dialog[open] button[value=cancel]');
    await p.waitForSelector('dialog[open]', { state: 'detached' });
    await p.waitForTimeout(50);
    assert.equal(await p.inputValue('[name=example]'), 'MY OWN EXAMPLE', nut);
    assert.equal(await p.inputValue('[name=note]'), '', nut);
  }
  await p.click('[data-dict-learner-ex]');
  await p.click('dialog[open] button[value=ok]');
  await p.waitForFunction(() => /accommodate your request/.test(document.querySelector('[name=example]').value));
  assert.match(await p.inputValue('[name=note]'), /^Dịch VD: Chúng tôi/);
  await xong(p);
});

test('C-04: màn "Xong lượt ôn" để qua nửa đêm thì trang tự về lượt ôn của ngày mới', async (t) => {
  if (khongMay(t)) return;
  const ctx = await b.browser.newContext({ viewport: MAY_BAN });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  await p.clock.install({ time: new Date('2026-12-29T23:58:00') });
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate(() => TA.store.update((s) => {
    s.vocab = []; s.settings.dailyNewLimit = 1; s.settings.extraCard = 'none'; s.settings.notices = [];
    TA.vocab.add(s, { word: 'one', meaning: 'một', date: '2026-12-20' }).introDone = true;
    TA.vocab.add(s, { word: 'two', meaning: 'hai', date: '2026-12-20' }).introDone = true;
  }));
  await vaoOn(p);
  await lat(p);
  await p.keyboard.press('2');
  await p.waitForSelector('[data-action="finish"]');
  await p.clock.fastForward('05:00');
  await p.waitForSelector('[data-action="start"]');
  assert.match(await p.textContent('#app-main'), /1\s*thẻ mới|Thẻ mới/);
  await ctx.close();
});

test('C-05, C-07: "Lưu & thêm từ khác" xoá cả từ loại; bấm lưu hai lần liền tay không hỏi trùng với chính từ vừa lưu', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => TA.forms.vocab());
  await p.fill('[name=word]', 'first'); await p.fill('[name=meaning]', 'thứ nhất');
  await p.evaluate(() => { document.querySelector('[name=pos]').value = 'n'; });
  await p.click('[data-save-next]');
  await p.waitForFunction(() => document.querySelector('[name=word]').value === '');
  assert.equal(await p.inputValue('[name=pos]'), '');
  await p.fill('[name=word]', 'second'); await p.fill('[name=meaning]', 'thứ hai');
  await p.evaluate(() => { const x = document.querySelector('[data-save]'); x.click(); x.click(); });
  await p.waitForTimeout(400);
  assert.equal(await p.$('dialog[open]'), null);
  assert.equal(await p.evaluate(() => TA.store.get().vocab.filter((v) => v.word === 'second').length), 1);
  await xong(p);
});

test('C-12: tạo thẻ từ lỗi sai chưa có đáp án thì nói rõ thẻ chưa vào lịch ôn và mở được chỗ điền', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => {
    TA.store.update((s) => { TA.exercises.add(s, { title: 'Bài A', scope: '5', status: 'done', mistakes: [{ id: 'm1', q: 'The report ___ late.', answer: '', why: '' }] }); });
    location.hash = '#/mistakes';
  });
  await p.click('[data-card]');
  const chu = await p.textContent('.toast');
  assert.match(chu, /chưa có đáp án/);
  assert.match(chu, /chưa vào lịch ôn/);
  await p.click('.toast [data-toast-action]');
  await p.waitForSelector('.panel [name=meaning]');
  await xong(p);
});

// ---------- Giao diện từng màn với dữ liệu nặng (H-giao-dien.md) ----------
const DAI = ['Pneumonoultramicroscopicsilicovolcanoconiosis', 'take something into consideration when making a decision'];
const tran = (p) => p.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));

test('H-01: từ rất dài ở thẻ ôn, chi tiết từ và "Từ đang học" xuống dòng trong khung, trang không tràn ngang', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(DIEN_THOAI, { n: 1 });
  await p.evaluate((w) => TA.store.update((s) => { s.vocab[0].word = w; }), DAI[0]);
  await vaoOn(p);
  assert.equal(await tran(p), 0, 'mặt trước');
  await lat(p);
  assert.equal(await tran(p), 0, 'mặt sau');
  await p.evaluate(() => { location.hash = '#/vocab'; });
  await p.evaluate(() => document.querySelector('dialog[open] button[value=ok]')?.click());
  await p.waitForSelector('[data-page="vocab"]');
  await p.evaluate((ds) => {
    const box = document.createElement('div');
    box.innerHTML = `<div class="sw-targets"><div class="sw-targets__list">${ds.map((w) => `<span class="chip sw-target-chip"><strong class="sw-target-chip__word" lang="en">${w}</strong><span class="sw-target-chip__meaning">cân nhắc điều gì đó trước khi quyết định</span></span>`).join('')}</div></div>`;
    document.querySelector('#app-main .page').append(box);
  }, DAI);
  assert.equal(await tran(p), 0, 'thẻ Từ đang học');
  await xong(p);
});

test('H-02: khung xem trước CSV thẳng lề với các ô khác trong hộp', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => TA.forms.bulkVocab({ tab: 'csv' }));
  await p.fill('[name=csvText]', 'Word,Meaning\nbudget,ngân sách');
  await p.waitForSelector('[data-csv-preview] table');
  const [o, k] = await p.evaluate(() => ['[name=csvText]', '[data-csv-preview]'].map((x) => { const r = document.querySelector(x).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
  assert.deepEqual(k, o);
  await xong(p);
});

test('H-03: Sổ lỗi sai: lỗi chưa phân loại có dòng "Khác", tổng các dòng bằng số lỗi', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 0 });
  await p.evaluate(() => {
    TA.store.update((s) => { TA.exercises.add(s, { title: 'Bài A', scope: '5', status: 'done', mistakes: [{ id: 'm1', q: 'Câu 1', answer: 'a' }, { id: 'm2', q: 'Câu 2', answer: 'b', errorType: 'tu_vung' }] }); });
    location.hash = '#/mistakes';
  });
  await p.waitForSelector('.bars');
  const dong = await p.$$eval('.bars .bar-row', (xs) => xs.map((x) => [x.querySelector('.bar-row__label').textContent, Number(x.querySelector('.bar-row__value').textContent)]));
  assert.equal(dong.reduce((a, [, n]) => a + n, 0), 2, JSON.stringify(dong));
  await xong(p);
});

test('H-04: hộp xoá từ đếm theo thẻ khi nhật ký ôn cũ đã bị cắt bớt', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(MAY_BAN, { n: 1 });
  await p.evaluate(() => TA.forms.vocab({ card: TA.store.get().vocab[0] }));
  await p.click('[data-delete]');
  await p.waitForSelector('dialog[open]');
  assert.doesNotMatch(await p.textContent('dialog[open]'), /chưa ôn lần nào/);
  await xong(p);
});

test('H-05: màn cảm ứng không hiện gợi ý phím tắt', async (t) => {
  if (khongMay(t)) return;
  const p = await moSo(DIEN_THOAI, { n: 1 });
  await vaoOn(p);
  assert.equal(await p.evaluate(() => { const e = document.querySelector('.review-keys'); return !!e && getComputedStyle(e).display !== 'none' && matchMedia('(hover: none)').matches; }), false);
  await xong(p);
});
