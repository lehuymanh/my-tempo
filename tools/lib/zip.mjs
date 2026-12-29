/** Đọc/ghi ZIP tối giản (stored/deflate, có trần giải nén và kiểm CRC-32 khi khác 0); không thư viện ngoài. */
import crypto from 'node:crypto';
import zlib from 'node:zlib';

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;

let CRC_TABLE = null;
export function crc32Update(buf, crc = 0xffffffff) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC_TABLE[n] = c >>> 0;
    }
  }
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return crc >>> 0;
}

export const crc32End = (crc) => (crc ^ 0xffffffff) >>> 0;

export function crc32(buf) {
  return crc32End(crc32Update(buf));
}

/** Tìm bản ghi kết thúc thư mục trung tâm (có thể có chú thích tới 65535 byte phía sau). */
export function findEnd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === SIG_END) return i;
  }
  return -1;
}

/** Phân tích `count` mục từ buffer thư mục trung tâm `cd`. */
export function parseCentralDir(cd, count, { onError = (msg) => new Error(msg) } = {}) {
  const entries = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CENTRAL) throw onError('thư mục trung tâm của ZIP bị hỏng');
    const flags = cd.readUInt16LE(p + 8);
    const method = cd.readUInt16LE(p + 10);
    const crc = cd.readUInt32LE(p + 16);
    const compSize = cd.readUInt32LE(p + 20);
    const size = cd.readUInt32LE(p + 24);
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const localOffset = cd.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > cd.length) throw onError('thư mục trung tâm của ZIP bị hỏng');
    const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
    if (!name.endsWith('/')) entries.push({ name, flags, method, crc, size, compSize, offset: localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Đọc nhanh danh sách mục từ thư mục trung tâm của buffer ZIP (không giải nén). */
export function scanZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return [];
  const end = findEnd(buf);
  if (end < 0) return [];
  const count = buf.readUInt16LE(end + 10);
  const cdOff = buf.readUInt32LE(end + 16);
  if (count === 0xffff || cdOff === 0xffffffff || cdOff >= buf.length) return [];
  try {
    return parseCentralDir(buf.subarray(cdOff), count);
  } catch {
    return [];
  }
}

/** Dấu của ruột gói: SHA-256 của tên, cỡ, CRC mọi mục trừ tệp mô tả (đóng gói lại hôm khác mà ruột y hệt thì cùng dấu). */
export function printOf(entries, manifestName) {
  const lines = entries.filter(([n]) => n !== manifestName).map((e) => e.join(':')).sort();
  return crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
}

const MB = 1024 * 1024;
/** Trần giải nén chống zip bomb (tổng cỡ khai, tỉ lệ nén > ratio cho mục > ratioFrom); cỡ thật khớp cỡ khai trong CD. */
export const ZIP_LIMITS = Object.freeze({ total: 1024 * MB, ratio: 200, ratioFrom: 64 * MB });
const mbText = (n) => `${Math.round(n / MB)} MB`;

export function readZip(buf, { limits = ZIP_LIMITS } = {}) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 22) throw new Error('không phải tệp ZIP (quá ngắn)');
  const end = findEnd(buf);
  if (end < 0) throw new Error('không phải tệp ZIP (không thấy thư mục trung tâm)');
  const count = buf.readUInt16LE(end + 10);
  const cdOffset = buf.readUInt32LE(end + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('tệp ZIP64 chưa được hỗ trợ');
  if (cdOffset > buf.length) throw new Error('thư mục trung tâm của ZIP bị hỏng');
  const entries = parseCentralDir(buf.subarray(cdOffset), count);
  // Kiểm tổng cỡ khai báo trước khi giải nén từng mục để chặn zip bomb nhiều mục
  let total = 0;
  for (const e of entries) {
    if (e.flags & 1) throw new Error(`"${e.name}" được mã hoá (tệp có mật khẩu)`);
    total += e.size;
    if (total > limits.total) throw new Error(`ZIP giải nén ra hơn ${mbText(limits.total)}: tệp quá lớn để đọc, hoặc là "zip bomb"`);
  }
  const out = new Map();
  for (const { name, method, crc, compSize, size, offset: localOffset } of entries) {
    if (method === 8 && size > limits.ratioFrom && size > compSize * limits.ratio) {
      throw new Error(`mục "${name}" nén ${mbText(size)} vào ${Math.ceil(compSize / 1024)} KB: không phải tài liệu thật ("zip bomb"), không giải nén`);
    }
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== SIG_LOCAL) throw new Error(`đầu mục "${name}" trong ZIP bị hỏng`);
    // Kích thước lấy từ thư mục trung tâm: đầu mục cục bộ có thể ghi 0 (cờ data descriptor)
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (start + compSize > buf.length) throw new Error(`mục "${name}" trong ZIP bị cắt cụt`);
    const raw = buf.subarray(start, start + compSize);
    if (raw.length !== compSize) throw new Error(`mục "${name}" trong ZIP bị cắt cụt`);
    let data;
    if (method === 0) {
      if (compSize !== size) throw new Error(`mục "${name}" lưu nguyên (stored) nhưng cỡ nén (${compSize}) khác cỡ giải nén (${size})`);
      data = Buffer.from(raw);
    } else if (method === 8) {
      try { data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); } catch (e) {
        if (e.code === 'ERR_BUFFER_TOO_LARGE') throw new Error(`mục "${name}" giải nén ra nhiều hơn cỡ đã khai (${size} byte): ZIP hỏng hoặc là "zip bomb"`);
        throw e;
      }
      if (size === 0 && data.length > 0) throw new Error(`mục "${name}" khai 0 byte nhưng giải nén ra ${data.length} byte: ZIP hỏng hoặc là "zip bomb"`);
      if (data.length !== size) throw new Error(`mục "${name}" giải nén ra ${data.length} byte, khác cỡ đã khai (${size} byte): ZIP hỏng`);
    } else throw new Error(`mục "${name}" dùng kiểu nén ${method} chưa được hỗ trợ`);
    // Kiểm CRC-32 khi khác 0 (giữ tương thích rawZip không ghi CRC trong test)
    if (crc !== 0 && crc32(data) !== crc) throw new Error(`mục "${name}" sai mã kiểm CRC-32: tệp ZIP bị hỏng`);
    out.set(name, data);
  }
  return out;
}

// Thời điểm cố định (2026-01-01 00:00, định dạng DOS) để cùng đầu vào luôn ra cùng tệp
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function writeZip(entries) {
  const locals = [];
  const centrals = [];
  const seen = new Set();
  let offset = 0;
  for (const e of entries) {
    const name = String(e.name || '').replace(/\\/g, '/');
    if (!name || name.startsWith('/')) throw new Error(`tên mục ZIP không hợp lệ: "${e.name}"`);
    if (seen.has(name)) throw new Error(`mục ZIP bị lặp: "${name}"`);
    seen.add(name);
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(String(e.data ?? ''), 'utf8');
    const comp = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name, 'utf8');
    const flags = /[^\x20-\x7e]/.test(name) ? 0x0800 : 0; // bit 11: tên UTF-8
    const crc = crc32(data);
    if (data.length >= 0xffffffff || offset >= 0xffffffff) throw new Error('tệp quá lớn cho ZIP (cần ZIP64)');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    // e.mode (vd. 0o755): ghi quyền Unix (hệ "made by" = 3) để Archive Utility, ditto, unzip giữ quyền thực thi (.command trên
    // macOS); không có mode: như trước (hệ MS-DOS, không thuộc tính ngoài)
    central.writeUInt16LE(e.mode ? 0x0314 : 20, 4);
    if (e.mode) central.writeUInt32LE(((0o100000 | (e.mode & 0o7777)) << 16) >>> 0, 38);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);

    locals.push(local, nameBuf, comp);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  if (seen.size > 0xfffe) throw new Error('quá nhiều mục cho ZIP (cần ZIP64)');
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0);
  end.writeUInt16LE(seen.size, 8);
  end.writeUInt16LE(seen.size, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
