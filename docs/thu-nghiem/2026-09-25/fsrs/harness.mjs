/**
 * Kiểm tra fsrs.js với các vectơ kiểm thử CHÍNH THỨC của py-fsrs, ts-fsrs, fsrs-rs (tham số mặc định).
 * Chạy: node harness.mjs   (Node >= 18, không thư viện). Ghi kết quả ra harness-results.json.
 * Nạp fsrs.js bằng vm với TA giả (stub). Phần cuối nạp thêm js/core + js/domain/srs.js THẬT của dự án
 * (chỉ đọc) để thử đăng ký TA.srs.register('fsrs', …), preview, answer và chuyển thẻ SM-2.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = process.env.NHIP_ROOT || path.resolve(HERE, '../../../..');

// Nguồn (ghim theo commit, truy cập 2026-09-25)
const SRC = {
  tsFsrs6: 'https://github.com/open-spaced-repetition/ts-fsrs/blob/c8ca282edc3fe1cdfa1c24912437938b63a25cb3/packages/fsrs/__tests__/FSRS-6.test.ts',
  tsFsrs5: 'https://github.com/open-spaced-repetition/ts-fsrs/blob/c8ca282edc3fe1cdfa1c24912437938b63a25cb3/packages/fsrs/__tests__/FSRS-5.test.ts',
  tsAlgo: 'https://github.com/open-spaced-repetition/ts-fsrs/blob/c8ca282edc3fe1cdfa1c24912437938b63a25cb3/packages/fsrs/__tests__/algorithm.test.ts',
  py: 'https://github.com/open-spaced-repetition/py-fsrs/blob/9446cb06605c597a063aeee49f7d188d42e34dc2/tests/test_basic.py',
  rs: 'https://github.com/open-spaced-repetition/fsrs-rs/blob/037345fd57472ea392a6086f217b1c73a9fa171a/src/inference.rs',
};

// ---------- Nạp fsrs.js với TA giả ----------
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
const ctx = vm.createContext({ window: { TA: stub }, Math, Number, Array, Object, String, Error, Date, Set, Infinity });
vm.runInContext(fs.readFileSync(path.join(HERE, 'fsrs.js'), 'utf8'), ctx, { filename: 'fsrs.js' });
const F = stub.fsrs;

// ---------- Công cụ so sánh ----------
const results = [];
const near = (a, b, tol) => Math.abs(a - b) <= tol;
function check(id, source, what, actual, expected, tol = 0) {
  const A = [].concat(actual), E = [].concat(expected);
  const ok = A.length === E.length && A.every((a, i) => (typeof E[i] === 'number' ? near(a, E[i], tol) : a === E[i]));
  results.push({ id, ok, what, source, expected: E, actual: A.map((x) => (typeof x === 'number' ? +x.toPrecision(10) : x)), tol });
}
const r8 = (x) => Math.round(x * 1e8) / 1e8; // ts-fsrs làm tròn 8 chữ số thập phân

// ---------- Máy trạng thái bước học (chép logic Scheduler.review_card của py-fsrs, chỉ dùng trong kiểm thử) ----------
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
check('ts-first-S', `${SRC.tsFsrs6} ("first repeat")`, 'S0 cho Quên/Khó/Được/Dễ', [1, 2, 3, 4].map((g) => F.initS(g)), [0.212, 1.2931, 2.3065, 8.2956], 1e-12);
check('ts-first-D', `${SRC.tsFsrs6} ("first repeat")`, 'D0 cho Quên/Khó/Được/Dễ', [1, 2, 3, 4].map((g) => r8(F.initD(g))), [6.4133, 5.11217071, 2.11810397, 1], 1e-8);
check('ts-first-easy-ivl', `${SRC.tsFsrs6} ("first repeat")`, 'thẻ mới chấm Dễ → 8 ngày', F.nextInterval(F.initS(4)), 8);
check('ts-R-curve', `${SRC.tsAlgo} ("retrievability")`, 'R(t, S=1), t = 0..3', [0, 1, 2, 3].map((t) => r8(F.retrievability(t, 1))), [1.0, 0.9, 0.84588465, 0.8093881], 1e-8);
check('ts-nextD', `${SRC.tsAlgo} ("next_difficulty")`, 'D sau khi chấm 1..4 từ D = 5', [1, 2, 3, 4].map((g) => r8(F.nextD(5, g))), [8.34176237, 6.66599536, 4.99022837, 3.31446137], 1e-7);
const sv = [1, 2, 3, 4].map((g, i) => ({ g, d: [1, 2, 3, 4][i], r: [0.9, 0.8, 0.7, 0.6][i] }));
check('ts-recallS', `${SRC.tsAlgo} ("next_stability")`, 'S nhớ được, S = 5, D = 1..4, R = 0,9..0,6', sv.map((x) => r8(F.recallS(x.d, 5, x.r, x.g))), [25.60252118, 28.22657096, 58.65599107, 127.2266925], 1e-6);
check('ts-forgetS', `${SRC.tsAlgo} ("next_stability")`, 'S sau khi quên (công thức dài hạn)', sv.map((x) => r8(F.forgetLong(x.d, 5, x.r))), [1.05253961, 1.18943295, 1.36808387, 1.58498896], 1e-7);
check('ts-shortS', `${SRC.tsAlgo} ("next_stability")`, 'S ôn trong ngày, S = 5, chấm 1..4', [1, 2, 3, 4].map((g) => r8(F.shortS(5, g))), [1.596818, 5, 5, 8.12960956], 1e-7);
// fsrs-rs dùng f32 nên r = 0,1 cho 3.116.766; ts-fsrs (f64) ghi rõ +3 ngày: 3.116.769
check('ivl-by-retention', `${SRC.tsAlgo} ("next_ivl") = ${SRC.rs}#L845-L854 (f32: 3116766)`, 'khoảng ôn với S = 1, r = 0,1..1,0', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => Math.max(1, Math.round(F.intervalRaw(1, i / 10)))), [3116769, 34793, 2508, 387, 90, 27, 9, 3, 1, 1]);
check('ts-max-ivl', `${SRC.tsAlgo} ("next_ivl[max_limit]")`, 'S = 737,47, giới hạn 365 ngày', F.nextInterval(737.47, 0.9, F.W, 365), 365);

// ---------- 2. Trạng thái nhớ qua chuỗi lượt ôn ----------
const R6 = [1, 3, 3, 3, 3, 3], T6 = [0, 0, 1, 3, 8, 21];
const m = chain(F.W, R6, T6);
check('memory-state', `${SRC.rs}#L834-L843; ${SRC.py} (test_memo_state); ${SRC.tsFsrs6}`, 'Quên,Được×5 cách [0,0,1,3,8,21] ngày → (S, D)', [m.stability, m.difficulty], [53.62691, 6.3574867], 1e-4);
const wLong = [...F.W]; wLong[17] = 0; wLong[18] = 0; wLong[19] = 0;
const ml = chain(wLong, R6, T6);
check('memory-state-no-short', `${SRC.rs}#L834-L843 (w17 = w18 = w19 = 0)`, 'như trên, tắt công thức trong ngày', [ml.stability, ml.difficulty], [53.335106, 6.3574867], 1e-4);
const W5rs = F.params([0.6845422, 1.6790825, 4.7349424, 10.042885, 7.4410233, 0.64219797, 1.071918, 0.0025195254, 1.432437, 0.1544, 0.8692766, 2.0696752, 0.0953, 0.2975, 2.4691248, 0.19542035, 3.201072, 0.18046261, 0.121442534]);
const m5 = chain(W5rs, [1, 3, 3, 3, 3], [0, 1, 3, 8, 21]);
check('rs-memo-fsrs5', `${SRC.rs}#L740-L790 (test_memo_state, 19 tham số tự đệm thành 21)`, 'tham số FSRS-5 tuỳ chỉnh → (S, D)', [m5.stability, m5.difficulty], [31.722992, 7.382128], 1e-4);
const g5 = F.nextState({ stability: 20.925528, difficulty: 7.005062 }, 21, 3, W5rs);
check('rs-next-good', `${SRC.rs}#L740-L790 (next_states(...).good)`, 'từ (20,925528; 7,005062) chấm Được sau 21 ngày', [g5.stability, g5.difficulty], [40.87456, 6.9913807], 1e-4);
check('rs-R-decay0.2', `${SRC.rs} (current_retrievability, decay 0,2)`, 'R(t, S=1) với w20 = 0,2', [0, 1, 2, 3].map((t) => F.retrievability(t, 1, [...F.W.slice(0, 20), 0.2])), [1.0, 0.9, 0.84028935, 0.7985001], 1e-6);
check('ts-R-at-due', `${SRC.tsFsrs6} ("return retrievability percentage for review cards")`, 'thẻ mới chấm Dễ, R lúc đến hạn (8 ngày)', F.retrievability(8, F.initS(4)), 0.9024733, 1e-6);

// ---------- 3. Chuỗi khoảng ôn có bước học 1 phút, 10 phút; học lại 10 phút; không xáo ----------
check('ivl-history-fsrs6', `${SRC.py} (test_review_card); ${SRC.tsFsrs6} ("ivl_history")`, 'Được×6, Quên×2, Được×5', ivlHistory({}, G6A2G5), [0, 2, 11, 46, 163, 498, 0, 0, 2, 4, 7, 12, 21]);
const W5 = F.params([0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]);
const W5ts = [...W5]; W5ts[19] = 0.01; // ts-fsrs kẹp w19 >= 0,01 khi bật short-term (CLAMP_PARAMETERS)
check('ivl-history-fsrs5', `${SRC.tsFsrs5} ("ivl_history"), w19 = 0,01 như ts-fsrs`, 'tham số mặc định FSRS-5', ivlHistory({ w: W5ts }, G6A2G5), [0, 4, 14, 44, 125, 328, 0, 0, 6, 14, 31, 65, 130]);
const m5ts = chain(W5ts, R6, T6);
check('ts-memory-fsrs5', `${SRC.tsFsrs5} ("memory state[short-term]")`, 'FSRS-5, Quên,Được×5 → (S, D)', [m5ts.stability, m5ts.difficulty], [48.27115294, 7.10441712], 1e-4);
const W5l = [...W5]; W5l[17] = 0; W5l[18] = 0; W5l[19] = 0;
const m5l = chain(W5l, R6, T6);
check('ts-memory-fsrs5-long', `${SRC.tsFsrs5} ("memory state[long-term]")`, 'FSRS-5, tắt công thức trong ngày', [m5l.stability, m5l.difficulty], [48.065163, 7.10441712], 1e-4);
{
  const review = makeScheduler();
  let c = newCard();
  for (let i = 0; i < 10; i++) c = review(c, 4, Date.UTC(2022, 10, 29, 12, 30) + i);
  check('py-easy-x10', `${SRC.py} (test_repeated_correct_reviews)`, '10 lần Dễ cùng lúc → D = 1', c.d, 1.0);
  const noSteps = makeScheduler({ learning: [] });
  const t0 = Date.UTC(2026, 0, 1);
  const a = noSteps(newCard(), 3, t0), b = noSteps(a, 2, t0 + 60000);
  check('py-same-day-hard', `${SRC.py} (test_same_day_hard_review_does_not_decrease_stability)`, 'Được rồi Khó sau 1 phút: S không giảm', b.s, a.s);
  let lb = newCard(), minS = Infinity;
  for (let i = 0; i < 1000; i++) { lb = review(lb, 1, (lb.due || t0) + 86400000); minS = Math.min(minS, lb.s); }
  check('py-S-lower-bound', `${SRC.py} (test_stability_lower_bound)`, '1000 lần Quên, mỗi lần trễ 1 ngày: S ≥ 0,001', minS >= F.S_MIN, true);
}
{
  // Quên không bao giờ làm S tăng quá S/e^(w17·w18) (công thức FSRS-6; ts-fsrs next_state, fsrs-rs stability_after_failure)
  let ok = true;
  for (const s of [0.01, 0.05, 0.2, 1, 5, 50, 500]) for (const d of [1, 5, 10]) for (const r of [0.05, 0.5, 0.9, 0.99]) {
    if (F.forgetS(d, s, r) > s / Math.exp(F.W[17] * F.W[18]) + 1e-12) ok = false;
  }
  const capped = F.forgetS(5, 0.05, 0.2) === 0.05 / Math.exp(F.W[17] * F.W[18]);
  check('prop-forget-cap', 'thuộc tính (awesome-fsrs wiki FSRS-6; ts-fsrs algorithm.ts next_state)', 'S sau khi quên ≤ S/e^(w17·w18); ví dụ S = 0,05, R = 0,2 bị chặn', [ok, capped], [true, true]);
}

// ---------- 4. Chuyển từ SM-2 (fsrs-rs memory_from_sm2, tham số mặc định) ----------
const sm = (e, i, r) => { const x = F.fromSm2(e, i, r); return [x.stability, x.difficulty]; };
check('sm2-2.5-10-0.9', `${SRC.rs}#L1172-L1202`, 'ease 2,5, khoảng 10, r 0,9', sm(2.5, 10, 0.9), [10.0, 6.9140563], 1e-4);
check('sm2-2.5-10-0.8', `${SRC.rs}#L1172-L1202`, 'ease 2,5, khoảng 10, r 0,8', sm(2.5, 10, 0.8), [3.01572, 9.393428], 1e-4);
check('sm2-2.5-10-0.95', `${SRC.rs}#L1172-L1202`, 'ease 2,5, khoảng 10, r 0,95', sm(2.5, 10, 0.95), [24.841097, 1.2974405], 1e-4);
check('sm2-1.3-20-0.9', `${SRC.rs}#L1172-L1202`, 'ease 1,3, khoảng 20, r 0,9', sm(1.3, 20, 0.9), [20.0, 10.0], 1e-4);
{
  const st = F.fromSm2(2.0, 15, 0.9);
  const f = F.nextState(st, 15, 3).stability / 15;
  check('sm2-factor', `${SRC.rs}#L1172-L1202`, 'ease 2,0, khoảng 15: Được đúng hạn nhân S với ≈ 2,0', f, 2.0, 0.01);
}

// ---------- 5. Kiểm tra tính chất (không phải vectơ chính thức) ----------
{
  let okRange = true, okIn = true;
  for (let ivl = 1; ivl <= 400; ivl++) {
    const { min, max } = F.fuzzRange(ivl, 0);
    if (ivl >= 3 && (min < 2 || min > ivl || max < ivl)) okRange = false;
    for (let k = 0; k < 20; k++) {
      const v = F.fuzz(ivl, 0, 36500, F.seeded(`c${k}|${ivl}`));
      if (ivl < 3 ? v !== ivl : v < min || v > max) okIn = false;
    }
  }
  check('prop-fuzz', 'thuộc tính (Anki/ts-fsrs get_fuzz_range)', 'khoảng xáo chứa khoảng gốc, ≥ 2; < 3 ngày không xáo', [okRange, okIn], [true, true]);
  const pv = [1, 2, 3, 4].map((g) => registered.fsrs.schedule({ due: '2026-09-20', interval: 12, ease: 2.3, reps: 3, lapses: 0, last: '2026-09-13', seen: 5 }, g, '2026-09-25').interval);
  check('prop-order', 'thuộc tính', 'thẻ SM-2 cũ: Quên ≤ Khó ≤ Được ≤ Dễ', pv.every((x, i) => i === 0 || x >= pv[i - 1]), true);
  const lap1 = registered.fsrs.schedule({ due: '2026-09-25', interval: 12, ease: 2.3, reps: 3, lapses: 0, last: '2026-09-13', seen: 5 }, 1, '2026-09-25');
  const lap2 = registered.fsrs.schedule(lap1, 1, '2026-09-25');
  check('prop-lapses', 'thuộc tính (lapse như Anki: chỉ tính khi thẻ ôn ở ngày khác bị Quên)', 'Quên rồi Quên lại cùng ngày: lapses = 1; S giảm theo công thức trong ngày', [lap1.lapses, lap2.lapses, lap2.stability < lap1.stability], [1, 1, true]);
  const a = registered.fsrs.schedule({ due: '2026-09-25', interval: 0, reps: 0, lapses: 0, last: null, seen: 1 }, 3, '2026-09-25', { fuzz: true, seed: 'w_1' });
  const b = registered.fsrs.schedule({ due: '2026-09-25', interval: 0, reps: 0, lapses: 0, last: null, seen: 1 }, 3, '2026-09-25', { fuzz: true, seed: 'w_1' });
  check('prop-deterministic', 'thuộc tính', 'xáo tất định: xem trước = lúc chấm', a.due === b.due, true);
}

// ---------- 6. Tích hợp với mã thật của dự án (chỉ đọc) ----------
function integration() {
  const files = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/srs.js'];
  const win = {};
  const c2 = vm.createContext({ window: win, console, Intl, Date, Math, JSON, Number, Array, Object, String, Error, Set, Map, Infinity, setTimeout, clearTimeout });
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(PROJECT, f), 'utf8'), c2, { filename: f });
  vm.runInContext(fs.readFileSync(path.join(HERE, 'fsrs.js'), 'utf8'), c2, { filename: 'fsrs.js' });
  const TA = win.TA;
  const today = '2026-09-25';
  const state = {
    settings: { srsAlgorithm: 'fsrs', dailyNewLimit: 15, dailyReviewLimit: 200 },
    vocab: [
      { id: 'w_new', word: 'invoice', meaning: 'hoá đơn', date: today, srs: TA.srs.newSrs(today) },
      { id: 'w_old', word: 'itinerary', meaning: 'lịch trình', date: '2026-09-01', srs: { due: today, interval: 6, ease: 2.5, reps: 2, lapses: 0, last: '2026-09-19', seen: 3, introduced: '2026-09-01' } },
    ],
    reviewLog: [], daily: {},
  };
  const out = {};
  out.registered = Object.keys(TA.srs.algorithms);
  out.previewNew = TA.srs.preview(state.vocab[0], state, today);
  out.previewOld = TA.srs.preview(state.vocab[1], state, today);
  TA.srs.answer(state, 'w_new', 3, { today });
  TA.srs.answer(state, 'w_old', 3, { today });
  out.afterNew = state.vocab[0].srs;
  out.afterOld = state.vocab[1].srs;
  out.status = state.vocab.map((c) => TA.srs.status(c).id);
  out.log = state.reviewLog.length;
  out.migrateOld = TA.fsrs.migrate({ id: 'x', srs: { last: '2026-09-19', interval: 6, ease: 2.5 } }, []);
  out.retrievabilityOld = TA.fsrs.cardRetrievability(state.vocab[1].srs, '2026-10-10');
  // Nhật ký đủ từ lượt đầu (p = 0): Quên + ôn lại trong lượt (r = 1) ngày 1, Được ngày 2, 4, 9; "Luyện thêm" ngày 6 bị bỏ
  const at = (iso, h) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d, h).getTime(); };
  const log = [
    { t: at('2026-09-01', 20), c: 'y', g: 1, i: 1, p: 0, r: 0 }, { t: at('2026-09-01', 21), c: 'y', g: 3, i: 1, p: 1, r: 1 },
    { t: at('2026-09-02', 20), c: 'y', g: 3, i: 6, p: 1, r: 0 }, { t: at('2026-09-04', 20), c: 'y', g: 3, i: 6, p: 6, r: 0 },
    { t: at('2026-09-06', 20), c: 'y', g: 1, i: 6, p: 6, r: 1 }, { t: at('2026-09-09', 20), c: 'y', g: 3, i: 15, p: 6, r: 0 },
    { t: at('2026-09-02', 20), c: 'z', g: 3, i: 1, p: 0, r: 0 },
  ];
  const mig = TA.fsrs.migrate({ id: 'y', srs: { last: '2026-09-09', interval: 15, ease: 2.5 } }, log);
  const direct = chain(TA.fsrs.W, [1, 3, 3, 3, 3], [0, 0, 1, 2, 5]);
  out.migrateLog = mig;
  const ok = out.registered.includes('fsrs') && out.previewNew[1] === 1 && out.previewNew[3] === 2 && out.previewNew[4] === 8
    && out.afterNew.interval === 2 && out.afterNew.due === '2026-09-27' && Number.isFinite(out.afterNew.stability)
    && out.afterOld.interval > 6 && out.status.join() === 'learning,learning' && out.log === 2 && out.migrateOld.from === 'sm2'
    && mig.from === 'log' && near(mig.stability, direct.stability, 1e-9) && near(mig.difficulty, direct.difficulty, 1e-9);
  results.push({ id: 'integration', ok, what: 'nạp js/core/utils.js + js/domain/srs.js thật, đăng ký "fsrs", preview, answer, migrate', source: PROJECT, expected: 'đăng ký được; thẻ mới Quên/Khó/Được/Dễ = 1/1/2/8 ngày; answer ghi log', actual: out });
}
try { integration(); } catch (e) { results.push({ id: 'integration', ok: false, what: 'tích hợp', source: PROJECT, expected: 'không lỗi', actual: String(e && e.stack || e) }); }

// ---------- Báo cáo ----------
const lines = fs.readFileSync(path.join(HERE, 'fsrs.js'), 'utf8').split('\n').length;
const pass = results.filter((r) => r.ok).length;
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.id.padEnd(24)} ${r.what}${r.ok ? '' : `\n      expected ${JSON.stringify(r.expected)}\n      actual   ${JSON.stringify(r.actual)}`}`);
console.log(`\n${pass}/${results.length} đạt · fsrs.js ${lines} dòng · Node ${process.version}`);
if (process.argv.includes('--luu')) fs.writeFileSync(path.join(HERE, 'harness-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), node: process.version, fsrsJsLines: lines, pass, total: results.length, results }, null, 2));
process.exitCode = pass === results.length ? 0 : 1;
