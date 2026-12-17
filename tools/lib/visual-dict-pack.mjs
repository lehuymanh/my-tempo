/**
 * Gói sách Từ điển Hình ảnh (4800 Visual TOEIC Words): xuất từ máy dựng sách, nhập vào bản Nhịp đã cài.
 *
 * Dữ liệu sách do người học tự dựng từ bản sách của chính họ (tools/visual-dict.mjs, tai-lieu/visual-toeic/), không vào git,
 * không vào gói phát hành, không gửi đi đâu. Mô-đun này chỉ gói thành MỘT tệp .zip để chép sang máy khác và nhập lại.
 *
 *   packVisualDict({ from, out })            → { out, bytes, stages, words, files, skipped }   (CLI `pack`)
 *   validatePackage(entries)                 → { catalog, manifest, files, stages, words, missing }   ném Error tiếng Việt nếu sai
 *   installPackage(buf, { root, now, free }) → Promise<{ stages, words, files, backup, missing, bytes }>   (POST /api/visual-dict/import)
 *   readPackZip(buf)                         → Map<tên, Buffer>   đọc zip với trần chặt hơn mặc định (chống "zip bomb" dưới 64 MB)
 *   sweepStale(root, { now, maxAgeMs })      → số thư mục tạm .vd-nhap-* đã dọn
 *
 * Nội dung zip (chỉ phần ứng dụng cần lúc chạy, danh sách cho phép chặt):
 *   nhip-goi-sach.json  { kind: 'nhip-visual-dict', version: 1 | 2, source, stages, words, files, createdAt }   2 = gói MỘT sách: thêm book ('4800' | 'oxford')
 *   catalog.js          window.TA_VISUAL_DICT = {…};   (khi nhập, máy chủ DỰNG LẠI từ JSON, không tin mã trong tệp)
 *   vi/*.webp  crops/*.webp  pages/*.webp   (cũng nhận .png, .jpg; mỗi tệp phải đúng chữ ký ảnh)
 * Không đưa work/, data/ (nguồn dựng), pages/manifest.json: ứng dụng không tải chúng.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readZip, writeZip } from './zip.mjs';

export const KIND = 'nhip-visual-dict';
export const MANIFEST = 'nhip-goi-sach.json';
export const DIRS = Object.freeze(['vi', 'crops', 'pages']);
export const MAX_FILES = 20000;
const MB = 1024 * 1024;
export const MAX_CATALOG = 32 * MB;
/**
 * Trần riêng cho gói sách (gói thật ~66 MB giải nén, 487 ảnh webp ~1:1, catalog.js ~0,85 MB nén ~4:1): chặt hơn ZIP_LIMITS dùng chung
 * (ratioFrom 64 MB nghĩa là một mục 60 MB nén từ 62 KB vẫn lọt; ở đây mục trên 1 MB mà nén quá 20:1 là bom).
 * Giữ trong bộ nhớ nên tổng giải nén bị chặn 256 MB; mục đơn: ảnh ≤ 32 MB, catalog.js ≤ 32 MB, manifest và mục lạ ≤ 1 MB.
 */
export const PACK_LIMITS = Object.freeze({ total: 256 * MB, ratio: 20, ratioFrom: 1 * MB, image: 32 * MB, catalog: MAX_CATALOG, manifest: 1 * MB });
const mbText = (n) => `${Math.round(n / MB)} MB`;
const IMG_EXT = /\.(webp|png|jpe?g)$/i;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const SRC_RE = /^tai-lieu\/visual-toeic\/(?:vi|crops|pages)\/[A-Za-z0-9][A-Za-z0-9._-]{0,119}\.(?:webp|png|jpe?g)$/i;
const HEADER = '/* TỰ SINH bởi tools/visual-dict.mjs — KHÔNG ĐƯA VÀO GIT (tai-lieu/visual-toeic/). */\n';

const bad = (msg) => new Error(msg);
const plainObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Chữ ký (magic bytes) đúng với đuôi ảnh. */
function imageOk(name, buf) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.webp') return buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  if (ext === '.png') return buf.length > 8 && buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG';
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff; // .jpg, .jpeg
}

/**
 * catalog.js → đối tượng. Chỉ nhận đúng dạng do công cụ sinh: (chú thích đầu tệp)? window.TA_VISUAL_DICT = <JSON>;
 * Mã nào khác (hàm, biểu thức, gán thêm) không phân tích được thành JSON nên bị từ chối: không bao giờ chạy mã trong tệp.
 */
export function parseCatalogJs(text) {
  let s = String(text).replace(/^\uFEFF/, '');
  if (s.length > MAX_CATALOG) throw bad('catalog.js quá lớn');
  s = s.replace(/^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*/, '');
  const m = /^window\.TA_VISUAL_DICT\s*=\s*/.exec(s);
  if (!m) throw bad('catalog.js không đúng dạng "window.TA_VISUAL_DICT = {…};"');
  let body = s.slice(m[0].length).replace(/\s+$/, '');
  if (!body.endsWith(';')) throw bad('catalog.js không đúng dạng "window.TA_VISUAL_DICT = {…};"');
  body = body.slice(0, -1);
  let cat;
  try { cat = JSON.parse(body); } catch { throw bad('catalog.js không phải dữ liệu JSON thuần (có mã khác lẫn vào)'); }
  return checkCatalog(cat);
}

/** Kiểm hình dạng danh mục; trả lại chính nó. Mọi đường dẫn ảnh trong đó phải nằm trong tai-lieu/visual-toeic/{vi,crops,pages}/. */
export function checkCatalog(cat) {
  if (!plainObj(cat)) throw bad('catalog.js: dữ liệu gốc phải là một đối tượng');
  if (cat.version !== 1) throw bad('catalog.js: version phải là 1');
  for (const k of ['stages', 'units', 'words']) if (!Array.isArray(cat[k])) throw bad(`catalog.js: thiếu danh sách "${k}"`);
  for (const k of ['pages', 'crops']) if (!plainObj(cat[k])) throw bad(`catalog.js: thiếu bảng "${k}"`);
  if (!cat.words.length) throw bad('catalog.js: không có từ nào');
  for (const w of cat.words) {
    if (!plainObj(w) || typeof w.id !== 'string' || typeof w.word !== 'string' || !Number.isFinite(w.page)) throw bad('catalog.js: có mục từ sai dạng (cần id, word, page)');
  }
  for (const st of cat.stages) if (!plainObj(st) || !Number.isFinite(st.stage)) throw bad('catalog.js: có Stage sai dạng');
  for (const u of cat.units) if (!plainObj(u)) throw bad('catalog.js: có Unit sai dạng');
  for (const [k, p] of Object.entries(cat.pages)) {
    if (!plainObj(p)) throw bad(`catalog.js: trang ${k} sai dạng`);
    for (const f of ['origSrc', 'viSrc']) if (p[f] != null && p[f] !== '' && !(typeof p[f] === 'string' && SRC_RE.test(p[f]))) throw bad(`catalog.js: đường dẫn ảnh không hợp lệ (trang ${k}, ${f})`);
  }
  for (const [k, c] of Object.entries(cat.crops)) {
    if (!plainObj(c)) throw bad(`catalog.js: tranh cắt ${k} sai dạng`);
    if (c.src != null && c.src !== '' && !(typeof c.src === 'string' && SRC_RE.test(c.src))) throw bad(`catalog.js: đường dẫn tranh cắt không hợp lệ (${k})`);
  }
  return cat;
}

/** Dựng lại catalog.js từ đối tượng đã kiểm (chuỗi JSON, nên không thể chứa mã chạy được). */
export function buildCatalogJs(cat) {
  return `${HEADER}window.TA_VISUAL_DICT = ${JSON.stringify(cat).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')};\n`;
}

/** Đọc thư mục trung tâm (không giải nén): [{ name, size, compSize }] theo cỡ KHAI. Sai cấu trúc thì để readZip báo lỗi chi tiết. */
function scanZip(buf) {
  const out = [];
  if (!Buffer.isBuffer(buf) || buf.length < 22) return out;
  let end = -1;
  for (let i = buf.length - 22, min = Math.max(0, buf.length - 22 - 0xffff); i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) return out;
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const nameLen = buf.readUInt16LE(p + 28);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (!name.endsWith('/')) out.push({ name, size: buf.readUInt32LE(p + 24), compSize: buf.readUInt32LE(p + 20) });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}
const capFor = (name, lim) => (name === MANIFEST ? lim.manifest : name === 'catalog.js' ? lim.catalog : /^(?:vi|crops|pages)\/[^/]+\.(?:webp|png|jpe?g)$/i.test(name) ? lim.image : lim.manifest);

/**
 * readZip với trần của gói sách. Kiểm cỡ KHAI từng mục (trần theo loại, số mục, tổng) TRƯỚC khi giải nén bất cứ gì;
 * readZip còn chặn mục giải nén vượt cỡ khai và mục nén quá tỉ lệ. Không đổi ZIP_LIMITS dùng chung. limits ghi đè được trong test.
 */
export function readPackZip(buf, limits = PACK_LIMITS) {
  const lim = { ...PACK_LIMITS, ...limits };
  const list = scanZip(buf);
  if (list.length > MAX_FILES + 2) throw bad(`gói có quá nhiều tệp (tối đa ${MAX_FILES})`);
  let total = 0;
  for (const e of list) {
    const cap = capFor(e.name, lim);
    if (e.size > cap) throw bad(`mục "${e.name.slice(0, 80)}" giải nén ra ${mbText(e.size)}, quá trần ${mbText(cap)} cho loại tệp này`);
    total += e.size;
  }
  if (total > lim.total) throw bad(`gói giải nén ra ${mbText(total)}, quá trần ${mbText(lim.total)}`);
  return readZip(buf, { limits: { total: lim.total, ratio: lim.ratio, ratioFrom: lim.ratioFrom } });
}
/** Tổng cỡ giải nén (byte) của một gói đã đọc. */
const uncompressed = (entries) => { let n = 0; for (const d of entries.values()) n += d.length; return n; };

/** Tên mục zip hợp lệ: tương đối, chuẩn hoá, không "..", không ổ đĩa, không "\\". Trả [thư mục, tên] hoặc ['', tên] cho tệp gốc. */
function splitEntry(name) {
  if (typeof name !== 'string' || !name || name.length > 200) throw bad('có mục trong zip với tên không hợp lệ');
  if (name.includes('\\') || name.includes('\0') || /[\u0000-\u001f]/.test(name)) throw bad(`đường dẫn không hợp lệ trong gói: "${name.replace(/[\u0000-\u001f]/g, '?')}"`);
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) throw bad(`đường dẫn tuyệt đối không được phép trong gói: "${name}"`);
  const parts = name.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) throw bad(`đường dẫn không hợp lệ trong gói: "${name}"`);
  if (name !== name.normalize('NFC')) throw bad(`tên không chuẩn NFC trong gói: "${name}"`);
  if (parts.length === 1) return ['', parts[0]];
  if (parts.length === 2 && DIRS.includes(parts[0])) return [parts[0], parts[1]];
  throw bad(`tệp ngoài danh sách cho phép trong gói: "${name}"`);
}

/**
 * Kiểm chặt một gói đã đọc (Map<tên, Buffer> của readZip). Trả { catalog, manifest, files: [{ name, data }], stages, words, missing }.
 * files không gồm manifest và catalog.js (nơi nhập tự ghi: manifest, catalog dựng lại).
 */
export function validatePackage(entries) {
  if (!(entries instanceof Map)) throw bad('gói không hợp lệ');
  if (entries.size > MAX_FILES + 2) throw bad(`gói có quá nhiều tệp (tối đa ${MAX_FILES})`);
  if (!entries.has(MANIFEST)) throw bad(`đây không phải gói sách của Nhịp (thiếu ${MANIFEST})`);
  let manifest;
  try { manifest = JSON.parse(entries.get(MANIFEST).toString('utf8')); } catch { throw bad(`${MANIFEST} không phải JSON`); }
  if (!plainObj(manifest) || manifest.kind !== KIND) throw bad(`${MANIFEST}: không phải gói "${KIND}"`);
  // Phiên bản 1: gói đủ (thay cả thư mục sách). Phiên bản 2: gói MỘT sách ("book"), nhập thì gộp với sách kia đang có.
  // Gói một sách mang số 2 để Nhịp bản cũ (chỉ biết 1) từ chối rõ ràng thay vì thay cả thư mục và làm mất sách kia.
  if (manifest.version !== 1 && manifest.version !== 2) throw bad(`${MANIFEST}: phiên bản gói ${String(manifest.version)} chưa được hỗ trợ (cập nhật Nhịp rồi nhập lại)`);
  if ((manifest.version === 2) !== (manifest.book != null)) throw bad(`${MANIFEST}: gói một sách phải là phiên bản 2 và có "book"`);
  if (!entries.has('catalog.js')) throw bad('gói thiếu catalog.js');
  const seen = new Set();
  const files = [];
  for (const [name, data] of entries) {
    const [dir, base] = splitEntry(name);
    const fold = name.toLowerCase();
    if (seen.has(fold)) throw bad(`tên tệp bị lặp (không phân biệt hoa thường): "${name}"`);
    seen.add(fold);
    if (!dir) {
      if (name !== MANIFEST && name !== 'catalog.js') throw bad(`tệp ngoài danh sách cho phép trong gói: "${name}"`);
      continue;
    }
    if (!FILE_NAME.test(base) || !IMG_EXT.test(base)) throw bad(`tệp không được phép (chỉ ảnh .webp, .png, .jpg): "${name}"`);
    if (!imageOk(base, data)) throw bad(`tệp "${name}" không đúng định dạng ảnh`);
    files.push({ name, data });
  }
  const catalog = parseCatalogJs(entries.get('catalog.js').toString('utf8'));
  const have = new Set(files.map((f) => `tai-lieu/visual-toeic/${f.name}`.toLowerCase()));
  let missing = 0;
  const want = new Set();
  for (const p of Object.values(catalog.pages)) for (const f of ['origSrc', 'viSrc']) if (p[f]) want.add(p[f].toLowerCase());
  for (const c of Object.values(catalog.crops)) if (c.src) want.add(c.src.toLowerCase());
  for (const s of want) if (!have.has(s)) missing++;
  // Gói một sách ("book": "4800" | "oxford"): mọi Stage trong catalog phải thuộc đúng sách đó
  if (manifest.book != null) {
    if (!BOOKS.includes(manifest.book)) throw bad(`${MANIFEST}: sách "${String(manifest.book)}" không có (chỉ ${BOOKS.join(', ')})`);
    if (catalog.stages.some((st) => bookOf(st) !== manifest.book)) throw bad(`${MANIFEST}: gói ghi sách "${manifest.book}" nhưng catalog có Stage của sách khác`);
  }
  return { catalog, manifest, files, stages: catalog.stages.map((s) => s.stage), words: catalog.words.length, missing };
}

// ---------- Theo sách (gói một sách, nhập gộp) ----------
/** Các sách có thể chung thư mục visual-toeic: Stage không ghi "book" là 4800. */
export const BOOKS = Object.freeze(['4800', 'oxford']);
const BOOK_TITLES = { 4800: '4800 Visual TOEIC Words', oxford: 'The Oxford Picture Dictionary (Second Edition)' };
const bookOf = (st) => String((st && st.book) || '4800');

/** Phần catalog của một sách (keep = true) hoặc mọi sách trừ sách đó (keep = false). Trang, tranh cắt, từ, unit theo Stage. */
export function catalogPart(cat, book, keep = true) {
  const stages = cat.stages.filter((st) => (bookOf(st) === book) === keep);
  const S = new Set(stages.map((st) => Number(st.stage)));
  const pages = {};
  for (const [k, p] of Object.entries(cat.pages)) if (S.has(Number(p.stage))) pages[k] = p;
  const crops = {};
  for (const [k, c] of Object.entries(cat.crops)) if (pages[String(c.page)]) crops[k] = c;
  return { ...cat, stages, units: cat.units.filter((u) => S.has(Number(u.stage))), pages, crops, words: cat.words.filter((w) => S.has(Number(w.stage))) };
}

/** Đường dẫn ảnh (tương đối thư mục visual-toeic: "pages/p150.webp") mà một catalog dùng. */
function imagesOf(cat) {
  const out = new Set();
  const add = (src) => { if (typeof src === 'string' && src.startsWith('tai-lieu/visual-toeic/')) out.add(src.slice('tai-lieu/visual-toeic/'.length)); };
  for (const p of Object.values(cat.pages)) { add(p.origSrc); add(p.viSrc); }
  for (const c of Object.values(cat.crops)) add(c.src);
  return out;
}

/** Ghép catalog sách đang có (bỏ Stage trùng số với gói) với catalog của gói một sách. */
function mergeCatalog(other, incoming, now) {
  const taken = new Set(incoming.stages.map((st) => Number(st.stage)));
  const S = new Set(other.stages.map((st) => Number(st.stage)).filter((n) => !taken.has(n)));
  const pick = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => S.has(Number(v.stage))));
  const pages = pick(other.pages);
  const crops = Object.fromEntries(Object.entries(other.crops).filter(([, c]) => pages[String(c.page)]));
  const stages = [...other.stages.filter((st) => S.has(Number(st.stage))), ...incoming.stages].sort((a, b) => Number(a.stage) - Number(b.stage));
  return {
    ...incoming,
    source: [...new Set(stages.map(bookOf))].map((b) => BOOK_TITLES[b] || b).join(' + '),
    generatedAt: now.toISOString(),
    totalPages: Math.max(Number(other.totalPages) || 0, Number(incoming.totalPages) || 0),
    stages,
    units: [...other.units.filter((u) => S.has(Number(u.stage))), ...incoming.units],
    pages: { ...pages, ...incoming.pages },
    crops: { ...crops, ...incoming.crops },
    words: [...other.words.filter((w) => S.has(Number(w.stage))), ...incoming.words],
  };
}

// ---------- Xuất (CLI) ----------
function listImages(dir) {
  const out = [];
  let skipped = 0;
  let items = [];
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return { out, skipped }; }
  for (const d of items.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (d.isFile() && IMG_EXT.test(d.name) && FILE_NAME.test(d.name)) out.push(d.name);
    else skipped++;
  }
  return { out, skipped };
}

export function packVisualDict({ from, out, book = null, now = new Date() }) {
  const srcDir = path.resolve(from);
  const catFile = path.join(srcDir, 'catalog.js');
  if (!fs.existsSync(catFile)) throw bad(`Không thấy catalog.js trong ${srcDir}. Chạy "node tools/visual-dict.mjs build <pdf>" trước, hoặc chỉ --from tới thư mục visual-toeic.`);
  if (book != null && !BOOKS.includes(String(book))) throw bad(`--book phải là một trong: ${BOOKS.join(', ')}`);
  let catalog = parseCatalogJs(fs.readFileSync(catFile, 'utf8'));
  // Gói một sách: chỉ Stage, trang, từ và ảnh của sách đó (nhập vào máy đã có sách kia thì sách kia giữ nguyên)
  if (book != null) {
    catalog = { ...catalogPart(catalog, String(book)), source: BOOK_TITLES[book] };
    if (!catalog.stages.length) throw bad(`catalog.js không có Stage nào của sách "${book}"`);
  }
  const only = book != null ? imagesOf(catalog) : null;
  const entries = [];
  let skipped = 0;
  for (const dir of DIRS) {
    const r = listImages(path.join(srcDir, dir));
    skipped += r.skipped;
    for (const n of r.out) {
      if (only && !only.has(`${dir}/${n}`)) continue;
      entries.push({ name: `${dir}/${n}`, data: fs.readFileSync(path.join(srcDir, dir, n)) });
    }
  }
  const manifest = {
    kind: KIND, version: book != null ? 2 : 1, source: String(catalog.source || '4800 Visual TOEIC Words'), ...(book != null ? { book: String(book) } : {}),
    stages: catalog.stages.map((s) => s.stage), words: catalog.words.length, files: entries.length, createdAt: now.toISOString(),
  };
  const all = [
    { name: MANIFEST, data: `${JSON.stringify(manifest, null, 2)}\n` },
    { name: 'catalog.js', data: buildCatalogJs(catalog) },
    ...entries,
  ];
  const zip = writeZip(all);
  const check = validatePackage(readPackZip(zip)); // tự kiểm: gói xuất ra phải qua đúng cổng kiểm của nơi nhập
  const dest = path.resolve(out);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, zip); fs.renameSync(tmp, dest); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  return { out: dest, bytes: zip.length, stages: manifest.stages, words: manifest.words, files: entries.length, skipped, missing: check.missing };
}

// ---------- Nhập (máy chủ) ----------
const pad = (n) => String(n).padStart(2, '0');
export const stamp = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

/** Đổi tên thư mục, thử lại vài lần (Windows: tệp đang mở, phần mềm quét virus giữ thư mục ít giây). */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GIU = 'CHUA-THAY.txt';
async function renameRetry(from, to) {
  let last;
  for (let i = 0; i < 8; i++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      last = e;
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      if (i < 7) await sleep(150 * (i + 1)); // chờ không chặn máy chủ
    }
  }
  throw last;
}

/**
 * Dọn thư mục tạm .vd-nhap-* bỏ lại (máy chủ tắt giữa chừng). Chỉ dọn thư mục cũ hơn maxAgeMs (0 = tất cả: chỉ gọi khi chắc chắn
 * không có lần nhập nào đang chạy). Thư mục có tệp CHUA-THAY.txt (dữ liệu mới chưa thay được, người học còn cần) thì giữ.
 */
export function sweepStale(root, { now = new Date(), maxAgeMs = 3600 * 1000 } = {}) {
  const lieu = path.join(root, 'tai-lieu');
  let n = 0;
  let items = [];
  try { items = fs.readdirSync(lieu, { withFileTypes: true }); } catch { return 0; }
  for (const d of items) {
    if (!d.isDirectory() || !/^\.vd-nhap-[0-9a-f]+$/.test(d.name)) continue;
    const dir = path.join(lieu, d.name);
    try {
      if (fs.existsSync(path.join(dir, GIU))) continue;
      if (maxAgeMs > 0 && now.getTime() - fs.statSync(dir).mtimeMs < maxAgeMs) continue;
      fs.rmSync(dir, { recursive: true, force: true });
      n++;
    } catch { /* để lần sau */ }
  }
  return n;
}

/**
 * Giải gói vào tai-lieu/.vd-nhap-<ngẫu nhiên>/ (thư mục ẩn cùng cha, không phục vụ), rồi hoán đổi:
 * tai-lieu/visual-toeic (nếu có) → tai-lieu/visual-toeic.cu-<YYYYMMDD-HHMMSS> (GIỮ, không xoá), thư mục mới → tai-lieu/visual-toeic.
 * Lỗi bất cứ bước nào: dọn thư mục tạm, trả lại tên cũ; không có gì đổi.
 * Ngoại lệ trung thực: đặt mới lỗi VÀ trả lại bản cũ cũng lỗi → ném lỗi code 'VD_RESTORE_FAILED' (backup, stage), giữ cả hai thư mục.
 * free(dir) → byte trống (tuỳ chọn): kiểm theo cỡ GIẢI NÉN thật (không phải cỡ zip), thiếu chỗ thì status 507, trước khi ghi gì.
 * Đầu mỗi lần dọn thư mục tạm cũ quá sweepAgeMs (máy chủ chỉ cho một lần nhập chạy một lúc; 0 = dọn hết).
 */
export async function installPackage(buf, { root, now = new Date(), free = null, sweepAgeMs = 3600 * 1000 }) {
  let v, bytes;
  try {
    const entries = readPackZip(buf);
    bytes = uncompressed(entries);
    v = validatePackage(entries);
  } catch (e) { e.status = 400; throw e; }
  const lieu = path.join(root, 'tai-lieu');
  fs.mkdirSync(lieu, { recursive: true });
  // Gói một sách và máy đã có dữ liệu sách: giữ phần của sách kia (đọc catalog đang dùng; hỏng thì thay cả như gói đủ)
  let merge = null;
  if (v.manifest.book != null) {
    const curFile = path.join(lieu, 'visual-toeic', 'catalog.js');
    let cur = null;
    try { if (fs.existsSync(curFile)) { cur = parseCatalogJs(fs.readFileSync(curFile, 'utf8')); checkCatalog(cur); } } catch { cur = null; }
    if (cur) {
      const other = catalogPart(cur, v.manifest.book, false);
      if (other.stages.length) {
        let extra = 0;
        for (const rel of imagesOf(other)) { try { extra += fs.statSync(path.join(lieu, 'visual-toeic', ...rel.split('/'))).size; } catch { /* thiếu ảnh: bỏ */ } }
        merge = { other, kept: [...new Set(other.stages.map(bookOf))], extra };
        bytes += extra;
      }
    }
  }
  if (typeof free === 'function') {
    const need = bytes + 32 * MB;
    const have = free(lieu);
    if (have < need) {
      const e = bad(`ổ đĩa không đủ chỗ trống: cần khoảng ${mbText(need)} để giải gói, còn ${mbText(have)}`);
      e.status = 507;
      throw e;
    }
  }
  sweepStale(root, { now, maxAgeMs: sweepAgeMs });
  let keep = false;
  const stage = path.join(lieu, `.vd-nhap-${crypto.randomBytes(6).toString('hex')}`);
  const dest = path.join(lieu, 'visual-toeic');
  let backup = null;
  try {
    fs.mkdirSync(stage);
    const put = (rel, data) => {
      const f = path.join(stage, ...rel.split('/'));
      if (!path.resolve(f).startsWith(path.resolve(stage) + path.sep)) throw bad('đường dẫn ra ngoài thư mục đích');
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, data, { flag: 'wx' });
    };
    for (const f of v.files) put(f.name, f.data);
    let catalog = v.catalog;
    if (merge) {
      // Gói một sách: chép ảnh của sách kia từ thư mục đang dùng sang, ghép catalog (sách trong gói thay phần cùng sách)
      for (const rel of imagesOf(merge.other)) {
        const from = path.join(dest, ...rel.split('/'));
        const to = path.join(stage, ...rel.split('/'));
        if (fs.existsSync(from) && !fs.existsSync(to)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); }
      }
      catalog = mergeCatalog(merge.other, v.catalog, now);
      checkCatalog(catalog);
    }
    put('catalog.js', buildCatalogJs(catalog));
    put(MANIFEST, `${JSON.stringify({ ...v.manifest, ...(merge ? { kept: merge.kept } : {}), importedAt: now.toISOString() }, null, 2)}\n`);
    if (fs.existsSync(dest) || isLink(dest)) {
      let name = `visual-toeic.cu-${stamp(now)}`;
      for (let i = 2; fs.existsSync(path.join(lieu, name)); i++) name = `visual-toeic.cu-${stamp(now)}-${i}`;
      await renameRetry(dest, path.join(lieu, name));
      backup = name;
    }
    try { await renameRetry(stage, dest); } catch (e) {
      if (backup) {
        try { await renameRetry(path.join(lieu, backup), dest); backup = null; } catch {
          keep = true; // giữ cả hai: bản cũ (backup) và dữ liệu mới đã giải (stage)
          try { fs.writeFileSync(path.join(stage, GIU), `Bản cũ đang ở ${backup}. Đổi tên thư mục đó lại thành visual-toeic, hoặc đổi tên thư mục này thành visual-toeic để dùng gói mới.\n`); } catch { /* không bắt buộc */ }
          const err = new Error(`Chưa thay được dữ liệu sách: bản cũ đang ở tai-lieu/${backup} — đổi tên lại thành visual-toeic hoặc khởi động lại máy rồi nhập lại. Dữ liệu mới đã giải sẵn ở tai-lieu/${path.basename(stage)}.`);
          err.code = 'VD_RESTORE_FAILED';
          err.status = 500;
          err.backup = backup;
          err.stage = path.basename(stage);
          err.cause = e;
          throw err;
        }
      }
      throw e;
    }
  } catch (e) {
    if (!keep) fs.rmSync(stage, { recursive: true, force: true });
    throw e;
  }
  return { stages: v.stages, words: v.words, files: v.files.length, backup: backup ? `tai-lieu/${backup}` : null, missing: v.missing, bytes, book: v.manifest.book || null, kept: merge ? merge.kept : [] };
}
const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
