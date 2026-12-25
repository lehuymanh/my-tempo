/**
 * Lời thoại do máy chép (C3-12), phần dữ liệu: lớp phủ `ex.scriptDrafts[qid] = { text, checked, at }` nằm trong bản ghi bài của người
 * học (như ex.explainEdits), không bao giờ ghi vào q.transcript. Lời thoại thật của đề luôn thắng; chữ máy chép không bao giờ được coi là
 * lời thoại của tài liệu (nhãn "Máy chép" cho tới khi người học bấm "Đã nghe lại, đúng rồi"). Một cụm Part 3–4 dùng chung một lời thoại.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain } from '../lib/domain-loader.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js', 'js/domain/exam-script.js']);
const S = TA.examScript;
const X = TA.exam;
const T0 = Date.UTC(2026, 9, 12, 8, 0, 0);
const clone = (o) => JSON.parse(JSON.stringify(o));

const mk = (over = {}) => ({
  id: 'ex1', kind: 'mock', scope: 'L', contentKey: 'e:2026-10-12-de:de-1',
  exam: { listening: { tapes: [
    { part: '2', audio: 'tai-lieu/de/part2.mp3', cues: [{ no: 7, start: 10 }, { no: 8, start: 20 }] },
    { part: '3', audio: 'tai-lieu/de/part3.mp3', cues: [{ no: 32, start: 10 }, { no: 35, start: 70 }] },
  ] } },
  questions: [
    { id: 'q7', no: 7, part: '2', choices: 3, answer: 'A' }, { id: 'q8', no: 8, part: '2', choices: 3, answer: 'B', transcript: 'Where is it?\n(A) Here.\n(B) There.\n(C) No.' },
    { id: 'q32', no: 32, part: '3', choices: 4 }, { id: 'q33', no: 33, part: '3', choices: 4 }, { id: 'q34', no: 34, part: '3', choices: 4 },
    { id: 'q35', no: 35, part: '3', choices: 4 }, { id: 'q101', no: 101, part: '5', choices: 4 },
  ],
  ...over,
});

test('setDraft: một cụm Part 3 dùng chung một lời thoại; ghi vào lớp phủ, không vào q.transcript', () => {
  const ex = mk();
  assert.deepEqual(clone(S.setDraft(ex, 'q33', '  Hello.\r\nHi there.  ', T0)), ['q32', 'q33', 'q34']);
  assert.deepEqual(clone(ex.scriptDrafts), {
    q32: { text: 'Hello.\nHi there.', checked: false, at: new Date(T0).toISOString() },
    q33: { text: 'Hello.\nHi there.', checked: false, at: new Date(T0).toISOString() },
    q34: { text: 'Hello.\nHi there.', checked: false, at: new Date(T0).toISOString() },
  });
  assert.equal(ex.questions.find((q) => q.id === 'q33').transcript, undefined, 'nội dung lớp giữ nguyên');
  assert.equal(S.draftOf(ex, ex.questions[3]).text, 'Hello.\nHi there.');
  assert.equal(S.draftOf(ex, ex.questions.find((q) => q.id === 'q35')), null, 'cụm khác chưa có');
});

test('Lời thoại thật của đề luôn thắng lớp phủ, kể cả khi đến sau', () => {
  const ex = mk();
  S.setDraft(ex, 'q32', 'Máy chép', T0);
  const q33 = ex.questions.find((q) => q.id === 'q33');
  assert.equal(S.kindOf(ex, q33), 'may');
  q33.transcript = '**M-Au:** Thật.';
  assert.equal(S.draftOf(ex, q33), null);
  assert.equal(S.kindOf(ex, q33), 'goc');
  assert.equal(S.kindOf(ex, ex.questions.find((q) => q.id === 'q32')), 'may', 'câu cùng cụm chưa có lời thật vẫn là bản máy chép');
  // đề đã có lời thoại thật ngay từ đầu: không nhận bản nháp cho câu đó
  assert.deepEqual(clone(S.setDraft(ex, 'q33', 'Máy chép lại', T0)), ['q32', 'q34'], 'bỏ qua câu đã có lời thật');
  assert.deepEqual(clone(S.setDraft(ex, 'q8', 'x', T0)), [], 'câu Part 2 đã có lời thoại thật: không ghi gì');
});

test('Không ghi cho câu đọc, câu không có trong đề; chữ chuẩn hoá và có giới hạn', () => {
  const ex = mk();
  assert.deepEqual(clone(S.setDraft(ex, 'q101', 'x', T0)), []);
  assert.deepEqual(clone(S.setDraft(ex, 'khong-co', 'x', T0)), []);
  assert.deepEqual(clone(S.setDraft(ex, 'q7', '   ', T0)), [], 'chữ rỗng không tạo bản nháp');
  assert.equal(ex.scriptDrafts, undefined);
  S.setDraft(ex, 'q7', 'a'.repeat(S.MAX + 500), T0);
  assert.equal(ex.scriptDrafts.q7.text.length, S.MAX);
  S.setDraft(ex, 'q7', 'Cafe\u0301', T0);
  assert.equal(ex.scriptDrafts.q7.text, 'Café', 'NFC');
});

test('editDraft giữ nhãn đã kiểm; setChecked đổi nhãn cả cụm; removeDraft xoá cả cụm và gỡ lớp phủ khi hết', () => {
  const ex = mk();
  S.setDraft(ex, 'q32', 'Một', T0);
  assert.equal(S.kindOf(ex, ex.questions[3]), 'may');
  assert.equal(S.setChecked(ex, 'q34', true, T0 + 1000), true);
  assert.deepEqual(['q32', 'q33', 'q34'].map((id) => ex.scriptDrafts[id].checked), [true, true, true]);
  assert.equal(S.kindOf(ex, ex.questions[3]), 'kiem');
  assert.equal(S.editDraft(ex, 'q33', ' Hai ', T0 + 2000), true);
  assert.deepEqual(['q32', 'q33', 'q34'].map((id) => [ex.scriptDrafts[id].text, ex.scriptDrafts[id].checked]), [['Hai', true], ['Hai', true], ['Hai', true]]);
  assert.equal(S.setChecked(ex, 'q32', false), true);
  assert.equal(S.kindOf(ex, ex.questions[3]), 'may');
  assert.equal(S.editDraft(ex, 'q35', 'x'), false, 'cụm chưa có bản nháp');
  assert.equal(S.editDraft(ex, 'q32', '   '), true, 'sửa thành rỗng là xoá');
  assert.equal(ex.scriptDrafts, undefined);
  S.setDraft(ex, 'q32', 'Ba', T0);
  S.setDraft(ex, 'q7', 'Bốn', T0);
  assert.equal(S.removeDraft(ex, 'q33'), true);
  assert.deepEqual(Object.keys(ex.scriptDrafts), ['q7']);
  assert.equal(S.removeDraft(ex, 'q7'), true);
  assert.equal(ex.scriptDrafts, undefined);
  assert.equal(S.removeDraft(ex, 'q7'), false);
});

test('canOffer: chỉ câu nghe có đoạn nghe cắt được, chưa có lời thoại, đề thuộc nội dung lớp', () => {
  const ex = mk();
  const its = X.items(ex, null);
  const it = (id) => its.find((x) => x.id === id);
  const plan = X.listeningPlan(ex);
  assert.equal(S.canOffer(ex, it('q33'), plan), true);
  assert.equal(S.canOffer(ex, it('q7'), plan), true);
  assert.equal(S.canOffer(ex, it('q8'), plan), false, 'đã có lời thoại thật');
  assert.equal(S.canOffer(ex, it('q101'), plan), false, 'câu đọc');
  assert.equal(S.canOffer({ ...ex, contentKey: '' }, it('q33'), plan), false, 'đề tự đặt: máy chủ không tra được tệp');
  const noCues = mk({ exam: { listening: { tapes: [{ part: '3', audio: 'tai-lieu/de/part3.mp3' }] } } });
  assert.equal(S.canOffer(noCues, X.items(noCues, null).find((x) => x.id === 'q33'), X.listeningPlan(noCues)), false, 'băng không có mốc: chưa cắt được');
  const none = mk({ exam: {} });
  assert.equal(S.canOffer(none, X.items(none, null).find((x) => x.id === 'q33'), X.listeningPlan(none)), false, 'đề không có tệp nghe');
});

test('failText: mỗi mã lỗi của máy chủ có lời tiếng Việt ngắn, nói phải làm gì', () => {
  for (const code of ['engine_missing', 'engine_starting', 'engine_down', 'model_missing', 'too_long', 'no_speech', 'queue_full', 'no_clip', 'outside', 'missing', 'has_transcript', 'engine_error', 'offline', 'file']) {
    const t = S.failText(code);
    assert.ok(t && t.length < 220 && !/[A-Za-z]+_[a-z]+/.test(t), `${code}: ${t}`);
  }
  assert.match(S.failText('model_missing'), /Nói & Viết/);
  assert.match(S.failText('file'), /Nhịp TOEIC/);
  assert.equal(S.failText('lạ', 'Lời của máy chủ.'), 'Lời của máy chủ.');
  assert.match(S.failText('lạ'), /\S/);
});
