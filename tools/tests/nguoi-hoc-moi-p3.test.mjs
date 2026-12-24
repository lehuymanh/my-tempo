/**
 * Lỗi nhỏ của đợt thử người học mới (docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md, M27–M42): phần chạy được không cần
 * trình duyệt. Tràn ngang phòng luyện, con trỏ khi đóng hộp Nộp bài, nhấp đúp ở chế độ Đọc: tools/features-e2e.py;
 * tự tải bản ghi lên lại: persona-speaking.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseAnswerKey } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** Mảng tạo trong vm thuộc realm khác: chép ra mới so được bằng deepEqual. */
const plain = (o) => JSON.parse(JSON.stringify(o));

function load(files, globals = {}) {
  const window = { TA_CONTENT: null, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set, WeakMap, Proxy, Reflect, TextDecoder, TextEncoder,
    setTimeout, clearTimeout, setInterval, clearInterval, requestIdleCallback: () => 0,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' }, ...globals,
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'];

// ---------- M32 ----------
test('M32: phụ đề bị lưu sai mã ("Iâ€™m") được sửa lại và báo; chữ đúng thì không đụng tới', () => {
  const S = load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictation-engine.js', 'js/domain/subtitles.js']).subtitles;
  const srt = (t) => new TextEncoder().encode(`1\n00:00:00,500 --> 00:00:04,000\n${t}\n`);
  const bad = S.load(srt('Not yet. Iâ€™m waiting for the cafÃ© manager â€“ sorry.'), 'a.srt');
  assert.equal(bad.cues[0].text, 'Not yet. I’m waiting for the café manager – sorry.');
  assert.deepEqual(plain(bad.repaired), { count: 3, from: 'Iâ€™m', to: 'I’m' });
  const viet = 'Tiếng Việt và đường phố';
  const hong = S.decode(new TextEncoder().encode(viet), { encoding: 'windows-1252' }).text;   // mở UTF-8 như windows-1252
  assert.notEqual(hong, viet);
  assert.equal(S.load(srt(hong), 'b.srt').cues[0].text, viet);
  for (const ok of ['I’m at the “CAFÉ” – it’s €5…', 'Tiếng Việt: “đường” Â, Ã', 'He said “naïve”, “Gauß”.']) {
    const r = S.load(srt(ok), 'c.srt');
    assert.equal(r.cues[0].text, ok);
    assert.equal(r.repaired, null, ok);
  }
  // Lời dán vào ô cũng được sửa
  const paste = S.fromPaste('Theyâ€™re going to email me the figures. Donâ€™t worry about it.');
  assert.match(paste.cues.map((c) => c.text).join(' '), /They’re going .* Don’t worry/);
  assert.equal(paste.repaired.count, 2);
});

// ---------- M35 ----------
test('M35: câu còn chỗ trống không thành ví dụ của thẻ từ', () => {
  const TA = load([...CORE, 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/sessions.js', 'js/domain/notes.js']);
  const text = 'The system (131) ___ the paper timesheets that we have used for many years. Please submit timesheets by Friday.';
  assert.equal(TA.notes.extractSentence(text, 'timesheets'), 'Please submit timesheets by Friday.', 'có câu lành chứa từ đó thì lấy câu lành');
  assert.equal(TA.notes.extractSentence(text, 'paper'), '');
  assert.equal(TA.notes.extractSentence('The report ------- by noon today must be complete.', 'complete'), '');
  assert.equal(TA.notes.extractSentence('We offer well-known brands -- at low prices.', 'brands'), 'We offer well-known brands -- at low prices.');
});

test('M35: khoá sai một dòng chỉ báo một lần', () => {
  const r = parseAnswerKey('104. C\n105. E\n106. ???\n107. D');
  assert.deepEqual(r.keys.map((k) => k.no), [104, 107]);
  assert.deepEqual(r.warnings, ['dòng 2: bỏ qua "105. E" (đáp án chỉ là A–D)', 'dòng 3: không đọc được đáp án từ "106. ???"']);
});

// ---------- M41 ----------
test('M41: nháp Viết nói rõ câu nào, bao nhiêu từ; giữ giờ còn lại của phần đang làm', () => {
  const box = new Map();
  const localStorage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: (k) => box.delete(k) };
  const TA = load([...CORE, 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-writing-practice.js'], { localStorage });
  const W = TA.swWritingPractice;
  W.saveLocalDraft('w', { 8: { text: 'I agree with this idea.' }, 6: { text: '   ' } }, { key: '8', left: 754.4 });
  let d = W.loadLocalDraft('w');
  assert.deepEqual(plain(W.draftQuestions(d)), [{ q: 8, words: 5 }]);
  assert.equal(W.draftClock(d, [8], 1800), 754);
  assert.equal(W.draftClock(d, [6], 600), null, 'câu chưa viết gì thì tính giờ từ đầu');
  assert.equal(W.draftClock(d, [7, 8], 1800), null, 'phần gồm câu khác thì tính giờ từ đầu');
  W.saveLocalDraft('w', { 8: { text: 'I agree with this idea.' } }, { key: '8', left: 3 });
  assert.equal(W.draftClock(W.loadLocalDraft('w'), [8], 1800), 60, 'gần hết giờ thì vẫn đủ một phút');
  W.saveLocalDraft('w', { 7: { text: 'Dear Sir' } }, { key: '7', left: 500 });
  W.clearLocalDraft('w', [8]);   // đã nộp câu 8
  d = W.loadLocalDraft('w');
  assert.deepEqual([plain(d.left), W.draftQuestions(d).map((x) => x.q)[0]], [{ 7: 500 }, 7]);
  // Nháp lưu từ bản cũ (chưa có giờ) vẫn đọc được
  assert.equal(W.draftClock({ answers: { 8: 'text' } }, [8], 1800), null);
  assert.deepEqual(plain(W.draftQuestions(null)), []);
});
