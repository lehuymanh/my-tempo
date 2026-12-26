/**
 * so-loi-ngay-hoc: ngày của gói đề không phải ngày người học đã học.
 *  - phong-thi-1: Sổ lỗi sai ghi và xếp theo ngày làm (rồi giờ làm), không theo ngày giao/ngày của gói.
 *  - phong-thi-4: buổi chỉ để cất đề thi thử không tính là ngày có học (chuỗi ngày, 30 ngày, tuần, tổng kết, nhắc đánh giá).
 *  - phong-thi-5: Lịch hiện bài đã làm vào ngày làm.
 *  - phong-thi-7: phút học của đề lấy thời gian thật, có trần.
 *  - phong-thi-11: Hôm nay không mời "Thi tiếp" khi Thi thật đã hết giờ.
 *  - giao-dien-chung-4: buổi tạo cho tối nay (chưa tới giờ) là "Sắp học".
 *  - giao-dien-chung-13: ô Nói, Viết chưa có số liệu không làm mờ chữ.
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

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function load(extra = []) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const TA = load();
const U = TA.util;
const TODAY = '2026-12-26';

/** Trạng thái trống có hai gói đề (ngày 12/12 và 19/12), mỗi gói một buổi chỉ chứa đề thi thử. */
function packState(T = TA) {
  const s = T.store.defaults();
  const mk = (id, date, n) => {
    const ses = T.sessions.create(s, { id, date, title: `Gói ${id}`, status: 'done' });
    ses.material = { content: 'Giới thiệu gói đề', resources: [], source: '' };
    for (let i = 1; i <= n; i++) {
      const e = T.exercises.add(s, { id: `${id}-t${i}`, sessionId: ses.id, date, title: `${id} Test ${i}`, kind: 'mock', scope: 'full', status: 'todo' });
      e.questions = [{ id: `${id}-t${i}-q1`, no: 1, prompt: 'Chọn đúng', options: ['a', 'b', 'c', 'd'], answer: 'B', part: 5 }];
    }
    return ses;
  };
  mk('ets24', '2026-12-19', 2);
  mk('ets26', '2026-12-12', 2);
  return s;
}

function submit(T, s, exId, { day, hhmm, wrong = true, seconds = 600 }) {
  const ex = s.exercises.find((e) => e.id === exId);
  const at = new Date(`${day}T${hhmm}:00`).toISOString();
  const q = ex.questions[0];
  const answers = { [q.id]: { chosen: wrong ? 0 : 1, confident: false, correct: !wrong } };
  ex.attempts = [...(ex.attempts || []), { at, answers, correct: wrong ? 0 : 1, total: 1, seconds, retry: false, exam: { mode: 'that' } }];
  Object.assign(ex, { status: 'done', correct: wrong ? 0 : 1, total: 1, doneAt: day });
  if (wrong) T.exercises.applyMistakes(s, ex, answers);
  return ex;
}

// ---------- phong-thi-1 ----------
test('phong-thi-1: lỗi mới của đề vừa thi xếp trước lỗi cũ của gói, kể cả khi gói cũ có ngày sau', () => {
  const s = packState();
  submit(TA, s, 'ets24-t1', { day: '2026-12-19', hhmm: '10:00' });
  submit(TA, s, 'ets26-t1', { day: '2026-12-26', hhmm: '09:00' }); // ngày gói 12/12, làm 26/12
  const list = TA.exercises.allMistakes(s);
  assert.equal(list[0].exercise.id, 'ets26-t1', 'lỗi vừa mắc ở đầu danh sách');
  assert.equal(list[1].exercise.id, 'ets24-t1');
  // Hai đề cùng ngày làm: đề làm sau đứng trước
  submit(TA, s, 'ets24-t2', { day: '2026-12-26', hhmm: '15:30' });
  assert.equal(TA.exercises.allMistakes(s)[0].exercise.id, 'ets24-t2');
  assert.equal(TA.exercises.mistakeDrillQueue(s, { today: TODAY, limit: 10 })[0].exercise.id, 'ets24-t2', 'ôn xoáy cũng bắt đầu từ lỗi mới nhất');
});

test('phong-thi-1: bài cũ không có lần làm vẫn xếp theo ngày làm, rồi ngày giao', () => {
  const s = packState();
  s.exercises[0].doneAt = null; s.exercises[0].date = '2026-12-01';
  s.exercises[1].date = '2026-12-05';
  assert.ok(TA.exercises.doneKey(s.exercises[1]) > TA.exercises.doneKey(s.exercises[0]));
});

test('phong-thi-1: Sổ lỗi sai ghi ngày làm và danh sách xếp mới nhất trước', () => {
  const T = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/mistakes.js']);
  const s = packState(T);
  T.store.get = () => s;
  submit(T, s, 'ets24-t1', { day: '2026-12-19', hhmm: '10:00' });
  submit(T, s, 'ets26-t1', { day: '2026-12-26', hhmm: '09:00' });
  const out = String(T.registry.pages().find((p) => p.id === 'mistakes').render({ state: s, query: { view: 'all', n: '200' } }));
  const i26 = out.indexOf('ets26 Test 1 · '), i24 = out.indexOf('ets24 Test 1 · ');
  assert.ok(i26 > 0 && i24 > 0 && i26 < i24, 'đề làm 26/12 đứng trước đề làm 19/12');
  assert.match(out.slice(i26, i26 + 60), /26\/12|26 thg 12|26/, 'ghi ngày làm 26/12, không phải 12/12');
  assert.doesNotMatch(out.slice(i26, i26 + 40), /12\/12/);
});

// ---------- phong-thi-4 ----------
test('phong-thi-4: buổi chỉ cất gói đề không tính là ngày có học', () => {
  const s = packState();
  submit(TA, s, 'ets24-t1', { day: '2026-12-25', hhmm: '20:00' });
  const act = TA.stats.activityByDay(s);
  assert.equal(act['2026-12-19'], undefined, 'ngày gói 19/12 không có hoạt động');
  assert.equal(act['2026-12-12'], undefined);
  assert.equal(act['2026-12-25'], 3, 'ngày làm thật vẫn tính');
  assert.equal(TA.stats.activeDays(s, 30, TODAY), 1);
  assert.equal(TA.stats.streak(s, '2026-12-25'), 1);
  assert.equal(TA.stats.streak(s, '2026-12-20'), 0, 'ngày gói không giữ chuỗi');
  const tp = TA.stats.todayProgress(s, '2026-12-19');
  assert.equal(tp.sessions, 0);
  assert.equal(tp.done, false);
  const d = TA.stats.weeklyDigest(s, { today: '2026-12-19' });
  assert.equal(d.sessionsDone, 0);
  assert.equal(d.activeDays, 0);
  // Không còn nhắc "buổi gần đây chưa tự đánh giá" cho gói đề
  assert.ok(!TA.stats.focus(s, '2026-12-20').some((t) => /chưa tự đánh giá/.test(t.text)));
});

test('phong-thi-4: buổi lớp thật (có giờ, ghi chú hay mục tiêu) vẫn tính, kể cả khi có đề thi thử', () => {
  const s = packState();
  const ses = s.sessions[0];
  assert.equal(TA.sessions.examOnly(s, ses), true);
  ses.time = '19:00';
  assert.equal(TA.sessions.examOnly(s, ses), false);
  ses.time = ''; ses.notes.main = 'ghi chú của tôi';
  assert.equal(TA.sessions.examOnly(s, ses), false);
  ses.notes.main = ''; ses.reflection.confidence = 3;
  assert.equal(TA.sessions.examOnly(s, ses), false);
  ses.reflection.confidence = null;
  const klass = TA.sessions.create(s, { date: '2026-12-10', status: 'done', title: 'Lớp' });
  assert.equal(TA.stats.activityByDay(s)['2026-12-10'], 5, 'buổi không có bài nào vẫn là buổi lớp');
  TA.exercises.add(s, { sessionId: klass.id, date: '2026-12-10', title: 'BTVN', kind: 'homework', scope: '5' });
  assert.equal(TA.stats.activityByDay(s)['2026-12-10'], 5, 'có bài về nhà thì không phải buổi cất đề');
});

test('phong-thi-4: Lịch không đếm gói đề là buổi đã học', () => {
  const T = load(['js/features/shared/views.js', 'js/features/calendar.js']);
  const s = packState(T);
  T.store.get = () => s;
  const page = T.registry.pages().find((p) => p.id === 'calendar');
  const out = String(page.render({ state: s, query: { m: '2026-12', d: TODAY } }));
  assert.match(out, /2 buổi trong tháng · đã học 0/);
});

// ---------- phong-thi-5 ----------
test('phong-thi-5: Lịch hiện đề đã làm vào ngày làm', () => {
  const T = load(['js/features/shared/views.js', 'js/features/calendar.js']);
  const s = packState(T);
  T.store.get = () => s;
  submit(T, s, 'ets24-t1', { day: TODAY, hhmm: '09:00' });
  const page = T.registry.pages().find((p) => p.id === 'calendar');
  const out = String(page.render({ state: s, query: { m: '2026-12', d: TODAY } }));
  assert.match(out, /Bài tập \(1\)/);
  assert.match(out, /Đã làm ngày này/);
  assert.match(out, /ets24 Test 1/);
  assert.doesNotMatch(out, /Không có bài tập/);
  // Ngày giao (19/12) vẫn có đề đó, không mất
  const out19 = String(page.render({ state: s, query: { m: '2026-12', d: '2026-12-19' } }));
  assert.match(out19, /Bài tập \(2\)/);
  assert.doesNotMatch(out19, /Đã làm ngày này/);
});

// ---------- phong-thi-7 ----------
test('phong-thi-7: đề làm 121 phút tính 121 phút, không phải 10', () => {
  const s = packState();
  const ex = submit(TA, s, 'ets24-t1', { day: TODAY, hhmm: '09:00', seconds: 121 * 60 });
  ex.total = 200; ex.attempts[0].total = 200;
  assert.equal(Math.round(TA.exercises.studyMinutes(ex, (d) => d === TODAY)), 121);
  const tp = TA.stats.todayProgress(s, TODAY);
  assert.equal(tp.minutes, 121);
  const d = TA.stats.weeklyDigest(s, { today: TODAY });
  assert.ok(d.totalMinutes >= 121 && d.totalMinutes < 130, `tổng kết ${d.totalMinutes}`);
});

test('phong-thi-7: trần cho đề để mở qua đêm; bài không đo được giờ vẫn 10 phút; hai lần trong ngày cộng lại', () => {
  const s = packState();
  const ex = submit(TA, s, 'ets24-t1', { day: TODAY, hhmm: '09:00', seconds: 11 * 3600 });
  ex.attempts[0].total = 200;
  assert.equal(Math.round(TA.exercises.studyMinutes(ex, (d) => d === TODAY)), 180, 'trần 3 giờ');
  const quiz = TA.exercises.add(s, { title: 'Bài nhỏ', kind: 'homework', scope: '5', status: 'done', doneAt: TODAY, date: TODAY });
  assert.equal(TA.exercises.studyMinutes(quiz, (d) => d === TODAY), 10, 'không có lần làm: 10 phút như trước');
  quiz.attempts = [
    { at: `${TODAY}T08:00:00`, total: 10, seconds: 300, answers: {} },
    { at: `${TODAY}T20:00:00`, total: 10, seconds: 7 * 3600, answers: {} },
  ];
  // 5 phút + trần của 10 câu (15 phút)
  assert.equal(Math.round(TA.exercises.studyMinutes(quiz, (d) => d === TODAY)), 20);
  // Lần làm của ngày khác không cộng vào ngày này
  quiz.attempts[0].at = '2026-12-20T08:00:00';
  assert.equal(Math.round(TA.exercises.studyMinutes(quiz, (d) => d === TODAY)), 15);
});

// ---------- giao-dien-chung-4 ----------
test('giao-dien-chung-4: buổi tạo cho hôm nay chưa tới giờ là Sắp học, tới giờ rồi hoặc không giờ là Đã học', () => {
  const s = TA.store.defaults();
  const now = new Date();
  const hh = (m) => { const d = new Date(now.getTime() + m * 60000); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const today = U.todayISO();
  // Quanh nửa đêm giờ cộng thêm có thể sang ngày khác: bỏ qua phép thử đó
  if (new Date(now.getTime() + 120 * 60000).getDate() === now.getDate()) {
    assert.equal(TA.sessions.create(s, { date: today, time: hh(120) }).status, 'planned');
  }
  assert.equal(TA.sessions.create(s, { date: today, time: '00:00' }).status, 'done');
  assert.equal(TA.sessions.create(s, { date: today }).status, 'done', 'không ghi giờ: như quy tắc cũ');
  assert.equal(TA.sessions.create(s, { date: U.addDays(today, 1), time: '19:00' }).status, 'planned');
  assert.equal(TA.sessions.create(s, { date: U.addDays(today, -1) }).status, 'done');
  assert.equal(TA.sessions.create(s, { date: today, time: hh(120), status: 'off' }).status, 'off', 'trạng thái truyền vào được giữ');
});

// ---------- phong-thi-11 ----------
test('phong-thi-11: Hôm nay mời xem kết quả khi Thi thật đã hết giờ, còn giờ thì vẫn mời thi tiếp', () => {
  const T = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/dashboard.js']);
  const s = T.store.defaults();
  T.content.sync(s, clone(compile(check(loadAll(PATHS.examples)))));
  T.store.get = () => s;
  const mock = s.exercises.find((e) => e.exam);
  for (const e of s.exercises) e.dueDate = '';
  const hero = T.registry.widgets().find((w) => w.id === 'hero');
  const past = Date.now() - 3 * 3600 * 1000;
  // Đã hết giờ: hạn chót của phần đọc đã qua
  let run = T.exam.startReading(T.exam.begin(mock, { now: past }), mock, past);
  mock.examRun = run;
  let out = String(hero.render({ state: s, today: U.todayISO() }));
  assert.match(out, /data-exam-shortcut[\s\S]*Đã hết giờ, mở để xem kết quả/);
  assert.match(out, /Xem kết quả<\/a>/);
  assert.doesNotMatch(out, /Thi tiếp từ chỗ đã dừng/);
  // Còn giờ
  run = T.exam.startReading(T.exam.begin(mock, { now: Date.now() }), mock, Date.now());
  mock.examRun = run;
  out = String(hero.render({ state: s, today: U.todayISO() }));
  assert.match(out, /Thi tiếp từ chỗ đã dừng/);
  assert.match(out, />Thi tiếp<\/a>/);
  // Luyện quá giờ vẫn làm tiếp được
  run = T.exam.startReading(T.exam.begin(mock, { now: past, mode: 'luyen' }), mock, past);
  mock.examRun = run;
  out = String(hero.render({ state: s, today: U.todayISO() }));
  assert.match(out, /Thi tiếp từ chỗ đã dừng/);
});

// ---------- giao-dien-chung-13 ----------
test('giao-dien-chung-13: ô chưa có số liệu không dùng opacity làm mờ chữ', () => {
  const css = read('css/pages.css');
  const rule = css.split('\n').filter((l) => /\.skill-tile\.is-unavailable/.test(l));
  assert.ok(rule.length > 0);
  for (const l of rule) assert.doesNotMatch(l, /^\.skill-tile\.is-unavailable\s*\{[^}]*opacity/, 'không mờ cả ô');
});
