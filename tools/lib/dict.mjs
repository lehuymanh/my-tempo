/**
 * Khối "dict" của từ vựng (ADR-005 §1.3, docs/luu-tru/ke-hoach-v3.md §A1): đọc mục từ Wiktionary tiếng Anh, vi.wiktionary,
 * kết quả Datamuse, rồi hợp nhất với lõi offline (tools/lib/dict-core.mjs lookupCore) thành đúng hình vocab[].dict của
 * content/schema/session.schema.json (mỗi nghĩa, dạng, collocation, ví dụ mang "source"). Hàm thuần trên chuỗi và đối
 * tượng: không đọc tệp, không gọi mạng (phần gọi mạng: tools/lib/dict-online.mjs).
 *
 * Từ điển là lớp tham khảo: không bao giờ thay "meaning", "example", "collocations", "family" của giáo viên; người học
 * hoặc trợ lý chọn rồi mới điền sang.
 */
import { templates, params, englishSection, HEAD_POS } from './ipa.mjs';

// ---------- Chữ từ wikitext ----------
const LABEL_SKIP = new Set(['_', 'and', 'or', 'en']);
/** Chữ của một mẫu khi hiện trong định nghĩa ({{l|en|word}} → word, {{lb|en|countable}} → (countable), {{gloss|…}} → (…)). */
function templateText(body) {
  const p = params(body);
  const pos = p.pos;
  switch (p.name) {
    case 'l': case 'll': case 'l-lite': case 'm': case 'link': case 'mention': return p.named.t || p.named.alt || pos[2] || pos[1] || '';
    case 'w': case 'pedia': return pos[1] || pos[0] || '';
    case 'gloss': case 'gl': return pos[0] ? `(${pos[0]})` : '';
    case 'q': case 'qual': case 'qualifier': case 'i': case 'qq': return pos.length ? `(${pos.join(', ')})` : '';
    case 'lb': case 'lbl': case 'label': { const ws = pos.slice(1).filter((x) => x && !LABEL_SKIP.has(x)); return ws.length ? `(${ws.join(', ')})` : ''; }
    case 'non-gloss definition': case 'non-gloss': case 'n-g': case 'ngd': case 'non gloss': return pos[0] || '';
    case 'taxlink': case 'vern': case 'smallcaps': case 'sc': return pos[0] || '';
    default: return '';
  }
}

/** Bỏ đánh dấu wikitext: mẫu, liên kết, đậm/nghiêng, chú thích, thẻ HTML; gộp khoảng trắng. */
export function stripMarkup(s) {
  let t = String(s || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  for (let i = 0; i < 6 && /\{\{/.test(t); i++) t = t.replace(/\{\{([^{}]*)\}\}/g, (m, body) => templateText(body));
  t = t.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/'{2,}/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
  return t.replace(/\s+/g, ' ').replace(/\s+([,.;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/\(\s*\)/g, '').trim();
}

const cut = (s, n) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const c = t.slice(0, n - 1);
  return `${c.slice(0, Math.max(c.lastIndexOf(' '), n - 30)).replace(/[,;:\s]+$/, '')}…`;
};

// ---------- Wiktionary tiếng Anh ----------
// Định nghĩa chỉ là dạng biến đổi của từ khác ("plural of record"): không phải nghĩa
const FORM_OF = /^(plural of|past of|past participle of|present participle of|third-person singular of|en-past of|en-third-person singular of|en-ing form of|en-simple past of|en-third person singular of|inflection of|en-comparative of|en-superlative of|alternative form of|alt form|alternative spelling of|alt sp|misspelling of|obsolete form of|obsolete spelling of|archaic form of|dated form of|nonstandard form of|standard spelling of|form of|en-archaic third-person singular of)$/;
const SENSE_MAX = 4;

/** Từ trong các tham số vị trí của {{syn|en|…}}, {{ant|en|…}} (bỏ Thesaurus:, mẫu con, chữ không phải từ). */
function wordsOf(p) {
  return p.pos.slice(1).map((x) => stripMarkup(x).replace(/^Thesaurus:/, '').trim()).filter((x) => x && /^[A-Za-z][A-Za-z'’ -]*$/.test(x) && x.length <= 60);
}

/** Dạng biến đổi theo quy tắc (dùng khi mẫu đầu mục không ghi rõ). */
function regular(word) {
  const w = word;
  const third = /(s|x|z|ch|sh)$/.test(w) || /[^aeiou]o$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
  const ing = /ie$/.test(w) ? `${w.slice(0, -2)}ying` : /[^aeiou]e$/.test(w) && !/(ee|ye|oe)$/.test(w) ? `${w.slice(0, -1)}ing` : `${w}ing`;
  const past = /e$/.test(w) ? `${w}d` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ied` : `${w}ed`;
  return { third, ing, past };
}
const plainForm = (x) => (/^[A-Za-z][A-Za-z'’ -]*$/.test(String(x || '').trim()) ? String(x).trim() : '');

/** {{en-noun}}, {{en-verb}}, {{en-adj}} (cú pháp hiện hành) → dạng biến đổi của từ loại đó. */
export function headForms(body, word) {
  const p = params(body);
  const a = p.pos;
  const w = String(word || '').trim();
  if (!w || /\s/.test(w) && p.name !== 'en-verb') return {};
  if (p.name === 'en-noun') {
    if (a[0] === '-' || a[0] === '!' || a[0] === '?') return { uncountable: a[0] === '-' };
    const out = [];
    for (const x of (a.length ? a : ['+']).filter((y) => y !== '~')) {
      if (x === '+' || x === 's') out.push(x === 's' ? `${w}s` : regular(w).third);
      else if (x === 'es') out.push(`${w}es`);
      else if (plainForm(x)) out.push(plainForm(x));
    }
    if (!out.length && a.includes('~')) out.push(regular(w).third);
    return out.length ? { plural: out[0] } : {};
  }
  if (p.name === 'en-verb') {
    if (/\s/.test(w)) return {}; // cụm động từ: dạng nằm ở động từ chính
    const r = regular(w);
    const dbl = `${w}${w.slice(-1)}`;
    const val = (x, reg, doubled) => (x === undefined || x === '' || x === '+' ? reg : x === '++' ? doubled : plainForm(x));
    const third = val(a[0] === '++' ? '+' : a[0], r.third, r.third);
    const allDouble = a[0] === '++';
    const ing = val(allDouble && a[1] === undefined ? '++' : a[1], r.ing, `${dbl}ing`);
    const past = val(allDouble && a[2] === undefined ? '++' : a[2], r.past, `${dbl}ed`);
    const pp = a[3] !== undefined ? val(a[3], past, `${dbl}ed`) : past;
    return { thirdPerson: third, ing, past, pastParticiple: pp };
  }
  if (p.name === 'en-adj' || p.name === 'en-adv') {
    const x = a[0];
    if (!x || x === '-' || x === 'more' || x === '?') return {};
    if (x === 'er' || x === '+') {
      const st = /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}i` : /e$/.test(w) ? w.slice(0, -1) : w;
      return { comparative: `${st}er`, superlative: `${st}est` };
    }
    const cmp = plainForm(x);
    const sup = plainForm(p.named.sup || a[1] || '');
    return cmp ? { comparative: cmp, ...(sup ? { superlative: sup } : {}) } : {};
  }
  return {};
}

/**
 * Mục tiếng Anh của một trang Wiktionary → { senses: [{ pos, en, examples: [] }], forms: { plural?, thirdPerson?, past?,
 * pastParticiple?, ing?, comparative?, superlative?, uncountable? }, synonyms: [], antonyms: [], collocations: [] }.
 * Nghĩa: dòng "# …" cấp một của từng mục từ loại (tối đa 4 mỗi từ loại), bỏ dòng chỉ là dạng biến đổi của từ khác;
 * ví dụ từ {{ux|en|…}} hoặc dòng "#: ''…''" ngay dưới; đồng nghĩa, trái nghĩa từ {{syn|en|…}}, {{ant|en|…}} và mục
 * "Synonyms", "Antonyms"; collocation từ {{co|en|…}}, {{coi|en|…}}; dạng biến đổi từ {{en-noun}}, {{en-verb}}, {{en-adj}}.
 */
export function parseWiktionaryEntry(wikitext, word = '') {
  const sec = englishSection(wikitext);
  const out = { senses: [], forms: {}, synonyms: [], antonyms: [], collocations: [] };
  if (!sec) return out;
  const w = String(word || '').trim();
  let pos = '', section = '', count = 0, last = null, lastPos = null;
  const addWords = (list, words) => { for (const x of words) if (!list.includes(x) && x.toLowerCase() !== w.toLowerCase()) list.push(x); };
  for (const line of sec.split('\n')) {
    const h = /^(={3,6})\s*([^=]+?)\s*\1\s*$/.exec(line);
    if (h) {
      const title = h[2].trim().toLowerCase();
      if (HEAD_POS[title] || title === 'proverb' || title === 'prepositional phrase') { pos = HEAD_POS[title] || 'phr'; section = 'pos'; count = 0; last = null; lastPos = null; } else section = title;
      continue;
    }
    if (section === 'pos' && /^\{\{en-(noun|verb|adj|adv)\b/.test(line.trim())) {
      for (const t of templates(line)) {
        const f = headForms(t.body, w);
        for (const [k, v] of Object.entries(f)) if (v !== undefined && out.forms[k] === undefined) out.forms[k] = v;
      }
      continue;
    }
    if ((section === 'synonyms' || section === 'antonyms') && /^\*/.test(line)) {
      const ws = templates(line).map((t) => params(t.body)).filter((p) => ['l', 'link', 'll', 'syn', 'ant'].includes(p.name)).flatMap((p) => (p.name === 'syn' || p.name === 'ant' ? wordsOf(p) : wordsOf({ pos: [p.pos[0], p.pos[1]] })));
      addWords(section === 'synonyms' ? out.synonyms : out.antonyms, ws);
      continue;
    }
    if (section !== 'pos' || !pos) continue;
    const def = /^#(?![#:*])\s*(.*)$/.exec(line);
    if (def) {
      last = null;
      const ts = templates(def[1]).map((t) => params(t.body));
      if (ts.some((p) => FORM_OF.test(p.name))) continue;
      const en = cut(stripMarkup(def[1]), 300);
      if (!en || en.length < 3) continue;
      if (count >= SENSE_MAX) { last = lastPos; continue; }
      last = { pos, en, examples: [] };
      lastPos = last;
      out.senses.push(last);
      count++;
      continue;
    }
    const sub = /^#+:\s*(.*)$/.exec(line);
    if (sub && last) {
      const posExCount = out.senses.filter((s) => s.pos === pos).reduce((sum, s) => sum + s.examples.length, 0);
      const canAddEx = count < SENSE_MAX ? last.examples.length < 2 : (last.examples.length < 2 && posExCount < 2);
      for (const t of templates(sub[1])) {
        const p = params(t.body);
        if (['ux', 'uxi', 'usex', 'eg'].includes(p.name) && p.pos[1]) {
          const ex = cut(stripMarkup(p.pos[1]), 300);
          if (ex && canAddEx && !last.examples.includes(ex) && last.examples.length < 2) last.examples.push(ex);
        }
        if (['syn', 'synonyms', 'synonym'].includes(p.name)) addWords(out.synonyms, wordsOf(p));
        if (['ant', 'antonyms', 'antonym'].includes(p.name)) addWords(out.antonyms, wordsOf(p));
        if (['co', 'coi', 'collocation'].includes(p.name) && p.pos[1]) {
          const c = cut(stripMarkup(p.pos[1]), 120);
          if (c && !out.collocations.includes(c)) out.collocations.push(c);
        }
      }
      if (!templates(sub[1]).length && /^''[^']/.test(sub[1].trim()) && canAddEx && last.examples.length < 2) {
        const ex = cut(stripMarkup(sub[1]), 300);
        if (ex && !last.examples.includes(ex)) last.examples.push(ex);
      }
    }
  }
  return out;
}

// ---------- vi.wiktionary ----------
const VI_POS = {
  noun: 'n', verb: 'v', 'tr-verb': 'v', 'intr-verb': 'v', 'trans-verb': 'v', 'intrans-verb': 'v', 't-verb': 'v', 'i-verb': 'v',
  adj: 'adj', adv: 'adv', prep: 'prep', conj: 'conj', phrase: 'phr', idiom: 'phr', 'phr-verb': 'v',
};
const VI_HEAD = {
  'danh từ': 'n', 'động từ': 'v', 'ngoại động từ': 'v', 'nội động từ': 'v', 'tính từ': 'adj', 'phó từ': 'adv', 'trạng từ': 'adv',
  'giới từ': 'prep', 'liên từ': 'conj', 'thành ngữ': 'phr', 'cụm từ': 'phr', 'cụm động từ': 'v',
};
// Mẫu tiêu đề mục nội bộ 2–3 chữ cái trên vi.wiktionary (không phải mã ngôn ngữ kế tiếp như {{-fra-}}, {{-vie-}})
const VI_INNER_TPL = new Set([
  'adj', 'adv', 'art', 'num', 'int', 'ref', 'syn', 'ant', 'rel', 'der', 'drv', 'abb', 'acr',
  'aff', 'suf', 'pre', 'pro', 'sym', 'exp', 'etm', 'alt', 'var', 'see', 'idi', 'phr', 'prn', 'hom', 'ana', 'quo', 'usg', 'col', 'cat', 'pic',
]);

/** Phần "Tiếng Anh" của trang vi.wiktionary ({{-eng-}} hoặc ==Tiếng Anh==) tới ngôn ngữ kế tiếp. */
function viEnglish(wikitext) {
  const t = String(wikitext || '');
  const m = /^(?:\{\{-eng-\}\}|==\s*Tiếng Anh\s*==)\s*$/m.exec(t);
  if (!m) return '';
  const rest = t.slice(m.index + m[0].length);
  const re = /^(?:\{\{-([a-z]{2,3})-\}\}|==[^=].*==)\s*$/gm;
  for (let hit; (hit = re.exec(rest));) {
    const code = hit[1];
    if (!code || (code !== 'eng' && !VI_INNER_TPL.has(code))) return rest.slice(0, hit.index);
  }
  return rest;
}

/**
 * Mục tiếng Anh của trang vi.wiktionary → { senses: [{ pos, vi }] }: dòng "# …" dưới {{-noun-}}, {{-verb-}}… hoặc tiêu đề
 * "Danh từ", "Động từ"… (tối đa 3 nghĩa mỗi từ loại, ≤ 200 ký tự).
 */
export function parseViWiktionary(wikitext) {
  const sec = viEnglish(wikitext);
  const out = { senses: [] };
  if (!sec) return out;
  let pos = '', count = 0;
  for (const line of sec.split('\n')) {
    const tpl = /^\{\{-([a-z-]+)-\}\}\s*$/.exec(line.trim());
    if (tpl) { pos = VI_POS[tpl[1]] || ''; count = 0; continue; }
    const h = /^(={3,5})\s*([^=]+?)\s*\1\s*$/.exec(line.trim());
    if (h) { pos = VI_HEAD[h[2].trim().toLowerCase()] || ''; count = 0; continue; }
    const def = /^#(?![#:*])\s*(.*)$/.exec(line);
    if (!def || !pos || count >= 3) continue;
    const vi = cut(stripMarkup(def[1]).replace(/^[.,;:\s]+|[.;:\s]+$/g, ''), 200);
    if (vi && vi.length >= 2) { out.senses.push({ pos, vi }); count++; }
  }
  return out;
}

// ---------- Datamuse ----------
// Từ chức năng không phải collocation (rel_bga, rel_bgb trả cả "the", "of"…)
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'and', 'or', 'is', 'are', 'was', 'were', 'be', 'been', 'his', 'her', 'their', 'its', 'this', 'that',
  'these', 'those', 'for', 'with', 'on', 'at', 'by', 'from', 'as', 'have', 'has', 'had', 'not', 'no', 'any', 'some', 'such', 'very', 'more', 'most', 'my',
  'your', 'our', 'which', 'who', 'what', 'it', 'he', 'she', 'they', 'we', 'i', 'you', 'but', 'if', 'so', 'than', 'then', 'there', 'can', 'will', 'would',
  'all', 'one', 'into', 'up', 'out', 'about', 'also', 'do', 'does', 'did', 'own', 'other', 'same', 'new']);

/**
 * Kết quả Datamuse /words → kind 'syn' | 'ant': [từ…]; kind 'jjb' (tính từ đứng trước), 'bgb' (từ đứng trước), 'jja' (danh từ
 * đứng sau), 'bga' (từ đứng sau): [{ text, score }] với text là cả cụm (khi có word) và score 0–1 (chia cho điểm cao nhất).
 */
export function fromDatamuse(json, kind, word = '') {
  const list = (Array.isArray(json) ? json : []).filter((x) => x && typeof x.word === 'string' && /^[A-Za-z][A-Za-z'’ -]*$/.test(x.word.trim()));
  if (kind === 'syn' || kind === 'ant') return [...new Set(list.map((x) => x.word.trim()))].slice(0, 12);
  const items = list.filter((x) => !STOP.has(x.word.trim().toLowerCase()));
  const max = Math.max(1, ...items.map((x) => Number(x.score) || 0));
  return items.slice(0, 10).map((x) => {
    const other = x.word.trim();
    const text = !word ? other : kind === 'jjb' || kind === 'bgb' ? `${other} ${word}` : `${word} ${other}`;
    return { text, score: Math.round(((Number(x.score) || 0) / max) * 100) / 100 };
  });
}

// ---------- Hợp nhất ----------
export const DICT_SOURCES = ['oewn', 'wiktionary', 'vi-wiktionary', 'datamuse', 'tatoeba', 'tro-ly', 'tai-lieu'];
const FORM_SOURCES = ['agid', ...DICT_SOURCES];
const POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr'];
// Từ loại thật để lọc nghĩa (onlyPos): "phr" là cụm từ, nguồn ghi cụm động từ là v nên không có nghĩa đúng "phr" để so
const FOCUS_POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj'];
const FORM_KEYS = ['plural', 'past', 'pastParticiple', 'ing', 'comparative', 'superlative'];
const FORM_RE = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const near = (a, b) => { const x = norm(a), y = norm(b); return x === y || (x.length > 25 && y.length > 25 && (x.startsWith(y.slice(0, 25)) || y.startsWith(x.slice(0, 25)))); };

// ---------- Chấm điểm chất lượng câu ví dụ theo chuẩn GDEX-TOEIC ----------
const ARCHAIC_EX_RE = /\b(thou|thee|thy|thine|hath|doth|shalt|ere|quoth|alas|hark|forsooth|betwixt|wherefore)\b/i;
const OFFDOMAIN_EX_RE = /\b(terrorist|terrorists|murder|murdered|parole|hijab|algeria|commute with each other|eigenvalue|polynomial|homomorphism|theorem)\b/i;
const GENERIC_NAME_EX_RE = /\b(Tom|Mary|Sami|Yanni|Janos|Layla)\b/;
const VAGUE_START_EX_RE = /^(This|That|It|They)\s+(whole\s+thing|is|was|are|were)\b/i;
const PRACTICAL_EX_RE = /\b(office|company|meeting|client|customer|schedule|flight|train|hotel|airport|report|budget|contract|manager|employee|staff|department|project|delivery|shipment|order|invoice|receipt|conference|branch|service|policy|ticket|passenger|station|street|traffic|parking|building|store|price|payment|email|document|team|work|business|travel|trip|room|fee|cost|deadline|plan|system|equipment|product|venue|expenses|refund|seminar|applicant|warehouse)\b/i;
const escRe = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Điểm chất lượng của một câu ví dụ theo tiêu chí GDEX-TOEIC (cao hơn là tự nhiên, đúng hình thái và thực tế hơn). */
export function scoreExample(text, word = '', { forms = null, collocations = null } = {}) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return -100;
  const words = s.split(/\s+/).filter(Boolean);
  let score = 0;
  // Câu hoàn chỉnh: chữ cái đầu viết hoa + dấu kết câu
  if (/^[A-Z“"']/.test(s)) score += 2;
  if (/[.?!]["”']?$/.test(s)) score += 3; else score -= 3;
  // Độ dài lý tưởng cho thẻ học (6–24 từ); đẩy mảnh cụt < 5 từ hoặc câu quá dài xuống sau
  if (words.length >= 6 && words.length <= 24) score += 3;
  else if (words.length === 5 || (words.length > 24 && words.length <= 28)) score += 1;
  else if (words.length < 5) score -= 6;
  else score -= 3;
  // Khớp đúng hình thái hợp lệ của từ mục tiêu (chặn dạng phái sinh lệch từ loại như delegate → delegation)
  const ns = norm(s);
  const w = norm(word);
  const validForms = Array.isArray(forms) && forms.length ? [...new Set(forms.map(norm).filter(Boolean))] : (w ? [w] : []);
  if (validForms.length) {
    const exactHit = validForms.some((f) => new RegExp(`\\b${escRe(f)}\\b`).test(ns));
    if (exactHit) score += 4;
    else if (w && ns.includes(w.length > 4 ? w.slice(0, -1) : w)) score += (Array.isArray(forms) && forms.length ? -4 : 1);
  }
  // Từ vựng ngữ cảnh đời sống / công sở / TOEIC & giao với collocation
  if (PRACTICAL_EX_RE.test(s)) score += 3;
  if (Array.isArray(collocations) && collocations.length) {
    const hitCol = collocations.some((c) => {
      const nc = norm(typeof c === 'string' ? c : c && c.text);
      return nc && nc.includes(' ') && ns.includes(nc);
    });
    if (hitCol) score += 3;
  }
  // Loại văn cổ, miền lệch chuẩn, tên riêng lặp khuôn, câu ngắn mơ hồ đại từ
  if (ARCHAIC_EX_RE.test(s)) score -= 8;
  if (OFFDOMAIN_EX_RE.test(s)) score -= 7;
  if (GENERIC_NAME_EX_RE.test(s)) score -= 4;
  if (words.length < 9 && VAGUE_START_EX_RE.test(s)) score -= 3;
  if (/\[[^\]]{12,}\]|\([^)]{24,}\)/.test(s)) score -= 2;
  return score;
}

/** Xếp lại danh sách ví dụ ({ en, ... } hoặc chuỗi) theo độ thực tế và tự nhiên (giữ thứ tự cũ khi bằng điểm). */
export function rankExamples(list, word = '', opts = {}) {
  return [...(list || [])]
    .map((item, idx) => ({ item, idx, sc: scoreExample(typeof item === 'string' ? item : item && item.en, word, opts) }))
    .sort((a, b) => b.sc - a.sc || a.idx - b.idx)
    .map((x) => x.item);
}

/**
 * Hợp nhất thành khối dict đúng schema (vocab[].dict; TA.vocab.dictOf giữ nguyên):
 * { retrieved, senses: [{ pos, en | vi, source }], forms: { …, source }, family: [{ word, pos }], synonyms, antonyms,
 *   collocations: [{ text, source, score? }], examples: [{ en, source }], level: { cefr, gb, tsl, ngsl, bsl, nawl } }.
 * core: kết quả lookupCore (nguồn oewn, agid); wikt: parseWiktionaryEntry; vi: parseViWiktionary; datamuse: { syn: [],
 * ant: [], colloc: [{ text, score }] }. pos (tuỳ chọn): từ loại đang học, nghĩa của nó lên đầu. Trường trống thì bỏ.
 * onlyPos (mặc định false; tự tra: lệnh dict, công cụ MCP): pos là n, v, adj, adv, prep hoặc conj và có nghĩa đúng từ loại đó thì
 * chỉ giữ nghĩa (và ví dụ của Wiktionary) đúng từ loại; không có nghĩa nào đúng thì giữ tất cả (posMismatch báo để gắn cờ).
 * pos rỗng hoặc "phr": không đổi gì. Tra tay trong ứng dụng không lọc: người học chọn nghĩa và từ loại từ mọi nghĩa.
 * Không có gì thì null.
 */
export function mergeDict({ core = null, wikt = null, vi = null, datamuse = null, pos = '', retrieved = '', onlyPos = false } = {}) {
  const out = {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(retrieved)) out.retrieved = retrieved;
  const order = [...new Set([pos, ...(core ? core.pos : []), ...((wikt && wikt.senses) || []).map((s) => s.pos), ...((vi && vi.senses) || []).map((s) => s.pos)])]
    .filter((p) => POS.includes(p));
  let senses = [];
  for (const p of order) {
    const en = [];
    for (const s of ((wikt && wikt.senses) || []).filter((x) => x.pos === p)) if (en.length < 3 && !en.some((e) => near(e.en, s.en))) en.push({ pos: p, en: cut(s.en, 300), source: 'wiktionary' });
    for (const s of ((core && core.senses) || []).filter((x) => x.pos === p)) if (en.length < 3 && !en.some((e) => near(e.en, s.en))) en.push({ pos: p, en: cut(s.en, 300), source: 'oewn' });
    const vs = ((vi && vi.senses) || []).filter((x) => x.pos === p).slice(0, 2).map((s) => ({ pos: p, vi: cut(s.vi, 200), source: 'vi-wiktionary' }));
    senses.push(...en, ...vs);
  }
  const focus = onlyPos && FOCUS_POS.includes(pos) && senses.some((s) => s.pos === pos);
  if (focus) senses = senses.filter((s) => s.pos === pos);
  if (senses.length) out.senses = senses.slice(0, 30);
  // Dạng biến đổi: lõi (2of12id/AGID, nguồn "agid") trước; không có thì Wiktionary
  const pick = (f) => Object.fromEntries(FORM_KEYS.map((k) => [k, plainForm(f[k])]).filter(([, v]) => v && FORM_RE.test(v)));
  const cf = core && core.forms ? pick({ plural: core.forms.uncountable ? '' : core.forms.plural, past: core.forms.past, pastParticiple: core.forms.past ? core.forms.pastParticiple : '', ing: core.forms.ing, comparative: core.forms.comparative, superlative: core.forms.superlative }) : {};
  const wf = wikt && wikt.forms ? pick({ ...wikt.forms, plural: wikt.forms.uncountable ? '' : wikt.forms.plural }) : {};
  if (Object.keys(cf).length) out.forms = { ...cf, source: 'agid' };
  else if (Object.keys(wf).length) out.forms = { ...wf, source: 'wiktionary' };
  const fam = ((core && core.family) || []).filter((f) => f.word && POS.includes(f.pos)).slice(0, 12).map((f) => ({ word: cut(f.word, 60), pos: f.pos }));
  if (fam.length) out.family = fam;
  const list = (...xs) => [...new Set(xs.flat().map((x) => cut(x, 80)).filter(Boolean))].slice(0, 30);
  const syn = list((wikt && wikt.synonyms) || [], (core && core.synonyms) || [], (datamuse && datamuse.syn) || []).slice(0, 12);
  if (syn.length) out.synonyms = syn;
  const ant = list((wikt && wikt.antonyms) || [], (core && core.antonyms) || [], (datamuse && datamuse.ant) || []).slice(0, 8);
  if (ant.length) out.antonyms = ant;
  const coll = [];
  for (const c of [...((datamuse && datamuse.colloc) || [])].sort((a, b) => b.score - a.score)) {
    if (coll.length < 10 && !coll.some((x) => norm(x.text) === norm(c.text))) coll.push({ text: cut(c.text, 120), source: 'datamuse', score: Math.max(0, Math.min(1, Number(c.score) || 0)) });
  }
  for (const t of (wikt && wikt.collocations) || []) if (coll.length < 14 && !coll.some((x) => norm(x.text) === norm(t))) coll.push({ text: cut(t, 120), source: 'wiktionary' });
  if (coll.length) out.collocations = coll;
  const exWord = (core && core.word) || '';
  const exOpts = { forms: core && core.forms && core.forms.all, collocations: coll.length ? coll : null };
  const ex = [];
  const wiktEx = [];
  for (const s of (wikt && wikt.senses) || []) {
    if (focus && s.pos !== pos) continue;
    for (const e of s.examples || []) wiktEx.push(e);
  }
  for (const e of rankExamples(wiktEx, exWord, exOpts)) if (ex.length < 2 && !ex.some((x) => near(x.en, e))) ex.push({ en: cut(e, 300), source: 'wiktionary' });
  for (const e of rankExamples((core && core.examples) || [], exWord, exOpts)) if (ex.length < 4 && !ex.some((x) => near(x.en, e))) ex.push({ en: cut(e, 300), source: 'oewn' });
  if (ex.length) out.examples = ex;
  const lv = core && core.level;
  if (lv) {
    const level = {};
    if (CEFR.includes(lv.cefr)) level.cefr = lv.cefr;
    for (const k of ['gb', 'tsl', 'ngsl', 'bsl', 'nawl']) if (Number.isInteger(lv[k]) && lv[k] > 0) level[k] = lv[k];
    if (Object.keys(level).length) out.level = level;
  }
  const keys = Object.keys(out).filter((k) => k !== 'retrieved');
  return keys.length ? out : null;
}

/**
 * Lỗi (✖) và lưu ý (▲) của một khối dict, cùng luật với validator nội dung: nguồn ngoài danh sách, dạng biến đổi không phải
 * chữ, CEFR sai, điểm collocation ngoài 0–1; ▲ khi không có nghĩa nào. → [{ level: 'error' | 'warn', msg, where }].
 */
export function dictProblems(dict) {
  const out = [];
  const E = (msg, where = '') => out.push({ level: 'error', msg, where });
  const W = (msg, where = '') => out.push({ level: 'warn', msg, where });
  if (!dict || typeof dict !== 'object' || Array.isArray(dict)) { E('"dict" phải là một đối tượng'); return out; }
  if (dict.retrieved !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(dict.retrieved)) E('"retrieved" phải dạng YYYY-MM-DD', '/retrieved');
  const senses = Array.isArray(dict.senses) ? dict.senses : [];
  if (!senses.length) W('"dict" chưa có nghĩa nào ("senses" rỗng)', '/senses');
  senses.forEach((s, i) => {
    if (!s || !DICT_SOURCES.includes(s.source)) E(`nguồn "${s && s.source}" không thuộc ${DICT_SOURCES.join(', ')}`, `/senses/${i}`);
    if (s && s.pos !== undefined && s.pos !== '' && !POS.includes(s.pos)) E(`từ loại "${s.pos}" không hợp lệ`, `/senses/${i}`);
    if (s && !String(s.en || '').trim() && !String(s.vi || '').trim()) W('nghĩa không có "en" lẫn "vi"', `/senses/${i}`);
  });
  if (dict.forms) {
    if (!FORM_SOURCES.includes(dict.forms.source)) E(`nguồn dạng biến đổi "${dict.forms.source}" không hợp lệ`, '/forms');
    for (const [k, v] of Object.entries(dict.forms)) {
      if (k === 'source') continue;
      if (!FORM_KEYS.includes(k)) E(`dạng "${k}" không có trong schema`, `/forms/${k}`);
      else if (!FORM_RE.test(String(v))) E(`dạng "${v}" chỉ được có chữ cái, dấu nháy, gạch nối, dấu cách`, `/forms/${k}`);
    }
  }
  (dict.collocations || []).forEach((c, i) => {
    if (!c || !DICT_SOURCES.includes(c.source)) E('collocation thiếu nguồn hợp lệ', `/collocations/${i}`);
    if (c && c.score !== undefined && !(c.score >= 0 && c.score <= 1)) E('điểm collocation phải trong 0–1', `/collocations/${i}`);
  });
  (dict.examples || []).forEach((x, i) => { if (!x || !DICT_SOURCES.includes(x.source)) E('ví dụ thiếu nguồn hợp lệ', `/examples/${i}`); });
  (dict.family || []).forEach((f, i) => { if (!f || !f.word || !POS.includes(f.pos)) E('họ từ cần "word" và "pos" hợp lệ', `/family/${i}`); });
  if (dict.level && dict.level.cefr !== undefined && !CEFR.includes(dict.level.cefr)) E(`CEFR "${dict.level.cefr}" phải là A1–C2`, '/level/cefr');
  return out;
}

/** Các từ loại có nghĩa trong khối dict (để biết từ có nhiều từ loại cần người học chọn). */
export const dictPos = (dict) => [...new Set(((dict && dict.senses) || []).map((s) => s.pos).filter(Boolean))];

/**
 * Từ loại đang học là n, v, adj, adv, prep hoặc conj mà khối dict có nghĩa nhưng không nghĩa nào đúng từ loại đó (từ điển chỉ có
 * nghĩa của từ loại khác): mảng từ loại có nghĩa, để gắn cờ khi tự tra (mergeDict onlyPos giữ tất cả trong trường hợp này).
 * Đủ nghĩa đúng từ loại, pos rỗng hoặc "phr", hoặc dict không có nghĩa: [].
 */
export function posMismatch(dict, pos) {
  const ps = dictPos(dict);
  return FOCUS_POS.includes(pos) && ps.length && !ps.includes(pos) ? ps : [];
}
