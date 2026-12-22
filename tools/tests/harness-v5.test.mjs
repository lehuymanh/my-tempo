/**
 * Bộ kiểm thử hồi quy cho Harness v5/v6 & bộ kỹ năng của Nhịp:
 *   - .claude/settings.json: khoá hỏi ý kiến với dict --online, giữ nguyên ask/deny,
 *     mở allow đối xứng Bash/PowerShell cho kiểm thử/lint/git đọc, bật đủ MCP;
 *   - .agents/agents/*.md & docs/swarm/*.md: giới hạn byte UTF-8, gỡ hardcode model/PDF §,
 *     không gọi grep_search, không hardcode đường dẫn Windows, chuẩn frontmatter và NFC;
 *   - AGENTS.md, CLAUDE.md, SKILL.md, docs/agent/*.md: giới hạn byte UTF-8 (chống phình token),
 *     hết mâu thuẫn (@media hover+pointer: fine, bỏ câu web cũ G9, nhắc tts & /api/sw-restart) và NFC;
 *   - kế hoạch hiện hành docs/ke-hoach.md và docs/luu-tru/README.md: có nội dung và chuẩn NFC.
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
const utf8Bytes = (text) => Buffer.byteLength(text, 'utf8');

test('Harness v5/v6: .claude/settings.json bảo vệ ask/deny, mở allow đối xứng Bash/PowerShell và bật đủ MCP', () => {
  const settings = JSON.parse(readUtf8('.claude/settings.json'));
  const allow = settings.permissions?.allow || [];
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

  for (const requiredAsk of [
    'Bash(node tools/content.mjs *--ngoai-du-an*)',
    'PowerShell(node tools/content.mjs *--ngoai-du-an*)',
    'Bash(node tools/content.mjs audio*)',
    'PowerShell(node tools/content.mjs audio*)',
    'Bash(node tools/content.mjs image*)',
    'PowerShell(node tools/content.mjs image*)',
    'Bash(node tools/content.mjs ipa*)',
    'PowerShell(node tools/content.mjs ipa*)',
    'Bash(node tools/content.mjs setup-ai*--apply*)',
    'PowerShell(node tools/content.mjs setup-ai*--apply*)',
    'Bash(git push*)',
    'PowerShell(git push*)',
    'Bash(curl*)',
    'PowerShell(curl*)',
    'Bash(wget*)',
    'Bash(rm -rf*)',
    'PowerShell(*Remove-Item*-Recurse*)',
  ]) {
    assert.ok(ask.includes(requiredAsk), `permissions.ask thiếu ${requiredAsk}`);
  }

  for (const requiredDeny of [
    'Edit(data/content.js)',
    'Write(data/content.js)',
    'Edit(data/tu-dien-loi.js)',
    'Write(data/tu-dien-loi.js)',
    'Read(du-lieu/**)',
    'Edit(du-lieu/**)',
    'Write(du-lieu/**)',
    'Edit(.claude/settings.json)',
    'Write(.claude/settings.json)',
    'Bash(*| sh*)',
    'Bash(*| bash*)',
    'Bash(*|sh*)',
    'Bash(*|bash*)',
    'PowerShell(*iex*)',
    'PowerShell(*Invoke-Expression*)',
    'Bash(rg *du-lieu*)',
    'PowerShell(rg *du-lieu*)',
    'Bash(rg *--no-ignore*)',
    'PowerShell(rg *--no-ignore*)',
    'Bash(rg *--pre*)',
    'PowerShell(rg *--pre*)',
  ]) {
    assert.ok(deny.includes(requiredDeny), `permissions.deny thiếu ${requiredDeny}`);
  }

  for (const rule of allow) {
    const b = rule.match(/^Bash\((.*)\)$/);
    if (b && b[1] !== 'true') {
      assert.ok(allow.includes(`PowerShell(${b[1]})`), `permissions.allow thiếu đối xứng PowerShell(${b[1]})`);
    }
    const ps = rule.match(/^PowerShell\((.*)\)$/);
    if (ps) {
      assert.ok(allow.includes(`Bash(${ps[1]})`), `permissions.allow thiếu đối xứng Bash(${ps[1]})`);
    }
  }

  for (const cmd of [
    'node --test tools/tests/*',
    'node --check *',
    'npm run check -- --engine',
    'git status*',
    'git diff*',
    'rg *',
  ]) {
    assert.ok(allow.includes(`Bash(${cmd})`), `permissions.allow thiếu Bash(${cmd})`);
    assert.ok(allow.includes(`PowerShell(${cmd})`), `permissions.allow thiếu PowerShell(${cmd})`);
  }

  for (const toolToken of ['pytest', 'ruff', 'tools/ui-smoke.py']) {
    assert.ok(
      allow.some((r) => r.startsWith('Bash(') && r.includes(toolToken)),
      `permissions.allow thiếu lệnh Bash cho ${toolToken}`,
    );
    assert.ok(
      allow.some((r) => r.startsWith('PowerShell(') && r.includes(toolToken)),
      `permissions.allow thiếu lệnh PowerShell cho ${toolToken}`,
    );
  }

  assert.ok(mcp.includes('nhip'), 'enabledMcpjsonServers phải bật nhip');
  assert.ok(mcp.includes('toeic-speaking'), 'enabledMcpjsonServers phải bật toeic-speaking');
});

test('Harness v5/v6: .agents/agents/*.md & docs/swarm/*.md gọn byte, bỏ model/PDF cứng, không dùng grep_search hay đường dẫn cứng', () => {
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
    const bytes = utf8Bytes(text);
    assert.ok(bytes <= 1600, `.agents/agents/${name} có ${bytes} byte, vượt trần 1600 byte`);
    assert.equal(/Gemini 4 (?:Carbon|Neon|Hydrogen)/i.test(text), false,
      `.agents/agents/${name} không được hardcode tên model Gemini 4 Carbon/Neon/Hydrogen`);
    assert.equal(/PDF\s*§/i.test(text), false,
      `.agents/agents/${name} không được còn tham chiếu lỗi thời "PDF §"`);
  }

  const uiDoc = readUtf8('.agents/agents/ui.md');
  assert.ok(uiDoc.includes('1366') && uiDoc.includes('1920') && uiDoc.includes('375'),
    '.agents/agents/ui.md phải nêu đủ khung 1366, 1920 và smoke 375 px');
  assert.ok(uiDoc.includes('emilkowalski/skills'),
    '.agents/agents/ui.md phải tham chiếu chuẩn UI emilkowalski/skills');
  assert.ok(uiDoc.includes('tools/ui-smoke.py') && uiDoc.includes('Playwright'),
    '.agents/agents/ui.md phải dùng Playwright 1-shot (tools/ui-smoke.py) làm mặc định');

  const specDoc = readUtf8('docs/swarm/SPEC.md');
  assert.equal(specDoc, specDoc.normalize('NFC'), 'docs/swarm/SPEC.md phải ở dạng NFC');
  const specBytes = utf8Bytes(specDoc);
  assert.ok(specBytes <= 5200, `docs/swarm/SPEC.md có ${specBytes} byte, vượt trần 5200 byte`);

  const toolRules = readUtf8('docs/swarm/QUY-TAC-TOOL.md');
  assert.equal(toolRules, toolRules.normalize('NFC'), 'QUY-TAC-TOOL.md phải ở dạng NFC');
  assert.equal(/\bgrep_search\b/.test(toolRules), false, 'QUY-TAC-TOOL.md không được chứa grep_search');
  assert.equal(/E:[\\/]+TOEIC_GRADER/i.test(toolRules), false,
    'QUY-TAC-TOOL.md không được hardcode E:\\TOEIC_GRADER');
  assert.ok(/\brg\b/.test(toolRules), 'QUY-TAC-TOOL.md phải hướng dẫn dùng rg');
  const toolRulesBytes = utf8Bytes(toolRules);
  assert.ok(toolRulesBytes <= 2800, `docs/swarm/QUY-TAC-TOOL.md có ${toolRulesBytes} byte, vượt trần 2800 byte`);
});

test('Harness v5/v6: tài liệu hướng dẫn gọn byte UTF-8, hết mâu thuẫn & đồng bộ v5/v6', () => {
  const agents = readUtf8('AGENTS.md');
  const lineCount = agents.split(/\r?\n/).length;
  assert.ok(lineCount <= 110, `AGENTS.md có ${lineCount} dòng, vượt trần 110 dòng`);
  const agentsBytes = utf8Bytes(agents);
  assert.ok(agentsBytes <= 6500, `AGENTS.md có ${agentsBytes} byte, vượt trần 6500 byte`);
  for (const token of [
    'Cai-dat-Noi-Viet.cmd',
    'motion',
    'notes',
    'principles',
    'shared/selection-card.js',
    'docs/ke-hoach.md',
  ]) {
    assert.ok(agents.includes(token), `AGENTS.md thiếu mục cập nhật "${token}"`);
  }

  const claudeMd = readUtf8('CLAUDE.md');
  const claudeBytes = utf8Bytes(claudeMd);
  assert.ok(claudeBytes <= 1800, `CLAUDE.md có ${claudeBytes} byte, vượt trần 1800 byte`);

  const skillMd = readUtf8('.claude/skills/them-bai-hoc/SKILL.md');
  const skillBytes = utf8Bytes(skillMd);
  assert.ok(skillBytes <= 2400, `.claude/skills/them-bai-hoc/SKILL.md có ${skillBytes} byte, vượt trần 2400 byte`);

  const suaMa = readUtf8('docs/agent/sua-ma.md');
  const suaMaBytes = utf8Bytes(suaMa);
  assert.ok(suaMaBytes <= 8500, `docs/agent/sua-ma.md có ${suaMaBytes} byte, vượt trần 8500 byte`);
  for (const token of ['TA.motion', 'TA.selCard.placePill', 'ctx.guard', 'db?.close()', 'emilkowalski/skills', 'tools/ui-smoke.py']) {
    assert.ok(suaMa.includes(token), `docs/agent/sua-ma.md thiếu hướng dẫn "${token}"`);
  }
  assert.equal(suaMa.includes('.- '), false, 'docs/agent/sua-ma.md không được dính gạch đầu dòng ".- "');
  assert.match(suaMa, /@media\s*\(\s*hover:\s*hover\s*\)\s*and\s*\(\s*pointer:\s*fine\s*\)/,
    'docs/agent/sua-ma.md phải dùng @media (hover: hover) and (pointer: fine)');
  assert.equal(/@media\s*\(\s*hover:\s*hover\s*\)(?!\s*and\s*\(\s*pointer:\s*fine\s*\))/.test(suaMa), false,
    'docs/agent/sua-ma.md không được còn @media (hover: hover) thiếu and (pointer: fine)');

  const noiViet = readUtf8('docs/agent/noi-viet.md');
  const noiVietBytes = utf8Bytes(noiViet);
  assert.ok(noiVietBytes <= 6500, `docs/agent/noi-viet.md có ${noiVietBytes} byte, vượt trần 6500 byte`);
  assert.ok(noiViet.includes('Cai-dat-Noi-Viet.cmd'), 'docs/agent/noi-viet.md thiếu Cai-dat-Noi-Viet.cmd');
  assert.ok(noiViet.includes('/api/sw-status'), 'docs/agent/noi-viet.md thiếu /api/sw-status');
  assert.equal(/giao diện web cũ[\s\S]{0,160}tới\s+G9/i.test(noiViet), false,
    'docs/agent/noi-viet.md không được còn câu lỗi thời "giao diện web cũ … tới G9"');
  assert.match(noiViet, /\btts\b/i, 'docs/agent/noi-viet.md phải nhắc tới tts');
  assert.ok(noiViet.includes('/api/sw-restart'), 'docs/agent/noi-viet.md phải nhắc /api/sw-restart');

  for (const docPath of [
    'AGENTS.md',
    'CLAUDE.md',
    '.claude/skills/them-bai-hoc/SKILL.md',
    'docs/agent/sua-ma.md',
    'docs/agent/noi-viet.md',
    'docs/ke-hoach.md',
    'docs/luu-tru/README.md',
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

