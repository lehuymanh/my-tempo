/**
 * Chuyển trang không được chờ hiệu ứng: trình duyệt chỉ gọi hàm đổi trang của document.startViewTransition sau khi chụp xong khung
 * hình cũ. Máy vẽ chậm thì trang cũ đứng im suốt lúc chờ (nghi là lý do một lượt CI trên macOS 26 không thấy trang mới sau 0,5 giây).
 * Chạy bằng Chromium thật, mở index.html trực tiếp; không có trình duyệt thì tự bỏ qua.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, open } from './khung-chung-trinh-duyet.mjs';

let b = null;
before(async () => { b = await open(); });
after(async () => { if (b) await b.close(); });

/** Trang có startViewTransition giả: gọi hàm đổi trang sau `delay` ms (null: không bao giờ gọi), như lúc máy chưa vẽ xong khung hình. */
async function openApp(delay) {
  const p = await b.page({ width: 1200, height: 800 });
  await p.addInitScript((ms) => {
    window.__skip = 0;
    document.startViewTransition = (fn) => {
      const never = new Promise(() => {});
      if (ms != null) setTimeout(fn, ms);
      return { ready: never, updateCallbackDone: never, finished: never, skipTransition() { window.__skip += 1; } };
    };
  }, delay);
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate(() => { window.__doi = []; window.TA.bus.on('route:change', (e) => window.__doi.push(e.page.id)); });
  return p;
}
const pageId = (p) => p.evaluate(() => document.querySelector('#app-main .page').dataset.page);
const go = (p, hash) => p.evaluate((h) => { location.hash = h; }, hash);

test('khung hình chậm: quá hạn chờ thì trang vẫn đổi, và chỉ đổi một lần khi hiệu ứng gọi muộn', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const p = await openApp(900);
  try {
    await go(p, '#/notes');
    await p.waitForTimeout(450);
    assert.equal(await pageId(p), 'notes', 'nửa giây sau khi bấm đã phải thấy trang mới');
    assert.equal(await p.evaluate(() => window.__skip), 1, 'bỏ hiệu ứng đang treo');
    await p.waitForTimeout(700);
    assert.deepEqual(await p.evaluate(() => window.__doi), ['notes'], 'hàm đổi trang gọi muộn không vẽ lại lần nữa');
  } finally { await p.close(); }
});

test('khung hình chậm, bấm tiếp trang khác: trang bấm sau cùng thắng', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const p = await openApp(null);
  try {
    await go(p, '#/notes');
    await p.waitForTimeout(80);
    await go(p, '#/vocab');
    await p.waitForTimeout(500);
    assert.equal(await pageId(p), 'vocab');
    assert.deepEqual(await p.evaluate(() => window.__doi), ['vocab']);
  } finally { await p.close(); }
});

test('khung hình kịp: hiệu ứng chạy như cũ, không bị bỏ', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const p = await openApp(30);
  try {
    await go(p, '#/notes');
    await p.waitForTimeout(450);
    assert.equal(await pageId(p), 'notes');
    assert.equal(await p.evaluate(() => window.__skip), 0);
    assert.deepEqual(await p.evaluate(() => window.__doi), ['notes']);
  } finally { await p.close(); }
});
