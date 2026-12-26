/**
 * Chuyển động & bố cục dùng chung (css/base.css, css/components.css, js/core/router.js, js/core/motion.js):
 * - đổi trang, Back, vẽ lại: về đúng chỗ ngay, không trượt (html không để scroll-behavior: smooth);
 * - cuộn do người học bấm trong trang chỉ trượt khi chuyển động không Tắt và hệ điều hành không giảm chuyển động;
 * - toast, panel trong phòng luyện đứng yên; đồng hồ đếm dùng phông đơn cách; bảng thẻ thành danh sách khi cửa sổ hẹp.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { open } from './khung-chung-trinh-duyet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function motion({ mode, os = false } = {}) {
  const window = { matchMedia: () => ({ matches: os }) };
  const ctx = vm.createContext({ window, document: undefined, localStorage: { getItem: () => null, setItem() {} }, console });
  vm.runInContext(read('js/core/namespace.js'), ctx);
  vm.runInContext(read('js/core/motion.js'), ctx);
  if (mode) window.TA.motion.apply(mode);
  return window.TA.motion;
}

test('TA.motion.scrollBehavior: smooth khi Đầy đủ hoặc Nhẹ, auto khi Tắt hoặc hệ điều hành giảm chuyển động', () => {
  assert.equal(motion({ mode: 'full' }).scrollBehavior(), 'smooth');
  assert.equal(motion({ mode: 'subtle' }).scrollBehavior(), 'smooth');
  assert.equal(motion({ mode: 'off' }).scrollBehavior(), 'auto');
  assert.equal(motion({ mode: 'full', os: true }).scrollBehavior(), 'auto');
});

test('html không cuộn mượt cả trang: đổi trang, Back, vẽ lại và phím Tab về chỗ ngay', () => {
  const css = noComments(read('css/base.css'));
  const html = css.match(/(^|\n)html\s*\{[^}]*\}/)[0];
  assert.doesNotMatch(html, /scroll-behavior\s*:\s*smooth/);
});

test('mọi chỗ truyền behavior smooth tường minh phải qua TA.motion.scrollBehavior()', () => {
  for (const f of ['js/core/router.js', 'js/features/shared/forms.js', 'js/features/visual-dict.js', 'js/features/sw-review.js']) {
    assert.doesNotMatch(noComments(read(f)), /behavior:\s*'smooth'/, f);
  }
  const router = read('js/core/router.js');
  assert.match(router, /t\.scrollIntoView\(\{ block: 'start', behavior: scrollBehavior\(\) \}\)/, 'liên kết mục lục trong trang vẫn trượt khi được phép');
  assert.match(router, /getElementById\(anchor\)\?\.scrollIntoView\(\{ behavior: sameRoute \? scrollBehavior\(\) : 'auto'/, 'mốc cùng trang trượt khi được phép; sau khi đổi trang tới ngay');
  assert.match(read('js/features/shared/forms.js'), /scrollIntoView\(\{ behavior: TA\.motion/);
});

test('toast và panel trong phòng luyện, phòng thi đứng yên; đồng hồ đếm dùng phông đơn cách', () => {
  const comp = noComments(read('css/components.css'));
  assert.match(comp, /body:has\(\.exam\.is-running, \.sw-room\) \.toast[^{]*\{[^}]*transition:\s*none/);
  assert.match(comp, /body:has\(\.exam\.is-running, \.sw-room\) \.panel[^{]*\{[^}]*transition:\s*none/);
  const base = noComments(read('css/base.css'));
  assert.match(base, /\[data-timer\][^{]*\{[^}]*font-family:\s*var\(--font-mono\)/);
});

test('bảng thẻ: khối @media của .table--cards chạy tới 1040 px, không còn 640 px', () => {
  const comp = noComments(read('css/components.css'));
  const m = comp.match(/@media \(max-width: (\d+)px\) \{\s*\.table\.table--cards, \.table--cards tbody/);
  assert.ok(m, 'phải còn khối bảng thẻ');
  assert.equal(m[1], '1040');
});

test('trình duyệt: toast trong phòng luyện không có chuyển động, bảng thẻ vừa khung ở 854 px, đồng hồ không đổi bề rộng', async (t) => {
  const b = await open();
  if (!b) { t.skip('không có Chromium'); return; }
  try {
    const p = await b.page({ width: 854, height: 700 });
    await p.setContent(`<body><div class="sw-room"></div><div class="toasts"></div>
      <div class="table-wrap"><table class="table table--cards"><thead><tr><th>Ngày</th><th>Bài</th><th>Thời gian</th><th></th></tr></thead>
      <tbody><tr><td data-label="Ngày">2026-01-01</td><td class="td-main">Bài tập dài dòng dài dòng dài dòng dài dòng</td><td data-label="Thời gian">12 phút</td><td class="td-act"><button class="btn btn--primary">Vào phòng thi</button></td></tr></tbody></table></div>
      <span data-timer id="t">0:00</span></body>`);
    await p.addStyleTag({ content: `:root{--dur-2:220ms;--ease-out:ease-out;--sp-1:4px;--sp-2:8px;--sp-3:12px;--sp-6:24px;--font-mono:monospace;--font-sans:sans-serif}` });
    for (const f of ['css/base.css', 'css/components.css']) await p.addStyleTag({ content: read(f) });
    const r = await p.evaluate(async () => {
      const el = document.createElement('div');
      el.className = 'toast toast--ok'; el.textContent = 'x';
      document.querySelector('.toasts').appendChild(el);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const w = document.querySelector('.table-wrap');
      return { anims: el.getAnimations().length, trans: getComputedStyle(el).transitionDuration, wrap: [w.clientWidth, w.scrollWidth], font: getComputedStyle(document.getElementById('t')).fontFamily };
    });
    assert.equal(r.anims, 0);
    assert.match(r.trans, /^0s$/);
    assert.ok(r.wrap[1] <= r.wrap[0] + 1, `bảng thẻ không tràn: ${r.wrap}`);
    assert.match(r.font, /monospace/);
  } finally { await b.close(); }
});
