/** Bộ đọc từ điển pv = 2: 8 lỗi bảng 4.2, ghép 2A, tách 2B, 2C Wikidata, "alt sp" (offline 100%). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARSER_VERSION, DICT_SOURCES, parseWiktionaryEntry, parseViWiktionary, parseViWiktionaryV2, parseEnTranslationsVi, pairTranslations, mergeDict, buildView } from '../lib/dict.mjs';
import { lookupOnline, onlineClients } from '../lib/dict-online.mjs';
import { fixtureFetch } from '../lib/wikimedia.mjs';

const en = (...lines) => ['==English==', ...lines].join('\n');
const nounPage = (...lines) => en('===Noun===', '{{en-noun}}', ...lines);
const vi = (...lines) => ['{{-eng-}}', ...lines].join('\n');
const lookup = async (data, word, opts = {}, pos = 'n') => {
  const f = fixtureFetch(data);
  const res = await lookupOnline(onlineClients({ fetch: f, minIntervalMs: 0 }), [{ word, pos }], { wikidata: true, ...opts });
  return { data: res.get(word), calls: f.calls.map((u) => new URL(u)) };
};

test('Hằng số: PARSER_VERSION = 2, nguồn mới nhip-toeic và wikidata', () => {
  assert.equal(PARSER_VERSION, 2);
  assert.ok(DICT_SOURCES.includes('nhip-toeic') && DICT_SOURCES.includes('wikidata'));
});

test('Lỗi 1: đọc cú pháp mới =={{langname|en}}== và ==={{section|n}}===, dừng ở ngôn ngữ kế tiếp', () => {
  const page = ['=={{langname|en}}==', '==={{section|n}}===', '# [[hoá đơn|Hoá đơn]].', '==={{section|v}}===', '# Lập hoá đơn.',
    '=={{langname|fr}}==', '==={{section|n}}===', '# tiếng Pháp'].join('\n');
  assert.deepEqual(parseViWiktionary(page).senses, [{ pos: 'n', vi: 'Hoá đơn' }, { pos: 'v', vi: 'Lập hoá đơn' }]);
});

test('Lỗi 2: term, context, nhãn, cx, lb thành labels[] trước khi bỏ đánh dấu', () => {
  const r = parseViWiktionaryV2(vi('{{-noun-}}', '# {{term|Thương mại}} Một.', '# {{context|Pháp lý}} Hai.', '# {{nhãn|Hàng hải}} Ba.', '# {{cx|Từ lóng}} Bốn.', '# {{lb|en|banking}} Năm.'));
  assert.deepEqual(r.senses.map((s) => s.labels), [['Thương mại'], ['Pháp lý'], ['Hàng hải'], ['Từ lóng'], ['banking']]);
  assert.deepEqual(r.senses.map((s) => s.vi), ['Một', 'Hai', 'Ba', 'Bốn', 'Năm']);
  assert.deepEqual(parseWiktionaryEntry(nounPage('# {{lb|en|business}} A bill.'), 'invoice').senses[0].labels, ['business']);
});

test('Lỗi 3 và 8: đọc mọi nghĩa "#" và "##" (kế thừa nhãn cha), xếp hạng rồi mới cắt', () => {
  const lines = Array.from({ length: 8 }, (_, i) => `# Meaning number ${'abcdefgh'[i]} here.`);
  const wikt = parseWiktionaryEntry(nounPage(...lines, '# {{lb|en|business}} A commercial invoice.', '## Narrower use of it.'), 'x');
  assert.equal(wikt.senses.length, 10, 'không còn trần 4 khi đọc');
  assert.deepEqual(wikt.senses[9].labels, ['business'], 'nghĩa con kế thừa nhãn');
  const view = buildView({ word: 'x', wikt });
  assert.equal(view.senses.length, 6);
  assert.equal(view.senses[0].en, 'A commercial invoice.', 'nghĩa có nhãn kinh doanh lên đầu dù đứng thứ 9');
  assert.equal(mergeDict({ wikt }).senses.length, 6);
  const page = vi('{{-noun-}}', '# Một.', '# Hai.', '# Ba.', '# {{term|Kinh doanh}} Bốn.');
  assert.deepEqual(parseViWiktionary(page).senses.map((s) => s.vi), ['Một', 'Hai', 'Bốn'], 'cắt sau khi xếp hạng, giữ thứ tự trang');
});

test('Lỗi 3: nhãn cổ, hiếm, lóng bị đẩy xuống; nghĩa Việt trùng 2A được cộng điểm', () => {
  const page = vi('{{-noun-}}', '# {{term|Từ cổ}} Cổ.', '# (từ hiếm,nghĩa hiếm) Hiếm.', '# Thường.', '# Giữ chỗ, đặt trước.');
  const view = buildView({ word: 'x', vi: parseViWiktionaryV2(page), wikt: { senses: [], translations: [{ pos: 'n', gloss: 'booking', vi: ['đặt trước'] }] } });
  assert.deepEqual(view.looseVi.map((s) => s.vi), ['Giữ chỗ, đặt trước', 'Thường', 'Cổ', '(từ hiếm,nghĩa hiếm) Hiếm']);
});

test('Lỗi 4: gom theo từ loại qua mọi tiêu đề con, khử trùng sau chuẩn hoá', () => {
  const page = vi('{{-tr-verb-}}', '# [[bỏ thầu|Bỏ thầu]].', '{{-intr-verb-}}', '# bỏ thầu', '===Động từ===', '# Bỏ thầu;');
  assert.deepEqual(parseViWiktionaryV2(page).senses.map((s) => s.vi), ['Bỏ thầu']);
});

test('Lỗi 5: rác FVDP: ((…)) thành (…), bỏ dòng thành ngữ lạc', () => {
  const page = vi('{{-noun-}}', "# ((thường) số nhiều) Tiền công.", "# '''claim credit''' or '''claim responsibility''': Nhận công.", '# ((từ Mỹ)) Phiếu.');
  assert.deepEqual(parseViWiktionaryV2(page).senses.map((s) => s.vi), ['(thường số nhiều) Tiền công', '(từ Mỹ) Phiếu']);
});

const RESUME = en('===Etymology 1===', '====Verb====', '{{en-verb}}', '# To start again.', '===Etymology 2===', '====Noun====', '{{en-noun}}', '# A summary of one\'s career.');

test('Lỗi 6: trang chỉ có "alt sp" thì theo đúng một bước, giữ neo #Etymology_2', async () => {
  const alt = nounPage('# {{alt sp|en|resume#Etymology_2}}');
  assert.deepEqual(parseWiktionaryEntry(alt, 'résumé').alt, { title: 'resume', anchor: 'Etymology_2' });
  assert.equal(parseWiktionaryEntry(nounPage('# {{plural of|en|x}}'), 'xs').alt, undefined, 'mẫu dạng biến đổi khác vẫn bỏ');
  const { data, calls } = await lookup({ en: { résumé: alt, resume: RESUME } }, 'résumé');
  assert.deepEqual(data.wikt.senses.map((s) => `${s.pos}:${s.en}`), ["n:A summary of one's career."], 'không lấy động từ resume');
  assert.equal(calls.filter((u) => u.hostname === 'en.wiktionary.org').length, 2);
  const chain = await lookup({ en: { color: nounPage('# {{alternative spelling of|en|colour}}'), colour: nounPage('# {{alt sp|en|kolour}}'), kolour: nounPage('# Deep.') } }, 'color');
  assert.deepEqual(chain.data.wikt.senses, []);
  assert.equal(chain.calls.filter((u) => u.hostname === 'en.wiktionary.org').length, 2, 'không theo bước thứ hai');
});

test('Lỗi 7 (2A): đọc trans-top, trans-top-also và mọi mẫu dịch tiếng Việt; bỏ t-needed, t-check, chữ Hán', () => {
  const page = nounPage('# A bill.', '====Translations====',
    '{{trans-top|id=Q1|a bill}}', '* Vietnamese: {{t+|vi|hoá đơn}}, {{tt+|vi|bưu điện|tr=郵電}}, {{t|vi|phiếu}}, {{tt|vi|財款}}', '{{trans-bottom}}',
    '{{trans-top-also|to continue|resume}}', '* Vietnamese: [[tiếp tục]] [[lại]], 財款', '{{trans-bottom}}',
    '{{trans-top|more}}', '*: Vietnamese: {{t-simple|vi|đơn}}, {{l|vi|biên lai}}, {{t-needed|vi}}, {{t-check|vi|sai}}', '* French: {{t+|fr|facture}}', '{{trans-bottom}}',
    '{{trans-see|bill}}', '{{trans-top|nothing}}', '* Vietnamese: {{t-needed|vi}}', '{{trans-bottom}}');
  assert.deepEqual(parseEnTranslationsVi(page), [
    { pos: 'n', gloss: 'a bill', vi: ['hoá đơn', 'bưu điện', 'phiếu'] },
    { pos: 'n', gloss: 'to continue', vi: ['tiếp tục lại'] },
    { pos: 'n', gloss: 'more', vi: ['đơn', 'biên lai'] },
  ]);
});

test('Lỗi 7: ghép theo Jaccard ≥ 0,25; không khớp thì trans-top làm nghĩa Anh của cặp', () => {
  const wikt = { senses: [{ pos: 'n', en: 'reserve seat hotel flight', examples: [] }, { pos: 'n', en: 'alpha beta gamma delta epsilon', examples: [] }],
    translations: [{ pos: 'n', gloss: 'reserve', vi: ['đặt chỗ'] }, { pos: 'n', gloss: 'alpha', vi: ['lạ'] }, { pos: 'v', gloss: 'reserve seat hotel flight', vi: ['đặt'] }] };
  const { wiktSenses, paired } = pairTranslations(wikt);
  assert.deepEqual(wiktSenses.map((s) => [s.pos, s.en, s.vi || '']), [
    ['n', 'reserve seat hotel flight', 'đặt chỗ'],       // đúng 0,25
    ['n', 'alpha beta gamma delta epsilon', ''],         // 0,2: không đặt nghĩa Việt cạnh
    ['n', 'alpha', 'lạ'],
    ['v', 'reserve seat hotel flight', 'đặt'],           // khác từ loại: không ghép vào danh từ
  ]);
  assert.deepEqual(paired, ['đặt chỗ', 'lạ', 'đặt']);
  const d = mergeDict({ wikt });
  assert.deepEqual(d.senses.find((s) => s.vi === 'đặt chỗ'), { pos: 'n', en: 'reserve seat hotel flight', vi: 'đặt chỗ', source: 'wiktionary' });
});

test('2B: nghĩa Việt chưa khớp tách sang looseVi, gộp trùng với 2A, tối đa 6, không đứng cạnh nghĩa Anh', () => {
  const page = vi('{{-noun-}}', '# Hoá đơn.', ...Array.from({ length: 9 }, (_, i) => `# Nghĩa ${'abcdefghi'[i]}.`));
  assert.equal(parseViWiktionaryV2(page, { paired: ['hoá đơn'] }).looseVi.length, 6);
  assert.ok(parseViWiktionaryV2(page, { paired: ['hoá đơn'] }).looseVi.every((s) => s.vi !== 'Hoá đơn' && s.source === 'vi-wiktionary'));
  const view = buildView({ word: 'invoice', vi: parseViWiktionaryV2(page), wikt: parseWiktionaryEntry(nounPage('# A commercial document.'), 'invoice') });
  assert.equal(view.looseVi.length, 6);
  assert.deepEqual(view.senses.map((s) => [s.en, s.vi, s.viSource]), [['A commercial document.', '', '']]);
});

const WD = {
  search: { invoice: ['Q1', 'Q2'] },
  entities: {
    Q1: { labels: { en: { value: 'Invoice' }, vi: { value: 'Ban nhạc' } }, descriptions: { en: { value: 'American rock band' } } },
    Q2: { labels: { en: { value: 'invoice' }, vi: { value: 'Hóa đơn' } }, descriptions: { en: { value: 'commercial document issued by a seller' } } },
  },
};
const wdCalls = (calls) => calls.filter((u) => u.hostname === 'www.wikidata.org').length;

test('2C: Wikidata chỉ cho danh từ, chỉ khi 2A và 2B đều trống, mô tả phải khớp', async () => {
  const page = nounPage('# A commercial document issued by a seller to a buyer.');
  let r = await lookup({ en: { invoice: page }, wikidata: WD }, 'invoice');
  assert.deepEqual(r.data.wikidata, { en: 'commercial document issued by a seller', vi: 'Hóa đơn' });
  const view = buildView({ word: 'invoice', wikt: r.data.wikt, wikidata: r.data.wikidata });
  assert.deepEqual([view.senses[0].vi, view.senses[0].viSource, view.senses[0].enSource], ['Hóa đơn', 'wikidata', 'wiktionary']); // khớp nghĩa Wiktionary thì gắn vào đó, ghi cả hai nguồn
  r = await lookup({ en: { invoice: page }, vi: { invoice: vi('{{-noun-}}', '# Danh đơn.') }, wikidata: WD }, 'invoice');
  assert.equal(wdCalls(r.calls), 0, 'có 2B thì không hỏi');
  r = await lookup({ en: { invoice: `${page}\n====Translations====\n{{trans-top|bill}}\n* Vietnamese: {{t|vi|hoá đơn}}` }, wikidata: WD }, 'invoice');
  assert.equal(wdCalls(r.calls), 0, 'có 2A thì không hỏi');
  r = await lookup({ en: { invoice: en('===Verb===', '{{en-verb}}', '# To bill.') }, wikidata: WD }, 'invoice', {}, 'v');
  assert.equal(wdCalls(r.calls), 0, 'không phải danh từ');
  r = await lookup({ en: { invoice: nounPage('# A small wild bird of the north.') }, wikidata: WD }, 'invoice');
  assert.equal(r.data.wikidata, undefined);
});

test('IPA mất mạng: chỉ điền khi giọng đó có một bản hoặc từ có một từ loại', () => {
  const core = (pos, us, uk) => ({ word: 'record', lemma: 'record', via: 'lemma', pos, senses: pos.map((p) => ({ pos: p, en: `meaning ${p}` })), pron: { us, uk } });
  const two = buildView({ word: 'record', core: core(['n', 'v'], ['/a/', '/b/'], ['/c/']) });
  // Giọng Mỹ có hai cách đọc: vẫn hiện giọng Anh nhưng không tự điền (safe=false)
  assert.deepEqual([two.pron.us, two.pron.uk, two.pron.usSource, two.pron.ukSource, two.pron.safe], ['', '/c/', '', 'britfone', false]);
  assert.deepEqual(two.pron.byPos.v, { us: '', uk: '/c/', safe: false });
  const one = buildView({ word: 'record', core: core(['n'], ['/a/', '/b/'], []) });
  assert.deepEqual([one.pron.us, one.pron.usSource], ['/a/', 'cmudict']);
  assert.equal(buildView({ word: 'records', core: { ...core(['n'], ['/a/'], []), via: 'form' } }).pron.safe, false, 'dạng biến đổi không mượn phiên âm của từ gốc');
});

test('Ví dụ trong view: hồ sơ "dict" (6–20 từ, đúng dạng từ), một câu mỗi nghĩa, không có thì null', () => {
  const wikt = parseWiktionaryEntry(nounPage('# A list.', "#: {{ux|en|No invoice.}}", '# A bill.', '#: {{ux|en|Please send the invoice to our office today.}}'), 'invoice');
  const view = buildView({ word: 'invoice', wikt });
  assert.deepEqual(view.senses.map((s) => s.example && s.example.en), [null, 'Please send the invoice to our office today.']);
});
