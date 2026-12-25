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
// GY-NV-3: chữ trên màn (đã chốt: "mốc" thành "chỗ bắt đầu từng câu"; giữ "bộ máy Nói & Viết" nhưng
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

// ---------------------------------------------------------------------------
// Dựng thư viện Nói & Viết trong vm (không DOM): kiểm chuỗi HTML do mã tạo ra
// ---------------------------------------------------------------------------
const SW_LIB_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/motion.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-queue.js', 'js/features/sw.js', 'js/features/sw-recorder.js',
  'js/features/sw-grade.js', 'js/features/sw-library.js',
];
function loadLib() {
  const map = new Map();
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: { documentElement: {}, querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null), getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) },
    navigator: {}, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Blob, DataView, ArrayBuffer, Float32Array, Int16Array, Uint8Array, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win; win.globalThis = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const f of SW_LIB_FILES) vm.runInContext(read(f), ctx, { filename: f });
  return win.TA;
}
const EXAM = (over = {}) => ({ id: 'video:de-1', kind: 'video', title: 'Đề thử', ready: true, builtin: false, renamable: true, ...over });

// ---------------------------------------------------------------------------
// GY-NV-1: danh sách đề lên trên, khối Thêm đề gập lại
// ---------------------------------------------------------------------------
test('GY-NV-1: danh sách đề nằm trước khối Thêm đề; khối Thêm đề là <details> gập sẵn, giữ nguyên hai thẻ nhập', () => {
  const TA = loadLib();
  const shell = String(TA.swLibrary.renderLibraryShell());
  const iList = shell.indexOf('data-sw-list-slot');
  const iAdd = shell.indexOf('data-sw-add');
  assert.ok(iAdd > -1 && iList > -1, 'có cả khối Thêm đề lẫn danh sách');
  assert.ok(iAdd < iList, 'nút Thêm đề (gập) nằm trên danh sách nhưng chỉ chiếm một dòng');
  const m = shell.match(/<details class="sw-add"[^>]*data-sw-add[^>]*>/);
  assert.ok(m, 'khối thêm là <details>');
  assert.ok(!/\sopen\b/.test(m[0]), 'gập sẵn khi đã có đề');
  assert.match(shell, /<summary[^>]*>[^<]*<svg[\s\S]*?<\/svg>Thêm đề<\/summary>/);
  const body = shell.slice(shell.indexOf('<summary'), iList);
  assert.ok(body.includes('data-sw-video-import') && body.includes('data-sw-writing-import'), 'hai thẻ nhập nằm trong khối gập');
});

test('GY-NV-1: mã mở khối Thêm đề khi có việc đang chạy, máy trống đề, hay vừa chọn tệp', () => {
  const src = read('js/features/sw-library.js');
  assert.match(src, /const openAdd = /);
  const uses = src.match(/openAdd\(\)/g) || [];
  assert.ok(uses.length >= 4, `openAdd() phải được gọi ở trạng thái, tệp đã chọn, tải lên, máy trống (đang ${uses.length})`);
});

// ---------------------------------------------------------------------------
// GY-NV-4: thẻ đề, nút chính tách khỏi nút ít dùng
// ---------------------------------------------------------------------------
test('GY-NV-4: Đổi tên, Xuất gói đề, Tách đề, Xoá đề nằm trong menu "Thao tác khác"; Làm bài, Luyện câu ở ngoài', () => {
  const TA = loadLib();
  const card = String(TA.swLibrary.renderExamCard(EXAM(), { renamingId: '', splitJobs: new Map(), openBoards: new Set(), boards: new Map() }));
  const menuStart = card.indexOf('<div class="menu"');
  assert.ok(menuStart > -1, 'có menu');
  const outside = card.slice(0, menuStart);
  const inside = card.slice(menuStart);
  for (const k of ['data-sw-start-exam', 'data-sw-practice-exam']) assert.ok(outside.includes(k), `${k} ở ngoài menu`);
  for (const k of ['data-sw-split="', 'data-sw-export="', 'data-sw-rename="', 'data-sw-delete="']) {
    assert.ok(inside.includes(k) && !outside.includes(k), `${k} nằm trong menu`);
  }
  assert.match(card, /data-menu-toggle[^>]*aria-controls="(sw-more-[^"]+)"[^>]*aria-expanded="false"[^>]*aria-label="Thao tác khác với Đề thử"/);
  assert.ok(inside.indexOf('data-sw-delete') > inside.indexOf('data-sw-rename'), 'Xoá đề đứng cuối menu, xa nút chính');
  assert.match(card, /class="menu__item sw-menu-danger"[^>]*data-sw-delete/, 'Xoá đề có dấu hiệu nguy hiểm');
});

test('GY-NV-4: Làm bài và Luyện câu có chú thích (title + aria-describedby) và dòng giải thích chung ở đầu danh sách', () => {
  const TA = loadLib();
  const card = String(TA.swLibrary.renderExamCard(EXAM({ kind: 'pack', id: 'pack:a' }), { renamingId: '', splitJobs: new Map(), openBoards: new Set(), boards: new Map() }));
  assert.match(card, /data-sw-start-exam[^>]*aria-describedby="sw-lib-hint"|aria-describedby="sw-lib-hint"[^>]*data-sw-start-exam/);
  assert.match(card, /data-sw-practice-exam[^>]*aria-describedby="sw-lib-hint"|aria-describedby="sw-lib-hint"[^>]*data-sw-practice-exam/);
  const shell = String(TA.swLibrary.renderLibraryShell());
  assert.match(shell, /id="sw-lib-hint"[^>]*>[^<]*Làm bài: cả đề như thi thật\. Luyện câu: chọn vài câu để tập\./);
});

test('GY-NV-4: đề mẫu (không đổi tên, không xoá, không xuất) không có menu rỗng', () => {
  const TA = loadLib();
  const card = String(TA.swLibrary.renderExamCard(EXAM({ kind: 'pack', id: 'pack:m', builtin: true, renamable: false }), { renamingId: '', splitJobs: new Map(), openBoards: new Set(), boards: new Map() }));
  assert.ok(!card.includes('data-menu-toggle'), 'không hiện nút ⋯ khi không có gì để bỏ vào');
});

test('GY-NV-4: menu thả không bị cắt bởi content-visibility của thẻ đề', () => {
  assert.match(read("css/sw.css"), /\.sw-exam-card:has\(\[data-menu-toggle\]\[aria-expanded="true"\]\)\s*\{[^}]*content-visibility\s*:\s*visible/);
});

// ---------------------------------------------------------------------------
// GY-NV-5: nút mờ có lý do ngay cạnh
// ---------------------------------------------------------------------------
test('GY-NV-5: "Tạo đề Writing" mờ khi chưa chọn tệp, có dòng lý do và aria-describedby', () => {
  const TA = loadLib();
  const shell = String(TA.swLibrary.renderLibraryShell());
  assert.match(shell, /data-sw-writing-submit[^>]*aria-describedby="sw-writing-hint"[^>]*disabled|aria-describedby="sw-writing-hint"[^>]*data-sw-writing-submit/);
  assert.match(shell, /id="sw-writing-hint"[^>]*data-sw-writing-hint[^>]*>Chọn ít nhất một tệp \.docx, \.pdf hoặc ảnh để tạo đề\./);
});

test('GY-NV-5: lý do nút Bắt đầu mờ ở phòng luyện Speaking (chưa chọn câu, mic đang kiểm, mic lỗi, chưa bật mic)', () => {
  const src = read('js/features/sw-speaking-practice.js');
  const m = src.match(/function startBlockReason[\s\S]*?\n  }\n/);
  assert.ok(m, 'có hàm startBlockReason');
  const fn = vm.runInNewContext(`(${m[0].replace('function startBlockReason', 'function')})`);
  assert.equal(fn({ selected: 0, micReady: true }), 'Chưa chọn câu nào. Chọn ít nhất một câu ở khung chọn câu.');
  assert.equal(fn({ selected: 3, micReady: true }), '', 'đủ điều kiện thì không có lý do');
  assert.equal(fn({ selected: 3, preview: true }), '', 'xem thử không cần mic');
  assert.match(fn({ selected: 3, micChecking: true }), /Đang kiểm tra mic/);
  assert.match(fn({ selected: 3, micErrorMsg: 'x' }), /Xem thử đề, không ghi âm/);
  assert.match(fn({ selected: 3 }), /Chưa bật mic/);
  assert.match(src, /aria-describedby="sw-sp-begin-why"/);
  assert.match(src, /id="sw-sp-begin-why"/);
});

test('GY-NV-5: phòng luyện Writing có dòng lý do khi chưa chọn câu', () => {
  const src = read('js/features/sw-writing-practice.js');
  assert.match(src, /id="sw-wr-begin-why"[^>]*>Chưa chọn câu nào/);
  // Chạy thật mẫu html`` của nút: thuộc tính phải ra đúng aria-describedby="sw-wr-begin-why", không bị thoát dấu nháy
  const line = src.split('\n').find((l) => l.includes('data-sw-wr-begin ') && l.includes('selectedQs.size'));
  assert.ok(line, 'có dòng nút Bắt đầu');
  const tpl = line.match(/`<button[\s\S]*$/) || line.match(/<button[^]*$/);
  const ctx = vm.createContext({ window: {}, document: {} });
  ctx.window = ctx;
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js']) vm.runInContext(read(f), ctx, { filename: f });
  const html = ctx.TA.h.html;
  const render = (n) => String(vm.runInNewContext(`(html, selectedQs) => html\`${tpl[0].replace(/^`/, '').replace(/>\s*$/, '>')}\``, { }) (html, { size: n }));
  const off = render(0);
  const on = render(2);
  assert.match(off, /aria-describedby="sw-wr-begin-why"/);
  assert.ok(!off.includes('&quot;'), 'dấu nháy không bị thoát');
  assert.match(off, /\bdisabled\b/);
  assert.ok(!on.includes('aria-describedby') && !/\bdisabled\b/.test(on));
});

test('menu Khác: mũi tên, Home, End chuyển mục và focus rời menu thì đóng (js/app.js bindMenus)', () => {
  const src = read('js/app.js');
  assert.match(src, /'ArrowDown', 'ArrowUp', 'Home', 'End'/);
  assert.match(src, /addEventListener\('focusin'/);
});

test('thư viện #/sw nhận thả tệp ở cấp trang khi khối Thêm đề gập', () => {
  const src = read('js/features/sw-library.js');
  assert.match(src, /root\.addEventListener\('drop', onPageDrop\)/);
  assert.match(src, /openAdd\(\);\n\s*const first = files\[0\]/);
});
