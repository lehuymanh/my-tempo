/**
 * Bộ kiểm thử hồi quy cho Harness v5 & bộ kỹ năng của Nhịp:
 *   - .claude/settings.json: khoá hỏi ý kiến với dict --online, chặn sửa data/content.js,
 *     data/tu-dien-loi.js và du-lieu/**, bật đủ MCP nhip + toeic-speaking;
 *   - .agents/agents/*.md & docs/swarm/QUY-TAC-TOOL.md: không gọi tool ảo grep_search,
 *     không hardcode đường dẫn máy Windows cá nhân, chuẩn frontmatter và NFC;
 *   - AGENTS.md, CLAUDE.md, docs/agent/*.md, docs/ke-hoach-v5-hoan-thien-thuc-te.md,
 *     docs/PROMPT-PHIEN-TIEP-THEO.md: giữ giới hạn dòng AGENTS.md <= 110 và chuẩn NFC.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractFile } from '../lib/extract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const readUtf8 = (relPath) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Harness v5: .claude/settings.json bảo vệ dict --online, du-lieu/** và bật đủ MCP', () => {
  const settings = JSON.parse(readUtf8('.claude/settings.json'));
  const ask = settings.permissions?.ask || [];
  const deny = settings.permissions?.deny || [];
  const mcp = settings.enabledMcpjsonServers || [];

  assert.ok(
    ask.some((r) => r.startsWith('Bash(') && r.includes('dict') && r.includes('--online')),
    'permissions.ask phải có rule Bash cho dict --online',
  );
  assert.ok(
    ask.some((r) => r.startsWith('PowerShell(') && r.includes('dict') && r.includes('--online')),
    'permissions.ask phải có rule PowerShell cho dict --online',
  );

  for (const requiredDeny of [
    'Edit(data/content.js)',
    'Write(data/content.js)',
    'Edit(data/tu-dien-loi.js)',
    'Write(data/tu-dien-loi.js)',
    'Read(du-lieu/**)',
    'Edit(du-lieu/**)',
    'Write(du-lieu/**)',
  ]) {
    assert.ok(deny.includes(requiredDeny), `permissions.deny thiếu ${requiredDeny}`);
  }

  assert.ok(mcp.includes('nhip'), 'enabledMcpjsonServers phải bật nhip');
  assert.ok(mcp.includes('toeic-speaking'), 'enabledMcpjsonServers phải bật toeic-speaking');
});

test('Harness v5: .agents/agents/*.md & QUY-TAC-TOOL.md không dùng grep_search hay đường dẫn cứng Windows', () => {
  const agentsDir = path.join(ROOT, '.agents', 'agents');
  const expected = ['coordinator.md', 'code.md', 'docs.md', 'exec.md', 'security.md', 'test.md', 'ui.md'];
  const actual = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md'));

  for (const name of expected) {
    assert.ok(actual.includes(name), `Thiếu tệp agent .agents/agents/${name}`);
  }

  for (const name of actual) {
    if (name.toLowerCase() === 'readme.md') continue;
    const text = readUtf8(path.join('.agents', 'agents', name));
    assert.equal(text, text.normalize('NFC'), `.agents/agents/${name} phải ở dạng NFC`);
    assert.match(text, /^---\r?\n[\s\S]*?\bname:\s*\S+[\s\S]*?\bdescription:\s*.+[\s\S]*?\r?\n---/,
      `.agents/agents/${name} thiếu YAML frontmatter hợp lệ`);
    assert.equal(/\bgrep_search\b/.test(text), false,
      `.agents/agents/${name} không được chứa tool không tồn tại grep_search`);
  }

  const uiDoc = readUtf8('.agents/agents/ui.md');
  assert.ok(uiDoc.includes('1366') && uiDoc.includes('1920') && uiDoc.includes('375'),
    '.agents/agents/ui.md phải nêu đủ khung 1366, 1920 và smoke 375 px');
  assert.ok(uiDoc.includes('emilkowalski/skills'),
    '.agents/agents/ui.md phải tham chiếu chuẩn UI emilkowalski/skills');
  assert.ok(uiDoc.includes('tools/ui-smoke.py') && uiDoc.includes('Playwright'),
    '.agents/agents/ui.md phải dùng Playwright 1-shot (tools/ui-smoke.py) làm mặc định');

  const toolRules = readUtf8('docs/swarm/QUY-TAC-TOOL.md');
  assert.equal(toolRules, toolRules.normalize('NFC'), 'QUY-TAC-TOOL.md phải ở dạng NFC');
  assert.equal(/\bgrep_search\b/.test(toolRules), false, 'QUY-TAC-TOOL.md không được chứa grep_search');
  assert.equal(/E:[\\/]+TOEIC_GRADER/i.test(toolRules), false,
    'QUY-TAC-TOOL.md không được hardcode E:\\TOEIC_GRADER');
  assert.ok(/\brg\b/.test(toolRules), 'QUY-TAC-TOOL.md phải hướng dẫn dùng rg');
});

test('Harness v5: AGENTS.md giữ <= 110 dòng và đồng bộ tài liệu hướng dẫn + v5', () => {
  const agents = readUtf8('AGENTS.md');
  const lineCount = agents.split(/\r?\n/).length;
  assert.ok(lineCount <= 110, `AGENTS.md có ${lineCount} dòng, vượt trần 110 dòng`);
  for (const token of [
    'Cai-dat-Noi-Viet.cmd',
    'motion',
    'notes',
    'principles',
    'shared/selection-card.js',
    'docs/ke-hoach-v5-hoan-thien-thuc-te.md',
    'docs/PROMPT-PHIEN-TIEP-THEO.md',
  ]) {
    assert.ok(agents.includes(token), `AGENTS.md thiếu mục cập nhật "${token}"`);
  }

  const suaMa = readUtf8('docs/agent/sua-ma.md');
  for (const token of ['TA.motion', 'TA.selCard.placePill', 'ctx.guard', 'db?.close()', 'emilkowalski/skills', 'tools/ui-smoke.py']) {
    assert.ok(suaMa.includes(token), `docs/agent/sua-ma.md thiếu hướng dẫn "${token}"`);
  }
  assert.equal(suaMa.includes('.- '), false, 'docs/agent/sua-ma.md không được dính gạch đầu dòng ".- "');

  const noiViet = readUtf8('docs/agent/noi-viet.md');
  assert.ok(noiViet.includes('Cai-dat-Noi-Viet.cmd'), 'docs/agent/noi-viet.md thiếu Cai-dat-Noi-Viet.cmd');
  assert.ok(noiViet.includes('/api/sw-status'), 'docs/agent/noi-viet.md thiếu /api/sw-status');

  for (const docPath of [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/skills/them-bai-hoc/SKILL.md',
    'docs/agent/sua-ma.md',
    'docs/agent/noi-viet.md',
    'docs/ke-hoach-v5-hoan-thien-thuc-te.md',
    'docs/PROMPT-PHIEN-TIEP-THEO.md',
  ]) {
    const content = readUtf8(docPath);
    assert.ok(content.trim().length > 0, `${docPath} không được rỗng`);
    assert.equal(content, content.normalize('NFC'), `${docPath} phải dùng Unicode NFC`);
  }
});

test("Harness v5: extractFile với cache: 'read' không tự tạo .tmp/ và vẫn đọc cache nếu có", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-extract-read-'));
  try {
    const sample = path.join(tmpDir, 'sample.txt');
    fs.writeFileSync(sample, 'Hello TOEIC\nLine two\n', 'utf8');

    const first = extractFile(sample, { root: tmpDir, cache: 'read' });
    assert.equal(first.cached, false);
    assert.ok(first.ex.markdown.includes('Hello TOEIC'));
    assert.equal(fs.existsSync(path.join(tmpDir, '.tmp')), false,
      "cache: 'read' không được tạo thư mục .tmp/");

    const second = extractFile(sample, { root: tmpDir, cache: true });
    assert.equal(second.cached, false);
    assert.equal(fs.existsSync(path.join(tmpDir, '.tmp', 'extract')), true,
      'cache: true phải ghi bản lưu vào .tmp/extract/');

    const third = extractFile(sample, { root: tmpDir, cache: 'read' });
    assert.equal(third.cached, true, "cache: 'read' phải đọc lại được bản lưu đã ghi");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("Harness v5: cmdVerify dùng cache: 'read' và package.test.mjs nhận diện COPY_MARKER trên bản sao eval", () => {
  const contentJs = readUtf8('tools/content.mjs');
  assert.ok(
    contentJs.includes("extractFile(f, { root: ROOT, cache: 'read',"),
    "cmdVerify phải gọi extractFile(..., { root: ROOT, cache: 'read', ... }) để không ghi lại .tmp/extract/",
  );

  const pkgTest = readUtf8('tools/tests/package.test.mjs');
  assert.ok(pkgTest.includes('COPY_MARKER'), 'package.test.mjs phải kiểm COPY_MARKER khi chạy ở bản sao eval');
});

