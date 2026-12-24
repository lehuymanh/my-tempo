/** Số phiên bản hiện trong ứng dụng, và nhãn "ước tính" cạnh điểm thi thử. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('TA.version bằng "version" của package.json, có mục trong CHANGELOG và chỗ hiện ở chân trang', () => {
  const window = {};
  vm.runInNewContext(read('js/core/namespace.js'), { window });
  const { version } = JSON.parse(read('package.json'));
  assert.equal(window.TA.version, version, 'đổi phiên bản thì sửa cả js/core/namespace.js');
  assert.ok(read('CHANGELOG.md').includes(`## [${version}]`));
  assert.match(read('index.html'), /data-app-version/);
});

test('điểm thi thử ghi "ước tính"; điểm đầu vào tự nhập thì không', () => {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({ window, console, Intl, URL, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const [, f] of read('index.html').matchAll(/<script src="(js\/(?:core|domain)\/[^"]+)"/g)) if (!/\/(ui|motion|speech|remote|sw|router)\.js$/.test(f) || f.startsWith('js/domain/')) vm.runInContext(read(f), ctx, { filename: f });
  vm.runInContext('window.TA.speech = window.TA.speech || {}; window.TA.motion = window.TA.motion || { isFull: () => false };', ctx);
  for (const f of ['js/features/shared/views.js', 'js/features/dashboard.js']) vm.runInContext(read(f), ctx, { filename: f });
  const { TA } = window;
  const state = TA.store.defaults();
  const hero = () => String(TA.registry.widgets().map((w) => { try { return w.render({ state, today: '2026-12-24', ctx: {} }); } catch (e) { if (w.order > 10) return ''; throw e; } }).find((x) => String(x).includes('score-card')));
  state.settings.baselineScore = 485;
  assert.match(hero(), /485/);
  assert.doesNotMatch(hero(), /ước tính/);
  const ex = TA.exercises.add(state, { title: 'Đề 1', kind: 'mock', scope: 'full', listening: 350, reading: 300, status: 'done', date: '2026-12-20' });
  assert.match(hero(), /650[^]*ước tính/);
  assert.match(String(TA.views.scoreText(ex)), /ước tính/);
  const s4 = TA.stats.fourSkills(state, { today: '2026-12-24' });
  assert.match(JSON.stringify(s4), /ước tính/);
});
