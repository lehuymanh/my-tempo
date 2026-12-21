/**
 * Test đỏ (Nhịp 1) — Hợp đồng 1 (v2.7.1): Mục Ghi chép & Trang Ghi chép kiểu Notion,
 * lọc Part/Topic/tìm không dấu/sắp xếp, checklist tương tác và xem trước Markdown ở buổi học.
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
const FEATURES = [
  'js/features/shared/views.js', 'js/features/shared/forms.js',
  'js/features/notes.js', 'js/features/session/notes.js',
];

function load(extra = FEATURES) {
  const el = () => ({
    className: '', style: {}, dataset: {}, value: '', textContent: '', innerHTML: '', hidden: false,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, removeAttribute() {}, appendChild() {}, append() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, focus() {}, remove() {},
  });
  const window = {
    addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    location: { hash: '#/notes', protocol: 'file:', pathname: '/nhip/index.html', origin: 'null' },
  };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set,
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
  return window.TA;
}

test('TA.notes v2.7.1: SCHEMA giữ 4, xuất PART_OPTIONS, TOPIC_SUGGESTIONS, cleanParts, inferParts, collectTopics', () => {
  const TA = load([]);
  assert.equal(TA.store.SCHEMA, 4, 'Không được tăng SCHEMA khỏi 4');

  const N = TA.notes;
  for (const name of [
    'PART_OPTIONS', 'TOPIC_SUGGESTIONS', 'cleanParts', 'inferParts', 'collectTopics',
    'checklistStats', 'toggleChecklistLine', 'unifiedEntries', 'filterNotes', 'sortNotes',
  ]) {
    assert.ok(N[name] !== undefined, `Thiếu TA.notes.${name}`);
  }

  assert.ok(Array.isArray(N.PART_OPTIONS) && N.PART_OPTIONS.length >= 8, 'PART_OPTIONS phải có đủ Part 1–7 và S&W');
  const validIds = new Set(N.PART_OPTIONS.map((p) => (typeof p === 'string' ? p : p.id)));
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'sw']) {
    assert.ok(validIds.has(id), `PART_OPTIONS thiếu "${id}"`);
  }
  assert.ok(Array.isArray(N.TOPIC_SUGGESTIONS) && N.TOPIC_SUGGESTIONS.length > 0, 'TOPIC_SUGGESTIONS không được rỗng');

  const cleaned = clone(N.cleanParts(['p5', 'part 1', 'Part 7', 'bad', 'p5']));
  assert.deepEqual([...cleaned].sort(), ['p1', 'p5', 'p7']);
  assert.equal(cleaned.includes('bad'), false, 'cleanParts phải loại id rác');
  for (const p of cleaned) assert.ok(validIds.has(p), `cleanParts trả id không thuộc PART_OPTIONS: ${p}`);

  assert.ok(N.inferParts({ title: 'Mẹo Part 5 từ loại', body: '', tags: [] }).includes('p5'));
  assert.ok(N.inferParts({ title: 'Nghe P2 câu hỏi Why', body: '', tags: [] }).includes('p2'));
  assert.ok(N.inferParts({ title: 'Luyện Speaking', body: 'Q8 opinion', tags: [] }).includes('sw'));
  assert.ok(N.inferParts({ title: 'Email Writing', body: '', tags: [] }).includes('sw'));
  assert.ok(N.inferParts({ parts: ['p6'], title: '', body: '', tags: [] }).includes('p6'));

  // Lưu note.parts & note.topic qua add()/update() không đổi SCHEMA
  const s = TA.store.defaults();
  const rec = N.add(s, { title: 'Chủ đề thì', body: 'Present simple', parts: ['Part 5', 'p5', 'bad'], topic: 'Ngữ pháp' });
  assert.deepEqual(clone(rec.parts), ['p5']);
  assert.equal(rec.topic, 'Ngữ pháp');
  N.update(s, rec.id, { parts: ['p6', 'part 7'], topic: 'Đọc hiểu' });
  assert.deepEqual([...rec.parts].sort(), ['p6', 'p7']);
  assert.equal(rec.topic, 'Đọc hiểu');
  assert.equal(TA.store.SCHEMA, 4);

  const topics = N.collectTopics([
    { topic: 'Ngữ pháp', tags: ['p5'] },
    { topic: 'Ngữ pháp', tags: ['Email công sở'] },
    { topic: 'Từ vựng', tags: [] },
  ]);
  assert.ok(Array.isArray(topics));
  assert.equal(new Set(topics).size, topics.length, 'collectTopics không được trùng lặp');
  assert.ok(topics.includes('Ngữ pháp') && topics.includes('Từ vựng'));
});

test('TA.notes checklistStats & toggleChecklistLine bỏ qua code fence và giữ nguyên phần còn lại', () => {
  const { notes: N } = load([]);
  assert.equal(typeof N.checklistStats, 'function', 'Thiếu TA.notes.checklistStats');
  assert.equal(typeof N.toggleChecklistLine, 'function', 'Thiếu TA.notes.toggleChecklistLine');
  const body = [
    '# Kế hoạch tuần',
    '- [ ] Ôn Part 5',
    '```md',
    '- [ ] Không tính trong code fence',
    '- [x] Cũng không tính',
    '```',
    '- [x] Nghe Part 2',
    '- [ ] Đọc Part 7',
  ].join('\n');

  assert.deepEqual(clone(N.checklistStats(body)), { done: 1, total: 3 });

  const toggled0 = N.toggleChecklistLine(body, 0);
  assert.match(toggled0, /^- \[x\] Ôn Part 5$/m);
  assert.match(toggled0, /^- \[ \] Không tính trong code fence$/m, 'Không được đụng checkbox trong code fence');
  assert.deepEqual(clone(N.checklistStats(toggled0)), { done: 2, total: 3 });

  const toggled1 = N.toggleChecklistLine(toggled0, 1);
  assert.match(toggled1, /^- \[ \] Nghe Part 2$/m, 'Chỉ mục 1 phải trỏ đúng dòng ngoài code fence');
  assert.match(toggled1, /^- \[x\] Cũng không tính$/m, 'Code fence phải giữ nguyên');
  assert.deepEqual(clone(N.checklistStats(toggled1)), { done: 1, total: 3 });

  const reverted = N.toggleChecklistLine(toggled1, 0);
  assert.match(reverted, /^- \[ \] Ôn Part 5$/m);
});

test('TA.notes unifiedEntries, filterNotes & sortNotes hợp nhất Cornell buổi học, lọc không dấu và sắp xếp', () => {
  const TA = load([]);
  const N = TA.notes;
  assert.equal(typeof N.unifiedEntries, 'function', 'Thiếu TA.notes.unifiedEntries');
  assert.equal(typeof N.filterNotes, 'function', 'Thiếu TA.notes.filterNotes');
  assert.equal(typeof N.sortNotes, 'function', 'Thiếu TA.notes.sortNotes');
  const s = TA.store.defaults();
  const n1 = N.add(s, {
    kind: 'note', date: '2026-10-10', title: 'Cấu trúc bị động',
    body: '- [ ] Làm 10 câu\n- [x] Chép công thức',
    parts: ['p5'], topic: 'Ngữ pháp', pinned: false,
  });
  const n2 = N.add(s, {
    kind: 'journal', date: '2026-10-12', title: 'Daily meeting recap',
    body: 'Today we discussed the quarterly budget.',
    parts: ['sw'], topic: 'Công sở', pinned: true,
  });
  const n3 = N.add(s, {
    kind: 'note', date: '2026-10-11', title: 'Từ vựng hợp đồng',
    body: 'negotiate, amend, clause',
    tags: ['từ vựng'], parts: ['p7'], topic: 'Từ vựng', pinned: false,
  });
  n1.updatedAt = '2026-10-10T08:00:00.000Z';
  n2.updatedAt = '2026-10-12T08:00:00.000Z';
  n3.updatedAt = '2026-10-13T08:00:00.000Z';

  s.sessions.push({
    id: 'ss_cornell', date: '2026-10-14', title: 'Buổi Part 2', part: 2, status: 'done',
    notes: { cues: 'Why questions?', main: 'Listen for because/to', summary: 'Tránh lặp từ' },
  });
  s.sessions.push({
    id: 'ss_empty', date: '2026-10-15', title: 'Buổi trống', part: 1, status: 'todo',
    notes: { cues: '   ', main: '', summary: '' },
  });

  const entries = N.unifiedEntries(s);
  assert.equal(entries.length, 4, 'Phải gộp 3 note + 1 buổi có Cornell (bỏ buổi trống)');
  const cEntry = entries.find((e) => e.source === 'session' || e.sessionId === 'ss_cornell');
  assert.ok(cEntry, 'Thiếu entry ghi chú Cornell từ buổi học');
  for (const field of ['source', 'date', 'title', 'parts', 'topic', 'kind', 'pinned', 'checklist']) {
    assert.ok(field in cEntry, `unifiedEntries thiếu trường "${field}"`);
  }
  assert.deepEqual(clone(entries.find((e) => e.id === n1.id).checklist), { done: 1, total: 2 });

  // filterNotes
  assert.equal(N.filterNotes(entries, { tab: 'journal' }).length, 1);
  assert.equal(N.filterNotes(entries, { tab: 'vocab' }).length, 1);
  assert.equal(N.filterNotes(entries, { tab: 'pinned' }).length, 1);
  assert.equal(N.filterNotes(entries, { tab: 'lesson' }).every((e) => e.kind !== 'journal'), true);
  assert.equal(N.filterNotes(entries, { part: 'p5' }).map((e) => e.id)[0], n1.id);
  assert.equal(N.filterNotes(entries, { topic: 'Công sở' }).map((e) => e.id)[0], n2.id);
  assert.equal(N.filterNotes(entries, { q: 'cau truc bi dong' }).map((e) => e.id)[0], n1.id);
  assert.equal(N.filterNotes(entries, { q: 'tranh lap tu' }).length, 1, 'Tìm không dấu phải khớp Cornell');

  // sortNotes
  const byDateDesc = N.sortNotes(entries, 'date-desc');
  assert.equal(byDateDesc[0].pinned, true, 'date-desc phải ưu tiên mục đã ghim lên đầu');
  const byDateAsc = N.sortNotes(entries, 'date-asc');
  assert.equal(byDateAsc[0].pinned, true, 'date-asc mặc định ưu tiên mục đã ghim lên đầu');
  const unpinnedAsc = N.sortNotes(entries.filter((e) => !e.pinned), 'date-asc');
  assert.equal(unpinnedAsc[0].date, '2026-10-10');
  const byUpdated = N.sortNotes(entries.filter((e) => e.source !== 'session'), 'updated-desc');
  assert.equal(byUpdated[0].id, n3.id);
  const byTitle = N.sortNotes(entries.filter((e) => !e.pinned), 'title-asc');
  assert.ok(String(byTitle[0].title).localeCompare(String(byTitle[byTitle.length - 1].title), 'vi') <= 0);
});

test('markdown.js: checkbox tương tác có data-check-idx tăng dần (bỏ code fence) và data-check-toggle', () => {
  const TA = load([]);
  const src = [
    '- [ ] Mục đầu',
    '```',
    '- [ ] Trong code fence',
    '```',
    '- [x] Mục hai',
  ].join('\n');
  const out = String(TA.markdown.render(src, { interactive: true }));
  assert.match(out, /data-check-toggle/, 'Checkbox tương tác phải có data-check-toggle');
  assert.match(out, /data-check-idx="0"/);
  assert.match(out, /data-check-idx="1"/);
  assert.doesNotMatch(out, /data-check-idx="2"/, 'Code fence không được tính vào chỉ số checkbox');
  const inputs = [...out.matchAll(/<input\b[^>]*type="checkbox"[^>]*>/g)].map((m) => m[0]);
  assert.equal(inputs.length, 2);
  for (const inp of inputs) {
    assert.doesNotMatch(inp, /\bdisabled\b/, `Checkbox tương tác không được disabled: ${inp}`);
  }
});

test('js/features/notes.js: nav Ghi chép, 2 màn Mục Ghi chép & Trang Ghi chép, keepDom guard', () => {
  const TA = load();
  const page = TA.registry.pages().find((p) => p.id === 'notes');
  assert.equal(page.nav.label, 'Ghi chép', 'Nhãn điều hướng trang notes phải là "Ghi chép"');
  assert.equal(page.title, 'Ghi chép', 'Tiêu đề trang notes phải là "Ghi chép"');

  const s = TA.store.defaults();
  const n = TA.notes.add(s, {
    kind: 'note', date: '2026-10-12', title: 'Checklist Part 5',
    body: '- [ ] Ôn liên từ\n- [x] Làm đề ngắn',
    parts: ['p5'], topic: 'Ngữ pháp', paper: 'cornell',
  });

  // Màn 1: Mục Ghi chép (không có id/new)
  const indexHtml = String(page.render({ state: s, query: {} }));
  assert.match(indexHtml, /Checklist Part 5/);
  assert.match(indexHtml, /Part\s*5|p5/i, 'Mục Ghi chép phải có bộ lọc Part');
  assert.match(indexHtml, /Ngữ pháp/, 'Mục Ghi chép phải có chủ đề/bộ lọc Topic');
  assert.match(indexHtml, /data-filter="all"/);
  assert.match(indexHtml, /data-filter="journal"/);
  assert.match(indexHtml, /data-sort|sort/i, 'Mục Ghi chép phải có sắp xếp');
  assert.match(indexHtml, /notes-search/, 'Mục Ghi chép phải có ô tìm kiếm');

  // Màn 2: Trang Ghi chép (mở chi tiết 1 trang)
  const detailHtml = String(page.render({ state: s, query: { id: n.id } }));
  assert.match(detailHtml, /←\s*Mục Ghi chép|Mục Ghi chép/, 'Trang Ghi chép phải có nút ← Mục Ghi chép');
  assert.match(detailHtml, /<details[^>]*class="[^"]*note-paper-menu[^"]*"/, 'Chọn giấy phải nằm trong <details class="note-paper-menu">');
  for (const p of ['lined', 'dot', 'cornell', 'plain']) {
    assert.match(detailHtml, new RegExp(`data-set-paper="${p}"`), `Menu giấy thiếu kiểu ${p}`);
  }
  assert.match(detailHtml, /<textarea[^>]*name="title"/, 'Tiêu đề phải là <textarea> tự co giãn');
  assert.match(detailHtml, /data-check-toggle/, 'Mặc định mở ở chế độ Đọc có checklist bấm được');
  assert.match(detailHtml, /data-check-idx="0"/);
  assert.match(detailHtml, /data-view-mode="write"/, 'Phải có nút chuyển sang Viết/Sửa');

  const src = read('js/features/notes.js');
  assert.match(src, /keepDom\s*:\s*true/, 'Phải giữ keepDom: true guard chống mất chữ khi đang soạn');
});

test('js/features/session/notes.js: có nút Xem trước (data-preview) render Markdown (nhip-file:// & Mermaid)', () => {
  const TA = load();
  const sec = TA.registry.sessionSections().find((x) => x.id === 'notes');
  assert.ok(sec, 'Thiếu tab notes trong buổi học');
  const s = {
    id: 'ss_prev', date: '2026-10-12', title: 'Part 5', part: 5, status: 'todo',
    notes: {
      cues: 'Câu hỏi?',
      main: '![slide](nhip-file://img_01.webp)\n\n```mermaid\nflowchart LR\n  A[Đọc] --> B[Chọn]\n```',
      summary: 'Nhớ từ loại',
    },
  };
  TA.store.get = () => ({ sessions: [s], vocab: [], exercises: [], dictations: [], notes: [] });
  const out = String(sec.render({ session: s, query: {}, today: '2026-10-12' }));
  assert.match(out, /data-preview/, 'Tab ghi chú buổi học phải có nút Xem trước (data-preview)');
  assert.match(out, /Xem trước/);

  const previewHtml = String(sec.render({ session: s, query: { preview: '1' }, today: '2026-10-12' }));
  assert.match(previewHtml, /data-file="img_01\.webp"/, 'Chế độ xem trước phải render ảnh nhip-file://');
  assert.match(previewHtml, /class="md-mermaid"/, 'Chế độ xem trước phải render sơ đồ Mermaid');
});

test('CSS giấy vở & Cornell chính xác toán học và không lặp icon lịch ở .note-props__date', () => {
  const css = read('css/pages.css');
  const notePageRule = css.match(/\.note-page\s*\{[^}]*\}/);
  assert.ok(notePageRule, 'Phải có quy tắc .note-page');
  assert.doesNotMatch(notePageRule[0], /background-image\s*:/, '.note-page không được đặt background-image');
  assert.doesNotMatch(notePageRule[0], /26%/, '.note-page không được dùng vạch cứng 26%');
  assert.doesNotMatch(css, /\.note-page\[data-paper="lined"\]\s*\{[^}]*background-image\s*:/, '.note-page[data-paper="lined"] không đặt background-image trên chính .note-page');
  assert.doesNotMatch(css, /\.note-page\[data-paper="cornell"\]\s*\{[^}]*(?:background-image\s*:|26%)/, '.note-page[data-paper="cornell"] không đặt background-image hoặc vạch 26% trên chính .note-page');

  for (const sel of [
    /\.note-page\[data-paper="lined"\]\s+\.note-body\s*\{([^}]*)\}/,
    /\.note-page\[data-paper="cornell"\]\s+\.note-body\s*\{([^}]*)\}/,
    /\.cornell--paper\s+\.writing\s*\{([^}]*)\}/,
  ]) {
    const m = css.match(sel);
    assert.ok(m, `Thiếu quy tắc CSS khớp ${sel}`);
    assert.match(m[1], /background-attachment\s*:\s*local/, `${sel} thiếu background-attachment: local`);
    assert.match(m[1], /background-origin\s*:\s*content-box/, `${sel} thiếu background-origin: content-box`);
    assert.match(m[1], /padding\s*:\s*0\b/, `${sel} thiếu padding-top: 0`);
  }

  const notesJs = read('js/features/notes.js');
  const dateBlock = notesJs.match(/note-props__date"[\s\S]{0,240}/);
  assert.ok(dateBlock, 'Thiếu khối .note-props__date trong js/features/notes.js');
  assert.doesNotMatch(dateBlock[0], /TA\.icon\(['"]calendar['"]/, '.note-props__date không được chèn icon calendar thừa cạnh <input type="date">');
});
