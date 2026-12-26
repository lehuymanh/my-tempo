/**
 * Chép chính tả: tệp nghe, video chỉ chạy trong câu đang chép. Hết câu phải tự dừng, dù người học bấm nút của Nhịp, phím phát trên bàn
 * phím hay tai nghe (trình duyệt tự gọi play()), hay thanh Lặp A–B; phát tiếp thì đúng câu đó, sang câu sau thì đúng câu sau.
 * Chạy bằng Chromium thật với tệp WAV tạo tại chỗ (mở index.html trực tiếp); không có trình duyệt thì tự bỏ qua.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, open } from './khung-chung-trinh-duyet.mjs';

let b = null, p = null;
/** WAV 8 kHz, 8 bit, một kênh, dài `s` giây. */
function wav(s) {
  const n = 8000 * s, buf = Buffer.alloc(44 + n, 128);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24); buf.writeUInt32LE(8000, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write('data', 36); buf.writeUInt32LE(n, 40);
  return `data:audio/wav;base64,${buf.toString('base64')}`;
}
const at = () => p.evaluate(() => { const x = TA.dictationPage.player; return { t: x.el.currentTime, paused: x.el.paused, playing: x.playing }; });
/** Chờ tới khi tệp dừng (tối đa `ms`), trả về vị trí lúc dừng; null khi vẫn chạy. */
const stopped = (ms = 3500) => p.evaluate(async (max) => {
  const el = TA.dictationPage.player.el, end = Date.now() + max;
  while (Date.now() < end) { if (el.paused) return el.currentTime; await new Promise((r) => setTimeout(r, 15)); }
  return null;
}, ms);
const near = (t, want, what) => { assert.ok(t != null, `${what}: vẫn chạy qua cuối câu`); assert.ok(Math.abs(t - want) < 0.25, `${what}: dừng ở ${t}, phải là ${want}`); };

before(async () => {
  b = await open();
  if (!b) return;
  p = await b.page({ width: 1200, height: 900 });
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate((src) => {
    TA.store.update((s) => {
      s.dictations.push({ id: 'dt_dung', title: 'Thử dừng', createdAt: new Date().toISOString(), source: { kind: 'file' }, media: { kind: 'audio', path: src }, progress: {}, overrides: {},
        segments: [{ i: 0, start: 1, end: 2.2, text: 'one two' }, { i: 1, start: 4, end: 5.2, text: 'three four' }, { i: 2, start: 7, end: 8, text: 'five six' }] });
    });
    location.hash = '#/dictation/dt_dung';
  }, wav(12));
  await p.locator('#app-main button', { hasText: 'Bắt đầu' }).first().click();
  await p.waitForSelector('[data-typed]');
});
after(async () => { if (b) await b.close(); });

test('nút của Nhịp: phát từ đầu câu, tự dừng ở cuối câu; Câu tiếp thì phát đúng câu sau rồi lại tự dừng', async (t) => {
  if (!b) return t.skip('không có Chromium');
  await p.waitForFunction(() => TA.dictationPage.player.playing);
  near(await stopped(), 2.15, 'câu 1 tự phát');
  await p.locator('[data-typed]').fill('one two');
  await p.keyboard.press('Enter');
  await p.waitForSelector('[data-action="next"]');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => TA.dictationPage.player.playing && TA.dictationPage.player.el.currentTime > 3.5);
  near(await stopped(), 5.15, 'câu 2');
});

test('phím phát trên bàn phím hoặc tai nghe: dừng giữa câu rồi phát tiếp vẫn dừng ở cuối câu; hết câu thì nghe lại câu đó, không chạy sang câu sau', async (t) => {
  if (!b) return t.skip('không có Chromium');
  await p.locator('[data-action="replay"]').click();
  await p.waitForFunction(() => TA.dictationPage.player.el.currentTime > 4.3);
  await p.evaluate(() => TA.dictationPage.player.el.pause());
  await p.waitForTimeout(1200);   // quá hẹn giờ của lượt cũ
  const mid = (await at()).t;
  assert.ok(mid > 4.2 && mid < 4.9, `đang giữa câu: ${mid}`);
  await p.evaluate(() => TA.dictationPage.player.el.play());
  assert.ok((await at()).t >= mid - 0.05, 'nghe tiếp chỗ dừng, không nhảy về đầu câu');
  near(await stopped(), 5.15, 'phát tiếp');
  await p.evaluate(() => TA.dictationPage.player.el.play());
  await p.waitForTimeout(250);
  const again = await at();
  assert.ok(again.t > 3.7 && again.t < 4.6, `hết câu mà bấm phát: nghe lại từ đầu câu (${again.t})`);
  assert.equal(again.playing, true);
  near(await stopped(), 5.15, 'nghe lại');
});

test('thanh Lặp A–B: lặp trong câu, tắt lặp thì dừng ở cuối câu', async (t) => {
  if (!b) return t.skip('không có Chromium');
  await p.evaluate(() => { const x = TA.dictationPage.player; x.loopActive = true; x.el.currentTime = 4.2; return x.el.play(); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { TA.dictationPage.player.loopActive = false; });
  near(await stopped(), 5.15, 'tắt lặp');
});

test('màn Đánh dấu câu: tệp chạy tự do, không dừng ở cuối câu', async (t) => {
  if (!b) return t.skip('không có Chromium');
  await p.evaluate(() => { TA.dictationPage.run = null; location.hash = '#/dictation'; });
  await p.waitForTimeout(500);
  await p.evaluate(() => { location.hash = '#/dictation/dt_dung'; });
  await p.locator('[data-action="mark"]').click();
  await p.locator('[data-action="mark-start"]').click();
  await p.waitForFunction(() => TA.dictationPage.player.el.currentTime > 2.6, null, { timeout: 5000 });
  assert.equal((await at()).paused, false);
});
