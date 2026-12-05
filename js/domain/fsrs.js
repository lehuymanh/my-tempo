/**
 * FSRS-6: lịch ôn mặc định của Nhịp (script cổ điển, 0 thư viện). Chuyển từ bản thử
 * docs/thu-nghiem/2026-09-25/fsrs/fsrs.js; 34 kiểm tra của bản thử chạy trong tools/tests/app-v2.test.mjs.
 *
 * Mô hình DSR: D (độ khó 1–10), S (độ ổn định, ngày: thời gian để R giảm từ 100% còn 90%),
 * R (xác suất nhớ lúc ôn). Công thức và 21 tham số mặc định theo wiki "The Algorithm"
 * (github.com/open-spaced-repetition/awesome-fsrs/wiki/The-Algorithm), đối chiếu py-fsrs 6.3.2 (MIT),
 * ts-fsrs 5.4.2 (MIT) và fsrs-rs 6.6.2 (BSD-3-Clause) mà Anki 26.09 dùng. Không chép mã: viết lại từ công thức.
 *
 * Đăng ký: TA.srs.register('fsrs', { label, schedule(srs, grade, today, opts) }) (nạp tệp này ngay sau
 * js/domain/srs.js). schedule trả về { ...srs, due, interval, reps, last, lapses, seen, introduced, stability,
 * difficulty }; giữ nguyên ease để có thể quay lại SM-2.
 * opts: { w, retention = 0.9, maxInterval = 36500, fuzz = false, seed, sm2Retention = 0.9 } (optsOf(settings) cho w, retention).
 * Ngày là chuỗi 'YYYY-MM-DD' giờ địa phương như phần còn lại của ứng dụng; t = số ngày giữa hai lần ôn.
 *
 * Thêm so với bản thử:
 *  - memory / sameDay: trạng thái nhớ sau một lượt (SM-2 xếp lịch nhưng S, D vẫn được theo dõi; học lại cùng ngày);
 *  - withMemory / recall / convertAll: thẻ cũ chưa có S, D được tính từ nhật ký ôn (nếu đủ) hoặc từ ease và khoảng SM-2;
 *  - TA.store.onMigrate(3, …): bản dữ liệu 3 chuyển mọi thẻ đã ôn sang FSRS, giữ nguyên ngày đến hạn;
 *  - historyOf theo loại thẻ (k) và bỏ lượt "Luyện thêm" (x).
 */
(function (TA) {
  'use strict';

  /** Tham số mặc định FSRS-6 (tối ưu trên ~10.000 bộ thẻ Anki), w[20] là độ dốc đường quên. */
  const W = Object.freeze([
    0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
    1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
  ]);
  const S_MIN = 0.001, S_MAX = 36500, DAY_MS = 86400000;
  const FUZZ = [[2.5, 7, 0.15], [7, 20, 0.1], [20, Infinity, 0.05]]; // [từ, đến, hệ số] như Anki
  const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

  /** 17 số (FSRS-4.5) hoặc 19 số (FSRS-5) → 21 số, cùng quy tắc với fsrs-rs check_and_fill_parameters. */
  function params(w) {
    if (!w || !w.length) return W;
    const p = Array.from(w, Number);
    if (p.length === 17) {
      p[4] += 2 * p[5]; p[5] = Math.log(3 * p[5] + 1) / 3; p[6] += 0.5;
      p.push(0, 0, 0, 0.5);
    } else if (p.length === 19) p.push(0, 0.5);
    if (p.length !== 21 || !p.every(Number.isFinite)) throw new Error('FSRS: cần 17, 19 hoặc 21 tham số hữu hạn');
    return p;
  }

  function curve(w) {
    const decay = -w[20];
    return { decay, factor: Math.pow(0.9, 1 / decay) - 1 };
  }
  /** R(t, S) = (1 + factor·t/S)^(−w20), factor chọn để R(S, S) = 0,9. */
  function retrievability(t, s, w = W) {
    const { decay, factor } = curve(w);
    return Math.pow(1 + (factor * Math.max(0, t)) / s, decay);
  }
  /** Số ngày (chưa làm tròn) để R giảm tới r: I = S/factor·(r^(1/decay) − 1); I = S khi r = 0,9. */
  function intervalRaw(s, r = 0.9, w = W) {
    const { decay, factor } = curve(w);
    return (s / factor) * (Math.pow(r, 1 / decay) - 1);
  }
  const nextInterval = (s, r = 0.9, w = W, maxIvl = S_MAX) => clamp(Math.round(intervalRaw(s, r, w)), 1, maxIvl);

  // ---------- Độ ổn định và độ khó ----------
  const initS = (g, w = W) => clamp(w[g - 1], S_MIN, S_MAX);
  const initDRaw = (g, w = W) => w[4] - Math.exp(w[5] * (g - 1)) + 1;
  const initD = (g, w = W) => clamp(initDRaw(g, w), 1, 10);
  /** D' = w7·D0(Dễ) + (1 − w7)·(D + ΔD·(10 − D)/9), với ΔD = −w6·(G − 3): giảm dần khi D gần 10. */
  function nextD(d, g, w = W) {
    const delta = -w[6] * (g - 3);
    return clamp(w[7] * initDRaw(4, w) + (1 - w[7]) * (d + (delta * (10 - d)) / 9), 1, 10);
  }
  /** Nhớ được (Khó/Được/Dễ): S' = S·(1 + e^w8·(11 − D)·S^(−w9)·(e^(w10·(1 − R)) − 1)·w15[Khó]·w16[Dễ]). */
  function recallS(d, s, r, g, w = W) {
    const hard = g === 2 ? w[15] : 1, easy = g === 4 ? w[16] : 1;
    const inc = Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9]) * (Math.exp((1 - r) * w[10]) - 1) * hard * easy;
    return clamp(s * (1 + inc), S_MIN, S_MAX);
  }
  /** Quên, công thức dài hạn: S'f = w11·D^(−w12)·((S + 1)^w13 − 1)·e^(w14·(1 − R)). */
  const forgetLong = (d, s, r, w = W) =>
    w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1) * Math.exp((1 - r) * w[14]);
  /** Quên: không lớn hơn S/e^(w17·w18) (FSRS-6), không nhỏ hơn S_MIN. */
  const forgetS = (d, s, r, w = W) => clamp(Math.min(forgetLong(d, s, r, w), s / Math.exp(w[17] * w[18])), S_MIN, S_MAX);
  /** Ôn lại trong cùng ngày (t = 0): S' = S·e^(w17·(G − 3 + w18))·S^(−w19); Khó/Được/Dễ không làm S giảm. */
  function shortS(s, g, w = W) {
    let inc = Math.exp(w[17] * (g - 3 + w[18])) * Math.pow(s, -w[19]);
    if (g >= 2) inc = Math.max(inc, 1);
    return clamp(s * inc, S_MIN, S_MAX);
  }

  /**
   * Trạng thái nhớ sau một lượt chấm g (1 Quên, 2 Khó, 3 Được, 4 Dễ).
   * state = null: thẻ mới. t = số ngày nguyên từ lần ôn trước (0 = cùng ngày).
   */
  function nextState(state, t, g, w = W) {
    if (!(g >= 1 && g <= 4)) throw new Error(`FSRS: điểm không hợp lệ ${g}`);
    if (!state) return { stability: initS(g, w), difficulty: initD(g, w) };
    const s = clamp(state.stability, S_MIN, S_MAX), d = clamp(state.difficulty, 1, 10);
    const r = retrievability(t, s, w);
    const stability = t === 0 ? shortS(s, g, w) : g === 1 ? forgetS(d, s, r, w) : recallS(d, s, r, g, w);
    return { stability, difficulty: nextD(d, g, w) };
  }

  /**
   * Thẻ SM-2 không đủ lịch sử (cách Anki làm, fsrs-rs memory_state_from_sm2): chọn S để R(khoảng, S) = r
   * (r mặc định 0,9 = "Historical retention" của Anki), rồi chọn D để lần "Được" đúng hạn nhân S với đúng hệ số dễ.
   */
  function fromSm2(ease, interval, r = 0.9, w = W) {
    const { decay, factor } = curve(w);
    const s = (Math.max(interval, S_MIN) * factor) / (Math.pow(r, 1 / decay) - 1);
    const d = 11 - (ease - 1) / (Math.exp(w[8]) * Math.pow(s, -w[9]) * Math.expm1((1 - r) * w[10]));
    if (!Number.isFinite(s) || !Number.isFinite(d)) throw new Error('FSRS: không đổi được từ SM-2');
    return { stability: s, difficulty: clamp(d, 1, 10) };
  }

  // ---------- Lịch sử ôn ----------
  const util = () => TA.util;
  /**
   * Lịch sử một thẻ từ state.reviewLog ({ t, c, g, r, k?, x? }), cũ → mới: [{ date, grade, first }].
   * kind: 'main' (mặc định, lượt không có k) hoặc loại thẻ thêm. Lượt học lại (r = 1) chỉ tính khi cùng ngày
   * có lượt chính (Quên rồi ôn lại trong lượt); lượt "Luyện thêm" (x = 1, hoặc ở ngày không có lượt chính)
   * bị bỏ, như Anki bỏ ôn trong bộ lọc không xếp lịch.
   */
  function historyOf(log, cardId, kind = 'main') {
    const k = kind || 'main';
    const days = new Set(), out = [];
    const mine = (log || []).filter((x) => x && x.c === cardId && (x.k || 'main') === k && !x.x);
    for (const e of mine.sort((a, b) => a.t - b.t)) {
      const date = util().toISO(new Date(e.t));
      if (!e.r) days.add(date);
      else if (!days.has(date)) continue;
      out.push({ date, grade: e.g, first: !e.r && !e.p });
    }
    return out;
  }
  /** Phát lại lịch sử [{ date, grade }] từ start (null = thẻ mới) → { stability, difficulty, last, n }. */
  function replay(history, w = W, start = null) {
    let state = start ? { stability: start.stability, difficulty: start.difficulty } : null;
    let last = start ? start.last : null;
    for (const h of history) {
      const t = last ? Math.max(0, util().diffDays(last, h.date)) : 0;
      state = nextState(state, t, h.grade, w);
      last = h.date;
    }
    return state && { ...state, last, n: history.length };
  }
  /**
   * Chuyển một thẻ sang FSRS, giữ nguyên ngày đến hạn (như Anki khi tắt "Reschedule cards on change"):
   * lịch sử đủ từ lượt đầu → phát lại; thiếu → suy ra từ ease/interval SM-2 hiện tại; thẻ mới → null.
   * card: { id, srs, kind? }.
   */
  function migrate(card, log = [], opts = {}) {
    const w = params(opts.w), s = card.srs || {};
    if (!s.last) return null;
    const h = historyOf(log, card.id, card.kind);
    const full = h.length && h[0].first && h[h.length - 1].date === s.last;
    const st = full ? replay(h, w) : { ...fromSm2(s.ease || 2.5, Math.max(1, s.interval || 1), opts.sm2Retention || 0.9, w), last: s.last };
    return { stability: st.stability, difficulty: st.difficulty, from: full ? 'log' : 'sm2' };
  }

  // ---------- Xáo trộn khoảng ôn (fuzz) ----------
  /** Khoảng [min, max] để xáo khoảng ivl (≥ 3 ngày) như Anki/ts-fsrs, không sớm hơn elapsed + 1. */
  function fuzzRange(ivl, elapsed = 0, maxIvl = S_MAX) {
    let delta = 1;
    for (const [a, b, f] of FUZZ) delta += f * Math.max(Math.min(ivl, b) - a, 0);
    const iv = Math.min(ivl, maxIvl);
    let lo = Math.max(2, Math.round(iv - delta));
    const hi = Math.min(Math.round(iv + delta), maxIvl);
    if (iv > elapsed) lo = Math.max(lo, elapsed + 1);
    return { min: Math.min(lo, hi), max: hi };
  }
  /** Số ngẫu nhiên tất định theo khoá (FNV-1a + mulberry32): xem trước 4 nút và lúc chấm cho cùng kết quả. */
  function seeded(key) {
    let h = 2166136261;
    for (const ch of String(key)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }
  function fuzz(ivl, elapsed, maxIvl, u) {
    if (ivl < 2.5) return ivl;
    const { min, max } = fuzzRange(ivl, elapsed, maxIvl);
    return Math.floor(u * (max - min + 1) + min);
  }

  // ---------- Bộ xếp lịch cho TA.srs ----------
  const round4 = (x) => Math.round(x * 1e4) / 1e4;
  const hasMemory = (s) => !!s && Number.isFinite(s.stability) && Number.isFinite(s.difficulty);
  /**
   * Lên lịch một lượt chấm. Thẻ SM-2 cũ (chưa có stability) được đổi bằng fromSm2 ngay lượt đầu dùng FSRS.
   * Khoảng ôn luôn ≥ 1 ngày: phần "Quên → ôn lại trong lượt" do js/features/review.js lo (successive relearning).
   */
  function schedule(srs, grade, today, opts = {}) {
    const w = params(opts.w), U = util();
    const r = opts.retention || 0.9, maxIvl = opts.maxInterval || S_MAX;
    const s0 = srs || {};
    const isNew = !s0.last;
    let state = null, t = 0;
    if (!isNew) {
      t = Math.max(0, U.diffDays(s0.last, today));
      state = hasMemory(s0)
        ? { stability: s0.stability, difficulty: s0.difficulty }
        : fromSm2(s0.ease || 2.5, Math.max(1, s0.interval || 1), opts.sm2Retention || 0.9, w);
    }
    const next = nextState(state, t, grade, w);
    let interval = nextInterval(next.stability, r, w, maxIvl);
    if (opts.fuzz) interval = fuzz(interval, t, maxIvl, seeded(`${opts.seed || ''}|${today}|${s0.seen || 0}`));
    return {
      ...s0,
      stability: round4(next.stability), difficulty: round4(next.difficulty),
      reps: grade === 1 ? 0 : (s0.reps || 0) + 1,
      lapses: (s0.lapses || 0) + (grade === 1 && !isNew && t > 0 ? 1 : 0), // quên lại trong cùng ngày không tính thêm
      interval, due: U.addDays(today, interval), last: today,
      seen: (s0.seen || 1) + 1, introduced: s0.introduced || today,
    };
  }

  /** R hiện tại của thẻ (null nếu chưa có trạng thái FSRS). */
  function cardRetrievability(srs, today, w = W) {
    if (!srs || !srs.last || !Number.isFinite(srs.stability)) return null;
    return retrievability(Math.max(0, util().diffDays(srs.last, today)), srs.stability, w);
  }

  // ---------- Dùng trong ứng dụng ----------
  /** Tham số từ cài đặt: { w (21 số hoặc mặc định), retention (0,7–0,99; mặc định 0,9) }. Tham số hỏng → mặc định. */
  function optsOf(settings) {
    const f = (settings && settings.fsrs) || {};
    let w = W;
    if (Array.isArray(f.weights) && f.weights.length) {
      try { w = params(f.weights); } catch { w = W; }
    }
    const r = Number(f.retention);
    return { w, retention: r >= 0.7 && r <= 0.99 ? r : 0.9 };
  }

  /** Trạng thái nhớ { stability, difficulty } sau một lượt đã xếp lịch (dùng khi thuật toán xếp lịch là SM-2). */
  function memory(srs, grade, today, opts = {}) {
    const w = params(opts.w), s0 = srs || {};
    let state = null, t = 0;
    if (s0.last) {
      t = Math.max(0, util().diffDays(s0.last, today));
      state = hasMemory(s0) ? s0 : fromSm2(s0.ease || 2.5, Math.max(1, s0.interval || 1), opts.sm2Retention || 0.9, w);
    }
    const n = nextState(state && { stability: state.stability, difficulty: state.difficulty }, t, grade, w);
    return { stability: round4(n.stability), difficulty: round4(n.difficulty) };
  }

  /** Trạng thái nhớ sau lượt học lại cùng ngày (t = 0) với thẻ đã có S, D; không có thì {}. */
  function sameDay(srs, grade, opts = {}) {
    if (!hasMemory(srs)) return {};
    const n = nextState({ stability: srs.stability, difficulty: srs.difficulty }, 0, grade, params(opts.w));
    return { stability: round4(n.stability), difficulty: round4(n.difficulty) };
  }

  /**
   * Lịch của thẻ kèm S, D: có sẵn thì giữ nguyên; thẻ đã ôn mà chưa có thì tính từ nhật ký (đủ từ lượt đầu)
   * hoặc từ ease và khoảng SM-2. Không sửa state. ref: { id, kind?, srs }.
   */
  function withMemory(state, ref) {
    const s = ref && ref.srs;
    if (!s || !s.last || hasMemory(s)) return s;
    try {
      const m = migrate({ id: ref.id, kind: ref.kind, srs: s }, (state && state.reviewLog) || [], optsOf(state && state.settings));
      return m ? { ...s, stability: m.stability, difficulty: m.difficulty } : s;
    } catch {
      return s;
    }
  }

  /** Khả năng nhớ (0–1) của thẻ vào ngày today; null khi thẻ chưa ôn. */
  function recall(state, ref, today) {
    const s = withMemory(state, ref);
    if (!hasMemory(s)) return null;
    return retrievability(Math.max(0, util().diffDays(s.last, today)), s.stability, optsOf(state && state.settings).w);
  }

  /**
   * Ghi S, D cho mọi thẻ đã ôn mà chưa có (thẻ chính và thẻ thêm), giữ nguyên ngày đến hạn.
   * Dùng khi nâng dữ liệu lên bản 3 và khi người học chọn lại FSRS. Trả về { log, sm2 } (số thẻ theo cách tính).
   */
  function convertAll(state) {
    const done = { log: 0, sm2: 0 };
    if (!state || !Array.isArray(state.vocab)) return done;
    const log = Array.isArray(state.reviewLog) ? state.reviewLog : [];
    const opts = optsOf(state.settings);
    const one = (id, kind, s) => {
      if (!s || typeof s !== 'object' || !s.last || hasMemory(s)) return;
      try {
        const m = migrate({ id, kind, srs: s }, log, opts);
        if (!m) return;
        s.stability = round4(m.stability);
        s.difficulty = round4(m.difficulty);
        done[m.from] += 1;
      } catch { /* dữ liệu hỏng: để lượt ôn sau tự đổi bằng fromSm2 */ }
    };
    for (const c of state.vocab) {
      if (!c || typeof c !== 'object') continue;
      one(c.id, 'main', c.srs);
      if (c.cards && typeof c.cards === 'object') for (const [k, s] of Object.entries(c.cards)) one(c.id, k, s);
    }
    return done;
  }

  TA.fsrs = {
    W, S_MIN, S_MAX, DAY_MS, params, retrievability, intervalRaw, nextInterval, initS, initD, nextD, recallS,
    forgetLong, forgetS, shortS, nextState, fromSm2, historyOf, replay, migrate, fuzzRange, seeded, fuzz,
    schedule, cardRetrievability,
    optsOf, memory, sameDay, withMemory, recall, convertAll, hasMemory,
  };
  if (TA.srs && typeof TA.srs.register === 'function') {
    TA.srs.register('fsrs', { label: 'FSRS-6', schedule });
  }
  // Bản dữ liệu 3: mọi thẻ đã ôn có S, D (từ nhật ký nếu đủ); ngày đến hạn không đổi
  if (TA.store && typeof TA.store.onMigrate === 'function') {
    TA.store.onMigrate(3, (s) => { convertAll(s); return s; });
  }
})(window.TA);
