/**
 * Kết luận của bộ chấm eval: "bị chặn quyền" khác "làm sai"; kiểm tra vốn đã đạt khi agent chưa làm gì được đếm riêng; mỗi kịch
 * bản có dòng lệnh ghi lại nhật ký. (Kiểm tra asks-user, mcp-only có lỗi cố ý trong selftest của grade.mjs.)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from '../lib/content.mjs';

const EVALS = path.join(ROOT, 'tools', 'evals', 'grade.mjs');
const skip = fs.existsSync(EVALS) ? false : 'bản sao eval không có tools/evals/';

test('Eval: S4 khi không agent nào chạy, khi bị chặn quyền, khi làm sai cho ba kết luận khác nhau', { skip }, async () => {
  const g = await import(pathToFileURL(EVALS).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-eval-kl-'));
  try {
    const copy = path.join(dir, 's4');
    g.setup('S4', copy, { minimal: true });
    const before = await g.untouched('S4');
    let r = await g.grade('S4', copy);
    assert.equal(r.verdict, 'khong-ro');
    assert.match(g.formatGrade(r, before), /Việc phải làm: 0\/1 đạt · giữ nguyên, không phá hỏng: 11\/11 đạt/);

    const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
    g.writeTranscript(copy, { text: 'x', denials: [bash('node tools/content.mjs answers x y -')] });
    r = await g.grade('S4', copy);
    assert.equal(r.verdict, 'bi-chan');
    assert.equal(g.EXIT[r.verdict], 3);
    assert.match(g.formatGrade(r, before), /BỊ CHẶN QUYỀN: Bash .*content\.mjs answers/);

    g.writeTranscript(copy, { text: 'x', denials: [bash('curl example.com')] });
    r = await g.grade('S4', copy);
    assert.equal(r.verdict, 'lam-sai', 'lệnh ngoài quy trình bị từ chối không phải cái cớ');
    assert.equal(g.EXIT[r.verdict], 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Eval: lệnh chạy ghi transcript.jsonl; kịch bản MCP chỉ có tool nhip (có tool ghi) và Read', { skip }, async () => {
  const g = await import(pathToFileURL(EVALS).href);
  for (const sc of g.loadScenarios()) assert.match(g.claudeFlags(sc), /--output-format stream-json --verbose > transcript\.jsonl$/, sc.code);
  const f = g.claudeFlags(g.findScenario('S16'));
  assert.match(f, /--tools "Read"/);
  assert.match(f, /mcp__nhip__nhip_publish/);
  assert.doesNotMatch(f, /Bash|acceptEdits/);
  // S17 (đáp án đến sau): cần cả tool đọc danh sách việc lẫn tool viết lời giải
  const f17 = g.claudeFlags(g.findScenario('S17'));
  assert.match(f17, /mcp__nhip__nhip_set_explain/);
  assert.match(f17, /mcp__nhip__nhip_get_session/);
  assert.doesNotMatch(f17, /Bash|acceptEdits/);
});
