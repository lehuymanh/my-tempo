/**
 * Lưu trữ học từ vựng (đặc tả nâng cấp mục 3; đặc tả Từ điển mục 6.3): knownWords, settings.vocabUpgrade,
 * trường mới trên vocab[], câu ngữ cảnh, sao lưu cũ. SCHEMA giữ 4.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/known-words.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js', 'js/domain/backup.js',
];
class FakeReader {
  readAsArrayBuffer(f) { this.result = new TextEncoder().encode(f.text).buffer; this.onload(); }
}
function load({ without = [] } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, TextDecoder, FileReader: FakeReader, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of FILES.filter((x) => !without.includes(x))) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const sorted = (o) => Object.keys(o).sort();

test('SCHEMA giữ 4; mặc định có knownWords và vocabUpgrade đủ 12 khoá', () => {
  const TA = load();
  assert.equal(TA.store.SCHEMA, 4);
  const d = TA.store.defaults();
  assert.deepEqual(plain(d.knownWords), { words: {} });
  assert.deepEqual(plain(d.settings.vocabUpgrade), {
    onboarding15s: true, burySiblings: true, autoPauseNewAt: 40, leechLapses: 8, tiersEnabled: true, typingInTier3: true,
    teachMeHint: true, examBudgetMode: 'auto', vacationUntil: '', easyDays: [], lookupInline: true, slashReading: false,
  });
});

test('cleanSettings vocabUpgrade: sai kiểu về mặc định, số bị kẹp, easyDays lọc trùng, giá trị đúng giữ nguyên', () => {
  const TA = load();
  const clean = (vocabUpgrade) => plain(TA.store.migrate({ version: 4, settings: { vocabUpgrade } }).settings.vocabUpgrade);
  const def = plain(TA.store.defaultSettings().vocabUpgrade);
  for (const bad of [undefined, null, 'x', [], 5]) assert.deepEqual(clean(bad), def, JSON.stringify(bad));
  const wrong = clean({
    onboarding15s: 'no', burySiblings: 0, autoPauseNewAt: '40', leechLapses: NaN, tiersEnabled: null, typingInTier3: 1, teachMeHint: 'false',
    examBudgetMode: 'maybe', vacationUntil: '31/12/2026', easyDays: 'CN', lookupInline: undefined, slashReading: 'yes', khoaLa: 1,
  });
  assert.deepEqual(wrong, def);
  const good = {
    onboarding15s: false, burySiblings: false, autoPauseNewAt: 0, leechLapses: 12, tiersEnabled: false, typingInTier3: false,
    teachMeHint: false, examBudgetMode: 'off', vacationUntil: '2027-01-05', easyDays: [0, 6], lookupInline: false, slashReading: true,
  };
  assert.deepEqual(clean(good), good);
  assert.equal(clean({ autoPauseNewAt: -3 }).autoPauseNewAt, 0);
  assert.equal(clean({ autoPauseNewAt: 9999 }).autoPauseNewAt, 500);
  assert.equal(clean({ leechLapses: 1 }).leechLapses, 3);
  assert.equal(clean({ leechLapses: 99 }).leechLapses, 20);
  assert.equal(clean({ leechLapses: 7.6 }).leechLapses, 8);
  assert.deepEqual(clean({ easyDays: [6, 0, 6, 7, -1, 1.5, '2', 3] }).easyDays, [6, 0, 3]);
});

test('TA.known: khoá giữ dấu; thêm, xoá, bật tắt, đếm; chặn khoá nguy hiểm', () => {
  const TA = load();
  const K = TA.known;
  assert.equal(K.key('  RÉSUMÉ '), 'résumé');
  assert.equal(K.key('Re\u0301sume\u0301'), 'résumé');
  assert.notEqual(K.key('résumé'), K.key('resume'));
  const st = TA.store.defaults();
  assert.equal(K.add(st, 'Résumé', 'probe', '2026-12-01'), true);
  assert.equal(K.has(st, 'résumé'), true);
  assert.equal(K.has(st, 'resume'), false);
  assert.deepEqual(plain(st.knownWords.words), { résumé: { at: '2026-12-01', src: 'probe' } });
  assert.equal(K.toggle(st, 'resume', 'la'), true);
  assert.equal(st.knownWords.words.resume.src, 'lookup');
  assert.match(st.knownWords.words.resume.at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(K.count(st), 2);
  assert.equal(K.toggle(st, 'resume'), false);
  assert.equal(K.remove(st, 'Résumé'), true);
  assert.equal(K.remove(st, 'Résumé'), false);
  assert.equal(K.count(st), 0);
  for (const bad of ['', '   ', 'x'.repeat(61), '__proto__', 'Constructor', 'prototype']) {
    assert.equal(K.add(st, bad, 'lookup', '2026-12-01'), false, bad);
    assert.equal(K.has(st, bad), false, bad);
    assert.equal(K.toggle(st, bad), false, bad);
  }
  assert.equal(K.add(st, 'abc', 'lookup', '01/12/2026'), false);
  assert.equal(K.count(st), 0);
  const old = { vocab: [] };   // trạng thái chưa có vùng này
  assert.equal(K.has(old, 'abc'), false);
  assert.equal(K.count(old), 0);
  assert.equal(K.add(old, 'abc', 'exam', '2026-12-01'), true);
  assert.equal(K.count(old), 1);
});

const DIRTY = () => JSON.parse(`{
  "probeDoneAt": "2026-12-01",
  "words": {
    "": { "at": "2026-12-01", "src": "probe" },
    "${'x'.repeat(61)}": { "at": "2026-12-01", "src": "probe" },
    "__proto__": { "at": "2026-12-01", "src": "probe" },
    "constructor": { "at": "2026-12-01", "src": "probe" },
    "prototype": { "at": "2026-12-01", "src": "probe" },
    " Résumé ": { "at": "2026-12-01", "src": "review", "extra": 1 },
    "resume": { "at": "2026-12-02", "src": "lạ" },
    "bad-date": { "at": "2026-02-30", "src": "probe" },
    "no-date": { "src": "probe" },
    "not-object": "2026-12-01"
  }
}`);
const CLEANED = { probeDoneAt: '2026-12-01', words: { résumé: { at: '2026-12-01', src: 'review' }, resume: { at: '2026-12-02', src: 'lookup' } } };

test('cleanKnown: bỏ khoá rỗng, dài, nguy hiểm, ngày hỏng; src lạ thành lookup; có hay không known-words.js đều như nhau', () => {
  const TA = load();
  assert.deepEqual(plain(TA.known.clean(DIRTY())), CLEANED);
  assert.deepEqual(plain(TA.store.migrate({ version: 4, knownWords: DIRTY() }).knownWords), CLEANED);
  const bare = load({ without: ['js/domain/known-words.js'] });
  assert.equal(bare.known, undefined);
  assert.deepEqual(plain(bare.store.migrate({ version: 4, knownWords: DIRTY() }).knownWords), CLEANED);
  for (const x of [undefined, null, 'x', [], { words: [] }, { words: null }]) {
    assert.deepEqual(plain(bare.store.migrate({ version: 4, knownWords: x }).knownWords.words), {});
    assert.deepEqual(plain(TA.store.migrate({ version: 4, knownWords: x }).knownWords.words), {});
  }
});

test('cleanKnown: quá 20.000 mục thì giữ 20.000 mục mới nhất', () => {
  const TA = load();
  const words = {};
  for (let i = 0; i < 20005; i++) words[`w${i}`] = { at: i < 5 ? '2020-01-01' : '2026-01-01', src: 'probe' };
  for (const T of [TA, load({ without: ['js/domain/known-words.js'] })]) {
    const out = T.store.migrate({ version: 4, knownWords: { words: plain(words) } }).knownWords.words;
    assert.equal(Object.keys(out).length, 20000);
    assert.ok(!('w0' in out) && !('w4' in out) && 'w5' in out && 'w20004' in out);
  }
  const st = { knownWords: { words: plain(TA.known.clean({ words }).words) } };
  assert.equal(TA.known.add(st, 'moi', 'lookup', '2026-12-31'), true);
  assert.equal(TA.known.count(st), 20000);
  assert.equal(TA.known.has(st, 'moi'), true);
});

const migrateCard = (TA, card) => plain(TA.store.migrate({ version: 4, vocab: [{ id: 'w1', word: 'address', ...card }] }).vocab[0]);

test('trường mới trên vocab[]: giá trị hỏng bị sửa hoặc bỏ, khoá lạ giữ nguyên', () => {
  const TA = load();
  const long = 'x'.repeat(400);
  const out = migrateCard(TA, {
    senseTag: `  ${long}  `, introDone: 'yes', hardFlag: 1, tier: 4, khoaLa: { a: 1 },
    leech: { flaggedAt: 'hôm qua', note: long, clinicCount: -2.5, paused: 'no', x: 1 },
    wrongChoices: [null, { word: '' }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ word: `w${i}`, part: 5, qid: `q${i}`, at: '2026-12-01', y: 1 }))],
    badContexts: [1, '', long, ...Array.from({ length: 25 }, (_, i) => `câu ${i}`)],
  });
  assert.equal(out.senseTag, 'x'.repeat(40));
  assert.ok(!('introDone' in out) && !('hardFlag' in out) && !('tier' in out));
  assert.deepEqual(out.khoaLa, { a: 1 });
  assert.deepEqual(out.leech, { note: 'x'.repeat(300), clinicCount: 0, paused: false });
  assert.deepEqual(out.wrongChoices.map((x) => x.word), ['w2', 'w3', 'w4', 'w5', 'w6']);
  assert.deepEqual(out.wrongChoices[0], { word: 'w2', part: 5, qid: 'q2', at: '2026-12-01' });
  assert.equal(out.badContexts.length, 20);
  assert.equal(out.badContexts[19], 'câu 24');
  const gone = migrateCard(TA, { senseTag: 5, leech: 'x', contexts: {}, wrongChoices: 'x', badContexts: 3 });
  assert.deepEqual(sorted(gone), ['id', 'word']);
});

test('thẻ đã sạch giữ nguyên từng byte, kể cả thứ tự khoá', () => {
  const TA = load();
  const card = {
    id: 'w1', word: 'address', senseTag: 'diễn văn', introDone: false, hardFlag: true, tier: 2,
    leech: { paused: true, clinicCount: 1, note: 'mẹo\nhai dòng', flaggedAt: '2026-12-01' },
    contexts: [{ at: '2026-12-01', confirmed: true, sentence: 'They address the board.', translation: '',
      source: { origin: 'auto', kind: 'press', url: 'https://www.gov.uk/news/x', outlet: 'GOV.UK', title: 'News', published: '2026-11-30', license: 'OGL-3.0' } },
    { sentence: 'Q.', translation: 'D.', source: { kind: 'exam', id: 'ex1', part: 5, qid: 'q101' }, confirmed: false, at: '2026-12-02' },
    { sentence: 'Audio.', source: { kind: 'dictation', id: 'd1', seg: 0, start: 1.5, end: 3 }, confirmed: false, at: '2026-12-02' }],
    wrongChoices: [{ at: '2026-12-01', word: 'attend', part: 5, qid: 'q1' }],
    cards: { context: { due: '2027-01-01', stability: 3 } }, badContexts: ['a b'],
  };
  const out = TA.store.migrate({ version: 4, vocab: [plain(card)] }).vocab[0];
  assert.equal(JSON.stringify(out), JSON.stringify(card));
});

test('contexts[].source: kind lạ thành user; url chỉ https, auto chỉ www.gov.uk; license, origin, published làm sạch', () => {
  const TA = load();
  const src = (source) => migrateCard(TA, { contexts: [{ sentence: 'S.', source }] }).contexts[0].source;
  assert.equal(src({ kind: 'blog' }).kind, 'user');
  assert.equal(src({ kind: 'press' }).kind, 'press');
  assert.equal(src('x'), undefined);
  for (const url of ['http://example.com/a', 'javascript:alert(1)', 'data:text/html,x', 'file:///c/x', `https://example.com/${'a'.repeat(2000)}`, 'https://exa mple.com', 12]) {
    const s = src({ kind: 'press', url, outlet: 'X' });
    assert.ok(!('url' in s), String(url).slice(0, 40));
    assert.equal(s.outlet, 'X', 'bỏ riêng url, giữ phần còn lại');
  }
  assert.equal(src({ kind: 'press', origin: 'pasted', url: 'https://example.com/a' }).url, 'https://example.com/a');
  assert.equal(src({ kind: 'press', origin: 'auto', url: 'https://www.gov.uk/a' }).url, 'https://www.gov.uk/a');
  for (const url of ['https://example.com/a', 'https://www.gov.uk.evil.com/a', 'https://www.gov.uk@evil.com/a', 'https://evil.com/?https://www.gov.uk']) {
    assert.ok(!('url' in src({ kind: 'press', origin: 'auto', url })), url);
  }
  const s = src({ kind: 'press', origin: 'auto', outlet: ` A\u0000\u0007  B ${'o'.repeat(100)}`, title: 't'.repeat(200), published: '30/11/2026', license: 'CC0', evil: 1 });
  assert.equal(s.outlet.length, 80);
  assert.ok(s.outlet.startsWith('A B o'));
  assert.equal(s.title.length, 160);
  assert.deepEqual(sorted(s), ['kind', 'origin', 'outlet', 'title']);
  assert.equal(src({ kind: 'press', origin: 'pasted', license: 'OGL-3.0', published: '2026' }).license, undefined);
  assert.equal(src({ kind: 'press', origin: 'pasted', published: '2026' }).published, '2026');
  assert.equal(src({ kind: 'press', origin: 'auto', license: 'OGL-3.0' }).license, 'OGL-3.0');
  assert.equal(src({ kind: 'press', origin: 'robot' }).origin, undefined);
});

test('contexts trong normalize: bỏ câu rỗng, cắt 260, tối đa 5 (bỏ câu chưa duyệt cũ nhất trước)', () => {
  const TA = load();
  const c = (n, confirmed, day = n) => ({ sentence: `Câu ${n}.`, confirmed, at: `2026-12-0${day}` });
  const out = migrateCard(TA, { contexts: [null, { sentence: '   ' }, 'x', c(1, true), c(2, false), c(3, false), c(4, true), c(5, false), c(6, true), c(7, false)] });
  assert.deepEqual(out.contexts.map((x) => x.sentence), ['Câu 1.', 'Câu 4.', 'Câu 5.', 'Câu 6.', 'Câu 7.']);
  const long = migrateCard(TA, { contexts: [{ sentence: 'a'.repeat(300), translation: 'b'.repeat(300), confirmed: 'yes', at: 'x' }] }).contexts[0];
  assert.equal(long.sentence.length, 260);
  assert.equal(long.translation.length, 260);
  assert.equal(long.confirmed, false);
  assert.ok(!('at' in long));
});

test('addContext: chuẩn hoá, gộp trùng câu, đầy 5 thì bỏ câu chưa duyệt cũ nhất rồi mới tới câu đã duyệt', () => {
  const TA = load();
  const V = TA.vocab;
  const card = { id: 'w1', word: 'address', createdAt: '2026-01-01T00:00:00.000Z' };
  const add = (sentence, extra) => V.addContext(card, { sentence, ...extra });
  assert.equal(add('  '), null);
  assert.equal(V.addContext(null, { sentence: 'x' }), null);
  assert.deepEqual(plain(add('We  address it.', { at: '2026-12-01' })), { added: true, max: 5 });
  assert.deepEqual(plain(add('we address   IT.', { translation: 'Xử lý.', confirmed: true, source: { kind: 'lookup' } })), { added: false, max: 5 });
  assert.equal(card.contexts.length, 1);
  assert.equal(card.contexts[0].confirmed, true);
  assert.equal(card.contexts[0].translation, 'Xử lý.');
  assert.equal(card.contexts[0].source.kind, 'lookup');
  add('We address it.', {});
  assert.equal(card.contexts[0].confirmed, true, 'gặp lại không hạ cờ đã duyệt');
  assert.equal(card.contexts[0].translation, 'Xử lý.');
  assert.ok(card.updatedAt > card.createdAt);

  card.contexts = [];
  add('A', { confirmed: true, at: '2026-12-01' });
  add('B', { at: '2026-12-02' });
  add('C', { at: '2026-12-03' });
  add('D', { confirmed: true, at: '2026-12-04' });
  add('E', { confirmed: true, at: '2026-12-05' });
  const names = () => card.contexts.map((x) => x.sentence).join('');
  add('F', { at: '2026-12-06' });
  assert.equal(names(), 'ACDEF', 'bỏ B: câu chưa duyệt cũ nhất');
  add('G', { confirmed: true, at: '2026-12-07' });
  assert.equal(names(), 'ADEFG', 'bỏ C');
  add('H', { confirmed: true, at: '2026-12-08' });
  assert.equal(names(), 'ADEGH', 'bỏ F');
  add('I', { at: '2026-12-09' });
  assert.equal(names(), 'DEGHI', 'hết câu chưa duyệt: bỏ câu đã duyệt cũ nhất, câu mới vẫn được giữ');
});

test('addContext: trình duyệt (localStorage) quá 7 MB thì mỗi từ chỉ giữ 2 câu; chế độ máy chủ không giới hạn thêm', () => {
  const TA = load();
  const card = { id: 'w1', word: 'a' };
  const fill = () => { card.contexts = []; let r; for (const s of ['A', 'B', 'C', 'D']) r = TA.vocab.addContext(card, { sentence: s, at: '2026-12-01' }); return r; };
  const big = 7 * 1024 * 1024 + 2;
  TA.storage.main.bytes = () => big;
  assert.deepEqual(plain(fill()), { added: true, max: 2 });
  assert.equal(card.contexts.map((x) => x.sentence).join(''), 'CD');
  TA.storage.main.bytes = () => 7 * 1024 * 1024;
  assert.equal(fill().max, 5);
  TA.storage.main = { name: 'server', bytes: () => big };
  assert.equal(fill().max, 5);
  TA.storage.main = { name: 'localStorage', bytes() { throw new Error('bị chặn'); } };
  assert.equal(fill().max, 5);
});

test('addWrongChoice: tối đa 5, bỏ cũ nhất; mục rỗng bị từ chối', () => {
  const TA = load();
  const card = { id: 'w1', word: 'a' };
  assert.equal(TA.vocab.addWrongChoice(card, { word: ' ' }), false);
  assert.ok(!('wrongChoices' in card));
  for (let i = 1; i <= 7; i++) assert.equal(TA.vocab.addWrongChoice(card, { word: `w${i}`, part: 5, qid: `q${i}` }), true);
  assert.equal(card.wrongChoices.map((x) => x.word).join(), 'w3,w4,w5,w6,w7');
  assert.match(card.wrongChoices[0].at, /^\d{4}-\d{2}-\d{2}$/);
});

const OLD_BACKUP = () => ({
  version: 4,
  settings: { dailyNewLimit: 12, speech: { accent: 'uk' } },
  vocab: [{
    id: 'w1', word: 'agenda', meaning: 'chương trình', date: '2026-10-01',
    srs: { due: '2027-01-09', interval: 30, ease: 2.5, reps: 6, lapses: 1, stability: 31.25, difficulty: 4.5, last: '2026-12-10' },
    cards: { rev: { due: '2027-01-02', stability: 12.5, reps: 3 }, listen: { due: '2026-12-31', reps: 1 } },
  }],
  reviewLog: [{ t: 1, c: 'w1', g: 3 }],
  daily: { '2026-12-10': { rv: 1 } },
});

test('sao lưu bản cũ: giữ nguyên srs, cards, reviewLog; điền phần còn thiếu bằng mặc định', () => {
  const TA = load();
  const old = OLD_BACKUP();
  const out = plain(TA.store.migrate(OLD_BACKUP()));
  assert.deepEqual(out.vocab, old.vocab);
  assert.deepEqual(out.reviewLog, old.reviewLog);
  assert.deepEqual(out.knownWords, { words: {} });
  assert.equal(out.settings.vocabUpgrade.autoPauseNewAt, 40);
  assert.equal(out.settings.dailyNewLimit, 12);
});

test('backup.parse: knownWords có mặt mà không phải đối tượng thì từ chối; thiếu hoặc đúng thì nhận', async () => {
  const TA = load();
  const file = (data) => ({ text: JSON.stringify({ app: 'nhip-toeic', schema: 4, data }) });
  for (const knownWords of [null, [], 'x', 3, true]) {
    await assert.rejects(TA.backup.parse(file({ ...OLD_BACKUP(), knownWords })), /từ đã biết.*Dữ liệu hiện tại được giữ nguyên/, JSON.stringify(knownWords));
  }
  assert.equal((await TA.backup.parse(file(OLD_BACKUP()))).summary.vocab, 1);
  assert.equal((await TA.backup.parse(file({ ...OLD_BACKUP(), knownWords: { words: {} } }))).summary.vocab, 1);
});
