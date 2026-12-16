/**
 * tools/lib/ps.mjs: một chỗ chạy Windows PowerShell 5.1 (powershell.exe) cho trình cài, hộp thoại, OCR và cắt trang (win.mjs),
 * giọng đọc Windows (audio.mjs), kiểm tra chính tả (spell.mjs).
 * - Tham số dòng lệnh cố định, mã lệnh đi qua -EncodedCommand (giữ đúng chữ có dấu), không ghép dữ liệu vào dòng lệnh.
 * - Biến môi trường BỎ PSModulePath (mọi kiểu hoa thường): mở từ cửa sổ PowerShell 7 thì Windows PowerShell nạp nhầm module của
 *   bản 7 (2.4.0 sửa ở vài nơi; từ 2.5 mọi nơi đi qua ps.mjs).
 * - Mọi nơi gọi powershell.exe trong tools/ (trừ test) đi qua ps.mjs: kiểm bằng cách quét mã và bằng bộ giả ở từng nơi gọi.
 * Chạy ở mọi hệ điều hành bằng spawn giả; trên Windows thêm một lượt chạy powershell.exe thật với PSModulePath trỏ chỗ sai.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { psArgs, psScriptOf, psEnv, runPs, startPs, PS_EXE } from '../lib/ps.mjs';
import * as win from '../lib/win.mjs';
import { windowsSapi } from '../lib/audio.mjs';
import { createSpellWorker } from '../lib/spell.mjs';
import { alert, _seam as dialogSeam } from '../lib/dialog.mjs';
import { ROOT } from '../lib/content.mjs';

const isWin = process.platform === 'win32';
const hasPsModulePath = (env) => Object.keys(env || {}).some((k) => k.toLowerCase() === 'psmodulepath');

/** Chạy fn khi process.env có PSModulePath (như mở từ cửa sổ PowerShell 7), trả lại như cũ sau đó. */
async function withPwsh7Env(fn) {
  const old = process.env.PSModulePath;
  process.env.PSModulePath = 'C:\\Program Files\\PowerShell\\7\\Modules';
  try { return await fn(); } finally { if (old === undefined) delete process.env.PSModulePath; else process.env.PSModulePath = old; }
}

test('psArgs: -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <UTF-16LE base64>; psScriptOf đọc ngược đúng chữ có dấu', () => {
  const script = "Write-Output 'Nhịp: Nguyễn Văn A'\n$x = 1";
  const a = psArgs(script);
  assert.deepEqual(a.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(a.length, 6);
  assert.equal(Buffer.from(a[5], 'base64').toString('utf16le'), script);
  assert.equal(psScriptOf(a), script);
  assert.equal(psScriptOf(['-File', 'x.ps1']), '');
  assert.equal(PS_EXE, 'powershell.exe');
});

test('psEnv: bỏ PSModulePath ở mọi kiểu hoa thường, giữ biến khác, thêm extra, bỏ giá trị undefined; không sửa process.env', () => {
  const base = { PATH: 'C:\\Windows', PSModulePath: 'a', psmodulepath: 'b', PsModulePath: 'c', TEMP: 'C:\\t' };
  const e = psEnv({ NHIP_X: '1', TEMP: undefined, psModulePath: 'd' }, base);
  assert.deepEqual(e, { PATH: 'C:\\Windows', NHIP_X: '1' });
  assert.equal(base.PSModulePath, 'a', 'không sửa đối tượng gốc');
  return withPwsh7Env(() => {
    const d = psEnv();
    assert.ok(!hasPsModulePath(d));
    assert.equal(process.env.PSModulePath, 'C:\\Program Files\\PowerShell\\7\\Modules', 'process.env giữ nguyên');
    assert.equal(d.PATH ?? d.Path, process.env.PATH ?? process.env.Path);
  });
});

test('runPs, startPs: gọi powershell.exe với psArgs, psEnv; mặc định utf8, ẩn cửa sổ, 60 giây; tuỳ chọn riêng ghi đè được', async () => {
  const calls = [];
  const fake = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { status: 0, stdout: 'ok', stderr: '' }; };
  await withPwsh7Env(() => {
    const r = runPs('Get-Date', { env: { NHIP_A: 'x' }, spawn: fake });
    assert.equal(r.stdout, 'ok');
    const c = calls.pop();
    assert.equal(c.cmd, 'powershell.exe');
    assert.equal(psScriptOf(c.args), 'Get-Date');
    assert.equal(c.opts.encoding, 'utf8');
    assert.equal(c.opts.windowsHide, true);
    assert.equal(c.opts.timeout, 60000);
    assert.equal(c.opts.env.NHIP_A, 'x');
    assert.ok(!hasPsModulePath(c.opts.env), 'không có PSModulePath');
    runPs('x', { spawn: fake, timeout: 5, stdio: 'ignore', encoding: undefined, maxBuffer: 9 });
    const d = calls.pop().opts;
    assert.deepEqual([d.timeout, d.stdio, d.encoding, d.maxBuffer], [5, 'ignore', undefined, 9]);
    startPs('Start-Sleep 1', { spawn: fake, stdio: ['pipe', 'pipe', 'ignore'], env: { NHIP_B: 'y' } });
    const s = calls.pop();
    assert.equal(s.cmd, 'powershell.exe');
    assert.equal(psScriptOf(s.args), 'Start-Sleep 1');
    assert.deepEqual(s.opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.equal(s.opts.windowsHide, true);
    assert.equal(s.opts.env.NHIP_B, 'y');
    assert.ok(!hasPsModulePath(s.opts.env));
  });
});

test('Mọi nơi trong tools/ gọi powershell.exe đều đi qua tools/lib/ps.mjs (không spawn trực tiếp, không tự lọc PSModulePath)', () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (!['tests', 'node_modules'].includes(e.name)) walk(p); } else if (/\.m?js$/.test(e.name)) files.push(p);
    }
  };
  walk(path.join(ROOT, 'tools'));
  const bad = [];
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    if (rel === 'tools/lib/ps.mjs') continue;
    const text = fs.readFileSync(f, 'utf8');
    if (/spawn\w*\(\s*['"`]powershell(\.exe)?['"`]/i.test(text)) bad.push(`${rel}: spawn powershell trực tiếp`);
    if (/['"]-EncodedCommand['"]/.test(text)) bad.push(`${rel}: tự dựng -EncodedCommand`);
    if (/toLowerCase\(\)\s*!==\s*'psmodulepath'/.test(text)) bad.push(`${rel}: tự lọc PSModulePath`);
  }
  assert.deepEqual(bad, []);
});

test('win.runPowerShell (OCR, cắt trang, Office): qua ps.mjs, không PSModulePath; kết quả đọc từ tệp JSON, thư mục tạm được dọn', async () => {
  const old = { ...win._seam };
  const seen = [];
  win._seam.windows = true;
  win._seam.spawn = (cmd, args, opts) => {
    const script = psScriptOf(args);
    seen.push({ cmd, script, opts });
    const m = script.match(/\$ResultPath = '([^']+)'/);
    fs.writeFileSync(m[1].replace(/''/g, "'"), JSON.stringify({ ok: true, pages: 3 }));
    return { status: 0 };
  };
  try {
    await withPwsh7Env(() => {
      const r = win.runPowerShell('@{ ok = $true; pages = 3 }', { a: 1 }, { timeout: 1234 });
      assert.deepEqual(r, { ok: true, pages: 3 });
      const c = seen.pop();
      assert.equal(c.cmd, 'powershell.exe');
      assert.match(c.script, /\$Job = \[IO\.File\]::ReadAllText/);
      assert.equal(c.opts.stdio, 'ignore', 'kết quả qua tệp, không qua ống (tiến trình Office giữ ống thì spawnSync chờ mãi)');
      assert.equal(c.opts.timeout, 1234);
      assert.ok(!hasPsModulePath(c.opts.env));
      const dir = path.dirname(c.script.match(/\$ResultPath = '([^']+)'/)[1]);
      assert.ok(!fs.existsSync(dir), 'thư mục tạm của lượt chạy đã dọn');
    });
    win._seam.windows = false;
    assert.equal(win.runPowerShell('x').code, 'NOT_WINDOWS');
  } finally { Object.assign(win._seam, old); }
});

test('audio.windowsSapi (giọng Windows): qua ps.mjs, không PSModulePath; chữ, đường dẫn chỉ đi qua biến môi trường', async () => {
  const seen = [];
  const spawn = (cmd, args, opts) => { seen.push({ cmd, args, opts }); return { status: 0, stdout: 'Microsoft Zira Desktop\ten-US\r\n', stderr: '' }; };
  await withPwsh7Env(async () => {
    assert.deepEqual(await windowsSapi({ spawn, platform: 'win32' }).voices(), [{ name: 'Microsoft Zira Desktop', culture: 'en-US' }]);
  });
  const c = seen.pop();
  assert.equal(c.cmd, 'powershell.exe');
  assert.deepEqual(c.args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(c.opts.env.NHIP_SAPI_MODE, 'voices');
  assert.equal(c.opts.timeout, 180000);
  assert.ok(!hasPsModulePath(c.opts.env));
});

test('spell.createSpellWorker (kiểm tra chính tả của máy chủ): tiến trình sống lâu qua ps.mjs, không PSModulePath', async () => {
  const seen = [];
  const fake = (cmd, args, opts) => {
    seen.push({ cmd, args, opts });
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    c.stdin = new Writable({
      write(chunk, enc, cb) {
        for (const line of String(chunk).split('\n').filter(Boolean)) { const q = JSON.parse(line); c.stdout.write(`${JSON.stringify({ id: q.id, supported: false })}\n`); }
        cb();
      },
    });
    c.kill = () => setImmediate(() => c.emit('exit', 0, null));
    setImmediate(() => c.stdout.write('{"ready":true}\n'));
    return c;
  };
  const w = createSpellWorker({ spawn: fake, windows: true, idleMs: 60000 });
  try {
    await withPwsh7Env(async () => {
      const r = await w.check(['recieve']);
      assert.equal(r.available, false);
      assert.match(r.error, /chưa có bộ kiểm tra chính tả/);
    });
    const c = seen.pop();
    assert.equal(c.cmd, 'powershell.exe');
    assert.match(psScriptOf(c.args), /NhipSpell\.Checker/);
    assert.deepEqual(c.opts.stdio, ['pipe', 'pipe', 'ignore']);
    assert.ok(!hasPsModulePath(c.opts.env));
  } finally { w.stop(); }
});

test('dialog (hộp thoại Windows của trình cài, trình gỡ): qua ps.mjs, không PSModulePath; chữ đi qua biến môi trường', async () => {
  const old = { ...dialogSeam };
  const oldAuto = process.env.NHIP_DIALOG_AUTO;
  delete process.env.NHIP_DIALOG_AUTO;
  const seen = [];
  dialogSeam.platform = 'win32';
  dialogSeam.spawn = (cmd, args, opts) => { seen.push({ cmd, args, opts }); return { status: 0, stdout: '0', stderr: '' }; };
  const log = console.log;
  console.log = () => {}; // alert() luôn in ra dòng lệnh: không để lẫn vào đầu ra của node --test
  try {
    await withPwsh7Env(() => alert('Đã gỡ Nhịp', { title: 'Gỡ Nhịp' }));
    const c = seen.find((x) => x.cmd === 'powershell.exe');
    assert.ok(c, 'gọi powershell.exe');
    assert.equal(c.args[4], '-EncodedCommand');
    assert.ok(!hasPsModulePath(c.opts.env));
    assert.ok(Object.values(c.opts.env).includes('Đã gỡ Nhịp'), 'nội dung đi qua biến môi trường');
    assert.ok(!psScriptOf(c.args).includes('Đã gỡ Nhịp'), 'không ghép chữ vào mã lệnh');
  } finally {
    console.log = log;
    Object.assign(dialogSeam, old);
    if (oldAuto !== undefined) process.env.NHIP_DIALOG_AUTO = oldAuto;
  }
});

test('Windows thật: PSModulePath trỏ chỗ sai (như cửa sổ PowerShell 7) không làm hỏng powershell.exe gọi qua ps.mjs', { skip: !isWin && 'chỉ Windows' }, async () => {
  await withPwsh7Env(() => {
    const r = runPs("[Console]::Out.Write((Get-FileHash -Algorithm SHA256 -InputStream ([IO.MemoryStream]::new([byte[]]@(1,2,3)))).Hash + '|' + $env:PSModulePath)", { timeout: 120000 });
    assert.equal(r.status, 0, String(r.stderr));
    const [hash, mod] = String(r.stdout).split('|');
    assert.equal(hash, '039058C6F2C0CB492C533B0A4D14EF77CC0F78ABCCCED5287D84A1A2011CFB81');
    assert.ok(!/PowerShell\\7/i.test(mod), 'powershell.exe tự dựng đường dẫn module của chính nó');
  });
});
