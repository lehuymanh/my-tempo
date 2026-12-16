/**
 * v7-0 (docs/luu-tru/ke-hoach-v7.md §2.1 #5–6, §2.2, §2.3): không mất chữ đang nhập, nhãn trung thực, "Tìm ảnh" dễ thấy.
 * - Panel "Nhập nhiều từ" (TA.forms.bulkVocab): Esc / bấm nền khi đã dán chữ thì hỏi trước (askClose dùng chung với "Thêm từ").
 * - #/tai-len: ô "Ghi chú cho trợ lý" còn nguyên sau khi trang vẽ lại.
 * - Form Thêm từ: nút "Tìm ảnh" cạnh "Tra từ điển" (ngoài mục "Thêm chi tiết" đang gấp); tra offline nói rõ phạm vi từ điển
 *   học tập (số từ lấy từ data/tu-dien-hoc-tap.js); lỗi mạng khi tìm ảnh, tra trực tuyến báo tiếng Việt, gợi ý thử lại.
 * - Nhãn "Bộ từ gốc TOEIC (400 từ)" thay cho "Bộ từ 4800 TOEIC".
 * Nạp js/ vào ngữ cảnh vm như tools/tests/dict-app.test.mjs; DOM giả tối thiểu, không trình duyệt, không gọi mạng.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dict.js', 'js/domain/vocab-packs.js',
  'js/features/shared/views.js', 'js/features/shared/word-tools.js', 'js/features/shared/dict-view.js',
  'js/features/shared/forms.js', 'js/features/upload.js',
];

/** Ứng dụng trong vm, chế độ máy chủ (có "Tìm ảnh", tra trực tuyến, gửi tệp); kho giả; TA.ui ghi lại panel, toast, hỏi. */
function load({ learner = false } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
    fetch: async () => ({ ok: true, json: async () => ({ today: '2026-12-10', files: [] }) }),
  });
  const files = learner ? [...FILES, 'data/tu-dien-hoc-tap.js'] : FILES;
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  TA.storage.mode = 'server';
  const st = TA.store.defaults();
  TA.store.get = () => st;
  const rec = { panels: [], toasts: [], asked: [], answer: true };
  TA.ui = {
    canSpeak: () => false,
    panel: (o) => rec.panels.push(o),
    toast: (m, o) => rec.toasts.push([m, (o && o.type) || 'ok']),
    confirm: async (o) => { rec.asked.push(o); return rec.answer; },
  };
  return { TA, window, st, rec };
}

/** document giả: chỉ giữ trình nghe pha capture (như askClose gắn), không có hộp thoại nào đang mở. */
function fakeDoc() {
  const on = { keydown: [], click: [] };
  return {
    on,
    addEventListener(ev, fn, cap) { if (cap) on[ev].push(fn); },
    removeEventListener(ev, fn, cap) { if (cap) on[ev] = on[ev].filter((f) => f !== fn); },
    querySelector: () => null,
    fire(ev, e) { for (const fn of [...on[ev]]) fn(e); },
  };
}

/** Phần tử giả: giá trị, sự kiện, hidden, textContent; querySelector trả phần tử giả theo từng bộ chọn. */
class FakeEl {
  constructor(extra = {}) {
    Object.assign(this, { value: '', hidden: false, textContent: '', innerHTML: '', isConnected: true, disabled: false, on: {}, kids: {}, dataset: {} }, extra);
  }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  removeEventListener() {}
  async fire(ev, e = {}) { for (const fn of this.on[ev] || []) await fn({ target: this, preventDefault() {}, ...e }); }
  querySelector(sel) { return sel === '[data-detail-box]' ? null : (this.kids[sel] ||= new FakeEl()); }
  querySelectorAll() { return []; }
  focus() {}
  closest() { return null; }
}
const settle = () => new Promise((r) => setImmediate(r));
const escKey = () => ({ key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

test('v7-0 2.1 #5 Nhập nhiều từ: Esc/bấm nền khi đã dán danh sách thì hỏi trước khi bỏ (như panel Thêm từ); trống thì đóng ngay; đóng panel thì gỡ trình nghe', async () => {
  const { TA, rec } = load();
  TA.forms.bulkVocab();
  const opts = rec.panels[0];
  assert.equal(opts.title, 'Nhập nhiều từ');
  const doc = fakeDoc();
  const overlay = { classList: { contains: (c) => c === 'overlay' } };
  const el = new FakeEl({ ownerDocument: doc, previousElementSibling: overlay });
  const form = el.querySelector('form');
  for (const k of ['bulk', 'csvText', 'date', 'sessionId']) form[k] = new FakeEl();
  let closed = 0;
  opts.onMount(el, { close() { closed += 1; } });

  // Chưa dán gì: Esc để panel tự đóng (không chặn, không hỏi)
  let e = escKey();
  doc.fire('keydown', e);
  assert.equal(e.defaultPrevented, false, 'form trống: không chặn Esc');
  assert.equal(rec.asked.length, 0);

  // Đã dán danh sách: Esc bị chặn, hỏi; chọn "Tiếp tục nhập" thì panel và chữ còn nguyên
  form.bulk.value = 'postpone - hoãn lại\nmandatory (adj) - bắt buộc';
  rec.answer = false;
  e = escKey();
  doc.fire('keydown', e);
  await settle();
  assert.equal(e.defaultPrevented, true, 'đã có chữ: Esc bị chặn trước trình nghe của panel');
  assert.equal(rec.asked.length, 1);
  assert.match(rec.asked[0].title, /Bỏ nội dung đang nhập/);
  assert.equal(rec.asked[0].cancelLabel, 'Tiếp tục nhập');
  assert.equal(closed, 0, 'không đồng ý bỏ: panel còn mở');
  assert.equal(form.bulk.value.split('\n').length, 2, 'chữ dán vẫn còn');

  // Bấm nền mờ cũng hỏi (dừng click trước khi tới nền)
  let stopped = false;
  doc.fire('click', { target: overlay, stopPropagation() { stopped = true; } });
  await settle();
  assert.equal(stopped, true);
  assert.equal(rec.asked.length, 2);

  // Tab CSV có nội dung cũng tính là đang nhập; đồng ý bỏ thì đóng
  form.bulk.value = '';
  form.csvText.value = 'word,meaning\nreimburse,hoàn trả';
  rec.answer = true;
  doc.fire('keydown', escKey());
  await settle();
  assert.equal(rec.asked.length, 3);
  assert.equal(closed, 1, 'đồng ý bỏ: panel đóng');

  // onClose gỡ trình nghe ở document
  opts.onClose();
  assert.deepEqual([doc.on.keydown.length, doc.on.click.length], [0, 0]);
});

test('v7-0 2.1 #5: form Thêm từ và Nhập nhiều từ dùng chung một askClose (canh mã nguồn)', () => {
  const src = read('js/features/shared/forms.js');
  assert.equal((src.match(/function askClose\(/g) || []).length, 1);
  const bulk = src.slice(src.indexOf('function bulkVocab('), src.indexOf('function vocabPacks('));
  assert.match(bulk, /offClose = askClose\(el, api, \{/);
  assert.match(bulk, /onClose\(\) \{ if \(offClose\) offClose\(\); \}/);
});

test('v7-0 2.1 #6 #/tai-len: ô "Ghi chú cho trợ lý" còn nguyên (đã thoát HTML) sau khi trang vẽ lại', () => {
  const { TA, st } = load();
  const page = TA.registry.pages().find((p) => p.id === 'upload');
  const ctx = { state: st, on() {}, cleanup() {}, rerender() {} };
  const first = String(page.render(ctx));
  assert.match(first, /<textarea class="input" id="up-note" name="note"[^>]*><\/textarea>/, 'lần đầu ô ghi chú trống');

  const root = new FakeEl();
  const form = root.querySelector('[data-upload-form]');
  form.date = new FakeEl({ value: '2026-12-10' });
  form.note = new FakeEl();
  page.mount(root, ctx);
  form.note.value = 'Ảnh bảng trang 2 hơi mờ <b>gấp</b>';
  form.note.fire('input');

  // store:change hay đổi trang rồi quay lại: router vẽ lại cả trang từ render()
  const again = String(page.render(ctx));
  assert.match(again, /name="note"[^>]*>Ảnh bảng trang 2 hơi mờ &lt;b&gt;gấp&lt;\/b&gt;<\/textarea>/, 'ghi chú đang gõ được vẽ lại, đã thoát HTML');
});

test('v7-0 2.3 Tìm ảnh: nút nằm cạnh "Tra từ điển" ở ô Từ, ngoài mục "Thêm chi tiết" đang gấp; mở bằng index.html thì không có', () => {
  const { TA, rec } = load();
  TA.forms.vocab();
  const body = String(rec.panels[0].body);
  assert.match(body, /data-dict-lookup[^>]*>Tra từ điển<\/button><button[^>]*data-find-image[^>]*>[\s\S]*?Tìm ảnh<\/button>/, '"Tìm ảnh" đứng ngay sau "Tra từ điển"');
  const details = body.indexOf('<details');
  assert.ok(details > 0);
  for (const sel of ['data-find-image', 'data-img-picker', 'data-img-status']) {
    assert.ok(body.indexOf(sel) > 0 && body.indexOf(sel) < details, `${sel} nằm ngoài <details> (không bị gấp)`);
  }
  TA.storage.mode = 'local';
  TA.forms.vocab();
  assert.ok(!/data-find-image/.test(String(rec.panels[1].body)), 'không có máy chủ: không có nút tìm ảnh');
});

/** Mở panel Thêm từ trên DOM giả; trả { el, form }. */
function mountVocab(TA, rec) {
  TA.forms.vocab();
  const el = new FakeEl();
  const form = el.querySelector('form');
  for (const k of ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note', 'date', 'sessionId']) form[k] = new FakeEl();
  rec.panels[rec.panels.length - 1].onMount(el, { close() {} });
  return { el, form };
}

test('v7-0 2.3 Tra offline: từ chưa có trong từ điển học tập thì nói rõ phạm vi, số từ lấy từ data/tu-dien-hoc-tap.js; từ đã có thì không', async () => {
  const { TA, window, rec } = load({ learner: true });
  const L = window.TA_DICT_LEARNER;
  assert.ok(L && L.w, 'nạp được data/tu-dien-hoc-tap.js');
  const count = Number(L.count) || Object.keys(L.w).length;
  const known = Object.keys(L.w)[0];
  TA.wordTools.dict = async (word, pos) => ({ word, core: null, merged: null, online: false, learner: TA.dict.lookupLearner(word, pos), sessionEx: [] });
  const { el, form } = mountVocab(TA, rec);
  const dictBox = el.querySelector('[data-dict-box]');

  form.word.value = 'zebra crossing';
  await el.querySelector('[data-dict-lookup]').fire('click');
  assert.equal(dictBox.hidden, false);
  assert.match(dictBox.innerHTML, /data-dict-scope/);
  assert.ok(dictBox.innerHTML.includes(`chưa có nghĩa tiếng Việt và ví dụ chuẩn TOEIC; ${count} từ đã có, đang mở rộng`), `ghi rõ ${count} từ đã có`);

  form.word.value = known;
  await el.querySelector('[data-dict-lookup]').fire('click');
  assert.ok(!/data-dict-scope/.test(dictBox.innerHTML), `“${known}” có trong từ điển học tập: không có câu phạm vi`);
});

test('v7-0 2.3 Lỗi mạng khi tìm ảnh, tải ảnh, tra trực tuyến: báo tiếng Việt kèm gợi ý thử lại, không hiện err.message tiếng Anh trần', async () => {
  const { TA, rec } = load();
  const offline = () => { throw new TypeError('Failed to fetch'); };
  TA.wordTools.wordImage = async () => offline();
  TA.wordTools.dict = async (word, pos, { online = false } = {}) => {
    if (online) offline();
    return { word, core: null, merged: null, online: false, learner: null, sessionEx: [] };
  };
  const { el, form } = mountVocab(TA, rec);
  const last = () => rec.toasts[rec.toasts.length - 1];
  const vietnameseRetry = ([m, type], lead) => {
    assert.equal(type, 'error');
    assert.ok(m.startsWith(lead), m);
    assert.ok(!/Failed to fetch/.test(m), `không lộ lỗi tiếng Anh: ${m}`);
    assert.match(m, /không kết nối được mạng/);
    assert.match(m, /thử lại/);
  };

  form.word.value = 'apple';
  await el.querySelector('[data-find-image]').fire('click');
  vietnameseRetry(last(), 'Không tìm được ảnh');
  assert.equal(el.querySelector('[data-find-image]').disabled, false, 'nút bấm lại được để thử lại');

  // Bấm "Tra trực tuyến" trong thẻ kết quả khi mất mạng: báo tiếng Việt, vẫn hiện phần tra trên máy
  const dictBox = el.querySelector('[data-dict-box]');
  await dictBox.fire('click', { target: { closest: (sel) => (sel === '[data-dict-online]' ? {} : null) } });
  await settle();
  vietnameseRetry(last(), 'Không tra trực tuyến được');
  assert.equal(dictBox.hidden, false, 'phần tra trên máy vẫn hiện');

  // Lời máy chủ đã viết tiếng Việt (quá thời gian chờ) thì giữ làm nguyên nhân, vẫn kèm gợi ý thử lại
  TA.wordTools.wordImage = async () => { throw new Error('quá 90 giây chưa có trả lời, thử lại sau'); };
  await el.querySelector('[data-find-image]').fire('click');
  assert.match(last()[0], /^Không tìm được ảnh: quá 90 giây chưa có trả lời, thử lại sau\. Kiểm tra kết nối mạng rồi thử lại/);
});

test('v7-0 2.2 Nhãn trung thực: "Bộ từ gốc TOEIC (400 từ)" thay cho "Bộ từ 4800 TOEIC" ở giao diện, Trang chủ, README, Hướng dẫn', () => {
  const { TA, rec } = load();
  for (const f of ['js/features/vocab.js', 'js/features/shared/forms.js', 'js/domain/stats.js', 'README.md', 'huong-dan.html']) {
    assert.ok(!/Bộ từ (gốc )?4800 TOEIC|10 bộ \*?4800/.test(read(f)), `${f} không còn nhãn cũ`);
  }
  assert.match(read('js/features/vocab.js'), /\}Bộ từ gốc TOEIC \(400 từ\)<\/button>/);
  assert.match(read('js/domain/stats.js'), /title: 'Nạp Bộ từ gốc TOEIC \(400 từ\) để bắt đầu ôn'/);
  assert.match(read('huong-dan.html'), /Bộ từ gốc TOEIC \(400 từ\)[\s\S]{0,200}4800 Visual TOEIC Words<\/em>, sách đó là sách riêng của bạn/);
  TA.forms.vocabPacks();
  const packs = rec.panels[rec.panels.length - 1];
  assert.equal(packs.title, 'Bộ từ có sẵn · 400 từ gốc');
  assert.match(String(packs.body), /sách là tài liệu riêng của bạn/, 'panel nói rõ 4800 Visual TOEIC là sách riêng của người học');
});
