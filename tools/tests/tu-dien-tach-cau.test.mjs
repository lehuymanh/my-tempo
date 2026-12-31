/** Tách câu của TA.dictRank: 16 ca bắt buộc (đặc tả từ điển mục 3.5). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const TA = loadDomain(['js/core/namespace.js', 'js/domain/dict-rank.js']);

// Chép nguyên mảng ở mục 3.5: chuỗi → số câu
const CASES = [['Mr. Lee signed the contract. It starts today.', 2], ['The U.S. office closed early.', 1],
  ['She works in the U.S. The team is small.', 2], ['Dr. Kim will speak at 9 a.m. Monday.', 1],
  ['The store opens at 9 a.m. Please arrive early.', 2], ['Sales rose to $2.5 million. Costs fell 3.5 percent.', 2],
  ['See Fig. 3 for details.', 1], ['Invoice No. 45 is overdue.', 1],
  ['Acme Inc. announced a refund.', 1], ['We hired Acme Inc. The work begins in May.', 2],
  ['J. K. Tan manages the branch.', 1], ['Bring ID, e.g. a passport.', 1],
  ['“Please confirm by Friday.” The client agreed.', 2], ['Is it late? Yes! Call them.', 3],
  ['Budget approved\nMeeting moved to June.', 2], ['Offices in Paris, Rome, etc. will close.', 1]];

test('splitSentences: đủ 16 ca', () => {
  assert.equal(CASES.length, 16);
  const wrong = CASES.filter(([text, n]) => TA.dictRank.splitSentences(text).length !== n)
    .map(([text, n]) => ({ text, can: n, ra: plain(TA.dictRank.splitSentences(text)) }));
  assert.deepEqual(wrong, []);
});

test('splitSentences: giữ nguyên chữ của câu, gộp khoảng trắng, rỗng thì không có câu', () => {
  assert.deepEqual(plain(TA.dictRank.splitSentences('“Please confirm by Friday.”  The client\u00a0agreed.')), ['“Please confirm by Friday.”', 'The client agreed.']);
  assert.deepEqual(plain(TA.dictRank.splitSentences('')), []);
  assert.deepEqual(plain(TA.dictRank.splitSentences(null)), []);
});
