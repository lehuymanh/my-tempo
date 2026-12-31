/**
 * Lõi từ điển offline (dict-build.mjs, dict-core.mjs) và kiểm tra data/tu-dien-loi.js đã commit; không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import {
  parseCsv, lemmaKey, parseCefr, parseGoogleBooks, parseWordList, parse2of12id, parseAgid, coreForms, loadWordNet, sameFamily,
  parseCmudict, parseBritfone, build, locate, SOURCES, SOURCE_HOSTS,
} from '../dict-build.mjs';
import { parseCore, serializeCore, loadCore, lookupCore, formsOf, familyOf, levelOf, pronOf, entryOf, inflectionIndex, CORE_FILE } from '../lib/dict-core.mjs';
import { validateIpa } from '../lib/ipa.mjs';
import { createClient, fixtureFetch } from '../lib/wikimedia.mjs';
import { ROOT, check } from '../lib/content.mjs';
import { parseWiktionaryEntry, parseViWiktionary, fromDatamuse, mergeDict, dictProblems, headForms, stripMarkup, posMismatch } from '../lib/dict.mjs';

const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), p));
const put = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

test('Từ điển, bộ dựng: CSV có ngoặc kép, khoá lemma, CEFR (biến thể a/b, mức thấp nhất), Google Books, danh sách TSL', () => {
  assert.deepEqual(parseCsv('a,"b, c",d\r\n"x ""y""",,z\n'), [['a', 'b, c', 'd'], ['x "y"', '', 'z']]);
  assert.equal(lemmaKey(' Take  Over '), 'take over');
  assert.equal(lemmaKey('a.m.'), '', 'chỉ chữ cái, nháy, gạch nối, dấu cách');
  assert.equal(lemmaKey('don’t'), "don't");
  const cefr = parseCefr('headword,pos,CEFR\nrecord,noun,A2\nrecord,verb,B1\nanalyze/analyse,verb,B1\nthe,determiner,A1\nx,noun,Z9\n');
  assert.deepEqual([cefr.get('record').level, [...cefr.get('record').pos]], ['A2', ['n', 'v']]);
  assert.ok(cefr.has('analyse') && cefr.has('analyze'));
  assert.deepEqual([...cefr.get('the').pos], [], 'từ chức năng: không có từ loại của thẻ');
  assert.ok(!cefr.has('x'));
  const gb = parseGoogleBooks('ngram,freq,cumshare\nthe,9,0.1\nLondon,8,0.2\nyears,7,0.3\n');
  assert.deepEqual([...gb], [['the', 1], ['years', 3]], 'bỏ hàng viết hoa (tên riêng), hạng theo vị trí');
  const tsl = parseWordList(Buffer.from('TSL 1.2\nLemma,SFI,U\ninvoice,60.1,9\nreimburse*,55,8\n'), 'TSL_1.2_stats.csv');
  assert.deepEqual([...tsl], [['invoice', 1], ['reimburse', 2]]);
  const ranked = parseWordList(Buffer.from('Rank,Word\n5,itinerary\n9,refund\n'), 'x.csv');
  assert.deepEqual([...ranked], [['itinerary', 5], ['refund', 9]]);
});

test('Từ điển, bộ dựng: dạng biến đổi từ 2of12id (không đếm được, dòng chính không nhãn, be) và AGID (bỏ dạng nghi ngờ)', () => {
  const two = parse2of12id([
    'analysis N: analyses', 'information N: ~informations', 'news N:', 'person N: persons (people)', 'bad A {slang}: badder  baddest',
    'bad A: worse  worst', 'go V: went  gone  going  goes', 'cut V: cut  cutting  cuts', 'be V: was (@wast)  were  been  being  am  are (@art)  is  are',
    'datum N: data | -datums {reference point}', 'lie V {fib}: lied  lying  lies', 'lie V {recline}: lay  lain  lying  lies', '-abdominal N: abdominals',
  ].join('\n'));
  assert.deepEqual(coreForms(two.get('analysis'), 'analysis'), { pl: 'analyses' });
  assert.deepEqual(coreForms(two.get('information'), 'information'), { u: 1 }, 'danh từ không đếm được: không có số nhiều');
  assert.deepEqual(coreForms(two.get('news'), 'news'), { u: 1 });
  assert.deepEqual(coreForms(two.get('person'), 'person'), { pl: 'people', x: ['persons'] }, 'people là số nhiều thường dùng');
  assert.deepEqual(coreForms(two.get('bad'), 'bad'), { cmp: 'worse', sup: 'worst', x: ['badder', 'baddest'] }, 'dòng có nhãn {slang} là phụ');
  assert.deepEqual(coreForms(two.get('go'), 'go'), { pa: 'went', pp: 'gone', ing: 'going', s: 'goes' });
  assert.deepEqual(coreForms(two.get('cut'), 'cut'), { ing: 'cutting', s: 'cuts' }, 'quá khứ trùng từ gốc thì không ghi');
  assert.deepEqual(coreForms(two.get('be'), 'be'), { pa: 'was', pp: 'been', ing: 'being', s: 'is', x: ['am', 'are', 'were'] });
  assert.deepEqual(coreForms(two.get('datum'), 'datum'), { pl: 'data' }, 'dạng rất hiếm (-datums) bị bỏ');
  assert.deepEqual(coreForms(two.get('lie'), 'lie'), { pa: 'lied', ing: 'lying', s: 'lies', x: ['lain', 'lay'] });
  assert.deepEqual(coreForms(two.get('abdominal'), 'abdominal'), { pl: 'abdominals' });
  const agid = parseAgid(['criterion N: criteria, criterions 1', 'news V?: newsed | newsing | newses', 'staff A: staffer | staffest?',
    'focus N: focuses, foci 1, focusses 2', 'A N: As'].join('\n'));
  assert.deepEqual(coreForms(agid.get('criterion'), 'criterion'), { pl: 'criteria', x: ['criterions'] });
  assert.ok(!agid.has('news'), 'từ loại không chắc (V?) bị bỏ');
  assert.ok(!agid.has('staff'), 'dạng có dấu ? (không có trong danh sách từ) bị bỏ cả ô');
  assert.deepEqual(coreForms(agid.get('focus'), 'focus'), { pl: 'focuses', x: ['foci'] }, 'mức biến thể ≥ 2 bị bỏ');
  assert.ok(!agid.has('A'), 'từ viết hoa bị bỏ');
});

test('Từ điển, bộ dựng: CMUdict (biến thể, chú thích), Britfone (bỏ mục nhiều từ), cùng họ từ', () => {
  const cmu = parseCmudict('record R AH0 K AO1 R D\nrecord(2) R EH1 K ER0 D\nabkhazian AE0 B K AA1 Z IY0 AH0 N # place, Russia\n');
  assert.deepEqual(cmu.get('record'), ['R AH0 K AO1 R D', 'R EH1 K ER0 D']);
  assert.deepEqual(cmu.get('abkhazian'), ['AE0 B K AA1 Z IY0 AH0 N']);
  const brit = parseBritfone("RECORD(1), ɹ ˈɛ k ɔː d\nRECORD(2), ɹ ɪ k ˈɔː d\nCOSTA_RICA, k ˌɒ s t ə ɹ ˈiː k ə\n'EM, ə m\n");
  assert.deepEqual(brit.get('record'), ['ɹ ˈɛ k ɔː d', 'ɹ ɪ k ˈɔː d']);
  assert.ok(!brit.has('costa_rica'));
  assert.ok(brit.has("'em"));
  for (const [a, b] of [['compete', 'competition'], ['act', 'action'], ['pay', 'payment'], ['decide', 'decision'], ['apply', 'application']]) assert.ok(sameFamily(a, b), `${a} ~ ${b}`);
  for (const [a, b] of [['fly', 'flight'], ['record', 'put down'], ['go', 'went']]) assert.ok(!sameFamily(a, b), `${a} ≁ ${b}`);
});

// Thư mục nguồn nhỏ đúng định dạng thật (WNDB của OEWN 2024: số thứ tự từ trong con trỏ đếm theo thành viên đã sắp xếp)
function miniSources(src) {
  const lic = '  1 This software and database is being provided to you, the LICENSEE, by  \n';
  put(src, 'oewn2024/data.verb', `${lic}00000001 41 v 03 compete 0 vie 0 contend 0 003 + 00000010 n 0101 + 00000011 n 0101 + 00000020 a 0101 01 + 02 00 | compete for something; engage in a contest; measure oneself against others  \n`
    + '00000003 40 v 03 hire 0 engage 0 employ 0 001 + 00000012 n 0101 | engage or hire for work; "How many people has she employed?"  \n');
  put(src, 'oewn2024/data.noun', `${lic}00000010 04 n 02 competition 0 contention 0 001 + 00000001 v 0101 | an occasion on which a winner is selected from among two or more contestants; "the competition was fierce"  \n`
    + '00000011 18 n 01 competitor 0 001 + 00000001 v 0101 | the contestant you hope to defeat  \n'
    + '00000012 18 n 01 employee 0 001 + 00000003 v 0101 | a worker who is hired to perform a job  \n');
  put(src, 'oewn2024/data.adj', `${lic}00000020 00 a 01 competitive 0 002 + 00000001 v 0101 ! 00000021 a 0101 | involving competition or competitiveness; "competitive games"  \n`
    + '00000021 00 a 01 noncompetitive 0 001 ! 00000020 a 0101 | not involving competition or competitiveness  \n');
  put(src, 'oewn2024/data.adv', `${lic}00000040 02 r 01 competitively 0 001 \\ 00000020 a 0101 | in a competitive manner; "he plays competitively"  \n`);
  put(src, 'oewn2024/index.verb', `${lic}compete v 1 1 + 1 0 00000001  \nhire v 1 1 + 1 0 00000003  \nemploy v 1 1 + 1 0 00000003  \nengage v 1 1 + 1 0 00000003  \nvie v 1 1 + 1 0 00000001  \ncontend v 1 1 + 1 0 00000001  \n`);
  put(src, 'oewn2024/index.noun', `${lic}competition n 1 1 + 1 0 00000010  \ncontention n 1 1 + 1 0 00000010  \ncompetitor n 1 1 + 1 0 00000011  \nemployee n 1 1 + 1 0 00000012  \n`);
  put(src, 'oewn2024/index.adj', `${lic}competitive a 1 2 ! + 1 0 00000020  \nnoncompetitive a 1 1 ! 1 0 00000021  \n`);
  put(src, 'oewn2024/index.adv', `${lic}competitively r 1 1 \\ 1 0 00000040  \n`);
  put(src, 'oewn2024/index.sense', 'compete%2:33:00:: 00000001 1 5\nvie%2:33:00:: 00000001 1 0\ncontend%2:33:00:: 00000001 1 2\n');
  put(src, 'oewn2024/cntlist', '7 compete%2:33:00:: 1\n3 contend%2:33:00:: 1\n');
  put(src, 'oewn2024/noun.exc', 'analyses analysis\n');
  put(src, 'oewn2024/verb.exc', '');
  put(src, '2of12id.txt', 'compete V: competed  competing  competes\ncompetition N: competitions\ninformation N: ~informations\n'
    + 'competitor N: competitors\ncompetitive A:\ncompetitively A:\nemployee N: employees\nnoncompetitive A:\n'
    + 'contend V: contended  contending  contends\nvie V: vied  vying  vies\n');
  put(src, 'agid-infl.txt', 'criterion N: criteria, criterions 1\n');
  put(src, 'cmudict.dict', 'compete K AH0 M P IY1 T\ncompetition K AA2 M P AH0 T IH1 SH AH0 N\n');
  put(src, 'src/britfone-main.csv', 'COMPETE, k ə m p ˈiː t\n');
  put(src, 'cefrj.csv', 'headword,pos,CEFR\ncompete,verb,B1\ncompetition,noun,A2\nthe,determiner,A1\nhire,verb,B1\nemploy,verb,B2\ninformation,noun,A1\n');
  put(src, 'octanove.csv', 'headword,pos,CEFR,notes\ncriterion,noun,C1,\n');
  put(src, '1grams_english.csv', 'ngram,freq,cumshare\nthe,9,0.1\ncompetes,8,0.2\nLondon,7,0.3\n');
}

test('Từ điển, bộ dựng: dựng đầu–cuối trên nguồn nhỏ, tất định, họ từ theo con trỏ WNDB, NOTICE ghi nguồn thiếu', async () => {
  const dir = tmp('nhip-dict-build-');
  try {
    const src = path.join(dir, 'src'), root = path.join(dir, 'app'), out = path.join(dir, 'out', 'tu-dien-loi.js');
    miniSources(src);
    put(root, 'content/examples/2026-01-01-x/session.json', JSON.stringify({ vocab: [{ word: 'compete' }, { word: 'take over' }] }));
    put(root, 'content/sessions/2026-01-02-y/session.json', JSON.stringify({ vocab: [{ word: 'employee' }] }));
    assert.ok(locate(src, SOURCES.find((s) => s.id === 'oewn')).dir.endsWith('oewn2024'));
    const r = await build({ src, out, root, download: false, log: () => {} });
    const text = fs.readFileSync(out, 'utf8');
    assert.match(text, /^\/\* TỰ SINH bởi tools\/dict-build\.mjs/);
    const core = parseCore(text);
    const c = core.w.compete;
    assert.deepEqual(c.p, ['v']);
    assert.deepEqual(c.f, { pa: 'competed', ing: 'competing', s: 'competes' });
    assert.deepEqual(c.fa, [['competition', 'n'], ['competitor', 'n'], ['competitive', 'adj'], ['competitively', 'adv']], 'trạng từ qua liên kết "\\" của tính từ');
    assert.deepEqual(c.sy, ['contend', 'vie'], 'đồng nghĩa cùng synset, nhiều lần gắn nghĩa trước');
    assert.deepEqual(c.g, { v: ['compete for something; engage in a contest; measure oneself against others'] });
    assert.deepEqual(c.l, { c: 'B1', gb: 2 }, 'hạng Google Books của dạng "competes" quy về lemma');
    assert.deepEqual(c.pr, { us: ['kəmˈpiːt'], uk: ['kəmˈpiːt'] });
    assert.deepEqual(core.w.employ.fa, [['employee', 'n']], 'con trỏ đếm theo thành viên đã sắp xếp: employee nối với employ, không phải hire');
    assert.equal(core.w.hire.fa, undefined);
    assert.deepEqual(core.w.information.f, { u: 1 });
    assert.equal(core.w.compete.an, undefined);
    assert.deepEqual(core.w.criterion.f, { pl: 'criteria', x: ['criterions'] });
    assert.equal(core.w.criterion.l.c, 'C1', 'Octanove');
    assert.ok(!core.w.the || !core.w.the.g, 'từ chức năng: không lấy nghĩa WordNet');
    assert.ok(core.w.employee, 'từ của content/sessions/ vào danh sách lemma');
    assert.ok(!core.w['take over'], 'cụm không có trong WordNet: chỉ lấy từng từ');
    assert.deepEqual(r.missing, ['tsl', 'ngsl', 'bsl', 'nawl']);
    const notice = fs.readFileSync(out.replace(/\.js$/, '.NOTICE.md'), 'utf8');
    assert.match(notice, /CC BY-SA 4\.0/);
    assert.match(notice, /Không có trong bản dựng này.*TOEIC Service List/);
    assert.match(notice, /`2of12id\.txt` SHA-256 `[0-9a-f]{64}`/);
    // Tất định: dựng lại cho đúng từng byte
    const out2 = path.join(dir, 'out2', 'tu-dien-loi.js');
    await build({ src, out: out2, root, download: false, log: () => {} });
    assert.equal(fs.readFileSync(out2, 'utf8'), text);
    // Không lấy từ của bài học riêng
    const out3 = path.join(dir, 'out3', 'tu-dien-loi.js');
    const r3 = await build({ src, out: out3, root, download: false, withSessions: false, log: () => {} });
    assert.equal(r3.sessionWords, 0);
    // Danh sách TSL đặt tay vào thư mục nguồn (tên tuỳ ý có "tsl"): có hạng level.t
    put(src, 'toeic-tsl-tai-tay.csv', 'Lemma,SFI\ncompetition,60\ncompete,50\n');
    const out4 = path.join(dir, 'out4', 'tu-dien-loi.js');
    await build({ src, out: out4, root, download: false, log: () => {} });
    assert.equal(parseCore(fs.readFileSync(out4, 'utf8')).w.compete.l.t, 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Từ điển, bộ dựng: nguồn thiếu được tải qua createClient (danh sách máy chủ riêng, dữ liệu giả); lỗi tải thì báo, vẫn dựng', async () => {
  const dir = tmp('nhip-dict-dl-');
  try {
    const src = path.join(dir, 'src');
    miniSources(src);
    fs.rmSync(path.join(src, '1grams_english.csv'));
    const calls = [];
    const fetch = async (url) => {
      calls.push(url);
      if (/1grams_english\.csv$/.test(url)) return new Response('ngram,freq,cumshare\nthe,9,0.1\ncompete,8,0.2\n', { status: 200 });
      return new Response('Host not in allowlist', { status: 403 });
    };
    const client = createClient({ fetch, hosts: SOURCE_HOSTS, minIntervalMs: 0 });
    const logs = [];
    const r = await build({ src, out: path.join(dir, 'tu-dien-loi.js'), root: dir, download: true, client, log: (m) => logs.push(m) });
    assert.ok(fs.existsSync(path.join(src, '1grams_english.csv')), 'tải vào thư mục nguồn');
    assert.ok(calls.some((u) => u.startsWith('https://raw.githubusercontent.com/orgtre/')));
    assert.ok(calls.every((u) => SOURCE_HOSTS.includes(new URL(u).hostname)), 'chỉ máy chủ của nguồn từ điển');
    assert.ok(logs.some((m) => /không tải được tsl: .*HTTP 403/.test(m)));
    assert.deepEqual(r.missing, ['tsl', 'ngsl', 'bsl', 'nawl']);
    assert.equal(parseCore(fs.readFileSync(path.join(dir, 'tu-dien-loi.js'), 'utf8')).w.compete.l.gb, 2);
    await assert.rejects(build({ src: path.join(dir, 'trong'), out: path.join(dir, 'x.js'), root: dir, download: false, log: () => {} }), /thiếu nguồn bắt buộc: oewn/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// Lõi giả: cách tra của tools/lib/dict-core.mjs
const FAKE = { v: 1, w: {
  analysis: { p: ['n'], f: { pl: 'analyses' }, l: { c: 'B1', gb: 332 }, g: { n: ['an investigation of the component parts'] } },
  analyse: { p: ['v'], f: { pa: 'analysed', ing: 'analysing', s: 'analyses' } },
  go: { p: ['v', 'n'], f: { pa: 'went', pp: 'gone', ing: 'going', s: 'goes' }, l: { c: 'A1', gb: 127 }, g: { v: ['move'], n: ['a turn'] }, pr: { us: ['goʊ'], uk: ['gəʊ'] } },
  compete: { p: ['v'], fa: [['competition', 'n'], ['competitive', 'adj']], sy: ['vie'], x: ['They compete for prizes.'], l: { c: 'B1', t: 412 } },
} };

test('Từ điển, tra lõi: dạng biến đổi tra ngược về lemma thường gặp hơn, họ từ, mức độ, phiên âm, đọc/ghi tệp', () => {
  assert.deepEqual(inflectionIndex(FAKE).get('analyses'), ['analysis', 'analyse'], 'analysis (hạng GB 332) trước analyse');
  assert.deepEqual(entryOf(FAKE, 'went'), { key: 'go', entry: FAKE.w.go, via: 'form' });
  assert.equal(entryOf(FAKE, 'GO').via, 'lemma');
  assert.equal(entryOf(FAKE, 'xyz'), null);
  const f = formsOf(FAKE, 'going');
  assert.deepEqual([f.lemma, f.past, f.pastParticiple, f.ing, f.thirdPerson], ['go', 'went', 'gone', 'going', 'goes']);
  assert.deepEqual(f.all.sort(), ['go', 'goes', 'going', 'gone', 'went']);
  assert.deepEqual(familyOf(FAKE, 'compete'), [{ word: 'competition', pos: 'n' }, { word: 'competitive', pos: 'adj' }]);
  assert.deepEqual(levelOf(FAKE, 'compete'), { cefr: 'B1', tsl: 412 });
  assert.deepEqual(pronOf(FAKE, 'go', 'uk'), ['/gəʊ/']);
  assert.deepEqual(pronOf(FAKE, 'went', 'us'), [], 'phiên âm chỉ của chính từ đó');
  const r = lookupCore(FAKE, 'went', 'n');
  assert.deepEqual([r.lemma, r.via, r.senses[0]], ['go', 'form', { pos: 'n', en: 'a turn' }], 'nghĩa của từ loại hỏi lên đầu');
  assert.equal(lookupCore(FAKE, 'nope'), null);
  const text = serializeCore(FAKE, '/* x */\n');
  assert.deepEqual(parseCore(text), FAKE);
  assert.throws(() => parseCore('var x = 1;'), /không phải tệp lõi/);
});

// ---------- Lõi thật đã commit ----------
const real = loadCore();
const noCore = real ? false : `chưa có ${path.relative(ROOT, CORE_FILE)} (node tools/dict-build.mjs)`;

test('Từ điển, lõi thật: cỡ 2–5 MB; 15 danh từ bất quy tắc đúng số nhiều; 20 từ TOEIC có họ từ; danh từ không đếm được', { skip: noCore }, () => {
  const bytes = fs.statSync(CORE_FILE).size;
  assert.ok(bytes > 2 * 1048576 && bytes < 5 * 1048576, `cỡ ${bytes}`);
  const irregular = { analysis: 'analyses', criterion: 'criteria', child: 'children', person: 'people', phenomenon: 'phenomena', crisis: 'crises',
    thesis: 'theses', hypothesis: 'hypotheses', medium: 'media', man: 'men', woman: 'women', foot: 'feet', tooth: 'teeth', mouse: 'mice', knife: 'knives' };
  for (const [w, pl] of Object.entries(irregular)) assert.equal(formsOf(real, w).plural, pl, w);
  for (const w of ['compete', 'employ', 'manage', 'produce', 'deliver', 'invest', 'expand', 'negotiate', 'register', 'inspect', 'recommend', 'decide',
    'approve', 'apply', 'require', 'satisfy', 'attend', 'distribute', 'assess', 'maintain']) assert.ok(familyOf(real, w).length >= 1, `họ từ của ${w}`);
  assert.ok(familyOf(real, 'employ').some((x) => x.word === 'employee'));
  for (const w of ['information', 'equipment', 'advice', 'furniture', 'luggage']) assert.equal(formsOf(real, w).uncountable, true, w);
  assert.equal(lookupCore(real, 'went').lemma, 'go');
  assert.equal(lookupCore(real, 'analyses').lemma, 'analysis');
  // "criteria" có mục riêng (danh sách CEFR) nhưng không có dạng: lấy dạng của lemma "criterion"
  assert.deepEqual([formsOf(real, 'criteria').lemma, formsOf(real, 'criteria').plural], ['criterion', 'criteria']);
  assert.ok(real.w.record.pr.us.includes('ˈrekərd') && real.w.record.pr.uk.includes('rɪˈkɔːd'));
});

test('Từ điển, lõi thật: mọi phiên âm nhân chứng hợp lệ theo giọng; mọi họ từ, từ loại thuộc danh sách của thẻ', { skip: noCore }, () => {
  const bad = [];
  const POS = new Set(['n', 'v', 'adj', 'adv', 'prep', 'conj']);
  for (const [k, e] of Object.entries(real.w)) {
    for (const acc of ['us', 'uk']) for (const x of (e.pr && e.pr[acc]) || []) if (validateIpa(`/${x}/`, acc).some((p) => p.level === 'error')) bad.push(`${k} ${acc} ${x}`);
    for (const p of e.p || []) if (!POS.has(p)) bad.push(`${k} p ${p}`);
    for (const [w, p] of e.fa || []) if (!POS.has(p) || !w) bad.push(`${k} fa ${w}/${p}`);
    for (const g of Object.values(e.g || {}).flat()) if (g.length > 120) bad.push(`${k} gloss dài ${g.length}`);
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

// ---------- Mục từ Wiktionary, vi.wiktionary, Datamuse; hợp nhất (tools/lib/dict.mjs) ----------
const FIX = path.join(ROOT, 'tools', 'tests', 'fixtures', 'dict');
const fx = (f) => fs.readFileSync(path.join(FIX, f), 'utf8');

test('Từ điển, Wiktionary: nghĩa theo từ loại, ví dụ, đồng nghĩa, trái nghĩa, collocation, dạng biến đổi (record, object, schedule, take over)', () => {
  const r = parseWiktionaryEntry(fx('record.en.wiki'), 'record');
  assert.deepEqual(r.senses.map((s) => s.pos), ['n', 'n', 'n', 'v', 'v', 'adj'], 'dòng "plural of" không phải nghĩa; mục tiếng Pháp bỏ');
  assert.equal(r.senses[0].en, 'An item of information put into a temporary or permanent physical medium.', 'bỏ liên kết, chú thích <ref>');
  assert.equal(r.senses[1].en, '(countable) A disc for recording sound.', 'nhãn {{lb}} thành (…)');
  assert.deepEqual(r.senses[1].examples, ['She bought an old jazz record.'], 'trích dẫn #* không phải ví dụ');
  assert.deepEqual(r.synonyms, ['document', 'log', 'register', 'disc', 'LP', 'write down', 'note'], 'bỏ Thesaurus:; cả mục Synonyms');
  assert.deepEqual(r.antonyms, ['erase']);
  assert.deepEqual(r.collocations, ['keep a record', 'break a record', 'set a record']);
  assert.deepEqual(r.forms, { plural: 'records', thirdPerson: 'records', ing: 'recording', past: 'recorded', pastParticiple: 'recorded' });
  const o = parseWiktionaryEntry(fx('object.en.wiki'), 'object');
  assert.deepEqual(o.senses.map((s) => s.pos), ['n', 'n', 'v']);
  assert.deepEqual(o.collocations, ['object to something']);
  const sc = parseWiktionaryEntry(fx('schedule.en.wiki'), 'schedule');
  assert.deepEqual([sc.forms.past, sc.forms.ing, sc.synonyms, sc.antonyms], ['scheduled', 'scheduling', ['timetable', 'agenda', 'plan', 'arrange'], ['cancel']]);
  const t = parseWiktionaryEntry(fx('take-over.en.wiki'), 'take over');
  assert.deepEqual([t.senses.length, t.senses[0].pos, t.forms, t.synonyms], [2, 'v', {}, ['acquire', 'buy out']], 'cụm động từ: dạng nằm ở động từ chính');
  assert.deepEqual(parseWiktionaryEntry('==French==\n===Noun===\n# x\n', 'x'), { senses: [], forms: {}, synonyms: [], antonyms: [], collocations: [] });
  // Mẫu đầu mục
  assert.deepEqual(headForms('en-verb|++', 'stop'), { thirdPerson: 'stops', ing: 'stopping', past: 'stopped', pastParticiple: 'stopped' });
  assert.deepEqual(headForms('en-verb|goes|going|went|gone', 'go'), { thirdPerson: 'goes', ing: 'going', past: 'went', pastParticiple: 'gone' });
  assert.deepEqual(headForms('en-verb', 'study'), { thirdPerson: 'studies', ing: 'studying', past: 'studied', pastParticiple: 'studied' });
  assert.deepEqual(headForms('en-noun|-', 'information'), { uncountable: true });
  assert.deepEqual(headForms('en-noun|analyses', 'analysis'), { plural: 'analyses' });
  assert.deepEqual(headForms('en-noun|~', 'staff'), { plural: 'staffs' });
  assert.deepEqual(headForms('en-adj|er', 'busy'), { comparative: 'busier', superlative: 'busiest' });
  assert.deepEqual(headForms('en-adj|better|sup=best', 'good'), { comparative: 'better', superlative: 'best' });
  assert.deepEqual(headForms('en-adj|more', 'important'), {});
  assert.equal(stripMarkup("A [[disc|disk]] {{gloss|round}} for '''sound'''<ref>x</ref>."), 'A disk (round) for sound.');
});

test('Từ điển, vi.wiktionary và Datamuse: nghĩa tiếng Việt theo từ loại; đồng nghĩa; collocation có điểm 0–1, bỏ từ chức năng', () => {
  const v = parseViWiktionary(fx('record.vi.wiki'));
  assert.deepEqual(v.senses, [
    { pos: 'n', vi: 'Hồ sơ, biên bản' }, { pos: 'n', vi: 'Đĩa hát' }, { pos: 'n', vi: 'Kỷ lục' },
    { pos: 'v', vi: 'Ghi, ghi chép' }, { pos: 'v', vi: 'Thu, ghi âm' },
  ], 'tối đa 3 nghĩa mỗi từ loại; mục phát âm và mục tiếng Pháp bỏ');
  assert.deepEqual(parseViWiktionary('==Tiếng Anh==\n===Danh từ===\n# [[lịch trình]]\n==Tiếng Pháp==\n# x\n').senses, [{ pos: 'n', vi: 'lịch trình' }]);
  assert.deepEqual(parseViWiktionary('{{-fra-}}\n{{-noun-}}\n# x\n').senses, []);
  const dm = JSON.parse(fx('record.datamuse.json'));
  assert.deepEqual(fromDatamuse(dm['rel_syn=record'], 'syn'), ['register', 'tape', 'enter']);
  assert.deepEqual(fromDatamuse(dm['rel_jjb=record'], 'jjb', 'record'), [{ text: 'criminal record', score: 1 }, { text: 'public record', score: 0.8 }]);
  assert.deepEqual(fromDatamuse(dm['rel_bgb=record'], 'bgb', 'record'), [{ text: 'world record', score: 1 }, { text: 'track record', score: 0.75 }]);
  assert.deepEqual(fromDatamuse([{ word: 'meeting', score: 10 }], 'bga', 'schedule'), [{ text: 'schedule meeting', score: 1 }]);
  assert.deepEqual(fromDatamuse(null, 'syn'), []);
});

const CORE_REC = { v: 1, w: {
  record: { p: ['n', 'v'], f: { pl: 'records', pa: 'recorded', ing: 'recording', s: 'records' }, fa: [['recording', 'n'], ['recorder', 'n']],
    sy: ['enter', 'disc'], an: ['erase'], g: { n: ['anything providing permanent evidence of or information about past events'], v: ['make a record of; set down in permanent form'] },
    x: ['the film provided a valuable record of stage techniques'], l: { c: 'A2', gb: 1089 } },
  analysis: { p: ['n'], f: { pl: 'analyses' }, g: { n: ['an investigation of the component parts of a whole'] }, l: { c: 'B1', gb: 332 } },
  information: { p: ['n'], f: { u: 1 }, g: { n: ['a message received and understood'] } },
} };

function loadVocabApp() {
  const window = { addEventListener() {} };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/vocab.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}

test('Từ điển, hợp nhất: khối dict đúng schema, mọi mục có nguồn, từ loại đang học lên đầu; TA.vocab.dictOf và validator giữ nguyên', () => {
  const dm = JSON.parse(fx('record.datamuse.json'));
  const datamuse = { syn: fromDatamuse(dm['rel_syn=record'], 'syn'), ant: [], colloc: [...fromDatamuse(dm['rel_jjb=record'], 'jjb', 'record'), ...fromDatamuse(dm['rel_bgb=record'], 'bgb', 'record')] };
  const d = mergeDict({ core: lookupCore(CORE_REC, 'record', 'v'), wikt: parseWiktionaryEntry(fx('record.en.wiki'), 'record'), vi: parseViWiktionary(fx('record.vi.wiki')), datamuse, pos: 'v', retrieved: '2026-10-02' });
  assert.equal(d.retrieved, '2026-10-02');
  assert.deepEqual([...new Set(d.senses.map((s) => s.pos))], ['v', 'n', 'adj'], 'từ loại đang học (v) lên đầu');
  assert.deepEqual(d.senses.filter((s) => s.pos === 'v').map((s) => s.source), ['wiktionary', 'wiktionary', 'oewn', 'vi-wiktionary', 'vi-wiktionary']);
  assert.ok(d.senses.every((s) => (s.en || s.vi) && s.source), 'nghĩa tiếng Anh và tiếng Việt là mục riêng, mỗi mục một nguồn');
  assert.deepEqual(d.forms, { plural: 'records', past: 'recorded', pastParticiple: 'recorded', ing: 'recording', source: 'agid' });
  assert.deepEqual(d.family, [{ word: 'recording', pos: 'n' }, { word: 'recorder', pos: 'n' }]);
  assert.deepEqual(d.collocations.slice(0, 2).map((c) => [c.text, c.source, c.score]), [['criminal record', 'datamuse', 1], ['world record', 'datamuse', 1]]);
  assert.ok(d.collocations.some((c) => c.text === 'keep a record' && c.source === 'wiktionary' && c.score === undefined));
  assert.deepEqual(d.examples.map((x) => x.source), ['wiktionary', 'wiktionary']); // có Wiktionary: tối đa 2 ví dụ
  assert.deepEqual(d.level, { cefr: 'A2', gb: 1089 });
  assert.ok(d.synonyms.includes('register') && d.synonyms.includes('tape'));
  assert.deepEqual(dictProblems(d), []);
  const TA = loadVocabApp();
  assert.deepEqual(JSON.parse(JSON.stringify(TA.vocab.dictOf({ dict: d }))), d, 'TA.vocab.dictOf giữ nguyên (level.gb có trong schema)');
  // Chỉ lõi offline: nguồn oewn, agid; danh từ không đếm được thì không có số nhiều
  const off = mergeDict({ core: lookupCore(CORE_REC, 'analyses'), retrieved: '2026-10-02' });
  assert.deepEqual([off.senses[0].source, off.forms], ['oewn', { plural: 'analyses', source: 'agid' }]);
  assert.equal(mergeDict({ core: lookupCore(CORE_REC, 'information') }).forms, undefined);
  assert.equal(mergeDict({}), null);
  // Validator nội dung chấp nhận khối dict (kể cả level.gb), 0 lỗi, 0 lưu ý về dict
  const dir = tmp('nhip-dict-check-');
  try {
    put(dir, 'session.json', JSON.stringify({ date: '2026-10-02', title: 'Từ vựng', vocab: [{ word: 'record', meaning: 'ghi lại', pos: 'v', dict: d }] }));
    const [e] = check([{ id: '2026-10-02-x', dir, json: JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8')), lesson: '', errors: [], warnings: [] }]);
    assert.deepEqual(e.errors, []);
    assert.deepEqual(e.warnings.filter((w) => /dict/.test(w.msg)), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Từ điển, hợp nhất: tự tra (onlyPos) với từ loại rõ chỉ giữ nghĩa và ví dụ đúng từ loại; không nghĩa nào đúng thì giữ tất cả; pos rỗng, phr, mặc định không đổi', () => {
  const base = { core: lookupCore(CORE_REC, 'record', 'v'), wikt: parseWiktionaryEntry(fx('record.en.wiki'), 'record'), vi: parseViWiktionary(fx('record.vi.wiki')), retrieved: '2026-10-02' };
  const posList = (d) => [...new Set(d.senses.map((s) => s.pos))];
  const all = ['v', 'n', 'adj'];
  // Mặc định (tra tay trong ứng dụng, máy chủ /api/dict): mọi từ loại, từ loại đang học lên đầu, người học chọn
  assert.deepEqual(posList(mergeDict({ ...base, pos: 'v' })), all);
  // Tự tra: chỉ nghĩa của từ loại đang học (cả nghĩa tiếng Anh lẫn tiếng Việt), ví dụ cũng chỉ của nghĩa đó
  let d = mergeDict({ ...base, pos: 'v', onlyPos: true });
  assert.deepEqual(d.senses.map((s) => `${s.pos}:${s.source}`), ['v:wiktionary', 'v:wiktionary', 'v:oewn', 'v:vi-wiktionary', 'v:vi-wiktionary']);
  assert.deepEqual(d.examples.map((x) => [x.source, x.en]), [['wiktionary', 'Please record all expenses in the ledger.'], ['oewn', 'the film provided a valuable record of stage techniques']]);
  assert.deepEqual([d.forms.source, d.family.length, d.level.cefr], ['agid', 2, 'A2'], 'dạng biến đổi, họ từ, mức độ không thuộc nghĩa nào: giữ');
  assert.deepEqual(dictProblems(d), []);
  d = mergeDict({ ...base, pos: 'n', onlyPos: true });
  assert.deepEqual(posList(d), ['n']);
  assert.deepEqual(d.examples.filter((x) => x.source === 'wiktionary').map((x) => x.en), ['The records of the case were lost in a fire.', 'She bought an old jazz record.']);
  assert.deepEqual(posList(mergeDict({ ...base, pos: 'adj', onlyPos: true })), ['adj']);
  // Không có nghĩa nào đúng từ loại (adv): giữ tất cả, đúng như không lọc; posMismatch cho biết từ điển chỉ có từ loại nào
  d = mergeDict({ ...base, pos: 'adv', onlyPos: true });
  assert.deepEqual(d.senses, mergeDict({ ...base, pos: 'adv' }).senses);
  assert.deepEqual(posList(d), ['n', 'v', 'adj']);
  assert.deepEqual([posMismatch(d, 'adv'), posMismatch(d, 'v'), posMismatch(d, ''), posMismatch(d, 'phr'), posMismatch(null, 'v'), posMismatch({ senses: [] }, 'v')], [['n', 'v', 'adj'], [], [], [], [], []]);
  // pos rỗng và "phr" (nguồn ghi cụm động từ là v): không lọc, không đổi gì
  for (const pos of ['', 'phr']) {
    assert.deepEqual(mergeDict({ ...base, pos, onlyPos: true }), mergeDict({ ...base, pos }), `pos "${pos}"`);
  }
  // Chỉ lõi offline (không Wiktionary): cũng lọc; từ chỉ có một từ loại, đúng từ loại thì như cũ
  assert.deepEqual(mergeDict({ core: lookupCore(CORE_REC, 'record'), pos: 'v', onlyPos: true }).senses, [{ pos: 'v', en: 'make a record of; set down in permanent form', source: 'oewn' }]);
  assert.deepEqual(mergeDict({ core: lookupCore(CORE_REC, 'analysis'), pos: 'n', onlyPos: true }), mergeDict({ core: lookupCore(CORE_REC, 'analysis'), pos: 'n' }));
  assert.deepEqual(posMismatch(mergeDict({ core: lookupCore(CORE_REC, 'analysis'), pos: 'v', onlyPos: true }), 'v'), ['n'], 'analysis (v): lõi chỉ có nghĩa danh từ');
});

test('Từ điển, kiểm tra khối dict: nguồn lạ, dạng không phải chữ, CEFR sai, điểm ngoài 0–1, không có nghĩa', () => {
  const codes = (d) => dictProblems(d).map((p) => `${p.level}:${p.where}`);
  assert.deepEqual(codes({ senses: [{ pos: 'n', en: 'x', source: 'oewn' }] }), []);
  assert.deepEqual(codes({ senses: [] }), ['warn:/senses']);
  assert.deepEqual(codes({ senses: [{ en: 'x', source: 'google' }] }), ['error:/senses/0']);
  assert.deepEqual(codes({ senses: [{ en: 'x', source: 'oewn' }], forms: { plural: 'data2', source: 'agid' } }), ['error:/forms/plural']);
  assert.deepEqual(codes({ senses: [{ en: 'x', source: 'oewn' }], level: { cefr: 'D1' } }), ['error:/level/cefr']);
  assert.deepEqual(codes({ senses: [{ en: 'x', source: 'oewn' }], collocations: [{ text: 'a b', source: 'datamuse', score: 3 }] }), ['error:/collocations/0']);
  assert.deepEqual(codes(null), ['error:']);
});

function cliProject(dir, core = CORE_REC) {
  const root = path.join(dir, 'app');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'content', 'schema', 'session.schema.json'), path.join(root, 'content', 'schema', 'session.schema.json'));
  if (core) put(root, 'data/tu-dien-loi.js', serializeCore(core));
  fs.cpSync(path.join(ROOT, 'js'), path.join(root, 'js'), { recursive: true }); // lệnh dict xếp hạng bằng TA.dictRank
  const file = path.join(root, 'content', 'sessions', '2026-10-01-tu', 'session.json');
  put(root, 'content/sessions/2026-10-01-tu/session.json', JSON.stringify({ date: '2026-10-01', title: 'Từ vựng', vocab: [
    { word: 'record', meaning: 'hồ sơ (của cô)', example: 'Keep a record of every call.', family: [{ word: 'recorder', pos: 'n' }] },
    { word: 'analysis', meaning: 'phân tích', pos: 'n' }, { word: 'xylophone', meaning: 'đàn' },
  ] }));
  return { root, file, cli: (args, env = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1', NHIP_TODAY: '2026-10-02', ...env } }) };
}

test('CLI: dict điền khối dict từ lõi offline (không gọi mạng), không đụng nghĩa của giáo viên; từ nhiều từ loại chưa có pos thành cờ', { timeout: 60000 }, () => {
  const dir = tmp('nhip-dict-cli-');
  try {
    const p = cliProject(dir);
    const before = fs.readFileSync(p.file, 'utf8');
    let r = p.cli(['dict', '2026-10-01-tu', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /sẽ điền 2\/3 từ · lõi offline, không gọi mạng/);
    assert.equal(fs.readFileSync(p.file, 'utf8'), before, '--dry-run không ghi');
    r = p.cli(['dict', '2026-10-01-tu']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /record\s+2 nghĩa \(n\. 1, v\. 1\) · dạng · họ từ 2 · đồng nghĩa 2 · A2 · GB #1089 · oewn, agid/);
    assert.match(r.stdout, /xylophone\s+▲ không có nghĩa trong lõi \(thử --online\)/);
    assert.match(r.stdout, /Nhiều từ loại, chưa có "pos".*record/);
    const j = JSON.parse(fs.readFileSync(p.file, 'utf8'));
    const [rec, an, xy] = j.vocab;
    assert.deepEqual([rec.meaning, rec.example, rec.family], ['hồ sơ (của cô)', 'Keep a record of every call.', [{ word: 'recorder', pos: 'n' }]], 'nghĩa, ví dụ, họ từ của giáo viên giữ nguyên');
    assert.deepEqual([rec.dict.retrieved, rec.dict.senses.map((s) => s.source), rec.dict.forms.source], ['2026-10-02', ['oewn', 'oewn'], 'agid']);
    assert.equal(an.dict.forms.plural, 'analyses');
    assert.equal(xy.dict, undefined, 'không có nghĩa thì không ghi khối dict');
    assert.deepEqual(j.flags.map((f) => f.where), ['/vocab/0/pos']);
    r = p.cli(['dict', '2026-10-01-tu', '--word', 'nope']);
    assert.match(r.stdout, /không có từ "nope"/);
    r = p.cli(['dict', '2026-10-01-tu', '--word', 'record']);
    assert.match(r.stdout, /đã có "dict" \(tra lại: --overwrite\)/);
    // Không có lõi và không --online: báo cách dựng, không ghi gì
    const q = cliProject(path.join(dir, 'q'), null);
    r = q.cli(['dict', '2026-10-01-tu']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /node tools\/dict-build\.mjs/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: dict với "pos" rõ chỉ giữ nghĩa đúng từ loại; không nghĩa nào đúng thì giữ tất cả, in ▲ và gắn cờ /vocab/N/dict; "phr" và từ không có pos không bị lọc', { timeout: 60000 }, () => {
  const dir = tmp('nhip-dict-pos-');
  try {
    const p = cliProject(dir);
    put(p.root, 'content/sessions/2026-10-01-tu/session.json', JSON.stringify({ date: '2026-10-01', title: 'Từ vựng', vocab: [
      { word: 'record', meaning: 'ghi lại', pos: 'v' },
      { word: 'analysis', meaning: 'phân tích', pos: 'v' },
      { word: 'information', meaning: 'thông tin', pos: 'phr' },
      { word: 'records', meaning: 'hồ sơ' },
    ] }));
    let r = p.cli(['dict', '2026-10-01-tu', '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /record \(v\)\s+1 nghĩa \(v\. 1\) · bỏ 1 nghĩa của từ loại khác/);
    assert.match(r.stdout, /analysis \(v\)\s+1 nghĩa \(n\. 1\) · ▲ không có nghĩa nào của từ loại "v" \(chỉ có n\), giữ tất cả/);
    assert.match(r.stdout, /▲ "pos" không khớp từ điển \(chỉ có nghĩa của từ loại khác, đã giữ tất cả\): analysis\n/, '--dry-run: chưa gắn cờ');
    r = p.cli(['dict', '2026-10-01-tu']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /đã giữ tất cả và gắn cờ\): analysis/);
    const j = JSON.parse(fs.readFileSync(p.file, 'utf8'));
    const [rec, an, info, recs] = j.vocab;
    assert.deepEqual(rec.dict.senses.map((s) => s.pos), ['v'], 'pos v: chỉ nghĩa động từ');
    assert.deepEqual(an.dict.senses.map((s) => s.pos), ['n'], 'lõi chỉ có nghĩa danh từ: giữ tất cả');
    assert.deepEqual(info.dict.senses.map((s) => s.pos), ['n'], 'phr: không lọc');
    assert.deepEqual(recs.dict.senses.map((s) => s.pos), ['n', 'v'], 'không có pos: giữ mọi từ loại như trước');
    assert.deepEqual(j.flags.map((f) => f.where).sort(), ['/vocab/1/dict', '/vocab/3/pos']);
    assert.match(j.flags.find((f) => f.where === '/vocab/1/dict').why, /^từ "analysis" có "pos": "v" nhưng "dict" chỉ có nghĩa của từ loại khác \(n\): đã giữ mọi nghĩa; kiểm tra "pos" của từ, hoặc xoá nghĩa không đúng khỏi "dict", rồi xoá cờ này$/);
    assert.deepEqual([rec.meaning, an.meaning, rec.pos, an.pos], ['ghi lại', 'phân tích', 'v', 'v'], 'nghĩa và pos của giáo viên giữ nguyên');
    // Chạy lại với --overwrite không nhân đôi cờ
    p.cli(['dict', '2026-10-01-tu', '--overwrite']);
    assert.deepEqual(JSON.parse(fs.readFileSync(p.file, 'utf8')).flags.map((f) => f.where).sort(), ['/vocab/1/dict', '/vocab/3/pos']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('CLI: dict --online thêm nghĩa tiếng Việt, collocation Datamuse (mạng giả), lưu bộ đệm .tmp/dict-cache.json; lần sau 0 yêu cầu mạng', { timeout: 60000 }, () => {
  const dir = tmp('nhip-dict-online-');
  try {
    const p = cliProject(dir);
    const fixture = path.join(dir, 'mang.json');
    const dm = JSON.parse(fx('record.datamuse.json'));
    fs.writeFileSync(fixture, JSON.stringify({ en: { record: fx('record.en.wiki') }, vi: { record: fx('record.vi.wiki') }, datamuse: dm }));
    put(p.root, 'du-lieu/.datamuse-key', 'khoa-gia-0123456789'); // Datamuse chỉ được hỏi khi có khoá
    let r = p.cli(['dict', '2026-10-01-tu', '--online', '--word', 'record'], { NHIP_NET_FIXTURE: fixture });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /đã điền 1\/1 từ · 6 yêu cầu mạng/, 'en + vi theo lô, Datamuse: đồng nghĩa, trái nghĩa, tính từ đứng trước, từ đứng sau');
    const d = JSON.parse(fs.readFileSync(p.file, 'utf8')).vocab[0].dict;
    assert.ok(d.senses.some((s) => s.vi === 'Hồ sơ, biên bản' && s.source === 'vi-wiktionary'));
    assert.ok(d.collocations.some((c) => c.text === 'criminal record' && c.source === 'datamuse'));
    assert.ok(fs.existsSync(path.join(p.root, '.tmp', 'dict-cache.json')));
    r = p.cli(['dict', '2026-10-01-tu', '--online', '--word', 'record', '--overwrite'], { NHIP_NET_FIXTURE: fixture });
    assert.match(r.stdout, /· 0 yêu cầu mạng/, 'bộ đệm còn hạn: không gọi lại');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
