/**
 * Bộ từ theo sách (TA.vocabPacks) và chống trùng thẻ (TA.vocab.wordKey):
 *   1. wordKey: "carry-on baggage" = "carry on baggage" trong importRows, stats, wordKeys; U.fold không đổi;
 *   2. packId đánh dấu thẻ do bộ tạo; "Gỡ bộ này" chỉ gỡ thẻ của bộ còn mới và chưa sửa;
 *   3. bộ theo sách dựng từ catalog của TA.visualDict (fixture, không dùng dữ liệu thật của người học), số Stage tuỳ ý;
 *   4. giọng IPA theo cài đặt phát âm, câu thông báo trung thực; Nhịp không kèm sẵn danh sách từ trích từ sách;
 *   5. Stage lớn (700 từ) dựng nhanh, một lượt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const deepEq = (a, b, msg) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, msg);

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/dict.js', 'js/domain/vocab-packs.js', 'js/domain/visual-dict.js',
];

function load({ withDictCore = false, catalog = null } = {}) {
  const mem = new Map();
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/' },
    document: { documentElement: {}, body: null, querySelector: () => null, getElementById: () => null, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) },
    addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }),
    TA_CONTENT: null, URL, URLSearchParams, Date, Math, Number, String, Array, Object, Map, Set, WeakMap, WeakSet, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win; win.globalThis = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(read(rel), ctx, { filename: rel });
  if (withDictCore) vm.runInContext(read('data/tu-dien-loi.js'), ctx, { filename: 'data/tu-dien-loi.js' });
  if (catalog) win.TA_VISUAL_DICT = catalog;
  return { TA: win.TA, win };
}

const fresh = () => ({ vocab: [] });

function fixtureCatalog(perStage = { 1: 3, 2: 2, 4: 2 }) {
  const words = [];
  const stages = [];
  for (const [st, n] of Object.entries(perStage)) {
    stages.push({ stage: Number(st), title: `Chủ đề ${st}`, subtitle: `Unit ${st}`, wordCount: n });
    for (let i = 0; i < n; i++) {
      words.push({
        id: `p${st}_w${i}`, word: i === 0 ? '★ carry-on baggage' : `fixword${st}x${i}`, key: 'k', ipa: i === 1 ? '' : '/ˈtɛst/',
        pos: 'n', vi: `nghĩa ${st}-${i}`, collocation: `coll ${i}`, example: `Example ${st}-${i}.`, exampleVi: `Ví dụ ${st}-${i}.`,
        note: i === 2 ? 'ghi chú sách' : '', stage: Number(st), unit: '001', unitTitle: 'Khu phố', page: 3, bookPage: 2, cropId: null,
      });
    }
  }
  return { version: 1, source: '4800 Visual TOEIC Words', stages, units: [], pages: {}, crops: {}, words };
}

test('wordKey: gạch nối, en-dash, gạch dưới, khoảng trắng và dấu câu hai đầu cùng một khoá; ngoặc và gạch chéo thì không', () => {
  const { TA } = load();
  const k = TA.vocab.wordKey;
  for (const v of ['carry on baggage', 'Carry-on baggage', 'carry–on  baggage', 'carry_on baggage', ' carry-on baggage. ', '★ carry-on baggage', '“carry-on baggage', 'carry-on\u00AD baggage', 'carry\u200B-on baggage', '\uFEFFcarry-on baggage']) {
    assert.equal(k(v), 'carry on baggage', JSON.stringify(v));
  }
  assert.equal(k('Café'), 'cafe');
  assert.notEqual(k('(hand)rail'), k('handrail'), 'không đoán chữ trong ngoặc');
  assert.notEqual(k('lofty / towering'), k('lofty'), 'không tách gạch chéo');
  assert.equal(k("workers’ rights"), "workers' rights");
  assert.equal(k('---'), '');
  assert.equal(k(null), '');
  assert.equal(TA.util.fold('carry-on'), 'carry-on', 'U.fold toàn cục giữ nguyên (ô tìm kiếm dùng nó)');
});

test('importRows chống trùng biến thể dấu gạch nối, kể cả trong cùng lô; wordKeys & findDuplicate cùng khoá', () => {
  const { TA } = load();
  const st = fresh();
  TA.vocab.add(st, { word: 'carry-on baggage', meaning: 'hành lý xách tay' });
  const res = TA.vocab.importRows(st, [
    { word: 'carry on baggage', meaning: 'x' },
    { word: 'Check-in desk', meaning: 'quầy làm thủ tục' },
    { word: 'check in desk', meaning: 'y' },
  ]);
  deepEq(res, { added: 1, updated: 0, skipped: 2, total: 3 });
  assert.equal(st.vocab.length, 2);
  assert.ok(TA.vocab.wordKeys(st).has('carry on baggage'));
  assert.ok(TA.vocab.findDuplicate(st, 'Carry on baggage'));
});

test('stats đếm "đã có" qua biến thể gạch nối và không đếm hai lần', () => {
  const { TA } = load({ catalog: fixtureCatalog() });
  // bộ sách: "★ carry-on baggage" (bỏ ★) ~ thẻ "Carry on baggage"
  const st2 = fresh();
  TA.vocab.add(st2, { word: 'Carry on BAGGAGE', meaning: 'm' });
  deepEq(TA.vocabPacks.stats(st2, 'sach-s01'), { total: 3, existing: 1, remaining: 2 });
});

test('packId: nhập bộ đánh dấu thẻ mới tạo, không gắn lên thẻ có sẵn kể cả chế độ fill', () => {
  const { TA } = load({ catalog: fixtureCatalog({ 1: 40 }) });
  const st = fresh();
  TA.vocab.add(st, { word: 'carry on baggage', meaning: '' });
  const items = TA.vocabPacks.materialize('sach-s01', { accent: 'us' });
  assert.equal(items.length, 40);
  assert.ok(items.every((x) => x.packId === 'sach-s01'));
  const res = TA.vocab.importRows(st, items, { duplicateMode: 'fill' });
  assert.equal(res.added, 39);
  assert.equal(st.vocab.filter((v) => v.packId === 'sach-s01').length, 39);
  assert.ok(!st.vocab[0].packId, 'thẻ của người học không bị gắn packId');
  deepEq(st.vocab[0].tags, ['4800-toeic', 'sach-s01']);
});

test('Gỡ bộ này: chỉ gỡ thẻ của bộ còn mới và chưa sửa; thẻ đã ôn, đã sửa, của người học được giữ', () => {
  const { TA } = load({ catalog: fixtureCatalog({ 1: 40, 2: 40 }) });
  const st = fresh();
  const own = TA.vocab.add(st, { word: 'my own word', meaning: 'm', tags: ['4800-toeic', 'sach-s01'] });
  TA.vocab.importRows(st, TA.vocabPacks.materialize('sach-s01', {}));
  const packCards = st.vocab.filter((v) => v.packId === 'sach-s01');
  assert.equal(packCards.length, 40);
  // một thẻ đã ôn, một thẻ đã sửa
  packCards[0].srs = { ...packCards[0].srs, reps: 2, last: '2026-10-11' };
  TA.vocab.update(st, packCards[1].id, { note: 'tự ghi' });
  packCards[1].updatedAt = new Date(Date.parse(packCards[1].createdAt) + 5000).toISOString();
  // thẻ của bộ khác không bị đụng
  // (Stage 2 cũng có "carry-on baggage" nên chỉ tạo 39 thẻ mới)
  TA.vocab.importRows(st, TA.vocabPacks.materialize('sach-s02', {}));

  const plan = TA.vocabPacks.removalPlan(st, 'sach-s01');
  deepEq({ t: plan.total, r: plan.removable, k: plan.kept }, { t: 40, r: 38, k: 2 });
  const out = TA.vocabPacks.remove(st, 'sach-s01');
  deepEq(out, { removed: 38, kept: 2 });
  assert.equal(st.vocab.filter((v) => v.packId === 'sach-s01').length, 2);
  assert.equal(st.vocab.filter((v) => v.packId === 'sach-s02').length, 39);
  assert.ok(st.vocab.includes(own), 'thẻ người học còn nguyên');
  assert.equal(TA.vocabPacks.remove(st, 'sach-s01').removed, 0, 'gỡ lần hai không gỡ thêm');
  assert.equal(TA.vocabPacks.removalPlan(st, 'khong-co').total, 0);
});

test('bộ theo sách: từ catalog fixture, đủ trường của thẻ, bỏ ★, số Stage tuỳ ý, packId và nhãn nguồn trung thực', () => {
  const { TA } = load({ catalog: fixtureCatalog() });
  const list = TA.vocabPacks.bookList();
  deepEq(list.map((p) => [p.id, p.stage, p.count]), [['sach-s01', 1, 3], ['sach-s02', 2, 2], ['sach-s04', 4, 2]]);
  assert.equal(list[0].title, 'Stage 01 · Chủ đề 1');
  assert.match(TA.vocabPacks.BOOK_SOURCE_LABEL, /tự dựng trên máy.*tai-lieu\/visual-toeic.*không đi kèm Nhịp/);

  const items = TA.vocabPacks.materialize('sach-s01', { accent: 'us', today: '2026-10-10' });
  assert.equal(items.length, 3);
  const a = items[0];
  assert.equal(a.word, 'carry-on baggage');
  assert.equal(a.meaning, 'nghĩa 1-0');
  assert.equal(a.ipa, '/ˈtɛst/');
  assert.equal(a.example, 'Example 1-0.');
  assert.equal(a.collocations, 'coll 0');
  assert.match(a.note, /^Dịch VD: Ví dụ 1-0\. · 4800 Visual TOEIC · Unit 001 \(Khu phố\)$/);
  assert.match(items[2].note, /Dịch VD: Ví dụ 1-2\. · ghi chú sách · 4800/);
  assert.equal(a.packId, 'sach-s01');
  deepEq(a.tags, ['4800-toeic', 'sach-s01']);
  assert.ok(!('dict' in a), 'không nhét khối dict vào từng thẻ');
  assert.equal(TA.vocabPacks.materialize('sach-s09').length, 0);

  const st = fresh();
  TA.vocab.add(st, { word: 'Carry on baggage', meaning: 'm' });
  const res = TA.vocab.importRows(st, items);
  deepEq(res, { added: 2, updated: 0, skipped: 1, total: 3 });
  assert.equal(st.vocab.filter((v) => v.packId === 'sach-s01').length, 2);
  assert.equal(TA.vocabPacks.newItems(st, items).length, 0, 'sau khi nhập không còn mục nào mới');
});

test('bộ theo sách: IPA sách trống thì lấy từ lõi từ điển; không có catalog thì danh sách rỗng', () => {
  assert.deepEqual([...load().TA.vocabPacks.bookList()], []);
  const cat = fixtureCatalog({ 1: 1 });
  cat.words[0].word = 'allocate'; cat.words[0].ipa = '';
  const { TA } = load({ withDictCore: true, catalog: cat });
  const [it] = TA.vocabPacks.materialize('sach-s01', { accent: 'us' });
  assert.ok(it.ipa, 'IPA từ lõi');
  const [uk] = TA.vocabPacks.materialize('sach-s01', { accent: 'uk' });
  assert.ok(uk.ipa && uk.ipa2, 'giọng phụ cũng có');
});

test('accentOf: uk, au → Anh; us, ca, rotate và giá trị lạ → Mỹ', () => {
  const { TA } = load();
  const m = Object.fromEntries(['us', 'uk', 'au', 'ca', 'rotate', 'zz', undefined].map((a) => [String(a), TA.vocabPacks.accentOf(a)]));
  deepEq(m, { us: 'us', uk: 'uk', au: 'uk', ca: 'us', rotate: 'us', zz: 'us', undefined: 'us' });
});

test('summarize và newItems cho câu thông báo "x có IPA · y có ví dụ" đúng số thẻ vừa tạo', () => {
  const { TA } = load({ withDictCore: true, catalog: fixtureCatalog({ 1: 40 }) });
  const st = fresh();
  TA.vocab.add(st, { word: 'carry on baggage', meaning: '' });
  const items = TA.vocabPacks.materialize('sach-s01', {});
  const fresh39 = TA.vocabPacks.newItems(st, items);
  assert.equal(fresh39.length, 39);
  const s = TA.vocabPacks.summarize(fresh39);
  assert.equal(s.count, 39);
  assert.ok(s.withIpa <= 39 && s.withExample <= 39);
  assert.equal(TA.vocabPacks.summarize(items).withIpa, items.filter((x) => x.ipa).length);
});

test('Stage lớn (700 từ) dựng và nhập trong một lượt, nhanh', () => {
  const cat = fixtureCatalog({ 1: 700 });
  const { TA } = load({ withDictCore: true, catalog: cat });
  const t0 = Date.now();
  const items = TA.vocabPacks.materialize('sach-s01', {});
  const st = fresh();
  const res = TA.vocab.importRows(st, items);
  const ms = Date.now() - t0;
  assert.equal(res.added, 700);
  assert.ok(ms < 1500, `700 từ mất ${ms} ms`);
});

test('Nhịp không kèm sẵn bộ từ nào: không có danh sách từ trích từ sách trong mã, sổ trống không mời nạp bộ từ', () => {
  const { TA } = load();
  assert.ok(!('PACKS' in TA.vocabPacks), 'không còn bộ tĩnh');
  deepEq(TA.vocabPacks.bookList(), []);
  for (const id of ['vt-s01', 'vt-s10']) assert.equal(TA.vocabPacks.materialize(id).length, 0, id);
  assert.ok(!/^\s*\['[^']+', '[a-z]+', '/m.test(read('js/domain/vocab-packs.js')), 'không có dòng [từ, loại từ, nghĩa]');
  for (const f of ['js/domain/stats.js', 'js/features/vocab.js', 'js/features/shared/forms.js', 'README.md', 'huong-dan.html']) {
    assert.ok(!/400 từ|Bộ từ gốc|Bộ từ có sẵn|packs=1/.test(read(f)), `${f} không còn nhắc bộ 400 từ`);
  }
  assert.match(read('js/features/vocab.js'), /TA\.forms\.vocabPacks\(/, 'bộ theo sách của người học vẫn mở được');
});

test('thẻ đã nhập từ bộ 400 từ của bản cũ (packId vt-sNN) còn nguyên thẻ và lịch ôn', () => {
  const { TA } = load({ catalog: fixtureCatalog() });
  const st = fresh();
  TA.vocab.importRows(st, [{ word: 'fixold', pos: 'n', meaning: 'nghĩa cũ', tags: ['4800-toeic', 'vt-s01'], packId: 'vt-s01' }]);
  st.vocab[0].srs = { ...st.vocab[0].srs, reps: 3, last: '2026-12-01' };
  const before = JSON.parse(JSON.stringify(st.vocab[0]));
  TA.vocab.importRows(st, TA.vocabPacks.materialize('sach-s01', {}));
  deepEq(st.vocab[0], before);
});

test('hộp thoại bộ từ (canh mã nguồn): báo lõi từ điển không nạp được, đếm thật, nhãn không nói quá, có Gỡ bộ này qua TA.store.update', () => {
  const src = read('js/features/shared/forms.js');
  const f = src.slice(src.indexOf('function vocabPacks('), src.indexOf('// ---------- Buổi học'));
  assert.ok(!/ensureCore\(\)\.catch\(\(\) => null\)/.test(f), 'không nuốt lỗi nạp lõi');
  assert.match(f, /chưa bổ sung IPA/);
  assert.ok(!/IPA Mỹ\/Anh, từ điển Anh–Anh và ví dụ ngắn/.test(f), 'không khẳng định mọi từ đều có IPA, từ điển, ví dụ');
  assert.match(f, /có IPA/);
  assert.match(f, /Gỡ bộ này/);
  assert.ok(f.includes('P.accentOf('), 'giọng IPA qua accentOf');
  assert.ok(f.includes('TA.store.update((s) => { out = P.remove('), 'gỡ bộ qua TA.store.update');
  assert.match(f, /Bộ từ theo sách của bạn/);
  assert.match(f, /Nhịp không kèm sẵn bộ từ nào/);
  assert.match(f, /#\/visual-dict/);
});

// ---------- Luật cùng một từ: sameWord (U.fold giống hệt, hoặc cùng wordKey VÀ loại từ tương thích) ----------
test('sameWord: check-in (n) khác check in (v) nhưng carry-on baggage (n) = carry on baggage (n hoặc không rõ)', () => {
  const { TA } = load();
  const same = TA.vocab.sameWord;
  assert.equal(same({ word: 'check-in', pos: 'n' }, { word: 'check in', pos: 'v' }), false);
  assert.equal(same({ word: 'check-in', pos: 'n' }, { word: 'check in', pos: 'phr' }), false, 'chặt: phr khác n');
  assert.equal(same({ word: 'check-in', pos: 'n' }, { word: 'check in', pos: 'noun' }), true, 'chuẩn hoá loại từ');
  assert.equal(same({ word: 'carry-on baggage', pos: 'n' }, { word: 'carry on baggage', pos: 'n' }), true);
  assert.equal(same({ word: 'carry-on baggage', pos: 'n' }, { word: 'carry on baggage' }), true);
  assert.equal(same({ word: 'carry-on baggage' }, { word: 'carry on baggage', pos: 'v' }), true);
  assert.equal(same({ word: 'Check in', pos: 'n' }, { word: 'check in', pos: 'v' }), true, 'U.fold giống hệt: cách cũ, luôn trùng');
  assert.equal(same('follow-up', 'follow up'), true);
  assert.equal(same('', ''), false);
});

test('importRows: danh từ "check-in" không bị bỏ khi sổ có động từ "check in"; chế độ fill không gộp nhầm', () => {
  const { TA } = load();
  const st = fresh();
  const verb = TA.vocab.add(st, { word: 'check in', pos: 'v', meaning: 'làm thủ tục' });
  const res = TA.vocab.importRows(st, [
    { word: 'check-in', pos: 'n', meaning: 'quầy thủ tục', example: 'Go to the check-in.' },
    { word: 'Check-in', pos: 'n', meaning: 'trùng trong lô' },
    { word: 'carry-on baggage', pos: 'n', meaning: 'hành lý' },
    { word: 'carry on baggage', pos: 'n', meaning: 'trùng' },
  ], { duplicateMode: 'fill' });
  deepEq(res, { added: 2, updated: 0, skipped: 2, total: 4 });
  assert.equal(st.vocab.length, 3);
  assert.ok(!verb.example, 'thẻ động từ không bị bổ sung ví dụ của danh từ');
  assert.ok(TA.vocab.findDuplicate(st, 'check-in', null, 'n'));
  assert.equal(TA.vocab.findDuplicate(fresh(), 'x'), null);
  const st2 = fresh();
  TA.vocab.add(st2, { word: 'check in', pos: 'v', meaning: 'm' });
  assert.equal(TA.vocab.findDuplicate(st2, 'check-in', null, 'n'), null);
  assert.ok(TA.vocab.findDuplicate(st2, 'check-in', null, 'v'));
  assert.ok(TA.vocab.findDuplicate(st2, 'check-in'), 'không rõ loại từ: coi là trùng');
});

test('wordIndex: sổ 5.000 thẻ, Stage 700 từ: kiểm trùng nhanh', () => {
  const { TA } = load();
  const st = fresh();
  for (let i = 0; i < 5000; i++) st.vocab.push({ id: 'w' + i, word: i % 50 === 0 ? `multi-part ${i}` : `word${i}`, pos: 'n' });
  const t0 = Date.now();
  const idx = TA.vocab.wordIndex(st.vocab);
  let hit = 0;
  for (let i = 0; i < 700; i++) if (idx.has(i % 2 ? `multi part ${(i % 100) * 50}` : `word${i}`, 'n')) hit += 1;
  assert.ok(hit > 300);
  assert.ok(Date.now() - t0 < 500);
});

test('stats / newItems / importRows dùng cùng một luật: biến thể gạch nối khác loại từ không bị tính "đã có"', () => {
  const cat = fixtureCatalog({ 1: 3 });
  cat.words[1].word = 'check-in'; cat.words[1].pos = 'noun';
  const { TA } = load({ catalog: cat });
  const st = fresh();
  TA.vocab.add(st, { word: 'check in', pos: 'v', meaning: 'm' });
  deepEq(TA.vocabPacks.stats(st, 'sach-s01'), { total: 3, existing: 0, remaining: 3 });
  const items = TA.vocabPacks.materialize('sach-s01', {});
  assert.equal(items.find((x) => x.word === 'check-in').pos, 'n', 'POS sách chuẩn hoá noun → n');
  assert.equal(TA.vocabPacks.newItems(st, items).length, 3);
  assert.equal(TA.vocab.importRows(st, items).added, 3);
  deepEq(TA.vocabPacks.stats(st, 'sach-s01'), { total: 3, existing: 3, remaining: 0 });
});

test('bộ theo sách: POS chuẩn hoá về danh sách của ứng dụng, không nhận ra thì rỗng', () => {
  const cat = fixtureCatalog({ 1: 9 });
  ['noun', 'Verb', 'adjective', 'adverb', 'preposition', 'conjunction', 'phrase', 'idiom', 'phrasal verb'].forEach((p, i) => { cat.words[i].pos = p; });
  cat.words[8].pos = 'zzz';
  const { TA } = load({ catalog: cat });
  const pos = TA.vocabPacks.materialize('sach-s01', {}).map((x) => x.pos);
  deepEq(pos, ['n', 'v', 'adj', 'adv', 'prep', 'conj', 'phr', 'phr', '']);
});

test('bộ theo sách: số từ mỗi Stage và tổng đã loại trùng, khớp stats', () => {
  const cat = fixtureCatalog({ 1: 4 });
  cat.words[1].word = 'Carry on baggage';   // trùng "carry-on baggage" (cùng loại từ n)
  cat.words[2].word = 'check-in'; cat.words[2].pos = 'noun';
  cat.words[3].word = 'check in'; cat.words[3].pos = 'verb';
  const { TA } = load({ catalog: cat });
  const [b] = TA.vocabPacks.bookList();
  assert.equal(b.count, 3);
  assert.equal(TA.vocabPacks.stats(fresh(), 'sach-s01').total, 3);
  assert.equal(TA.vocab.importRows(fresh(), TA.vocabPacks.materialize('sach-s01', {})).added, 3);
});

test('bộ theo sách: IPA theo giọng — Mỹ/ca/rotate: sách là chính, Anh của lõi là phụ; Anh/au: Anh của lõi là chính, sách là phụ', () => {
  const cat = fixtureCatalog({ 1: 1 });
  cat.words[0].word = 'allocate'; cat.words[0].ipa = '/ˈæləkeɪt/';
  const { TA } = load({ withDictCore: true, catalog: cat });
  const core = TA.dict.current();
  const us = TA.dict.pronOf('allocate', 'us', core)[0];
  const uk = TA.dict.pronOf('allocate', 'uk', core)[0];
  assert.ok(uk, 'lõi có IPA Anh của allocate');
  for (const a of ['us', 'ca', 'rotate']) {
    const [it] = TA.vocabPacks.materialize('sach-s01', { accent: TA.vocabPacks.accentOf(a) });
    assert.equal(it.ipa, '/ˈæləkeɪt/', a);
    assert.equal(it.ipa2, uk, a);
  }
  for (const a of ['uk', 'au']) {
    const [it] = TA.vocabPacks.materialize('sach-s01', { accent: TA.vocabPacks.accentOf(a) });
    assert.equal(it.ipa, uk, a);
    assert.equal(it.ipa2, uk === '/ˈæləkeɪt/' ? undefined : '/ˈæləkeɪt/', a);
  }
  assert.ok(us);
  // lõi không có IPA Anh: sách vẫn là chính, không phụ
  const cat2 = fixtureCatalog({ 1: 1 });
  cat2.words[0].word = 'zzqxunknown'; cat2.words[0].ipa = '/ˈtɛst/';
  const w2 = load({ withDictCore: true, catalog: cat2 });
  const [it2] = w2.TA.vocabPacks.materialize('sach-s01', { accent: 'uk' });
  assert.equal(it2.ipa, '/ˈtɛst/');
  assert.ok(!it2.ipa2);
});

test('bộ theo sách: nghĩa trống lấy định nghĩa EN từ lõi (nhãn "(EN)"), không có thì bỏ từ và báo số bỏ qua', () => {
  const cat = fixtureCatalog({ 1: 3 });
  cat.words[0].word = 'allocate'; cat.words[0].vi = '';
  cat.words[1].word = 'zzqxunknown'; cat.words[1].vi = '';
  const { TA } = load({ withDictCore: true, catalog: cat });
  const items = TA.vocabPacks.materialize('sach-s01', {});
  assert.equal(items.length, 2);
  assert.equal(items.skippedNoMeaning, 1);
  assert.match(items[0].meaning, /^\(EN\) \S/);
  assert.ok(items.every((x) => x.meaning));
  assert.equal(TA.vocabPacks.summarize(items).withMeaning, 2);
  // không có lõi: cả hai từ trống nghĩa bị bỏ
  const bare = load({ catalog: cat });
  const it2 = bare.TA.vocabPacks.materialize('sach-s01', {});
  assert.equal(it2.length, 1);
  assert.equal(it2.skippedNoMeaning, 2);
});

test('Gỡ bộ này: thẻ sửa bằng TA.vocab.update ngay trong cùng mili giây với lúc tạo vẫn không bị gỡ', () => {
  const { TA } = load({ catalog: fixtureCatalog({ 1: 40 }) });
  const st = fresh();
  TA.vocab.importRows(st, TA.vocabPacks.materialize('sach-s01', {}));
  const c = st.vocab[0];
  c.updatedAt = c.createdAt = '2099-01-01T00:00:00.000Z';   // "bây giờ" <= createdAt: mô phỏng cùng mili giây
  TA.vocab.update(st, c.id, { note: 'tự ghi' });
  assert.ok(c.updatedAt > c.createdAt, 'update luôn đẩy updatedAt qua createdAt');
  const plan = TA.vocabPacks.removalPlan(st, 'sach-s01');
  assert.equal(plan.removable, 39);
  assert.ok(!plan.ids.includes(c.id));
  assert.equal(TA.vocabPacks.remove(st, 'sach-s01').kept, 1);
});

test('content-sync: từ của buổi "carry on baggage" không tạo thẻ trùng với thẻ bộ "carry-on baggage"; "check in" (v) vẫn thêm khi có "check-in" (n)', () => {
  const src = read('js/domain/content-sync.js');
  assert.ok(!/U\.fold\(c\.word\)/.test(src) && /wordIndex/.test(src) && /byWord\.find\(/.test(src), 'dùng chỉ mục chung');
  const { TA } = load();
  const st = { vocab: [] };
  TA.vocab.importRows(st, [{ word: 'carry-on baggage', pos: 'n', meaning: 'm' }, { word: 'check-in', pos: 'n', meaning: 'm' }]);
  // mô phỏng đúng các dòng của syncVocab: chỉ mục dựng từ sổ, tìm theo (word, pos) của từ lớp
  const idx = TA.vocab.wordIndex(st.vocab);
  assert.ok(idx.find('carry on baggage', 'n'), 'trùng → bỏ qua, không chiếm thẻ');
  assert.ok(idx.find('carry on baggage', ''), 'lớp không ghi loại từ → vẫn trùng');
  assert.equal(idx.find('check in', 'v'), null, 'khác loại từ → thêm thẻ riêng');
});

test('thông báo nhập Stage: tách "từ đã có trong sổ" khỏi "mục trùng trong Stage" (sổ rỗng, Stage có mục trùng → không nói "đã có")', () => {
  const cat = fixtureCatalog({ 1: 5 });
  cat.words[1].word = 'Carry on baggage';   // trùng mục 0 trong Stage (cùng loại từ)
  cat.words[2].word = 'Carry-on  baggage';  // trùng lần nữa
  const { TA } = load({ catalog: cat });
  const P = TA.vocabPacks;
  const items = P.materialize('sach-s01', {});
  assert.equal(items.length, 3, 'mục trùng trong Stage được gộp thành một thẻ khi dựng thẻ');
  assert.equal(items.mergedDuplicates, 2);
  // skipBreakdown / skipNotes vẫn đúng với lô thô (chưa gộp) mà người gọi khác đưa vào
  const rawItems = [0, 1, 2, 3, 4].map((i) => ({ word: ['Carry on baggage', 'Carry on baggage', 'Carry on baggage', 'x3', 'x4'][i], pos: 'n', meaning: 'm' }));
  const st = fresh();
  const brk = P.skipBreakdown(st, rawItems);
  assert.deepEqual({ ...brk }, { existing: 0, duplicates: 2 });
  const res = TA.vocab.importRows(st, rawItems, { duplicateMode: 'skip' });
  assert.equal(res.added, 3);
  assert.equal(res.skipped, 2);
  const n = P.skipNotes(res.skipped, brk);
  assert.equal(n.already, '', 'sổ rỗng: không có từ nào "đã có"');
  assert.equal(n.merged, 'gộp 2 mục trùng trong Stage');
  // Sổ đã có sẵn 1 từ của Stage + Stage còn 2 mục trùng
  const st2 = fresh();
  TA.vocab.importRows(st2, [{ word: 'x3', pos: 'n', meaning: 'm' }]);
  const brk2 = P.skipBreakdown(st2, rawItems);
  assert.deepEqual({ ...brk2 }, { existing: 1, duplicates: 2 });
  const res2 = TA.vocab.importRows(st2, rawItems, { duplicateMode: 'skip' });
  const n2 = P.skipNotes(res2.skipped, brk2);
  assert.equal(n2.already, 'bỏ qua 1 từ đã có trong sổ');
  assert.equal(n2.merged, 'gộp 2 mục trùng trong Stage');
  // Nhập lại: tất cả đã có
  const brk3 = P.skipBreakdown(st2, rawItems);
  assert.equal(brk3.existing, 5);
  assert.equal(brk3.duplicates, 0);
  assert.deepEqual({ ...P.skipNotes(5, brk3) }, { already: 'bỏ qua 5 từ đã có trong sổ', merged: '' });
  // Hộp thoại dùng đúng hai đoạn tách bạch, không còn câu cũ gộp chung
  const forms = read('js/features/shared/forms.js');
  assert.match(forms, /P\.skipBreakdown\(s, items\)/);
  assert.match(forms, /P\.skipNotes\(res\.skipped, brk\)/);
  assert.ok(!/bỏ qua \$\{res\.skipped\} từ đã có`/.test(forms));
});

function mkEntry(over) {
  return { id: 'e', word: 'extend', key: 'k', ipa: '', pos: 'v', vi: 'kéo dài', collocation: '', example: '', exampleVi: '', note: '', stage: 1, unit: '101', unitTitle: 'T', page: 1, bookPage: 1, cropId: null, ...over };
}

test('gộp nghĩa mục trùng trong Stage: hai "extend" khác nghĩa thành MỘT thẻ đủ hai nghĩa, ví dụ đầu giữ, ghi chú nêu Unit sau', () => {
  const cat = { version: 1, source: 's', stages: [{ stage: 1, title: 'A', subtitle: '', wordCount: 3 }], units: [], pages: {}, crops: {}, words: [
    mkEntry({ word: 'extend', vi: 'trải rộng, mở rộng', example: 'First example.', exampleVi: 'Ví dụ một.', unit: '101' }),
    mkEntry({ word: 'extend', vi: 'duỗi ra; mở rộng', collocation: 'extend one arm — duỗi tay', note: 'khung thứ hai', unit: '102' }),
    mkEntry({ word: 'other', vi: 'khác' }),
  ] };
  const { TA } = load({ catalog: cat });
  const P = TA.vocabPacks;
  const items = P.materialize('sach-s01', {});
  assert.equal(items.length, 2);
  assert.equal(items.mergedDuplicates, 1);
  const ext = items.find((x) => x.word === 'extend');
  assert.equal(ext.meaning, 'trải rộng, mở rộng; duỗi ra; mở rộng');
  assert.equal(ext.example, 'First example.');
  assert.match(ext.note, /Dịch VD: Ví dụ một./);
  assert.ok(ext.note.includes('Nghĩa khác (Unit 102): extend one arm — duỗi tay · khung thứ hai'));
  deepEq(P.stats(fresh(), 'sach-s01'), { total: 2, existing: 0, remaining: 2 });
  assert.equal(P.bookList()[0].count, 2);
});

test('gộp nghĩa: nghĩa giống hệt không lặp; wordKey trùng nhưng loại từ khác (check-in n / check in v) vẫn hai thẻ; dạng gạch chéo theo luật sameWord', () => {
  const cat = { version: 1, source: 's', stages: [{ stage: 1, title: 'A', subtitle: '', wordCount: 4 }], units: [], pages: {}, crops: {}, words: [
    mkEntry({ word: 'plain', pos: 'adj', vi: 'rõ ràng; đơn giản' }),
    mkEntry({ word: 'plain', pos: 'adj', vi: 'Đơn giản' }),
    mkEntry({ word: 'check-in', pos: 'n', vi: 'thủ tục nhận phòng' }),
    mkEntry({ word: 'check in', pos: 'v', vi: 'làm thủ tục' }),
    mkEntry({ word: 'lofty / towering', pos: 'adj', vi: 'cao vút' }),
  ] };
  const { TA } = load({ catalog: cat });
  const items = TA.vocabPacks.materialize('sach-s01', {});
  assert.equal(items.length, 4);
  assert.equal(items.mergedDuplicates, 1);
  const adj = items.find((x) => x.word === 'plain' && x.pos === 'adj');
  assert.equal(adj.meaning, 'rõ ràng; đơn giản');
  assert.ok(!/Nghĩa khác/.test(adj.note || ''), 'mục sau không có cụm/ghi chú thì không thêm dòng "Nghĩa khác"');
  assert.equal(items.find((x) => x.word === 'check-in').meaning, 'thủ tục nhận phòng');
  assert.equal(items.find((x) => x.word === 'check in').meaning, 'làm thủ tục');
  assert.equal(items.find((x) => x.word === 'lofty / towering').meaning, 'cao vút');
  const res = TA.vocab.importRows(fresh(), items, { duplicateMode: 'skip' });
  assert.equal(res.added, 4);
});
