/**
 * Cài gói đề, gói sách: báo trước gói mới, giống hệt, mới hơn, cũ hơn hay khác bản đang có (tools/lib/pack-info.mjs, POST /api/packs/check),
 * và tiến độ thật trong lúc máy chủ giải nén (GET /api/packs/progress). Phần giao diện chạy trên Chromium thật, không có thì tự bỏ qua.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packExam, installExamPack } from '../lib/exam-pack.mjs';
import { packVisualDict, installPackage, buildCatalogJs } from '../lib/visual-dict-pack.mjs';
import { checkPack, oldCopies, removeOldCopy } from '../lib/pack-info.mjs';
import { readZip, scanZip, writeZip } from '../lib/zip.mjs';
import { tmpProject } from './mock-env.mjs';
import { open } from './khung-chung-trinh-duyet.mjs';

const ID = '2026-12-12-de-thi-mau';
const wav = (n) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(8 + n)]);
const webp = (s) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([8, 0, 0, 0]), Buffer.from('WEBP'), Buffer.from(String(s))]);
const tam = () => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-goi-'));
const xoa = (...d) => { for (const x of d) fs.rmSync(x, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };

/** Dựng một gói đề: `tieng` là cỡ thêm của từng tệp nghe (đổi cỡ = đổi tệp). */
async function goiDe(dir, { tao, tieng = [0, 0], prompt = 'Câu', ten = 'goi.zip' } = {}) {
  const goc = fs.mkdtempSync(path.join(dir, 'nguon-'));
  const sessionDir = path.join(goc, 'content', 'sessions', ID), mediaDir = path.join(goc, 'tai-lieu', ID);
  fs.mkdirSync(sessionDir, { recursive: true }); fs.mkdirSync(mediaDir, { recursive: true });
  tieng.forEach((n, i) => fs.writeFileSync(path.join(mediaDir, `q${i + 1}.wav`), wav(n)));
  fs.writeFileSync(path.join(sessionDir, 'session.json'), JSON.stringify({ date: '2026-12-12', title: 'Đề mẫu gói', exercises: [{ id: 'de-1', title: 'Đề 1', kind: 'mock', scope: '1',
    questions: tieng.map((_, i) => ({ id: `q${i + 1}`, no: i + 1, part: '1', choices: 4, prompt: `${prompt} ${i + 1}`, audio: `tai-lieu/${ID}/q${i + 1}.wav` })) }] }));
  const out = path.join(dir, ten);
  await packExam({ sessionDir, mediaDir, out, now: new Date(tao) });
  return out;
}
const P = 'tai-lieu/visual-toeic';
/** Dựng một gói sách (một cuốn). */
function goiSach(dir, { book, tao, nhan = 'a', ten = `${book}.zip` }) {
  const src = fs.mkdtempSync(path.join(dir, 'sach-')), n = book === 'oxford' ? 11 : 1, trang = n * 10;
  for (const d of ['vi', 'crops', 'pages']) fs.mkdirSync(path.join(src, d));
  fs.writeFileSync(path.join(src, 'catalog.js'), buildCatalogJs({ version: 1, source: book, totalPages: 200,
    stages: [{ stage: n, title: 'A', pageStart: trang, pageEnd: trang, localizedPages: 1, wordCount: 1, ...(book === 'oxford' ? { book } : {}) }],
    units: [{ stage: n, code: '001', title: 'U', pageStart: trang, pageEnd: trang }],
    pages: { [trang]: { page: trang, stage: n, origSrc: `${P}/pages/p${trang}.webp`, viSrc: `${P}/vi/p${trang}.webp`, wordIds: [`p${trang}_w01`], cropIds: [`c${n}`] } },
    crops: { [`c${n}`]: { id: `c${n}`, page: trang, src: `${P}/crops/c${n}.webp` } },
    words: [{ id: `p${trang}_w01`, word: 'skyline', page: trang, stage: n, vi: 'đường chân trời' }] }));
  fs.writeFileSync(path.join(src, 'vi', `p${trang}.webp`), webp(nhan));
  fs.writeFileSync(path.join(src, 'crops', `c${n}.webp`), webp('c'));
  fs.writeFileSync(path.join(src, 'pages', `p${trang}.webp`), webp('p'));
  const out = path.join(dir, ten);
  packVisualDict({ from: src, out, book, now: new Date(tao) });
  return out;
}
/** Phần giao diện đọc từ zip trong trình duyệt rồi gửi cho máy chủ so. */
function hoi(root, zip) {
  const buf = fs.readFileSync(zip), z = readZip(buf);
  return checkPack(root, { manifest: JSON.parse(z.get('nhip-goi-de.json') || z.get('nhip-goi-sach.json')), entries: scanZip(buf).map((e) => [e.name, e.size, e.crc]) });
}
const caiSach = (root, zip) => installPackage(fs.readFileSync(zip), { root });

test('Gói đề: mới, giống hệt, mới hơn, cũ hơn; đếm đúng tệp đổi, thêm, bớt và chữ đề có sửa không', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    const cu = await goiDe(d, { tao: '2026-12-20T00:00:00Z', ten: 'cu.zip' });
    const moi = await goiDe(d, { tao: '2026-12-22T00:00:00Z', tieng: [5, 0, 0], prompt: 'Câu sửa', ten: 'moi.zip' });
    const dongLai = await goiDe(d, { tao: '2026-12-25T00:00:00Z', ten: 'dong-lai.zip' });
    let r = hoi(root, cu);
    assert.equal(r.state, 'new');
    assert.deepEqual([r.pack.title, r.pack.exercises, r.pack.questions, r.pack.files], ['Đề mẫu gói', 1, 2, 2]);
    await installExamPack(cu, { root });
    assert.equal(hoi(root, cu).state, 'same');
    assert.equal(hoi(root, dongLai).state, 'same', 'đóng gói lại hôm khác mà ruột y hệt vẫn là giống hệt');
    r = hoi(root, moi);
    assert.equal(r.state, 'newer');
    assert.equal(r.have.createdAt, '2026-12-20T00:00:00.000Z');
    assert.deepEqual([r.have.questions, r.pack.questions], [2, 3]);
    assert.deepEqual(r.diff, { changed: 1, added: 1, removed: 0, text: true });
    await installExamPack(moi, { root });
    r = hoi(root, cu);
    assert.equal(r.state, 'older');
    assert.deepEqual(r.diff, { changed: 1, added: 0, removed: 1, text: true });
  } finally { xoa(d); }
});

test('Gói đề cài từ bản Nhịp trước (chưa ghi ngày): ruột giống thì vẫn nhận ra; gói đóng sau ngày cài là mới hơn; còn lại nói thật là không rõ', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    const goc = await goiDe(d, { tao: '2026-12-20T00:00:00Z', ten: 'goc.zip' });
    await installExamPack(goc, { root });
    const ses = path.join(root, 'content', 'sessions', ID);
    fs.rmSync(path.join(ses, 'nhip-goi-de.json'));
    fs.utimesSync(path.join(ses, 'session.json'), new Date('2026-12-21T00:00:00Z'), new Date('2026-12-21T00:00:00Z'));
    assert.equal(hoi(root, goc).state, 'same');
    assert.equal(hoi(root, await goiDe(d, { tao: '2026-12-22T00:00:00Z', tieng: [9, 0], ten: 'a.zip' })).state, 'newer');
    const r = hoi(root, await goiDe(d, { tao: '2026-12-19T00:00:00Z', tieng: [9, 0], ten: 'b.zip' }));
    assert.equal(r.state, 'different');
    assert.equal(r.have.createdAt, null);
  } finally { xoa(d); }
});

test('Gói sách: từng cuốn nhớ ngày của riêng nó, cài Oxford không làm mất ngày của 4800', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    const a1 = goiSach(d, { book: '4800', tao: '2026-12-20T00:00:00Z', ten: 'a1.zip' });
    const a2 = goiSach(d, { book: '4800', tao: '2026-12-22T00:00:00Z', nhan: 'chữ mới dài hơn', ten: 'a2.zip' });
    const ox = goiSach(d, { book: 'oxford', tao: '2026-12-21T00:00:00Z' });
    assert.equal(hoi(root, a1).state, 'new');
    await caiSach(root, a1);
    assert.equal(hoi(root, a1).state, 'same');
    assert.equal(hoi(root, ox).state, 'new', 'máy có 4800, chưa có Oxford');
    assert.deepEqual(hoi(root, ox).keeps, ['4800'], 'nói được cuốn nào giữ nguyên');
    await caiSach(root, ox);
    const r = hoi(root, a2);
    assert.equal(r.state, 'newer');
    assert.equal(r.have.createdAt, '2026-12-20T00:00:00.000Z');
    assert.deepEqual([r.diff.changed, r.diff.added], [1, 0]);
    await caiSach(root, a2);
    assert.equal(hoi(root, a1).state, 'older');
    assert.equal(hoi(root, ox).state, 'same');
    // Cài từ bản Nhịp trước: tệp mô tả chưa có mục "books"
    const f = path.join(root, P, 'nhip-goi-sach.json');
    const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    delete m.books;
    fs.writeFileSync(f, JSON.stringify(m));
    assert.equal(hoi(root, a2).state, 'same');
    assert.equal(hoi(root, a1).state, 'older');
    assert.equal(hoi(root, ox).have.createdAt, null, 'không rõ ngày thì nói không rõ, không đoán');
  } finally { xoa(d); }
});

test('Giải nén báo tiến độ từng tệp và nhường lượt cho máy chủ trả lời câu hỏi khác', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    const zip = await goiDe(d, { tao: '2026-12-20T00:00:00Z', tieng: Array(60).fill(3) });
    const thay = [];
    let nhip = 0;
    const t = setInterval(() => { nhip += 1; }, 0);
    await installExamPack(zip, { root, build: async () => ({ ok: true }), onProgress: (phase, done, total) => thay.push([phase, done, total]) });
    clearInterval(t);
    assert.deepEqual(thay[0], ['unpack', 0, 60]);
    assert.ok(thay.some(([p, n]) => p === 'unpack' && n > 0 && n < 60));
    assert.deepEqual(thay.at(-1).slice(0, 1), ['build']);
    assert.ok(nhip > 0, 'vòng lặp sự kiện vẫn chạy trong lúc giải nén');
    const s = [];
    await installPackage(fs.readFileSync(goiSach(d, { book: '4800', tao: '2026-12-20T00:00:00Z' })), { root, onProgress: (...x) => s.push(x) });
    assert.deepEqual(s.at(-1), ['unpack', 3, 3]);
  } finally { xoa(d); }
});

// ---------- Máy chủ và giao diện ----------
let coSqlite = true;
try { await import('node:sqlite'); } catch { coSqlite = false; }
let b = null;
before(async () => { b = coSqlite ? await open() : null; });
after(async () => { if (b) await b.close(); });

async function mayChu() {
  const { createServer } = await import('../server.mjs');
  const p = tmpProject('nhip-goi-srv-');
  for (const f of ['index.html', 'css', 'assets', 'data']) fs.cpSync(path.join(import.meta.dirname, '..', '..', f), path.join(p.root, f), { recursive: true, filter: (x) => !/tu-dien|content\.js/.test(path.basename(x)) });
  const probe = (await import('node:net')).createServer();
  const port = await new Promise((r) => probe.listen(0, '127.0.0.1', () => { const x = probe.address().port; probe.close(() => r(x)); }));
  const app = await createServer({ root: p.root, dataDir: path.join(p.dir, 'du-lieu'), port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  return { p, base: `http://127.0.0.1:${port}`, dong: async () => { await app.close(); p.rm(); } };
}

test('POST /api/packs/check: cần cookie và X-Nhip; mã buổi lạ, danh sách tệp lạ bị từ chối, không lộ tệp ngoài thư mục gói', { skip: coSqlite ? false : 'cần node:sqlite' }, async () => {
  const s = await mayChu();
  try {
    const cookie = ((await fetch(`${s.base}/`)).headers.get('set-cookie') || '').split(';')[0];
    const gui = (body, h = {}) => fetch(`${s.base}/api/packs/check`, { method: 'POST', body: JSON.stringify(body), headers: { Origin: s.base, Cookie: cookie, 'X-Nhip': '1', 'Content-Type': 'application/json', ...h } });
    const tot = { manifest: { kind: 'nhip-goi-de', version: 1, id: ID, title: 'x', createdAt: '2026-12-20T00:00:00Z' }, entries: [['session.json', 2, 1], ['media/a.wav', 3, 4]] };
    assert.equal((await gui(tot)).status, 200);
    assert.equal((await (await gui(tot)).json()).state, 'new');
    assert.equal((await gui(tot, { 'X-Nhip': '0' })).status, 403);
    assert.equal((await gui(tot, { Cookie: '' })).status, 401);
    for (const xau of [{ ...tot, manifest: { ...tot.manifest, id: '../../etc' } }, { ...tot, entries: 'x' }, { ...tot, entries: [[1, 2, 3]] }, { manifest: { kind: 'khac' }, entries: [] }, {}]) assert.equal((await gui(xau)).status, 400);
    assert.deepEqual(await (await fetch(`${s.base}/api/packs/progress`, { headers: { Cookie: cookie } })).json(), { running: false });
  } finally { await s.dong(); }
});

test('Giao diện: nhập gói đề hiện hộp nói rõ bản nào, thanh tiến độ, rồi dòng "Xong"; gói cũ hơn mặc định là Không nhập', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const s = await mayChu(), d = tam();
  const ctx = await b.browser.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage();
  p.setDefaultTimeout(8000);
  const loi = [];
  p.on('pageerror', (e) => loi.push(String(e)));
  try {
    const cu = await goiDe(d, { tao: '2026-12-20T03:00:00Z', ten: 'cu.zip' });
    const moi = await goiDe(d, { tao: '2026-12-22T03:00:00Z', tieng: Array(40).fill(7), ten: 'moi.zip' });
    await p.goto(`${s.base}/#/de-sach`);
    const chon = async (f) => {
      await p.click('[aria-controls="de-add-menu"]');
      const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-add="zip"]')]);
      await fc.setFiles(f);
      await p.waitForSelector('dialog[open]');
      return (await p.textContent('dialog[open]')).replace(/\s+/g, ' ');
    };
    const nhap = async () => {
      await p.click('dialog[open] button[value=ok]');
      await p.waitForSelector('.pack-job [role=progressbar]');
      await p.waitForSelector('.pack-job[data-state="done"]');
      const chu = (await p.textContent('.pack-job')).replace(/\s+/g, ' ');
      assert.equal(await p.getAttribute('.pack-job [role=progressbar]', 'aria-valuenow'), '100');
      await p.click('.pack-job [data-pack-close]');
      await p.waitForSelector('.pack-job', { state: 'detached' });
      return chu;
    };
    assert.match(await chon(cu), /Nhập đề “Đề mẫu gói”\?.*1 đề, 2 câu, 2 tệp.*tạo ngày 20\/12\/2026/);
    assert.match(await nhap(), /Xong.*Đề mẫu gói.*1 đề, 2 câu/);

    let chu = await chon(cu);
    assert.match(chu, /Máy đã có đúng bản này/);
    assert.equal(await p.evaluate(() => document.activeElement.value), 'cancel');
    await p.keyboard.press('Escape');

    chu = await chon(moi);
    assert.match(chu, /Có bản mới hơn/);
    assert.match(chu, /Trên máy.*20\/12\/2026.*Trong gói.*22\/12\/2026/);
    assert.match(chu, /2 tệp đổi, 38 tệp mới/);
    await p.click('dialog[open] button[value=ok]');
    await p.waitForSelector('.pack-job[data-state="done"] [data-pack-old]');
    assert.match(await p.textContent('.pack-job'), /Xong.*cập nhật/i);
    await p.click('[data-pack-old]');
    assert.equal(await p.evaluate(() => document.activeElement.value), 'cancel', 'xoá bản cũ cũng phải hỏi');
    await p.click('dialog[open] button[value=ok]');
    await p.waitForSelector('[data-pack-old]', { state: 'detached' });
    assert.deepEqual(fs.readdirSync(path.join(s.p.root, 'tai-lieu')).filter((x) => x.startsWith('_cu-')), []);
    await p.click('.pack-job [data-pack-close]');

    chu = await chon(cu);
    assert.match(chu, /Gói này cũ hơn bản trên máy/);
    assert.equal(await p.evaluate(() => document.activeElement.value), 'cancel', 'Enter theo quán tính không đè bản mới bằng bản cũ');
    await p.keyboard.press('Escape');
    assert.equal(fs.readdirSync(path.join(s.p.root, 'tai-lieu', ID)).length, 40, 'Huỷ thì bản mới còn nguyên');
    assert.deepEqual(loi, []);
  } finally { await ctx.close(); await s.dong(); xoa(d); }
});

test('Bản cũ sau khi cập nhật: liệt kê kèm dung lượng, xoá đúng bản được chọn, tên lạ bị từ chối', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    const a = await goiDe(d, { tao: '2026-12-20T00:00:00Z', ten: 'a.zip' }), c = await goiDe(d, { tao: '2026-12-22T00:00:00Z', tieng: [5, 5], ten: 'c.zip' });
    await installExamPack(a, { root });
    const r = await installExamPack(c, { root });
    await caiSach(root, goiSach(d, { book: '4800', tao: '2026-12-20T00:00:00Z', ten: 's1.zip' }));
    await caiSach(root, goiSach(d, { book: '4800', tao: '2026-12-21T00:00:00Z', nhan: 'mới', ten: 's2.zip' }));
    fs.mkdirSync(path.join(root, 'content', 'sessions', '_nhap-cua-toi'));
    const list = oldCopies(root);
    assert.deepEqual(list.map((x) => [x.kind, x.title]), [['de', 'Đề mẫu gói'], ['sach', 'Từ điển Hình ảnh']]);
    assert.equal(list[0].name, r.backup);
    assert.ok(list.every((x) => x.bytes > 0 && !Number.isNaN(Date.parse(x.at))));
    for (const xau of ['_nhap-cua-toi', '../may', '2026-12-12-de-thi-mau', 'visual-toeic', '_cu-20261229-120000-../../x', '', null]) assert.throws(() => removeOldCopy(root, xau), /không phải bản cũ/);
    assert.ok(removeOldCopy(root, r.backup).bytes > 0);
    assert.deepEqual(oldCopies(root).map((x) => x.kind), ['sach']);
    assert.ok(fs.existsSync(path.join(root, 'content', 'sessions', ID, 'session.json')), 'bản đang dùng còn nguyên');
    assert.ok(fs.existsSync(path.join(root, 'content', 'sessions', '_nhap-cua-toi')), 'thư mục khác không bị đụng');
  } finally { xoa(d); }
});
test('Gói sách mới chỉ sửa chữ, vị trí từ (ảnh y hệt) thì vẫn nói có khác', async () => {
  const d = tam(), root = path.join(d, 'may');
  fs.mkdirSync(root);
  try {
    await caiSach(root, goiSach(d, { book: '4800', tao: '2026-12-20T00:00:00Z', ten: 's1.zip' }));
    const s2 = goiSach(d, { book: '4800', tao: '2026-12-21T00:00:00Z', ten: 's2.zip' });
    const z = readZip(fs.readFileSync(s2));
    z.set('catalog.js', Buffer.from(z.get('catalog.js').toString('utf8').replace('đường chân trời', 'chân trời thành phố')));
    fs.writeFileSync(s2, writeZip([...z].map(([name, data]) => ({ name, data }))));
    const r = hoi(root, s2);
    assert.equal(r.state, 'newer');
    assert.deepEqual(r.diff, { changed: 0, added: 0, removed: 0, text: true });
  } finally { xoa(d); }
});
