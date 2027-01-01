/** Kiểm thử giờ luyện đặt từng phút: theo Part, theo cụm, biên và giá trị hỏng, đồng hồ, kết quả; Thi thật không đổi. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const FILES = ['core/namespace', 'core/utils', 'core/html', 'core/markdown', 'core/icons', 'core/events', 'core/storage', 'core/store', 'core/registry',
  'domain/toeic', 'domain/srs', 'domain/fsrs', 'domain/sessions', 'domain/vocab', 'domain/exercises', 'domain/dictations', 'domain/stats',
  'domain/content-sync', 'domain/seed', 'domain/exam', 'features/shared/views', 'features/exam'];

function load(stored = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Blob: class {},
    localStorage: { getItem: (k) => stored[k] ?? null, setItem(k, v) { stored[k] = v; } }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: window.document = { activeElement: null, querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of FILES) {
    let src = fs.readFileSync(path.join(ROOT, 'js', `${f}.js`), 'utf8');
    if (f === 'features/exam') {
      const tail = src.lastIndexOf('})(window.TA);');
      src = `${src.slice(0, tail)}  TA.__exam = { paintMinutes, attach(id) { ui = fresh(id); ui.attached = true; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  window.TA.__win = window;
  return window.TA;
}

const TA = load();
const X = TA.exam;
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const at = (minutes) => T0 + minutes * 60000;
const isoAt = (minutes) => new Date(at(minutes)).toISOString();
const q = (no) => ({ id: `q${no}`, no, part: TA.toeic.partOfNo(no), choices: TA.toeic.partOfNo(no) === '2' ? 3 : 4, answer: 'A', answerSource: 'tai-lieu' });
const exam = (nos, over = {}) => ({ id: 'de', title: 'Đề', kind: 'mock', scope: 'full', exam: { layout: 'cbt' }, questions: nos.map(q), attempts: [], ...over });
const full = () => exam(Array.from({ length: 200 }, (_, i) => i + 1));
const rowsOf = (t) => Object.fromEntries(t.rows.map((r) => [r.key, r.minutes]));
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);

test('Giờ luyện: mỗi Part đặt được chính xác từng phút; không đặt thì đúng chuẩn cũ', () => {
  const ex = full();
  const std = { 1: 5, 2: 10, 3: 17, 4: 13, 5: 23, 6: 12, 7: 40 };
  for (const [p, m] of Object.entries(std)) {
    assert.deepEqual([X.practiceTime([p], 0, ex).minutes, X.practiceTime([p], 0, ex).custom], [m, false], `Part ${p} chuẩn`);
    for (const n of [1, m - 1, m + 1, 180]) {
      const t = X.practiceTime([p], 0, ex, { [p]: n });
      assert.deepEqual([t.minutes, t.standard, t.custom], [n, m, true], `Part ${p}: ${n} phút`);
      const run = X.begin(ex, { mode: 'luyen', now: T0, parts: [p], minutes: { [p]: n } });
      assert.equal(run.deadlines[Number(p) <= 4 ? 'listening' : 'reading'], isoAt(n), `đồng hồ Part ${p}`);
    }
  }
});

test('Cụm: tổng bằng đúng tổng các Part; đổi một Part chỉ đổi Part đó; phút của Part ngoài phạm vi bị bỏ qua', () => {
  const ex = full();
  const R = X.practiceTime(['5', '6', '7'], 0, ex);
  assert.deepEqual([rowsOf(clone(R)), R.minutes], [{ 5: 23, 6: 12, 7: 40 }, 75]);
  const r2 = X.practiceTime(['5', '6', '7'], 0, ex, { 6: 9, 2: 99 });
  assert.deepEqual([rowsOf(clone(r2)), r2.minutes], [{ 5: 23, 6: 9, 7: 40 }, 72]);
  const L = X.practiceTime(['1', '2', '3', '4'], 0, ex, { 1: 4, 3: 18 });
  assert.deepEqual([rowsOf(clone(L)), L.minutes, L.clock], [{ 1: 4, 2: 10, 3: 18, 4: 13 }, 45, 'listening']);
  // Mọi phạm vi, đề đủ và đề rất ngắn: tổng các dòng chuẩn luôn bằng phút chuẩn
  for (const e of [ex, exam([1, 7, 8, 32, 33, 71, 101, 102, 131, 147]), exam([101, 131, 147], { exam: { timing: { reading: 1 } } }), exam([5, 40, 101, 140, 150], { exam: { timing: { reading: 35 } } })]) {
    for (const s of X.PRACTICE_SCOPES) {
      if (s.parts && !s.parts.every((p) => e.questions.some((x) => x.part === p))) continue;
      const t = X.practiceTime(s.parts, 0, e);
      assert.equal(total(rowsOf({ rows: t.rows.filter((r) => r.section === t.clock) })), t.standard, `${s.id}: ${t.standard} phút`);
      assert.equal(t.minutes, t.standard);
    }
  }
});

test('Đặt tổng của cụm: chia lại cho các Part, cộng đúng từng phút, Part nào cũng ít nhất 1 phút; ±1 chỉ đổi một Part', () => {
  const rows = X.practiceTime(['5', '6', '7'], 0, full()).rows;
  for (let n = 3; n <= 540; n += 1) {
    const m = clone(X.spreadMinutes(rows, n));
    assert.equal(total(m), n);
    assert.ok(Object.values(m).every((v) => v >= 1 && v <= 180), `${n}: ${JSON.stringify(m)}`);
  }
  for (const n of [74, 76]) {
    const m = clone(X.spreadMinutes(rows, n));
    assert.deepEqual(clone(rows.map((r) => Math.abs(m[r.key] - r.minutes))).sort(), [0, 0, 1], `${n} phút`);
  }
  assert.equal(total(clone(X.spreadMinutes(rows, 1))), 3, 'ba Part: ít nhất 3 phút');
  assert.equal(total(clone(X.spreadMinutes(rows, 9999))), 540);
  assert.deepEqual(clone(X.spreadMinutes(rows, '')), {});
});

test('Giá trị hỏng: trống, chữ, vô hạn thì bỏ; số lẻ làm tròn; ngoài khoảng về biên 1–180; khoá lạ bỏ', () => {
  for (const v of ['', '  ', 'abc', null, undefined, NaN, Infinity, true, [], {}]) assert.equal(X.minuteValue(v), null, String(v));
  assert.deepEqual([X.minuteValue('7'), X.minuteValue(7.4), X.minuteValue(7.5), X.minuteValue(0), X.minuteValue(-5), X.minuteValue(181)], [7, 7, 8, 1, 1, 180]);
  assert.deepEqual(clone(X.cleanMinutes({ 5: '9', 6: 'x', 8: 3, 0: 3, R: 20, __proto__: { 7: 1 } })), { 5: 9, R: 20 });
  for (const bad of [null, 'x', [1, 2], 5]) assert.deepEqual(clone(X.cleanMinutes(bad)), {});
  const ex = full();
  const run = X.begin(ex, { mode: 'luyen', now: T0, parts: ['5'], minutes: { 5: 'abc' } });
  assert.deepEqual([run.minutes, 'partMinutes' in run], [23, false], 'giá trị hỏng: về giờ chuẩn');
});

test('Thi thật: bỏ qua phút tự đặt, giống hệt khi không truyền', () => {
  const ex = full();
  const minutes = { 1: 1, 5: 1, 6: 1, 7: 1 };
  const a = X.begin(ex, { mode: 'that', now: T0 });
  const b = X.begin(ex, { mode: 'that', now: T0, minutes, parts: ['5'] });
  assert.deepEqual(clone(b), clone(a));
  assert.equal(X.startReading(b, ex, T0).deadlines.reading, isoAt(75));
  const readOnly = X.begin(exam([101, 131, 147]), { mode: 'that', now: T0, minutes });
  assert.equal(readOnly.deadlines.reading, isoAt(75));
  assert.equal(X.tick(readOnly, at(75)).autoSubmit, true);
});

test('Cả đề và trộn Part: đổi phút đọc thì phần nghe vẫn theo băng; đổi phút nghe thì hai phần có đồng hồ riêng', () => {
  const ex = full();
  const readOnly = X.begin(ex, { mode: 'luyen', now: T0, minutes: { 5: 20 } });
  assert.deepEqual([readOnly.minutes, readOnly.deadlines.listening, 'listenMinutes' in readOnly], [72, null, false]);
  assert.equal(X.startReading(readOnly, ex, T0).deadlines.reading, isoAt(72));
  const both = X.begin(ex, { mode: 'luyen', now: T0, parts: ['2', '5'], minutes: { 2: 8, 5: 21 } });
  assert.deepEqual([both.listenMinutes, both.minutes, both.deadlines.listening], [8, 21, isoAt(8)]);
  assert.equal(X.tick(both, at(3)).remaining, 300);
  const late = X.tick(both, at(9));
  assert.deepEqual([late.remaining, late.expired, late.autoSubmit], [0, true, false]);
  const r = X.startReading(both, ex, at(10));
  assert.equal(r.deadlines.reading, isoAt(31), 'phần đọc đếm đủ 21 phút từ lúc vào Reading');
  assert.equal(X.tick(r, at(10)).remaining, 21 * 60);
  const untimed = X.begin(ex, { mode: 'luyen', now: T0, untimed: true, minutes: { 2: 8, 5: 21 } });
  assert.deepEqual([untimed.deadlines.listening, X.startReading(untimed, ex, T0).deadlines.reading], [null, null]);
});

test('Đồng hồ 1 và 7 phút: đếm đúng, làm tiếp giữ hạn cũ, hết giờ ở Luyện không tự nộp', () => {
  const ex = exam([101, 102]);
  for (const n of [1, 7]) {
    ex.examRun = X.begin(ex, { mode: 'luyen', now: T0, parts: ['5'], minutes: { 5: n } });
    assert.equal(X.clock(X.tick(ex.examRun, T0).remaining), `${n}:00`);
    assert.equal(X.tick(ex.examRun, at(n) - 1000).remaining, 1);
    const back = X.resume(ex, at(n) - 30000);
    assert.equal(X.tick(back.run, at(n) - 30000).remaining, 30);
    const end = X.tick(ex.examRun, at(n));
    assert.deepEqual([end.remaining, end.expired, end.autoSubmit], [0, true, false]);
  }
  assert.equal(X.tick(X.begin(ex, { mode: 'luyen', now: T0, parts: ['5'], minutes: { 5: 5 } }), T0).warn, null, '5 phút: không cảnh báo ngay lúc vào');
});

test('Kết quả: ghi số phút đã đặt, giới hạn đúng từng phần; đề đọc 1 phút thì cửa sổ cuối là 1 phút', () => {
  const s = TA.store.defaults();
  const done = (ex, opts, answers, end) => {
    s.exercises = [ex];
    const r0 = X.begin(ex, { mode: 'luyen', now: T0, ...opts });
    ex.examRun = { ...(r0.section === 'reading' ? r0 : X.startReading(r0, ex, at(6)) ), answers };
    return X.finish(s, ex, end).attempt;
  };
  const ex = exam([7, 8, 101, 102, 131]);
  const a = done(ex, { minutes: { 2: 5, 5: 3, 6: 2 } }, { q101: { chosen: 0, at: isoAt(8) }, q131: { chosen: 1, at: isoAt(13) } }, at(13));
  assert.deepEqual(clone([a.exam.parts, a.exam.minutes, a.exam.listenMinutes, a.exam.partMinutes]), [null, 5, 5, { 2: 5, 5: 3, 6: 2 }], 'cả đề cũng giữ phút đã đặt');
  const t = X.timing(ex, a);
  assert.deepEqual([t.listening.seconds, t.listening.limit], [360, 300]);
  assert.deepEqual([t.reading.seconds, t.reading.limit, t.reading.over], [420, 300, 120]);
  assert.deepEqual(clone(t.parts.map((p) => [p.part, p.seconds, p.goal])), [['5', 120, 180], ['6', 300, 120]]);
  const one = exam([101, 102]);
  const b = done(one, { parts: ['5'], minutes: { 5: 1 } }, { q101: { chosen: 0, at: isoAt(0.5) } }, at(1));
  const t1 = X.timing(one, b);
  assert.deepEqual([t1.reading.limit, t1.reading.over, t1.lastMinute.window, t1.lastMinute.from], [60, 0, 60, isoAt(0)]);
  const plain = exam([101, 102]);
  assert.equal('partMinutes' in done(plain, { parts: ['5'] }, {}, at(1)).exam, false, 'giờ chuẩn: không ghi thêm gì');
});

test('Đề có câu không rõ Part: đặt phút cho cả phần', () => {
  const ex = { ...exam([]), scope: 'R', questions: [{ id: 'a', choices: 4 }, { id: 'b', choices: 4 }], exam: { timing: { reading: 10 } } };
  const t = X.practiceTime(null, 0, ex, { R: 11 });
  assert.deepEqual(clone([rowsOf(t), t.minutes, t.standard]), [{ R: 11 }, 11, 10]);
});

test('Màn bắt đầu và phòng thi: ô gõ bước 1 phút, nút ±1 có tên, phút đã nhớ của đề; dữ liệu nhớ bị hỏng thì về chuẩn', () => {
  const KEY = 'nhip-toeic:exam-minutes';
  const view = (saved, run) => {
    const T = load({ [KEY]: saved });
    const s = T.store.defaults();
    const ex = exam([7, 8, 101, 102, 131]);
    s.exercises.push(ex);
    if (run) { ex.examRun = T.exam.begin(ex, run); T.__exam.attach(ex.id); }
    return String(T.registry.pages().find((p) => p.id === 'exam').render({ state: s, params: { id: ex.id }, query: { mode: 'luyen' } }));
  };
  let out = view(JSON.stringify([['khac', { 5: 50 }], ['de', { 5: 9, 6: 'x' }]]));
  for (const key of ['listening', 'reading', '2', '5', '6']) assert.match(out, new RegExp(`data-minute-row="${key}"`));
  assert.doesNotMatch(out, /data-minute-row="7"/, 'đề không có Part 7');
  assert.match(out, /type="number" inputmode="numeric" min="1" max="180" step="1" data-minute-input aria-label="Số phút, Part 5"/);
  for (const label of ['Tổng|Listening', 'Part 2', 'Part 5', 'Part 6']) {
    assert.match(out, new RegExp(`data-minute-step="-1" aria-label="Bớt 1 phút – (${label})"`));
    assert.match(out, new RegExp(`data-minute-step="1" aria-label="Thêm 1 phút – (${label})"`));
  }
  assert.match(out, /name="minutes" value="\{&quot;5&quot;:9\}"|name="minutes" value="\{&#34;5&#34;:9\}"/);
  assert.doesNotMatch(out, /5 phút<\/button>/);
  for (const bad of ['{', '5', '[null,["de"]]', '[["de",[1]]]']) assert.match(view(bad), /name="minutes" value="\{\}"/, bad);
  out = text(view('[]', { mode: 'luyen', now: T0, parts: ['5', '6'], minutes: { 5: 7, 6: 4 } }));
  assert.match(out, /Đồng hồ 11 phút đã chạy/);
  assert.match(out, /Bạn đặt 7 phút cho Part 5\./);
  assert.doesNotMatch(text(view('[]', { mode: 'that', now: T0, minutes: { 2: 7 } })), /Bạn đặt/);
});

/** Biểu mẫu giả tối thiểu cho paintMinutes: dòng tổng của hai phần, dòng từng Part, nút Về giờ chuẩn; focus() ghi vào activeElement. */
function minuteForm(doc, parts) {
  const el = (dataset = {}) => ({ dataset, attrs: {}, hidden: false, disabled: false, value: '', textContent: '',
    setAttribute(k, v) { this.attrs[k] = v; }, focus() { doc.activeElement = this; } });
  const row = (key) => {
    const kids = { '[data-minute-input]': el(), '[data-minute-name]': el(), '[data-minute-std]': el(), '[data-minute-step="-1"]': el(), '[data-minute-step="1"]': el() };
    return Object.assign(el({ minuteRow: key }), { kids, querySelector: (s) => kids[s] || null });
  };
  const rows = Object.fromEntries(['listening', 'reading', ...parts].map((k) => [k, row(k)]));
  const reset = el(), box = el();
  return {
    rows, reset,
    input: (k) => rows[k].kids['[data-minute-input]'], step: (k, n) => rows[k].kids[`[data-minute-step="${n}"]`],
    querySelector: (s) => (s === '[data-minute-reset]' ? reset : s === '[data-minute-parts]' ? box : rows[(s.match(/data-minute-row="(\w+)"/) || [])[1]] || null),
    querySelectorAll: () => parts.map((k) => rows[k]),
  };
}

test('Tiêu điểm: nút ±1 hoặc Về giờ chuẩn bị khoá khi đang giữ tiêu điểm thì chuyển sang ô số phút, không rơi về body', () => {
  const T = load();
  const doc = T.__win.document;
  const ex = full();
  const paint = (form, parts, custom, untimed = false) => T.__exam.paintMinutes(form, T.exam.practiceTime(parts, 0, ex, custom), untimed);
  const R = ['5', '6', '7'];
  const form = minuteForm(doc, R);
  // Part 5 xuống 1 phút, rồi lên 180 phút
  for (const [n, minutes] of [[-1, 1], [1, 180]]) {
    paint(form, R, { 5: 90 });
    form.step('5', n).focus();
    paint(form, R, { 5: minutes });
    assert.equal(form.step('5', n).disabled, true);
    assert.equal(doc.activeElement, form.input('5'), `nút ${n}`);
  }
  // Tổng cụm xuống đáy: ô của dòng tổng
  form.step('reading', -1).focus();
  paint(form, R, { 5: 1, 6: 1, 7: 1 });
  assert.equal(doc.activeElement, form.input('reading'));
  // Về giờ chuẩn: ô đầu tiên đang hiện (phạm vi chỉ có phần đọc thì là Tổng Reading, không phải dòng Listening đang ẩn)
  form.reset.focus();
  paint(form, R, {});
  assert.deepEqual([form.reset.disabled, form.rows.listening.hidden], [true, true]);
  assert.equal(doc.activeElement, form.input('reading'));
  // Nút còn bấm được, hoặc tiêu điểm đang ở chỗ khác: không giành tiêu điểm
  form.step('6', -1).focus();
  paint(form, R, { 6: 5 });
  assert.equal(doc.activeElement, form.step('6', -1));
  const other = {};
  doc.activeElement = other;
  paint(form, R, { 5: 1, 6: 1, 7: 1 });
  paint(form, R, {}, true);
  assert.equal(doc.activeElement, other);
  // Tên nút của dòng tổng đổi theo phạm vi
  paint(form, R, {});
  assert.equal(form.step('reading', 1).attrs['aria-label'], 'Thêm 1 phút – Tổng Reading');
  paint(form, ['5'], {});
  assert.equal(form.step('reading', -1).attrs['aria-label'], 'Bớt 1 phút – Part 5');
});
