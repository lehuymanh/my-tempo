/**
 * Bóc tách có kiểm chứng: bộ đề vàng v2 (tools/evals/fixtures/v2/, đề tự soạn, sinh bởi tools/evals/make-fixtures-v2.mjs).
 * Ngưỡng (docs/ADR-003-nhip-v2.md, quyết định 1): tệp có chữ chép đúng 100% đề, lựa chọn, chỗ trống, khoá, ô bảng;
 * đối chiếu nguồn không báo nhầm trên bản đúng và bắt mọi lỗi cài vào; hai lần đọc (OCR ↔ bản chép) bắt số, chữ cái, từ
 * tiếng Anh khác. Test cần pdftotext bỏ qua khi máy không có; test cần bảng dựng lại (chế độ -table, chỉ có ở pdftotext bản xpdf của Git for
 * Windows) bỏ qua khi máy chỉ có bản Poppler, còn việc đọc chữ chạy được với cả hai (read dùng đường lùi không bảng, kèm cờ NO_TABLE;
 * trang hai cột nhận ra bằng -layout và ghép cột trái trước cột phải: mergeColumns, thử bằng bản bố cục dựng sẵn và bằng PDF dựng tại chỗ);
 * test cần PowerShell/Office chỉ chạy khi NHIP_TEST_WINDOWS=1.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, PATHS, parseAnswerKey } from '../lib/content.mjs';
import { extractFile, pageCorpus, detectKind, stemName } from '../lib/extract.mjs';
import { buildCorpus, verifySession } from '../lib/provenance.mjs';
import { reconcile } from '../lib/reconcile.mjs';
import { findPdftotext, pdftotextVariant, runPdftotext, readPdf, reflow, isTwoColumn, mergeColumns, blanksToApp, NO_TABLE_FLAG } from '../lib/pdf.mjs';

const FIX = path.join(ROOT, 'tools', 'evals', 'fixtures', 'v2');
const GOLD_ID = '2026-09-25-part-5-7-btvn-buoi-12';
const GOLD = path.join(ROOT, 'tools', 'evals', 'golden', 'pdf-co-dap-an', 'content', 'sessions', GOLD_ID, 'session.json');
// Bản sao eval (tools/evals/grade.mjs setup) cố ý không có tools/evals/, nơi đặt bộ đề vàng: mọi test dưới đây bỏ qua,
// và tệp không đọc bộ đề ngay khi nạp (không thì cả tệp trượt)
const NO_EVALS = !fs.existsSync(path.join(ROOT, 'tools', 'evals', 'grade.mjs')) && 'bản sao eval không có tools/evals/';
const truth = NO_EVALS ? null : JSON.parse(fs.readFileSync(path.join(FIX, 'truth.json'), 'utf8'));
const hasPdf = (() => { try { return !!findPdftotext(); } catch { return false; } })();
const variant = hasPdf ? pdftotextVariant() : '';
const noPdf = !hasPdf ? 'máy không có pdftotext (Git for Windows)' : false;
// Bảng dựng lại bằng chế độ -table: chỉ bản xpdf (đi kèm Git for Windows) có. Bản Poppler đọc được chữ (read dùng đường lùi, cờ NO_TABLE) nhưng
// không dựng được bảng, nên test cần ô bảng (từ vựng) bỏ qua ở đó
const noTable = noPdf || (variant === 'poppler' ? 'pdftotext ở máy này là bản Poppler, không có chế độ -table (cần bản xpdf đi kèm Git for Windows)' : false);
const clone = (o) => JSON.parse(JSON.stringify(o));
const squash = (s) => String(s).replace(/[-_…]{3,}|\.{4,}/g, '___').replace(/\s+/g, ' ').trim();

function corpusOf(file) {
  const { ex } = extractFile(path.join(FIX, file));
  return buildCorpus(pageCorpus(ex).map((p) => ({ file, page: p.page, label: p.label, kind: 'text', texts: p.texts, tables: p.tables, hidden: p.hidden })));
}

test('Bóc tách: nhận đúng loại tệp theo nội dung, không theo đuôi', { skip: NO_EVALS }, () => {
  const kinds = Object.fromEntries(['handout.pdf', 'handout.docx', 'tu-vung-buoi-13.xlsx', 'bai-giang.pptx', 'scan/p1.png']
    .map((f) => [f, detectKind(fs.readFileSync(path.join(FIX, f)), f)]));
  assert.deepEqual(kinds, { 'handout.pdf': 'pdf', 'handout.docx': 'docx', 'tu-vung-buoi-13.xlsx': 'xlsx', 'bai-giang.pptx': 'pptx', 'scan/p1.png': 'image' });
  assert.equal(stemName('BTVN buổi 12.PDF'), 'btvn-buoi-12');
});

test('Bóc tách PDF có chữ: 100% đề, lựa chọn, chỗ trống và 15/15 đáp án của bộ đề vàng', { skip: NO_EVALS || noPdf }, () => {
  const { ex } = extractFile(path.join(FIX, 'handout.pdf'));
  assert.equal(ex.contract, 'nhip-extraction/0.1');
  assert.equal(ex.pages.length, 4);
  const text = squash(ex.markdown);
  const miss = [];
  for (const q of truth.questions) {
    if (!text.includes(squash(q.stem))) miss.push(`${q.no} đề`);
    for (const o of q.options) if (!text.includes(o)) miss.push(`${q.no} ${o}`);
  }
  assert.deepEqual(miss, []);
  // Chỗ trống giữ nguyên (thành ___), không mất câu nào
  const blanks = (ex.markdown.match(/___/g) || []).length;
  assert.ok(blanks >= truth.questions.filter((q) => /[-_…]{3,}|\.{4,}/.test(q.stem)).length, `chỗ trống: ${blanks}`);
  const keys = Object.fromEntries(parseAnswerKey(ex.markdown).keys.map((k) => [String(k.no), k.letter]));
  for (const [no, letter] of Object.entries(truth.key)) assert.equal(keys[no], letter, `câu ${no}`);
});

test('Bóc tách PDF có chữ: bảng từ vựng dựng lại đúng từng ô (kể cả bảng qua trang)', { skip: NO_EVALS || noTable }, () => {
  const { ex } = extractFile(path.join(FIX, 'handout.pdf'));
  const cells = new Set(ex.tables.flatMap((t) => t.rows.flat()).map((c) => squash(c)));
  const miss = truth.vocab.rows.flat().filter((c) => !cells.has(squash(c)));
  assert.deepEqual(miss, [], 'ô thiếu hoặc lệch');
});

test('Bóc tách PDF ca khó: báo trang không có lớp chữ, chỗ trống bị ngắt dòng, gạch nối cuối dòng', { skip: NO_EVALS || noPdf }, () => {
  const { ex } = extractFile(path.join(FIX, 'edge.pdf'));
  const codes = new Set(ex.flags.map((f) => f.code));
  for (const c of ['NO_TEXT_LAYER', 'BLANK_SPLIT', 'LINE_END_HYPHEN']) assert.ok(codes.has(c), `thiếu cờ ${c}: ${[...codes]}`);
  assert.ok(ex.pages.some((p) => p.textLayer === false));
});

test('Bóc tách Excel: đúng từng ô của sheet từ vựng, báo sheet ẩn', { skip: NO_EVALS }, () => {
  const { ex } = extractFile(path.join(FIX, 'tu-vung-buoi-13.xlsx'));
  const md = ex.markdown;
  for (const row of truth.xlsx.rows) for (const c of row) assert.ok(md.includes(c), `thiếu ô "${c}"`);
  assert.ok(md.includes(truth.xlsx.date), 'ngày giữ đúng định dạng');
  assert.ok(ex.flags.some((f) => f.code === 'HIDDEN_SHEET'));
});

test('Bóc tách PowerPoint: theo thứ tự slide, có ghi chú, báo slide ẩn và ảnh cần đọc', { skip: NO_EVALS }, () => {
  const { ex } = extractFile(path.join(FIX, 'bai-giang.pptx'));
  const md = ex.markdown;
  const iTitle = md.indexOf(truth.pptx.s1[0]), iRule = md.indexOf(truth.pptx.s2.title);
  assert.ok(iTitle >= 0 && iRule > iTitle, 'thứ tự slide');
  for (const [b] of truth.pptx.s2.bullets) assert.ok(md.includes(b), `thiếu "${b}"`);
  assert.ok(md.includes(truth.pptx.s2.notes.slice(0, 20)), 'ghi chú của người trình bày');
  const codes = new Set(ex.flags.map((f) => f.code));
  assert.ok(codes.has('HIDDEN_SLIDE'));
});

test('Đối chiếu nguồn: bài đúng không bị báo nhầm; mọi lỗi AI cài vào đều bị bắt', { skip: NO_EVALS || noTable }, () => {
  const corpus = corpusOf('handout.pdf');
  const good = JSON.parse(fs.readFileSync(GOLD, 'utf8'));
  const ok = verifySession(good, corpus);
  assert.deepEqual([ok.errors.length, ok.flags.length], [0, 0], JSON.stringify([...ok.errors, ...ok.flags].slice(0, 3)));
  assert.ok(ok.counts.exact > 100);

  const p5 = (s) => s.exercises.find((e) => String(e.scope) === '5');
  const inject = [
    ['AI sửa lỗi của cô trong đề', (s) => { const q = p5(s).questions[0]; q.prompt = q.prompt.replace('quarterly', 'quartely'); }],
    ['lựa chọn bịa', (s) => { p5(s).questions[1].options[0] = 'four'; }],
    ['mất chỗ trống Part 5', (s) => { const q = p5(s).questions[2]; q.prompt = q.prompt.replace('___', 'Despite'); }],
    ['thiếu một lựa chọn', (s) => { p5(s).questions[3].options.pop(); }],
    ['đáp án tài liệu khác khoá', (s) => { const q = p5(s).questions.find((x) => x.answer); q.answer = q.answer === 'A' ? 'B' : 'A'; q.answerSource = 'tai-lieu'; }],
    ['đánh số lệch', (s) => { p5(s).questions[4].no = 199; }],
    ['câu ví dụ bịa', (s) => { if (s.vocab && s.vocab[0]) s.vocab[0].example = 'The invented example sentence is not in the handout.'; }],
  ];
  for (const [name, mutate] of inject) {
    const s = clone(good);
    mutate(s);
    const r = verifySession(s, corpus);
    assert.ok(r.errors.length + r.flags.length > 0, `không bắt được: ${name}`);
  }
});

test('Hai lần đọc (OCR Windows ↔ bản chép): bản chép đúng không bị báo; số, chữ cái, từ tiếng Anh khác đều bị bắt', { skip: NO_EVALS }, () => {
  const ocr = JSON.parse(fs.readFileSync(path.join(FIX, 'scan', 'p1.ocr.json'), 'utf8').replace(/^﻿/, ''));
  const txt = fs.readFileSync(path.join(FIX, 'scan', 'p1.txt'), 'utf8');
  const clean = reconcile(ocr, txt);
  assert.equal(clean.flags.filter((f) => f.sev !== 'LOW').length, 0, JSON.stringify(clean.flags.filter((f) => f.sev !== 'LOW').slice(0, 3)));
  const bad = [
    ['số giờ', txt.replace('5 P.M.', '6 P.M.'), null],
    ['lựa chọn khác', txt.replace('(C) by', '(C) at'), null],
    ['AI sửa chữ', txt.replace(/\bthen\b/, 'than'), null],
  ];
  for (const [name, t, sev] of bad) {
    assert.notEqual(t, txt, `bản cài lỗi không đổi gì: ${name}`);
    const r = reconcile(ocr, t).flags.filter((f) => f.sev !== 'LOW');
    assert.ok(r.length > 0, `không bắt được: ${name}`);
    if (sev) assert.ok(r.some((f) => f.sev === sev), `${name}: cần mức ${sev}`);
  }
});

/** Bản sao dự án tối thiểu để chạy CLI (không đụng dự án thật). */
function tmpProject() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-verify-'));
  const root = path.join(dir, 'app');
  // Lọc theo đường dẫn tương đối với ROOT: dự án nằm dưới một thư mục tên evals (bản sao eval) thì đường dẫn tuyệt đối cũng có "evals"
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/^tools[\\/]evals[\\/]golden([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions', GOLD_ID), { recursive: true });
  fs.copyFileSync(GOLD, path.join(root, 'content', 'sessions', GOLD_ID, 'session.json'));
  return { dir, root };
}

test('CLI verify: đọc tệp gốc trong tai-lieu/<id>/, 0 lưu ý với bài đúng, mã 2 khi lỗi cấu trúc; --json', { skip: NO_EVALS || noTable }, () => {
  const { dir, root } = tmpProject();
  try {
    const cli = (...args) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, encoding: 'utf8' });
    // Chưa có tệp gốc: chỉ kiểm cấu trúc, báo rõ
    let r = cli('verify', GOLD_ID);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /không có nguồn để đối chiếu/);
    fs.mkdirSync(path.join(root, 'tai-lieu', GOLD_ID), { recursive: true });
    fs.copyFileSync(path.join(FIX, 'handout.pdf'), path.join(root, 'tai-lieu', GOLD_ID, 'btvn-buoi-12.pdf'));
    r = cli('verify', GOLD_ID, '--json');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const j = JSON.parse(r.stdout);
    assert.deepEqual([j.errors.length, j.flags.length, j.notes.length], [0, 0, 0]);
    assert.equal(fs.existsSync(path.join(root, '.tmp', 'extract')), false, 'verify chỉ đọc cache sẵn có, không tự tạo .tmp/extract');
    // Lỗi cấu trúc: số câu lặp → mã 2
    const f = path.join(root, 'content', 'sessions', GOLD_ID, 'session.json');
    const s = JSON.parse(fs.readFileSync(f, 'utf8'));
    s.exercises[0].questions[1].no = s.exercises[0].questions[0].no;
    fs.writeFileSync(f, JSON.stringify(s, null, 2));
    r = cli('verify', GOLD_ID);
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stdout, /✖/);
    // read PDF in chữ + cờ và nhắc render trang không có lớp chữ
    r = cli('read', path.join('tools', 'evals', 'fixtures', 'v2', 'edge.pdf'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /render/);
    assert.ok(fs.readdirSync(path.join(root, '.tmp', 'extract')).some((f) => f.endsWith('edge.pdf.json')), 'read lưu bản trích xuất');
    // convert, render: tệp sai loại bị từ chối rõ ràng (không mở Office)
    r = cli('convert', path.join('tools', 'evals', 'fixtures', 'v2', 'handout.pdf'));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /convert chỉ đổi tệp Office cũ/);
    r = cli('render', path.join('tools', 'evals', 'fixtures', 'v2', 'handout.docx'));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /render chỉ nhận PDF hoặc ảnh/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Windows: render cắt trang PDF và OCR tiếng Anh (NHIP_TEST_WINDOWS=1)', { skip: process.env.NHIP_TEST_WINDOWS === '1' ? NO_EVALS : 'đặt NHIP_TEST_WINDOWS=1 để chạy (dùng PowerShell, WinRT)' }, async () => {
  const { renderPages } = await import('../lib/win.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-render-'));
  try {
    const r = renderPages({ pdf: path.join(FIX, 'handout.pdf'), outDir: out, pages: [1], dpi: 150 });
    assert.equal(r.ok, true, JSON.stringify(r));
    const ocr = JSON.parse(fs.readFileSync(path.join(out, 'p1.ocr.json'), 'utf8').replace(/^﻿/, ''));
    assert.ok(ocr.lines.some((l) => /quarterly budget report/i.test(l.text)));
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

const POPPLER = { skip: NO_EVALS || (variant === 'poppler' ? false : 'chỉ chạy khi máy có pdftotext bản Poppler') };
const XPDF = { skip: NO_EVALS || (variant === 'xpdf' ? false : 'chỉ chạy khi máy có pdftotext bản xpdf (Git for Windows)') };
const handoutPdf = () => path.join(FIX, 'handout.pdf');

test('pdftotext bản Poppler: runPdftotext(…, "table") vẫn báo rõ cần bản xpdf, không báo nhầm "PDF có mật khẩu"; chế độ mặc định và -raw đọc được lớp chữ', POPPLER, () => {
  assert.throws(() => runPdftotext(handoutPdf(), 'table'), (e) => e.code === 'NO_TABLE' && /xpdf/.test(e.message) && !/mật khẩu/.test(e.message));
  assert.ok(runPdftotext(handoutPdf()).length > 0, 'chế độ mặc định vẫn đọc được lớp chữ');
  assert.ok(runPdftotext(handoutPdf(), 'raw').length > 0, 'chế độ -raw vẫn đọc được lớp chữ');
});

test('pdftotext bản Poppler: readPdf không dừng ở NO_TABLE mà đọc chữ bằng chế độ mặc định, -raw và -layout, không dựng bảng, kèm cờ NO_TABLE nói rõ cần bản xpdf', POPPLER, () => {
  const r = readPdf(handoutPdf());
  assert.deepEqual(r.tables, [], 'không dựng được bảng');
  assert.deepEqual(r.flags.map((f) => f.code), ['NO_TABLE']);
  assert.match(r.flags[0].detail, /^bảng không dựng lại được \(pdftotext bản Poppler\); cần bản xpdf đi kèm Git for Windows để dựng bảng/);
  assert.equal(r.flags[0].detail, NO_TABLE_FLAG.detail);
  assert.match(r.tool, /^poppler pdftotext [\d.]+ \(mặc định, -raw, -layout; không có -table\)$/);
  assert.equal(r.pages.length, 4);
  // không có bản -table thì trang hai cột nhận ra bằng -layout: trang 3 (Part 7, bài đọc hai cột), không trang nào khác
  assert.deepEqual(r.pages.map((pg) => pg.twoColumns), [false, false, true, false]);
  assert.deepEqual(r.pages.map((pg) => pg.flags.some((f) => f.code === 'TWO_COLUMNS')), [false, false, true, false]);
  assert.ok(r.pages.every((pg) => pg.modes.default && pg.modes.raw), 'hai chế độ đều có chữ');
  assert.ok(r.pages[0].text.includes('The quarterly budget report must be submitted'), 'chữ của đề đọc được');
  // trang hai cột: cột trái hết rồi cột phải rồi mới tới câu hỏi dưới bài đọc, hai cột cách nhau dòng trống
  const t3 = r.pages[2].text;
  const at = (x) => t3.indexOf(x);
  assert.ok(at('for evening access.') > 0 && at('for evening access.') < at('To support the longer hours') && at('is free for all members.') < at('147. Why is the library changing its hours?'), t3);
  assert.match(t3, /schedules\.”\n\nTo support the longer hours/, 'dòng trống giữa cột trái và cột phải: không nối dòng cuối cột trái vào đầu cột phải');
  assert.match(t3, /self-checkout station/, 'gạch nối cuối dòng giữ như tệp gốc và nối liền');
  // trang không có lớp chữ vẫn được báo như trước
  const edge = readPdf(path.join(FIX, 'edge.pdf'));
  assert.ok(edge.pages.some((pg) => pg.textLayer === false) && edge.flags.some((f) => f.code === 'NO_TABLE'));
});

test('pdftotext bản Poppler: extractFile và lệnh read in chữ kèm ▲ NO_TABLE, mã thoát 0 (không còn dừng ở lỗi); bản trích xuất ghi cờ cho verify', POPPLER, () => {
  const { dir, root } = tmpProject();
  try {
    const { ex } = extractFile(handoutPdf(), { root });
    assert.deepEqual(ex.flags.filter((f) => f.code === 'NO_TABLE').map((f) => f.page), [undefined], 'cờ của cả tệp, không thuộc trang nào');
    assert.deepEqual(ex.tables, []);
    assert.ok(ex.markdown.includes('101. The quarterly budget report must be submitted') && !ex.markdown.includes('Bảng ('), 'có chữ, không có bảng dựng lại');
    assert.match(ex.markdown, /<!-- Trang 3\/4 \(hai cột\) -->/, 'trang hai cột ghi chú như bản xpdf');
    assert.deepEqual(ex.flags.filter((f) => f.code === 'TWO_COLUMNS').map((f) => f.page), [3]);
    assert.deepEqual(pageCorpus(ex).flatMap((p) => p.tables), [], 'verify không có bảng để so từng ô');
    const cli = (...args) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
    const r = cli('read', path.join('tools', 'evals', 'fixtures', 'v2', 'handout.pdf'));
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /101\. The quarterly budget report must be submitted/);
    assert.match(r.stderr, /▲ NO_TABLE: bảng không dựng lại được \(pdftotext bản Poppler\); cần bản xpdf đi kèm Git for Windows để dựng bảng/);
    assert.ok(!/mật khẩu|Không đọc được/.test(r.stderr), r.stderr);
    // --out và --json của verify: tệp PDF đọc được, nhắc bảng từ vựng có thể bị báo nhầm
    const id = GOLD_ID;
    fs.mkdirSync(path.join(root, 'tai-lieu', id), { recursive: true });
    fs.copyFileSync(handoutPdf(), path.join(root, 'tai-lieu', id, 'btvn-buoi-12.pdf'));
    const v = cli('verify', id, '--json');
    assert.equal(v.status, 0, v.stdout + v.stderr);
    const j = JSON.parse(v.stdout);
    assert.deepEqual(j.errors, []);
    assert.ok(j.sources.some((x) => /btvn-buoi-12\.pdf$/.test(x)), 'đọc được PDF làm nguồn đối chiếu');
    assert.ok(j.notes.some((n) => /^btvn-buoi-12\.pdf: bảng không dựng lại được \(pdftotext bản Poppler\)/.test(n)), JSON.stringify(j.notes));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pdftotext bản xpdf: readPdf dựng bảng, không có cờ NO_TABLE', XPDF, () => {
  const r = readPdf(handoutPdf());
  assert.ok(r.tables.length > 0, 'có bảng dựng lại');
  assert.deepEqual(r.flags, []);
  assert.match(r.tool, /^xpdf pdftotext .*\(mặc định, -raw, -table\)$/);
});

// Tệp thực thi giả đóng vai pdftotext không nhận -table và không tự nhận là Poppler (-v không in tên bản): đường lùi vẫn phải chạy
test('readPdf: pdftotext không nhận tùy chọn -table (báo Usage, không rõ bản nào) thì cũng đọc tiếp không bảng, kèm cờ NO_TABLE; lỗi khác vẫn dừng', { skip: NO_EVALS || (process.platform === 'win32' ? 'tệp thực thi giả là sh, chỉ chạy ngoài Windows' : false) }, () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-fake-pdftotext-'));
  try {
    const fake = path.join(dir, 'pdftotext');
    const script = [
      '#!/bin/sh',
      'for a in "$@"; do',
      '  case "$a" in',
      '    -v) echo "fake 1.0" >&2; exit 0;;',
      '    -table) echo "Usage: pdftotext [options] <PDF-file> [<text-file>]" >&2; exit 1;;',
      '    -fail) echo "Syntax Error: hỏng" >&2; exit 1;;',
      '  esac',
      'done',
      'printf "Trang mot co du chu de dem la khong it hon ba muoi ky tu.\\n\\fTrang hai cung co du chu de duoc xem la co lop chu.\\n\\f"',
    ].join('\n');
    fs.writeFileSync(fake, script, { mode: 0o755 });
    const r = readPdf(handoutPdf(), { exe: fake });
    assert.deepEqual([r.tables, r.flags.map((f) => f.code), r.pages.length, r.pages.every((pg) => pg.textLayer)], [[], ['NO_TABLE'], 2, true]);
    assert.equal(r.tool, 'pdftotext (mặc định, -raw, -layout; không có -table)', 'không biết là bản nào thì không gọi là Poppler');
    assert.ok(r.pages.every((pg) => pg.twoColumns === false), 'chữ của tệp giả không có hai cột');
    assert.match(r.pages[1].text, /Trang hai cung co du chu/);
    // lỗi không phải NO_TABLE (tệp hỏng) thì không nuốt
    const bad = path.join(dir, 'hong.pdf');
    fs.writeFileSync(bad, 'khong phai pdf');
    const failing = path.join(dir, 'pdftotext-hong');
    fs.writeFileSync(failing, '#!/bin/sh\necho "Syntax Error: hỏng" >&2\nexit 1\n', { mode: 0o755 });
    assert.throws(() => readPdf(bad, { exe: failing }), /pdftotext không đọc được tệp: tệp PDF hỏng/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Trang hai cột khi không có -table (pdftotext bản Poppler): nhận ra và ghép cột bằng -layout ----------
// Bản -layout dựng sẵn: mỗi phần tử là một dòng, hoặc [trái, phải] (cột phải bắt đầu ở ký tự 52). Chạy được ở mọi máy, kể cả không có pdftotext.
const GUTTER = 52;
const layoutOf = (rows) => rows.map((r) => (Array.isArray(r) ? r[0].padEnd(GUTTER) + r[1] : r)).join('\n');
/** Hai cột đặt cạnh nhau từng dòng: dòng chỉ có một cột thì để trống cột kia. */
const sideBySide = (left, right) => Array.from({ length: Math.max(left.length, right.length) }, (_, i) => (left[i] && right[i] ? [left[i], right[i]] : left[i] ? left[i] : ' '.repeat(GUTTER) + right[i]));
const ARTICLE_LEFT = ['Riverside Library will stay open', 'until 9 PM on weekdays, two hours', 'later than its current closing time.', 'The change follows a survey in which', 'more than 60 percent of members asked', 'for evening access.'];
const ARTICLE_RIGHT = ['To support the longer hours, the', 'library will hire four part-time', 'assistants and introduce a self-', 'checkout station near the entrance.', 'The upgrade is funded by a grant from', 'the Riverside Community Foundation.', 'Registration opens on October 1.'];
const ASKED = ['147. Why is the library changing its hours?', '(A) To reduce its operating costs', '(B) To respond to requests from members'];
const HEAD = ['PART 7 - Reading Comprehension', 'Questions 147-149 refer to the following article.', 'Riverside Library to Extend Opening Hours'];
/** mergeColumns của các dòng dựng sẵn, các dòng trống liền nhau thành một, bỏ dòng trống cuối. */
const merged = (rows) => mergeColumns(layoutOf(rows)).replace(/\n{3,}/g, '\n\n').trimEnd();

test('isTwoColumn: bản -layout hai cột (từ 4 dòng có hai đoạn dài, cùng một cột) là trang hai cột; ít dòng, đoạn ngắn (lựa chọn song song) hay một cột thì không', () => {
  assert.equal(isTwoColumn(layoutOf(sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT))), true);
  assert.equal(isTwoColumn(layoutOf(sideBySide(ARTICLE_LEFT.slice(0, 3), ARTICLE_RIGHT.slice(0, 3)))), false, 'chỉ 3 dòng');
  assert.equal(isTwoColumn(layoutOf(sideBySide(['(A) until', '(B) within', '(C) by', '(D) since', '(E) none'], ['(A) a', '(B) an', '(C) the', '(D) some', '(E) all']))), false, 'đoạn ngắn');
  assert.equal(isTwoColumn(ARTICLE_LEFT.join('\n')), false, 'một cột');
  assert.equal(isTwoColumn(''), false);
});

test('mergeColumns: cột trái hết rồi tới cột phải; đầu trang, tiêu đề giữa trang và khối câu hỏi dưới bài giữ nguyên chỗ; mỗi khối cách nhau dòng trống', () => {
  const rows = [HEAD[0], HEAD[1], `${' '.repeat(16)}${HEAD[2]}`, ...sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT), '', '', ...ASKED.map((l, i) => (i ? `    ${l}` : l))];
  assert.equal(merged(rows), [...HEAD, '', ...ARTICLE_LEFT, '', ...ARTICLE_RIGHT, '', ...ASKED].join('\n'));
  // thụt đầu dòng của cột trái và khoảng trắng thừa cuối dòng không đổi kết quả
  const base = merged(sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT));
  assert.equal(merged(sideBySide(ARTICLE_LEFT.map((l) => `  ${l}`), ARTICLE_RIGHT).map((r) => (Array.isArray(r) ? [r[0], `${r[1]}   `] : r))), base);
  // chữ vắt qua khe giữa hai cột (đoạn suốt trang) không bị cắt đôi: chỉ có dấu cách đơn giữa các từ, không có khe ba dấu cách
  const sentence = 'A very long sentence that runs across the whole width of the page and is never split in two.';
  assert.equal(merged([...sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT), sentence]), [...ARTICLE_LEFT, '', ...ARTICLE_RIGHT, '', sentence].join('\n'));
});

test('mergeColumns: đuôi của vùng hai cột — cột phải dài hơn, cột trái dài hơn (liền mạch), khối sau dòng trống, khối câu hỏi đánh số dưới bài đọc', () => {
  const more = ['Many members work during the day, so', 'evenings are the only time they can visit.'];
  // cột phải dài hơn cột trái: các dòng cuối chỉ có cột phải vẫn là cột phải
  assert.equal(merged(sideBySide(ARTICLE_LEFT.slice(0, 5), ARTICLE_RIGHT)), [...ARTICLE_LEFT.slice(0, 5), '', ...ARTICLE_RIGHT].join('\n'));
  // cột trái dài hơn cột phải (bài kết thúc giữa cột phải): phần dưới của cột trái vẫn là cột trái
  assert.equal(merged(sideBySide([...ARTICLE_LEFT, ...more], ARTICLE_RIGHT.slice(0, 6))), [...ARTICLE_LEFT, ...more, '', ...ARTICLE_RIGHT.slice(0, 6)].join('\n'));
  // sau dòng trống là khối khác của trang: đọc sau hai cột
  assert.equal(merged([...sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT), '', 'Please turn the page.', 'Thank you.']), [...ARTICLE_LEFT, '', ...ARTICLE_RIGHT, '', 'Please turn the page.', 'Thank you.'].join('\n'));
  // câu hỏi đánh số liền ngay dưới bài đọc (không dòng trống ngăn) là khối khác; dòng cuối của cột trái ngay trước đó vẫn là cột trái
  assert.equal(merged([...sideBySide(ARTICLE_LEFT, ARTICLE_RIGHT.slice(0, 5)), ...ASKED]), [...ARTICLE_LEFT, '', ...ARTICLE_RIGHT.slice(0, 5), '', ...ASKED].join('\n'));
  assert.equal(merged([...sideBySide(ARTICLE_LEFT.slice(0, 5), ARTICLE_RIGHT.slice(0, 5)), ...ASKED]), [...ARTICLE_LEFT.slice(0, 5), '', ...ARTICLE_RIGHT.slice(0, 5), '', ...ASKED].join('\n'));
  // vùng mà hai cột đều là câu hỏi đánh số (Part 5, 6): câu hỏi ở đuôi cột trái vẫn là cột trái
  const stems = (from) => [0, 1, 2, 3, 4].flatMap((k) => [`${from + k}. The report must be submitted ___ Friday.`, '(A) until', '(B) within', '(C) by', '(D) since']);
  assert.equal(merged(sideBySide([...stems(101), '(E) extra option at the end'], stems(106))), [...stems(101), '(E) extra option at the end', '', ...stems(106)].join('\n'));
});

test('mergeColumns: dòng vắt qua khe chia trang thành các vùng ghép riêng; vùng dưới 3 dòng hai cột giữ nguyên chỗ; trang một cột hay thiếu dòng thì null (giữ cách đọc cũ)', () => {
  const heading = `${' '.repeat(20)}Second Notice and the notes that follow`;
  const L1 = ARTICLE_LEFT.slice(0, 4), R1 = ARTICLE_RIGHT.slice(0, 4);
  const L2 = ['Notice B left one is here', 'Notice B left two goes on', 'Notice B left three goes on', 'Notice B left four ends'];
  const R2 = ['Notice B right one is also', 'Notice B right two goes on', 'Notice B right three goes on', 'Notice B right four ends'];
  // hai khối hai cột chồng nhau, ngăn bằng tiêu đề giữa trang: trái 1, phải 1, tiêu đề, trái 2, phải 2
  assert.equal(merged([...sideBySide(L1, R1), '', heading, '', ...sideBySide(L2, R2)]), [...L1, '', ...R1, '', heading.trim(), '', ...L2, '', ...R2].join('\n'));
  // vùng thứ hai chỉ có 2 dòng "trái | phải": không ghép, hai đoạn của dòng cách nhau một dấu cách; vùng đủ dòng vẫn ghép
  assert.equal(merged([...sideBySide(L1, R1), '', heading, '', ...sideBySide(L2.slice(0, 2), R2.slice(0, 2))]),
    [...L1, '', ...R1, '', heading.trim(), '', 'Notice B left one is here Notice B right one is also', 'Notice B left two goes on Notice B right two goes on'].join('\n'));
  // không phải trang hai cột, hoặc không đủ dòng để nhận ra: null
  assert.equal(mergeColumns(ARTICLE_LEFT.join('\n')), null);
  assert.equal(mergeColumns(''), null);
  assert.equal(mergeColumns(layoutOf(sideBySide(ARTICLE_LEFT.slice(0, 3), ARTICLE_RIGHT.slice(0, 3)))), null);
});

// PDF tối thiểu (Helvetica, không nhúng font): mỗi trang là dãy { x, y, size, text } ghi đúng thứ tự cho trước, nên thử được luồng nội dung xen kẽ cột
function pdfOf(pages) {
  const objs = [];
  const add = (o) => { objs.push(o); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('PAGES');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = [];
  for (const items of pages) {
    const content = items.map(({ x, y, size = 11, text }) => `BT /F1 ${size} Tf ${x} ${y} Td (${text.replace(/[()\\]/g, (c) => `\\${c}`)}) Tj ET`).join('\n');
    const c = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    kids.push(`${add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${c} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`)} 0 R`);
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
const place = (x, y0, lines, { size = 11, step = 14 } = {}) => lines.map((text, i) => ({ x, y: y0 - i * step, size, text }));
/** Xen kẽ từng dòng trái, phải: cách nhiều trình soạn thảo ghi luồng nội dung của trang hai cột (thứ tự -raw bị trộn). */
const zip = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);
const squeeze = (s) => s.replace(/\s+/g, ' ').trim();
const POPPLER_ONLY = { skip: variant === 'poppler' ? false : 'chỉ chạy khi máy có pdftotext bản Poppler' };
/** Ghi các PDF dựng tại chỗ ({ tên: trang[] }) vào thư mục tạm, chạy fn({ tên: đường dẫn }), rồi xoá. */
function withPdfs(files, fn) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-twocol-'));
  try {
    const paths = {};
    for (const [name, pages] of Object.entries(files)) { paths[name] = path.join(dir, `${name}.pdf`); fs.writeFileSync(paths[name], pdfOf(pages)); }
    return fn(paths);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('pdftotext bản Poppler: trang hai cột có luồng nội dung xen kẽ cột (-raw trộn hai cột) đọc đúng thứ tự — cột trái, cột phải, rồi khối câu hỏi; luồng đúng thứ tự cho cùng chữ', POPPLER_ONLY, () => {
  const head = [{ x: 72, y: 740, size: 14, text: HEAD[0] }, { x: 72, y: 720, text: HEAD[1] }, { x: 150, y: 696, size: 13, text: HEAD[2] }];
  const left = place(72, 670, ARTICLE_LEFT), right = place(320, 670, ARTICLE_RIGHT);
  const asked = place(72, 540, ASKED);
  withPdfs({ interleaved: [[...head, ...zip(left, right), ...asked]], ordered: [[...head, ...left, ...right, ...asked]] }, ({ interleaved, ordered }) => {
    const a = readPdf(interleaved).pages[0], b = readPdf(ordered).pages[0];
    // điều kiện của bài toán: -raw của PDF xen kẽ nối dòng trái với dòng phải
    assert.match(a.modes.raw, /Riverside Library will stay open To support the longer hours, the/);
    for (const pg of [a, b]) {
      assert.equal(pg.twoColumns, true);
      assert.deepEqual(pg.flags.map((f) => f.code).sort(), ['LINE_END_HYPHEN', 'TWO_COLUMNS']);
      assert.match(pg.flags.find((f) => f.code === 'TWO_COLUMNS').detail, /-layout.*Poppler.*trái trước cột phải/);
      assert.match(pg.flags.find((f) => f.code === 'LINE_END_HYPHEN').detail, /self-checkout/, 'gạch nối soi trên bản đã ghép cột');
      assert.equal(squeeze(pg.text), squeeze([...HEAD, ARTICLE_LEFT.join(' '), ARTICLE_RIGHT.join(' ').replace('self- checkout', 'self-checkout'), ...ASKED].join(' ')));
    }
    assert.equal(a.text, b.text, 'chữ hiển thị chỉ theo vị trí trên trang, không theo thứ tự ghi trong tệp');
  });
});

test('pdftotext bản Poppler: trang hai cột câu hỏi (Part 5) xen kẽ cột — hết cột trái (kể cả dòng đuôi) rồi tới cột phải; trang một cột và trang chưa đủ dòng hai cột đọc như cũ (-raw)', POPPLER_ONLY, () => {
  const stems = ['The quarterly report must be submitted ___ Friday.', 'Ms. Nguyen has worked at the branch ___ 2019.', 'Please contact the manager ___ you need help.', 'All employees are required to attend ___ meeting.', 'The new policy will take effect ___ next month.', 'The shipment was delayed ___ bad weather.', 'Customers may return items ___ thirty days.', 'The director spoke ___ about the new plan.', 'Our team completed the project ___ schedule.', 'The report was written ___ the finance staff.'];
  const options = [['until', 'within', 'by', 'since'], ['for', 'during', 'from', 'since'], ['if', 'but', 'so', 'or'], ['a', 'an', 'the', 'some'], ['at', 'on', 'in', 'from'], ['because of', 'although', 'so that', 'in case'], ['within', 'during', 'while', 'until'], ['briefly', 'brief', 'briefer', 'briefness'], ['ahead of', 'ahead', 'before of', 'front'], ['by', 'with', 'from', 'to']];
  const block = (k) => [`${101 + k}. ${stems[k]}`, ...options[k].map((o, i) => `(${'ABCD'[i]}) ${o}`)];
  const leftCol = [0, 1, 2, 3, 4].flatMap(block).concat('(E) extra option at the end'), rightCol = [5, 6, 7, 8, 9].flatMap(block);
  const small = { size: 9, step: 12 };
  // ba dòng văn xuôi hai cột: chưa đủ để coi là trang hai cột; một cột
  const three = [[...place(72, 700, ARTICLE_LEFT.slice(0, 3)), ...place(320, 700, ARTICLE_RIGHT.slice(0, 3))]];
  const single = [place(72, 700, ['The quarterly budget report must be submitted by Friday at five.', 'Please send it to the finance department with all the receipts.', 'Late reports will not be accepted without a signed note.'])];
  withPdfs({ part5: [[{ x: 72, y: 740, size: 14, text: 'PART 5' }, ...zip(place(72, 700, leftCol, small), place(320, 700, rightCol, small))]], three, single }, (f) => {
    const pg = readPdf(f.part5).pages[0];
    assert.equal(pg.twoColumns, true);
    const pos = (x) => pg.text.indexOf(x);
    assert.ok(pos('101. The quarterly') > 0 && pos('105. The new policy') < pos('(E) extra option at the end') && pos('(E) extra option at the end') < pos('106. The shipment') && pos('106. The shipment') < pos('110. The report'), pg.text);
    assert.equal(squeeze(pg.text), squeeze(`PART 5 ${[...leftCol, ...rightCol].join(' ')}`));
    for (const file of [f.three, f.single]) {
      const p = readPdf(file).pages[0];
      assert.equal(p.twoColumns, false);
      assert.ok(!p.flags.some((x) => x.code === 'TWO_COLUMNS'));
      assert.equal(p.text, blanksToApp(reflow(p.modes.raw)), 'như trước: nối lại dòng bị ngắt của bản -raw');
    }
  });
});

// Tệp thực thi giả: không có -table (Usage), -layout hỏng riêng chế độ này; chữ của hai chế độ kia vẫn đọc được
test('readPdf: -layout lỗi thì không dừng: đọc theo -raw như trước (không nhận ra trang hai cột), tool không ghi -layout', { skip: process.platform === 'win32' ? 'tệp thực thi giả là sh, chỉ chạy ngoài Windows' : false }, () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-fake-layout-'));
  try {
    const fake = path.join(dir, 'pdftotext');
    fs.writeFileSync(fake, [
      '#!/bin/sh',
      'for a in "$@"; do',
      '  case "$a" in',
      '    -v) echo "fake 1.0" >&2; exit 0;;',
      '    -table) echo "Usage: pdftotext [options] <PDF-file> [<text-file>]" >&2; exit 1;;',
      '    -layout) echo "Syntax Error: -layout hỏng" >&2; exit 1;;',
      '  esac',
      'done',
      'printf "Trang mot co du chu de dem la khong it hon ba muoi ky tu.\\n\\f"',
    ].join('\n'), { mode: 0o755 });
    const r = readPdf(path.join(dir, 'khong-doc-tep-nay.pdf'), { exe: fake });
    assert.equal(r.tool, 'pdftotext (mặc định, -raw; không có -table)');
    assert.deepEqual([r.pages.length, r.pages[0].twoColumns, r.flags.map((f) => f.code)], [1, false, ['NO_TABLE']]);
    assert.match(r.pages[0].text, /^Trang mot co du chu/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
