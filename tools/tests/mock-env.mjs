/**
 * Đồ dùng chung của các test đề thi thử (mock.test.mjs, exam-tapes.test.mjs): bản sao tạm của dự án, tệp nghe im lặng,
 * băng nghe giả có tiếng xen khoảng lặng (speechWav), ảnh PNG tối thiểu, gọi CLI. Không phải tệp test (không đuôi .test.mjs nên
 * tools/check.mjs không chạy nó).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../lib/content.mjs';
import { wavBytes } from '../lib/media-info.mjs';

export const REAL_ROOT = ROOT;

export const tmpDir = (prefix) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));

/** Bản sao tạm của dự án đủ để chạy công cụ: tools/, js/ (lệnh dùng mã của ứng dụng), schema, thư mục nội dung trống. */
export function tmpProject(prefix = 'nhip-mock-') {
  const dir = tmpDir(prefix);
  const root = path.join(dir, 'app');
  for (const d of ['tools', 'js']) {
    fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  }
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'content', 'schema', 'session.schema.json'), path.join(root, 'content', 'schema', 'session.schema.json'));
  for (const d of ['content/sessions', 'content/_inbox', 'tai-lieu']) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.cpSync(path.join(ROOT, 'content', 'examples'), path.join(root, 'content', 'examples'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'nhip-test', type: 'module' }));
  return { dir, root, rm: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) };
}

/** Chạy node tools/content.mjs của bản sao; env mặc định cố định ngày. */
export const cliAt = (root) => (args, { env = {}, input } = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], {
  cwd: root, encoding: 'utf8', input, env: { ...process.env, NHIP_TODAY: '2026-10-02', NHIP_NO_SPELL: '1', NO_COLOR: '1', ...env },
});

/**
 * Chỗ đặt tệp "ngoài dự án và ngoài thư mục tạm của máy" để thử các lệnh đọc tệp (attach, read, mock new, mock audio, dictation import)
 * từ chối tệp ngoài dự án khi thiếu --ngoai-du-an. Lệnh coi tệp trong thư mục tạm của máy (os.tmpdir() của chính tiến trình lệnh) an toàn
 * như tệp trong dự án; dự án đang chạy test mà nằm trong thư mục tạm (bản sao eval ở $TEMP) thì thư mục .tmp/ của nó cũng ở trong đó,
 * không còn chỗ "ngoài". Nên đặt tệp ở thư mục anh em của bản sao tạm (`dir`, thư mục chứa app/; xoá cùng `dir`) và cho tiến trình lệnh
 * TMPDIR, TMP, TEMP trỏ tới một thư mục trống khác của `dir`: với lệnh đó, tệp nằm ngoài cả dự án lẫn thư mục tạm, ở mọi máy.
 * Quy tắc của lệnh không đổi; chỉ truyền `env` cho các lần gọi cần thấy thư mục tạm này (lần gọi không truyền vẫn thấy thư mục tạm thật).
 * → { dir: thư mục đặt tệp, env: { TMPDIR, TMP, TEMP } }
 */
export function outsideSpot(dir) {
  const spot = path.join(dir, 'ngoai');
  const tmp = path.join(dir, 'tmp-may');
  fs.mkdirSync(spot, { recursive: true });
  fs.mkdirSync(tmp, { recursive: true });
  return { dir: spot, env: { TMPDIR: tmp, TMP: tmp, TEMP: tmp } };
}

/** Nạp tools/lib/<tên>.mjs của bản sao (ROOT, PATHS của mô-đun là của bản sao). */
export const libAt = (root, name) => import(pathToFileURL(path.join(root, 'tools', 'lib', name)).href);

/** WAV 8 bit 8 kHz mono im lặng; độ dài khác nhau thì nội dung khác nhau (attach gộp tệp giống hệt). */
export function silentWav(seconds = 4, rate = 8000) {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n, 0x80);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8, 'latin1'); b.write('fmt ', 12, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40);
  return b;
}

/**
 * Băng nghe giả: các đoạn "tiếng" (sin 440 Hz, biên độ 0,5) dài `speech[k]` giây, giữa hai đoạn là khoảng lặng tuyệt đối `gap` giây
 * (số, hoặc mảng: gap[k] là khoảng lặng sau đoạn k), thêm `lead` giây lặng đầu và `tail` giây lặng cuối. WAV PCM 16 bit mono.
 * → { wav: Buffer, starts: [giây bắt đầu từng đoạn], ends: […], seconds }. Đủ nhỏ cho test (4 kHz: 8 KB mỗi giây).
 */
export function speechWav(speech, { gap = 2, lead = 0, tail = 1, rate = 4000, freq = 440 } = {}) {
  const chunks = [], starts = [], ends = [];
  let t = 0;
  const silence = (sec) => { chunks.push(new Float32Array(Math.round(sec * rate))); t += sec; };
  const tone = (sec) => {
    const n = Math.round(sec * rate), a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / rate);
    chunks.push(a); t += sec;
  };
  if (lead) silence(lead);
  speech.forEach((len, k) => {
    starts.push(Math.round(t * 1000) / 1000);
    tone(len);
    ends.push(Math.round(t * 1000) / 1000);
    if (k < speech.length - 1) silence(Array.isArray(gap) ? gap[k] : gap);
  });
  if (tail) silence(tail);
  const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) { all.set(c, o); o += c.length; }
  return { wav: wavBytes(all, rate), starts, ends, seconds: all.length / rate };
}

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** PNG xám w × h, `shade` đổi nội dung (hai ảnh khác nhau không bị gộp). */
export function png(w = 8, h = 8, shade = 200) {
  const raw = Buffer.alloc((w + 1) * h, shade);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0); out.write(type, 4, 'latin1'); body.copy(out, 8);
    out.writeUInt32BE(crc(Buffer.concat([Buffer.from(type, 'latin1'), body])), 8 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** PDF tối thiểu một trang (đủ để là tệp .pdf hợp lệ về đầu tệp; test không đọc chữ trong đó). */
export function tinyPdf(text = 'De thi thu') {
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

/** Khoá đáp án chữ cho các câu từ `from` tới `to`: "101 A\n102 B…" (chữ cái xoay vòng A–D; Part 2 chỉ A–C). */
export function keyText(from, to, { partOfNo }) {
  const lines = [];
  for (let no = from; no <= to; no++) {
    const n = partOfNo(no) === '2' ? 3 : 4;
    lines.push(`${no} ${'ABCD'[(no * 7 + 3) % n]}`);
  }
  return `${lines.join('\n')}\n`;
}

export const readJSON = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
