/** Mười một mục nặng của đợt rà giao diện 30/12/2026 (docs/thu-nghiem/2026-12-30-giao-dien/); phần lớn cần Chromium (NHIP_TEST_CHROMIUM). */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, open, read } from './khung-chung-trinh-duyet.mjs';

let b = null;
before(async () => { b = await open(); });
after(async () => { if (b) await b.close(); });

const LAPTOP = { width: 1366, height: 768 };
const PHONG_150 = { width: 911, height: 512 };
const DIEN_THOAI = { width: 375, height: 812 };

/** Mở ứng dụng qua file://, có sẵn 6 thẻ đến hạn và một bài 8 câu; trả trang đã gắn bộ bắt lỗi. */
async function mo(size, hash = '#/') {
  const ctx = await b.browser.newContext({ viewport: size });
  const p = await ctx.newPage();
  p.setDefaultTimeout(6000);
  p.loi = [];
  p.on('pageerror', (e) => p.loi.push(String(e)));
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  p.bai = await p.evaluate(() => {
    let id = '';
    TA.store.update((s) => {
      s.vocab = [];
      s.settings.notices = [];
      for (let i = 0; i < 6; i++) TA.vocab.add(s, { word: `word${i}`, meaning: `nghĩa ${i}`, date: '2026-01-02' });
      const e = TA.exercises.add(s, { title: 'Bài thử', kind: 'mock', scope: 'full' });
      e.questions = Array.from({ length: 8 }, (_, i) => ({ id: `q${i}`, no: 101 + i, part: '5', prompt: `Câu số ${i} có chỗ trống ______ để điền.`, options: ['a', 'b', 'c', 'd'], answer: 'A', answerSource: 'tai-lieu' }));
      id = e.id;
    });
    return id;
  });
  await di(p, hash);
  return p;
}
const di = async (p, hash) => { await p.evaluate((h) => { location.hash = h; }, hash); await p.waitForTimeout(350); };
const hoi = (p) => p.evaluate(() => [...document.querySelectorAll('dialog[open] .dialog__title')].map((e) => e.textContent));
const bang = (p) => p.evaluate(() => [...document.querySelectorAll('.panel:not(.is-closing) .panel__title')].map((e) => e.textContent));
const xong = async (p) => { assert.deepEqual(p.loi, []); await p.context().close(); };
const t = (ten, fn) => test(ten, { timeout: 40000 }, async (ctx) => { if (!b) ctx.skip('không có Chromium'); else await fn(); });

for (const [ten, size] of [['điện thoại', DIEN_THOAI], ['Windows phóng 150%', PHONG_150]]) {
  t(`2-01: menu Thêm ở Đề & sách nằm trọn trong màn (${ten})`, async () => {
    const p = await mo(size, '#/practice');
    await p.click('[aria-controls="de-add-menu"]');
    await p.waitForTimeout(250);
    const r = await p.evaluate(() => { const q = document.getElementById('de-add-menu').getBoundingClientRect(); const tab = document.querySelector('.tabbar'); return { l: q.left, r: q.right, t: q.top, b: q.bottom, w: innerWidth, h: tab.offsetHeight ? tab.getBoundingClientRect().top : innerHeight }; });
    assert.ok(r.l >= 0 && r.r <= r.w && r.t >= 0 && r.b <= r.h, JSON.stringify(r));
    await xong(p);
  });
}

t('2-01: nút gần đáy màn thì menu mở lên trên', async () => {
  const p = await mo(PHONG_150);
  const r = await p.evaluate(() => {
    document.querySelector('#app-main .page').innerHTML = `<div style="height:380px"></div><div class="menu-wrap" style="width:90px"><button data-menu-toggle aria-controls="thu" aria-expanded="false">Mở</button><div class="menu" id="thu" hidden>${'<button class="menu__item">Mục</button>'.repeat(14)}</div></div><div style="height:900px"></div>`;
    window.scrollTo(0, 60);
    document.querySelector('[aria-controls="thu"]').click();
    const m = document.getElementById('thu'), n = document.querySelector('[aria-controls="thu"]').getBoundingClientRect();
    return { tren: m.offsetTop < 0, cao: m.offsetHeight, cho: n.top - document.querySelector('.app-header').getBoundingClientRect().bottom, cuon: m.scrollHeight > m.clientHeight };
  });
  assert.ok(r.tren && r.cuon && r.cao <= r.cho, JSON.stringify(r));
  await xong(p);
});

t('2-02: hộp hỏi đang mở thì Ctrl K không mở bảng lệnh, Enter bấm đúng nút của hộp', async () => {
  const p = await mo(LAPTOP);
  await p.evaluate(() => { TA.ui.confirm({ title: 'Xoá?', danger: true }).then((v) => { window.__tl = v; }); });
  await p.keyboard.press('Control+k');
  assert.equal(await p.locator('.palette').count(), 0);
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => window.__tl === false);
  assert.deepEqual(await bang(p), []);
  await p.keyboard.press('Control+k');
  assert.equal(await p.locator('.palette').count(), 1, 'không còn hộp hỏi thì mở được');
  await xong(p);
});

t('2-03: Esc nhiều lần liền không đóng cửa sổ sơ đồ khi còn chữ chưa lưu', async () => {
  const p = await mo(LAPTOP, '#/notes');
  await p.evaluate(() => { TA.mermaidStudio.open({ code: 'mindmap\n  root((A))' }); });
  await p.waitForSelector('dialog[open]');
  if (!(await p.locator('[data-mm-code]').count())) await p.click('[data-mm-left-mode="code"]');
  await p.click('[data-mm-code]');
  await p.keyboard.type(' them');
  const so = [];
  for (let i = 0; i < 6; i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(250); so.push(await p.locator('dialog[open]').count()); }
  assert.deepEqual(so, [2, 1, 2, 1, 2, 1]);
  await xong(p);
});

t('2-04: bảng còn chữ chưa lưu thì nút X và lệnh mở bảng khác đều hỏi trước', async () => {
  const p = await mo(LAPTOP);
  await p.evaluate(() => TA.forms.vocab());
  await p.waitForTimeout(250);
  await p.click('.panel__head [data-close]');
  await p.waitForTimeout(250);
  assert.deepEqual([await hoi(p), await bang(p)], [[], []], 'chưa gõ gì thì X đóng ngay');
  await p.evaluate(() => TA.forms.vocab());
  await p.waitForTimeout(250);
  await p.keyboard.type('reimburse');
  await p.click('.panel__head [data-close]');
  assert.deepEqual([await hoi(p), await bang(p)], [['Bỏ nội dung đang nhập?'], ['Thêm từ vựng']]);
  await p.click('dialog[open] button[value=cancel]');
  await p.evaluate(() => TA.forms.session());
  assert.deepEqual([await hoi(p), await bang(p)], [['Bỏ nội dung đang nhập?'], ['Thêm từ vựng']]);
  await p.click('dialog[open] button[value=ok]');
  await p.waitForTimeout(250);
  assert.deepEqual([await hoi(p), await bang(p)], [[], ['Tạo buổi học']]);
  await xong(p);
});

t('2-04: bảng Lời hẹn đã sửa mà bấm Esc thì hỏi trước', async () => {
  const p = await mo(LAPTOP);
  await p.locator('[data-action="edit-habit"]').first().click();
  await p.fill('#habit-form [name=cue]', 'Sau bữa tối');
  await p.keyboard.press('Escape');
  assert.deepEqual(await hoi(p), ['Bỏ nội dung đang nhập?']);
  await xong(p);
});

t('5-01: đang ôn thẻ thì linh vật nấp ở mọi bề rộng, rời trang ôn thì hiện lại', async () => {
  const p = await mo(LAPTOP);
  const hien = () => p.evaluate(() => { const e = document.querySelector('.linh-vat'); return !!e && !e.hidden && e.getClientRects().length > 0; });
  await p.waitForFunction(() => { const e = document.querySelector('.linh-vat'); return e && !e.hidden && e.getClientRects().length > 0; });
  await di(p, '#/review');
  await p.click('[data-action="start"]');
  await p.waitForTimeout(400);
  assert.equal(await hien(), false);
  await di(p, '#/vocab');
  await p.waitForTimeout(500);
  assert.equal(await hien(), true);
  await xong(p);
});

const oViet = (p) => p.evaluate(() => ({ che: document.querySelector('.note-workspace').dataset.workspaceMode, o: document.activeElement.id, chu: document.querySelector('#note-body').value }));
t('6-01: Ctrl S giữa lúc viết giữ nguyên chế độ Viết, con trỏ và chữ gõ tiếp', async () => {
  const p = await mo(LAPTOP, '#/notes?new=note');
  await p.click('#note-body');
  await p.keyboard.type('mot hai ba');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('ArrowLeft');
  await p.keyboard.press('Control+s');
  await p.waitForFunction(() => /id=/.test(location.hash));
  await p.keyboard.type('X');
  assert.deepEqual(await oViet(p), { che: 'write', o: 'note-body', chu: 'mot hai Xba' }, 'ghi chép mới, sau lần lưu đầu');
  await p.keyboard.press('Control+s');
  await p.keyboard.type('Y');
  assert.deepEqual(await oViet(p), { che: 'write', o: 'note-body', chu: 'mot hai XYba' }, 'ghi chép đã có');
  await p.keyboard.press('Control+s');
  const hash = await p.evaluate(() => location.hash);
  assert.equal(await p.evaluate(() => TA.store.get().notes.find((n) => location.hash.includes(n.id)).body), 'mot hai XYba');
  await di(p, '#/notes');
  await di(p, hash);
  assert.equal((await oViet(p)).che, 'read', 'mở lại từ mục Ghi chép thì ở chế độ Đọc');
  await xong(p);
});

t('7-01: màn thấp, bắt đầu và sang câu thì thẻ câu hỏi không nằm sau thanh đầu trang; kết quả hiện từ đầu', async () => {
  const p = await mo(PHONG_150);
  await di(p, `#/quiz/${p.bai}`);
  const cho = () => p.evaluate(() => document.querySelector('[data-quiz-main]').getBoundingClientRect().top - document.querySelector('.app-header').getBoundingClientRect().bottom);
  const nut = p.locator('[data-start] button[type=submit]');
  await nut.scrollIntoViewIfNeeded();
  await nut.click();
  assert.ok(await cho() >= 0, 'câu đầu');
  for (let i = 0; i < 8; i++) {
    await p.locator('.option').first().click();
    await p.click('[data-action="check"]');
    await p.locator('[data-action="next"]').scrollIntoViewIfNeeded();
    await p.click('[data-action="next"]');
    if (i < 7) assert.ok(await cho() >= 0, `câu ${i + 2}`);
  }
  assert.equal(await p.evaluate(() => scrollY), 0, 'màn kết quả');
  await xong(p);
});

t('7-02: Windows phóng 150%, thanh trên và thanh dưới phòng thi mỗi thanh một hàng', async () => {
  const p = await mo(PHONG_150);
  await di(p, `#/exam/${p.bai}?mode=luyen`);
  await p.click('[data-exam-start] button[type=submit]');
  await p.waitForSelector('.exam-foot');
  await p.keyboard.press('n');
  await p.keyboard.press('n');
  await p.waitForSelector('.exam-foot:has([data-cmd="mark"]):has([data-cmd="review"]):has([data-cmd="prev"])');   // đủ nút nhất
  const cao = await p.evaluate(() => ['.exam-bar', '.exam-foot'].map((s) => document.querySelector(s).getBoundingClientRect().height));
  assert.ok(cao[0] <= 60 && cao[1] <= 64, cao.join(', '));
  await xong(p);
});

test('3-02, 8-01, 8-02: tổng quan nằm sau danh sách bài đã làm; khung Từ đang học nằm sau đề', () => {
  const sau = (tep, truoc, sauDo) => { const s = read(tep); const shell = s.slice(s.search(/function render(Attempts)?Shell\(/)); const i = shell.indexOf(truoc), j = shell.indexOf(sauDo); assert.ok(i > 0 && j > i, `${tep}: ${sauDo} phải đứng sau ${truoc}`); };
  sau('js/features/sw-attempts.js', 'data-sw-att-list-slot', 'data-sw-overview');
  sau('js/features/sw-speaking-practice.js', 'data-sw-sp-video-wrap', 'data-sw-sp-targets');
  sau('js/features/sw-writing-practice.js', 'data-sw-wr-stage', 'data-sw-wr-targets');
});
