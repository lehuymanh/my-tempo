/**
 * noi-trang (đợt 3, nửa trang): phần lõi không chạm DOM.
 *  - xem-lai-11: tổng kết 7 ngày không đếm phiên trống; phút Speaking/Writing ước lượng theo số câu đã làm.
 *  - giao-dien-18: tên dạng câu là "Câu 1–2", không còn "Q1–2".
 *  - xem-lai-4: khung tự rà chỉ nói "theo tranh" khi câu có tranh.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/sw.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/stats.js', 'js/domain/sw.js', 'js/domain/sw-guide.js',
];

function load() {
  const win = {
    location: { protocol: 'file:', href: 'file:///x/index.html', hash: '', origin: 'null', host: '', search: '' },
    document: { querySelector: () => null, getElementById: () => null, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node' },
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, console,
  };
  win.window = win; win.globalThis = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  return win.TA;
}

const TODAY = '2026-10-10';
const sp = (id, recorded, extra = {}) => ({ id, kind: 'speaking', item_count: 11, recorded_count: recorded, created_at: '2026-10-09T09:00:00', status: recorded ? 'graded' : 'created', ...extra });
const wr = (id, answered, extra = {}) => ({ id, kind: 'writing', item_count: 8, answered_count: answered, created_at: '2026-10-09T09:00:00', ...extra });

test('xem-lai-11: phiên chưa ghi gì không tính vào số bài 7 ngày, số bài đã chấm và số lượt gần đây', () => {
  const TA = load();
  const sum = TA.sw.summarizeAttempts([sp('rong', 0, { status: 'graded', graded_at: '2026-10-09T10:00:00' }), wr('rong2', 0), sp('co', 5), wr('co2', 3, { status: 'graded', graded_at: '2026-10-09T10:00:00' })], { today: TODAY });
  assert.equal(sum.speaking.recent7d, 1);
  assert.equal(sum.writing.recent7d, 1);
  assert.equal(sum.recent7dCount, 2);
  assert.equal(sum.graded7d, 2, 'chỉ hai bài đã làm và đã chấm; hai phiên trống không thêm');
  // tổng số bài vẫn đếm đủ (trang Bài đã làm còn hiện cả phiên trống)
  assert.equal(sum.speaking.total, 2);
});

test('xem-lai-11: phiên trống mà đã chấm (không thể xảy ra) cũng không đếm vào graded7d', () => {
  const TA = load();
  const sum = TA.sw.summarizeAttempts([sp('x', 0, { status: 'graded', graded_at: '2026-10-09T10:00:00' })], { today: TODAY });
  assert.equal(sum.graded7d, 0);
  assert.equal(sum.speaking.recent7d, 0);
});

test('xem-lai-11: ước lượng phút theo số câu đã làm, không phải một số cố định cho mỗi bài', () => {
  const TA = load();
  const small = TA.sw.summarizeAttempts([sp('a', 2), wr('b', 1)], { today: TODAY });
  const big = TA.sw.summarizeAttempts([sp('c', 11), wr('d', 8)], { today: TODAY });
  assert.ok(small.speaking.recentMin > 0 && small.speaking.recentMin < 5, `2 câu nói chỉ vài phút, thấy ${small.speaking.recentMin}`);
  assert.ok(small.writing.recentMin > 0 && small.writing.recentMin <= 10, `1 câu viết, thấy ${small.writing.recentMin}`);
  assert.ok(big.speaking.recentMin >= 15 && big.speaking.recentMin <= 25, `đề Speaking đủ ~20 phút, thấy ${big.speaking.recentMin}`);
  assert.ok(big.writing.recentMin >= 45 && big.writing.recentMin <= 65, `đề Writing đủ ~60 phút, thấy ${big.writing.recentMin}`);
  const none = TA.sw.summarizeAttempts([sp('e', 0)], { today: TODAY });
  assert.equal(none.speaking.recentMin, 0);
});

test('xem-lai-11: tổng kết tuần dùng phút ước lượng theo số câu; bản tóm tắt cũ (chỉ có số bài) vẫn có số dự phòng', () => {
  const TA = load();
  const state = TA.store.defaults();
  const sum = TA.sw.summarizeAttempts([sp('a', 11), sp('trong', 0)], { today: TODAY });
  const dg = TA.stats.weeklyDigest(state, { swSummary: sum, today: TODAY });
  assert.equal(dg.totalMinutes, sum.speaking.recentMin);
  const old = { available: true, speaking: { recent7d: 1, pending: 0, daysSinceLast: 0 }, writing: null, graded7d: 0, recentItems: [] };
  const dgOld = TA.stats.weeklyDigest(state, { swSummary: old, today: TODAY });
  assert.ok(dgOld.totalMinutes > 0, 'bản cũ chỉ có số bài vẫn được tính một số phút ước lượng');
});

test('giao-dien-18: tên dạng câu là "Câu 1–2", không còn "Q1–2"', () => {
  const TA = load();
  assert.ok(TA.sw.TASKS.length >= 8);
  for (const t of TA.sw.TASKS) assert.match(t.qRange, /^Câu \d/, t.id);
  assert.equal(TA.sw.TASKS.find((t) => t.id === 'read_aloud').qRange, 'Câu 1–2');
  assert.equal(TA.sw.TASKS.find((t) => t.id === 'express_opinion').qRange, 'Câu 11');
});

test('xem-lai-4: khung tự rà nói "theo đề" khi câu không có tranh, "theo tranh" khi có', () => {
  const TA = load();
  const withPic = TA.swGuide.checklistFor('describe_picture', { hasPicture: true });
  const noPic = TA.swGuide.checklistFor('describe_picture', { hasPicture: false });
  const unknown = TA.swGuide.checklistFor('describe_picture', {});
  assert.match(withPic.map((c) => c.label).join('|'), /theo tranh/);
  assert.doesNotMatch(noPic.map((c) => c.label).join('|'), /tranh/);
  assert.match(noPic.map((c) => c.label).join('|'), /theo đề/);
  assert.match(unknown.map((c) => c.label).join('|'), /theo tranh/, 'chưa biết có tranh hay không thì giữ nguyên');
  assert.equal(noPic.length, withPic.length);
  assert.deepEqual(noPic.map((c) => c.id), withPic.map((c) => c.id), 'id tiêu chí giữ nguyên để bản tự rà đã lưu vẫn khớp');
  // dạng khác không đổi
  assert.deepEqual(TA.swGuide.checklistFor('read_aloud', { hasPicture: false }), TA.swGuide.guideForTask('read_aloud').checklist);
});

test('giao-dien-12c: lời cách cài chỉ hiện một lần (lời báo đã kèm sẵn thì không thêm dòng riêng)', () => {
  const TA = load();
  const bare = 'Chưa cài bộ máy Nói & Viết.';
  const hint = TA.sw.engineInstallHint(bare, 'win');
  assert.match(hint, /Cai-dat-Noi-Viet\.cmd/);
  const withHint = `${bare} ${hint}`;
  assert.equal(TA.sw.engineInstallHint(withHint, 'win'), '', 'lời báo đã có cách cài thì không in lại');
  assert.equal(TA.sw.engineInstallHint('Lỗi khác', 'win'), '');
});

test('xem-lai-4: nhãn Câu cho dạng câu dùng chung trong phòng luyện không còn chữ Q', () => {
  const TA = load();
  for (const t of TA.sw.TASKS) assert.doesNotMatch(`${t.qRange} · ${t.label}`, /\bQ\d/);
});

test('phong-speaking-1: lý do chưa chấm chỉ tới nút "Nộp phần đã nói (N câu)" khi có câu chưa ghi và đã ghi ít nhất một câu', () => {
  const TA = load();
  const it = (q, has) => ({ q, has_audio: has, status: has ? 'analyzed' : 'pending' });
  const partial = TA.sw.speakingGradeBlock([it(1, true), it(2, true), it(3, false)], {});
  assert.match(partial, /câu 3 chưa có bản ghi/);
  assert.match(partial, /Nộp phần đã nói \(2 câu\)/);
  assert.doesNotMatch(TA.sw.speakingGradeBlock([it(1, false), it(2, false)], {}), /Nộp phần đã nói/, 'chưa ghi câu nào thì không có gì để nộp');
  const waiting = TA.sw.speakingGradeBlock([{ q: 1, has_audio: true, status: 'recorded' }, it(2, true)], {});
  assert.doesNotMatch(waiting, /Nộp phần đã nói/, 'đã ghi đủ chỉ đang chờ phân tích: không cần nộp riêng');
  assert.equal(TA.sw.speakingGradeBlock([it(1, true)], {}), '');
});
