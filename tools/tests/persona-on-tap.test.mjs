/**
 * Kiểm thử thăm dò theo persona (bác Sáu, Hằng, Phong, Trang, Đạt, bà Tư), 2026-12-10: giới hạn ôn mỗi ngày,
 * tồn đọng quá hạn, thời gian học và tổng kết tuần.
 *   W2-V1. "Lượt ôn tối đa mỗi ngày" trừ lượt đã ôn hôm nay (trước đây chỉ là cỡ hàng đợi, tồn đọng nạp lại mãi).
 *   W2-V2. Màn "Xong lượt ôn": ngày mai tính cả thẻ quá hạn còn lại; dừng sớm thì mời ôn tiếp.
 *   W2-V3. Gợi ý ROI "srs-due": số thẻ và số phút khớp hàng đợi thật của #/review.
 *   W2-V7, W4-V6. "Thời gian" của lượt ôn là tổng thời gian từng thẻ (tối đa 60 s, không âm), không phải đồng hồ tường.
 *   W3-V3. Bấm ba lần vào nút chấm không chấm thẻ kế tiếp chưa thấy (bỏ qua cú bấm e.detail > 1).
 *   W4-V7. Nhập hàng loạt từ không thành hàng nghìn phút học.
 *   W2-S3. Tổng kết tuần đếm mọi ngày có Nói & Viết (recentDays), không chỉ 5 lượt mới nhất.
 *   W2-S7. Dòng Nói & Viết của bản tóm tắt không lặp số lượt.
 *   W4-V4. Mở thẳng index.html (sổ trống): trang chủ nói rõ đây là bộ dữ liệu riêng.
 * Chạy trong vm, không cần trình duyệt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js',
  'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/sw.js', 'js/domain/principles.js',
];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/review.js'];
const INJECT = {
  'js/features/review.js': '  TA.__review = { start, grade, getRun: () => run, setRun: (r) => { run = r; } };',
};

function load(extra = FEATURES) {
  const window = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    requestAnimationFrame: (fn) => fn(),
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {} } },
      createElement: () => ({ className: '', style: {}, setAttribute() {}, appendChild() {}, querySelector: () => null, remove() {} }),
      querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
      body: { appendChild() {}, append() {}, style: {} },
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (INJECT[f]) {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}${INJECT[f]}\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

/** Sổ có `overdue` thẻ quá hạn 1–21 ngày và `fresh` từ mới (mặc định: giới hạn 200 lượt ôn, 15 thẻ mới mỗi ngày). */
function backlog(TA, { overdue = 450, fresh = 20 } = {}) {
  const s = TA.store.defaults();
  s.settings.extraCard = null;
  TA.store.get = () => s;
  TA.store.update = (fn) => { fn(s); };
  const today = TA.util.todayISO();
  for (let i = 0; i < overdue; i++) {
    const c = TA.vocab.add(s, { word: `term${i}`, meaning: `nghĩa ${i}`, date: TA.util.addDays(today, -60) });
    const last = TA.util.addDays(today, -30);
    Object.assign(c.srs, { reps: 3, last, interval: 9, due: TA.util.addDays(today, -1 - (i % 21)), introduced: last });
  }
  for (let i = 0; i < fresh; i++) TA.vocab.add(s, { word: `new${i}`, meaning: `mới ${i}`, date: today });
  return { s, today };
}

const env = { localVoice: false };

/** Bật ctx.on giả: gom trình nghe theo bộ chọn để gọi như khi bấm chuột. */
function mountReview(TA, s) {
  const handlers = {};
  const ctx = {
    state: s, query: {}, rerender() {}, cleanup() {},
    on: (type, sel, fn) => { handlers[`${type} ${sel}`] = fn; },
  };
  TA.media = { hydrate() {} };
  const page = TA.registry.pages().find((p) => p.id === 'review');
  page.mount({ querySelector: () => null }, ctx);
  return { ctx, page, handlers };
}

test('W2-V1 Giới hạn lượt ôn mỗi ngày trừ lượt đã ôn hôm nay; hết giới hạn thì Ôn tập nói rõ, tồn đọng sang mai', () => {
  const TA = load();
  const { s, today } = backlog(TA);
  let q = TA.srs.buildQueue(s, { today, env });
  assert.equal(q.due.length, 200);
  assert.equal(q.fresh.length, 15);
  // Ôn 30 thẻ đến hạn
  for (const c of q.due.slice(0, 30)) TA.srs.answer(s, c.id, 3, { today });
  assert.equal(TA.srs.reviewsToday(s, today), 30);
  q = TA.srs.buildQueue(s, { today, env });
  assert.equal(q.due.length, 170, 'còn 200 − 30 lượt ôn hôm nay');
  assert.equal(q.totalDue, 420);
  // Học lại trong lượt, "Luyện thêm" và thẻ mới không trừ vào giới hạn lượt ôn
  const extra = q.due[0];
  TA.srs.answer(s, extra.id, 3, { today, relearn: true });
  TA.srs.answer(s, extra.id, 3, { today, relearn: true, practice: true });
  TA.srs.answer(s, q.fresh[0].id, 3, { today });
  assert.equal(TA.srs.reviewsToday(s, today), 30);
  // Ôn nốt 170 thẻ: hết giới hạn hôm nay dù còn tồn đọng
  for (const c of q.due) TA.srs.answer(s, c.id, 3, { today });
  q = TA.srs.buildQueue(s, { today, env });
  assert.equal(q.due.length, 0);
  assert.equal(q.totalDue, 250);
  // Ngày mai có lại đủ 200 lượt
  assert.equal(TA.srs.buildQueue(s, { today: TA.util.addDays(today, 1), env }).due.length, 200);
  // Lượt theo buổi học (ignoreLimits) không bị giới hạn
  assert.equal(TA.srs.buildQueue(s, { today, env, ignoreLimits: true }).due.length, 250);

  // Hết thẻ mới nữa: màn Ôn tập nói đã đạt giới hạn lượt ôn và số thẻ chờ sang mai
  s.settings.dailyNewLimit = 1;
  const page = TA.registry.pages().find((p) => p.id === 'review');
  const out = text(page.render({ state: s, query: {} }));
  assert.match(out, /Hôm nay đã ôn xong/);
  assert.match(out, /Đã đạt giới hạn 200 lượt ôn\/ngày \(250 thẻ đến hạn chờ ôn từ ngày mai\)/, out.slice(0, 600));
});

test('W2-V2 Xong lượt ôn: dừng sớm thì mời ôn tiếp; ôn hết giới hạn thì "ngày mai" tính cả tồn đọng', () => {
  const TA = load();
  const { s, today } = backlog(TA);
  const ctx = { state: s, query: {}, rerender() {} };
  const page = TA.registry.pages().find((p) => p.id === 'review');
  TA.__review.start(ctx);
  let run = TA.__review.getRun();
  for (let i = 0; i < 30; i++) { run.flipped = true; TA.__review.grade(ctx, 3); }
  run.done = true; // bấm X (Kết thúc lượt ôn)
  let out = text(page.render(ctx));
  assert.match(out, /Còn 185 thẻ cần ôn hôm nay/, out.slice(0, 600));
  assert.match(out, /Ôn tiếp \(185 thẻ\)/);
  assert.ok(!/Ngày mai có khoảng 3 thẻ/.test(out));

  // Ôn hết phần còn lại trong giới hạn hôm nay
  TA.__review.setRun(null);
  TA.__review.start(ctx);
  run = TA.__review.getRun();
  while (!run.done) { run.flipped = true; TA.__review.grade(ctx, 3); }
  out = text(page.render(ctx));
  assert.match(out, /Ngày mai có khoảng 200 thẻ đến hạn \(còn 2\d\d thẻ tồn đọng, mỗi ngày ôn tối đa 200 lượt\)\./, out.slice(0, 600));
  assert.ok(!/Ôn tiếp/.test(out));
});

test('W2-V3 Gợi ý ROI "srs-due": số thẻ, số phút và liên kết khớp hàng đợi thật', () => {
  const TA = load();
  const { s, today } = backlog(TA);
  const roi = TA.stats.roiCoach(s, { today, limit: 10 }).find((x) => x.id === 'srs-due');
  assert.ok(roi);
  assert.ok(!/450/.test(roi.title), roi.title);
  assert.equal(roi.title, 'Ôn nhanh 15 thẻ từ vựng (200 thẻ đến hạn hôm nay)');
  assert.equal(roi.minutes, 5, 'nhịp nhanh 5 phút, như nút Nhịp nhanh của #/review');
  assert.equal(roi.href, '#/review?quick=1');
  // Ít thẻ: ~9 giây mỗi thẻ như màn Ôn tập
  const small = backlog(load(), { overdue: 20, fresh: 0 });
  const r2 = TA.stats.roiCoach(small.s, { today: small.today, limit: 10 }).find((x) => x.id === 'srs-due');
  assert.equal(r2.title, 'Ôn 20 thẻ từ vựng đến hạn');
  assert.equal(r2.minutes, 3);
  assert.equal(r2.href, '#/review');
});

test('W2-V7, W4-V6 Thời gian lượt ôn: cộng thời gian từng thẻ (tối đa 60 s, không âm), không tính nghỉ hay đồng hồ nhảy', () => {
  const TA = load();
  const { s, today } = backlog(TA, { overdue: 5, fresh: 0 });
  const ctx = { state: s, query: {}, rerender() {} };
  const page = TA.registry.pages().find((p) => p.id === 'review');
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  try {
    TA.__review.start(ctx);
    const run = TA.__review.getRun();
    const step = (ms) => { now += ms; run.flipped = true; TA.__review.grade(ctx, 3); };
    step(5000);
    step(20 * 60 * 1000);        // nghỉ 20 phút khi thẻ đang mở: chỉ tính 60 s
    step(-365 * 86400000);       // đồng hồ bị chỉnh lùi: 0 s
    step(365 * 86400000);        // đồng hồ đồng bộ lại: tối đa 60 s
    step(4000);
    assert.ok(run.done);
    assert.equal(Math.round(run.seconds), 5 + 60 + 0 + 60 + 4);
    const out = text(page.render(ctx));
    assert.match(out, /Thời gian 2 phút/, out.slice(0, 400));
    // Thời gian ghi vào ngày học cũng không âm
    for (const d of Object.values(s.daily)) assert.ok(d.sec >= 0);
    assert.ok(s.daily[today].sec <= 5 * 60);
  } finally {
    Date.now = realNow;
  }
});

test('W3-V3 Bấm đúp/bấm ba vào nút chấm hoặc nút lật: cú bấm thứ 2, 3 (e.detail > 1) không lật, không chấm thẻ kế tiếp', () => {
  const TA = load();
  const { s } = backlog(TA, { overdue: 4, fresh: 0 });
  const { ctx, handlers } = mountReview(TA, s);
  const flipBtn = handlers['click [data-action="flip"]'];
  const gradeBtn = handlers['click [data-grade]'];
  assert.ok(flipBtn && gradeBtn);
  TA.__review.start(ctx);
  const run = TA.__review.getRun();
  const b = { dataset: { grade: '3' } };
  flipBtn({ detail: 1 });
  assert.equal(run.flipped, true);
  // Bấm ba: cú 1 chấm thẻ A, cú 2 rơi vào "Hiện đáp án" của thẻ B, cú 3 rơi vào "Nhớ" của thẻ B
  gradeBtn({ detail: 1 }, b);
  flipBtn({ detail: 2 });
  gradeBtn({ detail: 3 }, b);
  assert.equal(run.idx, 1, 'chỉ chấm một thẻ');
  assert.equal(run.flipped, false, 'thẻ B chưa bị lật');
  assert.equal(s.reviewLog.length, 1);
  // Bàn phím (detail 0) và bấm đơn vẫn chạy
  flipBtn({ detail: 0 });
  assert.equal(run.flipped, true);
  gradeBtn({ detail: 0 }, b); // Enter dội ngay sau lật (dưới 350 ms) không chấm thay người học
  assert.equal(run.idx, 1);
  run.flippedAt -= 1000;
  gradeBtn({ detail: 0 }, b);
  assert.equal(run.idx, 2);
  assert.equal(s.reviewLog.length, 2);
});

test('W4-V7 Nhập hàng loạt từ: phút học từ từ mới tối đa 15 phút mỗi ngày (hôm nay và tổng kết tuần)', () => {
  const TA = load([]);
  const s = TA.store.defaults();
  const today = TA.util.todayISO();
  const rows = Array.from({ length: 10000 }, (_, i) => ({ word: `bulk${i}`, meaning: `nghĩa ${i}` }));
  TA.vocab.importRows(s, rows, { date: today });
  const tp = TA.stats.todayProgress(s, today);
  assert.equal(tp.words, 10000);
  assert.equal(tp.minutes, 15, `~${tp.minutes} phút`);
  const wd = TA.stats.weeklyDigest(s, { today });
  assert.equal(wd.newWords, 10000);
  assert.equal(wd.totalMinutes, 15);
  // Thêm vài từ bằng tay vẫn tính như trước (0,5 phút/từ)
  const s2 = TA.store.defaults();
  for (let i = 0; i < 6; i++) TA.vocab.add(s2, { word: `w${i}`, meaning: 'x', date: today });
  assert.equal(TA.stats.todayProgress(s2, today).minutes, 3);
});

test('W2-S3 Tổng kết tuần: mọi ngày có Nói & Viết trong 7 ngày đều tính, kể cả khi đã có hơn 5 lượt mới hơn', () => {
  const TA = load([]);
  const s = TA.store.defaults();
  const today = '2026-12-10';
  // 6 lượt hôm nay (lấp hết 5 recentItems) + 3 ngày trước đó + 1 ngày ngoài cửa sổ
  const days = [today, today, today, today, today, today, '2026-12-09', '2026-12-08', '2026-12-07', '2026-11-30'];
  const attempts = days.map((date, i) => ({ id: `w${i}`, kind: 'writing', date, created_at: `${date}T12:00:00`, status: 'draft' }));
  const swSummary = TA.sw.summarizeAttempts(attempts, { today });
  assert.equal(swSummary.recentItems.length, 5);
  assert.deepEqual([...swSummary.recentDays].sort(), ['2026-12-07', '2026-12-08', '2026-12-09', today]);
  assert.equal(TA.stats.weeklyDigest(s, { swSummary, today }).activeDays, 4);
  // Bản tóm tắt cũ không có recentDays: vẫn dùng recentItems
  const { recentDays, ...old } = swSummary;
  assert.ok(recentDays);
  assert.equal(TA.stats.weeklyDigest(s, { swSummary: old, today }).activeDays, 1);
});

test('W2-S7 Bản tóm tắt tuần: dòng Nói & Viết nêu số lượt một lần, chỉ thêm điểm gần nhất khi đã chấm', () => {
  const TA = load([]);
  const s = TA.store.defaults();
  const today = '2026-12-10';
  const base = { available: true, graded7d: 0, recentItems: [] };
  const d = TA.stats.weeklyDigest(s, { today, swSummary: { ...base, speaking: { recent7d: 1, latest: null }, writing: { recent7d: 8, latest: null } } });
  const line = TA.stats.formatWeeklyDigestText(d).split('\n').find((l) => l.includes('Nói & Viết'));
  assert.equal(line, '- **Nói & Viết (7 ngày):** 1 Speaking, 8 Writing (0 đã chấm)');
  const d2 = TA.stats.weeklyDigest(s, { today, swSummary: { ...base, graded7d: 1, speaking: { recent7d: 1, latest: null }, writing: { recent7d: 2, latest: { rangeText: '140–150' } } } });
  const line2 = TA.stats.formatWeeklyDigestText(d2).split('\n').find((l) => l.includes('Nói & Viết'));
  assert.equal(line2, '- **Nói & Viết (7 ngày):** 1 Speaking, 2 Writing (1 đã chấm) · Writing gần nhất 140–150');
});

test('W4-V4 Mở thẳng index.html với sổ trống: trang chủ nói rõ đây là bộ dữ liệu riêng; chế độ máy chủ thì không', () => {
  const TA = load([...FEATURES, 'js/features/dashboard.js']);
  const s = TA.store.defaults();
  const home = TA.registry.pages().find((p) => p.id === 'home');
  TA.storage.mode = 'local';
  const out = text(home.render({ state: s, query: {} }));
  assert.match(out, /Sổ này nằm riêng trong trình duyệt\. Khi mở thẳng tệp index\.html, Nhịp dùng một bộ dữ liệu khác với khi mở bằng biểu tượng Nhịp TOEIC\./);
  TA.storage.mode = 'server';
  assert.ok(!/Sổ này nằm riêng/.test(text(home.render({ state: s, query: {} }))));
});
