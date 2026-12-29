/** Đóng gói (`packExam`), cài đặt (`installExamPack`) và gộp giữ dữ liệu cục bộ (`mergeLocalSession`) cho gói đề thi thử (.zip). */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { crc32Update, crc32End, findEnd, parseCentralDir, printOf } from './zip.mjs';
import { renameAtomicSync } from './fs-atomic.mjs';

export const KIND = 'nhip-goi-de';
export const MANIFEST = 'nhip-goi-de.json';
export const ID_RE = /^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,60}$/;
const FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(?:wav|mp3|m4a|png|jpe?g|webp|pdf)$/i;
const MB = 1024 * 1024;
const MAX_SESSION = 48 * MB;
const MAX_LESSON = 1 * MB;
const MAX_ZIP = 2 * 1024 * MB;

const bad = (msg) => { const e = new Error(msg); e.status = 400; return e; };

function fileCrc(file) {
  return new Promise((resolve, reject) => {
    let crc = 0xffffffff;
    let size = 0;
    const rs = fs.createReadStream(file);
    rs.on('data', (c) => { crc = crc32Update(c, crc); size += c.length; });
    rs.on('error', reject);
    rs.on('end', () => resolve({ crc: crc32End(crc), size }));
  });
}

function writeBuf(stream, buf) {
  return new Promise((resolve, reject) => {
    stream.write(buf, (e) => (e ? reject(e) : resolve()));
  });
}

function pipeFile(stream, file) {
  return new Promise((resolve, reject) => {
    const rs = fs.createReadStream(file);
    let done = false;
    const onFail = (err) => { if (done) return; done = true; rs.destroy(); stream.off('error', onFail); reject(err); };
    const onEnd = () => { if (done) return; done = true; stream.off('error', onFail); resolve(); };
    rs.on('error', onFail);
    stream.on('error', onFail);
    rs.on('end', onEnd);
    rs.on('data', (c) => {
      if (done) return;
      if (!stream.write(c)) { rs.pause(); stream.once('drain', () => { if (!done) rs.resume(); }); }
    });
  });
}

function magicOk(name, buf) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png') return buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG';
  if (ext === '.webp') return buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  if (ext === '.jpg' || ext === '.jpeg') return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === '.wav') return buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE';
  if (ext === '.mp3') return buf.length > 3 && (buf.toString('latin1', 0, 3) === 'ID3' || buf[0] === 0xff);
  if (ext === '.pdf') return buf.length > 5 && buf.toString('latin1', 0, 5) === '%PDF-';
  if (ext === '.m4a') return buf.length > 8 && buf.toString('latin1', 4, 8) === 'ftyp';
  return false;
}

function collectRefs(node, id, out) {
  if (typeof node === 'string') {
    const m = /^tai-lieu\/([^/"\\]+)\/([^/"\\]+)$/.exec(node);
    if (!m) return;
    if (m[1] !== id) throw bad(`đường dẫn tai-lieu không thuộc buổi ${id}: ${node.slice(0, 160)}`);
    if (!FILE_RE.test(m[2])) throw bad(`tên tệp không được phép: ${m[2]}`);
    out.add(m[2]);
    return;
  }
  if (Array.isArray(node)) { for (const x of node) collectRefs(x, id, out); return; }
  if (node && typeof node === 'object') for (const v of Object.values(node)) collectRefs(v, id, out);
}

/**
 * Tài liệu tham khảo (resources) chỉ đi cùng gói khi đề hay bài chép của buổi cũng dùng tệp đó: PDF cả cuốn, tệp Word, khoá đáp án… mà
 * không bài nào trỏ tới thì bỏ khỏi bản trong gói. Trả { json, skipped: [tên tệp] }; buổi trên máy không đổi.
 */
function withoutSpareFiles(json, id) {
  const skipped = [];
  if (!json || typeof json !== 'object' || !Array.isArray(json.resources)) return { json, skipped };
  const used = new Set();
  collectRefs({ ...json, resources: null }, id, used);
  const prefix = `tai-lieu/${id}/`;
  const resources = json.resources.filter((r) => {
    const own = r && typeof r === 'object' ? Object.values(r).find((v) => typeof v === 'string' && v.startsWith(prefix)) : null;
    const name = own ? own.slice(prefix.length) : '';
    if (!name || used.has(name)) return true;
    skipped.push(name);
    return false;
  });
  return { json: skipped.length ? { ...json, resources } : json, skipped };
}

function checkSession(json, id) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw bad('session.json phải là một đối tượng');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(json.date || ''))) throw bad('session.json thiếu ngày dạng YYYY-MM-DD');
  if (typeof json.title !== 'string' || json.title.length < 3) throw bad('session.json thiếu tiêu đề');
  if (!Array.isArray(json.exercises) || !json.exercises.length) throw bad('session.json không có bài tập');
  const refs = new Set();
  collectRefs(json, id, refs);
  const questions = json.exercises.reduce((n, ex) => n + (Array.isArray(ex && ex.questions) ? ex.questions.length : 0), 0);
  return { refs, exercises: json.exercises.length, questions, title: json.title };
}

/** Đọc thư mục trung tâm của zip trên đĩa (không nạp cả tệp). */
function listZip(zipPath) {
  const fd = fs.openSync(zipPath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    if (size < 22 || size > MAX_ZIP) throw bad(size > MAX_ZIP ? 'gói đề lớn hơn 2 GB' : 'không phải tệp ZIP');
    const tailLen = Math.min(size, 256 * 1024);
    const tail = Buffer.alloc(tailLen);
    if (fs.readSync(fd, tail, 0, tailLen, size - tailLen) !== tailLen) throw bad('không đọc được cuối tệp ZIP');
    const end = findEnd(tail);
    if (end < 0) throw bad('không phải tệp ZIP');
    const count = tail.readUInt16LE(end + 10);
    const cdSize = tail.readUInt32LE(end + 12);
    const cdOff = tail.readUInt32LE(end + 16);
    if (count === 0xffff || cdOff === 0xffffffff) throw bad('tệp ZIP64 chưa được hỗ trợ');
    if (count > 20000) throw bad('gói đề có quá nhiều tệp');
    const MAX_CD = 64 * MB;
    if (cdSize > MAX_CD || cdOff > size || cdSize > size - cdOff) throw bad('thư mục zip bị hỏng');
    const cd = Buffer.alloc(cdSize);
    if (fs.readSync(fd, cd, 0, cdSize, cdOff) !== cdSize) throw bad('thư mục zip bị hỏng');
    return parseCentralDir(cd, count, { onError: (msg) => bad(msg) });
  } finally { fs.closeSync(fd); }
}

function extractStored(zipPath, entry, dest) {
  const fd = fs.openSync(zipPath, 'r');
  let out = -1;
  try {
    out = fs.openSync(dest, 'wx');
    const local = Buffer.alloc(30);
    if (fs.readSync(fd, local, 0, 30, entry.offset) !== 30 || local.readUInt32LE(0) !== 0x04034b50) throw bad(`mục ${entry.name} hỏng`);
    if (local.readUInt16LE(8) !== 0) throw bad(`mục ${entry.name} không phải dạng lưu thẳng (gói đề chỉ dùng ZIP stored)`);
    let pos = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    let left = entry.size;
    let crc = 0xffffffff;
    const buf = Buffer.alloc(1024 * 1024);
    while (left) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, left), pos);
      if (!n) throw bad(`mục ${entry.name} ngắn hơn khai báo`);
      const slice = buf.subarray(0, n);
      crc = crc32Update(slice, crc);
      fs.writeSync(out, slice);
      pos += n;
      left -= n;
    }
    if (crc32End(crc) !== entry.crc) throw bad(`mục ${entry.name} sai mã CRC`);
  } catch (e) {
    if (out >= 0) { fs.closeSync(out); out = -1; }
    fs.rmSync(dest, { force: true });
    throw e;
  } finally {
    fs.closeSync(fd);
    if (out >= 0) fs.closeSync(out);
  }
}

function readStored(zipPath, entry, max) {
  if (entry.size > max) throw bad(`${entry.name} quá lớn`);
  const fd = fs.openSync(zipPath, 'r');
  try {
    const fileSize = fs.fstatSync(fd).size;
    if (entry.offset + 30 > fileSize) throw bad(`${entry.name} bị cắt cụt`);
    const local = Buffer.alloc(30);
    if (fs.readSync(fd, local, 0, 30, entry.offset) !== 30) throw bad(`${entry.name} không đọc được`);
    if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(8) !== 0) throw bad(`${entry.name} không đọc được`);
    const start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    if (start + entry.size > fileSize) throw bad(`${entry.name} ngắn hơn khai báo`);
    const buf = Buffer.alloc(entry.size);
    if (fs.readSync(fd, buf, 0, entry.size, start) !== entry.size) throw bad(`${entry.name} ngắn hơn khai báo`);
    const crc = crc32End(crc32Update(buf));
    if (crc !== entry.crc) throw bad(`${entry.name} sai mã CRC`);
    return buf;
  } finally { fs.closeSync(fd); }
}

/**
 * Gói một buổi. sessionDir có session.json và lesson.md. mediaDir là tai-lieu/<id>/.
 * Chỉ đưa tệp mà session.json đang trỏ tới.
 */
export async function packExam({ sessionDir, mediaDir, out, now = new Date(), onFile = null }) {
  const dir = path.resolve(sessionDir);
  const raw = fs.readFileSync(path.join(dir, 'session.json'), 'utf8');
  if (Buffer.byteLength(raw) > MAX_SESSION) throw bad('session.json quá lớn');
  const id = path.basename(dir);
  if (!ID_RE.test(id)) throw bad(`mã buổi không hợp lệ: ${id}`);
  const { json, skipped } = withoutSpareFiles(JSON.parse(raw), id);
  const text = skipped.length ? `${JSON.stringify(json, null, 2)}\n` : raw;
  const info = checkSession(json, id);
  const lessonPath = path.join(dir, 'lesson.md');
  const lesson = fs.existsSync(lessonPath) ? fs.readFileSync(lessonPath) : null;
  if (lesson && lesson.length > MAX_LESSON) throw bad('lesson.md quá lớn');
  const files = [];
  for (const name of [...info.refs].sort()) {
    const abs = path.join(mediaDir, name);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw bad(`thiếu tệp ${name} trong ${mediaDir}`);
    const head = Buffer.alloc(16);
    const fd = fs.openSync(abs, 'r');
    try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
    if (!magicOk(name, head)) throw bad(`tệp ${name} không đúng loại (ảnh, âm thanh hoặc PDF)`);
    files.push({ name: `media/${name}`, path: abs });
  }
  const manifest = {
    kind: KIND, version: 1, id, title: info.title, exercises: info.exercises, questions: info.questions,
    files: files.length, createdAt: now.toISOString(),
  };
  const textEntries = [
    { name: MANIFEST, data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8') },
    { name: 'session.json', data: Buffer.from(text.endsWith('\n') ? text : `${text}\n`, 'utf8') },
  ];
  if (lesson) textEntries.push({ name: 'lesson.md', data: lesson });
  const dest = path.resolve(out);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  const stream = fs.createWriteStream(tmp);
  const centrals = [];
  let offset = 0;
  const all = [...textEntries.map((e) => ({ ...e, path: null })), ...files];
  try {
    let n = 0;
    for (const e of all) {
      const hashed = e.path ? await fileCrc(e.path) : { crc: crc32End(crc32Update(e.data)), size: e.data.length };
      if (offset > 0xfffffff0) throw bad('gói đề vượt quá 4 GB');
      const nameBuf = Buffer.from(e.name, 'utf8');
      const flags = /[^\x20-\x7e]/.test(e.name) ? 0x0800 : 0;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(flags, 6);
      local.writeUInt16LE(0, 8);
      local.writeUInt16LE(0, 10);
      local.writeUInt16LE(33, 12);
      local.writeUInt32LE(hashed.crc, 14);
      local.writeUInt32LE(hashed.size, 18);
      local.writeUInt32LE(hashed.size, 22);
      local.writeUInt16LE(nameBuf.length, 26);
      local.writeUInt16LE(0, 28);
      await writeBuf(stream, local);
      await writeBuf(stream, nameBuf);
      if (e.path) await pipeFile(stream, e.path);
      else await writeBuf(stream, e.data);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 4);
      central.writeUInt16LE(20, 6);
      central.writeUInt16LE(flags, 8);
      central.writeUInt16LE(0, 10);
      central.writeUInt16LE(0, 12);
      central.writeUInt16LE(33, 14);
      central.writeUInt32LE(hashed.crc, 16);
      central.writeUInt32LE(hashed.size, 20);
      central.writeUInt32LE(hashed.size, 24);
      central.writeUInt16LE(nameBuf.length, 28);
      central.writeUInt32LE(offset, 42);
      centrals.push(central, nameBuf);
      offset += 30 + nameBuf.length + hashed.size;
      n++;
      if (onFile && e.path) onFile(n, all.length, e.name);
    }
    const cd = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(all.length, 8);
    end.writeUInt16LE(all.length, 10);
    end.writeUInt32LE(cd.length, 12);
    end.writeUInt32LE(offset, 16);
    await writeBuf(stream, cd);
    await writeBuf(stream, end);
    await new Promise((resolve, reject) => stream.end((e) => (e ? reject(e) : resolve())));
    renameAtomicSync(tmp, dest);
  } catch (e) {
    stream.destroy();
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  const bytes = fs.statSync(dest).size;
  return { out: dest, bytes, id, title: info.title, exercises: info.exercises, questions: info.questions, files: files.length, skipped };
}

/**
 * Nhập lại gói đề vào buổi đã có (cập nhật, cài đè): gói là bản chính, nhưng phần máy đã có mà gói để trống thì GIỮ
 * (lời giải, lời thoại AI viết thêm sau khi đóng gói; đáp án người học tự điền). Khớp câu theo id bài + id câu.
 * Đổi `pack` tại chỗ. → { kept: { explain, transcript, answer }, answersChanged, localOnly: [id bài chỉ có trên máy] }.
 */
export function mergeLocalSession(pack, local) {
  const kept = { explain: 0, transcript: 0, answer: 0 };
  let answersChanged = 0;
  const has = (v) => v != null && String(v).trim() !== '';
  const mine = new Map();
  for (const ex of (local && local.exercises) || []) for (const q of ex.questions || []) mine.set(`${ex.id}\u0000${q.id}`, q);
  const packIds = new Set();
  for (const ex of pack.exercises || []) {
    packIds.add(ex.id);
    for (const q of ex.questions || []) {
      const o = mine.get(`${ex.id}\u0000${q.id}`);
      if (!o) continue;
      for (const k of ['explain', 'transcript']) if (!has(q[k]) && has(o[k])) { q[k] = o[k]; kept[k] += 1; }
      if (q.answer == null && o.answer != null) {
        q.answer = o.answer;
        if (o.answerSource) q.answerSource = o.answerSource;
        kept.answer += 1;
      } else if (q.answer != null && o.answer != null && JSON.stringify(q.answer) !== JSON.stringify(o.answer)) answersChanged += 1;
    }
  }
  const localOnly = ((local && local.exercises) || []).map((ex) => ex.id).filter((x) => !packIds.has(x));
  return { kept, answersChanged, localOnly };
}

/** Dọn thư mục giải nén dở .tmp/de-nhap-* (máy tắt giữa lúc nhập). Chỉ gọi khi chắc chắn không có lần nhập nào đang chạy. */
export function sweepExamStage(root) {
  const tmp = path.join(root, '.tmp');
  let n = 0;
  let items = [];
  try { items = fs.readdirSync(tmp, { withFileTypes: true }); } catch { return 0; }
  for (const d of items) if (d.isDirectory() && /^de-nhap-[0-9a-f]{8}$/.test(d.name)) { try { fs.rmSync(path.join(tmp, d.name), { recursive: true, force: true }); n += 1; } catch { /* lần sau */ } }
  return n;
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/**
 * Giải gói vào content/sessions/<id> và tai-lieu/<id>, rồi gọi build() nếu có.
 * Buổi đã có thì đổi tên thành _cu-<ngày giờ>-<id> (thư mục _ không vào bản build).
 * onProgress(bước, xong, tổng): 'unpack' theo tệp, rồi 'build'. Tệp mô tả được cất cạnh session.json để lần sau so mới hay cũ (pack-info.mjs).
 */
export async function installExamPack(zipPath, { root, build = null, now = new Date(), onProgress = () => {} }) {
  const entries = listZip(zipPath);
  let totalUncompressed = 0;
  const seenLower = new Set();
  for (const e of entries) {
    totalUncompressed += e.size;
    if (totalUncompressed > MAX_ZIP) throw bad('gói đề giải nén vượt quá 2 GB');
    const low = e.name.toLowerCase();
    if (seenLower.has(low)) throw bad(`gói có mục trùng tên (không phân biệt hoa/thường): ${e.name}`);
    seenLower.add(low);
  }
  const byName = new Map(entries.map((e) => [e.name, e]));
  const manE = byName.get(MANIFEST);
  const sesE = byName.get('session.json');
  if (!manE || !sesE) throw bad('gói đề thiếu nhip-goi-de.json hoặc session.json');
  let manifest;
  try { manifest = JSON.parse(readStored(zipPath, manE, MB).toString('utf8')); } catch (e) { if (e.status) throw e; throw bad('nhip-goi-de.json không phải JSON'); }
  if (!manifest || manifest.kind !== KIND) throw bad('không phải gói đề của Nhịp');
  if (manifest.version !== 1) throw bad(`gói đề làm bằng bản Nhịp mới hơn (phiên bản gói ${String(manifest.version).slice(0, 20)}): cập nhật Nhịp rồi nhập lại`);
  const id = String(manifest.id || '');
  if (!ID_RE.test(id)) throw bad('mã buổi trong gói không hợp lệ');
  const sessionBuf = readStored(zipPath, sesE, MAX_SESSION);
  let json;
  try { json = JSON.parse(sessionBuf.toString('utf8')); } catch { throw bad('session.json không phải JSON'); }
  const info = checkSession(json, id);
  const mediaEntries = entries.filter((e) => e.name.startsWith('media/'));
  const names = new Set(mediaEntries.map((e) => e.name.slice('media/'.length)));
  for (const n of names) if (!FILE_RE.test(n) || n.includes('/') || n.includes('..')) throw bad(`tên tệp không được phép: ${n}`);
  for (const n of info.refs) if (!names.has(n)) throw bad(`gói thiếu tệp ${n}`);
  for (const n of names) if (!info.refs.has(n)) throw bad(`gói có tệp không được buổi dùng: ${n}`);
  const lessonE = byName.get('lesson.md');
  const allowed = new Set([MANIFEST, 'session.json', 'lesson.md', ...[...names].map((n) => `media/${n}`)]);
  for (const e of entries) if (!allowed.has(e.name)) throw bad(`gói có mục lạ: ${e.name}`);

  const stage = path.join(root, '.tmp', `de-nhap-${crypto.randomBytes(4).toString('hex')}`);
  const stageSession = path.join(stage, 'session');
  const stageMedia = path.join(stage, 'media');
  fs.mkdirSync(stageSession, { recursive: true });
  fs.mkdirSync(stageMedia, { recursive: true });
  const sessionDest = path.join(root, 'content', 'sessions', id);
  const mediaDest = path.join(root, 'tai-lieu', id);
  const mark = stamp(now);
  const sessionBak = path.join(root, 'content', 'sessions', `_cu-${mark}-${id}`);
  const mediaBak = path.join(root, 'tai-lieu', `_cu-${mark}-${id}`);
  let movedSession = false;
  let movedMedia = false;
  let backedSession = false;
  let backedMedia = false;
  let mergeInfo = null;
  try {
    // Buổi đã có trên máy: gộp phần máy có mà gói để trống (bản cũ nguyên vẹn vẫn được đổi tên thành _cu-… như trước)
    let merge = null;
    const localFile = path.join(sessionDest, 'session.json');
    if (fs.existsSync(localFile)) {
      let local = null;
      try { local = JSON.parse(fs.readFileSync(localFile, 'utf8')); } catch { local = null; }
      if (local) merge = mergeLocalSession(json, local);
    }
    const keptAny = merge && (merge.kept.explain || merge.kept.transcript || merge.kept.answer);
    fs.writeFileSync(path.join(stageSession, 'session.json'), keptAny ? `${JSON.stringify(json, null, 2)}\n` : sessionBuf);
    mergeInfo = merge;
    if (lessonE) fs.writeFileSync(path.join(stageSession, 'lesson.md'), readStored(zipPath, lessonE, MAX_LESSON));
    const sums = entries.map((e) => [e.name, e.size, e.crc]);
    fs.writeFileSync(path.join(stageSession, MANIFEST), `${JSON.stringify({ ...manifest, importedAt: now.toISOString(), print: printOf(sums, MANIFEST), crc: Object.fromEntries(sums.map(([n, , c]) => [n, c])) })}\n`);
    let done = 0;
    onProgress('unpack', 0, mediaEntries.length);
    for (const e of mediaEntries) {
      const name = e.name.slice('media/'.length);
      await extractStored(zipPath, e, path.join(stageMedia, name));
      const head = Buffer.alloc(16);
      const fd = fs.openSync(path.join(stageMedia, name), 'r');
      try { fs.readSync(fd, head, 0, 16, 0); } finally { fs.closeSync(fd); }
      if (!magicOk(name, head)) throw bad(`tệp ${name} không đúng loại (ảnh, âm thanh hoặc PDF)`);
      onProgress('unpack', done += 1, mediaEntries.length);
      if (done % 8 === 0) await new Promise((r) => setImmediate(r));   // nhường lượt: máy chủ vẫn trả lời được tiến độ và các cửa sổ khác
    }
    fs.mkdirSync(path.dirname(sessionDest), { recursive: true });
    fs.mkdirSync(path.dirname(mediaDest), { recursive: true });
    if (fs.existsSync(sessionDest)) { renameAtomicSync(sessionDest, sessionBak); backedSession = true; }
    if (fs.existsSync(mediaDest)) { renameAtomicSync(mediaDest, mediaBak); backedMedia = true; }
    renameAtomicSync(stageSession, sessionDest); movedSession = true;
    renameAtomicSync(stageMedia, mediaDest); movedMedia = true;
    if (build) {
      onProgress('build', 0, 1);
      const built = await build();
      if (!built || built.ok === false) {
        const e = bad(built && built.message ? built.message : 'build nội dung thất bại');
        e.code = 'BUILD_FAILED'; // trang nhập gói báo bằng lời thường: đề trong gói có lỗi, đề cũ giữ nguyên
        throw e;
      }
    }
  } catch (e) {
    try { if (movedMedia && fs.existsSync(mediaDest)) fs.rmSync(mediaDest, { recursive: true, force: true }); } catch { /* giữ luồng khôi phục */ }
    try { if (movedSession && fs.existsSync(sessionDest)) fs.rmSync(sessionDest, { recursive: true, force: true }); } catch { /* giữ luồng khôi phục */ }
    try { if (backedSession && fs.existsSync(sessionBak) && !fs.existsSync(sessionDest)) renameAtomicSync(sessionBak, sessionDest); } catch { /* không để lỗi chặn khôi phục mediaBak */ }
    try { if (backedMedia && fs.existsSync(mediaBak) && !fs.existsSync(mediaDest)) renameAtomicSync(mediaBak, mediaDest); } catch { /* giữ luồng khôi phục */ }
    throw e;
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
  return {
    id, title: info.title, exercises: info.exercises, questions: info.questions, files: names.size,
    backup: backedSession || backedMedia ? `_cu-${mark}-${id}` : null,
    kept: mergeInfo ? mergeInfo.kept : { explain: 0, transcript: 0, answer: 0 },
    answersChanged: mergeInfo ? mergeInfo.answersChanged : 0,
    localOnly: mergeInfo ? mergeInfo.localOnly : [],
  };
}
