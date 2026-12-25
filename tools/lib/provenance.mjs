/**
 * Đối chiếu nguồn và kiểm cấu trúc cho session.json (lệnh verify). Không phụ thuộc thư viện.
 *
 *   buildCorpus(nguồn)                      → corpus: mỗi đoạn chữ của một trang một mục (đã chuẩn hoá, có "bộ khung")
 *   verifySession(session, corpus, tuỳ chọn) → { errors, flags, info, counts }
 *
 * Nguồn: [{ file, page, label, kind: 'text' | 'transcript' | 'ocr' | 'subtitle', texts: [chữ…], tables: [[ô…]…], hidden, mode }]
 *   text: lớp chữ (PDF, DOCX, XLSX, PPTX, TXT) · transcript: bản AI chép từ ảnh (.tmp/transcribe) · ocr: chữ OCR Windows ·
 *   subtitle: phụ đề của video (mỗi cue một dòng; tools/lib/dictation.mjs subtitleSource): dictations[].segments[].text phải khớp nguyên văn.
 *
 * Mỗi đề, lựa chọn, câu trong đoạn văn, từ, câu ví dụ AI ghi vào session.json phải tìm thấy trong nguồn:
 *   - nguyên văn sau chuẩn hoá (NFC, nháy, gạch ngang, kiểu chỗ trống, dấu Markdown), hoặc
 *   - "bộ khung" (chỉ chữ và số: khác dấu câu, xuống dòng, gạch nối cuối dòng vẫn khớp), hoặc
 *   - gần đúng ≤ 10% (bỏ dấu) với nguồn OCR, kèm so từng từ tiếng Anh.
 * Lựa chọn được tìm trong đúng vùng của câu (từ "101." tới số câu kế tiếp) và phải đứng sau đúng chữ cái (A)–(D).
 * Từ vựng: nghĩa, loại từ, phiên âm so với hàng của từ đó trong bảng/danh sách của tài liệu.
 * Lời thoại (questions[].transcript: lời đọc "(A) …" Part 1–2, lượt nói Part 3–4): từng dòng phải có nguyên văn (cùng cách chuẩn hoá
 * như trên: khoảng trắng, xuống dòng, nháy cong) trong MỘT tệp gốc nào đó của buổi, kể cả tệp đính kèm bằng `attach --no-resource`;
 * nhãn đầu dòng ("(A)", "W-Br:") không buộc giống tệp gốc. Các câu cùng một khối dùng chung một lời thoại nên mỗi bản chỉ kiểm một lần.
 * Buổi có tệp gốc mà không thấy lời thoại thì ▲ kèm cách sửa (đính kèm bản lời thoại, hoặc chép lại đúng nguyên văn).
 * Cấu trúc (lỗi): số câu liên tục (thiếu câu có trong tài liệu), Part 2 có 3 lựa chọn và Part khác 4, đề Part 5 có ___,
 * mỗi câu Part 6 có "(n) ___" trong đoạn văn, khoá trong tài liệu có câu mà bài thiếu, đáp án "tai-lieu" trùng khoá.
 */
import { parseAnswerKey, posOf, LETTERS } from './content.mjs';

// ---------- Chuẩn hoá ----------
const LIG = { '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl' };
const MARKS = /[\u0300-\u036f]/g;

/** Chuẩn hoá để so nguyên văn: bỏ khác biệt vô hại (NFC, nháy cong, gạch ngang, độ dài chỗ trống, dấu Markdown). */
export function norm(s) {
  return String(s ?? '').normalize('NFC')
    .replace(/[\uFB00-\uFB04]/g, (c) => LIG[c])
    .replace(/\{(?:màu [^:{}]*|ẩn): ([^{}]*)\}/g, '$1') // dấu chữ màu, chữ ẩn của lệnh read
    .replace(/\*\*|==|~~|<\/?u>|\\(?=[_*[\]])/g, '')
    .replace(/[\u00A0\u2007\u202F\u2009\t]/g, ' ')
    .replace(/\[(\d{1,3})\]\s*(?:[-_]{2,}\s*|___\s*)+|\((\d{1,3})\)\s*(?:[-_]{2,}\s*)+/g, (m, a, b) => `(${a || b}) ___ `)
    .replace(/-{4,}|_{2,}|…{2,}|\.{4,}/g, ' ___ ')
    .replace(/[‘’`´′]/g, "'").replace(/[“”«»″]/g, '"').replace(/[–—−‒]/g, '-')
    .replace(/\s+/g, ' ').trim();
}
export const foldMarks = (s) => String(s).normalize('NFD').replace(MARKS, '').replace(/[đĐ]/g, 'd').normalize('NFC');

/** Bộ khung: chỉ chữ và số, chữ thường (bỏ dấu tiếng Việt khi fold); kèm vị trí trong chuỗi đã chuẩn hoá. */
function skelMap(n, fold = false) {
  let out = '';
  const pos = [];
  let i = 0;
  const src = n.replace(/___/g, '\u0000\u0000\u0000');
  for (const ch of src) {
    const c = fold ? foldMarks(ch) : ch;
    for (const x of c.toLowerCase()) if (/[\p{L}\p{N}]/u.test(x)) { out += x; pos.push(i); }
    i += ch.length;
  }
  return { skel: out, pos };
}
export const skel = (s, fold = false) => skelMap(norm(s), fold).skel;

/** Khoảng cách sửa nhỏ nhất của p với một đoạn con bất kỳ của t (Sellers); trả về [khoảng cách, vị trí kết thúc]. */
function approx(p, t) {
  if (!p.length) return [0, 0];
  let prev = new Uint32Array(p.length + 1).map((_, i) => i);
  let best = [p.length, 0];
  for (let j = 1; j <= t.length; j++) {
    const cur = new Uint32Array(p.length + 1);
    const tj = t[j - 1];
    for (let i = 1; i <= p.length; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (p[i - 1] === tj ? 0 : 1));
    if (cur[p.length] < best[0]) best = [cur[p.length], j];
    prev = cur;
  }
  return best;
}

// ---------- Kho nguồn ----------
/** Mỗi đoạn chữ của mỗi trang thành một mục: { file, page, label, kind, hidden, text, norm, skel, pos, fskel } */
export function buildCorpus(sources) {
  const out = [];
  for (const s of sources) {
    const texts = (s.texts || []).filter((t) => t && String(t).trim());
    texts.forEach((t, k) => {
      const n = norm(t);
      const { skel: sk, pos } = skelMap(n);
      const entry = { file: s.file, page: s.page, label: s.label || '', kind: s.kind || 'text', hidden: !!s.hidden, mode: k === 0 ? 'display' : 'other', text: String(t), norm: n, skel: sk, pos, tables: k === 0 ? s.tables || [] : [] };
      if (entry.kind === 'ocr') entry.fskel = skelMap(n, true).skel;
      out.push(entry);
    });
  }
  return out;
}

const where = (e) => (e ? `${e.file}${e.label ? ` (${e.label})` : ''}` : '');
const cutText = (s, n = 90) => { const t = String(s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Đoạn gần nhất trong nguồn (để báo "gần nhất: …"), đọc được, không phải bộ khung. */
function nearest(item, entries) {
  const k = skel(item);
  if (k.length < 3) return null;
  let best = null;
  for (const e of entries) {
    if (!e.skel.length) continue;
    if (k.length * e.skel.length > 40e6) continue; // quá lớn: bỏ qua gợi ý
    const [d, end] = approx(k, e.skel);
    if (!best || d < best.d) best = { d, end, e };
  }
  if (!best) return null;
  const { e, end } = best;
  const a = e.pos[Math.max(0, end - k.length)] ?? 0, b = e.pos[Math.min(e.pos.length - 1, end - 1)] ?? e.norm.length;
  return { e, d: best.d, snippet: cutText(e.norm.slice(Math.max(0, a - 10), Math.min(e.norm.length, b + 12)), 110) };
}

/** Từ tiếng Anh (≥ 4 chữ) của mục có trong OCR với 1–2 chữ khác: AI có thể đã "sửa hộ". */
function wordDiffs(item, win) {
  const out = [];
  for (const w of new Set(foldMarks(norm(item)).toLowerCase().match(/[a-z]{4,}/g) || [])) {
    if (win.includes(w)) continue;
    const [d, e] = approx(w, win);
    if (d >= 1 && d <= 2) out.push(`${w}≈"${win.slice(Math.max(0, e - w.length), e)}"`);
  }
  return out;
}

/** Tìm một đoạn chữ trong kho: exact | skeleton | fuzzy (OCR) | missing | short | empty. */
export function locate(item, corpus, { entries = corpus } = {}) {
  const n = norm(item);
  if (!n || n === '___') return { level: 'empty' };
  for (const e of entries) if (e.kind !== 'ocr' && e.norm.includes(n)) return { level: 'exact', e };
  const k = skel(item);
  if (k.length < 2) return { level: 'short' };
  for (const e of entries) if (e.kind !== 'ocr' && e.skel.includes(k)) return { level: 'skeleton', e };
  const ocr = entries.filter((e) => e.kind === 'ocr');
  if (ocr.length) {
    const kf = skel(item, true);
    for (const e of ocr) {
      if (e.fskel.includes(kf)) return { level: 'fuzzy', e, d: 0, words: [] };
      const [d, end] = approx(kf, e.fskel);
      const tol = Math.max(1, Math.floor(kf.length * 0.1));
      if (d <= tol) return { level: 'fuzzy', e, d, words: wordDiffs(item, e.fskel.slice(Math.max(0, end - kf.length - 8), end + 8)) };
      // OCR tách dòng ở chỗ trống và đẩy phần sau ra sau các lựa chọn: so từng phần giữa các chỗ trống
      const parts = n.includes('___') ? n.split('___').map((x) => skel(x, true)).filter((x) => x.length >= 4) : [];
      const hits = parts.map((x) => [x, ...approx(x, e.fskel)]);
      if (parts.length > 1 && hits.every(([x, dd]) => dd <= Math.max(1, Math.floor(x.length * 0.1)))) {
        return { level: 'fuzzy', e, d, words: wordDiffs(item, hits.map(([x, , ee]) => e.fskel.slice(Math.max(0, ee - x.length - 8), ee + 8)).join('|')) };
      }
    }
  }
  return { level: 'missing' };
}

// ---------- Vùng của từng câu trong nguồn ----------
// Số câu ở đầu dòng: "101. …", "101) …", "Câu 5. …", "| 101 | …" (bảng), "- 101. …"; không tính "(131) ___" trong đoạn văn
const QSTART = /^[ \t>*•-]*(?:\|\s*)?(?:C[âa]u\s*)?(\d{1,3})(?:[.)]|\s*\|)(?=\s)/gmu;

/** Map số câu → chữ (đã chuẩn hoá) từ đầu câu đó tới đầu câu kế tiếp trong e.text; chỉ tính số câu có trong buổi. */
function regionsOf(e, known) {
  const first = new Map();
  for (const m of e.text.matchAll(QSTART)) {
    const no = Number(m[1]);
    if (known.has(no) && !first.has(no)) first.set(no, m.index);
  }
  const order = [...first.entries()].sort((a, b) => a[1] - b[1]);
  const out = new Map();
  order.forEach(([no, start], i) => out.set(no, norm(e.text.slice(start, i + 1 < order.length ? order[i + 1][1] : e.text.length))));
  return out;
}

/** Số câu mở đầu dòng trong nguồn ("101. …", "102) …"), để biết câu nào có trong tài liệu. */
function sourceQuestionNos(corpus) {
  const out = new Set();
  for (const e of corpus) for (const m of e.text.matchAll(/^\s*(?:C[âa]u\s*)?(\d{1,3})[.)]\s+\S/gmu)) out.add(Number(m[1]));
  return out;
}

// ---------- Từ vựng: hàng của từ trong bảng/danh sách ----------
const VN = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const IPA_RE = /\/[^/\s][^/]{0,60}\/|\[[^\]\s][^\]]{0,60}\]/;
const lc = (s) => norm(s).toLowerCase();

function vocabRow(word, corpus) {
  const w = lc(word);
  if (!w) return null;
  for (const e of corpus) {
    for (const t of e.tables || []) {
      for (const row of t) {
        const cells = row.map((c) => String(c ?? ''));
        if (cells.some((c) => lc(c) === w)) return { e, cells, text: cells.join(' | ') };
      }
    }
  }
  // Dòng mở đầu bằng từ đó ("reimburse - hoàn tiền", "1. shipment (n) /…/ lô hàng", "| shipment | n | …")
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*(?:\\d{1,3}[.)]\\s*|[-•*+]\\s+|\\|\\s*)?${esc}(?=$|[\\s|:(/\\[–—-])`, 'i');
  for (const e of corpus) {
    if (e.kind === 'ocr') continue;
    for (const line of e.text.split('\n')) {
      const l = norm(line);
      if (!re.test(l)) continue;
      const rest = l.slice(l.toLowerCase().indexOf(w) + w.length);
      // Chỉ nhận dòng giống hàng từ vựng: có nghĩa tiếng Việt, loại từ hoặc phiên âm
      if (VN.test(rest) || IPA_RE.test(rest) || /\((?:n|v|adj|adv|prep|conj|phr)\)/i.test(rest)) {
        return { e, cells: l.split(/\s*\|\s*/).filter(Boolean), text: l };
      }
    }
  }
  return null;
}

const ipaKey = (s) => norm(s).replace(/^[/[]|[/\]]$/g, '').replace(/[ˈˌ'.]/g, '').replace(/\s+/g, '');

/**
 * "1. (A) The man is planting a tree.", "131. (A) Please call us.": lựa chọn in ngay sau số câu trong bản lời thoại hoặc đề (số câu,
 * rồi "(A)", rồi từ ba chữ tiếng Anh trở lên), không phải khoá "1 A". parseAnswerKey đọc dòng này thành khoá (kèm cảnh báo), nên một bản
 * lời thoại đính kèm (`attach --no-resource`) làm đáp án của câu 1 bị báo "khác khoá trong tài liệu" nhầm. "101 (B) vì sau giới từ…"
 * (có chữ Việt), "101 (A) 102 (B) 103 (C)" (sau (A) là số) vẫn là khoá.
 */
const OPTION_LINE = /^[\s>*•|-]*\d{1,3}\s*[.)]?\s*\([A-Da-d]\)\s+([A-Za-z][^\n]*)$/;
const isOptionLine = (raw) => {
  const m = OPTION_LINE.exec(norm(raw));
  return !!m && !VN.test(m[1]) && (m[1].match(/[A-Za-z]{2,}/g) || []).length >= 3;
};

/** Câu có đáp án ghi là lấy từ tài liệu. */
export const isDocKeyed = (q) => !!q && q.answer != null && q.answerSource === 'tai-lieu';

// ---------- Kiểm tra một buổi ----------
/**
 * session: nội dung session.json. corpus: buildCorpus(...). Tuỳ chọn:
 *   scanFiles: Set tên tệp chỉ có chữ từ ảnh (khoá đọc từ đó cần người học xác nhận)
 *   hasSources: có tệp nguồn nào không (không có thì chỉ kiểm cấu trúc)
 *   id: mã buổi (tên thư mục), chỉ để lời nhắc ghi đúng lệnh "attach <id> <tệp> --no-resource"
 * Trả về { errors, flags, info, counts, keyed } (keyed: { total, checked } số đáp án "tai-lieu", số câu trong đó có khoá để so) — mỗi mục { kind, where, path, why, file?, page?, text? }.
 */
export function verifySession(session, corpus, { scanFiles = new Set(), hasSources = corpus.length > 0, id = '' } = {}) {
  const errors = [], flags = [], info = [];
  const counts = { exact: 0, skeleton: 0, fuzzy: 0, missing: 0, short: 0 };
  const keyed = { total: 0, checked: 0 };
  const arr = (x) => (Array.isArray(x) ? x : []);
  const exercises = arr(session && session.exercises).filter((x) => x && typeof x === 'object');
  const known = new Set(exercises.flatMap((ex) => arr(ex.questions).map((q) => q && q.no).filter(Number.isInteger)));
  const textEntries = corpus.filter((e) => e.kind !== 'ocr');
  const regions = new Map(textEntries.map((e) => [e, regionsOf(e, known)]));
  const inSource = sourceQuestionNos(corpus);
  const push = (list, o) => list.push(o);
  const count = (lvl) => { if (lvl in counts) counts[lvl]++; };

  /** Kiểm một đoạn chữ; không thấy thì thêm lưu ý. */
  const check = (text, loc, what, { entries } = {}) => {
    const r = locate(text, corpus, { entries });
    count(r.level);
    if (r.level === 'missing') {
      const nb = nearest(text, entries && entries.length ? entries : textEntries.length ? textEntries : corpus);
      push(flags, { kind: 'provenance', ...loc, why: `${what} không có trong tài liệu${nb ? ` (gần nhất${nb.e.label ? `, ${nb.e.label}` : ''}: "${nb.snippet}")` : ''}; chép lại nguyên văn, không sửa lỗi của giáo viên`, text: cutText(text), file: nb ? nb.e.file : undefined, page: nb ? nb.e.page : undefined });
    } else if (r.level === 'fuzzy' && r.words && r.words.length) {
      push(flags, { kind: 'provenance', ...loc, why: `${what} khác OCR ở từ: ${r.words.join(', ')} (AI có thể đã sửa chữ của giáo viên)`, text: cutText(text), file: r.e.file, page: r.e.page });
    }
    return r;
  };

  // ----- Lời thoại: questions[].transcript (lời đọc "(A) …" của Part 1–2, lượt nói của Part 3–4) -----
  // Nhãn đầu dòng không phải chữ được nói: "(A) ", "A. " (Part 1–2), "W-Br: ", "Woman 2: ", "Ms. Lee: " (Part 3–4)
  const TURN_LABEL = /^(?:\(?[A-D][).]\s+|\p{Lu}[\p{L}\p{N}.'’-]*(?:\s[\p{L}\p{N}.'’-]+){0,2}\s*:\s+)/u;
  /** Tìm một dòng lời thoại trong nguồn: nguyên dòng trước, rồi bỏ nhãn đầu dòng (nhãn không buộc giống tệp gốc; chữ được nói thì phải đúng). */
  const locateTurn = (line) => {
    const r = locate(line, corpus);
    if (r.level !== 'missing') return r;
    const n = norm(line), body = n.replace(TURN_LABEL, '');
    if (body && body !== n) { const r2 = locate(body, corpus); if (r2.level !== 'missing') return r2; }
    return r;
  };
  /** "32, 33, 34, 71" → "32–34, 71" (số câu; câu không có số thì giữ id). */
  const spanOf = (nos) => {
    const ns = nos.filter(Number.isInteger).sort((a, b) => a - b), out = [];
    for (let i = 0; i < ns.length;) {
      let j = i;
      while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
      out.push(j > i ? `${ns[i]}–${ns[j]}` : String(ns[i]));
      i = j + 1;
    }
    return cutText([...out, ...nos.filter((n) => !Number.isInteger(n))].join(', '), 80);
  };
  /**
   * Kiểm lời thoại của các câu trong một bài. Các câu cùng khối (3 câu một hội thoại) có chung một lời thoại nên mỗi bản kiểm một lần.
   * Một số dòng không thấy: ▲ kèm dòng đó. Không thấy dòng nào (thường là bản lời thoại chưa được đính kèm): gộp một ▲ cho cả bài.
   */
  let transcriptHints = 0;
  const checkTranscripts = (qs, ei, exWhere) => {
    const groups = new Map();
    qs.forEach((q, qi) => {
      const key = norm(typeof q.transcript === 'string' ? q.transcript : '');
      if (!key) return;
      if (!groups.has(key)) groups.set(key, { text: q.transcript, nos: [], qi });
      groups.get(key).nos.push(Number.isInteger(q.no) ? q.no : (q.id || qi + 1));
    });
    const absent = [];
    for (const g of groups.values()) {
      const lines = g.text.split(/\r?\n/).map((l) => l.trim()).filter((l) => norm(l));
      const miss = [];
      for (const line of lines) {
        const r = locateTurn(line);
        count(r.level);
        if (r.level === 'missing') miss.push(line);
        else if (r.level === 'fuzzy' && r.words && r.words.length) {
          push(flags, { kind: 'provenance', where: `${exWhere} lời thoại câu ${spanOf(g.nos)}`, path: `/exercises/${ei}/questions/${g.qi}/transcript`, why: `lời thoại khác OCR ở từ: ${r.words.join(', ')} (AI có thể đã sửa chữ của tài liệu)`, text: cutText(line), file: r.e.file, page: r.e.page });
        }
      }
      if (!miss.length) continue;
      if (miss.length === lines.length) { absent.push(g); continue; }
      const nb = transcriptHints++ < 12 ? nearest(miss[0], textEntries.length ? textEntries : corpus) : null;
      const near = nb && nb.d <= Math.max(3, Math.ceil(skel(miss[0]).length * 0.4)) ? ` (gần nhất, ${nb.e.file}: "${nb.snippet}")` : '';
      push(flags, { kind: 'provenance', where: `${exWhere} lời thoại câu ${spanOf(g.nos)}`, path: `/exercises/${ei}/questions/${g.qi}/transcript`, why: `${miss.length}/${lines.length} dòng của lời thoại không có trong tệp gốc: "${cutText(miss[0], 70)}"${near}; chép lại đúng nguyên văn từ bản lời thoại, không sửa lỗi của tài liệu`, text: cutText(miss[0]), file: nb && near ? nb.e.file : undefined, page: nb && near ? nb.e.page : undefined });
    }
    if (!absent.length) return;
    const searched = [...new Set(corpus.map((e) => e.file))];
    const first = absent[0];
    push(flags, { kind: 'provenance', where: `${exWhere} lời thoại câu ${spanOf(absent.flatMap((g) => g.nos))}`, path: `/exercises/${ei}/questions/${first.qi}/transcript`, why: `lời thoại (transcript) của ${absent.length > 1 ? `${absent.length} khối câu` : 'khối câu này'} không có trong tệp gốc nào của buổi (đã tìm trong: ${searched.slice(0, 4).join(', ')}${searched.length > 4 ? `, … ${searched.length} tệp` : ''}): đính kèm bản lời thoại bằng "attach ${id || '<session-id>'} <tệp> --no-resource" rồi chạy lại verify, hoặc chép lại đúng nguyên văn từ bản lời thoại; không có bản lời thoại thì không tự viết lời thoại`, text: cutText(first.text.split(/\r?\n/).find((l) => norm(l)) || '') });
  };

  // ----- Khoá đáp án trong nguồn (chỉ đọc bản hiển thị, không đọc lặp các chế độ khác) -----
  const key = new Map(); // số câu → { letter, file, page, scan, conflict }
  for (const e of corpus) {
    if (e.mode !== 'display' || e.kind === 'ocr') continue;
    const srcLines = e.text.split(/\r?\n/);
    for (const k of parseAnswerKey(e.text).keys) {
      if (isOptionLine(srcLines[k.line - 1])) continue;
      const have = key.get(k.no);
      const scan = e.kind === 'transcript' || scanFiles.has(e.file);
      if (!have) key.set(k.no, { letter: k.letter, file: e.file, page: e.page, label: e.label, scan, letters: new Set([k.letter]), files: new Set([e.file]) });
      else {
        have.letters.add(k.letter);
        have.files.add(e.file);
        if (have.letter !== k.letter && !have.conflict) have.conflict = `${k.letter} (${where(e)})`;
      }
    }
  }

  // Khoá "1 A" không ghi thuộc bài nào. Có thể là khoá của bài khác khi: nhiều bài cùng có số câu này mà chưa thấy đủ khoá cho từng bài,
  // hoặc mọi tệp có khoá đều in câu cùng số với đề khác. Khi đó không kết luận được đáp án đúng hay sai.
  const sharers = new Map();
  for (const ex of exercises) for (const n of new Set(arr(ex.questions).map((q) => q && q.no).filter(Number.isInteger))) sharers.set(n, (sharers.get(n) || 0) + 1);
  const isQuestion = (t) => t.includes('___') || (t.match(/\(?\b[A-D][).]\s/g) || []).length >= 2;
  const maybeOther = (q, k) => {
    if ((sharers.get(q.no) || 0) > 1 && k.letters.size < sharers.get(q.no)) return true;
    const own = skel(q.prompt || '');
    if (!own) return false;
    return [...k.files].every((f) => {
      const printed = textEntries.filter((e) => e.file === f).map((e) => regions.get(e).get(q.no)).filter((t) => t && isQuestion(t));
      return printed.length > 0 && !printed.some((t) => skelMap(t).skel.includes(own));
    });
  };

  exercises.forEach((ex, ei) => {
    const qs = arr(ex.questions).filter((q) => q && typeof q === 'object');
    const exWhere = `bài ${ex.id || ei + 1}`;
    const partOf = (q) => String(q.part || ex.scope || '');
    const passages = new Map(arr(ex.passages).filter((p) => p && p.id).map((p) => [p.id, p]));

    // ----- Cấu trúc: số câu -----
    const seen = new Map();
    qs.forEach((q, qi) => {
      if (!Number.isInteger(q.no)) return;
      if (seen.has(q.no)) push(errors, { kind: 'structure', where: `${exWhere} câu ${q.no}`, path: `/exercises/${ei}/questions/${qi}/no`, why: `số câu ${q.no} bị lặp` });
      seen.set(q.no, qi);
    });
    for (let i = 1; i < qs.length; i++) {
      const a = qs[i - 1], b = qs[i];
      if (!Number.isInteger(a.no) || !Number.isInteger(b.no) || partOf(a) !== partOf(b) || b.no === a.no + 1 || b.no === a.no) continue;
      if (b.no < a.no) { push(flags, { kind: 'structure', where: `${exWhere} câu ${b.no}`, path: `/exercises/${ei}/questions/${i}/no`, why: `số câu không tăng dần (${a.no} → ${b.no})` }); continue; }
      const missing = [];
      for (let n = a.no + 1; n < b.no; n++) missing.push(n);
      const real = missing.filter((n) => inSource.has(n) || key.has(n));
      if (real.length) push(errors, { kind: 'structure', where: `${exWhere} sau câu ${a.no}`, path: `/exercises/${ei}/questions`, why: `thiếu câu ${real.join(', ')} (có trong tài liệu${real.some((n) => key.has(n)) ? ' và khoá đáp án' : ''})` });
      else push(flags, { kind: 'structure', where: `${exWhere} sau câu ${a.no}`, path: `/exercises/${ei}/questions`, why: `số câu nhảy từ ${a.no} sang ${b.no}: kiểm tra có sót câu không (tài liệu không có các câu ở giữa thì giữ nguyên)` });
    }

    qs.forEach((q, qi) => {
      const P = `/exercises/${ei}/questions/${qi}`;
      const label = `${exWhere} câu ${q.no ?? q.id ?? qi + 1}`;
      const part = partOf(q);
      const opts = arr(q.options).map((o) => String(o ?? ''));
      // ----- Cấu trúc: số lựa chọn, chỗ trống -----
      if (/^[1-7]$/.test(part)) {
        const n = Array.isArray(q.options) ? opts.length : q.choices;
        const want = part === '2' ? 3 : 4;
        if (n !== want) push(errors, { kind: 'structure', where: label, path: Array.isArray(q.options) ? `${P}/options` : `${P}/choices`, why: `Part ${part} cần ${want} lựa chọn, đang có ${n ?? 0}` });
      }
      opts.forEach((o, oi) => {
        if (/^\s*\(?[A-Da-d][).]\s/.test(o)) push(errors, { kind: 'structure', where: `${label} lựa chọn ${LETTERS[oi]}`, path: `${P}/options/${oi}`, why: `lựa chọn còn ký hiệu "${o.trim().slice(0, 3)}": chỉ chép chữ, không chép (A)–(D)` });
      });
      if (new Set(opts.map((o) => lc(o))).size !== opts.length) push(flags, { kind: 'structure', where: label, path: `${P}/options`, why: 'có hai lựa chọn giống nhau' });
      // Đề thi thử phiếu trả lời (exam.paper): đề in trên giấy, câu không có chữ đề, chữ lựa chọn hay đoạn văn
      // Không có đề in mà mọi câu đều trống (đề nằm trong sách của người học) cũng là phiếu trả lời
      const sheet = !!ex.exam && !q.prompt && !Array.isArray(q.options) && (!!ex.exam.paper || qs.every((x) => !x.prompt && !Array.isArray(x.options) && !x.audio && !x.image && !x.passage));
      if (part === '5' && !sheet && !norm(q.prompt).includes('___')) push(errors, { kind: 'structure', where: label, path: `${P}/prompt`, why: 'đề Part 5 không có chỗ trống ___' });
      if (part === '6' && !sheet) {
        const p = passages.get(q.passage);
        if (!p) push(errors, { kind: 'structure', where: label, path: `${P}/passage`, why: 'câu Part 6 phải trỏ tới đoạn văn (passage) chứa chỗ trống của nó' });
        else if (Number.isInteger(q.no) && !new RegExp(`\\(${q.no}\\) ___`).test(norm(p.text))) push(errors, { kind: 'structure', where: label, path: `/exercises/${ei}/passages`, why: `đoạn văn "${p.id}" không có chỗ trống "(${q.no}) ___"` });
      }
      if (!hasSources) return;
      // ----- Đối chiếu nguồn: vùng của câu -----
      let reg = null;
      if (Number.isInteger(q.no)) {
        for (const e of textEntries) {
          const r = regions.get(e).get(q.no);
          if (r) { reg = { e, text: r, skel: skelMap(r).skel }; break; }
        }
      }
      if (q.prompt && String(q.prompt).trim()) {
        const inReg = reg && (reg.text.includes(norm(q.prompt)) || reg.skel.includes(skel(q.prompt)));
        if (inReg) count(reg.text.includes(norm(q.prompt)) ? 'exact' : 'skeleton');
        else check(q.prompt, { where: label, path: `${P}/prompt` }, 'đề');
      }
      const markers = reg ? (reg.text.match(/\(?\b[A-D][).]\s/g) || []).length >= 2 : false;
      opts.forEach((o, oi) => {
        const L = LETTERS[oi];
        const loc = { where: `${label} lựa chọn ${L}`, path: `${P}/options/${oi}` };
        if (!norm(o)) return;
        if (reg) {
          const withLetter = reg.text.includes(`(${L}) ${norm(o)}`) || reg.skel.includes(skel(`${L} ${o}`));
          if (withLetter) { count('exact'); return; }
          const present = reg.text.includes(norm(o)) || (skel(o).length >= 2 && reg.skel.includes(skel(o)));
          if (present && !markers) { count('skeleton'); return; }
          if (present) {
            push(flags, { kind: 'provenance', ...loc, why: `"${cutText(o, 50)}" có trong câu ${q.no} của tài liệu nhưng không đứng sau (${L}): thứ tự lựa chọn khác tài liệu (đáp án sẽ lệch)`, file: reg.e.file, page: reg.e.page, text: cutText(o) });
            return;
          }
          count('missing');
          push(flags, { kind: 'provenance', ...loc, why: `lựa chọn (${L}) "${cutText(o, 50)}" không có trong câu ${q.no} của tài liệu (${reg.e.label || reg.e.file}: "${cutText(reg.text, 110)}"); chép lại nguyên văn`, file: reg.e.file, page: reg.e.page, text: cutText(o) });
          return;
        }
        check(o, loc, `lựa chọn (${L})`);
      });
    });

    // ----- Đối chiếu nguồn: đoạn văn -----
    if (hasSources) {
      arr(ex.passages).forEach((p, pi) => {
        if (!p || typeof p.text !== 'string') return;
        const lines = p.text.split('\n');
        lines.forEach((raw) => {
          const line = raw.trim();
          if (!line || /^#{1,6}\s/.test(line) || /^(-{3,}|\*{3,}|_{3,})$/.test(line) || /^\|?\s*:?-{3,}/.test(line)) return;
          const text = line.startsWith('|') ? line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).join(' ') : line.replace(/^>\s*/, '');
          // Câu dài: tách theo câu để báo đúng chỗ khác
          const parts = text.length > 160 ? text.split(/(?<=[.!?])\s+(?=[A-Z“"(\[])/) : [text];
          for (const s of parts) {
            if (norm(s).replace(/[#*>|]/g, '').trim().length <= 3 || /^\(?\d{1,3}\)?\s*_{3}\W*$/.test(norm(s))) continue;
            check(s, { where: `${exWhere} đoạn văn ${p.id || pi + 1}`, path: `/exercises/${ei}/passages/${pi}/text` }, 'câu');
          }
        });
      });
      checkTranscripts(qs, ei, exWhere);
    }

    // ----- Khoá đáp án -----
    keyed.total += qs.filter(isDocKeyed).length;
    const nos = qs.map((q) => q.no).filter(Number.isInteger);
    if (!nos.length) return;
    const lo = Math.min(...nos), hi = Math.max(...nos);
    const exKey = [...key.entries()].filter(([n]) => n >= lo && n <= hi);
    for (const [n, k] of exKey) {
      if (!seen.has(n)) push(errors, { kind: 'key', where: `${exWhere}`, path: `/exercises/${ei}/questions`, why: `khoá đáp án trong tài liệu có câu ${n} (${k.letter}) nhưng bài không có câu ${n}`, file: k.file, page: k.page });
      if (k.conflict) push(flags, { kind: 'key', where: `${exWhere} câu ${n}`, why: `hai khoá khác nhau: ${k.letter} (${where(k)}) và ${k.conflict}`, file: k.file, page: k.page });
    }
    const scanKeyed = [], otherKeyed = [];
    qs.forEach((q, qi) => {
      if (!Number.isInteger(q.no)) return;
      const P = `/exercises/${ei}/questions/${qi}/answer`;
      const label = `${exWhere} câu ${q.no}`;
      const k = key.get(q.no);
      if (k) {
        // Hai tệp cùng số câu mà khác khoá (hai bài tập đều đánh số từ 1): khớp một trong hai thì chưa kết luận được, đã có lưu ý ở trên
        const other = maybeOther(q, k);
        const unsure = other || (k.conflict && k.letters.has(q.answer));
        if (other && q.answer !== k.letter) otherKeyed.push(q.no);
        if (isDocKeyed(q) && !unsure) keyed.checked++;
        if (other) { /* gộp một lưu ý cho cả bài ở dưới */ }
        else if (q.answer == null) push(flags, { kind: 'key', where: label, path: P, why: `khoá trong tài liệu ghi ${k.letter} (${k.label || k.file}) nhưng câu chưa có đáp án: điền bằng lệnh answers`, file: k.file, page: k.page });
        else if (unsure) { /* đã có lưu ý: hai khoá khác nhau */ }
        else if (q.answer !== k.letter && q.answerSource === 'tai-lieu') push(errors, { kind: 'key', where: label, path: P, why: `đáp án ${q.answer} (tai-lieu) khác khoá trong tài liệu: ${k.letter} (${k.label || k.file})`, file: k.file, page: k.page });
        else if (q.answer !== k.letter) push(flags, { kind: 'key', where: label, path: P, why: `đáp án ${q.answer} (${q.answerSource || 'chưa ghi nguồn'}) khác khoá trong tài liệu: ${k.letter}; hỏi người học đáp án nào đúng`, file: k.file, page: k.page });
        if (k.scan && !other && q.answer != null && q.answerSource === 'tai-lieu') scanKeyed.push(q.no);
      } else if (q.answer != null && q.answerSource === 'tai-lieu') {
        if (!hasSources) push(flags, { kind: 'key', where: label, path: P, why: 'đáp án ghi nguồn "tai-lieu" nhưng buổi không có tệp nguồn trong tai-lieu/ để đối chiếu' });
        else if (exKey.length) push(flags, { kind: 'key', where: label, path: P, why: `khoá trong tài liệu không có câu ${q.no}, nhưng câu có đáp án ${q.answer} (tai-lieu): kiểm tra lại nguồn của đáp án` });
      }
    });
    if (otherKeyed.length) {
      push(flags, { kind: 'key', where: `${exWhere} câu ${otherKeyed.join(', ')}`, path: `/exercises/${ei}/questions`, why: 'khoá tìm thấy cho các số câu này có thể thuộc bài khác trong tài liệu: tự so với đáp án của đúng bài này, không đổi đáp án theo khoá đó' });
    }
    if (scanKeyed.length) {
      push(flags, { kind: 'scan', where: `${exWhere} câu ${scanKeyed.join(', ')}`, path: `/exercises/${ei}/questions`, why: 'đáp án đọc từ ảnh: cần người học xác nhận từng chữ cái (ghi vào "Cần bạn trả lời" của báo cáo)' });
    }
    if (!exKey.length && hasSources && qs.some((q) => q.answer != null && q.answerSource === 'tai-lieu') && corpus.length && corpus.every((e) => e.kind !== 'text')) {
      push(flags, { kind: 'scan', where: exWhere, path: `/exercises/${ei}/questions`, why: 'đáp án "tai-lieu" nhưng tài liệu chỉ có ảnh: cần người học xác nhận từng chữ cái' });
    }
    if (hasSources && !exKey.length && qs.some((q) => q.answer != null && q.answerSource === 'tai-lieu')) {
      push(info, { kind: 'key', where: exWhere, why: 'không tìm thấy khoá dạng "101 A" trong tài liệu (đáp án có thể được đánh dấu bằng gạch chân, màu…): chưa đối chiếu được chữ cái' });
    }
  });

  // ----- Câu có trong khoá của tài liệu mà buổi chưa có -----
  const covered = new Set(exercises.flatMap((ex) => arr(ex.questions).map((q) => q && q.no).filter(Number.isInteger)));
  const ranges = exercises.map((ex) => arr(ex.questions).map((q) => q && q.no).filter(Number.isInteger)).filter((x) => x.length).map((x) => [Math.min(...x), Math.max(...x)]);
  const orphan = [...key.keys()].filter((n) => !covered.has(n) && inSource.has(n) && !ranges.some(([a, b]) => n >= a && n <= b)).sort((a, b) => a - b);
  // Câu liền kề đầu/cuối một bài (vd. bài 132–134 mà tài liệu và khoá có 131): thiếu câu, là lỗi cấu trúc
  const adjacent = new Set();
  for (const [a, b] of ranges) {
    for (let n = a - 1; orphan.includes(n); n--) adjacent.add(n);
    for (let n = b + 1; orphan.includes(n); n++) adjacent.add(n);
  }
  if (adjacent.size) push(errors, { kind: 'structure', where: 'buổi học', path: '/exercises', why: `thiếu câu ${[...adjacent].sort((x, y) => x - y).join(', ')} (có trong tài liệu và khoá đáp án, liền kề một bài đã có)` });
  const rest = orphan.filter((n) => !adjacent.has(n));
  if (rest.length && exercises.some((ex) => arr(ex.questions).length)) {
    push(flags, { kind: 'key', where: 'buổi học', path: '/exercises', why: `tài liệu có câu ${rest.join(', ')} (có trong khoá) nhưng chưa có trong bài nào: thêm vào, hoặc nêu lý do trong báo cáo` });
  }

  // ----- Từ vựng -----
  if (hasSources) {
    arr(session && session.vocab).forEach((v, vi) => {
      if (!v || typeof v !== 'object' || !v.word) return;
      const W = `từ "${v.word}"`;
      const P = `/vocab/${vi}`;
      // Từ: khớp trọn từ (không nhận "punctualy" nằm trong "punctual yesterday"); cụm từ cho phép khác dấu cách/gạch nối
      const wre = new RegExp(`(?<![\\p{L}\\p{N}])${lc(v.word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/(?:\\-|\s)+/g, '[\\s-]*')}(?![\\p{L}\\p{N}])`, 'u');
      const hit = corpus.find((e) => e.kind !== 'ocr' && wre.test(e.norm.toLowerCase()));
      const ocrEntries = corpus.filter((e) => e.kind === 'ocr');
      let r = hit ? { level: 'exact', e: hit } : ocrEntries.length ? locate(v.word, corpus, { entries: ocrEntries }) : { level: 'missing' };
      if (r.level === 'short' || r.level === 'empty') r = { level: 'missing' };
      count(r.level);
      if (r.level === 'missing') {
        const nb = nearest(v.word, textEntries.length ? textEntries : corpus);
        push(flags, { kind: 'provenance', where: W, path: `${P}/word`, why: `từ không có trong tài liệu${nb ? ` (gần nhất${nb.e.label ? `, ${nb.e.label}` : ''}: "${nb.snippet}")` : ''}; chép đúng chính tả của tài liệu`, text: v.word, file: nb ? nb.e.file : undefined, page: nb ? nb.e.page : undefined });
      }
      const row = vocabRow(v.word, textEntries);
      if (row) {
        const rowN = norm(row.text), rowK = skelMap(rowN).skel;
        const rest = rowN.slice(rowN.toLowerCase().indexOf(lc(v.word)) + lc(v.word).length);
        if (v.meaning && VN.test(rest) && !(rowN.includes(norm(v.meaning)) || rowK.includes(skel(v.meaning)))) {
          push(flags, { kind: 'vocab', where: W, path: `${P}/meaning`, why: `nghĩa "${cutText(v.meaning, 60)}" khác hàng của từ trong tài liệu ("${cutText(row.text, 110)}"): chép đúng nghĩa của giáo viên`, file: row.e.file, page: row.e.page });
        }
        const rowPos = row.cells.map((c) => posOf(c)).find(Boolean) || (rest.match(/\((n|v|adj|adv|prep|conj|phr)\)/i) || [])[1] || '';
        if (v.pos && rowPos && posOf(v.pos) !== rowPos && v.pos !== rowPos) {
          push(flags, { kind: 'vocab', where: W, path: `${P}/pos`, why: `loại từ "${v.pos}" khác tài liệu ("${rowPos}")`, file: row.e.file, page: row.e.page });
        }
        const rowIpa = (row.text.match(IPA_RE) || [])[0];
        if (v.ipa && rowIpa && ipaKey(v.ipa) !== ipaKey(rowIpa)) {
          push(flags, { kind: 'vocab', where: W, path: `${P}/ipa`, why: `phiên âm ${v.ipa} khác tài liệu (${rowIpa}): chép đúng phiên âm của giáo viên`, file: row.e.file, page: row.e.page });
        } else if (v.ipa && !rowIpa) {
          push(info, { kind: 'vocab', where: W, path: `${P}/ipa`, why: 'phiên âm không có trong hàng của từ trong tài liệu (chỉ ghi khi chắc chắn đúng)' });
        }
        if (row.e.hidden && !textEntries.some((e) => !e.hidden && (e.norm.toLowerCase().includes(lc(v.word))))) {
          push(flags, { kind: 'vocab', where: W, path: P, why: `từ chỉ có trong ${row.e.label || 'phần ẩn'} (đang ẩn) của ${row.e.file}: hỏi người học có dùng phần ẩn không`, file: row.e.file, page: row.e.page });
        }
      } else if (r.level !== 'missing' && r.e && r.e.hidden && !textEntries.some((e) => !e.hidden && e.norm.toLowerCase().includes(lc(v.word)))) {
        push(flags, { kind: 'vocab', where: W, path: P, why: `từ chỉ có trong ${r.e.label || 'phần ẩn'} (đang ẩn) của ${r.e.file}: hỏi người học có dùng phần ẩn không`, file: r.e.file, page: r.e.page });
      }
      if (v.example && String(v.example).trim()) check(v.example, { where: `${W} ví dụ`, path: `${P}/example` }, 'câu ví dụ');
    });
  }

  // ----- Chép chính tả: "text" của mỗi câu là nguyên văn phụ đề gốc (docs/agent/chep-chinh-ta.md bước 4) -----
  // Nguồn loại 'subtitle': tools/lib/dictation.mjs (subtitleSource) dọc phụ đề bằng TA.subtitles, mỗi cue một dòng.
  // Chữ đã sửa (kể cả "sửa lỗi chính tả hộ") không còn khớp: người học sửa lời thoại trong ứng dụng (ghi vào overrides), trợ lý thì không.
  const dicts = arr(session && session.dictations).map((d, di) => [d, di]).filter(([d]) => d && typeof d === 'object' && !(d.media && d.media.tts));
  if (dicts.length) {
    const subs = corpus.filter((e) => e.kind === 'subtitle');
    if (!subs.length) {
      const ids = dicts.filter(([d]) => d.source === 'tai-lieu' || d.source === 'file').map(([d]) => d.id).filter(Boolean);
      if (ids.length) push(info, { kind: 'dictation', where: `bài chép ${ids.slice(0, 3).join(', ')}${ids.length > 3 ? '…' : ''}`, why: 'chưa đối chiếu được "text" với phụ đề gốc: không có tệp phụ đề trong tai-lieu/<id>/ (dictation import chép bản gốc vào phu-de/)' });
    } else {
      let hints = 0;
      for (const [d, di] of dicts) {
        arr(d.segments).forEach((s, si) => {
          if (!s || typeof s.text !== 'string' || !s.text.trim()) return;
          const r = locate(s.text, corpus, { entries: subs });
          count(r.level);
          if (r.level !== 'missing') return;
          const nb = hints++ < 12 ? nearest(s.text, subs) : null;   // gợi ý "gần nhất" tốn O(n·m): chỉ cho vài câu đầu
          push(flags, { kind: 'provenance', where: `bài chép ${d.id || di + 1} câu ${si + 1}`, path: `/dictations/${di}/segments/${si}/text`, why: `chữ của câu không có trong phụ đề gốc${nb ? ` (gần nhất, ${nb.e.file}: "${nb.snippet}")` : ''}; "text" phải là nguyên văn phụ đề: trợ lý không sửa, chữ sai thì người học sửa trong ứng dụng (overrides)`, text: cutText(s.text), file: nb ? nb.e.file : undefined });
        });
      }
    }
  }
  return { errors, flags, info, counts, keyed };
}
