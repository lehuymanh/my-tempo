/**
 * Thi thử trên máy (docs/luu-tru/ke-hoach-v3.md §C1): máy trạng thái TA.exam (js/domain/exam.js) với đồng hồ giả — thứ tự câu,
 * màn, Listening theo băng (một tệp có mốc, nhiều tệp có khoảng nghỉ), Reading có hạn chót tuyệt đối, Review, đánh dấu,
 * nộp bài (sớm, hết giờ), tải lại trang giữa chừng, điểm ước tính bật/tắt, chế độ Luyện, chỉ dùng bàn phím; trang
 * #/exam/:id (js/features/exam.js) vẽ được mọi màn với bài mẫu đề thi thử và bài mẫu nghe Part 1–4; nút "Vào phòng thi",
 * mục "Thi thử" trong Cài đặt, biểu đồ Tiến độ nhận kết quả.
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

// ---------- Câu hỏi, màn, chế độ ----------
test('Thứ tự câu: Listening trước Reading theo số câu; Part theo part, phạm vi bài, số câu; Part 3–4 ba câu một màn; "Question k of n"', () => {
  const s = app();
  const ex = mockOf(s);
  const its = X.items(ex);
  assert.deepEqual(clone(its.map((x) => x.no)), [1, 7, 8, 32, 33, 71, 101, 102, 131, 147]);
  assert.equal(its.map((x) => x.part).join(''), '1223345567');
  assert.equal(its.map((x) => x.section[0]).join(''), 'llllllrrrr');
  assert.deepEqual(clone(X.screenIdxs(its, idx(ex, 33))), [3, 4], 'câu 32, 33 cùng màn (nhóm 32–34)');
  assert.deepEqual(clone(X.screenIdxs(its, idx(ex, 71))), [5]);
  // Bài mẫu nghe: câu 32–34 cùng đoạn hội thoại → một màn
  assert.deepEqual(clone(X.items(listenOf(s)).map((x) => x.screen)), [0, 1, 2, 2, 2]);
  // Nguồn không theo thứ tự, câu đọc trước câu nghe: vẫn nghe trước, theo số câu; nhóm Part 3 theo số câu khi không có đoạn
  const mixed = { id: 'm', kind: 'mock', scope: 'full', questions: [
    { id: 'r', no: 150, choices: 4 }, { id: 'c', no: 35, choices: 4 }, { id: 'a', no: 2, choices: 4 }, { id: 'b', no: 34, choices: 4 },
    { id: 'd', no: 36, choices: 4 }, { id: 'e', no: 38, choices: 4 }, { id: 'f', no: 33, choices: 4 }] };
  const mi = X.items(mixed);
  assert.deepEqual(clone(mi.map((x) => x.id)), ['a', 'f', 'b', 'c', 'd', 'e', 'r']);
  assert.deepEqual(clone(mi.map((x) => x.part)), ['1', '3', '3', '3', '3', '3', '7']);
  assert.deepEqual(clone(mi.map((x) => x.screen)), [0, 1, 1, 2, 2, 3, 4], '32–34 | 35–37 | 38–40');
  // Bài một Part đánh số 1–3: Part theo phạm vi bài, không theo số câu; phạm vi L: câu không có part vẫn là câu nghe
  assert.ok(X.items({ scope: '5', questions: [{ id: 'x', no: 1, options: ['a', 'b', 'c', 'd'] }, { id: 'y', no: 2 }] }).every((x) => x.part === '5' && x.section === 'reading'));
  assert.deepEqual(clone(X.items({ scope: 'L', questions: [{ id: 'x', no: 120, choices: 3 }] }).map((x) => [x.part, x.section])), [[null, 'listening']]);
  // Vị trí trong phần thi
  let run = X.next(X.begin(ex, { now: T0 }), ex);
  assert.deepEqual(clone(X.position(run, ex)), { k: 1, n: 6 });
  run = X.next(X.next(X.startReading(run, ex, T0), ex), ex);
  assert.deepEqual(clone(X.position(run, ex)), { k: 2, n: 4 });
  assert.deepEqual(clone(X.counts(ex)), { total: 10, parts: { 1: 1, 2: 2, 3: 2, 4: 1, 5: 2, 6: 1, 7: 1 }, listening: 6, reading: 4, keyed: 10 });
});

test('Màn thi dùng được cho: đề thi thử, bài có exam, phạm vi L, R, cả đề (có câu hỏi); không cho bài một Part thường', () => {
  const s = app();
  assert.equal(X.applicable(mockOf(s)), true);
  assert.equal(X.applicable(listenOf(s)), true, 'phạm vi L');
  const q = [{ id: 'q1', options: ['a', 'b', 'c', 'd'] }];
  assert.equal(X.applicable({ kind: 'homework', scope: '5', questions: q }), false);
  assert.equal(X.applicable({ kind: 'homework', scope: '7', questions: q, exam: { layout: 'cbt' } }), true);
  for (const scope of ['R', 'full']) assert.equal(X.applicable({ kind: 'class', scope, questions: q }), true, scope);
  assert.equal(X.applicable({ kind: 'mock', scope: 'full', questions: [] }), false, 'đề chỉ ghi điểm tay');
  assert.equal(X.applicable({ kind: 'mock', scope: 'full' }), false);
  assert.equal(X.applicable(null), false);
});

test('Phiếu trả lời: có đề in (ảnh, PDF) hoặc mọi câu trống thì là lưới tô; đường dẫn lạ không thành đề in', () => {
  const s = app();
  const ex = mockOf(s);
  assert.deepEqual(clone(X.paperOf(ex)), { kind: 'image', src: 'content/examples/2026-10-12-vi-du-de-thi-thu/media/de.png' });
  assert.equal(X.isAnswerSheet(ex), true);
  assert.equal(X.isAnswerSheet(listenOf(s)), false, 'đề có chữ, ảnh, âm thanh: hiện trên màn hình');
  const withPaper = (paper) => X.paperOf({ exam: { paper }, questions: [] });
  assert.deepEqual(clone(withPaper('tai-lieu/de-1/test-01.pdf')), { kind: 'pdf', src: 'tai-lieu/de-1/test-01.pdf' });
  for (const bad of ['javascript:alert(1)//.pdf', 'https://x.test/de.pdf', 'tai-lieu/../.env.pdf', '/etc/de.pdf', 'tai-lieu/de.docx', 'C:\\de.pdf', 'tai-lieu/a.pdf?x=1']) {
    assert.equal(withPaper(bad), null, bad);
  }
  // Không có đề in, mọi câu chỉ có số câu và số lựa chọn (đề dựng khung): vẫn là phiếu trả lời (người học cầm sách)
  const skeleton = { kind: 'mock', scope: 'full', exam: { layout: 'cbt' }, questions: [{ id: 'q1', no: 1, part: '1', choices: 4 }, { id: 'q101', no: 101, part: '5', choices: 4 }] };
  assert.equal(X.isAnswerSheet(skeleton), true);
  skeleton.questions[1].prompt = 'The meeting ___ at noon.';
  assert.equal(X.isAnswerSheet(skeleton), false);
});

test('Bắt đầu: có câu nghe → Directions Part 1; chỉ câu đọc → Reading, hạn chót theo timing; không có câu → null; dự đoán được giới hạn', () => {
  const s = app();
  const ex = mockOf(s);
  const run = X.begin(ex, { mode: 'that', now: T0, untimed: true, predictedScore: 653, predicted: 140 });
  assert.deepEqual([run.phase, run.section, run.part, run.idx, run.mode, run.untimed], ['directions', 'listening', '1', 0, 'that', false], 'Thi thật luôn có giờ');
  assert.deepEqual([run.predictedScore, run.predicted, run.startedAt], [655, 100, new Date(T0).toISOString()]);
  assert.deepEqual(clone(run.audioAt), { i: 0, t: 0 });
  assert.equal(run.deadlines.reading, null, 'đồng hồ Reading chưa chạy khi đang nghe');
  const reading = { kind: 'class', scope: 'R', exam: { timing: { reading: 20 } }, questions: [{ id: 'a', no: 101, options: ['a', 'b', 'c', 'd'] }, { id: 'b', no: 147, options: ['a', 'b', 'c', 'd'] }] };
  const r2 = X.begin(reading, { now: T0 });
  assert.deepEqual([r2.phase, r2.section, r2.part, r2.deadlines.reading], ['directions', 'reading', '5', new Date(min(20)).toISOString()]);
  const r3 = X.begin(reading, { mode: 'luyen', now: T0, untimed: true });
  assert.deepEqual([r3.untimed, r3.deadlines.reading], [true, null]);
  assert.equal(X.begin({ kind: 'mock', questions: [] }, { now: T0 }), null);
  assert.equal(X.begin(ex, { mode: 'khac', now: T0 }).mode, 'that');
});

test('Số phút Reading: exam.timing.reading; có khối exam mà không ghi → 75; bài không có exam: theo tỉ lệ số câu (tối thiểu 1 phút)', () => {
  const s = app();
  assert.equal(X.readingMinutes(mockOf(s)), 75);
  const qs = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, no: 101 + i, options: ['a', 'b', 'c', 'd'] }));
  assert.equal(X.readingMinutes({ scope: 'R', exam: { layout: 'cbt' }, questions: qs(4) }), 75);
  assert.equal(X.readingMinutes({ scope: 'R', exam: { timing: { reading: 45 } }, questions: qs(4) }), 45);
  assert.equal(X.readingMinutes({ scope: 'R', questions: qs(30) }), 23);
  assert.equal(X.readingMinutes({ scope: 'R', questions: qs(100) }), 75);
  assert.equal(X.readingMinutes({ scope: 'R', questions: qs(1) }), 1);
  assert.equal(X.readingMinutes({ scope: 'R', exam: { timing: { reading: 900 } }, questions: qs(2) }), 75, 'giá trị sai về mặc định');
});

test('Luyện theo Part: giờ chuẩn cộng từng 5 phút; Thi thật bỏ qua phạm vi', () => {
  const s = app();
  const ex = mockOf(s);
  assert.equal(X.practiceTime(null, 0, ex).minutes, 75);
  assert.equal(X.practiceTime(null, 2, ex).minutes, 85);
  assert.deepEqual([X.practiceTime(['5'], 0).standard, X.practiceTime(['1', '2'], 0).standard, X.practiceTime(['1', '2', '3', '4'], 0).standard], [23, 15, 45]);
  assert.equal(X.practiceTime(['5'], 99).extra, 12, 'thêm tối đa 60 phút');
  const opt = (n) => ({ id: `q${n}`, no: n, choices: 4 });
  const read = { kind: 'mock', exam: {}, questions: Array.from({ length: 30 }, (_, i) => opt(101 + i)) };
  const part = X.begin(read, { mode: 'luyen', now: T0, parts: ['5'], extra: 1 });
  assert.equal(X.items(read, part.parts).length, 30);
  assert.ok(X.items(read, part.parts).every((x) => x.part === '5'));
  assert.equal(part.minutes, 28, '23 phút chuẩn + 5');
  assert.equal(part.deadlines.reading, new Date(min(28)).toISOString());
  read.examRun = part;
  assert.equal(X.items(read).length, 30);
  const listenEx = {
    kind: 'mock', exam: {},
    questions: [...Array.from({ length: 6 }, (_, i) => opt(1 + i)), ...Array.from({ length: 25 }, (_, i) => ({ id: `b${i}`, no: 7 + i, choices: 3 }))],
  };
  const listen = X.begin(listenEx, { mode: 'luyen', now: T0, parts: ['1', '2'] });
  assert.equal(listen.section, 'listening');
  assert.equal(listen.deadlines.listening, new Date(min(15)).toISOString());
  assert.equal(X.tick(listen, min(14)).warn, '1');
  assert.equal(X.tick(listen, min(16)).expired, true);
  assert.equal(X.tick(listen, min(16)).autoSubmit, false, 'Luyện hết giờ không tự nộp phần nghe');
  const real = X.begin(ex, { mode: 'that', now: T0, parts: ['5'], extra: 3 });
  assert.equal(real.parts, null);
  assert.equal(real.part, '1', 'Thi thật vẫn vào Part 1');
});

// ---------- Listening ----------
test('Thi thật, băng một tệp có mốc: màn đi theo băng, không lùi, không Next, không nộp giữa phần nghe; hết băng → Reading', () => {
  const s = app();
  const ex = mockOf(s);
  const plan = X.listeningPlan(ex);
  assert.equal(plan.kind, 'track');
  assert.deepEqual(clone(plan.cues.map((c) => [c.no, c.start, c.idx])), [[1, 0, 0], [7, 0.8, 1], [8, 1.4, 2], [32, 2, 3], [71, 2.9, 5]]);
  // Sai số 0,05 s cho nhịp timeupdate của trình duyệt: 0,76 s đã tính là tới mốc câu 7 (0,8 s)
  assert.deepEqual([X.cueIndexAt(plan, 0), X.cueIndexAt(plan, 0.7), X.cueIndexAt(plan, 0.76), X.cueIndexAt(plan, 1.5), X.cueIndexAt(plan, 99)], [0, 0, 1, 2, 4]);
  // Đề trên màn hình (không phải phiếu trả lời) để kiểm tra luật đi theo băng
  const screen = clone(ex);
  delete screen.exam.paper;
  screen.questions.forEach((q) => { q.prompt = `Question ${q.no}`; });
  let run = X.begin(screen, { now: T0 });
  assert.equal(X.canNext(run, screen), false, 'Thi thật: băng hướng dẫn chạy, không bấm Next');
  run = X.follow(run, screen, X.listeningPlan(screen).cues[1].idx); // băng tới câu 7
  assert.deepEqual([run.phase, X.items(screen)[run.idx].no], ['listening', 7]);
  assert.equal(X.follow(run, screen, 0), run, 'không lùi về câu 1');
  assert.equal(X.prev(run, screen), run);
  assert.equal(X.keyCommand(run, screen, 'P'), null);
  assert.equal(X.keyCommand(run, screen, 'N'), null);
  assert.equal(X.requestFinish(run, screen), run, 'Thi thật không nộp giữa phần nghe');
  assert.equal(X.answer(run, screen, qid(screen, 1), 1, sec(2)), run, 'câu của màn đã qua không trả lời được nữa');
  run = X.answer(run, screen, qid(screen, 7), 0, sec(2));
  assert.deepEqual(clone(run.answers[qid(screen, 7)]), { chosen: 0, at: new Date(sec(2)).toISOString() });
  run = X.follow(run, screen, idx(screen, 32));
  assert.deepEqual(clone(X.screenIdxs(X.items(screen), run.idx)), [3, 4]);
  run = X.endListening(run, screen, sec(4));
  assert.deepEqual([run.phase, run.section, run.part, X.items(screen)[run.idx].no], ['directions', 'reading', '5', 101]);
});

test('Hết băng → Reading: hạn chót tuyệt đối từ lúc vào Reading; gọi lại startReading hay endListening không cộng giờ', () => {
  const s = app();
  const ex = mockOf(s);
  let run = playListening(ex, () => null);
  assert.equal(run.deadlines.reading, new Date(T0 + 4000 + 75 * 60000).toISOString());
  assert.equal(run.readingAt, new Date(T0 + 4000).toISOString());
  assert.equal(X.startReading(run, ex, min(30)), run);
  assert.equal(X.endListening(run, ex, min(30)), run);
  assert.equal(X.tick(run, min(10)).remaining, 65 * 60 + 4);
});

test('Lịch phát nhiều tệp: thứ tự, nghỉ 5 giây (Part 1–2), 8 giây mỗi câu (Part 3–4), băng hướng dẫn, tệp câu hỏi sau đoạn; không có âm thanh → tự bấm Next', () => {
  const s = app();
  const ex = listenOf(s);
  const plan = X.listeningPlan(ex);
  assert.equal(plan.kind, 'clips');
  const base = 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/';
  assert.deepEqual(clone(plan.entries.map((e) => [e.kind, e.part, e.src, e.idxs, e.gapAfter])), [
    ['question', '1', `${base}p1-q1.wav`, [0], 5],
    ['question', '2', `${base}p2-q7.wav`, [1], 5],
    ['passage', '3', `${base}p3-hoi-thoai-1.wav`, [2, 3, 4], 24],
  ]);
  assert.equal(X.audioDriven(plan), true);
  // Băng hướng dẫn của Part (đoạn directions-N có audio) và tệp đọc câu hỏi riêng của Part 3: phát sau đoạn hội thoại
  const ex2 = clone(ex);
  ex2.passages.push({ id: 'directions-1', audio: 'tai-lieu/de/dir-p1.mp3' }, { id: 'directions-3', audio: 'tai-lieu/de/dir-p3.mp3' });
  ex2.questions[3].audio = 'tai-lieu/de/q33.mp3';
  ex2.questions[4].audio = 'tai-lieu/de/q34.mp3';
  ex2.questions[1].audio = null; // câu không có tệp: chỉ nghỉ
  const p2 = X.listeningPlan(ex2);
  assert.deepEqual(clone(p2.entries.map((e) => [e.kind, e.part, e.src, e.gapAfter])), [
    ['directions', '1', 'tai-lieu/de/dir-p1.mp3', 0],
    ['question', '1', `${base}p1-q1.wav`, 5],
    ['question', '2', null, 5],
    ['directions', '3', 'tai-lieu/de/dir-p3.mp3', 0],
    ['passage', '3', `${base}p3-hoi-thoai-1.wav`, 0],
    ['question', '3', 'tai-lieu/de/q33.mp3', 8],
    ['question', '3', 'tai-lieu/de/q34.mp3', 8],
  ]);
  // Băng hướng dẫn đang phát: màn Directions của Part đó; tới câu: màn câu
  let run = X.begin(ex2, { now: T0 });
  run = X.follow(run, ex2, p2.entries[3].idx, { directions: true });
  assert.deepEqual([run.phase, run.part], ['directions', '3']);
  run = X.follow(run, ex2, p2.entries[4].idx);
  assert.deepEqual([run.phase, run.part, run.idx], ['listening', '3', 2]);
  // Luyện: băng hướng dẫn của Part mới bắt đầu → màn đáp án của Part vừa xong trước, rồi mới tới Directions
  ex2.questions[1].answer = 'B';
  let lu = X.follow(X.follow(X.begin(ex2, { mode: 'luyen', now: T0 }), ex2, 0), ex2, 1);
  lu = X.continueAfterCheck(lu, ex2, sec(9)); // đáp án Part 1
  lu = X.follow(lu, ex2, p2.entries[3].idx, { directions: true });
  assert.deepEqual([lu.phase, lu.part, clone(lu.after)], ['partcheck', '2', { to: 'directions', idx: 2, part: '3' }]);
  lu = X.continueAfterCheck(lu, ex2, sec(20));
  assert.deepEqual([lu.phase, lu.part, clone(lu.checked)], ['directions', '3', ['1', '2']]);
  // Không có tệp nào: tự bấm Next
  const silent = clone(ex);
  silent.questions.forEach((q) => { delete q.audio; });
  delete silent.passages;
  assert.equal(X.listeningPlan(silent).kind, 'none');
  let r = X.begin(silent, { now: T0 });
  assert.equal(X.canNext(r, silent), true);
  r = X.next(r, silent);
  assert.deepEqual([r.phase, r.idx], ['listening', 0]);
  r = X.next(r, silent);
  assert.deepEqual([r.phase, r.part, r.idx], ['directions', '2', 1], 'sang Part mới qua màn Directions');
  r = X.next(X.next(r, silent), silent);
  assert.deepEqual([r.phase, r.part], ['directions', '3']);
  r = X.next(X.next(r, silent), silent);
  assert.deepEqual([r.phase, r.section], ['confirm', 'listening'], 'đề chỉ có Listening: hết câu → hỏi nộp bài');
  // Thi thật, băng theo câu: không nộp giữa băng; băng hết → hộp xác nhận; đóng hộp rồi vẫn nộp được (Finish test)
  let t = X.follow(X.begin(ex, { now: T0 }), ex, 1);
  assert.equal(X.requestFinish(t, ex), t);
  t = X.cancelFinish(X.endListening(t, ex, sec(40)));
  assert.deepEqual([t.phase, t.listeningDone], ['listening', true]);
  assert.equal(X.requestFinish(t, ex).phase, 'confirm');
  // Mốc của câu không có trong đề bị bỏ, mốc được xếp theo giây
  const unordered = { scope: 'L', exam: { listening: { audio: 'tai-lieu/de/l.mp3', cues: [{ no: 7, start: 9 }, { no: 1, start: 2 }, { no: 99, start: 5 }] } },
    questions: [{ id: 'a', no: 1, part: '1', choices: 4 }, { id: 'b', no: 7, part: '2', choices: 3 }] };
  assert.deepEqual(clone(X.listeningPlan(unordered).cues), [{ no: 1, start: 2, idx: 0 }, { no: 7, start: 9, idx: 1 }]);
  assert.equal(X.listeningPlan({ scope: 'L', exam: { listening: { audio: 'javascript:alert(1).mp3' } }, questions: [{ id: 'a', no: 1, part: '1', choices: 4 }] }).kind, 'none');
});

test('Nghe lại khi xem lại: đoạn theo mốc của màn chứa câu (một tệp), tệp của câu hoặc đoạn (nhiều tệp); câu đọc → null', () => {
  const s = app();
  const ex = mockOf(s);
  const src = ex.exam.listening.audio;
  assert.deepEqual(clone(X.replaySegment(ex, idx(ex, 7))), { src, start: 0.8, end: 1.4 });
  assert.deepEqual(clone(X.replaySegment(ex, idx(ex, 33))), { src, start: 2, end: 2.9 }, 'câu 33 dùng mốc của màn 32–34');
  assert.deepEqual(clone(X.replaySegment(ex, idx(ex, 71))), { src, start: 2.9, end: null });
  assert.equal(X.replaySegment(ex, idx(ex, 101)), null);
  const L = listenOf(s);
  assert.deepEqual(clone(X.replaySegment(L, 3)), { src: 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p3-hoi-thoai-1.wav', start: 0, end: null });
});

// ---------- Reading ----------
test('Reading: Next qua các Part có màn Directions, Back về câu trước (bỏ qua Directions), không quay lại Listening; câu cuối → Review', () => {
  const s = app();
  const ex = mockOf(s);
  let run = playListening(ex, () => null);
  assert.equal(X.prev(run, ex), run, 'Directions Part 5: không lùi về Listening');
  run = X.next(run, ex);
  assert.deepEqual([run.phase, X.items(ex)[run.idx].no], ['reading', 101]);
  assert.equal(X.prev(run, ex), run, 'câu đọc đầu: không lùi về Listening');
  run = X.next(run, ex);
  assert.equal(X.items(ex)[run.idx].no, 102);
  run = X.next(run, ex);
  assert.deepEqual([run.phase, run.part, X.items(ex)[run.idx].no], ['directions', '6', 131]);
  assert.equal(X.keyCommand(run, ex, 'Enter').type, 'next');
  const back = X.prev(run, ex);
  assert.deepEqual([back.phase, X.items(ex)[back.idx].no], ['reading', 102]);
  run = X.next(run, ex);
  assert.deepEqual([run.phase, X.items(ex)[run.idx].no], ['reading', 131]);
  const b2 = X.prev(run, ex);
  assert.deepEqual([b2.phase, X.items(ex)[b2.idx].no], ['reading', 102], 'lùi bỏ qua màn Directions');
  run = X.next(X.next(run, ex), ex);
  assert.deepEqual([run.phase, X.items(ex)[run.idx].no], ['reading', 147]);
  run = X.next(run, ex);
  assert.deepEqual([run.phase, run.reviewFrom], ['review', 'reading']);
  assert.equal(X.next(run, ex), run, 'Review: Next không đổi gì');
});

test('Review: mở từ câu đang làm, bấm số câu để nhảy tới, Esc quay lại; không nhảy sang câu nghe; luật không có Review → câu cuối hỏi nộp', () => {
  const s = app();
  const ex = mockOf(s);
  let run = X.next(playListening(ex, () => null), ex);
  run = X.next(run, ex); // câu 102
  const rev = X.enterReview(run, ex);
  assert.deepEqual([rev.phase, rev.reviewFrom], ['review', 'reading']);
  assert.equal(X.keyCommand(rev, ex, 'Escape').type, 'leaveReview');
  assert.equal(X.keyCommand(rev, ex, 'r').type, 'leaveReview');
  const back = X.leaveReview(rev);
  assert.deepEqual([back.phase, X.items(ex)[back.idx].no, 'reviewFrom' in back], ['reading', 102, false]);
  const j = X.jump(rev, ex, 147);
  assert.deepEqual([j.phase, X.items(ex)[j.idx].no, j.part], ['reading', 147, '7']);
  assert.equal(X.jump(rev, ex, 7), rev, 'câu nghe');
  assert.equal(X.jump(rev, ex, 999), rev);
  assert.equal(X.enterReview(X.begin(ex, { now: T0 }), ex).phase, 'directions', 'không có Review ở Listening');
  // Đề có rules.readingReview false: không vào Review; Next ở câu cuối mở hộp xác nhận
  const noReview = clone(ex);
  noReview.exam.rules.readingReview = false;
  let r = X.next(playListening(noReview, () => null), noReview);
  assert.equal(X.enterReview(r, noReview), r);
  assert.equal(X.keyCommand(r, noReview, 'R'), null);
  for (let i = 0; i < 5; i++) r = X.next(r, noReview); // 102, Directions 6, 131, Directions 7, 147
  assert.equal(X.items(noReview)[r.idx].no, 147);
  r = X.next(r, noReview);
  assert.deepEqual([r.phase, r.confirmFrom], ['confirm', 'reading']);
});

test('Đánh dấu rồi bỏ (Mark item for review): chỉ ở Reading; đổi đáp án không mất dấu; câu đánh dấu mà sai có trong kết quả', () => {
  const s = app();
  const ex = mockOf(s);
  let run = X.begin(ex, { now: T0 });
  const lis = X.next(run, ex);
  assert.equal(X.toggleMark(lis, ex), lis, 'Listening không có Mark');
  assert.equal(X.keyCommand(lis, ex, 'M'), null);
  run = X.next(playListening(ex, () => null), ex); // câu 101
  run = X.apply(run, ex, X.keyCommand(run, ex, 'm'));
  assert.deepEqual(clone(run.marked), [qid(ex, 101)]);
  run = X.answer(run, ex, qid(ex, 101), 0, min(1));
  run = X.answer(run, ex, qid(ex, 101), 2, min(2));
  assert.deepEqual(clone(run.marked), [qid(ex, 101)]);
  run = X.next(run, ex);
  run = X.toggleMark(run, ex);
  assert.deepEqual(clone(run.marked), [qid(ex, 101), qid(ex, 102)]);
  run = X.toggleMark(run, ex); // bỏ dấu câu 102
  assert.deepEqual(clone(run.marked), [qid(ex, 101)]);
  run = X.toggleMark(run, ex, qid(ex, 147));
  run = X.answer(run, ex, qid(ex, 102), KEY.q102, min(3));
  ex.examRun = run;
  const res = X.finish(s, ex, min(10));
  assert.deepEqual(clone(res.attempt.exam.marked), [qid(ex, 101), qid(ex, 147)]);
  const b = X.breakdown(ex, res.attempt, s.settings);
  assert.deepEqual(clone(b.markedWrong.map((i) => X.items(ex)[i].no)), [101, 147], '101 chọn sai, 147 bỏ trống');
});

test('Trả lời: lựa chọn ngoài số đáp án, câu của màn khác hay phần khác bị bỏ qua; phiếu trả lời tô được mọi câu của phần đang thi; đổi đáp án', () => {
  const s = app();
  const ex = mockOf(s);
  let run = X.begin(ex, { now: T0 });
  // Phiếu trả lời: tô được câu nghe bất kỳ, kể cả khi băng hướng dẫn đang chạy
  run = X.answer(run, ex, qid(ex, 33), 0, sec(1));
  assert.equal(run.answers[qid(ex, 33)].chosen, 0);
  assert.equal(X.answer(run, ex, qid(ex, 7), 3, sec(1)), run, 'Part 2 chỉ có A–C');
  assert.equal(X.answer(run, ex, qid(ex, 101), 0, sec(1)), run, 'câu đọc khi đang ở phần nghe');
  assert.equal(X.answer(run, ex, 'khong-co', 0, sec(1)), run);
  assert.equal(X.answer(run, ex, qid(ex, 1), 1.5, sec(1)), run);
  run = X.answer(run, ex, qid(ex, 33), 2, sec(3));
  assert.deepEqual(clone(run.answers[qid(ex, 33)]), { chosen: 2, at: new Date(sec(3)).toISOString() });
  // Phiếu trả lời: tô bằng phím thì con trỏ sang câu sau của cùng phần
  const cmd = X.keyCommand(run, ex, '2');
  assert.deepEqual(clone(cmd), { type: 'answer', qid: qid(ex, 1), chosen: 1, advance: true });
  run = X.apply(run, ex, cmd, sec(4));
  assert.deepEqual([run.answers[qid(ex, 1)].chosen, X.items(ex)[run.idx].no], [1, 7]);
  // Đề trên màn hình: chỉ câu của màn đang hiện; màn ba câu: phím trả lời câu đầu chưa trả lời, hoặc câu đang có tiêu điểm
  const L = listenOf(s);
  let r = X.follow(X.begin(L, { mode: 'luyen', now: T0 }), L, 2);
  assert.equal(X.answer(r, L, 'q1', 0, sec(1)), r);
  r = X.apply(r, L, X.keyCommand(r, L, 'B'), sec(2));
  r = X.apply(r, L, X.keyCommand(r, L, 'C'), sec(3));
  assert.deepEqual([r.answers.q3.chosen, r.answers.q4.chosen, 'q5' in r.answers], [1, 2, false]);
  r = X.apply(r, L, X.keyCommand(r, L, 'A', { target: 'q3' }), sec(4));
  assert.equal(r.answers.q3.chosen, 0);
  assert.equal(X.keyCommand(r, L, 'A', { target: 'q1' }), null, 'câu của màn khác');
});

// ---------- Đồng hồ, hết giờ, nộp bài ----------
test('Đồng hồ Reading: còn lại, cảnh báo 5 phút và 1 phút, hết giờ → tự nộp ở Thi thật, không tự nộp ở Luyện; không giới hạn → chỉ đếm lên', () => {
  const s = app();
  const ex = mockOf(s);
  const run = playListening(ex, () => null);
  const start = T0 + 4000;
  const t = (m) => clone(X.tick(run, start + m * 60000));
  assert.deepEqual(t(0), { remaining: 4500, elapsed: 0, expired: false, autoSubmit: false, warn: null });
  assert.equal(t(69.9).warn, null);
  assert.deepEqual([t(70).remaining, t(70).warn], [300, '5']);
  assert.deepEqual([t(74).remaining, t(74).warn], [60, '1']);
  assert.deepEqual(t(75), { remaining: 0, elapsed: 4500, expired: true, autoSubmit: true, warn: '1' });
  assert.equal(t(80).remaining, 0);
  const lr = X.startReading(X.begin(ex, { mode: 'luyen', now: T0 }), ex, start); // Luyện có giờ
  assert.deepEqual([lr.phase, lr.section, lr.deadlines.reading], ['directions', 'reading', run.deadlines.reading]);
  assert.deepEqual([X.tick(lr, start + 80 * 60000).expired, X.tick(lr, start + 80 * 60000).autoSubmit], [true, false]);
  const un = X.begin({ kind: 'class', scope: 'R', questions: [{ id: 'a', no: 101, options: ['a', 'b', 'c', 'd'] }] }, { mode: 'luyen', untimed: true, now: T0 });
  assert.deepEqual(clone(X.tick(un, min(90))), { remaining: null, elapsed: 5400, expired: false, autoSubmit: false, warn: null });
  assert.deepEqual(clone(X.tick(X.begin(ex, { now: T0 }), min(1))), { remaining: null, elapsed: null, expired: false, autoSubmit: false, warn: null });
  assert.deepEqual([X.clock(0), X.clock(65), X.clock(4500), X.clock(3725), X.clock(-4), X.clock(7322.9)], ['0:00', '1:05', '75:00', '62:05', '0:00', '122:02']);
});

test('Hết giờ giữa Reading: tự nộp, câu chưa làm tính sai (chosen -1, sổ lỗi "thiếu thời gian"), thời điểm nộp là hạn chót', () => {
  const s = app();
  const ex = mockOf(s);
  let run = playListening(ex, (id) => KEY[id]);
  run = X.next(run, ex);
  run = X.answer(run, ex, qid(ex, 101), KEY.q101, min(10));
  ex.examRun = run;
  const deadline = Date.parse(run.deadlines.reading);
  // Người học rời trang, 2 giờ sau mới mở lại: vẫn ghi nộp lúc hết giờ
  const res = X.finish(s, ex, deadline + 2 * 3600 * 1000, { auto: true });
  const a = res.attempt;
  assert.equal(a.at, new Date(deadline).toISOString());
  assert.deepEqual([a.correct, a.total, a.exam.auto, a.exam.readingSeconds], [7, 10, true, 75 * 60]);
  assert.deepEqual(clone(a.answers[qid(ex, 102)]), { chosen: -1, confident: false, correct: false });
  assert.deepEqual([res.reading.answered, res.reading.blank, res.listening.correct], [1, 3, 6]);
  assert.equal(ex.examRun, undefined);
  assert.equal(ex.minutes, Math.round((deadline - T0) / 60000));
  const blanks = ex.mistakes.filter((m) => m.chosen === '');
  assert.deepEqual(clone(blanks.map((m) => [m.q, m.errorType]).sort()), [
    ['Câu 102: (Part 5, trên đề in)', 'time'], ['Câu 131: (Part 6, trên đề in)', 'time'], ['Câu 147: (Part 7, trên đề in)', 'time'],
  ]);
});

test('Nộp sớm còn câu trống: hộp xác nhận quay lại được; kết quả ghi vào attempts như quiz (answers kèm correct), xoá examRun', () => {
  const s = app();
  const ex = mockOf(s);
  ex.date = '2026-10-20'; // bài giao cho ngày sau: làm xong sớm thì ngày của bài thành ngày làm (như quiz)
  let run = X.next(playListening(ex, (id) => (id === 'q1' ? 0 : KEY[id])), ex);
  run = X.answer(run, ex, qid(ex, 101), KEY.q101, min(5));
  const ask = X.apply(run, ex, { type: 'ask' });
  assert.deepEqual([ask.phase, ask.confirmFrom], ['confirm', 'reading']);
  assert.deepEqual(clone(X.keyCommand(ask, ex, 'Escape')), { type: 'cancel' });
  assert.deepEqual(clone(X.keyCommand(ask, ex, 'Enter')), { type: 'finish' });
  assert.equal(X.keyCommand(ask, ex, 'A'), null, 'hộp xác nhận đang mở: phím chọn đáp án không có tác dụng');
  const back = X.cancelFinish(ask);
  assert.deepEqual([back.phase, 'confirmFrom' in back, back.idx], ['reading', false, run.idx]);
  const fromReview = X.cancelFinish(X.requestFinish(X.enterReview(run, ex), ex));
  assert.deepEqual([fromReview.phase, fromReview.reviewFrom], ['review', 'reading']);
  ex.examRun = ask;
  const res = X.finish(s, ex, min(20));
  const a = res.attempt;
  assert.deepEqual([a.correct, a.total, a.retry, a.seconds, a.predicted], [6, 10, false, 1200, null]);
  assert.deepEqual(clone(a.answers[qid(ex, 1)]), { chosen: 0, confident: false, correct: false, at: new Date(T0).toISOString() });
  assert.equal(a.answers[qid(ex, 101)].correct, true);
  assert.deepEqual([ex.status, ex.correct, ex.total, ex.minutes, ex.doneAt, ex.date], ['done', 6, 10, 20, '2026-10-12', '2026-10-12']);
  assert.equal(ex.examRun, undefined);
  assert.deepEqual(clone(ex.attempts.map((x) => x.correct)), [6]);
  assert.equal(ex.mistakes.length, 4, 'câu 1 sai, ba câu đọc bỏ trống');
  assert.equal(TA.exercises.latestRun(ex)[0], a, 'lần thi là lần làm chính (quiz "Chấm lại theo đáp án mới" dùng được)');
  assert.equal(X.finish(s, ex, min(21)), null, 'không còn lần thi dở');
  assert.equal(X.lastAttempt(ex), a);
});

test('Điểm gần nhất là đề vừa làm, không phải đề có ngày thêm vào sổ muộn hơn; ngày ghi là ngày làm', () => {
  const s = app();
  const goc = clone(mockOf(s));
  const lam = (date, right, m) => {
    const ex = Object.assign(clone(goc), { id: `ex_${date}`, date });
    s.exercises.push(ex);
    ex.examRun = X.next(playListening(ex, (id) => KEY[id]), ex);
    if (right) ex.examRun = X.answer(ex.examRun, ex, qid(ex, 101), KEY.q101, min(1));
    X.finish(s, ex, min(m));
    return ex;
  };
  const a = lam('2020-01-19', true, 30);   // gói có ngày muộn hơn, làm trước
  const b = lam('2020-01-12', false, 45);  // gói có ngày sớm hơn, làm sau, cùng một ngày
  assert.deepEqual(clone(TA.exercises.mocks(s).map((m) => m.id)), [a.id, b.id]);
  const day = TA.util.toISO(new Date(min(45)));
  const last = TA.stats.latestScore(s);
  assert.deepEqual([last.ex.id, last.date, last.value], [b.id, day, TA.exercises.mockTotal(b)]);
  assert.match(TA.stats.fourSkills(s, { today: day }).listening?.detail || JSON.stringify(TA.stats.fourSkills(s, { today: day })), new RegExp(TA.util.fmtDate(day, 'short')));
  // Sau đó chỉ luyện một Part (không có điểm ước tính) thì ngày của điểm vẫn là ngày thi có điểm
  b.attempts.push({ at: '2099-01-01T00:00:00.000Z', answers: {}, exam: { mode: 'luyen', listening: null, reading: null } });
  b.doneAt = '2099-01-01';
  assert.equal(TA.exercises.mockTime(b).day, TA.util.toISO(new Date('2099-01-01T00:00:00.000Z')) === '2099-01-01' ? day : '2099-01-01');
  // Người học tự sửa Ngày làm: theo ngày đó, kể cả khi đã luyện thêm sau lần thi
  b.doneAt = '2026-10-09';
  assert.equal(TA.exercises.mockTime(b).day, '2026-10-09');
  // Điểm ghi tay: ngày làm người học ghi
  const tay = TA.exercises.add(s, { title: 'Trên giấy', kind: 'mock', scope: 'full', date: '2030-01-02', doneAt: '2030-01-02', status: 'done', listening: 300, reading: 300 });
  assert.deepEqual(clone(TA.exercises.mockTime(tay)), { day: '2030-01-02', at: '' });
});

test('Điểm ước tính bật: listening, reading vào bài, đề có trong TA.exercises.mocks() và biểu đồ Tiến độ; tắt: không ghi điểm; đề một phần: không ước tính', () => {
  const s = app();
  const ex = mockOf(s);
  ex.examRun = X.next(playListening(ex, (id) => KEY[id]), ex);
  ex.examRun = X.answer(ex.examRun, ex, qid(ex, 101), KEY.q101, min(1));
  const res = X.finish(s, ex, min(30));
  // L 6/6 → thang 100 câu: 100 → 495; R 1/4 → 25 → 115 (đề ngắn: quy theo tỉ lệ, có cờ)
  assert.deepEqual(clone(res.estimate), { listening: 495, reading: 115, total: 610, table: 'pltmax-2024', label: TA.toeic.SCALE_TABLES['pltmax-2024'].label,
    source: TA.toeic.SCALE_TABLES['pltmax-2024'].source, proportional: true });
  assert.deepEqual([ex.listening, ex.reading, TA.exercises.mockTotal(ex)], [495, 115, 610]);
  assert.deepEqual(clone(res.attempt.exam), { mode: 'that', untimed: false, auto: false, marked: [], readingSeconds: 1796, listening: 495, reading: 115, table: 'pltmax-2024', proportional: true });
  const mocks = TA.exercises.mocks(s);
  assert.deepEqual(clone(mocks.map((m) => [m.id, m.listening, m.reading])), [[ex.id, 495, 115]], 'trang Tiến độ vẽ L, R, tổng từ các bài này');
  assert.equal(TA.stats.latestScore(s).value, 610);
  assert.equal(TA.exercises.accuracy(ex), 70);
  // Tắt ước tính: không ghi listening, reading (giữ giá trị đang có), kết quả chỉ là số câu đúng
  const s2 = app();
  s2.settings.exam.showEstimate = false;
  const ex2 = mockOf(s2);
  ex2.examRun = X.next(playListening(ex2, (id) => KEY[id]), ex2);
  const r2 = X.finish(s2, ex2, min(30));
  assert.deepEqual([r2.estimate, ex2.listening, ex2.reading, r2.attempt.exam.listening, r2.attempt.exam.table], [null, null, null, null, null]);
  assert.equal(TA.exercises.mocks(s2).length, 0);
  assert.equal(X.breakdown(ex2, r2.attempt, s2.settings).estimate, null);
  s2.settings.exam.showEstimate = true;
  assert.equal(X.breakdown(ex2, r2.attempt, s2.settings).estimate.listening, 495, 'bật lại: màn kết quả tính từ số câu đúng');
  // Bảng không có: không ước tính
  s2.settings.exam.scaleTable = 'bang-khac';
  assert.equal(X.breakdown(ex2, r2.attempt, s2.settings).estimate, null);
  // Đề chỉ có Listening: không ước tính (không có tổng 10–990)
  const s3 = app();
  const L = listenOf(s3);
  L.examRun = X.begin(L, { now: T0 });
  const r3 = X.finish(s3, L, min(5));
  assert.deepEqual([r3.estimate, L.listening, L.reading], [null, null, null]);
});

// ---------- Tải lại trang ----------
test('Tải lại giữa Listening: tiếp tục từ audioAt, màn theo mốc đã qua, cần một lần bấm để phát; không lùi về câu đang lưu', () => {
  const s = app();
  const ex = mockOf(s);
  let run = X.follow(X.begin(ex, { now: T0 }), ex, 1); // câu 7
  run = X.answer(run, ex, qid(ex, 7), 0, sec(1));
  // audioAt đã qua mốc câu 8 (lưu lúc 1,6 s) nhưng màn đang lưu vẫn là câu 7 (trang tắt trước khi kịp lưu)
  ex.examRun = X.setAudioAt(run, { i: 0, t: 1.63 });
  assert.deepEqual(clone(ex.examRun.audioAt), { i: 0, t: 1.6 });
  const r = X.resume(ex, min(30));
  assert.deepEqual([r.run.phase, X.items(ex)[r.run.idx].no, r.needsGesture, r.plan.kind], ['listening', 8, true, 'track']);
  assert.deepEqual(clone(r.audioAt), { i: 0, t: 1.6 });
  assert.equal(r.run.answers[qid(ex, 7)].chosen, 0, 'câu đã trả lời còn nguyên');
  assert.deepEqual([r.remaining, r.expired, r.autoSubmit], [null, false, false], 'Listening không có đồng hồ');
  // audioAt chậm hơn màn đang lưu: giữ màn, không lùi
  ex.examRun = X.setAudioAt(X.follow(run, ex, idx(ex, 32)), { i: 0, t: 0.5 });
  assert.equal(X.items(ex)[X.resume(ex, min(30)).run.idx].no, 32);
  // Vị trí cũ dạng số, dạng hỏng: đưa về { i, t }
  assert.deepEqual(clone(X.audioPoint({ audioAt: 12.5 }, r.plan)), { i: 0, t: 12.5 });
  assert.deepEqual(clone(X.audioPoint({ audioAt: { i: 9, t: -3, gap: true } }, r.plan)), { i: 0, t: 0, gap: true });
  assert.deepEqual(clone(X.audioPoint({ audioAt: 'x' }, r.plan)), { i: 0, t: 0 });
  // Lịch nhiều tệp: tiếp tục ở đoạn đã lưu
  const L = listenOf(s);
  L.examRun = X.setAudioAt(X.follow(X.begin(L, { now: T0 }), L, 1), { i: 1, t: 0.4 });
  const rl = X.resume(L, min(1));
  assert.deepEqual([clone(rl.audioAt), rl.run.idx, rl.needsGesture], [{ i: 1, t: 0.4 }, 1, true]);
  assert.equal(X.resume({ questions: [] }, T0), null);
  assert.equal(X.resume({ examRun: { phase: 'x' }, questions: [] }, T0), null);
});

test('Tải lại giữa Reading: hạn chót tuyệt đối (không cộng giờ khi vắng mặt); hết giờ khi vắng mặt → tự nộp ở Thi thật', () => {
  const s = app();
  const ex = mockOf(s);
  let run = X.next(playListening(ex, () => null), ex);
  run = X.answer(X.next(run, ex), ex, qid(ex, 102), 1, min(3));
  ex.examRun = clone(run); // như đọc lại từ localStorage / SQLite
  const deadline = run.deadlines.reading;
  const r = X.resume(ex, min(40));
  assert.deepEqual([r.run.deadlines.reading, r.run.phase, X.items(ex)[r.run.idx].no, r.needsGesture], [deadline, 'reading', 102, false]);
  assert.equal(r.remaining, Math.round((Date.parse(deadline) - min(40)) / 1000));
  assert.equal(r.run.answers[qid(ex, 102)].chosen, 1);
  const late = X.resume(ex, Date.parse(deadline) + 1000);
  assert.deepEqual([late.remaining, late.expired, late.autoSubmit], [0, true, true]);
  // Màn lạ, idx ngoài khoảng (dữ liệu sửa tay): đưa về màn hợp lệ
  ex.examRun = { ...clone(run), phase: 'khong-co', idx: 99 };
  const fixed = X.resume(ex, min(5));
  assert.deepEqual([fixed.run.phase, fixed.run.idx], ['reading', 9]);
});

// ---------- Luyện ----------
test('Luyện: xem đáp án sau mỗi Part (Part bị khoá), lùi được ở Listening, Next khi băng tự chuyển, không giới hạn giờ, "chắc chắn" vào sổ lỗi sai', () => {
  const s = app();
  const L = listenOf(s);
  let run = X.begin(L, { mode: 'luyen', now: T0 });
  assert.equal(X.canNext(run, L), true, 'Luyện: bỏ qua băng hướng dẫn được');
  run = X.next(run, L);
  assert.deepEqual([run.phase, run.idx], ['listening', 0]);
  run = X.answer(run, L, 'q1', 0, sec(2));
  run = X.apply(run, L, X.keyCommand(run, L, 's'));
  assert.deepEqual(clone(run.confident), ['q1']);
  run = X.next(run, L); // hết Part 1 → màn đáp án Part 1
  assert.deepEqual([run.phase, run.part, clone(run.after)], ['partcheck', '1', { to: 'directions', idx: 1, part: '2' }]);
  assert.equal(X.keyCommand(run, L, 'A'), null);
  assert.equal(X.keyCommand(run, L, 'Enter').type, 'next');
  run = X.next(run, L);
  assert.deepEqual([run.phase, run.part, clone(run.checked)], ['directions', '2', ['1']]);
  run = X.next(run, L);
  const back = X.prev(run, L);
  assert.deepEqual([back.phase, back.idx], ['listening', 0], 'Luyện: lùi về câu trước được');
  assert.equal(X.answer(back, L, 'q1', 2, sec(9)), back, 'Part đã xem đáp án: câu bị khoá');
  // Part 2 chỉ có câu chưa có đáp án: không có gì để xem, đi thẳng sang Part 3
  run = X.next(run, L);
  assert.deepEqual([run.phase, run.part], ['directions', '3']);
  // Băng theo câu (Luyện): sang Part mới khi băng chạy thì màn đáp án; seek lùi qua Part không mở lại màn đáp án
  let f = X.follow(X.next(X.begin(L, { mode: 'luyen', now: T0 }), L), L, 1);
  assert.deepEqual([f.phase, f.part], ['partcheck', '1']);
  f = X.continueAfterCheck(f, L, sec(10));
  assert.deepEqual([f.phase, f.idx], ['listening', 1]);
  assert.equal(X.follow(f, L, 0).phase, 'listening', 'lùi về Part 1 (đã xem đáp án)');
  // Hết phần nghe của đề chỉ có Listening: màn đáp án Part 3 rồi hộp xác nhận
  run = X.next(run, L);
  run = X.answer(run, L, 'q3', 0, sec(20)); // sai (khoá B)
  run = X.next(run, L);
  assert.deepEqual([run.phase, run.part, clone(run.after)], ['partcheck', '3', { to: 'confirm', from: 'listening' }]);
  run = X.next(run, L);
  assert.deepEqual([run.phase, run.confirmFrom], ['confirm', 'listening']);
  L.examRun = run;
  const res = X.finish(s, L, min(3));
  assert.equal(res.attempt.exam.mode, 'luyen');
  assert.deepEqual(clone(res.attempt.answers.q1), { chosen: 0, confident: true, correct: false, at: new Date(sec(2)).toISOString() });
  assert.equal(L.mistakes.find((m) => m.qid === 'q1').confident, true, 'lỗi rất chắc mà sai được gắn cờ');
  assert.equal(X.toggleConfident(X.begin(L, { now: T0 }), L, 'q1').confident.length, 0, 'Thi thật không có "chắc chắn"');
  // Luyện: nộp lúc nào cũng được (kể cả giữa phần nghe)
  const m = mockOf(s);
  const mid = X.next(X.begin(m, { mode: 'luyen', now: T0 }), m);
  assert.equal(X.requestFinish(mid, m).phase, 'confirm');
});

// ---------- Bàn phím ----------
test('Chỉ dùng bàn phím: làm trọn đề mẫu 10 câu (A–D, 1–4, N, →, P, ←, M, R, Esc, Enter) với đồng hồ giả; kết quả 10/10, ước tính 495 + 495', () => {
  const s = app();
  const ex = mockOf(s);
  let now = T0;
  let run = X.begin(ex, { mode: 'that', now });
  const press = (key) => {
    now += 1000;
    const cmd = X.keyCommand(run, ex, key);
    assert.ok(cmd, `phím ${key} ở màn ${run.phase} câu ${X.items(ex)[run.idx].no}`);
    if (cmd.type === 'finish') return cmd;
    const nxt = X.apply(run, ex, cmd, now);
    assert.notEqual(nxt, run, `phím ${key} không đổi gì`);
    run = nxt;
    return cmd;
  };
  press('N'); // Directions → câu 1 (phiếu trả lời: con trỏ)
  for (const k of ['B', 'a', '3', 'D', '1', 'C']) press(k); // câu 1, 7, 8, 32, 33, 71
  assert.deepEqual(clone(X.items(ex).filter((x) => x.section === 'listening').map((x) => run.answers[x.id].chosen)), [1, 0, 2, 3, 0, 2]);
  run = X.endListening(run, ex, (now += 1000)); // băng hết
  press('Enter'); // Directions Part 5 → câu 101
  press('2'); // 101 B, con trỏ sang 102
  press('D');
  assert.equal(X.items(ex)[run.idx].no, 131);
  press('M'); // đánh dấu 131
  press('ArrowLeft');
  assert.equal(X.items(ex)[run.idx].no, 102);
  press('ArrowRight'); // sang Part 6: màn Directions
  assert.deepEqual([run.phase, run.part], ['directions', '6']);
  press('N');
  press('N');
  assert.deepEqual([run.phase, run.part], ['directions', '7']);
  press('Enter');
  assert.equal(X.items(ex)[run.idx].no, 147);
  press('P');
  press('a'); // 131 A, con trỏ sang 147
  press('m'); // đánh dấu 147
  press('M'); // bỏ dấu 147
  press('R');
  assert.equal(run.phase, 'review');
  press('Escape');
  press('c'); // 147 C
  press('N'); // câu cuối → Review
  assert.equal(run.phase, 'review');
  run = X.apply(run, ex, { type: 'ask' }); // nút Finish test (Tab tới, Enter)
  const fin = press('Enter');
  assert.equal(fin.type, 'finish');
  ex.examRun = run;
  const res = X.finish(s, ex, now);
  assert.deepEqual([res.attempt.correct, res.attempt.total, res.estimate.listening, res.estimate.reading], [10, 10, 495, 495]);
  assert.deepEqual(clone(res.attempt.exam.marked), [qid(ex, 131)]);
  assert.equal(ex.mistakes.length, 0);
});

// ---------- Chấm lại, đồng bộ ----------
test('Chấm lại theo đáp án mới: số câu đúng và điểm ước tính của lần thi được tính lại (TA.exercises.regrade + TA.exam.rescore)', () => {
  const s = app();
  const ex = mockOf(s);
  ex.examRun = X.next(playListening(ex, (id) => KEY[id]), ex);
  ex.examRun = X.answer(ex.examRun, ex, qid(ex, 101), 0, min(1)); // chọn A, khoá B
  X.finish(s, ex, min(10));
  assert.deepEqual([ex.correct, ex.listening, ex.reading], [6, 495, 5]);
  ex.questions.find((q) => q.no === 101).answer = 'A'; // giáo viên sửa khoá
  assert.equal(TA.exercises.staleCount(ex), 1);
  TA.exercises.regrade(s, ex.id);
  assert.equal(X.rescore(s, ex), true);
  assert.deepEqual([ex.correct, ex.total, ex.listening, ex.reading, X.lastAttempt(ex).exam.reading], [7, 10, 495, 115, 115]);
  assert.equal(X.rescore(s, listenOf(s)), false, 'bài chưa thi trong phòng thi');
});

test('Đồng bộ: bài đang thi dở không bị gỡ khi khoá biến mất khỏi buổi; examRun giữ nguyên khi nội dung bài đổi', () => {
  const s = app();
  const ex = mockOf(s);
  ex.examRun = X.answer(X.begin(ex, { now: T0 }), ex, qid(ex, 1), 1, sec(1));
  const content = clone(EXAMPLES);
  const ses = content.sessions.find((x) => x.exercises.some((e) => e.exam));
  ses.exercises[0].questions[0].answer = 'C';
  ses.exercises[0].hash = 'doi-dap-an';
  content.hash = 'h2';
  TA.content.sync(s, content);
  assert.equal(ex.questions[0].answer, 'C');
  assert.equal(ex.examRun.answers[qid(ex, 1)].chosen, 1);
  // Đổi id bài (khoá cũ biến mất): bài chưa nộp nhưng đang thi dở vẫn được giữ
  ses.exercises[0].id = 'de-moi';
  content.hash = 'h3';
  TA.content.sync(s, content);
  assert.ok(s.exercises.includes(ex), 'bài đang thi dở không bị gỡ');
  delete ex.examRun;
  content.hash = 'h4';
  TA.content.sync(s, content);
  assert.ok(!s.exercises.includes(ex), 'không còn thi dở, chưa làm: được gỡ như trước');
});

// ---------- Trang #/exam/:id (vẽ trong vm, không cần trình duyệt) ----------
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

test('Trang thi, đề mẫu phiếu trả lời: giới thiệu, thi dở, Directions, Listening, Reading 75:00, Review, hộp xác nhận, kết quả "ước tính", xem lại', () => {
  const { T, s, E, render, focus } = loadPage();
  const ex = mockOf(s);
  let out = render(ex);
  assert.match(text(out), /Listening 6 câu · một tệp nghe liền mạch, câu tự hiện theo băng Reading 4 câu · 75 phút, đếm ngược Cách làm Phiếu trả lời: đề in hiện bên trái/);
  assert.match(text(out), /Thi thật Theo luật phòng thi/);
  assert.match(text(out), /bạn dự đoán được bao nhiêu điểm \(10–990\)\?/);
  assert.match(out, /data-exam-start/);
  assert.match(out, /<input type="radio" name="mode" value="that" checked>/, 'Cài đặt mặc định: Thi thật');
  assert.equal(focus(ex), false);
  // Thi dở mà chưa bấm Tiếp tục (vừa tải lại trang): thông báo thay cho form bắt đầu
  ex.examRun = E.begin(ex, { now: Date.now() });
  out = render(ex);
  assert.match(text(out), /Bạn đang thi dở \(Thi thật\): Listening, câu 1 · 0\/10 câu đã trả lời · băng nghe phát tiếp từ chỗ đã dừng/);
  for (const a of ['resume', 'submit-now', 'abandon']) assert.ok(out.includes(`data-action="${a}"`), a);
  assert.doesNotMatch(out, /data-exam-start/);
  T.__exam.attach(ex.id);
  assert.equal(focus(ex), true, 'chế độ tập trung khi đang ở trong phòng thi');
  // Directions: đề in bên trái, lưới 6 câu nghe bên phải; Part 2 chỉ có A–C
  out = render(ex);
  assert.match(out, /class="exam is-running exam--sheet"/);
  assert.match(out, /<img src="content\/examples\/2026-10-12-vi-du-de-thi-thu\/media\/de\.png" alt="Đề thi/);
  assert.equal(count(out, /data-row=/g), 6);
  assert.equal(count(out, /data-answer="q7"/g), 3);
  assert.match(text(out), /Part 1 Listening Question 1 of 10/);
  assert.match(text(out), /Part 1: Photographs · Look at the picture/);
  // Listening: lựa chọn đã tô, câu hiện tại; Thi thật không có Finish test giữa phần nghe
  ex.examRun = E.answer(E.next(ex.examRun, ex), ex, 'q7', 0, Date.now());
  out = render(ex);
  assert.match(out, /data-answer="q7" data-opt="0" aria-checked="true"/);
  assert.match(out, /class="exam-row is-current" data-row="q1"/);
  assert.doesNotMatch(out, /data-cmd="ask"/);
  assert.match(out, /data-exam-volume/);
  // Reading: đồng hồ 75:00 luôn hiện, Review, Next, Finish test, Mark item for review góc dưới trái
  ex.examRun = E.next(E.startReading(ex.examRun, ex, Date.now()), ex);
  out = render(ex);
  assert.match(text(out), /Part 5 Reading Question 7 of 10 .*75:00 Ẩn giờ Finish test.*Mark item for review.*Review Next/);
  assert.match(out, /role="timer"/);
  assert.match(out, /<button type="button" class="exam-mark" role="checkbox" aria-checked="false" data-cmd="mark"/);
  assert.equal(count(out, /data-row=/g), 4, 'phiếu Reading: 4 câu đọc');
  // Review: bảng câu (đã trả lời, chưa, đánh dấu; bấm để nhảy)
  ex.examRun = E.enterReview(E.toggleMark(ex.examRun, ex), ex);
  out = render(ex);
  assert.equal(count(out, /data-jump=/g), 4);
  assert.match(text(out), /Đã trả lời 0 · Chưa trả lời 4 · Đánh dấu 1/);
  assert.match(out, /class="exam-cell is-marked is-current" data-jump="6"/);
  // Hộp xác nhận gọn: "N câu chưa trả lời · còn mm:ss"; phần còn lại bị khoá (inert)
  ex.examRun = E.requestFinish(ex.examRun, ex);
  out = render(ex);
  assert.match(out, /role="alertdialog" aria-modal="true"/);
  assert.match(text(out), /Nộp bài\? 4 câu chưa trả lời · còn 75:00/);
  assert.match(out, /class="exam-frame" inert/);
  // Kết quả: L 1/6 → 80, R 0/4 → 5 (ước tính, có nguồn); bỏ trống tính sai; điểm theo Part
  E.finish(s, ex, Date.now());
  T.__exam.detach();
  out = render(ex, { view: 'result' });
  assert.match(text(out), /85 điểm ước tính/);
  assert.match(text(out), /Listening 80 · Reading 5 \(ước tính\)/);
  assert.match(text(out), /9 câu bỏ trống \(tính là sai\)/);
  assert.match(text(out), /Điểm quy đổi chỉ là ước tính\. ETS không công bố bảng quy đổi của từng đề/);
  assert.match(out, /href="https:\/\/github\.com\/pltmax\/cte\/blob\/main\/frontend\/src\/lib\/toeic-scoring\.ts"/);
  assert.match(out, /class="bars"/, 'V.partBars');
  assert.match(out, /href="#\/mistakes\?scope=5&ex=[\w-]+"/, 'lỗi theo Part dẫn tới Sổ lỗi sai, chỉ lỗi của đề này');
  assert.match(text(out), /Câu đánh dấu mà sai 101/);
  s.settings.exam.showEstimate = false;
  out = render(ex, { view: 'result' });
  assert.doesNotMatch(text(out), /ước tính/);
  assert.match(text(out), /1\/10 câu đúng/);
  s.settings.exam.showEstimate = true;
  // Xem lại: lọc câu bỏ trống, nghe lại đoạn băng theo mốc
  out = render(ex, { view: 'review', filter: 'blank' });
  assert.match(text(out), /Tất cả \(10\) Sai \(0\) Bỏ trống \(9\) Đã đánh dấu \(1\)/);
  assert.equal(count(out, /class="exam-answer"/g), 9);
  assert.match(out, /data-replay="0"/);
  assert.match(text(render(ex)), /Các lần thi 1 lần/, 'giới thiệu liệt kê lần thi');
});

test('Trang thi, bài nghe Part 1–4 trên màn hình: Part 1 ảnh + chữ cái, Part 2 A–C, Part 3 ba câu một màn; không lộ lời thoại; Luyện có điều khiển băng và màn đáp án', () => {
  const { T, s, E, render } = loadPage();
  const L = listenOf(s);
  L.examRun = E.begin(L, { now: Date.now() });
  T.__exam.attach(L.id);
  let out = render(L);
  assert.match(text(out), /Part 1: Photographs Directions Look at the picture/);
  assert.match(text(out), /Câu hỏi tự hiện khi băng tới câu đầu của Part này/, 'bài không có băng hướng dẫn riêng');
  assert.doesNotMatch(out, /data-cmd="next"/, 'Thi thật: băng tự chuyển màn, không có Next');
  L.examRun = E.follow(L.examRun, L, 0);
  out = render(L);
  assert.match(out, /<img class="exam-q__img" src="content\/examples\/2026-10-02-vi-du-nghe-part1-4\/media\/p1-q1\.png" alt="Tranh câu 1">/);
  assert.equal(count(out, /data-answer="q1"/g), 4);
  assert.match(out, /exam-options--letters/);
  assert.doesNotMatch(out, /watering|planting/, 'lời thoại Part 1 không hiện khi đang thi');
  assert.match(out, /<h2 class="exam-q__no" id="exam-q-q1" data-exam-heading tabindex="-1">Câu 1<\/h2>/, 'tiêu đề câu nhận tiêu điểm khi đổi câu');
  L.examRun = E.follow(L.examRun, L, 1);
  out = render(L);
  assert.equal(count(out, /data-answer="q2"/g), 3);
  assert.doesNotMatch(out, /printer/);
  L.examRun = E.follow(L.examRun, L, 2);
  out = render(L);
  assert.match(text(out), /Part 3: Conversations · Directions/);
  assert.match(text(out), /Câu 32–34 Câu 32 What are the speakers mainly discussing\? A Hiring new staff B Choosing a catering company/);
  for (const q of ['q3', 'q4', 'q5']) assert.ok(out.includes(`data-qgroup="${q}"`), q);
  assert.doesNotMatch(out, /Green Table/, 'lời thoại Part 3 không hiện khi đang thi');
  // Luyện: Dừng, Nghe lại, "chắc chắn"; hết Part 1 thì màn đáp án (có lời thoại)
  L.examRun = E.answer(E.next(E.begin(L, { mode: 'luyen', now: Date.now() }), L), L, 'q1', 1, Date.now());
  out = render(L);
  assert.match(out, /data-action="audio-toggle"/);
  assert.match(out, /data-confident="q1"/);
  assert.match(text(out), /Part 1 Luyện Listening Question 1 of 5/);
  L.examRun = E.next(L.examRun, L);
  out = render(L);
  assert.match(text(out), /Đáp án Part 1: Photographs Đúng 0\/1 câu có đáp án/);
  assert.match(text(out), /Bạn chọn B · đáp án C/);
  assert.match(text(out), /watering/, 'màn đáp án hiện lời thoại');
  assert.match(out, /data-replay="0"/);
});

test('Xem lại bài nghe: lời thoại mở sẵn ở câu đầu đoạn Part 3–4, câu sau thu gọn "giống câu N"; dấu **[n]** của sách tô riêng câu đang xem', () => {
  const { T, s, E, render } = loadPage();
  const L = listenOf(s);
  const head = L.questions.find((q) => q.id === 'q3');
  const group = L.questions.filter((q) => q.passage && q.passage === head.passage);
  assert.equal(group.length, 3);
  for (const q of group) q.transcript = '**W-Am** Hello. **[33]** We need a caterer by Friday.\n\n**M-Cn** I can call one.';
  L.examRun = E.begin(L, { now: Date.now() });
  T.__exam.attach(L.id);
  E.finish(s, L, Date.now());
  T.__exam.detach();
  const out = render(L, { view: 'review' });
  assert.equal(count(out, /<details class="exam-answer__more exam-script" open>/g) >= 1, true, 'câu đầu đoạn: lời thoại mở sẵn');
  assert.equal(count(out, /Lời thoại bài nghe \(giống câu 32\)/g), 2, 'câu 33, 34 thu gọn, trỏ về câu đầu đoạn');
  assert.equal(count(out, /<mark class="exam-script__mark is-this" title="Chỗ chứa đáp án câu 33">33<\/mark>/g), 1, 'chỉ câu 33 tô dấu 33');
  assert.equal(count(out, /<mark class="exam-script__mark" title="Chỗ chứa đáp án câu 33">33<\/mark>/g), 2);
  assert.doesNotMatch(out, /<strong>\[33\]<\/strong>/, 'dấu số của sách không hiện dạng chữ đậm thô');
});

test('Trang thi, Reading trên màn hình: Part 5 một câu; Part 6–7 chia đôi màn (đoạn văn trái cuộn riêng, dùng lại .quiz.has-passage)', () => {
  const { T, s, E, render } = loadPage();
  const p6 = s.exercises.find((e) => e.contentKey && e.contentKey.endsWith(':p6-memo-cham-cong'));
  const ex = T.exercises.add(s, { title: 'Reading ngắn', kind: 'self', scope: 'R' });
  Object.assign(ex, { questions: [{ id: 'a', no: 101, prompt: 'The report ___ due on Friday.', options: ['is', 'are', 'be', 'been'], answer: 'A' }, ...clone(p6.questions)], passages: clone(p6.passages) });
  ex.examRun = E.next(E.begin(ex, { now: Date.now() }), ex);
  T.__exam.attach(ex.id);
  let out = render(ex);
  assert.match(out, /class="quiz exam-reading"/);
  assert.match(text(out), /Câu 101 The report ___ due on Friday\. A is B are C be D been/);
  assert.match(text(out), /Part 5 Reading Question 1 of 5 .*4:00/, 'bài ngắn không có exam: thời gian theo tỉ lệ');
  ex.examRun = E.next(E.next(ex.examRun, ex), ex); // Directions Part 6 → câu 131
  out = render(ex);
  assert.match(out, /class="quiz has-passage exam-reading"/);
  assert.match(out, /class="card quiz__passage exam-passage" data-keep="passage-memo" tabindex="0"/);
  assert.match(text(out), /New time-tracking system/);
  assert.match(text(out), /Part 6 Reading Question 2 of 5/);
  assert.match(out, /data-cmd="prev"/);
});

test('Trang Đề & sách: đề thi thử là thẻ ở tab Đề thi (Thi thật), bài Listening có nút phòng thi ở tab Bài tập buổi học; bài một Part không có', () => {
  const T = load(['js/features/shared/views.js', 'js/features/practice.js', 'js/features/session/exercises.js']);
  const s = app(T);
  const page = T.registry.pages().find((p) => p.id === 'practice');
  const mock = mockOf(s), L = listenOf(s), p5 = s.exercises.find((e) => e.scope === '5');
  const de = String(page.render({ state: s, query: {} }));
  assert.ok(de.includes(`href="#/exam/${mock.id}?mode=that"`), 'đề thi thử: nút Thi thật trên thẻ');
  const out = String(page.render({ state: s, query: { tab: 'bai' } }));
  assert.ok(!out.includes(`#/exam/${mock.id}`), 'đề thi thử không lặp lại ở tab Bài tập buổi học');
  assert.ok(out.includes(`<a class="btn btn--sm" href="#/exam/${L.id}" data-stop>`), 'bài Listening: nút phụ');
  assert.ok(!out.includes(`#/exam/${p5.id}`));
  const sec = T.registry.sessionSections().find((x) => x.id === 'exercises');
  const so = String(sec.render({ state: s, session: s.sessions.find((x) => x.id === mock.sessionId), today: '2026-10-12' }));
  assert.ok(so.includes(`href="#/exam/${mock.id}">`) && /Vào phòng thi/.test(so));
});

test('Cài đặt → Thi thử: Thi thật mặc định, điểm ước tính bật/tắt, bảng quy đổi theo TA.toeic.SCALE_TABLES', () => {
  const T = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/settings.js']);
  T.ui = { canSpeak: () => false };
  const s = T.store.defaults();
  const page = T.registry.pages().find((p) => p.id === 'settings');
  const part = (st) => { const o = String(page.render({ state: st, query: {} })); return o.slice(o.indexOf('id="thi-thu"'), o.indexOf('</section>', o.indexOf('id="thi-thu"'))); };
  let sec = part(s);
  assert.match(sec, /<input type="checkbox" name="strict" checked>/);
  assert.match(sec, /<input type="checkbox" name="showEstimate" checked>/);
  assert.match(sec, /<option value="pltmax-2024" selected>Bảng pltmax\/cte \(ước tính\)<\/option>/);
  assert.match(sec, /data-form="exam"/);
  s.settings.exam = { showEstimate: false, strict: false, scaleTable: 'bang-cu' };
  sec = part(s);
  assert.match(sec, /<input type="checkbox" name="strict">/);
  assert.match(sec, /<input type="checkbox" name="showEstimate">/);
  assert.match(sec, /<option value="bang-cu" selected>bang-cu \(không có trong ứng dụng: không ước tính\)<\/option>/);
});

test('Tiến độ nhận kết quả phòng thi: biểu đồ Listening/Reading và bảng điểm thi thử dùng listening, reading ước tính (không sửa progress.js)', () => {
  const T = load(['js/features/shared/views.js', 'js/features/progress.js']);
  const s = app(T);
  const ex = mockOf(s);
  ex.examRun = T.exam.next(T.exam.startReading(T.exam.begin(ex, { now: T0 }), ex, T0), ex);
  for (const [id, i] of Object.entries(KEY)) ex.examRun = { ...ex.examRun, answers: { ...ex.examRun.answers, [id]: { chosen: i, at: new Date(T0).toISOString() } } };
  T.exam.finish(s, ex, min(40));
  const out = String(T.registry.pages().find((p) => p.id === 'progress').render({ state: s, query: {} }));
  assert.match(out, /data-chart="total"/);
  assert.match(out, /data-chart="lr"/);
  assert.match(text(out), /Đề thi thử mẫu \(10 câu, phiếu trả lời\) 495 495 990/);
  assert.match(text(out), /Điểm gần nhất 990/);
});
