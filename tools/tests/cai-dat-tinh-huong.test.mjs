/**
 * Trình cài trong các tình huống khó của người dùng thật (persona V1 Lan, V5 Minh, V6 Vy: docs/kiem-thu-cai-dat.md):
 * - Cài lần đầu bị dừng giữa chừng (hết chỗ trống, tắt máy, đóng cửa sổ) rồi chạy lại trình cài.
 * - Cập nhật bị dừng giữa chừng: mỗi tệp là bản cũ hay bản mới nguyên vẹn, dữ liệu học còn nguyên, chạy lại thì xong.
 * - Ổ đĩa đầy: trình cài báo bằng tiếng Việt, không in mã lỗi trơn.
 * - Thư mục cài có dấu cách và chữ Việt (tên người dùng "Nguyễn Văn Minh"), cả dạng NFD do macOS cũ, ổ HFS+ hay tệp zip tạo ra.
 * - Gói tải từ mạng mang dấu tải về (Windows: luồng Zone.Identifier, macOS: com.apple.quarantine): bản cài không mang theo.
 * Chạy gói thật (tools/package.mjs, giải nén bằng tools/lib/zip.mjs) trong thư mục tạm, không đụng lối tắt, Ứng dụng, ~/Applications.
 * Phần cần máy thật (SmartScreen, Gatekeeper, ổ đĩa nhỏ thật, proxy, tài khoản không quản trị, chip khác): tools/install-cases-e2e.mjs.
 *
 * Test đánh dấu todo là lỗi đã biết (docs/thu-nghiem/2026-12-16-persona/ket-qua.md, mục Bộ cài): node --test vẫn chạy và in kết quả
 * nhưng không làm npm run check trượt. Sửa xong lỗi thì bỏ todo để test giữ cho lỗi không quay lại.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { buildPackage } from '../package.mjs';
import { readZip } from '../lib/zip.mjs';
import { ROOT } from '../lib/content.mjs';
import { MARKER, copyApp, stopRunning } from '../install.mjs';
import { probe } from '../launch.mjs';

const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const [major, minor] = process.versions.node.split('.').map(Number);
const sqliteOk = await import('node:sqlite').then(() => true, () => false);
const needImport = major > 20 || (major === 20 && minor >= 6) || (major === 18 && minor >= 19) ? false : `Node ${process.version} chưa có --import`;
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const listRel = (dir, base = dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : [])
  .flatMap((d) => (d.isDirectory() ? listRel(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name)).split(path.sep).join('/')]));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const LEARNER = { 'du-lieu/nhip.db': 'HOC:nhip.db', 'content/sessions/2026-12-01-buoi-1/session.json': '{"id":"2026-12-01-buoi-1"}', 'tai-lieu/2026-12-01-buoi-1/de.pdf': 'HOC:pdf' };

/** Gói thật của hệ điều hành này, giải nén một lần cho cả tệp test. */
let pkgCache = null;
function pkg() {
  if (pkgCache) return pkgCache;
  const dir = tmp('nhip-goi-');
  const r = buildPackage({ root: ROOT, out: path.join(dir, 'dist'), withRuntime: false, os: isMac ? 'macos' : 'windows', log: () => {} });
  for (const [n, b] of readZip(fs.readFileSync(r.zip))) put(path.join(dir, 'giai-nen'), n, b);
  pkgCache = path.join(dir, 'giai-nen', 'Nhip');
  return pkgCache;
}

/** Bản sao gói với mọi tệp .js, .mjs, .html, .css đổi nội dung (giả "bản mới" để thử cập nhật). */
function newerPkg() {
  const dir = tmp('nhip-goi-moi-');
  const to = path.join(dir, 'Nhip');
  fs.cpSync(pkg(), to, { recursive: true });
  for (const f of listRel(to)) if (/\.(m?js|html|css)$/.test(f)) fs.appendFileSync(path.join(to, ...f.split('/')), f.endsWith('.html') ? '\n<!-- ban-moi -->\n' : '\n/* ban-moi */\n');
  return to;
}

/** Mô-đun nạp trước: lần ghi tệp .moi thứ N+1 chỉ ghi được một nửa rồi ném ENOSPC (ổ đĩa đầy giữa chừng). */
function diskFullPreload() {
  const f = path.join(tmp('nhip-day-'), 'het-cho.mjs');
  fs.writeFileSync(f, `import fs from 'node:fs';
const N = Number(process.env.NHIP_THU_HET_CHO_SAU || 0);
let n = 0;
const orig = fs.writeFileSync;
fs.writeFileSync = function (file, data, ...rest) {
  if (String(file).endsWith('.moi') && ++n > N) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
    orig.call(this, file, buf.subarray(0, Math.floor(buf.length / 2)));
    const e = new Error('ENOSPC: no space left on device, write');
    e.code = 'ENOSPC'; e.errno = -28; e.syscall = 'write';
    throw e;
  }
  return orig.call(this, file, data, ...rest);
};
`);
  return pathToFileURL(f).href;
}

/** Chạy trình cài của gói như người dùng chạy Cai-dat-Nhip (không lối tắt, không mở trình duyệt). */
function runInstaller(src, target, { fullAfter = null, extra = [] } = {}) {
  const pre = fullAfter === null ? [] : ['--import', diskFullPreload()];
  const env = { ...process.env, ...(fullAfter === null ? {} : { NHIP_THU_HET_CHO_SAU: String(fullAfter) }) };
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [...pre, path.join(src, 'tools', 'install.mjs'), '--target', target, '--no-shortcuts', '--no-open', ...extra],
    { encoding: 'utf8', env, cwd: os.tmpdir(), timeout: 180000 });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

test('Cài lần đầu bị dừng giữa chừng (ổ đầy, tắt máy, đóng cửa sổ) → chạy lại trình cài thì cài tiếp được, không bắt chọn thư mục khác', {
  todo: 'lỗi đã biết: dấu nhận bản cài chỉ ghi sau khi chép xong, nên thư mục cài dở bị coi là "đã có tệp khác (không phải Nhịp)"',
}, () => {
  const dir = tmp('nhip-cai-do-');
  const target = path.join(dir, 'Nhip');
  // Chép được 20 tệp đầu rồi dừng (như trình cài bị đóng hay ổ đầy giữa chừng)
  let n = 0;
  assert.throws(() => copyApp(pkg(), target, { write: (to, d) => { if (++n > 20) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); fs.writeFileSync(to, d); } }));
  assert.ok(listRel(target).length > 0, 'đã có tệp chép dở');
  const r = runInstaller(pkg(), target);
  assert.equal(r.code, 0, `chạy lại trình cài phải cài tiếp được: ${r.out.slice(-400)}`);
  assert.match(r.out, /Xong\./);
  assert.ok(fs.existsSync(path.join(target, MARKER)), 'có dấu nhận bản cài');
  assert.ok(fs.existsSync(path.join(target, 'index.html')));
});

test('Cài lần đầu bị dừng giữa chừng → gỡ được thư mục cài dở bằng trình gỡ (không phải tự xoá tay)', {
  todo: 'lỗi đã biết: thư mục cài dở không có dấu nhận bản cài nên trình gỡ từ chối',
}, () => {
  const dir = tmp('nhip-go-do-');
  const target = path.join(dir, 'Nhip');
  let n = 0;
  assert.throws(() => copyApp(pkg(), target, { write: (to, d) => { if (++n > 20) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); fs.writeFileSync(to, d); } }));
  const r = spawnSync(process.execPath, [path.join(pkg(), 'tools', 'install.mjs'), '--uninstall', '--target', target, '--yes', '--xoa-du-lieu'], { encoding: 'utf8', cwd: os.tmpdir() });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.ok(!fs.existsSync(target), 'không còn thư mục cài dở');
});

test('Cập nhật bị dừng giữa chừng (ổ đầy) → mỗi tệp là bản cũ hay bản mới nguyên vẹn, dữ liệu học còn nguyên; chạy lại thì xong, không còn tệp .moi', { skip: needImport }, () => {
  const dir = tmp('nhip-cap-nhat-do-');
  const target = path.join(dir, 'Nhip');
  const first = runInstaller(pkg(), target);
  assert.equal(first.code, 0, first.out);
  for (const [f, t] of Object.entries(LEARNER)) put(target, f, t);
  const oldPkg = pkg();
  const newPkg = newerPkg();

  const cut = runInstaller(newPkg, target, { fullAfter: 40 });
  assert.notEqual(cut.code, 0, 'trình cài phải báo chưa xong khi ổ đầy');
  assert.doesNotMatch(cut.out, /Xong\./, 'không được báo Xong khi chưa chép hết');
  const torn = [];
  let newer = 0;
  for (const f of listRel(newPkg)) {
    const p = path.join(target, ...f.split('/'));
    if (!fs.existsSync(p)) continue;
    const got = fs.readFileSync(p);
    const isNew = got.equals(fs.readFileSync(path.join(newPkg, ...f.split('/'))));
    const isOld = fs.existsSync(path.join(oldPkg, ...f.split('/'))) && got.equals(fs.readFileSync(path.join(oldPkg, ...f.split('/'))));
    if (isNew && !isOld) newer++;
    if (!isNew && !isOld && f !== 'data/content.js') torn.push(f);
  }
  assert.deepEqual(torn, [], 'không tệp ứng dụng nào ghi dở');
  assert.ok(newer > 0 && newer <= 40, `đã thay ${newer} tệp trước khi dừng`);
  for (const [f, t] of Object.entries(LEARNER)) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), t, `${f} còn nguyên`);

  const again = runInstaller(newPkg, target);
  assert.equal(again.code, 0, again.out);
  assert.match(again.out, /Xong\./);
  assert.match(fs.readFileSync(path.join(target, 'index.html'), 'utf8'), /ban-moi/, 'index.html là bản mới');
  assert.deepEqual(listRel(target).filter((f) => f.endsWith('.moi')), [], 'không còn tệp tạm .moi chiếm chỗ');
  for (const [f, t] of Object.entries(LEARNER)) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), t, `${f} còn nguyên sau khi cài lại`);
});

test('Ổ đĩa đầy: trình cài báo bằng tiếng Việt là không đủ chỗ trống (và cần khoảng bao nhiêu), không in mã lỗi trơn ENOSPC', {
  skip: needImport,
  todo: 'lỗi đã biết: trình cài in "Lỗi: ENOSPC: no space left on device", không kiểm chỗ trống trước khi chép',
}, () => {
  const dir = tmp('nhip-day-');
  const r = runInstaller(pkg(), path.join(dir, 'Nhip'), { fullAfter: 10 });
  assert.notEqual(r.code, 0);
  assert.match(r.out, /đầy|không đủ chỗ|chỗ trống|dung lượng/i, r.out.slice(-300));
  assert.doesNotMatch(r.out, /ENOSPC/, 'không in mã lỗi của hệ điều hành cho người học');
});

// Tên thư mục người dùng thật: "Nguyễn Văn Minh". NFD: cùng chữ nhưng tách dấu (macOS cũ, ổ HFS+, tệp zip tạo trên Mac).
for (const [form, name] of [['NFC', 'Nguyễn Văn Minh'.normalize('NFC')], ['NFD', 'Nguyễn Văn Minh'.normalize('NFD')]]) {
  test(`Thư mục cài có dấu cách và chữ Việt (${form}): cài, mở bằng trình mở, trang và /api trả lời, cập nhật, gỡ giữ dữ liệu học`, {
    skip: !sqliteOk ? `Node ${process.version} chưa có node:sqlite` : false,
  }, async () => {
    const dir = tmp('nhip-duong-dan-');
    const target = path.join(dir, name, 'Học TOEIC (bản thử)', 'Nhịp');
    const r = runInstaller(pkg(), target);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /Xong\./);
    fs.mkdirSync(path.join(target, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(target, 'du-lieu', '.khong-mo-trinh-duyet'), 'test\n');
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const l = spawnSync(process.execPath, [path.join(target, 'tools', 'launch.mjs'), '--khong-mo', '--tu-tat', '60'], { cwd: target, encoding: 'utf8', env, timeout: 90000 });
    assert.equal(l.status, 0, `trình mở: ${l.stdout}${l.stderr}`);
    try {
      let port = 0;
      const token = () => { try { return fs.readFileSync(path.join(target, 'du-lieu', '.token'), 'utf8'); } catch { return ''; } };
      for (let i = 0; i < 100 && !port; i++) {
        const p = Number((() => { try { return fs.readFileSync(path.join(target, 'du-lieu', '.cong'), 'utf8'); } catch { return 0; } })());
        if (p && await probe(p, token()) === 'nhip') port = p;
        else await sleep(300);
      }
      assert.ok(port, 'máy chủ trả lời sau khi mở');
      const page = await fetch(`http://127.0.0.1:${port}/`);
      assert.equal(page.status, 200);
      assert.match(await page.text(), /<html/i);
      const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
      const h = await fetch(`http://127.0.0.1:${port}/api/health`, { headers: { Cookie: cookie, 'X-Nhip': '1', Origin: `http://127.0.0.1:${port}` } });
      assert.equal(h.status, 200, '/api/health');
    } finally {
      await stopRunning(target);
    }
    put(target, 'du-lieu/ghi-chu-thu.txt', 'HOC');
    const up = runInstaller(pkg(), target);
    assert.equal(up.code, 0, up.out);
    assert.match(up.out, /Cập nhật/);
    const u = spawnSync(process.execPath, [path.join(target, 'tools', 'install.mjs'), '--uninstall', '--target', target, '--yes'], { encoding: 'utf8', cwd: os.tmpdir(), env });
    assert.equal(u.status, 0, `${u.stdout}${u.stderr}`);
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'ghi-chu-thu.txt'), 'utf8'), 'HOC', 'gỡ giữ dữ liệu học');
    assert.ok(!fs.existsSync(path.join(target, 'index.html')), 'tệp ứng dụng đã gỡ');
  });
}

test('Gói tải từ mạng: bản cài không mang dấu tải về (Windows: Zone.Identifier; macOS: com.apple.quarantine) nên mở không bị SmartScreen, Gatekeeper chặn từng tệp', {
  skip: !isWin && !isMac ? 'chỉ Windows (NTFS) và macOS' : false,
}, () => {
  const dir = tmp('nhip-tai-ve-');
  const src = path.join(dir, 'goi', 'Nhip');
  fs.cpSync(pkg(), src, { recursive: true });
  const files = ['index.html', 'tools/install.mjs', 'tools/launch.mjs', 'js/app.js'].filter((f) => fs.existsSync(path.join(src, ...f.split('/'))));
  assert.ok(files.length >= 3);
  const mark = (f) => {
    const p = path.join(src, ...f.split('/'));
    if (isWin) fs.writeFileSync(`${p}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://github.com/\r\n');
    else assert.equal(spawnSync('xattr', ['-w', 'com.apple.quarantine', '0083;00000000;Safari;', p]).status, 0);
  };
  const hasMark = (p) => (isWin ? fs.existsSync(`${p}:Zone.Identifier`) : spawnSync('xattr', ['-p', 'com.apple.quarantine', p]).status === 0);
  for (const f of files) mark(f);
  assert.ok(hasMark(path.join(src, ...files[0].split('/'))), 'gói giả có dấu tải về');
  const target = path.join(dir, 'Nhip');
  const r = runInstaller(src, target);
  assert.equal(r.code, 0, r.out);
  const marked = files.filter((f) => hasMark(path.join(target, ...f.split('/'))));
  assert.deepEqual(marked, [], 'tệp đã cài không còn dấu tải về');
});
