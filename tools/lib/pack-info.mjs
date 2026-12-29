/**
 * So một gói (.zip đề hoặc sách) với bản đang cài: chưa có, giống hệt, mới hơn, cũ hơn hay khác. Chỉ đọc.
 * Nơi cài ghi lại { createdAt, importedAt, print, crc } trong tệp mô tả cạnh dữ liệu; bản cài từ Nhịp cũ chưa có thì so bằng cỡ tệp.
 */
import fs from 'node:fs';
import path from 'node:path';
import { crc32, printOf } from './zip.mjs';
import { KIND as EXAM, MANIFEST as EXAM_MANIFEST, ID_RE } from './exam-pack.mjs';
import { KIND as BOOK, MANIFEST as BOOK_MANIFEST, BOOKS, bookOf, parseCatalogJs } from './visual-dict-pack.mjs';

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const iso = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Cỡ các tệp ngay trong thư mục: Map<tên, cỡ>. */
function sizes(dir, prefix = '') {
  const out = new Map();
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of items) if (d.isFile()) { try { out.set(prefix + d.name, fs.statSync(path.join(dir, d.name)).size); } catch { /* vừa bị xoá */ } }
  return out;
}

/** Tệp trong gói so với tệp trên máy; crc (nếu nơi cài có ghi) bắt được cả tệp đổi ruột mà cỡ không đổi. */
function diffFiles(files, disk, crc) {
  let changed = 0, added = 0;
  const names = new Set();
  for (const [name, size, sum] of files) {
    names.add(name);
    if (!disk.has(name)) added += 1;
    else if (disk.get(name) !== size || (crc && crc[name] != null && crc[name] !== sum)) changed += 1;
  }
  return { changed, added, removed: [...disk.keys()].filter((n) => !names.has(n)).length };
}

/** Cũ hay mới theo ngày tạo gói; bản trên máy không ghi ngày thì chỉ chắc được khi gói tạo sau lúc cài. */
function byDate(pack, have) {
  const a = Date.parse(pack.createdAt || ''), h = Date.parse(have.createdAt || '');
  if (Number.isFinite(a) && Number.isFinite(h)) return a > h ? 'newer' : a < h ? 'older' : 'different';
  if (Number.isFinite(a) && !Number.isFinite(h) && a > Date.parse(have.importedAt || '')) return 'newer';
  return 'different';
}

function checkExam(root, manifest, entries) {
  const id = String(manifest.id || '');
  if (!ID_RE.test(id)) throw bad('mã buổi trong gói không hợp lệ');
  const media = entries.filter(([n]) => n.startsWith('media/')).map(([n, s, c]) => [n.slice(6), s, c]);
  const pack = { title: String(manifest.title || id), exercises: Number(manifest.exercises) || 0, questions: Number(manifest.questions) || 0, files: media.length, createdAt: iso(manifest.createdAt) };
  const file = path.join(root, 'content', 'sessions', id, 'session.json');
  const local = json(file);
  if (!isObj(local)) return { kind: 'de', id, state: 'new', pack, have: null, diff: null };
  const note = json(path.join(path.dirname(file), EXAM_MANIFEST));
  const rec = isObj(note) && note.print ? note : null;
  const ex = Array.isArray(local.exercises) ? local.exercises : [];
  const disk = sizes(path.join(root, 'tai-lieu', id));
  const have = {
    title: String(local.title || id), exercises: ex.length, questions: ex.reduce((n, e) => n + (Array.isArray(e && e.questions) ? e.questions.length : 0), 0), files: disk.size,
    createdAt: rec ? iso(rec.createdAt) : null, importedAt: rec ? iso(rec.importedAt) : fs.statSync(file).mtime.toISOString(),
  };
  const ses = entries.find(([n]) => n === 'session.json');
  const text = !!ses && (rec && rec.crc ? rec.crc['session.json'] !== ses[2] : crc32(fs.readFileSync(file)) !== ses[2]);
  const crc = rec && rec.crc ? Object.fromEntries(Object.entries(rec.crc).map(([k, v]) => [k.replace(/^media\//, ''), v])) : null;
  const diff = { ...diffFiles(media, disk, crc), text };
  const clean = !diff.changed && !diff.added;
  const same = rec ? rec.print === printOf(entries, EXAM_MANIFEST) : clean && !diff.removed && !text;
  return { kind: 'de', id, state: same ? (clean ? 'same' : 'repair') : byDate(pack, have), pack, have, diff };
}

function checkBooks(root, manifest, entries) {
  const one = manifest.book == null ? null : String(manifest.book);
  if (one && !BOOKS.includes(one)) throw bad(`sách "${one.slice(0, 40)}" không có (chỉ ${BOOKS.join(', ')})`);
  const images = entries.filter(([n]) => /^(?:vi|crops|pages)\/[^/]+$/.test(n));
  const pack = { title: String(manifest.source || ''), book: one, words: Number(manifest.words) || 0, files: images.length, createdAt: iso(manifest.createdAt) };
  const dir = path.join(root, 'tai-lieu', 'visual-toeic');
  let cat = null;
  try { cat = parseCatalogJs(fs.readFileSync(path.join(dir, 'catalog.js'), 'utf8')); } catch { cat = null; }
  const stages = cat && Array.isArray(cat.stages) ? cat.stages : [];
  const here = [...new Set(stages.map(bookOf))];
  const packStages = new Set((Array.isArray(manifest.stages) ? manifest.stages : []).map(Number));
  // Gói một cuốn giữ cuốn kia; gói cả bộ thay hết, cuốn không có trong gói sẽ mất khỏi Từ điển Hình ảnh
  const keeps = one ? here.filter((x) => x !== one) : [];
  const loses = one ? [] : here.filter((x) => !stages.some((s) => bookOf(s) === x && packStages.has(Number(s.stage))));
  const base = { kind: 'sach', pack, keeps, loses };
  const covered = one ? here.filter((x) => x === one) : here;
  if (!covered.length) return { ...base, state: 'new', have: null, diff: null };
  const m = json(path.join(dir, BOOK_MANIFEST)) || {};
  const recOf = (x) => (isObj(m.books) && isObj(m.books[x]) ? m.books[x]
    : m.book == null || m.book === x ? { createdAt: m.createdAt, importedAt: m.importedAt, words: m.words, files: m.files } : {});
  const print = printOf(entries, BOOK_MANIFEST);
  const recs = covered.map(recOf);
  const rec = recs.find((r) => r.print === print) || recs.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0];
  const ids = new Set(stages.filter((s) => covered.includes(bookOf(s))).map((s) => Number(s.stage)));
  const have = {
    title: covered.join(' + '), words: (cat.words || []).filter((w) => ids.has(Number(w.stage))).length, files: Number(rec.files) || 0,
    createdAt: iso(rec.createdAt), importedAt: iso(rec.importedAt),
  };
  const disk = new Map(['vi', 'crops', 'pages'].flatMap((d) => [...sizes(path.join(dir, d), `${d}/`)]));
  const d = diffFiles(images, disk, rec.crc);
  const clean = !d.changed && !d.added;
  const cat0 = entries.find(([n]) => n === 'catalog.js');
  // Bản cài từ Nhịp cũ không ghi CRC: ảnh y hệt mà gói khác thì chỉ có thể khác ở chữ, vị trí từ
  const diff = { changed: d.changed, added: d.added, removed: 0, text: rec.crc && cat0 ? rec.crc['catalog.js'] !== cat0[2] : clean };
  const same = rec.print ? rec.print === print : have.createdAt ? have.createdAt === pack.createdAt && Number(rec.words) === pack.words && Number(rec.files) === pack.files : clean && have.words === pack.words;
  return { ...base, state: same ? (clean ? 'same' : 'repair') : byDate(pack, have), have, diff };
}

/**
 * manifest: tệp mô tả trong gói; entries: [[tên, cỡ, crc]] mọi mục của zip (trình duyệt đọc từ cuối tệp, chưa cần gửi gói).
 * → { kind: 'de' | 'sach', state: 'new' | 'same' | 'repair' | 'newer' | 'older' | 'different', pack, have, diff: { changed, added, removed, text }, … }.
 * 'repair': đúng bản đang có nhưng vài tệp trên máy thiếu hoặc đã đổi, nhập lại để chữa.
 */
export function checkPack(root, { manifest, entries } = {}) {
  if (!isObj(manifest) || !Array.isArray(entries) || entries.length > 20000) throw bad('mô tả gói không hợp lệ');
  if (!entries.every((e) => Array.isArray(e) && typeof e[0] === 'string' && e[0].length <= 300 && Number.isFinite(e[1]) && Number.isFinite(e[2]))) throw bad('danh sách tệp trong gói không hợp lệ');
  if (manifest.kind === EXAM) return checkExam(root, manifest, entries);
  if (manifest.kind === BOOK) return checkBooks(root, manifest, entries);
  throw bad('không phải gói đề hay gói sách của Nhịp');
}

// ---------- Bản cũ giữ lại sau mỗi lần cập nhật ----------
const OLD_EXAM = /^_cu-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,60})$/;
const OLD_BOOK = /^visual-toeic\.cu-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-\d+)?$/;
const timeOf = (m) => new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString();

function dirBytes(dir) {
  let n = 0, items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const d of items) { const f = path.join(dir, d.name); if (d.isDirectory()) n += dirBytes(f); else if (d.isFile()) { try { n += fs.statSync(f).size; } catch { /* vừa bị xoá */ } } }
  return n;
}
const oldDirs = (root, name) => [path.join(root, 'content', 'sessions', name), path.join(root, 'tai-lieu', name)].filter((d) => { try { return fs.lstatSync(d).isDirectory(); } catch { return false; } });

/** Các bản cũ do lần nhập gói để lại, mới trước: [{ name, kind, title, at, bytes }]. */
export function oldCopies(root) {
  const names = new Set();
  for (const d of [['content', 'sessions'], ['tai-lieu']]) { try { for (const n of fs.readdirSync(path.join(root, ...d))) if (OLD_EXAM.test(n) || OLD_BOOK.test(n)) names.add(n); } catch { /* chưa có thư mục */ } }
  return [...names].map((name) => {
    const dirs = oldDirs(root, name), exam = OLD_EXAM.exec(name);
    const title = exam ? String((json(path.join(root, 'content', 'sessions', name, 'session.json')) || {}).title || exam[7]) : 'Từ điển Hình ảnh';
    return { name, kind: exam ? 'de' : 'sach', title, at: timeOf(exam || OLD_BOOK.exec(name)), bytes: dirs.reduce((n, d) => n + dirBytes(d), 0) };
  }).sort((a, b) => a.kind.localeCompare(b.kind) || b.at.localeCompare(a.at));
}

/** Xoá một bản cũ theo tên (chỉ nhận đúng dạng tên Nhịp tự đặt, không nhận đường dẫn). */
export function removeOldCopy(root, name) {
  const n = String(name || '');
  const dirs = OLD_EXAM.test(n) || OLD_BOOK.test(n) ? oldDirs(root, n) : [];
  if (!dirs.length) throw bad('không phải bản cũ của gói đề hay gói sách');
  const bytes = dirs.reduce((x, d) => x + dirBytes(d), 0);
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  return { name: n, bytes };
}
