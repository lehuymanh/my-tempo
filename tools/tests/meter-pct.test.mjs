/**
 * Thanh tiến độ .meter vẽ bằng biến --pct (transform: scaleX), không bằng width (css/components.css).
 * Mã cập nhật thanh tại chỗ phải đặt --pct; đặt style.width lên phần tử con của .meter thì thanh đứng yên.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []));

test('.meter: CSS vẽ bằng --pct và không mã nào cập nhật thanh bằng firstElementChild.style.width', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css', 'components.css'), 'utf8');
  assert.match(css, /\.meter > span \{[^}]*transform: scaleX\(var\(--pct, 0\)\)/);
  const bad = [];
  for (const f of walk(path.join(ROOT, 'js'))) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/firstElementChild\.style\.width\s*=/.test(line)) bad.push(`${path.relative(ROOT, f)}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
