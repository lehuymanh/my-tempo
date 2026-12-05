// Two-reading reconciliation for scans (prototype): Windows OCR words (with boxes) vs the AI's transcription.
// Text lines: each AI line is aligned (token level, semi-global) to the OCR token stream; pieces that do not fit are
// split and searched again (OCR moves text after a blank, reads option grids and table columns separately).
// Table rows ("| a | b |"): each cell is checked against OCR words in the same row band (anchored on the row's most
// distinctive word), which catches values shifted to another row. Disagreements become flags with the OCR box to crop.
// OCR en-US cannot read Vietnamese diacritics or IPA: tokens are diacritic-folded and Vietnamese/IPA words never raise
// flags (they need a second AI reading or a human).   Usage: node reconcile.mjs <ocr.json> <ai.txt>
import fs from 'node:fs';

const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd');
const tok = (s) => fold(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const VN = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const IPA = /[ˈˌːəɪʊʃʒθðŋæɑɔɜʌ/]/;
const blind = (w) => VN.test(w) || IPA.test(w);
function lev(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[b.length];
}
// never pair two different numbers (the aligner should rather skip and search again)
const sub = (x, y) => (x === y ? 0 : /\d/.test(x) && /\d/.test(y) ? 2.5 : lev(x, y) <= 1 && Math.min(x.length, y.length) >= 4 ? 0.6 : 1);
/** Semi-global token alignment of `q` (AI tokens) inside `t` (OCR words): pairs [qi, ti|-1] and cost. */
function align(q, t) {
  const n = q.length, m = t.length, D = [new Float64Array(m + 1)];
  for (let i = 1; i <= n; i++) { D[i] = new Float64Array(m + 1); D[i][0] = i; for (let j = 1; j <= m; j++) D[i][j] = Math.min(D[i - 1][j] + 1, D[i][j - 1] + 1, D[i - 1][j - 1] + sub(q[i - 1], t[j - 1].t)); }
  let j = 0; for (let k = 1; k <= m; k++) if (D[n][k] < D[n][j]) j = k;
  const cost = D[n][j], pairs = [];
  for (let i = n; i > 0;) {
    if (j > 0 && D[i][j] === D[i - 1][j - 1] + sub(q[i - 1], t[j - 1].t)) { pairs.unshift([i - 1, j - 1]); i--; j--; }
    else if (D[i][j] === D[i - 1][j] + 1) { pairs.unshift([i - 1, -1]); i--; } else j--;
  }
  return { pairs, cost };
}
const box = (ws) => { const x = Math.min(...ws.map((w) => w.x)), y = Math.min(...ws.map((w) => w.y)); return [Math.round(x), Math.round(y), Math.round(Math.max(...ws.map((w) => w.x + w.w)) - x), Math.round(Math.max(...ws.map((w) => w.y + w.h)) - y)]; };
const diff = (aiWord, o, line) => {
  const a = tok(aiWord), numeric = /\d/.test(a + o.t) || (/^[a-d]$/.test(a) && /^[a-z]$/.test(o.t));
  const shape = (s) => s.replace(/[li]/g, '1').replace(/o/g, '0').replace(/s/g, '5').replace(/z/g, '2');   // classic OCR confusions
  if (shape(o.t) === shape(a)) return { sev: 'LOW', type: 'OCR 1/l, 0/o confusion', line, ai: aiWord, ocr: o.raw, box: box([o]) };
  const sev = numeric ? 'HIGH' : lev(a, o.t) <= 2 && /^[a-z]+$/i.test(o.raw.replace(/[.,;:!?()"“”']/g, '')) ? 'MEDIUM' : 'LOW';
  return { sev, type: numeric ? 'number/letter differs' : 'word differs', line, ai: aiWord, ocr: o.raw, box: box([o]) };
};

export function reconcile(ocr, aiText) {
  // deskew word centres by the OCR's text angle (sign chosen so that words of one OCR line share the same y)
  const rot = (s) => { const th = (s * (ocr.textAngle || 0) * Math.PI) / 180, C = Math.cos(th), S = Math.sin(th);
    return ocr.lines.flatMap((l, li) => l.words.map((w) => { const cx = w.x + w.w / 2, cy = w.y + w.h / 2; return { ...w, t: tok(w.t), raw: w.t, li, rx: cx * C - cy * S - w.w / 2, cy: cx * S + cy * C }; })).filter((w) => w.t); };
  const spread = (ws) => ws.reduce((a, w) => a + Math.abs(w.cy - ws.filter((v) => v.li === w.li).reduce((s, v) => s + v.cy, 0) / ws.filter((v) => v.li === w.li).length), 0);
  const T = [rot(1), rot(-1)].sort((a, b) => spread(a) - spread(b))[0];
  const H = T.map((w) => w.h).sort((a, b) => a - b)[T.length >> 1] || 20;       // median word height
  const used = new Set(), flags = [], stats = { textLines: 0, tableRows: 0 }, rows = [], agree = [0, 0];
  for (const [n, raw] of aiText.split(/\r?\n/).entries()) {
    if (/^\s*\|/.test(raw)) { rows.push([raw.split('|').slice(1, -1).map((c) => c.trim().split(/\s+/).filter((w) => tok(w))), n + 1]); continue; }
    const words = raw.split(/\s+/).filter((w) => tok(w)), q = words.map(tok);
    if (!q.length || (q.length < 2 && !/\d/.test(q[0]))) continue;
    stats.textLines++;
    let todo = [q.map((_, i) => i)];
    for (let pass = 0; pass < 4 && todo.length; pass++) {
      const next = [];
      for (const idx of todo) {
        const { pairs, cost } = align(idx.map((i) => q[i]), T);
        const exact = pairs.filter(([a, b]) => b >= 0 && T[b].t === q[idx[a]]).length;
        // a content word paired with an unrelated word means "wrong place" unless the line is long (then it is a real change)
        const hard = pairs.filter(([a, b]) => b >= 0 && q[idx[a]].length >= 3 && T[b].t.length >= 3 && lev(q[idx[a]], T[b].t) > 2).length;
        if (cost > Math.max(0.6, idx.length * 0.35) || !exact || hard > Math.floor(idx.length / 7)) { if (pass === 3 || idx.length < 2) next.push(idx); else next.push(idx.slice(0, idx.length >> 1), idx.slice(idx.length >> 1)); continue; }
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
      if (ws.length) flags.push({ sev: ws.some((w) => /\d/.test(w) || tok(w).length >= 4) ? 'MEDIUM' : 'LOW', type: 'AI text not seen by OCR', line: n + 1, ai: ws.join(' ') });
    }
  }
  // ---- tables: learn column x-bands from words OCR saw exactly once, then check every cell in its row AND column
  const uniq = (t) => { const c = T.filter((w) => w.t === t); return c.length === 1 ? c[0] : null; };
  const med = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];
  // row band: anchored on the row's most distinctive readable word that OCR saw exactly once
  const R = rows.map(([cells, line]) => ({ cells, line, a: cells.flat().filter((w) => !blind(w)).map(tok).filter((t) => t.length >= 5).map(uniq).find(Boolean) }));
  stats.tableRows = R.length; stats.tableRowsLocated = R.filter((r) => r.a).length;   // unlocated rows are left to the AI/human
  const inRowOf = (r) => (o) => o.cy - r.a.cy > -0.8 * H && o.cy - r.a.cy < 2.5 * H;
  // column bands, left to right: leftmost occurrence (in the row band, right of the previous column) of each cell's first word
  const left = [];
  for (let c = 0; c < Math.max(0, ...R.map((r) => r.cells.length)); c++) {
    const prev = left.slice(0, c).reverse().find((x) => x != null) ?? -Infinity;
    const xs = R.filter((r) => r.a && r.cells[c]?.[0] && !blind(r.cells[c][0])).map((r) => T.filter((o) => o.t === tok(r.cells[c][0]) && inRowOf(r)(o) && o.rx > prev + H).sort((a, b) => a.rx - b.rx)[0]).filter(Boolean).map((o) => o.rx);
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
      const f = { sev, type: elsewhere ? 'table cell found in another column of this row' : 'table cell not found in its row', line, ai: w, ocr: elsewhere?.raw, box: elsewhere ? box([elsewhere]) : undefined };
      flags.push(f); cellFlags.push(f);
    }));
  }
  // table geometry gate: if many cells miss their row/column (perspective, curved page), the geometry is not trustworthy
  if (cellsChecked && cellFlags.length / cellsChecked > 0.2) {
    for (const f of cellFlags) f.sev = 'LOW';
    flags.unshift({ sev: 'MEDIUM', type: `table geometry unreliable on this image (${cellFlags.length}/${cellsChecked} cells off their row/column): check the table with a second AI reading or by eye` });
  }
  // readable OCR words no AI line claimed: the AI may have skipped them (an unclaimed "(D) during" line is MEDIUM)
  const byLine = new Map();
  T.forEach((w, i) => { if (!used.has(i) && /^[\x20-\x7e]+$/.test(w.raw)) byLine.set(w.li, [...(byLine.get(w.li) || []), w]); });
  for (const ws of byLine.values()) {
    const text = ws.map((w) => w.raw).join(' ');
    if (/^\([A-D]\)\s*\S/.test(text)) flags.push({ sev: 'MEDIUM', type: 'OCR option line missing from AI', ocr: text, box: box(ws) });
    else if (ws.filter((w) => w.t.length >= 3 || /\d/.test(w.t)).length >= 2 && ws.some((w) => w.t.length >= 4 || /\d/.test(w.t))) flags.push({ sev: 'LOW', type: 'OCR text not in AI (skipped? or OCR noise)', ocr: text, box: box(ws) });
  }
  // weak witness (blurry photo): OCR disagrees with itself too often to accuse the AI of word changes. Keep only
  // number/letter conflicts, downgrade the rest, and send the page to a second AI reading / human review instead.
  const rate = agree[1] ? agree[0] / agree[1] : 0, aiWords = aiText.split(/\s+/).filter((w) => /^[a-z]{3,}$/i.test(w)).length;
  const weak = agree[1] < 20 ? T.length < aiWords * 0.5 : rate < 0.95;   // measured: clean scans 100%, phone photo 91.7%
  if (weak) {
    for (const f of flags) if (!/number/.test(f.type)) f.sev = 'LOW';
    flags.unshift({ sev: 'MEDIUM', type: `OCR witness too weak (English word agreement ${(rate * 100).toFixed(0)}% on ${agree[1]} words, ${T.length} OCR words): use a second AI reading and human review for this page` });
  }
  return { flags, stats: { ...stats, ocrWords: T.length, ocrWordsMatched: used.size, englishAgreement: +rate.toFixed(3), weakWitness: weak } };
}

if (process.argv[1]?.endsWith('reconcile.mjs') && process.argv[3]) {
  const ocr = JSON.parse(fs.readFileSync(process.argv[2], 'utf8').replace(/^﻿/, ''));
  const r = reconcile(ocr, fs.readFileSync(process.argv[3], 'utf8'));
  console.log(JSON.stringify(r.stats));
  for (const f of r.flags) console.log(`${f.sev.padEnd(6)} ${f.type}${f.line ? ` (AI line ${f.line})` : ''}: AI "${f.ai ?? ''}" · OCR "${f.ocr ?? ''}"${f.box ? ` @${f.box.join(',')}` : ''}`);
}
