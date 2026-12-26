/**
 * Phòng thi, chế độ Luyện: vào một màn của phần nghe bằng thao tác tay (Next, Back, bấm số câu, Tiếp tục sau màn đáp án Part)
 * thì băng tới đúng chỗ của màn đó, và băng không kéo con trỏ về màn cũ (TA.exam.screenPlace, navAudio, resume; giao diện
 * js/features/exam.js: withAudio, player.place, ui.hold). Ba kiểu băng: băng theo Part (tapes), tệp theo câu/đoạn (clips), một
 * tệp liền (track); kể cả khi băng đang dừng và khi tải lại trang. Thi thật không có điều hướng tay trong phần nghe: không đổi.
 * Lỗi A (thử đầu cuối trong Chromium): Luyện, băng theo Part, bấm số 6 rồi Next → "Part 1: đáp án" → Tiếp tục: màn Directions
 * Part 2 hiện nhưng băng Part 1 phát tiếp từ 17,59 s, 1,5 s sau con trỏ nhảy về câu 6, hết băng Part 1 mới sang Part 2.
 * Cùng tệp: cụm Dừng / Nghe lại / Lùi 5 giây trên thanh công cụ (375 px: phiếu trả lời đóng vẫn bấm được), Directions của phiếu
 * trả lời có tiếng Việt, nút Ẩn giờ ≥ 24 × 24 px.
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

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

/** <audio> giả: nguồn, currentTime (ghi lại mọi lần đặt), play, pause, sự kiện. */
class FakeAudio {
  static all = [];
  constructor() { this.attrs = {}; this.on = {}; this._t = 0; this.paused = true; this.volume = 1; this.history = []; FakeAudio.all.push(this); }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  fire(ev) { for (const fn of this.on[ev] || []) fn(); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src || ''; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; this.history.push(v); }
}

function load(extra = [], inject = null) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, removeEventListener() {} },
    Audio: FakeAudio,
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

// ---------- Đề mẫu ----------
const partOf = (no) => TA.toeic.partOfNo(no);
const q = (no, extra = {}) => ({ id: `q${no}`, no, part: partOf(no), choices: partOf(no) === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu', ...extra });
const cues = (list) => list.map(([no, start]) => ({ no, start }));
/** Băng theo Part (phiếu trả lời có đề in): Part 1 câu 1–6, Part 2 câu 7–10, Part 3 câu 32–37 (hai màn), Part 4 câu 71–73, Part 5 câu 101.
 * Băng đọc hướng dẫn trước mốc đầu (Part 1: 25 s, Part 2: 20 s…); atZero: mốc đầu mỗi băng ở giây 0 (băng không có đoạn hướng dẫn). */
function tapesExam({ atZero = false, paper = true, drop = {} } = {}) {
  const z = (s) => (atZero ? s - 20 : s);
  const tapes = [
    { part: '1', audio: 'tai-lieu/de/part1.mp3', cues: cues([[1, 25], [2, 35], [3, 45], [4, 55], [5, 65], [6, 75]].map(([n, s]) => [n, atZero ? s - 25 : s])) },
    { part: '2', audio: 'tai-lieu/de/part2.mp3', cues: cues([[7, 20], [8, 28], [9, 36], [10, 44]].map(([n, s]) => [n, z(s)])) },
    { part: '3', audio: 'tai-lieu/de/part3.mp3', cues: cues([[32, 40], [35, 120]].map(([n, s]) => [n, atZero ? s - 40 : s])) },
    { part: '4', audio: 'tai-lieu/de/part4.mp3', cues: cues([[71, 35]].map(([n, s]) => [n, atZero ? 0 : s])) },
  ];
  for (const [p, keep] of Object.entries(drop)) tapes[Number(p) - 1].cues = tapes[Number(p) - 1].cues.filter((c) => keep.includes(c.no));
  return {
    id: 'bang', title: 'Đề băng theo Part', kind: 'mock', scope: 'full',
    questions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 32, 33, 34, 35, 36, 37, 71, 72, 73, 101].map((no) => (paper ? q(no) : q(no, { prompt: `Câu ${no}?`, ...(no > 31 ? { options: ['a', 'b', 'c', 'd'] } : {}) }))),
    exam: { layout: 'cbt', listening: { tapes }, ...(paper ? { paper: 'tai-lieu/de/de.pdf' } : {}) },
  };
}
/** Tệp theo câu, đoạn (đề trên màn hình): Part 1 câu 1–3 (không có directions-1), directions-2 rồi Part 2 câu 7–9, Part 3 đoạn 32–34. */
function clipsExam() {
  const a = (f) => `tai-lieu/de/${f}`;
  return {
    id: 'cau', title: 'Đề theo câu', kind: 'mock', scope: 'full', exam: { layout: 'cbt' },
    passages: [{ id: 'directions-2', audio: a('directions2.mp3') }, { id: 'p3-32-34', audio: a('p3-32-34.mp3') }],
    questions: [
      ...[1, 2, 3, 7, 8, 9].map((no) => q(no, { audio: a(`q${no}.mp3`) })),
      ...[32, 33, 34].map((no) => q(no, { passage: 'p3-32-34', prompt: `Câu ${no}?`, options: ['a', 'b', 'c', 'd'] })),
      q(101, { prompt: 'The report ___ ready.', options: ['is', 'are', 'be', 'been'] }),
    ],
  };
}
/** Một tệp liền có mốc (đề trên màn hình): câu 1 1,0 s · 2 4,2 · 3 7,4 · 7 10,6 · 8 13,8 · 9 17,0 · 32 20,2 (màn 32–34). */
const TRACK = [[1, 1], [2, 4.2], [3, 7.4], [7, 10.6], [8, 13.8], [9, 17], [32, 20.2]];
function trackExam(list = TRACK) {
  return {
    id: 'mot', title: 'Đề một tệp', kind: 'mock', scope: 'full',
    exam: { layout: 'cbt', listening: { audio: 'tai-lieu/de/nghe.mp3', cues: cues(list) } },
    passages: [{ id: 'p3-32-34', title: 'Hội thoại' }],
    questions: [
      ...[1, 2, 3, 7, 8, 9].map((no) => q(no, { prompt: `Câu ${no}` })),
      ...[32, 33, 34].map((no) => q(no, { passage: 'p3-32-34', prompt: `Câu ${no}?`, options: ['a', 'b', 'c', 'd'] })),
      q(101, { prompt: 'The report ___ ready.', options: ['is', 'are', 'be', 'been'] }),
    ],
  };
}
const idxOf = (ex, no) => X.items(ex).find((x) => x.no === no).idx;
const noAt = (ex, run) => X.items(ex)[run.idx].no;
const where = (ex, run) => `${run.phase}:${run.phase === 'directions' ? `P${run.part}` : noAt(ex, run)}`;
/** Luyện, đang ở câu no (màn nghe). */
const at = (ex, no, mode = 'luyen') => { const it = X.items(ex).find((x) => x.no === no); return { ...X.begin(ex, { mode, now: T0 }), phase: 'listening', idx: it.idx, part: it.part }; };

// ---------- Chỗ của màn ----------
test('screenPlace: Directions Part k → đầu băng Part k, đoạn directions-k (không có: đoạn đầu của Part), mốc câu đầu của Part (một tệp liền); màn câu → mốc, đoạn của màn; own: đầu riêng của màn hay chỗ gần nhất', () => {
  const T = tapesExam();
  const tp = X.listeningPlan(T);
  const run = X.begin(T, { mode: 'luyen', now: T0 });
  const dir = (ex, part) => ({ ...run, phase: 'directions', part, idx: X.items(ex).find((x) => x.part === part).idx });
  assert.deepEqual(clone(X.screenPlace(T, tp, dir(T, '2'))), { i: 1, t: 0, own: true }, 'Directions Part 2: đầu băng Part 2');
  assert.deepEqual(clone(X.screenPlace(T, tp, at(T, 9))), { i: 1, t: 36, own: true });
  assert.deepEqual(clone(X.screenPlace(T, tp, at(T, 36))), { i: 2, t: 120, own: true }, 'câu 36: mốc của màn 35–37 (một mốc cho cả màn)');
  assert.deepEqual(clone(X.screenPlace(T, tp, at(T, 72))), { i: 3, t: 35, own: true });
  assert.equal(X.screenPlace(T, tp, X.startReading(run, T, T0)), null, 'phần đọc: không có chỗ trong băng');
  // Băng thiếu mốc cho màn: đầu vùng chứa màn (mốc gần nhất trước màn), không có mốc trước thì đầu băng; băng không có mốc: đầu băng
  const P = tapesExam({ drop: { 1: [1, 4], 2: [] } });
  const pp = X.listeningPlan(P);
  assert.deepEqual(clone(X.screenPlace(P, pp, at(P, 3))), { i: 0, t: 25, own: false }, 'câu 3 không có mốc: vùng của câu 1');
  assert.deepEqual(clone(X.screenPlace(P, pp, at(P, 6))), { i: 0, t: 55, own: false }, 'câu 6: vùng của câu 4');
  assert.deepEqual(clone(X.screenPlace(P, pp, at(P, 8))), { i: 1, t: 0, own: false }, 'băng Part 2 không có mốc');
  // Tệp theo câu, đoạn
  const C = clipsExam();
  const cp = X.listeningPlan(C);
  assert.deepEqual(clone(cp.entries.map((e) => [e.kind, e.part])), [['question', '1'], ['question', '1'], ['question', '1'], ['directions', '2'],
    ['question', '2'], ['question', '2'], ['question', '2'], ['passage', '3']]);
  const runC = X.begin(C, { mode: 'luyen', now: T0 });
  const dirC = (part) => ({ ...runC, phase: 'directions', part, idx: X.items(C).find((x) => x.part === part).idx });
  assert.deepEqual(clone(X.screenPlace(C, cp, dirC('1'))), { i: 0, t: 0, own: false }, 'không có directions-1: đoạn đầu của Part 1');
  assert.deepEqual(clone(X.screenPlace(C, cp, dirC('2'))), { i: 3, t: 0, own: true }, 'directions-2');
  assert.deepEqual(clone(X.screenPlace(C, cp, dirC('3'))), { i: 7, t: 0, own: false }, 'không có directions-3: đoạn hội thoại đầu của Part 3');
  assert.deepEqual(clone(X.screenPlace(C, cp, at(C, 8))), { i: 5, t: 0, own: true });
  assert.deepEqual(clone(X.screenPlace(C, cp, at(C, 34))), { i: 7, t: 0, own: true }, 'câu 34: đoạn của màn 32–34');
  // Một tệp liền: Directions của Part đầu → giây 0; Part sau → mốc câu đầu của Part; màn câu → mốc; không có mốc trước → giây 0
  const K = trackExam();
  const kp = X.listeningPlan(K);
  const runK = X.begin(K, { mode: 'luyen', now: T0 });
  assert.deepEqual(clone(X.screenPlace(K, kp, runK)), { i: 0, t: 0, own: true }, 'Directions Part 1: đầu băng');
  assert.deepEqual(clone(X.screenPlace(K, kp, { ...runK, part: '2', idx: idxOf(K, 7) })), { i: 0, t: 10.6, own: false }, 'Directions Part 2: mốc câu 7 (băng liền không có mốc Directions)');
  assert.deepEqual(clone(X.screenPlace(K, kp, at(K, 33))), { i: 0, t: 20.2, own: true });
  const half = trackExam([[2, 4.2], [7, 10.6]]);
  const hp = X.listeningPlan(half);
  assert.deepEqual(clone(X.screenPlace(half, hp, at(half, 1))), { i: 0, t: 0, own: false }, 'câu 1 trước mốc đầu: đầu băng');
  assert.deepEqual(clone(X.screenPlace(half, hp, at(half, 3))), { i: 0, t: 4.2, own: false }, 'câu 3 không có mốc: vùng của câu 2');
  assert.equal(X.screenPlace(half, hp, { ...X.begin(half, { now: T0 }), part: '3', idx: idxOf(half, 32) }), null, 'Directions Part 3: Part không có mốc');
  const flat = trackExam([]);
  const fp = X.listeningPlan(flat);
  assert.deepEqual(clone(X.screenPlace(flat, fp, X.begin(flat, { now: T0 }))), { i: 0, t: 0, own: true }, 'băng liền không mốc: Directions Part 1 vẫn là đầu băng');
  assert.equal(X.screenPlace(flat, fp, at(flat, 7)), null, 'băng liền không mốc: không biết chỗ của câu');
});

// ---------- Lỗi A và quy tắc thống nhất ----------
test('Lỗi A, băng theo Part: bấm số 6, Next → "Part 1: đáp án", Tiếp tục → Directions Part 2 ở đầu băng Part 2; vị trí cũ của băng Part 1 không còn kéo con trỏ về câu 6', () => {
  for (const paper of [true, false]) {
    const ex = tapesExam({ paper });
    const plan = X.listeningPlan(ex);
    let run = X.tapeFollow(X.begin(ex, { mode: 'luyen', now: T0 }), ex, plan, 0, 30); // băng tới câu 1
    let audio = { i: 0, t: 30 };
    // Bấm số 6 (phiếu trả lời) hoặc Next tới câu 6 (đề trên màn hình): băng tới mốc câu 6
    const to6 = X.jumpIdx(run, ex, idxOf(ex, 6));
    const n6 = X.navAudio(run, to6, ex, plan, audio);
    assert.deepEqual(clone(n6), { run: clone(to6), at: { i: 0, t: 75 }, hold: null });
    run = n6.run;
    audio = { i: 0, t: 77.4 };
    // Next ở câu cuối Part 1 → màn đáp án (không phải màn nghe: không tua; giao diện dừng băng)
    const chk = X.next(run, ex, T0);
    assert.deepEqual([chk.phase, chk.part], ['partcheck', '1']);
    assert.equal(X.navAudio(run, chk, ex, plan, audio), null);
    // Tiếp tục → Directions Part 2: băng Part 2 từ đầu
    const cont = X.next(chk, ex, T0);
    assert.equal(where(ex, cont), 'directions:P2');
    const nav = X.navAudio(chk, cont, ex, plan, audio);
    assert.deepEqual(clone(nav), { run: clone(cont), at: { i: 1, t: 0 }, hold: null }, `paper=${paper}`);
    // Trước khi sửa: băng Part 1 phát tiếp ở 77,6 s → mốc câu 6 kéo con trỏ về câu 6
    assert.equal(where(ex, X.tapeFollow(cont, ex, plan, 0, 77.6)), 'listening:6', 'vị trí cũ của băng kéo con trỏ về (lỗi A)');
    // Sau khi sửa: băng ở Part 2, đoạn hướng dẫn giữ Directions; tới mốc câu 7 (20 s) thì câu 7
    assert.equal(X.followAt(nav.run, ex, plan, nav.at, { start: true }), nav.run, 'băng Part 2 vừa phát từ đầu: giữ Directions');
    assert.equal(X.tapeFollow(nav.run, ex, plan, 1, 12), nav.run);
    assert.equal(where(ex, X.tapeFollow(nav.run, ex, plan, 1, 20)), 'listening:7');
  }
  // Băng không có đoạn hướng dẫn (mốc câu đầu ở giây 0): đầu băng Part 2 là câu 7, nên hiện thẳng câu 7 (như khi băng tự chạy tới)
  const z = tapesExam({ atZero: true });
  const zp = X.listeningPlan(z);
  const chk = X.next(X.jumpIdx(X.tapeFollow(X.begin(z, { mode: 'luyen', now: T0 }), z, zp, 0, 1), z, idxOf(z, 6)), z, T0);
  const cont = X.next(chk, z, T0);
  const nav = X.navAudio(chk, cont, z, zp, { i: 0, t: 52 });
  assert.deepEqual([where(z, nav.run), clone(nav.at), nav.hold], ['listening:7', { i: 1, t: 0 }, null]);
  // Băng Part 1 tự hết, băng Part 2 tự bắt đầu: cùng màn đó (đáp án Part 1 rồi câu 7)
  const auto = X.tapeFollow(X.jumpIdx(X.tapeFollow(X.begin(z, { mode: 'luyen', now: T0 }), z, zp, 0, 1), z, idxOf(z, 6)), z, zp, 1, 0, { start: true });
  assert.equal(where(z, X.continueAfterCheck(auto, z, T0)), 'listening:7');
});

test('navAudio, băng theo Part: Next, Back, bấm số câu tới mốc của màn mới; cùng màn không tua; Nghe lại màn này luôn tua; Thi thật, phần đọc: không đổi', () => {
  const ex = tapesExam();
  const plan = X.listeningPlan(ex);
  const d2 = X.next(X.next(at(ex, 6), ex, T0), ex, T0); // câu 6 → đáp án Part 1 → Directions Part 2
  assert.equal(where(ex, d2), 'directions:P2');
  // Next ở Directions ("Bỏ qua hướng dẫn") → câu 7: mốc 20 s
  const q7 = X.next(d2, ex, T0);
  assert.deepEqual(clone(X.navAudio(d2, q7, ex, plan, { i: 1, t: 4 })), { run: clone(q7), at: { i: 1, t: 20 }, hold: null });
  // Back từ câu 7 → câu 6 (Part 1, đã xem đáp án): băng Part 1 ở mốc câu 6
  const back = X.prev(q7, ex);
  assert.equal(where(ex, back), 'listening:6');
  assert.deepEqual(clone(X.navAudio(q7, back, ex, plan, { i: 1, t: 21 }).at), { i: 0, t: 75 });
  // Bấm số câu ở màn khác: mốc của màn; cùng màn (Part 3: câu 33 khi đang ở câu 32): không tua
  const s32 = at(ex, 32);
  assert.deepEqual(clone(X.navAudio(q7, s32, ex, plan, { i: 1, t: 22 }).at), { i: 2, t: 40 });
  assert.equal(X.navAudio(s32, X.jumpIdx(s32, ex, idxOf(ex, 33)), ex, plan, { i: 2, t: 50 }), null, 'cùng màn 32–34');
  // Nghe lại màn này: tua về mốc của màn kể cả khi màn không đổi
  assert.deepEqual(clone(X.navAudio(s32, s32, ex, plan, { i: 2, t: 90 }, { replay: true })), { run: clone(s32), at: { i: 2, t: 40 }, hold: null });
  assert.deepEqual(clone(X.navAudio(d2, d2, ex, plan, { i: 1, t: 9 }, { replay: true }).at), { i: 1, t: 0 }, 'Nghe lại ở Directions: đầu băng Part');
  // Thi thật: không đổi gì (băng chạy một lần)
  const that = at(ex, 6, 'that');
  for (const nx of [X.next(that, ex, T0), X.jumpIdx(that, ex, idxOf(ex, 9)), X.jumpIdx(that, ex, idxOf(ex, 2))]) {
    assert.notEqual(nx, that);
    assert.equal(nx.mode, 'that');
    assert.equal(X.navAudio(that, nx, ex, plan, { i: 0, t: 77 }), null);
  }
  assert.equal(X.navAudio(that, that, ex, plan, { i: 0, t: 77 }, { replay: true }), null);
  // Thi thật mà luật của đề cho dừng băng (exam.rules.pauseAudio): "Nghe lại màn này" về mốc của màn như trước; Next, bấm số vẫn không tua
  const R = tapesExam();
  R.exam.rules = { pauseAudio: true };
  const rp = X.listeningPlan(R);
  const r6 = at(R, 6, 'that');
  assert.deepEqual(clone(X.navAudio(r6, r6, R, rp, { i: 0, t: 78 }, { replay: true })), { run: clone(r6), at: { i: 0, t: 75 }, hold: null });
  assert.equal(X.navAudio(r6, X.jumpIdx(r6, R, idxOf(R, 9)), R, rp, { i: 0, t: 78 }), null);
  // Sang phần đọc, không có lịch phát: không đổi
  assert.equal(X.navAudio(q7, X.startReading(q7, ex, T0), ex, plan, { i: 1, t: 3 }), null);
  assert.equal(X.navAudio(d2, q7, ex, null, { i: 1, t: 3 }), null);
  assert.equal(X.navAudio(d2, q7, ex, X.listeningPlan({ ...ex, exam: { layout: 'cbt' }, questions: ex.questions }), null), null, 'không có băng');
  // Băng không có mốc cho màn: tới đầu vùng chứa màn (đang ở đúng vùng thì để băng chạy tiếp), giữ màn tới khi băng sang vùng sau
  const P = tapesExam({ drop: { 1: [1, 4], 2: [] } });
  const pp = X.listeningPlan(P);
  const p3 = X.next(at(P, 2), P, T0); // câu 2 → câu 3 (không có mốc)
  assert.deepEqual(clone(X.navAudio(at(P, 2), p3, P, pp, { i: 0, t: 38 })), { run: clone(p3), at: null, hold: '0:0' }, 'băng đang ở vùng câu 1–3');
  assert.deepEqual(clone(X.navAudio(at(P, 5), at(P, 3), P, pp, { i: 0, t: 66 })), { run: clone(at(P, 3)), at: { i: 0, t: 25 }, hold: '0:0' }, 'Back từ câu 5: về đầu vùng');
  assert.deepEqual(clone(X.navAudio(at(P, 6), at(P, 8), P, pp, { i: 0, t: 70 })), { run: clone(at(P, 8)), at: { i: 1, t: 0 }, hold: null }, 'băng Part 2 không mốc, đang ở băng khác: đầu băng Part 2');
  assert.deepEqual(clone(X.navAudio(at(P, 8), at(P, 9), P, pp, { i: 1, t: 30 })), { run: clone(at(P, 9)), at: null, hold: null }, 'đã ở băng Part 2 không mốc: chạy tiếp, không tua về đầu băng');
  assert.deepEqual(clone(X.navAudio(at(P, 9), at(P, 9), P, pp, { i: 1, t: 30 }, { replay: true }).at), { i: 1, t: 0 }, 'Nghe lại màn này: đầu vùng chứa màn');
});

test('navAudio, tệp theo câu và đoạn: Directions Part 2 → đoạn directions-2; Directions không có đoạn hướng dẫn → đoạn đầu của Part, hiện thẳng câu đầu; màn câu → đoạn của màn', () => {
  const ex = clipsExam();
  const plan = X.listeningPlan(ex);
  // Câu 3 → đáp án Part 1 → Tiếp tục: Directions Part 2, đoạn directions-2 (mục 3) từ đầu; giữ Directions khi đoạn đó phát
  const chk = X.next(at(ex, 3), ex, T0);
  const d2 = X.next(chk, ex, T0);
  const nav = X.navAudio(chk, d2, ex, plan, { i: 2, t: 0.7 });
  assert.deepEqual(clone(nav), { run: clone(d2), at: { i: 3, t: 0 }, hold: null });
  assert.equal(X.followAt(d2, ex, plan, { i: 3, t: 0 }), d2, 'đoạn directions-2: Directions');
  assert.equal(where(ex, X.followAt(d2, ex, plan, { i: 4, t: 0 })), 'listening:7', 'hết đoạn hướng dẫn: câu 7');
  // Next, Back: đoạn của câu
  assert.deepEqual(clone(X.navAudio(at(ex, 7), at(ex, 8), ex, plan, { i: 4, t: 1 }).at), { i: 5, t: 0 });
  assert.deepEqual(clone(X.navAudio(at(ex, 7), X.prev(at(ex, 7), ex), ex, plan, { i: 4, t: 1 }).at), { i: 2, t: 0 }, 'Back từ câu 7: đoạn câu 3');
  // Câu 9 → đáp án Part 2 → Tiếp tục: Directions Part 3 không có đoạn hướng dẫn: đoạn hội thoại 32–34 từ đầu, hiện màn 32–34 ngay
  const chk2 = X.next(at(ex, 9), ex, T0);
  const d3 = X.next(chk2, ex, T0);
  assert.equal(where(ex, d3), 'directions:P3');
  const n3 = X.navAudio(chk2, d3, ex, plan, { i: 6, t: 1.2, gap: true });
  assert.deepEqual([where(ex, n3.run), clone(n3.at), n3.hold], ['listening:32', { i: 7, t: 0 }, null]);
  // Thi thật: không đổi
  assert.equal(X.navAudio(at(ex, 7, 'that'), at(ex, 8, 'that'), ex, plan, { i: 4, t: 1 }), null);
});

test('navAudio, một tệp liền: Directions Part 2 → mốc câu 7 (không có mốc Directions) và hiện câu 7; Next, Back theo mốc; màn không có mốc riêng giữ vùng của băng', () => {
  const ex = trackExam();
  const plan = X.listeningPlan(ex);
  const chk = X.next(at(ex, 3), ex, T0);
  const d2 = X.next(chk, ex, T0);
  assert.equal(where(ex, d2), 'directions:P2');
  const nav = X.navAudio(chk, d2, ex, plan, { i: 0, t: 8.1 });
  assert.deepEqual([where(ex, nav.run), clone(nav.at), nav.hold], ['listening:7', { i: 0, t: 10.6 }, null]);
  // Trước khi sửa: băng phát tiếp ở 8,1 s (vùng câu 3) kéo Directions Part 2 về câu 3
  assert.equal(where(ex, X.followAt(d2, ex, plan, { i: 0, t: 8.1 })), 'listening:3');
  assert.equal(X.followAt(nav.run, ex, plan, { i: 0, t: 10.7 }), nav.run, 'sau khi tua: băng giữ câu 7');
  assert.deepEqual(clone(X.navAudio(at(ex, 1), at(ex, 2), ex, plan, { i: 0, t: 2 }).at), { i: 0, t: 4.2 }, 'Next');
  assert.deepEqual(clone(X.navAudio(at(ex, 8), X.prev(at(ex, 8), ex), ex, plan, { i: 0, t: 15 }).at), { i: 0, t: 10.6 }, 'Back');
  // Directions của Part đầu (Nghe lại màn này): đầu băng, vẫn là Directions (mốc câu 1 ở 1,0 s)
  const begin = X.begin(ex, { mode: 'luyen', now: T0 });
  assert.deepEqual(clone(X.navAudio(begin, begin, ex, plan, { i: 0, t: 0.6 }, { replay: true })), { run: clone(begin), at: { i: 0, t: 0 }, hold: null });
  // Mốc chỉ có ở câu 1 và câu 3: Next từ câu 1 sang câu 2 không tua (băng đang ở vùng câu 1–2), giữ vùng '0:0' để băng không kéo về câu 1
  const half = trackExam([[1, 1], [3, 7.4], [7, 10.6]]);
  const hp = X.listeningPlan(half);
  const two = X.next(at(half, 1), half, T0);
  const nh = X.navAudio(at(half, 1), two, half, hp, { i: 0, t: 3 });
  assert.deepEqual(clone(nh), { run: clone(two), at: null, hold: '0:0' });
  assert.equal(X.audioRegion(hp, { i: 0, t: 6 }), '0:0', 'còn trong vùng đã giữ');
  assert.equal(X.audioRegion(hp, { i: 0, t: 7.4 }), '0:1', 'băng sang vùng câu 3: theo băng như thường');
  assert.equal(where(half, X.followAt(two, half, hp, { i: 0, t: 7.5 })), 'listening:3');
  // audioRegion: một tệp liền, băng theo Part, tệp theo câu
  assert.deepEqual([X.audioRegion(hp, { i: 0, t: 0.2 }), X.audioRegion(X.listeningPlan(tapesExam()), { i: 1, t: 30 }), X.audioRegion(X.listeningPlan(clipsExam()), { i: 4, t: 1 }), X.audioRegion(null, { i: 0, t: 1 })],
    ['0:-1', '1:1', '4', null]);
});

// ---------- Tải lại trang ----------
test('resume, Luyện: vị trí nghe còn ở vùng của màn trước (thao tác tay chưa kịp lưu, dữ liệu của bản trước) → băng tới chỗ của màn, cả ba kiểu băng; khớp hoặc băng đi trước: như cũ; Thi thật như cũ', () => {
  // Băng theo Part: màn Directions Part 2 (sau Tiếp tục) mà vị trí nghe còn ở băng Part 1, giây 77,6 (đúng dữ liệu lỗi A để lại)
  const T = tapesExam();
  const tp = X.listeningPlan(T);
  const d2 = X.next(X.next(at(T, 6), T, T0), T, T0);
  T.examRun = X.setAudioAt(d2, { i: 0, t: 77.6 });
  let r = X.resume(T, T0);
  assert.deepEqual([where(T, r.run), clone(r.audioAt), r.hold], ['directions:P2', { i: 1, t: 0 }, null]);
  // Sau khi sửa, thao tác tay lưu vị trí cùng màn: tải lại thì phát tiếp đúng chỗ, không đổi gì
  T.examRun = X.setAudioAt(d2, { i: 1, t: 6.3 });
  r = X.resume(T, T0);
  assert.deepEqual([where(T, r.run), clone(r.audioAt), r.hold], ['directions:P2', { i: 1, t: 6.3 }, null]);
  // Băng đi trước màn (trang tắt trước khi kịp lưu màn): màn theo mốc như cũ
  T.examRun = X.setAudioAt(at(T, 2), { i: 0, t: 56 });
  assert.equal(where(T, X.resume(T, T0).run), 'listening:4');
  // Thi thật: dữ liệu cũ giữ nguyên (không tua, không đổi màn ở bước này)
  const dT = X.next(at(T, 6, 'that'), T, T0);
  assert.equal(where(T, dT), 'directions:P2');
  T.examRun = X.setAudioAt(dT, { i: 0, t: 77.6 });
  r = X.resume(T, T0);
  assert.deepEqual([where(T, r.run), clone(r.audioAt), r.hold], ['directions:P2', { i: 0, t: 77.6 }, null]);
  // Tệp theo câu: màn câu 8 mà vị trí nghe ở đoạn câu 3 (đang nghỉ sau đoạn) → đoạn câu 8
  const C = clipsExam();
  C.examRun = X.setAudioAt(at(C, 8), { i: 2, t: 0, gap: true });
  r = X.resume(C, T0);
  assert.deepEqual([where(C, r.run), clone(r.audioAt)], ['listening:8', { i: 5, t: 0 }]);
  C.examRun = X.setAudioAt(at(C, 3), { i: 2, t: 0, gap: true });
  assert.deepEqual(clone(X.resume(C, T0).audioAt), { i: 2, t: 0, gap: true }, 'đang nghỉ sau đoạn của chính màn: giữ');
  // Một tệp liền: màn câu 32 mà vị trí nghe ở vùng câu 3 → mốc màn 32–34
  const K = trackExam();
  K.examRun = X.setAudioAt(at(K, 32), { i: 0, t: 8 });
  r = X.resume(K, T0);
  assert.deepEqual([where(K, r.run), clone(r.audioAt), r.hold], ['listening:32', { i: 0, t: 20.2 }, null]);
  // Màn không có mốc riêng, băng đang ở vùng chứa màn: giữ vị trí, trả về vùng giữ (giao diện không để băng kéo về)
  const half = trackExam([[1, 1], [3, 7.4], [7, 10.6]]);
  half.examRun = X.setAudioAt(at(half, 2), { i: 0, t: 3 });
  r = X.resume(half, T0);
  assert.deepEqual([where(half, r.run), clone(r.audioAt), r.hold], ['listening:2', { i: 0, t: 3 }, '0:0']);
  // Màn đáp án Part, phần đọc: không đụng tới
  T.examRun = X.setAudioAt(X.next(at(T, 6), T, T0), { i: 0, t: 77 });
  assert.deepEqual([X.resume(T, T0).run.phase, clone(X.resume(T, T0).audioAt)], ['partcheck', { i: 0, t: 77 }]);
});

// ---------- Trang thi: trình phát thật của giao diện với âm thanh giả ----------
/** Trang thi trong vm: vẽ lại như router (render rồi mount lại), trình xử lý theo bộ chọn. */
function pageFor(ex) {
  FakeAudio.all.length = 0;
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; }, ui: () => ui };',
  });
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const handlers = {};
  const root = { querySelector: () => null, querySelectorAll: () => [] };
  const ctx = {
    state: s, params: { id: ex.id }, query: {}, rerenders: 0,
    on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, navigate() {}, setQuery() {},
    rerender: () => { ctx.rerenders += 1; page.render(ctx); page.mount(root, ctx); },
  };
  const E = T.exam;
  const mount = () => { T.__exam.attach(ex.id); page.mount(root, ctx); };
  const click = (sel, dataset = {}) => handlers[`click ${sel}`]({}, { dataset, closest: () => null, setAttribute() {} });
  const goto = (no) => click('[data-goto]', { goto: String(E.items(ex).find((x) => x.no === no && x.section === 'listening').idx) });
  const cmd = (c) => click('[data-cmd]', { cmd: c });
  const now = () => { const r = ex.examRun; return r.phase === 'directions' ? `directions:P${r.part}` : `${r.phase}:${E.items(ex)[r.idx].no}`; };
  return { T, E, ex, page, ctx, mount, click, goto, cmd, now, audio: () => FakeAudio.all[0], ui: () => T.__exam.ui() };
}
const tick = (a, t) => { a._t = t; a.fire('timeupdate'); };

test('Trang thi, lỗi A (Luyện, phiếu trả lời, băng theo Part): bấm số 6, Next, Tiếp tục → băng Part 2 từ đầu, màn Directions Part 2; timeupdate không kéo con trỏ về câu 6', () => {
  const P = pageFor(tapesExam());
  P.ex.examRun = P.E.begin(P.ex, { mode: 'luyen', now: Date.now() });
  P.mount();
  const a = P.audio();
  assert.deepEqual([a.src, a.paused], ['tai-lieu/de/part1.mp3', false]);
  tick(a, 30);
  assert.equal(P.now(), 'listening:1');
  P.goto(6);
  assert.deepEqual([P.now(), a.src, a.currentTime], ['listening:6', 'tai-lieu/de/part1.mp3', 75], 'bấm số 6: băng tới mốc câu 6');
  tick(a, 77.36);
  P.cmd('next');
  assert.equal(P.now(), 'partcheck:6');
  assert.equal(a.paused, true, 'màn đáp án Part: băng dừng ở 77,36 s');
  assert.equal(a.currentTime, 77.36);
  P.cmd('next'); // Tiếp tục
  assert.equal(P.now(), 'directions:P2');
  assert.deepEqual([a.src, a.currentTime, a.paused], ['tai-lieu/de/part2.mp3', 0, false], 'băng Part 2 phát từ đầu');
  assert.deepEqual(clone(P.ex.examRun.audioAt), { i: 1, t: 0 }, 'vị trí nghe lưu cùng màn (tải lại trang tiếp tục đúng chỗ)');
  for (const t of [0.2, 1.5, 4, 12]) {
    tick(a, t);
    assert.equal(P.now(), 'directions:P2', `giây ${t} của băng Part 2: vẫn Directions Part 2`);
  }
  tick(a, 20.1);
  assert.equal(P.now(), 'listening:7', 'tới mốc câu 7');
  // Back về câu 6 (đã khoá), rồi băng Part 1 hết: sang Part 2 (đáp án Part 1 đã xem)
  P.cmd('prev');
  assert.deepEqual([P.now(), a.src, a.currentTime], ['listening:6', 'tai-lieu/de/part1.mp3', 75]);
  tick(a, 76);
  assert.equal(P.now(), 'listening:6');
  a.fire('ended');
  assert.deepEqual([a.src, a.currentTime], ['tai-lieu/de/part2.mp3', 0]);
  assert.equal(P.now(), 'directions:P2');
});

test('Trang thi: đang dừng thì thao tác tay chỉ đặt chỗ (giữ dừng); tệp theo câu, một tệp liền; Nghe lại màn này; Thi thật không tua; màn không có mốc riêng không bị kéo về', () => {
  // Băng theo Part, đang dừng: bấm số câu cùng băng, khác băng
  const P = pageFor(tapesExam());
  P.ex.examRun = P.E.begin(P.ex, { mode: 'luyen', now: Date.now() });
  P.mount();
  const a = P.audio();
  tick(a, 30);
  P.click('[data-action="audio-toggle"]');
  assert.deepEqual([a.paused, P.ui().paused], [true, true]);
  P.goto(4);
  assert.deepEqual([P.now(), a.currentTime, a.paused], ['listening:4', 55, true]);
  P.goto(9);
  assert.deepEqual([P.now(), a.src, a.currentTime, a.paused], ['listening:9', 'tai-lieu/de/part2.mp3', 36, true]);
  P.click('[data-action="audio-toggle"]');
  assert.deepEqual([a.paused, a.src, a.currentTime], [false, 'tai-lieu/de/part2.mp3', 36], 'Phát tiếp từ chỗ mới');
  // Nghe lại màn này: về mốc của màn đang hiện
  tick(a, 41);
  P.click('[data-action="audio-replay"]');
  assert.deepEqual([P.now(), a.currentTime], ['listening:9', 36]);

  // Tệp theo câu: Next từ câu 3 → đáp án Part 1 → Tiếp tục: đoạn directions-2 từ đầu; hết đoạn → câu 7
  const C = pageFor(clipsExam());
  C.ex.examRun = C.E.begin(C.ex, { mode: 'luyen', now: Date.now() });
  C.mount();
  const c = C.audio();
  assert.equal(C.now(), 'listening:1', 'không có directions-1: đoạn câu 1 phát là màn câu 1');
  C.cmd('next');
  assert.deepEqual([C.now(), c.src], ['listening:2', 'tai-lieu/de/q2.mp3']);
  C.cmd('next');
  C.cmd('next');
  assert.equal(C.now(), 'partcheck:3');
  C.cmd('next');
  assert.deepEqual([C.now(), c.src, c.currentTime, c.paused], ['directions:P2', 'tai-lieu/de/directions2.mp3', 0, false]);
  c.fire('ended');
  assert.deepEqual([C.now(), c.src], ['listening:7', 'tai-lieu/de/q7.mp3']);

  // Một tệp liền: Tiếp tục sau đáp án Part 1 → mốc câu 7, hiện câu 7; băng không kéo về câu 3
  const K = pageFor(trackExam());
  K.ex.examRun = K.E.begin(K.ex, { mode: 'luyen', now: Date.now() });
  K.mount();
  const k = K.audio();
  tick(k, 1.2);
  K.cmd('next');
  assert.deepEqual([K.now(), k.currentTime], ['listening:2', 4.2]);
  K.cmd('next');
  tick(k, 8.1);
  K.cmd('next');
  assert.equal(K.now(), 'partcheck:3');
  K.cmd('next');
  assert.deepEqual([K.now(), k.currentTime, k.paused], ['listening:7', 10.6, false]);
  tick(k, 10.7);
  assert.equal(K.now(), 'listening:7');

  // Mốc chỉ ở câu 1, 3, 7: Next từ câu 1 sang câu 2 không tua; băng còn ở vùng câu 1 không kéo con trỏ về câu 1
  const H = pageFor(trackExam([[1, 1], [3, 7.4], [7, 10.6]]));
  H.ex.examRun = H.E.begin(H.ex, { mode: 'luyen', now: Date.now() });
  H.mount();
  const h = H.audio();
  tick(h, 2);
  H.cmd('next');
  const n = h.history.length;
  assert.equal(H.now(), 'listening:2');
  tick(h, 4);
  tick(h, 7);
  assert.deepEqual([H.now(), h.history.length], ['listening:2', n], 'giữ câu 2, không tua');
  tick(h, 7.45);
  assert.equal(H.now(), 'listening:3', 'băng sang vùng câu 3: theo băng');

  // Thi thật (phiếu trả lời): bấm số, Next chỉ chuyển con trỏ, không đặt lại vị trí băng, không đổi băng
  const Z = pageFor(tapesExam());
  Z.ex.examRun = Z.E.begin(Z.ex, { mode: 'that', now: Date.now() });
  Z.mount();
  const z = Z.audio();
  tick(z, 30);
  const before = z.history.length;
  Z.goto(6);
  Z.cmd('next');
  Z.goto(9);
  assert.deepEqual([z.history.length, z.src, z.paused], [before, 'tai-lieu/de/part1.mp3', false], 'Thi thật: băng chạy một lần');
  assert.equal(Z.ui().hold, null);
});

// ---------- Thanh công cụ, Directions của phiếu trả lời, nút Ẩn giờ ----------
test('Thanh công cụ: Luyện có một cụm Dừng / Nghe lại / Lùi 5 giây gom ở thanh dưới, không chen vào thanh trên (không lặp trong thân màn); Thi thật, màn đáp án không có; Directions của phiếu trả lời có tiếng Việt; Ẩn giờ ≥ 24 px', () => {
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };',
  });
  const s = T.store.defaults();
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'exam');
  const show = (ex, run) => {
    if (!s.exercises.includes(ex)) s.exercises.push(ex);
    ex.examRun = run;
    T.__exam.attach(ex.id);
    return String(page.render({ state: s, params: { id: ex.id }, query: {} }));
  };
  // [thanh trên + thanh dưới, thân màn]; head: chỉ thanh trên (nút băng không nằm ở đó)
  const split = (out) => { const h = out.indexOf('</header>'); const f = out.indexOf('<footer class="exam-foot">'); return [out.slice(0, h) + out.slice(f), out.slice(h, f)]; };
  const head = (out) => out.slice(0, out.indexOf('</header>'));
  const count = (str, re) => (str.match(re) || []).length;
  const E = T.exam;
  // Đề trên màn hình (một tệp liền), Luyện, câu 1
  const K = trackExam();
  const kOut = show(K, E.next(E.begin(K, { mode: 'luyen', now: Date.now() }), K));
  let [bar, body] = split(kOut);
  assert.doesNotMatch(head(kOut), /exam-transport|data-action="audio-/, 'thanh trên không có nút băng');
  assert.ok(kOut.indexOf('exam-transport') > kOut.indexOf('<footer class="exam-foot">'), 'nút băng ở thanh dưới');
  assert.match(bar, /<span class="exam-transport" role="group" aria-label="Điều khiển băng">/);
  assert.match(bar, /data-action="audio-toggle">Dừng<\/button>/);
  assert.match(bar, /data-action="audio-replay" aria-label="Nghe lại màn này" title="Nghe lại màn này">Nghe lại<\/button>/);
  assert.match(bar, /data-action="audio-back">Lùi 5 giây<\/button>/);
  assert.equal(count(body, /data-action="audio-(toggle|replay|back)"/g), 0, 'thân màn không lặp nút băng');
  assert.match(kOut.slice(kOut.indexOf('<footer class="exam-foot">')), /data-exam-status-text/, 'dòng trạng thái băng ở thanh dưới');
  // Phiếu trả lời (băng theo Part), Luyện: nút trên thanh, không nằm trong ngăn kéo phiếu (.exam-sheet__body)
  const P = tapesExam();
  const out = show(P, E.next(E.begin(P, { mode: 'luyen', now: Date.now() }), P));
  [bar, body] = split(out);
  assert.equal(count(bar, /data-action="audio-(toggle|replay|back)"/g), 3);
  assert.equal(count(body.slice(body.indexOf('exam-sheet__body')), /data-action="audio-/g), 0, 'ngăn kéo phiếu không còn nút băng');
  // Tệp theo câu: cũng có Lùi, Tiến 5 giây (tua trong tệp đang phát, luyen-chep-7)
  const C = clipsExam();
  [bar] = split(show(C, E.next(E.begin(C, { mode: 'luyen', now: Date.now() }), C)));
  assert.match(bar, /audio-toggle/);
  assert.match(bar, /audio-back/);
  assert.match(bar, /audio-fwd/);
  // Thi thật: không có cụm điều khiển; màn đáp án Part (Luyện): không có
  assert.doesNotMatch(show(K, E.next(E.begin(K, { mode: 'that', now: Date.now() }), K)), /data-action="audio-/);
  assert.match(show(K, E.next(E.begin(K, { mode: 'that', now: Date.now() }), K)), /data-exam-volume/, 'Thi thật vẫn có Volume');
  assert.doesNotMatch(show(P, E.next(at(P, 6), P, Date.now())), /data-action="audio-/, 'màn đáp án Part');
  // Directions của phiếu trả lời: tiếng Anh kèm giải thích tiếng Việt như màn Directions đầy đủ
  const dir = show(P, E.begin(P, { mode: 'luyen', now: Date.now() }));
  const banner = dir.slice(dir.indexOf('<div class="exam-banner">'), dir.indexOf('</div>', dir.indexOf('<div class="exam-banner">')));
  assert.match(banner, /Part 1: Photographs<\/b> · <span lang="en">Look at the picture/);
  assert.match(banner, /<p class="exam-banner__vi">Nghe bốn câu mô tả bức tranh, chọn câu đúng nhất\. Các câu chỉ đọc một lần, không in ra\.<\/p>/);
  const rd = show(P, E.startReading(E.begin(P, { now: Date.now() }), P, Date.now()));
  assert.match(rd, /<p class="exam-banner__vi">Chọn từ hoặc cụm từ điền vào chỗ trống trong câu\.<\/p>/);
  assert.match(rd, /<p class="exam-banner__vi">Đồng hồ 75 phút đã chạy\.<\/p>/);
  // Nút Ẩn giờ: vùng bấm ≥ 24 × 24 px (WCAG 2.5.8)
  const css = read('css/exam.css');
  const rule = /\.exam-clock__toggle \{([^}]*)\}/.exec(css);
  assert.ok(rule, 'có luật .exam-clock__toggle');
  for (const prop of ['min-width', 'min-height']) {
    const m = new RegExp(`${prop}:\\s*(\\d+)px`).exec(rule[1]);
    assert.ok(m && Number(m[1]) >= 24, `${prop} ≥ 24px`);
  }
  // Màn hẹp: cụm nghe gọn (thanh âm lượng ngắn, không kèm chữ; aria-label "Âm lượng" giữ tên)
  const narrow = css.slice(css.indexOf('@media (max-width: 480px)'));
  assert.match(narrow.slice(0, narrow.indexOf('\n}')), /\.exam-volume__label \{ display: none; \}/);
  assert.match(out, /<input type="range"[^>]*data-exam-volume aria-label="Âm lượng">/);
});
