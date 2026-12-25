/**
 * "Nhờ máy chép lời thoại" ở màn Xem lại (C3-12), phần giao diện: chỗ mời, nhãn nguồn, cụm câu dùng chung một bản, câu đã có lời thoại
 * thật không có chỗ này, Thi thật/lúc làm bài không có. Dữ liệu: tools/tests/exam-script-draft.test.mjs; máy chủ: mock-transcribe.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
  'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js', 'js/domain/exam-script.js',
  'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/practice.js', 'js/features/exam.js', 'js/features/exam-transcribe.js',
];
function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob, TextDecoder,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
  });
  for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const T0 = Date.parse('2026-10-12T12:00:00.000Z');

/** Đề nghe tự đặt: Part 2 (câu 7, 8), Part 3 cụm 32–34, Part 5 câu 101; băng có mốc; làm xong một lần. */
function listeningExam(T, s, over = {}) {
  const ex = T.exercises.add(s, { title: 'Đề nghe thử', kind: 'mock', scope: 'mix', status: 'todo' });
  ex.contentKey = 'e:2026-10-12-de-nghe:de-1';
  ex.exam = { listening: { tapes: [
    { part: '2', audio: 'tai-lieu/de/part2.mp3', cues: [{ no: 7, start: 5 }, { no: 8, start: 15 }] },
    { part: '3', audio: 'tai-lieu/de/part3.mp3', cues: [{ no: 32, start: 10 }] },
  ] } };
  const o = ['a', 'b', 'c', 'd'];
  ex.questions = [
    { id: 'q7', no: 7, part: '2', choices: 3, answer: 'A' },
    { id: 'q8', no: 8, part: '2', choices: 3, answer: 'B', transcript: 'Where is it?\n(A) Here.\n(B) There.\n(C) No.' },
    { id: 'q32', no: 32, part: '3', choices: 4, answer: 'A' }, { id: 'q33', no: 33, part: '3', choices: 4, answer: 'B' }, { id: 'q34', no: 34, part: '3', choices: 4, answer: 'C' },
    { id: 'q101', no: 101, part: '5', prompt: 'One ___', options: o, answer: 'A' },
  ];
  Object.assign(ex, over);
  ex.examRun = T.exam.begin(ex, { mode: 'luyen', now: T0 });
  ex.examRun.answers = { q7: { chosen: 0 }, q32: { chosen: 1 } };
  T.exam.finish(s, ex, T0 + 600000);
  return ex;
}
function setup() {
  const T = load();
  const s = T.store.defaults();
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  T.viz = { bindTips() {} };
  return { T, s };
}
const review = (T, s, ex) => String(T.registry.pages().find((p) => p.id === 'exam').render({ state: s, query: { view: 'review' }, params: { id: ex.id } }));
const card = (out, id) => (out.match(new RegExp(`<article class="exam-answer" data-qid="${id}"[\\s\\S]*?</article>`)) || [''])[0];

test('Xem lại: câu nghe có đoạn băng và chưa có lời thoại có nút "Nhờ máy chép lời thoại"; câu có lời thoại thật, câu đọc thì không', () => {
  const { T, s } = setup();
  const ex = listeningExam(T, s);
  const out = review(T, s, ex);
  for (const id of ['q7', 'q32', 'q33', 'q34']) {
    assert.match(card(out, id), new RegExp(`data-draft-ask="${id}"[^>]*>[\\s\\S]*Nhờ máy chép lời thoại`), id);
  }
  assert.doesNotMatch(card(out, 'q8'), /exam-draft/, 'đã có lời thoại thật của đề');
  assert.match(card(out, 'q8'), /Lời thoại bài nghe/);
  assert.doesNotMatch(card(out, 'q101'), /exam-draft/, 'câu đọc');
  assert.match(text(card(out, 'q7')), /Máy nghe đoạn này rồi chép thành chữ/);
});

test('Đề tự đặt (không thuộc nội dung lớp) hoặc băng không có mốc: không mời chép', () => {
  const { T, s } = setup();
  const ex = listeningExam(T, s, { contentKey: '' });
  assert.doesNotMatch(review(T, s, ex), /exam-draft/);
  const t = setup();
  const noCue = listeningExam(t.T, t.s);
  for (const tp of noCue.exam.listening.tapes) delete tp.cues;
  assert.doesNotMatch(review(t.T, t.s, noCue), /exam-draft/);
});

test('Bản máy chép hiện nhãn nguồn; kiểm xong đổi nhãn; cụm Part 3: câu đầu mở sẵn, các câu sau gập lại ghi "giống câu 32"; chữ của máy không thành lời thoại của đề', () => {
  const { T, s } = setup();
  const ex = listeningExam(T, s);
  T.examScript.setDraft(ex, 'q33', 'Hi, I <b>need</b> a room.\nSure.', T0);
  let out = review(T, s, ex);
  const first = card(out, 'q32'), second = card(out, 'q33');
  assert.match(text(first), /Máy chép, có thể sai tên riêng và số/);
  assert.match(first, /Hi, I &lt;b&gt;need&lt;\/b&gt; a room\./, 'chữ bị escape, không chạy thành thẻ');
  assert.doesNotMatch(first, /<b>need<\/b>/);
  assert.match(first, /<details class="exam-answer__more exam-script exam-script--draft" open>/);
  assert.match(second, /<details class="exam-answer__more exam-script exam-script--draft">/);
  assert.match(text(second), /Lời thoại bài nghe \(giống câu 32\)/);
  assert.match(first, /data-draft-check="q32"[^>]*>Đã nghe lại, đúng rồi/);
  assert.match(first, /data-draft-edit="q32"/);
  assert.match(first, /data-draft-del="q32"/);
  assert.doesNotMatch(first, /data-draft-ask/, 'đã có bản nháp: không mời chép nữa');
  assert.doesNotMatch(first, /class="prose small exam-answer__why/, 'không lẫn với giải thích');
  assert.equal(ex.questions.find((q) => q.id === 'q32').transcript, undefined);
  T.examScript.setChecked(ex, 'q32', true, T0 + 1);
  out = review(T, s, ex);
  assert.match(text(card(out, 'q33')), /Bạn đã kiểm/);
  assert.doesNotMatch(card(out, 'q33'), /data-draft-check/, 'đã kiểm: không còn nút kiểm');
  assert.doesNotMatch(card(out, 'q33'), /Máy chép, có thể sai/);
});

test('Lời thoại thật của đề đến sau thì thắng: không còn bản máy chép cho câu đó', () => {
  const { T, s } = setup();
  const ex = listeningExam(T, s);
  T.examScript.setDraft(ex, 'q7', 'Máy chép Part 2', T0);
  assert.match(card(review(T, s, ex), 'q7'), /Máy chép Part 2/);
  ex.questions.find((q) => q.id === 'q7').transcript = 'Where?\n(A) Here.\n(B) There.\n(C) No.';
  const out = card(review(T, s, ex), 'q7');
  assert.doesNotMatch(out, /Máy chép Part 2|exam-draft/);
  assert.match(out, /Where\?/);
});

test('Thi thật, lúc đang làm bài và đáp án sau mỗi Part không có chỗ chép (chỉ Xem lại có)', () => {
  const { T, s } = setup();
  const ex = listeningExam(T, s);
  const src = read('js/features/exam.js');
  assert.equal((src.match(/examTranscribe\.slot/g) || []).length, 1, 'chỉ một chỗ cắm trong exam.js');
  assert.match(src, /review && TA\.examTranscribe \? TA\.examTranscribe\.slot/, 'chỉ khi review');
  const runLike = T.examTranscribe.slot(ex, { q: ex.questions[0], section: 'reading', idx: 0 }, {});
  assert.equal(String(runLike), '', 'câu đọc không có chỗ');
});
