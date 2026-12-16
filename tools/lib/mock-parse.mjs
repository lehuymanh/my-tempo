/**
 * Bộ phân tích chữ cho đề thi thử (docs/luu-tru/ke-hoach-v3.md §C2; quy trình: docs/agent/de-thi.md). Hàm thuần, không đụng đĩa:
 *
 *   parseQuestionBlocks(markdown)       → [{ no, prompt, options }]  khối đề "101. … (A) … (B) … (C) … (D) …" từ chữ của lệnh read
 *   parseQuestionBlocksReport(markdown) → { blocks, skipped, notes, duplicates }  như trên, kèm các khối bị bỏ và lý do, và các số câu
 *                                       xuất hiện lần nữa (duplicates: [{ no, line, same }], same = cùng chữ với bản đầu)
 *   parsePassagesReport(markdown)       → { groups, loose }  khối theo dòng "Questions 147–148 refer to the following …": đoạn văn
 *                                       Part 6–7 (kèm chỗ trống đánh số "(131) ___"; đoạn kép, đoạn ba Part 7 tách bằng tiêu đề "### Văn bản k")
 *                                       và lời thoại, bài nói Part 3–4 (parseConversation); loose khi tệp không có dòng nào như vậy
 *   parseConversation(text, { monologue }) → { lines, turns, speakers, labeled, monologue? }  lời thoại Part 3–4 của một khối: mỗi lượt một dòng;
 *                                       monologue (bài nói Part 4): không có nhãn người nói thì là lời một người nói, mỗi đoạn một dòng
 *   parseTable(rows)                    → { questions, warnings }     bảng theo mẫu cột no, part, answer, start, end, prompt, A–D,
 *                                                                     explain, transcript, passage, audio, image (docs/mau/de-thi.csv)
 *   parseCsv(text)                      → [[ô…]…]                     CSV tự viết: dấu ; , hoặc tab, ô trong ngoặc kép, xuống dòng trong ô
 *   parseAiken(text), parseGift(text)   → { questions, warnings }     định dạng của Moodle (A. … / ANSWER: D ; { =đúng ~sai })
 *   parseImportText(text, name)         → { format, questions, warnings }  nhận ra định dạng theo đuôi tệp và nội dung
 *
 * Không bao giờ bịa: khối thiếu lựa chọn bị bỏ và báo, đáp án chỉ lấy từ chỗ tài liệu ghi rõ (cột answer, dòng ANSWER:, dấu = của GIFT).
 * Số câu → Part dùng TA.toeic.partOfNo của ứng dụng (loadDomain), không có bảng Part thứ hai.
 */
import { loadDomain } from './domain-loader.mjs';
import { stripDocxMarks, fold } from './content.mjs';
import { blanksToApp } from './pdf.mjs';

const partOfNo = (no) => loadDomain(['js/core/namespace.js', 'js/domain/toeic.js']).toeic.partOfNo(no);

export class ParseError extends Error {}

const LETTERS = ['A', 'B', 'C', 'D'];
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
/** Số lựa chọn in trên đề: Part 2 là 3 (A–C), còn lại 4. part: Part ghi sẵn (cột part), không có thì theo số câu. */
const wantOptions = (no, part = '') => ((part || partOfNo(no)) === '2' ? 3 : 4);

// ---------- Khối câu hỏi từ chữ của lệnh read ----------
const HAS_MARK = /<\/?u>|\*\*|==|~~|\{(?:màu [^{}:\n]+|ẩn): /;
/** Bỏ dấu nhấn của Markdown/HTML do read in ra (đậm, gạch chân, tô sáng, chữ màu): chỉ giữ chữ. */
const unmark = (s) => stripDocxMarks(s).replace(/<\/?u>|\*\*|==|~~/g, '');
// Dòng mở đầu phần mới: không thuộc lựa chọn đang đọc dù nằm ngay sau nó
const STOP = /^(?:#|<!--|\||(?:PART|Part)\s+\d|Questions?\s+\d|Directions?\b|C[âa]u\s+\d|---|\*\*\*)/;
const START = /^(\d{1,3})\s*[.)](?![0-9])\s*(.*)$/;
const NEXT_LETTER = ['A', 'B', 'C', 'D'];

/**
 * Ký hiệu lựa chọn trong một dòng: "(A)" ở bất kỳ đâu sau khoảng trắng; "A." hoặc "A)" ở đầu dòng, và giữa dòng khi đã đang
 * đọc lựa chọn ("A. by B. until C. within D. since" trên một dòng). Giữa câu, trước lựa chọn đầu, "Plan A. Next" không phải
 * lựa chọn. Trả về [{ letter, at, len }] theo vị trí.
 */
function markersIn(line, inOptions) {
  const out = [];
  const re = inOptions ? /(?:^|\s)\(([A-D])\)(?=\s|$)|(?:^|\s)([A-D])[.)](?=\s|$)/g : /(?:^|\s)\(([A-D])\)(?=\s|$)|^([A-D])[.)](?=\s|$)/g;
  let m;
  while ((m = re.exec(line))) {
    const lead = m[0].search(/\S/);
    out.push({ letter: m[1] || m[2], at: m.index + lead, len: m[0].length - lead });
  }
  return out;
}

/** Trạng thái đọc một khối: đề (prompt), bốn lựa chọn, lựa chọn đang đọc (at), dòng nối đã đọc (extra), đã đóng (dòng trống, phần mới); cur: chỉ số hàng đang đọc, rows: các hàng đã đóng góp chữ. */
const newBlock = () => ({ prompt: [], opt: [[], [], [], []], at: -1, marks: [false, false, false, false], extra: 0, closed: false, any: 0, cur: -1, rows: new Set() });

function pushText(st, text, continuation) {
  if (st.at < 0) { st.prompt.push(text); st.rows.add(st.cur); return; }
  // Dòng nối tiếp lựa chọn đang đọc (lựa chọn dài bị ngắt dòng): tối đa 2 dòng, không nối sau dòng trống hay dòng mở đầu phần mới
  if (continuation) {
    if (st.closed || st.extra >= 2) return;
    // Dòng có chỗ trống đánh số "(134) ___" là chữ đoạn văn Part 6, không phải phần nối của lựa chọn: đóng khối
    if (/\(\s*\d{3}\s*\)\s*___/.test(text)) { st.closed = true; return; }
    st.extra += 1;
  }
  st.opt[st.at].push(text);
  st.rows.add(st.cur);
}

/** Đưa một dòng (hoặc phần đề trên dòng số câu) vào khối: tách theo ký hiệu lựa chọn đúng thứ tự A→B→C→D. */
function feedBlock(st, text, marked, continuation) {
  let rest = text;
  for (;;) {
    const letter = NEXT_LETTER[st.at + 1];
    const m = letter ? markersIn(rest, st.at >= 0).find((x) => x.letter === letter) : null;
    if (!m) break;
    const head = rest.slice(0, m.at).trim();
    if (head) pushText(st, head, continuation);
    st.at += 1;
    st.any += 1;
    st.extra = 0;
    st.closed = false;
    if (marked) st.marks[st.at] = true;
    rest = rest.slice(m.at + m.len).trim();
    continuation = false; // chữ sau ký hiệu thuộc lựa chọn mới
  }
  if (rest) pushText(st, rest, continuation);
}

/**
 * Khối câu hỏi của đề: mỗi khối mở đầu bằng "101." hoặc "101)" ở đầu dòng, rồi chữ đề (có thể nhiều dòng), rồi (A)–(D) mỗi lựa chọn
 * một dòng hoặc cả bốn trên một dòng; hỗ trợ "A." và "A)". Đoạn văn Part 6 ("(131) ___" trong đoạn) không phải khối câu hỏi.
 * Part 6 chỉ có lựa chọn: prompt rỗng. Part 2 cần đúng 3 lựa chọn, còn lại đúng 4: khối thiếu lựa chọn bị bỏ, ghi vào `skipped`.
 * Dấu nhấn (đậm, gạch chân, chữ màu) được bỏ khỏi chữ; khi đúng một lựa chọn bị nhấn thì ghi `marked` (có thể là đáp án: người học
 * hoặc tài liệu phải xác nhận, công cụ không tự điền). Chỗ trống kẻ bằng gạch, chấm thành ___.
 * → { blocks: [{ no, prompt, options, marked?, line }], skipped: [{ no, why, line }], notes, duplicates: [{ no, line, same }] }
 */
export function parseQuestionBlocksReport(markdown) {
  const { blocks, skipped, notes, duplicates } = scanQuestionBlocks(rowsOf(markdown));
  return { blocks, skipped, notes, duplicates };
}

/**
 * Hàng của tệp: text (đã bỏ dấu nhấn, chỗ trống thành ___, bỏ gạch đầu dòng, gọn khoảng trắng) để nhận dạng khối câu hỏi;
 * flow (như text nhưng giữ gạch đầu dòng, cột bảng) để dựng chữ đoạn văn; line (từ 1); marked: dòng có dấu nhấn của read.
 */
function rowsOf(markdown) {
  const raw = String(markdown ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  return raw.map((l, i) => {
    const flat = blanksToApp(unmark(l.normalize('NFC')));
    return {
      text: flat.replace(/^\s*(?:>|[-*+•▪●◦]\s)\s*/, '').replace(/[ \t]+/g, ' ').trim(),
      flow: flat.replace(/[ \t]+/g, ' ').trim(),
      line: i + 1,
      marked: HAS_MARK.test(l),
    };
  });
}

/** Quét các hàng: khối câu hỏi, khối bị bỏ, ghi chú; used: chỉ số hàng thuộc khối có ký hiệu lựa chọn (không phải chữ đoạn văn). */
function scanQuestionBlocks(rows) {
  const starts = [];
  rows.forEach((r, i) => {
    const m = START.exec(r.text);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= 200) starts.push({ i, no: Number(m[1]), rest: m[2] });
  });
  const blocks = [], skipped = [], notes = [], duplicates = [];
  const used = new Set();
  const seen = new Set();
  let lastValid = 0;
  starts.forEach((s0, k) => {
    const end = k + 1 < starts.length ? starts[k + 1].i : rows.length;
    const st = newBlock();
    st.cur = s0.i;
    feedBlock(st, s0.rest, rows[s0.i].marked, false);
    for (let i = s0.i + 1; i < end; i++) {
      const r = rows[i];
      if (!r.text || STOP.test(r.text)) { st.closed = true; continue; }
      st.cur = i;
      feedBlock(st, r.text, r.marked, true);
    }
    if (st.any > 0) { used.add(s0.i); for (const i of st.rows) used.add(i); }
    const options = st.opt.map((o) => squash(o.join(' ')));
    const want = wantOptions(s0.no);
    const found = options.filter(Boolean).length;
    const line = rows[s0.i].line;
    const complete = found === want && options.slice(0, want).every(Boolean);
    if (seen.has(s0.no)) {
      notes.push(`câu ${s0.no} (dòng ${line}) xuất hiện lần nữa: giữ bản đầu`);
      if (complete) {
        const first = blocks.find((b) => b.no === s0.no);
        duplicates.push({ no: s0.no, line, same: !!first && first.prompt === squash(st.prompt.join(' ')) && first.options.join('\n') === options.slice(0, want).join('\n') });
      }
      return;
    }
    if (complete) {
      seen.add(s0.no);
      lastValid = s0.no;
      const marks = st.marks.slice(0, want).map((m, i) => (m ? LETTERS[i] : '')).filter(Boolean);
      blocks.push({ no: s0.no, prompt: squash(st.prompt.join(' ')), options: options.slice(0, want), ...(marks.length === 1 ? { marked: marks[0] } : {}), line });
    } else if (st.any > 0 || (s0.no === lastValid + 1 && !(partOfNo(s0.no) === '6' && /^___/.test(s0.rest)))) {
      // Có ký hiệu lựa chọn mà thiếu, hoặc đúng số thứ tự câu tiếp theo mà không có lựa chọn: báo; chữ rời rạc khác thì bỏ qua.
      // Dòng Part 6 mở đầu bằng "131. ___" là chỗ trống đánh số trong đoạn văn (câu Part 6 chỉ có lựa chọn): không phải khối thiếu lựa chọn
      skipped.push({ no: s0.no, why: st.any ? `chỉ thấy ${found} lựa chọn (cần ${want}: ${LETTERS.slice(0, want).map((l) => `(${l})`).join(' ')})` : 'không thấy lựa chọn (A)–(D)', line });
    }
  });
  const marked = blocks.filter((b) => b.marked);
  if (marked.length) notes.push(`lựa chọn bị nhấn (đậm, gạch chân, tô sáng, chữ màu) ở câu ${marked.map((b) => `${b.no} (${b.marked})`).join(', ')}: có thể là đáp án; chỉ coi là đáp án khi tài liệu đánh dấu rõ và nhất quán, và đi vào bằng lệnh answers`);
  return { blocks, skipped, notes, duplicates, used };
}

export const parseQuestionBlocks = (markdown) => parseQuestionBlocksReport(markdown).blocks.map(({ no, prompt, options }) => ({ no, prompt, options }));

// ---------- Đoạn văn Part 6–7 từ chữ của lệnh read ----------
/** "Questions 147-148 refer to the following text message chain." (cũng "Questions 32 through 34 refer to…", "Question 150 refers to…", có thể mở bằng "## "). */
const GROUP_RE = /^(?:#{1,6}\s*)?Questions?\s+(\d{1,3})(?:\s*(?:[-–—]|to|through|and)\s*(\d{1,3}))?\s+refers?\s+to\b(.*)$/i;
/**
 * Phần sau "refer to" của dòng tiêu đề: "the following <loại>" kết thúc ở dấu chấm hoặc hai chấm đầu tiên; chữ còn lại trên cùng dòng là
 * mở đầu của chữ khối (DOCX: dòng tiêu đề in đậm dính liền lượt nói đầu, "…conversation. M: Hello…"). Nhóm 1: loại ("conversation and graphic"),
 * nhóm 2: chữ còn lại. Chú thích trang "(Track 40)", "Page 17", số trang "17" đứng sau tiêu đề không phải chữ của khối.
 */
const HEAD_TAIL = /following\s+([^.:]*?)\s*(?:[.:]\s*(.*))?$/i;
const PAGE_MARK = /^\(?\s*(?:(?:track|page|trang|p\.)\s*)?\d{1,3}\s*\)?\.?$/i;
/** Chỗ trống đánh số trong đoạn văn (chữ đã qua blanksToApp): "(131) ___", "(131)___", "131. ___". */
const BLANK_NO = /(?:\(\s*(\d{3})\s*\)|(?<![\d.,])(\d{3})\s*[.)])\s*___/g;
const PART_HEAD = /^(?:PART|Part)\s+\d/;
const DIRECTIONS = /^Directions?\b/i;
/** Đoạn hướng dẫn của đề ("Directions: Read the texts that follow … answer sheet") khác dòng "Directions: take Highway 5" trong một văn bản. */
const DIRECTIONS_WORDS = /answer sheet|Select the best|Read the (?:texts?|following)|In this part/i;
const GO_ON = /^[►▶>→\s]*GO ON TO THE NEXT PAGE\b/i;
const READ_COMMENT = /^<!--/;
const READ_TABLE_COMMENT = /^<!--\s*Bảng\b/;

/** Số câu có chỗ trống đánh số trong chữ ("… will be (131) ___ to …"): không trùng, tăng dần. */
export function blankNumbers(text) {
  const out = new Set();
  for (const m of String(text ?? '').matchAll(BLANK_NO)) out.add(Number(m[1] || m[2]));
  return [...out].sort((a, b) => a - b);
}

/**
 * Chữ các hàng [from, to) làm đoạn văn: bỏ hàng thuộc khối câu hỏi (used), chú thích trang của read (<!-- Trang … -->), bảng dựng lại
 * của read (đã có trong chữ của trang), đoạn Directions, dòng "GO ON TO THE NEXT PAGE", và dòng đề của câu có số trong qRange (không
 * phải chỗ trống đánh số "131. ___") cùng các dòng nối tiếp đến dòng trống. Các dòng khác giữ nguyên chữ, kể cả chỗ trống.
 */
function collectText(rows, from, to, used, qRange) {
  const out = [];
  let skipPara = false, inTable = false;
  for (let i = from; i < to; i++) {
    const r = rows[i];
    if (!r.text) { skipPara = false; inTable = false; if (out.length && out[out.length - 1] !== '') out.push(''); continue; }
    if (used.has(i) || GO_ON.test(r.text)) continue;
    if (READ_COMMENT.test(r.text)) { inTable = READ_TABLE_COMMENT.test(r.text); continue; }
    if (inTable && r.flow.startsWith('|')) continue;
    inTable = false;
    if (skipPara) continue;
    if (DIRECTIONS.test(r.text)) {
      let para = '';
      for (let j = i; j < to && rows[j].text; j++) para += ` ${rows[j].text}`;
      if (DIRECTIONS_WORDS.test(para)) { skipPara = true; continue; }
    }
    const m = START.exec(r.text);
    if (m && qRange && Number(m[1]) >= qRange[0] && Number(m[1]) <= qRange[1] && !/^___/.test(m[2])) { skipPara = true; continue; }
    out.push(r.flow);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  while (out.length && out[0] === '') out.shift();
  return out.join('\n');
}

// ---------- Đoạn kép, đoạn ba Part 7: tiêu đề "### Văn bản k" ----------
/** Tiêu đề đánh dấu chỗ tách của đoạn kép, đoạn ba: "### Văn bản 1", "### Văn bản 2: Invoice" (không phân biệt hoa thường, có dấu hay không; 1–6 dấu #). */
const TEXT_MARK = /^#{1,6}\s*V[ăa]n\s*b[ảa]n\s*(\d{1,2})\b[\s:.)–—-]*(.*)$/i;
const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const cut = (s, n = 40) => { const t = squash(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * Tách chữ của một nhóm "Questions 176-180 refer to the following e-mail and invoice." theo các tiêu đề "### Văn bản k[: tên]" mà người
 * học hoặc trợ lý đánh dấu trong Markdown (docs/agent/de-thi.md). Không có tiêu đề nào: null. Có thì các tiêu đề phải là Văn bản 1, 2, 3…
 * liên tục theo thứ tự, không có chữ nào trước tiêu đề đầu, mỗi văn bản có chữ; sai thì { problem } (không đoán chỗ tách). Đúng thì
 * { text, parts } với text theo quy ước của schema: "### Văn bản 1: tên", dòng trống, chữ, rồi "---" có dòng trống hai bên giữa hai văn
 * bản. Dòng "---" đã đặt tay ở đầu hoặc cuối một văn bản bị bỏ đi, nên chạy lại trên chữ đã có không nhân đôi đường kẻ.
 * → null | { problem } | { text, parts: [{ n, title, chars }] }
 */
function splitMarked(text) {
  const lines = String(text).split('\n');
  const marks = [];
  lines.forEach((l, i) => {
    const m = TEXT_MARK.exec(l.trim());
    if (m) marks.push({ i, n: Number(m[1]), title: squash(m[2]) });
  });
  if (!marks.length) return null;
  const nums = marks.map((m) => m.n);
  if (marks.length === 1) return { problem: `chỉ có một tiêu đề "### Văn bản ${nums[0]}": đoạn kép, đoạn ba cần từ hai tiêu đề trở lên (đoạn đơn thì bỏ tiêu đề)` };
  if (nums.some((n, k) => n !== k + 1)) return { problem: `các tiêu đề "### Văn bản k" phải đánh số 1, 2, 3… liên tục theo thứ tự (đang có ${nums.join(', ')})` };
  const lead = lines.slice(0, marks[0].i).find((l) => l.trim() && !RULE.test(l.trim()));
  if (lead) return { problem: `có chữ trước "### Văn bản 1" ("${cut(lead)}"): không rõ thuộc văn bản nào; đặt tiêu đề trước chữ đầu tiên của đoạn` };
  const edge = (l) => !l.trim() || RULE.test(l.trim());
  const parts = marks.map((m, k) => {
    const body = lines.slice(m.i + 1, k + 1 < marks.length ? marks[k + 1].i : lines.length);
    let a = 0, b = body.length;
    while (a < b && edge(body[a])) a++;
    while (b > a && edge(body[b - 1])) b--;
    return { n: m.n, title: m.title, lines: body.slice(a, b) };
  });
  const empty = parts.find((p) => !p.lines.length);
  if (empty) return { problem: `"### Văn bản ${empty.n}" không có chữ (tiêu đề liền nhau, hoặc nằm cuối nhóm)` };
  return {
    text: parts.map((p) => `### Văn bản ${p.n}${p.title ? `: ${p.title}` : ''}\n\n${p.lines.join('\n')}`).join('\n\n---\n\n'),
    parts: parts.map((p) => ({ n: p.n, title: p.title, chars: p.lines.join('\n').length })),
  };
}

// ---------- Lời thoại, bài nói Part 3–4 ----------
/** Số đứng một mình trên dòng (số trang của bản in): "17", "- 17 -", "Page 17", "Trang 17". */
const PAGE_NO = /^(?:[-–—]\s*)?(?:(?:page|trang|p\.)\s*)?\d{1,3}(?:\s*[-–—])?$/i;
const NAME_LABEL = /^(?:(?:Mr|Mrs|Ms|Miss|Dr|Prof)\.?\s+)?[A-Z][A-Za-z'’-]{1,15}(?:\s+[A-Z][A-Za-z'’-]{1,15}){0,2}(?:\s?[1-4])?$/;

/**
 * Nhãn người nói ở đầu một lượt, trước dấu hai chấm: M, W, M-Au, W-Br (đề ETS), M1, W 2, Speaker A (cả "M:Hi" không có dấu cách), hoặc
 * Man, Woman 1, tên riêng, chức danh (Tom, Ms. Lee, Customer) với dấu hai chấm theo sau là dấu cách. Không nhận nhãn có chữ thường đứng
 * đầu, có số câu hay quá ba từ. Trả về nhãn hoặc ''.
 */
function speakerOf(line) {
  const m = /^([^:\s][^:]{0,23}?)\s*:(\s|$)?/.exec(line);
  if (!m) return '';
  const label = m[1].trim();
  if (/^[MW](?:[-\s]?(?:[A-Z][a-z]{1,3}|[1-4]))?$/.test(label) || /^(?:Speaker|Voice|Person)\s?[A-D1-4]$/.test(label)) return label;
  return m[2] !== undefined && NAME_LABEL.test(label) ? label : '';
}

/**
 * Lời thoại, bài nói của một khối "Questions 32-34 refer to the following conversation.": mỗi lượt một dòng. Dòng mở đầu bằng nhãn người
 * nói (speakerOf) là lượt mới; dòng không có nhãn là phần ngắt dòng của lượt trước (bản in, PDF) nên nối vào lượt đó bằng một dấu cách (sau
 * chữ cái và gạch nối cuối dòng thì nối liền, giữ gạch nối như bản in). Bỏ dòng trống, số trang, gạch đầu dòng và dấu nhấn của read. Chữ giữ
 * nguyên: không sửa, không thêm. Dòng đầu tiên không có nhãn người nói thì không chắc là lời thoại (chữ của đồ hoạ, tệp không phải bản lời
 * thoại): labeled là false.
 * Ngoại lệ, chỉ khi bên gọi nói khối là bài nói một người (monologue: Part 4, "talk", "announcement", "telephone message"…): bản lời thoại
 * có thể không ghi nhãn người nói cho bài nói (chỉ có một người nói). Khi đó không dòng nào mang nhãn thì cả khối là lời của một người nói: mỗi đoạn (các
 * dòng liền nhau, ngăn bởi dòng trống) một dòng, dòng bị ngắt của bản in nối lại như trên; labeled vẫn false, monologue là true. Chỉ cần
 * một dòng mang nhãn (mà dòng đầu thì không), hoặc một dòng lựa chọn "(A) …" lẫn vào, là không chắc, giữ như hội thoại: không nhận.
 * → { lines: [lượt hoặc đoạn…], turns, speakers: [nhãn khác nhau theo thứ tự], labeled, monologue? }
 */
export function parseConversation(text, { monologue = false } = {}) {
  // Dòng trống giữ lại làm ranh giới đoạn của bài nói không nhãn; số trang và đường kẻ bỏ
  const cleaned = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
    .map((l) => squash(unmark(l.normalize('NFC')).replace(/^\s*(?:>|[-*+•▪●◦]\s)\s*/, '')))
    .filter((l) => !l || !(PAGE_NO.test(l) || RULE.test(l)));
  const rows = cleaned.filter(Boolean);
  // Dòng bị ngắt của bản in nối bằng một dấu cách; sau gạch nối cuối dòng ("deliv-" + "ery") thì nối liền, giữ gạch nối như bản in
  const wrapped = (parts) => parts.map((t, i) => (i === 0 || (/[A-Za-z]-$/.test(parts[i - 1]) && /^[a-z]/.test(t)) ? t : ` ${t}`)).join('');
  if (!rows.length) return { lines: rows, turns: 0, speakers: [], labeled: false };
  if (!speakerOf(rows[0])) {
    // Dòng lựa chọn "(A) …" không kèm số câu: câu hỏi của đề lẫn vào chữ của khối, không phải lời nói
    if (monologue && !rows.some((r) => speakerOf(r) || /^\([A-D]\)\s/.test(r))) {
      const paras = [[]];
      for (const l of cleaned) {
        if (l) paras[paras.length - 1].push(l);
        else if (paras[paras.length - 1].length) paras.push([]);
      }
      const lines = paras.filter((p) => p.length).map(wrapped);
      return { lines, turns: lines.length, speakers: [], labeled: false, monologue: true };
    }
    return { lines: rows, turns: 0, speakers: [], labeled: false };
  }
  // Mỗi lượt gom các dòng vào một mảng rồi nối một lần (tệp một lượt dài hàng chục nghìn dòng không làm lệnh chậm đi)
  const turns = [], who = new Set();
  for (const row of rows) {
    const label = speakerOf(row);
    if (label) { turns.push([row]); who.add(label); continue; }
    turns[turns.length - 1].push(row);
  }
  const lines = turns.map(wrapped);
  return { lines, turns: lines.length, speakers: [...who], labeled: true };
}

/**
 * Khối "Questions … refer to the following …" của đề: không đọc câu hỏi (parseQuestionBlocksReport làm việc đó), chỉ chữ giữa các câu:
 * đoạn văn Part 6–7 và lời thoại, bài nói Part 3–4.
 *  - groups: mỗi dòng "Questions 131-134 refer to the following e-mail." mở một nhóm; chữ của nhóm là mọi dòng không thuộc khối
 *    câu hỏi từ đó tới dòng "Questions …" kế tiếp hoặc dòng "PART n", cộng chữ dính liền sau câu tiêu đề trên cùng dòng ("…conversation.
 *    M: Hello…": dòng đầu của khối; chú thích "(Track 40)" thì không). { from, to, what ("e-mail"), line, text, blanks: [số câu có chỗ trống
 *    đánh số "(131) ___" trong chữ], chars, parts?, splitProblem? }. Nhóm có tiêu đề "### Văn bản k" (đoạn kép, đoạn ba): text đã dựng theo
 *    quy ước schema (splitMarked), parts: [{ n, title, chars }]; tiêu đề sai thì splitProblem (text giữ nguyên chữ gốc).
 *  - loose: chỉ khi cả tệp không có dòng "Questions … refer to" nào: các vùng chữ liền nhau (ngăn bởi khối câu hỏi, dòng "PART n") có
 *    chỗ trống đánh số, { line, text, blanks, chars }.
 * Việc gán vào câu của bài (và từ chối khi mơ hồ) nằm ở fillMock (tools/lib/mock.mjs).
 */
export function parsePassagesReport(markdown) {
  const rows = rowsOf(markdown);
  const { used } = scanQuestionBlocks(rows);
  const heads = [];
  rows.forEach((r, i) => {
    const m = GROUP_RE.exec(r.text);
    if (!m) return;
    const from = Number(m[1]), to = m[2] ? Number(m[2]) : from;
    const tail = HEAD_TAIL.exec(m[3]) || [];
    const lead = String(tail[2] || '').trim();
    heads.push({ i, from, to, what: String(tail[1] || '').replace(/\s+/g, ' ').trim(), lead: PAGE_MARK.test(lead) ? '' : lead, line: r.line });
  });
  const groups = heads.map((h, k) => {
    let end = k + 1 < heads.length ? heads[k + 1].i : rows.length;
    for (let i = h.i + 1; i < end; i++) if (PART_HEAD.test(rows[i].text)) { end = i; break; }
    const body = collectText(rows, h.i + 1, end, used, [h.from, h.to]);
    // chữ dính liền dòng tiêu đề là dòng đầu của khối; dòng trống ngay sau tiêu đề (DOCX: mỗi đoạn một dòng) vẫn là ranh giới đoạn
    const raw = h.lead ? (body ? `${h.lead}${rows[h.i + 1] && !rows[h.i + 1].text ? '\n\n' : '\n'}${body}` : h.lead) : body;
    const split = splitMarked(raw);
    const text = split && split.text ? split.text : raw;
    return {
      from: h.from, to: h.to, what: h.what, line: h.line, text, blanks: blankNumbers(text), chars: text.length,
      ...(split ? (split.problem ? { splitProblem: split.problem } : { parts: split.parts }) : {}),
    };
  });
  const loose = [];
  if (!heads.length) {
    let from = 0;
    const flush = (end) => {
      if (end <= from) return;
      const text = collectText(rows, from, end, used, null);
      const blanks = blankNumbers(text);
      if (blanks.length) loose.push({ line: rows[from].line, text, blanks, chars: text.length });
    };
    rows.forEach((r, i) => { if (used.has(i) || PART_HEAD.test(r.text)) { flush(i); from = i + 1; } });
    flush(rows.length);
  }
  return { groups, loose };
}

// ---------- CSV ----------
/** Dấu phân cách của hàng tiêu đề: ; , hoặc tab (đếm ngoài ngoặc kép), ưu tiên tab rồi ; rồi ,. */
function delimiterOf(text) {
  const first = String(text).split(/\r?\n/).find((l) => l.trim()) || '';
  const count = (d) => { let n = 0, q = false; for (const ch of first) { if (ch === '"') q = !q; else if (ch === d && !q) n++; } return n; };
  for (const d of ['\t', ';', ',']) if (count(d) >= 1) return d;
  return ',';
}

/** CSV: ô trong ngoặc kép ("" là một dấu "), xuống dòng trong ô, BOM, dòng trống bỏ. */
export function parseCsv(text, delimiter = delimiterOf(text)) {
  const src = String(text ?? '').replace(/^﻿/, '');
  const rows = [];
  let row = [], cell = '', q = false, any = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); if (any || row.some((c) => c.trim())) rows.push(row); row = []; any = false; };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"' && cell === '') { q = true; any = true; }
    else if (ch === delimiter) { endCell(); any = true; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; endRow(); }
    else cell += ch;
  }
  if (q) throw new ParseError('CSV: còn ngoặc kép chưa đóng (ô nhiều dòng thiếu dấu " cuối)');
  if (cell !== '' || row.length) endRow();
  return rows.map((r) => r.map((c) => c.normalize('NFC').trim()));
}

// ---------- Bảng theo mẫu cột ----------
export const COLUMN_ALIASES = {
  no: ['no', 'so', 'socau', 'stt', 'cau', 'question', 'questionno', 'number', 'q'],
  part: ['part', 'phan'],
  answer: ['answer', 'ans', 'dapan', 'key', 'correct'],
  start: ['start', 'batdau', 'moc', 'cue', 'giaybatdau'],
  end: ['end', 'ketthuc', 'giayketthuc'],
  prompt: ['prompt', 'de', 'cauhoi', 'questiontext', 'text', 'stem', 'noidung'],
  A: ['a', 'optiona', 'luachona'], B: ['b', 'optionb', 'luachonb'], C: ['c', 'optionc', 'luachonc'], D: ['d', 'optiond', 'luachond'],
  explain: ['explain', 'explanation', 'giaithich', 'loigiai'],
  transcript: ['transcript', 'loithoai', 'script'],
  passage: ['passage', 'doanvan', 'baidoc'],
  audio: ['audio', 'amthanh'],
  image: ['image', 'anh', 'hinh'],
};
export const COLUMNS = ['no', 'part', 'answer', 'start', 'end', 'prompt', 'A', 'B', 'C', 'D', 'explain', 'transcript', 'passage', 'audio', 'image'];
const ALIAS = new Map(Object.entries(COLUMN_ALIASES).flatMap(([k, list]) => list.map((a) => [a, k])));
const colKey = (h) => ALIAS.get(fold(h).replace(/[^a-z0-9]/g, '')) || '';

/** Giây từ "75", "75,5", "1:15", "0:01:15.5"; không đọc được thì null. */
export function parseSeconds(v) {
  const s = String(v ?? '').trim();
  if (!s) return undefined;
  let m = /^(\d+(?:[.,]\d+)?)$/.exec(s);
  if (m) return Number(m[1].replace(',', '.'));
  m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:[.,]\d+)?)$/.exec(s);
  if (m) return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3].replace(',', '.'));
  return null;
}

/**
 * Bảng (mảng hàng, mỗi hàng mảng ô chữ) theo mẫu cột: hàng tiêu đề nằm trong 6 hàng đầu (cần cột no). Lỗi (số câu, đáp án,
 * mốc, số lựa chọn) ném ParseError liệt kê theo hàng, không ghi gì. Trả về câu theo thứ tự hàng.
 */
export function parseTable(rows) {
  const warnings = [];
  const grid = (rows || []).map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []));
  const hi = grid.slice(0, 6).findIndex((r) => r.map(colKey).includes('no') && r.map(colKey).filter(Boolean).length >= 2);
  if (hi < 0) throw new ParseError(`không thấy hàng tiêu đề của bảng: cần cột "no" cùng ít nhất một cột khác (${COLUMNS.join(', ')}); xem mẫu docs/mau/de-thi.csv`);
  const cols = grid[hi].map(colKey);
  const dupe = cols.filter((c, i) => c && cols.indexOf(c) !== i);
  if (dupe.length) throw new ParseError(`cột bị lặp ở hàng tiêu đề: ${[...new Set(dupe)].join(', ')}`);
  const unknown = grid[hi].filter((h, i) => h && !cols[i]);
  if (unknown.length) warnings.push(`bỏ qua cột không có trong mẫu: ${unknown.join(', ')}`);
  const errors = [];
  const questions = [];
  const seen = new Map();
  grid.slice(hi + 1).forEach((r, k) => {
    if (!r.some((c) => c)) return;
    const get = (name) => (r[cols.indexOf(name)] ?? '').trim();
    const label = `hàng dữ liệu ${k + 1}`;
    const noText = get('no').replace(/[.)]$/, '');
    if (!/^\d{1,3}$/.test(noText) || Number(noText) < 1 || Number(noText) > 200) { errors.push(`${label}: số câu "${get('no')}" không hợp lệ (cột no: số nguyên 1–200)`); return; }
    const no = Number(noText);
    if (seen.has(no)) { errors.push(`${label}: câu ${no} bị lặp (đã có ở ${seen.get(no)})`); return; }
    seen.set(no, label);
    const q = { no };
    const part = get('part').replace(/^part\s*/i, '');
    if (part) {
      if (!/^[1-7]$/.test(part)) { errors.push(`${label} (câu ${no}): Part "${get('part')}" phải là 1–7`); return; }
      q.part = part;
    }
    const ans = get('answer').toUpperCase().replace(/[().]/g, '');
    if (ans) { if (!/^[A-D]$/.test(ans)) { errors.push(`${label} (câu ${no}): đáp án "${get('answer')}" phải là một chữ cái A–D`); return; } q.answer = ans; }
    for (const name of ['start', 'end']) {
      const v = parseSeconds(get(name));
      if (v === null) { errors.push(`${label} (câu ${no}): ${name} "${get(name)}" không phải số giây (vd. 75, 75,5 hoặc 1:15)`); return; }
      if (v !== undefined) q[name] = v;
    }
    if (q.start != null && q.end != null && !(q.end > q.start)) warnings.push(`${label} (câu ${no}): end (${q.end}) không sau start (${q.start})`);
    const opts = LETTERS.map((L) => get(L));
    if (opts.some(Boolean)) {
      const want = wantOptions(no, q.part);
      const ok = opts.slice(0, want).every(Boolean) && opts.slice(want).every((o) => !o);
      if (!ok) { errors.push(`${label} (câu ${no}): cần đủ ${want} lựa chọn ${LETTERS.slice(0, want).join(', ')} (đang có ${opts.map((o, i) => (o ? LETTERS[i] : '')).filter(Boolean).join(', ')})`); return; }
      q.options = opts.slice(0, want);
    }
    for (const name of ['prompt', 'explain', 'transcript', 'passage', 'audio', 'image']) if (get(name)) q[name] = get(name);
    if (q.answer && q.options && LETTERS.indexOf(q.answer) >= q.options.length) { errors.push(`${label} (câu ${no}): đáp án ${q.answer} vượt quá ${q.options.length} lựa chọn`); return; }
    questions.push(q);
  });
  if (errors.length) throw new ParseError(`bảng có ${errors.length} lỗi, không ghi gì:\n  ${errors.slice(0, 20).join('\n  ')}${errors.length > 20 ? `\n  … và ${errors.length - 20} lỗi nữa` : ''}`);
  if (!questions.length) throw new ParseError('bảng không có hàng câu hỏi nào dưới hàng tiêu đề');
  return { questions, warnings };
}

// ---------- Aiken (Moodle) ----------
/**
 * Aiken: khối cách nhau dòng trống; dòng đầu là đề (có số câu ở đầu: "101. …"), các dòng "A. …" hoặc "A) …", rồi "ANSWER: D".
 * Thiếu ANSWER thì answer là null (không đoán). Đề nhiều dòng được nối bằng xuống dòng. Mỗi câu 3–4 lựa chọn (Part 2: 3).
 */
export function parseAiken(text) {
  const warnings = [];
  const blocks = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const questions = [], errors = [];
  blocks.forEach((lines, k) => {
    const tag = `khối ${k + 1} ("${squash(lines[0]).slice(0, 40)}")`;
    const ansAt = lines.findIndex((l) => /^ANSWER\s*:/i.test(l));
    const body = ansAt >= 0 ? lines.slice(0, ansAt) : lines;
    const optAt = body.findIndex((l) => /^[A-D][.)]\s+\S/.test(l));
    if (optAt < 0) { errors.push(`${tag}: không thấy lựa chọn "A. …"`); return; }
    const stem = body.slice(0, optAt).join('\n');
    const m = /^(\d{1,3})\s*[.)]\s*([\s\S]*)$/.exec(stem);
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 200) { errors.push(`${tag}: dòng đề cần có số câu ở đầu ("101. …", 1–200)`); return; }
    const no = Number(m[1]);
    const opts = [];
    for (const l of body.slice(optAt)) {
      const o = /^([A-D])[.)]\s+(.*)$/.exec(l);
      if (o && o[1] === LETTERS[opts.length]) opts.push(o[2].trim());
      else if (opts.length) opts[opts.length - 1] += ` ${l}`;
      else errors.push(`${tag}: dòng "${l.slice(0, 30)}" không đúng thứ tự lựa chọn`);
    }
    const want = wantOptions(no);
    if (opts.length !== want) { errors.push(`${tag}: câu ${no} cần ${want} lựa chọn, đang có ${opts.length}`); return; }
    const q = { no, options: opts.map(squash), ...(m[2].trim() ? { prompt: blanksToApp(m[2].trim()) } : {}) };
    if (ansAt >= 0) {
      const a = /^ANSWER\s*:\s*\(?([A-Za-z])\)?\s*$/i.exec(lines[ansAt]);
      if (!a || !/^[A-D]$/i.test(a[1])) { errors.push(`${tag}: ANSWER phải là một chữ cái A–D ("${lines[ansAt]}")`); return; }
      q.answer = a[1].toUpperCase();
      if (LETTERS.indexOf(q.answer) >= want) { errors.push(`${tag}: ANSWER ${q.answer} vượt quá ${want} lựa chọn`); return; }
    } else warnings.push(`câu ${no}: thiếu dòng ANSWER: (đáp án để trống, không đoán)`);
    questions.push(q);
  });
  if (errors.length) throw new ParseError(`Aiken có ${errors.length} lỗi, không ghi gì:\n  ${errors.slice(0, 20).join('\n  ')}`);
  if (!questions.length) throw new ParseError('không thấy câu hỏi Aiken nào');
  return { questions, warnings };
}

// ---------- GIFT (Moodle) tối thiểu ----------
/** Bỏ ký tự thoát của GIFT: \~ \= \# \{ \} \: \n. */
const giftUnescape = (s) => String(s).replace(/\\n/g, '\n').replace(/\\([~=#{}:\\])/g, '$1');

/**
 * GIFT tối thiểu: "::101:: đề { =đúng ~sai ~sai ~sai }" (tiêu đề ::…:: hoặc "101." đầu đề cho số câu); dòng // là chú thích;
 * đúng một lựa chọn "=" (trắc nghiệm một đáp án); "#phản hồi" sau lựa chọn đúng thành explain. Không hỗ trợ: đúng/sai {T}/{F}, trả
 * lời ngắn nhiều "=", ghép cặp "->", số {#…}, điền chỗ trống ngay trong đề; câu thuộc loại đó bị liệt kê và cả tệp không ghi gì.
 */
export function parseGift(text) {
  const warnings = [], errors = [], questions = [];
  const src = String(text ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  // Mỗi câu kết thúc ở dấu } không bị thoát. Dò dính (y) từ cuối câu trước; chỗ không khớp (phần đuôi không có câu, ngoặc lẻ)
  // thì nhảy qua dấu } kế tiếp: dò lại từ từng ký tự như /g làm mỗi lần thất bại quét tới cuối tệp (64 KB chữ thường: 8 giây)
  const re = /((?:[^{}\\]|\\[\s\S])*?)\{((?:[^{}\\]|\\[\s\S])*)\}/y;
  const nextClose = (i) => { for (; i < src.length; i++) { if (src[i] === '\\') i++; else if (src[i] === '}') return i; } return -1; };
  for (let at = 0, m; at < src.length;) {
    re.lastIndex = at;
    if (!(m = re.exec(src))) { const c = nextClose(at); if (c < 0) break; at = c + 1; continue; }
    at = re.lastIndex;
    let head = m[1].trim();
    const body = m[2];
    let title = '';
    const t = /^::([\s\S]*?)::/.exec(head);
    if (t) { title = t[1].trim(); head = head.slice(t[0].length).trim(); }
    const nm = /^(\d{1,3})\s*[.)]\s*([\s\S]*)$/.exec(head);
    const tm = /^(?:c[aâ]u\s*)?(\d{1,3})\b/i.exec(title);
    const no = nm ? Number(nm[1]) : tm ? Number(tm[1]) : 0;
    const stem = nm ? nm[2].trim() : head;
    const tag = `câu ${no || `"${(title || stem).slice(0, 30)}"`}`;
    if (no < 1 || no > 200) { errors.push(`${tag}: cần số câu 1–200 ở tiêu đề (::101::) hoặc đầu đề ("101. …")`); continue; }
    if (/^\s*(?:T|F|TRUE|FALSE)\s*(?:#.*)?$/i.test(body)) { errors.push(`${tag}: câu đúng/sai {T}/{F} không hỗ trợ (đề TOEIC chọn A–D)`); continue; }
    if (/->|^\s*#\s*[-\d]|%\s*[-\d.]+\s*%/m.test(body) && !/[=~]/.test(body)) { errors.push(`${tag}: loại câu hỏi chưa hỗ trợ (ghép cặp, số)`); continue; }
    // Tách lựa chọn theo dấu = hoặc ~ không bị thoát, kèm #phản hồi
    const parts = [];
    const pr = /(^|[^\\])([=~])/g;
    let pm, last = -1, kind = '';
    while ((pm = pr.exec(body))) {
      if (last >= 0) parts.push({ kind, text: body.slice(last, pm.index + 1) });
      kind = pm[2];
      last = pm.index + pm[0].length;
    }
    if (last >= 0) parts.push({ kind, text: body.slice(last) });
    const opts = parts.map((p) => {
      const h = p.text.split(/(?<!\\)#/);
      return { kind: p.kind, text: squash(giftUnescape(h[0].replace(/^%[-\d.]+%/, ''))), feedback: h[1] ? squash(giftUnescape(h.slice(1).join('#'))) : '' };
    });
    const right = opts.filter((o) => o.kind === '=');
    if (right.length !== 1) { errors.push(`${tag}: cần đúng một lựa chọn đúng "=" (đang có ${right.length})`); continue; }
    const want = wantOptions(no);
    if (opts.length !== want || opts.some((o) => !o.text)) { errors.push(`${tag}: cần ${want} lựa chọn có chữ (đang có ${opts.length})`); continue; }
    const q = { no, options: opts.map((o) => o.text), answer: LETTERS[opts.indexOf(right[0])] };
    if (stem) q.prompt = blanksToApp(giftUnescape(stem).trim());
    if (right[0].feedback) q.explain = right[0].feedback;
    questions.push(q);
  }
  if (errors.length) throw new ParseError(`GIFT có ${errors.length} lỗi, không ghi gì:\n  ${errors.slice(0, 20).join('\n  ')}`);
  if (!questions.length) throw new ParseError('không thấy câu hỏi GIFT nào (dạng "::101:: đề { =đúng ~sai ~sai ~sai }")');
  return { questions, warnings };
}

// ---------- Nhận ra định dạng ----------
/**
 * Văn bản nhập: .csv, .tsv hoặc tệp chữ có hàng tiêu đề (bảng theo mẫu cột), Aiken (có dòng ANSWER:), GIFT (có { = ~ }).
 * → { format: 'bang-tinh' | 'aiken' | 'gift', questions, warnings }; không nhận ra thì ném ParseError.
 */
export function parseImportText(text, name = '') {
  const ext = String(name).toLowerCase().replace(/^.*\./, '');
  const s = String(text ?? '').replace(/^﻿/, '');
  const head = s.split(/\r?\n/).find((l) => l.trim()) || '';
  const looksTable = () => { try { const r = parseCsv(s.split(/\r?\n/).slice(0, 6).join('\n')); return r.some((row) => row.map(colKey).includes('no') && row.map(colKey).filter(Boolean).length >= 2); } catch { return false; } };
  if (ext === 'csv' || ext === 'tsv' || (ext !== 'md' && looksTable() && !/^ANSWER\s*:/im.test(s))) return { format: 'bang-tinh', ...parseTable(parseCsv(s)) };
  if (/^ANSWER\s*:/im.test(s)) return { format: 'aiken', ...parseAiken(s) };
  if (ext === 'gift' || /\{[^{}]*[=~][^{}]*\}/.test(s) || /\{\s*(?:T|F|TRUE|FALSE)\s*(?:#[^{}]*)?\}/i.test(s)) return { format: 'gift', ...parseGift(s) };
  if (looksTable()) return { format: 'bang-tinh', ...parseTable(parseCsv(s)) };
  throw new ParseError(`không nhận ra định dạng của "${name || 'tệp'}" (đầu tệp: "${head.slice(0, 50)}"). Nhận: bảng CSV/XLSX có cột no (mẫu docs/mau/de-thi.csv), Aiken (dòng "ANSWER: D"), GIFT ("{ =đúng ~sai }")`);
}
