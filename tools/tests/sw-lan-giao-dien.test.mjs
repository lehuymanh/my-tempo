/**
 * Nhóm Nói & Viết, giao diện (GY-NV-1..5, C4-04, C4-07): toast có nút đóng khi hiện lâu hoặc báo lỗi,
 * sw-self-check dùng đúng khoá { type }, beep() không treo khi AudioContext bị tạm dừng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// ---------------------------------------------------------------------------
// GY-NV-2: toast
// ---------------------------------------------------------------------------
function loadToast() {
  const timers = [];
  const makeEl = (tag) => {
    const listeners = {};
    const cls = new Set();
    const el = {
      tagName: tag.toUpperCase(), children: [], parentNode: null, attrs: {}, _kids: {},
      classList: { add: (x) => cls.add(x), remove: (x) => cls.delete(x), contains: (x) => cls.has(x) },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((x) => x !== this); this.parentNode = null; },
      addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
      removeEventListener() {},
      fire(ev) { for (const fn of [...(listeners[ev] || [])]) fn({ type: ev, target: el }); },
      querySelector(sel) { return this._kids[sel] || null; },
      querySelectorAll: () => [],
    };
    return el;
  };
  const body = makeEl('body');
  const doc = { body, documentElement: body, activeElement: body, createElement: makeEl, getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {} };
  const win = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: true }) };
  const ctx = vm.createContext({ window: win, document: doc, console, Intl, Date, Math, JSON, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {} });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js']) vm.runInContext(read(f), ctx, { filename: f });
  const made = [];
  win.TA.h.toElement = (view) => {
    const s = String(view);
    const el = makeEl('div');
    el._html = s;
    // Giả lập querySelector theo chuỗi HTML đã dựng: có phần tử nào thì có nút giả.
    if (s.includes('toast__close')) el._kids['.toast__close'] = makeEl('button');
    if (s.includes('data-toast-action')) el._kids['[data-toast-action]'] = makeEl('button');
    made.push(el);
    return el;
  };
  vm.runInContext(read('js/core/ui.js'), ctx, { filename: 'js/core/ui.js' });
  return { TA: win.TA, made };
}

test('GY-NV-2: toast hiện lâu (> 4 giây) hoặc báo lỗi có nút đóng; toast ngắn thì không', () => {
  const { TA, made } = loadToast();
  TA.ui.toast('Đã lưu.');
  TA.ui.toast('Chờ lâu', { timeout: 8000 });
  TA.ui.toast('Hỏng rồi', { type: 'error' });
  TA.ui.toast('Hoàn tác?', { action: { label: 'Hoàn tác', run() {} } });
  const [ngan, lau, loi, hanhDong] = made.filter((e) => e._html && e._html.includes('class="toast '));
  assert.ok(!ngan._html.includes('toast__close'), 'toast ngắn không cần nút đóng');
  assert.ok(lau._html.includes('class="toast__close"') && lau._html.includes('aria-label="Đóng thông báo"'), 'toast > 4 giây có nút đóng có nhãn');
  assert.ok(loi._html.includes('toast__close'), 'toast lỗi có nút đóng');
  assert.ok(hanhDong._html.includes('data-toast-action'), 'nút hành động có dấu riêng, không lẫn với nút đóng');
});

test('GY-NV-2: bấm nút đóng thì toast rời đi ngay; nút hành động vẫn chạy', () => {
  const { TA, made } = loadToast();
  let ran = 0;
  TA.ui.toast('Lỗi dài', { type: 'error', action: { label: 'Thử lại', run() { ran++; } } });
  const el = made.find((e) => e._html && e._html.includes('class="toast '));
  el._kids['.toast__close'].fire('click');
  assert.ok(el.classList.contains('is-leaving'), 'đóng thì có lớp is-leaving');
  const { TA: TA2, made: made2 } = loadToast();
  TA2.ui.toast('Thử lại?', { action: { label: 'Thử lại', run() { ran++; } } });
  const el2 = made2.find((e) => e._html && e._html.includes('class="toast '));
  el2._kids['[data-toast-action]'].fire('click');
  assert.equal(ran, 1, 'nút hành động chạy đúng một lần');
});

test('GY-NV-2: CSS toast cho nút đóng một vùng bấm đủ lớn', () => {
  const css = read('css/components.css');
  const m = css.match(/\.toast__close\s*\{[^}]*min-width\s*:\s*(\d+)px[^}]*min-height\s*:\s*(\d+)px/s);
  assert.ok(m && +m[1] >= 24 && +m[2] >= 24, 'vùng bấm ≥ 24 × 24 px (WCAG 2.5.8)');
});

// ---------------------------------------------------------------------------
// C4-04: sw-self-check
// ---------------------------------------------------------------------------
test('C4-04: sw-self-check truyền { type } cho toast, không còn { tone }', () => {
  const src = read('js/features/sw-self-check.js');
  assert.ok(!/toast\([^)]*\{\s*tone:/.test(src), 'toast không đọc khoá tone');
  assert.match(src, /toast\(msg, \{ type: 'error' \}\)/);
  assert.match(src, /toast\(`Đã lưu tự đánh giá câu \$\{q\}\.`, \{ type: 'ok' \}\)/);
  for (const f of fs.readdirSync(path.join(ROOT, 'js/features')).filter((n) => /^sw.*\.js$/.test(n))) {
    assert.ok(!/ui\.toast\([^\n]*\btone:/.test(read(`js/features/${f}`)), `${f}: toast phải dùng type`);
  }
});

// ---------------------------------------------------------------------------
// C4-07: beep không treo
// ---------------------------------------------------------------------------
test('C4-07: beep() trả lời trong ~2 giây dù AudioContext tạm dừng (onended không bao giờ tới)', async () => {
  const ctx = vm.createContext({ window: {}, navigator: {}, console, Math, Promise, setTimeout, clearTimeout, performance, Float32Array, Int16Array, Uint8Array, Date, TextEncoder, URL, Blob, ArrayBuffer, DataView, Number, String, Array, Object, Map, Set, Error, RegExp, JSON, Intl });
  ctx.window.TA = {}; ctx.window.window = ctx.window; ctx.window.navigator = ctx.navigator; ctx.window.document = {};
  vm.runInContext('var TA = window.TA;', ctx);
  vm.runInContext(read('js/core/namespace.js'), ctx);
  vm.runInContext(read('js/core/utils.js'), ctx);
  vm.runInContext(read('js/features/sw-recorder.js'), ctx);
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 0 };
  const fake = {
    currentTime: 0, destination: {},
    createGain: () => ({ gain: param, connect: (n) => n }),
    createOscillator: () => ({ frequency: { value: 0 }, connect: (n) => n, start() {}, stop() {}, onended: null }), // không bao giờ gọi onended
  };
  const t0 = Date.now();
  await vm.runInContext('window.TA.swRecorder', ctx).beep(fake, { duration: 0.4 });
  assert.ok(Date.now() - t0 < 2500, `beep treo ${Date.now() - t0} ms`);
});

// ---------------------------------------------------------------------------
// GY-NV-3: chữ trên màn (đã chốt: "mốc" thành "điểm bắt đầu từng câu"; giữ "bộ máy Nói & Viết" nhưng
// lần đầu ở mỗi màn có lời giải thích; "Claude" chỉ ở chỗ hướng dẫn kết nối và trong lời nhắn dán cho Claude)
// ---------------------------------------------------------------------------
function codeLines(rel) {
  return read(rel).split('\n').map((l, i) => ({ n: i + 1, t: l }))
    .filter(({ t }) => !/^\s*(\/\/|\*|\/\*)/.test(t))
    .map(({ n, t }) => ({ n, t: t.replace(/\s\/\/\s.*$/, '') }));
}
const SW_FILES = [
  ...fs.readdirSync(path.join(ROOT, 'js/features')).filter((n) => /^sw.*\.js$/.test(n)).map((n) => `js/features/${n}`),
  'js/domain/sw-marker.js',
];

test('GY-NV-3: chữ hiển thị của Nói & Viết không còn từ "mốc" (trừ lời nhắn cho Claude nêu tên tool)', () => {
  const bad = [];
  for (const f of SW_FILES) {
    for (const { n, t } of codeLines(f)) {
      if (/mark_video_exam|Dùng MCP server toeic-speaking/.test(t)) continue; // lời nhắn dán cho Claude: giữ đúng tên prompt/tool của MCP
      if (/\bmốc\b/i.test(t)) bad.push(`${f}:${n}: ${t.trim().slice(0, 100)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('GY-NV-3: lần đầu nhắc "bộ máy Nói & Viết" ở màn xem lại và màn tổng quan có lời giải thích', () => {
  const GLOSS = 'phần mềm chạy trên máy bạn để nghe và chấm';
  for (const f of ['js/features/sw.js', 'js/features/sw-review.js', 'js/features/sw-writing-review.js', 'js/features/sw-writing-practice.js']) {
    assert.ok(read(f).includes(GLOSS), `${f}: thiếu lời giải thích bộ máy`);
  }
  assert.ok(!/Bộ máy sẵn sàng/.test(read('js/features/sw.js')), 'chip trạng thái nêu đủ tên: Bộ máy Nói & Viết sẵn sàng');
  assert.ok(!/bộ máy Python/.test(SW_FILES.map((f) => codeLines(f).map((l) => l.t).join('\n')).join('\n')), 'không để chữ "Python" trên màn');
});

test('GY-NV-3: "Claude" trong mô tả đổi thành "trợ lý AI"; còn ở chỗ hướng dẫn kết nối', () => {
  const lib = read('js/features/sw-library.js');
  assert.ok(!/hoàn thiện\.<\/p>/.test(lib) || !/bạn hoặc Claude/.test(lib), 'mô tả nhập đề Writing không nhắc Claude');
  assert.ok(!/Nhờ Claude đánh dấu/.test(lib));
  assert.ok(!/Nhờ Claude điền giúp/.test(read('js/features/sw-writing-edit.js')));
});
