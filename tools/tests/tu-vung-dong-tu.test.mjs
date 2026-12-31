/**
 * Đồng tự (đặc tả nâng cấp học từ vựng, mục 4.1.1): address (n) khác address (v), résumé khác resume;
 * sameWord, wordIndex, findDuplicate, splitSense, đồng bộ buổi học và bộ kiểm nội dung.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { check, ROOT } from '../lib/content.mjs';

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/domain/known-words.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/content-sync.js',
];
function load() {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return window.TA;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const w = (word, pos, extra = {}) => ({ word, ...(pos ? { pos } : {}), ...extra });

test('sameWord: khác loại từ, khác dấu Latin hay khác senseTag là khác từ; thiếu một bên thì vẫn trùng', () => {
  const { vocab: V } = load();
  assert.equal(V.sameWord(w('address', 'n'), w('address', 'v')), false);
  assert.equal(V.sameWord(w('Address', 'n'), w('address', 'noun')), true, 'chuẩn hoá loại từ, không phân biệt hoa thường');
  assert.equal(V.sameWord(w('address'), w('address', 'v')), true, 'một bên thiếu loại từ: không nhân đôi thẻ cũ');
  assert.equal(V.sameWord('address', 'address'), true);
  assert.equal(V.sameWord(w('résumé', 'n'), w('resume', 'n')), false);
  assert.equal(V.sameWord('café', 'cafe'), false);
  assert.equal(V.sameWord('Re\u0301sume\u0301', 'résumé'), true, 'dạng tổ hợp (NFD) = dạng dựng sẵn (NFC)');
  assert.equal(V.sameWord(w('check-in', 'n'), w('check in', 'n')), true);
  assert.equal(V.sameWord(w('address', 'n', { senseTag: 'địa chỉ' }), w('address', 'n', { senseTag: 'diễn văn' })), false);
  assert.equal(V.sameWord(w('address', 'n', { senseTag: 'Địa  Chỉ ' }), w('address', 'n', { senseTag: 'địa chỉ' })), true);
  assert.equal(V.sameWord(w('address', 'n'), w('address', 'n', { senseTag: 'diễn văn' })), true);
  assert.equal(V.sameWord('', ''), false);
  assert.equal(V.sameWord('address', 'addresses'), false);
});

test('wordIndex: nhiều mục một chữ; ưu tiên đúng loại từ và senseTag, rồi mục thiếu loại từ; loại từ khác thì null', () => {
  const { vocab: V } = load();
  const noun = w('address', 'n', { id: 'n' }), verb = w('address', 'v', { id: 'v' });
  const idx = V.wordIndex([noun, verb]);
  assert.equal(idx.find('address', 'n').id, 'n');
  assert.equal(idx.find('address', 'v').id, 'v');
  assert.equal(idx.find('Address', 'verb').id, 'v');
  assert.equal(idx.find('address', 'adj'), null);
  assert.equal(idx.find('address').id, 'n', 'không rõ loại từ: mục đầu');
  assert.equal(idx.has('address', 'adj'), false);

  const bare = w('address', '', { id: 'bare' });
  assert.equal(V.wordIndex([bare, verb]).find('address', 'v').id, 'v', 'đúng loại từ thắng mục thiếu loại từ');
  assert.equal(V.wordIndex([bare, verb]).find('address', 'adj').id, 'bare');

  const two = V.wordIndex([w('bank', 'n', { id: 'a' }), w('bank', 'n', { id: 'b', senseTag: 'bờ sông' }), w('bank', 'n', { id: 'c', senseTag: 'ngân hàng' })]);
  assert.equal(two.find('bank', 'n', 'ngân hàng').id, 'c');
  assert.equal(two.find('bank', 'n', 'bờ sông').id, 'b');
  assert.equal(two.find('bank', 'n', 'dãy').id, 'a', 'nghĩa lạ: chỉ còn mục không ghi senseTag');

  assert.equal(V.wordIndex([w('resume', 'n', { id: 'r' })]).find('résumé', 'n'), null);
  assert.equal(V.wordIndex([w('address', 'n', { id: 's', sample: true }), w('address', '', { id: 't' })]).find('address', 'n').id, 't', 'thẻ thật thắng thẻ mẫu');
});

test('findDuplicate, add, importRows: đồng tự thành hai thẻ; senseTag được giữ; nhập lại không nhân đôi', () => {
  const { vocab: V } = load();
  const st = { vocab: [] };
  const noun = V.add(st, { word: 'address', pos: 'n', meaning: 'địa chỉ' });
  assert.equal(V.findDuplicate(st, 'address', null, 'v'), null);
  assert.equal(V.findDuplicate(st, 'address', null, 'n').id, noun.id);
  assert.equal(V.findDuplicate(st, 'address', noun.id, 'n'), null);
  const rows = V.parseBulk('address (v) - giải quyết\nrésumé (n) - sơ yếu lý lịch\nresume (n) - sự tiếp tục\naddress (n) - địa chỉ');
  assert.deepEqual(plain(V.importRows(st, rows)), { added: 3, updated: 0, skipped: 1, total: 4 });
  assert.equal(V.importRows(st, rows).added, 0);
  assert.equal(st.vocab.length, 4);

  const tagged = V.add(st, { word: 'address', pos: 'n', meaning: 'bài diễn văn', senseTag: '  diễn   văn ' });
  assert.equal(tagged.senseTag, 'diễn văn');
  assert.ok(!('senseTag' in noun), 'không có senseTag thì không ghi');
  assert.equal(V.findDuplicate(st, 'address', null, 'n', 'diễn văn').id, tagged.id);
  assert.equal(V.findDuplicate(st, 'address', null, 'n', 'khác').id, noun.id);
  assert.equal(V.importRows(st, [{ word: 'address', pos: 'n', meaning: 'm', senseTag: 'diễn văn' }]).added, 0);
});

test('splitSense: nghĩa tách ra thành thẻ riêng với lịch mới, thẻ cũ giữ lịch', () => {
  const { vocab: V, srs } = load();
  const st = { vocab: [] };
  const old = V.add(st, { word: 'address', pos: 'n', meaning: 'địa chỉ; bài diễn văn', ipa: '/əˈdres/', date: '2026-10-01' });
  old.srs = { ...old.srs, reps: 5, interval: 20, due: '2027-01-20', last: '2026-12-30', stability: 21.5 };
  const before = plain(old.srs);
  const fresh = V.splitSense(st, old.id, { meaning: 'bài diễn văn', senseTag: 'diễn văn' });
  assert.equal(st.vocab.length, 2);
  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.word, 'address');
  assert.equal(fresh.pos, 'n');
  assert.equal(fresh.ipa, '/əˈdres/');
  assert.equal(fresh.meaning, 'bài diễn văn');
  assert.equal(fresh.senseTag, 'diễn văn');
  assert.equal(srs.isNew(fresh), true);
  assert.equal(old.meaning, 'địa chỉ');
  assert.deepEqual(plain(old.srs), before);

  assert.equal(V.splitSense(st, 'khong-co', { meaning: 'x' }), null);
  assert.equal(V.splitSense(st, old.id, { meaning: '  ' }), null);
  const tagless = V.splitSense(st, old.id, { meaning: 'địa chỉ' });
  assert.equal(tagless.senseTag, 'địa chỉ', 'không đưa senseTag thì lấy chính nghĩa đó để hai thẻ phân biệt được');
  assert.equal(old.meaning, 'địa chỉ', 'nghĩa cuối cùng không bị gỡ khỏi thẻ cũ');
  const verb = V.splitSense(st, old.id, { meaning: 'giải quyết', pos: 'v' });
  assert.equal(verb.pos, 'v');
  assert.equal(verb.ipa, '', 'khác loại từ có thể đọc khác: không chép phiên âm');
});

// ---------- Đồng bộ buổi học ----------
const SID = '2026-10-01-dong-tu';
const item = (word, pos, meaning, hash = `${word}-${pos}-${meaning}`) => ({ word, pos, meaning, hash });
const content = (vocab, hash, id = SID, date = '2026-10-01') => ({ hash, sessions: [{ id, date, title: 'Đồng tự', hash, vocab, exercises: [] }] });
const keysOf = (st) => Object.fromEntries(st.vocab.map((c) => [c.contentKey, `${c.word}|${c.pos}|${c.meaning}`]));
const N = () => item('address', 'n', 'địa chỉ');
const Vb = () => item('address', 'v', 'giải quyết');

test('đồng bộ: đồng tự cùng buổi giữ khoá cũ cho từ đầu, từ sau thêm #loại; đồng bộ hai lần không nhân đôi, không gỡ', () => {
  const TA = load();
  const st = TA.store.defaults();
  const c = content([N(), Vb(), item('résumé', 'n', 'sơ yếu lý lịch'), item('resume', 'n', 'sự tiếp tục')], 'h1');
  const r1 = TA.content.sync(st, c);
  assert.equal(r1.vocabAdded, 4);
  const expect = {
    [`v:${SID}:address`]: 'address|n|địa chỉ',
    [`v:${SID}:address#v`]: 'address|v|giải quyết',
    [`v:${SID}:resume`]: 'résumé|n|sơ yếu lý lịch',
    [`v:${SID}:resume#n`]: 'resume|n|sự tiếp tục',
  };
  assert.deepEqual(keysOf(st), expect);
  const ids = st.vocab.map((x) => x.id);
  const r2 = TA.content.sync(st, c, { force: true });
  assert.deepEqual([r2.vocabAdded, r2.vocabUpdated, r2.vocabRemoved, r2.vocabSkipped], [0, 0, 0, 0]);
  assert.deepEqual(plain(st.vocab.map((x) => x.id)), plain(ids));
  assert.deepEqual(keysOf(st), expect);
});

test('đồng bộ: thêm đồng tự đứng TRƯỚC từ đã phát hành hay đổi thứ tự không đè thẻ đã ôn', () => {
  const TA = load();
  const st = TA.store.defaults();
  TA.content.sync(st, content([N()], 'h1'));
  const noun = st.vocab[0];
  noun.srs = { ...noun.srs, reps: 3, last: '2026-12-01' };
  const r = TA.content.sync(st, content([Vb(), N()], 'h2'));
  assert.equal(r.vocabAdded, 1);
  assert.equal(noun.contentKey, `v:${SID}:address`);
  assert.equal(noun.pos, 'n');
  assert.equal(noun.meaning, 'địa chỉ');
  assert.equal(noun.srs.reps, 3);
  assert.equal(keysOf(st)[`v:${SID}:address#v`], 'address|v|giải quyết');
  // Bỏ danh từ khỏi buổi: thẻ động từ giữ khoá của mình, thẻ danh từ đã ôn được giữ nguyên nội dung
  TA.content.sync(st, content([Vb()], 'h3'));
  assert.equal(noun.meaning, 'địa chỉ');
  assert.equal(st.vocab.find((x) => x.pos === 'v').contentKey, `v:${SID}:address#v`);
  assert.equal(st.vocab.length, 2);
});

test('đồng bộ: sửa loại từ của một từ đơn vẫn cập nhật đúng thẻ cũ; bỏ đồng tự chưa ôn thì gỡ', () => {
  const TA = load();
  const st = TA.store.defaults();
  TA.content.sync(st, content([item('report', 'n', 'báo cáo')], 'h1'));
  const id = st.vocab[0].id;
  TA.content.sync(st, content([item('report', 'v', 'báo cáo')], 'h2'));
  assert.deepEqual(plain(st.vocab.map((x) => [x.id, x.pos])), [[id, 'v']]);
  TA.content.sync(st, content([item('report', 'v', 'báo cáo'), item('report', 'n', 'bản báo cáo')], 'h3'));
  assert.equal(st.vocab.length, 2);
  const r = TA.content.sync(st, content([item('report', 'v', 'báo cáo')], 'h4'));
  assert.equal(r.vocabRemoved, 1);
  assert.deepEqual(plain(st.vocab.map((x) => x.id)), [id]);
});

test('đồng bộ: buổi sau dạy loại từ khác thì thêm thẻ riêng; thẻ đồng tự người học đã xoá không quay lại', () => {
  const TA = load();
  const st = TA.store.defaults();
  TA.vocab.add(st, { word: 'address', pos: 'n', meaning: 'của tôi' });
  const c = content([N(), Vb()], 'h1');
  const r = TA.content.sync(st, c);
  assert.deepEqual([r.vocabAdded, r.vocabSkipped], [1, 1]);
  const verb = st.vocab.find((x) => x.pos === 'v');
  assert.equal(verb.contentKey, `v:${SID}:address#v`);
  TA.content.ignore(st, verb.contentKey);
  TA.vocab.remove(st, verb.id);
  TA.content.sync(st, c, { force: true });
  assert.equal(st.vocab.length, 1);
});

test('bộ kiểm nội dung: chỉ báo "bị lặp trong buổi" khi cùng loại từ hoặc một bên thiếu loại từ', () => {
  const run = (vocab, id = '2026-10-02-tu-vung') => ({
    id, dir: path.join(ROOT, 'content', 'sessions', id), json: { date: id.slice(0, 10), title: 'Đồng tự', vocab }, lesson: 'Nội dung', errors: [], warnings: [],
  });
  const dups = (vocab) => check([run(vocab)])[0].errors.filter((e) => /bị lặp trong buổi/.test(e.msg)).length;
  const v = (word, pos) => ({ word, meaning: 'nghĩa', ...(pos ? { pos } : {}) });
  assert.equal(dups([v('address', 'n'), v('address', 'v')]), 0);
  assert.equal(dups([v('résumé', 'n'), v('resume', 'n')]), 0);
  assert.equal(dups([v('address', 'n'), v('Address', 'n')]), 1);
  assert.equal(dups([v('address', 'n'), v('address')]), 1);
  assert.equal(dups([v('address'), v('address', 'v')]), 1);
  assert.equal(dups([v('address', 'n'), v('address', 'v'), v('address', 'v')]), 1);

  const [, later] = check([run([v('address', 'n')]), run([v('address', 'v')], '2026-10-09-sau')]);
  assert.equal(later.warnings.filter((x) => /đã có ở buổi/.test(x.msg)).length, 0, 'ứng dụng không bỏ qua từ khác loại');
  const [, same] = check([run([v('address', 'n')]), run([v('address', 'n')], '2026-10-09-sau')]);
  assert.equal(same.warnings.filter((x) => /đã có ở buổi 2026-10-02-tu-vung/.test(x.msg)).length, 1);
});
