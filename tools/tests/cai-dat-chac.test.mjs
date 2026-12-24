/**
 * Cài đặt chắc chắn (2.5):
 * - MỘT chỗ tìm và tắt Nhịp đang chạy: tools/install.mjs --chi-tat (trình cài, trình gỡ Nhip-Setup.exe gọi; trình cài zip, macOS,
 *   --uninstall dùng cùng stopRunning, stopLeftoverProcesses). Mã thoát 0, 3, 4; so cả đường dẫn 8.3; không đụng chính mình và
 *   tiến trình cha (trình gỡ unins000.exe nằm ngay trong thư mục cài). install.mjs chạy được từ bản sao (SELF_FILES).
 * - Cookie đăng nhập tên theo cổng: hai Nhịp ở hai cổng không đá nhau ra; tên cũ vẫn được nhận.
 * - tools/server.mjs --data <thư mục khác> không nhận Nhịp mặc định ở cổng đó là mình.
 * - Cập nhật xoá tệp mã của bản trước mà gói mới không còn (zip, macOS), chỉ trong danh sách thư mục mã, không đụng dữ liệu học.
 * Mọi tiến trình con chạy với biến môi trường tối thiểu (PATH là một thư mục rỗng, HOME tạm), không mạng ngoài máy.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import {
  SELF_FILES, CODE_DIRS, STOP_CODES, stopOnly, stopLeftoverProcesses, prunable, pruneStale, writeMarker,
} from '../install.mjs';
import { INCLUDE_DIRS, UNINSTALL_CMD } from '../package.mjs';
import { setupIss, APP_DIRS, STOPPER_FILES, SETUP_PS1 } from '../lib/setup-iss.mjs';
import { tokenCookie, cookieHeaderFor, LEGACY_COOKIE } from '../lib/cookie.mjs';
import { ROOT } from '../lib/content.mjs';

const sqliteOk = await import('node:sqlite').then(() => true, () => false);
const srv = sqliteOk ? await import('../server.mjs') : null;
const needSqlite = sqliteOk ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const isWin = process.platform === 'win32';
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const has = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));
const freePort = () => new Promise((r) => { const s = http.createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => r(n)); }); });
const jar = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((x) => x.trim().split('=')).filter((x) => x[0]).map(([k, ...v]) => [k, v.join('=')]));

/** Biến môi trường tối thiểu: PATH là thư mục rỗng (không lệnh nào của máy), HOME, thư mục tạm riêng. */
function minimalEnv(dir, extra = {}) {
  const bin = path.join(dir, 'bin');
  const home = path.join(dir, 'home');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const env = { PATH: bin, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TMPDIR: os.tmpdir(), TEMP: os.tmpdir(), TMP: os.tmpdir(), ...extra };
  if (isWin) env.SystemRoot = process.env.SystemRoot;
  return env;
}
/** Chạy node không đồng bộ (máy chủ giả trong cùng tiến trình test vẫn trả lời được). */
function runNode(args, { env, cwd = os.tmpdir(), timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, args, { cwd, env, windowsHide: true });
    let out = '', err = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => c.kill(), timeout);
    c.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
  });
}

// ---------- install.mjs chạy được từ bản sao: SELF_FILES đúng bằng các mô-đun nó nạp ----------

/** Các tệp (tương đối ROOT) mà f nạp tĩnh, đệ quy (import … from './…', export … from './…'). */
function importClosure(rel, seen = new Set()) {
  if (seen.has(rel)) return seen;
  seen.add(rel);
  const text = fs.readFileSync(path.join(ROOT, ...rel.split('/')), 'utf8');
  for (const m of text.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+['"](\.[^'"]+)['"]/gm)) {
    importClosure(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])), seen);
  }
  assert.ok(!/\bimport\(\s*['"]\./.test(text), `${rel}: không nạp động mô-đun tương đối (bản sao trong thư mục tạm sẽ thiếu)`);
  return seen;
}

test('SELF_FILES khớp đúng các mô-đun install.mjs nạp; bản sao (như %TEMP%\\nhip-go-cai-dat, {tmp}\\nhip-tat) chạy được --chi-tat', async () => {
  assert.deepEqual([...importClosure('tools/install.mjs')].sort(), [...SELF_FILES].sort());
  for (const f of SELF_FILES.slice(1)) assert.ok(f.startsWith('tools/lib/') && !f.slice(10).includes('/'), `${f}: nằm thẳng trong tools/lib (bản sao chỉ có install.mjs và lib/)`);
  const dir = tmp('nhip-ban-sao-');
  try {
    const copy = path.join(dir, 'nhip-tat');
    for (const f of SELF_FILES) {
      const to = f === 'tools/install.mjs' ? path.join(copy, 'install.mjs') : path.join(copy, 'lib', path.basename(f));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(ROOT, ...f.split('/')), to);
    }
    const r = await runNode([path.join(copy, 'install.mjs'), '--chi-tat', '--target', path.join(dir, 'chua-cai')], { env: minimalEnv(dir) });
    assert.equal(r.code, 0, r.out + r.err);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Go-cai-dat-Nhip.cmd chép install.mjs cùng mọi tệp tools\\lib nó nạp sang thư mục tạm; CRLF, rem không có ngoặc', () => {
  assert.ok(UNINSTALL_CMD.includes('copy /y "%~dp0tools\\install.mjs" "%TEMP%\\nhip-go-cai-dat\\install.mjs"'));
  for (const f of SELF_FILES.filter((x) => x.startsWith('tools/lib/'))) {
    const n = path.basename(f);
    assert.ok(UNINSTALL_CMD.includes(`copy /y "%~dp0tools\\lib\\${n}" "%TEMP%\\nhip-go-cai-dat\\lib\\${n}" >nul`), `chép ${n}`);
  }
  assert.ok(!/[^\r]\n/.test(UNINSTALL_CMD), 'CRLF');
  for (const l of UNINSTALL_CMD.split('\r\n').filter((x) => /^\s*rem\b/i.test(x))) assert.ok(!/[()%&|<>^]/.test(l.replace(/%~?[0-9a-z]+|%TEMP%/gi, '')), `rem: ${l}`);
});

test('Nhip-Setup.exe: tắt Nhịp bằng install.mjs --chi-tat (cài: bản mới giải ra {tmp}\\nhip-tat; gỡ: bản trong thư mục cài), không còn -Viec Dung', () => {
  const text = setupIss({ version: '2.5.0', stage: 'C:\\st\\Nhip', out: 'C:\\out', isl: 'C:\\b\\Vietnamese.isl', icon: 'C:\\st\\Nhip\\assets\\nhip.ico', ps1: fs.readFileSync(SETUP_PS1, 'utf8') });
  const files = text.split('[Files]')[1].split(/\r?\n\[/)[0].split(/\r?\n/).filter((l) => l.startsWith('Source:'));
  assert.deepEqual(files.slice(0, STOPPER_FILES.length), STOPPER_FILES.map((f) => `Source: "C:\\st\\Nhip\\${f}"; DestDir: "{tmp}"; Flags: dontcopy`), 'tệp giải tạm đứng đầu [Files]: ExtractTemporaryFile lấy đúng chúng');
  const names = STOPPER_FILES.map((f) => f.split('\\').pop());
  assert.equal(new Set(names).size, names.length, 'tên tệp giải tạm không trùng nhau (ExtractTemporaryFile tìm theo tên)');
  assert.deepEqual(STOPPER_FILES, [...SELF_FILES.map((f) => f.replace(/\//g, '\\')), 'runtime\\node.exe']);
  for (const f of SELF_FILES) {
    const n = path.basename(f);
    assert.ok(text.includes(`PlaceTemp('${n}', D + '${f === 'tools/install.mjs' ? `\\${n}` : `\\lib\\${n}`}')`), `NewStopper đặt ${n}`);
  }
  assert.match(text, /'" --chi-tat --target "' \+ Dir \+ '"'/);
  assert.ok(text.includes("RunStopper(Dir + '\\runtime\\node.exe', Dir + '\\tools\\install.mjs', Dir)"), 'trình gỡ dùng install.mjs đã cài');
  assert.ok(text.includes('RunStopper(SetupNode(Dir), NewStopper(), Dir)'), 'trình cài dùng install.mjs của bản mới');
  assert.ok(!/-Viec\s+Dung/i.test(text) && !/'Dung'/.test(text), 'không còn đường tắt riêng bằng PowerShell');
  assert.match(text, /if \(Code = 3\) or \(Code = 4\) then Result := RunningMsg\(Code, Next\)/);
  assert.deepEqual(STOP_CODES, { 'khong-chay': 0, 'da-tat': 0, 'ban-cu': 3, 'khong-tat-duoc': 4 });
  const body = text.split('[Code]')[1] || '';
  for (const l of body.split(/\r?\n/).filter((x) => /^\s*\/\//.test(x))) assert.ok(!/[{}]/.test(l), `chú thích Pascal không có ngoặc nhọn: ${l}`);
});

// ---------- --chi-tat ----------

/** Nhịp giả ở một cổng: /api/health cần cookie (tên theo cổng như 2.5, hoặc chỉ tên cũ như bản trước); /api/shutdown tắt hẳn. */
async function fakeNhip(target, { legacy = false, shutdown = 200 } = {}) {
  const token = 'a'.repeat(64);
  const data = path.join(target, 'du-lieu');
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, '.token'), token);
  const calls = [];
  const s = http.createServer((req, res) => {
    const c = jar(req);
    const ok = legacy ? c[LEGACY_COOKIE] === token : c[tokenCookie(req.socket.localPort)] === token;
    calls.push(`${req.method} ${req.url}`);
    if (!ok) { res.writeHead(401).end('{}'); return; }
    if (req.url === '/api/health') { res.writeHead(200, { 'content-type': 'application/json', connection: 'close' }).end('{"app":"nhip-toeic"}'); return; }
    if (req.url === '/api/shutdown' && req.method === 'POST') {
      res.writeHead(shutdown, { connection: 'close' }).end('{}');
      if (shutdown === 200) setTimeout(() => { s.close(); s.closeAllConnections?.(); fs.rmSync(path.join(data, '.cong'), { force: true }); }, 50);
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(data, '.cong'), String(s.address().port));
  return { calls, close: () => new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); }) };
}

test('--chi-tat (dòng lệnh): tắt Nhịp 2.5 (cookie theo cổng) và Nhịp bản trước (cookie tên cũ) → 0; bản cũ không có lệnh tắt → 3; chưa chạy → 0', async () => {
  const dir = tmp('nhip-chi-tat-');
  try {
    const env = minimalEnv(dir);
    const install = path.join(ROOT, 'tools', 'install.mjs');
    for (const legacy of [false, true]) {
      const target = path.join(dir, `Nhip-${legacy ? 'cu' : 'moi'}`);
      const f = await fakeNhip(target, { legacy });
      try {
        const r = await runNode([install, '--chi-tat', '--target', target], { env });
        assert.equal(r.code, 0, r.out + r.err);
        assert.ok(f.calls.includes('POST /api/shutdown'), `đã gọi lệnh tắt (${legacy ? 'cookie tên cũ' : 'cookie theo cổng'})`);
        assert.match(r.out, /Đã tắt Nhịp đang chạy/);
      } finally { await f.close(); }
    }
    const old = path.join(dir, 'Nhip-2.2');
    const f = await fakeNhip(old, { shutdown: 404 });
    try {
      const r = await runNode([install, '--chi-tat', '--target', old], { env });
      assert.equal(r.code, 3, r.out + r.err);
    } finally { await f.close(); }
    const none = path.join(dir, 'Nhip-chua-chay');
    fs.mkdirSync(none);
    assert.equal((await runNode([install, '--chi-tat', '--target', none], { env })).code, 0, 'không có du-lieu/.token: không chạy');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('stopOnly: không tắt được → 4 (không đụng tiến trình nào); đã tắt rồi tắt tiến trình còn sót thì chờ một nhịp; bản cũ → 3', async () => {
  const log = [];
  let left = 0, waited = 0;
  const leftovers = () => { left++; return [41, 42]; };
  const wait = async () => { waited++; };
  assert.equal(await stopOnly('/x', { stop: async () => 'khong-tat-duoc', leftovers, wait, log: (s) => log.push(s) }), 4);
  assert.equal(left, 0, 'máy chủ còn chạy: chưa tắt tiến trình nào (tắt cứng có thể làm hỏng CSDL)');
  assert.match(log.pop(), /chưa tắt được/);
  assert.equal(await stopOnly('/x', { stop: async () => 'ban-cu', leftovers, wait, log: (s) => log.push(s) }), 3);
  assert.equal(await stopOnly('/x', { stop: async () => 'da-tat', leftovers, wait, log: (s) => log.push(s) }), 0);
  assert.deepEqual([left, waited], [1, 1]);
  assert.equal(await stopOnly('/x', { stop: async () => 'khong-chay', leftovers: () => [], wait, log: () => {} }), 0);
  assert.equal(waited, 1);
});

test('Tiến trình còn sót: so cả đường dẫn 8.3; không tắt chính mình (runtime\\node.exe trong thư mục cài) và trình gỡ cha (unins000.exe)', () => {
  const target = 'C:\\Users\\Nguyễn Văn A\\AppData\\Local\\Programs\\Nhip';
  const short = 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Programs\\Nhip';
  const procs = [
    { pid: 1, ppid: 0, exe: 'C:\\Windows\\explorer.exe', cmd: '' },
    { pid: 20, ppid: 21, exe: `${short}\\runtime\\node.exe`, cmd: `"${short}\\runtime\\node.exe" "${short}\\tools\\install.mjs" --chi-tat` },
    { pid: 21, ppid: 22, exe: `${short}\\unins000.exe`, cmd: '' },
    { pid: 22, ppid: 1, exe: 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Temp\\_iu14D2N.tmp', cmd: '' },
    { pid: 30, ppid: 1, exe: `${short}\\runtime\\node.exe`, cmd: 'node tools\\launch.mjs' },
    { pid: 31, ppid: 30, exe: 'C:\\Python312\\python.exe', cmd: 'python -m grader' },
    { pid: 40, ppid: 1, exe: 'C:\\Program Files\\nodejs\\node.exe', cmd: `node ${short}\\tools\\server.mjs --tu-tat` },
    { pid: 50, ppid: 1, exe: 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Programs\\Nhip2\\runtime\\node.exe', cmd: '' },
    { pid: 60, ppid: 1, exe: 'C:\\Program Files\\Notepad++\\notepad++.exe', cmd: `notepad++ ${short}\\tools\\server.mjs` },
  ];
  const killed = [];
  const hit = stopLeftoverProcesses(target, { list: () => procs, kill: (p) => killed.push(p), self: 20, short: () => short });
  assert.deepEqual(killed.sort(), [30, 40]);
  assert.deepEqual(hit.sort(), [30, 31, 40]);
  const none = stopLeftoverProcesses(target, { list: () => procs, kill: (p) => killed.push(p), self: 20, short: () => '' });
  assert.deepEqual(none, [], 'không có dạng 8.3 thì đường dẫn tiếng Việt không khớp dạng ngắn');
});

// ---------- Cookie theo cổng ----------

test('Cookie tên theo cổng (nhip_token_<cổng>), kèm tên cũ khi gửi', () => {
  assert.equal(tokenCookie(5180), 'nhip_token_5180');
  assert.equal(tokenCookie('5181'), 'nhip_token_5181');
  assert.equal(LEGACY_COOKIE, 'nhip_token');
  assert.equal(cookieHeaderFor(5182, 'ab'), 'nhip_token_5182=ab; nhip_token=ab');
});

/** Máy chủ thật với thư mục ứng dụng tối thiểu. */
async function realServer(dir, name, port) {
  const root = path.join(dir, `app-${name}`);
  put(root, 'index.html', '<!doctype html><title>t</title>');
  put(root, 'data/content.js', 'window.TA_CONTENT = {};');
  const dataDir = path.join(dir, `du-lieu-${name}`);
  const app = await srv.createServer({ root, dataDir, port, log: () => {}, setupEnv: { env: {}, home: dir } });
  await new Promise((r) => app.server.listen(port, '127.0.0.1', r));
  return { app, dataDir, base: `http://127.0.0.1:${port}` };
}

test('Hai Nhịp ở hai cổng trong cùng trình duyệt: không đá nhau ra (cookie không phân biệt cổng); cookie tên cũ vẫn được nhận', { skip: needSqlite }, async () => {
  const dir = tmp('nhip-hai-cong-');
  const [pa, pb] = [await freePort(), await freePort()];
  const a = await realServer(dir, 'a', pa);
  const b = await realServer(dir, 'b', pb);
  try {
    // Hũ cookie của trình duyệt cho 127.0.0.1: cookie không gắn cổng, cùng tên thì cái sau đè cái trước
    const browser = new Map();
    const visit = async (base) => {
      for (const c of (await fetch(`${base}/`)).headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); browser.set(kv.slice(0, i), kv.slice(i + 1)); }
    };
    const health = (base) => fetch(`${base}/api/health`, { headers: { cookie: [...browser].map(([k, v]) => `${k}=${v}`).join('; ') } }).then((r) => r.status);
    await visit(a.base);
    await visit(b.base);
    assert.deepEqual([...browser.keys()].sort(), [tokenCookie(pa), tokenCookie(pb)].sort());
    assert.equal(await health(a.base), 200, 'Nhịp thứ nhất vẫn đăng nhập sau khi mở Nhịp thứ hai');
    assert.equal(await health(b.base), 200);
    const tokA = fs.readFileSync(path.join(a.dataDir, '.token'), 'utf8').trim();
    const tokB = fs.readFileSync(path.join(b.dataDir, '.token'), 'utf8').trim();
    const st = (base, cookie) => fetch(`${base}/api/health`, { headers: { cookie } }).then((r) => r.status);
    assert.equal(await st(a.base, `${LEGACY_COOKIE}=${tokA}`), 200, 'tên cũ (trang mở từ bản trước) vẫn được nhận');
    assert.equal(await st(a.base, `${LEGACY_COOKIE}=${tokB}`), 401, 'mã của Nhịp khác: từ chối');
    assert.equal(await st(a.base, `${tokenCookie(pb)}=${tokA}`), 401, 'tên của cổng khác: không nhận');
    assert.equal(await st(a.base, ''), 401);
  } finally { await a.app.close(); await b.app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- server.mjs --data ----------

test('server.mjs --data <thư mục khác>: không nhận Nhịp đang chạy ở cổng đó là mình (thoát với mã cổng bận để trình mở thử cổng kế, báo); cùng thư mục dữ liệu thì chỉ báo đã chạy', { skip: needSqlite }, async () => {
  const dir = tmp('nhip-data-khac-');
  const port = await freePort();
  const a = await realServer(dir, 'mac-dinh', port);
  try {
    const other = path.join(dir, 'du-lieu-thu');
    fs.mkdirSync(other);
    assert.equal(await srv.runningInstance(port, a.dataDir), 'mo');
    assert.equal(await srv.runningInstance(port, other), 'khac', 'thư mục dữ liệu mới (chưa có mã)');
    fs.writeFileSync(path.join(other, '.token'), 'b'.repeat(64));
    assert.equal(await srv.runningInstance(port, other), 'khac', 'thư mục dữ liệu khác (mã khác)');
    assert.equal(await srv.runningInstance(await freePort(), a.dataDir), null, 'cổng trống');
    const env = minimalEnv(dir);
    const server = path.join(ROOT, 'tools', 'server.mjs');
    const r1 = await runNode([server, '--port', String(port), '--data', other], { env });
    assert.equal(r1.code, srv.PORT_TAKEN_EXIT, r1.out + r1.err);
    assert.match(r1.err, /Nhịp khác/);
    assert.ok(!fs.existsSync(path.join(other, '.cong')), 'không ghi tệp cổng cho thư mục dữ liệu đó');
    const r2 = await runNode([server, '--port', String(port), '--data', a.dataDir], { env });
    assert.equal(r2.code, 0, r2.out + r2.err);
    assert.match(r2.out, /Nhịp đã chạy/);
    assert.equal((await fetch(`${a.base}/`)).status, 200, 'Nhịp đang chạy không bị ảnh hưởng');
  } finally { await a.app.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- Cập nhật dọn tệp mã cũ ----------

test('Danh sách thư mục mã: một danh sách cho gói zip, trình cài một tệp và việc dọn khi cập nhật; không chứa dữ liệu học', () => {
  assert.deepEqual([...CODE_DIRS].sort(), [...INCLUDE_DIRS].sort());
  assert.deepEqual([...CODE_DIRS].sort(), APP_DIRS.map((d) => d.replace(/\\/g, '/')).sort());
  for (const d of CODE_DIRS) assert.ok(!/^(du-lieu|tai-lieu|\.tmp|models|content\/sessions|content\/_inbox)(\/|$)/.test(d), d);
});

test('prunable: chỉ tệp trong thư mục mã; không bao giờ dữ liệu học, tệp tạm, mô hình, môi trường Python, tệp riêng', () => {
  for (const r of ['js/cu.js', 'tools/cu.mjs', 'docs/cu.md', 'tools/evals/golden/x/tai-lieu/b/de.pdf', 'engine/src/cu.py', 'content/schema/cu.json', 'assets/cu.png', '.claude/skills/them-bai-hoc/cu.md']) assert.equal(prunable(r), true, r);
  for (const r of ['index.html', 'README.md', 'data/content.js', 'du-lieu/nhip.db', 'tai-lieu/a.pdf', 'content/sessions/a/session.json', 'content/_inbox/x.pdf',
    'engine/.venv/lib/x.py', 'engine/src/__pycache__/x.pyc', 'engine/src/models/m.bin', 'js/du-lieu/x', 'tools/.tmp/x', 'tools/node_modules/a.js',
    'js/a.private.json', '.claude/settings.local.json', 'docs/thu-nghiem/a.md', 'js/../du-lieu/nhip.db', 'js//x', '.nhip-cai-dat.json', 'jsx/a.js', 'engine/data/x']) {
    assert.equal(prunable(r), false, r);
  }
});

test('pruneStale: xoá tệp mã cũ, giữ mọi thứ khác; không theo liên kết tượng trưng ra ngoài', () => {
  const dir = tmp('nhip-don-');
  try {
    const src = path.join(dir, 'goi'), target = path.join(dir, 'Nhip'), outside = path.join(dir, 'ngoai');
    for (const f of ['index.html', 'js/app.js', 'tools/install.mjs', 'docs/huong-dan.md', 'engine/src/grader/main.py']) put(src, f, 'moi');
    const stale = ['js/cu.js', 'js/views/bo.js', 'tools/cu.mjs', 'docs/cu.md', 'engine/src/grader/cu.py', 'content/schema/cu.json'];
    const keep = ['index.html', 'js/app.js', 'README-cu.md', 'data/content.js', 'du-lieu/nhip.db', 'tai-lieu/a/de.pdf', 'content/sessions/s/session.json',
      'content/_inbox/x.pdf', 'engine/.venv/lib/site.py', 'engine/src/grader/__pycache__/main.pyc', '.tmp/x.log', 'models/m.bin', 'js/a.private.json', 'docs/thu-nghiem/ghi.md'];
    for (const f of [...stale, ...keep]) put(target, f, 'cu');
    put(outside, 'quy.txt', 'không được xoá');
    let linked = false;
    try { fs.symlinkSync(outside, path.join(target, 'js', 'lien-ket'), 'dir'); linked = true; } catch { /* Windows không quyền tạo liên kết */ }
    const r = pruneStale(src, target);
    assert.deepEqual(r.failed, []);
    for (const f of stale) assert.ok(!has(target, f), `đã xoá ${f}`);
    for (const f of keep) assert.ok(has(target, f), `giữ ${f}`);
    assert.ok(!fs.existsSync(path.join(target, 'js', 'views')), 'thư mục rỗng sau khi dọn cũng bỏ');
    assert.ok(has(outside, 'quy.txt'), 'tệp ngoài thư mục cài còn nguyên');
    if (linked) assert.ok(!fs.existsSync(path.join(target, 'js', 'lien-ket')), 'liên kết cũ bị gỡ (chỉ liên kết, không phải nơi nó trỏ)');
    assert.deepEqual(r.removed.filter((x) => !x.includes('lien-ket')).sort(), [...stale].sort());
    // Cả thư mục mã là liên kết tượng trưng: không đi vào
    if (linked) {
      fs.rmSync(path.join(target, 'docs'), { recursive: true, force: true });
      fs.symlinkSync(outside, path.join(target, 'docs'), 'dir');
      pruneStale(src, target);
      assert.ok(has(outside, 'quy.txt'));
    }
    // Tệp đang bị giữ: bỏ qua, báo lại
    put(target, 'js/dang-giu.js');
    const busy = pruneStale(src, target, { rm: () => { throw new Error('EBUSY'); } });
    assert.deepEqual(busy, { removed: [], failed: ['js/dang-giu.js'] });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Cập nhật bằng install.mjs (gói zip, macOS): xoá tệp mã của bản trước, giữ dữ liệu học; kho mã nguồn (.git) thì không dọn', async () => {
  const dir = tmp('nhip-cap-nhat-');
  try {
    const pkg = path.join(dir, 'goi');
    // Gói giả: chỉ install.mjs và các mô-đun nó nạp (đủ chạy, như bản sao của trình gỡ), vài tệp ứng dụng
    for (const f of SELF_FILES) put(pkg, f, fs.readFileSync(path.join(ROOT, ...f.split('/'))));
    put(pkg, 'package.json', '{"name":"nhip","version":"9.9.9"}');
    put(pkg, 'index.html', '<!doctype html>');
    put(pkg, 'js/app.js', 'moi');
    const old = (name, git = false) => {
      const t = path.join(dir, name);
      for (const f of ['index.html', 'js/app.js', 'js/cu.js', 'tools/cu.mjs', 'engine/src/cu.py']) put(t, f, 'cu');
      for (const f of ['du-lieu/nhip.db', 'tai-lieu/a.pdf', 'content/sessions/s/session.json', 'engine/.venv/x.py', 'models/m.bin', '.tmp/a']) put(t, f, 'HOC');
      if (git) put(t, '.git/HEAD', 'ref: refs/heads/main');
      writeMarker(t, { version: '2.4.0' });
      return t;
    };
    const env = minimalEnv(dir);
    for (const git of [false, true]) {
      const target = old(git ? 'Nhip-git' : 'Nhip', git);
      const r = await runNode([path.join(pkg, 'tools', 'install.mjs'), '--target', target, '--no-shortcuts', '--no-open'], { env, timeout: 120000 });
      assert.equal(r.code, 0, r.out + r.err);
      for (const f of ['js/cu.js', 'tools/cu.mjs', 'engine/src/cu.py']) assert.equal(has(target, f), git, `${f} ${git ? 'giữ (kho git)' : 'đã xoá'}`);
      for (const f of ['du-lieu/nhip.db', 'tai-lieu/a.pdf', 'content/sessions/s/session.json', 'engine/.venv/x.py', 'models/m.bin', '.tmp/a']) {
        assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), 'HOC', `giữ ${f}`);
      }
      assert.equal(fs.readFileSync(path.join(target, 'js', 'app.js'), 'utf8'), 'moi');
      assert.ok(has(target, 'tools/install.mjs') && has(target, 'tools/lib/ps.mjs'));
      if (!git) assert.match(r.out, /Đã xoá 3 tệp của bản trước không còn dùng/);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
