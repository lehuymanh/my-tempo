/**
 * Lõi từ điển offline phía Node (docs/luu-tru/ke-hoach-v3.md §A1): đọc data/tu-dien-loi.js (do tools/dict-build.mjs sinh) và tra.
 * Cùng hình dữ liệu và cùng cách tra với js/domain/dict.js trong ứng dụng (test "Từ điển: ứng dụng và Node tra giống nhau").
 *
 * Tệp: `window.TA_DICT_CORE = {…};` (JSON rút gọn, một dòng; khoá ngắn để nhẹ):
 *   {
 *     v: 1,                                  phiên bản hình dữ liệu
 *     src: { oewn: '2024', … },              nguồn và phiên bản (chi tiết, giấy phép: data/tu-dien-loi.NOTICE.md)
 *     n: { lemmas, forms, family, pron, … }, số đếm
 *     w: {                                   lemma viết thường → mục từ
 *       "record": {
 *         p:  ["n", "v", "adj"],             từ loại (n v adj adv prep conj phr, như "pos" của thẻ)
 *         f:  { pl, s, pa, pp, ing, cmp, sup, x: [biến thể], u: 1 },
 *                                            dạng biến đổi: số nhiều, ngôi 3 số ít, quá khứ, phân từ II (bỏ khi bằng
 *                                            quá khứ), -ing, so sánh hơn, nhất; x: dạng phụ (foci, criterions); u: 1 danh
 *                                            từ không đếm được (information); nguồn 2of12id/AGID, thiếu thì WordNet .exc
 *         fa: [["recorder", "n"], …],        họ từ (liên kết phái sinh của WordNet, cùng gốc ≥ 4 chữ hoặc hậu tố quen), ≤ 8
 *         sy: ["document", …],               đồng nghĩa (cùng synset, theo số lần gắn nghĩa cntlist), ≤ 8
 *         an: ["…"],                         trái nghĩa (WordNet), ≤ 6
 *         g:  { n: ["…", "…"], v: [ … ] },   định nghĩa tiếng Anh, 2 nghĩa đầu mỗi từ loại, ≤ 120 ký tự
 *         x:  ["…"],                         câu ví dụ ngắn của WordNet, ≤ 2
 *         l:  { c: "A2", gb: 1090, t, ng, b, nw }, mức CEFR (CEFR-J, Octanove), hạng tần suất Google Books, hạng TSL,
 *                                            NGSL, BSL, NAWL (khi có danh sách)
 *         pr: { us: ["ˈrekərd", …], uk: ["ˈrekɔːd", …] }  phiên âm nhân chứng theo quy ước đích (CMUdict cho giọng Mỹ,
 *                                            Britfone cho giọng Anh; không có dấu / /)
 *       }
 *     }
 *   }
 * Trường nào trống thì không ghi. Dạng biến đổi tra ngược (went → go) dựng khi nạp, không lưu trong tệp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CORE_FILE = path.join(ROOT, 'data', 'tu-dien-loi.js');
export const CORE_VERSION = 1;
const PREFIX = 'window.TA_DICT_CORE = ';

/** Nội dung tệp lõi → đối tượng. Ném lỗi khi không đúng dạng. */
export function parseCore(text) {
  const t = String(text || '').replace(/^﻿/, '');
  const at = t.indexOf(PREFIX);
  if (at < 0) throw new Error(`không phải tệp lõi từ điển (thiếu "${PREFIX.trim()}")`);
  const body = t.slice(at + PREFIX.length).replace(/;\s*$/, '');
  const core = JSON.parse(body);
  if (!core || typeof core !== 'object' || !core.w || typeof core.w !== 'object') throw new Error('lõi từ điển thiếu "w"');
  return core;
}

/** Đối tượng lõi → nội dung tệp (một dòng JSON, kết thúc bằng xuống dòng). */
export function serializeCore(core, header = '') {
  return `${header}${PREFIX}${JSON.stringify(core)};\n`;
}

let cached = null;
/** Nạp lõi từ tệp (đệm theo thời điểm sửa). Không có tệp hoặc tệp hỏng → null. */
export function loadCore(file = CORE_FILE) {
  let st;
  try { st = fs.statSync(file); } catch { return null; }
  if (cached && cached.file === file && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.core;
  let core = null;
  try { core = parseCore(fs.readFileSync(file, 'utf8')); } catch { core = null; }
  cached = { file, mtimeMs: st.mtimeMs, size: st.size, core };
  return core;
}

// ---------- Tra ----------
/** Khoá tra: chữ thường, bỏ khoảng trắng thừa, nháy cong → nháy thẳng. */
export const coreKey = (w) => String(w || '').normalize('NFC').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');

const arr = (x) => (Array.isArray(x) ? x : x == null || x === '' ? [] : [x]);
const FORM_SLOTS = ['pl', 's', 'pa', 'pp', 'ing', 'cmp', 'sup'];

const INDEX = new WeakMap();
/** Dạng biến đổi → [lemma] (went → ["go"], analyses → ["analysis"]); dựng một lần cho mỗi lõi. */
export function inflectionIndex(core) {
  if (!core || !core.w) return new Map();
  if (INDEX.has(core)) return INDEX.get(core);
  const m = new Map();
  for (const [lemma, e] of Object.entries(core.w)) {
    const f = e && e.f;
    if (!f) continue;
    for (const k of [...FORM_SLOTS, 'x']) {
      for (const form of arr(f[k])) {
        const key = coreKey(form);
        if (!key || key === lemma) continue;
        const list = m.get(key) || [];
        if (!list.includes(lemma)) list.push(lemma);
        m.set(key, list);
      }
    }
  }
  // Một dạng thuộc nhiều lemma (analyses: analysis, analyse): lemma thường gặp hơn (hạng Google Books nhỏ hơn) trước
  const gb = (l) => (core.w[l] && core.w[l].l && Number.isInteger(core.w[l].l.gb) ? core.w[l].l.gb : Infinity);
  for (const list of m.values()) list.sort((a, b) => gb(a) - gb(b) || (a < b ? -1 : a > b ? 1 : 0));
  INDEX.set(core, m);
  return m;
}

/** Lemma nhận word làm dạng biến đổi: { key, entry, via: 'form' } | null. */
function formEntry(core, word) {
  if (!core || !core.w) return null;
  for (const l of inflectionIndex(core).get(coreKey(word)) || []) if (core.w[l]) return { key: l, entry: core.w[l], via: 'form' };
  return null;
}

/** Mục từ của một từ: chính nó, không có thì lemma của dạng biến đổi. { key, entry, via: 'lemma' | 'form' } | null. */
export function entryOf(core, word) {
  if (!core || !core.w) return null;
  const key = coreKey(word);
  if (!key) return null;
  const own = Object.prototype.hasOwnProperty.call(core.w, key) ? core.w[key] : null;
  if (own) return { key, entry: own, via: 'lemma' };
  return formEntry(core, word);
}

/**
 * Dạng biến đổi đầy đủ tên: { lemma, plural, thirdPerson, past, pastParticiple, ing, comparative, superlative, variants,
 * uncountable, all } | null. Mục riêng không có dạng (criteria, có trong danh sách CEFR) mà là dạng của lemma khác: lấy
 * dạng của lemma đó (criterion).
 */
export function formsOf(core, word) {
  let hit = entryOf(core, word);
  if (hit && !hit.entry.f) hit = formEntry(core, word) || hit;
  if (!hit || !hit.entry.f) return null;
  const f = hit.entry.f;
  const first = (k) => arr(f[k])[0] || '';
  const out = {
    lemma: hit.key,
    plural: first('pl'), thirdPerson: first('s'), past: first('pa'), pastParticiple: first('pp') || first('pa'), ing: first('ing'),
    comparative: first('cmp'), superlative: first('sup'), variants: arr(f.x), uncountable: f.u === 1,
  };
  out.all = [...new Set([hit.key, ...FORM_SLOTS.flatMap((k) => arr(f[k])), ...arr(f.x)].map(coreKey).filter(Boolean))];
  return out;
}

/** Họ từ [{ word, pos }]. */
export function familyOf(core, word) {
  const hit = entryOf(core, word);
  return hit ? arr(hit.entry.fa).filter((x) => Array.isArray(x) && x[0]).map(([w, p]) => ({ word: w, pos: p || '' })) : [];
}

/** Mức độ { cefr?, gb?, tsl?, ngsl?, bsl?, nawl? } (chỉ trường có). */
export function levelOf(core, word) {
  const hit = entryOf(core, word);
  const l = hit && hit.entry.l;
  if (!l) return null;
  const out = {};
  if (l.c) out.cefr = l.c;
  for (const [k, name] of [['gb', 'gb'], ['t', 'tsl'], ['ng', 'ngsl'], ['b', 'bsl'], ['nw', 'nawl']]) if (Number.isInteger(l[k])) out[name] = l[k];
  return Object.keys(out).length ? out : null;
}

/** Phiên âm nhân chứng của chính từ đó (không lấy của lemma) theo giọng 'us' | 'uk': ['/…/', …]. */
export function pronOf(core, word, accent = 'us') {
  if (!core || !core.w) return [];
  const e = core.w[coreKey(word)];
  const list = e && e.pr ? arr(e.pr[accent === 'uk' ? 'uk' : 'us']) : [];
  return list.map((x) => `/${x}/`);
}

/**
 * Mọi thứ lõi biết về một từ, ở dạng dễ dùng:
 * { word, lemma, via, pos: [...], senses: [{ pos, en }], forms, family, synonyms, antonyms, examples, level, pron: { us, uk } }.
 * pos (tuỳ chọn): nghĩa của từ loại này lên đầu.
 */
export function lookupCore(core, word, pos = '') {
  const hit = entryOf(core, word);
  if (!hit) return null;
  const e = hit.entry;
  const g = e.g && typeof e.g === 'object' ? e.g : {};
  let senses = Object.entries(g).flatMap(([p, list]) => arr(list).map((en) => ({ pos: p, en })));
  if (pos) senses = [...senses.filter((s) => s.pos === pos), ...senses.filter((s) => s.pos !== pos)];
  return {
    word: String(word || '').trim(), lemma: hit.key, via: hit.via,
    pos: arr(e.p), senses,
    forms: formsOf(core, hit.key),
    family: familyOf(core, hit.key),
    synonyms: arr(e.sy), antonyms: arr(e.an), examples: arr(e.x),
    level: levelOf(core, hit.key),
    pron: { us: pronOf(core, hit.key, 'us'), uk: pronOf(core, hit.key, 'uk') },
  };
}
