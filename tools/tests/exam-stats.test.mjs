/**
 * Hoàn thiện phòng thi, phía ứng dụng (docs/luu-tru/ke-hoach-v3.md §C3, mục 0.2 dòng 9):
 *  - câu băng đang đọc theo mốc (TA.exam.currentCue, playingIdxs), tô trên phiếu trả lời và màn ba câu, không đổi luật Thi thật;
 *  - thời gian một lần thi ở màn kết quả (TA.exam.timing: theo Part, câu lâu nhất, câu trả lời phút cuối, câu bỏ trống,
 *    phần đọc so với giới hạn), so với các lần trước (TA.exam.compare, scoreTimeline: cùng đề, các đề khác, điểm ghi tay),
 *    tính một lần rồi ghi nhớ;
 *  - đường mở bài dùng chung (TA.exam.routeFor, examFirst) ở trang chủ, Ctrl K, Sổ lỗi sai, Bài tập, tab Bài tập của buổi,
 *    bảng kết quả của bài, thông báo đáp án mới;
 *  - làm đề thi thử từng câu ở #/quiz cập nhật điểm ước tính (TA.exam.recordEstimate), "Chấm lại theo đáp án mới" tính lại.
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

/** Nạp core + domain (+ tệp tính năng) vào một ngữ cảnh vm; inject: mã chèn trước dòng cuối của tệp (mở hàm nội bộ để test). */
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
/** Dữ liệu trống đã đồng bộ các bài mẫu (đề thi thử 10 câu phiếu trả lời, nghe Part 1–4, đọc Part 5–7…). */
function app(T = TA) {
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  return s;
}
const mockOf = (s) => s.exercises.find((e) => e.exam);
const listenOf = (s) => s.exercises.find((e) => e.contentKey && e.contentKey.endsWith(':nghe-part1-3'));
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const DAY = 86400;
const at = (sec) => T0 + sec * 1000;
const iso = (sec) => new Date(at(sec)).toISOString();
const itemOf = (ex, no) => X.items(ex).find((x) => x.no === no);
const idx = (ex, no) => itemOf(ex, no).idx;
// Khoá của đề mẫu (chỉ số lựa chọn, 0 = A): q1 1, q7 0, q8 2, q32 3, q33 0, q71 2, q101 1, q102 3, q131 0, q147 2
const READ = 2400; // giây: lần thi giả vào Reading sau 40 phút nghe

/**
 * Một lần thi trên đề mẫu (phiếu trả lời), đồng hồ giả: L, R = { qid: [lựa chọn, giây kể từ đầu phần] } (cùng qid nhiều lần:
 * mảng các cặp, lần sau là đổi đáp án); nộp sau `end` giây kể từ lúc vào Reading.
 */
function sit(s, ex, base, { L = {}, R = {}, end = 1800, mode = 'that', untimed = false, auto = false } = {}, E = X) {
  let run = E.begin(ex, { mode, untimed, now: at(base) });
  const pick = (picks, from) => {
    for (const [qid, v] of Object.entries(picks)) for (const [c, t] of Array.isArray(v[0]) ? v : [v]) run = E.answer(run, ex, qid, c, at(base + from + t));
  };
  pick(L, 0);
  run = E.next(E.startReading(run, ex, at(base + READ)), ex, at(base + READ));
  pick(R, READ);
  ex.examRun = run;
  return E.finish(s, ex, at(base + READ + end), { auto });
}

// Đề băng theo Part (như exam-tapes.test.mjs, gọn): Part 1 (1–3), Part 2 (7–8), Part 3 (32–37: màn 32–34 có mốc từng câu,
// màn 35–37 một mốc), Part 5 (101); câu có chữ để hiện trên màn hình (không phải phiếu trả lời)
function tapesExam() {
  const nos = [1, 2, 3, 7, 8, 32, 33, 34, 35, 36, 37, 101];
  const questions = nos.map((no) => {
    const part = TA.toeic.partOfNo(no);
    return { id: `q${no}`, no, part, prompt: `Câu ${no}?`, ...(part === '1' || part === '2' ? { choices: part === '2' ? 3 : 4 } : { options: ['a', 'b', 'c', 'd'] }), answer: 'A' };
  });
  const cues = (list) => list.map(([no, start]) => ({ no, start }));
  return {
    id: 'bang', title: 'Đề băng theo Part', kind: 'mock', scope: 'full', questions,
    exam: { layout: 'cbt', listening: { tapes: [
      { part: '1', audio: 'tai-lieu/de/part1.mp3', cues: cues([[1, 25], [2, 35], [3, 45]]) },
      { part: '2', audio: 'tai-lieu/de/part2.mp3', cues: cues([[7, 20], [8, 28]]) },
      { part: '3', audio: 'tai-lieu/de/part3.mp3', cues: cues([[32, 40], [33, 70], [34, 80], [35, 120]]) },
    ] } },
  };
}

// ---------- Câu băng đang đọc ----------
test('currentCue: mốc đang phát theo giây (sai số 0,05 s), mốc kế là điểm kết thúc, hết băng giữ mốc cuối; băng theo Part theo từng băng; không mốc → null', () => {
  const s = app();
  const ex = mockOf(s);
  const plan = X.listeningPlan(ex);
  assert.deepEqual(clone(X.currentCue(plan, 0)), { k: 0, no: 1, idx: 0, start: 0, end: 0.8 });
  assert.deepEqual(clone(X.currentCue(plan, 0.76)), { k: 1, no: 7, idx: 1, start: 0.8, end: 1.4 });
  assert.deepEqual(clone(X.currentCue(plan, 2.5)), { k: 3, no: 32, idx: 3, start: 2, end: 2.9 });
  assert.deepEqual(clone(X.currentCue(plan, 99)), { k: 4, no: 71, idx: 5, start: 2.9, end: null }, 'sau mốc cuối: câu cuối tới hết băng');
  assert.equal(X.currentCue(plan, 'x').no, 1, 'giây không phải số: đầu băng');
  const tp = X.listeningPlan(tapesExam());
  assert.equal(tp.kind, 'tapes');
  assert.equal(X.currentCue(tp, 10, 0), null, 'băng Part 1 còn đọc hướng dẫn (trước mốc đầu)');
  assert.deepEqual(clone(X.currentCue(tp, 30, 1)), { k: 1, no: 8, idx: 4, start: 28, end: null });
  assert.equal(X.currentCue(tp, 75, 2).no, 33);
  assert.equal(X.currentCue(tp, 75, 9), null, 'băng không có');
  assert.equal(X.currentCue(X.listeningPlan(listenOf(s)), 1), null, 'tệp theo câu, đoạn: không có mốc');
  assert.equal(X.currentCue({ kind: 'none', src: '', cues: [], entries: [] }, 1), null);
  assert.equal(X.currentCue(null, 1), null);
});

test('playingIdxs: màn ba câu chỉ một mốc → cả đoạn; mốc riêng từng câu → đúng câu đó; tệp theo câu, đoạn → mục đang phát (cả lúc nghỉ); hướng dẫn → không tô', () => {
  const s = app();
  const ex = mockOf(s);
  const plan = X.listeningPlan(ex);
  const nos = (e, list) => [...list].map((i) => X.items(e)[i].no); // mảng của ngữ cảnh này (deepEqual so cả nguyên mẫu)
  assert.deepEqual(nos(ex, X.playingIdxs(ex, plan, { i: 0, t: 1 })), [7]);
  assert.deepEqual(nos(ex, X.playingIdxs(ex, plan, { i: 0, t: 2.5 })), [32, 33], 'câu 32–33 cùng màn, một mốc: cả đoạn');
  // Thêm mốc riêng cho câu 33: tô đúng câu băng đang đọc
  const per = clone(ex);
  per.exam.listening.cues.splice(4, 0, { no: 33, start: 2.4 });
  const pp = X.listeningPlan(per);
  assert.deepEqual(nos(per, X.playingIdxs(per, pp, { i: 0, t: 2.1 })), [32]);
  assert.deepEqual(nos(per, X.playingIdxs(per, pp, { i: 0, t: 2.5 })), [33]);
  // Băng theo Part
  const te = tapesExam();
  const tp = X.listeningPlan(te);
  assert.deepEqual(nos(te, X.playingIdxs(te, tp, { i: 2, t: 75 })), [33], 'màn 32–34 có mốc từng câu');
  assert.deepEqual(nos(te, X.playingIdxs(te, tp, { i: 2, t: 130 })), [35, 36, 37], 'màn 35–37 một mốc');
  assert.deepEqual(clone(X.playingIdxs(te, tp, { i: 0, t: 3 })), [], 'băng đọc hướng dẫn');
  // Tệp theo câu, đoạn (bài mẫu nghe Part 1–4): mục i; lịch có băng hướng dẫn: mục hướng dẫn không tô
  const L = listenOf(s);
  const lp = X.listeningPlan(L);
  assert.equal(lp.kind, 'clips');
  const k3 = lp.entries.findIndex((e) => e.kind === 'passage');
  assert.deepEqual(nos(L, X.playingIdxs(L, lp, { i: k3, t: 0, gap: true })), [32, 33, 34], 'đang nghỉ sau đoạn: vẫn là các câu của đoạn');
  const withDir = { kind: 'clips', src: '', cues: [], entries: [{ kind: 'directions', part: '1', src: 'a.mp3', idxs: [], idx: 0, gapAfter: 0 }, ...lp.entries] };
  assert.deepEqual(clone(X.playingIdxs(L, withDir, { i: 0, t: 1 })), []);
  assert.deepEqual(nos(L, X.playingIdxs(L, withDir, { i: 1, t: 1 })), [1]);
  for (const bad of [null, undefined, 'x']) assert.deepEqual(clone(X.playingIdxs(ex, plan, bad)), [], String(bad));
  assert.deepEqual(clone(X.playingIdxs(ex, null, { i: 0, t: 1 })), []);
  assert.deepEqual(clone(X.playingIdxs(ex, { kind: 'none', cues: [], entries: [] }, { i: 0, t: 1 })), []);
});

/** Nạp trang thi; TA.__exam.attach(id) như người học vừa bấm "Vào phòng thi" / "Tiếp tục"; resultStats để kiểm tra ghi nhớ. */
function loadPage() {
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    inject: { 'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; }, detach() { ui.attached = false; }, resultStats };' },
  });
  const s = app(T);
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const render = (ex, query = {}) => String(page.render({ state: s, params: { id: ex.id }, query }));
  return { T, s, E: T.exam, render };
}

test('Trang thi: câu băng đang đọc được tô (data-playing) trên phiếu trả lời và màn ba câu; câu đang làm, luật Thi thật không đổi', () => {
  const { T, s, E, render } = loadPage();
  const ex = mockOf(s);
  // Phiếu trả lời: băng ở giây 1 (câu 7) trong khi con trỏ vẫn ở câu 1
  ex.examRun = E.setAudioAt(E.next(E.begin(ex, { now: Date.now() }), ex), { i: 0, t: 1 });
  T.__exam.attach(ex.id);
  let out = render(ex);
  assert.match(out, /class="exam-row is-current" data-row="q1" data-qgroup="q1" >/, 'câu đang làm giữ nguyên, không tô');
  assert.match(out, /class="exam-row" data-row="q7" data-qgroup="q7" data-playing>/);
  assert.equal((out.match(/data-playing/g) || []).length, 1);
  // Băng tới mốc câu 32 (màn 32–33 một mốc): tô cả đoạn
  ex.examRun = E.setAudioAt(ex.examRun, { i: 0, t: 2.2 });
  out = render(ex);
  assert.match(out, /data-row="q32" data-qgroup="q32" data-playing>/);
  assert.match(out, /data-row="q33" data-qgroup="q33" data-playing>/);
  // Đã sang Reading: không tô câu nghe nào
  ex.examRun = E.startReading(ex.examRun, ex, Date.now());
  assert.doesNotMatch(render(ex), /data-playing/);
  // Màn ba câu trên màn hình (băng theo Part, mốc riêng từng câu): tô đúng câu băng đang đọc
  const te = Object.assign(T.exercises.add(s, { title: 'Đề băng', kind: 'mock', scope: 'full' }), (({ id, ...rest }) => rest)(tapesExam()));
  let run = E.begin(te, { now: Date.now() });
  run = E.tapeFollow(run, te, E.listeningPlan(te), 2, 75);
  te.examRun = E.setAudioAt(run, { i: 2, t: 75 });
  T.__exam.attach(te.id);
  out = render(te);
  assert.match(text(out), /Câu 32–34/);
  assert.match(out, /<section class="exam-q" data-qgroup="q33" aria-labelledby="exam-q-q33" data-playing>/);
  assert.match(out, /<section class="exam-q" data-qgroup="q32" aria-labelledby="exam-q-q32" >/);
  // Thi thật: băng (vị trí lưu cũ) còn ở câu 7 mà màn đã ở câu 32: không tô, không lùi màn, không cho quay lại
  const back = E.setAudioAt(E.follow(E.begin(ex, { now: Date.now() }), ex, idx(ex, 32)), { i: 0, t: 1 });
  const screen = clone(ex);
  screen.id = 'man-hinh';
  delete screen.exam.paper;
  screen.questions.forEach((q) => { q.prompt = `Question ${q.no}`; });
  screen.examRun = back;
  s.exercises.push(screen);
  T.__exam.attach(screen.id);
  out = render(screen);
  assert.doesNotMatch(out, /data-playing/, 'câu 7 không ở màn đang hiện');
  assert.equal(E.items(screen)[screen.examRun.idx].no, 32);
  assert.equal(E.canPrev(screen.examRun, screen), false);
  assert.equal(E.follow(screen.examRun, screen, idx(screen, 7)), screen.examRun, 'mốc cũ không kéo màn lùi lại');
});

// ---------- Thời gian một lần thi ----------
test('timing: thời gian từng câu theo thứ tự chọn (đổi đáp án tính lần cuối), theo Part, câu lâu nhất, phần đọc so với 75 phút, câu trả lời phút cuối, câu bỏ trống', () => {
  const s = app();
  const ex = mockOf(s);
  const res = sit(s, ex, 0, {
    L: { q1: [1, 20], q7: [0, 50], q32: [3, 100], q33: [1, 110] },
    // câu 147 chọn lúc 10:00 rồi đổi lúc 74:30 (2 phút cuối); câu 131 chọn lúc 74:00
    R: { q101: [1, 30], q102: [0, 90], q147: [[1, 600], [2, 4470]], q131: [0, 4440] },
    end: 4480,
  });
  const t = X.timing(ex, res.attempt);
  assert.deepEqual(clone(t.perQuestion), { q1: 20, q7: 30, q32: 50, q33: 10, q101: 30, q102: 60, q131: 4350, q147: 30 });
  assert.deepEqual(clone(t.parts.map((p) => [p.part, p.section, p.answered, p.seconds, p.avg, p.longest.no, p.longest.seconds])), [
    ['1', 'listening', 1, 20, 20, 1, 20], ['2', 'listening', 1, 30, 30, 7, 30], ['3', 'listening', 2, 60, 30, 32, 50],
    ['5', 'reading', 2, 90, 45, 102, 60], ['6', 'reading', 1, 4350, 4350, 131, 4350], ['7', 'reading', 1, 30, 30, 147, 30],
  ]);
  assert.deepEqual(clone(t.listening), { seconds: READ });
  assert.deepEqual(clone(t.reading), { seconds: 4480, limit: 4500, left: 20, over: 0, auto: false });
  assert.deepEqual(clone(t.lastMinute), { window: 120, from: iso(READ + 4380), count: 2, correct: 2, wrong: 0, late: 0, nos: [131, 147] });
  assert.deepEqual(clone(t.blank), { count: 2, listening: 2, reading: 0, nos: [8, 71] });
  assert.equal(X.LAST_MINUTE, 120);
  // Hết giờ tự nộp: phần đọc đúng 75:00, câu chưa làm là câu bỏ trống
  const s2 = app();
  const ex2 = mockOf(s2);
  const r2 = sit(s2, ex2, 0, { R: { q101: [1, 30] }, end: 2 * 3600, auto: true });
  const t2 = X.timing(ex2, r2.attempt);
  assert.deepEqual(clone(t2.reading), { seconds: 4500, limit: 4500, left: 0, over: 0, auto: true });
  assert.deepEqual([t2.lastMinute.count, t2.blank.count, t2.blank.reading, clone(t2.blank.nos)], [0, 9, 3, [1, 7, 8, 32, 33, 71, 102, 131, 147]]);
  assert.deepEqual(clone(t2.perQuestion), { q101: 30 });
});

test('timing: Luyện không giới hạn → không có giới hạn, không có câu phút cuối; Luyện quá giờ → over, câu chọn sau giờ; đề chỉ Listening; lần làm từng câu → null', () => {
  const s = app();
  const ex = mockOf(s);
  const un = X.timing(ex, sit(s, ex, 0, { mode: 'luyen', untimed: true, R: { q101: [1, 30] }, end: 6000 }).attempt);
  assert.deepEqual(clone(un.reading), { seconds: 6000, limit: null, left: null, over: null, auto: false });
  assert.equal(un.lastMinute, null);
  const over = X.timing(ex, sit(s, ex, DAY, { mode: 'luyen', R: { q101: [1, 30], q102: [3, 4560] }, end: 4800 }).attempt);
  assert.deepEqual(clone(over.reading), { seconds: 4800, limit: 4500, left: 0, over: 300, auto: false });
  assert.deepEqual([over.lastMinute.count, over.lastMinute.late, clone(over.lastMinute.nos)], [1, 1, [102]]);
  // Đề chỉ có Listening (bài mẫu nghe Part 1–4, phạm vi L)
  const L = listenOf(s);
  let run = X.begin(L, { now: at(0) });
  run = X.answer(X.follow(run, L, 0), L, 'q1', 2, at(15));
  L.examRun = run;
  const tl = X.timing(L, X.finish(s, L, at(300)).attempt);
  assert.deepEqual([tl.reading, tl.lastMinute, clone(tl.listening), clone(tl.perQuestion)], [null, null, { seconds: 300 }, { q1: 15 }]);
  assert.equal(tl.blank.count, 4);
  // Không phải lần thi trong phòng thi: không có mốc giờ
  assert.equal(X.timing(ex, { at: iso(0), answers: { q1: { chosen: 1, correct: true } }, seconds: 60 }), null);
  assert.equal(X.timing(ex, null), null);
  assert.equal(X.timing(ex, { exam: {}, at: 'không phải ngày', answers: {} }), null);
});

// ---------- So với các lần thi trước ----------
test('compare: lần trước của cùng đề (câu đúng, điểm ước tính, từng Part), điểm thi thử theo thời gian (đề khác, điểm ghi tay, làm từng câu), chênh so với lần gần nhất', () => {
  const s = app();
  const ex = mockOf(s);
  // Đề khác chỉ ghi điểm tay (thi ở trung tâm), làm trước hai lần thi trên máy
  const paper = TA.exercises.add(s, { title: 'Đề ETS 2024 số 1', kind: 'mock', scope: 'full', status: 'done', date: '2026-10-05', doneAt: '2026-10-05', listening: 300, reading: 250 });
  const r1 = sit(s, ex, 0, { L: { q1: [1, 20], q7: [1, 50] }, R: { q101: [1, 30] }, end: 1800 });
  // Làm lại câu sai, ghi trên giấy: không phải lần thi
  ex.attempts.push({ at: iso(DAY), answers: { q7: { chosen: 0, correct: true } }, correct: 1, total: 1, retry: true });
  const r2 = sit(s, ex, 2 * DAY, { mode: 'luyen', L: { q1: [1, 20], q7: [0, 50], q8: [2, 60] }, R: { q101: [1, 30], q102: [3, 90] }, end: 1500 });
  assert.deepEqual([r1.attempt.correct, r2.attempt.correct], [2, 5]);
  const c = X.compare(s, ex, r2.attempt);
  assert.deepEqual(clone(c.same.map((x) => [x.mode, x.correct, x.total, x.score, x.current])), [['that', 2, 10, r1.estimate.total, false], ['luyen', 5, 10, r2.estimate.total, true]]);
  assert.equal(c.prevSame.at, r1.attempt.at);
  assert.deepEqual(clone(c.same.map((x) => x.examAt)), [0, 1], 'chỉ số trong examAttempts để mở đúng lần (?at=)');
  ex.attempts.push({ at: iso(3 * DAY), answers: { q1: { chosen: 1, correct: true } }, correct: 1, total: 1, seconds: 60 });
  assert.equal(X.compare(s, ex, r2.attempt).same[2].examAt, null, 'làm từng câu (#/quiz): không có ?at=');
  ex.attempts.pop();
  assert.deepEqual(clone(c.same[1].parts), { 1: { correct: 1, total: 1 }, 2: { correct: 2, total: 2 }, 3: { correct: 0, total: 2 }, 4: { correct: 0, total: 1 }, 5: { correct: 2, total: 2 }, 6: { correct: 0, total: 1 }, 7: { correct: 0, total: 1 } });
  assert.deepEqual(clone(c.deltaSame), {
    correct: 3, listening: r2.estimate.listening - r1.estimate.listening, reading: r2.estimate.reading - r1.estimate.reading,
    score: r2.estimate.total - r1.estimate.total, parts: { 1: 0, 2: 2, 3: 0, 4: 0, 5: 1, 6: 0, 7: 0 },
  });
  // Điểm thi thử theo thời gian: điểm ghi tay (05/10) → lần 1 (12/10) → lần 2 (14/10)
  assert.deepEqual(clone(c.timeline.map((x) => [x.exId, x.mode, x.day, x.total, x.current])), [
    [paper.id, 'tay', '2026-10-05', 550, false], [ex.id, 'that', TA.util.toISO(new Date(at(0))), r1.estimate.total, false],
    [ex.id, 'luyen', TA.util.toISO(new Date(at(2 * DAY))), r2.estimate.total, true],
  ]);
  assert.equal(c.prev.attempt, r1.attempt);
  assert.deepEqual(clone(c.delta), { listening: r2.estimate.listening - r1.estimate.listening, reading: r2.estimate.reading - r1.estimate.reading, total: r2.estimate.total - r1.estimate.total });
  // Lần đầu: chưa có lần trước của đề; mục liền trước trong dòng thời gian là đề ghi tay
  const c1 = X.compare(s, ex, r1.attempt);
  assert.deepEqual([c1.prevSame, c1.deltaSame, c1.prev.exId], [null, null, paper.id]);
  assert.equal(c1.delta.total, r1.estimate.total - 550);
  // Đáp án đổi sau lần 1 (số câu chấm khác nhau): không so số câu đúng, Part đổi số câu cũng không so
  r1.attempt.total = 9;
  delete r1.attempt.answers.q8;
  const cx = X.compare(s, ex, r2.attempt);
  assert.equal(cx.deltaSame.correct, null);
  // Lần thi không có điểm ước tính (tắt ước tính lúc nộp): không vào dòng thời gian, vẫn so được với mục trước
  s.settings.exam.showEstimate = false;
  const r3 = sit(s, ex, 3 * DAY, { L: { q1: [1, 20] }, end: 600 });
  assert.equal(r3.estimate, null);
  const c3 = X.compare(s, ex, r3.attempt);
  assert.equal(c3.timeline.some((x) => x.current), false);
  assert.deepEqual([c3.delta, c3.prev.attempt === r2.attempt, c3.deltaSame.score], [null, true, null]);
  // Bài có điểm (listening, reading) và có lần làm mang điểm ước tính: chỉ tính các lần làm, không thêm mục "ghi tay"
  assert.equal(X.scoreTimeline(s).filter((x) => x.exId === ex.id).length, 2);
  assert.deepEqual(clone(X.scoreTimeline({})), []);
  assert.deepEqual([X.estimateOf(null), X.estimateOf({ exam: { listening: null, reading: 5 } })], [null, null]);
  assert.deepEqual(clone(X.estimateOf({ estimate: { listening: 300, reading: 200 } })), { listening: 300, reading: 200 });
});

test('Màn kết quả: thẻ Thời gian (phần đọc, phút cuối, bỏ trống, theo Part), So với lần trước (từng Part), Điểm thi thử theo thời gian; tắt ước tính thì không có điểm; tính một lần rồi ghi nhớ', () => {
  const { T, s, E, render } = loadPage();
  const ex = mockOf(s);
  const r1 = sit(s, ex, 0, { L: { q1: [1, 20], q7: [1, 50] }, R: { q101: [1, 30] }, end: 1800 }, E);
  const r2 = sit(s, ex, 2 * DAY, {
    L: { q1: [1, 20], q7: [0, 50], q32: [3, 100], q33: [1, 110] },
    R: { q101: [1, 30], q102: [0, 90], q147: [[1, 600], [2, 4470]], q131: [0, 4440] }, end: 4480,
  }, E);
  let out = text(render(ex, { view: 'result' }));
  assert.match(out, /Thời gian theo lúc chọn đáp án Phần đọc: 74:40 \/ 75:00 · còn dư 20 giây\. Phần nghe: 40:00 \(tính cả lúc rời phòng thi\)\./);
  assert.match(out, /Câu trả lời phút cuối \(chọn hoặc đổi trong 2 phút cuối phần đọc\): 2 · 2 đúng, 0 sai · câu 131, 147\./);
  assert.match(out, /Câu bỏ trống: 2 \(Listening 2, Reading 0\) · câu 8, 71 · xem lại/);
  assert.match(out, /Part 6 chiếm 97% thời gian phần đọc \(trung bình 72 phút 30 giây mỗi câu\)\./);
  assert.match(out, /Part Câu TB\/câu Lâu nhất % giờ Part 5 2 0:45 câu 102 · 1:00 2% Part 6 1 72:30 câu 131 · 72:30 97% Part 7 1 0:30 câu 147 · 0:30 1%/);
  assert.match(out, /Phần nghe chạy theo băng nên không chia theo câu/);
  const d = r2.estimate.total - r1.estimate.total;
  const day1 = TA.util.fmtDate(TA.util.toISO(new Date(at(0))), 'numeric');
  assert.match(out, new RegExp(`So với lần trước 2 lần làm đề này Lần trước \\(${day1}, Thi thật\\): 2/10 câu đúng → lần này 6/10 \\(\\+4 câu\\)\\.`));
  assert.match(out, new RegExp(`Điểm ước tính ${r1.estimate.total} → ${r2.estimate.total} \\(\\+${d}\\): Listening \\+${r2.estimate.listening - r1.estimate.listening}, Reading \\+${r2.estimate.reading - r1.estimate.reading}\\.`));
  assert.match(out, /Part Lần trước Lần này Chênh Part 1 1\/1 1\/1 \+0 Part 2 0\/2 1\/2 \+1 Part 3 0\/2 1\/2 \+1/);
  assert.match(out, /Mọi lần làm đề này Ngày Cách làm Đúng Điểm Phút/);
  assert.match(out, new RegExp(`Điểm thi thử theo thời gian điểm ước tính · 2 lần So với lần thi thử gần nhất trước đó \\(Đề thi thử mẫu \\(10 câu, phiếu trả lời\\), ${day1}\\): tổng \\+${d}`));
  const html = render(ex, { view: 'result' });
  assert.match(html, /data-chart="exam-history"/);
  assert.match(html, /<tr class="is-current" aria-current="true">/);
  // Mọi lần làm đề này: ngày của lần khác mở kết quả lần đó; lần đang xem không là liên kết
  assert.match(html, new RegExp(`<td class="nowrap"><a href="#/exam/${ex.id}\\?view=result&(amp;)?at=0">`));
  assert.doesNotMatch(html, new RegExp(`view=result&(amp;)?at=1"`), 'không tự trỏ về lần đang xem');
  assert.match(text(html), /Bấm ngày để mở lần làm đó/);
  // Mở lần đầu khi đã có lần sau: chỉ về bảng, không khuyên "làm lại sau vài ngày"
  const first = text(render(ex, { view: 'result', at: '0' }));
  assert.match(first, /Đây là lần đầu bạn làm đề này\. Các lần sau ở bảng "Mọi lần làm đề này" bên dưới/);
  assert.doesNotMatch(first, /Làm lại sau vài ngày/);
  assert.match(html, /<span class="chip chip--accent">lần này<\/span>/);
  assert.match(html, new RegExp(`<b>${r2.estimate.total}</b><span class="exam-lr-inline">L ${r2.estimate.listening} · R ${r2.estimate.reading}</span>`), 'màn hẹp: L, R dưới tổng');
  // Ghi nhớ: cùng dữ liệu → cùng kết quả; có lần làm mới → tính lại
  const st = T.__exam.resultStats(s, ex, r2.attempt);
  assert.equal(T.__exam.resultStats(s, ex, r2.attempt), st);
  assert.equal(st.timing.reading.seconds, 4480);
  ex.attempts.push({ at: iso(3 * DAY), answers: {}, correct: null, total: 0, retry: true });
  assert.notEqual(T.__exam.resultStats(s, ex, r2.attempt), st);
  // Tắt ước tính: không còn chữ "ước tính", không có cột điểm, không có dòng thời gian điểm
  s.settings.exam.showEstimate = false;
  const html2 = render(ex, { view: 'result' });
  out = text(html2);
  assert.doesNotMatch(out, /ước tính/);
  assert.doesNotMatch(html2, /data-chart="exam-history"/);
  assert.match(out, /Mọi lần làm đề này Ngày Cách làm Đúng Phút/);
  assert.match(out, /2\/10 câu đúng → lần này 6\/10 \(\+4 câu\)/);
  // Lần đầu làm đề: lời nhắc làm lại sau vài ngày, không có bảng so sánh
  const { s: s1, E: E1, render: render1 } = loadPage();
  const e1 = mockOf(s1);
  sit(s1, e1, 0, { R: { q101: [1, 30] }, end: 600 }, E1);
  out = text(render1(e1, { view: 'result' }));
  assert.match(out, /So với lần trước Đây là lần đầu bạn làm đề này\. Làm lại sau vài ngày/);
  assert.doesNotMatch(out, /Điểm thi thử theo thời gian/, 'chỉ một lần thi: chưa có gì để so');
});

// ---------- Đường mở bài dùng chung ----------
test('routeFor: đề thi thử (có câu hỏi) → phòng thi; bài khác có câu hỏi → làm từng câu; không có câu hỏi → null', () => {
  const s = app();
  const mock = mockOf(s);
  assert.equal(X.routeFor(mock), `/exam/${mock.id}`);
  assert.equal(X.examFirst(mock), true);
  const L = listenOf(s);
  assert.deepEqual([X.routeFor(L), X.examFirst(L), X.applicable(L)], [`/quiz/${L.id}`, false, true], 'bài Listening: phòng thi là nút phụ');
  const p5 = s.exercises.find((e) => e.scope === '5' && (e.questions || []).length);
  assert.equal(X.routeFor(p5), `/quiz/${p5.id}`);
  const typed = { id: 'm1', kind: 'mock', scope: 'full', questions: [{ id: 'a', no: 101, prompt: 'x', options: ['a', 'b', 'c', 'd'] }] };
  assert.equal(X.routeFor(typed), '/exam/m1', 'đề thi thử có câu hỏi mà không có khối exam: vẫn vào phòng thi');
  assert.equal(X.routeFor({ id: 'm2', kind: 'mock', scope: 'full', listening: 300, reading: 250 }), null, 'đề chỉ ghi điểm');
  assert.equal(X.routeFor({ id: 'm3', kind: 'mock', questions: [{ no: 1 }] }), '/quiz/m3', 'câu không có id: không làm được trong phòng thi');
  for (const bad of [null, undefined, {}, { id: '', questions: [{ id: 'a' }] }]) assert.equal(X.routeFor(bad), null);
  assert.equal(X.examFirst(null), false);
});

test('Mở bài ở trang chủ, Ctrl K, Sổ lỗi sai, trang Bài tập, tab Bài tập của buổi, bảng kết quả của bài: đề thi thử → #/exam, bài khác → #/quiz', () => {
  const T = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/dashboard.js', 'js/features/mistakes.js',
    'js/features/practice.js', 'js/features/session/exercises.js', 'js/features/palette.js'], {
    inject: { 'js/features/palette.js': '  TA.__palette = { dynamicItems };' },
  });
  const s = app(T);
  T.store.get = () => s;
  const mock = mockOf(s);
  const p5 = s.exercises.find((e) => e.scope === '5' && (e.questions || []).length);
  const typed = T.exercises.add(s, { title: 'Ghi tay', kind: 'homework', scope: '5', status: 'todo' });
  // Trang chủ: bài chưa làm đầu tiên
  const hero = T.registry.widgets().find((w) => w.id === 'hero');
  const today = '2026-10-12';
  for (const e of s.exercises) e.dueDate = '2026-12-31';
  mock.dueDate = '2026-10-01';
  let out = String(hero.render({ state: s, today }));
  assert.match(out, new RegExp(`<a class="btn btn--sm" href="#/exam/${mock.id}">Vào phòng thi</a>`));
  mock.dueDate = '2026-12-31';
  p5.dueDate = '2026-10-01';
  out = String(hero.render({ state: s, today }));
  assert.match(out, new RegExp(`<a class="btn btn--sm" href="#/quiz/${p5.id}">Làm bài</a>`));
  p5.dueDate = '2026-12-31';
  typed.dueDate = '2026-10-01';
  assert.match(String(hero.render({ state: s, today })), /<a class="btn btn--sm" href="#\/de-sach\?tab=bai&amp;status=todo">Xem<\/a>/);
  // Ctrl K
  const nav = [], opened = [];
  T.router = { navigate: (p) => nav.push(p) };
  T.forms.exercise = (o) => opened.push(o.ex.id);
  const items = T.__palette.dynamicItems('a');
  const run = (ex) => items.find((x) => x.group === 'Bài tập' && x.label === ex.title).run();
  run(mock); run(p5); run(typed);
  assert.deepEqual(nav, [`/exam/${mock.id}`, `/quiz/${p5.id}`]);
  assert.deepEqual(opened, [typed.id], 'bài ghi tay: mở bảng kết quả');
  assert.equal(items.find((x) => x.label === mock.title).icon, 'clock');
  // Sổ lỗi sai: lỗi của đề thi thử và của bài Part 5
  mock.examRun = T.exam.begin(mock, { now: at(0) });
  T.exam.finish(s, mock, at(600));
  T.exercises.applyMistakes(s, p5, { [p5.questions[0].id]: { chosen: (T.exercises.keyIdx(p5.questions[0]) + 1) % 4, correct: false } });
  out = String(T.registry.pages().find((p) => p.id === 'mistakes').render({ state: s, query: { view: 'all', n: '200' } }));
  // Đề thi thử: "Mở bài" mở màn xem lại của lần thi có lỗi đó, cuộn tới đúng câu
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?view=review&amp;at=0#q-[\\w-]+">`));
  assert.match(out, new RegExp(`href="#/quiz/${p5.id}">`));
  assert.doesNotMatch(out, new RegExp(`#/quiz/${mock.id}`));
  // Trang Bài tập, tab Bài tập: phòng thi là nút chính của đề thi thử (TA.exam.examFirst), "Làm" từng câu vẫn còn
  out = String(T.registry.pages().find((p) => p.id === 'practice').render({ state: s, query: {} }));
  assert.ok(out.includes(`href="#/exam/${mock.id}?mode=that"`), 'tab Đề thi: thẻ đề có nút Thi thật');
  // Tab Bài tập buổi học: đề thi thử ở tab Đề thi, không lặp lại; bài Part 5 vẫn có "Làm" từng câu
  out = String(T.registry.pages().find((p) => p.id === 'practice').render({ state: s, query: { tab: 'bai' } }));
  assert.ok(!out.includes(`#/exam/${mock.id}`));
  assert.ok(out.includes(`href="#/quiz/${p5.id}" data-stop>`));
  const sec = T.registry.sessionSections().find((x) => x.id === 'exercises');
  out = String(sec.render({ state: s, session: s.sessions.find((x) => x.id === mock.sessionId), today }));
  assert.ok(out.includes(`<a class="btn btn--sm btn--primary" href="#/exam/${mock.id}">`));
  // Bảng "Bài tập & kết quả" (TA.forms.exercise thật, ngữ cảnh mới vì ở trên đã thay bằng bản giả): nút ở chân bảng
  const panels = [];
  const T2 = load(['js/features/shared/views.js', 'js/features/shared/forms.js']);
  const s2 = app(T2);
  T2.store.get = () => s2;
  T2.ui = { panel: (o) => panels.push(o) };
  T2.forms.exercise({ ex: mockOf(s2) });
  T2.forms.exercise({ ex: s2.exercises.find((e) => e.scope === '5' && (e.questions || []).length) });
  T2.forms.exercise({ ex: T2.exercises.add(s2, { title: 'Ghi tay', kind: 'homework' }) });
  assert.match(String(panels[0].foot), new RegExp(`href="#/exam/${mockOf(s2).id}" data-close>.*Vào phòng thi</a>`));
  assert.match(String(panels[1].foot), /href="#\/quiz\/[^"]+" data-close>.*Làm bài<\/a>/);
  assert.doesNotMatch(String(panels[2].foot), /href="#\/(quiz|exam)\//);
  // Thông báo đáp án mới (app.js) và ba trang không còn tự dựng đường #/quiz
  assert.ok(read('js/app.js').includes('TA.exam.routeFor(ex)'));
  for (const f of ['js/features/dashboard.js', 'js/features/palette.js', 'js/features/mistakes.js']) {
    assert.ok(read(f).includes('TA.exam.routeFor('), f);
    assert.ok(!read(f).includes('quiz/'), `${f} không tự dựng đường #/quiz`);
  }
});

// ---------- Làm đề thi thử từng câu (#/quiz) ----------
/** Nạp quiz.js (kho giả, không DOM) và mở các hàm nội bộ. */
function loadQuiz() {
  const T = load(['js/features/shared/views.js', 'js/features/quiz.js'], {
    inject: { 'js/features/quiz.js': '  TA.__quiz = { begin, finish, regrade, get quiz() { return quiz; } };' },
  });
  const s = app(T);
  T.store.get = () => s;
  T.store.update = (fn) => fn(s);
  T.ui = { toast() {}, announce() {} };
  const page = T.registry.pages().find((p) => p.id === 'quiz');
  return { T, s, Q: T.__quiz, page };
}
/** Một lượt làm từng câu: pick(qid) → lựa chọn (null: giữ đúng khoá), chấm theo đáp án hiện tại như check(). */
function playQuiz(T, Q, ex, pick = () => null, opts = {}) {
  assert.notEqual(Q.begin(ex, opts), false);
  for (const qid of Q.quiz.order) {
    const q = ex.questions.find((x) => x.id === qid);
    const chosen = pick(qid) ?? T.exercises.keyIdx(q);
    Q.quiz.answers[qid] = { chosen, confident: false, correct: T.exercises.gradeOf(q, chosen) };
  }
  Q.finish();
  return ex.attempts[ex.attempts.length - 1];
}

test('Làm đề thi thử từng câu: điểm ước tính vào lần làm (estimate) và vào bài (Tiến độ, dòng thời gian); làm lại câu sai, bài không phải đề thi thử, tắt ước tính: không ghi', () => {
  const { T, s, Q, page } = loadQuiz();
  const ex = mockOf(s);
  const a = playQuiz(T, Q, ex, (qid) => (qid === 'q101' ? 0 : null)); // sai câu 101: L 6/6 → 495, R 3/4 → thang 100: 75 → 410
  assert.deepEqual(clone(a.estimate), { listening: 495, reading: 410, table: 'pltmax-2024', proportional: true });
  assert.deepEqual([ex.listening, ex.reading, T.exercises.mockTotal(ex), ex.status], [495, 410, 905, 'done']);
  assert.equal(a.exam, undefined, 'lần làm từng câu không phải lần thi trong phòng thi');
  assert.equal(T.exam.lastAttempt(ex), null);
  assert.equal(T.exam.timing(ex, a), null);
  assert.deepEqual(clone(T.exercises.mocks(s).map((m) => [m.id, m.listening, m.reading])), [[ex.id, 495, 410]]);
  assert.deepEqual(clone(T.exam.scoreTimeline(s).map((x) => [x.mode, x.total])), [['quiz', 905]]);
  const done = text(page.render({ state: s, params: { id: ex.id }, query: {} }));
  assert.match(done, /Điểm quy đổi ước tính 905: Listening 495 · Reading 410/);
  // Làm lại câu sai: không đổi điểm của bài, lần làm lại không có điểm
  const retry = playQuiz(T, Q, ex, () => null, { retry: true });
  assert.deepEqual([retry.retry, retry.estimate, ex.listening, ex.reading], [true, undefined, 495, 410]);
  // Chấm lại theo đáp án mới: khoá câu 101 đổi thành A (đúng lựa chọn đã chọn) → điểm ước tính tính lại
  ex.questions.find((q) => q.id === 'q101').answer = 'A';
  const main = Q.regrade(ex.id);
  assert.equal(main, a);
  assert.deepEqual([a.correct, a.estimate.reading, ex.reading, T.exercises.mockTotal(ex)], [10, 495, 495, 990]);
  // Bài không phải đề thi thử (cả đề, kind lớp học): không ghi điểm
  const cls = T.exercises.add(s, { title: 'Bài cả đề trên lớp', kind: 'class', scope: 'full' });
  cls.questions = clone(ex.questions);
  const c = playQuiz(T, Q, cls);
  assert.deepEqual([c.estimate, cls.listening, cls.reading], [undefined, null, null]);
  // Tắt ước tính: không ghi
  const { T: T2, s: s2, Q: Q2 } = loadQuiz();
  s2.settings.exam.showEstimate = false;
  const ex2 = mockOf(s2);
  const a2 = playQuiz(T2, Q2, ex2);
  assert.deepEqual([a2.estimate, ex2.listening, ex2.reading], [undefined, null, null]);
  // Đề chỉ có Listening làm từng câu: không có tổng 10–990
  const { T: T3, s: s3, Q: Q3 } = loadQuiz();
  const L = listenOf(s3);
  L.kind = 'mock';
  const a3 = playQuiz(T3, Q3, L);
  assert.deepEqual([a3.estimate, L.listening, L.reading], [undefined, null, null]);
});

test('Đề thi thử làm từng câu rồi vào phòng thi: so sánh gồm cả lần làm từng câu; chấm lại khi lần làm chính là lần thi vẫn như cũ', () => {
  const { T, s, Q } = loadQuiz();
  const ex = mockOf(s);
  const q = playQuiz(T, Q, ex, (qid) => (qid === 'q1' ? 0 : null));
  const r = sit(s, ex, 0, { L: { q1: [1, 20] }, end: 600 }, T.exam);
  // Lần thi sau lần làm từng câu (đồng hồ giả trước "hôm nay" của lần làm từng câu): so theo thứ tự trong attempts
  const c = T.exam.compare(s, ex, r.attempt);
  assert.deepEqual(clone(c.same.map((x) => [x.mode, x.current])), [['quiz', false], ['that', true]]);
  assert.equal(c.prevSame.correct, q.correct);
  assert.ok(T.exam.estimateOf(q) && T.exam.estimateOf(r.attempt));
  assert.equal(T.exam.rescore(s, ex), true, 'lần làm chính là lần thi trong phòng thi');
  assert.deepEqual([r.attempt.exam.listening, ex.listening], [r.estimate.listening, r.estimate.listening]);
});

test('Trang chủ: chế độ máy chủ không hiện nhắc sao lưu trình duyệt; chỉ có chép chính tả vẫn không coi là sổ trống', () => {
  const T = load(['js/domain/backup.js', 'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/dashboard.js']);
  const home = T.registry.pages().find((p) => p.id === 'home');
  const s = T.store.defaults();
  for (let i = 0; i < 10; i++) T.vocab.add(s, { word: `word${i}`, meaning: `nghia ${i}`, date: '2026-10-01' });

  // localStorage (không có mode === 'server'): phải nhắc sao lưu khi >= 10 mục và chưa sao lưu
  T.storage.mode = 'localStorage';
  const localHtml = String(home.render({ state: s }));
  assert.match(localHtml, /Bạn chưa sao lưu lần nào/);

  // Chế độ máy chủ SQLite: không hiện cảnh báo "nằm trong trình duyệt"
  T.storage.mode = 'server';
  const serverHtml = String(home.render({ state: s }));
  assert.doesNotMatch(serverHtml, /Bạn chưa sao lưu lần nào/);
  assert.doesNotMatch(serverHtml, /nằm trong trình duyệt/);

  // Sổ chỉ có 1 bài chép chính tả: không hiện màn chào trống
  const onlyDict = T.store.defaults();
  T.dictations.add(onlyDict, { title: 'Nghe 1', media: { path: 'tai-lieu/b1/a.mp3' }, segments: [{ start: 0, end: 1, text: 'Hello' }] });
  const dictHtml = String(home.render({ state: onlyDict }));
  assert.doesNotMatch(dictHtml, /Xem thử với dữ liệu mẫu/);
});

test('Đề phiếu trả lời mở "Làm từng câu": mỗi câu trống có dòng nhắc câu nằm ở đâu (đề in thì có liên kết), nút ở màn giới thiệu nói rõ', () => {
  const T = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/quiz.js', 'js/features/exam.js']);
  const s = app(T);
  T.store.get = () => s;
  T.store.update = (fn) => fn(s);
  const bare = (n) => Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, no: 101 + i, part: 5, answer: 'A' }));
  const ets = { id: 'ets1', title: 'ETS Test 1', kind: 'mock', scope: 'R', questions: bare(3) };
  s.exercises.push(ets);
  assert.equal(T.exam.isAnswerSheet(ets), true);

  const examPage = T.registry.pages().find((p) => p.id === 'exam');
  const intro = String(examPage.render({ state: s, params: { id: 'ets1' }, query: {}, path: '/exam/ets1' }));
  assert.match(intro, /href="#\/quiz\/ets1">Chấm từng câu \(đọc câu trong sách\)</);

  const quizPage = T.registry.pages().find((p) => p.id === 'quiz');
  const ctx = { state: s, params: { id: 'ets1' }, query: {} };
  // Bắt đầu lượt làm như bấm nút Bắt đầu
  const form = { predicted: { value: '' }, addEventListener(t, fn) { if (t === 'submit') this.submit = fn; } };
  const root = { querySelector: (sel) => (sel === '[data-start]' ? form : null), querySelectorAll: () => [] };
  quizPage.mount(root, { ...ctx, guard() {}, cleanup() {}, on() {}, rerender() {}, setQuery() {} });
  form.submit({ preventDefault() {} });
  const q1 = String(quizPage.render(ctx));
  assert.match(q1, /data-sheet-hint/);
  assert.match(text(q1), /Câu 101 nằm trong sách hoặc đề của bạn/);

  const typed = s.exercises.find((e) => (e.questions || []).some((q) => q.prompt));
  if (typed) {
    const c2 = { state: s, params: { id: typed.id }, query: {} };
    quizPage.mount(root, { ...c2, guard() {}, cleanup() {}, on() {}, rerender() {}, setQuery() {} });
    form.submit({ preventDefault() {} });
    const html2 = String(quizPage.render(c2));
    if (/q-prompt/.test(html2)) assert.doesNotMatch(html2, /data-sheet-hint/, 'câu có chữ không hiện dòng nhắc');
  }
});
