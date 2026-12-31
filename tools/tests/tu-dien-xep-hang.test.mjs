/**
 * TA.dictRank: LIMITS, hai hồ sơ lọc câu, miễn lọc, khử trùng, trọng số xếp hạng (mục 4.3), buildView, trần 8 KB.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const R = loadDomain(['js/core/namespace.js', 'js/domain/dict-rank.js']).dictRank;
const bytes = (v) => Buffer.byteLength(JSON.stringify(v), 'utf8');
const gdex = (s, forms, profile, extra) => R.gdexToeicV2(s, { forms, profile, ...extra });

test('LIMITS: đúng ngân sách mục 5.1 và không sửa được', () => {
  assert.deepEqual(plain(R.LIMITS), {
    sensesShown: 3, sensesMax: 6, tabsMax: 3, exPerSense: 1, pressShown: 1, pressMax: 2, lookupExShown: 4, lookupExMax: 8, reviewEx: 1,
    collocations: 5, family: 6, synonyms: 5, antonyms: 3, enMax: 140, viMax: 120, cliSensesMax: 6, cliExMax: 2, mwSensesMax: 3,
    mwExPerSense: 1, viewBytes: 8192, dictTimeoutMs: 15000, serverTimeoutMs: 12000, sheetMaxPct: 70,
  });
  assert.ok(Object.isFrozen(R.LIMITS));
});

test('Hồ sơ lọc: câu OEWN ngắn bị press loại nhưng dict giữ', () => {
  const s = 'He addressed the crowd outside the window';
  assert.equal(gdex(s, ['addressed'], 'press').ok, false);
  assert.equal(gdex(s, ['addressed'], 'press').why, 'độ dài');
  assert.equal(R.gdexToeicV2(s, { forms: ['addressed'] }).ok, false, 'mặc định là press');
  assert.equal(gdex(s, ['addressed'], 'dict').ok, true);
});

test('Hồ sơ lọc: luật chữ in hoa từ 6 chữ chỉ áp cho press', () => {
  const s = 'The manager sent the URGENT report to the whole office this morning.';
  assert.deepEqual([gdex(s, ['report'], 'press').ok, gdex(s, ['report'], 'press').why], [false, 'chữ in hoa']);
  assert.equal(gdex(s, ['report'], 'dict').ok, true);
});

test('Hồ sơ dict không áp: hoa đầu, dấu kết, ngoặc, đại từ mở đầu, tên riêng, số', () => {
  const cases = [
    ['pay the invoice to the supplier before the end of the month', 'mảnh cụt'],
    ['Please pay the invoice (before the end of the month.', 'ngoặc lệch'],
    ['They will pay the invoice before the end of the month.', 'phụ thuộc câu trước'],
    ['Staff from Paris and Rome and Tokyo and Hanoi received the invoice.', 'quá nhiều tên riêng'],
    ['The invoice lists 3 desks, 4 chairs, 5 lamps and 6 files.', 'quá nhiều số'],
  ];
  for (const [s, why] of cases) {
    assert.equal(gdex(s, ['invoice'], 'press').why, why, s);
    assert.equal(gdex(s, ['invoice'], 'dict').ok, true, s);
  }
});

test('Cả hai hồ sơ loại: thiếu dạng từ, chủ đề chặn, văn cổ, rác giao diện', () => {
  const cases = [
    'The supplier sent the bill to our office before the deadline.',
    'The invoice arrived while the war closed our office and warehouse.',
    'Thou shalt pay the invoice to the office before the deadline.',
    'Click here to read the invoice for your office before the deadline.',
  ];
  for (const s of cases) for (const p of ['press', 'dict']) assert.equal(gdex(s, ['invoice'], p).ok, false, `${p}: ${s}`);
});

test('press: ngưỡng điểm 12; khớp dạng từ nguyên chữ', () => {
  const good = gdex('The supplier sent the invoice to our office before the deadline.', ['invoice'], 'press');
  assert.equal(good.ok, true);
  assert.ok(good.score >= 12);
  const weak = gdex('The weather in the north was very mild for most people.', ['weather'], 'press');
  assert.deepEqual([weak.ok, weak.why], [false, 'dưới ngưỡng']);
  assert.ok(weak.score < 12);
  assert.equal(gdex('The supplier sent the invoices to our office before the deadline.', ['invoice'], 'press').why, 'không có dạng từ đích');
});

test('Miễn lọc: kho học tập, bài đã học, câu người học dán hoặc đã duyệt', () => {
  const short = 'Check the bill.';
  const opts = { forms: ['invoice'], word: 'invoice', profile: 'press' };
  for (const source of ['nhip-toeic', 'tai-lieu', 'nguoi-hoc']) assert.equal(R.acceptExample({ en: short, source }, opts).ok, true, source);
  assert.equal(R.acceptExample({ sentence: short, confirmed: true, source: { kind: 'press', origin: 'pasted' } }, opts).ok, true);
  assert.equal(R.acceptExample({ sentence: short, source: { kind: 'press', origin: 'pasted' } }, opts).ok, true);
  assert.equal(R.acceptExample({ sentence: short, source: { kind: 'session' } }, opts).ok, true);
  assert.equal(R.acceptExample({ sentence: short, source: { kind: 'press', origin: 'auto' } }, opts).ok, false, 'câu GOV.UK tự lấy vẫn lọc');
  assert.equal(R.acceptExample({ en: short, source: 'wiktionary' }, opts).ok, false);
});

test('isDuplicate: bỏ hoa thường và dấu câu; Jaccard ≥ 0,7; trùng 40 ký tự đầu', () => {
  assert.equal(R.isDuplicate('Pay the invoice today.', 'pay the INVOICE today!'), true);
  assert.equal(R.isDuplicate('a b c d e f g', 'a b c d e f g h i j'), true, '7/10');
  assert.equal(R.isDuplicate('a b c d e f', 'a b c d e f g h i j'), false, '6/10');
  const head = 'You must send your tax return by the deadline';
  assert.equal(R.isDuplicate(`${head} or pay.`, `${head} and then keep every record for five more years at home.`), true);
  assert.equal(R.isDuplicate('The hotel is full.', 'Our flight was delayed.'), false);
  assert.equal(R.isDuplicate('', 'Pay now.'), false);
});

test('scoreExample: nhận chuỗi hoặc { en }, dạng gọi mới và cũ cho cùng điểm', () => {
  const s = 'The manager approved the budget at the meeting.';
  const forms = ['approve', 'approved'];
  const score = R.scoreExample(s, 'approve', forms);
  assert.equal(R.scoreExample({ en: s }, 'approve', forms), score);
  assert.equal(R.scoreExample(s, 'approve', { forms }), score);
  assert.ok(score > R.scoreExample('approval thing', 'approve', forms));
  assert.equal(R.scoreExample('', 'approve'), -100);
});

test('scoreSense: trọng số mục 4.3', () => {
  const s = (sense, opts) => R.scoreSense(sense, opts);
  assert.equal(s({ en: 'a thing' }), 0);
  for (const label of ['obsolete', 'archaic', 'rare', 'military', 'nautical', 'sports', 'slang', 'quân sự', 'hàng hải', 'thể thao', 'từ lóng', 'từ cổ', 'hiếm']) {
    assert.equal(s({ en: 'a thing', labels: [label] }), -8, label);
  }
  for (const label of ['accounting', 'banking', 'business', 'law', 'insurance', 'travel', 'kế toán', 'ngân hàng', 'kinh doanh', 'luật', 'bảo hiểm', 'du lịch']) {
    assert.equal(s({ en: 'a thing', labels: [label] }), 4, label);
  }
  assert.equal(s({ en: '(obsolete) a thing' }), -8, 'nhãn trong ngoặc đầu dòng');
  assert.equal(s({ en: 'a thing', labels: ['computing'] }), 0, 'tin học 0 điểm');
  assert.equal(s({ vi: 'cổ phiếu' }), 0, '"cổ phiếu" không phải nhãn cổ');
  assert.equal(s({ en: 'a report' }), 1.5);
  assert.equal(s({ en: 'a report to the office about the budget and the contract' }), 4.5, 'tối đa 3 từ khoá');
  assert.equal(s({ vi: 'gửi hoá đơn' }), 1.5);
  assert.equal(s({ en: 'a thing' }, { matches2A: true }), 5);
  assert.equal(s({ vi: 'điều ấy' }, { paired: ['điều ấy'] }), 5);
  assert.equal(s({ vi: 'người trông nom' }), -2, 'văn phong FVDP cũ');
  assert.equal(s({ vi: 'điều ấy' }, { fvdp: true }), -2);
  assert.equal(s({ en: 'a thing' }, { index: 2 }), -0.6);
  assert.equal(s({ en: 'a thing' }, { order: 3 }), -0.9);
});

const CORE = {
  word: 'charge', lemma: 'charge', via: 'lemma', pos: ['n', 'v'], senses: [{ pos: 'n', en: 'an impetuous rush' }],
  forms: { lemma: 'charge', plural: 'charges', past: 'charged', pastParticiple: 'charged', ing: 'charging', all: ['charge', 'charges', 'charged', 'charging'] },
  family: Array.from({ length: 9 }, (_, i) => ({ word: `charger${i}`, pos: 'n' })),
  synonyms: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'], antonyms: ['b1', 'b2', 'b3', 'b4'], examples: [],
  level: { cefr: 'B1', ngsl: 498 }, pron: { us: ['/tʃɑːrdʒ/'], uk: ['/tʃɑːdʒ/'] },
};

test('buildView: xếp hạng rồi mới cắt, đúng hợp đồng và ngân sách mục 5.1', () => {
  const wikt = {
    senses: [
      { pos: 'v', en: 'to rush an enemy', labels: ['military'] },
      { pos: 'v', en: 'to place a bearing on a shield' },
      { pos: 'v', en: 'to lay a burden on a beast' },
      { pos: 'v', en: 'to load a gun' },
      { pos: 'v', en: 'to sprinkle a liquid' },
      { pos: 'v', en: 'to lie down on command' },
      { pos: 'v', en: 'to ask a customer to pay a fee for a service', labels: ['business'], examples: ['They charged us a small fee for delivery'] },
      { pos: 'n', en: `a price ${'very '.repeat(60)}long` },
    ],
    collocations: ['free of charge', 'in charge of', 'take charge', 'extra charge', 'service charge', 'bank charge'],
  };
  const view = plain(R.buildView({ core: CORE, wikt, pos: 'v' }));
  assert.deepEqual(Object.keys(view), ['word', 'lemma', 'tabs', 'level', 'pron', 'senses', 'looseVi', 'extra', 'status', 'also']);
  assert.deepEqual(view.tabs, ['v', 'n'], 'từ loại đang chọn đứng đầu');
  assert.equal(view.senses[0].en, 'to ask a customer to pay a fee for a service', 'nghĩa dòng 7 lên đầu');
  assert.equal(view.senses.filter((s) => s.pos === 'v').length, 6);
  assert.ok(!view.senses.some((s) => s.en === 'to rush an enemy'), 'nghĩa quân sự bị đẩy khỏi 6 nghĩa');
  assert.deepEqual(view.senses[0].example, { en: 'They charged us a small fee for delivery', vi: '', source: 'wiktionary' });
  assert.ok(view.senses.every((s) => s.en.length <= 140 && s.vi.length <= 120));
  assert.deepEqual([view.extra.family.length, view.extra.synonyms.length, view.extra.antonyms.length, view.extra.collocations.length], [6, 5, 3, 5]);
  assert.equal(view.extra.forms.source, 'agid');
  assert.deepEqual(view.level, { cefr: 'B1', ngsl: 498 });
  assert.deepEqual(view.status, { online: 'network', missing: [] });
  assert.equal(R.buildView({ core: CORE }).status.online, 'none');
  assert.deepEqual(plain(R.buildView({ core: CORE, online: 'cache', missing: ['vi'] }).status), { online: 'cache', missing: ['vi'] });
});

test('buildView: ghép 2A ở ngưỡng 0,25; nghĩa 2B không đứng cạnh nghĩa Anh chưa khớp; 2C chỉ khi trống', () => {
  const wikt = {
    senses: [{ pos: 'n', en: 'a bill listing goods and prices' }],
    translations: [
      { pos: 'n', gloss: 'bill of goods', vi: ['hoá đơn'] },
      { pos: 'n', gloss: 'sudden attack', vi: ['cuộc tấn công'] },
    ],
  };
  const vi = { senses: [{ pos: 'n', vi: 'Hoá đơn.' }, { pos: 'n', vi: 'danh đơn hàng gửi' }] };
  const wikidata = { en: 'commercial document', vi: 'chứng từ' };
  const view = plain(R.buildView({ wikt, vi, wikidata, word: 'invoice' }));
  const pairs = view.senses.map((s) => [s.en, s.vi, s.viSource]);
  assert.deepEqual(pairs, [['a bill listing goods and prices', 'hoá đơn', 'wiktionary'], ['sudden attack', 'cuộc tấn công', 'wiktionary']]);
  assert.deepEqual(view.looseVi, [{ pos: 'n', vi: 'danh đơn hàng gửi', source: 'vi-wiktionary' }], 'trùng 2A thì gộp, còn lại vào nhóm riêng');
  assert.ok(!JSON.stringify(view).includes('chứng từ'), 'đã có nghĩa Việt thì không dùng Wikidata');

  const only = plain(R.buildView({ core: { word: 'résumé', lemma: 'résumé', pos: ['n'], senses: [{ pos: 'n', en: 'short descriptive summary' }], pron: { us: [], uk: [] } }, wikidata }));
  assert.deepEqual([only.senses[0].vi, only.senses[0].viSource, only.senses[0].enSource], ['chứng từ', 'wikidata', 'wikidata']);
  assert.equal(only.senses[1].vi, '');
  const verb = plain(R.buildView({ core: { word: 'go', lemma: 'go', pos: ['v'], senses: [{ pos: 'v', en: 'move' }], pron: { us: [], uk: [] } }, wikidata: { pos: 'v', vi: 'đi' } }));
  assert.ok(!JSON.stringify(verb).includes('đi"'), 'Wikidata chỉ cho danh từ');
});

test('buildView: phiên âm (mục 2.4): mất mạng thì record để trống, một từ loại thì điền; có mạng thì theo từ loại', () => {
  const record = {
    word: 'record', lemma: 'record', via: 'lemma', pos: ['n', 'v'], senses: [{ pos: 'n', en: 'a written account' }, { pos: 'v', en: 'write down' }],
    pron: { us: ['/ˈrekərd/', '/rɪˈkɔːrd/'], uk: ['/ˈrekɔːd/', '/rɪˈkɔːd/'] },
  };
  const off = plain(R.buildView({ core: record }));
  assert.deepEqual([off.pron.us, off.pron.uk, off.pron.safe], ['', '', false]);
  const online = plain(R.buildView({ core: record, pos: 'v', pron: { byPos: { v: { us: '/rɪˈkɔːrd/', uk: '/rɪˈkɔːd/' }, n: { us: '/ˈrekərd/', uk: '/ˈrekɔːd/' } } } }));
  assert.deepEqual([online.pron.us, online.pron.usSource, online.pron.safe], ['/rɪˈkɔːrd/', 'wiktionary', true]);
  assert.equal(online.pron.byPos.n.us, '/ˈrekərd/');

  const one = plain(R.buildView({ core: { word: 'often', lemma: 'often', pos: ['adv'], senses: [{ pos: 'adv', en: 'many times' }], pron: { us: ['/ˈɔːfən/', '/ˈɔːftən/'], uk: [], ukw: ['/ɒfən/'] } } }));
  assert.deepEqual([one.pron.us, one.pron.usSource, one.pron.safe, one.pron.uk, one.pron.ukw], ['/ˈɔːfən/', 'cmudict', true, '', '/ɒfən/'], 'ukw không trộn vào uk');

  const form = plain(R.buildView({ core: { ...record, word: 'records', via: 'form' } }));
  assert.deepEqual([form.pron.us, form.pron.uk, form.pron.safe], ['', '', false], 'dạng biến đổi không mượn phiên âm của lemma');
});

/** view giả hơn 8 KB: ba từ loại, nghĩa Việt dài có dấu. */
function bigView(tabs = ['v', 'n', 'adj']) {
  const long = 'nghĩa tiếng Việt rất dài '.repeat(5);
  return {
    word: 'issue', lemma: 'issue', tabs: [...tabs], level: { cefr: 'A2' },
    pron: { us: '/ˈɪʃuː/', uk: '/ˈɪʃuː/', ukw: '', safe: true, usSource: 'cmudict', ukSource: 'britfone', byPos: Object.fromEntries(tabs.map((p) => [p, { us: '/ˈɪʃuː/', uk: '/ˈɪʃuː/', safe: true }])) },
    senses: tabs.flatMap((pos) => Array.from({ length: 6 }, (_, i) => ({ pos, en: `${pos} meaning ${i} ${'word '.repeat(20)}`, enSource: 'wiktionary', vi: long, viSource: 'wiktionary', labels: [], example: { en: `Example ${i} ${'text '.repeat(10)}`, vi: '', source: 'wiktionary' } }))),
    looseVi: tabs.flatMap((pos) => [{ pos, vi: long, source: 'vi-wiktionary' }]),
    extra: { forms: { plural: 'issues', past: 'issued', ing: 'issuing', source: 'agid' }, family: [{ word: 'issuer', pos: 'n' }], synonyms: ['topic'], antonyms: [], collocations: [{ text: 'take issue', source: 'wiktionary' }] },
    status: { online: 'network', missing: [] },
  };
}

test('BB-7 trimViewTo8KB: bớt từ loại cuối, cắt đồng bộ tabs, senses, looseVi, pron.byPos; giữ từ loại đang chọn', () => {
  const input = bigView();
  assert.ok(bytes(input) > 8192);
  const before = JSON.stringify(input);
  const out = plain(R.trimViewTo8KB(input));
  assert.equal(JSON.stringify(input), before, 'không sửa view đầu vào');
  assert.ok(bytes(out) <= 8192, `${bytes(out)} byte`);
  assert.equal(out.tabs[0], 'v');
  assert.ok(out.tabs.length < 3 && !out.tabs.includes('adj'));
  const kept = new Set(out.tabs);
  assert.ok(out.senses.every((s) => kept.has(s.pos)));
  assert.ok(out.looseVi.every((s) => kept.has(s.pos)));
  assert.deepEqual(Object.keys(out.pron.byPos), out.tabs);
  if (!kept.has('n')) assert.equal(out.extra.forms.plural, undefined);
  assert.equal(out.extra.forms.past, 'issued');

  // Một từ loại vẫn quá trần: bớt dần mục, từ loại đang chọn còn nguyên
  const tiny = plain(R.trimViewTo8KB(bigView(['adj']), 1500));
  assert.ok(bytes(tiny) <= 1500, `${bytes(tiny)} byte`);
  assert.deepEqual(tiny.tabs, ['adj']);
  assert.ok(tiny.senses.length >= 1 && tiny.senses.every((s) => s.pos === 'adj'));

  const small = { tabs: ['n'], senses: [] };
  assert.equal(R.trimViewTo8KB(small), small);
});

test('buildView: kết quả lớn tự cắt ≤ 8 KB', () => {
  const vi = 'nghĩa tiếng Việt rất dài '.repeat(5);
  const senses = ['v', 'n', 'adj'].flatMap((pos) => Array.from({ length: 6 }, (_, i) => ({ pos, en: `${pos} sense number ${i} ${'detail '.repeat(15)}${i}${pos}`, vi: `${vi}${pos}${i}` })));
  const view = R.buildView({ wikt: { senses }, word: 'issue', pos: 'n' });
  assert.ok(bytes(view) <= 8192, `${bytes(view)} byte`);
  assert.equal(view.tabs[0], 'n');
});

test('buildView: câu OEWN không gắn với nghĩa nào nên chỉ đặt khi từ loại có đúng một nghĩa', () => {
  const core = {
    word: 'address', lemma: 'address', via: 'lemma', pos: ['n', 'v'],
    senses: [{ pos: 'n', en: 'a computer storage location' }, { pos: 'n', en: 'the place where a person can be found' }, { pos: 'v', en: 'speak to' }],
    forms: { lemma: 'address', plural: 'addresses', past: 'addressed', pastParticiple: 'addressed', ing: 'addressing', all: ['address', 'addresses', 'addressed', 'addressing'] },
    examples: ['He listened to an address on minor Roman poets', 'He addressed the crowd outside the window'],
    pron: { us: [], uk: [] },
  };
  const view = plain(R.buildView({ core }));
  assert.deepEqual(view.senses.filter((s) => s.pos === 'n').map((s) => s.example), [null, null]);
  assert.equal(view.senses.find((s) => s.pos === 'v').example.en, 'He addressed the crowd outside the window');
  const one = plain(R.buildView({ core: { ...core, senses: core.senses.slice(1) } }));
  assert.equal(one.senses.find((s) => s.pos === 'n').example.en, 'He listened to an address on minor Roman poets');
});
