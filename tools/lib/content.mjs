/**
 * Đọc, kiểm tra và biên dịch thư mục content/ thành data/content.js.
 * Dùng bởi tools/content.mjs (CLI) và tools/test.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { validate } from './schema.mjs';
import { validateIpa } from './ipa.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PATHS = {
  root: ROOT,
  content: path.join(ROOT, 'content'),
  sessions: path.join(ROOT, 'content', 'sessions'),
  examples: path.join(ROOT, 'content', 'examples'),
  inbox: path.join(ROOT, 'content', '_inbox'),
  schema: path.join(ROOT, 'content', 'schema', 'session.schema.json'),
  out: path.join(ROOT, 'data', 'content.js'),
  assets: path.join(ROOT, 'tai-lieu'),
};

export const ID_RE = /^(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Tên thư mục buổi học hợp lệ (YYYY-MM-DD-slug), không có "/", "\" hay "..". */
export const isSessionId = (s) => typeof s === 'string' && ID_RE.test(s);
/** Tệp đánh dấu bản sao do tools/evals/grade.mjs setup tạo (cùng tên với COPY_MARKER trong grade.mjs). */
export const COPY_MARKER = '.nhip-eval-copy';
export const LETTERS = ['A', 'B', 'C', 'D'];
export const ANSWER_SOURCES = ['tai-lieu', 'nguoi-hoc', 'tro-ly'];
/** Tiền tố bắt buộc của explain khi answerSource là "tro-ly" (validator chỉ so phần đầu TRO_LY_MARK). */
export const TRO_LY_PREFIX = '(Đáp án do trợ lý đề xuất, hãy đối chiếu với giáo viên.) ';
export const TRO_LY_MARK = '(Đáp án do trợ lý đề xuất';

export const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

/** child nằm trong parent (hoặc chính là parent). Cả hai nên là đường dẫn thật (realPath). */
export function isInside(child, parent) {
  const key = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  const r = path.relative(key(parent), key(child));
  return r === '' || (r !== '..' && !r.startsWith('..' + path.sep) && !path.isAbsolute(r));
}

/**
 * Đường dẫn thật: mở rộng tên ngắn 8.3 của Windows (C:\Users\OMNIBO~1) và liên kết, kể cả khi phần cuối
 * chưa tồn tại. So sánh hai đường dẫn chỉ đúng sau bước này.
 */
export function realPath(p) {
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

/** Thư mục gốc gần nhất (từ dir đi lên) là một bản của dự án này; không có thì ''. */
export function findProjectRoot(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'tools', 'content.mjs')) && fs.existsSync(path.join(d, 'content', 'schema', 'session.schema.json'))) return d;
    if (path.dirname(d) === d) return '';
  }
}

export function hash(value) {
  return crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex').slice(0, 12);
}

export function fold(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase().trim();
}

export function slugify(s) {
  // Cắt trước rồi mới bỏ gạch nối ở hai đầu, để slug không kết thúc bằng "-"
  return fold(s).replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '') || 'buoi-hoc';
}

/** Tên tệp ASCII không dấu, giữ đuôi: "BTVN buổi 9 (25_9).PDF" → "btvn-buoi-9-25-9.pdf". */
export function slugFile(name) {
  const ext = path.extname(name);
  const base = fold(name.slice(0, name.length - ext.length)).replace(/[^a-z0-9]+/g, '-').slice(0, 48).replace(/^-+|-+$/g, '') || 'tep';
  return base + fold(ext).replace(/[^a-z0-9.]/g, '');
}

/** Ngày YYYY-MM-DD có thật (loại 2026-09-31, 2026-02-29). */
export function realDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const pad2 = (n) => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

/** "today" ghi trong COPY_MARKER của bản sao eval (tools/evals/grade.mjs setup); không có hoặc hỏng thì ''. */
function evalCopyToday() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, COPY_MARKER), 'utf8'));
    return m && realDate(m.today) ? m.today : '';
  } catch { return ''; }
}

/**
 * Nguồn của "hôm nay": 'env' (NHIP_TODAY=YYYY-MM-DD), 'eval' (ngày của kịch bản trong COPY_MARKER; chỉ bản sao
 * eval có tệp này, dự án của người học thì không) hoặc 'clock' (đồng hồ máy).
 */
export function todaySource() {
  if (realDate(process.env.NHIP_TODAY)) return 'env';
  return evalCopyToday() ? 'eval' : 'clock';
}

/** Hôm nay theo giờ máy (không phải UTC). NHIP_TODAY=YYYY-MM-DD, hoặc COPY_MARKER của bản sao eval, cố định ngày khi chạy thử/đánh giá. */
export function localToday() {
  if (realDate(process.env.NHIP_TODAY)) return process.env.NHIP_TODAY;
  const t = evalCopyToday();
  if (t) return t;
  const d = new Date();
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export const weekday = (isoDate) => WEEKDAYS[new Date(`${isoDate}T00:00:00Z`).getUTCDay()];

/**
 * Đoán ngày trong tên tệp: 2026-09-25, 20260925, 25-09-2026, "ngay 25 thang 9", 25-9 / 25_9
 * (năm gần hôm nay nhất). Bỏ qua số đứng sau part/câu/trang/bài… Không đoán được → ''.
 */
export function guessDate(name, today = localToday()) {
  const s = fold(name);
  let m = s.match(/(?<!\d)(20\d{2})[-_.](\d{1,2})[-_.](\d{1,2})(?!\d)/) || s.match(/(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/);
  if (m && realDate(iso(m[1], m[2], m[3]))) return iso(m[1], m[2], m[3]);
  m = s.match(/(?<!\d)(\d{1,2})[-_.](\d{1,2})[-_.](20\d{2})(?!\d)/);
  if (m && realDate(iso(m[3], m[2], m[1]))) return iso(m[3], m[2], m[1]);
  const nearest = (day, mon) => {
    const ty = Number(today.slice(0, 4));
    let best = '', diff = Infinity;
    for (const y of [ty - 1, ty, ty + 1]) {
      const d = iso(y, mon, day);
      if (!realDate(d)) continue;
      const x = Math.abs(Date.parse(d) - Date.parse(today));
      if (x < diff) { best = d; diff = x; }
    }
    return best;
  };
  m = s.match(/ngay\s*(\d{1,2})\s*thang\s*(\d{1,2})/);
  if (m && nearest(Number(m[1]), Number(m[2]))) return nearest(Number(m[1]), Number(m[2]));
  const re = /(?<!\d)(\d{1,2})[-_](\d{1,2})(?!\d)/g;
  let x;
  while ((x = re.exec(s))) {
    re.lastIndex = x.index + 1; // chồng lấn: "buoi-9-25-9" thử cả "25-9"
    if (/(?:part|p|cau|trang|page|bai|unit|lesson|q|so|test)[\s_-]*$/.test(s.slice(0, x.index))) continue;
    const d = nearest(Number(x[1]), Number(x[2]));
    if (d) return d;
  }
  return '';
}

// ---------- Nhập nhiều từ ----------
// Tên cột hay gặp ở hàng tiêu đề của bảng từ vựng, theo nhóm (STT, từ, phiên âm, loại từ, nghĩa, ví dụ, ghi chú).
// So chữ thường CÓ dấu: nghĩa "nợ", "tủ", "tự" không trùng "no", "tu". Dạng không dấu chỉ có cho tên nhiều âm tiết.
const VOCAB_COLUMNS = new Map(Object.entries({
  stt: ['stt', 'no', '#', 'số thứ tự'],
  word: ['từ', 'từ vựng', 'từ mới', 'tu vung', 'tu moi', 'word', 'words', 'vocabulary', 'vocab'],
  ipa: ['ipa', 'phiên âm', 'phien am', 'pronunciation'],
  pos: ['loại từ', 'từ loại', 'loai tu', 'tu loai', 'pos', 'part of speech'],
  meaning: ['nghĩa', 'nghia', 'nghĩa tiếng việt', 'nghia tieng viet', 'meaning', 'meanings'],
  example: ['ví dụ', 'vi du', 'câu ví dụ', 'cau vi du', 'example', 'examples'],
  note: ['ghi chú', 'ghi chu', 'note', 'notes'],
}).flatMap(([group, names]) => names.map((n) => [n, group])));
// Loại từ viết tắt hoặc viết đủ (Anh, Việt) → giá trị của "pos"
const POS_NAMES = {
  n: 'n', noun: 'n', 'danh tu': 'n', v: 'v', verb: 'v', 'dong tu': 'v', adj: 'adj', adjective: 'adj', 'tinh tu': 'adj',
  adv: 'adv', adverb: 'adv', 'trang tu': 'adv', prep: 'prep', preposition: 'prep', 'gioi tu': 'prep', conj: 'conj', conjunction: 'conj',
  'lien tu': 'conj', phr: 'phr', phrase: 'phr', 'phrasal verb': 'phr', 'phr v': 'phr', 'cum tu': 'phr', 'cum dong tu': 'phr', idiom: 'phr',
  'noun phrase': 'phr', 'verb phrase': 'phr',
};
const headerKey = (c) => String(c || '').normalize('NFC').toLowerCase().replace(/[*_=`.:]/g, '').replace(/\s+/g, ' ').trim();
/**
 * Hàng tiêu đề: các ô là tên cột của ít nhất hai nhóm khác nhau ("Từ | Nghĩa", "STT | Word | IPA").
 * Dòng từ vựng thật có hai phía cùng nhóm ("note - ghi chú", "word - từ", "example - ví dụ") thì không.
 */
const isHeaderRow = (cells) => new Set(cells.map((c) => VOCAB_COLUMNS.get(headerKey(c))).filter(Boolean)).size >= 2;
/** "noun", "(v)", "v.", "Động từ" → "n" / "v" …; không phải loại từ → ''. */
export const posOf = (c) => POS_NAMES[fold(c).replace(/[()[\].]/g, ' ').replace(/\s+/g, ' ').trim()] || '';
// Ký tự chỉ có trong phiên âm IPA (ə ɪ ʊ ˈ ː θ ŋ …): ô không có dấu / … / vẫn được nhận là phiên âm
const IPA_CHAR = /[æðθŋɐ-ʯʰ-˿]/;
const isIpaCell = (c) => /^(\/[^/]+\/|\[[^\]]+\])$/.test(c) || (IPA_CHAR.test(c) && /^[a-zæðθŋɐ-ʯʰ-˿.\s-]+$/i.test(c));
// Dấu chỉ tiếng Việt có (mũ, trăng, hỏi, móc, nặng) hoặc đ: ô có dấu này là nghĩa, không phải câu ví dụ tiếng Anh
const VIET_MARK = new RegExp(`[${[0x302, 0x306, 0x309, 0x31b, 0x323].map((x) => String.fromCharCode(x)).join('')}]`);
const isViet = (c) => /[đĐ]/.test(c) || VIET_MARK.test(c.normalize('NFD'));
/** 4 ký tự đầu của mỗi từ ≥ 3 ký tự trong cụm (cùng cách validator kiểm tra câu ví dụ). */
const wordStems = (w) => fold(w).split(/\s+/).filter((x) => x.length >= 3).map((x) => x.slice(0, 4));
const unmark = (s) => s.replace(/^[*_]+|[*_]+$/g, '').trim();
// Số thứ tự và dấu đầu dòng: "1." "1)" "1/" "(1)" "a)" "-" "•", và ký hiệu Word dán ra ("·", "", "", "●", "▪" …)
const LIST_MARK = /^(?:[-*+•–—·∙●○◦▪■□►▸➢➤✓✔§\uF0A7\uF0B7\uF0D8]|\d{1,3}[.)/]|\(\d{1,3}\)|[a-zA-Z][.)])\s+/;
/** Dòng còn một ô bảng tính mở ngoặc kép (Excel bọc trong "…" ô có xuống dòng, tab hoặc dấu "; "" là một "). */
function openQuote(s) {
  let q = false, start = true;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') i++; else q = false; } } else if (ch === '\t') start = true;
    else { if (start && ch === '"') q = true; start = false; }
  }
  return q;
}
/** Các dòng của danh sách; ô có ngoặc kép kéo dài nhiều dòng (Alt+Enter trong Excel) được nối lại, chỉ khi đóng ngoặc trong 20 dòng và có tab. */
function vocabRecords(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let rec = lines[i];
    if (openQuote(rec)) {
      for (let j = i + 1; j < lines.length && j <= i + 20; j++) {
        const joined = lines.slice(i, j + 1).join('\n');
        if (openQuote(joined)) continue;
        if (joined.includes('\t')) { rec = joined; i = j; }
        break;
      }
    }
    out.push(rec);
  }
  return out;
}
/** Các ô cách nhau bằng tab. Ô trong ngoặc kép: bỏ ngoặc ngoài, "" → ", xuống dòng trong ô → "; " (sau dấu câu: dấu cách). */
function tsvCells(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let j = i + 1, val = '';
      for (; j < line.length; j++) {
        if (line[j] !== '"') val += line[j];
        else if (line[j + 1] === '"') { val += '"'; j++; } else break;
      }
      if (j < line.length && (j + 1 === line.length || line[j + 1] === '\t')) {
        out.push(val.split(/\s*\n\s*/).filter(Boolean).reduce((a, p) => (a ? a + (/[.,;:!?]$/.test(a) ? ' ' : '; ') + p : p), '').replace(/\t/g, ' '));
        i = j + 2;
        continue;
      }
    }
    const k = line.indexOf('\t', i);
    const end = k < 0 ? line.length : k;
    out.push(line.slice(i, end));
    i = end + 1;
  }
  return out;
}

/**
 * Lõi đọc danh sách từ (không phụ thuộc tệp). Mỗi dòng: "word (pos) /ipa/ - nghĩa" (phiên âm và loại từ theo
 * thứ tự nào cũng được), hoặc các ô cách nhau bằng tab (dán từ bảng tính, ô Excel có ngoặc kép). Bỏ số thứ tự và dấu
 * đầu dòng ("1.", "(1)", "1/", "-", "•", "·", "a)"), dấu Markdown (**, ==, <u>), hàng tiêu đề và cột STT. Trong các ô,
 * phiên âm và loại từ (kể cả "noun", "động từ") nhận theo dạng; ô tiếng Anh chứa từ là câu ví dụ, ô còn lại đầu tiên là nghĩa.
 * Giống hệt lõi của ô "Nhập nhiều từ" trong ứng dụng (js/domain/vocab.js parseVocabLines); test so hai bên.
 */
export function parseVocabLines(text) {
  const rows = [];
  for (const rawLine of vocabRecords(text)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    line = line.replace(LIST_MARK, '').replace(/\*\*|==|`|<\/?u>/gi, '').trim();
    if (!line) continue;
    let word = line, meaning = '', ipa = '', pos = '', example = '';
    if (line.includes('\t')) {
      const cells = tsvCells(line).map((c) => unmark(c)).filter(Boolean);
      if (isHeaderRow(cells)) continue; // hàng tiêu đề
      if (cells.length > 1 && /^\d{1,4}[.)]?$/.test(cells[0])) cells.shift();        // cột STT
      word = cells.shift() || '';
      const rest = [];
      for (const c of cells) {
        if (!ipa && isIpaCell(c)) ipa = /^[/[]/.test(c) ? c : `/${c}/`;
        else if (!pos && posOf(c)) pos = posOf(c);
        else rest.push(c);
      }
      const stems = wordStems(word);
      const ei = stems.length ? rest.findIndex((c) => !isViet(c) && stems.some((st) => fold(c).includes(st))) : -1;
      if (ei >= 0) {
        example = rest[ei];
        meaning = rest.filter((_, k) => k !== ei)[0] || '';
      } else {
        meaning = rest[0] || '';
        example = rest[1] || '';
      }
    } else {
      const m = line.match(/^(.+?)\s*(?:\s[-–—:=]\s|:\s)\s*(.+)$/);
      if (m) { word = m[1]; meaning = m[2]; }
      if (isHeaderRow([word, meaning])) continue; // "Từ - Nghĩa"
    }
    // Phiên âm và loại từ viết liền sau từ, thứ tự nào cũng được; chỉ nhận nếu cột riêng chưa có
    for (let k = 0; k < 2; k++) {
      const ipaM = word.match(/^(.+?)\s*(\/[^/]+\/|\[[^\]]+\])\s*$/);
      if (ipaM) { word = ipaM[1]; ipa = ipa || ipaM[2]; continue; }
      const posM = word.match(/^(.+?)\s*\(([^()]{1,24})\)\s*$/);
      if (posM && posOf(posM[2])) { word = posM[1]; pos = pos || posOf(posM[2]); continue; }
      break;
    }
    word = unmark(word);
    rows.push({
      word, meaning: unmark(meaning),
      ...(pos ? { pos } : {}), ...(ipa ? { ipa } : {}), ...(example ? { example: unmark(example) } : {}),
    });
  }
  return rows.filter((r) => r.word);
}

// Dấu chữ màu và chữ ẩn mà lệnh read in ra ({màu đỏ: B}, {ẩn: Đáp án: A}); lồng nhau được ({ẩn: {màu đỏ: x}})
const DOCX_MARK = /\{(?:màu [^{}:\n]+|ẩn): ([^{}\n]*)\}/g;
const DOCX_MARK_LEFT = /\{(?:màu [^{}:\n]+|ẩn): /;
/** Bỏ dấu {màu …: x} và {ẩn: x} của lệnh read, giữ chữ bên trong: "101. {màu đỏ: B}" → "101. B". */
export function stripDocxMarks(s) {
  let t = String(s ?? '');
  if (!t.includes('{')) return t;
  t = t.normalize('NFC');
  for (let prev = ''; prev !== t;) { prev = t; t = t.replace(DOCX_MARK, '$1'); }
  return t;
}
/** Chuỗi còn dấu {màu …: hoặc {ẩn: của lệnh read (chép Markdown của read vào nội dung mà chưa bỏ dấu). */
export const hasDocxMark = (s) => DOCX_MARK_LEFT.test(String(s ?? '').normalize('NFC'));

/** Tách một dòng CSV (có ngoặc kép) theo dấu phân cách d. */
function splitCsv(line, d) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch !== '"') cur += ch;
      else if (line[i + 1] === '"') { cur += '"'; i++; } else q = false;
    } else if (ch === '"' && !cur.trim()) q = true;
    else if (ch === d) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}
const unquotedCount = (line, ch) => splitCsv(line, ch).length - 1;
const VOCAB_SEP = /\s[-–—:=]\s|:\s/;

/**
 * Danh sách từ cho lệnh vocab: như parseVocabLines, và thêm hai dạng tệp mà lệnh read hay người học đưa ra:
 * bảng Markdown (| từ | loại từ | nghĩa |) và CSV (dấu "," hoặc ";", có ngoặc kép). csv: tệp .csv thì mọi dòng là CSV.
 * Dấu chữ màu, chữ ẩn của read ({màu xanh dương: shipment}) được bỏ trước khi tách cột.
 */
export function parseVocabText(text, { csv = false } = {}) {
  const lines = [];
  let delim = '';
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const raw = stripDocxMarks(rawLine);
    const line = raw.trim();
    if (/^\|.*\|$/.test(line)) {
      const cells = line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').replace(/<br\s*\/?>/gi, ' ').trim());
      if (!cells.every((c) => !c || /^:?-{2,}:?$/.test(c))) lines.push(cells.join('\t')); // bỏ hàng "| --- |"
      continue;
    }
    if (line && !line.startsWith('#') && !line.includes('\t') && (csv || !VOCAB_SEP.test(line))) {
      // Không phải tệp .csv: chỉ coi là CSV khi có từ 3 cột ("shipment,n,lô hàng"); câu thường có một dấu phẩy thì không
      const semi = unquotedCount(line, ';'), comma = unquotedCount(line, ',');
      const d = csv ? (delim ||= semi > comma ? ';' : ',') : semi >= 2 && semi > comma ? ';' : comma >= 2 ? ',' : '';
      const cells = d ? splitCsv(line, d) : [];
      if (cells.length > 1) { lines.push(cells.join('\t')); continue; }
    }
    lines.push(raw);
  }
  return parseVocabLines(lines.join('\n'));
}

/**
 * Lý do một dòng từ vựng đọc ra có vẻ sai cột (để lệnh vocab dừng lại); ổn thì ''.
 * Chỉ coi là hàng tiêu đề khi từ VÀ nghĩa là tên của hai cột khác nhau ("Word → IPA"): "from → từ", "debt → nợ",
 * "note → ghi chú" là từ vựng thật.
 */
export function vocabRowProblem(r) {
  if (!r.meaning) return 'chưa có nghĩa';
  if (/^\d+[.)]?$/.test(r.word)) return 'từ chỉ là số (cột STT?)';
  if (isHeaderRow([r.word, r.meaning])) return 'từ và nghĩa đều là tên cột (hàng tiêu đề?)';
  if (posOf(r.meaning)) return 'nghĩa chỉ là loại từ (lệch cột?)';
  return wordProblem(r.word) || (hasDocxMark(r.meaning) || hasDocxMark(r.example) ? 'còn dấu {màu …: …} hoặc {ẩn: …} của lệnh read' : '');
}

/** "word" còn số thứ tự, /ipa/, dấu Markdown hoặc dấu {màu …} của read: '' nếu ổn. */
export function wordProblem(w) {
  if (hasDocxMark(w)) return 'còn dấu {màu …: …} hoặc {ẩn: …} của lệnh read';
  if (/^\d{1,3}[.)]\s/.test(w)) return 'còn số thứ tự ở đầu';
  if (/\/[^/]+\//.test(w)) return 'còn /phiên âm/';
  if (/[*=|•[\]{}]/.test(w)) return 'còn dấu Markdown hoặc ký tự lạ (* = | • [ ] { })';
  if ((w.match(/\(/g) || []).length !== (w.match(/\)/g) || []).length) return 'ngoặc đơn không khớp (dòng ghi chú?)';
  return '';
}

/**
 * Khoá bị lặp trong cùng một đối tượng JSON: [{ key, line }]. JSON.parse lặng lẽ giữ bản cuối,
 * nên "vocab" viết hai lần thì bản đầu biến mất khi build và bị xoá hẳn ở lần ghi tệp sau.
 */
export function duplicateKeys(raw) {
  const out = [];
  const stack = []; // Set khoá của mỗi đối tượng đang mở; null cho mảng
  let line = 1;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\n') line++;
    else if (ch === '{') stack.push(new Set());
    else if (ch === '[') stack.push(null);
    else if (ch === '}' || ch === ']') stack.pop();
    else if (ch === '"') {
      let j = i + 1;
      while (j < raw.length && raw[j] !== '"') j += raw[j] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      let k = j + 1;
      while (k < raw.length && /\s/.test(raw[k])) k++;
      if (top && raw[k] === ':') {
        let key;
        try { key = JSON.parse(raw.slice(i, j + 1)); } catch { key = raw.slice(i + 1, j); }
        if (top.has(key)) out.push({ key, line }); else top.add(key);
      }
      i = j;
    }
  }
  return out;
}

export function readJSON(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const value = JSON.parse(raw);
  const dup = duplicateKeys(raw);
  if (dup.length) {
    const e = new Error(`${dup.slice(0, 3).map((d) => `khoá "${d.key}" bị lặp ở dòng ${d.line}`).join('; ')}`
      + ' (JSON chỉ giữ bản cuối, bản trước bị bỏ): gộp các bản thành một');
    e.duplicate = true;
    throw e;
  }
  return value;
}

// ---------- Ghi JSON cùng kiểu với content/examples ----------
const isPrim = (v) => v === null || typeof v !== 'object';
const isFlat = (v) => isPrim(v) || (Array.isArray(v) ? v.every(isPrim)
  : Object.values(v).every((x) => x === undefined || isPrim(x) || (Array.isArray(x) && x.every(isPrim))));
const EXPAND_ITEMS = new Set(['exercises']); // mỗi bài tập luôn trải nhiều dòng như bài mẫu
// Từ vựng có trường lồng (audio { us, uk }, family [{ word, pos }]) vẫn nằm trên một dòng như từ phẳng khi đủ ngắn
const INLINE_ITEMS = new Set(['vocab']);
const flatDeep = (v) => !isPrim(v) && !Array.isArray(v)
  && Object.values(v).every((x) => x === undefined || isFlat(x) || (Array.isArray(x) && x.every(isFlat)));
// Chữ luôn ghi ở dạng NFC; đường dẫn tệp giữ nguyên từng byte (tên tệp trên đĩa có thể không phải NFC),
// kể cả đường dẫn lồng trong vocab.audio ({ "us": "tai-lieu/…" }), exam.paper, dictations[].media.path
const RAW_KEYS = new Set(['url', 'audio', 'image', 'paper', 'path', '$schema']);
const nfc = (v, k) => (typeof v === 'string' && !RAW_KEYS.has(k) ? v.normalize('NFC') : v);
const childKey = (parent, k) => (RAW_KEYS.has(parent) ? parent : k);

function inlineJSON(v, key = '') {
  if (isPrim(v)) return JSON.stringify(nfc(v, key));
  if (Array.isArray(v)) return `[${v.map((x) => inlineJSON(x, key)).join(', ')}]`;
  const e = Object.entries(v).filter(([, x]) => x !== undefined);
  return e.length ? `{ ${e.map(([k, x]) => `${JSON.stringify(k)}: ${inlineJSON(x, childKey(key, k))}`).join(', ')} }` : '{}';
}

// Câu nghe (có audio, ảnh hoặc lời thoại) và câu rất dài trải nhiều dòng như bài mẫu nghe:
// id/no/part/passage một dòng, choices/answer/answerSource/errorType một dòng, mỗi khoá khác một dòng
const Q_GROUP = { id: 'meta', no: 'meta', part: 'meta', passage: 'meta', choices: 'ans', answer: 'ans', answerSource: 'ans', errorType: 'ans' };
const spreadQuestion = (q) => ['audio', 'image', 'transcript'].some((k) => q[k] != null) || inlineJSON(q).length > 600;

function groupedJSON(q, indent, groups = Q_GROUP) {
  const lines = [];
  let last = null;
  for (const [k, x] of Object.entries(q)) {
    if (x === undefined) continue;
    const g = Object.hasOwn(groups, k) ? groups[k] : k;
    const item = `${JSON.stringify(k)}: ${inlineJSON(x, k)}`;
    if (lines.length && g === last) lines[lines.length - 1] += `, ${item}`;
    else lines.push(item);
    last = g;
  }
  return `{\n${lines.map((l) => `${indent}  ${l}`).join(',\n')}\n${indent}}`;
}

/**
 * JSON dễ đọc như content/examples: đối tượng "phẳng" (từ vựng, câu đọc, tài liệu) nằm trên một dòng,
 * câu nghe trải nhiều dòng theo nhóm khoá, đối tượng rất dài (đoạn văn Part 6–7) mỗi khoá một dòng,
 * mảng giá trị đơn nằm trên một dòng, còn lại thụt 2 dấu cách.
 */
export function formatJSON(value, indent = '', key = '') {
  if (isPrim(value)) return JSON.stringify(nfc(value, key));
  const inner = indent + '  ';
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    if (value.every(isPrim)) return inlineJSON(value, key);
    const items = value.map((x) => inner + ((!isFlat(x) && !(INLINE_ITEMS.has(key) && flatDeep(x))) || EXPAND_ITEMS.has(key) ? formatJSON(x, inner)
      : key === 'questions' && spreadQuestion(x) ? groupedJSON(x, inner)
        : isPrim(x) || Array.isArray(x) || inlineJSON(x).length <= 600 ? inlineJSON(x)
          : isFlat(x) ? formatJSON(x, inner) : groupedJSON(x, inner, {}))); // đoạn văn dài, từ có nhiều trường: mỗi khoá một dòng
    return `[\n${items.join(',\n')}\n${indent}]`;
  }
  const e = Object.entries(value).filter(([, x]) => x !== undefined);
  if (!e.length) return '{}';
  return `{\n${e.map(([k, x]) => `${inner}${JSON.stringify(k)}: ${formatJSON(x, inner, childKey(key, k))}`).join(',\n')}\n${indent}}`;
}

/** Ghi tệp qua tệp tạm cùng thư mục rồi đổi tên: người đọc (máy chủ, build, trang) không bao giờ thấy tệp ghi dở. */
export function atomicWrite(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}-${crypto.randomBytes(4).toString('hex')}.part`;
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx' });
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* bỏ qua */ }
    throw e;
  }
}

export function writeJSON(file, value) {
  atomicWrite(file, formatJSON(value) + '\n');
}

/** Đọc mọi thư mục buổi học. */
export function loadAll(base = PATHS.sessions) {
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => {
      const dir = path.join(base, d.name);
      const entry = { id: d.name, dir, json: null, lesson: '', errors: [], warnings: [] };
      const jf = path.join(dir, 'session.json');
      if (!fs.existsSync(jf)) { entry.errors.push({ file: rel(jf), msg: 'thiếu session.json' }); return entry; }
      try {
        const v = readJSON(jf);
        // null, số, chuỗi, mảng: JSON đúng nhưng không phải một buổi học (trước đây buổi biến mất khỏi build mà không báo)
        if (v === null || typeof v !== 'object' || Array.isArray(v)) {
          entry.errors.push({ file: rel(jf), msg: 'session.json phải là một đối tượng { "date": "YYYY-MM-DD", "title": "…", … } (xem content/examples/)' });
        } else entry.json = v;
      } catch (e) { entry.errors.push({ file: rel(jf), msg: e.duplicate ? e.message : `JSON không hợp lệ: ${e.message}` }); }
      const lf = path.join(dir, 'lesson.md');
      // Bỏ chú thích HTML (gợi ý của khung `new`): ứng dụng sẽ hiện chúng thành chữ
      if (fs.existsSync(lf)) entry.lesson = fs.readFileSync(lf, 'utf8').replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '').trim();
      return entry;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Đường dẫn tài liệu/âm thanh/ảnh: trả về '' nếu dùng được, ngược lại là lý do. */
function pathProblem(p) {
  if (!p || /^(https?:|mailto:|data:(image|audio)\/)/i.test(p)) return ''; // ảnh/âm thanh nhúng vẫn chạy
  if (path.isAbsolute(p) || /^[a-z][\w+.-]*:/i.test(p)) {                   // C:\..., /x, \\máy\chia-sẻ, giao thức khác
    return `"${p}" phải là https://… hoặc đường dẫn tương đối từ gốc dự án (vd. tai-lieu/<id>/de.pdf)`;
  }
  const abs = path.resolve(ROOT, p.replace(/[?#].*$/, ''));                 // cho phép #page=40, ?v=2
  const r = path.relative(ROOT, abs);
  if (r === '..' || r.startsWith('..' + path.sep) || path.isAbsolute(r)) return `"${p}" nằm ngoài thư mục dự án`;
  // .tmp/ là thư mục tạm của agent, bị xoá khi chạy clean (trước khi báo xong): tệp ở đó biến mất sau khi check đã đạt
  if (isScratchPath(p)) {
    return `"${p}" nằm trong .tmp/ (thư mục tạm, bị xoá khi chạy clean): chép tệp vào tai-lieu/<session-id>/ bằng node tools/content.mjs attach, `
      + 'hoặc trích ảnh bằng read <tệp.docx> --media tai-lieu/<session-id>/hinh';
  }
  return fs.existsSync(abs) ? '' : `không tìm thấy tệp "${p}" (đường dẫn tính từ gốc dự án; chép tệp vào bằng: node tools/content.mjs attach <session-id> <tệp>)`;
}

/** Đường dẫn tương đối trỏ vào .tmp/ ở gốc dự án (thư mục tạm của agent), kể cả "./.tmp/x", "tai-lieu/../.tmp/x". */
export function isScratchPath(p) {
  p = String(p || '');
  if (!p || path.isAbsolute(p) || /^[a-z][\w+.-]*:/i.test(p)) return false;
  const top = path.relative(ROOT, path.resolve(ROOT, p.replace(/[?#].*$/, ''))).split(path.sep)[0];
  return (process.platform === 'win32' ? top.toLowerCase() : top) === '.tmp';
}

/** Mọi resources[].url, audio, image của các buổi còn trỏ vào .tmp/: ["<id> /exercises/0/questions/1/image: .tmp/x.png", …]. */
export function scratchRefs(entries) {
  const out = [];
  for (const e of entries) {
    const j = e.json && typeof e.json === 'object' ? e.json : {};
    arr(j.resources).forEach((r, i) => { if (r && isScratchPath(r.url)) out.push(`${e.id} /resources/${i}: ${r.url}`); });
    arr(j.exercises).forEach((x, xi) => {
      const items = [...arr(x && x.passages).map((p, pi) => [p, `passages/${pi}`]), ...arr(x && x.questions).map((q, qi) => [q, `questions/${qi}`])];
      for (const [o, w] of items) {
        for (const k of ['audio', 'image']) if (o && isScratchPath(o[k])) out.push(`${e.id} /exercises/${xi}/${w}/${k}: ${o[k]}`);
      }
    });
  }
  return out;
}

// Ứng dụng chọn thẻ <audio>/<img> theo trường, nên đuôi tệp phải hợp với trường
const AUDIO_EXT = ['mp3', 'm4a', 'mp4', 'aac', 'wav', 'ogg', 'oga', 'opus', 'webm', 'flac'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'];

function mediaWarning(k, p) {
  if (!p || /^data:/i.test(p)) return '';
  const ext = ((p.replace(/[?#].*$/, '').match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
  if (!ext) return '';
  if (k === 'audio' && !AUDIO_EXT.includes(ext)) {
    return IMAGE_EXT.includes(ext) ? `"${p}" là ảnh; đặt vào "image"` : `định dạng .${ext} có thể không phát được trong trình duyệt; nên chuyển sang .mp3`;
  }
  if (k === 'image' && !IMAGE_EXT.includes(ext)) {
    return AUDIO_EXT.includes(ext) ? `"${p}" là tệp âm thanh; đặt vào "audio"` : `định dạng .${ext} có thể không hiện được trong trình duyệt; nên chuyển sang .jpg hoặc .png`;
  }
  return '';
}

function walkStrings(v, where, fn) {
  if (typeof v === 'string') fn(v, where);
  else if (Array.isArray(v)) v.forEach((x, i) => walkStrings(x, `${where}/${i}`, fn));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walkStrings(x, `${where}/${k}`, fn);
}
// Ký tự điều khiển (trừ tab, xuống dòng) và U+FFFD (ký tự thay thế): dấu hiệu tệp nguồn sai bảng mã (vd. UTF-16 đọc như UTF-8)
const BAD_CHARS = new RegExp(`[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f${String.fromCharCode(0xfffd)}]`);
const normWords = (t) => fold(t).replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Câu có chỗ trống của bài tập, đã điền sẵn từng lựa chọn (chữ thường, không dấu câu): để phát hiện câu ví dụ
 * của từ vựng làm lộ đáp án (hoặc dạy câu sai). Lấy từ prompt có ___ và câu "(131) ___" trong đoạn văn.
 * Kể cả câu đã có đáp án: thẻ từ vựng hiện (tab Từ vựng, ôn thẻ) trước khi người học làm bài.
 */
function filledBlanks(j) {
  const out = [];
  for (const x of arr(j.exercises)) {
    const passages = new Map(arr(x.passages).map((p) => [p.id, String(p.text || '')]));
    for (const q of arr(x.questions)) {
      if (!Array.isArray(q.options)) continue;
      const srcs = /_{2,}/.test(q.prompt || '') ? [q.prompt] : [];
      if (q.passage && q.no != null) {
        for (const s of (passages.get(q.passage) || '').split(/(?<=[.!?])\s+|\n+/)) {
          if (s.includes(`(${q.no})`) && /_{2,}/.test(s)) srcs.push(s.replace(`(${q.no})`, ''));
        }
      }
      for (const s of srcs) {
        const at = s.search(/_{2,}/);
        const before = normWords(s.slice(0, at)).split(' ').filter(Boolean);
        const after = normWords(s.slice(at).replace(/^_+/, '')).split(' ').filter(Boolean);
        for (const o of q.options) {
          const ow = normWords(o).split(' ').filter(Boolean);
          const c = [...before, ...ow, ...after].join(' ');
          if (c.split(' ').length < 4 || !ow.length) continue;
          // Mọi đoạn 5 từ liền nhau chứa lựa chọn ("despite the heavy rain the"): câu ví dụ cắt ngắn từ câu của đề vẫn bị bắt
          const L = Math.max(5, ow.length + 2), windows = [];
          for (let b = 0; b <= L - ow.length; b++) {
            const a = L - ow.length - b;
            if (b <= before.length && a <= after.length) windows.push([...before.slice(before.length - b), ...ow, ...after.slice(0, a)].join(' '));
          }
          out.push({ c, o: ow.join(' '), no: q.no ?? q.id, windows });
        }
      }
    }
  }
  return out;
}

// ---------- Trường v2 (ADR-003): âm thanh, ảnh, emoji, dạng từ của từ; bài do trợ lý soạn; cờ; mẫu 7 phần ----------
/** Khoá giọng của vocab.audio: Mỹ, Anh, Úc, Canada. */
export const ACCENTS = ['us', 'uk', 'au', 'ca'];
export const VOCAB_AUDIO_EXT = ['mp3', 'ogg', 'oga', 'opus', 'm4a', 'wav'];
export const VOCAB_IMAGE_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
/** Mục bắt buộc của lesson.md khi "mau": 7. */
export const MAU_HEADINGS = ['Tóm tắt', 'Trọng tâm', 'Tự kiểm tra'];

/**
 * vocab.audio.<giọng> hoặc vocab.image: đường dẫn tương đối từ gốc dự án, dạng a/b (không có \), nằm trong tai-lieu/,
 * đúng đuôi, tệp có thật. '' nếu dùng được, ngược lại là lý do (lỗi).
 */
export function vocabMediaProblem(p, kind, root = ROOT) {
  const exts = kind === 'audio' ? VOCAB_AUDIO_EXT : VOCAB_IMAGE_EXT;
  const eg = kind === 'audio' ? 'tai-lieu/tu-vung/itinerary.us.commons.mp3' : 'tai-lieu/tu-vung/img/warehouse.jpg';
  if (typeof p !== 'string' || !p.trim()) return `cần đường dẫn tệp, vd. "${eg}"`;
  if (p.includes('\\')) return `"${p}" phải dùng dấu / (không dùng \\), vd. "${eg}"`;
  if (/^[a-z][\w+.-]*:/i.test(p) || p.startsWith('/')) return `"${p}" phải là đường dẫn tương đối từ gốc dự án, trong tai-lieu/ (không dùng https://, C:\\… hay /…), vd. "${eg}"`;
  const segs = p.split('/');
  if (segs[0] !== 'tai-lieu' || segs.length < 2 || segs.some((s) => !s || s === '.' || s === '..' || /[?#]/.test(s))) {
    return `"${p}" phải là tệp trong tai-lieu/ (không có "..", "?", "#"), vd. "${eg}"`;
  }
  const ext = ((p.match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
  if (!exts.includes(ext)) return `"${p}": đuôi phải là ${exts.map((x) => `.${x}`).join(', ')}`;
  let file = false;
  try { file = fs.statSync(path.join(root, ...segs)).isFile(); } catch { /* không có */ }
  return file ? '' : `không tìm thấy tệp "${p}" (tính từ gốc dự án; tải bằng node tools/content.mjs ${kind === 'audio' ? 'audio <session-id>' : 'image <session-id> --pick …'}, hoặc sửa đường dẫn)`;
}

let RGI_EMOJI = null;
try { RGI_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v'); } catch { /* Node < 20 (không có cờ v): dùng cách kiểm tra gần đúng */ }

/** Đúng một emoji (kể cả chuỗi ZWJ 👨‍👩‍👧, cờ 🇻🇳, keycap 1️⃣, màu da 👍🏽); chữ, số, hai emoji thì không. */
export function isOneEmoji(s) {
  if (typeof s !== 'string' || !s) return false;
  if (RGI_EMOJI) return RGI_EMOJI.test(s);
  const n = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length : 1;
  return n === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s) && !/\p{L}/u.test(s);
}

/** Mục của mẫu 7 phần còn thiếu trong lesson.md: "## Tóm tắt", "## Trọng tâm", "## Tự kiểm tra" (được đánh số: "## 1. Tóm tắt"). */
export function missingMauHeadings(lesson) {
  const heads = String(lesson || '').normalize('NFC').split(/\r?\n/)
    .map((l) => l.match(/^##(?!#)[ \t]+(?:\d{1,2}[.)][ \t]*)?(.*?)[ \t#]*$/)).filter(Boolean).map((m) => fold(m[1]));
  // "## Tóm tắt", "## Tóm tắt buổi học", "## Tóm tắt: …"; không nhận "## Tóm tắtx"
  return MAU_HEADINGS.filter((h) => {
    const f = fold(h);
    return !heads.some((x) => x.startsWith(f) && (x.length === f.length || /[\s:(–—-]/.test(x[f.length])));
  });
}

/**
 * Phiên âm của một từ ("ipa", "ipa2") theo quy ước đích kiểu Oxford Learner's (tools/lib/ipa.mjs validateIpa, docs/luu-tru/ke-hoach-v3.md
 * §A2): ký hiệu ngoài bảng, dấu dài hay dấu trọng âm sai chỗ, thiếu trọng âm ở từ nhiều âm tiết… Mọi vấn đề, cả mức error lẫn
 * warn của validateIpa, chỉ là lưu ý ▲ (không bao giờ lỗi ✖) và phiên âm không bao giờ bị sửa: phiên âm của tài liệu là của giáo
 * viên, chỉ báo. Không rõ giọng nên kiểm theo bảng chung của hai giọng (''): "ipaSource" chỉ ghi nguồn, phiên âm của tài liệu
 * có thể là giọng Anh hay giọng Mỹ, và `ipa --giong uk` đổi vai của "ipa" và "ipa2".
 */
function checkVocabIpa(v, where, W) {
  for (const key of ['ipa', 'ipa2']) {
    const val = v[key];
    if (typeof val !== 'string' || !val.trim()) continue;
    const problems = validateIpa(val, '', { word: v.word });
    if (!problems.length) continue;
    const hint = v[`${key}Source`] === 'wiktionary' ? 'phiên âm tự lấy: chạy lại lệnh ipa với --overwrite, hoặc sửa tay' : 'chỉ báo, không tự sửa phiên âm của tài liệu';
    W(`phiên âm "${val.trim()}": ${problems.map((p) => p.msg).join('; ')}. Sửa "${key}" theo quy ước kiểu Oxford Learner's, hoặc xoá nếu không chắc (${hint})`, `${where}/${key}`);
  }
}

/** Trường v2 của một từ (đã đúng schema): tệp audio/image, ghi công, emoji, dạng từ; bản 4: ipa2, dict. */
function checkVocabV2(v, where, root, E, W) {
  const has = (s) => typeof s === 'string' && s.trim() !== '';
  const audio = v.audio && typeof v.audio === 'object' ? v.audio : null;
  const keys = audio ? Object.keys(audio) : [];
  if (audio && !keys.length) W('"audio" trống: bỏ trường, hoặc chạy node tools/content.mjs audio <session-id>', where);
  for (const k of keys) {
    const bad = vocabMediaProblem(audio[k], 'audio', root);
    if (bad) E(`audio.${k}: ${bad}`, where);
  }
  if (keys.length && !has(v.audioCredit)) W('có "audio" nhưng thiếu "audioCredit" (tác giả · giấy phép · nguồn; bản ghi CC BY, CC BY-SA bắt buộc ghi công)', where);
  if (!keys.length && has(v.audioCredit)) W('có "audioCredit" nhưng không có "audio"', where);
  if (v.ipaSource !== undefined && !has(v.ipa)) W('có "ipaSource" nhưng không có "ipa": bỏ "ipaSource"', where);
  if (v.image !== undefined) {
    const bad = vocabMediaProblem(v.image, 'image', root);
    if (bad) E(`image: ${bad}`, where);
    else if (!has(v.imageCredit)) W('có "image" nhưng thiếu "imageCredit" (tác giả · giấy phép · nguồn)', where);
  } else if (has(v.imageCredit)) W('có "imageCredit" nhưng không có "image"', where);
  if (v.emoji !== undefined && !isOneEmoji(v.emoji)) {
    const fix = isOneEmoji(`${v.emoji}\uFE0F`) ? ` (thêm ký tự U+FE0F ngay sau "${v.emoji}" để hiện dạng emoji)` : '';
    E(`"emoji" phải là đúng một emoji, vd. "📦"; nhận ${JSON.stringify(v.emoji)}${fix}`, where);
  }
  const seen = new Set();
  (Array.isArray(v.family) ? v.family : []).forEach((f, k) => {
    const key = `${fold(f.word)}|${f.pos}`;
    if (seen.has(key)) W(`dạng từ "${f.word}" (${f.pos}) bị lặp`, `${where}/family/${k}`);
    seen.add(key);
    const wp = wordProblem(f.word);
    if (wp) W(`dạng từ "${f.word}" ${wp}`, `${where}/family/${k}`);
  });
  // Bản 4: phiên âm giọng còn lại; khối tra từ điển (nguồn của từng mục: schema kiểm tra)
  if (v.ipa2 !== undefined) {
    if (!has(v.ipa2)) E('"ipa2" trống: bỏ trường, hoặc ghi phiên âm giọng còn lại', where);
    else if (has(v.ipa) && v.ipa2.trim() === v.ipa.trim()) W('"ipa2" trùng "ipa": "ipa2" dành cho giọng còn lại (vd. giọng Anh khi "ipa" là giọng Mỹ); không có thì bỏ trường', where);
  }
  if (v.ipa2Source !== undefined && !has(v.ipa2)) W('có "ipa2Source" nhưng không có "ipa2": bỏ "ipa2Source"', where);
  checkVocabIpa(v, where, W);
  if (v.dict !== undefined) {
    const senses = Array.isArray(v.dict.senses) ? v.dict.senses : [];
    if (!senses.length) W('"dict" chưa có nghĩa nào ("senses" rỗng): tra lại, hoặc bỏ khối "dict"', `${where}/dict`);
    senses.forEach((s, k) => { if (!has(s.en) && !has(s.vi)) W('nghĩa không có "en" lẫn "vi": bỏ mục này', `${where}/dict/senses/${k}`); });
  }
}

// ---------- Bản dữ liệu 4 (docs/luu-tru/ke-hoach-v3.md §2.3): bài chép chính tả, đề thi thử ----------
/** Đuôi tệp của bài chép chính tả mà ứng dụng phát được (TA.util.MEDIA_EXT: audio và video). */
export const DICTATION_MEDIA_EXT = ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'webm', 'flac', 'mp4', 'mkv', 'mov', 'm4v'];
const PAPER_EXT = ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif'];
/** Ngưỡng của bài chép chính tả: chồng lấn tối đa giữa hai câu liền nhau (giây, lỗi); câu dài, câu nhiều từ (lưu ý). */
export const DICTATION_LIMITS = { overlap: 0.2, seconds: 20, words: 40 };
const extOf = (p) => ((String(p).replace(/[?#].*$/, '').match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
const secText = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

/**
 * Tệp của bài chép chính tả, đề thi thử (media.path, exam.listening.audio, exam.paper): tệp có thật trong tai-lieu/
 * (hoặc tệp giữ chỗ của bài mẫu trong content/examples/), dấu /, không có "..", "?", "#", đúng đuôi. '' nếu dùng được.
 */
export function localFileProblem(p, exts, eg) {
  const s = String(p ?? '');
  if (!/^(tai-lieu|content\/examples)\/[^?#\\:]+$/.test(s) || s.split('/').some((x) => !x || x === '.' || x === '..')) {
    return `"${s}" phải là tệp trong tai-lieu/<session-id>/ (đường dẫn tương đối từ gốc dự án, dấu /, không có "..", "?", "#"), vd. "${eg}"; `
      + 'chép tệp vào bằng node tools/content.mjs attach <session-id> <tệp>';
  }
  if (!exts.includes(extOf(s))) return `"${s}": đuôi phải là ${exts.map((x) => `.${x}`).join(', ')}`;
  return pathProblem(s);
}

/**
 * dictations[] của một buổi (đã đúng schema): id, nguồn và tệp, mốc từng câu, câu quá dài, focus. Nguồn "youtube": mã video ở
 * "media": { "videoId" } (hoặc "youtubeId" kiểu cũ), không có tệp; mã đúng 11 ký tự thì schema đã kiểm.
 */
function checkDictations(j, E, W, placeholder) {
  const ids = new Set();
  arr(j.dictations).forEach((d, i) => {
    const where = `/dictations/${i}`;
    if (ids.has(d.id)) E(`id bài chép chính tả "${d.id}" bị lặp`, where);
    ids.add(d.id);
    const m = d.media || {};
    const tts = m.tts === true;
    if (m.path && tts) E('chọn một: "media": { "path": … } (tệp nghe, video) hoặc { "tts": true } (giọng máy đọc), không cả hai', where);
    if (d.source === 'youtube') {
      if (!m.videoId && !d.youtubeId) E('nguồn "youtube" cần "youtubeId" hoặc "media": { "videoId": "<mã 11 ký tự sau v= trong địa chỉ video>" } (nên dùng "media": { "videoId" })', where);
      else if (m.videoId && d.youtubeId && m.videoId !== d.youtubeId) E(`hai mã video khác nhau: "media.videoId" "${m.videoId}" và "youtubeId" "${d.youtubeId}": chỉ giữ "media": { "videoId" }`, where);
      if (m.path || tts) E('nguồn "youtube" không dùng tệp hay giọng máy: bỏ "media.path", "media.tts", chỉ giữ "media": { "videoId" } (video phát bằng trình phát YouTube nhúng)', where);
    } else if (d.source === 'tts' && !tts) E('nguồn "tts" cần "media": { "tts": true } (giọng máy đọc từng câu)', where);
    else if (d.source === 'tai-lieu' && !m.path) {
      E('nguồn "tai-lieu" cần "media": { "path": "tai-lieu/<session-id>/….mp3" } (tệp nghe hoặc video của lớp); không có tệp thì dùng { "tts": true } với "source": "tts"', where);
    }
    if (d.youtubeId && d.source !== 'youtube') W('có "youtubeId" nhưng "source" không phải "youtube": bỏ "youtubeId" hoặc sửa "source"', where);
    if (m.videoId && d.source !== 'youtube') W('có "media.videoId" nhưng "source" không phải "youtube": bỏ "videoId" hoặc sửa "source": "youtube"', where);
    if (m.path) {
      const bad = localFileProblem(m.path, DICTATION_MEDIA_EXT, 'tai-lieu/<session-id>/hoi-thoai-1.mp3');
      if (bad) E(`media.path: ${bad}`, where);
      else if (placeholder(m.path)) W(`media.path: ${placeholder(m.path)}`, where);
    }
    // Có tệp hoặc video thì mỗi câu cần mốc; giọng máy đọc thì không cần
    const timed = !!m.path || d.source === 'youtube';
    const segs = arr(d.segments);
    let prev = null;
    segs.forEach((s, k) => {
      const sw = `${where}/segments/${k}`;
      const hasStart = s.start !== undefined, hasEnd = s.end !== undefined;
      if (hasStart !== hasEnd) E('cần cả "start" và "end" (giây)', sw);
      else if (!hasStart) { if (timed) E('cần "start" và "end" (giây trong tệp nghe hoặc video)', sw); }
      else {
        if (!(s.start < s.end)) E(`"start" (${s.start}) phải nhỏ hơn "end" (${s.end})`, sw);
        if (prev && s.start < prev.start) E(`câu không theo thứ tự thời gian: bắt đầu ở ${secText(s.start)} s, trước câu trên (${secText(prev.start)} s)`, sw);
        else if (prev && prev.end - s.start > DICTATION_LIMITS.overlap + 1e-6) {
          E(`chồng lấn câu trên ${secText(prev.end - s.start)} s (tối đa ${secText(DICTATION_LIMITS.overlap)} s): sửa mốc theo tệp nghe`, sw);
        }
        if (s.end - s.start > DICTATION_LIMITS.seconds) W(`câu dài ${secText(s.end - s.start)} s (hơn ${DICTATION_LIMITS.seconds} s): nên tách thành câu ngắn để chép`, sw);
        prev = s;
      }
      const n = String(s.text).trim().split(/\s+/).filter(Boolean).length;
      if (n > DICTATION_LIMITS.words) W(`câu có ${n} từ (hơn ${DICTATION_LIMITS.words}): nên tách thành câu ngắn để chép`, sw);
    });
    const out = arr(d.focus).filter((f) => f >= segs.length);
    if (out.length) W(`"focus" có chỉ số ngoài bài (${out.join(', ')}): chỉ số tính từ 0, bài có ${segs.length} câu (0–${segs.length - 1})`, where);
  });
}

/** Part ('1'…'7') của câu theo trường "part", không có thì theo phạm vi bài một Part; không biết thì ''. */
const examPartOf = (q, x) => (q.part != null ? String(q.part) : /^[1-7]$/.test(String(x.scope)) ? String(x.scope) : '');
/** Đoạn băng hướng dẫn của Part (quy ước của phòng thi, js/domain/exam.js): directions-1…directions-4, huong-dan-p2… */
export const DIRECTIONS_ID = /^(?:directions|huong-dan)-?p?([1-4])$/;

/**
 * exam.listening.tapes (băng theo Part, đã đúng schema): mỗi Part tối đa một băng, tệp có thật, mốc tăng dần trong từng băng,
 * câu của mốc phải thuộc đúng Part của băng; lưu ý khi băng thiếu mốc, thiếu băng cho Part có câu, hay băng của Part không có câu.
 */
function checkTapes(x, tapes, ew, E, W, placeholder) {
  const qs = arr(x.questions);
  const byNo = new Map(qs.filter((q) => q.no != null).map((q) => [q.no, q]));
  const seenPart = new Set();
  let withCues = 0;
  tapes.forEach((t, ti) => {
    const tw = `${ew}/listening/tapes/${ti}`;
    if (seenPart.has(t.part)) E(`Part ${t.part} có hai băng: mỗi Part 1–4 tối đa một băng`, tw);
    seenPart.add(t.part);
    const bad = localFileProblem(t.audio, AUDIO_EXT, `tai-lieu/<session-id>/part${t.part}.mp3`);
    if (bad) E(`audio: ${bad}`, tw);
    else if (placeholder(t.audio)) W(`audio: ${placeholder(t.audio)}`, tw);
    if (!qs.some((q) => examPartOf(q, x) === t.part)) W(`băng Part ${t.part} nhưng đề không có câu Part ${t.part} trong "questions": băng này sẽ không được phát`, tw);
    const cues = arr(t.cues);
    if (cues.length) withCues += 1;
    if (t.cuesSource && !cues.length) W('"cuesSource" ghi mà băng không có "cues": bỏ "cuesSource" hoặc chạy lại node tools/content.mjs mock cues', tw);
    const seen = new Set();
    let prev = null;
    cues.forEach((c, k) => {
      const cw = `${tw}/cues/${k}`;
      if (prev != null && !(c.start > prev)) E(`mốc phải tăng dần: câu ${c.no} bắt đầu ở ${secText(c.start)} s, không sau mốc trên (${secText(prev)} s)`, cw);
      prev = c.start;
      if (seen.has(c.no)) E(`câu ${c.no} có hai mốc`, cw);
      seen.add(c.no);
      const q = byNo.get(c.no);
      if (!q) E(`câu ${c.no} không có trong "questions" (so theo "no")`, cw);
      else if (examPartOf(q, x) && examPartOf(q, x) !== t.part) E(`câu ${c.no} thuộc Part ${examPartOf(q, x)}, không phải Part ${t.part} của băng này`, cw);
    });
  });
  if (withCues && withCues < tapes.length) {
    W('một số băng có "cues", một số không: câu chỉ tự hiện theo băng ở các băng có "cues"; ở băng còn lại người học tự bấm Next', `${ew}/listening/tapes`);
  }
  const missing = ['1', '2', '3', '4'].filter((p) => !seenPart.has(p) && qs.some((q) => examPartOf(q, x) === p));
  if (missing.length) W(`đề có câu Part ${missing.join(', ')} nhưng "tapes" chưa có băng cho Part đó: phần nghe sẽ hết trước khi tới các câu này`, `${ew}/listening/tapes`);
}

/** exercises[].exam (đã đúng schema): tệp nghe (một băng liền hoặc băng theo Part), đề in, mốc câu; đề thiếu nhiều đáp án. */
function checkExam(x, where, E, W, placeholder) {
  const ex = x.exam, ew = `${where}/exam`;
  const qs = arr(x.questions);
  const L = ex.listening;
  if (L) {
    if (L.audio && L.tapes) E('chọn một: "audio" (một tệp nghe liền mạch) hoặc "tapes" (băng theo Part), không cả hai', `${ew}/listening`);
    else if (!L.audio && !L.tapes) E('cần "audio" (một tệp nghe liền mạch) hoặc "tapes" (băng theo Part: [{ "part": "1", "audio": "tai-lieu/<session-id>/part1.mp3" }, …])', `${ew}/listening`);
    if (L.tapes) checkTapes(x, L.tapes, ew, E, W, placeholder);
    if (L.tapes && arr(L.cues).length) E('"cues" nằm ngoài "tapes": mỗi băng có "cues" riêng (tapes[i].cues); "cues" chung chỉ dùng với một tệp "audio"', `${ew}/listening`);
    if (L.tapes && L.cuesSource) W('"cuesSource" nằm ngoài "tapes": mỗi băng có "cuesSource" riêng (tapes[i].cuesSource)', `${ew}/listening`);
    if (L.audio && L.cuesSource && !arr(L.cues).length) W('"cuesSource" ghi mà không có "cues": bỏ "cuesSource" hoặc chạy lại node tools/content.mjs mock cues', `${ew}/listening`);
  }
  if (L && L.audio) {
    const bad = localFileProblem(L.audio, AUDIO_EXT, 'tai-lieu/<session-id>/listening.mp3');
    if (bad) E(`listening.audio: ${bad}`, ew);
    else if (placeholder(L.audio)) W(`listening.audio: ${placeholder(L.audio)}`, ew);
    const nos = new Set(qs.map((q) => q.no).filter((n) => n != null));
    const seen = new Set();
    let prev = null;
    arr(L.cues).forEach((c, k) => {
      const cw = `${ew}/listening/cues/${k}`;
      if (prev != null && !(c.start > prev)) E(`mốc phải tăng dần: câu ${c.no} bắt đầu ở ${secText(c.start)} s, không sau mốc trên (${secText(prev)} s)`, cw);
      prev = c.start;
      if (seen.has(c.no)) E(`câu ${c.no} có hai mốc`, cw);
      seen.add(c.no);
      if (!nos.has(c.no)) E(`câu ${c.no} không có trong "questions" (so theo "no")`, cw);
    });
  }
  if (ex.paper) {
    const bad = localFileProblem(ex.paper, PAPER_EXT, 'tai-lieu/<session-id>/de-thi.pdf');
    if (bad) E(`paper: ${bad}`, ew);
    else if (placeholder(ex.paper)) W(`paper: ${placeholder(ex.paper)}`, ew);
  }
  const missing = qs.filter((q) => q.answer == null).length;
  if (qs.length && missing / qs.length > 0.1) {
    W(`đề thi thử còn ${missing}/${qs.length} câu chưa có đáp án (hơn 10%): điền khoá bằng lệnh answers trước khi người học thi`, ew);
  }
}

/**
 * Kiểm tra schema + các quy tắc ngữ nghĩa. Trả về entries đã điền errors/warnings.
 * root: gốc dự án để tìm tệp của vocab.audio, vocab.image (test dùng dự án tạm).
 */
export function check(entries, { root = ROOT } = {}) {
  const schema = readJSON(PATHS.schema);
  const allWords = new Map();
  const dates = new Map();

  // Cùng thứ tự với compile() và đồng bộ (theo "date", rồi tên thư mục): từ trùng được giữ ở buổi đầu tiên
  const order = [...entries].sort((a, b) => String((a.json && a.json.date) || '').localeCompare(String((b.json && b.json.date) || '')) || a.id.localeCompare(b.id));
  for (const e of order) {
    const file = rel(path.join(e.dir, 'session.json'));
    const E = (msg, where = '') => e.errors.push({ file, msg: where ? `${where}: ${msg}` : msg });
    const W = (msg, where = '') => e.warnings.push({ file, msg: where ? `${where}: ${msg}` : msg });

    const idm = e.id.match(ID_RE);
    if (!idm) E(`tên thư mục "${e.id}" phải dạng YYYY-MM-DD-slug (chữ thường, số, gạch nối)`);
    if (!e.json) continue;
    const j = e.json;

    const schemaErrors = validate(schema, j);
    for (const x of schemaErrors) E(x.msg, x.path);
    if (schemaErrors.length) continue; // các quy tắc dưới đây cần đúng kiểu dữ liệu
    if (j.date && !realDate(j.date)) E(`ngày "${j.date}" không tồn tại`);
    // Sửa ngày: chỉ sửa "date". Tên thư mục là khoá đồng bộ nên giữ nguyên
    if (idm && j.date && idm[1] !== j.date) W(`"date" (${j.date}) khác tiền tố thư mục (${idm[1]}); ứng dụng dùng "date". Giữ nguyên tên thư mục vì đó là khoá đồng bộ`);
    if (j.date) {
      if (dates.has(j.date)) W(`có hơn một buổi cùng ngày ${j.date} (${dates.get(j.date)}) — ứng dụng vẫn hỗ trợ, hãy chắc đây là chủ ý`);
      dates.set(j.date, e.id);
    }
    if (!e.lesson && !(j.resources || []).length && !(j.exercises || []).length && !(j.vocab || []).length && !(j.dictations || []).length) {
      W('buổi học chưa có nội dung: lesson.md trống, chưa có tài liệu, từ vựng hay bài tập');
    }
    // Cờ của bước đối chiếu: chỗ người học chưa duyệt
    const flags = arr(j.flags);
    if (flags.length) {
      const list = flags.slice(0, 3).map((f) => `${f.where}: ${f.why.length > 60 ? `${f.why.slice(0, 59)}…` : f.why}`).join('; ');
      W(`còn ${flags.length} cờ chưa xử lý ("flags": ${list}${flags.length > 3 ? '; …' : ''}): duyệt cùng người học, sửa rồi xoá cờ`);
    }
    // Mẫu bài học 7 phần: ba mục viết trong lesson.md (các phần khác nằm trong vocab, exercises và ứng dụng)
    if (j.mau === 7) {
      const miss = missingMauHeadings(e.lesson);
      if (miss.length) {
        e.warnings.push({ file: rel(path.join(e.dir, 'lesson.md')), msg: `mẫu 7 phần ("mau": 7): lesson.md thiếu mục ${miss.map((h) => `"## ${h}"`).join(', ')}` });
      }
    }
    // Chữ phải là NFC (tìm kiếm và công cụ sửa tệp so từng byte); ký tự điều khiển là dấu hiệu sai bảng mã
    const notNfc = [], marked = [];
    const places = (list) => `${list.slice(0, 3).join(', ')}${list.length > 3 ? ` và ${list.length - 3} chỗ khác` : ''}`;
    walkStrings(j, '', (s, where) => {
      if (BAD_CHARS.test(s)) E('có ký tự điều khiển hoặc "\uFFFD" (tệp nguồn sai bảng mã): chép lại đoạn chữ này', where);
      if (s !== s.normalize('NFC') && !/\/(url|audio|image|paper|path|\$schema)(\/(us|uk|au|ca))?$/.test(where)) notNfc.push(where); // đường dẫn phải khớp tên tệp trên đĩa
      if (hasDocxMark(s) && !/^\/vocab\/\d+\/word$/.test(where)) marked.push(where); // word: wordProblem đã báo
    });
    if (notNfc.length) W(`chữ tiếng Việt ở dạng tổ hợp (NFD), không phải NFC, tại ${places(notNfc)}: viết lại bằng chữ dựng sẵn (NFC)`);
    if (e.lesson !== e.lesson.normalize('NFC')) {
      e.warnings.push({ file: rel(path.join(e.dir, 'lesson.md')), msg: 'có chữ tiếng Việt dạng tổ hợp (NFD), không phải NFC: viết lại bằng chữ dựng sẵn (NFC)' });
    }
    // Dấu chữ màu, chữ ẩn của lệnh read ({màu đỏ: B}) chép nguyên vào nội dung: ứng dụng hiện ra thành chữ, và có thể lộ đáp án
    const MARK_FIX = 'bỏ dấu, giữ chữ bên trong (chữ màu chỉ là đáp án khi tài liệu đánh dấu rõ và nhất quán; đáp án đi vào bằng lệnh answers)';
    if (marked.length) W(`còn dấu {màu …: …} hoặc {ẩn: …} của lệnh read tại ${places(marked)}: ${MARK_FIX}`);
    if (hasDocxMark(e.lesson)) e.warnings.push({ file: rel(path.join(e.dir, 'lesson.md')), msg: `còn dấu {màu …: …} hoặc {ẩn: …} của lệnh read: ${MARK_FIX}` });
    // Tệp giữ chỗ của bài mẫu (âm thanh im lặng) không dùng cho buổi thật
    const inExamples = isInside(realPath(e.dir), realPath(PATHS.examples));
    const placeholder = (p) => !inExamples && /^content\/examples\//.test(String(p).replace(/\\/g, '/'))
      ? `"${p}" là tệp giữ chỗ của bài mẫu (âm thanh im lặng, ảnh mẫu); chép tệp thật bằng attach` : '';

    (j.resources || []).forEach((r, i) => {
      const bad = pathProblem(r.url);
      if (bad) E(bad, `/resources/${i}`);
      if (placeholder(r.url)) W(placeholder(r.url), `/resources/${i}`);
    });
    const media = (obj, where) => {
      for (const k of ['audio', 'image']) {
        if (!obj[k]) continue;
        const bad = pathProblem(obj[k]);
        if (bad) E(`${k}: ${bad}`, where);
        const warn = mediaWarning(k, obj[k]) || placeholder(obj[k]);
        if (warn) W(`${k}: ${warn}`, where);
      }
    };

    const seenWords = new Set();
    const filled = filledBlanks(j);
    (j.vocab || []).forEach((v, i) => {
      const k = fold(v.word);
      if (seenWords.has(k)) E(`từ "${v.word}" bị lặp trong buổi`, `/vocab/${i}`);
      seenWords.add(k);
      if (allWords.has(k) && allWords.get(k) !== e.id) W(`từ "${v.word}" đã có ở buổi ${allWords.get(k)} — ứng dụng sẽ bỏ qua bản trùng`, `/vocab/${i}`);
      else allWords.set(k, e.id);
      const wp = wordProblem(v.word);
      if (wp) W(`từ "${v.word}" ${wp}: sửa "word" trước khi người học ôn (word là khoá đồng bộ)`, `/vocab/${i}`);
      // Câu ví dụ nên chứa từ (chấp nhận biến thể: so khớp 4 ký tự đầu của bất kỳ từ ≥ 3 ký tự trong cụm)
      const stems = wordStems(v.word);
      if (v.example && stems.length && !stems.some((st) => fold(v.example).includes(st))) {
        W(`câu ví dụ không chứa từ "${v.word}"`, `/vocab/${i}`);
      }
      // Câu ví dụ là câu của đề đã điền sẵn một lựa chọn: thẻ từ hiện (tab Từ vựng, ôn thẻ) trước khi người học làm bài,
      // nên lộ đáp án (kể cả khi đã có khoá), hoặc dạy câu sai
      if (v.example) {
        const ex = normWords(v.example);
        const has = (o) => ` ${ex} `.includes(` ${o} `);
        const hit = filled.find((f) => has(f.o) && (ex.includes(f.c) || (ex.split(' ').length >= 4 && f.c.includes(ex)) || f.windows.some(has)));
        if (hit) {
          W(`câu ví dụ của "${v.word}" lấy từ câu ${hit.no} của bài tập, đã điền một lựa chọn vào chỗ trống: thẻ từ hiện trước khi người học làm bài nên lộ đáp án. `
            + 'Dùng câu khác của tài liệu (không phải câu của bài tập) hoặc bỏ "example"; người học đã làm bài này rồi thì giữ được, nêu lý do trong báo cáo', `/vocab/${i}`);
        }
      }
      checkVocabV2(v, `/vocab/${i}`, root, E, W);
    });
    const allQs = (j.exercises || []).flatMap((x) => x.questions || []);
    if (j.source && allQs.length && allQs.every((q) => q.answer != null) && /chua\s*(kem|co)\s*dap\s*an/.test(fold(j.source))) {
      W('"source" còn ghi chưa kèm đáp án nhưng mọi câu đã có đáp án: sửa "source" (vd. thêm "đáp án: cô gửi 02/10")');
    }

    const exIds = new Set();
    (j.exercises || []).forEach((x, i) => {
      const where = `/exercises/${i}`;
      if (exIds.has(x.id)) E(`id bài tập "${x.id}" bị lặp`, where);
      exIds.add(x.id);
      if (x.dueDate && !realDate(x.dueDate)) E(`hạn nộp "${x.dueDate}" không tồn tại`, where);
      if (x.dueDate && j.date && x.dueDate < j.date) {
        W(`hạn nộp ${x.dueDate} trước ngày học ${j.date}: nếu vừa sửa ngày buổi học, hỏi người học hạn nộp mới (không tự dời)`, where);
      }
      const passages = new Set((x.passages || []).map((p) => p.id));
      // Đoạn nghe Part 3–4: "text" hiện trước khi trả lời, nên lời thoại trong đó làm lộ đáp án
      const heardParts = (pid) => (x.questions || []).filter((q) => q.passage === pid).map((q) => String(q.part || x.scope));
      (x.passages || []).forEach((p, pi) => {
        media(p, `${where}/passages/${pi}`);
        // Đoạn hướng dẫn của Part (directions-N): không có câu nào trỏ tới là bình thường, nhưng phải có audio mới phát được
        if (DIRECTIONS_ID.test(p.id) && !p.audio) W('đoạn hướng dẫn (directions-N, huong-dan-N) không có "audio": phòng thi bỏ qua đoạn này; thêm "audio" hoặc đổi id', `${where}/passages/${pi}`);
        const listening = /^[34L]$/.test(String(x.scope)) || heardParts(p.id).some((pt) => pt === '3' || pt === '4');
        if (p.audio && String(p.text || '').trim() && listening) {
          W('đoạn nghe (Part 3–4) có cả "audio" và "text": "text" hiện trước khi trả lời; bỏ "text", đặt lời thoại vào "transcript" của từng câu', `${where}/passages/${pi}`);
        }
      });
      const qIds = new Set();
      const qs = x.questions || [];
      // Bài luyện thêm do trợ lý soạn: đáp án là của trợ lý, luôn có lời giải
      const byTroLy = x.origin === 'tro-ly';
      // Đề thi thử có đề in ("exam.paper"): chữ của câu nằm trên giấy, câu chỉ cần số câu, Part, số lựa chọn và đáp án
      const paper = !!(x.exam && x.exam.paper);
      // Đề thi thử không có đề in mà mọi câu đều trống (chỉ số câu, Part, số lựa chọn, đáp án): đề nằm trong sách của người học
      // (màn thi vẫn là phiếu trả lời). Câu Part 1–2 trống cũng hợp lệ khi đề có băng nghe riêng (exam.listening): chữ chỉ có trong băng.
      const bareQ = (q) => !q.prompt && !q.audio && !q.image && !q.passage;
      const bookMode = !!x.exam && qs.length > 0 && qs.every((q) => bareQ(q) && !Array.isArray(q.options));
      if (!qs.length && !x.total) W('bài không có questions và không có total — ứng dụng không biết số câu', where);
      if (qs.length && x.total && x.total !== qs.length) W(`total (${x.total}) khác số câu hỏi (${qs.length}); ứng dụng dùng số câu hỏi`, where);
      qs.forEach((q, qi) => {
        const qw = `${where}/questions/${qi}`;
        if (qIds.has(q.id)) E(`id câu hỏi "${q.id}" bị lặp`, qw);
        qIds.add(q.id);
        const n = (q.options && q.options.length) || q.choices || 4;
        // Câu phiếu trả lời: không có chữ đề, không có chữ lựa chọn
        const sheet = (paper || bookMode) && !q.prompt && !Array.isArray(q.options);
        const spokenBare = bareQ(q) && !!(x.exam && x.exam.listening) && ['1', '2'].includes(examPartOf(q, x));
        if (bareQ(q) && !paper && !bookMode && !spokenBare) E('câu hỏi cần ít nhất một trong: prompt, audio, image, passage', qw);
        if (!q.options && !q.choices) {
          E(paper || bookMode ? 'cần "choices" (số lựa chọn trên phiếu trả lời: 4, Part 2 là 3) hoặc "options" (câu có chữ)'
            : 'cần "options" (câu có chữ) hoặc "choices" (Part 1–2 chỉ nghe)', qw);
        }
        if (q.answer && LETTERS.indexOf(q.answer) >= n) E(`đáp án "${q.answer}" vượt quá ${n} lựa chọn`, qw);
        if (q.answer === undefined) W('chưa có "answer" — dùng null nếu tài liệu không có đáp án', qw);
        // Chỉ có tiền tố trợ lý (do `answers --source tro-ly` ghi sẵn) mà chưa có lời giải thì vẫn là thiếu explain
        const troLyExplain = String(q.explain || '').startsWith(TRO_LY_MARK);
        const explainBody = troLyExplain ? String(q.explain).slice(TRO_LY_MARK.length).replace(/^[^)]*\)/, '').trim() : q.explain;
        if (q.answer && !explainBody) {
          if (byTroLy) E('bài do trợ lý soạn ("origin": "tro-ly"): câu có đáp án phải có "explain" (lời giải sau tiền tố trợ lý)', qw);
          // Phiếu trả lời chỉ có khoá (đề nằm trên giấy): không nhắc viết lời giải cho từng câu
          else if (!sheet) W('có đáp án nhưng chưa có "explain" — giải thích giúp người học hiểu vì sao', qw);
        }
        if (byTroLy && q.answer != null && q.answerSource !== 'tro-ly') {
          E(`bài do trợ lý soạn ("origin": "tro-ly"): "answerSource" phải là "tro-ly" (không bao giờ "tai-lieu"), nhận ${JSON.stringify(q.answerSource ?? null)}; điền bằng lệnh answers với --source tro-ly`, qw);
        }
        if (byTroLy && q.answer === null) W('bài do trợ lý soạn ("origin": "tro-ly") mà câu chưa có đáp án: trợ lý giải rồi chạy lệnh answers với --source tro-ly', qw);
        // Đáp án do trợ lý giải phải được đánh dấu cho người học thấy
        if (q.answerSource === 'tro-ly' && !troLyExplain) E(`answerSource "tro-ly" cần "explain" mở đầu bằng "${TRO_LY_PREFIX}"`, qw);
        if (troLyExplain && q.answerSource !== 'tro-ly') W('explain ghi "Đáp án do trợ lý đề xuất" nhưng thiếu "answerSource": "tro-ly"', qw);
        if (q.answerSource && q.answer == null) W('có "answerSource" nhưng "answer" trống; bỏ "answerSource" hoặc điền đáp án', qw);
        // Ứng dụng ẩn explain của câu chưa có đáp án, nhưng lời giải viết cho câu null là một đáp án chưa ai kiểm:
        // nó hiện ra ngay khi câu được điền đáp án (có thể là chữ khác), và có thể giấu khoá trong đó
        else if (q.answer == null && String(q.explain || '').trim()) {
          W('có "explain" nhưng "answer" trống: chạy lệnh answers để điền đáp án của tài liệu, hoặc xoá explain nếu chưa có đáp án', qw);
        }
        if (q.passage && !passages.has(q.passage)) E(`passage "${q.passage}" không tồn tại trong bài`, qw);
        const part = String(q.part || x.scope);
        if (part === '2' && n !== 3) W('Part 2 thường có 3 lựa chọn (A–C)', qw);
        if ((part === '1' || part === '2') && Array.isArray(q.options) && q.options.length) {
          W('Part 1–2 chỉ nghe: bỏ "options" (chữ hiện ra trước khi nghe), dùng "choices" và đặt lời đọc (A)–(D) vào "transcript"', qw);
        }
        media(q, qw);
      });
      if (x.exam) checkExam(x, where, E, W, placeholder);
    });
    checkDictations(j, E, W, placeholder);
  }
  return entries;
}

// ---------- Bài mẫu gần nhất (gợi ý khi có lỗi) ----------
const arr = (v) => (Array.isArray(v) ? v : []);

/** Các Part (1–7) mà một session.json đụng tới: parts, scope của bài, part của câu. */
export function partsOf(j) {
  const out = new Set();
  if (!j || typeof j !== 'object') return out;
  for (const p of arr(j.parts)) if (Number.isInteger(p)) out.add(p);
  for (const x of arr(j.exercises)) {
    if (!x || typeof x !== 'object') continue;
    const sc = String(x.scope || '');
    if (/^[1-7]$/.test(sc)) out.add(Number(sc));
    if (sc === 'L') [1, 2, 3, 4].forEach((p) => out.add(p));
    if (sc === 'R') [5, 6, 7].forEach((p) => out.add(p));
    for (const q of arr(x.questions)) if (q && /^[1-7]$/.test(String(q.part || ''))) out.add(Number(q.part));
  }
  return out;
}

/** Dạng đặc biệt của một session.json: đề thi thử trên máy (exercises[].exam), bài chép chính tả (dictations). */
function formsOf(j) {
  const o = j && typeof j === 'object' ? j : {};
  return { exam: arr(o.exercises).some((x) => x && x.exam), dictation: arr(o.dictations).length > 0 };
}

/** Thư mục mẫu trong content/examples/ giống nhất với các buổi đang có lỗi. */
export function closestExamples(entries) {
  const bad = entries.filter((e) => e.errors.length);
  if (!bad.length) return [];
  const examples = loadAll(PATHS.examples).filter((e) => e.json).map((e) => ({ id: e.id, parts: partsOf(e.json), forms: formsOf(e.json) }));
  const out = new Set();
  for (const e of bad) {
    const ps = partsOf(e.json);
    const f = formsOf(e.json);
    let best = null, score = 0;
    for (const x of examples) {
      // Mẫu đề thi thử, mẫu chép chính tả chỉ gợi ý cho buổi cùng dạng (mẫu đề thi thử có đủ 7 Part)
      if ((x.forms.exam && !f.exam) || (x.forms.dictation && !f.dictation)) continue;
      const s = [...ps].filter((p) => x.parts.has(p)).length + (f.exam && x.forms.exam ? 10 : 0) + (f.dictation && x.forms.dictation ? 10 : 0);
      if (s > score) { best = x; score = s; }
    }
    out.add(best ? `content/examples/${best.id}/session.json` : 'content/examples/');
  }
  return [...out];
}

// ---------- Đáp án ----------
// Cặp "số câu + chữ cái". Sau chữ cái không được là chữ khác (kể cả chữ có dấu: "2 cách", "3 bẫy", "9 (bài")
// hay ".chữ" ("10 a.m."). Chữ cái viết thường theo sau là một từ viết thường ("107. a few") là câu tiếng Anh:
// parseAnswerKey bỏ qua. Chữ HOA kèm lời giải thích ("101. B vì …", "1. C là đáp án") vẫn là khoá.
const KEY_PAIR = /(?<!\d)\(?(\d{1,3})\)?\s*[.:)\]=/|–—-]?\s*\(?([A-Za-z])\)?(?![\p{L}\p{M}]|\.\p{L})/gu;
// Số đứng sau các chữ này là số Part/buổi/trang, không phải số câu ("Part 5 B", "buổi 9 (B)")
const KEY_NOT_QUESTION = /(?:part|buoi|trang|page|test|unit|lesson)\s*[:.#-]?\s*\(?$/;
// Chữ được phép đứng cạnh khoá mà không cần nhắc đối chiếu ("Câu 5: C", "Đáp án: 1A 2B")
const KEY_WORDS = new Set(['cau', 'question', 'questions', 'q', 'dap', 'an', 'answer', 'answers', 'key', 'keys', 'so', 'stt']);

/**
 * Đọc khoá đáp án: "101 A", "101-A", "101. A", "131: B", "(101) (A)", "1B 2C 3D", "Câu 5: c",
 * và khoảng "101-105: A B C D A" / "1-5: ABCDA" / "101-105 B C D A C". Nhiều cặp trên một dòng được.
 * Dòng có ghi chú ngoài khoá ("3. C (có 2 cách hiểu)", "101. B vì sau giới từ cần danh từ") vẫn đọc được,
 * kèm lưu ý để đối chiếu với khoá gốc. Dấu chữ màu, chữ ẩn của lệnh read ("101. {màu đỏ: B}") được bỏ trước.
 */
export function parseAnswerKey(text) {
  const keys = [], errors = [], warnings = [];
  String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, li) => {
    // Bỏ dấu chữ màu, chữ ẩn và định dạng Markdown/HTML (kết quả của lệnh read: "101. {màu đỏ: B}", "101. <u>**A**</u>")
    const line = stripDocxMarks(raw.normalize('NFC')).replace(/<\/?[a-z]+\s*\/?>|\*\*|==|[*`~]/gi, '').trim();
    if (!line || line.startsWith('#')) return;
    const n = li + 1;
    const shownLine = line.length > 70 ? `${line.slice(0, 69)}…` : line;
    // Khoảng câu: "101-105: ABCDA", "101-105 = B C D A C", "Câu 1-5 BCDAC" (dấu sau khoảng có thể bỏ)
    const range = line.match(/^(?:c[aâ]u\s*)?(\d{1,3})\s*[-–—]\s*(\d{1,3})(\s*[:.)=]\s*|\s+)(.*)$/i);
    if (range) {
      const a = Number(range[1]), b = Number(range[2]);
      const rest = range[4];
      const onlyLetters = /^[\sA-Da-d,;.|/-]*$/.test(rest);
      // Không có dấu ":" và phần sau không chỉ là chữ cái ("131-134 refer to the following article"): không phải khoá
      if (!range[3].trim() && !onlyLetters) { warnings.push(`dòng ${n}: bỏ qua "${shownLine}" (có khoảng câu nhưng không phải dãy chữ A–D)`); return; }
      const letters = rest.match(/[A-Da-d]/g) || [];
      if (b > a && onlyLetters && letters.length === b - a + 1) {
        letters.forEach((L, k) => keys.push({ no: a + k, letter: L.toUpperCase(), line: n }));
      } else {
        errors.push(`dòng ${n} "${line}": khoảng câu ${a}–${b} cần đúng ${b - a + 1} chữ cái A–D, đọc được ${letters.length}`);
      }
      return;
    }
    const pairs = [];
    let rest = line, m, told = false;
    KEY_PAIR.lastIndex = 0;
    while ((m = KEY_PAIR.exec(line))) {
      if (KEY_NOT_QUESTION.test(fold(line.slice(0, m.index)))) continue;
      // "107. a few", "5 a day": chữ thường rồi một từ viết thường là câu tiếng Anh, không phải khoá
      if (/[a-z]/.test(m[2]) && /^\s+\p{Ll}{2,}/u.test(line.slice(KEY_PAIR.lastIndex))) continue;
      rest = rest.replace(m[0], ' ');
      if (/[A-Da-d]/.test(m[2])) pairs.push({ no: Number(m[1]), letter: m[2].toUpperCase(), line: n });
      else if (/[E-Z]/.test(m[2])) { told = true; warnings.push(`dòng ${n}: bỏ qua "${m[0].trim()}" (đáp án chỉ là A–D)`); }
    }
    // Còn lựa chọn "(B)" không đi kèm số câu: dòng đề "101. (A) arrive (B) arrival", không phải khoá
    if (pairs.length && /\([A-Da-d]\)/.test(rest)) {
      warnings.push(`dòng ${n}: bỏ qua "${shownLine}" (giống câu hỏi có lựa chọn (A) (B)…, không phải khoá)`);
      return;
    }
    keys.push(...pairs);
    const words = fold(rest).match(/\p{L}{2,}/gu) || [];
    if (pairs.length && words.some((w) => !KEY_WORDS.has(w))) {
      warnings.push(`dòng ${n} có chữ ngoài khoá ("${shownLine}"); đã đọc: ${pairs.map((p) => `${p.no}${p.letter}`).join(' ')}. Đối chiếu với khoá gốc`);
    } else if (!pairs.length && !told && /^(?:c[aâ]u\s*)?\(?\d{1,3}\b/i.test(line)) {
      warnings.push(`dòng ${n}: không đọc được đáp án từ "${shownLine}"`);
    }
  });
  return { keys, errors, warnings };
}

const qLabel = (q, i) => String(q.no ?? q.id ?? i + 1);

/** Câu hỏi mới với answer/answerSource/explain, giữ thứ tự các khoá (answerSource ngay sau answer). */
function withAnswer(q, letter, source, explain) {
  const out = {};
  let placed = false;
  const place = () => {
    out.answer = letter;
    out.answerSource = source;
    if (explain !== undefined && !('explain' in q)) out.explain = explain;
    placed = true;
  };
  for (const [k, v] of Object.entries(q)) {
    if (k === 'answerSource') continue;
    if (k === 'answer') { place(); continue; }
    if (k === 'explain') { if (explain !== undefined) out.explain = explain; continue; }
    out[k] = v;
    if (!placed && !('answer' in q) && (k === 'options' || k === 'choices')) place();
  }
  if (!placed) place();
  return out;
}

/**
 * Điền khoá đáp án vào một bài tập (không sửa đầu vào). Ánh xạ theo "no" của câu. Không số nào khớp "no":
 * theo thứ tự (1 = câu đầu tiên) khi bài không ghi "no", khi khoá phủ đúng 1…N (N = số câu), hoặc khi có
 * byPosition; ngược lại là lỗi (khoá 1–4 cho bài 101–108 thường là khoá của bài khác). Có lỗi thì không đổi gì.
 * source "tro-ly" chỉ điền câu chưa có đáp án (hoặc đáp án cũ cũng của trợ lý): kept = câu được giữ nguyên.
 * Đổi một đáp án tài liệu/người học đã có sang chữ khác là ghi đè: không có overwrite thì không đổi gì
 * và conflicts liệt kê các câu đó ("103 B → C (tai-lieu)"; conflictDetails kèm chữ của lựa chọn, đề và dòng của khoá;
 * held là phần không xung đột bị giữ lại theo, vd. "136 A" cho câu đang null).
 * Đáp án trợ lý luôn được thay. Chữ cái đổi thì lời giải cũ (viết cho chữ cũ) bị xoá: explainRemoved.
 * Cùng chữ cái với đáp án tài liệu/người học đã có thì giữ nguyên câu, kể cả nguồn cũ.
 */
export function applyAnswers(ex, keys, { source = 'tai-lieu', overwrite = false, byPosition = false } = {}) {
  const res = {
    exercise: ex, mode: 'no', positionMap: [], errors: [], conflicts: [], conflictDetails: [], held: [], added: [], changed: [], same: [], kept: [],
    unmatched: [], missing: [], explainNeeded: [], explainRemoved: [], explainMissing: [],
  };
  const qs = arr(ex && ex.questions);
  if (!ANSWER_SOURCES.includes(source)) { res.errors.push(`--source phải là một trong: ${ANSWER_SOURCES.join(', ')}`); return res; }
  if (!qs.length) { res.errors.push('bài này không có "questions" (bài làm trên giấy), không có chỗ điền đáp án'); return res; }
  if (!keys.length) { res.errors.push('không đọc được cặp số câu + đáp án nào (vd. "101 A", "1B", "131: C")'); return res; }
  const nos = new Map();
  qs.forEach((q, i) => { if (Number.isInteger(q.no)) nos.set(q.no, i); });
  const span = (list) => `${Math.min(...list)}–${Math.max(...list)}`;
  const have = nos.size ? span([...nos.keys()]) : `1–${qs.length} (theo thứ tự)`;
  const inRange = keys.every((k) => k.no >= 1 && k.no <= qs.length);
  const covers = new Set(keys.map((k) => k.no)).size === qs.length; // khoá có đủ 1…N
  let target;
  if (!byPosition && keys.some((k) => nos.has(k.no))) target = (k) => (nos.has(k.no) ? nos.get(k.no) : -1);
  else if (inRange && (byPosition || !nos.size || covers)) { res.mode = 'position'; target = (k) => k.no - 1; }
  else if (inRange) {
    res.errors.push(`khoá có câu ${span(keys.map((k) => k.no))}, bài có câu ${have}; nếu khoá đánh số theo thứ tự câu trong bài (1 = câu đầu tiên) thì chạy lại với --by-position`);
    return res;
  } else {
    res.errors.push(`không số câu nào khớp: bài có câu ${have}, khoá có ${span(keys.map((k) => k.no))}`);
    return res;
  }
  if (res.mode === 'position' && nos.size) {
    res.positionMap = [...new Set(keys.map((k) => k.no))].sort((x, y) => x - y).map((n) => `${n}→${qLabel(qs[n - 1], n - 1)}`);
  }
  const optText = (q, L) => (Array.isArray(q.options) ? q.options[LETTERS.indexOf(L)] : undefined);
  const assigned = new Map();
  for (const k of keys) {
    const idx = target(k);
    if (idx < 0) { if (!res.unmatched.includes(k.no)) res.unmatched.push(k.no); continue; }
    const q = qs[idx];
    const prev = assigned.get(idx);
    if (prev && prev.letter !== k.letter) { res.errors.push(`câu ${qLabel(q, idx)}: hai đáp án khác nhau (${prev.letter} ở dòng ${prev.line}, ${k.letter} ở dòng ${k.line})`); continue; }
    const n = (Array.isArray(q.options) && q.options.length) || q.choices || 4;
    if (LETTERS.indexOf(k.letter) >= n) { res.errors.push(`câu ${qLabel(q, idx)}: đáp án "${k.letter}" vượt quá ${n} lựa chọn (${LETTERS.slice(0, n).join(', ')})`); continue; }
    // Đáp án trợ lý không bao giờ thay đáp án của tài liệu hay người học
    if (source === 'tro-ly' && q.answer != null && q.answerSource !== 'tro-ly') {
      if (!res.kept.includes(qLabel(q, idx))) res.kept.push(qLabel(q, idx));
      continue;
    }
    if (!overwrite && q.answer != null && q.answerSource !== 'tro-ly' && q.answer !== k.letter) {
      const src = q.answerSource || 'chưa ghi nguồn';
      const c = `${qLabel(q, idx)} ${q.answer} → ${k.letter} (${src})`;
      if (!res.conflicts.includes(c)) {
        res.conflicts.push(c);
        res.conflictDetails.push({ label: qLabel(q, idx), from: q.answer, to: k.letter, fromText: optText(q, q.answer), toText: optText(q, k.letter), prompt: q.prompt || '', source: src, line: k.line });
      }
    }
    assigned.set(idx, k);
  }
  if (!res.errors.length && res.conflicts.length) {
    // Xung đột chặn cả khoá: liệt kê phần không xung đột bị giữ lại, để chạy lại riêng phần đó (bỏ các dòng xung đột)
    const blocked = new Set(res.conflictDetails.map((d) => d.label));
    for (const [idx, k] of assigned) {
      const q = qs[idx], label = qLabel(q, idx);
      if (blocked.has(label)) continue;
      if (q.answer == null) res.held.push(`${label} ${k.letter}`);
      else if (q.answer !== k.letter) res.held.push(`${label} ${q.answer} → ${k.letter}`);
    }
  }
  if (res.errors.length || res.conflicts.length) return res;

  const bodyOf = (s) => String(s || '').replace(/^\(Đáp án do trợ lý đề xuất[^)]*\)\s*/, '').trim();
  const questions = qs.map((q, idx) => {
    const k = assigned.get(idx);
    if (!k) return q;
    const label = qLabel(q, idx);
    const old = q.answer ?? null;
    const letterChanged = old != null && old !== k.letter;
    let explain = q.explain;
    const troLyExplain = typeof explain === 'string' && explain.startsWith(TRO_LY_MARK);
    // Cùng chữ cái với đáp án tài liệu/người học đã có: giữ nguyên cả câu (nguồn cũ không bị đổi)
    if (source !== 'tro-ly' && old === k.letter && ['tai-lieu', 'nguoi-hoc'].includes(q.answerSource) && !troLyExplain) {
      res.same.push(label);
      return q;
    }
    if (source === 'tro-ly') {
      // Trợ lý đổi đáp án của chính mình: lời giải cũ viết cho chữ cũ, chỉ giữ tiền tố
      if (letterChanged) {
        if (bodyOf(explain)) res.explainRemoved.push(label);
        explain = TRO_LY_PREFIX.trim();
      } else if (!troLyExplain) explain = (TRO_LY_PREFIX + (explain || '')).trim();
      if (!bodyOf(explain) && !res.explainRemoved.includes(label)) res.explainNeeded.push(label);
    } else if (troLyExplain) {
      // Nay có đáp án từ tài liệu/người học: bỏ đánh dấu trợ lý; đáp án đổi thì lời giải cũ sai, xoá đi
      explain = old === k.letter ? bodyOf(explain) || undefined : undefined;
      if (explain === undefined) res.explainRemoved.push(label);
    } else if (letterChanged && explain != null && explain !== '') {
      // Ghi đè (--overwrite) đáp án tài liệu/người học: lời giải cũ giải thích chữ cũ, xoá để viết lại
      explain = undefined;
      res.explainRemoved.push(label);
    }
    if (source !== 'tro-ly' && !String(explain || '').trim() && !res.explainRemoved.includes(label) && old !== k.letter) res.explainMissing.push(label);
    if (old == null) res.added.push(`${label} ${k.letter}`);
    else if (letterChanged) res.changed.push(`${label} ${old} → ${k.letter}`);
    else res.same.push(label);
    return withAnswer(q, k.letter, source, explain);
  });
  res.exercise = { ...ex, questions };
  res.missing = questions.map((q, i) => (q.answer == null ? qLabel(q, i) : null)).filter(Boolean);
  return res;
}

// ---------- Lời giải (explain) theo số câu ----------
/** Phần lời giải thật của explain (bỏ tiền tố trợ lý nếu có). */
export const explainBody = (q) => {
  const t = String(q.explain || '');
  return (t.startsWith(TRO_LY_MARK) ? t.slice(TRO_LY_MARK.length).replace(/^[^)]*\)/, '') : t).trim();
};
export const EXPLAIN_MAX = 2000;

/**
 * Đọc tệp lời giải: mỗi câu mở bằng "101: …" (cũng "101. …", "Câu 101: …"); dòng tiếp theo không mở bằng số câu
 * thuộc câu đang đọc (lời giải nhiều dòng, Markdown). Dòng trống giữa hai câu bỏ qua. Trả { items: Map<no, text>, errors }.
 */
export function parseExplainText(text) {
  const items = new Map();
  const errors = [];
  let cur = null;
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  lines.forEach((line, i) => {
    const m = line.match(/^\s*(?:câu|cau|q)?\s*(\d{1,3})\s*[:.)]\s*(.*)$/i);
    if (m) {
      const no = Number(m[1]);
      if (items.has(no)) errors.push(`dòng ${i + 1}: câu ${no} có hai lời giải`);
      cur = no;
      items.set(no, m[2]);
    } else if (cur != null) items.set(cur, `${items.get(cur)}\n${line}`);
    else if (line.trim()) errors.push(`dòng ${i + 1}: chưa có số câu ("101: …") trước dòng này`);
  });
  for (const [no, t] of items) {
    const v = t.replace(/\n+$/, '').trim().normalize('NFC');
    if (!v) errors.push(`câu ${no}: lời giải trống`);
    else if (v.length > EXPLAIN_MAX) errors.push(`câu ${no}: lời giải dài ${v.length} ký tự (tối đa ${EXPLAIN_MAX})`);
    items.set(no, v);
  }
  return { items, errors };
}

/**
 * Điền explain cho các câu theo số câu. Không viết cho câu chưa có đáp án (lời giải của câu null là đáp án chưa ai kiểm);
 * câu đã có lời giải giữ nguyên trừ khi overwrite; đáp án trợ lý giữ tiền tố trợ lý trước lời giải.
 * Trả { exercise, added, replaced, kept, noAnswer, unmatched, missing } (missing: câu có đáp án còn thiếu lời giải).
 */
export function applyExplains(ex, items, { overwrite = false } = {}) {
  const res = { added: [], replaced: [], kept: [], noAnswer: [], unmatched: [], missing: [] };
  const byNo = new Map();
  (ex.questions || []).forEach((q, i) => { if (q && q.no != null) byNo.set(Number(q.no), i); });
  const questions = [...(ex.questions || [])];
  for (const [no, text] of items) {
    if (!byNo.has(no)) { res.unmatched.push(no); continue; }
    const i = byNo.get(no);
    const q = questions[i];
    if (q.answer == null) { res.noAnswer.push(no); continue; }
    const had = explainBody(q);
    if (had && !overwrite) { res.kept.push(no); continue; }
    const explain = q.answerSource === 'tro-ly' ? `${TRO_LY_PREFIX}${text}` : text;
    questions[i] = { ...q, explain };
    (had ? res.replaced : res.added).push(no);
  }
  res.exercise = { ...ex, questions };
  res.missing = questions.filter((q) => q && q.answer != null && !explainBody(q)).map((q) => q.no);
  return res;
}

/**
 * Danh sách việc (Markdown) cho người/AI viết lời giải: câu có đáp án mà chưa có explain, kèm Part, đề, lựa chọn,
 * đáp án, lời thoại (Part 1–4) và đoạn văn (Part 6–7, in một lần mỗi đoạn). parts: Set chuỗi Part cần lấy, rỗng = mọi Part.
 */
export function explainWorklist(ex, { parts = null, blocks = false } = {}) {
  const passages = new Map((ex.passages || []).map((p) => [p.id, p]));
  const shownPassage = new Set();
  const shownScript = new Map(); // lời thoại chung của một đoạn Part 3–4: in ở câu đầu, câu sau trỏ về
  const head = [`# Lời giải còn thiếu: ${ex.title || ex.id}`, ''];
  const list = []; // mỗi câu một khối { label, text }; đoạn văn đi cùng khối của câu đầu dùng nó
  for (const q of ex.questions || []) {
    if (!q || q.answer == null || explainBody(q)) continue;
    if (parts && parts.size && !parts.has(String(q.part || ''))) continue;
    const out = [];
    if (q.passage && passages.has(q.passage) && !shownPassage.has(q.passage)) {
      const p = passages.get(q.passage);
      shownPassage.add(q.passage);
      if (p.text) out.push(`## Đoạn ${q.passage}`, '', p.text, '');
    }
    out.push(`### ${q.no ?? q.id} (Part ${q.part || '?'})`);
    if (q.prompt) out.push(`Đề: ${q.prompt}`);
    const opts = Array.isArray(q.options) ? q.options : [];
    if (opts.length) out.push(opts.map((o, k) => `(${LETTERS[k]}) ${o}`).join('\n'));
    out.push(`Đáp án: ${q.answer}`);
    if (q.transcript && shownScript.has(q.transcript)) out.push(`Lời thoại: như câu ${shownScript.get(q.transcript)}`);
    else if (q.transcript) { shownScript.set(q.transcript, q.no); out.push(`Lời thoại:\n${q.transcript}`); }
    out.push('');
    list.push({ label: q.no ?? q.id, text: out.join('\n') });
  }
  if (blocks) return { head: head.join('\n'), blocks: list };
  return [...head, ...list.map((b) => b.text)].join('\n');
}

// ---------- Tóm tắt một buổi ----------
export function sessionStats(e) {
  const j = e.json && typeof e.json === 'object' ? e.json : {};
  const ex = arr(j.exercises).filter((x) => x && typeof x === 'object');
  const qs = ex.flatMap((x) => arr(x.questions)).filter((q) => q && typeof q === 'object');
  return {
    id: e.id,
    date: typeof j.date === 'string' ? j.date : e.id.slice(0, 10),
    title: typeof j.title === 'string' ? j.title : '',
    vocab: arr(j.vocab).length,
    exercises: ex.length,
    questions: qs.length,
    dictations: arr(j.dictations).length,
    answersNull: qs.filter((q) => q.answer == null).length,
    answersTroLy: qs.filter((q) => q.answerSource === 'tro-ly').length,
    lesson: !!e.lesson,
    errors: e.errors.length,
    warnings: e.warnings.length,
  };
}

/**
 * Biên dịch thành đối tượng TA_CONTENT (xác định, có hash cho từng mục). Bài chép chính tả (`dictations`, mỗi bài có
 * `hash`) chỉ có trong buổi có bài: buổi không có thì đầu ra và hash giữ nguyên như trước bản 4.
 */
export function compile(entries) {
  const sessions = entries.filter((e) => e.json && !e.errors.length).map((e) => {
    const j = e.json;
    const vocab = (j.vocab || []).map((v) => ({ ...v, hash: hash(v) }));
    const exercises = (j.exercises || []).map((x) => ({ ...x, hash: hash(x) }));
    const dictations = arr(j.dictations).map((d) => ({ ...d, hash: hash(d) }));
    const s = {
      id: e.id,
      date: j.date,
      time: j.time || '',
      title: j.title,
      parts: j.parts || [],
      goal: j.goal || '',
      source: j.source || '',
      resources: j.resources || [],
      material: e.lesson || '',
      // Chỉ ghi khi có, để hash của buổi không dùng hai trường này giữ nguyên
      ...(arr(j.flags).length ? { flags: j.flags } : {}),
      ...(j.mau ? { mau: j.mau } : {}),
      vocab,
      exercises,
      ...(dictations.length ? { dictations } : {}),
    };
    s.hash = hash({ ...s, vocab: undefined, exercises: undefined, dictations: undefined });
    return s;
  });
  sessions.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const all = hash(sessions.map((s) => [s.id, s.hash, s.vocab.map((v) => v.hash), s.exercises.map((x) => x.hash),
    ...(s.dictations ? [s.dictations.map((d) => d.hash)] : [])]));
  return { version: 1, hash: all, generatedAt: new Date().toISOString(), sessions };
}

export function writeOut(content) {
  const body = `/* TỰ SINH bởi tools/content.mjs — KHÔNG SỬA TAY. Nguồn: content/sessions/. Chạy: npm run build */\n` +
    `window.TA_CONTENT = ${JSON.stringify(content, null, 1)};\n`;
  // Máy chủ theo dõi tệp này mỗi giây và báo trang nạp lại: ghi nguyên tử để trang không nạp phải tệp ghi dở
  atomicWrite(PATHS.out, body);
  return PATHS.out;
}

/** data/content.js có khớp content/sessions không (theo thời gian sửa, rồi theo hash). */
export function buildState(entries) {
  if (!fs.existsSync(PATHS.out)) return { stale: true, reason: 'chưa có data/content.js' };
  const outTime = fs.statSync(PATHS.out).mtimeMs;
  let newest = 0;
  const walk = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      newest = Math.max(newest, fs.statSync(p).mtimeMs);
      if (d.isDirectory()) walk(p);
    }
  };
  if (fs.existsSync(PATHS.sessions)) { newest = fs.statSync(PATHS.sessions).mtimeMs; walk(PATHS.sessions); }
  if (newest > outTime) return { stale: true, reason: 'data/content.js cũ hơn content/sessions' };
  if (entries.some((e) => e.errors.length)) return { stale: true, reason: 'nội dung đang có lỗi' };
  const cur = (fs.readFileSync(PATHS.out, 'utf8').match(/"hash":\s*"([0-9a-f]+)"/) || [])[1];
  if (cur !== compile(entries).hash) return { stale: true, reason: 'data/content.js khác nội dung hiện tại' };
  return { stale: false, reason: '' };
}

export function sessionTemplate({ date, title, parts = [], time = '' }) {
  return {
    $schema: '../../schema/session.schema.json',
    date,
    ...(time ? { time } : {}),
    title,
    parts,
    goal: '',
    source: '',
    resources: [],
    vocab: [],
    exercises: [],
  };
}
