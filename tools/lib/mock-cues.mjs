/**
 * Mốc câu (`cues`) của băng nghe suy từ khoảng lặng (docs/luu-tru/ke-hoach-v3.md §C3; lệnh `mock cues` của tools/lib/mock.mjs).
 * Hàm thuần: không đọc đĩa, không nạp mã ứng dụng; nơi gọi đưa vào danh sách khoảng lặng (TA.dictation.silenceBoundaries) và
 * cấu trúc câu của băng (từ TA.exam.items).
 *
 *   speechSegments(silences, duration, opts)         → { segments: [{ start, end }], dropped }  đoạn tiếng giữa các khoảng lặng
 *   expectedCounts(parts, { skip })                  → { unit, question }  số đoạn tiếng cần có theo hai kiểu băng
 *   matchSegments(segments, parts, { skip })         → { ok, pattern, found, expected, cues }
 *   suggestThresholds(silences, duration, parts, …)  → [{ skip, value, from, to, count, pattern }]  ngưỡng cho số đoạn khớp
 *   finalCues(cues)                                  → [{ no, start }]  mốc ghi vào session.json (làm tròn 0,1 s, sớm hơn lúc nói CUE_PAD)
 *
 * Cấu trúc câu: parts = [{ part: '2', units: [{ no: 7, count: 1 }, …] }]. Một "đơn vị" là một màn của phòng thi (Part 1–2: một câu; Part
 * 3–4: ba câu của một đoạn hội thoại, bài nói), `no` là câu đầu của đơn vị (đúng chỗ TA.exam.listeningPlan đặt mốc), `count` là số câu.
 *
 * Quy tắc, không đoán bừa: số đoạn tiếng tìm được phải KHỚP CHÍNH XÁC số cần có thì mới có mốc; lệch thì không có mốc nào.
 *   - kiểu "unit": mỗi đơn vị một đoạn tiếng (Part 1–2 luôn thế: câu hỏi và ba lựa chọn đọc liền, rồi nghỉ 5 giây);
 *   - kiểu "question": mỗi CÂU một đoạn tiếng. Băng ETS Part 3–4 là thế: (đoạn hội thoại + câu 1) nghỉ 8 giây (câu 2) nghỉ 8 giây
 *     (câu 3) nghỉ 8 giây; mốc của đơn vị là đoạn tiếng đầu của nó;
 *   - skip: số đoạn tiếng hướng dẫn (Directions) đứng trước mỗi Part, bỏ qua (mặc định 0: không đoán băng có hướng dẫn hay không).
 */

export const MIN_SILENCE = 1.5; // giây: khoảng lặng ngắn nhất tách hai câu, hai đoạn (§C3)
export const MIN_SPEECH = 0.3;  // giây: đoạn tiếng ngắn hơn là tiếng lách cách, bỏ
export const CUE_PAD = 0.2;     // giây: mốc đặt sớm hơn lúc bắt đầu nói, để nghe lại không cụt chữ đầu

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Đoạn tiếng = phần băng nằm giữa hai khoảng lặng dài ≥ minSilence (khoảng lặng ở đầu, cuối băng không tạo đoạn). Đoạn ngắn hơn
 * minSpeech (tiếng lách cách giữa khoảng lặng) bị bỏ và đếm vào `dropped`.
 */
export function speechSegments(silences, duration, { minSilence = MIN_SILENCE, minSpeech = MIN_SPEECH } = {}) {
  const sil = (silences || []).filter((s) => s && s.end > s.start && s.end - s.start >= minSilence - 1e-9).slice().sort((a, b) => a.start - b.start);
  const segments = [];
  let dropped = 0, cursor = 0;
  const take = (a, b) => {
    if (b - a >= minSpeech - 1e-9) segments.push({ start: a, end: b });
    else if (b - a > 0.02) dropped += 1;
  };
  for (const s of sil) {
    if (s.start > cursor) take(cursor, s.start);
    cursor = Math.max(cursor, s.end);
  }
  if (duration > cursor) take(cursor, duration);
  return { segments, dropped };
}

/** Số đoạn tiếng cần có: unit (mỗi đơn vị một đoạn) và question (mỗi câu một đoạn), cộng `skip` đoạn hướng dẫn trước mỗi Part. */
export function expectedCounts(parts, { skip = 0 } = {}) {
  let unit = 0, question = 0;
  for (const p of parts) {
    unit += skip + p.units.length;
    question += skip + p.units.reduce((n, u) => n + u.count, 0);
  }
  return { unit, question };
}

/**
 * Gán đoạn tiếng cho từng đơn vị. Khớp kiểu "unit" thì mỗi đơn vị một đoạn; khớp kiểu "question" thì mỗi câu một đoạn và mốc là
 * đoạn đầu của đơn vị. Cả hai cùng khớp (băng chỉ Part 1–2) thì như nhau. Không khớp: { ok: false, found, expected }.
 * cues: [{ part, no, start, seg }] theo thứ tự băng (start: giây bắt đầu nói, chưa lùi CUE_PAD; seg: chỉ số đoạn tiếng của mốc).
 */
export function matchSegments(segments, parts, { skip = 0 } = {}) {
  const expected = expectedCounts(parts, { skip });
  const found = segments.length;
  const pattern = found === expected.unit ? 'unit' : found === expected.question ? 'question' : null;
  if (!pattern) return { ok: false, found, expected };
  const cues = [];
  let k = 0;
  for (const p of parts) {
    k += skip;
    for (const u of p.units) {
      cues.push({ part: p.part, no: u.no, start: segments[k].start, seg: k });
      k += pattern === 'question' ? u.count : 1;
    }
  }
  return { ok: true, pattern, found, expected, cues };
}

/** Mốc ghi vào session.json: lùi CUE_PAD giây, làm tròn 0,1 s, tăng dần chặt. */
export function finalCues(cues) {
  const out = [];
  for (const c of cues) {
    let start = Math.max(0, r1(c.start - CUE_PAD));
    if (out.length && start <= out[out.length - 1].start) start = r1(out[out.length - 1].start + 0.1);
    out.push({ no: c.no, start });
  }
  return out;
}

/**
 * Ngưỡng khoảng lặng cho số đoạn tiếng khớp (gợi ý khi lệch). `silences` phải là các khoảng lặng tìm ở ngưỡng THẤP `floor` (vd. 0,4 s):
 * lọc theo ngưỡng cao hơn suy ra từ đó (dưới `floor` thì không biết). Với mỗi số đoạn hướng dẫn trong `skips` (mặc định 0, 1), tìm khoảng ngưỡng cho số đoạn khớp
 * và lấy khoảng rộng nhất (ổn định nhất). → [{ skip, value (ngưỡng nên thử, làm tròn 0,1), from (không gồm), to (gồm), count, pattern }].
 */
export function suggestThresholds(silences, duration, parts, { skips = [0, 1], minSpeech = MIN_SPEECH, floor = 0.4 } = {}) {
  const sil = (silences || []).filter((s) => s && s.end > s.start);
  const durs = [...new Set(sil.map((s) => r2(s.end - s.start)))].sort((a, b) => a - b);
  if (!durs.length) return [];
  const countAt = (theta) => speechSegments(sil, duration, { minSilence: theta - 0.005, minSpeech }).segments.length;   // sai số làm tròn của r2
  const out = [];
  for (const skip of skips) {
    const exp = expectedCounts(parts, { skip });
    let best = null;
    // Trong (durs[j-1], durs[j]] số đoạn không đổi: thử mỗi khoảng, giữ khoảng khớp rộng nhất
    for (let j = 0; j < durs.length; j++) {
      const lo = j ? durs[j - 1] : Math.max(0, Math.min(floor, durs[0]) - 0.01), hi = durs[j];
      const count = countAt(hi);
      const pattern = count === exp.unit ? 'unit' : count === exp.question ? 'question' : null;
      if (!pattern) continue;
      if (!best || hi - lo > best.to - best.from) best = { skip, from: lo, to: hi, count, pattern };
    }
    if (best) {
      const mid = r1((best.from + best.to) / 2);
      out.push({ ...best, value: mid > best.from && mid <= best.to ? mid : best.to });
    }
  }
  return out;
}
