/**
 * Tra nhanh Merriam-Webster (mw.js, mw.css): làm sạch từ, mở cửa sổ nhỏ, nút nổi kéo thả, cài đặt và ẩn khi thi thật trong vm.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));   // đối tượng từ ngữ cảnh vm → đối tượng thường (deepEqual)
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ---------- DOM giả tối thiểu ----------
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

class FakeTarget {
  constructor() { this.listeners = []; this.parentNode = null; }
  addEventListener(type, fn, opts) { this.listeners.push({ type, fn, capture: opts === true || !!(opts && opts.capture) }); }
  removeEventListener(type, fn, opts) {
    const capture = opts === true || !!(opts && opts.capture);
    this.listeners = this.listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture));
  }
}

/** Gửi sự kiện từ `target`: bắt từ gốc xuống, rồi đích, rồi nổi bọt lên (stopPropagation dừng ở nút kế tiếp). */
function dispatch(target, type, init = {}) {
  const ev = {
    type, target, defaultPrevented: false, cancelable: true, bubbles: true, stopped: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...init,
  };
  const path = [];
  for (let n = target; n; n = n.parentNode) path.push(n);
  const run = (node, capture, atTarget) => {
    ev.currentTarget = node;
    for (const l of [...node.listeners]) if (l.type === type && (atTarget || l.capture === capture)) l.fn(ev);
  };
  for (let i = path.length - 1; i > 0 && !ev.stopped; i--) run(path[i], true, false);
  if (!ev.stopped) run(path[0], false, true);
  for (let i = 1; i < path.length && !ev.stopped; i++) run(path[i], false, false);
  return ev;
}

const simple = (el, part) => {
  let rest = part.trim();
  const tag = /^[a-zA-Z][\w-]*/.exec(rest);
  if (tag) { if (el.tagName.toLowerCase() !== tag[0].toLowerCase()) return false; rest = rest.slice(tag[0].length); }
  while (rest) {
    let t;
    if ((t = /^#([\w-]+)/.exec(rest))) { if (el.attrs.id !== t[1]) return false; }
    else if ((t = /^\.([\w-]+)/.exec(rest))) { if (!el.cls.has(t[1])) return false; }
    else if ((t = /^\[([\w-]+)(?:=(?:"([^"]*)"|([^\]]*)))?\]/.exec(rest))) {
      const v = el.attrs[t[1]];
      const want = t[2] !== undefined ? t[2] : t[3];
      if (v === undefined || (want !== undefined && v !== want)) return false;
    } else throw new Error(`bộ chọn chưa hỗ trợ trong DOM giả: ${part}`);
    rest = rest.slice(t[0].length);
  }
  return true;
};

class FakeEl extends FakeTarget {
  constructor(tag, doc) {
    super();
    this.doc = doc; this.tagName = String(tag).toUpperCase(); this.nodeType = 1;
    this.attrs = {}; this.children = []; this.cls = new Set(); this.dataset = {}; this.isConnected = false;
    this.props = {}; this.style = { props: {}, setProperty(k, v) { this.props[k] = v; } };
    this.hidden = false; this.value = ''; this._text = ''; this._html = ''; this.id = '';
    this.rect = { left: 0, top: 0, width: 0, height: 0 };
    this.focused = 0; this.clicks = 0; this.selected = 0; this.captured = null; this.isContentEditable = false;
  }
  get className() { return [...this.cls].join(' '); }
  set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const c = this.cls;
    return { add: (...x) => x.forEach((i) => c.add(i)), remove: (...x) => x.forEach((i) => c.delete(i)), contains: (i) => c.has(i), toggle: (i, on) => (on === undefined ? (c.has(i) ? c.delete(i) : c.add(i)) : on ? c.add(i) : c.delete(i)) };
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'class') this.className = v;
    else if (k === 'hidden') this.hidden = true;
    else if (k === 'id') this.id = String(v);
    else if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
  }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; if (k === 'hidden') this.hidden = false; if (k.startsWith('data-')) delete this.dataset[camel(k.slice(5))]; }
  hasAttribute(k) { return k in this.attrs; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { for (const c of this.children) { c.parentNode = null; c.setConnected(false); } this.children = []; this._text = String(v); }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); }   // không phân tích: chỉ ghi lại
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  setConnected(on) { this.isConnected = on; for (const c of this.children) c.setConnected(on); }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this; this.children.push(c); c.setConnected(this.isConnected);
    return c;
  }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; c.setConnected(false); return c; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  matches(sel) { return String(sel).split(',').some((p) => simple(this, p)); }
  closest(sel) { for (let x = this; x && x.matches; x = x.parentNode) if (x.matches(sel)) return x; return null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { this.doc.activeElement = this; this.focused += 1; }
  blur() { if (this.doc.activeElement === this) this.doc.activeElement = this.doc.body; }
  select() { this.selected += 1; }
  click() { this.clicks += 1; dispatch(this, 'click', {}); }
  getBoundingClientRect() { const r = this.rect; return { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height }; }
  setPointerCapture(id) { this.captured = id; }
  releasePointerCapture() { this.captured = null; }
}

function fakeStorage() {
  return {
    map: new Map(), broken: false,
    getItem(k) { if (this.broken) throw new Error('bị chặn'); return this.map.has(k) ? this.map.get(k) : null; },
    setItem(k, v) { if (this.broken) throw new Error('bị chặn'); this.map.set(k, String(v)); },
    removeItem(k) { if (this.broken) throw new Error('bị chặn'); this.map.delete(k); },
  };
}

function fakeTimers() {
  let now = 0; let seq = 0; let q = [];
  return {
    setTimeout(fn, ms = 0) { seq += 1; q.push({ id: seq, at: now + ms, fn }); return seq; },
    clearTimeout(id) { q = q.filter((t) => t.id !== id); },
    /** Chạy mọi hàm hẹn giờ đến hạn trong ms mili giây tới, theo thứ tự thời gian. */
    tick(ms) {
      const end = now + ms;
      for (;;) {
        q.sort((a, b) => a.at - b.at || a.id - b.id);
        const t = q[0];
        if (!t || t.at > end) break;
        q.shift(); now = t.at; t.fn();
      }
      now = end;
    },
    get pending() { return q.length; },
  };
}

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dict-rank.js'];
const UI = ['js/features/shared/views.js', 'js/features/shared/dict-view.js', 'js/features/shared/dict-engine.js'];

/**
 * Nạp ứng dụng (core, domain, thẻ từ điển, mw.js) trong vm với DOM giả. Kho giả: get/update trên một trạng thái trong bộ nhớ
 * (update phát store:change như thật). route: đối tượng giống TA.router.current. withMw=false: không nạp mw.js (như test từ điển).
 */
function load({ mw = {}, route = null, coarse = false, withMw = true, size = [1280, 800] } = {}) {
  const doc = new FakeTarget();
  doc.nodeType = 9;
  doc.body = new FakeEl('body', doc);
  doc.body.isConnected = true;
  doc.body.parentNode = doc;
  doc.activeElement = doc.body;
  doc.createElement = (tag) => new FakeEl(tag, doc);
  doc.getElementById = (id) => doc.body.querySelectorAll(`#${id}`)[0] || null;
  doc.querySelector = (sel) => doc.body.querySelector(sel);
  const ls = fakeStorage();
  const timers = fakeTimers();
  const win = new FakeTarget();
  const env = { coarse, selection: null, opened: [], popups: [], openAs: 'window', throwOnOpen: false };
  Object.assign(win, {
    innerWidth: size[0], innerHeight: size[1], outerWidth: size[0] + 20, screenX: 100, screenY: 20, TA_CONTENT: null,
    open(...args) {
      env.opened.push(args);
      if (env.throwOnOpen) throw new Error('chặn');
      if (env.openAs === 'blocked') return null;
      const w = { closed: env.openAs === 'closed', focused: 0, focus() { this.focused += 1; } };
      env.popups.push(w);
      return w;
    },
    matchMedia: () => ({ matches: env.coarse }),
    getSelection: () => env.selection,
  });
  const ctx = vm.createContext({
    window: win, document: doc, localStorage: ls, console, Intl, Date, Math, JSON, URL, URLSearchParams, Blob: class {},
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, setInterval() {}, clearInterval() {},
    location: { hash: '', protocol: 'file:' },
  });
  for (const f of [...CORE, ...DOMAIN, ...UI, ...(withMw ? ['js/features/mw.js'] : [])]) vm.runInContext(read(f), ctx, { filename: f });
  const TA = win.TA;
  const state = TA.store.defaults();
  Object.assign(state.settings.mw, mw);
  TA.store.get = () => state;
  TA.store.update = (fn, o) => { fn(state); TA.bus.emit('store:change', { quiet: !!(o && o.quiet) }); };
  const h = { route };
  TA.router = { get current() { return h.route; } };
  const toasts = [];
  TA.ui = { toast: (message, opts) => toasts.push({ message, opts }), announce() {} };
  // Phần tử trang để thử: vùng nội dung và thanh đầu trang giả không cần (bounds dùng giá trị mặc định)
  const emit = (name, p) => TA.bus.emit(name, p);
  return { TA, win, doc, ls, timers, env, state, toasts, h, emit, fire: (type, init) => { for (const l of [...win.listeners]) if (l.type === type) l.fn({ type, ...init }); } };
}

const pos = (a) => clone(a.TA.mw.loadPos());
const stored = (a, k) => { const v = a.ls.map.get(k); return v === undefined ? undefined : JSON.parse(v); };
/** Chữ đang bôi đen giả: text, rect của dòng cuối, anchor (phần tử chứa) và collapsed. */
const select = (a, text, { rect = { left: 300, top: 200, right: 360, bottom: 220, width: 60, height: 20 }, anchor = null, collapsed = false } = {}) => {
  const node = anchor || a.doc.body;
  a.env.selection = text == null ? null : {
    isCollapsed: collapsed, rangeCount: 1, anchorNode: node, toString: () => text,
    getRangeAt: () => ({ getClientRects: () => [rect], getBoundingClientRect: () => rect }),
  };
  a.doc.listeners.filter((l) => l.type === 'selectionchange').forEach((l) => l.fn({ type: 'selectionchange' }));
};
const ptr = (a, el, type, x = 0, y = 0, extra = {}) => dispatch(el, type, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, ...extra });
const key = (a, el, k, init = {}) => dispatch(el, 'keydown', { key: k, code: '', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...init });
const altM = (a, init = {}) => key(a, a.doc.activeElement, 'm', { altKey: true, code: 'KeyM', ...init });
const MW = 'https://www.merriam-webster.com/dictionary/';
const LD = 'https://www.britannica.com/dictionary/';

// ---------- Hàm thuần: từ tra, địa chỉ, bôi đen ----------
test('clean: cắt khoảng trắng, dấu nháy cong thành thẳng, bỏ ký tự rộng 0, ghép chữ; chỉ chữ cái tiếng Anh, dấu cách, dấu nháy, gạch nối, tối đa 60 ký tự', () => {
  const { TA } = load();
  const c = TA.mw.clean;
  for (const [raw, want] of [
    ['agenda', 'agenda'], ['  take   off ', 'take off'], ['don\u2019t', 'don\'t'], ['mother-in-law', 'mother-in-law'], ['Paris', 'Paris'],
    ['\uFB01nance', 'finance'], ['take\u00A0off', 'take off'], ['ag\u200Benda', 'agenda'], ['agen\u00ADda', 'agenda'], ['foo\nbar', 'foo bar'],
    ['well\u2011known', 'well-known'], ['a'.repeat(60), 'a'.repeat(60)], ['café', 'café'], ['résumé', 'résumé'],
  ]) assert.equal(c(raw), want, JSON.stringify(raw));
  for (const raw of [
    '', '   ', null, undefined, 'a'.repeat(61), 'đơn', 'buổi học', 'agenda1', '5', 'rock & roll', '\'til', 'don\'t\'', 'a--b', 'well - known', 'a  -b',
    '<b>x</b>', '<script>alert(1)</script>', 'https://evil.example/', 'agenda/../x', 'a.b', 'e.g.', 'hello, world', '\u00BD', '\u{1f600}',
  ]) assert.equal(c(raw), '', JSON.stringify(raw));
  assert.equal(c(12345), '', 'số không phải từ');
});

test('urlFor: gốc cố định cộng encodeURIComponent của từ đã làm sạch; không hợp lệ thì rỗng; trang lạ về Merriam-Webster', () => {
  const { TA } = load();
  const u = TA.mw.urlFor;
  assert.equal(u('agenda', 'mw'), `${MW}agenda`);
  assert.equal(u('agenda', 'learners'), `${LD}agenda`);
  assert.equal(u('take off', 'mw'), `${MW}take%20off`, 'khoảng trắng mã hoá %20');
  assert.equal(u('don\u2019t', 'mw'), `${MW}don't`, 'dấu nháy thẳng giữ nguyên');
  assert.equal(u('  Paris ', 'learners'), `${LD}Paris`);
  assert.equal(u('agenda'), `${MW}agenda`, 'không chọn trang: Merriam-Webster');
  for (const site of ['x', '', null, '__proto__', 'constructor', 'toString']) assert.equal(u('agenda', site), `${MW}agenda`, String(site));
  for (const bad of ['', 'buổi', 'a'.repeat(61), '5', '../../etc/passwd', 'a?b', 'a#b', 'a%20b', 'javascript:alert(1)', 'a/b']) assert.equal(u(bad, 'mw'), '', bad);
  // Mọi địa chỉ đều bắt đầu bằng đúng một trong hai gốc và phần còn lại chỉ có ký tự an toàn
  for (const w of ['agenda', 'take off', 'mother-in-law', 'don\'t', 'a b c d']) {
    for (const base of [MW, LD]) {
      const url = u(w, base === MW ? 'mw' : 'learners');
      assert.ok(url.startsWith(base));
      assert.match(url.slice(base.length), /^[A-Za-z0-9%'-]+$/);
      assert.equal(new URL(url).host, new URL(base).host);
    }
  }
});

test('fromSelection: 1–4 từ tiếng Anh, bỏ dấu câu ở hai đầu; chữ Việt có dấu, số, dấu câu ở giữa, vùng chọn dài đều bị loại', () => {
  const { TA } = load();
  const f = TA.mw.fromSelection;
  for (const [raw, want] of [
    ['reimburse', 'reimburse'], [' reimburse, ', 'reimburse'], ['“reimburse”', 'reimburse'], ['(take off)', 'take off'],
    ['take off the hook', 'take off the hook'], ['e-mail.', 'e-mail'], ['don\'t.', 'don\'t'], ['—schedule—', 'schedule'],
    ['\uFB01nance', 'finance'], ['take\noff', 'take off'], ['students\'', 'students'], ['  Please   reimburse  ', 'Please reimburse'],
    ['"mother-in-law"', 'mother-in-law'], ['TOEIC', 'TOEIC'], ['It\u2019s', 'It\'s'], ['café.', 'café'],
  ]) assert.equal(f(raw), want, JSON.stringify(raw));
  for (const raw of [
    '', ' ', null, undefined, 'a', 'one two three four five', 'however, the', 'Part 5', '5', '3 days', 'Ôn tập', 'buổi học', 'đơn',
    'x'.repeat(401), 'a'.repeat(61), '- -', '...', 'e.g.', 'a b c d e', 'https://x.y', '<b>x</b>',
  ]) assert.equal(f(raw), '', JSON.stringify(raw));
  assert.equal(f('one two three four'), 'one two three four', 'bốn từ là tối đa');
  assert.equal(f('Ônin'), '', 'chữ có dấu ở đầu không bị cắt thành từ tiếng Anh');
});

// ---------- Hàm thuần: vị trí ----------
const BOX = { w: 1280, h: 800, margin: 12, top: 68, bottom: 20 };

test('normPos: vị trí hỏng về mặc định (mép phải, sát đáy), y kẹp 0..1, mép chỉ l hoặc r', () => {
  const { TA } = load();
  const n = (v) => clone(TA.mw.normPos(v));
  assert.deepEqual(n(null), { s: 'r', y: 1 });
  assert.deepEqual(n(undefined), { s: 'r', y: 1 });
  assert.deepEqual(n({ s: 'l', y: 0.4 }), { s: 'l', y: 0.4 });
  assert.deepEqual(n({ s: 'x', y: 'a' }), { s: 'r', y: 1 });
  assert.deepEqual(n({ s: 'l', y: -3 }), { s: 'l', y: 0 });
  assert.deepEqual(n({ s: 'r', y: 7 }), { s: 'r', y: 1 });
  assert.deepEqual(n({ s: 'l', y: NaN }), { s: 'l', y: 1 });
  assert.deepEqual(n({ s: 'l', y: null }), { s: 'l', y: 1 });
  assert.deepEqual(n('l'), { s: 'r', y: 1 });
  assert.deepEqual(n([1, 2]), { s: 'r', y: 1 });
});

test('placeFab, snapPos: nút sát mép trái hoặc phải, độ cao theo tỉ lệ trên quãng từ thanh đầu trang tới sát đáy; thả thì bám mép gần nhất', () => {
  const { TA } = load();
  const place = (p, size = 40, b = BOX) => clone(TA.mw.placeFab(p, size, b));
  const snap = (x, y, size = 40, b = BOX) => clone(TA.mw.snapPos(x, y, size, b));
  assert.deepEqual(place({ s: 'r', y: 1 }), { x: 1228, y: 740 }, 'mặc định: góc dưới phải');
  assert.deepEqual(place({ s: 'l', y: 0 }), { x: 12, y: 68 });
  assert.deepEqual(place({ s: 'l', y: 0.5 }), { x: 12, y: 404 });
  assert.deepEqual(place(null), { x: 1228, y: 740 });
  assert.deepEqual(place({ s: 'r', y: 1 }, 48, { ...BOX, w: 375, h: 700, bottom: 78 }), { x: 315, y: 574 }, '375 px: trên tab bar (cao 66 + 12)');
  assert.deepEqual(place({ s: 'r', y: 0.7 }, 40, { w: 300, h: 100, margin: 12, top: 68, bottom: 20 }), { x: 248, y: 68 }, 'khung quá thấp: nút ở dưới thanh đầu trang');
  // Thả: nửa trái → mép trái, nửa phải → mép phải; giữ độ cao, kẹp trong khung
  assert.deepEqual(snap(280, 330), { s: 'l', y: 0.39 });
  assert.deepEqual(snap(1000, 330), { s: 'r', y: 0.39 });
  assert.equal(snap(619, 100).s, 'l', 'tâm nút (639) dưới nửa chiều rộng: mép trái');
  assert.equal(snap(620, 100).s, 'r', 'tâm nút đúng giữa (640): mép phải');
  assert.equal(snap(621, 100).s, 'r');
  assert.equal(snap(100, -50).y, 0);
  assert.equal(snap(100, 5000).y, 1);
  assert.equal(snap(100, 68).y, 0);
  assert.equal(snap(100, 740).y, 1);
  assert.deepEqual(snap(10, 50, 40, { w: 300, h: 100, margin: 12, top: 68, bottom: 20 }), { s: 'l', y: 0 }, 'khung quá thấp: y = 0');
  // Đi một vòng: đặt rồi thả đúng chỗ thì ra lại đúng vị trí
  for (const p of [{ s: 'l', y: 0 }, { s: 'l', y: 0.25 }, { s: 'r', y: 0.5 }, { s: 'r', y: 1 }]) {
    const xy = place(p);
    const back = snap(xy.x, xy.y);
    assert.equal(back.s, p.s);
    assert.ok(Math.abs(back.y - p.y) < 0.002, JSON.stringify([p, back]));
  }
});

test('placeSel: biểu tượng dưới đầu cuối vùng chọn (màn cảm ứng cách xa hơn), hết chỗ phía dưới thì lên trên, kẹp trong màn hình', () => {
  const { TA } = load();
  const r = { left: 300, top: 200, right: 360, bottom: 220 };
  const p = (rect, size = 32, w = 1280, h = 800, touch = false) => clone(TA.mw.placeSel(rect, size, w, h, touch));
  assert.deepEqual(p(r), { x: 344, y: 226 });
  assert.deepEqual(p(r, 44, 1280, 800, true), { x: 338, y: 250 }, 'cảm ứng: cách 30 px để không đè tay cầm của vùng chọn');
  assert.deepEqual(p({ ...r, top: 760, bottom: 780 }), { x: 344, y: 722 }, 'sát đáy: lên trên vùng chọn');
  assert.deepEqual(p({ ...r, left: 1200, right: 1270 }), { x: 1240, y: 226 }, 'sát mép phải: kẹp lại');
  assert.deepEqual(p({ ...r, left: 0, right: 4 }), { x: 8, y: 226 }, 'sát mép trái: kẹp lại');
  assert.equal(p({ left: 0, top: 0, right: 10, bottom: 10 }, 32, 1280, 40).y, 8, 'màn rất thấp: không ra khỏi màn');
});

test('popupFeatures: cửa sổ nhỏ 520 × 720, bên phải cửa sổ ứng dụng (cùng màn hình), tên và đặc điểm đúng khi tra', () => {
  const a = load();
  assert.equal(a.TA.mw.popupFeatures(), 'popup,width=520,height=720,left=864,top=68');   // 100 + (1300 - 520 - 16), 20 + 48
  a.win.screenX = undefined; a.win.screenLeft = 50; a.win.screenY = undefined; a.win.screenTop = 10; a.win.outerWidth = undefined; a.win.innerWidth = 900;
  assert.equal(a.TA.mw.popupFeatures(), 'popup,width=520,height=720,left=414,top=58', 'không có screenX, outerWidth thì dùng screenLeft, innerWidth');
  a.win.screenLeft = -1500; a.win.innerWidth = 1000;
  assert.match(a.TA.mw.popupFeatures(), /left=-1036,/, 'cửa sổ ứng dụng ở màn hình bên trái: giữ toạ độ âm');
  a.win.screenLeft = undefined; a.win.screenTop = undefined; a.win.innerWidth = 100;
  assert.equal(a.TA.mw.popupFeatures(), 'popup,width=520,height=720,left=0,top=48', 'cửa sổ hẹp hơn cửa sổ nhỏ: không lùi ra khỏi mép trái');
});

// ---------- Mở trang tra ----------
test('open: window.open đúng địa chỉ, dùng chung 1 tên cửa sổ nhip-dict, kích thước 520 × 720, rồi focus(); từ gần đây được ghi nhớ', () => {
  const a = load();
  assert.equal(a.TA.mw.open('  Take   Off '), true);
  assert.equal(a.env.opened.length, 1);
  const [url, name, feats] = a.env.opened[0];
  assert.equal(url, `${MW}Take%20Off`);
  assert.equal(name, 'nhip-dict');
  assert.match(feats, /^popup,width=520,height=720,left=-?\d+,top=-?\d+$/);
  assert.equal(a.env.popups[0].focused, 1, 'focus() cửa sổ nhỏ');
  assert.deepEqual(clone(a.TA.mw.recent()), ['Take Off']);
  assert.equal(a.toasts.length, 0, 'tra được thì không báo gì');
  // Lần sau: cùng tên cửa sổ (trình duyệt dùng lại cửa sổ đó), focus() lại
  a.TA.mw.open('agenda');
  assert.deepEqual(a.env.opened.map((x) => x[1]), ['nhip-dict', 'nhip-dict']);
  assert.equal(a.env.opened[1][0], `${MW}agenda`);
  assert.deepEqual(clone(a.TA.mw.recent()), ['agenda', 'Take Off']);
  // Learner's
  a.state.settings.mw.site = 'learners';
  a.TA.mw.open('agenda');
  assert.equal(a.env.opened[2][0], `${LD}agenda`);
  assert.equal(a.env.opened.length, 3);
});

test('open: từ không hợp lệ thì không mở gì, có toast (trừ khi quiet); ô tra tự báo trong ô', () => {
  const a = load();
  for (const bad of ['', 'buổi học', 'agenda 1', 'x'.repeat(61), '<b>', null]) assert.equal(a.TA.mw.open(bad), false, String(bad));
  assert.equal(a.env.opened.length, 0);
  assert.equal(a.toasts.length, 6);
  assert.match(a.toasts[0].message, /Chỉ tra được từ hoặc cụm từ tiếng Anh/);
  a.toasts.length = 0;
  assert.equal(a.TA.mw.open('buổi', { quiet: true }), false);
  assert.equal(a.toasts.length, 0);
  assert.deepEqual(clone(a.TA.mw.recent()), [], 'từ không hợp lệ không vào danh sách gần đây');
});

test('open: trình duyệt chặn cửa sổ bật lên (null, cửa sổ đã đóng, ném lỗi) → mở tab mới bằng liên kết rel="noopener noreferrer" và báo bằng toast', () => {
  for (const mode of ['blocked', 'closed', 'throw']) {
    const a = load();
    if (mode === 'throw') a.env.throwOnOpen = true; else a.env.openAs = mode;
    assert.equal(a.TA.mw.open('budget'), true, mode);
    const link = [...a.doc.body.children, ...[]].find((e) => e.tagName === 'A');
    assert.equal(link, undefined, `${mode}: liên kết tạm đã được gỡ khỏi trang`);
    assert.equal(a.toasts.length, 1, mode);
    const t = a.toasts[0];
    assert.match(t.message, /Trình duyệt chặn cửa sổ nhỏ nên “budget” mở ở tab mới/, mode);
    assert.match(t.message, /Cho phép cửa sổ bật lên/);
    assert.equal(t.opts.type, 'info');
    assert.equal(t.opts.action.label, 'Mở lại');
    assert.deepEqual(clone(a.TA.mw.recent()), ['budget'], 'vẫn ghi nhớ từ');
  }
  // Liên kết: đúng địa chỉ, tab mới, noopener noreferrer, được bấm một lần rồi gỡ; nút "Mở lại" bấm thêm một liên kết
  const a = load();
  a.env.openAs = 'blocked';
  const made = [];
  const create = a.doc.createElement;
  a.doc.createElement = (tag) => { const e = create(tag); if (tag === 'a') made.push(e); return e; };
  a.TA.mw.open('take off');
  assert.equal(made.length, 1);
  const [link] = made;
  assert.deepEqual([link.href, link.target, link.rel, link.clicks, link.isConnected], [`${MW}take%20off`, '_blank', 'noopener noreferrer', 1, false]);
  a.toasts[0].opts.action.run();
  assert.equal(made.length, 2);
  assert.deepEqual([made[1].href, made[1].target, made[1].rel, made[1].clicks], [`${MW}take%20off`, '_blank', 'noopener noreferrer', 1]);
});

test('Giữ mối liên hệ opener của cửa sổ nhỏ để dùng lại được cửa sổ (không đặt w.opener = null): mã nguồn nói rõ lý do', () => {
  const src = read('js/features/mw.js');
  assert.doesNotMatch(src.replace(/\/\*[\s\S]*?\*\//g, ''), /\.opener\s*=/, 'mw.js không gán opener');
  assert.match(src, /KHÔNG đặt w\.opener = null/);
  assert.match(src, /rel = 'noopener noreferrer'/, 'tab mở khi bị chặn thì cắt opener');
});

// ---------- Cài đặt: mặc định, chuẩn hoá ----------
test('settings.mw: mặc định bật cả hai, Merriam-Webster; dữ liệu cũ được điền mặc định; giá trị hỏng về mặc định, giá trị đúng giữ nguyên; không đổi SCHEMA', () => {
  const { TA } = load();
  const S = TA.store;
  assert.deepEqual(clone(S.defaults().settings.mw), { fab: true, selection: true, site: 'mw' });
  assert.equal(S.SCHEMA, 4, 'cài đặt mới không đổi schema (normalize điền mặc định)');
  const old = S.migrate({ version: 4, settings: { name: 'Hiếu', dict: { online: true } } });
  assert.deepEqual(clone(old.settings.mw), { fab: true, selection: true, site: 'mw' });
  assert.equal(old.settings.name, 'Hiếu');
  assert.deepEqual(clone(S.migrate({ version: 3, settings: {} }).settings.mw), { fab: true, selection: true, site: 'mw' }, 'bản 3 lên bản 4 cũng có');
  const bad = S.migrate({ version: 4, settings: { mw: { fab: 'no', selection: 0, site: 'x' } } });
  assert.deepEqual(clone(bad.settings.mw), { fab: true, selection: true, site: 'mw' });
  for (const site of ['__proto__', 'constructor', 'toString', '', null, 5, 'MW']) assert.equal(S.migrate({ version: 4, settings: { mw: { site } } }).settings.mw.site, 'mw', String(site));
  for (const m of [null, 'x', 5, [], [true]]) assert.deepEqual(clone(S.migrate({ version: 4, settings: { mw: m } }).settings.mw), { fab: true, selection: true, site: 'mw' }, JSON.stringify(m));
  const good = S.migrate({ version: 4, settings: { mw: { fab: false, selection: false, site: 'learners' } } });
  assert.deepEqual(clone(good.settings.mw), { fab: false, selection: false, site: 'learners' });
  assert.deepEqual(clone(S.migrate(clone(good)).settings.mw), clone(good.settings.mw), 'chạy lại không đổi gì');
  assert.deepEqual(clone(S.migrate({ version: 4, settings: { mw: { fab: false } } }).settings.mw), { fab: false, selection: true, site: 'mw' }, 'trường thiếu lấy mặc định, trường có giữ');
});

test('Cài đặt → Tra nhanh Merriam-Webster: mục có hai công tắc và hai nút chọn trang, đặt trước mục Chép chính tả; mw.js lắng nghe, lưu ngay không vẽ lại trang', () => {
  const settings = read('js/features/settings.js');
  assert.match(settings, /function mwSection\(state\)/);
  assert.equal((settings.match(/\$\{mwSection\(state\)\}/g) || []).length, 1, 'đúng một dòng gọi');
  assert.ok(settings.indexOf('${dictSection(state)}') < settings.indexOf('${mwSection(state)}') && settings.indexOf('${mwSection(state)}') < settings.indexOf('${dictationSection(state)}'));
  assert.match(settings, /<section class="settings-section" id="tra-nhanh">/);
  for (const k of ['fab', 'selection']) assert.match(settings, new RegExp(`<input type="checkbox" data-mw-opt="${k}"\\$\\{attr\\('checked', mw\\.${k} !== false\\)\\}>`));
  assert.match(settings, /data-mw-site="mw" aria-pressed="\$\{site === 'mw'\}">Merriam-Webster</);
  assert.match(settings, /data-mw-site="learners" aria-pressed="\$\{site === 'learners'\}">Learner's</);
  assert.doesNotMatch(settings.slice(settings.indexOf('function mwSection'), settings.indexOf('function dictationSection')), /fetch\(|https?:\/\//, 'mục Cài đặt không gọi mạng, không chứa địa chỉ');
});

// ---------- Nút nổi: vẽ theo cài đặt ----------
test('Cài đặt tắt nút nổi thì không vẽ nút; bật thì có đúng một nút (sync nhiều lần không nhân đôi); tắt lại thì gỡ', () => {
  const off = load({ mw: { fab: false } });
  off.emit('route:change', {});
  off.timers.tick(10);
  assert.equal(off.doc.body.querySelectorAll('.mw-fab').length, 0, 'tắt: không vẽ nút');
  const a = load();
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 0, 'trước lần vẽ trang đầu tiên (kho chưa nạp) chưa có nút');
  a.emit('route:change', {});
  a.emit('route:change', {});
  a.TA.mw.sync();
  const fabs = a.doc.body.querySelectorAll('.mw-fab');
  assert.equal(fabs.length, 1);
  const fab = fabs[0];
  assert.equal(fab.tagName, 'BUTTON');
  assert.equal(fab.getAttribute('type'), 'button');
  assert.equal(fab.getAttribute('aria-label'), 'Tra nhanh Merriam-Webster');
  assert.equal(fab.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(fab.getAttribute('aria-expanded'), 'false');
  assert.equal(fab.getAttribute('aria-keyshortcuts'), 'Alt+M');
  assert.equal(fab.getAttribute('aria-controls'), 'mw-pop');
  assert.match(fab.getAttribute('title'), /Alt M/);
  assert.match(fab.innerHTML, /<svg[^>]*width="22"[^>]*>/, 'có biểu tượng');
  assert.deepEqual([fab.style.props['--mw-x'], fab.style.props['--mw-y']], ['1228px', '740px'], 'mặc định: góc dưới phải');
  // Tắt trong Cài đặt: gỡ ngay
  a.TA.store.update((s) => { s.settings.mw.fab = false; }, { quiet: true });
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 0);
  assert.equal(fab.isConnected, false);
  a.TA.store.update((s) => { s.settings.mw.fab = true; }, { quiet: true });
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1, 'bật lại: nút có lại');
  assert.equal(a.TA.mw.ui().fab, fab, 'dùng lại cùng một phần tử');
});

test('Công tắc và nút chọn trang trong Cài đặt (data-mw-opt, data-mw-site): lưu vào settings.mw, áp dụng ngay, đổi aria-pressed', () => {
  const a = load();
  a.emit('route:change', {});
  const mk = (tag, attrs, parent = a.doc.body) => { const e = a.doc.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.appendChild(e); return e; };
  const group = mk('div', { role: 'group' });
  const bMw = mk('button', { 'data-mw-site': 'mw', 'aria-pressed': 'true' }, group);
  const bLd = mk('button', { 'data-mw-site': 'learners', 'aria-pressed': 'false' }, group);
  bLd.click();
  assert.equal(a.state.settings.mw.site, 'learners');
  assert.deepEqual([bMw.getAttribute('aria-pressed'), bLd.getAttribute('aria-pressed')], ['false', 'true']);
  a.TA.mw.open('agenda');
  assert.equal(a.env.opened[0][0], `${LD}agenda`, 'tra bằng Learner\'s ngay sau khi chọn');
  bMw.click();
  assert.deepEqual([a.state.settings.mw.site, bMw.getAttribute('aria-pressed'), bLd.getAttribute('aria-pressed')], ['mw', 'true', 'false']);
  mk('button', { 'data-mw-site': 'evil' }, group).click();
  assert.equal(a.state.settings.mw.site, 'mw', 'trang lạ bị bỏ qua');
  // Hộp kiểm
  const box = mk('input', { type: 'checkbox', 'data-mw-opt': 'fab' });
  box.checked = false;
  dispatch(box, 'change');
  assert.deepEqual(clone(a.state.settings.mw), { fab: false, selection: true, site: 'mw' });
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 0, 'bỏ chọn: nút nổi biến mất ngay');
  box.checked = true;
  dispatch(box, 'change');
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1);
  const sel = mk('input', { type: 'checkbox', 'data-mw-opt': 'selection' });
  sel.checked = false;
  dispatch(sel, 'change');
  assert.equal(a.state.settings.mw.selection, false);
  const other = mk('input', { type: 'checkbox', 'data-mw-opt': 'site' });
  other.checked = false;
  dispatch(other, 'change');
  assert.deepEqual(clone(a.state.settings.mw), { fab: true, selection: false, site: 'mw' }, 'khoá lạ không ghi vào cài đặt');
});

// ---------- Nút nổi: kéo thả, bám mép, nhớ vị trí ----------
const placed = (a) => {
  const fab = a.TA.mw.ui().fab;
  const r = { left: parseFloat(fab.style.props['--mw-x']), top: parseFloat(fab.style.props['--mw-y']), width: 40, height: 40 };
  fab.rect = r;   // DOM giả không tự đo: ghi lại chỗ nút đang đặt
  return { fab, ...r };
};

test('Kéo nút: theo con trỏ trong khung, thả thì bám mép trái hoặc phải gần nhất, giữ độ cao, lưu vào localStorage; không mở ô tra sau khi kéo', () => {
  const a = load();
  a.emit('route:change', {});
  let { fab, left, top } = placed(a);
  const cx = left + 20; const cy = top + 20;   // 1248, 760
  ptr(a, fab, 'pointerdown', cx, cy);
  assert.equal(fab.captured, 1, 'bắt con trỏ để kéo ra ngoài nút vẫn nhận sự kiện');
  ptr(a, fab, 'pointermove', cx - 3, cy - 3);
  assert.equal(fab.cls.has('is-dragging'), false, 'dưới 6 px chưa tính là kéo');
  ptr(a, fab, 'pointermove', 300, 350);
  assert.equal(fab.cls.has('is-dragging'), true);
  assert.deepEqual([fab.style.props['--mw-x'], fab.style.props['--mw-y']], ['280px', '330px'], 'theo con trỏ (tâm nút ở con trỏ)');
  ptr(a, fab, 'pointermove', -500, 5000);
  assert.deepEqual([fab.style.props['--mw-x'], fab.style.props['--mw-y']], ['12px', '740px'], 'kẹp trong khung: cách mép 12 px, trên tab bar (đáy 20 px)');
  ptr(a, fab, 'pointermove', 300, 350);
  ptr(a, fab, 'pointerup', 300, 350);
  assert.equal(fab.cls.has('is-dragging'), false);
  assert.equal(fab.captured, null);
  assert.deepEqual(stored(a, 'nhip-toeic:mw-pos'), { s: 'l', y: 0.39 });
  assert.deepEqual([fab.style.props['--mw-x'], fab.style.props['--mw-y']], ['12px', '330px'], 'bám mép trái');
  // Trình duyệt gửi click ngay sau khi thả: bị nuốt, ô tra không mở
  dispatch(fab, 'click', {});
  assert.equal(a.TA.mw.isOpen(), false, 'thả sau khi kéo không mở ô tra');
  a.timers.tick(1);
  dispatch(fab, 'click', {});
  assert.equal(a.TA.mw.isOpen(), true, 'cú bấm sau đó mở ô tra như thường');
  // Kéo sang nửa phải
  ({ fab, left, top } = placed(a));
  a.TA.mw.closeBox();
  ptr(a, fab, 'pointerdown', left + 20, top + 20);
  ptr(a, fab, 'pointermove', 1100, 120);
  ptr(a, fab, 'pointerup', 1100, 120);
  a.timers.tick(1);
  assert.deepEqual(stored(a, 'nhip-toeic:mw-pos'), { s: 'r', y: 0.048 });
  assert.equal(fab.style.props['--mw-x'], '1228px');
});

test('Nút nổi: nhích dưới 6 px vẫn là cú bấm; chuột phải không kéo; kéo làm đóng ô tra đang mở; pointercancel kết thúc lần kéo', () => {
  const a = load();
  a.emit('route:change', {});
  const { fab, left, top } = placed(a);
  ptr(a, fab, 'pointerdown', left + 20, top + 20);
  ptr(a, fab, 'pointermove', left + 22, top + 23);
  ptr(a, fab, 'pointerup', left + 22, top + 23);
  assert.equal(stored(a, 'nhip-toeic:mw-pos'), undefined, 'không lưu vị trí khi chỉ bấm');
  dispatch(fab, 'click', {});
  assert.equal(a.TA.mw.isOpen(), true, 'cú bấm mở ô tra');
  // Chuột phải: không bắt con trỏ
  ptr(a, fab, 'pointerdown', left + 20, top + 20, { button: 2 });
  assert.equal(fab.captured, null);
  // Kéo khi ô tra đang mở: ô đóng gọn
  ptr(a, fab, 'pointerdown', left + 20, top + 20);
  ptr(a, fab, 'pointermove', 600, 400);
  assert.equal(a.TA.mw.isOpen(), false, 'đang kéo: ô tra đóng');
  ptr(a, fab, 'pointercancel', 600, 400);
  assert.equal(fab.cls.has('is-dragging'), false);
  assert.equal(fab.captured, null);
  // Con trỏ khác (đa điểm chạm) không phá lần kéo
  ptr(a, fab, 'pointerdown', left + 20, top + 20, { pointerId: 7 });
  ptr(a, fab, 'pointermove', 100, 100, { pointerId: 8 });
  assert.equal(fab.cls.has('is-dragging'), false, 'chỉ theo con trỏ đã bấm xuống');
  ptr(a, fab, 'pointerup', 100, 100, { pointerId: 7 });
});

test('Nút nổi: phím mũi tên đổi chỗ thay cho kéo thả (trái, phải đổi mép; lên, xuống dịch 8%, kẹp 0..1)', () => {
  const a = load();
  a.emit('route:change', {});
  const { fab } = placed(a);
  const k = (name, init = {}) => key(a, fab, name, init);
  assert.equal(k('ArrowLeft').defaultPrevented, true);
  assert.deepEqual(pos(a), { s: 'l', y: 1 });
  assert.equal(fab.style.props['--mw-x'], '12px');
  k('ArrowUp');
  k('ArrowUp');
  assert.deepEqual(pos(a), { s: 'l', y: 0.84 });
  k('ArrowRight');
  assert.deepEqual(pos(a), { s: 'r', y: 0.84 });
  assert.equal(fab.style.props['--mw-x'], '1228px');
  for (let i = 0; i < 20; i++) k('ArrowUp');
  assert.equal(pos(a).y, 0, 'kẹp ở 0');
  for (let i = 0; i < 20; i++) k('ArrowDown');
  assert.equal(pos(a).y, 1, 'kẹp ở 1');
  assert.deepEqual(stored(a, 'nhip-toeic:mw-pos'), { s: 'r', y: 1 });
  // Phím khác, có phím bổ trợ: để nguyên
  const before = JSON.stringify(pos(a));
  assert.equal(k('a').defaultPrevented, false);
  assert.equal(k('ArrowUp', { shiftKey: true }).defaultPrevented, false);
  assert.equal(k('ArrowUp', { altKey: true }).defaultPrevented, false);
  assert.equal(JSON.stringify(pos(a)), before);
  // Ô tra đang mở: đi theo nút
  dispatch(fab, 'click', {});
  const pop = a.TA.mw.ui().pop;
  k('ArrowLeft');
  assert.equal(pop.style.left, '12px');
  assert.equal(pop.style.right, 'auto');
});

test('Vị trí nút: đọc lại từ localStorage khi nạp trang; dữ liệu hỏng về mặc định; localStorage bị chặn thì giữ trong trang, không vỡ', () => {
  const a = load();
  a.ls.map.set('nhip-toeic:mw-pos', JSON.stringify({ s: 'l', y: 0.25 }));
  a.emit('route:change', {});
  const { fab } = placed(a);
  assert.deepEqual([fab.style.props['--mw-x'], fab.style.props['--mw-y']], ['12px', '236px'], 'nút đặt theo vị trí đã lưu');
  for (const raw of ['không phải JSON', '{"s":"x","y":"a"}', 'null', '[1]', '"l"', '{"s":"l","y":9}']) {
    a.ls.map.set('nhip-toeic:mw-pos', raw);
    a.TA.mw.sync();
    assert.doesNotThrow(() => a.TA.mw.loadPos(), raw);
    assert.ok(['l', 'r'].includes(pos(a).s) && pos(a).y >= 0 && pos(a).y <= 1, raw);
  }
  a.ls.map.set('nhip-toeic:mw-pos', 'không phải JSON');
  assert.deepEqual(pos(a), { s: 'r', y: 1 });
  // localStorage bị chặn (cửa sổ riêng tư, chặn dữ liệu trang)
  const b = load();
  b.ls.broken = true;
  b.emit('route:change', {});
  assert.equal(b.doc.body.querySelectorAll('.mw-fab').length, 1, 'vẫn vẽ nút');
  const { fab: f2 } = placed(b);
  ptr(b, f2, 'pointerdown', 1248, 760);
  ptr(b, f2, 'pointermove', 300, 350);
  assert.doesNotThrow(() => ptr(b, f2, 'pointerup', 300, 350));
  assert.deepEqual([f2.style.props['--mw-x'], f2.style.props['--mw-y']], ['12px', '330px'], 'vẫn bám mép, vị trí giữ trong trang');
  assert.deepEqual(pos(b), { s: 'l', y: 0.39 });
  assert.equal(b.TA.mw.open('agenda'), true, 'vẫn tra được');
  assert.deepEqual(clone(b.TA.mw.recent()), ['agenda'], 'từ gần đây giữ trong trang');
  assert.doesNotThrow(() => b.TA.mw.openBox());
});

// ---------- Ô tra ----------
test('Ô tra: Enter tra và đóng, từ không hợp lệ báo ngay trong ô (role=alert), Esc đóng và trả tiêu điểm, bấm ra ngoài đóng, nút Xoá', () => {
  const a = load();
  a.emit('route:change', {});
  const fab = a.TA.mw.ui().fab;
  fab.focus();
  fab.click();
  const u = a.TA.mw.ui();
  assert.equal(a.TA.mw.isOpen(), true);
  assert.equal(u.pop.getAttribute('role'), 'dialog');
  assert.equal(u.pop.getAttribute('aria-label'), 'Tra nhanh từ điển');
  assert.equal(u.pop.id, 'mw-pop');
  assert.equal(a.doc.activeElement, u.input, 'tiêu điểm ở ô nhập');
  assert.deepEqual([u.input.getAttribute('placeholder'), u.input.getAttribute('lang'), u.input.getAttribute('autocomplete'), u.input.getAttribute('spellcheck')], ['Tra từ tiếng Anh', 'en', 'off', 'false']);
  assert.equal(fab.getAttribute('aria-expanded'), 'true');
  assert.equal(u.pop.style.right, '12px');
  assert.equal(u.pop.style.left, 'auto');
  assert.equal(u.pop.style.bottom, '68px', 'nút ở nửa dưới: ô nằm trên nút (đáy ô cách nút 8 px)');
  assert.equal(u.pop.style.top, 'auto');
  // Từ không hợp lệ
  const submit = (v) => { u.input.value = v; return dispatch(u.form, 'submit', {}); };
  assert.equal(submit('agenda 123').defaultPrevented, true, 'không gửi form');
  assert.equal(u.msg.hidden, false);
  assert.match(u.msg.textContent, /Chỉ tra được từ hoặc cụm từ tiếng Anh/);
  assert.equal(u.msg.getAttribute('role'), 'alert');
  assert.equal(u.input.getAttribute('aria-invalid'), 'true');
  assert.equal(a.env.opened.length, 0);
  assert.equal(a.TA.mw.isOpen(), true, 'còn mở để sửa');
  submit('   ');
  assert.equal(u.msg.textContent, 'Gõ một từ tiếng Anh để tra.');
  dispatch(u.input, 'input');
  assert.equal(u.msg.hidden, true, 'gõ lại thì hết báo lỗi');
  assert.equal(u.input.hasAttribute('aria-invalid'), false);
  // Từ hợp lệ
  submit('agenda');
  assert.deepEqual(a.env.opened.map((x) => x[0]), [`${MW}agenda`]);
  assert.equal(a.TA.mw.isOpen(), false, 'tra xong thì đóng ô');
  assert.equal(a.doc.activeElement, fab, 'tiêu điểm về nơi đã mở (nút)');
  assert.equal(fab.getAttribute('aria-expanded'), 'false');
  // Esc trả tiêu điểm
  fab.click();
  const esc = key(a, u.input, 'Escape');
  assert.equal(esc.defaultPrevented, true);
  assert.equal(esc.stopped, true, 'Esc không lọt xuống panel, bảng lệnh');
  assert.equal(a.TA.mw.isOpen(), false);
  assert.equal(a.doc.activeElement, fab);
  // Bấm ra ngoài: đóng, không giành lại tiêu điểm; bấm trong ô hoặc vào nút thì không
  const capturing = () => a.doc.listeners.filter((l) => l.type === 'pointerdown' && l.capture).length;
  const base = capturing();
  fab.click();
  assert.equal(capturing(), base + 1, 'mở ô: thêm bộ nghe "bấm ra ngoài"');
  ptr(a, u.input, 'pointerdown');
  assert.equal(a.TA.mw.isOpen(), true, 'bấm trong ô không đóng');
  ptr(a, fab, 'pointerdown');
  assert.equal(a.TA.mw.isOpen(), true, 'bấm vào nút để nút tự đổi trạng thái');
  const elsewhere = a.doc.createElement('div');
  a.doc.body.appendChild(elsewhere);
  elsewhere.focus();
  ptr(a, elsewhere, 'pointerdown');
  assert.equal(a.TA.mw.isOpen(), false, 'bấm ra ngoài đóng ô');
  assert.equal(a.doc.activeElement, elsewhere, 'không giành lại tiêu điểm');
  assert.equal(capturing(), base, 'bộ nghe "bấm ra ngoài" đã gỡ khi đóng');
  // Nút đóng (×)
  fab.click();
  u.pop.querySelectorAll('[data-mw-close]')[0].click();
  assert.equal(a.TA.mw.isOpen(), false);
  // Ô tra không nằm trong form nào của trang khác; nút Đóng có tên rõ ràng
  assert.equal(u.pop.querySelectorAll('[data-mw-close]')[0].getAttribute('aria-label'), 'Đóng từ điển');
});

test('Ô tra: từ tra gần đây (tối đa 6 hiện, 8 giữ, không phân biệt hoa thường), bấm tra lại, Xoá; ô nằm dưới nút khi nút ở nửa trên', () => {
  const a = load();
  a.emit('route:change', {});
  for (const w of ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'Two']) a.TA.mw.open(w);
  assert.deepEqual(clone(a.TA.mw.recent()), ['Two', 'nine', 'eight', 'seven', 'six', 'five', 'four', 'three'], 'mới nhất trước, trùng (hoa thường) chuyển lên đầu, giữ 8');
  assert.deepEqual(stored(a, 'nhip-toeic:mw-recent'), ['Two', 'nine', 'eight', 'seven', 'six', 'five', 'four', 'three']);
  a.TA.mw.openBox();
  const u = a.TA.mw.ui();
  const chips = () => u.list.children.map((c) => c.textContent);
  assert.deepEqual(chips(), ['Two', 'nine', 'eight', 'seven', 'six', 'five'], 'hiện 6 từ');
  assert.equal(u.recent.hidden, false);
  assert.deepEqual(u.list.children.map((c) => c.dataset.mwRecent), chips());
  assert.ok(u.list.children.every((c) => c.tagName === 'BUTTON' && c.getAttribute('type') === 'button' && c.getAttribute('lang') === 'en'));
  // Bấm một từ: tra ngay, đóng ô
  a.env.opened.length = 0;
  u.list.children[2].click();
  assert.deepEqual(a.env.opened.map((x) => x[0]), [`${MW}eight`]);
  assert.equal(a.TA.mw.isOpen(), false);
  assert.equal(a.TA.mw.recent()[0], 'eight', 'từ vừa tra lên đầu');
  // Xoá
  a.TA.mw.openBox();
  u.recent.querySelectorAll('[data-mw-clear]')[0].click();
  assert.deepEqual(clone(a.TA.mw.recent()), []);
  assert.equal(u.recent.hidden, true);
  assert.equal(a.ls.map.has('nhip-toeic:mw-recent'), false, 'xoá luôn khoá trong localStorage');
  assert.equal(a.doc.activeElement, u.input, 'tiêu điểm ở lại ô nhập');
  // Dữ liệu hỏng trong localStorage
  a.ls.map.set('nhip-toeic:mw-recent', JSON.stringify(['ok', 5, null, 'buổi', 'OK', '<b>x</b>', 'fine']));
  assert.deepEqual(clone(a.TA.mw.recent()), ['ok', 'fine'], 'bỏ phần tử hỏng và trùng');
  a.ls.map.set('nhip-toeic:mw-recent', '{không phải JSON');
  assert.deepEqual(clone(a.TA.mw.recent()), []);
  // Nút ở nửa trên màn hình: ô nằm dưới nút
  a.TA.mw.closeBox();
  a.ls.map.set('nhip-toeic:mw-pos', JSON.stringify({ s: 'l', y: 0.05 }));
  a.TA.mw.sync();
  a.TA.mw.openBox();
  assert.equal(u.pop.style.left, '12px');
  assert.equal(u.pop.style.right, 'auto');
  assert.equal(u.pop.style.top, '150px', 'dưới nút: nút ở y = 68 + 0.05 × 672 ≈ 102, cao 40, cách 8 px');
  assert.equal(u.pop.style.bottom, 'auto');
});

// ---------- Phím tắt Alt M, lệnh Ctrl K ----------
test('Alt M: mở ô tra từ bất kỳ đâu (kể cả đang ở ô nhập), tiêu điểm ở ô; Alt M lần nữa khi đang ở trong ô thì đóng; Esc trả tiêu điểm về ô cũ', () => {
  const a = load();
  a.emit('route:change', {});
  const typing = a.doc.createElement('input');
  a.doc.body.appendChild(typing);
  typing.focus();
  const ev = altM(a);
  assert.equal(ev.defaultPrevented, true);
  const u = a.TA.mw.ui();
  assert.equal(a.TA.mw.isOpen(), true);
  assert.equal(a.doc.activeElement, u.input);
  altM(a);
  assert.equal(a.TA.mw.isOpen(), false, 'tiêu điểm đang ở trong ô: đóng');
  assert.equal(a.doc.activeElement, typing, 'trả tiêu điểm về ô nhập cũ');
  altM(a);
  key(a, u.input, 'Escape');
  assert.equal(a.doc.activeElement, typing, 'Esc cũng trả về ô nhập cũ');
  // Ô đang mở nhưng tiêu điểm ở ngoài (Tab ra khỏi ô): Alt M đưa tiêu điểm vào ô, không đóng, không xoá chữ đã gõ
  altM(a);
  u.input.value = 'agen';
  typing.focus();
  altM(a);
  assert.equal(a.TA.mw.isOpen(), true);
  assert.equal(a.doc.activeElement, u.input);
  assert.equal(u.input.value, 'agen', 'chữ đã gõ được giữ');
  a.TA.mw.closeBox();
  // Phím vật lý: macOS Option M ra "µ" nhưng code vẫn là KeyM; bố cục khác thì key là m hoặc M
  for (const init of [{ key: 'µ', code: 'KeyM' }, { key: 'M', code: '' }, { key: 'm', code: 'KeyM' }]) {
    const e = key(a, a.doc.body, init.key, { altKey: true, code: init.code });
    assert.equal(e.defaultPrevented, true, JSON.stringify(init));
    assert.equal(a.TA.mw.isOpen(), true);
    a.TA.mw.closeBox();
  }
  // Không mở: thiếu Alt, thêm Shift, Ctrl, Cmd, đang gõ tiếng Việt (isComposing), phím lặp; phím khác
  for (const init of [{ altKey: false }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { isComposing: true }, { key: 'n', code: 'KeyN' }]) {
    const e = key(a, a.doc.body, 'm', { altKey: true, code: 'KeyM', ...init });
    assert.equal(e.defaultPrevented, false, JSON.stringify(init));
    assert.equal(a.TA.mw.isOpen(), false, JSON.stringify(init));
  }
  const first = key(a, a.doc.body, 'm', { altKey: true, code: 'KeyM' });
  assert.equal(first.defaultPrevented, true);
  const held = key(a, a.doc.body, 'm', { altKey: true, code: 'KeyM', repeat: true });
  assert.equal(held.defaultPrevented, true, 'phím giữ lặp: chặn hành vi mặc định');
  assert.equal(a.TA.mw.isOpen(), true, 'nhưng không đóng mở liên tục');
  // Bảng lệnh hoặc hộp thoại modal đang mở: để yên (hộp thoại ở lớp trên cùng, ô tra nằm dưới bảng lệnh)
  a.TA.mw.closeBox();
  for (const [tag, setup] of [['div', (e) => { e.className = 'palette'; }], ['dialog', (e) => { e.setAttribute('open', ''); }]]) {
    const layer = a.doc.createElement(tag);
    setup(layer);
    a.doc.body.appendChild(layer);
    const e = altM(a);
    assert.equal(e.defaultPrevented, false, tag);
    assert.equal(a.TA.mw.isOpen(), false, tag);
    layer.remove();
  }
  const plain = a.doc.createElement('dialog');   // hộp thoại chưa mở (không có thuộc tính open) không chặn
  a.doc.body.appendChild(plain);
  assert.equal(altM(a).defaultPrevented, true);
  assert.equal(a.TA.mw.isOpen(), true);
});

test('Alt M có chữ đang bôi đen (trong trang hoặc trong ô nhập): điền sẵn vào ô tra; chữ không hợp lệ thì ô trống', () => {
  const a = load();
  a.emit('route:change', {});
  select(a, 'reimburse');
  a.timers.tick(400);
  assert.equal(a.TA.mw.ui().sel.hidden, false, 'đang có biểu tượng cạnh chữ');
  altM(a);
  const u = a.TA.mw.ui();
  assert.equal(a.TA.mw.ui().sel.hidden, true, 'mở ô tra thì biểu tượng cạnh chữ ẩn ngay (không chờ nhịp sau)');
  assert.equal(u.input.value, 'reimburse');
  assert.equal(u.input.selected >= 1, true, 'chữ điền sẵn được chọn: gõ là thay');
  a.TA.mw.closeBox();
  select(a, 'Buổi học hôm nay');
  altM(a);
  assert.equal(u.input.value, '');
  a.TA.mw.closeBox();
  // Chữ bôi đen trong một ô nhập khác (người học tự gọi bằng phím tắt)
  select(a, null);
  const inp = a.doc.createElement('input');
  inp.value = 'please schedule it';
  inp.selectionStart = 7; inp.selectionEnd = 15;
  a.doc.body.appendChild(inp);
  inp.focus();
  altM(a);
  assert.equal(u.input.value, 'schedule');
  // Không có vùng chọn thì trống, cả khi môi trường không có getSelection
  a.TA.mw.closeBox();
  inp.selectionStart = 3; inp.selectionEnd = 3;
  altM(a);
  assert.equal(u.input.value, '');
  a.TA.mw.closeBox();
  a.win.getSelection = undefined;
  assert.doesNotThrow(() => a.TA.mw.openBox());
  assert.equal(a.TA.mw.ui().input.value, '');
  assert.equal(a.TA.mw.openBox({ word: ' take off ' }), true);
  assert.equal(u.input.value, 'take off', 'openBox({ word }) làm sạch');
});

test('Lệnh Ctrl K "Tra Merriam-Webster": có trong bảng lệnh, mở ô tra; bảng lệnh ẩn lệnh này khi thi thật (hidden)', () => {
  const a = load();
  const cmd = a.TA.registry.commands().find((c) => c.id === 'mw-lookup');
  assert.ok(cmd);
  assert.deepEqual([cmd.label, cmd.icon, cmd.group], ['Tra Merriam-Webster', 'lookup', 'Đi tới']);
  assert.match(cmd.keywords, /merriam/);
  assert.match(cmd.keywords, /\bmw\b/);
  assert.equal(typeof cmd.hidden, 'function');
  assert.equal(cmd.hidden(), false);
  cmd.run();
  assert.equal(a.TA.mw.isOpen(), true);
  assert.equal(a.doc.activeElement, a.TA.mw.ui().input);
  a.TA.mw.ui().input.value = 'agen';
  cmd.run();
  assert.equal(a.TA.mw.ui().input.value, 'agen', 'chọn lệnh khi ô đang mở: giữ chữ đã gõ, tiêu điểm về ô nhập');
  assert.equal(a.doc.activeElement, a.TA.mw.ui().input);
  a.TA.mw.closeBox();
  cmd.run();
  assert.equal(a.TA.mw.ui().input.value, '', 'mở lại sau khi đóng: ô trống');
  assert.ok(a.TA.icon.names.includes('lookup'));
  assert.match(String(a.TA.icon('lookup')), /<svg[^>]*stroke-width="1\.75"/);
  // Bảng lệnh lọc theo hidden() và nạp lệnh không có hidden như cũ
  const palette = read('js/features/palette.js');
  assert.match(palette, /TA\.registry\.commands\(\)\s*\.filter\(\(c\) => \(typeof c\.hidden !== 'function' \|\| !c\.hidden\(\)\)/);
  assert.match(palette, /hidden\(\)/);
});

// ---------- Ẩn khi thi thật ----------
test('Thi thật: đang thi dở một đề ở chế độ Thi thật tại phòng thi thì gỡ nút, đóng ô tra, ẩn biểu tượng, Alt M không mở, mở bằng mã bị từ chối kèm toast; Luyện thì vẫn dùng được', () => {
  const exam = () => ({ page: { id: 'exam' }, params: { id: 'ex1' }, query: {}, path: '/exam/ex1' });
  const a = load({ route: { page: { id: 'dashboard' }, params: {}, query: {}, path: '/' } });
  a.state.exercises.push({ id: 'ex1', title: 'Đề thử', examRun: null });
  const iconShown = () => { const s = a.TA.mw.ui().sel; return !!s && !s.hidden; };
  a.emit('route:change', {});
  assert.equal(a.TA.mw.locked(), false);
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1);
  // Màn giới thiệu phòng thi (chưa có lần thi dở): chưa khoá
  a.h.route = exam();
  a.emit('route:change', {});
  assert.equal(a.TA.mw.locked(), false, 'chưa có lần thi dở');
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1);
  // Có biểu tượng cạnh chữ bôi đen, rồi bắt đầu thi thật: biểu tượng ẩn
  select(a, 'schedule');
  a.timers.tick(300);
  assert.equal(iconShown(), true);
  a.state.exercises[0].examRun = { mode: 'that', phase: 'listening' };
  a.emit('route:change', {});
  assert.equal(a.TA.mw.locked(), true);
  assert.equal(iconShown(), false, 'ẩn biểu tượng cạnh chữ');
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 0, 'gỡ nút nổi');
  select(a, 'schedule');
  a.timers.tick(300);
  assert.equal(iconShown(), false, 'bôi đen trong phòng thi thật không hiện biểu tượng');
  assert.equal(altM(a).defaultPrevented, false, 'Alt M không làm gì');
  assert.equal(a.TA.mw.isOpen(), false);
  assert.equal(a.TA.mw.openBox(), false);
  assert.match(a.toasts.at(-1).message, /tạm tắt trong phòng thi ở chế độ Thi thật/);
  assert.equal(a.TA.mw.open('agenda'), false, 'mở bằng mã cũng bị từ chối');
  assert.equal(a.env.opened.length, 0);
  assert.equal(a.TA.registry.commands().find((c) => c.id === 'mw-lookup').hidden(), true, 'bảng lệnh ẩn lệnh');
  // Phòng thi cũ chưa ghi chế độ: coi là Thi thật (như TA.exam.begin mặc định)
  a.state.exercises[0].examRun = { phase: 'reading' };
  assert.equal(a.TA.mw.locked(), true);
  // Rời phòng thi sang trang khác: dùng lại được dù lần thi còn dở
  a.h.route = { page: { id: 'vocab' }, params: {}, query: {}, path: '/vocab' };
  a.emit('route:change', {});
  assert.equal(a.TA.mw.locked(), false);
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1, 'nút có lại ở trang khác');
  // Đang mở ô tra rồi vào phòng thi thật: ô tra đóng
  a.TA.mw.openBox();
  assert.equal(a.TA.mw.isOpen(), true);
  a.h.route = exam();
  a.emit('route:change', {});
  assert.equal(a.TA.mw.isOpen(), false, 'vào phòng thi thật: đóng ô tra');
  // Luyện: dùng được trong phòng thi
  a.state.exercises[0].examRun = { mode: 'luyen', phase: 'listening' };
  a.emit('route:change', {});
  assert.equal(a.TA.mw.locked(), false);
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1);
  assert.equal(altM(a).defaultPrevented, true);
  assert.equal(a.TA.mw.isOpen(), true);
  // Đề không tồn tại, router chưa chạy, trang khác (làm từng câu có giải thích ngay không phải Thi thật): không khoá
  a.h.route = { page: { id: 'exam' }, params: { id: 'khong-co' }, query: {}, path: '/exam/khong-co' };
  assert.equal(a.TA.mw.locked(), false);
  a.h.route = null;
  assert.equal(a.TA.mw.locked(), false);
  a.h.route = { page: { id: 'quiz' }, params: { id: 'ex1' }, query: {}, path: '/quiz/ex1' };
  a.state.exercises[0].examRun = { mode: 'that' };
  assert.equal(a.TA.mw.locked(), false);
});

// ---------- Biểu tượng cạnh chữ bôi đen ----------
test('Bôi đen 1–4 từ tiếng Anh trong nội dung trang: biểu tượng hiện cạnh vùng chọn sau một nhịp ngắn, bấm là tra ngay; giữ nguyên vùng chọn', () => {
  const a = load();
  a.emit('route:change', {});
  const rect = { left: 300, top: 200, right: 360, bottom: 220, width: 60, height: 20 };
  select(a, '  reimburse, ', { rect });
  assert.equal(a.TA.mw.ui().sel, null, 'chưa hết nhịp chờ: chưa có biểu tượng');
  a.timers.tick(250);
  assert.equal(a.TA.mw.ui().sel, null);
  a.timers.tick(40);
  const u = a.TA.mw.ui();
  const icon = u.sel;
  assert.ok(icon && icon.hidden === false);
  assert.equal(icon.getAttribute('aria-label'), 'Tra “reimburse” trên Merriam-Webster');
  assert.equal(icon.title, 'Tra “reimburse” trên Merriam-Webster');
  assert.equal(icon.getAttribute('type'), 'button');
  assert.deepEqual([icon.style.left, icon.style.top], ['344px', '226px'], 'dưới đầu cuối vùng chọn');
  assert.ok(icon.isConnected && icon.cls.has('mw-ui'));
  // Giữ vùng chọn: mousedown bị chặn (không đổi tiêu điểm, không bỏ chọn)
  assert.equal(dispatch(icon, 'mousedown', {}).defaultPrevented, true);
  // Bấm: tra ngay đúng từ, ẩn biểu tượng; chọn bằng Learner's thì mở bản đó
  a.state.settings.mw.site = 'learners';
  const click = dispatch(icon, 'click', {});
  assert.equal(click.defaultPrevented, true);
  assert.deepEqual(a.env.opened.map((x) => [x[0], x[1]]), [[`${LD}reimburse`, 'nhip-dict']]);
  assert.equal(icon.hidden, true);
  assert.deepEqual(clone(a.TA.mw.recent()), ['reimburse']);
  // Nhãn theo trang đang chọn
  select(a, 'budget', { rect });
  a.timers.tick(300);
  assert.equal(icon.getAttribute('aria-label'), 'Tra “budget” trên Merriam-Webster Learner\'s');
  assert.equal(icon.hidden, false);
  // Vẫn bấm được sau khi vùng chọn đã mất (chạm trên điện thoại có thể làm mất vùng chọn): dùng từ đã lưu
  a.env.selection = null;
  dispatch(icon, 'click', {});
  assert.equal(a.env.opened.at(-1)[0], `${LD}budget`);
});

test('Biểu tượng cạnh chữ bôi đen: không hiện với chữ tiếng Việt, số, 5 từ trở lên, dấu câu ở giữa, vùng chọn rỗng, trong ô nhập, trong ô tra, khi tắt trong Cài đặt', () => {
  const a = load();
  a.emit('route:change', {});
  /** Bôi đen `text` (cùng các tuỳ chọn của select) rồi đợi hết nhịp chờ: biểu tượng có đang hiện không. */
  const shown = (text, opts) => { select(a, text, opts); a.timers.tick(400); const s = a.TA.mw.ui().sel; return !!s && !s.hidden; };
  assert.equal(shown('schedule'), true);
  for (const [t, why] of [['Buổi học hôm nay', 'tiếng Việt'], ['Part 5', 'có số'], ['one two three four five', '5 từ'], ['however, the', 'dấu phẩy ở giữa'], ['a', 'một chữ cái'], ['', 'rỗng'], ['https://x.y', 'địa chỉ']]) {
    assert.equal(shown(t), false, why);
    assert.equal(shown('schedule'), true, `sau "${why}" bôi đen lại từ hợp lệ thì hiện`);
  }
  assert.equal(shown('schedule', { collapsed: true }), false, 'vùng chọn đã thu lại');
  assert.equal(shown(null), false, 'không còn vùng chọn');
  assert.equal(shown('schedule', { rect: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } }), false, 'vùng chọn không có hình');
  assert.equal(shown('schedule'), true);
  // Trong ô nhập, vùng soạn thảo
  const focusOn = (el) => { a.doc.body.appendChild(el); el.focus(); };
  const inp = a.doc.createElement('input');
  focusOn(inp);
  assert.equal(shown('schedule'), false, 'tiêu điểm đang ở <input>');
  const ta = a.doc.createElement('textarea');
  focusOn(ta);
  assert.equal(shown('schedule'), false, 'tiêu điểm đang ở <textarea>');
  const sel = a.doc.createElement('select');
  focusOn(sel);
  assert.equal(shown('schedule'), false, 'tiêu điểm đang ở <select>');
  const ce = a.doc.createElement('div');
  ce.isContentEditable = true;
  focusOn(ce);
  assert.equal(shown('schedule'), false, 'vùng soạn thảo (contenteditable)');
  a.doc.activeElement = a.doc.body;
  assert.equal(shown('schedule'), true, 'rời ô nhập thì hiện lại');
  // Vùng chọn nằm trong chính giao diện tra nhanh hoặc bảng lệnh
  a.TA.mw.openBox();
  a.doc.activeElement = a.doc.body;
  assert.equal(shown('schedule', { anchor: a.TA.mw.ui().pop }), false, 'vùng chọn nằm trong ô tra');
  a.TA.mw.closeBox({ restore: false });
  const palette = a.doc.createElement('div');
  palette.className = 'palette';
  a.doc.body.appendChild(palette);
  assert.equal(shown('schedule', { anchor: palette }), false, 'trong bảng lệnh');
  assert.equal(shown('schedule'), true);
  // Tắt trong Cài đặt: ẩn ngay và không hiện nữa; nút nổi không bị ảnh hưởng
  a.TA.store.update((s) => { s.settings.mw.selection = false; }, { quiet: true });
  assert.equal(a.TA.mw.ui().sel.hidden, true);
  assert.equal(shown('schedule'), false, 'tắt "biểu tượng khi bôi đen"');
  assert.equal(a.doc.body.querySelectorAll('.mw-fab').length, 1);
  a.TA.store.update((s) => { s.settings.mw.selection = true; }, { quiet: true });
  assert.equal(shown('schedule'), true, 'bật lại');
});

test('Biểu tượng cạnh chữ bôi đen: đang giữ chuột thì chờ thả; bấm xuống chỗ khác hoặc đổi vùng chọn thì ẩn; cuộn trang thì ẩn rồi hiện lại đúng chỗ mới; màn cảm ứng cách xa hơn và lớn hơn', () => {
  const a = load();
  a.emit('route:change', {});
  const page = a.doc.createElement('p');
  a.doc.body.appendChild(page);
  const rect = { left: 300, top: 200, right: 360, bottom: 220, width: 60, height: 20 };
  const icon = () => a.TA.mw.ui().sel;
  // Đang kéo chuột để bôi đen: chưa hiện dù vùng chọn đổi liên tục
  ptr(a, page, 'pointerdown', 300, 210);
  select(a, 'sched', { rect });
  a.timers.tick(1000);
  assert.equal(icon(), null, 'chuột chưa thả: chưa hiện biểu tượng');
  select(a, 'schedule', { rect });
  ptr(a, page, 'pointerup', 360, 210);
  a.timers.tick(30);
  assert.equal(icon(), null, 'chờ 40 ms sau khi thả');
  a.timers.tick(20);
  assert.equal(icon().hidden, false, 'thả chuột xong là hiện');
  // Bấm xuống chỗ khác: ẩn ngay (trình duyệt bỏ chọn khi bấm)
  ptr(a, page, 'pointerdown', 700, 500);
  assert.equal(icon().hidden, true);
  select(a, null);
  ptr(a, page, 'pointerup', 700, 500);
  a.timers.tick(400);
  assert.equal(icon().hidden, true);
  // Bấm vào biểu tượng không ẩn nó trước cú click
  select(a, 'schedule', { rect });
  a.timers.tick(400);
  assert.equal(icon().hidden, false);
  ptr(a, icon(), 'pointerdown', 350, 230);
  assert.equal(icon().hidden, false);
  ptr(a, icon(), 'pointerup', 350, 230);
  // pointercancel (chạm giữ để chọn chữ trên điện thoại) cũng kết thúc nhịp chờ
  select(a, 'budget', { rect });
  ptr(a, page, 'pointerdown', 300, 210);
  a.timers.tick(1000);
  assert.equal(icon().hidden, true);
  ptr(a, page, 'pointercancel', 300, 210);
  a.timers.tick(60);
  assert.equal(icon().hidden, false);
  assert.equal(icon().getAttribute('aria-label'), 'Tra “budget” trên Merriam-Webster');
  // Đổi vùng chọn: ẩn ngay, hiện lại sau nhịp chờ
  select(a, 'invoice', { rect });
  assert.equal(icon().hidden, true);
  a.timers.tick(300);
  assert.equal(icon().getAttribute('aria-label'), 'Tra “invoice” trên Merriam-Webster');
  // Cuộn: ẩn ngay, hiện lại đúng chỗ mới
  a.fire('scroll');
  assert.equal(icon().hidden, true);
  select(a, 'invoice', { rect: { ...rect, top: 160, bottom: 180 } });
  a.timers.tick(300);
  assert.equal(icon().style.top, '186px');
  // Đổi cỡ cửa sổ: ẩn
  a.fire('resize');
  assert.equal(icon().hidden, true);
  // Màn cảm ứng: 44 px, cách xa hơn
  const t = load({ coarse: true });
  t.emit('route:change', {});
  select(t, 'invoice', { rect });
  t.timers.tick(300);
  assert.deepEqual([t.TA.mw.ui().sel.style.left, t.TA.mw.ui().sel.style.top], ['338px', '250px']);
  assert.match(read('css/mw.css'), /@media \(pointer: coarse\), \(any-pointer: coarse\) \{[\s\S]*?\.mw-sel \{ width: 44px; height: 44px; \}/, 'CSS: biểu tượng 44 px trên màn cảm ứng');
});

// ---------- Nút ở thẻ từ điển và chi tiết từ ----------
test('TA.mw.button, TA.mw.row: nút "Merriam-Webster" cho đúng từ, escape, theo trang đang chọn; từ không tra được thì rỗng', () => {
  const a = load();
  const b = String(a.TA.mw.button('record'));
  assert.match(b, /^<button type="button" class="btn btn--sm mw-btn" data-mw-word="record" title="Tra “record” trên Merriam-Webster \(cửa sổ nhỏ, cần mạng\)">/);
  assert.equal(text(b), 'Merriam-Webster');
  assert.match(b, /<svg/);
  assert.match(String(a.TA.mw.button('  take   off ')), /data-mw-word="take off"/);
  assert.match(String(a.TA.mw.button('don\u2019t')), /data-mw-word="don&#39;t"/, 'dấu nháy trong thuộc tính được escape');
  a.state.settings.mw.site = 'learners';
  assert.match(String(a.TA.mw.button('record')), /trên Merriam-Webster Learner&#39;s \(cửa sổ nhỏ/, 'escape dấu nháy trong thuộc tính title');
  for (const bad of ['', null, undefined, 'be 2 late', '<img src=x onerror=alert(1)>', '"><script>', 'buổi']) assert.equal(String(a.TA.mw.button(bad)), '', String(bad));
  const row = String(a.TA.mw.row('record'));
  assert.match(row, /^<div class="mw-row"><button/);
  assert.match(text(row), /Merriam-Webster Mở cửa sổ nhỏ, cần mạng; chỉ từ này được gửi đi\./);
  assert.equal(String(a.TA.mw.row('be 2 late')), '');
});

test('Liên kết Merriam-Webster của thẻ từ điển chỉ nằm trong "Mở rộng" (một lần); chi tiết từ không lặp hàng nút; chưa nạp mw.js thì không có', () => {
  const a = load();
  const D = a.TA.dictView;
  const E = a.TA.dictEngine;
  const dict = a.TA.vocab.dictOf({ dict: { retrieved: '2026-10-02', senses: [{ pos: 'n', en: 'a written account', source: 'wiktionary' }] } });
  const card = { id: 'w1', word: 'record', meaning: 'hồ sơ', dict, srs: a.TA.srs.newSrs('2026-10-02') };
  const entry = (T, word) => {
    const p = T.dictEngine.panel({ mode: 'dialog' });
    p.set(T.dictEngine.build(null, word));
    return String(T.dictEngine.entry(p, { canOnline: true }));
  };
  const out = entry(a.TA, 'record');
  assert.equal(out.split(`href="${MW}record"`).length - 1, 1, 'đúng một liên kết MW');
  assert.ok(out.indexOf('class="de-more"') < out.indexOf(`${MW}record`), 'nằm trong khối Mở rộng');
  assert.ok(entry(load({ mw: { site: 'learners' } }).TA, 'record').includes(`href="${LD}record"`), 'theo trang đã chọn trong Cài đặt');
  assert.doesNotMatch(out, /data-mw-word|mw-btn/);
  assert.equal(typeof E.entry, 'function');
  // Chi tiết từ: khối Từ điển không còn hàng nút và dải liên kết
  assert.match(String(D.block(card)), /^<details class="dict-block">[\s\S]*<\/details>$/);
  assert.doesNotMatch(String(D.block(card)), /mw-row|data-mw-word|dict-ext/);
  assert.equal(String(D.block({ id: 'w2', word: 'agenda', meaning: 'chương trình' })), '');
  assert.equal(String(D.block(null)), '');
  // Chưa nạp mw.js (như test từ điển): không có liên kết MW
  const none = load({ withMw: false });
  assert.doesNotMatch(entry(none.TA, 'record'), /britannica|merriam-webster|data-mw-word/);
});

test('Bấm nút data-mw-word ở bất kỳ đâu trong trang: mw.js nhận ở cấp tài liệu và tra đúng từ đó (panel từ, chi tiết từ không cần mã riêng)', () => {
  const a = load();
  const panel = a.doc.createElement('aside');
  a.doc.body.appendChild(panel);
  const holder = a.doc.createElement('div');
  holder.innerHTML = String(a.TA.mw.row('record'));
  panel.appendChild(holder);
  const btn = a.doc.createElement('button');
  btn.setAttribute('data-mw-word', 'record');
  panel.appendChild(btn);
  const ev = dispatch(btn, 'click', {});
  assert.equal(ev.defaultPrevented, true);
  assert.deepEqual(a.env.opened.map((x) => x[0]), [`${MW}record`]);
  // Từ hỏng trong thuộc tính (nội dung lạ): bị từ chối, có toast, không mở gì
  const evil = a.doc.createElement('button');
  evil.setAttribute('data-mw-word', 'record/../../x');
  panel.appendChild(evil);
  dispatch(evil, 'click', {});
  assert.equal(a.env.opened.length, 1);
  assert.equal(a.toasts.length, 1);
  // Bấm vào phần tử con của nút (biểu tượng): vẫn tìm ra nút
  const icon = a.doc.createElement('span');
  btn.appendChild(icon);
  dispatch(icon, 'click', {});
  assert.equal(a.env.opened.length, 2);
  // Chạm vào nơi khác không làm gì
  dispatch(panel, 'click', {});
  assert.equal(a.env.opened.length, 2);
});

// ---------- Tệp: index.html, CSS, hướng dẫn, README, không gọi mạng ----------
test('index.html: css/mw.css ngay sau css/dict.css, css/dictation.css vẫn là tệp cuối; js/features/mw.js một lần, ở cuối nhóm features trước app.js', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="stylesheet" href="css\/dict\.css">\s*<link rel="stylesheet" href="css\/mw\.css">/);
  const links = [...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)">/g)].map((m) => m[1]);
  assert.equal(links.at(-1), 'css/dictation.css');
  assert.equal(links.filter((l) => l === 'css/mw.css').length, 1);
  const srcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(srcs.filter((s) => s === 'js/features/mw.js').length, 1);
  assert.ok(srcs.indexOf('js/features/mw.js') > srcs.indexOf('js/features/palette.js') && srcs.indexOf('js/features/mw.js') > srcs.indexOf('js/features/shared/dict-view.js'));
  assert.equal(srcs.at(-1), 'js/app.js');
  const at = srcs.indexOf('js/features/mw.js');
  assert.ok(srcs.slice(at + 1, -1).every((x) => x.startsWith('js/features/')), 'ở cuối nhóm features: sau mw.js chỉ còn tệp của nhóm này rồi tới app.js');
});

test('css/mw.css: màu chỉ lấy từ biến của tokens.css, lớp z-index theo token, vùng bấm ≥ 24 px, ẩn khi in, giảm chuyển động, không kiểu nào của tệp khác bị đè', () => {
  const css = read('css/mw.css');
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(src.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'không viết cứng màu');
  const tokens = new Set([...read('css/tokens.css').matchAll(/(--[\w-]+):/g)].map((m) => m[1]));
  for (const v of new Set([...src.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))) {
    if (v.startsWith('--mw-')) continue;   // biến nội bộ do mw.js đặt (--mw-x, --mw-y)
    assert.ok(tokens.has(v), `${v} không có trong css/tokens.css`);
  }
  for (const z of src.matchAll(/z-index:\s*([^;]+);/g)) assert.match(z[1], /var\(--z-[a-z]+\)/, `z-index "${z[1]}" phải theo token`);
  // Không đặt kiểu cho lớp của tệp khác
  const classes = new Set([...src.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]));
  for (const c of classes) assert.ok(/^(mw-|is-dragging$|btn$|input$)/.test(c) || ['btn--ghost', 'btn--icon', 'btn--sm'].includes(c), `lớp lạ trong mw.css: ${c}`);
  // Vùng bấm: nút nổi, biểu tượng, nút chọn ≥ 24 px (nút nổi 40, cảm ứng 48; biểu tượng 32, cảm ứng 44; chip 28, cảm ứng 36)
  const px = (re) => Number((re.exec(src) || [])[1] || 0);
  assert.ok(px(/\.mw-fab \{[^}]*width: (\d+)px/) >= 24 && px(/\.mw-fab \{[^}]*height: (\d+)px/) >= 24);
  assert.ok(px(/\.mw-sel \{[^}]*width: (\d+)px/) >= 24);
  assert.ok(px(/\.mw-chip \{[^}]*min-height: (\d+)px/) >= 24);
  assert.ok(px(/\.mw-pop__close \{[^}]*min-width: (\d+)px/) >= 36 && px(/\.mw-pop__close \{[^}]*min-height: (\d+)px/) >= 36, 'nút đóng từ điển ≥ 36×36 px');
  assert.match(src, /\.mw-pop \{[^}]*width: min\(540px, calc\(100vw - 32px\)\)/, 'độ rộng đọc thoải mái trên desktop và gọn trên mobile');
  assert.match(src, /\.mw-pop \{[^}]*max-height: min\(74dvh, 620px\)/, 'chiều cao tối đa hợp lý');
  assert.match(src, /\.mw-pop__head \{[^}]*position: sticky;/, 'đầu cửa sổ + nút đóng neo sticky khi cuộn');
  assert.ok(px(/@media \(pointer: coarse\), \(any-pointer: coarse\) \{\s*\.mw-fab \{ width: (\d+)px/) >= 44, 'nút nổi ≥ 44 px trên màn cảm ứng');
  assert.match(src, /@media \(pointer: coarse\), \(any-pointer: coarse\) \{[\s\S]*?\.mw-sel \{ width: 44px; height: 44px; \}/, 'biểu tượng ≥ 44 px trên màn cảm ứng');
  // Ẩn khi in; giảm chuyển động; thuộc tính hidden thắng display
  assert.match(src, /@media print \{[^}]*\.mw-fab[^}]*\.mw-pop[^}]*display: none !important/);
  assert.match(src, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.mw-fab \{ transition: none; \}[^@]*animation: none;/);
  assert.match(src, /\.mw-fab\[hidden\],\s*\.mw-sel\[hidden\],\s*\.mw-pop\[hidden\] \{ display: none; \}/);
  assert.match(src, /touch-action: none/, 'kéo bằng ngón tay không cuộn trang');
  // Nút nổi nằm trên thanh đầu trang và tab bar, dưới lớp phủ và panel (cả hai lớp lấy từ tokens)
  assert.match(src, /\.mw-fab \{[^}]*z-index: calc\(var\(--z-tabbar\) \+ 1\)/);
  const z = (n) => Number(new RegExp(`--z-${n}:\\s*(\\d+)`).exec(read('css/tokens.css'))[1]);
  assert.ok(z('tabbar') + 1 < z('overlay') && z('dialog') > z('panel') && z('dialog') < z('palette') && z('palette') < z('toast'));
});

test('Hướng dẫn và README: mục "Tra nhanh Merriam-Webster" trong #tu-dien, phím tắt Alt M, mục trong bảng Cài đặt, một dòng README; nói rõ cần mạng và chỉ từ tra được gửi đi', () => {
  const g = read('huong-dan.html');
  const sec = g.slice(g.indexOf('<h3 id="tra-nhanh-mw">'), g.indexOf('<h3 id="huy-hieu-phien-am">'));
  assert.ok(g.indexOf('<h2 id="tu-dien">') < g.indexOf('<h3 id="tra-nhanh-mw">') && g.indexOf('<h3 id="tra-nhanh-mw">') < g.indexOf('<h2 id="chep-chinh-ta">'), 'mục con nằm trong #tu-dien');
  const t = text(sec);
  for (const s of ['Tra nhanh Merriam-Webster', 'cần có mạng', 'Nút tròn nổi', 'Đổi chỗ nút', 'Bôi đen chữ', 'một đến bốn từ tiếng Anh', 'giữ chuột kéo qua chữ để bôi đen', 'Alt M', 'Ctrl K', 'Tra Merriam-Webster', 'Gửi gì đi đâu',
    'chỉ từ bạn tra được gửi tới Merriam-Webster', 'không tra ngầm', 'Cài đặt → Tra nhanh Merriam-Webster', 'Learner\'s', 'Thi thật', 'không in ra giấy', 'cho phép cửa sổ bật lên']) {
    assert.ok(t.includes(s), `hướng dẫn thiếu "${s}"`);
  }
  assert.match(g, /<tr><td>Mọi trang<\/td><td><kbd>Alt<\/kbd> <kbd>M<\/kbd><\/td><td>Đang bôi đen chữ: mở <a href="#o-tra">Ô tra tại chỗ<\/a>; không bôi đen: mở hoặc đóng ô <span class="ui">Tra nhanh Merriam-Webster<\/span>; không dùng được khi Thi thật<\/td>/);
  assert.match(g, /<tr><td>Ô tra nhanh<\/td><td><kbd>Enter<\/kbd> \/ <kbd>Esc<\/kbd><\/td>/);
  assert.match(g, /<tr><td>Tra nhanh Merriam-Webster<\/td><td>Bật hoặc tắt nút tròn nổi/);
  assert.equal((g.match(/id="tra-nhanh-mw"/g) || []).length, 1, 'id không trùng');
  assert.ok((g.match(/href="#tra-nhanh-mw"/g) || []).length >= 2, 'mục Từ điển và bảng Cài đặt dẫn tới mục con');
  const readme = read('README.md');
  assert.equal((readme.match(/Merriam-Webster/g) || []).length, 1, 'đúng một dòng trong README');
  assert.match(readme, /^- `Alt M`: tra nhanh Merriam-Webster trong một cửa sổ nhỏ \(cần mạng, chỉ từ tra được gửi đi\)/m);
});

test('Mã mw.js không gọi mạng nền, không nhúng iframe, chỉ các gốc địa chỉ cố định (MW, Cambridge, Oxford, YouGlish), không dựng HTML từ dữ liệu người học bằng innerHTML', () => {
  const src = read('js/features/mw.js');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\.src\s*=|<iframe|<script|importScripts|navigator\.serviceWorker/);
  const urls = [...code.matchAll(/https?:\/\/[^\s'"`)]+/g)].map((m) => m[0]);
  assert.deepEqual(urls.sort(), [
    'https://asia.nikkei.com/search?query=',
    'https://dictionary.cambridge.org/dictionary/english-vietnamese/',
    'https://dictionary.cambridge.org/dictionary/english/',
    'https://globalvoices.org/?s=',
    'https://learningenglish.voanews.com/s?k=',
    'https://news.google.com/search?q=',
    'https://www.aljazeera.com/search/',
    'https://www.bbc.co.uk/learningenglish/english/search?q=',
    'https://www.bbc.co.uk/search?q=',
    'https://www.britannica.com/dictionary/',
    'https://www.dw.com/search/?searchNavigationId=9097&languageCode=en&item=',
    'https://www.france24.com/en/search?q=',
    'https://www.merriam-webster.com/dictionary/',
    'https://www.oxfordlearnersdictionaries.com/definition/english/',
    'https://www.theguardian.com/search?q=',
    'https://youglish.com/pronounce/',
  ]);
  // innerHTML chỉ nhận biểu tượng do mã tạo ra (TA.icon), không bao giờ từ người học: một chỗ gán duy nhất (el()), mọi html: là TA.icon
  assert.equal((code.match(/innerHTML\s*=/g) || []).length, 1, 'chỉ một chỗ gán innerHTML (trong el())');
  const htmlProps = [...code.matchAll(/\bhtml: ([^\n]+)/g)].map((m) => m[1]);
  assert.ok(htmlProps.length >= 4 && htmlProps.every((p) => p.startsWith('String(TA.icon(')), JSON.stringify(htmlProps));
  assert.doesNotMatch(code, /\bwindow\.open\([^)]*\b(?:word|raw|text)\b/, 'địa chỉ mở luôn qua urlFor/urlForSite/newsUrlFor');
  // Địa chỉ mở ra chỉ đến từ urlFor, urlForSite hoặc newsUrlFor (chỉ dùng 'nhip-mw' hoặc 'nhip-dict')
  assert.equal((code.match(/window\.open\(/g) || []).length, 3);
  assert.match(code, /window\.open\(url, WIN_NAME, popupFeatures\(\)\)/);
  assert.match(code, /window\.open\(url, DICT_WIN_NAME, popupFeaturesFor\(\)\)/);
  assert.match(code, /const url = urlFor\(word, settings\(\)\.site\)/);
  assert.match(code, /const url = urlForSite\(site, word\)/);
  assert.match(code, /const url = newsUrlFor\(key, word\)/);
  // Mọi chỗ đọc, ghi localStorage và sessionStorage đều bọc try/catch
  for (const m of code.matchAll(/(?:localStorage|sessionStorage)\.\w+\(/g)) {
    const before = code.slice(Math.max(0, m.index - 320), m.index);
    assert.match(before, /try \{[^}]*$/, `storage không bọc try/catch gần: ${before.slice(-80)}`);
  }
  // Không lưu dữ liệu học vào localStorage/sessionStorage: chỉ các khoá tiện ích từng máy
  assert.deepEqual([...code.matchAll(/'(nhip-toeic:[\w-]+)'/g)].map((m) => m[1]).sort(), ['nhip-toeic:dict-site', 'nhip-toeic:mw-popup', 'nhip-toeic:mw-pos', 'nhip-toeic:mw-recent', 'nhip-toeic:news-site']);
});

test('hasLivePopup, lastPopupInfo (sessionStorage), và closePopup() khi mất handle sau tải lại trang', () => {
  const ss = fakeStorage();
  const makeEnv = () => {
    const doc = new FakeTarget();
    doc.nodeType = 9;
    doc.body = new FakeEl('body', doc);
    doc.body.isConnected = true;
    doc.body.parentNode = doc;
    doc.activeElement = doc.body;
    doc.createElement = (tag) => new FakeEl(tag, doc);
    doc.getElementById = (id) => doc.body.querySelectorAll(`#${id}`)[0] || null;
    doc.querySelector = (sel) => doc.body.querySelector(sel);
    const ls = fakeStorage();
    const timers = fakeTimers();
    const win = new FakeTarget();
    const env = { opened: [], popups: [] };
    Object.assign(win, {
      innerWidth: 1280, innerHeight: 800, outerWidth: 1300, screenX: 0, screenY: 0, TA_CONTENT: null,
      open(...args) {
        env.opened.push(args);
        const w = { closed: false, focused: 0, focus() { this.focused += 1; }, close() { this.closed = true; } };
        env.popups.push(w);
        return w;
      },
      matchMedia: () => ({ matches: false }),
      getSelection: () => null,
    });
    const ctx = vm.createContext({
      window: win, document: doc, localStorage: ls, sessionStorage: ss, console, Intl, Date, Math, JSON, URL, URLSearchParams, Blob: class {},
      setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout, setInterval() {}, clearInterval() {},
      location: { hash: '', protocol: 'file:' },
    });
    for (const f of [...CORE, ...DOMAIN, ...UI, 'js/features/mw.js']) vm.runInContext(read(f), ctx, { filename: f });
    const TA = win.TA;
    const state = TA.store.defaults();
    TA.store.get = () => state;
    TA.store.update = (fn) => fn(state);
    TA.router = { current: null };
    const toasts = [];
    TA.ui = { toast: (message, opts) => toasts.push({ message, opts }), announce() {} };
    return { TA, env, toasts };
  };

  // Mở popup ở phiên 1
  const s1 = makeEnv();
  assert.equal(s1.TA.mw.hasLivePopup(), false);
  assert.equal(s1.TA.mw.lastPopupInfo(), null);
  assert.equal(s1.TA.mw.openSite('cambridge', 'agenda'), true);
  assert.equal(s1.TA.mw.hasLivePopup(), true);
  assert.equal(s1.TA.mw.lastPopupInfo().site, 'cambridge');
  assert.equal(s1.TA.mw.lastPopupInfo().word, 'agenda');
  assert.equal(s1.TA.mw.lastPopupInfo().kind, 'dict');
  assert.ok(s1.TA.mw.lastPopupInfo().at > 0);

  // Giả lập F5: vm mới, mất handle popupWin nhưng vẫn còn sessionStorage
  const s2 = makeEnv();
  assert.equal(s2.TA.mw.hasLivePopup(), false);
  assert.equal(s2.TA.mw.hasPopup(), false);
  assert.equal(s2.TA.mw.popupInfo(), null);
  const last = s2.TA.mw.lastPopupInfo();
  assert.equal(last.site, 'cambridge');
  assert.equal(last.word, 'agenda');
  assert.equal(last.name, 'Cambridge Anh–Việt');

  // closePopup() khi mất handle → trả false và báo toast trung thực tiếng Việt
  assert.equal(s2.TA.mw.closePopup(), false);
  assert.equal(s2.toasts.length, 1);
  assert.match(s2.toasts[0].message, /Không còn liên kết tới cửa sổ Cambridge Anh–Việt/);

  // quiet: true không hiện toast (dùng khi khoá Thi thật)
  s2.toasts.length = 0;
  assert.equal(s2.TA.mw.closePopup({ quiet: true }), false);
  assert.equal(s2.toasts.length, 0);

  // Dữ liệu hỏng/giả mạo trong sessionStorage bị lọc sạch
  ss.setItem('nhip-toeic:mw-popup', JSON.stringify({ site: 'cambridge', word: 'budget', name: '<script>x</script>', kind: 'dict', at: 123 }));
  assert.equal(s2.TA.mw.lastPopupInfo().name, 'Cambridge Anh–Việt');
  ss.setItem('nhip-toeic:mw-popup', JSON.stringify({ site: 'evil-site', word: 'https://evil.com', kind: 'dict', at: 123 }));
  assert.equal(s2.TA.mw.lastPopupInfo(), null);

  // Đóng popup thật khi còn handle → xoá luôn sessionStorage
  assert.equal(s1.TA.mw.closePopup(), true);
  assert.equal(s1.env.popups[0].closed, true);
  assert.equal(s1.TA.mw.hasLivePopup(), false);
  assert.equal(ss.getItem('nhip-toeic:mw-popup'), null);

  // Không có cửa sổ nào từng mở → toast báo trung thực
  s2.toasts.length = 0;
  assert.equal(s2.TA.mw.closePopup(), false);
  assert.match(s2.toasts[0].message, /Hiện không có cửa sổ từ điển nhỏ nào đang mở/);
});
