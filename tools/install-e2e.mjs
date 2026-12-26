#!/usr/bin/env node
/**
 * Kiểm thử cài đặt từ đầu đến cuối trên máy đang chạy (Windows, macOS, Linux), đúng các bước người dùng làm:
 *   đóng gói (Windows: kèm Node.js; macOS: không kèm) → giải nén bằng công cụ của hệ điều hành → cài (macOS: trình cài tự tải
 *   Node.js; kèm chuyển dữ liệu TOEIC Grader cũ) → biểu tượng (Windows: lối tắt, mục Cài đặt → Ứng dụng; macOS: ứng dụng
 *   trong ~/Applications) → chép bài mẫu → mở Nhịp bằng biểu tượng → kiểm thử tính năng qua trình duyệt (tools/features-e2e.py)
 *   → lệnh tắt, mở lại, tự tắt khi đóng trình duyệt → cài Nói & Viết → cập nhật khi Nhịp đang mở (tự tắt rồi cập nhật) →
 *   cập nhật giữ dữ liệu → gỡ, giữ dữ liệu học (Windows: lệnh gỡ của mục Ứng dụng; macOS: ứng dụng gỡ) → cài lại: thấy dữ liệu
 *   cũ → gỡ sạch: dữ liệu học vào Thùng rác. Windows --ci thêm: gói không kèm Node.js thì trình cài tự tải Node.js.
 *
 *   node tools/install-e2e.mjs [--ci] [--noi-viet] [--uv-tu-cai] [--work <thư mục>] [--python <python>] [--report <tệp.md>]
 *
 * Mặc định (an toàn trên máy thật): cài vào <work>/Nhip, %LOCALAPPDATA% giả trong <work>, không tạo lối tắt, ứng dụng, mục
 * Ứng dụng; trình gỡ chỉ đụng thư mục thử; hộp thoại tự trả lời (NHIP_DIALOG_AUTO). <work> mặc định .tmp/install-e2e.
 * --ci (chỉ khi CI=true, máy dùng một lần như GitHub Actions): cài vào thư mục mặc định, tạo và gỡ lối tắt, mục Ứng dụng,
 *   ứng dụng macOS thật, mở bằng chúng, gỡ bằng đúng lệnh mà Cài đặt → Ứng dụng (Windows) hay ứng dụng gỡ (macOS) chạy.
 * Windows: trước mỗi lần gỡ (giữ dữ liệu, gỡ sạch) đặt một lịch báo thức THẬT của bản cài thử (tools/lib/alarm-task.mjs; tên băm từ
 *   thư mục cài nên không đụng lịch khác) và một hồ sơ trình duyệt giả của báo thức trong %TEMP%; gỡ xong phải không còn lịch, không
 *   còn hồ sơ đó.
 * --noi-viet: cài bộ máy Nói & Viết vào bản cài và kiểm #/sw khi bộ máy chạy. --uv-tu-cai: bỏ uv khỏi PATH để trình cài Nói &
 *   Viết tự tải uv như máy mới.
 * Trình duyệt chạy bằng Python của engine/.venv trong kho (uv sync, có Playwright); xem tools/features-e2e.py.
 * In bảng kết quả; ghi Markdown vào --report và $GITHUB_STEP_SUMMARY nếu có. Mã thoát 1 khi có bước trượt.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPackage } from './package.mjs';
import { readZip } from './lib/zip.mjs';
import { runPs } from './lib/ps.mjs';
import { makePs, setTask, readTask, removeTask, taskName } from './lib/alarm-task.mjs';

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

// Các hàm dưới đây cũng được tools/install-cases-e2e.mjs dùng lại (tình huống khó trên máy thật)
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exists = (...p) => fs.existsSync(path.join(...p));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);
export const tail = (s, n = 6) => String(s || '').trim().split(/\r?\n/).filter((l) => !/ExperimentalWarning|--trace-warnings/.test(l)).slice(-n).join(' ⏎ ');
export const readText = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };

/** Chạy tệp .cmd bằng cmd.exe như khi nhấp đúp (đường dẫn trong ngoặc kép, tham số giữ nguyên). */
export function runCmd(file, args = [], opts = {}) {
  const line = `"${[`"${file}"`, ...args.map((a) => (/[\s&()^|<>"]/.test(a) ? `"${a}"` : a))].join(' ')}"`;
  return spawnSync('cmd.exe', ['/d', '/s', '/c', line], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true, timeout: 20 * 60000, ...opts });
}

/** powershell.exe qua tools/lib/ps.mjs (bỏ PSModulePath ở một chỗ). Xuất cho tools/install-cases-e2e.mjs. */
export function powershell(script, opts = {}) {
  return runPs(script, { timeout: 120000, ...opts });
}

/** data/content.js → số buổi học (đọc khối JSON sau "window.TA_CONTENT ="). */
function contentSessions(file) {
  const t = fs.readFileSync(file, 'utf8');
  const i = t.indexOf('=', t.indexOf('window.TA_CONTENT'));
  const j = t.lastIndexOf(';');
  return JSON.parse(t.slice(i + 1, j)).sessions.length;
}

export function listRel(dir, base = dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...listRel(p, base));
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

/** Bỏ thư mục chứa tệp chạy (vd. node.exe, uv.exe) khỏi PATH: giả lập máy chưa cài chương trình đó. */
export function withoutOnPath(env, exe) {
  const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'PATH';
  return { ...env, [key]: String(env[key] || '').split(path.delimiter).filter((d) => d && !fs.existsSync(path.join(d, exe))).join(path.delimiter) };
}

/**
 * Bảng kết quả. step(name, fn, { known, knownMatch }): known là mô tả một lỗi đã biết (chưa sửa); bước đó trượt thì ghi "lỗi đã biết"
 * (có knownMatch thì chỉ khi thông báo lỗi khớp mẫu đó, lỗi khác vẫn là trượt),
 * không làm cả lượt trượt; bước đó đạt thì ghi rõ là có vẻ đã sửa, để bỏ khỏi danh sách lỗi đã biết.
 */
export class Report {
  constructor({ title = 'Kiểm thử cài đặt Nhịp' } = {}) { this.rows = []; this.t0 = Date.now(); this.title = title; }
  async step(name, fn, { fatal = false, known = '', knownMatch = null } = {}) {
    const t = Date.now();
    let status = 'dat', detail = '';
    try {
      const r = await fn();
      if (r && typeof r === 'object' && r.skip) { status = 'bo-qua'; detail = r.skip; } else detail = r || '';
      if (known && status === 'dat') detail = `có vẻ đã sửa lỗi đã biết (bỏ khỏi danh sách): ${detail}`;
    } catch (e) {
      const isKnown = Boolean(known) && (!knownMatch || knownMatch.test(e.message));
      status = isKnown ? 'da-biet' : 'truot';
      detail = isKnown ? `${known}. Lần này: ${e.message}` : e.message;
    }
    const row = { name, status, detail: String(detail).replace(/\s+/g, ' ').trim(), s: ((Date.now() - t) / 1000).toFixed(1) };
    this.rows.push(row);
    console.log(`${{ dat: '✔', truot: '✖', 'bo-qua': '•', 'da-biet': '▲' }[status]} ${name} (${row.s} s) ${row.detail}`);
    if (status === 'truot' && fatal) throw new Error(`dừng: ${name} trượt`);
    return status === 'dat';
  }
  get ok() { return this.rows.every((r) => r.status !== 'truot'); }
  markdown(meta) {
    const icon = { dat: '✅ đạt', truot: '❌ trượt', 'bo-qua': '➖ bỏ qua', 'da-biet': '⚠️ lỗi đã biết' };
    const esc = (s) => s.replace(/\|/g, '\\|');
    const n = (st) => this.rows.filter((r) => r.status === st).length;
    return [`### ${this.title} trên ${OS_NAME} (${meta})`, '',
      `${n('dat')} đạt · ${n('truot')} trượt · ${n('da-biet') ? `${n('da-biet')} lỗi đã biết · ` : ''}${n('bo-qua')} bỏ qua · ${Math.round((Date.now() - this.t0) / 1000)} giây`, '',
      '| Bước | Kết quả | Chi tiết | Giây |', '| --- | --- | --- | --- |',
      ...this.rows.map((r) => `| ${r.name} | ${icon[r.status]} | ${esc(r.detail)} | ${r.s} |`), ''].join('\n');
  }
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const ci = !!a.ci;
  if (ci && process.env.CI !== 'true') {
    console.error('--ci chỉ chạy trên máy dùng một lần (biến CI=true, như GitHub Actions): nó cài vào thư mục thật, tạo và xoá lối tắt, mục Ứng dụng, ứng dụng macOS thật.');
    return 2;
  }
  const work = path.resolve(a.work || path.join(ROOT, '.tmp', 'install-e2e'));
  fs.rmSync(work, { recursive: true, force: true });
  const results = path.join(work, 'ket-qua');
  fs.mkdirSync(results, { recursive: true });
  const py = a.python || path.join(ROOT, 'engine', '.venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');

  // Môi trường của trình cài, trình gỡ: chế độ an toàn dùng %LOCALAPPDATA% giả, thư mục lối tắt giả, hộp thoại tự trả lời
  const env = { ...process.env };
  if (!ci) {
    env.LOCALAPPDATA = path.join(work, 'localappdata');
    env.NHIP_LNK_DIRS = path.join(work, 'loi-tat');
    env.NHIP_MAC_APPS = path.join(work, 'Applications');
    fs.mkdirSync(env.NHIP_LNK_DIRS, { recursive: true });
  }
  const install = await import(pathToFileURL(path.join(ROOT, 'tools', 'install.mjs')).href);
  const launch = await import(pathToFileURL(path.join(ROOT, 'tools', 'launch.mjs')).href);
  const target = ci ? install.defaultTarget(env) : path.join(work, 'Nhip');
  const legacy = install.legacyGraderDir(env);
  const appsDir = install.macAppsDir(env);
  const rep = new Report();
  let goi = '';
  let lnkDirs = [];
  let base = '';

  const installerArgs = (extra = []) => [...extra, '--no-open', ...(ci ? [] : ['--target', target, '--no-shortcuts'])];
  const runInstaller = (extra = []) => {
    let r;
    if (isWin) r = runCmd(path.join(goi, 'Cai-dat-Nhip.cmd'), installerArgs(extra), { input: '', env, cwd: goi });
    else if (isMac) r = spawnSync('/bin/bash', [path.join(goi, 'Cai-dat-Nhip.command'), ...installerArgs(extra)], { encoding: 'utf8', env, input: '', timeout: 15 * 60000 });
    else r = spawnSync(process.execPath, [path.join(goi, 'tools', 'install.mjs'), ...installerArgs(extra)], { encoding: 'utf8', env, input: '', timeout: 300000 });
    return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
  };
  const token = () => readText(path.join(target, 'du-lieu', '.token'));
  const appPath = (i) => path.join(appsDir, install.MAC_APPS[i].name);

  // Lịch báo thức thật (chỉ Windows): đặt trước khi gỡ, kiểm không còn sau khi gỡ
  const alarmPs = makePs();
  const alarmProfile = path.join(os.tmpdir(), 'nhip-bao-thuc-e2e000zz'); // đúng dạng nhip-bao-thuc-<8 ký tự>
  async function placeAlarm() {
    if (!isWin) return '';
    const r = await setTask({ root: target, node: path.join(target, 'runtime', 'node.exe'), cfg: { on: true, times: ['03:17'], days: [0, 1, 2, 3, 4, 5, 6] }, ps: alarmPs });
    if (!r.ok || !(await readTask({ root: target, ps: alarmPs })).exists) throw new Error(`không đặt được lịch báo thức thật: ${r.error}`);
    fs.mkdirSync(alarmProfile, { recursive: true });
    fs.writeFileSync(path.join(alarmProfile, 'Preferences'), '{}');
    return r.name;
  }
  async function alarmProblems() {
    if (!isWin) return [];
    const out = [];
    if ((await readTask({ root: target, ps: alarmPs })).exists) out.push(`còn lịch báo thức "${taskName(target)}" trong Windows`);
    if (fs.existsSync(alarmProfile)) out.push('còn hồ sơ trình duyệt của báo thức trong %TEMP%');
    return out;
  }

  /** Mở Nhịp như người dùng: Windows CI bằng lối tắt, macOS CI bằng ứng dụng (open), còn lại chạy trình mở. Trả base URL. */
  async function startNhip({ via = 'bieu-tuong', idle = null } = {}) {
    fs.mkdirSync(path.join(target, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(target, 'du-lieu', '.khong-mo-trinh-duyet'), 'kiểm thử cài đặt: trình mở không mở trình duyệt thật\n');
    if (via === 'bieu-tuong' && ci && isWin) {
      const r = powershell('Start-Process -FilePath $env:NHIP_LNK_FILE', { env: { ...process.env, NHIP_LNK_FILE: path.join(lnkDirs[0], LNK) } });
      if (r.status !== 0) throw new Error(`không mở được lối tắt: ${tail(r.stderr)}`);
    } else if (via === 'bieu-tuong' && ci && isMac) {
      const r = spawnSync('open', [appPath(0)], { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`open ${appPath(0)}: ${tail(r.stderr)}`);
    } else {
      const r = spawnSync(install.nodeFor(target) === 'node' ? process.execPath : install.nodeFor(target),
        [path.join(target, 'tools', 'launch.mjs'), '--khong-mo', ...(idle ? ['--tu-tat', String(idle)] : [])], { cwd: target, encoding: 'utf8', timeout: 90000, env });
      if (r.status !== 0) throw new Error(`trình mở lỗi (mã ${r.status}): ${tail(`${r.stdout}${r.stderr}`)}`);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const port = Number(readText(path.join(target, 'du-lieu', '.cong')));
      if (port && await launch.probe(port, token()) === 'nhip') { base = `http://127.0.0.1:${port}`; return base; }
      await sleep(400);
    }
    throw new Error(`Nhịp không trả lời sau 60 giây; nhật ký: ${tail(readText(path.join(target, 'du-lieu', 'nhat-ky', 'may-chu.log')), 8)}`);
  }

  async function stopNhip() {
    const st = await install.stopRunning(target);
    if (st !== 'da-tat' && st !== 'khong-chay') throw new Error(`lệnh tắt: ${st}`);
    return st;
  }

  async function isUp() {
    const port = Number(readText(path.join(target, 'du-lieu', '.cong'))) || Number(new URL(base || 'http://x:5180').port);
    return port ? (await launch.probe(port, token())) === 'nhip' : false;
  }

  function features(phase, extra = []) {
    const out = path.join(results, `tinh-nang-${phase}.json`);
    const r = spawnSync(py, [path.join(ROOT, 'tools', 'features-e2e.py'), '--url', base, '--json', out, ...extra],
      { encoding: 'utf8', timeout: 20 * 60000, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
    // Nhật ký máy chủ (kể cả lỗi của bộ máy Nói & Viết) vào kết quả: đọc lại được trên CI sau khi thư mục cài đã gỡ
    try { fs.copyFileSync(path.join(target, 'du-lieu', 'nhat-ky', 'may-chu.log'), path.join(results, `may-chu-${phase}.log`)); } catch { /* chưa có */ }
    if (!fs.existsSync(out)) throw new Error(`features-e2e.py không chạy được (mã ${r.status}): ${tail(r.stderr || r.stdout, 8)}`);
    const j = JSON.parse(fs.readFileSync(out, 'utf8'));
    const bad = j.buoc.filter((s) => !s.ok);
    const okN = j.buoc.length - bad.length;
    if (bad.length) throw new Error(`${okN}/${j.buoc.length} bước đạt; trượt: ${bad.map((s) => `${s.buoc}: ${s.chi_tiet} ${s.loi.join(' ; ')}`.trim()).join(' || ').slice(0, 1500)}`);
    return `${okN}/${j.buoc.length} bước đạt (${j.buoc.map((s) => s.buoc).join(', ')})${j.so_trang ? ` · ${j.so_trang} trang` : ''} · ${j.trinh_duyet} · ${j.giay} s`;
  }

  /** Gỡ như người dùng. keep: giữ dữ liệu học (true) hay gỡ sạch, dữ liệu vào Thùng rác (false). */
  function runUninstaller(keep) {
    const auto = { ...env, NHIP_DIALOG_AUTO: keep ? '0' : '1' };
    let r, how;
    if (isWin && ci) {
      // Đúng lệnh mà Cài đặt → Ứng dụng → Nhịp TOEIC → Gỡ cài đặt chạy (UninstallString), hộp thoại tự trả lời
      const entry = install.readAppEntry();
      if (!entry || !entry.UninstallString) throw new Error('không thấy mục Nhịp TOEIC trong Cài đặt → Ứng dụng');
      const file = entry.UninstallString.replace(/^"|"$/g, '');
      r = runCmd(file, [], { env: auto, cwd: os.tmpdir(), input: '' });
      how = 'Cài đặt → Ứng dụng → Gỡ cài đặt';
    } else if (isWin) {
      r = runCmd(path.join(target, 'Go-cai-dat-Nhip.cmd'), [], { env: auto, cwd: os.tmpdir(), input: '' });
      how = 'Go-cai-dat-Nhip.cmd';
    } else if (isMac && ci) {
      // Đúng tệp chạy của ứng dụng "Gỡ cài đặt Nhịp TOEIC" (open không truyền được biến môi trường tự trả lời)
      r = spawnSync(path.join(appPath(1), 'Contents', 'MacOS', install.MAC_APPS[1].exec), [], { encoding: 'utf8', env: auto, cwd: os.tmpdir(), timeout: 300000 });
      how = 'ứng dụng "Gỡ cài đặt Nhịp TOEIC"';
    } else if (!keep && !isMac) {
      // Linux: chưa chắc có Thùng rác (gio): gỡ sạch vĩnh viễn trong thư mục thử
      r = spawnSync(process.execPath, [path.join(target, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--yes', '--xoa-du-lieu'], { encoding: 'utf8', env, cwd: os.tmpdir() });
      how = 'install.mjs --uninstall --xoa-du-lieu';
    } else {
      r = spawnSync(process.execPath, [path.join(target, 'tools', 'install.mjs'), '--target', target, '--uninstall', '--hoi'], { encoding: 'utf8', env: auto, cwd: os.tmpdir() });
      how = 'install.mjs --uninstall --hoi';
    }
    return { out: `${r.stdout || ''}${r.stderr || ''}`, code: r.status, how };
  }

  console.log(`Kiểm thử cài đặt Nhịp trên ${OS_NAME} ${os.release()} · Node ${process.version} · ${ci ? 'chế độ CI (thư mục thật)' : 'chế độ an toàn'}`);
  console.log(`  thư mục cài: ${target}\n  thư mục làm việc: ${work}`);
  try {
    // 1. Đóng gói
    let zip = '';
    await rep.step('Đóng gói', () => {
      const r = buildPackage({ root: ROOT, out: path.join(work, 'dist'), withRuntime: isWin, os: isMac ? 'macos' : 'windows', log: () => {} });
      zip = r.zip;
      return `${path.basename(r.zip)} · ${r.entries} tệp · ${(r.bytes / 1048576).toFixed(1)} MB`;
    }, { fatal: true });

    // 2. Giải nén bằng công cụ của hệ điều hành
    const countFiles = (d) => listRel(d).length;
    const unzip = async (file, dest) => {
      if (isWin) {
        // Như người dùng: chuột phải → Extract All dùng bộ giải nén của Explorer (zipfldr, qua Shell.Application). CopyHere có
        // thể trả về trước khi chép xong: chờ tới khi số tệp đứng yên. Không dùng được (máy không có giao diện) thì dùng tar.
        fs.mkdirSync(dest, { recursive: true });
        const r = powershell("$sh = New-Object -ComObject Shell.Application; $s = $sh.NameSpace($env:Z); $d = $sh.NameSpace($env:D); if (-not $s -or -not $d) { throw 'khong mo duoc' }; $d.CopyHere($s.Items(), 4 + 16 + 512 + 1024)", { env: { ...process.env, Z: file, D: dest } });
        let last = -1, stable = 0;
        for (let i = 0; i < 240 && stable < 6; i++) { await sleep(500); const n = countFiles(dest); stable = n === last && n > 0 ? stable + 1 : 0; last = n; if (i >= 40 && n === 0) break; }
        if (r.status === 0 && last > 0) return 'Explorer (Extract All)';
        const t = spawnSync('tar', ['-xf', file, '-C', dest], { encoding: 'utf8' });
        if (t.status !== 0) throw new Error(`Explorer: ${tail(r.stderr)}; tar: ${tail(t.stderr)}`);
        return `tar (Explorer không dùng được trên máy này: ${tail(r.stderr, 2) || 'không chép ra tệp nào'})`;
      }
      if (isMac) {
        const r = spawnSync('ditto', ['-x', '-k', file, dest], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`ditto: ${tail(r.stderr)}`);
        return 'ditto';
      }
      for (const [n, b] of readZip(fs.readFileSync(file))) {
        const p = path.join(dest, ...n.split('/'));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, b);
      }
      return 'tools/lib/zip.mjs';
    };
    await rep.step('Giải nén', async () => {
      const tool = await unzip(zip, path.join(work, 'giai-nen'));
      goi = path.join(work, 'giai-nen', 'Nhip');
      const need = ['index.html', 'tools/install.mjs', 'tools/launch.mjs', 'tools/lib/dialog.mjs', 'PHIEN-BAN.txt',
        ...(isMac ? ['Cai-dat-Nhip.command', 'Cai-dat-Noi-Viet.command', 'Go-cai-dat-Nhip.command', 'tools/mac/cai-dat.sh', 'tools/mac/cai-noi-viet.sh']
          : ['Cai-dat-Nhip.cmd', 'Go-cai-dat-Nhip.cmd', 'Nhip.cmd', 'Cai-dat-Noi-Viet.cmd', ...(isWin ? ['runtime/node.exe'] : [])])];
      const miss = need.filter((f) => !exists(goi, f));
      let note = '';
      if (isWin) {
        // Chẩn đoán (không làm bước trượt): Expand-Archive của PowerShell có giải nén đủ gói không, lỗi gì
        const alt = path.join(work, 'giai-nen-expand-archive');
        const e = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; $ErrorActionPreference = 'Continue'; $ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath $env:Z -DestinationPath $env:D -Force 2>&1 | ForEach-Object { 'LOI: ' + $_ }", { env: { ...process.env, Z: zip, D: alt } });
        const n = countFiles(alt), want = countFiles(path.join(work, 'giai-nen'));
        note = n === want ? '; Expand-Archive cũng đủ tệp' : `; Expand-Archive chỉ ra ${n}/${want} tệp: ${tail(e.stdout || e.stderr, 6) || 'không báo lỗi'}`;
        fs.writeFileSync(path.join(results, 'expand-archive.txt'), `${e.stdout || ''}\n${e.stderr || ''}`);
      }
      if (miss.length) throw new Error(`gói thiếu ${miss.join(', ')}`);
      if (isMac) {
        const noExec = ['Cai-dat-Nhip.command', 'Cai-dat-Noi-Viet.command', 'Go-cai-dat-Nhip.command', 'tools/mac/cai-dat.sh'].filter((f) => !(fs.statSync(path.join(goi, f)).mode & 0o111));
        if (noExec.length) throw new Error(`mất quyền thực thi sau khi giải nén: ${noExec.join(', ')}`);
      }
      return `${tool}: ${listRel(goi).length} tệp${isMac ? '; tệp .command giữ quyền thực thi' : ''}${note}`;
    }, { fatal: true });

    // 3. Dữ liệu TOEIC Grader cũ giả (chuyển một chiều sang du-lieu/noi-viet khi cài, ADR-006 Q9)
    await rep.step('Dữ liệu Grader cũ', async () => {
      fs.mkdirSync(path.join(legacy, 'recordings'), { recursive: true });
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(path.join(legacy, 'toeic.sqlite3'));
      db.exec("CREATE TABLE IF NOT EXISTS kiem_thu_cai_dat (ghi_chu TEXT); INSERT INTO kiem_thu_cai_dat VALUES ('du lieu Grader cu gia lap')");
      db.close();
      fs.writeFileSync(path.join(legacy, 'recordings', 'a.wav'), 'RIFF');
      return `tạo ${legacy}`;
    });

    // 4. Cài như người dùng (Windows: Cai-dat-Nhip.cmd; macOS: bash Cai-dat-Nhip.command, tự tải Node.js)
    await rep.step('Cài đặt', () => {
      if (exists(target, 'index.html')) throw new Error(`đã có Nhịp ở ${target} trước khi cài (máy không sạch)`);
      const r = runInstaller();
      fs.writeFileSync(path.join(results, 'cai-dat.txt'), r.out);
      if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`trình cài không báo "Xong." (mã ${r.code}): ${tail(r.out, 8)}`);
      const need = ['index.html', 'tools/server.mjs', 'tools/launch.mjs', 'tools/install.mjs', 'tools/lib/dialog.mjs', 'data/content.js', 'data/tu-dien-loi.js', 'engine/pyproject.toml',
        install.MARKER, 'du-lieu/noi-viet/toeic.sqlite3', ...(isWin ? ['Go-cai-dat-Nhip.cmd', 'runtime/node.exe'] : []), ...(isMac ? ['Go-cai-dat-Nhip.command', 'runtime/node'] : [])];
      const miss = need.filter((f) => !exists(target, f));
      if (miss.length) throw new Error(`thiếu sau khi cài: ${miss.join(', ')}`);
      if (!/dữ liệu Nói & Viết cũ/.test(r.out)) throw new Error('trình cài không báo chuyển dữ liệu Grader cũ');
      if (!exists(legacy, 'toeic.sqlite3')) throw new Error('bản gốc dữ liệu Grader cũ bị mất');
      const nodeDl = (r.out.match(/Đã tải (node-v[\d.]+-darwin-\w+)\S* \(mã SHA-256 khớp\)/) || [])[1];
      if (isMac && !nodeDl) throw new Error(`trình cài macOS không báo tải Node.js: ${tail(r.out, 6)}`);
      return `${listRel(target).length} tệp ở ${target}${nodeDl ? `; tự tải ${nodeDl} (SHA-256 khớp)` : ''}; chuyển dữ liệu Grader cũ, giữ bản gốc`;
    }, { fatal: true });

    // 5. Biểu tượng: Windows lối tắt + mục Ứng dụng; macOS ứng dụng trong ~/Applications
    await rep.step('Biểu tượng mở, gỡ', () => {
      if (!ci) return { skip: 'chế độ an toàn: --no-shortcuts (không đụng Desktop, Start Menu, ~/Applications thật)' };
      if (isWin) {
        const r = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; [Console]::Out.Write([Environment]::GetFolderPath('Desktop') + '|' + [Environment]::GetFolderPath('Programs'))");
        lnkDirs = String(r.stdout).trim().split('|').filter(Boolean);
        for (const d of lnkDirs) {
          const f = path.join(d, LNK);
          if (!fs.existsSync(f)) throw new Error(`không thấy ${f}`);
          const [tgt, args, icon, show, wd] = install.readShortcut(f);
          if (path.resolve(tgt).toLowerCase() !== path.join(target, 'runtime', 'node.exe').toLowerCase()) throw new Error(`lối tắt chạy ${tgt}, không phải runtime\\node.exe của bản cài`);
          if (!args.toLowerCase().includes(path.join(target, 'tools', 'launch.mjs').toLowerCase())) throw new Error(`lối tắt không chạy tools\\launch.mjs: ${args}`);
          if (!/nhip\.ico/i.test(icon) || show !== '7' || path.resolve(wd).toLowerCase() !== path.resolve(target).toLowerCase()) throw new Error(`lối tắt sai biểu tượng/kiểu cửa sổ/thư mục: ${icon} ${show} ${wd}`);
        }
        const e = install.readAppEntry();
        if (!e || e.DisplayName !== 'Nhịp TOEIC' || path.resolve(e.InstallLocation).toLowerCase() !== path.resolve(target).toLowerCase() || !/Go-cai-dat-Nhip\.cmd"$/i.test(e.UninstallString)) throw new Error(`mục Ứng dụng sai: ${JSON.stringify(e)}`);
        return `lối tắt Desktop + Start Menu → node.exe tools\\launch.mjs; Cài đặt → Ứng dụng → "${e.DisplayName}" ${e.DisplayVersion}`;
      }
      if (isMac) {
        for (const [i, a2] of install.MAC_APPS.entries()) {
          const app = appPath(i);
          if (!install.isOurMacApp(app)) throw new Error(`không thấy ${app}`);
          const exe = path.join(app, 'Contents', 'MacOS', a2.exec);
          if (!(fs.statSync(exe).mode & 0o111)) throw new Error(`${exe} không chạy được`);
          if (!exists(app, 'Contents', 'Resources', 'nhip.icns')) throw new Error('thiếu biểu tượng nhip.icns');
          if (!readText(path.join(app, 'Contents', 'Info.plist')).includes(target)) throw new Error('ứng dụng không trỏ vào thư mục cài');
        }
        return install.MAC_APPS.map((x) => x.name).join(' · ');
      }
      return { skip: 'Linux: không có biểu tượng' };
    });

    // 6. Bài học: chép bài mẫu của gói vào content/sessions/ rồi dựng data/content.js bằng công cụ của bản cài
    await rep.step('Thêm bài học', () => {
      const src = path.join(target, 'content', 'examples');
      for (const d of fs.readdirSync(src, { withFileTypes: true })) {
        if (d.isDirectory()) fs.cpSync(path.join(src, d.name), path.join(target, 'content', 'sessions', d.name), { recursive: true });
      }
      const node = install.nodeFor(target) === 'node' ? process.execPath : install.nodeFor(target);
      const r = spawnSync(node, [path.join(target, 'tools', 'content.mjs'), 'build'], { cwd: target, encoding: 'utf8', timeout: 120000 });
      if (r.status !== 0) throw new Error(`build lỗi: ${tail(r.stdout + r.stderr)}`);
      const n = contentSessions(path.join(target, 'data', 'content.js'));
      if (n < 5) throw new Error(`data/content.js chỉ có ${n} buổi`);
      return `${n} buổi mẫu (Part 1–7, chép chính tả, thi thử)`;
    }, { fatal: true });

    // 7. Mở Nhịp bằng biểu tượng (máy chủ chạy ẩn, trình mở thoát ngay)
    await rep.step('Mở bằng biểu tượng', async () => {
      const t0 = Date.now();
      await startNhip();
      const how = ci && isWin ? 'lối tắt Desktop' : ci && isMac ? `open "${install.MAC_APPS[0].name}"` : 'node tools/launch.mjs';
      return `${how} → ${base} sau ${((Date.now() - t0) / 1000).toFixed(1)} s (máy chủ ẩn, có --tu-tat)`;
    }, { fatal: true });

    // 8. Kiểm thử tính năng qua trình duyệt
    await rep.step('Tính năng (trình duyệt)', () => features('dau'));
    await rep.step('SQLite du-lieu/nhip.db', () => {
      const f = path.join(target, 'du-lieu', 'nhip.db');
      if (!fs.existsSync(f)) throw new Error('chưa có du-lieu/nhip.db');
      const size = [f, `${f}-wal`].reduce((n, p) => n + (fs.existsSync(p) ? fs.statSync(p).size : 0), 0);
      if (size < 16384) throw new Error(`du-lieu/nhip.db quá nhỏ (${size} byte): dữ liệu học chưa được ghi?`);
      return `nhip.db + WAL ${Math.round(size / 1024)} KB`;
    });

    // 9. Lệnh tắt, mở lại (dữ liệu còn), tự tắt khi đóng trình duyệt
    await rep.step('Tắt, mở lại, tự tắt', async () => {
      const st = await stopNhip();
      if (st !== 'da-tat') throw new Error(`lệnh tắt không tắt được Nhịp (${st})`);
      if (await isUp()) throw new Error('máy chủ vẫn chạy sau lệnh tắt');
      await startNhip({ via: 'truc-tiep', idle: 10 });
      const f = features('sau-khoi-dong-lai', ['--giai-doan', 'sau-khoi-dong-lai']);
      const t0 = Date.now();
      while (Date.now() - t0 < 60000 && await isUp()) await sleep(1000);
      if (await isUp()) throw new Error('đóng trình duyệt 60 giây rồi mà máy chủ vẫn chạy (--tu-tat 10)');
      if (exists(target, 'du-lieu', '.cong')) throw new Error('máy chủ tắt nhưng còn du-lieu/.cong');
      return `lệnh tắt ✓; mở lại: ${f.split(' · ')[0]}; đóng trình duyệt thì tự tắt sau ${Math.round((Date.now() - t0) / 1000)} s`;
    });

    // 10. Nói & Viết
    await rep.step('Cài Nói & Viết', () => {
      if (!a['noi-viet']) return { skip: 'không có --noi-viet' };
      let r;
      if (isWin) {
        r = runCmd(path.join(target, 'Cai-dat-Noi-Viet.cmd'), ['--yes'], { env: a['uv-tu-cai'] ? withoutOnPath(env, 'uv.exe') : env, cwd: target });
      } else if (isMac) {
        r = spawnSync('/bin/bash', [path.join(target, 'Cai-dat-Noi-Viet.command')], { encoding: 'utf8', env: a['uv-tu-cai'] ? withoutOnPath(env, 'uv') : env, timeout: 20 * 60000 });
      } else {
        r = spawnSync('uv', ['sync', '--locked', '--no-dev', '--extra', 'youtube'], { cwd: path.join(target, 'engine'), encoding: 'utf8', timeout: 20 * 60000 });
      }
      fs.writeFileSync(path.join(results, 'cai-noi-viet.txt'), `${r.stdout || ''}${r.stderr || ''}`);
      const pyx = path.join(target, 'engine', '.venv', isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');
      if (r.status !== 0 || !fs.existsSync(pyx)) throw new Error(`cài chưa xong (mã ${r.status}): ${tail(`${r.stdout}${r.stderr}`, 8)}`);
      // P6.1: trình cài cài sẵn trình tải YouTube (yt-dlp + deno chạy phần JavaScript của YouTube)
      const yt = spawnSync(pyx, ['-c', 'from toeic_grader.exams.importer import youtube_status as s; x = s(); print(x.available, x.yt_dlp_version, bool(x.js_runtime), x.message or "")'], { encoding: 'utf8', timeout: 120000 });
      const ytOut = String(yt.stdout || '').trim();
      if (yt.status !== 0 || !ytOut.startsWith('True ')) throw new Error(`trình tải YouTube chưa dùng được: ${tail(`${yt.stdout}${yt.stderr}`, 6)}`);
      return `${isWin ? 'Cai-dat-Noi-Viet.cmd --yes' : isMac ? 'bash Cai-dat-Noi-Viet.command' : 'uv sync --locked --no-dev --extra youtube'}${a['uv-tu-cai'] ? ' (tự tải uv)' : ''}; yt-dlp ${ytOut.split(' ')[1]} + deno ✓`;
    });
    await rep.step('Nói & Viết (trình duyệt)', async () => {
      if (!a['noi-viet']) return { skip: 'không có --noi-viet' };
      await startNhip();
      return features('noi-viet', ['--chi-noi-viet']);
    });

    // 11. Cập nhật khi Nhịp đang mở: trình cài tự tắt Nhịp (máy chủ ẩn, không cửa sổ để đóng), cập nhật, dữ liệu còn
    await rep.step('Cập nhật khi đang mở', async () => {
      if (!(await isUp())) await startNhip();
      fs.writeFileSync(path.join(target, 'index.html'), '<!-- bản cũ -->');
      const r = runInstaller();
      fs.writeFileSync(path.join(results, 'cap-nhat-khi-mo.txt'), r.out);
      if (r.code !== 0 || !/Đã tắt Nhịp đang mở/.test(r.out) || !/Cập nhật/.test(r.out)) throw new Error(`trình cài không tự tắt rồi cập nhật (mã ${r.code}): ${tail(r.out)}`);
      if (fs.readFileSync(path.join(target, 'index.html'), 'utf8').includes('bản cũ')) throw new Error('index.html không được thay bản mới');
      if (await isUp()) throw new Error('Nhịp vẫn chạy bản cũ sau khi cập nhật');
      await startNhip();
      const f = features('sau-cap-nhat-khi-mo', ['--giai-doan', 'sau-khoi-dong-lai']);
      return `tự tắt Nhịp, cập nhật, mở lại: ${f.split(' · ')[0]}`;
    });

    // 12. Cập nhật khi đã tắt: dữ liệu học (từng byte), bài học, bộ máy Nói & Viết giữ nguyên
    await rep.step('Cập nhật (giữ dữ liệu)', async () => {
      await stopNhip();
      const db = path.join(target, 'du-lieu', 'nhip.db');
      const dbHash = sha(db);
      const sessions = fs.readdirSync(path.join(target, 'content', 'sessions')).length;
      const r = runInstaller();
      fs.writeFileSync(path.join(results, 'cap-nhat.txt'), r.out);
      if (!/Cập nhật/.test(r.out) || !/giữ nguyên/.test(r.out)) throw new Error(`trình cài không báo cập nhật, giữ dữ liệu: ${tail(r.out)}`);
      if (sha(db) !== dbHash) throw new Error('du-lieu/nhip.db bị thay đổi');
      if (fs.readdirSync(path.join(target, 'content', 'sessions')).length !== sessions) throw new Error('content/sessions/ bị thay đổi');
      const n = contentSessions(path.join(target, 'data', 'content.js'));
      if (n < 5) throw new Error(`data/content.js sau cập nhật chỉ có ${n} buổi`);
      if (a['noi-viet'] && !exists(target, 'engine', '.venv')) throw new Error('mất engine/.venv sau cập nhật');
      return `nhip.db giữ nguyên từng byte, ${n} buổi${a['noi-viet'] ? ', giữ bộ máy Nói & Viết' : ''}`;
    });

    // 13. Gỡ, giữ dữ liệu học, khi Nhịp đang mở (trình gỡ tự tắt)
    await rep.step('Gỡ, giữ dữ liệu học', async () => {
      await startNhip();
      const alarm = await placeAlarm();
      const r = runUninstaller(true);
      fs.writeFileSync(path.join(results, 'go-cai-dat.txt'), r.out);
      if (!/Đã gỡ Nhịp/.test(r.out)) throw new Error(`${r.how}: không thấy "Đã gỡ Nhịp" (mã ${r.code}): ${tail(r.out, 8)}`);
      await sleep(isWin ? 2500 : 300);
      const left = listRel(target);
      const kept = (f) => f === install.MARKER || install.USER_DATA.some((d) => f === d || f.startsWith(`${d}/`));
      const problems = [...await alarmProblems()];
      if (await isUp()) problems.push('Nhịp vẫn chạy');
      const appLeft = left.filter((f) => !kept(f));
      if (appLeft.length) problems.push(`còn ${appLeft.length} tệp ứng dụng: ${appLeft.slice(0, 6).join(', ')}`);
      if (!exists(target, 'du-lieu', 'nhip.db')) problems.push('mất du-lieu/nhip.db');
      if (!exists(target, 'du-lieu', 'noi-viet', 'toeic.sqlite3')) problems.push('mất du-lieu/noi-viet');
      if (!fs.existsSync(path.join(target, 'content', 'sessions')) || !fs.readdirSync(path.join(target, 'content', 'sessions')).length) problems.push('mất content/sessions/');
      for (const d of lnkDirs) if (fs.existsSync(path.join(d, LNK))) problems.push(`còn lối tắt ${path.join(d, LNK)}`);
      if (isWin && ci && install.readAppEntry()) problems.push('còn mục trong Cài đặt → Ứng dụng');
      if (isMac && ci) for (const i of [0, 1]) if (fs.existsSync(appPath(i))) problems.push(`còn ${appPath(i)}`);
      if (isWin) for (const f of ['nhip-go-cai-dat', 'Go-cai-dat-Nhip-tam.cmd', 'nhip-go-cai-dat-node.exe']) if (fs.existsSync(path.join(os.tmpdir(), f))) problems.push(`còn %TEMP%\\${f}`);
      if (problems.length) throw new Error(problems.join('; '));
      return `${r.how}, chọn "giữ dữ liệu học": tự tắt Nhịp${alarm ? `, gỡ lịch báo thức "${alarm}"` : ''}; còn lại ${left.length} tệp, đều là dữ liệu học (+ dấu nhận bản cài)`;
    });

    // 14. Cài lại trên dữ liệu cũ: thấy lại dữ liệu học
    await rep.step('Cài lại (thấy dữ liệu cũ)', async () => {
      const r = runInstaller();
      if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`cài lại lỗi: ${tail(r.out)}`);
      await startNhip();
      const f = features('sau-cai-lai', ['--giai-doan', 'sau-khoi-dong-lai']);
      await stopNhip();
      return f.split(' · ')[0];
    });

    // 15. Gỡ sạch: dữ liệu học vào Thùng rác (khôi phục được), không còn gì của Nhịp
    await rep.step('Gỡ sạch (Thùng rác)', async () => {
      const alarm = await placeAlarm();
      const r = runUninstaller(false);
      fs.writeFileSync(path.join(results, 'go-sach.txt'), r.out);
      if (!/Đã gỡ Nhịp/.test(r.out)) throw new Error(`${r.how}: gỡ sạch lỗi (mã ${r.code}): ${tail(r.out, 8)}`);
      await sleep(isWin ? 2000 : 300);
      const problems = [...await alarmProblems()];
      if (fs.existsSync(target)) problems.push(`thư mục cài vẫn còn: ${listRel(target).slice(0, 6).join(', ') || '(rỗng)'}`);
      for (const d of lnkDirs) if (fs.existsSync(path.join(d, LNK))) problems.push(`còn lối tắt ${path.join(d, LNK)}`);
      if (isWin && ci && install.readAppEntry()) problems.push('còn mục trong Cài đặt → Ứng dụng');
      if (isMac && ci) for (const i of [0, 1]) if (fs.existsSync(appPath(i))) problems.push(`còn ${appPath(i)}`);
      if (!exists(legacy, 'toeic.sqlite3')) problems.push('dữ liệu TOEIC Grader gốc bị xoá');
      const trashed = (r.out.match(/mục "([^"]+)"/) || [])[1] || '';
      let inBin = '';
      if (trashed && isWin) {
        const q = powershell("[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false; (New-Object -ComObject Shell.Application).Namespace(10).Items() | ForEach-Object { $_.Name }");
        inBin = String(q.stdout).split(/\r?\n/).some((n) => n.trim() === trashed) ? 'có trong Recycle Bin' : 'KHÔNG thấy trong Recycle Bin';
        if (!/^có/.test(inBin)) problems.push(`dữ liệu học không có trong Thùng rác: "${trashed}"`);
      } else if (trashed && isMac) {
        try { inBin = fs.readdirSync(path.join(os.homedir(), '.Trash')).includes(trashed) ? 'có trong Thùng rác' : 'KHÔNG thấy trong Thùng rác'; } catch { inBin = 'không đọc được ~/.Trash (quyền macOS)'; }
        if (/^KHÔNG/.test(inBin)) problems.push(`dữ liệu học không có trong Thùng rác: "${trashed}"`);
      }
      if ((isWin || isMac) && !trashed) problems.push('trình gỡ không báo đã chuyển dữ liệu học vào Thùng rác');
      if (problems.length) throw new Error(problems.join('; '));
      return `${r.how}, chọn "gỡ sạch": không còn thư mục cài${alarm ? `, không còn lịch báo thức "${alarm}"` : ''}${trashed ? `; dữ liệu học → "${trashed}" (${inBin})` : ' (Linux: xoá vĩnh viễn trong thư mục thử)'}; dữ liệu Grader gốc vẫn còn`;
    });

    // 16. Windows: gói không kèm Node.js → trình cài tự tải Node.js 24 LTS (nodejs.org, kiểm SHA-256)
    await rep.step('Tự tải Node.js (gói không kèm)', async () => {
      if (!isWin) return { skip: isMac ? 'macOS: đã kiểm ở bước Cài đặt (gói macOS không kèm Node.js)' : 'chỉ Windows, macOS' };
      if (!ci) return { skip: 'chế độ an toàn: không gọi mạng' };
      const p = buildPackage({ root: ROOT, out: path.join(work, 'dist-khong-node'), withRuntime: false, log: () => {} });
      await unzip(p.zip, path.join(work, 'giai-nen-khong-node'));
      const g = path.join(work, 'giai-nen-khong-node', 'Nhip');
      const t2 = path.join(work, 'NhipKhongNode');
      const r = runCmd(path.join(g, 'Cai-dat-Nhip.cmd'), ['--target', t2, '--no-shortcuts', '--no-open'], { env: withoutOnPath(env, 'node.exe'), cwd: g, input: '' });
      const out = `${r.stdout || ''}${r.stderr || ''}`;
      fs.writeFileSync(path.join(results, 'tai-node.txt'), out);
      const dl = (out.match(/Da tai (node-v[\d.]+-win-\w+\.zip) \(ma SHA-256 khop\)/) || [])[1];
      if (r.status !== 0 || !dl || !exists(t2, 'runtime', 'node.exe') || !/Xong\./.test(out)) throw new Error(`không tự tải được Node.js (mã ${r.status}): ${tail(out, 8)}`);
      // node.exe đang chạy thì Windows không xoá được nó: gỡ bằng bản sao node.exe ngoài thư mục cài (như Go-cai-dat-Nhip.cmd)
      const nodeCopy = path.join(work, 'node-go-cai-dat.exe');
      fs.copyFileSync(path.join(t2, 'runtime', 'node.exe'), nodeCopy);
      const u = spawnSync(nodeCopy, [path.join(g, 'tools', 'install.mjs'), '--target', t2, '--uninstall', '--yes', '--xoa-du-lieu'], { encoding: 'utf8', cwd: os.tmpdir() });
      if (fs.existsSync(t2)) throw new Error(`gỡ bản thử không sạch: ${tail(u.stdout + u.stderr)}`);
      return `tải ${dl} (SHA-256 khớp), cài, gỡ sạch`;
    });
  } catch (e) {
    console.log(`■ ${e.message}`);
  } finally {
    try { if (fs.existsSync(target)) await install.stopRunning(target); } catch { /* bỏ qua */ }
    // Lịch báo thức thử còn sót (bước trượt giữa chừng): xoá, để máy không còn lịch trỏ vào thư mục thử
    if (isWin) { try { await removeTask({ name: taskName(target), root: target, ps: alarmPs }); } catch { /* bỏ qua */ } fs.rmSync(alarmProfile, { recursive: true, force: true }); }
    if (!ci) fs.rmSync(legacy, { recursive: true, force: true });
  }

  const md = rep.markdown(`${os.release()}, Node ${process.version}, ${ci ? 'chế độ CI' : 'chế độ an toàn'}`);
  fs.writeFileSync(path.join(results, 'bao-cao.md'), md);
  if (a.report) fs.writeFileSync(path.resolve(a.report), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
  console.log(`\n${rep.ok ? '✔ Kiểm thử cài đặt đạt' : '✖ Kiểm thử cài đặt có bước trượt'} · báo cáo: ${path.join(results, 'bao-cao.md')}`);
  return rep.ok ? 0 : 1;
}

// Chỉ chạy khi gọi trực tiếp (node tools/install-e2e.mjs); tools/install-cases-e2e.mjs nhập các hàm ở trên mà không chạy main
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`Lỗi: ${e.stack || e.message}`); process.exitCode = 1; });
}
