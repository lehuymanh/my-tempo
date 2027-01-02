/**
 * Gói Windows (tools/package.mjs) và trình cài (tools/install.mjs):
 * - Gói chỉ chép theo danh sách cho phép: dữ liệu học, bài học, tài liệu lớp của máy đóng gói không bao giờ vào gói.
 * - Cài, cài đè (giữ dữ liệu học và bài học), gỡ (giữ dữ liệu học), trỏ MCP tới Node kèm gói, lối tắt (Windows).
 * - Tệp gỡ Go-cai-dat-Nhip.cmd (UNINSTALL_CMD): test cấu trúc chạy ở mọi nơi; test chạy thật bằng cmd.exe với --yes chỉ chạy trên
 *   Windows (GitHub Actions, .github/workflows/dong-goi-windows.yml chạy `npm run check` trên windows-latest).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collect, assertClean, buildPackage, UNINSTALL_CMD, INSTALL_CMD } from '../package.mjs';
import { copyApp, writeFileRetry, writeAtomic, shortPath, stopLeftoverProcesses, uninstall, pointMcpToRuntime, makeShortcuts, readShortcut, USER_DATA, MARKER, writeMarker, SELF_FILES } from '../install.mjs';
// Tên node kèm gói theo hệ điều hành (như nodeFor của install.mjs): gói Windows có runtime\node.exe
const NODE_BIN = process.platform === 'win32' ? 'node.exe' : 'node';
import { readZip } from '../lib/zip.mjs';
import { ROOT, COPY_MARKER } from '../lib/content.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text = 'x') => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('Gói: danh sách cho phép; dữ liệu học, bài học, tài liệu lớp, cài đặt riêng không bao giờ vào gói', () => {
  const root = tmp('nhip-pkg-src-');
  try {
    for (const f of ['index.html', 'Nhip.cmd', 'package.json', 'js/app.js', 'tools/content.mjs', 'content/schema/session.schema.json',
      'content/sessions/README.md', 'tai-lieu/README.md', 'docs/agent/them-bai-hoc.md', '.claude/settings.json',
      'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md', 'data/tu-dien-vi.js', 'data/tu-dien-vi.NOTICE.md', 'tools/tests/fixtures/ipa-gold.private.json', 'data/khac.json',
      'engine/pyproject.toml', 'engine/uv.lock', 'engine/src/toeic_grader/__init__.py']) put(root, f);
    // Riêng tư: phải bị bỏ
    for (const f of ['du-lieu/nhip.db', 'content/sessions/2026-10-01-cua-toi/session.json', 'content/_inbox/2026-10-01/de.pdf',
      'tai-lieu/2026-10-01-cua-toi/de.pdf', '.claude/settings.local.json', 'docs/thu-nghiem/x.md', 'data/content.js', '.git/config', 'dist/old.zip',
      'engine/.venv/Scripts/python.exe', 'engine/src/toeic_grader/__pycache__/x.pyc', 'engine/.pytest_cache/README.md',
      '.claude/autoharness/intents/interactive.jsonl', '.claude/autoharness/requests.lock', '.claude/skills/tu-hoc/SKILL.md']) put(root, f);
    put(root, '.claude/skills/them-bai-hoc/SKILL.md');
    const names = collect(root);
    for (const bad of ['du-lieu/nhip.db', 'content/sessions/2026-10-01-cua-toi/session.json', 'content/_inbox/2026-10-01/de.pdf', 'tai-lieu/2026-10-01-cua-toi/de.pdf',
      '.claude/settings.local.json', 'docs/thu-nghiem/x.md', 'data/content.js', '.git/config', 'dist/old.zip',
      'engine/.venv/Scripts/python.exe', 'engine/src/toeic_grader/__pycache__/x.pyc', 'engine/.pytest_cache/README.md']) assert.ok(!names.includes(bad), bad);
    for (const ok of ['index.html', 'js/app.js', 'content/sessions/README.md', 'tai-lieu/README.md', '.claude/settings.json',
      'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md', 'data/tu-dien-vi.js', 'data/tu-dien-vi.NOTICE.md', 'engine/pyproject.toml', 'engine/uv.lock', 'engine/src/toeic_grader/__init__.py']) assert.ok(names.includes(ok), ok);
    assert.ok(!names.includes('tools/tests/fixtures/ipa-gold.private.json'), 'bộ vàng phiên âm riêng không vào gói');
    assert.ok(!names.includes('data/khac.json'), 'data/ chỉ có tệp được phép');
    for (const bad of ['.claude/autoharness/intents/interactive.jsonl', '.claude/autoharness/requests.lock', '.claude/skills/tu-hoc/SKILL.md']) assert.ok(!names.includes(bad), `trạng thái riêng của công cụ AI trên máy đóng gói không vào gói: ${bad}`);
    assert.ok(names.includes('.claude/skills/them-bai-hoc/SKILL.md'), 'skill dùng chung có trong git vẫn vào gói');
    assert.ok(assertClean(names));
    assert.throws(() => assertClean(['data/khac.json']), /riêng tư/, 'tệp khác trong data/ vẫn bị cấm');
    assert.throws(() => assertClean(['index.html', 'content/sessions/2026-10-01-x/session.json']), /riêng tư/);
    assert.throws(() => assertClean(['du-lieu/nhip.db']), /riêng tư/);
    assert.throws(() => assertClean(['engine/.venv/Scripts/python.exe']), /riêng tư/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('Gói thật: không kèm bài kiểm thử, eval, tài liệu nội bộ; mọi tệp được import hay dẫn tới vẫn có', () => {
  const names = new Set(collect(ROOT));
  for (const n of names) {
    assert.ok(!/^tools\/(tests|evals)\/|^tools\/test\.mjs$|-e2e\.(mjs|py)$|ui-smoke/.test(n), n);
    assert.ok(!/^docs\/(luu-tru|swarm|danh-gia|bao-cao|thu-nghiem)/.test(n), n);
  }
  for (const n of names) {
    const src = /^tools\/.*\.mjs$/.test(n) ? fs.readFileSync(path.join(ROOT, n), 'utf8') : '';
    for (const [, r] of src.matchAll(/(?:^|\n)(?:import|export)[^;'"]*?from '(\.[^']+)'|(?:^|\W)import\('(\.[^']+)'\)/g)) {
      if (!r) continue;
      const to = path.posix.join(path.posix.dirname(n), r);
      assert.ok(names.has(to), `${n} import ${to} mà gói không có`);
    }
  }
  for (const f of ['AGENTS.md', 'README.md', 'huong-dan.html', ...[...names].filter((n) => n.startsWith('docs/agent/'))]) {
    for (const [d] of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/docs\/[\w./-]+\.(?:md|html|csv|xlsx)/g)) {
      if (fs.existsSync(path.join(ROOT, d)) && !d.startsWith('docs/luu-tru/')) assert.ok(names.has(d), `${f} dẫn tới ${d} mà gói không có`);
    }
  }
});

test('Bản cài không có bài kiểm thử: npm run check chỉ kiểm nội dung và đạt; kho mã thiếu test.mjs thì vẫn trượt', () => {
  const root = tmp('nhip-ban-cai-');
  try {
    for (const n of collect(ROOT).filter((x) => /^(tools|js|content|data)\/|^package\.json$/.test(x))) put(root, n, fs.readFileSync(path.join(ROOT, n)));
    const check = () => spawnSync(process.execPath, [path.join(root, 'tools', 'check.mjs')], { cwd: root, encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: '', CI: '' } });
    assert.equal(check().status, 1, 'không có PHIEN-BAN.txt: không coi là bản cài');
    put(root, 'PHIEN-BAN.txt', 'x');
    const r = check();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /✔ check đạt · build: .*không kèm bài kiểm thử/);
    put(root, 'content/sessions/2026-10-01-hong/session.json', '{ hỏng');
    assert.equal(check().status, 1, 'nội dung lỗi vẫn báo');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('Gói: zip có trình cài (CRLF), data/content.js rỗng, không có tệp riêng tư; cùng mã nguồn thì cùng tệp', () => {
  const out = tmp('nhip-pkg-out-');
  try {
    const a = buildPackage({ root: ROOT, out, withRuntime: false, log: () => {} });
    const z = readZip(fs.readFileSync(a.zip));
    const names = [...z.keys()];
    assert.ok(names.every((n) => n.startsWith('Nhip/')));
    assertClean(names.map((n) => n.slice(5)));
    for (const f of ['Nhip/Cai-dat-Nhip.cmd', 'Nhip/Go-cai-dat-Nhip.cmd', 'Nhip/Nhip.cmd', 'Nhip/Cai-dat-Noi-Viet.cmd']) assert.ok(z.get(f).includes(Buffer.from('\r\n')), `${f} dùng CRLF`);
    assert.equal(z.get('Nhip/Go-cai-dat-Nhip.cmd').toString('latin1'), UNINSTALL_CMD, 'tệp gỡ trong gói đúng là UNINSTALL_CMD, từng byte');
    assert.equal(z.get('Nhip/Cai-dat-Nhip.cmd').toString('latin1'), INSTALL_CMD);
    assert.match(z.get('Nhip/data/content.js').toString(), /"sessions": \[\]/);
    assert.ok(z.has('Nhip/tools/install.mjs') && z.has('Nhip/assets/nhip.ico') && z.has('Nhip/huong-dan.html'));
    assert.ok(z.has('Nhip/data/tu-dien-loi.js') && z.has('Nhip/data/tu-dien-loi.NOTICE.md'), 'lõi từ điển offline kèm NOTICE');
    assert.ok(z.has('Nhip/data/tu-dien-vi.js') && z.has('Nhip/data/tu-dien-vi.NOTICE.md'), 'từ điển Anh–Việt offline kèm NOTICE');
    // Bản sao eval (tools/evals/grade.mjs setup) cố ý bỏ engine/ (kịch bản nội dung không dùng); dự án thật luôn phải kèm engine/.
    if (fs.existsSync(path.join(ROOT, 'engine')) || !fs.existsSync(path.join(ROOT, COPY_MARKER))) {
      assert.ok(z.has('Nhip/engine/pyproject.toml') && z.has('Nhip/engine/uv.lock') && z.has('Nhip/engine/src/toeic_grader/__init__.py'), 'gói kèm mã nguồn bộ máy Nói & Viết');
    }
    assert.ok(!names.some((n) => n.startsWith('Nhip/engine/.venv/') || n.includes('__pycache__')), 'không kèm .venv hay __pycache__ của engine');
    assert.ok(!names.some((n) => n.startsWith('Nhip/runtime/')), '--no-runtime');
    assert.match(z.get('Nhip/PHIEN-BAN.txt').toString(), /Không kèm Node\.js/);
    assert.equal(fs.readFileSync(`${a.zip}.sha256`, 'utf8').split(' ')[0], a.sha);
    const b = buildPackage({ root: ROOT, out, withRuntime: false, log: () => {} });
    assert.equal(b.sha, a.sha, 'đóng lại ra đúng tệp cũ (tái lập được)');
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

/**
 * Go-cai-dat-Nhip.cmd phải chạy được trên Windows nhưng test chạy trên mọi hệ điều hành: kiểm CẤU TRÚC của tệp (thứ tự các bước,
 * những thứ không được có), không chạy nó. Kiểm trên Windows thật qua GitHub Actions khi sửa tệp này.
 */
test('Gỡ cài đặt: Go-cai-dat-Nhip.cmd chép install.mjs, lib\\dialog.mjs, node.exe và chính nó sang thư mục tạm rồi chạy bản sao (không call); bản sao gỡ bằng hộp thoại (--hoi) hoặc --yes, dọn tệp tạm, chỉ pause khi lỗi, tự xoá; CRLF, ASCII', () => {
  const cmd = UNINSTALL_CMD;
  assert.ok(/^[\x00-\x7f]*$/.test(cmd), 'chỉ ASCII: không dấu tiếng Việt trong .cmd');
  assert.ok(!/(^|[^\r])\n/.test(cmd) && cmd.endsWith('\r\n'), 'mọi dòng kết thúc bằng CRLF');
  const lines = cmd.split('\r\n').slice(0, -1);
  const at = (re, from = 0) => { const i = lines.findIndex((l, k) => k >= from && re.test(l)); assert.ok(i >= 0, `thiếu dòng khớp ${re}`); return i; };
  const count = (re) => lines.filter((l) => re.test(l)).length;
  const label = at(/^:ban_sao$/);
  assert.equal(count(/^:/), 1, 'đúng một nhãn');
  const branch = at(/^if \/i "%~1"=="--ban-sao" goto ban_sao$/);
  assert.ok(branch < label);

  // Giai đoạn 1 (trước nhãn): cách hỏi (--hoi mặc định: hộp thoại có nút Huỷ; --yes: không hỏi), chép node.exe, install.mjs,
  // lib\dialog.mjs, chính nó; chạy bản sao rồi dừng. Không còn choice: câu hỏi là hộp thoại của install.mjs
  const mode = at(/^set "MODE=--hoi"$/);
  const yes = at(/^if \/i "%~1"=="--yes" set "MODE=--yes"$/);
  assert.equal(count(/\bchoice\b/), 0, 'không hỏi trong cửa sổ dòng lệnh');
  assert.equal(lines.filter((l) => !/^\s*rem(\s|$)/i.test(l) && /--yes/.test(l)).length, 1, '--yes chỉ được dùng ở một chỗ: bỏ hộp thoại');
  const nodeCopy = at(/^ {2}copy \/y "%~dp0runtime\\node\.exe" "%TEMP%\\nhip-go-cai-dat-node\.exe" >nul$/);
  at(/^ {2}set "NODE=%TEMP%\\nhip-go-cai-dat-node\.exe"$/);
  assert.ok(lines.some((l) => l === 'set "NODE=node"'), 'không có runtime thì dùng node trên PATH');
  const libDir = at(/^if not exist "%TEMP%\\nhip-go-cai-dat\\lib" mkdir "%TEMP%\\nhip-go-cai-dat\\lib"$/);
  const installCopy = at(/^copy \/y "%~dp0tools\\install\.mjs" "%TEMP%\\nhip-go-cai-dat\\install\.mjs" >nul$/);
  const dialogCopy = at(/^copy \/y "%~dp0tools\\lib\\dialog\.mjs" "%TEMP%\\nhip-go-cai-dat\\lib\\dialog\.mjs" >nul$/);
  const selfCopy = at(/^copy \/y "%~f0" "%TEMP%\\Go-cai-dat-Nhip-tam\.cmd" >nul$/);
  const run = at(/^"%TEMP%\\Go-cai-dat-Nhip-tam\.cmd" --ban-sao "%~dp0\." "%NODE%" %MODE%$/);
  assert.ok(mode < yes && yes < nodeCopy && nodeCopy < libDir && libDir < installCopy && installCopy < dialogCopy && dialogCopy < selfCopy && selfCopy < run && run < label,
    'thứ tự: cách hỏi, chép node, thư mục lib, install.mjs, dialog.mjs, chính nó, chạy bản sao');
  assert.equal(lines[selfCopy + 1], 'if errorlevel 1 (', 'chép chính nó không được thì dừng, chưa gỡ gì');
  assert.equal(lines[run + 1], 'exit /b');
  assert.equal(count(/^\s*call\s/i), 0, 'không dùng call: call quay lại tệp gốc đã bị xoá');
  assert.ok(lines.slice(0, label).every((l) => !/%GOI%/.test(l)), 'giai đoạn 1 không gọi qua %GOI% (call)');
  assert.ok(lines.slice(0, label).every((l) => !/--uninstall/.test(l)), 'giai đoạn 1 chưa gỡ gì');
  // Thư mục cài truyền đi dưới dạng "%~dp0." (có dấu chấm): "…\Nhip\" làm \" thành dấu nháy thoát trong dòng lệnh của node
  assert.ok(!/%~dp0"/.test(cmd), 'không truyền "%~dp0" trơn (kết thúc bằng dấu gạch chéo ngược)');

  // Giai đoạn 2 (sau nhãn): rời thư mục cài, gỡ bằng bản sao (kèm cách hỏi), dọn tệp tạm, pause chỉ khi lỗi, tự xoá ở dòng cuối
  const cd = at(/^cd \/d "%TEMP%"$/, label);
  // node trên PATH có thể là node.cmd: bản sao gọi nó bằng call (%GOI%) để quay lại dọn tệp tạm (lỗi CAI-5)
  const un = at(/^%GOI% "%~3" "%TEMP%\\nhip-go-cai-dat\\install\.mjs" --target "%~2" --uninstall %4$/, label);
  assert.equal(lines[un + 1], 'set "RC=%ERRORLEVEL%"', 'giữ mã thoát của trình gỡ trước khi dọn');
  const rmTmp = at(/^rmdir \/s \/q "%TEMP%\\nhip-go-cai-dat" >nul 2>nul$/, label);
  const delNode = at(/^if \/i not "%~3"=="node" del "%~3" >nul 2>nul$/, label);
  const pauseErr = at(/^if not "%RC%"=="0" pause$/, label);
  const selfDelete = at(/^\(goto\) 2>nul & del "%~f0"$/, label);
  assert.ok(label < cd && cd < un && un < rmTmp && rmTmp < delNode && delNode < pauseErr && pauseErr < selfDelete, 'thứ tự: rời thư mục cài, gỡ, dọn tệp tạm, pause khi lỗi, tự xoá');
  assert.equal(lines.slice(label).filter((l) => /^pause$/.test(l)).length, 0, 'gỡ xong không bắt bấm phím (kết quả hiện trong hộp thoại)');
  assert.equal(selfDelete, lines.length - 1, 'tự xoá là dòng cuối: sau đó không còn dòng nào để cmd đọc');
  assert.equal(count(/^\(goto\)/), 1);
  assert.ok(lines.slice(label).every((l) => !/%~dp0/.test(l)), 'bản sao không tham chiếu thư mục chứa nó: thư mục cài chỉ đến qua tham số 2');
  assert.equal(count(/--uninstall/), 1, 'chỉ gỡ một lần');
  // Dòng rem: cmd vẫn thay %biến% và hiểu & | < > ^ ( ) trong chú thích (đường dẫn như "R&D" sẽ chạy lệnh lạ), nên không dùng
  const rems = lines.filter((l) => /^\s*rem(\s|$)/i.test(l));
  assert.ok(rems.length >= 8, 'giải thích rõ từng bước');
  for (const l of rems) assert.ok(!/[%&|<>^()]/.test(l.replace(/^\s*rem/i, '')), `dòng rem có ký tự đặc biệt: ${l}`);
  assert.match(cmd, /\r\nrem Tep nay nam trong thu muc cai dat ma buoc go lai xoa ca thu muc do/, 'giải thích vì sao phải chạy hai giai đoạn');
});

test('Cai-dat-Nhip.cmd: ASCII, CRLF, rem an toàn; chưa giải nén thì chỉ cách; Node: runtime\\node.exe → Node.js đủ mới trên máy → tự tải (tools\\tai-node.ps1, kiểm SHA-256); xong thì đóng, lỗi mới pause', () => {
  const cmd = INSTALL_CMD;
  assert.ok(/^[\x00-\x7f]*$/.test(cmd), 'chỉ ASCII');
  assert.ok(!/(^|[^\r])\n/.test(cmd) && cmd.endsWith('\r\n'), 'CRLF');
  const lines = cmd.split('\r\n').slice(0, -1);
  const at = (re, from = 0) => { const i = lines.findIndex((l, k) => k >= from && re.test(l)); assert.ok(i >= 0, `thiếu dòng khớp ${re}`); return i; };
  for (const l of lines.filter((x) => /^\s*rem(\s|$)/i.test(x))) assert.ok(!/[%&|<>^()]/.test(l.replace(/^\s*rem/i, '')), `dòng rem có ký tự đặc biệt: ${l}`);
  const notExtracted = at(/^if not exist "tools\\install\.mjs" goto chua_giai_nen$/);
  const rt = at(/^if exist "runtime\\node\.exe" set "NODE=runtime\\node\.exe"$/);
  const ver = at(/^call node -e ".*process\.versions\.node.*a>22\|\|\(a===22&&b>=13\).*" >nul 2>nul$/);
  const dl = at(/^powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\\tai-node\.ps1"$/);
  const run = at(/^:co_node$/);
  assert.ok(notExtracted < rt && rt < ver && ver < dl && dl < run, 'thứ tự: đã giải nén chưa, Node kèm gói, Node trên máy, tự tải');
  assert.deepEqual(lines.slice(run + 1, run + 4), ['set "GOI="', 'if "%NODE%"=="node" set "GOI=call"', '%GOI% "%NODE%" tools\\install.mjs %*'], 'node trên PATH (có thể là node.cmd) gọi bằng call');
  assert.deepEqual(lines.slice(run + 4, run + 6), ['if errorlevel 1 goto loi', 'exit /b 0'], 'cài xong thì thoát ngay, không pause');
  assert.ok(lines.indexOf(':chua_giai_nen') > 0 && /Extract All/.test(cmd), 'chạy thẳng trong tệp zip thì chỉ cách giải nén');
  assert.ok(!/^\s*\(/m.test(cmd.replace(/\r/g, '')), 'không dùng khối ( ) (dòng node -e có ngoặc trong chuỗi)');
  const ps = fs.readFileSync(path.join(ROOT, 'tools', 'tai-node.ps1'), 'latin1');
  assert.ok(/^[\x00-\x7f]*$/.test(ps), 'tai-node.ps1 chỉ ASCII (PowerShell 5.1 đọc tệp không BOM theo ANSI)');
  assert.match(ps, /https:\/\/nodejs\.org\/dist\/latest-v24\.x\//, 'tải từ nodejs.org, Node.js 24 LTS');
  assert.match(ps, /SHASUMS256\.txt/);
  assert.match(ps, /\[Security\.Cryptography\.SHA256\]::Create\(\)\.ComputeHash/, 'băm SHA-256 bằng .NET (không cần module Utility: chạy được cả khi mở từ PowerShell 7)');
  assert.ok(!/Get-FileHash|Expand-Archive/.test(ps.split(/\r?\n/).filter((l) => !/^\s*#/.test(l)).join('\n')), 'không dùng cmdlet của module (PSModulePath của PowerShell 7 làm chúng hỏng)');
  assert.ok(lines.indexOf('set "PSModulePath="') === dl - 1, 'bỏ PSModulePath ngay trước khi gọi powershell');
  assert.match(ps, /if \(\$got -ne \$hash\) \{ throw/, 'mã SHA-256 không khớp thì dừng, không dùng tệp');
});

/** Quyền Unix của từng mục trong zip (thuộc tính ngoài của thư mục trung tâm; 0 khi không ghi). */
function zipModes(buf) {
  const out = new Map();
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0, n = buf.readUInt16LE(end + 10); i < n; i++) {
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    out.set(name, buf.readUInt16LE(p + 4) >> 8 === 3 ? (buf.readUInt32LE(p + 38) >>> 16) & 0o7777 : 0);
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

test('Gói macOS: Cai-dat-Nhip.command, Cai-dat-Noi-Viet.command, Go-cai-dat-Nhip.command và tools/mac/*.sh có quyền thực thi; không tệp .cmd, không kèm Node.js; trình cài tải Node.js có kiểm SHA-256; gói Windows không có tools/mac/', () => {
  const out = tmp('nhip-pkg-mac-');
  try {
    const m = buildPackage({ root: ROOT, out, os: 'macos', log: () => {} });
    assert.match(path.basename(m.zip), /^Nhip-.+-macos\.zip$/);
    const buf = fs.readFileSync(m.zip);
    const z = readZip(buf);
    const modes = zipModes(buf);
    for (const f of ['Cai-dat-Nhip.command', 'Cai-dat-Noi-Viet.command', 'Go-cai-dat-Nhip.command', 'tools/mac/cai-dat.sh', 'tools/mac/cai-noi-viet.sh']) {
      assert.ok(z.has(`Nhip/${f}`), `có ${f}`);
      assert.equal(modes.get(`Nhip/${f}`), 0o755, `${f} có quyền thực thi`);
    }
    assert.equal(modes.get('Nhip/index.html'), 0, 'tệp thường giữ như cũ');
    assert.ok(![...z.keys()].some((n) => /\.cmd$/i.test(n) || n.startsWith('Nhip/runtime/')), 'không có tệp .cmd, không kèm Node.js');
    assert.ok(!z.has('Nhip/tools/tai-node.ps1'));
    assert.match(z.get('Nhip/Cai-dat-Nhip.command').toString(), /^#!\/bin\/bash\n[\s\S]*exec \/bin\/bash "\$\(cd "\$\(dirname "\$0"\)" && pwd\)\/tools\/mac\/cai-dat\.sh" "\$@"\n$/);
    assert.match(z.get('Nhip/Go-cai-dat-Nhip.command').toString(), /tools\/install\.mjs" --target "\$D" --uninstall --hoi/);
    assert.match(z.get('Nhip/PHIEN-BAN.txt').toString(), /\(macOS\)[\s\S]*bash/);
    const sh = fs.readFileSync(path.join(ROOT, 'tools', 'mac', 'cai-dat.sh'), 'utf8');
    assert.match(sh, /https:\/\/nodejs\.org\/dist\/latest-v24\.x/);
    assert.match(sh, /shasum -a 256/);
    assert.match(sh, /exec "\$NODE" tools\/install\.mjs "\$@"/);
    if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(ROOT, 'tools', 'mac', 'cai-dat.sh')).mode & 0o111, 'tools/mac/cai-dat.sh trong kho có quyền thực thi');
    const w = readZip(fs.readFileSync(buildPackage({ root: ROOT, out, withRuntime: false, log: () => {} }).zip));
    assert.ok(![...w.keys()].some((n) => n.startsWith('Nhip/tools/mac/') || n.endsWith('.command')), 'gói Windows không có tệp riêng của macOS');
    assert.ok(w.has('Nhip/tools/tai-node.ps1') && w.has('Nhip/tools/launch.mjs') && w.has('Nhip/tools/lib/dialog.mjs'));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

/** Mọi tệp trong một thư mục: đường dẫn tương đối, dấu "/". */
const filesUnder = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((d) => (d.isDirectory() ? filesUnder(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name)).split(path.sep).join('/')]));
const isUserData = (rel) => USER_DATA.some((d) => rel === d || rel.startsWith(`${d}/`));

/**
 * Chạy THẬT Go-cai-dat-Nhip.cmd bằng cmd.exe (chỉ Windows; GitHub Actions windows-latest chạy qua `npm run check`), như nhấp đúp
 * trong thư mục cài nhưng có --yes để khỏi hỏi: đây là chỗ duy nhất kiểm được lỗi "The batch file cannot be found" khi tệp tự xoá.
 * Thư mục cài là thư mục tạm, TEMP của lần chạy là thư mục riêng (đếm được tệp tạm), lối tắt trỏ vào thư mục giả qua NHIP_LNK_DIRS
 * để không xoá "Nhịp TOEIC.lnk" thật của người chạy test. Không kèm runtime\node.exe: tệp dùng node trên PATH (nhánh chép
 * node.exe sang thư mục tạm chỉ có trong test cấu trúc ở trên).
 */
test('Gỡ trên Windows thật: cmd.exe chạy Go-cai-dat-Nhip.cmd --yes trong thư mục cài, không báo "The batch file cannot be found"; gỡ tệp ứng dụng, giữ dữ liệu học, không để lại tệp tạm', { skip: process.platform === 'win32' ? false : 'chỉ Windows' }, async () => {
  const root = tmp('nhip-go-');
  const src = path.join(root, 'goi'), target = path.join(root, 'Nhip'), temp = path.join(root, 'tam'), lnks = path.join(root, 'loi-tat');
  try {
    // "Gói" giả đã giải nén: tệp ứng dụng và tools\install.mjs THẬT (tệp gỡ chép nó sang thư mục tạm rồi chạy), cài bằng copyApp
    const readmes = ['content/sessions/README.md', 'content/_inbox/README.md', 'tai-lieu/README.md'];
    for (const f of ['index.html', 'Nhip.cmd', 'js/app.js', 'assets/nhip.ico', ...readmes]) put(src, f);
    fs.mkdirSync(path.join(src, 'tools', 'lib'), { recursive: true });
    // install.mjs và mọi mô-đun nó nạp (SELF_FILES): tệp gỡ chép đúng danh sách này sang thư mục tạm, thiếu tệp nào là dừng
    for (const f of SELF_FILES) fs.copyFileSync(path.join(ROOT, f), path.join(src, f));
    copyApp(src, target);
    writeMarker(target); // như trình cài: trình gỡ chỉ chạy trên thư mục có dấu nhận bản cài
    const cmdFile = path.join(target, 'Go-cai-dat-Nhip.cmd');
    fs.writeFileSync(cmdFile, UNINSTALL_CMD);
    // Người học đã học một thời gian
    const learner = ['du-lieu/nhip.db', 'content/sessions/2026-10-01-cua-toi/session.json', 'content/_inbox/2026-10-01/de.pdf', 'tai-lieu/2026-10-01-cua-toi/de.pdf'];
    for (const f of learner) put(target, f, `CUA NGUOI HOC ${f}`);
    fs.mkdirSync(temp);
    put(lnks, 'Nhịp TOEIC.lnk');
    put(lnks, 'Khac.lnk');
    assert.ok(filesUnder(target).includes('Go-cai-dat-Nhip.cmd') && filesUnder(target).includes('tools/install.mjs'), 'đã cài đủ tệp cần cho trình gỡ');

    // Biến môi trường: bỏ TEMP, TMP cũ trước khi đặt (Windows không phân biệt hoa thường: Temp và TEMP cùng có thì không biết bên nào thắng)
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !['TEMP', 'TMP', 'NHIP_LNK_DIRS'].includes(k.toUpperCase())));
    Object.assign(env, { TEMP: temp, TMP: temp, NHIP_LNK_DIRS: lnks });
    // Như nhấp đúp: cmd.exe chạy tệp với thư mục hiện tại là thư mục cài; stdin rỗng nên pause đi tiếp ngay
    const r = spawnSync('cmd.exe', ['/d', '/c', cmdFile, '--yes'], { cwd: target, input: '', encoding: 'utf8', timeout: 120000, windowsHide: true, env });
    const out = `${r.stdout || ''}${r.stderr || ''}`;
    const shown = `\n--- đầu ra của cmd.exe (trạng thái ${r.status}, tín hiệu ${r.signal}, lỗi ${r.error ? r.error.message : 'không'}) ---\n${out}\n---`;
    assert.ok(!r.error, `cmd.exe không chạy xong (treo ở pause hay choice?)${shown}`);
    assert.doesNotMatch(out, /The batch file cannot be found/i, `tệp .cmd tự xoá giữa chừng${shown}`);
    assert.match(out, /Đã gỡ Nhịp \(\d+ tệp\)/, `thiếu dòng báo đã gỡ của install.mjs${shown}`);
    assert.doesNotMatch(out, /Go chua xong/, `trình gỡ báo lỗi${shown}`);

    // Thư mục cài chỉ còn dữ liệu học (USER_DATA, kể cả README giữ chỗ) và dấu nhận bản cài, nguyên vẹn; tệp ứng dụng và tệp gỡ đã mất
    const left = filesUnder(target).sort();
    assert.deepEqual(left, [...learner, ...readmes, MARKER].sort(), `thư mục cài chỉ còn dữ liệu học${shown}`);
    assert.ok(left.every((f) => isUserData(f) || f === MARKER));
    assert.deepEqual(fs.readdirSync(target).sort(), [MARKER, 'content', 'du-lieu', 'tai-lieu'].sort(), 'thư mục ứng dụng (tools, js, assets) đã dọn hết');
    for (const f of learner) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), `CUA NGUOI HOC ${f}`, `${f} còn nguyên`);

    // Không để lại tệp tạm: bản sao tệp gỡ tự xoá (đợi tối đa vài giây nếu xoá trễ), bản sao install.mjs, dialog.mjs và node đã dọn
    const leftovers = () => ['Go-cai-dat-Nhip-tam.cmd', 'nhip-go-cai-dat', 'nhip-go-cai-dat-node.exe'].filter((n) => fs.existsSync(path.join(temp, n)));
    for (let i = 0; i < 25 && leftovers().length; i++) await new Promise((done) => { setTimeout(done, 200); });
    assert.deepEqual(leftovers(), [], `còn tệp tạm trong TEMP${shown}`);
    // Lối tắt: chỉ "Nhịp TOEIC.lnk" bị xoá (ở thư mục giả), tệp khác giữ nguyên
    assert.ok(!fs.existsSync(path.join(lnks, 'Nhịp TOEIC.lnk')), 'lối tắt Nhịp TOEIC đã bị gỡ');
    assert.ok(fs.existsSync(path.join(lnks, 'Khac.lnk')), 'không xoá lối tắt khác');
  } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

test('Cài: chép ứng dụng, giữ dữ liệu học và bài học khi cài đè; gỡ giữ dữ liệu học; MCP trỏ tới Node kèm gói', () => {
  const src = tmp('nhip-inst-src-'), dir = tmp('nhip-inst-dst-');
  const target = path.join(dir, 'Nhip');
  try {
    for (const f of ['index.html', 'Nhip.cmd', 'tools/content.mjs', 'content/sessions/README.md', 'tai-lieu/README.md', 'data/content.js', `runtime/${NODE_BIN}`]) put(src, f, `moi:${f}`);
    // macOS, Linux: pointMcpToRuntime chỉ trỏ tới runtime/node khi nó chạy được, nên Node giả phải là script chạy được
    if (process.platform !== 'win32') { put(src, `runtime/${NODE_BIN}`, '#!/bin/sh\nexit 0\n'); fs.chmodSync(path.join(src, 'runtime', NODE_BIN), 0o755); }
    put(src, '.mcp.json', JSON.stringify({ mcpServers: { nhip: { command: 'node', args: ['tools/mcp-server.mjs', '--chi-doc'] } } }));
    put(src, '.vscode/mcp.json', JSON.stringify({ servers: { nhip: { type: 'stdio', command: 'node', args: ['x'] } } }));
    let r = copyApp(src, target);
    assert.equal(r.kept, 0);
    // Người học học một thời gian
    put(target, 'du-lieu/nhip.db', 'DU LIEU HOC');
    put(target, 'content/sessions/2026-10-01-cua-toi/session.json', 'BAI CUA TOI');
    put(target, 'tai-lieu/2026-10-01-cua-toi/de.pdf', 'DE CUA CO');
    put(target, 'data/content.js', 'NOI DUNG DA DUNG');
    put(target, 'content/sessions/README.md', 'README cu');
    r = copyApp(src, target);
    assert.equal(fs.readFileSync(path.join(target, 'index.html'), 'utf8'), 'moi:index.html', 'tệp ứng dụng được cập nhật');
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'nhip.db'), 'utf8'), 'DU LIEU HOC');
    assert.equal(fs.readFileSync(path.join(target, 'content', 'sessions', '2026-10-01-cua-toi', 'session.json'), 'utf8'), 'BAI CUA TOI');
    assert.equal(fs.readFileSync(path.join(target, 'data', 'content.js'), 'utf8'), 'NOI DUNG DA DUNG', 'giữ bản đã dựng, dựng lại sau');
    assert.equal(fs.readFileSync(path.join(target, 'content', 'sessions', 'README.md'), 'utf8'), 'README cu');
    assert.equal(r.kept, 3, "README giữ chỗ và data/content.js đã có");
    assert.equal(pointMcpToRuntime(target, { onPath: true }), 0, 'máy có node trên PATH: giữ "node"');
    assert.ok(JSON.parse(fs.readFileSync(path.join(target, '.mcp.json'), 'utf8')).mcpServers.nhip.args.includes('--chi-doc'), 'có node trên PATH: giữ --chi-doc');
    assert.equal(pointMcpToRuntime(target, { onPath: false }), 2);
    assert.equal(JSON.parse(fs.readFileSync(path.join(target, '.mcp.json'), 'utf8')).mcpServers.nhip.command, path.join(target, 'runtime', NODE_BIN));
    // Không có node trên PATH thì lệnh `node …` không chạy: MCP phải đủ tool ghi
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target, '.mcp.json'), 'utf8')).mcpServers.nhip.args, ['tools/mcp-server.mjs']);
    assert.throws(() => uninstall(target), /không phải thư mục cài Nhịp/, 'không có dấu nhận bản cài: từ chối gỡ');
    writeMarker(target, { version: '9.9.9' });
    assert.equal(JSON.parse(fs.readFileSync(path.join(target, MARKER), 'utf8')).app, 'nhip-toeic');
    uninstall(target);
    assert.ok(fs.existsSync(path.join(target, MARKER)), 'gỡ giữ dữ liệu học: giữ cả dấu nhận bản cài (gỡ sạch sau vẫn được)');
    for (const d of USER_DATA) if (d !== 'content/_inbox') assert.ok(fs.existsSync(path.join(target, ...d.split('/'))), `giữ ${d}`);
    assert.ok(!fs.existsSync(path.join(target, 'index.html')));
    assert.ok(!fs.existsSync(path.join(target, 'runtime')));
    uninstall(target, { wipeData: true });
    assert.ok(!fs.existsSync(target), 'gỡ hết khi người học chọn xoá cả dữ liệu');
  } finally { fs.rmSync(src, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Gỡ: xoá cả liên kết tượng trưng của engine/.venv (macOS, Linux), không đụng tệp liên kết trỏ tới; --xoa-du-lieu xoá hết thư mục cài', { skip: process.platform === 'win32' ? 'tạo liên kết trên Windows cần quyền riêng; venv Windows không dùng liên kết' : false }, () => {
  const dir = tmp('nhip-inst-link-'), outside = tmp('nhip-inst-ngoai-');
  const target = path.join(dir, 'Nhip');
  try {
    for (const f of ['index.html', 'engine/.venv/bin/python3.12', 'engine/.venv/lib/python3.12/site.py', 'du-lieu/nhip.db']) put(target, f, f);
    put(outside, 'python3.12', 'PYTHON NGOAI');
    fs.symlinkSync('python3.12', path.join(target, 'engine/.venv/bin/python'));
    fs.symlinkSync(path.join(outside, 'python3.12'), path.join(target, 'engine/.venv/bin/python3'));
    fs.symlinkSync('lib', path.join(target, 'engine/.venv/lib64'));
    fs.symlinkSync(outside, path.join(target, 'engine/.venv/ngoai'));
    writeMarker(target);
    uninstall(target);
    assert.ok(!fs.existsSync(path.join(target, 'engine')), 'không còn engine/.venv (kể cả liên kết)');
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'nhip.db'), 'utf8'), 'du-lieu/nhip.db', 'giữ dữ liệu học');
    assert.equal(fs.readFileSync(path.join(outside, 'python3.12'), 'utf8'), 'PYTHON NGOAI', 'không xoá tệp ngoài thư mục cài mà liên kết trỏ tới');
    uninstall(target, { wipeData: true });
    assert.ok(!fs.existsSync(target), 'gỡ sạch thư mục cài');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});

test('Cài: lối tắt "Nhịp TOEIC" chạy node tools\\launch.mjs thu nhỏ (không cửa sổ dòng lệnh ở lại), có biểu tượng; đường dẫn có dấu tiếng Việt giữ nguyên (thư mục tạm, không đụng Desktop)', { skip: process.platform !== 'win32' ? 'chỉ Windows' : false }, () => {
  const dir = tmp('nhip-lnk-');
  try {
    const target = path.join(dir, 'Nhip có dấu');
    fs.mkdirSync(target);
    const made = makeShortcuts(target, { dirs: [dir] });
    assert.equal(made.length, 1);
    assert.ok(fs.existsSync(made[0]) && made[0].endsWith('Nhịp TOEIC.lnk'));
    const [tgt, args, icon, style, wd] = readShortcut(made[0]);
    assert.equal(tgt.toLowerCase(), process.execPath.toLowerCase(), 'không có runtime\\node.exe: dùng đúng node đang chạy trình cài (đường dẫn đầy đủ)');
    assert.equal(args, `"${path.join(target, 'tools', 'launch.mjs')}"`);
    assert.equal(icon, `${path.join(target, 'assets', 'nhip.ico')},0`);
    assert.equal(style, '7', 'cửa sổ của trình mở thu nhỏ (đóng ngay khi đã mở trình duyệt)');
    assert.equal(wd, target);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Cai-dat-Noi-Viet.cmd: ASCII, CRLF, rem an toàn, kiểm engine\\pyproject.toml, tự cài uv bản ghim (kiểm SHA-256) và chạy sync --locked --no-dev', () => {
  const cmd = fs.readFileSync(path.join(ROOT, 'Cai-dat-Noi-Viet.cmd'), 'latin1');
  assert.ok(/^[\x00-\x7f]*$/.test(cmd), 'chỉ ASCII: không dấu tiếng Việt trong .cmd');
  assert.ok(!/(^|[^\r])\n/.test(cmd) && cmd.endsWith('\r\n'), 'mọi dòng kết thúc bằng CRLF');
  const lines = cmd.split('\r\n').slice(0, -1);
  const rems = lines.filter((l) => /^\s*rem(\s|$)/i.test(l));
  assert.ok(rems.length >= 1);
  for (const l of rems) assert.ok(!/[%&|<>^()]/.test(l.replace(/^\s*rem/i, '')), `dòng rem có ký tự đặc biệt: ${l}`);
  assert.match(cmd, /if not exist "engine\\pyproject\.toml"/);
  // Không chạy script tải từ mạng (irm | iex); uv bản ghim, kiểm SHA-256 trước khi giải nén
  assert.doesNotMatch(cmd, /\|\s*iex\b|install\.ps1/i);
  assert.match(cmd, /set "UV_VERSION=\d+\.\d+\.\d+"/);
  assert.match(cmd, /set "UV_SHA256=[0-9a-f]{64}"/);
  assert.match(cmd, /releases\/download\/%UV_VERSION%\/uv-x86_64-pc-windows-msvc\.zip/);
  assert.ok(cmd.indexOf('Get-FileHash -Algorithm SHA256') < cmd.indexOf('Expand-Archive'), 'kiểm SHA-256 trước khi giải nén');
  // Trình cài (Inno, 32-bit) mở tệp này bằng cmd 32-bit: PROCESSOR_ARCHITECTURE=x86, kiến trúc thật ở PROCESSOR_ARCHITEW6432
  assert.match(cmd, /if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"/);
  assert.match(cmd, /if \/i "%ARCH%"=="AMD64" \(/, 'tải uv bản ghim theo kiến trúc thật của máy');
  assert.doesNotMatch(cmd, /"%PROCESSOR_ARCHITECTURE%"=="AMD64"/);
  const ps = lines.findIndex((l) => /^\s*powershell /.test(l));
  assert.equal(lines[ps - 1].trim(), 'set "PSModulePath="', 'bỏ PSModulePath ngay trước khi gọi powershell (Get-FileHash, Expand-Archive)');
  // uv sync hỏng không chỉ vì mạng: Nhịp đang mở giữ tệp trong engine\.venv, uv quá cũ không đọc được uv.lock
  assert.match(cmd, /dong Nhip/i);
  assert.match(cmd, /uv qua cu/i);
  assert.match(cmd, /"%UV%" sync --locked --no-dev/);
  assert.match(cmd, /--yes/);
});

test('F-02: trình cài Nói & Viết macOS cũng không "curl | sh"; cùng phiên bản uv ghim với bản Windows; trang Nói & Viết không gợi ý irm | iex', () => {
  const sh = fs.readFileSync(path.join(ROOT, 'tools', 'mac', 'cai-noi-viet.sh'), 'utf8');
  const cmd = fs.readFileSync(path.join(ROOT, 'Cai-dat-Noi-Viet.cmd'), 'latin1');
  assert.doesNotMatch(sh, /curl[^\n]*\|\s*(ba)?sh\b|install\.sh/);
  assert.match(sh, /shasum -a 256/);
  assert.match(sh, /UV_SHA256_ARM64="[0-9a-f]{64}"/);
  assert.match(sh, /UV_SHA256_X64="[0-9a-f]{64}"/);
  assert.equal(sh.match(/UV_VERSION="([^"]+)"/)[1], cmd.match(/UV_VERSION=([^"]+)"/)[1], 'cùng phiên bản uv');
  const sw = fs.readFileSync(path.join(ROOT, 'js', 'features', 'sw.js'), 'utf8');
  assert.doesNotMatch(sw, /\|\s*iex\b|install\.ps1/i);
});


test('Cài đè: tệp giống hệt không ghi lại (node.exe cùng bản); Windows tạm khoá tệp (EBUSY/EPERM/EACCES) thì thử lại, lỗi khác báo ngay', () => {
  const src = tmp('nhip-inst-src-'), dir = tmp('nhip-inst-dst-');
  const target = path.join(dir, 'Nhip');
  try {
    put(src, `runtime/${NODE_BIN}`, 'NODE');
    put(src, 'index.html', 'moi');
    copyApp(src, target);
    const writes = [];
    put(src, 'index.html', 'moi-hon');
    copyApp(src, target, { write: (to, data) => { writes.push(path.basename(to)); fs.writeFileSync(to, data); } });
    assert.deepEqual(writes, ['index.html.moi'], 'chỉ ghi tệp đã đổi (qua tệp tạm), không đụng runtime');
    assert.equal(fs.existsSync(path.join(target, 'index.html.moi')), false, 'đổi tên xong không còn tệp tạm');
    assert.equal(fs.readFileSync(path.join(target, 'index.html'), 'utf8'), 'moi-hon');
  } finally {
    fs.rmSync(src, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true });
  }
  // Thử lại: hai lần EBUSY rồi được
  let n = 0;
  const waits = [];
  const busy = (code) => Object.assign(new Error(code), { code });
  const tried = writeFileRetry('x', 'y', { win: true, wait: (ms) => waits.push(ms), write: () => { if (n++ < 2) throw busy('EBUSY'); } });
  assert.equal(tried, 2);
  assert.deepEqual(waits, [250, 500]);
  // Lỗi khác (ENOSPC) và máy không phải Windows: ném ngay, không chờ
  assert.throws(() => writeFileRetry('x', 'y', { win: true, wait: () => { throw new Error('không được chờ'); }, write: () => { throw busy('ENOSPC'); } }), /ENOSPC/);
  assert.throws(() => writeFileRetry('x', 'y', { win: false, wait: () => { throw new Error('không được chờ'); }, write: () => { throw busy('EBUSY'); } }), /EBUSY/);
  // Khoá mãi: hết số lần thì ném
  assert.throws(() => writeFileRetry('x', 'y', { win: true, tries: 3, wait: () => {}, write: () => { throw busy('EPERM'); } }), /EPERM/);
});

test('Cập nhật: ghi qua tệp .moi rồi đổi tên; đổi tên hỏng thì tệp cũ còn nguyên và không để lại tệp tạm', () => {
  const dir = tmp('nhip-atomic-');
  try {
    const to = path.join(dir, 'index.html');
    fs.writeFileSync(to, 'cu');
    const err = Object.assign(new Error('khoá'), { code: 'ENOSPC' });
    assert.throws(() => writeAtomic(to, 'moi', { rename: () => { throw err; } }), /khoá/);
    assert.equal(fs.readFileSync(to, 'utf8'), 'cu', 'tệp cũ còn nguyên');
    assert.equal(fs.existsSync(`${to}.moi`), false, 'xoá tệp tạm');
    writeAtomic(to, 'moi');
    assert.equal(fs.readFileSync(to, 'utf8'), 'moi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Tắt tiến trình sót: so cả đường dẫn 8.3 của Windows (NGUYEN~1) với thư mục cài', () => {
  assert.equal(shortPath('C:\\x', { win: false }), '');
  const asked = [];
  const run = (script, env) => { asked.push({ script, env }); return { stdout: 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Nhip\r\n' }; };
  assert.equal(shortPath('C:\\Users\\Nguyễn Văn\\AppData\\Local\\Nhip', { win: true, run }), 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Nhip');
  // Đường dẫn đi qua biến môi trường, không ghép vào câu lệnh: ghép ("…") cho cmd.exe thì Node đổi " thành \" và tên ngắn trả về bị hỏng
  assert.match(String(asked[0].env && asked[0].env.NHIP_P), /Nguyễn Văn\\AppData\\Local\\Nhip$/);
  assert.match(String(asked[0].script), /ShortPath/);
  assert.doesNotMatch(String(asked[0].script), /Nguyễn Văn/);
  const target = path.join(os.tmpdir(), 'Nguyễn Văn', 'Nhip');
  const procs = [
    { pid: 10, ppid: 1, exe: 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Nhip\\runtime\\node.exe', cmd: 'node.exe tools\\server.mjs' },
    { pid: 11, ppid: 1, exe: 'C:\\Program Files\\Other\\app.exe', cmd: 'app.exe' },
  ];
  const killed = [];
  const hit = stopLeftoverProcesses(target, { list: () => procs, kill: (pid) => killed.push(pid), self: 999, short: () => 'C:\\Users\\NGUYEN~1\\AppData\\Local\\Nhip' });
  assert.deepEqual([...hit], [10]);
  assert.deepEqual(killed, [10]);
});
