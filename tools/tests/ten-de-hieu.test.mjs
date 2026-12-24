/**
 * Chữ người học nhìn thấy không dùng thuật ngữ khó hiểu (ROI, FSRS, Cornell, Studio…). Ngoại lệ: tên thuật toán "FSRS-6" ở Cài đặt và
 * dòng lịch của Ôn tập, trang Phương pháp học (giải thích chính các khái niệm này), kiểu giấy "Cornell".
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/content.mjs';

const TERMS = /\bROI\b|hypercorrection|Mistake Drill|\bFSRS\b|\bCornell\b|\bStudio\b/;
const SKIP = new Set(['js/domain/fsrs.js', 'js/domain/srs.js', 'js/domain/principles.js', 'js/features/method.js']);
const ALLOW = /FSRS-6|id: 'cornell', label: 'Cornell'/g;

const files = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));

test('Giao diện không hiện thuật ngữ khó hiểu', () => {
  const bad = [];
  for (const f of files('js').filter((x) => !SKIP.has(x))) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
    src.split('\n').forEach((line, i) => {
      const code = line.replace(/(^|\s)\/\/.*$/, '').replace(ALLOW, '');
      if (TERMS.test(code)) bad.push(`${f}:${i + 1} ${code.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(bad, []);
});
