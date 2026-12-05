#!/usr/bin/env node
/**
 * Sinh lại đầu vào và lời giải mẫu của kịch bản S14 (de-thi-thu): đề thi thử đầy đủ (bốn băng theo Part, PDF đề in, khoá đáp án thiếu
 * câu 188–200). Chạy được trên mọi hệ điều hành (không cần Windows, Office, Chrome); kết quả giống hệt từng byte ở mỗi lần chạy.
 *
 *   node tools/evals/make-fixtures-mock.mjs
 *
 * Tệp sinh ra:
 *   fixtures/mock/part1.mp3 … part4.mp3   MP3 im lặng tối thiểu (khung MPEG-1 Layer III 128 kbps), độ dài khác nhau để nội dung khác nhau
 *   fixtures/mock/de-thi.pdf              PDF một trang (đề tự soạn, chỉ có tiêu đề)
 *   fixtures/mock/khoa.txt                khoá theo từng Part ("1-6: …"), câu 1–187; 188–200 không có (không được tự điền)
 *   golden/de-thi-thu/                    lời giải mẫu: chạy createMock (tools/lib/mock.mjs, cùng lõi với `mock new`) trên bản sao tạm
 *
 * Nội dung tự soạn, không chép đề ETS hay sách có bản quyền.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures', 'mock');
const GOLDEN = path.join(HERE, 'golden', 'de-thi-thu');
const PARTS = [[1, 6], [7, 31], [32, 70], [71, 100], [101, 130], [131, 146], [147, 187]]; // khoá chỉ tới câu 187

export const DATE = '2026-10-12';
export const TITLE = 'Đề thi thử Test 1';
export const PDF_NAME = 'Đề thi ETS.pdf'; // tên người học đặt (có dấu, khoảng trắng): attach đặt lại tên ASCII

/** MP3 im lặng: mỗi khung 417 byte (MPEG-1 Layer III, 128 kbps, 44,1 kHz, stereo), thân toàn số 0. */
export function silentMp3(frames) {
  const frame = Buffer.alloc(417);
  frame.set([0xff, 0xfb, 0x90, 0x00], 0);
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

/** PDF một trang (chữ Latin, không dấu để khỏi cần font nhúng). */
export function samplePdf(text = 'De thi thu Test 1 (tu soan)') {
  const content = `BT /F1 18 Tf 72 720 Td (${text.replace(/[()\\]/g, ' ')}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Khoá theo từng Part ("7-31: CBA…"), chữ cái xoay vòng; Part 2 chỉ có A–C. */
export function keyText() {
  const lines = ['Đáp án đề thi thử (tự soạn, mất trang cuối nên khoá chưa đủ)'];
  for (const [from, to] of PARTS) {
    const letters = [];
    for (let no = from; no <= to; no++) letters.push('ABCD'[(no * 7 + 3) % (from === 7 ? 3 : 4)]);
    lines.push(`${from}-${to}: ${letters.join('')}`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  fs.mkdirSync(FIX, { recursive: true });
  const audio = [];
  for (let k = 0; k < 4; k++) {
    const f = path.join(FIX, `part${k + 1}.mp3`);
    fs.writeFileSync(f, silentMp3(20 + 4 * k)); // ≥ 8 KB: nhỏ hơn thì `status` ghi ▲ "âm thanh có thể hỏng"
    audio.push(f);
  }
  const pdf = path.join(FIX, 'de-thi.pdf');
  fs.writeFileSync(pdf, samplePdf());
  const key = path.join(FIX, 'khoa.txt');
  fs.writeFileSync(key, keyText(), 'utf8');
  console.log('✔ fixtures/mock/ (part1–4.mp3, de-thi.pdf, khoa.txt)');

  // Lời giải mẫu: createMock trên bản sao tạm (không đụng content/ của dự án), rồi chép kết quả vào golden/
  const { createMock } = await import(pathToFileURL(path.join(HERE, '..', 'lib', 'mock.mjs')).href);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-golden-'));
  try {
    const r = createMock({
      root: tmp, date: DATE, title: TITLE, parts: 'full', audio, pdf: { path: pdf, name: PDF_NAME }, ngoaiDuAn: true, // đầu vào là fixtures của chính eval
      key: fs.readFileSync(key, 'utf8'), keyFile: key,
    });
    fs.rmSync(GOLDEN, { recursive: true, force: true });
    for (const d of [path.join('content', 'sessions', r.sessionId), path.join('tai-lieu', r.sessionId)]) {
      fs.cpSync(path.join(tmp, d), path.join(GOLDEN, d), { recursive: true });
    }
    console.log(`✔ golden/de-thi-thu/ (${r.sessionId}, ${r.count} câu, đáp án ${r.answered}/${r.count}, thiếu ${r.missing.length})`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
const canon = (p) => (process.platform === 'win32' ? real(p).toLowerCase() : real(p));
if (process.argv[1] && canon(process.argv[1]) === canon(fileURLToPath(import.meta.url))) await main();
