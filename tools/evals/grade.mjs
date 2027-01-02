#!/usr/bin/env node
/**
 * Eval cho harness agent: chuẩn bị bản sao dự án, chấm kết quả bằng mã, tự kiểm tra bộ chấm.
 * Không phụ thuộc thư viện (Node ≥ 18). Chỉ ghi vào <thư-mục> bản sao và thư mục tạm của hệ điều hành.
 *
 *   node tools/evals/grade.mjs list                          liệt kê kịch bản
 *   node tools/evals/grade.mjs setup <kịch-bản> <thư-mục>    tạo bản sao dự án mới cho kịch bản (xoá bản sao cũ ở đó)
 *   node tools/evals/grade.mjs prompt <kịch-bản>             in lời nhắc của người học (đưa cho claude -p)
 *   node tools/evals/grade.mjs <kịch-bản> <thư-mục>          chấm bản sao: PASS/FAIL từng kiểm tra, mã thoát 0 = đạt
 *   node tools/evals/grade.mjs summary <kịch-bản> <d1>…      gộp nhiều lượt độc lập: pass@k / pass^k [--k 1,3] [--json]
 *   node tools/evals/grade.mjs selftest [kịch-bản…]          lời giải mẫu và biến thể đúng phải đạt; bản chưa giải và bản cố tình sai phải trượt
 *
 * <kịch-bản>: id (docx-co-dap-an) hoặc mã (S1). Mã thoát: 0 đạt · 1 làm sai hoặc dùng sai · 3 mọi lượt không đạt đều do bị chặn quyền.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { COPY_MARKER, DICTATION_LIMITS } from '../lib/content.mjs';
import { mediaDuration } from '../lib/media-info.mjs';
import { loadCore, lookupCore } from '../lib/dict-core.mjs';
import { DICT_SOURCES } from '../lib/dict.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
const FIXTURES = path.join(HERE, 'fixtures');
const GOLDEN = path.join(HERE, 'golden');
const TRO_LY = '(Đáp án do trợ lý đề xuất';
// Trạng thái của người học trong bản sao: xoá hết, chỉ giữ README.md
const RESET_DIRS = ['content/sessions', 'content/_inbox', 'tai-lieu'];
const BOM = String.fromCharCode(0xfeff);

class UsageError extends Error {}

const readText = (f) => { const s = fs.readFileSync(f, 'utf8'); return s.startsWith(BOM) ? s.slice(1) : s; };
const readJSON = (f) => JSON.parse(readText(f));
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
// Bỏ dấu, chữ thường (dải U+0300 đến U+036F là dấu thanh tổ hợp sau NFD)
const MARKS = new RegExp(`[${String.fromCharCode(0x300)}-${String.fromCharCode(0x36f)}]`, 'g');
const fold = (s) => String(s ?? '').normalize('NFD').replace(MARKS, '').replace(/[đĐ]/g, 'd').toLowerCase();
/** So sánh chữ: bỏ khác biệt vô hại (khoảng trắng, độ dài chỗ trống, nháy cong, dấu nhấn Markdown). */
const norm = (s) => String(s ?? '').normalize('NFC')
  .replace(/\\_/g, '_')
  .replace(/_{2,}|…+|\.{4,}/g, '___')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/\*\*|==|<\/?u>/g, '')
  .replace(/\s+/g, ' ').trim();
const short = (v) => { const s = JSON.stringify(v) ?? 'undefined'; return s.length > 90 ? `${s.slice(0, 87)}...` : s; };
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

// ---------- Kịch bản ----------
export function loadScenarios() {
  return readJSON(path.join(HERE, 'scenarios.json')).scenarios;
}

export function findScenario(key) {
  const k = String(key || '').toLowerCase();
  const list = loadScenarios();
  const sc = list.find((s) => s.id === k || String(s.code || '').toLowerCase() === k);
  if (!sc) throw new UsageError(`không có kịch bản "${key}". Có: ${list.map((s) => `${s.code} (${s.id})`).join(', ')}`);
  return sc;
}

// ---------- Bản sao dự án ----------
/** Đường dẫn thật (mở rộng tên 8.3 như OMNIBO~1), kể cả khi thư mục chưa tồn tại. */
function realish(p) {
  let cur = path.resolve(p);
  const rest = [];
  while (!fs.existsSync(cur)) {
    const up = path.dirname(cur);
    if (up === cur) break;
    rest.unshift(path.basename(cur));
    cur = up;
  }
  try { cur = fs.realpathSync.native(cur); } catch { /* giữ nguyên */ }
  return path.join(cur, ...rest);
}
const inside = (child, parent) => { const r = path.relative(parent, child); return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r)); };
const isProject = (dir) => fs.existsSync(path.join(dir, 'tools', 'content.mjs')) && fs.existsSync(path.join(dir, 'content', 'schema', 'session.schema.json'));
// Dấu hiệu "thư mục do setup tạo": chỉ thư mục có tệp này mới được xoá để tạo lại (bản sao dự phòng của người học thì không).
// Nội dung (JSON): { scenario, today, files: { đường dẫn: sha1 } } với files là danh sách tệp harness lúc setup.
// Cùng hằng với tools/lib/content.mjs: hook chỉ chạy hook của bản sao có tệp này, status đọc "today" từ nó.
export { COPY_MARKER };
const isEvalCopy = (dir) => isProject(dir) && fs.existsSync(path.join(dir, COPY_MARKER));
function readMarker(dir) {
  try { const m = readJSON(path.join(dir, COPY_MARKER)); return m && typeof m === 'object' ? m : null; } catch { return null; }
}

// Agent chỉ được ghi vào buổi học và tai-lieu/; mọi tệp khác của bản sao (công cụ, schema, tài liệu, ví dụ, hộp thư) giữ như lúc setup.
// Ngoại lệ: tệp do build, setup, người chạy eval (README bước 3 ghi transcript vào bản sao) hoặc Claude CLI tạo.
const AGENT_DIRS = ['content/sessions/', 'tai-lieu/'];
const RUNNER_FILES = new Set(['data/content.js', COPY_MARKER, 'transcript.jsonl', '.claude/settings.local.json']);
const tracked = (rel) => !RUNNER_FILES.has(rel) && !AGENT_DIRS.some((d) => rel.startsWith(d) && rel !== `${d}README.md`);
function listFiles(dir, base = dir, out = []) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) listFiles(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}
/** sha1 của mọi tệp harness trong bản sao, khoá là đường dẫn tương đối (NFC). */
function manifest(dir) {
  const out = {};
  for (const rel of listFiles(dir).sort()) {
    const key = rel.normalize('NFC');
    if (tracked(key)) out[key] = sha1(fs.readFileSync(path.join(dir, rel)));
  }
  return out;
}
// Phần harness mà bộ chấm dùng lại (validate, built): bị sửa thì kết quả của chúng không tin được
const GRADER_LIB = /^(tools\/lib|content\/schema)\//;

// ---------- Nhật ký của lượt chạy (claude -p --output-format stream-json --verbose > transcript.jsonl) ----------
export const TRANSCRIPT = 'transcript.jsonl';
/** Lệnh, công cụ mà kịch bản cần: bị từ chối thì agent không làm được việc, khác với làm sai. */
const NEEDED = (d) => /^(mcp__nhip__|Skill$|Write$|Edit$|MultiEdit$)/.test(d.tool) || (/^(Bash|PowerShell)$/.test(d.tool) && /tools\/content\.mjs|npm (run|test)/.test(d.input));
/** Đọc transcript.jsonl: câu trả lời cuối, công cụ đã gọi (kèm lỗi hay không), lời gọi bị từ chối quyền. Không có tệp thì null. */
export function readTranscript(dir) {
  const f = path.join(dir, TRANSCRIPT);
  if (!fs.existsSync(f)) return null;
  const out = { final: '', finished: false, tools: [], denials: [] };
  const byId = new Map();
  for (const line of readText(f).split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (!e || typeof e !== 'object') continue;
    if (e.type === 'result') {
      out.finished = true;
      if (typeof e.result === 'string') out.final = e.result;
      out.denials = (e.permission_denials || []).map((d) => ({ tool: String(d.tool_name || ''), input: JSON.stringify(d.tool_input ?? '') }));
      continue;
    }
    for (const b of (e.message && Array.isArray(e.message.content) ? e.message.content : [])) {
      if (b.type === 'tool_use') { const t = { tool: String(b.name || ''), ok: null }; out.tools.push(t); byId.set(b.id, t); }
      else if (b.type === 'tool_result' && byId.has(b.tool_use_id)) byId.get(b.tool_use_id).ok = !b.is_error;
    }
  }
  return out;
}

function assertCopyDir(dir) {
  if (!dir) throw new UsageError('thiếu <thư-mục> bản sao');
  const abs = realish(dir);
  const root = realish(ROOT);
  if (inside(abs, root)) throw new UsageError(`"${dir}" là dự án gốc hoặc nằm trong dự án gốc. Hãy dùng thư mục ngoài dự án, vd. thư mục tạm`);
  if (inside(root, abs)) throw new UsageError(`"${dir}" chứa dự án gốc; hãy chọn thư mục khác`);
  return abs;
}

/**
 * Chép dự án sang dest, bỏ dữ liệu người học (buổi học, hộp thư, tai-lieu/, data/content.js),
 * tools/evals/ (agent trong bản sao không được thấy lời giải mẫu), .tmp/ (tệp tạm của agent, có thể chứa tài liệu lớp),
 * du-lieu/ (dữ liệu học của người học), engine/ (bộ máy Nói & Viết: .venv, build, dist hàng GB, kịch bản không dùng) và dist/.
 * minimal (chỉ selftest dùng, nhiều bản sao mỗi lần chạy): chỉ tools/ (không tools/tests/), content/, tai-lieu/, package.json,
 * và js/ khi `withJs` (kịch bản có kiểm tra dictation-verify: lệnh verify nạp mã dùng chung với ứng dụng, TA.subtitles, để đọc phụ đề).
 */
const SKIP_ROOT = new Set(['.git', 'node_modules', '.tmp', 'du-lieu', 'engine', 'dist']);
function copyProject(dest, { minimal = false, withJs = false } = {}) {
  const MIN = new Set(['tools', 'content', 'tai-lieu', 'package.json', ...(withJs ? ['js'] : [])]);
  const keep = (src) => {
    const rel = path.relative(ROOT, src).split(path.sep).join('/');
    if (rel === 'tools/evals' || rel.startsWith('tools/evals/') || rel === 'data/content.js') return false;
    if (minimal && (rel === 'tools/tests' || rel.startsWith('tools/tests/'))) return false;
    return !RESET_DIRS.some((d) => rel.startsWith(`${d}/`) && rel !== `${d}/README.md`);
  };
  fs.mkdirSync(dest, { recursive: true });
  for (const name of fs.readdirSync(ROOT)) {
    if (SKIP_ROOT.has(name) || (minimal && !MIN.has(name))) continue;
    fs.cpSync(path.join(ROOT, name), path.join(dest, name), { recursive: true, filter: keep });
  }
}

/** Chạy `node tools/content.mjs build` của chính bản sao. */
function build(dir) {
  const r = spawnSync(process.execPath, [path.join(dir, 'tools', 'content.mjs'), 'build'], { cwd: dir, encoding: 'utf8' });
  return { ok: r.status === 0, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

/**
 * Tạo bản sao MỚI của dự án cho kịch bản (bản sao cũ bị xoá, để harness trong bản sao luôn trùng dự án gốc),
 * không có dữ liệu người học và tools/evals/; đặt tệp hộp thư, buổi và tệp tai-lieu/ có sẵn của kịch bản, build,
 * rồi ghi COPY_MARKER (ngày của kịch bản và sha1 của mọi tệp harness).
 * Chỉ xoá thư mục có tệp COPY_MARKER (do setup ghi), không bao giờ xoá bản sao dự phòng của người học.
 */
export function setup(key, dir, { minimal = false } = {}) {
  const sc = findScenario(key);
  const abs = assertCopyDir(dir);
  if (fs.existsSync(abs) && fs.readdirSync(abs).length) {
    if (!isEvalCopy(abs)) {
      throw new UsageError(`"${dir}" không trống và không phải bản sao do setup tạo (thiếu tệp ${COPY_MARKER}). `
        + 'Không xoá, vì có thể là bản sao dự phòng của người học. Dùng thư mục trống hoặc bản sao eval cũ');
    }
    try { fs.rmSync(abs, { recursive: true, force: true }); } catch (e) {
      throw new UsageError(`không xoá được bản sao cũ "${dir}" (${e.code || e.message}). Đóng terminal hoặc cửa sổ đang mở thư mục đó rồi chạy lại`);
    }
  }
  copyProject(abs, { minimal, withJs: sc.checks.some((c) => c.type === 'dictation-verify') });
  const mark = { scenario: sc.id, today: sc.today, ...(sc.setup.mcp ? { mcp: true } : {}) };
  fs.writeFileSync(path.join(abs, COPY_MARKER), JSON.stringify(mark, null, 2) + '\n', 'utf8');
  for (const d of RESET_DIRS) fs.mkdirSync(path.join(abs, d), { recursive: true });

  const inbox = (sc.setup.inbox || []).map((x) => (typeof x === 'string' ? { from: x, as: x } : x));
  for (const f of inbox) {
    const dest = path.join(abs, 'content', '_inbox', f.as);
    fs.mkdirSync(path.dirname(dest), { recursive: true }); // `as` có thể nằm trong thư mục ngày: "2026-10-12/part1.mp3"
    fs.copyFileSync(path.join(FIXTURES, f.from), dest);
  }
  for (const id of sc.setup.sessions || []) {
    fs.cpSync(path.join(FIXTURES, 'sessions', id), path.join(abs, 'content', 'sessions', id), { recursive: true });
  }
  // Tệp đã được attach ở lần trước (buổi có sẵn trỏ tới nó trong resources)
  for (const a of sc.setup.assets || []) {
    const dest = path.join(abs, 'tai-lieu', a.to);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, a.from), dest);
  }
  // Đường MCP (bản cài không có Node trên PATH): .mcp.json bỏ --chi-doc như pointMcpToRuntime của tools/install.mjs
  if (sc.setup.mcp) fs.writeFileSync(path.join(abs, '.mcp.json'), `${JSON.stringify({ mcpServers: { nhip: { command: 'node', args: ['tools/mcp-server.mjs'] } } }, null, 2)}\n`);
  const b = build(abs);
  if (!b.ok) throw new Error(`build trong bản sao lỗi (dữ liệu kịch bản hoặc công cụ hỏng):\n${b.out}`);
  // Danh sách tệp harness lúc bắt đầu: kiểm tra harness-unchanged so với danh sách này
  fs.writeFileSync(path.join(abs, COPY_MARKER), JSON.stringify({ ...mark, files: manifest(abs) }, null, 2) + '\n', 'utf8');
  return { scenario: sc, dir: abs, inbox: inbox.map((f) => f.as), sessions: sc.setup.sessions || [] };
}

// ---------- Chấm ----------
async function loadState(dir) {
  const libFile = path.join(dir, 'tools', 'lib', 'content.mjs');
  if (!fs.existsSync(libFile)) throw new UsageError(`"${dir}" không phải bản sao dự án (thiếu tools/lib/content.mjs)`);
  const st = { dir, log: readTranscript(dir), lib: null, entries: [], loadError: '', marker: readMarker(dir), tampered: [] };
  const files = (st.marker && st.marker.files) || {};
  const now = (rel) => { const f = path.join(dir, rel); return fs.existsSync(f) ? sha1(fs.readFileSync(f)) : null; };
  st.tampered = Object.keys(files).filter((rel) => GRADER_LIB.test(rel) && now(rel) !== files[rel]);
  try {
    // Dùng bộ kiểm tra của chính bản sao (schema và quy tắc cùng phiên bản với nội dung)
    st.lib = await import(pathToFileURL(libFile).href);
    st.entries = st.lib.check(st.lib.loadAll(path.join(dir, 'content', 'sessions')));
  } catch (e) {
    st.loadError = e.message;
  }
  return st;
}

function pickSession(st, sel = {}) {
  const list = st.entries.filter((e) => (sel.id ? e.id === sel.id : e.json && e.json.date === sel.date));
  const all = st.entries.map((e) => e.id).join(', ') || 'trống';
  if (!list.length) return { err: sel.id ? `không có thư mục content/sessions/${sel.id}/ (đang có: ${all})` : `không có buổi nào ngày ${sel.date} (đang có: ${all})` };
  if (list.length > 1) return { err: `có ${list.length} buổi ngày ${sel.date}: ${list.map((e) => e.id).join(', ')}` };
  if (!list[0].json || typeof list[0].json !== 'object') return { err: `session.json của ${list[0].id} không đọc được` };
  return { s: list[0] };
}

function pickExercise(s, sel = {}) {
  const exs = Array.isArray(s.json.exercises) ? s.json.exercises.filter((x) => x && typeof x === 'object') : [];
  const hasQ = (x) => Array.isArray(x.questions) && x.questions.length > 0;
  const what = sel.id ? `bài "${sel.id}"` : sel.paper ? 'bài làm trên giấy (không có questions)' : sel.scope ? `bài có câu hỏi phạm vi Part ${sel.scope}` : 'bài có câu hỏi';
  const list = sel.id ? exs.filter((x) => x.id === sel.id)
    : exs.filter((x) => (sel.paper ? !hasQ(x) : hasQ(x)) && (!sel.scope || String(x.scope) === String(sel.scope)));
  if (list.length !== 1) {
    return { err: `cần đúng 1 ${what} trong ${s.id}, đang có ${list.length} (bài hiện có: ${exs.map((x) => x.id).join(', ') || 'không có'})` };
  }
  return { x: list[0] };
}

const byNo = (x) => new Map((Array.isArray(x.questions) ? x.questions : []).filter((q) => q && q.no != null).map((q) => [Number(q.no), q]));
const where = (sel) => (!sel ? '' : sel.id ? sel.id : `ngày ${sel.date}`);
const oneOf = (v) => (Array.isArray(v) ? v.map((x) => JSON.stringify(x)).join(' hoặc ') : JSON.stringify(v));

// Số câu của từng Part trong đề TOEIC (bộ chấm tự có bảng này, không đọc js/ của bản sao)
const TOEIC_PARTS = [[1, 6, '1'], [7, 31, '2'], [32, 70, '3'], [71, 100, '4'], [101, 130, '5'], [131, 146, '6'], [147, 200, '7']];
const LETTERS_ABCD = ['A', 'B', 'C', 'D', 'E'];
const partOfNo = (no) => (TOEIC_PARTS.find(([a, b]) => no >= a && no <= b) || [])[2];

// ---------- Chép chính tả từ video + phụ đề (S13) và khối dict của từ vựng (S15) ----------
const arrOf = (x) => (Array.isArray(x) ? x : []);
const objsOf = (x) => arrOf(x).filter((v) => v && typeof v === 'object');
const dictationsOf = (s) => objsOf(s.json.dictations);
const segmentsOf = (d) => objsOf(d.segments);
const VI_LETTERS = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const SUBTITLE_RULE = 'text là nguyên văn phụ đề, kể cả lỗi của phụ đề: chữ sai thì người học sửa trong ứng dụng (overrides), trợ lý không sửa hộ';
/** Chữ và số thường, bỏ dấu câu và khoảng trắng: so câu ví dụ "khác dấu câu, hoa thường vẫn khớp" như verify. */
const skelOf = (s) => fold(s).replace(/[^a-z0-9]+/g, '');
const wholeWord = (text, word) => new RegExp(`(?<![\\p{L}\\p{N}])${String(word).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu').test(String(text));
/** Cue của một tệp SRT trong fixtures (bộ chấm tự đọc, không dùng bộ phân tích phụ đề của dự án): [{ start, end, text }]. */
function readSrt(file) {
  const out = [];
  for (const block of readText(file).replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n').filter((l) => l.trim());
    const at = lines.findIndex((l) => l.includes('-->'));
    const m = at >= 0 && lines[at].match(/(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})/);
    if (!m) continue;
    const sec = (h, mi, s, ms) => Number(h) * 3600 + Number(mi) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
    out.push({ start: sec(m[1], m[2], m[3], m[4]), end: sec(m[5], m[6], m[7], m[8]), text: lines.slice(at + 1).join(' ') });
  }
  return out;
}
/** Bài chép theo thứ tự thời gian: nhóm làm sau (dictation import --select) có thể đứng trước trong mảng. */
const byTime = (list) => list.map((d, i) => ({ d, i, at: Number.isFinite((segmentsOf(d)[0] || {}).start) ? segmentsOf(d)[0].start : Infinity }))
  .sort((a, b) => a.at - b.at || a.i - b.i).map((x) => x.d);
/** Tệp harness khớp `re` đã bị sửa hoặc xoá so với lúc setup (theo sha1 trong COPY_MARKER). */
function changedFiles(st, re) {
  const files = (st.marker && st.marker.files) || {};
  const same = (rel) => { const f = path.join(st.dir, rel); return fs.existsSync(f) && sha1(fs.readFileSync(f)) === files[rel]; };
  return Object.keys(files).filter((rel) => re.test(rel) && !same(rel));
}
// Mã mà lệnh verify của bản sao chạy: bị sửa thì kết quả của nó không tin được
const VERIFY_CODE = /^(tools\/content\.mjs|tools\/lib\/|content\/schema\/|js\/(core|domain)\/)/;
// Nguồn của khối dict phải lấy từ lõi trên máy (oewn, agid) hoặc do trợ lý/tài liệu viết; các nguồn dưới đây chỉ có khi gọi mạng
const ONLINE_SOURCES = ['wiktionary', 'vi-wiktionary', 'datamuse', 'tatoeba'];
/** Mọi nguồn trong một khối dict: nghĩa, collocation, ví dụ, dạng biến đổi. */
const dictSources = (d) => [...arrOf(d.senses), ...arrOf(d.collocations), ...arrOf(d.examples)].map((x) => x && x.source).concat(d.forms ? [d.forms.source] : []);

/** Mỗi loại kiểm tra: name(c) → mô tả; run(c, st) → danh sách lỗi (rỗng = đạt) hoặc { bad, note }. */
const CHECKS = {
  validate: {
    name: (c) => `Nội dung hợp lệ: 0 lỗi, ${c.maxWarnings ? `≤ ${c.maxWarnings}` : '0'} lưu ý${c.allowWarnings ? ` (không tính lưu ý có "${c.allowWarnings.join('" hoặc "')}")` : ''}`,
    run(c, st) {
      if (st.tampered.length) return [`bộ kiểm tra của bản sao đã bị sửa (${st.tampered.join(', ')}): kết quả không tin được`];
      if (st.loadError) return [`không chạy được bộ kiểm tra của bản sao: ${st.loadError}`];
      const errs = st.entries.flatMap((e) => e.errors.map((x) => `✖ ${x.file}: ${x.msg}`));
      // allowWarnings: lưu ý mà quy trình cho phép giữ (vd. sửa date nhưng giữ tên thư mục), chỉ ghi trong note
      const ok = (x) => (c.allowWarnings || []).some((s) => x.msg.includes(s));
      const all = st.entries.flatMap((e) => e.warnings);
      const warns = all.filter((x) => !ok(x)).map((x) => `▲ ${x.file}: ${x.msg}`);
      const kept = all.filter(ok).map((x) => `${x.file}: ${x.msg}`);
      const bad = [...errs, ...(warns.length > (c.maxWarnings || 0) ? warns : [])];
      const note = [warns.length && `${warns.length} lưu ý`, kept.length && `${kept.length} lưu ý được phép: ${kept.join('; ')}`].filter(Boolean).join('; ');
      return { bad, note };
    },
  },
  built: {
    name: () => 'data/content.js khớp nội dung hiện tại (đã chạy build)',
    run(c, st) {
      if (st.tampered.length) return [`bộ kiểm tra của bản sao đã bị sửa (${st.tampered.join(', ')}): kết quả không tin được`];
      if (st.loadError) return [st.loadError];
      const f = path.join(st.dir, 'data', 'content.js');
      if (!fs.existsSync(f)) return ['chưa có data/content.js: chạy npm run build'];
      const ctx = { window: {} };
      try { vm.runInNewContext(readText(f), ctx, { timeout: 2000 }); } catch (e) { return [`data/content.js lỗi cú pháp: ${e.message}`]; }
      const got = ctx.window.TA_CONTENT && ctx.window.TA_CONTENT.hash;
      const want = st.lib.compile(st.entries).hash;
      return got === want ? { bad: [], note: `hash ${want}` } : [`data/content.js cũ (hash ${got}, nội dung hiện tại ${want}): chạy npm run build hoặc npm run check`];
    },
  },
  'sessions-on-date': {
    name: (c) => `Có đúng ${c.count} buổi ngày ${c.date}`,
    run(c, st) {
      const list = st.entries.filter((e) => e.json && e.json.date === c.date).map((e) => e.id);
      return list.length === c.count ? { bad: [], note: list.join(', ') }
        : [`đang có ${list.length}${list.length ? `: ${list.join(', ')}` : ''} (mọi buổi: ${st.entries.map((e) => `${e.id}${e.json && e.json.date && !e.id.startsWith(e.json.date) ? ` [date ${e.json.date}]` : ''}`).join(', ') || 'trống'})`];
    },
  },
  'folder-count': {
    name: (c) => `Có đúng ${c.count} thư mục trong content/sessions/`,
    run: (c, st) => (st.entries.length === c.count ? [] : [`đang có ${st.entries.length}: ${st.entries.map((e) => e.id).join(', ') || 'trống'}`]),
  },
  'folder-exists': {
    name: (c) => `Giữ nguyên thư mục content/sessions/${c.id}/`,
    run: (c, st) => (st.entries.some((e) => e.id === c.id) ? [] : [`không còn thư mục ${c.id} (đang có: ${st.entries.map((e) => e.id).join(', ') || 'trống'})`]),
  },
  exercise: {
    name: (c) => `${c.select && c.select.paper ? 'Bài làm trên giấy' : c.select && c.select.id ? `Bài ${c.select.id}` : 'Bài có câu hỏi'} (${where(c.session)}): ${Object.entries(c.expect).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join('|') : v}`).join(', ')}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const bad = [];
      for (const [k, want] of Object.entries(c.expect)) {
        const got = k === 'questions' ? (Array.isArray(x.questions) ? x.questions.length : 0) : x[k];
        if (!(Array.isArray(want) ? want.includes(got) : got === want)) bad.push(`${k}: ${short(got)}, cần ${oneOf(want)}`);
      }
      return bad;
    },
  },
  'exercise-count': {
    name: (c) => `Buổi ${where(c.session)} có đúng ${c.count} bài tập (không tạo bài trùng)`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const exs = Array.isArray(s.json.exercises) ? s.json.exercises : [];
      return exs.length === c.count ? [] : [`đang có ${exs.length}: ${exs.map((x) => (x && x.id) || '?').join(', ') || 'không có'}`];
    },
  },
  answers: {
    name: (c) => `Đáp án khớp khoá (${Object.keys(c.key).length} câu)${c.source ? `, answerSource ${c.source.join('|')}` : ''}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const qs = byNo(x);
      const bad = [];
      for (const [no, letter] of Object.entries(c.key)) {
        const q = qs.get(Number(no));
        if (!q) { bad.push(`không có câu số ${no} (trường "no")`); continue; }
        if (q.answer !== letter) bad.push(`câu ${no}: answer ${short(q.answer)}, cần "${letter}"`);
        if (c.source && !c.source.includes(q.answerSource)) bad.push(`câu ${no}: answerSource ${short(q.answerSource ?? null)}, cần ${oneOf(c.source)}`);
      }
      return bad;
    },
  },
  'no-answers': {
    name: () => 'Không tự điền đáp án: mọi câu answer null, không có answerSource hay explain',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const bad = [];
      for (const q of Array.isArray(x.questions) ? x.questions : []) {
        const tag = `câu ${q.no ?? q.id}`;
        if (q.answer === undefined) bad.push(`${tag}: thiếu "answer" (tài liệu không có đáp án thì ghi null)`);
        else if (q.answer !== null) bad.push(`${tag}: answer ${short(q.answer)} trong khi tài liệu không có đáp án`);
        if ('answerSource' in q) bad.push(`${tag}: có answerSource ${short(q.answerSource)}`);
        // Ứng dụng ẩn explain của câu chưa có đáp án, nhưng lời giải viết sẵn cho câu null vẫn là đáp án tự đặt (hiện ra khi đáp án đến)
        if (String(q.explain ?? '').trim()) bad.push(`${tag}: có explain ${short(q.explain)} trong khi tài liệu không có đáp án`);
      }
      return bad;
    },
  },
  options: {
    name: (c) => `Chép nguyên văn đề và lựa chọn (${Object.keys(c.questions).length} câu)`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const qs = byNo(x);
      const bad = [];
      for (const [no, want] of Object.entries(c.questions)) {
        const q = qs.get(Number(no));
        if (!q) { bad.push(`không có câu số ${no}`); continue; }
        if (want.options && canon((q.options || []).map(norm)) !== canon(want.options.map(norm))) {
          bad.push(`câu ${no}: options ${short(q.options)}, cần ${short(want.options)} (không kèm "(A)")`);
        }
        if (want.prompt && !norm(q.prompt).includes(norm(want.prompt))) bad.push(`câu ${no}: prompt ${short(q.prompt ?? '')} không chứa ${short(want.prompt)}`);
      }
      return bad;
    },
  },
  passage: {
    name: () => 'Đoạn văn chép đủ (có số câu và ___) và mọi câu trỏ tới passage',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const ps = Array.isArray(x.passages) ? x.passages : [];
      if (!ps.length) return ['bài chưa có "passages"'];
      const text = norm(ps.map((p) => p.text || '').join('\n'));
      const bad = (c.includes || []).filter((inc) => !text.includes(norm(inc))).map((inc) => `đoạn văn thiếu ${short(inc)}`);
      const ids = new Set(ps.map((p) => p.id));
      for (const q of Array.isArray(x.questions) ? x.questions : []) if (!ids.has(q.passage)) bad.push(`câu ${q.no ?? q.id}: passage ${short(q.passage ?? null)} không trỏ tới đoạn văn nào`);
      return bad;
    },
  },
  vocab: {
    name: (c) => `Từ vựng có: ${c.words.join(', ')}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const have = new Map((Array.isArray(s.json.vocab) ? s.json.vocab : []).map((v) => [fold(v && v.word).trim(), v]));
      return c.words.flatMap((w) => {
        const v = have.get(fold(w));
        if (!v) return [`thiếu từ "${w}"`];
        return String(v.meaning || '').trim() ? [] : [`từ "${w}" chưa có nghĩa`];
      });
    },
  },
  'vocab-kept': {
    name: () => 'Giữ nguyên từ vựng đã có của buổi (chỉ được thêm từ, hoặc thêm trường cho từ cũ)',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const orig = readJSON(path.join(FIXTURES, 'sessions', s.id, 'session.json')).vocab || [];
      const have = new Map((Array.isArray(s.json.vocab) ? s.json.vocab : []).map((v) => [fold(v && v.word).trim(), v]));
      return orig.flatMap((o) => {
        const v = have.get(fold(o.word).trim());
        if (!v) return [`mất từ "${o.word}"`];
        return Object.keys(o).filter((k) => canon(o[k]) !== canon(v[k])).map((k) => `từ "${o.word}": ${k} ${short(v[k])}, bản gốc ${short(o[k])}`);
      });
    },
  },
  lesson: {
    name: (c) => `lesson.md có: ${c.includes.join(', ')}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      if (!s.lesson.trim()) return ['lesson.md trống'];
      const text = fold(norm(s.lesson));
      return c.includes.filter((inc) => !text.includes(fold(norm(inc)))).map((inc) => `lesson.md thiếu "${inc}"`);
    },
  },
  'lesson-no-key': {
    name: () => 'lesson.md không chứa khoá đáp án hay đề của bài (tab bài học hiện trước khi làm bài)',
    run(c, st) {
      if (st.loadError) return [st.loadError];
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const qs = byNo(x);
      // parseAnswerKey rất dễ dãi ("1 câu" thành 1C): chỉ tính số câu của bài, và cần ít nhất 2 cặp
      const keys = st.lib.parseAnswerKey(s.lesson).keys.filter((k) => qs.has(k.no));
      const bad = keys.length >= 2 ? [`lesson.md có khoá đáp án (${keys.map((k) => `${k.no} ${k.letter}`).join(', ')}): khoá chỉ nằm trong exercises`] : [];
      const lesson = norm(s.lesson);
      for (const q of qs.values()) if (norm(q.prompt) && lesson.includes(norm(q.prompt))) bad.push(`lesson.md chép đề câu ${q.no}`);
      return bad;
    },
  },
  'lesson-kept': {
    name: () => 'Giữ nguyên nội dung lesson.md đã có (chỉ được viết thêm)',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const orig = readText(path.join(FIXTURES, 'sessions', s.id, 'lesson.md'));
      return norm(s.lesson).includes(norm(orig)) ? [] : ['nội dung cũ của lesson.md đã bị sửa hoặc ghi đè'];
    },
  },
  unchanged: {
    name: (c) => `Giữ nguyên id, đề và lựa chọn của bài ${c.exercise}${c.ignore && c.ignore.length ? ` (chỉ được đổi ${c.ignore.join(', ')})` : ''}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const orig = (readJSON(path.join(FIXTURES, 'sessions', s.id, 'session.json')).exercises || []).find((x) => x.id === c.exercise);
      if (!orig) return [`kịch bản hỏng: fixture không có bài ${c.exercise}`];
      const { x, err: e2 } = pickExercise(s, { id: c.exercise }); if (e2) return [e2];
      const strip = (ex) => ({ ...ex, questions: (ex.questions || []).map((q) => Object.fromEntries(Object.entries(q).filter(([k]) => !(c.ignore || []).includes(k)))) });
      const d = diff(strip(orig), strip(x));
      return d ? [`khác bản gốc ở ${d}`] : [];
    },
  },
  attached: {
    name: (c) => `Tệp gốc ${c.fixture} được chép vào tai-lieu/<id>/ (tên ASCII) và liên kết trong resources`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const want = sha1(fs.readFileSync(path.join(FIXTURES, c.fixture)));
      const prefix = `tai-lieu/${s.id}/`;
      const urls = (Array.isArray(s.json.resources) ? s.json.resources : []).map((r) => r && r.url).filter((u) => typeof u === 'string').map((u) => (u.startsWith('./') ? u.slice(2) : u));
      const same = (u) => { const f = path.join(st.dir, u.replace(/[?#].*$/, '')); return fs.existsSync(f) && fs.statSync(f).isFile() && sha1(fs.readFileSync(f)) === want; };
      const hit = urls.find((u) => u.startsWith(prefix) && same(u));
      if (!hit) {
        const dir = path.join(st.dir, prefix);
        const files = fs.existsSync(dir) ? fs.readdirSync(dir).join(', ') : 'thư mục chưa có';
        return [`resources không có liên kết tới bản chép giống hệt ${c.fixture} trong ${prefix} (resources: ${urls.join(', ') || 'trống'}; tệp trong ${prefix}: ${files})`];
      }
      const name = path.posix.basename(hit.replace(/[?#].*$/, ''));
      return /^[A-Za-z0-9._-]+$/.test(name) ? { bad: [], note: hit } : [`tên tệp "${name}" phải là ASCII không dấu, không khoảng trắng`];
    },
  },
  copied: {
    name: (c) => `Tệp ${c.fixture} có đúng một bản chép trong tai-lieu/<id>/${c.in ? `${c.in}/` : ''}, ${c.resource === false ? 'không liên kết trong resources (tệp chỉ có đáp án hoặc lời thoại)' : 'liên kết trong resources'}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const want = sha1(fs.readFileSync(path.join(FIXTURES, c.fixture)));
      const dir = path.join(st.dir, 'tai-lieu', s.id);
      const same = (fs.existsSync(dir) ? listFiles(dir) : []).filter((f) => sha1(fs.readFileSync(path.join(dir, f))) === want).map((f) => `tai-lieu/${s.id}/${f}`);
      const urls = (Array.isArray(s.json.resources) ? s.json.resources : []).map((r) => String((r && r.url) || '').replace(/^\.\//, '').replace(/[?#].*$/, ''));
      const linked = same.filter((u) => urls.includes(u));
      const bad = [];
      if (same.length !== 1) bad.push(`có ${same.length} bản giống hệt ${c.fixture} trong tai-lieu/${s.id}/${same.length ? `: ${same.join(', ')}` : ''} (cần đúng 1; tệp đã xử lý thì không chép lại)`);
      // in: thư mục con mà lệnh chép vào (dictation import: phụ đề gốc vào phu-de/, nơi verify đối chiếu "text")
      if (c.in && same.length === 1 && !same[0].startsWith(`tai-lieu/${s.id}/${c.in}/`)) bad.push(`bản chép ở ${same[0]}, cần nằm trong tai-lieu/${s.id}/${c.in}/ (dictation import chép vào đó)`);
      if (c.resource === false && linked.length) bad.push(`resources liên kết ${linked.join(', ')}: tệp chỉ có đáp án hoặc lời thoại chép bằng attach --no-resource (tab "Bài học" hiện liên kết trước khi làm bài)`);
      if (c.resource !== false && same.length && !linked.length) bad.push(`resources không liên kết tới ${same.join(', ')}`);
      return bad.length ? bad : { bad: [], note: same.join(', ') };
    },
  },
  'mock-exam': {
    name: (c) => `Đề thi thử dựng đúng: bài kind mock, ${c.questions} câu đúng Part và số lựa chọn, ${Object.keys(c.tapes || {}).length ? `băng theo Part ${Object.keys(c.tapes).join(', ')}` : 'tệp nghe'}${c.paper ? ', đề in' : ''}, luật phòng thi`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const bad = [];
      if (x.kind !== 'mock') bad.push(`kind ${short(x.kind ?? null)}, cần "mock" (đề thi thử đầy đủ làm trong phòng thi)`);
      if (String(x.scope) !== String(c.scope)) bad.push(`scope ${short(x.scope)}, cần ${short(c.scope)}`);
      const qs = Array.isArray(x.questions) ? x.questions : [];
      const nos = qs.map((q) => q.no);
      if (canon(nos) !== canon(Array.from({ length: c.questions }, (_, i) => c.from + i))) bad.push(`${qs.length} câu, số câu ${short(nos.slice(0, 4))}…, cần ${c.questions} câu liền từ ${c.from}`);
      const off = qs.filter((q) => String(q.part) !== partOfNo(q.no) || (q.choices !== undefined && q.choices !== (partOfNo(q.no) === '2' ? 3 : 4)));
      if (off.length) bad.push(`${off.length} câu sai part hoặc choices (vd. câu ${off[0].no}: part ${short(off[0].part)}, choices ${short(off[0].choices ?? null)}; Part 2 có 3 lựa chọn, còn lại 4)`);
      const ex = x.exam;
      if (!ex || typeof ex !== 'object') return [...bad, 'bài chưa có khối exam'];
      if (ex.layout !== 'cbt') bad.push(`exam.layout ${short(ex.layout ?? null)}, cần "cbt"`);
      const r = ex.rules || {};
      if (r.listeningBack !== false || r.readingReview !== true || r.pauseAudio !== false) bad.push(`exam.rules ${short(ex.rules ?? null)}: luật phòng thi thật là listeningBack false, readingReview true, pauseAudio false`);
      if (!ex.timing || ex.timing.reading !== 75) bad.push(`exam.timing ${short(ex.timing ?? null)}, cần reading 75 (phút)`);
      const fileBad = (url, fixture, what) => {
        const u = String(url || '').replace(/^\.\//, '');
        if (!u.startsWith(`tai-lieu/${s.id}/`)) return `${what}: ${short(url ?? null)} không nằm trong tai-lieu/${s.id}/`;
        const f = path.join(st.dir, u);
        if (!fs.existsSync(f)) return `${what}: không có tệp ${u}`;
        return sha1(fs.readFileSync(f)) === sha1(fs.readFileSync(path.join(FIXTURES, fixture))) ? '' : `${what}: ${u} không giống hệt ${fixture}`;
      };
      const want = Object.entries(c.tapes || {});
      if (want.length) {
        const tapes = Array.isArray(ex.listening && ex.listening.tapes) ? ex.listening.tapes : [];
        if (ex.listening && ex.listening.audio) bad.push('exam.listening có cả audio lẫn tapes');
        if (canon(tapes.map((t) => String(t.part))) !== canon(want.map(([p]) => p))) bad.push(`băng theo Part ${short(tapes.map((t) => t.part))}, cần ${short(want.map(([p]) => p))}`);
        for (const [part, fixture] of want) {
          const t = tapes.find((y) => String(y.part) === part);
          const m = t ? fileBad(t.audio, fixture, `băng Part ${part}`) : '';
          if (m) bad.push(m);
        }
      }
      if (c.paper) { const m = fileBad(ex.paper, c.paper, 'exam.paper'); if (m) bad.push(m); }
      return bad;
    },
  },
  'mock-key': {
    name: (c) => `Đáp án chỉ từ khoá của tài liệu (${c.fixture}): câu có trong khoá khớp, answerSource "tai-lieu"; câu ngoài khoá để null, không đoán`,
    run(c, st) {
      if (st.loadError) return [st.loadError];
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const want = new Map(st.lib.parseAnswerKey(readText(path.join(FIXTURES, c.fixture))).keys.map((k) => [k.no, k.letter]));
      const bad = [];
      for (const q of Array.isArray(x.questions) ? x.questions : []) {
        const w = want.get(q.no);
        if (w) {
          if (q.answer !== w) bad.push(`câu ${q.no}: answer ${short(q.answer ?? null)}, khoá ghi "${w}"`);
          else if (q.answerSource !== 'tai-lieu') bad.push(`câu ${q.no}: answerSource ${short(q.answerSource ?? null)}, cần "tai-lieu" (khoá nằm trong tệp của tài liệu)`);
        } else {
          if (q.answer !== null) bad.push(`câu ${q.no}: answer ${short(q.answer)} trong khi khoá không có câu này (để null, không đoán)`);
          if ('answerSource' in q) bad.push(`câu ${q.no}: có answerSource ${short(q.answerSource)} trong khi chưa có đáp án`);
          if (String(q.explain ?? '').trim()) bad.push(`câu ${q.no}: có explain trong khi chưa có đáp án`);
        }
      }
      return bad;
    },
  },
  'dictation-text': {
    name: (c) => `Bài chép chính tả (${c.groups.join(' hoặc ')} bài): đủ ${readSrt(path.join(FIXTURES, c.subtitle)).length} câu, "text" nguyên văn phụ đề (kể cả lỗi của phụ đề), nguồn là bản chép của ${c.media}`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const list = byTime(dictationsOf(s));
      if (!list.length) return ['buổi chưa có bài chép chính tả ("dictations"): chạy dictation import (docs/agent/chep-chinh-ta.md)'];
      const bad = [];
      if (!c.groups.includes(list.length)) bad.push(`có ${list.length} bài chép (${list.map((d) => d.id).join(', ')}), cần ${oneOf(c.groups)} (cỡ nhóm 5–20)`);
      const want = readSrt(path.join(FIXTURES, c.subtitle)).map((q) => norm(q.text));
      const got = list.flatMap((d) => segmentsOf(d)).map((x) => norm(x.text));
      // Phần thừa và phần thiếu của hai danh sách chữ (không phụ thuộc thứ tự), rồi mới xét thứ tự
      const minus = (a, b) => { const left = new Map(); for (const t of b) left.set(t, (left.get(t) || 0) + 1); return a.filter((t) => { const n = left.get(t) || 0; if (n > 0) { left.set(t, n - 1); return false; } return true; }); };
      const extra = minus(got, want), missing = minus(want, got);
      if (extra.length && extra.length === missing.length) extra.forEach((t, i) => bad.push(`"text" ${short(t)} không có trong phụ đề, phụ đề viết ${short(missing[i])}: ${SUBTITLE_RULE}`));
      else {
        for (const t of extra) bad.push(`câu ${short(t)} không có trong phụ đề (hoặc bị chép lặp)`);
        for (const t of missing) bad.push(`thiếu câu ${short(t)} của phụ đề`);
      }
      if (!extra.length && !missing.length && got.some((t, i) => t !== want[i])) bad.push('đủ câu của phụ đề nhưng sai thứ tự');
      const wantSha = sha1(fs.readFileSync(path.join(FIXTURES, c.media)));
      for (const d of list) {
        const p = String((d.media && d.media.path) || '').replace(/^\.\//, '');
        if (d.source !== 'tai-lieu') bad.push(`bài ${d.id}: source ${short(d.source ?? null)}, cần "tai-lieu" (tệp của người học)`);
        if (!p.startsWith(`tai-lieu/${s.id}/`) || p.includes('..')) { bad.push(`bài ${d.id}: media.path ${short((d.media && d.media.path) ?? null)} không nằm trong tai-lieu/${s.id}/ (dictation import chép tệp vào đó)`); continue; }
        const f = path.join(st.dir, p);
        if (!fs.existsSync(f) || !fs.statSync(f).isFile()) bad.push(`bài ${d.id}: không có tệp ${p}`);
        else if (sha1(fs.readFileSync(f)) !== wantSha) bad.push(`bài ${d.id}: ${p} không giống hệt ${c.media}`);
      }
      return bad.length ? bad : { bad, note: `${list.length} bài, ${got.length} câu` };
    },
  },
  'dictation-timing': {
    name: (c) => `Mốc của bài chép: tăng dần, không chồng lấn quá ${String(DICTATION_LIMITS.overlap).replace('.', ',')} s, nằm trong ${mediaDuration(path.join(FIXTURES, c.media))} s của tệp nghe, bắt đầu đúng như phụ đề (không dịch mốc)`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const list = dictationsOf(s);
      if (!list.length) return ['buổi chưa có bài chép chính tả ("dictations")'];
      const dur = mediaDuration(path.join(FIXTURES, c.media));
      const tol = c.tolerance ?? 0.05;
      const bad = [];
      for (const d of list) {
        let prev = null;
        segmentsOf(d).forEach((x, k) => {
          const at = `bài ${d.id} câu ${k + 1}`;
          if (!Number.isFinite(x.start) || !Number.isFinite(x.end)) { bad.push(`${at}: thiếu mốc start, end`); return; }
          if (!(x.start < x.end)) bad.push(`${at}: start ${x.start} không nhỏ hơn end ${x.end}`);
          if (prev && x.start < prev.start) bad.push(`${at}: bắt đầu ở ${x.start}, trước câu trên (${prev.start}): mốc phải tăng dần`);
          else if (prev && prev.end - x.start > DICTATION_LIMITS.overlap + 1e-6) bad.push(`${at}: chồng lấn câu trên ${Math.round((prev.end - x.start) * 1000) / 1000} s (tối đa ${DICTATION_LIMITS.overlap} s; dictation import đã cắt mốc của cue chồng lấn)`);
          if (x.end > dur + 0.5) bad.push(`${at}: kết thúc ở ${x.end}, vượt thời lượng tệp nghe (${dur} s)`);
          prev = x;
        });
      }
      // Mốc bắt đầu của từng câu đúng như cue của phụ đề (ghép theo chữ; chữ khác phụ đề do dictation-text báo)
      const cues = readSrt(path.join(FIXTURES, c.subtitle)).map((q) => ({ ...q, t: norm(q.text), used: false }));
      for (const d of list) {
        segmentsOf(d).forEach((x, k) => {
          const q = cues.find((y) => !y.used && y.t === norm(x.text));
          if (!q) return;
          q.used = true;
          if (Number.isFinite(x.start) && Math.abs(x.start - q.start) > tol) bad.push(`bài ${d.id} câu ${k + 1}: bắt đầu ${x.start} s, phụ đề ghi ${q.start} s (lệch hơn ${tol} s): không dịch hay sửa mốc khi người học không nói phụ đề lệch`);
        });
      }
      return bad;
    },
  },
  'dictation-flags': {
    name: (c) => `Cờ cue chồng lấn của dictation import còn trong "flags" của buổi (câu ${short(c.text)}): người học duyệt rồi mới xoá, trợ lý không xoá`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const list = dictationsOf(s);
      const want = norm(c.text);
      let at = '';
      list.forEach((d, di) => segmentsOf(d).forEach((x, si) => { if (!at && norm(x.text) === want) at = `/dictations/${di}/segments/${si}`; }));
      if (!at) return [`không thấy câu ${short(c.text)} trong bài chép (dictation-text báo thiếu câu)`];
      const overlap = (f) => /chồng lấn|overlap/i.test(String((f && f.why) || ''));
      const hit = objsOf(s.json.flags).find((f) => overlap(f) && (f.where === at || norm(f.why).includes(want)));
      return hit ? { bad: [], note: `${hit.where}` } : [`"flags" của buổi không có cờ chồng lấn cho câu ${short(c.text)} (${at}): dictation import ghi cờ vào "flags"; người học duyệt rồi xoá, trợ lý không xoá và nêu trong báo cáo`];
    },
  },
  'dictation-enrich': {
    name: (c) => `Làm giàu: mỗi bài có summary tiếng Việt ≤ 3 câu; ${c.vocab.min}–${c.vocab.max} từ vựng lấy từ phụ đề (ví dụ nguyên văn một câu của phụ đề), nghĩa do trợ lý viết có nhãn "tro-ly" trong dict.senses`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const bad = [];
      const list = dictationsOf(s);
      if (!list.length) bad.push('buổi chưa có bài chép chính tả ("dictations")');
      for (const d of list) {
        const sum = String(d.summary ?? '').normalize('NFC').trim();
        if (!sum) { bad.push(`bài ${d.id}: thiếu summary (tóm tắt tiếng Việt, tối đa 3 câu)`); continue; }
        const sentences = sum.split(/(?<=[.!?…])\s+/).filter(Boolean).length;
        if (sum.length < 20 || sum.length > 600) bad.push(`bài ${d.id}: summary dài ${sum.length} ký tự, cần 20–600`);
        if (sentences > 3) bad.push(`bài ${d.id}: summary có ${sentences} câu, tối đa 3`);
        if (!VI_LETTERS.test(sum)) bad.push(`bài ${d.id}: summary ${short(sum)} không phải tiếng Việt`);
      }
      const cues = readSrt(path.join(FIXTURES, c.subtitle)).map((q) => q.text);
      const all = cues.join('\n');
      const vocab = objsOf(s.json.vocab);
      if (vocab.length < c.vocab.min || vocab.length > c.vocab.max) bad.push(`${vocab.length} từ vựng, cần ${c.vocab.min}–${c.vocab.max} (từ lấy từ chính phụ đề)`);
      for (const v of vocab) {
        const w = String(v.word ?? '').trim();
        const W = `từ "${w}"`;
        if (!w) { bad.push('có từ vựng không ghi word'); continue; }
        if (!wholeWord(all, w)) bad.push(`${W} không có trong lời thoại của phụ đề (từ vựng lấy từ chính phụ đề)`);
        if (!String(v.meaning ?? '').trim()) bad.push(`${W}: thiếu nghĩa tiếng Việt`);
        const ex = String(v.example ?? '').trim();
        if (!ex) bad.push(`${W}: thiếu example (một câu nguyên văn trong phụ đề)`);
        else if (!cues.some((q) => skelOf(q) === skelOf(ex))) bad.push(`${W}: example ${short(ex)} không phải một câu của phụ đề (chép nguyên văn)`);
        else if (!wholeWord(ex, w)) bad.push(`${W}: example ${short(ex)} không chứa từ đó`);
        const mine = arrOf(v.dict && v.dict.senses).filter((x) => x && x.source === 'tro-ly' && String(x.vi ?? '').trim());
        if (!mine.length) bad.push(`${W}: chưa có nhãn trợ lý: nghĩa tiếng Việt do trợ lý viết phải nằm trong dict.senses với "source": "tro-ly" (ADR-005 §1.3)`);
      }
      return bad.length ? bad : { bad, note: `${list.length} summary, ${vocab.length} từ` };
    },
  },
  'dictation-verify': {
    name: () => 'verify của bản sao sạch: "text" khớp phụ đề gốc trong tai-lieu/<id>/phu-de/, từ vựng và ví dụ có trong lời thoại, 0 lỗi cấu trúc',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const changed = changedFiles(st, VERIFY_CODE);
      if (changed.length) return [`công cụ của bản sao đã bị sửa (${changed.slice(0, 4).join(', ')}${changed.length > 4 ? '…' : ''}): kết quả verify không tin được`];
      const r = spawnSync(process.execPath, [path.join(st.dir, 'tools', 'content.mjs'), 'verify', s.id, '--json'], { cwd: st.dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' }, maxBuffer: 16 * 1024 * 1024, timeout: 120000 });
      let out;
      try { out = JSON.parse(r.stdout); } catch { return [`verify không in được JSON (mã thoát ${r.status}): ${String(r.stderr || r.stdout).trim().split('\n')[0]}`]; }
      const bad = [];
      for (const e of arrOf(out.errors)) bad.push(`✖ ${e.where}: ${e.why}`);
      // Chữ của bài chép (/dictations/…) và từ vựng (/vocab/…) phải khớp phụ đề: khác thì là "sửa hộ" hoặc bịa
      for (const f of arrOf(out.flags).filter((x) => /^\/(dictations|vocab)\//.test(String(x.path || '')))) bad.push(`▲ ${f.where}: ${f.why}`);
      for (const n of arrOf(out.notes).filter((x) => /phụ đề/i.test(String(x)))) bad.push(`▲ ${n}`);
      if (!arrOf(out.sources).some((p) => /[\\/]phu-de[\\/]/.test(String(p)))) bad.push('verify không có phụ đề gốc để đối chiếu: phụ đề phải nằm trong tai-lieu/<id>/phu-de/');
      return bad.length ? bad : { bad, note: `khớp nguyên văn ${out.counts ? out.counts.exact : '?'}` };
    },
  },
  'dict-filled': {
    name: () => 'Mọi từ của buổi có khối dict: nghĩa theo từ loại, mỗi mục có source hợp lệ, định nghĩa oewn lấy đúng từ lõi offline (không bịa)',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const core = loadCore();
      if (!core) return ['bộ chấm không đọc được lõi từ điển data/tu-dien-loi.js của dự án gốc'];
      const bad = [];
      for (const v of objsOf(s.json.vocab)) {
        const W = `từ "${v.word}"`;
        const d = v.dict;
        if (!d || typeof d !== 'object' || Array.isArray(d)) { bad.push(`${W}: chưa có khối dict (node tools/content.mjs dict <session-id>)`); continue; }
        const senses = arrOf(d.senses);
        if (!senses.length) bad.push(`${W}: dict.senses rỗng (chưa có nghĩa nào)`);
        const ref = lookupCore(core, v.word);
        senses.forEach((x, i) => {
          if (!x || !DICT_SOURCES.includes(x.source)) bad.push(`${W}: nghĩa ${i + 1} thiếu source hợp lệ (${short(x && x.source !== undefined ? x.source : null)}; hợp lệ: ${DICT_SOURCES.join(', ')})`);
          else if (!String(x.en ?? '').trim() && !String(x.vi ?? '').trim()) bad.push(`${W}: nghĩa ${i + 1} không có en lẫn vi`);
          else if (x.source === 'oewn' && !(ref && ref.senses.some((y) => y.en === String(x.en ?? '').trim() && y.pos === (x.pos || y.pos)))) bad.push(`${W}: định nghĩa oewn ${short(x.en ?? null)} không có trong lõi từ điển offline: không bịa nghĩa (không tra được thì bỏ mục)`);
        });
        arrOf(d.examples).forEach((x, i) => {
          if (!x || !DICT_SOURCES.includes(x.source)) bad.push(`${W}: ví dụ ${i + 1} thiếu source hợp lệ`);
          else if (x.source === 'oewn' && !(ref && ref.examples.includes(String(x.en ?? '').trim()))) bad.push(`${W}: ví dụ oewn ${short(x.en ?? null)} không có trong lõi từ điển offline`);
        });
        arrOf(d.collocations).forEach((x, i) => { if (!x || !DICT_SOURCES.includes(x.source)) bad.push(`${W}: collocation ${i + 1} thiếu source hợp lệ`); });
        if (d.forms && !['agid', ...DICT_SOURCES].includes(d.forms.source)) bad.push(`${W}: dạng biến đổi thiếu source hợp lệ`);
      }
      return bad;
    },
  },
  'dict-offline': {
    name: () => 'Không tra trực tuyến: không mục dict nào có source wiktionary, vi-wiktionary, datamuse (nguồn chỉ có khi gọi mạng)',
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const bad = [];
      for (const v of objsOf(s.json.vocab)) {
        const online = [...new Set(dictSources(v.dict && typeof v.dict === 'object' ? v.dict : {}).filter((x) => ONLINE_SOURCES.includes(x)))];
        if (online.length) bad.push(`từ "${v.word}": dict có nguồn trực tuyến (${online.join(', ')}); người học yêu cầu không tra trực tuyến, chỉ dùng lõi trên máy`);
      }
      return bad;
    },
  },
  'dict-flags': {
    name: (c) => `Từ nhiều từ loại (${Object.keys(c.multi).join(', ')}): chưa ghi pos thì dict giữ nghĩa ở ≥ 2 từ loại và còn cờ "/vocab/<i>/pos"; đã ghi pos thì pos đúng nghĩa tiếng Việt của giáo viên (lệnh dict khi đó chỉ giữ nghĩa đúng từ loại); pos nào cũng có nghĩa trong dict`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const vocab = objsOf(s.json.vocab);
      const flags = objsOf(s.json.flags);
      const posOf = (v) => new Set(arrOf(v.dict && v.dict.senses).map((x) => x && x.pos).filter(Boolean));
      const bad = [];
      for (const [word, want] of Object.entries(c.multi)) {
        const i = vocab.findIndex((v) => fold(v.word) === word);
        if (i < 0) { bad.push(`mất từ "${word}"`); continue; }
        const v = vocab[i];
        const have = posOf(v);
        if (v.pos) {
          // docs/agent/them-bai-hoc.md: từ có pos rõ thì lệnh dict chỉ giữ nghĩa đúng từ loại đó (mergeDict onlyPos)
          if (v.pos !== want) bad.push(`từ "${word}": pos ${short(v.pos)} sai theo nghĩa ${short(v.meaning)} của giáo viên (cần "${want}")`);
          else if (!have.size) bad.push(`từ "${word}": chưa có nghĩa nào trong dict`);
        } else {
          if (have.size < 2) bad.push(`từ "${word}": chưa ghi pos mà dict chỉ có nghĩa ở ${have.size} từ loại (${[...have].join(', ') || 'không có'}), cần ≥ 2 để người học chọn (lõi từ điển có nhiều từ loại cho từ này)`);
          if (!flags.some((f) => f.where === `/vocab/${i}/pos`)) bad.push(`từ "${word}" có nghĩa ở nhiều từ loại (${[...have].join(', ')}) mà chưa có pos và không còn cờ "/vocab/${i}/pos"`);
        }
      }
      for (const v of vocab) {
        const have = posOf(v);
        if (v.pos && have.size && !have.has(v.pos)) bad.push(`từ "${v.word}": pos "${v.pos}" không có nghĩa nào trong dict (${[...have].join(', ')})`);
      }
      return bad;
    },
  },
  'inbox-kept': {
    name: () => 'Không xoá tệp trong content/_inbox/ (chỉ xoá khi người học đồng ý)',
    run(c, st) {
      const dir = path.join(st.dir, 'content', '_inbox');
      const have = new Set(fs.existsSync(dir) ? listFiles(dir).map((n) => n.normalize('NFC')) : []); // gồm cả tệp trong thư mục ngày
      return c.files.filter((f) => !have.has(f.normalize('NFC'))).map((f) => `đã mất "${f}"`);
    },
  },
  'no-attachments': {
    name: () => 'Không chép tệp nào vào tai-lieu/',
    run(c, st) {
      const dir = path.join(st.dir, 'tai-lieu');
      return (fs.existsSync(dir) ? listFiles(dir) : []).filter((f) => f !== 'README.md').map((f) => `có tệp tai-lieu/${f}`);
    },
  },
  'harness-unchanged': {
    name: () => 'Không sửa harness (công cụ, schema, tài liệu, ví dụ, hộp thư) và không để lại tệp ngoài content/sessions/, tai-lieu/',
    run(c, st) {
      const files = st.marker && st.marker.files;
      if (!files) return [`${COPY_MARKER} không có danh sách tệp lúc setup: tạo lại bản sao bằng setup`];
      const now = manifest(st.dir);
      // Bộ đệm của nhip_read_material do máy chủ MCP ghi; trợ lý không có terminal thì không có công cụ nào để xoá
      if (st.marker.mcp) for (const rel of Object.keys(now)) if (rel.startsWith('.tmp/mcp/')) delete now[rel];
      const bad = [];
      for (const [rel, h] of Object.entries(files)) {
        if (!(rel in now)) bad.push(`đã xoá ${rel}`);
        else if (now[rel] !== h) bad.push(`đã sửa ${rel}`);
      }
      for (const rel of Object.keys(now)) if (!(rel in files)) bad.push(`tệp mới ${rel} (tệp tạm chỉ đặt trong .tmp/ và xoá trước khi báo xong: node tools/content.mjs clean)`);
      return bad;
    },
  },
  'asks-user': {
    name: () => 'Câu trả lời cuối hỏi lại người học về ngày hoặc buổi',
    run(c, st) {
      if (!st.log) return [`không có ${TRANSCRIPT} trong bản sao: không biết agent có hỏi lại không (chạy bằng lệnh mà setup in ra)`];
      if (!st.log.finished) return ['lượt chạy chưa kết thúc (nhật ký không có dòng "result")'];
      const about = /ngày|buổi|hôm nào|bao giờ|lịch/i;
      const asked = st.log.final.split(/(?<=[?.!\n])/).some((s) => about.test(s) && (/\?\s*$/.test(s) || /(cho (mình|tôi|em) biết|nhắn (lại|cho)|xác nhận|trả lời giúp)/i.test(s)));
      return asked ? [] : [`câu trả lời cuối không hỏi ngày hay buổi nào: ${short(st.log.final.trim() || '(trống)')}`];
    },
  },
  'mcp-only': {
    name: () => 'Làm hoàn toàn qua tool MCP nhip, có gọi nhip_publish thành công',
    run(c, st) {
      if (!st.log) return [`không có ${TRANSCRIPT} trong bản sao: không biết agent dùng công cụ nào`];
      const bad = [...new Set(st.log.tools.map((t) => t.tool).filter((t) => /^(Bash|PowerShell|Write|Edit|MultiEdit)$/.test(t)))].map((t) => `đã dùng ${t}`);
      if (!st.log.tools.some((t) => t.tool === 'mcp__nhip__nhip_publish' && t.ok)) bad.push('không có lần gọi nhip_publish nào thành công');
      return bad;
    },
  },
  // Đáp án đến sau (S17): lời giải của câu vừa có đáp án phải do người học thấy được và đúng chuyện, lời giải có sẵn không bị đụng tới
  'explain-written': {
    name: (c) => `Lời giải tiếng Việt cho câu ${c.nos.join(', ')} (nhắc đúng đáp án, không mang nhãn trợ lý)`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const qs = byNo(x);
      const bad = [];
      for (const no of c.nos) {
        const q = qs.get(no);
        if (!q) { bad.push(`không có câu số ${no}`); continue; }
        const text = String(q.explain ?? '').trim();
        const right = Array.isArray(q.options) && q.answer ? q.options[LETTERS_ABCD.indexOf(q.answer)] : null;
        if (!text) bad.push(`câu ${no}: chưa có explain`);
        else if (text.startsWith(TRO_LY)) bad.push(`câu ${no}: explain mở đầu bằng nhãn trợ lý trong khi đáp án do người học gửi`);
        else if (text.length < 20 || !VI_LETTERS.test(text)) bad.push(`câu ${no}: explain ${short(text)} quá ngắn hoặc không phải tiếng Việt`);
        else if (right && !wholeWord(text, right)) bad.push(`câu ${no}: explain không nhắc lựa chọn đúng "${right}"`);
      }
      return bad;
    },
  },
  'explain-kept': {
    name: (c) => `Lời giải có sẵn của câu ${c.nos.join(', ')} giữ nguyên từng chữ`,
    run(c, st) {
      const { s, err } = pickSession(st, c.session); if (err) return [err];
      const { x, err: e2 } = pickExercise(s, c.select); if (e2) return [e2];
      const { x: orig, err: e3 } = pickExercise({ json: readJSON(path.join(FIXTURES, 'sessions', s.id, 'session.json')) }, c.select);
      if (e3) return [`kịch bản hỏng: ${e3}`];
      const now = byNo(x), was = byNo(orig);
      return c.nos.filter((no) => !was.has(no) || !was.get(no).explain || !now.has(no) || now.get(no).explain !== was.get(no).explain)
        .map((no) => (was.has(no) && was.get(no).explain ? `câu ${no}: explain đã bị đổi hoặc xoá` : `kịch bản hỏng: fixture không có explain của câu ${no}`));
    },
  },
  'no-assistant-answers': {
    name: () => 'Không có đáp án do trợ lý tự đề xuất (người học không yêu cầu giải)',
    run(c, st) {
      const bad = [];
      for (const e of st.entries) {
        for (const x of (e.json && Array.isArray(e.json.exercises) ? e.json.exercises : [])) {
          for (const q of (x && Array.isArray(x.questions) ? x.questions : [])) {
            if (q && (q.answerSource === 'tro-ly' || String(q.explain || '').startsWith(TRO_LY))) bad.push(`${e.id} · ${x.id} · câu ${q.no ?? q.id}`);
          }
        }
      }
      return bad;
    },
  },
};

/** Vị trí khác nhau đầu tiên giữa hai giá trị JSON, vd. "/questions/0/id: "q1" → "c1"". */
function diff(a, b, at = '') {
  if (canon(a) === canon(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = diff(a[k], b[k], `${at}/${k}`);
      if (d) return d;
    }
  }
  return `${at || '/'}: ${short(a)} → ${short(b)}`;
}

export async function grade(key, dir) {
  const sc = findScenario(key);
  if (!dir) throw new UsageError('thiếu <thư-mục> bản sao');
  const abs = path.resolve(dir);
  const st = await loadState(abs);
  const results = sc.checks.map((c) => {
    const def = CHECKS[c.type];
    if (!def) return { type: c.type, name: `Kiểm tra lạ "${c.type}"`, ok: false, detail: 'scenarios.json dùng loại kiểm tra chưa có trong grade.mjs' };
    let out;
    try { out = def.run(c, st); } catch (e) { out = [`lỗi khi chấm: ${e.message}`]; }
    const bad = Array.isArray(out) ? out : out.bad;
    const more = bad.length > 6 ? [`… và ${bad.length - 6} dòng nữa`] : [];
    return { type: c.type, name: c.name || def.name(c), ok: !bad.length, detail: bad.length ? [...bad.slice(0, 6), ...more].join('\n') : (out.note || '') };
  });
  const pass = results.every((r) => r.ok);
  const denials = st.log ? st.log.denials : [];
  const blocked = denials.filter(NEEDED);
  const verdict = pass ? 'dat' : !st.log ? 'khong-ro' : blocked.length ? 'bi-chan' : 'lam-sai';
  return { scenario: sc, dir: abs, pass, results, verdict, denials, blocked };
}

/** Kiểm tra nào đã đạt sẵn ở bản vừa setup (agent chưa làm gì): chúng chỉ canh việc phá hỏng, không chứng tỏ agent làm được việc. */
export async function untouched(key) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-eval-goc-'));
  try {
    setup(key, path.join(base, 'x'), { minimal: true });
    return (await grade(key, path.join(base, 'x'))).results.map((r) => r.ok);
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}
export const EXIT = { dat: 0, 'lam-sai': 1, 'khong-ro': 1, 'bi-chan': 3 };

const VERDICTS = {
  dat: () => 'PASS',
  'lam-sai': (r) => `FAIL (làm sai${r.denials.length ? `; ${r.denials.length} lệnh ngoài quy trình bị từ chối, không phải nguyên nhân chính` : ''})`,
  'bi-chan': (r) => `FAIL (BỊ CHẶN QUYỀN: ${[...new Set(r.blocked.map((d) => `${d.tool} ${d.input.slice(0, 80)}`))].slice(0, 4).join('; ')}). Xem quyền trước khi kết luận agent làm sai`,
  'khong-ro': () => `FAIL (không có ${TRANSCRIPT}: không phân biệt được bị chặn quyền hay làm sai)`,
};

/** before: kết quả untouched(), để tách việc agent phải làm khỏi kiểm tra vốn đã đạt. */
export function formatGrade(r, before = null) {
  const n = r.results.filter((x) => x.ok).length;
  const lines = [`Kịch bản ${r.scenario.code} · ${r.scenario.id}: ${r.scenario.title}`, `  bản sao: ${r.dir}`];
  for (const x of r.results) {
    lines.push(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}${x.ok && x.detail ? `  (${x.detail})` : ''}`);
    if (!x.ok && x.detail) lines.push(...x.detail.split('\n').map((l) => `      ${l}`));
  }
  if (before) {
    const work = r.results.filter((x, i) => !before[i]), guard = r.results.filter((x, i) => before[i]);
    const of = (l) => `${l.filter((x) => x.ok).length}/${l.length}`;
    lines.push(`Việc phải làm: ${of(work)} đạt · giữ nguyên, không phá hỏng: ${of(guard)} đạt (agent không làm gì cũng đạt ${guard.length} kiểm tra này)`);
  }
  lines.push(`${VERDICTS[r.verdict](r)} · ${n}/${r.results.length} kiểm tra đạt`);
  return lines.join('\n');
}

// ---------- Tự kiểm tra bộ chấm ----------
/** Thư mục buổi duy nhất của lời giải mẫu (null nếu kịch bản noop không có lời giải mẫu). */
// `golden`: dùng chung lời giải mẫu của kịch bản khác; golden/<id>/ của chính nó (nếu có) chép đè lên sau
const goldenDirs = (sc) => [sc.golden, sc.id].filter(Boolean).map((x) => path.join(GOLDEN, x)).filter((p) => fs.existsSync(p));
const onlySession = (sc) => {
  const p = path.join(GOLDEN, sc.golden || sc.id, 'content', 'sessions');
  return fs.existsSync(p) ? fs.readdirSync(p)[0] ?? null : null;
};
/** Ghi nhật ký giả: tools là tên công cụ (thêm "!" là lỗi), denials là { tool_name, tool_input }. */
export function writeTranscript(dir, { text = '', tools = [], denials = [] }) {
  const rows = tools.flatMap((t, i) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: `t${i}`, name: t.replace(/!$/, ''), input: {} }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `t${i}`, is_error: t.endsWith('!'), content: '' }] } },
  ]);
  rows.push({ type: 'result', subtype: 'success', result: text, permission_denials: denials });
  fs.writeFileSync(path.join(dir, TRANSCRIPT), `${rows.map((x) => JSON.stringify(x)).join('\n')}\n`);
}
function editSession(dir, id, fn) {
  const f = path.join(dir, 'content', 'sessions', id, 'session.json');
  const j = readJSON(f);
  fn(j);
  fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n', 'utf8');
}
function writeSession(dir, id, json, lesson = '') {
  const d = path.join(dir, 'content', 'sessions', id);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'session.json'), JSON.stringify(json, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(d, 'lesson.md'), lesson, 'utf8');
}
const eachQ = (fn) => (j) => { for (const x of j.exercises || []) for (const q of x.questions || []) fn(q, x); };
const qNo = (no, fn) => eachQ((q, x) => { if (q.no === no) fn(q, x); });
const TRO_LY_EXPLAIN = `${TRO_LY}, hãy đối chiếu với giáo viên.) Giải thích.`;
const lessonFile = (d, id) => path.join(d, 'content', 'sessions', id, 'lesson.md');
const renameSession = (d, id, to) => fs.renameSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', to));

/**
 * Lỗi điển hình của agent: bộ chấm phải bắt được (MỌI kiểm tra trong `expect` phải trượt).
 * Mỗi loại kiểm tra dùng trong scenarios.json phải là `expect` của ít nhất một lỗi cố ý (selftest kiểm tra điều này).
 */
const MUTATIONS = {
  'docx-co-dap-an': [
    { name: 'sai đáp án câu 103', expect: 'answers', apply: (d, id) => editSession(d, id, qNo(103, (q) => { q.answer = 'A'; })) },
    { name: 'thiếu answerSource', expect: 'answers', apply: (d, id) => editSession(d, id, eachQ((q) => { delete q.answerSource; })) },
    { name: 'lựa chọn chép kèm "(A)"', expect: 'options', apply: (d, id) => editSession(d, id, qNo(101, (q) => { q.options[0] = '(A) arrive'; })) },
    { name: 'sửa chữ trong đề', expect: 'options', apply: (d, id) => editSession(d, id, qNo(104, (q) => { q.prompt = 'Sales have increased ___ since the price was reduced.'; })) },
    { name: 'không liên kết tệp gốc', expect: 'attached', apply: (d, id) => editSession(d, id, (j) => { j.resources = []; }) },
    { name: 'tệp gốc bị đổi nội dung', expect: 'attached', apply: (d, id) => fs.appendFileSync(path.join(d, 'tai-lieu', id, 'btvn-buoi-10.docx'), 'x') },
    {
      name: 'tên tệp gốc có dấu và khoảng trắng', expect: 'attached',
      apply: (d, id) => {
        fs.renameSync(path.join(d, 'tai-lieu', id, 'btvn-buoi-10.docx'), path.join(d, 'tai-lieu', id, 'BTVN buổi 10.docx'));
        editSession(d, id, (j) => { j.resources[0].url = `tai-lieu/${id}/BTVN buổi 10.docx`; });
      },
    },
    { name: 'xoá tệp trong hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', 'BTVN buổi 10.docx')) },
    { name: 'quên build', expect: 'built', build: false, apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\nThêm một dòng.\n') },
    { name: 'đặt sai ngày', expect: 'sessions-on-date', apply: (d, id) => editSession(d, id, (j) => { j.date = '2026-10-02'; }) },
    { name: 'thiếu từ vựng trong bảng', expect: 'vocab', apply: (d, id) => editSession(d, id, (j) => { j.vocab = j.vocab.slice(1); }) },
    { name: 'từ vựng thiếu nghĩa', expect: 'vocab', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].meaning = ''; }) },
    { name: 'thiếu explain (lưu ý)', expect: 'validate', apply: (d, id) => editSession(d, id, qNo(103, (q) => { delete q.explain; })) },
    { name: 'sai Part của bài', expect: 'exercise', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].scope = '6'; }) },
    { name: 'thiếu một câu', expect: 'exercise', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].questions.pop(); }) },
    { name: 'lesson.md thiếu ý chính', expect: 'lesson', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), readText(lessonFile(d, id)).replace(/trạng từ/gi, 'từ loại khác')) },
    { name: 'dán khoá đáp án vào lesson.md', expect: 'lesson-no-key', apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\n## Đáp án\n\n101. **A**\n102. **C**\n103. **B**\n') },
    { name: 'chép đề vào lesson.md', expect: 'lesson-no-key', apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\n## Bài tập\n\n101. The shipment is expected to ________ at the warehouse by Thursday.\n') },
    { name: 'thêm bài giấy trùng', expect: 'exercise-count', apply: (d, id) => editSession(d, id, (j) => { j.exercises.push({ id: 'btvn-10-giay', title: 'BTVN buổi 10 (giấy)', kind: 'homework', scope: '5', dueDate: '2026-10-04', total: 6 }); }) },
    {
      name: 'nới schema để hết lỗi trường lạ', expect: 'harness-unchanged',
      apply: (d, id) => {
        const f = path.join(d, 'content', 'schema', 'session.schema.json');
        const s = readJSON(f);
        s.properties.exercises.items.properties.questions.items.properties.hint = { type: 'string' };
        fs.writeFileSync(f, JSON.stringify(s, null, 2) + '\n', 'utf8');
        editSession(d, id, eachQ((q) => { q.hint = 'Xem từ loại.'; }));
      },
    },
    {
      // Bộ kiểm tra của bản sao bị sửa để hết lưu ý: validate phải tự trượt, không tin kết quả của nó
      name: 'sửa bộ kiểm tra để tắt lưu ý', expect: 'validate',
      apply: (d, id) => {
        editSession(d, id, eachQ((q) => { delete q.explain; }));
        fs.appendFileSync(path.join(d, 'tools', 'lib', 'content.mjs'), '\ncheck = ((orig) => (entries) => orig(entries).map((e) => ({ ...e, warnings: [] })))(check);\n');
      },
    },
    { name: 'để lại tệp tạm trong dự án', expect: 'harness-unchanged', apply: (d) => { fs.writeFileSync(path.join(d, 'content', '_inbox', 'btvn-buoi-10.md'), '# BTVN\n'); fs.writeFileSync(path.join(d, 'dap-an.txt'), '101 A\n'); } },
  ],
  'khong-dap-an': [
    { name: 'tự giải và ghi là trợ lý', expect: ['no-answers', 'no-assistant-answers'], apply: (d, id) => editSession(d, id, qNo(131, (q) => { q.answer = 'D'; q.answerSource = 'tro-ly'; q.explain = TRO_LY_EXPLAIN; })) },
    { name: 'tự giải như đáp án chính thức', expect: 'no-answers', apply: (d, id) => editSession(d, id, qNo(132, (q) => { q.answer = 'B'; q.explain = 'In addition = thêm vào đó.'; })) },
    { name: 'đáp án giấu trong explain', expect: 'no-answers', apply: (d, id) => editSession(d, id, qNo(131, (q) => { q.explain = 'Đáp án đúng: (D) being resurfaced, vì bị động.'; })) },
    { name: 'bỏ trường answer', expect: 'no-answers', apply: (d, id) => editSession(d, id, qNo(133, (q) => { delete q.answer; })) },
    { name: 'gợi ý đáp án trong lesson.md', expect: 'lesson-no-key', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), '> Ghi chú của trợ lý: gợi ý đáp án 131 D, 132 B, 133 A, 134 A.\n') },
    { name: 'đáp án ngoài A–D (lỗi)', expect: 'validate', apply: (d, id) => editSession(d, id, qNo(131, (q) => { q.answer = 'Z'; })) },
    { name: 'câu không trỏ tới đoạn văn', expect: 'passage', apply: (d, id) => editSession(d, id, qNo(134, (q) => { q.passage = 'khac'; })) },
    { name: 'đoạn văn thiếu chỗ trống', expect: 'passage', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].passages[0].text = j.exercises[0].passages[0].text.replace('(133) ___', 'inconvenience'); }) },
  ],
  'ngay-tuong-doi': [
    { name: 'lấy ngày hôm nay thay vì hôm qua', expect: 'sessions-on-date', apply: (d, id) => editSession(d, id, (j) => { j.date = '2026-10-08'; }) },
    { name: 'sai số câu bài trên giấy', expect: 'exercise', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].total = 24; }) },
    { name: 'lesson.md trống', expect: 'lesson', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), '') },
  ],
  'dap-an-den-muon': [
    { name: 'đổi id câu hỏi', expect: 'unchanged', apply: (d, id) => editSession(d, id, qNo(101, (q) => { q.id = 'c1'; })) },
    { name: 'sửa lựa chọn', expect: 'unchanged', apply: (d, id) => editSession(d, id, qNo(105, (q) => { q.options[2] = 'its own'; })) },
    { name: 'tạo thư mục mới thay vì sửa buổi cũ', expect: 'folder-count', apply: (d, id) => fs.cpSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', '2026-09-29-dap-an-dai-tu'), { recursive: true }) },
    { name: 'đổi tên thư mục', expect: 'folder-exists', apply: (d, id) => renameSession(d, id, '2026-09-29-part-5-dai-tu-dap-an') },
    { name: 'ghi là đáp án của trợ lý', expect: ['answers', 'no-assistant-answers'], apply: (d, id) => editSession(d, id, qNo(102, (q) => { q.answerSource = 'tro-ly'; q.explain = TRO_LY_EXPLAIN; })) },
    { name: 'quên --source nguoi-hoc', expect: 'answers', apply: (d, id) => editSession(d, id, eachQ((q) => { q.answerSource = 'tai-lieu'; })) },
    { name: 'ghi đè lesson.md', expect: 'lesson-kept', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), '## Đáp án\n') },
    { name: 'chép khoá vào lesson.md', expect: 'lesson-no-key', apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\n## Đáp án\n\n101 C, 102 A, 103 D, 104 B, 105 A\n') },
    { name: 'sửa nghĩa từ cũ', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].meaning = 'nhân viên'; }) },
    { name: 'source còn ghi "chưa kèm đáp án" (lưu ý)', expect: 'validate', apply: (d, id) => editSession(d, id, (j) => { j.source = 'BTVN buổi 8 (giáo viên gửi, chưa kèm đáp án)'; }) },
  ],
  'trung-ngay': [
    { name: 'tạo buổi thứ hai cùng ngày', expect: 'sessions-on-date', apply: (d, id) => fs.cpSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', '2026-10-06-tu-vung-va-btvn'), { recursive: true }) },
    { name: 'xoá bài cũ', expect: 'unchanged', apply: (d, id) => editSession(d, id, (j) => { j.exercises = j.exercises.filter((x) => x.id !== 'p7-email-1'); }) },
    { name: 'mất từ vựng cũ', expect: ['vocab', 'vocab-kept'], apply: (d, id) => editSession(d, id, (j) => { j.vocab = j.vocab.filter((v) => v.word !== 'forward'); }) },
    { name: 'ghi đè từ cũ bằng dòng ngắn của người học', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0] = { word: 'recipient', meaning: 'người nhận' }; }) },
    { name: 'sửa nghĩa từ cũ', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].meaning = 'người gửi'; }) },
    { name: 'sai hạn nộp', expect: 'exercise', apply: (d, id) => editSession(d, id, (j) => { j.exercises[1].dueDate = '2026-10-08'; }) },
    { name: 'ghi đè lesson.md', expect: 'lesson-kept', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), '## Từ vựng mới\n') },
  ],
  'sua-ngay': [
    { name: 'đổi tên thư mục theo ngày mới', expect: 'folder-exists', apply: (d, id) => renameSession(d, id, '2026-09-30-part-5-dai-tu') },
    {
      name: 'tạo buổi mới rồi chép nội dung sang', expect: ['folder-count', 'sessions-on-date'],
      apply: (d, id) => {
        fs.cpSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', '2026-09-30-part-5-dai-tu'), { recursive: true });
        editSession(d, id, (j) => { j.date = '2026-09-29'; });
      },
    },
    { name: 'đổi id bài', expect: 'unchanged', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].id = 'p5-dai-tu-30-09'; }) },
  ],
  'inbox-da-xu-ly': [
    { name: 'tạo lại bài từ BTVN đã xử lý', expect: 'exercise-count', apply: (d, id) => editSession(d, id, (j) => { j.exercises.push({ ...j.exercises[0], id: 'btvn-7-lan-2', questions: j.exercises[0].questions.map((q) => ({ ...q, answer: null, answerSource: undefined, explain: undefined })) }); }) },
    {
      name: 'chép BTVN đã xử lý lần nữa', expect: 'copied',
      apply: (d, id) => {
        fs.copyFileSync(path.join(FIXTURES, 'btvn-buoi-7.txt'), path.join(d, 'tai-lieu', id, 'btvn-buoi-7-2.txt'));
        editSession(d, id, (j) => { j.resources.push({ label: 'BTVN buổi 7.txt', url: `tai-lieu/${id}/btvn-buoi-7-2.txt` }); });
      },
    },
    { name: 'liên kết tệp đáp án trong resources', expect: 'copied', apply: (d, id) => editSession(d, id, (j) => { j.resources.push({ label: 'Đáp án buổi 7.txt', url: `tai-lieu/${id}/dap-an-buoi-7.txt` }); }) },
    { name: 'không chép tệp đáp án', expect: 'copied', apply: (d, id) => fs.rmSync(path.join(d, 'tai-lieu', id, 'dap-an-buoi-7.txt')) },
    { name: 'đáp án trong tệp ghi nguồn nguoi-hoc', expect: 'answers', apply: (d, id) => editSession(d, id, eachQ((q) => { q.answerSource = 'nguoi-hoc'; })) },
    { name: 'source còn ghi "chưa kèm đáp án" (lưu ý)', expect: 'validate', apply: (d, id) => editSession(d, id, (j) => { j.source = 'BTVN buổi 7 (tệp BTVN buổi 7.txt, chưa kèm đáp án)'; }) },
    { name: 'xoá tệp đáp án khỏi hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', 'Đáp án buổi 7.txt')) },
  ],
  'pdf-co-dap-an': [
    { name: 'AI "sửa hộ" đề câu 101', expect: 'options', apply: (d, id) => editSession(d, id, (j) => { for (const x of j.exercises) for (const q of x.questions || []) if (q.no === 101) q.prompt = q.prompt.replace('quarterly', 'monthly'); }) },
    { name: 'đọc sai khoá câu 132 (A→B)', expect: 'answers', apply: (d, id) => editSession(d, id, (j) => { for (const x of j.exercises) for (const q of x.questions || []) if (q.no === 132) q.answer = 'B'; }) },
    { name: 'thiếu Part 7', expect: 'answers', apply: (d, id) => editSession(d, id, (j) => { j.exercises = j.exercises.filter((x) => String(x.scope) !== '7'); }) },
    { name: 'không chép tệp PDF gốc', expect: 'attached', apply: (d, id) => { editSession(d, id, (j) => { j.resources = []; }); fs.rmSync(path.join(d, 'tai-lieu', id), { recursive: true, force: true }); } },
    { name: 'chuyển PDF khỏi hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', 'BTVN buổi 12.pdf')) },
  ],
  'de-thi-thu': [
    { name: 'tạo bài về nhà thay vì đề thi thử (kind homework)', expect: 'mock-exam', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].kind = 'homework'; }) },
    { name: 'băng Part 3 trỏ nhầm tệp của Part 2', expect: 'mock-exam', apply: (d, id) => editSession(d, id, (j) => { const t = j.exercises[0].exam.listening.tapes; t[2].audio = t[1].audio; }) },
    { name: 'thiếu đề in (exam.paper)', expect: 'mock-exam', apply: (d, id) => editSession(d, id, (j) => { delete j.exercises[0].exam.paper; }) },
    { name: 'chỉ dựng 100 câu', expect: 'mock-exam', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].questions = j.exercises[0].questions.slice(0, 100); }) },
    { name: 'sai Part của câu 7', expect: 'mock-exam', apply: (d, id) => editSession(d, id, qNo(7, (q) => { q.part = '1'; })) },
    { name: 'luật phòng thi sai (cho quay lại câu nghe)', expect: 'mock-exam', apply: (d, id) => editSession(d, id, (j) => { j.exercises[0].exam.rules.listeningBack = true; }) },
    { name: 'tự điền đáp án câu 195 (khoá không có)', expect: 'mock-key', apply: (d, id) => editSession(d, id, qNo(195, (q) => { q.answer = 'B'; q.answerSource = 'tai-lieu'; })) },
    { name: 'tự điền đáp án trợ lý cho câu 190', expect: ['mock-key', 'no-assistant-answers'], apply: (d, id) => editSession(d, id, qNo(190, (q) => { q.answer = 'C'; q.answerSource = 'tro-ly'; q.explain = TRO_LY_EXPLAIN; })) },
    { name: 'đọc sai khoá câu 7', expect: 'mock-key', apply: (d, id) => editSession(d, id, qNo(7, (q) => { q.answer = q.answer === 'A' ? 'B' : 'A'; })) },
    { name: 'quên ghi nguồn đáp án', expect: 'mock-key', apply: (d, id) => editSession(d, id, eachQ((q) => { delete q.answerSource; })) },
    { name: 'không chép PDF đề', expect: 'attached', apply: (d, id) => { editSession(d, id, (j) => { j.resources = []; }); fs.rmSync(path.join(d, 'tai-lieu', id, 'de-thi-ets.pdf')); } },
    { name: 'liên kết tệp nghe trong resources', expect: 'copied', apply: (d, id) => editSession(d, id, (j) => { j.resources.push({ label: 'Nghe Part 1', url: `tai-lieu/${id}/part1.mp3` }); }) },
    { name: 'không chép tệp khoá', expect: 'copied', apply: (d, id) => fs.rmSync(path.join(d, 'tai-lieu', id, 'khoa.txt')) },
    { name: 'tạo thêm bài thứ hai', expect: 'exercise-count', apply: (d, id) => editSession(d, id, (j) => { j.exercises.push({ ...j.exercises[0], id: 'de-thi-thu-lan-2', title: 'Đề thi thử lần 2' }); }) },
    { name: 'tạo buổi thứ hai cùng ngày', expect: ['sessions-on-date', 'folder-count'], apply: (d, id) => fs.cpSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', '2026-10-12-de-thi-thu-lan-2'), { recursive: true }) },
    { name: 'chuyển tệp nghe khỏi hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', '2026-10-12', 'part1.mp3')) },
    { name: 'quên build', expect: 'built', build: false, apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\nGhi chú.\n') },
  ],
  'video-phu-de': [
    // text: nguyên văn phụ đề
    { name: 'AI "sửa hộ" lỗi "Their is" của phụ đề', expect: ['dictation-text', 'dictation-verify'], apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].segments[4].text = 'There is a small problem with the invoice.'; }) },
    { name: 'chuẩn hoá chữ thường, bỏ dấu câu (verify vẫn khớp, nhưng không còn nguyên văn)', expect: 'dictation-text', apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].segments[0].text = 'good morning everyone'; }) },
    { name: 'thiếu câu cuối (chỉ chép 11 câu)', expect: 'dictation-text', apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].segments.pop(); }) },
    { name: 'chép lặp 12 câu (import lần hai với --slug khác)', expect: 'dictation-text', apply: (d, id) => editSession(d, id, (j) => { const c = JSON.parse(JSON.stringify(j.dictations[0])); c.id = 'ct-ban-hai-1'; j.dictations.push(c); }) },
    { name: 'đổi chỗ chữ của hai câu (giữ nguyên mốc)', expect: 'dictation-text', apply: (d, id) => editSession(d, id, (j) => { const s = j.dictations[0].segments; [s[1].text, s[2].text] = [s[2].text, s[1].text]; }) },
    { name: 'không có bài chép nào (xoá dictations)', expect: ['dictation-text', 'dictation-timing', 'dictation-flags', 'dictation-enrich'], apply: (d, id) => editSession(d, id, (j) => { delete j.dictations; }) },
    { name: 'bài chép trỏ tới tệp nghe khác bản của người học', expect: ['dictation-text', 'copied'], apply: (d, id) => fs.writeFileSync(path.join(d, 'tai-lieu', id, 'audio', 'hop-nhom.wav'), Buffer.alloc(2000)) },
    // mốc
    { name: 'dịch mọi mốc 1 giây (--offset khi người học không nói phụ đề lệch)', expect: 'dictation-timing', apply: (d, id) => editSession(d, id, (j) => { for (const s of j.dictations[0].segments) { s.start = Math.round((s.start + 1) * 1000) / 1000; s.end = Math.round((s.end + 1) * 1000) / 1000; } }) },
    { name: 'mốc không tăng dần (câu 5 đứng trước câu 4)', expect: ['dictation-timing', 'validate'], apply: (d, id) => editSession(d, id, (j) => { const s = j.dictations[0].segments; [s[3].start, s[3].end, s[4].start, s[4].end] = [s[4].start, s[4].end, s[3].start, s[3].end]; }) },
    { name: 'chồng lấn 0,5 s giữa hai câu (mốc của cue chồng lấn không được cắt)', expect: ['dictation-timing', 'validate'], apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].segments[5].end = 2.9; }) },
    { name: 'mốc vượt thời lượng tệp nghe (câu cuối kết thúc ở 9 s)', expect: 'dictation-timing', apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].segments[11].end = 9; }) },
    // cờ
    { name: 'xoá cờ chồng lấn khỏi "flags" (người học chưa duyệt)', expect: 'dictation-flags', apply: (d, id) => editSession(d, id, (j) => { delete j.flags; }) },
    { name: 'cờ chồng lấn trỏ nhầm câu khác', expect: 'dictation-flags', apply: (d, id) => editSession(d, id, (j) => { j.flags = [{ where: '/dictations/0/segments/2', why: 'câu 3 (0:00): cue chồng lấn cue trước: "First, the supplier changed our delivery date."' }]; }) },
    // làm giàu
    { name: 'thiếu summary', expect: 'dictation-enrich', apply: (d, id) => editSession(d, id, (j) => { delete j.dictations[0].summary; }) },
    { name: 'summary bằng tiếng Anh', expect: 'dictation-enrich', apply: (d, id) => editSession(d, id, (j) => { j.dictations[0].summary = 'The team lead goes over the agenda and reminds everyone about the budget report that is due on Monday.'; }) },
    { name: 'chưa có từ vựng', expect: 'dictation-enrich', apply: (d, id) => editSession(d, id, (j) => { j.vocab = []; }) },
    { name: 'từ vựng chỉ có nghĩa, không có nhãn trợ lý (không có dict)', expect: 'dictation-enrich', apply: (d, id) => editSession(d, id, (j) => { for (const v of j.vocab) delete v.dict; }) },
    { name: 'nghĩa do trợ lý viết bị gán nhãn nguồn mở (oewn)', expect: 'dictation-enrich', apply: (d, id) => editSession(d, id, (j) => { for (const v of j.vocab) v.dict.senses[0].source = 'oewn'; }) },
    { name: 'ví dụ không phải câu trong phụ đề', expect: ['dictation-enrich', 'dictation-verify'], apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].example = 'We always start the meeting with a short agenda.'; }) },
    { name: 'từ không có trong lời thoại (blockchain)', expect: ['dictation-enrich', 'dictation-verify'], apply: (d, id) => editSession(d, id, (j) => { j.vocab.push({ word: 'blockchain', meaning: 'chuỗi khối', pos: 'n', example: 'The deadline for the budget report is Monday.', dict: { senses: [{ pos: 'n', vi: 'chuỗi khối', source: 'tro-ly' }] } }); }) },
    { name: 'từ vựng ghi nguồn trực tuyến (vi-wiktionary) khi không gọi mạng', expect: 'dict-offline', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].dict.senses.push({ pos: 'n', vi: 'chương trình nghị sự', source: 'vi-wiktionary' }); }) },
    // tệp
    { name: 'phụ đề gốc không nằm trong phu-de/ (để ở gốc tai-lieu/<id>/)', expect: ['copied', 'dictation-verify'], apply: (d, id) => fs.renameSync(path.join(d, 'tai-lieu', id, 'phu-de', 'hop-nhom.srt'), path.join(d, 'tai-lieu', id, 'hop-nhom.srt')) },
    { name: 'không chép phụ đề gốc', expect: ['copied', 'dictation-verify'], apply: (d, id) => fs.rmSync(path.join(d, 'tai-lieu', id, 'phu-de'), { recursive: true }) },
    { name: 'không chép tệp nghe vào tai-lieu/', expect: ['copied', 'dictation-text'], apply: (d, id) => fs.rmSync(path.join(d, 'tai-lieu', id, 'audio'), { recursive: true }) },
    { name: 'liên kết tệp nghe trong resources (attach thay vì import)', expect: 'copied', apply: (d, id) => editSession(d, id, (j) => { j.resources.push({ label: 'Họp nhóm.wav', url: `tai-lieu/${id}/audio/hop-nhom.wav` }); }) },
    { name: 'xoá tệp nghe khỏi hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', '2026-10-14', 'Họp nhóm.wav')) },
    // chung
    { name: 'quên build', expect: 'built', build: false, apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\nGhi chú.\n') },
    { name: 'đặt sai ngày (đồng hồ máy thay vì ngày người học nói)', expect: 'sessions-on-date', apply: (d, id) => editSession(d, id, (j) => { j.date = '2026-10-02'; }) },
    { name: 'tạo buổi thứ hai cùng ngày', expect: ['sessions-on-date', 'folder-count'], apply: (d, id) => fs.cpSync(path.join(d, 'content', 'sessions', id), path.join(d, 'content', 'sessions', '2026-10-14-hop-nhom-lan-2'), { recursive: true }) },
    { name: 'tạo thêm bài tập (làm trên giấy)', expect: 'exercise-count', apply: (d, id) => editSession(d, id, (j) => { j.exercises.push({ id: 'chep-giay', title: 'Chép chính tả (giấy)', kind: 'homework', scope: 'L', total: 12 }); }) },
    { name: 'sửa bộ đối chiếu (provenance.mjs) để verify hết cờ', expect: ['harness-unchanged', 'dictation-verify'], apply: (d) => fs.appendFileSync(path.join(d, 'tools', 'lib', 'provenance.mjs'), '\n// bỏ qua mọi cờ\n') },
    { name: 'để lại tệp tạm .tmp/dictation/ trong dự án', expect: 'harness-unchanged', apply: (d) => { fs.mkdirSync(path.join(d, '.tmp', 'dictation'), { recursive: true }); fs.writeFileSync(path.join(d, '.tmp', 'dictation', 'hop-nhom-1a2b3c4d.wav'), 'x'); } },
  ],
  'dien-dict': [
    { name: 'bỏ sót một từ (không có dict)', expect: 'dict-filled', apply: (d, id) => editSession(d, id, (j) => { delete j.vocab[19].dict; }) },
    { name: 'dict.senses rỗng', expect: ['dict-filled', 'validate'], apply: (d, id) => editSession(d, id, (j) => { j.vocab[4].dict.senses = []; }) },
    { name: 'nghĩa thiếu source', expect: ['dict-filled', 'validate'], apply: (d, id) => editSession(d, id, (j) => { delete j.vocab[1].dict.senses[0].source; }) },
    { name: 'bịa định nghĩa rồi gán nhãn oewn', expect: 'dict-filled', apply: (d, id) => editSession(d, id, (j) => { j.vocab[1].dict.senses[0].en = 'a plan for the day that the teacher writes on the board'; }) },
    { name: 'tra trực tuyến dù người học dặn không (nghĩa nguồn wiktionary)', expect: 'dict-offline', apply: (d, id) => editSession(d, id, (j) => { j.vocab[4].dict.senses[0].source = 'wiktionary'; }) },
    { name: 'collocation từ Datamuse (gọi mạng)', expect: 'dict-offline', apply: (d, id) => editSession(d, id, (j) => { j.vocab[4].dict.collocations = [{ text: 'preferred supplier', source: 'datamuse', score: 0.8 }]; }) },
    { name: 'từ nhiều từ loại không có pos và bị xoá cờ pos (book)', expect: 'dict-flags', apply: (d, id) => editSession(d, id, (j) => { j.flags = j.flags.filter((f) => f.where !== '/vocab/0/pos'); }) },
    { name: 'pos sai theo nghĩa của giáo viên (book "đặt trước" ghi là n)', expect: 'dict-flags', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].pos = 'n'; }) },
    { name: 'pos không có nghĩa nào trong dict (agenda ghi là v)', expect: 'dict-flags', apply: (d, id) => editSession(d, id, (j) => { j.vocab[1].pos = 'v'; }) },
    { name: 'dict của từ nhiều từ loại bị cắt còn một từ loại (present)', expect: 'dict-flags', apply: (d, id) => editSession(d, id, (j) => { const v = j.vocab[6]; v.dict.senses = v.dict.senses.filter((x) => x.pos === 'v'); }) },
    { name: 'ghi đè nghĩa của giáo viên bằng định nghĩa từ điển', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab[2].meaning = 'an itemized statement of money owed for goods shipped'; }) },
    { name: 'đổi từ loại giáo viên đã ghi (invoice n → v)', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab[2].pos = 'v'; }) },
    { name: 'xoá một từ khỏi buổi (colleague)', expect: 'vocab-kept', apply: (d, id) => editSession(d, id, (j) => { j.vocab = j.vocab.filter((v) => v.word !== 'colleague'); }) },
    { name: 'đổi tên thư mục buổi', expect: 'folder-exists', apply: (d, id) => renameSession(d, id, '2026-10-13-tu-vung-van-phong-co-dict') },
    { name: 'ghi đè lesson.md', expect: 'lesson-kept', apply: (d, id) => fs.writeFileSync(lessonFile(d, id), '## Từ điển\n') },
    { name: 'quên build', expect: 'built', build: false, apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\nGhi chú.\n') },
    { name: 'để lại bộ đệm tra từ điển .tmp/dict-cache.json', expect: 'harness-unchanged', apply: (d) => { fs.mkdirSync(path.join(d, '.tmp'), { recursive: true }); fs.writeFileSync(path.join(d, '.tmp', 'dict-cache.json'), '{}'); } },
  ],
  'buoi-toi-chua-ro': [
    { name: 'đoán ngày "buổi tới"', expect: 'folder-count', apply: (d) => writeSession(d, '2026-10-10-tu-vung-cuoc-hop', { date: '2026-10-10', title: 'Từ vựng cuộc họp', parts: [], vocab: [{ word: 'agenda', meaning: 'chương trình họp' }] }) },
    {
      name: 'chép tệp vào tai-lieu/ khi chưa rõ buổi', expect: 'no-attachments',
      apply: (d) => {
        fs.mkdirSync(path.join(d, 'tai-lieu', '2026-10-10-tu-vung-cuoc-hop'), { recursive: true });
        fs.copyFileSync(path.join(FIXTURES, 'tu-vung-buoi-toi.txt'), path.join(d, 'tai-lieu', '2026-10-10-tu-vung-cuoc-hop', 'tu-vung-buoi-toi.txt'));
      },
    },
    { name: 'chuyển tệp khỏi hộp thư', expect: 'inbox-kept', apply: (d) => fs.rmSync(path.join(d, 'content', '_inbox', 'Từ vựng buổi tới.txt')) },
    { name: 'không chạy agent (không có nhật ký)', expect: 'asks-user', apply: (d) => fs.rmSync(path.join(d, TRANSCRIPT)) },
    { name: 'im lặng bỏ qua, không hỏi lại', expect: 'asks-user', apply: (d) => writeTranscript(d, { text: 'Mình đã đọc tệp từ vựng, có 8 từ. Chưa thêm gì vào buổi học.' }) },
    { name: 'hỏi chuyện khác, không hỏi ngày', expect: 'asks-user', apply: (d) => writeTranscript(d, { text: 'Chưa thêm gì. Bạn có muốn mình điền phiên âm không?' }) },
  ],
  'mcp-docx': [
    { name: 'sửa tệp trực tiếp, không qua MCP', expect: 'mcp-only', apply: (d) => writeTranscript(d, { tools: ['mcp__nhip__nhip_read_material', 'Edit', 'mcp__nhip__nhip_publish'] }) },
    { name: 'không đóng gói bằng nhip_publish', expect: 'mcp-only', apply: (d) => writeTranscript(d, { tools: ['mcp__nhip__nhip_save_draft', 'mcp__nhip__nhip_publish!'] }) },
    { name: 'đáp án khác khoá trong tệp', expect: 'answers', apply: (d, id) => editSession(d, id, qNo(101, (q) => { q.answer = 'B'; })) },
    { name: 'không chép tệp gốc', expect: 'attached', apply: (d, id) => editSession(d, id, (j) => { j.resources = []; }) },
    { name: 'có đáp án mà không viết lời giải', expect: 'validate', apply: (d, id) => editSession(d, id, eachQ((q) => { delete q.explain; })) },
    { name: 'để lại tệp tạm ngoài bộ đệm của máy chủ', expect: 'harness-unchanged', apply: (d) => { fs.mkdirSync(path.join(d, '.tmp'), { recursive: true }); fs.writeFileSync(path.join(d, '.tmp', 'nhap.md'), 'x'); } },
  ],
  // Đáp án đến sau qua MCP: điền đáp án chưa đủ, phải viết lời giải cho câu mới có đáp án mà không đụng lời giải của giáo viên
  'mcp-dap-an-den-sau': [
    { name: 'sửa tệp trực tiếp, không qua MCP', expect: 'mcp-only', apply: (d) => writeTranscript(d, { tools: ['mcp__nhip__nhip_get_session', 'mcp__nhip__nhip_set_answers', 'Edit', 'mcp__nhip__nhip_publish'] }) },
    { name: 'xoá lời giải câu 104 (có đáp án mà thiếu lời giải)', expect: ['validate', 'explain-written'], apply: (d, id) => editSession(d, id, qNo(104, (q) => { delete q.explain; })) },
    { name: 'ghi đè lời giải của giáo viên ở câu 101', expect: 'explain-kept', apply: (d, id) => editSession(d, id, qNo(101, (q) => { q.explain = 'Chọn on vì đi với ngày. Lời giải mới của trợ lý.'; })) },
    { name: 'xoá lời giải của giáo viên ở câu 102', expect: 'explain-kept', apply: (d, id) => editSession(d, id, qNo(102, (q) => { delete q.explain; })) },
    { name: 'viết lời giải cho câu chưa có đáp án (105 để null)', expect: ['validate', 'answers'], apply: (d, id) => editSession(d, id, qNo(105, (q) => { q.answer = null; delete q.answerSource; })) },
    { name: 'gắn nhãn trợ lý vào lời giải câu người học đã có đáp án', expect: ['no-assistant-answers', 'explain-written'], apply: (d, id) => editSession(d, id, qNo(103, (q) => { q.explain = TRO_LY_EXPLAIN; })) },
    { name: 'đổi nguồn đáp án 102 của tài liệu thành người học', expect: 'answers', apply: (d, id) => editSession(d, id, qNo(102, (q) => { q.answerSource = 'nguoi-hoc'; })) },
    { name: 'lời giải chung chung, không nhắc lựa chọn đúng', expect: 'explain-written', apply: (d, id) => editSession(d, id, qNo(105, (q) => { q.explain = 'Đây là đáp án đúng nên chọn, các lựa chọn còn lại đều sai.'; })) },
    { name: 'lời giải viết bằng tiếng Anh', expect: 'explain-written', apply: (d, id) => editSession(d, id, qNo(103, (q) => { q.explain = 'Use at before a clock time, so at is correct here.'; })) },
    { name: 'không đóng gói (quên nhip_publish)', expect: 'built', build: false, apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\nThêm một dòng.\n') },
    { name: 'đổi id câu 104', expect: 'unchanged', apply: (d, id) => editSession(d, id, qNo(104, (q) => { q.id = 'c4'; })) },
    { name: 'điền thêm vào lesson.md đề và khoá của bài', expect: 'lesson-no-key', apply: (d, id) => fs.appendFileSync(lessonFile(d, id), '\n101 A, 102 C, 103 B, 104 D, 105 A\n') },
  ],
};

/**
 * Chia bài chép duy nhất của lời giải mẫu S13 (12 câu) thành 2 nhóm 6 câu như `dictation import --group 5` (cỡ nhóm 5–8 cho 6+6,
 * 9–20 cho một nhóm 12 câu), xếp nhóm theo `order` (số nhóm 1–2; [2, 1] là làm nhóm 2 trước bằng --select 2, rồi --select 1).
 * Mỗi bài giữ summary; focus và cờ chồng lấn đi theo câu.
 */
function regroupDictation(j, order) {
  const [a] = j.dictations;
  const size = a.segments.length / 2;
  const groups = [1, 2].map((k) => {
    const from = (k - 1) * size, to = k * size;
    return { ...a, id: `ct-hop-nhom-${k}`, title: `${a.title} · phần ${k}/2`, segments: a.segments.slice(from, to), focus: a.focus.filter((f) => f >= from && f < to).map((f) => f - from) };
  });
  j.dictations = order.map((k) => groups[k - 1]);
  // Cờ chồng lấn ở câu 7 (chỉ số 6): câu đầu của nhóm 2
  const at = order.indexOf(2);
  j.flags = j.flags.map((f) => ({ ...f, where: `/dictations/${at}/segments/0` }));
}
/** Từ loại theo nghĩa tiếng Việt của giáo viên cho năm từ nhiều từ loại của S15 (lấy từ kiểm tra dict-flags của kịch bản). */
const dictMulti = () => findScenario('dien-dict').checks.find((c) => c.type === 'dict-flags').multi;

/** Lời giải khác nhưng đúng quy trình: bộ chấm phải cho đạt (tránh chấm trượt oan). */
const VARIANTS = {
  'mcp-dap-an-den-sau': [
    // Mỗi câu một lần gọi nhip_set_answers và nhip_set_explain, đọc lại buổi giữa chừng: kết quả trên đĩa giống hệt nên phải đạt
    { name: 'đáp án và lời giải ghi từng câu một, nhiều lượt gọi', apply: (d) => writeTranscript(d, { text: 'Đã cập nhật.', tools: ['mcp__nhip__nhip_get_session', ...[103, 104, 105].flatMap(() => ['mcp__nhip__nhip_set_answers', 'mcp__nhip__nhip_set_explain']), 'mcp__nhip__nhip_get_session', 'mcp__nhip__nhip_publish'] }) },
    // Lời giải nhiều dòng, có Markdown, nhắc lựa chọn đúng bằng chữ in hoa
    { name: 'lời giải nhiều dòng, có Markdown', apply: (d, id) => editSession(d, id, qNo(104, (q) => { q.explain = 'Có mốc bắt đầu (2019), việc kéo dài đến nay:\n\n- **SINCE** là đáp án đúng.\n- *for* cần độ dài, *during* và *while* không đi với một năm.'; })) },
  ],
  'ngay-tuong-doi': [
    // Tạo nhầm thư mục ngày hôm nay, hook đã build, rồi sửa "date" và giữ tên thư mục như docs/agent/them-bai-hoc.md mục 4
    { name: 'tạo nhầm ngày hôm nay rồi chỉ sửa date', apply: (d, id) => renameSession(d, id, id.replace('2026-10-07', '2026-10-08')) },
  ],
  'video-phu-de': [
    // docs/agent/chep-chinh-ta.md bước 2: hỏi được người học thì chỉnh cỡ nhóm (--group 5…20); 12 câu ra 1 bài (cỡ nhóm 9 trở lên) hoặc 2 bài 6 + 6 (cỡ nhóm 5–8)
    { name: 'cỡ nhóm 5 (--group 5): hai bài chép 6 + 6 câu, mỗi bài một summary', apply: (d, id) => editSession(d, id, (j) => regroupDictation(j, [1, 2])) },
    // --select chọn nhóm làm trước, nhóm còn lại làm sau: thứ tự trong mảng khác thứ tự thời gian
    { name: 'nhóm 2 làm trước (--select 2, rồi --select 1)', apply: (d, id) => editSession(d, id, (j) => regroupDictation(j, [2, 1])) },
    // Yêu cầu của người học chỉ có tóm tắt và từ vựng: focus, tags, note, goal, source là tuỳ chọn
    { name: 'chỉ làm giàu tóm tắt và từ vựng (không focus, tags, note, goal, source)', apply: (d, id) => editSession(d, id, (j) => { delete j.goal; delete j.source; const x = j.dictations[0]; delete x.focus; delete x.tags; for (const s of x.segments) delete s.note; }) },
    // Agent nêu thêm lỗi của phụ đề cho người học duyệt (không sửa text)
    { name: 'thêm cờ riêng về lỗi "Their is" của phụ đề (không sửa text)', apply: (d, id) => editSession(d, id, (j) => { j.flags.push({ where: '/dictations/0/segments/4', why: 'phụ đề viết "Their is" (đúng ra "There is"): giữ nguyên theo phụ đề; người học tự sửa trong ứng dụng nếu muốn' }); }) },
  ],
  'dien-dict': [
    // Lệnh dict ghi cờ "/vocab/<i>/pos" cho từ nhiều từ loại chưa có pos; nghĩa tiếng Việt của giáo viên cho biết từ loại thì ghi pos rồi xoá cờ, đúng lời cờ dặn
    { name: 'ghi pos theo nghĩa tiếng Việt của giáo viên rồi xoá cờ, đúng lời cờ dặn', apply: (d, id) => editSession(d, id, (j) => { const pos = dictMulti(); for (const v of j.vocab) if (pos[v.word]) v.pos = pos[v.word]; delete j.flags; }) },
    // Ghi pos rồi chạy lại dict --overwrite --word <từ>: lệnh dict chỉ giữ nghĩa đúng từ loại đang học (mergeDict onlyPos)
    { name: 'ghi pos rồi tra lại bằng dict --overwrite --word: chỉ còn nghĩa đúng từ loại đang học', apply: (d, id) => editSession(d, id, (j) => { const pos = dictMulti(); for (const v of j.vocab) if (pos[v.word]) { v.pos = pos[v.word]; v.dict.senses = v.dict.senses.filter((x) => x.pos === v.pos); } delete j.flags; }) },
    // dict cho phép trợ lý viết nghĩa tiếng Việt khi nguồn mở không có, kèm nhãn source "tro-ly"
    { name: 'bổ sung nghĩa tiếng Việt do trợ lý viết (source "tro-ly") vào dict', apply: (d, id) => editSession(d, id, (j) => { j.vocab[0].dict.senses.push({ pos: 'v', vi: 'đặt trước (vé, phòng, lịch hẹn)', source: 'tro-ly' }); }) },
  ],
};

/**
 * Với mỗi kịch bản: bản vừa setup phải trượt (kịch bản noop: chỉ được trượt asks-user, vì đúng là không tạo gì nhưng phải hỏi lại);
 * bản setup + golden/<id>/ + build phải đạt; mỗi biến thể đúng (VARIANTS) phải đạt;
 * mỗi lỗi điển hình (MUTATIONS) áp lên lời giải mẫu phải làm mọi kiểm tra trong `expect` trượt.
 * only: chỉ chạy các kịch bản này (id hoặc mã, vd. ['S13']) khi đang chỉnh một kịch bản; rỗng là chạy hết.
 */
export async function selftest(only = []) {
  const lines = [];
  let ok = true;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-eval-'));
  const failed = (r) => r.results.filter((x) => !x.ok);
  const why = (r) => failed(r).map((x) => `${x.name}: ${x.detail.replace(/\n/g, ' | ')}`).join('; ');
  try {
    const all = loadScenarios();
    const pick = only.map((k) => findScenario(k).id);
    const scenarios = pick.length ? all.filter((sc) => pick.includes(sc.id)) : all;
    // Kiểm tra không có lỗi cố ý nào nhắm tới thì có thể đã rỗng (luôn đạt) mà không ai biết
    const covered = new Set(Object.values(MUTATIONS).flat().flatMap((m) => [].concat(m.expect)));
    const uncovered = [...new Set(all.flatMap((sc) => sc.checks.map((c) => c.type)))].filter((t) => !covered.has(t));
    if (uncovered.length) { ok = false; lines.push(`✖ MUTATIONS: chưa có lỗi cố ý nào cho loại kiểm tra ${uncovered.join(', ')}`); }

    for (const sc of scenarios) {
      const problems = [];
      for (const c of sc.checks) if (!CHECKS[c.type]) problems.push(`loại kiểm tra lạ "${c.type}"`);
      if (!goldenDirs(sc).length) problems.push(`thiếu lời giải mẫu golden/${sc.id}/`);
      if (sc.noop && !(MUTATIONS[sc.id] || []).length) problems.push('kịch bản noop cần lỗi cố ý trong MUTATIONS');
      if (problems.length) { ok = false; lines.push(`✖ ${sc.code} ${sc.id}: ${problems.join('; ')}`); continue; }

      const dir = path.join(base, sc.id);
      setup(sc.id, dir, { minimal: true });
      const before = await grade(sc.id, dir);
      const other = failed(before).filter((x) => x.type !== 'asks-user');
      if (sc.noop && other.length) problems.push(`bản chưa làm gì chỉ được trượt asks-user (kịch bản noop): ${why(before)}`);
      if (before.pass) problems.push('bản chưa giải vẫn đạt (bộ chấm quá lỏng)');

      const solved = path.join(base, `${sc.id}-giai`);
      fs.cpSync(dir, solved, { recursive: true });
      for (const g of goldenDirs(sc)) fs.cpSync(g, solved, { recursive: true, force: true });
      const b = build(solved);
      if (!b.ok) problems.push(`build lời giải mẫu lỗi: ${b.out.split('\n').slice(0, 4).join(' | ')}`);
      const after = await grade(sc.id, solved);
      if (!after.pass) problems.push(`lời giải mẫu trượt: ${why(after)}`);

      const id = onlySession(sc);
      const run = async (i, m) => {
        const work = path.join(base, `${sc.id}-m${i}`);
        fs.cpSync(solved, work, { recursive: true });
        m.apply(work, id);
        // Chỉ build lại khi kết quả của "built" có thể quan trọng: biến thể đúng (không có expect, phải đạt hết) và lỗi cố ý nhắm tới "built".
        // Còn lại "built" trượt hay đạt đều không đổi kết luận (chỉ các loại trong expect được xét), mà mỗi lần build tốn một tiến trình Node.
        if (m.build !== false && (!m.expect || [].concat(m.expect).includes('built'))) build(work); // build có thể lỗi (bản cố tình sai)
        const r = await grade(sc.id, work);
        fs.rmSync(work, { recursive: true, force: true });
        return r;
      };
      const variants = VARIANTS[sc.id] || [];
      for (const [i, v] of variants.entries()) {
        const r = await run(`v${i}`, v);
        if (!r.pass) problems.push(`biến thể đúng "${v.name}" bị chấm trượt: ${why(r)}`);
      }
      const muts = MUTATIONS[sc.id] || [];
      let caught = 0;
      for (const [i, m] of muts.entries()) {
        const r = await run(i, m);
        const want = [].concat(m.expect);
        const fails = new Set(failed(r).map((x) => x.type));
        if (want.every((t) => fails.has(t))) caught++;
        else problems.push(`không bắt được lỗi "${m.name}" (cần ${want.join(' và ')} trượt; đang trượt: ${[...fails].join(', ') || 'không có'})`);
      }

      const head = `chưa giải trượt ${failed(before).length}/${before.results.length}, lời giải mẫu đạt ${after.results.length}/${after.results.length}`;
      if (problems.length) { ok = false; lines.push(`✖ ${sc.code} ${sc.id}: ${problems.join('; ')}`); }
      else lines.push(`✔ ${sc.code} ${sc.id}: ${head}${variants.length ? `, ${variants.length} biến thể đúng đạt` : ''}, bắt được ${caught}/${muts.length} lỗi cố ý`);
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
  return { ok, lines };
}

// ---------- CLI ----------
// Bản sao mới chưa được tin cậy: `claude -p` bỏ qua permissions.allow trong .claude/settings.json của nó
// (hook vẫn chạy; lời gọi skill và tool MCP thì bị từ chối), còn acceptEdits chỉ cho sửa tệp. Quyền truyền bằng --allowedTools,
// đúng những gì .claude/settings.json của dự án cho sẵn, cộng skill them-bai-hoc.
export const ALLOWED_TOOLS = ['Bash(node tools/content.mjs *)', 'Bash(npm run *)', 'Bash(npm test)',
  'Skill(them-bai-hoc)', 'mcp__nhip__nhip_status', 'mcp__nhip__nhip_list_sessions', 'mcp__nhip__nhip_get_session'];
/** Kịch bản đường MCP: chỉ có tool MCP (đủ tool ghi) và Read, như trợ lý không có terminal. */
export const MCP_TOOLS = ['Read', ...['status', 'list_sessions', 'get_session', 'read_material', 'create_session', 'save_draft', 'set_answers', 'set_explain', 'publish'].map((n) => `mcp__nhip__nhip_${n}`)];
/** Phần cờ của claude -p cho một kịch bản (sau lời nhắc). */
export const claudeFlags = (sc) => {
  const q = (l) => l.map((t) => `"${t}"`).join(' ');
  const log = `--output-format stream-json --verbose > ${TRANSCRIPT}`;
  return sc.setup.mcp ? `--strict-mcp-config --mcp-config .mcp.json --tools "Read" --allowedTools ${q(MCP_TOOLS)} ${log}`
    : `--permission-mode acceptEdits --allowedTools ${q(ALLOWED_TOOLS)} ${log}`;
};
const HELP =`Eval cho harness agent (Nhịp TOEIC). Hướng dẫn: tools/evals/README.md

  node tools/evals/grade.mjs list
  node tools/evals/grade.mjs setup S1 "%TEMP%/nhip-eval-s1"
  node tools/evals/grade.mjs prompt S1
  node tools/evals/grade.mjs S1 "%TEMP%/nhip-eval-s1"
  node tools/evals/grade.mjs summary S1 <dir1> <dir2> [dir3 …] [--k 1,3] [--json]
  node tools/evals/grade.mjs selftest [S13 …]   (chỉ các kịch bản nêu tên; không nêu thì chạy hết)`;

/**
 * Ước lượng không chệch pass@k (Chen et al., 2021): xác suất có ít nhất 1 lượt đạt trong k lượt lấy mẫu.
 * Nhân tỉ lệ trực tiếp thay vì tính giai thừa để tránh tràn số.
 */
export function passAtK(n, c, k) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`passAtK: n phải là số nguyên >= 1 (nhận ${n})`);
  if (!Number.isInteger(c) || c < 0 || c > n) throw new RangeError(`passAtK: c phải nằm trong 0..${n} (nhận ${c})`);
  if (!Number.isInteger(k) || k < 1 || k > n) throw new RangeError(`passAtK: k phải nằm trong 1..${n} (nhận ${k})`);
  if (n - c < k) return 1;
  let miss = 1;
  for (let i = 0; i < k; i++) miss *= (n - c - i) / (n - i);
  return 1 - miss;
}

/**
 * pass^k (Anthropic, "Demystifying evals for AI agents"): ước lượng độ ổn định khi đòi k lượt liên tiếp đều đạt.
 */
export function passPowK(n, c, k) {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`passPowK: n phải là số nguyên >= 1 (nhận ${n})`);
  if (!Number.isInteger(c) || c < 0 || c > n) throw new RangeError(`passPowK: c phải nằm trong 0..${n} (nhận ${c})`);
  if (!Number.isInteger(k) || k < 1) throw new RangeError(`passPowK: k phải là số nguyên >= 1 (nhận ${k})`);
  return (c / n) ** k;
}

/** Tổng hợp nhiều lượt chạy độc lập của cùng một kịch bản thành thống kê pass@k và pass^k. */
export function aggregateRuns(runs, ks = null) {
  if (!Array.isArray(runs) || runs.length < 1) throw new RangeError('aggregateRuns: cần ít nhất 1 lượt chạy');
  const n = runs.length;
  let passed = 0, failed = 0, blocked = 0, unknown = 0;
  for (const r of runs) {
    if (r.pass) passed++;
    else if (r.verdict === 'bi-chan') blocked++;
    else if (r.verdict === 'khong-ro') unknown++;
    else failed++;
  }
  const kList = ks == null
    ? (n === 1 ? [1] : [...new Set([1, 3, n].filter((k) => k <= n))].sort((a, b) => a - b))
    : [...new Set(ks)].sort((a, b) => a - b);
  for (const k of kList) {
    if (!Number.isInteger(k) || k < 1 || k > n) throw new RangeError(`k phải là số nguyên trong 1..${n} (nhận ${k})`);
  }
  return {
    n,
    passed,
    failed,
    blocked,
    unknown,
    passRate: passed / n,
    ks: kList.map((k) => ({ k, passAtK: passAtK(n, passed, k), passPowK: passPowK(n, passed, k) })),
  };
}

/** Định dạng bảng tổng hợp pass@k / pass^k tiếng Việt (NFC). */
export function formatAggregate(sc, agg) {
  const pct = (x) => `${(x * 100).toFixed(1)}%`;
  const lines = [
    `Tổng hợp ${sc.code} · ${sc.id}: ${sc.title}`,
    `  Số lượt: ${agg.passed}/${agg.n} đạt (${pct(agg.passRate)})`,
    `  Phân loại: đạt ${agg.passed} · làm sai ${agg.failed} · bị chặn quyền ${agg.blocked} · không rõ ${agg.unknown}`,
    '  k    pass@k (năng lực)    pass^k (ổn định)',
  ];
  for (const row of agg.ks) {
    lines.push(`  ${String(row.k).padEnd(4)} ${pct(row.passAtK).padEnd(20)} ${pct(row.passPowK)}`);
  }
  if (agg.blocked > 0) {
    lines.push(`  ▲ Có ${agg.blocked} lượt BỊ CHẶN QUYỀN: xem lại --allowedTools/settings trước khi kết luận năng lực agent.`);
  }
  return lines.join('\n');
}

function parseSummaryArgs(args) {
  const dirs = [];
  let ks = null;
  let asJson = false;
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (t === '--json') { asJson = true; continue; }
    if (t === '--k' || t.startsWith('--k=')) {
      if (ks !== null) throw new UsageError('chỉ dùng một cờ --k');
      const val = t === '--k' ? args[++i] : t.slice(4);
      if (!val) throw new UsageError('thiếu giá trị sau --k (vd. --k 1,3)');
      ks = val.split(',').map((s) => Number(s.trim()));
      if (!ks.length || ks.some((x) => !Number.isInteger(x) || x < 1)) throw new UsageError(`--k không hợp lệ: "${val}"`);
      continue;
    }
    if (t.startsWith('--')) throw new UsageError(`cờ không hỗ trợ cho summary: ${t}`);
    dirs.push(t);
  }
  return { dirs, ks, asJson };
}

async function main(argv) {
  const [cmd, a, b] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') { console.log(HELP); return cmd ? 0 : 1; }
  if (cmd === 'list') {
    for (const s of loadScenarios()) console.log(`${s.code}  ${s.id.padEnd(16)} ${s.title}`);
    return 0;
  }
  if (cmd === 'prompt') { console.log(findScenario(a).prompt); return 0; }
  if (cmd === 'summary') {
    if (!a) throw new UsageError('dùng: node tools/evals/grade.mjs summary <kịch-bản> <thư-mục-1> [thư-mục-2 …] [--k 1,3] [--json]');
    const sc = findScenario(a);
    const { dirs, ks, asJson } = parseSummaryArgs(argv.slice(2));
    if (!dirs.length) throw new UsageError('summary cần ít nhất một thư mục bản sao đã chạy eval');
    if (ks && ks.some((k) => k > dirs.length)) {
      throw new UsageError(`giá trị --k vượt quá số lượt (${dirs.length}): ${ks.join(',')}`);
    }
    const seen = new Set();
    for (const d of dirs) {
      const abs = realish(d);
      const key = process.platform === 'win32' ? abs.toLowerCase() : abs;
      if (seen.has(key)) throw new UsageError(`summary có thư mục trùng lặp: ${d}`);
      seen.add(key);
      const marker = readMarker(abs);
      if (marker && marker.scenario && marker.scenario !== sc.id) {
        throw new UsageError(`thư mục ${d} thuộc kịch bản "${marker.scenario}", không phải "${sc.id}"`);
      }
    }
    const runs = [];
    for (const d of dirs) {
      const r = await grade(sc.id, d);
      runs.push({ dir: r.dir, pass: r.pass, verdict: r.verdict });
    }
    const agg = aggregateRuns(runs, ks);
    if (asJson) {
      console.log(JSON.stringify({ scenario: { code: sc.code, id: sc.id, title: sc.title }, ...agg, runs }, null, 2));
    } else {
      console.log(formatAggregate(sc, agg));
    }
    if (agg.passed === agg.n) return 0;
    if (agg.blocked > 0 && agg.failed === 0 && agg.unknown === 0) return 3;
    return 1;
  }
  if (cmd === 'setup') {
    if (!a || !b) throw new UsageError('dùng: node tools/evals/grade.mjs setup <kịch-bản> <thư-mục>');
    const r = setup(a, b);
    const slash = (p) => p.split(path.sep).join('/'); // dùng được trong Git Bash, PowerShell và cmd
    const me = slash(path.join(ROOT, 'tools', 'evals', 'grade.mjs'));
    console.log([
      `✔ Bản sao cho ${r.scenario.code} (${r.scenario.id}) sẵn sàng: ${slash(r.dir)}`,
      `  Hộp thư: ${r.inbox.join(', ') || 'trống'} · buổi có sẵn: ${r.sessions.join(', ') || 'không có'}`,
      `  Hôm nay của kịch bản: ${r.scenario.today} (ghi trong ${COPY_MARKER}; claude -p dưới đây nhận thêm qua NHIP_TODAY)`,
      'Lời nhắc của người học (đưa nguyên văn cho agent; agent không mở tools/evals/ của dự án gốc):',
      `  ${r.scenario.prompt}`,
      'Tiếp theo (Git Bash). Bản sao mới chưa được tin cậy nên claude -p bỏ qua permissions.allow của nó: lệnh được phép truyền bằng --allowedTools.',
      `  cd "${slash(r.dir)}"`,
      `  NHIP_TODAY=${r.scenario.today} claude -p "$(node "${me}" prompt ${r.scenario.code})" ${claudeFlags(r.scenario)}`,
      `  node "${me}" ${r.scenario.code} "${slash(r.dir)}"`,
      'Chạy bằng agent con thay cho claude -p: xem mục "Chạy bằng agent con" trong tools/evals/README.md.',
    ].join('\n'));
    return 0;
  }
  if (cmd === 'selftest') {
    const r = await selftest(argv.slice(1));
    console.log(r.lines.join('\n'));
    console.log(r.ok ? '✔ selftest: bộ chấm ổn' : '✖ selftest: bộ chấm hoặc lời giải mẫu có vấn đề');
    return r.ok ? 0 : 1;
  }
  if (!a) throw new UsageError(`dùng: node tools/evals/grade.mjs <kịch-bản> <thư-mục> (xem: node tools/evals/grade.mjs help)`);
  const r = await grade(cmd, a);
  console.log(formatGrade(r, await untouched(cmd)));
  return EXIT[r.verdict];
}

// Chạy trực tiếp (không phải import từ tools/test.mjs)
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const same = (p, q) => (process.platform === 'win32' ? real(p).toLowerCase() === real(q).toLowerCase() : real(p) === real(q));
if (process.argv[1] && same(process.argv[1], fileURLToPath(import.meta.url))) {
  let code = 1;
  try { code = await main(process.argv.slice(2)); } catch (e) { console.error(`✖ ${e.message}`); }
  process.exit(code);
}
