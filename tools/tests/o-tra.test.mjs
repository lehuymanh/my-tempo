/** Ô tra tại chỗ (TA.lookup): thứ tự nguồn nghĩa, lưu/bỏ lưu, "Đã biết", nghĩa Anh thay nghĩa Việt, phím và khoá khi thi thật. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/known-words.js', 'js/domain/exercises.js',
  'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/dict.js', 'js/domain/dict-rank.js',
  'js/features/shared/dict-view.js', 'js/features/shared/dict-engine.js',
  'js/features/shared/selection-card.js', 'js/features/shared/lookup-card.js',
];

const CORE = {
  w: {
    resume: { p: ['v'], g: { v: ['start again after a pause'] }, pr: { ukw: ['rɪzjuːm'] }, f: { s: 'resumes' } },
    'résumé': { p: ['n'], g: { n: ['a summary of your work history'] }, pr: { us: ['ˈrɛzəmeɪ'] } },
    refund: { p: ['n'], g: { n: ['money paid back'] }, pr: { us: ['ˈriːfʌnd'], uk: ['ˈriːfʌnd'] } },
    invoice: { p: ['n'], g: { n: ['an itemized bill'] } },
  },
};
const LEARNER = { w: { refund: { s: [{ p: 'n', t: 'money', v: 'khoản hoàn tiền', x: [['We sent a full refund to the client.', '']] }] } } };

/** DOM giả tối thiểu để mở ô tra: mỗi phần tử giữ lại trình nghe để gọi như thật. */
function fakeDoc() {
  const body = { children: [], appendChild(el) { this.children.push(el); }, contains: () => false, style: {} };
  const element = () => {
    const handlers = {};
    return {
      handlers, innerHTML: '', className: '', offsetWidth: 360, offsetHeight: 240, style: { setProperty() {} },
      setAttribute() {}, addEventListener: (type, fn) => { handlers[type] = fn; },
      querySelector: () => null, querySelectorAll: () => [], contains: () => false, appendChild() {}, remove() { this.removed = true; },
    };
  };
  return {
    head: { children: [], appendChild(el) { this.children.push(el); } }, body, activeElement: null, createElement: element,
    documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {}, contains: () => false } },
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    addEventListener() {}, removeEventListener() {},
  };
}

function load() {
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false }), TA_CONTENT: null, TA_DICT_CORE: CORE, TA_DICT_LEARNER: LEARNER };
  const document = fakeDoc();
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
  });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const TA = window.TA;
  const state = TA.store.defaults();
  TA.store.get = () => state;
  TA.store.update = (fn) => { fn(state); };
  const toasts = [];
  TA.ui.toast = (msg, opts) => { toasts.push({ msg, opts }); };
  TA.ui.announce = () => {};
  TA.ui.canSpeak = () => false;
  return { TA, state, document, toasts, window, location: ctx.location };
}

const gatherFor = (TA, state, word, extra = {}) => TA.lookup.gather(state, word, {
  core: TA.dict.lookupCore(word), learner: TA.dict.lookupLearner(word), ...extra,
});
const key = (over) => ({ key: 'Enter', target: { tagName: 'DIV' }, preventDefault() {}, stopPropagation() {}, ...over });
const clickOn = (selector, detail = 1) => ({ detail, target: { closest(sel) { return sel === selector ? this : null; }, dataset: {} } });

/** Mở ô tra và trả phần tử hộp thoại vừa gắn vào trang giả. */
async function openBox(env, picked) {
  await env.TA.lookup.open(picked);
  return env.document.body.children.at(-1);
}

test('nghĩa lấy theo thứ tự: thẻ trong sổ → buổi học → Nhịp TOEIC → lõi mở', () => {
  const { TA, state } = load();
  const content = { sessions: [{ id: 'b1', vocab: [{ word: 'refund', meaning: 'tiền hoàn (bài lớp)', pos: 'n', example: 'Ask for a refund.' }] }] };

  let got = gatherFor(TA, state, 'refund', { content, sessionId: 'b1' });
  assert.deepEqual(Array.from(got.senses, (s) => s.label), ['Bài học', 'Nhịp TOEIC']);
  assert.equal(got.senses[0].vi, 'tiền hoàn (bài lớp)');
  assert.ok(got.senses.every((s) => s.vi), 'có nghĩa Việt thì không chen nghĩa Anh');

  got = gatherFor(TA, state, 'refund');
  assert.equal(got.senses[0].vi, 'khoản hoàn tiền');

  TA.vocab.add(state, { word: 'refund', meaning: 'nghĩa của tôi' });
  got = gatherFor(TA, state, 'refund', { content, sessionId: 'b1' });
  assert.deepEqual(Array.from(got.senses, (s) => `${s.label}:${s.vi}`), ['Sổ của bạn:nghĩa của tôi']);
  assert.ok(got.card);

  got = gatherFor(TA, state, 'invoice');
  assert.equal(got.senses[0].en, 'an itemized bill');
  assert.equal(got.senses[0].vi, '');
});

test('pron.ukw chỉ đứng thay khi không có uk; also gợi ý từ cùng dạng bỏ dấu; dạng biến đổi về từ gốc', () => {
  const { TA, state } = load();
  const got = gatherFor(TA, state, 'resume');
  assert.deepEqual(Array.from(got.pron.ukw), ['/rɪzjuːm/']);
  assert.deepEqual(Array.from(got.pron.uk), []);
  assert.deepEqual(Array.from(got.also), ['résumé']);
  assert.equal(TA.lookup.UKW_LABEL, 'WikiPron · không ghi trọng âm');
  assert.deepEqual(Array.from(gatherFor(TA, state, 'refund').pron.ukw), []);
  assert.equal(gatherFor(TA, state, 'resumes').head, 'resume');
  assert.equal(gatherFor(TA, state, 'Resume').head, 'resume');
});

test('thiếu nghĩa Việt: lưu nghĩa Anh kèm meaningLang "en" và vẫn vào ôn; chữ gõ vào thì thắng', () => {
  const { TA, state } = load();
  state.settings.extraCard = null;
  const data = gatherFor(TA, state, 'invoice');
  assert.deepEqual({ ...TA.lookup.planSave(data.senses[0], '') }, { meaning: 'an itemized bill', meaningLang: 'en' });
  assert.deepEqual({ ...TA.lookup.planSave(data.senses[0], ' hoá đơn ') }, { meaning: 'hoá đơn' });
  assert.deepEqual({ ...TA.lookup.planSave(null, '') }, { meaning: '' });

  const rec = TA.lookup.save(state, { data, sentence: 'Please send the invoice today.' });
  const card = state.vocab.find((v) => v.id === rec.id);
  assert.equal(card.meaning, 'an itemized bill');
  assert.equal(card.meaningLang, 'en');
  assert.equal(card.contexts.length, 1);
  assert.equal(card.contexts[0].confirmed, true);
  const q = TA.srs.buildQueue(state, { today: TA.util.todayISO() });
  assert.ok(q.fresh.some((x) => (x.item || x).id === rec.id), 'thẻ nghĩa Anh phải có trong thẻ mới của hàng ôn');

  const typed = load();
  const r2 = typed.TA.lookup.save(typed.state, { data: gatherFor(typed.TA, typed.state, 'invoice'), userVi: 'hoá đơn' });
  const c2 = typed.state.vocab.find((v) => v.id === r2.id);
  assert.equal(c2.meaning, 'hoá đơn');
  assert.ok(!('meaningLang' in c2) || c2.meaningLang === '');
});

test('bỏ lưu chỉ xoá thẻ do ô này tạo, chưa ôn, chưa sửa', async () => {
  const { TA, state } = load();
  const data = () => gatherFor(TA, state, 'invoice');
  const fresh = TA.lookup.save(state, { data: data() });
  assert.equal(TA.lookup.unsave(state, fresh), true);
  assert.equal(state.vocab.length, 0);

  const reviewed = TA.lookup.save(state, { data: data() });
  TA.srs.answer(state, reviewed.id, 3, { today: TA.util.todayISO() });
  assert.equal(TA.lookup.unsave(state, reviewed), false);
  assert.equal(state.vocab.length, 1, 'thẻ đã ôn không bị xoá');

  state.vocab = [];
  state.reviewLog = [];
  const edited = TA.lookup.save(state, { data: data() });
  await new Promise((r) => setTimeout(r, 5));
  TA.vocab.update(state, edited.id, { meaning: 'hoá đơn' });
  assert.equal(TA.lookup.unsave(state, edited), false);
  assert.equal(state.vocab.length, 1, 'thẻ đã sửa không bị xoá');
  assert.equal(TA.lookup.unsave(state, null), false);
});

test('phím trong ô tra: Enter khi đang gõ tiếng Việt (isComposing/229) không lưu; phím tắt không chạy trong ô nhập', () => {
  const { TA } = load();
  const act = (over) => TA.lookup.keyAction(key(over));
  assert.equal(act({}), 'save');
  assert.equal(act({ isComposing: true }), null);
  assert.equal(act({ keyCode: 229 }), null);
  assert.equal(act({ repeat: true }), 'ignore');
  assert.equal(act({ target: { tagName: 'INPUT' } }), 'save');
  assert.equal(act({ target: { tagName: 'BUTTON', hasAttribute: () => false } }), null);
  assert.equal(act({ key: 'k' }), 'known');
  assert.equal(act({ key: 'R' }), 'speak');
  assert.equal(act({ key: '2' }), 'sense:1');
  assert.equal(act({ key: 'k', target: { tagName: 'INPUT' } }), null);
  assert.equal(act({ key: 'k', ctrlKey: true }), null);
  assert.equal(act({ key: 'Escape' }), 'close');
});

test('ô đang mở: Enter lưu rồi Enter lần nữa bỏ lưu; cú bấm thứ hai của bấm đúp bị bỏ qua', async () => {
  const env = load();
  const { state, toasts } = env;
  const box = await openBox(env, { word: 'invoice', sentence: 'Please send the invoice today.' });
  assert.match(box.innerHTML, /an itemized bill/);
  assert.match(box.innerHTML, /Nghĩa tiếng Việt/);

  // Chỉ có nghĩa OEWN: không chọn sẵn, Enter chưa lưu cho tới khi người học chọn
  assert.match(box.innerHTML, /data-lk-sense="0" aria-pressed="false"/);
  box.handlers.keydown(key({}));
  assert.equal(state.vocab.length, 0);
  box.handlers.keydown(key({ key: '1' }));
  box.handlers.keydown(key({ isComposing: true }));
  assert.equal(state.vocab.length, 0);
  box.handlers.keydown(key({}));
  assert.equal(state.vocab.length, 1);
  assert.equal(toasts.at(-1).opts.timeout, 8000);
  assert.equal(toasts.at(-1).opts.action.label, 'Hoàn tác');

  box.handlers.click(clickOn('[data-lk-save]', 2));
  assert.equal(state.vocab.length, 1, 'bấm đúp không bỏ lưu');
  box.handlers.keydown(key({}));
  assert.equal(state.vocab.length, 0);
  env.TA.lookup.close();
  assert.equal(env.TA.lookup.isOpen(), false);
});

test('K bật tắt "Đã biết" (src lookup) và không tạo thẻ', async () => {
  const env = load();
  const { TA, state, toasts } = env;
  const box = await openBox(env, { word: 'invoice' });
  box.handlers.keydown(key({ key: 'k' }));
  assert.equal(TA.known.has(state, 'invoice'), true);
  assert.equal(state.knownWords.words[TA.known.key('invoice')].src, 'lookup');
  assert.equal(state.vocab.length, 0);
  toasts.at(-1).opts.action.run();
  assert.equal(TA.known.has(state, 'invoice'), false);
});

test('câu còn chỗ trống không thành ví dụ và ô tra nói lý do', async () => {
  const env = load();
  const box = await openBox(env, { word: 'invoice', sentence: 'Please send the ___ today.' });
  assert.match(box.innerHTML, /còn chỗ trống/);
  assert.doesNotMatch(box.innerHTML, /lk__ex/);
  box.handlers.keydown(key({ key: '1' }));
  box.handlers.keydown(key({}));
  const [card] = env.state.vocab;
  assert.equal(card.example || '', '');
  assert.equal((card.contexts || []).length, 0);
});

test('đang Thi thật thì không mở ô tra', async () => {
  const env = load();
  env.TA.router.isExamLocked = () => true;
  const before = env.document.body.children.length;
  await env.TA.lookup.open({ word: 'invoice' });
  assert.equal(env.document.body.children.length, before);
  assert.equal(env.TA.lookup.isOpen(), false);
});

test('trang vẽ lại (route:change cùng địa chỉ) không đóng ô tra; sang địa chỉ khác hoặc vào Thi thật thì đóng', async () => {
  const env = load();
  await openBox(env, { word: 'invoice' });
  env.TA.bus.emit('route:change', {});
  assert.equal(env.TA.lookup.isOpen(), true, 'vẽ lại sau khi lưu từ không được đóng ô');
  env.location.hash = '#/vocab';
  env.TA.bus.emit('route:change', {});
  assert.equal(env.TA.lookup.isOpen(), false);
  await openBox(env, { word: 'invoice' });
  env.TA.router.isExamLocked = () => true;
  env.TA.bus.emit('route:change', {});
  assert.equal(env.TA.lookup.isOpen(), false);
});

/** address: thẻ n. đã có lịch ôn; từ điển còn nghĩa v. */
function withAddressNoun(vi = true) {
  const env = load();
  env.window.TA_DICT_LEARNER.w.address = vi
    ? { s: [{ p: 'n', t: 'place', v: 'địa chỉ', x: [] }, { p: 'v', t: 'deal', v: 'giải quyết', x: [] }] }
    : { s: [] };
  env.window.TA_DICT_CORE.w.address = { p: ['n', 'v'], g: { n: ['where someone lives'], v: ['deal with a problem'] } };
  const card = env.TA.vocab.add(env.state, { word: 'address', pos: 'n', meaning: 'địa chỉ', ipa: '/əˈdres/' });
  card.srs = { ...card.srs, reps: 3, interval: 9, last: '2026-12-20', due: '2026-12-29', stability: 9, difficulty: 5 };
  return { ...env, card };
}
const pickTab = (p) => ({ detail: 1, target: { dataset: { deTab: p }, closest(sel) { return sel === '[data-de-tab]' ? this : null; } } });
const pickSense = (i) => ({ detail: 1, target: { dataset: { lkSense: String(i) }, closest(sel) { return sel === '[data-lk-sense]' ? this : null; } } });

for (const vi of [true, false]) {
  test(`đã có address (n.): ô tra vẫn liệt kê nghĩa v.${vi ? '' : ' (chỉ có tiếng Anh)'}, lưu thành 2 thẻ, bỏ lưu v. không đụng thẻ n.`, async () => {
    const env = withAddressNoun(vi);
    const { state, card } = env;
    const before = JSON.parse(JSON.stringify(card));
    const data = gatherFor(env.TA, state, 'address');
    assert.deepEqual(Array.from(data.senses, (s) => `${s.pos}:${s.vi || s.en}`), ['n:địa chỉ', vi ? 'v:giải quyết' : 'v:deal with a problem']);
    const box = await openBox(env, { word: 'address', sentence: 'We must address the issue.' });
    assert.match(box.innerHTML, /data-lk-have>Đã có · n\.</);
    assert.match(box.innerHTML, /Đã có trong sổ/);
    box.handlers.click(pickTab('v'));
    box.handlers.keydown(key({ key: '1' }));
    assert.doesNotMatch(box.innerHTML, /Đã có trong sổ/);
    assert.match(box.innerHTML, />Lưu <kbd>/);
    box.handlers.keydown(key({}));
    assert.deepEqual(Array.from(state.vocab, (v) => `${v.word}:${v.pos}`), ['address:n', 'address:v']);
    assert.equal(state.vocab[1].meaning, vi ? 'giải quyết' : 'deal with a problem');
    assert.match(box.innerHTML, /data-lk-have>Đã có n\.</);
    box.handlers.click(clickOn('[data-lk-save]'));
    assert.deepEqual(JSON.parse(JSON.stringify(state.vocab)), [before], 'thẻ n. còn nguyên lịch và nghĩa');
    env.TA.lookup.close();
  });
}

test('thẻ trùng tìm theo nghĩa đang chọn: có đủ n. và v. thì mỗi nghĩa mở đúng thẻ của nó', async () => {
  const env = withAddressNoun();
  const { TA, state } = env;
  TA.vocab.add(state, { word: 'address', pos: 'v', meaning: 'giải quyết' });
  const opened = [];
  TA.forms = { vocab: ({ card }) => opened.push(card.pos) };
  let box = await openBox(env, { word: 'address' });
  assert.match(box.innerHTML, /data-lk-have>Đã có · n\., v\.</);
  box.handlers.click(pickSense(1));
  box.handlers.keydown(key({}));
  box = await openBox(env, { word: 'address' });
  box.handlers.keydown(key({}));
  assert.deepEqual(opened, ['v', 'n']);
  assert.equal(state.vocab.length, 2);
});

test('Hoàn tác "Đã biết" trả đúng mục cũ (ngày, nguồn), không chỉ đảo trạng thái', async () => {
  const env = load();
  const { TA, state, toasts } = env;
  TA.known.add(state, 'invoice', 'review', '2026-01-05');
  const box = await openBox(env, { word: 'invoice' });
  box.handlers.keydown(key({ key: 'k' }));
  assert.equal(TA.known.has(state, 'invoice'), false);
  const undo = toasts.at(-1).opts.action.run;
  box.handlers.keydown(key({ key: 'k' })); // đánh dấu lại rồi mới bấm Hoàn tác của lượt đầu
  undo();
  assert.deepEqual({ ...state.knownWords.words.invoice }, { at: '2026-01-05', src: 'review' });
  env.TA.lookup.close();
});

test('mở ô tra thì gắn lk-open lên body, đóng thì gỡ; thông báo mới của ô tra thay thông báo cũ', async () => {
  const env = load();
  const classes = new Set();
  env.document.body.classList = { add: (c) => classes.add(c), remove: (c) => classes.delete(c) };
  const shown = new Set();
  env.TA.ui.toast = (msg) => { shown.add(msg); return () => shown.delete(msg); };
  const box = await openBox(env, { word: 'invoice' });
  assert.ok(classes.has('lk-open'));
  box.handlers.keydown(key({}));
  box.handlers.keydown(key({ key: 'k' }));
  assert.equal(shown.size, 1);
  assert.match([...shown][0], /đã biết/);
  env.TA.lookup.close();
  assert.equal(classes.has('lk-open'), false);
});

test('P1-1 bấm vào chữ trong ô tra rồi nhấn 3: chọn nghĩa 3, phím không lọt xuống màn ôn, tiêu điểm ở lại ô', async () => {
  const env = load();
  const { TA, state, document, window } = env;
  window.TA_DICT_CORE.w.charge = { p: ['n'], g: {} };
  window.TA_DICT_LEARNER.w.charge = { s: ['phí', 'khoản nợ', 'lời buộc tội'].map((v) => ({ p: 'n', t: '', v, x: [] })) };
  const under = TA.vocab.add(state, { word: 'refund', meaning: 'hoàn tiền' }); // thẻ đang ôn phía dưới
  const box = await openBox(env, { word: 'charge' });
  assert.equal(box.tabIndex, -1, 'không có tabindex thì bấm vào chữ đưa tiêu điểm ra BODY');
  let moved = 0;
  box.contains = (el) => el === box;
  box.querySelector = (sel) => (sel === '[data-lk-none]' ? null : { focus: () => { moved++; } });
  document.activeElement = box;
  // Trình duyệt: phím đi từ phần tử đang có tiêu điểm nổi lên trang; màn ôn chấm thẻ nếu phím tới được
  let stopped = false;
  box.handlers.keydown(key({ key: '3', stopPropagation() { stopped = true; } }));
  if (!stopped) TA.srs.answer(state, under.id, 3, { today: TA.util.todayISO() });
  assert.equal(state.reviewLog.length, 0);
  assert.match(box.innerHTML, /data-lk-sense="2" aria-pressed="true"/);
  assert.equal(moved, 0, 'vẽ lại không được giật tiêu điểm khỏi chỗ người học vừa bấm');
  env.TA.lookup.close();
});

test('P2-8 tắt tra trực tuyến tự động: ô tra có nút "Tra trực tuyến", bấm một lần thì hỏi mạng', async () => {
  const env = load();
  const calls = [];
  env.TA.wordTools = {
    available: () => true, onlineAllowed: () => false,
    dict: async (word, pos, opts) => { calls.push([word, opts.online]); return { word, view: null, online: true }; },
  };
  const box = await openBox(env, { word: 'invoice' });
  assert.match(box.innerHTML, /data-lk-online[^>]*>Tra trực tuyến</);
  assert.equal(calls.length, 0, 'chưa bấm thì không gửi gì ra mạng');
  box.handlers.click(clickOn('[data-lk-online]'));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, [['invoice', true]]);
  assert.doesNotMatch(box.innerHTML, /data-lk-online|Đang tra trực tuyến/);
  env.TA.lookup.close();

  // Nút đang có tiêu điểm biến mất sau khi tra: tiêu điểm về nút Lưu, không rơi ra ngoài
  const again = await openBox(env, { word: 'invoice' });
  const focused = [];
  again.contains = () => true;
  again.querySelector = (sel) => (sel === '[data-lk-online]' ? null : { focus: () => focused.push(sel) });
  env.document.activeElement = { hasAttribute: (a) => a === 'data-lk-online', getAttribute: () => '' };
  again.handlers.click(clickOn('[data-lk-online]'));
  await new Promise((r) => setImmediate(r));
  assert.equal(focused.at(-1), '[data-lk-save]');
  env.TA.lookup.close();

  env.TA.wordTools.available = () => false;
  const offline = await openBox(env, { word: 'invoice' });
  assert.doesNotMatch(offline.innerHTML, /data-lk-online/);
  env.TA.lookup.close();
});
