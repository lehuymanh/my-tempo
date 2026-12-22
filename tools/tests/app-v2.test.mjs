/**
 * Nhịp v2, phía ứng dụng: phát âm (TA.speech), FSRS-6 (js/domain/fsrs.js), thẻ thêm, ảnh, đồng bộ trường mới.
 * Nạp js/core + js/domain vào ngữ cảnh vm giả lập `window` như tools/test.mjs (không cần trình duyệt).
 * Phần FSRS chạy đủ 34 kiểm tra của docs/thu-nghiem/2026-09-25/fsrs/harness.mjs trên bản đã chuyển vào dự án:
 * 28 bộ số kiểm thử chính thức (ts-fsrs, py-fsrs, fsrs-rs), 5 kiểm tra tính chất, 1 kiểm tra tích hợp với srs.js thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Cùng thứ tự với index.html; thêm js/core/speech.js (sau ui.js) và js/domain/fsrs.js (sau srs.js)
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js',
  'js/core/speech.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js',
];

const RUN = new WeakMap(); // TA → hàm chạy thêm mã trong cùng ngữ cảnh vm

/** Chép từ tools/test.mjs: nạp các tệp vào một ngữ cảnh vm với `window` giả. */
function loadApp({ files = FILES, window: win = {}, globals = {} } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null, ...win };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, ...globals,
  });
  const run = (src, filename) => vm.runInContext(src, ctx, { filename });
  for (const f of files) run(read(f), f);
  RUN.set(window.TA, run);
  return window.TA;
}

const TA = loadApp();
const clone = (o) => JSON.parse(JSON.stringify(o));
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ======================================================================
// FSRS-6: 34 kiểm tra của bản thử, chạy trên js/domain/fsrs.js
// ======================================================================

// Nạp fsrs.js với TA giả như harness (chỉ util và srs.register)
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const stubUtil = {
  toISO,
  addDays: (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); },
  diffDays: (a, b) => { const x = parseISO(a), y = parseISO(b); return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) - Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / 86400000); },
};
const registered = {};
const stub = { util: stubUtil, srs: { register: (id, impl) => { registered[id] = impl; } } };
vm.runInContext(read('js/domain/fsrs.js'), vm.createContext({ window: { TA: stub }, Math, Number, Array, Object, String, Error, Date, Set, Infinity }), { filename: 'js/domain/fsrs.js' });
const F = stub.fsrs;

/** So sánh như harness: số trong sai số tol, còn lại bằng nhau. */
function expectClose(actual, expected, tol = 0) {
  const A = [].concat(actual), E = [].concat(expected);
  assert.equal(A.length, E.length, `độ dài ${JSON.stringify(A)} ≠ ${JSON.stringify(E)}`);
  A.forEach((a, i) => {
    if (typeof E[i] === 'number') assert.ok(near(a, E[i], tol), `phần tử ${i}: ${a} ≠ ${E[i]} (±${tol})`);
    else assert.equal(a, E[i]);
  });
}
const r8 = (x) => Math.round(x * 1e8) / 1e8; // ts-fsrs làm tròn 8 chữ số thập phân

// Máy trạng thái bước học (logic Scheduler.review_card của py-fsrs, chỉ dùng trong kiểm thử)
function makeScheduler({ w = F.W, retention = 0.9, learning = [1, 10], relearning = [10], maxIvl = 36500 } = {}) {
  const MIN = 60000, DAY = 86400000;
  return function review(c, g, now) {
    const card = { ...c };
    const days = card.last == null ? null : Math.floor((now - card.last) / DAY);
    const upd = () => {
      if (card.s == null) { card.s = F.initS(g, w); card.d = F.initD(g, w); return; }
      if (days < 1) card.s = F.shortS(card.s, g, w);
      else {
        const r = F.retrievability(days, card.s, w);
        card.s = g === 1 ? F.forgetS(card.d, card.s, r, w) : F.recallS(card.d, card.s, r, g, w);
      }
      card.d = F.nextD(card.d, g, w);
    };
    let next;
    const toReview = () => { card.state = 'Review'; card.step = null; next = F.nextInterval(card.s, retention, w, maxIvl) * DAY; };
    upd();
    if (card.state === 'Review') {
      if (g === 1 && relearning.length) { card.state = 'Relearning'; card.step = 0; next = relearning[0] * MIN; }
      else next = F.nextInterval(card.s, retention, w, maxIvl) * DAY;
    } else {
      const steps = card.state === 'Relearning' ? relearning : learning;
      if (!steps.length || (card.step >= steps.length && g > 1)) toReview();
      else if (g === 1) { card.step = 0; next = steps[0] * MIN; }
      else if (g === 2) next = (card.step === 0 ? (steps.length === 1 ? steps[0] * 1.5 : (steps[0] + steps[1]) / 2) : steps[card.step]) * MIN;
      else if (g === 3) { if (card.step + 1 === steps.length) toReview(); else { card.step += 1; next = steps[card.step] * MIN; } }
      else toReview();
    }
    card.due = now + next;
    card.last = now;
    return card;
  };
}
const newCard = () => ({ state: 'Learning', step: 0, s: null, d: null, last: null, due: null });
function ivlHistory(opts, ratings, start = Date.UTC(2022, 10, 29, 12, 30)) {
  const review = makeScheduler(opts);
  let card = newCard(), now = start;
  const out = [];
  for (const g of ratings) {
    card = review(card, g, now);
    out.push(Math.floor((card.due - card.last) / 86400000));
    now = card.due;
  }
  return out;
}
const G6A2G5 = [3, 3, 3, 3, 3, 3, 1, 1, 3, 3, 3, 3, 3];
function chain(w, ratings, deltas) {
  let st = null;
  ratings.forEach((g, i) => { st = F.nextState(st, deltas[i], g, w); });
  return st;
}

// ---------- 1. Hàm thành phần (ts-fsrs algorithm.test.ts, FSRS-6 mặc định) ----------
test('FSRS [ts-first-S] S0 cho Quên/Khó/Được/Dễ', () => expectClose([1, 2, 3, 4].map((g) => F.initS(g)), [0.212, 1.2931, 2.3065, 8.2956], 1e-12));
test('FSRS [ts-first-D] D0 cho Quên/Khó/Được/Dễ', () => expectClose([1, 2, 3, 4].map((g) => r8(F.initD(g))), [6.4133, 5.11217071, 2.11810397, 1], 1e-8));
test('FSRS [ts-first-easy-ivl] thẻ mới chấm Dễ → 8 ngày', () => expectClose(F.nextInterval(F.initS(4)), 8));
test('FSRS [ts-R-curve] R(t, S=1), t = 0..3', () => expectClose([0, 1, 2, 3].map((t) => r8(F.retrievability(t, 1))), [1.0, 0.9, 0.84588465, 0.8093881], 1e-8));
test('FSRS [ts-nextD] D sau khi chấm 1..4 từ D = 5', () => expectClose([1, 2, 3, 4].map((g) => r8(F.nextD(5, g))), [8.34176237, 6.66599536, 4.99022837, 3.31446137], 1e-7));
const sv = [1, 2, 3, 4].map((g, i) => ({ g, d: [1, 2, 3, 4][i], r: [0.9, 0.8, 0.7, 0.6][i] }));
test('FSRS [ts-recallS] S nhớ được, S = 5, D = 1..4, R = 0,9..0,6', () => expectClose(sv.map((x) => r8(F.recallS(x.d, 5, x.r, x.g))), [25.60252118, 28.22657096, 58.65599107, 127.2266925], 1e-6));
test('FSRS [ts-forgetS] S sau khi quên (công thức dài hạn)', () => expectClose(sv.map((x) => r8(F.forgetLong(x.d, 5, x.r))), [1.05253961, 1.18943295, 1.36808387, 1.58498896], 1e-7));
test('FSRS [ts-shortS] S ôn trong ngày, S = 5, chấm 1..4', () => expectClose([1, 2, 3, 4].map((g) => r8(F.shortS(5, g))), [1.596818, 5, 5, 8.12960956], 1e-7));
// fsrs-rs dùng f32 nên r = 0,1 cho 3.116.766; ts-fsrs (f64) ghi rõ +3 ngày: 3.116.769
test('FSRS [ivl-by-retention] khoảng ôn với S = 1, r = 0,1..1,0', () => expectClose([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => Math.max(1, Math.round(F.intervalRaw(1, i / 10)))), [3116769, 34793, 2508, 387, 90, 27, 9, 3, 1, 1]));
test('FSRS [ts-max-ivl] S = 737,47, giới hạn 365 ngày', () => expectClose(F.nextInterval(737.47, 0.9, F.W, 365), 365));

// ---------- 2. Trạng thái nhớ qua chuỗi lượt ôn ----------
const R6 = [1, 3, 3, 3, 3, 3], T6 = [0, 0, 1, 3, 8, 21];
test('FSRS [memory-state] Quên,Được×5 cách [0,0,1,3,8,21] ngày → (S, D)', () => {
  const m = chain(F.W, R6, T6);
  expectClose([m.stability, m.difficulty], [53.62691, 6.3574867], 1e-4);
});
test('FSRS [memory-state-no-short] như trên, tắt công thức trong ngày (w17 = w18 = w19 = 0)', () => {
  const wLong = [...F.W]; wLong[17] = 0; wLong[18] = 0; wLong[19] = 0;
  const ml = chain(wLong, R6, T6);
  expectClose([ml.stability, ml.difficulty], [53.335106, 6.3574867], 1e-4);
});
const W5rs = F.params([0.6845422, 1.6790825, 4.7349424, 10.042885, 7.4410233, 0.64219797, 1.071918, 0.0025195254, 1.432437, 0.1544, 0.8692766, 2.0696752, 0.0953, 0.2975, 2.4691248, 0.19542035, 3.201072, 0.18046261, 0.121442534]);
test('FSRS [rs-memo-fsrs5] tham số FSRS-5 tuỳ chỉnh (19 số tự đệm thành 21) → (S, D)', () => {
  const m5 = chain(W5rs, [1, 3, 3, 3, 3], [0, 1, 3, 8, 21]);
  expectClose([m5.stability, m5.difficulty], [31.722992, 7.382128], 1e-4);
});
test('FSRS [rs-next-good] từ (20,925528; 7,005062) chấm Được sau 21 ngày', () => {
  const g5 = F.nextState({ stability: 20.925528, difficulty: 7.005062 }, 21, 3, W5rs);
  expectClose([g5.stability, g5.difficulty], [40.87456, 6.9913807], 1e-4);
});
test('FSRS [rs-R-decay0.2] R(t, S=1) với w20 = 0,2', () => expectClose([0, 1, 2, 3].map((t) => F.retrievability(t, 1, [...F.W.slice(0, 20), 0.2])), [1.0, 0.9, 0.84028935, 0.7985001], 1e-6));
test('FSRS [ts-R-at-due] thẻ mới chấm Dễ, R lúc đến hạn (8 ngày)', () => expectClose(F.retrievability(8, F.initS(4)), 0.9024733, 1e-6));

// ---------- 3. Chuỗi khoảng ôn có bước học 1 phút, 10 phút; học lại 10 phút; không xáo ----------
test('FSRS [ivl-history-fsrs6] Được×6, Quên×2, Được×5', () => expectClose(ivlHistory({}, G6A2G5), [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]));
const W5 = F.params([0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]);
const W5ts = [...W5]; W5ts[19] = 0.01; // ts-fsrs kẹp w19 >= 0,01 khi bật short-term (CLAMP_PARAMETERS)
test('FSRS [ivl-history-fsrs5] tham số mặc định FSRS-5 (w19 = 0,01 như ts-fsrs)', () => expectClose(ivlHistory({ w: W5ts }, G6A2G5), [0, 4, 14, 44, 125, 328, 0, 0, 6, 14, 31, 65, 130]));
test('FSRS [ts-memory-fsrs5] FSRS-5, Quên,Được×5 → (S, D)', () => {
  const m5ts = chain(W5ts, R6, T6);
  expectClose([m5ts.stability, m5ts.difficulty], [48.27115294, 7.10441712], 1e-4);
});
test('FSRS [ts-memory-fsrs5-long] FSRS-5, tắt công thức trong ngày', () => {
  const W5l = [...W5]; W5l[17] = 0; W5l[18] = 0; W5l[19] = 0;
  const m5l = chain(W5l, R6, T6);
  expectClose([m5l.stability, m5l.difficulty], [48.065163, 7.10441712], 1e-4);
});
test('FSRS [py-easy-x10] 10 lần Dễ cùng lúc → D = 1', () => {
  const review = makeScheduler();
  let c = newCard();
  for (let i = 0; i < 10; i++) c = review(c, 4, Date.UTC(2022, 10, 29, 12, 30) + i);
  expectClose(c.d, 1.0);
});
test('FSRS [py-same-day-hard] Được rồi Khó sau 1 phút: S không giảm', () => {
  const noSteps = makeScheduler({ learning: [] });
  const t0 = Date.UTC(2026, 0, 1);
  const a = noSteps(newCard(), 3, t0), b = noSteps(a, 2, t0 + 60000);
  expectClose(b.s, a.s);
});
test('FSRS [py-S-lower-bound] 1000 lần Quên, mỗi lần trễ 1 ngày: S ≥ 0,001', () => {
  const review = makeScheduler();
  const t0 = Date.UTC(2026, 0, 1);
  let lb = newCard(), minS = Infinity;
  for (let i = 0; i < 1000; i++) { lb = review(lb, 1, (lb.due || t0) + 86400000); minS = Math.min(minS, lb.s); }
  expectClose(minS >= F.S_MIN, true);
});
test('FSRS [prop-forget-cap] S sau khi quên ≤ S/e^(w17·w18); ví dụ S = 0,05, R = 0,2 bị chặn', () => {
  let ok = true;
  for (const s of [0.01, 0.05, 0.2, 1, 5, 50, 500]) for (const d of [1, 5, 10]) for (const r of [0.05, 0.5, 0.9, 0.99]) {
    if (F.forgetS(d, s, r) > s / Math.exp(F.W[17] * F.W[18]) + 1e-12) ok = false;
  }
  const capped = F.forgetS(5, 0.05, 0.2) === 0.05 / Math.exp(F.W[17] * F.W[18]);
  expectClose([ok, capped], [true, true]);
});

// ---------- 4. Chuyển từ SM-2 (fsrs-rs memory_from_sm2, tham số mặc định) ----------
const sm = (e, i, r) => { const x = F.fromSm2(e, i, r); return [x.stability, x.difficulty]; };
test('FSRS [sm2-2.5-10-0.9] ease 2,5, khoảng 10, r 0,9', () => expectClose(sm(2.5, 10, 0.9), [10.0, 6.9140563], 1e-4));
test('FSRS [sm2-2.5-10-0.8] ease 2,5, khoảng 10, r 0,8', () => expectClose(sm(2.5, 10, 0.8), [3.01572, 9.393428], 1e-4));
test('FSRS [sm2-2.5-10-0.95] ease 2,5, khoảng 10, r 0,95', () => expectClose(sm(2.5, 10, 0.95), [24.841097, 1.2974405], 1e-4));
test('FSRS [sm2-1.3-20-0.9] ease 1,3, khoảng 20, r 0,9', () => expectClose(sm(1.3, 20, 0.9), [20.0, 10.0], 1e-4));
test('FSRS [sm2-factor] ease 2,0, khoảng 15: Được đúng hạn nhân S với ≈ 2,0', () => {
  const st = F.fromSm2(2.0, 15, 0.9);
  expectClose(F.nextState(st, 15, 3).stability / 15, 2.0, 0.01);
});

// ---------- 5. Kiểm tra tính chất ----------
test('FSRS [prop-fuzz] khoảng xáo chứa khoảng gốc, ≥ 2; < 3 ngày không xáo', () => {
  let okRange = true, okIn = true;
  for (let ivl = 1; ivl <= 400; ivl++) {
    const { min, max } = F.fuzzRange(ivl, 0);
    if (ivl >= 3 && (min < 2 || min > ivl || max < ivl)) okRange = false;
    for (let k = 0; k < 20; k++) {
      const v = F.fuzz(ivl, 0, 36500, F.seeded(`c${k}|${ivl}`));
      if (ivl < 3 ? v !== ivl : v < min || v > max) okIn = false;
    }
  }
  expectClose([okRange, okIn], [true, true]);
});
test('FSRS [prop-order] thẻ SM-2 cũ: Quên ≤ Khó ≤ Được ≤ Dễ', () => {
  const pv = [1, 2, 3, 4].map((g) => registered.fsrs.schedule({ due: '2026-09-20', interval: 12, ease: 2.3, reps: 3, lapses: 0, last: '2026-09-13', seen: 5 }, g, '2026-09-25').interval);
  assert.ok(pv.every((x, i) => i === 0 || x >= pv[i - 1]), JSON.stringify(pv));
});
test('FSRS [prop-lapses] Quên rồi Quên lại cùng ngày: lapses = 1; S giảm theo công thức trong ngày', () => {
  const lap1 = registered.fsrs.schedule({ due: '2026-09-25', interval: 12, ease: 2.3, reps: 3, lapses: 0, last: '2026-09-13', seen: 5 }, 1, '2026-09-25');
  const lap2 = registered.fsrs.schedule(lap1, 1, '2026-09-25');
  expectClose([lap1.lapses, lap2.lapses, lap2.stability < lap1.stability], [1, 1, true]);
});
test('FSRS [prop-deterministic] xáo tất định: xem trước = lúc chấm', () => {
  const a = registered.fsrs.schedule({ due: '2026-09-25', interval: 0, reps: 0, lapses: 0, last: null, seen: 1 }, 3, '2026-09-25', { fuzz: true, seed: 'w_1' });
  const b = registered.fsrs.schedule({ due: '2026-09-25', interval: 0, reps: 0, lapses: 0, last: null, seen: 1 }, 3, '2026-09-25', { fuzz: true, seed: 'w_1' });
  assert.equal(a.due, b.due);
});

// ---------- 6. Tích hợp với mã thật của dự án ----------
test('FSRS [integration] nạp js/core/utils.js + js/domain/srs.js + js/domain/fsrs.js thật: đăng ký, preview, answer, migrate', () => {
  const win = {};
  const c2 = vm.createContext({ window: win, console, Intl, Date, Math, JSON, Number, Array, Object, String, Error, Set, Map, Infinity, setTimeout, clearTimeout });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/srs.js', 'js/domain/fsrs.js']) vm.runInContext(read(f), c2, { filename: f });
  const T = win.TA;
  const today = '2026-09-25';
  const state = {
    settings: { srsAlgorithm: 'fsrs', dailyNewLimit: 15, dailyReviewLimit: 200 },
    vocab: [
      { id: 'w_new', word: 'invoice', meaning: 'hoá đơn', date: today, srs: T.srs.newSrs(today) },
      { id: 'w_old', word: 'itinerary', meaning: 'lịch trình', date: '2026-09-01', srs: { due: today, interval: 6, ease: 2.5, reps: 2, lapses: 0, last: '2026-09-19', seen: 3, introduced: '2026-09-01' } },
    ],
    reviewLog: [], daily: {},
  };
  const out = {};
  out.registered = Object.keys(T.srs.algorithms);
  out.previewNew = T.srs.preview(state.vocab[0], state, today);
  T.srs.answer(state, 'w_new', 3, { today });
  T.srs.answer(state, 'w_old', 3, { today });
  out.afterNew = state.vocab[0].srs;
  out.afterOld = state.vocab[1].srs;
  out.status = state.vocab.map((c) => T.srs.status(c).id);
  out.log = state.reviewLog.length;
  out.migrateOld = T.fsrs.migrate({ id: 'x', srs: { last: '2026-09-19', interval: 6, ease: 2.5 } }, []);
  // Nhật ký đủ từ lượt đầu (p = 0): Quên + ôn lại trong lượt (r = 1) ngày 1, Được ngày 2, 4, 9; "Luyện thêm" ngày 6 bị bỏ
  const at = (iso, h) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d, h).getTime(); };
  const log = [
    { t: at('2026-09-01', 20), c: 'y', g: 1, i: 1, p: 0, r: 0 }, { t: at('2026-09-01', 21), c: 'y', g: 3, i: 1, p: 1, r: 1 },
    { t: at('2026-09-02', 20), c: 'y', g: 3, i: 6, p: 1, r: 0 }, { t: at('2026-09-04', 20), c: 'y', g: 3, i: 6, p: 6, r: 0 },
    { t: at('2026-09-06', 20), c: 'y', g: 1, i: 6, p: 6, r: 1 }, { t: at('2026-09-09', 20), c: 'y', g: 3, i: 15, p: 6, r: 0 },
    { t: at('2026-09-02', 20), c: 'z', g: 3, i: 1, p: 0, r: 0 },
  ];
  const mig = T.fsrs.migrate({ id: 'y', srs: { last: '2026-09-09', interval: 15, ease: 2.5 } }, log);
  const direct = chain(T.fsrs.W, [1, 3, 3, 3, 3], [0, 0, 1, 2, 5]);
  assert.ok(out.registered.includes('fsrs'));
  assert.deepEqual([out.previewNew[1], out.previewNew[3], out.previewNew[4]], [1, 2, 8], 'thẻ mới Quên/Được/Dễ = 1/2/8 ngày');
  assert.equal(out.afterNew.interval, 2);
  assert.equal(out.afterNew.due, '2026-09-27');
  assert.ok(Number.isFinite(out.afterNew.stability));
  assert.ok(out.afterOld.interval > 6);
  assert.equal(out.status.join(), 'learning,learning');
  assert.equal(out.log, 2);
  assert.equal(out.migrateOld.from, 'sm2');
  assert.equal(mig.from, 'log');
  assert.ok(near(mig.stability, direct.stability, 1e-9) && near(mig.difficulty, direct.difficulty, 1e-9));
});

// ======================================================================
// Phát âm (js/core/speech.js)
// ======================================================================
const S = TA.speech;
const voice = (name, lang, localService = true, voiceURI = name) => ({ name, lang, localService, voiceURI });
const DAVID = voice('Microsoft David - English (United States)', 'en-US');
const ZIRA = voice('Microsoft Zira - English (United States)', 'en-US');
const HAZEL = voice('Microsoft Hazel - English (United Kingdom)', 'en-GB');
const G_US = voice('Google US English', 'en-US', false);
const G_UK = voice('Google UK English Female', 'en-GB', false);
const ARIA = voice('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false);
const NATASHA = voice('Microsoft Natasha Online (Natural) - English (Australia)', 'en-AU', false);
const VI = voice('Microsoft An - Vietnamese (Vietnam)', 'vi-VN');

test('Phát âm: bảng quy đổi tốc độ cho giọng Windows (nấc SAPI) và giọng khác (kẹp 0,5–2)', () => {
  const r2 = (x) => Math.round(x * 100) / 100;
  // Giọng Windows trên máy: 0,6 → 0,28 (nấc −5), 0,8 → 0,56 (−2), 1 → 1 (0), 1,2 → 1,78 (+2)
  assert.deepEqual([0.6, 0.8, 1, 1.2].map((sp) => r2(S.rateFor(DAVID, sp))), [0.28, 0.56, 1, 1.78]);
  // Chromium đọc int(10·log10 rate) (làm tròn về 0): rate gửi đi rơi đúng vào nấc mong muốn
  const step = (rate) => Math.trunc(10 * Math.log10(rate));
  assert.deepEqual([0.6, 0.8, 1, 1.2].map((sp) => step(S.rateFor(DAVID, sp))), [-5, -2, 0, 2]);
  // rate 0,92 cũ và mọi giá trị 0,8–1,25 đều là nấc 0: đọc như 1,0×
  assert.equal(step(0.92) + 0, 0);
  assert.equal(step(0.8 + 1e-9) + 0, 0);
  assert.equal(step(1.25 - 1e-9) + 0, 0);
  // Giọng Google / Edge trực tuyến / không có giọng: đổi liên tục, kẹp [0,5; 2]
  for (const v of [G_US, ARIA, null]) {
    assert.deepEqual([0.3, 0.6, 0.8, 1, 1.2, 3].map((sp) => S.rateFor(v, sp)), [0.5, 0.6, 0.8, 1, 1.2, 2]);
  }
  assert.equal(S.isSapi(DAVID), true);
  assert.equal(S.isSapi(ARIA), false, 'giọng Edge "Online (Natural)" là giọng mạng');
  assert.equal(S.rateFor(DAVID, undefined), 1);
});

test('Phát âm: chọn giọng theo chất lượng (Natural > Google > SAPI5) và localService; trực tuyến chỉ khi bật', () => {
  const list = [G_US, VI, ARIA, ZIRA, DAVID, G_UK, NATASHA];
  // Tắt trực tuyến: chỉ chọn giọng trên máy (ZIRA/DAVID)
  assert.equal(S.pickVoice(list, 'us').voice, ZIRA);
  // Bật trực tuyến + từ đơn: giọng Edge Natural (ARIA) thắng SAPI5 cũ (ZIRA)
  assert.equal(S.pickVoice(list, 'us', { allowOnline: true, word: true }).voice, ARIA);
  // Chưa cài giọng Anh trên máy: tắt trực tuyến → giọng Mỹ thay (fallback); bật + từ đơn → Google UK
  const uk = S.pickVoice(list, 'uk');
  assert.deepEqual([uk.voice, uk.accent, uk.fallback], [ZIRA, 'us', true]);
  const ukOnline = S.pickVoice(list, 'uk', { allowOnline: true, word: true });
  assert.deepEqual([ukOnline.voice, ukOnline.accent, ukOnline.fallback], [G_UK, 'uk', false]);
  // Câu (word: false) không dùng giọng trực tuyến khi allowOnlineSentences = false
  assert.equal(S.pickVoice(list, 'uk', { allowOnline: true, word: false }).voice, ZIRA);
  assert.equal(S.pickVoice(list, 'au', { allowOnline: true, word: false }).voice.localService, true);
  // Bật allowOnlineSentences: câu ví dụ dùng được Edge Natural / Google
  assert.equal(S.pickVoice(list, 'uk', { allowOnline: true, allowOnlineSentences: true, word: false }).voice, G_UK);
  // Giọng người học chọn cho vùng: dùng nếu còn trên máy; giọng trực tuyến đã chọn mà đang tắt thì bỏ qua
  assert.equal(S.pickVoice(list, 'us', { uri: DAVID.voiceURI }).voice, DAVID);
  assert.equal(S.pickVoice(list, 'us', { uri: ARIA.voiceURI }).voice, ZIRA);
  assert.equal(S.pickVoice(list, 'us', { uri: ARIA.voiceURI, allowOnline: true, word: true }).voice, ARIA);
  assert.equal(S.pickVoice(list, 'us', { uri: 'giong-da-go', allowOnline: true, word: true }).voice, ARIA);
  assert.equal(S.pickVoice(list, 'us', { uri: 'giong-da-go', allowOnline: false }).voice, ZIRA);
  // Có giọng Anh trên máy thì dùng ngay; lang viết "en_GB" vẫn nhận
  assert.equal(S.pickVoice([...list, HAZEL], 'uk').voice, HAZEL);
  assert.equal(S.pickVoice([voice('X', 'en_GB')], 'uk').accent, 'uk');
  // Không có giọng tiếng Anh nào
  assert.deepEqual(clone(S.pickVoice([VI], 'us')), { voice: null, accent: 'us', fallback: false });
  assert.equal(S.pickVoice([], 'xx').accent, 'us');
  // Nhãn trong Cài đặt
  const av = S.availability(list, { allowOnline: false });
  assert.deepEqual([av.us.label, av.uk.label, av.au.label, av.ca.label], ['Có sẵn', 'Chưa cài', 'Chưa cài', 'Chưa cài']);
  assert.equal(S.availability(list, { allowOnline: true }).uk.label, 'Chỉ trực tuyến');
  assert.deepEqual(clone(S.voicesFor(list, 'us').map((v) => v.name)), [ZIRA.name, DAVID.name]);
  assert.equal(S.voicesFor(list, 'us', { allowOnline: true }).length, 4);
  // Từ đơn và cụm, câu
  assert.deepEqual(['itinerary', "o'clock", 'follow-up', 'lean against', 'Please sign here.', ''].map(S.isSingleWord), [true, true, true, false, false, false]);
});

test('Phát âm: chọn tệp ghi âm theo vùng, vùng khác kèm nhãn; tắt "ưu tiên bản ghi" hoặc đường dẫn sai thì không phát tệp', () => {
  const item = { word: 'itinerary', audio: { us: 'tai-lieu/tu-vung/itinerary.us.commons.m4a', uk: 'tai-lieu/tu-vung/itinerary.uk.commons.mp3' } };
  assert.deepEqual(clone(S.audioChoice(item, 'uk')), { path: 'tai-lieu/tu-vung/itinerary.uk.commons.mp3', accent: 'uk', fallback: false }, 'mặc định: ưu tiên bản ghi người thật');
  assert.deepEqual(clone(S.audioChoice(item, 'uk', { preferRecordings: true })), { path: 'tai-lieu/tu-vung/itinerary.uk.commons.mp3', accent: 'uk', fallback: false });
  assert.deepEqual(clone(S.audioChoice(item, 'au', { preferRecordings: true })), { path: 'tai-lieu/tu-vung/itinerary.us.commons.m4a', accent: 'us', fallback: true });
  assert.equal(S.audioChoice(item, 'us', { preferRecordings: false }), null);
  assert.equal(S.audioChoice({ word: 'x' }, 'us', { preferRecordings: true }), null);
  // Chỉ tệp âm thanh trong tai-lieu/, không "..", không đường dẫn tuyệt đối hay URL; khoá lạ bị bỏ
  const bad = { audio: { us: '../bi-mat.mp3', uk: 'C:/x.mp3', au: 'https://example.com/a.mp3', ca: 'tai-lieu/a.txt', vn: 'tai-lieu/a.mp3' } };
  assert.equal(S.audioChoice(bad, 'us', { preferRecordings: true }), null);
  assert.deepEqual(clone(S.recordings({ audio: { ca: 'tai-lieu/tu-vung/a.ca.ogg' } })), { ca: 'tai-lieu/tu-vung/a.ca.ogg' });
  // Xoay vòng: lần lượt qua các vùng nghe được (có tệp hoặc có giọng)
  S.resetTurn();
  const avail = S.accentsAvailable(item, [DAVID, NATASHA], { preferRecordings: true, allowOnline: false }, true);
  assert.deepEqual(clone(avail), ['us', 'uk']);
  assert.deepEqual(clone(S.accentsAvailable(item, [DAVID, NATASHA], { allowOnline: true, preferRecordings: false }, true)), ['us', 'au']);
  assert.deepEqual(clone(S.accentsAvailable(item, [DAVID, NATASHA], { allowOnline: true, preferRecordings: true }, true)), ['us', 'uk', 'au']);
  assert.deepEqual([1, 2, 3, 4, 5].map(() => S.nextAccent(avail)), ['us', 'uk', 'us', 'uk', 'us']);
  assert.equal(S.nextAccent([]), 'us');
});

/** Ngữ cảnh có speechSynthesis và Audio giả để thử TA.speech.say (tệp phát được hoặc lỗi). */
function speechEnv({ voices = [DAVID, ZIRA], audioFails = false, speech = {} } = {}) {
  const spoken = [], played = [];
  class FakeAudio {
    constructor(src) { this.src = src; this.handlers = {}; played.push(this); }
    addEventListener(ev, fn) { this.handlers[ev] = fn; }
    play() { return audioFails ? Promise.reject(new Error('NotSupportedError')) : Promise.resolve(); }
    pause() { this.paused = true; }
  }
  class Utterance { constructor(text) { this.text = text; } }
  const synth = {
    getVoices: () => voices, addEventListener() {}, cancel() {}, paused: false,
    speak(u) { spoken.push(u); setTimeout(() => u.onstart && u.onstart(), 0); },
  };
  const T = loadApp({ window: { speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, Audio: FakeAudio } });
  const st = T.store.defaults();
  Object.assign(st.settings.speech, speech);
  T.store.get = () => st;
  return { T, spoken, played };
}

test('Phát âm: say() phát tệp đúng vùng với playbackRate = max(0,6; tốc độ), giữ cao độ; lỗi thì đọc bằng giọng máy', async () => {
  const item = { id: 'w1', word: 'itinerary', audio: { uk: 'tai-lieu/tu-vung/itinerary.uk.mp3' } };
  let e = speechEnv({ speech: { accent: 'uk', speed: 0.8, preferRecordings: true } });
  let r = await e.T.speech.say(item);
  assert.deepEqual([r.ok, r.source, r.accent, r.note], [true, 'file', 'uk', '']);
  assert.equal(e.played[0].src, 'tai-lieu/tu-vung/itinerary.uk.mp3');
  assert.equal(e.played[0].playbackRate, 0.8);
  assert.equal(e.played[0].preservesPitch, true);
  assert.equal(e.spoken.length, 0);
  // "Nghe chậm" 0,6×; tệp không chậm hơn 0,6
  await e.T.speech.say(item, { speed: 0.6 });
  assert.equal(e.played[1].playbackRate, 0.6);
  await e.T.speech.say(item, { speed: 0.3 });
  assert.equal(e.played[2].playbackRate, 0.6);
  // Vùng khác: phát tệp giọng Anh và báo nhãn
  e = speechEnv({ speech: { accent: 'au', preferRecordings: true } });
  r = await e.T.speech.say(item);
  assert.deepEqual([r.source, r.accent, r.requested, r.note], ['file', 'uk', 'au', 'giọng Anh thay cho giọng Úc']);
  // Tệp lỗi: đọc bằng giọng Windows, rate theo nấc, luôn đặt lang và voice
  e = speechEnv({ audioFails: true, speech: { accent: 'us', speed: 0.6, preferRecordings: true } });
  r = await e.T.speech.say(item);
  assert.equal(r.source, 'tts');
  assert.match(r.note, /không mở được tệp/);
  const u = e.spoken[0];
  assert.deepEqual([u.text, u.lang, u.voice.name, Math.round(u.rate * 100) / 100], ['itinerary', 'en-US', DAVID.name, 0.28]);
  // Mặc định (preferRecordings: true): phát bản ghi người thật ngay khi thẻ có tệp
  e = speechEnv();
  r = await e.T.speech.say(item);
  assert.deepEqual([r.source, e.played.length], ['file', 1]);
  e = speechEnv({ speech: { preferRecordings: false } });
  r = await e.T.speech.say(item);
  assert.deepEqual([r.source, e.played.length], ['tts', 0]);
});

test('Phát âm: câu ví dụ không gửi tới giọng trực tuyến khi chưa bật allowOnlineSentences; từ đơn ưu tiên giọng tự nhiên', async () => {
  const voices = [G_UK, DAVID];
  let e = speechEnv({ voices, speech: { accent: 'uk', allowOnline: true } });
  await e.T.speech.say('The shipment was delayed due to bad weather.', { kind: 'sentence' });
  assert.equal(e.spoken[0].voice, DAVID);
  assert.equal(e.spoken[0].lang, 'en-US');
  await e.T.speech.say({ word: 'schedule' });
  assert.equal(e.spoken[1].voice, G_UK, 'bật trực tuyến: từ đơn đọc giọng Anh của Google');
  e = speechEnv({ voices, speech: { accent: 'uk', allowOnline: true, allowOnlineSentences: true } });
  await e.T.speech.say('The shipment was delayed due to bad weather.', { kind: 'sentence' });
  assert.equal(e.spoken[0].voice, G_UK, 'bật allowOnlineSentences: câu ví dụ đọc giọng Google UK');
  e = speechEnv({ voices, speech: { accent: 'uk', allowOnline: false } });
  const r = await e.T.speech.say({ word: 'schedule' });
  assert.equal(e.spoken[0].voice, DAVID);
  assert.equal(r.note, 'giọng Mỹ thay cho giọng Anh');
  // Không có giọng nào: vẫn đặt lang theo vùng
  e = speechEnv({ voices: [], speech: { accent: 'ca' } });
  await e.T.speech.say({ word: 'schedule' });
  assert.deepEqual([e.spoken[0].lang, e.spoken[0].voice, e.spoken[0].rate], ['en-CA', undefined, 1]);
});

// ======================================================================
// Cài đặt, nâng dữ liệu lên bản 3 (FSRS)
// ======================================================================
test('Cài đặt mặc định: FSRS, mục tiêu nhớ 0,9, 2 nút, không thẻ thêm, phát âm giọng Mỹ 1× (ưu tiên bản ghi & neural); giá trị hỏng được sửa', () => {
  const st = TA.store.defaultSettings();
  assert.equal(st.srsAlgorithm, 'fsrs');
  assert.deepEqual(clone(st.fsrs), { retention: 0.9, weights: null });
  assert.equal(st.gradeButtons, 2);
  assert.equal(st.extraCard, 'none');
  assert.deepEqual(clone(st.speech), {
    accent: 'us', speed: 1, slowSpeed: 0.9, allowOnline: false, allowOnlineSentences: false,
    preferRecordings: true, neural: true, neuralVoices: { us: 'af_heart', uk: 'bf_emma' },
    autoIpa: false, voices: { us: null, uk: null, au: null, ca: null },
  });
  assert.ok(!('reviewDirection' in st));
  const m = TA.store.migrate({ version: 3, settings: { fsrs: { retention: 0.5 }, gradeButtons: '4', extraCard: 'xyz', srsAlgorithm: 'abc', speech: { accent: 'vn', speed: 3, allowOnline: 'yes', autoIpa: 'yes', neuralVoices: { us: 'hacked', uk: 'bm_george' }, voices: { uk: 'Hazel', au: 5 } } } });
  assert.equal(m.settings.fsrs.retention, 0.85);
  assert.equal(m.settings.gradeButtons, 4);
  assert.equal(m.settings.extraCard, 'none');
  assert.equal(m.settings.srsAlgorithm, 'fsrs');
  assert.deepEqual(clone(m.settings.speech), {
    accent: 'us', speed: 1, slowSpeed: 0.9, allowOnline: false, allowOnlineSentences: false,
    preferRecordings: true, neural: true, neuralVoices: { us: 'af_heart', uk: 'bm_george' },
    autoIpa: false, voices: { us: null, uk: 'Hazel', au: null, ca: null },
  });
  assert.equal(TA.store.migrate({ version: 3, settings: { fsrs: { retention: 0.93 } } }).settings.fsrs.retention, 0.93);
  // Nút "Nghe chậm": 0,6 | 0,7 | 0,8 | 0,9 (mặc định 0,9); tốc độ thường có thêm 0,9
  const sp = (x) => TA.store.migrate({ version: 3, settings: { speech: x } }).settings.speech;
  assert.equal(sp({ slowSpeed: 0.9 }).slowSpeed, 0.9);
  assert.equal(sp({ slowSpeed: 0.5 }).slowSpeed, 0.9);
  assert.equal(sp({ slowSpeed: 0.7 }).slowSpeed, 0.7, 'mức khác mặc định cũ là do người học chọn: giữ');
  // 0,8 là mặc định cũ, app tự lưu: theo mặc định mới; đã bấm chọn trong Cài đặt (slowPicked) thì giữ
  assert.equal(sp({ slowSpeed: 0.8 }).slowSpeed, 0.9);
  assert.deepEqual([sp({ slowSpeed: 0.8, slowPicked: true }).slowSpeed, sp({ slowSpeed: 0.8, slowPicked: true }).slowPicked], [0.8, true]);
  assert.ok(!('slowPicked' in sp({ slowSpeed: 0.9 })));
  assert.match(read('js/features/settings.js'), /data-speech-slow\]'[^\n]*slowPicked = true/, 'bấm chọn trong Cài đặt phải đánh dấu là tự chọn');
  assert.equal(sp({ speed: 0.9 }).speed, 0.9);
});

test('Bản 3: dữ liệu SM-2 chuyển sang FSRS, giữ nguyên ngày đến hạn; nhật ký đủ thì phát lại, thiếu thì suy từ SM-2', () => {
  const at = (iso, h = 20) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d, h).getTime(); };
  const old = {
    version: 2,
    settings: { srsAlgorithm: 'sm2', reviewDirection: 'auto', dailyNewLimit: 15 },
    vocab: [
      // Đủ nhật ký từ lượt đầu: Được 01/09 (1 ngày), Được 02/09 (6 ngày), Được 08/09 (15 ngày)
      { id: 'a', word: 'agenda', meaning: 'chương trình', date: '2026-09-01', srs: { due: '2026-09-23', interval: 15, ease: 2.5, reps: 3, lapses: 0, last: '2026-09-08', seen: 4, introduced: '2026-09-01' } },
      // Nhật ký bị cắt (không có lượt đầu): suy từ ease, khoảng
      { id: 'b', word: 'venue', meaning: 'địa điểm', date: '2026-08-01', srs: { due: '2026-10-02', interval: 20, ease: 2.3, reps: 5, lapses: 1, last: '2026-09-12', seen: 7, introduced: '2026-08-01' } },
      { id: 'c', word: 'invoice', meaning: 'hoá đơn', date: '2026-09-20', srs: { due: '2026-09-20', interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null, seen: 1, introduced: null } },
    ],
    reviewLog: [
      { t: at('2026-09-01'), c: 'a', g: 3, i: 1, p: 0, r: 0 },
      { t: at('2026-09-02'), c: 'a', g: 3, i: 6, p: 1, r: 0 },
      { t: at('2026-09-08'), c: 'a', g: 3, i: 15, p: 6, r: 0 },
      { t: at('2026-09-12'), c: 'b', g: 3, i: 20, p: 9, r: 0 },
    ],
  };
  const dues = old.vocab.map((c) => c.srs.due);
  const m = TA.store.migrate(clone(old));
  assert.equal(m.version, TA.store.SCHEMA); // qua bản 3 (FSRS) rồi bản 4 (chép chính tả)
  assert.equal(m.settings.srsAlgorithm, 'fsrs');
  assert.deepEqual(clone(m.vocab.map((c) => c.srs.due)), dues, 'ngày đến hạn giữ nguyên');
  assert.deepEqual(clone(m.vocab.map((c) => c.srs.interval)), [15, 20, 0]);
  const replay = TA.fsrs.replay([{ date: '2026-09-01', grade: 3 }, { date: '2026-09-02', grade: 3 }, { date: '2026-09-08', grade: 3 }]);
  assert.ok(near(m.vocab[0].srs.stability, replay.stability, 1e-4) && near(m.vocab[0].srs.difficulty, replay.difficulty, 1e-4), 'thẻ a: phát lại nhật ký');
  const sm2 = TA.fsrs.fromSm2(2.3, 20);
  assert.ok(near(m.vocab[1].srs.stability, sm2.stability, 1e-4), 'thẻ b: từ ease và khoảng SM-2');
  assert.ok(!('stability' in m.vocab[2].srs), 'thẻ mới chưa có trạng thái nhớ');
  // Chiều hỏi dùng chung một lịch → thẻ Việt → Anh riêng; báo một lần vì đã có thẻ được ôn
  assert.equal(m.settings.extraCard, 'rev');
  assert.ok(!('reviewDirection' in m.settings));
  assert.deepEqual(clone(m.settings.notices), ['fsrs']);
  assert.equal(TA.store.migrate({ version: 2, settings: { reviewDirection: 'en-vi' } }).settings.extraCard, 'none');
  assert.equal(TA.store.migrate({ version: 2, settings: { reviewDirection: 'vi-en' } }).settings.extraCard, 'rev');
  // Chưa ôn thẻ nào: không cần báo; chạy lại migrate trên bản 3 không đổi gì
  assert.deepEqual(clone(TA.store.migrate({ version: 2, settings: {} }).settings.notices), []);
  const again = TA.store.migrate(clone(m));
  assert.deepEqual(clone(again.vocab), clone(m.vocab));
  // SM-2 vẫn chọn lại được và dùng tiếp ease, khoảng
  const s2 = clone(m);
  s2.settings.srsAlgorithm = 'sm2';
  TA.srs.answer(s2, 'b', 3, { today: '2026-10-02' });
  assert.equal(s2.vocab[1].srs.interval, Math.round(20 * 2.3));
});

test('Luôn theo dõi trạng thái nhớ: xếp lịch bằng SM-2 vẫn cập nhật S, D khớp phát lại nhật ký; chuyển lại FSRS không nhảy lịch', () => {
  const s = TA.store.defaults();
  s.settings.srsAlgorithm = 'sm2';
  const c = TA.vocab.add(s, { word: 'agenda', meaning: 'x', date: '2026-01-01' });
  const days = ['2026-01-01', '2026-01-02', '2026-01-08'];
  const origNow = Date.now;
  try {
    days.forEach((d, i) => {
      const [y, mo, dd] = d.split('-').map(Number);
      Date.now = () => new Date(y, mo - 1, dd, 20).getTime();
      TA.srs.answer(s, c.id, i === 1 ? 1 : 3, { today: d });
    });
  } finally { Date.now = origNow; }
  const rep = TA.fsrs.replay(TA.fsrs.historyOf(s.reviewLog, c.id));
  assert.ok(near(c.srs.stability, rep.stability, 1e-3) && near(c.srs.difficulty, rep.difficulty, 1e-3), JSON.stringify({ srs: c.srs, rep }));
  const due = c.srs.due;
  s.settings.srsAlgorithm = 'fsrs';
  TA.fsrs.convertAll(s);
  assert.equal(c.srs.due, due);
  // Khả năng nhớ: 100% ngay sau khi ôn, giảm dần, khoảng 90% khi t = S
  assert.equal(Math.round(TA.srs.recall(s, c, 'main', '2026-01-08') * 100), 100);
  const R = TA.srs.recall(s, c, 'main', TA.util.addDays('2026-01-08', Math.round(c.srs.stability)));
  assert.ok(R > 0.85 && R < 0.95, String(R));
  assert.equal(TA.srs.recall(s, TA.vocab.add(s, { word: 'new', meaning: 'x' })), null);
});

// ======================================================================
// Nút chấm, hàng đợi, thẻ thêm
// ======================================================================
test('2 nút: Quên = 1, Nhớ = 3 (Được); phím 2 hoặc 3 là Nhớ; 4 nút giữ 1–4; học lại luôn 2 nút', () => {
  const two = { gradeButtons: 2 }, four = { gradeButtons: 4 };
  assert.deepEqual(clone(TA.srs.gradeButtons(two).map((g) => [g.id, g.label, g.key])), [[1, 'Quên', '1'], [3, 'Nhớ', '2']]);
  assert.deepEqual(clone(TA.srs.gradeButtons(four).map((g) => g.label)), ['Quên', 'Khó', 'Được', 'Dễ']);
  assert.deepEqual(['1', '2', '3', '4', ' '].map((k) => TA.srs.gradeForKey(k, two)), [1, 3, 3, null, null]);
  assert.deepEqual(['1', '2', '3', '4'].map((k) => TA.srs.gradeForKey(k, four)), [1, 2, 3, 4]);
  assert.deepEqual(['1', '2', '3', '4'].map((k) => TA.srs.gradeForKey(k, four, true)), [1, 3, 3, null]);
  // "Nhớ" cho thẻ mới = "Được" của FSRS: 2 ngày
  const s = TA.store.defaults();
  const c = TA.vocab.add(s, { word: 'agenda', meaning: 'x', date: '2026-01-01' });
  TA.srs.answer(s, c.id, TA.srs.gradeForKey('2', s.settings), { today: '2026-01-01' });
  assert.deepEqual([c.srs.interval, c.srs.reps, s.reviewLog[0].g], [2, 1, 3]);
});

test('Thẻ quên quay lại sau 5–10 thẻ khác (trước đây 4); lượt ngắn thì về cuối', () => {
  assert.equal(TA.srs.reinsertAt(0, 50, 0), 6, '5 thẻ khác rồi mới gặp lại');
  assert.equal(TA.srs.reinsertAt(0, 50, 0.9999), 11, '10 thẻ khác');
  for (let i = 0; i < 200; i++) {
    const at = TA.srs.reinsertAt(3, 100, Math.random());
    assert.ok(at - 3 - 1 >= 5 && at - 3 - 1 <= 10, String(at));
  }
  assert.equal(TA.srs.reinsertAt(8, 10, 0.5), 10);
});

/** Từ đã ôn thẻ chính: reps, last theo tham số (mặc định nhớ được hôm qua). */
function learned(s, word, { last = '2026-03-09', reps = 1, due = '2026-03-11', ...more } = {}) {
  const c = TA.vocab.add(s, { word, meaning: `nghĩa ${word}`, date: '2026-03-01', ...more });
  Object.assign(c, more);
  c.srs = { ...c.srs, reps, last, due, interval: 2, stability: 2.3, difficulty: 2.1, introduced: '2026-03-01', seen: 2 };
  return c;
}

test('Thẻ thêm Việt → Anh: vào hàng đợi sau lần nhớ được đầu tiên (không cùng ngày), có lịch riêng; giới hạn mới/ngày tính theo thẻ', () => {
  const today = '2026-03-10';
  const s = TA.store.defaults();
  s.settings.extraCard = 'rev';
  s.settings.dailyNewLimit = 3;
  const a = learned(s, 'agenda');
  learned(s, 'venue', { last: today, due: '2026-03-12' });                // vừa nhớ hôm nay: thẻ thêm chờ hôm sau
  learned(s, 'invoice', { reps: 0, last: '2026-03-09', due: today });    // đang học lại: chưa mở thẻ thêm
  for (const w of ['w1', 'w2', 'w3']) TA.vocab.add(s, { word: w, meaning: 'x', date: '2026-03-10' });
  let q = TA.srs.buildQueue(s, { today });
  assert.deepEqual(clone(q.fresh.map((c) => `${c.word}:${TA.srs.kindOf(c)}`)), ['w1:main', 'w2:main', 'w3:main'], 'từ mới trước, thẻ thêm sau');
  assert.equal(q.totalNew, 4);
  assert.deepEqual(clone(q.due.map((c) => c.word)), ['invoice']);
  s.settings.dailyNewLimit = 10;
  q = TA.srs.buildQueue(s, { today });
  const extra = q.fresh.find((c) => c.kind === 'rev');
  assert.deepEqual([extra.id, extra.key, TA.srs.isNew(extra)], [a.id, `${a.id}:rev`, true]);
  // Trả lời thẻ thêm: lịch riêng trong item.cards.rev, thẻ chính không đổi; nhật ký có k
  const mainBefore = clone(a.srs);
  TA.srs.answer(s, a.id, 3, { today, kind: 'rev' });
  assert.deepEqual(clone(a.srs), mainBefore);
  assert.deepEqual([a.cards.rev.interval, a.cards.rev.introduced, a.cards.rev.reps], [2, today, 1]);
  assert.equal(s.reviewLog.at(-1).k, 'rev');
  assert.equal(TA.srs.introducedToday(s, today), 1, 'thẻ thêm tính vào giới hạn mới/ngày');
  s.settings.dailyNewLimit = 1;
  assert.equal(TA.srs.buildQueue(s, { today }).fresh.length, 0);
  // Thẻ thêm đến hạn đi cùng thẻ chính đến hạn, theo hạn
  q = TA.srs.buildQueue(s, { today: '2026-03-12' });
  assert.deepEqual(clone(q.due.map((c) => `${c.word}:${TA.srs.kindOf(c)}`)), ['invoice:main', 'agenda:main', 'venue:main', 'agenda:rev']);
  // Dự báo gồm thẻ thêm: 10/03 invoice · 11/03 agenda · 12/03 venue và agenda (Việt → Anh)
  assert.deepEqual(clone(TA.srs.forecast(s, 3, today).map((d) => d.count)), [1, 1, 2]);
  // Số lần gặp tính cả thẻ thêm
  assert.equal(TA.srs.encounters(a), 3);
  // Tắt thẻ thêm: lịch được giữ, không vào hàng đợi
  s.settings.extraCard = 'none';
  assert.ok(!TA.srs.buildQueue(s, { today: '2026-03-12' }).due.some((c) => c.kind));
  assert.ok(a.cards.rev);
});

test('Thẻ thêm nghe, điền từ, dạng từ chỉ cho từ dùng được; thẻ từ lỗi sai không có thẻ thêm', () => {
  const today = '2026-03-10';
  const s = TA.store.defaults();
  s.settings.dailyNewLimit = 50;
  learned(s, 'itinerary', { audio: { us: 'tai-lieu/tu-vung/itinerary.us.mp3' } });
  learned(s, 'agenda', { example: 'Next on the agenda is the budget.' });
  learned(s, 'postpone', { example: 'The meeting was postponed until Friday.' });
  learned(s, 'compete', { example: 'Our prices are competitive.' });
  learned(s, 'competitive', { family: [{ word: 'compete', pos: 'v' }, { word: 'competitive', pos: 'adj' }] });
  learned(s, 'Our prices are highly ___.', { tags: ['lỗi sai', 'P5'] });
  const kinds = (kind, env) => {
    s.settings.extraCard = kind;
    return clone(TA.srs.buildQueue(s, { today, env }).fresh.map((c) => c.word)).sort();
  };
  assert.deepEqual(kinds('listen', { localVoice: false }), ['itinerary']);
  assert.deepEqual(kinds('listen', { localVoice: true }), ['agenda', 'compete', 'competitive', 'itinerary', 'postpone']);
  assert.deepEqual(kinds('cloze', {}), ['agenda', 'postpone'], 'câu ví dụ chứa từ hoặc dạng biến đổi (postponed), không phải từ phái sinh (competitive)');
  assert.deepEqual(kinds('forms', {}), ['competitive']);
  assert.equal(kinds('rev', {}).length, 5, 'thẻ từ lỗi sai không có thẻ Việt → Anh');
  assert.ok(s.vocab.every((c) => !c.cards));
});

test('Điền từ: tìm từ hoặc dạng biến đổi trong câu ví dụ, bỏ phần trong ngoặc; không nhận từ phái sinh', () => {
  const c = (s, w) => { const r = TA.vocab.cloze(s, w); return r ? [r.before, r.answer, r.after] : null; };
  assert.deepEqual(c('The meeting was postponed until Friday.', 'postpone'), ['The meeting was ', 'postponed', ' until Friday.']);
  assert.deepEqual(c('She applied for the job.', 'apply'), ['She ', 'applied', ' for the job.']);
  assert.deepEqual(c('Production stopped at noon.', 'stop'), ['Production ', 'stopped', ' at noon.']);
  assert.deepEqual(c('A bicycle is leaning against the fence.', 'lean against'), ['A bicycle is ', 'leaning against', ' the fence.']);
  assert.deepEqual(c('Please set up the room.', 'set up (a meeting)'), ['Please ', 'set up', ' the room.']);
  assert.deepEqual(c('Invoices are due Friday.', 'invoice'), ['', 'Invoices', ' are due Friday.']);
  assert.deepEqual(c("Let's schedule a follow-up call.", 'follow-up'), ["Let's schedule a ", 'follow-up', ' call.']);
  assert.equal(c('Our prices are competitive.', 'compete'), null);
  assert.equal(c('The company will reimburse you.', 'reimburse sb for sth'), null);
  assert.equal(c('', 'x'), null);
  assert.equal(c('The upgrade is ready.', 'up'), null, 'không bắt phần giữa từ');
});

test('Lượt "Luyện thêm" không đổi trạng thái nhớ; học lại ngay sau lượt chính cùng ngày dùng công thức trong ngày, lịch giữ nguyên', () => {
  const s = TA.store.defaults();
  const c = learned(s, 'agenda', { last: '2026-03-10' });
  const before = clone(c.srs);
  TA.srs.answer(s, c.id, 1, { today: '2026-03-10', relearn: true, practice: true });
  assert.deepEqual([c.srs.stability, c.srs.difficulty, c.srs.interval], [before.stability, before.difficulty, before.interval]);
  assert.deepEqual([s.reviewLog[0].r, s.reviewLog[0].x], [1, 1]);
  TA.srs.answer(s, c.id, 3, { today: '2026-03-10', relearn: true });
  assert.equal(c.srs.interval, before.interval);
  assert.ok(c.srs.stability >= before.stability);
  assert.equal(TA.fsrs.historyOf(s.reviewLog, c.id).length, 0, 'không có lượt chính trong nhật ký: bỏ cả hai');
});

// ======================================================================
// Đồng bộ trường mới, ảnh
// ======================================================================
const content = (over = {}) => ({
  hash: over.hash || 'h1',
  sessions: [{
    id: '2026-10-01-tu-vung', date: '2026-10-01', title: 'Từ vựng', hash: over.sh || 's1',
    material: '', resources: [], flags: over.flags,
    vocab: over.vocab || [{
      word: 'itinerary', meaning: 'lịch trình', hash: 'v1',
      audio: { us: 'tai-lieu/tu-vung/itinerary.us.commons.m4a', uk: 'tai-lieu/tu-vung/itinerary.uk.commons.mp3', xx: 'tai-lieu/a.mp3' },
      audioCredit: 'Bản ghi: Người đóng góp A, CC BY-SA 4.0, Wikimedia Commons',
      image: 'tai-lieu/tu-vung/img/itinerary.jpg', imageCredit: 'Ảnh: B, CC0, Wikimedia Commons', emoji: '🗺️',
      family: [{ word: 'itinerary', pos: 'n' }, { word: 'itineraries', pos: 'n' }],
    }],
    exercises: over.exercises || [{ id: 'luyen-them', title: 'Luyện thêm từ lỗi sai', kind: 'self', scope: '5', origin: 'tro-ly', hash: 'e1', questions: [] }],
  }],
});

test('Đồng bộ: "ipaSource" (phiên âm tự lấy) đi theo phiên âm; nguồn lạ hoặc thiếu phiên âm thì bỏ; bỏ khỏi nội dung thì gỡ', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, content({ vocab: [
    { word: 'record', meaning: 'ghi âm', ipa: '/rɪˈkɔːd/', ipaSource: 'wiktionary', hash: 'r1' },
    { word: 'invoice', meaning: 'hoá đơn', ipaSource: 'wiktionary', hash: 'i1' },
    { word: 'agenda', meaning: 'chương trình', ipa: '/əˈdʒendə/', ipaSource: 'bịa', hash: 'a1' },
  ] }));
  const by = (w) => s.vocab.find((v) => v.word === w);
  assert.equal(by('record').ipaSource, 'wiktionary');
  assert.ok(!('ipaSource' in by('invoice')), 'không có phiên âm thì không giữ nguồn');
  assert.ok(!('ipaSource' in by('agenda')), 'nguồn lạ bị bỏ');
  TA.content.sync(s, content({ hash: 'h2', vocab: [{ word: 'record', meaning: 'ghi âm', ipa: '/ˈrekɔːd/', hash: 'r2' }] }));
  assert.equal(by('record').ipa, '/ˈrekɔːd/');
  assert.ok(!('ipaSource' in by('record')), 'giáo viên thay phiên âm: không còn là tự lấy');
  assert.equal(TA.vocab.add(s, { word: 'x', meaning: 'y', ipa: '/x/', ipaSource: 'wiktionary' }).ipaSource, 'wiktionary');
  assert.ok(!('ipaSource' in TA.vocab.add(s, { word: 'z', meaning: 'y', ipaSource: 'wiktionary' })));
  assert.equal(TA.vocab.ipaCredits(s), 1);
});

test('Đồng bộ: dict người học tra trên thẻ của lớp được giữ khi nguồn không có dict (như note); dict do nội dung ghi vẫn gỡ khi nguồn bỏ; nguồn có dict thì nguồn thắng', () => {
  const s = TA.store.defaults();
  const fromClass = { retrieved: '2026-10-02', senses: [{ pos: 'n', en: 'a written account', source: 'oewn' }] };
  const mine = { retrieved: '2026-10-03', senses: [{ pos: 'v', vi: 'ghi âm', source: 'vi-wiktionary' }], synonyms: ['log'] };
  const by = (w) => s.vocab.find((v) => v.word === w);
  const vocab = (over = {}) => [
    { word: 'record', meaning: 'ghi âm', hash: 'r1', ...(over.record || {}) },
    { word: 'invoice', meaning: 'hoá đơn', dict: fromClass, hash: 'i1', ...(over.invoice || {}) },
    { word: 'agenda', meaning: 'chương trình', hash: 'a1', ...(over.agenda || {}) },
  ];
  TA.content.sync(s, content({ vocab: vocab() }));
  assert.deepEqual([by('record').contentDict, by('invoice').contentDict, 'dict' in by('record')], [undefined, true, false], 'thẻ mới: dict của nội dung mang cờ');
  // Người học mở thẻ của lớp, bấm "Tra từ điển" rồi lưu (forms.js → TA.vocab.update)
  TA.vocab.update(s, by('record').id, { dict: clone(mine) });
  TA.vocab.update(s, by('agenda').id, { note: 'mẹo của tôi' });
  assert.ok(!('contentDict' in by('record')) && !('contentDict' in by('agenda')));
  assert.equal(by('invoice').contentDict, true, 'update không đụng tới dict thì cờ giữ nguyên');
  TA.vocab.update(s, by('invoice').id, { note: 'ghi chú' });
  assert.equal(by('invoice').contentDict, true);
  // Nội dung sửa thẻ (hash đổi) mà vẫn không có dict: dict của người học còn nguyên, phần còn lại của thẻ theo nội dung
  TA.content.sync(s, content({ hash: 'h2', vocab: vocab({ record: { meaning: 'ghi âm (đã sửa)', ipa: '/rɪˈkɔːrd/', hash: 'r2' } }) }));
  assert.deepEqual(clone(by('record').dict), mine, 'dict người học tra không bị thay');
  assert.deepEqual([by('record').meaning, by('record').ipa, 'contentDict' in by('record')], ['ghi âm (đã sửa)', '/rɪˈkɔːrd/', false]);
  // Nguồn bỏ dict do chính nguồn ghi: gỡ như trước
  TA.content.sync(s, content({ hash: 'h3', vocab: vocab({ record: { meaning: 'ghi âm (đã sửa)', ipa: '/rɪˈkɔːrd/', hash: 'r2' }, invoice: { dict: undefined, hash: 'i2' } }) }));
  assert.ok(!('dict' in by('invoice')) && !('contentDict' in by('invoice')), 'dict của nội dung bỏ khỏi nguồn thì gỡ');
  assert.deepEqual(clone(by('record').dict), mine);
  // Nguồn có dict thì nguồn thắng (dict của người học bị thay) và từ đó dict là của nội dung
  TA.content.sync(s, content({ hash: 'h4', vocab: vocab({ record: { meaning: 'ghi âm (đã sửa)', dict: fromClass, hash: 'r3' }, invoice: { dict: undefined, hash: 'i2' } }) }));
  assert.deepEqual([clone(by('record').dict.senses), by('record').contentDict], [fromClass.senses, true]);
  // ...nên khi nguồn bỏ dict lần nữa thì gỡ; còn người học tra lại thì dict thành của người học và được giữ
  TA.vocab.update(s, by('record').id, { dict: clone(mine) });
  assert.ok(!('contentDict' in by('record')));
  TA.content.sync(s, content({ hash: 'h5', vocab: vocab({ record: { meaning: 'ghi âm (lần 3)', hash: 'r4' }, invoice: { dict: undefined, hash: 'i2' } }) }));
  assert.deepEqual([clone(by('record').dict), by('record').meaning], [mine, 'ghi âm (lần 3)']);
  // Cùng phiên bản nguồn (hash không đổi): không đụng gì; update một từ không có thì trả null
  const before = clone(by('record'));
  TA.content.sync(s, content({ hash: 'h6', vocab: vocab({ record: { meaning: 'ghi âm (lần 3)', hash: 'r4' }, invoice: { dict: undefined, hash: 'i2' } }) }));
  assert.deepEqual(clone(by('record')), before);
  assert.equal(TA.vocab.update(s, 'khong-co', { dict: mine }), null);
  // Thẻ người học tự thêm (không có contentKey) không bao giờ bị nội dung đụng tới
  const own = TA.vocab.add(s, { word: 'venue', meaning: 'địa điểm', dict: clone(mine) });
  TA.content.sync(s, content({ hash: 'h7', vocab: vocab({ record: { meaning: 'ghi âm (lần 4)', hash: 'r5' }, invoice: { dict: undefined, hash: 'i2' } }) }));
  assert.deepEqual(clone(own.dict), mine);
});

test('Đồng bộ: âm thanh, ảnh, emoji, họ từ của từ; origin của bài; flags của buổi (nội dung sở hữu, đường dẫn đã kiểm tra)', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, content({ flags: [{ where: 'Câu 3', why: 'Ảnh mờ, chưa chắc đáp án' }, { where: '', why: '' }] }));
  const v = s.vocab[0];
  assert.deepEqual(clone(v.audio), { us: 'tai-lieu/tu-vung/itinerary.us.commons.m4a', uk: 'tai-lieu/tu-vung/itinerary.uk.commons.mp3' });
  assert.equal(v.audioCredit, 'Bản ghi: Người đóng góp A, CC BY-SA 4.0, Wikimedia Commons');
  assert.deepEqual([v.image, v.imageCredit, v.emoji], ['tai-lieu/tu-vung/img/itinerary.jpg', 'Ảnh: B, CC0, Wikimedia Commons', '🗺️']);
  assert.deepEqual(clone(v.family), [{ word: 'itinerary', pos: 'n' }, { word: 'itineraries', pos: 'n' }]);
  assert.equal(s.exercises[0].origin, 'tro-ly');
  assert.deepEqual(clone(s.sessions[0].flags), [{ where: 'Câu 3', why: 'Ảnh mờ, chưa chắc đáp án' }]);
  // Người học: ảnh riêng, lịch thẻ thêm, tiến độ ôn giữ nguyên khi nội dung đổi; trường bị bỏ khỏi nguồn thì gỡ
  TA.vocab.setImageFile(s, v.id, 'file_abc');
  v.cards = { rev: { ...TA.srs.newSrs('2026-10-02'), reps: 1, last: '2026-10-02', due: '2026-10-04', interval: 2 } };
  v.srs = { ...v.srs, reps: 2, last: '2026-10-02' };
  TA.content.sync(s, content({ hash: 'h2', sh: 's2', flags: [],
    vocab: [{ word: 'itinerary', meaning: 'lịch trình chuyến đi', hash: 'v2', image: '../ngoai.jpg', emoji: 'abc' }],
    exercises: [{ id: 'luyen-them', title: 'Luyện thêm', kind: 'self', scope: '5', hash: 'e2', questions: [] }] }));
  assert.equal(v.meaning, 'lịch trình chuyến đi');
  for (const k of ['audio', 'audioCredit', 'image', 'imageCredit', 'emoji', 'family']) assert.ok(!(k in v), `${k} đã gỡ`);
  assert.equal(v.imageFile, 'file_abc');
  assert.equal(v.cards.rev.interval, 2);
  assert.equal(v.srs.reps, 2);
  assert.ok(!('origin' in s.exercises[0]));
  assert.ok(!('flags' in s.sessions[0]));
  // Thẻ lớp chưa ôn mà người học đã thêm ảnh riêng: không bị gỡ khi từ biến mất khỏi buổi
  const w = TA.vocab.add(s, { word: 'venue', meaning: 'địa điểm' });
  Object.assign(w, { contentKey: 'v:2026-10-01-tu-vung:venue', contentOwned: true, imageFile: 'file_v' });
  TA.content.sync(s, content({ hash: 'h3', sh: 's3', vocab: [{ word: 'itinerary', meaning: 'lịch trình', hash: 'v4' }] }));
  assert.ok(s.vocab.some((x) => x.id === w.id));
});

test('Ảnh người học: state chỉ giữ id tệp IndexedDB, không bao giờ giữ dữ liệu ảnh', () => {
  const s = TA.store.defaults();
  const c = TA.vocab.add(s, { word: 'warehouse', meaning: 'nhà kho' });
  assert.equal(TA.vocab.setImageFile(s, c.id, 'file_1'), null);
  assert.equal(TA.vocab.setImageFile(s, c.id, 'file_2'), 'file_1', 'trả về id cũ để xoá tệp cũ');
  for (const bad of ['data:image/webp;base64,AAAA', 'blob:null/1234', 'https://x/y.jpg', 'x'.repeat(200), { blob: 1 }]) {
    assert.throws(() => TA.vocab.setImageFile(s, c.id, bad));
  }
  assert.equal(c.imageFile, 'file_2');
  assert.equal(TA.vocab.setImageFile(s, c.id, ''), 'file_2');
  assert.ok(!('imageFile' in c));
  assert.equal(TA.vocab.remove(s, c.id), c);
  assert.ok(!/data:|base64/.test(JSON.stringify(s)));
});

test('Ghi công: danh sách bản ghi và ảnh từ nguồn mở; emoji và đường dẫn tệp được kiểm tra', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, content());
  TA.vocab.add(s, { word: 'agenda', meaning: 'x' });
  assert.deepEqual(clone(TA.vocab.credits(s).map((x) => [x.word, x.kind])), [['itinerary', 'audio'], ['itinerary', 'image']]);
  assert.equal(TA.vocab.emojiOf({ emoji: '👩‍💼' }), '👩‍💼');
  assert.equal(TA.vocab.emojiOf({ emoji: '<b>' }), '');
  assert.equal(TA.util.mediaPath('tai-lieu/tu-vung/img/a.webp'), 'tai-lieu/tu-vung/img/a.webp');
  assert.equal(TA.util.mediaPath('tai-lieu/./a.png'), '');
  assert.equal(TA.util.mediaPath('tai-lieu/a.svg'), '', 'SVG có thể chứa mã: không nhận');
});

test('Dữ liệu mẫu có trạng thái nhớ FSRS, emoji và họ từ', () => {
  const s = TA.seed.build('2026-09-24');
  const reviewed = s.vocab.filter((c) => c.srs.last);
  assert.ok(reviewed.length > 10 && reviewed.every((c) => TA.fsrs.hasMemory(c.srs)));
  const comp = s.vocab.find((c) => c.word === 'competitive');
  assert.equal(comp.emoji, '🏆');
  assert.ok(comp.family.length >= 4);
});

test('Phát âm: giọng Microsoft trên máy được ưu tiên, kể cả khi có giọng trên máy khác; không bao giờ tự dùng "Microsoft … Online"', () => {
  const S2 = loadApp().speech;
  const other = { name: 'eSpeak English (America)', lang: 'en-US', localService: true, voiceURI: 'espeak-us' };
  const msOnline = { name: 'Microsoft Ava Online (Natural) - English (United States)', lang: 'en-US', localService: false, voiceURI: 'ava' };
  const zira = { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, voiceURI: 'zira' };
  assert.equal(S2.pickVoice([other, msOnline, zira], 'us').voice.name, zira.name);
  assert.equal(S2.pickVoice([msOnline, other], 'us', { allowOnline: false }).voice.name, other.name);
  assert.equal(S2.isMicrosoftLocal(msOnline), false);
  assert.equal(S2.isMicrosoftLocal(zira), true);
  // Chrome: danh sách giọng giống hệt Chrome 153 trên Windows (3 giọng Microsoft trên máy + giọng Google trực tuyến)
  const chrome = [
    { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, voiceURI: 'Microsoft David - English (United States)', default: true },
    { name: 'Microsoft Mark - English (United States)', lang: 'en-US', localService: true, voiceURI: 'Microsoft Mark - English (United States)' },
    { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true, voiceURI: 'Microsoft Zira - English (United States)' },
    { name: 'Google US English', lang: 'en-US', localService: false, voiceURI: 'Google US English' },
    { name: 'Google UK English Female', lang: 'en-GB', localService: false, voiceURI: 'Google UK English Female' },
  ];
  const us = S2.pickVoice(chrome, 'us');
  assert.match(us.voice.name, /^Microsoft /);
  const uk = S2.pickVoice(chrome, 'uk', { word: true });
  assert.deepEqual([uk.voice.name.startsWith('Microsoft '), uk.fallback], [true, true], 'chưa cài giọng Anh: dùng giọng Microsoft Mỹ, không gửi Google');
  assert.equal(Math.round(S2.rateFor(us.voice, 0.8) * 100) / 100, 0.56);
});
