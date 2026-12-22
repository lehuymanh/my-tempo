/**
 * Tệp lớn theo luồng cho máy chủ cục bộ (tools/server.mjs), 0 thư viện. Thiết kế: docs/luu-tru/ke-hoach-v3.md §2.1.
 *
 *  - sendFile: phục vụ tệp bằng luồng đọc (không đọc cả tệp vào bộ nhớ); Range một vùng → 206, vùng ngoài tệp → 416,
 *    nhiều vùng hoặc sai cú pháp → bỏ qua, gửi cả tệp (200); HEAD chỉ gửi đầu mục. Trình duyệt cần 206 để tua video.
 *  - receive: ghi thân yêu cầu vào tệp tạm ẩn `.<tên>.<16 hex>.part` ngay trong thư mục đích (đổi tên là nguyên tử),
 *    băm SHA-256 trong lúc ghi; quá trần → 413; client ngắt hoặc lỗi ghi → xoá tệp tạm.
 *  - createUploads: phiên tải lên chia khúc kiểu tus. Byte ở <thư mục>/<id>.part, thông tin ở <id>.json (cùng ổ với kho
 *    tệp). PATCH nối từng khúc khi Upload-Offset đúng bằng cỡ hiện có; HEAD trả offset để tiếp tục sau khi mạng ngắt;
 *    finish kiểm cỡ, băm (băm dần theo khúc, khởi động lại thì băm lại từ tệp) rồi giao cho nơi nhận (kho tệp, hộp thư).
 *    Tối đa `maxActive` phiên cùng nhận khúc (503 kèm Retry-After); phiên không hoạt động quá `ttl` bị dọn.
 *
 * Tệp tạm luôn bắt đầu bằng dấu chấm: `node tools/content.mjs status` (hộp thư) bỏ qua tệp ẩn, nên tệp đang tải dở
 * không bao giờ hiện trong hộp thư; kho tệp liệt kê từ bảng files nên cũng không thấy tệp tạm.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { renameAtomicSync } from './fs-atomic.mjs';
import { pipeline } from 'node:stream/promises';

const MB = 1024 * 1024;
export const DAY_MS = 24 * 60 * 60 * 1000;
/** Trần mỗi tệp: âm thanh, video 4 GB; tệp khác 200 MB (giống TA.upload trong js/core/upload.js). */
export const LIMITS = Object.freeze({ file: 200 * MB, media: 4096 * MB });
const MEDIA_EXT = /\.(mp4|mkv|webm|mov|m4v|mp3|m4a|wav|ogg|opus|flac|aac)$/i;
const TEMP = /^\.(?:.*\.)?[0-9a-f]{16}\.part$/; // tempName(): `.<tên>.<16 hex>.part` hoặc `.<16 hex>.part`

export const isMedia = (name, type) => MEDIA_EXT.test(String(name || '')) || /^(audio|video)\//i.test(String(type || ''));
export const limitFor = (name, type, limits = LIMITS) => (isMedia(name, type) ? limits.media : limits.file);
export const sizeText = (n) => (n >= 1024 * MB ? `${+(n / 1024 / MB).toFixed(1)} GB` : n >= MB ? `${+(n / MB).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

/** Lỗi HTTP có mã; server.mjs trả { ok: false, error, ...body } kèm headers. close: đóng kết nối thay vì đọc bỏ phần thân còn lại. */
export class HttpError extends Error {
  constructor(status, message, { headers = {}, body = {}, close = false } = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
    this.body = body;
    this.close = close;
  }
}

/** Content-Length đã khai (số byte) hoặc null (không khai, Transfer-Encoding: chunked). */
export function declaredLength(req) {
  const v = req.headers['content-length'];
  return typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
}

/** Số byte còn trống trên ổ chứa `dir` (thư mục chưa có thì xét thư mục cha gần nhất). Không đo được → Infinity. */
export function freeSpace(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try {
      const s = fs.statfsSync(d);
      return Number(s.bavail) * Number(s.bsize);
    } catch (e) {
      if (e.code !== 'ENOENT' || path.dirname(d) === d) return Infinity;
    }
  }
}

/** Tên tệp tạm ẩn cho tệp `base` (cắt ngắn để đường dẫn trên Windows không quá dài). */
export const tempName = (base = '') => `.${base ? `${String(base).slice(0, 60)}.` : ''}${crypto.randomBytes(8).toString('hex')}.part`;

/**
 * Range (RFC 9110 §14.1.2), một vùng: `bytes=a-b`, `bytes=a-`, `bytes=-n`.
 * null: bỏ qua, gửi cả tệp (không có, sai cú pháp, nhiều vùng, đơn vị lạ, b < a); { start, end }: 206;
 * 'unsatisfiable': 416 (a ngoài tệp, hậu tố 0 byte, tệp rỗng).
 */
export function parseRange(header, size) {
  if (header == null) return null;
  const m = /^\s*bytes\s*=\s*(\d*)\s*-\s*(\d*)\s*$/i.exec(String(header));
  if (!m || (m[1] === '' && m[2] === '')) return null;
  if (m[1] === '') {
    const n = Number(m[2]);
    if (n === 0 || size === 0) return 'unsatisfiable';
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  if (m[2] !== '' && Number(m[2]) < start) return null; // vùng sai cú pháp: bỏ qua
  if (start >= size) return 'unsatisfiable';
  return { start, end: m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1) };
}

/**
 * Gửi `file` theo luồng (mọi tệp luôn có Accept-Ranges, Content-Length, Cache-Control: no-store, nosniff).
 * headers: Content-Type, Content-Disposition… của nơi gọi. Trả về false khi không mở được hoặc không phải tệp (nơi gọi trả 404).
 * Client đóng giữa chừng (tua video, đóng tab): luồng đọc bị huỷ, không ném lỗi; FileHandle luôn được đóng.
 */
export async function sendFile(req, res, file, headers = {}) {
  let fh;
  try { fh = await fs.promises.open(file, 'r'); } catch { return false; }
  let st;
  try { st = await fh.stat(); } catch { st = null; }
  if (!st || !st.isFile()) { await fh.close().catch(() => {}); return false; }
  const size = st.size;
  const base = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', ...headers };
  // If-Range: máy chủ không gửi ETag hay Last-Modified nên không gì khớp được → gửi cả tệp (RFC 9110 §13.1.5)
  const r = req.headers['if-range'] ? null : parseRange(req.headers.range, size);
  if (r === 'unsatisfiable') {
    await fh.close().catch(() => {});
    res.writeHead(416, { ...base, 'Content-Range': `bytes */${size}`, 'Content-Length': 0 });
    res.end();
    return true;
  }
  const start = r ? r.start : 0;
  const end = r ? r.end : size - 1;
  const length = size ? end - start + 1 : 0;
  res.writeHead(r ? 206 : 200, { ...base, 'Content-Length': length, ...(r ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
  if (req.method === 'HEAD' || !length) {
    await fh.close().catch(() => {});
    res.end();
    return true;
  }
  try {
    await pipeline(fh.createReadStream({ start, end }), res);
  } catch { /* client ngắt (ERR_STREAM_PREMATURE_CLOSE) hoặc lỗi đọc giữa chừng: pipeline đã huỷ cả hai luồng */ } finally {
    // Client ngắt trước khi luồng đọc mở thì FileHandle không tự đóng; để GC đóng hộ Node ném ERR_INVALID_STATE, máy chủ chết
    await fh.close().catch(() => {});
  }
  return true;
}

/**
 * Chép luồng `src` (thân yêu cầu) vào `out` (fs.WriteStream), tối đa `limit` byte; onChunk(khúc) cho từng khúc được ghi.
 * Xong khi tệp đã đóng (flush: true thì đã fsync). Lỗi (quá trần → 413, client ngắt, lỗi ghi): thôi ghi, đọc bỏ phần thân
 * còn lại (kết nối giữ được cho yêu cầu sau; thân lớn thì server.mjs trả lời kèm Connection: close), huỷ luồng ghi, chờ
 * tệp đóng hẳn rồi mới ném (Windows không xoá được tệp đang mở).
 */
function pump(src, out, limit, onChunk) {
  return new Promise((resolve, reject) => {
    let n = 0;
    let done = false;
    const stop = (err) => {
      if (done) return;
      done = true;
      src.off('data', onData);
      src.off('end', onEnd);
      src.off('error', stop);
      src.off('close', onClose);
      out.off('drain', onDrain);
      if (!err) { resolve(n); return; }
      src.resume(); // không còn ai nghe 'data': phần còn lại bị bỏ
      if (out.closed) reject(err);
      else { out.once('close', () => reject(err)); out.destroy(); }
    };
    const onData = (c) => {
      if (n + c.length > limit) { stop(new HttpError(413, 'vượt quá cỡ cho phép', { close: true })); return; }
      n += c.length;
      onChunk(c);
      if (!out.write(c)) src.pause();
    };
    const onDrain = () => { if (!done) src.resume(); };
    const onEnd = () => out.end();
    const onClose = () => { if (!src.complete) stop(Object.assign(new Error('client ngắt kết nối'), { code: 'ECONNRESET' })); };
    out.on('drain', onDrain);
    out.once('error', stop);
    out.once('close', () => { if (out.writableFinished) stop(null); else stop(new Error('tệp tạm bị đóng giữa chừng')); });
    src.on('data', onData);
    src.once('end', onEnd);
    src.once('error', stop);
    src.once('close', onClose);
  });
}

/**
 * Nhận thân yêu cầu vào tệp tạm ẩn trong `dir`, băm SHA-256 trong lúc ghi. Trả về { tmp, size, sha256 }.
 * Lỗi nào cũng xoá tệp tạm rồi ném lại (HttpError 413 khi quá `limit`).
 */
export async function receive(req, dir, limit, base = '') {
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, tempName(base));
  const hash = crypto.createHash('sha256');
  try {
    const size = await pump(req, fs.createWriteStream(tmp, { flags: 'wx', flush: true }), limit, (c) => hash.update(c));
    return { tmp, size, sha256: hash.digest('hex') };
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** SHA-256 của tệp, đọc theo luồng. */
export async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  for await (const c of fs.createReadStream(file)) hash.update(c);
  return hash.digest('hex');
}

/** Tên còn trống trong `dir`: `name`, rồi `tên-2.đuôi`, `tên-3.đuôi`… (không bao giờ ghi đè tệp có sẵn). */
export function freeName(dir, name) {
  let dest = path.join(dir, name);
  const e = path.extname(name);
  for (let i = 2; fs.existsSync(dest); i++) dest = path.join(dir, `${name.slice(0, name.length - e.length)}-${i}${e}`);
  return dest;
}

/**
 * Chuyển tệp `src` vào `dir` với tên còn trống (freeName). Khác ổ đĩa (EXDEV, vd. --data ở ổ khác): chép vào tệp tạm
 * ẩn trong `dir` rồi mới đổi tên, nên tệp chưa chép xong không bao giờ hiện ra. Trả về đường dẫn tệp đích.
 */
export async function moveInto(src, dir, name) {
  try {
    const dest = freeName(dir, name);
    renameAtomicSync(src, dest);
    return dest;
  } catch (e) {
    if (e.code !== 'EXDEV') throw e;
  }
  const tmp = path.join(dir, tempName(name));
  try {
    await fs.promises.copyFile(src, tmp);
    const dest = freeName(dir, name);
    renameAtomicSync(tmp, dest);
    fs.rmSync(src, { force: true });
    return dest;
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Ghi JSON qua tệp tạm ẩn rồi đổi tên: người đọc không bao giờ thấy tệp ghi dở. */
export function writeJsonAtomic(file, data, space = 0) {
  const tmp = path.join(path.dirname(file), tempName(path.basename(file)));
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, space) + (space ? '\n' : ''), { flag: 'wx' });
    renameAtomicSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Xoá tệp tạm (`.<tên>.<16 hex>.part`) cũ hơn `ttl` trong `dir` (máy chủ dừng đột ngột lúc đang nhận). Trả về số tệp đã xoá. */
export function cleanTemp(dir, ttl = DAY_MS, now = Date.now()) {
  let n = 0;
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const d of list) {
    if (!d.isFile() || !TEMP.test(d.name)) continue;
    const f = path.join(dir, d.name);
    try {
      if (now - fs.statSync(f).mtimeMs > ttl) { fs.rmSync(f, { force: true }); n++; }
    } catch { /* đang mở hoặc vừa bị xoá: bỏ qua */ }
  }
  return n;
}

/**
 * Kho phiên tải lên chia khúc trong `dir` (vd. du-lieu/tep/.upload/).
 * finish(phiên, đường dẫn .part, sha256) → kết quả trả cho client (được phép async); nơi nhận tự chuyển hoặc xoá .part.
 * free(dir) → số byte trống (test thay được). activeMs: phiên vừa nhận khúc trong khoảng này vẫn tính là đang tải
 * (khoảng nghỉ giữa hai khúc), để phiên thứ ba chờ thật sự tới lượt.
 */
export function createUploads({ dir, finish, ttl = DAY_MS, maxActive = 2, activeMs = 5000, free = freeSpace }) {
  fs.mkdirSync(dir, { recursive: true });
  const hashes = new Map(); // id → { hash, at }: băm dần các khúc liền nhau (chỉ trong bộ nhớ)
  const busy = new Map(); // id → yêu cầu PATCH đang nhận (null: đang hoàn tất)
  const lastAt = new Map(); // id → lúc PATCH gần nhất kết thúc
  const cancelled = new Set();
  const jsonOf = (id) => path.join(dir, `${id}.json`);
  const partOf = (id) => path.join(dir, `${id}.part`);

  function get(id) {
    let s;
    try { s = JSON.parse(fs.readFileSync(jsonOf(id), 'utf8')); } catch { return null; }
    if (!s || s.id !== id) return null;
    try { return { ...s, offset: fs.statSync(partOf(id)).size }; } catch { return null; }
  }
  function need(id) {
    const s = get(id);
    if (!s) throw new HttpError(404, 'không có phiên tải lên này (đã xong, đã huỷ hoặc bị dọn sau 24 giờ)');
    return s;
  }
  const offsetError = (status, message, offset) => new HttpError(status, message, { headers: { 'Upload-Offset': String(offset) }, body: { offset } });
  function remove(id) {
    hashes.delete(id);
    lastAt.delete(id);
    cancelled.delete(id);
    for (const f of [jsonOf(id), partOf(id)]) fs.rmSync(f, { force: true });
  }

  /** Dọn phiên không hoạt động quá ttl (theo lần ghi cuối của .json, .part) và tệp tạm cũ. Trả về số phiên đã dọn. */
  function clean(now = Date.now()) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return 0; }
    const ids = new Set();
    for (const f of names) {
      const m = /^([0-9a-f]{32})\.(json|part)$/.exec(f);
      if (m) ids.add(m[1]);
    }
    let n = 0;
    for (const id of ids) {
      if (busy.has(id)) continue;
      let t = 0;
      for (const f of [jsonOf(id), partOf(id)]) { try { t = Math.max(t, fs.statSync(f).mtimeMs); } catch { /* thiếu một nửa */ } }
      if (now - t > ttl) { remove(id); n++; }
    }
    cleanTemp(dir, ttl, now);
    return n;
  }

  /** Tạo phiên (meta đã được server.mjs kiểm: name, size, type, target, …). */
  function create(meta) {
    clean();
    const id = crypto.randomBytes(16).toString('hex');
    const s = { v: 1, id, ...meta, createdAt: new Date().toISOString() };
    fs.writeFileSync(partOf(id), '', { flag: 'wx' });
    writeJsonAtomic(jsonOf(id), s);
    return { ...s, offset: 0 };
  }

  function info(id) {
    const s = need(id);
    return { offset: s.offset, size: s.size };
  }

  /** Nối thân yêu cầu vào .part khi `offset` đúng bằng cỡ hiện có. Trả về offset mới (cỡ .part sau khi ghi, đã fsync). */
  async function append(req, id, offset) {
    const s = need(id);
    if (busy.has(id)) throw offsetError(409, 'phiên đang nhận một khúc khác', s.offset);
    const now = Date.now();
    let others = 0;
    for (const k of busy.keys()) if (k !== id) others++;
    for (const [k, t] of lastAt) if (k !== id && !busy.has(k) && now - t < activeMs) others++;
    if (others >= maxActive) throw new HttpError(503, `đang có ${maxActive} tệp khác đang tải lên: chờ một chút`, { headers: { 'Retry-After': '2' } });
    if (offset !== s.offset) throw offsetError(409, `Upload-Offset ${offset} không khớp: máy chủ đã nhận ${s.offset} byte`, s.offset);
    const room = s.size - s.offset;
    const len = declaredLength(req);
    if (len != null && len > room) throw new HttpError(413, `khúc ${len} byte vượt quá cỡ đã khai (còn ${room} byte)`);
    if (free(dir) < 2 * (len ?? room)) throw new HttpError(507, 'ổ đĩa không đủ chỗ trống');
    let h = hashes.get(id) || null;
    if (!h && s.offset === 0) { h = { hash: crypto.createHash('sha256'), at: 0 }; hashes.set(id, h); }
    if (h && h.at !== s.offset) { hashes.delete(id); h = null; }
    busy.set(id, req);
    let n;
    try {
      n = await pump(req, fs.createWriteStream(partOf(id), { flags: 'a', flush: true }), room, (c) => { if (h) h.hash.update(c); });
    } catch (err) {
      hashes.delete(id); // phần đã ghi được giữ (client hỏi HEAD rồi gửi tiếp), nhưng không chắc băm khớp: băm lại lúc finish
      throw err;
    } finally {
      busy.delete(id);
      lastAt.set(id, Date.now());
      if (cancelled.has(id)) remove(id);
    }
    let after;
    try { after = fs.statSync(partOf(id)).size; } catch { throw new HttpError(404, 'phiên vừa bị huỷ'); }
    if (h && after === s.offset + n) h.at = after;
    else hashes.delete(id);
    return after;
  }

  /** Nhận đủ byte → giao cho nơi nhận, xoá phiên. Trả về kết quả của finish(). */
  async function complete(id) {
    const s = need(id);
    if (busy.has(id)) throw offsetError(409, 'phiên đang nhận khúc: chờ xong rồi hoàn tất', s.offset);
    if (s.offset !== s.size) throw offsetError(409, `mới nhận ${s.offset}/${s.size} byte`, s.offset);
    busy.set(id, null);
    try {
      const h = hashes.get(id);
      hashes.delete(id);
      const sha = h && h.at === s.size ? h.hash.digest('hex') : await hashFile(partOf(id));
      const out = await finish(s, partOf(id), sha);
      remove(id);
      return out;
    } finally {
      busy.delete(id);
    }
  }

  /** Huỷ phiên: đang nhận khúc thì ngắt yêu cầu đó, .part bị xoá khi tệp đã đóng. Trả về false khi không có phiên. */
  function cancel(id) {
    if (!get(id)) return false;
    if (busy.has(id)) {
      const req = busy.get(id);
      if (!req) throw new HttpError(409, 'phiên đang hoàn tất');
      cancelled.add(id);
      fs.rmSync(jsonOf(id), { force: true });
      req.destroy();
      return true;
    }
    remove(id);
    return true;
  }

  return { create, info, append, complete, cancel, clean, dir };
}
