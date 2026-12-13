/**
 * Gặp lại trong đề (js/domain/contexts.js, TA.views.examContexts): câu thật chứa từ trong bài ĐÃ LÀM XONG.
 * Chạy offline trong vm, không cần dữ liệu đề thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function load() {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
    'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/contexts.js', 'js/features/shared/views.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return window.TA;
}

const exercise = (status, extra = {}) => ({
  id: 'ex1', title: 'ETS Test 1', status, contentHash: 'h1',
  questions: [
    { id: 'q101', no: 101, part: '5', prompt: 'Ms. Lee asked the accounting team to ___ her travel expenses by Friday.', options: ['reimburse', 'reimbursing', 'reimbursed', 'reimbursement'], answer: 'A' },
    { id: 'q102', no: 102, part: '5', prompt: 'The new ___ will open next spring.', options: ['warehouse', 'warehouses', 'stored', 'storing'], answer: null },
    { id: 'q131', no: 131, part: '6', passage: 'p131', options: ['shipped', 'shipping', 'ships', 'shipment'], answer: 'A' },
    { id: 'q147', no: 147, part: '7', passage: 'p147', prompt: 'Why was the invoice sent again?', options: ['A price was wrong', 'To confirm an order', 'It was lost', 'To add a discount'], answer: 'A' },
  ],
  passages: [
    { id: 'p131', text: '**Notice**\n\nYour order was (131) ___ on Monday. The receipt is attached to this e-mail for your records.' },
    { id: 'p147', text: 'Dear Mr. Ortiz, we have corrected the invoice and sent it again. Please check the slim folder on your desk.' },
  ],
  ...extra,
});

test('TA.contexts: chỉ lấy câu trong bài đã làm xong (đề chưa làm không bị lộ)', () => {
  const TA = load();
  assert.equal(TA.contexts.find({ exercises: [exercise('todo')] }, 'reimburse').total, 0);
  const r = TA.contexts.find({ exercises: [exercise('done')] }, 'reimburse');
  assert.equal(r.total, 1);
  assert.equal(r.items[0].text, 'Ms. Lee asked the accounting team to reimburse her travel expenses by Friday.');
  assert.equal(r.items[0].label, 'ETS Test 1 · Part 5 · câu 101');
});

test('TA.contexts: điền chỗ trống bằng lựa chọn đúng, không có đáp án thì bỏ câu; đoạn văn Part 6/7 tách câu; dạng biến đổi và "a / b"', () => {
  const TA = load();
  const st = { exercises: [exercise('done')] };
  assert.equal(TA.contexts.find(st, 'warehouse').total, 0, 'câu 102 chưa có đáp án: không đoán');
  const ship = TA.contexts.find(st, 'ship');
  assert.equal(ship.items[0].text, 'Your order was shipped on Monday.');
  assert.equal(ship.items[0].label, 'ETS Test 1 · Part 6');
  assert.equal(TA.contexts.find(st, 'invoice').total, 2, 'câu hỏi Part 7 và câu trong đoạn văn');
  assert.equal(TA.contexts.find(st, 'receipt').total, 1);
  assert.equal(TA.contexts.find(st, 'thin / slim').items[0].text, 'Please check the slim folder on your desk.');
  assert.equal(TA.contexts.find({ exercises: [] }, 'invoice').exercises, 0);
});

test('TA.views.examContexts: đánh dấu từ, ghi nguồn; chưa làm bài nào thì chỉ hiện gợi ý khi được yêu cầu', () => {
  const TA = load();
  const out = String(TA.views.examContexts({ exercises: [exercise('done')] }, 'invoice'));
  assert.match(out, /Gặp trong bài đã làm · 2 câu/);
  assert.match(out, /<mark>invoice<\/mark>/);
  assert.match(out, /ETS Test 1 · Part 7/);
  assert.equal(String(TA.views.examContexts({ exercises: [] }, 'invoice')), '');
  assert.match(String(TA.views.examContexts({ exercises: [] }, 'invoice', { emptyHint: true })), /Làm xong một đề/);
  assert.equal(String(TA.views.examContexts({ exercises: [exercise('done')] }, 'zebra', { emptyHint: true })), '');
});
