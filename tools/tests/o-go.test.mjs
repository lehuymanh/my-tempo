/** js/domain/typing.js (TA.typing) và cặp chính tả Anh–Mỹ js/domain/brit-am.js. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain, plain, DICTATION_FILES } from '../lib/domain-loader.mjs';

const TA = loadDomain([...DICTATION_FILES, 'js/domain/typing.js']);
const T = TA.typing;
const real = (...words) => ({ isRealWord: (w) => words.includes(w) });
const res = (typed, answer, opts) => T.judge(typed, answer, opts).result;
const outcome = (typed, answer, opts) => { const r = T.judge(typed, answer, opts); return [r.result, r.score, r.retry]; };

test('brit-am: cặp Whisper đã gộp vào BRIT_AM, bảng tay thắng, cặp loại không có', () => {
  assert.equal(Object.keys(TA.britAm.MAP).length, 830);
  assert.equal(TA.dictation.BRIT_AM.organisational, 'organizational');
  assert.equal(TA.dictation.BRIT_AM.colour, 'color');
  assert.equal(TA.britAm.MAP.archaeology, 'archeology');
  for (const w of ['tonne', 'tonnes', 'gage']) assert.ok(!Object.hasOwn(TA.dictation.BRIT_AM, w), w);
  assert.equal(typeof TA.dictation.osa, 'function');
  assert.equal(typeof TA.dictation.isTypo, 'function');
});

test('judge: đủ sáu kết quả, điểm và quyền thử lại', () => {
  assert.deepEqual(outcome('   ', 'address'), ['trong', null, true]);
  assert.deepEqual(outcome(' ADDRESS ', 'address'), ['dung', 3, false]);
  assert.deepEqual(outcome('address', 'address', { tries: 1 }), ['dung', 2, false]);
  assert.deepEqual(outcome('đia chỉ', 'address'), ['bo-go', null, true]);
  const forms = ['address', 'addresses', 'addressed', 'addressing'];
  assert.deepEqual(outcome('address', 'addressed', { forms }), ['sai-dang', null, true]);
  assert.deepEqual(outcome('addresses', 'addressed', { forms: { all: forms }, tries: 1 }), ['sai-dang', 1, false]);
  assert.deepEqual(outcome('reimbursing', 'reimburse', { forms: ['reimbursed', 'reimbursing'] }), ['sai-dang', null, true]);
  assert.deepEqual(outcome('adress', 'address'), ['gan', null, true]);
  assert.deepEqual(outcome('adress', 'address', { tries: 1 }), ['gan', 1, false]);
  assert.deepEqual(outcome('banana', 'address'), ['sai', 1, false]);
  assert.equal(res('x'.repeat(200), 'address'), 'sai');
});

test('judge: ngưỡng gần đúng theo độ dài đáp án (KT-V2-31)', () => {
  for (const [typed, answer, want] of [
    ['fea', 'fee', 'sai'], ['agnda', 'agenda', 'gan'], ['agnd', 'agenda', 'sai'],
    ['negotaite', 'negotiate', 'gan'], ['negoiat', 'negotiate', 'gan'], ['negoat', 'negotiate', 'sai'],
  ]) assert.equal(res(typed, answer), want, `${typed} / ${answer}`);
  assert.equal(res('realis', 'realise'), 'gan', 'không tính thêm lỗi s/z');
});

test('judge: dấu tiếng Việt và từ có dấu kiểu résumé', () => {
  assert.equal(res('résumé', 'résumé'), 'dung');
  assert.equal(res('resume', 'résumé'), 'dung');
  assert.equal(res('resumé', 'résumé'), 'dung');
  assert.equal(res('résum', 'résumé'), 'gan');
  for (const typed of ['rê', 'công', 'resumè', 'résumê']) assert.equal(res(typed, 'résumé'), 'bo-go', typed);
  assert.equal(res('thé', 'the'), 'bo-go');
  assert.equal(res('re\u0301sume\u0301', 'résumé'), 'dung', 'NFD');
  assert.equal(T.hasVietnameseMark('résumé', 'résumé'), false);
  assert.equal(T.hasVietnameseMark('đ', 'd'), true);
});

test('judge: Anh–Mỹ cả hai chiều, nháy cong', () => {
  for (const [a, b] of [['colour', 'color'], ['organisational', 'organizational']]) {
    assert.equal(res(a, b), 'dung');
    assert.equal(res(b, a), 'dung');
  }
  assert.equal(res('the manager’s colour', "the manager's color"), 'dung');
  assert.equal(T.normalize('  Colour   CENTRE '), 'color center');
});

test('judge: từ có thật khác là sai, không phải gần đúng', () => {
  assert.equal(res('tonne', 'ton'), 'sai');
  assert.equal(res('gage', 'gauge'), 'sai');
  assert.equal(res('affect', 'effect', real('affect')), 'sai');
  assert.equal(res('affect', 'effect'), 'gan', 'chưa nạp lõi thì không biết là từ thật');
});

test('teachHint: nấc 1 chữ đầu, nấc 2 nửa đầu', () => {
  assert.equal(T.teachHint('address', 1), 'a······');
  assert.equal(T.teachHint('address', 2), 'addr···');
  assert.equal(T.teachHint('set up', 1), 's·· ··');
  assert.equal(T.teachHint('address', 0), '');
});

test('diff: xoá/thêm/giữ; lần gần đúng đầu che chữ thiếu', () => {
  assert.deepEqual(plain(T.diff('adress', 'address')), [{ op: 'keep', text: 'ad' }, { op: 'ins', text: 'd' }, { op: 'keep', text: 'ress' }]);
  assert.deepEqual(plain(T.diff('cat', 'cut')), [{ op: 'keep', text: 'c' }, { op: 'del', text: 'a' }, { op: 'ins', text: 'u' }, { op: 'keep', text: 't' }]);
  const first = T.judge('adress', 'address').diff;
  assert.equal(first.find((o) => o.op === 'ins').text, '·');
  const second = T.judge('adress', 'address', { tries: 1 }).diff;
  assert.equal(second.find((o) => o.op === 'ins').text, 'd');
});

test('judge: nhiều cách viết thì trả cách gần nhất để tô chỗ lệch', () => {
  const r = T.judge('towerng', 'lofty', { variants: ['towering'], isRealWord: () => false });
  assert.equal(r.result, 'gan');
  assert.equal(r.matched, 'towering');
  assert.deepEqual(plain(T.diff('towerng', r.matched)), [{ op: 'keep', text: 'tower' }, { op: 'ins', text: 'i' }, { op: 'keep', text: 'ng' }]);
  assert.equal(T.judge('qqqq', 'lofty', { variants: ['towering'], isRealWord: () => false }).result, 'sai');
});
