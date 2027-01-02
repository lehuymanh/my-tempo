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
import { spawnSync } from 'node:child_process';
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

test('Eval: toán học pass@k (không chệch) và pass^k (ổn định)', { skip }, async () => {
  const { passAtK, passPowK, aggregateRuns } = await import(pathToFileURL(EVALS).href);
  const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-12, `${msg}: ${a} !== ${b}`);

  close(passAtK(5, 0, 1), 0, 'c=0');
  close(passAtK(5, 5, 3), 1, 'c=n');
  close(passAtK(5, 3, 3), 1, 'n-c<k');
  close(passAtK(5, 1, 1), 1 / 5, 'n=5,c=1,k=1');
  close(passAtK(5, 1, 2), 2 / 5, 'n=5,c=1,k=2');
  close(passAtK(5, 1, 3), 3 / 5, 'n=5,c=1,k=3');
  close(passAtK(4, 2, 2), 5 / 6, 'n=4,c=2,k=2');

  close(passPowK(5, 0, 3), 0, 'pow c=0');
  close(passPowK(5, 5, 4), 1, 'pow c=n');
  close(passPowK(3, 2, 3), 8 / 27, 'n=3,c=2,k=3');

  assert.throws(() => passAtK(0, 0, 1), RangeError);
  assert.throws(() => passAtK(3, 4, 1), RangeError);
  assert.throws(() => passAtK(3, 1, 4), RangeError);
  assert.throws(() => passPowK(3, -1, 1), RangeError);
  assert.throws(() => passPowK(3, 1, 0), RangeError);
  assert.throws(() => aggregateRuns([]), RangeError);
  assert.throws(() => aggregateRuns([{ pass: true, verdict: 'dat' }], [2]), RangeError);
});

test('Eval: lệnh CLI summary S4 gộp pass@k/pass^k và trả đúng mã thoát', { skip }, async () => {
  const g = await import(pathToFileURL(EVALS).href);
  const golden = path.join(ROOT, 'tools', 'evals', 'golden', 'dap-an-den-muon');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-eval-sum-'));
  try {
    const runPass = path.join(base, 'r1');
    const runFail = path.join(base, 'r2');
    const runBlock = path.join(base, 'r3');
    g.setup('S4', runPass, { minimal: true });
    fs.cpSync(golden, runPass, { recursive: true, force: true });
    spawnSync(process.execPath, [path.join(runPass, 'tools', 'content.mjs'), 'build'], { cwd: runPass, stdio: 'ignore' });
    g.writeTranscript(runPass, { text: 'ok', denials: [] });

    g.setup('S4', runFail, { minimal: true });
    g.writeTranscript(runFail, { text: 'sai', denials: [] });

    g.setup('S4', runBlock, { minimal: true });
    g.writeTranscript(runBlock, { text: 'chặn', denials: [{ tool_name: 'Bash', tool_input: { command: 'node tools/content.mjs answers x y -' } }] });

    const rMix = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, runFail, runBlock, '--k', '1,2,3', '--json'], { encoding: 'utf8' });
    assert.equal(rMix.status, 1, rMix.stderr || rMix.stdout);
    const j = JSON.parse(rMix.stdout);
    assert.equal(j.n, 3);
    assert.equal(j.passed, 1);
    assert.equal(j.failed, 1);
    assert.equal(j.blocked, 1);
    assert.equal(j.unknown, 0);
    assert.ok(Math.abs(j.ks[0].passAtK - 1 / 3) < 1e-12);
    assert.ok(Math.abs(j.ks[1].passAtK - 2 / 3) < 1e-12);
    assert.ok(Math.abs(j.ks[2].passAtK - 1) < 1e-12);
    assert.ok(Math.abs(j.ks[2].passPowK - 1 / 27) < 1e-12);

    const rText = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, runFail, runBlock], { encoding: 'utf8' });
    assert.equal(rText.status, 1);
    assert.match(rText.stdout, /pass@k/);
    assert.match(rText.stdout, /pass\^k/);
    assert.match(rText.stdout, /BỊ CHẶN QUYỀN/);

    const rAllPass = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass], { encoding: 'utf8' });
    assert.equal(rAllPass.status, 0, rAllPass.stderr || rAllPass.stdout);

    const rOnlyBlocked = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runBlock], { encoding: 'utf8' });
    assert.equal(rOnlyBlocked.status, 3, rOnlyBlocked.stderr || rOnlyBlocked.stdout);

    // Trộn lượt đạt + lượt bị chặn quyền (không có làm sai / không rõ) -> thoát 3
    const rPassAndBlock = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, runBlock, '--k=1,2', '--json'], { encoding: 'utf8' });
    assert.equal(rPassAndBlock.status, 3, rPassAndBlock.stderr || rPassAndBlock.stdout);
    const jpb = JSON.parse(rPassAndBlock.stdout);
    assert.equal(jpb.passed, 1);
    assert.equal(jpb.blocked, 1);
    assert.equal(jpb.failed, 0);
    assert.equal(jpb.unknown, 0);

    // Thiếu transcript.jsonl (khong-ro) -> thoát 1
    const runUnknown = path.join(base, 'r4');
    g.setup('S4', runUnknown, { minimal: true });
    const rUnknown = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runUnknown, '--json'], { encoding: 'utf8' });
    assert.equal(rUnknown.status, 1, rUnknown.stderr || rUnknown.stdout);
    assert.equal(JSON.parse(rUnknown.stdout).unknown, 1);

    // Chặn trùng thư mục (V1), lệch kịch bản theo marker (V2), trùng cờ --k và --k > n
    const rDup = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, runPass], { encoding: 'utf8' });
    assert.equal(rDup.status, 1);
    assert.match(rDup.stderr, /trùng lặp/);

    const rWrongSc = spawnSync(process.execPath, [EVALS, 'summary', 'S1', runPass], { encoding: 'utf8' });
    assert.equal(rWrongSc.status, 1);
    assert.match(rWrongSc.stderr, /thuộc kịch bản/);

    const rDupK = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, '--k', '1', '--k', '1'], { encoding: 'utf8' });
    assert.equal(rDupK.status, 1);
    assert.match(rDupK.stderr, /chỉ dùng một cờ --k/);

    const rBigK = spawnSync(process.execPath, [EVALS, 'summary', 'S4', runPass, '--k', '5'], { encoding: 'utf8' });
    assert.equal(rBigK.status, 1);
    assert.match(rBigK.stderr, /vượt quá số lượt/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
