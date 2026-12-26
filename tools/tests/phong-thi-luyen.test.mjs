/**
 * Phòng thi, lúc làm bài (nhóm Phòng thi 2): dòng "chỉ nghe" cho Part 1–2 (GY-NDR-3), chọn nhiều Part khi Luyện (C3-02), gạch loại đáp án
 * (C3-07), thanh tốc độ, tiến 5 giây và lời thoại sau khi chọn đáp án khi Luyện nghe (C3-05). Quyết định giữ nguyên ở đây:
 *  - Mọi thứ mới chỉ có ở Luyện; Thi thật không có nút nào mới (bài kiểm khoá danh sách nút ở cuối tệp).
 *  - Gạch loại không bao giờ đổi điểm, không vào kết quả; chọn đúng đáp án đã gạch thì bỏ gạch.
 *  - Lời thoại chỉ có sau khi câu đó đã có đáp án (không lộ đáp án trước khi trả lời).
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
function examFor(T, over = {}) {
  const q = (no, extra = {}) => ({ id: `q${no}`, no, part: partOf(T, no), choices: partOf(T, no) === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu', ...extra });
  return {
    id: 'luyen', title: 'Đề luyện', kind: 'mock', scope: 'full',
    exam: { layout: 'cbt', listening: { audio: 'tai-lieu/de/nghe.mp3', cues: [[1, 1], [7, 10], [32, 20]].map(([no, start]) => ({ no, start })) } },
    passages: [{ id: 'p3', title: 'Hội thoại' }],
    questions: [
      q(1, { transcript: '(A) A man is reading.\n(B) A woman is cooking.' }),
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
function room(mode, { over, at } = {}) {
  const keys = [];
  const T = load(keys);
  const ex = examFor(T, over);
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

// ---------- GY-NDR-3: câu chỉ nghe ----------
test('GY-NDR-3: Part 1 và 2 có một dòng "Chỉ nghe", số chữ cái theo số ô; Part 3–4 không có; ô vẫn chỉ chữ cái; nhóm ô trỏ tới dòng đó', () => {
  for (const mode of ['luyen', 'that']) {
    const R = room(mode, { at: 1 });
    let out = R.out();
    assert.match(text(out), /Chỉ nghe, chọn A, B, C hoặc D\./, `Part 1 (${mode})`);
    assert.match(out, /class="[^"]*exam-q__hint[^"]*"/);
    const id = out.match(/<p class="[^"]*exam-q__hint[^"]*" id="([^"]+)"/)[1];
    assert.match(out, new RegExp(`role="radiogroup" aria-labelledby="exam-q-q1" aria-describedby="${id}"`), 'nhóm ô trỏ tới dòng gợi ý');
    assert.doesNotMatch(out, /exam-option[^>]*>\s*<span class="option__key">A<\/span><span lang="en">/, 'ô vẫn chỉ có chữ cái');
    R.ex.examRun = { ...R.ex.examRun, idx: R.X.items(R.ex).find((x) => x.no === 7).idx, part: '2' };
    out = R.out();
    assert.match(text(out), /Chỉ nghe, chọn A, B hoặc C\./, `Part 2 (${mode}): ba ô`);
    assert.doesNotMatch(text(out), /A, B, C hoặc D/);
    R.ex.examRun = { ...R.ex.examRun, idx: R.X.items(R.ex).find((x) => x.no === 32).idx, part: '3' };
    assert.doesNotMatch(text(R.out()), /Chỉ nghe/, 'Part 3 có chữ trên màn: không cần dòng này');
    R.ex.examRun = { ...R.ex.examRun, section: 'reading', phase: 'reading', idx: R.X.items(R.ex).find((x) => x.no === 101).idx, part: '5' };
    assert.doesNotMatch(text(R.out()), /Chỉ nghe/);
  }
});

// ---------- C3-07: gạch loại đáp án ----------
test('C3-07 (domain): gạch loại chỉ ở Luyện, đúng câu đang làm, không đổi điểm; chọn đáp án đã gạch thì bỏ gạch; không gạch được ô đang chọn', () => {
  const R = room('luyen', { at: 101 });
  const { X, ex } = R;
  const run0 = ex.examRun;
  let run = X.toggleStrike(run0, ex, 'q101', 1);
  assert.deepEqual(clone(run.struck), { q101: [1] });
  run = X.toggleStrike(run, ex, 'q101', 3);
  assert.deepEqual(clone(run.struck.q101), [1, 3], 'xếp tăng dần');
  assert.deepEqual(clone(X.toggleStrike(run, ex, 'q101', 1).struck.q101), [3], 'bấm lại: bỏ gạch');
  assert.equal(X.toggleStrike(X.toggleStrike(run0, ex, 'q101', 1), ex, 'q101', 1).struck, undefined, 'hết ô gạch thì bỏ cả khoá');
  assert.equal(X.toggleStrike(run0, ex, 'q101', 4), run0, 'ngoài số ô');
  assert.equal(X.toggleStrike(run0, ex, 'q102', 0), run0, 'câu không ở màn đang hiện');
  // chọn ô đã gạch: bỏ gạch ô đó
  const picked = X.answer(run, ex, 'q101', 1);
  assert.equal(picked.answers.q101.chosen, 1);
  assert.deepEqual(clone(picked.struck.q101), [3]);
  // ô đang chọn không gạch được
  assert.equal(X.toggleStrike(picked, ex, 'q101', 1), picked);
  // không đổi điểm: cùng đáp án, có gạch hay không
  const done = (r) => { const s2 = R.T.store.defaults(); s2.exercises.push(JSON.parse(JSON.stringify(ex))); const e2 = s2.exercises[0]; e2.examRun = { ...r, answers: { q101: { chosen: 0 } } }; X.finish(s2, e2, T0 + 1000); return JSON.stringify(e2.attempts.map((a) => [a.correct, a.exam.answers])); };
  assert.equal(done(run), done(run0));
  // Thi thật: không gạch được
  const W = room('that', { at: 101 });
  assert.equal(W.X.toggleStrike(W.ex.examRun, W.ex, 'q101', 1), W.ex.examRun);
  assert.equal(W.X.apply(W.ex.examRun, W.ex, { type: 'strike', qid: 'q101', opt: 1 }), W.ex.examRun);
});

test('C3-07 (màn hình): Luyện có hàng nút Loại A–D (aria-pressed), ô đã gạch có data-struck; bấm nút và phím X cập nhật tại chỗ, lưu vào lần thi', () => {
  const R = room('luyen', { at: 101 });
  let out = R.out();
  assert.match(out, /data-strike="q101" data-opt="1"[^>]*aria-pressed="false"/);
  R.click('[data-strike]', { strike: 'q101', opt: '1' });
  assert.deepEqual(clone(R.ex.examRun.struck.q101), [1]);
  out = R.out();
  assert.match(out, /data-strike="q101" data-opt="1"[^>]*aria-pressed="true"/);
  assert.match(out, /data-answer="q101" data-opt="1"[^>]*data-struck/);
  assert.match(text(out), /đã loại/, 'trình đọc màn hình nghe được ô nào đã loại');
  // phím X khi tiêu điểm ở một ô đáp án: gạch ô đó
  const opt2 = { dataset: { answer: 'q101', opt: '2' }, matches: () => false, closest(sel) { return sel === '[data-answer]' ? opt2 : null; } };
  R.press('x', opt2);
  assert.deepEqual(clone(R.ex.examRun.struck.q101), [1, 2]);
  // chọn ô đã gạch: bỏ gạch ô đó, ô được chọn
  R.answer(101, 1);
  assert.deepEqual(clone(R.ex.examRun.struck.q101), [2]);
  assert.equal(R.ex.examRun.answers.q101.chosen, 1);
});

// ---------- C3-02: chọn nhiều Part ----------
test('C3-02 (domain): tổ hợp Part bất kỳ cho Luyện; nhãn, giờ và số câu theo đúng các Part đã chọn; ô chọn đủ 7 Part là cả đề', () => {
  const T = load();
  const X = T.exam;
  const ex = examFor(T);
  assert.deepEqual(clone(X.partsFromPick(['5', '2'])), ['2', '5'], 'sắp tăng dần');
  assert.deepEqual(clone(X.partsFromPick(['5', '5', 'x', '9', '0'])), ['5'], 'bỏ Part lạ và trùng');
  assert.equal(X.partsFromPick(['1', '2', '3', '4', '5', '6', '7']), null, 'đủ bảy Part: cả đề');
  assert.equal(X.partsFromPick([]), null);
  assert.equal(X.scopeLabel(['2', '5']), 'Part 2, 5');
  assert.equal(X.scopeLabel(['5', '6']), 'Part 5–6', 'khớp cụm có sẵn thì dùng tên cụm');
  const t = X.practiceTime(['2', '5'], 0, ex);
  assert.equal(t.standard, Math.max(1, Math.round(10 * (1 / 25) + 23 * (2 / 30))), 'phút chuẩn cộng theo từng Part, nhân số câu đề đang có');
  const run = X.begin(ex, { mode: 'luyen', now: T0, parts: ['5', '2'] });
  assert.deepEqual(clone(run.parts), ['2', '5']);
  assert.deepEqual(clone(X.items(ex, run.parts).map((x) => x.no)), [7, 101, 102]);
  // chọn tay: ưu tiên ô Part, không có ô nào thì theo nút chọn cụm
  assert.deepEqual(clone(X.scopeParts('56', ['2', '7'])), ['2', '7']);
  assert.deepEqual(clone(X.scopeParts('56', [])), ['5', '6']);
  assert.equal(X.scopeParts('all', []), null);
});

test('C3-02 (màn hình): nhóm "Từng Part" là ô đánh dấu (không phải nút chọn một), Part có trong đề; ?scope=5 từ thẻ đề đánh dấu sẵn Part 5; cụm và cả đề vẫn là nút chọn một', () => {
  const R = room('luyen');
  const page = R.T.registry.pages().find((p) => p.id === 'exam');
  R.ex.examRun = null;
  const intro = (query) => String(page.render({ state: R.s, params: { id: R.ex.id }, query }));
  let out = intro({ mode: 'luyen' });
  assert.match(out, /type="checkbox" name="part" value="5"/);
  assert.match(out, /type="checkbox" name="part" value="2"/);
  assert.doesNotMatch(out, /type="checkbox" name="part" value="4"/, 'đề không có Part 4');
  assert.doesNotMatch(out, /type="radio" name="scope" value="5"/, 'không còn nút chọn một cho Part lẻ');
  assert.match(out, /type="radio" name="scope" value="12"/, 'cụm vẫn chọn một');
  assert.match(out, /type="radio" name="scope" value="all" checked/);
  out = intro({ mode: 'luyen', scope: '5' });
  assert.match(out, /name="part" value="5" checked/);
  assert.doesNotMatch(out, /name="scope" value="all" checked/, 'đã chọn Part thì không còn "Cả đề"');
});

// ---------- C3-05: Luyện nghe có tốc độ, tiến 5 giây, lời thoại sau khi chọn ----------
/** Loại nút trên màn: mỗi nút một nhãn "action:exit", "cmd:next", "answer", "strike"… (không lặp). */
const BUTTONS = (html) => [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
const idsOf = (html) => [...new Set(BUTTONS(html).map((b) => {
  const m = b.match(/data-(cmd|action|answer|strike|confident|extra|goto|jump|audio-rate)(?:="([^"]*)")?/);
  if (!m) return 'khác';
  return ['cmd', 'action'].includes(m[1]) ? `${m[1]}:${m[2]}` : m[1];
}))].sort();

test('C3-05 (domain): giới hạn tua: không âm, không vượt quá cuối tệp (chừa một chút), tệp chưa biết độ dài thì chỉ chặn dưới', () => {
  const T = load();
  const X = T.exam;
  assert.equal(X.seekTarget(10, 5, 100), 15);
  assert.equal(X.seekTarget(10, -5, 100), 5);
  assert.equal(X.seekTarget(2, -5, 100), 0);
  assert.equal(X.seekTarget(98, 5, 100), 99.5, 'chừa 0,5 giây để băng không nhảy sang câu sau ngoài ý muốn');
  assert.equal(X.seekTarget(10, 5, NaN), 15);
  assert.equal(X.seekTarget(10, 5, 0), 15, 'độ dài 0 (chưa tải): không chặn trên');
  assert.equal(X.seekTarget(Number.NaN, 5, 100), 5);
});

test('C3-05: Luyện nghe có thanh tốc độ 0,75 / 1 / 1,15, nút Tiến 5 giây cạnh Lùi 5 giây; tốc độ đang chọn bấm được (aria-pressed)', () => {
  const R = room('luyen', { at: 1 });
  const out = R.out();
  assert.match(out, /data-action="audio-fwd"[^>]*>Tiến 5 giây/);
  assert.match(out, /data-action="audio-back"[^>]*>Lùi 5 giây/);
  const rates = [...out.matchAll(/data-audio-rate="([^"]+)"[^>]*aria-pressed="(true|false)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rates, [['0.75', 'false'], ['1', 'true'], ['1.15', 'false']]);
  assert.match(text(out), /0,75×.*1×.*1,15×/);
});

test('C3-05: chọn tốc độ áp lên trình phát và nhớ khi băng đổi tệp; Tiến, Lùi 5 giây nằm trong tệp; Thi thật luôn tốc độ thường', () => {
  const R = room('luyen', { at: 1 });
  const el = FakeAudio.all[FakeAudio.all.length - 1];
  assert.equal(el.playbackRate, 1);
  const btn = (r) => ({ dataset: { audioRate: String(r) }, setAttribute() {}, closest: () => null });
  R.handlers['click [data-audio-rate]']({}, btn(1.15));
  assert.deepEqual([el.playbackRate, el.defaultPlaybackRate], [1.15, 1.15]);
  R.handlers['click [data-audio-rate]']({}, btn(0.75));
  assert.equal(el.playbackRate, 0.75);
  el.currentTime = 10;
  R.click('[data-action="audio-fwd"]');
  assert.equal(el.currentTime, 15);
  R.click('[data-action="audio-back"]');
  assert.equal(el.currentTime, 10);
  el.currentTime = 99.8;
  R.click('[data-action="audio-fwd"]');
  assert.equal(el.currentTime, 99.5, 'không vượt cuối tệp');
  el.currentTime = 2;
  R.click('[data-action="audio-back"]');
  assert.equal(el.currentTime, 0);
  // Thi thật: băng ở tốc độ thường dù lần Luyện trước đã chọn khác
  FakeAudio.all.length = 0;
  room('that', { at: 1 });
  assert.equal(FakeAudio.all[FakeAudio.all.length - 1].playbackRate, 1);
});

test('C3-05: lời thoại chỉ hiện sau khi câu đó có đáp án (Luyện nghe); trước đó không có chữ lời thoại trong trang', () => {
  const R = room('luyen', { at: 32 });
  let out = R.out();
  assert.doesNotMatch(out, /I am calling about the order/, 'chưa chọn: không lộ lời thoại');
  assert.match(out, /data-script-slot="q32"/, 'có chỗ để mở lời thoại khi đã chọn');
  R.ex.examRun = R.X.answer(R.ex.examRun, R.ex, 'q32', 2);
  out = R.out();
  // luyen-chep-8: ba câu dùng chung một đoạn hội thoại, mới trả lời câu đầu thì chưa mở (nhãn câu sau lộ đáp án)
  assert.doesNotMatch(out, /I am calling about the order/, 'mới chọn câu 32: chưa mở lời thoại của cụm');
  assert.match(text(out), /Trả lời đủ \d+|ba câu của cụm này để mở lời thoại/, 'có một dòng báo');
  R.ex.examRun = R.X.answer(R.ex.examRun, R.ex, 'q33', 0);
  out = R.out();
  assert.match(out, /<details class="[^"]*exam-script[^"]*"[^>]*>\s*<summary>[^<]*(?:<[^>]+>)*[^<]*Lời thoại/, 'đã chọn: có khối lời thoại');
  assert.match(out, /I am calling about the order/);
  assert.doesNotMatch(out, /<details class="exam-answer__more exam-script" open/, 'thu gọn sẵn, bấm mới mở');
  // Part 1: lời đọc cũng chỉ sau khi chọn
  const P = room('luyen', { at: 1 });
  assert.doesNotMatch(P.out(), /A man is reading/);
  P.ex.examRun = P.X.answer(P.ex.examRun, P.ex, 'q1', 0);
  assert.match(P.out(), /A man is reading/);
  // đề không có lời thoại thì không có chỗ nào
  const N = room('luyen', { at: 101 });
  assert.doesNotMatch(N.out(), /data-script-slot/, 'Reading: không có lời thoại');
});

test('C3-05: bấm chọn đáp án mở lời thoại tại chỗ (không vẽ lại cả trang)', () => {
  const R = room('luyen', { at: 32 });
  const slot = { dataset: { scriptSlot: 'q32' }, innerHTML: '', hidden: true };
  const root = { querySelector: () => null, querySelectorAll: (sel) => (sel === '[data-script-slot]' ? [slot] : []) };
  const page = R.T.registry.pages().find((p) => p.id === 'exam');
  const ctx = { state: R.s, params: { id: R.ex.id }, query: {}, on: (ev, sel, fn) => { R.handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {}, guard() {}, rerender() { throw new Error('không được vẽ lại cả trang'); } };
  page.mount(root, ctx);
  R.click('[data-answer]', { answer: 'q32', opt: '1' });
  assert.equal(slot.innerHTML, '', 'luyen-chep-8: mới chọn câu đầu của cụm, chưa mở');
  assert.equal(slot.hidden, true);
  R.click('[data-answer]', { answer: 'q33', opt: '0' });
  assert.match(slot.innerHTML, /I am calling about the order/);
  assert.equal(slot.hidden, false);
});

// ---------- Thi thật: không có nút mới ----------
test('Thi thật: không có nút, ô, hay lời thoại mới của Luyện (gạch loại, tốc độ, tiến 5 giây, lời thoại); danh sách nút khoá cứng', () => {
  const NEW = /data-strike|data-audio-rate|audio-fwd|data-script-slot|exam-strike|exam-script/;
  for (const no of [1, 7, 32, 101]) {
    const R = room('that', { at: no });
    const out = R.out();
    assert.doesNotMatch(out, NEW, `câu ${no}`);
    R.ex.examRun = R.X.answer(R.ex.examRun, R.ex, no === 1 ? 'q1' : no === 7 ? 'q7' : no === 32 ? 'q32' : 'q101', 0);
    assert.doesNotMatch(R.out(), NEW, `câu ${no}, đã chọn`);
  }
  // luật cho dừng băng (exam.rules.pauseAudio) cũng không mở các nút Luyện cho Thi thật
  const P = room('that', { at: 1, over: { exam: { ...examFor(load()).exam, rules: { pauseAudio: true } } } });
  const out = P.out();
  assert.match(out, /data-action="audio-toggle"/, 'luật dừng băng của đề vẫn có Dừng');
  assert.doesNotMatch(out, NEW);
  // danh sách nút (loại) của màn nghe và màn đọc Thi thật: khoá cứng
  assert.deepEqual(idsOf(room('that', { at: 1 }).out()), ['action:exit', 'answer']);
  assert.deepEqual(idsOf(room('that', { at: 32 }).out()), ['action:exit', 'answer']);
  assert.deepEqual(idsOf(room('that', { at: 101 }).out()), ['action:exit', 'answer', 'cmd:ask', 'cmd:mark', 'cmd:next', 'cmd:review']);
  });

// ---------- C3-11: dán lời thoại, chữ đề ở màn Xem lại ----------
test('C3-11 (domain): chỗ còn thiếu của đề (lời thoại Part 1–4, chữ Part 3–7) và mã buổi, mã bài từ contentKey', () => {
  const T = load();
  const X = T.exam;
  const ex = examFor(T);
  const g = JSON.parse(JSON.stringify(X.fillGaps(ex)));
  assert.deepEqual(g, { transcript: [], text: [] }, 'đề mẫu đã có lời thoại và chữ');
  const bare = { ...ex, questions: ex.questions.map((q) => (q.no === 7 || q.no === 32 ? { ...q, transcript: undefined } : q.no === 102 ? { ...q, prompt: undefined, options: undefined } : q)) };
  assert.deepEqual(JSON.parse(JSON.stringify(X.fillGaps(bare))), { transcript: [7, 32], text: [102] });
  assert.deepEqual(JSON.parse(JSON.stringify(X.contentRef({ contentKey: 'e:2026-10-12-de-thi-ets-2024-test-1:de-1' }))), { sessionId: '2026-10-12-de-thi-ets-2024-test-1', exerciseId: 'de-1' });
  assert.equal(X.contentRef({ contentKey: 'v:abc' }), null);
  assert.equal(X.contentRef({}), null, 'đề tự đặt trong ứng dụng không có buổi để ghi');
  const rep = X.fillReport({ ok: true, dryRun: false, filled: [101], transcribed: [7], scripted: [32, 33], assigned: [], skipped: [{ no: 9, why: 'đã có lời đọc (transcript; giữ nguyên, thay bằng --overwrite khi người học yêu cầu)' }], unmatched: [500], notes: ['khối thiếu'] });
  const all = rep.join('\n');
  assert.match(all, /Đã điền: chữ câu 101; lời đọc câu 7; lời thoại câu 32, 33/);
  assert.match(all, /Giữ nguyên câu 9/);
  assert.match(all, /▲ .*khối thiếu/);
  assert.match(all, /▲ .*500/, 'số câu không có trong đề');
  assert.match(all, /▲ Nguồn: chữ bạn dán/);
  assert.match(X.fillReport({ ok: true, dryRun: true, filled: [], transcribed: [], scripted: [], assigned: [], skipped: [], unmatched: [], notes: [] }).join('\n'), /Xem trước, chưa ghi gì[\s\S]*Không có câu nào được điền/);
});

test('C3-11 (domain): lời báo của ô dán là tiếng thường, không tên lệnh, đường dẫn tệp, validator, exam.paper, --overwrite', () => {
  const X = load().exam;
  const base = { ok: true, dryRun: true, filled: [101], transcribed: [], scripted: [], assigned: [], unmatched: [] };
  const raw = ['đề không có exam.paper: câu còn trống (chưa có prompt, options) làm validator báo lỗi cho tới khi điền hết hoặc thêm PDF đề',
    'đoạn p6: chữ dài 9000 ký tự, schema cho tối đa 8000', 'Part 6–7: chữ đoạn văn (passages) chưa được điền cho câu 131'];
  const dry = X.fillReport({ ...base, breaksBuild: true, notes: raw, skipped: [{ no: 8, why: 'lời đọc dài 900 ký tự, schema cho tối đa 800' }, { no: 9, why: 'đã có chữ (giữ nguyên; thay bằng --overwrite khi người học yêu cầu)' }] }).join('\n');
  assert.match(dry, /Sẽ KHÔNG ghi: .*chưa có bản in \(PDF\)/);
  assert.doesNotMatch(dry, /exam\.paper|validator|schema|--overwrite|transcript|passage|prompt, options/);
  const built = X.fillReport({ ...base, dryRun: false, built: false, buildError: '▲ lưu ý content/sessions/2026-10-23-de/session.json /exercises/0/questions/94: có đáp án', notes: [], skipped: [] }).join('\n');
  assert.match(built, /chưa dựng lại được/);
  assert.doesNotMatch(built, /content\/sessions|session\.json|\/exercises\//);
});

/** Màn Xem lại của đề có contentKey; server: bật chế độ máy chủ. */
function reviewRoom({ server = true, gaps = true, fetchFn, rootOver } = {}) {
  const T = load([], fetchFn);
  T.remote.enabled = server;
  const ex = examFor(T);
  ex.contentKey = 'e:2026-10-12-de-thu:de-1';
  if (gaps) ex.questions = ex.questions.map((q) => (q.no === 7 ? { ...q, transcript: undefined } : q));
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  ex.examRun = T.exam.begin(ex, { mode: 'luyen', now: T0 });
  ex.examRun.answers = { q101: { chosen: 0 } };
  T.exam.finish(s, ex, T0 + 60000);
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const handlers = {};
  const root = { querySelector: () => null, querySelectorAll: () => [], ...(rootOver || {}) };
  const ctx = { state: s, params: { id: ex.id }, query: { view: 'review' }, on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {}, guard() {}, rerender() {} };
  const out = () => String(page.render(ctx));
  page.mount(root, ctx);
  return { T, ex, out, handlers };
}

test('C3-11: Xem lại có ô dán chữ chỉ khi chạy bằng máy chủ, đề từ nội dung lớp, và còn thiếu lời thoại hay chữ', () => {
  const on = reviewRoom().out();
  assert.match(on, /data-fill-form/);
  assert.match(text(on), /Dán lời thoại hoặc chữ của đề/);
  assert.match(text(on), /thiếu lời thoại cho 1 câu/);
  assert.doesNotMatch(reviewRoom({ server: false }).out(), /data-fill-form/, 'mở bằng file://: không có máy chủ để ghi');
  assert.doesNotMatch(reviewRoom({ gaps: false }).out(), /data-fill-form/, 'đề đủ chữ: không cần');
  const T = load();
  T.remote.enabled = true;
  const ex = examFor(T); // không có contentKey
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  ex.questions = ex.questions.map((q) => (q.no === 7 ? { ...q, transcript: undefined } : q));
  ex.examRun = T.exam.begin(ex, { mode: 'luyen', now: T0 });
  T.exam.finish(s, ex, T0 + 1000);
  const out = String(T.registry.pages().find((p) => p.id === 'exam').render({ state: s, params: { id: ex.id }, query: { view: 'review' } }));
  assert.doesNotMatch(out, /data-fill-form/, 'đề tự đặt trong ứng dụng không có buổi trong content/');
});

test('C3-11: Xem trước, Điền vào đề gửi đúng một yêu cầu POST /api/mock/fill có X-Nhip, chỉ chữ dán; kết quả có dòng ▲ nguồn; lỗi hiện tiếng Việt', async () => {
  const calls = [];
  const fetchFn = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, json: async () => ({ ok: true, dryRun: JSON.parse(init.body).dryRun === true, filled: [], transcribed: [7], scripted: [], assigned: [], skipped: [], unmatched: [], notes: [] }) }; };
  const R = reviewRoom({ fetchFn });
  const out = { innerHTML: '', hidden: true, setAttribute() {} };
  const btns = [];
  const form = {
    querySelector: (sel) => (sel === '[data-fill-text]' ? { value: '7. Where?\n(A) a\n(B) b\n(C) c' } : sel === '[data-fill-out]' ? out : { disabled: false }),
    querySelectorAll: () => btns,
  };
  await R.handlers['click [data-fill-preview]']({}, { closest: () => form });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/api/mock/fill');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['X-Nhip'], '1');
  assert.equal(calls[0].init.credentials, 'same-origin');
  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body, { sessionId: '2026-10-12-de-thu', exerciseId: 'de-1', text: '7. Where?\n(A) a\n(B) b\n(C) c', dryRun: true });
  assert.match(out.innerHTML, /Xem trước, chưa ghi gì/);
  assert.match(out.innerHTML, /▲ Nguồn: chữ bạn dán/);
  await R.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.equal(calls.length, 2);
  assert.equal(JSON.parse(calls[1].init.body).dryRun, undefined, 'điền thật: không gửi dryRun');
  assert.doesNotMatch(out.innerHTML, /Xem trước, chưa ghi gì/);
  assert.match(out.innerHTML, /Đã điền: lời đọc câu 7/);
  // chữ trống: không gửi gì
  form.querySelector = (sel) => (sel === '[data-fill-text]' ? { value: '   ' } : sel === '[data-fill-out]' ? out : { disabled: false });
  await R.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.equal(calls.length, 2);
  assert.match(out.innerHTML, /Hãy dán chữ/);
  // máy chủ báo lỗi
  const R2 = reviewRoom({ fetchFn: async () => ({ ok: false, status: 400, json: async () => ({ ok: false, error: 'không có buổi "x"' }) }) });
  form.querySelector = (sel) => (sel === '[data-fill-text]' ? { value: 'abc' } : sel === '[data-fill-out]' ? out : { disabled: false });
  await R2.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.match(out.innerHTML, /không có buổi &quot;x&quot;|không có buổi "x"/);
  const R3 = reviewRoom({ fetchFn: async () => { throw new Error('net'); } });
  await R3.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.match(out.innerHTML, /Mất kết nối với máy chủ Nhịp/);
});

test('C3-11: điền thật thành công thì xoá chữ trong ô (khỏi hỏi nhầm "chưa điền" khi rời trang); xem trước hay lỗi thì giữ chữ', async () => {
  let reply;
  const R = reviewRoom({ fetchFn: async () => ({ ok: true, status: 200, json: async () => reply }) });
  const out = { innerHTML: '', hidden: true, setAttribute() {} };
  const area = { value: '7. Where?\n(A) a\n(B) b\n(C) c' };
  const form = { querySelector: (sel) => (sel === '[data-fill-text]' ? area : sel === '[data-fill-out]' ? out : { disabled: false }), querySelectorAll: () => [] };
  reply = { ok: true, dryRun: true, filled: [], transcribed: [7], scripted: [], assigned: [], skipped: [], unmatched: [], notes: [] };
  await R.handlers['click [data-fill-preview]']({}, { closest: () => form });
  assert.match(area.value, /Where/, 'xem trước: giữ chữ');
  reply = { ok: true, dryRun: false, filled: [], transcribed: [], scripted: [], assigned: [], skipped: [], unmatched: [], notes: [] };
  await R.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.match(area.value, /Where/, 'không điền được câu nào: giữ chữ để sửa');
  reply = { ok: true, dryRun: false, filled: [], transcribed: [7], scripted: [], assigned: [], skipped: [], unmatched: [], notes: [], built: true };
  await R.handlers['submit [data-fill-form]']({ preventDefault() {} }, form);
  assert.equal(area.value, '', 'đã điền: xoá chữ đã dán');
});

test('C3-13: tải lại hay đóng tab khi còn chữ dán hay giải thích chưa lưu thì trình duyệt hỏi (beforeunload); sạch thì không', () => {
  const area = { value: '' };
  const R = reviewRoom({ rootOver: { querySelector: (sel) => (sel === '.exam-answers' ? {} : null), querySelectorAll: (sel) => (sel === '[data-fill-text]' ? [area] : []) } });
  const hs = R.T.__win.__ev.filter(([ev]) => ev === 'beforeunload');
  assert.equal(hs.length, 1, 'đã gắn đúng một trình nghe beforeunload');
  const fire = () => { const e = { prevented: false, preventDefault() { this.prevented = true; } }; hs[0][1](e); return e.prevented; };
  assert.equal(fire(), false, 'ô trống: không hỏi');
  area.value = 'Questions 71 through 73 refer to ...';
  assert.equal(fire(), true, 'có chữ dán chưa điền: hỏi');
});

test('C3-13: lời báo khi lưu giải thích trống đúng với việc đã xảy ra; Xem lại có mục "Lời gốc của lớp" khi đã có bản sửa', () => {
  const R = reviewRoom();
  const msgs = [];
  R.T.ui = { toast: (m) => msgs.push(m), announce() {} };
  const q = R.ex.questions.find((x) => x.no === 101);
  const q2 = R.ex.questions.find((x) => x.no === 102);
  q.explain = 'Lời gốc **một**';
  const submit = (id, value) => R.handlers['submit [data-explain-form]']({ preventDefault() {} }, { dataset: { explainForm: id }, querySelector: () => ({ value }), closest: () => null });
  submit('q101', '   ');
  assert.equal(msgs.pop(), 'Chưa lưu gì (giải thích trống)', 'chưa có bản sửa thì không có gì để bỏ');
  R.T.exam.setExplain(R.ex, 'q101', 'Của tôi', T0);
  assert.match(text(R.out()), /Lời gốc của lớp/, 'có bản sửa: xem lại được lời gốc');
  assert.match(R.out(), /<details[^>]*data-explain-orig>[\s\S]*Lời gốc <strong>một<\/strong>/);
  submit('q101', '  ');
  assert.equal(msgs.pop(), 'Đã dùng lại lời giải gốc của lớp');
  R.T.exam.setExplain(R.ex, 'q102', 'Tự viết', T0);
  assert.equal(q2.explain, undefined);
  submit('q102', '');
  assert.equal(msgs.pop(), 'Đã xoá giải thích của bạn', 'câu không có lời gốc để quay về');
  submit('q101', 'Bản mới');
  assert.equal(msgs.pop(), 'Đã lưu giải thích của bạn');
  assert.doesNotMatch(text(reviewRoom().out()), /Lời gốc của lớp/, 'không có bản sửa: không cần mục này');
});

// ---------- Kiểu phiếu trả lời (đề có PDF/ảnh đề in): Luyện cũng có gạch loại và lời thoại ----------
test('C3-07, C3-05 (phiếu trả lời): Luyện ở đề có đề in có nút Loại cho câu hiện tại, ô tô đáp án nhận data-struck, lời thoại mở sau khi chọn; Thi thật không có gì', () => {
  const over = { exam: { layout: 'cbt', paper: 'tai-lieu/de/de.pdf', listening: { audio: 'tai-lieu/de/nghe.mp3', cues: [[1, 1], [7, 10], [32, 20]].map(([no, start]) => ({ no, start })) } } };
  const R = room('luyen', { over, at: 32 });
  let out = R.out();
  assert.match(out, /class="exam exam--sheet|exam--sheet/, 'đúng là kiểu phiếu trả lời');
  assert.match(out, /data-strike="q32" data-opt="1"[^>]*aria-pressed="false"/, 'nút Loại cho câu đang làm');
  assert.match(out, /data-script-slot="q32"[^>]*hidden/, 'chỗ lời thoại có sẵn nhưng ẩn, chưa có chữ');
  assert.doesNotMatch(out, /I am calling about the order/, 'chưa chọn: chưa có chữ lời thoại trong trang');
  R.click('[data-strike]', { strike: 'q32', opt: '1' });
  assert.deepEqual(clone(R.ex.examRun.struck.q32), [1]);
  out = R.out();
  assert.match(out, /data-strike="q32" data-opt="1"[^>]*aria-pressed="true"/);
  assert.match(out, /class="exam-bubble"[^>]*data-answer="q32" data-opt="1"[^>]*data-struck|data-answer="q32" data-opt="1"[^>]*data-struck/, 'ô tô đáp án câu 32 bị gạch');
  R.answer(32, 0);
  assert.match(R.out(), /data-script-slot="q32"[^>]*hidden/, 'luyen-chep-8: câu 33 cùng cụm chưa chọn: chưa mở');
  R.answer(33, 0);
  out = R.out();
  assert.match(out, /data-script-slot="q32"(?![^>]*hidden)[^>]*>[\s\S]*?I am calling about the order/, 'chọn xong: lời thoại hiện, thu gọn');
  const W = room('that', { over, at: 32 });
  assert.doesNotMatch(W.out(), /data-strike|data-script-slot|exam-strike/, 'Thi thật y như cũ');
});
