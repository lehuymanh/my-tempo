/**
 * An toàn dữ liệu của trình cài/gỡ (v2.3.1):
 * 1. Thùng rác Windows: Windows có thể xoá VĨNH VIỄN mà vẫn báo thành công (quá sức chứa, ổ NukeOnDelete, đường dẫn quá dài).
 *    dialog.mjs kiểm trước (recycleVerdict, unsafe) và kiểm sau (nuked); trashUserData trả dữ liệu về chỗ cũ khi unsafe.
 *    Chạy được trên mọi hệ điều hành qua _seam; một bài chạy thật trên Windows khi NHIP_TEST_WINDOWS=1 (chỉ đụng một thư mục tạm).
 * 2. migrateLegacyGraderData: không chép dev-cache (hàng GB) và mcp_last_call.json; chép dữ liệu thật và models/.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { trash, recycleVerdict, _seam } from '../lib/dialog.mjs';
import { trashUserData, migrateLegacyGraderData, USER_DATA } from '../install.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const rmrf = (d) => fs.rmSync(d, { recursive: true, force: true });
const SID = 'S-1-5-21-1111111111-2222222222-3333333333-1001';

/** Giả powershell.exe: lượt hỏi thông tin (không có NHIP_BIN_CS) và lượt chuyển. recycle(dir) trả chuỗi đầu ra. */
async function withWin(info, recycle, fn) {
  const old = { ..._seam };
  const calls = { info: 0, recycle: 0 };
  _seam.platform = 'win32';
  _seam.spawn = (cmd, args, opts) => {
    if (opts.env.NHIP_BIN_CS) { calls.recycle++; return { status: 0, stdout: recycle(opts.env.NHIP_TRASH), stderr: '' }; }
    calls.info++;
    return { status: 0, stdout: JSON.stringify({ sid: SID, ...info }), stderr: '' };
  };
  try { return await fn(calls); } finally { Object.assign(_seam, old); }
}
/** "Windows chuyển vào Thùng rác": đưa thư mục sang chỗ khác. inBin: Shell có thấy mục trong Thùng rác không. */
const fakeRecycle = (binDir, inBin) => (dir) => { fs.mkdirSync(binDir, { recursive: true }); fs.renameSync(dir, path.join(binDir, path.basename(dir))); return `ok|${inBin ? 1 : 0}`; };

test('recycleVerdict: quá sức chứa, NukeOnDelete, không có Thùng rác, đường dẫn dài đều không an toàn; bình thường thì ổn', () => {
  const base = { size: 10e6, capacity: 1e9, nuke: false, longestRel: 60, dirLen: 50, binBase: 80 };
  assert.deepEqual(recycleVerdict(base), { ok: true, reason: '' });
  assert.equal(recycleVerdict({ ...base, size: 0.9e9 }).ok, false, 'từ 90% sức chứa trở lên là không an toàn');
  assert.equal(recycleVerdict({ ...base, size: 0.89e9 }).ok, true);
  assert.match(recycleVerdict({ ...base, size: 8e9 }).reason, /lớn hơn sức chứa Thùng rác/);
  assert.match(recycleVerdict({ ...base, nuke: true }).reason, /không có Thùng rác/);
  assert.match(recycleVerdict({ ...base, capacity: 0 }).reason, /không có Thùng rác/);
  assert.match(recycleVerdict({ ...base, longestRel: 170 }).reason, /đường dẫn quá dài/, 'tính cả phần tiền tố trong $Recycle.Bin');
  assert.match(recycleVerdict({ ...base, dirLen: 200, longestRel: 60 }).reason, /đường dẫn quá dài/);
});

test('trash (Windows giả): bình thường thì ok; quá lớn, NukeOnDelete, đường dẫn dài thì unsafe và KHÔNG chuyển gì', async () => {
  const dir = tmp('nhip-bin-');
  try {
    const bin = path.join(dir, 'bin');
    // bình thường
    const a = put(dir, 'a/du-lieu/db.sqlite', 'DATA'); const aDir = path.join(dir, 'a');
    await withWin({ capacity: 1e9, nuke: false }, fakeRecycle(bin, true), async (c) => {
      const r = trash(aDir);
      assert.equal(r.ok, true); assert.equal(c.recycle, 1);
      assert.ok(!fs.existsSync(a));
    });
    // quá lớn
    put(dir, 'b/db.sqlite', 'X'.repeat(100)); const bDir = path.join(dir, 'b');
    await withWin({ capacity: 100, nuke: false }, () => assert.fail('không được chuyển'), async (c) => {
      const r = trash(bDir);
      assert.equal(r.ok, false); assert.equal(r.unsafe, true); assert.match(r.error, /lớn hơn sức chứa/);
      assert.equal(c.recycle, 0); assert.equal(fs.readFileSync(path.join(bDir, 'db.sqlite'), 'utf8').length, 100);
    });
    // NukeOnDelete
    await withWin({ capacity: 0, nuke: true }, () => assert.fail('không được chuyển'), async (c) => {
      const r = trash(bDir);
      assert.equal(r.ok, false); assert.equal(r.unsafe, true); assert.match(r.error, /xoá thẳng/); assert.equal(c.recycle, 0);
    });
    // đường dẫn dài
    const deep = Array.from({ length: 5 }, (_, i) => `thu-muc-dai-${i}-${'d'.repeat(30)}`).join('/');
    put(dir, `c/${deep}/f.txt`); const cDir = path.join(dir, 'c');
    await withWin({ capacity: 1e12, nuke: false }, () => assert.fail('không được chuyển'), async (c) => {
      const r = trash(cDir);
      assert.equal(r.ok, false); assert.equal(r.unsafe, true); assert.match(r.error, /đường dẫn quá dài/); assert.equal(c.recycle, 0);
      assert.ok(fs.existsSync(path.join(cDir, ...deep.split('/'), 'f.txt')));
    });
    // không hỏi được thông tin: coi là không an toàn
    await withWin({}, () => assert.fail('không được chuyển'), async () => {
      const old = _seam.spawn; _seam.spawn = () => ({ status: 1, stdout: '', stderr: 'lỗi' });
      const r = trash(bDir); _seam.spawn = old;
      assert.equal(r.unsafe, true);
    });
  } finally { rmrf(dir); }
});

test('trash (Windows giả): Windows báo xong mà không thấy trong Thùng rác thì nuked, không ok, không nói khôi phục được', async () => {
  const dir = tmp('nhip-bin-nuked-');
  try {
    put(dir, 'x/f.txt', 'D'); const xDir = path.join(dir, 'x');
    await withWin({ capacity: 1e9, nuke: false }, fakeRecycle(path.join(dir, 'bin'), false), async () => {
      const r = trash(xDir);
      assert.equal(r.ok, false); assert.equal(r.nuked, true);
      assert.match(r.error, /không thấy trong Thùng rác: có thể đã bị xoá vĩnh viễn/);
    });
  } finally { rmrf(dir); }
});

test('trashUserData: unsafe thì mọi dữ liệu học về nguyên chỗ cũ, không còn thư mục gom; nuked thì báo nuked', async () => {
  const dir = tmp('nhip-tud-');
  try {
    const target = path.join(dir, 'Nhip');
    const files = USER_DATA.map((u, i) => `${u.replace(/\/$/, '')}/f${i}.bin`);
    for (const f of files) put(target, f, `HOC:${f}`);
    const snapshot = () => fs.readdirSync(target, { recursive: true }).sort();
    const before = snapshot();
    await withWin({ capacity: 10, nuke: false }, () => assert.fail('không được chuyển'), async () => {
      const r = trashUserData(target);
      assert.equal(r.ok, false); assert.equal(r.unsafe, true); assert.equal(r.nuked, undefined);
      assert.deepEqual(snapshot(), before, 'đủ tệp, không còn thư mục gom');
      for (const f of files) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), `HOC:${f}`);
    });
    await withWin({ capacity: 1e12, nuke: false }, fakeRecycle(path.join(dir, 'bin'), false), async () => {
      const r = trashUserData(target);
      assert.equal(r.ok, false); assert.equal(r.nuked, true); assert.ok(r.name);
    });
  } finally { rmrf(dir); }
});

test('Windows thật (NHIP_TEST_WINDOWS=1): thư mục tạm nhỏ vào Thùng rác và có thật trong đó; chỉ mục thử bị đụng tới', { skip: !(process.platform === 'win32' && process.env.NHIP_TEST_WINDOWS === '1') && 'chỉ chạy trên Windows với NHIP_TEST_WINDOWS=1' }, () => {
  const name = `nhip-test-thung-rac-${process.pid}-${Date.now()}`;
  const parent = tmp('nhip-thung-that-');
  const dir = path.join(parent, name);
  try {
    put(dir, 'du-lieu/a.txt', 'thử');
    const r = trash(dir);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(!fs.existsSync(dir));
    // Khôi phục đúng mục thử (khớp tên duy nhất) về chỗ cũ, rồi xoá thư mục tạm: không đụng mục nào khác trong Thùng rác
    const ps = `$bin=(New-Object -ComObject Shell.Application).NameSpace(10); $n=0; foreach($i in $bin.Items()){ if($i.Name -eq $env:NHIP_T){ $i.InvokeVerb('undelete'); $n++ } }; [Console]::Out.Write($n)`;
    const q = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', env: { ...process.env, NHIP_T: name }, windowsHide: true });
    assert.equal(String(q.stdout).trim(), '1', 'mục thử có trong Thùng rác');
    for (let i = 0; i < 20 && !fs.existsSync(path.join(dir, 'du-lieu', 'a.txt')); i++) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},250)']);
    assert.equal(fs.readFileSync(path.join(dir, 'du-lieu', 'a.txt'), 'utf8'), 'thử', 'khôi phục đúng nội dung');
  } finally { rmrf(parent); }
});

test('Windows thật (NHIP_TEST_WINDOWS=1): đường dẫn tên ngắn 8.3 (C:\\Users\\ABC~1\\…) vẫn được nhận là đã vào Thùng rác', { skip: !(process.platform === 'win32' && process.env.NHIP_TEST_WINDOWS === '1') && 'chỉ chạy trên Windows với NHIP_TEST_WINDOWS=1' }, (t) => {
  const name = `nhip-test-thung-rac-ngan-${process.pid}-${Date.now()}`;
  const parent = tmp('nhip thu ten dai ');
  const dir = path.join(parent, name);
  try {
    put(dir, 'du-lieu/a.txt', 'thử');
    // Tên ngắn của thư mục cha (Scripting.FileSystemObject .ShortPath, đường dẫn qua biến môi trường); ổ tắt 8.3 thì không có tên ngắn: bỏ qua
    const s = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::Out.Write((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:NHIP_P).ShortPath)'],
      { encoding: 'utf8', env: { ...process.env, NHIP_P: parent }, windowsHide: true });
    const short = String(s.stdout || '').trim();
    if (!short || short.toLowerCase() === parent.toLowerCase()) { t.skip('ổ đĩa không có tên ngắn 8.3'); return; }
    assert.ok(short.includes('~') && fs.existsSync(path.join(short, name)), `tên ngắn dùng được: ${short}`);
    const r = trash(path.join(short, name));
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.ok(!fs.existsSync(dir));
    const ps = `$bin=(New-Object -ComObject Shell.Application).NameSpace(10); $n=0; foreach($i in $bin.Items()){ if($i.Name -eq $env:NHIP_T){ $i.InvokeVerb('undelete'); $n++ } }; [Console]::Out.Write($n)`;
    const q = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', env: { ...process.env, NHIP_T: name }, windowsHide: true });
    assert.equal(String(q.stdout).trim(), '1', 'mục thử có trong Thùng rác');
    for (let i = 0; i < 20 && !fs.existsSync(path.join(dir, 'du-lieu', 'a.txt')); i++) spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},250)']);
  } finally { rmrf(parent); }
});

test('migrateLegacyGraderData: không chép dev-cache và mcp_last_call.json; chép dữ liệu thật và models; chạy lại là already-exists; bản gốc nguyên', () => {
  const base = tmp('nhip-mig-');
  try {
    const legacy = path.join(base, 'toeic-grader'); const target = path.join(base, 'Nhip');
    put(legacy, 'toeic.sqlite3', 'DB');
    put(legacy, 'dev-cache/hf/blob.bin', 'X'.repeat(5000));
    put(legacy, 'cache/y.bin', 'Y');
    put(legacy, 'mcp_last_call.json', '{}');
    put(legacy, 'models/models--Systran--faster-whisper-small/m.bin', 'MODEL');
    put(legacy, 'exams/e1.json', 'EXAM');
    put(legacy, 'sessions/s1/q1.wav', 'RIFF');
    put(legacy, 'writing_sessions/w1.json', 'W');
    put(legacy, 'sessions/sub-cache/keep.txt', 'ở sâu thì giữ');
    const before = fs.readdirSync(legacy, { recursive: true }).sort();
    const r = migrateLegacyGraderData(target, { legacyDir: legacy });
    const dest = path.join(target, 'du-lieu', 'noi-viet');
    assert.equal(r.migrated, true);
    assert.deepEqual(r.skipped.sort(), ['cache', 'dev-cache', 'mcp_last_call.json']);
    assert.equal(r.copied, 6);
    assert.ok(r.bytes < 1000, 'dev-cache (5000 byte) không được tính');
    for (const gone of ['dev-cache', 'cache', 'mcp_last_call.json']) assert.ok(!fs.existsSync(path.join(dest, gone)), `${gone} không được chép`);
    assert.equal(fs.readFileSync(path.join(dest, 'models', 'models--Systran--faster-whisper-small', 'm.bin'), 'utf8'), 'MODEL');
    for (const f of ['toeic.sqlite3', 'exams/e1.json', 'sessions/s1/q1.wav', 'writing_sessions/w1.json', 'sessions/sub-cache/keep.txt']) assert.ok(fs.existsSync(path.join(dest, ...f.split('/'))), f);
    assert.deepEqual(fs.readdirSync(legacy, { recursive: true }).sort(), before, 'bản gốc không đổi');
    assert.equal(fs.statSync(path.join(legacy, 'dev-cache', 'hf', 'blob.bin')).size, 5000);
    const again = migrateLegacyGraderData(target, { legacyDir: legacy });
    assert.deepEqual(again, { migrated: false, reason: 'already-exists', copied: 0 });
  } finally { rmrf(base); }
});
