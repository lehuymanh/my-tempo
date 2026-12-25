/**
 * Phòng thi, phần xem lại và thẻ đề (nhóm Phòng thi 1): lời giải thích hai chế độ trên thẻ đề (GY-NDR-2), lưới câu và lọc theo Part ở
 * màn Xem lại (C3-04, C3-08), đoạn văn Part 6–7 in một lần cho cả cụm câu (C3-09), tổng kết câu sai của quiz giữ lời giải thích và lời
 * thoại (C3-10), bản sửa lời giải thích của người học ở lớp phủ riêng (C3-13). Đề là bài mẫu của kho hoặc tự đặt.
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
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/practice.js', 'js/features/exam.js', 'js/features/quiz.js'];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob, TextDecoder,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) {
    let src = read(f);
    if (f === 'js/features/quiz.js') { // mở trạng thái lượt làm để dựng màn kết quả
      const tail = src.lastIndexOf('})(window.TA);');
      src = `${src.slice(0, tail)}  TA.__quiz = { set(v) { quiz = v; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}
const EXAMPLES = compile(check(loadAll(PATHS.examples)));
function setup() {
  const T = load();
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  T.viz = { bindTips() {} };
  return { T, s, mock: s.exercises.find((e) => e.exam) };
}
const pageOf = (T, id) => T.registry.pages().find((p) => p.id === id);
const render = (T, s, id, query = {}, params = {}) => String(pageOf(T, id).render({ state: s, query, params }));

test('GY-NDR-2: thẻ đề nói thẳng Thi thật và Luyện khác nhau chỗ nào; hai nút trỏ tới dòng đó; không mâu thuẫn với màn giới thiệu', () => {
  const { T, s, mock } = setup();
  const out = render(T, s, 'practice');
  assert.match(out, /class="small muted exam-card__hint"/);
  const hint = text(out.match(/<p class="small muted exam-card__hint"[^>]*>[\s\S]*?<\/p>/)[0]);
  assert.match(hint, /Thi thật: .*một lần.*tự nộp/);
  assert.match(hint, /Luyện: .*dừng.*đáp án/);
  const id = out.match(/class="small muted exam-card__hint" id="([^"]+)"/)[1];
  assert.equal((out.match(new RegExp(`aria-describedby="${id}"`, 'g')) || []).length, 2, 'cả Thi thật lẫn Luyện theo Part');
  // màn giới thiệu của phòng thi vẫn có lời đầy đủ, cùng ý chính
  const intro = text(render(T, s, 'exam', {}, { id: mock.id }));
  assert.match(intro, /băng nghe phát một lần/);
  assert.match(intro, /hết giờ tự nộp/);
});

const T0 = Date.parse('2026-10-12T12:00:00.000Z');
/**
 * Đề tự đặt trộn Part 5, 6, 7: Part 5 hai câu (101, 102), Part 6 hai câu cùng một đoạn (131, 132), Part 7 hai câu cùng một đoạn (147, 148).
 * Bài làm: 101 đúng, 102 sai, 131 bỏ trống, 132 đúng, 147 sai, 148 đúng; 148 đánh dấu.
 */
function mixedExam(T, s) {
  const ex = T.exercises.add(s, { title: 'Đề trộn Part', kind: 'mock', scope: 'R', status: 'todo' });
  const opts = ['một', 'hai', 'ba', 'bốn'];
  ex.passages = [{ id: 'p6', title: 'Email', text: 'Dear **team**, the meeting moves to Friday.' }, { id: 'p7', title: 'Notice', text: 'The office will be closed on Monday.' }];
  ex.questions = [
    { id: 'a1', no: 101, part: '5', prompt: 'One ___', options: opts, answer: 'A', explain: 'Giải thích một' },
    { id: 'a2', no: 102, part: '5', prompt: 'Two ___', options: opts, answer: 'B' },
    { id: 'b1', no: 131, part: '6', passage: 'p6', prompt: 'Six one', options: opts, answer: 'C' },
    { id: 'b2', no: 132, part: '6', passage: 'p6', prompt: 'Six two', options: opts, answer: 'D' },
    { id: 'c1', no: 147, part: '7', passage: 'p7', prompt: 'Seven one', options: opts, answer: 'A' },
    { id: 'c2', no: 148, part: '7', passage: 'p7', prompt: 'Seven two', options: opts, answer: 'B' },
  ];
  ex.examRun = T.exam.begin(ex, { mode: 'luyen', now: T0 });
  const run = ex.examRun;
  run.answers = { a1: { chosen: 0 }, a2: { chosen: 0 }, b2: { chosen: 3 }, c1: { chosen: 3 }, c2: { chosen: 1 } };
  run.marked = ['c2'];
  T.exam.finish(s, ex, T0 + 600000);
  return ex;
}
const cellNos = (out) => [...out.matchAll(/data-goto-q="([^"]+)"/g)].map((m) => m[1]);
const cardIds = (out) => [...out.matchAll(/<article class="exam-answer" data-qid="([^"]+)"/g)].map((m) => m[1]);

test('C3-04: lưới câu của Xem lại, mỗi ô một trạng thái chữ (đúng, sai, bỏ trống, đánh dấu) và trỏ tới thẻ câu có id q-<id>', () => {
  const { T, s } = setup();
  const ex = mixedExam(T, s);
  const at = T.exam.examAttempts(ex).length - 1;
  const out = render(T, s, 'exam', { view: 'review' }, { id: ex.id });
  assert.deepEqual(cellNos(out), ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'], 'lưới theo đúng thứ tự thẻ câu');
  assert.deepEqual(cardIds(out), cellNos(out));
  for (const id of cellNos(out)) assert.match(out, new RegExp(`id="q-${id}"`), `thẻ ${id} có neo để cuộn tới`);
  const cell = (id) => out.match(new RegExp(`<button[^>]*data-goto-q="${id}"[^>]*>`))[0];
  assert.match(cell('a1'), /xl-cell is-right[^"]*"[^>]*aria-label="Câu 101: đúng"/);
  assert.match(cell('a2'), /xl-cell is-wrong[^"]*"[^>]*aria-label="Câu 102: sai"/);
  assert.match(cell('b1'), /xl-cell is-blank[^"]*"[^>]*aria-label="Câu 131: bỏ trống"/);
  assert.match(cell('c2'), /is-marked[^"]*"[^>]*aria-label="Câu 148: đúng, đã đánh dấu"/);
  assert.match(text(out), /Đúng\s+Sai\s+Bỏ trống\s+Đánh dấu/, 'chú thích bằng chữ, không chỉ bằng màu');
  assert.ok(at >= 0);
});

test('C3-04: hàm dựng trạng thái lưới (domain) cho đề chưa có đáp án và câu chưa chấm', () => {
  const { T } = setup();
  const X = T.exam;
  const its = [{ id: 'x', no: 1, part: '5', q: {} }, { id: 'y', no: 2, part: '5', q: {} }, { id: 'z', no: 3, part: '5', q: {} }];
  const ans = { x: { chosen: 1, correct: null }, y: { chosen: -1, correct: false } };
  assert.deepEqual(clone(X.reviewCells(its, ans, new Set(['z']))).map((c) => [c.id, c.state, c.marked]),
    [['x', 'nokey', false], ['y', 'blank', false], ['z', 'blank', true]], 'chưa có đáp án: không tô đúng sai; bỏ trống thì ưu tiên bỏ trống');
});

test('C3-08: lọc theo Part (?part=) kết hợp với lọc Sai, Bỏ trống, Đánh dấu; chỉ hiện nút của Part có câu; số trên nút tính trong Part đã chọn', () => {
  const { T, s } = setup();
  const ex = mixedExam(T, s);
  const X = T.exam;
  const attempt = X.examAttempts(ex)[0];
  const its = X.items(ex, attempt.exam.parts || null);
  const ans = attempt.answers, marked = new Set(attempt.exam.marked || []);
  assert.deepEqual(clone(X.reviewParts(its)), ['5', '6', '7']);
  const ids = (o) => clone(X.reviewList(its, ans, marked, o).map((x) => x.id));
  assert.deepEqual(ids({ filter: 'all', part: '' }), ['a1', 'a2', 'b1', 'b2', 'c1', 'c2']);
  assert.deepEqual(ids({ filter: 'all', part: '6' }), ['b1', 'b2']);
  assert.deepEqual(ids({ filter: 'wrong', part: '' }), ['a2', 'c1']);
  assert.deepEqual(ids({ filter: 'wrong', part: '7' }), ['c1']);
  assert.deepEqual(ids({ filter: 'blank', part: '5' }), [], 'Part 5 không có câu bỏ trống');
  assert.deepEqual(ids({ filter: 'marked', part: '7' }), ['c2']);
  assert.deepEqual(ids({ filter: 'all', part: '9' }), ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'], 'Part lạ: bỏ qua, về mọi Part');
  // màn hình
  let out = render(T, s, 'exam', { view: 'review', part: '7' }, { id: ex.id });
  assert.deepEqual(cardIds(out), ['c1', 'c2']);
  assert.deepEqual(cellNos(out), ['c1', 'c2'], 'lưới theo danh sách đang hiện');
  assert.match(out, /data-review-part="7" aria-pressed="true"/);
  assert.match(out, /data-review-part="5" aria-pressed="false"/);
  assert.doesNotMatch(out, /data-review-part="4"/, 'không có nút cho Part không có câu');
  assert.match(text(out), /Sai \(1\)/, 'số trên nút lọc tính trong Part 7');
  out = render(T, s, 'exam', { view: 'review', part: '7', filter: 'wrong' }, { id: ex.id });
  assert.deepEqual(cardIds(out), ['c1']);
  assert.match(out, /data-filter="wrong" aria-pressed="true"/);
});

test('C3-09: đoạn văn Part 6–7 in một lần ở đầu cụm câu cùng đoạn (mở sẵn); câu sau chỉ ghi "Cùng đoạn văn với câu N"; lọc làm mất đầu cụm thì câu còn lại tự giữ đoạn văn', () => {
  const { T, s } = setup();
  const ex = mixedExam(T, s);
  const out = render(T, s, 'exam', { view: 'review' }, { id: ex.id });
  assert.equal((out.match(/class="exam-answer__more exam-passage" open/g) || []).length, 2, 'Part 6 một khối, Part 7 một khối (không phải bốn)');
  assert.equal((out.match(/the meeting moves to Friday/g) || []).length, 1);
  assert.equal((out.match(/The office will be closed/g) || []).length, 1);
  assert.match(text(out), /Cùng đoạn văn với câu 131/);
  assert.match(text(out), /Cùng đoạn văn với câu 147/);
  // chỉ câu sai: Part 7 còn mỗi 147 (đầu cụm) và Part 6 không còn câu nào; lọc Bỏ trống: 131 là đầu cụm
  const only = render(T, s, 'exam', { view: 'review', filter: 'wrong', part: '7' }, { id: ex.id });
  assert.equal((only.match(/exam-passage/g) || []).length, 1);
  assert.doesNotMatch(text(only), /Cùng đoạn văn/);
  const sw = render(T, s, 'exam', { view: 'review', part: '6' }, { id: ex.id });
  assert.equal((sw.match(/exam-passage/g) || []).length, 1);
});

/** Đề cho C3-10 và C3-13: câu 1 và 2 có giải thích, câu 2 có lời thoại; làm sai cả hai. */
function quizExam(T, s) {
  const ex = T.exercises.add(s, { title: 'Bài nghe có lời giải', kind: 'homework', scope: '3', status: 'todo' });
  const opts = ['một', 'hai', 'ba', 'bốn'];
  ex.questions = [
    { id: 'n1', no: 1, part: '3', prompt: 'Why is the man calling?', options: opts, answer: 'A', explain: 'Giải thích **một**', transcript: 'Man: I am calling about the **invoice**.' },
    { id: 'n2', no: 2, part: '3', prompt: 'What will she do?', options: opts, answer: 'B', explain: 'Giải thích hai' },
    { id: 'n3', no: 3, part: '3', prompt: 'No key yet', options: opts, answer: null, explain: 'Lời giải khi chưa có đáp án', transcript: 'Lời thoại ba' },
  ];
  const answers = { n1: { chosen: 2, correct: false }, n2: { chosen: 0, correct: false } };
  ex.attempts = [{ at: T0, answers, correct: 0, total: 2, seconds: 60 }];
  return { ex, answers };
}

test('C3-10: danh sách "Xem N câu sai" ở lịch sử lần làm giữ giải thích và lời thoại (mở sẵn), chỉ với câu đã có đáp án', () => {
  const { T, s } = setup();
  const { ex } = quizExam(T, s);
  const out = render(T, s, 'quiz', {}, { id: ex.id });
  assert.match(text(out), /Xem 2 câu sai/);
  assert.match(text(out), /Giải thích một/);
  assert.match(text(out), /Giải thích hai/);
  assert.match(out, /<details class="quiz-script" open>[\s\S]*?Lời thoại[\s\S]*?I am calling about the <strong>invoice<\/strong>/);
  assert.equal((out.match(/quiz-script/g) || []).length, 1, 'chỉ câu 1 có lời thoại');
  assert.doesNotMatch(text(out), /Lời giải khi chưa có đáp án/, 'câu chưa có đáp án không hiện lời giải');
});

test('C3-10: đang làm dở bài thi (examRun, nhất là Thi thật) thì lịch sử ở màn giới thiệu quiz không hiện đáp án, lời giải, lời thoại của câu sai', () => {
  const { T, s } = setup();
  const { ex } = quizExam(T, s);
  assert.match(text(render(T, s, 'quiz', {}, { id: ex.id })), /Xem 2 câu sai/, 'chưa thi dở: vẫn xem được');
  ex.examRun = T.exam.begin(ex, { mode: 'that', now: T0 });
  const out = render(T, s, 'quiz', {}, { id: ex.id });
  assert.doesNotMatch(text(out), /Xem \d+ câu sai/);
  assert.doesNotMatch(text(out), /Giải thích một|Giải thích hai|I am calling about/);
  assert.doesNotMatch(out, /quiz-script|mistake__ans/);
  assert.match(text(out), /Nộp bài thi đang làm dở trước khi xem lại các câu sai/);
});

test('C3-10: màn kết quả, mục câu sai, hiện lời thoại mở sẵn cạnh giải thích', () => {
  const { T, s } = setup();
  const { ex, answers } = quizExam(T, s);
  T.__quiz.set({ exId: ex.id, order: ['n1', 'n2'], idx: 1, answers, checked: true, startedAt: T0, predicted: null, retry: false, phase: 'done',
    result: { correct: 0, total: 2, seconds: 60, predicted: null, answers } });
  const out = render(T, s, 'quiz', {}, { id: ex.id });
  assert.match(text(out), /Giải thích một/);
  assert.match(out, /<details class="quiz-script" open>[\s\S]*?I am calling about the <strong>invoice<\/strong>/);
  assert.equal((out.match(/quiz-script/g) || []).length, 1);
  T.__quiz.set(null);
});

test('C3-13: bản sửa giải thích của người học nằm ở lớp phủ ex.explainEdits, không ghi đè q.explain; xoá bản sửa thì về lời gốc', () => {
  const { T, s } = setup();
  const { ex } = quizExam(T, s);
  const X = T.exam;
  const q = ex.questions[0], ids = ex.questions.map((x) => x.id);
  assert.deepEqual(clone(X.explainOf(ex, q)), { text: 'Giải thích **một**', mine: false });
  assert.equal(X.setExplain(ex, 'n1', '  Lời của tôi\r\nhai dòng  ', T0), true);
  assert.equal(q.explain, 'Giải thích **một**', 'nội dung lớp giữ nguyên');
  assert.deepEqual(clone(X.explainOf(ex, q)), { text: 'Lời của tôi\nhai dòng', mine: true, at: new Date(T0).toISOString() });
  assert.deepEqual(clone(ex.explainEdits), { n1: { text: 'Lời của tôi\nhai dòng', at: new Date(T0).toISOString() } });
  assert.deepEqual(ex.questions.map((x) => x.id), ids, 'id câu bất biến');
  // câu chưa có lời giải gốc vẫn viết được
  const bare = T.exercises.add(s, { title: 'Trống', kind: 'homework', scope: '5', status: 'todo' });
  bare.questions = [{ id: 'z1', no: 1, part: '5', prompt: 'x', options: ['a', 'b'], answer: 'A' }];
  assert.deepEqual(clone(X.explainOf(bare, bare.questions[0])), { text: '', mine: false });
  assert.equal(X.setExplain(bare, 'z1', 'Tự viết', T0), true);
  assert.equal(X.explainOf(bare, bare.questions[0]).text, 'Tự viết');
  // câu không có trong đề, hay chữ vượt giới hạn
  assert.equal(X.setExplain(ex, 'khong-co', 'x', T0), false);
  assert.equal(ex.explainEdits['khong-co'], undefined);
  X.setExplain(ex, 'n2', 'a'.repeat(5000), T0);
  assert.equal(ex.explainEdits.n2.text.length, X.EXPLAIN_MAX);
  // rỗng = bỏ bản sửa
  assert.equal(X.setExplain(ex, 'n1', '   ', T0), true);
  assert.equal(ex.explainEdits.n1, undefined);
  assert.deepEqual(clone(X.explainOf(ex, q)), { text: 'Giải thích **một**', mine: false });
  X.setExplain(ex, 'n2', '', T0);
  assert.equal(ex.explainEdits, undefined, 'hết bản sửa thì gỡ luôn lớp phủ');
});

test('C3-13: nội dung lớp đổi (đồng bộ) không xoá bản sửa của người học; Xem lại, làm bài, câu sai đều hiện bản sửa kèm nguồn "bạn sửa"', () => {
  const { T, s } = setup();
  const { ex, answers } = quizExam(T, s);
  T.exam.setExplain(ex, 'n1', 'Lời của **tôi**', T0);
  // Xem lại (phòng thi): đề cần có lần thi; dùng đề trộn
  const mx = mixedExam(T, s);
  T.exam.setExplain(mx, 'a1', 'Tôi sửa câu một', T0);
  const rv = render(T, s, 'exam', { view: 'review' }, { id: mx.id });
  assert.match(text(rv), /Tôi sửa câu một/);
  assert.doesNotMatch(rv.replace(/<details[^>]*data-explain-orig>[\s\S]*?<\/details>/g, ''), /Giải thích một/, 'lời gốc chỉ nằm trong mục thu gọn "Lời gốc của lớp"');
  assert.match(rv, /<details[^>]*data-explain-orig>[\s\S]*?Giải thích một/);
  assert.match(rv, /<span class="chip[^"]*" data-explain-mine>Bạn sửa<\/span>/);
  assert.match(rv, /data-explain-edit="a1"/, 'nút sửa ở câu có đáp án');
  assert.doesNotMatch(rv, /data-explain-edit="a2"[^>]*hidden/);
  // câu sai trong lịch sử và ở màn kết quả
  const hist = render(T, s, 'quiz', {}, { id: ex.id });
  assert.match(text(hist), /Lời của tôi/);
  assert.doesNotMatch(text(hist), /Giải thích một/);
  T.__quiz.set({ exId: ex.id, order: ['n1', 'n2'], idx: 1, answers, checked: true, startedAt: T0, predicted: null, retry: false, phase: 'done',
    result: { correct: 0, total: 2, seconds: 60, predicted: null, answers } });
  const done = render(T, s, 'quiz', {}, { id: ex.id });
  assert.match(text(done), /Lời của tôi/);
  assert.match(done, /data-explain-mine/);
  T.__quiz.set(null);
  // đồng bộ nội dung lớp thật: đổi giải thích gốc của bài Part 5 mẫu, bản sửa của người học vẫn còn
  const p5 = s.exercises.find((e) => e.contentKey === 'e:2026-09-25-vi-du-part5-gioi-tu-lien-tu:p5-gioi-tu-lien-tu');
  assert.ok(p5, 'bài mẫu Part 5 đã đồng bộ');
  const qid = p5.questions[0].id;
  T.exam.setExplain(p5, qid, 'Bản của tôi', T0);
  const cs = clone(EXAMPLES);
  const e = cs.sessions.flatMap((x) => x.exercises).find((x) => x.id === 'p5-gioi-tu-lien-tu');
  e.questions[0].explain = 'Lời gốc mới của lớp';
  e.hash = 'doi-hash';
  cs.hash = 'doi-hash-cs';
  const rep = T.content.sync(s, cs);
  assert.ok(rep.exercisesUpdated >= 1, 'đồng bộ đã đổi bài');
  assert.equal(p5.questions[0].explain, 'Lời gốc mới của lớp');
  assert.equal(T.exam.explainOf(p5, p5.questions[0]).text, 'Bản của tôi', 'bản sửa vẫn thắng');
});
