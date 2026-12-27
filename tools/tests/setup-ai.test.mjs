/**
 * Tự cài máy chủ MCP nhip (tools/lib/setup-ai.mjs) trên thư mục nhà GIẢ: gộp vào cấu hình Claude Desktop (cả bản
 * Microsoft Store) và Codex, giữ nguyên mục khác, sao lưu tệp cũ, chạy lại không đổi gì, tệp JSON hỏng thì không ghi.
 * Không bao giờ đụng cấu hình thật của máy chạy test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { plan, apply, serverCommand } from '../lib/setup-ai.mjs';

function fakeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-setup-ai-'));
  const env = { APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local') };
  return { home, env, clean: () => fs.rmSync(home, { recursive: true, force: true }) };
}
const root = path.join(os.tmpdir(), 'Nhip thu');
const node = 'node';

test('setup-ai: không có trợ lý nào thì không làm gì', () => {
  const h = fakeHome();
  try {
    assert.deepEqual(plan({ root, ...h, nodePath: node }), []);
    assert.deepEqual(apply({ root, ...h, nodePath: node }), []);
  } finally { h.clean(); }
});

test('setup-ai: gộp vào Claude Desktop (2 bản) và Codex, giữ mục khác, sao lưu, chạy lại không đổi', () => {
  const h = fakeHome();
  try {
    const d1 = path.join(h.env.APPDATA, 'Claude');
    const d2 = path.join(h.env.LOCALAPPDATA, 'Packages', 'Claude_abc123', 'LocalCache', 'Roaming', 'Claude');
    const codex = path.join(h.home, '.codex');
    for (const d of [d1, d2, codex]) fs.mkdirSync(d, { recursive: true });
    const other = { preferences: { x: 1 }, mcpServers: { khac: { command: 'python', args: ['a.py'], env: { K: 'v' } } } };
    fs.writeFileSync(path.join(d1, 'claude_desktop_config.json'), '\uFEFF' + JSON.stringify(other));
    // bản Store chưa có tệp
    const toml = '[desktop]\na = 1\n\n[mcp_servers.nhip]\ncommand = "node"\nargs = ["D:/cu/tools/mcp-server.mjs"]\n\n[mcp_servers.nhip.env]\nX = "1"\n\n[plugins."p@x"]\nenabled = true\n';
    fs.writeFileSync(path.join(codex, 'config.toml'), toml);

    const before = plan({ root, ...h, nodePath: node });
    assert.deepEqual(before.map((r) => [r.label, r.status]), [
      ['Claude Desktop (bản cài đặt)', 'missing'], ['Claude Desktop (bản Microsoft Store)', 'missing'], ['Codex', 'stale'],
    ]);
    assert.equal(fs.readFileSync(path.join(codex, 'config.toml'), 'utf8'), toml, 'plan chỉ đọc');

    const rows = apply({ root, ...h, nodePath: node });
    assert.ok(rows.every((r) => r.status === 'ok' && r.changed));
    const want = serverCommand(root, node);
    const j1 = JSON.parse(fs.readFileSync(path.join(d1, 'claude_desktop_config.json'), 'utf8'));
    assert.deepEqual(j1.preferences, other.preferences);
    assert.deepEqual(j1.mcpServers.khac, other.mcpServers.khac, 'giữ máy chủ khác');
    assert.deepEqual(j1.mcpServers.nhip, want);
    assert.ok(rows[0].backup && fs.existsSync(rows[0].backup), 'có bản sao lưu tệp cũ');
    assert.equal(rows[1].backup, null, 'tệp mới tạo thì không có bản cũ');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d2, 'claude_desktop_config.json'), 'utf8')), { mcpServers: { nhip: want } });

    const t = fs.readFileSync(path.join(codex, 'config.toml'), 'utf8');
    assert.match(t, /^\[desktop\]\na = 1$/m);
    assert.match(t, /\[plugins\."p@x"\]\nenabled = true/);
    assert.ok(!t.includes('D:/cu'), 'bỏ mục nhip cũ');
    assert.ok(!t.includes('[mcp_servers.nhip.env]'), 'bỏ cả bảng con của mục cũ');
    assert.equal((t.match(/\[mcp_servers\.nhip\]/g) || []).length, 1);
    assert.ok(t.includes(`args = [${JSON.stringify(want.args[0])}]`));

    assert.ok(plan({ root, ...h, nodePath: node }).every((r) => r.status === 'ok'));
    const again = apply({ root, ...h, nodePath: node });
    assert.ok(again.every((r) => !r.changed && !r.backup), 'chạy lại không ghi gì');
  } finally { h.clean(); }
});

test('setup-ai: "node" khi có trên PATH; đường dẫn node cũ đã mất (cập nhật Node) thì báo cần cập nhật', () => {
  const h = fakeHome();
  try {
    const bin = path.join(h.home, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, process.platform === 'win32' ? 'node.exe' : 'node'), '');
    assert.equal(serverCommand(root, undefined, { PATH: bin }).command, 'node');
    assert.equal(serverCommand(root, undefined, { PATH: path.join(h.home, 'khong-co') }).command, process.execPath);

    const d = path.join(h.env.APPDATA, 'Claude');
    fs.mkdirSync(d, { recursive: true });
    const gone = path.join(h.home, 'node-v20-cu', 'node.exe');
    fs.writeFileSync(path.join(d, 'claude_desktop_config.json'), JSON.stringify({ mcpServers: { nhip: { command: gone, args: [path.join(root, 'tools', 'mcp-server.mjs')] } } }));
    assert.equal(plan({ root, ...h, nodePath: node })[0].status, 'stale');
    fs.writeFileSync(path.join(d, 'claude_desktop_config.json'), JSON.stringify({ mcpServers: { nhip: { command: process.execPath, args: [path.join(root, 'tools', 'mcp-server.mjs')] } } }));
    assert.equal(plan({ root, ...h, nodePath: node })[0].status, 'ok', 'đường dẫn node còn tồn tại thì vẫn dùng được');
  } finally { h.clean(); }
});

test('setup-ai: tệp JSON hỏng thì báo lỗi, không ghi đè', () => {
  const h = fakeHome();
  try {
    const d = path.join(h.env.APPDATA, 'Claude');
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, 'claude_desktop_config.json');
    fs.writeFileSync(f, '{ "mcpServers": { ,, }');
    const [r] = apply({ root, ...h, nodePath: node });
    assert.equal(r.status, 'error');
    assert.equal(r.changed, false);
    assert.equal(fs.readFileSync(f, 'utf8'), '{ "mcpServers": { ,, }');
    assert.deepEqual(fs.readdirSync(d), ['claude_desktop_config.json'], 'không tạo bản sao lưu');
  } finally { h.clean(); }
});

test('setup-ai: Codex [mcp_servers.nhip] có comment cuối dòng không tạo bảng trùng', () => {
  const h = fakeHome();
  try {
    const codex = path.join(h.home, '.codex');
    fs.mkdirSync(codex, { recursive: true });
    const f = path.join(codex, 'config.toml');
    fs.writeFileSync(f, '[desktop]\na = 1\n\n[mcp_servers.nhip] # comment cu\ncommand = "node"\nargs = ["D:/cu/tools/mcp-server.mjs"]\n\n[other]\nx = 1\n');
    assert.equal(plan({ root, ...h, nodePath: node })[0].status, 'stale');
    const [r] = apply({ root, ...h, nodePath: node });
    assert.equal(r.status, 'ok');
    assert.equal(r.changed, true);
    const out = fs.readFileSync(f, 'utf8');
    assert.equal((out.match(/\[\s*mcp_servers\.nhip\s*\]/g) || []).length, 1, out);
    assert.ok(!out.includes('D:/cu'), out);
    assert.match(out, /\[other\]\nx = 1/);
  } finally { h.clean(); }
});
