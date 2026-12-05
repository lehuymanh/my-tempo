import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countWords } from '../src/dem-tu.js';

test('empty text has no words', () => {
  assert.equal(countWords(''), 0);
});

test('counts words separated by single spaces', () => {
  assert.equal(countWords('I like green tea'), 4);
});
