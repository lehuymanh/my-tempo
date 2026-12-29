/**
 * Trang Xem & sửa đề Writing (sw-writing-edit.js), đợt sửa lỗi máy thật:
 *   3. gõ tiếp lúc đang lưu thì chữ không mất, không bị báo "sửa ở nơi khác"
 *   4. đề mẫu có sẵn chỉ xem, có lối tạo bản sao / khôi phục
 *   5, 16. khung trạng thái theo đúng những gì đang hiện trên màn hình, thiếu tên đề cũng tính
 *   6. đề thiếu câu điền được bằng tay, đề thừa câu nói rõ câu nào thừa
 *   15. bộ máy đang khởi động thì trang tự tải khi sẵn sàng, hoặc có nút Thử lại
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-writing-edit.js',
];
const realSetTimeout = setTimeout;
const tick = () => new Promise((r) => setImmediate(r));
async function until(cond, ms = 3000) {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) return false;
    await new Promise((r) => realSetTimeout(r, 2));
  }
  return true;
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

function node(extra = {}) {
  return {
    innerHTML: '', textContent: '', value: '', hidden: false, disabled: false, readOnly: false, className: '',
    dataset: {}, style: {}, classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {}, focus() {}, select() {}, querySelector: () => null, querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}, ...extra,
  };
}

function load() {
  const doc = {
    documentElement: {}, title: '',
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, removeEventListener() {},
  };
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {}, performance, scrollY: 0, scrollTo() {}, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout: (fn, ms, ...a) => realSetTimeout(fn, Math.min(Number(ms) || 0, 5), ...a),
    clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  const toasts = [];
  const navigations = [];
  const confirms = [];
  win.TA.ui = {
    toast: (msg, opts) => toasts.push({ msg: String(msg), type: (opts && opts.type) || '' }),
    confirm: async (o) => { confirms.push(o); return true; },
  };
  win.TA.router = { navigate: (to) => navigations.push(to) };
  return { TA: win.TA, toasts, navigations, confirms };
}

const filledItems = () => [
  ...[1, 2, 3, 4, 5].map((q) => ({ q, task: 'write_sentence', image: `q${q}.png`, words: [`a${q}`, `b${q}`] })),
  ...[6, 7].map((q) => ({ q, task: 'respond_email', email: { subject: 's', sent: 'x', body: `Body ${q}` }, directions: 'Reply.' })),
  { q: 8, task: 'opinion_essay', question: 'Old?' },
];
const clone = (v) => JSON.parse(JSON.stringify(v));

/** Mở trang với một "bộ máy" giả giữ đề trong bộ nhớ. */
async function open({ items = filledItems(), title = 'Đề thử', builtin = false, errors = [], getImpl = null } = {}) {
  const env = load();
  const { TA } = env;
  const server = { data: { title, test_id: 't', items: clone(items) }, builtin, errors };
  const puts = [];
  const posts = [];
  let putGate = null;
  TA.sw.api.get = getImpl || (async (p) => (p === '/writing/draft'
    ? { data: clone(server.data), builtin: server.builtin, sources: { files: [], blocks: [] }, errors: server.errors }
    : {}));
  TA.sw.api.put = async (p, body) => {
    puts.push(clone(body));
    if (putGate) await putGate.promise;
    server.data = clone(body);
    return { ok: true, errors: [] };
  };
  TA.sw.api.post = async (p, body, opts) => {
    posts.push({ p, id: opts && opts.query && opts.query.id });
    return p === '/writing/draft/copy' ? { exam_id: 'writing:ban-sao' } : { restored: true };
  };
  const page = TA.registry.pages().find((x) => x.id === 'sw-writing-edit');
  const nodes = new Map();
  const root = {
    querySelector(sel) { if (!nodes.has(sel)) nodes.set(sel, node()); return nodes.get(sel); },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  let guardFn = null;
  const cleanups = [];
  page.mount(root, {
    params: { id: 'writing:de-thu' }, query: {}, state: {},
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
    guard(fn) { guardFn = fn; }, cleanup(fn) { cleanups.push(fn); },
  });
  const h = (key) => handlers.get(key);
  const el = (sel) => root.querySelector(sel);
  return {
    ...env, server, puts, posts, root, el, h, nodes,
    guard: () => (guardFn ? guardFn() : null),
    hold() { putGate = deferred(); return putGate; },
    type(field, value) { h('input:[data-we-field]')({}, node({ dataset: { weField: field }, value })); },
    typeTitle(value) { h('input:[data-we-title]')({}, node({ value })); },
    openTab: (q) => h('click:[data-we-tab]')({}, node({ dataset: { weTab: String(q) } })),
    stop: () => cleanups.forEach((f) => f()),
  };
}

test('3: gõ tiếp lúc đang lưu thì vẫn "chưa lưu", lần lưu sau mang chữ đó đi và không báo nhầm là sửa ở nơi khác', async () => {
  const t = await open();
  assert.ok(await until(() => t.el('[data-we-title]').value === 'Đề thử'));
  t.typeTitle('Đề thử'); // đề đủ, sửa tên cho có thay đổi
  t.openTab(8);
  t.type('question', 'Q one?');
  const gate = t.hold();
  const saving = t.h('click:[data-we-save]')();
  assert.ok(await until(() => t.puts.length === 1));
  t.type('question', 'Q one? and more'); // gõ thêm khi PUT còn treo
  gate.resolve();
  await saving;
  assert.ok(t.guard(), 'chữ gõ thêm chưa lên đĩa nên còn hỏi trước khi rời trang');
  assert.match(t.toasts.at(-1).msg, /gõ thêm chưa lưu/);
  assert.equal(t.server.data.items[7].question, 'Q one?');

  await t.h('click:[data-we-save]')();
  assert.equal(t.confirms.length, 0, 'không hỏi "Đề vừa được sửa ở nơi khác"');
  assert.equal(t.puts.length, 2);
  assert.equal(t.puts[1].items[7].question, 'Q one? and more');
  assert.doesNotMatch(t.toasts.at(-1).msg, /Đã giữ thay đổi mới/);
  assert.equal(t.guard(), null);
  t.stop();
});

test('3: bấm Lưu lần nữa khi đang lưu thì tự lưu nốt ngay sau lần đầu', async () => {
  const t = await open();
  assert.ok(await until(() => t.el('[data-we-title]').value === 'Đề thử'));
  t.openTab(8);
  t.type('question', 'One');
  const gate = t.hold();
  const saving = t.h('click:[data-we-save]')();
  assert.ok(await until(() => t.puts.length === 1));
  t.type('question', 'One two');
  t.h('click:[data-we-save]')(); // Ctrl S khi lần đầu còn chạy
  gate.resolve();
  await saving;
  assert.ok(await until(() => t.puts.length === 2));
  assert.equal(t.puts[1].items[7].question, 'One two');
  assert.ok(await until(() => t.guard() === null));
  assert.equal(t.confirms.length, 0);
  t.stop();
});

test('16: thiếu tên đề thì khung trạng thái không báo "Đủ 8 câu"', async () => {
  const t = await open({ title: '' });
  assert.ok(await until(() => /Đề chưa hoàn chỉnh/.test(t.el('[data-we-status]').innerHTML)));
  assert.match(t.el('[data-we-status]').innerHTML, /Tên đề/);
  assert.doesNotMatch(t.el('[data-we-status]').innerHTML, /Đủ 8 câu|sẵn sàng/);
  t.typeTitle('Đề có tên');
  assert.match(t.el('[data-we-status]').innerHTML, /Đủ 8 câu/);
  t.typeTitle('   ');
  assert.match(t.el('[data-we-status]').innerHTML, /Tên đề/);
  t.stop();
});

test('5: điền đủ các ô thì khung trạng thái hết báo thiếu, không còn chữ items/0 của bộ máy', async () => {
  const items = filledItems();
  items[0].words = ['', ''];
  const t = await open({ items, errors: ['items/0 (câu 1): cần đúng hai từ cho sẵn'] });
  assert.ok(await until(() => /Câu 1/.test(t.el('[data-we-status]').innerHTML)));
  assert.doesNotMatch(t.el('[data-we-status]').innerHTML, /items\//, 'lời báo của bộ máy được đọc thành tiếng thường');
  const word = (i, value) => t.h('input:[data-we-word]')({}, node({ dataset: { weWord: String(i) }, value }));
  word(0, 'bench');
  word(1, 'sit');
  const html = t.el('[data-we-status]').innerHTML;
  assert.match(html, /Đủ 8 câu/);
  assert.doesNotMatch(html, /items\/|cần đúng hai từ/);
  t.stop();
});

test('5: hai từ cho sẵn trùng nhau cũng được báo ngay trên màn hình', async () => {
  const items = filledItems();
  items[1].words = ['Same', 'same'];
  const t = await open({ items });
  assert.ok(await until(() => /trùng nhau/.test(t.el('[data-we-status]').innerHTML)));
  t.stop();
});

test('6: đề 5 câu hiện đủ 8 tab, báo ngắn câu còn thiếu, điền xong lưu đủ 8 câu theo thứ tự', async () => {
  const t = await open({ items: filledItems().slice(0, 5) });
  assert.ok(await until(() => /còn thiếu câu 6, 7, 8/.test(t.el('[data-we-status]').innerHTML)));
  assert.match(t.el('[data-we-status]').innerHTML, /Đề mới có 5 trên 8 câu, còn thiếu câu 6, 7, 8/);
  assert.equal((t.el('[data-we-tabs]').innerHTML.match(/data-we-tab="/g) || []).length, 8);
  assert.equal(t.guard(), null, 'mở ra chưa sửa gì thì chưa hỏi khi rời trang');
  for (const q of [6, 7]) {
    t.openTab(q);
    t.type('email.body', `Mail ${q}`);
    t.type('directions', 'Reply please.');
  }
  t.openTab(8);
  assert.match(t.el('[data-we-status]').innerHTML, /còn thiếu câu 8/);
  t.type('question', 'Do you agree?');
  assert.match(t.el('[data-we-status]').innerHTML, /Đủ 8 câu/);
  await t.h('click:[data-we-save]')();
  assert.deepEqual(t.puts[0].items.map((i) => i.q), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(t.puts[0].items[7].question, 'Do you agree?');
  assert.equal(t.confirms.length, 0);
  t.stop();
});

test('6: câu mới chưa điền mà Claude điền hộ ở nơi khác thì lấy bản của Claude, không báo xung đột', async () => {
  const t = await open({ items: filledItems().slice(0, 5) });
  assert.ok(await until(() => /còn thiếu câu 6/.test(t.el('[data-we-status]').innerHTML)));
  t.server.data.items = filledItems(); // bộ máy vừa được điền đủ
  t.openTab(1);
  t.type('x', '');
  t.typeTitle('Tên mới');
  await t.h('click:[data-we-save]')();
  assert.equal(t.confirms.length, 0);
  assert.equal(t.puts[0].items[7].question, 'Old?');
  assert.equal(t.puts[0].items[5].email.body, 'Body 6');
  t.stop();
});

test('6: đề 9 câu nói rõ câu nào thừa; bấm Bỏ câu thừa rồi lưu thì chỉ còn 8 câu', async () => {
  const items = [...filledItems(), { q: 9, task: 'opinion_essay', question: 'Extra?' }];
  const t = await open({ items });
  assert.ok(await until(() => /Câu thừa/.test(t.el('[data-we-status]').innerHTML)));
  assert.match(t.el('[data-we-status]').innerHTML, /Đề có 9 câu, nhiều hơn 8\. Câu thừa: câu 9/);
  assert.doesNotMatch(t.el('[data-we-status]').innerHTML, /Đủ 8 câu/);
  await t.h('click:[data-we-drop-extra]')();
  assert.match(t.el('[data-we-status]').innerHTML, /Đủ 8 câu/);
  await t.h('click:[data-we-save]')();
  assert.equal(t.puts[0].items.length, 8);
  t.stop();
});

test('E-09: bộ máy cũng báo thừa câu thì dòng đó chỉ hiện một lần', async () => {
  const items = [...filledItems(), { q: 9, task: 'opinion_essay', question: 'Extra?' }];
  const t = await open({ items, errors: ['Đề có 9 câu, nhiều hơn 8. Câu thừa: câu 9'] });
  assert.ok(await until(() => /Câu thừa/.test(t.el('[data-we-status]').innerHTML)));
  assert.equal(t.el('[data-we-status]').innerHTML.match(/nhiều hơn 8/g).length, 1);
  t.stop();
});

test('6: câu bị lặp số cũng là câu thừa', () => {
  const { TA } = load();
  const shaped = TA.swWritingEdit.shapeItems([...filledItems(), { q: 3, task: 'write_sentence', words: ['x', 'y'] }]);
  assert.equal(shaped.items.length, 8);
  assert.equal(shaped.extras.length, 1);
  assert.deepEqual([...shaped.added], []);
});

test('4: đề mẫu có sẵn chỉ xem, không lưu được, có nút tạo bản sao và mở bản sao', async () => {
  const t = await open({ builtin: true });
  assert.ok(await until(() => /đề mẫu có sẵn/.test(t.el('[data-we-status]').innerHTML)));
  assert.equal(t.el('[data-we-save]').hidden, true);
  assert.equal(t.el('[data-we-title]').readOnly, true);
  assert.match(t.el('[data-we-status]').innerHTML, /Tạo bản sao để sửa/);
  assert.doesNotMatch(t.el('[data-we-status]').innerHTML, /Khôi phục đề mẫu gốc/, 'đề mẫu còn nguyên thì không cần khôi phục');
  await t.h('click:[data-we-save]')();
  assert.equal(t.puts.length, 0);
  await t.h('click:[data-we-copy-sample]')({}, node());
  assert.deepEqual(t.posts, [{ p: '/writing/draft/copy', id: 'writing:de-thu' }]);
  assert.deepEqual(t.navigations, ['/sw/writing/writing%3Aban-sao/edit']);
  t.stop();
});

test('4: đề mẫu bị hỏng từ bản cũ có nút Khôi phục, bấm xong tải lại', async () => {
  const t = await open({ builtin: true, items: filledItems().slice(0, 7), errors: ['Đề mới có 7 trên 8 câu, còn thiếu câu 8'] });
  assert.ok(await until(() => /Khôi phục đề mẫu gốc/.test(t.el('[data-we-status]').innerHTML)));
  t.server.data.items = filledItems();
  t.server.errors = [];
  await t.h('click:[data-we-restore-sample]')({}, node());
  assert.deepEqual(t.posts, [{ p: '/writing/draft/restore-sample', id: 'writing:de-thu' }]);
  assert.ok(await until(() => !/Khôi phục đề mẫu gốc/.test(t.el('[data-we-status]').innerHTML)));
  t.stop();
});

test('15: bộ máy đang khởi động thì trang tự tải lại khi sẵn sàng', async () => {
  let calls = 0;
  const env = await open({
    getImpl: async () => {
      calls += 1;
      if (calls === 1) {
        const err = new Error('Bộ máy Nói & Viết đang khởi động, vui lòng chờ giây lát.');
        err.code = 'starting'; err.status = 503;
        throw err;
      }
      return { data: { title: 'Đề thử', test_id: 't', items: filledItems() }, builtin: false, sources: { files: [], blocks: [] }, errors: [] };
    },
  });
  let statusCalls = 0;
  env.TA.sw.status = async () => { statusCalls += 1; return { state: statusCalls < 2 ? 'starting' : 'ready' }; };
  assert.ok(await until(() => /đang khởi động/.test(env.el('[data-we-status]').innerHTML)));
  assert.ok(await until(() => env.el('[data-we-title]').value === 'Đề thử'), 'tự tải khi bộ máy sẵn sàng');
  assert.match(env.el('[data-we-status]').innerHTML, /Đề đủ 8 câu/);
  env.stop();
});

test('15: mã đề sai thì có nút Thử lại và không để dòng "Đang tải" mãi', async () => {
  const env = await open({
    getImpl: async () => { const e = new Error('Không tìm thấy dữ liệu yêu cầu.'); e.status = 404; e.code = 'http_404'; throw e; },
  });
  assert.ok(await until(() => /Thử lại/.test(env.el('[data-we-status]').innerHTML)));
  assert.doesNotMatch(env.el('[data-we-panel]').innerHTML, /Đang tải/);
  assert.doesNotMatch(env.el('[data-we-sources]').innerHTML, /Đang tải/);
  env.stop();
});

test('15: bộ máy báo lỗi hẳn thì hiện Thử lại, không chờ mãi', async () => {
  const env = await open({
    getImpl: async () => { const e = new Error('x'); e.code = 'starting'; e.status = 503; throw e; },
  });
  env.TA.sw.status = async () => ({ state: 'error', message: 'Bộ máy gặp lỗi.' });
  assert.ok(await until(() => /Thử lại/.test(env.el('[data-we-status]').innerHTML)));
  assert.match(env.el('[data-we-status]').innerHTML, /Bộ máy gặp lỗi/);
  env.stop();
});

test('sua-tiep-3 (thu-vien-3): xoá hết tên đề rồi bấm Lưu đề thì không lưu, đưa về ô tên và nhắc nhập tên', async () => {
  const t = await open();
  assert.ok(await until(() => t.el('[data-we-title]').value === 'Đề thử'));
  t.el('[data-we-title]').value = '';
  t.typeTitle('');
  let focused = 0;
  t.el('[data-we-title]').focus = () => { focused += 1; };
  await t.h('click:[data-we-save]')();
  assert.equal(t.puts.length, 0, 'không gửi đề không tên lên bộ máy');
  assert.equal(focused, 1, 'tiêu điểm về ô tên');
  assert.match(t.toasts.at(-1).msg, /nhập tên đề/i);
  assert.equal(t.server.data.title, 'Đề thử', 'tên cũ trên bộ máy còn nguyên');
  // nhập lại tên thì lưu được
  t.el('[data-we-title]').value = 'Đề mới';
  t.typeTitle('Đề mới');
  await t.h('click:[data-we-save]')();
  assert.equal(t.puts.length, 1);
  assert.equal(t.server.data.title, 'Đề mới');
  t.stop();
});

test('sua-tiep-3 (thu-vien-3): đề vốn chưa có tên thì vẫn lưu được như trước', async () => {
  const t = await open({ title: '' });
  assert.ok(await until(() => /Đề chưa hoàn chỉnh/.test(t.el('[data-we-status]').innerHTML)));
  t.typeTitle('');
  t.openTab(8);
  t.type('question', 'Q one?');
  await t.h('click:[data-we-save]')();
  assert.equal(t.puts.length, 1);
  t.stop();
});
