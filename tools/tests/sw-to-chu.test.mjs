/**
 * Tô chữ lỗi trong bài Writing: TA.sw.highlightQuotes.
 * Mỗi lỗi chiếm một chỗ riêng; hai lỗi trích cùng cụm thì tô hai chỗ khác nhau.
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
    const file = f === 'js/domain/sw.js' && process.env.SW_JS_OVERRIDE ? process.env.SW_JS_OVERRIDE : path.join(ROOT, f);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: f });
  }
  return win.TA.sw;
}

const sw = loadSw();
const marks = (parts) => Array.from(parts).filter((p) => p.issue).map((p) => ({ text: p.text, problem: p.issue.problem }));
const joined = (parts) => Array.from(parts).map((p) => p.text).join('');

test('hai lỗi trích cùng cụm: mỗi lỗi một chỗ, theo thứ tự xuất hiện', () => {
  const text = 'She go home. He is happy. She go to school.';
  const parts = sw.highlightQuotes(text, [
    { quote: 'She go', problem: 'lỗi 1' },
    { quote: 'She go', problem: 'lỗi 2' },
  ]);
  assert.equal(joined(parts), text);
  const m = marks(parts);
  assert.equal(m.length, 2);
  assert.deepEqual(m.map((x) => x.problem), ['lỗi 1', 'lỗi 2']);
  assert.equal(parts[0].text, 'She go');
  assert.equal(parts[0].issue.problem, 'lỗi 1');
  assert.equal(parts[2].text, 'She go');
  assert.equal(parts[2].issue.problem, 'lỗi 2');
});

test('hết chỗ trống thì lỗi thừa không được tô; một lỗi chỉ tô một chỗ', () => {
  const text = 'I go. You go.';
  const one = sw.highlightQuotes(text, [{ quote: 'go', problem: 'a' }]);
  assert.equal(marks(one).length, 1);
  assert.equal(joined(one), text);
  const three = sw.highlightQuotes(text, [
    { quote: 'go', problem: 'a' }, { quote: 'go', problem: 'b' }, { quote: 'go', problem: 'c' },
  ]);
  assert.deepEqual(marks(three).map((x) => x.problem), ['a', 'b']);
  assert.equal(joined(three), text);
});

test('đúng hoa thường trước, rồi mới không phân biệt hoa thường', () => {
  const text = 'He go. he go.';
  const parts = sw.highlightQuotes(text, [{ quote: 'he go', problem: 'x' }]);
  assert.equal(marks(parts)[0].text, 'he go');
  const two = sw.highlightQuotes(text, [{ quote: 'he go', problem: 'x' }, { quote: 'he go', problem: 'y' }]);
  assert.deepEqual(marks(two).map((m) => m.text), ['He go', 'he go']);
  assert.equal(joined(two), text);
});

test('ưu tiên nguyên từ, không tô chữ nằm trong từ khác', () => {
  const text = 'The cat saw a dog.';
  const parts = sw.highlightQuotes(text, [{ quote: 'a', problem: 'mạo từ' }]);
  const m = marks(parts);
  assert.equal(m.length, 1);
  assert.equal(parts.findIndex((p) => p.issue), 1);
  assert.equal(parts[0].text, 'The cat saw ');
  assert.equal(parts[1].text, 'a');
  assert.equal(joined(parts), text);
  // không có nguyên từ thì mới chấp nhận chữ nằm trong từ khác
  const inside = sw.highlightQuotes('cat', [{ quote: 'a', problem: 'p' }]);
  assert.equal(marks(inside).length, 1);
  assert.equal(joined(inside), 'cat');
});

test('chữ thường đổi độ dài (İ) không làm lệch chỗ cắt', () => {
  const text = 'İİİ go. İİİ went. he GO.';
  const parts = sw.highlightQuotes(text, [{ quote: 'he go', problem: 'p' }]);
  assert.equal(joined(parts), text);
  assert.deepEqual(marks(parts).map((m) => m.text), ['he GO']);
});

test('tính chất: ghép các đoạn luôn bằng bài gốc, các tô không đè nhau', () => {
  let seed = 20260101;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const alphabet = ['a', 'A', 'b', 'İ', 'ß', 'é', ' ', ' ', '.', '<', '😀', 'go', 'She'];
  const pick = (n) => { let s = ''; for (let i = 0; i < n; i++) s += alphabet[Math.floor(rnd() * alphabet.length)]; return s; };
  for (let round = 0; round < 300; round++) {
    const text = pick(Math.floor(rnd() * 40));
    const issues = [];
    for (let k = Math.floor(rnd() * 6); k > 0; k--) {
      const quote = rnd() < 0.7 && text.length
        ? text.slice(Math.floor(rnd() * text.length), Math.floor(rnd() * text.length) + 1 + Math.floor(rnd() * 4))
        : pick(1 + Math.floor(rnd() * 3));
      issues.push({ quote: rnd() < 0.3 ? quote.toUpperCase() : quote, problem: `p${k}` });
    }
    const parts = sw.highlightQuotes(text, issues);
    assert.equal(joined(parts), text, JSON.stringify({ text, issues }));
    const probs = marks(parts).map((m) => m.problem);
    assert.equal(new Set(probs).size, probs.length, 'mỗi lỗi tối đa một chỗ');
    assert.ok(probs.length <= issues.length);
    for (const p of parts) assert.ok(p.text.length > 0 || false, 'không có đoạn rỗng');
  }
});
