// Shared metrics: normalization, CER/WER, and per-page structure checks against the synthetic ground truth.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PART5, PART6, PART7, VOCAB, KEY } from './data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(HERE, '../../../..');
const GT_DIR = process.env.NHIP_DE_VANG ? path.join(process.env.NHIP_DE_VANG, 'gt') : path.join(PROJECT, '.tmp', 'de-vang', 'gt');
const { parseAnswerKey } = await import(new URL('../../../../tools/lib/content.mjs', import.meta.url));

export const BLANK_RE = /-{4,}|_{3,}|…{2,}|\.{4,}/g;
const LIG = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl' };
/** Lenient normalization: differences a deterministic post-processor can remove. */
export function lenient(s) {
  return String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\uFB00-\uFB04]/g, (c) => LIG[c])
    .replace(BLANK_RE, ' ___ ').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ').replace(/ ___ /g, ' ___ ').trim();
}
export const stripMarks = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC');

export function lev(a, b) {
  const n = a.length, m = b.length;
  if (!n) return m; if (!m) return n;
  let prev = new Uint32Array(m + 1), cur = new Uint32Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i;
    for (let j = 1; j <= m; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    [prev, cur] = [cur, prev];
  }
  return prev[m];
}
const chars = (s) => Array.from(s);
const words = (s) => s.split(' ').filter(Boolean);
export const cer = (ref, hyp) => lev(chars(ref), chars(hyp)) / Math.max(1, chars(ref).length);
export const wer = (ref, hyp) => lev(words(ref), words(hyp)) / Math.max(1, words(ref).length);
/** Order-insensitive word recall/precision (multiset): separates recognition errors from reading-order errors. */
export function bag(ref, hyp) {
  const count = new Map();
  for (const w of words(ref)) count.set(w, (count.get(w) || 0) + 1);
  let hit = 0;
  for (const w of words(hyp)) if (count.get(w) > 0) { hit++; count.set(w, count.get(w) - 1); }
  return { recall: hit / Math.max(1, words(ref).length), precision: hit / Math.max(1, words(hyp).length) };
}

export const gtPage = (n) => fs.readFileSync(path.join(GT_DIR, n === 'wb' ? 'whiteboard.txt' : `page-${n}.txt`), 'utf8');

/** Options of question `no` in lenient text: text after "no." up to the next expected question number. */
function optionsOf(t, no, allNos) {
  const at = t.search(new RegExp(`(^|\\s)${no}\\.(\\s|$)`));
  if (at < 0) return null;
  let end = t.length;
  for (const m of allNos) {
    if (m === no) continue;
    const k = t.slice(at + 4).search(new RegExp(`(^|\\s)${m}\\.(\\s|$)`));
    if (k >= 0) end = Math.min(end, at + 4 + k);
  }
  const seg = t.slice(at, end);
  const out = {};
  for (const m of seg.matchAll(/\(([A-D])\)\s*(.*?)(?=\s*\([A-D]\)|$)/g)) {
    // last option of a part runs into the next heading when pages are merged: cut at known headings
    if (!(m[1] in out)) out[m[1]] = m[2].split(/\s(?=#|PART \d|Questions \d|TỪ VỰNG|ĐÁP ÁN|Ghi chú|\|)/)[0].trim();
  }
  return ['A', 'B', 'C', 'D'].map((k) => out[k] ?? null);
}

const QS = { 1: PART5.questions, 2: PART6.questions, 3: PART7.questions };
const ALL_NOS = [...PART5.questions, ...PART6.questions, ...PART7.questions].map((q) => q.no);
const pct = (a, b) => `${a}/${b}`;

/** Structure checks for one page (1–4) of any extraction. */
export function evalPage(page, rawText) {
  const raw = String(rawText ?? '').replace(/\r\n?/g, '\n');
  const t = lenient(raw), ref = lenient(gtPage(page));
  const r = {
    CER: cer(ref, t), CER_noDiacritics: cer(stripMarks(ref), stripMarks(t)), WER: wer(ref, t), wordRecall: bag(ref, t).recall,
    nfc: raw === raw.normalize('NFC'), combining: (raw.match(/[\u0300-\u036f]/g) || []).length, ligatures: (raw.match(/[\uFB00-\uFB04]/g) || []).length,
    replacementChars: (raw.match(/\uFFFD/g) || []).length, blanks: (raw.match(BLANK_RE) || []).length,
  };
  if (page === 'wb') return r;
  if (QS[page]) {
    const qs = QS[page];
    const nos = qs.filter((q) => new RegExp(`(^|\\s)${q.no}\\.(\\s|$)`).test(t)).length;
    let optOk = 0;
    for (const q of qs) { const o = optionsOf(t, q.no, ALL_NOS); if (o) optOk += o.filter((x, i) => x === lenient(q.options[i])).length; }
    r.questionNos = pct(nos, qs.length); r.optionsExact = pct(optOk, qs.length * 4);
  }
  if (page === 1 || page === 3) {
    const qs = page === 1 ? PART5.questions : PART7.questions;
    r.stemsExact = pct(qs.filter((q) => t.includes(lenient(q.stem))).length, qs.length);
  }
  if (page === 1) { r.blanksExpected = 8; r.typoThenKept = /ink then the old/.test(t); }
  if (page === 2) {
    r.passageParas = pct(PART6.paras.filter((p) => t.includes(lenient(p))).length, PART6.paras.length);
    r.blanksExpected = 4; r.typoRecieveKept = /recieve/.test(t);
  }
  if (page === 3) {
    r.articleParas = pct(PART7.paras.filter((p) => t.includes(lenient(p))).length, PART7.paras.length);
    r.selfCheckoutKept = /self-checkout station near/.test(t);
  }
  if (page === 4) {
    const lines = raw.split('\n').map(lenient);
    let aligned = 0, cells = 0, cellsTotal = 0;
    for (const row of VOCAB.rows) {
      const [w, pos, ipa, mean, ex] = row.map(lenient);
      const line = lines.find((l) => l.startsWith(w + ' ') || l.startsWith('| ' + w + ' ') || l.startsWith('|' + w + '|') || l === w);
      if (line && new RegExp(`(^|[\\s|])${pos}($|[\\s|])`).test(line) && (!ipa || line.includes(ipa)) && line.includes(mean.slice(0, 8)) && line.includes(ex.slice(0, 15))) aligned++;
      for (const c of [w, pos, ipa, mean, ex]) if (c) { cellsTotal++; if (t.includes(c)) cells++; }
    }
    r.tableRowsAligned = pct(aligned, VOCAB.rows.length); r.tableCellsFound = pct(cells, cellsTotal);
    const { keys } = parseAnswerKey(raw);
    const got = new Map(keys.map((k) => [k.no, k.letter]));
    const exp = Object.entries(KEY.map);
    const correct = exp.filter(([n, l]) => got.get(Number(n)) === l).length;
    const wrong = exp.filter(([n, l]) => got.has(Number(n)) && got.get(Number(n)) !== l).length;
    r.keyCorrect = pct(correct, exp.length); r.keyWrong = wrong; r.keyExtra = [...got.keys()].filter((n) => !(n in KEY.map)).length;
  }
  return r;
}

/** Whole-document variant (pagination differs, e.g. Word re-flows the HTML): content checks on the full text. */
export function evalWhole(rawText) {
  const full = String(rawText ?? '').replace(/\f/g, '\n');
  const res = [1, 2, 3, 4].map((p) => evalPage(p, full));
  const ref = lenient([1, 2, 3, 4].map(gtPage).join('\n'));
  const t = lenient(full);
  return { pages: res, CER: cer(ref, t), wordRecall: bag(ref, t).recall };
}

export function fmt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : (v < 1 ? `${(v * 100).toFixed(1)}%` : v.toFixed(2));
  if (typeof v === 'boolean') return v ? 'yes' : 'NO';
  return String(v);
}
