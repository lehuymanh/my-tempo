/**
 * Hook sau khi sửa content/: đáp án ghi nguồn "tai-lieu" được đối chiếu với khoá trong tệp gốc (như lệnh verify). Khác khoá → mã 2;
 * không có tệp gốc, không có khoá, tệp hỏng → nói rõ CHƯA đối chiếu, không báo như đã đạt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../lib/content.mjs';

const ID = '2026-10-01-part-5';
const LINES = [1, 2, 3].map((i) => `10${i}. The report ${i} is due ___ Friday.\n(A) by${i} (B) until${i} (C) within${i} (D) since${i}`).join('\n');

function project() {
  const root = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-hook-da-'));
  for (const d of ['tools/lib', 'js', 'content/schema']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true });
  for (const f of ['tools/content.mjs', 'package.json', 'index.html']) fs.copyFileSync(path.join(ROOT, f), path.join(root, f));
  const file = path.join(root, 'content', 'sessions', ID, 'session.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(file), 'lesson.md'), 'Bài học\n');
  const run = (answers, docs = {}, source = 'tai-lieu') => {
    const dir = path.join(root, 'tai-lieu', ID);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [n, text] of Object.entries(docs)) fs.writeFileSync(path.join(dir, n), text);
    fs.writeFileSync(file, JSON.stringify({ date: '2026-10-01', title: 'Part 5', exercises: [{ id: 'p5', title: 'Bài', kind: 'homework', scope: '5',
      questions: answers.map((answer, i) => ({ id: `q${i + 1}`, no: 101 + i, prompt: `The report ${i + 1} is due ___ Friday.`, options: ['by', 'until', 'within', 'since'].map((w) => w + (i + 1)), answer, answerSource: source, explain: 'Vì sao.' })) }] }));
    const r = spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), 'hook'], { cwd: root, encoding: 'utf8', input: JSON.stringify({ tool_input: { file_path: file } }) });
    return { code: r.status, err: r.stderr, line: r.status === 0 ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '' };
  };
  return { run, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('Hook đối chiếu đáp án "tai-lieu" với khoá trong tệp gốc', () => {
  const { run, done } = project();
  const key = `${LINES}\n\nĐáp án\n101 A\n102 B\n103 C\n`;
  try {
    let r = run(['A', 'B', 'C'], { 'btvn.txt': key });
    assert.equal(r.code, 0, r.err);
    assert.match(r.line, /đã đối chiếu 3\/3 đáp án với tệp gốc$/);

    r = run(['B', 'B', 'C'], { 'btvn.txt': key });
    assert.equal(r.code, 2);
    assert.match(r.err, /1 đáp án ghi "tai-lieu" khác khoá/);
    assert.match(r.err, /câu 101: đáp án B \(tai-lieu\) khác khoá trong tài liệu: A/);

    r = run(['B', 'B', 'C'], { 'btvn.txt': key }, 'nguoi-hoc');
    assert.equal(r.code, 0, 'người học nói đáp án khác tài liệu: không chặn');
    assert.doesNotMatch(r.line, /đối chiếu/);

    for (const [docs, why] of [[{}, /không có tệp/], [{ 'btvn.txt': LINES }, /không thấy khoá/], [{ 'btvn.docx': 'PK\u0003\u0004hỏng' }, /không đọc được/]]) {
      r = run(['A', 'B', 'C'], docs);
      assert.equal(r.code, 0, r.err);
      assert.match(r.line, /▲ CHƯA đối chiếu 3/);
      assert.match(r.line, why);
      assert.doesNotMatch(r.line, /đã đối chiếu/);
    }

    // Hai tệp cùng số câu, khác khoá: khớp một trong hai thì không chặn, nhưng cũng không nhận là đã đối chiếu
    const other = '101 D\n102 B\n103 C\n';
    r = run(['A', 'B', 'C'], { 'a.txt': key, 'b.txt': other });
    assert.equal(r.code, 0, r.err);
    assert.match(r.line, /▲ CHƯA đối chiếu 1\/3.*hai khoá khác nhau/);
    assert.equal(run(['B', 'B', 'C'], { 'a.txt': key, 'b.txt': other }).code, 2, 'không khớp khoá nào');
  } finally { done(); }
});
