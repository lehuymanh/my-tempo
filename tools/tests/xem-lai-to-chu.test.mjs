/**
 * Tô chữ lỗi trong bài Writing theo cách engine so trích dẫn (quote_errors):
 * bỏ qua dấu câu, dấu nháy cong/thẳng, xuống dòng; dấu "…" hoặc "..." cho phép bỏ chữ ở giữa.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadSw() {
  const win = { addEventListener() {}, removeEventListener() {} };
  win.window = win;
  const ctx = vm.createContext(win);
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return win.TA.sw;
}

const sw = loadSw();
const marks = (parts) => Array.from(parts).filter((p) => p.issue).map((p) => p.text);
const joined = (parts) => Array.from(parts).map((p) => p.text).join('');

test('trích có dấu … thì tô từ chữ đầu tới chữ cuối của đoạn trích', () => {
  const text = 'I think two people are very happy today.';
  const parts = sw.highlightQuotes(text, [{ quote: 'two people … happy', problem: 'p' }]);
  assert.deepEqual(marks(parts), ['two people are very happy']);
  assert.equal(joined(parts), text);
});

test('trích có ba chấm ... cũng được tô', () => {
  const text = 'Two people are very happy.';
  const parts = sw.highlightQuotes(text, [{ quote: 'Two people ... happy', problem: 'p' }]);
  assert.deepEqual(marks(parts), ['Two people are very happy']);
  assert.equal(joined(parts), text);
});

test('dấu nháy cong và thẳng coi như nhau, hai chiều', () => {
  const a = sw.highlightQuotes('I don’t know.', [{ quote: "don't", problem: 'p' }]);
  assert.deepEqual(marks(a), ['don’t']);
  const b = sw.highlightQuotes("I don't know.", [{ quote: 'don’t', problem: 'p' }]);
  assert.deepEqual(marks(b), ["don't"]);
  assert.equal(joined(a), 'I don’t know.');
});

test('trích đi qua hai dòng vẫn được tô', () => {
  const text = 'She go\nto school every day.';
  const parts = sw.highlightQuotes(text, [{ quote: 'She go to school', problem: 'p' }]);
  assert.deepEqual(marks(parts), ['She go\nto school']);
  assert.equal(joined(parts), text);
});

test('khác dấu câu hoặc khoảng trắng thừa vẫn tô đúng chỗ', () => {
  const text = 'He said:   "very   good", and left.';
  const parts = sw.highlightQuotes(text, [{ quote: 'very good', problem: 'p' }]);
  assert.deepEqual(marks(parts), ['very   good']);
  assert.equal(joined(parts), text);
});

test('hai lỗi trích cùng cụm có … vẫn mỗi lỗi một chỗ', () => {
  const text = 'He have a car and she have a dog.';
  const parts = sw.highlightQuotes(text, [
    { quote: 'have', problem: 'a' }, { quote: 'have', problem: 'b' },
  ]);
  assert.deepEqual(marks(parts), ['have', 'have']);
  assert.equal(joined(parts), text);
});

test('không tìm thấy thì không tô, ghép lại vẫn bằng bài gốc', () => {
  const text = 'Hello there.';
  const parts = sw.highlightQuotes(text, [{ quote: 'goodbye … friend', problem: 'p' }]);
  assert.deepEqual(marks(parts), []);
  assert.equal(joined(parts), text);
});
