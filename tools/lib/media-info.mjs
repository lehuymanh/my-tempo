/**
 * Thời lượng và PCM của tệp nghe, không thư viện ngoài (cho lệnh `dictation`, docs/luu-tru/ke-hoach-v3.md §B1).
 *
 *   mediaDuration(file)          → giây | null (WAV, MP3, MP4/M4A/MOV, FLAC, WebM/MKV; định dạng khác hoặc tệp hỏng: null)
 *   wavDuration(buf, size?)      → giây | null (đầu RIFF: kích thước khối data / byteRate)
 *   mp3Duration(buf, size)       → giây | null (khung Xing/Info hoặc VBRI; không có thì ước theo bitrate của khung đầu, CBR)
 *   mp4Duration(read, size)      → giây | null (hộp moov/mvhd)
 *   flacDuration(buf)            → giây | null (STREAMINFO)
 *   webmDuration(buf)            → giây | null (EBML: Segment → Info → Duration × TimecodeScale; tệp ghi trực tiếp không có Duration thì null)
 *   readWavPcm(buf)              → { sampleRate, channels, samples: Float32Array (mono, −1…1), duration } (PCM 8/16/24/32 bit,
 *                                  float 32/64 bit, WAVE_FORMAT_EXTENSIBLE); không đọc được thì ném lỗi tiếng Việt
 *   wavBytes(samples, sampleRate) → Buffer WAV PCM 16 bit mono (dùng cho test và tệp tạm)
 */
import fs from 'node:fs';

const HEAD = 512 * 1024;

/** Đọc một đoạn byte của tệp (không đọc cả tệp lớn). */
function reader(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const read = (pos, len) => {
    const n = Math.max(0, Math.min(len, size - pos));
    const b = Buffer.alloc(n);
    if (n) fs.readSync(fd, b, 0, n, pos);
    return b;
  };
  return { size, read, close: () => fs.closeSync(fd) };
}

// ---------- WAV ----------
/** Các khối RIFF: [{ id, pos (đầu dữ liệu), len }]; không phải WAV thì null. */
function riffChunks(buf, size = buf.length) {
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  const out = [];
  for (let p = 12; p + 8 <= buf.length;) {
    const id = buf.toString('latin1', p, p + 4);
    let len = buf.readUInt32LE(p + 4);
    // Ghi theo luồng: kích thước data là 0 hoặc 0xFFFFFFFF → tới hết tệp
    if (id === 'data' && (len === 0 || len === 0xffffffff || p + 8 + len > size)) len = Math.max(0, size - p - 8);
    out.push({ id, pos: p + 8, len });
    if (id === 'data') break;
    p += 8 + len + (len & 1);
  }
  return out;
}

function wavFormat(buf, chunks) {
  const fmt = chunks.find((c) => c.id === 'fmt ');
  if (!fmt || fmt.pos + 16 > buf.length) return null;
  let format = buf.readUInt16LE(fmt.pos);
  const channels = buf.readUInt16LE(fmt.pos + 2), sampleRate = buf.readUInt32LE(fmt.pos + 4);
  const byteRate = buf.readUInt32LE(fmt.pos + 8), blockAlign = buf.readUInt16LE(fmt.pos + 12), bits = buf.readUInt16LE(fmt.pos + 14);
  if (format === 0xfffe && fmt.len >= 26 && fmt.pos + 26 <= buf.length) format = buf.readUInt16LE(fmt.pos + 24);   // WAVE_FORMAT_EXTENSIBLE: 2 byte đầu của SubFormat
  return { format, channels, sampleRate, byteRate, blockAlign, bits };
}

export function wavDuration(buf, size = buf.length) {
  const chunks = riffChunks(buf, size);
  if (!chunks) return null;
  const f = wavFormat(buf, chunks);
  const data = chunks.find((c) => c.id === 'data');
  if (!f || !data || !f.byteRate) return null;
  return data.len / f.byteRate;
}

/** WAV (cả tệp trong bộ nhớ) → PCM mono Float32. */
export function readWavPcm(buf) {
  const chunks = riffChunks(buf);
  if (!chunks) throw new Error('không phải tệp WAV (thiếu đầu RIFF/WAVE)');
  const f = wavFormat(buf, chunks);
  const data = chunks.find((c) => c.id === 'data');
  if (!f || !data) throw new Error('tệp WAV thiếu khối fmt hoặc data');
  const { format, channels, sampleRate, bits } = f;
  const bytes = bits / 8;
  if (!channels || !sampleRate || ![8, 16, 24, 32, 64].includes(bits)) throw new Error(`WAV ${bits} bit, ${channels} kênh: chưa đọc được`);
  if (format !== 1 && format !== 3) throw new Error(`WAV mã hoá kiểu ${format} (không phải PCM): chuyển sang PCM 16 bit`);
  const block = bytes * channels;
  const end = Math.min(buf.length, data.pos + data.len);
  const frames = Math.floor((end - data.pos) / block);
  const samples = new Float32Array(frames);
  const sample = (p) => {
    if (format === 3) return bits === 64 ? buf.readDoubleLE(p) : buf.readFloatLE(p);
    if (bits === 8) return (buf[p] - 128) / 128;
    if (bits === 16) return buf.readInt16LE(p) / 32768;
    if (bits === 24) return buf.readIntLE(p, 3) / 8388608;
    return buf.readInt32LE(p) / 2147483648;
  };
  for (let k = 0, p = data.pos; k < frames; k++, p += block) {
    let s = 0;
    for (let c = 0; c < channels; c++) s += sample(p + c * bytes);
    samples[k] = s / channels;
  }
  return { sampleRate, channels, samples, duration: frames / sampleRate };
}

/** PCM mono (−1…1) → WAV 16 bit. */
export function wavBytes(samples, sampleRate) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'latin1'); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8, 'latin1');
  buf.write('fmt ', 12, 'latin1'); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'latin1'); buf.writeUInt32LE(n * 2, 40);
  for (let k = 0; k < n; k++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[k] * 32767))), 44 + k * 2);
  return buf;
}

// ---------- MP3 ----------
const BITRATES = {   // kbps theo [phiên bản][lớp][chỉ số]; phiên bản 1 = MPEG-1, 2 = MPEG-2 và 2.5
  1: { 1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448], 2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384], 3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320] },
  2: { 1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], 3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] },
};
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };   // theo mã phiên bản trong đầu khung

/** Đầu khung MPEG audio tại p: { version, layer, bitrate (bps), sampleRate, samples, length, mono } hoặc null. */
export function mp3Frame(buf, p) {
  if (p + 4 > buf.length || buf[p] !== 0xff || (buf[p + 1] & 0xe0) !== 0xe0) return null;
  const vbits = (buf[p + 1] >> 3) & 3, lbits = (buf[p + 1] >> 1) & 3;
  if (vbits === 1 || lbits === 0) return null;
  const layer = 4 - lbits;
  const bi = (buf[p + 2] >> 4) & 15, si = (buf[p + 2] >> 2) & 3, pad = (buf[p + 2] >> 1) & 1;
  if (bi === 0 || bi === 15 || si === 3) return null;
  const v1 = vbits === 3;
  const bitrate = BITRATES[v1 ? 1 : 2][layer][bi] * 1000;
  const sampleRate = RATES[vbits][si];
  const samples = layer === 1 ? 384 : layer === 3 && !v1 ? 576 : 1152;
  const length = layer === 1 ? (Math.floor((12 * bitrate) / sampleRate) + pad) * 4 : Math.floor(((samples / 8) * bitrate) / sampleRate) + pad;
  return { version: v1 ? 1 : 2, layer, bitrate, sampleRate, samples, length, mono: ((buf[p + 3] >> 6) & 3) === 3, v1 };
}

/** Bỏ qua thẻ ID3v2 ở đầu tệp: vị trí bắt đầu âm thanh. */
function id3Skip(buf) {
  let p = 0;
  while (p + 10 <= buf.length && buf.toString('latin1', p, p + 3) === 'ID3') {
    const size = ((buf[p + 6] & 0x7f) << 21) | ((buf[p + 7] & 0x7f) << 14) | ((buf[p + 8] & 0x7f) << 7) | (buf[p + 9] & 0x7f);
    p += 10 + size + (buf[p + 5] & 0x10 ? 10 : 0);
  }
  return p;
}

/** buf: phần đầu tệp (≥ vài KB); size: kích thước cả tệp; tail: 128 byte cuối (thẻ ID3v1) nếu có. */
export function mp3Duration(buf, size = buf.length, tail = null) {
  let p = id3Skip(buf);
  let fr = null;
  // Tìm khung đầu hợp lệ: khung sau nó cũng phải bắt đầu bằng mã đồng bộ (tránh nhầm byte rác)
  for (const limit = Math.min(buf.length - 4, p + 64 * 1024); p <= limit; p++) {
    const f = mp3Frame(buf, p);
    if (!f || f.length < 21) continue;
    const next = mp3Frame(buf, p + f.length);
    if (next || p + f.length >= buf.length) { fr = f; break; }
  }
  if (!fr) return null;
  const side = fr.v1 ? (fr.mono ? 17 : 32) : (fr.mono ? 9 : 17);
  const x = p + 4 + side;
  const tag = buf.toString('latin1', x, x + 4);
  if ((tag === 'Xing' || tag === 'Info') && x + 12 <= buf.length) {
    const flags = buf.readUInt32BE(x + 4);
    if (flags & 1) {
      const frames = buf.readUInt32BE(x + 8);
      if (frames) {
        // Thẻ LAME (LAME, ffmpeg) sau các trường của Xing: độ trễ đầu và phần đệm cuối (12 + 12 bit) để ra thời lượng thật
        const lame = x + 8 + (flags & 1 ? 4 : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 100 : 0) + (flags & 8 ? 4 : 0);
        let trim = 0;
        if (lame + 24 <= buf.length && /^[A-Za-z]{4}/.test(buf.toString('latin1', lame, lame + 4))) {
          const d = lame + 21;
          trim = ((buf[d] << 4) | (buf[d + 1] >> 4)) + (((buf[d + 1] & 0x0f) << 8) | buf[d + 2]);
          if (trim >= frames * fr.samples) trim = 0;
        }
        return (frames * fr.samples - trim) / fr.sampleRate;
      }
    }
  }
  const v = p + 4 + 32;
  if (buf.toString('latin1', v, v + 4) === 'VBRI' && v + 18 <= buf.length) {
    const frames = buf.readUInt32BE(v + 14);
    if (frames) return (frames * fr.samples) / fr.sampleRate;
  }
  const tagBytes = tail && tail.length >= 128 && tail.toString('latin1', tail.length - 128, tail.length - 125) === 'TAG' ? 128 : 0;
  const audio = size - p - tagBytes;
  return audio > 0 && fr.bitrate ? (audio * 8) / fr.bitrate : null;
}

// ---------- MP4, M4A, MOV ----------
/** read(pos, len) → Buffer; tìm moov/mvhd trong các hộp cấp cao nhất. */
export function mp4Duration(read, size) {
  const box = (pos) => {
    const h = read(pos, 16);
    if (h.length < 8) return null;
    let len = h.readUInt32BE(0);
    const type = h.toString('latin1', 4, 8);
    let head = 8;
    if (len === 1 && h.length >= 16) { len = Number(h.readBigUInt64BE(8)); head = 16; } else if (len === 0) len = size - pos;
    return len >= head ? { type, len, head } : null;
  };
  for (let pos = 0; pos + 8 <= size;) {
    const b = box(pos);
    if (!b) return null;
    if (b.type === 'moov') {
      for (let q = pos + b.head; q + 8 <= pos + b.len;) {
        const c = box(q);
        if (!c) return null;
        if (c.type === 'mvhd') {
          const d = read(q + c.head, 32);
          const version = d[0];
          const timescale = version === 1 ? d.readUInt32BE(20) : d.readUInt32BE(12);
          const dur = version === 1 ? Number(d.readBigUInt64BE(24)) : d.readUInt32BE(16);
          return timescale ? dur / timescale : null;
        }
        q += c.len;
      }
      return null;
    }
    pos += b.len;
  }
  return null;
}

// ---------- FLAC ----------
export function flacDuration(buf) {
  if (buf.length < 42 || buf.toString('latin1', 0, 4) !== 'fLaC' || (buf[4] & 0x7f) !== 0) return null;
  const s = 8;   // STREAMINFO: 2+2 khối, 3+3 khung, rồi 20 bit tần số, 3 bit kênh, 5 bit độ sâu, 36 bit số mẫu
  const rate = (buf[s + 10] << 12) | (buf[s + 11] << 4) | (buf[s + 12] >> 4);
  const total = (buf[s + 13] & 0x0f) * 2 ** 32 + buf.readUInt32BE(s + 14);
  return rate && total ? total / rate : null;
}

// ---------- WebM, MKV (EBML) ----------
/** Mã số EBML tại p: id giữ nguyên các bit đánh dấu độ dài (tối đa 4 byte), kích thước bỏ bit đó (tối đa 8 byte; toàn bit 1 = chưa biết). */
function ebmlVint(buf, p, isId) {
  const b = buf[p];
  if (!b) return null;
  let len = 1;
  for (let m = 0x80; !(b & m); m >>= 1) len += 1;
  if (len > (isId ? 4 : 8) || p + len > buf.length) return null;
  const mask = 0xff >> len;
  let v = isId ? b : b & mask;
  let ones = (b & mask) === mask;
  for (let k = 1; k < len; k++) {
    v = v * 256 + buf[p + k];
    if (buf[p + k] !== 0xff) ones = false;
  }
  return { len, value: v, unknown: !isId && ones };
}

/** Duration (Segment → Info) của WebM/MKV trong phần đầu tệp; không có (vd. MediaRecorder ghi trực tiếp) hoặc nằm quá xa thì null. */
export function webmDuration(buf) {
  if (buf.length < 12 || buf.readUInt32BE(0) !== 0x1a45dfa3) return null;
  const info = (from, to) => {
    let scale = 1e6, dur = null;
    for (let p = from; p < to;) {
      const id = ebmlVint(buf, p, true), sz = id && ebmlVint(buf, p + id.len, false);
      if (!id || !sz || sz.unknown) return null;
      const body = p + id.len + sz.len;
      if (body + sz.value > buf.length) return null;
      if (id.value === 0x2ad7b1) { scale = 0; for (let k = 0; k < sz.value; k++) scale = scale * 256 + buf[body + k]; }
      else if (id.value === 0x4489) dur = sz.value === 4 ? buf.readFloatBE(body) : sz.value === 8 ? buf.readDoubleBE(body) : null;
      p = body + sz.value;
    }
    return Number.isFinite(dur) && dur > 0 && scale > 0 ? (dur * scale) / 1e9 : null;
  };
  const segment = (from, to) => {
    for (let p = from; p < to;) {
      const id = ebmlVint(buf, p, true), sz = id && ebmlVint(buf, p + id.len, false);
      if (!id || !sz) return null;
      const body = p + id.len + sz.len;
      if (id.value === 0x1549a966) return sz.unknown ? null : info(body, Math.min(to, body + sz.value));
      if (sz.unknown) return null;
      p = body + sz.value;
    }
    return null;
  };
  for (let p = 0; p < buf.length;) {
    const id = ebmlVint(buf, p, true), sz = id && ebmlVint(buf, p + id.len, false);
    if (!id || !sz) return null;
    const body = p + id.len + sz.len;
    if (id.value === 0x18538067) return segment(body, sz.unknown ? buf.length : Math.min(buf.length, body + sz.value));
    if (sz.unknown) return null;
    p = body + sz.value;
  }
  return null;
}

/** Thời lượng (giây) của tệp nghe hoặc video theo phần đầu tệp; không đọc được thì null. */
export function mediaDuration(file) {
  let r;
  try { r = reader(file); } catch { return null; }
  try {
    const head = r.read(0, HEAD);
    const kind = head.toString('latin1', 0, 4);
    if (kind === 'RIFF') return wavDuration(head, r.size);
    if (kind === 'fLaC') return flacDuration(head);
    if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return webmDuration(head);
    if (head.length >= 12 && ['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].includes(head.toString('latin1', 4, 8))) return mp4Duration(r.read, r.size);
    if (kind.startsWith('ID3') || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) || /\.mp3$/i.test(file)) {
      return mp3Duration(head, r.size, r.size >= 128 ? r.read(r.size - 128, 128) : null);
    }
    return null;
  } catch {
    return null;
  } finally {
    r.close();
  }
}
