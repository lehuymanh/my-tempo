/**
 * Đợt kiểm thử sâu 29/12/2026 (docs/thu-nghiem/2026-12-29-qa/): phần chạy được không cần trình duyệt.
 * Phần giao diện ở tools/tests/kiem-thu-sau-giao-dien.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { openDb, importState, applyOps, assembleState } from '../lib/db.mjs';
import { parseVocabLines } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const plain = (o) => JSON.parse(JSON.stringify(o));
function load(files) {
  const window = { TA_CONTENT: null, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set, WeakMap, WeakSet, Proxy, Reflect, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer,
    setTimeout, clearTimeout, setInterval, clearInterval, requestIdleCallback: () => 0,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' },
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'];
const HOC = [...CORE, 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/vocab.js'];

// ---------- B-01: tệp CSV lưu từ Excel tiếng Việt ----------
test('B-01: tệp chữ mã Windows-1258, UTF-16 đọc ra đúng tiếng Việt và cho biết đã đổi mã', () => {
  const { decodeText } = load(['js/core/namespace.js', 'js/core/utils.js']).util;
  const cp1258 = (parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'number' ? [p] : [...Buffer.from(p, 'latin1')])));
  // "quán cà phê" và "đường" (ư = FD, ơ = F5, dấu huyền rời = CC) đúng như Excel ghi
  const r = decodeText(cp1258(['coffee;qu', 0xE1, 'n c', 0xE0, ' ph', 0xEA, '\r\nroad;', 0xF0, 0xFD, 0xF5, 0xCC, 'ng']));
  assert.equal(r.text, 'coffee;quán cà phê\r\nroad;đường');
  assert.equal(r.text, r.text.normalize('NFC'), 'chữ ghép sẵn (NFC) như phần còn lại của sổ');
  assert.equal(r.encoding, 'windows-1258');
  const u16 = Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from('agenda\tchương trình', 'utf16le')]);
  assert.deepEqual(plain(decodeText(new Uint8Array(u16))), { text: 'agenda\tchương trình', encoding: 'utf-16le' });
  assert.deepEqual(plain(decodeText(new Uint8Array(Buffer.from('\uFEFFvenue;địa điểm', 'utf8')))), { text: 'venue;địa điểm', encoding: 'utf-8' });
  assert.deepEqual(plain(decodeText(new Uint8Array(0))), { text: '', encoding: 'utf-8' });
});

// ---------- A-05 ----------
test('A-05: "từ | nghĩa" tách thành hai cột, giống nhau ở ứng dụng và lệnh vocab', () => {
  const TA = load(HOC);
  const src = 'merchandise | hàng hoá\nvenue (n) | địa điểm | The venue is booked.\n| Từ | Nghĩa |\n| --- | --- |\n| refund | hoàn tiền |\npostpone - hoãn lại';
  const want = [['merchandise', 'hàng hoá', '', ''], ['venue', 'địa điểm', 'n', 'The venue is booked.'], ['refund', 'hoàn tiền', '', ''], ['postpone', 'hoãn lại', '', '']];
  const pick = (rows) => plain(rows.map((r) => [r.word, r.meaning, r.pos || '', r.example || '']));
  assert.deepEqual(pick(TA.vocab.parseBulk(src)), want);
  assert.deepEqual(pick(parseVocabLines(src)), want);
});

// ---------- B-12: hoàn tác lượt chấm nhầm ----------
const card = (id, o = {}) => ({ id, word: id, meaning: 'nghĩa', date: '2026-12-01', tags: [], createdAt: '2026-12-01T00:00:00Z', srs: { due: '2026-12-01', interval: 0, ease: 2.5, reps: 0, lapses: 0, last: null, seen: 1, introduced: null }, ...o });
test('B-12: hoàn tác trả thẻ, nhật ký, số liệu ngày về đúng như trước khi chấm', () => {
  const TA = load(HOC);
  for (const algo of ['fsrs', 'sm2']) for (const opts of [{}, { kind: 'rev' }, { relearn: true }]) for (const g of [1, 3]) {
    const st = TA.store.defaults();
    st.settings.algorithm = algo;
    st.vocab = [card('a'), card('b')];
    TA.srs.answer(st, 'a', 3, { today: '2026-12-20' });
    TA.srs.answer(st, 'b', 3, { today: '2026-12-29' });
    const before = plain({ v: st.vocab, l: st.reviewLog, d: st.daily });
    const mark = TA.srs.mark(st, 'a', { today: '2026-12-29' });
    TA.srs.answer(st, 'a', g, { today: '2026-12-29', seconds: 9, ...opts });
    assert.notDeepEqual(plain({ v: st.vocab, l: st.reviewLog, d: st.daily }), before);
    assert.equal(TA.srs.undo(st, mark), true);
    assert.deepEqual(plain({ v: st.vocab, l: st.reviewLog, d: st.daily }), before, `${algo} ${JSON.stringify(opts)} ${g}`);
    assert.equal(TA.srs.undo(st, mark), false, 'hoàn tác lần hai không làm gì');
  }
});
test('B-12: đã có lượt chấm khác của thẻ đó (cửa sổ khác) thì không hoàn tác đè lên', () => {
  const TA = load(HOC);
  const st = TA.store.defaults();
  st.vocab = [card('a')];
  const mark = TA.srs.mark(st, 'a', { today: '2026-12-29' });
  TA.srs.answer(st, 'a', 1, { today: '2026-12-29' });
  TA.srs.answer(st, 'a', 3, { today: '2026-12-29', relearn: true });
  const now = plain(st.vocab);
  assert.equal(TA.srs.undo(st, mark), false);
  assert.deepEqual(plain(st.vocab), now);
});
test('B-12: bỏ một lượt ôn khỏi nhật ký thì cơ sở dữ liệu cũng bỏ; cắt bớt lượt cũ thì không', async () => {
  const TA = load([...HOC, 'js/core/remote.js']);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-undo-'));
  let h = null;
  try {
    h = await openDb(path.join(dir, 'nhip.db'));
    const st = TA.store.defaults();
    st.vocab = [card('a')];
    st.reviewLog = [{ t: 1, c: 'a', g: 3, i: 1, p: 0, r: 0 }, { t: 2, c: 'a', g: 3, i: 4, p: 1, r: 0 }];
    importState(h, plain(st));
    const tr = TA.remote.makeTracker();
    const root = tr.root(st);
    root.reviewLog.push({ t: 3, c: 'a', g: 1, i: 0, p: 4, r: 0 });
    applyOps(h, plain(tr.flush(st)));
    root.reviewLog.pop();
    applyOps(h, plain(tr.flush(st)));
    const log = () => JSON.parse(assembleState(h).body).reviewLog.map((r) => r.t);
    assert.deepEqual(log(), [1, 2], 'lượt chấm nhầm không sống lại khi mở lại Nhịp');
    root.reviewLog.push({ t: 4, c: 'a', g: 3, i: 1, p: 0, r: 0 });
    root.reviewLog.pop();
    assert.equal(tr.flush(st).filter((o) => o.coll === 'reviewLog' && o.op === 'append' && o.values.length).length, 0, 'chưa kịp gửi thì khỏi gửi');
    root.reviewLog.splice(0, 1);
    applyOps(h, plain(tr.flush(st)));
    assert.deepEqual(log(), [1, 2], 'cắt lượt cũ vượt giới hạn: máy chủ vẫn giữ');
  } finally { h?.db?.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

// ---------- Lời báo đúng tình trạng ----------
test('A-03: thẻ Nói & Viết không bảo "mở bằng biểu tượng" khi đang mở bằng biểu tượng', () => {
  const TA = load([...HOC, 'js/domain/exercises.js', 'js/domain/exam.js', 'js/domain/stats.js']);
  const chu = () => TA.stats.fourSkills(TA.store.defaults(), { swSummary: null, today: '2026-12-29' }).skills.filter((s) => s.scaleMax === 200).map((s) => s.detail);
  TA.sw = { enabled: false };
  for (const c of chu()) assert.match(c, /Mở bằng biểu tượng Nhịp TOEIC/);
  TA.sw = { enabled: true };
  for (const c of chu()) { assert.doesNotMatch(c, /biểu tượng/); assert.match(c, /trang Nói & Viết/); }
});
test('A-06: đề chỉ có phần đọc thì lịch sử ghi Reading, không ghi "Cả đề"', () => {
  const TA = load([...HOC, 'js/domain/exercises.js', 'js/domain/exam.js', 'js/domain/stats.js']);
  const q = (id, part) => ({ id, part, prompt: 'x', options: ['a', 'b', 'c', 'd'], answer: 'A' });
  const luot = { at: '2026-12-29T01:00:00Z', correct: 2, total: 3, exam: { mode: 'thi' }, answers: { a: { value: 'A', correct: true }, b: { value: 'B', correct: false }, c: { value: 'A', correct: true } } };
  const nhan = (parts) => TA.exam.history({ exercises: [{ id: 'e', title: 'Đề', kind: 'mock', scope: 'full', questions: parts.map((x, i) => q('abcdefg'[i], x)), attempts: [luot] }] }, { today: '2026-12-29' }).recent[0].scope;
  assert.equal(nhan(['5', '6', '7']), 'Reading');
  assert.equal(nhan(['1', '2', '3', '4', '5', '6', '7']), 'Cả đề');
});

// ---------- Luyện viết: hai cửa sổ cùng mở một đề ----------
function khoVe() {
  const kho = new Map();
  const mo = () => {
    const window = { addEventListener() {}, removeEventListener() {}, location: { protocol: 'http:', host: '127.0.0.1:1', origin: 'http://127.0.0.1:1', hash: '' } };
    const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, performance,
      localStorage: { getItem: (k) => kho.get(k) ?? null, setItem: (k, v) => kho.set(k, String(v)), removeItem: (k) => kho.delete(k) } });
    for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-writing-practice.js']) vm.runInContext(read(f), ctx, { filename: f });
    return window.TA;
  };
  return { kho, mo };
}
test('E-01: hai cửa sổ cùng mở một đề Viết: câu cửa sổ này chưa đụng tới không đè chữ của cửa sổ kia; cùng một câu thì bản bị thay được cất lại', () => {
  const { mo } = khoVe();
  const W1 = mo().swWritingPractice, W2 = mo().swWritingPractice;
  const a = { 1: { text: 'A man is reading a book.' }, 5: { text: '' } }, b = { 1: { text: '' }, 5: { text: '' } };
  W1.saveLocalDraft('w', a);
  b[5].text = 'They are waiting.';
  W2.saveLocalDraft('w', b);
  assert.deepEqual(plain(W1.loadLocalDraft('w').answers), { 1: 'A man is reading a book.', 5: 'They are waiting.' });
  a[1].text = 'A man is reading a book on a bench.';
  W1.saveLocalDraft('w', a);
  assert.equal(W1.loadLocalDraft('w').answers[5], 'They are waiting.');
  assert.equal(W1.loadLocalDraft('w').other, undefined, 'viết tiếp câu của mình không sinh bản khác');
  // Cửa sổ hai viết đè đúng câu 1
  b[1].text = 'Man read.';
  W2.saveLocalDraft('w', b);
  const d = plain(W2.loadLocalDraft('w'));
  assert.equal(d.answers[1], 'Man read.');
  assert.deepEqual(d.other, { 1: 'A man is reading a book on a bench.' });
  // Xoá trắng câu mình đã viết vẫn là xoá thật
  b[1].text = '';
  W2.saveLocalDraft('w', b);
  assert.equal(W2.loadLocalDraft('w').answers[1], '');
  W2.clearLocalDraft('w', [1]);
  assert.equal(W2.loadLocalDraft('w').other, undefined, 'nộp câu 1 thì bản khác của câu 1 cũng xong');
});
test('E-11: dấu câu đứng riêng không tính là một từ', () => {
  const { countWords } = khoVe().mo().sw;
  assert.equal(countWords('hello - world ... ! ?'), 2);
  assert.equal(countWords("I don't have 3 e-mails."), 5);
  assert.equal(countWords('  '), 0);
});

// ---------- C-hoc-tu-moi.md ----------
test('C-01: tệp ảnh, tệp Excel đổi đuôi .csv bị từ chối; UTF-16 không có BOM vẫn đọc đúng', () => {
  const { decodeText } = load(['js/core/namespace.js', 'js/core/utils.js']).util;
  const png = Uint8Array.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0]);
  const xlsx = Uint8Array.from([0x50, 0x4B, 3, 4, 0x14, 0, 6, 0, 8, 0, 0, 0, 0x21, 0, 0x62, 0xEE]);
  for (const b of [png, xlsx]) assert.throws(() => decodeText(b), /không phải tệp chữ/);
  for (const [enc, swap] of [['utf-16le', false], ['utf-16be', true]]) {
    const b = Buffer.from('word;meaning\r\nvenue;địa điểm', 'utf16le');
    if (swap) b.swap16();
    assert.deepEqual(plain(decodeText(new Uint8Array(b))), { text: 'word;meaning\r\nvenue;địa điểm', encoding: enc });
  }
});

test('C-13: HTML dán vào hay trong CSV: bỏ thẻ định dạng, bỏ cả phần chữ của script và style', () => {
  const { vocab } = load(HOC);
  const r = vocab.parseDelimited('#html:true\n#separator:comma\nWord,Meaning,Example\nbold,đậm,"This is <b>bold</b> here.<script>window.x=1</script><style>p{color:red}</style>"');
  assert.equal(r.rows.at(-1)[2], 'This is bold here.');
  const want = [{ word: 'pastehtml', meaning: 'nghĩa' }];
  const src = '<b>pastehtml</b> - <i>nghĩa</i>';
  assert.deepEqual(plain(vocab.parseBulk(src).map(({ word, meaning }) => ({ word, meaning }))), want);
  assert.deepEqual(plain(parseVocabLines(src)), want);
});

test('C-14, C-16: từ dán quá dài bị cắt như CSV; ngoặc kép mở mà không đóng thì báo', () => {
  const { vocab } = load(HOC);
  assert.equal(vocab.parseBulk(`${'a'.repeat(200)} - nghĩa`)[0].word.length, 120);
  assert.equal(vocab.parseDelimited('Word,Meaning\ntau,"nghĩa thiếu ngoặc\nupsilon,nghĩa sau').unclosedQuote, true);
  assert.equal(vocab.parseDelimited('Word,Meaning\ntau,"nghĩa đủ"\nupsilon,nghĩa sau').unclosedQuote, false);
});

test('G-12: đề tự nộp lúc máy ngủ mà chưa trả lời câu nào thì không tính là ngày có học', () => {
  const TA = load([...HOC, 'js/domain/sessions.js', 'js/domain/exercises.js', 'js/domain/stats.js']);
  const lan = (chosen, auto) => ({ id: 'e', status: 'done', doneAt: '2026-12-29', attempts: [{ at: '2026-12-29T01:00:00Z', answers: { a: { chosen } }, exam: { auto } }] });
  const ngay = (ex) => TA.stats.activityByDay({ settings: {}, sessions: [], vocab: [], notes: [], dictations: [], daily: {}, exercises: [ex] })['2026-12-29'] || 0;
  assert.equal(ngay(lan(-1, true)), 0);
  assert.ok(ngay(lan(0, true)) > 0, 'có trả lời');
  assert.ok(ngay(lan(-1, false)) > 0, 'tự bấm nộp');
});

test('C-10: tỉ lệ nhớ trong tổng kết tuần cần đủ 5 lượt như trang Tiến độ; gợi ý Hôm nay nói đúng số thẻ sẽ ôn', () => {
  const TA = load([...HOC, 'js/domain/sessions.js', 'js/domain/exercises.js', 'js/domain/stats.js']);
  const today = TA.util.todayISO();
  const st = { settings: { srsAlgorithm: 'fsrs', dailyNewLimit: 5, dailyReviewLimit: 3, extraCard: 'none', habit: { minMinutes: 5 } }, sessions: [], exercises: [], notes: [], reviewLog: [], daily: {}, dictations: [] };
  st.vocab = Array.from({ length: 8 }, (_, i) => card(`v${i}`, { srs: { due: '2020-01-01', interval: 3, ease: 2.5, reps: 2, lapses: 0, last: '2019-12-01', seen: 2, introduced: '2019-12-01', stability: 5, difficulty: 5 } }));
  const tip = TA.stats.focus(st, today).find((t) => t.href === '#/review').text;
  assert.match(tip, /^3 thẻ/, tip);
  assert.match(tip, /8/, 'nói cả số tồn đọng');
  const now = Date.now();
  const log = (n) => Array.from({ length: n }, (_, i) => ({ t: now - i * 1000, c: `v${i}`, g: i ? 3 : 1, i: 3, p: 3 }));
  st.reviewLog = log(3);
  assert.equal(TA.stats.weeklyDigest(st, { today }).vocabRetentionPct, null);
  st.reviewLog = log(5);
  assert.equal(TA.stats.weeklyDigest(st, { today }).vocabRetentionPct, 80);
});
