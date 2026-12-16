/**
 * Chặng P6.2 + P6.4 bước 1 (docs/luu-tru/ke-hoach-p6-speaking.md):
 *   11. Trang đánh mốc kiểm như bộ máy (exams/timing.py): đoạn đề chồng sang câu trước, đoạn đề chồng
 *       "Trả lời mẫu"/"Giáo viên chữa" của bất kỳ câu nào, mốc Chuẩn bị ngoài đoạn đề cuối, mốc Đọc tài
 *       liệu sai chỗ: đều là lỗi chặn lưu (trước đây trang báo hợp lệ rồi bộ máy trả 422).
 *   12. Luyện lẻ câu 9–10 bằng video: làm lại câu không phải chờ lại 45 giây đọc tài liệu.
 *   13. Khung "Đang chuẩn bị tách đề…" ẩn khi chưa tách (CSS display:flex đè thuộc tính hidden).
 *   14. Danh sách lỗi dài ghi "và N mục khác" thay vì cắt im lặng ở 8 mục.
 *   15. (thấy khi chạy thật) Sau 45 giây đọc tài liệu, video câu 9 phát nhưng nhãn pha vẫn "Đọc tài liệu".
 *   P6.4. Trang xem lại: các dòng độ trôi chảy kèm mức tham chiếu (không phải ngưỡng ETS).
 * Lỗi 9–10 (hàng đợi phân tích, đoạn đuôi cũ) có test pytest trong engine/tests/test_api.py.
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
    addEventListener() {},
    removeEventListener() {},
    location: { hash: '', protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180' },
    document: { documentElement: {}, querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    matchMedia: () => ({ matches: false }),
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

const M = loadTA(['js/core/namespace.js', 'js/domain/sw-marker.js']).swMarker;

/** 11 câu, mỗi câu một đoạn đề 25 s, cách nhau 40 s; hợp lệ với bộ máy. */
function goodDraft() {
  let d = M.createDraft(M.DEFAULT_STRUCTURE, null, 'Đề thử');
  for (let q = 1; q <= 11; q++) {
    const base = (q - 1) * 40 + 5;
    d = M.addSegment(d, q, 'play', base, base + 25).draft;
  }
  return d;
}

test('lỗi 11: đề mẫu hợp lệ vẫn hợp lệ', () => {
  const v = M.validateDraft(goodDraft());
  assert.equal(v.ok, true, JSON.stringify(v.errors));
});

test('lỗi 11: đoạn đề bắt đầu trước khi đoạn đề của câu trước kết thúc là lỗi chặn lưu', () => {
  const d = goodDraft();
  d.items['3'].play = [[60, 70]]; // câu 2 là 45–70
  const v = M.validateDraft(d);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /Câu 3/.test(e) && /câu 2/.test(e)), JSON.stringify(v.errors));
});

test('lỗi 11: đoạn đề chồng "Trả lời mẫu" của câu khác là lỗi chặn lưu', () => {
  const d = goodDraft();
  d.items['1'].sample_answer = [[50, 60]]; // nằm trong đoạn đề câu 2 (45–70)
  const v = M.validateDraft(d);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => /Câu 2/.test(e) && /Trả lời mẫu/.test(e)), JSON.stringify(v.errors));
  // Trả lời mẫu nằm ngoài mọi đoạn đề thì được.
  d.items['1'].sample_answer = [[31, 44]];
  assert.equal(M.validateDraft(d).ok, true, JSON.stringify(M.validateDraft(d).errors));
});

test('lỗi 11: mốc Chuẩn bị ngoài đoạn đề cuối, mốc Đọc tài liệu sai chỗ là lỗi (bộ máy từ chối)', () => {
  let d = goodDraft();
  d.items['3'].prep_video_start = 200; // đoạn đề câu 3 là 85–110
  assert.equal(M.validateDraft(d).ok, false);
  // prep_s = 0 hoặc Đọc tài liệu ở câu khác 8: buildTimingPayload bỏ mốc đó, bộ máy không thấy → chỉ lưu ý.
  d = goodDraft();
  d.items['3'].prep_video_start = 90;
  d.items['3'].prep_s = 0;
  assert.equal(M.validateDraft(d).ok, true);
  d = goodDraft();
  d.items['5'].reading_video_start = 170;
  assert.equal(M.validateDraft(d).ok, true);
  d = goodDraft();
  d.items['8'].reading_video_start = 10; // ngoài đoạn đề câu 8 (285–310)
  assert.equal(M.validateDraft(d).ok, false);
  d = goodDraft();
  d.items['8'].reading_video_start = 286;
  d.items['8'].prep_video_start = 300; // cùng một đoạn đề
  assert.equal(M.validateDraft(d).ok, false, 'Đọc tài liệu và Chuẩn bị phải ở hai đoạn đề khác nhau');
  d = goodDraft();
  d.items['8'].play = [[285, 300], [301, 310]];
  d.items['8'].reading_video_start = 286;
  d.items['8'].prep_video_start = 302;
  assert.equal(M.validateDraft(d).ok, true, JSON.stringify(M.validateDraft(d).errors));
});

test('lỗi 14: danh sách lỗi dài ghi số mục còn lại', () => {
  assert.equal(typeof M.problemPreview, 'function');
  const many = Array.from({ length: 11 }, (_, i) => `Câu ${i + 1}: chưa có đoạn đề.`);
  const p = M.problemPreview(many, 8);
  assert.equal(p.shown.length, 8);
  assert.equal(p.more, 3);
  assert.equal(M.problemPreview(many.slice(0, 5), 8).more, 0);
  const src = read('js/features/sw-marker.js');
  assert.match(src, /problemPreview\(errs/);
  assert.match(src, /và \$\{[^}]*more\} mục khác/);
});

test('lỗi 13: khung tiến độ tách đề ẩn khi có thuộc tính hidden', () => {
  const css = read('css/sw.css');
  assert.match(css, /\.sw-mk-split-progress\[hidden\]\s*\{\s*display:\s*none/);
});

test('lỗi 12: luyện lẻ câu 9–10 bằng video, làm lại không đọc lại tài liệu', () => {
  const src = read('js/features/sw-speaking-practice.js');
  const start = src.indexOf('async function runVideoExam');
  const body = src.slice(start, src.indexOf('// ---- Begin Flow ----', start));
  assert.match(body, /let readDone = false;/);
  assert.match(body, /readFirst && !readDone/);
  assert.match(body, /readDone = true;/);
  // Lỗi 15 (thấy khi chạy thật): sau 45 giây đọc, video câu 9 phát mà nhãn pha vẫn "Đọc tài liệu".
  assert.match(body, /readDone = true;\s*setPhase\('Xem đề', 'prompt'\)/);
});

test('P6.4: các dòng độ trôi chảy có mức tham chiếu, không phải ngưỡng ETS', () => {
  const TA = loadTA(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/sw.js', 'js/domain/sw.js']);
  assert.equal(typeof TA.sw.fluencyLines, 'function');
  const lines = TA.sw.fluencyLines({
    word_count: 52, speech_rate_wpm: 104.4, pauses_per_100_words: 15.4, mid_clause_pause_count: 3,
    filled_pauses: 2, filled_pauses_per_minute: 4.1, longest_run_words: 9,
  });
  const text = lines.map((l) => `${l.label}: ${l.value} (${l.ref || ''})`).join('\n');
  assert.match(text, /Tốc độ nói: 104 từ\/phút/);
  assert.match(text, /B2 khoảng 118, C1 khoảng 142/);
  assert.match(text, /Ngắt nghỉ: 15 lần\/100 từ, 3 lần giữa câu/);
  assert.match(text, /Từ đệm: ít nhất 2 \(4,1\/phút\)/);
  const none = TA.sw.fluencyLines({ word_count: 30, filled_pauses: 0, filled_pauses_per_minute: 0 });
  assert.equal(none[0].value, 'máy không nghe thấy từ nào');
  assert.match(text, /Chuỗi nói liền dài nhất: 9 từ/);
  // Ít từ quá thì các tỉ lệ không đáng tin: không hiện.
  assert.equal(TA.sw.fluencyLines({ word_count: 6, speech_rate_wpm: 90 }).length, 0);
  assert.equal(TA.sw.fluencyLines(null).length, 0);
  // Bài chấm cũ chưa có số đo mới: chỉ hiện dòng có số.
  const old = TA.sw.fluencyLines({ word_count: 40, speech_rate_wpm: 120 });
  assert.equal(old.length, 1);
  const review = read('js/features/sw-review.js');
  assert.match(review, /TA\.sw\.fluencyLines\(summary\)/);
  assert.match(review, /Độ trôi chảy \(tham khảo\)/);
});
