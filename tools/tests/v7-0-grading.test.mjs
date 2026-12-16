/**
 * v7-0 (docs/luu-tru/ke-hoach-v7.md 2.4): lời nhắn "Sao chép lời nhắn" bảo Claude gọi tool get_grading_guide
 * đầu tiên, để quy tắc chấm (grader_system.md, grade_writing.md) đến được người chấm; không còn câu
 * "Làm theo prompt grade_… của server" (Claude Desktop không có cách lấy prompt MCP).
 * Dòng đích "đã chấm: […], chỉ chấm phần còn lại" do bộ máy dựng (grading_prompt, engine/tests/test_v7_0.py):
 * lời nhắn chỉ cần chuyển session_id cho get_grading_guide.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function loadDomainSw() {
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: { documentElement: {}, querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    console,
  };
  win.window = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return win.TA.sw;
}

const sw = loadDomainSw();

for (const [kind, make, summaryTool] of [
  ['speaking', (id) => sw.speakingGradePrompt(id), 'submit_session_summary'],
  ['writing', (id) => sw.writingGradePrompt(id), 'submit_writing_summary'],
]) {
  test(`lời nhắn chấm ${kind}: gọi get_grading_guide đầu tiên, đúng kind và session_id`, () => {
    const text = make('sess-42');
    assert.match(text, /get_grading_guide/);
    assert.match(text, new RegExp(`kind = "${kind}", session_id = "sess-42"`));
    assert.doesNotMatch(text, /Làm theo prompt grade_/);
    // get_grading_guide là tool được nhắc đầu tiên, trước mọi tool chấm khác
    const tools = text.match(/\b(get|submit|list)_[a-z_]+/g);
    assert.equal(tools[0], 'get_grading_guide');
    assert.ok(tools.includes(summaryTool));
    assert.match(text, /chỉ chấm câu còn lại/);
  });
}
