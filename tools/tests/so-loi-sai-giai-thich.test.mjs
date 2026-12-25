/**
 * Sổ lỗi sai đọc cùng lời giải với phòng thi và quiz: bản người học sửa ở Xem lại (TA.exam.explainOf) thắng lời gốc,
 * ở danh sách lỗi lẫn hai kiểu ôn xoáy. Một câu chỉ có một lời giải.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/mistakes.js'];

function setup() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) vm.runInContext(read(f), ctx, { filename: f });
  const T = window.TA;
  const s = T.store.defaults();
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const ex = T.exercises.add(s, { title: 'Đề có lỗi', kind: 'homework', scope: '5', status: 'todo' });
  const opts = ['một', 'hai', 'ba', 'bốn'];
  ex.questions = [{ id: 'n1', no: 1, part: '5', prompt: 'Why ___ ?', options: opts, answer: 'A', explain: 'Lời gốc của lớp' }];
  const answers = { n1: { chosen: 2, correct: false } };
  T.exercises.applyMistakes(s, ex, answers);
  return { T, s, ex };
}
const page = (T) => T.registry.pages().find((p) => p.id === 'mistakes');
function fakeCtx(s, query = {}) {
  const handlers = [];
  return { state: s, query, params: {}, rerender() {}, setQuery() {}, on: (ev, sel, fn) => handlers.push({ ev, sel, fn }), guard() {}, cleanup() {}, handlers };
}

test('Sổ lỗi sai: danh sách lỗi hiện bản sửa của người học thay lời gốc (kèm chip Bạn sửa), chưa sửa thì giữ lời gốc', () => {
  const { T, s, ex } = setup();
  const before = text(page(T).render(fakeCtx(s)));
  assert.match(before, /Lời gốc của lớp/);
  assert.doesNotMatch(before, /Bạn sửa/);
  T.exam.setExplain(ex, 'n1', 'Lời của **tôi**', Date.now());
  const out = String(page(T).render(fakeCtx(s)));
  assert.match(text(out), /Lời của tôi/);
  assert.doesNotMatch(text(out), /Lời gốc của lớp/, 'một câu, một lời giải');
  assert.match(out, /data-explain-mine/);
  T.exam.setExplain(ex, 'n1', '', Date.now());
  assert.match(text(page(T).render(fakeCtx(s))), /Lời gốc của lớp/, 'xoá bản sửa thì về lời gốc');
});

test('Sổ lỗi sai: ôn xoáy trắc nghiệm hiện bản sửa của người học sau khi kiểm tra', () => {
  const { T, s, ex } = setup();
  T.exam.setExplain(ex, 'n1', 'Lời của tôi trong ôn xoáy', Date.now());
  const c = fakeCtx(s);
  const root = { querySelectorAll: () => [], querySelector: () => null };
  const remount = () => { c.handlers.length = 0; page(T).render(c); page(T).mount(root, c); };
  const fire = (sel, el = {}) => c.handlers.find((h) => h.sel === sel).fn({ detail: 0 }, el);
  remount();
  fire('[data-drill]', { dataset: { drill: '5' } });
  remount();
  assert.match(String(page(T).render(c)), /data-drill-opt/);
  fire('[data-drill-opt]', { dataset: { drillOpt: '2' } });
  fire('[data-drill-check]');
  const after = page(T).render(c);
  assert.match(text(after), /Lời của tôi trong ôn xoáy/);
  assert.doesNotMatch(text(after), /Lời gốc của lớp/);
});

test('TA.exam.mistakeExplain: lỗi có qid theo bản sửa, lỗi ghi tay (không qid) giữ chữ đã ghi', () => {
  const { T, ex } = setup();
  const m = ex.mistakes[0];
  assert.deepEqual(JSON.parse(JSON.stringify(T.exam.mistakeExplain(ex, m))), { text: 'Lời gốc của lớp', mine: false });
  T.exam.setExplain(ex, 'n1', 'Bản tôi', Date.now());
  assert.deepEqual(JSON.parse(JSON.stringify(T.exam.mistakeExplain(ex, m))), { text: 'Bản tôi', mine: true });
  assert.deepEqual(JSON.parse(JSON.stringify(T.exam.mistakeExplain(ex, { explain: 'Ghi tay' }))), { text: 'Ghi tay', mine: false });
});
