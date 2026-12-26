/**
 * Lỗi do kiểm thử khám phá theo vai (persona) tìm ra ở Nói & Viết, 2026-12-10:
 *   S1. Hộp "Chuyển phần / Nộp bài" mở sẵn phải tự đóng khi hết giờ phần thi (confirmUntil).
 *   S2. Nháp Writing cục bộ gộp theo từng câu: luyện câu khác không xoá nháp Câu 8; nộp chỉ xoá câu đã nộp.
 *   S3. Trang xem lại nhớ câu đang mở + vị trí cuộn qua lần router vẽ lại (thêm thẻ từ, ghi chú).
 *   S4. Lỗi phân tích tiếng Anh thô → lời tiếng Việt, chi tiết gập lại; khoá "Chấm tự động" khi còn câu chưa phân tích.
 *   S5. Lọc/gom "Bài đã làm" theo mã đề, không tách một đề thành nhiều mục sau khi đổi tên.
 * Chạy trong vm với DOM giả tối thiểu.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

const FILES = [
  'js/core/namespace.js',
  'js/core/utils.js',
  'js/core/html.js',
  'js/core/icons.js',
  'js/core/events.js',
  'js/core/registry.js',
  'js/core/router.js',
  'js/core/sw.js',
  'js/domain/sw.js',
  'js/features/sw.js',
  'js/features/sw-grade.js',
  'js/features/sw-writing-practice.js',
  'js/features/sw-attempts.js',
];

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    _map: map,
  };
}

/** Hộp thoại giả: nút value=cancel / value=ok, bấm thì gọi trình nghe (như TA.ui.confirm thật). */
function fakeDialog() {
  const buttons = ['cancel', 'ok'].map((value) => {
    const handlers = [];
    return { value, addEventListener: (ev, fn) => { if (ev === 'click') handlers.push(fn); }, click() { handlers.forEach((fn) => fn()); } };
  });
  return {
    isConnected: true,
    buttons,
    querySelector(sel) {
      const m = /value=(\w+)/.exec(sel);
      return m ? buttons.find((b) => b.value === m[1]) || null : null;
    },
  };
}

function load() {
  const storage = makeStorage();
  const dialogs = [];
  const doc = {
    documentElement: {},
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    querySelectorAll: (sel) => (sel === 'dialog' ? dialogs.slice() : []),
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const scrolls = [];
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: storage,
    navigator: {},
    scrollY: 0,
    scrollTo: (x, y) => scrolls.push(y),
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });

  // TA.ui.confirm giả giống bản thật: thêm <dialog> vào trang, bấm nút nào thì gỡ hộp và trả kết quả.
  win.TA.ui = {
    confirm: () => new Promise((resolve) => {
      const dlg = fakeDialog();
      dialogs.push(dlg);
      for (const b of dlg.buttons) {
        b.addEventListener('click', () => {
          dlg.isConnected = false;
          dialogs.splice(dialogs.indexOf(dlg), 1);
          resolve(b.value === 'ok');
        });
      }
    }),
  };
  return { TA: win.TA, win, storage, dialogs, scrolls };
}

test('S1: hộp xác nhận chuyển phần tự đóng (huỷ) khi hết giờ phần thi', async () => {
  const { TA, dialogs } = load();
  const wp = TA.swWritingPractice;

  // Hết giờ khi hộp còn mở: hộp bị gỡ khỏi trang, kết quả là "không chuyển" (đồng hồ đã tự chuyển phần).
  const ctrl = new AbortController();
  const pending = wp.confirmUntil({ title: 'Chuyển sang phần tiếp theo?' }, ctrl.signal);
  assert.equal(dialogs.length, 1, 'hộp xác nhận đang mở');
  ctrl.abort();
  assert.equal(await pending, false);
  assert.equal(dialogs.length, 0, 'hết giờ thì hộp phải đóng, không đè lên câu kế / trang xem lại');

  // Người học bấm "Tiếp tục" trước khi hết giờ: vẫn chuyển phần.
  const ctrl2 = new AbortController();
  const p2 = wp.confirmUntil({ title: 'Nộp bài Writing?' }, ctrl2.signal);
  dialogs[0].querySelector('button[value=ok]').click();
  assert.equal(await p2, true);
  ctrl2.abort();
  assert.equal(dialogs.length, 0);

  // Phần đã hết giờ thì không mở hộp nữa.
  const done = new AbortController();
  done.abort();
  assert.equal(await wp.confirmUntil({ title: 'x' }, done.signal), false);
  assert.equal(dialogs.length, 0);

  // Phòng luyện dùng confirmUntil với signal của phần thi, không gọi thẳng TA.ui.confirm.
  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-practice.js'), 'utf8');
  assert.match(src, /await confirmUntil\(\{[\s\S]*?\}, ctrl\.signal\)/);
  assert.doesNotMatch(src, /await TA\.ui\.confirm\(/);
});

test('S2: nháp cục bộ gộp theo câu; nộp chỉ xoá các câu đã nộp', () => {
  const { TA, storage } = load();
  const wp = TA.swWritingPractice;
  const key = wp.draftKey('writing:writing-001');
  const essay = 'Remote work gives employees flexibility. '.repeat(15);

  wp.saveLocalDraft('writing:writing-001', { 8: { text: essay } });
  // Lượt sau luyện riêng Câu 1, không khôi phục: gõ chữ đầu tiên không được xoá nháp Câu 8.
  wp.saveLocalDraft('writing:writing-001', { 1: { text: 'A man cleans the table.' } });
  let saved = JSON.parse(storage.getItem(key));
  deepEq(saved.answers, { 1: 'A man cleans the table.', 8: essay });
  assert.equal(wp.loadLocalDraft('writing:writing-001').answers['8'], essay);

  // Nộp Câu 1 → chỉ xoá nháp Câu 1, nháp Câu 8 vẫn còn để khôi phục.
  wp.clearLocalDraft('writing:writing-001', [1]);
  saved = JSON.parse(storage.getItem(key));
  deepEq(saved.answers, { 8: essay });

  // Nộp nốt Câu 8 → không còn gì, xoá hẳn khoá.
  wp.clearLocalDraft('writing:writing-001', [8]);
  assert.equal(storage.getItem(key), null);

  // "Xoá nháp cũ" (không truyền câu) vẫn xoá toàn bộ.
  wp.saveLocalDraft('writing:writing-001', { 6: { text: 'Dear Sir' }, 7: { text: 'Hello' } });
  wp.clearLocalDraft('writing:writing-001');
  assert.equal(storage.getItem(key), null);

  // Phòng luyện nộp bài chỉ xoá các câu vừa làm.
  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-practice.js'), 'utf8');
  assert.match(src, /clearLocalDraft\(examId, qs\)/);
});

test('S3: nhớ câu đang mở và vị trí cuộn qua lần vẽ lại trang xem lại', () => {
  const { TA, win } = load();
  const row = (q, open) => ({ open, dataset: { swQrow: String(q) } });
  const root = { querySelectorAll: () => [row(6, false), row(7, true), row(8, true)] };
  win.scrollY = 940;
  TA.sw.saveReviewRows('writing:abc', root);
  const rec = TA.sw.takeReviewRows('writing:abc');
  deepEq([...rec.open], [7, 8]);
  assert.equal(rec.scrollY, 940);
  assert.equal(TA.sw.takeReviewRows('writing:abc'), null, 'lấy một lần rồi xoá');

  // Trang chưa nạp xong (chưa có câu nào) thì không ghi đè bản nhớ cũ.
  TA.sw.saveReviewRows('writing:abc', root);
  TA.sw.saveReviewRows('writing:abc', { querySelectorAll: () => [] });
  deepEq([...TA.sw.takeReviewRows('writing:abc').open], [7, 8]);

  // Hai trang xem lại dùng bản nhớ khi vẽ lại (store:change → router dựng lại cả trang).
  for (const rel of ['js/features/sw-writing-review.js', 'js/features/sw-review.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /TA\.sw\.takeReviewRows\(rowsKey\)/, rel);
    assert.match(src, /TA\.sw\.saveReviewRows\(rowsKey, root\)/, rel);
  }
});

test('S4: lỗi phân tích thô đổi sang lời tiếng Việt; chặn chấm tự động khi còn câu chưa phân tích', () => {
  const { TA } = load();
  const raw = "LocalEntryNotFoundError: Cannot find an appropriate cached snapshot folder for the specified revision on the local disk and outgoing traffic has been disabled. To enable repo look-ups and downloads online, set 'HF_HUB_OFFLINE=0' as environment variable.";
  const info = TA.sw.analysisErrorInfo(raw);
  assert.match(info.message, /mô hình nhận dạng giọng nói/);
  assert.match(info.message, /Phân tích lại/);
  assert.doesNotMatch(info.message, /LocalEntryNotFound|HF_HUB/);
  assert.equal(info.detail, raw, 'chuỗi gốc giữ trong Chi tiết kỹ thuật');

  const other = TA.sw.analysisErrorInfo('RuntimeError: something broke');
  assert.match(other.message, /Chi tiết kỹ thuật/);
  assert.equal(other.detail, 'RuntimeError: something broke');
  deepEq(TA.sw.analysisErrorInfo('Không đọc được file evidence'), { message: 'Không đọc được file evidence', detail: '' });
  deepEq(TA.sw.analysisErrorInfo(''), { message: 'Phân tích thất bại.', detail: '' });

  const items = [
    { q: 5, has_audio: true, status: 'failed' },
    { q: 6, has_audio: true, status: 'analyzed' },
  ];
  const blocked = TA.sw.speakingGradeBlock(items, { 5: { status: 'failed' }, 6: { status: 'analyzed' } });
  assert.match(blocked, /câu 5 phân tích lỗi/);
  assert.equal(TA.sw.speakingGradeBlock(items, { 5: { status: 'analyzed' }, 6: { status: 'analyzed' } }), '');
  assert.match(TA.sw.speakingGradeBlock([{ q: 3, has_audio: true, status: 'recorded' }, { q: 4, has_audio: false, status: 'pending' }], {}),
    /câu 3 đang chờ phân tích; câu 4 chưa có bản ghi/);

  const review = fs.readFileSync(path.join(ROOT, 'js/features/sw-review.js'), 'utf8');
  assert.doesNotMatch(review, /\$\{a\.error \|\| 'Phân tích thất bại\.'\}/, 'không in thẳng lỗi thô');
  assert.match(review, /blocked: gradeBlocked/);
  assert.match(review, /gradeHandle\.setBlocked\(gradeBlocked\)/, 'poll phân tích xong thì mở khoá nút chấm');
  const grade = fs.readFileSync(path.join(ROOT, 'js/features/sw-grade.js'), 'utf8');
  assert.match(grade, /startBtn\.classList\.toggle\('btn--primary', !blockedReason\)/);
  assert.match(grade, /if \(blockedReason \|\| jobRunning\) return;/);
});

test('S5: Lọc theo đề gom theo mã đề, dùng tên mới nhất, kể cả sau khi đổi tên đề', () => {
  const { TA } = load();
  const att = TA.swAttempts;
  const w = (id, title, at) => ({ id, exam_id: 'writing:writing-001', exam_title: title, answered_count: 8, item_count: 8, created_at: at });
  const merged = att.mergeAttempts([
    { id: 'sp-1', test_id: 'mock-001', exam_title: 'Đề Nói 1', recorded_count: 11, item_count: 11, created_at: '2026-12-01T08:00:00Z' },
  ], [
    w('w1', 'Đề Writing số 1 (đề mẫu tự soạn)', '2026-12-02T08:00:00Z'),
    w('w2', 'Đề Writing số 1 (đề mẫu tự soạn)', '2026-12-03T08:00:00Z'),
    w('w3', 'Đề Writing số 1', '2026-12-04T08:00:00Z'),
    w('w4', 'TTTT', '2026-12-05T08:00:00Z'),
  ]);
  const opts = att.examFilterOptions(merged);
  deepEq(opts, [
    { id: 'writing:writing-001', title: 'TTTT', count: 4 },
    { id: 'mock-001', title: 'Đề Nói 1', count: 1 },
  ]);
  deepEq(att.filterAttempts(merged, { exam: 'writing:writing-001' }).map((a) => a.id), ['w4', 'w3', 'w2', 'w1']);
  const groups = att.groupAttemptsByExam(merged);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].label, 'TTTT');
  assert.equal(groups[0].items.length, 4);

  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw-attempts.js'), 'utf8');
  assert.match(src, /<option value="\$\{o\.id\}"/);
});
