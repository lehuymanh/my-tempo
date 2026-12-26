/**
 * phong-chu: Be Vietnam Pro đi kèm app (assets/fonts/), không còn rơi về phông hệ thống chỉ có nét thường.
 *  - Tĩnh: mọi url() trong @font-face là tệp có thật, nằm trong gói cài và được máy chủ phục vụ; có giấy phép OFL; có ghi công.
 *  - Trình duyệt thật (CDP CSS.getPlatformFontsForNode): h1, thân trang, chữ phòng thi vẽ bằng Be Vietnam Pro, nét 600 khác 400;
 *    chữ Việt dựng sẵn và dấu rời đều có; phiên âm không dùng Be Vietnam Pro; đồng hồ chạy có bề rộng số cố định;
 *    không có yêu cầu mạng tới máy khác.
 * PHONG_CHU_ROOT: trỏ vào bản sao khác của dự án (để thấy bài kiểm đỏ trên mã cũ).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.PHONG_CHU_ROOT || path.resolve(HERE, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const { collect } = await import(pathToFileURL(path.join(ROOT, 'tools', 'package.mjs')).href);
const { isPublicPath } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'public.mjs')).href);

const css = read('css/tokens.css');
const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
const bvp = faces.filter((f) => /font-family:\s*"Be Vietnam Pro"\s*;/.test(f));
const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]).filter((u) => /\.woff2$/.test(u));

test('phong-chu: @font-face có đủ 4 nét đứng + nghiêng 400 cho 4 tập con, mọi url() là tệp có thật, trong gói và được phục vụ', () => {
  assert.equal(bvp.length, 20, 'cần 4 tập con × (4 nét đứng + 1 nghiêng)');
  assert.equal(urls.length, 20);
  const pack = new Set(collect(ROOT));
  for (const u of urls) {
    assert.ok(!/^[a-z]+:/i.test(u), `url phải tương đối, không gọi mạng: ${u}`);
    const abs = path.resolve(ROOT, 'css', u);
    assert.ok(fs.existsSync(abs), `thiếu tệp ${u}`);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    assert.ok(pack.has(rel), `${rel} không nằm trong gói cài`);
    assert.ok(isPublicPath(rel), `${rel} không được máy chủ phục vụ`);
    assert.equal(fs.readFileSync(abs).subarray(0, 4).toString(), 'wOF2', `${rel} không phải woff2`);
  }
  for (const f of bvp) {
    assert.match(f, /font-display:\s*swap/);
    assert.match(f, /unicode-range:/);
  }
  const weights = new Set(bvp.filter((f) => /font-style:\s*normal/.test(f)).map((f) => f.match(/font-weight:\s*(\d+)/)[1]));
  assert.deepEqual([...weights].sort(), ['400', '500', '600', '700']);
  assert.ok(bvp.some((f) => /font-style:\s*italic/.test(f) && /font-weight:\s*400/.test(f)));
});

test('phong-chu: giấy phép OFL đi kèm và được ghi công ở trang Nguồn và hướng dẫn', () => {
  assert.match(read('assets/fonts/OFL.txt'), /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.ok(new Set(collect(ROOT)).has('assets/fonts/OFL.txt'));
  const credits = read('js/features/credits.js');
  assert.ok(credits.includes('Be Vietnam Pro') && credits.includes('SIL OFL 1.1'), 'trang Nguồn thiếu ghi công phông');
  assert.ok(read('huong-dan.html').includes('SIL OFL 1.1'), 'huong-dan.html thiếu ghi công phông');
});

test('phong-chu: phông dự phòng có đủ nét 400/600/700 và số đo khớp phông thật', () => {
  const fb = faces.filter((f) => /"Be Vietnam Pro Fallback"/.test(f));
  assert.equal(fb.length, 3);
  assert.ok(fb.some((f) => /font-weight:\s*600/.test(f) && /Semibold/.test(f)));
  assert.ok(fb.some((f) => /font-weight:\s*700 900/.test(f) && /Bold/.test(f)));
  for (const f of fb) {
    const adj = Number(f.match(/size-adjust:\s*([\d.]+)%/)[1]) / 100;
    const asc = Number(f.match(/ascent-override:\s*([\d.]+)%/)[1]) / 100;
    const desc = Number(f.match(/descent-override:\s*([\d.]+)%/)[1]) / 100;
    // Đo trên tệp thật: ascent 1,000 em, descent 0,265 em; Chrome nhân số ghi với size-adjust
    assert.ok(Math.abs(asc * adj - 1.0) < 0.01, `ascent ${asc * adj}`);
    assert.ok(Math.abs(desc * adj - 0.265) < 0.01, `descent ${desc * adj}`);
  }
  assert.match(css, /--font-ipa:\s*"Segoe UI"/);
});

// ---- Trình duyệt thật ----
const CHROME = [process.env.NHIP_TEST_CHROMIUM, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome'].filter(Boolean).find((p) => fs.existsSync(p));
const PW = ['/opt/node-tools/node_modules/', path.join(ROOT, 'node_modules') + '/'].find((p) => fs.existsSync(path.join(p, 'playwright')));
let chromium = null;
try { if (CHROME && PW) chromium = createRequire(PW)('playwright').chromium; } catch { /* không có */ }
const bt = (name, fn) => test(name, { skip: chromium ? false : 'không có Chromium/Playwright', timeout: 60000 }, fn);

async function fontsOf(page, selector) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts;
}

bt('phong-chu: h1, thân trang, chữ phòng thi và nét 600 vẽ bằng Be Vietnam Pro (file://), không có yêu cầu mạng ngoài', async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const remote = [];
    page.on('request', (r) => { if (!/^(file|data|blob|about):/.test(r.url())) remote.push(r.url()); });
    await page.goto(pathToFileURL(path.join(ROOT, 'huong-dan.html')).href);
    await page.addStyleTag({ url: pathToFileURL(path.join(ROOT, 'css', 'base.css')).href });
    await page.addStyleTag({ url: pathToFileURL(path.join(ROOT, 'css', 'exam.css')).href });
    await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', `<div class="exam" id="t-exam"><p id="t-exam-p">Chọn đáp án đúng nhất: ề ế ổ ữ đ</p></div>
        <p id="t-400" style="font-weight:400;font-size:20px;margin:0">Học từ vựng tiếng Anh</p><p id="t-600" style="font-weight:600;font-size:20px;margin:0">Học từ vựng tiếng Anh</p>
        <p id="t-500" style="font-weight:500;margin:0">Học</p><p id="t-700" style="font-weight:700;margin:0">Học</p>
        <p id="t-i" style="font-style:italic;font-weight:600;margin:0">Học từ vựng</p>
        <p id="t-ipa" class="word__ipa" lang="en" style="margin:0">/ˌriːɪmˈbɜːrs/ ə ɪ ʊ ʃ θ ð ŋ</p>`);
      return document.fonts.ready;
    });
    for (const sel of ['h1', 'body > div p, p', '#t-exam-p', '#t-600', '#t-i']) {
      const fonts = await fontsOf(page, sel);
      assert.ok(fonts.length > 0, sel);
      for (const f of fonts) assert.match(f.postScriptName || '', /^BeVietnamPro-/, `${sel}: ${JSON.stringify(fonts)}`);
      assert.ok(fonts.every((f) => f.isCustomFont), `${sel}: không phải tệp phông đi kèm`);
    }
    // nét 600 là mặt chữ khác nét 400: chiều rộng khác và tên PostScript khác
    const w = await page.evaluate(() => ({ a: document.getElementById('t-400').firstChild && (() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('t-400')); return r.getBoundingClientRect().width; })(), b: (() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('t-600')); return r.getBoundingClientRect().width; })() }));
    assert.ok(w.b > w.a + 2, `nét 600 phải rộng hơn nét 400 (${w.a} → ${w.b})`);
    assert.equal((await fontsOf(page, '#t-400'))[0].postScriptName, 'BeVietnamPro-Regular');
    assert.equal((await fontsOf(page, '#t-600'))[0].postScriptName, 'BeVietnamPro-SemiBold');
    assert.equal((await fontsOf(page, '#t-500'))[0].postScriptName, 'BeVietnamPro-Medium');
    assert.equal((await fontsOf(page, '#t-700'))[0].postScriptName, 'BeVietnamPro-Bold');
    // Phiên âm: không dùng Be Vietnam Pro (thiếu ký hiệu IPA, sẽ trộn hai phông)
    const ipa = await fontsOf(page, '#t-ipa');
    assert.ok(ipa.every((f) => !/^BeVietnamPro-/.test(f.postScriptName || '')), `phiên âm: ${JSON.stringify(ipa)}`);
    assert.deepEqual(remote, [], 'không được gọi mạng');
  } finally { await browser.close(); }
});

bt('phong-chu: chữ Việt dựng sẵn lẫn dấu rời đều có glyph trong tệp phông (không rơi về phông khác)', async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(ROOT, 'huong-dan.html')).href);
    const lower = 'aăâbcdđeêghiklmnoôơpqrstuưvxy', marks = ['\u0300', '\u0301', '\u0309', '\u0303', '\u0323'];
    const vowels = 'aăâeêioôơuưy';
    const pre = [...vowels].flatMap((v) => marks.map((m) => (v + m).normalize('NFC'))).join('') + 'ĐđÂÊÔƠƯĂ' + lower + lower.toUpperCase();
    const split = [...vowels.toUpperCase() + vowels].flatMap((v) => marks.map((m) => v.normalize('NFD') + m)).join('');
    const sym = '≤ ≥ ≈ ⁰ ¹ ² … – — · × ‘ ’ “ ” € ™ ½';
    for (const weight of [400, 600, 700]) {
      for (const [label, text] of [['dựng sẵn', pre], ['dấu rời', split], ['ký hiệu', sym]]) {
        await page.evaluate(({ text, weight }) => { document.body.insertAdjacentHTML('beforeend', `<p id="g" style="font:${weight} 18px 'Be Vietnam Pro',monospace;font-synthesis:none">${text}</p>`); return document.fonts.ready; }, { text, weight });
        await page.evaluate(() => document.fonts.ready);
        const fonts = await fontsOf(page, '#g');
        await page.evaluate(() => document.getElementById('g').remove());
        const other = fonts.filter((f) => !/^BeVietnamPro-/.test(f.postScriptName || ''));
        assert.deepEqual(other, [], `${label} nét ${weight}: có chữ rơi về phông khác ${JSON.stringify(other)}`);
      }
    }
  } finally { await browser.close(); }
});

bt('phong-chu: đồng hồ chạy có bề rộng số cố định (Be Vietnam Pro không có số cùng bề rộng nên dùng phông đơn cách)', async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(path.join(ROOT, 'huong-dan.html')).href);
    await page.addStyleTag({ url: pathToFileURL(path.join(ROOT, 'css', 'base.css')).href });
    await page.addStyleTag({ url: pathToFileURL(path.join(ROOT, 'css', 'exam.css')).href });
    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<span class="exam-clock"><b data-exam-clock id="c">11:11</b></span>'); return document.fonts.ready; });
    const width = (t) => page.evaluate((t) => { const e = document.getElementById('c'); e.textContent = t; const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; }, t);
    const a = await width('11:11'), b = await width('00:00'), c = await width('88:88');
    assert.ok(Math.abs(a - b) < 0.5 && Math.abs(b - c) < 0.5, `bề rộng đồng hồ đổi theo số: ${a}, ${b}, ${c}`);
  } finally { await browser.close(); }
});
