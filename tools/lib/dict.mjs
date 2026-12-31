/** Phân tích Wiktionary EN/VI, Datamuse và hợp nhất với lõi offline thành vocab[].dict (hàm thuần, không gọi mạng). */
import { templates, params, englishSection, HEAD_POS } from './ipa.mjs';
import { dictRank } from './dict-core.mjs';
import { plain } from './domain-loader.mjs';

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
/** Phiên bản bộ đọc: đệm khác số này thì tra lại. */
export const PARSER_VERSION = 2;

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

// ---------- Nhãn và điểm xếp hạng ----------
const LABEL_NAMES = new Set(['term', 'context', 'nhãn', 'cx', 'lb', 'lbl', 'label']);

/** Nhãn của một dòng nghĩa, đọc từ mẫu trước khi stripMarkup bỏ mất. */
function labelsOf(raw) {
  const out = [];
  for (const t of templates(raw)) {
    const p = params(t.body);
    if (!LABEL_NAMES.has(p.name)) continue;
    const words = /^(lb|lbl|label)$/.test(p.name) || /^(en|vi)$/.test(p.pos[0] || '') ? p.pos.slice(1) : p.pos;
    for (const x of words) { const w = stripMarkup(x); if (w && !LABEL_SKIP.has(w) && !out.includes(w)) out.push(w); }
  }
  return out.slice(0, 4);
}

const normVi = (x) => String(x || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Điểm TOEIC của một nghĩa Anh hoặc Việt (TA.dictRank.scoreSense). */
export const scoreSense = (sense, opts = {}) => dictRank().scoreSense(sense, opts);

/** Xếp theo scoreSense giảm dần; bằng điểm giữ thứ tự gốc. */
function rankSenses(list, opts = {}) {
  return list.map((s, i) => ({ s, i, sc: scoreSense(s, { ...opts, order: s.order ?? i }) })).sort((a, b) => b.sc - a.sc || a.i - b.i).map((x) => x.s);
}

// ---------- Wiktionary tiếng Anh ----------
/** Phần của mục tiếng Anh dưới neo "Etymology_N"; neo khác loại thì cả mục. */
function etymologyPart(sec, anchor) {
  const m = /^Etymology[_ ](\d+)$/i.exec(anchor || '');
  if (!m) return sec;
  const head = new RegExp(`^===\\s*Etymology ${m[1]}\\s*===\\s*$`, 'm').exec(sec);
  if (!head) return '';
  const rest = sec.slice(head.index + head[0].length);
  const next = rest.search(/^===[^=].*===\s*$/m);
  return next < 0 ? rest : rest.slice(0, next);
}

/** Mục tiếng Anh của trang (theo neo nếu có), giữ tiêu đề "==English==" để đọc tiếp được. */
export function englishPart(wikitext, anchor = '') {
  const part = etymologyPart(englishSection(wikitext), anchor);
  return part ? `==English==\n${part}` : '';
}

const posOfHeading = (title) => (HEAD_POS[title] || (title === 'proverb' || title === 'prepositional phrase' ? 'phr' : ''));
const HEADING = /^(={3,6})\s*([^=]+?)\s*\1\s*$/;
const HAN_ONLY = /^[\p{Script=Han}\s]+$/u;
const T_NAMES = new Set(['t', 't+', 'tt', 'tt+', 't-simple', 'l']);

/** Các từ tiếng Việt trên một dòng "Vietnamese:" của bảng dịch. */
function viTerms(rest) {
  const out = [];
  const found = templates(rest).map((t) => params(t.body));
  for (const p of found) if (T_NAMES.has(p.name) && p.pos[0] === 'vi' && p.pos[1]) out.push(stripMarkup(p.pos[1]));
  if (!found.some((p) => /^(t|tt)(\+|-|$)/.test(p.name) || p.name === 'l')) {
    let raw = rest;
    for (let i = 0; i < 4 && /\{\{/.test(raw); i++) raw = raw.replace(/\{\{[^{}]*\}\}/g, '');
    out.push(...stripMarkup(raw.replace(/\([^()]*\)/g, '')).split(/[,;]/).map((x) => x.trim()));
  }
  return [...new Set(out.filter((x) => x && !HAN_ONLY.test(x) && /\p{L}/u.test(x)))];
}

/** Bảng dịch sang tiếng Việt của trang en.wiktionary → [{ pos, gloss, vi: [] }]. */
export function parseEnTranslationsVi(wikitext, { anchor = '' } = {}) {
  const sec = etymologyPart(englishSection(wikitext), anchor);
  const out = [];
  let pos = '', block = null;
  for (const line of sec.split('\n')) {
    const h = HEADING.exec(line);
    if (h) {
      const title = h[2].trim().toLowerCase();
      if (posOfHeading(title)) pos = posOfHeading(title); else if (/^etymology/.test(title)) pos = '';
      block = null;
      continue;
    }
    if (!pos) continue;
    const t = line.trim();
    if (/^\{\{trans-(top|top-also)\s*[|}]/.test(t)) {
      const first = templates(t)[0];
      const gloss = first ? stripMarkup(params(first.body).pos[0] || '') : '';
      block = gloss ? { pos, gloss, vi: [] } : null;
      if (block) out.push(block);
      continue;
    }
    if (/^\{\{trans-bottom/.test(t)) { block = null; continue; }
    const m = block && /^\*:?\s*Vietnamese:\s*(.*)$/.exec(t);
    if (m) for (const x of viTerms(m[1])) if (!block.vi.includes(x) && block.vi.length < 6) block.vi.push(x);
  }
  return out.filter((b) => b.vi.length);
}

/**
 * Mục tiếng Anh của một trang Wiktionary → { senses: [{ pos, en, examples, labels?, plain? }], forms, synonyms, antonyms,
 * collocations, translations?, alt? }. Đọc mọi dòng "#" và "##" (nghĩa con kế thừa nhãn cha), không cắt; alt = { title,
 * anchor } khi trang chỉ có "alt sp". anchor "Etymology_N": chỉ đọc mục từ nguyên đó.
 */
export function parseWiktionaryEntry(wikitext, word = '', { anchor = '' } = {}) {
  const sec = etymologyPart(englishSection(wikitext), anchor);
  const out = { senses: [], forms: {}, synonyms: [], antonyms: [], collocations: [] };
  if (!sec) return out;
  const w = String(word || '').trim();
  let pos = '', section = '', last = null, parentLabels = [], alt = null;
  const addWords = (list, words) => { for (const x of words) if (!list.includes(x) && x.toLowerCase() !== w.toLowerCase()) list.push(x); };
  for (const line of sec.split('\n')) {
    const h = HEADING.exec(line);
    if (h) {
      const title = h[2].trim().toLowerCase();
      if (posOfHeading(title)) { pos = posOfHeading(title); section = 'pos'; last = null; parentLabels = []; } else section = title;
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
    const def = /^(#{1,2})(?![#:*])\s*(.*)$/.exec(line);
    if (def) {
      last = null;
      const body = def[2];
      const ts = templates(body).map((t) => params(t.body));
      const own = labelsOf(body);
      if (def[1] === '#') parentLabels = own;
      if (ts.some((p) => FORM_OF.test(p.name))) {
        const sp = ts.find((p) => p.name === 'alt sp' || p.name === 'alternative spelling of');
        if (sp && sp.pos[1] && !alt) { const [title, a = ''] = sp.pos[1].split('#'); alt = { title: stripMarkup(title), anchor: a }; }
        continue;
      }
      const en = cut(stripMarkup(body), 300);
      if (!en || en.length < 3) continue;
      const labels = def[1] === '#' ? own : [...new Set([...parentLabels, ...own])].slice(0, 4);
      const plain = own.length ? cut(stripMarkup(body.replace(/\{\{(?:lb|lbl|label)\|[^{}]*\}\}/g, '')), 300) : en;
      last = { pos, en, examples: [], ...(labels.length ? { labels } : {}), ...(plain !== en && plain.length > 2 ? { plain } : {}) };
      out.senses.push(last);
      continue;
    }
    const sub = /^#+:\s*(.*)$/.exec(line);
    if (sub && last) {
      for (const t of templates(sub[1])) {
        const p = params(t.body);
        if (['ux', 'uxi', 'usex', 'eg'].includes(p.name) && p.pos[1]) {
          const ex = cut(stripMarkup(p.pos[1]), 300);
          if (ex && !last.examples.includes(ex) && last.examples.length < 2) last.examples.push(ex);
        }
        if (['syn', 'synonyms', 'synonym'].includes(p.name)) addWords(out.synonyms, wordsOf(p));
        if (['ant', 'antonyms', 'antonym'].includes(p.name)) addWords(out.antonyms, wordsOf(p));
        if (['co', 'coi', 'collocation'].includes(p.name) && p.pos[1]) {
          const c = cut(stripMarkup(p.pos[1]), 120);
          if (c && !out.collocations.includes(c)) out.collocations.push(c);
        }
      }
      if (!templates(sub[1]).length && /^''[^']/.test(sub[1].trim()) && last.examples.length < 2) {
        const ex = cut(stripMarkup(sub[1]), 300);
        if (ex && !last.examples.includes(ex)) last.examples.push(ex);
      }
    }
  }
  const translations = parseEnTranslationsVi(wikitext, { anchor });
  if (translations.length) out.translations = translations;
  if (!out.senses.length && alt) out.alt = alt;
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
  const m = /^(?:\{\{-eng-\}\}|==\s*(?:Tiếng Anh|\{\{\s*langname\s*\|\s*en\s*(?:\|[^{}]*)?\}\})\s*==)\s*$/m.exec(t);
  if (!m) return '';
  const rest = t.slice(m.index + m[0].length);
  const re = /^(?:\{\{-([a-z]{2,3})-\}\}|==[^=].*==)\s*$/gm;
  for (let hit; (hit = re.exec(rest));) {
    const code = hit[1];
    if (!code || (code !== 'eng' && !VI_INNER_TPL.has(code))) return rest.slice(0, hit.index);
  }
  return rest;
}

const VI_SECTION = { n: 'n', noun: 'n', v: 'v', verb: 'v', adj: 'adj', adv: 'adv', prep: 'prep', conj: 'conj', phr: 'phr', phrase: 'phr', idiom: 'phr' };

/** Mọi nghĩa của mục tiếng Anh trên vi.wiktionary, gom theo từ loại qua mọi tiêu đề, khử trùng, chưa cắt. */
function viSenses(wikitext) {
  const sec = viEnglish(wikitext);
  const out = [], seen = new Set();
  let pos = '';
  for (const line of sec.split('\n')) {
    const t = line.trim();
    const tpl = /^\{\{-([a-z-]+)-\}\}$/.exec(t);
    if (tpl) { pos = VI_POS[tpl[1]] || ''; continue; }
    const sc = /^={2,5}\s*\{\{\s*section\s*\|\s*([a-z-]+)[^{}]*\}\}\s*={2,5}$/.exec(t);
    if (sc) { pos = VI_SECTION[sc[1]] || ''; continue; }
    const h = /^(={3,5})\s*([^=]+?)\s*\1$/.exec(t);
    if (h) { pos = VI_HEAD[h[2].trim().toLowerCase()] || ''; continue; }
    const def = /^#{1,2}(?![#:*])\s*(.*)$/.exec(line);
    // Dòng mở đầu bằng cụm in đậm là thành ngữ lạc (rác FVDP)
    if (!def || !pos || def[1].startsWith("'''")) continue;
    const labels = labelsOf(def[1]);
    // Nhãn đã đọc vào labels[] nên bỏ mẫu lb khỏi chữ
    const text = stripMarkup(def[1].replace(/\{\{(?:lb|lbl|label)\|[^{}]*\}\}/g, '')).replace(/\(\(([^()]*)\)([^()]*)\)/g, '($1$2)').replace(/\(\(([^()]*)\)\)/g, '($1)');
    const vi = cut(text.replace(/^[.,;:\s]+|[.;:\s]+$/g, ''), 200);
    const key = `${pos}|${normVi(vi)}`;
    if (vi.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push({ pos, vi, labels });
  }
  return out;
}

/** Nghĩa Việt chưa khớp: bỏ dòng trùng với 2A, xếp hạng rồi rải đều theo từ loại, tối đa max dòng. */
function looseFrom(senses, { paired = [], tabs = null, max = 6 } = {}) {
  const used = new Set(paired.map(normVi));
  const order = tabs || [...new Set(senses.map((s) => s.pos))];
  const groups = order.map((p) => rankSenses(senses.filter((s) => s.pos === p && !used.has(normVi(s.vi))), { paired }));
  const picked = groups.map(() => []);
  for (let i = 0, n = 0; n < max && groups.some((g) => i < g.length); i++) {
    for (let j = 0; j < groups.length && n < max; j++) if (groups[j][i]) { picked[j].push(groups[j][i]); n++; }
  }
  return picked.flat().map((s) => ({ pos: s.pos, vi: s.vi, source: 'vi-wiktionary' }));
}

/** Mục tiếng Anh của trang vi.wiktionary → { senses (mọi nghĩa, kèm labels), looseVi (chưa khớp, ≤ 6) }. */
export function parseViWiktionaryV2(wikitext, { paired = [] } = {}) {
  const senses = viSenses(wikitext);
  return { senses, looseVi: looseFrom(senses, { paired }) };
}

/** Bản cũ: { senses: [{ pos, vi }] }, tối đa 3 nghĩa điểm cao nhất mỗi từ loại, giữ thứ tự trang. */
export function parseViWiktionary(wikitext) {
  const all = viSenses(wikitext);
  const keep = new Set([...new Set(all.map((s) => s.pos))].flatMap((p) => rankSenses(all.filter((s) => s.pos === p)).slice(0, 3)));
  return { senses: all.filter((s) => keep.has(s)).map(({ pos, vi }) => ({ pos, vi })) };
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
export const DICT_SOURCES = ['oewn', 'wiktionary', 'vi-wiktionary', 'datamuse', 'tatoeba', 'tro-ly', 'tai-lieu', 'nhip-toeic', 'wikidata'];
const FORM_SOURCES = ['agid', ...DICT_SOURCES];
const POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr'];
// Từ loại thật để lọc nghĩa (onlyPos): "phr" là cụm từ, nguồn ghi cụm động từ là v nên không có nghĩa đúng "phr" để so
const FOCUS_POS = ['n', 'v', 'adj', 'adv', 'prep', 'conj'];
const FORM_KEYS = ['plural', 'past', 'pastParticiple', 'ing', 'comparative', 'superlative'];
const FORM_RE = /^[A-Za-z][A-Za-z'’ -]{0,59}$/;
const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const near = (a, b) => { const x = norm(a), y = norm(b); return x === y || (x.length > 25 && y.length > 25 && (x.startsWith(y.slice(0, 25)) || y.startsWith(x.slice(0, 25)))); };

// ---------- Chấm điểm câu ví dụ ----------
/** Điểm chất lượng của một câu ví dụ (TA.dictRank.scoreExample). */
export const scoreExample = (text, word = '', opts = {}) => dictRank().scoreExample(text, word, opts);

/** Xếp lại danh sách ví dụ ({ en, ... } hoặc chuỗi) theo độ thực tế và tự nhiên (giữ thứ tự cũ khi bằng điểm). */
export function rankExamples(list, word = '', opts = {}) {
  return [...(list || [])]
    .map((item, idx) => ({ item, idx, sc: scoreExample(typeof item === 'string' ? item : item && item.en, word, opts) }))
    .sort((a, b) => b.sc - a.sc || a.idx - b.idx)
    .map((x) => x.item);
}

/** Dạng biến đổi: lõi (2of12id/AGID, nguồn "agid") trước; không có thì Wiktionary. */
function formsBlock(core, wikt) {
  const pick = (f) => Object.fromEntries(FORM_KEYS.map((k) => [k, plainForm(f[k])]).filter(([, v]) => v && FORM_RE.test(v)));
  const cf = core && core.forms ? pick({ plural: core.forms.uncountable ? '' : core.forms.plural, past: core.forms.past, pastParticiple: core.forms.past ? core.forms.pastParticiple : '', ing: core.forms.ing, comparative: core.forms.comparative, superlative: core.forms.superlative }) : {};
  const wf = wikt && wikt.forms ? pick({ ...wikt.forms, plural: wikt.forms.uncountable ? '' : wikt.forms.plural }) : {};
  if (Object.keys(cf).length) return { ...cf, source: 'agid' };
  return Object.keys(wf).length ? { ...wf, source: 'wiktionary' } : null;
}

// ---------- Ghép 2A ----------
const GLOSS_SKIP = new Set(['something', 'someone', 'somebody']);
const keywords = (x) => new Set((String(x || '').toLowerCase().match(/[a-z]+/g) || [])
  .filter((w) => !STOP.has(w) && !GLOSS_SKIP.has(w)).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)));
const jaccard = (a, b) => { const n = [...a].filter((x) => b.has(x)).length; return n ? n / (a.size + b.size - n) : 0; };

/**
 * Gắn bảng dịch 2A vào nghĩa cùng từ loại có Jaccard ≥ 0,25; không khớp thì dòng trans-top làm nghĩa Anh của cặp.
 * → { wiktSenses, paired: [mọi từ Việt của 2A] }.
 */
export function pairTranslations(wikt) {
  const wiktSenses = ((wikt && wikt.senses) || []).map((s, i) => ({ ...s, order: i, terms: [] }));
  const keys = wiktSenses.map((s) => keywords(s.plain || s.en));
  const paired = [];
  for (const [i, b] of ((wikt && wikt.translations) || []).entries()) {
    const g = keywords(b.gloss);
    let best = -1, top = 0.25;
    wiktSenses.forEach((s, j) => { const x = s.pos === b.pos && !s.alone ? jaccard(g, keys[j]) : 0; if (x >= top) { best = j; top = x; } });
    paired.push(...b.vi);
    if (best < 0) wiktSenses.push({ pos: b.pos, en: b.gloss, examples: [], order: i, terms: [...b.vi], alone: true });
    else for (const v of b.vi) if (!wiktSenses[best].terms.includes(v)) wiktSenses[best].terms.push(v);
  }
  for (const s of wiktSenses) { if (s.terms.length) s.vi = s.terms.join(', '); delete s.terms; delete s.alone; }
  return { wiktSenses, paired };
}

/** Mô tả tiếng Anh có khớp một trong các nghĩa (Jaccard ≥ 0,25) không; dùng cho 2C Wikidata. */
export function matchesSense(desc, senses) {
  const a = keywords(desc);
  return senses.some((s) => jaccard(a, keywords(s.plain || s.en)) >= 0.25);
}

// ---------- view (/api/dict) ----------
/** Khối hiển thị của đặc tả 6.5 (TA.dictRank.buildView), trả đối tượng Node thường. */
export const buildView = (input = {}) => plain(dictRank().buildView({ online: 'none', ...input }));

/** Cắt view còn ≤ max byte UTF-8; vừa sẵn thì trả chính nó. */
export function trimView(view, max = 8192) {
  const out = dictRank().trimViewTo8KB(view, max);
  return out === view ? view : plain(out);
}

/**
 * Hợp nhất thành khối dict đúng schema (vocab[].dict; TA.vocab.dictOf giữ nguyên):
 * { retrieved, senses: [{ pos, en | vi, source }], forms: { …, source }, family: [{ word, pos }], synonyms, antonyms,
 *   collocations: [{ text, source, score? }], examples: [{ en, source }], level: { cefr, gb, tsl, ngsl, bsl, nawl } }.
 * core: kết quả lookupCore (nguồn oewn, agid); wikt: parseWiktionaryEntry; vi: parseViWiktionary(V2); wikidata: { en, vi };
 * Cắt sau xếp hạng: ≤ 6 nghĩa mỗi từ loại, ≤ 2 ví dụ (chỉ có lõi thì như TA.dict.fromCore). datamuse: { syn: [],
 * ant: [], colloc: [{ text, score }] }. pos (tuỳ chọn): từ loại đang học, nghĩa của nó lên đầu. Trường trống thì bỏ.
 * onlyPos (mặc định false; tự tra: lệnh dict, công cụ MCP): pos là n, v, adj, adv, prep hoặc conj và có nghĩa đúng từ loại đó thì
 * chỉ giữ nghĩa (và ví dụ của Wiktionary) đúng từ loại; không có nghĩa nào đúng thì giữ tất cả (posMismatch báo để gắn cờ).
 * pos rỗng hoặc "phr": không đổi gì. Tra tay trong ứng dụng không lọc: người học chọn nghĩa và từ loại từ mọi nghĩa.
 * Không có gì thì null.
 */
export function mergeDict({ core = null, wikt = null, vi = null, wikidata = null, datamuse = null, pos = '', retrieved = '', onlyPos = false } = {}) {
  const out = {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(retrieved)) out.retrieved = retrieved;
  const { wiktSenses, paired } = pairTranslations(wikt);
  const order = [...new Set([pos, ...(core ? core.pos : []), ...wiktSenses.map((s) => s.pos), ...((vi && vi.senses) || []).map((s) => s.pos), wikidata ? 'n' : ''])]
    .filter((p) => POS.includes(p));
  let senses = [];
  for (const p of order) {
    const used = new Set(paired.map(normVi));
    const vs = rankSenses(((vi && vi.senses) || []).filter((x) => x.pos === p && !used.has(normVi(x.vi))), { paired }).slice(0, 3)
      .map((s) => ({ pos: p, vi: cut(s.vi, 200), source: 'vi-wiktionary' }));
    if (p === 'n' && wikidata) vs.unshift({ pos: p, en: cut(wikidata.en, 300), vi: cut(wikidata.vi, 200), source: 'wikidata' });
    const en = [];
    const room = 6 - vs.length;
    for (const s of rankSenses(wiktSenses.filter((x) => x.pos === p))) {
      if (en.length < room && !en.some((e) => near(e.en, s.en))) en.push({ pos: p, en: cut(s.en, 300), ...(s.vi ? { vi: cut(s.vi, 200) } : {}), source: 'wiktionary' });
    }
    let oewn = 0;
    for (const s of ((core && core.senses) || []).filter((x) => x.pos === p)) {
      if (en.length < room && oewn < 3 && !en.some((e) => near(e.en, s.en))) { en.push({ pos: p, en: cut(s.en, 300), source: 'oewn' }); oewn++; }
    }
    senses.push(...en, ...vs);
  }
  const focus = onlyPos && FOCUS_POS.includes(pos) && senses.some((s) => s.pos === pos);
  if (focus) senses = senses.filter((s) => s.pos === pos);
  if (senses.length) out.senses = senses.slice(0, 30);
  const forms = formsBlock(core, wikt);
  if (forms) out.forms = forms;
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
  const exMax = wikt ? 2 : 4;
  for (const e of rankExamples(wiktEx, exWord, exOpts)) if (ex.length < 2 && !ex.some((x) => near(x.en, e))) ex.push({ en: cut(e, 300), source: 'wiktionary' });
  for (const e of rankExamples((core && core.examples) || [], exWord, exOpts)) if (ex.length < exMax && !ex.some((x) => near(x.en, e))) ex.push({ en: cut(e, 300), source: 'oewn' });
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
