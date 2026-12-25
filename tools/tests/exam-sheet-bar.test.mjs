/**
 * Phòng thi, kiểu phiếu trả lời: thanh công cụ luôn đúng câu hiện tại (js/features/exam.js: patchCurrent vẽ lại thanh từ barView).
 * Trên phiếu, con trỏ đổi mà không vẽ lại cả trang (phím A–D tô đáp án rồi tự sang câu sau, bấm số câu trên phiếu, băng chuyển câu),
 * nên trước đây thanh công cụ giữ nguyên: nút Back chỉ hiện (hoặc mất) sau một lần vẽ lại trang. Kiểm trong vm: thanh vẽ lại sau mỗi
 * lần con trỏ đổi, không vẽ lại cả trang, và giống hệt phần đầu của một lần vẽ đầy đủ ở cùng trạng thái. Back, Next, Review nằm ở thanh dưới
 * (.exam-foot, như màn thi thật): cũng vẽ lại tại chỗ cùng lúc.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

/** Nạp mã của ứng dụng vào vm; `keys` gom các trình nghe phím của trang (document.addEventListener). Đồng hồ Reading không chạy thật. */
function load(keys) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener: (ev, fn) => { if (ev === 'keydown') keys.push(fn); }, removeEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/exam.js']) {
    let src = read(f);
    if (f === 'js/features/exam.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  window.TA.__doc = ctx.document;
  return window.TA;
}

const partOf = (T, no) => T.toeic.partOfNo(no);
/** Đề phiếu trả lời (có đề in, câu chỉ có số lựa chọn); không có tệp nghe nên không có trình phát. */
const sheetExam = (T, nos, { id = 'phieu', scope = 'R' } = {}) => ({
  id, title: 'Đề phiếu', kind: 'mock', scope,
  questions: nos.map((no) => ({ id: `q${no}`, no, part: partOf(T, no), choices: partOf(T, no) === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu' })),
  exam: { layout: 'cbt', paper: 'tai-lieu/de/de.pdf' },
});

/**
 * Trang thi trong vm với một "thanh công cụ" giả: ghi lại mọi lần trang gán outerHTML cho .exam-bar (cách sửa DOM tại chỗ) và các lần vẽ
 * lại cả trang. press: phím trên bàn phím (trình nghe phím của lần mount mới nhất, như trang thật đã gỡ các trình nghe cũ).
 */
function pageFor(nos, mode, opts) {
  const keys = [];
  const T = load(keys);
  const ex = sheetExam(T, nos, opts);
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const handlers = {};
  const bar = { html: null, sets: 0, set outerHTML(v) { this.html = String(v); this.sets += 1; }, get outerHTML() { return this.html; } };
  const foot = { html: null, sets: 0, set outerHTML(v) { this.html = String(v); this.sets += 1; }, get outerHTML() { return this.html; } };
  const root = { querySelector: (sel) => (sel === '.exam-bar' ? bar : sel === '.exam-foot' ? foot : null), querySelectorAll: () => [] };
  const ctx = {
    state: s, params: { id: ex.id }, query: {}, rerenders: 0,
    on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {},
    rerender: () => { ctx.rerenders += 1; page.render(ctx); page.mount(root, ctx); },
  };
  ex.examRun = T.exam.begin(ex, { mode, now: Date.now() });
  T.__exam.attach(ex.id);
  page.mount(root, ctx);
  const E = T.exam;
  const idxOf = (no) => E.items(ex).find((x) => x.no === no).idx;
  const click = (sel, dataset = {}) => handlers[`click ${sel}`]({}, { dataset, closest: () => null, setAttribute() {} });
  return {
    T, E, ex, ctx, bar, foot, root, doc: T.__doc,
    cmd: (c) => click('[data-cmd]', { cmd: c }),
    goto: (no) => click('[data-goto]', { goto: String(idxOf(no)) }),
    answer: (no, opt) => click('[data-answer]', { answer: `q${no}`, opt: String(opt) }),
    press: (key) => keys[keys.length - 1]({ key, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target: null, preventDefault() {} }),
    where: () => { const r = ex.examRun; return `${r.phase}:${r.phase === 'directions' ? `P${r.part}` : E.items(ex)[r.idx].no}`; },
    /** Thanh công cụ của một lần vẽ đầy đủ ở trạng thái hiện tại. */
    fullFoot: () => { const out = String(page.render({ state: s, params: { id: ex.id }, query: {} })); return out.slice(out.indexOf('<footer class="exam-foot">'), out.indexOf('</footer>') + '</footer>'.length); },
    fullBar: () => { const out = String(page.render({ state: s, params: { id: ex.id }, query: {} })); return out.slice(out.indexOf('<header class="exam-bar">'), out.indexOf('</header>') + '</header>'.length); },
  };
}
/** Bỏ chữ đồng hồ (hai lần vẽ cách nhau vài mili giây có thể khác giây) và số câu đã trả lời (do patchRun sửa tại chỗ, không do thanh vẽ lại). */
const noClock = (h) => String(h).replace(/(data-exam-clock data-mode="(?:down|up)">)[0-9:]+/g, '$1').replace(/(data-answered-(?:count|total)>)\d+/g, '$1');
const hasBack = (h) => /data-cmd="prev"/.test(h);
const position = (h) => (/Question (\d+) of (\d+)/.exec(h) || []).slice(1).join('/');

test('Phiếu trả lời, phần Reading (Thi thật): tô đáp án bằng phím tự sang câu sau thì nút Back hiện ngay, bấm số câu đầu thì Back mất ngay; thanh vẽ lại tại chỗ, không vẽ lại cả trang', () => {
  const P = pageFor([101, 102, 103, 104, 105], 'that');
  assert.equal(P.where(), 'directions:P5');
  P.cmd('next');   // Directions → câu 101: đổi màn nên trang vẽ lại như cũ
  assert.equal(P.where(), 'reading:101');
  const rerenders = P.ctx.rerenders;
  assert.ok(!hasBack(P.fullFoot()), 'câu đầu của phần: chưa có Back');

  // phím B: tô câu 101, con trỏ sang câu 102
  P.press('b');
  assert.equal(P.where(), 'reading:102');
  assert.equal(P.ex.examRun.answers.q101.chosen, 1);
  assert.equal(P.ctx.rerenders, rerenders, 'không vẽ lại cả trang');
  assert.equal(P.bar.sets, 1, 'thanh công cụ vẽ lại một lần');
  assert.ok(hasBack(P.foot.html), 'Back (thanh dưới) hiện ngay, không đợi lần vẽ lại sau');
  assert.equal(P.foot.sets, 1, 'thanh dưới vẽ lại một lần');
  assert.equal(P.foot.html, P.fullFoot(), 'thanh dưới giống hệt một lần vẽ đầy đủ');
  assert.equal(position(P.bar.html), '2/5');
  assert.match(P.bar.html, /<span class="exam-bar__part">Part 5<\/span>/);
  assert.equal(noClock(P.bar.html), noClock(P.fullBar()), 'giống hệt thanh của một lần vẽ đầy đủ');

  // phím C, rồi phím D: câu 103, 104; Back vẫn có, số câu đi theo
  P.press('c');
  P.press('d');
  assert.equal(P.where(), 'reading:104');
  assert.deepEqual([P.bar.sets, position(P.bar.html), hasBack(P.foot.html)], [3, '4/5', true]);
  assert.equal(noClock(P.bar.html), noClock(P.fullBar()));

  // bấm số câu đầu trên phiếu: con trỏ về câu 101, Back mất
  P.goto(101);
  assert.equal(P.where(), 'reading:101');
  assert.deepEqual([P.bar.sets, position(P.bar.html), hasBack(P.foot.html)], [4, '1/5', false]);
  assert.equal(noClock(P.bar.html), noClock(P.fullBar()));
  // bấm số câu giữa: Back có lại; nút Back, Next, phím N vẫn chạy và thanh đi theo
  P.goto(103);
  assert.deepEqual([position(P.bar.html), hasBack(P.foot.html)], ['3/5', true]);
  P.cmd('prev');
  assert.deepEqual([P.where(), position(P.bar.html), hasBack(P.foot.html)], ['reading:102', '2/5', true]);
  P.press('p');
  assert.deepEqual([P.where(), position(P.bar.html), hasBack(P.foot.html)], ['reading:101', '1/5', false]);
  P.press('n');
  P.cmd('next');
  assert.deepEqual([P.where(), position(P.bar.html), hasBack(P.foot.html)], ['reading:103', '3/5', true]);
  assert.equal(P.ctx.rerenders, rerenders, 'cả chuỗi thao tác không vẽ lại trang');
  assert.equal(noClock(P.bar.html), noClock(P.fullBar()));
});

test('Phiếu trả lời, phần Reading: bấm ô đáp án hoặc tô câu cuối thì con trỏ đứng yên, thanh không bị vẽ lại; Next ở câu cuối sang Review thì cả trang vẽ lại', () => {
  const P = pageFor([101, 102, 103], 'that');
  P.cmd('next');
  P.goto(103);
  const sets = P.bar.sets;
  const rerenders = P.ctx.rerenders;
  // bấm ô C của câu 101 trên phiếu khi con trỏ ở câu 103: đổi đáp án, con trỏ và thanh giữ nguyên
  P.answer(101, 2);
  assert.deepEqual([P.where(), P.ex.examRun.answers.q101.chosen, P.ctx.rerenders, P.bar.sets], ['reading:103', 2, rerenders, sets]);
  // phím A ở câu cuối: tô câu 103, không còn câu sau nên con trỏ đứng yên
  P.press('a');
  assert.deepEqual([P.where(), P.ex.examRun.answers.q103.chosen, P.ctx.rerenders, P.bar.sets], ['reading:103', 0, rerenders, sets]);
  assert.equal(noClock(P.bar.html), noClock(P.fullBar()), 'thanh vẫn đúng');
  // Next ở câu cuối: sang màn Review, đổi màn nên cả trang vẽ lại như cũ
  P.cmd('next');
  assert.deepEqual([P.ex.examRun.phase, P.ctx.rerenders], ['review', rerenders + 1]);
});

test('Phiếu trả lời, phần Listening (Luyện): Back hiện khi con trỏ rời câu đầu và mất khi về câu đầu; Thi thật không bao giờ có Back ở phần nghe nhưng số câu vẫn theo con trỏ', () => {
  const L = pageFor([1, 2, 3, 7, 8], 'luyen', { id: 'nghe', scope: 'L' });
  assert.equal(L.where(), 'directions:P1');
  L.press('a');                                // tô câu 1 từ màn Directions của phiếu: sang câu 2, đổi màn nên vẽ lại trang
  assert.equal(L.where(), 'listening:2');
  const rerenders = L.ctx.rerenders;
  L.press('b');                                // câu 2 → câu 3: cùng màn của cùng phần, vẽ lại tại chỗ
  assert.equal(L.where(), 'listening:3');
  assert.deepEqual([L.ctx.rerenders, L.bar.sets, hasBack(L.foot.html), position(L.bar.html)], [rerenders, 1, true, '3/5']);
  assert.equal(noClock(L.bar.html), noClock(L.fullBar()));
  L.goto(1);
  assert.deepEqual([L.where(), L.bar.sets, hasBack(L.foot.html), position(L.bar.html)], ['listening:1', 2, false, '1/5']);
  assert.equal(noClock(L.bar.html), noClock(L.fullBar()));
  L.goto(7);                                   // sang Part 2: Part trên thanh đổi theo
  assert.match(L.bar.html, /<span class="exam-bar__part">Part 2<\/span>/);
  assert.deepEqual([hasBack(L.foot.html), position(L.bar.html)], [true, '4/5']);

  const Z = pageFor([1, 2, 3, 7, 8], 'that', { id: 'nghe-that', scope: 'L' });
  Z.press('a');
  const z = Z.ctx.rerenders;
  Z.press('b');
  Z.goto(7);
  assert.equal(Z.where(), 'listening:7');
  assert.equal(Z.ctx.rerenders, z);
  assert.deepEqual([hasBack(Z.foot.html), position(Z.bar.html)], [false, '4/5'], 'Thi thật: luật không cho lùi trong phần nghe');
  assert.equal(noClock(Z.bar.html), noClock(Z.fullBar()));
});

test('Đề có thanh âm lượng: Part, "Question k of n" và số câu đã trả lời ở thanh trên đổi tại chỗ, thanh trên không bị thay cả khối', () => {
  const P = pageFor([101, 102, 131, 132], 'that');
  P.cmd('next');
  const part = (html, cls) => { const m = new RegExp(`class="${cls}[^"]*"[^>]*>([\\s\\S]*?)(?=<div class="exam-bar__|</header>)`).exec(html); return m ? { innerHTML: m[1] } : null; };
  const live = { '.exam-bar__lead': { innerHTML: '' }, '.exam-bar__where': { innerHTML: '' } };
  const total = { textContent: '0' };
  P.bar.querySelector = (sel) => (sel.includes('exam-volume') ? {} : live[sel] || null);
  P.root.querySelectorAll = (sel) => (sel === '[data-answered-total]' ? [total] : []);
  P.doc.createElement = () => ({ set innerHTML(v) { this.firstElementChild = { querySelector: (cls) => part(v, cls.slice(1)) }; } });
  P.answer(101, 2);
  assert.equal(total.textContent, '1', 'số câu đã trả lời ở thanh trên');
  P.goto(102);
  assert.equal(P.bar.sets, 0, 'không thay cả thanh trên (thanh âm lượng đang kéo phải còn nguyên)');
  const full = P.fullBar();
  for (const cls of ['exam-bar__lead', 'exam-bar__where']) assert.equal(live[`.${cls}`].innerHTML, part(full, cls).innerHTML, cls);
  assert.equal(position(live['.exam-bar__lead'].innerHTML + live['.exam-bar__where'].innerHTML), '2/4');
});
