/**
 * Sửa bốn lỗi bộ cài tìm được khi kiểm thử theo vai (docs/thu-nghiem/2026-12-16-persona/ket-qua.md):
 * - CAI-1: lần cài đầu dừng giữa chừng (mất điện, ổ đầy, bị tắt) thì chạy lại trình cài bị từ chối ("đã có tệp khác"), gỡ cũng
 *   không được. Nay trình cài ghi dấu nhận bản cài "đang cài" trước khi chép, và cả trình cài lẫn trình gỡ nhận ra bản cài dở cũ
 *   chưa có dấu (do trình cài 2.4.0 trở về trước để lại).
 * - CAI-2: ổ đầy thì trình cài in "Lỗi: ENOSPC…" trơn. Nay kiểm chỗ trống trước khi chép, đầy giữa chừng thì báo rõ việc cần làm.
 * - CAI-4: trình mở dò thấy cổng 5180 trống mà máy chủ không mở được cổng thì báo lỗi, không thử cổng kế. Nay máy chủ thoát với
 *   mã riêng (PORT_TAKEN_EXIT), trình mở thử cổng kế tới 5189.
 * - CAI-5: "node" trên PATH là node.cmd (tệp bọc) thì Cai-dat-Nhip.cmd dừng im lặng (.cmd gọi .cmd thiếu call không quay lại).
 *   Nay các tệp .cmd gọi node trên PATH bằng call. Test chạy thật bằng cmd.exe chỉ chạy trên Windows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import {
  copyApp, writeMarker, isNhipDir, isPartialCopy, installRefusal, uninstallRefusal, uninstall, bytesToCopy, freeBytes, spaceRefusal,
  diskFullText, withDiskFullNote, SPACE_MARGIN, MARKER, SELF_FILES, copyApp as copy,
} from '../install.mjs';
import { startOnFreePort, PORT_TAKEN_EXIT } from '../launch.mjs';
import { INSTALL_CMD, UNINSTALL_CMD } from '../package.mjs';
import { ROOT } from '../lib/content.mjs';

const sqliteOk = await import('node:sqlite').then(() => true, () => false);
const srv = sqliteOk ? await import('../server.mjs') : null;
const needSqlite = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const isWin = process.platform === 'win32';
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const has = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));
const marker = (dir) => JSON.parse(fs.readFileSync(path.join(dir, MARKER), 'utf8'));
const lines = (cmd) => cmd.split('\r\n').slice(0, -1);

/** Gói giả: vài tệp ứng dụng (có tệp trong thư mục mã), README, dữ liệu học giữ chỗ. */
function fakePackage(dir) {
  const files = ['index.html', 'README.md', 'package.json', 'js/app.js', 'js/features/practice.js', 'css/app.css', 'tools/content.mjs', 'docs/huong-dan.md', 'tai-lieu/README.md'];
  for (const f of files) put(dir, f, `goi:${f}:${'x'.repeat(f.length * 10)}`);
  return files;
}

// ---------- CAI-1: cài dở rồi chạy lại ----------

test('CAI-1: bản cài dở chưa có dấu (trình cài cũ bị dừng giữa lúc chép) thì chạy lại trình cài được; thư mục lạ vẫn bị từ chối', () => {
  const root = tmp('nhip-cai-do-');
  const src = path.join(root, 'goi'), target = path.join(root, 'Nhip');
  try {
    fakePackage(src);
    // Như trình cài 2.4: chép trước, dấu nhận bản cài ghi sau cùng; dừng sau 4 tệp (ổ đầy, mất điện)
    let n = 0;
    assert.throws(() => copyApp(src, target, { write: (to, d) => { if (++n > 4) throw Object.assign(new Error('dừng giả'), { code: 'ENOSPC' }); fs.writeFileSync(to, d); } }), /dừng giả/);
    assert.ok(fs.readdirSync(target).length > 0 && !has(target, MARKER), 'đã chép vài tệp, chưa có dấu nhận bản cài');
    assert.equal(isNhipDir(target), false);
    assert.equal(isPartialCopy(target, src), true);
    assert.equal(installRefusal(target, { src }), null, 'chạy lại trình cài: được, cài tiếp');
    // Tệp tạm "<tệp>.moi" của writeAtomic còn sót khi bị tắt giữa lúc ghi: vẫn là bản cài dở
    put(target, 'js/features/practice.js.moi', 'nua chung');
    assert.equal(installRefusal(target, { src }), null, 'còn tệp .moi: vẫn được');
    // Chép xong (trình cài mới thì ghi dấu trước): như cài trọn
    copyApp(src, target);
    assert.equal(installRefusal(target, { src }), null);

    // Không nhận nhầm: có thêm một tệp lạ, chỉ có tệp chung chung (README.md, index.html), hay liên kết thì từ chối như cũ
    const la = path.join(root, 'la');
    put(la, 'js/app.js', 'goi'); put(la, 'Bao cao.docx', 'cua toi');
    assert.match(installRefusal(la, { src }), /đã có tệp khác/, 'có tệp không thuộc gói');
    const chung = path.join(root, 'chung');
    put(chung, 'README.md'); put(chung, 'index.html');
    assert.match(installRefusal(chung, { src }), /đã có tệp khác/, 'chỉ có tệp tên chung chung, không có tệp mã nào của Nhịp');
    const sai = path.join(root, 'sai');
    put(sai, 'js/app.js'); put(sai, 'js/khac.js');
    assert.match(installRefusal(sai, { src }), /đã có tệp khác/, 'tệp trong thư mục mã nhưng gói không có');
    assert.equal(isPartialCopy(path.join(root, 'chua-co'), src), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CAI-1: dấu "đang cài" (dangCai) nhận thư mục là của Nhịp cho cả cài lại và gỡ; cài xong ghi lại dấu đầy đủ, giữ ngày cài đầu', () => {
  const root = tmp('nhip-dau-');
  const target = path.join(root, 'Nhip');
  try {
    fs.mkdirSync(target);
    writeMarker(target, { version: '2.5.0', dangCai: true });
    put(target, 'js/app.js');
    const m1 = marker(target);
    assert.equal(m1.dangCai, true);
    assert.equal(m1.app, 'nhip-toeic');
    assert.equal(installRefusal(target), null);
    assert.equal(uninstallRefusal(target), null, 'cài dở vẫn gỡ được');
    writeMarker(target, { version: '2.5.0' });
    const m2 = marker(target);
    assert.equal(m2.dangCai, undefined, 'cài xong: không còn dangCai');
    assert.equal(m2.installedAt, m1.installedAt, 'giữ ngày cài đầu');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CAI-1: trình cài thật ghi dấu "đang cài" TRƯỚC khi chép: chép hỏng giữa chừng thì chạy lại và gỡ đều được', () => {
  const root = tmp('nhip-cai-that-');
  const pkg = path.join(root, 'goi'), target = path.join(root, 'Nhip');
  try {
    fakePackage(pkg);
    put(pkg, 'package.json', JSON.stringify({ name: 'nhip-toeic', version: '9.9.9-thu' }));
    for (const f of SELF_FILES) { fs.mkdirSync(path.dirname(path.join(pkg, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(pkg, f)); }
    // Một tệp trong gói có tên dài 255 ký tự: tên được, nhưng tệp tạm "<tên>.moi" của writeAtomic vượt giới hạn của mọi hệ thống
    // tệp (255) nên lần ghi đó hỏng trên cả Windows, macOS, Linux: một chỗ hỏng chắc chắn giữa lúc chép
    put(pkg, `docs/${'d'.repeat(252)}.md`, 'ten dai');
    const r = spawnSync(process.execPath, [path.join(pkg, 'tools', 'install.mjs'), '--target', target, '--no-shortcuts', '--no-open'],
      { cwd: root, encoding: 'utf8', timeout: 60000, windowsHide: true });
    const out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 1, `chép hỏng thì trình cài báo lỗi\n${out}`);
    assert.ok(has(target, MARKER), `có dấu nhận bản cài dù chép chưa xong\n${out}`);
    assert.equal(marker(target).dangCai, true);
    assert.equal(marker(target).version, '9.9.9-thu');
    assert.equal(installRefusal(target, { src: pkg }), null, 'chạy lại trình cài: được');
    assert.equal(uninstallRefusal(target), null, 'gỡ: được');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

/** Gói giả mà isNhipDir nhận là gói Nhịp (package.json tên nhip-toeic, index.html, tools/install.mjs và mô-đun nó nạp). */
function realishPackage(dir) {
  fakePackage(dir);
  put(dir, 'package.json', JSON.stringify({ name: 'nhip-toeic', version: '9.9.9-thu' }));
  for (const f of SELF_FILES) put(dir, f, fs.readFileSync(path.join(ROOT, f)));
}

/** Bản cài dở kiểu trình cài 2.4.0: chép được n tệp đầu rồi dừng, chưa có dấu nhận bản cài. */
function oldPartial(src, target, n = 4) {
  let i = 0;
  assert.throws(() => copyApp(src, target, { write: (to, d) => { if (++i > n) throw Object.assign(new Error('dừng giả'), { code: 'ENOSPC' }); fs.writeFileSync(to, d); } }), /dừng giả/);
  assert.ok(fs.readdirSync(target).length > 0 && !has(target, MARKER), 'đã chép vài tệp, chưa có dấu nhận bản cài');
}

test('CAI-1: trình gỡ nhận bản cài dở chưa có dấu của trình cài cũ và chỉ xoá tệp của gói; thư mục lạ vẫn bị từ chối, bản sao trong thư mục tạm không dò', () => {
  const root = tmp('nhip-go-do-');
  const src = path.join(root, 'goi');
  try {
    realishPackage(src);
    const target = path.join(root, 'Nhip');
    oldPartial(src, target);
    assert.equal(isNhipDir(target), false);
    assert.equal(uninstallRefusal(target, { src }), null, 'bản cài dở: gỡ được');
    // Go-cai-dat-Nhip.cmd chạy bản sao install.mjs trong %TEMP%\nhip-go-cai-dat: src là chính %TEMP%, không phải gói, nên không dò
    const tam = path.join(root, 'tam');
    put(tam, 'nhip-go-cai-dat/install.mjs', 'ban sao');
    assert.match(uninstallRefusal(target, { src: tam }), /không phải thư mục cài Nhịp/);
    // Không nhận nhầm: có tệp không thuộc gói, hay chỉ có tệp tên chung chung
    const la = path.join(root, 'la');
    put(la, 'js/app.js', 'goi'); put(la, 'Bao cao.docx', 'cua toi');
    assert.match(uninstallRefusal(la, { src }), /không phải thư mục cài Nhịp/, 'có tệp không thuộc gói');
    assert.throws(() => uninstall(la, { src }), /không phải thư mục cài Nhịp/);
    assert.ok(has(la, 'Bao cao.docx') && has(la, 'js/app.js'), 'từ chối thì không xoá gì');
    const chung = path.join(root, 'chung');
    put(chung, 'README.md'); put(chung, 'index.html');
    assert.match(uninstallRefusal(chung, { src }), /không phải thư mục cài Nhịp/, 'không có tệp mã nào của Nhịp');

    // "Gỡ sạch" hai lượt như trình gỡ: lượt đầu ghi dấu "đang cài" rồi giữ tệp gỡ lại và dấu, lượt xoá dữ liệu xoá nốt
    uninstall(target, { src, keepRetry: true });
    assert.ok(has(target, MARKER), 'lượt đầu ghi dấu: lượt sau, kể cả trình gỡ cũ (chỉ nhận dấu), vẫn nhận ra thư mục');
    assert.equal(marker(target).dangCai, true);
    assert.equal(uninstallRefusal(target, { src: path.join(root, 'khong-phai-goi') }), null, 'có dấu thì gỡ được, không cần dò theo gói');
    uninstall(target, { src, wipeData: true });
    assert.ok(!fs.existsSync(target), 'không còn thư mục cài dở');

    // Gỡ giữ dữ liệu học: tệp ứng dụng hết, chỉ còn dấu (như mọi bản cài: gỡ sạch sau vẫn được) và tệp giữ chỗ của dữ liệu học
    const t2 = path.join(root, 'Nhip2');
    oldPartial(src, t2, 6);
    uninstall(t2, { src });
    const left = fs.existsSync(t2) ? fs.readdirSync(t2, { recursive: true }).map(String).filter((r) => fs.statSync(path.join(t2, r)).isFile()) : [];
    for (const r of left) assert.ok(r === MARKER || r.startsWith('tai-lieu'), `còn sót ${r}`);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CAI-1: trình gỡ thật (install.mjs --uninstall --yes --xoa-du-lieu) gỡ hết thư mục cài dở do trình cài cũ để lại', () => {
  const root = tmp('nhip-go-do-that-');
  const src = path.join(root, 'goi'), target = path.join(root, 'Nhip');
  try {
    realishPackage(src);
    oldPartial(src, target);
    const env = { ...process.env, NHIP_LNK_DIRS: path.join(root, 'loi-tat'), NHIP_MAC_APPS: path.join(root, 'Apps'), NHIP_REG_KEY: 'HKCU:\\Software\\NhipKiemThu\\KhongDung' };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, [path.join(src, 'tools', 'install.mjs'), '--uninstall', '--target', target, '--yes', '--xoa-du-lieu'],
      { cwd: root, encoding: 'utf8', timeout: 120000, windowsHide: true, env });
    const out = `${r.stdout}${r.stderr}`;
    assert.equal(r.status, 0, out);
    assert.ok(!fs.existsSync(target), `không còn thư mục cài dở\n${out}`);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

// ---------- CAI-2: ổ đầy ----------

test('CAI-2: bytesToCopy đếm tệp sắp ghi (chưa có hay khác cỡ), bỏ tệp cùng cỡ và dữ liệu học đã có', () => {
  const root = tmp('nhip-cho-');
  const src = path.join(root, 'goi'), target = path.join(root, 'Nhip');
  try {
    fakePackage(src);
    const sizeOf = (d, r) => fs.statSync(path.join(d, ...r.split('/'))).size;
    const all = ['index.html', 'README.md', 'package.json', 'js/app.js', 'js/features/practice.js', 'css/app.css', 'tools/content.mjs', 'docs/huong-dan.md', 'tai-lieu/README.md'];
    const total = all.reduce((s, r) => s + sizeOf(src, r), 0);
    assert.equal(bytesToCopy(src, target), total, 'cài mới: cả gói');
    copyApp(src, target);
    assert.equal(bytesToCopy(src, target), 0, 'đã cài đúng bản này: không ghi gì');
    put(src, 'js/app.js', 'ban moi dai hon han ban cu cua tep nay');
    put(target, 'tai-lieu/README.md', 'README cua nguoi hoc, khac co');
    assert.equal(bytesToCopy(src, target), sizeOf(src, 'js/app.js'), 'chỉ tệp đổi; dữ liệu học đã có thì giữ, không tính');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CAI-2: freeBytes đo ở thư mục cha gần nhất đã có; không đo được thì null (cứ cài, đầy giữa chừng vẫn báo rõ)', () => {
  const seen = [];
  const statfs = (d) => { seen.push(d); if (d.endsWith('chua-co') || d.endsWith('Nhip')) throw Object.assign(new Error('x'), { code: 'ENOENT' }); return { bavail: 1000, bsize: 4096 }; };
  const t = path.join(os.tmpdir(), 'chua-co', 'Nhip');
  assert.equal(freeBytes(t, { statfs }), 4096000);
  assert.deepEqual(seen, [t, path.dirname(t), os.tmpdir()]);
  assert.equal(freeBytes(t, { statfs: () => { throw Object.assign(new Error('x'), { code: 'ENOSYS' }); } }), null);
  assert.equal(freeBytes(t, { statfs: null }), null, 'Node quá cũ, không có statfsSync');
  assert.ok(freeBytes(os.tmpdir()) > 0, 'đo thật được trên máy này');
});

test('CAI-2: spaceRefusal: ổ không đủ chỗ (gói + phần chừa) thì không cài, nói cần bao nhiêu, còn bao nhiêu, việc cần làm; đủ thì cài', () => {
  const root = tmp('nhip-o-day-');
  const src = path.join(root, 'goi'), target = path.join(root, 'Nhip');
  try {
    fakePackage(src);
    const need = bytesToCopy(src, target) + SPACE_MARGIN;
    const msg = spaceRefusal(src, target, { statfs: () => ({ bavail: 10, bsize: 1048576 }) });
    assert.match(msg, /không đủ chỗ trống/);
    assert.match(msg, /cần khoảng \d+(,\d)? MB, còn 10,0 MB/);
    assert.match(msg, /Dọn bớt tệp trên ổ này rồi chạy lại trình cài/);
    assert.doesNotMatch(msg, /ENOSPC/);
    assert.equal(spaceRefusal(src, target, { statfs: () => ({ bavail: need, bsize: 1 }) }), null, 'vừa đủ');
    assert.equal(spaceRefusal(src, target, { statfs: () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); } }), null, 'không đo được: cứ cài');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('CAI-2: ổ đầy giữa chừng (ENOSPC) thì báo rõ, mã thoát 1, không in mã lỗi trơn; lỗi khác vẫn ném ra như cũ', async () => {
  const logs = [];
  const enospc = () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); };
  assert.equal(await withDiskFullNote('D:\\Nhip', false, enospc, { log: (s) => logs.push(s) }), 1);
  assert.equal(logs.length, 1);
  assert.match(logs[0], /^▲ Ổ đĩa chứa D:\\Nhip đã đầy giữa chừng\. Dọn bớt tệp trên ổ này rồi chạy lại trình cài: tệp đã chép được giữ/);
  assert.doesNotMatch(logs[0], /ENOSPC|no space left/);
  assert.match(diskFullText('/x', { uninstall: true }), /rồi chạy lại trình gỡ\.$/);
  await assert.rejects(withDiskFullNote('/x', false, async () => { throw Object.assign(new Error('khác'), { code: 'EIO' }); }), /khác/);
  assert.equal(await withDiskFullNote('/x', false, async () => 0), 0);
});

// ---------- CAI-4: cổng bận ----------

test('CAI-4: startOnFreePort: máy chủ báo cổng bận (PORT_TAKEN_EXIT) thì thử cổng trống kế, bỏ cổng có chương trình khác; gặp Nhịp của thư mục này thì dùng', async () => {
  const order = [5180, 5181, 5182, 5183];
  const run = async (probeMap, startMap) => {
    const started = [];
    const r = await startOnFreePort(order, 0, {
      probe: async (p) => probeMap[p] || 'trong',
      start: async (p) => { started.push(p); return startMap[p] || { up: true, exited: null }; },
    });
    return { ...r, started };
  };
  let r = await run({ 5181: 'khac' }, { 5180: { up: false, exited: PORT_TAKEN_EXIT } });
  assert.deepEqual([r.state, r.port, r.taken, r.started], ['chay', 5182, [5180], [5180, 5182]], 'bỏ 5181 (chương trình khác), chạy ở 5182');
  r = await run({}, { 5180: { up: false, exited: 1 } });
  assert.deepEqual([r.state, r.port, r.exited, r.started], ['loi', 5180, 1, [5180]], 'lỗi khác (CSDL hỏng…): báo lỗi như cũ, không thử cổng khác');
  r = await run({}, { 5180: { up: false, exited: null } });
  assert.equal(r.state, 'loi', 'máy chủ không trả lời sau 60 giây: báo như cũ');
  r = await run({ 5181: 'nhip' }, { 5180: { up: false, exited: PORT_TAKEN_EXIT } });
  assert.deepEqual([r.state, r.port], ['nhip', 5181]);
  const busy = Object.fromEntries(order.map((p) => [p, { up: false, exited: PORT_TAKEN_EXIT }]));
  r = await run({}, busy);
  assert.deepEqual([r.state, r.port, r.taken], ['het-cong', 0, order], 'mọi cổng đều bận');
  r = await startOnFreePort(order, 2, { probe: async () => 'trong', start: async (p) => (p === 5182 ? { up: false, exited: PORT_TAKEN_EXIT } : { up: true }) });
  assert.deepEqual([r.state, r.port], ['chay', 5183], 'bắt đầu từ cổng đã chọn, không quay lại cổng trước nó');
});

test('CAI-4: trình mở dùng startOnFreePort; mã PORT_TAKEN_EXIT của trình mở và máy chủ khớp nhau; listenFailure: EADDRINUSE, EACCES là cổng bận', { skip: needSqlite }, () => {
  assert.equal(PORT_TAKEN_EXIT, srv.PORT_TAKEN_EXIT);
  assert.notEqual(PORT_TAKEN_EXIT, 1, 'khác mã lỗi chung');
  assert.equal(srv.listenFailure(Object.assign(new Error('x'), { code: 'EADDRINUSE' }), 5180).exit, PORT_TAKEN_EXIT);
  assert.match(srv.listenFailure(Object.assign(new Error('x'), { code: 'EADDRINUSE' }), 5180).text, /Cổng 5180 đang bị chương trình khác dùng/);
  const acc = srv.listenFailure(Object.assign(new Error('x'), { code: 'EACCES' }), 5180);
  assert.equal(acc.exit, PORT_TAKEN_EXIT, 'Windows giữ riêng dải cổng (Hyper-V, WSL): cũng thử cổng kế');
  assert.match(acc.text, /không cho mở cổng 5180/);
  assert.deepEqual(srv.listenFailure(new Error('hỏng khác'), 5180), { exit: 1, text: 'hỏng khác' });
  const launch = fs.readFileSync(path.join(ROOT, 'tools', 'launch.mjs'), 'utf8');
  assert.match(launch, /await startOnFreePort\(order, from, \{/);
});

test('CAI-4: máy chủ thật gặp cổng đã có chương trình khác nghe: thoát với PORT_TAKEN_EXIT, báo cổng bận, không ghi tệp cổng', { skip: needSqlite }, async () => {
  const dir = tmp('nhip-cong-ban-');
  const other = http.createServer((req, res) => { res.writeHead(404); res.end('khong phai Nhip'); });
  await new Promise((r) => other.listen(0, '127.0.0.1', r));
  const port = other.address().port;
  try {
    const data = path.join(dir, 'du-lieu');
    const env = { PATH: path.join(dir, 'bin'), HOME: dir, USERPROFILE: dir, TEMP: os.tmpdir(), TMP: os.tmpdir(), TMPDIR: os.tmpdir(), ...(isWin ? { SystemRoot: process.env.SystemRoot } : {}) };
    const r = await new Promise((resolve) => {
      const c = spawn(process.execPath, [path.join(ROOT, 'tools', 'server.mjs'), '--port', String(port), '--data', data], { cwd: dir, env, windowsHide: true });
      let out = '';
      c.stdout.on('data', (d) => { out += d; });
      c.stderr.on('data', (d) => { out += d; });
      const t = setTimeout(() => c.kill(), 60000);
      c.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
    });
    assert.equal(r.code, PORT_TAKEN_EXIT, r.out);
    assert.match(r.out, new RegExp(`Cổng ${port} đang bị chương trình khác dùng`));
    assert.ok(!fs.existsSync(path.join(data, '.cong')), 'không ghi tệp cổng');
  } finally {
    await new Promise((r) => other.close(r));
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

// ---------- CAI-5: node trên PATH là node.cmd ----------

test('CAI-5: Cai-dat-Nhip.cmd, Go-cai-dat-Nhip.cmd, Nhip.cmd gọi node trên PATH bằng call (có thể là node.cmd); runtime\\node.exe gọi thẳng; giai đoạn 1 của tệp gỡ không call', () => {
  const ins = lines(INSTALL_CMD);
  assert.ok(ins.some((l) => /^call node -e ".*process\.versions\.node.*" >nul 2>nul$/.test(l)), 'kiểm phiên bản Node trên máy bằng call');
  assert.ok(!ins.some((l) => /^node\s/.test(l)), 'không còn dòng gọi node trơn');
  const run = ins.indexOf(':co_node');
  assert.deepEqual(ins.slice(run + 1, run + 4), ['set "GOI="', 'if "%NODE%"=="node" set "GOI=call"', '%GOI% "%NODE%" tools\\install.mjs %*']);

  const un = lines(UNINSTALL_CMD);
  const label = un.indexOf(':ban_sao');
  assert.ok(un.slice(0, label).every((l) => !/\bcall\b|%GOI%/i.test(l.replace(/^\s*rem\s.*$/i, ''))), 'giai đoạn 1: không call (tệp gốc sẽ bị xoá)');
  const u = un.findIndex((l) => /--uninstall/.test(l));
  assert.deepEqual(un.slice(u - 2, u + 1), ['set "GOI="', 'if /i "%~3"=="node" set "GOI=call"', '%GOI% "%~3" "%TEMP%\\nhip-go-cai-dat\\install.mjs" --target "%~2" --uninstall %4']);
  assert.ok(u > label, 'giai đoạn 2: bản sao trong thư mục tạm, còn nguyên tới dòng cuối nên call quay lại được');

  const nhip = fs.readFileSync(path.join(ROOT, 'Nhip.cmd'), 'latin1');
  assert.ok(/^[\x00-\x7f]*$/.test(nhip) && !/(^|[^\r])\n/.test(nhip), 'Nhip.cmd: ASCII, CRLF');
  const nl = lines(nhip);
  const k = nl.indexOf('%GOI% "%NODE%" tools\\launch.mjs');
  assert.ok(k > 0, 'Nhip.cmd gọi launch.mjs qua %GOI%');
  assert.deepEqual(nl.slice(k - 2, k + 2), ['set "GOI="', 'if "%NODE%"=="node" set "GOI=call"', '%GOI% "%NODE%" tools\\launch.mjs', 'if errorlevel 1 pause']);
  for (const l of [...ins, ...un, ...nl].filter((x) => /^\s*rem(\s|$)/i.test(x))) assert.ok(!/[%&|<>^()]/.test(l.replace(/^\s*rem/i, '')), `dòng rem có ký tự đặc biệt: ${l}`);
});

/** Thư mục bin chỉ có node.cmd (tệp bọc gọi node.exe thật), PATH không có thư mục của node.exe: "node" là node.cmd. */
function nodeCmdEnv(root, extra = {}) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'node.cmd'), `@"${process.execPath}" %*\r\n`);
  const sys = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !['PATH', 'TEMP', 'TMP', 'NHIP_LNK_DIRS'].includes(key.toUpperCase())));
  return { ...env, PATH: [bin, sys, path.join(sys, 'WindowsPowerShell', 'v1.0'), path.join(sys, 'Wbem')].join(';'), ...extra };
}
const nodeOk = (() => { const [a, b] = process.versions.node.split('.').map(Number); return a > 22 || (a === 22 && b >= 13); })();

test('CAI-5 trên Windows thật: "node" là node.cmd thì Cai-dat-Nhip.cmd vẫn chạy trình cài, và báo lỗi khi trình cài lỗi', { skip: !isWin ? 'chỉ Windows' : (!nodeOk ? 'cần Node ≥ 22.13 (không thì tệp cài đi tải Node)' : false) }, () => {
  const root = tmp('nhip-node-cmd-');
  try {
    const pkg = path.join(root, 'goi');
    // Trình cài giả: ghi lại tham số, thoát với mã đặt trước
    put(pkg, 'tools/install.mjs', "import fs from 'node:fs';\nfs.writeFileSync(process.env.NHIP_THU_GHI, JSON.stringify(process.argv.slice(2)));\nprocess.exit(Number(process.env.NHIP_THU_MA || 0));\n");
    const cmdFile = path.join(pkg, 'Cai-dat-Nhip.cmd');
    fs.writeFileSync(cmdFile, INSTALL_CMD);
    const ghi = path.join(root, 'tham-so.json');
    const go = (ma) => {
      fs.rmSync(ghi, { force: true });
      const r = spawnSync('cmd.exe', ['/d', '/c', cmdFile, '--thu'], { cwd: pkg, input: '', encoding: 'utf8', timeout: 60000, windowsHide: true, env: nodeCmdEnv(root, { NHIP_THU_GHI: ghi, NHIP_THU_MA: String(ma) }) });
      return { ...r, out: `${r.stdout || ''}${r.stderr || ''}` };
    };
    let r = go(0);
    assert.ok(fs.existsSync(ghi), `kiểm phiên bản qua node.cmd xong rồi chạy tiếp trình cài\n${r.out}`);
    assert.deepEqual(JSON.parse(fs.readFileSync(ghi, 'utf8')), ['--thu']);
    assert.equal(r.status, 0, r.out);
    assert.doesNotMatch(r.out, /Chua co Node\.js/, 'không đi tải Node');
    r = go(5);
    assert.ok(fs.existsSync(ghi));
    assert.match(r.out, /Cai dat chua xong/, `trình cài lỗi: tệp .cmd quay lại, báo và dừng cho người học đọc\n${r.out}`);
    assert.equal(r.status, 1, r.out);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

test('CAI-5 trên Windows thật: "node" là node.cmd thì Go-cai-dat-Nhip.cmd --yes gỡ xong, dọn tệp tạm và tự xoá bản sao', { skip: isWin ? false : 'chỉ Windows' }, async () => {
  const root = tmp('nhip-go-node-cmd-');
  try {
    const src = path.join(root, 'goi'), target = path.join(root, 'Nhip'), temp = path.join(root, 'tam'), lnks = path.join(root, 'loi-tat');
    for (const f of ['index.html', 'js/app.js', 'tai-lieu/README.md']) put(src, f);
    for (const f of SELF_FILES) put(src, f, fs.readFileSync(path.join(ROOT, f)));
    copy(src, target);
    writeMarker(target);
    const cmdFile = path.join(target, 'Go-cai-dat-Nhip.cmd');
    fs.writeFileSync(cmdFile, UNINSTALL_CMD);
    fs.mkdirSync(temp);
    fs.mkdirSync(lnks);
    const r = spawnSync('cmd.exe', ['/d', '/c', cmdFile, '--yes'], { cwd: target, input: '', encoding: 'utf8', timeout: 120000, windowsHide: true, env: nodeCmdEnv(root, { TEMP: temp, TMP: temp, NHIP_LNK_DIRS: lnks }) });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    assert.match(out, /Đã gỡ Nhịp \(\d+ tệp\)/, out);
    assert.ok(!has(target, 'js/app.js') && !has(target, 'tools/install.mjs'), 'đã gỡ tệp ứng dụng');
    const leftovers = () => ['Go-cai-dat-Nhip-tam.cmd', 'nhip-go-cai-dat'].filter((n) => fs.existsSync(path.join(temp, n)));
    for (let i = 0; i < 25 && leftovers().length; i++) await new Promise((done) => { setTimeout(done, 200); });
    assert.deepEqual(leftovers(), [], `sau khi node.cmd chạy xong, bản sao quay lại dọn tệp tạm và tự xoá\n${out}`);
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
