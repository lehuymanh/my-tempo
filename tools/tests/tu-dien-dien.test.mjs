/**
 * Bộ máy từ điển chung (js/features/shared/dict-engine.js): planFill 5 luật, fillMode, Hoàn tác BB-4, một chạm,
 * ngân sách thẻ nghĩa, dán câu, thẻ Merriam-Webster chỉ xem. Chạy trong vm, không cần trình duyệt hay mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const settle = () => new Promise((r) => setImmediate(r));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dict.js', 'js/domain/dict-rank.js',
  'js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js',
  'js/features/shared/dict-engine.js', 'js/features/shared/forms.js', 'js/features/shared/lookup-card.js',
];

function load({ window: more = {}, globals = {} } = {}) {
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null, ...more };
  const ctx = vm.createContext({
    window, ...globals, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
  });
  for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => { fn(st); };
  const rec = { panels: [], toasts: [], asked: [], answer: true };
  TA.ui = {
    canSpeak: () => false,
    panel: (o) => rec.panels.push(o),
    toast: (message, opts) => rec.toasts.push({ message, opts }),
    confirm: async (o) => { rec.asked.push(o); return rec.answer; },
  };
  return { TA, st, rec, E: TA.dictEngine };
}

const sense = (over) => ({ pos: 'n', en: '', enSource: '', vi: '', viSource: '', labels: [], example: null, ...over });
const viewOf = (senses, over = {}) => ({
  word: 'charge', lemma: 'charge', tabs: [], level: {}, pron: { byPos: {} }, senses, looseVi: [], extra: {}, status: { online: 'full', missing: [] }, also: [], ...over,
});

/** Phần tử giả đủ cho hộp Thêm/Sửa: mỗi bộ chọn một phần tử, giữ trình nghe để bắn lại. */
class El {
  constructor() { Object.assign(this, { value: '', hidden: false, textContent: '', innerHTML: '', isConnected: true, on: {}, kids: {}, dataset: {} }); }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  removeEventListener() {}
  async fire(ev, e = {}) { for (const fn of this.on[ev] || []) await fn({ target: this, preventDefault() {}, ...e }); }
  querySelector(sel) { return (sel === '[data-detail-box]' && !this.editing) || sel === '[data-find-ipa]' ? null : (this.kids[sel] ||= new El()); }
  querySelectorAll() { return []; }
  focus() {}
  closest() { return null; }
}

const FIELDS = ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note', 'date', 'sessionId'];
/** Gắn hộp Thêm/Sửa vừa mở vào phần tử giả; ô nào cũng nhận giá trị như khi trình duyệt vẽ từ `values`. */
function mount(rec, values = {}, { editing = false } = {}) {
  const el = new El();
  el.editing = editing;
  const form = el.querySelector('form');
  for (const k of FIELDS) { form[k] = new El(); form[k].value = values[k] || ''; }
  rec.panels.at(-1).onMount(el, { close() {} });
  return { el, form, dictBox: el.querySelector('[data-dict-box]') };
}
/** Bấm một điều khiển trong khung từ điển. */
const press = async (node, selector, dataset = {}) => {
  await node.fire('click', { target: { closest: (s) => (s === selector ? { dataset } : null) } });
  await settle();
};

test('planFill luật 1–2: ô trống và chữ máy vừa điền thì điền; mọi ô người học gõ gom vào ask', () => {
  const { E } = load();
  const s = { pos: 'n', vi: 'phí', en: 'a price asked', example: { en: 'There is no charge.' }, ipa: '/tʃɑːrdʒ/' };
  assert.deepEqual(clone(E.planFill(s, { meaning: '', pos: '', example: '', ipa: '' })).fill, ['meaning', 'pos', 'example', 'ipa']);
  const p = E.planFill(s, { meaning: 'gõ tay', pos: 'v', example: 'My own line.', ipa: '/x/' }, { pos: 'v' });
  assert.deepEqual([...p.fill], ['pos'], 'chữ máy điền lần trước thì thay không hỏi');
  assert.deepEqual([...p.ask], ['meaning', 'example', 'ipa']);
  assert.deepEqual(Object.keys(E.applyFill(p, false).values), [], 'Huỷ: không ô nào đổi');
  assert.deepEqual(Object.keys(E.applyFill(p, 'empty').values), ['pos']);
  assert.deepEqual(Object.keys(E.applyFill(p, 'all').values), ['pos', 'meaning', 'example', 'ipa']);
});

test('planFill luật 4: chỉ bốn ô Nghĩa, Từ loại, Ví dụ, IPA; bản dịch câu và cụm từ không bao giờ được điền', () => {
  const { E } = load();
  const p = E.planFill({ pos: 'n', vi: 'phí', example: { en: 'No charge.', vi: 'Không tính phí.' }, collocations: ['free of charge'] }, {});
  assert.deepEqual(Object.keys(p.values), ['meaning', 'pos', 'example']);
});

test('planFill luật 5: meaningLang chỉ đặt khi ô Nghĩa thực sự được điền mới bằng nghĩa Anh', () => {
  const { E } = load();
  const s = { pos: 'v', en: 'to ask a price' };
  const typed = E.planFill(s, { meaning: 'tính phí', pos: '' });
  assert.equal(typed.meaningLang, 'en');
  assert.equal(E.applyFill(typed, 'empty').meaningLang, '', 'Chỉ điền ô trống mà ô Nghĩa đã có chữ Việt');
  assert.equal(E.applyFill(typed, false).meaningLang, '', 'Huỷ');
  assert.equal(E.applyFill(typed, 'all').meaningLang, 'en');
  assert.equal(E.applyFill(E.planFill(s, { meaning: '' }), 'empty').meaningLang, 'en');
  assert.equal(E.planFill(s, { meaning: 'to ask a price' }).meaningLang, '', 'ô đã đúng chữ đó: không điền mới');
});

test('fillMode: Việt lấy nghĩa Việt, thiếu thì nghĩa Anh; Anh lấy nghĩa Anh ≤ 140 ký tự; planSave để chữ người học thắng', () => {
  const { E, TA } = load();
  const long = `to ${'demand payment '.repeat(20)}`.trim();
  const both = { pos: 'v', vi: 'tính phí', en: long };
  assert.equal(E.planFill(both, {}, {}, 'vi').values.meaning, 'tính phí');
  const en = E.planFill(both, {}, {}, 'en');
  assert.ok(en.values.meaning.length <= TA.dictRank.LIMITS.enMax && en.values.meaning.endsWith('…'));
  assert.equal(en.meaningLang, 'en');
  assert.equal(E.planFill({ vi: 'tính phí' }, {}, {}, 'en').values.meaning, 'tính phí', 'không có nghĩa Anh thì giữ nghĩa Việt');
  assert.deepEqual(clone(E.planSave(both, '  ', 'vi')), { meaning: 'tính phí' });
  assert.deepEqual(clone(E.planSave(both, 'thu tiền', 'en')), { meaning: 'thu tiền' });
  assert.deepEqual(clone(E.planSave({ en: 'a fee' }, '', 'vi')), { meaning: 'a fee', meaningLang: 'en' });
  assert.equal(E.planSave(both, '', 'en').meaningLang, 'en');
});

test('BB-4: Hoàn tác chỉ trả lại ô lượt điền đã đổi mà người học chưa gõ tiếp (hàm thuần và hộp Thêm từ)', async () => {
  const { E, TA, rec } = load();
  assert.deepEqual(clone(E.undoFill({ meaning: '', pos: 'n' }, { meaning: 'phí', pos: 'v' }, { meaning: 'phí dịch vụ', pos: 'v' })), { pos: 'n' });

  const view = viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary', example: { en: 'There is no charge for delivery.', vi: '', source: 'wiktionary' } })]);
  TA.wordTools.dict = async (word) => ({ word, core: null, view, online: true, learner: null, sessionEx: [] });
  TA.forms.vocab();
  const el = new El();
  const form = el.querySelector('form');
  for (const k of ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note']) form[k] = new El();
  rec.panels[0].onMount(el, { close() {} });
  form.word.value = 'charge';
  await el.querySelector('[data-dict-lookup]').fire('click');
  await el.querySelector('[data-dict-box]').fire('click', { target: { closest: (s) => (s === '[data-dict-sense]' ? { dataset: { dictSense: '0' } } : null) } });
  await settle();
  assert.deepEqual([form.meaning.value, form.pos.value, form.example.value], ['phí', 'n', 'There is no charge for delivery.']);
  assert.deepEqual([form.note.value, form.collocations.value], ['', ''], 'không tự ghi Ghi chú, Cụm từ');
  const undo = rec.toasts.at(-1).opts;
  assert.equal(undo.timeout, 8000);
  assert.equal(undo.action.label, 'Hoàn tác');
  form.meaning.value = 'phí giao hàng';
  undo.action.run();
  assert.deepEqual([form.meaning.value, form.pos.value, form.example.value], ['phí giao hàng', '', '']);
});

test('Một chạm: nghĩa đầu chọn sẵn, trừ khi từ loại đang xem chỉ có nghĩa OEWN', () => {
  const { E } = load();
  const panel = (senses) => { const p = E.panel({ mode: 'lookup' }); p.set(E.build(null, 'charge', { view: viewOf(senses) })); return p; };
  const only = panel([sense({ en: 'an impetuous rush', enSource: 'oewn' }), sense({ en: 'a price', enSource: 'oewn' })]);
  assert.equal(only.ui.pick, -1);
  assert.equal(only.sense(), null);
  assert.doesNotMatch(String(only.senses()), /aria-pressed="true"/);
  assert.ok(only.chooseNth(1) && only.sense().en === 'a price', 'người học tự bấm thì chọn được');
  const mixed = panel([sense({ vi: 'phí', viSource: 'vi-wiktionary' }), sense({ en: 'a price', enSource: 'oewn' })]);
  assert.equal(mixed.ui.pick, 0);
});

test('Kết quả mạng về sau: chưa bấm gì thì tab theo kết quả mới; đã bấm tab thì giữ tab đó', () => {
  const { E } = load();
  const n = sense({ vi: 'phí', viSource: 'vi-wiktionary' }), v = sense({ pos: 'v', vi: 'tính phí', viSource: 'vi-wiktionary' });
  const model = (...senses) => E.build(null, 'charge', { view: viewOf(senses) });
  const p = E.panel({ mode: 'lookup' });
  p.set(model(v, n));
  p.set(model(n, v));
  assert.equal(p.ui.tab, 'n');
  assert.equal(p.sense().vi, 'phí');
  p.click({ closest: (s) => (s === '[data-de-tab]' ? { dataset: { deTab: 'v' } } : null) });
  p.set(model(n, v));
  assert.equal(p.ui.tab, 'v');
});

test('Ngân sách thẻ nghĩa: 3 thẻ, "Xem thêm" mở tối đa 6; nghĩa Việt chưa khớp không đánh số, chỉ có nút Dùng', () => {
  const { E } = load();
  const p = E.panel({ mode: 'lookup' });
  p.set(E.build(null, 'charge', { view: viewOf(Array.from({ length: 8 }, (_, i) => sense({ vi: `nghĩa ${i}`, viSource: 'vi-wiktionary' })), {
    looseVi: [{ pos: 'n', vi: 'điện tích', source: 'vi-wiktionary' }],
  }) }));
  const count = () => (String(p.senses()).match(/data-lk-sense="/g) || []).length;
  assert.equal(count(), 3);
  p.click({ closest: (s) => (s === '[data-de-more]' ? {} : null) });
  assert.equal(count(), 6);
  const h = String(p.senses());
  assert.match(h, /Nghĩa Việt chưa khớp/);
  assert.match(h, /data-de-loose="0"[^>]*>Dùng</);
  const got = p.click({ closest: (s) => (s === '[data-de-loose]' ? { dataset: { deLoose: '0' } } : null) });
  assert.equal(got.type, 'loose');
  assert.deepEqual(Object.keys(E.planFill(got.sense, {}).values), ['meaning', 'pos'], 'Dùng chỉ điền Nghĩa và Từ loại');
});

test('Thẻ đã lưu 3 nghĩa vẫn xem và lưu được nghĩa của từ loại chưa có', () => {
  const { E, TA, st } = load();
  for (const meaning of ['phí', 'khoản nợ', 'lời buộc tội']) TA.vocab.add(st, { word: 'charge', pos: 'n', meaning });
  const p = E.panel({ mode: 'lookup' });
  p.set(E.build(st, 'charge', { pos: 'v', view: viewOf([sense({ pos: 'v', vi: 'tính phí', viSource: 'vi-wiktionary' })]) }));
  p.click({ closest: (s) => (s === '[data-de-tab]' ? { dataset: { deTab: 'v' } } : null) });
  assert.match(String(p.senses()), /tính phí[\s\S]*Lưu nghĩa này/);
});

test('Dán câu: link chỉ https, câu ≤ 260; tên báo suy từ link và không bị ghi đè sau khi sửa tay; thiếu dạng từ chỉ nhắc', () => {
  const { E } = load();
  assert.match(E.pasteProblem({ sentence: 'They charge a fee.', url: 'http://ft.com/a' }, ['charge']).error, /https/);
  assert.match(E.pasteProblem({ sentence: 'a'.repeat(261) }, ['charge']).error, /260/);
  assert.equal(E.pasteProblem({ sentence: 'Fees rose sharply.' }, ['charge']).error, '');
  assert.match(E.pasteProblem({ sentence: 'Fees rose sharply.' }, ['charge']).warn, /chưa có dạng của từ này/);
  assert.equal(E.pasteProblem({ sentence: 'Banks charged more.' }, ['charge', 'charged']).warn, '');
  assert.deepEqual(['https://www.economist.com/x', 'https://ft.com/y', 'https://www.bbc.co.uk/z', 'https://hbr.org/1', 'https://example.org/q'].map(E.outletOf),
    ['The Economist', 'Financial Times', 'BBC', 'Harvard Business Review', 'example.org']);

  const p = E.panel({ mode: 'lookup' });
  p.set(E.build(null, 'charge', { view: viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary' })]) }));
  p.click({ closest: (s) => (s === '[data-de-paste]' ? {} : null) });
  const field = (name, value) => p.input({ value, dataset: { deField: name }, closest: () => null });
  field('url', 'https://www.ft.com/a');
  assert.equal(p.ui.paste.outlet, 'Financial Times');
  field('outlet', 'FT Weekend');
  field('url', 'https://www.nytimes.com/b');
  field('sentence', 'Airlines charge for bags.');
  assert.equal(p.ui.paste.outlet, 'FT Weekend');
  const got = p.click({ closest: (s) => (s === '[data-de-paste-save]' ? {} : null) });
  assert.deepEqual(clone(got.context), { sentence: 'Airlines charge for bags.', confirmed: true, source: { kind: 'press', origin: 'pasted', url: 'https://www.nytimes.com/b', outlet: 'FT Weekend' } });
});

test('Thẻ Merriam-Webster chỉ xem: ẩn tầng nguồn mở, tối đa 3 nghĩa, chỉ có "Thêm từ này"; chữ MW không vào thẻ từ', () => {
  const { E } = load();
  const p = E.panel({ mode: 'dialog' });
  p.set(E.build(null, 'charge', { view: viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary' })]) }));
  Object.assign(p.ui, { mwKey: true, source: 'mw', mw: { data: { set: 'learners', entries: [{ hw: 'charge', pos: 'noun', ipa: '/tʃɑɚdʒ/', audio: 'charge01', senses: Array.from({ length: 5 }, (_, i) => ({ def: `MW definition ${i}`, example: `MW example ${i}` })) }] } } });
  const h = String(E.entry(p, { canOnline: true }));
  assert.equal((h.match(/MW definition/g) || []).length, 3);
  assert.match(h, /<img class="de-mw__logo" src="assets\/mw-logo\.svg" width="50" height="50"/);
  assert.match(h, /data-de-mw-add="n"[^>]*>Thêm từ này/);
  assert.match(h, /<span class="lk__ipa">\/tʃɑɚdʒ\/<\/span>/, 'phiên âm MW đã có sẵn /…/, không bọc thêm');
  assert.doesNotMatch(h, /Lưu nghĩa này|Dùng câu này|Chọn nghĩa này|data-dict-online|class="de-more"|de-quotes|level-chip|data-action="speak"/);
  assert.doesNotMatch(JSON.stringify(E.cardDict(p.model(), p.sense(), '2026-12-31')), /MW/);
});

test('P1-2 hộp Sửa đang xem MW thì cất cả khối chi tiết; về Nguồn mở hiện lại nguyên vẹn', async () => {
  const { TA, st, rec } = load();
  const card = TA.vocab.add(st, { word: 'charge', pos: 'n', meaning: 'phí trong sổ' });
  TA.media = { bindPicker() {}, hydrate() {} };
  TA.wordTools.dict = async (word) => ({ word, core: null, view: viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary' })]), online: true });
  TA.forms.vocab({ card });
  const { el, dictBox } = mount(rec, card, { editing: true });
  const detail = el.querySelector('[data-detail-box]');
  await el.querySelector('[data-dict-lookup]').fire('click');
  assert.equal(detail.hidden, false);
  detail.innerHTML = 'nghĩa trong sổ';
  await press(dictBox, '[data-de-source]', { deSource: 'mw' });
  assert.equal(detail.hidden, true);
  await press(dictBox, '[data-de-source]', { deSource: 'open' });
  assert.deepEqual([detail.hidden, detail.innerHTML], [false, 'nghĩa trong sổ']);
  await press(dictBox, '[data-de-source]', { deSource: 'mw' });
  await press(dictBox, '[data-dict-close]');
  assert.equal(detail.hidden, false, 'đóng từ điển thì khối chi tiết trở lại');
});

test('P1-3 ô tra → "Sửa chi tiết" → Thêm từ: giữ câu dán kèm link, cụm đã chọn, nghĩa tiếng Anh và meaningLang', async () => {
  const body = { children: [], appendChild(x) { this.children.push(x); } };
  const document = {
    head: { children: [], appendChild(x) { this.children.push(x); } },
    body, activeElement: null, getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {},
    createElement: () => {
      const handlers = {};
      return { handlers, style: { setProperty() {} }, setAttribute() {}, addEventListener: (t, fn) => { handlers[t] = fn; }, querySelector: () => null, contains: () => false, remove() {} };
    },
  };
  const core = { w: { invoice: { p: ['n'], g: { n: ['an itemized bill'] } } } };
  const env = load({ window: { TA_DICT_CORE: core, TA_DICT_LEARNER: { w: {} } }, globals: { document, location: { hash: '', protocol: 'file:', pathname: '/index.html' } } });
  const { TA, st, rec } = env;
  TA.ui.announce = () => {};
  TA.ui.validate = () => true;
  TA.ui.formValues = (form) => Object.fromEntries(FIELDS.map((k) => [k, form[k].value.trim()]));
  const openForm = TA.forms.vocab;
  let got = null;
  TA.forms.vocab = (opts) => { got = opts; };

  await TA.lookup.open({ word: 'invoice', sentence: 'Please send the invoice today.' });
  const box = body.children.at(-1);
  const target = (selector, dataset = {}) => ({ detail: 1, target: { dataset, closest: (s) => (s === selector ? { dataset } : null) } });
  const input = (name, value) => box.handlers.input({ target: { value, dataset: { deField: name }, closest: () => null } });
  box.handlers.click(target('[data-lk-sense]', { lkSense: '0' }));
  box.handlers.click(target('[data-de-paste]'));
  input('sentence', 'Every invoice is paid within thirty days.');
  input('url', 'https://www.ft.com/content/abc');
  input('year', '2025');
  box.handlers.click(target('[data-de-paste-save]'));
  // Từ giả không có cụm sẵn: thêm một cụm vào mô hình như khi từ điển có
  const model = TA.dictEngine.build(st, 'invoice', { core: TA.dict.lookupCore('invoice') });
  assert.equal(model.extra.collocations.length, 0);
  box.handlers.click(target('[data-lk-edit]'));
  assert.equal(st.vocab.length, 0);
  assert.equal(got.preset.meaning, 'an itemized bill');
  assert.equal(got.preset.meaningLang, 'en');
  assert.equal(got.preset.example, 'Every invoice is paid within thirty days.');
  assert.equal(got.preset.contexts.length, 2);

  openForm({ preset: { ...got.preset, collocations: 'issue an invoice' } });
  const { el } = mount(rec, { ...got.preset, collocations: 'issue an invoice' });
  await el.querySelector('[data-save]').fire('click');
  const [card] = st.vocab;
  assert.deepEqual([card.meaning, card.meaningLang, card.collocations, card.example],
    ['an itemized bill', 'en', 'issue an invoice', 'Every invoice is paid within thirty days.']);
  const pasted = card.contexts.find((c) => c.source.kind === 'press');
  assert.deepEqual([pasted.sentence, pasted.source.url, pasted.source.outlet, pasted.source.published],
    ['Every invoice is paid within thirty days.', 'https://www.ft.com/content/abc', 'Financial Times', '2025']);
  assert.equal(card.contexts.length, 2);

  // Đổi từ trong hộp thì câu của từ cũ không đi theo
  openForm({ preset: got.preset });
  const other = mount(rec, got.preset);
  other.form.word.value = 'receipt';
  other.form.meaning.value = 'biên lai';
  await other.el.querySelector('[data-save]').fire('click');
  assert.equal((st.vocab.at(-1).contexts || []).length, 0);
});

test('P2 ô tra → "Thêm từ này" của MW: mang theo câu đang đọc và cụm, không mang chữ MW; đóng hộp thì hỏi', async () => {
  const body = { children: [], appendChild(x) { this.children.push(x); } };
  const document = {
    head: { children: [], appendChild(x) { this.children.push(x); } },
    body, activeElement: null, getElementById: () => null, querySelector: () => null, addEventListener() {}, removeEventListener() {},
    createElement: () => {
      const handlers = {};
      return { handlers, style: { setProperty() {} }, setAttribute() {}, addEventListener: (t, fn) => { handlers[t] = fn; }, querySelector: () => null, contains: () => false, remove() {} };
    },
  };
  const { TA, rec } = load({ window: { TA_DICT_CORE: { w: { invoice: { p: ['n'], g: { n: ['an itemized bill'] } } } }, TA_DICT_LEARNER: { w: {} } }, globals: { document, location: { hash: '', protocol: 'file:', pathname: '/index.html' } } });
  TA.ui.announce = () => {};
  const openForm = TA.forms.vocab;
  let got = null;
  TA.forms.vocab = (opts) => { got = opts; };
  await TA.lookup.open({ word: 'invoice', sentence: 'Please send the invoice today.' });
  body.children.at(-1).handlers.click({ detail: 1, target: { closest: (s) => (s === '[data-de-mw-add]' ? { dataset: { deMwAdd: 'n' } } : null) } });
  const { preset } = clone(got);
  assert.deepEqual(Object.keys(preset).sort(), ['collocations', 'contexts', 'example', 'pos', 'word']);
  assert.deepEqual([preset.word, preset.pos, preset.example, preset.contexts.length], ['invoice', 'n', 'Please send the invoice today.', 1]);

  const guardOf = (opts) => {
    let guard = null;
    TA.router.guardLayer = (fn) => { guard = fn; return () => {}; };
    openForm(opts);
    const el = new El();
    el.ownerDocument = { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
    const form = el.querySelector('form');
    for (const k of FIELDS) { form[k] = new El(); form[k].value = opts.preset[k] || ''; }
    rec.panels.at(-1).onMount(el, { close() {} });
    return !!guard();
  };
  assert.equal(guardOf({ preset: { word: 'invoice', collocations: 'issue an invoice' } }), true, 'cụm mang theo');
  assert.equal(guardOf({ preset: { word: 'invoice', contexts: [{ sentence: 'Pasted line here.', source: { kind: 'press', origin: 'pasted' } }] } }), true, 'câu dán mang theo');
  assert.equal(guardOf({ preset }), false, 'chỉ câu đang đọc thì đóng ngay');
});

test('P2 khung từ điển trong hộp: điều khiển đang focus biến mất sau khi vẽ lại thì tiêu điểm ở lại khung', async () => {
  const document = { activeElement: {}, addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null };
  const { TA, rec } = load({ globals: { document } });
  TA.wordTools.dict = async (word) => ({ word, core: null, view: viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary' })]), online: true });
  TA.router.focusKey = () => 'mất';
  TA.router.findByKey = () => null;
  TA.forms.vocab();
  const { el, form, dictBox } = mount(rec);
  let focused = 0;
  dictBox.contains = () => true;
  dictBox.focus = () => { focused++; };
  form.word.value = 'charge';
  await el.querySelector('[data-dict-lookup]').fire('click');
  assert.ok(focused >= 1);
});

test('P2-3 dòng nguồn dưới ô Câu ví dụ chỉ hiện khi ô còn đúng câu đó (gõ tay, chọn nghĩa khác, Hoàn tác)', async () => {
  const { TA, rec } = load();
  const view = viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary', example: { en: 'There is no charge for delivery.', vi: '' } })]);
  TA.wordTools.dict = async (word) => ({ word, core: null, view, online: true });
  TA.forms.vocab();
  const { el, form, dictBox } = mount(rec);
  form.word.value = 'charge';
  await el.querySelector('[data-dict-lookup]').fire('click');
  const line = el.querySelector('[data-example-source]');
  const pasted = 'The bank will charge a small fee.';
  await press(dictBox, '[data-de-paste]');
  for (const [name, value] of [['sentence', pasted], ['url', 'https://www.ft.com/a']]) await dictBox.fire('input', { target: { value, dataset: { deField: name }, closest: () => null } });
  await press(dictBox, '[data-de-paste-save]');
  assert.deepEqual([form.example.value, line.hidden, line.textContent], [pasted, false, 'Nguồn: Financial Times']);

  form.example.value = 'My own sentence.';
  await form.example.fire('input');
  assert.deepEqual([line.hidden, line.textContent], [true, '']);
  form.example.value = pasted;
  await form.example.fire('input');
  assert.equal(line.hidden, false);

  rec.answer = true; // "Thay hết": nghĩa khác thay câu đã dán
  await press(dictBox, '[data-dict-sense]', { dictSense: '0' });
  assert.deepEqual([form.example.value, line.hidden], ['There is no charge for delivery.', true]);
  rec.toasts.at(-1).opts.action.run();
  assert.deepEqual([form.example.value, line.hidden], [pasted, false], 'Hoàn tác trả câu dán thì nguồn hiện lại');
});

test('P2-9 khung từ điển trong hộp nhận được tiêu điểm, nên bấm vào chữ rồi nhấn 1 vẫn chọn nghĩa', async () => {
  const { TA, rec } = load();
  TA.wordTools.dict = async (word) => ({ word, core: null, view: viewOf([sense({ vi: 'phí', viSource: 'vi-wiktionary' })]), online: true });
  TA.forms.vocab();
  assert.match(String(rec.panels[0].body), /<div data-dict-box tabindex="-1" hidden>/);
  const { el, form } = mount(rec);
  form.word.value = 'charge';
  await el.querySelector('[data-dict-lookup]').fire('click');
  await form.fire('keydown', { key: '1', target: { tagName: 'DIV' } });
  await settle();
  assert.equal(form.meaning.value, 'phí');
});
