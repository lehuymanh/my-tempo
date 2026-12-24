/**
 * v8-5 — Điều hướng: 5 nhóm (Hôm nay · Luyện · Kho · Tiến độ · Khác), đường cũ vẫn mở được, một trang một tên,
 * số trên mục nhớ đệm (không tính lại theo từng phím gõ), lịch đổi ngày tại chỗ, Tiến độ giữ chỗ, không gọi phông mạng.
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

/** Mọi tệp js mà index.html nạp, trừ boot.js và app.js (cần DOM thật). */
const SCRIPTS = [...read('index.html').matchAll(/<script src="(js\/[^"]+)"/g)].map((m) => m[1])
  .filter((f) => f !== 'js/boot.js' && f !== 'js/app.js');

function load({ history = null } = {}) {
  const el = () => ({ className: '', style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, removeAttribute() {}, appendChild() {}, append() {}, addEventListener() {},
    querySelector: () => null, querySelectorAll: () => [], remove() {} });
  const window = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html', origin: 'null' },
  };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set, WeakMap,
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
    AbortController, FormData: class { append() {} }, Blob: class {}, TextEncoder, TextDecoder,
    requestAnimationFrame: (fn) => fn(), cancelAnimationFrame() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: window.location, navigator: { onLine: true, userAgent: 'node' },
    history: history || { state: null, replaceState() {}, pushState() {} },
    fetch: () => Promise.reject(new Error('không có mạng trong test')),
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} }, style: {} },
      createElement: el, createElementNS: el, querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null, body: el(), head: el(), addEventListener() {}, removeEventListener() {},
    },
  });
  ctx.self = window;
  for (const f of SCRIPTS) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const TA = load();
const pages = () => TA.registry.pages();
const pageById = (id) => pages().find((p) => p.id === id);

test('Nhóm điều hướng: 5 nhóm, đủ trang trong từng nhóm, trang con sáng đúng nhóm', () => {
  assert.deepEqual(clone(TA.nav.sections().map((s) => [s.id, s.label])), [
    ['hom-nay', 'Hôm nay'], ['luyen', 'Luyện'], ['kho', 'Kho'], ['tien-do', 'Tiến độ'], ['khac', 'Khác'],
  ]);
  const by = (id) => clone(TA.nav.pagesOf(id).map((p) => p.nav.label));
  assert.deepEqual(by('hom-nay'), ['Hôm nay', 'Lịch & buổi học']);
  assert.deepEqual(by('luyen'), ['Ôn tập', 'Đề & sách', 'Chép chính tả', 'Nói & Viết', 'Sổ lỗi sai']);
  assert.deepEqual(by('kho'), ['Từ vựng', 'Từ điển Hình ảnh', 'Ghi chép']);
  assert.deepEqual(by('tien-do'), ['Tiến độ']);
  assert.deepEqual(by('khac'), ['Gửi tài liệu', 'Phương pháp học', 'Cài đặt']);
  // Mỗi trang có mục điều hướng thuộc đúng một nhóm đã khai
  const ids = new Set(TA.nav.sections().map((s) => s.id));
  for (const p of TA.registry.navItems()) assert.ok(ids.has(p.nav.section), `${p.id} thiếu nhóm`);

  const expect = {
    session: 'hom-nay', quiz: 'luyen', exam: 'luyen', 'mock-new': 'luyen', dictations: 'luyen', dictation: 'luyen',
    'dictation-new': 'luyen', 'practice-cu': 'luyen', 'sw-review': 'luyen', 'sw-writing-review': 'luyen',
    'sw-writing-edit': 'luyen', 'sw-writing-practice': 'luyen', 'sw-speaking-practice': 'luyen', 'sw-marker': 'luyen',
    'visual-dict': 'kho', credits: 'khac', upload: 'khac',
  };
  for (const [id, sec] of Object.entries(expect)) {
    assert.ok(pageById(id), `thiếu trang ${id}`);
    assert.equal(TA.nav.sectionOf(id), sec, `${id} phải sáng nhóm ${sec}`);
  }
  assert.equal(TA.nav.entry('luyen'), '/review');
  assert.equal(TA.nav.entry('kho'), '/vocab');
  // Khác là menu: không có thanh trang đầu trang; menu có hướng dẫn và sao lưu
  assert.equal(String(TA.nav.subnav(pageById('settings'), TA.store.defaults())), '');
  const khac = TA.nav.khacItems().map((i) => i.label).filter(Boolean);
  assert.deepEqual(clone(khac), ['Gửi tài liệu', 'Phương pháp học', 'Cài đặt', 'Hướng dẫn sử dụng', 'Xuất sao lưu']);
});

test('Đường cũ vẫn mở được: mọi đường trước v8-5 còn trang, #/practice là bí danh của Đề & sách', () => {
  const statics = ['/', '/calendar', '/review', '/practice', '/de-sach', '/sw', '/mistakes', '/vocab', '/visual-dict',
    '/notes', '/progress', '/tai-len', '/method', '/settings', '/nguon', '/dictation', '/dictation/new', '/mock/new'];
  for (const p of statics) assert.ok(pages().some((pg) => pg.path === p), `đường ${p} phải còn`);
  for (const p of ['/session/:id', '/quiz/:id', '/exam/:id', '/dictation/:id', '/sw/review/:id']) {
    assert.ok(pages().some((pg) => pg.path === p), `đường ${p} phải còn`);
  }
  const alias = pageById('practice-cu');
  assert.equal(alias.path, '/practice');
  assert.equal(alias.aliasOf, 'practice');
  assert.equal(alias.nav, undefined, 'bí danh không thêm mục điều hướng thứ hai');
  assert.equal(TA.nav.ownerOf('practice-cu').id, 'practice');
  assert.match(String(TA.nav.subnav(alias, TA.store.defaults())), /data-nav-id="practice"[^>]*aria-current="page"/);
});

test('Một trang một tên: nhãn điều hướng = tiêu đề trang, không trùng nhau, bảng lệnh dùng cùng tên', () => {
  const nav = TA.registry.navItems();
  for (const p of nav) {
    if (typeof p.title === 'string') assert.equal(p.nav.label, p.title, `${p.id}: nhãn và tiêu đề phải trùng`);
  }
  const labels = nav.map((p) => p.nav.label);
  assert.equal(new Set(labels).size, labels.length, `nhãn trùng: ${labels}`);
  // Tên nhóm chỉ trùng tên trang khi nhóm đó chính là trang đó
  for (const s of TA.nav.sections()) {
    const same = nav.find((p) => p.nav.label === s.label);
    if (same) assert.equal(same.nav.section, s.id, `nhóm ${s.label} trùng tên trang ở nhóm khác`);
  }
  // Chỉ còn một trang có chữ "Viết" và không trang nào tên "Thêm"
  assert.deepEqual(clone(labels.filter((l) => /Viết/.test(l))), ['Nói & Viết']);
  assert.ok(!labels.some((l) => /^Thêm/.test(l)));

  // Bảng lệnh: mỗi trang đúng một mục, cùng tên, không có hai mục cùng nhãn
  const all = TA.palette.entries('');
  const names = all.map((e) => e.label);
  assert.equal(new Set(names).size, names.length, `bảng lệnh trùng nhãn: ${names.filter((n, i) => names.indexOf(n) !== i)}`);
  for (const p of nav) assert.ok(names.includes(p.nav.label), `bảng lệnh thiếu ${p.nav.label}`);
  // Tìm bằng tên cũ vẫn ra trang mới
  const hit = (q) => TA.palette.entries(q).map((e) => e.label);
  assert.ok(hit('hanh trinh').includes('Hôm nay'));
  assert.ok(hit('lich hoc').includes('Lịch & buổi học'));
  assert.ok(hit('nhat ky').some((l) => /Nhật ký tiếng Anh|Ghi chép/.test(l)));

  // index.html: nút + là "Tạo mới", không còn menu ⋯ "Thêm"
  const index = read('index.html');
  assert.doesNotMatch(index, /id="menu-more"/);
  assert.match(index, /aria-label="Tạo mới"/);
  assert.doesNotMatch(index, />Thêm</);
  // app.js: tab cuối là Khác, không phải Thêm
  const app = read('js/app.js');
  assert.match(app, /data-khac-sheet/);
  assert.doesNotMatch(app, /['>]Thêm['<]/);
});

test('Số trên mục nhớ đệm: vẽ lại không tính lại, lưu lặng lẽ (gõ chữ) không xoá đệm, đổi dữ liệu thật thì tính lại', () => {
  const page = pageById('mistakes');
  const orig = page.nav.badge;
  let calls = 0;
  page.nav.badge = (s) => { calls += 1; return orig(s); };
  try {
    const s = TA.store.defaults();
    TA.nav.invalidate();
    TA.nav.badge(page, s); TA.nav.badge(page, s); TA.nav.subnav(page, s);
    assert.equal(calls, 1, 'ba lần hỏi chỉ tính một lần');
    TA.bus.emit('store:change', { quiet: true, reason: 'gõ chữ' });
    TA.nav.badge(page, s);
    assert.equal(calls, 1, 'lưu lặng lẽ không tính lại');
    TA.bus.emit('store:change', { quiet: false });
    TA.nav.badge(page, s);
    assert.equal(calls, 2, 'đổi dữ liệu thật thì tính lại');
  } finally { page.nav.badge = orig; }

  const app = read('js/app.js');
  const ms = Number((app.match(/NAV_QUIET_MS\s*=\s*(\d+)/) || [])[1]);
  assert.ok(ms >= 250 && ms <= 1000, 'gom thay đổi lặng lẽ trong khoảng 0,25–1 giây');
  assert.match(app, /function navAfterChange\(quiet\)[\s\S]*?clearTimeout\(navTimer\)[\s\S]*?setTimeout\(\(\) => \{[^}]*TA\.nav\.invalidate\(\);\s*renderNav\(\);/);
  assert.match(app, /navAfterChange\(!!\(p && p\.quiet\)\)/);
  assert.match(app, /TA\.router\.setPageTop\(/);
});

/** Lưới lịch giả: đủ để thấy chọn ngày trong tháng không vẽ lại cả trang. */
function fakeCalendar(days) {
  const cell = (iso) => {
    const attrs = {}; const cls = new Set();
    return { dataset: { day: iso }, attrs, cls, focused: false,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) },
      setAttribute: (k, v) => { attrs[k] = v; }, focus() { this.focused = true; } };
  };
  const cells = Object.fromEntries(days.map((d) => [d, cell(d)]));
  const grid = { querySelector: (sel) => {
    const m = sel.match(/data-day="([^"]+)"/);
    if (m) return cells[m[1]] || null;
    return Object.values(cells).find((c) => c.cls.has('is-selected')) || null;
  } };
  const panel = { outerHTML: '' };
  const create = { dataset: { date: '' } };
  const root = { querySelector: (sel) => {
    if (sel === '.cal') return grid;
    if (sel === '.day-panel') return panel;
    if (sel.includes('new-session')) return create;
    const m = sel.match(/data-day="([^"]+)"/);
    return m ? cells[m[1]] || null : null;
  } };
  return { root, cells, panel, create };
}

test('Lịch: phím mũi tên trong tháng chỉ đổi ô chọn và bảng ngày, sang tháng khác mới vẽ lại', () => {
  const replaced = [];
  const T = load({ history: { state: null, replaceState: (s, t, url) => replaced.push(url), pushState() {} } });
  const page = T.registry.pages().find((p) => p.id === 'calendar');
  const handlers = {};
  const setQuery = [];
  const ctx = {
    state: T.store.defaults(), path: '/calendar', query: { m: '2026-12', d: '2026-12-10' },
    on: (type, sel, fn) => { handlers[`${type} ${sel}`] = fn; },
    setQuery: (q) => setQuery.push(q), navigate() {},
  };
  const { root, cells, panel, create } = fakeCalendar(['2026-12-10', '2026-12-11', '2026-12-31']);
  cells['2026-12-10'].cls.add('is-selected');
  page.mount(root, ctx);
  const key = handlers['keydown [data-day]'];
  assert.ok(key, 'lịch nghe phím trên ô ngày');

  key({ key: 'ArrowRight', preventDefault() {} }, cells['2026-12-10']);
  assert.equal(setQuery.length, 0, 'trong tháng: không gọi setQuery (không vẽ lại cả trang)');
  assert.ok(cells['2026-12-11'].cls.has('is-selected'));
  assert.ok(!cells['2026-12-10'].cls.has('is-selected'));
  assert.equal(cells['2026-12-11'].attrs['aria-pressed'], 'true');
  assert.equal(cells['2026-12-11'].attrs.tabindex, '0');
  assert.equal(cells['2026-12-10'].attrs.tabindex, '-1');
  assert.ok(cells['2026-12-11'].focused);
  assert.match(panel.outerHTML, /day-panel/);
  assert.equal(create.dataset.date, '2026-12-11');
  assert.equal(replaced.length, 1);
  assert.match(replaced[0], /^#\/calendar\?/);
  assert.match(replaced[0], /d=2026-12-11/);

  // Bấm chuột cũng tại chỗ
  handlers['click [data-day]']({}, cells['2026-12-31']);
  assert.equal(setQuery.length, 0);
  assert.equal(create.dataset.date, '2026-12-31');

  // Sang tháng sau: lưới đổi, vẽ lại qua setQuery
  key({ key: 'ArrowRight', preventDefault() {} }, cells['2026-12-31']);
  assert.deepEqual(clone(setQuery), [{ d: '2027-01-01', m: '2027-01' }]);
});

test('Tiến độ giữ chỗ: biểu đồ có chiều cao sẵn, Nói & Viết đang tải có khung chờ', () => {
  const src = read('js/features/progress.js');
  assert.match(src, /class="chart-slot/);
  assert.match(src, /--chart-h/);
  assert.match(src, /stat__skeleton/);
  assert.match(src, /minHeight/);
  const css = read('css/pages.css');
  assert.match(css, /\.chart-slot\s*\{[^}]*min-height:\s*var\(--chart-h/);
  assert.match(css, /\.stat__skeleton/);
  // Khung chờ tôn trọng giảm chuyển động nếu có hoạt ảnh
  const sk = css.match(/\.stat__skeleton[^{]*\{[^}]*\}/g) || [];
  if (sk.some((r) => /animation/.test(r))) assert.match(css, /prefers-reduced-motion[\s\S]*stat__skeleton/);
});

test('Phông chữ: không gọi Google Fonts, CSP không còn máy chủ phông ngoài', () => {
  for (const f of ['index.html', 'huong-dan.html', 'js/boot.js', 'css/tokens.css', 'tools/lib/public.mjs']) {
    const s = read(f);
    assert.doesNotMatch(s, /fonts\.googleapis\.com|fonts\.gstatic\.com/, `${f} còn gọi Google Fonts`);
  }
  assert.match(read('tools/lib/public.mjs'), /font-src 'self'/);
  assert.match(read('css/tokens.css'), /local\(/);
});

test('Thanh điều hướng: nhóm hiển thị trên màn hẹp và dùng được bằng bàn phím', () => {
  const base = read('css/base.css');
  const mainNav = base.match(/\.main-nav\s*\{[^}]*\}/);
  assert.ok(mainNav);
  assert.doesNotMatch(mainNav[0], /overflow-x:\s*auto/);
  assert.match(base, /\.main-nav button\.nav-link/);
  assert.match(read('css/pages.css'), /\.section-nav/);
  const app = read('js/app.js');
  assert.match(app, /data-menu-toggle aria-controls="menu-khac" aria-expanded="false"/);
  assert.match(app, /aria-current/);
});
