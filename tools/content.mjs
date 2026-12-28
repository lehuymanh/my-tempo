#!/usr/bin/env node
/**
 * CLI nội dung lớp, không phụ thuộc thư viện ngoài (Node ≥ 18). Danh sách lệnh: node tools/content.mjs help
 *
 * Mã thoát: 0 ổn · 1 có lỗi · 2 lỗi trả về cho agent (chế độ hook)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  PATHS, ROOT, rel, loadAll, check, compile, writeOut, slugify, slugFile, fold, parseVocabText, sessionTemplate, readJSON,
  writeJSON, realDate, localToday, weekday, guessDate, closestExamples, parseAnswerKey, applyAnswers, sessionStats,
  parseExplainText, applyExplains, explainWorklist,
  buildState, ANSWER_SOURCES, realPath, findProjectRoot, isSessionId, isInside, vocabRowProblem, COPY_MARKER, todaySource, scratchRefs,
} from './lib/content.mjs';
import { docxToMarkdown, isOle } from './lib/docx.mjs';
import { ACCENTS } from './lib/content.mjs';
import { runAudio, UsageError, ACCENT_LABEL } from './lib/audio.mjs';
import { listImages, pickImage, autoImages, reviewSheet } from './lib/images.mjs';
import { createClient, NetError, fixtureFetch } from './lib/wikimedia.mjs';
import { detectKind, extractFile, pageCorpus, stemName } from './lib/extract.mjs';
import { buildCorpus, verifySession, isDocKeyed } from './lib/provenance.mjs';
import { reconcile } from './lib/reconcile.mjs';
import { renderPages, officeConvert, OFFICE_APP, OFFICE_EXT, isWindows } from './lib/win.mjs';
import * as setupAi from './lib/setup-ai.mjs';
import { lookupIpa, ipaTodo, ipa2Todo, fillIpa, missingReason } from './lib/ipa.mjs';
import { loadCore, lookupCore } from './lib/dict-core.mjs';
import { mergeDict, dictProblems, dictPos, posMismatch } from './lib/dict.mjs';
import { clientsFromEnv, lookupOnline, fileCache } from './lib/dict-online.mjs';
import { checkWords } from './lib/spell.mjs';
import { cmdDictation, DICTATION_HELP, isSubtitleFile, subtitleSource } from './lib/dictation.mjs';
import { cmdMock, MOCK_HELP } from './lib/mock.mjs';

const tty = process.stdout.isTTY;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = c('31'), yellow = c('33'), green = c('32'), dim = c('2'), bold = c('1');

const BOOL_FLAGS = new Set(['json', 'force', 'no-resource', 'examples', 'overwrite', 'by-position', 'missing', 'hidden', 'ngoai-du-an', 'sapi', 'dry-run', 'list', 'no-ocr', 'apply', 'auto', 'xem', 'tach-khoang-lang', 'strict', 'online', 'yes', 'no-copy']);

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && a.length > 2) {
      const eq = a.indexOf('=');
      if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
      const k = a.slice(2);
      // Cờ bật/tắt không nhận giá trị, để "attach id --no-resource tệp.mp3" không nuốt tên tệp
      if (BOOL_FLAGS.has(k)) { out[k] = true; continue; }
      out[k] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else out._.push(a);
  }
  return out;
}

const str = (v) => (typeof v === 'string' ? v : '');
const shown = (p) => {
  const r = path.relative(ROOT, p);
  return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : p;
};
const size = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
/** SHA-1 theo luồng: video hàng GB không bị đọc cả vào bộ nhớ (readFileSync còn ném ERR_FS_FILE_TOO_LARGE với tệp > 2 GB). */
function sha1File(p) {
  const h = crypto.createHash('sha1');
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
/** 64 KB đầu của tệp: hai tệp cùng cỡ mà khác phần đầu thì khỏi băm cả hai. */
function headOf(p) {
  const fd = fs.openSync(p, 'r');
  try { const b = Buffer.alloc(64 * 1024); return b.subarray(0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
}
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// Đọc và ghi tệp chỉ trong phạm vi an toàn: lệnh này được phép chạy không cần hỏi, nên chính nó phải giữ ranh giới
const TMP = realPath(os.tmpdir());
const REAL_ROOT = realPath(ROOT);

/**
 * Tệp nguồn trong dự án hoặc thư mục tạm thì đọc/chép được; ngoài đó cần --ngoai-du-an (người học đưa đúng đường dẫn đó).
 * du-lieu/ (dữ liệu học, mã thông báo, sao lưu) cũng cần --ngoai-du-an như tools/lib/mock.mjs: agent không đọc khi người học
 * chưa nói rõ, và attach không chép nó vào tai-lieu/ (máy chủ phục vụ tai-lieu/ không cần cookie).
 */
function inputAllowed(abs, a, what) {
  const r = realPath(abs);
  if (a['ngoai-du-an']) return true;
  if (isInside(r, path.join(REAL_ROOT, 'du-lieu'))) {
    console.error(red(`${what} nằm trong du-lieu/ (dữ liệu học của người học): không đọc. Chỉ khi người học nói rõ thì chạy lại với --ngoai-du-an.`));
    return false;
  }
  if (isInside(r, REAL_ROOT) || isInside(r, TMP)) return true;
  console.error(red(`${what} nằm ngoài dự án (${abs}). Chỉ đọc tệp người học đã đưa đúng đường dẫn; khi đó chạy lại với --ngoai-du-an.`));
  return false;
}

/** Mã buổi từ đối số: bỏ "/" cuối và tiền tố content/sessions/; phải là tên thư mục dạng YYYY-MM-DD-slug. */
function sessionIdArg(raw) {
  const id = String(raw || '').replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (isSessionId(id)) return id;
  console.error(red(`Mã buổi "${raw || ''}" không hợp lệ: dùng tên thư mục trong content/sessions/ (dạng YYYY-MM-DD-slug, vd. 2026-09-25-part-5-gioi-tu; xem npm run list)`));
  return '';
}

/** Thời lượng (giây) của tệp WAV theo phần đầu RIFF; không phải WAV thì null. */
function wavSeconds(buf) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let byteRate = 0;
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4);
    if (id === 'fmt ' && p + 20 <= buf.length) byteRate = buf.readUInt32LE(p + 16);
    else if (id === 'data') return byteRate ? len / byteRate : null;
    p += 8 + len + (len & 1);
  }
  return null;
}

/** Lưu ý cho tệp âm thanh quá ngắn hoặc quá nhỏ (hỏng, cắt cụt, tệp im lặng của bài mẫu); ổn thì ''. */
function audioNote(abs, n) {
  if (!AUDIO_EXT.has(path.extname(abs).toLowerCase())) return '';
  let sec = null;
  if (/\.wav$/i.test(abs)) {
    try {
      const fd = fs.openSync(abs, 'r');
      const b = Buffer.alloc(Math.min(n, 64 * 1024));
      fs.readSync(fd, b, 0, b.length, 0);
      fs.closeSync(fd);
      sec = wavSeconds(b);
    } catch { /* không đọc được thì chỉ xét kích thước */ }
  }
  if ((sec == null || sec >= 3) && n >= 8 * 1024) return '';
  const len = sec == null ? '' : `${String(Math.round(sec * 100) / 100).replace('.', ',')} giây, `;
  return `âm thanh chỉ ${len}${size(n)}: có thể hỏng hoặc là tệp im lặng của bài mẫu; hỏi lại người học`;
}

/** Các tệp trong tai-lieu/ (tối đa 2 cấp thư mục) để nhận ra tệp đã được chép. */
function assetFiles() {
  const out = [];
  const walk = (dir, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const d of list) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (depth < 2) walk(p, depth + 1); } else if (d.isFile() && d.name.toLowerCase() !== 'readme.md') out.push({ abs: p, size: fs.statSync(p).size });
    }
  };
  walk(PATHS.assets, 0);
  return out;
}

/** Bản sao giống hệt từng byte của một tệp trong tai-lieu/ (so kích thước trước, rồi sha1). */
function copiesOf(abs, n, assets) {
  let h = '', head = null;
  return assets.filter((x) => x.size === n && path.resolve(x.abs) !== path.resolve(abs)
    && (head ||= headOf(abs)).equals(headOf(x.abs)) && (h ||= sha1File(abs)) === sha1File(x.abs)).map((x) => shown(x.abs));
}

function report(entries, { quiet = false } = {}) {
  let errors = 0, warnings = 0;
  const lines = [];
  for (const e of entries) {
    for (const x of e.errors) { errors++; lines.push(`${red('✖ lỗi')}  ${x.file}  ${x.msg}`); }
    for (const x of e.warnings) { warnings++; if (!quiet) lines.push(`${yellow('▲ lưu ý')} ${x.file}  ${x.msg}`); }
  }
  return { errors, warnings, text: lines.join('\n') };
}

/** Một dòng chỉ tới bài mẫu cùng dạng, in một lần ở cuối khi có lỗi. */
function exampleHint(entries) {
  const ex = closestExamples(entries);
  return ex.length ? `Mẫu cùng dạng để so cấu trúc: ${ex.join(', ')}` : '';
}

function cmdValidate(a) {
  const base = a.examples ? PATHS.examples : PATHS.sessions;
  const entries = check(loadAll(base));
  const r = report(entries);
  if (r.text) console.log(r.text);
  console.log(`${entries.length} ${a.examples ? 'bài mẫu' : 'buổi'} · ${r.errors ? red(`${r.errors} lỗi`) : green('0 lỗi')} · ${r.warnings} lưu ý`);
  const hint = r.errors && !a.examples ? exampleHint(entries) : '';
  if (hint) console.log(dim(hint));
  return r.errors ? 1 : 0;
}

/** Kiểm tra rồi ghi data/content.js nếu không có lỗi. Không in gì. */
function runBuild() {
  const entries = check(loadAll());
  const r = report(entries, { quiet: true });
  if (r.errors) return { code: 1, entries, r };
  const content = compile(entries);
  writeOut(content);
  return { code: 0, entries, r, content };
}

function counts(content) {
  const S = content.sessions;
  return {
    sessions: S.length,
    vocab: S.reduce((s, x) => s + x.vocab.length, 0),
    exercises: S.reduce((s, x) => s + x.exercises.length, 0),
    questions: S.reduce((s, x) => s + x.exercises.reduce((t, e) => t + (e.questions || []).length, 0), 0),
  };
}

function cmdBuild() {
  const res = runBuild();
  const r = report(res.entries);
  if (res.code) {
    if (r.text) console.error(r.text);
    console.error(red(`Không ghi data/content.js vì có ${r.errors} lỗi. Sửa lỗi rồi chạy lại.`));
    const hint = exampleHint(res.entries);
    if (hint) console.error(dim(hint));
    return 1;
  }
  if (r.text) console.log(r.text);
  const n = counts(res.content);
  console.log(`${green('✔')} ${rel(PATHS.out)} · ${n.sessions} buổi · ${n.vocab} từ · ${n.exercises} bài tập · ${n.questions} câu hỏi · hash ${res.content.hash}`);
  console.log(dim('Mở lại (hoặc tải lại) index.html để ứng dụng đồng bộ nội dung mới.'));
  return 0;
}

const effectiveDate = (e) => (e.json && typeof e.json.date === 'string' ? e.json.date : e.id.slice(0, 10));

/**
 * --parts: "5,6", "5 6" (trong ngoặc kép), "6-7", "6–7", "Part 5", "P5", "L" (Part 1–4), "R" (Part 5–7).
 * Trả về { parts } (đã sắp xếp, không trùng) hoặc { bad: phần không hiểu }.
 */
function parseParts(v) {
  if (v === undefined) return { parts: [] };
  if (typeof v !== 'string' || !v.trim()) return { bad: '(trống)' };
  const out = new Set();
  for (const tok of v.split(/[\s,;]+/).filter(Boolean)) {
    const t = tok.replace(/^(?:part|p)\.?/i, '');
    if (!t) continue; // chữ "Part" đứng riêng
    let m;
    if (/^l$/i.test(t)) [1, 2, 3, 4].forEach((p) => out.add(p));
    else if (/^r$/i.test(t)) [5, 6, 7].forEach((p) => out.add(p));
    else if ((m = t.match(/^([1-7])$/))) out.add(Number(m[1]));
    else if ((m = t.match(/^([1-7])[-–—]([1-7])$/)) && Number(m[1]) <= Number(m[2])) for (let p = Number(m[1]); p <= Number(m[2]); p++) out.add(p);
    else return { bad: tok };
  }
  return out.size ? { parts: [...out].sort((x, y) => x - y) } : { bad: v };
}

function cmdNew(a) {
  const date = a.date;
  const title = typeof a.title === 'string' ? a.title.normalize('NFC') : a.title;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !title || title === true) {
    console.error(red('Cần --date YYYY-MM-DD và --title "…"'));
    return 1;
  }
  if (a._.length > 1) {
    console.error(red(`Thừa đối số: ${a._.slice(1).join(' ')}. Nhiều Part viết liền: --parts 5,6; tiêu đề có dấu cách thì đặt trong ngoặc kép.`));
    return 1;
  }
  if (!realDate(date)) { console.error(red(`Ngày ${date} không tồn tại.`)); return 1; }
  if (a.time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(str(a.time))) { console.error(red(`--time phải có dạng HH:MM (24 giờ), vd. 19:00; nhận "${a.time}"`)); return 1; }
  if (String(title).trim().length < 3) { console.error(red('--title cần ít nhất 3 ký tự')); return 1; }
  const pp = parseParts(a.parts);
  if (pp.bad) { console.error(red(`--parts không hiểu "${pp.bad}"; dùng vd. 5,6 | 6-7 | L (Part 1–4) | R (Part 5–7)`)); return 1; }
  const slug = typeof a.slug === 'string' ? slugify(a.slug) : slugify(title);
  const id = `${date}-${slug}`;
  const dir = path.join(PATHS.sessions, id);
  if (fs.existsSync(dir)) { console.error(red(`Đã tồn tại: ${rel(dir)}. Thêm nội dung vào thư mục đó.`)); return 1; }
  // Một ngày một buổi: thêm vào buổi đã có thay vì tạo trùng (hai lớp cùng ngày thì dùng --force)
  const same = loadAll().filter((e) => effectiveDate(e) === date);
  if (same.length && !a.force) {
    console.error(red(`Đã có buổi ngày ${date}: ${same.map((e) => rel(e.dir)).join(', ')}`));
    console.error('Thêm nội dung vào thư mục đó thay vì tạo buổi mới. Nếu thật sự có hai buổi cùng ngày, chạy lại với --force.');
    return 1;
  }
  fs.mkdirSync(dir, { recursive: true });
  writeJSON(path.join(dir, 'session.json'), sessionTemplate({ date, title, parts: pp.parts, time: typeof a.time === 'string' ? a.time : '' }));
  // Không ghi tiêu đề: trang buổi học đã hiện tiêu đề, và lesson.md chỉ có tiêu đề sẽ bị tính là đã có bài học
  fs.writeFileSync(path.join(dir, 'lesson.md'), '<!-- Nội dung bài học (Markdown). Để trống nếu buổi chỉ có bài tập. -->\n', 'utf8');
  console.log(`${green('✔')} Tạo ${rel(dir)}/session.json và lesson.md (${weekday(date)} ${date})`);
  console.log(dim(`Tiếp: có tệp gốc (DOCX, PDF, ảnh, audio) thì node tools/content.mjs attach ${id} <tệp…>; đọc session.json và lesson.md vừa tạo trước khi sửa (công cụ sửa tệp của agent thường đòi đọc trước), rồi viết nội dung theo docs/agent/them-bai-hoc.md`));
  return 0;
}

/** Đọc session.json của một buổi; lỗi thì in lý do và trả về null (không ghi gì). */
function openSession(raw) {
  const id = sessionIdArg(raw);
  if (!id) return null;
  const file = path.join(PATHS.sessions, id, 'session.json');
  if (!fs.existsSync(file)) {
    console.error(red(`Không có buổi "${id}" (thiếu ${rel(file)}). Xem các buổi: npm run list`));
    return null;
  }
  let json;
  try { json = readJSON(file); } catch (e) {
    console.error(red(e.duplicate ? `${rel(file)}: ${e.message}. Sửa tay rồi chạy lại (lệnh không ghi gì).` : `${rel(file)} không phải JSON hợp lệ: ${e.message}`));
    return null;
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    console.error(red(`${rel(file)} phải là một đối tượng { "date": …, "title": … }. Sửa tay rồi chạy lại.`));
    return null;
  }
  return { id, file, json };
}

const nulMessage = (p) => `${p} có ký tự NUL: bảng mã không phải UTF-8 (hoặc UTF-16 có BOM). Mở tệp rồi lưu lại dạng UTF-8 (Excel: "CSV UTF-8") và đọc lại.`;

/**
 * Đọc tệp chữ (hoặc stdin "-") cho answers/vocab: giải mã UTF-8/UTF-16 có BOM, chuẩn hoá NFC. Từ chối DOCX, PDF,
 * ảnh, tệp nén và tệp lẫn ký tự NUL: đọc byte nén như chữ từng ghi ra đáp án ngẫu nhiên.
 */
function readInput(src, a) {
  const name = src === '-' ? 'stdin' : src;
  const hint = 'không phải tệp chữ. Đọc nó trước (DOCX: node tools/content.mjs read <tệp>; PDF, ảnh: công cụ Read của agent), rồi chỉ truyền các dòng cần dùng qua stdin (-)';
  let buf;
  try {
    if (src === '-') buf = fs.readFileSync(0);
    else {
      const abs = path.resolve(src);
      const ext = path.extname(abs).toLowerCase();
      if (NOT_TEXT_EXT.has(ext)) { console.error(red(`${src} là tệp ${ext}, ${hint}.`)); return null; }
      if (!inputAllowed(abs, a, src)) return null;
      buf = fs.readFileSync(abs);
    }
  } catch (e) {
    console.error(red(`Không đọc được ${name}: ${e.code === 'ENOENT' ? 'không có tệp này' : e.code === 'EISDIR' ? 'đó là thư mục' : e.message}`));
    return null;
  }
  const kind = buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50 ? 'tệp nén (DOCX, XLSX, ZIP)'
    : isOle(buf) ? 'tệp Office cũ (.doc, .xls)' : buf.subarray(0, 5).toString('latin1') === '%PDF-' ? 'tệp PDF' : '';
  if (kind) { console.error(red(`${name} là ${kind}, ${hint}.`)); return null; }
  const text = decodeText(buf);
  if (text == null) { console.error(red(nulMessage(name))); return null; }
  return { text: text.normalize('NFC') };
}

const VOCAB_FIELDS = { meaning: 'nghĩa', pos: 'loại từ', ipa: 'phiên âm', example: 'ví dụ' };
const rowText = (r) => `${r.word}${r.meaning ? ` → ${r.meaning}` : ''}${r.pos ? ` · ${r.pos}` : ''}${r.ipa ? ` · ${r.ipa}` : ''}${r.example ? ` · ${cut(r.example, 50)}` : ''}`;

function cmdVocab(a) {
  const [id, src] = a._.slice(1);
  if (!id || !src) { console.error(red('Dùng: node tools/content.mjs vocab <session-id> <tệp.txt | ->')); return 1; }
  const s = openSession(id);
  if (!s) return 1;
  const json = s.json;
  json.vocab = json.vocab ?? [];
  if (!Array.isArray(json.vocab)) { console.error(red(`"vocab" trong ${rel(s.file)} phải là mảng [ … ]. Sửa tay rồi chạy lại.`)); return 1; }
  const input = readInput(src, a);
  if (!input) return 1;
  const rows = parseVocabText(input.text, { csv: /\.csv$/i.test(src) });
  if (!rows.length) { console.error(red(`Không đọc được từ nào từ ${src === '-' ? 'stdin' : src}. Mỗi dòng: "word - nghĩa", hoặc các cột cách nhau bằng tab.`)); return 1; }
  // Dòng đọc ra sai cột (thiếu nghĩa, cột STT, hàng tiêu đề, nghĩa là loại từ): không ghi gì, để không có thẻ rác
  const bad = rows.map((r) => [r, vocabRowProblem(r)]).filter(([, why]) => why);
  if (bad.length) {
    console.error(red(`✖ ${bad.length} dòng đọc ra có vẻ sai, không ghi gì:`));
    for (const [r, why] of bad.slice(0, 10)) console.error(`  ${rowText(r)}  (${why})`);
    if (bad.length > 10) console.error(`  +${bad.length - 10} dòng nữa`);
    console.error('Mỗi dòng cần dạng "word (pos) /ipa/ - nghĩa", hoặc các cột cách nhau bằng tab (từ, phiên âm, loại từ, nghĩa, ví dụ); bảng Markdown và CSV cũng được. Sửa rồi chạy lại.');
    return 1;
  }
  const byKey = new Map(json.vocab.map((v) => [fold(v && v.word), v]));
  const added = [], skipped = [], differ = [];
  for (const r of rows) {
    const old = byKey.get(fold(r.word));
    if (old) {
      skipped.push(r.word);
      for (const [k, label] of Object.entries(VOCAB_FIELDS)) {
        const have = String(old[k] ?? '').normalize('NFC').trim();
        if (r[k] && have !== r[k].trim()) differ.push(`${old.word}: ${label} gửi "${cut(r[k], 60)}" khác ${label} đang có "${cut(have || '(trống)', 60)}", chưa ghi; hỏi người học rồi sửa session.json`);
      }
      continue;
    }
    json.vocab.push(r);
    byKey.set(fold(r.word), r);
    added.push(r);
  }
  if (added.length) writeJSON(s.file, json);
  console.log(`${green('✔')} Thêm ${added.length} từ vào ${rel(s.file)}`);
  for (const r of added) console.log(dim(`  + ${rowText(r)}`));
  if (skipped.length) console.log(`  bỏ qua ${skipped.length} từ đã có trong buổi: ${skipped.join(', ')}`);
  for (const d of differ) console.log(yellow(`▲ ${d}`));
  if (added.length) printSpell(added.map((r) => r.word), 'từ vừa thêm');
  return 0;
}

function cmdList() {
  const entries = check(loadAll());
  if (!entries.length) { console.log('Chưa có buổi học nào trong content/sessions/.'); return 0; }
  for (const e of entries) {
    const s = sessionStats(e);
    const flag = e.errors.length ? red(' ✖') : e.warnings.length ? yellow(' ▲') : '';
    // Ngày đã sửa (khác tiền tố thư mục) được ghi rõ, để kiểm tra "đã có buổi cùng ngày"
    const moved = !e.id.startsWith(`${s.date}-`) ? yellow(`  (ngày ${s.date})`) : '';
    const extra = `${s.dictations ? ` · chép chính tả ${s.dictations}` : ''}${s.lesson ? ' · lesson.md' : ''}${s.answersNull ? ` · ${s.answersNull} câu chưa có đáp án` : ''}`;
    console.log(`${bold(e.id)}${moved}${flag}\n  ${s.title || '—'}  ${dim(`từ ${s.vocab} · bài ${s.exercises} · câu ${s.questions}${extra}`)}`);
  }
  return 0;
}

// ---------- read ----------
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.text']);
const DOCX_EXT = new Set(['.docx', '.docm', '.dotx', '.dotm', '.doc']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.heic', '.heif', '.tif', '.tiff', '.avif']);
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.wav', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wma', '.amr', '.webm', '.mp4', '.mkv', '.mov', '.m4v', '.avi', '.wmv', '.mpg', '.mpeg', '.3gp', '.ogv']);
// Không phải tệp chữ: answers/vocab từ chối (đọc DOCX như chữ từng ghi ra đáp án lấy từ byte nén)
const NOT_TEXT_EXT = new Set([...DOCX_EXT, ...IMAGE_EXT, ...AUDIO_EXT, '.pdf', '.xlsx', '.xlsm', '.xls', '.pptx', '.ppt', '.odt', '.rtf', '.zip']);

/** 'le' / 'be' khi tệp mở đầu bằng BOM UTF-16 (Excel "Unicode Text", Notepad "UTF-16"), ngược lại ''. */
const utf16Bom = (buf) => (buf.length < 2 ? '' : buf[0] === 0xff && buf[1] === 0xfe ? 'le' : buf[0] === 0xfe && buf[1] === 0xff ? 'be' : '');

/** Giải mã tệp chữ theo BOM (UTF-16 LE/BE, mặc định UTF-8). Còn ký tự NUL (sai bảng mã) thì trả về null. */
function decodeText(buf) {
  const bom = utf16Bom(buf);
  let s;
  if (bom) {
    const body = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1))); // số byte chẵn
    s = (bom === 'be' ? body.swap16() : body).toString('utf16le');
  } else {
    s = buf.toString('utf8').replace(/^\uFEFF/, '');
  }
  return s.includes('\0') ? null : s;
}

const sameFile = (x, y) => { const k = (p) => (process.platform === 'win32' ? realPath(p).toLowerCase() : realPath(p)); return k(x) === k(y); };
// Thư mục tạm của agent trong dự án (.tmp/ ở gốc): build, hook và status bỏ qua; ghi, ghi đè ở đây thì an toàn
const SCRATCH = path.join(REAL_ROOT, '.tmp');
/** Nơi ghi tệp tạm: .tmp/ của dự án, hoặc thư mục tạm của máy nằm ngoài dự án. '' nếu không phải. */
const scratchKind = (p) => {
  const r = realPath(p);
  return isInside(r, SCRATCH) ? 'project' : isInside(r, TMP) && !isInside(r, REAL_ROOT) ? 'os' : '';
};

/** --out: chỉ tệp .md/.txt trong .tmp/ (hoặc thư mục tạm của máy); không ghi vào mã, cấu hình, tài liệu của người học. */
function outTarget(v, input) {
  const ex = '.tmp/tai-lieu.md';
  if (typeof v !== 'string' || !v) { console.error(red(`--out cần đường dẫn tệp .md, vd. --out ${ex}`)); return null; }
  const out = path.resolve(v);
  if (!/\.(md|markdown|txt)$/i.test(out)) { console.error(red(`--out chỉ ghi tệp .md hoặc .txt, vd. --out ${ex}`)); return null; }
  const kind = scratchKind(out);
  if (!kind) {
    console.error(red(`--out chỉ ghi vào .tmp/ ở gốc dự án (hoặc thư mục tạm của máy), không ghi vào dự án hay tệp của người học; vd. --out ${ex}`));
    return null;
  }
  if (sameFile(out, input)) { console.error(red('--out trùng tệp đang đọc; chọn tên khác')); return null; }
  return { out, kind };
}

/** --media: chỉ tai-lieu/<id>/… của một buổi đã có, hoặc .tmp/ (thư mục tạm). '' nếu từ chối. */
function mediaTarget(v) {
  const dir = typeof v === 'string' && v ? path.resolve(v) : '';
  if (dir) {
    const r = realPath(dir), assets = realPath(PATHS.assets);
    if (isInside(r, assets)) {
      const id = path.relative(assets, r).split(path.sep)[0];
      if (isSessionId(id) && fs.existsSync(path.join(PATHS.sessions, id, 'session.json'))) return dir;
    } else if (scratchKind(dir)) return dir;
  }
  console.error(red('--media chỉ trích ảnh vào tai-lieu/<session-id>/… của một buổi đã có (vd. tai-lieu/2026-10-02-part-6-cau-noi/hinh) hoặc .tmp/ (vd. .tmp/hinh)'));
  return '';
}

function cmdRead(a) {
  const f = a._[1];
  if (!f) { console.error(red('Dùng: node tools/content.mjs read <tệp> [--media <thư mục>] [--out <tệp.md>]')); return 1; }
  const abs = path.resolve(f);
  let st;
  try { st = fs.statSync(abs); } catch { console.error(red(`Không có tệp ${f}`)); return 1; }
  if (st.isDirectory()) { console.error(red(`${f} là thư mục; đưa đường dẫn tới một tệp`)); return 1; }
  const ext = path.extname(abs).toLowerCase();
  const p = shown(abs);
  if (IMAGE_EXT.has(ext)) {
    console.log(`Ảnh: không có lớp chữ. Chạy node tools/content.mjs render "${p}" (ảnh trang + OCR tiếng Anh làm nhân chứng), xem ảnh bằng công cụ Read rồi chép nguyên văn vào .tmp/transcribe/${stemName(path.basename(abs))}-p1.txt; xong chạy verify.`);
    return 0;
  }
  if (AUDIO_EXT.has(ext)) { console.log(`Âm thanh hoặc video: không chép lời; chép vào buổi học bằng: node tools/content.mjs attach <session-id> "${p}" (video kèm phụ đề: dictation import <session-id> "${p}" <phụ đề>)`); return 0; }
  if (!inputAllowed(abs, a, f)) return 1;
  // Kiểm tra nơi ghi trước khi đọc: lệnh không hỏi quyền nên không được ghi ra ngoài phạm vi an toàn
  const target = a.out !== undefined ? outTarget(a.out, abs) : null;
  if (a.out !== undefined && !target) return 1;
  const out = target ? target.out : '';
  const mediaDir = a.media !== undefined ? mediaTarget(a.media) : '';
  if (a.media !== undefined && !mediaDir) return 1;

  const buf = fs.readFileSync(abs);
  const zip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  let text, media = [], notes = [], hidden = 0, embedded = false;
  const kind = detectKind(buf, abs);
  if (kind === 'ole' && OFFICE_APP[ext] && OFFICE_APP[ext] !== 'word') {
    console.error(red(`${p} là tệp Office cũ: chạy node tools/content.mjs convert "${p}" rồi read tệp mới trong .tmp/convert/`));
    return 1;
  }
  if (kind === 'pdf' || kind === 'xlsx' || kind === 'pptx') {
    let r;
    try { r = extractFile(abs, { root: ROOT, cache: true, shownPath: p, mediaDir }); } catch (e) {
      console.error(red(`Không đọc được ${p}: ${e.message}`));
      return 1;
    }
    text = r.ex.markdown || '';
    for (const fl of r.ex.flags || []) notes.push(`${fl.code}${fl.page ? ` (trang ${fl.page})` : ''}: ${fl.detail}`);
    media = r.ex.media || [];
    if (r.path) notes.push(`bản trích xuất cho verify: ${shown(r.path)}`);
    const scans = (r.ex.pages || []).filter((pg) => pg.textLayer === false).map((pg) => pg.page);
    if (kind === 'pdf' && scans.length) notes.push(`${scans.length} trang không có lớp chữ (${scans.join(', ')}): chạy node tools/content.mjs render "${p}" --pages ${scans.join(',')}, chép nguyên văn từng trang vào .tmp/transcribe/${stemName(path.basename(abs))}-p<N>.txt`);
  } else if (DOCX_EXT.has(ext) || zip || isOle(buf)) {
    try {
      ({ markdown: text, media, warnings: notes, hidden, embedded } = docxToMarkdown(buf, { mediaDir, hidden: !!a.hidden }));
    } catch (e) {
      console.error(red(`Không đọc được ${p}: ${e.message}`));
      return 1;
    }
  } else if (utf16Bom(buf) || TEXT_EXT.has(ext) || !buf.subarray(0, 8000).includes(0)) {
    text = decodeText(buf);
    if (text == null) { console.error(red(nulMessage(p))); return 1; }
  } else {
    console.error(red(`Chưa đọc được định dạng ${ext || '(không có đuôi)'}: ${p}. Hỗ trợ .docx, .xlsx, .pptx, .pdf, .txt, .md; tệp Office cũ: convert; ảnh: render.`));
    return 1;
  }
  // Chỗ trống kẻ bằng dấu gạch dưới dài ("________") → ___ như quy ước của đề, để chép nguyên văn được ngay
  text = text.replace(/_{4,}/g, '___');
  if (out) {
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, text, { encoding: 'utf8', flag: target.kind === 'project' || a.force ? 'w' : 'wx' }); // .tmp/ của dự án: ghi lại thoải mái
    } catch (e) {
      console.error(red(`Không ghi được ${shown(out)}: ${e.code === 'EEXIST' ? 'đã có tệp này; chọn tên khác, hoặc thêm --force nếu đó là tệp tạm do read tạo'
        : e.code === 'EISDIR' ? 'đó là thư mục, hãy đưa đường dẫn tới một tệp .md' : e.code || e.message}`));
      return 1;
    }
    console.log(`${green('✔')} Ghi ${shown(out)} (${text.split('\n').length} dòng)`);
  } else {
    process.stdout.write(text);
  }
  if (media.length) {
    console.error(mediaDir
      ? `Đã trích ${media.length} ảnh vào ${shown(mediaDir)}: ${media.join(', ')}`
      : `(Tài liệu có ${media.length} ảnh: ${media.join(', ')}. Thêm --media <thư mục> để trích ra xem.)`);
  }
  for (const n of notes) console.error(yellow(`▲ ${n}`));
  if (hidden && !a.hidden) console.error(yellow(`▲ Tài liệu có ${hidden} đoạn chữ ẩn (không in ra; có thể là đáp án): xem bằng --hidden`));
  if (!text.trim() && !embedded) console.error(yellow('Tài liệu không có chữ (có thể chỉ có ảnh chụp): trích ảnh bằng --media rồi xem bằng công cụ Read.'));
  return 0;
}

// ---------- convert, render, verify: bóc tách tài liệu có kiểm chứng ----------
/** Tệp nguồn phải có thật, trong dự án (hoặc --ngoai-du-an). Trả về { abs, p } hoặc null. */
function sourceArg(a, usage) {
  const f = a._[1];
  if (!f) { console.error(red(usage)); return null; }
  const abs = path.resolve(f);
  let st;
  try { st = fs.statSync(abs); } catch { console.error(red(`Không có tệp ${f}`)); return null; }
  if (st.isDirectory()) { console.error(red(`${f} là thư mục; đưa đường dẫn tới một tệp`)); return null; }
  if (!inputAllowed(abs, a, f)) return null;
  return { abs, p: shown(abs) };
}

function cmdConvert(a) {
  const src = sourceArg(a, 'Dùng: node tools/content.mjs convert <tệp.doc|.xls|.ppt>');
  if (!src) return 1;
  const ext = path.extname(src.abs).toLowerCase();
  const app = OFFICE_APP[ext];
  if (!app) { console.error(red(`convert chỉ đổi tệp Office cũ (.doc, .rtf, .xls, .ppt, .odt, .ods, .odp); ${src.p} đọc thẳng bằng read`)); return 1; }
  const dest = path.join(SCRATCH, 'convert', stemName(path.basename(src.abs)) + OFFICE_EXT[app]);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const r = officeConvert({ src: src.abs, dest, app });
  if (!r.ok) {
    const why = {
      NOT_WINDOWS: 'chỉ chạy trên Windows có Office',
      NO_OFFICE: 'máy không có Microsoft Office',
      PPT_RUNNING: 'PowerPoint đang mở (PowerPoint không chạy ẩn được): đóng PowerPoint rồi chạy lại',
      TIMEOUT: 'Office không trả lời sau 60 giây (có thể đang hiện hộp thoại); đã tắt tiến trình Office do lệnh mở',
    }[r.code] || r.error || r.code;
    console.error(red(`Không đổi được ${src.p}: ${why}. Cách khác: mở tệp bằng Office và "Lưu thành" .docx/.xlsx/.pptx, rồi read tệp mới.`));
    return 1;
  }
  console.log(`${green('✔')} ${src.p} → ${shown(dest)}`);
  console.log(`Tiếp: node tools/content.mjs read "${shown(dest)}"`);
  return 0;
}

/** "1,3-4" → [1, 3, 4] */
function pageList(v) {
  const out = new Set();
  for (const part of String(v || '').split(',')) {
    const m = part.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!m) continue;
    for (let i = Number(m[1]); i <= Number(m[2] || m[1]) && i < Number(m[1]) + 500; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

function cmdRender(a) {
  const src = sourceArg(a, 'Dùng: node tools/content.mjs render <tệp.pdf|ảnh> [--pages 1,3-4] [--dpi 200] [--no-ocr]');
  if (!src) return 1;
  const ext = path.extname(src.abs).toLowerCase();
  const head = fs.readFileSync(src.abs).subarray(0, 16);
  const isPdf = head.subarray(0, 5).toString('latin1') === '%PDF-';
  if (!isPdf && !IMAGE_EXT.has(ext)) { console.error(red(`render chỉ nhận PDF hoặc ảnh; ${src.p} đọc bằng read`)); return 1; }
  if (!isWindows) { console.error(red('render dùng Windows.Data.Pdf và Windows OCR, chỉ chạy trên Windows. Máy khác: xem tệp bằng công cụ Read của agent.')); return 1; }
  const stem = stemName(path.basename(src.abs));
  const outDir = path.join(SCRATCH, 'render', stem);
  fs.mkdirSync(outDir, { recursive: true });
  const dpi = Math.min(400, Math.max(96, Number(a.dpi) || 200));
  const pages = a.pages ? pageList(a.pages) : [];
  const ocr = !a['no-ocr'];
  const r = renderPages(isPdf ? { pdf: src.abs, outDir, pages, dpi, ocr } : { images: [src.abs], outDir, dpi, ocr });
  if (!r.ok) { console.error(red(`Không cắt được trang ${src.p}: ${r.error || r.code}`)); return 1; }
  const list = r.pages || [];
  console.log(`${green('✔')} ${list.length} trang → ${shown(outDir)}${r.ocrLanguage ? ` (OCR ${r.ocrLanguage})` : ''}`);
  for (const pg of list) {
    const o = pg.ocr ? ` · OCR ${shown(path.join(outDir, pg.ocr))}` : '';
    console.log(`  trang ${pg.page}: ${shown(path.join(outDir, pg.png))} (${pg.width}×${pg.height})${o}`);
  }
  console.log(`Tiếp: xem từng ảnh bằng công cụ Read, chép NGUYÊN VĂN (giữ cả lỗi của giáo viên, chỗ trống như in) vào ${shown(path.join(SCRATCH, 'transcribe'))}/${stem}-p<N>.txt, rồi chạy verify <session-id>.`);
  console.log(dim('OCR Windows chỉ có tiếng Anh: dùng làm nhân chứng cho số câu, chữ cái đáp án, từ tiếng Anh; không dùng để chép.'));
  return 0;
}

/** Tệp nguồn của một buổi: mọi tệp trong tai-lieu/<id>/ (trừ âm thanh, video, tệp "_…") và --nguon <tệp,…>. */
function verifySources(id, a) {
  const files = [];
  const walk = (d) => {
    let es = [];
    try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    // video/ chỉ có phim (hàng GB, extractFile đọc cả tệp vào bộ nhớ): không bao giờ là nguồn chữ; phụ đề đi kèm nằm ở phu-de/
    for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'video') walk(p); } else files.push(p); }
  };
  walk(path.join(PATHS.assets, id));
  for (const x of String(a.nguon || '').split(',').map((t) => t.trim()).filter(Boolean)) {
    const abs = path.resolve(x);
    if (fs.existsSync(abs) && inputAllowed(abs, a, x)) files.push(abs);
  }
  return [...new Set(files)].filter((f) => !AUDIO_EXT.has(path.extname(f).toLowerCase()) && !path.basename(f).startsWith('_'));
}

/** Đối chiếu một buổi với các tệp nguồn (dùng chung cho lệnh verify và hook). Trả { res, sources, used, notes, recon }. */
function compareSession(id, session, files) {
  const sources = [], notes = [], recon = [], scanFiles = new Set(), used = [];
  const readTxt = (p) => { try { return fs.readFileSync(p, 'utf8').replace(/^﻿/, ''); } catch { return null; } };
  const readJ = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
  for (const f of files) {
    const name = path.basename(f), stem = stemName(name);
    // Phụ đề của bài chép chính tả: dọc bằng TA.subtitles (mỗi cue một dòng), để đối chiếu "text" của dictations
    if (isSubtitleFile(f.split(path.sep).join('/'))) {
      let sub;
      try { sub = subtitleSource(f, { root: ROOT, name }); } catch (e) { sub = { error: e.message }; }
      if (sub.error) notes.push(`${shown(f)}: không đọc được như phụ đề (${sub.error})`);
      else { used.push(shown(f)); sources.push(sub); }
      continue;
    }
    let ex = null;
    try { ex = extractFile(f, { root: ROOT, cache: 'read', shownPath: shown(f) }).ex; } catch (e) {
      if (e.code === 'LEGACY') notes.push(`${shown(f)}: tệp Office cũ; chạy convert rồi thêm tệp mới bằng --nguon`);
      else if (e.code !== 'AUDIO') notes.push(`${shown(f)}: không đọc được (${e.message})`);
      continue;
    }
    used.push(shown(f));
    // pdftotext bản Poppler không dựng được bảng: hàng bảng từ vựng bị ngắt dòng nên nghĩa, loại từ, phiên âm dễ bị báo nhầm là khác tài liệu
    if ((ex.flags || []).some((fl) => fl.code === 'NO_TABLE')) notes.push(`${name}: bảng không dựng lại được (pdftotext bản Poppler): nghĩa, loại từ, phiên âm của từ vựng trong bảng có thể bị báo nhầm là khác tài liệu (hàng bảng bị ngắt dòng); đối chiếu với tệp gốc, hoặc chạy verify trên máy có bản xpdf đi kèm Git for Windows`);
    for (const pg of pageCorpus(ex)) {
      if (pg.textLayer && pg.texts.length) {
        sources.push({ file: name, page: pg.page, label: pg.label, kind: 'text', texts: pg.texts, tables: pg.tables, hidden: pg.hidden });
        continue;
      }
      // Trang chỉ có hình: bản AI chép (.tmp/transcribe) và OCR Windows (.tmp/render) là hai lần đọc
      const tr = readTxt(path.join(SCRATCH, 'transcribe', `${stem}-p${pg.page}.txt`));
      const ocr = readJ(path.join(SCRATCH, 'render', stem, `p${pg.page}.ocr.json`));
      if (tr == null) { notes.push(`${name} trang ${pg.page}: chưa có bản chép .tmp/transcribe/${stem}-p${pg.page}.txt (render rồi chép nguyên văn)`); continue; }
      scanFiles.add(name);
      sources.push({ file: name, page: pg.page, label: `Trang ${pg.page} (bản chép)`, kind: 'transcript', texts: [tr] });
      if (!ocr) { notes.push(`${name} trang ${pg.page}: chưa có OCR (render) để đối chiếu hai lần đọc`); continue; }
      sources.push({ file: name, page: pg.page, label: `Trang ${pg.page} (OCR)`, kind: 'ocr', texts: [(ocr.lines || []).map((l) => l.text).join('\n')] });
      const rc = reconcile(ocr, tr);
      for (const fl of rc.flags) if (fl.sev !== 'LOW') recon.push({ ...fl, file: name, page: pg.page });
      if (rc.stats && rc.stats.weakWitness) recon.push({ sev: 'MEDIUM', type: 'ảnh quá mờ để OCR làm chứng: cần đọc lần hai và người học xem', file: name, page: pg.page });
    }
  }
  const res = verifySession(session, buildCorpus(sources), { scanFiles, hasSources: sources.length > 0, id });
  return { res, sources, used, notes, recon };
}

function cmdVerify(a) {
  const id = sessionIdArg(a._[1]);
  if (!id) return 1;
  const file = path.join(PATHS.sessions, id, 'session.json');
  let session;
  try { session = readJSON(file); } catch (e) { console.error(red(`Không đọc được ${shown(file)}: ${e.message}`)); return 1; }
  const { res, sources, used, notes, recon } = compareSession(id, session, verifySources(id, a));
  if (a.json) {
    console.log(JSON.stringify({ id, sources: used, errors: res.errors, flags: res.flags, reconcile: recon, notes, info: res.info, counts: res.counts }, null, 1));
    return res.errors.length ? 2 : 0;
  }
  const src = used.length ? used.join(', ') : `(không có tệp trong tai-lieu/${id}/)`;
  console.log(bold(`verify ${id}`) + dim(`  nguồn: ${src}`));
  if (!sources.length) console.log(yellow('▲ không có nguồn để đối chiếu: chỉ kiểm cấu trúc. Chép tệp gốc bằng attach (hoặc thêm --nguon <tệp>).'));
  const loc = (x) => [x.file, x.page ? `trang ${x.page}` : ''].filter(Boolean).join(' ');
  for (const e of res.errors) console.log(red(`✖ ${e.where}: ${e.why}`) + (e.path ? dim(`  ${e.path}`) : ''));
  for (const fl of res.flags) console.log(yellow(`▲ ${fl.where}: ${fl.why}`) + (fl.file ? dim(`  [${loc(fl)}]`) : ''));
  for (const fl of recon) {
    const detail = `${fl.ai ? `: AI "${fl.ai}"` : ''}${fl.ocr ? ` · OCR "${fl.ocr}"` : ''}`;
    console.log(yellow(`▲ ${loc(fl)}: ${fl.type}${detail}`) + (fl.box ? dim(` @${fl.box.join(',')}`) : ''));
  }
  for (const n of notes) console.log(yellow(`▲ ${n}`));
  for (const i of res.info || []) console.log(dim(`· ${typeof i === 'string' ? i : `${i.where ? `${i.where}: ` : ''}${i.why}`}`));
  const c = res.counts;
  const total = res.flags.length + recon.length + notes.length;
  const mark = res.errors.length ? red('✖') : total ? yellow('▲') : green('✔');
  console.log(`${mark} ${res.errors.length} lỗi cấu trúc · ${total} lưu ý · khớp nguyên văn ${c.exact}, bộ khung ${c.skeleton}, gần đúng ${c.fuzzy}, không thấy ${c.missing}`);
  if (total) console.log(dim('Sửa đúng chỗ AI chép sai; chỗ không tự quyết được (đáp án đọc từ ảnh, chữ Việt mờ) đưa vào "Cần bạn trả lời" của báo cáo và "flags" của session.json.'));
  return res.errors.length ? 2 : 0;
}

// ---------- attach ----------
function cmdAttach(a) {
  const [rawId, ...files] = a._.slice(1);
  if (!rawId || !files.length) { console.error(red('Dùng: node tools/content.mjs attach <session-id> <tệp…> [--label "…"] [--no-resource]')); return 1; }
  if (typeof a.label === 'string' && files.length > 1) { console.error(red('--label chỉ dùng khi chép một tệp.')); return 1; }
  const s = openSession(rawId);
  if (!s) return 1;
  const { id, json } = s;
  json.resources = json.resources ?? [];
  if (!Array.isArray(json.resources)) { console.error(red(`"resources" trong ${rel(s.file)} phải là mảng [ … ]. Sửa tay rồi chạy lại.`)); return 1; }
  const srcs = [];
  for (const f of files) {
    const abs = path.resolve(f);
    let st;
    try { st = fs.statSync(abs); } catch { console.error(red(`Không có tệp ${f}`)); return 1; }
    if (!st.isFile()) { console.error(red(`${f} không phải tệp`)); return 1; }
    if (!inputAllowed(abs, a, f)) return 1;
    srcs.push({ abs, size: st.size });
  }
  const destDir = path.join(PATHS.assets, id);
  // Mã buổi đã được kiểm tra; vẫn chặn lần nữa để không bao giờ chép ra ngoài tai-lieu/<id>/
  const inAssets = path.relative(PATHS.assets, destDir);
  if (!inAssets || inAssets.startsWith('..') || path.isAbsolute(inAssets)) { console.error(red(`Thư mục đích ${destDir} nằm ngoài tai-lieu/`)); return 1; }
  try { fs.mkdirSync(destDir, { recursive: true }); } catch (e) {
    console.error(red(`Không tạo được thư mục ${shown(destDir)}: ${e.code === 'EEXIST' ? 'đã có một tệp cùng tên (không phải thư mục); đổi tên hoặc chuyển tệp đó đi' : e.code || e.message}`));
    return 1;
  }
  const assets = assetFiles();
  let changed = false;
  for (const { abs, size: n } of srcs) {
    let name, copied;
    const want = slugFile(path.basename(abs));
    try {
      // Đã có tệp giống hệt trong thư mục đích thì dùng lại, không chép lần nữa
      const h = sha1File(abs);
      name = fs.readdirSync(destDir, { withFileTypes: true })
        .filter((d) => d.isFile() && fs.statSync(path.join(destDir, d.name)).size === n)
        .map((d) => d.name).find((x) => sha1File(path.join(destDir, x)) === h);
      copied = !name;
      if (!name) {
        const ext = path.extname(want), base = want.slice(0, want.length - ext.length);
        name = want;
        for (let k = 2; fs.existsSync(path.join(destDir, name)); k++) name = `${base}-${k}${ext}`;
        fs.copyFileSync(abs, path.join(destDir, name), fs.constants.COPYFILE_EXCL);
      }
    } catch (e) {
      if (changed) writeJSON(s.file, json); // giữ resources của các tệp đã chép xong
      console.error(red(`Không chép được ${shown(abs)} vào ${shown(destDir)}: ${e.code || e.message}`));
      return 1;
    }
    const url = `tai-lieu/${id}/${name}`;
    const label = cut((typeof a.label === 'string' ? a.label : path.basename(abs)).normalize('NFC'), 120);
    const have = json.resources.find((r) => r && r.url === url);
    let note;
    if (a['no-resource']) note = 'không thêm vào resources';
    else if (have && typeof a.label === 'string' && have.label !== label) { have.label = label; changed = true; note = `đổi nhãn trong resources thành "${label}"`; }
    else if (have) note = 'đã có trong resources';
    else { json.resources.push({ label, url }); changed = true; note = `thêm vào resources ("${label}")`; }
    console.log(url);
    console.log(dim(`  ${copied ? `chép từ ${shown(abs)}` : 'đã có tệp giống hệt, không chép lại'} · ${note}`));
    // Cùng tệp đã chép vào buổi khác: có thể đang xử lý lại tài liệu cũ trong hộp thư
    const elsewhere = copiesOf(abs, n, assets).filter((p) => !p.startsWith(`tai-lieu/${id}/`));
    if (elsewhere.length) console.log(yellow(`  ▲ tệp này đã được chép vào buổi khác: ${elsewhere.join(', ')}; kiểm tra đúng buổi chưa`));
    const aud = audioNote(abs, n);
    if (aud) console.log(yellow(`  ▲ ${aud}`));
    // Tên đã có tệp khác (nội dung khác): có thể là tệp thay thế (vd. audio hỏng); chỉ ra chỗ còn trỏ tới tệp cũ
    if (copied && name !== want) {
      const old = `tai-lieu/${id}/${want}`;
      const refs = urlRefs(json, old);
      const res = refs.filter((r) => r.startsWith('/resources/')), media = refs.filter((r) => !r.startsWith('/resources/'));
      const todo = [media.length && `sửa ${media.join(', ')} sang ${url}`, res.length && `xoá mục cũ ${res.join(', ')} trong resources`].filter(Boolean);
      console.log(yellow(`  ▲ đã có tệp khác tên ${want} (${old}), nên tệp mới là ${name}. Nếu tệp mới thay tệp cũ: ${todo.length ? todo.join('; ') : 'không chỗ nào trỏ tới tệp cũ'}; giữ tệp cũ (muốn xoá thì hỏi người học)`));
    }
    // Tệp chỉ có đáp án hoặc lời thoại mà được liên kết: tab "Bài học" hiện nó trước khi làm bài
    if (!a['no-resource'] && ANSWER_LIKE.test(path.basename(want, path.extname(want)))) {
      console.log(yellow(`  ▲ tên tệp giống tệp đáp án hoặc lời thoại: nếu tệp chỉ có đáp án/lời thoại (không có đề), xoá mục ${url} khỏi resources (tab "Bài học" hiện liên kết trước khi làm bài; lần sau dùng --no-resource)`));
    }
  }
  if (changed) writeJSON(s.file, json);
  return 0;
}

// Tên tệp (đã bỏ dấu) của tệp chỉ chứa đáp án hoặc lời thoại: "Đáp án buổi 9", "answer key", "tapescript"
const ANSWER_LIKE = /(?:^|-)(?:dap-?an|answers?|keys?|loi-?thoai|transcripts?|tapescripts?|audioscripts?)(?:-|$)/;

/** Chỗ trong session.json trỏ tới url (bỏ #page=…): "/resources/0", "/exercises/1/questions/2/audio"… */
function urlRefs(json, url) {
  const same = (u) => typeof u === 'string' && u.replace(/[?#].*$/, '') === url;
  const out = [];
  (Array.isArray(json.resources) ? json.resources : []).forEach((r, i) => { if (r && same(r.url)) out.push(`/resources/${i}`); });
  (Array.isArray(json.exercises) ? json.exercises : []).forEach((x, i) => {
    for (const k of ['passages', 'questions']) {
      (x && Array.isArray(x[k]) ? x[k] : []).forEach((o, j) => {
        for (const f of ['audio', 'image']) if (o && same(o[f])) out.push(`/exercises/${i}/${k}/${j}/${f}`);
      });
    }
  });
  return out;
}

// ---------- answers ----------
function cmdAnswers(a) {
  const [rawId, exId, src] = a._.slice(1);
  if (!rawId || !exId || !src) {
    console.error(red('Dùng: node tools/content.mjs answers <session-id> <exercise-id> <tệp-khoá | -> [--source tai-lieu|nguoi-hoc|tro-ly] [--overwrite] [--by-position]'));
    return 1;
  }
  const source = a.source === undefined ? 'tai-lieu' : a.source;
  if (!ANSWER_SOURCES.includes(source)) { console.error(red(`--source phải là một trong: ${ANSWER_SOURCES.join(', ')}`)); return 1; }
  const s = openSession(rawId);
  if (!s) return 1;
  const id = s.id;
  const exercises = Array.isArray(s.json.exercises) ? s.json.exercises : [];
  const i = exercises.findIndex((x) => x && x.id === exId);
  if (i < 0) {
    const ids = exercises.map((x) => x && x.id).filter(Boolean);
    console.error(red(`Buổi ${id} không có bài "${exId}".${ids.length ? ` Các bài: ${ids.join(', ')}` : ' Buổi chưa có bài tập nào.'}`));
    return 1;
  }
  const input = readInput(src, a);
  if (!input) return 1;
  const key = parseAnswerKey(input.text);
  const res = key.errors.length ? { errors: [], conflicts: [], conflictDetails: [] }
    : applyAnswers(exercises[i], key.keys, { source, overwrite: !!a.overwrite, byPosition: !!a['by-position'] });
  const errors = [...key.errors, ...res.errors];
  for (const w of key.warnings) console.error(yellow(`▲ ${w}`));
  if (errors.length) {
    for (const e of errors) console.error(red(`✖ ${e}`));
    console.error(red('Không ghi gì. Sửa khoá đáp án rồi chạy lại.'));
    return 1;
  }
  if (res.conflicts.length) {
    console.error(red(`✖ Khoá này đổi đáp án đang có: ${res.conflicts.join(', ')}`));
    const opt = (L, t) => (t != null ? `${L} "${t}"` : L);
    for (const d of res.conflictDetails) console.error(`  câu ${d.label}: ${opt(d.from, d.fromText)} → ${opt(d.to, d.toText)}${d.prompt ? ` · ${cut(d.prompt, 70)}` : ''}`);
    console.error(red('Không ghi gì. Đây là ghi đè: hỏi người học trước (có thể dùng nguyên văn các dòng trên); người học đồng ý thì chạy lại với --overwrite.'));
    if (res.held.length) {
      const lines = [...new Set(res.conflictDetails.map((d) => d.line))].sort((x, y) => x - y);
      console.error(yellow(`▲ Cũng chưa ghi (không xung đột): ${res.held.join(', ')}. Muốn điền ngay phần này: chạy lại với khoá đã bỏ các cặp xung đột (dòng ${lines.join(', ')} của khoá).`));
    }
    return 1;
  }
  s.json.exercises[i] = res.exercise;
  writeJSON(s.file, s.json);
  const total = res.added.length + res.changed.length + res.same.length;
  console.log(`${green('✔')} ${exId} (${id}): ${total} câu có đáp án từ khoá, nguồn ${source}`);
  if (res.mode === 'position') {
    console.log(yellow(`  Khoá đánh số theo thứ tự câu trong bài${res.positionMap.length ? `: ${cut(res.positionMap.join(', '), 160)}` : ' (1 = câu đầu tiên)'}.`));
  }
  if (res.added.length) console.log(`  mới: ${res.added.join(', ')}`);
  if (res.changed.length) console.log(yellow(`  đổi: ${res.changed.join(', ')}`));
  if (res.same.length) console.log(dim(`  giữ nguyên (cùng chữ cái): ${res.same.length} câu`));
  if (res.kept.length) console.log(yellow(`▲ Giữ đáp án của tài liệu/người học, không thay bằng đáp án trợ lý: ${res.kept.join(', ')}`));
  if (res.unmatched.length) console.log(yellow(`▲ Số câu không có trong bài, đã bỏ qua: ${res.unmatched.join(', ')}`));
  if (res.explainNeeded.length) console.log(yellow(`▲ Viết lời giải sau tiền tố trợ lý trong "explain" cho câu: ${res.explainNeeded.join(', ')}`));
  if (res.explainRemoved.length) console.log(yellow(`▲ Đã xoá lời giải cũ (viết cho đáp án cũ), viết lại "explain" cho câu: ${res.explainRemoved.join(', ')}`));
  if (res.explainMissing.length) console.log(yellow(`▲ Viết "explain" (vì sao đúng, vì sao lựa chọn nhiễu sai) cho câu: ${res.explainMissing.join(', ')}`));
  console.log(res.missing.length ? yellow(`▲ Còn ${res.missing.length} câu chưa có đáp án: ${res.missing.join(', ')}`) : green('✔ Mọi câu trong bài đã có đáp án.'));
  const allAnswered = s.json.exercises.every((x) => !Array.isArray(x && x.questions) || x.questions.every((q) => q && q.answer != null));
  if (allAnswered && /chua\s*(kem|co)\s*dap\s*an/.test(fold(String(s.json.source || '')))) {
    console.log(yellow('▲ "source" của buổi còn ghi "chưa kèm đáp án": sửa lại (vd. thêm "đáp án: cô gửi 02/10")'));
  }
  if (res.added.length || res.changed.length) console.log(dim('Nếu người học đã làm bài này: trong báo cáo, nhắc tải lại (F5), mở bài và bấm "Chấm lại theo đáp án mới".'));
  console.log(dim('Chạy npm run build để cập nhật data/content.js.'));
  return 0;
}

// ---------- explain ----------
/**
 * explain <session-id> <exercise-id> --missing [--parts 5,6-7] [--out <tệp.md>]   in danh sách câu còn thiếu lời giải
 * explain <session-id> <exercise-id> <tệp | -> [--overwrite]                      điền lời giải theo số câu ("101: …")
 */
function cmdExplain(a) {
  const [rawId, exId, src] = a._.slice(1);
  const usage = 'Dùng: node tools/content.mjs explain <session-id> <exercise-id> --missing [--parts 1-4] [--out .tmp/x.md]\n'
    + '      node tools/content.mjs explain <session-id> <exercise-id> <tệp-lời-giải | -> [--overwrite]';
  if (!rawId || !exId || (!src && !a.missing)) { console.error(red(usage)); return 1; }
  const s = openSession(rawId);
  if (!s) return 1;
  const exercises = Array.isArray(s.json.exercises) ? s.json.exercises : [];
  const i = exercises.findIndex((x) => x && x.id === exId);
  if (i < 0) {
    const ids = exercises.map((x) => x && x.id).filter(Boolean);
    console.error(red(`Buổi ${s.id} không có bài "${exId}".${ids.length ? ` Các bài: ${ids.join(', ')}` : ''}`));
    return 1;
  }
  if (a.missing) {
    const parts = new Set();
    for (const tok of String(a.parts && a.parts !== true ? a.parts : '').split(/[,\s]+/).filter(Boolean)) {
      const r = tok.match(/^(\d)(?:-(\d))?$/);
      if (!r) { console.error(red(`--parts không hợp lệ: "${tok}" (vd. 5 hoặc 1-4 hoặc 6,7)`)); return 1; }
      for (let p = Number(r[1]); p <= Number(r[2] || r[1]); p++) parts.add(String(p));
    }
    const md = explainWorklist(exercises[i], { parts });
    const n = (md.match(/^### /gm) || []).length;
    if (a.out && a.out !== true) {
      const rawOut = String(a.out);
      if (rawOut.includes('\0')) { console.error(red('--out không hợp lệ')); return 1; }
      const out = path.resolve(rawOut);
      const realOut = realPath(out);
      if (!a['ngoai-du-an']) {
        if (isInside(realOut, path.join(REAL_ROOT, 'du-lieu'))) {
          console.error(red('--out nằm trong du-lieu/ (dữ liệu cá nhân): không ghi. Truyền --ngoai-du-an chỉ khi người học yêu cầu rõ.'));
          return 1;
        }
        if (!isInside(realOut, REAL_ROOT)) {
          console.error(red(`--out nằm ngoài dự án (${rawOut}). Chỉ ghi trong dự án (vd. --out .tmp/thieu-loi-giai.md), hoặc truyền --ngoai-du-an khi người học yêu cầu rõ.`));
          return 1;
        }
      }
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, `${md}\n`);
      console.log(`${green('✔')} ${n} câu còn thiếu lời giải → ${shown(out)}`);
    } else console.log(md);
    return 0;
  }
  const input = readInput(src, a);
  if (!input) return 1;
  const parsed = parseExplainText(input.text);
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(red(`✖ ${e}`));
    console.error(red('Không ghi gì. Sửa tệp lời giải rồi chạy lại.'));
    return 1;
  }
  const res = applyExplains(exercises[i], parsed.items, { overwrite: !!a.overwrite });
  if (res.added.length || res.replaced.length) {
    s.json.exercises[i] = res.exercise;
    writeJSON(s.file, s.json);
  }
  console.log(`${green('✔')} ${exId} (${s.id}): ghi ${res.added.length} lời giải mới${res.replaced.length ? `, thay ${res.replaced.length}` : ''}`);
  if (res.kept.length) console.log(yellow(`▲ Giữ lời giải đã có (thay cần --overwrite, hỏi người học trước): ${res.kept.join(', ')}`));
  if (res.noAnswer.length) console.log(yellow(`▲ Câu chưa có đáp án, không viết lời giải: ${res.noAnswer.join(', ')}`));
  if (res.unmatched.length) console.log(yellow(`▲ Số câu không có trong bài, đã bỏ qua: ${res.unmatched.join(', ')}`));
  console.log(res.missing.length ? yellow(`▲ Còn ${res.missing.length} câu có đáp án chưa có lời giải`) : green('✔ Mọi câu có đáp án đã có lời giải.'));
  console.log(dim('Chạy npm run build để cập nhật data/content.js.'));
  return 0;
}

// ---------- status ----------
// _meta.json: ghi chú người học gửi kèm khi tải lên bằng ứng dụng (tools/server.mjs, POST /api/inbox)
const SKIP_INBOX = new Set(['readme.md', 'thumbs.db', 'desktop.ini', '.gitkeep', '.ds_store', '_meta.json']);
const OFFICE_TEMP = /^~\$|^~wrl.*\.tmp$/i; // tệp khoá / tệp tạm của Word, Excel khi đang mở tài liệu
const INBOX_DEPTH = 8;

function countFiles(dir) {
  let n = 0;
  try {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) n += d.isDirectory() ? countFiles(path.join(dir, d.name)) : d.isFile() ? 1 : 0;
  } catch { /* bỏ qua */ }
  return n;
}

/** Tệp trong hộp thư (đệ quy tới INBOX_DEPTH cấp): tên, cỡ, ngày đoán từ tên, bản đã chép trong tai-lieu/. */
function listInbox(today) {
  const files = [];
  let skipped = 0;
  const walk = (dir, prefix, depth) => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const notes = new Map();
    try {
      // note: ghi chú người học; kind, title: gói tệp người học gửi bằng nút "Nhờ trợ lý làm giàu" (kind "dictation": video + phụ đề + câu đã tách)
      for (const m of JSON.parse(fs.readFileSync(path.join(dir, '_meta.json'), 'utf8')).files || []) {
        if (!m || !m.name || !(m.note || m.kind || m.title)) continue;
        notes.set(m.name, { ...(m.note ? { learnerNote: String(m.note) } : {}), ...(/^[a-z][a-z-]{0,19}$/.test(String(m.kind || '')) ? { kind: String(m.kind) } : {}), ...(m.title ? { learnerTitle: cut(String(m.title), 200) } : {}) });
      }
    } catch { /* không có ghi chú */ }
    for (const d of list) {
      if (d.name.startsWith('.') || SKIP_INBOX.has(d.name.toLowerCase()) || OFFICE_TEMP.test(d.name)) continue;
      const p = path.join(dir, d.name);
      if (d.isDirectory()) {
        if (depth < INBOX_DEPTH) walk(p, `${prefix}${d.name}/`, depth + 1); else skipped += countFiles(p);
        continue;
      }
      if (!d.isFile()) continue;
      files.push({ abs: p, name: prefix + d.name, size: fs.statSync(p).size, date: guessDate(d.name, today) || guessDate(prefix, today) || null, ...(notes.get(d.name) || {}) });
    }
  };
  walk(PATHS.inbox, '', 0);
  const assets = files.length ? assetFiles() : [];
  const out = files.sort((x, y) => x.name.localeCompare(y.name))
    .map(({ abs, ...f }) => ({ ...f, attached: copiesOf(abs, f.size, assets), note: audioNote(abs, f.size) }));
  return { files: out, skipped };
}

function cmdStatus(a) {
  const today = localToday();
  // Skill nạp status vào ngữ cảnh nên lệnh luôn thoát 0: schema hỏng chỉ được báo, không làm sập
  let entries = [], fatal = '';
  try { entries = check(loadAll()); } catch (e) {
    fatal = e.message;
    try { entries = loadAll(); } catch { entries = []; }
  }
  const stats = entries.map(sessionStats).sort((x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id));
  const inbox = listInbox(today);
  const attachedN = inbox.files.filter((f) => f.attached.length).length;
  const data = {
    today,
    weekday: weekday(today),
    inbox: { total: inbox.files.length, files: inbox.files.map(({ note, ...f }) => f), skipped: inbox.skipped },
    sessions: { total: stats.length, recent: stats.slice(0, 5) },
    answers: { null: stats.reduce((n, x) => n + x.answersNull, 0), troLy: stats.reduce((n, x) => n + x.answersTroLy, 0) },
    validation: { errors: stats.reduce((n, x) => n + x.errors, 0) + (fatal ? 1 : 0), warnings: stats.reduce((n, x) => n + x.warnings, 0) },
    build: fatal ? { stale: true, reason: `không kiểm tra được nội dung: ${fatal}` } : buildState(entries),
  };
  if (a.json) { console.log(JSON.stringify(data, null, 2)); return 0; }

  const src = todaySource();
  const from = src === 'env' ? 'theo NHIP_TODAY' : src === 'eval' ? `theo ${COPY_MARKER} (bản sao eval)` : 'theo đồng hồ máy; người học nói hôm nay là ngày khác thì dùng ngày đó';
  const L = [`Hôm nay: ${today} (${data.weekday}, ${from})`];
  const n = inbox.files.length;
  L.push(`Hộp thư content/_inbox/: ${n ? `${n} tệp${attachedN ? ` (${attachedN} tệp đã chép vào tai-lieu/, tức đã xử lý)` : ''}` : 'trống'}`);
  for (const f of inbox.files.slice(0, 8)) {
    const done = f.attached.length ? ` · đã chép: ${f.attached[0]}${f.attached.length > 1 ? ` (+${f.attached.length - 1})` : ''}` : '';
    L.push(`  ${f.name} · ${size(f.size)}${f.date ? ` · ngày trong tên tệp: ${f.date}` : ''}${done}${f.note ? ` · ▲ ${f.note}` : ''}`);
    if (f.learnerNote) L.push(`    người học ghi khi tải lên: "${f.learnerNote.replace(/\s+/g, ' ').slice(0, 200)}"`);
    if (f.kind === 'dictation') L.push(`    gói chép chính tả${f.learnerTitle ? ` "${f.learnerTitle}"` : ''}: video (hoặc mã video YouTube trong .json, không có video), phụ đề (và câu đã tách .json) cùng ngày; làm theo docs/agent/chep-chinh-ta.md (dictation import; YouTube: --youtube), không sửa "text"`);
  }
  if (n > 8) L.push(`  +${n - 8} tệp nữa`);
  if (inbox.skipped) L.push(`  (+${inbox.skipped} tệp trong thư mục sâu hơn ${INBOX_DEPTH} cấp, không liệt kê; mở thư mục đó để xem)`);
  L.push(`Buổi học: ${stats.length ? `${stats.length} buổi${stats.length > 5 ? ', 5 buổi mới nhất' : ''}` : 'chưa có'}`);
  for (const x of stats.slice(0, 5)) {
    // Buổi đã sửa ngày: tên thư mục giữ ngày cũ, ngày thật ghi trong ngoặc (như npm run list)
    const moved = !x.id.startsWith(`${x.date}-`) ? ` (ngày ${x.date})` : '';
    const when = x.date === today ? ' (hôm nay)' : x.date > today ? ' (sắp tới)' : '';
    const extra = `${x.answersNull ? ` · ${x.answersNull} câu chưa có đáp án` : ''}${x.answersTroLy ? ` · ${x.answersTroLy} câu trợ lý giải` : ''}`;
    const flag = x.errors ? ` · ${x.errors} lỗi` : '';
    const dict = x.dictations ? ` · chép chính tả ${x.dictations}` : '';
    L.push(`  ${x.id}${moved}${when} · ${cut(x.title || '—', 50)} · từ ${x.vocab} · bài ${x.exercises} · câu ${x.questions}${dict}${extra}${flag}`);
  }
  L.push(`Đáp án: ${data.answers.null} câu chưa có (null) · ${data.answers.troLy} câu do trợ lý đề xuất`);
  L.push(fatal ? `Kiểm tra: không chạy được (${fatal}); xem content/schema/session.schema.json`
    : `Kiểm tra: ${data.validation.errors} lỗi · ${data.validation.warnings} lưu ý${data.validation.errors ? ' (npm run validate để xem)' : ''}`);
  L.push(data.build.stale ? `Đóng gói: cần chạy npm run build (${data.build.reason})` : 'Đóng gói: data/content.js khớp nội dung');
  console.log(L.join('\n'));
  return 0;
}

// ---------- chính tả, phiên âm ----------
/** In ▲ cho từ viết sai (bộ kiểm tra chính tả của Windows, offline). Không có bộ kiểm tra thì im lặng. */
function printSpell(texts, what) {
  if (process.env.NHIP_NO_SPELL === '1') return [];
  const r = checkWords(texts);
  if (!r.available) return [];
  const bad = [...r.results].filter(([, errs]) => errs.length);
  for (const [t, errs] of bad) {
    for (const e of errs) {
      const sug = e.suggestions.length ? `có phải ${e.suggestions.slice(0, 3).map((x) => `"${x}"`).join(', ')}?` : 'không có gợi ý';
      console.log(yellow(`▲ chính tả (${what}): "${e.word}"${t !== e.word ? ` trong "${t}"` : ''} không có trong từ điển; ${sug} Đối chiếu tài liệu gốc (lỗi đánh máy, lỗi OCR) rồi sửa session.json nếu sai.`));
    }
  }
  return bad;
}

/** spell <session-id> [--examples] [--json]: kiểm tra chính tả từ vựng (và câu ví dụ) của một buổi. */
function cmdSpell(a) {
  const id = a._[1];
  if (!id || a._.length > 2) { console.error(red('Dùng: node tools/content.mjs spell <session-id> [--examples] [--json]')); return 1; }
  const s = openSession(id);
  if (!s) return 1;
  const vocab = Array.isArray(s.json.vocab) ? s.json.vocab : [];
  const texts = vocab.flatMap((v) => [v && v.word, a.examples ? v && v.example : '', v && v.collocations].filter(Boolean));
  if (!texts.length) { console.log(`Buổi ${s.id} chưa có từ vựng.`); return 0; }
  const r = checkWords(texts);
  if (a.json) {
    console.log(JSON.stringify({ available: r.available, error: r.error || '', issues: [...r.results].filter(([, e]) => e.length).map(([text, errors]) => ({ text, errors })) }, null, 2));
    return 0;
  }
  if (!r.available) { console.log(yellow(`Không kiểm tra được chính tả: ${r.error || 'không có bộ kiểm tra'}.`)); return 0; }
  const bad = [...r.results].filter(([, e]) => e.length);
  if (!bad.length) { console.log(`${green('✔')} Chính tả: ${texts.length} mục của ${s.id} đều có trong từ điển (bộ kiểm tra của Windows, tiếng Anh Mỹ).`); return 0; }
  printSpell(bad.map(([t]) => t), s.id);
  return 0;
}

// Nhãn kiểm chéo của từng từ (tools/lib/ipa.mjs crossCheck)
const CHECK_LABEL = {
  ok: () => green('✔ đã kiểm chéo'), 'no-witness': () => '• một nguồn', phrase: () => '• một nguồn (ghép từng từ)',
  stress: () => yellow('▲ lệch trọng âm'), syllables: () => yellow('▲ khác số âm tiết'), segments: () => yellow('▲ khác âm'),
  variant: () => yellow('▲ chỉ khớp cách đọc khác'), homograph: () => yellow('▲ cặp đồng tự'), inexact: () => yellow('▲ nhiều cách đọc theo nghĩa'),
  none: () => yellow('▲ không có cách đọc'), split: () => yellow('▲ khác giọng'),
};
const checkLabel = (code) => (CHECK_LABEL[code] ? CHECK_LABEL[code]() : dim('–'));

/**
 * ipa <session-id> [--giong us|uk] [--dry-run] [--overwrite] [--strict]: điền phiên âm còn thiếu từ Wiktionary (gọi mạng),
 * giọng còn lại vào "ipa2", kiểm chéo với nhân chứng trong lõi từ điển (CMUdict giọng Mỹ, Britfone giọng Anh) và in bảng
 * từng từ: ✔ đã kiểm chéo · ▲ lý do cần xem lại · • một nguồn. --strict: chỉ ghi phiên âm đã kiểm chéo.
 */
async function cmdIpa(a) {
  const usage = 'Dùng: node tools/content.mjs ipa <session-id> [--giong us|uk] [--dry-run] [--overwrite] [--strict]';
  if (!a._[1] || a._.length > 2) { console.error(red(usage)); return 1; }
  const accent = a.giong === undefined ? 'us' : String(a.giong).trim().toLowerCase();
  if (!['us', 'uk'].includes(accent)) { console.error(red('--giong chỉ nhận us (Mỹ) hoặc uk (Anh)')); return 1; }
  const s = openSession(a._[1]);
  if (!s) return 1;
  // Không bao giờ thay phiên âm của tài liệu/giáo viên; --overwrite chỉ thay phiên âm đã tự lấy trước đó
  const todo = ipaTodo(s.json, { overwrite: !!a.overwrite });
  const todo2 = ipa2Todo(s.json, { overwrite: !!a.overwrite });
  if (!todo.length && !todo2.length) { console.log(`Mọi từ của ${s.id} đã có phiên âm${a.overwrite ? '' : ' (thay phiên âm đã tự lấy: --overwrite)'}.`); return 0; }
  const dry = !!a['dry-run'];
  const strict = !!a.strict;
  const core = loadCore();
  const client = netClient();
  const other = accent === 'us' ? 'Anh' : 'Mỹ';
  console.log(dim(`Tìm phiên âm ${accent === 'us' ? 'giọng Mỹ' : 'giọng Anh'} (và giọng ${other} cho "ipa2") cho ${todo.length + todo2.length} từ (Wiktionary; 50 từ mỗi yêu cầu, tối đa 10 yêu cầu/phút)${dry ? '; xem trước: không ghi' : ''}…`));
  if (!core) console.log(yellow('▲ Chưa có lõi từ điển data/tu-dien-loi.js: không kiểm chéo được (mọi từ là "một nguồn"). Dựng lõi: node tools/dict-build.mjs'));
  let res;
  try {
    res = await lookupIpa(client, [...todo, ...todo2].map(({ v }) => ({ word: v.word, pos: v.pos || '' })), { accent, core });
  } catch (e) {
    if (e instanceof NetError) { console.error(red(`✖ ${e.message}`)); return 1; }
    throw e;
  } finally {
    saveNetState(client);
  }
  // Đọc lại session.json ngay trước khi ghi (việc tra mạng kéo dài): người học hay agent có thể vừa sửa tệp
  let json = s.json;
  if (!dry) {
    try { json = readJSON(s.file); } catch (e) { console.error(red(`${rel(s.file)} không đọc lại được: ${e.message}. Không ghi gì.`)); return 1; }
  }
  const { filled, missing, review, skipped, ipa2Only } = fillIpa(json, res, { accent, overwrite: !!a.overwrite, dryRun: dry, strict });
  if (!dry && (filled.length || ipa2Only.length)) writeJSON(s.file, json);
  const total = todo.length;
  console.log(`${green('✔')} ${dry ? 'Sẽ điền' : 'Đã điền'} phiên âm ${filled.length}/${total} từ${dry ? '' : ` vào ${rel(s.file)} ("ipaSource": "wiktionary")`}${ipa2Only.length ? `; thêm giọng ${other} cho ${ipa2Only.length} từ đã có` : ''}`);
  const width = Math.min(28, Math.max(8, ...filled.map((f) => `${f.word}${f.pos ? ` (${f.pos})` : ''}`.length)));
  for (const f of filled) {
    const head = `${f.word}${f.pos ? ` (${f.pos})` : ''}`.padEnd(width);
    const ipas = `${f.ipa}${f.ipa2 ? `  ${other} ${f.ipa2}` : ''}`;
    console.log(`  ${head}  ${ipas}  ${checkLabel(f.code)}${f.notes.length && f.code !== 'ok' ? dim(` · ${cut(f.notes.join('; '), 160)}`) : ''}${f.rule && !['nhãn loại từ', 'không nhãn', 'khối từ nguyên'].includes(f.rule) ? dim(` · ${f.rule}`) : ''}`);
  }
  for (const x of ipa2Only) console.log(dim(`  ${x.word}  + ${other} ${x.ipa2}`));
  const counts = filled.reduce((m, f) => { m[f.status || 'khac'] = (m[f.status || 'khac'] || 0) + 1; return m; }, {});
  if (filled.length) console.log(dim(`  Kiểm chéo: ${counts['kiem-cheo'] || 0} đã kiểm chéo · ${counts['xem-lai'] || 0} cần xem lại · ${counts['mot-nguon'] || 0} một nguồn`));
  if (skipped.length) console.log(yellow(`▲ --strict: không ghi ${skipped.length} từ chưa kiểm chéo: ${cut(skipped.map((x) => `${x.word} (${checkLabel(x.code).replace(/\x1b\[[0-9;]*m/g, '').replace(/^[▲•✔] /, '')})`).join(', '), 400)}`));
  if (missing.length) {
    const why = missing.map((w) => { const r = missingReason(w); return r ? `${w} (${r})` : w; });
    console.log(yellow(`▲ Không tìm được phiên âm: ${why.join(', ')} (để trống; không đoán)`));
  }
  for (const x of review) console.log(yellow(`▲ ${x}`));
  if (!dry && (filled.length || ipa2Only.length)) console.log('Tiếp theo: npm run build. Nguồn: Wiktionary (CC BY-SA 4.0); nhân chứng kiểm chéo: CMUdict (BSD), Britfone (MIT), ghi trong trang Nguồn.');
  return 0;
}

// ---------- dict: khối tra từ điển của từ vựng ----------
const POS_NAME = { n: 'n.', v: 'v.', adj: 'adj.', adv: 'adv.', prep: 'prep.', conj: 'conj.', phr: 'phr.' };

/** Máy khách tra trực tuyến (Wiktionary Anh, Việt, Datamuse); NHIP_NET_FIXTURE: dữ liệu giả của test. */
function dictClients() {
  let lastAt = null;
  try { const v = JSON.parse(fs.readFileSync(NET_STATE, 'utf8')).lastAt; if (Number.isFinite(v) && v <= Date.now()) lastAt = v; } catch { /* chưa có */ }
  return clientsFromEnv(fs, { lastAt });
}

/**
 * dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]: điền khối "dict" (nghĩa theo từ loại, dạng biến đổi, họ
 * từ, đồng nghĩa, collocation, ví dụ, mức độ; mỗi mục có nguồn) cho từ chưa có, từ lõi offline data/tu-dien-loi.js;
 * --online: thêm Wiktionary, vi.wiktionary, Datamuse (GỌI MẠNG, hỏi người học trước). Không bao giờ đụng "meaning",
 * "example", "collocations", "family" của giáo viên. Từ có "pos" rõ (n, v, adj, adv, prep, conj) thì chỉ giữ nghĩa đúng từ loại
 * đó (mergeDict onlyPos); từ điển không có nghĩa nào đúng từ loại thì giữ tất cả kèm cờ.
 */
async function cmdDict(a) {
  const usage = 'Dùng: node tools/content.mjs dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]';
  if (!a._[1] || a._.length > 2) { console.error(red(usage)); return 1; }
  if (a.word !== undefined && (typeof a.word !== 'string' || !a.word.trim())) { console.error(red('--word cần một từ của buổi, vd. --word record')); return 1; }
  const s = openSession(a._[1]);
  if (!s) return 1;
  const core = loadCore();
  if (!core && !a.online) {
    console.error(red('Chưa có lõi từ điển data/tu-dien-loi.js. Dựng một lần: node tools/dict-build.mjs (hoặc tra trực tuyến: --online, gọi mạng)'));
    return 1;
  }
  const want = typeof a.word === 'string' ? fold(a.word) : '';
  const vocab = Array.isArray(s.json.vocab) ? s.json.vocab : [];
  const todo = vocab.filter((v) => v && typeof v.word === 'string' && v.word.trim() && (!want || fold(v.word) === want) && (a.overwrite || !v.dict));
  if (!todo.length) {
    console.log(want && !vocab.some((v) => v && fold(v.word) === want) ? `Buổi ${s.id} không có từ "${a.word}".` : `Mọi từ của ${s.id} đã có "dict"${a.overwrite ? '' : ' (tra lại: --overwrite)'}.`);
    return 0;
  }
  const dry = !!a['dry-run'];
  let online = new Map(), stopped = '', requests = 0;
  if (a.online) {
    const clients = dictClients();
    // Khoá Datamuse (từ 2027 bắt buộc) đọc từ du-lieu/.datamuse-key: chỉ nói có hay không, không bao giờ in khoá
    if (clients.keyProblem) console.log(yellow(`▲ ${clients.keyProblem}`));
    else if (clients.hasKey) console.log(dim('Datamuse: gửi kèm khoá trong du-lieu/.datamuse-key (không in ra)'));
    const cache = fileCache(fs, path.join(ROOT, '.tmp', 'dict-cache.json'));
    console.log(dim(`Tra trực tuyến ${todo.length} từ (Wiktionary, vi.wiktionary: 50 từ mỗi yêu cầu; Datamuse; bộ đệm .tmp/dict-cache.json)…`));
    try {
      online = await lookupOnline(clients, todo.map((v) => ({ word: v.word, pos: v.pos || '' })), { cache });
    } catch (e) {
      if (!(e instanceof NetError)) throw e;
      stopped = e.message;
    } finally {
      cache.save();
      requests = clients.requests();
      if (!clients.fixture && Number.isFinite(clients.en.stats.lastAt)) saveNetState(clients.en);
    }
  }
  const today = localToday();
  const results = todo.map((v) => {
    const c = core ? lookupCore(core, v.word, v.pos || '') : null;
    const on = online.get(v.word) || {};
    const src = { core: c, wikt: on.wikt, vi: on.vi, datamuse: on.datamuse, pos: v.pos || '', retrieved: today };
    // Tự tra: "pos" rõ thì chỉ giữ nghĩa đúng từ loại; không có nghĩa nào đúng thì giữ tất cả (mismatch) và gắn cờ
    const dict = mergeDict({ ...src, onlyPos: true });
    const dropped = dict && v.pos ? Math.max(0, ((mergeDict(src) || {}).senses || []).length - (dict.senses || []).length) : 0;
    return { word: v.word, pos: v.pos || '', dict, dropped, mismatch: dict ? posMismatch(dict, v.pos || '') : [], errors: dict ? dictProblems(dict).filter((p) => p.level === 'error') : [] };
  });
  const ok = results.filter((r) => r.dict && r.dict.senses && r.dict.senses.length && !r.errors.length);
  let written = 0, flagged = [], mismatched = results.filter((r) => r.dict && r.mismatch.length && !r.errors.length).map((r) => r.word);
  if (!dry && ok.length) {
    // Đọc lại session.json ngay trước khi ghi (tra mạng có thể lâu): chỉ ghi "dict" của đúng từ đó
    let json;
    try { json = readJSON(s.file); } catch (e) { console.error(red(`${rel(s.file)} không đọc lại được: ${e.message}. Không ghi gì.`)); return 1; }
    const flags = Array.isArray(json.flags) ? json.flags : [];
    (json.vocab || []).forEach((v, i) => {
      const r = v && ok.find((x) => fold(x.word) === fold(v.word));
      if (!r || (v.dict && !a.overwrite)) return;
      v.dict = r.dict;
      written++;
      const ps = dictPos(r.dict);
      const where = `/vocab/${i}/pos`;
      if (!v.pos && ps.length >= 2 && !flags.some((f) => f && f.where === where)) {
        flags.push({ where, why: `từ "${v.word}" có nghĩa ở nhiều từ loại (${ps.join(', ')}) trong "dict": ghi "pos" theo nghĩa trong bài rồi xoá cờ này` });
        flagged.push(v.word);
      }
      // "pos" rõ mà từ điển chỉ có nghĩa của từ loại khác: đã giữ tất cả, người học (hoặc trợ lý) xem lại
      const dictWhere = `/vocab/${i}/dict`;
      if (r.mismatch.length && !flags.some((f) => f && f.where === dictWhere)) {
        flags.push({ where: dictWhere, why: `từ "${v.word}" có "pos": "${v.pos}" nhưng "dict" chỉ có nghĩa của từ loại khác (${r.mismatch.join(', ')}): đã giữ mọi nghĩa; kiểm tra "pos" của từ, hoặc xoá nghĩa không đúng khỏi "dict", rồi xoá cờ này` });
      }
    });
    if (flags.length) json.flags = flags;
    if (written) writeJSON(s.file, json);
  }
  console.log(`${ok.length ? green('✔') : yellow('▲')} dict ${s.id}: ${dry ? 'sẽ điền' : 'đã điền'} ${dry ? ok.length : written}/${todo.length} từ${a.online ? ` · ${requests} yêu cầu mạng` : ' · lõi offline, không gọi mạng'}`);
  const width = Math.min(26, Math.max(8, ...results.map((r) => `${r.word}${r.pos ? ` (${r.pos})` : ''}`.length)));
  for (const r of results) {
    const head = `${r.word}${r.pos ? ` (${r.pos})` : ''}`.padEnd(width);
    if (!r.dict || !r.dict.senses) { console.log(`  ${head}  ${yellow('▲ không có nghĩa trong lõi')}${a.online ? '' : dim(' (thử --online)')}`); continue; }
    if (r.errors.length) { console.log(`  ${head}  ${red(`✖ ${r.errors.map((e) => e.msg).join('; ')}`)}`); continue; }
    const d = r.dict;
    const byPos = dictPos(d).map((p) => `${POS_NAME[p] || p} ${d.senses.filter((x) => x.pos === p).length}`).join(', ');
    const srcs = [...new Set([...d.senses.map((x) => x.source), ...(d.forms ? [d.forms.source] : []), ...(d.collocations || []).map((x) => x.source)])].join(', ');
    const lv = d.level ? [d.level.cefr, d.level.tsl && `TSL #${d.level.tsl}`, d.level.gb && `GB #${d.level.gb}`].filter(Boolean).join(' · ') : '';
    const posNote = r.mismatch.length ? yellow(` · ▲ không có nghĩa nào của từ loại "${r.pos}" (chỉ có ${r.mismatch.join(', ')}), giữ tất cả`) : r.dropped ? dim(` · bỏ ${r.dropped} nghĩa của từ loại khác`) : '';
    console.log(`  ${head}  ${d.senses.length} nghĩa (${byPos})${posNote}${d.forms ? ' · dạng' : ''}${d.family ? ` · họ từ ${d.family.length}` : ''}${d.synonyms ? ` · đồng nghĩa ${d.synonyms.length}` : ''}${d.collocations ? ` · collocation ${d.collocations.length}` : ''}${lv ? ` · ${lv}` : ''}${dim(` · ${srcs}`)}`);
  }
  if (flagged.length) console.log(yellow(`▲ Nhiều từ loại, chưa có "pos" (đã gắn cờ để chọn nghĩa đúng bài): ${flagged.join(', ')}`));
  if (mismatched.length) console.log(yellow(`▲ "pos" không khớp từ điển (chỉ có nghĩa của từ loại khác, đã giữ tất cả${dry ? '' : ' và gắn cờ'}): ${mismatched.join(', ')}`));
  if (stopped) console.log(red(`✖ Dừng tra trực tuyến: ${stopped}. Đã dùng lõi offline cho các từ; chạy lại sau để thêm phần trực tuyến.`));
  if (!dry && written) console.log(dim(`Đã ghi "dict" vào ${rel(s.file)}: đọc lại tệp trước khi sửa tay; chạy npm run build. Nghĩa giáo viên ("meaning", "example"…) giữ nguyên.`));
  return stopped ? 1 : 0;
}

// ---------- setup-ai ----------
/** Cài máy chủ MCP nhip vào cấu hình Claude Desktop, Codex (gộp, sao lưu tệp cũ). Không có --apply: chỉ xem. */
function cmdSetupAi(a) {
  const LABEL = { ok: green('đã cài'), missing: 'chưa cài', stale: yellow('cần cập nhật đường dẫn'), error: red('lỗi') };
  const rows = a.apply ? setupAi.apply({ root: ROOT }) : setupAi.plan({ root: ROOT });
  if (a.json) { console.log(JSON.stringify(rows, null, 2)); return rows.some((r) => r.status === 'error') ? 1 : 0; }
  console.log('Claude Code, Cursor, VS Code: dùng cấu hình có sẵn trong dự án (.mcp.json, .cursor/mcp.json, .vscode/mcp.json).');
  if (!rows.length) console.log('Không thấy Claude Desktop hay Codex trên máy này.');
  for (const r of rows) console.log(`  ${r.label}: ${LABEL[r.status]}${r.changed ? ' (vừa ghi)' : ''}${r.detail ? ` · ${r.detail}` : ''}
    ${r.file}`);
  const todo = rows.filter((r) => r.status === 'missing' || r.status === 'stale');
  if (!a.apply && todo.length) console.log(`Chạy lại với --apply để cài cho ${todo.map((r) => r.label).join(', ')} (tệp cũ được sao lưu cạnh nó).`);
  if (a.apply && rows.some((r) => r.changed)) console.log('Xong. Thoát hẳn rồi mở lại trợ lý vừa cài (Claude Desktop: chuột phải biểu tượng ở khay hệ thống → Quit).');
  return rows.some((r) => r.status === 'error') ? 1 : 0;
}

// ---------- clean ----------
/** Xoá thư mục tạm .tmp/ ở gốc dự án (Markdown từ read, khoá đáp án của agent). Không đụng tệp nào khác. */
function cmdClean() {
  const dir = path.join(ROOT, '.tmp');
  let st;
  try { st = fs.lstatSync(dir); } catch { console.log('Không có .tmp/: không có gì để xoá.'); return 0; }
  if (st.isSymbolicLink()) { console.error(red('.tmp là liên kết tới thư mục khác, không xoá. Xoá tay liên kết đó nếu cần.')); return 1; }
  // Buổi học còn trỏ vào .tmp/ (ảnh, audio, tài liệu): xoá thì câu hỏi mất ảnh/âm thanh mà không ai biết
  const refs = scratchRefs(loadAll());
  if (refs.length) {
    console.error(red(`✖ Không xoá .tmp/: ${refs.length} chỗ trong content/sessions/ còn trỏ vào đó:`));
    for (const x of refs.slice(0, 10)) console.error(`  ${x}`);
    console.error('Chép tệp vào tai-lieu/<session-id>/ (attach, hoặc read <tệp.docx> --media tai-lieu/<session-id>/hinh), sửa các đường dẫn đó, chạy npm run build rồi chạy lại clean.');
    return 1;
  }
  const n = st.isDirectory() ? countFiles(dir) : 1;
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {
    console.error(red(`Không xoá được .tmp/: ${e.code === 'EBUSY' || e.code === 'EPERM' ? 'có tệp đang mở (đóng tệp đó rồi chạy lại)' : e.code || e.message}`));
    return 1;
  }
  console.log(`${green('✔')} Đã xoá .tmp/ (${n} tệp)`);
  return 0;
}

// ---------- hook ----------
const HOOK_MAX = 20;

/** In lỗi cho agent: nhóm theo tệp, tối đa HOOK_MAX dòng lỗi. */
function hookFail(header, problems, more, hint) {
  const lines = [header];
  let shownN = 0, last = '';
  for (const p of problems) {
    if (shownN >= HOOK_MAX) break;
    if (p.file !== last) { lines.push(p.file); last = p.file; }
    lines.push(`  ${p.msg}`);
    shownN++;
  }
  if (problems.length > shownN) lines.push(`+${problems.length - shownN} lỗi nữa (${more})`);
  if (hint) lines.push(hint);
  process.stderr.write(lines.join('\n') + '\n');
  return 2;
}

// Biến môi trường chuyển cho hook của bản sao eval (không chuyển token, khoá của phiên)
const HOOK_ENV = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL', 'NHIP_TODAY']);

/** Mã của bản kia giống hệt từng byte công cụ của dự án này (tools/content.mjs và mọi tools/lib/*.mjs). */
function sameTools(other) {
  const libs = (d) => { try { return fs.readdirSync(path.join(d, 'tools', 'lib')).filter((n) => n.endsWith('.mjs')).sort(); } catch { return []; } };
  const mine = libs(ROOT);
  if (libs(other).join() !== mine.join()) return false;
  return [path.join('tools', 'content.mjs'), ...mine.map((n) => path.join('tools', 'lib', n))].every((f) => {
    try { return fs.readFileSync(path.join(other, f)).equals(fs.readFileSync(path.join(ROOT, f))); } catch { return false; }
  });
}

// Tệp gốc lớn hơn thế này thì hook không đọc (hook chạy sau mỗi lần sửa, hết giờ sau 30 giây); lệnh verify vẫn đọc
const HOOK_SOURCE_MAX = 20 * 1024 * 1024;

/**
 * Hook: đối chiếu đáp án ghi nguồn "tai-lieu" của buổi vừa sửa với khoá trong tệp gốc. Chỉ đáp án khác khoá mới là lỗi (bài đang
 * chép dở thì thiếu câu là bình thường). Trả { wrong: [{ file, msg }], note }: note luôn nói rõ bao nhiêu câu đã, chưa đối chiếu.
 */
function hookAnswers(id) {
  const session = readJSON(path.join(PATHS.sessions, id, 'session.json'));
  const total = (session.exercises || []).flatMap((x) => (x && x.questions) || []).filter(isDocKeyed).length;
  if (!total) return { wrong: [], note: '' };
  const skipped = (why) => ({ wrong: [], note: `▲ CHƯA đối chiếu ${total} đáp án "tai-lieu" với tệp gốc: ${why}` });
  const files = verifySources(id, {});
  if (!files.length) return skipped(`không có tệp trong tai-lieu/${id}/ (attach tệp gốc)`);
  const size = files.reduce((n, f) => n + fs.statSync(f).size, 0);
  if (size > HOOK_SOURCE_MAX) return skipped(`tệp gốc quá lớn cho hook, chạy node tools/content.mjs verify ${id}`);
  const { res, notes } = compareSession(id, session, files);
  const wrong = res.errors.filter((e) => e.kind === 'key' && /\/answer$/.test(e.path || '')).map((e) => ({ file: shown(path.join(PATHS.sessions, id, 'session.json')), msg: `${e.where}: ${e.why}` }));
  const left = total - res.keyed.checked;
  if (!left) return { wrong, note: `đã đối chiếu ${total}/${total} đáp án với tệp gốc` };
  const two = res.flags.find((f) => f.kind === 'key' && /hai khoá khác nhau|có thể thuộc bài khác/.test(f.why));
  const why = two ? cut(`${two.where}: ${two.why}`, 160) : notes.length ? cut(notes[0], 160) : 'không thấy khoá dạng "101 A" cho các câu này; tự đối chiếu từng câu';
  return { wrong, note: `▲ CHƯA đối chiếu ${left}/${total} đáp án "tai-lieu" với tệp gốc: ${why}` };
}

/**
 * PostToolUse hook: chỉ chạy khi tệp vừa sửa nằm trong content/. Lỗi → exit 2 để agent tự sửa.
 * Tệp nằm trong content/ của một bản sao eval (có tệp COPY_MARKER do tools/evals/grade.mjs setup ghi) mà
 * công cụ giống hệt dự án này: chạy hook của chính bản đó, để vòng tự sửa vẫn hoạt động và không đụng dự án này.
 * Thư mục lạ chỉ có dạng dự án (tải về, bản của người khác) thì không chạy mã của nó.
 */
function cmdHook() {
  let input = '';
  try { input = fs.readFileSync(0, 'utf8'); } catch { /* không có stdin */ }
  let file = '';
  try {
    const j = JSON.parse(input || '{}');
    file = j.tool_input?.file_path || j.tool_input?.path || '';
  } catch { /* bỏ qua */ }
  if (!file) return 0;
  // Đường dẫn thật (tên ngắn 8.3 như OMNIBO~1, liên kết); Windows so sánh không phân biệt hoa thường
  const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const real = realPath(file);
  const abs = key(real);
  const under = (dir) => abs.startsWith(key(realPath(dir)) + path.sep);
  if (!under(ROOT)) {
    // Đã được hook khác chuyển tới mà tệp vẫn ngoài dự án này (vd. tools/ của bản kia là liên kết): dừng, không chuyển tiếp nữa
    if (process.env.NHIP_HOOK_DELEGATED) return 0;
    const other = findProjectRoot(path.dirname(real));
    if (!other || key(other) === key(realPath(ROOT)) || !under(path.join(other, 'content'))) return 0;
    // Chỉ chạy công cụ thật sự nằm trong bản kia; tools/ trỏ ra ngoài (liên kết) thì hook con không build được bản đó
    const otherTool = path.join(other, 'tools', 'content.mjs');
    const otherKey = key(realPath(other));
    for (const f of [otherTool, path.join(other, 'tools', 'lib', 'content.mjs')]) {
      if (!key(realPath(f)).startsWith(otherKey + path.sep)) return 0;
    }
    if (!fs.existsSync(path.join(other, COPY_MARKER)) || !sameTools(other)) {
      process.stderr.write(`[content hook] bỏ qua ${other}: chỉ chạy hook cho bản sao eval (có ${COPY_MARKER}) có công cụ giống hệt dự án này\n`);
      return 0;
    }
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => HOOK_ENV.has(k.toUpperCase())));
    const r = spawnSync(process.execPath, [otherTool, 'hook'],
      { cwd: other, input, encoding: 'utf8', timeout: 25000, env: { ...env, NHIP_HOOK_DELEGATED: '1' } });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    if (r.status == null) { process.stderr.write(`[content hook] không chạy được hook của ${other}: ${r.error ? r.error.message : 'hết giờ'}\n`); return 2; }
    return r.status;
  }
  if (!under(PATHS.content) || under(path.join(PATHS.content, 'schema')) || under(PATHS.inbox)) return 0;
  try {
    if (under(PATHS.examples)) {
      // Bài mẫu là khuôn cho agent: phải 0 lỗi và 0 lưu ý
      const problems = check(loadAll(PATHS.examples)).flatMap((e) => [...e.errors, ...e.warnings.map((w) => ({ ...w, msg: `(lưu ý) ${w.msg}` }))]);
      if (problems.length) {
        return hookFail(`[content hook] bài mẫu trong content/examples/ phải 0 lỗi và 0 lưu ý; còn ${problems.length}:`, problems,
          'chạy node tools/content.mjs validate --examples để xem hết', '');
      }
    }
    const res = runBuild();
    if (res.code) {
      const problems = res.entries.flatMap((e) => e.errors);
      return hookFail(`[content hook] ${problems.length} lỗi nội dung, data/content.js CHƯA được cập nhật:`, problems,
        'chạy npm run validate để xem hết', exampleHint(res.entries));
    }
    const n = counts(res.content);
    const ws = res.entries.flatMap((e) => e.warnings.map((w) => cut(`${e.id}: ${w.msg}`, 160)));
    let line = `✔ build · ${n.sessions} buổi · ${n.vocab} từ · ${n.exercises} bài · ${n.questions} câu · ${ws.length} lưu ý`;
    if (ws.length) line += `: ${ws.slice(0, 3).join('; ')}${ws.length > 3 ? `; +${ws.length - 3}` : ''}`;
    const id = path.relative(realPath(PATHS.sessions), real).split(path.sep)[0];
    if (under(PATHS.sessions) && fs.existsSync(path.join(PATHS.sessions, id, 'session.json'))) {
      let a;
      try { a = hookAnswers(id); } catch (e) { a = { wrong: [], note: `▲ CHƯA đối chiếu đáp án với tệp gốc: ${cut(e.message, 160)}` }; }
      if (a.wrong.length) {
        return hookFail(`[content hook] ${id}: ${a.wrong.length} đáp án ghi "tai-lieu" khác khoá trong tệp gốc (data/content.js đã đóng gói bản này):`, a.wrong,
          `chạy node tools/content.mjs verify ${id} để xem hết`, 'Mở tệp gốc xem lại câu đó rồi sửa cho khớp. Khoá đó là của bài khác thì giữ đáp án, nêu trong báo cáo. Người học nói rõ đáp án khác tài liệu thì ghi "answerSource": "nguoi-hoc".');
      }
      if (a.note) line += ` · ${a.note}`;
    }
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: line } }) + '\n');
    return 0;
  } catch (e) {
    // Lỗi bất ngờ vẫn phải về tới agent (mã 2), không thì vòng tự sửa dừng im lặng
    process.stderr.write(`[content hook] ${e.message}\n`);
    return 2;
  }
}

// ---------- audio, image: GỌI MẠNG (Wiktionary, Wikimedia Commons, Openverse), chỉ khi người học yêu cầu hoặc đồng ý ----------
// Thời điểm của yêu cầu mạng cuối (chỉ một con số, trong thư mục tạm của máy): lần chạy liền sau vẫn cách ≥ 6 giây
const NET_STATE = path.join(os.tmpdir(), 'nhip-toeic-mang.json');

function netClient() {
  // Test: dữ liệu mạng giả từ tệp JSON (tools/lib/wikimedia.mjs fixtureFetch), không bao giờ ra mạng
  if (process.env.NHIP_NET_FIXTURE) {
    const client = createClient({ fetch: fixtureFetch(JSON.parse(fs.readFileSync(process.env.NHIP_NET_FIXTURE, 'utf8'))), minIntervalMs: 0 });
    client.fixture = true;
    return client;
  }
  let lastAt = null;
  try {
    const v = JSON.parse(fs.readFileSync(NET_STATE, 'utf8')).lastAt;
    if (Number.isFinite(v) && v <= Date.now()) lastAt = v;
  } catch { /* chưa có */ }
  return createClient({ lastAt });
}

function saveNetState(client) {
  if (client.fixture || !Number.isFinite(client.stats.lastAt)) return;
  try { fs.writeFileSync(NET_STATE, `${JSON.stringify({ lastAt: client.stats.lastAt })}\n`); } catch { /* không bắt buộc */ }
}

/** --giong "us,uk" → ['us', 'uk'] (thứ tự us, uk, au, ca; "gb" = uk); sai → { bad }. */
function parseAccents(v) {
  if (v === undefined) return { accents: ACCENTS };
  if (typeof v !== 'string' || !v.trim()) return { bad: '(trống)' };
  const list = v.toLowerCase().split(/[\s,;]+/).filter(Boolean).map((x) => (x === 'gb' ? 'uk' : x));
  const bad = list.filter((x) => !ACCENTS.includes(x));
  return bad.length || !list.length ? { bad: bad.join(', ') || v } : { accents: ACCENTS.filter((x) => list.includes(x)) };
}

const accLabel = (list) => list.map((x) => ACCENT_LABEL[x] || x).join(', ');
/** Đối số cho shell: ngoặc kép khi an toàn, ngoặc đơn khi có $, `, ", \. */
const shq = (s) => (/^[^"$`\\]*$/.test(s) ? `"${s}"` : `'${s.replace(/'/g, "'\\''")}'`);

function printAudio(s, r, dry) {
  const byWord = (list) => {
    const m = new Map();
    for (const x of list) m.set(x.word, [...(m.get(x.word) || []), x.accent]);
    return [...m].map(([w, accs]) => `${w} (${accLabel(accs)})`).join(', ');
  };
  if (dry) {
    console.log(`${bold('Xem trước')} ${s.id}: ${r.planned.length} tệp sẽ tải hoặc tạo, ${r.reused.length} tệp đã có sẽ dùng lại · ${r.requests} yêu cầu mạng · chưa tải, chưa ghi gì`);
    for (const p of r.planned) {
      console.log(`  ${p.word} (${ACCENT_LABEL[p.accent]}) ← ${p.source === 'windows-sapi' ? `giọng Windows ${p.title}` : `${p.title} · ${p.license} · ${p.author || 'không rõ tác giả'}`}`);
    }
  } else {
    const n = r.downloaded.length + r.synthesized.length + r.reused.length;
    console.log(`${n ? green('✔') : yellow('▲')} audio ${s.id}: ${r.downloaded.length} bản ghi mới (Commons), ${r.reused.length} tệp dùng lại, ${r.synthesized.length} giọng Windows · ${r.requests} yêu cầu mạng`);
    for (const d of r.downloaded) console.log(dim(`  + ${d.word} (${ACCENT_LABEL[d.accent]}): ${d.file} · ${d.license} · ${d.author || 'không rõ tác giả'}`));
    for (const d of r.synthesized) console.log(dim(`  + ${d.word} (${ACCENT_LABEL[d.accent]}): ${d.file} · giọng Windows ${d.voice}`));
  }
  if (r.silent.length) console.log(yellow(`▲ Chưa có âm thanh nào: ${cut(r.silent.join(', '), 400)}${r.stopped ? '' : ' (không có bản ghi hợp lệ; --sapi tạo giọng Windows)'}`));
  const perAccent = ACCENTS.map((x) => [x, r.missing.filter((m) => m.accents.includes(x)).length]).filter(([, k]) => k);
  if (perAccent.length) console.log(dim(`  Còn thiếu theo giọng: ${perAccent.map(([x, k]) => `${ACCENT_LABEL[x]} ${k} từ`).join(', ')}`));
  if (r.rejected.length) console.log(yellow(`▲ Bỏ qua vì giấy phép: ${cut(r.rejected.map((x) => `${x.title} (${x.license})`).join(', '), 300)}`));
  if (r.ambiguous.length) console.log(yellow(`▲ Nhiều cách đọc theo loại từ, chưa chọn: ${byWord(r.ambiguous)}. Ghi "pos" cho từ rồi chạy lại`));
  for (const f of r.failed) console.log(yellow(`▲ ${f.word} (${ACCENT_LABEL[f.accent]}): ${f.why}${f.title ? ` (${f.title})` : ''}`));
  if (r.skipped.length) console.log(yellow(`▲ Bỏ qua từ có "word" cần sửa: ${r.skipped.map((x) => `${x.word} (${x.why})`).join(', ')}`));
  if (r.kept.length) console.log(yellow(`▲ Giữ âm thanh vừa có trong session.json (thay bằng --overwrite nếu người học muốn): ${byWord(r.kept)}`));
  for (const x of r.notes) console.log(yellow(`▲ ${x}`));
  if (r.stopped) console.log(red(`✖ Dừng: ${r.stopped}. Phần đã tải đã được lưu và ghi công; chạy lại sau (tệp đã tải được dùng lại, không tải lại).`));
  if (r.written) console.log(dim(`Đã ghi audio, audioCredit vào ${rel(s.file)}: đọc lại tệp trước khi sửa tay; chạy npm run build để cập nhật data/content.js.`));
}

async function cmdAudio(a) {
  const usage = 'Dùng: node tools/content.mjs audio <session-id> [--giong us,uk,au,ca] [--sapi] [--dry-run] [--overwrite]';
  if (!a._[1] || a._.length > 2) { console.error(red(usage)); return 1; }
  const acc = parseAccents(a.giong);
  if (acc.bad) { console.error(red(`--giong không hiểu "${acc.bad}": dùng us, uk, au, ca cách nhau bằng dấu phẩy, vd. --giong us,uk`)); return 1; }
  const s = openSession(a._[1]);
  if (!s) return 1;
  if (!Array.isArray(s.json.vocab) || !s.json.vocab.length) { console.log(`Buổi ${s.id} chưa có từ vựng: không có gì để tìm.`); return 0; }
  const dry = !!a['dry-run'];
  const client = netClient();
  console.log(dim(`Tìm bản ghi phát âm (Wiktionary, Wikimedia Commons; tối đa 10 yêu cầu/phút)${dry ? '; xem trước: không tải, không ghi' : ''}…`));
  let r;
  try {
    r = await runAudio({ root: ROOT, sessionFile: s.file, accents: acc.accents, sapi: !!a.sapi, dryRun: dry, overwrite: !!a.overwrite, client, log: (m) => console.log(dim(`  ${m}`)) });
  } catch (e) {
    if (e instanceof UsageError) { console.error(red(e.message)); return 1; }
    throw e;
  } finally {
    saveNetState(client);
  }
  printAudio(s, r, dry);
  return r.stopped ? 1 : 0;
}

async function cmdImage(a) {
  const usage = 'Dùng: node tools/content.mjs image <session-id> --auto | --xem | --list [--word X]   hoặc   image <session-id> --pick <từ>=<File:…> [--overwrite]';
  const hasPick = a.pick !== undefined;
  const modes = [a.list, a.auto, a.xem, hasPick].filter(Boolean).length;
  if (!a._[1] || a._.length > 2 || modes !== 1) { console.error(red(usage)); return 1; }
  if (a.word !== undefined && (typeof a.word !== 'string' || !a.word.trim())) { console.error(red('--word cần một từ của buổi, vd. --word warehouse')); return 1; }
  const s = openSession(a._[1]);
  if (!s) return 1;
  const client = netClient();
  try {
    const logf = (m) => console.log(dim(`  ${m}`));
    const conceptText = (c) => (c ? `khái niệm ${c.id} "${c.en}" / "${c.vi}" (${c.confidence === 'cao' ? 'chắc chắn' : 'khá chắc'}: ${c.why})` : 'không xác định được khái niệm theo nghĩa: cần người chọn');
    if (a.auto) {
      console.log(dim('Tự chọn ảnh khi chắc chắn (Wikidata theo nghĩa tiếng Việt, Wikimedia Commons; tối đa 10 yêu cầu/phút)…'));
      const r = await autoImages({ root: ROOT, sessionFile: s.file, word: typeof a.word === 'string' ? a.word : '', client, log: logf });
      for (const x of r.picked) console.log(`${green('✔')} ${x.word}: ${x.file} · ${conceptText(x.concept)}${x.removed.length ? dim(` · đã xoá ${x.removed.join(', ')}`) : ''}`);
      for (const x of r.failed) console.log(yellow(`▲ ${x.word}: ${x.why}`));
      if (r.review.length) console.log(yellow(`▲ Cần chọn cùng người học: ${r.review.map((w) => w.word).join(', ')}. Xem ảnh: node tools/content.mjs image ${s.id} --xem`));
      if (r.abstract.length) console.log(dim(`Không lấy ảnh (từ trừu tượng hoặc không có ảnh hợp lệ): ${r.abstract.map((w) => w.word).join(', ')}`));
      if (!r.picked.length && !r.review.length && !r.abstract.length && !r.stopped) console.log('Mọi từ đã có "image". Tìm cho một từ: --word <từ>.');
      if (r.picked.length) console.log(dim(`Đã ghi image, imageCredit vào ${rel(s.file)}; ảnh đã xoá siêu dữ liệu. Chạy npm run build.`));
      console.log(dim(`${r.requests} yêu cầu mạng.`));
      if (r.stopped) { console.log(red(`✖ Dừng: ${r.stopped}. Chạy lại sau.`)); return 1; }
      return 0;
    }
    if (a.xem) {
      console.log(dim('Tải ảnh ứng viên vào .tmp/xem-anh/ để xem (đã xoá siêu dữ liệu); không ghi gì vào buổi học…'));
      const r = await reviewSheet({ root: ROOT, sessionFile: s.file, word: typeof a.word === 'string' ? a.word : '', client, log: logf });
      if (!r.words.length && !r.stopped) console.log('Không có từ nào cần xem (các từ còn lại đã có ảnh hoặc tự chọn được: --auto). Xem một từ: --word <từ>.');
      for (const w of r.words) {
        console.log(`${bold(w.word)} (${w.meaning || '—'}): ${conceptText(w.concept)}`);
        if (w.sheet) console.log(`  bảng ảnh: ${w.sheet}`);
        for (const x of w.items) console.log(`  ${x.n}. ${x.title} · ${x.license}${x.why.length ? dim(` · ${x.why.join(', ')}`) : ''}\n     ${dim(`xem: ${x.file} · chọn: node tools/content.mjs image ${s.id} --pick ${shq(`${w.word}=${x.pick}`)}`)}`);
      }
      console.log(dim(`${r.requests} yêu cầu mạng. Mở bảng ảnh, chọn số phù hợp nghĩa nhất cùng người học; không phù hợp thì bỏ qua (từ trừu tượng không cần ảnh). Xoá .tmp/ bằng clean khi xong.`));
      if (r.stopped) { console.log(red(`✖ Dừng: ${r.stopped}. Chạy lại sau.`)); return 1; }
      return 0;
    }
    if (a.list) {
      console.log(dim('Tìm ảnh (Wikidata theo nghĩa, Wikimedia Commons, dự phòng Openverse; tối đa 10 yêu cầu/phút; không tải gì)…'));
      const r = await listImages({ sessionFile: s.file, word: typeof a.word === 'string' ? a.word : '', client, log: (m) => console.log(dim(`  ${m}`)) });
      if (!r.words.length && !r.stopped) console.log('Mọi từ đã có "image". Tìm cho một từ: --word <từ>.');
      for (const w of r.words) {
        const head = w.candidates.length ? `${w.candidates.length} ứng viên${w.fallback ? ' (có Openverse)' : ''}` : 'không có ảnh hợp giấy phép (từ trừu tượng thường không cần ảnh)';
        console.log(`${bold(w.word)}: ${head}${w.rejected ? dim(` · bỏ ${w.rejected} ảnh vì giấy phép`) : ''}${w.unsafe ? dim(` · bỏ ${w.unsafe} ảnh không phù hợp`) : ''}`);
        console.log(dim(`  ${conceptText(w.concept)}${w.auto ? ' · tự chọn được (--auto)' : ''}`));
        w.candidates.forEach((c, i) => {
          console.log(`  ${i + 1}. ${c.title} · ${c.license.short} · ${c.author || 'không rõ tác giả'}${c.source === 'openverse' ? ` · ${c.provider || '?'}, qua Openverse` : ''}${c.why && c.why.length ? dim(` · ${c.why.join(', ')}`) : ''}`);
          console.log(dim(`     ảnh: ${c.thumbUrl}`));
          console.log(dim(`     trang: ${c.pageUrl}`));
          console.log(dim(`     chọn: node tools/content.mjs image ${s.id} --pick ${shq(`${w.word}=${c.pick}`)}`));
        });
      }
      console.log(dim(`${r.requests} yêu cầu mạng. Chỉ chọn ảnh cho từ cụ thể, cùng người học (ảnh hiện ở mặt sau thẻ).`));
      if (r.stopped) { console.log(red(`✖ Dừng: ${r.stopped}. Chạy lại sau.`)); return 1; }
      return 0;
    }
    const r = await pickImage({ root: ROOT, sessionFile: s.file, pick: a.pick, overwrite: !!a.overwrite, client, log: (m) => console.log(dim(`  ${m}`)) });
    console.log(`${green('✔')} ${r.word}: ${r.file}${r.reused ? ' (đã tải trước đó, dùng lại)' : ''} · ${r.entry.license}`);
    console.log(dim(`  imageCredit: ${r.credit}`));
    console.log(dim(r.written ? `Đã ghi image, imageCredit vào ${rel(s.file)}: đọc lại tệp trước khi sửa tay; chạy npm run build để cập nhật data/content.js.`
      : 'session.json đã có đúng ảnh này, không ghi lại.'));
    return 0;
  } catch (e) {
    if (e instanceof UsageError) { console.error(red(e.message)); return 1; }
    if (e instanceof NetError) { console.error(red(`✖ Dừng: ${e.message}. Chưa ghi gì vào session.json; chạy lại sau.`)); return 1; }
    throw e;
  } finally {
    saveNetState(client);
  }
}

const HELP = `Công cụ nội dung lớp (Nhịp TOEIC). Quy trình thêm bài học: docs/agent/them-bai-hoc.md
Tệp nguồn ngoài dự án (và ngoài thư mục tạm): read, attach, answers, vocab chỉ đọc khi thêm --ngoai-du-an,
và chỉ khi người học đã đưa đúng đường dẫn đó.

  status [--json]            hôm nay, hộp thư (tệp đã chép vào tai-lieu/ được đánh dấu "đã chép"), 5 buổi có ngày
                             muộn nhất (ngày đã sửa ghi "(ngày …)"), câu chưa có đáp án, cần build không
      node tools/content.mjs status
  read <tệp> [--media <thư mục>] [--out <tệp.md>] [--force] [--hidden] [--ngoai-du-an]
                             .docx ra Markdown (đậm, gạch chân, tô sáng, {màu …}, ~~gạch ngang~~, bảng, danh sách; đầu/chân
                             trang, chú thích, nhận xét in ở cuối); .txt/.md in nguyên văn; chỗ trống "____" rút thành ___;
                             --out chỉ ghi tệp .md/.txt vào .tmp/ ở gốc dự án (hoặc thư mục tạm của máy, ghi đè ở đó
                             cần --force); --media chỉ trích vào tai-lieu/<session-id>/… hoặc .tmp/; --hidden in cả chữ ẩn
      node tools/content.mjs read "content/_inbox/BTVN buoi 9.docx" --out .tmp/btvn-buoi-9.md
      node tools/content.mjs read "content/_inbox/BTVN buoi 9.docx" --media tai-lieu/2026-10-02-part-6-cau-noi/hinh
                             .pdf (pdftotext: thứ tự đọc, bảng, khoá; báo trang không có lớp chữ; máy chỉ có bản Poppler thì không
                             dựng được bảng, đọc tiếp và ▲ NO_TABLE; trang hai cột vẫn ghép cột trái trước cột phải, ▲ TWO_COLUMNS),
                             .xlsx (từng ô, báo sheet ẩn),
                             .pptx (theo thứ tự slide, bảng, ghi chú); ghi bản trích xuất .tmp/extract/… cho verify
      node tools/content.mjs read "content/_inbox/BTVN buoi 12.pdf" --out .tmp/btvn-buoi-12.md
  convert <tệp.doc|.xls|.ppt>  đổi tệp Office cũ sang .docx/.xlsx/.pptx trong .tmp/convert/ bằng Office trên máy
                             (tối đa 60 giây; từ chối khi PowerPoint đang mở)
      node tools/content.mjs convert "content/_inbox/de cu.doc"
  render <tệp.pdf|ảnh> [--pages 1,3-4] [--dpi 200] [--no-ocr]
                             cắt trang thành ảnh .tmp/render/<tên>/p<N>.png và OCR tiếng Anh p<N>.ocr.json (Windows);
                             sau đó chép nguyên văn từng trang vào .tmp/transcribe/<tên>-p<N>.txt
      node tools/content.mjs render "content/_inbox/anh bang.jpg"
  verify <session-id> [--nguon <tệp,…>] [--json]
                             đối chiếu mọi đề, lựa chọn, đoạn văn, từ, lời thoại (transcript) AI ghi với tệp gốc trong
                             tai-lieu/<id>/ (kể cả tệp attach --no-resource; và bản chép của trang ảnh, OCR); kiểm cấu trúc
                             (số câu, số lựa chọn, chỗ trống, khoá); ✖ lỗi cấu trúc thì mã 2
      node tools/content.mjs verify 2026-10-02-part-6-cau-noi
  new --date YYYY-MM-DD --title "…" [--parts 5,6 | 6-7 | L | R] [--time 19:00] [--slug …] [--force]
                             tạo content/sessions/<ngày>-<slug>/; từ chối nếu đã có buổi cùng ngày; không biết giờ thì bỏ --time;
                             --parts: L = Part 1–4, R = Part 5–7
      node tools/content.mjs new --date 2026-10-02 --title "Part 6: Câu nối" --parts 6 --time 19:00
  attach <session-id> <tệp…> [--label "…"] [--no-resource] [--ngoai-du-an]
                             chép tệp gốc vào tai-lieu/<id>/ (tên ASCII), thêm vào resources, in url; ▲ khi tên giống tệp
                             đáp án/lời thoại (cần --no-resource) hoặc khi tên đã có tệp khác (tệp mới có hậu tố -2)
      node tools/content.mjs attach 2026-10-02-part-6-cau-noi "content/_inbox/BTVN buoi 9.pdf" --label "BTVN buổi 9 (PDF)"
  answers <session-id> <exercise-id> <tệp-khoá.txt | -> [--source tai-lieu|nguoi-hoc|tro-ly] [--overwrite] [--by-position]
                             điền đáp án theo số câu: "101 A", "1B 2C", "131: D", "101-105: ABCDA", "101-105 B C D A C"
                             (dòng do read in ra dùng được: bỏ **, <u>, {màu …: }; "101. B vì …" đọc kèm ▲ đối chiếu);
                             khoá là tệp chữ hoặc stdin (DOCX, PDF: đọc trước rồi chỉ truyền dòng khoá);
                             đổi đáp án tài liệu/người học đang có thì từ chối cả khoá (in phần không xung đột bị giữ lại),
                             trừ khi có --overwrite (hỏi người học trước); đáp án đổi thì explain cũ bị xoá, viết lại;
                             khoá 1–4 cho bài có câu 101–108 cần --by-position
      node tools/content.mjs answers 2026-10-02-part-6-cau-noi p6-tu-noi .tmp/dap-an.txt
  explain <session-id> <exercise-id> --missing [--parts 1-4] [--out <tệp.md>]
  explain <session-id> <exercise-id> <tệp-lời-giải | -> [--overwrite]
                             --missing: in câu có đáp án mà chưa có lời giải (đề, lựa chọn, đáp án, lời thoại, đoạn văn);
                             tệp lời giải: mỗi câu mở bằng "101: …" (dòng sau không có số thuộc câu đó, Markdown);
                             chỉ điền câu đã có đáp án, giữ lời giải đã có (--overwrite: hỏi người học trước);
                             đáp án trợ lý tự giữ tiền tố trợ lý; quy ước viết: docs/agent/de-thi.md mục "Hoàn thiện bộ đề"
      node tools/content.mjs explain 2026-12-12-de-thi-ets-2026 de-thi-ets-2026-test-1 --missing --parts 5 --out .tmp/giai-thich/t1-p5.md
      node tools/content.mjs explain 2026-12-12-de-thi-ets-2026 de-thi-ets-2026-test-1 .tmp/giai-thich/t1-p5.txt
  vocab <session-id> <tệp.txt | tệp.csv | ->
                             thêm nhiều từ: dòng "word (pos) /ipa/ - nghĩa", cột cách bằng tab, bảng Markdown (read in ra)
                             hoặc CSV (dấu {màu …: } của read được bỏ); từ đã có trong buổi thì bỏ qua (in tên, ▲ nếu nghĩa
                             khác); dòng sai cột thì không ghi gì
      node tools/content.mjs vocab 2026-10-02-part-6-cau-noi .tmp/tu-vung.txt
  audio <session-id> [--giong us,uk,au,ca] [--sapi] [--dry-run] [--overwrite]
                             GỌI MẠNG, chỉ khi người học yêu cầu hoặc đồng ý: tải bản ghi phát âm người thật (Wiktionary,
                             Wikimedia Commons; chỉ PD, CC0, CC BY, CC BY-SA) cho từ chưa có âm thanh vào tai-lieu/tu-vung/,
                             ghi công vào tai-lieu/tu-vung/_nguon.json và "audio", "audioCredit"; tối đa 10 yêu cầu/phút;
                             --giong: giọng cần (mặc định cả 4: Mỹ, Anh, Úc, Canada); --sapi: giọng Windows cho giọng còn
                             trống; --dry-run: chỉ tìm, không tải, không ghi; giá trị đã có chỉ bị thay khi có --overwrite
      node tools/content.mjs audio 2026-10-02-part-6-cau-noi --giong us,uk --dry-run
  image <session-id> --auto | --xem | --list [--word X] | --pick <từ>=<File:…> [--overwrite]
                             GỌI MẠNG, chỉ khi người học yêu cầu hoặc đồng ý; chỉ cho từ cụ thể. Khái niệm của từ tìm trên
                             Wikidata theo từ VÀ nghĩa tiếng Việt (crane "cần cẩu" ≠ "con sếu"); ảnh đại diện của khái niệm lên
                             đầu; ảnh không phù hợp bị loại. --auto: tự chọn khi chắc chắn, từ khác để người chọn; --xem: tải ảnh
                             ứng viên vào .tmp/xem-anh/ và ghép bảng ảnh đánh số để xem; --list: in ứng viên (không tải gì);
                             --pick: tải ảnh thu nhỏ 330 px (< 80 KB, chỉ JPEG/PNG, đã xoá EXIF/GPS/XMP) vào
                             tai-lieu/tu-vung/img/, ghi công, đặt "image", "imageCredit"; không bao giờ dùng Unsplash
      node tools/content.mjs image 2026-10-02-part-6-cau-noi --auto
      node tools/content.mjs image 2026-10-02-part-6-cau-noi --xem --word warehouse
      node tools/content.mjs image 2026-10-02-part-6-cau-noi --list --word warehouse
      node tools/content.mjs image 2026-10-02-part-6-cau-noi --pick "warehouse=File:Warehouse interior.jpg"
  validate [--examples]      kiểm tra schema và quy tắc (--examples: kiểm tra content/examples/)
      node tools/content.mjs validate
  build                      kiểm tra rồi ghi data/content.js (npm run check = build + test: khi sửa mã)
      node tools/content.mjs build
  list                       liệt kê buổi học (ngày đã sửa ghi "(ngày …)")
      node tools/content.mjs list
  ipa <session-id> [--giong us|uk] [--dry-run] [--overwrite] [--strict]
                             GỌI MẠNG (Wiktionary), chỉ khi người học yêu cầu hoặc đồng ý: điền phiên âm IPA cho từ còn thiếu
                             theo quy ước kiểu Oxford Learner's (có trọng âm; theo loại từ: record danh từ /ˈrekərd/, động từ
                             /rɪˈkɔːrd/; cụm từ ghép từng từ), giọng còn lại vào "ipa2"; ghi "ipaSource", "ipa2Source":
                             "wiktionary"; không bao giờ thay phiên âm của tài liệu. Kiểm chéo offline với lõi từ điển
                             (CMUdict giọng Mỹ, Britfone giọng Anh) và in bảng từng từ: ✔ đã kiểm chéo · ▲ lệch trọng âm (hoặc
                             lý do khác) · • một nguồn; chỗ cần xem lại → "flags" kèm lý do; --strict: chỉ ghi bản đã kiểm chéo;
                             --overwrite: chỉ thay phiên âm đã tự lấy trước đó
      node tools/content.mjs ipa 2026-10-02-part-6-cau-noi --dry-run
  dict <session-id> [--online] [--dry-run] [--overwrite] [--word X]
                             điền khối "dict" cho từ chưa có: nghĩa tiếng Anh theo từ loại, dạng biến đổi (số nhiều bất quy
                             tắc), họ từ, đồng nghĩa, trái nghĩa, ví dụ, mức CEFR và hạng tần suất, mỗi mục có "source"; mặc
                             định chỉ tra lõi offline data/tu-dien-loi.js (dựng: node tools/dict-build.mjs), không gọi mạng;
                             --online: GỌI MẠNG (Wiktionary, vi.wiktionary, Datamuse), chỉ khi người học yêu cầu hoặc đồng ý,
                             thêm nghĩa tiếng Việt và collocation có điểm (bộ đệm .tmp/dict-cache.json, 180 ngày); không bao
                             giờ đụng "meaning", "example", "collocations", "family" của giáo viên; từ có "pos" rõ thì chỉ giữ
                             nghĩa đúng từ loại đó (không có nghĩa nào đúng thì giữ tất cả kèm cờ); từ có nhiều từ loại mà
                             chưa có "pos" → "flags"; --word: một từ; --overwrite: tra lại từ đã có "dict"
      node tools/content.mjs dict 2026-10-02-part-6-cau-noi
      node tools/content.mjs dict 2026-10-02-part-6-cau-noi --online --word record
  spell <session-id> [--examples] [--json]
                             kiểm tra chính tả từ vựng (và câu ví dụ) bằng bộ kiểm tra của Windows, offline; in ▲ kèm gợi ý
                             (lỗi đánh máy, lỗi OCR như "Despire"); lệnh vocab tự kiểm tra từ vừa thêm
      node tools/content.mjs spell 2026-10-02-part-6-cau-noi
${DICTATION_HELP}
${MOCK_HELP}
  exam-pack [--session <id>] [--out <tệp.zip>]
                             gói một buổi đề thi thử (session.json, lesson.md, tệp nghe, ảnh, đề in PDF mà bài đang dùng)
                             thành một zip để chép sang máy khác. Mặc định: buổi 2026-12-12-de-thi-ets-2026,
                             tệp .tmp/goi-de-<id>.zip. Nhập trên máy cài: mở Nhịp bằng biểu tượng → Đề & sách →
                             Thêm → Nhập gói .zip. Trong ứng dụng: ⋯ trên thẻ đề → Xuất gói
      node tools/content.mjs exam-pack --out "E:/ocar/tai-lieu/goi-de-ets-2026.zip"
  setup-ai [--apply] [--json] cài máy chủ MCP nhip cho Claude Desktop, Codex trên máy (gộp vào tệp cấu hình của chúng,
                             giữ mục khác, sao lưu tệp cũ); không --apply thì chỉ xem; SỬA TỆP NGOÀI DỰ ÁN: hỏi người học
      node tools/content.mjs setup-ai
  clean                      xoá .tmp/ ở gốc dự án (tệp tạm của agent); chạy trước khi báo xong; từ chối khi buổi học
                             còn trỏ audio, image, resources vào .tmp/
      node tools/content.mjs clean
  hook                       cho hook PostToolUse của Claude Code (đọc JSON từ stdin)
      echo '{"tool_input":{"file_path":"content/sessions/x/session.json"}}' | node tools/content.mjs hook`;

async function cmdExamPack(a) {
  const id = String(a.session || '2026-12-12-de-thi-ets-2026');
  if (!isSessionId(id)) { console.error(red(`Mã buổi "${id}" không hợp lệ.`)); return 1; }
  const sessionDir = path.join(ROOT, 'content', 'sessions', id);
  const mediaDir = path.join(ROOT, 'tai-lieu', id);
  if (!fs.existsSync(path.join(sessionDir, 'session.json'))) { console.error(red(`Không có buổi ${id}.`)); return 1; }
  const out = path.resolve(String(a.out || path.join(ROOT, '.tmp', `goi-de-${id}.zip`)));
  const { packExam } = await import('./lib/exam-pack.mjs');
  try {
    const r = await packExam({
      sessionDir, mediaDir, out,
      onFile: (i, n, name) => { if (i === n || i % 100 === 0) console.log(dim(`${i}/${n} ${name}`)); },
    });
    const mb = (r.bytes / 1048576).toFixed(1);
    console.log(`${green('✔')} Gói đề ${r.title} · ${r.exercises} bài · ${r.questions} câu · ${r.files} tệp · ${mb} MB`);
    console.log(r.out);
    if (r.skipped.length) console.log(dim(`Không mang theo tệp tham khảo mà đề không dùng: ${r.skipped.join(', ')}`));
    console.log('Nhập trên máy cài: mở Nhịp bằng biểu tượng Nhịp TOEIC → Đề & sách → Thêm → Nhập gói .zip');
    return 0;
  } catch (e) {
    console.error(red(e.message || String(e)));
    return 1;
  }
}

const a = args(process.argv.slice(2));
const cmd = a._[0];
let code = 0;
switch (cmd) {
  case 'validate': code = cmdValidate(a); break;
  case 'build': code = cmdBuild(); break;
  case 'new': code = cmdNew(a); break;
  case 'vocab': code = cmdVocab(a); break;
  case 'list': code = cmdList(); break;
  case 'status': code = cmdStatus(a); break;
  case 'read': code = cmdRead(a); break;
  case 'attach': code = cmdAttach(a); break;
  case 'convert': code = cmdConvert(a); break;
  case 'render': code = cmdRender(a); break;
  case 'verify': code = cmdVerify(a); break;
  case 'answers': code = cmdAnswers(a); break;
  case 'explain': code = cmdExplain(a); break;
  case 'audio': code = await cmdAudio(a); break;
  case 'image': code = await cmdImage(a); break;
  case 'clean': code = cmdClean(); break;
  case 'setup-ai': code = cmdSetupAi(a); break;
  case 'ipa': code = await cmdIpa(a); break;
  case 'spell': code = cmdSpell(a); break;
  case 'dictation': code = await cmdDictation(a); break;
  // mock có cờ nhận nhiều tệp (--audio a b c): tự đọc đối số thô thay cho `a`
  case 'mock': code = await cmdMock(process.argv.slice(3)); break;
  case 'exam-pack': code = await cmdExamPack(a); break;
  case 'dict': code = await cmdDict(a); break;
  case 'hook': code = cmdHook(); break;
  case 'help': case '--help': case '-h': case undefined: console.log(HELP); break;
  default: console.error(red(`Không có lệnh "${cmd}".`)); console.log(HELP); code = 1;
}
// exitCode thay vì process.exit(): để stdout qua pipe (macOS) được ghi hết trước khi thoát
process.exitCode = code;
