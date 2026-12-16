/**
 * Cài và gỡ trên macOS, kiểm được từ Windows/Linux (không có máy Mac):
 * - dialog.mjs: nhánh macOS tôn trọng timeoutMs (quá hạn: trả nút mặc định, không hỏi trên dòng lệnh); alert chuyển timeoutMs.
 * - install.mjs: parsePs/leftoverPids (đường dẫn kiểu macOS, Nhip2 không dính Nhip), killTree POSIX, macAppPointsTo/removeMacApps
 *   (thư mục cài đã mất: chỉ dọn ứng dụng trỏ đúng nó), nodeFor chỉ nhận node chạy được, LSMinimumSystemVersion 13.5.
 * - tools/mac/cai-dat.sh chạy thật bằng bash (Git Bash trên Windows) với curl, uname, sw_vers, shasum, sysctl giả đặt đầu PATH:
 *   sai SHA, node không chạy, macOS cũ, Rosetta, thiếu quyền thư mục. cai-noi-viet.sh: cú pháp và các bước kiểm lỗi.
 *   Phần chỉ có trên máy Mac thật (osascript, lsregister, Gatekeeper, ps của macOS) không kiểm được ở đây.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { choose, alert, _seam } from '../lib/dialog.mjs';
import { parsePs, leftoverPids, killTree, macAppPointsTo, removeMacApps, nodeFor, makeMacApps, MAC_APPS } from '../install.mjs';
import { MAC_UNINSTALL, MAC_INSTALL } from '../package.mjs';
import { ROOT } from '../lib/content.mjs';

const isWin = process.platform === 'win32';
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
// Lệnh giả và script (bắt đầu bằng #!) phải chạy được: không dựa vào umask hay hệ tệp của máy chạy test
const put = (root, rel, text = 'x') => {
  const f = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  if (String(text).startsWith('#!')) fs.chmodSync(f, 0o755);
  return f;
};
const rmrf = (d) => fs.rmSync(d, { recursive: true, force: true });

// ---------- 1. dialog.mjs ----------

async function withSeam(platform, spawn, fn) {
  const old = { ..._seam };
  const oldAuto = process.env.NHIP_DIALOG_AUTO;
  delete process.env.NHIP_DIALOG_AUTO;
  _seam.platform = platform; _seam.spawn = spawn;
  try { return await fn(); } finally { Object.assign(_seam, old); if (oldAuto !== undefined) process.env.NHIP_DIALOG_AUTO = oldAuto; }
}

test('dialog macOS: quá hạn (ETIMEDOUT) trả nút mặc định, truyền timeoutMs cho osascript, không hỏi lại trên dòng lệnh', async () => {
  const calls = [];
  const spawn = (cmd, args, opts) => { calls.push({ cmd, timeout: opts.timeout }); return { status: null, signal: 'SIGTERM', error: Object.assign(new Error('spawnSync osascript ETIMEDOUT'), { code: 'ETIMEDOUT' }), stdout: '' }; };
  await withSeam('darwin', spawn, async () => {
    const got = await choose('Lỗi?', ['Mở nhật ký', 'Đóng'], { def: 1, cancel: 1, timeoutMs: 4321 });
    assert.equal(got, 'Đóng');
    assert.equal(calls.length, 1, 'chỉ gọi osascript một lần (không rơi xuống askConsole rồi gọi lại)');
    assert.equal(calls[0].cmd, 'osascript');
    assert.equal(calls[0].timeout, 4321);
  });
});

test('dialog macOS: không có timeoutMs thì giữ hạn 24 giờ; alert chuyển timeoutMs tới osascript', async () => {
  const seen = [];
  const spawn = (cmd, args, opts) => { seen.push(opts.timeout); return { status: 0, stdout: '0\n' }; };
  await withSeam('darwin', spawn, async () => {
    await choose('Hỏi?', ['A', 'B'], {});
    await alert('Thông báo', { kind: 'error', timeoutMs: 600000 });
  });
  assert.equal(seen[0], 24 * 3600 * 1000);
  assert.equal(seen[1], 600000);
});

test('dialog macOS: bấm nút trả đúng nhãn; osascript lỗi (không phải quá hạn) vẫn rơi xuống hỏi dòng lệnh (không TTY: mặc định)', async () => {
  await withSeam('darwin', () => ({ status: 0, stdout: '1\n' }), async () => {
    assert.equal(await choose('?', ['A', 'B'], { def: 0 }), 'B');
  });
  await withSeam('darwin', () => ({ status: 1, stdout: '', stderr: 'boom' }), async () => {
    assert.equal(await choose('?', ['A', 'B'], { def: 0 }), 'A');
  });
});

// ---------- 2. ps, tiến trình còn sót ----------

const PS_COMM = `
    1     0 /sbin/launchd
  501     1 /Users/x/Nhip/runtime/node
  502   501 /Users/x/Nhip/engine/.venv/bin/python
  503   502 /opt/homebrew/Cellar/python@3.12/3.12.5/Frameworks/Python.framework/Versions/3.12/Resources/Python.app/Contents/MacOS/Python
  600     1 /Users/x/Nhip2/runtime/node
  601     1 /usr/local/bin/node
  602     1 /Applications/Visual Studio Code.app/Contents/MacOS/Electron
  603     1 /usr/local/bin/node
  700     1 /Users/x/My Apps/Nhip/runtime/node
  900     1 /usr/bin/Terminal
  901   900 /bin/bash
  902   901 /usr/local/bin/node
`;
const PS_ARGS = `
    1 /sbin/launchd
  501 /Users/x/Nhip/runtime/node /Users/x/Nhip/tools/server.mjs --tu-tat
  502 /Users/x/Nhip/engine/.venv/bin/python -m uvicorn app
  503 /opt/homebrew/Cellar/python@3.12/3.12.5/Frameworks/Python.framework/Versions/3.12/Resources/Python.app/Contents/MacOS/Python -m uvicorn app
  600 /Users/x/Nhip2/runtime/node /Users/x/Nhip2/tools/server.mjs
  601 /usr/local/bin/node /Users/x/Nhip/tools/launch.mjs
  602 /Applications/Visual Studio Code.app/Contents/MacOS/Electron /Users/x/Nhip/tools/install.mjs
  603 /usr/local/bin/node /Users/x/Nhip2/tools/launch.mjs
  700 /Users/x/My Apps/Nhip/runtime/node /Users/x/My Apps/Nhip/tools/server.mjs
  900 /usr/bin/Terminal
  901 /bin/bash /Users/x/Nhip/Go-cai-dat-Nhip.command
  902 /usr/local/bin/node /Users/x/Nhip/tools/install.mjs --uninstall
`;

test('parsePs: ghép comm (có dấu cách) và args theo pid, cùng dạng { pid, ppid, exe, cmd } với bản Windows', () => {
  const procs = parsePs(PS_COMM, PS_ARGS);
  assert.equal(procs.length, 12);
  const p = (pid) => procs.find((x) => x.pid === pid);
  assert.deepEqual(p(501), { pid: 501, ppid: 1, exe: '/Users/x/Nhip/runtime/node', cmd: '/Users/x/Nhip/runtime/node /Users/x/Nhip/tools/server.mjs --tu-tat' });
  assert.equal(p(602).exe, '/Applications/Visual Studio Code.app/Contents/MacOS/Electron');
  assert.equal(p(700).exe, '/Users/x/My Apps/Nhip/runtime/node');
  assert.equal(p(503).ppid, 502);
  assert.deepEqual(parsePs('', ''), []);
  assert.deepEqual(parsePs('rác\n\n  x y z\n', 'rác'), []);
});

test('leftoverPids (macOS): tệp chạy trong thư mục cài, hoặc node/python có dòng lệnh trỏ <cài>/tools/, kèm cây con; Nhip2 và chương trình khác không dính', () => {
  const procs = parsePs(PS_COMM, PS_ARGS);
  const { hit, top } = leftoverPids(procs, ['/Users/x/Nhip'], 902);
  // 501 (runtime/node của cài), 502 (python .venv), 503 (con của 502, Python ngoài thư mục cài), 601 (node + launch.mjs của cài)
  assert.deepEqual([...hit].sort((a, b) => a - b), [501, 502, 503, 601]);
  assert.deepEqual([...top].sort((a, b) => a - b), [501, 601], 'chỉ tắt gốc cây; con đi theo');
  for (const pid of [600, 603, 602, 700, 900, 901, 902, 1]) assert.ok(!hit.includes(pid), `không đụng ${pid}`);
});

test('leftoverPids: không bao giờ chọn chính mình và tổ tiên, dù nằm trong thư mục cài', () => {
  const procs = parsePs(PS_COMM, PS_ARGS);
  // chính mình là 503: tổ tiên 502, 501 (cùng nằm trong thư mục cài) được giữ
  const { hit } = leftoverPids(procs, ['/Users/x/Nhip'], 503);
  assert.ok(!hit.includes(503) && !hit.includes(502) && !hit.includes(501));
  assert.deepEqual([...hit].sort((a, b) => a - b), [601, 902]);
});

test('leftoverPids: dấu phân cách Windows và chữ hoa/thường vẫn khớp; thư mục có dấu cách khớp theo ranh giới', () => {
  const win = [
    { pid: 10, ppid: 1, exe: 'C:\\Users\\X\\AppData\\Local\\Programs\\Nhip\\runtime\\node.exe', cmd: '' },
    { pid: 11, ppid: 1, exe: 'C:\\Users\\X\\AppData\\Local\\Programs\\Nhip2\\runtime\\node.exe', cmd: '' },
    { pid: 12, ppid: 1, exe: 'c:\\program files\\nodejs\\node.exe', cmd: '"c:\\program files\\nodejs\\node.exe" "C:\\Users\\X\\AppData\\Local\\Programs\\Nhip\\tools\\launch.mjs"' },
    { pid: 13, ppid: 1, exe: 'C:\\Windows\\notepad.exe', cmd: 'notepad C:\\Users\\X\\AppData\\Local\\Programs\\Nhip\\tools\\x.mjs' },
  ];
  const { hit } = leftoverPids(win, ['c:\\users\\x\\appdata\\local\\programs\\nhip'], 999);
  assert.deepEqual(hit.sort((a, b) => a - b), [10, 12]);
  const sp = leftoverPids(parsePs(PS_COMM, PS_ARGS), ['/Users/x/My Apps/Nhip'], 999);
  assert.deepEqual(sp.hit, [700]);
});

test('killTree (POSIX): SIGTERM cho cả cây, con trước; còn sống sau hạn thì SIGKILL', () => {
  const procs = [{ pid: 50, ppid: 1 }, { pid: 51, ppid: 50 }, { pid: 52, ppid: 51 }, { pid: 60, ppid: 1 }];
  const sent = [];
  const stubborn = new Set([52]);
  const dead = new Set();
  const send = (p, sig) => {
    if (sig === 0) { if (dead.has(p)) throw Object.assign(new Error('ESRCH'), { code: 'ESRCH' }); return true; }
    sent.push(`${p}:${sig}`);
    if (sig === 'SIGKILL' || !stubborn.has(p)) dead.add(p);
    return true;
  };
  killTree(50, { send, procs: () => procs, waitMs: 150, win: false });
  assert.deepEqual(sent, ['52:SIGTERM', '51:SIGTERM', '50:SIGTERM', '52:SIGKILL']);
});

// ---------- 3. ứng dụng macOS còn sót khi thư mục cài đã mất ----------

const plist = (where, id = 'vn.nhip.toeic') => `<plist><dict><key>CFBundleIdentifier</key><string>${id}</string>${where === null ? '' : `<key>NhipThuMucCai</key><string>${where}</string>`}</dict></plist>`;

test('macAppPointsTo: khớp đúng thư mục cài; Nhip2 không dính Nhip; strict từ chối ứng dụng không ghi thư mục', () => {
  assert.equal(macAppPointsTo(plist('/Users/x/Nhip'), '/Users/x/Nhip'), true);
  assert.equal(macAppPointsTo(plist('/Users/x/Nhip/'), '/Users/x/Nhip'), true);
  assert.equal(macAppPointsTo(plist('/Users/x/Nhip2'), '/Users/x/Nhip'), false);
  assert.equal(macAppPointsTo(plist('/Users/x/Nhip'), '/Users/x/Nhip2'), false);
  assert.equal(macAppPointsTo(plist('/Users/x/A &amp; B/Nhip'), '/Users/x/A & B/Nhip'), true);
  assert.equal(macAppPointsTo(plist(null), '/Users/x/Nhip'), true, 'bản cũ không ghi thư mục: gỡ khi cài còn (hành vi cũ)');
  assert.equal(macAppPointsTo(plist(null), '/Users/x/Nhip', { strict: true }), false);
});

test('removeMacApps({ strict }): thư mục cài đã mất thì chỉ dọn ứng dụng trỏ đúng nó; ứng dụng trỏ nơi khác, không ghi, hay không phải của Nhịp giữ nguyên', () => {
  const apps = tmp('nhip-apps-');
  try {
    const [open, uninst] = MAC_APPS.map((a) => a.name);
    put(apps, `${open}/Contents/Info.plist`, plist('/Users/x/Nhip'));
    put(apps, `${uninst}/Contents/Info.plist`, plist('/Users/x/Nhip2', 'vn.nhip.toeic.go-cai-dat'));
    const gone = removeMacApps('/Users/x/Nhip', { appsDir: apps, strict: true });
    assert.deepEqual(gone.map((p) => path.basename(p)), [open]);
    assert.ok(!fs.existsSync(path.join(apps, open)));
    assert.ok(fs.existsSync(path.join(apps, uninst)), 'ứng dụng trỏ vào Nhip2 còn nguyên');
    // ứng dụng không ghi thư mục, hoặc không phải của Nhịp: strict không đụng
    put(apps, `${open}/Contents/Info.plist`, plist(null));
    assert.deepEqual(removeMacApps('/Users/x/Nhip', { appsDir: apps, strict: true }), []);
    put(apps, `${open}/Contents/Info.plist`, plist('/Users/x/Nhip', 'com.khac.app'));
    assert.deepEqual(removeMacApps('/Users/x/Nhip', { appsDir: apps, strict: true }), []);
    assert.ok(fs.existsSync(path.join(apps, open)));
  } finally { rmrf(apps); }
});

test('ứng dụng macOS: Info.plist ghi LSMinimumSystemVersion 13.5 (Node.js 24)', () => {
  const target = tmp('nhip-t-'), apps = tmp('nhip-a-');
  try {
    put(target, 'assets/nhip.ico', fs.readFileSync(path.join(ROOT, 'assets', 'nhip.ico')));
    fs.writeFileSync(path.join(target, 'assets', 'nhip.ico'), fs.readFileSync(path.join(ROOT, 'assets', 'nhip.ico')));
    const made = makeMacApps(target, { appsDir: apps, node: '/usr/local/bin/node' });
    assert.equal(made.length, 2);
    for (const app of made) assert.match(fs.readFileSync(path.join(app, 'Contents', 'Info.plist'), 'utf8'), /<key>LSMinimumSystemVersion<\/key><string>13\.5<\/string>/);
  } finally { rmrf(target); rmrf(apps); }
});

// ---------- 4. nodeFor chỉ nhận node chạy được ----------

test('nodeFor({ check }): runtime/node hỏng thì dùng node trên PATH; chạy được thì dùng nó; không có thì node', () => {
  const t = tmp('nhip-nf-');
  try {
    const name = isWin ? 'node.exe' : 'node';
    assert.equal(nodeFor(t, { check: true }), 'node');
    put(t, `runtime/${name}`, 'không phải chương trình');
    assert.equal(nodeFor(t, { check: true }), 'node', 'tệp hỏng bị bỏ');
    assert.equal(nodeFor(t, { check: false }), path.join(t, 'runtime', name), 'Windows giữ cách cũ: không thử chạy');
    fs.copyFileSync(process.execPath, path.join(t, 'runtime', name));
    fs.chmodSync(path.join(t, 'runtime', name), 0o755);
    assert.equal(nodeFor(t, { check: true }), path.join(t, 'runtime', name));
  } finally { rmrf(t); }
});

// ---------- 5. tệp .command và script macOS ----------

const BASH = (() => {
  if (process.env.NHIP_TEST_BASH) return process.env.NHIP_TEST_BASH;
  if (!isWin) return 'bash';
  for (const p of ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe']) if (fs.existsSync(p)) return p;
  return null; // "bash" trên Windows có thể là WSL, không dùng
})();
/**
 * Chạy bash <args> với thư mục lệnh giả đặt ĐẦU PATH. Git Bash tự đặt /mingw64/bin, /usr/bin lên đầu PATH lúc khởi động (curl, uname
 * thật thắng), nên PATH được đặt lại bên trong bash, sau khi nó đã khởi động.
 */
function bashStub(stub, args, opts) {
  const wrap = 'if command -v cygpath >/dev/null 2>&1; then S="$(cygpath -u "$NHIP_STUB")"; else S="$NHIP_STUB"; fi; PATH="$S:$PATH"; exec bash "$@"';
  return spawnSync(BASH, ['-c', wrap, '_', ...args], { ...opts, env: { ...(opts.env || process.env), NHIP_STUB: stub } });
}
const needBash = BASH ? false : 'không thấy Git Bash (đặt NHIP_TEST_BASH=<đường dẫn bash>)';

test('MAC_UNINSTALL, MAC_INSTALL: cú pháp bash đúng; trình gỡ chỉ dùng runtime/node khi chạy được, không thì node trên máy', { skip: needBash }, () => {
  const d = tmp('nhip-cmd-');
  try {
    put(d, 'go.command', MAC_UNINSTALL);
    put(d, 'cai.command', MAC_INSTALL);
    for (const f of ['go.command', 'cai.command']) {
      const r = spawnSync(BASH, ['-n', f], { cwd: d, encoding: 'utf8' });
      assert.equal(r.status, 0, `${f}: ${r.stderr}`);
    }
    assert.match(MAC_UNINSTALL, /"\$N" -e 0/);
    assert.match(MAC_UNINSTALL, /command -v node/);
    // Chạy thật: runtime/node hỏng (thoát 1 khi -e) thì phải rơi xuống node giả trên PATH
    const stub = path.join(d, 'stub'); fs.mkdirSync(stub);
    put(stub, 'node', '#!/bin/bash\necho "NODE-TREN-MAY $*"\n');
    put(d, 'runtime/node', '#!/bin/bash\nexit 1\n');
    put(d, 'tools/install.mjs', '');
    const r = bashStub(stub, ['go.command', '--yes'], { cwd: d, encoding: 'utf8' });
    assert.match(r.stdout, /NODE-TREN-MAY .*install\.mjs --target .* --uninstall --hoi --yes/, `${r.stdout}${r.stderr}`);
  } finally { rmrf(d); }
});

test('Gói macOS: hướng dẫn Gatekeeper (Open Anyway, xattr, bash) trong PHIEN-BAN.txt và huong-dan.html', () => {
  const html = fs.readFileSync(path.join(ROOT, 'huong-dan.html'), 'utf8');
  const pk = fs.readFileSync(path.join(ROOT, 'tools', 'package.mjs'), 'utf8');
  for (const t of [html, pk]) {
    assert.match(t, /xattr -dr com\.apple\.quarantine/);
    assert.match(t, /Open Anyway/);
    assert.match(t, /13\.5/);
  }
  assert.match(html, /bash Cai-dat-Nhip\.command/);
});

test('cai-noi-viet.sh: cú pháp đúng, curl có hạn, Rosetta, mỗi bước của install_uv tự kiểm lỗi', { skip: needBash }, () => {
  const f = 'tools/mac/cai-noi-viet.sh';
  assert.equal(spawnSync(BASH, ['-n', f], { cwd: ROOT, encoding: 'utf8' }).status, 0);
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  assert.match(s, /curl -fsSL --connect-timeout 20 --max-time 900 --retry 2/);
  assert.match(s, /hw\.optional\.arm64/);
  assert.match(s, /tar -xzf "\$tmp\/\$name" -C "\$tmp" \|\| \{/);
  assert.match(s, /mkdir -p "\$HOME\/\.local\/bin" \|\| \{/);
  assert.match(s, /install -m 755 [^\n]+ \|\| \{/);
  // Báo sớm máy chưa hỗ trợ (thư viện trong uv.lock chỉ có bản macOS arm64, macOS 14+)
  assert.match(s, /check_mac \|\| exit 1/);
  const lock = fs.readFileSync(path.join(ROOT, 'engine', 'uv.lock'), 'utf8');
  assert.doesNotMatch(lock, /onnxruntime-[^"]+-cp312-cp312-macosx_[^"]+_x86_64\.whl/, 'nếu onnxruntime có lại bản Mac Intel thì bỏ chặn Mac Intel');
  assert.match(lock, /onnxruntime-[^"]+-cp312-cp312-macosx_14_0_arm64\.whl/, 'mốc macOS 14 lấy theo bản onnxruntime trong uv.lock');
  const cmd = fs.readFileSync(path.join(ROOT, 'Cai-dat-Noi-Viet.cmd'), 'latin1');
  assert.match(cmd, /if \/i "%ARCH%"=="ARM64"/);
  assert.doesNotMatch(lock, /ctranslate2-[^"]+-cp312-cp312-win_arm64\.whl/, 'nếu ctranslate2 có bản Windows ARM64 thì bỏ chặn');
});

// ---------- 6. cai-dat.sh chạy thật với lệnh giả ----------

const nodeVer = (arch = 'arm64') => `node-v24.1.0-darwin-${arch}`;

/** Dựng gói giả + thư mục lệnh giả; chạy cai-dat.sh; trả { r, pkg, log, out }. */
function runCaiDat(opt = {}) {
  const root = tmp('nhip-sh-');
  const pkg = path.join(root, 'goi'), stub = path.join(root, 'stub'), log = path.join(root, 'stub.log');
  fs.mkdirSync(stub, { recursive: true });
  put(pkg, 'tools/mac/cai-dat.sh', fs.readFileSync(path.join(ROOT, 'tools', 'mac', 'cai-dat.sh'), 'utf8'));
  if (!opt.noInstallMjs) put(pkg, 'tools/install.mjs', '// giả');
  else fs.mkdirSync(path.join(pkg, 'tools'), { recursive: true });
  // node giả: -e thoát theo NODE_OK_EXIT; còn lại in dấu đã chạy trình cài
  const fakeNode = '#!/bin/bash\nif [ "$1" = "-e" ]; then exit "${NODE_OK_EXIT:-0}"; fi\necho "INSTALL-RAN $*"\n';
  // tarball giả như nodejs.org: <tên>/bin/node + <tên>/LICENSE
  const tgz = path.join(root, 'node.tgz');
  const src = path.join(root, 'tgz-src');
  const NODE_VER = nodeVer(opt.arch);
  put(src, `${NODE_VER}/bin/node`, fakeNode);
  put(src, `${NODE_VER}/LICENSE`, 'MIT');
  const mk = spawnSync(BASH, ['-c', `tar -czf node.tgz -C tgz-src ${NODE_VER}`], { cwd: root, encoding: 'utf8' });
  assert.equal(mk.status, 0, mk.stderr);
  put(root, 'SHASUMS256.txt', `goodsum  ${NODE_VER}.tar.gz\n`);
  put(stub, 'curl', `#!/bin/bash
echo "curl $*" >> "$STUB_LOG"
out=""; url=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift ;; http*) url="$1" ;; esac; shift; done
[ "\${FAKE_CURL_FAIL:-}" = 1 ] && exit 22
case "$url" in *SHASUMS256.txt) cp "$FAKE_SHASUMS" "$out" ;; *) cp "$FAKE_TARBALL" "$out" ;; esac
`);
  put(stub, 'uname', '#!/bin/bash\nif [ "$1" = "-m" ]; then echo "${FAKE_UNAME:-arm64}"; else echo Darwin; fi\n');
  put(stub, 'sw_vers', '#!/bin/bash\necho "${FAKE_SWVERS:-14.5}"\n');
  put(stub, 'shasum', '#!/bin/bash\necho "${FAKE_SHA:-goodsum}  $3"\n');
  put(stub, 'sysctl', '#!/bin/bash\n[ -n "${FAKE_ARM64:-}" ] && { echo "$FAKE_ARM64"; exit 0; }\nexit 1\n');
  put(stub, 'node', '#!/bin/bash\nif [ "$1" = "-e" ]; then exit "${SYS_NODE_EXIT:-1}"; fi\necho "SYSTEM-NODE-RAN $*"\n');
  put(stub, 'ls', '#!/bin/bash\n[ "${FAKE_LS_FAIL:-}" = 1 ] && exit 1\nexec /usr/bin/ls "$@"\n');
  if (opt.runtime) put(pkg, 'runtime/node', opt.runtime), put(pkg, 'runtime/LICENSE', 'MIT');
  const env = {
    ...process.env, STUB_LOG: path.join(root, 'stub.log').replace(/\\/g, '/'),
    FAKE_SHASUMS: path.join(root, 'SHASUMS256.txt').replace(/\\/g, '/'), FAKE_TARBALL: tgz.replace(/\\/g, '/'),
    NODE_OK_EXIT: '0', SYS_NODE_EXIT: '1', ...(opt.env || {}),
  };
  const r = bashStub(stub, ['goi/tools/mac/cai-dat.sh', '--no-open'], { cwd: root, encoding: 'utf8', env, timeout: 60000 });
  const out = `${r.stdout || ''}${r.stderr || ''}`;
  return { r, out, pkg, root, curlLog: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', hasRuntime: fs.existsSync(path.join(pkg, 'runtime', 'node')) };
}

test('cai-dat.sh: tải, SHA khớp, node chạy được → chép runtime/node, chạy trình cài; curl có hạn thời gian và thử lại', { skip: needBash }, () => {
  const t = runCaiDat();
  try {
    assert.equal(t.r.status, 0, t.out);
    assert.match(t.out, /Đã tải .* \(mã SHA-256 khớp\)/);
    assert.match(t.out, /INSTALL-RAN tools\/install\.mjs --no-open/);
    assert.ok(t.hasRuntime && fs.existsSync(path.join(t.pkg, 'runtime', 'LICENSE')));
    assert.match(t.curlLog, /--connect-timeout 20 --max-time 120 --retry 2 .*SHASUMS256\.txt/);
    assert.match(t.curlLog, /--connect-timeout 20 --max-time 900 --retry 2 .*\.tar\.gz/);
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: SHA không khớp → không còn runtime/node, báo đúng nguyên nhân (không đổ cho mạng), exit 1', { skip: needBash }, () => {
  const t = runCaiDat({ env: { FAKE_SHA: 'badsum' } });
  try {
    assert.equal(t.r.status, 1, t.out);
    assert.ok(!t.hasRuntime, 'không để lại runtime/node');
    assert.ok(!fs.existsSync(path.join(t.pkg, 'runtime', 'LICENSE')));
    assert.match(t.out, /SHA-256 không khớp/);
    assert.match(t.out, /không đúng mã SHA-256/);
    assert.doesNotMatch(t.out, /lỗi mạng/);
    assert.doesNotMatch(t.out, /Đã tải/);
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: SHA không khớp nhưng có Node.js hợp lệ trên máy → dùng nó', { skip: needBash }, () => {
  const t = runCaiDat({ env: { FAKE_SHA: 'badsum', SYS_NODE_EXIT: '0' } });
  try {
    assert.equal(t.r.status, 0, t.out);
    assert.match(t.out, /SYSTEM-NODE-RAN tools\/install\.mjs/);
    assert.ok(!t.hasRuntime);
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: mạng hỏng → báo lỗi mạng, không có runtime/node', { skip: needBash }, () => {
  const t = runCaiDat({ env: { FAKE_CURL_FAIL: '1' } });
  try {
    assert.equal(t.r.status, 1, t.out);
    assert.match(t.out, /lỗi mạng/);
    assert.ok(!t.hasRuntime);
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: node vừa tải không chạy được → xoá runtime/node, báo không phải lỗi mạng, exit 1', { skip: needBash }, () => {
  const t = runCaiDat({ env: { NODE_OK_EXIT: '1' } });
  try {
    assert.equal(t.r.status, 1, t.out);
    assert.ok(!t.hasRuntime && !fs.existsSync(path.join(t.pkg, 'runtime', 'LICENSE')), 'runtime/node và LICENSE đã bị xoá');
    assert.match(t.out, /không chạy được trên macOS/);
    assert.match(t.out, /Mạng không có vấn đề/);
    assert.doesNotMatch(t.out, /INSTALL-RAN/);
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: runtime/node có sẵn mà hỏng → xoá, rơi xuống tải/Node.js trên máy; trình cài không thấy runtime/node hỏng', { skip: needBash }, () => {
  const t = runCaiDat({ runtime: '#!/bin/bash\nexit 1\n', env: { FAKE_CURL_FAIL: '1', SYS_NODE_EXIT: '0' } });
  try {
    assert.equal(t.r.status, 0, t.out);
    assert.match(t.out, /runtime\/node không chạy được/);
    assert.match(t.out, /SYSTEM-NODE-RAN/);
    assert.ok(!t.hasRuntime, 'runtime/node hỏng đã bị xoá trước khi trình cài chép gói');
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: runtime/node có sẵn và chạy được → dùng luôn, không tải', { skip: needBash }, () => {
  const t = runCaiDat({ runtime: '#!/bin/bash\nif [ "$1" = "-e" ]; then exit 0; fi\necho "RUNTIME-RAN $*"\n' });
  try {
    assert.equal(t.r.status, 0, t.out);
    assert.match(t.out, /RUNTIME-RAN tools\/install\.mjs/);
    assert.equal(t.curlLog, '');
  } finally { rmrf(t.root); }
});

test('cai-dat.sh: macOS cũ hơn 13.5 → báo rõ cần macOS 13.5 hoặc Node.js ≥ 22.13 tự cài, không tải, không đổ cho mạng', { skip: needBash }, () => {
  const t = runCaiDat({ env: { FAKE_SWVERS: '12.6.1' } });
  try {
    assert.equal(t.r.status, 1, t.out);
    assert.equal(t.curlLog, '', 'không tải gì');
    assert.match(t.out, /macOS 12\.6\.1 cũ hơn 13\.5/);
    assert.match(t.out, /22\.13/);
    assert.doesNotMatch(t.out, /lỗi mạng/);
  } finally { rmrf(t.root); }
  const u = runCaiDat({ env: { FAKE_SWVERS: '13.4', SYS_NODE_EXIT: '0' } });
  try {
    assert.equal(u.r.status, 0, u.out);
    assert.match(u.out, /SYSTEM-NODE-RAN/);
    assert.equal(u.curlLog, '');
  } finally { rmrf(u.root); }
});

test('cai-dat.sh: macOS 13.5, 14, 26 được tải Node.js', { skip: needBash }, () => {
  for (const v of ['13.5', '13.6.1', '14', '15.2', '26.0']) {
    const t = runCaiDat({ env: { FAKE_SWVERS: v } });
    try { assert.equal(t.r.status, 0, `${v}: ${t.out}`); assert.ok(t.curlLog.length > 0, v); } finally { rmrf(t.root); }
  }
});

test('cai-dat.sh: Rosetta (uname x86_64 mà sysctl hw.optional.arm64 = 1) chọn bản arm64; Intel thật chọn x64', { skip: needBash }, () => {
  const ros = runCaiDat({ env: { FAKE_UNAME: 'x86_64', FAKE_ARM64: '1' } });
  try { assert.equal(ros.r.status, 0, ros.out); assert.match(ros.out, /darwin-arm64\.tar\.gz/); } finally { rmrf(ros.root); }
  const intel = runCaiDat({ env: { FAKE_UNAME: 'x86_64' } }); // SHASUMS chỉ có arm64: không thấy bản x64
  try { assert.equal(intel.r.status, 1, intel.out); assert.match(intel.out, /darwin-x64/); assert.ok(!intel.hasRuntime); } finally { rmrf(intel.root); }
  const x64 = runCaiDat({ arch: 'x64', env: { FAKE_UNAME: 'x86_64' } });
  try { assert.equal(x64.r.status, 0, x64.out); assert.match(x64.out, /darwin-x64\.tar\.gz/); } finally { rmrf(x64.root); }
});

test('cai-dat.sh: không đọc được thư mục (thiếu quyền Files and Folders) → hướng dẫn cấp quyền, không bảo giải nén lại', { skip: needBash }, () => {
  const t = runCaiDat({ noInstallMjs: true, env: { FAKE_LS_FAIL: '1' } });
  try {
    assert.equal(t.r.status, 1, t.out);
    assert.match(t.out, /Tệp và thư mục/);
    assert.doesNotMatch(t.out, /giải nén lại/);
  } finally { rmrf(t.root); }
  const missing = runCaiDat({ noInstallMjs: true });
  try {
    assert.equal(missing.r.status, 1, missing.out);
    assert.match(missing.out, /giải nén lại cả gói/);
  } finally { rmrf(missing.root); }
});
