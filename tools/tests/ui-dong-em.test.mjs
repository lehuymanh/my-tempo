/**
 * Lượt rà giao diện 25/12/2026: hộp thoại đóng êm (TA.ui.dismiss), trang Hôm nay không chạy hai lớp chuyển cảnh, nút theo thang 32/40/48 px,
 * chữ hướng dẫn từ 13 px. Đo thật trên trình duyệt: hộp hỏi thôi chặn trang ngay khi bấm, hình mờ dần 160 ms.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const css = (f) => read(`css/${f}.css`).replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (src, sel) => { const i = src.indexOf(`\n${sel} {`); assert.ok(i >= 0, `thiếu ${sel}`); return src.slice(i, src.indexOf('}', i)); };

/** Nạp riêng ui.js với DOM giả đủ cho TA.ui.dismiss. */
function loadUi(reduced) {
  const timers = [];
  const el = () => ({ className: '', setAttribute() {}, appendChild() {}, classList: { add() {} } });
  const window = { TA: { h: { html: () => '', attr: () => '', toElement: el }, util: {}, motion: { reduced: () => reduced } }, addEventListener() {} };
  const document = { body: el(), createElement: el, addEventListener() {}, querySelector: () => null, readyState: 'complete' };
  window.document = document;
  vm.runInNewContext(read('js/core/ui.js'), { window, document, console, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {} });
  return { ui: window.TA.ui, timers };
}
const dialog = () => { const log = []; return { log, open: true, close() { this.open = false; log.push('close'); }, remove() { log.push('remove'); } }; };

test('TA.ui.dismiss: hộp thôi chặn trang ngay, gỡ khỏi trang sau khi mờ hết; mức chuyển động "tắt" thì gỡ ngay; hộp đã đóng không đóng lại', () => {
  const full = loadUi(false), d = dialog();
  full.ui.dismiss(d);
  assert.deepEqual(d.log, ['close'], 'close() chạy ngay, chưa gỡ');
  assert.equal(full.timers.length, 1);
  assert.ok(full.timers[0].ms >= 160 && full.timers[0].ms <= 300, `chờ ${full.timers[0].ms} ms`);
  full.timers[0].fn();
  assert.deepEqual(d.log, ['close', 'remove']);

  const off = loadUi(true), d2 = dialog();
  off.ui.dismiss(d2);
  assert.deepEqual(d2.log, ['close', 'remove']);
  assert.equal(off.timers.length, 0);

  const d3 = dialog(); d3.open = false;
  off.ui.dismiss(d3);
  assert.deepEqual(d3.log, ['remove']);
});

test('Hộp thoại đóng: hộp và nền mờ cùng mờ dần, giữ lớp trên cùng; đang thi hoặc trong phòng luyện thì đứng yên', () => {
  const c = css('components');
  for (const sel of ['dialog', 'dialog::backdrop']) assert.match(rule(c, sel), /transition:[^;]*overlay 160ms allow-discrete[^;]*display 160ms allow-discrete/, sel);
  assert.match(rule(c, 'dialog:not([open])'), /opacity: 0/);
  assert.match(rule(c, 'dialog:not([open])::backdrop'), /opacity: 0/);
  assert.match(c, /body:has\(\.exam\.is-running, \.sw-room\) dialog[^{]*\{[^}]*animation: none;[^}]*transition: none;/);
  assert.match(css('base'), /:root\[data-motion="off"\] dialog::backdrop[^{]*\{[^}]*transition: none/);
  assert.match(read('js/core/ui.js'), /resolve\(v\);/);
  for (const f of ['js/features/visual-dict.js', 'js/features/shared/media.js', 'js/features/shared/mermaid-studio.js']) assert.match(read(f), /TA\.ui\.dismiss/, f);
});

test('Trang Hôm nay: đã có chuyển cảnh cả trang (page--static) thì các thẻ không trồi lên lần nữa', () => {
  assert.match(read('js/features/dashboard.js'), /classList\.contains\('page--static'\)/);
});

test('Nút theo thang 32/40/48 px: giọng Mỹ, Anh và nút lặp A–B không còn 28 px, màn cảm ứng 40 px; nút "Tháng này" cao bằng hai mũi tên', () => {
  assert.doesNotMatch(rule(css('components'), '.speak-accent'), /min-height/);
  assert.match(rule(css('pages'), '.ab-loop__btn'), /min-height: 32px/);
  assert.match(css('pages'), /@media \(pointer: coarse\) \{\s*\.ab-loop__btn \{ min-height: 40px;/);
  assert.doesNotMatch(read('js/features/calendar.js'), /class="btn btn--sm" id="cal-today"/);
});

test('Chữ để đọc từ 13 px: chọn Thi thật hay Luyện, cách chấm thẻ, cụm từ và ghi chú trên thẻ từ; lời giải ngay sau khi chấm 15 px', () => {
  assert.match(read('js/features/practice.js'), /class="small muted exam-card__hint"/);
  assert.match(read('js/features/sw-library.js'), /class="small muted sw-lib-hint"/);
  assert.match(read('js/features/review.js'), /class="small muted"[^>]*>Chấm trung thực/);
  assert.match(read('js/features/dictation.js'), /class="small muted">Chép xong một câu/);
  assert.doesNotMatch(read('js/features/shared/views.js'), /word__meta-line xs/);
  assert.match(rule(css('pages'), '.word__note'), /font-size: var\(--fs-sm\)/);
  assert.match(rule(css('pages'), '.feedback .prose'), /font-size: var\(--fs-md\)/);
});

test('Sổ lỗi sai trống: nút không hứa "5 lỗi"', () => {
  assert.match(read('js/features/mistakes.js'), /drillAvail === 0 \? 'Ôn xoáy lỗi'/);
});
