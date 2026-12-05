/**
 * Đọc .xlsx thành Markdown, không phụ thuộc thư viện (dùng readZip và parseXml có sẵn).
 *
 *   xlsxToMarkdown(buf) → { sheets: [{ name, hidden, state, rows, merges, formulas, hiddenRows, hiddenCols }], markdown, warnings }
 *     rows: [[{ ref, text, v, mergedFrom? } | null …] …]   (hàng trống bị bỏ; text là giá trị đã định dạng như Excel hiện)
 *
 * Chữ dùng chung (sharedStrings, kể cả chữ nhiều định dạng; bỏ phiên âm rPh), chữ trong ô (inlineStr), công thức (lấy
 * giá trị đã tính), đúng/sai, lỗi (#N/A), ngày (hệ 1900 và 1904, định dạng dựng sẵn và tự đặt), phần trăm, số thập phân.
 * Ô gộp: gộp dọc chép giá trị xuống mọi hàng (hàng nào cũng đủ ô); hàng chỉ có một ô gộp ngang là tiêu đề, in ngoài bảng.
 * Sheet ẩn, hàng ẩn, cột ẩn được báo trong warnings (có thể là khoá cũ hay nháp của giáo viên).
 */
import path from 'node:path';
import { readZip } from './zip.mjs';
import { parseXml } from './docx.mjs';

const ln = (n) => n.slice(n.indexOf(':') + 1); // tên không tiền tố: x:c, c đều là c
const els = (node) => (node && node.children ? node.children.filter((c) => typeof c === 'object') : []);
const kid = (node, name) => els(node).find((c) => ln(c.name) === name);
const kids = (node, name) => els(node).filter((c) => ln(c.name) === name);
const all = (node, name, out = []) => { for (const c of els(node)) { if (ln(c.name) === name) out.push(c); all(c, name, out); } return out; };
const text = (node) => (node && node.children ? node.children.map((c) => (typeof c === 'string' ? c : text(c))).join('') : '');
/** Chữ của <si>/<is>: <t> hoặc các đoạn <r><t>; bỏ phiên âm <rPh>. */
const richText = (node) => kids(node, 't').map(text).join('') + kids(node, 'r').map((r) => kids(r, 't').map(text).join('')).join('');
const colNum = (ref) => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const rowNum = (ref) => Number(String(ref).replace(/^[A-Z]+/i, '')) || 0;
const colName = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const relPath = (base, target) => (target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(base), target)));
const attr = (node, name) => { if (!node) return undefined; for (const [k, v] of Object.entries(node.attrs)) if (ln(k) === name) return v; return undefined; };
const on = (v) => v === '1' || v === 'true';

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const BUILTIN_FMT = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 14: 'dd/mm/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd/mm/yyyy h:mm', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 49: '@' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Số theo định dạng ô (đủ cho tài liệu học: ngày, giờ, %, số thập phân, phân nhóm nghìn). */
export function formatNumber(x, code, date1904 = false) {
  const plain = () => String(Number.isInteger(x) ? x : parseFloat(x.toPrecision(15)));
  if (!code || /^general$/i.test(code) || code === '@') return plain();
  const clean = code.split(';')[0].replace(/"[^"]*"|\[(?!h\]|m\]|s\])[^\]]*\]|\\./gi, '').trim();
  if (/%/.test(clean)) { const dec = ((clean.split('.')[1] || '').match(/[0#]/g) || []).length; return `${(x * 100).toFixed(dec)}%`; }
  if (/[dmyhs]/i.test(clean) && !/[#0](?![^[]*\])/.test(clean.replace(/\.0+/, ''))) {
    let serial = x;
    if (!date1904 && serial < 60) serial += 1; // Excel coi 1900 là năm nhuận: ngày trước 01/03/1900 lệch một ngày
    const ms = Math.round((serial - (date1904 ? -1462 : 0) - 25569) * 86400000);
    const d = new Date(ms);
    const p2 = (n) => String(n).padStart(2, '0');
    const h24 = d.getUTCHours(), ampm = /AM\/PM|A\/P/i.test(clean);
    const parts = { yyyy: d.getUTCFullYear(), yy: p2(d.getUTCFullYear() % 100), mmmm: MONTHS[d.getUTCMonth()], mmm: MONTHS[d.getUTCMonth()], dd: p2(d.getUTCDate()), d: d.getUTCDate(), hh: p2(ampm ? (h24 % 12 || 12) : h24), h: ampm ? (h24 % 12 || 12) : h24, ss: p2(d.getUTCSeconds()), s: d.getUTCSeconds() };
    // "m" sau giờ (h:mm) hoặc trước giây (mm:ss) là phút, còn lại là tháng
    // AM/PM thay bằng dấu giữ chỗ trước, để chữ "M" của nó không bị đọc thành tháng
    return clean.replace(/AM\/PM|A\/P/gi, '\u0001').replace(/\[h\]/gi, 'h')
      .replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d|hh|h|ss|s/gi, (t, i, src) => {
        const k = t.toLowerCase();
        if (k === 'mm' || k === 'm') {
          const minute = /h[^dmy]*$/i.test(src.slice(0, i)) || /^[^dmy]*s/i.test(src.slice(i + t.length));
          return minute ? p2(d.getUTCMinutes()) : k === 'mm' ? p2(d.getUTCMonth() + 1) : String(d.getUTCMonth() + 1);
        }
        return String(parts[k] ?? t);
      }).replace(/\u0001/g, h24 < 12 ? 'AM' : 'PM').replace(/\\/g, '');
  }
  const dec = ((clean.split('.')[1] || '').match(/[0#]/g) || []).length;
  let s = dec ? x.toFixed(dec) : plain();
  if (/#,##|0,0/.test(clean)) { const [i, f] = s.split('.'); s = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (f ? `.${f}` : ''); }
  if (/E\+/i.test(clean)) s = x.toExponential(dec ? dec : 2).toUpperCase().replace(/E\+?(-?)(\d)$/, 'E+$10$2');
  return s;
}

export function xlsxToMarkdown(buf, { limits } = {}) {
  let z;
  // limits: trần giải nén riêng (bảng đề nhập từ trang Tạo đề thi thử, tools/lib/mock.mjs); không đưa thì trần chung của readZip
  try { z = readZip(buf, { limits }); } catch (e) { throw new Error(`không phải tệp .xlsx hợp lệ (${e.message})`); }
  const warnings = [];
  const xml = (p) => (p && z.has(p) ? parseXml(z.get(p).toString('utf8')) : null);
  const relsOf = (part) => {
    const r = xml(path.posix.join(path.posix.dirname(part), '_rels', `${path.posix.basename(part)}.rels`));
    return all(r, 'Relationship').map((x) => ({ id: x.attrs.Id, type: String(x.attrs.Type || '').split('/').pop(), target: x.attrs.TargetMode === 'External' ? '' : relPath(part, x.attrs.Target || '') }));
  };
  const book = relsOf('').find((r) => r.type === 'officeDocument')?.target || 'xl/workbook.xml';
  const wb = xml(book);
  if (!wb) throw new Error(`không phải tệp Excel .xlsx (thiếu ${book})`);
  const wbRels = relsOf(book);
  const byId = new Map(wbRels.map((r) => [r.id, r.target]));
  const date1904 = all(wb, 'workbookPr').some((w) => on(w.attrs.date1904));
  const shared = all(xml(wbRels.find((r) => r.type === 'sharedStrings')?.target || 'xl/sharedStrings.xml'), 'si').map(richText);
  const styles = xml(wbRels.find((r) => r.type === 'styles')?.target || 'xl/styles.xml');
  const fmts = new Map(all(styles, 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode]));
  const xfs = kids(all(styles, 'cellXfs')[0], 'xf').map((x) => Number(x.attrs.numFmtId || 0));
  const fmtOf = (s) => { const id = xfs[Number(s || 0)] || 0; return fmts.get(id) || BUILTIN_FMT[id] || (BUILTIN_DATE.has(id) ? 'dd/mm/yyyy' : ''); };
  const sheets = [];
  for (const s of all(wb, 'sheet')) {
    const name = s.attrs.name || `Sheet${sheets.length + 1}`;
    const file = byId.get(s.attrs['r:id']);
    const ws = xml(file);
    const state = s.attrs.state || 'visible';
    const hidden = state === 'hidden' || state === 'veryHidden';
    if (!ws) { warnings.push(`sheet "${name}": không đọc được (có thể là biểu đồ hoặc macro)`); continue; }
    if (hidden) warnings.push(`sheet "${name}" đang ẩn${state === 'veryHidden' ? ' (ẩn sâu)' : ''}: có thể là khoá cũ hoặc nháp của giáo viên; không dùng khi chưa hỏi người học`);
    const grid = new Map(); // "r,c" → ô
    let hiddenRows = 0, formulas = 0, errors = 0, uncalculated = 0, r = 0;
    for (const row of all(ws, 'row')) {
      r = rowNum(row.attrs.r || '') || r + 1;
      if (on(row.attrs.hidden)) hiddenRows++;
      let c = 0;
      for (const cellNode of kids(row, 'c')) {
        const ref = cellNode.attrs.r || `${colName(c + 1)}${r}`;
        c = colNum(ref) || c + 1;
        const t = cellNode.attrs.t || 'n';
        const vNode = kid(cellNode, 'v');
        const v = text(vNode);
        if (kid(cellNode, 'f')) { formulas++; if (!vNode) uncalculated++; }
        let out;
        if (t === 's') out = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') out = richText(kid(cellNode, 'is'));
        else if (t === 'str') out = v;
        else if (t === 'e') { out = v; errors++; }
        else if (t === 'b') out = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : v;
        else if (t === 'd') out = v.slice(0, 10);
        else out = v === '' ? '' : formatNumber(Number(v), fmtOf(cellNode.attrs.s), date1904);
        out = String(out).normalize('NFC');
        if (out.trim() !== '') grid.set(`${r},${c}`, { ref, text: out, v: t === 'n' && v !== '' ? Number(v) : out });
      }
    }
    const merges = all(ws, 'mergeCell').map((m) => m.attrs.ref).filter(Boolean);
    for (const m of merges) {
      const [a, b = a] = m.split(':');
      const top = grid.get(`${rowNum(a)},${colNum(a)}`);
      if (!top || colNum(a) !== colNum(b)) continue; // gộp ngang: giữ một ô (tiêu đề)
      for (let rr = rowNum(a) + 1; rr <= rowNum(b); rr++) grid.set(`${rr},${colNum(a)}`, { ref: `${colName(colNum(a))}${rr}`, text: top.text, v: top.v, mergedFrom: a });
    }
    const hiddenCols = all(ws, 'col').filter((col) => on(col.attrs.hidden)).map((col) => (col.attrs.min === col.attrs.max ? colName(Number(col.attrs.min)) : `${colName(Number(col.attrs.min))}–${colName(Number(col.attrs.max))}`));
    if (hiddenRows) warnings.push(`sheet "${name}": ${hiddenRows} hàng ẩn (vẫn được in ra; hỏi người học có dùng không)`);
    if (hiddenCols.length) warnings.push(`sheet "${name}": cột ẩn ${hiddenCols.join(', ')} (vẫn được in ra; hỏi người học có dùng không)`);
    if (errors) warnings.push(`sheet "${name}": ${errors} ô lỗi công thức (#N/A, #REF!…)`);
    if (uncalculated) warnings.push(`sheet "${name}": ${uncalculated} ô công thức chưa có giá trị đã tính: mở bằng Excel, lưu lại rồi đọc lại`);
    const keys = [...grid.keys()].map((k) => k.split(',').map(Number));
    const maxR = Math.max(0, ...keys.map((k) => k[0])), maxC = Math.max(0, ...keys.map((k) => k[1]));
    const rows = [];
    for (let rr = 1; rr <= maxR; rr++) {
      const row = Array.from({ length: maxC }, (_, i) => grid.get(`${rr},${i + 1}`) || null);
      if (row.some(Boolean)) rows.push(row);
    }
    sheets.push({ name, hidden, state, rows, merges, formulas, hiddenRows, hiddenCols });
  }
  return { sheets, markdown: sheetsMarkdown(sheets), warnings };
}

const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

/** Mỗi sheet: "## Sheet: tên", dòng tiêu đề (hàng một ô ở đầu/cuối, hoặc ô gộp ngang), rồi bảng Markdown. */
export function sheetsMarkdown(sheets) {
  const md = [];
  for (const sh of sheets) {
    md.push(`## Sheet: ${sh.name}${sh.hidden ? ' (ẩn)' : ''}`, '');
    if (!sh.rows.length) { md.push('(trống)', ''); continue; }
    const filled = (r) => r.filter(Boolean);
    // Hàng của bảng: có ít nhất một nửa số ô của hàng nhiều ô nhất (và ≥ 2). Hàng ít ô ở đầu/cuối sheet
    // ("Ngày học: 13/10/2026", tiêu đề, ghi chú) in thành dòng chữ, không thành hàng tiêu đề của bảng
    const most = Math.max(...sh.rows.map((r) => filled(r).length));
    const multi = sh.rows.map((r) => filled(r).length >= Math.max(2, Math.ceil(most / 2)));
    const first = multi.indexOf(true), last = multi.lastIndexOf(true);
    const isMergedTitle = (r) => filled(r).length === 1 && sh.merges.some((m) => m.startsWith(`${filled(r)[0].ref}:`) && colNum(m.split(':')[0]) !== colNum(m.split(':')[1] || ''));
    const used = sh.rows[0].map((_, c) => sh.rows.some((r, i) => i >= first && i <= last && r[c]));
    let table = [];
    const flush = () => {
      if (!table.length) return;
      md.push(`| ${table[0].join(' | ')} |`, `|${' --- |'.repeat(table[0].length)}`, ...table.slice(1).map((r) => `| ${r.join(' | ')} |`), '');
      table = [];
    };
    sh.rows.forEach((r, i) => {
      if (first < 0 || i < first || i > last || isMergedTitle(r)) { flush(); md.push(filled(r).map((x) => esc(x.text)).join(' '), ''); return; }
      table.push(r.filter((_, c) => used[c]).map((x) => (x ? esc(x.text) : '')));
    });
    flush();
  }
  return md.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
