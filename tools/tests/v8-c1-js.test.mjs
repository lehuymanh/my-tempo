/**
 * Nhịp 1 Chặng 1 v8 — Bộ test ĐỎ cho JS/CSS (vm + kiểm tra tĩnh CSS):
 *   - Lỗi 6: router.js không render() phá DOM khi store:change cục bộ lúc leaveGuard truthy;
 *            session/vocab.js autoIpa dùng { quiet: true }; notes.js bảo vệ nháp đang soạn + [data-pin] { quiet: true }
 *   - Lỗi 7: store.js replace() trả Promise & reject khi replaceAll lỗi; backup.js restore() await & không nuốt lỗi;
 *            remote.js xếp replaceAll/resetAll qua hàng đợi chain & không xoá unacked khi lỗi
 *   - Lỗi 9-ui: sw-library.js splitJobs cấp module (không huỷ PUT /exam/timing khi rời trang) & onPaste không cướp Ctrl+V
 *   - Lỗi 20: stats.js (s.notes.summary, icon 'pen'), dict-view.js (icon 'spark'), exercises.js (scope '0','8','9'),
 *             dictation.js (dọn shadowAudio/recorder qua ctx.cleanup, mountMark an toàn khi segs rỗng),
 *             forms.js (kiểm tra pos khi đổi từ loại / sửa thẻ, gỡ bindSpell khi đóng, askClose)
 *   - Tinh gọn JS/CSS: TA.sw giữ 4 hàm + retry 401; TA.sw.countdownPlan & TA.swMarker.countdownPlan nhất quán;
 *                     không còn rule [hidden] dư lặp lại trong CSS.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const normVal = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const deepEq = (actual, expected, msg) => assert.deepEqual(normVal(actual), normVal(expected), msg);

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    _map: map,
  };
}

class FakeClassList {
  constructor() { this.set = new Set(); }
  add(...xs) { xs.forEach((x) => this.set.add(x)); }
  remove(...xs) { xs.forEach((x) => this.set.delete(x)); }
  toggle(x, force) {
    if (force == null) { if (this.set.has(x)) this.set.delete(x); else this.set.add(x); }
    else if (force) this.set.add(x);
    else this.set.delete(x);
    return this.set.has(x);
  }
  contains(x) { return this.set.has(x); }
}

function makeEl(tag = 'div', attrs = {}) {
  const listeners = new Map();
  const el = {
    tagName: tag.toUpperCase(),
    localName: tag.toLowerCase(),
    nodeType: 1,
    id: attrs.id || '',
    name: attrs.name || '',
    value: attrs.value || '',
    hidden: !!attrs.hidden,
    disabled: false,
    innerHTML: '',
    textContent: '',
    dataset: { ...(attrs.dataset || {}) },
    style: { setProperty() {} },
    classList: new FakeClassList(),
    attributes: [],
    isConnected: true,
    children: [],
    parentNode: null,
    firstElementChild: null,
    lastElementChild: null,
    elements: {},
    _qs: new Map(),
    _qsa: new Map(),
    addEventListener(type, fn, cap) {
      const k = `${type}:${!!cap}`;
      if (!listeners.has(k)) listeners.set(k, []);
      listeners.get(k).push(fn);
    },
    removeEventListener(type, fn, cap) {
      const k = `${type}:${!!cap}`;
      const arr = listeners.get(k);
      if (arr) listeners.set(k, arr.filter((x) => x !== fn));
    },
    dispatch(type, ev = {}, cap = false) {
      const e = { target: el, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...ev };
      for (const fn of [...(listeners.get(`${type}:${!!cap}`) || [])]) fn(e);
      return e;
    },
    querySelector(sel) { return this._qs.get(sel) || null; },
    querySelectorAll(sel) { return this._qsa.get(sel) || []; },
    closest(sel) {
      if (sel.split(',').map((s) => s.trim()).some((s) => {
        if (s === 'input' && el.localName === 'input') return true;
        if (s === 'textarea' && el.localName === 'textarea') return true;
        if (s.startsWith('[') && s.endsWith(']')) return el.dataset && (s.slice(1, -1) in el.attrsMap || s.slice(1, -1) === el.datasetAttr);
        return false;
      })) return el;
      return null;
    },
    matches() { return false; },
    contains(other) { return other === el || this.children.includes(other); },
    focus() {},
    setAttribute(k, v) { this.attrsMap[k] = String(v); },
    getAttribute(k) { return this.attrsMap[k] ?? null; },
    scrollIntoView() {},
    requestSubmit() { this.dispatch('submit'); },
    attrsMap: {},
  };
  return el;
}

function makeDoc({ hasServerMeta = true } = {}) {
  const docListeners = new Map();
  const body = makeEl('body');
  const doc = {
    body,
    documentElement: makeEl('html'),
    title: '',
    activeElement: body,
    visibilityState: 'visible',
    _qs: new Map(),
    addEventListener(type, fn, cap) {
      const k = `${type}:${!!cap}`;
      if (!docListeners.has(k)) docListeners.set(k, []);
      docListeners.get(k).push(fn);
    },
    removeEventListener(type, fn, cap) {
      const k = `${type}:${!!cap}`;
      const arr = docListeners.get(k);
      if (arr) docListeners.set(k, arr.filter((x) => x !== fn));
    },
    dispatch(type, ev = {}, cap = false) {
      const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...ev };
      for (const fn of [...(docListeners.get(`${type}:${!!cap}`) || [])]) fn(e);
      return e;
    },
    querySelector(sel) {
      if (hasServerMeta && sel === 'meta[name="nhip-server"]') return { content: '1' };
      return this._qs.get(sel) || null;
    },
    querySelectorAll(sel) { return this._qs.get(`all:${sel}`) || []; },
    getElementById(id) { return this._qs.get(`#${id}`) || null; },
    createElement(tag) { return makeEl(tag); },
  };
  return doc;
}

function loadFiles(files, {
  hasServerMeta = true,
  fetchImpl = null,
  storage = makeStorage(),
  location = { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/' },
  extraGlobals = {},
} = {}) {
  const document = makeDoc({ hasServerMeta });
  const winListeners = new Map();
  const window = {
    location,
    document,
    localStorage: storage,
    navigator: { clipboard: { writeText: async () => {} }, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } },
    TA_CONTENT: null,
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const a = winListeners.get(t); if (a) winListeners.set(t, a.filter((x) => x !== fn)); },
    dispatch(t, ev = {}) { for (const fn of [...(winListeners.get(t) || [])]) fn(ev); },
    scrollTo() {},
    scrollY: 0,
    matchMedia: () => ({ matches: false }),
    fetch: fetchImpl || (async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}', json: async () => ({}) })),
    ...extraGlobals,
  };
  const ctx = vm.createContext({
    window,
    document,
    localStorage: storage,
    location,
    navigator: window.navigator,
    console,
    Intl, Date, Math, JSON, Number, String, Array, Object, Boolean, RegExp, Error, TypeError, Promise, Map, Set, Proxy, WeakMap,
    URL, URLSearchParams,
    Blob: class FakeBlob { constructor(parts = [], opts = {}) { this.parts = parts; this.type = opts.type || ''; } },
    File: class FakeFile { constructor(parts, name, opts = {}) { this.parts = parts; this.name = name; this.type = opts.type || ''; } },
    FormData: class FakeFormData { constructor() { this.rows = []; } append(k, v, n) { this.rows.push([k, v, n]); } },
    Event: class FakeEvent { constructor(type, opts = {}) { this.type = type; this.bubbles = !!opts.bubbles; } },
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    setTimeout: (fn, ms, ...a) => { const t = setTimeout(fn, ms, ...a); if (ms >= 1000) t.unref?.(); return t; },
    clearTimeout,
    setInterval: (fn, ms, ...a) => { const t = setInterval(fn, ms, ...a); t.unref?.(); return t; },
    clearInterval,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    ...extraGlobals,
  });
  ctx.fetch = window.fetch;
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return { TA: window.TA, window, document, storage, ctx };
}

// ============================================================================
// Lỗi 6: router.js, session/vocab.js, notes.js
// ============================================================================

test('Lỗi 6a: router.js khi guard keepDom truthy, store:change cục bộ (không replace/reset) KHÔNG render() phá DOM mà chỉ phát nav:sync', () => {
  const { TA, document } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js',
    'js/core/events.js', 'js/core/registry.js', 'js/core/router.js',
  ], { location: { hash: '#/notes', href: '#/notes' } });

  const state = { meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [] };
  TA.store = { get: () => state };
  TA.ui = { toast() {}, confirm: async () => true };
  TA.motion = { reduced: () => true };

  let renders = 0;
  let navSyncs = 0;
  TA.bus.on('nav:sync', () => { navSyncs += 1; });

  TA.registry.page({ id: 'home', path: '/', title: 'Trang chủ', render: () => 'home' });
  TA.registry.page({
    id: 'notes', path: '/notes', title: 'Ghi chú',
    render: () => { renders += 1; return '<textarea id="draft"></textarea>'; },
    // 2.7.2: chỉ trang khai báo keepDom (chữ chưa lưu nằm trong ô) mới giữ DOM; guard thường vẫn vẽ lại (ui-sync-o1c.test.mjs)
    mount(_el, ctx) { ctx.guard(() => ({ title: 'Chưa lưu', message: 'Đang soạn' }), { keepDom: true }); },
  });

  const root = makeEl('main');
  const pageChild = makeEl('div');
  root.firstElementChild = pageChild;
  TA.router.start(root);
  assert.equal(renders, 1);
  const sentinelHtml = '<div class="page" data-page="notes">UNSAVED</div>';
  root.innerHTML = sentinelHtml;

  // store:change cục bộ không quiet khi đang có leaveGuard truthy
  TA.bus.emit('store:change', { quiet: false, reason: '' });
  assert.equal(renders, 1, 'không được render() phá DOM đang soạn khi leaveGuard đang bật');
  assert.equal(root.innerHTML, sentinelHtml, 'DOM đang soạn phải giữ nguyên');
  assert.equal(navSyncs, 1, 'phải phát nav:sync để cập nhật huy hiệu điều hướng');

  // reason: 'replace' vẫn phải vẽ lại
  TA.bus.emit('store:change', { reason: 'replace' });
  assert.equal(renders, 2, 'store:change với reason=replace vẫn phải render lại');
});

test('Lỗi 6b: session/vocab.js truyền { quiet: true } khi autoIpa cập nhật IPA ngầm', async () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
    'js/features/shared/views.js', 'js/features/session/vocab.js',
  ]);

  const st = {
    meta: {},
    settings: { speech: { autoIpa: true } },
    sessions: [{ id: 's1', date: '2026-12-14', title: 'Buổi 1', parts: [5] }],
    vocab: [],
  };
  const updates = [];
  TA.store = {
    get: () => st,
    update(fn, opts) {
      updates.push(opts || {});
      fn(st);
      TA.bus.emit('store:change', { quiet: !!(opts && opts.quiet), reason: (opts && opts.reason) || '' });
    },
  };
  TA.ui = { toast() {}, speakFrom() {} };
  TA.forms = { vocab() {}, bulkVocab() {} };
  TA.wordTools = {
    available: () => true,
    bindSpell() { return () => {}; },
    ipa: async () => ({ ipa: '/pəʊstˈpəʊn/' }),
  };

  const sec = TA.registry.sessionSections().find((x) => x.id === 'vocab');
  const form = makeEl('form');
  form.word = makeEl('input', { value: 'postpone' });
  form.meaning = makeEl('input', { value: 'hoãn lại' });
  form.word.closest = () => form;
  const dup = makeEl('span');
  const spell = makeEl('p');
  const btnDetail = makeEl('button');
  const btnBulk = makeEl('button');
  const root = makeEl('div');
  root._qs.set('[data-quick]', form);
  root._qs.set('[data-dup]', dup);
  root._qs.set('[data-spell]', spell);
  root._qs.set('[data-action="detail"]', btnDetail);
  root._qs.set('[data-action="bulk"]', btnBulk);

  sec.mount(root, { on() {}, cleanup() {} }, st.sessions[0]);
  form.dispatch('submit');
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(updates.length, 2, 'phải có 1 lần thêm từ và 1 lần autoIpa');
  assert.equal(updates[1].quiet, true, 'cập nhật autoIpa ngầm phải truyền { quiet: true }');
});

test('Lỗi 6c: notes.js không tự setDirty(false) phá nháp khi gõ #notes-search / bấm [data-set-kind] nháp mới; [data-pin] dùng { quiet: true }', async () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
    'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js', 'js/domain/notes.js',
    'js/features/shared/views.js', 'js/features/notes.js',
  ], {
    extraGlobals: {
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    },
  });

  const note1 = { id: 'n1', kind: 'note', date: '2026-12-14', title: 'Cũ', tags: [], body: 'Nội dung', pinned: false, createdAt: '2026-12-14T00:00:00Z', updatedAt: '2026-12-14T00:00:00Z' };
  const st = { meta: {}, settings: {}, sessions: [], vocab: [], exercises: [], dictations: [], notes: [note1] };
  const updates = [];
  TA.store = {
    get: () => st,
    update(fn, opts) { updates.push(opts || {}); fn(st); },
  };
  let confirms = 0;
  let confirmAnswer = false;
  TA.ui = { toast() {}, confirm: async () => { confirms += 1; return confirmAnswer; } };
  TA.motion = { pulse() {} };
  TA.forms = { vocab() {} };

  const page = TA.registry.pages().find((p) => p.id === 'notes');

  const setupNotesMount = (curId, curKind = 'note') => {
    const form = makeEl('form');
    form.dataset = { noteId: curId, noteKind: curKind };
    const bodyEl = makeEl('textarea', { value: 'Đang viết nháp quan trọng' });
    const titleEl = makeEl('input', { value: 'Tiêu đề nháp' });
    const dateEl = makeEl('input', { value: '2026-12-14' });
    const tagsEl = makeEl('input', { value: '' });
    form.elements = { body: bodyEl, title: titleEl, date: dateEl, tags: tagsEl };
    const searchEl = makeEl('input');
    const dirtyEl = makeEl('span', { hidden: true });
    const root = makeEl('div');
    root._qs.set('#note-form', form);
    root._qs.set('#notes-search', searchEl);
    root._qs.set('[data-note-dirty]', dirtyEl);
    root._qs.set('[data-note-wc]', makeEl('span'));
    root._qs.set('[data-note-hit-count]', makeEl('span'));
    root._qs.set('[data-note-preview]', makeEl('div'));
    let guardFn = null;
    let keepDom = false;
    const handlers = [];
    const setQueries = [];
    const ctx = {
      state: st,
      query: curId ? { id: curId } : { new: curKind },
      guard(fn, opts) { guardFn = fn; keepDom = !!(opts && opts.keepDom); },
      cleanup() {},
      on(type, sel, fn) { handlers.push({ type, sel, fn }); },
      // Như router thật: trang keepDom đang có chữ chưa lưu thì đổi query phải hỏi trước, chưa đồng ý thì không đổi
      setQuery(q) { if (keepDom && guardFn()) { confirms += 1; return; } setQueries.push(q); },
      rerender() {},
    };
    page.mount(root, ctx);
    // Giả lập người học đã gõ vào form -> dirty = true
    form.dispatch('input', { target: { closest: (sel) => (/textarea/.test(sel) ? bodyEl : null) } });
    return { form, searchEl, guardFn: () => guardFn(), handlers, setQueries };
  };

  // 1) Gõ #notes-search khi nháp đang dirty: không được lặng lẽ setDirty(false) phá nháp
  const m1 = setupNotesMount('');
  assert.ok(m1.guardFn(), 'trước khi search phải có leaveGuard dirty');
  m1.searchEl.value = 'abc';
  m1.searchEl.dispatch('input');
  await new Promise((r) => setTimeout(r, 25));
  assert.ok(m1.guardFn() || confirms > 0, 'gõ #notes-search không được tự xoá cờ dirty mà bỏ qua hỏi/bảo vệ nháp');
  assert.equal(m1.setQueries.length, 0, 'khi chưa xác nhận bỏ nháp thì không được setQuery làm mất nháp');

  // 2) Bấm [data-set-kind] trên nháp mới (!curId) khi đang dirty: không được setDirty(false) phá nháp
  const m2 = setupNotesMount('', 'note');
  const setKindBtn = { dataset: { setKind: 'journal' } };
  m2.handlers.find((h) => h.sel === '[data-set-kind]').fn({}, setKindBtn);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(m2.guardFn() || confirms > 0, 'bấm [data-set-kind] trên nháp mới không được tự xoá cờ dirty');
  assert.equal(m2.setQueries.length, 0, 'khi chưa xác nhận bỏ nháp thì không được setQuery đổi loại làm mất nháp');

  // 3) Bấm [data-pin] trên ghi chú đã lưu dùng { quiet: true }
  updates.length = 0;
  const m3 = setupNotesMount('n1', 'note');
  m3.handlers.find((h) => h.sel === '[data-pin]').fn({}, {});
  assert.equal(updates.length, 1);
  assert.equal(updates[0].quiet, true, '[data-pin] phải gọi TA.store.update với { quiet: true }');
});

// ============================================================================
// Lỗi 7: store.js, remote.js, backup.js
// ============================================================================

test('Lỗi 7a: TA.store.replace() trả Promise và reject khi replaceAll lỗi; TA.backup.restore() await và không nuốt lỗi', async () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js',
    'js/core/storage.js', 'js/core/store.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/backup.js',
  ]);

  let failReplace = true;
  let failFile = false;
  TA.storage.main = {
    name: 'server',
    async load() { return TA.store.defaults(); },
    async save() {},
    async replaceAll() { if (failReplace) throw new Error('replaceAll boom'); },
    bytes: () => 0,
    async clear() {},
  };
  TA.storage.files = {
    async restore() { if (failFile) throw new Error('file restore boom'); },
  };
  await TA.store.init();

  const p = TA.store.replace(TA.store.defaults());
  assert.ok(p && typeof p.then === 'function', 'TA.store.replace() phải trả về Promise');
  await assert.rejects(() => p, /replaceAll boom/, 'TA.store.replace() không được nuốt lỗi replaceAll');

  await assert.rejects(
    () => TA.backup.restore({ json: { data: TA.store.defaults(), files: [] } }),
    /replaceAll boom/,
    'TA.backup.restore() phải await TA.store.replace và truyền lỗi ra ngoài',
  );

  failReplace = false;
  failFile = true;
  await assert.rejects(
    () => TA.backup.restore({
      json: {
        data: TA.store.defaults(),
        files: [{ id: 'f1', name: 'a.txt', type: 'text/plain', size: 1, addedAt: '2026-12-14', data: 'YQ==' }],
      },
    }),
    /file restore boom/,
    'TA.backup.restore() không được nuốt lỗi khi khôi phục tệp đính kèm',
  );
});

test('TA.store.replace() chế độ localStorage ném QuotaExceededError → reject và giữ state cũ; reset() đưa saveState về saved', async () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js',
    'js/core/storage.js', 'js/core/store.js',
  ], { hasServerMeta: false });
  let quotaFail = true;
  TA.storage.main = {
    name: 'localStorage',
    key: 'nhip-toeic:data',
    async load() { return { ...TA.store.defaults(), settings: { ...TA.store.defaults().settings, name: 'Cũ' } }; },
    async save() {
      if (quotaFail) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
    },
    bytes: () => 0,
    async clear() {},
  };
  await TA.store.init();
  assert.equal(TA.store.get().settings.name, 'Cũ');

  const next = { ...TA.store.defaults(), settings: { ...TA.store.defaults().settings, name: 'Mới' } };
  await assert.rejects(() => TA.store.replace(next), (e) => e && e.name === 'QuotaExceededError');
  assert.equal(TA.store.get().settings.name, 'Cũ', 'lỗi QuotaExceededError phải giữ nguyên state cũ');
  assert.equal(TA.store.saveState, 'error');

  quotaFail = false;
  await TA.store.reset();
  assert.equal(TA.store.saveState, 'saved', 'reset() thành công phải đưa saveState về saved');
});

test('Lỗi 7b: remote.js xếp replaceAll/resetAll qua hàng đợi chain và không xoá unacked khi lỗi', async () => {
  const calls = [];
  let releaseTx = null;
  let importStatus = 200;
  let resetStatus = 200;
  let txStatus = 200;

  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === '/api/state') return { ok: true, status: 200, headers: { get: () => '1' }, text: async () => JSON.stringify({ empty: true }) };
    if (url === '/api/tx') {
      if (releaseTx) await releaseTx;
      if (txStatus !== 200) return { ok: false, status: txStatus, json: async () => ({ error: 'tx fail' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, rev: 2 }) };
    }
    if (url === '/api/import') {
      if (importStatus !== 200) return { ok: false, status: importStatus, json: async () => ({ error: 'import fail' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, rev: 3 }) };
    }
    if (url === '/api/reset') {
      if (resetStatus !== 200) return { ok: false, status: resetStatus, json: async () => ({ error: 'reset fail' }) };
      return { ok: true, status: 200, json: async () => ({ ok: true, rev: 4 }) };
    }
    return { ok: true, status: 200, headers: { get: () => '0' }, json: async () => ({}) };
  };

  const storage = makeStorage();
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js',
    'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js',
  ], { fetchImpl, storage });

  TA.ui = { toast() {} };
  await TA.store.init();
  const main = TA.storage.main;
  const st = TA.store.get();

  // 1) save() đang chạy dở thì gọi replaceAll(): /api/import phải đợi /api/tx xong (không bị save() chạy đè sau)
  calls.length = 0;
  let unlockTx;
  releaseTx = new Promise((r) => { unlockTx = r; });
  TA.store.track((s) => { s.settings.dailyNewLimit = 17; });
  const pSave = main.save(st);
  const pReplace = main.replaceAll(TA.store.defaults());
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(calls, ['/api/tx'], 'replaceAll() phải xếp sau save() trong hàng đợi chain');
  unlockTx();
  releaseTx = null;
  await Promise.all([pSave, pReplace]);
  assert.deepEqual(calls, ['/api/tx', '/api/import']);

  // Tương tự với resetAll()
  calls.length = 0;
  releaseTx = new Promise((r) => { unlockTx = r; });
  TA.store.track((s) => { s.settings.dailyNewLimit = 18; });
  const pSave2 = main.save(st);
  const pReset = main.resetAll(TA.store.defaults());
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(calls, ['/api/tx'], 'resetAll() phải xếp sau save() trong hàng đợi chain');
  unlockTx();
  releaseTx = null;
  await Promise.all([pSave2, pReset]);
  assert.deepEqual(calls, ['/api/tx', '/api/reset']);

  // 2) Khi replaceAll() / resetAll() thất bại, không được xoá unacked
  txStatus = 500;
  TA.store.track((s) => { s.settings.dailyNewLimit = 19; });
  await assert.rejects(() => main.save(st));

  importStatus = 500;
  await assert.rejects(() => main.replaceAll(TA.store.defaults()));
  main.stash(st);
  const ob1 = JSON.parse(storage.getItem(`nhip-toeic:outbox:${TA.remote.client}`) || 'null');
  assert.ok(ob1 && ob1.ops && ob1.ops.length > 0, 'replaceAll() lỗi không được xoá mất unacked');

  resetStatus = 500;
  await assert.rejects(() => main.resetAll(TA.store.defaults()));
  main.stash(st);
  const ob2 = JSON.parse(storage.getItem(`nhip-toeic:outbox:${TA.remote.client}`) || 'null');
  assert.ok(ob2 && ob2.ops && ob2.ops.length > 0, 'resetAll() lỗi không được xoá mất unacked');
});

// ============================================================================
// Lỗi 9-ui: sw-library.js (splitJobs cấp module, onPaste không cướp Ctrl+V)
// ============================================================================

test('Lỗi 9a-ui: sw-library.js splitJobs cấp module nên rời trang không huỷ vòng poll và vẫn gọi PUT /exam/timing', async () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js',
    'js/domain/sw.js', 'js/domain/sw-queue.js', 'js/features/shared/views.js', 'js/features/sw.js', 'js/features/sw-library.js',
  ], {
    extraGlobals: {
      setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 5)),
    },
  });

  const apiCalls = [];
  let pollCount = 0;
  TA.sw = {
    ...TA.sw,
    enabled: true,
    registerSection() {},
    api: {
      async get(p) {
        apiCalls.push(['GET', p]);
        if (p === '/exams') return { items: [{ id: 'ex1', kind: 'video', title: 'Video 1', ready: true }] };
        if (p === '/videos/capabilities') return { yt_dlp: true, ffmpeg: true };
        if (p === '/exam/timing') return { data: { title: 'Video 1', items: [{ q: 1, play: [[0, 10]] }] } };
        if (p === '/exam/split/j1') {
          pollCount++;
          if (pollCount === 1) return { job_id: 'j1', state: 'running', done: 0, total: 1, step: 'Đang cắt' };
          return { job_id: 'j1', state: 'done', done: 1, total: 1, items: [{ q: 1, image: 'q1.png', text: 'Read aloud' }] };
        }
        return {};
      },
      async post(p) {
        apiCalls.push(['POST', p]);
        if (p === '/exam/split') return { job_id: 'j1', state: 'running', done: 0, total: 1 };
        return {};
      },
      async put(p, body) {
        apiCalls.push(['PUT', p, body]);
        return { ok: true };
      },
    },
  };
  TA.ui = { toast() {}, confirm: async () => true, modal() {} };
  TA.store = { get: () => ({ settings: {} }) };

  const sec = TA.sw.sections().find((s) => s.id === 'library');
  const cleanups = [];
  const handlers = [];
  const root = makeEl('div');
  root._qs.set('[data-sw-list]', makeEl('div'));
  root._qs.set('[data-sw-summary]', makeEl('span'));
  const ctx = {
    state: TA.store.get(),
    query: {},
    on(type, sel, fn) { handlers.push({ type, sel, fn }); },
    cleanup(fn) { cleanups.push(fn); },
    setQuery() {},
    navigate() {},
  };
  sec.mount(root, ctx);
  await new Promise((r) => setTimeout(r, 15));

  // Bấm nút tách đề
  const splitHandler = handlers.find((h) => h.sel === '[data-sw-split]').fn;
  const pSplit = splitHandler({}, { dataset: { swSplit: 'ex1' } });
  await new Promise((r) => setTimeout(r, 3));
  // Rời trang giữa lúc đang poll
  for (const fn of cleanups) fn();
  await pSplit;
  await new Promise((r) => setTimeout(r, 40));

  assert.ok(
    apiCalls.some(([m, p]) => m === 'PUT' && p === '/exam/timing'),
    `rời trang giữa lúc tách đề vẫn phải gọi PUT /exam/timing; đã gọi: ${JSON.stringify(apiCalls)}`,
  );
});

test('Lỗi 9b-ui: sw-library.js onPaste không cướp Ctrl+V khi focus ở ô nhập khác / modal / [contenteditable]', () => {
  const { TA, document } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js',
    'js/domain/sw.js', 'js/domain/sw-queue.js', 'js/features/shared/views.js', 'js/features/sw.js', 'js/features/sw-library.js',
  ]);
  TA.sw = {
    ...TA.sw,
    enabled: true,
    registerSection() {},
    api: { get: async () => ({ items: [] }) },
  };
  TA.ui = { toast() {} };
  const sec = TA.sw.sections().find((s) => s.id === 'library');
  const root = makeEl('div');
  root._qs.set('[data-sw-list]', makeEl('div'));
  root._qs.set('[data-sw-summary]', makeEl('span'));
  sec.mount(root, { state: {}, query: {}, on() {}, cleanup() {}, setQuery() {}, navigate() {} });

  const pic = { type: 'image/png', name: 'a.png' };

  // 1) Focus ở [contenteditable]
  const ceTarget = { isContentEditable: true, closest: (sel) => (sel.includes('contenteditable') ? {} : null) };
  const ev1 = document.dispatch('paste', { target: ceTarget, clipboardData: { files: [pic] } });
  assert.equal(ev1.defaultPrevented, false, 'onPaste không được cướp Ctrl+V trong [contenteditable]');

  // 2) Khi có modal (.panel / dialog[open]) đang mở
  document._qs.set('.panel, dialog[open], .dialog[open], .palette', makeEl('div'));
  document._qs.set('.panel, dialog[open]', makeEl('div'));
  document._qs.set('dialog[open]', makeEl('dialog'));
  const plainTarget = { closest: () => null };
  const ev2 = document.dispatch('paste', { target: plainTarget, clipboardData: { files: [pic] } });
  assert.equal(ev2.defaultPrevented, false, 'onPaste không được cướp Ctrl+V khi modal đang mở');
});

// ============================================================================
// Lỗi 20: stats.js, dict-view.js, exercises.js, dictation.js, forms.js
// ============================================================================

test('Lỗi 20a & 20b: stats.js fourStrands cộng output cho s.notes.summary và roiCoach dùng icon pen', () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/icons.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
    'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
    'js/domain/stats.js',
  ]);
  const today = '2026-12-14';

  // 20a: buổi có s.notes.summary (không có s.summary) phải cộng Output
  const sWithSummary = {
    meta: {}, settings: {},
    sessions: [{ id: 's1', date: today, status: 'todo', notes: { cues: '', body: '', summary: 'Tóm tắt điểm ngữ pháp' } }],
    vocab: [], exercises: [], dictations: [], notes: [], reviewLog: [], daily: {},
  };
  const strands = TA.stats.fourStrands(sWithSummary, { today });
  const out = strands.strands.find((x) => x.id === 'output');
  assert.ok(out.units > 0, `fourStrands phải cộng output khi buổi có s.notes.summary (units=${out.units})`);

  // 20b: roiCoach gợi ý viết nhật ký dùng icon 'pen' (khớp TA.icons), không dùng 'edit'
  const sCoach = {
    meta: {}, settings: {},
    sessions: [],
    vocab: [{ id: 'v1', word: 'abide', meaning: 'tuân theo', date: today, srs: { due: '2099-01-01', interval: 5, reps: 1, last: today, lapses: 0 } }],
    exercises: [], dictations: [], notes: [], reviewLog: [], daily: {},
  };
  const coach = TA.stats.roiCoach(sCoach, { today, limit: 5 });
  const journal = coach.find((x) => x.id === 'journal-write');
  assert.ok(journal, 'phải có đề xuất journal-write');
  assert.equal(journal.icon, 'pen', "roiCoach phải dùng icon 'pen' thay vì 'edit'");
  assert.ok(TA.icon.names.includes(journal.icon), 'icon của roiCoach phải tồn tại trong TA.icon.names');
});

test('Lỗi 20c: dict-view.js dùng icon spark (không dùng sparkle)', () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/dict.js', 'js/features/shared/dict-view.js',
  ]);
  TA.dict.lookupLearner = () => ({ senses: [{ pos: 'v', vi: 'xác nhận', explain: 'Làm rõ', examples: [] }], phrases: [] });
  const html = String(TA.dictView.block({ word: 'confirm', pos: 'v' }));
  assert.ok(html.includes(String(TA.icon('spark', { size: 15 }))), "dict-view.js phải dùng TA.icon('spark', ...) thay vì 'sparkle'");
});

test('Lỗi 20d: exercises.js partStats không crash với scope 0, 8, 9', () => {
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exercises.js',
  ]);
  const today = '2026-12-14';
  const state = {
    exercises: [
      { id: 'e0', status: 'done', doneAt: today, date: today, scope: '0', total: 10, correct: 5 },
      { id: 'e8', status: 'done', doneAt: today, date: today, scope: '8', total: 10, correct: 5 },
      { id: 'e9', status: 'done', doneAt: today, date: today, scope: '9', total: 10, correct: 5 },
    ],
  };
  assert.doesNotThrow(() => {
    const res = TA.exercises.partStats(state, { today });
    assert.equal(res.length, 7);
  });
});

test('Lỗi 20e: dictation.js dọn shadowAudio/recorder khi sang bài khác, và mountMark/marksToTimes an toàn khi câu rỗng', async () => {
  let audioPaused = 0;
  let recorderStopped = 0;
  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
    'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/dictations.js', 'js/domain/dictation-engine.js',
    'js/features/shared/views.js', 'js/features/dictation.js',
  ], {
    extraGlobals: {
      Audio: class FakeAudio {
        pause() { audioPaused++; }
        play() { return Promise.resolve(); }
      },
      MediaRecorder: class FakeMediaRecorder {
        constructor() { this.state = 'recording'; }
        start() {}
        stop() { this.state = 'inactive'; recorderStopped++; if (this.onstop) this.onstop(); }
      },
    },
  });

  const rec = {
    id: 'd1', title: 'Dict 1',
    media: { kind: 'audio', path: 'tai-lieu/a.mp3' },
    segments: [{ i: 1, text: 'Hello', start: 0, end: 1 }],
    overrides: {}, progress: {},
  };
  const st = { meta: {}, settings: { dictation: {} }, dictations: [rec], vocab: [] };
  TA.store = { get: () => st, update(fn) { fn(st); } };
  TA.ui = { toast() {}, announce() {}, confirm: async () => true };

  // 1) Sang bài khác (cùng page id 'dictation': router gỡ dọn dẹp cũ rồi mount bài mới, không gọi page.unmount())
  const page = TA.registry.pages().find((p) => p.id === 'dictation');
  TA.dictationPage.run = {
    id: 'd1', phase: 'done', queue: [{ i: 1 }], pos: 0,
    first: { 1: 1 }, last: { 1: 1 }, recordings: { 1: 'blob:test' },
    mode: 'full', ratio: 0.25, hints: true, speed: 1, shadow: true, recording: null,
  };
  const cleanups = [];
  const handlers = [];
  const root = makeEl('div');
  const ctx = {
    state: st, params: { id: 'd1' }, query: { i: '1' },
    on(t, s, fn) { handlers.push({ t, s, fn }); },
    cleanup(fn) { cleanups.push(fn); },
    rerender() {}, setQuery() {}, navigate() {},
  };
  page.mount(root, ctx);
  handlers.find((h) => h.s === '[data-shadow-listen]').fn({}, { dataset: { shadowListen: '1' } });
  await handlers.find((h) => h.s === '[data-shadow-rec]').fn({}, { dataset: { shadowRec: '1' } });
  // Mô phỏng chuyển route #/dictation/d1 -> #/dictation/d2. Chỉ vẽ lại d1 thì không được tắt mic (nguoi-hoc-moi.test.mjs, M4)
  for (const fn of cleanups) fn();
  st.dictations.push({ ...rec, id: 'd2', title: 'Dict 2' });
  page.mount(makeEl('div'), { ...ctx, params: { id: 'd2' }, query: {} });
  assert.ok(audioPaused >= 1, 'phải dừng shadowAudio khi sang bài khác');
  assert.ok(recorderStopped >= 1, 'phải dừng recorder khi sang bài khác');

  // 2) marksToTimes & mountMark an toàn khi segs rỗng
  TA.dictationPage.run = { id: 'd-empty', phase: 'mark', marks: [], endMark: null };
  assert.equal(TA.dictationPage.marksToTimes({ id: 'd-empty', segments: [] }, 0), null, 'marksToTimes phải trả null khi segs rỗng');
  const dictSrc = read('js/features/dictation.js');
  assert.doesNotMatch(dictSrc, /segs\[segs\.length - 1\]\.end/, 'mountMark không được truy cập segs[segs.length - 1].end khi chưa kiểm segs.length');
});

test('Lỗi 20f: forms.js kiểm tra pos khi đổi từ loại / sửa thẻ và gỡ bindSpell khi đóng panel', async () => {
  const { TA, document } = loadFiles([
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/dict.js', 'js/domain/dict-rank.js',
    'js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js', 'js/features/shared/dict-engine.js', 'js/features/shared/forms.js',
  ]);

  const c1 = { id: '1', word: 'book', pos: 'n', meaning: 'sách', date: '2026-12-14' };
  const c2 = { id: '2', word: 'book', pos: 'v', meaning: 'đặt trước', date: '2026-12-14' };
  const st = { meta: {}, settings: {}, sessions: [], vocab: [c1, c2] };
  TA.store = { get: () => st, update(fn) { fn(st); } };
  TA.storage = { mode: 'server' };
  TA.dict.ensureCore = async () => {};
  TA.dict.ensureLearner = async () => {};
  TA.media = { bindPicker() {}, hydrate() {} };
  TA.router = { focusKey: () => null, findByKey: () => null };

  const panels = [];
  const confirms = [];
  let spellOffCalled = 0;
  TA.wordTools.bindSpell = () => () => { spellOffCalled += 1; };
  TA.ui = {
    toast() {},
    canSpeak: () => false,
    confirm: async (o) => { confirms.push(o); return false; },
    validate: () => true,
    formValues: (f) => ({ word: f.word.value, meaning: f.meaning.value, ipa: f.ipa.value, pos: f.pos.value, example: '', collocations: '', note: '', date: '2026-12-14', sessionId: '' }),
    panel: (o) => panels.push(o),
  };

  TA.forms.vocab({ card: c1 });
  const panel = panels[0];
  const el = makeEl('div');
  el.ownerDocument = document;
  const form = makeEl('form');
  form.isConnected = true;
  form.word = makeEl('input', { value: 'book' });
  form.meaning = makeEl('input', { value: 'sách' });
  form.ipa = makeEl('input', { value: '' });
  form.pos = makeEl('select', { value: 'v' });
  form.example = makeEl('input', { value: '' });
  form.collocations = makeEl('input', { value: '' });
  form.note = makeEl('input', { value: '' });
  form.date = makeEl('input', { value: '2026-12-14' });
  form.sessionId = makeEl('select', { value: '' });
  const dupHint = makeEl('p', { hidden: true });
  const saveBtn = makeEl('button');
  el._qs.set('form', form);
  el._qs.set('[data-dup]', dupHint);
  el._qs.set('[data-spell]', makeEl('p'));
  el._qs.set('[data-ipa-note]', makeEl('p', { hidden: true }));
  el._qs.set('[data-ipa-check]', makeEl('span', { hidden: true }));
  el._qs.set('[data-meaning-note]', makeEl('p', { hidden: true }));
  el._qs.set('[data-dict-box]', makeEl('div', { hidden: true }));
  el._qs.set('[data-dict-lookup]', makeEl('button'));
  el._qs.set('[data-save]', saveBtn);

  panel.onMount(el, { close() {} });

  // Đổi pos từ 'n' -> 'v' khi sửa thẻ c1
  form.pos.value = 'v';
  form.pos.dispatch('change');
  assert.equal(dupHint.hidden, false, 'đổi từ loại pos phải kiểm tra và hiện cảnh báo trùng nếu (word, pos mới) đã có');

  await saveBtn.dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(confirms.length, 1, 'khi sửa thẻ và đổi pos sang từ loại đã có, save phải hỏi xác nhận trùng');

  panel.onClose();
  assert.equal(spellOffCalled, 1, 'onClose của form từ vựng phải gọi hàm huỷ của bindSpell');
});

// ============================================================================
// Tinh gọn JS/CSS
// ============================================================================

test('Tinh gọn JS: TA.sw giữ đủ 4 hàm + retry 401; TA.sw.countdownPlan và TA.swMarker.countdownPlan nhất quán', async () => {
  const attempts = [];
  let reauthCalls = 0;
  const fetchImpl = async (url) => {
    attempts.push(url);
    // Lần đầu của mỗi endpoint trả 401, lần hai trả 200
    const count = attempts.filter((u) => u === url).length;
    if (count === 1) return { ok: false, status: 401, text: async () => '{"detail":"unauthorized"}' };
    if (url.startsWith('/api/sw/tts')) return { ok: true, status: 200, blob: async () => new Blob(['wav']) };
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, state: 'ready', message: '', version: '1.0' }) };
  };

  const { TA } = loadFiles([
    'js/core/namespace.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-marker.js',
  ], { fetchImpl });

  TA.remote = { async reauth() { reauthCalls += 1; return true; } };

  for (const fn of ['api', 'status', 'restart', 'ttsSpeak']) {
    assert.ok(TA.sw[fn], `TA.sw phải giữ ${fn}`);
  }
  await TA.sw.api.get('/exams');
  await TA.sw.status();
  await TA.sw.restart();
  await TA.sw.ttsSpeak({ text: 'hello' });
  assert.equal(reauthCalls, 4, 'cả 4 hàm TA.sw phải thử reauth 401 và gọi lại');

  // countdownPlan nhất quán giữa TA.sw và TA.swMarker
  deepEq(
    TA.swMarker.countdownPlan([[0, 30]], 10, 15),
    TA.sw.countdownPlan([[0, 30]], 10, 15),
    'countdownPlan phải nhất quán khi shown > targetS',
  );
  deepEq(
    TA.swMarker.countdownPlan([[0, 30]], 10, 0),
    TA.sw.countdownPlan([[0, 30]], 10, 0),
    'countdownPlan phải nhất quán khi targetS <= 0',
  );
});

test('Tinh gọn CSS: không còn rule [hidden] dư lặp lại ngoài css/base.css, .note-preview:not([hidden]) và 2 rule được test cũ ghim', () => {
  const strip = (file) => read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  const hiddenSelectors = (css) => [...css.matchAll(/([^{}]*\[hidden\][^{}]*)\{/g)]
    .map((m) => m[1].replace(/\s+/g, ' ').trim());

  const baseCss = strip('css/base.css');
  const baseMatches = baseCss.match(/\[hidden\]/g) || [];
  assert.equal(baseMatches.length, 1, 'css/base.css chỉ giữ duy nhất rule [hidden] gốc ở đầu tệp');
  assert.match(baseCss.trimStart(), /^\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);

  assert.equal(/\[hidden\]/.test(strip('css/components.css')), false, 'css/components.css không được lặp lại rule [hidden]');

  const mwSel = hiddenSelectors(strip('css/mw.css'));
  assert.deepEqual(mwSel, ['.mw-fab[hidden], .mw-sel[hidden], .mw-pop[hidden]'], 'css/mw.css chỉ giữ rule được mw.test.mjs ghim');

  const swSel = hiddenSelectors(strip('css/sw.css'));
  // Rule thứ hai chỉ ĐỌC trạng thái ẩn (:not([hidden]) để nhận ra video đang hiện), không ghi đè [hidden] nên không phá rule gốc ở base.css
  assert.deepEqual([...swSel].sort(), ['.sw-mk-split-progress[hidden]', '.sw-room:has(> .sw-video-stage:not([hidden])) .sw-room__stage'].sort(), 'css/sw.css chỉ giữ rule được sw-p6.test.mjs ghim và rule nhận ra video đang hiện');

  const pagesHidden = [...strip('css/pages.css').matchAll(/[^\n{}]*\[hidden\][^\n{}]*/g)].map((m) => m[0].trim());
  assert.deepEqual(pagesHidden, ['.note-preview:not([hidden])'], 'css/pages.css chỉ giữ .note-preview:not([hidden])');
});
