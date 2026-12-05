/**
 * Đối chiếu hai lần đọc cho ảnh (scan, ảnh chụp): chữ OCR Windows (có toạ độ từng từ) so với bản AI chép.
 * Không phụ thuộc thư viện. Chuyển từ bản thử docs/thu-nghiem/2026-09-25/boc-tach/reconcile.mjs (đã đo trên máy này).
 *
 *   reconcile(ocr, chữAI) → { flags: [{ sev: 'HIGH' | 'MEDIUM' | 'LOW', type, line?, ai?, ocr?, box? }], stats }
 *     ocr: { width, height, textAngle, lines: [{ text, words: [{ t, x, y, w, h }] }] }   (JSON của lệnh render)
 *     box: [x, y, rộng, cao] theo điểm ảnh của ảnh trang, để cắt đúng vùng cho người duyệt.
 *
 * Dòng chữ: mỗi dòng AI chép được gióng (theo từ) vào dãy từ OCR; phần không khớp được tách và tìm lại (OCR hay đẩy
 * phần sau chỗ trống ra sau các lựa chọn, đọc lưới lựa chọn và cột bảng riêng). Hàng bảng ("| a | b |"): mỗi ô được
 * tìm trong đúng dải hàng và cột của nó (bắt giá trị bị dời sang hàng khác).
 * Mức: số hoặc chữ cái đáp án khác → HIGH; từ tiếng Anh khác 1–2 chữ → MEDIUM; còn lại LOW.
 * OCR chỉ có tiếng Anh: chữ Việt và phiên âm không bao giờ bị báo (cần lần đọc thứ hai hoặc người duyệt).
 * Ảnh quá mờ (OCR tự mâu thuẫn): chỉ giữ cờ số/chữ cái, cả trang được đánh dấu "cần đọc lần hai và người xem".
 */

const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036F]/g, '').replace(/[đĐ]/g, 'd');
const tok = (s) => fold(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const VN = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const IPA = /[ˈˌːəɪʊʃʒθðŋæɑɔɜʌ/]/;
const blind = (w) => VN.test(w) || IPA.test(w);

function lev(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[b.length];
}
// Không bao giờ ghép hai số khác nhau (thà bỏ qua rồi tìm lại)
const sub = (x, y) => (x === y ? 0 : /\d/.test(x) && /\d/.test(y) ? 2.5 : lev(x, y) <= 1 && Math.min(x.length, y.length) >= 4 ? 0.6 : 1);

/** Gióng bán toàn cục các từ AI (q) vào các từ OCR (t): cặp [chỉ số q, chỉ số t | -1] và chi phí. */
function align(q, t) {
  const n = q.length, m = t.length, D = [new Float64Array(m + 1)];
  for (let i = 1; i <= n; i++) {
    D[i] = new Float64Array(m + 1);
    D[i][0] = i;
    for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + sub(q[i - 1], t[j - 1].t));
  }
  let j = 0;
  for (let k = 1; k <= m; k++) if (D[n][k] < D[n][j]) j = k;
  const cost = D[n][j], pairs = [];
  for (let i = n; i > 0;) {
    if (j > 0 && D[i][j] === D[i - 1][j - 1] + sub(q[i - 1], t[j - 1].t)) { pairs.unshift([i - 1, j - 1]); i--; j--; }
    else if (D[i][j] === D[i - 1][j] + 1) { pairs.unshift([i - 1, -1]); i--; }
    else j--;
  }
  return { pairs, cost };
}

const box = (ws) => {
  const x = Math.min(...ws.map((w) => w.x)), y = Math.min(...ws.map((w) => w.y));
  return [Math.round(x), Math.round(y), Math.round(Math.max(...ws.map((w) => w.x + w.w)) - x), Math.round(Math.max(...ws.map((w) => w.y + w.h)) - y)];
};

function diff(aiWord, o, line) {
  const a = tok(aiWord);
  const numeric = /\d/.test(a + o.t) || (/^[a-d]$/.test(a) && /^[a-z]$/.test(o.t));
  const shape = (s) => s.replace(/[li]/g, '1').replace(/o/g, '0').replace(/s/g, '5').replace(/z/g, '2'); // nhầm lẫn kinh điển của OCR
  if (shape(o.t) === shape(a)) return { sev: 'LOW', type: 'OCR nhầm 1/l, 0/o', line, ai: aiWord, ocr: o.raw, box: box([o]) };
  const sev = numeric ? 'HIGH' : lev(a, o.t) <= 2 && /^[a-z]+$/i.test(o.raw.replace(/[.,;:!?()"“”']/g, '')) ? 'MEDIUM' : 'LOW';
  return { sev, type: numeric ? 'số hoặc chữ cái khác OCR' : 'từ khác OCR', line, ai: aiWord, ocr: o.raw, box: box([o]) };
}

export function reconcile(ocr, aiText) {
  const lines = Array.isArray(ocr && ocr.lines) ? ocr.lines : [];
  // Xoay tâm từ theo góc chữ OCR đo được (chọn dấu sao cho các từ của một dòng OCR cùng toạ độ y)
  const rot = (s) => {
    const th = (s * (ocr.textAngle || 0) * Math.PI) / 180, C = Math.cos(th), S = Math.sin(th);
    return lines.flatMap((l, li) => (l.words || []).map((w) => {
      const cx = w.x + w.w / 2, cy = w.y + w.h / 2;
      return { ...w, t: tok(w.t), raw: w.t, li, rx: cx * C - cy * S - w.w / 2, cy: cx * S + cy * C };
    })).filter((w) => w.t);
  };
  const spread = (ws) => ws.reduce((a, w) => { const same = ws.filter((v) => v.li === w.li); return a + Math.abs(w.cy - same.reduce((s, v) => s + v.cy, 0) / same.length); }, 0);
  const T = [rot(1), rot(-1)].sort((a, b) => spread(a) - spread(b))[0];
  const H = T.map((w) => w.h).sort((a, b) => a - b)[T.length >> 1] || 20; // chiều cao từ (trung vị)
  const used = new Set(), flags = [], stats = { textLines: 0, tableRows: 0 }, rows = [], agree = [0, 0];

  for (const [n, raw] of String(aiText || '').split(/\r?\n/).entries()) {
    if (/^\s*\|/.test(raw)) {
      if (/^\s*\|?\s*:?-{3,}/.test(raw)) continue; // dòng kẻ của bảng Markdown
      rows.push([raw.split('|').slice(1, -1).map((c) => c.trim().split(/\s+/).filter((w) => tok(w))), n + 1]);
      continue;
    }
    const words = raw.split(/\s+/).filter((w) => tok(w)), q = words.map(tok);
    if (!q.length || (q.length < 2 && !/\d/.test(q[0]))) continue;
    stats.textLines++;
    let todo = [q.map((_, i) => i)];
    for (let pass = 0; pass < 4 && todo.length; pass++) {
      const next = [];
      for (const idx of todo) {
        const { pairs, cost } = align(idx.map((i) => q[i]), T);
        const exact = pairs.filter(([a, b]) => b >= 0 && T[b].t === q[idx[a]]).length;
        // Từ nội dung ghép với một từ không liên quan: sai chỗ (trừ khi dòng dài, khi đó là thay đổi thật)
        const hard = pairs.filter(([a, b]) => b >= 0 && q[idx[a]].length >= 3 && T[b].t.length >= 3 && lev(q[idx[a]], T[b].t) > 2).length;
        if (cost > Math.max(0.6, idx.length * 0.35) || !exact || hard > Math.floor(idx.length / 7)) {
          if (pass === 3 || idx.length < 2) next.push(idx); else next.push(idx.slice(0, idx.length >> 1), idx.slice(idx.length >> 1));
          continue;
        }
        let miss = [];
        for (const [a, b] of pairs) {
          const i = idx[a];
          if (b < 0) { miss.push(i); continue; }
          if (miss.length) { next.push(miss); miss = []; }
          used.add(b);
          if (/^[a-z]{3,}$/.test(q[i]) && !blind(words[i])) { agree[1]++; if (T[b].t === q[i]) agree[0]++; }
          if (T[b].t !== q[i] && !blind(words[i])) flags.push(diff(words[i], T[b], n + 1));
        }
        if (miss.length) next.push(miss);
      }
      todo = next.filter((x) => x.length);
    }
    for (const idx of todo) {
      const ws = idx.map((i) => words[i]).filter((w) => !blind(w) && (tok(w).length >= 3 || /\d/.test(w)));
      if (ws.length) flags.push({ sev: ws.some((w) => /\d/.test(w) || tok(w).length >= 4) ? 'MEDIUM' : 'LOW', type: 'chữ trong bản chép không thấy trong OCR', line: n + 1, ai: ws.join(' ') });
    }
  }

  // ---- Bảng: dải cột học từ các từ OCR thấy đúng một lần, rồi kiểm từng ô trong đúng hàng VÀ cột của nó
  const uniq = (t) => { const c = T.filter((w) => w.t === t); return c.length === 1 ? c[0] : null; };
  const med = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
  // Dải hàng: neo vào từ đặc trưng nhất (≥ 5 chữ, OCR thấy đúng một lần) của hàng
  const R = rows.map(([cells, line]) => ({ cells, line, a: cells.flat().filter((w) => !blind(w)).map(tok).filter((t) => t.length >= 5).map(uniq).find(Boolean) }));
  stats.tableRows = R.length;
  stats.tableRowsLocated = R.filter((r) => r.a).length; // hàng không định vị được để AI/người xem
  const inRowOf = (r) => (o) => o.cy - r.a.cy > -0.8 * H && o.cy - r.a.cy < 2.5 * H;
  const left = [];
  for (let c = 0; c < Math.max(0, ...R.map((r) => r.cells.length)); c++) {
    const prev = left.slice(0, c).reverse().find((x) => x != null) ?? -Infinity;
    const xs = R.filter((r) => r.a && r.cells[c] && r.cells[c][0] && !blind(r.cells[c][0]))
      .map((r) => T.filter((o) => o.t === tok(r.cells[c][0]) && inRowOf(r)(o) && o.rx > prev + H).sort((a, b) => a.rx - b.rx)[0]).filter(Boolean).map((o) => o.rx);
    left[c] = xs.length ? med(xs) - H : null;
  }
  const inCol = (o, c) => (left[c] == null || o.rx >= left[c]) && (left.slice(c + 1).find((x) => x != null) ?? Infinity) > o.rx;
  const cellFlags = [];
  let cellsChecked = 0;
  for (const { cells, line, a } of R) {
    if (!a) continue;
    const inRow = inRowOf({ a });
    cells.forEach((cell, c) => cell.forEach((w) => {
      if (blind(w)) return;
      cellsChecked++;
      const hits = T.filter((o) => o.t === tok(w) && inRow(o) && inCol(o, c));
      if (hits.length) { hits.forEach((o) => used.add(T.indexOf(o))); return; }
      const near = T.filter((o) => inRow(o) && inCol(o, c) && o.t !== tok(w) && (sub(tok(w), o.t) < 1 || (/\d/.test(w) && /\d/.test(o.t))))[0];
      if (near) { used.add(T.indexOf(near)); flags.push(diff(w, near, line)); return; }
      const elsewhere = T.find((o) => o.t === tok(w) && inRow(o));
      const sev = tok(w).length <= 2 && !/\d/.test(w) ? 'LOW' : elsewhere ? 'MEDIUM' : 'HIGH';
      const f = { sev, type: elsewhere ? 'ô bảng nằm ở cột khác của hàng này' : 'ô bảng không thấy trong hàng của nó', line, ai: w, ocr: elsewhere ? elsewhere.raw : undefined, box: elsewhere ? box([elsewhere]) : undefined };
      flags.push(f);
      cellFlags.push(f);
    }));
  }
  // Nhiều ô lệch hàng/cột (phối cảnh, trang cong): hình học bảng không tin được
  if (cellsChecked && cellFlags.length / cellsChecked > 0.2) {
    for (const f of cellFlags) f.sev = 'LOW';
    flags.unshift({ sev: 'MEDIUM', type: `hình học bảng trên ảnh không tin được (${cellFlags.length}/${cellsChecked} ô lệch hàng/cột): kiểm bảng bằng lần đọc thứ hai hoặc bằng mắt` });
  }
  // Từ OCR đọc được mà không dòng nào của AI nhận: AI có thể đã bỏ sót ("(D) during" bị bỏ là MEDIUM)
  const byLine = new Map();
  T.forEach((w, i) => { if (!used.has(i) && /^[\x20-\x7e]+$/.test(w.raw)) byLine.set(w.li, [...(byLine.get(w.li) || []), w]); });
  for (const ws of byLine.values()) {
    const text = ws.map((w) => w.raw).join(' ');
    if (/^\([A-D]\)\s*\S/.test(text)) flags.push({ sev: 'MEDIUM', type: 'dòng lựa chọn OCR thấy mà bản chép thiếu', ocr: text, box: box(ws) });
    else if (ws.filter((w) => w.t.length >= 3 || /\d/.test(w.t)).length >= 2 && ws.some((w) => w.t.length >= 4 || /\d/.test(w.t))) {
      flags.push({ sev: 'LOW', type: 'chữ OCR thấy mà bản chép không có (bỏ sót, hoặc OCR nhiễu)', ocr: text, box: box(ws) });
    }
  }
  // Nhân chứng yếu (ảnh mờ): OCR tự mâu thuẫn quá nhiều để kết luận AI đổi từ. Chỉ giữ cờ số/chữ cái,
  // hạ mức phần còn lại, và chuyển cả trang cho lần đọc thứ hai / người xem
  const rate = agree[1] ? agree[0] / agree[1] : 0;
  const aiWords = String(aiText || '').split(/\s+/).filter((w) => /^[a-z]{3,}$/i.test(w)).length;
  const weak = agree[1] < 20 ? T.length < aiWords * 0.5 : rate < 0.95; // đo được: scan sạch 100%, ảnh điện thoại 91,7%
  if (weak) {
    for (const f of flags) if (!/số hoặc chữ cái/.test(f.type)) f.sev = 'LOW';
    flags.unshift({ sev: 'MEDIUM', type: `OCR làm chứng yếu (khớp ${(rate * 100).toFixed(0)}% trên ${agree[1]} từ tiếng Anh, OCR thấy ${T.length} từ): trang này cần lần đọc thứ hai và người học xem` });
  }
  return { flags, stats: { ...stats, ocrWords: T.length, ocrWordsMatched: used.size, englishAgreement: +rate.toFixed(3), weakWitness: weak } };
}
