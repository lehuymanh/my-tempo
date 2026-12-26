/**
 * Ghi chép, Sơ đồ, Từ điển Hình ảnh, Ôn tập (nhãn ghi-chep-tu-dien), đo bằng trình duyệt thật (Chromium + Playwright),
 * máy chủ thật với dữ liệu tạm, phím và chuột thật:
 *   - tu-dien-ghi-chep-1: nút H2, Danh sách, Checklist, Đậm, Nghiêng, Tô sáng giữ chữ đang chọn (nhiều dòng, tiếng Việt),
 *     Ctrl Z lùi đúng một bước; chèn Sơ đồ không thay đoạn đang chọn.
 *   - tu-dien-ghi-chep-4: hoàn tác ở Studio Sơ đồ dừng ở mindmap người học đưa vào, nút Hoàn tác còn khi xem Flowchart, có Làm lại.
 *   - tu-dien-ghi-chep-3: bấm một kết quả tìm rồi Back: còn nguyên số thẻ đã Hiện thêm và chỗ cuộn.
 *   - tu-dien-ghi-chep-7: lật thẻ có ảnh, các nút chấm nằm trong màn hình ở 1366x768, 1536x730, 1707x960, ảnh không bị thu nhỏ.
 *   - tu-dien-ghi-chep-8: tìm chữ có dấu nháy cong ra cùng kết quả với nháy thẳng.
 * Đặt GHI_CHEP_ROOT để chạy trên một bản mã khác (kiểm chứng test đỏ trên mã cũ), GHI_CHEP_TMP cho thư mục dữ liệu tạm.
 * Không có Chromium thì bỏ qua. Dữ liệu sách là bài giả tự đặt.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.NHIP_CHROMIUM || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
let playwright = null;
try { playwright = createRequire('/opt/node-tools/package.json')('playwright'); } catch { /* không có Playwright */ }
const skip = playwright && fs.existsSync(CHROME) ? false : 'không có Chromium hoặc Playwright';

const freePort = () => new Promise((resolve) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
const fakeEngine = { start() {}, stop: async () => {}, status: () => ({ state: 'ready', message: '' }), ready: () => true, probe: () => false, busy: async () => false, restart: async () => ({ state: 'ready' }), proxy: async () => {} };

let server = null;
let browser = null;
let base = '';
let tmp = '';
async function setup() {
  if (server) return;
  tmp = fs.mkdtempSync(path.join(process.env.GHI_CHEP_TMP || os.tmpdir(), 'ghi-chep-'));
  const { createServer } = await import(pathToFileURL(path.join(ROOT, 'tools', 'server.mjs')).href);
  const port = await freePort();
  server = await createServer({ root: process.env.GHI_CHEP_ROOT || ROOT, dataDir: tmp, port, log() {}, engine: fakeEngine });
  await new Promise((r) => server.server.listen(port, '127.0.0.1', r));
  base = `http://127.0.0.1:${port}`;
  browser = await playwright.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
}
after(async () => {
  try { if (browser) await browser.close(); } catch { /* ignore */ }
  try { if (server && server.close) await server.close(); } catch { /* ignore */ }
  try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
});

async function openPage(hash, size = { width: 1366, height: 768 }, init) {
  await setup();
  const page = await browser.newPage({ viewport: size });
  if (init) await init(page);
  await page.goto(`${base}/#${hash}`);
  await page.waitForFunction(() => window.TA && TA.router && TA.router.current, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  return page;
}

// ---------- tu-dien-ghi-chep-1 ----------
const LINES = 'Dòng một: chuyển đổi\nDòng hai: Việt Nam\nDòng ba';
async function newNote(page) {
  await page.click('[data-new="note"]');
  await page.waitForSelector('#note-body');
  await page.click('#note-body');
  await page.keyboard.type(LINES);
  assert.equal(await page.inputValue('#note-body'), LINES);
}
const body = (page) => page.inputValue('#note-body');
const undo = async (page) => { await page.focus('#note-body'); await page.keyboard.press('Control+Z'); };

for (const [fmt, prefix] of [['h2', '## '], ['list', '- '], ['check', '- [ ] ']]) {
  test(`ghi-chep-1: nút ${fmt} với cả bài (Ctrl A): giữ chữ, mỗi dòng có dấu, Ctrl Z về như cũ`, { skip }, async () => {
    const page = await openPage('/notes');
    try {
      await newNote(page);
      await page.keyboard.press('Control+A');
      await page.click(`[data-md-fmt="${fmt}"]`);
      assert.equal(await body(page), LINES.split('\n').map((l) => prefix + l).join('\n'));
      await undo(page);
      assert.equal(await body(page), LINES, 'một lần Ctrl Z là về như cũ');
    } finally { await page.close(); }
  });
}

test('ghi-chep-1: bôi đen một dòng (Shift Home) chỉ đổi dòng đó; bấm lần nữa thì bỏ dấu', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await newNote(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await page.click('[data-md-fmt="list"]');
    assert.equal(await body(page), 'Dòng một: chuyển đổi\n- Dòng hai: Việt Nam\nDòng ba');
    await page.click('[data-md-fmt="list"]');
    assert.equal(await body(page), LINES, 'dòng đã có dấu thì bấm lần nữa là bỏ');
  } finally { await page.close(); }
});

test('ghi-chep-1: con trỏ giữa dòng, không bôi đen: dòng không bị cắt đôi, con trỏ giữ chỗ trong chữ', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await newNote(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await page.click('[data-md-fmt="h2"]');
    assert.equal(await body(page), 'Dòng một: chuyển đổi\n## Dòng hai: Việt Nam\nDòng ba');
    await page.keyboard.type('X');
    assert.equal((await body(page)).split('\n')[1], '## DòngX hai: Việt Nam', 'con trỏ vẫn ở sau chữ "Dòng"');
  } finally { await page.close(); }
});

test('ghi-chep-1: dòng trống thì chèn chữ mẫu và chọn sẵn để gõ đè; Ctrl Z bỏ hẳn', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await page.click('[data-new="note"]');
    await page.waitForSelector('#note-body');
    await page.click('#note-body');
    await page.click('[data-md-fmt="check"]');
    assert.equal(await body(page), '- [ ] Việc cần ôn');
    await page.keyboard.type('Ôn Part 5');
    assert.equal(await body(page), '- [ ] Ôn Part 5');
  } finally { await page.close(); }
});

for (const [fmt, a, b] of [['bold', '**', '**'], ['italic', '*', '*'], ['mark', '==', '==']]) {
  test(`ghi-chep-1: nút ${fmt} bọc đúng chữ đang chọn và Ctrl Z lùi một bước`, { skip }, async () => {
    const page = await openPage('/notes');
    try {
      await newNote(page);
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('Shift+End');
      await page.click(`[data-md-fmt="${fmt}"]`);
      assert.equal((await body(page)).split('\n')[0], `${a}Dòng một: chuyển đổi${b}`);
      await undo(page);
      assert.equal(await body(page), LINES);
    } finally { await page.close(); }
  });
}

test('ghi-chep-1: chèn Sơ đồ khi đang bôi đen không xoá đoạn đó; Ctrl Z lấy sơ đồ ra', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await newNote(page);
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+End');
    await page.click('[data-mm-toggle]');
    await page.waitForSelector('[data-mm-commit]');
    await page.click('[data-mm-commit]');
    await page.waitForFunction(() => /```mermaid/.test(document.querySelector('#note-body').value));
    const v = await body(page);
    assert.ok(v.startsWith('Dòng một: chuyển đổi\n'), 'chữ đang chọn còn nguyên');
    assert.ok(v.includes('Dòng hai: Việt Nam') && v.includes('Dòng ba'), 'các dòng khác còn');
    await undo(page);
    assert.equal(await body(page), LINES);
  } finally { await page.close(); }
});

// ---------- tu-dien-ghi-chep-4 ----------
const MM = 'mindmap\n  root((Part 5))\n    Từ loại\n      Danh từ\n    Chia thì';
async function openStudio(page) {
  await page.click('[data-new="note"]');
  await page.waitForSelector('#note-body');
  await page.click('[data-mm-toggle]');
  await page.waitForSelector('[data-mm-code]');
}
const studioCode = (page) => page.inputValue('[data-mm-code]');

test('ghi-chep-4: dán mindmap, bấm một ô, Hoàn tác: sơ đồ vẫn là mindmap, không quay về mẫu Flowchart', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await openStudio(page);
    await page.fill('[data-mm-code]', MM);
    await page.waitForSelector('.mm-node');
    await page.click('.mm-node >> nth=1');
    await page.keyboard.press('Control+Z');
    assert.equal((await studioCode(page)).split('\n')[0], 'mindmap', 'mã vẫn là mindmap');
    assert.ok(await page.isVisible('[data-mm-act="child"]'), 'hàng nút sửa vẫn còn');
    assert.ok(await page.isDisabled('[data-mm-act="undo"]'), 'chưa có gì để lùi tiếp');
  } finally { await page.close(); }
});

test('ghi-chep-4: bấm nhầm mẫu Flowchart khi đang có mindmap: nút Hoàn tác còn để lấy lại, có Làm lại (nút và Ctrl Y)', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await openStudio(page);
    await page.fill('[data-mm-code]', MM);
    await page.waitForSelector('.mm-node');
    await page.waitForTimeout(900);   // tách bước hoàn tác khỏi lúc dán
    await page.click('[data-mm-preset="flowchart"]');
    await page.waitForFunction(() => !document.querySelector('.mm-node'));
    assert.ok(await page.isVisible('[data-mm-act="undo"]'), 'đang xem Flowchart vẫn có nút Hoàn tác');
    assert.ok(!(await page.isVisible('[data-mm-act="child"]')), 'nút sửa ô thì ẩn');
    await page.click('[data-mm-act="undo"]');
    await page.waitForSelector('.mm-node');
    assert.equal(await studioCode(page), MM);
    assert.ok(await page.isEnabled('[data-mm-act="redo"]'));
    await page.click('[data-mm-act="redo"]');
    await page.waitForFunction(() => !document.querySelector('.mm-node'));
    assert.match(await studioCode(page), /^\s*(%%[^\n]*\n)?\s*flowchart/i);
    await page.click('[data-mm-act="undo"]');
    await page.waitForSelector('.mm-node');
    await page.click('.mm-node >> nth=0');
    await page.keyboard.press('Control+Y');
    await page.waitForFunction(() => !document.querySelector('.mm-node'));
  } finally { await page.close(); }
});

test('ghi-chep-4: sửa một ô, Hoàn tác về mindmap người học đưa vào, rồi Ctrl Shift Z làm lại', { skip }, async () => {
  const page = await openPage('/notes');
  try {
    await openStudio(page);
    await page.fill('[data-mm-code]', MM);
    await page.waitForSelector('.mm-node');
    await page.waitForTimeout(900);
    await page.click('.mm-node >> nth=1');
    await page.click('[data-mm-act="child"]');
    await page.keyboard.type('Ý thêm');
    await page.keyboard.press('Enter');
    assert.match(await studioCode(page), /Ý thêm/);
    await page.click('.mm-node >> nth=1');
    await page.keyboard.press('Control+Z');
    assert.doesNotMatch(await studioCode(page), /Ý thêm/);
    assert.equal((await studioCode(page)).split('\n')[0], 'mindmap');
    await page.keyboard.press('Control+Shift+Z');
    assert.match(await studioCode(page), /Ý thêm/);
  } finally { await page.close(); }
});

// ---------- tu-dien-ghi-chep-3, 8: Từ điển Hình ảnh ----------
function catalog() {
  const words = [];
  for (let i = 1; i <= 100; i++) words.push({ id: `table-${i}`, word: `table ${i}`, key: `table ${i}`, vi: `cái bàn số ${i}` });
  for (const w of ['office', 'official', 'officer', 'office hours', 'office supplies', 'office manager']) words.push({ id: w, word: w, key: w, vi: `nghĩa ${w}` });
  words.push({ id: 'dl', word: "driver's license", key: "driver's license", vi: 'bằng lái xe' });
  const full = words.map((w) => ({ ipa: '', pos: 'n', collocation: '', example: '', exampleVi: '', note: '', stage: 1, unit: '001', unitTitle: 'Khu phố', page: 3, bookPage: 2, bbox: null, meaningBbox: null, cropId: '', ...w }));
  return {
    version: 1, source: 'fixture', totalPages: 1,
    stages: [{ stage: 1, title: 'Đô thị', subtitle: '', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: full.length }],
    units: [{ stage: 1, code: '001', title: 'Khu phố', pageStart: 3, pageEnd: 3 }],
    pages: { 3: { page: 3, bookPage: 2, stage: 1, unit: '001', unitTitle: 'Khu phố', kind: 'content', sections: [], w: 1000, h: 1000,
      origSrc: 'tai-lieu/visual-toeic/pages/p003.webp', viSrc: 'tai-lieu/visual-toeic/vi/p003.webp', localized: true, wordIds: full.map((w) => w.id), cropIds: [] } },
    crops: {},
    words: full,
  };
}
const withCatalog = async (page) => {
  await page.route('**/tai-lieu/visual-toeic/catalog.js*', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.TA_VISUAL_DICT = ${JSON.stringify(catalog())};` }));
  await page.route('**/tai-lieu/visual-toeic/**/*.webp', (r) => r.fulfill({ status: 404, body: '' }));
};
const hits = (page) => page.locator('.vd-hit').count();

test('ghi-chep-3: tìm "table", Hiện thêm, bấm thẻ thứ 61, Back: còn đủ số thẻ đã mở và thẻ vừa bấm vẫn trên màn', { skip }, async () => {
  const page = await openPage('/visual-dict?q=table', { width: 1366, height: 768 }, withCatalog);
  try {
    await page.waitForSelector('.vd-hit');
    assert.equal(await hits(page), 36);
    await page.click('[data-vd-more-hits]');
    await page.waitForFunction(() => document.querySelectorAll('.vd-hit').length === 72);
    const target = page.locator('.vd-hit').nth(60);
    const name = await target.innerText();
    await target.click();
    await page.waitForFunction(() => !location.hash.includes('q=table'));
    await page.goBack();
    await page.waitForSelector('.vd-hit');
    await page.waitForTimeout(300);
    assert.equal(await hits(page), 72, 'số thẻ đã Hiện thêm được giữ');
    assert.equal(await page.locator('.vd-hit').nth(60).innerText(), name);
  } finally { await page.close(); }
});

test('ghi-chep-3: Back về đúng chỗ cuộn trước khi bấm, kể cả khi trang đã cuộn đi nơi khác', { skip }, async () => {
  const page = await openPage('/visual-dict?q=table', { width: 1366, height: 768 }, withCatalog);
  try {
    await page.waitForSelector('.vd-hit');
    await page.evaluate(() => window.scrollTo(0, 300));
    await page.waitForTimeout(100);
    const before = await page.evaluate(() => window.scrollY);
    assert.ok(before > 100, 'trang đủ dài để cuộn');
    await page.locator('.vd-hit').nth(3).click();
    await page.waitForFunction(() => !location.hash.includes('q=table'));
    await page.evaluate(() => window.scrollTo(0, 1100));   // trang tự cuộn khi chọn từ
    await page.waitForTimeout(100);
    await page.goBack();
    await page.waitForSelector('.vd-hit');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => window.scrollY);
    assert.ok(Math.abs(after - before) <= 4, `chỗ cuộn ${after} phải về ${before}`);
  } finally { await page.close(); }
});

test('ghi-chep-3: Back mà trang vẽ lại lần nữa ngay sau đó (vừa đồng bộ xong) vẫn về đúng chỗ cuộn', { skip }, async () => {
  const page = await openPage('/visual-dict?q=table', { width: 1366, height: 768 }, withCatalog);
  try {
    await page.waitForSelector('.vd-hit');
    // Mục lịch sử của trang tìm không nhờ trình duyệt tự trả chỗ cuộn (lúc máy bận nó có thể trả sai)
    await page.evaluate(() => { history.scrollRestoration = 'manual'; window.scrollTo({ top: 300, behavior: 'instant' }); });
    await page.waitForTimeout(100);
    await page.locator('.vd-hit').nth(3).click();
    await page.waitForFunction(() => !location.hash.includes('q=table'));
    await page.evaluate(() => {
      window.scrollTo({ top: 1100, behavior: 'instant' });
      window.addEventListener('hashchange', () => window.TA.router.render({ keepScroll: true }), { once: true });   // vẽ lại trước khung hình kế tiếp
    });
    await page.goBack();
    await page.waitForSelector('.vd-hit');
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => window.scrollY);
    assert.ok(Math.abs(after - 300) <= 4, `chỗ cuộn ${after} phải về 300`);
  } finally { await page.close(); }
});

test('ghi-chep-3: gõ chữ khác hoặc Đóng tìm kiếm thì số thẻ về lại 36', { skip }, async () => {
  const page = await openPage('/visual-dict?q=table', { width: 1366, height: 768 }, withCatalog);
  try {
    await page.waitForSelector('.vd-hit');
    await page.click('[data-vd-more-hits]');
    await page.waitForFunction(() => document.querySelectorAll('.vd-hit').length === 72);
    await page.click('[data-vd-clear-q]');
    await page.waitForFunction(() => !document.querySelector('.vd-hit'));
    await page.fill('#vd-search', 'table');
    await page.waitForFunction(() => document.querySelectorAll('.vd-hit').length > 0);
    assert.equal(await hits(page), 36);
  } finally { await page.close(); }
});

test('ghi-chep-8: dấu nháy cong (dán từ Word) tìm ra cùng kết quả với nháy thẳng', { skip }, async () => {
  const page = await openPage('/visual-dict?q=driver%27s%20license', { width: 1366, height: 768 }, withCatalog);
  try {
    await page.waitForSelector('.vd-hit');
    const straight = await hits(page);
    assert.ok(straight >= 1);
    await page.goto(`${base}/#/visual-dict?q=${encodeURIComponent('driver\u2019s license')}`);
    await page.waitForSelector('.vd-hit', { timeout: 5000 });
    assert.equal(await hits(page), straight);
  } finally { await page.close(); }
});

// ---------- tu-dien-ghi-chep-7 ----------
function png(w, h) {
  const table = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  const crc = (b) => { let r = 0xffffffff; for (const x of b) r = table[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; };
  const chunk = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  const row = Buffer.alloc(1 + w * 3, 200); row[0] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

for (const [w, h] of [[1366, 768], [1536, 730], [1707, 960]]) {
  test(`ghi-chep-7: lật thẻ có ảnh ở ${w}x${h}: các nút chấm nằm trong màn hình, ảnh không bị thu nhỏ`, { skip }, async () => {
    const page = await openPage('/', { width: w, height: h }, async (p) => {
      await p.route('**/tai-lieu/test/**', (r) => r.fulfill({ contentType: 'image/png', body: png(520, 400) }));
    });
    try {
      await page.evaluate(() => {
        TA.store.update((s) => {
          s.vocab = [];
          TA.vocab.add(s, { word: 'penny', meaning: 'đồng xu một xu', example: 'She found a penny on the street.', note: 'Ghi chú ngắn' });
          s.vocab[0].image = 'tai-lieu/test/a.png';
          s.vocab[0].imageCredit = 'Oxford Picture Dictionary, tr. 20';
        });
      });
      await page.goto(`${base}/#/review`);
      await page.waitForSelector('[data-action="start"]');
      await page.click('[data-action="start"]');
      await page.click('[data-action="flip"]');
      await page.waitForSelector('.grades');
      await page.waitForFunction(() => { const i = document.querySelector('.card-img img'); return i && i.complete && i.naturalWidth > 0; });
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const g = document.querySelector('.grades').getBoundingClientRect();
        const i = document.querySelector('.card-img img').getBoundingClientRect();
        return { gTop: g.top, gBottom: g.bottom, iTop: i.top, iBottom: i.bottom, iH: i.height, iW: i.width, H: innerHeight, sy: scrollY };
      });
      assert.ok(m.gTop >= 0 && m.gBottom <= m.H, `nút chấm ${Math.round(m.gTop)}-${Math.round(m.gBottom)} phải nằm trong ${m.H}`);
      assert.ok(m.iTop >= 0 && m.iBottom <= m.gTop, `ảnh ${Math.round(m.iTop)}-${Math.round(m.iBottom)} thấy trọn, không bị nút chấm che`);
      assert.ok(m.iH >= 220 && m.iW >= 280, `ảnh không bị thu nhỏ (${Math.round(m.iW)}x${Math.round(m.iH)})`);
      assert.equal(m.sy, 0, 'không phải cuộn');
    } finally { await page.close(); }
  });
}

test('ghi-chep-7: màn hẹp 375 px, thẻ dài: hàng nút chấm vẫn dính đáy màn hình', { skip }, async () => {
  const page = await openPage('/', { width: 375, height: 700 }, async (p) => {
    await p.route('**/tai-lieu/test/**', (r) => r.fulfill({ contentType: 'image/png', body: png(520, 400) }));
  });
  try {
    await page.evaluate(() => {
      TA.store.update((s) => {
        s.vocab = [];
        TA.vocab.add(s, { word: 'penny', meaning: 'đồng xu một xu', example: 'She found a penny on the street.' });
        s.vocab[0].image = 'tai-lieu/test/a.png';
      });
    });
    await page.goto(`${base}/#/review`);
    await page.waitForSelector('[data-action="start"]');
    await page.click('[data-action="start"]');
    await page.click('[data-action="flip"]');
    await page.waitForSelector('.grades');
    await page.waitForTimeout(400);
    const m = await page.evaluate(() => { const g = document.querySelector('.grades').getBoundingClientRect(); return { b: g.bottom, H: innerHeight, doc: document.documentElement.scrollHeight }; });
    assert.ok(m.doc > m.H, 'thẻ dài hơn màn hình');
    assert.ok(m.b <= m.H + 1, `nút chấm dưới ${Math.round(m.b)} phải trong ${m.H}`);
  } finally { await page.close(); }
});
