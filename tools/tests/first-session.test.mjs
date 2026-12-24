/** Phiên học đầu cho người mới (js/domain/first-session.js, js/features/first-session.js, js/features/quiz.js). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
/** Mọi script core, domain của index.html theo đúng thứ tự, cộng views và ba trang liên quan. */
const FILES = [...html.matchAll(/<script src="(js\/(?:core|domain)\/[^"]+)"/g)].map((m) => m[1]).filter((f) => f !== 'js/core/ui.js') // cần DOM thật
  .concat(['js/features/shared/views.js', 'js/features/first-session.js', 'js/features/quiz.js', 'js/features/dashboard.js']);
function load() {
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }), TA_CONTENT: null };
  const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, append() {}, addEventListener() {} });
  const document = { documentElement: el(), body: el(), head: el(), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el };
  const ctx = vm.createContext({ window, document, navigator: {}, location: { protocol: 'file:', hash: '' }, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, Blob: class {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TA = window.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  const page = (id, params = {}) => String(TA.registry.pages().find((p) => p.id === id).render({ state: st, params, query: {} }));
  return { TA, st, F: TA.firstSession, page };
}
const answer = (ex, wrong = []) => {
  const answers = Object.fromEntries(ex.questions.map((q) => [q.id, { chosen: 0, confident: false, correct: !wrong.includes(q.id) }]));
  Object.assign(ex, { status: 'done', correct: 8 - wrong.length, total: 8, attempts: [{ at: new Date().toISOString(), answers, correct: 8 - wrong.length, total: 8, retry: false }] });
};

test('từng bước suy từ dữ liệu: chưa → đang làm → học từ → xong; bấm lại không tạo bài hay từ trùng', () => {
  const { st, F } = load();
  assert.equal(F.stage(st), 'chua');
  const ex = F.start(st);
  assert.equal(F.start(st), ex);
  assert.equal(st.exercises.length, 1);
  assert.equal(ex.questions.length, 8);
  assert.equal(F.stage(st), 'lam');
  answer(ex, ['q1', 'q5']);
  assert.equal(F.stage(st), 'tu');
  assert.equal(JSON.stringify(F.wrongTypes(ex).map((x) => x.n)), '[1,1]');
  assert.equal(F.addWords(st), 5);
  assert.equal(F.addWords(st), 0);
  assert.equal(st.vocab.length, 5);
  assert.equal(F.stage(st), 'xong');
  assert.equal(st.settings.onboarded, true);
});

test('từ người học đã có: giữ nguyên thẻ và lịch ôn', () => {
  const { TA, st, F } = load();
  const mine = TA.vocab.add(st, { word: 'receipt', pos: 'n', meaning: 'nghĩa của tôi' });
  answer(F.start(st));
  assert.equal(F.addWords(st), 4);
  assert.equal(st.vocab.filter((v) => v.word === 'receipt').length, 1);
  assert.equal(mine.meaning, 'nghĩa của tôi');
});

test('không vào điểm thi thử; từ học không phải lựa chọn của câu nào; ví dụ là đúng câu trong bài', () => {
  const { TA, st, F } = load();
  answer(F.start(st));
  assert.equal(TA.exercises.mocks(st).length, 0);
  const opts = TA.seed.QUIZ.flatMap((q) => q.options.map((o) => o.toLowerCase()));
  const filled = TA.seed.QUIZ.map((q) => q.prompt.replace('___', q.options['ABCD'.indexOf(q.answer)]));
  for (const w of F.WORDS) {
    assert.ok(!opts.includes(w.word), w.word);
    assert.ok(filled.includes(w.example), w.word);
  }
});

test('phiên âm 5 từ có trong lõi từ điển (giọng Mỹ), không gõ theo trí nhớ', () => {
  const w = {};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'data', 'tu-dien-loi.js'), 'utf8'), { window: w });
  for (const x of load().F.WORDS) assert.ok(w.TA_DICT_CORE.w[x.word].pr.us.includes(x.ipa.slice(1, -1)), x.word);
});

test('màn hình: chào mời bắt đầu, học tiếp khi dở, người đã dùng không thấy; phòng làm bài bỏ màn giới thiệu', () => {
  const { st, F, page } = load();
  assert.match(page('home'), /href="#\/bat-dau"[^]*Bắt đầu \(khoảng 5 phút\)/);
  assert.match(page('first-session'), /data-first-form/);
  const ex = F.start(st);
  st.settings.classDays = [1, 3];
  assert.match(page('home'), /Học tiếp phiên đầu/, 'đã chọn lịch lớp ở bước 1 vẫn được mời học tiếp');
  assert.doesNotMatch(page('quiz', { id: ex.id }), /name="predicted"/);
  answer(ex);
  assert.match(page('first-session'), /data-first-words/);
  assert.match(page('quiz', { id: ex.id }), /name="predicted"/, 'làm lại thì như bài thường');
  F.addWords(st);
  assert.match(page('first-session'), /#\/tai-len\?tim=1/);
  assert.doesNotMatch(page('home'), /class="welcome"/);
});
