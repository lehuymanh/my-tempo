/**
 * Dùng chung cho các test khung-chung cần trình duyệt thật (Chromium của Playwright): mở trang thử, nạp tệp js/css thật.
 * Không có Playwright hoặc Chromium thì `open()` trả null và test tự bỏ qua (CI không cài trình duyệt vẫn xanh).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const CHROME = [process.env.NHIP_TEST_CHROMIUM, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'].filter(Boolean).find((p) => fs.existsSync(p));
// Máy riêng: đặt NHIP_TEST_CHROMIUM (tệp chạy) và NHIP_TEST_PLAYWRIGHT (thư mục node_modules có playwright) để chạy được các test này
const PW = [process.env.NHIP_TEST_PLAYWRIGHT, '/opt/node-tools/node_modules/', ROOT + '/node_modules/'].filter(Boolean).map((p) => p.replace(/[\\/]*$/, '/')).find((p) => fs.existsSync(path.join(p, 'playwright')));

/** → { browser, page(size) , close() } hoặc null khi không có trình duyệt. */
export async function open() {
  if (!CHROME || !PW) return null;
  try {
    const { chromium } = createRequire(PW)('playwright');
    const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-features=AutofillAiWalletPrivatePasses'] });
    return {
      browser,
      async page(size = { width: 1000, height: 700 }) { return browser.newPage({ viewport: size }); },
      close: () => browser.close(),
    };
  } catch { return null; }
}

/** Trang trống đã nạp focus-keep.js với router giả (focusKey, findByKey chép đúng cách của js/core/router.js). */
export async function keepPage(b, bodyHtml) {
  const p = await b.page();
  await p.setContent(`<body><main id="app-main">${bodyHtml}</main></body>`);
  await p.evaluate(() => {
    window.TA = { router: { current: { path: '/x' },
      focusKey(el, scope) {
        if (!el || !scope || el === scope || !scope.contains(el)) return null;
        const attrs = [...el.attributes].filter((a) => a.name === 'id' || a.name === 'name' || a.name === 'href' || (a.name.startsWith('data-') && a.name !== 'data-autofocus'));
        if (!attrs.length) return null;
        const sel = el.localName + attrs.map((a) => `[${a.name}="${a.value}"]`).join('');
        return { sel, i: Math.max(0, [...scope.querySelectorAll(sel)].indexOf(el)), start: null, end: null };
      },
      findByKey(k, s) { return k && s ? s.querySelectorAll(k.sel)[k.i] || null : null; } } };
  });
  await p.addScriptTag({ content: read('js/core/focus-keep.js') });
  return p;
}
