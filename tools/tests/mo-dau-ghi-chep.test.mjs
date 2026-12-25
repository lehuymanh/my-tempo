/**
 * Ghi chép: trang trống gọn (gy-ghi-chep-1) và nhãn chữ cho Chủ đề, Thẻ, Part (gy-ghi-chep-2).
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

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
  'js/core/motion.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/mermaid-lite.js',
];
const FEATURES = [
  'js/features/shared/views.js', 'js/features/shared/forms.js',
  'js/features/notes.js', 'js/features/session/notes.js',
];

function load(extra = FEATURES) {
  const el = () => ({
    className: '', style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', hidden: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {}, appendChild() {}, append() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, focus() {}, remove() {},
  });
  const window = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '#/notes', protocol: 'file:', pathname: '/nhip/index.html', origin: 'null' },
  };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} }, style: {} },
      createElement: el, querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null, body: el(), head: el(),
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return window.TA;
}


const page = () => load().registry.pages().find((p) => p.id === 'notes');
const render = (TA, s, query = {}) => String(TA.registry.pages().find((p) => p.id === 'notes').render({ state: s, query }));

test('gy-ghi-chep-1: chưa có ghi chép thì chỉ còn khung trống có hai nút, không tab và không bộ lọc', () => {
  const TA = load();
  const s = TA.store.defaults();
  const out = render(TA, s);
  assert.match(out, /Chưa có ghi chép nào/);
  assert.doesNotMatch(out, /data-filter=/, 'không vẽ tab khi rỗng');
  assert.doesNotMatch(out, /notes-part-filter|notes-search|notes-sort/, 'không vẽ bộ lọc khi rỗng');
  const empty = out.slice(out.indexOf('class="empty'));
  assert.match(empty, /data-new="note"/, 'nút Ghi chép mới nằm trong khung trống');
  assert.match(empty, /data-new="journal"/, 'nút Nhật ký nằm trong khung trống');
  assert.equal((out.match(/data-new="note"/g) || []).length, 1, 'không lặp nút ở đầu trang');
});

test('gy-ghi-chep-1: có ghi chép thì đủ tab và bộ lọc; ô chủ đề chỉ hiện khi có chủ đề', () => {
  const TA = load();
  const s = TA.store.defaults();
  TA.notes.add(s, { kind: 'note', date: '2026-10-12', title: 'A', body: 'x', parts: ['p5'], topic: '', paper: 'lined' });
  let out = render(TA, s);
  assert.match(out, /data-filter="all"/);
  assert.match(out, /data-filter="journal"/);
  assert.match(out, /notes-part-filter/);
  assert.match(out, /data-new="note"/);
  assert.doesNotMatch(out, /notes-topic-filter/, 'chưa có chủ đề nào thì không có ô chọn chủ đề');
  TA.notes.add(s, { kind: 'note', date: '2026-10-13', title: 'B', body: 'y', parts: [], topic: 'Ngữ pháp', paper: 'lined' });
  out = render(TA, s);
  assert.match(out, /notes-topic-filter/);
});

test('gy-ghi-chep-2: Chủ đề và Thẻ có nhãn chữ nhìn thấy; huy hiệu Part có title', () => {
  const TA = load();
  const s = TA.store.defaults();
  const n = TA.notes.add(s, { kind: 'note', date: '2026-10-12', title: 'A', body: 'x', parts: ['p5'], topic: 'Giới từ', paper: 'lined' });
  const form = render(TA, s, { new: 'note' });
  assert.match(form, /<span class="note-props__lbl[^"]*">Chủ đề<\/span>/);
  assert.match(form, /<span class="note-props__lbl[^"]*">Thẻ<\/span>/);
  assert.doesNotMatch(form, /<span class="sr-only">(Chủ đề|Thẻ)<\/span>/);
  assert.match(form, /name="topic"[^>]*placeholder="vd\. Giới từ"/);
  assert.match(form, /name="tags"[^>]*placeholder="vd\. lỗi hay gặp, từ mới"/);
  assert.match(form, /Chọn Part/);
  const list = render(TA, s);
  assert.match(list, /<span class="note-part-badge" title="[^"]*Part 5[^"]*">/);
  void n;
});
