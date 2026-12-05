#!/usr/bin/env node
/**
 * Sinh lại tệp đầu vào nhị phân cho eval (không phụ thuộc thư viện):
 *   fixtures/btvn-buoi-10.docx   BTVN Part 5: tiêu đề, danh sách, bảng, in đậm/nghiêng/gạch chân/tô sáng,
 *                                xuống dòng; đáp án ở cuối (chữ cái in đậm + gạch chân)
 * rồi chép tệp gốc vào lời giải mẫu golden/<kịch-bản>/tai-lieu/… (bộ chấm so từng byte với fixtures/).
 *
 *   node tools/evals/make-fixtures.mjs [--preview]   --preview: in Markdown đọc được (cần tools/lib/docx.mjs)
 *
 * Nội dung tự soạn, không chép đề ETS. Đổi nội dung thì cập nhật scenarios.json và golden/ cho khớp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeZip, readZip } from '../lib/zip.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const GOLDEN = path.join(HERE, 'golden');

// Tệp gốc mà lời giải mẫu đã "attach" (tên đích là tên lệnh attach sẽ đặt)
const GOLDEN_COPIES = [
  ['btvn-buoi-10.docx', 'docx-co-dap-an/tai-lieu/2026-10-01-part-5-tu-loai/btvn-buoi-10.docx'],
  ['part6-buoi-11.txt', 'khong-dap-an/tai-lieu/2026-10-03-part-6-dien-tu-vao-e-mail/bai-tap-part-6-buoi-11.txt'],
  ['dap-an-buoi-7.txt', 'inbox-da-xu-ly/tai-lieu/2026-09-24-part-5-lien-tu/dap-an-buoi-7.txt'],
];

// ---------- Nội dung BTVN buổi 10 ----------
export const QUESTIONS = [
  [101, 'The shipment is expected to ________ at the warehouse by Thursday.', ['arrive', 'arrival', 'arriving', 'arrived']],
  [102, 'Ms. Park always submits her reports ________, so her manager trusts her.', ['punctual', 'punctuality', 'punctually', 'punctuate']],
  [103, 'The ________ of the lobby will begin next Monday and last two weeks.', ['renovate', 'renovation', 'renovated', 'renovating']],
  [104, 'Sales of the new laptop have increased ________ since the price was reduced.', ['consider', 'considerable', 'consideration', 'considerably']],
  [105, 'Please read the safety instructions ________ before operating the machine.', ['careful', 'carefully', 'care', 'caring']],
  [106, 'Our team is ________ about the results of the customer survey.', ['optimism', 'optimistically', 'optimistic', 'optimize']],
];
export const KEY = { 101: 'A', 102: 'C', 103: 'B', 104: 'D', 105: 'B', 106: 'C' };
const VOCAB = [
  ['Từ', 'Loại từ', 'Nghĩa'],
  ['shipment', 'n', 'lô hàng'],
  ['punctually', 'adv', 'đúng giờ'],
  ['renovation', 'n', 'sự cải tạo, sửa chữa'],
  ['considerably', 'adv', 'đáng kể'],
];

// ---------- WordprocessingML tối thiểu ----------
const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const R_NS = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Một đoạn chữ: chuỗi hoặc { t, b, i, u, hl }; "\t" thành tab, "\n" thành xuống dòng (w:br). */
function run(x) {
  const o = typeof x === 'string' ? { t: x } : x;
  const pr = [o.b && '<w:b/>', o.i && '<w:i/>', o.u && '<w:u w:val="single"/>', o.hl && '<w:highlight w:val="yellow"/>'].filter(Boolean).join('');
  const body = String(o.t ?? '').split(/(\t|\n)/).map((seg) => {
    if (seg === '\t') return '<w:tab/>';
    if (seg === '\n') return '<w:br/>';
    return seg ? `<w:t xml:space="preserve">${esc(seg)}</w:t>` : '';
  }).join('');
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${body}</w:r>`;
}

function para(runs, { style, num } = {}) {
  const ppr = [
    style && `<w:pStyle w:val="${style}"/>`,
    num && `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>`,
  ].filter(Boolean).join('');
  return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${[].concat(runs).map(run).join('')}</w:p>`;
}
const heading = (level, text) => para(text, { style: `Heading${level}` });
const bullet = (runs) => para(runs, { style: 'ListParagraph', num: 1 });
const numbered = (runs) => para(runs, { style: 'ListParagraph', num: 2 });

function table(rows) {
  const widths = [2600, 1600, 4800];
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
  const cell = (text, i, head) => `<w:tc><w:tcPr><w:tcW w:w="${widths[i]}" w:type="dxa"/></w:tcPr>${para(head ? { t: text, b: true } : text)}</w:tc>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${border}</w:tblBorders></w:tblPr>` +
    `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
    rows.map((r, ri) => `<w:tr>${r.map((c, i) => cell(c, i, ri === 0)).join('')}</w:tr>`).join('') + '</w:tbl>';
}

function documentXml() {
  const L = 'ABCD';
  const body = [
    heading(1, 'BTVN buổi 10 (01/10): Part 5 Từ loại'),
    para([{ t: 'Hạn nộp: ', b: true }, '04/10/2026. Làm trong 6 phút, không tra từ điển.']),
    heading(2, 'Mẹo làm bài'),
    bullet(['Sau mạo từ hoặc tính từ sở hữu, trước giới từ "of": cần ', { t: 'danh từ', b: true }, ' ', { t: '(the renovation of)', i: true }, '.']),
    bullet(['Bổ nghĩa cho động từ thường: cần ', { t: 'trạng từ', hl: true }, ' ', { t: '(submits her reports punctually)', i: true }, '.']),
    bullet(['Sau động từ to be: cần ', { t: 'tính từ', b: true }, ' ', { t: '(is optimistic)', i: true }, '.']),
    bullet(['Sau "to": động từ nguyên mẫu ', { t: '(expected to arrive)', i: true }, '.']),
    heading(3, 'Các bước'),
    numbered('Đọc cả câu, xác định từ đứng trước và sau chỗ trống.'),
    numbered('Xác định từ loại cần điền.'),
    numbered('Loại các lựa chọn sai từ loại, rồi mới xét nghĩa.'),
    heading(2, 'Từ vựng'),
    table(VOCAB),
    heading(2, 'Bài tập'),
    para({ t: 'Chọn đáp án đúng (A), (B), (C) hoặc (D) cho mỗi chỗ trống.', i: true }),
    ...QUESTIONS.flatMap(([no, text, opts]) => [
      para(`${no}. ${text}`),
      para(opts.map((o, i) => `(${L[i]}) ${o}`).join('\t')),
    ]),
    heading(2, 'Đáp án'),
    para(QUESTIONS.flatMap(([no], i) => [{ t: `${i ? '\n' : ''}${no}. ` }, { t: KEY[no], b: true, u: true }])),
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>',
  ].join('');
  return `${XML}<w:document ${W_NS} ${R_NS}><w:body>${body}</w:body></w:document>`;
}

const styleXml = (id, name, extra) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>${extra}</w:style>`;
const STYLES = `${XML}<w:styles ${W_NS}>` +
  '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault>' +
  '<w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  styleXml('Heading1', 'heading 1', '<w:pPr><w:keepNext/><w:spacing w:before="240"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr>') +
  styleXml('Heading2', 'heading 2', '<w:pPr><w:keepNext/><w:spacing w:before="200"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr>') +
  styleXml('Heading3', 'heading 3', '<w:pPr><w:keepNext/><w:spacing w:before="160"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr>') +
  '<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>' +
  '</w:styles>';

const level = (fmt, text) => `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>`;
const NUMBERING = `${XML}<w:numbering ${W_NS}>` +
  `<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${level('bullet', '•')}</w:abstractNum>` +
  `<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${level('decimal', '%1.')}</w:abstractNum>` +
  '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
  '</w:numbering>';

const CT = 'application/vnd.openxmlformats-officedocument';
const CONTENT_TYPES = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  `<Override PartName="/word/document.xml" ContentType="${CT}.wordprocessingml.document.main+xml"/>` +
  `<Override PartName="/word/styles.xml" ContentType="${CT}.wordprocessingml.styles+xml"/>` +
  `<Override PartName="/word/numbering.xml" ContentType="${CT}.wordprocessingml.numbering+xml"/>` +
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
  `<Override PartName="/docProps/app.xml" ContentType="${CT}.extended-properties+xml"/>` +
  '</Types>';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const ROOT_RELS = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>` +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
  `<Relationship Id="rId3" Type="${REL}/extended-properties" Target="docProps/app.xml"/>` +
  '</Relationships>';
const DOC_RELS = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="${REL}/styles" Target="styles.xml"/>` +
  `<Relationship Id="rId2" Type="${REL}/numbering" Target="numbering.xml"/>` +
  '</Relationships>';
const CORE = `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
  '<dc:title>BTVN buổi 10</dc:title><dc:creator>Nhịp TOEIC (dữ liệu eval)</dc:creator>' +
  '<dcterms:created xsi:type="dcterms:W3CDTF">2026-09-24T00:00:00Z</dcterms:created></cp:coreProperties>';
const APP = `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Nhịp TOEIC make-fixtures</Application></Properties>`;

export function buildDocx() {
  return writeZip([
    { name: '[Content_Types].xml', data: CONTENT_TYPES },
    { name: '_rels/.rels', data: ROOT_RELS },
    { name: 'docProps/core.xml', data: CORE },
    { name: 'docProps/app.xml', data: APP },
    { name: 'word/document.xml', data: documentXml() },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS },
  ]);
}

async function main() {
  const docx = buildDocx();
  if (readZip(docx).size !== 8) throw new Error('tệp DOCX vừa sinh không đọc lại được');
  fs.mkdirSync(FIX, { recursive: true });
  fs.writeFileSync(path.join(FIX, 'btvn-buoi-10.docx'), docx);
  console.log(`✔ fixtures/btvn-buoi-10.docx (${docx.length} byte)`);
  for (const [from, to] of GOLDEN_COPIES) {
    const dest = path.join(GOLDEN, to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(FIX, from), dest);
    console.log(`✔ golden/${to}`);
  }
  if (process.argv.includes('--preview')) {
    const lib = path.join(HERE, '..', 'lib', 'docx.mjs');
    if (!fs.existsSync(lib)) console.log('(chưa có tools/lib/docx.mjs để xem trước)');
    else console.log('\n' + (await import(pathToFileURL(lib).href)).docxToMarkdown(docx).markdown);
  }
}

// Chạy trực tiếp (không phải import): so sánh đường dẫn thật, không phân biệt hoa thường trên Windows
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const key = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));
if (process.argv[1] && key(process.argv[1]) === key(fileURLToPath(import.meta.url))) await main();
