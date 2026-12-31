/** Đọc theo cụm (TA.readingAid): % từ đã quen, gạch chân, câu 1T, ngắt cụm "/" không đổi textContent, khoá khi thi. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/storage.js', 'js/core/store.js', 'js/domain/toeic.js',
  'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js', 'js/domain/known-words.js', 'js/domain/dict.js',
  'js/domain/known-probe.js', 'js/domain/harvest.js', 'js/domain/reading-aid.js',
];

const rank = (l) => ({ l });
const CORE = {
  w: {
    the: rank({ ng: 1 }), people: rank({ ng: 57 }), company: rank({ ng: 200 }), send: rank({ ng: 300 }),
    new: rank({ ng: 40 }), today: rank({ ng: 150 }), office: rank({ ng: 400 }), please: rank({ ng: 500 }),
    invoice: { l: { t: 19, b: 295 }, f: { pl: 'invoices' } }, reimbursement: rank({ t: 941 }),
    merger: rank({ b: 800 }), harbor: rank({ ng: 2400 }), hypothesis: rank({ nw: 30 }), zoology: rank({ c: 'C2' }),
    refund: rank({ t: 100 }), manager: rank({ ng: 600 }), arrived: rank({ ng: 700 }),
  },
};

function load({ locked = false } = {}) {
  const TA = loadDomain(FILES, { globals: { TA_CONTENT: null } });
  TA.router = { isExamLocked: () => locked };
  const state = TA.store.defaults();
  return { TA, state, aid: TA.readingAid };
}
const probed = (state) => { state.knownWords = { words: {}, probeDoneAt: '2027-01-01' }; };
const card = (TA, state, word, interval = 3) => {
  const c = TA.vocab.add(state, { word, meaning: 'nghĩa', date: '2026-12-01' });
  c.srs = { ...TA.srs.newSrs(), reps: 3, last: '2026-12-01', due: '2027-01-05', interval };
  return c;
};

// ---------- DOM giả ----------
class Node {
  constructor(doc) { this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
  appendChild(c) { return this.insertBefore(c, null); }
  insertBefore(c, ref) {
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = ref ? this.childNodes.indexOf(ref) : this.childNodes.length;
    this.childNodes.splice(i, 0, c);
    c.parentNode = this;
    return c;
  }
  removeChild(c) { this.childNodes.splice(this.childNodes.indexOf(c), 1); c.parentNode = null; return c; }
  get textContent() { return this.childNodes.map((c) => c.textContent).join(''); }
  normalize() {
    for (const c of [...this.childNodes]) {
      const prev = this.childNodes[this.childNodes.indexOf(c) - 1];
      if (c.nodeType === 3 && prev && prev.nodeType === 3) { prev.nodeValue += c.nodeValue; this.removeChild(c); }
    }
  }
}
class Text extends Node {
  constructor(doc, value) { super(doc); this.nodeType = 3; this.nodeValue = value; }
  get textContent() { return this.nodeValue; }
}
class Element extends Node {
  constructor(doc, tag) { super(doc); this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = {}; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return Object.hasOwn(this.attrs, k) ? this.attrs[k] : null; }
}
const DOC = { createElement: (t) => new Element(DOC, t), createTextNode: (v) => new Text(DOC, v) };
const h = (tag, ...kids) => {
  const el = DOC.createElement(tag);
  for (const k of kids) el.appendChild(typeof k === 'string' ? DOC.createTextNode(k) : k);
  return el;
};
const all = (el, cls) => el.childNodes.flatMap((c) => (c.nodeType !== 1 ? [] : [...((c.attrs.class || '').split(' ').includes(cls) ? [c] : []), ...all(c, cls)]));
const snapshot = (n) => (n.nodeType === 3 ? n.nodeValue : [n.tagName, n.attrs, n.childNodes.map(snapshot)]);

// ---------- Phần trăm ----------
const TEXT = 'Mr. Tanaka will send the new invoice to Osaka on May 12, 2027. The company needs 30 refund forms today.';

test('chưa thăm dò: không phần trăm, chỉ số từ TOEIC chưa có trong sổ', () => {
  const { state, aid } = load();
  const r = aid.analyze(TEXT, state, { core: CORE });
  assert.equal(r.hasProbe, false);
  assert.equal(r.coveragePct, null);
  assert.equal(r.unseenToeic, 2);
  assert.equal(r.label, '2 từ TOEIC chưa có trong sổ');
  state.knownWords.probeDoneAt = 'hôm qua';
  assert.equal(aid.analyze(TEXT, state, { core: CORE }).coveragePct, null);
});

test('sau thăm dò: có phần trăm, bỏ tên riêng và số', () => {
  const { state, aid } = load();
  probed(state);
  const r = aid.analyze(TEXT, state, { core: CORE });
  const words = plain(r.words).map((w) => w.word);
  for (const skip of ['tanaka', 'osaka', 'mr', '12', '2027', '30']) assert.ok(!words.includes(skip), skip);
  assert.ok(r.coveragePct >= 0 && r.coveragePct <= 100);
  assert.equal(r.coveragePct, Math.round((r.words.filter((w) => w.status === 'known').length / r.words.length) * 100));
  assert.match(r.note, /NGSL/);
  const days = aid.analyze('Please send it on Monday or in thirty days.', state, { core: CORE });
  assert.equal(days.words.find((w) => w.word === 'monday').status, 'known');
});

// ---------- Ba nhóm ----------
test('đang ôn, TOEIC chưa gặp, hiếm; NGSL/NAWL không bị dán "hiếm"; thẻ vững và "Đã biết" là quen', () => {
  const { TA, state, aid } = load();
  card(TA, state, 'invoice');
  card(TA, state, 'merger', 60);
  TA.known.add(state, 'reimbursement', 'probe', '2027-01-01');
  const r = aid.analyze('The people send invoices about merger, reimbursement, refund, harbor, hypothesis and zoology.', state, { core: CORE });
  const by = Object.fromEntries(r.words.map((w) => [w.word, w.status]));
  assert.equal(by.the, 'known');
  assert.equal(by.people, 'known');
  assert.equal(by.about, 'known');
  assert.equal(by.invoices, 'learning');
  assert.equal(by.merger, 'known');
  assert.equal(by.reimbursement, 'known');
  assert.equal(by.refund, 'toeic');
  assert.equal(by.harbor, 'plain');
  assert.equal(by.hypothesis, 'plain');
  assert.equal(by.zoology, 'rare');
});

// ---------- 1T ----------
test('1T: đúng một từ chưa quen mới đánh dấu', () => {
  const { state, aid } = load();
  const r = aid.analyze('Please send the refund today.\nPlease send the company manager today.\nPlease send the refund and invoice today.', state, { core: CORE });
  assert.deepEqual(plain(r.sentences).map((s) => [s.oneT, s.targetWord]), [[true, 'refund'], [false, null], [false, null]]);
  assert.equal(r.sentences[0].sentence, 'Please send the refund today.');
});

test('đoạn tiếng Việt không bị trang trí', () => {
  const { state, aid } = load();
  const r = aid.analyze('Hôm nay chúng ta học về cách viết thư cho khách hàng trong công ty.', state, { core: CORE });
  assert.equal(r.words.length, 0);
  assert.deepEqual(plain(aid.slashPoints('Hôm nay chúng ta học về cách viết thư cho khách hàng trong công ty.', { core: CORE })), []);
});

// ---------- Ngắt cụm ----------
const PART7 = [
  'All employees who plan to attend the annual conference in Chicago must submit their registration forms to the human resources department before Friday.',
  'Due to the renovation of the main lobby, visitors are asked to use the side entrance on Maple Street until further notice.',
  'We are pleased to announce that our new branch will open soon, and we would like to invite you to the ceremony.',
  'If you have any questions about your order, please contact our customer service team at your earliest convenience.',
  'The shipment, which was scheduled for Monday, has been delayed because of severe weather along the coast.',
];
const sizes = (chunks) => chunks.map((c) => c.split(/\s+/).filter(Boolean).length);

test('ngắt cụm: mỗi cụm 3–7 từ, nối lại đúng câu gốc', () => {
  const { aid } = load();
  for (const s of PART7) {
    const chunks = plain(aid.chunkSentence(s));
    assert.equal(chunks.join(''), s);
    assert.ok(chunks.length >= 3, s);
    assert.ok(sizes(chunks).every((n) => n >= 3 && n <= 7), `${sizes(chunks)} ${chunks.join(' / ')}`);
  }
  assert.deepEqual(plain(aid.chunkSentence('Thank you for your order.')), ['Thank you for your order.']);
});

const page = () => h('div',
  h('p', `${PART7[0]} `, h('strong', 'Please send the refund'), ' today.'),
  h('p', 'However, the ', h('code', 'invoice for the order'), ' is at the office.'),
  h('ul', h('li', PART7[4])));

test('decorate: dấu ngắt là span rỗng, textContent giữ nguyên, gọi lại không nhân đôi, clear trả về như cũ', () => {
  const { state, aid } = load();
  const el = page();
  const before = el.textContent;
  const shape = snapshot(el);
  aid.decorate(el, state, { core: CORE, slash: true });
  assert.equal(el.textContent, before);
  assert.ok(!el.textContent.includes('/'));
  const cuts = all(el, 'cut');
  assert.ok(cuts.length >= 4);
  assert.ok(cuts.every((c) => c.tagName === 'SPAN' && c.attrs['aria-hidden'] === 'true' && !c.childNodes.length));
  assert.ok(all(el, 'ra-word--toeic').some((w) => w.textContent === 'refund'));
  assert.ok(all(el, 'ra-1t').length >= 1);
  assert.ok(!all(el, 'ra-word').some((w) => w.textContent === 'invoice' && w.parentNode.tagName === 'CODE'));
  const once = [cuts.length, all(el, 'ra-word').length, all(el, 'ra-1t').length];
  aid.decorate(el, state, { core: CORE, slash: true });
  assert.deepEqual([all(el, 'cut').length, all(el, 'ra-word').length, all(el, 'ra-1t').length], once);
  assert.equal(el.textContent, before);
  aid.decorate(el, state, { core: CORE, slash: false });
  assert.equal(all(el, 'cut').length, 0);
  assert.equal(el.textContent, before);
  aid.clear(el);
  assert.deepEqual(snapshot(el), shape);
});

test('decorate: slash mặc định theo cài đặt; chưa có lõi vẫn ngắt cụm được', () => {
  const { state, aid } = load();
  const el = h('div', h('p', PART7[3]));
  aid.decorate(el, state);
  assert.equal(all(el, 'cut').length, 0);
  state.settings.slashReading = true;
  const r = aid.decorate(el, state);
  assert.equal(r.enabled, false);
  assert.ok(all(el, 'cut').length > 0);
  assert.equal(el.textContent, PART7[3]);
});

test('pickedFrom trả từ và câu gốc cho ô tra', () => {
  const { aid } = load();
  const node = { getAttribute: (k) => ({ 'data-ra-word': 'refund', 'data-ra-sentence': 'Please send the refund today.' })[k] };
  const target = { closest: (sel) => (sel === '[data-ra-word]' ? node : null) };
  assert.equal(aid.pickedFrom(target).word, 'refund');
  assert.equal(aid.pickedFrom(target).sentence, 'Please send the refund today.');
  assert.equal(aid.pickedFrom(target, { locked: true }), null);
});

// ---------- Thi thật ----------
test('đang thi: không sửa DOM, không trả gợi ý', () => {
  for (const env of [load({ locked: true }), load()]) {
    const { state, aid, TA } = env;
    const opts = { core: CORE, slash: true, ...(TA.router.isExamLocked() ? {} : { locked: true }) };
    const el = page();
    const shape = snapshot(el);
    assert.equal(aid.decorate(el, state, opts).enabled, false);
    assert.deepEqual(snapshot(el), shape);
    const r = aid.analyze(TEXT, state, opts);
    assert.deepEqual([r.enabled, r.coveragePct, r.label, r.words.length, r.sentences.length], [false, null, '', 0, 0]);
    assert.deepEqual(plain(aid.slashPoints(PART7[0], opts)), []);
    assert.deepEqual(plain(aid.chunkSentence(PART7[0], opts)), []);
  }
});
