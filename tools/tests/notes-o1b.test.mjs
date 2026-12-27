/**
 * O1b — TA.motion, Sổ Ghi chú & Nhật ký Viết (TA.notes), SQLite/backup/remote sync, bôi đen → Thẻ (TA.selCard).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as db from '../lib/db.mjs';

let skipSqlite = false;
try { await import('node:sqlite'); } catch { skipSqlite = 'Node không có node:sqlite'; }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
  'js/core/motion.js', 'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/dict.js', 'js/domain/sw.js', 'js/domain/principles.js',
];
const FEATURES = [
  'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/shared/selection-card.js',
  'js/features/dashboard.js', 'js/features/vocab.js', 'js/features/notes.js',
];

function mkClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...xs) => xs.forEach((x) => set.add(x)),
    remove: (...xs) => xs.forEach((x) => set.delete(x)),
    toggle: (x, force) => (force == null ? (set.has(x) ? set.delete(x) : set.add(x)) : (force ? set.add(x) : set.delete(x)), set.has(x)),
    contains: (x) => set.has(x),
    toArray: () => [...set],
  };
}

function mkEl(tag = 'div') {
  const listeners = new Map();
  const children = [];
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    className: '',
    hidden: false,
    disabled: false,
    value: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    attrs: {},
    style: { props: {}, setProperty(k, v) { this.props[k] = v; } },
    classList: mkClassList(),
    isConnected: true,
    children,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener(type, fn) { const arr = listeners.get(type) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
    dispatch(type, ev = {}) { for (const fn of listeners.get(type) || []) fn({ target: el, preventDefault() {}, ...ev }); },
    appendChild(c) { children.push(c); return c; },
    append(...xs) { children.push(...xs); },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim().toLowerCase());
      return parts.includes(el.tagName.toLowerCase()) ? el : null;
    },
    focus() {},
    click() { el.dispatch('click'); },
    remove() { el.isConnected = false; },
  };
  return el;
}

function load(extra = FEATURES, { reduced = false } = {}) {
  const docListeners = new Map();
  const window = {
    innerWidth: 1366,
    innerHeight: 768,
    addEventListener() {},
    removeEventListener() {},
    TA_CONTENT: null,
    matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reduced : false }),
  };
  const body = mkEl('body');
  const document = {
    documentElement: { setAttribute() {}, removeAttribute() {}, classList: mkClassList() },
    head: mkEl('head'),
    body,
    activeElement: body,
    createElement: (t) => mkEl(t),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { const arr = docListeners.get(t) || []; const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1); },
  };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    requestAnimationFrame: (fn) => fn(Date.now() + 500),
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document,
    getComputedStyle: () => ({}),
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return { TA: window.TA, document, docListeners, window };
}

test('TA.motion: tôn trọng prefers-reduced-motion và hỗ trợ pulse, stagger, countUp', () => {
  const off = load([], { reduced: true });
  assert.equal(off.TA.motion.reduced(), true);
  const w1 = mkEl('section');
  off.TA.motion.pulse(w1);
  assert.equal(w1.classList.contains('is-pop'), false);
  const rootOff = { querySelectorAll: () => [w1] };
  off.TA.motion.stagger(rootOff, '[data-widget]');
  assert.equal(w1.classList.contains('motion-in'), false);
  const numOff = mkEl('span');
  off.TA.motion.countUp(numOff, 42, { suffix: ' từ' });
  assert.equal(numOff.textContent, '42 từ');

  const on = load([], { reduced: false });
  assert.equal(on.TA.motion.reduced(), false);
  const items = [mkEl('div'), mkEl('div'), mkEl('div')];
  on.TA.motion.stagger({ querySelectorAll: () => items }, '[data-widget]', { step: 20, cap: 2 });
  assert.equal(items[0].classList.contains('motion-in'), true);
  assert.equal(items[0].style.props['--stagger'], '0ms');
  assert.equal(items[1].style.props['--stagger'], '20ms');
  assert.equal(items[2].classList.contains('motion-in'), false);

  const chip = mkEl('button');
  on.TA.motion.pulse(chip, 'is-pop', 100);
  assert.equal(chip.classList.contains('is-pop'), true);
  const numOn = mkEl('span');
  on.TA.motion.countUp(numOn, 15, { suffix: ' câu', duration: 100 });
  assert.equal(numOn.textContent, '15 câu');
});

test('TA.notes domain: prompt ngày, từ gợi ý FSRS, đếm từ dùng (cả chia đuôi), làm sạch bôi đen, CRUD & tìm không dấu', () => {
  const { TA } = load([]);
  assert.ok(TA.notes.PROMPTS.length >= 10);
  const p0 = TA.notes.dailyPrompt('2026-10-12', 0);
  const p1 = TA.notes.dailyPrompt('2026-10-12', 1);
  assert.equal(TA.notes.dailyPrompt('2026-10-12', 0).id, p0.id);
  assert.notEqual(p0.id, p1.id);
  assert.equal(TA.notes.dailyPrompt('2026-10-12', -TA.notes.PROMPTS.length).id, p0.id);

  assert.equal(TA.notes.wordCount('  We scheduled the meeting today.  '), 5);
  assert.equal(TA.notes.wordCount('   '), 0);
  assert.deepEqual(clone(TA.notes.cleanTags(' #Email, Part5; email ; ; Grammar ')), ['email', 'part5', 'grammar']);

  // Làm sạch chữ bôi đen & trích câu ví dụ
  assert.equal(TA.notes.cleanSelection('  “negotiation,” '), 'negotiation');
  assert.equal(TA.notes.cleanSelection('follow-up plan'), 'follow-up plan');
  assert.equal(TA.notes.cleanSelection('từ tiếng Việt'), '');
  assert.equal(TA.notes.cleanSelection('12345'), '');
  assert.equal(TA.notes.cleanSelection('one two three four five'), '');
  assert.equal(
    TA.notes.extractSentence('First sentence here. We confirmed the schedule yesterday! Thanks.', 'schedule'),
    'We confirmed the schedule yesterday!'
  );
  assert.equal(TA.notes.extractSentence('schedule', 'schedule'), '');

  // Chia đuôi cơ bản & không dính từ con
  assert.deepEqual(
    clone(TA.notes.matchUsedWords(
      'We applied early, updated the schedule, and are reviewing planets today.',
      ['apply', 'schedule', 'review', 'plan', 'in advance']
    )),
    ['apply', 'schedule', 'review']
  );

  // Gợi ý từ FSRS: ưu tiên từ đang nhớ / nhiều lỗi hơn từ mới và từ đã vững, bỏ qua suspended & exclude
  const s = TA.store.defaults();
  const cLearn = TA.vocab.add(s, { word: 'negotiate', meaning: 'đàm phán', date: '2026-10-01' });
  cLearn.srs.reps = 3; cLearn.srs.interval = 6; cLearn.srs.lapses = 2; cLearn.srs.due = '2026-10-10';
  TA.vocab.add(s, { word: 'postpone', meaning: 'hoãn', date: '2026-10-11' });
  const cMature = TA.vocab.add(s, { word: 'approve', meaning: 'phê duyệt', date: '2026-09-01' });
  cMature.srs.reps = 8; cMature.srs.interval = 35; cMature.srs.due = '2026-11-10';
  const cSusp = TA.vocab.add(s, { word: 'ignore', meaning: 'bỏ qua', date: '2026-10-12' });
  cSusp.suspended = true;

  const sug = TA.notes.suggestWords(s, { today: '2026-10-12', limit: 5 });
  assert.deepEqual(clone(sug.map((x) => x.word)), ['negotiate', 'postpone', 'approve']);
  assert.deepEqual(clone(TA.notes.suggestWords(s, { today: '2026-10-12', limit: 2, exclude: ['negotiate'] }).map((x) => x.word)), ['postpone', 'approve']);

  // CRUD, pinned sorting & không dấu search
  const n1 = TA.notes.add(s, {
    kind: 'journal', date: '2026-10-12', title: 'Nhật ký họp nhóm',
    tags: 'meeting, part5', targetWords: ['negotiate', 'postpone'],
    body: 'Today we negotiated the new timeline for the project clearly and carefully.',
  });
  assert.equal(n1.kind, 'journal');
  assert.deepEqual(clone(n1.usedWords), ['negotiate']);
  assert.ok(n1.wordCount >= 12);

  const n2 = TA.notes.add(s, { kind: 'note', date: '2026-10-10', title: 'Mẹo ngữ pháp', body: 'Although + clause; Despite + noun', pinned: true });
  assert.equal(TA.notes.sorted(s)[0].id, n2.id); // pinned luôn lên đầu
  TA.notes.update(s, n1.id, { body: 'We are postponing nothing and we negotiated clearly.' });
  assert.deepEqual(clone(TA.notes.get(s, n1.id).usedWords), ['negotiate', 'postpone']);
  assert.equal(TA.notes.search(TA.notes.sorted(s), 'nhat ky nhom').length, 1);
  assert.equal(TA.notes.remove(s, n2.id).id, n2.id);
  assert.equal(s.notes.length, 1);
});

test('TA.stats, store, remote tracker & backup: notes tích hợp nhịp ngày, 4 mạch Nation, sync & backup', async () => {
  const { TA } = load([]);
  assert.equal(TA.store.SCHEMA, 4);
  const today = '2026-10-12';
  const s = TA.store.defaults();
  assert.deepEqual(clone(s.notes), []);

  // Ghi chú + nhật ký dài >= 20 từ tính vào activityByDay, todayProgress và fourStrands (output / language)
  TA.notes.add(s, { kind: 'note', date: today, title: 'Note A', body: 'Although it rained, they went.' });
  TA.notes.add(s, {
    kind: 'journal', date: today, title: 'Daily Journal',
    targetWords: ['schedule', 'confirm'],
    body: 'I confirmed our revised schedule early this morning so every colleague in the department could prepare all slides before lunch.',
  });

  const act = TA.stats.activityByDay(s);
  assert.equal(act[today], 5); // journal (+3) + note (+2)
  const prog = TA.stats.todayProgress(s, today);
  assert.equal(prog.notes, 2);
  assert.equal(prog.hitMin, true);

  const fsRes = TA.stats.fourStrands(s, { days: 14, today });
  const out = fsRes.strands.find((x) => x.id === 'output');
  const lang = fsRes.strands.find((x) => x.id === 'language');
  assert.ok(out.units >= 3);
  assert.ok(lang.units >= 1);

  // Remote tracker: phát ops put/del cho notes
  const tr = TA.remote.makeTracker();
  const sTr = TA.store.defaults();
  const p = tr.root(sTr);
  const added = TA.notes.add(p, { kind: 'journal', date: today, title: 'Sync test', body: 'Hello world.' });
  const putOps = clone(tr.flush(sTr)).filter((o) => o.coll === 'notes');
  assert.deepEqual(putOps.map((o) => [o.op, o.id]), [['put', added.id]]);
  TA.notes.remove(p, added.id);
  const delOps = clone(tr.flush(sTr)).filter((o) => o.coll === 'notes');
  assert.deepEqual(delOps.map((o) => [o.op, o.id]), [['del', added.id]]);

  // Backup parse & restore: có notes và bản sao lưu cũ không có notes
  TA.storage.main = { name: 'test', key: 'test', load: async () => clone(s), save: async () => {} };
  TA.storage.files = { all: async () => [], restore: async () => {} };
  await TA.store.init();
  TA.util.readFileAsText = async (o) => JSON.stringify(o);
  const withNotes = await TA.backup.parse({ app: 'nhip-toeic', schema: 4, data: clone(s) });
  assert.equal(withNotes.summary.notes, 2);
  await TA.backup.restore(withNotes);
  assert.equal(TA.store.get().notes.length, 2);

  const legacyRaw = clone(s);
  delete legacyRaw.notes;
  const legacy = await TA.backup.parse({ app: 'nhip-toeic', schema: 4, data: legacyRaw });
  assert.equal(legacy.summary.notes, 0);
  await TA.backup.restore(legacy);
  assert.deepEqual(clone(TA.store.get().notes), []);
});

test('SQLite db.mjs & remote.js: lưu/xoá bảng notes, tương thích CSDL/sao lưu cũ chưa có notes', { skip: skipSqlite }, async () => {
  const { TA } = load([]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-o1b-'));
  let h = null;
  try {
    const dbPath = path.join(dir, 'nhip.db');
    h = await db.openDb(dbPath);
    const s = TA.store.defaults();
    const note = TA.notes.add(s, { kind: 'journal', date: '2026-10-12', title: 'First Entry', body: 'I reviewed ten words today.' });
    db.importState(h, clone(s));

    let got = JSON.parse(db.assembleState(h).body);
    assert.equal(got.notes.length, 1);
    assert.equal(got.notes[0].id, note.id);

    const n2 = { id: 'nt_test2', kind: 'note', date: '2026-10-13', title: 'Part 5 tip', body: 'Because of + N', tags: ['p5'] };
    db.applyOps(h, [{ op: 'put', coll: 'notes', id: n2.id, value: n2 }]);
    got = JSON.parse(db.assembleState(h).body);
    assert.equal(got.notes.length, 2);

    db.applyOps(h, [{ op: 'del', coll: 'notes', id: note.id }]);
    got = JSON.parse(db.assembleState(h).body);
    assert.equal(got.notes.length, 1);
    assert.equal(got.notes[0].id, n2.id);

    // Import dữ liệu cũ không có khoá `notes` → vẫn sạch []
    const legacy = clone(TA.store.defaults());
    delete legacy.notes;
    db.importState(h, legacy);
    assert.deepEqual(JSON.parse(db.assembleState(h).body).notes, []);
  } finally {
    try { h?.db?.close(); } catch { /* đã đóng */ }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('TA.selCard.placePill: giữ trong khung nhìn và không bao giờ đè biểu tượng MW (.mw-sel)', () => {
  const { TA } = load(['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/shared/selection-card.js']);
  const cases = [
    { rect: { left: 400, right: 520, top: 200, bottom: 222 }, touch: false, vw: 1366, vh: 768 },
    { rect: { left: 1290, right: 1358, top: 200, bottom: 222 }, touch: false, vw: 1366, vh: 768 },
    { rect: { left: 5, right: 40, top: 730, bottom: 752 }, touch: false, vw: 1366, vh: 768 },
    { rect: { left: 100, right: 220, top: 300, bottom: 324 }, touch: true, vw: 375, vh: 812 },
  ];
  for (const c of cases) {
    const pillW = c.touch ? 80 : 68;
    const pillH = c.touch ? 44 : 32;
    const mwSize = c.touch ? 44 : 32;
    const gap = c.touch ? 30 : 6;
    const pos = TA.selCard.placePill(c.rect, true, pillW, pillH, c.vw, c.vh, c.touch);
    assert.ok(pos.x >= 8 && pos.x + pillW <= c.vw - 8, `x trong khung nhìn: ${JSON.stringify(pos)}`);
    assert.ok(pos.y >= 8 && pos.y + pillH <= c.vh - 8, `y trong khung nhìn: ${JSON.stringify(pos)}`);

    const mwX = Math.round(TA.util.clamp(c.rect.right - mwSize / 2, 8, Math.max(8, c.vw - mwSize - 8)));
    let mwY = c.rect.bottom + gap;
    if (mwY + mwSize > c.vh - 8) mwY = c.rect.top - mwSize - gap;
    mwY = Math.round(TA.util.clamp(mwY, 8, Math.max(8, c.vh - mwSize - 8)));
    const overlapX = pos.x < mwX + mwSize && pos.x + pillW > mwX;
    const overlapY = pos.y < mwY + mwSize && pos.y + pillH > mwY;
    assert.equal(overlapX && overlapY, false, 'Nút "+ Thẻ" không đè lên .mw-sel');
  }
});

test('Giao diện Sổ ghi chú & Nhật ký (#/notes): liên kết điều hướng, chip từ FSRS live, Ctrl+S & guard rời trang', () => {
  const { TA, document, docListeners } = load();
  const html = read('index.html');
  assert.match(html, /id="menu-add"[\s\S]*data-cmd="new-journal"[\s\S]*data-cmd="new-note"/);
  // v8-5: Ghi chú nằm trong nhóm Kho của thanh điều hướng (không còn menu ⋯)
  assert.equal(TA.registry.pages().find((p) => p.id === 'notes').nav.section, 'kho');

  const s = TA.store.defaults();
  TA.vocab.add(s, { word: 'negotiate', meaning: 'đàm phán', date: TA.util.todayISO() });
  TA.vocab.add(s, { word: 'budget', meaning: 'ngân sách', date: TA.util.todayISO() });
  TA.sessions.push ? null : s.sessions.push({
    id: 'ss_1', date: TA.util.todayISO(), title: 'Part 5', part: 5, status: 'done',
    notes: { cues: 'Clause vs Phrase', main: 'Although vs Despite', summary: 'Check verb' },
  });


  const notesPage = TA.registry.pages().find((p) => p.id === 'notes');
  // Mục Ghi chép hợp nhất ghi chú Cornell từ buổi học
  const indexHtml = String(notesPage.render({ state: s, query: {} }));
  assert.match(indexHtml, /Part 5/);
  assert.match(indexHtml, /session\/ss_1\?tab=notes/);
  // Trang Ghi chép (soạn nhật ký mới) giữ chip từ FSRS & nút tạo thẻ nhanh
  const notesHtml = String(notesPage.render({ state: s, query: { new: 'journal' } }));
  assert.match(notesHtml, /data-note-target="negotiate"/);
  assert.match(notesHtml, /data-note-to-card/);

  // Mô phỏng mount + live FSRS + guard + Ctrl+S
  TA.store.get = () => s;
  TA.store.update = (fn) => fn(s);
  TA.ui.toast = () => {};

  const chipNeg = mkEl('button'); chipNeg.dataset.noteTarget = 'negotiate';
  const chipBud = mkEl('button'); chipBud.dataset.noteTarget = 'budget';
  const bodyEl = mkEl('textarea');
  const titleEl = mkEl('input');
  const dateEl = mkEl('input'); dateEl.value = '2026-10-12';
  const tagsEl = mkEl('input');
  const promptEl = mkEl('input'); promptEl.value = 'Prompt test';
  const wcEl = mkEl('span');
  const hitEl = mkEl('span');
  const previewEl = mkEl('div');
  const form = mkEl('form');
  form.id = 'note-form';
  form.dataset = { noteId: '', noteKind: 'journal' };
  form.elements = { body: bodyEl, title: titleEl, date: dateEl, tags: tagsEl, prompt: promptEl };
  form.querySelector = (sel) => ({ '[data-note-preview]': previewEl, '[data-note-wc]': wcEl, '[data-note-hit-count]': hitEl }[sel] || null);
  form.querySelectorAll = (sel) => (sel === '[data-note-target]' ? [chipNeg, chipBud] : []);

  const root = mkEl('div');
  root.querySelector = (sel) => (sel === '#note-form' ? form : null);
  root.querySelectorAll = (sel) => (sel === '[data-note-target]' ? [chipNeg, chipBud] : []);

  let guardFn = () => false;
  const cleanups = [];
  let navQuery = null;
  notesPage.mount(root, {
    state: s,
    query: { new: 'journal' },
    guard(fn) { guardFn = fn; },
    cleanup(fn) { cleanups.push(fn); },
    on() {},
    setQuery(q) { navQuery = q; },
  });

  bodyEl.value = 'We negotiated the budget carefully yesterday.';
  form.dispatch('input', { target: bodyEl });
  assert.equal(wcEl.textContent, '6 từ');
  assert.equal(hitEl.textContent, '(Đã dùng 2/2)');
  assert.equal(chipNeg.classList.contains('is-used'), true);
  assert.equal(chipBud.classList.contains('is-used'), true);
  assert.ok(guardFn(), 'Có thay đổi chưa lưu thì guard cảnh báo');

  // Ctrl+S lưu & tắt guard
  for (const fn of docListeners.get('keydown') || []) {
    fn({ ctrlKey: true, key: 's', preventDefault() {} });
  }
  assert.equal(guardFn(), false, 'Sau Ctrl+S phải tắt guard');
  assert.equal(s.notes.length, 1);
  assert.deepEqual(clone(s.notes[0].usedWords), ['negotiate', 'budget']);
  assert.equal(navQuery.id, s.notes[0].id);

  for (const fn of cleanups) fn();
  assert.equal((docListeners.get('keydown') || []).length, 0);
});

test('Ghi chép: "Thoát Nhịp" (exit:flush) gặp xung đột thì lưu thẳng thành bản riêng, không mở hộp hỏi mà không ai bấm được', () => {
  const src = read('js/features/notes.js');
  assert.match(src, /exit:flush', \(\) => \{ if \(dirty\) save\(\{ silent: true \}\)/, 'móc thoát gọi save không hỏi');
  const conflict = src.slice(src.indexOf('contentOf(curNote) !== base'));
  assert.ok(conflict.indexOf('if (silent)') > -1 && conflict.indexOf('if (silent)') < conflict.indexOf('TA.ui.confirm'), 'silent rẽ nhánh trước hộp hỏi');
});
