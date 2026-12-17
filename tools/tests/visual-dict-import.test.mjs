/**
 * Gói sách Từ điển Hình ảnh: xuất (CLI pack) và nhập (POST /api/visual-dict/import, tools/lib/visual-dict-pack.mjs).
 * Danh sách cho phép chặt, zip-slip, catalog.js dựng lại từ JSON, hoán đổi thư mục giữ bản cũ, lỗi không đổi gì, cần cookie + X-Nhip.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readZip, writeZip } from '../lib/zip.mjs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { packVisualDict, validatePackage, installPackage, parseCatalogJs, buildCatalogJs, readPackZip, sweepStale, PACK_LIMITS, MANIFEST } from '../lib/visual-dict-pack.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : 'cần node:sqlite (Node >= 22.5) để dựng máy chủ thử';
const srv = sqliteOk ? await import('../server.mjs') : null;

const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-vd-'));
const rm = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const webp = (tag) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([8, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from(String(tag))]);
const P = 'tai-lieu/visual-toeic';

function catalog() {
  return {
    version: 1, source: '4800 Visual TOEIC Words', totalPages: 281,
    stages: [{ stage: 1, title: 'A', pageStart: 2, pageEnd: 3, localizedPages: 2, wordCount: 1 }],
    units: [{ stage: 1, code: '001', title: 'U', pageStart: 2, pageEnd: 3 }],
    pages: { 2: { page: 2, stage: 1, origSrc: `${P}/pages/p002.webp`, viSrc: `${P}/vi/p002.webp`, wordIds: ['p002_w01'], cropIds: ['c1'] } },
    crops: { c1: { id: 'c1', page: 2, src: `${P}/crops/c1.webp` } },
    words: [{ id: 'p002_w01', word: 'skyline', page: 2, stage: 1, vi: 'đường chân trời' }],
  };
}
/** Thư mục nguồn như tai-lieu/visual-toeic của máy dựng sách (có work/ và data/ không được gói). */
function makeSource(dir) {
  fs.mkdirSync(path.join(dir, 'vi'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'crops'));
  fs.mkdirSync(path.join(dir, 'pages'));
  fs.mkdirSync(path.join(dir, 'work'));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'catalog.js'), buildCatalogJs(catalog()));
  fs.writeFileSync(path.join(dir, 'vi', 'p002.webp'), webp('vi'));
  fs.writeFileSync(path.join(dir, 'crops', 'c1.webp'), webp('crop'));
  fs.writeFileSync(path.join(dir, 'pages', 'p002.webp'), webp('orig'));
  fs.writeFileSync(path.join(dir, 'pages', 'manifest.json'), '{}');
  fs.writeFileSync(path.join(dir, 'work', 'x.py'), 'print(1)');
  fs.writeFileSync(path.join(dir, 'data', 'stage-01.json'), '{}');
  return dir;
}
const manifest = (extra = {}) => JSON.stringify({ kind: 'nhip-visual-dict', version: 1, source: 's', stages: [1], words: 1, files: 3, createdAt: 'x', ...extra });
/** Gói hợp lệ tối thiểu, ghi đè/thêm mục qua `over` (null = bỏ mục). */
function zipOf(over = {}) {
  const base = {
    [MANIFEST]: manifest(), 'catalog.js': buildCatalogJs(catalog()),
    'vi/p002.webp': webp('vi'), 'crops/c1.webp': webp('crop'), 'pages/p002.webp': webp('orig'),
  };
  const all = { ...base, ...over };
  return writeZip(Object.entries(all).filter(([, v]) => v !== null).map(([name, data]) => ({ name, data })));
}
const reject = (zip, re) => assert.throws(() => validatePackage(readZip(zip)), re);

// ---------- Kiểm gói ----------
test('Gói hợp lệ: manifest, catalog, ảnh qua cổng kiểm; đếm Stage, từ, tệp', () => {
  const v = validatePackage(readZip(zipOf()));
  assert.deepEqual(v.stages, [1]);
  assert.equal(v.words, 1);
  assert.equal(v.files.length, 3);
  assert.equal(v.missing, 0);
});

test('Thiếu hoặc sai manifest bị từ chối', () => {
  reject(zipOf({ [MANIFEST]: null }), /thiếu nhip-goi-sach\.json/);
  reject(zipOf({ [MANIFEST]: manifest({ kind: 'khac' }) }), /không phải gói/);
  reject(zipOf({ [MANIFEST]: manifest({ version: 2 }) }), /phiên bản/);
  reject(zipOf({ [MANIFEST]: 'không phải json' }), /không phải JSON/);
  reject(zipOf({ 'catalog.js': null }), /thiếu catalog\.js/);
});

test('Zip-slip, "..", đường dẫn tuyệt đối, ổ đĩa, dấu "\\" đều bị từ chối', () => {
  for (const name of ['../evil.webp', 'vi/../../evil.webp', '/abs.webp', 'C:/x.webp', 'C:\\x.webp', 'vi\\p9.webp', 'vi/..\\..\\x.webp', 'vi//p9.webp', './vi/p9.webp', 'vi/./p9.webp']) {
    // writeZip chuẩn hoá "\" thành "/", nên dựng thẳng đối tượng Map để thử đúng chuỗi tên
    const map = readZip(zipOf());
    map.set(name, webp('x'));
    assert.throws(() => validatePackage(map), /không hợp lệ|không được phép|ngoài danh sách/, name);
  }
});

test('Tên, đuôi, thư mục ngoài danh sách cho phép bị từ chối', () => {
  reject(zipOf({ 'vi/evil.html': '<script>1</script>' }), /chỉ ảnh/);
  reject(zipOf({ 'vi/evil.svg': '<svg/>' }), /chỉ ảnh/);
  reject(zipOf({ 'vi/evil.js': 'alert(1)' }), /chỉ ảnh/);
  reject(zipOf({ 'vi/.an.webp': webp('x') }), /chỉ ảnh/);
  reject(zipOf({ 'work/x.webp': webp('x') }), /ngoài danh sách/);
  reject(zipOf({ 'data/stage-01.json': '{}' }), /ngoài danh sách/);
  reject(zipOf({ 'vi/sub/p.webp': webp('x') }), /ngoài danh sách/);
  reject(zipOf({ 'index.html': '<html>' }), /ngoài danh sách/);
  reject(zipOf({ 'other.js': 'x' }), /ngoài danh sách/);
  reject(zipOf({ 'vi/P002.webp': webp('x') }), /bị lặp/);
});

test('Ảnh phải đúng chữ ký: HTML đội lốt .webp bị từ chối', () => {
  reject(zipOf({ 'vi/p3.webp': '<script>alert(1)</script>' }), /không đúng định dạng ảnh/);
});

test('catalog.js: mã độc bị từ chối; hợp lệ thì dựng lại từ JSON', () => {
  const notJson = /không phải dữ liệu JSON thuần/;
  const wrongForm = /không đúng dạng "window\.TA_VISUAL_DICT = \{…\};"/;
  const evil = [
    ['window.TA_VISUAL_DICT = {"version":1}; fetch("/api/files");', notJson],
    ['fetch("/api/state"); window.TA_VISUAL_DICT = {};', wrongForm],
    [`window.TA_VISUAL_DICT = (function(){ return ${JSON.stringify(catalog())}; })();`, notJson],
    ['window.TA_VISUAL_DICT = {version:1,stages:[],units:[],pages:{},crops:{},words:[]};', notJson],
    ['/* x */ alert(1)', wrongForm],
    ['window.TA_VISUAL_DICT = {"version":1};', /thiếu danh sách "stages"/],
  ];
  for (const [js, re] of evil) reject(zipOf({ 'catalog.js': js }), re);
  // Đường dẫn ảnh trỏ ra ngoài thư mục sách
  const c = catalog();
  c.crops.c1.src = '../../data/content.js';
  reject(zipOf({ 'catalog.js': buildCatalogJs(c) }), /đường dẫn tranh cắt/);
  c.crops.c1.src = 'https://evil.example/x.webp';
  reject(zipOf({ 'catalog.js': buildCatalogJs(c) }), /đường dẫn tranh cắt/);
  // Hình dạng sai
  reject(zipOf({ 'catalog.js': 'window.TA_VISUAL_DICT = {"version":1,"words":[]};' }), /thiếu danh sách "stages"/);
  reject(zipOf({ 'catalog.js': 'window.TA_VISUAL_DICT = {"version":1,"stages":[],"units":[],"pages":{},"crops":{},"words":[]};' }), /không có từ nào/);
  // Chú thích đầu tệp (do công cụ sinh) và khoảng trắng thì được
  assert.equal(parseCatalogJs(`${'/* TỰ SINH */'}\nwindow.TA_VISUAL_DICT = ${JSON.stringify(catalog())};\n`).words.length, 1);
  // Chuỗi chứa mã trong dữ liệu: vẫn chỉ là chuỗi sau khi dựng lại
  const c2 = catalog();
  c2.words[0].vi = '</script><script>alert(1)</script>"; evil()//';
  const out = buildCatalogJs(parseCatalogJs(buildCatalogJs(c2)));
  assert.equal(out.split('\n').filter((l) => !l.startsWith('/*') && l).length, 1, 'đúng một dòng gán');
  assert.equal(parseCatalogJs(out).words[0].vi, c2.words[0].vi);
});

// ---------- Nhập: hoán đổi giữ bản cũ ----------
test('installPackage: lần đầu không có bản cũ; lần sau giữ bản cũ thành visual-toeic.cu-<ngày-giờ>', async () => {
  const root = tmp();
  try {
    const r1 = await installPackage(zipOf(), { root, now: new Date(2026, 11, 11, 9, 8, 7) });
    assert.equal(r1.backup, null);
    assert.equal(r1.words, 1);
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    assert.ok(fs.existsSync(path.join(dest, 'vi', 'p002.webp')));
    assert.ok(fs.existsSync(path.join(dest, MANIFEST)));
    fs.writeFileSync(path.join(dest, 'dau-vet.txt'), 'cu');
    const r2 = await installPackage(zipOf({ 'vi/p9.webp': webp('moi') }), { root, now: new Date(2026, 11, 11, 9, 8, 7) });
    assert.equal(r2.backup, 'tai-lieu/visual-toeic.cu-20261211-090807');
    assert.equal(fs.readFileSync(path.join(root, r2.backup, 'dau-vet.txt'), 'utf8'), 'cu');
    assert.ok(fs.existsSync(path.join(dest, 'vi', 'p9.webp')));
    assert.ok(!fs.existsSync(path.join(dest, 'dau-vet.txt')));
    // Cùng giây: không ghi đè bản cũ
    const r3 = await installPackage(zipOf(), { root, now: new Date(2026, 11, 11, 9, 8, 7) });
    assert.equal(r3.backup, 'tai-lieu/visual-toeic.cu-20261211-090807-2');
    assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu')).filter((n) => n.startsWith('.')), [], 'không để lại thư mục tạm');
  } finally { rm(root); }
});

test('installPackage: gói hỏng không đổi gì (bản cũ còn nguyên, không còn thư mục tạm)', async () => {
  const root = tmp();
  try {
    await installPackage(zipOf(), { root });
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    fs.writeFileSync(path.join(dest, 'dau-vet.txt'), 'cu');
    for (const zip of [zipOf({ 'vi/x.html': 'x' }), zipOf({ 'catalog.js': 'alert(1)' }), Buffer.from('không phải zip, chỉ là chữ dài hơn hai mươi hai byte')]) {
      await assert.rejects(() => installPackage(zip, { root }), (e) => e.status === 400);
    }
    assert.equal(fs.readFileSync(path.join(dest, 'dau-vet.txt'), 'utf8'), 'cu');
    assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu')), ['visual-toeic']);
  } finally { rm(root); }
});

test('installPackage: lỗi lúc đặt thư mục mới → trả lại bản cũ', async () => {
  const root = tmp();
  try {
    await installPackage(zipOf(), { root });
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    fs.writeFileSync(path.join(dest, 'dau-vet.txt'), 'cu');
    const real = fs.renameSync;
    let n = 0;
    fs.renameSync = (a, b) => { if (++n === 2) { const e = new Error('giả lỗi'); e.code = 'EIO'; throw e; } return real(a, b); };
    try { await assert.rejects(() => installPackage(zipOf(), { root }), /giả lỗi/); } finally { fs.renameSync = real; }
    assert.equal(fs.readFileSync(path.join(dest, 'dau-vet.txt'), 'utf8'), 'cu');
    assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu')), ['visual-toeic']);
  } finally { rm(root); }
});

// ---------- CLI pack ----------
test('pack: gói thư mục mẫu (bỏ work/, data/, manifest.json), nhập vào gốc mới thì tệp giống hệt', async () => {
  const d = tmp();
  try {
    const src = makeSource(path.join(d, 'nguon'));
    const out = path.join(d, 'ra', 'goi.zip');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'visual-dict.mjs'), 'pack', '--from', src, '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Dung lượng: .* MB · 3 tệp ảnh · 1 từ · Stage 1/);
    const names = [...readZip(fs.readFileSync(out)).keys()].sort();
    assert.deepEqual(names, ['catalog.js', 'crops/c1.webp', MANIFEST, 'pages/p002.webp', 'vi/p002.webp']);
    const m = JSON.parse(readZip(fs.readFileSync(out)).get(MANIFEST).toString());
    assert.equal(m.kind, 'nhip-visual-dict');
    assert.equal(m.words, 1);
    assert.equal(m.files, 3);
    const root = path.join(d, 'goc');
    await installPackage(fs.readFileSync(out), { root });
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    for (const f of ['catalog.js', 'vi/p002.webp', 'crops/c1.webp', 'pages/p002.webp']) {
      assert.deepEqual(fs.readFileSync(path.join(dest, f)), fs.readFileSync(path.join(src, f)), f);
    }
    assert.ok(!fs.existsSync(path.join(dest, 'work')) && !fs.existsSync(path.join(dest, 'data')));
  } finally { rm(d); }
});

/** Thư mục nguồn có hai sách: 4800 (Stage 1, trang 2) và Oxford (Stage 11, trang 1002). */
function makeTwoBooks(dir) {
  makeSource(dir);
  const cat = catalog();
  cat.stages.push({ stage: 11, book: 'oxford', title: 'Phần 1', pageStart: 1002, pageEnd: 1002 });
  cat.units.push({ stage: 11, code: '001', title: 'Lớp học', pageStart: 1002, pageEnd: 1002 });
  cat.pages[1002] = { page: 1002, stage: 11, origSrc: `${P}/pages/p1002.webp`, viSrc: `${P}/pages/p1002.webp`, wordIds: ['ox2_1'], cropIds: [] };
  cat.words.push({ id: 'ox2_1', word: 'chalkboard', page: 1002, stage: 11, vi: 'bảng đen', no: '1', bbox: [0.1, 0.2, 0.1, 0.02] });
  fs.writeFileSync(path.join(dir, 'catalog.js'), buildCatalogJs(cat));
  fs.writeFileSync(path.join(dir, 'pages', 'p1002.webp'), webp('ox'));
  return dir;
}

test('pack --book: gói một sách chỉ có Stage, trang, từ, ảnh của sách đó; manifest ghi "book"; sách lạ bị từ chối', () => {
  const d = tmp();
  try {
    const src = makeTwoBooks(path.join(d, 'nguon'));
    const out = path.join(d, 'ox.zip');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'visual-dict.mjs'), 'pack', '--from', src, '--out', out, '--book', 'oxford'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const z = readZip(fs.readFileSync(out));
    assert.deepEqual([...z.keys()].sort(), ['catalog.js', MANIFEST, 'pages/p1002.webp']);
    const m = JSON.parse(z.get(MANIFEST).toString());
    assert.equal(m.book, 'oxford');
    assert.equal(m.version, 2, 'gói một sách là phiên bản 2: Nhịp bản cũ từ chối thay vì thay cả thư mục sách');
    assert.deepEqual(m.stages, [11]);
    const cat = parseCatalogJs(z.get('catalog.js').toString());
    assert.deepEqual(cat.words.map((w) => w.id), ['ox2_1']);
    assert.deepEqual(Object.keys(cat.pages), ['1002']);
    assert.deepEqual(Object.keys(cat.crops), []);
    assert.throws(() => packVisualDict({ from: src, out: path.join(d, 'x.zip'), book: 'abc' }), /--book phải là/);
    // gói ghi "book" mà catalog có Stage của sách khác: cổng kiểm từ chối
    reject(zipOf({ [MANIFEST]: manifest({ version: 2, book: 'oxford' }) }), /catalog có Stage của sách khác/);
    reject(zipOf({ [MANIFEST]: manifest({ book: '4800' }) }), /phải là phiên bản 2/);
    reject(zipOf({ [MANIFEST]: manifest({ version: 2 }) }), /phải là phiên bản 2 và có "book"/);
    reject(zipOf({ [MANIFEST]: manifest({ version: 3, book: '4800' }) }), /phiên bản gói 3 chưa được hỗ trợ \(cập nhật Nhịp/);
  } finally { rm(d); }
});

test('installPackage gói một sách: sách kia đang có được giữ (catalog ghép, ảnh chép sang), bản cũ vẫn để cạnh; nhập lại thay đúng sách đó', async () => {
  const d = tmp();
  try {
    const src = makeTwoBooks(path.join(d, 'nguon'));
    const z48 = packVisualDict({ from: src, out: path.join(d, '4800.zip'), book: '4800' });
    const zox = packVisualDict({ from: src, out: path.join(d, 'ox.zip'), book: 'oxford' });
    const root = path.join(d, 'goc');
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    let r = await installPackage(fs.readFileSync(z48.out), { root, now: new Date(2026, 11, 17, 9, 0, 0) });
    assert.deepEqual(r.kept, [], 'máy chưa có sách: không có gì để giữ');
    r = await installPackage(fs.readFileSync(zox.out), { root, now: new Date(2026, 11, 17, 9, 1, 0) });
    assert.deepEqual(r.kept, ['4800']);
    assert.equal(r.book, 'oxford');
    assert.ok(r.backup, 'bản cũ vẫn được giữ cạnh đó');
    let cat = parseCatalogJs(fs.readFileSync(path.join(dest, 'catalog.js'), 'utf8'));
    assert.deepEqual(cat.stages.map((s) => s.stage), [1, 11]);
    assert.deepEqual(cat.words.map((w) => w.id).sort(), ['ox2_1', 'p002_w01']);
    assert.equal(cat.source, '4800 Visual TOEIC Words + The Oxford Picture Dictionary (Second Edition)');
    for (const f of ['vi/p002.webp', 'crops/c1.webp', 'pages/p002.webp', 'pages/p1002.webp']) assert.ok(fs.existsSync(path.join(dest, f)), f);
    // nhập lại gói 4800: Oxford vẫn còn, từ 4800 không nhân đôi
    r = await installPackage(fs.readFileSync(z48.out), { root, now: new Date(2026, 11, 17, 9, 2, 0) });
    assert.deepEqual(r.kept, ['oxford']);
    cat = parseCatalogJs(fs.readFileSync(path.join(dest, 'catalog.js'), 'utf8'));
    assert.deepEqual(cat.words.map((w) => w.id).sort(), ['ox2_1', 'p002_w01']);
    assert.ok(fs.existsSync(path.join(dest, 'pages', 'p1002.webp')));
  } finally { rm(d); }
});

test('pack: thiếu catalog.js → lỗi tiếng Việt, mã thoát 1', () => {
  const d = tmp();
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'visual-dict.mjs'), 'pack', '--from', d, '--out', path.join(d, 'x.zip')], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Không thấy catalog\.js/);
    assert.ok(!fs.existsSync(path.join(d, 'x.zip')));
    assert.match(spawnSync(process.execPath, [path.join(ROOT, 'tools', 'visual-dict.mjs'), 'help'], { encoding: 'utf8' }).stdout, /pack \[--from/);
  } finally { rm(d); }
});

test('packVisualDict mặc định thẳng vào hàm: kiểm số liệu', () => {
  const d = tmp();
  try {
    const src = makeSource(path.join(d, 'n'));
    const r = packVisualDict({ from: src, out: path.join(d, 'o.zip') });
    assert.equal(r.files, 3);
    assert.equal(r.skipped, 1, 'pages/manifest.json');
    assert.equal(r.missing, 0);
  } finally { rm(d); }
});

// ---------- Điểm cuối ----------
async function freePort() {
  const probe = net.createServer();
  return new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
}
async function start(upload, seed = null) {
  const dir = tmp();
  const root = path.join(dir, 'app');
  fs.mkdirSync(path.join(root, 'tai-lieu'), { recursive: true });
  if (seed) seed(root);
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  const port = await freePort();
  const home = path.join(dir, 'khong-co');
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, upload, setupEnv: { env: { APPDATA: home, LOCALAPPDATA: home }, home } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  await page.text();
  return {
    dir, root, base, cookie,
    post: (body, headers = {}) => fetch(`${base}/api/visual-dict/import`, { method: 'POST', body, headers: { Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/zip', ...headers } }),
    close: async () => { await app.close(); rm(dir); },
  };
}

test('POST /api/visual-dict/import: nhập, phục vụ catalog.js và ảnh, lần hai giữ bản cũ', { skip }, async () => {
  const s = await start();
  try {
    let r = await s.post(zipOf());
    assert.equal(r.status, 200);
    let j = await r.json();
    assert.deepEqual({ ok: j.ok, stages: j.stages, words: j.words, files: j.files, backup: j.backup }, { ok: true, stages: [1], words: 1, files: 3, backup: null });
    r = await fetch(`${s.base}/tai-lieu/visual-toeic/catalog.js?v=1`, { headers: { Cookie: s.cookie } });
    assert.equal(r.status, 200);
    assert.match(await r.text(), /window\.TA_VISUAL_DICT = \{"version":1/);
    r = await fetch(`${s.base}/tai-lieu/visual-toeic/vi/p002.webp`, { headers: { Cookie: s.cookie } });
    assert.equal(r.status, 200);
    r = await s.post(zipOf());
    j = await r.json();
    assert.match(j.backup, /^tai-lieu\/visual-toeic\.cu-\d{8}-\d{6}/);
    assert.ok(fs.existsSync(path.join(s.root, j.backup, 'catalog.js')));
    // Thư mục tạm của máy chủ không còn
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'tai-lieu')).filter((n) => n.startsWith('.')), []);
  } finally { await s.close(); }
});

test('POST /api/visual-dict/import: gói sai → 400, dữ liệu cũ nguyên; không cookie → 401; không X-Nhip → 403; Origin lạ → 403', { skip }, async () => {
  const s = await start();
  try {
    assert.equal((await s.post(zipOf())).status, 200);
    const cat = path.join(s.root, 'tai-lieu', 'visual-toeic', 'catalog.js');
    const before = fs.readFileSync(cat);
    let r = await s.post(zipOf({ 'catalog.js': 'fetch("/api/state")' }));
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /gói sách không dùng được/);
    r = await s.post(zipOf({ '../x.webp': webp('x') }));
    assert.equal(r.status, 400);
    assert.deepEqual(fs.readFileSync(cat), before);
    const body = zipOf();
    assert.equal((await fetch(`${s.base}/api/visual-dict/import`, { method: 'POST', body, headers: { 'X-Nhip': '1' } })).status, 401);
    assert.equal((await fetch(`${s.base}/api/visual-dict/import`, { method: 'POST', body, headers: { Cookie: s.cookie } })).status, 403);
    assert.equal((await s.post(body, { Origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.post(body, { Origin: 'null' })).status, 403);
    assert.deepEqual(fs.readFileSync(cat), before);
  } finally { await s.close(); }
});

test('POST /api/visual-dict/import: vượt trần → 413, không ghi gì', { skip }, async () => {
  const s = await start({ visualDictMax: 1000 });
  try {
    const r = await s.post(Buffer.alloc(5000, 1));
    assert.equal(r.status, 413);
    assert.ok(!fs.existsSync(path.join(s.root, 'tai-lieu', 'visual-toeic')));
  } finally { await s.close(); }
});

// ---------- Zip bomb và trần từng mục (dưới trần 64 MB của zip.mjs dùng chung) ----------
const bigWebp = (n, fill = 0) => Buffer.concat([webp('big'), Buffer.alloc(n, fill)]);
/** Ảnh giả nén được ~2:1 (không bị coi là bom) nhưng giải nén lớn gấp đôi cỡ zip. */
const mid = (n) => { const b = crypto.randomBytes(n); for (let i = 0; i < n; i++) b[i] &= 15; return Buffer.concat([webp('mid'), b]); };

test('Zip bomb dưới 64 MB: 30 MB số 0 nén vài chục KB bị từ chối trước khi giải nén; zip.mjs dùng chung vẫn cho qua (đúng lý do cần trần riêng)', () => {
  const zip = zipOf({ 'pages/bom.webp': bigWebp(30 * 1024 * 1024) });
  assert.ok(zip.length < 200 * 1024, `gói chỉ ${zip.length} byte`);
  assert.equal(readZip(zip).size, 6, 'trần mặc định không chặn (mục < 64 MB)');
  assert.throws(() => readPackZip(zip), /zip bomb/);
  assert.throws(() => validatePackage(readPackZip(zip)), /không phải tài liệu thật/);
});

test('Trần từng mục: ảnh > 32 MB, catalog.js > 32 MB (qua tham số), manifest > 1 MB, mục lạ, tổng giải nén', () => {
  // Ảnh 33 MB ngẫu nhiên (không nén được: qua ngưỡng tỉ lệ, chỉ trần cỡ chặn)
  const rnd = Buffer.concat([webp('r'), Buffer.from(Array.from({ length: 33 * 1024 }, (_, i) => i % 251)).subarray(0)]);
  const big = Buffer.alloc(33 * 1024 * 1024);
  for (let i = 0; i < big.length; i += 4096) big.writeUInt32LE((i * 2654435761) >>> 0, i); // đủ nhiễu để nén kém
  assert.ok(rnd.length > 0);
  assert.throws(() => readPackZip(zipOf({ 'pages/lon.webp': Buffer.concat([webp('x'), big]) }), { ratio: 100000 }), /giải nén ra 33 MB, quá trần 32 MB/);
  const small = zipOf({ 'vi/p002.webp': bigWebp(5000, 7) });
  assert.throws(() => readPackZip(small, { image: 4096, ratio: 1e6 }), /quá trần/);
  assert.throws(() => readPackZip(zipOf({ 'catalog.js': `${buildCatalogJs(catalog())}${' '.repeat(5000)}` }), { catalog: 4096, ratio: 1e6 }), /"catalog\.js" giải nén ra .* quá trần/);
  assert.throws(() => readPackZip(zipOf({ [MANIFEST]: manifest({ pad: 'x'.repeat(5000) }) }), { manifest: 4096, ratio: 1e6 }), /quá trần/);
  assert.throws(() => readPackZip(zipOf({ 'khac.bin': 'x'.repeat(5000) }), { manifest: 4096, ratio: 1e6 }), /quá trần/);
  assert.throws(() => readPackZip(zipOf(), { total: 100 }), /gói giải nén ra .* quá trần/);
  assert.equal(PACK_LIMITS.image, 32 * 1024 * 1024);
  assert.equal(PACK_LIMITS.ratio, 20);
  assert.equal(readPackZip(zipOf()).size, 5, 'gói bình thường qua với trần mặc định');
});

test('Gói thật (.tmp/goi-sach-visual-toeic.zip, nếu có) qua cổng kiểm với trần mới; không cài vào đâu', { skip: fs.existsSync(path.join(ROOT, '.tmp', 'goi-sach-visual-toeic.zip')) ? false : 'chưa có .tmp/goi-sach-visual-toeic.zip' }, () => {
  const buf = fs.readFileSync(path.join(ROOT, '.tmp', 'goi-sach-visual-toeic.zip'));
  const entries = readPackZip(buf);
  const v = validatePackage(entries);
  assert.ok(v.words > 1000 && v.files.length > 100);
  assert.equal(v.missing, 0);
});

// ---------- Chỗ trống đĩa theo cỡ giải nén ----------
test('installPackage: thiếu chỗ theo cỡ GIẢI NÉN (không phải cỡ zip) → 507, chưa ghi gì, bản cũ nguyên', async () => {
  const root = tmp();
  try {
    await installPackage(zipOf(), { root });
    const zip = zipOf({ 'pages/lon.webp': mid(20 * 1024 * 1024) });
    assert.ok(zip.length < 14 * 1024 * 1024, 'zip nhỏ hơn hẳn cỡ giải nén');
    // giải nén ~20 MB + 32 MB dư: ổ còn 45 MB thì không đủ, dù lớn hơn cỡ zip
    await assert.rejects(() => installPackage(zip, { root, free: () => 45 * 1024 * 1024 }), (e) => e.status === 507 && /ổ đĩa không đủ chỗ trống/.test(e.message));
    assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu')), ['visual-toeic']);
    const ok = await installPackage(zip, { root, free: () => 100 * 1024 * 1024 });
    assert.ok(ok.bytes > 20 * 1024 * 1024);
  } finally { rm(root); }
});

// ---------- Hoán đổi lỗi cả hai chiều: nói đúng bản cũ đang ở đâu ----------
test('installPackage: đặt mới lỗi VÀ trả bản cũ lỗi → lỗi VD_RESTORE_FAILED nêu đúng tên bản cũ, giữ cả hai thư mục', async () => {
  const root = tmp();
  try {
    await installPackage(zipOf(), { root });
    const dest = path.join(root, 'tai-lieu', 'visual-toeic');
    fs.writeFileSync(path.join(dest, 'dau-vet.txt'), 'cu');
    const real = fs.renameSync;
    let n = 0;
    fs.renameSync = (a, b) => { if (++n >= 2) { const e = new Error('giả lỗi'); e.code = 'EIO'; throw e; } return real(a, b); };
    let err;
    try { await installPackage(zipOf(), { root, now: new Date(2026, 11, 11, 9, 8, 7) }); } catch (e) { err = e; } finally { fs.renameSync = real; }
    assert.ok(err, 'phải ném lỗi');
    assert.equal(err.code, 'VD_RESTORE_FAILED');
    assert.equal(err.backup, 'visual-toeic.cu-20261211-090807');
    assert.match(err.message, /Chưa thay được dữ liệu sách: bản cũ đang ở tai-lieu\/visual-toeic\.cu-20261211-090807 — đổi tên lại thành visual-toeic/);
    assert.doesNotMatch(err.message, /vẫn nguyên/);
    assert.ok(!fs.existsSync(dest), 'visual-toeic đã mất tên (đúng như thông báo)');
    assert.equal(fs.readFileSync(path.join(root, 'tai-lieu', err.backup, 'dau-vet.txt'), 'utf8'), 'cu');
    assert.ok(fs.existsSync(path.join(root, 'tai-lieu', err.stage, 'catalog.js')), 'dữ liệu mới còn đủ');
    // Người học đổi tên lại theo hướng dẫn → dùng được; thư mục mới có tệp ghi chú nên không bị dọn
    assert.equal(sweepStale(root, { maxAgeMs: 0 }), 0);
    fs.renameSync(path.join(root, 'tai-lieu', err.backup), dest);
    assert.equal(fs.readFileSync(path.join(dest, 'dau-vet.txt'), 'utf8'), 'cu');
  } finally { rm(root); }
});

test('POST: lỗi đổi tên cả hai chiều → 500, thông báo trung thực (không "vẫn nguyên"), trả backup', { skip }, async () => {
  const s = await start();
  try {
    assert.equal((await s.post(zipOf())).status, 200);
    const real = fs.renameSync;
    let n = 0;
    fs.renameSync = (a, b) => { if (++n >= 2) { const e = new Error('giả lỗi'); e.code = 'EIO'; throw e; } return real(a, b); };
    let r;
    try { r = await s.post(zipOf()); } finally { fs.renameSync = real; }
    assert.equal(r.status, 500);
    const j = await r.json();
    assert.match(j.error, /bản cũ đang ở tai-lieu\/visual-toeic\.cu-\d{8}-\d{6}/);
    assert.doesNotMatch(j.error, /vẫn nguyên/);
    assert.match(j.backup, /^tai-lieu\/visual-toeic\.cu-/);
    assert.ok(fs.existsSync(path.join(s.root, j.backup, 'catalog.js')));
    // Khoá nhập đã nhả: lần sau (sau khi người học đổi tên lại) nhập được
    fs.renameSync(path.join(s.root, j.backup), path.join(s.root, 'tai-lieu', 'visual-toeic'));
    assert.equal((await s.post(zipOf())).status, 200);
  } finally { await s.close(); }
});

// ---------- Không chặn máy chủ khi chờ đổi tên ----------
test('renameRetry chờ bằng bộ hẹn giờ: vòng lặp sự kiện vẫn chạy trong lúc thử lại (EBUSY)', async () => {
  const root = tmp();
  try {
    await installPackage(zipOf(), { root });
    const real = fs.renameSync;
    let busy = 0;
    fs.renameSync = (a, b) => { if (busy < 2) { busy++; const e = new Error('bận'); e.code = 'EBUSY'; throw e; } return real(a, b); };
    let ticks = 0;
    const iv = setInterval(() => { ticks++; }, 20);
    try { await installPackage(zipOf(), { root }); } finally { fs.renameSync = real; clearInterval(iv); }
    assert.equal(busy, 2);
    assert.ok(ticks >= 3, `bộ hẹn giờ chạy ${ticks} lần trong lúc chờ (đồng bộ thì 0)`);
  } finally { rm(root); }
});

// ---------- Dọn thư mục tạm bỏ lại ----------
test('sweepStale / installPackage: dọn .vd-nhap-* cũ, giữ cái mới (chạy song song) và cái có CHUA-THAY.txt', async () => {
  const root = tmp();
  try {
    const lieu = path.join(root, 'tai-lieu');
    const mk = (n, ageMs, giu = false) => {
      const d = path.join(lieu, n);
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'x.webp'), 'x');
      if (giu) fs.writeFileSync(path.join(d, 'CHUA-THAY.txt'), 'giu');
      const t = new Date(Date.now() - ageMs);
      fs.utimesSync(d, t, t);
    };
    mk('.vd-nhap-aaaa', 2 * 3600e3);
    mk('.vd-nhap-bbbb', 60e3);
    mk('.vd-nhap-cccc', 5 * 3600e3, true);
    mk('.vd-nhap-khong-hex', 5 * 3600e3);
    await installPackage(zipOf(), { root }); // mặc định: chỉ dọn cái cũ hơn 1 giờ
    let left = fs.readdirSync(lieu).sort();
    assert.deepEqual(left, ['.vd-nhap-bbbb', '.vd-nhap-cccc', '.vd-nhap-khong-hex', 'visual-toeic']);
    await installPackage(zipOf(), { root, sweepAgeMs: 0 }); // máy chủ: không có lần nhập nào khác → dọn hết (trừ cái giữ)
    left = fs.readdirSync(lieu).filter((n) => n.startsWith('.')).sort();
    assert.deepEqual(left, ['.vd-nhap-cccc', '.vd-nhap-khong-hex']);
  } finally { rm(root); }
});

test('Khởi động máy chủ dọn .vd-nhap-* bỏ lại từ lần chạy trước', { skip }, async () => {
  const s = await start(undefined, (root) => {
    fs.mkdirSync(path.join(root, 'tai-lieu', '.vd-nhap-deadbeef'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tai-lieu', '.vd-nhap-deadbeef', 'x.webp'), 'x');
  });
  try {
    assert.ok(!fs.existsSync(path.join(s.root, 'tai-lieu', '.vd-nhap-deadbeef')));
  } finally { await s.close(); }
});

// ---------- 409, ổ đĩa khi không có Content-Length ----------
test('POST: đang nhập thì lần thứ hai → 409; xong thì nhả khoá (kể cả khi lần đầu lỗi)', { skip }, async () => {
  const s = await start();
  try {
    const zip = zipOf();
    let release;
    const gate = new Promise((r) => { release = r; });
    const slow = new ReadableStream({
      async start(c) { c.enqueue(zip.subarray(0, 100)); await gate; c.enqueue(zip.subarray(100)); c.close(); },
    });
    const first = fetch(`${s.base}/api/visual-dict/import`, { method: 'POST', body: slow, duplex: 'half', headers: { Cookie: s.cookie, 'X-Nhip': '1', 'Content-Type': 'application/zip' } });
    let r2;
    for (let i = 0; i < 60; i++) { // chờ tới khi máy chủ đã nhận lần đầu
      r2 = await s.post(zipOf());
      if (r2.status === 409) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(r2.status, 409);
    assert.match((await r2.json()).error, /đang nhập một gói sách khác/);
    release();
    assert.equal((await first).status, 200);
    assert.equal((await s.post(zipOf({ 'vi/x.html': 'x' }))).status, 400);
    assert.equal((await s.post(zipOf())).status, 200, 'khoá đã nhả sau cả lần lỗi');
  } finally { await s.close(); }
});

test('POST không Content-Length (chunked): thiếu chỗ theo cỡ giải nén sau khi nhận → 507, không ghi gì', { skip }, async () => {
  const s = await start({ freeSpace: () => 45 * 1024 * 1024 });
  try {
    const zip = zipOf({ 'pages/lon.webp': mid(20 * 1024 * 1024) });
    const body = new ReadableStream({ start(c) { c.enqueue(zip); c.close(); } });
    const r = await fetch(`${s.base}/api/visual-dict/import`, { method: 'POST', body, duplex: 'half', headers: { Cookie: s.cookie, 'X-Nhip': '1', 'Content-Type': 'application/zip' } });
    assert.equal(r.status, 507);
    assert.match((await r.json()).error, /ổ đĩa không đủ chỗ trống/);
    assert.ok(!fs.existsSync(path.join(s.root, 'tai-lieu', 'visual-toeic')));
    assert.deepEqual(fs.readdirSync(path.join(s.root, 'tai-lieu')).filter((n) => n.startsWith('.')), []);
  } finally { await s.close(); }
});

test('POST: zip bomb 30 MB nén nhỏ → 400 (lý do zip bomb), không ghi gì', { skip }, async () => {
  const s = await start();
  try {
    const r = await s.post(zipOf({ 'pages/bom.webp': bigWebp(30 * 1024 * 1024) }));
    assert.equal(r.status, 400);
    assert.match((await r.json()).error, /zip bomb/);
    assert.ok(!fs.existsSync(path.join(s.root, 'tai-lieu', 'visual-toeic')));
  } finally { await s.close(); }
});

// ---------- Tầng miền: reload() ----------
function loadVisualDict() {
  const window = { addEventListener() {}, TA_VISUAL_DICT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/visual-dict.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return { TA: window.TA, window };
}
/** doc giả: mỗi script thêm vào được điều khiển tay (ok/fail) để thử thứ tự sự kiện. */
function fakeDoc() {
  const scripts = [];
  return {
    scripts,
    head: { appendChild(el) { scripts.push(el); } },
    createElement() { return { setAttribute() {}, parentNode: { removeChild() {} } }; },
    querySelectorAll() { return []; },
  };
}

test('reload(): thất bại → null (để giao diện báo đúng); ensure() chờ từ trước không treo mãi', async () => {
  const { TA, window } = loadVisualDict();
  const doc = fakeDoc();
  const early = TA.visualDict.ensure({ doc }); // lượt nạp đầu đang chờ
  assert.equal(doc.scripts.length, 1);
  const re = TA.visualDict.reload({ doc }); // người học nhập gói mới khi lượt đầu chưa xong
  assert.equal(doc.scripts.length, 2);
  doc.scripts[1].onerror(); // lượt reload thất bại
  assert.equal(await re, null);
  assert.equal(await Promise.race([early, new Promise((r) => setTimeout(() => r('treo'), 500))]), null, 'ensure() cũ được giải phóng với kết quả mới');
  // Script của lượt cũ kêu muộn không phá trạng thái
  doc.scripts[0].onerror();
  assert.equal(TA.visualDict.isUnavailable(), true);
  // Thành công: cả hai nhận danh mục mới
  const early2 = TA.visualDict.ensure({ doc, force: true });
  const re2 = TA.visualDict.reload({ doc });
  const cat = { version: 1, words: [], pages: {} };
  window.TA_VISUAL_DICT = cat;
  doc.scripts[doc.scripts.length - 1].onload();
  assert.equal(await re2, cat);
  assert.equal(await early2, cat);
});

test('Giao diện: reload() trả null thì importPackage báo "chưa nạp lại được", không báo thành công', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js', 'features', 'visual-dict.js'), 'utf8');
  const i = src.indexOf('const cat = await TA.visualDict.reload();');
  assert.ok(i > 0);
  const block = src.slice(i, src.indexOf('} catch (e)', i));
  assert.match(block, /if \(!cat\)[\s\S]*Đã nhập gói nhưng chưa nạp lại được dữ liệu: tải lại trang \(F5\)[\s\S]*return( false)?;[\s\S]*Đã nhập \$\{r\.words\} từ/);
  // Ô trống: một câu ngắn, nút chính, hướng dẫn dòng lệnh nằm trong <details>
  const empty = src.slice(src.indexOf('function unavailableView'), src.indexOf('function renderInspector'));
  assert.match(empty, /Dữ liệu lấy từ bản sách của chính bạn, chỉ nằm trên máy này/);
  assert.match(empty, /<details[^>]*>\s*<summary>Tự dựng từ PDF \(dành cho người dùng dòng lệnh\)<\/summary>[\s\S]*tools\/visual-dict\.mjs build[\s\S]*<\/details>/);
  assert.doesNotMatch(empty, /tôn trọng bản quyền/);
  assert.ok(empty.indexOf('tools/visual-dict.mjs build') > empty.indexOf('<details'));
});
