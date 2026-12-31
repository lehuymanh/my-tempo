/**
 * Dữ liệu từ điển: meaningLang, viSource và nguồn mới, fillMode, ghi công IPA, câu dán (BB-5, BB-6), phiên âm resume.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadDomain, plain } from '../lib/domain-loader.mjs';
import { ROOT } from '../lib/content.mjs';
import { loadCore, lookupCore } from '../lib/dict-core.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js', 'js/domain/dict-rank.js', 'js/domain/dict.js',
];
const TA = loadDomain(FILES);
const V = TA.vocab;
const state = () => TA.store.defaults();

test('meaningLang: add giữ "en"; addSense nối nghĩa Việt thì xoá', () => {
  const s = state();
  const card = V.add(s, { word: 'agenda', meaning: 'a list of things to do', meaningLang: 'en' });
  assert.equal(card.meaningLang, 'en');
  assert.ok(!('meaningLang' in V.add(s, { word: 'memo', meaning: 'bản ghi nhớ' })));
  assert.ok(!('meaningLang' in V.add(s, { word: 'blank', meaning: '', meaningLang: 'en' })));
  assert.equal(V.addSense(s, card, { vi: '', ref: 'p001_w01' }), 0);
  assert.equal(card.meaningLang, 'en', 'không thêm nghĩa thì giữ');
  assert.equal(V.addSense(s, card, { vi: 'chương trình nghị sự' }), 1);
  assert.ok(!('meaningLang' in card));
});

test('meaningLang: nhập tệp chế độ fill điền nghĩa Việt thì xoá', () => {
  const s = state();
  const card = V.add(s, { word: 'agenda', meaning: '' });
  card.meaningLang = 'en'; // còn sót từ lần điền trước
  V.importRows(s, [{ word: 'agenda', meaning: 'chương trình' }], { duplicateMode: 'fill' });
  assert.equal(card.meaning, 'chương trình');
  assert.ok(!('meaningLang' in card));
  const en = V.add(s, { word: 'memo', meaning: '' });
  V.importRows(s, [{ word: 'memo', meaning: 'a short note', meaningLang: 'en' }], { duplicateMode: 'fill' });
  assert.equal(en.meaningLang, 'en');
  V.importRows(s, [{ word: 'memo', meaning: 'bản ghi nhớ' }], { duplicateMode: 'fill' });
  assert.deepEqual([en.meaning, en.meaningLang], ['a short note', 'en'], 'ô đã có thì fill không đụng');
});

test('dictOf: giữ viSource và hai nguồn mới', () => {
  const d = plain(V.dictOf({ dict: { senses: [
    { pos: 'n', en: 'a bill', vi: 'hoá đơn', source: 'oewn', viSource: 'wiktionary' },
    { pos: 'n', vi: 'hoá đơn', source: 'nhip-toeic' },
    { pos: 'n', en: 'a document', vi: 'chứng từ', source: 'wikidata', viSource: 'bịa' },
    { pos: 'n', en: 'a list', source: 'oewn', viSource: 'wikidata' },
  ] } }));
  assert.deepEqual(d.senses.map((x) => [x.source, x.viSource]), [['oewn', 'wiktionary'], ['nhip-toeic', undefined], ['wikidata', undefined], ['oewn', undefined]]);
});

test('dictOf: trần đọc 30/30/20 giữ nguyên, thẻ cũ 30 nghĩa không bị cắt', () => {
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const old = {
    senses: many(30, (i) => ({ pos: 'n', en: `sense ${i} ${'x'.repeat(200)}`, source: 'oewn' })),
    synonyms: many(30, (i) => `syn${i}`),
    collocations: many(30, (i) => ({ text: `colloc ${i}`, source: 'datamuse' })),
    examples: many(20, (i) => ({ en: `Example ${i}.`, source: 'oewn' })),
  };
  const s = state();
  const card = V.add(s, { word: 'issue', meaning: 'vấn đề', dict: old });
  assert.deepEqual([card.dict.senses.length, card.dict.synonyms.length, card.dict.collocations.length, card.dict.examples.length], [30, 30, 30, 20]);
  assert.equal(card.dict.senses[29].en, old.senses[29].en, 'không cắt chữ theo trần mới');
  const back = TA.store.migrate(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(plain(back.vocab[0].dict), old);
});

test('Schema nội dung khớp danh sách nguồn của ứng dụng', () => {
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/schema/session.schema.json'), 'utf8'));
  const card = schema.properties.vocab.items.properties;
  const dict = card.dict.properties;
  const sources = plain(V.DICT_SOURCES);
  assert.ok(sources.includes('nhip-toeic') && sources.includes('wikidata'));
  assert.deepEqual(dict.senses.items.properties.source.enum, sources);
  assert.deepEqual(dict.senses.items.properties.viSource.enum, sources);
  assert.deepEqual(dict.forms.properties.source.enum, ['agid', ...sources]);
  assert.deepEqual(dict.collocations.items.properties.source.enum, sources);
  assert.deepEqual(dict.examples.items.properties.source.enum, sources);
  for (const k of ['ipaSource', 'ipa2Source']) assert.deepEqual(card[k].enum, ['wiktionary', 'cmudict', 'britfone'], k);
});

test('fillMode: mặc định "vi", "en" sống qua cleanSettings, giá trị lạ về "vi"', () => {
  assert.equal(state().settings.dict.fillMode, 'vi');
  const load = (dict) => TA.store.migrate({ version: 4, settings: { dict } }).settings.dict;
  assert.deepEqual(plain(load({ online: true, autoLookup: false, fillMode: 'en' })), { online: true, autoLookup: false, fillMode: 'en' });
  assert.equal(load({ fillMode: 'fr' }).fillMode, 'vi');
  assert.equal(load({ online: true }).fillMode, 'vi', 'dữ liệu cũ chưa có khoá');
  assert.equal(load(load({ fillMode: 'en' })).fillMode, 'en');
});

test('ipaCredits: đếm riêng từng nguồn, tính cả giọng còn lại', () => {
  const s = state();
  V.add(s, { word: 'a', meaning: 'x', ipa: '/a/', ipaSource: 'wiktionary' });
  V.add(s, { word: 'b', meaning: 'x', ipa: '/b/', ipaSource: 'cmudict', ipa2: '/b2/', ipa2Source: 'britfone' });
  V.add(s, { word: 'c', meaning: 'x', ipa: '/c/', ipaSource: 'britfone', ipa2: '/c2/', ipa2Source: 'britfone' });
  V.add(s, { word: 'd', meaning: 'x', ipa: '/d/' });
  assert.deepEqual(plain(V.ipaCreditsBySource(s)), { wiktionary: 1, cmudict: 1, britfone: 2 });
  assert.equal(V.ipaCredits(s), 1, 'không nói nguồn: Wiktionary như cũ');
  assert.equal(V.ipaCredits(s, 'britfone'), 2);
  assert.equal(plain(V.contentMedia({ ipa: '/b/', ipaSource: 'cmudict' })).ipaSource, 'cmudict');
});

test('BB-5: câu dán không chứa dạng từ đích vẫn lưu, không làm thẻ điền chỗ trống', () => {
  const s = state();
  const card = V.add(s, { word: 'invoice', meaning: 'hoá đơn' });
  const sentence = 'The finance team sends every bill at the end of the month.';
  const res = V.addContext(card, { sentence, confirmed: true, source: { kind: 'press', origin: 'pasted', url: 'https://www.ft.com/x', outlet: 'Financial Times', published: '2026' } });
  assert.equal(res.added, true);
  assert.deepEqual(plain(card.contexts[0].source), { kind: 'press', origin: 'pasted', url: 'https://www.ft.com/x', outlet: 'Financial Times', published: '2026' });
  card.example = sentence;
  assert.equal(V.cloze(card.example, card.word), null);
  assert.equal(V.extraOk(card, 'cloze'), false);
  assert.equal(TA.dictRank.acceptExample(card.contexts[0], { forms: ['invoice'] }).ok, true, 'câu người học dán được miễn lọc');
});

test('BB-6: câu thứ 6 vào contexts[] bỏ câu chưa duyệt cũ nhất, hết loại đó mới bỏ câu đã duyệt cũ nhất', () => {
  const card = V.add(state(), { word: 'memo', meaning: 'bản ghi nhớ' });
  const push = (sentence, confirmed, at) => V.addContext(card, { sentence, confirmed, at });
  push('duyệt cũ', true, '2026-01-01');
  push('chưa duyệt cũ', false, '2026-02-01');
  push('chưa duyệt mới', false, '2026-03-01');
  push('duyệt hai', true, '2026-04-01');
  push('duyệt ba', true, '2026-05-01');
  const names = () => plain(card.contexts.map((c) => c.sentence));
  push('dán sáu', true, '2026-06-01');
  assert.deepEqual(names(), ['duyệt cũ', 'chưa duyệt mới', 'duyệt hai', 'duyệt ba', 'dán sáu']);
  push('dán bảy', true, '2026-07-01');
  assert.deepEqual(names(), ['duyệt cũ', 'duyệt hai', 'duyệt ba', 'dán sáu', 'dán bảy']);
  push('dán tám', true, '2026-08-01');
  assert.deepEqual(names(), ['duyệt hai', 'duyệt ba', 'dán sáu', 'dán bảy', 'dán tám']);
});

const MINI = { v: 1, w: {
  resume: { p: ['v', 'n'], g: { v: ['take up again'], n: ['a summary'] }, pr: { us: ['rɪˈzuːm', 'ˈrezəˌmeɪ'], uk: ['rɪzˈjuːm', 'ˈrezəˌmeɪ'] } },
  'résumé': { p: ['n'], g: { n: ['a summary'] }, pr: { ukw: ['rezjʊmeɪ'] } },
  survey: { p: ['v', 'n'], g: { v: ['look over'] }, pr: { us: ['sərˈveɪ', 'ˈsɜːrveɪ'] } },
  cafe: { p: ['n', 'v'], g: { n: ['a small restaurant'] }, pr: { us: ['kəˈfeɪ', 'kæˈfeɪ'] } },
  'café': { p: ['n'], g: { n: ['a small restaurant'] } },
} };
const pron = (word, pos = '') => plain(TA.dict.lookupCore(word, pos, MINI).pron);

test('resume: động từ không nhận phiên âm của résumé; từ khác không đổi', () => {
  assert.deepEqual(pron('resume', 'v'), { us: ['/rɪˈzuːm/'], uk: ['/rɪzˈjuːm/'] });
  assert.deepEqual(pron('resume'), { us: ['/rɪˈzuːm/'], uk: ['/rɪzˈjuːm/'] }, 'không nói từ loại: đầu mục là động từ');
  assert.equal(pron('resume', 'n').us.length, 2, 'danh từ giữ cả hai');
  assert.equal(pron('survey', 'v').us.length, 2, 'không có mục cùng chữ khác dấu');
  assert.equal(pron('cafe', 'v').us.length, 2, 'lọc hết thì giữ nguyên');
  assert.deepEqual(plain(TA.dict.pronOf('resume', 'us', MINI)).length, 2, 'nhân chứng kiểm chéo giữ đủ');

  // Đường máy chủ: lõi Node chưa lọc, buildView tự lọc
  const view = plain(TA.dictRank.buildView({ core: lookupCore(MINI, 'resume', 'v'), pos: 'v' }));
  assert.deepEqual([view.pron.us, view.pron.uk, view.pron.safe], ['/rɪˈzuːm/', '/rɪzˈjuːm/', true]);
  assert.deepEqual(view.pron.byPos.n, { us: '', uk: '', safe: false }, 'danh từ: không đoán');
  const offline = plain(TA.dictRank.buildView({ core: TA.dict.lookupCore('resume', 'v', MINI), pos: 'v' }));
  assert.deepEqual(offline.pron.byPos, view.pron.byPos);
});

const real = loadCore();
test('resume trên lõi thật: phiên âm động từ không còn đuôi /meɪ/', { skip: real ? false : 'chưa có data/tu-dien-loi.js' }, () => {
  const p = plain(TA.dict.lookupCore('resume', 'v', real).pron);
  assert.ok(p.us.length && p.uk.length);
  assert.ok([...p.us, ...p.uk].every((x) => !/meɪ\/$/.test(x)), JSON.stringify(p));
});
