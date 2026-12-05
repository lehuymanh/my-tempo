// Prototype of the "extraction JSON" contract (nhip-extraction/0.1): one file per source document, produced by the
// PROGRAM before any AI step. Blocks carry page, type, text, bbox (when the engine gives one), origin and flags;
// tables are cells; images are crops for the AI. Usage:
//   node extract.mjs pdf <file.pdf> | ocr <ocr.json> | docx <file.docx> | xlsx <file.xlsx> | pptx <file.pptx>  → JSON on stdout
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tablesFromTableMode } from './pdf-table.mjs';

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const VN_LETTERS = /[\u1EA0-\u1EF9ăâđêôơưĂÂĐÊÔƠƯ]/g;
/** Page/document-level warnings every source type shares. */
export function textFlags(text) {
  const f = [];
  if (text !== text.normalize('NFC')) f.push({ code: 'NFD_TEXT', detail: 'combining diacritics: normalize to NFC before matching' });
  // TCVN3/ABC (.VnTime) text read as Unicode shows Latin-1 symbols inside words ("Bµi tËp vÒ nhµ") and no real Vietnamese letters
  const latin1InWords = (text.match(/[a-zA-Z][\u00A1-\u00FF]|[\u00A1-\u00FF][a-zA-Z]/g) || []).length;
  if (latin1InWords >= 5 && (text.match(VN_LETTERS) || []).length < latin1InWords / 4) f.push({ code: 'LEGACY_VN_ENCODING', detail: `TCVN3/VNI suspected (${latin1InWords} Latin-1 symbols inside words): convert before use, never let the AI "fix" it` });
  if (/\uFFFD/.test(text)) f.push({ code: 'REPLACEMENT_CHAR', detail: 'U+FFFD present: font without ToUnicode map, text layer unreliable' });
  if (/-{1,3}\s*\n\s*-{2,}|_{1,3}\s*\n\s*_{2,}/.test(text)) f.push({ code: 'BLANK_SPLIT', detail: 'a ----- / ____ blank is broken across lines' });
  return f;
}
const lineType = (t) => (/^\s*(1\d\d|[1-9]\d?)\.\s/.test(t) ? 'question' : /^\s*\([A-D]\)\s/.test(t) ? 'options' : /^\s*(PART\s+\d|#)/i.test(t) ? 'heading' : 'line');

function fromPdf(file) {
  const run = (mode) => execFileSync('pdftotext', [...(mode ? [mode] : []), '-enc', 'UTF-8', '-eol', 'unix', file, '-'], { encoding: 'utf8' });
  const def = run(''), raw = run('-raw'), table = run('-table');
  const tables = tablesFromTableMode(table);
  const pages = def.split('\f').slice(0, -1).map((pt, i) => {
    const blocks = pt.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map((b, k) => ({ id: `p${i + 1}-b${k + 1}`, type: lineType(b), text: b, bbox: null, conf: null, origin: 'pdftotext-default' }));
    tables.filter((t) => t.pages[0] === i + 1).forEach((t, k) => blocks.push({ id: `p${i + 1}-t${k + 1}`, type: 'table', cells: t.rows, pages: t.pages, origin: 'pdftotext-table' }));
    const rawPage = raw.split('\f')[i] || '';
    const flags = [...textFlags(pt), ...textFlags(rawPage)].filter((f, k, all) => all.findIndex((g) => g.code === f.code) === k);
    if (pt.replace(/\s/g, '').length < 30) flags.push({ code: 'NO_TEXT_LAYER', detail: 'scanned page: render (Windows.Data.Pdf) → OCR + AI vision' });
    // xpdf default mode removes a hyphen at line end ("self-\ncheckout" → "selfcheckout"): keep the -raw line for provenance
    const joins = [...rawPage.matchAll(/(\p{L}+)-\n(\p{L}+)/gu)].map((m) => `${m[1]}-${m[2]}`);
    if (joins.length) flags.push({ code: 'LINE_END_HYPHEN', detail: `default mode may have joined: ${joins.join(', ')}` });
    return { page: i + 1, textLayer: !flags.some((f) => f.code === 'NO_TEXT_LAYER'), blocks, flags };
  });
  return { kind: 'pdf-text', tool: 'xpdf pdftotext 4.06 (default + -raw + -table)', pages };
}
function fromOcr(file) {
  const o = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const blocks = o.lines.map((l, k) => {
    const xs = l.words.map((w) => [w.x, w.y, w.x + w.w, w.y + w.h]);
    const bbox = [Math.min(...xs.map((b) => b[0])), Math.min(...xs.map((b) => b[1])), Math.max(...xs.map((b) => b[2])), Math.max(...xs.map((b) => b[3]))];
    return { id: `l${k + 1}`, type: lineType(l.text), text: l.text, bbox: [bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1]].map(Math.round), conf: null, origin: 'ocr-windows-en-US', words: l.words };
  });
  const flags = [{ code: 'OCR_NO_VIETNAMESE', detail: 'Windows OCR en-US: Vietnamese diacritics, IPA, blanks unreliable; the AI transcribes, OCR only witnesses English words/numbers' }];
  if (Math.abs(o.textAngle || 0) > 1) flags.push({ code: 'SKEWED', detail: `text angle ${(o.textAngle || 0).toFixed(1)}°: photo, not a flat scan` });
  return { kind: 'image-ocr', tool: 'Windows.Media.Ocr en-US', pages: [{ page: 1, width: o.width, height: o.height, textLayer: false, blocks, flags }] };
}
async function fromDocx(file) {
  const { docxToMarkdown } = await import(new URL('../../../../tools/lib/docx.mjs', import.meta.url));
  const r = docxToMarkdown(fs.readFileSync(file));
  const blocks = r.markdown.split(/\n\s*\n/).filter((b) => b.trim()).map((b, k) => (/^\|/.test(b)
    ? { id: `b${k + 1}`, type: 'table', cells: b.split('\n').filter((l) => !/^\|\s*-{3}/.test(l)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim())), origin: 'docx.mjs' }
    : { id: `b${k + 1}`, type: lineType(b), text: b, origin: 'docx.mjs' }));
  return { kind: 'docx', tool: 'tools/lib/docx.mjs', pages: [{ page: null, textLayer: true, blocks, flags: [...textFlags(r.markdown), ...r.warnings.map((w) => ({ code: 'DOCX_WARNING', detail: w }))] }] };
}
async function fromXlsx(file) {
  const { xlsxToMarkdown } = await import('./xlsx.mjs');
  const r = xlsxToMarkdown(fs.readFileSync(file));
  return { kind: 'xlsx', tool: 'xlsx.mjs prototype', pages: r.sheets.map((s, i) => ({ page: i + 1, sheet: s.name, hidden: s.hidden, textLayer: true,
    blocks: [{ id: `s${i + 1}-t1`, type: 'table', cells: s.rows.map((row) => row.map((c) => (c ? c.text : ''))), refs: s.rows.map((row) => row.map((c) => c?.ref || '')), origin: 'xlsx' }],
    flags: s.hidden ? [{ code: 'HIDDEN_SHEET', detail: 'hidden sheet: do not use silently' }] : [] })) };
}
async function fromPptx(file) {
  const { pptxToMarkdown } = await import('./pptx.mjs');
  const r = pptxToMarkdown(fs.readFileSync(file));
  return { kind: 'pptx', tool: 'pptx.mjs prototype', pages: r.slides.map((s) => ({ page: s.n, textLayer: true, flags: s.hidden ? [{ code: 'HIDDEN_SLIDE' }] : [],
    blocks: [...(s.title ? [{ id: `s${s.n}-title`, type: 'heading', text: s.title }] : []),
      ...s.blocks.map((b, k) => (b.kind === 'table' ? { id: `s${s.n}-b${k + 1}`, type: 'table', cells: b.rows } : b.kind === 'image' ? { id: `s${s.n}-b${k + 1}`, type: 'image', crop: b.target, flags: ['TEXT_IN_IMAGE_NEEDS_OCR'] } : { id: `s${s.n}-b${k + 1}`, type: 'line', text: b.paras.map((p) => p.text).join('\n') })),
      ...(s.notes ? [{ id: `s${s.n}-notes`, type: 'notes', text: s.notes }] : [])] })) };
}

export async function extract(kind, file) {
  const buf = fs.readFileSync(file);
  const body = kind === 'pdf' ? fromPdf(file) : kind === 'ocr' ? fromOcr(file) : kind === 'docx' ? await fromDocx(file) : kind === 'xlsx' ? await fromXlsx(file) : await fromPptx(file);
  return { contract: 'nhip-extraction/0.1', source: { file: path.basename(file), sha256: sha256(buf), bytes: buf.length }, ...body };
}
if (process.argv[1]?.endsWith('extract.mjs') && process.argv[3]) console.log(JSON.stringify(await extract(process.argv[2], process.argv[3]), null, 1));
