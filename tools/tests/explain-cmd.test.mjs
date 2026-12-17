/**
 * Lệnh explain (tools/content.mjs explain): đọc tệp lời giải theo số câu, điền explain cho câu đã có đáp án,
 * giữ lời giải đã có, giữ tiền tố trợ lý, và xuất danh sách câu còn thiếu lời giải cho người/AI khác hoàn thiện bộ đề.
 * Dữ liệu là bài giả tự đặt, không có chữ của đề thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseExplainText, applyExplains, explainWorklist, TRO_LY_PREFIX } from '../lib/content.mjs';

const ex = () => ({
  id: 'bai-gia',
  title: 'Bài giả',
  passages: [{ id: 'p3-32-34', audio: 'x.mp3' }, { id: 'p131', text: 'Memo text ___.' }],
  questions: [
    { id: 'q1', no: 1, part: '1', choices: 4, answer: 'B', answerSource: 'tai-lieu', transcript: '(A) a\n(B) b\n(C) c\n(D) d' },
    { id: 'q32', no: 32, part: '3', passage: 'p3-32-34', prompt: 'Why?', options: ['w', 'x', 'y', 'z'], answer: 'A', answerSource: 'tai-lieu', transcript: '**W:** Hi.\n**M:** Hello.' },
    { id: 'q33', no: 33, part: '3', passage: 'p3-32-34', prompt: 'What?', options: ['w', 'x', 'y', 'z'], answer: 'C', answerSource: 'tai-lieu', transcript: '**W:** Hi.\n**M:** Hello.' },
    { id: 'q101', no: 101, part: '5', prompt: 'The ___ is late.', options: ['a', 'b', 'c', 'd'], answer: 'D', answerSource: 'tai-lieu', explain: 'Đã có.' },
    { id: 'q102', no: 102, part: '5', prompt: 'We ___ it.', options: ['a', 'b', 'c', 'd'], answer: null },
    { id: 'q131', no: 131, part: '6', passage: 'p131', options: ['a', 'b', 'c', 'd'], answer: 'B', answerSource: 'tro-ly', explain: TRO_LY_PREFIX.trim() },
  ],
});

test('parseExplainText: "101: …", "Câu 32. …", dòng tiếp nối thuộc câu trước; lỗi câu lặp, dòng không số, lời giải trống', () => {
  const ok = parseExplainText('1: Tranh có người *tưới cây*.\nCâu 32. Cả đoạn nói về **báo giá**.\n(A) sai vì giá thấp nhất.\n\n33) Lượt cuối.');
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.items.get(1), 'Tranh có người *tưới cây*.');
  assert.equal(ok.items.get(32), 'Cả đoạn nói về **báo giá**.\n(A) sai vì giá thấp nhất.');
  assert.equal(ok.items.get(33), 'Lượt cuối.');
  const bad = parseExplainText('chưa có số\n5: a\n5: b\n6:');
  assert.ok(bad.errors.some((e) => /dòng 1: chưa có số câu/.test(e)));
  assert.ok(bad.errors.some((e) => /câu 5 có hai lời giải/.test(e)));
  assert.ok(bad.errors.some((e) => /câu 6: lời giải trống/.test(e)));
  assert.ok(parseExplainText(`7: ${'x'.repeat(2001)}`).errors.some((e) => /tối đa 2000/.test(e)));
});

test('applyExplains: chỉ điền câu đã có đáp án; giữ lời giải đã có trừ --overwrite; đáp án trợ lý giữ tiền tố; báo câu còn thiếu', () => {
  const items = new Map([[1, 'Một.'], [101, 'Mới.'], [102, 'Không được.'], [131, 'Từ nối chỉ kết quả.'], [999, 'Lạc.']]);
  const r = applyExplains(ex(), items);
  assert.deepEqual(r.added, [1, 131]);
  assert.deepEqual(r.kept, [101]);
  assert.deepEqual(r.noAnswer, [102]);
  assert.deepEqual(r.unmatched, [999]);
  const q = (no) => r.exercise.questions.find((x) => x.no === no);
  assert.equal(q(1).explain, 'Một.');
  assert.equal(q(101).explain, 'Đã có.');
  assert.equal(q(102).explain, undefined);
  assert.equal(q(131).explain, `${TRO_LY_PREFIX}Từ nối chỉ kết quả.`);
  assert.deepEqual(r.missing, [32, 33], 'câu có đáp án mà chưa có lời giải; tiền tố trợ lý trơn không tính là có');
  const o = applyExplains(ex(), new Map([[101, 'Thay.']]), { overwrite: true });
  assert.deepEqual(o.replaced, [101]);
  assert.equal(o.exercise.questions.find((x) => x.no === 101).explain, 'Thay.');
});

test('explainWorklist: chỉ câu có đáp án chưa có lời giải; lời thoại chung in một lần; đoạn văn Part 6 in trước câu; lọc theo Part', () => {
  const md = explainWorklist(ex());
  assert.match(md, /### 1 \(Part 1\)\nĐáp án: B\nLời thoại:\n\(A\) a/);
  assert.match(md, /### 32 \(Part 3\)\nĐề: Why\?\n\(A\) w\n\(B\) x\n\(C\) y\n\(D\) z\nĐáp án: A\nLời thoại:\n\*\*W:\*\* Hi\./);
  assert.match(md, /### 33 \(Part 3\)[\s\S]*Lời thoại: như câu 32/);
  assert.match(md, /## Đoạn p131\n\nMemo text ___\.\n\n### 131 \(Part 6\)/);
  assert.doesNotMatch(md, /### 101|### 102/);
  const p3 = explainWorklist(ex(), { parts: new Set(['3']) });
  assert.equal((p3.match(/^### /gm) || []).length, 2);
});
