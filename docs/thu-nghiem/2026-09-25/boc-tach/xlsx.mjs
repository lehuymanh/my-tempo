// Prototype: zero-dependency XLSX → { sheets: [{ name, hidden, rows: [[{ ref, v, text }]] , merges }], markdown, warnings }.
// Reuses the project's readZip + parseXml. Handles sharedStrings (rich runs, skips phonetic rPh), inlineStr, str/b/e/d cells,
// numbers with number formats (dates in 1900/1904 systems, percentages), merged cells, hidden sheets/rows.
import fs from 'node:fs';
import path from 'node:path';
const P = new URL('../../../../tools/lib/', import.meta.url).href;
const { readZip } = await import(P + 'zip.mjs');
const { parseXml } = await import(P + 'docx.mjs');

const ln = (n) => n.slice(n.indexOf(':') + 1);            // local name: robust to x:/default namespace prefixes
const els = (node) => (node?.children || []).filter((c) => typeof c === 'object');
const kid = (node, name) => els(node).find((c) => ln(c.name) === name);
const kids = (node, name) => els(node).filter((c) => ln(c.name) === name);
const all = (node, name, out = []) => { for (const c of els(node)) { if (ln(c.name) === name) out.push(c); all(c, name, out); } return out; };
const text = (node) => (node?.children || []).map((c) => (typeof c === 'string' ? c : text(c))).join('');
/** Text of <si>/<is>: plain <t> or rich-text runs <r><t>; phonetic hints <rPh> are skipped. */
const richText = (node) => kids(node, 't').map(text).join('') + kids(node, 'r').map((r) => kids(r, 't').map(text).join('')).join('');
const colNum = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const rowNum = (ref) => Number(ref.replace(/^[A-Z]+/, ''));
const colName = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const rel = (base, target) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(base), target)));

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const BUILTIN_FMT = { 9: '0%', 10: '0.00%', 14: 'dd/mm/yyyy' };
function formatNumber(x, code, date1904) {
  if (!code || code === 'General') return String(Number.isInteger(x) ? x : parseFloat(x.toPrecision(15)));
  const clean = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  if (/%/.test(clean)) { const dec = (clean.split('.')[1] || '').replace(/[^0#]/g, '').length; return `${(x * 100).toFixed(dec)}%`; }
  if (/[dmy]/i.test(clean) && !/[#0]/.test(clean)) {
    const ms = Math.round((x - (date1904 ? -1462 : 0) - 25569) * 86400000);  // serial → Unix ms (1900 system, Lotus bug ok after 1900-03-01)
    const d = new Date(ms), p2 = (n) => String(n).padStart(2, '0');
    const iso = { yyyy: d.getUTCFullYear(), yy: String(d.getUTCFullYear()).slice(2), mm: p2(d.getUTCMonth() + 1), m: d.getUTCMonth() + 1, dd: p2(d.getUTCDate()), d: d.getUTCDate() };
    if (/h|s/i.test(clean)) return d.toISOString().replace('T', ' ').slice(0, 16);
    return clean.replace(/yyyy|yy|mm|m|dd|d/gi, (t) => iso[t.toLowerCase()] ?? t);
  }
  const dec = (clean.split('.')[1] || '').replace(/[^0#]/g, '').length;
  return dec ? x.toFixed(dec) : String(parseFloat(x.toPrecision(15)));
}

export function xlsxToMarkdown(buf) {
  const z = readZip(buf), warnings = [];
  const xml = (p) => (z.has(p) ? parseXml(z.get(p).toString('utf8')) : null);
  const wb = xml('xl/workbook.xml');
  if (!wb) throw new Error('không phải XLSX (thiếu xl/workbook.xml)');
  const date1904 = all(wb, 'workbookPr').some((w) => w.attrs.date1904 === '1' || w.attrs.date1904 === 'true');
  const rels = new Map(all(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.attrs.Id, rel('xl/workbook.xml', r.attrs.Target)]));
  const shared = all(xml('xl/sharedStrings.xml'), 'si').map(richText);
  const styles = xml('xl/styles.xml');
  const fmts = new Map(all(styles, 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode]));
  const xfs = kids(all(styles, 'cellXfs')[0], 'xf').map((x) => Number(x.attrs.numFmtId || 0));
  const fmtOf = (s) => { const id = xfs[Number(s || 0)] || 0; return fmts.get(id) || BUILTIN_FMT[id] || (BUILTIN_DATE.has(id) ? 'dd/mm/yyyy' : ''); };
  const sheets = [];
  for (const s of all(wb, 'sheet')) {
    const file = rels.get(s.attrs['r:id']), ws = xml(file);
    const hidden = s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden';
    if (hidden) warnings.push(`sheet "${s.attrs.name}" is ${s.attrs.state}: may hold an old key or scratch work, do not use silently`);
    const grid = new Map();   // "r,c" → cell
    let hiddenRows = 0, formulas = 0;
    for (const row of all(ws, 'row')) {
      if (row.attrs.hidden === '1') hiddenRows++;
      for (const c of kids(row, 'c')) {
        const ref = c.attrs.r, t = c.attrs.t || 'n', v = text(kid(c, 'v'));
        if (kid(c, 'f')) formulas++;
        let out;
        if (t === 's') out = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') out = richText(kid(c, 'is'));
        else if (t === 'str' || t === 'e') out = v;
        else if (t === 'b') out = v === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'd') out = v.slice(0, 10);
        else out = v === '' ? '' : formatNumber(Number(v), fmtOf(c.attrs.s), date1904);
        if (out !== '') grid.set(`${rowNum(ref)},${colNum(ref)}`, { ref, v: t === 'n' && v !== '' ? Number(v) : out, text: out });
      }
    }
    const merges = all(ws, 'mergeCell').map((m) => m.attrs.ref);
    for (const m of merges) {   // vertical merges: copy the value down so every row stays self-contained
      const [a, b = a] = m.split(':');
      const top = grid.get(`${rowNum(a)},${colNum(a)}`);
      if (!top) continue;
      for (let r = rowNum(a); r <= rowNum(b); r++) for (let c = colNum(a); c <= colNum(b); c++) {
        if ((r !== rowNum(a) || c !== colNum(a)) && colNum(a) === colNum(b)) grid.set(`${r},${c}`, { ref: `${colName(c)}${r}`, v: top.v, text: top.text, mergedFrom: a });
      }
    }
    if (hiddenRows) warnings.push(`sheet "${s.attrs.name}": ${hiddenRows} hidden row(s)`);
    const keys = [...grid.keys()].map((k) => k.split(',').map(Number));
    const maxR = Math.max(0, ...keys.map((k) => k[0])), maxC = Math.max(0, ...keys.map((k) => k[1]));
    const rows = [];
    for (let r = 1; r <= maxR; r++) rows.push(Array.from({ length: maxC }, (_, i) => grid.get(`${r},${i + 1}`) || null));
    sheets.push({ name: s.attrs.name, hidden, rows: rows.filter((r) => r.some(Boolean)), merges, formulas });
  }
  const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const md = [];
  for (const sh of sheets) {
    md.push(`## Sheet: ${sh.name}${sh.hidden ? ' (ẩn)' : ''}`, '');
    let table = [];
    const flush = () => { if (table.length) { md.push(`| ${table[0].join(' | ')} |`, `|${' --- |'.repeat(table[0].length)}`, ...table.slice(1).map((r) => `| ${r.join(' | ')} |`), ''); table = []; } };
    const used = sh.rows[0] ? sh.rows[0].map((_, c) => sh.rows.some((r) => r[c])) : [];
    for (const r of sh.rows) {
      const filled = r.filter(Boolean);
      if (filled.length === 1 && sh.merges.some((m) => m.startsWith(filled[0].ref + ':'))) { flush(); md.push(filled[0].text, ''); continue; } // title row
      table.push(r.filter((_, c) => used[c]).map((x) => (x ? esc(x.text) : '')));
    }
    flush();
  }
  return { sheets, markdown: md.join('\n'), warnings };
}

if (process.argv[1] && process.argv[1].endsWith('xlsx.mjs') && process.argv[2]) {
  const t0 = performance.now();
  const r = xlsxToMarkdown(fs.readFileSync(process.argv[2]));
  console.log(r.markdown);
  if (r.warnings.length) console.log(r.warnings.map((w) => `▲ ${w}`).join('\n'));
  console.error(`(${(performance.now() - t0).toFixed(0)} ms)`);
}
