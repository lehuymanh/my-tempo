/**
 * Cảm biến tự động chống lệch giữa Spec sống (Normative) và mã nguồn/dữ liệu thật.
 * Bảo đảm liên kết & neo #anchor không gãy, số liệu README khớp NOTICE, đủ mục lục ADR/agent,
 * hợp đồng /api/* khớp hai chiều (method, path) với server.mjs (kể cả route động mới),
 * và js/core không gọi ngược js/domain ngoài 3 ngoại lệ đã biết.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collect } from '../package.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normNum = (s) => String(s).replace(/\./g, '');

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'typeof', 'void', 'delete',
  'in', 'instanceof', 'new', 'yield', 'await', 'of', 'else', 'do',
]);

/**
 * Quét JS nhẹ, trả về { code, masked } có cùng độ dài 1-1:
 * - code: đã bỏ comment khối & dòng, giữ nguyên chuỗi/template/regex.
 * - masked: ngoài bỏ comment, thay ruột chuỗi/template-text/regex bằng dấu cách
 *   để đếm ngoặc {} an toàn (chống regex chứa ', ", {, }).
 * Giới hạn đã biết (không ảnh hưởng mã hiện tại): regex ngay sau `if (...)` hoặc `}`,
 * phép chia sau thuộc tính `x.of / 2`, và `i++ / 2` có comment dòng phía sau.
 */
function scanJs(src, label = 'source') {
  let code = '';
  let masked = '';
  let i = 0;
  let q = ''; // '' | "'" | '"' | '`'
  const tplBraces = []; // độ sâu '{' của từng ${...} đang mở
  let inRegex = false;
  let inCharClass = false;
  let lastWord = '';
  let lastSig = '';
  const exprStart = () => !lastSig || '([{:;,?=!&|^~+-*%<>'.includes(lastSig) || REGEX_PREV_KEYWORDS.has(lastWord);
  const pushBoth = (s) => { code += s; masked += s; };
  const pushMask = (s) => { code += s; masked += s.replace(/[^\r\n]/g, ' '); };

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (q) {
      if (ch === '\\' && i + 1 < src.length) {
        pushMask(ch + next);
        i += 2;
        continue;
      }
      if (q === '`' && ch === '$' && next === '{') {
        pushBoth('${');
        tplBraces.push(1);
        q = '';
        lastSig = '{';
        lastWord = '';
        i += 2;
        continue;
      }
      if (ch === q) {
        pushBoth(ch);
        q = '';
        lastSig = 's';
        lastWord = '';
        i++;
        continue;
      }
      pushMask(ch);
      i++;
      continue;
    }
    if (inRegex) {
      if (ch === '\\' && i + 1 < src.length) {
        pushMask(ch + next);
        i += 2;
        continue;
      }
      if (ch === '[') { inCharClass = true; pushMask(ch); }
      else if (ch === ']') { inCharClass = false; pushMask(ch); }
      else if (ch === '/' && !inCharClass) {
        inRegex = false;
        lastSig = 'r';
        lastWord = '';
        pushBoth(ch);
      } else {
        pushMask(ch);
      }
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      assert.ok(end !== -1, `${label}: chú thích khối /* chưa đóng`);
      const span = src.slice(i, end + 2).replace(/[^\r\n]/g, ' ');
      pushBoth(span);
      i = end + 2;
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = src.indexOf('\n', i + 2);
      const stop = end === -1 ? src.length : end;
      pushBoth(' '.repeat(stop - i));
      i = stop;
      continue;
    }
    if (ch === '/' && exprStart()) {
      inRegex = true;
      inCharClass = false;
      pushBoth(ch);
      i++;
      continue;
    }
    if (tplBraces.length) {
      if (ch === '{') tplBraces[tplBraces.length - 1]++;
      else if (ch === '}') {
        tplBraces[tplBraces.length - 1]--;
        if (tplBraces[tplBraces.length - 1] === 0) {
          tplBraces.pop();
          q = '`';
          pushBoth(ch);
          i++;
          continue;
        }
      }
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      q = ch;
      pushBoth(ch);
      i++;
      continue;
    }
    if (/[A-Za-z0-9_$]/.test(ch)) {
      lastWord = /[A-Za-z0-9_$]/.test(lastSig) ? lastWord + ch : ch;
      lastSig = ch;
    } else if (!/\s/.test(ch)) {
      lastWord = '';
      lastSig = ch;
    }
    pushBoth(ch);
    i++;
  }
  assert.equal(q, '', `${label}: chuỗi ${q} chưa đóng khi quét`);
  assert.equal(tplBraces.length, 0, `${label}: biểu thức \${...} trong template chưa đóng`);
  assert.equal(inRegex, false, `${label}: regex literal chưa đóng khi quét`);
  return { code, masked };
}

/** Đọc đệ quy mọi tệp .js dưới dir. */
function listJs(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listJs(full));
    else if (ent.name.endsWith('.js')) out.push(full);
  }
  return out.sort();
}

/** Tách khối `{ ... }` đầu tiên từ `fromIdx` bằng cách đếm ngoặc trên `masked`. */
function extractBlockRange(masked, fromIdx, label) {
  const open = masked.indexOf('{', fromIdx);
  assert.ok(open >= 0, `${label}: không thấy dấu '{' mở`);
  let depth = 0;
  for (let i = open; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return [open, i + 1];
    }
  }
  throw new Error(`${label}: không thấy dấu '}' đóng tương ứng`);
}

function extractBlock(scanned, fromIdx, label) {
  const [start, end] = extractBlockRange(scanned.masked, fromIdx, label);
  return {
    code: scanned.code.slice(start, end),
    masked: scanned.masked.slice(start, end),
  };
}

/** Tạo tập slug heading theo quy tắc GFM cho tệp Markdown (đã xử lý trùng -1, -2). */
function headingSlugs(md) {
  const noFences = md.replace(/```[\s\S]*?```/g, '');
  const seen = new Map();
  const slugs = new Set();
  for (const m of noFences.matchAll(/^#{1,6}\s+(.+?)\s*#*$/gm)) {
    const plain = m[1]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`~]/g, '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, '')
      .replace(/ /g, '-');
    const n = seen.get(plain) || 0;
    seen.set(plain, n + 1);
    slugs.add(n === 0 ? plain : `${plain}-${n}`);
  }
  return slugs;
}

/** Trích các cặp "METHOD /api/..." từ hàm api() trong tools/server.mjs. */
function extractApiContract(serverSrc) {
  const scanned = scanJs(serverSrc, 'tools/server.mjs');
  const start = scanned.masked.indexOf('async function api(');
  assert.ok(start >= 0, 'không thấy async function api( trong tools/server.mjs');
  const api = extractBlock(scanned, start, 'api()');
  const pairs = new Set();

  // 1. Nhánh tĩnh: p === '/api/...' && m === 'METHOD' (hoặc đảo thứ tự)
  for (const m of api.code.matchAll(/\bp\s*===\s*(['"`])(\/api\/[a-z0-9/_-]+)\1\s*&&\s*m\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\3/gi)) {
    pairs.add(`${m[4].toUpperCase()} ${m[2]}`);
  }
  for (const m of api.code.matchAll(/\bm\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\1\s*&&\s*p\s*===\s*(['"`])(\/api\/[a-z0-9/_-]+)\3/gi)) {
    pairs.add(`${m[2].toUpperCase()} ${m[4]}`);
  }
  // 2. Nhánh gộp method: p === '/api/...' && (m === 'GET' || m === 'POST')
  for (const m of api.code.matchAll(/\bp\s*===\s*(['"`])(\/api\/[a-z0-9/_-]+)\1\s*&&\s*\(([^)]+)\)/gi)) {
    for (const mm of m[3].matchAll(/\bm\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\1/gi)) {
      pairs.add(`${mm[2].toUpperCase()} ${m[2]}`);
    }
  }
  // 3. Nhánh gom chỉ cho GET: if (p === '/api/a' || p === '/api/b') { if (m !== 'GET') return 405; ... }
  for (const m of api.masked.matchAll(/if\s*\(([^)]+)\)\s*\{/g)) {
    const cond = api.code.slice(m.index, m.index + m[0].length);
    if (!cond.includes('||')) continue;
    const block = extractBlock(api, m.index + m[0].length - 1, 'grouped-route');
    if (!/\bm\s*!==\s*['"`]GET['"`]/.test(block.code)) continue;
    for (const pm of cond.matchAll(/\bp\s*===\s*(['"`])(\/api\/[a-z0-9/_-]+)\1/gi)) {
      pairs.add(`GET ${pm[2]}`);
    }
  }
  // 4. Proxy /api/sw & /api/sw/*
  if (/\bp\s*===\s*['"`]\/api\/sw['"`]\s*\|\|\s*p\.startsWith\(\s*['"`]\/api\/sw\/['"`]\s*\)/.test(api.code)) {
    pairs.add('ALL /api/sw');
    pairs.add('ALL /api/sw/*');
  }
  // 5. Route động /api/files/:id
  const fmIdx = api.masked.search(/\bif\s*\(\s*fm\s*\)/);
  assert.ok(fmIdx >= 0, 'không thấy nhánh if (fm) cho /api/files/:id');
  const fmBlock = extractBlock(api, fmIdx, 'if (fm)');
  for (const m of fmBlock.code.matchAll(/\bm\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\1/gi)) {
    pairs.add(`${m[2].toUpperCase()} /api/files/:id`);
  }
  // 6. Route động /api/upload/:id và /api/upload/:id/finish
  const umIdx = api.masked.search(/\bif\s*\(\s*um\s*\)/);
  assert.ok(umIdx >= 0, 'không thấy nhánh if (um) cho /api/upload/:id');
  const umBlock = extractBlock(api, umIdx, 'if (um)');
  const um2Idx = umBlock.masked.search(/\bif\s*\(\s*um\[2\]\s*\)/);
  assert.ok(um2Idx >= 0, 'không thấy nhánh if (um[2]) cho /api/upload/:id/finish');
  const um2Range = extractBlockRange(umBlock.masked, um2Idx, 'if (um[2])');
  const umFinishCode = umBlock.code.slice(um2Range[0], um2Range[1]);
  const umBaseCode = umBlock.code.slice(0, um2Range[0]) + umBlock.code.slice(um2Range[1]);
  for (const m of umFinishCode.matchAll(/\bm\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\1/gi)) {
    pairs.add(`${m[2].toUpperCase()} /api/upload/:id/finish`);
  }
  for (const m of umBaseCode.matchAll(/\bm\s*===\s*(['"`])(GET|POST|PUT|PATCH|DELETE|HEAD)\1/gi)) {
    pairs.add(`${m[2].toUpperCase()} /api/upload/:id`);
  }

  // Cảm biến bắt mọi route động hoặc dạng viết mới chứa /api/ (đã bỏ comment)
  const knownPaths = new Set([...pairs].map((p) => p.split(' ')[1]));
  const allowedTokens = new Set([
    '/api/sw/',
    '/api/sw/exam/transcribe-clip',
    '/api/files/',
    '/api/upload/',
    '/api/upload/${s.id}',
  ]);
  const unknown = [];
  for (const m of api.code.matchAll(/(?:\\\/|\/)api(?:\\\/|\/)(?:\\.|[a-z0-9/_:-]|(?:\$\{[^}]+\}))*/gi)) {
    const raw = m[0].replace(/\\\//g, '/').replace(/\\([.+*?^$()|[\]{}])/g, '$1');
    const clean = raw.replace(/\/+$/, '') || '/';
    if (knownPaths.has(raw) || knownPaths.has(clean)) continue;
    if (allowedTokens.has(raw) || allowedTokens.has(clean)) continue;
    if (/^\/api\/sw\/\+exam\/\+transcribe-clip\/\*?$/i.test(raw)) continue;
    if (/^\/api\/files\/\(/.test(raw) || /^\/api\/upload\/\(/.test(raw)) continue;
    const snippet = api.code.slice(Math.max(0, m.index - 20), m.index + m[0].length + 20).replace(/\s+/g, ' ').trim();
    unknown.push(`${raw}  […${snippet}…]`);
  }
  assert.deepEqual(unknown, [], `api() có đường /api/* chưa được bộ kiểm mô tả:\n  ${unknown.join('\n  ')}`);
  return pairs;
}

/** Đọc cặp "METHOD /api/..." từ ô đầu tiên của mỗi dòng bảng Markdown trong docs/api-may-chu.md. */
function extractDocApiPairs(specMd) {
  const pairs = new Set();
  for (const line of specMd.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue;
    const cell = (line.split('|')[1] || '').trim();
    if (!cell || /^Method\s*&\s*Path$/i.test(cell) || /^-+$/.test(cell.replace(/\s/g, ''))) continue;
    const proxy = cell.match(/^`ALL\s+(\/api\/[a-z0-9/_*-]+)`\s*&\s*`(\/api\/[a-z0-9/_*-]+)`$/i);
    if (proxy) {
      pairs.add(`ALL ${proxy[1]}`);
      pairs.add(`ALL ${proxy[2]}`);
      continue;
    }
    const row = cell.match(/^`((?:GET|POST|PUT|PATCH|DELETE|HEAD|ALL)(?:\/(?:GET|POST|PUT|PATCH|DELETE|HEAD|ALL))*)\s+(\/api\/[a-z0-9/_:*-]+)`$/i);
    if (row) {
      for (const method of row[1].split('/')) pairs.add(`${method.toUpperCase()} ${row[2]}`);
      continue;
    }
    throw new Error(`Dòng bảng docs/api-may-chu.md sai định dạng ô đầu: ${cell}`);
  }
  return pairs;
}

/** Trích các thuộc tính cấp 1 được gán qua TA.<ns>.<prop> = hoặc Object.assign(TA.<ns> || {}, { ... }). */
function extractNamespaceMembers(scanned, ns) {
  const members = new Set();
  const propRe = new RegExp(`\\bTA\\.${escapeRe(ns)}\\.([A-Za-z0-9_]+)\\s*=(?!=)`, 'g');
  for (const m of scanned.code.matchAll(propRe)) members.add(m[1]);
  const assignRe = new RegExp(`Object\\.assign\\(\\s*TA\\.${escapeRe(ns)}(?:\\s*\\|\\|\\s*\\{\\s*\\})?\\s*,`, 'g');
  for (const m of scanned.masked.matchAll(assignRe)) {
    const start = m.index + m[0].length;
    const firstNonWs = scanned.masked.slice(start).search(/\S/);
    if (firstNonWs < 0 || scanned.masked[start + firstNonWs] !== '{') continue;
    const obj = extractBlock(scanned, start + firstNonWs, `Object.assign(TA.${ns})`);
    // Chỉ lấy key ở độ sâu ngoặc cấp 1 của object literal
    let depth = 0;
    let buf = '';
    for (let i = 1; i < obj.masked.length - 1; i++) {
      const ch = obj.masked[i];
      if (ch === '{' || ch === '[' || ch === '(') depth++;
      else if (ch === '}' || ch === ']' || ch === ')') depth--;
      else if (depth === 0) buf += obj.code[i];
      else buf += ' ';
    }
    for (const part of buf.split(',')) {
      const item = part.trim();
      if (!item) continue;
      const kv = item.match(/^([A-Za-z_$][A-Za-z0-9_$]*)(?:\s*[:(]|$)/);
      if (kv) members.add(kv[1]);
    }
  }
  return members;
}

test('Spec: tài liệu Normative, vận hành và PR template chuẩn NFC, 0 link và 0 neo gãy', () => {
  const files = ['ARCHITECTURE.md', 'docs/README.md', 'docs/api-may-chu.md', 'docs/SPEC-MAU.md', 'docs/van-hanh-va-phat-hanh.md', '.github/pull_request_template.md'];
  const hasEngine = fs.existsSync(path.join(ROOT, 'engine'));
  const slugCache = new Map();
  const getSlugs = (abs) => {
    if (!slugCache.has(abs)) slugCache.set(abs, headingSlugs(fs.readFileSync(abs, 'utf8')));
    return slugCache.get(abs);
  };

  for (const rel of files) {
    const md = read(rel);
    assert.equal(md, md.normalize('NFC'), `${rel} phải ở chuẩn Unicode NFC`);
    const noFences = md.replace(/```[\s\S]*?```/g, '');
    const baseDir = path.dirname(path.join(ROOT, rel));
    const links = [...noFences.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)]
      .map((m) => m[1].trim())
      .filter((u) => !/^https?:|^mailto:/.test(u));
    const missing = [];
    const badAnchors = [];
    for (const raw of links) {
      const hashIdx = raw.indexOf('#');
      const target = hashIdx >= 0 ? raw.slice(0, hashIdx) : raw;
      const anchor = hashIdx >= 0 ? decodeURIComponent(raw.slice(hashIdx + 1)) : '';
      const abs = target ? path.resolve(baseDir, target) : path.join(ROOT, rel);
      const relTarget = path.relative(ROOT, abs).replace(/\\/g, '/');
      if (!hasEngine && relTarget.startsWith('engine/')) continue;
      if (!fs.existsSync(abs)) { missing.push(raw); continue; }
      if (anchor && abs.endsWith('.md') && !getSlugs(abs).has(anchor.toLowerCase())) {
        badAnchors.push(raw);
      }
    }
    assert.deepEqual(missing, [], `${rel} có liên kết nội bộ gãy: ${missing.join(', ')}`);
    assert.deepEqual(badAnchors, [], `${rel} có neo #anchor gãy: ${badAnchors.join(', ')}`);
  }

  // Kiểm riêng gói zip: 3 tệp lõi đưa vào gói không được trỏ link tương đối ra ngoài gói
  if (hasEngine) {
    const packed = new Set(collect(ROOT));
    const packedDirs = new Set();
    for (const p of packed) {
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i++) packedDirs.add(`${parts.slice(0, i).join('/')}/`);
    }
    const zipBroken = [];
    for (const rel of ['ARCHITECTURE.md', 'docs/api-may-chu.md', 'docs/SPEC-MAU.md']) {
      const noFences = read(rel).replace(/```[\s\S]*?```/g, '');
      const baseDir = path.dirname(path.join(ROOT, rel));
      for (const m of noFences.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
        const raw = m[1].trim();
        if (/^https?:|^mailto:|^#/.test(raw)) continue;
        const target = raw.split('#')[0];
        if (!target) continue;
        const relTarget = path.relative(ROOT, path.resolve(baseDir, target)).replace(/\\/g, '/');
        const normalizedDir = relTarget.endsWith('/') ? relTarget : `${relTarget}/`;
        if (!packed.has(relTarget) && !packedDirs.has(normalizedDir)) {
          zipBroken.push(`${rel} -> ${raw} (${relTarget})`);
        }
      }
    }
    assert.deepEqual(zipBroken, [], `Gói zip có link nội bộ gãy: ${zipBroken.join(', ')}`);
  }
});

test('Spec: số liệu từ điển và linh vật trong README.md khớp nguồn dữ liệu thật', () => {
  const readme = read('README.md');
  const readmeNums = normNum(readme);
  const loiNotice = read('data/tu-dien-loi.NOTICE.md');
  const hocTapNotice = read('data/tu-dien-hoc-tap.NOTICE.md');
  const viNotice = read('data/tu-dien-vi.NOTICE.md');

  const loiCount = normNum((loiNotice.match(/Lemma:\s*([\d.]+)/i) || [])[1] || '');
  const hocTapCount = normNum((hocTapNotice.match(/(\d+)\s+mục từ TOEIC/i) || [])[1] || '');
  const viEntries = normNum((viNotice.match(/Lemma có nghĩa Việt:\s*([\d.]+)\s*\/\s*[\d.]+/i) || [])[1] || '');
  const viPairs = normNum((viNotice.match(/([\d.]+)\s*cặp câu/i) || [])[1] || '');
  const mascots = JSON.parse(read('assets/linh-vat/danh-sach.json'));
  const mascotCount = Array.isArray(mascots.con) ? mascots.con.length : 0;

  const hasNum = (n) => n && new RegExp(`(?:^|\\D)${escapeRe(n)}(?:\\D|$)`).test(readmeNums);
  assert.ok(hasNum(loiCount), `README.md thiếu/lệch số lemma lõi ${loiCount}`);
  assert.ok(hasNum(hocTapCount), `README.md thiếu/lệch số mục từ học tập ${hocTapCount}`);
  assert.ok(hasNum(viEntries), `README.md thiếu/lệch số mục Anh–Việt ${viEntries}`);
  assert.ok(hasNum(viPairs), `README.md thiếu/lệch số cặp câu Tatoeba ${viPairs}`);
  assert.ok(mascotCount > 0 && new RegExp(`\\b${mascotCount}\\s+linh vật`).test(readme), `README.md thiếu/lệch số linh vật ${mascotCount}`);
});

test('Spec: mọi docs/ADR-*.md và docs/agent/*.md đều được liên kết trong docs/README.md', () => {
  const index = read('docs/README.md');
  const adrs = fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => /^ADR-\d+.*\.md$/.test(f)).sort();
  const agents = fs.readdirSync(path.join(ROOT, 'docs', 'agent')).filter((f) => f.endsWith('.md')).sort();

  assert.ok(adrs.length >= 10, `kỳ vọng >= 10 ADR, thấy ${adrs.length}`);
  const missing = [];
  for (const f of adrs) if (!new RegExp(`\\]\\((?:\\./)?${escapeRe(f)}(?:#[^)]*)?\\)`).test(index)) missing.push(`docs/${f}`);
  for (const f of agents) if (!new RegExp(`\\]\\((?:\\./)?agent/${escapeRe(f)}(?:#[^)]*)?\\)`).test(index)) missing.push(`docs/agent/${f}`);
  assert.deepEqual(missing, [], `docs/README.md thiếu liên kết: ${missing.join(', ')}`);
});

test('Spec: hợp đồng /api/* khớp hai chiều (method, path) giữa tools/server.mjs và docs/api-may-chu.md', () => {
  const codePairs = extractApiContract(read('tools/server.mjs'));
  const spec = read('docs/api-may-chu.md');
  const docPairs = extractDocApiPairs(spec);

  const missing = [...codePairs].filter((p) => !docPairs.has(p)).sort();
  const stale = [...docPairs].filter((p) => !codePairs.has(p)).sort();
  assert.deepEqual(missing, [], `docs/api-may-chu.md thiếu cặp method+path: ${missing.join(', ')}`);
  assert.deepEqual(stale, [], `docs/api-may-chu.md còn cặp method+path không còn trong server.mjs: ${stale.join(', ')}`);
  assert.ok(spec.includes('/api/sw/exam/transcribe-clip'), 'docs/api-may-chu.md phải ghi đường bị chặn /api/sw/exam/transcribe-clip');
});

test('Spec: chiều phụ thuộc js/core -> js/domain giữ chặt đúng 3 ngoại lệ đã biết', () => {
  const coreFiles = listJs(path.join(ROOT, 'js', 'core')).map((full) => {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    return { rel, scanned: scanJs(fs.readFileSync(full, 'utf8'), rel) };
  });
  const domainFiles = listJs(path.join(ROOT, 'js', 'domain')).map((full) => {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    return { rel, scanned: scanJs(fs.readFileSync(full, 'utf8'), rel) };
  });

  const coreTop = new Set();
  for (const { scanned } of coreFiles) {
    for (const m of scanned.code.matchAll(/\bTA\.([A-Za-z0-9_]+)\s*=(?!=)/g)) coreTop.add(m[1]);
  }
  const domainTop = new Set();
  for (const { scanned } of domainFiles) {
    for (const m of scanned.code.matchAll(/\bTA\.([A-Za-z0-9_]+)\s*=(?!=)/g)) domainTop.add(m[1]);
  }

  const pureDomainTop = new Set([...domainTop].filter((s) => !coreTop.has(s)));
  const sharedNamespaces = [...domainTop].filter((s) => coreTop.has(s)).sort();
  assert.ok(pureDomainTop.has('exercises') && pureDomainTop.has('mermaidLite'), 'phải trích được symbol domain thuần');

  // Với namespace dùng chung giữa core và domain (vd. TA.sw), tách đúng thành viên do domain gắn
  const domainSharedMembers = new Map();
  for (const ns of sharedNamespaces) {
    const coreMembers = new Set();
    const domMembers = new Set();
    for (const { scanned } of coreFiles) for (const k of extractNamespaceMembers(scanned, ns)) coreMembers.add(k);
    for (const { scanned } of domainFiles) for (const k of extractNamespaceMembers(scanned, ns)) domMembers.add(k);
    const onlyDomain = new Set([...domMembers].filter((k) => !coreMembers.has(k)));
    if (onlyDomain.size) domainSharedMembers.set(ns, onlyDomain);
  }
  assert.ok(domainSharedMembers.get('sw')?.has('engineInstallHint'), 'phải trích được TA.sw.engineInstallHint từ js/domain/sw.js');

  const allowed = [
    'js/core/markdown.js:mermaidLite',
    'js/core/router.js:exercises',
    'js/core/sw.js:sw.engineInstallHint',
  ];
  const found = new Set();
  for (const { rel, scanned } of coreFiles) {
    const src = scanned.code;
    for (const m of src.matchAll(/\bTA\??\.([A-Za-z0-9_]+)\b/g)) {
      if (pureDomainTop.has(m[1])) found.add(`${rel}:${m[1]}`);
    }
    for (const m of src.matchAll(/\bTA\[\s*(['"`])([A-Za-z0-9_]+)\1\s*\]/g)) {
      if (pureDomainTop.has(m[2])) found.add(`${rel}:${m[2]}`);
    }
    for (const m of src.matchAll(/(?:const|let|var)\s*\{([^}]+)\}\s*=\s*(?:window\.)?TA\b(?!\.)/g)) {
      for (const part of m[1].split(',')) {
        const key = part.split(':')[0].trim().split('=')[0].trim();
        if (pureDomainTop.has(key)) found.add(`${rel}:${key}`);
      }
    }
    for (const [ns, onlyDomain] of domainSharedMembers) {
      const re = new RegExp(`\\bTA\\??\\.${escapeRe(ns)}\\??\\.([A-Za-z0-9_]+)\\b`, 'g');
      for (const m of src.matchAll(re)) {
        if (onlyDomain.has(m[1])) found.add(`${rel}:${ns}.${m[1]}`);
      }
    }
  }
  assert.deepEqual([...found].sort(), allowed.sort(), 'Phụ thuộc js/core -> js/domain lệch danh sách 3 ngoại lệ đã biết');
});

test('Spec: nhóm dependency ui nhẹ trong engine/pyproject.toml chỉ tái dùng gói có sẵn trong dev', () => {
  const pyprojectPath = path.join(ROOT, 'engine', 'pyproject.toml');
  if (!fs.existsSync(pyprojectPath)) return;
  const toml = fs.readFileSync(pyprojectPath, 'utf8');
  const groupsMatch = toml.match(/\[dependency-groups\]([\s\S]*?)(?=\n\[|$)/);
  assert.ok(groupsMatch, 'engine/pyproject.toml thiếu mục [dependency-groups]');
  const body = groupsMatch[1];
  const parseSpecs = (name) => {
    const m = body.match(new RegExp(`^${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`, 'm'));
    assert.ok(m, `[dependency-groups] thiếu nhóm "${name}"`);
    const cleaned = m[1].split(/\r?\n/).map((line) => line.replace(/#.*$/, '')).join('\n');
    return [...cleaned.matchAll(/(['"])([^'"]+)\1/g)].map((x) => x[2].trim().toLowerCase());
  };
  const devSpecs = new Set(parseSpecs('dev'));
  const uiSpecs = parseSpecs('ui');
  assert.ok(uiSpecs.some((s) => /^playwright\b/.test(s)), 'nhóm ui phải chứa playwright');
  const mismatched = uiSpecs.filter((s) => !devSpecs.has(s));
  assert.deepEqual(mismatched, [], `nhóm ui phải khớp đúng gói và ràng buộc phiên bản trong dev: ${mismatched.join(', ')}`);
});
