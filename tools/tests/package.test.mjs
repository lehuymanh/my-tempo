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
import { copyApp, uninstall, pointMcpToRuntime, makeShortcuts, readShortcut, USER_DATA } from '../install.mjs';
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
      'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md', 'tools/tests/fixtures/ipa-gold.private.json', 'data/khac.json',
      'engine/pyproject.toml', 'engine/uv.lock', 'engine/src/toeic_grader/__init__.py']) put(root, f);
    // Riêng tư: phải bị bỏ
    for (const f of ['du-lieu/nhip.db', 'content/sessions/2026-10-01-cua-toi/session.json', 'content/_inbox/2026-10-01/de.pdf',
      'tai-lieu/2026-10-01-cua-toi/de.pdf', '.claude/settings.local.json', 'docs/thu-nghiem/x.md', 'data/content.js', '.git/config', 'dist/old.zip',
      'engine/.venv/Scripts/python.exe', 'engine/src/toeic_grader/__pycache__/x.pyc', 'engine/.pytest_cache/README.md']) put(root, f);
    const names = collect(root);
    for (const bad of ['du-lieu/nhip.db', 'content/sessions/2026-10-01-cua-toi/session.json', 'content/_inbox/2026-10-01/de.pdf', 'tai-lieu/2026-10-01-cua-toi/de.pdf',
      '.claude/settings.local.json', 'docs/thu-nghiem/x.md', 'data/content.js', '.git/config', 'dist/old.zip',
      'engine/.venv/Scripts/python.exe', 'engine/src/toeic_grader/__pycache__/x.pyc', 'engine/.pytest_cache/README.md']) assert.ok(!names.includes(bad), bad);
    for (const ok of ['index.html', 'js/app.js', 'content/sessions/README.md', 'tai-lieu/README.md', '.claude/settings.json',
      'data/tu-dien-loi.js', 'data/tu-dien-loi.NOTICE.md', 'engine/pyproject.toml', 'engine/uv.lock', 'engine/src/toeic_grader/__init__.py']) assert.ok(names.includes(ok), ok);
    assert.ok(!names.includes('tools/tests/fixtures/ipa-gold.private.json'), 'bộ vàng phiên âm riêng không vào gói');
    assert.ok(!names.includes('data/khac.json'), 'data/ chỉ có tệp được phép');
    assert.ok(assertClean(names));
    assert.throws(() => assertClean(['data/khac.json']), /riêng tư/, 'tệp khác trong data/ vẫn bị cấm');
    assert.throws(() => assertClean(['index.html', 'content/sessions/2026-10-01-x/session.json']), /riêng tư/);
    assert.throws(() => assertClean(['du-lieu/nhip.db']), /riêng tư/);
    assert.throws(() => assertClean(['engine/.venv/Scripts/python.exe']), /riêng tư/);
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
test('Gỡ cài đặt: Go-cai-dat-Nhip.cmd tự chép sang thư mục tạm rồi chạy bản sao (không call), bản sao gỡ, hiện kết quả, pause, tự xoá; CRLF, ASCII, còn câu hỏi xác nhận và việc chép node.exe', () => {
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

  // Giai đoạn 1 (trước nhãn): hỏi xác nhận rồi mới chép (--yes bỏ qua câu hỏi); chép node.exe và install.mjs; chép chính nó; chạy bản sao rồi dừng
  const question = at(/^echo Go Nhip\? /);
  const ask = at(/^if \/i not "%~1"=="--yes" \($/);
  const confirm = at(/^ {2}choice \/c YN \/m "Tiep tuc"$/);
  assert.equal(confirm, ask + 1, 'câu hỏi nằm trong khối chỉ chạy khi không có --yes');
  assert.equal(lines[confirm + 1], '  if errorlevel 2 exit /b 0', 'N thì thoát, chưa chép gì');
  assert.equal(lines[confirm + 2], ')');
  assert.ok(question < ask && ask < label, 'thông báo, rồi câu hỏi (trừ khi --yes), đều ở giai đoạn 1');
  assert.equal(lines.filter((l) => !/^\s*rem(\s|$)/i.test(l) && /--yes/.test(l)).length, 1, '--yes chỉ được dùng ở một chỗ: bỏ qua câu hỏi');
  assert.equal(count(/\bchoice\b/), 1, 'đúng một câu hỏi');
  const nodeCopy = at(/^ {2}copy \/y "%~dp0runtime\\node\.exe" "%TEMP%\\nhip-go-cai-dat-node\.exe" >nul$/);
  at(/^ {2}set "NODE=%TEMP%\\nhip-go-cai-dat-node\.exe"$/);
  assert.ok(lines.some((l) => l === 'set "NODE=node"'), 'không có runtime thì dùng node trên PATH');
  const installCopy = at(/^copy \/y "%~dp0tools\\install\.mjs" "%TEMP%\\nhip-go-cai-dat\.mjs" >nul$/);
  const selfCopy = at(/^copy \/y "%~f0" "%TEMP%\\Go-cai-dat-Nhip-tam\.cmd" >nul$/);
  const run = at(/^"%TEMP%\\Go-cai-dat-Nhip-tam\.cmd" --ban-sao "%~dp0\." "%NODE%"$/);
  assert.ok(confirm < nodeCopy && nodeCopy < installCopy && installCopy < selfCopy && selfCopy < run && run < label, 'thứ tự: hỏi, chép node, chép install.mjs, chép chính nó, chạy bản sao');
  assert.equal(lines[selfCopy + 1], 'if errorlevel 1 (', 'chép chính nó không được thì dừng, chưa gỡ gì');
  assert.equal(lines[run + 1], 'exit /b');
  assert.equal(count(/^\s*call\s/i), 0, 'không dùng call: call quay lại tệp gốc đã bị xoá');
  assert.ok(lines.slice(0, label).every((l) => !/--uninstall/.test(l)), 'giai đoạn 1 chưa gỡ gì');
  // Thư mục cài truyền đi dưới dạng "%~dp0." (có dấu chấm): "…\Nhip\" làm \" thành dấu nháy thoát trong dòng lệnh của node
  assert.ok(!/%~dp0"/.test(cmd), 'không truyền "%~dp0" trơn (kết thúc bằng dấu gạch chéo ngược)');

  // Giai đoạn 2 (sau nhãn): rời thư mục cài, gỡ bằng bản sao, dọn tệp tạm, pause, tự xoá ở dòng cuối
  const cd = at(/^cd \/d "%TEMP%"$/, label);
  const un = at(/^"%~3" "%TEMP%\\nhip-go-cai-dat\.mjs" --target "%~2" --uninstall$/, label);
  const delMjs = at(/^del "%TEMP%\\nhip-go-cai-dat\.mjs" >nul 2>nul$/, label);
  const delNode = at(/^if \/i not "%~3"=="node" del "%~3" >nul 2>nul$/, label);
  const pause = at(/^pause$/, un);
  const selfDelete = at(/^\(goto\) 2>nul & del "%~f0"$/, label);
  assert.ok(label < cd && cd < un && un < delMjs && delMjs < delNode && delNode < pause && pause < selfDelete, 'thứ tự: rời thư mục cài, gỡ, dọn tệp tạm, pause, tự xoá');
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
    fs.mkdirSync(path.join(src, 'tools'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'tools', 'install.mjs'), path.join(src, 'tools', 'install.mjs'));
    copyApp(src, target);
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

    // Thư mục cài chỉ còn dữ liệu học (USER_DATA, kể cả README giữ chỗ), nguyên vẹn; tệp ứng dụng và chính tệp gỡ đã mất
    const left = filesUnder(target).sort();
    assert.deepEqual(left, [...learner, ...readmes].sort(), `thư mục cài chỉ còn dữ liệu học${shown}`);
    assert.ok(left.every(isUserData));
    assert.deepEqual(fs.readdirSync(target).sort(), ['content', 'du-lieu', 'tai-lieu'], 'thư mục ứng dụng (tools, js, assets) đã dọn hết');
    for (const f of learner) assert.equal(fs.readFileSync(path.join(target, ...f.split('/')), 'utf8'), `CUA NGUOI HOC ${f}`, `${f} còn nguyên`);

    // Không để lại tệp tạm: bản sao tệp gỡ tự xoá (đợi tối đa vài giây nếu xoá trễ), bản sao install.mjs và node đã dọn
    const leftovers = () => ['Go-cai-dat-Nhip-tam.cmd', 'nhip-go-cai-dat.mjs', 'nhip-go-cai-dat-node.exe'].filter((n) => fs.existsSync(path.join(temp, n)));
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
    put(src, '.mcp.json', JSON.stringify({ mcpServers: { nhip: { command: 'node', args: ['tools/mcp-server.mjs'] } } }));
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
    assert.equal(pointMcpToRuntime(target, { onPath: false }), 2);
    assert.equal(JSON.parse(fs.readFileSync(path.join(target, '.mcp.json'), 'utf8')).mcpServers.nhip.command, path.join(target, 'runtime', NODE_BIN));
    uninstall(target);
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
    uninstall(target);
    assert.ok(!fs.existsSync(path.join(target, 'engine')), 'không còn engine/.venv (kể cả liên kết)');
    assert.equal(fs.readFileSync(path.join(target, 'du-lieu', 'nhip.db'), 'utf8'), 'du-lieu/nhip.db', 'giữ dữ liệu học');
    assert.equal(fs.readFileSync(path.join(outside, 'python3.12'), 'utf8'), 'PYTHON NGOAI', 'không xoá tệp ngoài thư mục cài mà liên kết trỏ tới');
    uninstall(target, { wipeData: true });
    assert.ok(!fs.existsSync(target), 'gỡ sạch thư mục cài');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});

test('Cài: lối tắt "Nhịp TOEIC" chạy Nhip.cmd thu nhỏ, có biểu tượng; đường dẫn có dấu tiếng Việt giữ nguyên (thư mục tạm, không đụng Desktop)', { skip: process.platform !== 'win32' ? 'chỉ Windows' : false }, () => {
  const dir = tmp('nhip-lnk-');
  try {
    const target = path.join(dir, 'Nhip có dấu');
    fs.mkdirSync(target);
    const made = makeShortcuts(target, { dirs: [dir] });
    assert.equal(made.length, 1);
    assert.ok(fs.existsSync(made[0]) && made[0].endsWith('Nhịp TOEIC.lnk'));
    const [tgt, args, icon, style, wd] = readShortcut(made[0]);
    assert.match(tgt, /cmd\.exe$/i);
    assert.equal(args, `/c "${path.join(target, 'Nhip.cmd')}"`);
    assert.equal(icon, `${path.join(target, 'assets', 'nhip.ico')},0`);
    assert.equal(style, '7', 'cửa sổ máy chủ thu nhỏ');
    assert.equal(wd, target);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Cai-dat-Noi-Viet.cmd: ASCII, CRLF, rem an toàn, kiểm engine\\pyproject.toml, tự cài uv và chạy sync --locked --no-dev', () => {
  const cmd = fs.readFileSync(path.join(ROOT, 'Cai-dat-Noi-Viet.cmd'), 'latin1');
  assert.ok(/^[\x00-\x7f]*$/.test(cmd), 'chỉ ASCII: không dấu tiếng Việt trong .cmd');
  assert.ok(!/(^|[^\r])\n/.test(cmd) && cmd.endsWith('\r\n'), 'mọi dòng kết thúc bằng CRLF');
  const lines = cmd.split('\r\n').slice(0, -1);
  const rems = lines.filter((l) => /^\s*rem(\s|$)/i.test(l));
  assert.ok(rems.length >= 1);
  for (const l of rems) assert.ok(!/[%&|<>^()]/.test(l.replace(/^\s*rem/i, '')), `dòng rem có ký tự đặc biệt: ${l}`);
  assert.match(cmd, /if not exist "engine\\pyproject\.toml"/);
  assert.match(cmd, /irm https:\/\/astral\.sh\/uv\/install\.ps1 \| iex/);
  assert.match(cmd, /"%UV%" sync --locked --no-dev/);
  assert.match(cmd, /--yes/);
});

