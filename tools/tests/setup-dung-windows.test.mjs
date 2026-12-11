/**
 * tools/setup/nhip-setup.ps1 -Viec Dung (trình cài một tệp tắt Nhịp trước khi cài đè, trước khi gỡ), chạy thật trên Windows
 * (NHIP_TEST_WINDOWS=1; chỉ đụng thư mục tạm và tiến trình do chính test tạo):
 * 1. Lệnh tắt đàng hoàng gửi được mã thông báo: Invoke-WebRequest của Windows PowerShell 5.1 bỏ header Cookie đặt qua -Headers,
 *    máy chủ trả 401 và /api/shutdown không bao giờ chạy (chỉ còn taskkill /F). Máy chủ giả nằm NGOÀI thư mục cài: chỉ lệnh
 *    tắt đàng hoàng mới tắt được nó.
 * 2. Đường dẫn tên ngắn 8.3 (C:\Users\ABC~1\…): GetFullPath trên .NET Framework đổi tên ngắn thành tên đầy đủ, còn tiến trình
 *    chạy từ tên ngắn mang tên ngắn: tiến trình còn sót vẫn phải được nhận là của bản cài, theo cả hai chiều.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT } from '../lib/content.mjs';

const ON = process.platform === 'win32' && process.env.NHIP_TEST_WINDOWS === '1';
const SKIP = !ON && 'chỉ chạy trên Windows với NHIP_TEST_WINDOWS=1 (chạy PowerShell, tạo, tắt tiến trình thật)';
// NHIP_SETUP_PS1: chạy cùng các test với một bản script khác (ví dụ bản trước khi sửa, để thấy test bắt được lỗi)
const PS1 = process.env.NHIP_SETUP_PS1 || path.join(ROOT, 'tools', 'setup', 'nhip-setup.ps1');

/** Thư mục tạm có dấu cách trong tên (để có tên ngắn 8.3 khác tên đầy đủ), tên đầy đủ. */
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
function shortPath(dir) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::Out.Write((New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:NHIP_P).ShortPath)'],
    { encoding: 'utf8', env: { ...process.env, NHIP_P: dir }, windowsHide: true });
  return String(r.stdout || '').trim();
}
function dung(target) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', PS1, '-Viec', 'Dung', '-Target', target, '-ChoGiay', '15'],
    { encoding: 'utf8', windowsHide: true, timeout: 120000 });
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitExit = async (child, ms) => {
  if (child.exitCode !== null) return true;
  return new Promise((r) => { const t = setTimeout(() => r(false), ms); child.once('exit', () => { clearTimeout(t); r(true); }); });
};

test('Dung: lệnh tắt đàng hoàng gửi được cookie nhip_token (máy chủ ngoài thư mục cài tự tắt khi nhận /api/shutdown)', { skip: SKIP }, async () => {
  const base = tmp('nhip-dung-cookie-');
  const target = path.join(base, 'Nhip');
  const data = path.join(target, 'du-lieu');
  fs.mkdirSync(data, { recursive: true });
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(data, '.token'), token);
  const mark = path.join(base, 'da-nhan-lenh-tat');
  // Máy chủ giả: /api/health, /api/shutdown chỉ trả lời đúng cookie; tắt thì xoá .cong rồi thoát (như máy chủ thật)
  const fake = path.join(base, 'may-chu-gia.mjs');
  fs.writeFileSync(fake, `
import http from 'node:http'; import fs from 'node:fs';
const [token, data, mark] = process.argv.slice(2);
const ok = (req) => String(req.headers.cookie || '').split(';').map((s) => s.trim()).includes('nhip_token=' + token);
const srv = http.createServer((req, res) => {
  if (!ok(req)) { res.writeHead(401); return res.end('{}'); }
  if (req.url === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true,"app":"nhip-toeic"}'); }
  if (req.url === '/api/shutdown' && req.method === 'POST' && req.headers['x-nhip'] === '1') {
    fs.writeFileSync(mark, 'ok'); res.writeHead(200); res.end('{}');
    setTimeout(() => { try { fs.unlinkSync(data + '/.cong'); } catch {} process.exit(0); }, 200); return;
  }
  res.writeHead(404); res.end('{}');
});
srv.listen(0, '127.0.0.1', () => fs.writeFileSync(data + '/.cong', String(srv.address().port)));
`);
  const child = spawn(process.execPath, [fake, token, data, mark], { stdio: 'ignore', windowsHide: true });
  try {
    for (let i = 0; i < 50 && !fs.existsSync(path.join(data, '.cong')); i++) await new Promise((r) => setTimeout(r, 100));
    const port = Number(fs.readFileSync(path.join(data, '.cong'), 'utf8'));
    assert.ok(port > 0, 'máy chủ giả đã nghe');
    // Cổng của máy chủ giả không nằm trong 5180–5189: script dò cổng đã lưu trong .cong trước
    const r = dung(target);
    assert.equal(r.status, 0, `mã thoát ${r.status}: ${r.stdout}${r.stderr}`);
    assert.ok(fs.existsSync(mark), 'máy chủ nhận được /api/shutdown kèm cookie (không bị 401)');
    assert.ok(await waitExit(child, 5000), 'máy chủ đã thoát');
  } finally {
    if (child.exitCode === null) child.kill();
    fs.rmSync(base, { recursive: true, force: true });
  }
});

for (const [nameRun, nameTarget] of [['ngắn', 'đầy đủ'], ['đầy đủ', 'ngắn']]) {
  test(`Dung: tiến trình chạy từ đường dẫn tên ${nameRun} vẫn bị tắt khi thư mục cài truyền vào là tên ${nameTarget} (8.3)`, { skip: SKIP }, async (t) => {
    const base = tmp('nhip dung ten ngan ');
    const target = path.join(base, 'Nhip');
    fs.mkdirSync(path.join(target, 'tools'), { recursive: true });
    fs.writeFileSync(path.join(target, 'tools', 'cho.mjs'), 'setInterval(() => {}, 1000);\n');
    const shortBase = shortPath(base);
    if (!shortBase || !shortBase.includes('~') || shortBase.toLowerCase() === base.toLowerCase()) { fs.rmSync(base, { recursive: true, force: true }); t.skip('ổ đĩa không có tên ngắn 8.3'); return; }
    const shortTarget = path.join(shortBase, 'Nhip');
    const runDir = nameRun === 'ngắn' ? shortTarget : target;
    const child = spawn(process.execPath, [path.join(runDir, 'tools', 'cho.mjs')], { stdio: 'ignore', windowsHide: true });
    try {
      await new Promise((r) => setTimeout(r, 500));
      assert.ok(alive(child.pid), 'tiến trình thử đang chạy');
      // Không có du-lieu\.token: bỏ qua lệnh tắt qua HTTP, chỉ còn bước tắt tiến trình còn sót theo đường dẫn
      const r = dung(nameTarget === 'ngắn' ? shortTarget : target);
      assert.equal(r.status, 0, `mã thoát ${r.status}: ${r.stdout}${r.stderr}`);
      assert.ok(await waitExit(child, 5000), 'tiến trình còn sót đã bị tắt');
    } finally {
      if (child.exitCode === null) child.kill();
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
}
