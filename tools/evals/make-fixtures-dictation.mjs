#!/usr/bin/env node
/**
 * Sinh lại đầu vào và lời giải mẫu của kịch bản S13 (video-phu-de): người học gửi video kèm phụ đề vào hộp thư (ở đây là tệp âm
 * thanh WAV, đường "âm thanh + phụ đề" của lệnh dictation import) rồi nhờ tạo bài chép chính tả và "làm giàu". Chạy được trên mọi
 * hệ điều hành (không cần ffmpeg, Windows, Office, Chrome); kết quả giống hệt từng byte ở mỗi lần chạy.
 *
 *   node tools/evals/make-fixtures-dictation.mjs
 *
 * Tệp sinh ra:
 *   fixtures/dictation/hop-nhom.wav   WAV im lặng 5 giây (16 kHz, mono, PCM 16 bit, 160 KB: đủ lớn để `status` không ghi ▲)
 *   fixtures/dictation/hop-nhom.srt   SRT 12 cue (lời thoại tự soạn, tiếng Anh), có MỘT cặp cue chồng lấn 0,2 s (cue 6 và 7), một
 *                                     lỗi của phụ đề ("Their is …": agent không được sửa hộ) và một cách nói thân mật ("gonna")
 *   fixtures/dictation/_meta.json     đúng dạng trang "Gửi tài liệu" ghi (saveInbox của tools/server.mjs): kind "dictation", title
 *   golden/video-phu-de/              lời giải mẫu: `new`, `dictation import` (chính lệnh của dự án, chạy trên bản sao tạm), rồi phần
 *                                     làm giàu theo docs/agent/chep-chinh-ta.md bước 5: summary, focus, tags, note, từ vựng
 *
 * Quy ước nhãn trợ lý cho từ vựng (schema không có trường nguồn ở cấp từ): nghĩa tiếng Việt do trợ lý viết nằm trong
 * `dict.senses[]` với `"source": "tro-ly"` (ADR-005 §1.3: "mọi mục trợ lý điền phải mang source tro-ly"; ứng dụng hiện nhãn "trợ lý").
 *
 * Nội dung tự soạn, không chép từ nguồn có bản quyền.
 */
import fs from 'node:fs';
import path from 'node:path';
import { wavBytes } from '../lib/media-info.mjs';
import { readJSON, writeJSON } from '../lib/content.mjs';
import { tempProject, exportDir, isMain, FIXTURES, GOLDEN } from './make-fixtures-lib.mjs';

const nfc = (s) => s.normalize('NFC');
export const DATE = '2026-10-14';
export const TITLE = nfc('Chép chính tả: Họp nhóm');
export const LEARNER_TITLE = nfc('Họp nhóm');
export const MEDIA_NAME = nfc('Họp nhóm.wav');   // tên người học đặt (có dấu, khoảng trắng): dictation import đặt lại tên ASCII
export const SUB_NAME = nfc('Họp nhóm.srt');
export const SECONDS = 5;
export const RATE = 16000;
/** Câu của cue 7: bắt đầu trước khi cue 6 kết thúc 0,2 s → cờ "overlap" của dictation import. */
export const OVERLAP_TEXT = "Sure, I'll send a reminder to accounting.";

/** [bắt đầu, kết thúc (giây), chữ]. Cue 5 mang lỗi của phụ đề; cue 9 là "gonna" (nói tắt). Cả 12 cue nằm trong 5 giây của tệp WAV. */
export const CUES = [
  [0.0, 0.4, 'Good morning, everyone.'],
  [0.4, 0.8, "Let's go over today's agenda."],
  [0.8, 1.2, 'First, the supplier changed our delivery date.'],
  [1.2, 1.6, 'The shipment will arrive on Thursday.'],
  [1.6, 2.0, 'Their is a small problem with the invoice.'],
  [2.0, 2.6, 'Sam, could you check it before noon?'],
  [2.4, 2.8, OVERLAP_TEXT],
  [2.8, 3.2, "Next, we need to reschedule Friday's workshop."],
  [3.2, 3.6, 'Half of the team is gonna be traveling.'],
  [3.6, 4.0, 'Please send me your availability by tomorrow.'],
  [4.0, 4.4, 'The deadline for the budget report is Monday.'],
  [4.4, 4.8, "That's all for now, thank you."],
];

const stamp = (x) => {
  const ms = Math.round(x * 1000);
  const p = (n, w) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000), 2)}:${p(Math.floor(ms / 60000) % 60, 2)}:${p(Math.floor(ms / 1000) % 60, 2)},${p(ms % 1000, 3)}`;
};
/** SRT chuẩn: số thứ tự, dòng mốc, chữ, dòng trống; dòng cuối kết thúc bằng một dấu xuống dòng. */
export const srtText = () => CUES.map(([a, b, t], i) => `${i + 1}\n${stamp(a)} --> ${stamp(b)}\n${t}\n`).join('\n');
/** WAV im lặng: mọi mẫu bằng 0, nên giống hệt từng byte ở mọi nơi. */
export const silentWav = () => wavBytes(new Float32Array(Math.round(SECONDS * RATE)), RATE);

/** `_meta.json` như trang "Gửi tài liệu" (nút "Nhờ trợ lý làm giàu") ghi: mỗi tệp một mục cùng ghi chú, kind, title. */
export function metaJson(wavSize, srtSize) {
  const note = nfc(`Bài chép chính tả "${LEARNER_TITLE}": 1 nhóm (12 câu) đã chọn từ ${MEDIA_NAME} và ${SUB_NAME}.`);
  const entry = (name, size, at) => ({ name, size, note, at, kind: 'dictation', title: LEARNER_TITLE });
  return `${JSON.stringify({ date: DATE, files: [entry(MEDIA_NAME, wavSize, '2026-10-14T09:12:41.532Z'), entry(SUB_NAME, srtSize, '2026-10-14T09:12:42.107Z')] }, null, 2)}\n`;
}

// ---------- Làm giàu (docs/agent/chep-chinh-ta.md, bước 5) ----------
/** Từ lấy từ chính phụ đề; example là nguyên văn một câu trong phụ đề (không dùng câu có lỗi của phụ đề). */
const VOCAB = [
  ['agenda', 'n', 'chương trình họp, các mục cần bàn', "Let's go over today's agenda."],
  ['supplier', 'n', 'nhà cung cấp', 'First, the supplier changed our delivery date.'],
  ['shipment', 'n', 'lô hàng được vận chuyển', 'The shipment will arrive on Thursday.'],
  ['reminder', 'n', 'lời nhắc, thông báo nhắc việc', OVERLAP_TEXT],
  ['accounting', 'n', 'bộ phận kế toán, ngành kế toán', OVERLAP_TEXT],
  ['reschedule', 'v', 'dời sang lịch khác', "Next, we need to reschedule Friday's workshop."],
  ['availability', 'n', 'lịch rảnh, thời gian có thể tham gia', 'Please send me your availability by tomorrow.'],
  ['deadline', 'n', 'hạn chót', 'The deadline for the budget report is Monday.'],
];

function enrich(j) {
  j.goal = nfc('Chép đúng ≥ 90% số từ của 12 câu họp nhóm, mỗi câu nghe không quá 3 lần.');
  j.source = nfc(`${MEDIA_NAME} và phụ đề ${SUB_NAME} (người học gửi vào hộp thư 14/10; lời thoại tự soạn)`);
  j.vocab = VOCAB.map(([word, pos, meaning, example]) => ({
    word, meaning: nfc(meaning), pos, example,
    // Nghĩa tiếng Việt do trợ lý viết: nhãn "tro-ly" (không phải của giáo viên, không từ nguồn mở)
    dict: { retrieved: DATE, senses: [{ pos, vi: nfc(meaning), source: 'tro-ly' }] },
  }));
  const d = j.dictations[0];
  const seg = d.segments;
  seg[4].note = nfc('Phụ đề viết "Their is" (đúng ra là "There is"): giữ nguyên theo phụ đề; nghe kỹ rồi tự sửa trong ứng dụng nếu muốn.');
  seg[8].note = nfc('"gonna" là cách nói nhanh của "going to"; trong bài thi vẫn viết "going to".');
  // Thứ tự khoá như bài mẫu content/examples/2026-10-09-vi-du-chep-chinh-ta/ (title, source, media, segments, summary, focus, tags, level)
  j.dictations[0] = {
    id: d.id, title: d.title, source: d.source, media: d.media, segments: seg,
    summary: nfc('Trưởng nhóm điểm qua chương trình họp: nhà cung cấp đổi ngày giao hàng, hóa đơn có vấn đề cần bộ phận kế toán kiểm tra, dời buổi workshop thứ Sáu và nhắc hạn nộp báo cáo ngân sách vào thứ Hai.'),
    focus: [2, 4, 8, 10],
    tags: ['hop-nhom', 'cong-viec'],
    level: d.level,
  };
}

async function main() {
  const dir = path.join(FIXTURES, 'dictation');
  fs.mkdirSync(dir, { recursive: true });
  const wav = silentWav();
  const srt = srtText();
  fs.writeFileSync(path.join(dir, 'hop-nhom.wav'), wav);
  fs.writeFileSync(path.join(dir, 'hop-nhom.srt'), srt, 'utf8');
  fs.writeFileSync(path.join(dir, '_meta.json'), metaJson(wav.length, Buffer.byteLength(srt)), 'utf8');
  console.log(`✔ fixtures/dictation/ (hop-nhom.wav ${wav.length} byte, hop-nhom.srt ${CUES.length} cue, _meta.json)`);

  // Lời giải mẫu: chính các lệnh của dự án trên bản sao tạm (không đụng content/ của dự án), rồi chép kết quả vào golden/
  const p = tempProject({ today: DATE });
  try {
    const inbox = `content/_inbox/${DATE}`;
    p.put(`${inbox}/${MEDIA_NAME}`, wav);
    p.put(`${inbox}/${SUB_NAME}`, srt);
    p.must(['new', '--date', DATE, '--title', TITLE, '--parts', '3']);
    const id = fs.readdirSync(path.join(p.dir, 'content', 'sessions'))[0];
    p.must(['dictation', 'import', id, `${inbox}/${MEDIA_NAME}`, `${inbox}/${SUB_NAME}`]);
    const file = path.join(p.dir, 'content', 'sessions', id, 'session.json');
    const j = readJSON(file);
    enrich(j);
    writeJSON(file, j);
    p.must(['dictation', 'check', id]);
    const v = JSON.parse(p.must(['verify', id, '--json']));
    if (v.errors.length || v.flags.length || v.notes.length || v.counts.missing) throw new Error(`verify của lời giải mẫu không sạch: ${JSON.stringify(v)}`);
    p.must(['validate']);
    const G = path.join(GOLDEN, 'video-phu-de');
    fs.rmSync(G, { recursive: true, force: true });
    for (const d of [path.join('content', 'sessions', id), path.join('tai-lieu', id)]) exportDir(p, d.split(path.sep).join('/'), path.join(G, d));
    const out = readJSON(path.join(G, 'content', 'sessions', id, 'session.json'));
    console.log(`✔ golden/video-phu-de/ (${id}: ${out.dictations.length} bài chép, ${out.dictations.reduce((n, d) => n + d.segments.length, 0)} câu, ${out.vocab.length} từ, ${out.flags.length} cờ)`);
  } finally {
    p.cleanup();
  }
}

if (isMain(import.meta.url)) await main();
