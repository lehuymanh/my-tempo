/**
 * phong-thi: lỗi phòng thi (phong-thi-2, 3, 6, 8, 9, 10): phím chữ ở màn ba câu, liên kết xem lại câu bỏ trống, nhãn thời gian nghe,
 * loại lỗi "Thiếu thời gian", địa chỉ web trong đề là chữ thường, dòng phím tắt theo màn.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadAll, check, compile, PATHS } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o)); // đối tượng từ ngữ cảnh vm → đối tượng thường (deepEqual)
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

/** Nạp core + domain (+ tệp tính năng) vào một ngữ cảnh vm; trả về window.TA. */
function load(extra = [], { inject = null } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (inject && inject[f]) {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}${inject[f]}\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

const TA = load();
const X = TA.exam;
const EXAMPLES = compile(check(loadAll(PATHS.examples)));
/** Dữ liệu trống đã đồng bộ các bài mẫu (đề thi thử 10 câu phiếu trả lời, nghe Part 1–4, đọc Part 6–7…). */
function app(T = TA) {
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES)); // bản sao: đồng bộ gán questions theo tham chiếu, test sửa khoá không lan sang test khác
  return s;
}
const mockOf = (s) => s.exercises.find((e) => e.exam);
const listenOf = (s) => s.exercises.find((e) => e.contentKey && e.contentKey.endsWith(':nghe-part1-3'));
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const sec = (n) => T0 + n * 1000;
const min = (n) => T0 + n * 60000;
const itemOf = (ex, no) => X.items(ex).find((x) => x.no === no);
const qid = (ex, no) => itemOf(ex, no).id;
const idx = (ex, no) => itemOf(ex, no).idx;
const KEY = { q1: 1, q7: 0, q8: 2, q32: 3, q33: 0, q71: 2, q101: 1, q102: 3, q131: 0, q147: 2 }; // khoá giả của đề mẫu (B A C D A C B D A C)

/** Đi hết phần nghe của đề mẫu (Thi thật, băng có mốc), trả lời từng câu theo `pick(qid)`; trả về run ở màn Directions của Reading. */
function playListening(ex, pick, { mode = 'that', at = T0 } = {}) {
  let run = X.begin(ex, { mode, now: at });
  const plan = X.listeningPlan(ex);
  for (const c of plan.cues) {
    run = X.follow(run, ex, c.idx);
    for (const i of X.screenIdxs(X.items(ex), run.idx)) {
      const id = X.items(ex)[i].id;
      if (pick(id) != null) run = X.answer(run, ex, id, pick(id), at + c.start * 1000);
    }
  }
  return X.endListening(run, ex, at + 4000);
}

/** Nạp trang thi; TA.__exam.attach(id) như người học vừa bấm "Vào phòng thi" / "Tiếp tục" trong phiên này. */
function loadPage() {
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    inject: { 'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; }, detach() { ui.attached = false; } };' },
  });
  const s = app(T);
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const ctxOf = (ex, query = {}) => ({ state: s, params: { id: ex.id }, query });
  return { T, s, page, E: T.exam, render: (ex, query) => String(page.render(ctxOf(ex, query))), focus: (ex) => page.focus(ctxOf(ex)) };
}
const count = (out, re) => (out.match(re) || []).length;


test('phong-thi-2: màn ba câu đã đủ đáp án, bấm phím chữ không chọn câu nào: đổi câu vừa trả lời, không đổi câu đầu', () => {
  const s = app();
  const L = listenOf(s);
  let r = X.follow(X.begin(L, { mode: 'luyen', now: T0 }), L, 2);
  for (const [k, t] of [['A', 2], ['B', 3], ['C', 4]]) r = X.apply(r, L, X.keyCommand(r, L, k), sec(t));
  assert.deepEqual([r.answers.q3.chosen, r.answers.q4.chosen, r.answers.q5.chosen], [0, 1, 2]);
  const cmd = X.keyCommand(r, L, 'D');
  assert.equal(cmd.qid, 'q5', 'câu vừa trả lời sau cùng');
  r = X.apply(r, L, cmd, sec(5));
  assert.deepEqual([r.answers.q3.chosen, r.answers.q4.chosen, r.answers.q5.chosen], [0, 1, 3]);
  // Sửa câu giữa bằng chuột rồi bấm phím: đổi câu giữa
  r = X.apply(r, L, X.keyCommand(r, L, 'C', { target: 'q4' }), sec(6));
  assert.equal(X.keyCommand(r, L, 'A').qid, 'q4');
  // Thi thật cũng vậy
  let t = X.follow(X.begin(L, { now: T0 }), L, 2);
  for (const [k, n] of [['A', 2], ['B', 3], ['C', 4]]) t = X.apply(t, L, X.keyCommand(t, L, k), sec(n));
  assert.equal(X.keyCommand(t, L, 'D').qid, 'q5');
});

function mockRead(s, ex, fn) {
  const run = X.startReading(playListening(ex, () => null), ex, T0 + 5000);
  ex.examRun = run;
  return fn ? fn(run) : run;
}

test('phong-thi-8: câu đọc bỏ trống khi hết giờ là "Thiếu thời gian", kể cả khi đề đã gán loại lỗi; nộp sớm giữ loại lỗi của đề', () => {
  const typeOf = (s, ex, no) => (ex.mistakes || []).find((m) => m.qid === qid(ex, no)).errorType;
  // hết giờ tự nộp
  let s = app();
  let ex = mockOf(s);
  itemOf(ex, 101).q.errorType = 'grammar';
  mockRead(s, ex);
  X.finish(s, ex, T0 + 5000 + 80 * 60000, { auto: true });
  assert.equal(typeOf(s, ex, 101), 'time', 'đề đã ghi loại lỗi nhưng hết giờ vẫn là Thiếu thời gian');
  assert.equal(typeOf(s, ex, 102), 'time');
  // nộp thủ công, vẫn trong giờ: giữ loại lỗi của đề, câu không có loại lỗi theo Part
  s = app();
  ex = mockOf(s);
  itemOf(ex, 101).q.errorType = 'grammar';
  mockRead(s, ex);
  X.finish(s, ex, T0 + 5000 + 10 * 60000);
  assert.equal(typeOf(s, ex, 101), 'grammar');
  assert.notEqual(typeOf(s, ex, 102), 'time');
  // nộp tay sau khi quá hạn (Thi thật chưa kịp tự nộp): cũng là hết giờ
  s = app();
  ex = mockOf(s);
  itemOf(ex, 101).q.errorType = 'grammar';
  mockRead(s, ex);
  X.finish(s, ex, T0 + 5000 + 76 * 60000);
  assert.equal(typeOf(s, ex, 101), 'time');
  // câu nghe bỏ trống không bao giờ là Thiếu thời gian
  assert.notEqual(typeOf(s, ex, 1), 'time');
});

test('phong-thi-9: địa chỉ web trong đoạn văn và câu hỏi của phòng thi là chữ thường, không phải liên kết', () => {
  const html = String(X.proseHtml('Visit https://www.example.com/a?x=1&y=2 now. See [lop](https://lop.example.com).'));
  assert.doesNotMatch(html, /<a href="https:\/\/www\.example\.com/);
  assert.match(html, /https:\/\/www\.example\.com\/a\?x=1&amp;y=2 now/);
  assert.match(html, /<a href="https:\/\/lop\.example\.com"/, 'liên kết có chữ riêng của người soạn giữ nguyên');
  const { T, s, E, render } = loadPage();
  const ex = s.exercises.find((e) => e.contentKey && e.contentKey.includes('part6-7'));
  assert.ok(ex, 'bài mẫu Part 6–7');
  const psg = (ex.passages || [])[0];
  ex.exam = { layout: 'cbt' };
  psg.text = `${psg.text}\n\nVisit https://www.example.com/jobs today.`;
  ex.examRun = E.begin(ex, { mode: 'luyen', now: Date.now() });
  T.__exam.attach(ex.id);
  const first = E.items(ex).find((x) => x.q.passage === psg.id);
  ex.examRun = E.jumpIdx(ex.examRun, ex, first.idx);
  const out = render(ex);
  assert.match(out, /https:\/\/www\.example\.com\/jobs today/);
  assert.doesNotMatch(out, /<a href="https:\/\/www\.example\.com/);
});

test('phong-thi-10: dòng phím tắt ở chân trang theo màn: Review chỉ ghi quay lại, Directions chỉ ghi Enter và N', () => {
  const { T, s, E, render } = loadPage();
  const ex = mockOf(s);
  const keys = (out) => (out.match(/<span class="exam-foot__keys"[\s\S]*?<\/span>\s*<\/div>/) || [''])[0];
  ex.examRun = E.startReading(playListening(ex, () => null), ex, Date.now());
  T.__exam.attach(ex.id);
  // Directions của Reading
  ex.examRun = { ...ex.examRun, phase: 'directions' };
  let k = text(keys(render(ex)));
  assert.doesNotMatch(k, /chọn|đánh dấu|Review|câu trước/);
  assert.match(k, /Enter/);
  // câu hỏi
  ex.examRun = { ...ex.examRun, phase: 'reading' };
  k = text(keys(render(ex)));
  assert.match(k, /A – D chọn · N câu sau · P câu trước · M đánh dấu · R Review/);
  // Review
  ex.examRun = E.enterReview(ex.examRun, ex);
  k = text(keys(render(ex)));
  assert.doesNotMatch(k, /chọn|câu sau|câu trước|đánh dấu/);
  assert.match(k, /R hoặc Esc quay lại câu/);
});

test('phong-thi-3: "xem lại" câu bỏ trống của lần thi cũ mở đúng lần thi đó; nhãn thời gian nghe không ghi "theo băng"', () => {
  const { T, s, E, render } = loadPage();
  const ex = mockOf(s);
  mockRead(s, ex);
  E.finish(s, ex, T0 + 20 * 60000);
  mockRead(s, ex);
  E.finish(s, ex, T0 + 40 * 60000);
  assert.equal(E.examAttempts(ex).length, 2);
  const out = render(ex, { view: 'result', at: '0' });
  assert.match(out, /view=review&(?:amp;)?at=0&(?:amp;)?filter=blank/);
  const last = render(ex, { view: 'result' });
  assert.match(last, /view=review&(?:amp;)?at=1&(?:amp;)?filter=blank/);
  assert.doesNotMatch(text(out), /\(theo băng\)/);
});
