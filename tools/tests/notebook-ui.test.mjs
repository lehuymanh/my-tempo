/**
 * Test đỏ (Nhịp 1) — Hợp đồng 3: Cuốn vở, ảnh nhanh, Mermaid offline & sổ từ vựng.
 * Kiểm tra:
 *   - js/domain/mermaid-lite.js: mindmap, flowchart/graph (TD/TB/LR/RL), timeline, CSS token, chống XSS.
 *   - js/core/markdown.js: ```mermaid, ![alt](nhip-file://<id>), chặn path xấu/XSS, checklist - [ ] / - [x].
 *   - js/domain/notes.js: giữ SCHEMA = 4; trường paper ('lined'|'dot'|'cornell'|'plain'); lọc phân loại sổ.
 *   - js/features/shared/media.js: TA.media.putNoteImage & lightbox .note-img trong hydrate().
 *   - UI cuốn vở & thẻ từ vựng: hiển thị card.note, .word__actions KHÔNG dùng position: absolute đè .word__head.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(ROOT, f));

const BASE_CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
];
const BASE_DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
];

function loadNotebookApp({ withMermaid = true, extra = [] } = {}) {
  const win = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const doc = {
    createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  const ctx = vm.createContext({
    window: win, document: doc, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/notes', protocol: 'file:', pathname: '/' },
  });
  const files = [...BASE_CORE, ...BASE_DOMAIN];
  if (withMermaid && exists('js/domain/mermaid-lite.js')) {
    const idx = files.indexOf('js/domain/notes.js');
    files.splice(idx + 1, 0, 'js/domain/mermaid-lite.js');
  }
  files.push(...extra);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return win.TA;
}

test('js/domain/mermaid-lite.js tồn tại, được nạp đúng tầng trong index.html và xuất API chuẩn', () => {
  assert.equal(exists('js/domain/mermaid-lite.js'), true, 'Thiếu tệp js/domain/mermaid-lite.js');
  const html = read('index.html');
  assert.match(html, /<script\s+src="js\/domain\/mermaid-lite\.js"/, 'index.html phải nạp js/domain/mermaid-lite.js');
  const TA = loadNotebookApp();
  assert.ok(TA.mermaidLite, 'Thiếu TA.mermaidLite');
  assert.equal(typeof TA.mermaidLite.render, 'function');
  assert.equal(typeof TA.mermaidLite.detectType, 'function');
  assert.equal(typeof TA.mermaidLite.escapeSvg, 'function');
});

test('mermaidLite render SVG an toàn bằng CSS token cho mindmap, flowchart (TD/LR) và timeline', () => {
  assert.equal(exists('js/domain/mermaid-lite.js'), true, 'Thiếu tệp js/domain/mermaid-lite.js');
  const TA = loadNotebookApp();
  const M = TA.mermaidLite;

  const samples = [
    ['mindmap', 'mindmap\n  root((TOEIC))\n    Listening\n      Part 1\n    Reading\n      Part 5'],
    ['flowchart', 'flowchart LR\n  A[Đọc đề] --> B{Từ loại?}\n  B --> C[Chọn đáp án]'],
    ['flowchart', 'graph TD\n  Start --> End'],
    ['timeline', 'timeline\n  title Lộ trình\n  Tuần 1 : Part 1-2\n  Tuần 2 : Part 5'],
  ];
  for (const [kind, code] of samples) {
    assert.equal(M.detectType(code), kind, `detectType sai cho: ${code.slice(0, 20)}`);
    const svg = String(M.render(code));
    assert.match(svg, /^<svg[\s>]/, `Phải render SVG cho ${kind}`);
    assert.match(svg, /<\/svg>$/, `SVG chưa đóng thẻ cho ${kind}`);
    assert.match(svg, /var\(--/, `SVG của ${kind} phải dùng CSS token var(--...)`);
    assert.doesNotMatch(svg, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/i, `SVG của ${kind} không được dùng màu cứng`);
  }

  // Chống XSS tuyệt đối
  const evil = 'flowchart TD\n  A["<script>alert(1)</script><img src=x onerror=alert(1)>"] --> B["<foreignObject>x</foreignObject> javascript:alert(1) data:text/html,hi"]';
  const evilSvg = String(M.render(evil));
  assert.doesNotMatch(evilSvg, /<script|<foreignObject|<img|\bon[a-z]+\s*=|javascript:|data:text\/html/i, 'SVG không được chứa payload XSS');
});

test('markdown.js hỗ trợ khối mermaid, ảnh nhip-file:// an toàn, chặn XSS và checklist', () => {
  const TA = loadNotebookApp();
  const md = (s) => String(TA.markdown.render(s));

  const mm = md('```mermaid\nflowchart TD\n  A[Vào] --> B[Ra]\n```');
  assert.match(mm, /class="md-mermaid"/, 'Khối ```mermaid phải bọc .md-mermaid');
  assert.match(mm, /<details[^>]*class="md-mermaid__src"/, 'Phải có <details class="md-mermaid__src">');

  const imgOk = md('![Sơ đồ ngữ pháp](nhip-file://note_img_01.webp)');
  assert.match(imgOk, /<figure[^>]*class="note-figure"/, 'Ảnh nhip-file:// phải bọc <figure class="note-figure">');
  assert.match(imgOk, /<img[^>]*class="note-img"[^>]*data-file="note_img_01\.webp"/, 'Ảnh nhip-file:// phải có class note-img và data-file');

  // Chặn id bẩn, path traversal, javascript:, data:
  for (const bad of [
    '![x](nhip-file://../secret.png)',
    '![x](nhip-file://dir/file.png)',
    '![x](javascript:alert(1))',
    '![x](data:image/svg+xml,<svg onload=alert(1)>)',
  ]) {
    const out = md(bad);
    assert.doesNotMatch(out, /<img\b[^>]*src="(?:javascript:|data:)/i, `Phải chặn: ${bad}`);
    assert.doesNotMatch(out, /data-file="\.\./i, `Phải chặn path traversal: ${bad}`);
  }

  const todo = md('- [ ] Ôn Part 5\n- [x] Nghe Part 2');
  assert.match(todo, /<input[^>]*type="checkbox"/, 'Checklist phải render <input type="checkbox">');
  assert.match(todo, /checked/, 'Mục - [x] phải có trạng thái checked');
});

test('notes.js giữ SCHEMA = 4, hỗ trợ paper (lined/dot/cornell/plain) và lọc phân loại sổ', () => {
  const TA = loadNotebookApp();
  assert.equal(TA.store.SCHEMA, 4, 'Không được tăng SCHEMA khỏi 4');

  const state = TA.store.defaults();
  const n1 = TA.notes.add(state, { title: 'Mặc định', body: 'Hello' });
  assert.equal(n1.paper, 'lined', 'Mặc định paper phải là lined');

  const n2 = TA.notes.add(state, { title: 'Cornell', body: 'Summary', paper: 'cornell' });
  assert.equal(n2.paper, 'cornell');

  const n3 = TA.notes.add(state, { title: 'Sai kiểu', body: 'X', paper: 'galaxy' });
  assert.equal(n3.paper, 'lined', 'Kiểu paper lạ phải rơi về lined');

  TA.notes.update(state, n1.id, { paper: 'dot' });
  assert.equal(n1.paper, 'dot');
  TA.notes.update(state, n1.id, { paper: 'plain' });
  assert.equal(n1.paper, 'plain');
});

test('media.js có putNoteImage (≤ 1280px) và lightbox .note-img trong hydrate()', () => {
  const src = read('js/features/shared/media.js');
  assert.match(src, /putNoteImage/, 'TA.media phải xuất putNoteImage');
  assert.match(src, /1280/, 'putNoteImage phải nén cạnh dài ≤ 1280 px');
  assert.match(src, /note-img/, 'hydrate() phải hỗ trợ lightbox cho .note-img');
});

test('thẻ từ vựng hiển thị card.note và .word__actions KHÔNG dùng position: absolute đè .word__head', () => {
  const viewsSrc = read('js/features/shared/views.js');
  assert.match(viewsSrc, /card\.note/, 'wordCard() phải hiển thị ghi chú/mẹo nhớ card.note');

  const pagesCss = read('css/pages.css');
  const m = pagesCss.match(/\.word__actions\s*\{[^}]*\}/);
  assert.ok(m, 'Phải có quy tắc .word__actions trong css/pages.css');
  assert.doesNotMatch(m[0], /position\s*:\s*absolute/i, '.word__actions KHÔNG được dùng position: absolute đè lên .word__head');
});

test('giao diện cuốn vở (notes.js, session/notes.js) có chọn 4 kiểu giấy và các tab phân loại sổ', () => {
  const notesSrc = read('js/features/notes.js');
  for (const p of ['lined', 'dot', 'cornell', 'plain']) {
    assert.ok(notesSrc.includes(p), `notes.js phải hỗ trợ kiểu giấy "${p}"`);
  }
  for (const tab of ['all', 'lesson', 'journal', 'vocab', 'pinned']) {
    assert.ok(notesSrc.includes(tab), `notes.js phải có phân loại sổ "${tab}"`);
  }
});
