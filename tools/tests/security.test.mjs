/** Kiểm thử bảo mật máy chủ cục bộ, ZIP, CLI, URL và các hồi quy ReDoS/prototype/CRC-32. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const skip = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const srv = sqliteOk ? await import('../server.mjs') : null;

async function freePort() {
  const probe = net.createServer();
  return new Promise((r) => probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }));
}

/** Máy chủ như khi chạy thật: du-lieu/ NẰM TRONG thư mục dự án (Nhip.cmd), có tools/, tai-lieu/. */
async function startServer() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-bm-'));
  const root = path.join(dir, 'app');
  for (const d of ['js', 'tools', 'tai-lieu/buoi', 'content/sessions/2026-10-02-bi-mat']) fs.mkdirSync(path.join(root, d), { recursive: true });
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  fs.writeFileSync(path.join(root, 'js', 'a.js'), 'window.x = 1;');
  fs.writeFileSync(path.join(root, 'tools', 'bi-mat.mjs'), 'secret');
  fs.writeFileSync(path.join(root, 'content', 'sessions', '2026-10-02-bi-mat', 'session.json'), '{"secret":true}');
  fs.writeFileSync(path.join(root, 'tai-lieu', 'buoi', 'hinh.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/state")</script></svg>');
  fs.writeFileSync(path.join(root, 'tai-lieu', 'buoi', 'trang.html'), '<!doctype html><script>fetch("/api/state")</script>');
  fs.writeFileSync(path.join(root, 'tai-lieu', 'buoi', 'de.pdf'), '%PDF-1.4\n%%EOF\n');
  fs.writeFileSync(path.join(root, 'tai-lieu', 'buoi', 'anh.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  const port = await freePort();
  const app = await srv.createServer({ root, dataDir: path.join(root, 'du-lieu'), port, log: () => {} });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${port}`;
  const page = await fetch(`${base}/`);
  const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
  await page.arrayBuffer();
  return { dir, root, port, base, app, cookie, close: async () => { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** Yêu cầu thô (đường dẫn giữ nguyên từng byte, không qua chuẩn hoá của fetch). */
function raw(port, p, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, headers: { Host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('latin1') }));
    });
    r.on('error', reject);
    r.end();
  });
}

test('Bảo mật: tệp tĩnh không vượt danh sách PUBLIC bằng %2F, %5C sau khi giải mã (mã thông báo, nhip.db, tools/); % lẻ → 400', { skip }, async () => {
  const s = await startServer();
  try {
    const token = fs.readFileSync(path.join(s.root, 'du-lieu', '.token'), 'utf8').trim();
    const evil = [
      '/js/..%2Fdu-lieu%2F.token', '/js/..%2fdu-lieu%2f.token', '/tai-lieu/..%2Fdu-lieu%2Fnhip.db', '/js/..%2Ftools%2Fbi-mat.mjs',
      '/tai-lieu/..%2Fcontent%2Fsessions%2F2026-10-02-bi-mat%2Fsession.json', '/js/%2E%2E%2Fdu-lieu%2F.token', '/js%2F..%2Fdu-lieu%2F.token',
      '/js/..%5Cdu-lieu%5C.token', '/js%5C..%5Cdu-lieu%5C.token', '/tai-lieu/buoi/..%2F..%2Fdu-lieu%2F.token', '/js/.%2F..%2Fdu-lieu%2F.token',
    ];
    for (const p of evil) {
      const r = await raw(s.port, p);
      assert.notEqual(r.status, 200, `không được phục vụ ${p}`);
      assert.ok(!r.body.includes(token), `${p} lộ mã thông báo`);
      assert.ok(!r.body.includes('SQLite format'), `${p} lộ nhip.db`);
      assert.ok(!r.body.includes('secret'), `${p} lộ tệp ngoài PUBLIC`);
    }
    // % lẻ (decodeURIComponent ném URIError): lỗi của yêu cầu, không phải lỗi máy chủ
    for (const p of ['/js/%E0%A4%A', '/js/%', '/tai-lieu/%zz.pdf']) assert.equal((await raw(s.port, p)).status, 400, p);
    // Đích yêu cầu mà new URL() không đọc được (máy lạ trong "//…"): 400, không phải 500
    for (const p of ['//[', 'http://[::1', '//a:b@/x']) assert.equal((await raw(s.port, p)).status, 400, p);
    // Đường dẫn hợp lệ vẫn chạy, kể cả tên có chữ Việt mã hoá
    assert.equal((await raw(s.port, '/js/a.js')).status, 200);
    assert.equal((await raw(s.port, '/tai-lieu/buoi/de.pdf')).status, 200);
    fs.writeFileSync(path.join(s.root, 'tai-lieu', 'buoi', 'Đề 1.mp3'), 'ID3');
    assert.equal((await raw(s.port, `/tai-lieu/buoi/${encodeURIComponent('Đề 1.mp3')}`)).status, 200);
    const idx = await raw(s.port, '/');
    assert.equal(idx.status, 200);
    assert.match(String(idx.headers['set-cookie']), new RegExp(`^nhip_token_${s.port}=`));
  } finally { await s.close(); }
});

test('Bảo mật: SVG, HTML trong tai-lieu/ (tệp người khác soạn) chạy trong sandbox CSP; PDF, ảnh, trang ứng dụng giữ nguyên', { skip }, async () => {
  const s = await startServer();
  try {
    for (const f of ['hinh.svg', 'trang.html']) {
      const r = await raw(s.port, `/tai-lieu/buoi/${f}`);
      assert.equal(r.status, 200, f);
      assert.equal(r.headers['content-security-policy'], 'sandbox', `${f}: script không chạy được cùng nguồn với ứng dụng (đọc /api/state)`);
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
    }
    // PDF hiện trong iframe của phòng thi (#/exam): sandbox chặn trình xem PDF của Chrome nên không đặt cho PDF; ảnh cũng vậy
    for (const f of ['de.pdf', 'anh.png']) {
      const r = await raw(s.port, `/tai-lieu/buoi/${f}`);
      assert.equal(r.status, 200, f);
      assert.equal(r.headers['content-security-policy'], undefined, f);
    }
    // Trang ứng dụng không bị sandbox (cookie, script của ứng dụng chạy bình thường)
    const idx = await raw(s.port, '/index.html');
    assert.doesNotMatch(String(idx.headers['content-security-policy']), /sandbox/);
  } finally { await s.close(); }
});

test('Bảo mật: Origin phải đúng http://127.0.0.1:<cổng> hoặc http://localhost:<cổng>; mã thông báo sai độ dài, sai một ký tự → 401', { skip }, async () => {
  const s = await startServer();
  try {
    const ok = (await raw(s.port, '/api/health', { Cookie: s.cookie, Origin: `http://127.0.0.1:${s.port}` })).status;
    assert.equal(ok, 200);
    assert.equal((await raw(s.port, '/api/health', { Cookie: s.cookie, Origin: `http://localhost:${s.port}` })).status, 200);
    assert.equal((await raw(s.port, '/api/health', { Cookie: s.cookie })).status, 200, 'không có Origin (GET cùng nguồn) vẫn được');
    for (const o of [`127.0.0.1:${s.port}`, `https://127.0.0.1:${s.port}`, `http://127.0.0.1:${s.port}.evil.com`, `http://127.0.0.1:${s.port + 1}`,
      `http://evil.com/http://127.0.0.1:${s.port}`, 'null', `ws://127.0.0.1:${s.port}`, `http://127.0.0.1:${s.port}/`]) {
      assert.equal((await raw(s.port, '/api/health', { Cookie: s.cookie, Origin: o })).status, 403, `Origin "${o}"`);
    }
    const token = s.cookie.split('=')[1];
    const flip = (t, i) => t.slice(0, i) + (t[i] === 'a' ? 'b' : 'a') + t.slice(i + 1);
    for (const t of ['', token.slice(0, 63), `${token}0`, flip(token, 0), flip(token, 63), token.toUpperCase(), `${token.slice(0, 32)}é${token.slice(33)}`]) {
      assert.equal((await raw(s.port, '/api/health', { Cookie: `nhip_token=${t}` })).status, 401, `mã "${t}"`);
      assert.equal((await raw(s.port, '/api/health', { Cookie: `nhip_token_${s.port}=${t}` })).status, 401, `mã "${t}" (tên theo cổng)`);
    }
  } finally { await s.close(); }
});

/** ZIP dựng tay: mỗi mục { name, data (byte đã nén hoặc để nguyên), method 0|8, size (cỡ khai trong thư mục trung tâm) }. */
function rawZip(entries) {
  const locals = [], centrals = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(e.method, 8);
    if (e.crc !== undefined) local.writeUInt32LE(e.crc >>> 0, 14);
    local.writeUInt32LE(e.data.length, 18); local.writeUInt32LE(e.size >>> 0, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(e.method, 10);
    if (e.crc !== undefined) central.writeUInt32LE(e.crc >>> 0, 16);
    central.writeUInt32LE(e.data.length, 20); central.writeUInt32LE(e.size >>> 0, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(off, 42);
    locals.push(local, name, e.data);
    centrals.push(central, name);
    off += 30 + name.length + e.data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('Bảo mật: ZIP nén cực mạnh (zip bomb trong DOCX, XLSX, PPTX) bị từ chối trước khi giải nén hết; tệp thật vẫn đọc được', async () => {
  const zlib = await import('node:zlib');
  const { readZip, writeZip } = await import('../lib/zip.mjs');
  const { docxToMarkdown } = await import('../lib/docx.mjs');
  const { detectKind } = await import('../lib/extract.mjs');
  const MB = 1024 * 1024;
  // Khai 1000 byte nhưng giải nén ra 64 MB (trước khi sửa: cả 64 MB vào bộ nhớ; tệp 1 MB → 1 GB, RSS +2 GB, 8,8 giây)
  const zeros = zlib.deflateRawSync(Buffer.alloc(64 * MB));
  const lying = rawZip([{ name: '[Content_Types].xml', data: Buffer.from('<Types/>'), method: 0, size: 8 }, { name: 'word/document.xml', data: zeros, method: 8, size: 1000 }]);
  let t0 = performance.now();
  assert.throws(() => readZip(lying), /nhiều hơn cỡ đã khai.*zip bomb/);
  assert.ok(performance.now() - t0 < 300, `từ chối ngay (${Math.round(performance.now() - t0)} ms)`);
  assert.throws(() => docxToMarkdown(lying), /không phải tệp \.docx hợp lệ.*zip bomb/);
  assert.equal(detectKind(lying, 'bom.docx'), 'zip', 'dò loại tệp không giải nén cả bom');
  // Khai thật 900 MB trong 1 MB (tỉ lệ 900:1): từ chối trước khi giải nén
  const honest = rawZip([{ name: 'xl/worksheets/sheet1.xml', data: Buffer.alloc(MB, 1), method: 8, size: 900 * MB }]);
  t0 = performance.now();
  assert.throws(() => readZip(honest), /zip bomb/);
  assert.ok(performance.now() - t0 < 100);
  // Tổng cỡ khai vượt 1 GB (nhiều mục vừa phải): từ chối cả tệp
  const many = rawZip(Array.from({ length: 3 }, (_, i) => ({ name: `ppt/media/v${i}.mp4`, data: Buffer.alloc(16), method: 0, size: 400 * MB })));
  assert.throws(() => readZip(many), /hơn 1024 MB/);
  // Tệp thật: XML nén mạnh, mục 0 byte, mục lưu nguyên vẫn đọc đúng; ghi rồi đọc lại không đổi
  const xml = Buffer.from(`<w:document>${'<w:p><w:r><w:t>The quarterly report is due on Friday.</w:t></w:r></w:p>'.repeat(20000)}</w:document>`);
  const ok = readZip(writeZip([{ name: 'word/document.xml', data: xml }, { name: 'trong.txt', data: '' }]));
  assert.equal(ok.get('word/document.xml').toString(), xml.toString());
  assert.equal(ok.get('trong.txt').length, 0);
  const stored = readZip(rawZip([{ name: 'a.bin', data: Buffer.from([1, 2, 3]), method: 0, size: 3 }]));
  assert.deepEqual([...stored.get('a.bin')], [1, 2, 3]);
});

test('Bảo mật: lệnh CLI chạy không cần hỏi (read, attach, vocab, dictation import) không đọc du-lieu/ khi thiếu --ngoai-du-an', async () => {
  const { tmpProject, cliAt, silentWav } = await import('./mock-env.mjs');
  const p = tmpProject('nhip-bm-cli-');
  try {
    const cli = cliAt(p.root);
    const data = path.join(p.root, 'du-lieu');
    fs.mkdirSync(path.join(data, 'sao-luu'), { recursive: true });
    const secret = 'MA-BI-MAT-CUA-NGUOI-HOC';
    fs.writeFileSync(path.join(data, '.token'), `${secret}\n`);
    fs.writeFileSync(path.join(data, 'ghi-chu.txt'), `101 A\n102 B\n${secret}\n`);
    fs.writeFileSync(path.join(data, 'sao-luu', 'tu.txt'), `abandon - từ bỏ\n${secret}\n`);
    fs.writeFileSync(path.join(data, 'phu-de.srt'), `1\n00:00:00,000 --> 00:00:02,000\n${secret} is here.\n`);
    fs.writeFileSync(path.join(p.root, 'content', '_inbox', 'nghe.wav'), silentWav(3));
    let r = cli(['new', '--date', '2026-10-02', '--title', 'Part 5', '--parts', '5']);
    assert.equal(r.status, 0, r.stderr);
    const id = fs.readdirSync(path.join(p.root, 'content', 'sessions')).find((x) => x.startsWith('2026-10-02'));
    const refused = (args, label) => {
      const out = cli(args);
      assert.notEqual(out.status, 0, `${label}: phải từ chối\n${out.stdout}${out.stderr}`);
      assert.match(out.stderr, /du-lieu/, `${label}: lời từ chối nói rõ du-lieu/`);
      assert.ok(!`${out.stdout}${out.stderr}`.includes(secret), `${label}: không in nội dung du-lieu/`);
    };
    refused(['read', 'du-lieu/ghi-chu.txt'], 'read');
    refused(['read', path.join(data, '.token')], 'read (đường dẫn tuyệt đối)');
    refused(['attach', id, 'du-lieu/.token', '--no-resource'], 'attach');
    refused(['vocab', id, 'du-lieu/sao-luu/tu.txt'], 'vocab');
    refused(['dictation', 'import', id, 'content/_inbox/nghe.wav', 'du-lieu/phu-de.srt', '--dry-run'], 'dictation import');
    assert.ok(!fs.existsSync(path.join(p.root, 'tai-lieu', id, '.token')), 'attach không chép du-lieu/ vào tai-lieu/ (máy chủ phục vụ tai-lieu/)');
    // Người học nói rõ (Claude Code hỏi trước khi chạy lệnh có --ngoai-du-an): đọc được
    r = cli(['read', 'du-lieu/ghi-chu.txt', '--ngoai-du-an']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /101 A/);
    // Tệp khác trong dự án vẫn đọc được như cũ
    fs.writeFileSync(path.join(p.root, 'content', '_inbox', 'khoa.txt'), '101 A\n');
    assert.equal(cli(['read', 'content/_inbox/khoa.txt']).status, 0);
  } finally { p.rm(); }
});

test('Bảo mật: liên kết "/\\evil.com", "/<tab>/evil.com" (trình duyệt hiểu là //evil.com, trang khác) thành "#" ở safeUrl, Markdown, normalizeLink', async () => {
  const { loadDomain } = await import('../lib/domain-loader.mjs');
  const TA = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js']);
  const U = TA.util;
  // Trình duyệt (WHATWG URL) coi "\" là "/" với http, file và bỏ tab, xuống dòng ở giữa: các dạng này đều trỏ ra máy evil.com
  for (const u of ['/\\evil.com', '/\\evil.com/x.pdf', '\\/evil.com', '/\t/evil.com', '/\n/evil.com', '/\r\n/evil.com', '//evil.com', '\\\\evil.com\\share']) {
    assert.equal(U.safeUrl(u), '#', JSON.stringify(u));
    assert.equal(U.normalizeLink(u).ok, false, `normalizeLink ${JSON.stringify(u)}`);
    // Thật sự trỏ ra ngoài khi đặt vào href (đối chiếu bằng bộ phân tích URL chuẩn)
    assert.equal(new URL(u, 'http://127.0.0.1:5180/index.html').host === '127.0.0.1:5180', false, `ví dụ đúng là liên kết ra ngoài: ${JSON.stringify(u)}`);
  }
  assert.match(String(TA.markdown.render('[đề](/\\evil.com)')), /href="#"/);
  // Liên kết hợp lệ giữ nguyên
  for (const u of ['https://example.com/a', 'tai-lieu/buoi-5/de.pdf#page=4', '/tai-lieu/x.pdf', './de.pdf', '../de.pdf', '#/session/1', 'mailto:a@b.c', 'de thi.pdf']) {
    assert.equal(U.safeUrl(u), u, u);
  }
  assert.match(String(TA.markdown.render('[đề](tai-lieu/de.pdf)')), /href="tai-lieu\/de\.pdf"/);
});

test('Hồi quy pdf.mjs: chuỗi 20.000 dấu gạch không treo ReDoS (< 200 ms)', async () => {
  const { blanksToApp, readPdf } = await import('../lib/pdf.mjs');
  const s = `${'-'.repeat(20000)} x`;
  const t0 = performance.now();
  assert.equal(blanksToApp(s), '___ x');
  assert.ok(performance.now() - t0 < 200, `blanksToApp quá chậm: ${Math.round(performance.now() - t0)} ms`);
  assert.equal(typeof readPdf, 'function');
});

test('Hồi quy schema.mjs: từ chối constructor, __proto__, prototype khi additionalProperties: false', async () => {
  const { validate } = await import('../lib/schema.mjs');
  const schema = { type: 'object', properties: { ok: { type: 'string' } }, additionalProperties: false };
  for (const rawJson of ['{"constructor":"x"}', '{"__proto__":{"polluted":1}}', '{"prototype":"x"}']) {
    const errs = validate(schema, JSON.parse(rawJson));
    assert.ok(errs.length >= 1, `phải từ chối ${rawJson}`);
    assert.match(errs[0].msg, /trường không hợp lệ|không được phép/);
  }
});

test('Hồi quy zip.mjs: từ chối entry có CRC-32 sai (stored và deflated)', async () => {
  const zlib = await import('node:zlib');
  const { readZip, crc32 } = await import('../lib/zip.mjs');
  const payload = Buffer.from('hello nhip zip');
  const badCrc = (crc32(payload) ^ 1) >>> 0;
  const storedBad = rawZip([{ name: 'a.txt', data: payload, method: 0, size: payload.length, crc: badCrc }]);
  assert.throws(() => readZip(storedBad), /CRC-32/);
  const deflatedBad = rawZip([{ name: 'b.txt', data: zlib.deflateRawSync(payload), method: 8, size: payload.length, crc: badCrc }]);
  assert.throws(() => readZip(deflatedBad), /CRC-32/);
});
