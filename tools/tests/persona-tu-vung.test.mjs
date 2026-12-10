/**
 * Kiểm thử thăm dò theo persona (chị Lan, người đi làm học từ vựng TOEIC), 2026-12-10: các lỗi đã xác minh của Sổ từ vựng
 * và Ôn tập mà bộ test cũ không có.
 *   V1. Thẻ Điền từ: câu ví dụ có từ nhiều lần thì mặt trước che mọi lần (trước đây chỉ che lần đầu, lần sau lộ đáp án).
 *   V5. Số đếm: lượt "Luyện thêm" đếm thẻ khác nhau (không đếm bản chèn lại của thẻ vừa quên); trang Từ vựng ghi rõ
 *       số từ chưa có nghĩa (chưa vào ôn) trong ô "Chưa học", để khớp với số thẻ mới của Ôn tập/Hành trình.
 *   V3, V4 (form Thêm/Sửa từ: hỏi trước khi lưu từ trùng, hỏi trước khi Esc/bấm nền bỏ chữ đang gõ) cần DOM thật:
 *       kiểm bằng Playwright (.tmp/verify-vocab/); ở đây chỉ canh mã nguồn.
 * Chạy trong vm, không cần trình duyệt.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js', 'js/core/motion.js',
  'js/core/speech.js', 'js/core/upload.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/sw.js', 'js/domain/principles.js',
];
const FEATURES = ['js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/review.js', 'js/features/vocab.js'];
const INJECT = {
  'js/features/review.js': '  TA.__review = { start, grade, frontFace, backFace, getRun: () => run };',
};

function load(extra = FEATURES) {
  const window = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    requestAnimationFrame: (fn) => fn(),
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: {
      documentElement: { setAttribute() {}, removeAttribute() {}, classList: { remove() {} } },
      createElement: () => ({ className: '', style: {}, setAttribute() {}, appendChild() {}, querySelector: () => null, remove() {} }),
      querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
      body: { appendChild() {}, append() {}, style: {} },
      addEventListener() {}, removeEventListener() {},
    },
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (INJECT[f]) {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}${INJECT[f]}\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

test('V1 Điền từ: clozeParts che mọi lần xuất hiện của từ và dạng biến đổi; cloze giữ nguyên (lần đầu)', () => {
  const TA = load([]);
  const P = (s, w) => clone(TA.vocab.clozeParts(s, w));
  assert.deepEqual(P('The deadline is Friday, so every deadline must be met.', 'deadline'),
    ['The ', 'deadline', ' is Friday, so every ', 'deadline', ' must be met.']);
  assert.deepEqual(P('Compliance matters. We train staff on compliance every year.', 'compliance'),
    ['', 'Compliance', ' matters. We train staff on ', 'compliance', ' every year.']);
  assert.deepEqual(P('Please invoice us; the invoice is attached.', 'invoice'),
    ['Please ', 'invoice', ' us; the ', 'invoice', ' is attached.']);
  assert.deepEqual(P('She applied twice and is still applying.', 'apply'), ['She ', 'applied', ' twice and is still ', 'applying', '.']);
  // Một lần xuất hiện: như cloze; không có từ hoặc từ không làm thẻ điền: null như cloze
  assert.deepEqual(P('The meeting was postponed until Friday.', 'postpone'), ['The meeting was ', 'postponed', ' until Friday.']);
  assert.equal(TA.vocab.clozeParts('Our prices are competitive.', 'compete'), null);
  assert.equal(TA.vocab.clozeParts('The company will reimburse you.', 'reimburse sb for sth'), null);
  assert.equal(TA.vocab.clozeParts('The upgrade is up.', 'up').length, 3, 'không bắt phần giữa từ (upgrade)');
  // cloze (dùng ở extraOk và các test cũ) vẫn trả lần đầu
  assert.deepEqual(clone(TA.vocab.cloze('The deadline is Friday, so every deadline must be met.', 'deadline')),
    { before: 'The ', answer: 'deadline', after: ' is Friday, so every deadline must be met.' });
});

test('V1 Ôn tập: mặt trước thẻ Điền từ không lộ đáp án ở lần xuất hiện sau; mặt sau đánh dấu mọi lần', () => {
  const TA = load();
  const s = TA.store.defaults();
  TA.store.get = () => s;
  const card = TA.vocab.add(s, { word: 'deadline', meaning: 'hạn chót', example: 'The deadline is Friday, so every deadline must be met.', date: '2026-12-01' });
  const front = String(TA.__review.frontFace(card, 'cloze', false));
  assert.ok(!/deadline/i.test(text(front)), `mặt trước còn lộ từ: ${text(front)}`);
  assert.equal((front.match(/class="cloze-blank"/g) || []).length, 2);
  assert.match(text(front), /The chỗ trống is Friday, so every chỗ trống must be met\./);
  const back = String(TA.__review.backFace(s, card, 'cloze', false));
  assert.equal((back.match(/<mark>deadline<\/mark>/g) || []).length, 2);
  // Câu chỉ có từ một lần: một chỗ trống như trước
  const one = TA.vocab.add(s, { word: 'invoice', meaning: 'hoá đơn', example: 'Please send the invoice.', date: '2026-12-01' });
  assert.equal((String(TA.__review.frontFace(one, 'cloze', false)).match(/class="cloze-blank"/g) || []).length, 1);
});

test('V5 Luyện thêm: "Thẻ đã ôn" đếm thẻ khác nhau, không đếm bản chèn lại của thẻ vừa quên', () => {
  const TA = load();
  const s = TA.store.defaults();
  TA.store.get = () => s;
  TA.store.update = (fn) => { fn(s); };
  const today = TA.util.todayISO();
  for (let i = 0; i < 4; i++) {
    const c = TA.vocab.add(s, { word: `term${i}`, meaning: `nghĩa ${i}`, date: today });
    TA.srs.answer(s, c.id, 3, { today });   // đã ôn: vào nhóm "Luyện thêm 20 thẻ gần đây"
  }
  const ctx = { state: s, query: {}, rerender() {} };
  TA.__review.start(ctx, { practice: true });
  const run = TA.__review.getRun();
  assert.equal(run.items.length, 4);
  let forgot = 0;
  while (!run.done) {
    run.flipped = true;
    // Quên 2 thẻ đầu (chèn lại vào lượt), còn lại nhớ
    TA.__review.grade(ctx, forgot < 2 ? 1 : 3);
    forgot += 1;
  }
  assert.ok(run.items.length > 4, 'có bản chèn lại');
  const page = TA.registry.pages().find((p) => p.id === 'review');
  const out = text(page.render(ctx));
  assert.match(out, /Thẻ đã ôn 4 /, out.slice(0, 300));
});

test('V5 Trang Từ vựng: ô "Chưa học" ghi rõ số từ chưa có nghĩa (chưa vào ôn), khớp với số thẻ mới của Ôn tập', () => {
  const TA = load();
  const s = TA.store.defaults();
  TA.store.get = () => s;
  const today = TA.util.todayISO();
  TA.vocab.add(s, { word: 'budget', meaning: 'ngân sách', date: today });
  TA.vocab.add(s, { word: 'agenda', meaning: 'chương trình nghị sự', date: today });
  TA.vocab.add(s, { word: 'word without meaning', meaning: '', date: today });
  const page = TA.registry.pages().find((p) => p.id === 'vocab');
  const out = text(page.render({ state: s, query: {} }));
  assert.match(out, /Chưa học 3 1 từ chưa có nghĩa, chưa vào ôn/);
  const q = TA.srs.buildQueue(s, { today, env: { localVoice: false } });
  assert.equal(q.totalNew, 3 - 1, 'Ôn tập chỉ đếm từ có nghĩa');
  // Mọi từ đều có nghĩa: không có ghi chú
  s.vocab[2].meaning = 'cụm từ';
  assert.ok(!/chưa có nghĩa/.test(text(page.render({ state: s, query: {} }))));
});

test('V3, V4 Form Thêm/Sửa từ (canh mã nguồn; hành vi kiểm bằng Playwright): hỏi trước khi lưu từ trùng, hỏi trước khi Esc/nền bỏ chữ', () => {
  const src = read('js/features/shared/forms.js');
  const start = src.indexOf('function vocab(');
  const body = src.slice(start, src.indexOf('// ---------- Nhập nhiều từ', start));
  assert.match(body, /const save = async \(again\)[\s\S]*?TA\.vocab\.findDuplicate\([\s\S]*?await TA\.ui\.confirm\(/, 'save hỏi trước khi lưu từ trùng');
  // v7-0: phần chặn Esc/nền tách thành askClose() dùng chung với "Nhập nhiều từ"
  const helper = src.slice(src.indexOf('function askClose('), start);
  assert.match(body, /offClose = askClose\(el, api, \{ dirty,/, 'form Thêm/Sửa từ dùng askClose');
  assert.match(helper, /doc\.addEventListener\('keydown', onKeyCap, true\)/, 'Esc chặn ở pha capture khi form còn chữ');
  assert.match(helper, /doc\.addEventListener\('click', onClickCap, true\)/, 'bấm nền chặn ở pha capture khi form còn chữ');
  assert.match(body, /onClose\(\) \{ if \(offClose\) offClose\(\); \}/, 'gỡ trình nghe khi panel đóng');
});
