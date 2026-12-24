/**
 * Cài, mở, gỡ đơn giản (bấm biểu tượng, máy chủ tự tắt, gỡ có hộp thoại), tools/install.mjs, tools/launch.mjs, tools/server.mjs:
 * - Máy chủ --tu-tat: tự tắt khi không còn trang Nhịp nào mở, không yêu cầu nào đang xử lý, và bộ máy Nói & Viết rảnh (watchIdle).
 * - POST /api/shutdown: qua đủ kiểm tra như mọi /api/* (cookie, X-Nhip, Origin); chỉ máy chủ của main() (có onShutdown) nhận.
 * - Trình mở nhận ra đúng Nhịp của thư mục mình (mã thông báo), cổng có chương trình khác, cổng trống.
 * - Trình cài/gỡ: không gỡ thư mục hệ thống, thư mục nhà, kho mã nguồn (.git), thư mục không có dấu nhận bản cài; không cài vào
 *   thư mục đang có tệp khác; gỡ sạch chuyển dữ liệu học vào Thùng rác, Thùng rác lỗi thì trả dữ liệu về nguyên chỗ; hộp thoại
 *   chọn "Huỷ" thì không gỡ gì; ứng dụng macOS chỉ gỡ đúng ứng dụng của Nhịp, của đúng thư mục cài.
 * - writeZip ghi quyền thực thi (tệp .command của gói macOS).
 * - Windows: mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng (khoá thử HKCU:\Software\NhipKiemThu, không đụng khoá thật).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import {
  uninstallRefusal, installRefusal, isNhipDir, writeMarker, MARKER, USER_DATA, trashUserData, uninstall, stopRunning,
  serverRunning, makeMacApps, removeMacApps, isOurMacApp, MAC_APPS, icnsFromIco, registerApp, readAppEntry, unregisterApp, stopLeftoverProcesses,
} from '../install.mjs';
import { probe, probeSaved } from '../launch.mjs';
import { writeZip } from '../lib/zip.mjs';
import { ROOT } from '../lib/content.mjs';

const sqliteOk = await import('node:sqlite').then(() => true, () => false);
const srv = sqliteOk ? await import('../server.mjs') : null;
const needSqlite = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const filesUnder = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? filesUnder(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name)).split(path.sep).join('/')]));

/** Bản cài giả: vài tệp ứng dụng, dữ liệu học, dấu nhận bản cài. */
function fakeInstall(dir) {
  const target = path.join(dir, 'Nhip');
  for (const f of ['index.html', 'tools/install.mjs', 'js/app.js', 'engine/src/x.py']) put(target, f, `app:${f}`);
  const learner = ['du-lieu/nhip.db', 'du-lieu/noi-viet/toeic.sqlite3', 'content/sessions/2026-10-01-a/session.json', 'content/_inbox/2026-10-01/de.pdf', 'tai-lieu/2026-10-01-a/de.pdf'];
  for (const f of learner) put(target, f, `HOC:${f}`);
  writeMarker(target, { version: 'thu' });
  return { target, learner };
}

/** Cookie của yêu cầu thành { tên: giá trị }. */
const jar = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((x) => x.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, v.join('=')]));

test('--tu-tat (watchIdle): còn trang mở hay yêu cầu đang xử lý thì chờ; không còn gì suốt idleMs thì tắt; bộ máy Nói & Viết bận thì hoãn', { skip: needSqlite }, async () => {
  let pages = 1, inflight = 0, busy = false, stopped = 0, asked = 0;
  const app = { activity: () => ({ pages, inflight }), engine: { busy: async () => { asked++; return busy; } } };
  const cancel = srv.watchIdle(app, { idleMs: 120, everyMs: 20, busyRetryMs: 100, stop: () => { stopped++; } });
  try {
    await sleep(300);
    assert.equal(stopped, 0, 'còn trang mở: không tắt');
    pages = 0; inflight = 1;
    await sleep(300);
    assert.equal(stopped, 0, 'đang nhận tệp, ghi dữ liệu: không tắt');
    inflight = 0; busy = true;
    await sleep(400);
    assert.equal(stopped, 0, 'bộ máy đang chấm bài: không tắt');
    assert.ok(asked >= 1, 'đã hỏi bộ máy');
    busy = false;
    await sleep(400);
    assert.equal(stopped, 1, 'rảnh hẳn: tắt đúng một lần');
  } finally { cancel(); }
});

test('POST /api/shutdown: cần cookie, X-Nhip, Origin của mình; máy chủ không có onShutdown (test, dev) trả 404; có thì trả 200 rồi mới tắt', { skip: needSqlite }, async () => {
  for (const withHook of [false, true]) {
    const dir = tmp('nhip-tat-');
    const root = path.join(dir, 'app');
    put(root, 'index.html', '<!doctype html><title>t</title>');
    put(root, 'data/content.js', 'window.TA_CONTENT = {};');
    const port = await new Promise((r) => { const p = http.createServer(); p.listen(0, '127.0.0.1', () => { const n = p.address().port; p.close(() => r(n)); }); });
    let called = 0;
    const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu'), port, log: () => {}, setupEnv: { env: {}, home: dir }, onShutdown: withHook ? () => { called++; } : null });
    await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
    try {
      const base = `http://127.0.0.1:${port}`;
      const cookie = ((await fetch(`${base}/`)).headers.get('set-cookie') || '').split(';')[0];
      assert.equal((await fetch(`${base}/api/shutdown`, { method: 'POST', headers: { 'X-Nhip': '1' } })).status, 401, 'thiếu cookie');
      assert.equal((await fetch(`${base}/api/shutdown`, { method: 'POST', headers: { Cookie: cookie } })).status, 403, 'thiếu X-Nhip');
      assert.equal((await fetch(`${base}/api/shutdown`, { method: 'POST', headers: { Cookie: cookie, 'X-Nhip': '1', Origin: 'http://evil.example' } })).status, 403, 'Origin lạ');
      assert.equal(called, 0);
      const r = await fetch(`${base}/api/shutdown`, { method: 'POST', headers: { Cookie: cookie, 'X-Nhip': '1' } });
      assert.equal(r.status, withHook ? 200 : 404);
      await sleep(50);
      assert.equal(called, withHook ? 1 : 0);
      assert.deepEqual(app.activity(), { pages: 0, inflight: 0 }, 'activity(): không trang nào mở, không yêu cầu nào dở');
    } finally { await app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test('Trình mở (probe): Nhịp đúng mã thông báo → "nhip"; chương trình khác hay Nhịp của thư mục khác → "khac"; không ai nghe → "trong"', async () => {
  const nhip = http.createServer((req, res) => {
    // Như máy chủ thật từ 2.5: cookie tên theo cổng (tools/lib/cookie.mjs)
    const ok = jar(req)[`nhip_token_${req.socket.localPort}`] === 'dung';
    res.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    res.end(ok ? JSON.stringify({ app: 'nhip-toeic' }) : '{}');
  });
  const other = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"app":"khac"}'); });
  await new Promise((r) => nhip.listen(0, '127.0.0.1', r));
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  try {
    assert.equal(await probe(nhip.address().port, 'dung'), 'nhip');
    assert.equal(await probe(nhip.address().port, 'sai'), 'khac', 'Nhịp của thư mục khác (mã thông báo khác)');
    assert.equal(await probe(other.address().port, 'dung'), 'khac', 'chương trình khác trên cổng');
    const free = other.address().port;
    await new Promise((r) => other.close(r));
    assert.equal(await probe(free, 'dung'), 'trong');
  } finally { nhip.close(); }
});

test('stopRunning: chờ cả cổng đóng lẫn du-lieu/.cong mất (máy chủ chỉ xoá .cong khi bộ máy Nói & Viết đã thoát); bản cũ không có lệnh tắt → "ban-cu"', async () => {
  for (const old of [false, true]) {
    const dir = tmp('nhip-tat-han-');
    try {
      const { target } = fakeInstall(dir);
      put(target, 'du-lieu/.token', 'tok');
      const cong = path.join(target, 'du-lieu', '.cong');
      const s = http.createServer((req, res) => {
        // Máy chủ bản trước 2.5 chỉ đọc tên cũ nhip_token: trình cài mới vẫn phải tắt được nó khi cài đè
        if (jar(req).nhip_token !== 'tok') { res.writeHead(401); res.end(); return; }
        if (req.url === '/api/shutdown' && req.method === 'POST') {
          if (old) { res.writeHead(404); res.end('{}'); return; }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end('{}');
          // Như máy chủ thật: đóng cổng ngay, còn .cong chỉ mất sau khi bộ máy thoát (ở đây: gần 1 giây sau)
          setTimeout(() => { s.close(); s.closeAllConnections(); }, 30);
          setTimeout(() => fs.rmSync(cong, { force: true }), 900);
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ app: 'nhip-toeic' }));
      });
      await new Promise((r) => s.listen(0, '127.0.0.1', r));
      fs.writeFileSync(cong, String(s.address().port));
      const t0 = Date.now();
      const st = await stopRunning(target, { timeoutMs: 5000 });
      if (old) {
        assert.equal(st, 'ban-cu');
        s.close(); s.closeAllConnections();
      } else {
        assert.equal(st, 'da-tat');
        assert.ok(Date.now() - t0 >= 850, `chờ tới khi .cong mất (${Date.now() - t0} ms)`);
        assert.ok(!fs.existsSync(cong));
      }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const empty = tmp('nhip-khong-chay-');
  try { assert.equal(await stopRunning(fakeInstall(empty).target), 'khong-chay', 'chưa từng chạy (không có mã thông báo)'); } finally { fs.rmSync(empty, { recursive: true, force: true }); }
});

test('An toàn: không gỡ thư mục nhà, thư mục tạm của hệ thống, kho mã nguồn, thư mục không có dấu nhận bản cài; không cài vào thư mục đang có tệp khác', () => {
  const dir = tmp('nhip-an-toan-');
  try {
    assert.match(uninstallRefusal(os.homedir()), /thư mục hệ thống hoặc thư mục cá nhân/);
    assert.match(uninstallRefusal(fs.realpathSync.native(os.tmpdir())), /thư mục hệ thống hoặc thư mục cá nhân/);
    assert.match(uninstallRefusal(ROOT), /kho mã nguồn|không phải thư mục cài/, 'kho mã nguồn của dự án');
    put(dir, 'la/tai-lieu-rieng.docx');
    assert.match(uninstallRefusal(path.join(dir, 'la')), /không phải thư mục cài Nhịp/);
    assert.match(installRefusal(path.join(dir, 'la')), /đã có tệp khác/);
    assert.match(installRefusal(os.homedir()), /thư mục hệ thống hoặc thư mục cá nhân/);
    assert.equal(installRefusal(path.join(dir, 'chua-co')), null, 'thư mục chưa có: cài được');
    const { target } = fakeInstall(dir);
    assert.ok(isNhipDir(target));
    assert.equal(uninstallRefusal(target), null);
    assert.equal(installRefusal(target), null, 'cài đè lên bản cài Nhịp: được');
    fs.mkdirSync(path.join(target, '.git'));
    assert.match(uninstallRefusal(target), /kho mã nguồn/);
    assert.throws(() => uninstall(target), /kho mã nguồn/, 'uninstall() tự kiểm, không chỉ dòng lệnh');
    assert.ok(fs.existsSync(path.join(target, 'index.html')), 'không xoá gì khi từ chối');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Gỡ sạch: dữ liệu học gom vào một mục "Dữ liệu học Nhịp <ngày giờ>" rồi vào Thùng rác; Thùng rác lỗi hay bị huỷ thì mọi tệp về nguyên chỗ, nguyên nội dung', () => {
  const dir = tmp('nhip-thung-rac-');
  try {
    const { target, learner } = fakeInstall(dir);
    uninstall(target); // gỡ ứng dụng trước, như trình gỡ
    const before = filesUnder(target).sort();
    for (const fail of [{ ok: false, how: 'Thùng rác giả', error: 'ổ đĩa không có Thùng rác' }, { ok: false, how: 'Thùng rác giả', error: 'bạn đã huỷ' }]) {
      let seen = '';
      const r = trashUserData(target, { trashFn: (stage) => { seen = stage; return fail; } });
      assert.equal(r.ok, false);
      assert.equal(r.error, fail.error);
      assert.match(path.basename(seen), /^Dữ liệu học Nhịp \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}(?:-\d+)?$/);
      assert.deepEqual(filesUnder(target).sort(), before, 'mọi tệp về nguyên chỗ');
      for (const f of learner) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), `HOC:${f}`);
      assert.ok(!fs.existsSync(seen), 'không còn thư mục gom');
    }
    const bin = path.join(dir, 'thung-rac');
    const r = trashUserData(target, { trashFn: (stage) => { fs.mkdirSync(bin); fs.renameSync(stage, path.join(bin, path.basename(stage))); return { ok: true, how: 'Thùng rác giả' }; } });
    assert.equal(r.ok, true);
    const inBin = path.join(bin, r.name);
    for (const f of learner) assert.equal(fs.readFileSync(path.join(inBin, ...f.split('/')), 'utf8'), `HOC:${f}`, `${f} nằm trong Thùng rác, nguyên nội dung`);
    for (const u of USER_DATA) assert.ok(!fs.existsSync(path.join(target, ...u.split('/'))), `${u} đã rời thư mục cài`);
    uninstall(target, { wipeData: true });
    assert.ok(!fs.existsSync(target), 'thư mục cài không còn gì');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Gỡ: thư mục gom "Dữ liệu học Nhịp …" còn sót từ lượt gỡ sạch hỏng trước là dữ liệu học, không bao giờ bị xoá (kể cả --xoa-du-lieu)', () => {
  const dir = tmp('nhip-gom-sot-');
  try {
    const { target } = fakeInstall(dir);
    // trashUserData: Thùng rác hỏng mà trả về chỗ cũ cũng hỏng thì dữ liệu học "để nguyên trong thư mục gom"
    const stale = 'Dữ liệu học Nhịp 2026-12-01 10.00/du-lieu/nhip.db';
    put(target, stale, 'HOC:con-sot');
    uninstall(target);
    assert.equal(fs.readFileSync(path.join(target, ...stale.split('/')), 'utf8'), 'HOC:con-sot', 'gỡ giữ dữ liệu: còn nguyên');
    uninstall(target, { wipeData: true });
    assert.equal(fs.readFileSync(path.join(target, ...stale.split('/')), 'utf8'), 'HOC:con-sot', 'gỡ xoá dữ liệu: thư mục gom cũ vẫn còn nguyên');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Gỡ bằng hộp thoại: chọn "Huỷ" thì không gỡ gì; chọn "giữ dữ liệu học" thì chỉ còn dữ liệu học và dấu nhận bản cài', () => {
  const dir = tmp('nhip-hop-thoai-');
  try {
    const { target, learner } = fakeInstall(dir);
    const run = (auto) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--hoi'],
      { encoding: 'utf8', env: { ...process.env, NHIP_DIALOG_AUTO: auto, NHIP_LNK_DIRS: path.join(dir, 'loi-tat'), NHIP_MAC_APPS: path.join(dir, 'Apps'), NHIP_REG_KEY: 'HKCU:\\Software\\NhipKiemThu\\KhongDung' }, timeout: 60000 });
    const before = filesUnder(target).sort();
    let r = run('2');
    assert.match(r.stdout, /Đã huỷ: chưa gỡ gì/, r.stdout + r.stderr);
    assert.equal(r.status, 0);
    assert.deepEqual(filesUnder(target).sort(), before, 'Huỷ: không mất tệp nào');
    r = run('0');
    assert.match(r.stdout, /Đã gỡ Nhịp \(\d+ tệp\)/, r.stdout + r.stderr);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(filesUnder(target).sort(), [...learner, MARKER].sort(), 'chỉ còn dữ liệu học và dấu nhận bản cài');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('macOS: ứng dụng "Nhịp TOEIC" (mở) và "Gỡ cài đặt Nhịp TOEIC" (gỡ): Info.plist, tệp chạy, biểu tượng .icns; chỉ gỡ ứng dụng của Nhịp, của đúng thư mục cài; không ghi đè ứng dụng lạ trùng tên', { skip: process.platform === 'win32' ? 'quyền tệp Unix' : false }, () => {
  const dir = tmp('nhip-mac-app-');
  try {
    const target = path.join(dir, "Nhip có dấu 'nháy'");
    fs.mkdirSync(path.join(target, 'assets'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'assets', 'nhip.ico'), path.join(target, 'assets', 'nhip.ico'));
    const apps = path.join(dir, 'Applications');
    const made = makeMacApps(target, { appsDir: apps, version: '9.9.9', node: '/opt/node/bin/node' });
    assert.deepEqual(made.map((p) => path.basename(p)), MAC_APPS.map((a) => a.name));
    for (const [i, a] of MAC_APPS.entries()) {
      const app = made[i];
      assert.ok(isOurMacApp(app));
      const plist = fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8');
      assert.ok(plist.includes(`<key>CFBundleIdentifier</key><string>${a.id}</string>`));
      assert.match(plist, /<key>LSUIElement<\/key><true\/>/, 'không giữ biểu tượng ở Dock');
      assert.match(plist, /<key>CFBundleShortVersionString<\/key><string>9\.9\.9<\/string>/);
      const exe = path.join(app, 'Contents', 'MacOS', a.exec);
      assert.equal(fs.statSync(exe).mode & 0o777, 0o755);
      const sh = fs.readFileSync(exe, 'utf8');
      assert.match(sh, /^#!\/bin\/bash\n/);
      assert.ok(sh.includes("'/opt/node/bin/node'"), 'node là đường dẫn đầy đủ (ứng dụng không có PATH của dòng lệnh)');
      assert.ok(sh.includes(`'${target.replace(/'/g, "'\\''")}/tools/`), 'đường dẫn có dấu nháy đơn được bọc an toàn');
      const icns = fs.readFileSync(path.join(app, 'Contents', 'Resources', 'nhip.icns'));
      assert.equal(icns.subarray(0, 4).toString(), 'icns');
      assert.equal(icns.readUInt32BE(4), icns.length);
    }
    assert.match(fs.readFileSync(path.join(made[0], 'Contents', 'MacOS', MAC_APPS[0].exec), 'utf8'), /tools\/launch\.mjs'\n$/);
    assert.match(fs.readFileSync(path.join(made[1], 'Contents', 'MacOS', MAC_APPS[1].exec), 'utf8'), /'--uninstall' '--hoi'\n$/);
    assert.deepEqual(removeMacApps(path.join(dir, 'thu-muc-khac'), { appsDir: apps }), [], 'ứng dụng của bản cài khác: không gỡ');
    assert.equal(removeMacApps(target, { appsDir: apps }).length, 2);
    assert.ok(!fs.existsSync(made[0]) && !fs.existsSync(made[1]));
    // Ứng dụng lạ trùng tên: không ghi đè khi cài, không xoá khi gỡ
    put(apps, `${MAC_APPS[0].name}/Contents/Info.plist`, '<plist><dict><key>CFBundleIdentifier</key><string>com.khac.app</string></dict></plist>');
    assert.throws(() => makeMacApps(target, { appsDir: apps }), /không phải của Nhịp/);
    removeMacApps(target, { appsDir: apps });
    assert.ok(fs.existsSync(path.join(apps, MAC_APPS[0].name, 'Contents', 'Info.plist')), 'ứng dụng lạ còn nguyên');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('icnsFromIco: biểu tượng .icns từ các ảnh PNG 16, 32, 64, 256 px của assets/nhip.ico', () => {
  const icns = icnsFromIco(fs.readFileSync(path.join(ROOT, 'assets', 'nhip.ico')));
  const types = [];
  for (let p = 8; p < icns.length; p += icns.readUInt32BE(p + 4)) {
    types.push(icns.toString('ascii', p, p + 4));
    assert.equal(icns.readUInt32BE(p + 8), 0x89504e47, 'mỗi mục là PNG');
  }
  assert.deepEqual(types.sort(), ['ic08', 'icp4', 'icp5', 'icp6']);
});

test('writeZip: mục có mode ghi quyền Unix (Archive Utility, ditto, unzip giữ quyền thực thi); mục không có mode như cũ', () => {
  const buf = writeZip([{ name: 'a.command', data: '#!/bin/bash\n', mode: 0o755 }, { name: 'b.txt', data: 'b' }]);
  let end = buf.length - 22;
  while (buf.readUInt32LE(end) !== 0x06054b50) end--;
  let p = buf.readUInt32LE(end + 16);
  const got = [];
  for (let i = 0; i < 2; i++) {
    const n = buf.readUInt16LE(p + 28);
    got.push([buf.toString('utf8', p + 46, p + 46 + n), buf.readUInt16LE(p + 4) >> 8, (buf.readUInt32LE(p + 38) >>> 16).toString(8)]);
    p += 46 + n + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  assert.deepEqual(got, [['a.command', 3, '100755'], ['b.txt', 0, '0']]);
});

test('Windows: mục "Nhịp TOEIC" trong Cài đặt → Ứng dụng (khoá thử): tên, nơi cài, lệnh gỡ có ngoặc kép; chỉ xoá mục trỏ đúng thư mục cài', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, () => {
  const dir = tmp('nhip-reg-');
  const old = process.env.NHIP_REG_KEY;
  process.env.NHIP_REG_KEY = 'HKCU:\\Software\\NhipKiemThu\\Uninstall\\NhipTOEIC';
  try {
    const target = path.join(dir, 'Nhịp có dấu');
    put(target, 'assets/nhip.ico');
    registerApp(target, { version: '9.9.9' });
    const e = readAppEntry();
    assert.equal(e.DisplayName, 'Nhịp TOEIC');
    assert.equal(e.DisplayVersion, '9.9.9');
    assert.equal(e.InstallLocation, target);
    assert.equal(e.UninstallString, `"${path.join(target, 'Go-cai-dat-Nhip.cmd')}"`);
    assert.equal(e.QuietUninstallString, `"${path.join(target, 'Go-cai-dat-Nhip.cmd')}" --yes`);
    unregisterApp(path.join(dir, 'noi-khac'));
    assert.ok(readAppEntry(), 'mục của bản cài khác: giữ nguyên');
    unregisterApp(target);
    assert.equal(readAppEntry(), null);
  } finally {
    spawnSync('powershell.exe', ['-NoProfile', '-Command', "Remove-Item -LiteralPath 'HKCU:\\Software\\NhipKiemThu' -Recurse -Force -ErrorAction SilentlyContinue"], { windowsHide: true });
    if (old === undefined) delete process.env.NHIP_REG_KEY; else process.env.NHIP_REG_KEY = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Trình mở (probeSaved): máy chủ của thư mục này còn chạy mà im lặng thì đợi, vẫn im thì "dung-im" (không mở bản thứ hai); .cong cũ thì "trong"', async () => {
  let n = 0;
  const s = http.createServer((req, res) => { if (++n >= 3) res.writeHead(200, { 'content-type': 'application/json', 'x-nhip-server': '1', connection: 'close' }).end('{"app":"nhip-toeic"}'); });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  const quick = (p, t, o) => probe(p, t, { ...o, timeoutMs: 300 });
  try {
    assert.equal(await probeSaved(port, 'x', { alive: () => true, ask: quick }), 'nhip', 'trả lời ở lần hỏi thứ ba');
    n = -1000;
    assert.equal(await probeSaved(port, 'x', { waitMs: 700, alive: () => true, ask: quick }), 'dung-im');
    const before = n;
    assert.equal(await probeSaved(port, 'x', { alive: () => false, ask: quick }), 'trong', 'cổng do chương trình khác giữ, máy chủ đã tắt: không đợi');
    assert.equal(n, before + 1);
  } finally { s.closeAllConnections?.(); s.close(); }
  assert.equal(await probeSaved(port, 'x', { alive: () => assert.fail('không ai nghe thì không cần hỏi tiến trình') }), 'trong');
});

test('serverRunning: chỉ tính máy chủ của đúng thư mục; trình mở đang hiện hộp thoại không tính; không liệt kê được thì coi là còn', () => {
  const T = path.resolve(os.tmpdir(), 'Nhip'), at = (dir, f) => ({ pid: 77, ppid: 1, exe: process.execPath, cmd: `node ${path.join(dir, 'tools', f)}` });
  assert.equal(serverRunning(T, { list: () => [at(T, 'server.mjs')] }), true);
  assert.equal(serverRunning(T, { list: () => [at(T, 'launch.mjs')] }), false);
  assert.equal(serverRunning(T, { list: () => [at(`${T}2`, 'server.mjs')] }), false);
  assert.equal(serverRunning(T, { list: () => [] }), true);
});

test('stopRunning: Nhịp trả lời chậm vẫn được tắt đàng hoàng; im lặng quá hạn mà tiến trình còn thì "khong-tat-duoc", không coi là không chạy', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-cham-'));
  const run = async (name, reply, opts) => {
    const target = path.join(dir, name), data = path.join(target, 'du-lieu');
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, '.token'), 'a'.repeat(64));
    const calls = [];
    const s = http.createServer((req, res) => { calls.push(`${req.method} ${req.url}`); reply(req, res, calls.length, () => { fs.rmSync(path.join(data, '.cong'), { force: true }); s.close(); s.closeAllConnections?.(); }); });
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    fs.writeFileSync(path.join(data, '.cong'), String(s.address().port));
    try { return { st: await stopRunning(target, opts), calls }; } finally { s.closeAllConnections?.(); s.close(); }
  };
  const health = (res) => res.writeHead(200, { 'content-type': 'application/json', connection: 'close' }).end('{"app":"nhip-toeic"}');
  try {
    const slow = await run('cham', (req, res, n, stop) => {
      if (req.url === '/api/shutdown') { res.writeHead(200, { connection: 'close' }).end('{}'); setTimeout(stop, 50); return; }
      setTimeout(() => health(res), n === 1 ? 2000 : 0);
    }, { timeoutMs: 5000 });
    assert.equal(slow.st, 'da-tat');
    assert.ok(slow.calls.includes('POST /api/shutdown'));
    const mute = () => {};
    let asked = 0;
    const hung = await run('treo', mute, { probeMs: 1500, alive: () => { asked++; return true; } });
    assert.equal(hung.st, 'khong-tat-duoc');
    assert.equal(asked, 1);
    assert.ok(hung.calls.length >= 2, 'có hỏi lại');
    assert.equal((await run('cong-cu', mute, { probeMs: 0, alive: () => false })).st, 'khong-chay', '.cong cũ, cổng do chương trình khác giữ: vẫn cài được');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stopLeftoverProcesses: chỉ tiến trình của đúng thư mục cài (tệp chạy hay dòng lệnh trong tools\\), kèm cây con; không đụng "Nhip2", Node lạ, chính mình và tiến trình cha', { skip: process.platform === 'win32' ? false : 'đường dẫn Windows' }, () => {
  const T = 'C:\\Users\\A\\AppData\\Local\\Programs\\Nhip';
  const procs = [
    { pid: 10, ppid: 1, exe: `${T}\\runtime\\node.exe`, cmd: `"${T}\\runtime\\node.exe" "${T}\\tools\\launch.mjs"` },
    { pid: 11, ppid: 10, exe: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', cmd: 'powershell.exe -EncodedCommand AAA' },
    { pid: 12, ppid: 11, exe: 'C:\\x\\conhost.exe', cmd: 'conhost.exe' },
    { pid: 20, ppid: 1, exe: `${T.toLowerCase()}\\engine\\.venv\\scripts\\python.exe`, cmd: 'python.exe -m uvicorn' },
    { pid: 21, ppid: 20, exe: 'C:\\Python312\\python.exe', cmd: 'python.exe -m uvicorn' },
    { pid: 30, ppid: 1, exe: 'C:\\Program Files\\nodejs\\node.exe', cmd: `node "${T}\\tools\\server.mjs"` },
    { pid: 40, ppid: 1, exe: `${T}2\\runtime\\node.exe`, cmd: `"${T}2\\runtime\\node.exe" "${T}2\\tools\\launch.mjs"` },
    { pid: 41, ppid: 1, exe: 'C:\\Program Files\\nodejs\\node.exe', cmd: 'node unrelated.js' },
    { pid: 50, ppid: 1, exe: null, cmd: null },
    { pid: 51, ppid: 1, exe: 'C:\\Users\\A\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', cmd: `"C:\\Users\\A\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe" "${T}\\tools\\x.mjs"` },
    { pid: 52, ppid: 51, exe: 'C:\\Users\\A\\AppData\\Local\\Programs\\Microsoft VS Code\\Code.exe', cmd: 'Code.exe --type=renderer' },
    { pid: 60, ppid: 1, exe: `${T}\\runtime\\node.exe`, cmd: 'tien trinh cha cua trinh go' },
    { pid: 61, ppid: 60, exe: `${T}\\runtime\\node.exe`, cmd: 'chinh trinh go' },
  ];
  const killed = [];
  const stopped = stopLeftoverProcesses(T, { list: () => procs, kill: (pid) => killed.push(pid), self: 61 });
  assert.deepEqual([...stopped].sort((a, b) => a - b), [10, 11, 12, 20, 21, 30], 'đúng bản cài này + cây con; trình soạn thảo mở tệp trong tools\\ (51, 52) không bị tắt');
  assert.ok(!stopped.includes(60) && !stopped.includes(61), 'không đụng chính mình và tiến trình cha');
  assert.deepEqual(killed.sort((a, b) => a - b), [10, 20, 30], 'chỉ gọi kill trên gốc cây (taskkill /T lo phần con)');
  assert.deepEqual(stopLeftoverProcesses(T, { list: () => [], kill: () => assert.fail('không có gì để tắt') }), []);
});

/** Giữ khoá độc quyền một tệp (Windows: libuv mở tệp kèm FILE_SHARE_DELETE nên chỉ khoá kiểu này mới chặn được việc xoá). */
async function lockFile(file) {
  const { spawn } = await import('node:child_process');
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$s = [IO.File]::Open('${file.replace(/'/g, "''")}', 'Open', 'Read', 'None'); Write-Host READY; Start-Sleep -Seconds 120`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((res, rej) => { ps.stdout.on('data', (d) => { if (String(d).includes('READY')) res(); }); ps.once('exit', () => rej(new Error('khoá thất bại'))); setTimeout(() => rej(new Error('hết giờ khoá')), 20000); });
  return ps;
}

test('Windows: hộp thoại quá hạn (timeoutMs) trả nút mặc định, không rơi sang hỏi trên dòng lệnh', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, async () => {
  const { choose } = await import('../lib/dialog.mjs');
  const old = process.env.NHIP_DIALOG_AUTO; delete process.env.NHIP_DIALOG_AUTO;
  try {
    const t0 = Date.now();
    assert.equal(await choose('thử', ['A', 'B'], { def: 1, timeoutMs: 300 }), 'B');
    assert.ok(Date.now() - t0 < 20000, 'không chờ mãi');
  } finally { if (old !== undefined) process.env.NHIP_DIALOG_AUTO = old; }
});

test('uninstall(keepRetry) giữ tệp gỡ lại; lượt xoá cuối chỉ xoá tệp gỡ lại và dấu nhận bản cài khi mọi tệp khác đã hết', () => {
  const dir = tmp('nhip-thu-lai-');
  try {
    const { target } = fakeInstall(dir);
    put(target, 'Go-cai-dat-Nhip.cmd', 'rem go'); put(target, 'tools/lib/dialog.mjs'); put(target, 'package.json', '{"name":"nhip-toeic"}');
    const n = uninstall(target, { keepRetry: true });
    assert.equal(n.failed.length, 0);
    for (const f of ['Go-cai-dat-Nhip.cmd', 'tools/install.mjs', 'tools/lib/dialog.mjs', MARKER]) assert.ok(fs.existsSync(path.join(target, ...f.split('/'))), `${f} còn để thử lại`);
    assert.ok(!fs.existsSync(path.join(target, 'js', 'app.js')), 'tệp ứng dụng khác đã xoá');
    assert.equal(uninstallRefusal(target), null, 'vẫn là bản cài Nhịp: chạy lại được');
    // Còn một tệp khác sót lại (giả lập tệp bị khoá ở lượt trước): không được xoá tệp gỡ lại và dấu nhận
    put(target, 'du-lieu/con-lai.db');
    const m = uninstall(target, { wipeData: true, keepRetry: true });
    assert.equal(m.failed.length, 0);
    assert.ok(fs.existsSync(path.join(target, MARKER)) && fs.existsSync(path.join(target, 'Go-cai-dat-Nhip.cmd')), 'keepRetry giữ cả dấu nhận');
    const wiped = uninstall(target, { wipeData: true });
    assert.equal(wiped.failed.length, 0);
    assert.ok(!fs.existsSync(target), 'mọi tệp đã hết thì xoá cả tệp gỡ lại và dấu nhận');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Windows: gỡ sạch (--xoa-du-lieu) mà một tệp trong du-lieu bị khoá → không báo "đã xoá", giữ lối tắt, mục Ứng dụng, tệp gỡ, dấu nhận; hết khoá, gỡ lại thì hết thư mục', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, async () => {
  const dir = tmp('nhip-khoa-du-lieu-');
  const key = 'HKCU:\\Software\\NhipKiemThu\\KhoaDuLieu\\NhipTOEIC';
  const old = process.env.NHIP_REG_KEY;
  process.env.NHIP_REG_KEY = key;
  let locker = null;
  try {
    const { target } = fakeInstall(dir);
    put(target, 'assets/nhip.ico'); put(target, 'Go-cai-dat-Nhip.cmd', 'rem go'); put(target, 'tools/lib/dialog.mjs'); put(target, 'du-lieu/bi-khoa.db');
    const lnkDir = path.join(dir, 'lnk'); put(lnkDir, 'Nhịp TOEIC.lnk');
    registerApp(target, { version: 'thu' });
    locker = await lockFile(path.join(target, 'du-lieu', 'bi-khoa.db'));
    const run = () => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--yes', '--xoa-du-lieu'],
      { encoding: 'utf8', env: { ...process.env, NHIP_LNK_DIRS: lnkDir, NHIP_REG_KEY: key }, timeout: 120000 });
    let r = run();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /Gỡ chưa xong/, r.stdout);
    assert.doesNotMatch(r.stdout, /Đã xoá cả dữ liệu học|kể cả dữ liệu học/, r.stdout);
    assert.match(r.stdout, /Chưa xoá hết dữ liệu học/, r.stdout);
    assert.ok(readAppEntry(), 'mục Ứng dụng còn để thử lại');
    assert.ok(fs.existsSync(path.join(lnkDir, 'Nhịp TOEIC.lnk')), 'lối tắt còn');
    for (const f of ['Go-cai-dat-Nhip.cmd', 'tools/install.mjs', MARKER]) assert.ok(fs.existsSync(path.join(target, ...f.split('/'))), `${f} còn để thử lại`);
    assert.equal(uninstallRefusal(target), null, 'chạy lại gỡ được');
    locker.kill(); locker = null;
    await sleep(500);
    r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readAppEntry(), null);
    assert.ok(!fs.existsSync(path.join(lnkDir, 'Nhịp TOEIC.lnk')));
    assert.ok(!fs.existsSync(target), 'thư mục cài đã hết');
  } finally {
    try { locker?.kill(); } catch { /* bỏ qua */ }
    spawnSync('powershell.exe', ['-NoProfile', '-Command', "Remove-Item -LiteralPath 'HKCU:\\Software\\NhipKiemThu' -Recurse -Force -ErrorAction SilentlyContinue"], { windowsHide: true });
    if (old === undefined) delete process.env.NHIP_REG_KEY; else process.env.NHIP_REG_KEY = old;
    await sleep(300);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test('Windows: gỡ mà còn tệp bị khoá → giữ mục Cài đặt → Ứng dụng, lối tắt và tệp gỡ để thử lại; hết khoá, gỡ lại thì dọn sạch', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, async () => {
  const dir = tmp('nhip-khoa-');
  const key = 'HKCU:\\Software\\NhipKiemThu\\Khoa\\NhipTOEIC';
  const old = process.env.NHIP_REG_KEY;
  process.env.NHIP_REG_KEY = key;
  let locker = null;
  try {
    const { target, learner } = fakeInstall(dir);
    put(target, 'assets/nhip.ico'); put(target, 'Go-cai-dat-Nhip.cmd', 'rem go'); put(target, 'tools/lib/dialog.mjs'); put(target, 'js/bi-khoa.js');
    const lnkDir = path.join(dir, 'lnk'); put(lnkDir, 'Nhịp TOEIC.lnk');
    registerApp(target, { version: 'thu' });
    locker = await lockFile(path.join(target, 'js', 'bi-khoa.js'));
    const run = () => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--yes'],
      { encoding: 'utf8', env: { ...process.env, NHIP_LNK_DIRS: lnkDir, NHIP_REG_KEY: key }, timeout: 120000 });
    let r = run();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /khởi động lại máy/, r.stdout);
    assert.ok(readAppEntry(), 'mục Ứng dụng còn để thử lại');
    assert.ok(fs.existsSync(path.join(lnkDir, 'Nhịp TOEIC.lnk')), 'lối tắt còn');
    assert.ok(fs.existsSync(path.join(target, 'Go-cai-dat-Nhip.cmd')) && fs.existsSync(path.join(target, 'tools', 'install.mjs')), 'tệp gỡ còn để thử lại');
    locker.kill(); locker = null;
    await sleep(500);
    r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(readAppEntry(), null, 'đã gỡ sạch: mục Ứng dụng mất');
    assert.ok(!fs.existsSync(path.join(lnkDir, 'Nhịp TOEIC.lnk')));
    assert.deepEqual(filesUnder(target).sort(), [...learner, MARKER].sort());
  } finally {
    try { locker?.kill(); } catch { /* bỏ qua */ }
    spawnSync('powershell.exe', ['-NoProfile', '-Command', "Remove-Item -LiteralPath 'HKCU:\\Software\\NhipKiemThu' -Recurse -Force -ErrorAction SilentlyContinue"], { windowsHide: true });
    if (old === undefined) delete process.env.NHIP_REG_KEY; else process.env.NHIP_REG_KEY = old;
    await sleep(300);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});

test('Windows: tiến trình còn sót của bản cài (runtime\\node.exe đang chạy, giữ khoá tệp) bị tắt trước khi gỡ; Nhịp ở thư mục khác không bị đụng', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, async () => {
  const dir = tmp('nhip-sot-');
  const key = 'HKCU:\\Software\\NhipKiemThu\\Sot\\NhipTOEIC';
  const { spawn } = await import('node:child_process');
  const kids = [];
  try {
    const { target, learner } = fakeInstall(dir);
    put(target, 'js/ngu.js', 'setInterval(() => {}, 1000);');
    fs.mkdirSync(path.join(target, 'runtime'), { recursive: true });
    fs.copyFileSync(process.execPath, path.join(target, 'runtime', 'node.exe'));
    const other = path.join(dir, 'Nhip2'); fs.mkdirSync(path.join(other, 'runtime'), { recursive: true });
    fs.copyFileSync(process.execPath, path.join(other, 'runtime', 'node.exe'));
    const mine = spawn(path.join(target, 'runtime', 'node.exe'), [path.join(target, 'js', 'ngu.js')], { cwd: target, stdio: 'ignore', windowsHide: true });
    const sibling = spawn(path.join(other, 'runtime', 'node.exe'), ['-e', 'setInterval(() => {}, 1000)'], { cwd: other, stdio: 'ignore', windowsHide: true });
    kids.push(mine, sibling);
    await sleep(800);
    assert.throws(() => fs.rmSync(path.join(target, 'runtime', 'node.exe')), 'tệp đang chạy thì khoá thật');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--yes'],
      { encoding: 'utf8', env: { ...process.env, NHIP_LNK_DIRS: path.join(dir, 'lnk'), NHIP_REG_KEY: key }, timeout: 120000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /Đã tắt [1-9]\d* tiến trình còn sót/, r.stdout);
    assert.deepEqual(filesUnder(target).sort(), [...learner, MARKER].sort());
    assert.doesNotThrow(() => process.kill(sibling.pid, 0), 'Nhip2 vẫn chạy');
    assert.throws(() => process.kill(mine.pid, 0), 'tiến trình của bản cài đã bị tắt');
  } finally {
    for (const k of kids) { try { k.kill(); } catch { /* bỏ qua */ } }
    spawnSync('powershell.exe', ['-NoProfile', '-Command', "Remove-Item -LiteralPath 'HKCU:\\Software\\NhipKiemThu' -Recurse -Force -ErrorAction SilentlyContinue"], { windowsHide: true });
    await sleep(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
