/**
 * Mini test 100 câu (Nghe 50 + Đọc 50, `mock new --parts mini`) và đề có số câu khác 200 trong phòng thi: đề dựng bằng createMock đi đủ
 * đường như thật (session.json → validator → compile → đồng bộ vào ứng dụng), rồi kiểm máy trạng thái TA.exam (số câu theo phần, màn
 * Part 3–4 ba câu một, đồng hồ đếm ngược theo exam.timing.reading), trang #/exam/:id (giới thiệu, phiếu trả lời, Review, kết quả với điểm
 * ước tính quy theo tỉ lệ có ghi rõ) và làm lại từng câu ở #/quiz không hỏng vì số câu không liền nhau.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { REAL_ROOT, tmpProject, cliAt, tinyPdf, silentWav } from './mock-env.mjs';

const read = (f) => fs.readFileSync(path.join(REAL_ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const count = (out, re) => (String(out).match(re) || []).length;

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, removeEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/exam.js']) {
    let src = read(f);
    if (f === 'js/features/exam.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0);
      src = `${src.slice(0, tail)}  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; }, detach() { ui.attached = false; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

const T = load();
const X = T.exam;
const KEY = (nos) => nos.map((no) => `${no} ${T.toeic.partOfNo(no) === '2' ? 'B' : 'C'}`).join('\n');

/**
 * Dựng đề bằng lệnh `mock new` trong bản sao tạm của dự án (kèm PDF làm đề in: phiếu trả lời, và bốn băng theo Part khi đề có câu nghe),
 * kiểm bằng `validate` (0 lỗi), `build`, rồi đồng bộ data/content.js vào một state trống của ứng dụng: đúng đường người học đi.
 * args: cờ thêm của mock new (--parts mini, --cau …, --doc-phut …); key: chữ khoá (không có: đề chưa có đáp án); audio: false khi đề không có câu nghe.
 */
function mockApp(args, { key = '', audio = true } = {}) {
  const p = tmpProject('nhip-mini-');
  const cli = cliAt(p.root);
  const inbox = path.join(p.root, 'content', '_inbox', '2026-10-12');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'de-mini.pdf'), tinyPdf('Mini'));
  const rel = (n) => `content/_inbox/2026-10-12/${n}`;
  const flags = ['--pdf', rel('de-mini.pdf')];
  if (audio) {
    for (const k of [1, 2, 3, 4]) fs.writeFileSync(path.join(inbox, `part${k}.mp3`), silentWav(3 + k * 0.5));
    flags.push('--audio', ...[1, 2, 3, 4].map((k) => rel(`part${k}.mp3`)));
  }
  if (key) { fs.writeFileSync(path.join(inbox, 'khoa.txt'), key); flags.push('--key', rel('khoa.txt')); }
  let r = cli(['mock', 'new', '--date', '2026-10-12', '--title', 'Mini test tháng 10', ...flags, ...args, '--json']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const built = JSON.parse(r.stdout);
  r = cli(['validate']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /1 buổi · 0 lỗi/);
  r = cli(['build']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(p.root, 'data', 'content.js'), 'utf8'), sandbox);
  const s = T.store.defaults();
  T.content.sync(s, clone(sandbox.window.TA_CONTENT));
  const ex = s.exercises.find((e) => e.kind === 'mock');
  assert.ok(ex, 'đề đã vào ứng dụng');
  return { s, ex, built, rm: p.rm };
}
const NOS = { L: [1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, ...Array.from({ length: 18 }, (_, i) => 32 + i), ...Array.from({ length: 15 }, (_, i) => 71 + i)] };
NOS.R = [...Array.from({ length: 15 }, (_, i) => 101 + i), ...Array.from({ length: 8 }, (_, i) => 131 + i), ...Array.from({ length: 27 }, (_, i) => 147 + i)];

function page(s) {
  const T2 = load();
  T2.store.get = () => s;
  const pg = T2.registry.pages().find((p) => p.id === 'exam');
  return { T2, pg, render: (ex, query = {}) => String(pg.render({ state: s, params: { id: ex.id }, query })) };
}

test('Mini test trong phòng thi: 50 câu nghe, 50 câu đọc; câu giữ số của đề gốc (1–4, 7–19, …); Part 3, Part 4 ba câu một màn; phần Đọc 35 phút, hạn chót tuyệt đối', () => {
  const { ex, rm } = mockApp(['--parts', 'mini']);
  try {
    const its = X.items(ex);
    assert.deepEqual(clone(its.map((x) => x.no)), [...NOS.L, ...NOS.R], 'nghe trước, đọc sau, theo số câu');
    assert.deepEqual(clone(X.counts(ex)), { total: 100, parts: { 1: 4, 2: 13, 3: 18, 4: 15, 5: 15, 6: 8, 7: 27 }, listening: 50, reading: 50, keyed: 0 });
    // Part 3 (32–49): sáu màn ba câu 32–34, 35–37, …; Part 4 (71–85): năm màn 71–73, …
    const at = (no) => its.find((x) => x.no === no).idx;
    const nosOf = (no) => clone(X.screenIdxs(its, at(no)).map((i) => its[i].no));
    assert.deepEqual([nosOf(32), nosOf(36), nosOf(49), nosOf(71), nosOf(85)], [[32, 33, 34], [35, 36, 37], [47, 48, 49], [71, 72, 73], [83, 84, 85]]);
    assert.deepEqual([nosOf(1), nosOf(19), nosOf(101), nosOf(173)], [[1], [19], [101], [173]]);
    assert.equal(new Set(its.filter((x) => x.part === '3').map((x) => x.screen)).size, 6);
    assert.equal(new Set(its.filter((x) => x.part === '4').map((x) => x.screen)).size, 5);
    // thời gian phần Đọc theo exam.timing.reading, không theo mặc định 75
    assert.equal(ex.exam.timing.reading, 35);
    assert.equal(X.readingMinutes(ex), 35);
    const T0 = Date.parse('2026-10-12T12:00:00.000Z');
    let run = X.begin(ex, { mode: 'that', now: T0 });
    assert.deepEqual([run.section, run.phase, run.part], ['listening', 'directions', '1']);
    run = X.startReading(run, ex, T0 + 25 * 60000);
    assert.deepEqual([run.section, run.phase, run.part, run.idx], ['reading', 'directions', '5', at(101)]);
    assert.equal(run.deadlines.reading, new Date(T0 + 60 * 60000).toISOString(), 'vào Reading lúc 25 phút, hạn chót sau 35 phút (khoảng 60 phút cả đề)');
    const t = X.tick(run, T0 + 25 * 60000);
    assert.deepEqual([t.remaining, X.clock(t.remaining), t.warn, t.expired], [2100, '35:00', null, false]);
    assert.deepEqual([X.tick(run, T0 + 56 * 60000).warn, X.tick(run, T0 + 59.5 * 60000).warn], ['5', '1'], 'nhắc 5 phút, 1 phút cuối');
    const end = X.tick(run, T0 + 60 * 60000);
    assert.deepEqual([end.remaining, end.expired, end.autoSubmit], [0, true, true], 'Thi thật: hết 35 phút tự nộp');
    // Luyện không giới hạn: không có hạn chót
    assert.equal(X.startReading(X.begin(ex, { mode: 'luyen', untimed: true, now: T0 }), ex, T0).deadlines.reading, null);
    // đi hết 50 câu đọc bằng Next: Directions → 101 … 173 → Review (đúng 50 màn, không sót, không lặp)
    let r2 = X.next(X.startReading(X.begin(ex, { now: T0 }), ex, T0), ex);
    const seen = [];
    for (let k = 0; k < 80 && r2.phase === 'reading'; k++) {
      const it = X.items(ex)[r2.idx];
      if (!seen.includes(it.no)) seen.push(it.no);
      const next = X.next(r2, ex, T0);
      if (next.phase === 'directions') { r2 = X.next(next, ex, T0); continue; }
      r2 = next;
    }
    assert.deepEqual(seen, NOS.R, '50 câu đọc theo thứ tự');
    assert.equal(r2.phase, 'review', 'hết câu cuối thì sang màn Review');
  } finally { rm(); }
});

test('Mini test, trang phòng thi (phiếu trả lời có đề in): giới thiệu nêu 50 câu và 35 phút; phiếu Listening, Reading có đúng 50 hàng với số câu của đề gốc; đồng hồ 35:00; Review đúng 50 ô', () => {
  const { s, ex, rm } = mockApp(['--parts', 'mini']);
  try {
    const { T2, pg, render } = page(s);
    const E = T2.exam;
    T2.__exam.detach?.();
    let out = render(ex);
    assert.match(text(out), /Listening 50 câu · một tệp nghe liền mạch, câu tự hiện theo băng|Listening 50 câu · 4 băng theo Part \(1, 2, 3, 4\), phát nối tiếp, bấm Next để sang câu/);
    assert.match(text(out), /Reading 50 câu · 35 phút, đếm ngược/);
    assert.match(text(out), /Cách làm Phiếu trả lời: đề in hiện bên trái/);
    assert.match(text(out), /100 câu chưa có đáp án: sẽ không được chấm\./);
    assert.match(text(out), /bạn dự đoán được bao nhiêu điểm \(10–990\)\?/, 'có cả hai phần: dự đoán theo điểm');
    // Listening: phiếu 50 hàng, Part 1 chỉ 4 hàng, Part 2 có 13 hàng với ba lựa chọn
    ex.examRun = E.begin(ex, { now: Date.now() });
    T2.__exam.attach(ex.id);
    out = render(ex);
    assert.match(out, /class="exam is-running exam--sheet"/);
    assert.equal(count(out, /data-row=/g), 50);
    assert.match(text(out), /Phiếu trả lời · 0 \/50/);
    assert.equal(count(out, /data-answer="q7"/g), 3, 'Part 2 chỉ A–C');
    assert.equal(count(out, /data-answer="q1"/g), 4);
    assert.match(text(out), /Part 1 Listening Question 1 of 100/);
    for (const no of [5, 6, 20, 31, 50, 70]) assert.ok(!out.includes(`data-row="q${no}"`), `đề không có câu ${no}`);
    for (const no of [1, 4, 7, 19, 32, 49, 71, 85]) assert.ok(out.includes(`data-row="q${no}"`), `đề có câu ${no}`);
    assert.ok(out.indexOf('data-row="q4"') < out.indexOf('data-row="q7"') && out.indexOf('data-row="q19"') < out.indexOf('data-row="q32"'));
    // Reading: đồng hồ 35:00 (không phải 75:00), phiếu 50 hàng, Review 50 ô với số câu thật
    ex.examRun = E.next(E.startReading(ex.examRun, ex, Date.now()), ex);
    out = render(ex);
    assert.match(text(out), /Part 5 Reading Question 51 of 100 .*35:00 Ẩn giờ Finish test.*Review Next/);
    assert.doesNotMatch(text(out), /75:00/);
    assert.equal(count(out, /data-row=/g), 50);
    assert.match(text(out), /Phiếu trả lời · 0 \/50/);
    ex.examRun = E.answer(ex.examRun, ex, 'q101', 2, Date.now());
    ex.examRun = E.enterReview(E.toggleMark(ex.examRun, ex, 'q173'), ex);
    out = render(ex);
    assert.equal(count(out, /data-jump=/g), 50);
    assert.match(text(out), /Đã trả lời 1 · Chưa trả lời 49 · Đánh dấu 1/);
    const cells = [...out.matchAll(/data-cell="q(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(cells, NOS.R, 'Review: đúng các số câu của đề gốc, theo thứ tự');
    assert.match(out, /class="exam-cell is-marked" data-jump="\d+" data-cell="q173"/);
    // bấm số câu 147 trong Review nhảy đúng câu
    const run2 = E.jump(ex.examRun, ex, 147);
    assert.deepEqual([run2.phase, E.items(ex)[run2.idx].no], ['reading', 147]);
    assert.equal(E.position(run2, ex).k, 24);
    // hộp xác nhận: "49 câu chưa trả lời · còn 35:00"
    ex.examRun = E.requestFinish(E.leaveReview(ex.examRun), ex);
    out = render(ex);
    assert.match(text(out), /Nộp bài\? 49 câu chưa trả lời · còn (?:34:5\d|35:00)/);
    // phiếu trả lời chỉ chứa câu của phần đang thi; chế độ tập trung
    assert.equal(pg.focus({ state: s, params: { id: ex.id }, query: {} }), true);
  } finally { rm(); }
});

test('Mini test, nộp bài: điểm ước tính quy theo tỉ lệ 50 câu → thang 100 (có ghi rõ), cả Nghe lẫn Đọc; câu bỏ trống tính sai; kết quả, so sánh và Tiến độ không vỡ vì số câu không liền nhau', () => {
  const { s, ex, rm } = mockApp(['--parts', 'mini'], { key: KEY([...NOS.L, ...NOS.R]) });
  try {
    assert.deepEqual(clone(X.counts(ex)), { total: 100, parts: { 1: 4, 2: 13, 3: 18, 4: 15, 5: 15, 6: 8, 7: 27 }, listening: 50, reading: 50, keyed: 100 });
    const { T2, render } = page(s);
    const E = T2.exam;
    const T0 = Date.parse('2026-10-12T12:00:00.000Z');
    const answerAll = (run, nos, letterOf) => {
      let r = run;
      for (const no of nos) r = E.answer(r, ex, `q${no}`, letterOf(no), T0 + 1000);
      return r;
    };
    // nghe: đúng hết 50; đọc: đúng 25 câu (nửa số câu), 25 câu bỏ trống
    const key = (no) => (T2.toeic.partOfNo(no) === '2' ? 1 : 2); // KEY(): B cho Part 2, C còn lại
    let run = E.begin(ex, { mode: 'luyen', now: T0, predictedScore: 700 });
    run = answerAll({ ...run, phase: 'listening' }, NOS.L, key);
    run = E.startReading(run, ex, T0 + 1000);
    run = answerAll({ ...run, phase: 'reading' }, NOS.R.slice(0, 25), key);
    ex.examRun = run;
    const res = E.finish(s, ex, T0 + 40 * 60000);
    assert.ok(res);
    const est = res.estimate;
    // 50/50 nghe → quy thang 100 → 100 câu → 495; 25/50 đọc → 50 câu → mốc 50 của bảng đọc
    assert.deepEqual(clone([est.listening, est.reading, est.proportional, est.table]), [T2.toeic.estimateScaled('L', 100), T2.toeic.estimateScaled('R', 50), true, 'pltmax-2024']);
    assert.equal(est.listening, 495);
    assert.equal(ex.listening, est.listening);
    assert.equal(ex.status, 'done');
    assert.deepEqual([ex.correct, ex.total], [75, 100], 'bỏ trống tính sai: 75 đúng / 100 câu');
    const att = ex.attempts.at(-1);
    assert.deepEqual(clone([att.exam.proportional, att.exam.listening, att.exam.reading]), [true, est.listening, est.reading]);
    // câu bỏ trống phần đọc vào sổ lỗi sai (thiếu thời gian), theo Part
    assert.equal(ex.mistakes.length, 25);
    // trang kết quả: điểm ước tính kèm nhãn "quy theo tỉ lệ"; điểm theo Part đúng số câu
    const out = render(ex, { view: 'result' });
    assert.match(text(out), /Listening 495 · Reading \d+ \(ước tính\)/);
    assert.match(text(out), /Điểm quy đổi chỉ là ước tính\. ETS không công bố bảng quy đổi của từng đề.*đề ngắn hơn 100 câu mỗi phần nên được quy theo tỉ lệ, càng kém chính xác/);
    assert.match(text(out), /25 câu bỏ trống \(tính là sai\)/);
    assert.match(out, /class="bars"/);
    // xem lại từng câu và lọc theo bỏ trống: đúng 25 câu, đúng số câu của đề gốc
    const rev = render(ex, { view: 'review', filter: 'blank' });
    assert.deepEqual([...rev.matchAll(/data-qid="q(\d+)"/g)].map((m) => Number(m[1])), NOS.R.slice(25));
    // giới thiệu sau khi thi: có một lần thi, điểm tổng
    assert.match(text(render(ex)), /Các lần thi 1 lần/);
  } finally { rm(); }
});

test('Đề có cấu trúc riêng (--cau) trong phòng thi: phút phần Đọc theo tỉ lệ số câu đọc hoặc --doc-phut; đề chỉ có câu nghe vào thẳng phần nghe và nộp được', () => {
  const a = mockApp(['--cau', '1-6,7-16,32-43,71-79,101-120,147-160']);
  try {
    assert.deepEqual(clone(X.counts(a.ex)), { total: 71, parts: { 1: 6, 2: 10, 3: 12, 4: 9, 5: 20, 7: 14 }, listening: 37, reading: 34, keyed: 0 });
    assert.equal(X.readingMinutes(a.ex), 26, 'ceil(75 × 34 / 100)');
    const { render } = page(a.s);
    assert.match(text(render(a.ex)), /Listening 37 câu · .* Reading 34 câu · 26 phút, đếm ngược/);
  } finally { a.rm(); }
  const b = mockApp(['--cau', '101-130', '--doc-phut', '18'], { audio: false });
  try {
    assert.deepEqual(clone(X.counts(b.ex)), { total: 30, parts: { 5: 30 }, listening: 0, reading: 30, keyed: 0 });
    assert.equal(X.readingMinutes(b.ex), 18);
    const T0 = Date.parse('2026-10-12T12:00:00.000Z');
    const run = X.begin(b.ex, { mode: 'that', now: T0 });
    assert.deepEqual([run.section, run.phase, run.part], ['reading', 'directions', '5'], 'không có câu nghe: vào thẳng Reading, đồng hồ chạy');
    assert.equal(run.deadlines.reading, new Date(T0 + 18 * 60000).toISOString());
    const { render } = page(b.s);
    assert.doesNotMatch(text(render(b.ex)), /Listening \d+ câu/);
    assert.match(text(render(b.ex)), /Reading 30 câu · 18 phút, đếm ngược/);
  } finally { b.rm(); }
  const c = mockApp(['--cau', '1-6,7-16']);
  try {
    assert.deepEqual(clone(X.counts(c.ex)), { total: 16, parts: { 1: 6, 2: 10 }, listening: 16, reading: 0, keyed: 0 });
    const run = X.begin(c.ex, { mode: 'that' });
    assert.deepEqual([run.section, run.phase], ['listening', 'directions']);
    const { render } = page(c.s);
    assert.doesNotMatch(text(render(c.ex)), /Reading \d+ câu/);
    // đề chỉ nghe: nộp được (Finish test), không có điểm ước tính (chỉ một phần), vẫn chấm đúng số câu
    const asked = X.requestFinish(X.answer(run, c.ex, 'q1', 0), c.ex);
    assert.equal(asked.phase, 'confirm');
    c.ex.examRun = asked;
    const done = X.finish(c.s, c.ex, Date.now());
    assert.deepEqual([done.estimate, c.ex.status], [null, 'done']);
    assert.equal(done.listening.count, 16);
  } finally { c.rm(); }
});

test('Mini test: số liệu một lần làm đủ 100 câu (làm từng câu hoặc phòng thi) quy theo tỉ lệ: đúng hết thì 495 + 495; đúng nửa mỗi phần thì cùng mốc 50 câu của bảng; tắt ước tính thì không có', () => {
  const { s, ex, rm } = mockApp(['--parts', 'mini'], { key: KEY([...NOS.L, ...NOS.R]) });
  try {
    const its = X.items(ex);
    assert.equal(its.length, 100);
    const attemptOf = (rightIn) => {
      const answers = {};
      for (const it of its) answers[it.id] = { chosen: 0, correct: rightIn(it) };
      return { answers };
    };
    let b = X.breakdown(ex, attemptOf(() => true), s.settings);
    assert.deepEqual(clone([b.listening.total, b.listening.correct, b.reading.total, b.reading.correct]), [50, 50, 50, 50]);
    assert.deepEqual(clone([b.estimate.listening, b.estimate.reading, b.estimate.total, b.estimate.proportional]), [495, 495, 990, true]);
    // đúng các câu số chẵn: 24 câu nghe, 24 câu đọc (đếm theo số câu thật của đề) → quy thang 100: 48 câu
    const evens = (nos) => nos.filter((n) => n % 2 === 0).length;
    b = X.breakdown(ex, attemptOf((it) => it.no % 2 === 0), s.settings);
    assert.deepEqual(clone([b.listening.correct, b.reading.correct]), [evens(NOS.L), evens(NOS.R)]);
    assert.deepEqual([evens(NOS.L), evens(NOS.R)], [24, 24]);
    assert.equal(b.estimate.listening, T.toeic.estimateScaled('L', 48));
    assert.equal(b.estimate.reading, T.toeic.estimateScaled('R', 48));
    assert.equal(b.estimate.proportional, true);
    s.settings.exam.showEstimate = false;
    assert.equal(X.breakdown(ex, attemptOf(() => true), s.settings).estimate, null);
  } finally { rm(); }
});
