/**
 * Băng theo Part (`exam.listening.tapes`, docs/luu-tru/ke-hoach-v3.md §C2): lịch phát TA.exam.listeningPlan, tự chuyển màn theo mốc từng
 * băng (tapeFollow), tải lại giữa băng, nghe lại khi xem lại (Luyện); trình phát nối băng liền nhau; trang thi hiện đúng cách nghe;
 * schema và validator (mỗi Part tối đa một băng, mốc tăng dần, câu thuộc đúng Part, tệp có thật, quy ước directions-N);
 * hai dạng cũ (một tệp liền, tệp theo câu) không đổi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { REAL_ROOT, tmpProject, libAt, silentWav, readJSON } from './mock-env.mjs';

const read = (f) => fs.readFileSync(path.join(REAL_ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

/** Âm thanh giả: ghi lại thao tác để kiểm tra trình phát nối băng; fire('ended') như hết một băng. */
class FakeAudio {
  constructor() { this.handlers = {}; this.attrs = {}; this.paused = true; this.currentTime = 0; this.volume = 1; this.plays = 0; FakeAudio.made.push(this); }
  addEventListener(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src ?? ''; }
  play() { this.paused = false; this.plays += 1; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  fire(ev) { for (const fn of this.handlers[ev] || []) fn(); }
}
FakeAudio.made = [];

function load(extra = [], { inject = null } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    Audio: FakeAudio, localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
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
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const sec = (n) => T0 + n * 1000;

// Đề mẫu: Part 1 (6 câu), Part 2 (4), Part 3 (6: hai màn 32–34, 35–37), Part 4 (3), Part 5 (2); phiếu trả lời (có exam.paper)
const NOS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 32, 33, 34, 35, 36, 37, 71, 72, 73, 101, 102];
const questions = () => NOS.map((no) => {
  const part = TA.toeic.partOfNo(no);
  return { id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu' };
});
const cues = (list) => list.map(([no, start]) => ({ no, start }));
const TAPES = () => [
  { part: '1', audio: 'tai-lieu/de/part1.mp3', cues: cues([[1, 25], [2, 35], [3, 45], [4, 55], [5, 65], [6, 75]]) },
  { part: '2', audio: 'tai-lieu/de/part2.mp3', cues: cues([[7, 20], [8, 28], [9, 36], [10, 44]]) },
  { part: '3', audio: 'tai-lieu/de/part3.mp3', cues: cues([[32, 40], [35, 120]]) },
  { part: '4', audio: 'tai-lieu/de/part4.mp3', cues: cues([[71, 35]]) },
];
const examOf = (tapes = TAPES(), { paper = 'tai-lieu/de/de.pdf', prompts = false, id = 'de' } = {}) => ({
  id, title: 'Đề băng theo Part', kind: 'mock', scope: 'full',
  questions: questions().map((q) => (prompts ? { ...q, prompt: `Câu ${q.no}?`, ...(q.part === '1' || q.part === '2' ? {} : { options: ['a', 'b', 'c', 'd'] }) } : q)),
  exam: { layout: 'cbt', listening: { tapes }, ...(paper ? { paper } : {}) },
});
const idxOf = (ex, no) => X.items(ex).find((x) => x.no === no).idx;
const noAt = (ex, run) => X.items(ex)[run.idx].no;

// ---------- Lịch phát ----------
test('Lịch phát băng theo Part: nối tiếp theo thứ tự Part, không nghỉ giữa băng, mốc theo từng băng; băng sai bị bỏ', () => {
  const ex = examOf();
  const plan = X.listeningPlan(ex);
  assert.equal(plan.kind, 'tapes');
  assert.deepEqual(clone(plan.entries.map((e) => [e.kind, e.part, e.src, e.gapAfter, e.idxs.length])), [
    ['tape', '1', 'tai-lieu/de/part1.mp3', 0, 6], ['tape', '2', 'tai-lieu/de/part2.mp3', 0, 4],
    ['tape', '3', 'tai-lieu/de/part3.mp3', 0, 6], ['tape', '4', 'tai-lieu/de/part4.mp3', 0, 3],
  ]);
  assert.deepEqual(clone(plan.entries[2].cues), [{ no: 32, start: 40, idx: idxOf(ex, 32) }, { no: 35, start: 120, idx: idxOf(ex, 35) }]);
  assert.equal(plan.entries[1].idx, idxOf(ex, 7), 'idx của mục là câu đầu của Part');
  assert.equal(X.audioDriven(plan), true);
  assert.deepEqual(clone(X.cuesOf(plan, 1).map((c) => c.no)), [7, 8, 9, 10]);
  assert.deepEqual(clone(X.cuesOf(plan, 9)), [], 'băng không có');
  // Thứ tự theo Part dù khai báo lộn xộn; Part trùng (bản sau), Part lạ, đường dẫn lạ, Part không có câu: bị bỏ
  const messy = [TAPES()[3], TAPES()[0], { part: '1', audio: 'tai-lieu/de/part1-lai.mp3' }, { part: '5', audio: 'tai-lieu/de/part5.mp3' },
    { part: '2', audio: 'javascript:alert(1).mp3' }, { part: '3', audio: '../x.mp3' }, TAPES()[1]];
  assert.deepEqual(clone(X.listeningPlan(examOf(messy)).entries.map((e) => [e.part, e.src])), [
    ['1', 'tai-lieu/de/part1.mp3'], ['2', 'tai-lieu/de/part2.mp3'], ['4', 'tai-lieu/de/part4.mp3'],
  ]);
  const noP4 = examOf(TAPES());
  noP4.questions = noP4.questions.filter((q) => q.part !== '4');
  assert.deepEqual(clone(X.listeningPlan(noP4).entries.map((e) => e.part)), ['1', '2', '3'], 'Part 4 không có câu nào: bỏ băng');
  // Mốc của câu thuộc Part khác, câu không có trong đề, giây sai: bị bỏ; xếp theo giây
  const odd = [{ part: '2', audio: 'tai-lieu/de/part2.mp3', cues: [{ no: 9, start: 30 }, { no: 7, start: 10 }, { no: 32, start: 12 }, { no: 99, start: 13 }, { no: 8, start: -1 }] }];
  assert.deepEqual(clone(X.listeningPlan(examOf(odd)).entries[0].cues.map((c) => [c.no, c.start])), [[7, 10], [9, 30]]);
  // Băng nào cũng có mốc mới tự chuyển màn; thiếu mốc ở một băng thì người học bấm Next
  const half = TAPES();
  delete half[2].cues;
  assert.equal(X.audioDriven(X.listeningPlan(examOf(half))), false);
  assert.equal(X.audioDriven(X.listeningPlan(examOf(TAPES().map(({ cues: _c, ...t }) => t)))), false);
  // Không có hoặc rỗng: như chưa có băng; tệp liền mạch và tệp theo câu vẫn như cũ
  assert.equal(X.listeningPlan(examOf([])).kind, 'none');
  const single = examOf();
  single.exam.listening = { audio: 'tai-lieu/de/nghe.mp3', cues: cues([[1, 5], [7, 60]]) };
  assert.equal(X.listeningPlan(single).kind, 'track');
  assert.deepEqual(clone(X.cuesOf(X.listeningPlan(single)).map((c) => c.no)), [1, 7]);
  const clips = examOf();
  delete clips.exam.listening;
  clips.questions[0].audio = 'tai-lieu/de/q1.mp3';
  assert.equal(X.listeningPlan(clips).kind, 'clips');
  // cueIndexAt theo từng băng (sai số 0,05 s như một tệp liền)
  assert.deepEqual([X.cueIndexAt(plan, 0, 1), X.cueIndexAt(plan, 19.96, 1), X.cueIndexAt(plan, 30, 1), X.cueIndexAt(plan, 99, 1)], [-1, 0, 1, 3]);
  assert.equal(X.cueIndexAt(plan, 5, 7), -1, 'băng không có');
});

test('Băng theo Part: băng mới bắt đầu hiện Directions của Part, tới mốc hiện câu, băng không có mốc không tự đổi màn', () => {
  const ex = examOf(TAPES(), { prompts: true, paper: '' }); // đề trên màn hình
  const plan = X.listeningPlan(ex);
  let run = X.begin(ex, { now: T0 });
  assert.deepEqual([run.phase, run.part], ['directions', '1']);
  // Băng 1 bắt đầu: đã ở Directions Part 1, giữ nguyên; trước mốc đầu (25 s) vẫn Directions; tới mốc: câu 1
  assert.equal(X.tapeFollow(run, ex, plan, 0, 0, { start: true }), run);
  assert.equal(X.tapeFollow(run, ex, plan, 0, 24, {}), run);
  run = X.tapeFollow(run, ex, plan, 0, 25, {});
  assert.deepEqual([run.phase, noAt(ex, run)], ['listening', 1]);
  assert.equal(X.tapeFollow(run, ex, plan, 0, 26), run, 'cùng màn: không đổi');
  run = X.tapeFollow(run, ex, plan, 0, 66, {});
  assert.equal(noAt(ex, run), 5);
  // Hết băng 1, băng 2 bắt đầu: Directions Part 2 (băng đọc hướng dẫn 20 s đầu), rồi câu 7
  run = X.tapeFollow(run, ex, plan, 1, 0, { start: true });
  assert.deepEqual([run.phase, run.part, noAt(ex, run)], ['directions', '2', 7]);
  assert.equal(X.tapeFollow(run, ex, plan, 1, 10, {}), run, 'đang đọc hướng dẫn: giữ màn Directions');
  run = X.tapeFollow(run, ex, plan, 1, 20, {});
  assert.deepEqual([run.phase, run.part, noAt(ex, run)], ['listening', '2', 7]);
  // Thi thật không lùi: mốc cũ của băng trước không kéo màn lùi
  assert.equal(X.tapeFollow(run, ex, plan, 0, 30, {}), run);
  // Băng có mốc đầu ở giây 0: vào thẳng câu đầu, không qua Directions
  const early = TAPES();
  early[1].cues[0].start = 0;
  const p2 = X.listeningPlan(examOf(early, { prompts: true, paper: '' }));
  const afterP1 = X.tapeFollow(X.begin(ex, { now: T0 }), ex, p2, 0, 70, {});
  const direct = X.tapeFollow(afterP1, ex, p2, 1, 0, { start: true });
  assert.deepEqual([direct.phase, noAt(ex, direct)], ['listening', 7]);
  // Giữa băng mà màn còn ở Part trước (tải lại, lưu trễ): về Directions của Part này
  const lag = X.tapeFollow(afterP1, ex, plan, 1, 5, {});
  assert.deepEqual([lag.phase, lag.part], ['directions', '2']);
  // Băng không có mốc: không tự đổi màn
  const bare = TAPES();
  delete bare[1].cues;
  const pb = X.listeningPlan(examOf(bare, { prompts: true, paper: '' }));
  assert.equal(X.tapeFollow(afterP1, ex, pb, 1, 0, { start: true }), afterP1);
  assert.equal(X.tapeFollow(afterP1, ex, pb, 1, 50, {}), afterP1);
  // Không phải lịch theo Part, hoặc băng lạ: không đổi
  assert.equal(X.tapeFollow(afterP1, ex, X.listeningPlan(Object.assign(examOf(), { exam: { listening: { audio: 'tai-lieu/de/a.mp3' } } })), 0, 5), afterP1);
  assert.equal(X.tapeFollow(afterP1, ex, plan, 9, 5), afterP1);
  assert.equal(X.tapeFollow(null, ex, plan, 0, 5), null);
});

test('Cả phần nghe theo băng: đi hết 4 băng đúng thứ tự câu, Directions mỗi Part, hết băng 4 → Reading; Thi thật không Next', () => {
  const ex = examOf(TAPES(), { prompts: true, paper: '' });
  const plan = X.listeningPlan(ex);
  let run = X.begin(ex, { now: T0 });
  assert.equal(X.canNext(run, ex, plan), false, 'băng tự chuyển màn: không có Next ở Thi thật');
  const seen = [];
  const note = () => seen.push(`${run.phase[0]}${run.phase === 'directions' ? run.part : noAt(ex, run)}`);
  for (const [i, e] of plan.entries.entries()) {
    run = X.tapeFollow(run, ex, plan, i, 0, { start: true });
    note();
    for (const c of e.cues) { run = X.tapeFollow(run, ex, plan, i, c.start, {}); note(); }
  }
  // Part 1: directions (đã ở đó), câu 1…; Part 3 chỉ có mốc ở câu 32 và 35 (mỗi màn ba câu)
  assert.deepEqual([...new Set(seen)], ['d1', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'd2', 'l7', 'l8', 'l9', 'l10', 'd3', 'l32', 'l35', 'd4', 'l71']);
  run = X.endListening(run, ex, sec(2400));
  assert.deepEqual([run.section, run.phase, run.part, noAt(ex, run)], ['reading', 'directions', '5', 101]);
  // Băng không mốc: người học bấm Next như với một tệp liền không có mốc
  const bare = X.listeningPlan(examOf(TAPES().map(({ cues: _c, ...t }) => t), { prompts: true, paper: '' }));
  assert.equal(X.canNext(X.begin(ex, { now: T0 }), ex, bare), true);
});

test('Luyện, băng theo Part: băng Part mới bắt đầu thì hiện đáp án Part vừa xong trước (Part bị khoá), rồi Directions', () => {
  const ex = examOf(TAPES(), { prompts: true, paper: '' });
  const plan = X.listeningPlan(ex);
  let run = X.begin(ex, { mode: 'luyen', now: T0 });
  run = X.tapeFollow(run, ex, plan, 0, 25, {});
  run = X.tapeFollow(run, ex, plan, 0, 66, {});
  run = X.tapeFollow(run, ex, plan, 1, 0, { start: true });
  assert.deepEqual([run.phase, run.part, clone(run.after)], ['partcheck', '1', { to: 'directions', idx: idxOf(ex, 7), part: '2' }]);
  run = X.continueAfterCheck(run, ex, sec(100));
  assert.deepEqual([run.phase, run.part, clone(run.checked)], ['directions', '2', ['1']]);
  assert.equal(X.canNext(run, ex, plan), true, 'Luyện: Next dùng được');
});

test('Tải lại giữa băng: tiếp tục đúng băng, đúng giây, màn theo mốc đã qua; audioAt chỉ vào băng không có thì đưa về băng cuối', () => {
  const ex = examOf(TAPES(), { prompts: true, paper: '' });
  let run = X.tapeFollow(X.begin(ex, { now: T0 }), ex, X.listeningPlan(ex), 0, 66, {}); // câu 5 trên màn hình
  run = X.answer(run, ex, 'q5', 1, sec(70));
  // Trang tắt ở giây 128,4 của băng 3 (Part 3) trước khi kịp lưu màn: màn theo mốc đã qua (câu 35)
  ex.examRun = X.setAudioAt(run, { i: 2, t: 128.43 });
  assert.deepEqual(clone(ex.examRun.audioAt), { i: 2, t: 128.4 });
  const r = X.resume(ex, sec(3000));
  assert.deepEqual([r.plan.kind, clone(r.audioAt), r.needsGesture], ['tapes', { i: 2, t: 128.4 }, true]);
  assert.equal(noAt(ex, r.run), 35);
  assert.equal(r.run.answers.q5.chosen, 1, 'câu đã trả lời còn nguyên');
  // Giữa băng 2 trước mốc đầu: không kéo màn lùi hay tiến
  ex.examRun = X.setAudioAt(X.tapeFollow(run, ex, r.plan, 1, 0, { start: true }), { i: 1, t: 6 });
  const mid = X.resume(ex, sec(3000));
  assert.deepEqual([mid.run.phase, mid.run.part, clone(mid.audioAt)], ['directions', '2', { i: 1, t: 6 }]);
  // audioAt dạng cũ (số, một băng): đưa về băng đầu; chỉ số băng quá lớn: băng cuối
  assert.deepEqual(clone(X.audioPoint({ audioAt: 12.5 }, r.plan)), { i: 0, t: 12.5 });
  assert.deepEqual(clone(X.audioPoint({ audioAt: { i: 99, t: 3 } }, r.plan)), { i: 3, t: 3 });
  // Mốc đã qua của một băng KHÔNG kéo màn tiến quá chỗ: màn đang lưu ở Part sau thì giữ
  const ahead = X.follow(X.follow(X.begin(ex, { now: T0 }), ex, idxOf(ex, 9), { directions: false }), ex, idxOf(ex, 32));
  ex.examRun = X.setAudioAt(ahead, { i: 0, t: 30 });
  assert.equal(noAt(ex, X.resume(ex, sec(3000)).run), 32);
});

test('Nghe lại khi xem lại: đoạn theo mốc của màn chứa câu, trong băng của Part đó; băng không mốc và câu đọc: không có', () => {
  const ex = examOf();
  const src = (n) => `tai-lieu/de/part${n}.mp3`;
  assert.deepEqual(clone(X.replaySegment(ex, idxOf(ex, 8))), { src: src(2), start: 28, end: 36 });
  assert.deepEqual(clone(X.replaySegment(ex, idxOf(ex, 10))), { src: src(2), start: 44, end: null }, 'câu cuối của băng: tới hết băng');
  assert.deepEqual(clone(X.replaySegment(ex, idxOf(ex, 33))), { src: src(3), start: 40, end: 120 }, 'câu 33 dùng mốc của màn 32–34');
  assert.deepEqual(clone(X.replaySegment(ex, idxOf(ex, 37))), { src: src(3), start: 120, end: null });
  assert.deepEqual(clone(X.replaySegment(ex, idxOf(ex, 72))), { src: src(4), start: 35, end: null });
  assert.equal(X.replaySegment(ex, idxOf(ex, 101)), null, 'câu đọc');
  const bare = examOf(TAPES().map(({ cues: _c, ...t }) => t));
  assert.equal(X.replaySegment(bare, idxOf(bare, 8)), null, 'băng không có mốc: không biết đoạn nào');
});

// ---------- Trình phát ----------
function loadPlayer() {
  FakeAudio.made.length = 0;
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    inject: { 'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; }, detach() { ui.attached = false; }, player };' },
  });
  return T;
}

test('Trình phát: băng theo Part nối liền (hết băng này tự sang băng sau, không nghỉ), tiếp tục giữa băng đúng giây, hết băng cuối thì báo hết', () => {
  const T = loadPlayer();
  const { player } = T.__exam;
  const ex = examOf();
  const plan = T.exam.listeningPlan(ex);
  const log = [];
  player.handlers({
    clip: (i, e, t) => log.push(['clip', i, e.part, t]),
    time: (i, t) => log.push(['time', i, Math.round(t)]),
    gap: (i) => log.push(['gap', i]),
    end: () => log.push(['end']),
    error: (src) => log.push(['error', src]),
    blocked: () => log.push(['blocked']),
  });
  player.load('de', plan);
  player.start({ i: 0, t: 0 });
  const el = FakeAudio.made[0];
  assert.equal(el.src, 'tai-lieu/de/part1.mp3');
  assert.equal(el.currentTime, 0);
  assert.deepEqual(log, [['clip', 0, '1', 0]]);
  el.currentTime = 30.2;
  el.fire('timeupdate');
  assert.deepEqual(clone(player.position()), { i: 0, t: 30.2 });
  assert.deepEqual(log.at(-1), ['time', 0, 30]);
  // Hết băng 1: sang băng 2 ngay (không nghỉ), từ đầu băng; trình phát tự báo clip (băng mới bắt đầu)
  el.fire('ended');
  assert.equal(el.src, 'tai-lieu/de/part2.mp3');
  assert.equal(el.currentTime, 0);
  assert.deepEqual(log.at(-1), ['clip', 1, '2', 0]);
  assert.equal(player.state().i, 1);
  assert.equal(log.some((x) => x[0] === 'gap'), false, 'không có khoảng nghỉ giữa các băng');
  el.fire('ended');
  assert.equal(el.src, 'tai-lieu/de/part3.mp3');
  el.fire('ended');
  assert.equal(el.src, 'tai-lieu/de/part4.mp3');
  assert.deepEqual(log.at(-1), ['clip', 3, '4', 0]);
  assert.equal(log.some((x) => x[0] === 'end'), false);
  el.fire('ended');
  assert.deepEqual(log.at(-1), ['end'], 'hết băng cuối: hết phần nghe');
  assert.equal(player.state().mode, 'done');
  // Tải lại giữa băng 3 ở giây 128,4: phát tiếp đúng băng, đúng giây; trình phát báo giây bắt đầu để màn không bị đặt lại
  player.load('de', plan);
  log.length = 0;
  player.start({ i: 2, t: 128.4 });
  assert.equal(el.src, 'tai-lieu/de/part3.mp3');
  assert.equal(el.currentTime, 128.4);
  assert.deepEqual(log, [['clip', 2, '3', 128.4]]);
  // Tua trong băng (Luyện: Lùi 5 giây) và đặt băng khác tới giây cho trước (Luyện: thao tác tay, nghe lại màn): đang phát thì phát
  // tiếp từ đó; không báo clip (nơi gọi đã tính màn)
  player.seek(123.4);
  assert.equal(el.currentTime, 123.4);
  const plays = el.plays;
  player.place({ i: 1, t: 28 });
  assert.equal(el.src, 'tai-lieu/de/part2.mp3');
  assert.equal(el.currentTime, 28);
  assert.deepEqual([player.state().mode, player.state().i, el.paused, el.plays], ['play', 1, false, plays + 1]);
  assert.deepEqual(log.at(-1), ['clip', 2, '3', 128.4], 'đặt chỗ không báo clip');
  // Đang dừng (nút Dừng, màn đáp án Part): chỉ đặt chỗ, giữ dừng; phát tiếp thì phát từ chỗ mới
  player.pause();
  player.place({ i: 3, t: 4.5 });
  assert.deepEqual([el.src, el.currentTime, el.paused, player.state().mode, player.state().i], ['tai-lieu/de/part4.mp3', 4.5, true, 'paused', 3]);
  player.resume();
  assert.deepEqual([el.paused, player.state().mode, el.currentTime], [false, 'play', 4.5]);
  player.place({ i: 9, t: 1 });
  assert.equal(player.state().i, 3, 'mục không có trong lịch: giữ nguyên');
  player.destroy();
});

test('Trang thi: màn giới thiệu nêu băng theo Part; Directions nói băng đang đọc hướng dẫn; băng không mốc có Next; Luyện có Lùi 5 giây', () => {
  const T = loadPlayer();
  const s = T.store.defaults();
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const make = (tapes, o) => {
    const ex = T.exercises.add(s, { title: `Đề ${s.exercises.length}`, kind: 'mock', scope: 'full' });
    Object.assign(ex, examOf(tapes, o), { id: ex.id, title: ex.title });
    return ex;
  };
  const render = (ex) => String(page.render({ state: s, params: { id: ex.id }, query: {} }));
  // Phiếu trả lời, đủ mốc
  let ex = make(TAPES());
  assert.match(text(render(ex)), /Listening 19 câu · 4 băng theo Part \(1, 2, 3, 4\), phát nối tiếp, câu tự hiện theo băng/);
  // Băng thiếu mốc: bấm Next
  const half = TAPES();
  delete half[3].cues;
  assert.match(text(render(make(half))), /4 băng theo Part \(1, 2, 3, 4\), phát nối tiếp, bấm Next để sang câu/);
  // Chỉ hai băng đầu
  assert.match(text(render(make(TAPES().slice(0, 2)))), /2 băng theo Part \(1, 2\), phát nối tiếp, câu tự hiện theo băng/);
  // Đề trên màn hình: Directions Part 1 khi băng đọc hướng dẫn (không có Next); băng không mốc: có "Bỏ qua hướng dẫn"
  ex = make(TAPES(), { prompts: true, paper: '' });
  ex.examRun = T.exam.begin(ex, { now: Date.now() });
  T.__exam.attach(ex.id);
  assert.match(text(render(ex)), /Hướng dẫn đang phát trong băng; câu hỏi tự hiện khi băng tới/);
  assert.doesNotMatch(render(ex), /data-cmd="next"/);
  const bare = make(TAPES().map(({ cues: _c, ...t }) => t), { prompts: true, paper: '' });
  bare.examRun = T.exam.begin(bare, { now: Date.now() });
  T.__exam.attach(bare.id);
  assert.match(text(render(bare)), /Bỏ qua hướng dẫn/);
  // Luyện: Dừng, Nghe lại, Lùi 5 giây cũng có với băng theo Part
  const lu = make(TAPES(), { prompts: true, paper: '' });
  lu.examRun = T.exam.next(T.exam.begin(lu, { mode: 'luyen', now: Date.now() }), lu);
  T.__exam.attach(lu.id);
  const out = render(lu);
  assert.match(out, /data-action="audio-back"/);
  assert.match(out, /data-action="audio-toggle"/);
});

// ---------- Schema và validator (bản sao tạm của dự án) ----------
function sessionWith(root, { tapes, listening, noListening = false, extra = {}, questions: qs = questions(), passages = null, scope = 'full', date = '2026-10-12', id = '2026-10-12-de-bang', files = ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'] } = {}) {
  const dir = path.join(root, 'content', 'sessions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(root, 'tai-lieu', id), { recursive: true });
  files.forEach((f, k) => fs.writeFileSync(path.join(root, 'tai-lieu', id, f), silentWav(3 + k * 0.5)));
  const url = (f) => `tai-lieu/${id}/${f}`;
  const fix = (t) => ({ ...t, audio: url(path.basename(t.audio)) });
  const exam = { layout: 'cbt', ...(noListening ? {} : { listening: listening || { tapes: (tapes || TAPES()).map(fix) } }), timing: { reading: 75 }, ...extra };
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ date, title: 'Đề băng theo Part', parts: [1, 2, 3, 4, 5], resources: [], vocab: [],
    exercises: [{ id: 'de', title: 'Đề thi thử', kind: 'mock', scope, exam, ...(passages ? { passages } : {}), questions: qs }] }, null, 2));
  fs.writeFileSync(path.join(dir, 'lesson.md'), '<!-- Bài học -->\n');
  return { id, dir, file: path.join(dir, 'session.json') };
}
async function validate(root) {
  const lib = await libAt(root, 'content.mjs');
  const entries = lib.check(lib.loadAll(path.join(root, 'content', 'sessions')));
  return { errors: entries.flatMap((e) => e.errors.map((x) => x.msg)), warnings: entries.flatMap((e) => e.warnings.map((x) => x.msg)) };
}

test('Validator: băng theo Part hợp lệ (0 lỗi, 0 lưu ý, build ra data/content.js); câu hỏi trong schema chấp nhận listening.tapes', async () => {
  const p = tmpProject('nhip-tapes-');
  try {
    sessionWith(p.root);
    assert.deepEqual(await validate(p.root), { errors: [], warnings: [] });
    const lib = await libAt(p.root, 'content.mjs');
    const content = lib.compile(lib.check(lib.loadAll(path.join(p.root, 'content', 'sessions'))));
    const exam = content.sessions[0].exercises[0].exam;
    assert.deepEqual(exam.listening.tapes.map((t) => [t.part, path.posix.basename(t.audio), t.cues ? t.cues.length : 0]), [['1', 'part1.mp3', 6], ['2', 'part2.mp3', 4], ['3', 'part3.mp3', 2], ['4', 'part4.mp3', 1]]);
  } finally { p.rm(); }
});

test('Validator: lỗi của băng theo Part (trùng Part, cả audio lẫn tapes, thiếu cả hai, mốc không tăng, câu sai Part, tệp không có); lưu ý thiếu mốc, thiếu băng', async () => {
  const p = tmpProject('nhip-tapes-');
  try {
    const bad = (opts) => { for (const d of ['content/sessions', 'tai-lieu']) fs.rmSync(path.join(p.root, d), { recursive: true, force: true }); sessionWith(p.root, opts); return validate(p.root); };
    const msg = (r) => r.errors.join(' | ');
    // Trùng Part
    const dup = TAPES();
    dup[1].part = '1';
    dup[1].audio = 'tai-lieu/de/part2.mp3';
    assert.match(msg(await bad({ tapes: dup })), /tapes\/1: Part 1 có hai băng: mỗi Part 1–4 tối đa một băng/);
    // Cả audio và tapes; thiếu cả hai
    assert.match(msg(await bad({ listening: { audio: 'tai-lieu/2026-10-12-de-bang/part1.mp3', tapes: [{ part: '1', audio: 'tai-lieu/2026-10-12-de-bang/part1.mp3' }] } })), /chọn một: "audio".*hoặc "tapes"/);
    assert.match(msg(await bad({ listening: { cues: [] } })), /cần "audio" \(một tệp nghe liền mạch\) hoặc "tapes"/);
    assert.match(msg(await bad({ listening: { tapes: [{ part: '1', audio: 'tai-lieu/2026-10-12-de-bang/part1.mp3' }], cues: [{ no: 1, start: 3 }] } })), /"cues" nằm ngoài "tapes"/);
    // Mốc không tăng; hai mốc cùng câu; câu không có; câu của Part khác
    const cuesBad = TAPES();
    cuesBad[0].cues = cues([[1, 25], [2, 20], [2, 40], [99, 50], [7, 60]]);
    const r = await bad({ tapes: cuesBad });
    assert.match(msg(r), /tapes\/0\/cues\/1: mốc phải tăng dần: câu 2 bắt đầu ở 20 s, không sau mốc trên \(25 s\)/);
    assert.match(msg(r), /tapes\/0\/cues\/2: câu 2 có hai mốc/);
    assert.match(msg(r), /tapes\/0\/cues\/3: câu 99 không có trong "questions"/);
    assert.match(msg(r), /tapes\/0\/cues\/4: câu 7 thuộc Part 2, không phải Part 1 của băng này/);
    // Tệp không có thật (xoá), đuôi không phải âm thanh, đường dẫn ngoài tai-lieu/
    const missing = await bad({ files: ['part1.mp3', 'part2.mp3', 'part3.mp3'] });
    assert.match(msg(missing), /tapes\/3: audio: không tìm thấy tệp "tai-lieu\/2026-10-12-de-bang\/part4\.mp3"/);
    const wrong = TAPES();
    wrong[0].audio = 'tai-lieu/de/part1.pdf';
    assert.match(msg(await bad({ tapes: wrong, files: ['part1.pdf', 'part2.mp3', 'part3.mp3', 'part4.mp3'] })), /tapes\/0: audio: "tai-lieu\/2026-10-12-de-bang\/part1\.pdf": đuôi phải là \.mp3/);
    // Lưu ý: một số băng có mốc, một số không; thiếu băng cho Part có câu; băng của Part không có câu
    const half = TAPES();
    delete half[1].cues;
    let w = await bad({ tapes: half });
    assert.deepEqual(w.errors, []);
    assert.match(w.warnings.join(' | '), /một số băng có "cues", một số không/);
    w = await bad({ tapes: TAPES().slice(0, 2), files: ['part1.mp3', 'part2.mp3'] });
    assert.deepEqual(w.errors, []);
    assert.match(w.warnings.join(' | '), /đề có câu Part 3, 4 nhưng "tapes" chưa có băng cho Part đó/);
    w = await bad({ questions: questions().filter((q) => q.part !== '4') });
    assert.match(w.warnings.join(' | '), /băng Part 4 nhưng đề không có câu Part 4/);
    // Câu không ghi part: không kiểm tra Part của mốc (chưa biết), nhưng mốc vẫn phải tăng dần
    const noPart = questions().map(({ part: _p, ...q }) => q);
    assert.deepEqual((await bad({ questions: noPart })).errors, []);
  } finally { p.rm(); }
});

test('Validator: quy ước directions-N (đoạn có audio, không câu nào trỏ tới) không bị nhắc; thiếu audio thì có lưu ý; hai dạng cũ không đổi', async () => {
  const p = tmpProject('nhip-tapes-');
  try {
    const id = '2026-10-12-de-bang';
    const run = async (opts) => { for (const d of ['content/sessions', 'tai-lieu']) fs.rmSync(path.join(p.root, d), { recursive: true, force: true }); const s = sessionWith(p.root, opts); return { s, r: await validate(p.root) }; };
    // Tệp theo câu: mọi câu có audio; directions-1 và huong-dan-p2 có audio, không câu nào trỏ tới
    const qs = questions().filter((q) => q.no <= 8).map((q) => ({ ...q, explain: 'Vì sao đúng.', audio: `tai-lieu/${id}/part1.mp3` }));
    const out = await run({ noListening: true, questions: qs, files: ['part1.mp3', 'part2.mp3', 'part3.mp3', 'part4.mp3'],
      passages: [{ id: 'directions-1', audio: `tai-lieu/${id}/part3.mp3` }, { id: 'huong-dan-p2', audio: `tai-lieu/${id}/part4.mp3` }] });
    assert.deepEqual(out.r, { errors: [], warnings: [] }, 'directions-N không có câu trỏ tới là bình thường');
    const j = readJSON(out.s.file);
    // directions-N không có audio: phòng thi bỏ qua, nhắc
    j.exercises[0].passages[0] = { id: 'directions-1', title: 'Hướng dẫn' };
    fs.writeFileSync(out.s.file, JSON.stringify(j, null, 2));
    const w = await validate(p.root);
    assert.deepEqual(w.errors, []);
    assert.match(w.warnings.join(' | '), /passages\/0: đoạn hướng dẫn \(directions-N, huong-dan-N\) không có "audio"/);
    // Một tệp liền mạch có mốc: vẫn hợp lệ như cũ
    const single = await run({ listening: { audio: `tai-lieu/${id}/part1.mp3`, cues: cues([[1, 5], [7, 60], [32, 100]]) } });
    assert.deepEqual(single.r, { errors: [], warnings: [] });
  } finally { p.rm(); }
});
