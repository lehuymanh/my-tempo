/**
 * Đọc lớp chữ của PDF bằng pdftotext (xpdf 4.06, đi kèm Git for Windows), không phụ thuộc thư viện.
 *
 *   findPdftotext()      → đường dẫn pdftotext hoặc '' (NHIP_PDFTOTEXT, PATH, rồi thư mục mingw64\bin của Git)
 *   readPdf(tệp)         → { tool, pages: [{ page, text, textLayer, twoColumns, modes: { default, raw }, flags }], tables, flags }
 *                          flags: cờ của cả tệp ({ code, detail }); NO_TABLE khi máy chỉ có pdftotext bản Poppler (không có -table):
 *                          đọc tiếp bằng chế độ mặc định, -raw và -layout, không dựng bảng; trang hai cột nhận ra bằng -layout
 *   mergeColumns(bản -layout của một trang) → chữ đã ghép cột trái trước cột phải, hoặc null khi không nhận ra trang hai cột
 *   textFlags(chữ)       → cờ chung: NFD, bảng mã cũ TCVN3/VNI, ký tự U+FFFD
 *
 * Bốn chế độ, mỗi chế độ một việc (ba chế độ đầu đo 2026-09-25 trên máy có xpdf, -layout 2026-10-03 trên bản Poppler 24.02):
 *   - mặc định: thứ tự đọc đúng kể cả trang hai cột, nhưng gộp dòng thành đoạn, trộn bảng, nuốt gạch nối cuối dòng
 *     ("self-\ncheckout" → "selfcheckout");
 *   - -raw: giữ nguyên dòng và gạch nối, theo thứ tự ghi trong tệp (thường đúng, trừ trang nhiều cột);
 *   - -table: dựng lại bảng (xem pdf-table.mjs), kể cả bảng vắt trang. Chỉ có ở xpdf: bản Poppler (Linux, scoop, choco) không có, nên
 *     readPdf bỏ chế độ này, vẫn trả chữ của hai chế độ kia và cờ NO_TABLE (runPdftotext(…, 'table') vẫn ném lỗi NO_TABLE);
 *   - -layout: giữ vị trí chữ trên trang bằng dấu cách. Chỉ đọc khi không có -table: thay -table để nhận ra trang hai cột (isTwoColumn) và ghép
 *     cột trái trước cột phải (mergeColumns). Bản Poppler không tự ghép được: -raw trộn hai cột khi luồng nội dung của PDF ghi xen kẽ từng dòng
 *     trái, phải; chế độ mặc định của Poppler chen khối câu hỏi dưới bài đọc vào giữa hai cột.
 * Chữ hiển thị của mỗi trang: bản -raw nối lại dòng bị ngắt (giữ xuống dòng của đầu thư, lựa chọn, dòng ngắn);
 * trang hai cột dùng bản mặc định (xpdf), gạch nối cuối dòng lấy lại từ bản -raw; với Poppler, bản đã ghép cột từ -layout, nối dòng như -raw.
 * Luôn -enc UTF-8 -eol unix.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tablesFromTableMode } from './pdf-table.mjs';

const exeName = process.platform === 'win32' ? 'pdftotext.exe' : 'pdftotext';
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
let found = null;

/** Đường dẫn pdftotext: NHIP_PDFTOTEXT, rồi PATH, rồi mingw64\bin cạnh Git for Windows. Không có thì ''. */
export function findPdftotext({ env = process.env, refresh = false } = {}) {
  if (found !== null && !refresh) return found;
  const cands = [];
  if (env.NHIP_PDFTOTEXT) cands.push(env.NHIP_PDFTOTEXT);
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  for (const d of dirs) cands.push(path.join(d, exeName));
  if (process.platform === 'win32') {
    // PowerShell/cmd thường chỉ có ...\Git\cmd trong PATH; pdftotext nằm ở ...\Git\mingw64\bin
    for (const d of dirs) if (/[\\/]git[\\/]cmd[\\/]?$/i.test(d)) cands.push(path.join(d, '..', 'mingw64', 'bin', exeName));
    for (const base of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')]) {
      if (base) cands.push(path.join(base, 'Git', 'mingw64', 'bin', exeName));
    }
  }
  found = cands.find(isFile) || '';
  return found;
}

/** Chạy pdftotext một chế độ ('' = mặc định, 'raw', 'table'); lỗi thì ném Error có lời tiếng Việt. */
export function runPdftotext(file, mode = '', { exe = findPdftotext(), timeout = 60000 } = {}) {
  if (!exe) throw Object.assign(new Error('không có pdftotext (đi kèm Git for Windows: C:\\Program Files\\Git\\mingw64\\bin\\pdftotext.exe)'), { code: 'NO_PDFTOTEXT' });
  // Bản Poppler (Linux, scoop, choco) không có -table: nó in hướng dẫn sử dụng (có chữ "encrypted") và thoát lỗi, dễ bị hiểu nhầm là PDF có mật khẩu
  if (mode === 'table' && pdftotextVariant(exe) === 'poppler') throw Object.assign(new Error(NO_TABLE_MSG), { code: 'NO_TABLE' });
  const args = [...(mode ? [`-${mode}`] : []), '-enc', 'UTF-8', '-eol', 'unix', file, '-'];
  const r = spawnSync(exe, args, { encoding: 'buffer', timeout, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  if (r.error) throw new Error(`không chạy được pdftotext: ${r.error.code === 'ETIMEDOUT' ? `quá ${Math.round(timeout / 1000)} giây` : r.error.message}`);
  const err = r.stderr ? r.stderr.toString('utf8').trim() : '';
  if (r.status !== 0) {
    if (/^Usage: pdftotext/m.test(err)) throw Object.assign(new Error(`pdftotext không nhận tùy chọn -${mode || '?'}: ${NO_TABLE_MSG}`), { code: 'NO_TABLE' });
    const why = /Incorrect password|encrypted/i.test(err) ? 'PDF có mật khẩu' : /Couldn't open|No such file/i.test(err) ? 'không mở được tệp' : /Syntax Error|trailer|xref/i.test(err) ? 'tệp PDF hỏng hoặc không phải PDF' : err.split('\n')[0] || `mã ${r.status}`;
    throw new Error(`pdftotext không đọc được tệp: ${why}`);
  }
  return r.stdout.toString('utf8').normalize('NFC');
}

const NO_TABLE_MSG = 'pdftotext ở máy này là bản Poppler, không có chế độ -table để dựng bảng; cần bản xpdf (đi kèm Git for Windows, hoặc xpdf-tools)';
/** Cờ của cả tệp khi readPdf phải bỏ chế độ -table (đường lùi cho pdftotext bản Poppler). Bảng mất theo; trang hai cột nhận ra bằng -layout thay thế. */
export const NO_TABLE_FLAG = {
  code: 'NO_TABLE',
  detail: 'bảng không dựng lại được (pdftotext bản Poppler); cần bản xpdf đi kèm Git for Windows để dựng bảng. Chữ vẫn đọc bằng chế độ mặc định, -raw và -layout; bảng (từ vựng, khoá) hiện như chữ thường; trang hai cột nhận ra bằng -layout và ghép cột trái trước cột phải (cờ TWO_COLUMNS), trang có bố cục khác vẫn đọc theo thứ tự -raw: đối chiếu với tệp gốc',
};
let variantCache = null;
/** 'xpdf' | 'poppler' | '' (không có pdftotext): Nhịp cần bản xpdf vì chế độ -table. */
export function pdftotextVariant(exe = findPdftotext()) {
  if (!exe) return '';
  if (variantCache && variantCache.exe === exe) return variantCache.v;
  const r = spawnSync(exe, ['-v'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  const v = /poppler/i.test(out) ? 'poppler' : /pdftotext version/i.test(out) ? 'xpdf' : '';
  variantCache = { exe, v };
  return v;
}

let versionCache = null;
export function pdftotextVersion(exe = findPdftotext()) {
  if (!exe) return '';
  if (versionCache && versionCache.exe === exe) return versionCache.v;
  const r = spawnSync(exe, ['-v'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
  const m = `${r.stdout || ''}${r.stderr || ''}`.match(/pdftotext version ([\d.]+)/);
  versionCache = { exe, v: m ? m[1] : '' };
  return versionCache.v;
}

const VN_LETTERS = /[\u1EA0-\u1EF9ăâđêôơưĂÂĐÊÔƠƯ]/g;

/** Cờ chung cho mọi nguồn chữ: { code, detail } (lời tiếng Việt). */
export function textFlags(text) {
  const f = [];
  const t = String(text || '');
  if (t !== t.normalize('NFC')) f.push({ code: 'NFD_TEXT', detail: 'chữ có dấu tổ hợp (NFD): đã chuẩn hoá NFC' });
  // TCVN3/VNI (.VnTime) đọc như Unicode hiện ký hiệu Latin-1 giữa chữ ("Bµi tËp vÒ nhµ") và gần như không có chữ Việt thật
  const latin1 = (t.match(/[a-zA-Z][¡-ÿ]|[¡-ÿ][a-zA-Z]/g) || []).length;
  const vn = (t.match(VN_LETTERS) || []).length;
  // Ký hiệu chỉ gặp trong TCVN3 (µ ¸ ¹ » ¼ ½ ¾ ¶ · Ë …) hoặc VNI (ø ä ö ü ë …), không bao giờ có trong chữ Việt Unicode
  if (latin1 >= 5 && vn < latin1 / 4 && /[µ¸¹»¼½¾¶·ËÞÖ×¬®¦§¨©ª«°±²³´¤¥¢£øäöüïëÿæ]/.test(t)) {
    f.push({ code: 'LEGACY_VN_ENCODING', detail: `chữ Việt dùng bảng mã cũ TCVN3/VNI (${latin1} ký hiệu lạ giữa chữ, vd. "Bµi tËp"): không tự sửa; nhờ người học xuất lại bằng font Unicode, hoặc render rồi chép từ ảnh` });
  }
  if (/\uFFFD/.test(t)) f.push({ code: 'REPLACEMENT_CHAR', detail: 'có ký tự � (font không có bảng mã Unicode): lớp chữ không tin được; render rồi chép từ ảnh' });
  return f;
}

/** Chỗ trống kẻ bằng dấu gạch, gạch dưới, dấu chấm, dấu … → ___ (như quy ước của đề trong ứng dụng). */
export const blanksToApp = (s) => String(s).replace(/-{4,}|_{4,}|…{2,}|\.{4,}/g, '___');

const STRUCT = /^(?:\d{1,3}[.)]\s|\(?[A-D]\)\s|[-•▪●◦*+]\s|(?:PART|Part)\s+\d|Questions?\s+\d|C[âa]u\s+\d|#|\|)/;
const upperish = (s) => { const L = s.match(/\p{L}/gu) || []; return L.length >= 3 && L.filter((c) => c === c.toUpperCase() && c !== c.toLowerCase()).length / L.length > 0.8; };

/**
 * Nối lại dòng bị ngắt của bản -raw: dòng dài gần bằng dòng đầy (≥ 80% độ dài dòng dài nhất gần đó) nối với dòng sau;
 * dòng ngắn (cuối đoạn, đầu thư, tiêu đề) và dòng trước số câu, lựa chọn, gạch đầu dòng giữ xuống dòng.
 * Gạch nối cuối dòng ("self-" + "checkout") và chỗ trống bị ngắt ("--" + "-----") nối liền, không thêm dấu cách.
 */
export function reflow(raw, { rowStarts = [] } = {}) {
  const lines = String(raw).split('\n').map((l) => l.replace(/\s+$/, ''));
  const len = lines.map((l) => [...l.trim()].length);
  const width = (i) => {
    const w = [];
    for (let k = Math.max(0, i - 6); k <= Math.min(lines.length - 1, i + 6); k++) if (len[k] >= 20) w.push(len[k]);
    w.sort((a, b) => a - b);
    return w.length ? w[Math.min(w.length - 1, Math.floor(w.length * 0.9))] : 0;
  };
  // Dòng mở đầu một hàng của bảng (ô đầu của hàng, theo bản -table) luôn bắt đầu dòng mới
  const rowStart = (s) => rowStarts.some((c) => s === c || s.startsWith(`${c} `));
  // Nối liền không dấu cách: gạch nối giữa hai chữ, hoặc chỗ trống "-----"/"_____" bị ngắt dòng
  const glued = (a, b) => (/\p{L}-$/u.test(a) && /^\p{L}/u.test(b)) || (/-$/.test(a) && /^-{2,}/.test(b)) || (/_$/.test(a) && /^_{2,}/.test(b));
  const out = [];
  let cur = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) { if (cur) { out.push(cur); cur = ''; } if (out.length && out[out.length - 1] !== '') out.push(''); continue; }
    cur = !cur ? line : glued(cur, line) ? cur + line : `${cur} ${line}`;
    const next = (lines[i + 1] || '').trim();
    const soft = next && (glued(line, next) || (!STRUCT.test(next) && !rowStart(next) && !upperish(line) && len[i] >= 20 && len[i] >= 0.8 * width(i)));
    if (!soft) { out.push(cur); cur = ''; }
  }
  if (cur) out.push(cur);
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n');
}

// Chữ cách nhau một, hai dấu cách là một đoạn; từ ba dấu cách trở lên là khe giữa hai đoạn (hai cột, hai ô bảng)
const SEGMENT = /\S+(?: {1,2}\S+)*/g;
// Đầu dòng của câu hỏi đánh số, hoặc dòng "Questions 147–149 refer to the following article."
const QUESTION = /^(?:\d{1,3}[.)]\s|Questions?\s+\d)/;

/**
 * Cột bắt đầu của cột phải (số ký tự tính từ đầu dòng) ở trang hai cột (văn xuôi) theo bản -table (xpdf) hoặc -layout (Poppler): ít nhất 4 dòng
 * có đúng hai đoạn dài (từ 15 ký tự, có chữ thường), đoạn phải bắt đầu từ ký tự thứ 25 và cùng một cột. 0 khi không phải trang hai cột.
 */
function rightColumnStart(page) {
  const byColumn = new Map();
  for (const line of String(page).split('\n')) {
    const s = [...line.matchAll(SEGMENT)];
    if (s.length !== 2) continue;
    const [a, b] = s;
    if (b.index < 25 || a[0].length < 15 || b[0].length < 15 || !/\p{Ll}/u.test(a[0]) || !/\p{Ll}/u.test(b[0])) continue;
    const k = Math.round(b.index / 3);
    byColumn.set(k, [...(byColumn.get(k) || []), b.index]);
  }
  const best = [...byColumn.values()].reduce((m, v) => (v.length > m.length ? v : m), []);
  return best.length >= 4 ? Math.min(...best) : 0;
}

/** Trang hai cột (văn xuôi) theo bản -table (xpdf) hoặc -layout (Poppler): từ 4 dòng có đúng hai đoạn dài, đoạn phải bắt đầu cùng một cột. */
export function isTwoColumn(page) {
  return rightColumnStart(page) > 0;
}

/** Một dòng của bản -layout, cột phải bắt đầu ở ký tự g: 'blank' | 'left' (chỉ cột trái) | 'right' (chỉ cột phải) | 'both' (cả hai, có khe) | 'full' (chữ vắt qua khe). */
function columnKind(line, g) {
  const left = line.slice(0, g), right = line.slice(g);
  const hasLeft = /\S/.test(left), hasRight = /\S/.test(right);
  if (!hasLeft && !hasRight) return 'blank';
  if (!hasRight) return 'left';
  if (!hasLeft) return 'right';
  const at = g + right.search(/\S/);
  return line.slice(at - 3, at) === '   ' ? 'both' : 'full';
}

/**
 * Trang hai cột theo bản -layout (pdftotext bản Poppler không có -table): cột trái hết rồi mới tới cột phải, như người đọc. Trang nhận ra bằng
 * isTwoColumn; cột phải bắt đầu ở ký tự g của cùng bản. Dòng có chữ vắt qua khe giữa hai cột (tiêu đề giữa trang, đoạn suốt trang) chia trang
 * thành các vùng, mỗi vùng ghép riêng; vùng có từ 3 dòng "trái | phải" thì ghép: các dòng từ dòng "trái | phải" đầu tới dòng cuối, cộng phần đuôi
 * liền mạch (cột phải dài hơn cột trái; hoặc cột trái dài hơn mà không bị dòng trống ngắt, và không phải khối câu hỏi đánh số dưới một bài đọc:
 * sau dòng trống, hay khi chữ đổi sang câu hỏi, là khối khác của trang, đọc sau hai cột).
 * Mọi dòng bỏ khoảng trắng thừa, dòng khác giữ nguyên chỗ. Trả về chữ đã ghép (chưa nối dòng bị ngắt: reflow) hoặc null khi không nhận ra.
 */
export function mergeColumns(layoutPage) {
  const g = rightColumnStart(layoutPage);
  if (!g) return null;
  const lines = String(layoutPage).split('\n').map((l) => l.replace(/\s+$/, ''));
  const kinds = lines.map((l) => columnKind(l, g));
  const clean = (l) => l.trim().replace(/ {2,}/g, ' ');
  // bỏ dòng trống đầu, cuối cột và gộp dòng trống liền nhau
  const tidy = (col) => {
    const out = [];
    for (const l of col) if (l || (out.length && out[out.length - 1])) out.push(l);
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  };
  const out = [];
  let merged = false;
  for (let i = 0; i < lines.length;) {
    if (kinds[i] === 'full') { out.push(clean(lines[i])); i++; continue; }
    let z = i; // vùng: các dòng liền nhau không vắt qua khe
    while (z + 1 < lines.length && kinds[z + 1] !== 'full') z++;
    const both = [];
    for (let k = i; k <= z; k++) if (kinds[k] === 'both') both.push(k);
    if (both.length < 3) { for (let k = i; k <= z; k++) out.push(clean(lines[k])); i = z + 1; continue; }
    const first = both[0];
    let last = both[both.length - 1];
    // Vùng có câu hỏi đánh số ở hai cột (Part 5, 6: mỗi cột một dãy câu hỏi) thì đuôi cũng là câu hỏi của cột. Vùng là bài đọc thì khối câu hỏi
    // đánh số liền ngay dưới bài (không dòng trống ngăn) là khối khác của trang, không phải phần cuối cột trái
    const questionColumns = lines.slice(first, last + 1).filter((l) => QUESTION.test(clean(l.slice(0, g))) || QUESTION.test(clean(l.slice(g)))).length >= 2;
    let gap = false;
    for (let k = last + 1; k <= z; k++) {
      if (kinds[k] === 'blank') { gap = true; continue; }
      if (kinds[k] === 'right') { last = k; gap = false; continue; } // cột phải dài hơn cột trái: không nhầm với khối khác
      if (kinds[k] !== 'left' || gap) break;
      let end = k;
      while (end < z && kinds[end + 1] === 'left') end++;
      const cut = questionColumns ? -1 : lines.slice(k, end + 1).findIndex((l) => QUESTION.test(clean(l)));
      if (cut >= 0) { if (cut > 0) last = k + cut - 1; break; } // từ câu hỏi đánh số đầu tiên trở xuống là khối khác
      last = end; k = end; gap = false;
    }
    for (let k = i; k < first; k++) out.push(clean(lines[k]));
    const left = [], right = [];
    for (let k = first; k <= last; k++) { left.push(clean(lines[k].slice(0, g))); right.push(clean(lines[k].slice(g))); }
    // hai cột là một khối riêng: dòng trống trước (tiêu đề, dòng dẫn) và sau (câu hỏi), để reflow không nối dòng cuối của khối khác vào cột
    if (out.length && out[out.length - 1]) out.push('');
    out.push(...tidy(left), '', ...tidy(right), '');
    for (let k = last + 1; k <= z; k++) out.push(clean(lines[k]));
    merged = true;
    i = z + 1;
  }
  return merged ? out.join('\n') : null;
}

/** Cặp gạch nối cuối dòng trong bản -raw: [["self", "checkout"], …] */
function hyphenJoins(raw) {
  return [...String(raw).matchAll(/(\p{L}+)-\n(\p{L}+)/gu)].map((m) => [m[1], m[2]]);
}

/** Bản mặc định đã nuốt gạch nối cuối dòng: đặt lại "self-checkout" khi dạng liền ("selfcheckout") không có trong bản -raw. */
function restoreHyphens(text, joins, raw) {
  let t = text;
  const fixed = [];
  for (const [a, b] of joins) {
    const glued = `${a}${b}`;
    if (new RegExp(`(?<![\\p{L}])${glued}(?![\\p{L}])`, 'u').test(raw)) continue; // từ liền có thật trong tài liệu
    const re = new RegExp(`(?<![\\p{L}-])${glued}(?![\\p{L}])`, 'u');
    if (re.test(t)) { t = t.replace(re, `${a}-${b}`); fixed.push(`${a}-${b}`); }
  }
  return { text: t, fixed };
}

/** Lưới khoá đáp án ("101 C   102 D …") cũng thẳng cột như bảng: không coi là bảng nội dung. */
export const isKeyGrid = (t) => {
  const cells = t.rows.flat().filter(Boolean);
  return cells.length > 0 && cells.filter((c) => /^(?:\d{1,3}(?:\s*[.:)-]?\s*[A-Da-d])?|\(?[A-Da-d]\)?)$/.test(c.trim())).length >= 0.8 * cells.length;
};

const splitPages = (s) => { const p = String(s).split('\f'); if (p.length > 1 && !p[p.length - 1].trim()) p.pop(); return p; };

/**
 * Đọc PDF: các chế độ pdftotext, chữ hiển thị từng trang, bảng và cờ. Ném Error (lời tiếng Việt) nếu không đọc được.
 * Cờ trang: NO_TEXT_LAYER (trang scan), LEGACY_VN_ENCODING, REPLACEMENT_CHAR, BLANK_SPLIT, LINE_END_HYPHEN, TWO_COLUMNS.
 * Bản Poppler (không -table): nhận trang hai cột bằng -layout (mergeColumns), không dựng bảng.
 */
export function readPdf(file, { exe = findPdftotext() } = {}) {
  const def = splitPages(runPdftotext(file, '', { exe }));
  const raw = splitPages(runPdftotext(file, 'raw', { exe }));
  // Bản Poppler không có -table: không dừng, đọc tiếp không bảng (xpdf thì dựng được bảng; trang hai cột Poppler nhận ra bằng -layout, dưới đây)
  let tableText = '', noTable = false;
  try { tableText = runPdftotext(file, 'table', { exe }); } catch (e) { if (e.code !== 'NO_TABLE') throw e; noTable = true; }
  const tab = splitPages(tableText);
  const tables = noTable ? [] : tablesFromTableMode(tableText).filter((t) => !isKeyGrid(t));
  // Không có -table thì không nhận ra trang hai cột: đọc thêm -layout (vị trí chữ giữ bằng dấu cách) rồi ghép cột. Chữ đã có từ hai chế độ kia,
  // nên -layout lỗi hay hết giờ thì chỉ mất việc nhận ra trang hai cột (đọc theo -raw như trước), không dừng
  let lay = [], layoutRan = false;
  if (noTable) { try { lay = splitPages(runPdftotext(file, 'layout', { exe })); layoutRan = true; } catch { lay = []; } }
  const n = Math.max(def.length, raw.length);
  const pages = [];
  for (let i = 0; i < n; i++) {
    const d = (def[i] || '').replace(/\s+$/, ''), r = (raw[i] || '').replace(/\s+$/, '');
    const flags = [];
    const add = (code, detail) => { if (!flags.some((f) => f.code === code)) flags.push({ code, detail }); };
    const chars = d.replace(/\s/g, '').length;
    const textLayer = chars >= 30 || r.replace(/\s/g, '').length >= 30;
    if (!textLayer) add('NO_TEXT_LAYER', chars ? `trang chỉ có ${chars} ký tự: có thể là trang scan (ảnh)` : 'trang không có lớp chữ (ảnh scan)');
    for (const f of [...textFlags(d), ...textFlags(r)]) add(f.code, f.detail);
    // Trang hai cột của bản Poppler: dòng và gạch nối soi trên bản đã ghép cột (-raw trộn hai cột nên các dòng ngắt không còn liền nhau)
    const merged = noTable && lay[i] ? mergeColumns(lay[i]) : null;
    const src = merged !== null ? merged : r;
    const splits = [...src.matchAll(/(\S*-{1,})[ \t]*\n[ \t]*(-{2,}\S*)|(\S*_{1,})[ \t]*\n[ \t]*(_{2,}\S*)/g)].map((m) => `"${m[1] || m[3]}" + "${m[2] || m[4]}"`);
    if (splits.length) add('BLANK_SPLIT', `chỗ trống bị ngắt dòng, đã nối lại: ${splits.join(', ')}`);
    const two = noTable ? merged !== null : isTwoColumn(tab[i] || '');
    let text;
    const joins = hyphenJoins(src);
    if (two && !noTable) { // xpdf: chữ của bản mặc định (đọc đúng thứ tự cột)
      add('TWO_COLUMNS', 'trang hai cột: dùng thứ tự đọc của pdftotext (mặc định)');
      const fix = restoreHyphens(d.replace(/\n{2,}/g, '\n\n'), joins, r);
      text = fix.text;
      if (joins.length) add('LINE_END_HYPHEN', `gạch nối cuối dòng: ${joins.map(([a, b]) => `${a}-${b}`).join(', ')}; đã giữ gạch nối như tệp gốc${fix.fixed.length < joins.length ? ' (một số chỗ chưa khôi phục được: đối chiếu tệp gốc)' : ''}`);
    } else {
      const rowStarts = tables.filter((t) => t.pages.includes(i + 1)).flatMap((t) => t.rows.map((row) => row[0])).filter((c) => c && c.length >= 2);
      if (merged !== null) add('TWO_COLUMNS', 'trang hai cột (nhận ra bằng -layout của pdftotext bản Poppler): đã ghép cột trái trước cột phải; nếu thật ra là bảng hai cột chữ dài thì hàng bị tách theo cột. Đối chiếu thứ tự với tệp gốc');
      text = reflow(src, { rowStarts });
      if (joins.length) add('LINE_END_HYPHEN', `gạch nối cuối dòng: ${joins.map(([a, b]) => `${a}-${b}`).join(', ')}; đã giữ gạch nối như tệp gốc (nếu là một từ bị ngắt đôi, vd. "infor-mation", thì bỏ gạch nối)`);
    }
    pages.push({ page: i + 1, text: blanksToApp(text), textLayer, twoColumns: two, modes: { default: d, raw: r }, flags });
  }
  const version = pdftotextVersion(exe) || '';
  return {
    tool: noTable ? `${pdftotextVariant(exe) === 'poppler' ? 'poppler ' : ''}pdftotext ${version}`.trim() + (layoutRan ? ' (mặc định, -raw, -layout; không có -table)' : ' (mặc định, -raw; không có -table)') : `xpdf pdftotext ${version}`.trim() + ' (mặc định, -raw, -table)',
    pages, tables, flags: noTable ? [{ ...NO_TABLE_FLAG }] : [],
  };
}
