/**
 * Kiểm thử thăm dò theo persona (nhập từ vựng), 2026-12-10: các lỗi đã xác minh của Sổ từ vựng khi nhập từ.
 *   W1-V2. "Nhập nhiều từ" bỏ số thứ tự và ký hiệu đầu dòng của Word ("(1)", "1/", "·", ""); ô bảng tính Excel có
 *          ngoặc kép được bỏ ngoặc ngoài, '""' thành '"', ô có xuống dòng (Alt+Enter) không bị tách thành dòng rác.
 *          App (js/domain/vocab.js parseBulk) và CLI (tools/lib/content.mjs parseVocabLines) phải đọc giống nhau.
 *   W4-V5. Sổ lớn (10.000 từ): kiểm từ trùng của "Nhập nhiều từ" dùng một chỉ mục (TA.vocab.wordKeys), không quét cả sổ
 *          cho mỗi dòng (trước đây 5.000 dòng × 10.000 từ đứng trang 7 s).
 *   W3-V4, W3-V5, W3-V7 cần DOM thật (form Sửa từ, gõ IME): kiểm bằng Playwright (.tmp/fix-vocab-input/repro.py);
 *          ở đây chỉ canh mã nguồn.
 * Chạy trong vm, không cần trình duyệt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseVocabLines, parseVocabText } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js',
];

function load() {
  const window = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { documentElement: { setAttribute() {} }, querySelector: () => null, addEventListener() {} },
  });
  for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const TA = load();
const rows = (list) => clone(list.map((x) => [x.word, x.meaning, x.pos || '', x.ipa || '', x.example || '']));
/** App và CLI cùng một lõi: kết quả phải giống hệt (cả parseVocabText của lệnh vocab). */
const both = (t) => {
  const app = rows(TA.vocab.parseBulk(t));
  assert.deepEqual(rows(parseVocabLines(t)), app, 'CLI parseVocabLines phải khớp app parseBulk');
  assert.deepEqual(rows(parseVocabText(t)), app, 'CLI parseVocabText phải khớp app parseBulk');
  return app;
};

test('W1-V2 Nhập nhiều từ: bỏ "(1)", "1/", "·" và ký hiệu đầu dòng của Word; giữ "24/7", "(a meeting)"', () => {
  assert.deepEqual(both([
    '(1) budget - ngân sách',
    '1/ budget2 - ngân sách',
    '· budget4 - ngân sách',
    '·\tbudget5 - ngân sách',
    '\uF0B7 budget6 - ngân sách',
    '\uF0A7 budget7 - ngân sách',
    '● budget8 - ngân sách',
    '▪ budget9 - ngân sách',
    '(12) agenda - chương trình',
    '24/7 - cả ngày',
    '1.\tinvoice - hoá đơn',
    'set up (a meeting) - sắp xếp',
  ].join('\n')), [
    ['budget', 'ngân sách', '', '', ''], ['budget2', 'ngân sách', '', '', ''], ['budget4', 'ngân sách', '', '', ''],
    ['budget5', 'ngân sách', '', '', ''], ['budget6', 'ngân sách', '', '', ''], ['budget7', 'ngân sách', '', '', ''],
    ['budget8', 'ngân sách', '', '', ''], ['budget9', 'ngân sách', '', '', ''], ['agenda', 'chương trình', '', '', ''],
    ['24/7', 'cả ngày', '', '', ''], ['invoice', 'hoá đơn', '', '', ''], ['set up (a meeting)', 'sắp xếp', '', '', ''],
  ]);
});

test('W1-V2 Nhập nhiều từ: ô Excel có ngoặc kép bỏ ngoặc ngoài, "" thành ", ô có xuống dòng không tách dòng', () => {
  assert.deepEqual(both('deal\tthỏa thuận\t"We made a ""big"" deal."'), [['deal', 'thỏa thuận', '', '', 'We made a "big" deal.']]);
  // Alt+Enter trong ô nghĩa (Excel bọc ô có xuống dòng trong ngoặc kép): một từ, các dòng nối bằng "; "
  assert.deepEqual(both('budget\t"ngân sách\nngân quỹ"\nagenda\tchương trình'), [
    ['budget', 'ngân sách; ngân quỹ', '', '', ''], ['agenda', 'chương trình', '', '', ''],
  ]);
  // Ô ví dụ hai câu (dòng trước kết thúc bằng dấu câu): nối bằng dấu cách; ô có tab bên trong ngoặc kép giữ một ô
  assert.deepEqual(both('venue\t"The venue is big.\r\nIt has 200 seats."\tđịa điểm\n"follow\tup"\ttheo dõi'), [
    ['venue', 'địa điểm', '', '', 'The venue is big. It has 200 seats.'], ['follow up', 'theo dõi', '', '', ''],
  ]);
  // Ô đầu tiên có xuống dòng ở cuối (Excel vẫn bọc ngoặc kép)
  assert.deepEqual(both('"lean against\n"\tdựa vào'), [['lean against', 'dựa vào', '', '', '']]);
  // Ngoặc kép không đóng: giữ nguyên như cũ, không nuốt các dòng sau
  assert.deepEqual(both('"budget - ngân sách\nagenda - chương trình'), [
    ['"budget', 'ngân sách', '', '', ''], ['agenda', 'chương trình', '', '', ''],
  ]);
  // Ngoặc kép giữa ô, chữ thường có ngoặc: không đụng
  assert.deepEqual(both('quote\ttrích dẫn\tHe said "hi" to the quote.'), [['quote', 'trích dẫn', '', '', 'He said "hi" to the quote.']]);
  assert.deepEqual(both('"budget" - ngân sách'), [['"budget"', 'ngân sách', '', '', '']]);
});

test('W4-V5 Sổ 10.000 từ: wordKeys là chỉ mục từ đã có (không dấu, không hoa thường), kiểm 5.000 dòng nhanh', () => {
  const state = { vocab: [] };
  for (let i = 0; i < 10000; i++) TA.vocab.add(state, { word: `Wórd${i}`, meaning: 'nghĩa' });
  TA.vocab.add(state, { word: '   ', meaning: '' });
  const t0 = Date.now();
  const keys = TA.vocab.wordKeys(state);
  const lines = Array.from({ length: 5000 }, (_, i) => `word${i * 3} - nghĩa`).join('\n');
  const parsed = TA.vocab.parseBulk(lines);
  const dups = parsed.filter((r) => keys.has(TA.util.fold(r.word))).length;
  const ms = Date.now() - t0;
  assert.equal(dups, 3334);
  assert.equal(keys.has(''), false, 'từ rỗng không vào chỉ mục');
  // Cùng kết quả với findDuplicate (cách cũ) trên một mẫu
  for (const r of parsed.slice(0, 50)) assert.equal(keys.has(TA.util.fold(r.word)), !!TA.vocab.findDuplicate(state, r.word));
  assert.ok(ms < 1500, `kiểm trùng 5.000 dòng × 10.000 từ mất ${ms} ms`);
});

test('W4-V5 Nhập nhiều từ (form): xem trước, xem trước CSV và lưu không gọi findDuplicate cho từng dòng', () => {
  const src = read('js/features/shared/forms.js');
  const start = src.indexOf('function bulkVocab(');
  const end = src.indexOf('function vocabPacks(');
  assert.ok(start > 0 && end > start);
  const bulk = src.slice(start, end);
  assert.ok(!/findDuplicate/.test(bulk), 'bulkVocab không quét cả sổ cho từng dòng');
  assert.ok(/TA\.vocab\.wordIndex\(/.test(bulk), 'bulkVocab dùng chỉ mục TA.vocab.wordIndex (luật sameWord)');
});

test('W3-V5 / W3-V7 / W3-V4 (canh mã nguồn): Enter khi đang gõ IME không lưu; tìm từ không vẽ lại giữa lúc gõ; sửa từ đã bị xoá không báo đã lưu', () => {
  const forms = read('js/features/shared/forms.js');
  assert.ok(/e\.key === 'Enter' && !e\.isComposing && e\.keyCode !== 229 && e\.target\.tagName === 'INPUT'/.test(forms), 'Enter của form từ vựng phải bỏ qua lúc đang gõ IME');
  assert.ok(/Từ này đã bị xoá ở nơi khác/.test(forms), '/Từ này đã bị xoá ở nơi khác/');
  assert.ok(/Bài tập này đã bị xoá ở nơi khác/.test(forms), '/Bài tập này đã bị xoá ở nơi khác/');
  const page = read('js/features/vocab.js');
  assert.ok(/compositionstart/.test(page), '/compositionstart/');
  assert.ok(/compositionend/.test(page), '/compositionend/');
});
