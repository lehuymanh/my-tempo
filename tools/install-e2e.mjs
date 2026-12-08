#!/usr/bin/env node
/**
 * Kiểm thử cài đặt từ đầu đến cuối trên máy đang chạy (Windows, macOS, Linux):
 *   đóng gói → giải nén bằng công cụ của hệ điều hành → cài (kèm chuyển dữ liệu TOEIC Grader cũ) → lối tắt (Windows)
 *   → chép bài mẫu, dựng nội dung → mở Nhịp → kiểm thử tính năng qua trình duyệt (tools/features-e2e.py) → tắt, mở lại:
 *   dữ liệu còn → cài Nói & Viết (tuỳ chọn) → cài đè khi Nhịp đang mở (phải từ chối) → cập nhật (giữ dữ liệu học)
 *   → gỡ (giữ dữ liệu học) → cài lại: thấy lại dữ liệu → gỡ sạch (--xoa-du-lieu).
 *
 *   node tools/install-e2e.mjs [--ci] [--noi-viet] [--uv-tu-cai] [--port <cổng>] [--work <thư mục>] [--python <python>]
 *       [--report <tệp.md>]
 *
 * Mặc định (an toàn trên máy thật): cài vào <work>/Nhip, %LOCALAPPDATA% giả trong <work>, không tạo lối tắt, máy chủ chạy
 * trực tiếp ở cổng 5187; không đụng tới bản Nhịp đang cài, lối tắt hay dữ liệu học thật. <work> mặc định .tmp/install-e2e.
 * --ci (chỉ khi biến môi trường CI=true, trên máy dùng một lần như GitHub Actions): làm đúng như người dùng: cài vào thư
 * mục mặc định, cổng 5180; trên Windows chạy Cai-dat-Nhip.cmd thật, kiểm lối tắt Desktop và Start Menu, mở Nhịp bằng lối
 * tắt, cài Nói & Viết bằng Cai-dat-Noi-Viet.cmd, gỡ bằng Go-cai-dat-Nhip.cmd.
 * --noi-viet: cài bộ máy Nói & Viết vào bản cài (Windows: Cai-dat-Noi-Viet.cmd; nơi khác: uv sync, vì chưa có trình cài) và
 *   kiểm #/sw khi bộ máy chạy. --uv-tu-cai: bỏ uv khỏi PATH để Cai-dat-Noi-Viet.cmd tự tải uv như máy người dùng mới.
 * Trình duyệt chạy bằng Python của engine/.venv trong kho (cần uv sync, có Playwright); xem tools/features-e2e.py.
 * In bảng kết quả; ghi Markdown vào --report và vào $GITHUB_STEP_SUMMARY nếu có. Mã thoát 1 khi có bước trượt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPackage } from './package.mjs';
import { readZip } from './lib/zip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const OS_NAME = isWin ? 'Windows' : isMac ? 'macOS' : 'Linux';
const LNK = 'Nhịp TOEIC.lnk';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (['ci', 'noi-viet', 'uv-tu-cai'].includes(k)) out[k] = true; else out[k] = argv[++i];
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (...p) => fs.existsSync(path.join(...p));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
const tail = (s, n = 6) => String(s || '').trim().split(/\r?\n/).slice(-n).join(' ⏎ ');

/** Chạy tệp .cmd bằng cmd.exe như khi nhấp đúp (đường dẫn trong ngoặc kép, tham số giữ nguyên). */
function runCmd(file, args = [], opts = {}) {
  const line = `"${[`"${file}"`, ...args.map((a) => (/[\s&()^|<>"]/.test(a) ? `"${a}"` : a))].join(' ')}"`;
  return spawnSync('cmd.exe', ['/d', '/s', '/c', line], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true, timeout: 20 * 60000, ...opts });
}

function powershell(script, opts = {}) {
  return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { encoding: 'utf8', windowsHide: true, timeout: 120000, ...opts });
}

async function waitHttp(url, timeoutMs = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (r.status === 200) return true;
    } catch { /* chưa lên */ }
    await sleep(400);
  }
  return false;
}

async function waitGone(url, timeoutMs = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { await fetch(url, { signal: AbortSignal.timeout(800) }); } catch { return true; }
    await sleep(300);
  }
  return false;
}

/** data/content.js → số buổi học (đọc khối JSON sau "window.TA_CONTENT ="). */
function contentSessions(file) {
  const t = fs.readFileSync(file, 'utf8');
  const i = t.indexOf('=', t.indexOf('window.TA_CONTENT'));
  const j = t.lastIndexOf(';');
  return JSON.parse(t.slice(i + 1, j)).sessions.length;
}

function listRel(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...listRel(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

class Report {
  constructor() { this.rows = []; this.t0 = Date.now(); }
  async step(name, fn, { fatal = false } = {}) {
    const t = Date.now();
    let status = 'dat', detail = '';
    try {
      const r = await fn();
      if (r && typeof r === 'object' && r.skip) { status = 'bo-qua'; detail = r.skip; } else detail = r || '';
    } catch (e) { status = 'truot'; detail = e.message; }
    const row = { name, status, detail: String(detail).replace(/\s+/g, ' ').trim(), s: ((Date.now() - t) / 1000).toFixed(1) };
    this.rows.push(row);
    const icon = { dat: '✔', truot: '✖', 'bo-qua': '•' }[status];
    console.log(`${icon} ${name} (${row.s} s) ${row.detail}`);
    if (status === 'truot' && fatal) throw new Error(`dừng: ${name} trượt`);
    return status === 'dat';
  }
  get ok() { return this.rows.every((r) => r.status !== 'truot'); }
  markdown(meta) {
    const icon = { dat: '✅ đạt', truot: '❌ trượt', 'bo-qua': '➖ bỏ qua' };
    const esc = (s) => s.replace(/\|/g, '\\|');
    const n = (st) => this.rows.filter((r) => r.status === st).length;
    return [`### Kiểm thử cài đặt Nhịp trên ${OS_NAME} (${meta})`, '',
      `${n('dat')} đạt · ${n('truot')} trượt · ${n('bo-qua')} bỏ qua · ${Math.round((Date.now() - this.t0) / 1000)} giây`, '',
      '| Bước | Kết quả | Chi tiết | Giây |', '| --- | --- | --- | --- |',
      ...this.rows.map((r) => `| ${r.name} | ${icon[r.status]} | ${esc(r.detail)} | ${r.s} |`), ''].join('\n');
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const ci = !!a.ci;
  if (ci && process.env.CI !== 'true') {
    console.error('--ci chỉ chạy trên máy dùng một lần (biến CI=true, như GitHub Actions): nó cài vào thư mục thật, tạo và xoá lối tắt thật.');
    return 2;
  }
  const work = path.resolve(a.work || path.join(ROOT, '.tmp', 'install-e2e'));
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  const results = path.join(work, 'ket-qua');
  fs.mkdirSync(results, { recursive: true });
  const port = Number(a.port || (ci ? 5180 : 5187));
  const base = `http://127.0.0.1:${port}`;
  const py = a.python || path.join(ROOT, 'engine', '.venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');

  // Môi trường cho trình cài: chế độ an toàn dùng %LOCALAPPDATA% giả (dữ liệu TOEIC Grader cũ giả, không đụng thư mục thật)
  const env = { ...process.env };
  if (!ci) {
    env.LOCALAPPDATA = path.join(work, 'localappdata');
    env.NHIP_LNK_DIRS = path.join(work, 'loi-tat'); // trình gỡ chỉ xoá lối tắt ở đây, không xoá lối tắt thật
    fs.mkdirSync(env.NHIP_LNK_DIRS, { recursive: true });
  }
  const install = await import(pathToFileURL(path.join(ROOT, 'tools', 'install.mjs')).href);
  const target = ci ? install.defaultTarget(env) : path.join(work, 'Nhip');
  const legacy = install.legacyGraderDir(env);
  const rep = new Report();
  let goi = '';
  let server = null; // { child } khi máy chủ do tệp này chạy; null khi mở bằng lối tắt
  let lnkDirs = [];

  const installerArgs = () => ['--no-open', ...(ci ? [] : ['--target', target, '--no-shortcuts'])];
  const runInstaller = () => {
    const r = isWin
      ? runCmd(path.join(goi, 'Cai-dat-Nhip.cmd'), installerArgs(), { input: '\r\n', env, cwd: goi })
      : spawnSync(process.execPath, [path.join(goi, 'tools', 'install.mjs'), ...installerArgs()], { encoding: 'utf8', env, input: '', timeout: 300000 });
    return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
  };
  const nodeOf = () => install.nodeFor(target);

  async function startServer(via = 'truc-tiep') {
    if (isWin && ci && via !== 'truc-tiep') {
      const r = powershell(`Start-Process -FilePath $env:NHIP_LNK_FILE`, { env: { ...process.env, NHIP_LNK_FILE: via } });
      if (r.status !== 0) throw new Error(`không mở được lối tắt: ${tail(r.stderr)}`);
      server = null;
    } else {
      const log = fs.openSync(path.join(results, 'may-chu.log'), 'a');
      const child = spawn(nodeOf(), [path.join(target, 'tools', 'server.mjs'), '--port', String(port)], { cwd: target, stdio: ['ignore', log, log], windowsHide: true });
      server = { child };
    }
    if (!(await waitHttp(`${base}/`))) throw new Error(`Nhịp không trả lời ở ${base} sau 45 giây`);
  }

  async function stopServer() {
    if (isWin) {
      // Cửa sổ Nhip.cmd (mở bằng lối tắt) và mọi node chạy tools\server.mjs của bản cài: đóng cả cây tiến trình, như bấm X
      powershell(`
$t = $env:NHIP_TARGET
Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -and (($_.CommandLine -like '*Nhip.cmd*') -or ($_.CommandLine -like '*server.mjs*' -and $_.CommandLine -like "*$t*")) } | ForEach-Object { & taskkill.exe /PID $_.ProcessId /T /F 2>$null | Out-Null }`, { env: { ...process.env, NHIP_TARGET: target } });
      if (server) { try { spawnSync('taskkill', ['/PID', String(server.child.pid), '/T', '/F'], { windowsHide: true }); } catch { /* đã tắt */ } }
    } else if (server) {
      server.child.kill('SIGTERM');
      await new Promise((r) => { if (server.child.exitCode !== null) r(); else { server.child.once('exit', r); setTimeout(r, 15000); } });
    }
    server = null;
    if (!(await waitGone(`${base}/`))) throw new Error('máy chủ chưa tắt');
    await sleep(isWin ? 1500 : 300); // Windows nhả khoá tệp chậm hơn
  }

  function features(phase, extra = []) {
    const out = path.join(results, `tinh-nang-${phase}.json`);
    const r = spawnSync(py, [path.join(ROOT, 'tools', 'features-e2e.py'), '--url', base, '--json', out, ...extra],
      { encoding: 'utf8', timeout: 20 * 60000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    if (!fs.existsSync(out)) throw new Error(`features-e2e.py không chạy được (mã ${r.status}): ${tail(r.stderr || r.stdout, 8)}`);
    const j = JSON.parse(fs.readFileSync(out, 'utf8'));
    const bad = j.buoc.filter((s) => !s.ok);
    const okN = j.buoc.length - bad.length;
    if (bad.length) throw new Error(`${okN}/${j.buoc.length} bước đạt; trượt: ${bad.map((s) => `${s.buoc}: ${s.chi_tiet} ${s.loi.join(' ; ')}`.trim()).join(' || ').slice(0, 1500)}`);
    return `${okN}/${j.buoc.length} bước đạt (${j.buoc.map((s) => s.buoc).join(', ')})${j.so_trang ? ` · ${j.so_trang} trang` : ''} · ${j.trinh_duyet} · ${j.giay} s`;
  }

  console.log(`Kiểm thử cài đặt Nhịp trên ${OS_NAME} ${os.release()} · Node ${process.version} · ${ci ? 'chế độ CI (thư mục thật)' : 'chế độ an toàn'}`);
  console.log(`  thư mục cài: ${target}\n  thư mục làm việc: ${work}`);
  try {
    // 1. Đóng gói như npm run package (Windows kèm runtime\node.exe)
    let zip = '';
    await rep.step('Đóng gói', () => {
      const r = buildPackage({ root: ROOT, out: path.join(work, 'dist'), withRuntime: isWin, log: () => {} });
      zip = r.zip;
      return `${path.basename(r.zip)} · ${r.entries} tệp · ${(r.bytes / 1048576).toFixed(1)} MB`;
    }, { fatal: true });

    // 2. Giải nén bằng công cụ của hệ điều hành (Windows: Expand-Archive; macOS: ditto như Archive Utility)
    await rep.step('Giải nén', () => {
      const dest = path.join(work, 'giai-nen');
      let tool;
      if (isWin) {
        const r = powershell('Expand-Archive -LiteralPath $env:Z -DestinationPath $env:D -Force', { env: { ...process.env, Z: zip, D: dest } });
        if (r.status !== 0) throw new Error(`Expand-Archive: ${tail(r.stderr)}`);
        tool = 'Expand-Archive';
      } else if (isMac) {
        const r = spawnSync('ditto', ['-x', '-k', zip, dest], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`ditto: ${tail(r.stderr)}`);
        tool = 'ditto';
      } else {
        for (const [n, b] of readZip(fs.readFileSync(zip))) {
          const p = path.join(dest, ...n.split('/'));
          fs.mkdirSync(path.dirname(p), { recursive: true });
          fs.writeFileSync(p, b);
        }
        tool = 'tools/lib/zip.mjs';
      }
      goi = path.join(dest, 'Nhip');
      for (const f of ['Cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.cmd', 'Nhip.cmd', 'Cai-dat-Noi-Viet.cmd', 'index.html', 'tools/install.mjs', 'PHIEN-BAN.txt', ...(isWin ? ['runtime/node.exe'] : [])]) {
        if (!exists(goi, f)) throw new Error(`gói thiếu ${f}`);
      }
      return `${tool}: ${listRel(goi).length} tệp`;
    }, { fatal: true });

    // 3. Dữ liệu TOEIC Grader cũ giả (chuyển một chiều sang du-lieu/noi-viet khi cài, ADR-006 Q9)
    await rep.step('Dữ liệu Grader cũ', async () => {
      // Tệp SQLite thật (bộ máy mở nó sau khi chuyển và tự chạy migration), cùng một bản ghi âm giả
      fs.mkdirSync(path.join(legacy, 'recordings'), { recursive: true });
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(path.join(legacy, 'toeic.sqlite3'));
      db.exec("CREATE TABLE IF NOT EXISTS kiem_thu_cai_dat (ghi_chu TEXT); INSERT INTO kiem_thu_cai_dat VALUES ('du lieu Grader cu gia lap')");
      db.close();
      fs.writeFileSync(path.join(legacy, 'recordings', 'a.wav'), 'RIFF');
      return `tạo ${legacy}`;
    });

    // 4. Cài như người dùng
    await rep.step('Cài đặt', () => {
      if (exists(target, 'index.html')) throw new Error(`đã có Nhịp ở ${target} trước khi cài (máy không sạch)`);
      const r = runInstaller();
      fs.writeFileSync(path.join(results, 'cai-dat.txt'), r.out);
      if (!/Xong\./.test(r.out)) throw new Error(`trình cài không báo "Xong." (mã ${r.code}): ${tail(r.out, 8)}`);
      const need = ['index.html', 'tools/server.mjs', 'tools/install.mjs', 'data/content.js', 'data/tu-dien-loi.js', 'engine/pyproject.toml', 'Go-cai-dat-Nhip.cmd', 'du-lieu/noi-viet/toeic.sqlite3', ...(isWin ? ['runtime/node.exe'] : [])];
      const miss = need.filter((f) => !exists(target, f));
      if (miss.length) throw new Error(`thiếu sau khi cài: ${miss.join(', ')}`);
      if (!/dữ liệu Nói & Viết cũ/.test(r.out)) throw new Error('trình cài không báo chuyển dữ liệu Grader cũ');
      if (!exists(legacy, 'toeic.sqlite3')) throw new Error('bản gốc dữ liệu Grader cũ bị mất');
      return `${listRel(target).length} tệp ở ${target}; chuyển dữ liệu Grader cũ, giữ bản gốc`;
    }, { fatal: true });

    // 5. Lối tắt Desktop và Start Menu (chỉ Windows tạo lối tắt)
    await rep.step('Lối tắt', () => {
      if (!isWin) return { skip: `${OS_NAME}: trình cài không tạo lối tắt hay mục ứng dụng (chỉ có trên Windows)` };
      if (!ci) return { skip: 'chế độ an toàn: --no-shortcuts' };
      const r = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; [Console]::Out.Write([Environment]::GetFolderPath('Desktop') + '|' + [Environment]::GetFolderPath('Programs'))");
      lnkDirs = String(r.stdout).trim().split('|').filter(Boolean);
      const found = [];
      for (const d of lnkDirs) {
        const f = path.join(d, LNK);
        if (!fs.existsSync(f)) throw new Error(`không thấy ${f}`);
        const [tgt, args, icon, , wd] = install.readShortcut(f);
        if (!/cmd\.exe$/i.test(tgt) || !args.toLowerCase().includes(path.join(target, 'Nhip.cmd').toLowerCase())) throw new Error(`lối tắt trỏ sai: ${tgt} ${args}`);
        if (!/nhip\.ico/i.test(icon)) throw new Error(`biểu tượng sai: ${icon}`);
        if (path.resolve(wd).toLowerCase() !== path.resolve(target).toLowerCase()) throw new Error(`thư mục làm việc sai: ${wd}`);
        found.push(f);
      }
      return found.join(' · ');
    });

    // 6. Bài học: chép bài mẫu của gói vào content/sessions/ rồi dựng data/content.js bằng công cụ của bản cài
    await rep.step('Thêm bài học', () => {
      const src = path.join(target, 'content', 'examples');
      for (const d of fs.readdirSync(src, { withFileTypes: true })) {
        if (d.isDirectory()) fs.cpSync(path.join(src, d.name), path.join(target, 'content', 'sessions', d.name), { recursive: true });
      }
      const r = spawnSync(nodeOf(), [path.join(target, 'tools', 'content.mjs'), 'build'], { cwd: target, encoding: 'utf8', timeout: 120000 });
      if (r.status !== 0) throw new Error(`build lỗi: ${tail(r.stdout + r.stderr)}`);
      const n = contentSessions(path.join(target, 'data', 'content.js'));
      if (n < 5) throw new Error(`data/content.js chỉ có ${n} buổi`);
      return `${n} buổi mẫu (Part 1–7, chép chính tả, thi thử)`;
    }, { fatal: true });

    // 7. Mở Nhịp: Windows CI bằng lối tắt Desktop (cmd → Nhip.cmd → runtime\node.exe tools\server.mjs --open)
    await rep.step('Mở Nhịp', async () => {
      const via = isWin && ci ? path.join(lnkDirs[0], LNK) : 'truc-tiep';
      await startServer(via);
      return via === 'truc-tiep' ? `node tools/server.mjs → ${base}` : `lối tắt Desktop → ${base}`;
    }, { fatal: true });

    // 8. Kiểm thử tính năng qua trình duyệt
    await rep.step('Tính năng (trình duyệt)', () => features('dau'));
    await rep.step('SQLite du-lieu/nhip.db', () => {
      const f = path.join(target, 'du-lieu', 'nhip.db');
      if (!fs.existsSync(f)) throw new Error('chưa có du-lieu/nhip.db');
      // Chế độ WAL: dữ liệu mới nằm trong nhip.db-wal tới lần checkpoint
      const size = [f, `${f}-wal`].reduce((n, p) => n + (fs.existsSync(p) ? fs.statSync(p).size : 0), 0);
      if (size < 16384) throw new Error(`du-lieu/nhip.db quá nhỏ (${size} byte): dữ liệu học chưa được ghi?`);
      return `nhip.db + WAL ${Math.round(size / 1024)} KB`;
    });

    // 9. Tắt, mở lại (Windows CI: bằng lối tắt Start Menu): dữ liệu còn
    await rep.step('Tắt và mở lại', async () => {
      await stopServer();
      await startServer(isWin && ci ? path.join(lnkDirs[1] || lnkDirs[0], LNK) : 'truc-tiep');
      return features('sau-khoi-dong-lai', ['--giai-doan', 'sau-khoi-dong-lai']);
    });

    // 10. Nói & Viết
    await rep.step('Cài Nói & Viết', () => {
      if (!a['noi-viet']) return { skip: 'không có --noi-viet' };
      let r;
      if (isWin) {
        const e2 = { ...env };
        if (a['uv-tu-cai']) {
          const key = Object.keys(e2).find((k) => k.toLowerCase() === 'path') || 'PATH';
          e2[key] = String(e2[key]).split(';').filter((d) => d && !fs.existsSync(path.join(d, 'uv.exe'))).join(';');
        }
        r = runCmd(path.join(target, 'Cai-dat-Noi-Viet.cmd'), ['--yes'], { env: e2, cwd: target });
      } else {
        // Chưa có Cai-dat-Noi-Viet cho macOS/Linux: làm đúng lệnh mà tệp .cmd chạy
        r = spawnSync('uv', ['sync', '--locked', '--no-dev'], { cwd: path.join(target, 'engine'), encoding: 'utf8', timeout: 20 * 60000 });
      }
      fs.writeFileSync(path.join(results, 'cai-noi-viet.txt'), `${r.stdout || ''}${r.stderr || ''}`);
      const pyx = path.join(target, 'engine', '.venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');
      if (r.status !== 0 || !fs.existsSync(pyx)) throw new Error(`cài chưa xong (mã ${r.status}): ${tail(`${r.stdout}${r.stderr}`, 8)}`);
      return isWin ? `Cai-dat-Noi-Viet.cmd --yes${a['uv-tu-cai'] ? ' (tự tải uv)' : ''}` : 'uv sync --locked --no-dev (macOS/Linux chưa có tệp cài)';
    });
    await rep.step('Nói & Viết (trình duyệt)', () => {
      if (!a['noi-viet']) return { skip: 'không có --noi-viet' };
      return features('noi-viet', ['--chi-noi-viet']);
    });

    // 11. Cài đè khi Nhịp đang mở: trình cài phải dừng (runtime\node.exe đang bị khoá) và không chép gì
    await rep.step('Cài đè khi đang mở', () => {
      if (port !== 5180) return { skip: 'trình cài chỉ dò Nhịp ở cổng 5180 (chế độ an toàn dùng cổng khác)' };
      const before = sha(path.join(target, 'index.html'));
      const r = runInstaller();
      if (!/đang mở/.test(r.out)) throw new Error(`trình cài không dừng khi Nhịp đang mở: ${tail(r.out)}`);
      if (sha(path.join(target, 'index.html')) !== before) throw new Error('trình cài vẫn chép đè');
      return 'trình cài báo "Nhịp đang mở" và dừng';
    });

    // 12. Cập nhật: cài lại khi đã tắt; dữ liệu học, bài học, bộ máy Nói & Viết giữ nguyên
    await rep.step('Cập nhật (giữ dữ liệu)', async () => {
      await stopServer();
      const db = path.join(target, 'du-lieu', 'nhip.db');
      const dbHash = sha(db);
      const sessions = fs.readdirSync(path.join(target, 'content', 'sessions')).length;
      fs.writeFileSync(path.join(target, 'index.html'), '<!-- bản cũ -->');
      const r = runInstaller();
      fs.writeFileSync(path.join(results, 'cap-nhat.txt'), r.out);
      if (!/Cập nhật/.test(r.out) || !/giữ nguyên/.test(r.out)) throw new Error(`trình cài không báo cập nhật, giữ dữ liệu: ${tail(r.out)}`);
      if (fs.readFileSync(path.join(target, 'index.html'), 'utf8').includes('bản cũ')) throw new Error('index.html không được thay bản mới');
      if (sha(db) !== dbHash) throw new Error('du-lieu/nhip.db bị thay đổi');
      if (fs.readdirSync(path.join(target, 'content', 'sessions')).length !== sessions) throw new Error('content/sessions/ bị thay đổi');
      const n = contentSessions(path.join(target, 'data', 'content.js'));
      if (n < 5) throw new Error(`data/content.js sau cập nhật chỉ có ${n} buổi`);
      if (a['noi-viet'] && !exists(target, 'engine', '.venv')) throw new Error('mất engine/.venv sau cập nhật');
      await startServer(isWin && ci ? path.join(lnkDirs[0], LNK) : 'truc-tiep');
      const f = features('sau-cap-nhat', ['--giai-doan', 'sau-khoi-dong-lai']);
      await stopServer();
      return `nhip.db giữ nguyên, ${n} buổi, ${a['noi-viet'] ? 'giữ bộ máy Nói & Viết, ' : ''}${f.split(' · ')[0]}`;
    });

    // 13. Gỡ (giữ dữ liệu học)
    await rep.step('Gỡ cài đặt (giữ dữ liệu)', async () => {
      if (server) await stopServer();
      let r;
      if (isWin) r = runCmd(path.join(target, 'Go-cai-dat-Nhip.cmd'), ['--yes'], { input: '\r\n', env, cwd: os.tmpdir() });
      else r = spawnSync(process.execPath, [path.join(target, 'tools', 'install.mjs'), '--target', target, '--uninstall'], { encoding: 'utf8', env, cwd: os.tmpdir() });
      const out = `${r.stdout || ''}${r.stderr || ''}`;
      fs.writeFileSync(path.join(results, 'go-cai-dat.txt'), out);
      if (!/Đã gỡ Nhịp/.test(out)) throw new Error(`không thấy "Đã gỡ Nhịp" (mã ${r.status}): ${tail(out, 8)}`);
      await sleep(isWin ? 2500 : 200);
      const left = listRel(target);
      const appLeft = left.filter((f) => !install.USER_DATA.some((d) => f === d || f.startsWith(`${d}/`)));
      const problems = [];
      if (appLeft.length) problems.push(`còn ${appLeft.length} tệp ứng dụng: ${appLeft.slice(0, 6).join(', ')}`);
      if (!exists(target, 'du-lieu', 'nhip.db')) problems.push('mất du-lieu/nhip.db');
      if (!exists(target, 'du-lieu', 'noi-viet', 'toeic.sqlite3')) problems.push('mất du-lieu/noi-viet');
      if (!fs.readdirSync(path.join(target, 'content', 'sessions')).length) problems.push('mất content/sessions/');
      for (const d of lnkDirs) if (fs.existsSync(path.join(d, LNK))) problems.push(`còn lối tắt ${path.join(d, LNK)}`);
      if (isWin) for (const f of ['nhip-go-cai-dat.mjs', 'Go-cai-dat-Nhip-tam.cmd', 'nhip-go-cai-dat-node.exe']) if (fs.existsSync(path.join(os.tmpdir(), f))) problems.push(`còn %TEMP%\\${f}`);
      if (problems.length) throw new Error(problems.join('; '));
      return `${isWin ? 'Go-cai-dat-Nhip.cmd --yes' : 'install.mjs --uninstall'}: còn lại ${left.length} tệp, đều là dữ liệu học`;
    });

    // 14. Cài lại trên dữ liệu cũ: thấy lại dữ liệu học
    await rep.step('Cài lại (thấy dữ liệu cũ)', async () => {
      const r = runInstaller();
      if (!/Xong\./.test(r.out)) throw new Error(`cài lại lỗi: ${tail(r.out)}`);
      await startServer('truc-tiep');
      const f = features('sau-cai-lai', ['--giai-doan', 'sau-khoi-dong-lai']);
      await stopServer();
      return f.split(' · ')[0];
    });

    // 15. Gỡ sạch kể cả dữ liệu học (--xoa-du-lieu), chạy install.mjs từ ngoài thư mục cài
    await rep.step('Gỡ sạch (--xoa-du-lieu)', () => {
      const copy = path.join(work, 'install-go.mjs');
      fs.copyFileSync(path.join(target, 'tools', 'install.mjs'), copy);
      const r = spawnSync(process.execPath, [copy, '--target', target, '--uninstall', '--xoa-du-lieu'], { encoding: 'utf8', env, cwd: os.tmpdir() });
      const out = `${r.stdout || ''}${r.stderr || ''}`;
      if (!/kể cả dữ liệu học/.test(out)) throw new Error(`gỡ sạch lỗi: ${tail(out)}`);
      const problems = [];
      if (fs.existsSync(target)) problems.push(`thư mục cài vẫn còn: ${listRel(target).slice(0, 6).join(', ') || '(rỗng)'}`);
      for (const d of lnkDirs) if (fs.existsSync(path.join(d, LNK))) problems.push(`còn lối tắt ${path.join(d, LNK)}`);
      if (!exists(legacy, 'toeic.sqlite3')) problems.push('dữ liệu TOEIC Grader gốc bị xoá');
      if (problems.length) throw new Error(problems.join('; '));
      return 'không còn thư mục cài, không còn lối tắt; dữ liệu Grader gốc vẫn còn';
    });
  } catch (e) {
    console.log(`■ ${e.message}`);
  } finally {
    try { if (server) await stopServer(); } catch { /* bỏ qua */ }
    if (!ci) fs.rmSync(legacy, { recursive: true, force: true });
  }

  const md = rep.markdown(`${os.release()}, Node ${process.version}, ${ci ? 'chế độ CI' : 'chế độ an toàn'}`);
  fs.writeFileSync(path.join(results, 'bao-cao.md'), md);
  if (a.report) fs.writeFileSync(path.resolve(a.report), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
  console.log(`\n${rep.ok ? '✔ Kiểm thử cài đặt đạt' : '✖ Kiểm thử cài đặt có bước trượt'} · báo cáo: ${path.join(results, 'bao-cao.md')}`);
  return rep.ok ? 0 : 1;
}

main().then((c) => { process.exitCode = c; }, (e) => { console.error(`Lỗi: ${e.stack || e.message}`); process.exitCode = 1; });
