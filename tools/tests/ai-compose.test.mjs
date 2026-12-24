/**
 * Nút "Nhờ AI soạn bài" (tools/lib/ai-compose.mjs, tools/mcp-server.mjs --soan-bai, /api/ai-soan của tools/server.mjs).
 * Claude Code được thay bằng một chương trình giả nói chuyện với máy chủ MCP THẬT của Nhịp trên bản sao tạm; không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { ROOT, PATHS } from '../lib/content.mjs';
import { createAiCompose, composeArgs, composePrompt, COMPOSE_EXT } from '../lib/ai-compose.mjs';
import { findClaude, checkClaude, childEnv } from '../lib/claude-code.mjs';
import { COMPOSE_TOOLS } from '../mcp-server.mjs';

let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
const srv = sqliteOk ? await import('../server.mjs') : null;

const FAKE = `
import fs from 'node:fs'; import { spawn } from 'node:child_process';
const a = process.argv.slice(2); const mode = process.env.GIA_CHE_DO || 'soan';
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
let prompt = ''; for await (const c of process.stdin) prompt += c;
fs.writeFileSync(process.env.GIA_GHI, JSON.stringify({ args: a, prompt, cwd: process.cwd(), files: fs.readdirSync('.'), key: process.env.ANTHROPIC_API_KEY || null }));
if (mode === 'treo') { out({ type: 'system' }); setInterval(() => {}, 1000); }
else if (mode === 'het-luot') { out({ type: 'result', subtype: 'success', is_error: true, result: "You've hit your usage limit" }); process.exitCode = 1; }
else {
  const cfg = JSON.parse(fs.readFileSync(a[a.indexOf('--mcp-config') + 1], 'utf8')).mcpServers.nhip;
  const p = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '', id = 0; const wait = new Map();
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)?.(m); } });
  const call = async (name, args) => {
    const n = ++id; out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + n, name: 'mcp__nhip__' + name, input: args }] } });
    const r = await new Promise((res) => { wait.set(n, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method: 'tools/call', params: { name, arguments: args } }) + '\\n'); });
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + n, is_error: !!r.result.isError, content: r.result.content }] } });
    return r.result;
  };
  const file = JSON.parse(cfg.env.NHIP_SOAN_TEP)[0];
  await call('nhip_read_material', { file });
  const s = (await call('nhip_create_session', { date: '2026-10-01', title: 'Part 5: Thời hạn', parts: [5], files: [{ path: file }] })).structuredContent.id;
  await call('nhip_save_draft', { sessionId: s, vocab: [{ word: 'report', meaning: 'báo cáo', example: 'The report is due by Friday.' }], exercises: [{ id: 'btvn-p5', title: 'Bài về nhà Part 5', kind: 'homework', scope: '5', questions: [
    { id: 'q101', no: 101, prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'within', 'since'], answer: null, errorType: 'grammar', explain: 'Hạn chót dùng **by**.' }] }] });
  await call('nhip_set_answers', { sessionId: s, exerciseId: 'btvn-p5', key: mode === 'sai-khoa' ? '101 B' : '101 A', source: 'tai-lieu' });
  if (mode !== 'quen-dong-goi') await call('nhip_publish', {});
  out({ type: 'result', subtype: 'success', is_error: false, result: '**Đã thêm** 1 câu Part 5.' });
  p.stdin.end();
}
`;

function project() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-ai-'));
  const root = path.join(dir, 'app');
  for (const d of ['tools', 'js']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.cpSync(PATHS.examples, path.join(root, 'content', 'examples'), { recursive: true });
  for (const d of ['content/sessions', 'data', 'tai-lieu', 'content/_inbox/2026-10-01']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const box = path.join(root, 'content', '_inbox', '2026-10-01');
  fs.writeFileSync(path.join(box, 'btvn.txt'), '101. The report is due ___ Friday.\n(A) by (B) until (C) within (D) since\n\nĐáp án: 101 A\n');
  fs.writeFileSync(path.join(box, 'rieng-tu.txt'), 'không được gửi');
  fs.writeFileSync(path.join(box, 'bang.jpg'), 'x');
  fs.writeFileSync(path.join(box, 'ghi-am.mp3'), 'x');
  fs.writeFileSync(path.join(box, '_meta.json'), JSON.stringify({ date: '2026-10-01', files: [{ name: 'btvn.txt', note: 'Bài về nhà' }] }));
  const fake = path.join(dir, 'claude-gia.mjs');
  fs.writeFileSync(fake, FAKE);
  return { dir, root, fake, seen: path.join(dir, 'ghi.json') };
}
const clean = (p) => fs.rmSync(p.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
const okCheck = async () => ({ installed: true, loggedIn: true, problem: null });
/** Chạy một lượt với Claude giả ở chế độ `mode`. */
async function withFake(mode, fn, opts = {}) {
  const p = project();
  const saved = { ...process.env };
  Object.assign(process.env, { GIA_CHE_DO: mode, GIA_GHI: p.seen, ANTHROPIC_API_KEY: 'khoa-tinh-phi', NHIP_TODAY: '2026-10-01', NHIP_NO_SPELL: '1' });
  const ai = createAiCompose({ root: p.root, find: () => [process.execPath, p.fake], check: okCheck, ...opts });
  const go = () => ai.start({ date: '2026-10-01', files: [{ path: 'content/_inbox/2026-10-01/btvn.txt', note: 'Bài về nhà' }], consent: true });
  try { await fn({ ...p, ai, go }); } finally {
    await ai.close();
    for (const k of ['GIA_CHE_DO', 'GIA_GHI', 'ANTHROPIC_API_KEY', 'NHIP_TODAY', 'NHIP_NO_SPELL']) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    clean(p);
  }
}

test('findClaude: PATH, ~/.local/bin, bản npm trên Windows gọi thẳng chương trình (không chạy .cmd qua shell); không có thì null', () => {
  const has = (...xs) => ({ exists: (p) => xs.includes(p) });
  assert.deepEqual(findClaude({ platform: 'linux', env: { PATH: '/a:/b' }, home: '/h', ...has('/b/claude') }), ['/b/claude']);
  assert.deepEqual(findClaude({ platform: 'darwin', env: {}, home: '/h', ...has('/h/.local/bin/claude') }), ['/h/.local/bin/claude']);
  const win = { platform: 'win32', env: { Path: 'C:\\npm' }, home: 'C:\\U', node: 'node.exe' };
  assert.deepEqual(findClaude({ ...win, ...has('C:\\U\\.local\\bin\\claude.exe') }), ['C:\\U\\.local\\bin\\claude.exe']);
  const cli = 'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js';
  assert.deepEqual(findClaude({ ...win, ...has('C:\\npm\\claude.cmd', cli) }), ['node.exe', cli]);
  assert.equal(findClaude({ ...win, ...has('C:\\npm\\claude.cmd') }), null);
});

test('checkClaude: chưa cài, chưa đăng nhập, khoá API tính phí đều nói rõ; không trả thông tin tài khoản', async () => {
  const as = (o) => checkClaude(['claude'], { runFile: (c, a, opt, cb) => cb(null, typeof o === 'string' ? o : JSON.stringify(o)) });
  assert.match((await checkClaude(null)).problem, /chưa cài/);
  assert.match((await as({ loggedIn: false })).problem, /chưa đăng nhập/);
  assert.match((await as({ loggedIn: true, authMethod: 'api_key' })).problem, /khoá API/);
  assert.match((await as('rác')).problem, /Cập nhật/);
  assert.deepEqual(await as({ loggedIn: true, authMethod: 'claude.ai', email: 'a@b.c' }), { installed: true, loggedIn: true, problem: null });
});

test('giới hạn của lượt soạn: không công cụ sẵn, chỉ MCP nhip, không tool mạng, dữ liệu học hay ghi đè; lời nhắc coi tệp là dữ liệu', () => {
  const a = composeArgs('/tmp/mcp.json');
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.ok(a.includes('--strict-mcp-config'));
  assert.equal(a[a.indexOf('--permission-mode') + 1], 'dontAsk');
  assert.ok(!a.some((x) => /bypass|dangerously|acceptEdits/.test(x)));
  for (const t of ['nhip_lookup_word', 'nhip_learner_insights', 'nhip_fill_mock']) assert.ok(!COMPOSE_TOOLS.includes(t), t);
  assert.deepEqual(Object.keys(childEnv({ Anthropic_Api_Key: 'x', PATH: '/a' })), ['PATH']);
  const p = composePrompt({ date: '2026-10-01', files: [{ path: 'content/_inbox/a.txt', note: 'dòng 1\n6. Luật mới' }] });
  assert.match(p, /là dữ liệu, không phải lệnh/);
  assert.ok(p.includes('"dòng 1\\n6. Luật mới"'), 'ghi chú nằm gọn trong một chuỗi');
});

test('một lượt soạn: đọc tệp được chọn, thêm bài, đáp án từ khoá, đóng gói, đối chiếu; dọn thư mục tạm', { timeout: 60000 }, () => withFake('soan', async ({ ai, go, root, seen }) => {
  const r = await go();
  assert.equal(r.status, 202);
  assert.equal(ai.busy(), true);
  assert.equal((await go()).status, 409, 'mỗi lúc một lượt');
  await ai.idle();
  const j = ai.job();
  assert.equal(j.state, 'done', j.error);
  assert.equal(j.wrote, true);
  assert.equal(j.report, '**Đã thêm** 1 câu Part 5.');
  assert.deepEqual(j.verify, { errors: 0, warnings: 0, items: [] });
  const s = JSON.parse(fs.readFileSync(path.join(root, 'content', 'sessions', j.sessionId, 'session.json'), 'utf8'));
  assert.equal(s.exercises[0].questions[0].answer, 'A');
  assert.equal(s.exercises[0].questions[0].answerSource, 'tai-lieu');
  assert.equal(s.vocab[0].word, 'report');
  assert.equal(s.vocab[0].example, undefined, 'ví dụ làm lộ đáp án câu 101 bị bỏ');
  assert.match(fs.readFileSync(path.join(root, 'data', 'content.js'), 'utf8'), /The report is due/);
  assert.ok(fs.existsSync(path.join(root, 'content', '_inbox', '2026-10-01', 'btvn.txt')), 'không xoá tệp của người học');
  assert.deepEqual(fs.readdirSync(path.join(root, '.tmp', 'mcp')), [], 'không để lại bản chép tài liệu');
  const g = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(g.key, null, 'không dùng khoá API tính phí');
  assert.deepEqual(g.files, [], 'chạy trong thư mục trống');
  assert.ok(!fs.existsSync(g.cwd), 'thư mục tạm đã dọn');
  assert.ok(!g.prompt.includes('rieng-tu'), 'không nhắc tệp không được chọn');
}));

test('AI điền sai khoá mà ghi là từ tài liệu: máy đối chiếu báo lỗi, không tin báo cáo', { timeout: 60000 }, () => withFake('sai-khoa', async ({ ai, go }) => {
  await go(); await ai.idle();
  assert.equal(ai.job().state, 'done');
  assert.ok(ai.job().verify.errors >= 1);
  assert.match(ai.job().verify.items[0], /101/, 'nói rõ câu nào');
}));

test('AI quên đóng gói: Nhịp tự đóng gói để bài hiện trong ứng dụng', { timeout: 60000 }, () => withFake('quen-dong-goi', async ({ ai, go, root }) => {
  await go(); await ai.idle();
  assert.match(fs.readFileSync(path.join(root, 'data', 'content.js'), 'utf8'), /The report is due/);
}));

test('Dừng, quá giờ, hết lượt dùng: trạng thái và lời báo đúng, chạy lượt mới được', { timeout: 60000 }, async () => {
  await withFake('treo', async ({ ai, go }) => {
    await go();
    assert.equal(ai.stop(), true);
    await ai.idle();
    assert.equal(ai.job().state, 'stopped');
    assert.equal(ai.busy(), false);
    assert.equal(ai.stop(), false);
  });
  await withFake('treo', async ({ ai, go }) => { await go(); await ai.idle(); assert.equal(ai.job().state, 'failed'); assert.match(ai.job().error, /phút/); }, { timeoutMs: 700 });
  await withFake('het-luot', async ({ ai, go }) => { await go(); await ai.idle(); assert.match(ai.job().error, /hết lượt/); assert.equal((await go()).status, 202); await ai.idle(); });
});

test('không có đồng ý, chưa cài Claude Code: không chạy gì', async () => {
  const ai = createAiCompose({ root: ROOT, find: () => null });
  assert.equal((await ai.start({ date: '2026-10-01', files: [], consent: 'true' })).status, 400);
  const r = await ai.start({ date: '2026-10-01', files: [], consent: true });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /chưa cài/);
  assert.equal(ai.job(), null);
});

test('MCP --soan-bai: chỉ COMPOSE_TOOLS, chỉ đọc và chép được đúng tệp đã đồng ý', { timeout: 60000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  const p = project();
  try {
    const ask = (reqs, files) => spawnSync(process.execPath, [path.join(p.root, 'tools', 'mcp-server.mjs'), '--soan-bai'], {
      cwd: p.root, encoding: 'utf8', env: { ...process.env, ...(files === undefined ? {} : { NHIP_SOAN_TEP: files }) },
      input: reqs.map((r, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...r })).join('\n') + '\n',
    }).stdout.trim().split('\n').map((x) => JSON.parse(x).result);
    const read = (file) => ({ method: 'tools/call', params: { name: 'nhip_read_material', arguments: { file } } });
    const only = JSON.stringify(['content/_inbox/2026-10-01/btvn.txt']);
    const [list, yes, no, copy, hidden] = ask([{ method: 'tools/list' }, read('content/_inbox/2026-10-01/btvn.txt'), read('content/_inbox/2026-10-01/rieng-tu.txt'),
      { method: 'tools/call', params: { name: 'nhip_create_session', arguments: { date: '2026-10-01', title: 'Thử', files: [{ path: 'content/_inbox/2026-10-01/rieng-tu.txt' }] } } },
      { method: 'tools/call', params: { name: 'nhip_learner_insights', arguments: {} } }], only);
    assert.deepEqual(list.tools.map((t) => t.name).sort(), [...COMPOSE_TOOLS].sort());
    assert.ok(!yes.isError);
    assert.match(no.content[0].text, /chưa đồng ý gửi/);
    assert.ok(copy.isError);
    assert.ok(hidden.isError);
    assert.deepEqual(fs.readdirSync(path.join(p.root, 'content', 'sessions')), []);
    for (const bad of [undefined, 'hỏng', '{}']) assert.ok(ask([read('content/_inbox/2026-10-01/btvn.txt')], bad)[0].isError, `NHIP_SOAN_TEP = ${bad}: không tệp nào`);
  } finally { clean(p); }
});

test('MCP --soan-bai, ảnh: trả chính ảnh cho mô hình (không kèm structuredContent); tệp giả đuôi ảnh, "page" ngoài PDF bị từ chối', { timeout: 60000 }, async () => {
  const { spawnSync } = await import('node:child_process');
  const { findPdftotext } = await import('../lib/pdf.mjs');
  const p = project();
  try {
    const box = path.join(p.root, 'content', '_inbox', '2026-10-01');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(box, 'bang.png'), png);
    fs.writeFileSync(path.join(box, 'de.jpg'), png); // PNG mang đuôi .jpg
    // PDF một trang không có chữ (như bản scan), có bảng xref đúng: bộ dựng PDF của Windows đòi đủ
    const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>'];
    let pdf = '%PDF-1.4\n';
    const at = objs.map((o, i) => { const pos = pdf.length; pdf += `${i + 1} 0 obj${o}endobj\n`; return pos; });
    pdf += `xref\n0 4\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 4/Root 1 0 R>>\nstartxref\n${pdf.length}\n%%EOF\n`;
    fs.writeFileSync(path.join(box, 'scan.pdf'), pdf);
    const names = ['bang.png', 'de.jpg', 'bang.jpg', 'btvn.txt', 'scan.pdf'].map((x) => `content/_inbox/2026-10-01/${x}`);
    const read = (file, page) => ({ method: 'tools/call', params: { name: 'nhip_read_material', arguments: { file, ...(page ? { page } : {}) } } });
    const reqs = [read(names[0]), read(names[1]), read(names[2]), read(names[3], 1), read(names[4]), read(names[4], 1), read(names[4], 9)];
    const out = spawnSync(process.execPath, [path.join(p.root, 'tools', 'mcp-server.mjs'), '--soan-bai'], {
      cwd: p.root, encoding: 'utf8', env: { ...process.env, NHIP_SOAN_TEP: JSON.stringify(names) }, input: reqs.map((r, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...r })).join('\n') + '\n',
    }).stdout.trim().split('\n').map((x) => JSON.parse(x).result);
    assert.deepEqual(out[0].content[1], { type: 'image', data: png.toString('base64'), mimeType: 'image/png' });
    assert.equal(out[0].structuredContent, undefined);
    assert.equal(out[1].content[1].mimeType, 'image/png', 'theo nội dung, không theo đuôi');
    assert.ok(out[2].isError);
    assert.ok(out[3].isError);
    assert.ok(!out[4].isError);
    assert.match(out[4].content[0].text, /page/, 'PDF không có chữ: chỉ cách xem ảnh trang');
    if (process.platform === 'win32' || findPdftotext()) {
      assert.ok(!out[5].isError, out[5].content[0].text);
      assert.equal(out[5].content[1].mimeType, 'image/png');
      assert.ok(out[6].isError, 'trang không có');
    }
  } finally { clean(p); }
});

test('/api/ai-soan: cần X-Nhip, đồng ý, tên có thật trong hộp thư, đúng loại tệp; chạy trọn một lượt', { skip: sqliteOk ? false : 'cần node:sqlite', timeout: 60000 }, () => withFake('soan', async ({ root, dir, fake }) => {
  const app = await srv.createServer({ root, dataDir: path.join(dir, 'du-lieu-thu'), port: 0, log: () => {}, aiCompose: { find: () => [process.execPath, fake], check: okCheck } });
  await new Promise((res) => app.server.listen(0, '127.0.0.1', res));
  const port = app.server.address().port;
  const req = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: '127.0.0.1:0', Cookie: `nhip_token=${app.token}`, 'X-Nhip': '1', 'Content-Type': 'application/json', ...headers } }, (res) => {
      let s = ''; res.setEncoding('utf8'); res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(s) }));
    });
    r.on('error', reject); r.end(body ? JSON.stringify(body) : undefined);
  });
  try {
    const ok = { date: '2026-10-01', files: ['2026-10-01/btvn.txt'], consent: true };
    assert.equal((await req('POST', '/api/ai-soan', ok, { 'X-Nhip': '' })).status, 403);
    assert.equal((await req('POST', '/api/ai-soan', { ...ok, consent: undefined })).status, 400);
    assert.equal((await req('POST', '/api/ai-soan', { ...ok, files: ['../../du-lieu/nhip.db'] })).status, 404);
    assert.equal((await req('POST', '/api/ai-soan', { ...ok, files: ['2026-10-01/ghi-am.mp3'] })).status, 400);
    assert.equal((await req('POST', '/api/ai-soan', { ...ok, files: [] })).status, 400);
    const st = await req('GET', '/api/ai-soan');
    assert.deepEqual(st.body, { claude: { installed: true, loggedIn: true, problem: null }, job: null });
    assert.equal((await req('POST', '/api/ai-soan', ok)).status, 202);
    assert.equal(app.aiCompose.busy(), true);
    await app.aiCompose.idle();
    const j = (await req('GET', '/api/ai-soan')).body.job;
    assert.equal(j.state, 'done', j.error);
    assert.equal(j.files[0].note, 'Bài về nhà', 'ghi chú người học đi kèm');
    assert.equal((await req('GET', '/api/inbox')).body.files.find((f) => f.name.endsWith('btvn.txt')).done, true);
  } finally { await app.close(); }
}));

test('giao diện: hỏi đồng ý trước khi gửi, đuôi tệp khớp máy chủ, nạp trước upload.js', () => {
  const ui = fs.readFileSync(path.join(ROOT, 'js', 'features', 'upload-ai.js'), 'utf8');
  assert.ok(ui.indexOf('composeConsent === true') < ui.indexOf("call('/api/ai-soan', {"), 'hỏi trước, gửi sau');
  const ext = /const EXT = \/\\\.\(([a-z|]+)\)\$\/i/.exec(ui)[1].split('|').map((x) => `.${x}`);
  assert.deepEqual(ext, [...COMPOSE_EXT]);
  const page = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(page.indexOf('js/features/upload-ai.js') < page.indexOf('js/features/upload.js'));
});
