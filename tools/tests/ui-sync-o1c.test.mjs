/**
 * O1c — Chuyển động mượt, vá điều hướng tại chỗ, đồng bộ đa tab/SSE, bảo vệ form chưa lưu & hướng dẫn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const CORE_BASE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js',
  'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/dict.js', 'js/domain/sw.js', 'js/domain/principles.js',
];

function mkClassList() {
  const s = new Set();
  return {
    add: (...xs) => xs.forEach((x) => s.add(x)),
    remove: (...xs) => xs.forEach((x) => s.delete(x)),
    toggle: (x, f) => (f == null ? (s.has(x) ? s.delete(x) : s.add(x)) : (f ? s.add(x) : s.delete(x)), s.has(x)),
    contains: (x) => s.has(x),
  };
}

function createDomNode(tag = 'div') {
  const listeners = new Map();
  const children = [];
  let _inner = '';
  const el = {
    tagName: tag.toUpperCase(),
    localName: tag.toLowerCase(),
    nodeType: 1,
    id: '',
    className: '',
    hidden: false,
    disabled: false,
    textContent: '',
    dataset: {},
    attributes: [],
    attrs: {},
    parentElement: null,
    style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
    classList: mkClassList(),
    isConnected: true,
    children,
    get firstElementChild() { return children[0] || { style: {}, querySelector: () => null, querySelectorAll: () => [] }; },
    get innerHTML() { return _inner; },
    set innerHTML(v) {
      _inner = String(v);
      children.length = 0;
      const re = /<(a|button)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
      let m;
      while ((m = re.exec(_inner))) {
        const c = createDomNode(m[1]);
        const attrs = m[2] || '';
        const dm = attrs.match(/data-nav-id="([^"]+)"/);
        if (dm) c.dataset.navId = dm[1];
        if (attrs.includes('data-more-sheet')) c.dataset.moreSheet = '';
        if (attrs.includes('aria-current="page"')) c.attrs['aria-current'] = 'page';
        c.textContent = m[3].replace(/<[^>]+>/g, '');
        c.parentElement = el;
        children.push(c);
      }
      if (!children.length && _inner.trim()) {
        const d = createDomNode('div');
        d.textContent = _inner;
        d.parentElement = el;
        children.push(d);
      }
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parentElement = el; children.push(c); return c; },
    append(...xs) { xs.forEach((c) => el.appendChild(c)); },
    contains(x) { return x === el || children.some((c) => c === x || c.contains(x)); },
    matches(sel) {
      if (sel.startsWith('.')) return el.className.split(/\s+/).includes(sel.slice(1));
      if (sel.startsWith('#')) return el.id === sel.slice(1);
      const dm = sel.match(/^\[data-nav-id="([^"]+)"\]$/);
      if (dm) return el.dataset.navId === dm[1];
      if (sel === '[data-more-sheet]') return 'moreSheet' in el.dataset;
      if (sel === '.nav-link__badge') return el.className.split(/\s+/).includes('nav-link__badge');
      return sel.split(',').some((p) => p.trim().toLowerCase() === el.localName);
    },
    querySelector(sel) {
      for (const c of children) {
        if (c.matches(sel)) return c;
        const hit = c.querySelector(sel);
        if (hit) return hit;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      for (const c of children) {
        if (c.matches(sel)) out.push(c);
        out.push(...c.querySelectorAll(sel));
      }
      return out;
    },
    closest(sel) {
      const parts = sel.split(',').map((s) => s.trim());
      for (const p of parts) if (el.matches(p)) return el;
      return el.parentElement ? el.parentElement.closest(sel) : null;
    },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = listeners.get(t) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
    dispatch(t, ev = {}) { for (const fn of listeners.get(t) || []) fn({ target: el, preventDefault() {}, ...ev }); },
    focus() {},
    remove() { el.isConnected = false; },
  };
  return el;
}

function loadCtx(files = [...CORE_BASE, ...DOMAIN], opts = {}) {
  const byId = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mainNav = createDomNode('nav'); mainNav.id = 'main-nav';
  const tabbar = createDomNode('nav'); tabbar.id = 'tabbar';
  const brandMark = createDomNode('span'); brandMark.id = 'brand-mark';
  const saveState = createDomNode('span'); saveState.id = 'save-state'; saveState.dataset.state = 'idle';
  const saveLabel = createDomNode('span'); saveLabel.className = 'save-state__label'; saveLabel.textContent = 'Lưu trên máy';
  saveState.appendChild(saveLabel);
  const appMain = createDomNode('main'); appMain.id = 'app-main';
  for (const el of [mainNav, tabbar, brandMark, saveState, appMain]) byId.set(el.id, el);

  let _hash = opts.hash || '#/';
  const location = {
    get hash() { return _hash; },
    set hash(v) {
      const next = String(v).startsWith('#') ? String(v) : `#${v}`;
      if (_hash === next) return;
      _hash = next;
      if (winListeners.has('hashchange')) queueMicrotask(() => window.dispatch('hashchange'));
    },
    protocol: 'file:',
    pathname: '/nhip/index.html',
  };
  const window = {
    innerWidth: 1366, innerHeight: 768, scrollY: 0, scrollTo() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false }),
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    dispatch(t, ev = {}) { for (const fn of winListeners.get(t) || []) fn(ev); },
  };
  const body = createDomNode('body');
  const document = {
    title: '',
    visibilityState: 'visible',
    documentElement: { setAttribute() {}, removeAttribute() {}, classList: mkClassList() },
    head: createDomNode('head'),
    body,
    activeElement: body,
    createElement: (t) => createDomNode(t),
    getElementById: (id) => byId.get(id) || null,
    querySelector: (sel) => {
      if (sel.startsWith('#')) return byId.get(sel.slice(1)) || null;
      return appMain.querySelector(sel) || mainNav.querySelector(sel) || tabbar.querySelector(sel);
    },
    querySelectorAll: (sel) => [...mainNav.querySelectorAll(sel), ...tabbar.querySelectorAll(sel), ...appMain.querySelectorAll(sel)],
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = docListeners.get(t) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
  };
  const confirmCalls = [];
  const ctx = vm.createContext({
    window, document, location, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    requestAnimationFrame: (fn) => fn(Date.now() + 500),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    history: { replaceState(_a, _b, u) { _hash = String(u).startsWith('#') ? String(u) : `#${u}`; } },
    confirm: (msg) => { confirmCalls.push(msg); return true; },
    ...(opts.globals || {}),
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return { TA: window.TA, ctx, window, document, location, mainNav, tabbar, saveState, saveLabel, appMain, confirmCalls };
}

test('router.js: confirmLeave chuẩn hoá chuỗi & object, cấp ctx.animate, và bảo vệ form chưa lưu khi đồng bộ ngoài', async () => {
  const { TA, location, appMain } = loadCtx();
  const confirms = [];
  const toasts = [];
  TA.ui.confirm = async (opts) => { confirms.push(opts); return false; };
  TA.ui.toast = (msg, opts) => { toasts.push({ msg, opts }); };
  TA.store.get = () => TA.store.defaults();

  let renders = 0;
  let dirty = false;
  let useObjectGuard = true;
  const animSeen = [];
  let savedCtx = null;

  TA.registry.page({
    id: 'edit', path: '/edit', title: 'Sửa',
    render: () => { renders += 1; return TA.h.html`<p>Edit #${renders}</p>`; },
    mount(_root, ctx) {
      savedCtx = ctx;
      animSeen.push(ctx.animate);
      ctx.guard(() => (dirty ? (useObjectGuard
        ? { title: 'Chưa lưu nội dung', message: 'Nội dung đang dở.', confirmLabel: 'Rời trang' }
        : 'Bạn đang nhập dở.') : false));
    },
  });
  TA.registry.page({
    id: 'other', path: '/other', title: 'Khác',
    render: () => TA.h.html`<p>Other</p>`,
    mount(_r, ctx) { animSeen.push(ctx.animate); },
  });

  location.hash = '#/edit';
  TA.router.start(appMain);
  assert.deepEqual(animSeen, [true]);

  // rerender() và replace trên cùng route → ctx.animate = false
  savedCtx.rerender();
  savedCtx.setQuery({ q: 'hi' });
  assert.deepEqual(animSeen, [true, false, false]);

  // Bật dirty → external sync KHÔNG được vẽ đè form đang soạn, chỉ phát nav:sync và báo toast 1 lần
  dirty = true;
  let navSyncs = 0;
  TA.bus.on('nav:sync', () => { navSyncs += 1; });
  TA.bus.emit('store:change', { reason: 'external' });
  TA.bus.emit('store:change', { reason: 'external' });
  assert.equal(renders, 3, 'Không vẽ lại làm mất chữ khi đang dirty');
  assert.equal(navSyncs, 2);
  assert.equal(toasts.length, 1);

  // Điều hướng khi đang dirty: guard dạng object và dạng chuỗi đều chuẩn hoá đẹp, không [object Object]
  TA.router.navigate('/other');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(confirms[0].title, 'Chưa lưu nội dung');
  assert.equal(confirms[0].message, 'Nội dung đang dở.');
  assert.equal(confirms[0].confirmLabel, 'Rời trang');
  assert.doesNotMatch(String(confirms[0].message), /\[object Object\]/);

  useObjectGuard = false;
  TA.router.navigate('/other');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(confirms[1].title, 'Rời trang này?');
  assert.equal(confirms[1].message, 'Bạn đang nhập dở.');

  // Lưu xong (dirty = false) → external sync và chuyển trang chạy bình thường với ctx.animate = true
  dirty = false;
  TA.bus.emit('store:change', { reason: 'external' });
  assert.equal(renders, 4);
  assert.equal(animSeen[3], false);

  TA.ui.confirm = async () => true;
  TA.router.navigate('/other');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(animSeen[4], true, 'Đổi sang trang khác thì ctx.animate = true');
});

test('dashboard.js & progress.js: hợp đồng v7-5 — animate=false và mức subtle/off không chạy stagger/countUp; animate=true + motion=full chạy ở Trang chủ', () => {
  const { TA } = loadCtx([...CORE_BASE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/dashboard.js', 'js/features/progress.js']);
  const s = TA.store.defaults();
  TA.vocab.add(s, { word: 'schedule', meaning: 'lịch trình', date: TA.util.todayISO() });
  TA.exercises.add(s, { title: 'Mock', kind: 'mock', scope: 'full', listening: 350, reading: 340, status: 'done', date: TA.util.todayISO(), doneAt: TA.util.todayISO() });

  const calls = { stagger: [], countUp: [] };
  TA.motion.stagger = (_root, sel) => calls.stagger.push(sel);
  TA.motion.countUp = (_el, v) => calls.countUp.push(v);

  const dash = TA.registry.pages().find((p) => p.id === 'home');
  const dashHtml = String(dash.render({ state: s, query: {} }));
  assert.match(dashHtml, /data-count-score="690"/);

  const fakeEl = { dataset: { countScore: '690' }, textContent: '690' };
  const fakeRoot = {
    querySelector: (sel) => (sel === '[data-count-score]' ? fakeEl : null),
    querySelectorAll: () => [],
  };
  const noopCtx = { state: s, query: {}, on() {}, cleanup() {}, guard() {}, rerender() {} };

  TA.motion.apply('full');
  dash.mount(fakeRoot, { ...noopCtx, animate: false });
  assert.deepEqual(calls, { stagger: [], countUp: [] }, 'animate=false không chạy stagger/countUp');

  for (const mode of ['subtle', 'off']) {
    TA.motion.apply(mode);
    dash.mount(fakeRoot, { ...noopCtx, animate: true });
    assert.deepEqual(clone(calls), { stagger: [], countUp: [] }, `motion=${mode} không chạy stagger/countUp dù animate=true`);
  }

  TA.motion.apply('full');
  dash.mount(fakeRoot, { ...noopCtx, animate: true });
  assert.deepEqual(clone(calls), { stagger: ['[data-widget]'], countUp: [690] }, 'animate=true + motion=full chạy stagger và countUp tại Trang chủ');

  calls.stagger.length = 0;
  const prog = TA.registry.pages().find((p) => p.id === 'progress');
  TA.viz = { line: () => () => {}, heatmap: () => () => {}, bindTips() {} };
  prog.mount(fakeRoot, { ...noopCtx, animate: false });
  assert.deepEqual(calls.stagger, [], 'animate=false không chạy stagger ở Tiến độ');
  prog.mount(fakeRoot, { ...noopCtx, animate: true });
  assert.deepEqual(calls.stagger, [], 'animate=true cũng không chạy stagger lặp ở Tiến độ');
});

test('app.js, store.js & remote.js: vá nav tại chỗ, xung nhịp badge, pill #save-state & đồng bộ theme đa tab', async () => {
  const { TA, ctx, document, location, mainNav, saveState, saveLabel } = loadCtx([
    ...CORE_BASE, 'js/core/charts.js', ...DOMAIN,
    'js/features/shared/nav.js', 'js/features/shared/views.js', 'js/features/shared/forms.js',
    'js/features/dashboard.js', 'js/features/review.js', 'js/features/vocab.js',
    'js/features/notes.js', 'js/features/practice.js', 'js/features/progress.js',
    'js/features/settings.js', 'js/app.js',
  ]);
  await new Promise((r) => setTimeout(r, 30));

  const themes = [];
  TA.theme.apply = (t) => themes.push(t);
  const pulses = [];
  const origPulse = TA.motion.pulse;
  TA.motion.pulse = (el, ...rest) => { pulses.push(el.textContent); return origPulse(el, ...rest); };

  const s = TA.store.defaults();
  const today = TA.util.todayISO();
  TA.vocab.add(s, { word: 'confirm', meaning: 'xác nhận', date: today });
  TA.storage.main = { name: 'localStorage', key: 'test', load: async () => clone(s), save: async () => {} };
  TA.storage.files = { all: async () => [], restore: async () => {} };

  location.hash = '#/';
  await TA.store.init();
  TA.theme.apply(TA.store.get().settings.theme);

  TA.store.adopt(clone(s), 'external');
  await new Promise((r) => setTimeout(r, 10));

  // v8-5: thanh trên cùng là các nhóm; số thẻ cần ôn hiện ở nhóm Luyện
  const homeAnchor = mainNav.querySelector('[data-nav-id="hom-nay"]');
  const revAnchor = mainNav.querySelector('[data-nav-id="luyen"]');
  assert.ok(homeAnchor && revAnchor);
  assert.equal(revAnchor.querySelector('.nav-link__badge').textContent, '1');

  // Đổi dữ liệu tăng từ mới → giữ NGUYÊN node <a>, chỉ vá badge và chạy pulse
  const s2 = clone(s);
  TA.vocab.add(s2, { word: 'approve', meaning: 'phê duyệt', date: today });
  s2.settings.theme = 'dark';
  TA.store.adopt(s2, 'external');
  assert.equal(mainNav.querySelector('[data-nav-id="hom-nay"]'), homeAnchor, 'Giữ nguyên node DOM <a>');
  assert.equal(revAnchor.querySelector('.nav-link__badge').textContent, '2');
  assert.ok(pulses.includes('2'), 'Badge rung nhẹ khi số thay đổi sau lần dựng đầu');
  assert.equal(themes[themes.length - 1], 'dark', 'Theme tự đồng bộ khi tab khác đổi');

  // Pill #save-state phản ánh sync:state và store:save
  assert.equal(saveState.dataset.state, 'synced');
  assert.equal(saveLabel.textContent, 'Đã đồng bộ');
  TA.bus.emit('sync:state', { state: 'offline' });
  assert.equal(saveState.dataset.state, 'offline');
  assert.equal(saveLabel.textContent, 'Đang kết nối lại…');
  TA.bus.emit('store:save', { state: 'saving' });
  assert.equal(saveLabel.textContent, 'Đang lưu…');
  TA.bus.emit('store:save', { state: 'saved' });
  assert.equal(saveLabel.textContent, 'Đã lưu');

  // remote.js: EventSource onerror/onopen phát sync:state offline/online
  let fakeEs = null;
  const origQS = document.querySelector;
  document.querySelector = (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : origQS(sel));
  ctx.EventSource = class {
    constructor() { this.handlers = {}; fakeEs = this; }
    addEventListener(k, fn) { this.handlers[k] = fn; }
  };
  vm.runInContext(read('js/core/remote.js'), ctx, { filename: 'js/core/remote.js' });
  assert.ok(fakeEs, 'remote.js phải khởi tạo EventSource khi có meta nhip-server');
  const syncEvents = [];
  TA.bus.on('sync:state', (p) => syncEvents.push(p.state));
  fakeEs.onerror();
  fakeEs.onopen();
  assert.deepEqual(syncEvents, ['offline', 'online']);
});

test('UX & tài liệu: .flash__back, .subnav__badge--neutral, [data-note-dirty] và huong-dan.html', () => {
  const { TA } = loadCtx([...CORE_BASE, ...DOMAIN, 'js/features/shared/nav.js', 'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/review.js', 'js/features/vocab.js', 'js/features/notes.js']);
  const s = TA.store.defaults();
  const today = TA.util.todayISO();
  TA.vocab.add(s, { word: 'deadline', meaning: 'hạn chót', example: 'Meet the deadline.', date: today });
  TA.notes.add(s, { kind: 'note', date: today, title: 'N1', body: 'Hello' });

  // Thanh nhóm Kho (đầu trang Từ vựng, Ghi chú): số ghi chú là số trung tính
  const vocabBar = String(TA.nav.subnav(TA.registry.pages().find((p) => p.id === 'vocab'), s));
  assert.match(vocabBar, /data-nav-id="notes"[^>]*>[\s\S]*?subnav__badge subnav__badge--neutral">1</);
  const notesHtml = String(TA.registry.pages().find((p) => p.id === 'notes').render({ state: s, query: {} }));
  assert.match(notesHtml, /data-note-dirty hidden>Chưa lưu</);

  const reviewHtml = String(TA.registry.pages().find((p) => p.id === 'review').render({ state: s, query: {} }));
  assert.match(reviewHtml, /Ôn tập/);

  const reviewSrc = read('js/features/review.js');
  assert.match(reviewSrc, /class="flash__back"/);

  const guide = read('huong-dan.html');
  for (const needle of ['5 nhóm', 'Lịch &amp; buổi học', 'Nhịp nhanh 5 phút', 'Nếu–Thì', '4 mạch học Nation', 'Nhật ký tiếng Anh', '+ Thẻ', 'Ctrl</kbd> <kbd>S', 'Tra nhanh Merriam-Webster', 'Nói &amp; Viết', 'Nguồn và giấy phép']) {
    assert.ok(guide.includes(needle), `huong-dan.html phải chứa "${needle}"`);
  }
  // v8-5: một tên cho mỗi trang, hướng dẫn không còn tên cũ
  for (const old of ['Hành trình', 'Ghi chú &amp; Viết', 'Nhật ký viết', 'menu <kbd>⋯</kbd>', '>Lịch học<']) {
    assert.ok(!guide.includes(old), `huong-dan.html không còn tên cũ "${old}"`);
  }
});

test('Hậu kiểm agent-browser: sửa 9 lỗi bố cục, a11y, vùng bấm và bản in', () => {
  const componentsCss = read('css/components.css');
  const pagesCss = read('css/pages.css');
  const swCss = read('css/sw.css');
  const uiSrc = read('js/core/ui.js');
  const guide = read('huong-dan.html');

  // 1. .segmented button không xếp chồng SVG theo cột
  assert.match(componentsCss, /\.segmented button\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;/);
  assert.match(componentsCss, /\.segmented button svg\s*\{\s*width:\s*14px;\s*height:\s*14px;/);

  // 2. .panel dùng div nội bộ thay vì aside/header/footer lồng landmark
  assert.doesNotMatch(uiSrc, /<aside class="panel"/);
  assert.doesNotMatch(uiSrc, /<header class="panel__head">/);
  assert.doesNotMatch(uiSrc, /<footer class="panel__foot">/);
  assert.match(uiSrc, /<div class="panel" role="dialog"/);

  // 3 & 8. Calendar dùng nav.crumbs + h2.day-panel__date; Exam rỗng có h1.sr-only
  const { TA } = loadCtx([
    ...CORE_BASE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/shared/forms.js',
    'js/features/calendar.js', 'js/features/exam.js', 'js/features/practice.js',
    'js/features/dictation.js', 'js/features/review.js',
  ]);
  const s = TA.store.defaults();
  const calHtml = String(TA.registry.pages().find((p) => p.id === 'calendar').render({ state: s, query: {} }));
  // v8-5: đường dẫn "Hành trình › Lịch học" thay bằng thanh nhóm Hôm nay (Hôm nay · Lịch & buổi học) đặt đầu trang
  assert.doesNotMatch(calHtml, /<nav class="crumbs"/);
  assert.match(calHtml, /<h2 class="day-panel__date">/);
  assert.doesNotMatch(calHtml, /Hành trình/);
  const examHtml = String(TA.registry.pages().find((p) => p.id === 'exam').render({ state: s, params: { id: 'missing' }, query: {} }));
  assert.match(examHtml, /<h1 class="sr-only">Phòng thi<\/h1>/);

  // 4. Vùng chạm >= 24px cho liên kết nhỏ & review setup
  assert.match(componentsCss, /a\.card__hint\s*\{[^}]*min-height:\s*24px;/);
  assert.match(pagesCss, /\.review-setup a\s*\{[^}]*min-height:\s*24px;/);
  assert.match(pagesCss, /\.settings-section a:not\(\.btn\), \.table a:not\(\.btn\):not\(\.link-btn\), \.credits a:not\(\.btn\), \.card p a:not\(\.btn\):not\(\.card__hint\)\s*\{[^}]*padding-block:\s*6px;/);
  assert.match(guide, /main a\s*\{\s*padding-block:\s*3px;/);
  const revHtml = String(TA.registry.pages().find((p) => p.id === 'review').render({ state: s, query: {} }));
  assert.match(revHtml, /class="xs muted review-setup"/);

  // 5. Dải .tabs trên mobile có mask mờ bên phải gợi ý cuộn
  assert.match(componentsCss, /@media \(max-width: 640px\)\s*\{\s*\.tabs\s*\{[^}]*mask-image:\s*linear-gradient/);

  // 6. Không còn <th></th> rỗng ở Practice và huong-dan.html
  assert.match(read('js/features/practice.js'), /<th><span class="sr-only">Thao tác<\/span><\/th>/);
  assert.doesNotMatch(guide, /<th><\/th>/);
  assert.match(guide, /<th>Tiêu chí<\/th>/);

  // 7. Dictation dots dùng role="group" thay role="list"/listitem
  const dictSrc = read('js/features/dictation.js');
  assert.match(dictSrc, /class="q-nav dict-dots" role="group"/);
  assert.doesNotMatch(dictSrc, /role="listitem"/);

  // 9. Bản in (@media print) khôi phục content-visibility cho thẻ từ & SW
  assert.match(pagesCss, /@media print\s*\{[\s\S]*\.word\s*\{\s*content-visibility:\s*visible;\s*\}/);
  assert.match(swCss, /@media print\s*\{\s*\.sw-exam-card\s*\{\s*content-visibility:\s*visible;\s*\}/);
});


test('router.js: ctx.guard(fn, { keepDom }) hỏi cả khi chỉ đổi query (cùng trang) và không vẽ đè khi dữ liệu đổi; guard thường giữ cách cũ', async () => {
  const { TA, location, appMain } = loadCtx();
  const confirms = [];
  let answer = false;
  const toasts = [];
  TA.ui.confirm = async (opts) => { confirms.push(opts); return answer; };
  TA.ui.toast = (msg) => { toasts.push(msg); };
  TA.store.get = () => TA.store.defaults();

  let renders = 0;
  let dirty = false;
  let keepDom = true;
  let savedCtx = null;
  TA.registry.page({
    id: 'ghi', path: '/ghi', title: 'Ghi',
    render: () => { renders += 1; return TA.h.html`<p>Ghi #${renders}</p>`; },
    mount(_root, ctx) {
      savedCtx = ctx;
      ctx.guard(() => (dirty ? 'Chưa lưu.' : false), { keepDom });
    },
  });
  const tick = () => new Promise((r) => setTimeout(r, 10));

  location.hash = '#/ghi?id=a';
  TA.router.start(appMain);
  assert.equal(renders, 1);

  // Chưa có chữ: đổi query vẽ lại bình thường, không hỏi
  savedCtx.setQuery({ id: 'b' });
  assert.equal(renders, 2);
  assert.equal(confirms.length, 0);

  // Có chữ chưa lưu: setQuery (replace) hỏi trước; Ở lại thì không vẽ lại
  dirty = true;
  savedCtx.setQuery({ id: 'c' });
  await tick();
  assert.equal(confirms.length, 1, 'đổi ghi chú cùng trang phải hỏi');
  assert.equal(renders, 2, 'Ở lại thì không vẽ lại, chữ còn nguyên');
  assert.equal(location.hash, '#/ghi?id=b');

  // Bấm liên kết sang ghi chú khác (cùng đường dẫn): hashchange cũng hỏi, Ở lại thì giữ trang
  location.hash = '#/ghi?id=d';
  await tick();
  assert.equal(confirms.length, 2, 'đổi hash cùng đường dẫn khác query phải hỏi');
  assert.equal(renders, 2);

  // Dữ liệu đổi (không quiet) khi đang có chữ: không vẽ đè, báo một lần
  TA.bus.emit('store:change', { reason: 'update' });
  TA.bus.emit('store:change', { reason: 'update' });
  assert.equal(renders, 2, 'không vẽ đè ô đang gõ');
  assert.equal(toasts.length, 1);

  // Cùng query thì không hỏi (vd. setQuery không đổi gì)
  const before = confirms.length;
  savedCtx.setQuery({});
  await tick();
  assert.equal(confirms.length, before);

  // Đồng ý rời: đổi query và vẽ lại
  answer = true;
  savedCtx.setQuery({ id: 'e' });
  await tick();
  assert.equal(location.hash, '#/ghi?id=e');
  assert.ok(renders >= 3);

  // Guard thường (không keepDom): đổi query vẫn vẽ lại không hỏi, như trước
  keepDom = false;
  savedCtx.rerender();
  dirty = true;
  const n = confirms.length;
  const r0 = renders;
  savedCtx.setQuery({ id: 'f' });
  assert.equal(confirms.length, n);
  assert.equal(renders, r0 + 1);
  TA.bus.emit('store:change', { reason: 'update' });
  assert.equal(renders, r0 + 2, 'guard thường vẫn vẽ lại khi dữ liệu đổi');
});
