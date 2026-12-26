/**
 * Lỗi do kiểm thử khám phá theo vai (persona) tìm ra ở Writing, thư viện đề và Bài đã làm, 2026-12-10:
 *   W3-S1 / W2-S6. Bài làm bị xoá ở tab khác: không lặp "Lưu lại" vô ích, báo rõ, giữ bản nháp, có lối ra.
 *   W4-S3. Câu > 20.000 ký tự: báo đúng giới hạn, textarea có maxlength, cho cắt bớt rồi nộp.
 *   W3-S3. Nộp (finish) lỗi: không thẻ cụt; cho nộp lại, nói rõ bài đã lưu, chỉ đường nộp sau.
 *   W3-S5. Trang sửa đề Writing không ghi đè tên/câu vừa đổi ở tab khác (gộp ba chiều, hỏi khi đụng nhau).
 *   W3-S7. Lỗi "Không tìm thấy" trên thẻ cũ: tự làm mới thư viện / Bài đã làm.
 *   W3-S4. Nút "Khôi phục" đề đã xoá còn sau khi rời trang / tải lại (nhớ mã thùng rác cục bộ 7 ngày).
 *   W2-S5. Huy hiệu điểm nạp cho mọi lượt đã chấm, không dừng ở 15 lượt đầu.
 * Chạy trong vm với DOM giả tối thiểu.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const FILES = [
  'js/core/namespace.js',
  'js/core/utils.js',
  'js/core/html.js',
  'js/core/icons.js',
  'js/core/events.js',
  'js/core/registry.js',
  'js/core/router.js',
  'js/core/sw.js',
  'js/domain/sw.js',
  'js/domain/sw-queue.js',
  'js/features/sw.js',
  'js/features/sw-writing-practice.js',
  'js/features/sw-attempts.js',
  'js/features/sw-library.js',
  'js/features/sw-writing-edit.js',
];

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)); },
    removeItem: (k) => { map.delete(String(k)); },
    _map: map,
  };
}

function node(extra = {}) {
  return {
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    className: '',
    dataset: {},
    style: {},
    classList: { toggle() {}, add() {}, remove() {} },
    setAttribute() {},
    focus() {},
    select() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
    ...extra,
  };
}

function load({ storage = makeStorage() } = {}) {
  const doc = {
    documentElement: {},
    title: '',
    querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
    querySelectorAll: () => [],
    getElementById: () => null,
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: doc,
    localStorage: storage,
    navigator: {},
    performance,
    scrollY: 0,
    scrollTo() {},
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async () => ({ ok: true, status: 200, headers: { get: () => 'application/json' }, text: async () => '{}' }),
    URL, URLSearchParams, AbortController, Date, Math, Number, String, Array, Object, Map, Set, Promise, Error, RegExp, JSON, Intl,
    setTimeout, clearTimeout, setInterval, clearInterval, console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  const toasts = [];
  const navigations = [];
  win.TA.ui = {
    toast: (msg, opts) => toasts.push({ msg: String(msg), type: (opts && opts.type) || '' }),
    confirm: async () => true,
  };
  win.TA.router.navigate = (to) => navigations.push(to);
  return { TA: win.TA, win, storage, toasts, navigations };
}

function apiError(status, message) {
  const err = new Error(message);
  err.status = status;
  err.userMessage = message;
  return err;
}

const until = async (cond, ms = 3000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('hết thời gian chờ');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/** Gắn trang phòng luyện Writing với DOM giả; trả về các nút ctx.on để "bấm". */
function mountPractice(env, { query = {} } = {}) {
  const { TA } = env;
  const page = TA.registry.pages().find((p) => p.id === 'sw-writing-practice');
  const nodes = new Map();
  const root = {
    querySelector(sel) {
      if (!nodes.has(sel)) nodes.set(sel, node());
      return nodes.get(sel);
    },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  let guardFn = null;
  const cleanups = [];
  const ctx = {
    params: { id: 'writing:w1' },
    query: { speed: '100000', directions: '0', q: '8', ...query },
    state: {},
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
    guard(fn) { guardFn = fn; },
    cleanup(fn) { cleanups.push(fn); },
  };
  page.mount(root, ctx);
  const stage = () => root.querySelector('[data-sw-wr-stage]');
  return {
    stage,
    phase: () => root.querySelector('[data-sw-wr-phase]').textContent,
    click: (sel) => handlers.get(`click:${sel}`)({}, node()),
    guard: () => (guardFn ? guardFn() : null),
    unmount: () => cleanups.forEach((fn) => fn()),
  };
}

const EXAM = {
  kind: 'writing',
  title: 'Đề Writing 1',
  data: { items: Array.from({ length: 8 }, (_, i) => ({ q: i + 1, task: i < 5 ? 'write_sentence' : i < 7 ? 'respond_email' : 'opinion_essay', question: 'Q?' })) },
};

function stubApi(TA, { put, post }) {
  const calls = { put: [], post: [] };
  TA.sw.api.get = async (p) => {
    if (p === '/exam') return EXAM;
    return {};
  };
  TA.sw.api.post = async (p, body) => {
    calls.post.push(p);
    if (p === '/writing/sessions') return { session_id: 'S1' };
    return post ? post(p, body) : { finished: true };
  };
  TA.sw.api.put = async (p, body) => {
    calls.put.push({ p, len: body.answer.length });
    return put ? put(p, body) : { saved_at: 'x' };
  };
  return calls;
}

function seedDraft(storage, text) {
  storage.setItem('nhip-sw-writing-draft:writing:w1', JSON.stringify({ updatedAt: new Date().toISOString(), answers: { 8: text } }));
}

test('saveProblem: phân biệt bài đã xoá, đã nộp, quá dài với lỗi đáng thử lại', () => {
  const { TA } = load();
  const wp = TA.swWritingPractice;
  assert.equal(wp.MAX_ANSWER_CHARS, 20000);
  assert.equal(wp.saveProblem(apiError(404, 'Không tìm thấy bài'), 'abc'), 'gone');
  assert.equal(wp.saveProblem(apiError(409, 'bài đã nộp, không sửa được'), 'abc'), 'submitted');
  assert.equal(wp.saveProblem(apiError(409, 'bài viết quá dài'), 'abc'), 'too-long');
  assert.equal(wp.saveProblem(apiError(422, 'Dữ liệu gửi lên chưa hợp lệ.'), 'x'.repeat(20001)), 'too-long');
  assert.equal(wp.saveProblem(apiError(422, 'Dữ liệu gửi lên chưa hợp lệ.'), 'abc'), 'invalid');
  assert.equal(wp.saveProblem(apiError(0, 'Không kết nối được'), 'abc'), 'retry');
  assert.equal(wp.saveProblem(apiError(503, 'đang khởi động'), 'abc'), 'retry');
  // Cắt theo ký tự Unicode như bộ máy (len của Python), không cắt đôi emoji.
  assert.equal(Array.from(wp.trimToLimit('😀'.repeat(20005))).length, 20000);
  assert.equal(wp.trimToLimit('short'), 'short');
});

test('W3-S1/W2-S6: bài làm bị xoá ở tab khác → thẻ "đã bị xoá", không lặp Lưu lại, giữ nháp, làm lại được', async () => {
  const env = load();
  seedDraft(env.storage, 'My essay about remote work.');
  const calls = stubApi(env.TA, { put: async () => { throw apiError(404, 'Không tìm thấy bài'); } });
  const pg = mountPractice(env);
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-begin'));
  pg.click('[data-sw-wr-begin]');
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-lost'));
  const htmlOut = String(pg.stage().innerHTML);
  assert.match(htmlOut, /Bài làm này đã bị xoá/);
  assert.match(htmlOut, /bản nháp trên máy này/);
  assert.match(htmlOut, /data-sw-wr-restart/);
  assert.match(htmlOut, /href="#\/sw"/);
  assert.doesNotMatch(htmlOut, /Lưu lại|Kiểm tra Nhịp còn mở/);
  assert.equal(pg.phase(), 'Bài đã bị xoá');
  assert.equal(calls.post.includes('/writing/sessions/S1/finish'), false, 'không nộp một bài đã mất');
  assert.equal(pg.guard(), null, 'rời trang không bị hỏi chặn: không còn gì để lưu');
  const draft = JSON.parse(env.storage.getItem('nhip-sw-writing-draft:writing:w1'));
  assert.equal(draft.answers['8'], 'My essay about remote work.', 'bản nháp cục bộ còn nguyên');

  // "Làm lại với bản nháp" → về màn bắt đầu, sẵn sàng khôi phục nháp cho lượt mới.
  pg.click('[data-sw-wr-restart]');
  const start = String(pg.stage().innerHTML);
  assert.match(start, /data-sw-wr-begin/);
  assert.match(start, /data-sw-wr-restore checked/);
  pg.unmount();
});

test('W4-S3: câu quá 20.000 ký tự → báo đúng giới hạn, không gửi, cho cắt bớt rồi nộp', async () => {
  const env = load();
  seedDraft(env.storage, 'word '.repeat(5000)); // 25.000 ký tự
  const calls = stubApi(env.TA, {
    put: async (p, body) => {
      if (body.answer.length > 20000) throw apiError(422, 'Dữ liệu gửi lên chưa hợp lệ.');
      return { saved_at: 'x' };
    },
  });
  const pg = mountPractice(env);
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-begin'));
  pg.click('[data-sw-wr-begin]');
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-unsaved'));
  const htmlOut = String(pg.stage().innerHTML);
  assert.match(htmlOut, /Câu 8 dài 25\.000 ký tự, quá giới hạn 20\.000 ký tự/);
  assert.match(htmlOut, /data-sw-wr-trim/);
  assert.doesNotMatch(htmlOut, /Kiểm tra Nhịp còn mở|data-sw-wr-retry-save/, 'không đổ lỗi cho kết nối, không cho thử lại vô ích');
  assert.match(htmlOut, /href="#\/sw"/, 'luôn có lối ra');
  assert.equal(calls.put.length, 0, 'bài quá dài không được gửi (bộ máy chắc chắn từ chối)');
  assert.match(String(pg.guard().message), /bản nháp trên máy này/);
  assert.doesNotMatch(String(pg.guard().message), /Đồng hồ vẫn chạy/);

  pg.click('[data-sw-wr-trim]');
  await until(() => env.navigations.length > 0);
  assert.deepEqual(calls.put.map((c) => c.len), [20000]);
  assert.equal(env.navigations[0], '/sw/writing-review/S1');

  // Ô soạn bài có maxlength theo đúng giới hạn bộ máy; dán bằng thanh công cụ cũng bị chặn.
  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-practice.js'), 'utf8');
  assert.match(src, /maxlength="\$\{MAX_ANSWER_CHARS\}"/);
  assert.match(src, /setRangeText bỏ qua maxlength/);
  pg.unmount();
});

test('W3-S1: lỗi kết nối khi lưu → nói đúng lỗi, Lưu lại vẫn dùng được và có nút thoát', async () => {
  const env = load();
  seedDraft(env.storage, 'Short essay.');
  let fail = true;
  stubApi(env.TA, {
    put: async () => {
      if (fail) throw apiError(0, 'Không kết nối được với máy chủ Nhịp (Nhịp đã tắt?).');
      return { saved_at: 'x' };
    },
  });
  const pg = mountPractice(env);
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-begin'));
  pg.click('[data-sw-wr-begin]');
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-unsaved'));
  const htmlOut = String(pg.stage().innerHTML);
  assert.match(htmlOut, /Câu 8: Không kết nối được/);
  assert.match(htmlOut, /data-sw-wr-retry-save/);
  assert.match(htmlOut, /href="#\/sw"/);
  assert.equal(pg.phase(), 'Chưa lưu được');
  fail = false;
  pg.click('[data-sw-wr-retry-save]');
  await until(() => env.navigations.length > 0);
  assert.equal(env.navigations[0], '/sw/writing-review/S1');
  pg.unmount();
});

test('W3-S3: nộp bài lỗi → không thẻ cụt; báo bài đã lưu, Nộp lại được, chỉ đường nộp sau', async () => {
  const env = load();
  seedDraft(env.storage, 'Essay text.');
  let finishFails = 1;
  const calls = stubApi(env.TA, {
    post: async () => {
      if (finishFails > 0) { finishFails -= 1; throw apiError(503, 'Bộ máy Nói & Viết đang khởi động, vui lòng chờ giây lát.'); }
      return { finished: true };
    },
  });
  const pg = mountPractice(env);
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-begin'));
  pg.click('[data-sw-wr-begin]');
  await until(() => String(pg.stage().innerHTML).includes('data-sw-wr-finish-failed'));
  const htmlOut = String(pg.stage().innerHTML);
  assert.match(htmlOut, /đang khởi động/);
  assert.match(htmlOut, /Bài viết đã được lưu, không mất gì/);
  assert.match(htmlOut, /Nộp bài với phần đã lưu/);
  assert.match(htmlOut, /data-sw-wr-retry-finish/);
  assert.match(htmlOut, /href="#\/sw\/writing-review\/S1"/);
  assert.equal(pg.phase(), 'Chưa nộp', 'đầu trang không kẹt ở "Đang nộp"');
  assert.equal(pg.guard(), null, 'mọi câu đã lưu: rời trang không cần hỏi chặn');

  pg.click('[data-sw-wr-retry-finish]');
  await until(() => env.navigations.length > 0);
  assert.equal(calls.post.filter((p) => p.endsWith('/finish')).length, 2);
  assert.equal(env.navigations[0], '/sw/writing-review/S1');
  pg.unmount();
});

// ---------------------------------------------------------------------------
// Bài đã làm (sw-attempts) và thư viện đề (sw-library): gắn section với root giả.
// ---------------------------------------------------------------------------

function mountSection(env, id, nodes = new Map()) {
  const root = {
    querySelector(sel) {
      if (!nodes.has(sel)) nodes.set(sel, node());
      return nodes.get(sel);
    },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  const cleanups = [];
  const ctx = {
    query: {},
    cleanup(fn) { cleanups.push(fn); },
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
  };
  env.TA.sw.sections().find((s) => s.id === id).mount(root, ctx);
  return {
    nodes,
    html: (sel) => String(root.querySelector(sel).innerHTML),
    handler: (key) => handlers.get(key),
    unmount: () => cleanups.forEach((fn) => fn()),
  };
}

test('W2-S5: huy hiệu điểm nạp cho cả 20 lượt đã chấm, không dừng ở 15', async () => {
  const env = load();
  const writing = Array.from({ length: 20 }, (_, i) => ({
    id: `w${i}`, exam_id: 'writing:a', exam_title: 'Đề A', created_at: `2026-12-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
    completed_at: 'x', graded_at: 'x', answered_count: 8,
  }));
  const detailCalls = [];
  env.TA.sw.api.get = async (p) => {
    if (p === '/sessions') return [];
    if (p === '/writing/sessions') return writing;
    if (p.startsWith('/writing/sessions/')) {
      detailCalls.push(p);
      return { summary: { score: { low: 150, high: 160 } } };
    }
    return {};
  };
  const sec = mountSection(env, 'attempts');
  await until(() => detailCalls.length >= 20);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(detailCalls.length, 20, 'mỗi lượt đã chấm được nạp điểm đúng một lần');
  assert.equal(new Set(detailCalls).size, 20);
  sec.unmount();
});

test('W3-S7: xoá bài làm đã bị xoá ở tab khác → làm mới danh sách, thẻ cũ biến mất', async () => {
  const env = load();
  let writing = [{ id: 'w1', exam_id: 'writing:a', exam_title: 'Đề A', created_at: '2026-12-01T08:00:00Z', answered_count: 1 }];
  let listLoads = 0;
  env.TA.sw.api.get = async (p) => {
    if (p === '/sessions') return [];
    if (p === '/writing/sessions') { listLoads += 1; return writing; }
    return {};
  };
  env.TA.sw.api.del = async () => { throw apiError(404, 'Không tìm thấy bài'); };
  const sec = mountSection(env, 'attempts');
  await until(() => sec.html('[data-sw-att-list-slot]').includes('data-sw-del-attempt="w1"'));
  writing = []; // tab B đã xoá
  const btn = node({ dataset: { swDelAttempt: 'w1', swDelKind: 'writing' } });
  await sec.handler('click:[data-sw-del-attempt]')({}, btn);
  assert.equal(listLoads, 2, 'lỗi 404 phải làm mới danh sách');
  assert.doesNotMatch(sec.html('[data-sw-att-list-slot]'), /data-sw-del-attempt="w1"/);
  assert.equal(env.toasts.at(-1).type, '', 'báo nhẹ, không phải lỗi đỏ');
  sec.unmount();
});

function libraryEnv(storage = makeStorage()) {
  const env = load({ storage });
  const db = {
    exams: [
      { id: 'writing:a', kind: 'writing', title: 'Đề A', ready: true, renamable: true },
      { id: 'writing:b', kind: 'writing', title: 'Đề B', ready: true, renamable: true },
    ],
    loads: 0,
    restored: [],
  };
  env.TA.sw.api.get = async (p) => {
    if (p === '/videos/capabilities') return { max_upload_mb: 500 };
    if (p === '/exams') { db.loads += 1; return db.exams.slice(); }
    return {};
  };
  env.TA.sw.api.del = async (p, opts) => {
    const id = opts.query.id;
    if (!db.exams.some((e) => e.id === id)) throw apiError(404, 'Không tìm thấy đề');
    db.exams = db.exams.filter((e) => e.id !== id);
    return { token: `20261210T080000Z-${id.slice(-1)}0000000` };
  };
  env.TA.sw.api.post = async (p, body, opts) => {
    if (p === '/exam/restore') { db.restored.push(body.token); return { ok: true }; }
    if (p === '/exam/rename' && !db.exams.some((e) => e.id === opts.query.id)) throw apiError(404, 'Không tìm thấy đề');
    return {};
  };
  return { env, db };
}

test('W3-S7: đổi tên / xoá đề đã bị xoá ở tab khác → làm mới thư viện, thẻ cũ biến mất', async () => {
  const { env, db } = libraryEnv();
  const sec = mountSection(env, 'library');
  await until(() => sec.html('[data-sw-list-slot]').includes('data-sw-delete="writing:a"'));
  db.exams = db.exams.filter((e) => e.id !== 'writing:a'); // tab B xoá đề A

  // Xoá trên thẻ cũ.
  const loadsBefore = db.loads;
  const delBtn = node({ dataset: { swDelete: 'writing:a' } });
  await sec.handler('click:[data-sw-delete]')({}, delBtn);
  assert.equal(db.loads, loadsBefore + 1, 'lỗi 404 khi xoá phải làm mới danh sách');
  assert.doesNotMatch(sec.html('[data-sw-list-slot]'), /data-sw-delete="writing:a"/);

  // Đổi tên trên thẻ cũ (form đang mở).
  db.exams.push({ id: 'writing:c', kind: 'writing', title: 'Đề C', ready: true, renamable: true });
  await sec.handler('click:[data-sw-rename]')({}, node({ dataset: { swRename: 'writing:c' } }));
  db.exams = db.exams.filter((e) => e.id !== 'writing:c');
  const errEl = node();
  const form = node({
    dataset: { swRenameForm: 'writing:c' },
    querySelector: (sel) => (sel === '[data-sw-rename-input]' ? node({ value: 'Tên mới' }) : sel === '[data-sw-rename-error]' ? errEl : node()),
  });
  const loads2 = db.loads;
  await sec.handler('submit:[data-sw-rename-form]')({ preventDefault() {} }, form);
  assert.equal(db.loads, loads2 + 1, 'lỗi 404 khi đổi tên phải làm mới danh sách');
  assert.doesNotMatch(sec.html('[data-sw-list-slot]'), /writing:c/, 'ô đổi tên đóng, thẻ chết biến mất');
  sec.unmount();
});

test('W3-S4: nút Khôi phục đề đã xoá còn sau khi rời trang / tải lại và dùng được', async () => {
  const storage = makeStorage();
  const first = libraryEnv(storage);
  const sec1 = mountSection(first.env, 'library');
  await until(() => sec1.html('[data-sw-list-slot]').includes('data-sw-delete="writing:a"'));
  await sec1.handler('click:[data-sw-delete]')({}, node({ dataset: { swDelete: 'writing:a' } }));
  assert.match(sec1.html('[data-sw-trash-banner]'), /data-sw-restore=/);
  assert.match(sec1.html('[data-sw-trash-banner]'), /7 ngày/);
  sec1.unmount();

  // "Tải lại trang": vm mới, cùng localStorage.
  const second = libraryEnv(storage);
  second.db.exams = second.db.exams.filter((e) => e.id !== 'writing:a');
  const sec2 = mountSection(second.env, 'library');
  await until(() => sec2.html('[data-sw-trash-banner]').includes('data-sw-restore='));
  const token = /data-sw-restore="([^"]+)"/.exec(sec2.html('[data-sw-trash-banner]'))[1];
  await sec2.handler('click:[data-sw-restore]')({}, node({ dataset: { swRestore: token } }));
  assert.deepEqual(second.db.restored, [token]);
  assert.doesNotMatch(sec2.html('[data-sw-trash-banner]'), /data-sw-restore=/);
  assert.equal(storage.getItem('nhip.sw.examTrash'), null, 'khôi phục xong thì quên mã');
  sec2.unmount();

  // Mã quá 7 ngày (bộ máy đã dọn thùng rác) thì không hiện nữa.
  storage.setItem('nhip.sw.examTrash', JSON.stringify([{ id: 'writing:z', title: 'Z', token: 't-old', at: Date.now() - 8 * 86400000 }]));
  assert.equal(second.env.TA.swLibrary.trashStore.load().length, 0);
});

// ---------------------------------------------------------------------------
// Trang sửa đề Writing (sw-writing-edit): gộp ba chiều khi lưu.
// ---------------------------------------------------------------------------

test('W3-S5: mergeDraft giữ tên/câu đổi ở tab khác, chỉ báo xung đột khi cả hai sửa cùng chỗ', () => {
  const { TA } = load();
  const { mergeDraft } = TA.swWritingEdit;
  const item8 = (question) => ({ q: 8, task: 'opinion_essay', question });
  const base = { title: 'Tên do B đặt', test_id: 't', items: [{ q: 1, task: 'write_sentence', words: ['a', 'b'] }, item8('Old?')] };
  const local = { title: 'Tên do B đặt', test_id: 't', items: [{ q: 1, words: ['a', 'b'], task: 'write_sentence' }, item8('New from A?')] };
  const server = { test_id: 't', title: 'Tên B đổi lần 2', items: [{ q: 1, task: 'write_sentence', words: ['a', 'b'] }, item8('Old?')] };
  const m = mergeDraft(base, local, server);
  assert.equal(m.data.title, 'Tên B đổi lần 2', 'tên đổi ở tab B không bị ghi đè');
  assert.equal(m.data.items.find((i) => i.q === 8).question, 'New from A?', 'sửa câu 8 của tab A vẫn giữ');
  assert.deepEqual([...m.conflicts], []);
  assert.deepEqual([...m.adopted], ['Tên đề']);

  // Cả hai cùng sửa câu 8 khác nhau → xung đột; cùng sửa giống nhau → không.
  const m2 = mergeDraft(base, local, { ...server, items: [server.items[0], item8('Other tab?')] });
  assert.deepEqual([...m2.conflicts], ['Câu 8']);
  const m3 = mergeDraft(base, local, { ...server, items: [server.items[0], item8('New from A?')] });
  assert.deepEqual([...m3.conflicts], []);
});

test('W3-S5: Lưu đề đọc lại bản mới nhất, không ghi đè tên vừa đổi ở tab khác', async () => {
  const env = load();
  const { TA } = env;
  let serverData = { title: 'Tên do B đặt', test_id: 't', items: [{ q: 8, task: 'opinion_essay', question: 'Old?' }] };
  const puts = [];
  TA.sw.api.get = async (p) => (p === '/writing/draft'
    ? { data: JSON.parse(JSON.stringify(serverData)), sources: { files: [], blocks: [] }, errors: [] }
    : {});
  TA.sw.api.put = async (p, body) => { puts.push(JSON.parse(JSON.stringify(body))); serverData = JSON.parse(JSON.stringify(body)); return { ok: true, errors: [] }; };
  const page = TA.registry.pages().find((p) => p.id === 'sw-writing-edit');
  const nodes = new Map();
  const root = {
    querySelector(sel) { if (!nodes.has(sel)) nodes.set(sel, node()); return nodes.get(sel); },
    querySelectorAll: () => [],
  };
  const handlers = new Map();
  page.mount(root, {
    params: { id: 'writing:de-cua-ngoc' }, query: {}, state: {},
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
    guard() {}, cleanup() {},
  });
  await until(() => root.querySelector('[data-we-title]').value === 'Tên do B đặt');

  // Tab B đổi tên; tab A sửa câu 8 rồi Lưu đề.
  serverData.title = 'Tên B đổi lần 2';
  handlers.get('click:[data-we-tab]')({}, node({ dataset: { weTab: '8' } })); // đề chỉ có câu 8: các câu còn lại là bản trống
  const qInput = node({ dataset: { weField: 'question' }, value: 'New from A?' });
  handlers.get('input:[data-we-field]')({}, qInput);
  await handlers.get('click:[data-we-save]')();
  assert.equal(puts.length, 1);
  assert.equal(puts[0].title, 'Tên B đổi lần 2', 'không ghi đè tên đổi ở tab khác');
  assert.equal(puts[0].items.find((i) => i.q === 8).question, 'New from A?');
  assert.equal(root.querySelector('[data-we-title]').value, 'Tên B đổi lần 2', 'ô tên cập nhật theo bản mới');
  assert.match(env.toasts.at(-1).msg, /Tên đề/);
});

test('Xoá đề: bản đánh dấu dở của đề đó trên máy cũng được xoá, đề khác thì giữ', async () => {
  const storage = makeStorage({
    'nhip-sw-marker-draft:writing:a': '{"v":1}',
    'nhip-sw-marker-draft:writing:b': '{"v":1}',
  });
  const { env } = libraryEnv(storage);
  const sec = mountSection(env, 'library');
  await until(() => sec.html('[data-sw-list-slot]').includes('data-sw-delete="writing:a"'));
  await sec.handler('click:[data-sw-delete]')({}, node({ dataset: { swDelete: 'writing:a' } }));
  assert.equal(storage.getItem('nhip-sw-marker-draft:writing:a'), null, 'bản dở của đề đã xoá không được sống lại khi chép đề cùng tên');
  assert.equal(storage.getItem('nhip-sw-marker-draft:writing:b'), '{"v":1}');
  sec.unmount();
});
