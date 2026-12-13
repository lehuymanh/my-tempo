/**
 * Kiểm thử hợp đồng Chuyển động & Giao diện v7-5 (L3, L4, L5):
 * - boot.js: áp data-motion từ localStorage trước lần vẽ đầu
 * - motion.js: LEVELS = ['full','subtle','off'], apply(), level(), isFull(), reduced(),
 *              countUp() chỉ rAF khi isFull() & huỷ _countRaf cũ, stagger() chỉ gắn .motion-in khi isFull()
 * - app.js: đồng bộ TA.motion.apply(settings.motion) lúc boot và store:change
 * - router.js: View Transitions khi chuyển route thật & !reduced(), tuyệt đối tắt ở phòng thi/Speaking/Writing (Q4)
 * - ui.js: toast hover-pause (tạm dừng khi hover/focus, tiếp tục phần còn lại khi rời)
 * - CSS L4: --media-bg đồng nhất 3 khối, @font-face size-adjust, scaleX(var(--pct)), 3 mức data-motion,
 *           hit-area .sw-mk-tl-handle >= 24px, safe-area-inset-bottom, @media print, 100dvh, touch-action, overscroll-behavior, mw-pop-in
 * - Features L5: settings.js mục Chuyển động, views.js --pct, review.js mouse-only flip,
 *                dashboard.js / sw-review.js / sw-writing-review.js countUp có điều kiện ctx.animate && TA.motion.isFull()
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function makeClock() {
  let now = 1000;
  let nextId = 1;
  const timers = new Map();
  const rafs = new Map();
  const setTimeoutFn = (fn, ms = 0) => {
    const id = nextId++;
    timers.set(id, { id, fn, at: now + Math.max(0, Number(ms) || 0), ms: Number(ms) || 0 });
    return id;
  };
  const clearTimeoutFn = (id) => { timers.delete(id); };
  const raf = (fn) => {
    const id = nextId++;
    rafs.set(id, fn);
    return id;
  };
  const cancelRaf = (id) => { rafs.delete(id); };
  const stepRaf = (dt = 16) => {
    now += dt;
    const batch = [...rafs.entries()];
    rafs.clear();
    for (const [, fn] of batch) fn(now);
  };
  const advance = (dt) => {
    const target = now + dt;
    while (true) {
      let earliest = null;
      for (const t of timers.values()) {
        if (t.at <= target && (!earliest || t.at < earliest.at)) earliest = t;
      }
      if (!earliest) break;
      timers.delete(earliest.id);
      now = earliest.at;
      earliest.fn();
    }
    now = target;
  };
  return {
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    requestAnimationFrame: raf,
    cancelAnimationFrame: cancelRaf,
    stepRaf,
    advance,
    pendingTimers: () => [...timers.values()],
    pendingRafs: () => rafs.size,
    now: () => now,
  };
}

// ============================================================================
// 1. boot.js: áp data-motion từ localStorage trước lần vẽ đầu
// ============================================================================

test('v7-5.1 boot.js: đọc nhip-toeic:motion và gắn data-motion lên <html> trước lần vẽ đầu', () => {
  for (const mode of ['full', 'subtle', 'off']) {
    const attrs = {};
    const doc = {
      documentElement: {
        setAttribute: (k, v) => { attrs[k] = String(v); },
        removeAttribute: (k) => { delete attrs[k]; },
      },
      getElementById: () => null,
    };
    const ctx = vm.createContext({
      document: doc,
      localStorage: { getItem: (k) => (k === 'nhip-toeic:motion' ? mode : null) },
    });
    vm.runInContext(read('js/boot.js'), ctx, { filename: 'js/boot.js' });
    assert.equal(attrs['data-motion'], mode, `boot.js phải áp data-motion="${mode}"`);
  }
});

// ============================================================================
// 2. motion.js: 3 mức motion, countUp có rAF + huỷ _countRaf, stagger chỉ ở full
// ============================================================================

test('v7-5.2 motion.js: LEVELS, apply(), level(), isFull(), reduced(), countUp() & stagger()', () => {
  const clock = makeClock();
  let prefersReduced = false;
  const attrs = {};
  const ls = new Map();
  const doc = {
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] || null,
      removeAttribute: (k) => { delete attrs[k]; },
    },
  };
  const win = {
    document: doc,
    matchMedia: () => ({ matches: prefersReduced }),
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
    },
    performance: { now: () => clock.now() },
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
  };
  const ctx = vm.createContext({
    window: win, document: doc, localStorage: win.localStorage,
    performance: win.performance,
    requestAnimationFrame: clock.requestAnimationFrame,
    cancelAnimationFrame: clock.cancelAnimationFrame,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    console, Date, Math, Number, String, Array, Object,
  });
  vm.runInContext(read('js/core/namespace.js'), ctx, { filename: 'js/core/namespace.js' });
  vm.runInContext(read('js/core/motion.js'), ctx, { filename: 'js/core/motion.js' });

  const M = win.TA.motion;
  assert.deepEqual([...M.LEVELS], ['full', 'subtle', 'off'], 'TA.motion.LEVELS phải là [full, subtle, off]');
  assert.equal(typeof M.apply, 'function');
  assert.equal(typeof M.level, 'function');
  assert.equal(typeof M.isFull, 'function');

  M.apply('full');
  assert.equal(attrs['data-motion'], 'full');
  assert.equal(ls.get('nhip-toeic:motion'), 'full');
  assert.equal(M.level(), 'full');
  assert.equal(M.isFull(), true);
  assert.equal(M.reduced(), false);

  M.apply('subtle');
  assert.equal(attrs['data-motion'], 'subtle');
  assert.equal(M.level(), 'subtle');
  assert.equal(M.isFull(), false);
  assert.equal(M.reduced(), false);

  M.apply('off');
  assert.equal(attrs['data-motion'], 'off');
  assert.equal(M.level(), 'off');
  assert.equal(M.isFull(), false);
  assert.equal(M.reduced(), true);

  // OS prefers-reduced-motion luôn thắng về 'off'
  M.apply('full');
  prefersReduced = true;
  assert.equal(M.level(), 'off', 'prefers-reduced-motion: reduce phải đưa level() về off');
  assert.equal(M.reduced(), true);
  assert.equal(M.isFull(), false);
  prefersReduced = false;

  // countUp: chỉ rAF khi isFull(); gọi lần 2 huỷ _countRaf cũ; subtle/off gán thẳng số cuối
  const el = { textContent: '', isConnected: true };
  M.apply('subtle');
  M.countUp(el, 150, { duration: 220, suffix: '%' });
  assert.equal(el.textContent, '150%', 'ở mức subtle, countUp phải gán thẳng số cuối không chạy rAF');
  assert.equal(clock.pendingRafs(), 0);

  M.apply('full');
  M.countUp(el, 100, { duration: 200 });
  assert.equal(clock.pendingRafs(), 1, 'ở mức full, countUp lên lịch rAF');
  M.countUp(el, 200, { duration: 200 });
  assert.equal(clock.pendingRafs(), 1, 'gọi countUp lần 2 phải huỷ _countRaf cũ để không chạy chồng 2 rAF');
  clock.stepRaf(250);
  assert.equal(el.textContent, '200');

  // stagger: chỉ gắn .motion-in khi isFull()
  const makeItem = () => {
    const cls = new Set();
    const props = {};
    return {
      cls, props,
      style: { setProperty: (k, v) => { props[k] = v; } },
      classList: { add: (x) => cls.add(x) },
    };
  };
  const itemsSubtle = [makeItem(), makeItem()];
  M.apply('subtle');
  M.stagger({ querySelectorAll: () => itemsSubtle }, '.item');
  assert.equal(itemsSubtle[0].cls.has('motion-in'), false, 'stagger không gắn .motion-in ở mức subtle');

  const itemsFull = [makeItem(), makeItem()];
  M.apply('full');
  M.stagger({ querySelectorAll: () => itemsFull }, '.item');
  assert.equal(itemsFull[0].cls.has('motion-in'), true, 'stagger gắn .motion-in ở mức full');
});

// ============================================================================
// 3. app.js & router.js (View Transitions + Q4 guard)
// ============================================================================

test('v7-5.3 app.js & router.js: áp settings.motion lúc boot/store:change; View Transitions tắt ở phòng thi và SW (Q4)', () => {
  const appSrc = read('js/app.js');
  assert.match(appSrc, /TA\.motion\??\.apply\s*\(/, 'app.js phải gọi TA.motion.apply(...) theo settings.motion');

  const routerSrc = read('js/core/router.js');
  assert.match(routerSrc, /startViewTransition/, 'router.js phải hỗ trợ document.startViewTransition');
  assert.match(routerSrc, /exam|sw-speaking-practice|sw-writing-practice|focus/, 'router.js phải loại trừ phòng thi / Speaking / Writing khỏi View Transitions (Q4)');
});

// ============================================================================
// 4. ui.js: toast hover-pause
// ============================================================================

test('v7-5.4 ui.js: toast tạm dừng bộ đếm ẩn khi hover/focus và tiếp tục thời gian còn lại khi rời', () => {
  const clock = makeClock();
  const makeEl = (tag) => {
    const listeners = {};
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      children: [],
      parentNode: null,
      attrs: {},
      classList: { add: (x) => cls.add(x), remove: (x) => cls.delete(x), contains: (x) => cls.has(x) },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); this.parentNode = null; },
      addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
      removeEventListener(ev, fn) { listeners[ev] = (listeners[ev] || []).filter((f) => f !== fn); },
      fire(ev) { for (const fn of [...(listeners[ev] || [])]) fn({ type: ev, target: el }); },
      querySelector: () => null,
      querySelectorAll: () => [],
      set innerHTML(v) { this._html = v; },
      get innerHTML() { return this._html || ''; },
      set textContent(v) { this._text = v; },
    };
    return el;
  };
  const body = makeEl('body');
  const toastsBox = makeEl('div');
  toastsBox.id = 'toasts';
  body.appendChild(toastsBox);
  const doc = {
    body,
    documentElement: body,
    activeElement: body,
    createElement: makeEl,
    getElementById: (id) => (id === 'toasts' ? toastsBox : null),
    querySelector: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const win = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window: win, document: doc, console, Intl, Date: class extends Date { static now() { return clock.now(); } },
    Math, JSON, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  win.TA.h.toElement = () => makeEl('div');
  vm.runInContext(read('js/core/ui.js'), ctx, { filename: 'js/core/ui.js' });

  win.TA.ui.toast('Đang thử hover-pause', { timeout: 2000 });
  const hostEl = body.children.find((c) => c.className === 'toasts') || toastsBox;
  const toastEl = hostEl.children[0];
  assert.ok(toastEl, 'toast được gắn vào vùng .toasts');

  // Chạy 1000ms rồi di chuột vào: phải dừng hẹn giờ ẩn
  clock.advance(1000);
  toastEl.fire('mouseenter');
  clock.advance(5000);
  assert.equal(toastEl.classList.contains('is-leaving'), false, 'khi đang hover, toast không được tự ẩn dù quá timeout ban đầu');

  // Rời chuột: sau ~1000ms còn lại mới bắt đầu ẩn
  toastEl.fire('mouseleave');
  clock.advance(500);
  assert.equal(toastEl.classList.contains('is-leaving'), false, 'chưa hết thời gian còn lại sau khi rời chuột');
  clock.advance(700);
  assert.equal(toastEl.classList.contains('is-leaving'), true, 'hết thời gian còn lại sau khi rời chuột thì toast ẩn');
});

// ============================================================================
// 5. CSS L4: --media-bg, @font-face size-adjust, scaleX(--pct), 3 mức motion, mobile-native
// ============================================================================

test('v7-5.5 CSS L4: --media-bg đồng nhất, @font-face size-adjust, scaleX(var(--pct)), 3 mức data-motion, mobile-native & print', () => {
  const tokens = stripComments(read('css/tokens.css'));
  const rootMatch = /:root\s*\{([\s\S]*?)\n\}/.exec(tokens);
  const darkAttr = /:root\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/.exec(tokens);
  const darkMedia = /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root:not\(\[data-theme="light"\]\)\s*\{([\s\S]*?)\n\s*\}\s*\n\}/.exec(tokens);
  assert.ok(rootMatch && darkAttr && darkMedia, 'css/tokens.css có đủ 3 khối token');

  const getVar = (block, name) => {
    const m = new RegExp(`${name}:\\s*([^;]+);`).exec(block);
    return m ? m[1].trim() : null;
  };
  const mLight = getVar(rootMatch[1], '--media-bg');
  const mDarkAttr = getVar(darkAttr[1], '--media-bg');
  const mDarkMedia = getVar(darkMedia[1], '--media-bg');
  assert.ok(mLight, 'css/tokens.css :root phải khai báo --media-bg');
  assert.equal(mDarkAttr, mLight, '--media-bg ở :root[data-theme="dark"] phải khớp');
  assert.equal(mDarkMedia, mLight, '--media-bg ở @media prefers-color-scheme: dark phải khớp');
  assert.match(tokens, /@font-face[\s\S]*?size-adjust:/i, 'css/tokens.css phải có @font-face fallback với size-adjust giảm CLS');

  const swCss = stripComments(read('css/sw.css'));
  const dictCss = stripComments(read('css/dictation.css'));
  assert.match(swCss, /var\(--media-bg\)/, 'css/sw.css phải dùng var(--media-bg)');
  assert.match(dictCss, /var\(--media-bg\)/, 'css/dictation.css phải dùng var(--media-bg)');
  assert.match(swCss, /safe-area-inset-bottom/, 'css/sw.css phải hỗ trợ safe-area-inset-bottom');
  assert.match(swCss, /@media\s+print\b/, 'css/sw.css phải có @media print');

  const compCss = stripComments(read('css/components.css'));
  const pagesCss = stripComments(read('css/pages.css'));
  const baseCss = stripComments(read('css/base.css'));
  const mwCss = stripComments(read('css/mw.css'));
  const allCss = [baseCss, compCss, pagesCss, swCss, dictCss, mwCss].join('\n');

  assert.match(compCss, /\.meter\s*>\s*span[\s\S]{0,300}scaleX\(var\(--pct/i, 'css/components.css .meter > span phải dùng scaleX(var(--pct...))');
  assert.match(pagesCss, /\.bar-row__fill[\s\S]{0,300}scaleX\(var\(--pct/i, 'css/pages.css .bar-row__fill phải dùng scaleX(var(--pct...))');
  assert.match(mwCss, /scale\(0\.92\)/, 'css/mw.css mw-pop-in phải dùng scale(0.92) -> scale(1)');
  assert.match(allCss, /data-motion=["']off["']/, 'CSS phải có quy tắc cho [data-motion="off"]');
  assert.match(allCss, /data-motion=["']subtle["']/, 'CSS phải có quy tắc cho [data-motion="subtle"]');
  assert.match(allCss, /100dvh/, 'CSS phải dùng 100dvh kèm fallback 100vh');
  assert.match(allCss, /touch-action:\s*manipulation/, 'CSS phải có touch-action: manipulation');
  assert.match(allCss, /overscroll-behavior:\s*contain/, 'CSS phải có overscroll-behavior: contain');
});

// ============================================================================
// 6. Features L5: settings.js, views.js, review.js, countUp có điều kiện
// ============================================================================

test('v7-5.6 Features L5: settings.js mục Chuyển động, views.js --pct, review.js mouse-only flip, countUp có điều kiện', () => {
  const settings = read('js/features/settings.js');
  assert.match(settings, /Chuyển động/, 'settings.js phải có mục Chuyển động');
  assert.match(settings, /settings\.motion/, 'settings.js phải đọc/ghi settings.motion');
  assert.match(settings, /TA\.motion\??\.apply\s*\(/, 'settings.js phải gọi TA.motion.apply(...) khi đổi mức chuyển động');

  const views = read('js/features/shared/views.js');
  assert.match(views, /--pct:/, 'views.js meter()/partBars() phải xuất style="--pct:..." khớp scaleX');

  const review = read('js/features/review.js');
  assert.match(review, /flash--flip/, 'review.js phải dùng lớp .flash--flip cho hiệu ứng lật thẻ bằng chuột');

  for (const rel of ['js/features/dashboard.js', 'js/features/sw-review.js', 'js/features/sw-writing-review.js']) {
    const src = read(rel);
    assert.match(src, /TA\.motion\.countUp\s*\(/, `${rel} phải nối TA.motion.countUp(...) theo v7-5`);
    assert.match(src, /isFull\s*\(\)|animate/, `${rel} phải bảo vệ countUp bằng điều kiện ctx.animate / TA.motion.isFull()`);
  }
});
