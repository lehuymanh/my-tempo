/**
 * Định dạng trích xuất chung `nhip-extraction/0.1`: mỗi tệp nguồn một bản, do CHƯƠNG TRÌNH tạo trước mọi bước AI.
 *
 *   detectKind(buf, tên)                  → 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'ole' | 'text' | 'image' | 'audio' | 'zip' | 'unknown'
 *   extractBuffer(buf, { name, file, mediaDir, hidden }) → bản trích xuất (xem dưới), ném Error (lời tiếng Việt) nếu không đọc được
 *   extractFile(tệp, { root, cache, … })  → như trên, đọc/ghi bản lưu .tmp/extract/<sha8>-<tên>.json (cache: true ghi bản lưu, 'read' chỉ đọc)
 *   pageCorpus(bản trích xuất)            → [{ page, label, texts: [chữ…], hidden }] dùng để đối chiếu nguồn (verify)
 *
 * Bản trích xuất:
 *   { contract, source: { file, name, sha256, bytes, kind }, tool,
 *     pages: [{ page, label, textLayer, hidden, text, modes?, blocks: [{ id, type, text | cells, origin }], flags }],
 *     tables: [{ pages, rows }], flags: [{ code, detail, page? }], markdown, media }
 * `markdown` là đúng chữ lệnh read in ra. Cờ (code): NO_TEXT_LAYER, LEGACY_VN_ENCODING, REPLACEMENT_CHAR, BLANK_SPLIT,
 * LINE_END_HYPHEN, TWO_COLUMNS, HIDDEN_SHEET, HIDDEN_SLIDE, HIDDEN_TEXT, DOCX_WARNING, XLSX_WARNING, PPTX_WARNING, NFD_TEXT,
 * NO_TABLE (cả tệp PDF: máy chỉ có pdftotext bản Poppler, không dựng được bảng; chữ vẫn đọc được, trang hai cột nhận ra bằng -layout: TWO_COLUMNS).
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readZip } from './zip.mjs';
import { docxToMarkdown, isOle } from './docx.mjs';
import { xlsxToMarkdown, sheetsMarkdown } from './xlsx.mjs';
import { pptxToMarkdown } from './pptx.mjs';
import { readPdf, textFlags, blanksToApp } from './pdf.mjs';
import { tableMarkdown } from './pdf-table.mjs';

export const CONTRACT = 'nhip-extraction/0.1';
export const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.heic', '.heif', '.tif', '.tiff', '.avif', '.jfif']);
export const AUDIO_EXT = new Set(['.mp3', '.m4a', '.wav', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wma', '.amr', '.webm', '.mp4', '.mkv', '.mov', '.m4v', '.avi', '.wmv', '.mpg', '.mpeg', '.3gp', '.ogv']);
export const LEGACY_EXT = { '.doc': 'docx', '.dot': 'docx', '.rtf': 'docx', '.odt': 'docx', '.xls': 'xlsx', '.xlt': 'xlsx', '.ods': 'xlsx', '.ppt': 'pptx', '.pps': 'pptx', '.pot': 'pptx', '.odp': 'pptx' };

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
/** Tên ASCII không dấu, giữ đuôi (như tên attach đặt): "BTVN buổi 12.PDF" → "btvn-buoi-12.pdf". */
export function asciiName(name) {
  const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const ext = path.extname(name);
  const base = fold(name.slice(0, name.length - ext.length)).replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '') || 'tep';
  return base + fold(ext).replace(/[^a-z0-9.]/g, '');
}
/** Tên dùng cho thư mục render và tệp chép tay: tên ASCII bỏ đuôi ("BTVN buổi 12.pdf" → "btvn-buoi-12"). */
export const stemName = (name) => { const a = asciiName(name); return a.slice(0, a.length - path.extname(a).length) || 'tep'; };

export function detectKind(buf, name = '') {
  const ext = path.extname(name).toLowerCase();
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) {
    let z;
    try { z = readZip(buf); } catch { return 'zip'; }
    if (z.has('xl/workbook.xml')) return 'xlsx';
    if (z.has('ppt/presentation.xml')) return 'pptx';
    if (z.has('word/document.xml') || [...z.keys()].some((k) => /^word\//.test(k))) return 'docx';
    return 'zip';
  }
  if (isOle(buf)) return 'ole';
  const head = buf.subarray(0, 16);
  if (head.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) || (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)
    || head.subarray(0, 4).toString('latin1') === 'GIF8' || (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP')
    || (head.subarray(0, 2).toString('latin1') === 'BM' && IMAGE_EXT.has(ext)) || /^(II\*\0|MM\0\*)$/.test(head.subarray(0, 4).toString('latin1'))
    || (/ftyp(heic|heix|mif1|avif)/.test(head.toString('latin1', 4, 12)))) return 'image';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (AUDIO_EXT.has(ext)) return 'audio';
  if ((buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) || !buf.subarray(0, 8000).includes(0)) return 'text';
  return 'unknown';
}

/** Giải mã tệp chữ theo BOM (UTF-16 LE/BE, mặc định UTF-8); còn NUL thì null. */
export function decodeText(buf) {
  let s;
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
    const body = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1)));
    s = (buf[0] === 0xfe ? body.swap16() : body).toString('utf16le');
  } else s = buf.toString('utf8').replace(/^\uFEFF/, '');
  return s.includes('\0') ? null : s.normalize('NFC');
}

/** Khối: đoạn cách nhau bởi dòng trống; bảng Markdown thành ô. */
function blocksOf(md, prefix, origin) {
  return String(md).split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b, k) => (/^\|/.test(b)
    ? { id: `${prefix}t${k + 1}`, type: 'table', cells: b.split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*-{3}/.test(l)).map((l) => l.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim())), origin }
    : { id: `${prefix}b${k + 1}`, type: /^#{1,6}\s/.test(b) ? 'heading' : /^\s*\d{1,3}[.)]\s/.test(b) ? 'question' : 'text', text: b, origin }));
}

const docFlags = (pages, extra = []) => {
  const out = [];
  for (const p of pages) for (const f of p.flags) out.push({ ...f, page: p.page });
  return [...out, ...extra];
};

function fromPdf(file) {
  const r = readPdf(file);
  const n = r.pages.length;
  const pages = r.pages.map((p) => ({
    page: p.page, label: `Trang ${p.page}`, textLayer: p.textLayer, hidden: false, text: p.text, modes: p.modes,
    blocks: [...blocksOf(p.text, `p${p.page}-`, 'pdftotext'), ...r.tables.filter((t) => t.pages[0] === p.page).map((t, k) => ({ id: `p${p.page}-tab${k + 1}`, type: 'table', cells: t.rows, pages: t.pages, origin: 'pdftotext -table' }))],
    flags: p.flags,
  }));
  const md = [];
  for (const p of r.pages) {
    const note = !p.textLayer ? ': không có lớp chữ (ảnh scan), xem render' : p.twoColumns ? ' (hai cột)' : '';
    md.push(`<!-- Trang ${p.page}/${n}${note} -->`, p.textLayer ? p.text : '', '');
    r.tables.filter((t) => t.pages[0] === p.page).forEach((t) => {
      md.push(`<!-- Bảng (trang ${t.pages.join('–')}), dựng từ pdftotext -table: ${t.rows.length - 1} hàng × ${t.cols} cột -->`, blanksToApp(tableMarkdown(t)), '');
    });
  }
  return { tool: r.tool, pages, tables: r.tables.map((t) => ({ pages: t.pages, rows: t.rows })), flags: docFlags(pages, r.flags || []), markdown: md.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n', media: [] };
}

function fromDocx(buf, { mediaDir, hidden }) {
  const r = docxToMarkdown(buf, { mediaDir, hidden });
  const md = blanksToApp(r.markdown);
  const flags = [...textFlags(md), ...r.warnings.map((w) => ({ code: 'DOCX_WARNING', detail: w }))];
  if (r.hidden && !hidden) flags.push({ code: 'HIDDEN_TEXT', detail: `${r.hidden} đoạn chữ ẩn (không in ra; có thể là đáp án): xem bằng --hidden` });
  const pages = [{ page: 1, label: 'Tài liệu', textLayer: true, hidden: false, text: md, blocks: blocksOf(md, '', 'docx.mjs'), flags }];
  return { tool: 'tools/lib/docx.mjs', pages, tables: [], flags: docFlags(pages), markdown: md, media: r.media, embedded: r.embedded, hiddenCount: r.hidden };
}

function fromXlsx(buf) {
  const r = xlsxToMarkdown(buf);
  const pages = r.sheets.map((s, i) => {
    const md = blanksToApp(xlsxSheetMarkdown(s));
    const flags = s.hidden ? [{ code: 'HIDDEN_SHEET', detail: `sheet "${s.name}" đang ẩn: không dùng khi chưa hỏi người học` }] : [];
    return {
      page: i + 1, label: `Sheet: ${s.name}`, textLayer: true, hidden: s.hidden, text: md,
      blocks: [{ id: `s${i + 1}-t1`, type: 'table', cells: s.rows.map((row) => row.map((c) => (c ? c.text : ''))), refs: s.rows.map((row) => row.map((c) => (c ? c.ref : ''))), origin: 'xlsx.mjs' }],
      flags,
    };
  });
  const warnings = r.warnings.filter((w) => !/đang ẩn/.test(w)).map((w) => ({ code: 'XLSX_WARNING', detail: w }));
  return { tool: 'tools/lib/xlsx.mjs', pages, tables: [], flags: docFlags(pages, warnings), markdown: blanksToApp(r.markdown), media: [] };
}
const xlsxSheetMarkdown = (s) => sheetsMarkdown([s]);

function fromPptx(buf, { mediaDir }) {
  const r = pptxToMarkdown(buf, { mediaDir });
  const parts = r.markdown.split(/^(?=## Slide \d+)/m);
  const pages = r.slides.map((s) => {
    const md = blanksToApp(parts.find((p) => p.startsWith(`## Slide ${s.n}:`) || p.startsWith(`## Slide ${s.n}\n`) || p.startsWith(`## Slide ${s.n} `)) || '').trim();
    const flags = s.hidden ? [{ code: 'HIDDEN_SLIDE', detail: `slide ${s.n} đang ẩn: không dùng khi chưa hỏi người học` }] : [];
    return { page: s.n, label: `Slide ${s.n}`, textLayer: true, hidden: s.hidden, text: md, blocks: blocksOf(md, `s${s.n}-`, 'pptx.mjs'), flags };
  });
  const warnings = r.warnings.filter((w) => !/đang ẩn/.test(w)).map((w) => ({ code: 'PPTX_WARNING', detail: w }));
  return { tool: 'tools/lib/pptx.mjs', pages, tables: [], flags: docFlags(pages, warnings), markdown: blanksToApp(r.markdown), media: r.media };
}

function fromText(buf) {
  const t = decodeText(buf);
  if (t == null) throw new Error('có ký tự NUL: bảng mã không phải UTF-8 (hoặc UTF-16 có BOM); mở tệp rồi lưu lại dạng UTF-8');
  const md = blanksToApp(t);
  const pages = [{ page: 1, label: 'Tài liệu', textLayer: true, hidden: false, text: md, blocks: blocksOf(md, '', 'text'), flags: textFlags(md) }];
  return { tool: 'text', pages, tables: [], flags: docFlags(pages), markdown: md, media: [] };
}

function fromImage() {
  const pages = [{ page: 1, label: 'Ảnh', textLayer: false, hidden: false, text: '', blocks: [], flags: [{ code: 'NO_TEXT_LAYER', detail: 'ảnh: render để có ảnh trang và OCR, rồi chép nguyên văn vào .tmp/transcribe/' }] }];
  return { tool: 'image', pages, tables: [], flags: docFlags(pages), markdown: '', media: [] };
}

/**
 * Trích xuất một tệp (đã đọc vào buf). file: đường dẫn thật (cần cho PDF: pdftotext đọc từ đĩa). Ném Error khi
 * không đọc được (kèm lời tiếng Việt; e.code 'NO_PDFTOTEXT' khi máy thiếu pdftotext, 'LEGACY' cho tệp Office cũ).
 */
export function extractBuffer(buf, { name = '', file = '', mediaDir = '', hidden = false } = {}) {
  const kind = detectKind(buf, name);
  let body;
  if (kind === 'pdf') {
    if (!file) throw new Error('PDF cần đường dẫn tệp trên đĩa');
    body = fromPdf(file);
  } else if (kind === 'docx') body = fromDocx(buf, { mediaDir, hidden });
  else if (kind === 'xlsx') body = fromXlsx(buf);
  else if (kind === 'pptx') body = fromPptx(buf, { mediaDir });
  else if (kind === 'text') body = fromText(buf);
  else if (kind === 'image') body = fromImage();
  else if (kind === 'ole') {
    throw Object.assign(new Error('tệp Office cũ (.doc, .xls, .ppt) hoặc có mật khẩu: chạy node tools/content.mjs convert <tệp>, rồi read tệp mới trong .tmp/convert/'), { code: 'LEGACY' });
  } else if (kind === 'audio') throw Object.assign(new Error('tệp âm thanh: không có chữ để trích'), { code: 'AUDIO' });
  else throw Object.assign(new Error(`chưa đọc được định dạng ${path.extname(name) || '(không có đuôi)'}`), { code: 'UNKNOWN' });
  return {
    contract: CONTRACT,
    source: { file, name, sha256: sha256(buf), bytes: buf.length, kind },
    ...body,
  };
}

/** Đường dẫn bản lưu: <root>/.tmp/extract/<8 ký tự đầu sha256>-<tên ASCII>.json */
export const cachePath = (root, hash, name) => path.join(root, '.tmp', 'extract', `${hash.slice(0, 8)}-${asciiName(name)}.json`);

/** Đọc bản lưu còn đúng (cùng sha256, cùng hợp đồng) hoặc null. */
export function readCached(root, hash, name) {
  const p = cachePath(root, hash, name);
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (j && j.contract === CONTRACT && j.source && j.source.sha256 === hash) return j;
  } catch { /* chưa có */ }
  // Cùng nội dung, tên khác (tệp trong _inbox rồi bản chép trong tai-lieu/): tìm theo tiền tố sha
  try {
    const dir = path.dirname(p);
    for (const f of fs.readdirSync(dir)) {
      if (!f.startsWith(`${hash.slice(0, 8)}-`) || !f.endsWith('.json')) continue;
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (j && j.contract === CONTRACT && j.source && j.source.sha256 === hash) return j;
    }
  } catch { /* không có thư mục */ }
  return null;
}

export function writeCache(root, ex) {
  const p = cachePath(root, ex.source.sha256, ex.source.name || 'tep');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(ex, null, 1) + '\n', 'utf8');
  return p;
}

/** Trích xuất tệp trên đĩa; cache: true đọc và ghi bản lưu vào <root>/.tmp/extract/, cache: 'read' chỉ đọc bản lưu nếu có. */
export function extractFile(abs, { root = '', cache = false, shownPath = '', mediaDir = '', hidden = false } = {}) {
  const buf = fs.readFileSync(abs);
  const name = path.basename(abs);
  const hash = sha256(buf);
  if (cache && root && !mediaDir && !hidden) {
    const hit = readCached(root, hash, name);
    if (hit) return { ex: hit, cached: true, path: cachePath(root, hash, name) };
  }
  const ex = extractBuffer(buf, { name, file: abs, mediaDir, hidden });
  ex.source.file = shownPath || name;
  let p = '';
  if (cache === true && root && !hidden) { try { p = writeCache(root, ex); } catch { p = ''; } }
  return { ex, cached: false, path: p };
}

/** Chữ từng trang để đối chiếu nguồn: chữ hiển thị, các chế độ pdftotext, các hàng bảng (ô nối bằng " | "). */
export function pageCorpus(ex) {
  return (ex.pages || []).map((p) => {
    const texts = [p.text || ''];
    if (p.modes) texts.push(p.modes.default || '', p.modes.raw || '');
    for (const b of p.blocks || []) if (b.type === 'table' && Array.isArray(b.cells)) texts.push(b.cells.map((r) => r.join(' | ')).join('\n'));
    return { page: p.page, label: p.label || `Trang ${p.page}`, texts: texts.filter((t) => t && t.trim()), hidden: !!p.hidden, textLayer: p.textLayer !== false, tables: (p.blocks || []).filter((b) => b.type === 'table').map((b) => b.cells) };
  });
}

