/**
 * Rà giao diện 2.10.0, mảng Nói & Viết:
 *   noi-viet-1  Đánh dấu: video + thanh tua nằm trong khối dính riêng (.sw-mk-stage), không nằm trong thẻ dài.
 *   noi-viet-2  "Luyện câu" (?pick=1, không ?q=) bắt đầu từ tập chọn trống ở Speaking và Writing.
 *   noi-viet-3  Thư viện: đề làm được ngay lên trước, đề nháp xuống sau (thứ tự cũ giữ trong từng nhóm).
 *   noi-viet-4  Lời lỗi phân tích chỉ đúng chỗ người học nhìn thấy.
 *   cua-so-hep-2/3  Bước mới của phòng luyện về đầu trang; thanh Writing một dòng ở nửa màn hình.
 *   loi-chu-6   Ngày giờ dd/mm/yyyy hh:mm.
 *   chuyen-dong-2  Cuộn của màn xem lại theo TA.motion.scrollBehavior().
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const src = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadDomain(extra = []) {
  const map = new Map();
  const storage = { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: { documentElement: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: storage, navigator: {}, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win; win.globalThis = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', ...extra]) {
    vm.runInContext(src(rel), ctx, { filename: rel });
  }
  return win.TA;
}

test('noi-viet-1: video và thanh tua nằm trong khối dính riêng, cột media kéo dài suốt cột câu', () => {
  const js = src('js/features/sw-marker.js');
  const stage = js.slice(js.indexOf('class="card card--pad-sm sw-mk-stage"'), js.indexOf('class="card card--pad-sm sw-mk-video-card"'));
  assert.ok(stage.length > 50, 'có khối .sw-mk-stage đứng trước thẻ còn lại');
  for (const need of ['data-mk-video', 'data-mk-clock', 'data-mk-playpause', 'data-mk-seek']) assert.ok(stage.includes(need), `${need} nằm trong khối dính`);
  const rest = js.slice(js.indexOf('class="card card--pad-sm sw-mk-video-card"'), js.indexOf('<section class="card card--pad-sm sw-mk-editor">'));
  assert.ok(!rest.includes('data-mk-video>') && !rest.includes('data-mk-seek='), 'video và nút tua không còn trong thẻ dài');

  const css = src('css/sw.css');
  assert.match(css, /\.sw-mk-stage\s*\{[^}]*position:\s*sticky/);
  assert.match(css, /\.sw-mk-media\s*\{[^}]*align-self:\s*stretch/);
  // Tay kéo và kim của hai thanh thời gian (z-index 2–4) phải nằm gọn trong thẻ của chúng, không nổi lên trên khối dính
  assert.match(css, /\.sw-mk-video-card,\s*\.sw-mk-editor\s*\{[^}]*isolation:\s*isolate/);
  // Một cột: bỏ lưới và display: contents để khối dính chạy suốt trang
  const narrow = css.slice(css.indexOf('@media (max-width: 960px) {\n  /* Một cột'));
  assert.match(narrow, /\.sw-mk-layout\s*\{[^}]*display:\s*flex/);
  assert.match(narrow, /\.sw-mk-media\s*\{[^}]*display:\s*contents/);
});

test('noi-viet-2: "Luyện câu" (?pick=1, không ?q=) mở với tập chọn trống ở cả hai phòng', () => {
  for (const rel of ['js/features/sw-speaking-practice.js', 'js/features/sw-writing-practice.js']) {
    const js = src(rel);
    assert.match(js, /const pickFirst = Boolean\(ctx\.query && ctx\.query\.pick === '1'\);\s*selectedQs = new Set\(picked \|\| \(pickFirst \? \[\] : allQs\)\);/, rel);
    assert.match(js, /Chọn câu để bắt đầu/, `${rel}: nút nói rõ việc cần làm khi chưa chọn câu`);
  }
});

test('noi-viet-3: đề làm được ngay lên trước đề nháp, giữ thứ tự cũ trong từng nhóm', () => {
  const js = src('js/features/sw-library.js');
  assert.match(js, /readyFirst\(filterExams\(state\.exams/, 'danh sách hiển thị đi qua readyFirst');
  const m = /function readyFirst\(exams\) \{[\s\S]*?\n  \}\n/.exec(js);
  assert.ok(m, 'có hàm readyFirst');
  const readyFirst = vm.runInNewContext(`(${m[0].replace('function readyFirst', 'function')})`);
  const list = [
    { id: 'n1', ready: false }, { id: 'a', ready: true }, { id: 'n2', ready: false },
    { id: 'b', ready: true }, { id: 'c' }, { id: 'n3', ready: false },
  ];
  assert.deepEqual(readyFirst(list).map((e) => e.id), ['a', 'b', 'c', 'n1', 'n2', 'n3']);
  assert.deepEqual(list.map((e) => e.id), ['n1', 'a', 'n2', 'b', 'c', 'n3'], 'không đổi mảng gốc (luyện nối tiếp dùng state.exams)');
});

test('noi-viet-4: lời lỗi phân tích chỉ tới mục người học nhìn thấy', () => {
  const TA = loadDomain();
  const info = TA.sw.analysisErrorInfo('RuntimeError: something broke');
  assert.equal(info.message, 'Phân tích gặp lỗi. Bấm Phân tích lại. Nếu vẫn lỗi, mở câu đó và xem Chi tiết kỹ thuật.');
  assert.equal(info.detail, 'RuntimeError: something broke');
});

test('loi-chu-6: ngày giờ của Nói & Viết là dd/mm/yyyy hh:mm', () => {
  const TA = loadDomain();
  assert.equal(TA.sw.formatDateTime(new Date(2026, 11, 26, 6, 9).toISOString()), '26/12/2026 06:09');
  assert.equal(TA.sw.formatDateTime(new Date(2026, 0, 5, 18, 30).getTime()), '05/01/2026 18:30');
  assert.equal(TA.sw.formatDateTime(''), '—');
  assert.equal(TA.sw.formatDateTime('không phải ngày'), 'không phải ngày');
  assert.doesNotMatch(src('js/features/sw-speaking-practice.js'), /dateStyle/);
});

test('cua-so-hep-2: bước mới về đầu trang, vẽ lại cùng bước thì không cuộn', () => {
  for (const rel of ['js/features/sw-speaking-practice.js', 'js/features/sw-writing-practice.js']) {
    const js = src(rel);
    const i = js.indexOf('let lastStepKey');
    assert.ok(i > 0, rel);
    assert.match(js.slice(i, i + 900), /stepKey !== lastStepKey|key !== lastStepKey/);
    assert.match(js.slice(i, i + 900), /window\.scrollTo\(0, 0\)/);
  }
  // Ô gõ không kéo trang xuống lúc vào câu: tranh và từ gợi ý ở lại trong tầm nhìn
  const wr = src('js/features/sw-writing-practice.js');
  assert.doesNotMatch(wr.slice(wr.indexOf('function renderQuestionView'), wr.indexOf('async function runSection')), /area\.focus\(\)/);
  // Màn Hướng dẫn không kéo xuống hộp "chưa có giọng đọc"
  assert.match(src('js/features/sw-speaking-practice.js'), /!\/\\bsw-directions\\b\/\.test\(String\(card\.className \|\| ''\)\)\) box\.scrollIntoView/);
});

test('cua-so-hep-3: thanh Writing ở cửa sổ hẹp bỏ dòng phụ để còn một dòng', () => {
  const css = src('css/sw.css');
  const m = /@media \(max-width: 1000px\) \{\s*\.sw-room--writing \.sw-room__bar \{[\s\S]*?\n\}\n/.exec(css);
  assert.ok(m, 'có khối @media cho thanh Writing');
  assert.match(m[0], /data-sw-wr-sub/);
  assert.match(m[0], /clip:\s*rect\(0 0 0 0\)/, 'dòng phụ vẫn còn cho trình đọc màn hình');
});

test('chuyen-dong-2: cuộn tới đoạn video ở màn xem lại theo cài đặt chuyển động', () => {
  const js = src('js/features/sw-review.js');
  assert.doesNotMatch(js, /behavior:\s*'smooth'/);
  assert.match(js, /TA\.motion\.scrollBehavior\(\) : 'auto'/);
});
