// Provenance + structure check (prototype). Every stem/option/passage sentence/vocab word+example the AI wrote into
// session.json must be found in the extracted source text: exact (after normalization) or "skeleton" (letters+digits only)
// for text-layer/DOCX/XLSX sources; fuzzy (edit distance ≤ 10%, diacritics folded) for OCR sources. Otherwise: FLAG.
// Usage: node provenance.mjs <session.json> <source.txt|extraction.json> [--ocr]
import fs from 'node:fs';
const { parseAnswerKey } = await import(new URL('../../../../tools/lib/content.mjs', import.meta.url));

const LIG = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl' };
export const norm = (s) => String(s ?? '').normalize('NFC').replace(/[ﬀ-ﬄ]/g, (c) => LIG[c])
  .replace(/\*\*|==|<\/?u>|\\(?=[_*])/g, '')                     // Markdown emphasis the AI may add
  .replace(/\[(\d{1,3})\]\s*(-{2,}\s*)+|\((\d{1,3})\)\s*(-{2,}\s*)+/g, (m, a, _b, c) => `(${a || c}) ___ `) // "[131] ---- --" → "(131) ___"
  .replace(/-{4,}|_{2,}|…{2,}|\.{4,}/g, ' ___ ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—−]/g, '-')
  .replace(/\s+/g, ' ').trim();
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').normalize('NFC');
export const skel = (s, ocr) => (ocr ? fold(norm(s)) : norm(s)).toLowerCase().replace(/___/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

/** Sellers: min edit distance of `p` against any substring of `t` (+ end index). */
function approx(p, t) {
  let prev = new Uint16Array(p.length + 1).map((_, i) => i), best = [p.length, 0];
  for (let j = 1; j <= t.length; j++) {
    const cur = new Uint16Array(p.length + 1);
    for (let i = 1; i <= p.length; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (p[i - 1] === t[j - 1] ? 0 : 1));
    if (cur[p.length] < best[0]) best = [cur[p.length], j];
    prev = cur;
  }
  return best;
}

export function locate(item, src, ocr) {
  const n = norm(item);
  if (!n || n === '___') return { level: 'empty' };
  if (src.norm.includes(n)) return { level: 'exact' };
  const k = skel(item, ocr);
  if (k.length < 2) return { level: 'short' };
  if (src.skel.includes(k)) return { level: 'skeleton' };            // differs only in spacing/punctuation/blank style/line-break hyphen
  const [d, end] = approx(k, src.skel);
  const tol = ocr ? Math.max(1, Math.floor(k.length * 0.1)) : 0;
  const near = src.skel.slice(Math.max(0, end - k.length - 3), end + 3);
  const win = (e, len) => src.skel.slice(Math.max(0, e - len - 8), e + 8);
  if (d <= tol) return { level: 'fuzzy', d, words: ocr ? wordDiffs(item, win(end, k.length)) : [] };
  // OCR splits a line at a blank and may move the rest after the options: match the pieces between blanks separately
  const parts = ocr && n.includes('___') ? n.split('___').map((x) => skel(x, true)).filter((x) => x.length >= 4) : [];
  const hits = parts.map((x) => [x, ...approx(x, src.skel)]);
  if (parts.length > 1 && hits.every(([x, dd]) => dd <= Math.max(1, Math.floor(x.length * 0.1)))) return { level: 'fuzzy', d, words: wordDiffs(item, hits.map(([x, , e]) => win(e, x.length)).join('|')) };
  return { level: 'MISSING', d, near };
}
/** OCR only: English words of the item absent from the matched OCR window but present there with 1–2 edits
 *  (a typo the AI silently "fixed", or a changed word hidden by the 10% tolerance). */
function wordDiffs(item, window) {
  const out = [];
  for (const w of new Set(fold(norm(item)).toLowerCase().match(/[a-z]{4,}/g) || [])) {
    if (window.includes(w)) continue;
    const [dd, e] = approx(w, window);
    if (dd >= 1 && dd <= 2) out.push(`${w}≈"${window.slice(Math.max(0, e - w.length), e)}"`);
  }
  return out;
}

export function checkSession(session, sourceText, { ocr = false } = {}) {
  const src = { norm: norm(sourceText), skel: skel(sourceText, ocr) };
  const items = [], flags = [];
  const add = (where, text, kind = 'text') => {
    const r = locate(text, src, ocr);
    items.push({ where, level: r.level });
    if (r.level === 'MISSING') flags.push({ where, kind, why: `not found in source (closest window: "${r.near}", distance ${r.d})`, text });
    if (r.words?.length) flags.push({ where, kind: 'check', why: `word differs from OCR (draft≠OCR): ${r.words.join(', ')}`, text });
  };
  for (const [ei, ex] of (session.exercises || []).entries()) {
    const W = `exercises/${ei}(${ex.id})`;
    const qs = ex.questions || [];
    for (const p of ex.passages || []) {
      for (const [si, sent] of String(p.text || '').split(/\n+|(?<=[.!?])\s+(?=[A-Z“"(])/).entries()) if (norm(sent).replace(/[#*]/g, '').trim().length > 3) add(`${W}/passage ${p.id}/s${si}`, sent.replace(/^#+\s*/, ''));
      for (const q of qs.filter((q) => q.passage === p.id && String(q.part || ex.scope) === '6')) if (!new RegExp(`\\(${q.no}\\)\\s*___`).test(norm(p.text))) flags.push({ where: `${W}/passage ${p.id}`, kind: 'structure', why: `no blank "(${q.no}) ___" for question ${q.no}` });
    }
    const nos = qs.map((q) => q.no).filter((x) => x != null);
    for (let i = 1; i < nos.length; i++) if (nos[i] !== nos[i - 1] + 1) flags.push({ where: W, kind: 'structure', why: `question numbers not contiguous: ${nos[i - 1]} → ${nos[i]}` });
    for (const q of qs) {
      const Q = `${W}/q${q.no ?? q.id}`, part = String(q.part || ex.scope);
      if (q.prompt) add(`${Q}/prompt`, q.prompt);
      (q.options || []).forEach((o, i) => { add(`${Q}/option ${'ABCD'[i]}`, o); if (/^\(?[A-D]\)\s/.test(o)) flags.push({ where: Q, kind: 'structure', why: `option ${'ABCD'[i]} still has its "(X)" marker` }); });
      const n = q.options ? q.options.length : q.choices;
      const want = part === '2' ? 3 : 4;
      if (/^[1-7]$/.test(part) && n !== want) flags.push({ where: Q, kind: 'structure', why: `Part ${part} needs ${want} options/choices, has ${n}` });
      if (q.options && new Set(q.options.map(norm)).size !== q.options.length) flags.push({ where: Q, kind: 'structure', why: 'duplicate options' });
      if (part === '5' && !/___/.test(norm(q.prompt))) flags.push({ where: Q, kind: 'structure', why: 'Part 5 prompt has no blank ___' });
    }
    // answer key found in the source vs question set and vs answers written with answerSource tai-lieu
    const keys = parseAnswerKey(sourceText).keys.filter((k) => k.no >= Math.min(...nos) && k.no <= Math.max(...nos));
    if (keys.length) {
      const km = new Map(keys.map((k) => [k.no, k.letter]));
      if (km.size !== qs.length) flags.push({ where: W, kind: 'key', why: `answer key in source has ${km.size} entries for ${qs.length} questions` });
      for (const q of qs) if (q.answer && q.answerSource === 'tai-lieu' && km.get(q.no) && km.get(q.no) !== q.answer) flags.push({ where: `${W}/q${q.no}`, kind: 'key', why: `answer ${q.answer} but source key says ${km.get(q.no)}` });
    }
  }
  for (const [vi, v] of (session.vocab || []).entries()) {
    add(`vocab/${vi}(${v.word})/word`, v.word);
    if (v.example) add(`vocab/${vi}(${v.word})/example`, v.example);
  }
  return { items, flags, counts: items.reduce((a, i) => ({ ...a, [i.level]: (a[i.level] || 0) + 1 }), {}) };
}

if (process.argv[1]?.endsWith('provenance.mjs') && process.argv[3]) {
  const session = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const raw = fs.readFileSync(process.argv[3], 'utf8');
  const text = process.argv[3].endsWith('.json') ? JSON.parse(raw).pages.flatMap((p) => p.blocks.map((b) => b.text ?? (b.cells || []).map((r) => r.join(' | ')).join('\n'))).join('\n') : raw;
  const r = checkSession(session, text, { ocr: process.argv.includes('--ocr') });
  console.log(JSON.stringify(r.counts));
  for (const f of r.flags) console.log(`FLAG [${f.kind}] ${f.where}: ${f.why}`);
  process.exitCode = r.flags.length ? 2 : 0;
}
