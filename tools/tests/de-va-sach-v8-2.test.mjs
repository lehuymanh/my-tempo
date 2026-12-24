/**
 * v8-2 Đề & sách: một trang thay Bài tập (#/de-sach, đường cũ #/practice vẫn mở), nút "+ Thêm" gom mọi cách đưa đề vào,
 * ba tab, thẻ đề (Thi thật, Luyện theo Part, Xem lại lần cuối, Lỗi của đề này), màn giới thiệu chọn sẵn chế độ từ nút trên thẻ,
 * danh sách lần thi bấm được, Sổ lỗi sai lọc theo đề và "Mở bài" tới đúng câu, ô điểm khoá với đề phòng thi tự chấm,
 * lối tắt vào đề ở trang chủ, gói .zip tự nhận ra đề hay sách, lỗi nhập gói bằng lời thường. Dữ liệu đều là bài mẫu hoặc tự đặt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadAll, check, compile, PATHS } from '../lib/content.mjs';
import { writeZip } from '../lib/zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/practice.js', 'js/features/exam.js',
  'js/features/mistakes.js', 'js/features/dashboard.js'];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob, TextDecoder,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}

const EXAMPLES = compile(check(loadAll(PATHS.examples)));
function setup() {
  const T = load();
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  T.store.get = () => s;
  T.viz = { bindTips() {} };
  return { T, s, mock: s.exercises.find((e) => e.exam) };
}
/** Đề tự đặt có chữ câu hỏi (không phải phiếu trả lời): 2 câu Part 5. */
function textExam(T, s) {
  const ex = T.exercises.add(s, { title: 'Đề chữ tự đặt', kind: 'mock', scope: 'R', status: 'todo' });
  ex.questions = [
    { id: 't1', no: 101, part: '5', prompt: 'The shop ___ at nine.', options: ['opens', 'open', 'opening', 'opened'], answer: 'A' },
    { id: 't2', no: 102, part: '5', prompt: 'Please send the file ___ Monday.', options: ['by', 'at', 'of', 'to'], answer: 'A' },
  ];
  return ex;
}
const T0 = Date.parse('2026-10-12T12:00:00.000Z');
const pageOf = (T, id) => T.registry.pages().find((p) => p.id === id);
function render(T, s, id, query = {}, params = {}) { return String(pageOf(T, id).render({ state: s, query, params })); }
/** Một lần thi trọn đề, không trả lời câu nào (câu bỏ trống vào sổ lỗi sai). */
function sit(T, s, ex, at) { ex.examRun = T.exam.begin(ex, { now: at }); T.exam.finish(s, ex, at + 600000); }

test('Trang Đề & sách thay Bài tập ở thanh chuyển mục; đường cũ #/practice vẫn mở được; ba tab', () => {
  const { T, s } = setup();
  const p = pageOf(T, 'practice');
  assert.equal(p.path, '/de-sach');
  assert.equal(p.nav.label, 'Đề & sách');
  assert.equal(p.title, 'Đề & sách');
  const alias = pageOf(T, 'practice-cu');
  assert.equal(alias.path, '/practice');
  assert.equal(alias.nav, undefined, 'đường cũ không hiện thêm một mục ở thanh chuyển');
  const out = render(T, s, 'practice');
  for (const [tab, label] of [['de', 'Đề thi'], ['bai', 'Bài tập buổi học'], ['sach', 'Sách']]) {
    assert.match(out, new RegExp(`href="#/de-sach\\?tab=${tab}"[^>]*>[\\s\\S]*?${label}`));
  }
  assert.match(out, /href="#\/de-sach\?tab=de" aria-current="page"/, 'mặc định là tab Đề thi');
  assert.equal(T.deSach.tabOf({ status: 'todo' }), 'bai', 'đường cũ có bộ lọc bài tập: mở tab Bài tập buổi học');
  assert.equal(T.deSach.tabOf({}), 'de');
  assert.equal(T.deSach.tabOf({ tab: 'sach' }), 'sach');
  // Nút "+ Thêm": năm cách, một menu
  for (const id of ['build', 'table', 'zip', 'assistant', 'paper']) assert.match(out, new RegExp(`data-add="${id}"`));
  for (const label of ['Dựng đề từ tệp', 'Bảng đề (Excel)', 'Nhập gói .zip', 'Nhờ trợ lý', 'Ghi điểm bài làm trên giấy']) assert.ok(text(out).includes(label), label);
  assert.match(out, /aria-controls="de-add-menu"/);
});

test('Mở thẳng index.html: nút vẫn hiện, ghi rõ cần mở bằng biểu tượng Nhịp, bấm thì giải thích', async () => {
  const { T, s } = setup();
  T.storage = {};
  const out = render(T, s, 'practice');
  assert.equal((out.match(/Cần mở Nhịp bằng biểu tượng Nhịp TOEIC/g) || []).length, 3, 'dựng đề, bảng đề, gói .zip');
  const asked = [];
  const nav = [];
  T.ui = { confirm: async (o) => { asked.push(o.title); return false; } };
  T.router = { navigate: (p) => nav.push(p) };
  T.deSach.runAdd('build');
  T.deSach.runAdd('zip');
  assert.deepEqual(asked, ['Dựng đề từ tệp: cần mở Nhịp bằng biểu tượng Nhịp TOEIC', 'Nhập gói .zip: cần mở Nhịp bằng biểu tượng Nhịp TOEIC']);
  assert.deepEqual(nav, []);
  T.deSach.runAdd('assistant');
  assert.deepEqual(nav, ['/tai-len'], 'nhờ trợ lý không cần máy chủ');
  T.storage = { mode: 'server' };
  T.deSach.runAdd('build');
  T.deSach.runAdd('table');
  assert.deepEqual(nav.slice(1), ['/mock/new', '/mock/new?nguon=bang']);
  assert.doesNotMatch(render(T, s, 'practice'), /Cần mở Nhịp bằng biểu tượng/);
});

test('Gói .zip tự nhận ra đề hay sách theo tệp mô tả; tệp không phải zip báo bằng lời thường', async () => {
  const { T } = setup();
  const D = T.deSach;
  assert.equal(D.packKind(['nhip-goi-de.json', 'content/sessions/x/session.json']), 'de');
  assert.equal(D.packKind(['./nhip-goi-sach.json', 'a.json']), 'sach');
  assert.equal(D.packKind(['readme.txt']), '');
  const zipOf = (names) => new Blob([writeZip(names.map((name) => ({ name, data: '{}' })))]);
  assert.deepEqual([...await D.zipNames(zipOf(['nhip-goi-de.json', 'content/a.json']))], ['nhip-goi-de.json', 'content/a.json']);
  assert.equal(D.packKind(await D.zipNames(zipOf(['nhip-goi-sach.json', 'tai-lieu/p.webp']))), 'sach');
  await assert.rejects(() => D.zipNames(new Blob(['không phải zip, chỉ là chữ thường thôi'])), /không phải tệp \.zip/);
});

test('Lỗi nhập gói đề bằng lời thường: tệp lạ trong gói, đề dựng hỏng, zip hỏng, không phải gói đề', () => {
  const { T } = setup();
  const E = T.deSach.examPackError;
  let r = E('gói đề không dùng được: mục lạ tai-lieu/x/de.exe');
  assert.match(r.text, /^Gói có tệp lạ.*Xuất gói/);
  assert.doesNotMatch(r.text, /exam-pack/, 'người học không cần biết lệnh');
  assert.equal(r.detail, 'mục lạ tai-lieu/x/de.exe', 'chữ gốc giữ lại để hỏi trợ lý');
  r = E('gói đề không dùng được: đề trong gói không dựng lại được: q3 thiếu đáp án', 'build');
  assert.match(r.text, /Đề trong gói có lỗi nên chưa vào sổ được; đề cũ trên máy vẫn nguyên/);
  assert.match(E('gói đề không dùng được: zip bị hỏng').text, /Tệp zip bị hỏng hoặc chép chưa hết/);
  assert.match(E('gói đề không dùng được: thiếu nhip-goi-de.json').text, /không phải gói đề của Nhịp/);
  for (const m of ['PDF', 'build', 'zip', 'goi']) assert.doesNotMatch(E(m).text, /—/);
  // Máy chủ đánh dấu lỗi dựng đề để giao diện nói đúng
  assert.match(read('tools/lib/exam-pack.mjs'), /code = 'BUILD_FAILED'/);
  assert.match(read('tools/server.mjs'), /e\.code === 'BUILD_FAILED' \? \{ body: \{ code: 'build' \} \}/);
});

test('Thẻ đề: tên, số câu, điểm lần gần nhất, lỗi chưa sửa, Thi thật, Luyện theo Part, Xem lại lần cuối, Lỗi của đề này, menu ⋯', () => {
  const { T, s, mock } = setup();
  let out = render(T, s, 'practice');
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?mode=that"[^>]*>[\\s\\S]*?Thi thật`));
  assert.ok(text(out).includes(mock.title));
  assert.match(text(out), /10 câu/);
  assert.match(text(out), /Luyện theo Part/);
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?mode=luyen&scope=all"`));
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?mode=luyen&scope=5"`), 'Part có trong đề');
  assert.doesNotMatch(out, /Lỗi của đề này/, 'chưa có lỗi');
  assert.match(out, new RegExp(`data-de-edit="${mock.id}"`));
  assert.match(out, new RegExp(`data-de-delete="${mock.id}"`));
  assert.doesNotMatch(out, /Xem lại lần cuối/, 'chưa thi lần nào');
  sit(T, s, mock, T0);
  out = render(T, s, 'practice');
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?view=review"[^>]*>[\\s\\S]*?Xem lại lần cuối`));
  assert.match(text(out), /Lỗi chưa sửa 10/);
  assert.match(out, new RegExp(`href="#/mistakes\\?ex=${mock.id}"[^>]*>[\\s\\S]*?Lỗi của đề này`));
  // Đang thi dở: nút chính là Thi tiếp
  mock.examRun = T.exam.begin(mock, { now: T0 + 3600000 });
  out = render(T, s, 'practice');
  assert.match(out, new RegExp(`href="#/exam/${mock.id}"[^>]*>[\\s\\S]*?Thi tiếp`));
  assert.match(text(out), /Bạn đang làm dở đề này \(Thi thật\)/);
});

test('Màn giới thiệu chọn sẵn chế độ, Part từ nút trên thẻ; "Có giải thích ngay" là lựa chọn của Luyện, chỉ với đề có chữ', () => {
  const { T, s, mock } = setup();
  let out = render(T, s, 'exam', {}, { id: mock.id });
  assert.match(out, /<input type="radio" name="mode" value="that" checked>/, 'mặc định Thi thật');
  assert.match(out, /<div data-practice hidden>/);
  out = render(T, s, 'exam', { mode: 'luyen', scope: '5' }, { id: mock.id });
  assert.match(out, /<input type="radio" name="mode" value="luyen" checked>/);
  assert.match(out, /<div data-practice >/);
  assert.match(out, /value="5"[^>]*checked|checked[^>]*value="5"/, 'Part 5 chọn sẵn');
  assert.doesNotMatch(out, /name="explain"/, 'đề phiếu trả lời: không có giải thích ngay');
  assert.match(out, /Chấm từng câu \(đọc câu trong sách\)/);
  const tx = textExam(T, s);
  out = render(T, s, 'exam', { mode: 'luyen' }, { id: tx.id });
  assert.match(out, /<input type="checkbox" name="explain">/);
  assert.match(text(out), /Có giải thích ngay: làm từng câu của cả đề, xem đáp án và giải thích sau mỗi câu/);
  assert.doesNotMatch(out, /Làm từng câu \(có giải thích ngay\)/, 'không còn nút riêng');
  assert.match(read('js/features/exam.js'), /if \(luyen && v\.explain\) \{ ctx\.navigate\(`\/quiz\/\$\{exId\}`\); return; \}/);
});

test('Các lần thi bấm được: mở kết quả, xem lại của đúng lần đó', () => {
  const { T, s, mock } = setup();
  sit(T, s, mock, T0);
  sit(T, s, mock, T0 + 86400000);
  assert.equal(T.exam.examAttempts(mock).length, 2);
  let out = render(T, s, 'exam', {}, { id: mock.id });
  assert.match(out, new RegExp(`<a class="list-item exam-attempt" href="#/exam/${mock.id}\\?view=result&at=1">`));
  assert.match(out, new RegExp(`<a class="list-item exam-attempt" href="#/exam/${mock.id}\\?view=result&at=0">`));
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?view=review&at=1">Xem lại lần cuối`));
  assert.equal((text(out).match(/(\d+ phút|dưới 1 phút) làm bài/g) || []).length, 2, 'mỗi lần thi ghi thời gian làm bài');
  out = render(T, s, 'exam', { view: 'result', at: '0' }, { id: mock.id });
  assert.match(out, /exam-result/);
  assert.match(out, new RegExp(`view=review&at=0`), 'xem lại của lần 1');
  assert.match(out, new RegExp(`href="#/mistakes\\?ex=${mock.id}"[^>]*>[\\s\\S]*?Lỗi của đề này`));
  out = render(T, s, 'exam', { view: 'review', at: '0' }, { id: mock.id });
  assert.match(out, /id="q-q1"/, 'mỗi câu có mốc để "Mở bài" cuộn tới');
  assert.match(out, new RegExp(`href="#/exam/${mock.id}\\?view=result&at=0"`));
  // at sai: về lần gần nhất
  out = render(T, s, 'exam', { view: 'result', at: '9' }, { id: mock.id });
  assert.match(out, /exam-result/);
});

test('Sổ lỗi sai lọc theo đề; Ôn xoáy chỉ lấy lỗi của đề; "Mở bài" tới đúng câu trong màn xem lại', () => {
  const { T, s, mock } = setup();
  const p5 = s.exercises.find((e) => e.scope === '5' && (e.questions || []).length && e !== mock);
  sit(T, s, mock, T0);
  T.exercises.applyMistakes(s, p5, { [p5.questions[0].id]: { chosen: (T.exercises.keyIdx(p5.questions[0]) + 1) % 4, correct: false } });
  assert.equal(T.exam.attemptOfQuestion(mock, 'q1'), 0);
  assert.equal(T.exam.attemptOfQuestion(p5, 'q1'), -1);
  const all = render(T, s, 'mistakes', { view: 'all', n: '200' });
  assert.match(all, new RegExp(`href="#/quiz/${p5.id}">`));
  const only = render(T, s, 'mistakes', { view: 'all', n: '200', ex: mock.id });
  assert.ok(text(only).includes(`Chỉ lỗi của đề: ${mock.title}`));
  assert.match(only, /data-clear-ex/);
  assert.doesNotMatch(only, new RegExp(`#/quiz/${p5.id}`));
  assert.match(only, new RegExp(`href="#/exam/${mock.id}\\?view=review&amp;at=0#q-q1">`));
  const q = T.exercises.mistakeDrillQueue(s, { exId: mock.id, limit: 50 });
  assert.ok(q.length > 0 && q.every((m) => m.exercise.id === mock.id));
  assert.ok(T.exercises.mistakeDrillQueue(s, { limit: 50 }).some((m) => m.exercise.id === p5.id));
});

test('Đề phòng thi tự chấm: ô điểm chỉ để xem; đề làm trên giấy vẫn sửa được', () => {
  const { T, s, mock } = setup();
  sit(T, s, mock, T0);
  const panels = [];
  T.ui = { panel: (o) => panels.push(o) };
  T.forms.exercise({ ex: mock });
  const body = String(panels[0].body);
  for (const n of ['total', 'correct', 'listening', 'reading']) {
    assert.match(body, new RegExp(`name="${n}"[^>]* readonly aria-readonly="true"`), n);
  }
  assert.match(text(body), /Điểm của đề này do phòng thi tự chấm nên không sửa tay được/);
  const paper = T.exercises.add(s, { title: 'Đề trên giấy', kind: 'mock', scope: 'full', total: 200, correct: 150, status: 'done' });
  T.forms.exercise({ ex: paper });
  assert.doesNotMatch(String(panels[1].body), /readonly/);
  T.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } });
  assert.match(String(panels[2].title), /Ghi bài tập/);
  // Bài ghi tay nằm ở tab Đề thi, mục điểm trên giấy
  const out = render(T, s, 'practice');
  assert.match(text(out), /Điểm bài làm trên giấy/);
  assert.ok(text(out).includes('Đề trên giấy'));
});

test('Trang chủ: lối tắt Thi thật tới đề chưa thi (mở Nhịp → Thi thật → Vào phòng thi)', () => {
  const { T, s, mock } = setup();
  const hero = T.registry.widgets().find((w) => w.id === 'hero');
  const today = '2026-10-12';
  for (const e of s.exercises) e.dueDate = '2026-12-31';
  const p5 = s.exercises.find((e) => e.scope === '5' && (e.questions || []).length && e !== mock);
  p5.dueDate = '2026-10-01';
  let out = String(hero.render({ state: s, today }));
  assert.match(out, new RegExp(`<a class="btn btn--sm" href="#/exam/${mock.id}\\?mode=that">Thi thật</a>`));
  // Đề đã là bài đến hạn đầu tiên: không lặp lại
  p5.dueDate = '2026-12-31';
  mock.dueDate = '2026-10-01';
  out = String(hero.render({ state: s, today }));
  assert.doesNotMatch(out, /data-exam-shortcut/);
  // Đã thi rồi: không còn lối tắt; đang thi dở: Thi tiếp
  sit(T, s, mock, T0);
  out = String(hero.render({ state: s, today }));
  assert.doesNotMatch(out, /data-exam-shortcut/);
  mock.examRun = T.exam.begin(mock, { now: T0 + 3600000 });
  out = String(hero.render({ state: s, today }));
  assert.match(out, new RegExp(`href="#/exam/${mock.id}">Thi tiếp</a>`));
});

test('Hướng dẫn: Thi thật là chế độ mặc định; nhập gói ở Đề & sách → Thêm', () => {
  const guide = read('huong-dan.html');
  assert.match(guide, /Vào phòng thi ở chế độ <span class="ui">Thi thật<\/span> \(mặc định\) hay <span class="ui">Luyện<\/span>/);
  assert.match(guide, /<span class="ui">Đề &amp; sách<\/span> → <span class="ui">Thêm<\/span> → <span class="ui">Nhập gói \.zip<\/span>/);
  assert.doesNotMatch(guide, /<span class="ui">Bài tập<\/span> → <span class="ui">Nhập gói đề…<\/span>/);
});
