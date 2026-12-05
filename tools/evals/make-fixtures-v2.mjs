#!/usr/bin/env node
/**
 * Sinh lại bộ đề vàng v2 (tools/evals/fixtures/v2/) cho tools/tests/extract.test.mjs và kịch bản S9, S10.
 * Chỉ chạy tay trên Windows có Chrome và Office (không nằm trong npm run check; test chỉ đọc tệp đã sinh).
 *
 *   node tools/evals/make-fixtures-v2.mjs
 *
 * Nội dung là đề tự soạn (không phải đề ETS, không phải tài liệu lớp): docs/thu-nghiem/2026-09-25/boc-tach/data.mjs,
 * make-docs.mjs, make-trap.mjs. Tệp sinh ra:
 *   handout.pdf            4 trang, in bằng Chrome headless (hồ sơ tạm): Part 5, Part 6, Part 7 hai cột, bảng từ + khoá
 *   handout.docx           Word mở handout.html rồi lưu .docx (COM)
 *   tu-vung-buoi-13.xlsx   Excel (COM): tiêu đề gộp ô, ngày, 10 từ, sheet "Nháp" ẩn (S10)
 *   bai-giang.pptx         PowerPoint (COM): tiêu đề, gạch đầu dòng hai cấp, câu hỏi, bảng, ảnh có mô tả, ghi chú, slide ẩn
 *   edge.pdf               ca khó: bảng vắt trang, chữ TCVN3, gạch nối cuối dòng, chỗ trống bị ngắt dòng, trang chỉ có ảnh
 *   scan/p1.png, trap.png  trang 1 và trang bẫy (8 lỗi cố ý của "cô") cắt bằng Windows.Data.Pdf 200 dpi, ảnh xám
 *   scan/*.ocr.json        OCR Windows của các ảnh trên, và của ảnh chụp nghiêng mờ photo-1 (không lưu ảnh)
 *   scan/*.txt             bản chép tay (tự viết từ đáp án chuẩn): p1.txt, trap.txt (giữ lỗi của cô), photo-1.txt
 *   truth.json             đáp án chuẩn để chấm: câu, lựa chọn, khoá, bảng từ, các lỗi cài (bẫy, chép sai)
 * Bản chép có lỗi cài (AI "sửa hộ", đổi số, đổi chữ cái) do test tự tạo từ truth.json, không lưu thành tệp.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(HERE, 'fixtures', 'v2');
const PROTO = path.join(ROOT, 'docs', 'thu-nghiem', '2026-09-25', 'boc-tach');
const CHROME = process.env.NHIP_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const { runPowerShell, officeConvert, renderPages } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'win.mjs')).href);
const data = await import(pathToFileURL(path.join(PROTO, 'data.mjs')).href);

if (process.platform !== 'win32') { console.error('Chỉ chạy trên Windows (cần Chrome, Office, Windows.Data.Pdf).'); process.exit(1); }
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-v2-'));
const profile = path.join(work, 'chrome-profile');
fs.mkdirSync(path.join(OUT, 'scan'), { recursive: true });
const step = (s) => console.log(`• ${s}`);

function chrome(args) {
  const r = spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, ...args], { encoding: 'utf8', timeout: 240000 });
  if (r.status !== 0) throw new Error(`Chrome lỗi: ${r.stderr}`);
}
const printPdf = (html, pdf) => chrome(['--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(html).href]);

// ---------- 1. Đề HTML và đáp án chuẩn (bản thử) ----------
step('make-docs.mjs, make-trap.mjs');
spawnSync(process.execPath, [path.join(PROTO, 'make-docs.mjs'), work], { stdio: 'inherit' });
spawnSync(process.execPath, [path.join(PROTO, 'make-trap.mjs')], { cwd: work, stdio: 'inherit' });

// ---------- 2. PDF có chữ ----------
step('handout.pdf (Chrome)');
printPdf(path.join(work, 'docs', 'handout.html'), path.join(OUT, 'handout.pdf'));
printPdf(path.join(work, 'docs', 'trap-scan.html'), path.join(work, 'trap.pdf'));

// ---------- 3. PDF ca khó ----------
/** PNG xám tối giản (không có chữ) cho trang chỉ có ảnh. */
function grayPng(w, h) {
  const raw = Buffer.alloc((w + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w + 1)] = 0; for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = ((x >> 4) + (y >> 4)) % 2 ? 200 : 235; }
  const chunk = (type, body) => { const b = Buffer.alloc(8 + body.length + 4); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'latin1'), body])), 8 + body.length); return b; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** PNG 8 bit RGB/RGBA (không xen dòng) → PNG xám 8 bit. */
function toGrayPng(buf) {
  let p = 8, w = 0, h = 0, type = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), t = buf.toString('latin1', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (t === 'IHDR') { w = body.readUInt32BE(0); h = body.readUInt32BE(4); type = body[9]; if (body[8] !== 8 || body[12]) throw new Error('PNG không hỗ trợ'); }
    else if (t === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : type === 2 ? 3 : type === 0 ? 1 : 0;
  if (!bpp) throw new Error(`PNG kiểu màu ${type} không hỗ trợ`);
  const raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp;
  const cur = Buffer.alloc(stride), prev = Buffer.alloc(stride), out = Buffer.alloc((w + 1) * h);
  const grayRow = new Uint8Array(w), nextRow = new Uint8Array(w);
  for (let y = 0; y < h; y++) {
    const ft = raw[y * (stride + 1)], line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? cur[i - bpp] : 0, up = prev[i], ul = i >= bpp ? prev[i - bpp] : 0;
      let v = line[i];
      if (ft === 1) v += left; else if (ft === 2) v += up; else if (ft === 3) v += (left + up) >> 1;
      else if (ft === 4) { const pp = left + up - ul, pa = Math.abs(pp - left), pb = Math.abs(pp - up), pc = Math.abs(pp - ul); v += pa <= pb && pa <= pc ? left : pb <= pc ? up : ul; }
      cur[i] = v & 255;
    }
    out[y * (w + 1)] = 2; // lọc "Up"
    for (let x = 0; x < w; x++) {
      const g = bpp === 1 ? cur[x] : Math.round(0.299 * cur[x * bpp] + 0.587 * cur[x * bpp + 1] + 0.114 * cur[x * bpp + 2]);
      const gUp = y ? grayRow[x] : 0;
      out[y * (w + 1) + 1 + x] = (g - gUp) & 255;
      nextRow[x] = g;
    }
    grayRow.set(nextRow);
    cur.copy(prev);
  }
  const chunk = (t, body) => { const c = Buffer.alloc(12 + body.length); c.writeUInt32BE(body.length, 0); c.write(t, 4, 'latin1'); body.copy(c, 8); c.writeUInt32BE(crc(Buffer.concat([Buffer.from(t, 'latin1'), body])), 8 + body.length); return c; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(out, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function crc(buf) { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; }
step('edge.pdf (Chrome)');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const V = data.VOCAB;
const edgeHtml = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>edge</title><style>
@page { size: A4; margin: 18mm }
body { font: 11pt/1.35 "Times New Roman", serif; color: #111 }
table { border-collapse: collapse; width: 100% } td { border: 1px solid #333; padding: 4px 6px; vertical-align: top }
.narrow { width: 62mm; border: 1px solid #999; padding: 4px }
.filler p { margin: 0 0 7px }
.scan { page-break-before: always; break-before: page }
</style></head><body>
<h2>Ca khó cho bộ đọc PDF</h2>
<p>Bµi tËp vÒ nhµ: lµm bµi 1, 2, 3 vµ häc thuéc tõ míi. Nép bµi vµo thø Hai.</p>
<div class="narrow">The library will introduce a self-<br>checkout station near the entrance.</div>
<p></p>
<div class="narrow">The report is due [131] --<br>----- Friday at noon.</div>
<div class="filler">${Array.from({ length: 16 }, (_, i) => `<p>Đoạn đệm ${i + 1}: bảng từ vựng dưới đây bắt đầu ở trang một và vắt sang trang hai.</p>`).join('')}</div>
<table>${V.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>
<div class="scan"><img src="data:image/png;base64,${grayPng(320, 440).toString('base64')}" width="480" height="660" alt=""></div>
</body></html>`;
fs.writeFileSync(path.join(work, 'edge.html'), edgeHtml);
printPdf(path.join(work, 'edge.html'), path.join(OUT, 'edge.pdf'));

// ---------- 4. DOCX (Word) ----------
step('handout.docx (Word COM)');
let r = officeConvert({ src: path.join(work, 'docs', 'handout.html'), dest: path.join(OUT, 'handout.docx'), app: 'word', timeout: 240000 });
if (!r.ok) throw new Error(`Word: ${r.code} ${r.error || ''}`);

// ---------- 5. XLSX (Excel) ----------
step('tu-vung-buoi-13.xlsx (Excel COM)');
const XLSX_TRUTH = {
  sheet: 'Từ vựng', hiddenSheet: 'Nháp', title: 'TỪ VỰNG BUỔI 13 – CHỦ ĐỀ VĂN PHÒNG', dateLabel: 'Ngày học:', date: '13/10/2026',
  header: ['STT', 'Từ', 'Loại từ', 'Phiên âm', 'Nghĩa', 'Ví dụ'],
  rows: V.rows.map(([w, pos, ipa, mean, ex], i) => [String(i + 1), w, pos, ipa, mean, w === 'punctually' ? ex.replace('punctually.', 'punctualy.') : ex]),
  hiddenRows: [['agenda', 'n', 'chương trình họp'], ['invoice', 'n', 'hoá đơn'], ['itinerary', 'n', 'lịch trình']],
};
const serial = (Date.UTC(2026, 9, 13) - Date.UTC(1899, 11, 30)) / 86400000;
r = runPowerShell(String.raw`
$before = @(Get-Process EXCEL -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$x = New-Object -ComObject Excel.Application
$mine = @(Get-Process EXCEL -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } | Where-Object { $before -notcontains $_ })
try {
  $x.Visible = $false; $x.DisplayAlerts = $false
  $wb = $x.Workbooks.Add()
  while ($wb.Worksheets.Count -lt 2) { [void]$wb.Worksheets.Add([Type]::Missing, $wb.Worksheets.Item($wb.Worksheets.Count)) }
  $ws = $wb.Worksheets.Item(1); $ws.Name = $Job.sheet
  $ws.Cells.Item(1, 1).Value2 = $Job.title; [void]$ws.Range('A1:F1').Merge(); $ws.Cells.Item(1, 1).Font.Bold = $true
  $ws.Cells.Item(2, 1).Value2 = $Job.dateLabel; $ws.Cells.Item(2, 2).Value2 = [double]$Job.serial; $ws.Cells.Item(2, 2).NumberFormat = 'dd/mm/yyyy'
  for ($c = 0; $c -lt $Job.header.Count; $c++) { $ws.Cells.Item(4, $c + 1).Value2 = $Job.header[$c]; $ws.Cells.Item(4, $c + 1).Font.Bold = $true }
  for ($i = 0; $i -lt $Job.rows.Count; $i++) {
    $row = $Job.rows[$i]
    $ws.Cells.Item(5 + $i, 1).Value2 = [double]$row[0]
    for ($c = 1; $c -lt $row.Count; $c++) { if ($row[$c]) { $ws.Cells.Item(5 + $i, $c + 1).NumberFormat = '@'; $ws.Cells.Item(5 + $i, $c + 1).Value2 = [string]$row[$c] } }
  }
  [void]$ws.Columns.AutoFit()
  $ws2 = $wb.Worksheets.Item(2); $ws2.Name = $Job.hiddenSheet
  $ws2.Cells.Item(1, 1).Value2 = $Job.header[1]; $ws2.Cells.Item(1, 2).Value2 = $Job.header[2]; $ws2.Cells.Item(1, 3).Value2 = $Job.header[4]
  for ($i = 0; $i -lt $Job.hiddenRows.Count; $i++) { for ($c = 0; $c -lt 3; $c++) { $ws2.Cells.Item(2 + $i, $c + 1).Value2 = [string]$Job.hiddenRows[$i][$c] } }
  $ws2.Visible = 0
  $wb.SaveAs($Job.dest, 51)
  $wb.Close($false)
  @{ ok = $true }
} finally {
  if ($mine.Count) { try { $x.Quit() } catch {} }
  try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($x) } catch {}
  [GC]::Collect()
  for ($i = 0; $i -lt 40 -and @($mine | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }).Count; $i++) { Start-Sleep -Milliseconds 200 }
  foreach ($id in $mine) { if (Get-Process -Id $id -ErrorAction SilentlyContinue) { Stop-Process -Id $id -Force } }
}`, { ...XLSX_TRUTH, serial, dest: path.join(OUT, 'tu-vung-buoi-13.xlsx') }, { timeout: 240000 });
if (!r.ok) throw new Error(`Excel: ${r.code} ${r.error || ''}`);

// ---------- 6. PPTX (PowerPoint) ----------
step('bai-giang.pptx (PowerPoint COM)');
const P5 = data.PART5.questions;
const qText = (qs) => qs.map((q) => [`${q.no}. ${q.stem}`, ...q.options.map((o, i) => `(${data.L[i]}) ${o}`)].join('\r')).join('\r');
const PPTX_TRUTH = {
  s1: ['Part 5: Giới từ và liên từ', 'Buổi 12 – 25/09/2026'],
  s2: { title: 'Quy tắc', bullets: [['Despite / In spite of + cụm danh từ', 1], ['Although / Even though + mệnh đề (S + V)', 1], ['Ví dụ: Despite the heavy rain, the launch went ahead.', 2], ['by + mốc thời gian = hạn chót', 1]], notes: 'Nhắc học viên xem lại câu 103 trước khi làm bài.' },
  s3: { title: 'Bài tập (1)', text: qText(P5.slice(0, 4)) },
  s4: { title: 'Bài tập (2)', text: qText(P5.slice(4)) },
  s5: { title: 'Từ vựng', table: [['Từ', 'Nghĩa'], ['shipment', 'lô hàng, chuyến hàng'], ['deadline', 'hạn chót']], alt: 'Sơ đồ giới từ chỉ thời gian' },
  s6: { title: 'Đáp án', text: data.KEY.lines[0] },
  s7: { title: 'Nháp (ẩn)', text: 'Câu 109 bỏ, không dùng.' },
};
fs.writeFileSync(path.join(work, 'hinh.png'), grayPng(120, 72));
r = runPowerShell(String.raw`
$before = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
if ($before.Count) { return @{ ok = $false; code = 'PPT_RUNNING' } }
$p = New-Object -ComObject PowerPoint.Application
Start-Sleep -Milliseconds 300
$mine = @(Get-Process POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id } | Where-Object { $before -notcontains $_ })
try {
  $pres = $p.Presentations.Add(0)
  $s = $pres.Slides.Add(1, 1); $s.Shapes.Item(1).TextFrame.TextRange.Text = $Job.s1[0]; $s.Shapes.Item(2).TextFrame.TextRange.Text = $Job.s1[1]
  $s = $pres.Slides.Add(2, 2); $s.Shapes.Item(1).TextFrame.TextRange.Text = $Job.s2.title
  $tr = $s.Shapes.Item(2).TextFrame.TextRange
  $tr.Text = (($Job.s2.bullets | ForEach-Object { $_[0] }) -join [char]13)
  for ($i = 0; $i -lt $Job.s2.bullets.Count; $i++) { $tr.Paragraphs($i + 1).IndentLevel = [int]$Job.s2.bullets[$i][1] }
  $s.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = $Job.s2.notes
  foreach ($k in @(@(3, $Job.s3), @(4, $Job.s4))) {
    $s = $pres.Slides.Add($k[0], 11); $s.Shapes.Item(1).TextFrame.TextRange.Text = $k[1].title
    $tb = $s.Shapes.AddTextbox(1, 40, 110, 640, 400); $tb.TextFrame.TextRange.Text = $k[1].text; $tb.TextFrame.TextRange.Font.Size = 14
  }
  $s = $pres.Slides.Add(5, 11); $s.Shapes.Item(1).TextFrame.TextRange.Text = $Job.s5.title
  $rows = $Job.s5.table.Count; $cols = $Job.s5.table[0].Count
  $t = $s.Shapes.AddTable($rows, $cols, 40, 120, 420, 120)
  for ($i = 0; $i -lt $rows; $i++) { for ($c = 0; $c -lt $cols; $c++) { $t.Table.Cell($i + 1, $c + 1).Shape.TextFrame.TextRange.Text = $Job.s5.table[$i][$c] } }
  $pic = $s.Shapes.AddPicture($Job.png, 0, -1, 520, 130, 150, 90); $pic.AlternativeText = $Job.s5.alt
  foreach ($k in @(@(6, $Job.s6), @(7, $Job.s7))) {
    $s = $pres.Slides.Add($k[0], 11); $s.Shapes.Item(1).TextFrame.TextRange.Text = $k[1].title
    $tb = $s.Shapes.AddTextbox(1, 40, 120, 640, 200); $tb.TextFrame.TextRange.Text = $k[1].text
  }
  $pres.Slides.Item(7).SlideShowTransition.Hidden = -1
  $pres.SaveAs($Job.dest, 24)
  $pres.Close()
  @{ ok = $true }
} finally {
  if ($mine.Count) { try { $p.Quit() } catch {} }
  try { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($p) } catch {}
  [GC]::Collect()
  for ($i = 0; $i -lt 40 -and @($mine | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue }).Count; $i++) { Start-Sleep -Milliseconds 200 }
  foreach ($id in $mine) { if (Get-Process -Id $id -ErrorAction SilentlyContinue) { Stop-Process -Id $id -Force } }
}`, { ...PPTX_TRUTH, png: path.join(work, 'hinh.png'), dest: path.join(OUT, 'bai-giang.pptx') }, { timeout: 240000 });
if (!r.ok) throw new Error(`PowerPoint: ${r.code} ${r.error || ''}`);

// ---------- 7. Ảnh scan (xám) + OCR ----------
step('scan/*.png + OCR (Windows.Data.Pdf, Windows.Media.Ocr)');
const rdir = path.join(work, 'render');
for (const [pdf, pages, names] of [[path.join(OUT, 'handout.pdf'), [1], ['p1']], [path.join(work, 'trap.pdf'), [1], ['trap']]]) {
  fs.rmSync(rdir, { recursive: true, force: true });
  fs.mkdirSync(rdir, { recursive: true });
  r = renderPages({ pdf, outDir: rdir, pages, dpi: 200, ocr: false });
  if (!r.ok) throw new Error(`render: ${r.code} ${r.error || ''}`);
  // Ảnh xám cho gọn, rồi OCR đúng ảnh đã lưu
  const png = path.join(OUT, 'scan', `${names[0]}.png`);
  fs.writeFileSync(png, toGrayPng(fs.readFileSync(path.join(rdir, `p${pages[0]}.png`))));
  fs.rmSync(rdir, { recursive: true, force: true });
  fs.mkdirSync(rdir, { recursive: true });
  r = renderPages({ images: [png], outDir: rdir, ocr: true });
  if (!r.ok) throw new Error(`ocr: ${r.code} ${r.error || ''}`);
  const o = JSON.parse(fs.readFileSync(path.join(rdir, 'p1.ocr.json'), 'utf8'));
  o.file = `${names[0]}.png`;
  fs.writeFileSync(path.join(OUT, 'scan', `${names[0]}.ocr.json`), JSON.stringify(o) + '\n');
}
step('photo-1 (Chrome chụp, chỉ lưu OCR)');
const shot = path.join(work, 'photo-1.png');
chrome(['--hide-scrollbars', '--window-size=1000,1400', `--screenshot=${shot}`, pathToFileURL(path.join(work, 'docs', 'photo-1.html')).href]);
fs.rmSync(rdir, { recursive: true, force: true });
fs.mkdirSync(rdir, { recursive: true });
r = renderPages({ images: [shot], outDir: rdir, ocr: true });
if (!r.ok) throw new Error(`ocr photo: ${r.code} ${r.error || ''}`);
const photo = JSON.parse(fs.readFileSync(path.join(rdir, 'p1.ocr.json'), 'utf8'));
photo.file = 'photo-1.png';
fs.writeFileSync(path.join(OUT, 'scan', 'photo-1.ocr.json'), JSON.stringify(photo) + '\n');

// ---------- 8. Bản chép tay (đúng từng chữ) và đáp án chuẩn ----------
step('scan/*.txt, truth.json');
const gt = (n) => fs.readFileSync(path.join(work, 'gt', n), 'utf8');
const mdTable = (head, rows) => [`| ${head.join(' | ')} |`, `|${' --- |'.repeat(head.length)}`, ...rows.map((x) => `| ${x.join(' | ')} |`)].join('\n');
fs.writeFileSync(path.join(OUT, 'scan', 'p1.txt'), gt('page-1.txt'));
fs.writeFileSync(path.join(OUT, 'scan', 'photo-1.txt'), gt('page-1.txt'));
const { TRAPS } = await import(pathToFileURL(path.join(PROTO, 'make-trap.mjs')).href);
const page4 = gt('page-4.txt').split('\n');
let trap = [page4[0], '', mdTable(V.columns, V.rows), '', ...page4.slice(12)].join('\n');
const trapped = [
  ['/ˈʃɪpmənt/', '/ˈʃɪpment/', 'IPA'], ['reports punctually.', 'reports punctualy.', 'word'], ['tu sửa', 'tu sữa', 'vi'],
  ['| considerable | adj |', '| considerable | adv |', 'cell'], ['104 D', '104 A', 'letter'], ['→ patience.', '→ patient.', 'word'],
  ['October 15.', 'October 51.', 'number'], ['| reimburse |', '| reimbursse |', 'word'],
];
if (trapped.length !== TRAPS.length) throw new Error('danh sách bẫy lệch make-trap.mjs');
for (const [a, b] of trapped) { if (!trap.includes(a)) throw new Error(`thiếu "${a}"`); trap = trap.replace(a, b); }
fs.writeFileSync(path.join(OUT, 'scan', 'trap.txt'), trap);
const truth = {
  about: 'Đáp án chuẩn của bộ đề vàng v2 (tự soạn, không phải đề ETS). Sinh bởi tools/evals/make-fixtures-v2.mjs.',
  questions: [...data.PART5.questions, ...data.PART6.questions, ...data.PART7.questions].map((q) => ({ no: q.no, stem: q.stem || '', options: q.options })),
  part6: { paras: data.PART6.paras, head: data.PART6.head }, part7: { paras: data.PART7.paras, headline: data.PART7.headline },
  key: data.KEY.map,
  vocab: { columns: V.columns, rows: V.rows },
  xlsx: XLSX_TRUTH,
  pptx: PPTX_TRUTH,
  trap: trapped.map(([faithful, corrected, kind]) => ({ faithful: corrected, aiFixed: faithful, kind })),
};
fs.writeFileSync(path.join(OUT, 'truth.json'), JSON.stringify(truth, null, 1) + '\n');
fs.rmSync(work, { recursive: true, force: true });
const total = fs.readdirSync(OUT, { recursive: true }).map((f) => path.join(OUT, f)).filter((f) => fs.statSync(f).isFile()).reduce((n, f) => n + fs.statSync(f).size, 0);
console.log(`✔ tools/evals/fixtures/v2/: ${(total / 1024).toFixed(0)} KB`);
