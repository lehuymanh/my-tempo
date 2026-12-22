/**
 * Sửa lỗi sau đợt audit Nói & Viết ngày 2026-12-08 (bản 2.1.1):
 *   1. Writing: bấm đúp "Bắt đầu" tạo hai lượt làm → khoá bằng runState 'starting' trước khi gọi bộ máy;
 *      Speaking: cùng lỗi ở startExam (chờ mic, tạo phiên).
 *   2. Speaking: tải bản ghi lên lỗi thì có nút "Thử tải lại" gửi lại đúng bản ghi còn trong trang.
 *   3. Câu phân tích hỏng: danh sách có failed_count, trạng thái "Lỗi phân tích" thay vì "Đang phân tích" mãi.
 *   4. Trang xem lại: khối chấm điểm mount một lần, giữ qua các lần vẽ lại (không xoá lượt chấm đang chạy).
 *   5. Poll của trang xem lại và danh sách không dừng hẳn sau một lần lỗi thoáng qua.
 *   6. Lịch sử không còn giới hạn 50 lượt (test pytest trong engine/tests).
 *   7. Lời của bộ chấm không còn "..": TA.sw.endSentence.
 *   8. Câu chữ cũ "Mở bằng Nhip.cmd", "cửa sổ Nhip.cmd" → biểu tượng Nhịp TOEIC.
 * Cùng đợt: prompt chấm chọn mức thấp hơn khi phân vân (quyết định của người học), prompt Writing có mục
 * quy tắc ưu tiên hơn skill, scale.py dẫn nguồn ETS (Score User Guide 2025).
 * Hành vi trên trang (bấm đúp, khối chấm không bị dựng lại) đã chạy thử bằng Playwright trên máy chủ thử;
 * ở đây khoá bằng test hàm thuần và kiểm tra tĩnh để lỗi không quay lại.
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
  const map = new Map();
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: {
      documentElement: {},
      querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
      getElementById: () => null,
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, Blob, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of files) vm.runInContext(read(rel), ctx, { filename: rel });
  return win.TA;
}

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/sw.js', 'js/domain/sw.js'];

/** Đoạn mã của một hàm (từ khai báo tới khai báo hàm cùng cấp tiếp theo), đủ để kiểm thứ tự câu lệnh. */
function fnBody(src, header) {
  const start = src.indexOf(header);
  assert.ok(start >= 0, `không thấy "${header}"`);
  const next = src.indexOf('\n      async function ', start + header.length);
  return src.slice(start, next > 0 ? next : undefined);
}

test('7. TA.sw.endSentence: chỉ thêm "." khi câu chưa có dấu kết thúc (hết "..")', () => {
  const TA = loadTA(CORE);
  const e = TA.sw.endSentence;
  assert.equal(e('Thiếu mạo từ'), 'Thiếu mạo từ.');
  assert.equal(e('Ghi sai đồ vật có thể bị coi là không khớp tranh.'), 'Ghi sai đồ vật có thể bị coi là không khớp tranh.');
  assert.equal(e('  Sai thì?  '), 'Sai thì?');
  assert.equal(e('Nên dùng "a book".'), 'Nên dùng "a book".');
  assert.equal(e('Câu hỏi cụt (thiếu giờ ăn).'), 'Câu hỏi cụt (thiếu giờ ăn).');
  assert.equal(e('Dùng “reading”'), 'Dùng “reading”.');
  assert.equal(e('Còn nữa…'), 'Còn nữa…');
  assert.equal(e(''), '');
  assert.equal(e(null), '');

  for (const f of ['js/features/sw-review.js', 'js/features/sw-writing-review.js']) {
    const src = read(f);
    assert.doesNotMatch(src, /problem\}\.<\/span>/, `${f}: không còn nối "." cứng sau lời nhận xét`);
    assert.match(src, /TA\.sw\.endSentence\((iss|i)\.problem\)/, `${f}: dùng endSentence`);
  }
});

test('3. attemptStatus: câu phân tích hỏng → "Lỗi phân tích" khi mọi câu đã xong; còn câu chờ thì vẫn "Đang phân tích"', () => {
  const TA = loadTA(CORE);
  const st = (o) => TA.sw.attemptStatus({ kind: 'speaking', status: 'recorded', completed_at: '2026-12-08T14:36:31Z', ...o }).id;
  assert.equal(st({ recorded_count: 2, analyzed_count: 1, failed_count: 1 }), 'failed');
  assert.equal(st({ recorded_count: 1, analyzed_count: 0, failed_count: 1 }), 'failed');
  assert.equal(st({ recorded_count: 2, analyzed_count: 0, failed_count: 1 }), 'analyzing', 'còn một câu chưa xong');
  assert.equal(st({ recorded_count: 2, analyzed_count: 1, failed_count: 0 }), 'analyzing');
  assert.equal(st({ recorded_count: 2, analyzed_count: 2 }), 'analyzing', 'không có failed_count (bộ máy cũ): giữ cách cũ');
  assert.equal(TA.sw.attemptStatus({ kind: 'speaking', status: 'analyzed', recorded_count: 2, analyzed_count: 2, failed_count: 0 }).id, 'pending_grade');
  assert.equal(TA.sw.attemptStatus({ kind: 'writing', completed_at: 'x', failed_count: 3, recorded_count: 3 }).id, 'pending_grade', 'Writing không có phân tích');

  // Danh sách giữ failed_count qua normalizeAttempt và ngừng poll (chỉ poll khi còn 'analyzing')
  const norm = TA.sw.normalizeAttempt({ id: 'a', status: 'recorded', completed_at: 'x', recorded_count: 1, analyzed_count: 0, failed_count: 1, item_count: 1 }, 'speaking');
  assert.equal(norm.statusInfo.id, 'failed');
  assert.equal(norm.statusInfo.label, 'Lỗi phân tích');
  const attempts = read('js/features/sw-attempts.js');
  assert.match(attempts, /\{ id: 'failed', label: 'Lỗi phân tích' \}/, 'bộ lọc trạng thái có "Lỗi phân tích"');
  assert.match(attempts, /a\.statusInfo\.id === 'analyzing'\)\) \{\s*pollTimer = setTimeout/, 'chỉ poll khi còn bài đang phân tích');
  assert.match(read('js/features/sw-review.js'), /failed_count: failedCount/, 'trang xem lại truyền số câu hỏng');
});

test('4. Khối chấm điểm: mount một lần, update() đổi tiêu đề, destroy() khi đã có tổng kết', () => {
  const TA = loadTA([...CORE, 'js/features/sw-grade.js']);
  const g = TA.swGrade;
  assert.equal(g.gradeHeading(0, 11), 'Bài chưa được chấm điểm');
  assert.equal(g.gradeHeading(3, 11), 'Đã chấm 3/11 câu, chưa có tổng kết');
  const shell = String(g.renderGradeShell({ kind: 'speaking', sessionId: 's1', totalCount: 11, gradedCount: 2, showApi: false }));
  assert.match(shell, /<span data-sw-grade-heading>Đã chấm 2\/11 câu, chưa có tổng kết<\/span>/);
  assert.equal(g.mountGradeBlock(null, {}), null);

  const src = read('js/features/sw-grade.js');
  assert.match(src, /update\(\{ gradedCount: n \} = \{\}\) \{/);
  assert.match(src, /destroy: cleanup,/);
  for (const f of ['js/features/sw-review.js', 'js/features/sw-writing-review.js']) {
    const s = read(f);
    assert.equal((s.match(/TA\.swGrade\.mountGradeBlock\(/g) || []).length, 1, `${f}: một chỗ mount`);
    assert.match(s, /if \(!gradeHost\) \{\s*gradeHost = document\.createElement\('div'\);\s*gradeHandle = TA\.swGrade\.mountGradeBlock\(gradeHost,/, `${f}: chỉ mount khi chưa có`);
    assert.match(s, /gradeHandle\.update\(\{ gradedCount: graded \}\)/, `${f}: vẽ lại chỉ cập nhật tiêu đề`);
    assert.match(s, /scoreSlot\.appendChild\(gradeHost\)/, `${f}: chuyển nguyên khối sang ô mới`);
    assert.match(s, /gradeHandle\.destroy\(\)/, `${f}: có tổng kết thì gỡ khối`);
  }
});

test('5. Poll không dừng hẳn sau một lần lỗi: trang xem lại thử lại chậm hơn, danh sách giữ nguyên', () => {
  const review = read('js/features/sw-review.js');
  assert.doesNotMatch(review, /refresh\(\)\.catch\(\(\) => \{\}\)/, 'không nuốt lỗi rồi dừng poll');
  assert.match(review, /function schedulePoll\(delay\) \{[\s\S]*?refresh\(\)\.catch\(\(\) => \{ if \(alive\) schedulePoll\(8000\); \}\);/);
  const attempts = read('js/features/sw-attempts.js');
  assert.match(attempts, /if \(silent && state\.loaded && !state\.error\) \{\s*pollTimer = setTimeout\(\(\) => loadAttempts\(\{ silent: true \}\), 8000\);\s*return;/);
});

test('1. Bấm đúp "Bắt đầu": Writing và Speaking khoá bằng runState "starting" trước khi gọi bộ máy', () => {
  const wr = fnBody(read('js/features/sw-writing-practice.js'), 'async function beginExam() {');
  const iStart = wr.indexOf("runState = 'starting';");
  const iPost = wr.indexOf("TA.sw.api.post('/writing/sessions'");
  assert.ok(iStart > 0 && iPost > iStart, 'Writing: đặt starting trước POST /writing/sessions');
  assert.match(wr, /if \(runState !== 'ready' \|\| !exam\) return;/, 'lần bấm thứ hai bị chặn');
  assert.match(wr, /beginBtn\.disabled = true/);

  const sp = fnBody(read('js/features/sw-speaking-practice.js'), 'async function startExam() {');
  const jStart = sp.indexOf("runState = 'starting';");
  const jMic = sp.indexOf('await initMic()');
  const jPost = sp.indexOf("TA.sw.api.post('/sessions'");
  assert.ok(jStart > 0 && jMic > jStart && jPost > jStart, 'Speaking: đặt starting trước khi chờ mic và tạo phiên');
  assert.match(sp, /if \(alive && runState === 'starting'\) runState = 'ready';/, 'mic hỏng thì cho bấm lại');
});

test('2. Tải bản ghi Speaking lỗi: nút "Thử tải lại" gửi lại đúng bản ghi, tắt mic, chỉ nộp khi đủ', () => {
  const src = read('js/features/sw-speaking-practice.js');
  assert.match(src, /const send = \(\) => uploadWithRetry\(\(\) => uploadSpeakingItem\(sessionId, q, mainBlob, tailBlob, meta\)\);\s*const upload = send\(\);\s*upload\.retry = send;/);
  const block = src.slice(src.indexOf('let pending = uploads.filter'), src.indexOf('/finish`'));
  assert.match(block, /data-sw-sp-retry-upload/);
  // P0-3 (2026-12-20): bản ghi dở nay lưu tạm vào IndexedDB nên tải lại trang KHÔNG mất —
  // câu cảnh báo cũ "Đừng đóng hay tải lại trang" đã được thay bằng thông báo bản ghi đã lưu tạm trên máy
  assert.match(block, /lưu tạm trên máy/);
  assert.match(block, /recorder\.close\(\)/, 'đã ghi xong thì tắt mic trong lúc chờ');
  assert.match(block, /while \(pending\.length\) \{/, 'lặp tới khi đủ (bộ máy chỉ nhận Nộp khi đủ bản ghi)');
  assert.match(block, /p\.retry\(\)/);
});

test('8. Không còn câu chữ cũ "Mở bằng Nhip.cmd", "cửa sổ Nhip.cmd" trên giao diện', () => {
  const files = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${rel}/${e.name}`);
      else if (e.name.endsWith('.js')) files.push(`${rel}/${e.name}`);
    }
  };
  for (const d of ['js/core', 'js/domain', 'js/features']) walk(d);
  for (const f of files) {
    const src = read(f).split('\n').filter((l) => !/^\s*(\/\*\*|\*|\/\/)/.test(l)).join('\n'); // bỏ dòng chú thích
    assert.doesNotMatch(src, /bằng (<code>|<strong>)?Nhip\.cmd/i, `${f}: "mở bằng Nhip.cmd"`);
    assert.doesNotMatch(src, /[Cc]ửa sổ (<code>)?Nhip\.cmd/, `${f}: "cửa sổ Nhip.cmd"`);
    assert.doesNotMatch(src, /, mở Nhip\.cmd,|như <code>Nhip\.cmd<\/code>/, `${f}: câu cũ khác về Nhip.cmd`);
  }
  assert.match(read('js/features/sw.js'), /Mở Nhịp bằng biểu tượng Nhịp TOEIC để dùng Nói &amp; Viết/);
});

test('Quyết định của người học: phân vân giữa hai mức thì chọn mức thấp hơn; Writing có mục ưu tiên hơn skill; scale.py dẫn nguồn ETS', () => {
  const p = (f) => read(`engine/src/toeic_grader/prompts/${f}`);
  assert.match(p('grade_session.md'), /between two adjacent bands, give the lower score/);
  assert.match(p('grader_system.md'), /between two adjacent\s+bands, choose the lower band/);
  assert.match(p('grade_writing.md'), /between two adjacent scores, give the lower score/);
  assert.match(p('grade_writing.md'), /^## Rules that take precedence \(also over any coaching skill loaded in this chat\)$/m);
  for (const f of ['grade_session.md', 'grader_system.md', 'grade_writing.md']) {
    assert.doesNotMatch(p(f), /lower your confidence rather than the score|lower the score only when/, `${f}: bỏ quy tắc cũ`);
  }
  const scale = read('engine/src/toeic_grader/grading/scale.py');
  assert.match(scale, /toeic-speaking-writing-score-user-guide\.pdf/);
  assert.match(scale, /about 11 points for Speaking and 15 for Writing/);
  assert.match(scale, /không phải điểm ETS/);
});
