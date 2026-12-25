/**
 * Dựng đề thi thử (docs/luu-tru/ke-hoach-v3.md §C2; quy trình: docs/agent/de-thi.md). Một lõi cho bốn đường vào: lệnh `mock` của
 * tools/content.mjs, POST /api/mock của tools/server.mjs (trang #/mock/new), công cụ MCP nhip_create_mock và test.
 *
 *   createMock({ root, date, title, source?, time?, parts: 'full'|'L'|'R'|'mini', cau?, docPhut?, audio: [tệp…], pdf?, images?: [], key?, sessionId?, dryRun? })
 *     → { sessionId, exerciseId, folder, created, count, answered, missing: [số câu], warnings, layout, files, partRows, readingMinutes, … }
 *     cau: dải số câu của đề gốc ("1-4,7-19,101-115"): đề mini test, đề tự chọn câu; parts 'mini' = mẫu TA.exam.MINI (Nghe 50, Đọc 50, phần Đọc 35
 *     phút); docPhut: số phút phần Đọc (thay mặc định: 75 cho 100 câu đọc, 35 cho mẫu mini, còn lại theo tỉ lệ số câu đọc)
 *     inputWithin: thư mục mà mọi tệp đầu vào (kể cả tệp cột audio, image của bảng) phải nằm trong (máy chủ: content/_inbox/);
 *     rejectOrphans: câu chưa có chữ, âm thanh hay ảnh mà đề không có PDF (validate sẽ báo lỗi) thì dừng thay vì chỉ cảnh báo (máy chủ)
 *   fillMock({ root, sessionId, exerciseId, text | file, overwrite?, dryRun? })   điền prompt, options, lời đọc Part 1–2 và lời thoại Part 3–4
 *                                                                                (transcript), đoạn văn Part 6–7 (passages) từ chữ của đề
 *                                                                                (parseQuestionBlocks, parsePassagesReport, parseConversation)
 *   audioMock({ root, sessionId, exerciseId, audio: [tệp…], overwrite?, dryRun? }) thêm tệp nghe cho đề đã dựng (cùng cách xếp tên và chép tệp của createMock)
 *   cuesMock({ root, sessionId, exerciseId, tape?, minSilence?, skipIntro?, … })  mốc câu (cues) của băng nghe từ khoảng lặng (tools/lib/mock-cues.mjs)
 *   importMock(file, { root, date, title, … })                                    đọc bảng, Aiken, GIFT rồi dựng đề (createMock với questions)
 *   cmdMock(argv, io)                                                             node tools/content.mjs mock new | import | fill | audio | cues
 *
 * Tạo content/sessions/<ngày>-de-thi-<slug>/session.json (hoặc thêm một bài vào buổi có sẵn khi có sessionId; từ chối nếu ngày đó đã
 * có buổi, như `new`), một bài kind "mock" có khối `exam` và 200 câu khung (câu chỉ có no, part, choices, đáp án), chép tệp vào
 * tai-lieu/<id>/ theo đúng cách của `attach` (tên ASCII, tệp giống hệt không chép lại, tên trùng thì thêm -2). Không bao giờ bịa đáp
 * án, đề hay lựa chọn: không có khoá thì answer là null. Tên tệp nghe, ảnh được xếp theo quy ước của TA.exam.arrangeAudio (một mã với
 * trang Tạo đề thi thử): tên lạ hoặc trộn kiểu thì dừng, không tạo gì.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  PATHS, ROOT, loadAll, readJSON, writeJSON, parseAnswerKey, applyAnswers, slugify, slugFile, realDate, isSessionId, isInside, realPath,
  weekday, sessionTemplate, fold,
} from './content.mjs';
import { loadDomain, plain, LoaderError } from './domain-loader.mjs';
import { extractFile, decodeText, detectKind } from './extract.mjs';
import { xlsxToMarkdown } from './xlsx.mjs';
import { ZIP_LIMITS } from './zip.mjs';
import { mediaDuration } from './media-info.mjs';
import { parseQuestionBlocksReport, parsePassagesReport, parseConversation, parseImportText, parseTable, ParseError } from './mock-parse.mjs';
import { decodePcm } from './dictation.mjs';
import { MIN_SILENCE, speechSegments, expectedCounts, matchSegments, suggestThresholds, finalCues } from './mock-cues.mjs';

export { parseQuestionBlocks, parseQuestionBlocksReport, parsePassagesReport, parseConversation, blankNumbers, parseCsv, parseTable, parseAiken, parseGift, parseImportText, COLUMNS } from './mock-parse.mjs';

export class MockError extends Error {
  /** status: mã HTTP cho /api/mock; code: EXISTS, OUTSIDE… cho người gọi phân loại; data: thông tin kèm (EXISTS: { sessions }). */
  constructor(message, { status = 400, code = '', data = null } = {}) { super(message); this.status = status; this.code = code; if (data) this.data = data; }
}

const DOMAIN = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/toeic.js', 'js/domain/exam.js'];
/** Mã của ứng dụng (TA.toeic, TA.exam) nạp vào Node: một bảng Part, một bộ quy ước tên tệp cho cả ứng dụng và công cụ. */
const TA = () => {
  try { return loadDomain(DOMAIN); } catch (e) { if (e instanceof LoaderError) throw new MockError(e.message, { status: 500, code: 'NO_APP' }); throw e; }
};

const LETTERS = ['A', 'B', 'C', 'D'];
const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'gif'];
const SCOPES = {
  full: { scope: 'full', from: 1, to: 200, parts: [1, 2, 3, 4, 5, 6, 7], name: 'cả đề (Listening + Reading)' },
  L: { scope: 'L', from: 1, to: 100, parts: [1, 2, 3, 4], name: 'Listening (câu 1–100)' },
  R: { scope: 'R', from: 101, to: 200, parts: [5, 6, 7], name: 'Reading (câu 101–200)' },
};
const EXAM_RULES = { listeningBack: false, readingReview: true, pauseAudio: false };
const KEY_SOURCE = 'tai-lieu';

const extOf = (p) => path.extname(String(p)).slice(1).toLowerCase();
const relTo = (root, p) => path.relative(root, p).split(path.sep).join('/');
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const pad = (s, n) => (String(s).length >= n ? String(s) : String(s) + ' '.repeat(n - String(s).length));

/** "1–3, 7, 9–10" từ danh sách số. */
export function ranges(list) {
  const nums = [...new Set(list.map(Number))].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
    i = j + 1;
  }
  return out.join(', ');
}

/**
 * Phần thi của lệnh: full | L | R | mini (không phân biệt hoa thường; "listening", "reading", "1-7" cũng nhận). mini là mẫu mini test
 * (TA.exam.MINI: dải câu và số phút phần Đọc), đổi được bằng --cau, --doc-phut.
 */
export function parseScope(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s || s === 'full' || s === 'all' || s === '1-7' || s === 'l+r') return 'full';
  if (s === 'l' || s === 'listening') return 'L';
  if (s === 'r' || s === 'reading') return 'R';
  if (s === 'mini' || s === 'mini-test') return 'mini';
  throw new MockError(`--parts phải là full (cả đề), L (Listening, câu 1–100), R (Reading, câu 101–200) hoặc mini (mini test 100 câu: Nghe 50, Đọc 50); nhận "${v}". Đề có cấu trúc khác: --cau <dải số câu của đề gốc>`);
}

/** Số phút phần Đọc (--doc-phut): số nguyên 1–180 (schema: exam.timing.reading); không có thì undefined. */
export function parseDocPhut(v) {
  if (v == null || (typeof v === 'string' && !v.trim())) return undefined;
  const s = String(v).trim();
  if (!/^\d{1,3}$/.test(s) || Number(s) < 1 || Number(s) > 180) throw new MockError(`--doc-phut phải là số phút nguyên từ 1 đến 180 (thời gian phần Đọc); nhận "${s}"`);
  return Number(s);
}

// ---------- Tệp: ranh giới đọc, chép như attach ----------
const TMP = () => realPath(os.tmpdir());

/**
 * Tệp nguồn trong dự án hoặc thư mục tạm thì đọc được; ngoài đó cần ngoaiDuAn (người học đưa đúng đường dẫn đó). du-lieu/ là dữ liệu
 * học của người học (agent không đọc, không ghi): cũng chỉ đọc khi người học nói rõ, tức là có ngoaiDuAn.
 */
export function inputAllowed(abs, { root = ROOT, ngoaiDuAn = false } = {}) {
  if (ngoaiDuAn) return true;
  const r = realPath(abs);
  const proj = realPath(root);
  if (isInside(r, path.join(proj, 'du-lieu'))) return false;
  return isInside(r, proj) || isInside(r, TMP());
}
/** Lời từ chối đọc tệp (ngoài dự án, hoặc trong du-lieu/). */
const outsideMsg = (p) => `${p} nằm ngoài dự án (hoặc trong du-lieu/, dữ liệu học của người học). Chỉ đọc tệp người học đã đưa đúng đường dẫn; khi đó thêm --ngoai-du-an.`;

function sha1FileSync(file) {
  const h = crypto.createHash('sha1');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(1024 * 1024);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

/**
 * Chép một tệp vào tai-lieu/<id>/ đúng như `attach`: tên ASCII (slugFile); đã có tệp giống hệt (cùng cỡ, cùng sha1) thì dùng lại;
 * tên đã có tệp khác thì thêm -2, -3…, không ghi đè. Trả về { url, name, copied }; `made` ghi lại tệp mới để hoàn tác khi lỗi.
 * `shown`: tên gốc của người học (nếu khác tên tệp trên đĩa: hộp thư thêm -2 khi trùng tên) thì chép theo tên gốc, cùng tên mà xếp tệp
 * theo tên đã dùng; thiếu đuôi thì giữ đuôi của tệp thật.
 */
function copyAsset(root, id, abs, made, shown = '') {
  const dir = path.join(root, 'tai-lieu', id);
  const assets = path.join(root, 'tai-lieu');
  if (!isInside(path.resolve(dir), path.resolve(assets)) || path.resolve(dir) === path.resolve(assets)) throw new MockError(`thư mục đích ${dir} nằm ngoài tai-lieu/`);
  fs.mkdirSync(dir, { recursive: true });
  const size = fs.statSync(abs).size;
  const want = slugFile(shown && extOf(shown) ? shown : path.basename(abs));
  let name = null;
  let h = '';
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isFile() || fs.statSync(path.join(dir, d.name)).size !== size) continue;
    h ||= sha1FileSync(abs);
    if (sha1FileSync(path.join(dir, d.name)) === h) { name = d.name; break; }
  }
  const copied = name == null;
  if (copied) {
    const ext = path.extname(want), base = want.slice(0, want.length - ext.length);
    name = want;
    for (let k = 2; fs.existsSync(path.join(dir, name)); k++) name = `${base}-${k}${ext}`;
    fs.copyFileSync(abs, path.join(dir, name), fs.constants.COPYFILE_EXCL);
    made.push(path.join(dir, name));
  }
  return { url: `tai-lieu/${id}/${name}`, name, copied };
}

// ---------- Khoá, câu hỏi khung ----------
/**
 * Câu khung: { id, no, part, choices } (Part 2 có 3 lựa chọn, còn lại 4). Số câu theo phần thi (full 1–200, L 1–100, R 101–200),
 * hoặc đúng danh sách `nos` (--cau, mini test: số câu của đề gốc; Part suy từ số câu).
 */
function skeleton(scope, nos = null) {
  const T = TA().toeic;
  const list = nos || Array.from({ length: SCOPES[scope].to - SCOPES[scope].from + 1 }, (_, i) => SCOPES[scope].from + i);
  return list.map((no) => {
    const part = T.partOfNo(no);
    return { id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer: null };
  });
}

/** Chữ khoá → { keys, warnings } hoặc ném MockError (khoá có lỗi thì không tạo gì). */
function readKey(text) {
  if (text == null || !String(text).trim()) return { keys: [], warnings: [] };
  const r = parseAnswerKey(String(text));
  if (r.errors.length) throw new MockError(`khoá đáp án có lỗi, không tạo gì:\n  ${r.errors.slice(0, 10).join('\n  ')}`);
  if (!r.keys.length) throw new MockError('không đọc được cặp "số câu + đáp án" nào từ khoá (vd. "101 A", "1-6: CBADAC", "131: B")');
  return { keys: r.keys, warnings: r.warnings };
}

/** Phạm vi Part của một tập câu → phạm vi bài: một Part, hoặc L, R, mix, full. */
function scopeOfQuestions(qs, T) {
  const parts = new Set(qs.map((q) => String(q.part || T.partOfNo(q.no))));
  if (parts.size === 1) return [...parts][0];
  if ([...parts].every((p) => Number(p) <= 4)) return 'L';
  if ([...parts].every((p) => Number(p) >= 5)) return 'R';
  return qs.length >= 150 ? 'full' : 'mix';
}

// ---------- Dựng đề ----------
const normSource = (f) => (typeof f === 'string' ? { path: f, name: path.basename(f) } : { path: f.path, name: f.name || path.basename(f.path) });

/**
 * Kiểm tra một tệp đầu vào có thật, đúng loại, được phép đọc; trả về { abs, name, size }. within: thư mục mà tệp phải nằm trong (máy chủ
 * đặt content/_inbox/ cho mọi tệp của trang Tạo đề thi thử, kể cả tệp mà cột audio, image của bảng đề trỏ tới).
 */
function checkFile(root, f, kind, { ngoaiDuAn, within = '' }) {
  const src = normSource(f);
  const abs = path.isAbsolute(src.path) ? src.path : path.resolve(root, src.path);
  // within trước hết: tệp ngoài hộp thư thì không cho biết có tồn tại hay không (đường dẫn trong ô của bảng đề do người ngoài soạn)
  if (within && !isInside(realPath(abs), realPath(within))) throw new MockError(`"${src.path}" nằm ngoài hộp thư content/_inbox/: chỉ nhận tệp đã gửi vào hộp thư`, { code: 'OUTSIDE' });
  let st;
  try { st = fs.statSync(abs); } catch { throw new MockError(`không có tệp "${src.path}"`); }
  if (!st.isFile()) throw new MockError(`"${src.path}" không phải tệp`);
  if (!inputAllowed(abs, { root, ngoaiDuAn })) throw new MockError(outsideMsg(src.path), { code: 'OUTSIDE' });
  const ext = extOf(src.name) || extOf(abs);
  if (kind === 'audio' && !AUDIO_EXT.includes(ext)) throw new MockError(`tệp nghe "${src.name}" đuôi .${ext || '?'} trình duyệt có thể không phát được; dùng ${AUDIO_EXT.map((x) => `.${x}`).join(', ')} (nên MP3)`);
  if (kind === 'image' && !IMAGE_EXT.includes(ext)) throw new MockError(`ảnh "${src.name}" đuôi .${ext || '?'}: dùng ${IMAGE_EXT.map((x) => `.${x}`).join(', ')}`);
  if (kind === 'pdf') {
    const head = Buffer.alloc(5);
    const fd = fs.openSync(abs, 'r');
    try { fs.readSync(fd, head, 0, 5, 0); } finally { fs.closeSync(fd); }
    if (ext !== 'pdf' || head.toString('latin1') !== '%PDF-') throw new MockError(`"${src.name}" không phải tệp PDF (đề in phải là .pdf; ảnh trang đề đưa bằng ảnh)`);
  }
  return { abs, name: src.name, size: st.size };
}

/**
 * Dựng đề: kiểm tra mọi đầu vào TRƯỚC (lỗi thì không tạo gì), rồi chép tệp, rồi ghi session.json cuối cùng. dryRun: chỉ tính kế hoạch.
 * Câu khung 1–200 (full), 1–100 (L), 101–200 (R); opts.questions (từ importMock) thay cho câu khung. Xem đầu tệp về hình dạng kết quả.
 */
export function createMock(opts = {}) {
  const root = path.resolve(opts.root || ROOT);
  const ngoaiDuAn = !!opts.ngoaiDuAn;
  const T = TA().toeic;
  const X = TA().exam;
  const sessionsDir = path.join(root, 'content', 'sessions');
  const warnings = [...(opts.warnings || [])];

  // 1. Thông tin chung
  const date = String(opts.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !realDate(date)) throw new MockError(`ngày "${date}" phải dạng YYYY-MM-DD và có thật`);
  const title = String(opts.title ?? '').normalize('NFC').trim();
  if (title.length < 3 || title.length > 120) throw new MockError('tên đề cần 3–120 ký tự');
  const time = opts.time == null || opts.time === '' ? '' : String(opts.time);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new MockError(`giờ phải dạng HH:MM (24 giờ), vd. 19:00; nhận "${time}"`);
  const source = opts.source == null ? '' : String(opts.source).normalize('NFC').trim();
  if (source.length > 200) throw new MockError('nguồn tối đa 200 ký tự');
  const imported = Array.isArray(opts.questions) ? opts.questions : null;
  const partsText = opts.parts == null ? '' : String(opts.parts).trim();
  const scopeKey = imported && !partsText ? null : parseScope(opts.parts);
  // Dải câu: --cau, hoặc mẫu mini test (--parts mini). Số câu theo đề gốc 200 câu; Part suy từ số câu, không đoán
  const cauText = opts.cau == null ? '' : String(opts.cau).trim();
  if (imported && (cauText || scopeKey === 'mini')) throw new MockError('mock import lấy số câu từ cột no của bảng: không dùng --cau hay --parts mini (của mock new)');
  if (cauText && partsText && scopeKey !== 'mini') throw new MockError(`chọn một: --parts ${partsText} hoặc --cau (--parts mini kèm --cau thì --cau thay dải câu của mẫu mini)`);
  let cauNos = null, cauRenumbered = false;
  if (cauText || scopeKey === 'mini') {
    const pc = X.parseCau(cauText || X.MINI.cau);
    if (!pc.ok) throw new MockError(`--cau: ${pc.error}`);
    cauNos = [...pc.nos];
    cauRenumbered = !!cauText && pc.renumbered;
  }
  const docPhut = parseDocPhut(opts.docPhut);

  // 2. Tệp đầu vào: có thật, đúng loại, được phép đọc
  const within = opts.inputWithin ? String(opts.inputWithin) : '';
  const audio = (opts.audio || []).map((f) => checkFile(root, f, 'audio', { ngoaiDuAn, within }));
  const pdf = opts.pdf ? checkFile(root, opts.pdf, 'pdf', { ngoaiDuAn, within }) : null;
  const images = (opts.images || []).map((f) => checkFile(root, f, 'image', { ngoaiDuAn, within }));
  const keyFile = opts.keyFile ? checkFile(root, opts.keyFile, 'key', { ngoaiDuAn, within }) : null;

  // 3. Câu hỏi
  let questions, passages = [], cues = [], scope = scopeKey;
  const fromImport = new Map(); // số câu → cột audio, image của bảng (tệp cần chép)
  if (imported) {
    ({ questions, passages, cues, scope } = buildImported(imported, { scope: scopeKey, T, warnings, root, base: opts.importDir || root, ngoaiDuAn, within, fromImport }));
  } else if (cauNos) {
    questions = skeleton(null, cauNos);
    scope = scopeOfQuestions(questions, T);
    // Đề đánh số lại từ 1 (số câu của mini test trung tâm tự đánh): số 1…N đều rơi vào Part 1–4 theo đề gốc. Không đoán Part: nói rõ
    if (cauRenumbered) {
      warnings.push(`dải câu ${ranges(cauNos)} đều thuộc Part 1–4 (phần nghe) theo số của đề gốc 200 câu. Đề đánh số lại từ 1 (có cả phần đọc) thì Part không đoán được từ số câu: dùng --cau theo số của đề gốc (phần đọc bắt đầu ở câu 101), hoặc mock import với cột part (docs/agent/de-thi.md)`);
    }
  } else questions = skeleton(scopeKey);
  const allowedNos = new Set(questions.map((q) => q.no));
  const nListen = questions.filter((q) => Number(q.part) <= 4).length;
  const nRead = questions.length - nListen;
  const hasListening = nListen > 0;
  if (docPhut != null && !nRead) throw new MockError('đề không có câu đọc (Part 5–7): bỏ --doc-phut (số phút chỉ áp dụng cho phần Đọc)');

  // 4. Tệp nghe: xếp theo tên
  const arrange = X.arrangeAudio(audio.map((a) => ({ name: a.name })));
  if (arrange.layout === 'error') throw new MockError(arrange.errors.join('; '));
  if (audio.length && !hasListening) throw new MockError(`đề (${SCOPES[scope] ? SCOPES[scope].name : cauNos ? `câu ${ranges(cauNos)}` : scope}) không có câu nghe: bỏ --audio`);
  if (fromImport.size && audio.length) throw new MockError('chọn một: tệp nghe theo cột audio của bảng, hoặc --audio; không dùng cả hai');
  const layout = arrange.layout;
  if (layout === 'clips') {
    for (const it of arrange.items) {
      if (it.kind === 'question' && !allowedNos.has(it.no)) throw new MockError(`tệp "${it.name}" là của câu ${it.no} mà đề không có câu ${it.no}`);
      if (it.kind === 'passage') for (let n = it.from; n <= it.to; n++) if (!allowedNos.has(n)) throw new MockError(`tệp "${it.name}" là của đoạn ${it.from}–${it.to} mà đề không có câu ${n}`);
    }
  }
  if (!audio.length && hasListening && !fromImport.size) warnings.push('chưa có tệp nghe: người học dùng đĩa, băng của mình và bấm Next trên phòng thi');
  if (layout === 'single' && audio[0]) {
    // Băng thi thật 100 câu nghe khoảng 45 phút: đề ít câu nghe hơn (mini test) thì ngưỡng giảm theo tỉ lệ
    const sec = mediaDuration(audio[0].abs);
    if (sec != null && nListen > 0 && sec < (20 * 60 * nListen) / 100) {
      warnings.push(`tệp nghe chỉ dài ${Math.round(sec / 60)} phút (băng ${nListen === 100 ? 'thi thật' : `của ${nListen} câu nghe`} khoảng ${Math.max(1, Math.round((45 * nListen) / 100))} phút): kiểm tra có đúng tệp cả phần nghe không`);
    }
  }

  // 5. Ảnh: theo số câu, hoặc một ảnh đề
  const imgArr = X.arrangeImages(images.map((a) => ({ name: a.name })));
  let paperImage = null;
  const unnumbered = imgArr.items.map((it, k) => ({ it, f: images[k] })).filter((x) => !x.it.kind);
  if (unnumbered.length) {
    if (pdf) throw new MockError(`ảnh không gắn với câu nào: ${unnumbered.map((x) => `"${x.f.name}"`).join(', ')}. Đã có PDF đề; ảnh của câu phải đặt tên theo số câu (1.jpg, q3.png, part1-05.png, p3-32-34.png)`);
    if (unnumbered.length > 1 || imgArr.items.some((it) => it.kind)) {
      throw new MockError(`ảnh không gắn với câu nào: ${unnumbered.map((x) => `"${x.f.name}"`).join(', ')}. Ảnh của câu đặt tên theo số câu (1.jpg, q3.png, part1-05.png, p3-32-34.png); chỉ một ảnh duy nhất và không có tên theo câu thì là ảnh đề`);
    }
    paperImage = unnumbered[0].f;
  }
  for (const it of imgArr.items) {
    if (it.kind === 'question' && !allowedNos.has(it.no)) throw new MockError(`ảnh "${it.name}" là của câu ${it.no} mà đề không có câu ${it.no}`);
    if (it.kind === 'passage') for (let n = it.from; n <= it.to; n++) if (!allowedNos.has(n)) throw new MockError(`ảnh "${it.name}" là của đoạn ${it.from}–${it.to} mà đề không có câu ${n}`);
  }

  // 6. Khoá đáp án (trước khi tạo gì)
  const key = readKey(opts.key);
  warnings.push(...key.warnings);

  // 7. Buổi học đích
  let session = null, sessionId, created = true, conflict = null;
  const asId = (raw) => String(raw || '').replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (opts.sessionId) {
    sessionId = asId(opts.sessionId);
    if (!isSessionId(sessionId)) throw new MockError(`mã buổi "${opts.sessionId}" không hợp lệ: dùng tên thư mục trong content/sessions/ (dạng YYYY-MM-DD-slug)`);
    const file = path.join(sessionsDir, sessionId, 'session.json');
    if (!fs.existsSync(file)) throw new MockError(`không có buổi "${sessionId}" (thiếu content/sessions/${sessionId}/session.json); xem các buổi: npm run list`);
    try { session = readJSON(file); } catch (e) { throw new MockError(`session.json của ${sessionId} không đọc được: ${e.message}`); }
    if (!session || typeof session !== 'object' || Array.isArray(session)) throw new MockError(`session.json của ${sessionId} phải là một đối tượng`);
    if (session.exercises !== undefined && !Array.isArray(session.exercises)) throw new MockError(`"exercises" của ${sessionId} phải là mảng`);
    created = false;
  } else {
    let slug = typeof opts.slug === 'string' && opts.slug ? slugify(opts.slug) : slugify(title);
    if (slug.startsWith('de-thi-')) slug = slug.slice(7);
    if (!slug || slug === 'de-thi' || slug === 'buoi-hoc') slug = 'thu';
    sessionId = `${date}-de-thi-${slug}`.slice(0, 80).replace(/-+$/, '');
    const same = loadAll(sessionsDir).filter((e) => (e.json && typeof e.json.date === 'string' ? e.json.date : e.id.slice(0, 10)) === date);
    if (fs.existsSync(path.join(sessionsDir, sessionId)) || same.length) {
      const ids = [...new Set([...same.map((e) => e.id), ...(fs.existsSync(path.join(sessionsDir, sessionId)) ? [sessionId] : [])])];
      const msg = `đã có buổi ngày ${date}: ${ids.map((i) => `content/sessions/${i}`).join(', ')}. Thêm đề vào buổi đó bằng --session ${ids[0]} thay vì tạo buổi mới.`;
      // Xem trước (dryRun) không ghi gì nên vẫn tính tiếp, kèm `conflict` để trang chọn buổi; tạo thật thì dừng
      if (!opts.dryRun) throw new MockError(msg, { status: 409, code: 'EXISTS', data: { sessions: ids } });
      conflict = { sessions: ids, message: msg };
    }
  }
  const taken = new Set(((session && session.exercises) || []).map((x) => x && x.id));
  let exerciseId = `de-thi-${slugify(title).replace(/^de-thi-/, '') || 'thu'}`.slice(0, 49).replace(/-+$/, '');
  if (exerciseId === 'de-thi-buoi-hoc') exerciseId = 'de-thi-thu';
  for (let k = 2; taken.has(exerciseId); k++) exerciseId = `${exerciseId.slice(0, 46).replace(/-+$/, '')}-${k}`;

  // 8. Dựng bài (chép tệp ở đây: lỗi sau đó thì hoàn tác)
  const made = [];
  const dryUrl = (f) => `tai-lieu/${sessionId}/${slugFile(f.name && extOf(f.name) ? f.name : path.basename(f.abs))}`;
  const urlOf = (f) => (opts.dryRun ? { url: dryUrl(f), name: path.posix.basename(dryUrl(f)), copied: null } : copyAsset(root, sessionId, f.abs, made, f.name));
  const createdDir = created && !opts.dryRun;
  const files = [];
  try {
    const put = (f, role, { resource = false, label = f.name } = {}) => {
      const r = urlOf(f);
      files.push({ role, name: f.name, url: r.url, copied: r.copied, resource, label });
      return r.url;
    };
    const exam = { layout: 'cbt' };
    // Âm thanh
    let listening = null;
    if (layout === 'single') {
      listening = { audio: put(audio[0], 'audio') };
    } else if (layout === 'tapes') {
      listening = { tapes: arrange.items.map((it, k) => ({ part: it.part, audio: put(audio[k], 'audio') })).sort((a, b) => Number(a.part) - Number(b.part)) };
    } else if (layout === 'clips') {
      for (const [k, it] of arrange.items.entries()) {
        const url = put(audio[k], 'audio');
        if (it.kind === 'question') questions.find((q) => q.no === it.no).audio = url;
        else if (it.kind === 'passage') {
          const pid = `p${it.part}-${it.from}-${it.to}`;
          passages.push({ id: pid, audio: url });
          for (let n = it.from; n <= it.to; n++) questions.find((q) => q.no === n).passage = pid;
        } else if (it.kind === 'directions') passages.push({ id: `directions-${it.part}`, audio: url });
      }
    }
    // Mốc câu (cột start của bảng): một tệp liền thì cues chung, băng theo Part thì cues của từng băng
    if (cues.length) {
      const sorted = [...cues].sort((a, b) => a.no - b.no);
      const partOf = (no) => String(questions.find((q) => q.no === no).part);
      // Mốc tăng dần theo số câu: trong cả tệp liền, hoặc trong từng băng (mỗi băng theo Part tính giây từ 0)
      const inOrder = (list, where) => {
        for (let i = 1; i < list.length; i++) {
          if (!(list[i].start > list[i - 1].start)) throw new MockError(`mốc start phải tăng dần theo số câu${where}: câu ${list[i].no} (${list[i].start} s) không sau câu ${list[i - 1].no} (${list[i - 1].start} s)`);
        }
      };
      if (layout === 'single') {
        inOrder(sorted, '');
        listening.cues = sorted.map(({ no, start }) => ({ no, start }));
      } else if (layout === 'tapes') {
        for (const t of listening.tapes) {
          const mine = sorted.filter((c) => partOf(c.no) === t.part);
          inOrder(mine, ` trong băng Part ${t.part}`);
          if (mine.length) t.cues = mine.map(({ no, start }) => ({ no, start }));
        }
        if (sorted.some((c) => !listening.tapes.some((t) => partOf(c.no) === t.part))) warnings.push('một số mốc start thuộc Part không có băng: bị bỏ');
      } else warnings.push('cột start bị bỏ: chỉ dùng được với một tệp nghe liền mạch hoặc băng theo Part (--audio)');
    }
    if (listening) exam.listening = listening;
    // Thời gian phần Đọc: --doc-phut; mẫu mini test 35 phút; ít hơn 100 câu đọc thì theo tỉ lệ (75 phút cho 100 câu); còn lại 75 phút
    let readingMinutes = 75, readingSource = 'mac-dinh';
    if (docPhut != null) { readingMinutes = docPhut; readingSource = 'doc-phut'; }
    else if (scopeKey === 'mini' && nRead > 0) { readingMinutes = X.MINI.docPhut; readingSource = 'mau-mini'; }
    else if (nRead > 0 && nRead < 100) { readingMinutes = Math.max(1, Math.ceil((75 * nRead) / 100)); readingSource = 'ti-le'; }
    exam.timing = { reading: readingMinutes };
    exam.rules = { ...EXAM_RULES };
    // Đề in
    let paper = '';
    if (pdf) paper = put(pdf, 'pdf', { resource: true });
    else if (paperImage) paper = put(paperImage, 'image', { resource: true, label: paperImage.name });
    if (paper) exam.paper = paper;
    // Ảnh theo câu, đoạn
    for (const [k, it] of imgArr.items.entries()) {
      if (!it.kind) continue;
      const f = images[k];
      const url = put(f, 'image', { resource: true, label: `Ảnh ${it.kind === 'question' ? `câu ${it.no}` : `đoạn ${it.from}–${it.to}`} (${f.name})` });
      if (it.kind === 'question') questions.find((q) => q.no === it.no).image = url;
      else {
        const pid = `p${it.part}-${it.from}-${it.to}`;
        let p = passages.find((x) => x.id === pid);
        if (!p) { p = { id: pid }; passages.push(p); for (let n = it.from; n <= it.to; n++) questions.find((q) => q.no === n).passage = pid; }
        p.image = url;
      }
    }
    // Tệp của cột audio, image trong bảng (đường dẫn tương đối theo thư mục của tệp bảng)
    for (const [no, cols] of fromImport) {
      const q = questions.find((x) => x.no === no);
      for (const col of ['audio', 'image']) {
        if (!cols[col]) continue;
        if (/^https?:\/\//i.test(cols[col].value)) { q[col] = cols[col].value; continue; }
        q[col] = put(cols[col].file, col, { resource: col === 'image', label: `Ảnh câu ${no} (${cols[col].file.name})` });
      }
    }
    // Đoạn nghe dùng chung: các câu liền nhau của Part 3–4 trong bảng cùng một tệp audio → một đoạn
    mergeSharedAudio(questions, passages);
    // Tệp khoá (chép để giữ nguồn, không liên kết trong resources: lộ đáp án trước khi làm bài)
    if (keyFile) put(keyFile, 'key', { resource: false });

    // Câu hỏi: gắn đáp án từ khoá (applyAnswers: kiểm tra chữ cái theo số lựa chọn, báo xung đột với đáp án có sẵn)
    let exercise = {
      id: exerciseId, title, kind: 'mock', scope, instructions: instructionsFor({ hasListening, hasReading: nRead > 0, minutes: readingMinutes, layout, paper: !!paper, imported: !!imported }),
      exam, ...(passages.length ? { passages: passages.map(orderPassage) } : {}), questions: questions.map(orderQuestion),
    };
    let missing = exercise.questions.filter((q) => q.answer == null).map((q) => q.no);
    if (key.keys.length) {
      const res = applyAnswers(exercise, key.keys, { source: KEY_SOURCE });
      if (res.errors.length) throw new MockError(`khoá đáp án không khớp với đề:\n  ${res.errors.slice(0, 10).join('\n  ')}${res.errors.some((e) => /--by-position/.test(e)) ? '\n  (Với mock new: tạo đề không kèm khoá rồi chạy: node tools/content.mjs answers <session-id> <exercise-id> <tệp-khoá> --by-position)' : ''}`);
      if (res.conflicts.length) throw new MockError(`khoá khác đáp án đã ghi trong bảng: ${res.conflicts.join(', ')}; sửa một bên rồi chạy lại`);
      // Đề có số câu của đề gốc (mini test, --cau) mà khoá đánh số 1…N đủ N câu: theo số câu đề gốc hay theo thứ tự trong đề? Không đoán
      // (đoán sai là đáp án nằm nhầm câu, mà người học tin khoá hơn tin mình)
      const keyNos = new Set(key.keys.map((k) => k.no));
      if (cauNos && res.mode === 'no' && keyNos.size === cauNos.length && [...keyNos].every((n) => n >= 1 && n <= cauNos.length) && cauNos.some((n, i) => n !== i + 1)) {
        throw new MockError(`khoá có đúng ${cauNos.length} câu đánh số 1–${cauNos.length}, mà câu của đề là ${ranges(cauNos)} (số của đề gốc): không đoán được khoá theo số của đề gốc hay theo thứ tự câu trong đề. Ghi khoá theo số câu của đề (vd. "${cauNos[0]} A … ${cauNos[cauNos.length - 1]} B"), hoặc tạo đề không kèm khoá rồi chạy: node tools/content.mjs answers <session-id> <exercise-id> <tệp-khoá> --by-position`);
      }
      exercise = res.exercise;
      if (res.mode === 'position') warnings.push(`khoá đánh số theo thứ tự câu trong đề (1 = câu đầu tiên): ${res.positionMap.slice(0, 4).join(', ')}…; đối chiếu với khoá gốc`);
      if (res.unmatched.length) warnings.push(`khoá có câu không thuộc đề, đã bỏ qua: ${ranges(res.unmatched)}`);
      missing = res.missing.map(Number);
    }
    const answered = exercise.questions.length - missing.length;
    if (missing.length) warnings.push(`thiếu đáp án ${missing.length} câu (${ranges(missing)}): điền bằng lệnh answers khi có khoá; không tự đoán`);
    if (!hasPaperOrText(exercise) && !warnings.some((w) => /không có đề in/.test(w))) {
      warnings.push('không có đề in (PDF, ảnh đề): đề nằm trong sách hoặc tệp của người học, màn thi chỉ có phiếu trả lời');
    }
    const orphans = orphanNos(exercise);
    if (orphans.length && opts.rejectOrphans) {
      // Trang Tạo đề thi thử (máy chủ): không để lại buổi mà validate sẽ báo lỗi (làm cả npm run build trượt); người học thêm PDF, tệp nghe hoặc chữ đề rồi thử lại
      throw new MockError(`đề này chưa nạp được: câu ${ranges(orphans)} chưa có chữ, âm thanh hay ảnh và đề không có PDF. Thêm PDF đề in hoặc tệp nghe ở bước chọn tệp, hoặc điền chữ đề (cột prompt, A–D của bảng) rồi thử lại`);
    }
    if (orphans.length) {
      warnings.push(`câu ${ranges(orphans)} chưa có chữ, âm thanh hay ảnh và đề không có PDF: validate sẽ báo lỗi cho tới khi điền chữ (mock fill, cột prompt), thêm tệp nghe (--audio) hoặc đề in (--pdf)`);
    }

    // 9. Ghi
    const base = relTo(root, path.join(sessionsDir, sessionId));
    const resources = files.filter((f) => f.resource).map((f) => ({ label: f.label, url: f.url }));
    if (!opts.dryRun) {
      const dir = path.join(sessionsDir, sessionId);
      if (created) {
        fs.mkdirSync(dir, { recursive: true });
        session = sessionTemplate({ date, title, parts: SCOPES[scope] ? SCOPES[scope].parts : [...new Set(exercise.questions.map((q) => Number(q.part)))].sort((a, b) => a - b), time });
        if (source) session.source = source;
        session.resources = resources;
        session.exercises = [exercise];
        writeJSON(path.join(dir, 'session.json'), session);
        fs.writeFileSync(path.join(dir, 'lesson.md'), '<!-- Nội dung bài học (Markdown). Để trống nếu buổi chỉ có bài tập. -->\n', 'utf8');
      } else {
        // Đọc lại ngay trước khi ghi: người khác có thể vừa sửa tệp
        const fresh = readJSON(path.join(dir, 'session.json'));
        fresh.exercises = [...(fresh.exercises || [])];
        if (fresh.exercises.some((x) => x && x.id === exerciseId)) throw new MockError(`bài "${exerciseId}" vừa được thêm vào ${sessionId}; chạy lại`);
        fresh.exercises.push(exercise);
        fresh.resources = [...(fresh.resources || [])];
        for (const r of resources) if (!fresh.resources.some((x) => x && x.url === r.url)) fresh.resources.push(r);
        const add = SCOPES[scope] ? SCOPES[scope].parts : [...new Set(exercise.questions.map((q) => Number(q.part)))];
        if (add.length && Array.isArray(fresh.parts)) fresh.parts = [...new Set([...fresh.parts, ...add])].sort((a, b) => a - b);
        if (source && !String(fresh.source || '').includes(source)) fresh.source = fresh.source ? `${fresh.source}; ${source}` : source;
        writeJSON(path.join(dir, 'session.json'), fresh);
      }
    }
    if (conflict) warnings.push(`${conflict.message[0].toUpperCase()}${conflict.message.slice(1)} (tạo thật sẽ bị từ chối)`);
    const count = exercise.questions.length;
    // plain(): T.PARTS thuộc vùng nhớ vm của bộ nạp, nên mảng sinh ra từ nó khác nguyên mẫu với mảng của Node
    const partRows = plain(T.PARTS.map((p) => {
      const qs = exercise.questions.filter((q) => String(q.part) === String(p.id));
      return qs.length ? { part: p.id, name: p.name, from: qs[0].no, to: qs[qs.length - 1].no, count: qs.length, answered: qs.filter((q) => q.answer != null).length, nos: qs.map((q) => q.no) } : null;
    }).filter(Boolean));
    return {
      sessionId, exerciseId, folder: base, created, dryRun: !!opts.dryRun, count, answered, missing, warnings, layout, scope,
      hasListening, hasReading: nRead > 0, readingMinutes, readingSource, ...(cauNos ? { cau: ranges(cauNos), preset: scopeKey === 'mini' ? 'mini' : '' } : {}),
      files: files.map(({ role, name, url, copied }) => ({ role, name, url, copied })), partRows,
      paper: exam.paper || '', title, date, exercise: plain(exercise),
      conflict, answers: Object.fromEntries(exercise.questions.filter((q) => q.answer != null).map((q) => [q.no, q.answer])),
    };
  } catch (e) {
    // Hoàn tác: tệp mới chép và thư mục buổi vừa tạo (session.json được ghi cuối cùng nên chưa có gì trỏ tới chúng)
    for (const f of made) { try { fs.rmSync(f, { force: true }); } catch { /* bỏ qua */ } }
    if (createdDir) {
      for (const d of [path.join(sessionsDir, sessionId), path.join(root, 'tai-lieu', sessionId)]) {
        try { if (fs.existsSync(d) && !fs.readdirSync(d).length) fs.rmdirSync(d); } catch { /* bỏ qua */ }
      }
      try { fs.rmSync(path.join(sessionsDir, sessionId), { recursive: true, force: true }); } catch { /* bỏ qua */ }
    }
    throw e;
  }
}

const hasPaperOrText = (ex) => !!(ex.exam && ex.exam.paper) || ex.questions.some((q) => q.prompt || q.options);

/**
 * Số câu mà validator sẽ báo "cần ít nhất một trong: prompt, audio, image, passage": câu trống trong đề không có PDF, không phải
 * đề nằm trong sách (mọi câu trống), và không phải câu nghe Part 1–2 của đề có băng (exam.listening). Cùng quy tắc với checkExam.
 */
function orphanNos(ex) {
  const qs = ex.questions || [];
  const bare = (q) => !q.prompt && !q.audio && !q.image && !q.passage;
  if ((ex.exam && ex.exam.paper) || (qs.length > 0 && qs.every((q) => bare(q) && !Array.isArray(q.options)))) return [];
  const heard = (q) => !!(ex.exam && ex.exam.listening) && ['1', '2'].includes(String(q.part));
  return qs.filter((q) => bare(q) && !heard(q)).map((q) => q.no);
}

/** Mô tả cách làm bài (hiện ở màn giới thiệu): chỉ nói đúng điều màn thi làm, không thêm kiến thức ngoài tài liệu. */
function instructionsFor({ hasListening, hasReading, minutes, layout, paper, imported }) {
  const bits = [];
  if (!imported) bits.push(paper ? 'Đề in hiện bên trái (PDF hoặc ảnh), chọn đáp án trên phiếu bên phải.' : 'Đề nằm trong sách hoặc tệp của bạn: chọn đáp án trên phiếu.');
  if (hasListening && layout !== 'none') bits.push(layout === 'clips' ? 'Phần nghe phát từng câu, nghỉ 5–8 giây như băng thật.' : 'Phần nghe phát **một lần liền mạch**, không dừng, không quay lại câu trước.');
  if (hasReading) bits.push(`Phần đọc ${minutes} phút, có màn xem lại trước khi nộp.`);
  return bits.join(' ');
}

/** Thứ tự khoá dễ đọc của một câu (id, no, part, chữ đề, lựa chọn, âm thanh, ảnh, đáp án…). */
function orderQuestion(q) {
  const first = ['id', 'no', 'part', 'passage', 'prompt', 'options', 'choices', 'audio', 'image', 'answer', 'answerSource', 'explain', 'transcript'];
  const out = {};
  for (const k of first) if (q[k] !== undefined && !(k === 'answer' && q[k] === undefined)) out[k] = q[k];
  for (const k of Object.keys(q)) if (!(k in out) && q[k] !== undefined) out[k] = q[k];
  if (out.answer === undefined && 'answer' in q) out.answer = q.answer;
  return out;
}
const orderPassage = (p) => {
  const out = { id: p.id };
  for (const k of ['title', 'text', 'audio', 'image']) if (p[k] !== undefined) out[k] = p[k];
  return out;
};

/** Các câu Part 3–4 liền nhau dùng cùng một tệp audio (cột audio của bảng) thành một đoạn nghe thay vì phát lại nhiều lần. */
function mergeSharedAudio(questions, passages) {
  const sorted = [...questions].filter((q) => q.audio && ['3', '4'].includes(String(q.part)) && !q.passage).sort((a, b) => a.no - b.no);
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].audio === sorted[i].audio && sorted[j + 1].no === sorted[j].no + 1) j++;
    if (j > i) {
      const pid = `p${sorted[i].part}-${sorted[i].no}-${sorted[j].no}`;
      passages.push({ id: pid, audio: sorted[i].audio });
      for (let k = i; k <= j; k++) { sorted[k].passage = pid; delete sorted[k].audio; }
    }
    i = j + 1;
  }
}

// ---------- Từ bảng, Aiken, GIFT → câu hỏi ----------
/**
 * Câu đọc từ tệp nhập → câu của bài: id q<số câu>, part theo cột part hoặc số câu, choices/options (Part 1–2 không có options: lời
 * đọc (A)–(D) vào transcript), đáp án chỉ từ tệp (answerSource "tai-lieu"), đoạn văn Part 5–7 từ cột passage (các câu cùng chữ dùng chung).
 */
function buildImported(list, { scope, T, warnings, root, base, ngoaiDuAn, within = '', fromImport }) {
  const questions = [], passages = [], cues = [];
  const nos = new Set();
  const psg = new Map();
  const sorted = [...list].sort((a, b) => a.no - b.no);
  for (const r of sorted) {
    if (nos.has(r.no)) throw new MockError(`câu ${r.no} bị lặp trong tệp nhập`);
    nos.add(r.no);
    const part = String(r.part || T.partOfNo(r.no) || '');
    if (!/^[1-7]$/.test(part)) throw new MockError(`câu ${r.no}: không xác định được Part (ghi cột part 1–7)`);
    const q = { id: `q${r.no}`, no: r.no, part };
    const listening = Number(part) <= 4;
    const spoken = part === '1' || part === '2';
    const hasOptions = Array.isArray(r.options) && r.options.length;
    if (hasOptions && spoken) {
      q.choices = r.options.length;
      q.transcript = r.transcript || r.options.map((o, i) => `(${LETTERS[i]}) ${o}`).join('\n');
      warnings.push(`câu ${r.no} (Part ${part}): lời đọc (A)–(D) đặt vào transcript, không dùng options (chữ hiện ra trước khi nghe)`);
    } else if (hasOptions) q.options = r.options;
    else q.choices = part === '2' ? 3 : 4;
    if (r.prompt) {
      if (spoken) warnings.push(`câu ${r.no} (Part ${part}): prompt bị bỏ (chữ hiện ra trước khi nghe)`);
      else q.prompt = r.prompt;
    }
    if (r.transcript && !q.transcript) q.transcript = r.transcript;
    if (r.passage) {
      if (listening) {
        if (!q.transcript) q.transcript = r.passage;
        warnings.push(`câu ${r.no} (Part ${part}): cột passage của câu nghe được đặt vào transcript (lời thoại chỉ hiện sau khi Kiểm tra), không phải đoạn văn`);
      } else {
        let id = psg.get(r.passage);
        if (!id) { id = `p${r.no}`; psg.set(r.passage, id); passages.push({ id, text: r.passage }); }
        q.passage = id;
      }
    }
    if (r.answer) { q.answer = r.answer; q.answerSource = KEY_SOURCE; } else q.answer = null;
    if (r.explain) q.explain = r.explain;
    if (r.answer && LETTERS.indexOf(r.answer) >= (q.options ? q.options.length : q.choices)) throw new MockError(`câu ${r.no}: đáp án ${r.answer} vượt quá số lựa chọn`);
    if (r.start != null) cues.push({ no: r.no, start: r.start });
    const cols = {};
    for (const col of ['audio', 'image']) {
      if (!r[col]) continue;
      if (/^https?:\/\//i.test(r[col])) { cols[col] = { value: r[col] }; continue; }
      cols[col] = { value: r[col], file: checkFile(root, { path: path.isAbsolute(r[col]) ? r[col] : path.resolve(base, r[col]), name: path.basename(r[col]) }, col, { ngoaiDuAn, within }) };
    }
    if (Object.keys(cols).length) fromImport.set(r.no, cols);
    questions.push(q);
  }
  return { questions, passages, cues, scope: scope || scopeOfQuestions(questions, T) };
}

/**
 * Bảng đề (đề 200 câu cũng chỉ vài chục KB): lớn hơn mức này là nhầm tệp (video, sách quét…), không đọc. XLSX là ZIP nên có trần giải nén riêng,
 * thấp hơn trần chung của readZip (tệp Excel của giáo viên): bảng đề nhập từ trang web không cần tới.
 */
export const TABLE_MAX_BYTES = 8 * 1024 * 1024;
const TABLE_ZIP_LIMITS = Object.freeze({ ...ZIP_LIMITS, total: 64 * 1024 * 1024, ratioFrom: 8 * 1024 * 1024 });

/** Đọc tệp nhập (.xlsx, .csv, .tsv, .txt, .md): { format, questions, warnings } hoặc ném MockError. */
export function parseImportFile(file, { root = ROOT, ngoaiDuAn = false, text = null, name = '' } = {}) {
  let src = text;
  let abs = '';
  if (src == null) {
    abs = path.resolve(file);
    let st;
    try { st = fs.statSync(abs); } catch { throw new MockError(`không có tệp "${file}"`); }
    if (!st.isFile()) throw new MockError(`"${file}" không phải tệp`);
    if (!inputAllowed(abs, { root, ngoaiDuAn })) throw new MockError(outsideMsg(file), { code: 'OUTSIDE' });
    if (st.size > TABLE_MAX_BYTES) throw new MockError(`"${path.basename(abs)}" lớn ${Math.round(st.size / 1024 / 1024)} MB, quá mức của một bảng đề (tối đa ${TABLE_MAX_BYTES / 1024 / 1024} MB; đề 200 câu chỉ vài chục KB): có phải nhầm tệp không?`, { status: 413 });
  }
  try {
    if (src == null) {
      const buf = fs.readFileSync(abs);
      const kind = detectKind(buf, abs);
      if (kind === 'xlsx') {
        let book;
        try { book = xlsxToMarkdown(buf, { limits: TABLE_ZIP_LIMITS }); } catch (e) { throw new MockError(`${path.basename(abs)}: ${e.message}`); }
        const sheets = book.sheets.filter((s) => !s.hidden);
        if (!sheets.length) throw new ParseError('tệp Excel không có sheet nào hiện (sheet ẩn có thể là nháp hoặc khoá cũ: không dùng khi chưa hỏi người học)');
        const pick = sheets.find((s) => s.rows.slice(0, 6).some((r) => r.some((c) => c && /^(no|số câu|so cau|stt)$/i.test(c.text.trim())))) || sheets[0];
        const t = parseTable(pick.rows.map((r) => r.map((c) => (c ? c.text : ''))));
        return { format: 'bang-tinh', ...t, sheet: pick.name };
      }
      if (['pdf', 'docx', 'pptx', 'ole', 'zip', 'image', 'audio'].includes(kind)) throw new MockError(`"${path.basename(abs)}" là tệp ${kind}, không phải bảng hay văn bản đề (nhận .xlsx, .csv, .tsv, .txt, .md). PDF, DOCX: dựng khung bằng mock new rồi điền chữ bằng mock fill`);
      src = decodeText(buf);
      if (src == null) throw new MockError(`${path.basename(abs)} có ký tự NUL: bảng mã không phải UTF-8 (hoặc UTF-16 có BOM). Mở tệp rồi lưu lại dạng UTF-8 (Excel: "CSV UTF-8")`);
    }
    return parseImportText(src, name || (abs ? path.basename(abs) : ''));
  } catch (e) {
    if (e instanceof ParseError) throw new MockError(e.message);
    throw e;
  }
}

/** Đọc tệp nhập rồi dựng đề (createMock với questions). Đường dẫn trong cột audio, image tính từ thư mục của tệp nhập. */
export function importMock(file, opts = {}) {
  const root = path.resolve(opts.root || ROOT);
  const imp = parseImportFile(file, { root, ngoaiDuAn: opts.ngoaiDuAn });
  const r = createMock({ ...opts, root, questions: imp.questions, warnings: [...(opts.warnings || []), ...imp.warnings], importDir: path.dirname(path.resolve(file)) });
  return { ...r, format: imp.format, sheet: imp.sheet };
}

// ---------- Buổi, bài đích của fill, audio, cues ----------
/** Buổi và bài của lệnh: { id, jf, ex } hoặc ném MockError (mã buổi sai, không có buổi, không có bài). */
function loadExercise(root, sessionId, exerciseId) {
  const id = String(sessionId || '').replace(/\\/g, '/').replace(/\/+$/, '').replace(/^(?:\.\/)?content\/sessions\//, '');
  if (!isSessionId(id)) throw new MockError(`mã buổi "${sessionId}" không hợp lệ (dạng YYYY-MM-DD-slug)`);
  const jf = path.join(root, 'content', 'sessions', id, 'session.json');
  if (!fs.existsSync(jf)) throw new MockError(`không có buổi "${id}" (thiếu content/sessions/${id}/session.json)`);
  let json;
  try { json = readJSON(jf); } catch (e) { throw new MockError(`session.json của ${id} không đọc được: ${e.message}`); }
  const exercises = Array.isArray(json && json.exercises) ? json.exercises : [];
  const ex = exercises.find((x) => x && x.id === exerciseId);
  if (!ex) throw new MockError(`buổi ${id} không có bài "${exerciseId}"${exercises.length ? `; các bài: ${exercises.map((x) => x && x.id).filter(Boolean).join(', ')}` : ''}`);
  return { id, jf, ex };
}

/** Bài trong session.json vừa đọc lại ngay trước khi ghi (người khác có thể vừa sửa tệp). */
function freshExercise(jf, exerciseId, sessionId) {
  const fresh = readJSON(jf);
  const fk = (fresh.exercises || []).findIndex((x) => x && x.id === exerciseId);
  if (fk < 0) throw new MockError(`bài "${exerciseId}" vừa bị xoá khỏi ${sessionId}`);
  return { fresh, fk, cur: fresh.exercises[fk] };
}

// ---------- Điền chữ đề từ PDF, DOCX, Markdown ----------
const PASSAGE_TEXT_MAX = 8000;    // schema: passages[].text
const TRANSCRIPT_MAX = 4000;      // schema: questions[].transcript
const LOOSE_MAX_BLANKS = 4;       // tệp không có dòng "Questions … refer to": một đoạn Part 6 của đề TOEIC có 4 chỗ trống
const DIALOGUE_MAX_Q = 5;         // một đoạn hội thoại, bài nói Part 3–4 có ba câu hỏi; khối dài hơn nhiều là gõ nhầm số câu
// Tiêu đề khối Part 4 là bài nói một người (talk, announcement, telephone message, broadcast, advertisement, report, tour information, excerpt from
// a meeting, introduction, speech): bản lời thoại có thể không ghi nhãn người nói cho bài nói (chỉ có một người nói). Có "conversation", "and graphic" thì không nhận không nhãn.
const MONOLOGUE_WHAT = /\b(?:talk|announcement|message|broadcast|advertisement|report|information|excerpt|introduction|speech)\b/i;
const NOT_MONOLOGUE_WHAT = /\b(?:conversation|dialogue|discussion|and)\b/i;

/** "câu 7", "câu 131–134". */
const spanText = (a, b) => (a === b ? `câu ${a}` : `câu ${a}–${b}`);

/**
 * Gán đoạn văn Part 6–7 (parsePassagesReport) vào câu của bài; sửa `next` (câu) và `passages` tại chỗ. Chỉ gán khi số câu khớp rõ ràng:
 *  - nhóm theo dòng "Questions A–B refer to the following …": các câu A–B của bài (Part 6 hoặc 7). Part 6 cần chữ có chỗ trống đánh số
 *    "(131) ___" và mọi chỗ trống nằm trong A–B; Part 7 cần có chữ. Nhóm trải qua hai Part, hai nhóm tranh một số câu: không gán.
 *  - tệp không có dòng "Questions …" nào: vùng chữ liền nhau có chỗ trống đánh số của câu Part 6 trong bài, các số liền nhau, tối đa 4.
 * Id đoạn p<Part>-<từ>-<đến> (như đoạn của ảnh p6-131-134.png). Câu đã có `passage` khác, đoạn đã có chữ: giữ, trừ overwrite.
 * → { results: [{ id, nos, status: 'new' | 'update' | 'keep', chars }], assigned: [số câu], skipped: [{ no, why }], notes }
 */
function planPassages(psg, { next, passages, T, overwrite }) {
  const idx = new Map(next.map((q, i) => [q.no, i]));
  const partOf = (no) => String(next[idx.get(no)].part || T.partOfNo(no));
  const reading = (no) => idx.has(no) && ['6', '7'].includes(partOf(no));
  const notes = [], skipped = [], results = [], assigned = [];
  const cands = [];
  for (const g of psg.groups) {
    if (!(g.to >= g.from) || g.to - g.from > 30) continue;
    const nos = Array.from({ length: g.to - g.from + 1 }, (_, i) => g.from + i).filter(reading);
    if (!nos.length) continue; // nhóm của Part 3–4, hoặc câu không có trong bài: không đụng
    const where = `${spanText(g.from, g.to)} (dòng ${g.line})`;
    const parts = [...new Set(nos.map(partOf))];
    if (parts.length > 1) { notes.push(`${where}: nhóm trải qua hai Part (${parts.join(', ')}); không gán đoạn văn`); continue; }
    if (g.splitProblem) { notes.push(`${where}: ${g.splitProblem}; không gán đoạn văn`); continue; }
    if (!g.text) { notes.push(`${where}: dòng "Questions … refer to" không kèm chữ đoạn văn nào; không gán`); continue; }
    if (g.chars > PASSAGE_TEXT_MAX) { notes.push(`${where}: chữ đoạn văn dài ${g.chars} ký tự, schema cho tối đa ${PASSAGE_TEXT_MAX}; không gán (chia tay hoặc dùng exam.paper)`); continue; }
    if (parts[0] === '6') {
      if (!g.blanks.length) { notes.push(`${where}: Part 6 mà chữ của nhóm không có chỗ trống đánh số "(${g.from}) ___"; không chắc đúng đoạn, không gán`); continue; }
      const outside = g.blanks.filter((n) => n < g.from || n > g.to);
      if (outside.length) { notes.push(`${where}: chỗ trống ${ranges(outside)} nằm ngoài khoảng câu của nhóm; không chắc đoạn nào, không gán`); continue; }
      const lost = nos.filter((n) => !g.blanks.includes(n));
      if (lost.length) notes.push(`${where}: không thấy chỗ trống đánh số của câu ${ranges(lost)} trong chữ đoạn (đã gán theo khoảng câu của nhóm); đối chiếu tệp gốc`);
    } else if (!g.parts && /\b(?:and|,)\b/i.test(g.what)) {
      notes.push(`${where}: nhiều văn bản (${g.what}) gộp trong một passage; đánh dấu chỗ tách bằng dòng "### Văn bản 1", "### Văn bản 2" … trong Markdown rồi chạy lại (docs/agent/de-thi.md), hoặc tách tay "### Văn bản 1: …" và --- trong passages[].text (schema)`);
    }
    cands.push({ kind: 'heading', from: g.from, to: g.to, nos, part: parts[0], text: g.text, chars: g.chars, texts: g.parts ? g.parts.length : 0, title: g.what ? g.what[0].toUpperCase() + g.what.slice(1) : '', where });
  }
  for (const r of psg.loose) {
    const nos = r.blanks.filter((n) => reading(n) && partOf(n) === '6');
    if (!nos.length) continue;
    const where = `đoạn có chỗ trống ${ranges(nos)} (dòng ${r.line})`;
    if (r.chars > PASSAGE_TEXT_MAX) { notes.push(`${where}: chữ dài ${r.chars} ký tự, schema cho tối đa ${PASSAGE_TEXT_MAX}; không gán`); continue; }
    if (nos.length > LOOSE_MAX_BLANKS || nos[nos.length - 1] - nos[0] + 1 !== nos.length) {
      notes.push(`${where}: không rõ đoạn gồm những câu nào (tệp không có dòng "Questions ${nos[0]}–${nos[nos.length - 1]} refer to the following …" để tách, và các chỗ trống không phải ≤ ${LOOSE_MAX_BLANKS} số liền nhau); không gán`);
      continue;
    }
    cands.push({ kind: 'blank', from: nos[0], to: nos[nos.length - 1], nos, part: '6', text: r.text, chars: r.chars, title: '', where });
  }
  const claims = new Map();
  for (const c of cands) for (const n of c.nos) claims.set(n, (claims.get(n) || 0) + 1);
  for (const c of cands) {
    const clash = c.nos.filter((n) => claims.get(n) > 1);
    if (clash.length) { notes.push(`${c.where}: câu ${ranges(clash)} cũng thuộc đoạn khác (mơ hồ); không gán`); continue; }
    const id = `p${c.part}-${c.from}${c.to > c.from ? `-${c.to}` : ''}`;
    const had = (n) => next[idx.get(n)].passage;
    const todo = c.nos.filter((n) => !had(n) || (had(n) !== id && overwrite));
    for (const n of c.nos.filter((x) => had(x) && had(x) !== id && !overwrite)) skipped.push({ no: n, why: `đã có đoạn văn "${had(n)}" (giữ nguyên; thay bằng --overwrite khi người học yêu cầu)` });
    const p = passages.find((x) => x.id === id);
    const status = !p ? 'new' : (String(p.text || '').trim() && !overwrite) || String(p.text || '').trim() === c.text.trim() ? 'keep' : 'update';
    if (status === 'keep' && c.texts && String(p.text || '').trim() !== c.text.trim()) {
      notes.push(`${c.where}: đoạn "${id}" đã có chữ khác bản đã tách "### Văn bản k" (giữ nguyên); muốn thay thì chạy lại với --overwrite (chỉ khi người học yêu cầu)`);
    }
    if (status === 'keep' && !todo.length) continue; // đã đủ: chạy lại không đổi gì
    if (status !== 'keep') {
      const merged = orderPassage({ ...(p || {}), id, ...(c.title && !(p && p.title) ? { title: c.title } : {}), text: c.text });
      if (p) passages[passages.indexOf(p)] = merged; else passages.push(merged);
    }
    for (const n of todo) next[idx.get(n)] = orderQuestion({ ...next[idx.get(n)], passage: id });
    assigned.push(...todo);
    results.push({ id, nos: c.nos, status, chars: status === 'keep' ? String(p.text).length : c.chars, ...(c.texts ? { texts: c.texts } : {}) });
  }
  return { results, assigned: [...new Set(assigned)].sort((a, b) => a - b), skipped, notes };
}

/**
 * Gán lời thoại, bài nói Part 3–4 (parseConversation) vào `transcript` của từng câu của khối "Questions 32-34 refer to the following
 * conversation." (mọi câu của khối cùng một chữ, như content/examples/…-nghe-part1-4: transcript chỉ hiện sau khi bấm Kiểm tra; `text` của
 * đoạn nghe để trống vì hiện trước khi trả lời). Sửa `next` (câu) tại chỗ. Chỉ gán khi chắc khối nào là của câu nào:
 *  - mọi số câu của khối có trong bài, cùng một Part (3 hoặc 4), khối không quá DIALOGUE_MAX_Q câu;
 *  - câu đã thuộc một đoạn nghe (passage, vd. p3-32-34 do mock audio tạo) thì đoạn đó phải gồm đúng các câu của khối;
 *  - khối có chữ, chữ mở đầu bằng nhãn người nói (M:, W:, M-Au:, Tom:…), vừa trong TRANSCRIPT_MAX ký tự; riêng bài nói Part 4 (tiêu đề là talk,
 *    announcement, telephone message…, không "and graphic") mà không dòng nào có nhãn thì cả khối là lời một người nói, mỗi đoạn một dòng, kèm ghi chú;
 *  - hai khối không tranh nhau câu nào (khối lặp lại cùng chữ thì giữ bản đầu).
 * Khối không có câu nào của Part 3–4 trong bài (đề chỉ phần đọc, nhóm Part 6–7 do planPassages lo): bỏ qua lặng lẽ. Lỗi, mơ hồ: ghi chú
 * và không gán. Không tạo đoạn mới (schema không có chỗ cho lời thoại trong passage; đoạn nghe chỉ có audio, image): đoạn p<Part>-<từ>-<đến> đã
 * có thì chỉ nối `passage` cho câu chưa có. Câu đã có transcript: giữ, trừ overwrite.
 * → { results: [{ part, from, to, nos, turns, speakers, unlabeled?, chars, last, status: 'new' | 'update' }], assigned: [số câu], skipped: [{ no, why }], notes, read }
 */
function planDialogues(psg, { next, passages, T, overwrite }) {
  const idx = new Map(next.map((q, i) => [q.no, i]));
  const partOf = (no) => String(next[idx.get(no)].part || T.partOfNo(no));
  const notes = [], skipped = [], results = [], assigned = [];
  const cands = [];
  for (const g of psg.groups) {
    if (!(g.to >= g.from) || g.to - g.from > 30) continue;
    const range = Array.from({ length: g.to - g.from + 1 }, (_, i) => g.from + i);
    if (!range.some((n) => idx.has(n) && ['3', '4'].includes(partOf(n)))) continue; // ngoài đề, hoặc nhóm đọc hiểu: không đụng
    const where = `${spanText(g.from, g.to)} (dòng ${g.line})`;
    const out = range.filter((n) => !idx.has(n));
    if (out.length) { notes.push(`${where}: câu ${ranges(out)} không có trong bài (số câu không khớp đề); không gán lời thoại`); continue; }
    const parts = [...new Set(range.map(partOf))];
    if (parts.length > 1 || !['3', '4'].includes(parts[0])) { notes.push(`${where}: nhóm trải qua nhiều Part (${parts.join(', ')}); không gán lời thoại`); continue; }
    if (range.length > DIALOGUE_MAX_Q) { notes.push(`${where}: khối dài ${range.length} câu (một đoạn hội thoại, bài nói thường ba câu); không chắc đúng khối, không gán lời thoại`); continue; }
    const members = (p) => next.filter((q) => q.passage === p).map((q) => q.no);
    const other = range.map((n) => next[idx.get(n)].passage).find((p) => p && (members(p).length !== range.length || members(p).some((m) => !range.includes(m))));
    if (other) { notes.push(`${where}: câu của khối thuộc đoạn nghe "${other}" (câu ${ranges(members(other))}), khác khoảng câu của khối (số câu không khớp đề); không gán lời thoại`); continue; }
    if (!g.text) { notes.push(`${where}: dòng "Questions … refer to" không kèm lời thoại nào (khối thiếu); không gán lời thoại`); continue; }
    // Bài nói Part 4 (talk, announcement…) không ghi nhãn người nói thì nhận là một người nói; hội thoại Part 3 không nhãn thì không (không chắc đoạn nào của ai)
    const monologue = parts[0] === '4' && MONOLOGUE_WHAT.test(g.what) && !NOT_MONOLOGUE_WHAT.test(g.what);
    const conv = parseConversation(g.text, { monologue });
    if (!conv.labeled && !conv.monologue) { notes.push(`${where}: chữ sau dòng "Questions … refer to" không mở đầu bằng nhãn người nói (M:, W:, Man:, M-Au:, tên riêng như Tom:); không chắc là lời thoại (có thể là chữ của đồ hoạ, hoặc tệp không phải bản lời thoại); không gán lời thoại`); continue; }
    const text = conv.lines.join('\n');
    if (text.length > TRANSCRIPT_MAX) { notes.push(`${where}: lời thoại dài ${text.length} ký tự, schema cho tối đa ${TRANSCRIPT_MAX}; không gán lời thoại`); continue; }
    cands.push({ from: g.from, to: g.to, nos: range, part: parts[0], text, turns: conv.turns, speakers: conv.speakers, unlabeled: !!conv.monologue, last: conv.lines[conv.lines.length - 1], line: g.line, what: g.what, where });
  }
  // Khối trùng: cùng khoảng câu mà chữ khác nhau, hoặc khoảng câu chồng nhau → không gán khối nào; cùng khoảng, cùng chữ → giữ bản đầu.
  // Gom theo khoảng câu rồi mới so chồng nhau (số khoảng khác nhau ≤ vài trăm), nên tệp lặp hàng nghìn khối không làm lệnh chậm đi
  const lines = (cs) => cs.slice(0, 5).map((o) => o.line).join(', ') + (cs.length > 5 ? '…' : '');
  const conflict = (c, others, shared) => notes.push(`${c.where}: câu ${ranges(shared)} cũng thuộc khối ở dòng ${lines(others)} (khối trùng, chữ khác nhau hoặc khoảng câu lệch); không gán lời thoại`);
  const byRange = new Map();
  for (const c of cands) {
    const k = `${c.from}-${c.to}`;
    if (!byRange.has(k)) byRange.set(k, []);
    byRange.get(k).push(c);
  }
  const unique = [];
  for (const list of byRange.values()) {
    if (list.some((c) => c.text !== list[0].text)) { for (const c of list) conflict(c, list.slice(0, 6).filter((o) => o !== c), c.nos); continue; }
    for (const c of list.slice(1)) notes.push(`${c.where}: lặp lại khối ở dòng ${list[0].line} (cùng chữ); giữ bản đầu`);
    unique.push(list[0]);
  }
  const claims = new Map();
  for (const c of unique) for (const n of c.nos) claims.set(n, [...(claims.get(n) || []), c]);
  const graphics = [], unlabeled = [];
  for (const c of unique) {
    const rivals = [...new Set(c.nos.flatMap((n) => claims.get(n)))].filter((o) => o !== c);
    if (rivals.length) { conflict(c, rivals, c.nos.filter((n) => rivals.some((o) => o.nos.includes(n)))); continue; }
    const todo = [];
    for (const n of c.nos) {
      if (String(next[idx.get(n)].transcript || '').trim() && !overwrite) skipped.push({ no: n, why: 'đã có lời thoại (transcript; giữ nguyên, thay bằng --overwrite khi người học yêu cầu)' });
      else todo.push(n);
    }
    if (!todo.length) continue;
    const pid = `p${c.part}-${c.from}-${c.to}`;
    const linked = passages.some((p) => p && p.id === pid);
    const status = todo.some((n) => String(next[idx.get(n)].transcript || '').trim()) ? 'update' : 'new';
    for (const n of todo) {
      const q = next[idx.get(n)];
      next[idx.get(n)] = orderQuestion({ ...q, ...(linked && !q.passage ? { passage: pid } : {}), transcript: c.text });
    }
    assigned.push(...todo);
    // last: đuôi lượt cuối, chỗ chữ lạ của trang in (tiêu đề trang, số track, chữ của đồ hoạ) dễ bị nối vào: để người, trợ lý liếc qua
    results.push({ part: c.part, from: c.from, to: c.to, nos: todo, turns: c.turns, speakers: c.speakers, ...(c.unlabeled ? { unlabeled: true } : {}), chars: c.text.length, last: c.last.length > 90 ? `…${c.last.slice(-89)}` : c.last, status });
    if (/\band\b/i.test(c.what)) graphics.push(`${spanText(c.from, c.to)} (${c.what})`);
    if (c.unlabeled) unlabeled.push(`${spanText(c.from, c.to)} (${c.what})`);
  }
  if (graphics.length) notes.push(`${graphics.join('; ')}: khối kèm đồ hoạ; lời thoại lấy từ các lượt có nhãn người nói, kiểm tra không lẫn chữ của đồ hoạ (nếu bản chữ có kèm)`);
  if (unlabeled.length) notes.push(`${unlabeled.join('; ')}: bài nói không có nhãn người nói; nhận cả khối là lời của một người nói (mỗi đoạn một dòng, chữ giữ nguyên); đối chiếu tệp gốc, nhất là đuôi của đoạn cuối: chữ lạ của trang in (số track, tiêu đề trang) dễ bị nối vào`);
  if (cands.length) {
    const left = next.filter((q) => q.no != null && ['3', '4'].includes(String(q.part || T.partOfNo(q.no))) && !String(q.transcript || '').trim()).map((q) => q.no);
    if (left.length) notes.push(`Part 3–4: câu ${ranges(left)} chưa có lời thoại (chữ đưa vào không có khối "Questions … refer to the following …" của các câu đó, hoặc khối bị bỏ ở trên)`);
  }
  return { results, assigned: [...new Set(assigned)].sort((a, b) => a - b), skipped, notes, read: cands.length };
}

/** Lời đọc của câu Part 1–2 từ khối đề: đề (Part 2: câu hỏi) rồi (A)–(D) mỗi lựa chọn một dòng, như content/examples/…-nghe-part1-4. */
const transcriptOf = (b) => [b.prompt, ...b.options.map((o, i) => `(${LETTERS[i]}) ${o}`)].filter(Boolean).join('\n');

/** exercise với `passages` ngay trước `questions` (đúng thứ tự khoá của createMock); đã có thì thay tại chỗ. */
function withPassages(ex, passages) {
  if (Array.isArray(ex.passages)) return { ...ex, passages };
  const out = {};
  for (const [k, v] of Object.entries(ex)) { if (k === 'questions') out.passages = passages; out[k] = v; }
  if (!('passages' in out)) out.passages = passages;
  return out;
}

/**
 * Điền chữ cho câu khung từ chữ của đề (parseQuestionBlocks, parsePassagesReport):
 *  - Part 3–7: prompt, options từ khối "101. … (A) … (B) … (C) … (D) …".
 *  - Part 1–2 (chữ hiện ra trước khi nghe, không điền prompt/options): `transcript` từ khối có (A)–(D) sau số câu (lời đọc trong phần
 *    Transcript, Script, Lời thoại của tài liệu), nếu số câu và số lựa chọn khớp; số câu xuất hiện hai lần với chữ khác nhau thì không điền.
 *  - Part 3–4: `transcript` của từng câu trong khối "Questions 32-34 refer to the following conversation." từ bản lời thoại (các lượt nói
 *    M:, W:, M-Au:, Tom:…, mỗi lượt một dòng), theo planDialogues; số câu không khớp đề, khối trùng, khối thiếu thì ghi chú và không gán.
 *    Bài nói Part 4 ("…the following talk / announcement / telephone message / broadcast / advertisement / report / tour information / excerpt
 *    from a meeting / introduction / speech.") không ghi nhãn người nói thì nhận là một người nói (mỗi đoạn một dòng); hội thoại Part 3 không nhãn thì không.
 *  - Part 6–7: `passages[]` (chữ đoạn văn, giữ nguyên chữ kể cả chỗ trống "(131) ___") và `passage` của câu, theo planPassages. Đoạn kép,
 *    đoạn ba Part 7: các tiêu đề "### Văn bản 1", "### Văn bản 2" trong khối giữ các văn bản tách biệt trong một passage (đúng quy ước schema).
 * Không ghi đè chữ đã có (prompt, options, transcript, passage) trừ khi overwrite, không bao giờ đụng đáp án. Đọc lại session.json
 * ngay trước khi ghi.
 * → { filled: [số câu có prompt/options mới], transcribed: [số câu Part 1–2 có transcript mới], scripted: [số câu Part 3–4 có lời thoại mới],
 *     dialogues: [{ part, from, to, nos, turns, speakers, unlabeled? (bài nói không nhãn), chars, last (đuôi lượt cuối), status }], passages: [{ id, nos, status, chars, texts? }],
 *     assigned: [số câu có passage mới], skipped: [{ no, why }], notes, unmatched: [số câu của khối không có trong bài], dryRun,
 *     blocks: khối câu hỏi và khối lời thoại đọc được }
 */
export function fillMock({ root = ROOT, sessionId, exerciseId, text, file, overwrite = false, dryRun = false, ngoaiDuAn = false }) {
  root = path.resolve(root);
  const T = TA().toeic;
  const { id, jf, ex } = loadExercise(root, sessionId, exerciseId);
  let src = text;
  const notes = [];
  if (src == null) {
    const abs = path.resolve(file || '');
    let st;
    try { st = fs.statSync(abs); } catch { throw new MockError(`không có tệp "${file}"`); }
    if (!st.isFile()) throw new MockError(`"${file}" không phải tệp`);
    if (!inputAllowed(abs, { root, ngoaiDuAn })) throw new MockError(outsideMsg(file), { code: 'OUTSIDE' });
    const buf = fs.readFileSync(abs);
    const kind = detectKind(buf, abs);
    if (kind === 'text') src = decodeText(buf);
    else if (['pdf', 'docx', 'xlsx', 'pptx'].includes(kind)) {
      try { src = extractFile(abs, { root, cache: true, shownPath: relTo(root, abs) }).ex.markdown; } catch (e) {
        throw new MockError(`không đọc được ${path.basename(abs)}: ${e.message}`, { code: e.code || '' });
      }
      notes.push(`đã đọc ${path.basename(abs)} bằng read (kiểm tra cờ ▲ của lệnh: node tools/content.mjs read …)`);
    } else throw new MockError(`chưa đọc được định dạng ${path.extname(abs) || kind} của ${path.basename(abs)} (nhận .md, .txt, .docx, .pdf có chữ, .xlsx; PDF scan: render rồi chép nguyên văn vào .tmp/)`);
    if (src == null) throw new MockError(`${path.basename(abs)} có ký tự NUL: không phải UTF-8`);
  }
  const rep = parseQuestionBlocksReport(src);
  const psg = parsePassagesReport(src);
  notes.push(...rep.notes);
  const byNo = new Map((ex.questions || []).map((q, i) => [q.no, i]));
  const filled = [], transcribed = [], skipped = [], unmatched = [];
  const next = (ex.questions || []).slice();
  const differ = new Map(rep.duplicates.filter((d) => !d.same).map((d) => [d.no, d.line]));
  for (const b of rep.blocks) {
    const i = byNo.get(b.no);
    if (i == null) { unmatched.push(b.no); continue; }
    const q = next[i];
    const part = String(q.part || T.partOfNo(q.no));
    if (part === '1' || part === '2') {
      // Chữ hiện ra trước khi nghe nên không thành prompt, options: khối (A)–(D) của Part 1–2 là lời đọc (transcript)
      if (String(q.transcript || '').trim() && !overwrite) { skipped.push({ no: b.no, why: 'đã có lời đọc (transcript; giữ nguyên, thay bằng --overwrite khi người học yêu cầu)' }); continue; }
      if (differ.has(b.no)) { skipped.push({ no: b.no, why: `số câu xuất hiện hai lần với chữ khác nhau (dòng ${b.line} và ${differ.get(b.no)}): không chọn, đối chiếu tệp gốc` }); continue; }
      const want = part === '2' ? 3 : 4;
      if (b.options.length !== want || (q.choices && q.choices !== want) || (Array.isArray(q.options) && q.options.length !== want)) { skipped.push({ no: b.no, why: `số lựa chọn không khớp Part ${part} (${b.options.length}, cần ${want})` }); continue; }
      const transcript = transcriptOf(b);
      if (transcript.length > TRANSCRIPT_MAX) { skipped.push({ no: b.no, why: `lời đọc dài ${transcript.length} ký tự, schema cho tối đa ${TRANSCRIPT_MAX}` }); continue; }
      next[i] = orderQuestion({ ...q, transcript });
      transcribed.push(b.no);
      continue;
    }
    const has = !!q.prompt || Array.isArray(q.options);
    if (has && !overwrite) { skipped.push({ no: b.no, why: 'đã có chữ (giữ nguyên; thay bằng --overwrite khi người học yêu cầu)' }); continue; }
    if (b.options.length < 3 || b.options.length > 4) { skipped.push({ no: b.no, why: 'số lựa chọn lạ' }); continue; }
    if (q.answer && LETTERS.indexOf(q.answer) >= b.options.length) { skipped.push({ no: b.no, why: `đáp án ${q.answer} vượt quá ${b.options.length} lựa chọn` }); continue; }
    next[i] = orderQuestion({ ...q, prompt: b.prompt || undefined, options: b.options, choices: undefined }); // có options thì bỏ choices
    filled.push(b.no);
  }
  for (const s of rep.skipped) skipped.push({ no: s.no, why: `khối bị bỏ: ${s.why} (dòng ${s.line})` });
  const nextPassages = (Array.isArray(ex.passages) ? ex.passages : []).map((p) => ({ ...p }));
  const pl = planPassages(psg, { next, passages: nextPassages, T, overwrite });
  const dl = planDialogues(psg, { next, passages: nextPassages, T, overwrite });
  skipped.push(...pl.skipped, ...dl.skipped);
  notes.push(...pl.notes, ...dl.notes);
  const touched = new Set([...filled, ...transcribed, ...pl.assigned, ...dl.assigned]);
  const changedPassages = pl.results.filter((r) => r.status !== 'keep');
  if ((touched.size || changedPassages.length) && !dryRun) {
    const { fresh, fk, cur } = freshExercise(jf, exerciseId, id); // đọc lại: người khác có thể vừa sửa tệp
    const byId = new Map(next.map((q) => [q.id, q]));
    cur.questions = (cur.questions || []).map((q) => (touched.has(q.no) && byId.has(q.id) ? byId.get(q.id) : q));
    let out = cur;
    if (changedPassages.length) {
      const list = (Array.isArray(cur.passages) ? cur.passages : []).slice();
      for (const r of changedPassages) {
        const p = nextPassages.find((x) => x.id === r.id);
        const at = list.findIndex((x) => x && x.id === r.id);
        if (at >= 0) list[at] = p; else list.push(p);
      }
      out = withPassages(cur, list);
    }
    fresh.exercises[fk] = out;
    writeJSON(jf, fresh);
  }
  const paper = !!(ex.exam && ex.exam.paper);
  // Điền một phần chữ đề vào đề không có PDF: còn câu trống thì dựng nội dung báo lỗi cho cả kho (giao diện dán chữ từ chối ghi ca này)
  const breaksBuild = !!(filled.length && !paper && next.some((q) => !q.prompt && !Array.isArray(q.options) && !q.passage && !q.audio && !q.image && !['1', '2'].includes(String(q.part || T.partOfNo(q.no)))));
  if (breaksBuild) {
    notes.push('đề không có exam.paper: câu còn trống (chưa có prompt, options) làm validator báo lỗi cho tới khi điền hết hoặc thêm PDF đề');
  }
  const noPassage = filled.filter((n) => Number(T.partOfNo(n)) >= 6 && !next[byNo.get(n)].passage);
  if (noPassage.length) notes.push(`Part 6–7: chữ đoạn văn (passages) chưa được điền cho câu ${ranges(noPassage)} (mỗi đoạn một passage có chỗ trống "(131) ___"): tệp không có đoạn văn nhận ra được (dòng "Questions 131–134 refer to the following …" kèm chữ, hoặc đoạn có chỗ trống đánh số); làm tay theo mẫu content/examples/…-doc-part6-7, hoặc dùng exam.paper`);
  return { filled, transcribed, scripted: dl.assigned, dialogues: dl.results, passages: pl.results, assigned: pl.assigned, skipped, unmatched, notes, breaksBuild, dryRun, blocks: rep.blocks.length + dl.read };
}

// ---------- Thêm tệp nghe cho đề đã dựng ----------
const listeningOf = (ex) => (ex.exam && ex.exam.listening && typeof ex.exam.listening === 'object' && !Array.isArray(ex.exam.listening) ? ex.exam.listening : null);
const DIRECTIONS_ID = /^(?:directions|huong-dan)-?p?([1-4])$/;
const passageIdOf = (it) => `p${it.part}-${it.from}-${it.to}`;
const LAYOUT_NAME = { single: 'một tệp nghe liền mạch', tapes: 'băng theo Part', clips: 'tệp theo câu, đoạn', none: 'chưa có tệp nghe' };

/** Âm thanh bài đang có: { layout (ưu tiên như TA.exam.listeningPlan: single > tapes > clips), single, tapes: Map(Part → băng), qAudio: Map(câu → url), pAudio: Map(id đoạn → url) }. */
function audioOf(ex) {
  const L = listeningOf(ex);
  const tapes = new Map((L && Array.isArray(L.tapes) ? L.tapes : []).filter((t) => t && /^[1-4]$/.test(String(t.part)) && t.audio).map((t) => [String(t.part), t]));
  const qAudio = new Map((ex.questions || []).filter((q) => q && q.audio).map((q) => [q.no, q.audio]));
  const pAudio = new Map((ex.passages || []).filter((p) => p && p.id && p.audio).map((p) => [p.id, p.audio]));
  const single = L && typeof L.audio === 'string' ? L.audio : '';
  const layout = single ? 'single' : tapes.size ? 'tapes' : qAudio.size || pAudio.size ? 'clips' : 'none';
  return { layout, single, tapes, qAudio, pAudio };
}

/** Những gì tệp mới (đã xếp: arrange) đụng tới tệp nghe bài đang có (have): danh sách lời mô tả, rỗng nếu không đụng gì. */
function audioConflicts(have, arrange) {
  const out = [];
  const name = (u) => `"${u}"`;
  const layout = arrange.layout;
  if (layout === 'single') {
    if (have.layout === 'single') out.push(`bài đã có một tệp nghe liền mạch (${name(have.single)})`);
    else if (have.layout === 'tapes') out.push(`bài đang dùng băng theo Part (${[...have.tapes.keys()].map((p) => `Part ${p}`).join(', ')})`);
    else if (have.layout === 'clips') out.push('bài đang dùng tệp theo câu, đoạn');
  } else if (layout === 'tapes') {
    if (have.layout === 'single') out.push(`bài đã có một tệp nghe liền mạch (${name(have.single)}), không trộn với băng theo Part`);
    else if (have.layout === 'clips') out.push('bài đang dùng tệp theo câu, đoạn, không trộn với băng theo Part');
    for (const it of arrange.items) if (have.tapes.has(it.part)) out.push(`Part ${it.part} đã có băng (${name(have.tapes.get(it.part).audio)})`);
  } else {
    if (have.layout === 'single') out.push(`bài đã có một tệp nghe liền mạch (${name(have.single)}): tệp theo câu, đoạn sẽ không được phát`);
    else if (have.layout === 'tapes') out.push('bài đang dùng băng theo Part: tệp theo câu, đoạn sẽ không được phát');
    for (const it of arrange.items) {
      if (it.kind === 'question' && have.qAudio.has(it.no)) out.push(`câu ${it.no} đã có tệp nghe (${name(have.qAudio.get(it.no))})`);
      if (it.kind === 'passage' && have.pAudio.has(passageIdOf(it))) out.push(`đoạn ${passageIdOf(it)} đã có tệp nghe (${name(have.pAudio.get(passageIdOf(it)))})`);
      if (it.kind === 'directions' && have.pAudio.has(`directions-${it.part}`)) out.push(`hướng dẫn Part ${it.part} đã có tệp nghe (${name(have.pAudio.get(`directions-${it.part}`))})`);
    }
  }
  return out;
}

/** exam với `listening` thay tại chỗ, hoặc chèn sau `layout` (đúng thứ tự khoá của createMock: layout, listening, timing, rules, paper). */
function withListening(exam, listening) {
  const base = exam && typeof exam === 'object' ? exam : {};
  if (listening === null) { const { listening: _gone, ...rest } = base; return rest; }
  if ('listening' in base) return { ...base, listening };
  const out = {};
  let put = false;
  for (const [k, v] of Object.entries(base)) {
    out[k] = v;
    if (k === 'layout') { out.listening = listening; put = true; }
  }
  if (!put) return { listening, ...base };
  return out;
}

/** Kết quả arrangeAudio (đối tượng của vùng nhớ vm) → đối tượng thường. */
const plainArrange = (a) => plain({ layout: a.layout, items: a.items, errors: a.errors });

/**
 * Thêm tệp nghe vào bài đã dựng (mock new --audio làm khi tạo): xếp theo tên như TA.exam.arrangeAudio (một mã với trang Tạo đề thi thử
 * và mock new), chép vào tai-lieu/<id>/ bằng copyAsset (như attach), cập nhật exam.listening (một băng liền, băng theo Part) hoặc
 * audio của câu, đoạn (p3-32-34, directions-N). Một tệp duy nhất: cả phần nghe khi bài chưa có âm thanh (như mock new); khi bài đã
 * có băng theo Part hoặc tệp theo câu thì tên tệp quyết định (part3.mp3, q7.mp3). Bài đã có tệp cho Part, câu, đoạn đó (hoặc khác
 * kiểu phát): từ chối, trừ overwrite. Thay băng thì bỏ mốc `cues` của băng cũ (không còn đúng).
 * → { sessionId, exerciseId, layout, dryRun, files: [{ role, name, url, copied }], changes: [{ kind, ref, url, replaced }], warnings, listening }
 */
export function audioMock({ root = ROOT, sessionId, exerciseId, audio = [], overwrite = false, dryRun = false, ngoaiDuAn = false }) {
  root = path.resolve(root);
  const T = TA();
  const X = T.exam;
  const { id, jf, ex } = loadExercise(root, sessionId, exerciseId);
  if (!audio.length) throw new MockError('cần ít nhất một tệp nghe sau <exercise-id>');
  const files = audio.map((f) => checkFile(root, f, 'audio', { ngoaiDuAn }));
  const questions = Array.isArray(ex.questions) ? ex.questions : [];
  const nos = new Set(questions.map((q) => q && q.no).filter((n) => n != null));
  const partsHere = new Set(questions.filter((q) => q).map((q) => String(q.part || (q.no != null ? T.toeic.partOfNo(q.no) : ex.scope))));
  if (!['1', '2', '3', '4'].some((p) => partsHere.has(p))) throw new MockError(`bài "${exerciseId}" không có câu nghe (Part 1–4): không thêm tệp nghe`);
  const have = audioOf(ex);
  const warnings = [];

  // Xếp theo tên
  let arrange;
  if (files.length === 1 && (have.layout === 'tapes' || have.layout === 'clips')) {
    const k = plain(X.fileKind(files[0].name));
    if (k) arrange = { layout: k.kind === 'tape' ? 'tapes' : 'clips', items: [{ name: files[0].name, ...k }] };
    else if (overwrite) arrange = plainArrange(X.arrangeAudio([{ name: files[0].name }])); // tên tuỳ ý + --overwrite: thay bằng một tệp nghe liền mạch
    else throw new MockError(`không nhận dạng được tên tệp nghe "${files[0].name}"; bài đang dùng ${LAYOUT_NAME[have.layout]}, nên tên tệp phải cho biết Part hoặc câu. Đổi tên theo một trong các mẫu: ${X.AUDIO_NAME_HELP.join('; ')}. Muốn thay toàn bộ bằng một tệp nghe liền mạch (tên tuỳ ý): thêm --overwrite`);
  } else {
    arrange = plainArrange(X.arrangeAudio(files.map((f) => ({ name: f.name }))));
    if (arrange.layout === 'error') throw new MockError(arrange.errors.join('; '));
    const k = arrange.layout === 'single' ? plain(X.fileKind(files[0].name)) : null;
    if (k && have.layout === 'none') {
      warnings.push(`tệp duy nhất "${files[0].name}" có tên của ${k.kind === 'tape' ? `băng Part ${k.part}` : 'một câu, đoạn'} nhưng được coi là cả phần nghe (như mock new); muốn dùng làm băng Part, đưa kèm các băng khác`);
    }
  }
  const layout = arrange.layout;
  for (const it of arrange.items) {
    if (it.kind === 'question' && !nos.has(it.no)) throw new MockError(`tệp "${it.name}" là của câu ${it.no} mà bài không có câu ${it.no}`);
    if (it.kind === 'passage') for (let n = it.from; n <= it.to; n++) if (!nos.has(n)) throw new MockError(`tệp "${it.name}" là của đoạn ${it.from}–${it.to} mà bài không có câu ${n}`);
    if (it.kind === 'tape' && !partsHere.has(it.part)) throw new MockError(`tệp "${it.name}" là băng Part ${it.part} mà bài không có câu Part ${it.part}: băng này sẽ không được phát`);
    if (it.kind === 'directions' && !partsHere.has(it.part)) throw new MockError(`tệp "${it.name}" là hướng dẫn Part ${it.part} mà bài không có câu Part ${it.part}`);
  }

  // Xung đột với tệp nghe đã có
  const refuse = (list) => new MockError(`bài "${exerciseId}" đã có tệp nghe, không ghi đè:\n  - ${list.join('\n  - ')}\n  Chỉ thay khi người học yêu cầu: thêm --overwrite (băng cũ bị bỏ khỏi bài, tệp trong tai-lieu/ giữ nguyên).`, { code: 'EXISTS', data: { conflicts: list } });
  const conflicts = audioConflicts(have, arrange);
  if (conflicts.length && !overwrite) throw refuse(conflicts);

  // Chép tệp (như attach), rồi cập nhật bài
  const made = [];
  const dryUrl = (f) => `tai-lieu/${id}/${slugFile(f.name && extOf(f.name) ? f.name : path.basename(f.abs))}`;
  const put = (f) => (dryRun ? { url: dryUrl(f), name: path.posix.basename(dryUrl(f)), copied: null } : copyAsset(root, id, f.abs, made, f.name));
  try {
    const placed = files.map((f) => ({ f, ...put(f) }));
    const urlOf = (k) => placed[k].url;
    /** Áp lên một bài (bản đang có, hoặc bản đọc lại ngay trước khi ghi); trả về bài mới. */
    const apply = (target) => {
      const L = listeningOf(target);
      if (layout === 'single') return { ...target, exam: withListening(target.exam, { audio: urlOf(0) }) };
      if (layout === 'tapes') {
        const cur = !L || L.audio ? [] : (Array.isArray(L.tapes) ? L.tapes : []).filter((t) => t && /^[1-4]$/.test(String(t.part)));
        const byPart = new Map(cur.map((t) => [String(t.part), t]));
        arrange.items.forEach((it, k) => byPart.set(it.part, { part: it.part, audio: urlOf(k) })); // băng mới: mốc cues của băng cũ bỏ
        return { ...target, exam: withListening(target.exam, { tapes: [...byPart.values()].sort((a, b) => Number(a.part) - Number(b.part)) }) };
      }
      const passages = Array.isArray(target.passages) ? target.passages.map((p) => ({ ...p })) : [];
      const qs = (target.questions || []).map((q) => ({ ...q }));
      arrange.items.forEach((it, k) => {
        const url = urlOf(k);
        if (it.kind === 'question') { qs.find((q) => q.no === it.no).audio = url; return; }
        const pid = it.kind === 'directions' ? `directions-${it.part}` : passageIdOf(it);
        const p = passages.find((x) => x.id === pid);
        if (p) p.audio = url; else passages.push({ id: pid, audio: url });
        if (it.kind === 'passage') for (let n = it.from; n <= it.to; n++) qs.find((q) => q.no === n).passage = pid;
      });
      const out = { ...target, questions: qs.map(orderQuestion) };
      const withP = withPassages(out, passages.map(orderPassage));
      // Tệp theo câu, đoạn không phát khi còn băng liền, băng theo Part: bỏ cái cũ (đã báo ở warnings)
      return L && (L.audio || (Array.isArray(L.tapes) && L.tapes.length)) ? { ...withP, exam: withListening(withP.exam, null) } : withP;
    };
    const changes = arrange.items.map((it, k) => {
      const url = urlOf(k);
      if (layout === 'single') return { kind: 'single', ref: 'cả phần nghe', url, replaced: have.layout !== 'none' };
      if (layout === 'tapes') return { kind: 'tape', ref: `Part ${it.part}`, url, replaced: have.tapes.has(it.part) };
      if (it.kind === 'question') return { kind: 'question', ref: `câu ${it.no}`, url, replaced: have.qAudio.has(it.no) };
      if (it.kind === 'passage') return { kind: 'passage', ref: `đoạn ${passageIdOf(it)}`, url, replaced: have.pAudio.has(passageIdOf(it)) };
      return { kind: 'directions', ref: `hướng dẫn Part ${it.part}`, url, replaced: have.pAudio.has(`directions-${it.part}`) };
    });
    // Điều đáng nói về cái bị thay, cái còn lại mà không phát
    const oldL = listeningOf(ex);
    const hasCues = (o) => !!o && Array.isArray(o.cues) && o.cues.length > 0;
    const lostCues = (have.layout === 'single' && hasCues(oldL))                                                  // tệp liền cũ bị thay hoặc bỏ
      || (have.layout === 'tapes' && (layout === 'tapes' ? arrange.items.some((it) => hasCues(have.tapes.get(it.part))) : [...have.tapes.values()].some(hasCues)));
    if (lostCues) warnings.push('mốc câu (cues) của băng cũ đã bỏ cùng băng (không còn đúng với băng mới): chạy lại node tools/content.mjs mock cues, hoặc nhập mốc theo tài liệu');
    if (conflicts.length && have.layout !== layout && have.layout !== 'none') {
      if (layout === 'clips') warnings.push(`${LAYOUT_NAME[have.layout]} cũ đã bỏ khỏi bài (tệp trong tai-lieu/ giữ nguyên), vì tệp theo câu, đoạn không phát khi còn nó`);
      else if (have.layout === 'clips') warnings.push('bài còn tệp nghe theo câu, đoạn (questions[].audio, passages[].audio): không phát khi đã có băng; xoá tay khỏi session.json nếu không cần');
      else warnings.push(`${LAYOUT_NAME[have.layout]} cũ đã bỏ khỏi bài (tệp trong tai-lieu/ giữ nguyên)`);
    }
    if (layout === 'tapes') {
      const missing = ['1', '2', '3', '4'].filter((p) => partsHere.has(p) && !have.tapes.has(p) && !arrange.items.some((it) => it.part === p));
      if (missing.length && have.layout !== 'single') warnings.push(`chưa có băng cho Part ${missing.join(', ')}: phần nghe sẽ hết trước các câu đó; thêm bằng mock audio`);
    }
    // Ghi
    let after;
    if (dryRun) after = apply(JSON.parse(JSON.stringify(ex)));
    else {
      const { fresh, fk, cur } = freshExercise(jf, exerciseId, id);
      const again = audioConflicts(audioOf(cur), arrange);
      if (again.length && !overwrite) throw refuse(again); // người khác vừa thêm tệp nghe giữa hai lần đọc
      after = apply(cur);
      fresh.exercises[fk] = after;
      writeJSON(jf, fresh);
    }
    return {
      sessionId: id, exerciseId, layout, dryRun: !!dryRun, overwrite: !!overwrite,
      files: placed.map((p) => ({ role: 'audio', name: p.f.name, url: p.url, copied: p.copied })), changes, warnings, listening: plain(listeningOf(after)),
    };
  } catch (e) {
    for (const f of made) { try { fs.rmSync(f, { force: true }); } catch { /* bỏ qua */ } }
    throw e;
  }
}

// ---------- Mốc câu của băng nghe từ khoảng lặng ----------
/** "1:05,3" từ giây. */
const clockOf = (s) => {
  if (!Number.isFinite(s)) return '?';
  const m = Math.floor(s / 60), x = s - m * 60;
  return `${m}:${x < 10 ? '0' : ''}${x.toFixed(1).replace('.', ',')}`;
};
const secText = (s) => String(Math.round(s * 10) / 10).replace('.', ',');

/** Các màn của phần nghe theo Part: [{ part, units: [{ no, count }] }] (một màn: Part 1–2 một câu; Part 3–4 các câu của một đoạn, thường ba). */
function listeningUnits(ex) {
  const items = plain(TA().exam.items(JSON.parse(JSON.stringify(ex)))).filter((x) => x.section === 'listening');
  const out = [];
  for (const p of ['1', '2', '3', '4']) {
    const mine = items.filter((x) => x.part === p);
    if (!mine.length) continue;
    const units = [];
    for (const it of mine) {
      const last = units[units.length - 1];
      if (last && last.screen === it.screen) last.count += 1;
      else units.push({ screen: it.screen, no: it.no, count: 1, hasNo: !!(it.q && it.q.no != null) });
    }
    out.push({ part: p, units });
  }
  return out;
}

const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * Mốc câu (`cues`) từ khoảng lặng cho băng liền (exam.listening.audio) hoặc băng theo Part (tapes[].audio) của một đề; dùng lại giải mã
 * và tách khoảng lặng của lệnh dictation (decodePcm: WAV đọc thẳng, ffmpeg, WinRT trên Windows; TA.dictation.silenceBoundaries).
 * Mỗi băng: tìm khoảng lặng ≥ minSilence (mặc định 1,5 s), đoạn tiếng giữa chúng; số đoạn phải KHỚP CHÍNH XÁC số màn (Part 1–2: một
 * câu; Part 3–4: một đoạn hội thoại, bài nói) hoặc số câu (băng ETS: câu hỏi nằm sau đoạn, mỗi câu cách nhau khoảng lặng), cộng skipIntro
 * đoạn hướng dẫn trước mỗi Part. Lệch thì KHÔNG ghi mốc, trả về cờ và gợi ý ngưỡng. Khớp thì ghi `cues` (câu đầu của mỗi màn, đúng cấu trúc
 * TA.exam.listeningPlan đọc) và `cuesSource: "silence"`. Băng đã có cues: giữ nguyên trừ overwrite.
 * → { sessionId, exerciseId, layout, minSilence, skipIntro, dryRun, targets: [{ key, part, audio, status, … }], written: [key] }
 *   target.status: 'ok' (khớp) | 'mismatch' (lệch số đoạn) | 'exists' (đã có cues) | 'error' (không giải mã được, thiếu tệp)
 */
export function cuesMock({ root = ROOT, sessionId, exerciseId, tape = '', minSilence = MIN_SILENCE, skipIntro = 0, overwrite = false, dryRun = false, decode = decodePcm }) {
  root = path.resolve(root);
  if (!(minSilence >= 0.3 && minSilence <= 30)) throw new MockError(`--min-silence phải từ 0,3 đến 30 giây; nhận ${minSilence}`);
  if (!Number.isInteger(skipIntro) || skipIntro < 0 || skipIntro > 5) throw new MockError(`--skip-intro phải là số nguyên 0–5 (số đoạn tiếng hướng dẫn trước mỗi Part); nhận ${skipIntro}`);
  const { id, jf, ex } = loadExercise(root, sessionId, exerciseId);
  const L = listeningOf(ex);
  const tapes = L && Array.isArray(L.tapes) ? L.tapes.filter((t) => t && /^[1-4]$/.test(String(t.part)) && t.audio).sort((a, b) => Number(a.part) - Number(b.part)) : [];
  if (!L || (!L.audio && !tapes.length)) throw new MockError(`bài "${exerciseId}" chưa có tệp nghe liền mạch (exam.listening.audio) hay băng theo Part (exam.listening.tapes): thêm bằng node tools/content.mjs mock audio ${id} ${exerciseId} <tệp…>`);
  const parts = listeningUnits(ex);
  if (!parts.length) throw new MockError(`bài "${exerciseId}" không có câu nghe (Part 1–4)`);
  if (parts.some((p) => p.units.some((u) => !u.hasNo))) throw new MockError('có câu nghe không có số câu ("no"): mốc câu gắn với số câu của đề');
  const want = String(tape ?? '').trim().replace(/^part\s*/i, '');
  if (want && !/^[1-4]$/.test(want)) throw new MockError(`--tape phải là Part 1–4; nhận "${tape}"`);
  if (want && L.audio) throw new MockError('--tape chỉ dùng với băng theo Part; bài này dùng một tệp nghe liền mạch');
  const targets = [];
  if (L.audio) targets.push({ key: 'all', part: 'Cả phần nghe', ref: L, audio: L.audio, parts });
  else {
    for (const t of tapes) {
      if (want && String(t.part) !== want) continue;
      targets.push({ key: String(t.part), part: `Part ${t.part}`, ref: t, audio: t.audio, parts: parts.filter((p) => p.part === String(t.part)) });
    }
    if (want && !targets.length) throw new MockError(`bài không có băng Part ${want} (các băng: ${tapes.map((t) => `Part ${t.part}`).join(', ') || 'không có'})`);
  }
  const E = loadDomain().dictation;
  const results = [];
  for (const t of targets) {
    const r = { key: t.key, part: t.part, audio: t.audio, status: 'error', hints: [], warnings: [] };
    results.push(r);
    if (!t.parts.length) { r.message = 'bài không có câu của Part này: không có mốc để đặt'; continue; }
    if (Array.isArray(t.ref.cues) && t.ref.cues.length && !overwrite) {
      r.status = 'exists';
      r.message = `đã có ${t.ref.cues.length} mốc (cues${t.ref.cuesSource ? `, nguồn ${t.ref.cuesSource}` : ''}); giữ nguyên, thay bằng --overwrite khi người học yêu cầu`;
      continue;
    }
    const abs = path.resolve(root, ...String(t.audio).split('/'));
    if (!isInside(realPath(abs), realPath(root)) || isInside(realPath(abs), path.join(realPath(root), 'du-lieu'))) { r.message = `${t.audio} nằm ngoài dự án (hoặc trong du-lieu/)`; continue; }
    if (!fs.existsSync(abs)) { r.message = `không có tệp ${t.audio}`; continue; }
    const pcm = decode(abs, { root });
    if (!pcm || !pcm.samples) { r.message = (pcm && pcm.skip) || `không giải mã được ${t.audio}`; continue; }
    const duration = pcm.samples.length / pcm.sampleRate;
    const found = E.silenceBoundaries(pcm.samples, pcm.sampleRate, { minSilence: Math.min(minSilence, 0.4) });
    const threshold = found.threshold;
    const silences = plain(found);
    Object.assign(r, { seconds: Math.round(duration * 10) / 10, via: pcm.via || '', silences: silences.filter((s) => s.dur >= minSilence - 1e-9).length });
    if (threshold == null) { r.message = 'băng gần như im lặng (mức tiếng dưới −60 dBFS) hoặc rỗng: không có gì để tách'; continue; }
    const { segments, dropped } = speechSegments(silences, duration, { minSilence });
    r.segments = segments.length;
    if (dropped) r.warnings.push(`bỏ ${dropped} đoạn tiếng ngắn hơn 0,3 s (tiếng lách cách giữa khoảng lặng)`);
    const m = matchSegments(segments, t.parts, { skip: skipIntro });
    r.expected = m.expected;
    const lens = segments.map((s) => s.end - s.start);
    if (!m.ok) {
      r.status = 'mismatch';
      const units = t.parts.reduce((n, p) => n + p.units.length, 0), qs = t.parts.reduce((n, p) => n + p.units.reduce((k, u) => k + u.count, 0), 0);
      const need = m.expected.unit === m.expected.question ? `${m.expected.unit}` : `${m.expected.unit} (mỗi màn một đoạn) hoặc ${m.expected.question} (mỗi câu một đoạn)`;
      r.message = `tìm thấy ${m.found} đoạn tiếng (khoảng lặng ≥ ${secText(minSilence)} s), cần ${need}; đề có ${units} màn, ${qs} câu${skipIntro ? `; kể ${skipIntro} đoạn hướng dẫn trước mỗi Part` : ''}: lệch, không ghi mốc`;
      for (const s of suggestThresholds(silences, duration, t.parts, { skips: skipIntro ? [skipIntro, 0] : [0, 1], floor: Math.min(minSilence, 0.4) })) {
        r.hints.push(`thử --min-silence ${secText(s.value)}${s.skip !== skipIntro ? ` --skip-intro ${s.skip}` : ''}: ${s.count} đoạn khớp (ngưỡng ${secText(s.from)}–${secText(s.to)} s cho cùng kết quả)`);
      }
      const withIntro = expectedCounts(t.parts, { skip: skipIntro + 1 });
      if (lens.length > 1 && (m.found === withIntro.unit || m.found === withIntro.question) && lens[0] > 2 * medianOf(lens.slice(1))) {
        r.hints.push(`đoạn tiếng đầu dài ${secText(lens[0])} s, dài hơn hẳn các đoạn sau (trung vị ${secText(medianOf(lens.slice(1)))} s): có thể là phần hướng dẫn (Directions); nếu vậy thử --skip-intro ${skipIntro + 1}`);
      }
      if (!r.hints.length) r.hints.push('không có ngưỡng nào cho số đoạn khớp: băng có nhiều đoạn hướng dẫn, nhạc hoặc nhiễu nền; nhập mốc theo bảng thời gian của tài liệu (cột start của mock import) hoặc để người học bấm Next');
      continue;
    }
    r.status = 'ok';
    r.pattern = m.pattern;
    r.cues = finalCues(m.cues);
    if (m.pattern === 'unit') {
      // Đoạn tiếng của một màn dài hoặc ngắn khác hẳn các màn cùng Part (quá 3 lần, hoặc dưới một phần ba trung vị): có thể gộp, tách nhầm
      const odd = [];
      for (const part of new Set(m.cues.map((c) => c.part))) {
        const mine = m.cues.filter((c) => c.part === part);
        const med = medianOf(mine.map((c) => lens[c.seg]));
        for (const c of mine) if (med && (lens[c.seg] > 3 * med || lens[c.seg] < med / 3)) odd.push(c);
      }
      if (odd.length) r.warnings.push(`đoạn tiếng của câu ${odd.slice(0, 6).map((c) => `${c.no} (${secText(lens[c.seg])} s)`).join(', ')}${odd.length > 6 ? ', …' : ''} dài hoặc ngắn khác hẳn các đoạn khác cùng Part: nghe thử các mốc đó`);
    }
    if (skipIntro) r.warnings.push(`bỏ ${skipIntro} đoạn tiếng đầu mỗi Part làm hướng dẫn (--skip-intro ${skipIntro}): nghe thử mốc đầu tiên`);
    r.warnings.push('mốc suy từ khoảng lặng (cuesSource "silence"), chưa ai nghe kiểm: nghe thử vài mốc (đầu, giữa, cuối) trước khi thi thật');
  }
  const ok = results.filter((r) => r.status === 'ok');
  const written = [];
  if (ok.length && !dryRun) {
    const { fresh, cur } = freshExercise(jf, exerciseId, id);
    const FL = listeningOf(cur);
    for (const r of ok) {
      const dest = !FL ? null : r.key === 'all' ? FL : (Array.isArray(FL.tapes) ? FL.tapes.find((x) => x && String(x.part) === r.key) : null);
      if (!dest || dest.audio !== r.audio) { r.status = 'error'; r.message = `${r.audio} vừa được đổi trong session.json; chạy lại`; delete r.cues; continue; }
      dest.cues = r.cues;
      dest.cuesSource = 'silence';
      written.push(r.key);
    }
    if (written.length) writeJSON(jf, fresh);
  }
  return { sessionId: id, exerciseId, layout: L.audio ? 'single' : 'tapes', minSilence, skipIntro, dryRun: !!dryRun, targets: results, written };
}

// ---------- Lệnh ----------
const tty = process.stdout.isTTY;
const color = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = color('31'), yellow = color('33'), green = color('32'), dim = color('2');

export const MOCK_USAGE = `Dùng:
  node tools/content.mjs mock new --date YYYY-MM-DD --title "…" [--audio <tệp…>] [--pdf <tệp>] [--image <tệp…>] [--key <tệp.txt|->] [--parts L|R|full|mini] [--cau <dải số câu>] [--doc-phut <phút>] [--session <id>] [--source "…"] [--time HH:MM] [--dry-run] [--json] [--ngoai-du-an]
  node tools/content.mjs mock import <tệp.xlsx|.csv|.txt> --date YYYY-MM-DD --title "…" [--audio <tệp…>] [--pdf <tệp>] [--key <tệp.txt|->] [--doc-phut <phút>] [--session <id>] [--dry-run] [--ngoai-du-an]
  node tools/content.mjs mock fill <session-id> <exercise-id> <tệp đề .md|.txt|.docx|.pdf|-> [--overwrite] [--dry-run] [--ngoai-du-an]
  node tools/content.mjs mock audio <session-id> <exercise-id> <tệp nghe…> [--overwrite] [--dry-run] [--ngoai-du-an] [--json]
  node tools/content.mjs mock cues <session-id> <exercise-id> [--tape <part>] [--min-silence 1.5] [--skip-intro 0] [--overwrite] [--dry-run] [--json]`;

export const MOCK_HELP = `  mock new --date YYYY-MM-DD --title "…" [--audio <tệp…>] [--pdf <tệp>] [--image <tệp…>] [--key <tệp.txt|->] [--parts L|R|full|mini] [--cau <dải số câu>] [--doc-phut <phút>] [--session <id>] [--source "…"] [--time HH:MM] [--dry-run] [--json] [--ngoai-du-an]
                             dựng đề thi thử làm trên máy (phòng thi #/exam): buổi <ngày>-de-thi-<slug> (hoặc thêm bài vào buổi
                             --session <id>), bài kind mock, 200 câu khung (1–100 với L, 101–200 với R) đúng Part và số lựa chọn,
                             khối exam; chép tệp vào tai-lieu/<id>/. --audio: một tệp = cả phần nghe; part1.mp3, part2.mp3… = băng
                             theo Part; q7.mp3, p3-32-34.mp3 = theo câu, đoạn; directions1.mp3 = băng hướng dẫn (tên lạ hoặc trộn
                             kiểu: dừng, không tạo gì). --pdf: đề in (exam.paper); --image: ảnh theo số câu (1.jpg, q3.png) hoặc
                             một ảnh đề. --key: khoá đáp án (không có thì answer null, không đoán). In cây câu hỏi theo Part và chỗ thiếu đáp án; --json: một dòng JSON thay cho bản in (công cụ MCP đọc); --dry-run: chỉ xem trước
                             Mini test và đề có cấu trúc riêng (mỗi trung tâm một kiểu): --cau dựng đúng những câu đó, số câu THEO ĐỀ GỐC
                             200 câu nên Part suy từ số câu (Part 1 câu 1–6, 2: 7–31, 3: 32–70, 4: 71–100, 5: 101–130, 6: 131–146,
                             7: 147–200; đề đánh số lại từ 1 thì không đoán được Part: ghi số của đề gốc, hoặc dùng mock import với cột part);
                             --doc-phut: số phút phần Đọc (mặc định 75 phút cho 100 câu đọc, còn lại theo tỉ lệ số câu đọc);
                             --parts mini = mẫu mini test --cau 1-4,7-19,32-49,71-85,101-115,131-138,147-173 (Nghe 50, Đọc 50) với phần
                             Đọc 35 phút, cả đề khoảng 60 phút; mẫu mặc định, đổi bằng --cau, --doc-phut. Điểm ước tính quy theo tỉ lệ (đề dưới 100 câu mỗi phần)
      node tools/content.mjs mock new --date 2026-10-12 --title "ETS 2024 Test 1" --audio part1.mp3 part2.mp3 part3.mp3 part4.mp3 --pdf de.pdf --key khoa.txt
      node tools/content.mjs mock new --date 2026-10-12 --title "Mini test tháng 10" --parts mini --pdf de.pdf --key khoa.txt
      node tools/content.mjs mock new --date 2026-10-12 --title "Mini test 3" --cau 1-6,7-16,32-43,71-79,101-120,147-160 --doc-phut 30 --pdf de.pdf
  mock import <tệp.xlsx|.csv|.txt> --date … --title "…" [--audio <tệp…>] [--pdf <tệp>] [--key <tệp.txt|->] [--doc-phut <phút>] [--session <id>] [--dry-run]
                             dựng đề từ bảng theo mẫu cột (no, part, answer, start, end, prompt, A–D, explain, transcript, passage,
                             audio, image; mẫu docs/mau/de-thi.csv), hoặc từ Aiken ("A. … / ANSWER: D", số câu ở đầu dòng đề), GIFT tối thiểu
                             ("::101:: đề { =đúng ~sai }"); lỗi thì không ghi gì; đáp án chỉ lấy từ tệp (cột answer, ANSWER:, dấu =) hoặc --key
      node tools/content.mjs mock import docs/mau/de-thi.csv --date 2026-10-12 --title "Đề tự soạn" --dry-run
  mock fill <session-id> <exercise-id> <tệp đề | -> [--overwrite] [--dry-run] [--ngoai-du-an]
                             điền chữ cho câu khung từ chữ của đề (tệp .md/.txt, hoặc .docx/.pdf/.xlsx đọc như read; "-": đọc stdin).
                             Part 3–7: prompt, options từ khối "101. … (A) … (B) … (C) … (D) …". Part 1–2: lời đọc (transcript) từ khối
                             có (A)–(D) sau số câu (phần Transcript, Script, Lời thoại của tài liệu), chỉ khi số câu và số lựa chọn khớp.
                             Part 3–4: lời thoại (transcript của từng câu) từ bản lời thoại: khối "Questions 32-34 refer to the following
                             conversation." (cũng talk, announcement, … with three speakers, … and graphic) rồi các lượt nói M:, W:, Man:,
                             M-Au:, Tom: (mỗi lượt một dòng, chữ giữ nguyên); số câu không khớp đề, khối trùng, khối thiếu nhãn người nói
                             thì cảnh báo, không gán. Part 6–7: đoạn văn (passages, chữ giữ nguyên kể cả chỗ trống "(131) ___") và passage
                             của câu, tách theo dòng "Questions 147–148 refer to the following …", hoặc theo đoạn có chỗ trống đánh số;
                             đoạn kép, đoạn ba Part 7: đánh dấu "### Văn bản 1", "### Văn bản 2: …" trong khối để giữ các văn bản tách biệt
                             (một passage, ngăn bằng ---); mơ hồ thì cảnh báo, không gán.
                             Chữ đã có giữ nguyên; không bao giờ đụng đáp án; khối thiếu lựa chọn bị bỏ và liệt kê
      node tools/content.mjs mock fill 2026-10-12-de-thi-ets-2024-test-1 de-thi-ets-2024-test-1 .tmp/de.md
      node tools/content.mjs mock fill 2026-10-12-de-thi-ets-2024-test-1 de-thi-ets-2024-test-1 .tmp/loi-thoai.md --dry-run
  mock audio <session-id> <exercise-id> <tệp nghe…> [--overwrite] [--dry-run] [--ngoai-du-an] [--json]
                             thêm tệp nghe cho đề đã dựng, xếp theo tên như mock new (một tệp = cả phần nghe; part1.mp3… = băng theo Part;
                             q7.mp3, p3-32-34.mp3 = theo câu, đoạn; directions1.mp3 = hướng dẫn; bài đã có băng theo Part hoặc tệp theo câu thì
                             một tệp part3.mp3, q7.mp3 cũng nhận theo tên), chép vào tai-lieu/<id>/ như attach, cập nhật exam.listening;
                             Part, câu, đoạn đã có tệp, hoặc khác kiểu phát: từ chối, thay bằng --overwrite (chỉ khi người học yêu cầu)
      node tools/content.mjs mock audio 2026-10-12-de-thi-ets-2024-test-1 de-thi-ets-2024-test-1 content/_inbox/2026-10-12/part3.mp3 content/_inbox/2026-10-12/part4.mp3
  mock cues <session-id> <exercise-id> [--tape <part>] [--min-silence 1.5] [--skip-intro 0] [--overwrite] [--dry-run] [--json]
                             mốc câu (cues) của băng nghe suy từ khoảng lặng (WAV đọc thẳng; tệp khác qua ffmpeg hoặc WinRT của Windows; không
                             giải mã được: báo rõ, mã thoát 1): khoảng lặng ≥ ngưỡng giây (--min-silence) tách câu Part 1–2 và đoạn Part 3–4; số
                             đoạn tiếng phải KHỚP CHÍNH XÁC số câu, đoạn của băng (--skip-intro N: bỏ N đoạn hướng dẫn trước mỗi Part), lệch thì
                             KHÔNG ghi, in cờ và ngưỡng nên thử; khớp thì ghi cues và cuesSource "silence". --tape: chỉ băng Part đó (đặt ngưỡng
                             riêng từng Part); băng đã có cues giữ nguyên trừ --overwrite
      node tools/content.mjs mock cues 2026-10-12-de-thi-ets-2024-test-1 de-thi-ets-2024-test-1 --tape 2 --min-silence 1.5 --dry-run`;

const MOCK_BOOL = new Set(['dry-run', 'ngoai-du-an', 'overwrite', 'json']);
const MOCK_MULTI = new Set(['audio', 'image']);
const MOCK_VALUE = new Set(['date', 'title', 'source', 'time', 'parts', 'cau', 'doc-phut', 'key', 'pdf', 'session', 'slug', 'tape', 'min-silence', 'skip-intro']);

/** Đối số của lệnh mock: cờ lặp --audio a b c (nhận nhiều tệp tới cờ kế tiếp), --cờ=giá trị, cờ bật/tắt. */
export function parseMockArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--') || a.length === 2) { out._.push(a); continue; }
    const eq = a.indexOf('=');
    const k = a.slice(2, eq > 0 ? eq : undefined);
    const inline = eq > 0 ? a.slice(eq + 1) : undefined;
    if (MOCK_BOOL.has(k)) { out.flags[k] = true; continue; }
    if (MOCK_MULTI.has(k)) {
      const vals = inline !== undefined ? [inline] : [];
      if (inline === undefined) while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) vals.push(argv[++i]);
      if (!vals.length) throw new MockError(`--${k} cần ít nhất một tệp`);
      out.flags[k] = [...(out.flags[k] || []), ...vals];
      continue;
    }
    if (MOCK_VALUE.has(k)) {
      const v = inline !== undefined ? inline : argv[i + 1] !== undefined && (argv[i + 1] === '-' || !argv[i + 1].startsWith('--')) ? argv[++i] : undefined;
      if (v === undefined) throw new MockError(`--${k} cần một giá trị`);
      out.flags[k] = v;
      continue;
    }
    throw new MockError(`không hiểu --${k}\n${MOCK_USAGE}`);
  }
  return out;
}

/** Chữ khoá từ --key: tệp chữ (.txt, .md) hoặc stdin ("-"). DOCX, PDF, ảnh bị từ chối (đọc byte nén như chữ từng ghi ra đáp án ngẫu nhiên). */
export function readKeyInput(src, { root, ngoaiDuAn, stdin }) {
  if (src === '-') return { text: stdin ? stdin() : fs.readFileSync(0, 'utf8') };
  const abs = path.resolve(src);
  let st;
  try { st = fs.statSync(abs); } catch { throw new MockError(`không có tệp khoá "${src}"`); }
  if (!st.isFile()) throw new MockError(`${src} không phải tệp`);
  if (!inputAllowed(abs, { root, ngoaiDuAn })) throw new MockError(outsideMsg(src), { code: 'OUTSIDE' });
  const buf = fs.readFileSync(abs);
  const kind = detectKind(buf, abs);
  if (kind !== 'text') throw new MockError(`${src} là tệp ${kind}, không phải tệp chữ. Đọc nó trước (DOCX: node tools/content.mjs read <tệp>; PDF, ảnh: công cụ Read), rồi chỉ truyền các dòng khoá qua stdin (--key -)`);
  const text = decodeText(buf);
  if (text == null) throw new MockError(`${src} có ký tự NUL: bảng mã không phải UTF-8`);
  return { text, abs };
}

/** In kết quả dựng đề: cây câu hỏi theo Part, tệp, chỗ thiếu đáp án, lưu ý, bước tiếp theo. */
export function describeMock(r, { dim: d = dim, yellow: y = yellow, green: g = green } = {}) {
  const L = [];
  const wd = realDate(r.date) ? `${weekday(r.date)} ${r.date}` : r.date;
  L.push(r.dryRun
    ? `Xem trước (chưa ghi gì): ${r.created ? 'buổi mới' : 'thêm bài vào buổi'} ${r.folder}/ · bài "${r.exerciseId}" · ${r.count} câu (${wd})`
    : `${g('✔')} ${r.created ? 'Tạo' : 'Thêm bài vào'} ${r.folder}/ · bài "${r.exerciseId}" · ${r.count} câu (${wd})`);
  const lay = { single: 'một tệp nghe liền mạch', tapes: 'băng theo Part', clips: 'tệp theo câu, đoạn', none: 'chưa có tệp nghe' }[r.layout] || r.layout;
  if (r.hasListening ?? r.scope !== 'R') L.push(`  Phần nghe: ${lay}`);
  if (r.hasReading && r.readingMinutes) {
    const why = { 'doc-phut': '--doc-phut', 'mau-mini': 'mẫu mini test, đổi bằng --doc-phut', 'ti-le': 'theo tỉ lệ 75 phút cho 100 câu đọc, đổi bằng --doc-phut' }[r.readingSource] || '';
    L.push(`  Phần đọc: ${r.readingMinutes} phút${why ? ` (${why})` : ''}`);
  }
  for (const f of r.files) L.push(`    ${f.role === 'audio' ? 'nghe' : f.role === 'pdf' ? 'đề in' : f.role === 'key' ? 'khoá' : 'ảnh'}: ${f.url}${f.copied === null ? d(' (sẽ chép)') : f.copied ? '' : d(' (đã có tệp giống hệt, không chép lại)')}`);
  const w = Math.max(4, ...r.partRows.map((p) => `Part ${p.part} · ${p.name}`.length));
  const span = (p) => (p.nos && p.nos.length !== p.to - p.from + 1 ? ranges(p.nos) : p.from === p.to ? String(p.from) : `${p.from}–${p.to}`); // Part không liền số (--cau): liệt kê dải
  const sw = Math.max(9, ...r.partRows.map((p) => span(p).length));
  L.push(d(`  ${pad('Part', w)} ${pad('câu', sw)} ${pad('số câu', 7)} đáp án`));
  for (const p of r.partRows) L.push(`  ${pad(`Part ${p.part} · ${p.name}`, w)} ${pad(span(p), sw)} ${pad(p.count, 7)} ${p.answered}/${p.count}`);
  L.push(`  Tổng: ${r.count} câu · đáp án ${r.answered}/${r.count}`);
  for (const w of r.warnings) L.push(y(`▲ ${w}`));
  if (!r.dryRun) {
    const tips = [];
    if (r.missing.length) tips.push(`điền đáp án khi có khoá: node tools/content.mjs answers ${r.sessionId} ${r.exerciseId} <tệp-khoá>`);
    if (r.paper || r.layout !== 'none') tips.push(`điền chữ đề (tuỳ chọn): node tools/content.mjs mock fill ${r.sessionId} ${r.exerciseId} <tệp đề>`);
    if (r.layout === 'none' && (r.hasListening ?? r.scope !== 'R')) tips.push(`thêm tệp nghe sau: node tools/content.mjs mock audio ${r.sessionId} ${r.exerciseId} <tệp…>`);
    if (r.layout === 'single' || r.layout === 'tapes') tips.push(`mốc câu tự động (tuỳ chọn): node tools/content.mjs mock cues ${r.sessionId} ${r.exerciseId} --dry-run`);
    tips.push('npm run build; node tools/content.mjs clean khi xong');
    L.push(d(`Tiếp theo: ${tips.join(' · ')}`));
  }
  return L;
}

/** In kết quả mock audio: tệp, thay đổi, cờ, bước tiếp theo. */
export function describeAudio(r, { dim: d = dim, yellow: y = yellow, green: g = green } = {}) {
  const L = [];
  const lay = LAYOUT_NAME[r.layout] || r.layout;
  L.push(r.dryRun
    ? `Xem trước (chưa ghi gì): thêm ${r.files.length} tệp nghe (${lay}) vào bài "${r.exerciseId}" của ${r.sessionId}`
    : `${g('✔')} Thêm ${r.files.length} tệp nghe (${lay}) vào bài "${r.exerciseId}" của ${r.sessionId}`);
  r.changes.forEach((c, k) => {
    const f = r.files[k];
    L.push(`    ${c.ref}: ${c.url}${c.replaced ? y(' (thay tệp cũ)') : ''}${f.copied === null ? d(' (sẽ chép)') : f.copied ? '' : d(' (đã có tệp giống hệt, không chép lại)')}`);
  });
  for (const w of r.warnings) L.push(y(`▲ ${w}`));
  if (!r.dryRun) L.push(d(`Tiếp theo: mốc câu tự động (tuỳ chọn): node tools/content.mjs mock cues ${r.sessionId} ${r.exerciseId} --dry-run · npm run build; node tools/content.mjs clean khi xong`));
  return L;
}

/** In kết quả mock cues: từng băng (ghi hay lệch), mốc, cờ, ngưỡng nên thử. */
export function describeCues(r, { dim: d = dim, yellow: y = yellow, green: g = green, red: rd = red } = {}) {
  const L = [];
  const lay = r.layout === 'single' ? 'một tệp nghe liền mạch' : 'băng theo Part';
  L.push(r.dryRun
    ? `Xem trước (chưa ghi gì): mốc câu của bài "${r.exerciseId}" (${lay}; khoảng lặng ≥ ${secText(r.minSilence)} s${r.skipIntro ? `, bỏ ${r.skipIntro} đoạn hướng dẫn trước mỗi Part` : ''})`
    : `Mốc câu của bài "${r.exerciseId}" (${lay}; khoảng lặng ≥ ${secText(r.minSilence)} s${r.skipIntro ? `, bỏ ${r.skipIntro} đoạn hướng dẫn trước mỗi Part` : ''})`);
  for (const t of r.targets) {
    const head = `${t.part} · ${t.audio}${t.seconds != null ? ` · ${clockOf(t.seconds)}${t.via ? ` (${t.via})` : ''}` : ''}`;
    if (t.status === 'ok') {
      const wrote = r.written.includes(t.key);
      L.push(`${g('✔')} ${head}: ${t.cues.length} mốc từ ${t.segments} đoạn tiếng${t.pattern === 'question' ? ' (mỗi câu một đoạn; mốc của màn là đoạn đầu)' : ''}${r.dryRun ? '' : wrote ? ', đã ghi cues và cuesSource "silence"' : ''}`);
      for (let k = 0; k < t.cues.length; k += 6) L.push(d(`    ${t.cues.slice(k, k + 6).map((c) => `câu ${c.no} ${clockOf(c.start)}`).join(' · ')}`));
    } else if (t.status === 'exists') L.push(`${y('▲')} ${head}: ${t.message}`);
    else if (t.status === 'mismatch') {
      L.push(`${rd('✖')} ${head}: ${t.message}`);
      for (const h of t.hints) L.push(y(`    ▲ ${h}`));
    } else L.push(`${rd('✖')} ${head}: ${t.message}`);
    for (const w of t.warnings || []) L.push(y(`  ▲ ${w}`));
  }
  for (const w of r.warnings || []) L.push(y(`▲ ${w}`));
  if (r.written.length) L.push(d('Tiếp theo: nghe thử vài mốc trong phòng thi (Luyện) · npm run validate · npm run build; node tools/content.mjs clean khi xong'));
  return L;
}

/** node tools/content.mjs mock new | import | fill (argv: sau chữ "mock"). Mã thoát 0 ổn · 1 lỗi. */
export async function cmdMock(argv, io = {}) {
  const out = io.out || ((s) => console.log(s)), err = io.err || ((s) => console.error(s));
  const root = path.resolve(io.root || ROOT);
  try {
    const a = parseMockArgs(argv);
    const sub = a._[0];
    const f = a.flags;
    if (!['new', 'import', 'fill', 'audio', 'cues'].includes(sub)) { err(red(MOCK_USAGE)); return 1; }
    const common = { root, ngoaiDuAn: !!f['ngoai-du-an'], dryRun: !!f['dry-run'] };
    const json = !!f.json; // một dòng JSON thay cho bản in (công cụ MCP đọc)
    if (sub === 'fill') {
      const [, sid, eid, src] = a._;
      if (!sid || !eid || !src || a._.length > 4) { err(red(MOCK_USAGE)); return 1; }
      // "-": chữ của đề qua stdin (công cụ MCP nhip_fill_mock đưa vào đường này)
      const input = src === '-' ? (io.stdin ? io.stdin() : fs.readFileSync(0, 'utf8')) : undefined;
      const r = fillMock({ ...common, sessionId: sid, exerciseId: eid, ...(input !== undefined ? { text: input } : { file: src }), overwrite: !!f.overwrite });
      const did = new Set([...r.filled, ...r.transcribed, ...r.scripted, ...r.assigned]);
      const wrote = did.size > 0 || r.passages.some((p) => p.status !== 'keep');
      if (json) { out(JSON.stringify(r)); return wrote ? 0 : 1; }
      out(r.dryRun ? `Xem trước (chưa ghi gì): điền ${did.size} câu của "${eid}" (${r.blocks} khối đọc được)` : `${wrote ? green('✔') : yellow('▲')} Điền chữ đề cho ${did.size} câu của "${eid}" (${r.blocks} khối đọc được)`);
      if (r.filled.length) out(`  prompt, options: câu ${ranges(r.filled)}`);
      if (r.transcribed.length) out(`  lời đọc (transcript): câu ${ranges(r.transcribed)}`);
      for (const d of r.dialogues) out(`  lời thoại Part ${d.part} (transcript): câu ${ranges(d.nos)} · ${d.unlabeled ? `${d.turns} đoạn, không có nhãn người nói (một người nói)` : `${d.turns} lượt${d.speakers.length > 1 ? `, ${d.speakers.length} người nói` : ''}`} · ${d.chars} ký tự${d.status === 'update' ? ' (thay chữ cũ)' : ''}`);
      for (const p of r.passages) out(`  đoạn văn "${p.id}": câu ${ranges(p.nos)} · ${p.chars} ký tự${p.texts && p.status !== 'keep' ? ` · ${p.texts} văn bản` : ''}${p.status === 'keep' ? ' (đoạn đã có chữ: giữ nguyên, chỉ gắn câu)' : p.status === 'update' ? ' (thay chữ cũ)' : ''}`);
      for (const s of r.skipped.slice(0, 30)) out(yellow(`▲ câu ${s.no}: ${s.why}`));
      if (r.skipped.length > 30) out(yellow(`▲ … và ${r.skipped.length - 30} câu nữa`));
      if (r.unmatched.length) out(yellow(`▲ khối có số câu không có trong bài: ${ranges(r.unmatched)}`));
      for (const n of r.notes) out(yellow(`▲ ${n}`));
      if (!wrote) { err(red('✖ Không điền được câu nào.')); return 1; }
      if (!r.dryRun) out(dim('Tiếp theo: đọc lại session.json trước khi sửa tay; node tools/content.mjs verify <session-id>; npm run build.'));
      return 0;
    }
    if (sub === 'audio') {
      const [, sid, eid, ...files] = a._;
      if (!sid || !eid || !files.length) { err(red(MOCK_USAGE)); return 1; }
      const r = audioMock({ ...common, sessionId: sid, exerciseId: eid, audio: files.map((x) => path.resolve(x)), overwrite: !!f.overwrite });
      if (json) { out(JSON.stringify(r)); return 0; }
      for (const line of describeAudio(r)) out(line);
      return 0;
    }
    if (sub === 'cues') {
      const [, sid, eid] = a._;
      if (!sid || !eid || a._.length > 3) { err(red(MOCK_USAGE)); return 1; }
      const num = (v, name) => {
        const n = Number(String(v).replace(',', '.'));
        if (!String(v).trim() || !Number.isFinite(n)) throw new MockError(`--${name} phải là số; nhận "${v}"`);
        return n;
      };
      const r = cuesMock({
        root, sessionId: sid, exerciseId: eid, tape: f.tape || '', dryRun: common.dryRun, overwrite: !!f.overwrite,
        minSilence: f['min-silence'] !== undefined ? num(f['min-silence'], 'min-silence') : MIN_SILENCE,
        skipIntro: f['skip-intro'] !== undefined ? num(f['skip-intro'], 'skip-intro') : 0,
      });
      const good = r.targets.filter((t) => t.status === 'ok');
      if (json) { out(JSON.stringify(r)); return good.length ? 0 : 1; }
      for (const line of describeCues(r)) out(line);
      if (!good.length) { err(red('✖ Không đặt được mốc nào.')); return 1; }
      return 0;
    }
    if (!f.date || !f.title) { err(red(`Cần --date YYYY-MM-DD và --title "…"\n${MOCK_USAGE}`)); return 1; }
    if (typeof f.date !== 'string' || typeof f.title !== 'string') { err(red('--date và --title cần giá trị')); return 1; }
    let keyText, keyFile;
    if (f.key !== undefined) {
      const k = readKeyInput(f.key, { root, ngoaiDuAn: common.ngoaiDuAn, stdin: io.stdin });
      keyText = k.text;
      keyFile = k.abs;
    }
    const base = {
      ...common, date: f.date, title: f.title, source: f.source, time: f.time, parts: f.parts, cau: f.cau, docPhut: f['doc-phut'], sessionId: f.session, slug: f.slug,
      audio: (f.audio || []).map((x) => path.resolve(x)), pdf: f.pdf ? path.resolve(f.pdf) : null, images: (f.image || []).map((x) => path.resolve(x)),
      key: keyText, keyFile,
    };
    let r;
    if (sub === 'new') {
      if (a._.length > 1) { err(red(`Thừa đối số: ${a._.slice(1).join(' ')}. Nhiều tệp: --audio a.mp3 b.mp3 (các tệp liền sau cờ).`)); return 1; }
      r = createMock(base);
    } else {
      if (a._.length !== 2) { err(red(`Cần đúng một tệp nhập.\n${MOCK_USAGE}`)); return 1; }
      r = importMock(a._[1], base);
      if (!json) out(dim(`Định dạng nhập: ${{ 'bang-tinh': 'bảng theo mẫu cột', aiken: 'Aiken', gift: 'GIFT' }[r.format] || r.format}${r.sheet ? ` (sheet "${r.sheet}")` : ''}`));
    }
    if (json) { const { exercise: _ex, ...rest } = r; out(JSON.stringify(rest)); return 0; }
    for (const line of describeMock(r)) out(line);
    return 0;
  } catch (e) {
    if (e instanceof MockError || e instanceof ParseError) { err(red(`✖ ${e.message}`)); return 1; }
    throw e;
  }
}

export { fold };
