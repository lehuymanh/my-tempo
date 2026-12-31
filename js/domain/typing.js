/** Ô gõ thông minh (hàm thuần): chấm chữ người học gõ, tô chỗ lệch, gợi ý Teach Me. */
(function (TA) {
  'use strict';

  const VN_MARKS = /[\u0300\u0301\u0302\u0303\u0306\u0309\u031B\u0323]/;
  const strip = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').replace(/đ/g, 'd');
  /** NFC, gộp khoảng trắng, chữ thường, nháy cong thành thẳng. */
  const clean = (s) => String(s ?? '').normalize('NFC').replace(/[‘’ʼ`´\u2032\uFF07]/g, "'")
    .replace(/\s+/g, ' ').trim().toLowerCase();
  const toAmerican = (s) => {
    const map = TA.dictation?.BRIT_AM || {};
    return s.replace(/[^\s-]+/g, (w) => (Object.hasOwn(map, w) ? map[w] : w));
  };
  /** Chuẩn hoá để so: làm sạch rồi đổi chính tả Anh về Mỹ. */
  const normalize = (s) => toAmerican(clean(s));

  /** Chữ gõ có dấu tiếng Việt không nằm trong đáp án (bộ gõ đang bật). */
  function hasVietnameseMark(typed, answer) {
    const own = new Set(clean(answer));
    return [...clean(typed)].some((c) => !own.has(c) && (c === 'đ' || VN_MARKS.test(c.normalize('NFD'))));
  }

  /** Gõ thiếu dấu của đáp án (resume cho résumé). */
  function dropsMarks(t, a) {
    const x = [...t], y = [...a];
    return x.length === y.length && x.every((c, i) => c === y[i] || c === strip(y[i]));
  }
  /** Chiều ngược (résumé cho resume): chỉ nhận khi lõi có đúng từ có dấu ấy, để không nhận nhầm Telex. */
  const accentedWord = (t, a) => strip(t) === a && !!TA.dict?.isLoaded() && TA.dict.entryOf(t)?.key === t;

  const inCore = (w) => !!TA.dict?.isLoaded() && !!TA.dict.entryOf(w);

  /**
   * Danh sách thao tác để tô màu: [{ op: 'keep'|'del'|'ins', text }] (del: chữ gõ thừa, ins: chữ còn thiếu).
   * mask: chữ còn thiếu thành '·' (lần gõ gần đúng đầu tiên chưa được lộ đáp án).
   */
  function diff(typed, answer, { mask = false } = {}) {
    const a = [...clean(typed)], b = [...clean(answer)];
    const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
    const out = [];
    const push = (op, c) => {
      const last = out[out.length - 1];
      const text = mask && op === 'ins' ? '·' : c;
      if (last && last.op === op) last.text += text; else out.push({ op, text });
    };
    for (let i = 0, j = 0; i < a.length || j < b.length;) {
      if (i < a.length && j < b.length && a[i] === b[j]) { push('keep', a[i]); i++; j++; }
      else if (i < a.length && (j >= b.length || L[i + 1][j] >= L[i][j + 1])) push('del', a[i++]);
      else push('ins', b[j++]);
    }
    return out;
  }

  /** Gợi ý Teach Me: nấc 1 `a······`, nấc 2 (nửa đầu) `addr···`; giữ khoảng trắng, gạch nối. */
  function teachHint(answer, step) {
    const chars = [...String(answer ?? '').normalize('NFC').trim()];
    if (!(step >= 1)) return '';
    const total = chars.filter((c) => /[\p{L}\p{N}]/u.test(c)).length;
    let left = step === 1 ? 1 : Math.ceil(total / 2);
    return chars.map((c) => (!/[\p{L}\p{N}]/u.test(c) ? c : left-- > 0 ? c : '·')).join('');
  }

  const allowed = (n) => (n < 5 ? 0 : n < 9 ? 1 : 2);

  /**
   * Chấm một lần gõ → { result, score, retry, diff? }.
   * result: 'trong' | 'dung' | 'bo-go' | 'sai-dang' | 'sai' | 'gan'. score: 1–3, null khi chưa chốt điểm.
   * retry: còn được gõ lại. diff: chỉ có ở 'gan' (lần đầu đã che chữ thiếu).
   * matched: cách viết gần chữ đã gõ nhất, có ở 'gan' và 'sai'.
   * forms: mảng dạng biến đổi (hoặc kết quả TA.dict.formsOf); variants: cách viết khác cũng đúng;
   * isRealWord(word): từ tiếng Anh có thật; tries: số lần đã thử hoặc đã xem gợi ý Teach Me.
   */
  function judge(typed, answer, { forms, variants = [], isRealWord = inCore, tries = 0 } = {}) {
    const raw = clean(typed);
    if (!raw) return { result: 'trong', score: null, retry: true };
    const key = clean(answer);
    const t = toAmerican(raw);
    const targets = [key, ...[].concat(variants).map(clean).filter(Boolean)];
    const right = targets.some((x) => t === toAmerican(x) || dropsMarks(t, toAmerican(x)) || accentedWord(raw, x));
    if (right) return { result: 'dung', score: tries > 0 ? 2 : 3, retry: false };
    if (hasVietnameseMark(raw, key)) return { result: 'bo-go', score: null, retry: true };

    const second = (result, extra) => ({ result, score: tries > 0 ? 1 : null, retry: !(tries > 0), ...extra });
    const list = forms ?? (TA.dict?.isLoaded() ? TA.dict.formsOf(key) : null);
    if ([].concat(list?.all ?? list ?? []).some((f) => normalize(f) === t)) return second('sai-dang');

    // So cả dạng Mỹ lẫn dạng gốc: gõ lệch một chữ của "realise" không bị tính thêm lỗi s/z
    let best = { d: Infinity, x: key };
    for (const x of targets) {
      for (const [p, q] of [[t, toAmerican(x)], [raw, x]]) {
        const d = TA.dictation.osa(p, q);
        if (d < best.d) best = { d, x };
      }
    }
    const wrong = { result: 'sai', score: 1, retry: false, matched: best.x };
    // SKIP: cặp đã loại khỏi bảng Anh–Mỹ vì là từ khác (tonne, gage…), lõi không có đủ
    if (TA.britAm?.SKIP.includes(raw) || isRealWord(raw)) return wrong;
    if (best.d <= allowed([...best.x].length)) return second('gan', { matched: best.x, diff: diff(raw, best.x, { mask: !(tries > 0) }) });
    return wrong;
  }

  TA.typing = { judge, normalize, diff, teachHint, hasVietnameseMark };
})(window.TA);
