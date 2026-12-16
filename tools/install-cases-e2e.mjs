#!/usr/bin/env node
/**
 * Bộ cài Nhịp trong các tình huống khó của máy thật, bổ sung cho tools/install-e2e.mjs (luồng chính: cài, mở, cập nhật, gỡ).
 * Danh sách đầy đủ, phần tự động và phần kiểm tay: docs/kiem-thu-cai-dat.md.
 *
 *   node tools/install-cases-e2e.mjs [--ci] [--work <thư mục>] [--ban-cu <mã nguồn bản phát hành trước>] [--chi a,b] [--report <tệp.md>]
 *
 * Tình huống (mã dùng cho --chi):
 *   tai-ve          gói tải từ mạng (Windows: Zone.Identifier; macOS: com.apple.quarantine), giải nén vào thư mục có dấu cách và chữ
 *                   Việt, cài vào "Người dùng thử/Nhịp"; bản cài không mang dấu tải về; mở bằng lối tắt (Windows) hay ứng dụng (macOS)
 *   node-cu         gói không kèm Node.js, trên PATH là Node.js 16 cũ: trình cài không dùng nó, tự tải Node.js 24 (kiểm SHA-256);
 *                   lối tắt, ứng dụng trỏ vào runtime của bản cài
 *   node-cmd        Windows: "node" đầu PATH là node.cmd (tệp bọc), không phải node.exe (lỗi đã biết CAI-5)
 *   nang-cap        cài bản phát hành trước (--ban-cu), học (ghi dữ liệu qua /api/tx, thêm tài liệu, bài học), cập nhật lên bản
 *                   này bằng trình cài thật: dữ liệu còn, máy chủ mới đọc được cơ sở dữ liệu cũ
 *   cai-do          lần cài đầu bị dừng giữa chừng rồi chạy lại trình cài (lỗi đã biết)
 *   o-nho           ổ đĩa gần đầy (ổ ảo nhỏ: Windows diskpart, macOS hdiutil): trình cài báo rõ; dọn chỗ rồi cài lại được (lỗi đã biết)
 *   proxy           mạng qua proxy (macOS: HTTPS_PROXY; Windows: proxy hệ thống): tải Node.js qua proxy; proxy chặn thì báo lỗi mạng rõ
 *   khong-quan-tri  tài khoản thường (không quản trị) cài, mở, gỡ được, không cần mật khẩu quản trị
 *   noi-viet-chip   máy chưa hỗ trợ Nói & Viết (Windows ARM64, Mac Intel, macOS < 14): trình cài Nói & Viết từ chối ngay, nói rõ
 *                   lý do, không để bộ máy cài dở; Nhịp vẫn mở được
 * Mặc định (an toàn trên máy thật): chỉ đụng <work> (lối tắt, ứng dụng macOS, mục Ứng dụng giả qua NHIP_LNK_DIRS, NHIP_MAC_APPS,
 * NHIP_REG_KEY); bỏ qua tình huống phải đổi máy. Windows: chế độ này không tạo lối tắt, vì install.mjs tạo lối tắt ở Desktop
 * và Start Menu thật, không theo NHIP_LNK_DIRS (ghi chú CAI-6). --ci (chỉ khi CI=true, máy dùng một lần): thêm tình huống tạo tài khoản thử,
 * ổ đĩa ảo, đổi proxy hệ thống, và trả lại như cũ khi xong.
 * Lỗi đã biết báo ▲, không làm lượt chạy trượt; khi bước đó đạt, bảng ghi "có vẻ đã sửa" để bỏ khỏi danh sách KNOWN.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildPackage } from './package.mjs';
import { readZip } from './lib/zip.mjs';
import { copyApp, nodeFor, stopRunning, readShortcut, MAC_APPS, MARKER } from './install.mjs';
import { probe } from './launch.mjs';
import { runCmd, powershell, withoutOnPath, listRel, Report, tail, readText, sleep } from './install-e2e.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const LNK = 'Nhịp TOEIC.lnk';
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

/**
 * Lỗi đã biết (docs/thu-nghiem/2026-12-16-persona/ket-qua.md, mục Bộ cài). Sửa xong thì bỏ khỏi đây.
 * match: chỉ ghi "lỗi đã biết" khi bước trượt đúng vì lỗi đó; trượt vì lý do khác (giải nén, mạng…) vẫn là trượt.
 */
const KNOWN = {
  'cai-do': {
    text: 'Lỗi đã biết: lần cài đầu dừng giữa chừng thì chạy lại bị từ chối "đã có tệp khác (không phải Nhịp)", vì dấu nhận bản cài chỉ ghi sau khi chép xong',
    match: /^chạy lại trình cài không cài tiếp/,
  },
  'o-nho': {
    text: 'Lỗi đã biết: ổ đầy thì trình cài in "Lỗi: ENOSPC" trơn, không kiểm chỗ trống trước; dọn chỗ rồi chạy lại cũng bị từ chối như lần cài dở',
    match: /^còn \d+ MB: /,
  },
  'node-cmd': {
    text: 'Lỗi đã biết (CAI-5): Cai-dat-Nhip.cmd gọi "node -e" không có "call"; "node" đầu PATH là node.cmd hay node.bat thì trình cài dừng luôn, không in gì, không cài',
    match: /^trình cài thoát im lặng/,
  },
};

/** tar của Windows (bsdtar, có từ Windows 10 1803). Gọi theo đường dẫn: dưới bash của Git, `tar` là GNU tar, hiểu `D:\…` là máy từ xa. */
const WIN_TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');

/** Một cổng TCP trống trên 127.0.0.1. */
const freePort = () => new Promise((res, rej) => { const sv = net.createServer(); sv.once('error', rej); sv.listen(0, '127.0.0.1', () => { const p = sv.address().port; sv.close(() => res(p)); }); });

/** Ai đang nghe cổng 5180–5189 (chẩn đoán khi Nhịp không mở được). */
function listeners() {
  const r = isMac ? spawnSync('lsof', ['-nP', '-iTCP:5180-5189', '-sTCP:LISTEN'], { encoding: 'utf8' })
    : isWin ? spawnSync('powershell.exe', ['-NoProfile', '-Command', "Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -ge 5180 -and $_.LocalPort -le 5189 } | ForEach-Object { '{0}:{1} pid {2} {3}' -f $_.LocalAddress, $_.LocalPort, $_.OwningProcess, (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).Path }"], { encoding: 'utf8' })
      : spawnSync('ss', ['-ltnp', 'sport >= :5180 and sport <= :5189'], { encoding: 'utf8' });
  const t = String(r.stdout || '').trim();
  return t ? `; đang nghe 5180–5189: ${t.split(/\r?\n/).slice(0, 6).join(' | ')}` : '';
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (k === 'ci') out[k] = true; else out[k] = argv[++i];
  }
  return out;
}

const exists = (...p) => fs.existsSync(path.join(...p));
const rand = () => crypto.randomBytes(4).toString('hex');
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 300000, ...opts });
const out = (r) => `${r.stdout || ''}${r.stderr || ''}`;

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const ci = !!a.ci;
  if (ci && process.env.CI !== 'true') {
    console.error('--ci chỉ chạy trên máy dùng một lần (CI=true): nó tạo tài khoản thử, ổ đĩa ảo, đổi proxy hệ thống rồi trả lại.');
    return 2;
  }
  const only = a.chi ? new Set(String(a.chi).split(',').map((s) => s.trim())) : null;
  const want = (id) => !only || only.has(id);
  const work = path.resolve(a.work || path.join(ROOT, '.tmp', 'install-cases'));
  fs.rmSync(work, { recursive: true, force: true });
  const results = path.join(work, 'ket-qua');
  fs.mkdirSync(results, { recursive: true });
  const save = (name, text) => fs.writeFileSync(path.join(results, name), text);

  // Lối tắt, mục Ứng dụng, ứng dụng macOS của các tình huống: trong <work>, không đụng của máy
  const env0 = {
    ...process.env,
    NHIP_LNK_DIRS: path.join(work, 'loi-tat'),
    NHIP_REG_KEY: 'HKCU:\\Software\\NhipKiemThuTinhHuong',
    NHIP_MAC_APPS: path.join(work, 'Applications'),
  };
  fs.mkdirSync(env0.NHIP_LNK_DIRS, { recursive: true });
  fs.mkdirSync(env0.NHIP_MAC_APPS, { recursive: true });

  // Gói của hệ điều hành này (Windows: có và không kèm Node.js; macOS: không kèm, trình cài tự tải)
  const zips = {};
  const pkgZip = (withRuntime) => {
    const k = withRuntime ? 'co-node' : 'khong-node';
    if (!zips[k]) zips[k] = buildPackage({ root: ROOT, out: path.join(work, `dist-${k}`), withRuntime, os: isMac ? 'macos' : 'windows', log: () => {} }).zip;
    return zips[k];
  };
  const unzipTo = (zip, dest) => {
    for (const [n, b] of readZip(fs.readFileSync(zip))) { const p = path.join(dest, ...n.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); }
  };
  /** Giải nén bằng công cụ của hệ điều hành (Windows: tar có sẵn từ Windows 10; macOS: ditto như Archive Utility). Trả thư mục gói. */
  const unpack = (zip, dest) => {
    fs.mkdirSync(dest, { recursive: true });
    // tar.exe nhận tham số theo bảng mã ANSI (chữ Việt thành "?"): thư mục đích đưa vào làm thư mục làm việc, Windows giữ nguyên Unicode
    if (isWin) { const r = run(WIN_TAR, ['-xf', zip], { cwd: dest }); if (r.status !== 0) throw new Error(`tar: ${tail(out(r))}`); }
    else if (isMac) { const r = run('ditto', ['-x', '-k', zip, dest]); if (r.status !== 0) throw new Error(`ditto: ${tail(out(r))}`); }
    else unzipTo(zip, dest);
    return path.join(dest, 'Nhip');
  };
  /** Chạy trình cài của gói như người dùng nhấp đúp (Windows: Cai-dat-Nhip.cmd; macOS: bash Cai-dat-Nhip.command). */
  const install = (goi, target, { env = env0, shortcuts = false, extra = [] } = {}) => {
    const args = ['--target', target, '--no-open', ...(shortcuts ? [] : ['--no-shortcuts']), ...extra];
    let r;
    if (isWin) r = runCmd(path.join(goi, 'Cai-dat-Nhip.cmd'), args, { env, cwd: goi, input: '' });
    else if (isMac) r = run('/bin/bash', [path.join(goi, 'Cai-dat-Nhip.command'), ...args], { env, input: '', timeout: 15 * 60000 });
    else r = run(process.execPath, [path.join(goi, 'tools', 'install.mjs'), ...args], { env, input: '' });
    return { code: r.status, out: out(r) };
  };
  /**
   * Windows: lối tắt trình cài vừa tạo, đọc từ dòng `Lối tắt "Nhịp TOEIC": a, b` của nó. install.mjs tạo lối tắt ở Desktop và Start Menu
   * thật, không theo NHIP_LNK_DIRS (ghi chú CAI-6, ket-qua.md); vì vậy chỉ tạo lối tắt ở chế độ --ci (máy dùng một lần) và xoá sau đó.
   */
  const madeLinks = (text) => {
    const m = /Lối tắt "[^"]+": (.+)/.exec(text);
    return m ? m[1].split(', ').map((x) => x.trim()).filter((x) => /\.lnk$/i.test(x)) : [];
  };
  const winLinks = ci || !isWin;
  const nodeOf = (target) => (nodeFor(target) === 'node' ? process.execPath : nodeFor(target));
  /** Gỡ sạch bằng install.mjs của gói (chạy bằng Node của máy CI: node.exe của bản cài đang bị gỡ thì Windows khoá nó). */
  const wipe = (goi, target, env = env0) => {
    if (!fs.existsSync(target)) return;
    const r = run(process.execPath, [path.join(goi, 'tools', 'install.mjs'), '--uninstall', '--target', target, '--yes', '--xoa-du-lieu'], { env, cwd: os.tmpdir() });
    if (fs.existsSync(path.join(target, 'index.html'))) console.log(`  (dọn ${target} chưa sạch: ${tail(out(r), 3)})`);
  };
  /** Mở Nhịp (trình mở, lối tắt hay ứng dụng macOS), chờ máy chủ trả lời đúng mã thông báo; kiểm trang chính và /api/health. */
  const openNhip = async (target, { env = env0, via = 'trinh-mo', appsDir = env0.NHIP_MAC_APPS, lnk = '' } = {}) => {
    fs.mkdirSync(path.join(target, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(target, 'du-lieu', '.khong-mo-trinh-duyet'), 'kiểm thử tình huống cài đặt\n');
    if (via === 'bieu-tuong' && isWin) {
      const r = powershell('Start-Process -FilePath $env:NHIP_LNK_FILE', { env: { ...env, NHIP_LNK_FILE: lnk || path.join(env.NHIP_LNK_DIRS, LNK) } });
      if (r.status !== 0) throw new Error(`không mở được lối tắt: ${tail(r.stderr)}`);
    } else if (via === 'bieu-tuong' && isMac) {
      const r = run('open', [path.join(appsDir, MAC_APPS[0].name)]);
      if (r.status !== 0) throw new Error(`open ứng dụng: ${tail(out(r))}`);
    } else {
      // Cổng trống riêng: một máy chủ Nhịp của tình huống trước (hay của tài khoản thử) còn giữ 5180 không làm hỏng tình huống này.
      // Trình mở không tự thử cổng khác khi máy chủ báo cổng bận (lỗi CAI-4, ket-qua.md); nhấp đúp lối tắt vẫn dùng 5180 như người dùng.
      const r = run(nodeOf(target), [path.join(target, 'tools', 'launch.mjs'), '--khong-mo', '--tu-tat', '120', '--port', String(await freePort())], { cwd: target, env, timeout: 90000 });
      if (r.status !== 0) throw new Error(`trình mở lỗi (mã ${r.status}): ${tail(out(r))}${listeners()}`);
    }
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const port = Number(readText(path.join(target, 'du-lieu', '.cong')));
      if (port && await probe(port, readText(path.join(target, 'du-lieu', '.token'))) === 'nhip') {
        const base = `http://127.0.0.1:${port}`;
        const page = await fetch(`${base}/`);
        if (page.status !== 200 || !/<html/i.test(await page.text())) throw new Error(`trang chính trả ${page.status}`);
        const cookie = (page.headers.get('set-cookie') || '').split(';')[0];
        const headers = { Cookie: cookie, 'X-Nhip': '1', Origin: base, 'Content-Type': 'application/json' };
        const h = await fetch(`${base}/api/health`, { headers });
        if (h.status !== 200) throw new Error(`/api/health trả ${h.status}`);
        return { base, headers, secs: ((Date.now() - t0) / 1000).toFixed(1) };
      }
      await sleep(400);
    }
    throw new Error(`Nhịp không trả lời sau 60 giây; nhật ký: ${tail(readText(path.join(target, 'du-lieu', 'nhat-ky', 'may-chu.log')), 6)}`);
  };
  const close = async (target) => { try { await stopRunning(target); } catch { /* bỏ qua */ } };

  const rep = new Report({ title: 'Bộ cài Nhịp trong tình huống khó' });
  const step = (id, name, fn) => (want(id) ? rep.step(`${name} (${id})`, fn, { known: KNOWN[id]?.text || '', knownMatch: KNOWN[id]?.match || null }) : null);
  console.log(`Tình huống cài đặt Nhịp ${VERSION} trên ${process.platform} ${os.release()} ${process.arch} · Node ${process.version} · ${ci ? 'chế độ CI' : 'chế độ an toàn'}`);

  // 1. Gói tải từ mạng, thư mục có dấu cách và chữ Việt
  await step('tai-ve', 'Gói tải từ mạng, đường dẫn có chữ Việt', async () => {
    if (!isWin && !isMac) return { skip: 'chỉ Windows và macOS có dấu tải về' };
    const goi = unpack(pkgZip(isWin), path.join(work, 'Tải về (thử)', 'Nhịp gói'));
    // Như trình duyệt + Explorer/Archive Utility: mọi tệp giải nén mang dấu tải về
    if (isWin) {
      const r = powershell("Get-ChildItem -LiteralPath $env:D -Recurse -File | ForEach-Object { Set-Content -LiteralPath $_.FullName -Stream Zone.Identifier -Value \"[ZoneTransfer]`r`nZoneId=3`r`nHostUrl=https://github.com/\" }", { env: { ...process.env, D: goi }, timeout: 300000 });
      if (r.status !== 0) throw new Error(`không gắn được Zone.Identifier: ${tail(r.stderr)}`);
    } else {
      const r = run('xattr', ['-r', '-w', 'com.apple.quarantine', `0083;${Math.floor(Date.now() / 1000).toString(16)};Safari;`, goi]);
      if (r.status !== 0) throw new Error(`không gắn được com.apple.quarantine: ${tail(out(r))}`);
    }
    const marked = (p) => (isWin ? fs.existsSync(`${p}:Zone.Identifier`) : run('xattr', ['-p', 'com.apple.quarantine', p]).status === 0);
    if (!marked(path.join(goi, 'index.html'))) throw new Error('gói giả không mang dấu tải về: tình huống không có ý nghĩa');
    const target = path.join(work, 'Người dùng thử', 'Nhịp');
    const r = install(goi, target, { shortcuts: winLinks });
    save('tai-ve.txt', r.out);
    if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`trình cài không báo "Xong." (mã ${r.code}): ${tail(r.out)}`);
    const links = isWin && winLinks ? madeLinks(r.out) : [];
    if (isWin && winLinks && !links.length) throw new Error(`trình cài không báo đã tạo lối tắt: ${tail(r.out, 4)}`);
    const check = ['index.html', 'tools/launch.mjs', 'tools/server.mjs', isWin ? 'runtime/node.exe' : 'runtime/node'].map((f) => path.join(target, ...f.split('/')));
    if (isMac) for (const app of MAC_APPS) check.push(path.join(env0.NHIP_MAC_APPS, app.name), path.join(env0.NHIP_MAC_APPS, app.name, 'Contents', 'MacOS', app.exec));
    check.push(...links);
    const missing = check.filter((p) => !fs.existsSync(p));
    if (missing.length) throw new Error(`thiếu sau khi cài: ${missing.join(', ')}`);
    const still = check.filter((p) => fs.existsSync(p) && marked(p));
    if (still.length) throw new Error(`còn dấu tải về (SmartScreen/Gatekeeper sẽ hỏi hay chặn): ${still.map((p) => path.relative(work, p)).join(', ')}`);
    const via = isWin && !winLinks ? 'trinh-mo' : 'bieu-tuong';
    const o = await openNhip(target, { via, lnk: links[0] });
    await close(target);
    wipe(goi, target);
    for (const l of links) fs.rmSync(l, { force: true });
    const what = isWin ? (winLinks ? 'bản cài, lối tắt' : 'bản cài (chế độ an toàn: không tạo lối tắt)') : 'bản cài, hai ứng dụng';
    return `${isWin ? 'Zone.Identifier ZoneId=3' : 'com.apple.quarantine'} trên ${listRel(goi).length} tệp gói; ${what} không mang dấu; mở bằng ${via === 'bieu-tuong' ? (isWin ? 'lối tắt' : 'ứng dụng') : 'trình mở'} sau ${o.secs} s; thư mục "${path.relative(work, target)}"`;
  });

  // 2. Node.js cũ trên PATH, gói không kèm Node.js
  await step('node-cu', 'Node.js cũ trên PATH', async () => {
    if (!isWin && !isMac) return { skip: 'chỉ Windows và macOS có trình cài tự tải Node.js' };
    const fake = path.join(work, 'node-cu');
    fs.mkdirSync(fake, { recursive: true });
    if (isWin) {
      // node.exe thật nhỏ (C#, biên dịch bằng Add-Type của Windows PowerShell) đóng vai Node.js 16: in v16.20.2, chạy -e thì thoát mã 1
      // như Node.js 16 chạy dòng kiểm phiên bản của Cai-dat-Nhip.cmd. Không dùng node.cmd: xem tình huống node-cmd.
      const exe = path.join(fake, 'node.exe');
      const c = powershell(`Add-Type -OutputType ConsoleApplication -OutputAssembly $env:OUT -TypeDefinition @'
public static class NodeCu {
  public static int Main(string[] a) {
    if (a.Length > 0 && (a[0] == "--version" || a[0] == "-v")) { System.Console.WriteLine("v16.20.2"); return 0; }
    return 1;
  }
}
'@`, { env: { ...process.env, OUT: exe } });
      const v = fs.existsSync(exe) ? run(exe, ['--version']) : null;
      if (!v || !/^v16\./.test(v.stdout || '')) throw new Error(`không tạo được node.exe giả: ${tail(out(c))}`);
    } else { fs.writeFileSync(path.join(fake, 'node'), '#!/bin/sh\necho v16.20.2\nexit 1\n'); fs.chmodSync(path.join(fake, 'node'), 0o755); }
    const base = withoutOnPath(env0, isWin ? 'node.exe' : 'node');
    const key = Object.keys(base).find((k) => k.toLowerCase() === 'path') || 'PATH';
    const env = { ...base, [key]: `${fake}${path.delimiter}${base[key]}` };
    const goi = unpack(pkgZip(false), path.join(work, 'goi-node-cu'));
    const target = path.join(work, 'NhipNodeCu');
    const r = install(goi, target, { env, shortcuts: winLinks });
    save('node-cu.txt', r.out);
    const dl = (r.out.match(/(?:Da tai|Đã tải) (node-v24[\d.]+-(?:win|darwin)-\w+)/) || [])[1];
    if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`cài lỗi (mã ${r.code}): ${tail(r.out)}`);
    if (!dl) throw new Error(`trình cài không tự tải Node.js 24 mà dùng gì đó khác: ${tail(r.out, 4)}`);
    const rt = path.join(target, 'runtime', isWin ? 'node.exe' : 'node');
    if (!fs.existsSync(rt)) throw new Error('bản cài không có runtime/node');
    const links = isWin && winLinks ? madeLinks(r.out) : [];
    if (isWin && winLinks) {
      if (!links.length) throw new Error(`trình cài không báo đã tạo lối tắt: ${tail(r.out, 4)}`);
      for (const l of links) {
        const [tgt] = readShortcut(l);
        if (path.resolve(tgt).toLowerCase() !== rt.toLowerCase()) throw new Error(`lối tắt ${l} chạy ${tgt}, không phải ${rt}`);
      }
    } else if (isMac) {
      const exe = readText(path.join(env0.NHIP_MAC_APPS, MAC_APPS[0].name, 'Contents', 'MacOS', MAC_APPS[0].exec));
      if (!exe.includes(rt)) throw new Error('ứng dụng macOS không chạy runtime/node của bản cài');
    }
    const o = await openNhip(target, { env });
    await close(target);
    wipe(goi, target);
    for (const l of links) fs.rmSync(l, { force: true });
    const pt = isWin ? (winLinks ? `${links.length} lối tắt trỏ` : 'bản cài có') : 'ứng dụng trỏ';
    return `PATH có Node.js v16 giả trước tiên: trình cài bỏ qua, tải ${dl} (SHA-256 khớp); ${pt} runtime của bản cài; mở được sau ${o.secs} s`;
  });

  // 2b. Windows: "node" đầu PATH là node.cmd (tệp bọc), không phải node.exe. Cai-dat-Nhip.cmd gọi `node -e …` không có `call`:
  // .cmd gọi .cmd mà thiếu call thì không quay lại (lỗi CAI-5, ket-qua.md).
  await step('node-cmd', 'node.cmd đứng đầu PATH', async () => {
    if (!isWin) return { skip: 'chỉ Windows: tệp .cmd gọi tệp .cmd' };
    const fake = path.join(work, 'node-cmd');
    fs.mkdirSync(fake, { recursive: true });
    fs.writeFileSync(path.join(fake, 'node.cmd'), '@echo off\r\nif "%~1"=="--version" (echo v16.20.2& exit /b 0)\r\nexit /b 1\r\n');
    const base = withoutOnPath(env0, 'node.exe');
    const key = Object.keys(base).find((k) => k.toLowerCase() === 'path') || 'PATH';
    const env = { ...base, [key]: `${fake}${path.delimiter}${base[key]}` };
    const goi = unpack(pkgZip(false), path.join(work, 'goi-node-cmd'));
    const target = path.join(work, 'NhipNodeCmd');
    try {
      const r = install(goi, target, { env });
      save('node-cmd.txt', r.out);
      if (r.code !== 0 || !/Xong\./.test(r.out)) {
        if (!r.out.trim()) throw new Error(`trình cài thoát im lặng (mã ${r.code}): không in dòng nào, không cài`);
        throw new Error(`cài lỗi (mã ${r.code}): ${tail(r.out)}`);
      }
      return 'node.cmd của Node.js 16 đứng đầu PATH: trình cài vẫn tự tải Node.js 24 và cài xong';
    } finally {
      wipe(goi, target);
    }
  });

  // 3. Cập nhật từ bản phát hành trước, dữ liệu học còn
  await step('nang-cap', 'Nâng cấp từ bản phát hành trước', async () => {
    const old = a['ban-cu'] ? path.resolve(a['ban-cu']) : '';
    if (!old || !exists(old, 'tools', 'package.mjs')) return { skip: 'không có --ban-cu <mã nguồn bản phát hành trước> (CI lấy nhánh release/* mới nhất)' };
    const oldVer = JSON.parse(fs.readFileSync(path.join(old, 'package.json'), 'utf8')).version;
    const { buildPackage: oldBuild } = await import(pathToFileURL(path.join(old, 'tools', 'package.mjs')).href);
    const oldZip = oldBuild({ root: old, out: path.join(work, 'dist-ban-cu'), withRuntime: false, os: isMac ? 'macos' : 'windows', log: () => {} }).zip;
    const goiCu = path.join(work, 'goi-ban-cu');
    unzipTo(oldZip, goiCu);
    const target = path.join(work, 'NhipNangCap');
    const r0 = run(process.execPath, [path.join(goiCu, 'Nhip', 'tools', 'install.mjs'), '--target', target, '--no-shortcuts', '--no-open'], { env: env0 });
    if (r0.status !== 0) throw new Error(`cài bản ${oldVer} lỗi: ${tail(out(r0))}`);
    // Học trên bản cũ: một ngày học (bảng daily), một tài liệu lớp, một buổi học
    const marker = `kiem-thu-nang-cap-${rand()}`;
    const o1 = await openNhip(target);
    const tx = await fetch(`${o1.base}/api/tx`, { method: 'POST', headers: o1.headers, body: JSON.stringify({ client: 'kiem-thu', ops: [
      { op: 'put', coll: 'daily', id: '2026-12-01', value: { phut: 25, ghiChu: marker } },
      // Ứng dụng luôn ghi kèm meta (js/core/remote.js); máy chủ coi cơ sở dữ liệu chưa có meta là trống
      { op: 'put', coll: 'meta', id: 'meta', value: { updatedAt: Date.now() } },
    ] }) });
    if (tx.status !== 200) throw new Error(`bản ${oldVer}: /api/tx trả ${tx.status} ${await tx.text()}`);
    await close(target);
    fs.mkdirSync(path.join(target, 'tai-lieu', '2026-12-01-kiem-thu'), { recursive: true });
    fs.writeFileSync(path.join(target, 'tai-lieu', '2026-12-01-kiem-thu', 'de.pdf'), `%PDF ${marker}`);
    const ex = path.join(target, 'content', 'examples');
    const firstEx = fs.existsSync(ex) ? fs.readdirSync(ex).find((d) => fs.statSync(path.join(ex, d)).isDirectory()) : null;
    if (firstEx) fs.cpSync(path.join(ex, firstEx), path.join(target, 'content', 'sessions', firstEx), { recursive: true });
    const before = JSON.parse(readText(path.join(target, MARKER)) || '{}');
    // Cập nhật bằng trình cài thật của bản này
    const goi = unpack(pkgZip(isWin), path.join(work, 'goi-nang-cap'));
    const r = install(goi, target);
    save('nang-cap.txt', r.out);
    if (r.code !== 0 || !/Cập nhật/.test(r.out)) throw new Error(`cập nhật ${oldVer} → ${VERSION} lỗi (mã ${r.code}): ${tail(r.out)}`);
    const after = JSON.parse(readText(path.join(target, MARKER)) || '{}');
    if (after.version !== VERSION) throw new Error(`dấu nhận bản cài ghi ${after.version}, không phải ${VERSION}`);
    if (before.installedAt && after.installedAt !== before.installedAt) throw new Error('mất ngày cài đầu tiên trong dấu nhận bản cài');
    const o2 = await openNhip(target);
    const st = await fetch(`${o2.base}/api/state`, { headers: o2.headers });
    const body = await st.text();
    await close(target);
    if (st.status !== 200 || !body.includes(marker)) throw new Error(`bản ${VERSION} không thấy dữ liệu học của bản ${oldVer} (/api/state ${st.status})`);
    if (!readText(path.join(target, 'tai-lieu', '2026-12-01-kiem-thu', 'de.pdf')).includes(marker)) throw new Error('mất tài liệu lớp');
    if (firstEx && !exists(target, 'content', 'sessions', firstEx)) throw new Error('mất bài học trong content/sessions');
    wipe(goi, target);
    return `${oldVer} → ${VERSION}: ngày học, tài liệu lớp${firstEx ? ', bài học' : ''} còn; máy chủ mới đọc cơ sở dữ liệu cũ; dấu nhận bản cài giữ ngày cài đầu`;
  });

  // 4. Lần cài đầu bị dừng giữa chừng rồi chạy lại (lỗi đã biết)
  await step('cai-do', 'Cài đầu dừng giữa chừng rồi chạy lại', async () => {
    const goi = unpack(pkgZip(isWin), path.join(work, 'goi-cai-do'));
    const target = path.join(work, 'NhipCaiDo');
    let n = 0;
    try { copyApp(goi, target, { write: (to, d) => { if (++n > 30) throw Object.assign(new Error('dừng giả'), { code: 'ENOSPC' }); fs.writeFileSync(to, d); } }); } catch { /* đúng ý: dừng giữa chừng */ }
    const r = install(goi, target);
    save('cai-do.txt', r.out);
    try {
      if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`chạy lại trình cài không cài tiếp (mã ${r.code}): ${tail(r.out, 3)}`);
      return '30 tệp đã chép, chạy lại trình cài: cài tiếp xong';
    } finally { fs.rmSync(target, { recursive: true, force: true }); }
  });

  // 5. Ổ đĩa gần đầy (lỗi đã biết)
  await step('o-nho', 'Ổ đĩa gần đầy', async () => {
    if (!ci) return { skip: 'cần --ci: tạo ổ đĩa ảo' };
    if (!isWin && !isMac) return { skip: 'chỉ Windows (diskpart) và macOS (hdiutil)' };
    let mount = '', cleanup = () => {};
    if (isMac) {
      const dmg = path.join(work, 'o-nho.dmg');
      mount = path.join(work, 'o-nho');
      let r = run('hdiutil', ['create', '-size', '200m', '-fs', 'APFS', '-volname', 'NhipNho', dmg]);
      if (r.status !== 0) return { skip: `hdiutil create: ${tail(out(r), 2)}` };
      fs.mkdirSync(mount, { recursive: true });
      r = run('hdiutil', ['attach', '-nobrowse', '-mountpoint', mount, dmg]);
      if (r.status !== 0) return { skip: `hdiutil attach: ${tail(out(r), 2)}` };
      cleanup = () => run('hdiutil', ['detach', mount, '-force']);
    } else {
      const vhd = path.join(os.tmpdir(), `nhip-o-nho-${rand()}.vhdx`);
      const letter = 'RSTUVWXYZ'.split('').find((l) => !fs.existsSync(`${l}:\\`));
      if (!letter) return { skip: 'không còn chữ ổ đĩa trống' };
      const ds = (lines) => { const f = path.join(os.tmpdir(), `nhip-diskpart-${rand()}.txt`); fs.writeFileSync(f, `${lines.join('\r\n')}\r\n`); const r = run('diskpart', ['/s', f]); fs.rmSync(f, { force: true }); return r; };
      const r = ds([`create vdisk file="${vhd}" maximum=200 type=expandable`, `select vdisk file="${vhd}"`, 'attach vdisk', 'create partition primary', 'format fs=ntfs quick label=NhipNho', `assign letter=${letter}`]);
      if (r.status !== 0 || !fs.existsSync(`${letter}:\\`)) return { skip: `diskpart (cần quyền quản trị): ${tail(out(r), 2)}` };
      mount = `${letter}:\\`;
      // Không ném lỗi khi dọn: lỗi dọn (tệp .vhdx còn bị giữ) sẽ che mất lỗi thật của tình huống. Máy CI dùng một lần.
      cleanup = () => {
        ds([`select vdisk file="${vhd}"`, 'detach vdisk']);
        try { fs.rmSync(vhd, { force: true, maxRetries: 5, retryDelay: 500 }); } catch (e) { console.log(`(không xoá được ${vhd}: ${e.code || e.message})`); }
      };
    }
    try {
      // Chừa khoảng 40 MB: đủ chép phần lớn ứng dụng, không đủ cho Node.js (Windows: node.exe kèm gói; macOS: tải về rồi chép)
      const free = () => { const s = fs.statfsSync(mount); return s.bavail * s.bsize; };
      const filler = path.join(mount, 'chiem-cho.bin');
      const fd = fs.openSync(filler, 'w');
      const chunk = Buffer.alloc(8 << 20, 1);
      while (free() > (40 << 20) + chunk.length) fs.writeSync(fd, chunk);
      fs.closeSync(fd);
      const freeMb = Math.round(free() / 1048576);
      const goi = unpack(pkgZip(isWin), path.join(work, 'goi-o-nho'));
      const target = path.join(mount, 'Nhip');
      const r1 = install(goi, target);
      save('o-nho-1.txt', r1.out);
      if (r1.code === 0 && /Xong\./.test(r1.out)) throw new Error(`còn ${freeMb} MB mà vẫn cài xong: chỉnh lại kích thước ổ thử`);
      const problems = [];
      if (/ENOSPC|no space left/i.test(r1.out)) problems.push('thông báo là mã lỗi trơn ENOSPC');
      if (!/đầy|không đủ chỗ|chỗ trống|dung lượng|khong du cho/i.test(r1.out)) problems.push('không nói ổ đĩa đầy, cần bao nhiêu chỗ');
      // Người dùng dọn chỗ rồi chạy lại trình cài
      fs.rmSync(filler, { force: true });
      const r2 = install(goi, target);
      save('o-nho-2.txt', r2.out);
      if (r2.code !== 0 || !/Xong\./.test(r2.out)) problems.push(`dọn chỗ rồi chạy lại vẫn không cài được: ${tail(r2.out, 2)}`);
      if (problems.length) throw new Error(`còn ${freeMb} MB: ${problems.join('; ')}`);
      return `còn ${freeMb} MB: báo rõ ổ đầy; dọn chỗ rồi chạy lại thì cài xong`;
    } finally { cleanup(); }
  });

  // 6. Proxy
  await step('proxy', 'Mạng qua proxy', async () => {
    if (!ci) return { skip: 'cần --ci: Windows phải đổi proxy hệ thống' };
    if (!isWin && !isMac) return { skip: 'chỉ Windows và macOS có trình cài tự tải Node.js' };
    const sub = [];
    for (const mode of ['cho-qua', 'chan']) {
      const log = path.join(work, `proxy-${mode}.log`);
      const port = await freePort();
      const child = spawn(process.execPath, ['-e', PROXY_JS, String(port), mode, log], { stdio: 'ignore' });
      for (let i = 0; i < 50 && !readText(log).includes('READY'); i++) await sleep(100);
      let restore = () => {};
      try {
        let env = withoutOnPath(env0, isWin ? 'node.exe' : 'node');
        if (isMac) {
          const u = `http://127.0.0.1:${port}`;
          env = { ...env, HTTPS_PROXY: u, https_proxy: u, HTTP_PROXY: u, http_proxy: u, NO_PROXY: '', no_proxy: '' };
        } else {
          // Proxy hệ thống của người dùng (Windows PowerShell 5.1 Invoke-WebRequest dùng proxy này, không đọc HTTPS_PROXY)
          const saved = powershell("$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; $p = Get-ItemProperty -Path $k; [Console]::Out.Write((@{ e = $p.ProxyEnable; s = $p.ProxyServer; o = $p.ProxyOverride } | ConvertTo-Json -Compress))");
          fs.writeFileSync(path.join(work, 'proxy-cu.json'), saved.stdout || '{}');
          restore = () => {
            const o = (() => { try { return JSON.parse(fs.readFileSync(path.join(work, 'proxy-cu.json'), 'utf8')); } catch { return {}; } })();
            powershell("$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; Set-ItemProperty -Path $k -Name ProxyEnable -Value ([int]$env:E) -Type DWord; if ($env:S) { Set-ItemProperty -Path $k -Name ProxyServer -Value $env:S } else { Remove-ItemProperty -Path $k -Name ProxyServer -ErrorAction SilentlyContinue }; if ($env:O) { Set-ItemProperty -Path $k -Name ProxyOverride -Value $env:O } else { Remove-ItemProperty -Path $k -Name ProxyOverride -ErrorAction SilentlyContinue }",
              { env: { ...process.env, E: String(o.e || 0), S: o.s || '', O: o.o || '' } });
          };
          const set = powershell("$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'; Set-ItemProperty -Path $k -Name ProxyEnable -Value 1 -Type DWord; Set-ItemProperty -Path $k -Name ProxyServer -Value $env:P; Set-ItemProperty -Path $k -Name ProxyOverride -Value '<local>'", { env: { ...process.env, P: `127.0.0.1:${port}` } });
          if (set.status !== 0) throw new Error(`không đặt được proxy hệ thống: ${tail(set.stderr)}`);
        }
        const goi = unpack(pkgZip(false), path.join(work, `goi-proxy-${mode}`));
        const target = path.join(work, `NhipProxy-${mode}`);
        const r = install(goi, target, { env });
        save(`proxy-${mode}.txt`, r.out);
        const seen = readText(log);
        if (mode === 'cho-qua') {
          if (r.code !== 0 || !/Xong\./.test(r.out)) throw new Error(`qua proxy: cài lỗi (mã ${r.code}): ${tail(r.out)}`);
          if (!/CONNECT nodejs\.org:443/.test(seen)) throw new Error('trình cài không tải Node.js qua proxy (proxy không thấy nodejs.org)');
          sub.push('tải Node.js qua proxy, cài xong');
          wipe(goi, target, env);
        } else {
          if (r.code === 0) throw new Error('proxy chặn mà trình cài vẫn báo thành công');
          if (!/mạng|mang|ket noi|kết nối/i.test(r.out)) throw new Error(`proxy chặn: thông báo không nói lỗi mạng: ${tail(r.out, 3)}`);
          if (exists(target, 'index.html')) throw new Error('proxy chặn mà vẫn để lại bản cài dở');
          sub.push('proxy chặn: báo lỗi mạng, không cài dở');
        }
      } finally { restore(); child.kill(); }
    }
    return `${isWin ? 'proxy hệ thống (Internet Settings)' : 'HTTPS_PROXY'}: ${sub.join('; ')}`;
  });

  // 7. Tài khoản thường (không quản trị)
  await step('khong-quan-tri', 'Tài khoản thường, không quản trị', async () => {
    if (!ci) return { skip: 'cần --ci: tạo tài khoản thử trên máy' };
    if (isMac) return macStandardUser(pkgZip(false), work);
    if (isWin) return winStandardUser(pkgZip(true), work);
    return { skip: 'chỉ Windows và macOS' };
  });

  // 8. Nói & Viết trên máy chưa hỗ trợ
  await step('noi-viet-chip', 'Nói & Viết trên máy chưa hỗ trợ', async () => {
    const macMajor = isMac ? Number(String(run('sw_vers', ['-productVersion']).stdout).split('.')[0]) : 0;
    const appleChip = isMac && String(run('sysctl', ['-n', 'hw.optional.arm64']).stdout).trim() === '1';
    const unsupported = isWin ? process.arch === 'arm64' : isMac ? (!appleChip || macMajor < 14) : false;
    if (!unsupported) return { skip: `máy ${process.platform} ${process.arch}${isMac ? ` macOS ${macMajor}` : ''} cài được Nói & Viết: luồng cài thật nằm ở install-e2e --noi-viet` };
    const goi = unpack(pkgZip(isWin), path.join(work, 'goi-noi-viet'));
    const target = path.join(work, 'NhipNoiViet');
    const r0 = install(goi, target);
    if (r0.code !== 0 || !/Xong\./.test(r0.out)) throw new Error(`cài Nhịp lỗi trên máy này: ${tail(r0.out)}`);
    const r = isWin ? runCmd(path.join(target, 'Cai-dat-Noi-Viet.cmd'), ['--yes'], { env: env0, cwd: target, input: '' })
      : run('/bin/bash', [path.join(target, 'Cai-dat-Noi-Viet.command')], { env: env0, input: '', timeout: 600000 });
    save('noi-viet-chip.txt', out(r));
    if (r.status === 0) throw new Error('trình cài Nói & Viết báo thành công trên máy chưa hỗ trợ');
    if (!/ARM64|Intel|chip Apple|macOS 14|chua chay duoc|chưa chạy được/i.test(out(r))) throw new Error(`không nói rõ vì sao máy chưa chạy được: ${tail(out(r), 3)}`);
    if (exists(target, 'engine', '.venv')) throw new Error('để lại engine/.venv cài dở');
    const o = await openNhip(target);
    await close(target);
    wipe(goi, target);
    return `từ chối ngay (mã ${r.status}): "${tail(out(r), 1).slice(0, 140)}"; không có engine/.venv; Nhịp vẫn mở sau ${o.secs} s`;
  });

  const md = rep.markdown(`${os.release()} ${process.arch}, Node ${process.version}, ${ci ? 'chế độ CI' : 'chế độ an toàn'}`);
  fs.writeFileSync(path.join(results, 'bao-cao.md'), md);
  if (a.report) fs.writeFileSync(path.resolve(a.report), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
  console.log(`\n${rep.ok ? '✔ Không có tình huống trượt ngoài lỗi đã biết' : '✖ Có tình huống trượt'} · báo cáo: ${path.join(results, 'bao-cao.md')}`);
  return rep.ok ? 0 : 1;
}

/** Proxy HTTP CONNECT tối giản (chạy trong tiến trình con: trình cài chạy đồng bộ thì vòng sự kiện của tiến trình này đứng). */
const PROXY_JS = `
const http = require('http'), net = require('net'), fs = require('fs');
const [port, mode, log] = process.argv.slice(1);
const s = http.createServer((q, r) => { fs.appendFileSync(log, 'HTTP ' + q.url + '\\n'); r.writeHead(mode === 'chan' ? 403 : 501); r.end(); });
s.on('connect', (q, c, head) => {
  fs.appendFileSync(log, 'CONNECT ' + q.url + '\\n');
  if (mode === 'chan') { c.end('HTTP/1.1 403 Forbidden\\r\\n\\r\\n'); return; }
  const [host, p] = q.url.split(':');
  const u = net.connect(Number(p) || 443, host, () => { c.write('HTTP/1.1 200 Connection Established\\r\\n\\r\\n'); if (head && head.length) u.write(head); u.pipe(c); c.pipe(u); });
  u.on('error', () => c.destroy()); c.on('error', () => u.destroy());
});
s.listen(Number(port), '127.0.0.1', () => fs.appendFileSync(log, 'READY\\n'));
`;

/** macOS: tài khoản thường mới (sysadminctl), cài như người dùng đó (tự tải Node.js), mở, gỡ; xoá tài khoản. */
async function macStandardUser(zip, work) {
  if (run('sudo', ['-n', 'true']).status !== 0) return { skip: 'không có sudo không mật khẩu' };
  const user = `nhipthu${rand()}`;
  const pw = `Nt-${crypto.randomBytes(9).toString('base64url')}-1a`;
  const shared = `/Users/Shared/nhip-thu-${rand()}`;
  const home = `/Users/${user}`;
  const asUser = (script, ...args) => run('sudo', ['-n', '-u', user, '-H', '/bin/bash', '-c', script, '_', ...args], { timeout: 15 * 60000 });
  try {
    let r = run('sudo', ['-n', 'sysadminctl', '-addUser', user, '-fullName', 'Nhịp Thử', '-password', pw, '-home', home]);
    if (r.status !== 0) return { skip: `sysadminctl -addUser: ${tail(out(r), 2)}` };
    run('sudo', ['-n', 'createhomedir', '-c', '-u', user]);
    if (String(run('dscl', ['.', '-read', '/Groups/admin', 'GroupMembership']).stdout).split(/\s+/).includes(user)) throw new Error('tài khoản thử lại là quản trị');
    fs.mkdirSync(shared, { recursive: true });
    fs.copyFileSync(zip, path.join(shared, 'Nhip.zip'));
    fs.chmodSync(shared, 0o755); fs.chmodSync(path.join(shared, 'Nhip.zip'), 0o644);
    r = asUser('set -e; cd "$HOME"; rm -rf goi; mkdir goi; ditto -x -k "$1" goi; bash goi/Nhip/Cai-dat-Nhip.command --no-open', path.join(shared, 'Nhip.zip'));
    fs.writeFileSync(path.join(work, 'ket-qua', 'khong-quan-tri.txt'), out(r));
    if (r.status !== 0 || !/Xong\./.test(out(r))) throw new Error(`tài khoản thường cài lỗi (mã ${r.status}): ${tail(out(r))}`);
    const owner = String(run('sudo', ['-n', 'stat', '-f', '%Su', `${home}/Nhip/index.html`]).stdout).trim();
    if (owner !== user) throw new Error(`tệp cài thuộc "${owner}", không phải người dùng`);
    if (run('sudo', ['-n', 'test', '-d', `${home}/Applications/${MAC_APPS[0].name}`]).status !== 0) throw new Error('không có ứng dụng trong ~/Applications của người dùng');
    r = asUser('mkdir -p ~/Nhip/du-lieu && : > ~/Nhip/du-lieu/.khong-mo-trinh-duyet && ~/Nhip/runtime/node ~/Nhip/tools/launch.mjs --khong-mo --tu-tat 60');
    if (r.status !== 0) throw new Error(`mở bằng tài khoản thường lỗi: ${tail(out(r))}`);
    let ok = false;
    for (let i = 0; i < 50 && !ok; i++) {
      const port = Number(String(run('sudo', ['-n', 'cat', `${home}/Nhip/du-lieu/.cong`]).stdout).trim());
      const token = String(run('sudo', ['-n', 'cat', `${home}/Nhip/du-lieu/.token`]).stdout).trim();
      ok = !!port && await probe(port, token) === 'nhip';
      if (!ok) await sleep(400);
    }
    if (!ok) throw new Error('Nhịp của tài khoản thường không trả lời');
    r = asUser('~/Nhip/runtime/node ~/goi/Nhip/tools/install.mjs --uninstall --yes --xoa-du-lieu');
    if (run('sudo', ['-n', 'test', '-e', `${home}/Nhip/index.html`]).status === 0) throw new Error(`gỡ bằng tài khoản thường chưa sạch: ${tail(out(r))}`);
    return 'tài khoản thường mới (không thuộc nhóm admin): tự tải Node.js, cài vào ~/Nhip, ứng dụng ở ~/Applications, mở, gỡ; không hỏi mật khẩu quản trị';
  } finally {
    run('sudo', ['-n', 'pkill', '-u', user]);
    await sleep(1000);
    run('sudo', ['-n', 'pkill', '-9', '-u', user]);
    run('sudo', ['-n', 'sysadminctl', '-deleteUser', user]);
    fs.rmSync(shared, { recursive: true, force: true });
  }
}

/**
 * Bọc lệnh chạy bằng tài khoản thử. Start-Process -Credential (Windows PowerShell 5.1) chuyển biến môi trường của tài khoản gọi
 * (USERPROFILE, LOCALAPPDATA, TEMP của quản trị) sang tiến trình con: đặt lại theo hồ sơ của tài khoản thử, như khi người đó tự
 * đăng nhập rồi nhấp đúp. USERPROFILE lấy trước (theo mã đăng nhập), các thư mục còn lại suy từ nó.
 */
const AS_USER_CMD = [
  '@echo off',
  'for /f "usebackq delims=" %%p in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetFolderPath(\'UserProfile\')"`) do set "USERPROFILE=%%p"',
  'for /f "usebackq delims=" %%p in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetFolderPath(\'LocalApplicationData\')"`) do set "LOCALAPPDATA=%%p"',
  'for /f "usebackq delims=" %%p in (`powershell -NoProfile -NonInteractive -Command "[Environment]::GetFolderPath(\'ApplicationData\')"`) do set "APPDATA=%%p"',
  'set "TEMP=%LOCALAPPDATA%\\Temp"',
  'set "TMP=%LOCALAPPDATA%\\Temp"',
  'if not exist "%TEMP%" mkdir "%TEMP%"',
  'call %*',
  '',
].join('\r\n');

/** Windows: tài khoản thường mới (net user, nhóm Users), chạy Cai-dat-Nhip.cmd bằng tài khoản đó, mở, gỡ; xoá tài khoản. */
async function winStandardUser(zip, work) {
  const user = `nhipthu${rand()}`.slice(0, 20);
  // 14 ký tự: dài hơn thì net user /add hỏi xác nhận (Y/N) cho máy Windows cũ và dừng vì không có ai trả lời
  const pw = `Nt!${crypto.randomBytes(4).toString('hex')}aA1`;
  const shared = path.join(process.env.PUBLIC || 'C:\\Users\\Public', `nhip-thu-${rand()}`);
  const env = { ...process.env, U: user, PW: pw, D: shared };
  const wrapper = path.join(shared, 'chay-bang-tai-khoan-thu.cmd');
  const ps = (script, extra = {}, timeout = 20 * 60000) => powershell(`$ErrorActionPreference = 'Stop'
$cred = New-Object Management.Automation.PSCredential($env:U, (ConvertTo-SecureString $env:PW -AsPlainText -Force))
${script}`, { env: { ...env, ...extra }, timeout });
  /** Chạy <file> <args> bằng tài khoản thử, ghi kết quả vào <log>; trả mã thoát (kết quả của powershell). */
  const asUser = (file, args, log, waitMs = 1200000) => ps(`$p = Start-Process -FilePath $env:ComSpec -ArgumentList ('/d /s /c ""' + $env:W + '" "' + $env:F + '" ' + $env:A + ' < nul > "' + $env:L + '" 2>&1"') -Credential $cred -LoadUserProfile -WorkingDirectory $env:D -WindowStyle Hidden -PassThru
if (-not $p.WaitForExit(${waitMs})) { $p.Kill(); throw 'quá thời gian chờ' }
exit $p.ExitCode`, { W: wrapper, F: file, A: args, L: log });
  try {
    let r = powershell('net user $env:U $env:PW /add /comment:"Nhip kiem thu" | Out-Null; if ($LASTEXITCODE) { exit $LASTEXITCODE }; Start-Service seclogon -ErrorAction SilentlyContinue', { env });
    if (r.status !== 0) return { skip: `net user /add: ${tail(out(r), 2)}` };
    fs.mkdirSync(shared, { recursive: true });
    if (run(WIN_TAR, ['-xf', zip], { cwd: shared }).status !== 0) throw new Error('không giải nén được gói vào thư mục chung');
    fs.writeFileSync(wrapper, AS_USER_CMD);
    run('icacls', [shared, '/grant', '*S-1-1-0:(OI)(CI)M', '/T', '/Q']);
    const goi = path.join(shared, 'Nhip');
    const log1 = path.join(shared, 'cai-dat.txt');
    r = asUser(path.join(goi, 'Cai-dat-Nhip.cmd'), '--no-open', log1);
    const text = readText(log1);
    fs.writeFileSync(path.join(work, 'ket-qua', 'khong-quan-tri.txt'), `${text}\n${out(r)}`);
    // Trình cài chưa chạy được dòng nào: máy CI không cho chạy tiến trình bằng tài khoản khác (dịch vụ seclogon, quyền đăng nhập)
    if (!text) return { skip: `máy CI không chạy được tiến trình bằng tài khoản khác: ${tail(out(r), 2) || 'không rõ lý do'}` };
    if (r.status !== 0 || !/Xong\./.test(text)) throw new Error(`tài khoản thường cài lỗi (mã ${r.status}): ${tail(text)}`);
    const prof = powershell("$sid = (New-Object Security.Principal.NTAccount($env:U)).Translate([Security.Principal.SecurityIdentifier]).Value; [Console]::Out.Write((Get-CimInstance Win32_UserProfile -Filter \"SID='$sid'\").LocalPath)", { env });
    const home = String(prof.stdout || '').trim();
    if (!home) throw new Error('không thấy thư mục hồ sơ của tài khoản thử');
    const target = path.join(home, 'AppData', 'Local', 'Programs', 'Nhip');
    if (!exists(target, 'index.html') || !exists(target, 'runtime', 'node.exe')) throw new Error(`không thấy bản cài ở ${target}`);
    const desk = path.join(home, 'Desktop', LNK);
    if (!fs.existsSync(desk)) throw new Error(`không có lối tắt trên Desktop của người dùng (${desk})`);
    // Trình mở chỉ thoát 0 khi máy chủ đã trả lời đúng mã thông báo
    const log2 = path.join(shared, 'mo.txt');
    fs.mkdirSync(path.join(target, 'du-lieu'), { recursive: true });
    fs.writeFileSync(path.join(target, 'du-lieu', '.khong-mo-trinh-duyet'), 'test\n');
    r = asUser(path.join(target, 'runtime', 'node.exe'), `"${path.join(target, 'tools', 'launch.mjs')}" --khong-mo --tu-tat 60`, log2, 120000);
    if (r.status !== 0) throw new Error(`mở bằng tài khoản thường lỗi (mã ${r.status}): ${tail(readText(log2) || out(r))}`);
    let alive = false;
    for (let i = 0; i < 25 && !alive; i++) {
      const port = Number(readText(path.join(target, 'du-lieu', '.cong')));
      alive = !!port && await probe(port, readText(path.join(target, 'du-lieu', '.token'))) === 'nhip';
      if (!alive) await sleep(400);
    }
    if (alive) await stopRunning(target).catch(() => {});
    const log3 = path.join(shared, 'go-cai-dat.txt');
    r = asUser(path.join(target, 'Go-cai-dat-Nhip.cmd'), '--yes', log3);
    for (let i = 0; i < 20 && exists(target, 'index.html'); i++) await sleep(500);
    if (exists(target, 'index.html')) throw new Error(`gỡ bằng tài khoản thường chưa sạch: ${tail(readText(log3) || out(r))}`);
    return `tài khoản thường mới (nhóm Users): Cai-dat-Nhip.cmd cài vào %LOCALAPPDATA%\\Programs\\Nhip, lối tắt trên Desktop của người đó, mở được${alive ? '' : ' (máy chủ dừng khi phiên chạy thử đóng)'}, Go-cai-dat-Nhip.cmd gỡ; không cần quyền quản trị`;
  } finally {
    powershell("try { $sid = (New-Object Security.Principal.NTAccount($env:U)).Translate([Security.Principal.SecurityIdentifier]).Value; Get-CimInstance Win32_UserProfile -Filter \"SID='$sid'\" | Remove-CimInstance } catch {}; net user $env:U /delete | Out-Null", { env });
    fs.rmSync(shared, { recursive: true, force: true });
  }
}

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
if (process.argv[1] && real(process.argv[1]).toLowerCase() === real(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().then((c) => { process.exitCode = c; }, (e) => { console.error(`Lỗi: ${e.stack || e.message}`); process.exitCode = 1; });
}
