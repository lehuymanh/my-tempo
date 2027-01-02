/**
 * Kiểm thử tra từ điển nhanh (A1–A4):
 * - Cửa sổ nhỏ cạnh app dùng chung ('nhip-dict'), chọn 1 loại từ điển mặc định (không mở đồng loạt nhiều popup).
 * - Phân tích chữ người học tự dán từ Cambridge / Oxford / Merriam-Webster (nguồn 'nguoi-hoc').
 * - Định dạng "Chép nhanh & đóng", đóng handle cửa sổ nhỏ, tô sáng HTML an toàn trong trình đọc đoạn trích.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function loadApp(files, { window: more = {}, globals = {} } = {}) {
  const storage = new Map();
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  const listeners = {};
  const document = {
    body: {
      children: [],
      classList: { add() {}, remove() {} },
      appendChild(el) { this.children.push(el); return el; },
      removeChild(el) { this.children = this.children.filter((x) => x !== el); },
      querySelectorAll() { return []; },
    },
    activeElement: null,
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    removeEventListener() {},
    querySelector() { return null; },
    getElementById() { return null; },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        style: { setProperty() {}, removeProperty() {} },
        classList: { add() {}, remove() {}, contains: () => false },
        attrs: {},
        dataset: {},
        children: [],
        textContent: '',
        innerHTML: '',
        className: '',
        hidden: false,
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        removeAttribute(k) { delete this.attrs[k]; },
        appendChild(c) { this.children.push(c); return c; },
        remove() { this.removed = true; },
        addEventListener() {},
        click() { this.clicks = (this.clicks || 0) + 1; },
        focus() {},
        select() {},
        closest() { return null; },
        querySelector() { return null; },
        querySelectorAll() { return []; },
      };
    },
  };
  const window = {
    document,
    screenX: 0, screenY: 0, outerWidth: 1200, innerWidth: 1200, innerHeight: 800,
    screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1080 },
    location: { hash: '#/vocab' },
    addEventListener() {}, removeEventListener() {},
    TA_CONTENT: null,
    ...more,
  };
  const ctx = vm.createContext({
    window, document, localStorage, navigator: { onLine: true },
    console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
    ...globals,
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return { TA: window.TA, window, storage, listeners };
}

const DOMAIN_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/contexts.js', 'js/domain/dict.js', 'js/domain/dict-rank.js',
];

const FEATURE_FILES = [
  ...DOMAIN_FILES,
  'js/features/shared/views.js',
  'js/features/shared/dict-view.js',
  'js/features/shared/dict-engine.js',
  'js/features/mw.js',
  'js/features/shared/lookup-card.js',
];

test('parseDictPaste: tách Cambridge Anh–Việt, Oxford, Merriam-Webster, bỏ dòng nhiễu và gắn nguồn nguoi-hoc', () => {
  const { TA } = loadApp(DOMAIN_FILES);
  const camb = `reimburse
verb [T]
UK /ˌriː.ɪmˈbɜːs/ US /ˌriː.ɪmˈbɝːs/
Add to word list
hoàn trả chi phí
to pay back money to someone who has spent it for you
The company will reimburse you for your travel expenses.`;
  const r1 = TA.vocab.parseDictPaste(camb, 'reimburse');
  assert.equal(r1.source, 'nguoi-hoc');
  assert.equal(r1.detectedFrom, 'cambridge');
  assert.equal(r1.pos, 'v');
  assert.equal(r1.ipa, '/ˌriː.ɪmˈbɜːs/');
  assert.equal(r1.meaning, 'hoàn trả chi phí');
  assert.equal(r1.example, 'The company will reimburse you for your travel expenses.');

  const mw = `agenda
noun
\\ ə-ˈjen-də \\
Definition of agenda
a list of things to be considered or done
e.g. Several items remain on the agenda.`;
  const r2 = TA.vocab.parseDictPaste(mw, 'agenda');
  assert.equal(r2.source, 'nguoi-hoc');
  assert.equal(r2.detectedFrom, 'mw');
  assert.equal(r2.pos, 'n');
  assert.equal(r2.ipa, '/ə-ˈjen-də/');
  assert.equal(r2.meaning, '');
  assert.equal(r2.enDef, 'a list of things to be considered or done');
  assert.equal(r2.example, 'Several items remain on the agenda.');

  // Không đoán bừa khi dữ liệu mơ hồ
  const empty = TA.vocab.parseDictPaste('Cambridge\nAdd to word list\n   ', 'budget');
  assert.deepEqual([...empty.fields], []);
  assert.equal(empty.pos, '');
  assert.equal(empty.meaning, '');
});

test('formatQuickCopy: định dạng gọn bỏ qua trường trống', () => {
  const { TA } = loadApp(DOMAIN_FILES);
  assert.equal(
    TA.vocab.formatQuickCopy({ word: 'reimburse', ipa: '/ˌriːɪmˈbɜːrs/', pos: 'v', meaning: 'hoàn trả', example: 'We will reimburse you.' }),
    'reimburse /ˌriːɪmˈbɜːrs/ (v.) hoàn trả — We will reimburse you.'
  );
  assert.equal(TA.vocab.formatQuickCopy({ word: 'agenda', meaning: 'chương trình họp' }), 'agenda chương trình họp');
  assert.equal(TA.vocab.formatQuickCopy({ word: '' }), '');
});

test('mw.openSite: chỉ mở 1 cửa sổ popup duy nhất theo từ điển đã chọn, lưu lựa chọn và đóng được bằng closePopup()', () => {
  const opened = [];
  const winStubs = [];
  const { TA } = loadApp(FEATURE_FILES, {
    window: {
      open(url, name, features) {
        const w = { url, name, features, closed: false, focused: 0, focus() { this.focused += 1; }, close() { this.closed = true; } };
        opened.push({ url, name, features });
        winStubs.push(w);
        return w;
      },
    },
  });
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  TA.ui = { toast() {}, canSpeak: () => false, announce() {} };

  // Lưu và đọc từ điển mặc định (Oxford, Cambridge A-V, Cambridge A-A)
  assert.equal(TA.mw.setPreferredSite('oxford'), true);
  assert.equal(TA.mw.preferredSite(), 'oxford');
  assert.equal(TA.mw.setPreferredSite('cambridge'), true);
  assert.equal(TA.mw.preferredSite(), 'cambridge');
  assert.equal(TA.mw.setPreferredSite('cambridgeEn'), true);
  assert.equal(TA.mw.preferredSite(), 'cambridgeEn');
  assert.equal(TA.mw.setPreferredSite('invalid-site'), false);
  assert.equal(TA.mw.preferredSite(), 'cambridgeEn');

  // urlForSite chỉ chấp nhận gốc cố định + từ sạch
  assert.equal(TA.mw.urlForSite('cambridge', 'take off'), 'https://dictionary.cambridge.org/dictionary/english-vietnamese/take-off');
  assert.equal(TA.mw.urlForSite('cambridgeEn', 'take off'), 'https://dictionary.cambridge.org/dictionary/english/take-off');
  assert.equal(TA.mw.urlForSite('oxford', 'take off'), 'https://www.oxfordlearnersdictionaries.com/definition/english/take-off');
  assert.equal(TA.mw.urlForSite('oxford', 'https://evil.com'), '');

  // popupFeaturesFor đặt sát cạnh phải cửa sổ app và cho phép resizable
  const feats = TA.mw.popupFeaturesFor();
  assert.match(feats, /popup,width=480,height=\d+,left=1208,top=0,resizable=yes,scrollbars=yes/);

  // Mở bằng openPreferred: chỉ đúng 1 popup duy nhất cho từ điển đang chọn
  TA.mw.setPreferredSite('oxford');
  assert.equal(TA.mw.openPreferred('budget'), true);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].name, 'nhip-dict');
  assert.equal(opened[0].url, 'https://www.oxfordlearnersdictionaries.com/definition/english/budget');
  assert.equal(TA.mw.hasPopup(), true);
  assert.equal(TA.mw.popupInfo().site, 'oxford');

  // Chuyển sang Cambridge -> vẫn dùng chung tên 'nhip-dict', không tạo popup thứ 2
  assert.equal(TA.mw.openSite('cambridge', 'budget'), true);
  assert.equal(opened.length, 2);
  assert.equal(opened[1].name, 'nhip-dict');
  assert.equal(TA.mw.closePopup(), true);
  assert.equal(winStubs[1].closed, true);
  assert.equal(TA.mw.hasPopup(), false);
  assert.equal(TA.mw.closePopup(), false);
});

test('dictView.extBar: dùng nút popup cho Cambridge/Oxford và giữ thẻ a an toàn cho YouGlish', () => {
  const { TA } = loadApp(FEATURE_FILES);
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.ui = { canSpeak: () => false };
  const bar = String(TA.dictView.extBar('agenda'));
  assert.match(bar, /data-ext-site="cambridge"/);
  assert.match(bar, /data-ext-site="oxford"/);
  assert.match(bar, /rel="noopener noreferrer"/);
  assert.match(bar, /youglish\.com\/pronounce\/agenda\/english/);
});

test('lookup.highlightWord và gatherExcerpts: thoát HTML an toàn và gom nguồn offline không trùng', () => {
  const { TA } = loadApp(FEATURE_FILES);
  const safe = String(TA.lookup.highlightWord('The <script>alert(1)</script> budget was cut.', 'budget'));
  assert.ok(!safe.includes('<script>'), 'phải thoát thẻ HTML lạ');
  assert.match(safe, /&lt;script&gt;/);
  assert.match(safe, /<mark class="lk-mark">budget<\/mark>/);

  const st = TA.store.defaults();
  st.exercises = [{
    id: 'ex1', title: 'Mini Test', status: 'done',
    questions: [{ no: 101, part: 5, prompt: 'The annual ___ was approved yesterday.', options: ['budget', 'chair', 'paper', 'desk'], answer: 'A' }],
  }];
  const data = {
    head: 'budget',
    card: { contexts: [{ sentence: 'We reviewed the budget.', source: { kind: 'press', origin: 'pasted', outlet: 'VOA Learning English' } }] },
    examples: [
      { en: 'We reviewed the budget.', from: 'Bài học 1' }, // trùng câu trên -> khử trùng
      { en: 'Keep the budget realistic.', from: 'Bài học 2' },
    ],
  };
  const list = TA.lookup.gatherExcerpts(st, data);
  assert.equal(list.filter((x) => x.en === 'We reviewed the budget.').length, 1);
  assert.ok(list.some((x) => x.outlet === 'VOA Learning English'));
  assert.ok(list.some((x) => x.en === 'Keep the budget realistic.'));
  assert.ok(list.some((x) => x.en === 'The annual budget was approved yesterday.'));
});

test('mw.NEWS_SITES & openNews: đủ 10 nguồn báo, gắn nhãn paywall cho Nikkei, chỉ mở 1 popup nhip-dict và lưu nguồn ưa thích', () => {
  const opened = [];
  const { TA } = loadApp(FEATURE_FILES, {
    window: {
      open(url, name, features) {
        opened.push({ url, name, features });
        return { url, name, features, closed: false, focus() {}, close() { this.closed = true; } };
      },
    },
  });
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.ui = { toast() {}, canSpeak: () => false, announce() {} };

  assert.deepEqual([...TA.mw.NEWS_SITE_KEYS], ['gnews', 'voa', 'bbc', 'bbcLearn', 'guardian', 'globalVoices', 'dw', 'aljazeera', 'france24', 'nikkei']);
  assert.equal(TA.mw.NEWS_SITES.nikkei.paywall, true);
  assert.match(TA.mw.NEWS_SITES.nikkei.name, /trả phí/);
  assert.equal(TA.mw.preferredNewsSite(), 'gnews');
  assert.equal(TA.mw.setPreferredNewsSite('voa'), true);
  assert.equal(TA.mw.preferredNewsSite(), 'voa');
  assert.equal(TA.mw.setPreferredNewsSite('evil'), false);
  assert.equal(TA.mw.preferredNewsSite(), 'voa');

  assert.equal(TA.mw.newsUrlFor('gnews', 'supply chain'), 'https://news.google.com/search?q=supply%20chain&hl=en-US&gl=US&ceid=US%3Aen');
  assert.equal(TA.mw.newsUrlFor('voa', 'https://evil.com'), '');

  assert.equal(TA.mw.openNews('gnews', 'reimburse'), true);
  assert.equal(TA.mw.openNews('bbc', 'reimburse'), true);
  assert.equal(opened.length, 2);
  assert.equal(opened[0].name, 'nhip-dict');
  assert.equal(opened[1].name, 'nhip-dict');
  assert.equal(TA.mw.closePopup(), true);
});

test('Hồi quy review #29: đủ 7 MUST-FIX + IPA ngày tháng + chọn câu chứa từ đích', () => {
  const opened = [];
  const { TA } = loadApp(FEATURE_FILES, {
    window: {
      open(url, name, features) {
        opened.push({ url, name, features });
        return { url, name, features, closed: false, focus() {}, close() { this.closed = true; } };
      },
    },
  });
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  TA.ui = { toast() {}, canSpeak: () => false, announce() {} };

  // #4 & #5: Unicode tiếng Việt POS + giữ nguyên định nghĩa bắt đầu bằng "used to" / "usually" / "American companies"
  const viPos = TA.vocab.parseDictPaste('nhắc nhở\nđộng từ\nused to tell someone again', 'remind');
  assert.equal(viPos.pos, 'v');
  assert.equal(viPos.enDef, 'used to tell someone again');
  assert.equal(TA.vocab.parseDictPaste('danh từ', 'budget').pos, 'n');
  assert.equal(TA.vocab.parseDictPaste('tính từ', 'urgent').pos, 'adj');
  const usLine = TA.vocab.parseDictPaste('American companies cut travel budgets.', 'budget');
  assert.equal(usLine.example, 'American companies cut travel budgets.');

  // IPA không nhận nhầm ngày tháng 12/5/2024 thành "/5/"
  const dateOnly = TA.vocab.parseDictPaste('Due 12/5/2024 in full.', 'due');
  assert.equal(dateOnly.ipa, '');

  // #1: Enter trong ô tìm nhanh trả null để form submit hoạt động thay vì lưu từ cũ
  assert.equal(TA.lookup.keyAction({ key: 'Enter', target: { tagName: 'INPUT', hasAttribute: (a) => a === 'data-lk-search-input' } }), null);
  assert.equal(TA.lookup.keyAction({ key: 'Enter', target: { tagName: 'INPUT', dataset: { lkNewsField: 'text' }, hasAttribute: () => false } }), null);

  // #2: Mở MW rồi chuyển Oxford đều dùng CHUNG 1 tên popup duy nhất 'nhip-dict'
  assert.equal(TA.mw.open('budget'), true);
  assert.equal(TA.mw.openSite('oxford', 'budget'), true);
  assert.equal(opened.length, 2);
  assert.equal(opened[0].name, 'nhip-dict');
  assert.equal(opened[1].name, 'nhip-dict');
  assert.equal(TA.mw.closePopup(), true);

  // #3: Đồng bộ preferredSite() khi bấm chọn trang trong Cài đặt
  TA.mw.setPreferredSite('mw');
  assert.equal(TA.mw.preferredSite(), 'mw');
  TA.mw.setPreferredSite('learners');
  assert.equal(TA.mw.preferredSite(), 'learners');
  assert.equal(st.settings.mw.site, 'learners');

  // bestSentenceFor: ưu tiên câu chứa từ đích thay vì cắt cứng 260 ký tự đầu
  const para = `${'A'.repeat(280)}. The final budget was approved unanimously. More text follows here.`;
  assert.equal(TA.lookup.bestSentenceFor(para, 'budget'), 'The final budget was approved unanimously.');
});

test('Hồi quy review #31: ngăn kéo rỗng Escape/route:change/exam-lock, lọc copyright/Synonyms, POS đầy đủ, IPA and/or/but, #3 click, #6 search sạch, #7 không bịa published', async () => {
  const busHandlers = {};
  const fakeDoc = {
    body: {
      children: [],
      classList: { add() {}, remove() {} },
      appendChild(el) { this.children.push(el); return el; },
      removeChild(el) { this.children = this.children.filter((x) => x !== el); },
      querySelectorAll() { return []; },
    },
    activeElement: null,
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
    removeEventListener() {},
    querySelector() { return null; },
    getElementById() { return null; },
    createElement(tag) {
      const node = {
        tagName: tag.toUpperCase(),
        style: { setProperty() {}, removeProperty() {} },
        classList: { add() {}, remove() {}, contains: () => false },
        attrs: {}, dataset: {}, children: [], textContent: '', innerHTML: '', className: '', hidden: false,
        handlers: {},
        setAttribute(k, v) { this.attrs[k] = String(v); },
        getAttribute(k) { return this.attrs[k] ?? null; },
        removeAttribute(k) { delete this.attrs[k]; },
        hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
        appendChild(c) { this.children.push(c); return c; },
        remove() { this.removed = true; },
        addEventListener(ev, fn) { (this.handlers[ev] ||= []).push(fn); },
        click() { this.clicks = (this.clicks || 0) + 1; },
        focus() {}, select() {}, contains: () => false,
        matches(sel) { return sel === '[data-lk-search-form]' && this.attrs['data-lk-search-form'] !== undefined; },
        closest() { return null; },
        querySelector(sel) {
          if (sel === '[data-lk-search-input]') return this._inp ||= { value: 'invoice', focus() {}, dataset: {}, hasAttribute: (a) => a === 'data-lk-search-input' };
          return null;
        },
        querySelectorAll() { return []; },
      };
      return node;
    },
  };
  const loc = { hash: '#/vocab' };
  const { TA } = loadApp(FEATURE_FILES, {
    window: { document: fakeDoc, location: loc },
    globals: { document: fakeDoc, location: loc },
  });
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  TA.ui = { toast() {}, canSpeak: () => false, announce() {} };
  const origOn = TA.bus.on;
  TA.bus.on = (ev, fn) => { (busHandlers[ev] ||= []).push(fn); return origOn(ev, fn); };

  // Re-eval lookup-card? Instead check behavior directly on already-bound TA.bus
  // Hồi quy B & 2 điểm nhỏ trong parseDictPaste
  const noisy = TA.vocab.parseDictPaste(
    '© Cambridge University Press 2024\nSynonyms: plan, allowance\nđại từ\nphó từ\nthán từ\ntừ hạn định\nan amount of money available for spending\nand/or/but words',
    'budget'
  );
  assert.equal(noisy.ipa, '', 'không nhận /or/ từ and/or/but');
  assert.equal(noisy.meaning, '', 'không đưa nhãn POS tiếng Việt vào nghĩa');
  assert.equal(noisy.enDef, 'an amount of money available for spending', 'giữ lại định nghĩa thật sau khi bỏ copyright & Synonyms:');

  // #3: click trực tiếp [data-mw-site="learners"] trong Cài đặt cập nhật cả preferredSite() và settings.mw.site
  TA.mw.setPreferredSite('mw');
  const fakeBtn = { dataset: { mwSite: 'learners' }, setAttribute() {}, parentElement: { querySelectorAll: () => [] } };
  for (const fn of fakeDoc.listeners.click || []) fn({ target: { closest: (s) => (s === '[data-mw-site]' ? fakeBtn : null) }, preventDefault() {} });
  assert.equal(TA.mw.preferredSite(), 'learners');
  assert.equal(st.settings.mw.site, 'learners');

  // Hồi quy A: openQuick('') có st tối thiểu, Escape gọi stopPropagation() và đóng ngăn kéo
  await TA.lookup.openQuick('');
  assert.equal(TA.lookup.isOpen(), true);
  const drawer = fakeDoc.body.children.at(-1);
  let stopped = false, prevented = false;
  for (const fn of drawer.handlers.keydown || []) fn({ key: 'a', target: {}, stopPropagation() { stopped = true; }, preventDefault() { prevented = true; } });
  assert.equal(stopped, true, 'ngăn kéo rỗng phải chặn phím lọt xuống trang');
  for (const fn of drawer.handlers.keydown || []) fn({ key: 'Escape', target: {}, stopPropagation() {}, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(TA.lookup.isOpen(), false);

  // Hồi quy A: route:change sang trang khác cũng tự đóng ngăn kéo rỗng
  await TA.lookup.openQuick('');
  assert.equal(TA.lookup.isOpen(), true);
  loc.hash = '#/progress';
  TA.bus.emit('route:change');
  assert.equal(TA.lookup.isOpen(), false);

  // #7: mã nguồn lookup-card.js không gán published: trong data-lk-news-save (không bịa ngày xuất bản)
  const lkSrc = read('js/features/shared/lookup-card.js');
  const saveBlock = lkSrc.slice(lkSrc.indexOf("hit('[data-lk-news-save]')"), lkSrc.indexOf("hit('[data-lk-reader-pick]')"));
  assert.doesNotMatch(saveBlock, /published\s*:/, 'không bịa ngày xuất bản khi lưu đoạn báo dán');

  // #6: tìm từ mới trong data-lk-search-form không spread st.picked (không mang sentence/blank/rect cũ)
  const searchBlock = lkSrc.slice(lkSrc.indexOf("[data-lk-search-form]"), lkSrc.indexOf("data-lk-search-input") + 280);
  assert.doesNotMatch(searchBlock, /\.\.\.st\.picked/, 'không mang sentence/blank/rect của từ cũ sang từ mới');
});

test('Hồi quy review #36: POS tiếng Việt mở rộng, IPA dính chữ có ký tự phiên âm, giữ câu ví dụ Copyright law, lọc Đồng nghĩa/Trái nghĩa/All rights reserved', () => {
  const { TA } = loadApp(DOMAIN_FILES);
  const p = TA.vocab.parseDictPaste(
    'ngoại động từ\nnội động từ\ndanh từ số nhiều\nDanh từ:\n(danh từ)\ndanh từ, động từ\ntính từ [trước danh từ]\nTừ đồng nghĩa: quỹ\nTrái nghĩa: nợ\nSynonyms & Antonyms: plan\nAll rights reserved.\n(c) 2024 Publisher\nngân sách dự phòng',
    'budget'
  );
  assert.equal(p.meaning, 'ngân sách dự phòng');
  assert.equal(TA.vocab.parseDictPaste('UK/ˈbʌdʒ.ɪt/', 'budget').ipa, '/ˈbʌdʒ.ɪt/');
  assert.equal(TA.vocab.parseDictPaste('budget/ˈbʌdʒɪt/noun', 'budget').ipa, '/ˈbʌdʒɪt/');
  assert.equal(TA.vocab.parseDictPaste('and/or/but words', 'word').ipa, '');
  assert.equal(TA.vocab.parseDictPaste('Copyright law protects authors and their work.', 'copyright').example, 'Copyright law protects authors and their work.');
  assert.equal(TA.vocab.parseDictPaste('Copyright 2024 Example Press', 'budget').enDef, '');
});

test('Hồi quy Wave 3 #40: SELECT không kích hoạt phím tắt, meaningLang en khi thiếu tiếng Việt, guard bản nháp, đóng popup khi Thi thật', () => {
  const { TA } = loadApp(FEATURE_FILES, {
    window: {
      open(url, name, features) {
        return { url, name, features, closed: false, focus() {}, close() { this.closed = true; } };
      },
    },
  });
  const st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.update = (fn) => fn(st);
  TA.ui = { toast() {}, canSpeak: () => false, announce() {} };

  // #1: SELECT không kích hoạt Enter / K / R / 1-3
  for (const key of ['Enter', 'k', 'K', 'r', 'R', '1', '2', '3']) {
    assert.equal(TA.lookup.keyAction({ key, target: { tagName: 'SELECT' } }), null, `SELECT với phím ${key}`);
  }

  // #2: save() giữ nguyên meaningLang: 'en' khi nghĩa chỉ có tiếng Anh (không đổ sense.en vào userVi)
  const data = {
    head: 'benchmark',
    senses: [{ pos: 'n', vi: '', en: 'a standard against which things may be compared', example: { en: 'Use this as a benchmark.' } }],
    rest: [], loose: [], examples: [], also: [],
  };
  const saved = TA.lookup.save(st, { data, pick: 0, userVi: '' });
  const card = st.vocab.find((v) => v.id === saved.id);
  assert.equal(card.meaningLang, 'en');
  assert.equal(card.meaning, 'a standard against which things may be compared');

  // #3: hasUnsavedDraft phát hiện nháp chưa lưu
  assert.equal(TA.lookup.hasUnsavedDraft({ quick: true, saved: null, draft: { dirty: true } }), true);
  assert.equal(TA.lookup.hasUnsavedDraft({ quick: true, saved: null, pasteRaw: 'hello' }), true);
  assert.equal(TA.lookup.hasUnsavedDraft({ quick: true, saved: null, newsDraft: { text: 'Breaking news.' } }), true);
  assert.equal(TA.lookup.hasUnsavedDraft({ quick: true, saved: { id: 'x' }, draft: { dirty: true } }), false);
  assert.equal(TA.lookup.hasUnsavedDraft({ quick: false, saved: null, draft: { dirty: true } }), false);

  // #9: khóa Thi thật gọi closePopup() trong sync()
  assert.equal(TA.mw.openSite('oxford', 'budget'), true);
  assert.equal(TA.mw.hasPopup(), true);
  TA.router.isExamLocked = () => true;
  TA.mw.sync();
  assert.equal(TA.mw.hasPopup(), false);
});

// Helper DOM tương tác đầy đủ cho kiểm thử Track A2 (banner dán 1 chạm, nháp sessionStorage, popup mất handle)
function createInteractiveEnv({ sessionStore = null, clipboard = null, openPopup = true, brokenSession = false } = {}) {
  const ssMap = sessionStore || new Map();
  const sessionStorage = {
    getItem(k) { if (brokenSession) throw new Error('blocked'); return ssMap.has(k) ? ssMap.get(k) : null; },
    setItem(k, v) { if (brokenSession) throw new Error('quota'); ssMap.set(k, String(v)); },
    removeItem(k) { if (brokenSession) throw new Error('blocked'); ssMap.delete(k); },
  };
  const winListeners = {};
  const docListeners = {};
  const makeNode = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      style: { setProperty() {}, removeProperty() {} },
      classList: {
        _set: new Set(),
        add(...xs) { xs.forEach((x) => this._set.add(x)); },
        remove(...xs) { xs.forEach((x) => this._set.delete(x)); },
        contains(x) { return this._set.has(x); },
      },
      attrs: {}, dataset: {}, children: [], textContent: '', innerHTML: '', className: '', hidden: false, value: '',
      handlers: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
      appendChild(c) { this.children.push(c); return c; },
      remove() {
        this.removed = true;
        if (document.body.children) document.body.children = document.body.children.filter((x) => x !== this);
      },
      addEventListener(ev, fn) { (this.handlers[ev] ||= []).push(fn); },
      dispatch(ev, payload = {}) { for (const fn of this.handlers[ev] || []) fn({ type: ev, preventDefault() {}, stopPropagation() {}, ...payload }); },
      click() { this.clicks = (this.clicks || 0) + 1; },
      focus() {}, select() {}, contains: () => false,
      matches() { return false; },
      closest() { return null; },
      querySelector(sel) {
        if (sel === '[data-lk-site-select]') return { value: 'cambridge' };
        if (sel === '[data-lk-news-select]') return { value: 'voa' };
        return null;
      },
      querySelectorAll() { return []; },
    };
    return node;
  };
  const document = {
    visibilityState: 'visible',
    head: { children: [], appendChild(el) { this.children.push(el); return el; } },
    body: {
      children: [],
      classList: { add() {}, remove() {} },
      appendChild(el) { this.children.push(el); return el; },
      removeChild(el) { this.children = this.children.filter((x) => x !== el); },
      querySelectorAll() { return []; },
    },
    activeElement: null,
    addEventListener(ev, fn) { (docListeners[ev] ||= []).push(fn); },
    removeEventListener() {},
    querySelector() { return null; },
    getElementById() { return null; },
    createElement: makeNode,
  };
  const opened = [];
  const window = {
    document,
    screenX: 0, screenY: 0, outerWidth: 1200, innerWidth: 1200, innerHeight: 800,
    screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1080 },
    location: { hash: '#/vocab' },
    addEventListener(ev, fn) { (winListeners[ev] ||= []).push(fn); },
    removeEventListener() {},
    open(url, name, features) {
      opened.push({ url, name, features });
      if (!openPopup) return null;
      return { url, name, features, closed: false, focus() {}, close() { this.closed = true; } };
    },
    TA_CONTENT: null,
  };
  const navigator = { onLine: true, ...(clipboard ? { clipboard } : {}) };
  const lsMap = new Map();
  const localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k),
  };
  const ctx = vm.createContext({
    window, document, localStorage, sessionStorage, navigator, location: window.location,
    console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
  });
  for (const f of FEATURE_FILES) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const state = TA.store.defaults();
  TA.store.get = () => state;
  TA.store.update = (fn) => fn(state);
  const toasts = [];
  TA.ui = { toast: (msg, opts) => { toasts.push({ msg, opts }); return () => {}; }, canSpeak: () => false, announce() {} };
  TA.dict.ensureCore = () => Promise.resolve();
  TA.dict.ensureLearner = () => Promise.resolve();
  TA.dict.lookupCore = () => null;
  TA.dict.lookupLearner = () => null;
  const fireWin = (ev) => { for (const fn of winListeners[ev] || []) fn({ type: ev }); };
  const fireDoc = (ev) => { for (const fn of docListeners[ev] || []) fn({ type: ev }); };
  const clickAttr = (drawer, attr, extra = {}) => {
    const btn = { dataset: { extWord: 'reimburse', newsWord: 'reimburse', ...extra } };
    const hit = (sel) => (sel === `[${attr}]` ? btn : null);
    drawer.dispatch('click', { detail: 1, target: { closest: hit } });
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { TA, state, toasts, ssMap, opened, document, fireWin, fireDoc, clickAttr, tick };
}

test('Track A2 #1: banner 1 chạm khi quay lại từ popup từ điển/báo, KHÔNG tự đọc clipboard, fallback file:// khi bị từ chối', async () => {
  let clipReads = 0;
  let clipText = 'reimburse\nverb\nUK /ˌriː.ɪmˈbɜːs/\nhoàn trả chi phí\nWe will reimburse your trip.';
  let clipReject = false;
  const clipboard = {
    readText() {
      clipReads += 1;
      return clipReject ? Promise.reject(new Error('denied')) : Promise.resolve(clipText);
    },
    writeText() { return Promise.resolve(); },
  };
  const env = createInteractiveEnv({ clipboard });
  await env.TA.lookup.openQuick('reimburse');
  const drawer = env.document.body.children.at(-1);

  // Mở popup từ điển Cambridge
  env.clickAttr(drawer, 'data-lk-open-site');
  assert.equal(env.opened.length, 1);
  assert.equal(env.opened[0].name, 'nhip-dict');
  assert.doesNotMatch(drawer.innerHTML, /lk-return-banner/);

  // Quay lại cửa sổ Nhịp → hiện banner gợi ý, TUYỆT ĐỐI KHÔNG đọc clipboard khi chưa bấm
  env.fireWin('focus');
  assert.equal(clipReads, 0, 'không được đọc clipboard âm thầm khi window focus');
  assert.match(drawer.innerHTML, /lk-return-banner/);
  assert.match(drawer.innerHTML, /Cambridge Anh–Việt/);
  assert.match(drawer.innerHTML, /Dán &amp; điền ngay/);

  // Bấm "Dán & điền ngay" → đọc clipboard theo thao tác người dùng, tách nghĩa & mở phần nháp
  env.clickAttr(drawer, 'data-lk-banner-paste');
  await env.tick();
  assert.equal(clipReads, 1);
  assert.doesNotMatch(drawer.innerHTML, /lk-return-banner/);
  assert.match(drawer.innerHTML, /data-lk-draft-details open/);
  assert.match(drawer.innerHTML, /hoàn trả chi phí/);
  assert.match(drawer.innerHTML, /\/ˌriː\.ɪmˈbɜːs\//);

  // Mở nguồn báo VOA → quay lại qua visibilitychange → banner hiện nguồn VOA → bấm Dán mở khung dán báo
  clipText = 'The company promised to reimburse travel costs promptly.';
  env.clickAttr(drawer, 'data-lk-open-news');
  env.document.visibilityState = 'visible';
  env.fireDoc('visibilitychange');
  assert.equal(clipReads, 1, 'không được đọc clipboard âm thầm khi visibilitychange');
  assert.match(drawer.innerHTML, /VOA Learning English/);
  env.clickAttr(drawer, 'data-lk-banner-paste');
  await env.tick();
  assert.equal(clipReads, 2);
  assert.match(drawer.innerHTML, /lk-news-paste/);
  assert.match(drawer.innerHTML, /The company promised to reimburse travel costs promptly\./);

  // Từ chối quyền clipboard (hoặc file://) → mở textarea fallback kèm thông báo rõ ràng
  clipReject = true;
  env.clickAttr(drawer, 'data-lk-open-site');
  env.fireWin('focus');
  assert.match(drawer.innerHTML, /lk-return-banner/);
  env.clickAttr(drawer, 'data-lk-banner-paste');
  await env.tick();
  assert.match(drawer.innerHTML, /lk-paste-box/);
  assert.ok(env.toasts.some((t) => /Ctrl\+V/.test(t.msg)));

  // Nút Ẩn tắt banner và không hiện lại ngay khi focus lại
  env.clickAttr(drawer, 'data-lk-open-site');
  env.fireWin('focus');
  assert.match(drawer.innerHTML, /lk-return-banner/);
  env.clickAttr(drawer, 'data-lk-banner-dismiss');
  assert.doesNotMatch(drawer.innerHTML, /lk-return-banner/);
  env.fireWin('focus');
  assert.doesNotMatch(drawer.innerHTML, /lk-return-banner/);

  // Đang Thi thật: không hiện banner
  env.clickAttr(drawer, 'data-lk-open-site');
  env.TA.router.isExamLocked = () => true;
  env.fireWin('focus');
  assert.doesNotMatch(drawer.innerHTML, /lk-return-banner/);
});

test('Hồi quy cross-review #48 (M1, M2, M3, M4, S1–S5): parseDictPaste 0 trường, giữ nháp báo khi clipboard rỗng, reset outlet khi dán báo mới, từ chia dạng, Hoàn tác giữ IPA/ví dụ, quota setItem, caret, announce', async () => {
  // M1: chữ clipboard không parse được ("12345") → banner tắt, mở pasteBox điền sẵn "12345", không bị đơ/mất chữ
  let clipText = '12345';
  const announced = [];
  const ss = new Map();
  const clipboard = {
    readText: () => Promise.resolve(clipText),
    writeText: () => Promise.resolve(),
  };
  const env = createInteractiveEnv({ sessionStore: ss, clipboard });
  env.TA.ui.announce = (msg) => announced.push(msg);
  await env.TA.lookup.openQuick('agenda');
  const d = env.document.body.children.at(-1);

  env.clickAttr(d, 'data-lk-open-site');
  env.fireWin('focus');
  assert.ok(announced.some((m) => /Cambridge Anh–Việt/.test(m)), 'S5: announce khi banner hiện');
  assert.match(d.innerHTML, /lk-return-banner/);
  env.clickAttr(d, 'data-lk-banner-paste');
  await env.tick();
  assert.doesNotMatch(d.innerHTML, /lk-return-banner/, 'M1: banner phải biến mất');
  assert.match(d.innerHTML, /lk-paste-box/, 'M1: mở ô dán thủ công khi không parse được');
  assert.match(d.innerHTML, /12345/, 'M1: giữ nguyên chữ đã dán trong ô dán');

  // M2 + S1: clipboard rỗng giữ nguyên đoạn báo đang gõ; clipboard mới đặt lại outlet/url theo nguồn banner
  d.dispatch('input', { target: { dataset: { lkNewsField: 'text' }, value: 'Original draft news line.', hasAttribute: () => false } });
  d.dispatch('input', { target: { dataset: { lkNewsField: 'outlet' }, value: 'BBC News', hasAttribute: () => false } });
  d.dispatch('input', { target: { dataset: { lkNewsField: 'url' }, value: 'https://bbc.co.uk/old', hasAttribute: () => false } });
  clipText = '   ';
  env.clickAttr(d, 'data-lk-open-news');
  env.fireWin('focus');
  env.clickAttr(d, 'data-lk-banner-paste');
  await env.tick();
  assert.match(d.innerHTML, /Original draft news line\./, 'M2: clipboard rỗng không được xoá nháp đoạn báo');
  assert.match(d.innerHTML, /https:\/\/bbc\.co\.uk\/old/, 'M2: giữ nguyên url khi clipboard rỗng');

  clipText = 'Brand new VOA learning sentence about trade.';
  env.clickAttr(d, 'data-lk-open-news');
  env.fireWin('focus');
  env.clickAttr(d, 'data-lk-banner-paste');
  await env.tick();
  assert.match(d.innerHTML, /Brand new VOA learning sentence about trade\./);
  assert.match(d.innerHTML, /VOA Learning/, 'S1: cập nhật outlet theo nguồn banner mới');
  assert.doesNotMatch(d.innerHTML, /https:\/\/bbc\.co\.uk\/old/, 'S1: xoá url cũ khi dán đoạn báo mới từ nguồn khác');

  // M2 fallback (clipboard bị từ chối & không có navigator.clipboard trên file://): giữ nguyên text, outlet, url đang gõ
  const rejEnv = createInteractiveEnv({
    clipboard: { readText: () => Promise.reject(new Error('denied')), writeText: () => Promise.resolve() },
  });
  await rejEnv.TA.lookup.openQuick('agenda');
  const dr = rejEnv.document.body.children.at(-1);
  dr.dispatch('input', { target: { dataset: { lkNewsField: 'text' }, value: 'Keep   this exact text.', hasAttribute: () => false } });
  dr.dispatch('input', { target: { dataset: { lkNewsField: 'outlet' }, value: 'Guardian Custom', hasAttribute: () => false } });
  dr.dispatch('input', { target: { dataset: { lkNewsField: 'url' }, value: 'https://www.theguardian.com/keep', hasAttribute: () => false } });
  rejEnv.clickAttr(dr, 'data-lk-open-news');
  rejEnv.fireWin('focus');
  rejEnv.clickAttr(dr, 'data-lk-banner-paste');
  await rejEnv.tick();
  assert.match(dr.innerHTML, /Keep   this exact text\./, 'M2 catch: không nén/sửa text đang gõ');
  assert.match(dr.innerHTML, /Guardian Custom/, 'M2 catch: giữ nguyên outlet đang gõ');
  assert.match(dr.innerHTML, /https:\/\/www\.theguardian\.com\/keep/, 'M2 catch: giữ nguyên url đang gõ');

  const noClipEnv = createInteractiveEnv({ clipboard: null });
  await noClipEnv.TA.lookup.openQuick('agenda');
  const dn = noClipEnv.document.body.children.at(-1);
  dn.dispatch('input', { target: { dataset: { lkNewsField: 'text' }, value: 'File mode   draft.', hasAttribute: () => false } });
  dn.dispatch('input', { target: { dataset: { lkNewsField: 'outlet' }, value: 'BBC News', hasAttribute: () => false } });
  dn.dispatch('input', { target: { dataset: { lkNewsField: 'url' }, value: 'https://bbc.co.uk/file', hasAttribute: () => false } });
  noClipEnv.clickAttr(dn, 'data-lk-open-news');
  noClipEnv.fireWin('focus');
  noClipEnv.clickAttr(dn, 'data-lk-banner-paste');
  assert.match(dn.innerHTML, /File mode   draft\./, 'M2 no-clipboard: không nén/sửa text đang gõ');
  assert.match(dn.innerHTML, /BBC News/, 'M2 no-clipboard: giữ nguyên outlet đang gõ');
  assert.match(dn.innerHTML, /https:\/\/bbc\.co\.uk\/file/, 'M2 no-clipboard: giữ nguyên url đang gõ');

  // M3: từ chia dạng (picked='reimbursed', model.head='reimburse') vẫn khôi phục được nháp khi mở lại 'reimbursed'
  const ssInf = new Map();
  const infEnv1 = createInteractiveEnv({ sessionStore: ssInf });
  infEnv1.TA.dict.lookupCore = () => ({ head: 'reimburse', senses: [{ pos: 'v', vi: 'hoàn trả', en: 'pay back' }], rest: [], loose: [], examples: [], also: [] });
  await infEnv1.TA.lookup.openQuick('reimbursed');
  const di1 = infEnv1.document.body.children.at(-1);
  di1.dispatch('input', { target: { dataset: { lkDraft: 'meaning' }, value: 'đã hoàn trả', hasAttribute: () => false } });
  infEnv1.TA.lookup.close();

  const infEnv2 = createInteractiveEnv({ sessionStore: ssInf });
  infEnv2.TA.dict.lookupCore = () => ({ head: 'reimburse', senses: [{ pos: 'v', vi: 'hoàn trả', en: 'pay back' }], rest: [], loose: [], examples: [], also: [] });
  await infEnv2.TA.lookup.openQuick('reimbursed');
  const di2 = infEnv2.document.body.children.at(-1);
  assert.match(di2.innerHTML, /Đã khôi phục nháp/, 'M3: khôi phục nháp cho từ chia dạng');
  assert.match(di2.innerHTML, /đã hoàn trả/);

  // M4: Lưu rồi bấm Hoàn tác phải khôi phục đủ IPA, ví dụ đã gõ và lưu lại vào sessionStorage
  di2.dispatch('input', { target: { dataset: { lkDraft: 'ipa' }, value: '/ˌriːɪmˈbɜːrst/', hasAttribute: () => false } });
  di2.dispatch('input', { target: { dataset: { lkDraft: 'example' }, value: 'She was reimbursed yesterday.', hasAttribute: () => false } });
  infEnv2.toasts.length = 0;
  infEnv2.clickAttr(di2, 'data-lk-save');
  assert.equal(ssInf.has('nhip-toeic:lk-drafts'), false, 'xoá sessionStorage ngay khi lưu');
  const saveToast = infEnv2.toasts.find((t) => t.opts && t.opts.action && t.opts.action.label === 'Hoàn tác');
  assert.ok(saveToast);
  saveToast.opts.action.run();
  assert.match(di2.innerHTML, /\/ˌriːɪmˈbɜːrst\//, 'M4: Hoàn tác giữ IPA');
  assert.match(di2.innerHTML, /She was reimbursed yesterday\./, 'M4: Hoàn tác giữ ví dụ');
  assert.equal(JSON.parse(ssInf.get('nhip-toeic:lk-drafts')).reimbursed.draft.ipa, '/ˌriːɪmˈbɜːrst/', 'M4: ghi lại vào sessionStorage');

  // S2: nhãn nút "Mở lại" trung tính (không đổ thừa "sau khi tải lại trang")
  const ssPop = new Map([['nhip-toeic:mw-popup', JSON.stringify({ site: 'cambridge', word: 'budget', kind: 'dict', at: Date.now() })]]);
  const popEnv = createInteractiveEnv({ sessionStore: ssPop });
  await popEnv.TA.lookup.openQuick('budget');
  const dp = popEnv.document.body.children.at(-1);
  assert.match(dp.innerHTML, /data-lk-reopen-popup/);
  assert.doesNotMatch(dp.innerHTML, /sau khi tải lại trang/, 'S2: nhãn trung tính');

  // S3: chỉ setItem lỗi quota (getItem vẫn trả null/cũ) → readDraftMap vẫn ưu tiên memDrafts
  const quotaMap = new Map();
  const qSS = {
    getItem: (k) => (quotaMap.has(k) ? quotaMap.get(k) : null),
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: (k) => quotaMap.delete(k),
  };
  const qCtx = vm.createContext({
    window: {
      screenX: 0, screenY: 0, outerWidth: 1200, innerWidth: 1200, innerHeight: 800,
      screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1080 },
      location: { hash: '#/vocab' },
      addEventListener() {}, removeEventListener() {}, TA_CONTENT: null,
    },
    document: {
      body: { children: [], classList: { add() {}, remove() {} }, appendChild() {}, querySelectorAll: () => [] },
      activeElement: null, addEventListener() {}, removeEventListener() {},
      querySelector: () => null, getElementById: () => null,
      createElement: () => ({ style: { setProperty() {} }, classList: { add() {}, remove() {}, contains: () => false }, attrs: {}, dataset: {}, setAttribute() {}, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] }),
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: qSS,
    navigator: { onLine: true },
    location: { hash: '#/vocab' },
    console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
  });
  for (const f of FEATURE_FILES) vm.runInContext(read(f), qCtx, { filename: f });
  const qTA = qCtx.window.TA;
  qTA.lookup.drafts.save('quota', { draft: { meaning: 'hạn mức', dirty: true } });
  assert.equal(qTA.lookup.drafts.load('quota').draft.meaning, 'hạn mức', 'S3: đọc được từ memDrafts khi chỉ setItem lỗi quota');
});

test('Track A2 #1–S4: draw() giữ nguyên vị trí con trỏ textarea khi banner hiện', async () => {
  const env = createInteractiveEnv({
    clipboard: { readText: () => Promise.resolve(''), writeText: () => Promise.resolve() },
  });
  await env.TA.lookup.openQuick('budget');
  const drawer = env.document.body.children.at(-1);
  let restoredRange = null;
  const fakeTa = {
    hasAttribute: (a) => a === 'data-lk-draft',
    getAttribute: (a) => (a === 'data-lk-draft' ? 'example' : null),
    selectionStart: 9,
    selectionEnd: 12,
    selectionDirection: 'forward',
    scrollTop: 40,
    focus() {},
    setSelectionRange(s, e, d) { restoredRange = [s, e, d]; },
  };
  drawer.contains = (el) => el === fakeTa;
  const origQS = drawer.querySelector.bind(drawer);
  drawer.querySelector = (sel) => (sel === '[data-lk-draft="example"]' ? fakeTa : origQS(sel));
  env.document.activeElement = fakeTa;

  env.clickAttr(drawer, 'data-lk-open-site');
  env.fireWin('focus');
  assert.match(drawer.innerHTML, /lk-return-banner/);
  assert.deepEqual(restoredRange, [9, 12, 'forward'], 'S4: giữ nguyên con trỏ đang gõ khi banner chèn vào');
  assert.equal(fakeTa.scrollTop, 40);
});

test('Track A2 #2: lưu nháp theo từ trong sessionStorage, khôi phục sau F5, giới hạn LRU 20 từ, xoá khi Lưu/Thêm/Xoá nháp, chịu lỗi quota', async () => {
  const ss = new Map();
  const env1 = createInteractiveEnv({ sessionStore: ss });
  await env1.TA.lookup.openQuick('Agenda');
  const d1 = env1.document.body.children.at(-1);

  // Gõ nghĩa & ví dụ nháp
  d1.dispatch('input', { target: { dataset: { lkDraft: 'meaning' }, value: 'chương trình họp', hasAttribute: () => false } });
  d1.dispatch('input', { target: { dataset: { lkDraft: 'example' }, value: 'We checked the agenda.', hasAttribute: () => false } });
  env1.TA.lookup.close();

  // Kiểm tra đã lưu vào sessionStorage với key chuẩn hoá chữ thường
  const savedMap = JSON.parse(ss.get('nhip-toeic:lk-drafts'));
  assert.equal(savedMap.agenda.draft.meaning, 'chương trình họp');

  // Giả lập F5: context mới dùng chung sessionStorage
  const env2 = createInteractiveEnv({ sessionStore: ss });
  await env2.TA.lookup.openQuick('agenda');
  const d2 = env2.document.body.children.at(-1);
  assert.match(d2.innerHTML, /data-lk-draft-details open/);
  assert.match(d2.innerHTML, /Đã khôi phục nháp/);
  assert.match(d2.innerHTML, /chương trình họp/);
  assert.match(d2.innerHTML, /We checked the agenda\./);
  assert.match(d2.innerHTML, /data-lk-draft-clear/);

  // Bấm "Xoá nháp" → xoá ngay khỏi UI và sessionStorage
  env2.clickAttr(d2, 'data-lk-draft-clear');
  assert.equal(ss.has('nhip-toeic:lk-drafts'), false);
  assert.doesNotMatch(d2.innerHTML, /Đã khôi phục nháp/);

  // Lưu rồi bấm Save thẻ → xoá nháp của từ đó
  d2.dispatch('input', { target: { dataset: { lkDraft: 'meaning' }, value: 'lịch trình', hasAttribute: () => false } });
  assert.equal(JSON.parse(ss.get('nhip-toeic:lk-drafts')).agenda.draft.meaning, 'lịch trình');
  env2.clickAttr(d2, 'data-lk-save');
  assert.equal(ss.has('nhip-toeic:lk-drafts'), false);

  // Thêm vào thẻ đã có (doAppend) cũng xoá nháp
  await env2.TA.lookup.openQuick('agenda');
  const d3 = env2.document.body.children.at(-1);
  d3.dispatch('input', { target: { dataset: { lkDraft: 'example' }, value: 'Added example sentence.', hasAttribute: () => false } });
  assert.equal(Boolean(JSON.parse(ss.get('nhip-toeic:lk-drafts')).agenda), true);
  env2.clickAttr(d3, 'data-lk-append');
  assert.equal(ss.has('nhip-toeic:lk-drafts'), false);

  // Giới hạn LRU 20 từ: lưu 25 từ → chỉ giữ 20; truy cập lại w1 trước khi lưu w21 → w1 được giữ, w2 bị đẩy ra
  const D = env2.TA.lookup.drafts;
  for (let i = 1; i <= 20; i += 1) D.save(`word${i}`, { draft: { meaning: `m${i}`, dirty: true } });
  assert.equal(Object.keys(JSON.parse(ss.get('nhip-toeic:lk-drafts'))).length, 20);
  // Chạm lại word1 để đưa lên mới nhất
  assert.equal(D.load('word1').draft.meaning, 'm1');
  D.save('word21', { draft: { meaning: 'm21', dirty: true } });
  const afterCap = JSON.parse(ss.get('nhip-toeic:lk-drafts'));
  assert.equal(Object.keys(afterCap).length, 20);
  assert.ok(afterCap.word1, 'word1 mới chạm lại phải được giữ');
  assert.equal(afterCap.word2, undefined, 'word2 cũ nhất phải bị loại theo LRU');
  assert.ok(afterCap.word21, 'word21 mới lưu phải được giữ');

  // sessionStorage lỗi/bị chặn (file:// hoặc quota) không làm vỡ app
  const broken = createInteractiveEnv({ brokenSession: true });
  await assert.doesNotReject(() => broken.TA.lookup.openQuick('budget'));
  assert.equal(broken.TA.lookup.drafts.save('budget', { draft: { meaning: 'ngân sách', dirty: true } }), true);
  assert.equal(broken.TA.lookup.drafts.load('budget').draft.meaning, 'ngân sách');
});

test('Track A2 #3: UX mất handle popup sau F5 — hiện Chép nhanh + Mở lại, không hiện nút đóng gây hiểu lầm', async () => {
  const ss = new Map();
  const clipboard = { writeText: () => Promise.resolve(), readText: () => Promise.resolve('') };
  const env1 = createInteractiveEnv({ sessionStore: ss, clipboard });
  await env1.TA.lookup.openQuick('budget');
  const d1 = env1.document.body.children.at(-1);

  // Khi popup đang sống → hiện "Chép nhanh & đóng", không hiện "Mở lại"
  env1.clickAttr(d1, 'data-lk-open-site');
  assert.equal(env1.TA.mw.hasLivePopup(), true);
  assert.match(d1.innerHTML, /Chép nhanh &amp; đóng|Chép nhanh & đóng/);
  assert.doesNotMatch(d1.innerHTML, /data-lk-reopen-popup/);

  // Giả lập F5: mất handle popupWin nhưng vẫn còn sessionStorage
  const env2 = createInteractiveEnv({ sessionStore: ss, clipboard });
  await env2.TA.lookup.openQuick('budget');
  const d2 = env2.document.body.children.at(-1);
  assert.equal(env2.TA.mw.hasLivePopup(), false);
  assert.match(d2.innerHTML, /<span>Chép nhanh<\/span>/);
  assert.doesNotMatch(d2.innerHTML, /Chép nhanh &amp; đóng|Chép nhanh & đóng/);
  assert.match(d2.innerHTML, /data-lk-reopen-popup/);

  // Bấm "Chép nhanh" khi mất handle → chép sạch, KHÔNG hiện toast lỗi "Không còn liên kết..."
  env2.toasts.length = 0;
  env2.clickAttr(d2, 'data-lk-copy-close');
  await env2.tick();
  assert.ok(env2.toasts.some((t) => /Đã chép nhanh vào bảng nhớ tạm/.test(t.msg)));
  assert.ok(!env2.toasts.some((t) => /Không còn liên kết/.test(t.msg)));

  // Bấm "Mở lại" → mở lại đúng site đã lưu trong nhip-dict và nút trở lại "Chép nhanh & đóng"
  env2.clickAttr(d2, 'data-lk-reopen-popup');
  assert.equal(env2.opened.length, 1);
  assert.equal(env2.opened[0].name, 'nhip-dict');
  assert.match(env2.opened[0].url, /cambridge\.org/);
  assert.match(d2.innerHTML, /Chép nhanh &amp; đóng|Chép nhanh & đóng/);
});

test('Track B-UI: data/tu-dien-vi.js nằm trong PUBLIC; ensureVi nạp lười, dict:vi vẽ lại, nhãn suy ngược, tránh lặp khi có Wiktionary trực tuyến', async () => {
  const { isPublicPath } = await import('../lib/public.mjs');
  assert.equal(isPublicPath('data/tu-dien-vi.js'), true);

  const CORE = {
    v: 1,
    w: {
      invoice: { p: ['n'], g: { n: ['an itemized statement of money owed for goods shipped'] } },
      postpone: { p: ['v'], g: { v: ['hold back to a later time'] } },
    },
  };
  const VI = {
    v: 1,
    sources: [{ id: 'tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', sentenceUrl: 'https://tatoeba.org/en/sentences/show/' }],
    authors: ['kim', 'lan'],
    examples: [
      ['Please send the invoice to our office.', 'Vui lòng gửi hóa đơn đến văn phòng chúng tôi.', 11, 1, 0, 1],
      ['We had to postpone the meeting.', 'Chúng tôi phải hoãn cuộc họp.', 12, 2, 0, 1],
    ],
    entries: {
      invoice: { m: { n: [['hóa đơn', 'itemized statement of money owed']] }, x: [0] },
      postpone: { r: { v: ['hoãn lại'] }, x: [1] },
    },
  };

  // Không chặn mở khi ensureVi lỗi (thiếu tệp)
  const miss = createInteractiveEnv();
  miss.TA.dict.ensureVi = () => Promise.reject(new Error('missing'));
  await assert.doesNotReject(() => miss.TA.lookup.openQuick('invoice'));

  // Kiểm thử nạp lười + phát dict:vi vẽ lại sau khi đã mở
  const env = createInteractiveEnv();
  let loadedVi = null;
  let ensureViCalls = 0;
  env.TA.dict.current = () => CORE;
  env.TA.dict.currentVi = () => loadedVi;
  env.TA.dict.ensureCore = () => Promise.resolve(CORE);
  env.TA.dict.ensureVi = () => { ensureViCalls += 1; return Promise.resolve(null); };
  env.TA.dict.lookupCore = (w, pos, c, v) => {
    const fn = env.TA.dict;
    return fn.lookupVi && c ? {
      word: w, lemma: w, pos: c.w[w] ? c.w[w].p : [],
      senses: (c.w[w] ? c.w[w].p : []).flatMap((p) => (c.w[w].g[p] || []).map((en) => ({ pos: p, en }))),
      forms: null, family: [], synonyms: [], antonyms: [], examples: [], level: {}, pron: { us: [], uk: [] },
      ...(v ? (() => { const lv = fn.lookupVi(w, pos, { core: c, vi: v }); return lv ? { viSource: lv.viSource, looseVi: lv.looseVi, viExamples: lv.examples } : {}; })() : {}),
    } : null;
  };

  // Ban đầu chưa có VI → chưa có nghĩa Việt
  await env.TA.lookup.openQuick('postpone');
  assert.equal(ensureViCalls, 1);
  const drawer = env.document.body.children.at(-1);
  assert.doesNotMatch(drawer.innerHTML, /hoãn lại/);

  // Tệp VI nạp xong và phát 'dict:vi' → ô tra tự vẽ lại, hiện nghĩa suy ngược với nhãn "suy ngược"
  loadedVi = VI;
  env.TA.bus.emit('dict:vi', VI);
  assert.match(drawer.innerHTML, /hoãn lại/);
  assert.match(drawer.innerHTML, /suy ngược/);

  // Trực tuyến đã có nghĩa Việt từ Wiktionary → hasOnlineWiktVi trả true, KHÔNG lặp offline looseVi
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ senses: [{ pos: 'n', vi: 'hóa đơn', viSource: 'wiktionary' }] }), true);
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ senses: [{ pos: 'n', en: 'bill', enSource: 'wiktionary', vi: '' }] }), false);
  const dedup = env.TA.dictEngine.build(env.state, 'postpone', {
    core: env.TA.dict.lookupCore('postpone', '', CORE, VI),
    view: { word: 'postpone', lemma: 'postpone', tabs: ['v'], senses: [{ pos: 'v', vi: 'hoãn', viSource: 'wiktionary', en: 'delay', enSource: 'wiktionary' }], looseVi: [], status: { online: 'network', missing: [] } },
  });
  assert.equal(dedup.loose.some((l) => l.vi === 'hoãn lại'), false, 'đã có Wiktionary trực tuyến thì không chèn thêm looseVi offline');
  const offline = env.TA.dictEngine.build(env.state, 'postpone', {
    core: env.TA.dict.lookupCore('postpone', '', CORE, VI),
    view: null,
  });
  assert.equal(offline.loose.some((l) => l.vi === 'hoãn lại' && l.reverse === true), true, 'offline giữ reverse: true trên looseVi');
});

test('Track B-UI: Tatoeba song ngữ hiện credit + URL + CC BY 2.0 FR và loại câu trùng với nhip-toeic', async () => {
  const env = createInteractiveEnv();
  const shared = 'Please send the invoice to our office.';
  env.TA.dict.lookupLearner = () => ({
    word: 'invoice',
    senses: [{ pos: 'n', vi: 'hóa đơn', examples: [{ en: shared, vi: 'Bản biên soạn Nhịp TOEIC' }] }],
  });
  env.TA.dict.lookupVi = () => ({
    word: 'invoice', lemma: 'invoice', viSource: '', looseVi: [],
    examples: [
      { en: shared, vi: 'Bản Tatoeba trùng', source: 'tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', credit: 'Tatoeba #11 (kim), #1 (lan)', url: 'https://tatoeba.org/en/sentences/show/11' },
      { en: 'The invoice is due next Monday.', vi: 'Hóa đơn đến hạn thứ Hai tới.', source: 'tatoeba', license: 'CC BY 2.0 FR', licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', credit: 'Tatoeba #99 (alex), #9 (mai)', url: 'https://tatoeba.org/en/sentences/show/99' },
    ],
  });
  const list = env.TA.lookup.gatherExcerpts(env.state, { head: 'invoice', core: null, card: null, examples: [] });
  assert.equal(list.filter((x) => x.en === shared).length, 1, 'không lặp câu trùng');
  assert.equal(list.find((x) => x.en === shared).outlet, 'Nhịp TOEIC (song ngữ)', 'ưu tiên ví dụ biên soạn');
  const tat = list.find((x) => x.kind === 'tatoeba');
  assert.ok(tat);
  assert.equal(tat.credit, 'Tatoeba #99 (alex), #9 (mai)');
  assert.equal(tat.license, 'CC BY 2.0 FR');
  assert.equal(tat.url, 'https://tatoeba.org/en/sentences/show/99');

  await env.TA.lookup.openQuick('invoice');
  const drawer = env.document.body.children.at(-1);
  env.clickAttr(drawer, 'data-lk-reader-toggle');
  const idx = list.findIndex((x) => x.kind === 'tatoeba');
  env.clickAttr(drawer, 'data-lk-reader-pick', { lkReaderPick: String(idx) });
  assert.match(drawer.innerHTML, /Tatoeba #99 \(alex\), #9 \(mai\)/);
  assert.match(drawer.innerHTML, /CC BY 2\.0 FR/);
  assert.match(drawer.innerHTML, /https:\/\/tatoeba\.org\/en\/sentences\/show\/99/);
});

test('Track B-UI: /api/news chỉ gọi khi bấm, ẩn Dùng làm ví dụ với Guardian ephemeral:true, báo thiếu .guardian-key, ẩn trên file://', async () => {
  // file:// ẩn hoàn toàn nút tải báo API và nút dịch máy
  const localEnv = createInteractiveEnv();
  localEnv.TA.storage.mode = 'local';
  await localEnv.TA.lookup.openQuick('budget');
  const localDrawer = localEnv.document.body.children.at(-1);
  localEnv.clickAttr(localDrawer, 'data-lk-reader-toggle');
  assert.doesNotMatch(localDrawer.innerHTML, /data-lk-news-fetch/);
  assert.doesNotMatch(localDrawer.innerHTML, /data-lk-mt-fetch/);

  // Server mode
  const calls = [];
  const fetchMock = async (url) => {
    calls.push(String(url));
    return {
      ok: true, status: 200,
      async json() {
        return {
          word: 'budget', src: 'all', cached: false,
          sources: [
            { id: 'voa', status: 'ok', count: 1 },
            { id: 'guardian', status: 'no-key', count: 0 },
          ],
          items: [
            {
              source: 'voa', title: 'City budget plan', outlet: 'VOA Learning English', date: '2026-12-01', author: 'VOA Staff',
              license: 'Public Domain (VOA Learning English)', url: 'https://learningenglish.voanews.com/a/123',
              excerpt: 'The city approved a new <script>alert(1)</script> budget today.',
            },
            {
              source: 'guardian', ephemeral: true, title: 'UK budget analysis', outlet: 'The Guardian', date: '2026-12-02', author: 'Jane Doe',
              license: 'Powered by the Guardian (API cá nhân)', url: 'https://www.theguardian.com/uk/budget',
              excerpt: 'Lawmakers debated the annual budget in London.',
            },
          ],
        };
      },
    };
  };
  const drawerEnv = createInteractiveEnvWithFetch(fetchMock);
  drawerEnv.TA.storage.mode = 'server';
  await drawerEnv.TA.lookup.openQuick('budget');
  const drawer = drawerEnv.document.body.children.at(-1);
  drawerEnv.clickAttr(drawer, 'data-lk-reader-toggle');
  assert.equal(calls.length, 0, 'KHÔNG được tự gọi /api/news khi mở tab Ví dụ thật');
  assert.match(drawer.innerHTML, /data-lk-news-fetch/);

  // Bấm "Tải câu báo thật"
  drawerEnv.clickAttr(drawer, 'data-lk-news-fetch');
  await drawerEnv.tick();
  await drawerEnv.tick();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^\/api\/news\?w=budget&src=all&online=1$/);
  assert.match(drawer.innerHTML, /\.guardian-key/);
  assert.match(drawer.innerHTML, /du-lieu\//);
  assert.match(drawer.innerHTML, /City budget plan/);
  assert.doesNotMatch(drawer.innerHTML, /<script>alert\(1\)<\/script>/, 'phải escape HTML');

  // Mở mục VOA (index 0) → CÓ nút "Dùng làm ví dụ"
  drawerEnv.clickAttr(drawer, 'data-lk-reader-pick', { lkReaderPick: '0' });
  assert.match(drawer.innerHTML, /data-lk-reader-use="0"/);
  assert.match(drawer.innerHTML, /VOA Staff/);
  assert.match(drawer.innerHTML, /Public Domain/);

  // Mở mục Guardian (index 1, ephemeral: true) → ẨN nút "Dùng làm ví dụ" và ẩn nút dịch
  drawerEnv.clickAttr(drawer, 'data-lk-reader-pick', { lkReaderPick: '1' });
  assert.match(drawer.innerHTML, /data-lk-ephemeral\b/);
  assert.match(drawer.innerHTML, /Chỉ xem · không lưu/);
  assert.match(drawer.innerHTML, /https:\/\/www\.theguardian\.com\/uk\/budget/);
  assert.doesNotMatch(drawer.innerHTML, /data-lk-reader-use/);
  assert.doesNotMatch(drawer.innerHTML, /data-lk-translate-excerpt/);
  // Phòng thủ chiều sâu: giả lập bấm data-lk-reader-use lên mục ephemeral vẫn KHÔNG ghi vào draft
  drawerEnv.clickAttr(drawer, 'data-lk-reader-use', { lkReaderUse: '1' });
  assert.equal(drawerEnv.TA.lookup.hasUnsavedDraft({ quick: true, draft: {} }), false);
});

test('Track B-UI: /api/translate hiện nhãn Gợi ý dịch máy (MyMemory), không tự lưu, xử lý 429 hết lượt', async () => {
  const calls = [];
  let mode = 'ok';
  const fetchMock = async (url) => {
    calls.push(String(url));
    if (mode === '429') {
      return { ok: false, status: 429, async json() { return { error: 'MyMemory đã hết lượt dịch miễn phí hôm nay' }; } };
    }
    if (mode === '403') {
      return { ok: false, status: 403, async json() { return { code: 'online-off', error: 'Tra trực tuyến đang tắt.' }; } };
    }
    return {
      ok: true, status: 200,
      async json() { return { q: 'invoice', vi: 'hóa đơn thanh toán', machineHint: true, source: 'MyMemory', label: 'Gợi ý dịch máy (MyMemory)' }; },
    };
  };
  const env = createInteractiveEnvWithFetch(fetchMock);
  env.TA.storage.mode = 'server';
  await env.TA.lookup.openQuick('invoice');
  const drawer = env.document.body.children.at(-1);
  assert.equal(calls.length, 0, 'KHÔNG tự gọi /api/translate');
  assert.match(drawer.innerHTML, /data-lk-mt-fetch/);

  env.clickAttr(drawer, 'data-lk-mt-fetch');
  await env.tick();
  await env.tick();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^\/api\/translate\?q=invoice&online=1$/);
  assert.match(drawer.innerHTML, /Gợi ý dịch máy \(MyMemory\)/);
  assert.match(drawer.innerHTML, /hóa đơn thanh toán/);
  assert.match(drawer.innerHTML, /data-lk-mt-apply/);
  assert.equal(env.state.vocab.length, 0, 'KHÔNG tự lưu vào sổ khi chưa bấm');

  // Bấm "Điền vào ô nghĩa" → chỉ điền vào nháp, vẫn không tự lưu
  env.clickAttr(drawer, 'data-lk-mt-apply');
  assert.equal(env.state.vocab.length, 0);
  assert.equal(env.TA.lookup.drafts.load('invoice').draft.meaning, 'hóa đơn thanh toán');

  // Lỗi 429 hết lượt → thông báo tiếng Việt rõ ràng
  mode = '429';
  env.clickAttr(drawer, 'data-lk-mt-fetch');
  await env.tick();
  await env.tick();
  assert.match(drawer.innerHTML, /hết lượt dịch miễn phí/);

  // Lỗi 403 online-off → thông báo rõ ràng
  mode = '403';
  env.clickAttr(drawer, 'data-lk-mt-fetch');
  await env.tick();
  await env.tick();
  assert.match(drawer.innerHTML, /Tra trực tuyến đang tắt/);
});

function createInteractiveEnvWithFetch(fetchImpl) {
  const ssMap = new Map();
  const sessionStorage = {
    getItem: (k) => (ssMap.has(k) ? ssMap.get(k) : null),
    setItem: (k, v) => ssMap.set(k, String(v)),
    removeItem: (k) => ssMap.delete(k),
  };
  const makeNode = (tag) => ({
    tagName: tag.toUpperCase(),
    style: { setProperty() {}, removeProperty() {} },
    classList: { _s: new Set(), add(...xs) { xs.forEach((x) => this._s.add(x)); }, remove(...xs) { xs.forEach((x) => this._s.delete(x)); }, contains(x) { return this._s.has(x); } },
    attrs: {}, dataset: {}, children: [], textContent: '', innerHTML: '', className: '', hidden: false, value: '', handlers: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    removeAttribute(k) { delete this.attrs[k]; },
    hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
    appendChild(c) { this.children.push(c); return c; },
    remove() { this.removed = true; document.body.children = document.body.children.filter((x) => x !== this); },
    addEventListener(ev, fn) { (this.handlers[ev] ||= []).push(fn); },
    dispatch(ev, payload = {}) { for (const fn of this.handlers[ev] || []) fn({ type: ev, preventDefault() {}, stopPropagation() {}, ...payload }); },
    focus() {}, select() {}, contains: () => false, matches: () => false, closest: () => null,
    querySelector(sel) { if (sel === '[data-lk-news-api-src]') return { value: 'all' }; return null; },
    querySelectorAll: () => [],
  });
  const document = {
    visibilityState: 'visible',
    head: { children: [], appendChild(el) { this.children.push(el); return el; } },
    body: { children: [], classList: { add() {}, remove() {} }, appendChild(el) { this.children.push(el); return el; }, removeChild() {}, querySelectorAll: () => [] },
    activeElement: null, addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null, createElement: makeNode,
  };
  const window = { document, location: { hash: '#/vocab' }, addEventListener() {}, removeEventListener() {}, TA_CONTENT: null, innerWidth: 1200, innerHeight: 800 };
  const lsMap = new Map();
  const localStorage = { getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null), setItem: (k, v) => lsMap.set(k, String(v)), removeItem: (k) => lsMap.delete(k) };
  const ctx = vm.createContext({
    window, document, localStorage, sessionStorage, navigator: { onLine: true }, location: window.location,
    fetch: fetchImpl, AbortController, TextEncoder,
    console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout,
  });
  for (const f of FEATURE_FILES) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  const state = TA.store.defaults();
  TA.store.get = () => state;
  TA.store.update = (fn) => fn(state);
  const toasts = [];
  TA.ui = { toast: (msg, opts) => { toasts.push({ msg, opts }); return () => {}; }, canSpeak: () => false, announce() {} };
  TA.dict.ensureCore = () => Promise.resolve();
  TA.dict.ensureLearner = () => Promise.resolve();
  TA.dict.ensureVi = () => Promise.resolve();
  TA.dict.lookupCore = () => null;
  TA.dict.lookupLearner = () => null;
  const clickAttr = (drawer, attr, extra = {}) => {
    const btn = { dataset: { ...extra } };
    drawer.dispatch('click', { detail: 1, target: { closest: (sel) => (sel === '[' + attr + ']' ? btn : null) } });
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { TA, state, toasts, document, clickAttr, tick };
}
test('Track B-UI hồi quy: MUST-FIX A giữ nghĩa Việt offline trên core.senses[].vi khi online không có VI; nhận diện vi-wiktionary', async () => {
  const env = createInteractiveEnv();
  // hasOnlineWiktVi nhận diện cả wiktionary lẫn vi-wiktionary
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ senses: [{ pos: 'n', vi: 'hạn chót', viSource: 'vi-wiktionary' }] }), true);
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ senses: [{ pos: 'n', vi: 'hạn chót', viSource: 'wiktionary' }] }), true);
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ looseVi: [{ pos: 'n', vi: 'hạn chót', source: 'vi-wiktionary' }] }), true);
  assert.equal(env.TA.dictEngine.hasOnlineWiktVi({ senses: [{ pos: 'n', en: 'time limit', enSource: 'wiktionary', vi: '' }] }), false);

  // Ca khớp đúng gloss: attachVi đã chuyển "hạn chót" từ looseVi vào core.senses[0].vi → phải gắn lên sense online tương ứng
  const coreDeadline = {
    word: 'deadline', lemma: 'deadline', pos: ['n'],
    senses: [{ pos: 'n', en: 'the point in time at which something must be completed', vi: 'hạn chót', viSource: 'wiktionary' }],
    looseVi: [], forms: null, family: [], synonyms: [], antonyms: [], examples: [], level: {}, pron: { us: [], uk: [] },
  };
  const onlineSameGloss = {
    word: 'deadline', lemma: 'deadline', tabs: ['n'],
    senses: [{ pos: 'n', en: 'the point in time at which something must be completed', enSource: 'wiktionary', vi: '', viSource: '' }],
    looseVi: [], status: { online: 'network', missing: [] },
  };
  const m1 = env.TA.dictEngine.build(env.state, 'deadline', { core: coreDeadline, view: onlineSameGloss });
  assert.equal(m1.senses.some((x) => x.vi === 'hạn chót'), true, 'deadline phải giữ được nghĩa Việt khi khớp gloss');

  // Ca khác gloss: không ghép nhầm cạnh nghĩa Anh khác, đưa xuống loose để không bao giờ mất
  const onlineDiffGloss = {
    word: 'deadline', lemma: 'deadline', tabs: ['n'],
    senses: [{ pos: 'n', en: 'a strict final date for a task or project', enSource: 'wiktionary', vi: '', viSource: '' }],
    looseVi: [], status: { online: 'network', missing: [] },
  };
  const m2 = env.TA.dictEngine.build(env.state, 'deadline', { core: coreDeadline, view: onlineDiffGloss });
  assert.equal(m2.loose.some((x) => x.vi === 'hạn chót'), true, 'deadline khác gloss vẫn giữ nghĩa Việt ở looseVi');

  // Khi online ĐÃ có vi-wiktionary → không chèn thêm core.senses[].vi hay core.looseVi offline
  const onlineHasViWikt = {
    word: 'deadline', lemma: 'deadline', tabs: ['n'],
    senses: [{ pos: 'n', en: 'a strict final date', enSource: 'wiktionary', vi: 'thời hạn', viSource: 'vi-wiktionary' }],
    looseVi: [], status: { online: 'network', missing: [] },
  };
  const m3 = env.TA.dictEngine.build(env.state, 'deadline', { core: coreDeadline, view: onlineHasViWikt });
  assert.equal(m3.loose.some((x) => x.vi === 'hạn chót'), false, 'online đã có vi-wiktionary thì không lặp offline');
});

test('Track B-UI hồi quy: MUST-FIX B dùng aria-disabled (không disabled) để giữ focus khi đang tải; abort khi đóng hoặc đổi từ', async () => {
  const pending = [];
  const fetchMock = (url, init = {}) => new Promise((resolve, reject) => {
    pending.push({ url: String(url), signal: init.signal, resolve, reject });
    if (init.signal) init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });
  const env = createInteractiveEnvWithFetch(fetchMock);
  env.TA.storage.mode = 'server';
  await env.TA.lookup.openQuick('deadline');
  const drawer = env.document.body.children.at(-1);

  // Mở Ví dụ thật & bấm tải báo
  env.clickAttr(drawer, 'data-lk-reader-toggle');
  env.clickAttr(drawer, 'data-lk-news-fetch');
  assert.equal(pending.length, 1);
  assert.match(drawer.innerHTML, /data-lk-news-fetch[^>]*aria-disabled="true"/);
  assert.doesNotMatch(drawer.innerHTML, /data-lk-news-fetch[^>]*\sdisabled\b/);
  assert.match(drawer.innerHTML, /is-loading/);

  // Bấm dịch máy khi đang chờ
  env.clickAttr(drawer, 'data-lk-mt-fetch');
  assert.equal(pending.length, 2);
  assert.match(drawer.innerHTML, /data-lk-mt-fetch[^>]*aria-disabled="true"/);
  assert.doesNotMatch(drawer.innerHTML, /data-lk-mt-fetch[^>]*\sdisabled\b/);

  // Đóng ngăn → cả hai AbortSignal đều bị abort
  const sigNews = pending[0].signal;
  const sigMt = pending[1].signal;
  assert.equal(sigNews.aborted, false);
  assert.equal(sigMt.aborted, false);
  env.TA.lookup.close();
  assert.equal(sigNews.aborted, true, 'đóng ngăn phải abort /api/news');
  assert.equal(sigMt.aborted, true, 'đóng ngăn phải abort /api/translate');
  await env.tick();

  // Đổi từ → request của từ cũ bị abort
  pending.length = 0;
  await env.TA.lookup.openQuick('meeting');
  const d2 = env.document.body.children.at(-1);
  env.clickAttr(d2, 'data-lk-mt-fetch');
  assert.equal(pending.length, 1);
  const sigOld = pending[0].signal;
  await env.TA.lookup.openQuick('refund');
  assert.equal(sigOld.aborted, true, 'đổi từ phải abort request cũ');
  // Giải phóng request để test kết thúc sạch
  env.TA.lookup.close();
});

test('Ví dụ thật: mở, đóng đoạn trích, lưu đoạn báo, huỷ tải, mở lại cửa sổ đều không đưa tiêu điểm về nút Lưu', async () => {
  const env = createInteractiveEnvWithFetch(() => new Promise(() => {}));
  env.TA.storage.mode = 'server';
  await env.TA.lookup.openQuick('budget');
  const drawer = env.document.body.children.at(-1);
  // DOM giả: tìm theo thuộc tính có thật trong innerHTML vừa vẽ, ghi lại phần tử nhận tiêu điểm
  let focused = '';
  const orig = drawer.querySelector.bind(drawer);
  drawer.querySelector = (sel) => {
    const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (!m || !new RegExp(m[2] === undefined ? `\\s${m[1]}[\\s=>]` : `\\s${m[1]}="${m[2]}"`).test(drawer.innerHTML)) return null;
    return { ...(orig(sel) || {}), focus() { focused = sel; } };
  };
  const press = (attr, extra = {}) => {
    const el = { hasAttribute: (a) => a === attr, getAttribute: () => Object.values(extra)[0] ?? '' };
    drawer.contains = (x) => x === el;
    env.document.activeElement = el;
    focused = '';
    env.clickAttr(drawer, attr, extra);
    return focused;
  };
  press('data-lk-reader-toggle');
  press('data-lk-news-paste-toggle');
  drawer.dispatch('input', { target: { dataset: { lkNewsField: 'text' }, value: 'The budget was approved today.', hasAttribute: () => false } });
  assert.equal(press('data-lk-news-save'), '[data-lk-reader-back]');
  assert.equal(press('data-lk-reader-back'), '[data-lk-reader-pick="0"]');
  assert.equal(press('data-lk-reader-pick', { lkReaderPick: '0' }), '[data-lk-reader-back]');
  press('data-lk-news-fetch');
  assert.match(drawer.innerHTML, /class="btn btn--ghost btn--sm" data-lk-news-cancel-fetch/, 'nút thường: không có lớp chạm ::after thò 6px ra ngoài hàng');
  assert.equal(press('data-lk-news-cancel-fetch'), '[data-lk-news-fetch]');
  assert.equal(press('data-lk-reopen-popup'), '[data-lk-open-site]');
});
