#!/usr/bin/env node
/**
 * Công cụ kiểm định & đóng gói Từ điển học tập TOEIC có cấu trúc (data/tu-dien-hoc-tap.js).
 *   node tools/learner-dict.mjs check [đường-dẫn-tệp]
 *   node tools/learner-dict.mjs merge <tệp-hoặc-thư-mục.json…> [--out data/tu-dien-hoc-tap.js] [--updated YYYY-MM-DD]
 *   node tools/learner-dict.mjs stats [đường-dẫn-tệp]
 *
 * Cấu trúc gọn mỗi mục từ trong window.TA_DICT_LEARNER.w[lemma]:
 *   {
 *     s: [{ p: 'n|v|adj|adv|prep|conj|phr', t?: 'nhãn miền', v: 'nghĩa Việt gọn', d: 'giải thích 1 câu', x: [['EN', 'VI'], ...] }],
 *     c: [['cụm từ / cấu trúc', 'nghĩa Việt'], ...],
 *     n: 'lưu ý sử dụng / bẫy TOEIC ngắn'
 *   }
 * Mọi câu ví dụ đều qua cổng kiểm định GDEX-TOEIC tự động (hình thái từ, độ dài, dấu câu, chống trùng, cấm dịch máy).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCore, formsOf, CORE_FILE } from './lib/dict-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LEARNER_FILE = path.join(ROOT, 'data', 'tu-dien-hoc-tap.js');
export const LEARNER_NOTICE = path.join(ROOT, 'data', 'tu-dien-hoc-tap.NOTICE.md');
const POS = new Set(['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr']);
const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Danh sách đen cụm dịch máy tiếng Việt & lỗi tự nhiên đã đúc rút từ kiểm định Stage 01 và VDict
const VI_BAD_PATTERNS = [
  [/\bcột tiện ích\b/i, 'dịch máy "cột tiện ích" (nên dùng "cột điện")'],
  [/\bmột cách\s+(?:an toàn|nhanh chóng|hiệu quả|dễ dàng|rõ ràng|chính xác|cẩn thận|nghiêm ngặt)\b/i, 'dịch máy "một cách ..."'],
  [/\bđược yêu cầu\b/i, 'dịch máy "được yêu cầu" (nên dùng "cần / phải")'],
  [/\bđược khuyên nên\b/i, 'dịch máy "được khuyên nên" (nên dùng "nên")'],
  [/\btiếp nhiên liệu cho xe\b/i, 'dịch máy "tiếp nhiên liệu cho xe" (nên dùng "đổ xăng")'],
  [/\bđóng cửa (?:làn đường|đường băng|con đường)\b/i, 'dùng sai "đóng cửa" cho đường/làn (nên dùng "tạm đóng")'],
  [/\btự khóa mình bên ngoài\b/i, 'dịch máy "tự khóa mình bên ngoài"'],
  [/\bPhố Chính\b|\bĐại lộ Một\b/, 'dịch máy tên đường ("Main Street / First Avenue")'],
  [/\bnhưng tuy nhiên\b|\bvì vậy nên do đó\b/i, 'lặp từ nối tiếng Việt'],
  [/\b(?:trước|sau)\s+\1\b/i, 'lặp từ liên tiếp trong tiếng Việt'],
];

const EN_BAD_PATTERNS = [
  [/\b(?:thou|thee|thy|hath|doth|shalt|forsooth)\b/i, 'từ cổ không hợp TOEIC'],
  [/\b(?:Tom|Mary|Sami|Yanni|Janos)\b/, 'tên riêng lặp khuôn kiểu Tatoeba'],
  [/\b(?:terrorist|murdered|parole|hijab)\b/i, 'ngữ cảnh lệch miền TOEIC'],
  [/\bgo out of gas\b|\bwent out of gas\b/i, 'idiom phi bản xứ (phải dùng "run out of gas")'],
  [/\bfront windshield\b/i, 'thừa nghĩa "front windshield" (chỉ dùng "windshield")'],
];

/** Sinh tập hình thái hợp lệ cho một từ/cụm từ (dựa trên lõi AGID/2of12id + quy tắc đều). */
export function allowedForms(word, core = null) {
  const key = String(word || '').trim().toLowerCase();
  const out = new Set([key]);
  if (core) {
    const f = formsOf(key, core);
    if (f && Array.isArray(f.all)) for (const x of f.all) out.add(String(x).toLowerCase());
  }
  const parts = key.split(/\s+/);
  if (parts.length === 1 && /^[a-z][a-z'-]*$/.test(key)) {
    const w = key;
    const third = /(s|x|z|ch|sh)$/.test(w) || /[^aeiou]o$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
    const ing = /ie$/.test(w) ? `${w.slice(0, -2)}ying` : /[^aeiou]e$/.test(w) && !/(ee|ye|oe)$/.test(w) ? `${w.slice(0, -1)}ing` : `${w}ing`;
    const past = /e$/.test(w) ? `${w}d` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ied` : `${w}ed`;
    const dbl = /[aeiou][bcdfgklmnprstz]$/.test(w) && !/[aeiou]{2}/.test(w.slice(-3)) ? w + w.slice(-1) : '';
    for (const x of [third, ing, past, `${w}s`, `${w}es`, `${w}er`, `${w}est`, dbl ? `${dbl}ed` : '', dbl ? `${dbl}ing` : '']) {
      if (x) out.add(x);
    }
  }
  return [...out].filter(Boolean);
}

/** Đọc window.TA_DICT_LEARNER từ văn bản JS đã đóng gói. */
export function parseLearner(text) {
  const m = /window\.TA_DICT_LEARNER\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(String(text || '').trim());
  if (!m) throw new Error('không phải tệp từ điển học tập (thiếu window.TA_DICT_LEARNER = {…})');
  return JSON.parse(m[1]);
}

/** Đọc tệp data/tu-dien-hoc-tap.js trên đĩa (hoặc null nếu chưa có). */
export function loadLearner(file = LEARNER_FILE) {
  if (!fs.existsSync(file)) return null;
  return parseLearner(fs.readFileSync(file, 'utf8'));
}

/** Ghi tệp data/tu-dien-hoc-tap.js tất định (khoá sắp xếp theo bảng chữ cái). */
export function serializeLearner(wordMap, { updated = '' } = {}) {
  const keys = Object.keys(wordMap).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const w = {};
  for (const k of keys) w[k] = wordMap[k];
  const payload = { v: 1, ...(updated ? { updated } : {}), source: 'nhip-toeic', count: keys.length, w };
  const header = '/* TỰ SINH bởi tools/learner-dict.mjs — KHÔNG SỬA TAY. Nguồn gốc nguyên bản của dự án Nhịp (xem data/tu-dien-hoc-tap.NOTICE.md). */\n';
  return `${header}window.TA_DICT_LEARNER = ${JSON.stringify(payload)};\n`;
}

/** Kiểm định 1 mục từ theo rubric GDEX-TOEIC. Trả về mảng lỗi (mảng rỗng = đạt). */
export function validateEntry(word, entry, core = null) {
  const errs = [];
  const push = (msg) => errs.push(`${word}: ${msg}`);
  if (!entry || typeof entry !== 'object') { push('mục từ rỗng'); return errs; }
  const senses = Array.isArray(entry.s) ? entry.s : [];
  if (!senses.length || senses.length > 3) push(`số tầng nghĩa phải 1–3 (hiện ${senses.length})`);
  const forms = allowedForms(word, core);
  const formRe = new RegExp(`\\b(?:${forms.map(escRe).join('|')})\\b`, 'i');

  senses.forEach((s, si) => {
    if (!s || !POS.has(s.p)) push(`s[${si}]: từ loại "${s && s.p}" không hợp lệ`);
    const v = String((s && s.v) || '').trim();
    const d = String((s && s.d) || '').trim();
    if (!v || v.length > 90) push(`s[${si}]: nghĩa Việt trống hoặc quá dài (>90 ký tự)`);
    if (v !== v.normalize('NFC')) push(`s[${si}]: nghĩa Việt chưa chuẩn NFC`);
    if (!d || d.length < 12 || d.length > 220) push(`s[${si}]: giải thích phải 12–220 ký tự`);
    if (d !== d.normalize('NFC')) push(`s[${si}]: giải thích chưa chuẩn NFC`);
    const exs = Array.isArray(s && s.x) ? s.x : [];
    if (!exs.length || exs.length > 2) push(`s[${si}]: mỗi tầng nghĩa cần 1–2 ví dụ`);
    exs.forEach((pair, ei) => {
      if (!Array.isArray(pair) || pair.length < 2) { push(`s[${si}].x[${ei}]: phải là cặp [en, vi]`); return; }
      const en = String(pair[0] || '').trim();
      const vi = String(pair[1] || '').trim();
      const wc = en.split(/\s+/).filter(Boolean).length;
      if (wc < 8 || wc > 20) push(`s[${si}].x[${ei}]: câu EN dài ${wc} từ (chuẩn 8–20)`);
      if (!/^[A-Z“"']/.test(en) || !/[.?!]["”']?$/.test(en)) push(`s[${si}].x[${ei}]: câu EN thiếu viết hoa đầu hoặc dấu kết câu`);
      if (!formRe.test(en)) push(`s[${si}].x[${ei}]: câu EN không chứa đúng hình thái của "${word}" (${en})`);
      for (const [re, why] of EN_BAD_PATTERNS) if (re.test(en)) push(`s[${si}].x[${ei}]: ${why}`);
      if (!vi || vi.length < 12) push(`s[${si}].x[${ei}]: dịch Việt quá ngắn`);
      if (vi !== vi.normalize('NFC')) push(`s[${si}].x[${ei}]: dịch Việt chưa chuẩn NFC`);
      if (!/[.?!]["”']?$/.test(vi)) push(`s[${si}].x[${ei}]: dịch Việt thiếu dấu kết câu`);
      for (const [re, why] of VI_BAD_PATTERNS) if (re.test(vi)) push(`s[${si}].x[${ei}]: ${why}`);
    });
  });

  const phrases = Array.isArray(entry.c) ? entry.c : [];
  if (!phrases.length || phrases.length > 4) push(`cụm từ phải 1–4 mục (hiện ${phrases.length})`);
  phrases.forEach((p, pi) => {
    if (!Array.isArray(p) || !String(p[0] || '').trim() || !String(p[1] || '').trim()) push(`c[${pi}]: thiếu cặp [cụm EN, nghĩa VI]`);
    else if (String(p[1]).normalize('NFC') !== String(p[1])) push(`c[${pi}]: nghĩa cụm chưa NFC`);
  });

  const note = String(entry.n || '').trim();
  if (!note || note.length < 15 || note.length > 260) push(`lưu ý sử dụng phải 15–260 ký tự`);
  if (note !== note.normalize('NFC')) push('lưu ý sử dụng chưa chuẩn NFC');
  for (const [re, why] of VI_BAD_PATTERNS) if (re.test(note)) push(`note: ${why}`);
  return errs;
}

/** Tập token nội dung tiếng Anh (bỏ từ chức năng) để phát hiện câu gần trùng nhanh trên cả 4.000 từ. */
const FUNC = new Set(['the', 'a', 'an', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'will', 'would', 'can', 'could', 'should', 'must', 'have', 'has', 'had', 'our', 'your', 'their', 'his', 'her', 'its', 'my', 'we', 'you', 'they', 'this', 'that', 'these', 'those', 'and', 'or', 'but', 'before', 'after', 'during']);
const contentTokens = (en) => new Set(norm(en).split(' ').filter((t) => t.length > 2 && !FUNC.has(t)));
const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
};

/** Kiểm định toàn bộ tập từ điển học tập (từng mục + trùng lặp toàn cục + đơn điệu mở đầu). */
export function validateDataset(wordMap, core = null) {
  const errors = [];
  const warnings = [];
  const allEx = [];
  const starters = {};

  for (const [word, entry] of Object.entries(wordMap)) {
    const k = String(word || '').trim().toLowerCase();
    if (!k || k !== word) errors.push(`${word}: khoá phải là chữ thường, không khoảng trắng thừa`);
    errors.push(...validateEntry(word, entry, core));
    for (const s of (entry && entry.s) || []) {
      for (const pair of (s && s.x) || []) {
        const en = String((pair && pair[0]) || '').trim();
        if (!en) continue;
        const first = en.split(/\s+/)[0].replace(/^["“']/, '');
        starters[first] = (starters[first] || 0) + 1;
        allEx.push({ word, en, norm: norm(en), tok: contentTokens(en) });
      }
    }
  }

  // Chống trùng nguyên văn và gần trùng (Jaccard >= 0.60 trên từ nội dung)
  const exactSeen = new Map();
  for (let i = 0; i < allEx.length; i++) {
    const a = allEx[i];
    if (exactSeen.has(a.norm)) {
      errors.push(`trùng nguyên văn: "${a.word}" & "${exactSeen.get(a.norm)}" (${a.en})`);
    } else exactSeen.set(a.norm, a.word);
    for (let j = i + 1; j < allEx.length; j++) {
      const b = allEx[j];
      if (a.word === b.word) continue;
      const sim = jaccard(a.tok, b.tok);
      if (sim >= 0.62) errors.push(`câu gần trùng (${sim.toFixed(2)}): "${a.word}" & "${b.word}" → "${a.en}" / "${b.en}"`);
    }
  }

  // Cảnh báo / chặn mở đầu quá đơn điệu khi tập đủ lớn (>= 40 câu)
  if (allEx.length >= 40) {
    const thePct = (starters.The || 0) / allEx.length;
    const pleasePct = (starters.Please || 0) / allEx.length;
    if (thePct > 0.22) errors.push(`mở đầu bằng "The" quá dày: ${starters.The}/${allEx.length} (${Math.round(thePct * 100)}%, giới hạn ≤ 22%)`);
    if (pleasePct > 0.14) warnings.push(`mở đầu bằng "Please" hơi dày: ${starters.Please}/${allEx.length} (${Math.round(pleasePct * 100)}%)`);
  }

  return {
    ok: errors.length === 0,
    words: Object.keys(wordMap).length,
    examples: allEx.length,
    topStarters: Object.entries(starters).sort((a, b) => b[1] - a[1]).slice(0, 6),
    errors,
    warnings,
  };
}

/** Ghi NOTICE minh bạch nguồn gốc nguyên bản cho data/tu-dien-hoc-tap.js. */
export function writeNotice(count, updated, file = LEARNER_NOTICE) {
  const md = `# Từ điển học tập TOEIC có cấu trúc của Nhịp: nguồn và giấy phép

Tệp \`data/tu-dien-hoc-tap.js\` do \`tools/learner-dict.mjs\` kiểm định và đóng gói tự động.

- **Số mục từ hiện có:** ${count} mục từ TOEIC cốt lõi${updated ? ` (cập nhật ${updated})` : ''}.
- **Nguồn gốc nội dung:** Toàn bộ định nghĩa dễ hiểu, câu ví dụ song ngữ Anh–Việt chuẩn GDEX-TOEIC, cụm từ/cấu trúc và lưu ý sử dụng đều được **biên soạn mới nguyên bản** cho dự án Nhịp — **không sao chép hay trích xuất** từ Oxford, Cambridge, DOL, Laban, VDict, FVDP (GPL) hay kho phụ đề phim.
- **Danh sách mục từ tham chiếu (giấy phép mở):** Chọn lọc từ danh sách từ công khai **TSL 1.2** (*TOEIC Service List*, CC BY-SA 4.0), **BSL 1.20** (*Business Service List*, CC BY-SA 4.0) và **NGSL 1.2** (*New General Service List*, CC BY 3.0) của Browne, Culligan & Phillips (https://www.newgeneralservicelist.com/), đối chiếu dạng biến đổi và từ loại với \`data/tu-dien-loi.js\`.
- **Cổng kiểm định chất lượng:** 100% câu ví dụ bắt buộc vượt qua \`node tools/learner-dict.mjs check\` (đúng hình thái từ mục tiêu, độ dài 8–20 từ, chuẩn Unicode NFC, không trùng lặp khuôn mẫu, chặn danh sách cụm dịch máy tiếng Việt).
`;
  fs.writeFileSync(file, md, 'utf8');
}

function readBatchInputs(paths) {
  const merged = {};
  for (const p of paths) {
    const abs = path.resolve(p);
    const stat = fs.statSync(abs);
    const files = stat.isDirectory()
      ? fs.readdirSync(abs).filter((f) => f.endsWith('.json')).sort().map((f) => path.join(abs, f))
      : [abs];
    for (const f of files) {
      const data = JSON.parse(fs.readFileSync(f, 'utf8'));
      const map = data && data.w && typeof data.w === 'object' ? data.w : data;
      for (const [k, v] of Object.entries(map)) {
        merged[String(k).trim().toLowerCase()] = v;
      }
    }
  }
  return merged;
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0] || 'stats';
  const core = loadCore(CORE_FILE);

  if (cmd === 'check') {
    const target = argv[1] ? path.resolve(argv[1]) : LEARNER_FILE;
    const raw = target.endsWith('.json')
      ? { w: readBatchInputs([target]) }
      : loadLearner(target);
    if (!raw || !raw.w) { console.error(`Không đọc được dữ liệu từ ${target}`); process.exit(1); }
    const rep = validateDataset(raw.w, core);
    console.log(JSON.stringify({ ok: rep.ok, words: rep.words, examples: rep.examples, topStarters: rep.topStarters, errorCount: rep.errors.length, warningCount: rep.warnings.length }, null, 2));
    if (rep.warnings.length) { console.log('\nLưu ý:'); rep.warnings.slice(0, 15).forEach((w) => console.log(`  ▲ ${w}`)); }
    if (rep.errors.length) { console.error('\nLỗi GDEX-TOEIC:'); rep.errors.slice(0, 40).forEach((e) => console.error(`  ✖ ${e}`)); process.exit(1); }
    return;
  }

  if (cmd === 'stats') {
    const target = argv[1] ? path.resolve(argv[1]) : LEARNER_FILE;
    const raw = loadLearner(target);
    if (!raw) { console.log('Chưa có data/tu-dien-hoc-tap.js'); return; }
    const bytes = fs.statSync(target).size;
    console.log(JSON.stringify({ file: path.relative(ROOT, target), bytes, kb: Math.round(bytes / 1024), words: Object.keys(raw.w).length, updated: raw.updated || '' }, null, 2));
    return;
  }

  if (cmd === 'merge') {
    const inputs = [];
    let out = LEARNER_FILE;
    let updated = new Date().toISOString().slice(0, 10);
    let replace = false;
    for (let i = 1; i < argv.length; i++) {
      if (argv[i] === '--out' && argv[i + 1]) { out = path.resolve(argv[++i]); continue; }
      if (argv[i] === '--updated' && argv[i + 1]) { updated = argv[++i]; continue; }
      if (argv[i] === '--replace') { replace = true; continue; }
      inputs.push(argv[i]);
    }
    if (!inputs.length) { console.error('Cần ít nhất một tệp hoặc thư mục .json'); process.exit(1); }
    const existing = !replace ? loadLearner(out) : null;
    const base = existing && existing.w ? { ...existing.w } : {};
    const added = readBatchInputs(inputs);
    Object.assign(base, added);
    const rep = validateDataset(base, core);
    if (!rep.ok) {
      console.error(`Từ chối đóng gói: ${rep.errors.length} lỗi GDEX-TOEIC:`);
      rep.errors.slice(0, 40).forEach((e) => console.error(`  ✖ ${e}`));
      process.exit(1);
    }
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, serializeLearner(base, { updated }), 'utf8');
    if (out === LEARNER_FILE) writeNotice(rep.words, updated);
    const bytes = fs.statSync(out).size;
    console.log(`✔ ${path.relative(ROOT, out)} · ${(bytes / 1024).toFixed(1)} KB · ${rep.words} từ · ${rep.examples} câu ví dụ (0 lỗi GDEX)`);
    return;
  }

  console.error('Cách dùng: node tools/learner-dict.mjs <check|merge|stats> ...');
  process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
