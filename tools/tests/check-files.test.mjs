// Kiểm tra check.mjs gom đủ tệp test: tools/test.mjs và mọi tools/tests/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { testFiles } from '../check.mjs';

test('check.mjs: chạy tools/test.mjs và mọi tools/tests/*.test.mjs', () => {
  const files = testFiles().map((f) => f.split(path.sep).join('/'));
  assert.equal(files[0], 'tools/test.mjs');
  assert.ok(files.includes('tools/tests/check-files.test.mjs'), files.join(', '));
});
