/**
 * Chặng P6.3 (docs/luu-tru/ke-hoach-p6-speaking.md): bài mẫu Speaking vừa thời gian thật, giọng nói, nhiều ví dụ.
 *   - Bài mẫu trong hướng dẫn (js/domain/sw-guide.js) không vượt hạn mức số từ của bộ máy
 *     (15 giây ≤ 35 từ, 30 giây ≤ 68, 60 giây ≤ 135; khoảng 118 từ/phút), nhãn ghi đúng số từ.
 *   - Mục tiêu từng dạng câu dùng hạn mức mới (không còn 60–80, 30–40, 110–140 từ).
 *   - Khuôn cụm từ là lựa chọn, kèm lưu ý đừng dùng hết trong một bài; không gọi là "chuẩn ETS".
 *   - Trang xem lại: bài mẫu ghi "khoảng N từ, nói trong khoảng X giây", có nút nghe giọng máy,
 *     danh sách cụm diễn đạt thay thế (alternative_phrases).
 * Hạn mức và kiểm số từ phía bộ máy: engine/tests/test_grading.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function loadTA(files) {
  const win = {
    addEventListener() {}, removeEventListener() {},
    location: { hash: '', protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180' },
    document: { documentElement: {}, querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of files) vm.runInContext(read(rel), ctx, { filename: rel });
  return win.TA;
}

const TA = loadTA(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/domain/sw-guide.js']);
const MAX = { 15: 35, 30: 68, 60: 135 };

test('đếm từ như bộ máy: "it\'s", "o\'clock", số đếm một từ', () => {
  assert.equal(typeof TA.sw.modelAnswerInfo, 'function');
  assert.equal(TA.sw.modelAnswerInfo("Well, it's 9 o'clock — I'd say the bus is fine.").words, 10);
  const info = TA.sw.modelAnswerInfo(Array(59).fill('word').join(' '));
  assert.equal(info.words, 59);
  assert.equal(info.seconds, 30); // 59 / 118 × 60
  assert.equal(TA.sw.modelAnswerInfo('').words, 0);
});

test('bài mẫu trong hướng dẫn vừa thời gian nói, nhãn ghi đúng số từ', () => {
  const guide = (task) => TA.swGuide.guideForTask(task);
  const one = { describe_picture: 30, express_opinion: 60 };
  for (const [task, secs] of Object.entries(one)) {
    const g = guide(task);
    const n = TA.sw.modelAnswerInfo(g.sample).words;
    assert.ok(n <= MAX[secs], `${task}: ${n} từ > ${MAX[secs]}`);
    const m = g.sampleLabel.match(/(\d+) từ/);
    assert.ok(m && Math.abs(Number(m[1]) - n) <= 3, `${task}: nhãn "${g.sampleLabel}" nhưng bài có ${n} từ`);
  }
  for (const task of ['respond_questions', 'respond_info']) {
    const parts = guide(task).sample.split(/\n\n/);
    for (const p of parts) {
      const m = p.match(/^\[Q(\d+)[^\]]*?(\d+)\s*s\]\s*/);
      assert.ok(m, `${task}: đoạn mẫu thiếu nhãn [Qn · Ns]: ${p.slice(0, 40)}`);
      const n = TA.sw.modelAnswerInfo(p.slice(m[0].length)).words;
      assert.ok(n <= MAX[Number(m[2])], `${task} Q${m[1]}: ${n} từ > ${MAX[Number(m[2])]}`);
    }
  }
  const src = read('js/domain/sw-guide.js');
  for (const old of ['60–80 từ', '30–40 từ', '110–140 từ']) assert.ok(!src.includes(old), `còn hạn mức cũ "${old}"`);
});

test('khuôn cụm từ là lựa chọn, không gọi là "chuẩn ETS"', () => {
  const guide = (task) => TA.swGuide.guideForTask(task);
  for (const task of ['describe_picture', 'respond_questions', 'respond_info', 'express_opinion']) {
    assert.match(guide(task).phrasesNote || '', /đừng dùng hết/i, task);
  }
  // Khuôn cũ kiểu văn viết không còn trong bài mẫu Câu 11.
  assert.doesNotMatch(guide('express_opinion').sample, /In my opinion|First of all|For these reasons/);
  const sc = read('js/features/sw-self-check.js');
  assert.ok(!sc.includes('chuẩn ETS'), 'sw-self-check.js còn chữ "chuẩn ETS"');
  assert.match(sc, /g\.phrasesNote/);
});

test('trang xem lại: số từ, số giây, nút nghe bài mẫu, cụm diễn đạt thay thế', () => {
  const src = read('js/features/sw-review.js');
  assert.match(src, /TA\.sw\.modelAnswerInfo\(g\.improved_answer_en\)/);
  assert.match(src, /khoảng \$\{[^}]*words\} từ, nói trong khoảng \$\{[^}]*seconds\} giây/);
  assert.match(src, /data-sw-say/);
  assert.match(src, /TA\.ui\.speakFrom/);
  assert.match(src, /alternative_phrases/);
  assert.match(src, /Cách nói tự nhiên hơn/);
});
