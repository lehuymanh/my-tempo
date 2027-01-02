/**
 * Từ điển Anh–Việt offline (data/tu-dien-vi.js): bộ đọc nguồn mở, chọn nghĩa, chọn câu song ngữ, ghi tệp có trần kích thước.
 * Nguồn: bản trích en.wiktionary của kaikki.org (CC BY-SA 4.0) và Tatoeba (CC BY 2.0 FR). KHÔNG dùng vi.wiktionary cho mục từ
 * tiếng Anh: phần lớn chép từ FVDP của Hồ Ngọc Đức (GPL). Không gọi mạng ở đây (tải: tools/dict-vi-build.mjs).
 *
 * window.TA_DICT_VI = { version, generatedAt, sources, stats, authors: [tên], examples: [[en, vi, idEn, idVi, iTacGiaEn, iTacGiaVi]],
 *   entries: { lemma: { m?: { pos: [[nghĩa Việt, chú nghĩa Anh]] }, r?: { pos: [nghĩa Việt suy từ mục từ tiếng Việt] }, x?: [chỉ số examples] } } }
 */
import { loadDomain } from './domain-loader.mjs';
import { coreKey, inflectionIndex } from './dict-core.mjs';

export const VI_VERSION = 1;
export const MAX_BYTES = 3 * 1024 * 1024;
const PREFIX = 'window.TA_DICT_VI = ';
const arr = (x) => (Array.isArray(x) ? x : []);
const oneLine = (s) => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// ---------- Giải nén bzip2 (Node không có sẵn; Tatoeba chỉ phát .bz2) ----------
const CRC = new Uint32Array(256).map((_, i) => {
  let c = i << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});

/** Từng khối đã giải nén của một tệp .bz2 (kể cả nhiều luồng nối nhau); sai dạng hoặc sai CRC thì ném lỗi. */
export function* bunzip2(buf) {
  let pos = 0, acc = 0, have = 0;
  const bad = (why) => { throw new Error(`tệp bzip2 hỏng: ${why}`); };
  const bits = (n) => {
    while (have < n) {
      if (pos >= buf.length) bad('thiếu dữ liệu');
      acc = ((acc & 0xffff) << 8) | buf[pos++];
      have += 8;
    }
    have -= n;
    return (acc >>> have) & ((1 << n) - 1);
  };
  const word = () => ((bits(16) << 16) | bits(16)) >>> 0;
  while (pos < buf.length) {
    if (bits(8) !== 0x42 || bits(8) !== 0x5a || bits(8) !== 0x68) bad('thiếu chữ ký BZh');
    const level = bits(8) - 0x30;
    if (level < 1 || level > 9) bad('cỡ khối');
    const tt = new Uint32Array(level * 100000);
    for (;;) {
      const m1 = bits(16), m2 = bits(16), m3 = bits(16);
      const crc = word();
      if (m1 === 0x1772 && m2 === 0x4538 && m3 === 0x5090) break; // hết luồng
      if (m1 !== 0x3141 || m2 !== 0x5926 || m3 !== 0x5359) bad('đầu khối');
      if (bits(1)) bad('khối ngẫu nhiên hoá kiểu cũ');
      const orig = bits(16) * 256 + bits(8);
      const groups = bits(16);
      let seq = [];
      for (let i = 0; i < 16; i++) if (groups & (0x8000 >> i)) { const g = bits(16); for (let j = 0; j < 16; j++) if (g & (0x8000 >> j)) seq.push(i * 16 + j); }
      if (!seq.length) bad('bảng ký hiệu trống');
      seq = Uint8Array.from(seq);
      const nTab = bits(3), nSel = bits(15);
      if (nTab < 2 || nTab > 6 || !nSel) bad('bảng Huffman');
      const mtf = [0, 1, 2, 3, 4, 5].slice(0, nTab);
      const sel = new Uint8Array(nSel);
      for (let i = 0; i < nSel; i++) { let j = 0; while (bits(1)) if (++j >= nTab) bad('bộ chọn'); const [v] = mtf.splice(j, 1); mtf.unshift(v); sel[i] = v; }
      const size = seq.length + 2;
      const tabs = [];
      for (let t = 0; t < nTab; t++) {
        const len = new Uint8Array(size);
        let l = bits(5);
        for (let i = 0; i < size; i++) { for (;;) { if (l < 1 || l > 20) bad('độ dài mã'); if (!bits(1)) break; l += bits(1) ? -1 : 1; } len[i] = l; }
        const count = new Int32Array(22), perm = [];
        for (let b = 1; b <= 20; b++) for (let i = 0; i < size; i++) if (len[i] === b) { perm.push(i); count[b]++; }
        const limit = new Int32Array(22), base = new Int32Array(22);
        let code = 0, sum = 0, min = 0;
        for (let b = 1; b <= 20; b++) { if (count[b] && !min) min = b; base[b] = sum - code; code += count[b]; sum += count[b]; limit[b] = code; code <<= 1; }
        tabs.push({ limit, base, perm, min });
      }
      // Mã Huffman + MTF + RLE2 → tt (byte thấp)
      let n = 0, left = 0, si = 0, tab = null, run = 0, unit = 1;
      const freq = new Int32Array(256);
      for (;;) {
        if (!left) { if (si >= nSel) bad('hết bộ chọn'); tab = tabs[sel[si++]]; left = 50; }
        left--;
        let b = tab.min, c = bits(b);
        while (c >= tab.limit[b]) { if (++b > 20) bad('mã Huffman'); c = (c << 1) | bits(1); }
        const s = tab.perm[c + tab.base[b]];
        if (s === undefined) bad('mã Huffman');
        if (s < 2) { run += unit << s; unit <<= 1; if (run > tt.length) bad('khối quá dài'); continue; }
        if (run) { if (n + run > tt.length) bad('khối quá dài'); const v = seq[0]; freq[v] += run; tt.fill(v, n, n + run); n += run; run = 0; unit = 1; }
        if (s === size - 1) break;
        if (n >= tt.length) bad('khối quá dài');
        const v = seq[s - 1];
        for (let j = s - 1; j > 0; j--) seq[j] = seq[j - 1]; // nhanh hơn copyWithin với đoạn ngắn
        seq[0] = v;
        freq[v]++;
        tt[n++] = v;
      }
      if (orig >= n) bad('con trỏ gốc');
      const start = new Int32Array(256);
      for (let i = 1; i < 256; i++) start[i] = start[i - 1] + freq[i - 1];
      for (let i = 0; i < n; i++) tt[start[tt[i] & 255]++] |= i << 8;
      // RLE1 và CRC
      let out = Buffer.allocUnsafe(n + (n >> 2) + 1024), o = 0, sum = 0xffffffff, p = tt[orig] >>> 8, same = 0, prev = -1;
      for (let i = 0; i < n; i++) {
        const e = tt[p], v = e & 255;
        p = e >>> 8;
        const reps = same === 4 ? v : 1, ch = same === 4 ? prev : v;
        if (o + reps > out.length) out = Buffer.concat([out.subarray(0, o)], out.length * 2 + 256);
        for (let k = 0; k < reps; k++) { out[o++] = ch; sum = (sum << 8) ^ CRC[(sum >>> 24) ^ ch]; }
        if (same === 4) { same = 0; prev = -1; } else { same = v === prev ? same + 1 : 1; prev = v; }
      }
      if ((~sum >>> 0) !== crc) bad('sai CRC');
      yield out.subarray(0, o);
    }
    have = 0; // luồng kết thúc ở ranh giới byte
  }
}

/** Chia dòng trên các mẩu Buffer (không giữ cả tệp trong bộ nhớ). onLine(Buffer) cho từng dòng không trống. */
export function lineSplitter(onLine) {
  let rest = null;
  return {
    push(chunk) {
      const b = rest ? Buffer.concat([rest, chunk]) : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.length);
      let s = 0;
      for (let i; (i = b.indexOf(10, s)) >= 0; s = i + 1) if (i > s) onLine(b.subarray(s, i));
      rest = s < b.length ? Buffer.from(b.subarray(s)) : null;
    },
    end() { if (rest) onLine(rest); rest = null; },
  };
}

// ---------- Nghĩa Việt ----------
/** Từ loại của kaikki → từ loại ngắn; không có trong bảng (name, character, suffix…) thì bỏ. */
export const POS_MAP = {
  noun: 'n', verb: 'v', adj: 'adj', adv: 'adv', prep: 'prep', postp: 'prep', conj: 'conj', phrase: 'phr', prep_phrase: 'phr', proverb: 'phr',
  pron: 'pron', det: 'det', article: 'det', num: 'num', intj: 'interj', particle: 'part',
};
const CORE_POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj'];
const BAD_TAGS = new Set(['archaic', 'obsolete', 'rare', 'dialectal', 'vulgar', 'offensive', 'derogatory', 'slur', 'ethnic', 'romanization', 'nonstandard', 'misspelling']);
// Chiều ngược (từ tiếng Việt → tiếng Anh) kén hơn: bỏ cả tiếng địa phương, văn chương, tiếng lóng
const BAD_TAGS_REVERSE = new Set([...BAD_TAGS, 'literary', 'dated', 'slang', 'Internet', 'Central', 'Northern', 'Southern', 'North-Central', 'in-compounds', 'figuratively', 'euphemistic',
  'humorous', 'historical', 'poetic', 'childish', 'form-of', 'alt-of', 'abbreviation', 'Hà-Nội', 'Nghệ-An', 'Huế', 'Overseas']);
const RUDE_VI = /(?<!\p{L})(địt|đụ|lồn|cặc|buồi|đéo|đĩ|điếm|cứt|ỉa|đái|chó đẻ|mẹ kiếp|khốn nạn|hiếp dâm|cưỡng hiếp|loạn luân|thủ dâm|khiêu dâm|làm tình|giao cấu|giết|tự tử|tự sát)(?!\p{L})/iu;
const RUDE_EN = /\b(f+u+c+k\w*|shit\w*|bitch\w*|ass|asses|asshole\w*|bastards?|damn\w*|goddamn\w*|crap|piss\w*|cunts?|dicks?|cocks?|pussy|sluts?|whores?|prostitut\w*|brothels?|porn\w*|sex\w*|nude|naked|breasts?|penis\w*|vagina\w*|condoms?|orgasm\w*|masturbat\w*|boobs?|nigg\w*|fag\w*|retard(?:ed|s)?|heroin|cocaine|stab\w*|corpses?|hang(?:ed)? (?:him|her|my)self|torture\w*|slaves?|nazis?|hitler|hell|idiots?|stupid|moron\w*|drunk\w*|guns?|fart\w*|poop\w*|affairs? with)\b/i;
const hasTag = (x, set) => [...arr(x && x.tags), ...arr(x && x.raw_tags)].some((t) => set.has(t));

/** Một nghĩa Việt sạch: NFC, bỏ ngoặc và dấu cuối; có chữ Hán/Nôm, ký hiệu lạ, lời nhắc của Wiktionary hoặc quá dài thì ''. */
export function cleanVi(s) {
  const t = oneLine(s).replace(/\s*[([][^()[\]]*[)\]]\s*/g, ' ').replace(/\s+([,;.])/g, '$1').replace(/^[\s,;:.–-]+|[\s,;:.–-]+$/g, '').replace(/\s+/g, ' ');
  if (!t || t.length > 60 || !/^[\p{Script=Latin}\d ,;.'’%/-]+$/u.test(t) || !/\p{L}/u.test(t)) return '';
  if (/\b(see|please|translation|verify|needed)\b/i.test(t) || RUDE_VI.test(t)) return '';
  return t;
}

const TONE = /[\u0300\u0301\u0303\u0309\u0323]/g;
/** Khoá so trùng: không phân biệt hoa thường và chỗ đặt dấu thanh (hóa ≡ hoá, thủy ≡ thuỷ). */
export const viKey = (s) => oneLine(s).toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter(Boolean)
  .map((w) => { const d = w.normalize('NFD'); return d.replace(TONE, '') + (d.match(TONE) || []).join(''); }).join(' ');

const cut = (s, n) => {
  const t = oneLine(s);
  if (t.length <= n) return t;
  const c = t.slice(0, n - 1);
  return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)).replace(/[,;:\s(]+$/, '')}…`;
};

const isVi = (x) => x && (x.lang_code === 'vi' || x.code === 'vi');
const KEY_VI = Buffer.from('"vi"');

/** Dòng JSONL tiếng Anh của kaikki → bản rút gọn chỉ có bản dịch tiếng Việt { word, pos, lang_code, translations, senses } | null. */
export function slimEnglish(line) {
  if (Buffer.isBuffer(line) ? line.indexOf(KEY_VI) < 0 : !String(line).includes('"vi"')) return null;
  let e;
  try { e = JSON.parse(line.toString()); } catch { return null; }
  if (!e || e.lang_code !== 'en' || !e.word || !e.pos) return null;
  const pick = (list) => arr(list).filter(isVi).map((t) => ({ lang_code: 'vi', ...(t.sense ? { sense: t.sense } : {}), word: t.word, ...(t.tags ? { tags: t.tags } : {}), ...(t.raw_tags ? { raw_tags: t.raw_tags } : {}) }))
    .filter((t) => t.word);
  const translations = pick(e.translations);
  const senses = arr(e.senses).map((s) => ({ glosses: arr(s.glosses).slice(-1), ...(s.tags ? { tags: s.tags } : {}), translations: pick(s.translations) })).filter((s) => s.translations.length);
  return translations.length || senses.length ? { word: e.word, pos: e.pos, lang_code: 'en', ...(translations.length ? { translations } : {}), senses } : null;
}

/** Nhóm bản dịch của một mục đã rút gọn theo nghĩa: [{ en, vi: [từ…] }], giữ thứ tự Wiktionary, bỏ nghĩa cổ/tục. */
export function sensesOf(entry) {
  const groups = new Map();
  const add = (t, gloss) => {
    if (hasTag(t, BAD_TAGS)) return;
    const vi = cleanVi(t.word);
    if (!vi || viKey(vi) === viKey(entry.word)) return;
    const en = oneLine(t.sense || gloss);
    const g = groups.get(en) || { en, vi: [] };
    if (!g.vi.some((x) => viKey(x) === viKey(vi))) g.vi.push(vi);
    groups.set(en, g);
  };
  for (const s of arr(entry.senses)) if (!hasTag(s, BAD_TAGS)) for (const t of arr(s.translations)) add(t, arr(s.glosses).at(-1));
  for (const t of arr(entry.translations)) add(t, '');
  return [...groups.values()].filter((g) => !/^\s*\((?:[^)]*\b)?(obsolete|archaic|vulgar|offensive)\b/i.test(g.en));
}

/**
 * Gom nghĩa cho tập lemma. add(entry): mục tiếng Anh đã rút gọn; từ viết hoa (January, Internet) chỉ dùng khi không có mục viết
 * thường. result(): Map lemma → { pos: [{ en, vi: [] }] }.
 */
export function createMeanings(lemmas) {
  const lower = new Map(), upper = new Map();
  return {
    add(entry) {
      const key = coreKey(entry.word);
      if (!lemmas.has(key)) return;
      const exact = String(entry.word).normalize('NFC').replace(/’/g, "'") === key;
      const pos = POS_MAP[entry.pos] || (!exact && entry.pos === 'name' ? 'n' : '');
      if (!pos) return;
      const list = sensesOf(entry);
      if (!list.length) return;
      const map = exact ? lower : upper;
      const e = map.get(key) || {};
      (e[pos] ||= []).push(...list);
      map.set(key, e);
    },
    result() {
      const out = new Map();
      for (const [k, e] of [...upper, ...lower]) { // mục viết thường ghi đè
        const m = {};
        for (const [pos, list] of Object.entries(e)) {
          const kept = [], seen = new Set();
          for (const g of list) {
            const vi = g.vi.filter((v) => !seen.has(viKey(v)));
            if (!vi.length) continue;
            vi.forEach((v) => seen.add(viKey(v)));
            kept.push({ en: g.en, vi });
          }
          if (kept.length) m[pos] = kept;
        }
        if (Object.keys(m).length) out.set(k, m);
      }
      return out;
    },
  };
}

/**
 * Chiều ngược: mục từ tiếng Việt của en.wiktionary có chú nghĩa đúng bằng lemma ("to postpone", "office") → nghĩa Việt của lemma.
 * Chỉ nhận khi cả một vế của chú nghĩa là lemma; động từ phải có "to". posOf(lemma): từ loại trong lõi (trống: không lọc).
 */
export function createReverse(lemmas, posOf = () => []) {
  const found = new Map();
  return {
    add(line) {
      let e;
      try { e = typeof line === 'object' && !Buffer.isBuffer(line) ? line : JSON.parse(line.toString()); } catch { return; }
      const pos = e && e.lang_code === 'vi' ? POS_MAP[e.pos] : '';
      if (!pos || !CORE_POS.includes(pos)) return;
      const vi = cleanVi(e.word);
      if (!vi) return;
      arr(e.senses).forEach((s, si) => {
        if (s.form_of || s.alt_of || hasTag(s, BAD_TAGS_REVERSE)) return;
        const gloss = oneLine(arr(s.glosses).at(-1)).replace(/[.;,]+$/, '');
        // Ngoặc đầu dòng hạn định cả nghĩa, ngoặc giữa dòng hạn định vế đó ("overdue (of pregnancy)"): không coi là nghĩa chung
        if (/^\(/.test(gloss)) return;
        const parts = gloss.replace(/\([^()]*\)/g, (x) => x.replace(/[;,]/g, ' ')).split(/[;,]/).map((p) => p.trim()).filter(Boolean);
        if (parts.length > 6) return;
        let verb = false;
        parts.forEach((part, pi) => {
          const to = /^to\s+/i.test(part);
          verb ||= to;
          if (pos === 'v' ? !verb : to) return;
          const key = coreKey(part.replace(pos === 'v' ? /^to\s+/i : /^(?:an?|the)\s+/i, ''));
          if (!lemmas.has(key) || key === coreKey(vi)) return;
          const have = posOf(key);
          if (have.length && !have.includes(pos)) return;
          const score = si * 2 + pi + (/^\p{Lu}/u.test(vi) ? 3 : 0);
          const slot = found.get(key) || {};
          (slot[pos] ||= []).push({ vi, score });
          found.set(key, slot);
        });
      });
    },
    result() {
      const out = new Map();
      for (const [k, slot] of found) {
        const m = {};
        for (const [pos, list] of Object.entries(slot)) {
          const seen = new Set();
          const top = list.map((x, i) => ({ ...x, i })).sort((a, b) => a.score - b.score || a.i - b.i)
            .filter((x) => x.score <= 4 && !seen.has(viKey(x.vi)) && seen.add(viKey(x.vi))).map((x) => x.vi);
          if (top.length) m[pos] = top;
        }
        if (Object.keys(m).length) out.set(k, m);
      }
      return out;
    },
  };
}

const SPELLING = [[/isation$/, 'ization'], [/ise$/, 'ize'], [/iser$/, 'izer'], [/yse$/, 'yze'], [/our$/, 'or'], [/ourite$/, 'orite'], [/tre$/, 'ter']];
/** Nghĩa của cách viết Anh/Mỹ kia cho lemma chưa có nghĩa (organise ← organize); cả hai phải là lemma. Trả số lemma được bù. */
export function shareSpellings(map, lemmas) {
  const { MAP = {} } = loadDomain(['js/core/namespace.js', 'js/domain/brit-am.js']).britAm || {};
  const pairs = Object.entries(MAP);
  for (const w of lemmas) if (w.length > 5) for (const [re, to] of SPELLING) if (re.test(w)) pairs.push([w, w.replace(re, to)]);
  let n = 0;
  for (const [uk, us] of pairs) {
    for (const [a, b] of [[uk, us], [us, uk]]) if (lemmas.has(a) && lemmas.has(b) && !map.has(a) && map.has(b)) { map.set(a, map.get(b)); n++; }
  }
  return n;
}

// ---------- Tatoeba ----------
/** Dòng *_sentences_detailed.tsv: id, ngôn ngữ, câu, tác giả → { id, text, by } | null. */
export function parseSentence(line) {
  const c = line.toString().split('\t');
  return c.length >= 3 && /^\d+$/.test(c[0]) ? { id: Number(c[0]), text: oneLine(c[2]), by: c[3] && c[3] !== '\\N' ? c[3] : '' } : null;
}

const VI_MARK = /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
/** Cặp câu dùng được: câu Anh 25–110 ký tự, trọn câu, một câu; câu Việt có dấu; không tục, không bạo lực. */
export function goodPair(en, vi) {
  const a = oneLine(en), b = oneLine(vi);
  if (a.length < 25 || a.length > 110 || b.length < 8 || b.length > 150) return false;
  if (!/^["“]?[A-Z]/.test(a) || !/[.?!]["”]?$/.test(a) || !/[.?!…]["”]?$/.test(b) || /[.?!]\s+\S/.test(a.replace(/\b(Mr|Mrs|Ms|Dr|St|a\.m|p\.m)\./g, '$1'))) return false;
  if (!VI_MARK.test(b) || !/^[\p{Script=Latin}\p{N}\p{P}\p{Zs}$€£%+=°]+$/u.test(b) || !/^[\x20-\x7e’‘“”–—éèêñçà£€]+$/i.test(a)) return false;
  return !RUDE_EN.test(a) && !RUDE_VI.test(b);
}

/**
 * Gắn câu song ngữ vào lemma: pairs [{ en: {id,text,by}, vi: {id,text,by} }] → Map lemma → [chỉ số trong pairs] (tối đa max, điểm cao
 * trước). Dạng biến đổi chỉ tính khi rõ thuộc một lemma ("left" là từ riêng nên không tính cho leave).
 */
export function pickExamples(pairs, core, { max = 2 } = {}) {
  const rank = loadDomain(['js/core/namespace.js', 'js/domain/dict-rank.js']).dictRank;
  const forms = inflectionIndex(core);
  const cands = new Map();
  pairs.forEach((p, i) => {
    const done = new Set();
    for (const raw of p.en.text.replace(/[’‘]/g, "'").match(/[A-Za-zé]+(?:['-][A-Za-z]+)*/g) || []) {
      const w = coreKey(raw).replace(/'s$/, '');
      const lemma = own(core.w, w) ? w : (forms.get(w) || []).length === 1 ? forms.get(w)[0] : '';
      // Viết hoa giữa câu là tên riêng (Bill, Rose), trừ khi cả từ điển lẫn câu đều dùng như từ thường
      if (!lemma || done.has(lemma) || (/^[A-Z]/.test(raw) && !p.en.text.startsWith(raw) && raw !== 'I')) continue;
      done.add(lemma);
      const r = rank.acceptExample({ en: p.en.text, source: 'tatoeba' }, { profile: 'dict', word: lemma, forms: [w, lemma] });
      if (!r.ok || r.score < 6) continue;
      const list = cands.get(lemma) || [];
      list.push({ i, score: r.score });
      cands.set(lemma, list);
    }
  });
  const out = new Map();
  for (const [lemma, list] of cands) {
    list.sort((a, b) => b.score - a.score || pairs[a.i].en.text.length - pairs[b.i].en.text.length || pairs[a.i].en.id - pairs[b.i].en.id);
    const kept = [];
    for (const c of list) {
      if (kept.length >= max) break;
      if (!kept.some((k) => rank.isDuplicate(pairs[k].en.text, pairs[c.i].en.text))) kept.push(c.i);
    }
    if (kept.length) out.set(lemma, kept);
  }
  return out;
}

// ---------- Ghép và ghi ----------
/** Các bậc rút gọn theo thứ tự khi vượt trần: số nghĩa mỗi từ loại, số từ mỗi nghĩa, độ dài chú nghĩa Anh, số ví dụ. */
export const TIERS = [
  { senses: 5, terms: 4, gloss: 90, ex: 2 }, { senses: 4, terms: 3, gloss: 70, ex: 2 }, { senses: 4, terms: 3, gloss: 60, ex: 1 },
  { senses: 3, terms: 2, gloss: 40, ex: 1 }, { senses: 2, terms: 2, gloss: 0, ex: 0 },
];

/** Dựng đối tượng TA_DICT_VI theo một bậc rút gọn. */
export function assemble({ lemmas, meanings, reverse = new Map(), pairs = [], picks = new Map() }, tier = TIERS[0], { generatedAt = '', sources = [] } = {}) {
  const entries = {}, examples = [], at = new Map(), authors = [], who = new Map();
  const author = (name) => { if (!who.has(name)) { who.set(name, authors.length); authors.push(name); } return who.get(name); };
  const stats = { lemmas: lemmas.size, withVi: 0, direct: 0, reverseOnly: 0, withExamples: 0, senses: 0, examples: 0 };
  for (const k of [...lemmas].sort()) {
    const m = {}, r = {};
    for (const [pos, list] of Object.entries(meanings.get(k) || {})) m[pos] = list.slice(0, tier.senses).map((g) => [g.vi.slice(0, tier.terms).join(', '), ...(g.en && tier.gloss ? [cut(g.en, tier.gloss)] : [])]);
    for (const [pos, list] of Object.entries(reverse.get(k) || {})) if (!m[pos]) r[pos] = list.slice(0, tier.terms);
    const x = (picks.get(k) || []).slice(0, tier.ex).map((i) => {
      if (!at.has(i)) {
        const { en, vi } = pairs[i];
        at.set(i, examples.length);
        examples.push([en.text, vi.text, en.id, vi.id, author(en.by), author(vi.by)]);
      }
      return at.get(i);
    });
    const e = { ...(Object.keys(m).length ? { m } : {}), ...(Object.keys(r).length ? { r } : {}), ...(x.length ? { x } : {}) };
    if (!Object.keys(e).length) continue;
    entries[k] = e;
    if (e.m || e.r) stats.withVi++;
    if (e.m) stats.direct++; else if (e.r) stats.reverseOnly++;
    if (x.length) stats.withExamples++;
    stats.senses += Object.values(m).reduce((n, l) => n + l.length, 0);
  }
  stats.examples = examples.length;
  return { version: VI_VERSION, generatedAt, sources, stats, authors, examples, entries };
}

const HEADER = '/* TỰ SINH bởi tools/dict-vi-build.mjs — KHÔNG SỬA TAY. Từ điển Anh–Việt offline của Nhịp; hình dữ liệu: tools/lib/dict-vi.mjs.\n'
  + ' * Nghĩa: Wiktionary qua kaikki.org (CC BY-SA 4.0). Câu ví dụ: Tatoeba (CC BY 2.0 FR). Ghi công: data/tu-dien-vi.NOTICE.md. */\n';
/** Đối tượng → nội dung tệp (script cổ điển, chạy được khi mở bằng file://). */
export const serializeVi = (dict) => `${HEADER}${PREFIX}${JSON.stringify(dict).replace(/[\u2028\u2029]/g, ' ')};\n`;

/** Nội dung tệp → đối tượng; sai dạng thì ném lỗi. */
export function parseVi(text) {
  const at = String(text || '').indexOf(PREFIX);
  if (at < 0) throw new Error(`không phải tệp từ điển Việt (thiếu "${PREFIX.trim()}")`);
  const d = JSON.parse(String(text).slice(at + PREFIX.length).replace(/;\s*$/, ''));
  if (!d || typeof d.entries !== 'object' || !d.entries) throw new Error('từ điển Việt thiếu "entries"');
  return d;
}

/** Ghép theo bậc đầy đủ nhất còn vừa trần maxBytes → { dict, text, bytes, tier }; bậc gọn nhất vẫn quá thì ném lỗi. */
export function fitToSize(parts, meta = {}, { maxBytes = MAX_BYTES } = {}) {
  let bytes = 0;
  for (let tier = 0; tier < TIERS.length; tier++) {
    const dict = assemble(parts, TIERS[tier], meta);
    const text = serializeVi(dict);
    bytes = Buffer.byteLength(text);
    if (bytes <= maxBytes) return { dict, text, bytes, tier };
  }
  throw new Error(`từ điển Việt vẫn ${bytes} byte sau khi rút gọn hết mức (trần ${maxBytes})`);
}
