/** Khay vớt từ (js/domain/harvest.js, js/features/shared/harvest-tray.js) trên lõi từ điển và đề mẫu thật. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/store.js',
  'js/domain/fsrs.js', 'js/domain/srs.js', 'js/domain/toeic.js', 'js/domain/vocab.js', 'js/domain/known-words.js',
  'js/domain/exercises.js', 'js/domain/exam.js', 'js/domain/dictation-engine.js', 'js/domain/dictations.js',
  'js/domain/dict-rank.js', 'js/domain/dict.js', 'js/domain/harvest.js', 'js/features/shared/dict-engine.js', 'js/features/shared/harvest-tray.js',
  'data/tu-dien-loi.js', 'data/tu-dien-hoc-tap.js',
];

function load() {
  const window = { addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }) };
  const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, append() {}, addEventListener() {} });
  const document = { documentElement: el(), body: el(), head: el(), addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el };
  const ctx = vm.createContext({ window, document, navigator: {}, location: { protocol: 'file:', hash: '' }, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Proxy, WeakMap, Blob: class {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  for (const f of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  return { TA: window.TA, window };
}

const { TA, window } = load();
const H = TA.harvest;
const core = window.TA_DICT_CORE;
const learner = window.TA_DICT_LEARNER;
const dicts = { core, learner };
const TODAY = '2026-12-31';

const example = (dir) => JSON.parse(fs.readFileSync(path.join(ROOT, 'content/examples', dir, 'session.json'), 'utf8'));
const P5 = example('2026-09-25-vi-du-part5-gioi-tu-lien-tu').exercises[0];
const [P6, P7] = example('2026-10-05-vi-du-doc-part6-7').exercises;
/** Bản sao để mỗi test sửa riêng. */
const copy = (x) => JSON.parse(JSON.stringify(x));
const exOf = (ex) => copy(ex);
const state = () => TA.store.defaults();

const LETTERS = 'ABCD';
/** Lần làm: chosen theo mã câu (chữ A–D hoặc -1); câu không nêu thì không có trong answers. */
function attemptOf(ex, chosen, { marked = [], confident = [] } = {}) {
  const answers = {};
  for (const [id, c] of Object.entries(chosen)) {
    const q = ex.questions.find((x) => x.id === id);
    const i = c === -1 ? -1 : LETTERS.indexOf(c);
    answers[id] = { chosen: i, confident: confident.includes(id), correct: q.answer ? i === LETTERS.indexOf(q.answer) : null };
  }
  return { at: `${TODAY}T10:00:00.000Z`, answers, exam: { marked } };
}
const q5 = (id, options, answer, prompt) => ({ id, no: 101, part: '5', options, answer, prompt });
const bank = (...questions) => ({ id: 'ex-bank', title: 'Đề thử', scope: '5', questions });
const run = (s, ex, chosen, opts) => H.fromAttempt(s, ex, attemptOf(ex, chosen, opts), dicts);
const wordsOf = (list) => [...list.map((c) => c.word)];

test('1. Part 5 sai: từ đáp án, câu đã điền, wrongs = lựa chọn đã chọn (qid exId:qid); bỏ trống; đánh dấu', () => {
  const ex = bank(
    q5('a', ['reimburse', 'negotiate', 'postpone', 'attend'], 'A', 'The company will ___ all travel expenses.'),
    q5('b', ['invoice', 'receipt', 'budget', 'agenda'], 'B', 'Please keep your ___ for the refund.'),
    q5('c', ['deadline', 'venue', 'warehouse', 'shipment'], 'A', 'The ___ for the report is Friday.'),
    q5('d', ['vendor', 'client', 'applicant', 'tenant'], 'A', 'Each ___ must register before the fair.'),
  );
  const got = run(state(), ex, { a: 'B', b: -1, c: 'A', d: 'A' }, { marked: ['c'] });
  assert.deepEqual(wordsOf(got).sort(), ['deadline', 'receipt', 'reimburse']);
  const a = got.find((c) => c.word === 'reimburse');
  assert.equal(a.sentence, 'The company will reimburse all travel expenses.');
  assert.deepEqual(JSON.parse(JSON.stringify(a.wrongs)), [{ word: 'negotiate', part: '5', qid: 'ex-bank:a' }]);
  assert.equal(a.key, 'a|reimburse');
  assert.equal(a.source.kind, 'exam');
  assert.equal(a.source.qid, 'a');
  assert.equal(got.find((c) => c.word === 'receipt').wrongs.length, 0);
  assert.equal(got.find((c) => c.word === 'deadline').wrongs.length, 0);
  // không có ex.id thì qid là mã câu trần
  const bare = bank(q5('a', ['reimburse', 'negotiate', 'postpone', 'attend'], 'A', 'We ___ travel expenses.'));
  delete bare.id;
  assert.equal(run(state(), bare, { a: 'B' })[0].wrongs[0].qid, 'a');
  // trợ động từ đứng đầu đáp án bị bỏ
  const aux = bank(q5('a', ['will replace', 'was attending', 'to postpone', 'negotiate'], 'A', 'The system ___ paper timesheets.'));
  assert.equal(run(state(), aux, { a: 'D' })[0].word, 'replace');
});

test('2. sameFamily: đúng 9 bộ thử', () => {
  const yes = [
    ['including', 'included', 'include', 'inclusion'],
    ['replace', 'will replace', 'replacing', 'was replaced'],
    ['cooperate', 'cooperative', 'cooperatively', 'cooperation'],
  ];
  const no = [
    ['by', 'until', 'within', 'since'],
    ['for', 'since', 'during', 'from'],
    ['Although', 'Despite', 'Because', 'However'],
    ['Therefore', 'For example', 'Alternatively', 'Similarly'],
    ['as soon as', 'as long as', 'as well as', 'so as to'],
    ['in', 'at', 'on', 'by'],
  ];
  for (const o of yes) assert.equal(H.sameFamily(o, core), true, o.join('/'));
  for (const o of no) assert.equal(H.sameFamily(o, core), false, o.join('/'));
  const got = run(state(), exOf(P6), { q4: 'A' });
  assert.equal(got[0].word, 'cooperation');
  assert.equal(got[0].family, true);
});

test('3. lọc: từ chức năng, tên riêng, số, đã biết, thẻ vững; thẻ chưa vững có existingId', () => {
  assert.equal(run(state(), exOf(P5), { q1: 'B' }).length, 0, 'q101 by/until không ra');
  const ex = bank(
    q5('name', ['Bill', 'budget', 'venue', 'agenda'], 'A', 'Please ask Mr. ___ about the schedule.'),
    q5('num', ['twenty', 'budget', 'venue', 'agenda'], 'A', 'The team hired ___ people.'),
    q5('known', ['invoice', 'budget', 'venue', 'agenda'], 'A', 'Send the ___ to accounting.'),
    q5('mature', ['deadline', 'budget', 'venue', 'agenda'], 'A', 'The ___ is Friday.'),
    q5('young', ['warehouse', 'budget', 'venue', 'agenda'], 'A', 'The ___ is closed today.'),
    q5('junk', ['blorent', 'budget', 'venue', 'agenda'], 'A', 'The ___ is new.'),
  );
  const s = state();
  TA.known.add(s, 'invoice', 'lookup', TODAY);
  const mature = TA.vocab.add(s, { word: 'deadline', meaning: 'hạn' });
  Object.assign(mature.srs, { reps: 5, last: TODAY, interval: 40 });
  const young = TA.vocab.add(s, { word: 'warehouse', meaning: 'kho' });
  const all = { name: 'B', num: 'B', known: 'B', mature: 'B', young: 'B', junk: 'B' };
  const got = run(s, ex, all);
  assert.deepEqual(wordsOf(got), ['warehouse']);
  assert.equal(got[0].existingId, young.id);
});

test('4. Part 6: câu quanh chỗ trống ≤ 260 có dạng của từ; câu chèn không ra từ', () => {
  const ex = exOf(P6);
  const got = run(state(), ex, { q1: 'A', q3: 'B' });
  assert.deepEqual(wordsOf(got), ['replace']);
  assert.ok(got[0].sentence.length <= 260);
  assert.equal(got[0].sentence, 'The system will replace the paper timesheets that we have used for many years.');
  assert.equal(H.blankSentence(ex, ex.questions[1]), 'Alternatively, employees who cannot attend may watch a recorded version on the company intranet.');
  assert.equal(H.blankSentence(ex, ex.questions[2]), 'The link to the sign-up form is attached to this memo.');
  const long = `${'word '.repeat(80)}the reimbursement ${'tail '.repeat(80)}`;
  const cut = H.clip(long, 'reimbursement');
  assert.ok(cut.length <= 260 && cut.includes('reimbursement'), cut);
  assert.ok(cut.startsWith('…') && cut.endsWith('…'));
  assert.equal(H.clip('Short sentence.', 'Short'), 'Short sentence.');
  assert.ok(H.clip(`reimbursement ${'tail '.repeat(80)}`, 'reimbursement').startsWith('reimbursement'));
});

test('5. Part 7: splitPassage giữ hàng bảng; pairOf đúng câu; cụm 2–4 từ', () => {
  const ex = exOf(P7);
  const sents = [...H.splitPassage(ex.passages[0].text)];
  assert.ok(sents.includes('10:00 A.M. — Tour of the new packing line — Building B'), sents.join('\n'));
  assert.ok(sents.includes('Thank you for agreeing to host our team at your warehouse next week.'));
  assert.ok(!sents.some((x) => x.startsWith('#') || x.includes('---')));
  assert.deepEqual([...H.splitPassage('Please call Mr. Sato today about it. Too short.')], ['Please call Mr. Sato today about it.']);
  const byId = Object.fromEntries(ex.questions.map((q) => [q.id, q]));
  assert.equal(H.pairOf(ex, byId.q1, { core }), null, 'q176 im lặng');
  const p177 = H.pairOf(ex, byId.q2, { core });
  assert.equal(p177.b, 'We would especially like to see the new packing line.');
  assert.equal(p177.a, 'In Building B');
  assert.equal(p177.score, 4);
  const p178 = H.pairOf(ex, { ...byId.q3, answer: 'A' }, { core });
  assert.equal(p178.b, 'As discussed, four of us will arrive on Tuesday morning.');
  assert.equal(p178.score, 2);
  const one = { id: 'p', passages: [{ id: 'x', text: 'The warehouse opens early on Monday.' }], questions: [] };
  assert.equal(H.pairOf(one, { passage: 'x', prompt: 'Where is the warehouse?', options: ['Downtown'], answer: 'A' }, { core }), null);

  const got = run(state(), ex, { q2: 'A' });
  assert.equal(got.find((c) => c.type === 'pair').pair.b, p177.b);
  const phrase = { id: 'ph', scope: '7', passages: [{ id: 'x', text: 'Guests can sign up at the front desk today.' }], questions: [{ id: 'q', no: 150, passage: 'x', prompt: 'What can guests do at the desk?', options: ['Sign up for a tour', 'Pay', 'Leave', 'Eat'], answer: 'A' }] };
  const signed = run(state(), phrase, { q: 'B' }).filter((c) => c.type === 'phrase');
  assert.ok(signed.some((c) => c.word === 'sign up'), wordsOf(signed).join(','));
});

test('6. gộp trùng, thứ tự confident → TSL → BSL, tối đa 12, ổn định, không ghi state', () => {
  const c = (word, over = {}) => ({ type: 'word', word, level: {}, confident: false, wrongs: [], sentence: word, ...over });
  const list = [c('other'), c('biz', { level: { bsl: 3 } }), c('toeic', { level: { tsl: 2 } }), c('sure', { confident: true }),
    c('other', { confident: true, sentence: 'later', wrongs: [{ word: 'x', qid: '1' }] })];
  const got = H.rank(list);
  assert.deepEqual(wordsOf(got), ['other', 'sure', 'toeic', 'biz']);
  assert.equal(got[0].sentence, 'other');
  assert.equal(got[0].wrongs.length, 1);
  assert.equal(list[0].wrongs.length, 0, 'không sửa đầu vào');
  assert.equal(H.rank(Array.from({ length: 30 }, (_, i) => c(`w${i}`))).length, H.MAX);
  const s = state();
  const before = JSON.stringify(s);
  const ex = exOf(P6);
  const first = run(s, ex, { q1: 'A', q4: 'A' }, { confident: ['q4'] });
  assert.equal(first[0].word, 'cooperation');
  assert.equal(JSON.stringify(run(s, ex, { q1: 'A', q4: 'A' }, { confident: ['q4'] })), JSON.stringify(first));
  assert.equal(JSON.stringify(s), before);
});

const wrongExercise = () => bank(q5('a', ['reimburse', 'negotiate', 'postpone', 'attend'], 'A', 'The company will ___ all travel expenses.'));

test('7. apply vào thẻ đã có lịch: không đẻ thẻ, không đụng lịch; giữ 5; gọi hai lần không nhân đôi', () => {
  const s = state();
  const card = TA.vocab.add(s, { word: 'reimburse', meaning: 'hoàn tiền', pos: 'n' });
  Object.assign(card.srs, { reps: 2, last: '2026-12-01', interval: 5 });
  card.cards = { rev: { ...card.srs } };
  card.wrongChoices = [1, 2, 3, 4, 5].map((n) => ({ word: `old${n}`, qid: `q${n}`, at: '2026-01-01' }));
  card.contexts = [1, 2, 3, 4, 5].map((n) => ({ sentence: `Old sentence number ${n}.`, confirmed: true, at: '2026-01-01' }));
  const keep = JSON.stringify([card.srs, card.cards, card.meaning]);
  const [cand] = run(s, wrongExercise(), { a: 'B' });
  assert.equal(cand.existingId, card.id);
  const res = H.apply(s, cand, {}, { today: TODAY });
  H.apply(s, cand, {}, { today: TODAY });
  assert.equal(res.created, false);
  assert.equal(s.vocab.length, 1);
  assert.equal(JSON.stringify([card.srs, card.cards, card.meaning]), keep);
  assert.equal(card.wrongChoices.length, 5);
  assert.deepEqual([...card.wrongChoices.map((w) => w.word)], ['old2', 'old3', 'old4', 'old5', 'negotiate']);
  assert.equal(card.wrongChoices[4].qid, 'ex-bank:a');
  assert.equal(card.contexts.length, 5);
  assert.equal(card.contexts.filter((c) => c.sentence === cand.sentence).length, 1);
});

test('8. apply thẻ mới: không source, không nhãn lỗi sai, contexts[0].source đúng; cặp diễn đạt; từ chọn nhầm', () => {
  const s = state();
  const [cand] = run(s, wrongExercise(), { a: 'B' });
  const res = H.apply(s, cand, { meaning: 'hoàn tiền', source: { exerciseId: 'x' }, tags: ['lỗi sai'] }, { today: TODAY });
  const card = s.vocab.find((v) => v.id === res.id);
  assert.equal(res.created, true);
  assert.equal(card.source, null);
  assert.ok(!card.tags.includes('lỗi sai'));
  assert.equal(TA.vocab.isMistake(card), false);
  assert.equal(card.example, cand.sentence);
  assert.equal(card.date, TODAY);
  assert.equal(card.contexts[0].confirmed, true);
  assert.equal(card.contexts[0].source.kind, 'exam');
  assert.equal(card.contexts[0].source.id, 'ex-bank');
  assert.equal(card.wrongChoices[0].qid, 'ex-bank:a');

  assert.equal(cand.extraWrong.word, 'negotiate');
  const { id } = H.apply(s, cand.extraWrong, {}, { today: TODAY });
  const other = s.vocab.find((v) => v.id === id);
  assert.equal(other.word, 'negotiate');
  assert.equal(other.source, null);
  assert.equal(TA.vocab.isMistake(other), false);
  // câu điền đáp án đúng không chứa từ chọn nhầm: không làm ví dụ hay ngữ cảnh
  assert.equal(other.example, '');
  assert.equal((other.contexts || []).length, 0);
  assert.equal(other.note, 'Chọn nhầm thay cho “reimburse”');
  const filled = state();
  const own = H.apply(filled, cand.extraWrong, { example: 'They negotiate every contract.', note: 'ghi chú sẵn' }, { today: TODAY });
  const kept = filled.vocab.find((v) => v.id === own.id);
  assert.deepEqual([kept.example, kept.note, (kept.contexts || []).length], ['They negotiate every contract.', 'ghi chú sẵn', 0]);

  const pair = run(state(), exOf(P7), { q2: 'A' }).find((c) => c.type === 'pair');
  const p = state();
  const saved = H.apply(p, pair, {}, { today: TODAY });
  const made = p.vocab.find((v) => v.id === saved.id);
  assert.deepEqual([made.word, made.meaning, made.meaningLang, made.pos, made.note], ['In Building B', pair.pair.b, 'en', 'phr', 'Cặp diễn đạt']);
  assert.equal(made.contexts[0].sentence, pair.pair.b);
  assert.equal(TA.vocab.isMistake(made), false);
});

test('8b. từ chọn nhầm không kèm khi câu dạng từ hoặc từ không hợp lệ', () => {
  assert.equal(run(state(), exOf(P6), { q4: 'A' })[0].extraWrong, undefined, 'dạng từ');
  const ex = bank(q5('a', ['reimburse', 'since', 'postpone', 'attend'], 'A', 'We ___ travel expenses.'));
  assert.equal(run(state(), ex, { a: 'B' })[0].extraWrong, undefined, 'từ chức năng');
  const s = state();
  TA.known.add(s, 'negotiate', 'lookup', TODAY);
  assert.equal(run(s, wrongExercise(), { a: 'B' })[0].extraWrong, undefined, 'đã biết');
});

const rec = (media, over = {}) => ({
  id: 'd1', title: 'Bài nghe', media,
  segments: [
    { i: 0, start: 1, end: 4, text: 'Please submit the invoice to Mr. Bill before the deadline.' },
    { i: 1, start: 5, end: 8, text: 'The warehouse is closed today.' },
    { i: 2, start: 9, end: 12, text: 'Our budget was approved.' },
  ],
  overrides: {}, progress: {}, ...over,
});

test('9. chép chính tả: từ nội dung, only, extra, mốc người học sửa; TTS không có mốc', () => {
  const r = copy(rec({ kind: 'audio' }, {
    overrides: { 0: { start: 1.5, end: 4.5 } },
    progress: { 0: { wrong: ['the', 'invoice', 'bill', 'to'] }, 2: { wrong: ['budget'] } },
  }));
  const s = state();
  const got = H.fromDictation(s, r, { ...dicts, only: [0, 1], extra: { 0: new Set(['deadline']), 1: ['warehouse'] } });
  assert.deepEqual(wordsOf(got).sort(), ['deadline', 'invoice', 'warehouse']);
  const inv = got.find((c) => c.word === 'invoice');
  assert.deepEqual(JSON.parse(JSON.stringify(inv.source)), { kind: 'dictation', id: 'd1', title: 'Bài nghe', seg: 0, start: 1.5, end: 4.5 });
  assert.equal(inv.key, '0|invoice');
  assert.equal(inv.wrongs.length, 0);
  assert.equal(got.find((c) => c.word === 'warehouse').sentence, 'The warehouse is closed today.');
  const viaMap = H.fromDictation(s, r, { ...dicts, only: [1], extra: { missedBySeg: { 1: new Set(['warehouse']) } } });
  assert.deepEqual(wordsOf(viaMap), ['warehouse']);
  assert.deepEqual(wordsOf(H.fromDictation(s, r, { ...dicts, only: [2] })), ['budget']);
  const tts = H.fromDictation(s, copy(rec({ kind: 'tts' }, { progress: { 2: { wrong: ['budget'] } } })), dicts);
  assert.equal(tts[0].source.start, undefined);
  assert.equal(tts[0].source.end, undefined);
  const res = H.apply(s, inv, { meaning: 'hoá đơn' }, { today: TODAY });
  assert.equal(s.vocab.find((v) => v.id === res.id).contexts[0].source.kind, 'dictation');
});

/** Section giả đủ cho mount: innerHTML, hidden, thuộc tính data-harvest. */
function fakeRoot(key) {
  const section = { innerHTML: '', hidden: true, getAttribute: () => key };
  return { section, root: { querySelectorAll: () => [section] } };
}
/** Cú bấm giả vào nút mang data-hv-<name>="<value>". */
const click = (section, name, value, detail = 1) => section.onclick({
  detail, target: { closest: (sel) => (sel === `[data-hv-${name}]` ? { getAttribute: () => value } : null) },
});

test('10. khay: gập sẵn, có số lượng, không nút thêm tất cả; ẩn khi đang thi hoặc 0 ứng viên; bấm Thêm', async () => {
  const s = state();
  TA.store.get = () => s;
  TA.store.update = (fn) => fn(s);
  const ex = wrongExercise();
  const attempt = attemptOf(ex, { a: 'B' });
  const build = (c, l) => H.fromAttempt(s, ex, attempt, { core: c, learner: l });
  const cands = build(core, learner);
  const html = String(TA.harvestTray.view(cands, {}));
  assert.match(html, /<details[^>]*>\s*<summary[^>]*>Gợi ý từ từ bài này \(1\)<\/summary>/);
  assert.doesNotMatch(html.match(/<details[^>]*>/)[0], /\sopen/);
  assert.match(html, /data-hv-add=/);
  assert.match(html, /Thêm cả từ bạn đã chọn/);
  assert.doesNotMatch(html, /Thêm tất cả/);
  assert.equal(String(TA.harvestTray.view([], {})), '');

  assert.match(String(TA.harvestTray.render({ key: 'k1' })), /data-harvest="k1"/);
  assert.equal(TA.harvestTray.render({ key: 'k1', locked: true }), '');
  const router = TA.router;
  TA.router = { isExamLocked: () => true };
  assert.equal(TA.harvestTray.render({ key: 'k1' }), '');
  TA.router = router;

  const none = fakeRoot('k0');
  await TA.harvestTray.mount(none.root, {}, { key: 'k0', build: () => [] });
  assert.equal(none.section.hidden, true);

  const { root, section } = fakeRoot('k2');
  await TA.harvestTray.mount(root, {}, { key: 'k2', build });
  assert.equal(section.hidden, false);
  click(section, 'add', cands[0].key, 2);
  assert.equal(s.vocab.length, 0, 'bỏ qua cú bấm thứ hai của bấm đúp');
  click(section, 'add', cands[0].key);
  assert.equal(s.vocab.length, 1);
  assert.equal(s.vocab[0].word, 'reimburse');
  assert.ok(s.vocab[0].meaning, 'thẻ mới có nghĩa từ từ điển');
  assert.equal(TA.vocab.isMistake(s.vocab[0]), false);
  assert.match(section.innerHTML, /Đã thêm ✓/);
  click(section, 'extra', cands[0].key);
  assert.deepEqual([...s.vocab.map((v) => v.word)], ['reimburse', 'negotiate']);
  assert.notEqual(s.vocab[1].example, cands[0].sentence);
  assert.equal((s.vocab[1].contexts || []).length, 0);
  // từ chọn nhầm đã có thẻ từ trước thì không còn nút thêm
  assert.doesNotMatch(String(TA.harvestTray.view(build(core, learner), {})), /Thêm cả từ bạn đã chọn/);

  const pairs = run(state(), exOf(P7), { q2: 'A' }).filter((c) => c.type === 'pair');
  const pairHtml = String(TA.harvestTray.view(pairs, {}));
  assert.match(pairHtml, /Có thể là cặp diễn đạt/);
  assert.equal((pairHtml.match(/<input/g) || []).length, 2);
  assert.match(pairHtml, /Lưu cặp/);
  assert.match(pairHtml, />Bỏ</);
});

/** Khay trên DOM giả có vẽ lại trang: store.update không quiet thì thay phần tử khay và gọi mount lại, như router. */
async function liveTray(key, build) {
  const s = state();
  const page = { section: null, focused: 'body', route: true, toasts: [], done: null };
  const makeSection = () => {
    let text = '';
    let box = null;
    const section = {
      isConnected: true, hidden: true, getAttribute: () => key,
      get innerHTML() { return text; },
      set innerHTML(v) {
        text = v;
        box = /<details/.test(v) ? { open: /<details[^>]*\sopen/.test(v) } : null;
        if (page.focused.section === section) page.focused = 'body';
      },
      querySelector: (sel) => {
        if (sel === 'details') return box;
        return box && sel === 'summary' ? { focus() { if (section.isConnected) page.focused = { section, what: 'summary' }; } } : null;
      },
      querySelectorAll: () => text.split('<li ').slice(1).map((li) => {
        const id = /data-hv-row="([^"]*)"/.exec(li)[1];
        return {
          getAttribute: () => id,
          querySelector: () => (/<button/.test(li) ? { focus() { if (section.isConnected) page.focused = { section, what: id }; } } : null),
        };
      }),
    };
    return section;
  };
  const root = { querySelectorAll: () => (page.route ? [page.section] : []) };
  const show = () => {
    if (page.section) page.section.isConnected = false;
    page.section = page.route ? makeSection() : null;
    if (page.section) page.done = TA.harvestTray.mount(root, {}, { key, build: (c, l) => build(s, c, l) });
  };
  TA.store.get = () => s;
  TA.store.update = (fn, opts = {}) => { fn(s); if (!opts.quiet) show(); };
  TA.ui = { toast: (msg, opts = {}) => page.toasts.push({ msg, ...opts }) };
  show();
  await page.done;
  /** Mở khay rồi bấm, như người thật. */
  page.press = (name, value) => {
    const box = page.section.querySelector('details');
    box.open = true;
    box.ontoggle();
    page.focused = { section: page.section, what: 'clicked' };
    click(page.section, name, value);
  };
  page.undo = () => page.toasts.at(-1).action.run();
  page.leave = () => { page.route = false; show(); };
  page.back = async () => { page.route = true; show(); await page.done; };
  page.state = s;
  return page;
}

const wrongBuild = (s, core, learner) => { const ex = wrongExercise(); return H.fromAttempt(s, ex, attemptOf(ex, { a: 'B' }), { core, learner }); };

test('11. khay sống qua vẽ lại: Thêm hiện "Đã thêm ✓"; Hoàn tác tại chỗ trả nút Thêm, tiêu điểm trong khay', async () => {
  const p = await liveTray('live-add', wrongBuild);
  const [cand] = wrongBuild(p.state, core, learner);
  const first = p.section;
  p.press('add', cand.key);
  assert.equal(p.state.vocab.length, 1);
  assert.equal(p.section, first, 'không vẽ lại cả trang');
  assert.match(p.section.innerHTML, /Đã thêm ✓/);
  assert.notEqual(p.focused, 'body');
  p.undo();
  assert.equal(p.state.vocab.length, 0);
  assert.equal(p.section, first);
  assert.match(p.section.innerHTML, /data-hv-add=/);
  assert.doesNotMatch(p.section.innerHTML, /Đã thêm ✓/);
  assert.equal(p.focused.what, cand.key);
});

test('12. Thêm câu vào thẻ có sẵn và Lưu cặp: hiện "Đã thêm ✓", hoàn tác trả dữ liệu', async () => {
  const p = await liveTray('live-old', wrongBuild);
  const card = TA.vocab.add(p.state, { word: 'reimburse', meaning: 'hoàn tiền' });
  const [cand] = wrongBuild(p.state, core, learner);
  p.press('add', cand.key);
  assert.match(p.section.innerHTML, /Đã thêm ✓/);
  assert.equal(card.contexts.length, 1);
  p.undo();
  assert.equal((card.contexts || []).length, 0);
  assert.match(p.section.innerHTML, />Thêm câu vào thẻ</);

  const pairBuild = (s, c, l) => H.fromAttempt(s, exOf(P7), attemptOf(exOf(P7), { q2: 'A' }), { core: c, learner: l });
  const q = await liveTray('live-pair', pairBuild);
  const pair = pairBuild(q.state, core, learner).find((c) => c.type === 'pair');
  q.press('pair', pair.key);
  assert.equal(q.state.vocab.length, 1);
  assert.match(q.section.innerHTML, /Đã thêm ✓/);
  q.undo();
  assert.equal(q.state.vocab.length, 0);
  assert.match(q.section.innerHTML, /data-hv-pair=/);
});

test('13. Hoàn tác sau khi rời trang: vẽ lại trang đang mở; quay lại màn kết quả thì khay đúng trạng thái', async () => {
  const p = await liveTray('live-left', wrongBuild);
  const [cand] = wrongBuild(p.state, core, learner);
  p.press('add', cand.key);
  p.leave();
  let renders = 0;
  const update = TA.store.update;
  TA.store.update = (fn, opts = {}) => { if (!opts.quiet) renders++; update(fn, opts); };
  p.undo();
  assert.equal(renders, 1, 'trang khác phải được vẽ lại');
  assert.equal(p.state.vocab.length, 0);
  await p.back();
  assert.match(p.section.innerHTML, /data-hv-add=/);

  // Rời rồi quay lại trước khi bấm Hoàn tác: khay mới cũng phải bỏ "Đã thêm ✓"
  p.press('add', cand.key);
  p.leave();
  await p.back();
  assert.match(p.section.innerHTML, /Đã thêm ✓/);
  p.undo();
  assert.equal(p.state.vocab.length, 0);
  assert.doesNotMatch(p.section.innerHTML, /Đã thêm ✓/);
});

test('14. Bỏ: tiêu điểm về summary của khay', async () => {
  const two = (s, core, learner) => {
    const ex = bank(q5('a', ['reimburse', 'negotiate', 'postpone', 'attend'], 'A', 'We ___ travel expenses.'),
      q5('b', ['invoice', 'receipt', 'budget', 'agenda'], 'B', 'Please keep your ___ for the refund.'));
    return H.fromAttempt(s, ex, attemptOf(ex, { a: 'B', b: 'A' }), { core, learner });
  };
  const p = await liveTray('live-drop', two);
  p.press('drop', two(p.state, core, learner)[0].key);
  assert.equal(p.focused.what, 'summary');
});
