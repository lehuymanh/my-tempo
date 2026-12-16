/**
 * Phiên âm IPA tự động cho từ vựng (ADR-004 quyết định 1; ADR-005 §1.6 và docs/luu-tru/ke-hoach-v3.md §A2: phiên âm chuẩn xác).
 *
 * Nguồn chính: mục "Pronunciation" tiếng Anh trên Wiktionary (cùng trang mà lệnh audio đã đọc; 50 từ một yêu cầu):
 * có trọng âm, ghi rõ giọng (RP/UK, GA/US) và nhiều khi tách theo loại từ (record: danh từ /ˈrekɔːd/, động từ /rɪˈkɔːd/).
 *
 * Quy ước đích: kiểu Oxford Learner's (OALD), là kiểu sách TOEIC ở Việt Nam in và kiểu content/examples/ đang dùng
 * (/ˈkwɔːrtərli/, /hoʊst/). Phụ âm p b t d k g tʃ dʒ f v θ ð s z ʃ ʒ h m n ŋ l r j w. Nguyên âm Anh ɪ e æ ɒ ʌ ʊ ə iː ɑː ɔː uː
 * ɜː eɪ aɪ ɔɪ əʊ aʊ ɪə eə ʊə, Mỹ ɪ e æ ɑː ʌ ʊ ə iː ɔː uː ɜːr ər eɪ aɪ ɔɪ oʊ aʊ (ɪr er ʊr), yếu i u. Giữ dấu dài ở cả hai
 * giọng; ˈ ˌ đặt trước âm tiết; không dấu chấm âm tiết, âm vỗ, l tối, dấu nối; phụ âm âm tiết viết əl ən əm; âm tuỳ chọn
 * trong ngoặc mở thành dạng đầy đủ (riêng (r) của giọng Anh thì bỏ); từ một âm tiết không ghi trọng âm.
 *
 * Chuẩn hoá bằng bộ tách ký hiệu (tokenizeIpa, khớp dài nhất trên bảng ký hiệu cố định) rồi ánh xạ theo từng nguồn:
 * Wiktionary RP/GA (normalizeIpa), CMUdict ARPAbet (fromArpabet), Britfone (fromBritfone); hai nguồn sau đánh dấu
 * trọng âm trên nguyên âm nên được tách âm tiết theo khởi âm tối đa để đưa ˈ ˌ ra trước âm tiết.
 * Kiểm chéo (crossCheck): cách đọc Wiktionary (chọn theo từ loại) so với nhân chứng độc lập cùng giọng trong lõi từ
 * điển data/tu-dien-loi.js (CMUdict cho giọng Mỹ, Britfone cho giọng Anh): khớp thì "đã kiểm chéo", lệch thì gắn cờ
 * kèm lý do cụ thể, không có nhân chứng thì "một nguồn".
 *
 * Nguồn dự phòng offline: âm vị của giọng Microsoft trên máy (sapiToIpa), KHÔNG có trọng âm.
 * Mọi hàm ở đây là hàm thuần trên chuỗi (test không cần mạng).
 */
import { pronOf, inflectionIndex, coreKey, entryOf } from './dict-core.mjs';

// ---------- Mẫu wikitext ----------
/** Nội dung các mẫu {{…}} (mọi độ sâu), kèm vị trí; không gồm dấu ngoặc. */
export function templates(text) {
  const out = [], stack = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { stack.push(i + 2); i++; } else if (text[i] === '}' && text[i + 1] === '}' && stack.length) {
      const start = stack.pop();
      out.push({ body: text.slice(start, i), start: start - 2, end: i + 2 });
      i++;
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

function splitParams(body) {
  const parts = [];
  let cur = '', depth = 0, link = 0;
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '{{' || two === '[[' || (two === '}}' && depth) || (two === ']]' && link)) {
      if (two === '{{') depth++; else if (two === '[[') link++; else if (two === '}}') depth--; else link--;
      cur += two;
      i++;
    } else if (body[i] === '|' && !depth && !link) { parts.push(cur); cur = ''; } else cur += body[i];
  }
  parts.push(cur);
  return parts;
}

/** Tên mẫu (chữ thường) và tham số: { name, pos: [vị trí…], named: { tên: giá trị } }. */
export function params(body) {
  const [name, ...rest] = splitParams(body);
  const pos = [], named = {};
  for (const p of rest) {
    const m = p.match(/^\s*([a-z][\w-]*)\s*=([\s\S]*)$/i);
    if (m) named[m[1].toLowerCase()] = m[2].trim(); else pos.push(p.trim());
  }
  return { name: name.trim().toLowerCase().replace(/_/g, ' '), pos, named };
}

// ---------- Nhãn giọng, loại từ ----------
const ACCENT_TOKENS = [
  [/^(rp|uk|u k|gb|british|british english|received pronunciation|ssb|standard southern british|southern england|england)$/, 'uk'],
  [/^(ga|us|u s|usa|genam|general american|american|north america|north american|american english)$/, 'us'],
  [/^(au|aus|australia|australian|general australian)$/, 'au'],
  [/^(ca|can|canada|canadian|canadian english)$/, 'ca'],
];
const stripWiki = (s) => String(s || '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '');

// Nhãn chỉ vùng hoặc biến thể khác (không phải giọng chuẩn Anh/Mỹ): 'other'. Nhãn hiện tượng ngữ âm
// ("yod-coalescence", "rhotic", "careful speech") không phải giọng: bỏ qua, để dùng nhãn giọng của dòng cha.
const REGIONAL = /\b(southern|northern|north|south|east|west|midwest|new england|new york|scotland|scottish|ireland|irish|ulster|wales|welsh|nz|new zealand|india|indian|indic|pakistan|singapore|malaysia|philippines|hk|hong kong|nigeria|ghana|kenya|south africa|jamaica|caribbean|aave|appalachian|cockney|estuary|geordie|scouse|yorkshire|lancashire|obsolete|archaic|dated|nonstandard|dialectal|rare|regional|some|older|hiberno|inland|canadian raising)\b/;

/** Giọng trong một nhãn Wiktionary ("RP,GA,CA", "UK and US", "Southern US"): mảng 'uk'|'us'|'au'|'ca'|'other'. */
export function accentSet(s) {
  const out = new Set();
  for (const raw of stripWiki(s).split(/\s*(?:,|;|\band\b|\/)\s*/i)) {
    const t = raw.toLowerCase().replace(/<[^>]*>/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const hit = ACCENT_TOKENS.find(([re]) => re.test(t));
    if (hit) out.add(hit[1]); else if (REGIONAL.test(t)) out.add('other');
  }
  return [...out];
}

const POS_WORD = [[/\bnouns?\b/, 'n'], [/\bverbs?\b/, 'v'], [/\badjectives?\b/, 'adj'], [/\badverbs?\b/, 'adv']];
/** Loại từ ghi trong nhãn ("noun", "(verb)", {{q|adjective}}): 'n' | 'v' | 'adj' | 'adv' | ''. */
export function posLabel(s) {
  const t = stripWiki(s).toLowerCase();
  const hits = new Set(POS_WORD.filter(([re]) => re.test(t)).map(([, p]) => p));
  return hits.size === 1 ? [...hits][0] : '';
}

/** Tiêu đề mục từ loại trên Wiktionary → "pos" của thẻ. */
export const HEAD_POS = { noun: 'n', 'proper noun': 'n', verb: 'v', adjective: 'adj', adverb: 'adv', preposition: 'prep', conjunction: 'conj', phrase: 'phr', idiom: 'phr', 'prepositional phrase': 'phr' };
const LABEL_TEMPLATES = new Set(['a', 'accent', 'lb', 'lbl', 'label', 'q', 'qualifier', 'qual', 'i', 'qq', 'sense', 's', 'gloss', 'gl']);

// ---------- Mục tiếng Anh ----------
/** Phần "==English==" của trang (tới tiêu đề cấp 2 kế tiếp). */
export function englishSection(wikitext) {
  const t = String(wikitext || '');
  const m = t.match(/^==\s*English\s*==\s*$/m);
  if (!m) return '';
  const rest = t.slice(m.index + m[0].length);
  const next = rest.search(/^==[^=].*==\s*$/m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** Nhãn giọng và loại từ của một dòng (không tính mẫu IPA và audio). */
function lineLabels(line, ts) {
  const accents = new Set();
  let pos = '';
  for (const t of ts) {
    const p = params(t.body);
    if (p.name === 'ipa' || p.name === 'audio' || p.name === 'audio-ipa') continue;
    if (LABEL_TEMPLATES.has(p.name)) {
      const words = p.pos.filter((x) => x.toLowerCase() !== 'en');
      for (const w of words) {
        const ps = posLabel(w);
        if (ps) pos = ps; else if (['a', 'accent', 'lb', 'lbl', 'label'].includes(p.name)) accentSet(w).forEach((a) => accents.add(a));
      }
    }
    if (p.named.a) { // {{enPR|…|a=RP}}; {{enPR|…|a=noun}} là loại từ
      const ps = posLabel(p.named.a);
      if (ps) pos = ps; else accentSet(p.named.a).forEach((a) => accents.add(a));
    }
  }
  pos = pos || posLabel(line.replace(/\{\{[^{}]*\}\}/g, ' '));
  return { accents: [...accents], pos };
}

const isPhonemic = (v) => /^\/.+\/$/.test(v) && !/^\/[-–]|[-–]\/$/.test(v); // bỏ [..] (hẹp) và mảnh "/ɹə-/"

/**
 * Các cách đọc IPA tiếng Anh trên trang: [{ ipa, accents: [...], pos, blockPos: [...], order }].
 * accents rỗng: không ghi giọng (dùng chung). pos: loại từ ghi trên dòng (hoặc dòng cha "* {{a|en|noun}}:").
 * blockPos: loại từ của cùng khối "Etymology N" khi mỗi gốc từ có mục Pronunciation riêng.
 */
export function pronunciations(wikitext) {
  const sec = englishSection(wikitext);
  if (!sec) return [];
  const heads = [...sec.matchAll(/^(={3,})\s*([^=]+?)\s*\1\s*$/gm)].map((m) => ({ level: m[1].length, title: m[2].trim().toLowerCase(), at: m.index }));
  const etyms = heads.filter((h) => /^etymology( \d+)?$/.test(h.title) && h.level === 3);
  const blocks = etyms.length > 1
    ? [{ from: 0, to: etyms[0].at, shared: true }, ...etyms.map((e, i) => ({ from: e.at, to: i + 1 < etyms.length ? etyms[i + 1].at : sec.length }))]
    : [{ from: 0, to: sec.length, shared: true }];
  const out = [];
  for (const b of blocks) {
    const text = sec.slice(b.from, b.to);
    const blockPos = b.shared ? [] : [...new Set(heads.filter((h) => h.at >= b.from && h.at < b.to && HEAD_POS[h.title]).map((h) => HEAD_POS[h.title]))];
    const ctx = []; // nhãn theo cấp gạch đầu dòng: "* {{a|en|noun}}:" áp cho các dòng "**" bên dưới
    for (const line of text.split('\n')) {
      const depth = (line.match(/^\*+/) || [''])[0].length;
      if (!depth) { if (/^=/.test(line)) ctx.length = 0; continue; }
      ctx.length = depth - 1;
      const inherited = ctx.filter(Boolean).reduce((acc, c) => ({ accents: c.accents.length ? c.accents : acc.accents, pos: c.pos || acc.pos }), { accents: [], pos: '' });
      const ts = templates(line);
      const own = lineLabels(line, ts);
      const here = { accents: own.accents.length ? own.accents : inherited.accents, pos: own.pos || inherited.pos };
      const ipas = ts.map((t) => params(t.body)).filter((p) => p.name === 'ipa' && (p.pos[0] || '').toLowerCase() === 'en');
      if (!ipas.length) {
        if (!ts.some((t) => /^audio/i.test(t.body.trim()))) ctx[depth - 1] = own;
        continue;
      }
      ctx[depth - 1] = here;
      for (const p of ipas) {
        const ownA = [p.named.a, p.named.aa].filter(Boolean).join(',');
        const ownAcc = accentSet(ownA);
        const acc = ownAcc.length ? ownAcc : here.accents; // "a=yod-coalescence": giữ giọng của dòng cha
        const pos = posLabel([p.named.q, p.named.qq, ownA].filter(Boolean).join(' ')) || here.pos;
        p.pos.slice(1).forEach((v, i) => {
          if (!isPhonemic(v)) return;
          const a2 = p.named[`a${i + 1}`] && accentSet(p.named[`a${i + 1}`]).length ? accentSet(p.named[`a${i + 1}`]) : acc;
          const q2 = posLabel(p.named[`q${i + 1}`] || p.named[`qq${i + 1}`] || '') || pos;
          out.push({ ipa: v, accents: a2, pos: q2, blockPos, block: b.from, order: out.length });
        });
      }
    }
  }
  return out;
}

// ---------- Bảng ký hiệu và bộ tách ----------
/** Phụ âm của quy ước đích (24). */
export const CONSONANTS = ['p', 'b', 't', 'd', 'k', 'g', 'tʃ', 'dʒ', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'm', 'n', 'ŋ', 'l', 'r', 'j', 'w'];
/** Nguyên âm của quy ước đích theo giọng (Mỹ: ɜː chỉ đứng trước r; ɪr er ʊr là nguyên âm + r). */
export const VOWELS = {
  uk: ['ɪ', 'e', 'æ', 'ɒ', 'ʌ', 'ʊ', 'ə', 'iː', 'ɑː', 'ɔː', 'uː', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'əʊ', 'aʊ', 'ɪə', 'eə', 'ʊə', 'i', 'u'],
  us: ['ɪ', 'e', 'æ', 'ɑː', 'ʌ', 'ʊ', 'ə', 'iː', 'ɔː', 'uː', 'ɜː', 'eɪ', 'aɪ', 'ɔɪ', 'oʊ', 'aʊ', 'i', 'u'],
};
// Mọi ký hiệu mà bộ tách nhận ra (đích và nguồn: Wiktionary rộng/hẹp, Britfone, CMUdict đã đổi); nhiều ký tự khớp trước
const SRC_VOWELS = [
  'eɪ', 'aɪ', 'ɔɪ', 'oʊ', 'əʊ', 'aʊ', 'ɪə', 'eə', 'ɛə', 'ʊə', 'ɑɪ', 'ɑʊ', 'ɐʊ', 'ɛɪ', 'əɪ', 'oɪ', 'ɔʊ',
  'ɜː', 'ɑː', 'ɔː', 'iː', 'uː', 'ɛː', 'ɒː', 'æː', 'ɪː', 'ʊː', 'oː', 'eː', 'ʌː', 'əː', 'ɐː', 'ɝː', 'ʉː', 'ɨː',
  'i', 'ɪ', 'e', 'ɛ', 'æ', 'a', 'ɑ', 'ɒ', 'ɔ', 'o', 'ʌ', 'ɐ', 'ə', 'ɜ', 'ɝ', 'ɚ', 'ʊ', 'u', 'ɨ', 'ᵻ', 'ʉ', 'ᵿ', 'ɵ', 'ɘ', 'ɞ', 'ɯ', 'ɤ', 'ø', 'œ',
];
const SRC_CONSONANTS = ['tʃ', 'dʒ', 'p', 'b', 't', 'd', 'k', 'g', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'ɦ', 'm', 'ɱ', 'n', 'ɲ', 'ŋ', 'l', 'ɫ', 'ɬ', 'r', 'ɹ', 'ɻ', 'ɾ', 'ʁ', 'j', 'w', 'ʍ', 'x', 'ç', 'ʔ'];
const VOWEL_SET = new Set(SRC_VOWELS);
const CONS_SET = new Set(SRC_CONSONANTS);
const SYMBOLS = [...SRC_VOWELS, ...SRC_CONSONANTS].sort((a, b) => b.length - a.length);
const SKIP = new Set(['.', '‿', '|', '‖', '-', '·', '/', '[', ']']);

/** Loại của một ký hiệu: 'V' nguyên âm (hạt nhân), 'C' phụ âm, 'S' trọng âm, 'W' ranh giới từ, '?' lạ. */
export function ipaKind(t) {
  if (t === 'ˈ' || t === 'ˌ') return 'S';
  if (t === ' ') return 'W';
  if (VOWEL_SET.has(t)) return 'V';
  if (CONS_SET.has(t)) return 'C';
  return '?';
}

/**
 * Tách chuỗi IPA thành ký hiệu theo khớp dài nhất trên bảng cố định: "eɪ", "tʃ", "iː" là một ký hiệu; dấu chấm âm tiết
 * là ranh giới nên "t.ʃ" (nutshell) thành t + ʃ, không thành tʃ. Dấu dài, dấu phụ đi theo ký hiệu trước ("nː" là ký hiệu
 * lạ để kiểm tra hợp lệ bắt). Kết quả không có dấu chấm và / [ ].
 */
export function tokenizeIpa(s) {
  const t = String(s ?? '').normalize('NFC').trim();
  const out = [];
  for (let i = 0; i < t.length;) {
    const ch = t[i];
    if (SKIP.has(ch)) { i++; continue; }
    if (ch === 'ˈ' || ch === 'ˌ' || ch === '(' || ch === ')') { out.push(ch); i++; continue; }
    if (/\s/.test(ch)) { if (out.length && out[out.length - 1] !== ' ') out.push(' '); i++; continue; }
    if (ch === 'ː' || ch === 'ˑ' || /\p{M}/u.test(ch)) {
      if (out.length && out[out.length - 1] !== ' ') out[out.length - 1] += ch; else out.push(ch);
      i++;
      continue;
    }
    const sym = SYMBOLS.find((x) => t.startsWith(x, i));
    if (sym) { out.push(sym); i += sym.length; continue; }
    out.push(ch);
    i++;
  }
  while (out[out.length - 1] === ' ') out.pop();
  return out;
}

// Dấu phụ bỏ khi chuẩn hoá: mũi hoá, vô thanh, hữu thanh (t̬), rất ngắn, lưỡi, nâng/hạ, trung tâm hoá (ɪ̈), phi âm tiết,
// bật hơi, hút môi, nối…
const DROP_MARKS = /[̴̥̬̘̙̝̞̟̠̯̰̃̆̈̽͜͡ʰʼʷˠˤ̢͈͓̹̜̤̚]/g;

/** Bước 1 của chuẩn hoá: NFC, bỏ / [ ], chữ ghép, dấu nối, âm tuỳ chọn, phụ âm âm tiết, dấu phụ. */
function cleanIpa(s, accent) {
  let t = String(s ?? '').normalize('NFC').trim().replace(/^[/[]+|[/\]]+$/g, '');
  t = t.replace(/ʧ/g, 'tʃ').replace(/ʤ/g, 'dʒ').replace(/ɡ/g, 'g').replace(/[͜͡‿ˑ]/g, '');
  t = t.replace(/ᵊ/g, '').replace(/ʳ/g, '(r)'); // âm chèn ᵊ (Cambridge) bỏ; r nhỏ là r tuỳ chọn
  // (ɹ), (r): giọng Mỹ giữ r, giọng Anh (và không rõ giọng) bỏ r nối
  t = t.replace(/\((ɹ|r)\)/g, accent === 'us' ? 'r' : '');
  // Âm tuỳ chọn khác: mở thành dạng đầy đủ (quy tắc chữ nghiêng của Longman Pronunciation Dictionary)
  t = t.replace(/[()]/g, '');
  // Phụ âm âm tiết: n̩ l̩ m̩ → ən əl əm; ɹ̩ → ər
  t = t.replace(/([nlmŋɫ])̩/g, 'ə$1').replace(/[ɹr]̩/g, 'ər').replace(/̩/g, '');
  return t.replace(DROP_MARKS, '');
}

const CONS_MAP = { 'ɹ': 'r', 'ɻ': 'r', 'ʁ': 'r', 'ɫ': 'l', 'ɬ': 'l', 'ɾ': 't', 'ʔ': 't', 'ʍ': 'w', 'ɦ': 'h', 'ɱ': 'm', 'x': 'k', 'ç': 'h' };
const US_V = {
  'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɒ': 'ɑː', 'ɒː': 'ɑː', 'əʊ': 'oʊ', 'ɐʊ': 'oʊ', 'ɔʊ': 'oʊ', 'ɛ': 'e', 'a': 'æ', 'æː': 'æ', 'ɐ': 'ʌ', 'ɐː': 'ɑː',
  'ʌː': 'ʌ', 'ɑɪ': 'aɪ', 'ɑʊ': 'aʊ', 'ɛɪ': 'eɪ', 'əɪ': 'aɪ', 'oɪ': 'ɔɪ', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ɘ': 'ɪ', 'ᵿ': 'ʊ', 'ɵ': 'ʊ', 'ɪː': 'iː',
  'ʊː': 'uː', 'eː': 'e', 'oː': 'ɔː', 'ɨː': 'iː', 'ʉː': 'uː',
};
const UK_V = {
  'ɝ': 'ɜː', 'ɝː': 'ɜː', 'ɜ': 'ɜː', 'əː': 'ɜː', 'ɚ': 'ə', 'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɒː': 'ɒ', 'ɛ': 'e', 'ɛə': 'eə', 'ɛː': 'eə', 'eː': 'eə',
  'a': 'æ', 'æː': 'æ', 'ɐ': 'ʌ', 'ɐː': 'ɑː', 'ʌː': 'ʌ', 'oʊ': 'əʊ', 'ɐʊ': 'əʊ', 'ɔʊ': 'əʊ', 'o': 'əʊ', 'ɑɪ': 'aɪ', 'ɑʊ': 'aʊ',
  'ɛɪ': 'eɪ', 'əɪ': 'aɪ', 'oɪ': 'ɔɪ', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ɘ': 'ɪ', 'ᵿ': 'ʊ', 'ɵ': 'ʊ', 'ɪː': 'iː', 'ʊː': 'uː', 'oː': 'ɔː', 'ɨː': 'iː', 'ʉː': 'uː',
};
const ANY_V = { 'ɛ': 'e', 'ɛə': 'eə', 'ɨ': 'ɪ', 'ᵻ': 'ɪ', 'ᵿ': 'ʊ' };

/** Trọng âm của từng nguyên âm: nguyên âm đầu tiên sau ˈ (1) hoặc ˌ (2); từ một nguyên âm không có dấu thì coi là nhấn. */
function stressOf(toks) {
  const st = new Array(toks.length).fill(0);
  let pending = 0, start = 0;
  const finish = (to) => {
    const vs = [];
    let marked = false;
    for (let j = start; j < to; j++) { const k = ipaKind(toks[j]); if (k === 'V') vs.push(j); if (k === 'S') marked = true; }
    if (!marked && vs.length === 1) st[vs[0]] = 1;
  };
  toks.forEach((t, i) => {
    const k = ipaKind(t);
    if (k === 'W') { finish(i); start = i + 1; pending = 0; } else if (k === 'S') pending = t === 'ˈ' ? 1 : 2;
    else if (k === 'V' && pending) { st[i] = pending; pending = 0; }
  });
  finish(toks.length);
  return st;
}

/** Ký hiệu âm kế tiếp trong cùng từ (bỏ qua dấu trọng âm), hoặc null. */
function nextPhone(toks, i) {
  for (let j = i + 1; j < toks.length; j++) {
    const k = ipaKind(toks[j]);
    if (k === 'W') return null;
    if (k !== 'S') return toks[j];
  }
  return null;
}
const isR = (t) => t === 'r' || t === 'ɹ' || t === 'ɻ';
const isV = (t) => t != null && ipaKind(t) === 'V';

/** Bước 3: ánh xạ ký hiệu nguồn (Wiktionary RP, GA hoặc không rõ giọng) sang quy ước đích. */
function mapTokens(toks, accent) {
  const st = stressOf(toks);
  const out = [];
  toks.forEach((t, i) => {
    const k = ipaKind(t);
    if (k !== 'V') { out.push(k === 'C' ? CONS_MAP[t] || t : t); return; }
    const next = nextPhone(toks, i);
    if (accent === 'us') {
      if (t === 'ɝ' || t === 'ɝː') { out.push('ɜː', 'r'); return; }
      if (t === 'ɚ') { out.push('ə', 'r'); return; }
      if (t === 'ɜ' || t === 'ɜː' || t === 'əː') { out.push('ɜː'); if (!isR(next)) out.push('r'); return; }
      if (t === 'ɪə') { out.push('ɪ'); if (!isR(next)) out.push('r'); return; }
      if (t === 'eə' || t === 'ɛə' || t === 'ɛː') { out.push('e'); if (!isR(next)) out.push('r'); return; }
      if (t === 'ʊə') { out.push('ʊ'); if (!isR(next)) out.push('r'); return; }
      if (t === 'o') { out.push(isR(next) ? 'ɔː' : 'oʊ'); return; }
      if (t === 'i') { out.push(st[i] ? 'iː' : 'i'); return; }
      // u yếu chỉ đứng trước nguyên âm (situation, influence); chỗ khác giữ uː (schedule /ˈskedʒuːl/, value /ˈvæljuː/)
      if (t === 'u' || t === 'ʉ') { out.push(st[i] ? 'uː' : isV(next) ? 'u' : 'uː'); return; }
      out.push(US_V[t] || t);
      return;
    }
    if (accent === 'uk') {
      if (t === 'i') { out.push(st[i] ? 'iː' : 'i'); return; }
      if (t === 'u' || t === 'ʉ') { out.push(st[i] ? 'uː' : 'u'); return; }
      // RP kiểu cũ ghi -ɪ cuối từ (privacy /ˈpɹɪv.ə.sɪ/): OALD viết i
      if (t === 'ɪ' && next === null && toks.slice(0, i).some(isV)) { out.push('i'); return; }
      out.push(UK_V[t] || t);
      return;
    }
    if (t === 'ɚ') { out.push('ə', 'r'); return; }
    if (t === 'ɝ' || t === 'ɝː') { out.push('ɜː', 'r'); return; }
    out.push(ANY_V[t] || t);
  });
  return accent === 'uk' ? dropCodaR(out) : out;
}

/** Giọng Anh không đọc r cuối âm tiết: bỏ r không đứng trước nguyên âm, nguyên âm trước đó thành dạng đôi (er → eə…). */
function dropCodaR(toks) {
  const out = [];
  toks.forEach((t, i) => {
    if (t !== 'r' || isV(nextPhone(toks, i))) { out.push(t); return; }
    let j = out.length - 1;
    while (j >= 0 && ipaKind(out[j]) === 'S') j--;
    const prev = out[j];
    const LONG = { 'e': 'eə', 'ɪ': 'ɪə', 'ʊ': 'ʊə', 'ɑ': 'ɑː', 'ɔ': 'ɔː', 'ɜ': 'ɜː' };
    if (prev && LONG[prev]) out[j] = LONG[prev];
    else if (prev && ['aɪ', 'aʊ', 'eɪ', 'ɔɪ', 'əʊ'].includes(prev)) out.splice(j + 1, 0, 'ə');
    else if (!prev || ipaKind(prev) !== 'V') out.splice(j + 1, 0, 'ə');
  });
  return out;
}

/** Bước cuối: ghép lại; một từ chỉ có một hạt nhân thì bỏ dấu trọng âm (OALD không ghi trọng âm từ một âm tiết). */
function finish(toks) {
  const words = [];
  let cur = [];
  for (const t of toks) { if (t === ' ') { words.push(cur); cur = []; } else cur.push(t); }
  words.push(cur);
  if (words.length === 1 && words[0].filter(isV).length === 1) cur = words[0].filter((t) => ipaKind(t) !== 'S');
  else cur = null;
  const s = (cur ? cur.join('') : words.map((w) => w.join('')).join(' ')).trim();
  return s ? `/${s}/` : '';
}

/**
 * Chuẩn hoá về quy ước đích (kiểu OALD). accent: 'us' | 'uk' | '' (không rõ giọng: chỉ phần chung).
 * Bước: NFC; bỏ / [ ]; mở ngoặc (riêng (r): Mỹ giữ, Anh bỏ); bỏ dấu chấm, dấu nối, dấu phụ; phụ âm âm tiết → ə + phụ âm;
 * tách ký hiệu (khớp dài nhất); ánh xạ theo giọng của Wiktionary (RP: ɹ→r, ɛ→e, ɛə→eə, a→æ, ɨ ᵻ→ɪ, ᵿ→ʊ, -ɪ cuối→i;
 * GA: ɝ→ɜːr, ɚ→ər, ɑ→ɑː, ɔ→ɔː, i→iː khi nhấn, u→uː trừ vị trí yếu, ɾ→t, ɫ→l, ɛr→er, eə→er); bỏ trọng âm từ một âm tiết.
 * Chạy lại trên kết quả cho đúng kết quả đó.
 */
export function normalizeIpa(s, { accent = '' } = {}) {
  const t = cleanIpa(s, accent);
  if (!t.trim()) return '';
  return finish(mapTokens(tokenizeIpa(t), accent === 'us' || accent === 'uk' ? accent : ''));
}

// ---------- Tách âm tiết, CMUdict, Britfone ----------
// Khởi âm hợp lệ của tiếng Anh (để tách âm tiết theo khởi âm tối đa: ex.plain → ɪkˈspleɪn)
const ONSETS = new Set([
  'p', 'b', 't', 'd', 'k', 'g', 'tʃ', 'dʒ', 'f', 'v', 'θ', 'ð', 's', 'z', 'ʃ', 'ʒ', 'h', 'm', 'n', 'l', 'r', 'j', 'w',
  'p|l', 'p|r', 'p|j', 'b|l', 'b|r', 'b|j', 't|r', 't|j', 't|w', 'd|r', 'd|j', 'd|w', 'k|l', 'k|r', 'k|j', 'k|w', 'g|l', 'g|r', 'g|j', 'g|w',
  'f|l', 'f|r', 'f|j', 'v|j', 'θ|r', 'θ|j', 'θ|w', 'ʃ|r', 's|l', 's|w', 's|m', 's|n', 's|p', 's|t', 's|k', 's|f', 's|j', 'm|j', 'n|j', 'l|j', 'h|j',
  's|p|l', 's|p|r', 's|p|j', 's|t|r', 's|t|j', 's|k|l', 's|k|r', 's|k|w', 's|k|j',
]);

/**
 * Dấu trọng âm của nguồn đánh trên nguyên âm (CMUdict, Britfone) → đặt trước âm tiết theo khởi âm tối đa.
 * phones: [{ s, v?: true, st?: 0|1|2 }]. Nhiều trọng âm chính (thirteen) thì cái cuối là chính, cái trước là phụ;
 * không có trọng âm chính thì trọng âm phụ đầu tiên thành chính. Từ một âm tiết không ghi trọng âm.
 */
export function relocateStress(phones) {
  const vowels = phones.map((p, i) => (p.v ? i : -1)).filter((i) => i >= 0);
  if (!vowels.length) return '';
  const prim = vowels.filter((i) => phones[i].st === 1);
  if (prim.length > 1) prim.slice(0, -1).forEach((i) => { phones[i].st = 2; });
  if (!prim.length) { const sec = vowels.find((i) => phones[i].st === 2); if (sec !== undefined) phones[sec].st = 1; }
  if (vowels.length === 1) return `/${phones.map((p) => p.s).join('')}/`;
  const onset = new Map([[vowels[0], 0]]);
  for (let n = 1; n < vowels.length; n++) {
    const a = vowels[n - 1], b = vowels[n];
    const cluster = phones.slice(a + 1, b).map((p) => p.s);
    let k = 0;
    for (let m = Math.min(3, cluster.length); m > 0; m--) if (ONSETS.has(cluster.slice(-m).join('|'))) { k = m; break; }
    onset.set(b, b - k);
  }
  const marks = new Map();
  for (const vi of vowels) if (phones[vi].st === 1 || phones[vi].st === 2) marks.set(onset.get(vi), phones[vi].st === 1 ? 'ˈ' : 'ˌ');
  return `/${phones.map((p, i) => (marks.get(i) || '') + p.s).join('')}/`;
}

const ARPA_V = { AA: 'ɑː', AE: 'æ', AO: 'ɔː', AW: 'aʊ', AY: 'aɪ', EH: 'e', EY: 'eɪ', IH: 'ɪ', OW: 'oʊ', OY: 'ɔɪ', UH: 'ʊ' };
const ARPA_C = {
  B: 'b', CH: 'tʃ', D: 'd', DH: 'ð', F: 'f', G: 'g', HH: 'h', JH: 'dʒ', K: 'k', L: 'l', M: 'm', N: 'n', NG: 'ŋ', P: 'p', R: 'r', S: 's', SH: 'ʃ',
  T: 't', TH: 'θ', V: 'v', W: 'w', Y: 'j', Z: 'z', ZH: 'ʒ',
};

/**
 * CMUdict (ARPAbet có số trọng âm, giọng Mỹ) → quy ước đích: AH0 ə, AH1/2 ʌ, ER0 ər, ER1/2 ɜːr, IY0 i, IY1/2 iː,
 * UW0 u trước nguyên âm (uː ở chỗ khác), UW1/2 uː, AA ɑː, AO ɔː, EH e…; rồi đưa ˈ ˌ ra trước âm tiết
 * ("R IH0 K AO1 R D" → /rɪˈkɔːrd/). Chuỗi không đọc được → ''.
 */
export function fromArpabet(arpa) {
  const list = (Array.isArray(arpa) ? arpa : String(arpa || '').trim().split(/\s+/)).filter(Boolean);
  const phones = [];
  for (const p of list) {
    const m = /^([A-Z]{1,2})([012])?$/.exec(String(p).toUpperCase());
    if (!m) return '';
    const [, base, d] = m;
    const st = d === undefined ? 0 : Number(d);
    if (base === 'AH') phones.push({ s: st ? 'ʌ' : 'ə', v: true, st });
    else if (base === 'ER') phones.push({ s: st ? 'ɜː' : 'ə', v: true, st }, { s: 'r' });
    else if (base === 'IY') phones.push({ s: st ? 'iː' : 'i', v: true, st });
    else if (base === 'UW') phones.push({ s: st ? 'uː' : 'UW0', v: true, st });
    else if (ARPA_V[base]) phones.push({ s: ARPA_V[base], v: true, st });
    else if (ARPA_C[base]) phones.push({ s: ARPA_C[base] });
    else return '';
  }
  phones.forEach((p, i) => { if (p.s === 'UW0') p.s = phones[i + 1] && phones[i + 1].v ? 'u' : 'uː'; });
  return relocateStress(phones);
}

const BRITFONE_MAP = { 'ɐ': 'ʌ', 'ɛ': 'e', 'ɛə': 'eə', 'ɛː': 'eə', 'ɹ': 'r', 'ɡ': 'g', 'ɜ': 'ɜː', 'a': 'æ', 'ɒː': 'ɒ' };

/**
 * Britfone (âm vị cách nhau bằng dấu cách, trọng âm dính vào nguyên âm, giọng Anh) → quy ước đích: ɐ→ʌ, ɛ→e, ɹ→r,
 * rồi đưa ˈ ˌ ra trước âm tiết ("ɹ ɪ k ˈɔː d" → /rɪˈkɔːd/). Không đọc được → ''.
 */
export function fromBritfone(pron) {
  const phones = [];
  for (let raw of String(pron || '').trim().split(/\s+/).filter(Boolean)) {
    let st = 0;
    if (raw[0] === 'ˈ') { st = 1; raw = raw.slice(1); } else if (raw[0] === 'ˌ') { st = 2; raw = raw.slice(1); }
    const sym = BRITFONE_MAP[raw] || raw;
    const k = ipaKind(sym);
    if (k === 'V') phones.push({ s: sym, v: true, st });
    else if (k === 'C') phones.push({ s: CONS_MAP[sym] || sym });
    else return '';
  }
  return relocateStress(phones);
}

/** Trọng âm danh/động từ: trọng âm chính rơi vào âm tiết đầu (ˈ đứng đầu) hay sau. */
const initialStress = (ipa) => /^\/?ˈ/.test(normalizeIpa(ipa));

/**
 * Chọn một cách đọc cho giọng (us|uk) và loại từ (n, v, adj…).
 * Trả { ipa, accent, fallbackAccent, pos, exact, rule } hoặc null.
 * - Giọng: đúng giọng → không ghi giọng → giọng chuẩn còn lại (Anh ↔ Mỹ, fallbackAccent) → Úc, Canada.
 * - Loại từ: đúng nhãn loại từ → loại từ của khối Etymology → quy tắc trọng âm danh/động từ khi trang có cả hai kiểu
 *   (danh từ, tính từ nhấn âm đầu: ˈrecord, ˈincrease; động từ nhấn âm sau: reˈcord, inˈcrease) → cách đọc không nhãn.
 * - exact=false: trang có nhiều cách đọc theo loại từ mà không xác định được (cần người học xem lại).
 */
export function chooseIpa(list, { accent = 'us', pos = '' } = {}) {
  const other = accent === 'us' ? 'uk' : 'us';
  // Cách đọc không ghi giọng dùng chung cho mọi giọng: cùng nhóm với giọng đang chọn; trong một khối, dòng ghi đúng giọng trước
  const labeledFirst = (a, b) => a.block - b.block || (b.accents.length ? 1 : 0) - (a.accents.length ? 1 : 0) || a.order - b.order;
  const pools = [
    [list.filter((x) => x.accents.includes(accent) || !x.accents.length).sort(labeledFirst), accent, false],
    [list.filter((x) => x.accents.includes(other)), other, true],
    [list.filter((x) => x.accents.some((a) => a === 'au' || a === 'ca')), 'other', true],
  ];
  const posDiffers = new Set(list.filter((x) => x.pos).map((x) => x.pos)).size > 1
    || new Set(list.filter((x) => x.blockPos.length).map((x) => x.blockPos.join())).size > 1;
  const done = (x, acc, fb, exact, rule) => ({ ipa: normalizeIpa(x.ipa, { accent: acc }), accent: acc, fallbackAccent: fb, pos: x.pos || pos, exact, rule });
  const key = (x) => normalizeIpa(x.ipa);
  const shiftFor = pos === 'n' || pos === 'adj' ? initialStress : pos === 'v' ? (ipa) => !initialStress(ipa) : null;
  for (const [pool, acc, fb] of pools) {
    if (!pool.length) continue;
    if (!pos) {
      const plain = pool.find((x) => !x.pos) || pool[0];
      return done(plain, acc, fb, !posDiffers, 'không nhãn');
    }
    const hit = pool.find((x) => x.pos === pos);
    if (hit) return done(hit, acc, fb, true, 'nhãn loại từ');
    // Ứng viên: không ghi loại từ khác, và thuộc khối (Etymology) có loại từ này hoặc khối dùng chung
    const cands = pool.filter((x) => !x.pos && (!x.blockPos.length || x.blockPos.includes(pos)));
    if (!cands.length) continue; // giọng này chỉ có cách đọc của loại từ khác: tìm ở nhóm giọng sau
    const specific = cands.filter((x) => x.blockPos.includes(pos));
    const blocks = new Set(specific.map((x) => x.block));
    const scope = specific.length ? specific.filter((x) => x.block === specific[0].block) : cands;
    const hasShift = scope.some((x) => initialStress(x.ipa)) && scope.some((x) => !initialStress(x.ipa));
    // Cách đọc đại diện của một khối cho loại từ này (áp quy tắc trọng âm nếu khối có cả hai kiểu)
    const pickIn = (xs) => (shiftFor && xs.some((x) => shiftFor(x.ipa)) && xs.some((x) => !shiftFor(x.ipa)) ? xs.find((x) => shiftFor(x.ipa)) : xs[0]);
    // Mỗi gốc từ (Etymology) có loại từ này cho cùng một cách đọc thì chắc chắn; khác nhau (content: "hài lòng" /kənˈtent/,
    // "nội dung" /ˈkɒntent/) thì lấy gốc từ đầu tiên và cần người học xem
    const agree = (pick) => [...blocks].every((bl) => key(pickIn(specific.filter((x) => x.block === bl))) === key(pick));
    if (hasShift && shiftFor) {
      const pick = scope.find((x) => shiftFor(x.ipa));
      return done(pick, acc, fb, agree(pick), 'trọng âm danh/động từ');
    }
    if (blocks.size > 1) return done(scope[0], acc, fb, agree(scope[0]), 'gốc từ đầu tiên');
    if (specific.length) return done(scope[0], acc, fb, true, 'khối từ nguyên');
    return done(scope[0], acc, fb, !posDiffers && !hasShift, 'không nhãn');
  }
  return null;
}

// ---------- So sánh, kiểm tra hợp lệ ----------
/** Âm (không dấu trọng âm), trọng âm từng hạt nhân, số hạt nhân, chỉ số hạt nhân mang trọng âm chính. */
function analyzeIpa(ipa, accent) {
  const toks = tokenizeIpa(String(normalizeIpa(ipa, { accent }) || '').replace(/^\/|\/$/g, ''));
  const units = [];
  let pending = 0;
  for (const t of toks) {
    const k = ipaKind(t);
    if (k === 'S') { pending = t === 'ˈ' ? 1 : 2; continue; }
    if (k === 'W') { units.push({ s: ' ' }); pending = 0; continue; }
    if (k === 'V') { units.push({ s: t, v: true, st: pending }); pending = 0; continue; }
    units.push({ s: t });
  }
  const vs = units.filter((u) => u.v);
  if (vs.length === 1 && !vs[0].st) vs[0].st = 1;
  return { units, phones: units.map((u) => u.s), nuclei: vs.length, primary: vs.findIndex((u) => u.st === 1) };
}
const primaryOf = (units) => { const vs = units.filter((u) => u.v); return vs.length === 1 ? 0 : vs.findIndex((u) => u.st === 1); };

/** Dạng "bỏ quy ước" để so: bỏ dấu dài; ʌ ɪ i ʊ u ɜ không nhấn ≡ ə; giọng Mỹ ɔ ≡ ɑ (cot–caught). */
function lenientUnits(units, accent) {
  return units.map((u) => {
    if (!u.v) return u;
    let s = u.s.replace(/ː/g, '');
    if (!u.st && ['ʌ', 'ɪ', 'i', 'ʊ', 'u', 'ɜ'].includes(s)) s = 'ə';
    if (accent === 'us' && s === 'ɔ') s = 'ɑ';
    return { ...u, s };
  });
}
const keyOf = (units) => units.map((u) => u.s).join(' ');

/**
 * So hai cách đọc cùng giọng → { segStrict, segLenient, stressOk, nuclei: [a, b] }.
 * segStrict: cùng dãy âm (sau chuẩn hoá). segLenient: cùng dãy âm khi bỏ quy ước (dấu dài, nguyên âm yếu ʌ ɪ i ʊ u
 * không nhấn ≡ ə, ɔ ≡ ɑ giọng Mỹ), cho phép lược một ə không nhấn (ˈfæməli ≡ ˈfæmli). stressOk: cùng số hạt nhân và trọng
 * âm chính ở cùng hạt nhân (khi lược ə thì so trên dãy đã lược).
 */
export function compareIpa(a, b, { accent = '' } = {}) {
  const A = analyzeIpa(a, accent), B = analyzeIpa(b, accent);
  const segStrict = A.phones.join(' ') === B.phones.join(' ');
  const LA = lenientUnits(A.units, accent), LB = lenientUnits(B.units, accent);
  let segLenient = keyOf(LA) === keyOf(LB);
  let stressOk = A.nuclei === B.nuclei && A.primary === B.primary && A.primary >= 0;
  if (!segLenient && Math.abs(A.nuclei - B.nuclei) === 1) {
    const [long, short] = A.nuclei > B.nuclei ? [LA, LB] : [LB, LA];
    for (let i = 0; i < long.length; i++) {
      if (!long[i].v || long[i].s !== 'ə' || long[i].st) continue;
      const cut = [...long.slice(0, i), ...long.slice(i + 1)];
      if (keyOf(cut) === keyOf(short)) { segLenient = true; stressOk = primaryOf(cut) === primaryOf(short) && primaryOf(short) >= 0; break; }
    }
  }
  return { segStrict, segLenient, stressOk, nuclei: [A.nuclei, B.nuclei] };
}

/**
 * Kiểm tra một phiên âm đã lưu theo quy ước đích → [{ level: 'error' | 'warn', code, msg }].
 * Lỗi (✖): ký hiệu ngoài bảng (y c q x ' : chữ số…), ɒ əʊ ɪə eə ʊə hoặc ɜː không có r trong giọng Mỹ, r cuối âm tiết
 * hoặc oʊ trong giọng Anh, dấu dài sau phụ âm hay sau ə ɪ ʊ æ e ʌ ɒ, ngoặc không cân, khoảng trắng trong phiên âm của
 * một từ. Lưu ý (▲): từ nhiều âm tiết không có đúng một ˈ, dấu trọng âm không đứng trước nguyên âm, từ trong cụm không có
 * nguyên âm. word (tuỳ chọn): từ được phiên âm, để biết là từ đơn hay cụm.
 */
export function validateIpa(ipa, accent = '', { word = '' } = {}) {
  const problems = [];
  const E = (code, msg) => problems.push({ level: 'error', code, msg });
  const W = (code, msg) => problems.push({ level: 'warn', code, msg });
  const raw = String(ipa ?? '').normalize('NFC').trim();
  if (!raw) return problems;
  const body = raw.replace(/^\/|\/$/g, '');
  const bad = [...new Set(body.match(/[ycqx':0-9"]/g) || [])];
  if (bad.length) E('ky-hieu', `có ký tự không dùng trong phiên âm: ${bad.join(' ')} (trọng âm viết ˈ ˌ, dấu dài viết ː)`);
  let depth = 0, broken = false;
  for (const ch of body) { if (ch === '(') depth++; else if (ch === ')' && --depth < 0) broken = true; }
  if (depth || broken) E('ngoac', 'ngoặc ( ) không cân');
  if (word && !/\s/.test(String(word).trim()) && /\s/.test(body.trim())) E('khoang-trang', 'phiên âm của một từ không có khoảng trắng');
  const toks = tokenizeIpa(body.replace(/[()]/g, ''));
  const vowels = accent === 'uk' ? VOWELS.uk : accent === 'us' ? VOWELS.us : [...new Set([...VOWELS.uk, ...VOWELS.us])];
  const allowed = new Set([...CONSONANTS, ...vowels]);
  const unknown = new Set(), longBad = new Set(), accentBad = new Set();
  toks.forEach((t, i) => {
    const k = ipaKind(t);
    if (k === 'S' || k === 'W') return;
    if (accent === 'us') {
      if (['ɒ', 'əʊ', 'ɪə', 'eə', 'ʊə'].includes(t)) { accentBad.add(t); return; }
      if (t === 'ɜː' && nextPhone(toks, i) !== 'r') { accentBad.add('ɜː (thiếu r)'); return; }
    }
    if (accent === 'uk') {
      if (t === 'oʊ') { accentBad.add(t); return; }
      if (t === 'r' && !isV(nextPhone(toks, i))) { accentBad.add('r cuối âm tiết'); return; }
    }
    if (allowed.has(t)) return;
    if (/[ːˑ]/.test(t)) longBad.add(t); else if (!bad.includes(t)) unknown.add(t);
  });
  if (accentBad.size) E(accent === 'us' ? 'giong-my' : 'giong-anh', accent === 'us'
    ? `ký hiệu giọng Anh trong phiên âm giọng Mỹ: ${[...accentBad].join(', ')} (Mỹ: ɑː, oʊ, ɪr, er, ʊr, ɜːr)`
    : `giọng Anh không viết ${[...accentBad].join(', ')} (Anh: əʊ; r chỉ đứng trước nguyên âm)`);
  if (longBad.size) E('dau-dai', `dấu dài ː chỉ đi sau i u ɑ ɔ ɜ: ${[...longBad].join(', ')}`);
  if (unknown.size) E('ky-hieu', `ký hiệu ngoài bảng phiên âm${accent ? ` giọng ${accent === 'us' ? 'Mỹ' : 'Anh'}` : ''}: ${[...unknown].join(' ')}`);
  // Trọng âm theo từng từ
  const words = [[]];
  for (const t of toks) { if (t === ' ') words.push([]); else words[words.length - 1].push(t); }
  const phrase = words.length > 1;
  let anyPrimary = false, noVowel = false, misplaced = false, twoPrimary = false;
  for (const w of words) {
    const n = w.filter(isV).length;
    const prim = w.filter((t) => t === 'ˈ').length;
    if (prim) anyPrimary = true;
    if (prim > 1) twoPrimary = true;
    if (!n) noVowel = true;
    if (!phrase && n >= 2 && prim === 0) W('trong-am', 'từ nhiều âm tiết cần đúng một trọng âm chính ˈ');
    w.forEach((t, i) => {
      if (ipaKind(t) !== 'S') return;
      const rest = w.slice(i + 1);
      const end = rest.findIndex((x) => ipaKind(x) === 'S');
      if (!(end < 0 ? rest : rest.slice(0, end)).some(isV)) misplaced = true;
    });
  }
  if (twoPrimary) W('trong-am', 'có hơn một trọng âm chính ˈ trong một từ');
  if (phrase && !anyPrimary && words.some((w) => w.filter(isV).length >= 2)) W('trong-am', 'cụm từ chưa có trọng âm chính ˈ nào');
  if (misplaced) W('dau-trong-am', 'dấu trọng âm phải đứng trước một nguyên âm (đầu âm tiết), không đứng cuối từ');
  if (noVowel) W(phrase ? 'cum' : 'nguyen-am', phrase ? 'mỗi từ trong cụm cần ít nhất một nguyên âm' : 'phiên âm không có nguyên âm nào');
  // Một mục cho mỗi loại lỗi (gộp lời nhắn)
  const merged = new Map();
  for (const p of problems) {
    const k = `${p.level}:${p.code}`;
    if (merged.has(k)) merged.get(k).msg += `; ${p.msg}`; else merged.set(k, { ...p });
  }
  return [...merged.values()];
}

// ---------- Kiểm chéo ----------
/** Từ đọc khác hẳn giữa giọng Mỹ và Anh: luôn hiện cả hai giọng, không bao giờ mượn giọng kia ('' = mọi từ loại). */
export const ACCENT_SPLIT = new Map([
  ['schedule', ''], ['data', ''], ['either', ''], ['neither', ''], ['route', ''], ['vase', ''], ['privacy', ''], ['mobile', ''], ['vitamin', ''],
  ['tomato', ''], ['leisure', ''], ['garage', ''], ['laboratory', ''], ['controversy', ''], ['advertisement', ''], ['address', 'n'], ['brochure', ''],
  ['premiere', ''], ['cafeteria', ''], ['headquarters', ''], ['herb', ''], ['lieutenant', ''], ['process', ''], ['progress', 'n'], ['research', 'n'],
  ['detail', ''], ['adult', ''], ['ballet', ''], ['debris', ''], ['missile', ''],
]);
/** Từ (với loại từ, nếu biết) thuộc danh sách khác giọng. */
export function isAccentSplit(word, pos = '') {
  const k = String(word || '').trim().toLowerCase();
  if (!ACCENT_SPLIT.has(k)) return false;
  const p = ACCENT_SPLIT.get(k);
  return !p || !pos || p === pos;
}

const SIBILANT = new Set(['s', 'z', 'ʃ', 'ʒ', 'tʃ', 'dʒ']);
const VOICELESS = new Set(['p', 't', 'k', 'f', 'θ', 's', 'ʃ', 'tʃ']);

/**
 * Dạng biến đổi đều: -s/-es → /ɪz/ sau s z ʃ ʒ tʃ dʒ, /s/ sau âm vô thanh khác, /z/ còn lại; -ed → /ɪd/ sau t d, /t/ sau
 * vô thanh, /d/ còn lại; -ing → /ɪŋ/. Không đổi trọng âm; từ một âm tiết thành hai âm tiết thì thêm ˈ đầu từ.
 * Giọng Anh: từ viết tận cùng r (offer /ˈɒfə/) có r nối trước -ing (/ˈɒfərɪŋ/). word: từ gốc (để biết chữ r).
 */
export function inflectIpa(baseIpa, suffix, { accent = '', word = '' } = {}) {
  let b = String(normalizeIpa(baseIpa, { accent }) || '').replace(/^\/|\/$/g, '');
  if (!b || /\s/.test(b)) return '';
  const toks = tokenizeIpa(b);
  const phones = toks.filter((t) => ['V', 'C'].includes(ipaKind(t)));
  const last = phones[phones.length - 1];
  const sfx = String(suffix || '').replace(/^-/, '');
  let add;
  if (sfx === 's' || sfx === 'es') add = SIBILANT.has(last) ? 'ɪz' : VOICELESS.has(last) ? 's' : 'z';
  else if (sfx === 'ed' || sfx === 'd') add = last === 't' || last === 'd' ? 'ɪd' : VOICELESS.has(last) ? 't' : 'd';
  else if (sfx === 'ing') add = 'ɪŋ';
  else return '';
  if (accent === 'uk' && add[0] === 'ɪ' && /r(e)?$/i.test(word) && isV(last) && last !== 'i') b += 'r';
  if (add[0] === 'ɪ' && phones.filter(isV).length === 1 && !/[ˈˌ]/.test(b)) b = `ˈ${b}`;
  return `/${b}${add}/`;
}

/** Dạng biến đổi đều (không phải bất quy tắc) của lemma → hậu tố 's' | 'es' | 'ed' | 'ing'; không phải → ''. */
export function regularSuffix(lemma, form) {
  const l = String(lemma || '').toLowerCase(), f = String(form || '').toLowerCase();
  if (!l || !f || l === f) return '';
  const stemY = l.endsWith('y') && !/[aeiou]y$/.test(l) ? l.slice(0, -1) : null;
  const stemE = l.endsWith('e') ? l.slice(0, -1) : null;
  const dbl = /[^aeiou][aeiou]([bdgklmnprtv])$/.test(l) ? l + l.slice(-1) : null;
  if (f === `${l}s` || (stemY && f === `${stemY}ies`)) return 's';
  if (f === `${l}es`) return 'es';
  if (f === `${l}ed` || (stemE && f === `${l}d`) || (stemY && f === `${stemY}ied`) || (dbl && f === `${dbl}ed`)) return 'ed';
  if (f === `${l}ing` || (stemE && f === `${stemE}ing`) || (dbl && f === `${dbl}ing`) || (l.endsWith('ie') && f === `${l.slice(0, -2)}ying`)) return 'ing';
  return '';
}

/** Phiên âm nhân chứng của một từ trong lõi: chính nó, hoặc suy từ lemma khi là dạng biến đổi đều (records ← record). */
export function witnessesFor(core, word, accent = 'us') {
  const source = accent === 'uk' ? 'britfone' : 'cmudict';
  if (!core) return [];
  const direct = pronOf(core, word, accent);
  if (direct.length) return direct.map((ipa) => ({ source, ipa }));
  const key = coreKey(word);
  for (const lemma of inflectionIndex(core).get(key) || []) {
    const suffix = regularSuffix(lemma, key);
    if (!suffix) continue;
    const base = pronOf(core, lemma, accent);
    const list = base.map((b) => ({ source, ipa: inflectIpa(b, suffix, { accent, word: lemma }), derived: lemma })).filter((x) => x.ipa);
    if (list.length) return list;
  }
  return [];
}

const SOURCE_NAME = { cmudict: 'CMUdict', britfone: 'Britfone' };

/**
 * Cặp đồng tự (record, present, increase): CMUdict và Britfone không ghi từ loại nên một từ có hai kiểu nhấn, danh từ nhấn âm
 * đầu (ˈrekərd) và động từ nhấn âm sau (rɪˈkɔːrd). Từ loại là n hoặc v mà nhân chứng có đủ cả hai kiểu → mảng boolean theo wit,
 * true ở cách đọc đúng kiểu nhấn của từ loại. Từ loại khác hoặc không rõ (adj: content nhấn âm sau, present nhấn âm đầu), hoặc
 * nhân chứng chỉ có một kiểu nhấn → null: không có mẫu theo từ loại, khớp cách đọc nào của nhân chứng cũng tính là khớp. parts:
 * các từ loại của từ trong lõi (entry.p; null khi chưa biết): nhấn khác nhau theo danh từ, động từ chỉ có ở từ vừa là danh từ vừa
 * là động từ, còn từ chỉ một loại (decade, emergency) thì hai kiểu nhấn là cách đọc khác nhau của cùng nghĩa → null.
 * Giống hệt posFit trong js/domain/dict.js.
 */
function posFit(pos, wit, acc, parts = null) {
  if (pos !== 'n' && pos !== 'v') return null;
  if (parts && !(parts.includes('n') && parts.includes('v'))) return null;
  const prim = wit.map((w) => analyzeIpa(w.ipa, acc).primary);
  const first = prim.map((p) => p === 0), later = prim.map((p) => p > 0);
  if (!first.includes(true) || !later.includes(true)) return null;
  return pos === 'n' ? first : later;
}

/** Lời nhắn khi cách đọc nhấn kiểu của từ loại khác (cặp đồng tự): kiểu của từ loại, nhân chứng, cách đọc đang xét. */
function homographNote(pos, source, wit, label, ipa) {
  const [posName, mine, theirs] = pos === 'n' ? ['danh từ', 'đầu', 'sau'] : ['động từ', 'sau', 'đầu'];
  return `${source} có hai cách nhấn (${wit.map((w) => w.ipa).join(', ')}); ${posName} thường nhấn âm ${mine}, mà ${label} ${ipa} nhấn âm ${theirs}: kiểm tra trọng âm theo từ loại đang học`;
}

/**
 * Kiểm chéo cách đọc Wiktionary của word (theo pos, giọng accent) với nhân chứng cùng giọng trong lõi từ điển
 * (CMUdict cho 'us', Britfone cho 'uk'). wikt: wikitext của trang hoặc danh sách pronunciations(); chosen (tuỳ chọn):
 * cách đọc đã chọn (kết quả chooseIpa, hoặc dạng suy ra: ambiguous = cách đọc của từ gốc mơ hồ về nghĩa); witnesses
 * (tuỳ chọn): thay cho lõi (test).
 * → { ipa, status: 'kiem-cheo' | 'mot-nguon' | 'xem-lai', code, witnesses: [{ source, ipa, agree, stressOk }], notes: [] }
 * - kiem-cheo: cách đọc đã chọn khớp (segLenient và stressOk) một nhân chứng. Nhân chứng không ghi từ loại nên cặp đồng tự
 *   (record) có hai cách đọc: từ loại không rõ (pos rỗng) hoặc không phải n, v thì khớp cách đọc nào cũng tính; pos là n hoặc v
 *   và nhân chứng có cả hai kiểu nhấn thì so theo kiểu nhấn của từ loại (posFit; chỉ với từ mà lõi ghi vừa là danh từ vừa là
 *   động từ), trừ khi chính trang Wiktionary đã tách cách đọc theo từ loại (cách đọc chọn theo nhãn từ loại đáng tin hơn).
 * - mot-nguon: không có nhân chứng (từ ngoài lõi): code 'no-witness'.
 * - xem-lai, kèm lý do: 'stress' lệch trọng âm · 'syllables' khác số âm tiết · 'segments' khác âm · 'variant' chỉ khớp
 *   cách đọc khác (không phải cách đọc theo từ loại) · 'homograph' cặp đồng tự: cách đọc chỉ khớp cách nhấn của từ loại khác
 *   (pos n mà nhấn âm sau như động từ, hoặc ngược lại) · 'inexact' trang có nhiều cách đọc theo nghĩa · 'none' Wiktionary
 *   không có cách đọc.
 */
export function crossCheck(word, pos = '', accent = 'us', { wikt = [], core = null, chosen = null, witnesses = null } = {}) {
  const acc = accent === 'uk' ? 'uk' : 'us';
  const list = typeof wikt === 'string' ? pronunciations(wikt) : Array.isArray(wikt) ? wikt : [];
  const pick = chosen || chooseIpa(list, { accent: acc, pos });
  const source = acc === 'uk' ? 'britfone' : 'cmudict';
  const wit = (witnesses || witnessesFor(core, word, acc)).map((w) => (typeof w === 'string' ? { source, ipa: w } : w)).filter((w) => w && w.ipa);
  const name = SOURCE_NAME[(wit[0] && wit[0].source) || source] || source;
  if (!pick || !pick.ipa) {
    return { ipa: '', status: 'xem-lai', code: 'none', witnesses: wit.map((w) => ({ ...w, agree: false, stressOk: false })), notes: ['Wiktionary không có cách đọc cho giọng này'] };
  }
  const ipa = pick.ipa;
  const cmps = wit.map((w) => ({ w, c: compareIpa(ipa, w.ipa, { accent: acc }) }));
  const annotated = cmps.map(({ w, c }) => ({ ...w, agree: c.segLenient && c.stressOk, stressOk: c.stressOk }));
  const out = (status, code, notes) => ({ ipa, status, code, witnesses: annotated, notes });
  if (!wit.length) return out('mot-nguon', 'no-witness', [`${name} không có từ này: chưa kiểm chéo được`]);
  const own = list.filter((x) => x.accents.includes(acc) || !x.accents.length);
  if (annotated.some((w) => w.agree)) {
    // Cặp đồng tự: pos n hoặc v và nhân chứng có cả hai kiểu nhấn thì phải khớp kiểu nhấn của từ loại (trừ khi Wiktionary tự tách
    // theo từ loại); không thì khớp cách đọc nào của nhân chứng cũng được
    const posSplit = new Set(own.filter((x) => x.pos || x.blockPos.length).map((x) => analyzeIpa(x.ipa, acc).primary)).size > 1;
    const hit = entryOf(core, word);
    const fit = posSplit ? null : posFit(pos, wit, acc, hit && Array.isArray(hit.entry.p) ? hit.entry.p : null);
    if (fit && !annotated.some((w, i) => fit[i] && w.agree)) return out('xem-lai', 'homograph', [homographNote(pos, name, wit, 'Wiktionary', ipa)]);
    // Mơ hồ về nghĩa, từ loại (nhiều gốc từ đọc khác nhau): nhân chứng không có từ loại nên không gỡ được
    if (pick.ambiguous ?? pick.exact === false) return out('xem-lai', 'inexact', [`trang Wiktionary có nhiều cách đọc theo nghĩa (${pick.rule}): kiểm tra theo nghĩa đang học`]);
    return out('kiem-cheo', 'ok', []);
  }
  const others = [...new Set(own.map((x) => normalizeIpa(x.ipa, { accent: acc })))].filter((x) => x && x !== ipa
    && wit.some((w) => { const c = compareIpa(x, w.ipa, { accent: acc }); return c.segLenient && c.stressOk; }));
  if (others.length) return out('xem-lai', 'variant', [`chỉ khớp cách đọc khác trên Wiktionary (${others[0]}), không phải cách đọc đã chọn theo từ loại`]);
  const stress = cmps.find(({ c }) => c.segLenient && !c.stressOk);
  if (stress) return out('xem-lai', 'stress', [`lệch trọng âm: Wiktionary ${ipa}, ${name} ${stress.w.ipa}`]);
  if (cmps.every(({ c }) => c.nuclei[0] !== c.nuclei[1])) {
    return out('xem-lai', 'syllables', [`khác số âm tiết: Wiktionary ${ipa} (${cmps[0].c.nuclei[0]}), ${name} ${cmps[0].w.ipa} (${cmps[0].c.nuclei[1]})`]);
  }
  const same = cmps.find(({ c }) => c.nuclei[0] === c.nuclei[1]) || cmps[0];
  return out('xem-lai', 'segments', [`khác âm: Wiktionary ${ipa}, ${name} ${same.w.ipa}`]);
}

// ---------- Từ phái sinh, dạng biến đổi, từ ghép ----------
/** Hậu tố không đổi trọng âm: dùng khi trang của từ không có IPA (quarterly = quarter + -ly). -er viết ər (giọng Anh bỏ r). */
export const SUFFIXES = [['ly', 'li'], ['ness', 'nəs'], ['ment', 'mənt'], ['less', 'ləs'], ['ful', 'fəl'], ['ship', 'ʃɪp'],
  ['er', 'ər'], ['ish', 'ɪʃ'], ['hood', 'hʊd'], ['wise', 'waɪz'], ['able', 'əbəl']];
/** Hậu tố ĐỔI trọng âm (economy → economic, photograph → photography): không bao giờ ghép; phải tra chính từ đó. */
export const STRESS_SHIFTING = ['tion', 'sion', 'ic', 'ical', 'ity', 'ian', 'ious', 'eous', 'graphy', 'logy', 'ety'];
/** Hậu tố đổi trọng âm ở cuối word (dài nhất), hoặc ''. */
export function stressShiftSuffix(word) {
  const w = String(word || '').toLowerCase();
  return [...STRESS_SHIFTING].sort((a, b) => b.length - a.length).find((s) => w.endsWith(s) && w.length >= s.length + 3) || '';
}
const VOWEL_SUFFIX = new Set(['er', 'ish', 'able']);

/** Từ gốc có thể có của word theo SUFFIXES (quarterly → quarter; happily → happy; manager → manage; planner → plan). */
export function baseCandidates(word) {
  const w = String(word || '').toLowerCase();
  const out = [];
  const seen = new Set();
  const add = (x) => { const k = `${x.base}|${x.suffix}`; if (!seen.has(k)) { seen.add(k); out.push(x); } };
  for (const [suf, ipa] of SUFFIXES) {
    if (!w.endsWith(suf) || w.length < suf.length + 3) continue;
    const stem = w.slice(0, -suf.length);
    add({ base: stem, suffix: ipa });
    if (stem.endsWith('i')) add({ base: `${stem.slice(0, -1)}y`, suffix: ipa, yToI: true });
    if (VOWEL_SUFFIX.has(suf)) {
      add({ base: `${stem}e`, suffix: ipa });
      if (/([bdgklmnprt])\1$/.test(stem)) add({ base: stem.slice(0, -1), suffix: ipa });
    }
  }
  return out;
}

/**
 * IPA của từ phái sinh = IPA từ gốc + hậu tố (happy /ˈhæpi/ + ly → /ˈhæpɪli/). Giọng Anh: -er là ə; từ gốc viết tận cùng r
 * có r nối trước hậu tố bắt đầu bằng nguyên âm (consider + able). Từ gốc một âm tiết thì thêm ˈ đầu từ (kind → ˈkaɪndnəs).
 */
export function deriveIpa(baseIpa, suffixIpa, { yToI = false, accent = '', baseWord = '' } = {}) {
  let b = String(normalizeIpa(baseIpa, { accent }) || '').replace(/^\/|\/$/g, '');
  if (!b) return '';
  let sfx = String(suffixIpa || '');
  if (accent === 'uk') sfx = sfx.replace(/r$/, '');
  if (yToI) b = b.replace(/i$/, 'ɪ');
  if (accent === 'uk' && /r(e)?$/i.test(baseWord) && isV(tokenizeIpa(sfx)[0]) && isV(tokenizeIpa(b).slice(-1)[0])) b += 'r';
  if (tokenizeIpa(b).filter(isV).length === 1 && !/[ˈˌ]/.test(b) && tokenizeIpa(sfx).some(isV)) b = `ˈ${b}`;
  return `/${b}${sfx}/`;
}

/** Từ gốc có thể có của một dạng biến đổi đều: [{ base, suffix: 's' | 'es' | 'ed' | 'ing' }]. */
export function inflectionBases(word) {
  const w = String(word || '').toLowerCase();
  const out = [];
  const add = (base, suffix) => { if (base.length >= 2 && !out.some((x) => x.base === base && x.suffix === suffix)) out.push({ base, suffix }); };
  if (/[^aeiou]ies$/.test(w)) add(`${w.slice(0, -3)}y`, 's');
  if (w.endsWith('es')) add(w.slice(0, -2), 'es');
  if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) add(w.slice(0, -1), 's');
  if (/[^aeiou]ied$/.test(w)) add(`${w.slice(0, -3)}y`, 'ed');
  if (w.endsWith('ed')) {
    const st = w.slice(0, -2);
    add(st, 'ed');
    add(`${st}e`, 'ed');
    if (/([bdgklmnprt])\1$/.test(st)) add(st.slice(0, -1), 'ed');
  }
  if (w.endsWith('ing') && w.length > 5) {
    const st = w.slice(0, -3);
    add(st, 'ing');
    add(`${st}e`, 'ing');
    if (/([bdgklmnprt])\1$/.test(st)) add(st.slice(0, -1), 'ing');
    if (st.endsWith('y')) add(`${st.slice(0, -1)}ie`, 'ing');
  }
  return out.filter((x) => regularSuffix(x.base, w) === x.suffix || (x.suffix === 'es' && regularSuffix(x.base, w) === 'es'));
}

/** Từ ghép đóng (warehouse = ware + house): cách tách mà cả hai phần là lemma của lõi; tối đa 2 cách. */
export function compoundSplits(word, core) {
  const w = String(word || '').toLowerCase();
  if (!core || !/^[a-z]+$/.test(w) || w.length < 6) return [];
  const out = [];
  for (let i = w.length - 3; i >= 3 && out.length < 2; i--) {
    const left = w.slice(0, i), right = w.slice(i);
    const a = entryOf(core, left), b = entryOf(core, right);
    if (a && a.via === 'lemma' && b && b.via === 'lemma') out.push({ left, right });
  }
  return out;
}

/** Từ ghép đóng: trọng âm chính ở yếu tố đầu, trọng âm phụ ở yếu tố sau (warehouse → /ˈwerˌhaʊs/). */
export function joinCompound(leftIpa, rightIpa) {
  const l = String(leftIpa || '').replace(/^\/|\/$/g, ''), r = String(rightIpa || '').replace(/^\/|\/$/g, '');
  if (!l || !r || /\s/.test(l + r)) return '';
  const left = /ˈ/.test(l) ? l : `ˈ${l.replace(/ˌ/g, '')}`;
  const right = /ˈ/.test(r) ? r.replace(/ˈ/g, 'ˌ') : /ˌ/.test(r) ? r : `ˌ${r}`;
  return `/${left}${right}/`;
}

/** Từ chức năng: trong cụm từ không mang trọng âm (take into account → /teɪk ɪntuː əˈkaʊnt/). */
const FUNCTION_WORDS = new Set(['a', 'an', 'the', 'to', 'of', 'in', 'into', 'on', 'onto', 'at', 'for', 'with', 'by', 'from', 'up', 'out', 'off', 'as', 'and', 'or', 'be', 'one', "one's", 'sb', 'sth', 'someone', 'something']);
/** Tiểu từ của cụm động từ (set up, fill out, take over). */
const PARTICLES = new Set(['up', 'out', 'off', 'down', 'in', 'on', 'over', 'back', 'away', 'through', 'around', 'along', 'about', 'ahead', 'apart', 'aside', 'forward', 'together', 'by']);

/**
 * Cụm từ: ghép phiên âm từng từ. parts: [{ word, ipa }]; pos: loại từ của cả cụm.
 * - Cụm động từ hai từ (set up, fill out; pos phr, v hoặc không rõ): trọng âm chính ở tiểu từ, động từ trọng âm phụ (/ˌset ˈʌp/).
 * - Danh từ ghép mở (pos n): trọng âm chính ở từ đầu, từ sau hạ xuống trọng âm phụ.
 * - Còn lại: từ chức năng bỏ trọng âm, từ khác giữ trọng âm của nó.
 */
export function joinPhrase(parts, { pos = '' } = {}) {
  if (!parts.length || parts.some((p) => !p || !p.ipa)) return '';
  const bare = (p) => p.ipa.replace(/^\/|\/$/g, '');
  const words = parts.map((p) => p.word.toLowerCase());
  if (parts.length === 2 && PARTICLES.has(words[1]) && !FUNCTION_WORDS.has(words[0]) && ['phr', 'v', ''].includes(pos)) {
    const v = bare(parts[0]).replace(/ˈ/g, 'ˌ');
    const verb = /ˌ/.test(v) ? v : `ˌ${v}`;
    const pt = bare(parts[1]);
    const particle = /ˈ/.test(pt) ? pt : `ˈ${pt.replace(/ˌ/g, '')}`;
    return `/${verb} ${particle}/`;
  }
  if (pos === 'n' && parts.length >= 2) {
    let first = true;
    return `/${parts.map((p) => {
      const b = bare(p);
      if (FUNCTION_WORDS.has(p.word.toLowerCase())) return b.replace(/[ˈˌ]/g, '');
      if (first) { first = false; return /ˈ/.test(b) ? b : `ˈ${b.replace(/ˌ/g, '')}`; }
      return b.replace(/ˈ/g, 'ˌ');
    }).join(' ')}/`;
  }
  return `/${parts.map((p) => {
    const b = bare(p);
    return FUNCTION_WORDS.has(p.word.toLowerCase()) ? b.replace(/[ˈˌ]/g, '') : b;
  }).join(' ')}/`;
}

/** Tách từ tiếng Anh của một cụm (bỏ dấu câu, giữ ' và -). */
export const phraseWords = (s) => String(s || '').toLowerCase().split(/[^a-z'’-]+/).map((w) => w.replace(/’/g, "'")).filter(Boolean);

/** Tiêu đề trang Wiktionary cho một từ: danh từ riêng giữ hoa (Tokyo); còn lại viết thường. */
export const pageTitle = (w) => (/^[A-Z][a-z]/.test(w) && !/\s/.test(w) ? w : String(w || '').trim().toLowerCase());

// ---------- Tra theo lô ----------
const ACC_NAME = { us: 'Mỹ', uk: 'Anh' };

/**
 * Tra phiên âm cho nhiều từ, dùng wiktionaryPages(client, titles) của tools/lib/wikimedia.mjs (50 từ một yêu cầu).
 * items: [{ word, pos }]. core (tuỳ chọn): lõi từ điển (tools/lib/dict-core.mjs loadCore) để kiểm chéo và tách từ ghép.
 * Trả Map word → { ipa, accent, fallbackAccent, exact, rule, pos, ipa2?, accent2?, check, check2? } | null.
 * - ipa theo giọng accent; ipa2: giọng còn lại (chỉ khi Wiktionary có đúng giọng đó và khác ipa).
 * - check: kết quả crossCheck (status kiem-cheo | mot-nguon | xem-lai, witnesses, notes).
 * - Từ khác giọng (ACCENT_SPLIT): không bao giờ mượn giọng kia; thiếu giọng cần thì ipa rỗng, có lý do trong check.
 * - Cụm từ không có trang riêng (hoặc trang không có IPA): ghép từng từ (rule "ghép từng từ", exact=false).
 * - Từ không có IPA trên trang: dạng biến đổi đều của từ gốc (records = record + -s), từ gốc + hậu tố không đổi trọng âm
 *   (quarterly = quarter + -ly; exact=false; hậu tố đổi trọng âm thì không ghép), từ ghép đóng (warehouse; cần core).
 */
export async function lookupIpa(client, items, { accent = 'us', pages: getPages, core = null } = {}) {
  const fetchPages = getPages || (async (titles) => (await import('./wikimedia.mjs')).wiktionaryPages(client, titles));
  const other = accent === 'us' ? 'uk' : 'us';
  const cache = new Map(), parsed = new Map();
  const need = async (titles) => {
    const fresh = [...new Set(titles.filter((t) => t && !cache.has(t)))];
    if (fresh.length) for (const [t, text] of await fetchPages(fresh)) cache.set(t, text || '');
  };
  const listOf = (word) => {
    const t = pageTitle(word);
    if (!parsed.has(t)) parsed.set(t, pronunciations(cache.get(t) || ''));
    return parsed.get(t);
  };
  const pick = (word, pos, acc = accent) => chooseIpa(listOf(word), { accent: acc, pos });
  const second = (word, pos, primary) => {
    const r2 = pick(word, pos, other);
    if (!r2 || r2.accent !== other || r2.fallbackAccent || !r2.ipa || (primary && r2.ipa === primary.ipa) || (primary && primary.fallbackAccent)) return null;
    return r2;
  };
  const withCheck = (it, r) => {
    const pos = it.pos || '';
    const list = listOf(it.word);
    if (r.fallbackAccent && isAccentSplit(it.word, pos)) {
      return {
        ipa: '', accent, fallbackAccent: true, exact: false, rule: r.rule, pos,
        check: { ipa: '', status: 'xem-lai', code: 'split', witnesses: [], notes: [`"${it.word}" đọc khác hẳn giữa giọng Mỹ và giọng Anh: Wiktionary chưa có giọng ${ACC_NAME[accent]}, không mượn giọng ${ACC_NAME[other]}`] },
      };
    }
    const res = { ...r, pos, check: crossCheck(it.word, pos, r.accent === 'uk' ? 'uk' : r.accent === 'us' ? 'us' : accent, { wikt: list, core, chosen: r }) };
    const r2 = second(it.word, pos, r);
    if (r2) Object.assign(res, { ipa2: r2.ipa, accent2: other, check2: crossCheck(it.word, pos, other, { wikt: list, core, chosen: r2 }) });
    return res;
  };
  // Lượt 1: trang của từng từ, và của từng chữ trong cụm từ
  await need(items.flatMap((it) => [pageTitle(it.word), ...(/\s/.test(it.word.trim()) ? phraseWords(it.word) : [])]));
  const out = new Map();
  const later = [];
  for (const it of items) {
    const r = pick(it.word, it.pos || '');
    if (r) { out.set(it.word, withCheck(it, r)); continue; }
    if (/\s/.test(it.word.trim())) {
      const words = phraseWords(it.word);
      const parts = words.map((w) => ({ word: w, r: pick(w, '') }));
      const ipa = joinPhrase(parts.map((p) => ({ word: p.word, ipa: p.r && p.r.ipa })), { pos: it.pos || '' });
      if (!ipa) { out.set(it.word, null); continue; }
      const parts2 = words.map((w) => ({ word: w, r: pick(w, '', other) }));
      const ipa2 = parts2.every((p) => p.r && p.r.accent === other && !p.r.fallbackAccent)
        ? joinPhrase(parts2.map((p) => ({ word: p.word, ipa: p.r.ipa })), { pos: it.pos || '' }) : '';
      out.set(it.word, {
        ipa, accent, fallbackAccent: parts.some((p) => p.r.fallbackAccent), exact: false, rule: 'ghép từng từ', pos: it.pos || '',
        ...(ipa2 && ipa2 !== ipa ? { ipa2, accent2: other } : {}),
        check: { ipa, status: 'mot-nguon', code: 'phrase', witnesses: [], notes: ['cụm từ ghép từng từ (Wiktionary không có cách đọc của cả cụm): kiểm tra trọng âm của cụm'] },
      });
      continue;
    }
    later.push(it);
  }
  // Lượt 2: từ gốc của dạng biến đổi, của từ phái sinh, hai phần của từ ghép (một yêu cầu cho tất cả)
  const known = (word, base) => !!(core && (inflectionIndex(core).get(coreKey(word)) || []).includes(coreKey(base)));
  const plan = later.map((it) => ({
    it,
    // Lõi biết đúng từ gốc (records ← record) thì thử trước
    infl: inflectionBases(it.word).sort((a, b) => Number(known(it.word, b.base)) - Number(known(it.word, a.base))),
    deriv: stressShiftSuffix(it.word) ? [] : baseCandidates(it.word),
    comp: compoundSplits(it.word, core),
  }));
  const bases = plan.flatMap((p) => [...p.infl.map((x) => x.base), ...p.deriv.map((x) => x.base), ...p.comp.flatMap((x) => [x.left, x.right])]);
  if (bases.length) await need(bases.map(pageTitle));
  for (const { it, infl, deriv, comp } of plan) {
    const pos = it.pos || '';
    let res = null;
    for (const b of infl) {
      const r = pick(b.base, pos);
      if (!r) continue;
      const synth = { ...r, ipa: inflectIpa(r.ipa, b.suffix, { accent: r.accent, word: b.base }), exact: known(it.word, b.base) && r.exact, ambiguous: !r.exact, rule: `dạng biến đổi của "${b.base}"`, pos };
      if (!synth.ipa) continue;
      res = { ...synth, check: crossCheck(it.word, pos, synth.accent === 'uk' ? 'uk' : 'us', { wikt: listOf(b.base), core, chosen: synth }) };
      const r2 = second(b.base, pos, r);
      if (r2) {
        const ipa2 = inflectIpa(r2.ipa, b.suffix, { accent: other, word: b.base });
        if (ipa2 && ipa2 !== synth.ipa) Object.assign(res, { ipa2, accent2: other });
      }
      break;
    }
    if (!res) {
      for (const b of deriv) {
        const r = pick(b.base, '');
        if (!r) continue;
        const ipa = deriveIpa(r.ipa, b.suffix, { ...b, accent: r.accent, baseWord: b.base });
        const synth = { ipa, accent: r.accent, fallbackAccent: r.fallbackAccent, exact: false, ambiguous: !r.exact, rule: `từ gốc "${b.base}" + hậu tố`, pos };
        res = { ...synth, check: crossCheck(it.word, pos, synth.accent === 'uk' ? 'uk' : 'us', { core, chosen: synth }) };
        const r2 = second(b.base, '', r);
        if (r2) { const ipa2 = deriveIpa(r2.ipa, b.suffix, { ...b, accent: other, baseWord: b.base }); if (ipa2 !== ipa) Object.assign(res, { ipa2, accent2: other }); }
        break;
      }
    }
    if (!res) {
      for (const s of comp) {
        const a = pick(s.left, ''), b = pick(s.right, '');
        if (!a || !b || a.accent !== b.accent) continue;
        const ipa = joinCompound(a.ipa, b.ipa);
        if (!ipa) continue;
        const synth = { ipa, accent: a.accent, fallbackAccent: a.fallbackAccent || b.fallbackAccent, exact: false, ambiguous: !a.exact || !b.exact, rule: `từ ghép "${s.left}" + "${s.right}"`, pos };
        res = { ...synth, check: crossCheck(it.word, pos, synth.accent === 'uk' ? 'uk' : 'us', { core, chosen: synth }) };
        break;
      }
    }
    out.set(it.word, res);
  }
  return out;
}

/** Mục cần tra: từ chưa có phiên âm; overwrite: cả phiên âm đã tự lấy trước đó (không bao giờ phiên âm của tài liệu). */
export function ipaTodo(json, { overwrite = false } = {}) {
  const vocab = Array.isArray(json && json.vocab) ? json.vocab : [];
  return vocab.map((v, i) => ({ v, i })).filter(({ v }) => v && typeof v.word === 'string' && v.word.trim()
    && (!String(v.ipa || '').trim() || (overwrite && v.ipaSource === 'wiktionary')));
}

/** Từ đã có phiên âm tự lấy (ipaSource wiktionary) nhưng chưa có ipa2: chỉ cần thêm giọng còn lại. */
export function ipa2Todo(json, { overwrite = false } = {}) {
  const vocab = Array.isArray(json && json.vocab) ? json.vocab : [];
  const todo = new Set(ipaTodo(json, { overwrite }).map((x) => x.i));
  return vocab.map((v, i) => ({ v, i })).filter(({ v, i }) => !todo.has(i) && v && typeof v.word === 'string' && v.ipaSource === 'wiktionary'
    && String(v.ipa || '').trim() && !String(v.ipa2 || '').trim());
}

/** Lý do không có phiên âm (để báo người học): hậu tố đổi trọng âm, hoặc ''. */
export function missingReason(word) {
  const s = stressShiftSuffix(word);
  return s ? `hậu tố đổi trọng âm "-${s}": không ghép từ từ gốc, cần chính trang của từ này` : '';
}

/**
 * Ghi kết quả tra (Map word → kết quả của lookupIpa) vào session.json (json, sửa tại chỗ trừ khi dryRun).
 * Ghi "ipa" + "ipaSource", và "ipa2" + "ipa2Source" (giọng còn lại) khi có. Chỗ chưa chắc thành cờ "flags" ghi lý do cụ
 * thể: kiểm chéo "xem-lai", hoặc exact=false (ghép, suy ra, nhiều nghĩa) mà nhân chứng chưa xác nhận. "một nguồn" không
 * có cờ (chỉ là nhãn). strict: chỉ ghi phiên âm đã kiểm chéo.
 * Trả { filled: [{ word, pos, ipa, ipa2, rule, status, code, notes }], missing, review, skipped, ipa2Only }.
 */
export function fillIpa(json, results, { accent = 'us', overwrite = false, dryRun = false, strict = false } = {}) {
  const filled = [], missing = [], review = [], skipped = [], ipa2Only = [];
  const flags = Array.isArray(json.flags) ? json.flags : [];
  const other = accent === 'us' ? 'Anh' : 'Mỹ', own = accent === 'us' ? 'Mỹ' : 'Anh';
  for (const { v, i } of ipaTodo(json, { overwrite })) {
    const r = results.get(v.word);
    const check = r && r.check ? r.check : null;
    if (!r || !r.ipa) { missing.push(v.word); if (check && check.code === 'split') review.push(`${v.word}: ${check.notes.join('; ')}`); continue; }
    if (strict && (!check || check.status !== 'kiem-cheo')) {
      skipped.push({ word: v.word, pos: v.pos || '', ipa: r.ipa, status: check ? check.status : '', code: check ? check.code : '', notes: check ? check.notes : [] });
      continue;
    }
    const ipa2 = r.ipa2 && r.ipa2 !== r.ipa && (!String(v.ipa2 || '').trim() || (overwrite && v.ipa2Source === 'wiktionary')) ? r.ipa2 : '';
    filled.push({ word: v.word, pos: v.pos || '', ipa: r.ipa, ipa2, rule: r.rule || '', status: check ? check.status : '', code: check ? check.code : '', notes: check ? check.notes : [] });
    if (!dryRun) {
      v.ipa = r.ipa;
      v.ipaSource = 'wiktionary';
      if (ipa2) { v.ipa2 = ipa2; v.ipa2Source = 'wiktionary'; }
    }
    // Cờ: kiểm chéo cần xem lại; hoặc cách đọc chưa chắc (ghép, suy ra, nhiều nghĩa) mà nhân chứng chưa xác nhận
    const reasons = [];
    if (check && check.status === 'xem-lai') reasons.push(...check.notes);
    else if (!r.exact && (!check || check.status !== 'kiem-cheo')) reasons.push(`(${r.rule}) có thể không đúng nghĩa hoặc từ loại đang học`);
    if (reasons.length) {
      const why = `phiên âm tự lấy cho "${v.word}" ${reasons.join('; ')}: đối chiếu từ điển, sửa "ipa" nếu cần rồi xoá cờ này`;
      review.push(`${v.word}: ${why}`);
      const where = `/vocab/${i}/ipa`;
      if (!dryRun && !flags.some((f) => f && f.where === where)) flags.push({ where, why });
    } else if (r.fallbackAccent) review.push(`${v.word}: Wiktionary chưa có giọng ${own}, đang dùng giọng ${other}`);
  }
  // Đã có phiên âm tự lấy, chưa có giọng còn lại: chỉ thêm ipa2 khi Wiktionary vẫn cho đúng phiên âm cũ
  for (const { v } of ipa2Todo(json, { overwrite })) {
    const r = results.get(v.word);
    if (!r || !r.ipa2 || r.ipa !== v.ipa || r.ipa2 === v.ipa) continue;
    ipa2Only.push({ word: v.word, ipa2: r.ipa2 });
    if (!dryRun) { v.ipa2 = r.ipa2; v.ipa2Source = 'wiktionary'; }
  }
  if (!dryRun) { if (flags.length) json.flags = flags; else delete json.flags; }
  return { filled, missing, review, skipped, ipa2Only };
}

// ---------- Âm vị SAPI (giọng Microsoft, tiếng Anh Mỹ) → IPA ----------
/** Bảng âm vị tiếng Anh Mỹ của SAPI 5 (mã → IPA). 1–9: ranh giới, dấu câu, trọng âm. */
export const SAPI_US = {
  10: 'ɑ', 11: 'æ', 12: 'ʌ', 13: 'ɔ', 14: 'aʊ', 15: 'ə', 16: 'aɪ', 17: 'b', 18: 'tʃ', 19: 'd', 20: 'ð', 21: 'e', 22: 'ɜr',
  23: 'eɪ', 24: 'f', 25: 'g', 26: 'h', 27: 'ɪ', 28: 'i', 29: 'dʒ', 30: 'k', 31: 'l', 32: 'm', 33: 'n', 34: 'ŋ', 35: 'oʊ',
  36: 'ɔɪ', 37: 'p', 38: 'r', 39: 's', 40: 'ʃ', 41: 't', 42: 'θ', 43: 'ʊ', 44: 'u', 45: 'v', 46: 'w', 47: 'j', 48: 'z', 49: 'ʒ',
};
/** Chuỗi mã âm vị SAPI (đã theo thứ tự) → IPA không trọng âm; ə + r → ər. */
export function sapiToIpa(ids) {
  const s = ids.filter((id) => SAPI_US[id]).map((id) => SAPI_US[id]).join('');
  return s ? `/${s.replace(/ər/g, 'ər')}/` : '';
}
