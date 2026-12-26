/**
 * cai-dat-cua-so, phần cần trình duyệt thật (Chromium của Playwright) và máy chủ Nhịp thật (dữ liệu trong thư mục tạm):
 *  giao-dien-chung-2: hai cửa sổ cùng mở hộp sửa một từ / một bài tập: chỉ ô đã sửa được ghi; cùng một ô thì hỏi.
 *  giao-dien-chung-3: Cài đặt: chữ gõ dở không mất khi lưu ở mục khác, đổi màu, hay cửa sổ khác sửa.
 * Không có Playwright hoặc Chromium thì tự bỏ qua.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { open, ROOT } from './khung-chung-trinh-duyet.mjs';

const b = await open();
const t = (name, fn) => test(name, { skip: b ? false : 'không có Chromium/Playwright', timeout: 60000 }, fn);
after(() => b && b.close());
const srv = b ? await import('../server.mjs') : null;

async function startApp() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-cs-'));
  const probe = net.createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
  const app = await srv.createServer({ root: ROOT, dataDir: path.join(dir, 'du-lieu'), port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const ctx = await b.browser.newContext({ viewport: { width: 1200, height: 800 } });
  return {
    url: `http://127.0.0.1:${port}/`, ctx,
    async window(hash = '#/') {
      const p = await ctx.newPage();
      await p.goto(this.url + hash);
      await p.waitForFunction(() => window.TA && TA.store && TA.store.get() && document.querySelector('#app-main'));
      return p;
    },
    async state() { return (await ctx.request.get(this.url + 'api/state', { headers: { 'X-Nhip': '1' } })).json(); },
    async close() { await ctx.close(); await app.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
const synced = (p, fn, arg) => p.waitForFunction(fn, arg, { timeout: 8000 });

t('giao-dien-chung-2: hai cửa sổ mở hộp sửa một từ, bên lưu sau chỉ đổi Ghi chú: Nghĩa của bên kia còn nguyên', async () => {
  const A = await startApp();
  try {
    const p1 = await A.window('#/tu-vung'), p2 = await A.window('#/tu-vung');
    await p1.evaluate(() => TA.store.update((s) => { TA.vocab.add(s, { id: 'w-t1', word: 'agenda', meaning: 'chương trình', date: '2026-12-10' }); }));
    await synced(p2, () => TA.store.get().vocab.some((v) => v.id === 'w-t1'));
    for (const p of [p1, p2]) await p.evaluate(() => TA.forms.vocab({ card: TA.store.get().vocab.find((v) => v.id === 'w-t1') }));
    await p1.evaluate(() => { document.querySelector('#vocab-form [name=meaning]').value = 'lịch họp'; });
    await p1.click('[data-save]');
    await synced(p2, () => TA.store.get().vocab.find((v) => v.id === 'w-t1').meaning === 'lịch họp');
    await p2.evaluate(() => { document.querySelector('#vocab-form [name=note]').value = 'hay gặp ở Part 7'; });
    await p2.click('[data-save]');
    await p2.waitForTimeout(700);
    const w = (await A.state()).vocab.find((v) => v.id === 'w-t1');
    assert.equal(w.meaning, 'lịch họp', 'Nghĩa do cửa sổ kia sửa không bị trả về chữ cũ');
    assert.equal(w.note, 'hay gặp ở Part 7');
  } finally { await A.close(); }
});

t('giao-dien-chung-2: cùng một ô sửa ở hai cửa sổ: hỏi, giữ bản kia nếu người học chọn vậy', async () => {
  const A = await startApp();
  try {
    const p1 = await A.window('#/tu-vung'), p2 = await A.window('#/tu-vung');
    await p1.evaluate(() => TA.store.update((s) => { TA.vocab.add(s, { id: 'w-t2', word: 'vendor', meaning: 'nhà cung cấp', date: '2026-12-10' }); }));
    await synced(p2, () => TA.store.get().vocab.some((v) => v.id === 'w-t2'));
    for (const p of [p1, p2]) await p.evaluate(() => TA.forms.vocab({ card: TA.store.get().vocab.find((v) => v.id === 'w-t2') }));
    await p1.evaluate(() => { document.querySelector('#vocab-form [name=meaning]').value = 'bên bán'; });
    await p1.click('[data-save]');
    await synced(p2, () => TA.store.get().vocab.find((v) => v.id === 'w-t2').meaning === 'bên bán');
    await p2.evaluate(() => {
      window.__asked = [];
      TA.ui.confirm = async (o) => { window.__asked.push(o); return false; };   // chọn "Giữ bản kia"
      document.querySelector('#vocab-form [name=meaning]').value = 'người bán hàng';
      document.querySelector('#vocab-form [name=note]').value = 'ghi chú mới';
    });
    await p2.click('[data-save]');
    await p2.waitForTimeout(700);
    const asked = await p2.evaluate(() => window.__asked);
    assert.equal(asked.length, 1);
    assert.match(asked[0].message, /Nghĩa/);
    assert.match(asked[0].message, /bên bán/);
    const w = (await A.state()).vocab.find((v) => v.id === 'w-t2');
    assert.equal(w.meaning, 'bên bán', 'giữ bản kia');
    assert.equal(w.note, 'ghi chú mới', 'ô khác vẫn được lưu');
  } finally { await A.close(); }
});

t('giao-dien-chung-2: hộp sửa bài tập: bên lưu sau chỉ đặt hạn nộp thì tên mới của bên kia còn nguyên', async () => {
  const A = await startApp();
  try {
    const p1 = await A.window('#/'), p2 = await A.window('#/');
    await p1.evaluate(() => TA.store.update((s) => { TA.exercises.add(s, { id: 'e-t1', title: 'ETS 2024 Test 3', kind: 'homework', scope: '5', date: '2026-12-10' }); }));
    await synced(p2, () => TA.store.get().exercises.some((e) => e.id === 'e-t1'));
    for (const p of [p1, p2]) await p.evaluate(() => TA.forms.exercise({ ex: TA.store.get().exercises.find((e) => e.id === 'e-t1') }));
    await p1.evaluate(() => { document.querySelector('.panel form [name=title]').value = 'TÊN MỚI'; });
    await p1.click('[data-save]');
    await synced(p2, () => TA.store.get().exercises.find((e) => e.id === 'e-t1').title === 'TÊN MỚI');
    await p2.evaluate(() => { document.querySelector('.panel form [name=dueDate]').value = '2026-12-31'; });
    await p2.click('[data-save]');
    await p2.waitForTimeout(700);
    const e = (await A.state()).exercises.find((x) => x.id === 'e-t1');
    assert.equal(e.title, 'TÊN MỚI');
    assert.equal(e.dueDate, '2026-12-31');
  } finally { await A.close(); }
});

const typed = (p) => p.evaluate(() => ({
  name: document.querySelector('[data-form=profile] [name=name]').value,
  cue: document.querySelector('[data-form=habit] [name=cue]').value,
  limit: document.querySelector('[data-form=review] [name=dailyNewLimit]').value,
}));
async function typeDraft(p) {
  await p.evaluate(() => {
    const set = (sel, v) => { const el = document.querySelector(sel); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set('[data-form=profile] [name=name]', 'Linh gõ dở');
    set('[data-form=habit] [name=cue]', 'Sau bữa tối');
    set('[data-form=review] [name=dailyNewLimit]', '9');
  });
}
const DRAFT = { name: 'Linh gõ dở', cue: 'Sau bữa tối', limit: '9' };

t('giao-dien-chung-3: gõ dở ở ba ô rồi bấm Lưu ở Mục tiêu tuần, đổi màu, đổi chuyển động: chữ còn nguyên', async () => {
  const A = await startApp();
  try {
    const p = await A.window('#/settings');
    await p.waitForSelector('[data-form=weekly]');
    await typeDraft(p);
    await p.click('[data-form=weekly] button[type=submit]');
    await p.waitForTimeout(500);
    assert.deepEqual(await typed(p), DRAFT, 'sau Lưu ở Mục tiêu tuần');
    await p.click('[data-theme-set=dark]');
    await p.waitForTimeout(500);
    assert.deepEqual(await typed(p), DRAFT, 'sau khi đổi màu');
    assert.equal(await p.getAttribute('[data-theme-set=dark]', 'aria-pressed'), 'true');
    assert.equal(await p.getAttribute('[data-theme-set=light]', 'aria-pressed'), 'false');
    await p.click('[data-motion-set=subtle]');
    await p.waitForTimeout(500);
    assert.deepEqual(await typed(p), DRAFT, 'sau khi đổi chuyển động');
    assert.equal(await p.getAttribute('[data-motion-set=subtle]', 'aria-pressed'), 'true');
    assert.equal((await A.state()).settings.theme, 'dark', 'màu đã lưu thật');
  } finally { await A.close(); }
});

t('giao-dien-chung-3: tạo lịch buổi học, hay cửa sổ khác sửa cài đặt: chữ gõ dở còn nguyên', async () => {
  const A = await startApp();
  try {
    const p = await A.window('#/settings'), q = await A.window('#/');
    await p.waitForSelector('[data-form=schedule]');
    await typeDraft(p);
    await p.evaluate(() => document.querySelector('[data-form=schedule] [data-day="1"]').click());
    await p.click('[data-form=schedule] button[type=submit]');
    await p.waitForTimeout(600);
    assert.deepEqual(await typed(p), DRAFT, 'sau Tạo lịch buổi học');
    assert.ok((await A.state()).sessions.length > 0, 'lịch đã tạo');
    // cửa sổ khác sửa một cài đặt
    await q.evaluate(() => TA.store.update((s) => { s.settings.weeklyGoals.exercises = 7; }));
    await p.waitForTimeout(900);
    assert.deepEqual(await typed(p), DRAFT, 'sau khi cửa sổ khác sửa cài đặt');
  } finally { await A.close(); }
});

t('giao-dien-chung-3: rời Cài đặt khi còn chữ gõ dở thì hỏi trước; gõ xong và Lưu rồi thì không hỏi', async () => {
  const A = await startApp();
  try {
    const p = await A.window('#/settings');
    await p.waitForSelector('[data-form=profile]');
    const asked = await p.evaluate(() => {
      const form = document.querySelector('[data-form=profile]');
      const el = form.querySelector('[name=name]');
      el.value = 'chưa lưu'; el.dispatchEvent(new Event('input', { bubbles: true }));
      window.__q = [];
      TA.ui.confirm = async (o) => { window.__q.push(o); return false; };
      location.hash = '#/calendar';
      return true;
    });
    assert.ok(asked);
    await p.waitForTimeout(500);
    assert.ok((await p.evaluate(() => window.__q.length)) >= 1, 'có hỏi trước khi rời trang');
    assert.match(await p.evaluate(() => location.hash), /settings/, 'ở lại trang Cài đặt');
    await p.click('[data-form=profile] button[type=submit]');
    await p.waitForTimeout(400);
    await p.evaluate(() => { window.__q = []; location.hash = '#/calendar'; });
    await p.waitForTimeout(500);
    assert.equal(await p.evaluate(() => window.__q.length), 0, 'đã lưu thì không hỏi');
  } finally { await A.close(); }
});

t('giao-dien-chung-9: số lẻ ở ô số nguyên bị từ chối; ngày thi đã qua có lời nhắc nhưng vẫn lưu được', async () => {
  const A = await startApp();
  try {
    const p = await A.window('#/settings');
    await p.waitForSelector('[data-form=review]');
    const before = (await A.state()).settings;
    await p.evaluate(() => {
      const f = document.querySelector('[data-form=review]');
      f.querySelector('[name=dailyNewLimit]').value = '2.5';
      f.querySelector('button[type=submit]').click();
    });
    await p.waitForTimeout(400);
    const err = await p.evaluate(() => document.querySelector('[data-form=review] [name=dailyNewLimit]').closest('.field').querySelector('.field__error').textContent);
    assert.match(err, /số nguyên/);
    await p.evaluate(() => {
      const f = document.querySelector('[data-form=weekly]');
      f.querySelector('[name=reviews]').value = '1.5';
      f.querySelector('button[type=submit]').click();
    });
    await p.waitForTimeout(400);
    assert.match(await p.evaluate(() => document.querySelector('[data-form=weekly] [name=reviews]').closest('.field').querySelector('.field__error').textContent), /số nguyên/);
    const after = (await A.state()).settings;
    assert.equal(after.dailyNewLimit, before.dailyNewLimit, 'số lẻ không được lưu');
    assert.deepEqual(after.weeklyGoals, before.weeklyGoals);
    // ngày thi đã qua
    const hidden0 = await p.evaluate(() => document.querySelector('[data-exam-past]').hidden);
    assert.equal(hidden0, true, 'ngày thi chưa đặt: không nhắc');
    await p.evaluate(() => {
      const el = document.querySelector('[data-form=profile] [name=examDate]');
      el.value = '2020-01-01'; el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await p.evaluate(() => document.querySelector('[data-exam-past]').hidden), false);
    assert.match(await p.evaluate(() => document.querySelector('[data-exam-past]').textContent), /Ngày này đã qua/);
    await p.click('[data-form=profile] button[type=submit]');
    await p.waitForTimeout(600);
    assert.equal((await A.state()).settings.examDate, '2020-01-01', 'vẫn lưu được');
  } finally { await A.close(); }
});

// ---------- Bố cục ở màn hẹp (giao-dien-chung-10, 11, 14) ----------
async function narrow(A, width, hash = '#/') {
  const p = await A.ctx.newPage();
  await p.setViewportSize({ width, height: 700 });
  await p.goto(A.url + hash);
  await p.waitForFunction(() => window.TA && TA.store.get() && document.querySelector('#app-main'));
  await p.waitForTimeout(300);
  return p;
}

t('giao-dien-chung-10: màn hẹp: biểu tượng ở hàng tab giữ 16 px, không bị bóp', async () => {
  const A = await startApp();
  try {
    for (const width of [390, 360]) {
      const p = await narrow(A, width);
      const sizes = await p.evaluate(() => {
        const host = document.createElement('div');
        host.className = 'tabs'; host.setAttribute('role', 'tablist');
        host.style.width = '300px';
        host.innerHTML = ['Đề thi', 'Sách hình', 'Bài tập', 'Từ vựng', 'Ghi chép', 'Chép chính tả'].map((x) => `<button type="button" class="tab" role="tab"><svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>${x}</button>`).join('');
        document.querySelector('#app-main').prepend(host);
        return [...host.querySelectorAll('.tab svg')].map((s) => Math.round(s.getBoundingClientRect().width * 10) / 10);
      });
      assert.deepEqual(sizes, [16, 16, 16, 16, 16, 16], `ở ${width} px`);
      await p.close();
    }
  } finally { await A.close(); }
});

t('giao-dien-chung-14: bảng tìm nhanh ở 390 px hiện đủ ngày, không bị cắt', async () => {
  const A = await startApp();
  try {
    const p = await narrow(A, 390);
    await p.evaluate(() => TA.store.update((s) => {
      for (let i = 0; i < 6; i += 1) TA.sessions.create(s, { date: `2026-12-${String(20 + i).padStart(2, '0')}`, title: `Part 4 — Thông báo, quảng cáo, tin nhắn thoại ${i}` });
    }));
    await p.waitForTimeout(400);
    await p.keyboard.press('Control+k');
    await p.waitForSelector('.palette__item');
    await p.keyboard.type('part');
    await p.waitForTimeout(400);
    const cut = await p.evaluate(() => [...document.querySelectorAll('.palette__item small')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => `${s.textContent} ${s.scrollWidth}>${s.clientWidth}`));
    assert.ok(await p.evaluate(() => document.querySelectorAll('.palette__item small').length) > 0, 'có dòng kèm ngày');
    assert.deepEqual(cut, [], 'ngày không bị cắt');
    await p.close();
  } finally { await A.close(); }
});

t('giao-dien-chung-14: tên buổi học dài ở 390 px xuống dòng đủ chữ; Enter không chèn dòng mới', async () => {
  const A = await startApp();
  try {
    const p = await narrow(A, 390);
    const long = 'Part 4 — Thông báo, quảng cáo, tin nhắn thoại, bản tin và hướng dẫn';
    const id = await p.evaluate((title) => { let id; TA.store.update((s) => { id = TA.sessions.create(s, { date: '2026-12-20', title }).id; }); return id; }, long);
    await p.evaluate((x) => { location.hash = `#/session/${x}`; }, id);
    await p.waitForSelector('#s-title');
    await p.waitForTimeout(400);
    const m = await p.evaluate(() => { const e = document.querySelector('#s-title'); return { tag: e.tagName, over: e.scrollHeight - e.clientHeight, w: e.clientWidth, page: document.documentElement.scrollWidth - document.documentElement.clientWidth, h: e.clientHeight }; });
    assert.equal(m.tag, 'TEXTAREA');
    assert.ok(m.over <= 1, `chữ không bị cắt (dư ${m.over})`);
    assert.ok(m.h > 40, 'xuống nhiều dòng');
    assert.ok(m.page <= 0, 'không tràn ngang');
    await p.focus('#s-title');
    await p.keyboard.press('End');
    await p.keyboard.press('Enter');
    await p.keyboard.type(' xong');
    await p.evaluate(() => { const e = document.querySelector('#s-title'); e.value = `${e.value}\nthêm dòng`; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.waitForTimeout(900);
    const val = await p.evaluate(() => document.querySelector('#s-title').value);
    assert.doesNotMatch(val, /\n/);
    const st = (await A.state()).sessions.find((s) => s.id === id);
    assert.doesNotMatch(st.title, /\n/);
    assert.match(st.title, /xong/);
    await p.close();
  } finally { await A.close(); }
});

t('giao-dien-chung-11: Tab qua Cài đặt và Sổ lỗi sai ở 853 và 390 px: ô đang chọn không nằm sau thanh dưới', async () => {
  const A = await startApp();
  try {
    for (const [width, hash] of [[853, '#/settings'], [390, '#/settings'], [390, '#/mistakes']]) {
      const p = await narrow(A, width, hash);
      await p.addStyleTag({ content: 'html{scroll-behavior:auto !important}' });
      const r = await p.evaluate(async () => {
        const bar = document.querySelector('.tabbar');
        const top = bar && getComputedStyle(bar).display !== 'none' ? bar.getBoundingClientRect().top : innerHeight;
        const list = [...document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter((e) => !e.disabled && e.tabIndex >= 0 && e.offsetParent !== null && !e.closest('.tabbar, .app-header, details:not([open]) > :not(summary)'));
        let hidden = 0, part = 0;
        for (const el of list) {
          el.focus(); await new Promise((x) => setTimeout(x, 15));
          const b = el.getBoundingClientRect();
          if (b.top >= top - 1) hidden += 1; else if (b.bottom > top + 1) part += 1;
        }
        return { n: list.length, hidden, part, barVisible: top < innerHeight };
      });
      assert.ok(r.n > 10 && r.barVisible, `${hash} ${width}: có thanh dưới và ô để Tab`);
      assert.deepEqual([r.hidden, r.part], [0, 0], `${hash} ${width}: ${JSON.stringify(r)}`);
      await p.close();
    }
  } finally { await A.close(); }
});
