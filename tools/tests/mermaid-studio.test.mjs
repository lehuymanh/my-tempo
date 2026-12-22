/**
 * Kiểm thử Mẫu 2 — Studio Sơ đồ Mermaid 2 cột + Framed Studio Block.
 * Bao phủ: TA.mermaidLite (mở rộng), TA.markdown (Framed Block + mermaidEdit),
 * TA.mermaidStudio (tích hợp native <dialog closedby="any">), notes.js, session/notes.js, index.html & CSS.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
  'js/core/motion.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/mermaid-lite.js',
];

function loadApp(extra = []) {
  const el = () => ({
    className: '', style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', hidden: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {}, appendChild() {}, append() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, focus() {}, remove() {}, contains: () => false,
  });
  const win = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '#/notes', protocol: 'file:', pathname: '/index.html', origin: 'null' },
  };
  const ctx = vm.createContext({
    window: win, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} }, style: {} },
      createElement: el, querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null, body: el(), head: el(),
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return win.TA;
}

test('mermaidLite: PRESETS, analyze, XSS count, unique arrow IDs & dynamic timeline height', () => {
  const { mermaidLite: M } = loadApp();

  assert.deepEqual(Object.keys(M.PRESETS).sort(), ['flowchart', 'mindmap', 'timeline']);
  for (const p of Object.values(M.PRESETS)) {
    const info = M.analyze(p.code);
    assert.equal(info.valid, true, `Preset ${p.key} phải hợp lệ`);
    assert.equal(info.type, p.key);
    const svg = M.render(p.code);
    assert.match(svg, /^<svg[\s>]/);
    assert.doesNotMatch(svg, /#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/i, `SVG ${p.key} không dùng màu cứng`);
  }

  // analyze lỗi
  assert.equal(M.analyze('').valid, false);
  assert.equal(M.analyze('sequenceDiagram\nA->>B: Hi').valid, false);
  assert.equal(M.analyze('mindmap').valid, false);

  // đếm & lọc XSS
  const evil = 'flowchart TD\n  A["<script>alert(1)</script><img src=x onerror=alert(1)>"] --> B["javascript:alert(1)"]';
  const evilInfo = M.analyze(evil);
  assert.ok(evilInfo.sanitizedCount >= 3, `Phải phát hiện mẫu XSS (được ${evilInfo.sanitizedCount})`);
  assert.doesNotMatch(M.render(evil), /<script|<img|\bon[a-z]+\s*=|javascript:/i);

  // 2 flowchart trên cùng trang có marker id khác nhau
  const fc1 = M.render('flowchart TD\n  A[1] --> B[2]');
  const fc2 = M.render('flowchart LR\n  C[3] --> D[4]');
  const id1 = /<marker id="([^"]+)"/.exec(fc1)?.[1];
  const id2 = /<marker id="([^"]+)"/.exec(fc2)?.[1];
  assert.ok(id1 && id2 && id1 !== id2, `marker id phải duy nhất: ${id1} vs ${id2}`);

  // Timeline có nội dung dài 3 dòng → viewBox tự tăng đủ không bị cắt mép dưới
  const tlShort = M.render('timeline\n  Tuần 1 : Ngắn');
  const tlLong = M.render('timeline\n  Tuần 1 : Hoàn thành luyện Part 5 Part 6 và Part 7 cùng toàn bộ sổ lỗi sai tuần này');
  const hShort = Number(/viewBox="0 0 \d+ (\d+)"/.exec(tlShort)?.[1] || 0);
  const hLong = Number(/viewBox="0 0 \d+ (\d+)"/.exec(tlLong)?.[1] || 0);
  assert.ok(hLong > hShort, `Timeline nội dung dài (${hLong}) phải cao hơn nội dung ngắn (${hShort})`);
});

test('mermaidLite: direction toggle, title comment, extractMermaidBlocks & quick model round-trip', () => {
  const { mermaidLite: M } = loadApp();

  // TD <-> LR
  const fc = 'flowchart TD\n  A[Đọc] --> B[Chọn]';
  assert.equal(M.detectDirection(fc), 'TD');
  const lr = M.setFlowchartDirection(fc, 'LR');
  assert.equal(M.detectDirection(lr), 'LR');
  assert.match(lr, /^flowchart LR/m);
  assert.equal(M.detectDirection('mindmap\n  root((A))'), '');

  // %% title:
  const titled = M.applyTitle(fc, 'Sơ đồ Part 5');
  assert.match(titled, /^%% title: Sơ đồ Part 5\n/);
  assert.equal(M.extractTitle(titled), 'Sơ đồ Part 5');
  assert.equal(M.stripTitleComment(titled), fc);
  assert.equal(M.applyTitle(titled, 'Tên mới'), '%% title: Tên mới\nflowchart TD\n  A[Đọc] --> B[Chọn]');
  assert.equal(M.extractTitle('mindmap\n  root((Từ loại))'), 'Mindmap: Từ loại');
  assert.equal(M.extractTitle('timeline\n  title Lộ trình 30 ngày\n  T1 : Học'), 'Lộ trình 30 ngày');
  assert.equal(M.extractTitle(fc), 'Flowchart: Đọc');

  // extractMermaidBlocks
  const mdMulti = [
    '# Bài học',
    '```js',
    'const x = 1;',
    '```',
    '```mermaid',
    'mindmap',
    '  root((A))',
    '    B',
    '```',
    '   ~~~mermaid',
    'flowchart LR',
    '  X[1] --> Y[2]',
    '   ~~~',
  ].join('\n');
  const extracted = M.extractMermaidBlocks(mdMulti, 'lesson.md');
  assert.equal(extracted.length, 2, 'Phải tách đúng 2 khối mermaid từ tệp .md');
  assert.equal(M.detectType(extracted[0]), 'mindmap');
  assert.equal(M.detectType(extracted[1]), 'flowchart');

  assert.equal(M.extractMermaidBlocks('# Chỉ có chữ thường', 'notes.md').length, 0);
  assert.equal(M.extractMermaidBlocks('mindmap\n  root((OK))\n    Nhánh', 'test.mmd').length, 1);
  assert.equal(M.extractMermaidBlocks('x'.repeat(270000), 'big.mmd').length, 0, 'Phải chặn tệp > 256 KB');

  // Stadium shape A([Đọc câu hỏi]) không giữ ngoặc vuông thừa
  const stadium = M.parseFlowchartGraph('flowchart TD\n  A([Đọc câu hỏi]) --> B[Xong]');
  assert.equal(stadium.nodes[0].label, 'Đọc câu hỏi');
  assert.equal(stadium.nodes[0].shape, 'round');

  // Round-trip quick model
  for (const key of ['mindmap', 'flowchart', 'timeline']) {
    const src = M.PRESETS[key].code;
    const model = M.getQuickModel(src);
    assert.equal(model.type, key);
    const rebuilt = M.buildCodeFromQuickModel(model);
    assert.equal(M.analyze(rebuilt).valid, true, `buildCodeFromQuickModel(${key}) phải hợp lệ`);
    assert.equal(M.detectType(rebuilt), key);
  }
});

test('mermaidLite: listMarkdownBlocks, replaceMarkdownBlock, removeMarkdownBlock & wrapFence', () => {
  const { mermaidLite: M } = loadApp();

  const md = [
    '# Tiêu đề',
    '```js',
    'console.log("giữ nguyên");',
    '```',
    '```mermaid',
    '%% title: Khối một',
    'mindmap',
    '  root((One))',
    '    A',
    '```',
    'Đoạn giữa.',
    '  ```mermaid',
    'flowchart TD',
    '  X[Bắt đầu] --> Y[Kết thúc]',
    '  ```',
    'Cuối bài.',
  ].join('\r\n');

  const list = M.listMarkdownBlocks(md);
  assert.equal(list.length, 2, 'Chỉ liệt kê khối mermaid, bỏ qua khối js');
  assert.equal(list[0].title, 'Khối một');
  assert.equal(list[1].type, 'flowchart');

  const replaced = M.replaceMarkdownBlock(md, 1, '%% title: Khối hai mới\nflowchart LR\n  M[1] --> N[2]');
  assert.ok(replaced.includes('\r\n'), 'Phải giữ nguyên CRLF');
  assert.match(replaced, /console\.log\("giữ nguyên"\);/);
  assert.match(replaced, /%% title: Khối hai mới/);
  assert.match(replaced, /%% title: Khối một/);

  const removed = M.removeMarkdownBlock(md, 0);
  assert.ok(removed.includes('\r\n'), 'Phải giữ nguyên CRLF khi xoá');
  assert.equal(M.listMarkdownBlocks(removed).length, 1);
  assert.equal(M.listMarkdownBlocks(removed)[0].type, 'flowchart');
  assert.match(removed, /Đoạn giữa\./);

  // wrapFence tự tăng số backtick khi code chứa ```
  const tricky = M.wrapFence('flowchart TD\n  A["```"] --> B[OK]');
  assert.match(tricky, /^````mermaid\n/);
  assert.match(tricky, /\n````$/);
});

test('markdown.js: thẻ Framed Studio Block (Mẫu 2) với mermaidEdit và lỗi cú pháp', () => {
  const { markdown } = loadApp();

  const src = '```mermaid\n%% title: Quy trình Part 7\nflowchart TD\n  A[Đọc] --> B[Chọn]\n```';
  const readHtml = String(markdown.render(src));
  assert.match(readHtml, /class="md-mermaid"/);
  assert.match(readHtml, /class="md-mermaid__head"/);
  assert.match(readHtml, /Quy trình Part 7/);
  assert.match(readHtml, /data-mm-action="zoom"/);
  assert.match(readHtml, /data-mm-action="copy"/);
  assert.doesNotMatch(readHtml, /data-mm-action="edit"/, 'Chế độ thường không hiện nút Mở Studio sửa');
  assert.doesNotMatch(readHtml, /data-mm-action="delete"/, 'Chế độ thường không hiện nút Xoá');
  assert.match(readHtml, /<details[^>]*class="md-mermaid__src"/);

  const editHtml = String(markdown.render(src, { mermaidEdit: true }));
  assert.match(editHtml, /data-mm-action="edit"/);
  assert.match(editHtml, /Mở Studio sửa/);
  assert.match(editHtml, /data-mm-action="delete"/);

  // Khối lỗi cú pháp khi mermaidEdit = true vẫn hiện khung cảnh báo để sửa lại
  const bad = '```mermaid\nsequenceDiagram\n  A->>B: Hi\n```';
  const badEdit = String(markdown.render(bad, { mermaidEdit: true }));
  assert.match(badEdit, /md-mermaid is-invalid/);
  assert.match(badEdit, /data-mm-action="edit"/);
  assert.match(badEdit, /data-mm-action="delete"/);

  const badRead = String(markdown.render(bad));
  assert.match(badRead, /<pre><code>/);
});

test('tích hợp mermaid-studio.js trong index.html, notes.js, session/notes.js & chuẩn CSS dialog', () => {
  const indexHtml = read('index.html');
  const idxMedia = indexHtml.indexOf('js/features/shared/media.js');
  const idxStudio = indexHtml.indexOf('js/features/shared/mermaid-studio.js');
  const idxNotes = indexHtml.indexOf('js/features/notes.js');
  assert.ok(idxStudio > idxMedia && idxStudio < idxNotes, 'mermaid-studio.js phải nạp sau media.js và trước notes.js');

  const studioSrc = read('js/features/shared/mermaid-studio.js');
  const studioNoComments = studioSrc.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.doesNotMatch(studioNoComments, /role="dialog"|aria-modal/, 'Native <dialog> không được gắn role="dialog"/aria-modal');
  assert.match(studioSrc, /closedby="any"/, 'Modal phải dùng closedby="any"');
  assert.match(studioSrc, /showModal\(/, 'Modal phải mở bằng showModal()');
  assert.match(studioSrc, /route:change/, 'Modal phải tự đóng khi chuyển route');

  const css = read('css/pages.css');
  assert.doesNotMatch(css, /dialog\.mm-(?:studio|lightbox)-dialog\s*\{[^}]*display\s*:/i, 'Không đặt display trực tiếp lên dialog chưa [open]');
  assert.match(css, /dialog\.mm-studio-dialog\[open\][^{]*\{[^}]*display\s*:\s*flex/i);
  assert.match(css, /dialog\.mm-studio-dialog:modal[^{]*\{[^}]*overscroll-behavior\s*:\s*contain/i);
  assert.match(css, /dialog\.mm-studio-dialog::backdrop[^{]*\{[^}]*overflow\s*:\s*hidden[\s\S]*?overscroll-behavior\s*:\s*contain/i);

  const notesSrc = read('js/features/notes.js');
  assert.match(notesSrc, /Sơ đồ Mermaid/);
  assert.match(notesSrc, /mermaidStudio\.open/);
  assert.match(notesSrc, /mermaidStudio\.bindEditable/);
  assert.doesNotMatch(notesSrc, /data-mm-builder/, 'Phải gỡ trình tạo inline cũ [data-mm-builder]');

  const sessionNotesSrc = read('js/features/session/notes.js');
  assert.match(sessionNotesSrc, /data-session-mm/);
  assert.match(sessionNotesSrc, /mermaidEdit:\s*true/);
  assert.match(sessionNotesSrc, /mermaidStudio\.bindEditable/);

  const TA = loadApp(['js/features/shared/mermaid-studio.js', 'js/features/shared/views.js', 'js/features/notes.js', 'js/features/session/notes.js']);
  assert.equal(TA.store.SCHEMA, 4, 'Giữ nguyên SCHEMA = 4');
  assert.equal(typeof TA.mermaidStudio.open, 'function');
  assert.equal(typeof TA.mermaidStudio.openLightbox, 'function');
  assert.equal(typeof TA.mermaidStudio.bindEditable, 'function');

  // Verify notes.js render detail has new Sơ đồ Mermaid button and renders Framed Studio Block
  const st = TA.store.defaults();
  const n = TA.notes.add(st, {
    title: 'Test Mermaid',
    body: '```mermaid\n%% title: Sơ đồ học\nflowchart TD\n  A[1] --> B[2]\n```',
  });
  const notesPage = TA.registry.pages().find((p) => p.id === 'notes');
  const detailOut = String(notesPage.render({ state: st, query: { id: n.id } }));
  assert.match(detailOut, /Sơ đồ Mermaid/);
  assert.match(detailOut, /Mở Studio sửa/);
  assert.match(detailOut, /Sơ đồ học/);
});

test('mermaidLite hồi quy QA: ReDoS 200k < 100ms, XSS tag strip, chained edges, pipe in label, back-edge, round-trip & binary .mmd', () => {
  const { mermaidLite: M } = loadApp();

  // 1. ReDoS O(n): 200k spaces & repeated unclosed <script> phải chạy < 100ms
  const t0 = performance.now();
  M.analyze('<' + ' '.repeat(200000) + 'x');
  M.sanitizeText('<' + ' '.repeat(200000) + 'x');
  const t1 = performance.now();
  assert.ok(t1 - t0 < 100, `stripDangerous trên 200k spaces phải < 100ms (thực tế: ${(t1 - t0).toFixed(1)}ms)`);

  const t2 = performance.now();
  M.parseFlowchartGraph('flowchart TD\nA' + ' '.repeat(200000) + 'X');
  const t3 = performance.now();
  assert.ok(t3 - t2 < 100, `parseFlowchartGraph trên 200k spaces phải < 100ms (thực tế: ${(t3 - t2).toFixed(1)}ms)`);

  const t4 = performance.now();
  M.sanitizeText('<script>'.repeat(20000));
  const t5 = performance.now();
  assert.ok(t5 - t4 < 100, `stripDangerous trên 20k <script> không đóng phải < 100ms (thực tế: ${(t5 - t4).toFixed(1)}ms)`);

  // 2. Xoá trọn thẻ XSS, không sót rác >Có> hay window.__xss=11
  assert.equal(M.sanitizeText('<foreignObject>Có</foreignObject>'), 'Có');
  assert.equal(
    M.sanitizeText('<script>window.__xss=11</script>Tiêu đề CRLF <img src=x onerror="window.__xss=12">'),
    'Tiêu đề CRLF'
  );
  assert.equal(M.sanitizeText('<scr<script></script>ipt>OK'), 'OK');
  assert.equal(M.sanitizeText('A onerror="alert(1)" B'), 'A B');

  // 3. svgWrap bỏ max-width:100% để mobile cuộn ngang
  const fcSvg = M.render('flowchart LR\n  A[Bước một rất dài] --> B[Bước hai rất dài]');
  assert.doesNotMatch(fcSvg, /max-width\s*:\s*100%/i);

  // 4. Chained edges A --> B --> C
  const chained = M.parseFlowchartGraph('flowchart TD\n  A[Bước 1] --> B[Bước 2] --> C[Bước 3]');
  assert.equal(chained.nodes.length, 3);
  assert.equal(chained.edges.length, 2);
  assert.equal(chained.nodes[1].label, 'Bước 2');
  assert.equal(
    chained.edges.map((e) => `${e.from}->${e.to}`).join(','),
    'A->B,B->C'
  );

  // 5. Nhãn cạnh chứa ký tự |
  const pipeEdge = M.parseFlowchartGraph('flowchart TD\n  A[1] -->|A|B| B[2]');
  assert.equal(pipeEdge.nodes.length, 2);
  assert.equal(pipeEdge.edges.length, 1);
  assert.equal(pipeEdge.edges[0].label, 'A|B');

  // 6. Chained + pipe kết hợp
  const chainPipe = M.parseFlowchartGraph('flowchart TD\n  A -->|x| B[1] -->|a|b| C[2]');
  assert.equal(chainPipe.nodes.length, 3);
  assert.equal(chainPipe.edges.length, 2);
  assert.equal(chainPipe.edges[0].label, 'x');
  assert.equal(chainPipe.edges[1].label, 'a|b');

  // 7. Cycle back-edge (N1..N32 + N32 --> N10): N10 vẫn nằm ngay dưới N9 (không rơi xuống đáy)
  const lines = ['flowchart TD'];
  for (let i = 1; i < 32; i++) lines.push(`  N${i}[N${i}] --> N${i + 1}[N${i + 1}]`);
  lines.push('  N32 --> N10');
  const cycSvg = M.render(lines.join('\n'));
  const posOf = (label) => {
    const m = new RegExp(`<text[^>]*y="([0-9.]+)"[^>]*>${label}</text>`).exec(cycSvg);
    return m ? Number(m[1]) : -1;
  };
  const y9 = posOf('N9');
  const y10 = posOf('N10');
  const y11 = posOf('N11');
  const y32 = posOf('N32');
  assert.ok(y9 > 0 && y10 > y9 && y11 > y10 && y32 > y11, `Thứ tự Y phải giữ N9 < N10 < N11 < N32 (nhận ${y9}, ${y10}, ${y11}, ${y32})`);

  // 8. Round-trip Nhánh nhanh: mindmap ≥ 3 tầng & flowchart circle ((...))
  const deepMm = 'mindmap\n  root((Part 5))\n    Từ loại\n      Danh từ\n        Sau mạo từ\n          Ví dụ';
  const mmModel = M.getQuickModel(deepMm);
  const mmRebuilt = M.buildCodeFromQuickModel(mmModel);
  const mmItems = M.parseMindmapItems(mmRebuilt);
  const mmIndents = [...new Set(mmItems.map((it) => it.indent))];
  assert.ok(mmIndents.length >= 5, `Phải giữ nguyên ≥ 5 cấp indent mindmap (được ${mmIndents.length})`);

  const circleFc = 'flowchart TD\n  A((Bắt đầu)) --> B([Giữa]) --> C{Hỏi?}';
  const fcModel = M.getQuickModel(circleFc);
  assert.equal(fcModel.nodes[0].shape, 'circle');
  assert.equal(fcModel.nodes[1].shape, 'round');
  assert.equal(fcModel.nodes[2].shape, 'diamond');
  const fcRebuilt = M.buildCodeFromQuickModel(fcModel);
  assert.match(fcRebuilt, /A\(\(Bắt đầu\)\)/);
  assert.match(fcRebuilt, /B\(\[Giữa\]\)/);

  // 9. Tệp nhị phân (.mmd chứa null byte) phải bị từ chối
  assert.equal(M.extractMermaidBlocks('\u0000\u0089PNG\r\n\u001a\n', 'gia-nhi-phan.mmd').length, 0);
});

test('mermaidStudio hồi quy QA: double-commit, double-delete, unique S<k>, modal stacking, invalid->quick, aria-label, Esc popover, panel route:change', () => {
  const studioSrc = read('js/features/shared/mermaid-studio.js');
  const notesSrc = read('js/features/notes.js');
  const sessionNotesSrc = read('js/features/session/notes.js');
  const uiSrc = read('js/core/ui.js');
  const pagesCss = read('css/pages.css');
  const compCss = read('css/components.css');

  // Unique S<k> ID generation
  assert.match(studioSrc, /while\s*\(usedIds\.has\(`S\$\{k\}`\)\)\s*k\+\+/);
  // Double-commit guard
  assert.match(studioSrc, /if\s*\(committing\s*\|\|\s*isClosed\)\s*return;/);
  assert.match(studioSrc, /commitBtn\.disabled\s*=\s*true/);
  // Double-delete guard + stale block match
  assert.match(studioSrc, /let deleting = false;/);
  assert.match(studioSrc, /matchesBlock\(curBlocks\[idx\]\)/);
  // Modal stacking prevention
  assert.match(studioSrc, /closeExistingModals\(\)/);
  // Invalid code -> Nhánh nhanh guard
  assert.match(studioSrc, /trimmed && !ml\.detectType\(trimmed\)/);
  // Block picker fallback title
  assert.match(studioSrc, /Khối \$\{idx \+ 1\}/);
  // pointercancel fallback
  assert.match(studioSrc, /pointercancel/);
  // Quick form aria-labels
  assert.match(studioSrc, /aria-label="Tên nhánh chính /);
  assert.match(studioSrc, /aria-label="Nội dung bước \$\{n\.id\}"/);
  assert.match(studioSrc, /aria-label="Mốc thời gian /);
  // SVG dimension-based zoom (no transform left-clip)
  assert.match(studioSrc, /applySvgZoom/);

  // CSS checks
  assert.match(compCss, /\.btn--icon\.btn--sm\s*\{[^}]*flex:\s*none/i);
  assert.match(pagesCss, /\.note-tool:has\(input:focus-visible\)/);
  assert.match(pagesCss, /\.mm-zoom-btn\s*\{[^}]*outline-offset:\s*-2px/i);
  assert.match(pagesCss, /\.mm-zoom-val\s*\{[^}]*outline-offset:\s*-2px/i);
  assert.match(pagesCss, /\.md-mermaid__stage \.mm-svg\s*\{[^}]*max-width:\s*none/i);
  assert.match(pagesCss, /@media\s*\(max-width:\s*480px\)/);

  // Notes popover Esc + subtle read save button + FSRS syncLive
  assert.match(notesSrc, /onMenuEsc/);
  assert.match(notesSrc, /syncSaveBtn/);

  // Cornell mobile independent autosize
  assert.match(sessionNotesSrc, /syncMobile/);

  // TA.ui.panel route:change cleanup (so sánh path0 giống TA.ui.confirm)
  assert.match(uiSrc, /offRoute\s*=\s*TA\.bus\.on\('route:change',\s*\(p\)\s*=>\s*\{\s*if\s*\(!p\s*\|\|\s*p\.path\s*!==\s*path0\)\s*api\.close\(true\);\s*\}\)/);
  assert.match(uiSrc, /if\s*\(offRoute\)\s*\{\s*offRoute\(\);\s*offRoute\s*=\s*null;\s*\}/);

  // Hành vi thật TA.ui.panel giữ nguyên khi route:change cùng path và tự đóng khi khác path
  const makeEl = (withContent = true) => ({
    className: '', style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', hidden: false, isConnected: true,
    content: withContent ? { firstElementChild: makeEl(false) } : undefined,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {}, appendChild() {}, append() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, focus() {}, remove() {}, contains: () => false, getClientRects: () => [],
  });
  const win = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '#/vocab', protocol: 'file:', pathname: '/index.html', origin: 'null' },
  };
  const ctx = vm.createContext({
    window: win, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { add() {}, remove() {} }, style: {} },
      createElement: makeEl, querySelector: () => null, querySelectorAll: () => [],
      getElementById: () => null, body: makeEl(), head: makeEl(),
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of CORE) vm.runInContext(read(f), ctx, { filename: f });
  let closedCalled = 0;
  Object.defineProperty(win.TA.router, 'current', { value: { path: '/vocab' }, configurable: true });
  win.TA.ui.panel({ title: 'Test', body: 'Body', onClose: () => { closedCalled++; } });
  win.TA.bus.emit('route:change', { path: '/vocab' });
  assert.equal(closedCalled, 0, 'TA.ui.panel không được tự đóng khi route:change cùng path');
  win.TA.bus.emit('route:change', { path: '/settings' });
  assert.equal(closedCalled, 1, 'TA.ui.panel phải tự đóng khi emit route:change sang path khác');
});

test('mermaidStudio hành vi thật: bindEditable khoá double-delete & giữ nguyên Block 1', async () => {
  const listeners = new Map();
  const makeNode = (attrs = {}) => {
    const node = {
      tagName: 'DIV',
      dataset: { ...(attrs.dataset || {}) },
      style: {},
      className: '',
      disabled: false,
      open: true,
      isConnected: true,
      value: attrs.value || '',
      textContent: '',
      innerHTML: '',
      attributes: new Map(Object.entries(attrs.rawAttrs || {})),
      _listeners: new Map(),
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute(k, v) { this.attributes.set(k, String(v)); },
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      hasAttribute(k) { return this.attributes.has(k); },
      removeAttribute(k) { this.attributes.delete(k); },
      appendChild() {}, append() {}, remove() { this.isConnected = false; },
      focus() {}, close() { this.open = false; this.dispatch('close'); },
      showModal() { this.open = true; },
      contains(target) { return target === this || !!target?._inContainer; },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      addEventListener(ev, fn) {
        if (!this._listeners.has(ev)) this._listeners.set(ev, []);
        this._listeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        const arr = this._listeners.get(ev);
        if (arr) this._listeners.set(ev, arr.filter((x) => x !== fn));
      },
      dispatch(ev, e = {}) {
        for (const fn of [...(this._listeners.get(ev) || [])]) fn(e);
      },
    };
    return node;
  };
  const win = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '#/notes', protocol: 'file:', pathname: '/index.html', origin: 'null' },
  };
  const doc = {
    documentElement: makeNode(),
    body: makeNode(),
    head: makeNode(),
    createElement: () => makeNode(),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener(ev, fn) { listeners.set(ev, fn); },
    removeEventListener() {},
  };
  const ctx = vm.createContext({
    window: win, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    document: doc,
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/mermaid-studio.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = win.TA;

  // Test double-delete chỉ mở 1 confirm & chỉ xoá 1 block
  let md = [
    '```mermaid',
    '%% title: Block 0',
    'flowchart TD',
    '  A[1] --> B[2]',
    '```',
    '',
    '```mermaid',
    '%% title: Block 1',
    'flowchart TD',
    '  C[3] --> D[4]',
    '```',
  ].join('\n');
  let confirmCalls = 0;
  let resolveConfirm = null;
  TA.ui.confirm = () => {
    confirmCalls++;
    return new Promise((res) => { resolveConfirm = res; });
  };
  TA.ui.toast = () => {};

  const container = makeNode();
  const delBtn = makeNode({ dataset: { mmAction: 'delete', mmIdx: '0' } });
  delBtn._inContainer = true;
  delBtn.closest = () => delBtn;
  TA.mermaidStudio.bindEditable({
    container,
    getMarkdown: () => md,
    setMarkdown: (next) => { md = next; },
  });

  const evt = { target: delBtn, preventDefault() {}, stopPropagation() {} };
  container.dispatch('click', evt);
  container.dispatch('click', evt); // click lần 2 khi confirm đang mở
  assert.equal(confirmCalls, 1, 'Double-click Xoá chỉ được mở 1 hộp xác nhận');
  resolveConfirm(true);
  await new Promise((r) => setTimeout(r, 10));
  const left = TA.mermaidLite.listMarkdownBlocks(md);
  assert.equal(left.length, 1, 'Chỉ được xoá đúng 1 khối, phải còn lại Block 1');
  assert.equal(left[0].title, 'Block 1');
});
