/** Cài đặt: chọn/tải mô hình nghe bài nói (Whisper) và bản giọng đọc Kokoro (q8f16 mặc định). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
const json = (body, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });

/** Nạp các tệp vào một window giả; hẹn giờ do test tự bấm (tick). */
function load(files, respond) {
  const requests = [];
  const timers = new Map();
  let seq = 0;
  const win = {
    document: { querySelector: (s) => (s === 'meta[name="nhip-server"]' ? {} : null), activeElement: null },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: {},
    location: { protocol: 'http:', hash: '' },
    addEventListener() {},
    removeEventListener() {},
    fetch: async (url, opts = {}) => {
      const req = { url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : undefined };
      requests.push(req);
      return respond(req);
    },
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (id) => { timers.delete(id); },
    URL, URLSearchParams, Date, Math, JSON, Intl, console,
  };
  win.window = win;
  const ctx = vm.createContext(win);
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  const tick = async () => {
    const due = [...timers.values()];
    timers.clear();
    for (const t of due) t.fn();
    await flush();
    return due;
  };
  return { TA: win.TA, requests, timers, tick };
}

// ---------- helper API ----------

test('core/sw.js: asrStatus, asrSetModel, asrDownload và ttsDownload (mặc định q8f16) gọi đúng API', async () => {
  const { TA, requests } = load(['js/core/namespace.js', 'js/core/sw.js'], () => json({}));
  await TA.sw.asrStatus();
  await TA.sw.asrSetModel('large-v3-turbo');
  await TA.sw.asrDownload();
  await TA.sw.ttsDownload();
  await TA.sw.ttsDownload('int8');
  assert.deepEqual(requests.map((r) => [r.method, r.url, r.body]), [
    ['GET', '/api/sw/asr', undefined],
    ['POST', '/api/sw/asr/model', { model: 'large-v3-turbo' }],
    ['POST', '/api/sw/asr/download', {}],
    ['POST', '/api/sw/tts/download', { variant: 'q8f16' }],
    ['POST', '/api/sw/tts/download', { variant: 'int8' }],
  ]);
});

// ---------- chọn bản giọng đọc (Cài đặt → Phát âm) ----------

/** Gắn trang Cài đặt với DOM rỗng; trả các trình xử lý ctx.on và ô [data-speech] đã vẽ. */
async function mountSettings() {
  const h = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/sw.js', 'js/core/speech.js'], () => json({ rows: [] }));
  const { TA } = h;
  let page = null;
  const handlers = {};
  const stub = () => ({ addEventListener() {}, querySelector: () => stub(), querySelectorAll: () => [], setAttribute() {}, contains: () => false, isConnected: true, weeks: { value: '8' }, start: { value: '' } });
  const speechBox = { ...stub(), innerHTML: '' };
  const root = { ...stub(), querySelector: (s) => (s === '[data-speech]' ? speechBox : stub()) };
  const state = { sessions: [], settings: { speech: { accent: 'us', speed: 1, voices: {} } } };
  TA.registry = { page: (p) => { page = p; } };
  TA.router = { focusKey: () => null, findByKey: () => null };
  TA.ui = { toast() {}, canSpeak: () => true };
  TA.storage = { mode: 'server' };
  TA.store = { get: () => state, update: (fn) => fn(state) };
  TA.speech.neuralStatus = async () => ({ state: 'missing' });
  vm.runInContext(read('js/features/settings.js'), vm.createContext({ window: { TA, addEventListener() {}, removeEventListener() {} }, document: { activeElement: null }, fetch: async () => json({}), setTimeout: () => 0, clearTimeout() {}, console }));
  page.mount(root, { state, on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, guard() {} });
  await flush();
  return { ...h, handlers, speechBox };
}

test('settings.js: ba bản giọng đọc, q8f16 đứng đầu và được chọn sẵn, dung lượng ~86 MB', async () => {
  const { speechBox } = await mountSettings();
  const out = speechBox.innerHTML;
  assert.match(out, /Chưa tải \(chỉ tải một lần, ~86 MB\)/);
  const options = [...out.matchAll(/<option value="(q8f16|fp16|int8)"\s*(selected)?\s*>([^<]*)<\/option>/g)].map((m) => [m[1], !!m[2], m[3].replace(/&amp;/g, '&')]);
  assert.deepEqual(options, [
    ['q8f16', true, 'Gọn & rõ (~86 MB, khuyên dùng)'],
    ['fp16', false, 'Chất lượng cao FP16 (~158 MB)'],
    ['int8', false, 'Nhẹ & nhanh INT8 (~91 MB)'],
  ]);
});

test('settings.js: tải đúng bản đã chọn; giá trị lạ rơi về q8f16', async () => {
  const { handlers, requests } = await mountSettings();
  const download = async (value) => {
    if (value !== undefined) handlers['change [data-tts-variant]']({}, { value });
    requests.length = 0;
    await handlers['click [data-tts-download]']();
    return requests.find((r) => r.url === '/api/sw/tts/download').body.variant;
  };
  assert.equal(await download(), 'q8f16');
  for (const v of ['fp16', 'int8', 'q8f16']) assert.equal(await download(v), v);
  await download('fp16');
  assert.equal(await download('la-lung'), 'q8f16');
});

// ---------- mô hình nghe (mountSwSettings) ----------

const MODELS = [
  { id: 'small', label: 'Small: mặc định, cân bằng', mb: 484, multilingual: true, ready: true },
  { id: 'small.en', label: 'Small: chỉ tiếng Anh', mb: 484, multilingual: false, ready: false },
  { id: 'large-v3-turbo', label: 'Large v3 Turbo: chính xác nhất, cần máy khỏe', mb: 1618, multilingual: true, ready: false },
];
const asrBody = (over = {}) => ({ model: 'small', ready: true, downloading: false, total_mb: 484, done_mb: 484, download_error: null, available_models: MODELS, ...over });

/** Nội dung bên trong thẻ <div … data-sw-asr …>, null khi không có. */
function innerOfAsr(html) {
  const open = /<div[^>]*\sdata-sw-asr(?=[\s>=])[^>]*>/.exec(html);
  if (!open) return null;
  const tags = /<div\b|<\/div>/g;
  tags.lastIndex = open.index + open[0].length;
  for (let depth = 1, m; (m = tags.exec(html));) {
    depth += m[0] === '</div>' ? -1 : 1;
    if (!depth) return html.slice(open.index + open[0].length, m.index);
  }
  return null;
}

/** Dòng mô tả mô hình đang chọn, ngay dưới ô chọn. */
const asrDesc = (html) => /<\/div>\s*<p[^>]*id="sw-asr-desc"[^>]*>([^<]*)<\/p>/.exec(html)?.[1];

/** Ô DOM giả: đếm số lần ghi innerHTML (ghi lại cả ô là mất chữ đang gõ trong ô API key). */
function fakeSlot() {
  let outer = '';
  let box = null;
  const listeners = {};
  return {
    writes: 0,
    listeners,
    get innerHTML() { return outer; },
    set innerHTML(v) {
      outer = v;
      this.writes += 1;
      const inner = innerOfAsr(v);
      box = inner === null ? null : { innerHTML: inner, contains: () => false, querySelectorAll: () => [], focus() {} };
    },
    querySelector: (s) => (s === '[data-sw-asr]' ? box : null),
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    get asr() { return box && box.innerHTML; },
    async emit(type, attrName, extra = {}) {
      const el = { dataset: {}, ...extra };
      el.closest = (s) => (s === `[${attrName}]` ? el : null);
      for (const fn of listeners[type] || []) await fn({ target: el, preventDefault() {} });
      await flush();
    },
  };
}

/** server.asr là trạng thái GET /asr hiện tại; server.post(req) trả lời hai POST. */
async function mountAsr(server) {
  const h = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/sw-grade.js'], (req) => {
    if (req.url === '/api/sw-status') return json({ state: 'ready' });
    if (req.url === '/api/sw/setup') return json({ kind: 'dev', mcp_entry: {} });
    if (req.url === '/api/sw/asr') return server.asr ? json(server.asr) : json({ detail: 'x' }, 500);
    if (req.url.startsWith('/api/sw/asr/')) return server.post(req);
    return json({});
  });
  const toasts = [];
  const cleanups = [];
  h.TA.ui = { toast: (m) => toasts.push(m) };
  h.TA.router = { focusKey: () => null, findByKey: () => null };
  const slot = fakeSlot();
  h.TA.swGrade.mountSwSettings(null, slot, { cleanup: (fn) => cleanups.push(fn) });
  await flush();
  return { ...h, slot, toasts, leave: () => cleanups.forEach((fn) => fn()) };
}

test('mountSwSettings: vẽ khối mô hình nghe ở đầu mục, có dung lượng, dấu đã tải và lời khuyên', async () => {
  const { slot } = await mountAsr({ asr: asrBody() });
  assert.ok(slot.innerHTML.indexOf('data-sw-asr') < slot.innerHTML.indexOf('sw-paths-table'), 'khối mô hình nghe đứng đầu');
  const out = slot.asr;
  assert.match(out, /Mô hình nghe bài nói \(Whisper offline\)/);
  assert.match(out, /chip--accent">Sẵn sàng</);
  assert.match(out, /data-sw-asr-select[^>]*aria-label="Chọn mô hình nghe bài nói"|aria-label="Chọn mô hình nghe bài nói"[^>]*data-sw-asr-select/);
  const options = [...out.matchAll(/<option value="[^"]*"[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  assert.deepEqual(options, ['Small · ~484 MB (đã tải)', 'Small EN · ~484 MB', 'Large v3 Turbo · ~1,6 GB'], 'nhãn trong ô chọn phải ngắn để không bị cắt ở 375 px');
  assert.equal(asrDesc(out), 'Small: mặc định, cân bằng · đa ngữ');
  assert.match(out, /trong bài đo thử/i);
  assert.match(out, /1\/3/);
  assert.match(out, /~2 GB RAM/);
  assert.match(out, /config\.toml/);
  assert.doesNotMatch(out, /data-sw-asr-apply|data-sw-asr-download/);
});

test('mountSwSettings: ẩn khối khi model null, không có model nào hoặc GET /asr lỗi', async () => {
  for (const asr of [asrBody({ model: null, available_models: [] }), asrBody({ model: null }), asrBody({ available_models: [] }), null]) {
    const { slot } = await mountAsr({ asr });
    assert.equal(slot.asr, null);
    assert.match(slot.innerHTML, /sw-paths-table/, 'phần còn lại vẫn vẽ');
  }
});

test('mountSwSettings: đổi mô hình rồi áp dụng, không vẽ lại cả mục (giữ chữ đang gõ ở ô API key)', async () => {
  const server = { asr: asrBody() };
  server.post = (req) => {
    assert.deepEqual(req.body, { model: 'large-v3-turbo' });
    server.asr = asrBody({ model: 'large-v3-turbo', ready: false, total_mb: 1618, done_mb: 0 });
    const { available_models: _omit, ...status } = server.asr;
    return json(status);
  };
  const { slot, requests, toasts } = await mountAsr(server);
  const bound = slot.listeners.click.length;

  await slot.emit('change', 'data-sw-asr-select', { value: 'large-v3-turbo' });
  assert.match(slot.asr, /data-sw-asr-apply[^>]*>[^<]*Áp dụng mô hình/);
  assert.match(slot.asr, /value="large-v3-turbo" selected/);
  assert.doesNotMatch(slot.asr, /data-sw-asr-download/);
  assert.equal(asrDesc(slot.asr), 'Large v3 Turbo: chính xác nhất, cần máy khỏe · đa ngữ');

  await slot.emit('change', 'data-sw-asr-select', { value: 'small.en' });
  assert.equal(asrDesc(slot.asr), 'Small: chỉ tiếng Anh', 'nhãn đã ghi "chỉ tiếng Anh" thì không lặp');
  await slot.emit('change', 'data-sw-asr-select', { value: 'large-v3-turbo' });

  requests.length = 0;
  await slot.emit('click', 'data-sw-asr-apply');
  assert.deepEqual(requests.map((r) => `${r.method} ${r.url}`), ['POST /api/sw/asr/model', 'GET /api/sw/asr']);
  assert.equal(toasts.length, 1);
  assert.match(slot.asr, /data-sw-asr-download[^>]*>[^<]*(<svg.*?<\/svg>)?Tải mô hình \(~1,6 GB\)/s);
  assert.match(slot.asr, /chip--outline">Chưa tải</);
  assert.equal(slot.writes, 1, 'chỉ khối [data-sw-asr] được vẽ lại');
  assert.equal(slot.listeners.click.length, bound, 'không gắn trùng trình nghe');
});

test('mountSwSettings: lỗi 409 khi đổi mô hình hiện tại chỗ, giữ lựa chọn để thử lại', async () => {
  const server = { asr: asrBody(), post: () => json({ detail: 'Đang xử lý bài. Đợi xong rồi thử lại.' }, 409) };
  const { slot, toasts } = await mountAsr(server);
  await slot.emit('change', 'data-sw-asr-select', { value: 'large-v3-turbo' });
  await slot.emit('click', 'data-sw-asr-apply');
  assert.match(slot.asr, /role="status"[^>]*>Đang xử lý bài\. Đợi xong rồi thử lại\./);
  assert.match(slot.asr, /data-sw-asr-apply/);
  assert.doesNotMatch(slot.asr, /data-sw-asr-apply[^>]*disabled/);
  assert.match(slot.asr, /value="large-v3-turbo" selected/);
  assert.equal(toasts.length, 0);
  assert.equal(slot.writes, 1);
});

test('mountSwSettings: tải mô hình, hỏi tiến độ mỗi giây tới khi xong', async () => {
  const downloading = asrBody({ ready: false, downloading: true, done_mb: 121 });
  const server = { asr: asrBody({ ready: false, done_mb: 0 }) };
  server.post = () => { server.asr = downloading; return json(downloading); };
  const { slot, timers, tick } = await mountAsr(server);
  assert.match(slot.asr, /Tải mô hình \(~484 MB\)/);

  await slot.emit('click', 'data-sw-asr-download');
  assert.match(slot.asr, /chip--info">Đang tải 25%</);
  assert.match(slot.asr, /role="progressbar"[^>]*aria-valuenow="25"[^>]*aria-valuemin="0"[^>]*aria-valuemax="100"/);
  assert.match(slot.asr, /--pct:0\.25/);
  assert.match(slot.asr, /121 \/ 484 MB/);
  assert.match(slot.asr, /<select[^>]*disabled/);
  assert.doesNotMatch(slot.asr, /Huỷ/);
  assert.equal(timers.size, 1);

  server.asr = asrBody();
  const [timer] = await tick();
  assert.equal(timer.ms, 1000);
  assert.match(slot.asr, /Sẵn sàng/);
  assert.doesNotMatch(slot.asr, /progressbar/);
  assert.equal(timers.size, 0, 'xong thì thôi hỏi');
  assert.equal(slot.writes, 1);
});

test('mountSwSettings: mở trang khi đang tải thì tự hỏi tiến độ; rời trang thì dọn hẹn giờ', async () => {
  const server = { asr: asrBody({ ready: false, downloading: true, done_mb: 10 }) };
  const { timers, tick, requests, leave } = await mountAsr(server);
  assert.equal(timers.size, 1);
  await tick();
  assert.equal(timers.size, 1, 'còn tải thì hỏi tiếp');
  leave();
  assert.equal(timers.size, 0);
  requests.length = 0;
  await tick();
  assert.equal(requests.length, 0);
});

test('mountSwSettings: tải hỏng thì báo lỗi và cho thử lại; 409 khi đang tải được hiện ra', async () => {
  const failed = asrBody({ ready: false, done_mb: 0, download_error: 'Mất mạng khi tải mô hình.' });
  const server = { asr: failed, post: () => json({ detail: 'Đang tải mô hình nghe' }, 409) };
  const { slot } = await mountAsr(server);
  assert.match(slot.asr, /chip--danger">Lỗi</);
  assert.match(slot.asr, /Mất mạng khi tải mô hình\./);
  assert.match(slot.asr, /Thử tải lại/);
  await slot.emit('click', 'data-sw-asr-download');
  assert.match(slot.asr, /role="status"[^>]*>Đang tải mô hình nghe/);
});
