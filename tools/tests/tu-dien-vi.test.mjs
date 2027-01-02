/**
 * Từ điển Anh–Việt offline: bộ đọc nguồn, lọc, trần kích thước, tải (fetch giả), TA.dict và tệp data/tu-dien-vi.js đã commit. Không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../lib/content.mjs';
import { loadDomain, plain } from '../lib/domain-loader.mjs';
import { loadCore, serializeCore } from '../lib/dict-core.mjs';
import {
  MAX_BYTES, bunzip2, lineSplitter, cleanVi, viKey, slimEnglish, sensesOf, createMeanings, createReverse, shareSpellings, parseSentence, goodPair, pickExamples,
  assemble, fitToSize, serializeVi, parseVi,
} from '../lib/dict-vi.mjs';
import { build, SOURCES, HOSTS, OUT_FILE } from '../dict-vi-build.mjs';

// 'Xin chào, đây là câu thử.\\n' × 3 + 'a' × 600 + '\\n', nối luồng thứ hai 'second\\n' (nén bằng bz2 của Python)
const BZ2 = 'QlpoOTFBWSZTWcTO47oAAA1TvYAQQAUBQChlhiAgAFACAAgMACAAAAggAEiv9VTTQDQyACPVAmjTJiaaeiUmiqijFu5TzWPoRjBODZw3WqtUXUHpUQU0KKTNHQ48TYu5IpwoSGJncd0AQlpoOTFBWSZTWZbaWc8AAANBgAAQDgGIACAAMQwBDTGpzgB4u5IpwoSEttLOeA==';
const quiet = () => {};
const tr = (word, sense, extra = {}) => ({ lang: 'Vietnamese', code: 'vi', lang_code: 'vi', word, sense, ...extra });
const en = (word, pos, translations, senses = []) => JSON.stringify({ word, pos, lang_code: 'en', translations, senses });
const vn = (word, pos, gloss, extra = {}) => JSON.stringify({ word, pos, lang_code: 'vi', senses: [{ glosses: [gloss], ...extra }] });

const CORE = {
  v: 1,
  w: {
    invoice: { p: ['n', 'v'], f: { pl: 'invoices', s: 'invoices', pa: 'invoiced' }, g: { n: ['an itemized statement of money owed for goods shipped or services rendered'], v: ['send a bill to'] } },
    bank: { p: ['n'], f: { pl: 'banks' }, g: { n: ['sloping land beside a river or lake', 'a financial institution that accepts deposits'] } },
    postpone: { p: ['v'], f: { pa: 'postponed' }, g: { v: ['hold back to a later time'] } },
    organise: { p: ['v'] }, organize: { p: ['v'] }, january: { p: ['n'] }, overdue: { p: ['adj'] }, leave: { p: ['v'], f: { pa: 'left' } }, left: { p: ['adj'] }, zebra: { p: ['n'] },
  },
};
const ENGLISH = [
  en('invoice', 'noun', [tr('ho\u0301a đơn', 'bill'), tr('hoá đơn', 'bill')]),
  en('bank', 'noun', [], [{ glosses: ['x'], translations: [tr('ngân hàng', 'institution'), tr('銀行', 'institution')] }, { glosses: ['y'], translations: [tr('bờ', 'edge of river or lake')] }]),
  en('organize', 'verb', [tr('tổ chức', 'to arrange')]),
  en('January', 'name', [tr('tháng một', 'first month')]),
  en('unknownword', 'noun', [tr('gì đó', 'x')]),
  en('zebra', 'noun', [{ code: 'fr', lang_code: 'fr', word: 'zèbre' }]),
];
const VIETNAMESE = [
  vn('hoãn', 'verb', 'to postpone; to delay'), vn('đình', 'verb', 'to postpone', { tags: ['archaic'] }), vn('chửa trâu', 'adj', 'overdue (of pregnancy)'),
  vn('ngựa vằn', 'noun', 'a zebra'), vn('延', 'verb', 'to postpone'), vn('trì hoãn', 'noun', 'postpone'),
];
const SENT = [
  [1, 'vie', 'Vui lòng gửi hóa đơn cho văn phòng của chúng tôi.', 'lan'], [2, 'vie', 'Chết tiệt.', 'lan'], [3, 'vie', 'Ngân hàng đóng cửa lúc năm giờ chiều.', '\\N'],
];
const SENT_EN = [
  [11, 'eng', 'Please send the invoice to our office by Friday.', 'kim'], [12, 'eng', 'Damn it.', 'kim'], [13, 'eng', 'The bank closes at five in the afternoon.', 'kim'],
];
const tsv = (rows) => `${rows.map((r) => r.join('\t')).join('\n')}\n`;

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-dict-vi-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  put('core.js', serializeCore(CORE));
  put('kaikki-en-vi.jsonl', ENGLISH.join('\n'));
  put('kaikki-vi.jsonl', VIETNAMESE.join('\n'));
  put('vie_sentences_detailed.tsv', tsv(SENT));
  put('eng_sentences_detailed.tsv', tsv(SENT_EN));
  put('vie-eng_links.tsv', tsv([[1, 11], [2, 12], [3, 13], [99, 11]]));
  return { dir, opts: { src: dir, out: path.join(dir, 'out.js'), coreFile: path.join(dir, 'core.js'), date: '2027-01-02', log: quiet } };
}

/** TA có dict và dict-rank; globals gán vào window. */
function app({ core = null, vi = null, learner = null } = {}) {
  const TA = loadDomain(['js/core/namespace.js', 'js/domain/dict.js', 'js/domain/dict-rank.js'], { globals: { marker: {} } });
  return { TA, opts: { core, vi, learner } };
}

test('Từ điển Việt, bzip2: giải nén đúng bản nén chuẩn (RLE, nhiều luồng), báo lỗi khi hỏng hoặc cụt', () => {
  const buf = Buffer.from(BZ2, 'base64');
  const want = `${'Xin chào, đây là câu thử.\n'.repeat(3)}${'a'.repeat(600)}\nsecond\n`;
  assert.equal(Buffer.concat([...bunzip2(buf)]).toString(), want);
  assert.throws(() => [...bunzip2(buf.subarray(0, 60))], /bzip2 hỏng/);
  const bad = Buffer.from(buf);
  bad[12] ^= 1; // CRC của khối đầu
  assert.throws(() => [...bunzip2(bad)], /CRC/);
  assert.throws(() => [...bunzip2(Buffer.from('khong phai'))], /BZh/);
});

test('Từ điển Việt, chia dòng: dòng và chữ nhiều byte bị cắt giữa hai mẩu vẫn nguyên', () => {
  const src = Buffer.from('đơn hàng\n\nhóa đơn\ncuối');
  for (const size of [1, 2, 5, 100]) {
    const got = [], s = lineSplitter((l) => got.push(l.toString()));
    for (let i = 0; i < src.length; i += size) s.push(src.subarray(i, i + size));
    s.end();
    assert.deepEqual(got, ['đơn hàng', 'hóa đơn', 'cuối']);
  }
});

test('Từ điển Việt, làm sạch nghĩa: NFC, bỏ ngoặc, chữ Hán, từ tục; trùng theo cách đặt dấu', () => {
  assert.equal(cleanVi('  ho\u0301a   đơn (thương mại) '), 'hóa đơn');
  for (const x of ['銀行', 'đéo', '', 'x'.repeat(61), 'please verify']) assert.equal(cleanVi(x), '');
  assert.equal(viKey('Hóa đơn'), viKey('hoá đơn'));
  assert.equal(viKey('thủy'), viKey('thuỷ'));
  assert.notEqual(viKey('ma'), viKey('má'));
  assert.notEqual(viKey('bo'), viKey('bơ'));
});

test('Từ điển Việt, bộ đọc kaikki: gom theo nghĩa và từ loại, bỏ nhãn cổ/tục, từ viết hoa chỉ khi không có từ thường', () => {
  assert.equal(slimEnglish(ENGLISH[5]), null, 'không có bản dịch tiếng Việt');
  assert.equal(slimEnglish('{"vi" hỏng'), null);
  const e = slimEnglish(Buffer.from(en('x', 'noun', [tr('một', 'a'), tr('hai', 'a'), tr('ba', 'b', { tags: ['archaic'] }), tr('bốn', '(obsolete) c')])));
  assert.deepEqual(sensesOf(e), [{ en: 'a', vi: ['một', 'hai'] }]);
  const m = createMeanings(new Set(['bank', 'may', 'january']));
  for (const l of [en('bank', 'noun', [tr('ngân hàng', 'i')]), en('bank', 'verb', [tr('gửi tiền', 'd')]), en('Bank', 'name', [tr('Băng', 'z')]), en('January', 'name', [tr('tháng một', 'm')]), en('may', 'suffix', [tr('có lẽ', 's')])]) m.add(slimEnglish(l));
  const r = m.result();
  assert.deepEqual(r.get('bank'), { n: [{ en: 'i', vi: ['ngân hàng'] }], v: [{ en: 'd', vi: ['gửi tiền'] }] });
  assert.ok(r.get('january').n && !r.has('may'));
});

test('Từ điển Việt, chiều ngược: chú nghĩa phải đúng bằng lemma, động từ có "to", bỏ nghĩa có hạn định, cổ, chữ Nôm', () => {
  const r = createReverse(new Set(Object.keys(CORE.w)), (k) => CORE.w[k].p);
  VIETNAMESE.forEach((l) => r.add(l));
  assert.deepEqual([...r.result()], [['postpone', { v: ['hoãn'] }], ['zebra', { n: ['ngựa vằn'] }]]);
  const map = new Map([['organize', { v: [] }]]);
  assert.equal(shareSpellings(map, new Set(['organise', 'organize'])), 1);
  assert.ok(map.has('organise'));
});

test('Từ điển Việt, Tatoeba: lọc câu ngắn, dài, tục, nhiều câu, thiếu dấu; "left" không tính cho leave', () => {
  const vi = 'Vui lòng gửi hóa đơn cho tôi.';
  assert.ok(goodPair('Please send me the invoice today.', vi));
  for (const [a, b] of [['Send it.', vi], [`Please send ${'the invoice '.repeat(12)}.`, vi], ['Please send me the fucking invoice.', vi], ['He shot a man. Then he ran away.', vi],
    ['please send me the invoice today', vi], ['Please send me the invoice today.', 'Gui hoa don cho toi.'], ['Please send me the invoice today.', 'Đồ chó đẻ, gửi hóa đơn.']]) assert.ok(!goodPair(a, b), a);
  assert.deepEqual(parseSentence('5\tvie\tXin chào.\t\\N\tx'), { id: 5, text: 'Xin chào.', by: '' });
  const s = (id, text) => ({ en: { id, text, by: 'a' }, vi: { id: id + 1, text: 'Đây là câu.', by: 'b' } });
  const got = pickExamples([s(1, 'Please turn left at the next corner.'), s(3, 'We postponed the meeting until Monday morning.'), s(5, 'The manager will leave the office soon.')], CORE);
  assert.deepEqual([got.get('left'), got.get('leave'), got.get('postpone')], [[0], [2], [1]]);
});

test('Từ điển Việt, trần kích thước: rút gọn theo bậc cho vừa, không vừa thì báo lỗi; tệp đọc lại được', () => {
  const keys = Array.from({ length: 200 }, (_, i) => `w${i}`);
  const parts = { lemmas: new Set(keys), meanings: new Map(keys.map((k) => [k, { n: Array.from({ length: 5 }, (_, i) => ({ en: `gloss number ${i} `.repeat(8), vi: ['một', 'hai', 'ba', 'bốn', 'năm'] })) }])) };
  const full = fitToSize(parts, {});
  assert.equal(full.tier, 0);
  const small = fitToSize(parts, {}, { maxBytes: Math.floor(full.bytes / 2) });
  assert.ok(small.tier > 0 && small.bytes <= full.bytes / 2 && small.bytes === Buffer.byteLength(small.text));
  assert.equal(Object.keys(small.dict.entries).length, 200, 'rút gọn không làm mất lemma');
  assert.throws(() => fitToSize(parts, {}, { maxBytes: 500 }), /trần 500/);
  const d = assemble(parts);
  assert.deepEqual(parseVi(serializeVi(d)), d);
  assert.throws(() => parseVi('window.X = {}'), /TA_DICT_VI/);
});

test('Từ điển Việt, dựng từ fixture: tất định, ghi công, bỏ câu thiếu tác giả; --no-tatoeba; thiếu nguồn bắt buộc', async (t) => {
  const { dir, opts } = fixture(t);
  const r = await build(opts);
  const text = fs.readFileSync(r.file, 'utf8');
  const d = parseVi(text);
  assert.deepEqual(d.entries.invoice, { m: { n: [['hóa đơn', 'bill']] }, x: [0] });
  assert.deepEqual(d.entries.organise, d.entries.organize);
  assert.deepEqual(d.examples, [['Please send the invoice to our office by Friday.', 'Vui lòng gửi hóa đơn cho văn phòng của chúng tôi.', 11, 1, 0, 1]]);
  assert.deepEqual([d.authors, d.version, d.generatedAt], [['kim', 'lan'], 1, '2027-01-02']);
  assert.deepEqual(d.sources.map((s) => s.license), ['CC BY-SA 4.0', 'CC BY 2.0 FR']);
  await build(opts);
  assert.equal(fs.readFileSync(r.file, 'utf8'), text);
  assert.match(fs.readFileSync(r.notice, 'utf8'), /CC BY-SA 4\.0[\s\S]*CC BY 2\.0 FR/);

  const cli = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'dict-vi-build.mjs'), '--fixture', dir, '--no-tatoeba', '--out', path.join(dir, 'cli.js')], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  const c = parseVi(fs.readFileSync(path.join(dir, 'cli.js'), 'utf8'));
  assert.deepEqual([c.examples, c.sources.map((s) => s.id)], [[], ['wiktionary']]);

  fs.rmSync(path.join(dir, 'kaikki-en-vi.jsonl'));
  await assert.rejects(build(opts), /thiếu nguồn bắt buộc: kaikki-en/);
});

test('Từ điển Việt, tải: chỉ gọi máy chủ cho phép, không kèm dữ liệu cá nhân, tệp đứt giữa chừng không để lại', async (t) => {
  const { dir, opts } = fixture(t);
  fs.rmSync(path.join(dir, 'kaikki-en-vi.jsonl'));
  fs.rmSync(path.join(dir, 'kaikki-vi.jsonl'));
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([url, init]);
    if (/Vietnamese/.test(url)) return new Response(new ReadableStream({ start(c) { c.enqueue(Buffer.from('{"word"')); }, pull(c) { c.error(new Error('đứt')); } }));
    return new Response(`${ENGLISH.join('\n')}\n{"word":"no"}\n`, { headers: { 'last-modified': 'Fri, 30 Oct 2026 23:09:26 GMT' } });
  };
  const r = await build({ ...opts, download: true, fetch });
  assert.deepEqual(r.missing, ['kaikki-vi']);
  assert.ok(!fs.readdirSync(dir).some((f) => /\.part$/.test(f)));
  assert.equal(parseVi(fs.readFileSync(r.file, 'utf8')).sources[0].version, '2026-10-30');
  for (const [url, init] of calls) {
    assert.ok(HOSTS.includes(new URL(url).hostname));
    assert.equal(init.redirect, 'error');
    assert.doesNotMatch(JSON.stringify(init.headers), /@/);
  }
  assert.ok(SOURCES.every((s) => s.url.startsWith('https://') && HOSTS.includes(new URL(s.url).hostname)));
});

test('TA.dict: thiếu TA_DICT_VI thì tra như cũ; có thì gắn nghĩa Việt đúng nghĩa Anh, phần còn lại ở looseVi', async (t) => {
  const { opts } = fixture(t);
  const vi = parseVi(fs.readFileSync((await build(opts)).file, 'utf8'));
  const { TA } = app();
  const D = TA.dict;
  assert.equal(D.currentVi(), null);
  assert.equal(D.lookupVi('bank'), null);
  assert.equal(D.lookup('bank'), null, 'chưa nạp kho nào');
  const old = plain(D.lookupCore('bank', '', CORE));
  assert.ok(!('looseVi' in old) && !('viSource' in old) && old.senses.every((s) => !('vi' in s)));
  assert.deepEqual(plain(D.lookup('bank', '', { core: CORE })).vi, []);

  const bank = plain(D.lookupCore('banks', 'n', CORE, vi));
  assert.equal(bank.senses[0].vi, 'bờ');
  assert.equal(bank.viSource, 'wiktionary');
  assert.deepEqual(bank.looseVi.concat(bank.senses.filter((s) => s.vi)).map((s) => s.vi).sort(), ['bờ', 'ngân hàng']);
  assert.ok(!('vi' in CORE.w.bank.g.n), 'không sửa lõi');
  assert.deepEqual(plain(D.lookupCore('bank', '', CORE, null)), old, 'vi: null tắt phần ghép');

  const inv = plain(D.lookupVi('invoiced', 'v', { core: CORE, vi }));
  assert.equal(inv.lemma, 'invoice');
  assert.deepEqual(inv.examples[0], {
    en: 'Please send the invoice to our office by Friday.', vi: 'Vui lòng gửi hóa đơn cho văn phòng của chúng tôi.', source: 'tatoeba', license: 'CC BY 2.0 FR',
    licenseUrl: 'https://creativecommons.org/licenses/by/2.0/fr/', credit: 'Tatoeba #11 (kim), #1 (lan)', url: 'https://tatoeba.org/en/sentences/show/11', viUrl: 'https://tatoeba.org/en/sentences/show/1',
  });
  assert.equal(plain(D.lookupVi('zebra', '', { core: CORE, vi })).looseVi[0].reverse, true);
  for (const w of ['constructor', '__proto__', '', null]) assert.equal(D.lookupVi(w, '', { core: CORE, vi }), null);

  const learner = { w: { invoice: { s: [{ p: 'n', t: 'kế toán', v: 'hóa đơn', x: [['Send the invoice.', 'Gửi hóa đơn.']] }, { p: 'v', v: 'xuất hóa đơn' }] } } };
  const all = plain(D.lookup('invoice', '', { core: CORE, learner, vi }));
  assert.deepEqual(all.vi.map((x) => [x.pos, x.vi, x.viSource]), [['n', 'hóa đơn', 'nhip-toeic'], ['v', 'xuất hóa đơn', 'nhip-toeic']], 'kho học tập trước, nghĩa trùng bỏ');
  assert.deepEqual(all.examples.map((x) => x.source), ['nhip-toeic', 'tatoeba']);
  assert.equal(all.senses.length, 2);
  assert.equal(all.viSource, 'nhip-toeic');
});

test('TA.dict: view của dict-rank nhận thẳng kết quả lookupCore, mỗi nghĩa Việt hiện một lần', async (t) => {
  const { opts } = fixture(t);
  const vi = parseVi(fs.readFileSync((await build(opts)).file, 'utf8'));
  const { TA } = app();
  for (const w of ['bank', 'invoice', 'postpone']) {
    const core = TA.dict.lookupCore(w, '', CORE, vi);
    const view = plain(TA.dictRank.buildView({ core, vi: { looseVi: core.looseVi }, word: w }));
    const shown = [...view.senses, ...view.looseVi].map((s) => s.vi).filter(Boolean);
    assert.deepEqual([...shown].sort(), plain(TA.dict.lookupVi(w, '', { core: CORE, vi })).looseVi.map((s) => s.vi).sort(), w);
  }
});

test('TA.dict.ensureVi: nạp một lần, báo lỗi gọn và cho thử lại', async () => {
  const added = [];
  const doc = { createElement: () => ({ setAttribute() {} }), head: { appendChild(s) { added.push(s); } } };
  const { TA } = app();
  await assert.rejects(TA.dict.ensureVi({ doc: null }), /không có trang/);
  const a = TA.dict.ensureVi({ doc }), b = TA.dict.ensureVi({ doc });
  assert.equal(a, b);
  assert.equal(added[0].src, 'data/tu-dien-vi.js');
  added[0].onerror();
  await assert.rejects(a, /không tải được/);
  const again = TA.dict.ensureVi({ doc });
  assert.equal(added.length, 2);
  added[1].onload();
  await assert.rejects(again, /không đúng dạng/);
});

test('data/tu-dien-vi.js đã commit: ≤ 3 MB, khoá thuộc lõi, NFC, đủ ghi công, độ phủ', () => {
  const text = fs.readFileSync(OUT_FILE, 'utf8');
  assert.ok(Buffer.byteLength(text) <= MAX_BYTES && MAX_BYTES === 3145728);
  assert.equal(text, text.normalize('NFC'));
  const d = parseVi(text), core = loadCore();
  assert.equal(serializeVi(d), text, 'tệp do bộ dựng ghi');
  const entries = Object.entries(d.entries);
  assert.ok(entries.every(([k]) => Object.hasOwn(core.w, k)));
  const withVi = entries.filter(([, e]) => e.m || e.r);
  assert.equal(withVi.length, d.stats.withVi);
  assert.ok(withVi.length / Object.keys(core.w).length > 0.6);
  for (const [k, e] of entries) {
    for (const [v] of Object.values(e.m || {}).flat()) for (const x of v.split(', ')) assert.ok(cleanVi(x), `${k}: ${x}`);
    for (const i of e.x || []) assert.ok(d.examples[i], k);
  }
  for (const [a, b, i, j, x, y] of d.examples) assert.ok(goodPair(a, b) && i > 0 && j > 0 && d.authors[x] && d.authors[y], a);
  assert.deepEqual(d.sources.map((s) => [s.id, s.license]), [['wiktionary', 'CC BY-SA 4.0'], ['tatoeba', 'CC BY 2.0 FR']]);
  assert.match(d.entries.employee.m.n[0][0], /nhân viên/);
  assert.ok(fs.existsSync(OUT_FILE.replace(/\.js$/, '.NOTICE.md')));
});
