/** Kiểm thử phát âm trong Từ vựng, Từ điển hình ảnh, cài đặt tốc độ chậm và kiểm tra phát âm offline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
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
    className: attrs.className || '',
    hidden: !!attrs.hidden,
    disabled: false,
    open: false,
    innerHTML: '',
    textContent: '',
    dataset: { ...(attrs.dataset || {}) },
    style: { setProperty() {} },
    classList: new FakeClassList(),
    attrsMap: {},
    isConnected: true,
    children: [],
    parentNode: null,
    parentElement: null,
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
    appendChild(child) { child.parentNode = el; el.children.push(child); return child; },
    remove() {
      if (el.parentNode) {
        el.parentNode.children = el.parentNode.children.filter((c) => c !== el);
        el.parentNode = null;
      }
      el.isConnected = false;
    },
    showModal() { el.open = true; },
    close() { el.open = false; },
    closest(sel) {
      for (const s of sel.split(',').map((x) => x.trim())) {
        if (s === 'input' && el.localName === 'input') return el;
        if (s === 'textarea' && el.localName === 'textarea') return el;
        if (s === 'select' && el.localName === 'select') return el;
        if (s.startsWith('[') && s.endsWith(']')) {
          const attr = s.slice(1, -1);
          if (attr in el.attrsMap) return el;
        }
      }
      return null;
    },
    matches() { return false; },
    contains(other) { return other === el || this.children.includes(other); },
    focus() {},
    setAttribute(k, v) { this.attrsMap[k] = String(v); },
    getAttribute(k) { return this.attrsMap[k] ?? null; },
    insertAdjacentElement() {},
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
      if (/(^|,\s*)\.?dialog\[open\]/.test(sel)) {
        return body.children.find((c) => c.localName === 'dialog' && c.open) || null;
      }
      return this._qs.get(sel) || null;
    },
    querySelectorAll(sel) {
      if (sel === 'dialog' || sel === '.vd-zoom-dialog') {
        return body.children.filter((c) => c.localName === 'dialog');
      }
      return this._qs.get(`all:${sel}`) || [];
    },
    getElementById(id) { return this._qs.get(`#${id}`) || null; },
    createElement(tag) { return makeEl(tag); },
  };
  return doc;
}

function makeCtx(root) {
  const handlers = [];
  const cleanups = [];
  const queries = [];
  let rerenders = 0;
  return {
    query: { stage: '1', page: '3' },
    state: { vocab: [], notes: [], sessions: [], exercises: [], dictations: [] },
    on(type, sel, fn) { handlers.push({ type, sel, fn }); },
    cleanup(fn) { cleanups.push(fn); },
    guard() {},
    rerender() { rerenders += 1; },
    setQuery(q) { queries.push(q); },
    async trigger(type, sel, btn, ev = {}) {
      for (const h of handlers) {
        if (h.type === type && h.sel === sel) await h.fn({ target: btn, preventDefault() {}, ...ev }, btn);
      }
    },
    runCleanups() { for (const fn of cleanups) fn(); },
    get rerenders() { return rerenders; },
    get queries() { return queries; },
    root,
  };
}

function loadSpeechEnv({
  voices = [],
  swReady = true,
  ttsState = 'ready',
  ttsFailSpeak = false,
  mode = 'server',
  playFileOk = true,
  fetchImpl = null,
} = {}) {
  const calls = { ttsStatus: 0, swStatus: 0, ttsSpeak: [], played: [], spoken: [], revoked: [] };
  let blobSeq = 0;

  class FakeAudio {
    constructor(src) { this.src = src; calls.played.push(this); }
    addEventListener(ev, fn) { if (ev === 'error' && !playFileOk) setTimeout(fn, 0); }
    play() { return playFileOk ? Promise.resolve() : Promise.reject(new Error('decode failed')); }
    pause() {}
  }
  class Utterance { constructor(t) { this.text = t; } }
  const synth = {
    getVoices: () => voices,
    addEventListener() {},
    cancel() {},
    paused: false,
    speak(u) { calls.spoken.push(u); setTimeout(() => u.onstart && u.onstart(), 0); },
  };
  class MockURL extends URL {
    static createObjectURL() { return `blob:nhip/${++blobSeq}`; }
    static revokeObjectURL(u) { calls.revoked.push(u); }
  }

  const document = makeDoc({ hasServerMeta: mode === 'server' });
  const storage = makeStorage();
  const windowObj = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Utterance,
    Audio: FakeAudio,
    URL: MockURL,
    document,
    localStorage: storage,
    location: { protocol: mode === 'server' ? 'http:' : 'file:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/' },
    addEventListener() {},
    removeEventListener() {},
  };

  const defaultFetch = async (url) => {
    if (url === '/api/sw-status') {
      calls.swStatus += 1;
      return { ok: true, status: 200, text: async () => JSON.stringify({ state: swReady ? 'ready' : 'stopped', message: '', version: '0.7.1' }) };
    }
    if (url === '/api/sw/tts/status') {
      calls.ttsStatus += 1;
      return { ok: true, status: 200, text: async () => JSON.stringify({ state: ttsState, variant: 'int8', message: 'Sẵn sàng' }) };
    }
    if (url === '/api/sw/tts') {
      calls.ttsSpeak.push(url);
      if (ttsFailSpeak) return { ok: false, status: 503, text: async () => JSON.stringify({ detail: 'Chưa tải model' }) };
      return { ok: true, status: 200, blob: async () => ({ size: 128, type: 'audio/wav' }) };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  const ctx = vm.createContext({
    window: windowObj,
    document,
    localStorage: storage,
    location: windowObj.location,
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    URL: MockURL,
    URLSearchParams,
    Blob: class FakeBlob { constructor(parts = [], opts = {}) { this.parts = parts; this.type = opts.type || ''; } },
    FormData: class FakeFormData { constructor() { this.rows = []; } append(k, v, n) { this.rows.push([k, v, n]); } },
    // Không unref: bài chờ một hẹn giờ ≥ 1 giây thì tiến trình thoát sớm, các bài sau bị huỷ (thấy trên Linux, M43)
    setTimeout,
    clearTimeout,
    fetch: fetchImpl || defaultFetch,
  });
  windowObj.fetch = ctx.fetch;

  for (const f of [
    'js/core/namespace.js',
    'js/core/utils.js',
    'js/core/html.js',
    'js/core/icons.js',
    'js/core/events.js',
    'js/core/storage.js',
    'js/core/store.js',
    'js/core/sw.js',
    'js/core/speech.js',
    'js/core/ui.js',
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = windowObj.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => { fn(st); };
  return { TA, window: windowObj, document, calls, st, ctx };
}

// ============================================================================
// Lỗi 12: js/features/visual-dict.js
// ============================================================================

function loadVisualDictEnv() {
  const env = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  const { TA, window, document, ctx } = env;
  const catalog = {
    version: 1,
    source: '4800 Visual TOEIC Words',
    totalPages: 10,
    stages: [{ stage: 1, title: 'Đô thị', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: 1 }],
    units: [{ stage: 1, code: '001', title: 'Khu phố', pageStart: 3, pageEnd: 3 }],
    crops: {},
    pages: {
      3: {
        page: 3, bookPage: 2, stage: 1, unit: '001', unitTitle: 'Khu phố', kind: 'content',
        sections: [], w: 1165, h: 1654, origSrc: 'p003.webp', viSrc: 'p003.webp', localized: true,
        wordIds: ['p003_w01'], cropIds: [],
      },
    },
    words: [
      { id: 'p003_w01', word: 'curb', key: 'curb', ipa: '/kɜːrb/', pos: 'n', vi: 'lề đường', collocation: '', example: 'Park by the curb.', exampleVi: '', note: '', stage: 1, unit: '001', unitTitle: 'Khu phố', page: 3, bookPage: 2, bbox: [0.1, 0.1, 0.1, 0.05], meaningBbox: [0.1, 0.14, 0.1, 0.02], cropId: '' },
    ],
  };
  window.TA_VISUAL_DICT = catalog;
  for (const f of [
    'js/core/registry.js',
    'js/domain/toeic.js',
    'js/domain/srs.js',
    'js/domain/vocab.js',
    'js/domain/visual-dict.js',
    'js/features/shared/views.js',
    'js/features/shared/dict-view.js',
    'js/features/visual-dict.js',
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const page = TA.registry.pages().find((p) => p.id === 'visual-dict');
  return { ...env, page };
}

test('Lỗi 12a: visual-dict [data-vd-speak] gọi phát âm thành công, không gọi TA.speech.speak, truyền slowSpeed và accent', async () => {
  const { TA, page } = loadVisualDictEnv();
  const root = makeEl('div');
  const mctx = makeCtx(root);
  const uiSpeakCalls = [];
  const playWordCalls = [];
  const sayCalls = [];
  TA.ui.speak = async (text, opts) => { uiSpeakCalls.push({ text, opts }); return { ok: true }; };
  TA.speech.playWord = async (text, opts) => { playWordCalls.push({ text, opts }); return { ok: true }; };
  TA.speech.say = async (text, opts) => { sayCalls.push({ text, opts }); return { ok: true }; };
  TA.speech.speak = () => { throw new Error('không được gọi TA.speech.speak'); };

  page.mount(root, mctx);
  await assert.doesNotReject(() => mctx.trigger('click', '[data-vd-speak]', makeEl('button', { dataset: { vdSpeak: 'curb', slow: '1', accent: 'uk' } })));
  assert.equal(uiSpeakCalls.length, 1, 'phải gọi TA.ui.speak đúng 1 lần');
  assert.equal(playWordCalls.length, 0, 'không gọi thẳng TA.speech.playWord');
  assert.equal(sayCalls.length, 0, 'không gọi thẳng TA.speech.say');
  assert.equal(uiSpeakCalls[0].text, 'curb');
  assert.equal(uiSpeakCalls[0].opts.accent, 'uk');
  assert.equal(uiSpeakCalls[0].opts.speed, 0.9, 'khi data-slow="1" phải truyền slowSpeed() (mặc định 0,9)');
});

test('Lỗi 12b: visual-dict dialog zoom được dọn sạch khi mở lại và khi rời trang (ctx.cleanup)', async () => {
  const { document, page } = loadVisualDictEnv();
  const root = makeEl('div');
  const mctx = makeCtx(root);
  page.mount(root, mctx);

  await mctx.trigger('click', '[data-vd-zoom-src]', makeEl('button', { dataset: { vdZoomSrc: 'a.webp', vdZoomCap: 'A' } }));
  assert.equal(document.body.children.filter((c) => c.localName === 'dialog').length, 1);

  // Mở lại lần 2 không để lại dialog mồ côi
  await mctx.trigger('click', '[data-vd-zoom-src]', makeEl('button', { dataset: { vdZoomSrc: 'b.webp', vdZoomCap: 'B' } }));
  assert.equal(document.body.children.filter((c) => c.localName === 'dialog').length, 1, 'mở zoom mới phải dọn dialog cũ');

  // Rời trang (ctx.cleanup) dọn sạch dialog
  mctx.runCleanups();
  assert.equal(document.body.children.filter((c) => c.localName === 'dialog').length, 0, 'ctx.cleanup phải xoá dialog zoom');
});

test('Lỗi 12c: visual-dict onKey chặn khi dialog[open] hoặc IME isComposing; #vd-search chặn setQuery khi đang gõ IME', async () => {
  const { document, page } = loadVisualDictEnv();
  const root = makeEl('div');
  const searchEl = makeEl('input', { id: 'vd-search', value: 'cu' });
  root._qs.set('#vd-search', searchEl);
  const mctx = makeCtx(root);
  page.mount(root, mctx);

  // Chặn phím tắt khi IME đang gõ
  const evIme = document.dispatch('keydown', { key: 'h', isComposing: true });
  assert.equal(evIme.defaultPrevented, false, 'không chặn phím khi đang gõ IME');

  // Chặn phím tắt khi dialog[open]
  await mctx.trigger('click', '[data-vd-zoom-src]', makeEl('button', { dataset: { vdZoomSrc: 'a.webp', vdZoomCap: 'A' } }));
  const evDlg = document.dispatch('keydown', { key: 'h', isComposing: false });
  assert.equal(evDlg.defaultPrevented, false, 'không xử lý phím tắt khi dialog đang mở');

  // Guard IME trên #vd-search
  searchEl.dispatch('compositionstart');
  searchEl.value = 'cur';
  searchEl.dispatch('input');
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(mctx.queries.length, 0, 'không bắn setQuery giữa phiên gõ Telex/VNI');

  searchEl.dispatch('compositionend');
  await new Promise((r) => setTimeout(r, 240));
  assert.equal(mctx.queries.length, 1, 'sau compositionend phải cập nhật query tìm kiếm');
});

test('Lỗi 12d & 12e: visual-dict không gọi ctx.rerender() dư sau TA.store.update và có nút chọn US/UK trực tiếp', () => {
  const src = read('js/features/visual-dict.js');
  // Không gọi cả TA.store.update lẫn ctx.rerender() trong [data-vd-add-sense] hoặc [data-vd-add]
  const addSenseBlock = src.match(/\[data-vd-add-sense\][\s\S]{0,600}/)?.[0] || '';
  assert.doesNotMatch(addSenseBlock, /ctx\.rerender\s*\(\)/, '[data-vd-add-sense] không được gọi ctx.rerender() dư sau TA.store.update');

  const { page } = loadVisualDictEnv();
  const htmlOut = String(page.render({ state: { vocab: [], notes: [] }, query: { stage: '1', page: '3', word: 'p003_w01' } }));
  assert.match(htmlOut, /data-accent="us"|data-speech-accent="us"/i, 'Từ điển hình ảnh phải có nút chọn giọng US trực tiếp');
  assert.match(htmlOut, /data-accent="uk"|data-speech-accent="uk"/i, 'Từ điển hình ảnh phải có nút chọn giọng UK trực tiếp');
});

// ============================================================================
// Lỗi 13: speech.js, ui.js, store.js, settings.js, dict.js
// ============================================================================

test('Lỗi 13a: TA.speech.say() phát bản ghi người thật và Kokoro neural tức thì (< 150 ms) không chờ loadVoices() 1,5s', async () => {
  const h = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  const t0 = Date.now();
  const rFile = await h.TA.speech.say({ word: 'curb', audio: { us: 'tai-lieu/vocab/curb.mp3' } }, { kind: 'word', accent: 'us' });
  const dtFile = Date.now() - t0;
  assert.equal(rFile.ok, true);
  assert.equal(rFile.source, 'file');
  assert.ok(dtFile < 150, `phát bản ghi người thật mất ${dtFile}ms (phải < 150ms)`);

  const t1 = Date.now();
  const rNeural = await h.TA.speech.say('Please confirm the schedule.', { kind: 'sentence', accent: 'us' });
  const dtNeural = Date.now() - t1;
  assert.equal(rNeural.ok, true);
  assert.equal(rNeural.source, 'neural');
  assert.ok(dtNeural < 150, `phát Kokoro neural mất ${dtNeural}ms (phải < 150ms)`);
});

test('Lỗi 13b: SLOW_SPEEDS có 0,75 / 0,85 / 0,9, slowSpeed() qua store.migrate() (SCHEMA === 4) & ui.speakFrom()', async () => {
  const h = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  assert.equal(h.TA.store.SCHEMA, 4);
  assert.equal(h.TA.speech.SLOW, 0.6, 'sàn tốc độ của tệp ghi âm');
  for (const v of [0.75, 0.85, 0.9]) assert.ok(h.TA.speech.SLOW_SPEEDS.includes(v), `phải chọn được ${v}×`);
  assert.equal(h.TA.speech.slowSpeed(), 0.9);

  // Mọi mức trong SLOW_SPEEDS qua được store.migrate(); thiếu thì 0,9; speechSlowRate (bản thử v8) chuyển sang slowSpeed rồi bỏ
  const migrate = (settings) => h.TA.store.migrate({ version: 4, settings, vocab: [], sessions: [], exercises: [], dictations: [], notes: [] }).settings;
  assert.equal(migrate({ speech: { accent: 'us', speed: 1 } }).speech.slowSpeed, 0.9);
  for (const v of h.TA.speech.SLOW_SPEEDS) assert.equal(migrate({ speech: { slowSpeed: v, slowPicked: true } }).speech.slowSpeed, v);
  const old = migrate({ speech: { accent: 'us', speed: 1 }, speechSlowRate: 0.75 });
  assert.equal(old.speech.slowSpeed, 0.75);
  assert.equal('speechSlowRate' in old, false);
  assert.equal(migrate({ speech: { slowSpeed: 0.9 }, speechSlowRate: 0.75 }).speech.slowSpeed, 0.9, 'lựa chọn mới thắng trường cũ');

  h.st.settings.speech.slowSpeed = 0.75;
  assert.equal(h.TA.speech.slowSpeed(), 0.75);

  let capturedSpeed = null;
  h.TA.speech.say = async (_in, opts) => { capturedSpeed = opts.speed; return { ok: true }; };
  const btn = makeEl('button', { dataset: { text: 'schedule', slow: '1' } });
  await h.TA.ui.speakFrom(btn);
  assert.equal(capturedSpeed, 0.75, 'TA.ui.speakFrom() phải dùng TA.speech.slowSpeed() khi data-slow="1"');
});

test('Lỗi 13c: play/playWord tồn tại; prefetch() tải trước Blob URL vào cache mà không gọi stop() hay phát tiếng', async () => {
  const h = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  assert.equal(typeof h.TA.speech.play, 'function');
  assert.equal(typeof h.TA.speech.playWord, 'function');
  assert.equal(typeof h.TA.speech.prefetch, 'function');

  let stopCalls = 0;
  const origStop = h.TA.speech.stop;
  h.TA.speech.stop = () => { stopCalls += 1; return origStop(); };

  await h.TA.speech.neuralStatus();   // 2.7.2: prefetch() chỉ chạy khi đã biết bộ máy sẵn sàng, không tự hỏi trạng thái
  await h.TA.speech.prefetch('itinerary', { accent: 'us' });
  assert.equal(stopCalls, 0, 'prefetch() không được gọi stop()');
  assert.equal(h.calls.played.length, 0, 'prefetch() không được phát âm thanh');
  assert.equal(h.calls.ttsSpeak.length, 1, 'prefetch() phải tải trước qua /api/sw/tts');

  // Lần đọc tiếp theo dùng cache, không gọi lại /api/sw/tts
  const res = await h.TA.speech.say('itinerary', { kind: 'word', accent: 'us' });
  assert.equal(res.source, 'neural');
  assert.equal(h.calls.ttsSpeak.length, 1);
});

test('Lỗi 13d: accentsAvailable() & env() tính cả Kokoro ready; neuralStatus() gộp gọi song song; tryNeural() revokeObjectURL khi lỗi; resetNeuralCache() huỷ probe đang bay', async () => {
  // 1. accentsAvailable & env tính cả Kokoro ready khi Web Speech rỗng
  const h = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  await h.TA.speech.neuralStatus();
  const acc = h.TA.speech.accentsAvailable({ word: 'curb' }, [], { neural: true }, true);
  assert.ok(acc.includes('us') && acc.includes('uk'), 'accentsAvailable phải gồm us & uk khi Kokoro ready');
  assert.equal(h.TA.speech.env().neuralReady, true, 'env() phải báo neuralReady: true khi Kokoro ready');

  // 2. neuralStatus() gộp gọi song song
  const hPar = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready' });
  await Promise.all([hPar.TA.speech.neuralStatus(), hPar.TA.speech.neuralStatus(), hPar.TA.speech.neuralStatus()]);
  assert.equal(hPar.calls.swStatus, 1, 'gọi neuralStatus() song song chỉ được gửi 1 request');

  // 3. tryNeural() thu hồi Blob URL khi playFile lỗi
  const hFail = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'ready', playFileOk: false });
  await hFail.TA.speech.say('curb', { kind: 'word', accent: 'us' });
  assert.ok(hFail.calls.revoked.length >= 1, 'phải gọi URL.revokeObjectURL khi playFile lỗi');

  // 4. resetNeuralCache() vô hiệu hoá probe đang bay
  let resolveSlow;
  const hSlow = loadSpeechEnv({
    voices: [],
    fetchImpl: async (url) => {
      if (url === '/api/sw-status') {
        await new Promise((r) => { resolveSlow = r; });
        return { ok: true, status: 200, text: async () => JSON.stringify({ state: 'ready' }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ state: 'ready' }) };
    },
  });
  const pending = hSlow.TA.speech.neuralStatus();
  hSlow.TA.speech.resetNeuralCache();
  resolveSlow();
  await pending;
  // Sau resetNeuralCache(), gọi lại neuralStatus() phải probe mới chứ không dùng kết quả probe cũ
  let secondCalled = false;
  hSlow.ctx.fetch = async (url) => {
    secondCalled = true;
    return { ok: true, status: 200, text: async () => JSON.stringify({ state: url === '/api/sw-status' ? 'ready' : 'missing' }) };
  };
  await hSlow.TA.speech.neuralStatus();
  assert.equal(secondCalled, true, 'resetNeuralCache() phải vô hiệu hoá probe đang bay');
});

test('Lỗi 13e: settings.js có tuỳ chọn 0,75× / 0,85× / 0,9× và không rò rỉ setTimeout poll 800ms sau cleanup', async () => {
  // Các mức của nút "Nghe chậm" lấy từ TA.speech.SLOW_SPEEDS (có 0,75 / 0,85 / 0,9: xem Lỗi 13b)
  assert.match(read('js/features/settings.js'), /S\.SLOW_SPEEDS\.map\([^\n]*data-speech-slow=/, 'settings.js phải có nút chọn mọi mức SLOW_SPEEDS');

  // Kiểm tra hành vi không rò rỉ poll timer khi rời trang giữa lúc loadNeural() đang chờ
  const env = loadSpeechEnv({ voices: [], swReady: true, ttsState: 'downloading' });
  const { TA, ctx } = env;
  let resolveStatus;
  TA.storage = { ...(TA.storage || {}), mode: 'server' };
  TA.speech.neuralStatus = () => new Promise((r) => { resolveStatus = r; });
  TA.router = { focusKey: () => null, findByKey: () => null };
  TA.forms = { field: () => '' };
  let timers = 0;
  const origSetTimeout = ctx.setTimeout;
  ctx.setTimeout = (fn, ms, ...a) => { if (ms >= 500) timers += 1; return origSetTimeout(fn, ms, ...a); };

  for (const f of ['js/core/registry.js', 'js/features/settings.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const page = TA.registry.pages().find((p) => p.id === 'settings');
  const root = makeEl('div');
  const formMock = makeEl('form');
  formMock.weeks = makeEl('input', { value: '4' });
  formMock.start = makeEl('input', { value: '2026-12-15' });
  root._qs.set('[data-form="profile"]', formMock);
  root._qs.set('[data-form="weekly"]', formMock);
  root._qs.set('[data-form="habit"]', formMock);
  root._qs.set('[data-form="review"]', formMock);
  root._qs.set('[data-form="schedule"]', formMock);
  root._qs.set('[data-form="exam"]', formMock);
  root._qs.set('[data-form="backup"]', formMock);
  root._qs.set('[data-schedule-preview]', makeEl('div'));
  root._qs.set('[data-speech]', makeEl('div'));
  root._qs.set('[data-import]', makeEl('input'));

  const mctx = makeCtx(root);
  page.mount(root, mctx);
  mctx.runCleanups();
  resolveStatus({ state: 'downloading' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(timers, 0, 'không được đặt setTimeout poll 800ms sau khi đã rời #/settings');
});

test('Lỗi 13f: dict.js sessionExamples() chỉ lấy bài status === "done", đọc q.prompt & ex.passages[].text', () => {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: makeStorage(),
  });
  for (const f of [
    'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js',
    'js/domain/toeic.js', 'js/domain/vocab.js', 'js/domain/dict.js',
  ]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const dict = window.TA.dict;
  const state = {
    dictations: [],
    vocab: [],
    exercises: [
      {
        id: 'ex-todo',
        title: 'Chưa làm',
        status: 'todo',
        questions: [{ prompt: 'Please confirm the itinerary before Friday.' }],
        passages: [{ text: 'Please confirm the itinerary before Tuesday.' }],
      },
      {
        id: 'ex-done',
        title: 'Đã xong',
        status: 'done',
        questions: [{ prompt: 'All passengers must keep their itinerary handy at the gate.' }],
        passages: [{ text: 'The updated itinerary includes a morning tour of the factory.' }],
      },
    ],
  };
  const ex = dict.sessionExamples('itinerary', state, { max: 5 });
  assert.equal(ex.length, 2, 'phải lấy đúng 2 câu từ bài status === "done" (q.prompt & passages[].text)');
  assert.ok(ex.some((x) => /passengers must keep their itinerary/.test(x.en)));
  assert.ok(ex.some((x) => /updated itinerary includes/.test(x.en)));
  assert.ok(!ex.some((x) => /Friday|Tuesday/.test(x.en)), 'không được lấy từ bài chưa done');
});

// ============================================================================
// UI US/UK & Tập phát âm offline (word-pronounce.js)
// ============================================================================

test('UI US/UK: review.js, vocab.js/views.js, shared/dict-view.js, visual-dict.js có nút US/UK trực tiếp & review.js gọi TA.speech.prefetch', () => {
  const reviewSrc = read('js/features/review.js');
  const viewsSrc = read('js/features/shared/views.js');
  const dictViewSrc = read('js/features/shared/dict-view.js');
  const visualDictSrc = read('js/features/visual-dict.js');

  assert.match(reviewSrc, /run\.items\[run\.idx \+ 1\][\s\S]{0,200}TA\.speech\.prefetch\(/, 'review.js phải gọi TA.speech.prefetch cho thẻ kế tiếp');
  for (const [name, src] of [
    ['review.js', reviewSrc],
    ['views.js', viewsSrc],
    ['dict-view.js', dictViewSrc],
    ['visual-dict.js', visualDictSrc],
  ]) {
    assert.match(src, /data-accent="us"|data-speech-accent="us"/i, `${name} phải có nút chọn giọng US trực tiếp`);
    assert.match(src, /data-accent="uk"|data-speech-accent="uk"/i, `${name} phải có nút chọn giọng UK trực tiếp`);
  }
});

test('Tập phát âm offline: word-pronounce.js tồn tại, nạp trong index.html, xuất TA.wordPronounce, gọi /pronunciation/check-word qua TA.sw.api.post', async () => {
  const wpPath = path.join(ROOT, 'js/features/shared/word-pronounce.js');
  assert.equal(fs.existsSync(wpPath), true, 'phải có tệp js/features/shared/word-pronounce.js');

  const visualDictMount = read('js/features/visual-dict.js');
  const indexHtml = read('index.html');
  assert.match(indexHtml, /js\/features\/shared\/word-pronounce\.js/, 'index.html phải nạp word-pronounce.js');

  // Kiểm tra trong server mode: gọi /pronunciation/check-word qua TA.sw.api.post (0 gọi mạng ngoài)
  const h = loadSpeechEnv({ mode: 'server' });
  const posted = [];
  h.TA.sw.api.post = async (p, body) => {
    posted.push({ p, body });
    return { status: 'ok', word: 'curb', expected_ipa: 'kɜːrb', phonemes: [] };
  };
  vm.runInContext(read('js/features/shared/word-pronounce.js'), h.ctx, { filename: 'js/features/shared/word-pronounce.js' });
  assert.ok(h.TA.wordPronounce, 'phải xuất TA.wordPronounce');
  assert.equal(typeof h.TA.wordPronounce.check, 'function', 'TA.wordPronounce.check phải là hàm');

  await h.TA.wordPronounce.check('curb', new h.ctx.Blob(['wav'], { type: 'audio/wav' }));
  assert.equal(posted.length, 1);
  assert.equal(posted[0].p, '/pronunciation/check-word');

  // render() trả SafeHTML của TA.h.html: nhúng vào trang khác không hiện thành mã HTML thô, và chữ của thẻ được thoát ký tự
  const embedded = String(h.TA.h.html`<div>${h.TA.wordPronounce.render('a<b')}</div>`);
  assert.match(embedded, /<div class="wp-box" /);
  assert.match(embedded, /data-wp-word="a&lt;b"/);

  // Hiện kết quả đúng dạng bộ máy trả về (web/routes/pronunciation.py): âm theo status, điểm là 0–1, chưa tải mô hình thì không tô âm nào
  const phone = (ipa, status, score, tip = null) => ({ phone: ipa, ipa, status, heard: null, heard_ipa: null, score, tip });
  const ok = h.TA.wordPronounce.renderResult({ status: 'ok', word: 'curb', expected_ipa: 'kɜːrb', phonemes: [phone('k', 'ok', 0.97), phone('b', 'error', 0.2, 'Cần phát âm rõ âm /b/ hơn.')] });
  assert.equal((ok.match(/wp-chip--ok/g) || []).length, 1, 'âm đúng (điểm 0,97) phải là đạt');
  assert.equal((ok.match(/wp-chip--error/g) || []).length, 1, 'âm sai (status error) có kiểu riêng');
  assert.match(ok, /kɜːrb/);
  assert.match(ok, /Cần phát âm rõ âm/);
  const missing = h.TA.wordPronounce.renderResult({ status: 'phoneme_model_missing', word: 'curb', expected_ipa: 'kɜːrb', phonemes: [phone('k', 'ok', null)], message: 'Chưa tải mô hình nhận diện âm vị.' });
  assert.doesNotMatch(missing, /wp-chip/, 'chưa chấm thì không báo âm nào đúng');
  assert.match(missing, /Chưa tải mô hình/);
  assert.match(visualDictMount, /TA\.wordPronounce\.mount\(root, ctx\)/, 'Từ điển Hình ảnh phải gắn sự kiện cho ô Tập phát âm nó vẽ ra');

  // Kiểm tra trong file:// mode: báo rõ không dùng được ở file://
  const hFile = loadSpeechEnv({ mode: 'file' });
  vm.runInContext(read('js/features/shared/word-pronounce.js'), hFile.ctx, { filename: 'js/features/shared/word-pronounce.js' });
  const htmlFile = String(hFile.TA.wordPronounce.render ? hFile.TA.wordPronounce.render('curb') : '');
  assert.match(htmlFile, /Nhịp TOEIC|file:\/\/|Nhip\.cmd/i, 'ở file:// phải báo rõ cần mở bằng Nhịp TOEIC');
});

test('D-05, D-06, D-07: gửi đúng giọng người học chọn; đổi về 16 kHz bằng bộ lọc chung kể cả mic 8 kHz; âm sai và âm cần chú ý khác nhau', async () => {
  const h = loadSpeechEnv({ mode: 'server' });
  Object.assign(h.ctx, { FormData, Blob, Float32Array });
  const gui = [];
  h.TA.sw.api.post = async (p, body) => { gui.push(body); return { status: 'ok', phonemes: [] }; };
  vm.runInContext(read('js/features/sw-recorder.js'), h.ctx, { filename: 'js/features/sw-recorder.js' });
  vm.runInContext(read('js/features/shared/word-pronounce.js'), h.ctx, { filename: 'js/features/shared/word-pronounce.js' });
  const W = h.TA.wordPronounce;
  for (const [chon, mong] of [['uk', 'uk'], ['us', 'us'], ['au', 'uk'], ['ca', 'us'], ['rotate', 'us']]) {
    h.TA.speech.cfg = () => ({ accent: chon });
    await W.check('schedule', new h.ctx.Blob(['x']));
    assert.equal(gui.at(-1).get('accent'), mong, chon);
  }
  assert.equal(W.encodeWav16k(new h.ctx.Float32Array(8000), 8000).size, 44 + 32000, '1 giây ở 8 kHz vẫn là 1 giây ở 16 kHz');
  assert.equal(W.encodeWav16k(new h.ctx.Float32Array(48000), 48000).size, 44 + 32000);
  const am = (ipa, status) => ({ phone: ipa, ipa, status, tip: null });
  const ra = W.renderResult({ status: 'ok', phonemes: [am('a', 'ok'), am('b', 'warn'), am('c', 'error')] });
  assert.match(ra, /wp-chip--warn"[^>]*title="Cần chú ý"[^>]*>b</);
  assert.match(ra, /wp-chip--error"[^>]*title="Chưa đúng"[^>]*>c</);
  assert.match(ra, /sr-only/, 'trình đọc màn hình cũng biết âm nào sai');
});
