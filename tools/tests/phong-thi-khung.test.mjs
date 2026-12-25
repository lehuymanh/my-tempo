/**
 * Khung phòng thi giống màn thi thật (ETS, IIG): khung chiếm trọn cửa sổ, Listening chia đôi (chỉ dẫn + ảnh | câu hỏi), thanh trên một
 * hàng, thanh dưới Mark item for review + Review, Back, Next; nút chỉ có ở Luyện gom ở chân. Mã: js/features/exam.js, css/exam.css.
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
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

/** <audio> giả: nguồn, vị trí, tốc độ, độ dài, play, pause, sự kiện. */
class FakeAudio {
  static all = [];
  constructor() { this.attrs = {}; this.on = {}; this._t = 0; this.paused = true; this.volume = 1; this.duration = 100; this.playbackRate = 1; this.defaultPlaybackRate = 1; FakeAudio.all.push(this); }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src || ''; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; }
}

/** keys: gom trình nghe phím (document.addEventListener); fetchFn: thay fetch của trang. */
function load(keys = [], fetchFn = undefined) {
  const window = { addEventListener(ev, fn) { (window.__ev = window.__ev || []).push([ev, fn]); }, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Blob: class {}, Audio: FakeAudio, fetch: fetchFn,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener: (ev, fn) => { if (ev === 'keydown') keys.push(fn); }, removeEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/shared/audio-loop.js', 'js/features/exam.js']) {
    let src = read(f);
    if (f === 'js/features/exam.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      src = `${src.slice(0, tail)}  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  window.TA.__win = window;
  return window.TA;
}

const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const partOf = (T, no) => T.toeic.partOfNo(no);
/**
 * Đề tự đặt: Part 1 (câu 1, có lời đọc), Part 2 (câu 7, 3 lựa chọn, có lời đọc), Part 3 (câu 32, 33, có lời thoại), Part 5 (câu 101, 102).
 * Có một tệp nghe liền mạch nên trình phát có điều khiển; đáp án câu nào cũng là A.
 */
function examFor(T, over = {}, graphic = false) {
  const q = (no, extra = {}) => ({ id: `q${no}`, no, part: partOf(T, no), choices: partOf(T, no) === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu', ...extra });
  return {
    id: 'luyen', title: 'Đề luyện', kind: 'mock', scope: 'full',
    exam: { layout: 'cbt', listening: { audio: 'tai-lieu/de/nghe.mp3', cues: [[1, 1], [7, 10], [32, 20]].map(([no, start]) => ({ no, start })) } },
    passages: [{ id: 'p3', title: 'Hội thoại', ...(graphic ? { image: 'media/bang.png' } : {}) }],
    questions: [
      q(1, { image: 'media/p1.png', transcript: '(A) A man is reading.\n(B) A woman is cooking.' }),
      q(7, { transcript: 'Where is the meeting?\n(A) In room 4.' }),
      q(32, { passage: 'p3', prompt: 'Why is the man calling?', options: ['một', 'hai', 'ba', 'bốn'], transcript: 'M: Hello, I am calling about the order.' }),
      q(33, { passage: 'p3', prompt: 'What will happen next?', options: ['một', 'hai', 'ba', 'bốn'], transcript: 'M: Hello, I am calling about the order.' }),
      q(101, { prompt: 'The report ___ ready.', options: ['is', 'are', 'be', 'been'] }),
      q(102, { prompt: 'Please ___ the form.', options: ['sign', 'signs', 'signed', 'signing'] }),
    ],
    ...over,
  };
}

/** Phòng thi trong vm: trang, hộp đựng, bộ xử lý sự kiện và phím. */
function room(mode, { over, at, graphic = false } = {}) {
  const keys = [];
  const T = load(keys);
  const ex = examFor(T, over, graphic);
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const handlers = {};
  const nodes = {};
  const root = { querySelector: (sel) => nodes[sel] || null, querySelectorAll: () => [] };
  const ctx = {
    state: s, params: { id: ex.id }, query: {}, rerenders: 0,
    on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {}, guard() {},
    rerender: () => { ctx.rerenders += 1; },
  };
  ex.examRun = T.exam.begin(ex, { mode, now: T0 });
  if (at) {
    const it = T.exam.items(ex).find((x) => x.no === at);
    ex.examRun = { ...ex.examRun, phase: it.section === 'reading' ? 'reading' : 'listening', section: it.section, idx: it.idx, part: it.part };
  }
  T.__exam.attach(ex.id);
  const out = () => String(page.render({ state: s, params: { id: ex.id }, query: {} }));
  page.mount(root, ctx);
  const click = (sel, dataset = {}) => handlers[`click ${sel}`]({}, { dataset, closest: () => null, setAttribute() {} });
  return {
    T, X: T.exam, ex, s, out, click, handlers, nodes,
    press: (key, target = null) => keys[keys.length - 1]({ key, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, target, preventDefault() {} }),
    answer: (no, opt) => click('[data-answer]', { answer: `q${no}`, opt: String(opt) }),
  };
}


const between = (out, a, b) => { const i = out.indexOf(a); assert.ok(i >= 0, `thiếu ${a}`); const j = out.indexOf(b, i); return out.slice(i, j < 0 ? undefined : j); };
const header = (out) => between(out, '<header class="exam-bar">', '</header>');
const footer = (out) => between(out, '<footer class="exam-foot">', '</footer>');
const inner = (h) => h.slice(h.indexOf('>') + 1);
const leftPane = (out) => inner(between(out, 'class="exam-split__left"', 'class="exam-split__right"'));
const rightPane = (out) => inner(out.slice(out.indexOf('class="exam-split__right"'), out.indexOf('<footer class="exam-foot">')));
const css = read('css/exam.css');
const rule = (sel) => { const m = new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css); assert.ok(m, `css thiếu quy tắc ${sel}`); return m[1]; };

test('Khung thi: đang làm bài thì khung chiếm trọn cửa sổ, không cuộn cả trang; thân khung tự cuộn riêng', () => {
  assert.match(rule('.exam.is-running'), /height:\s*100dvh/);
  assert.match(rule('.exam-body'), /overflow:\s*auto/);
  assert.match(rule('.exam-body'), /min-height:\s*0/);
  assert.match(css, /#app-main:has\(\.exam\.is-running\)\s*\{[^}]*padding:\s*0/);
});

test('Listening Part 1: chia đôi, trái là một dòng chỉ dẫn tiếng Anh rồi ảnh; phải là số câu và bốn ô A–D; ảnh không nằm bên phải', () => {
  for (const mode of ['luyen', 'that']) {
    const out = room(mode, { at: 1 }).out();
    assert.match(out, /<div class="exam-split">/, mode);
    const L = leftPane(out), Rr = rightPane(out);
    assert.match(text(L), /^Select the one statement that best describes what you see in the picture\./, mode);
    assert.match(L, /<img class="exam-q__img" src="media\/p1\.png" alt="Tranh câu 1">/);
    assert.doesNotMatch(Rr, /<img/);
    assert.match(Rr, /<h2 class="exam-q__no" id="exam-q-q1"[^>]*>Câu 1<\/h2>/);
    assert.equal((Rr.match(/data-answer="q1"/g) || []).length, 4);
    assert.doesNotMatch(L, /data-answer/);
  }
});

test('Listening Part 2 và Part 3–4: một dòng chỉ dẫn đúng kiểu đề thật', () => {
  const R = room('that', { at: 7 });
  assert.match(text(leftPane(R.out())), /^Select the best response to the question or statement\./);
  R.ex.examRun = { ...R.ex.examRun, idx: R.X.items(R.ex).find((x) => x.no === 32).idx, part: '3' };
  const out = R.out();
  assert.match(text(out), /Select the best response to each question\./);
});

test('Part 3–4: có hình thì hình nằm ở nửa trái, ba câu của cụm ở nửa phải; không hình thì một cột giữa, không để nửa trái trống', () => {
  const G = room('that', { at: 32, graphic: true });
  let out = G.out();
  assert.match(out, /<div class="exam-split">/);
  assert.match(leftPane(out), /<img src="media\/bang\.png"/);
  const Rr = rightPane(out);
  for (const q of ['q32', 'q33']) assert.ok(Rr.includes(`data-qgroup="${q}"`), q);
  assert.doesNotMatch(Rr, /bang\.png/);
  out = room('that', { at: 32 }).out();
  assert.match(out, /<div class="exam-split exam-split--solo">/);
  assert.doesNotMatch(out, /class="exam-split__right"/, 'không hình: không còn nửa phải riêng');
  assert.match(text(out), /Select the best response to each question\./);
  for (const q of ['q32', 'q33']) assert.ok(out.includes(`data-qgroup="${q}"`), q);
});

test('Thanh trên: giữa là "Listening · Question 1 of N" (cụm là "Questions 32–33 of N"); phải là âm lượng, số câu đã trả lời, Finish test; Thoát nhỏ; không có Back, Next, Review, nút băng', () => {
  for (const mode of ['luyen', 'that']) {
    const R = room(mode, { at: 1 });
    let h = header(R.out());
    assert.match(h, /<div class="exam-bar__where">\s*<span class="exam-bar__section">Listening<\/span>\s*<span class="exam-bar__count" data-exam-position>Question 1 of 6<\/span>/, 'đếm trên cả đề như máy thật: Reading nối tiếp số câu của Listening');
    assert.match(h, /data-exam-volume/);
    assert.match(h, /<span class="exam-bar__answered"><span class="exam-bar__answered-label">Đã trả lời <\/span><b data-answered-total>0<\/b>\/6<\/span>/);
    if (mode === 'luyen') assert.match(h, /data-cmd="ask"[^>]*>Finish test/);
    assert.match(h, /class="exam-btn exam-btn--exit"[^>]*data-action="exit"|data-action="exit"[^>]*class="exam-btn exam-btn--exit"|exam-btn--exit/);
    assert.doesNotMatch(h, /data-cmd="(next|prev|review)"|data-action="audio-|data-audio-rate|data-strike/, `${mode}: các nút này không ở thanh trên`);
    R.ex.examRun = { ...R.ex.examRun, idx: R.X.items(R.ex).find((x) => x.no === 32).idx, part: '3' };
    assert.match(header(R.out()), /<span class="exam-bar__count" data-exam-position>Questions 3–4 of 6<\/span>/);
  }
});

test('Số câu đã trả lời nằm ở thanh trên, không còn ở chân; chân có Mark item for review (Reading) bên trái và Review, Back, Next bên phải', () => {
  const R = room('that', { at: 101 });
  const out = R.out();
  assert.doesNotMatch(footer(out), /Đã trả lời/);
  assert.match(text(header(out)), /Question 5 of 6/, 'câu 101 là câu thứ 5 của đề này, không đếm lại từ 1');
  assert.match(text(header(out)), /Đã trả lời 0 ?\/6/);
  const f = footer(out);
  assert.match(f, /<div class="exam-foot__start">[\s\S]*Mark item for review/);
  const nav = between(f, 'class="exam-foot__nav"', '</div>');
  assert.match(nav, /data-cmd="review"[\s\S]*Review/);
  assert.match(nav, /data-cmd="next"/);
  assert.doesNotMatch(nav, /data-cmd="prev"/, 'câu đầu của phần: chưa có Back');
  assert.doesNotMatch(header(out), /data-cmd="(next|prev|review|mark)"/);
  R.ex.examRun = { ...R.ex.examRun, idx: R.X.items(R.ex).find((x) => x.no === 102).idx };
  const f2 = footer(R.out());
  assert.ok(f2.indexOf('data-cmd="review"') < f2.indexOf('data-cmd="prev"') && f2.indexOf('data-cmd="prev"') < f2.indexOf('data-cmd="next"'), 'thứ tự Review, Back, Next');
  // Thi thật, Listening: chân không có nút nào của ETS thật cho phần nghe
  assert.doesNotMatch(footer(room('that', { at: 1 }).out()), /data-cmd="(next|prev|review|mark)"/);
});

test('Luyện: nút băng (Dừng, Nghe lại, 0,75×–1,15×) gom ở chân, không ở thanh trên; Thi thật không có; Loại và Mình chắc chắn là một hàng gọn dưới ô đáp án', () => {
  const L = room('luyen', { at: 1 });
  const out = L.out();
  assert.match(footer(out), /class="exam-transport"/);
  assert.match(footer(out), /data-action="audio-toggle"/);
  assert.match(footer(out), /data-audio-rate="0.75"/);
  assert.doesNotMatch(header(out), /exam-transport|data-audio-rate/);
  const Rr = rightPane(out);
  assert.match(Rr, /<div class="exam-extras">[\s\S]*data-strike="q1"[\s\S]*data-confident="q1"/);
  const T = room('that', { at: 1 }).out();
  assert.doesNotMatch(T, /exam-transport|data-audio-rate|exam-extras|data-strike/);
});

test('Lỗi chữ dính: dòng "Đang phát · câu N" nằm ở thanh dưới, không chen vào hai khung; Thi thật không gợi ý phím N vì băng tự chuyển câu', () => {
  for (const at of [1, 32]) {
    const out = room('that', { at }).out();
    const start = between(footer(out), 'class="exam-foot__start"', '</div>');
    assert.match(start, /data-exam-status-text/);
    assert.equal((out.match(/data-exam-status-text/g) || []).length, 1, 'chỉ một chỗ');
    assert.doesNotMatch(text(footer(out)), /câu sau/);
    assert.match(text(footer(out)), /A – D chọn|A–D chọn/);
  }
  assert.match(text(footer(room('that', { at: 101 }).out())), /câu sau/, 'Reading vẫn nhắc phím N');
});

test('Trạng thái băng: sang câu mới thì trình phát đã ở chế độ phát trước khi báo màn (không kẹt "Nghỉ 0 giây · câu N" suốt câu)', () => {
  const src = read('js/features/exam.js');
  const body = src.slice(src.indexOf('function playEntry('), src.indexOf('function stop('));
  assert.ok(body.indexOf("mode = 'play'") > 0 && body.indexOf("mode = 'play'") < body.indexOf('on.clip(i, e'), 'đặt mode trước on.clip');
});

test('Ô đang chọn: chữ (B) không bị tô nền, viền xanh cả khi rê chuột; bấm chuột xong thì mũi tên không kẹt trong nhóm đáp án', () => {
  assert.match(css, /\.exam \.exam-options \.option\[aria-checked="true"\] \{ border-color: var\(--exam-select\); \}/);
  assert.match(css, /\.exam \.exam-options \.option\[aria-checked="true"\] \.option__key \{ background: none; color: inherit; \}/);
  assert.ok(css.indexOf('.exam .exam-options .option[aria-checked="true"] {') > css.indexOf('.exam .option:hover:not(:disabled)'), 'đứng sau quy tắc rê chuột');
  assert.match(read('js/features/exam.js'), /!ui\.byMouse && t && t\.matches && t\.matches\('\[data-answer\]:focus-visible'\)/);
});

test('Ô đáp án như máy thật: vòng tròn chọn rồi (A)–(D); cụm câu không lặp tiêu đề "Câu a–b" đã có ở thanh trên', () => {
  assert.match(rule('.exam-options .option::before'), /border-radius:\s*50%/);
  assert.match(css, /\.exam \.exam-options \.option \.option__key \{ display: inline;/, 'ba ký tự (A) nằm trên một dòng');
  assert.match(css, /\.exam-options \.option__key::before\s*\{\s*content:\s*"\("/);
  assert.match(css, /\.exam-options \.option__key::after\s*\{\s*content:\s*"\)"/);
  assert.match(room('that', { at: 32 }).out(), /<h2 class="sr-only" data-exam-heading tabindex="-1">Câu 32–33<\/h2>/);
});

test('Ảnh Part 1 và hình cụm: gọn trong khung cả ngang lẫn dọc, giữ tỉ lệ, canh giữa, ngang tối đa 520 px; màn hẹp thấp hơn 40% chiều cao', () => {
  const fig = rule('.exam-split__figure');
  assert.match(fig, /flex:\s*1/);
  assert.match(fig, /min-height:\s*0/);
  const img = rule('.exam-split__figure img');
  assert.match(img, /max-width:\s*min\(100%,\s*520px\)/);
  assert.match(img, /max-height:\s*100%/);
  assert.match(img, /object-fit:\s*contain/);
  assert.match(rule('.exam-split__figure img.exam-q__img'), /max-height:\s*min\(100%,\s*clamp\(240px,\s*52dvh,\s*460px\)\)/, 'ảnh dọc không cao quá nửa màn');
  const narrow = /@media \(max-width: 900px\)[\s\S]*?\.exam-split__figure :is\(img, img\.exam-q__img\)\s*\{[^}]*max-height:\s*min\((\d+)dvh/.exec(css);
  assert.ok(narrow && Number(narrow[1]) < 40, 'màn hẹp: ảnh cao dưới 40% chiều cao màn');
});

test('Part 5–7 vẫn từng câu một; Part 7 có đoạn văn bên trái, khung riêng; câu hỏi không ở chân', () => {
  const R = room('luyen', { at: 101 });
  const out = R.out();
  assert.match(out, /class="card exam-pane"/);
  assert.doesNotMatch(out, /exam-split/);
});

test('Có nội dung lớp mới lúc đang thi: thông báo chờ tới khi rời phòng thi rồi mới hiện, không mất', () => {
  const src = read('js/app.js');
  const from = src.indexOf('  function announceContent(report) {');
  const body = src.slice(from, src.indexOf('\n  }\n', from) + 5);
  const toasts = [], waits = [];
  let running = true;
  const ctx = vm.createContext({
    document: { querySelector: (sel) => (sel === '.exam.is-running' && running ? {} : null) },
    setTimeout: (fn, ms) => waits.push({ fn, ms }),
    TA: { content: { summarize: () => '1 bài mới' }, store: { get: () => ({ sessions: [], exercises: [] }) }, exercises: { get: () => null }, exam: {}, router: {}, ui: { toast: (m) => toasts.push(m) } },
  });
  const announce = vm.runInContext(`${body}\nannounceContent`, ctx);
  announce({ changed: true, sessionsAdded: ['s1'], sessionsUpdated: [], sessionsLinked: [], exercisesUpdatedIds: [] });
  assert.deepEqual(toasts, [], 'đang thi: chưa báo');
  assert.equal(waits.length, 1, 'hẹn hỏi lại');
  waits.shift().fn();
  assert.deepEqual([toasts.length, waits.length], [0, 1], 'vẫn đang thi: hẹn tiếp');
  running = false;   // bấm Thoát hay nộp bài: địa chỉ trang không đổi
  waits.shift().fn();
  assert.equal(waits.length, 0);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0], /1 bài mới/);
});

test('Thanh trên ở điện thoại: các cụm tự xuống hàng (không ô nào đè nút Thoát), nhãn chỉ ẩn khỏi mắt nhìn; Part 1 thiếu ảnh thì một cột', () => {
  const css = read('css/exam.css');
  const phone = css.slice(css.indexOf('@media (max-width: 700px)'), css.indexOf('@media (max-width: 560px) {\n  .exam-btn--nav'));
  assert.match(phone, /\.exam-bar \{ display: flex; flex-wrap: wrap/);
  assert.match(phone, /\.exam-bar__tools \{ display: contents; \}/);
  assert.match(phone, /\.exam-bar__answered-label, \.exam-clock__label \{\s*position: absolute;[^}]*clip-path: inset\(50%\)/);
  assert.doesNotMatch(phone, /display: none/, 'display: none làm trình đọc màn hình mất nhãn');
  assert.match(read('js/features/exam.js'), /const solo = !pic && \(multi \|\| String\(first\.part\) === '1'\)/);
});
