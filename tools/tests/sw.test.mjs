/**
 * Bộ kiểm thử G5a — nền móng Nói & Viết (Speaking & Writing):
 *   - js/core/sw.js: TA.sw.enabled, buildUrl, api (get/post/put/del), status, translateError;
 *   - js/domain/sw.js: etsLevel, etsLevelRange, estimateScore, formatScoreRange, attemptStatus, groupAttemptsByDay, taskInfo/Label/ForQuestion;
 *   - js/core/icons.js: biểu tượng 'mic';
 *   - js/features/sw.js: đăng ký trang '/sw' (nav.order 55, icon 'mic') và lệnh 'open-sw'.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

class FakeFormData {
  constructor() { this._entries = []; }
  append(k, v) { this._entries.push([k, v]); }
}

class FakeBlob {
  constructor(parts = [], opts = {}) {
    this.parts = parts;
    this.type = opts.type || '';
  }
}

function makeDoc(hasServerMeta) {
  return {
    querySelector(sel) {
      if (hasServerMeta && sel === 'meta[name="nhip-server"]') return { content: '1' };
      return null;
    },
    getElementById() { return null; },
    addEventListener() {},
  };
}

function makeResponse({ status = 200, body = '', headers = {} } = {}) {
  const textBody = typeof body === 'string' ? body : JSON.stringify(body);
  const hdrs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  if (!hdrs.has('content-type') && typeof body !== 'string') {
    hdrs.set('content-type', 'application/json');
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => hdrs.get(String(k).toLowerCase()) ?? null },
    async text() { return textBody; },
    async json() { return JSON.parse(textBody); },
  };
}

function headerEntries(headers) {
  if (!headers) return [];
  if (typeof headers.entries === 'function') return [...headers.entries()];
  return Object.entries(headers);
}

function getHeader(headers, name) {
  const target = name.toLowerCase();
  const found = headerEntries(headers).find(([k]) => k.toLowerCase() === target);
  return found ? found[1] : undefined;
}

function loadVm(files, { hasServerMeta = false, fetchFn = null, globals = {}, window: win = {} } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    if (fetchFn) return fetchFn(url, init);
    return makeResponse({ status: 200, body: {} });
  };
  const window = { addEventListener() {}, TA_CONTENT: null, ...win };
  const document = makeDoc(hasServerMeta);
  const ctx = vm.createContext({
    window,
    document,
    fetch: fetchImpl,
    console,
    Intl,
    Date,
    Math,
    JSON,
    URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    AbortController,
    FormData: FakeFormData,
    Blob: FakeBlob,
    ArrayBuffer,
    Uint8Array,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '' },
    ...globals,
  });
  for (const f of files) {
    const abs = path.join(ROOT, f);
    vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: f });
  }
  return { TA: window.TA, calls, ctx };
}

const CORE_SW_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js'];
const DOMAIN_SW_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js'];
const FEATURE_SW_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/sw.js',
  'js/domain/sw.js', 'js/features/sw.js',
];

// ============================================================================
// 1. js/core/sw.js
// ============================================================================

test('core/sw: khi không có meta[name="nhip-server"] thì enabled=false, status offline và api reject không gọi fetch', async () => {
  const { TA, calls } = loadVm(CORE_SW_FILES, { hasServerMeta: false });
  assert.equal(TA.sw.enabled, false);

  const st = await TA.sw.status();
  assert.equal(st.state, 'offline');
  assert.match(st.message, /biểu tượng Nhịp TOEIC/);
  assert.equal(calls.length, 0);

  for (const fn of [
    () => TA.sw.api.get('/exams'),
    () => TA.sw.api.post('/exams', { a: 1 }),
    () => TA.sw.api.put('/exams/1', { a: 1 }),
    () => TA.sw.api.del('/exams/1'),
  ]) {
    await assert.rejects(fn, (err) => err && err.code === 'offline' && err.status === 0);
  }
  assert.equal(calls.length, 0, 'không bao giờ gọi fetch khi offline');
});

test('core/sw: khi có meta[name="nhip-server"] thì enabled=true, buildUrl đúng và chặn traversal/URL lạ', () => {
  const { TA } = loadVm(CORE_SW_FILES, { hasServerMeta: true });
  assert.equal(TA.sw.enabled, true);

  assert.equal(
    TA.sw.buildUrl('/exams', { kind: 'writing', empty: null, undef: undefined }),
    '/api/sw/exams?kind=writing',
  );
  assert.equal(TA.sw.buildUrl('exams'), '/api/sw/exams');
  assert.equal(TA.sw.buildUrl('/'), '/api/sw');
  assert.equal(TA.sw.buildUrl('/exams?q=a%20b'), '/api/sw/exams?q=a%20b');
  assert.equal(TA.sw.api.url('/exams', { kind: 'speaking' }), '/api/sw/exams?kind=speaking');

  const badPaths = [
    '../x',
    '/exams/../secret',
    '%2e%2e/x',
    '%2E%2E/x',
    'a\\b',
    '%5cfoo',
    '%2ffoo',
    'http://evil',
    'https://evil.example/x',
    '//evil',
    '',
    'a\0b',
    '.\n./state',
    '.\t./state',
    '.\r./state',
    'a\x7fb',
    '%252e%252e%252fadmin',
    '%252f',
    '%255c',
    '%2500',
    null,
  ];
  for (const p of badPaths) {
    assert.throws(
      () => TA.sw.buildUrl(p),
      (err) => err && err.name === 'TypeError',
      `phải chặn đường dẫn không hợp lệ: ${JSON.stringify(p)}`,
    );
  }
});

test('core/sw: get/post/put/del dựng đúng URL, credentials, cache, X-Nhip, lọc header cấm, body JSON/FormData/Blob, 204/rỗng', async () => {
  const responses = [
    makeResponse({ status: 200, body: { items: [1] } }),
    makeResponse({ status: 201, body: { id: 'e1' } }),
    makeResponse({ status: 200, body: { updated: true } }),
    makeResponse({ status: 204, body: '' }),
    makeResponse({ status: 200, body: { ok: true } }),
    makeResponse({ status: 200, body: { ok: true } }),
    makeResponse({ status: 200, body: '' }),
  ];
  let idx = 0;
  const { TA, calls } = loadVm(CORE_SW_FILES, {
    hasServerMeta: true,
    fetchFn: async () => responses[idx++],
  });

  // GET
  const g = await TA.sw.api.get('/exams', {
    headers: {
      'x-engine-key': 'secret',
      Cookie: 'a=1',
      Origin: 'https://evil.example',
      Referer: 'https://evil.example/',
      Host: 'evil.example',
      'X-Custom': 'ok',
    },
  });
  deepEq(g, { items: [1] });
  assert.equal(calls[0].url, '/api/sw/exams');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.cache, 'no-store');
  for (const forbidden of ['x-engine-key', 'cookie', 'origin', 'referer', 'host']) {
    assert.equal(getHeader(calls[0].init.headers, forbidden), undefined, `phải lọc header cấm ${forbidden}`);
  }
  assert.equal(getHeader(calls[0].init.headers, 'X-Custom'), 'ok');

  // POST JSON
  const p = await TA.sw.api.post('/exams', { title: 'Đề 1' });
  deepEq(p, { id: 'e1' });
  assert.equal(calls[1].url, '/api/sw/exams');
  assert.equal(calls[1].init.method, 'POST');
  assert.equal(calls[1].init.credentials, 'same-origin');
  assert.equal(calls[1].init.cache, 'no-store');
  assert.equal(getHeader(calls[1].init.headers, 'X-Nhip'), '1');
  assert.equal(getHeader(calls[1].init.headers, 'Content-Type'), 'application/json');
  assert.equal(calls[1].init.body, JSON.stringify({ title: 'Đề 1' }));

  // PUT JSON
  const u = await TA.sw.api.put('/exams/e1', { title: 'Đề 1 mới' });
  deepEq(u, { updated: true });
  assert.equal(calls[2].url, '/api/sw/exams/e1');
  assert.equal(calls[2].init.method, 'PUT');
  assert.equal(calls[2].init.credentials, 'same-origin');
  assert.equal(calls[2].init.cache, 'no-store');
  assert.equal(getHeader(calls[2].init.headers, 'X-Nhip'), '1');
  assert.equal(getHeader(calls[2].init.headers, 'Content-Type'), 'application/json');

  // DELETE → 204 trả null
  const d = await TA.sw.api.del('/exams/e1');
  assert.equal(d, null);
  assert.equal(calls[3].url, '/api/sw/exams/e1');
  assert.equal(calls[3].init.method, 'DELETE');
  assert.equal(calls[3].init.credentials, 'same-origin');
  assert.equal(calls[3].init.cache, 'no-store');
  assert.equal(getHeader(calls[3].init.headers, 'X-Nhip'), '1');

  // POST FormData gửi thẳng, không ép Content-Type
  const fd = new FakeFormData();
  fd.append('file', 'abc');
  await TA.sw.api.post('/videos/upload', fd);
  assert.equal(calls[4].init.body, fd);
  assert.equal(getHeader(calls[4].init.headers, 'X-Nhip'), '1');
  assert.equal(getHeader(calls[4].init.headers, 'Content-Type'), undefined);

  // POST Blob giả gửi thẳng, không ép Content-Type
  const blob = new FakeBlob(['wav'], { type: 'audio/wav' });
  await TA.sw.api.post('/attempts/1/recording', blob);
  assert.equal(calls[5].init.body, blob);
  assert.equal(getHeader(calls[5].init.headers, 'X-Nhip'), '1');
  assert.equal(getHeader(calls[5].init.headers, 'Content-Type'), undefined);

  // 200 thân rỗng → null
  const empty = await TA.sw.api.get('/ping');
  assert.equal(empty, null);
});

test('core/sw: status() gọi /api/sw-status và xử lý lỗi 503/401/403/404/422/502, JSON lỗi, JSON hỏng, lỗi mạng', async () => {
  let nextHandler = null;
  const { TA, calls } = loadVm(CORE_SW_FILES, {
    hasServerMeta: true,
    fetchFn: async (url, init) => nextHandler(url, init),
  });

  // status() thành công
  nextHandler = async () => makeResponse({ status: 200, body: { state: 'ready', message: '', version: '0.7.1' } });
  const st = await TA.sw.status();
  deepEq(st, { state: 'ready', message: '', version: '0.7.1' });
  assert.equal(calls[0].url, '/api/sw-status');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.cache, 'no-store');

  // 503 starting
  nextHandler = async () => makeResponse({ status: 503, body: { ok: false, engine: { state: 'starting', message: '' } } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 503 && err.engine?.state === 'starting' && /khởi động/i.test(err.userMessage),
  );

  // 503 missing
  nextHandler = async () => makeResponse({ status: 503, body: { ok: false, engine: { state: 'missing', message: '' } } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 503 && err.engine?.state === 'missing' && /Chưa cài/i.test(err.userMessage),
  );

  // 503 error
  nextHandler = async () => makeResponse({ status: 503, body: { ok: false, engine: { state: 'error', message: 'Bộ máy dừng (mã 1)' } } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 503 && err.engine?.state === 'error' && err.userMessage.includes('Bộ máy dừng (mã 1)'),
  );

  // 401
  nextHandler = async () => makeResponse({ status: 401, body: { error: 'Unauthorized' } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 401 && /tải lại trang|F5/i.test(err.userMessage),
  );
  await assert.rejects(
    () => TA.sw.status(),
    (err) => err.status === 401 && /tải lại trang|F5/i.test(err.userMessage),
  );

  // 403
  nextHandler = async () => makeResponse({ status: 403, body: { detail: 'Forbidden' } });
  await assert.rejects(
    () => TA.sw.api.post('/exams', {}),
    (err) => err.status === 403 && /từ chối/i.test(err.userMessage),
  );

  // 404 (dịch Not Found)
  nextHandler = async () => makeResponse({ status: 404, body: { detail: 'Not Found' } });
  await assert.rejects(
    () => TA.sw.api.get('/exams/nope'),
    (err) => err.status === 404 && /Không tìm thấy/i.test(err.userMessage),
  );

  // 422 detail dạng object
  nextHandler = async () => makeResponse({
    status: 422,
    body: { detail: { message: 'Tên đề không hợp lệ.', errors: ['Tên quá ngắn'] } },
  });
  await assert.rejects(
    () => TA.sw.api.post('/exams', { name: '' }),
    (err) => err.status === 422 && err.userMessage === 'Tên đề không hợp lệ.' && err.errors.length === 1 && err.errors[0] === 'Tên quá ngắn',
  );

  // 422 detail dạng mảng Pydantic
  nextHandler = async () => makeResponse({
    status: 422,
    body: { detail: [{ loc: ['body', 'name'], msg: 'Field required' }, { loc: ['body', 'kind'], msg: 'Invalid kind' }] },
  });
  await assert.rejects(
    () => TA.sw.api.post('/exams', {}),
    (err) => err.status === 422 && /chưa hợp lệ/i.test(err.userMessage) && err.errors.length === 2 && err.errors[0] === 'Field required',
  );

  // 502
  nextHandler = async () => makeResponse({ status: 502, body: { error: 'Bad Gateway' } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 502 && /không trả lời/i.test(err.userMessage),
  );

  // JSON lỗi từ engine (giữ tiếng Việt, dịch tiếng Anh chuẩn)
  nextHandler = async () => makeResponse({ status: 400, body: { detail: 'Đề thi đã tồn tại.' } });
  await assert.rejects(
    () => TA.sw.api.post('/exams', {}),
    (err) => err.status === 400 && err.userMessage === 'Đề thi đã tồn tại.',
  );

  // Phản hồi 200 nhưng JSON hỏng
  nextHandler = async () => makeResponse({ status: 200, body: '{not-valid-json', headers: { 'content-type': 'application/json' } });
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err && /không hợp lệ/i.test(err.message),
  );

  // Lỗi mạng fetch reject
  nextHandler = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err.status === 0 && err.code === 'network' && /biểu tượng Nhịp TOEIC/i.test(err.userMessage),
  );

  // AbortError được ném nguyên bản
  nextHandler = async () => {
    const e = new Error('aborted');
    e.name = 'AbortError';
    throw e;
  };
  await assert.rejects(
    () => TA.sw.api.get('/exams'),
    (err) => err && err.name === 'AbortError',
  );
});

// ============================================================================
// 2. js/domain/sw.js
// ============================================================================

test('domain/sw: etsLevel đúng cả 8 cấp ETS, biên giữa hai bậc, và ngoài dải trả null', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { etsLevel } = TA.sw;

  const exact = [
    [0, 1], [30, 1],
    [40, 2], [50, 2],
    [60, 3], [70, 3],
    [80, 4], [100, 4],
    [110, 5], [120, 5],
    [130, 6], [150, 6],
    [160, 7], [180, 7],
    [190, 8], [200, 8],
  ];
  for (const [score, want] of exact) {
    assert.equal(etsLevel(score), want, `etsLevel(${score}) phải là ${want}`);
  }

  // Biên giữa hai bậc thuộc bậc thấp hơn
  const gaps = [
    [35, 1], [55, 2], [75, 3], [105, 4],
    [125, 5], [155, 6], [185, 7], [190, 8],
  ];
  for (const [score, want] of gaps) {
    assert.equal(etsLevel(score), want, `biên etsLevel(${score}) phải là ${want}`);
  }

  for (const bad of [-1, -10, 201, NaN, Infinity, -Infinity, null, undefined, 'abc']) {
    assert.equal(etsLevel(bad), null, `etsLevel(${String(bad)}) phải là null`);
  }
});

test('domain/sw: etsLevelRange xử lý 1 cấp, 2 cấp và đầu vào lỗi', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { etsLevelRange } = TA.sw;

  deepEq(etsLevelRange(130, 150), { low: 6, high: 6, label: 'Cấp 6' });
  deepEq(etsLevelRange(110, 130), { low: 5, high: 6, label: 'Cấp 5–6' });

  for (const [a, b] of [[-10, 50], [100, 250], [NaN, 100], [null, 100], [100, undefined]]) {
    assert.equal(etsLevelRange(a, b), null, `etsLevelRange(${a}, ${b}) phải là null`);
  }
});

test('domain/sw: estimateScore cho Speaking (rawMax=41) và Writing (rawMax=28), biên và ngoài dải', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { estimateScore } = TA.sw;

  // Speaking
  deepEq(estimateScore(0, 'speaking'), {
    rawTotal: 0, rawMax: 41, midpoint: 0, range: [0, 20], etsLevels: [1, 1],
  });
  deepEq(estimateScore(41, 'speaking'), {
    rawTotal: 41, rawMax: 41, midpoint: 200, range: [180, 200], etsLevels: [7, 8],
  });
  deepEq(estimateScore(28), {
    rawTotal: 28, rawMax: 41, midpoint: 140, range: [130, 150], etsLevels: [6, 6],
  });

  // Writing (etsLevels luôn null)
  deepEq(estimateScore(0, 'writing'), {
    rawTotal: 0, rawMax: 28, midpoint: 0, range: [0, 20], etsLevels: null,
  });
  deepEq(estimateScore(28, 'writing'), {
    rawTotal: 28, rawMax: 28, midpoint: 200, range: [180, 200], etsLevels: null,
  });
  deepEq(estimateScore(14, 'writing'), {
    rawTotal: 14, rawMax: 28, midpoint: 100, range: [90, 110], etsLevels: null,
  });

  // Ngoài dải / sai
  assert.equal(estimateScore(-1, 'speaking'), null);
  assert.equal(estimateScore(42, 'speaking'), null);
  assert.equal(estimateScore(-1, 'writing'), null);
  assert.equal(estimateScore(29, 'writing'), null);
  assert.equal(estimateScore(NaN, 'speaking'), null);
  assert.equal(estimateScore(10, 'listening'), null);
});

test('domain/sw: formatScoreRange cho full Speaking (1 và 2 cấp), full Writing, bài luyện điểm thô, và rỗng/null', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { formatScoreRange } = TA.sw;

  // Full Speaking cùng cấp
  deepEq(
    formatScoreRange({ scaled_range: [130, 150], ets_levels: [6, 6], raw_total: 28, raw_max: 41 }),
    { range: '130–150', levels: 'Cấp 6', text: '130–150 (Cấp 6)', raw: '28/41', practice: false },
  );

  // Full Speaking 2 cấp (camelCase)
  deepEq(
    formatScoreRange({ range: [110, 130], etsLevels: [5, 6], rawTotal: 25, rawMax: 41 }),
    { range: '110–130', levels: 'Cấp 5–6', text: '110–130 (Cấp 5–6)', raw: '25/41', practice: false },
  );

  // Full Writing (không hiện cấp ETS)
  deepEq(
    formatScoreRange({ scaled_range: [130, 150], ets_levels: null, raw_total: 20, raw_max: 28 }, { kind: 'writing' }),
    { range: '130–150', levels: '', text: '130–150', raw: '20/28', practice: false },
  );

  // Bài luyện điểm thô
  deepEq(
    formatScoreRange({ scaled_range: null, raw_total: 18, raw_max: 21 }),
    { range: null, levels: '', text: '18/21 điểm thô', raw: '18/21', practice: true },
  );

  // Rỗng / null
  const emptyWant = { range: null, levels: '', text: '—', raw: '', practice: false };
  deepEq(formatScoreRange(null), emptyWant);
  deepEq(formatScoreRange(undefined), emptyWant);
  deepEq(formatScoreRange({}), emptyWant);
});

test('domain/sw: attemptStatus đủ 5 trạng thái cho cả Speaking và Writing', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { attemptStatus } = TA.sw;

  // 1. failed
  deepEq(attemptStatus({ kind: 'speaking', status: 'failed' }), {
    id: 'failed', label: 'Lỗi phân tích', chip: 'chip--danger', tone: 'danger',
  });
  assert.equal(attemptStatus({ kind: 'writing', status: 'failed' }).id, 'failed');

  // 2. graded
  deepEq(attemptStatus({ kind: 'speaking', status: 'graded' }), {
    id: 'graded', label: 'Đã chấm', chip: 'chip--accent', tone: 'good',
  });
  assert.equal(attemptStatus({ kind: 'speaking', graded_at: '2026-12-05T09:00:00Z' }).id, 'graded');
  assert.equal(attemptStatus({ kind: 'writing', summary: { raw_total: 20 } }).id, 'graded');

  // 3. analyzing
  deepEq(attemptStatus({ kind: 'speaking', status: 'analyzing' }), {
    id: 'analyzing', label: 'Đang phân tích', chip: 'chip--info', tone: 'info',
  });
  assert.equal(attemptStatus({ kind: 'writing', analyzing: true }).id, 'analyzing');
  assert.equal(attemptStatus({ kind: 'speaking', status: 'recorded', completed_at: '2026-12-05T08:00:00Z' }).id, 'analyzing');
  assert.equal(attemptStatus({ kind: 'speaking', status: 'recorded', recorded_count: 5, analyzed_count: 2 }).id, 'analyzing');

  // 4. pending_grade
  deepEq(attemptStatus({ kind: 'speaking', status: 'analyzed' }), {
    id: 'pending_grade', label: 'Chờ chấm', chip: 'chip--warn', tone: 'warn',
  });
  assert.equal(attemptStatus({ kind: 'speaking', status: 'pending_grade' }).id, 'pending_grade');
  assert.equal(attemptStatus({ kind: 'writing', completed_at: '2026-12-05T08:00:00Z' }).id, 'pending_grade');

  // 5. in_progress
  deepEq(attemptStatus({ kind: 'speaking', status: 'recording' }), {
    id: 'in_progress', label: 'Đang làm', chip: 'chip--outline', tone: 'muted',
  });
  assert.equal(attemptStatus({ kind: 'writing', status: 'in_progress' }).id, 'in_progress');
  assert.equal(attemptStatus(null).id, 'in_progress');
});

test('domain/sw: groupAttemptsByDay không mutate đầu vào, nhóm và sắp xếp mới nhất trước, nhãn ngày đúng, ngày trống ở cuối', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { groupAttemptsByDay } = TA.sw;

  const input = [
    { id: 1, date: '2026-12-01', created_at: '2026-12-01T10:00:00Z' },
    { id: 2, date: '', created_at: '' },
    { id: 3, date: '2026-12-05', created_at: '2026-12-05T08:00:00Z' },
    { id: 4, date: '2026-12-05', created_at: '2026-12-05T12:00:00Z' },
    { id: 5, date: '2026-12-04', created_at: '2026-12-04T09:00:00Z' },
    { id: 6, date: '2026-12-05', created_at: '2026-12-05T12:00:00Z' },
  ];
  const snapshot = JSON.stringify(input);

  const groups = groupAttemptsByDay(input, { today: '2026-12-05', tz: 'utc' });
  assert.equal(JSON.stringify(input), snapshot, 'không được mutate mảng gốc');

  deepEq(groups.map((g) => g.date), ['2026-12-05', '2026-12-04', '2026-12-01', '']);
  assert.equal(groups[0].label, 'Hôm nay');
  assert.equal(groups[1].label, 'Hôm qua');
  assert.equal(groups[2].label, TA.util.fmtDate('2026-12-01', 'long'));
  assert.equal(groups[3].label, 'Không rõ ngày');

  // Trong ngày 2026-12-05: 12:00 trước 08:00; hoà 12:00 thì id lớn hơn trước (6 trước 4)
  deepEq(groups[0].items.map((x) => x.id), [6, 4, 3]);
  deepEq(groups[3].items.map((x) => x.id), [2]);
});

test('domain/sw: taskInfo, taskLabel, taskForQuestion đủ 5 dạng Speaking Q1–11 và 3 dạng Writing Q1–8', () => {
  const { TA } = loadVm(DOMAIN_SW_FILES);
  const { taskInfo, taskLabel, taskForQuestion } = TA.sw;

  const speakingMap = [
    [1, 'read_aloud', 'Đọc to đoạn văn', 3],
    [2, 'read_aloud', 'Đọc to đoạn văn', 3],
    [3, 'describe_picture', 'Mô tả tranh', 3],
    [4, 'describe_picture', 'Mô tả tranh', 3],
    [5, 'respond_questions', 'Trả lời câu hỏi', 3],
    [6, 'respond_questions', 'Trả lời câu hỏi', 3],
    [7, 'respond_questions', 'Trả lời câu hỏi', 3],
    [8, 'respond_info', 'Trả lời dựa trên thông tin', 3],
    [9, 'respond_info', 'Trả lời dựa trên thông tin', 3],
    [10, 'respond_info', 'Trả lời dựa trên thông tin', 3],
    [11, 'express_opinion', 'Nêu quan điểm', 5],
  ];
  for (const [q, id, label, maxScore] of speakingMap) {
    const t = taskForQuestion('speaking', q);
    assert.ok(t, `Speaking Q${q} phải có dạng câu`);
    assert.equal(t.id, id);
    assert.equal(t.maxScore, maxScore);
    assert.equal(taskInfo(id).id, id);
    assert.equal(taskLabel(id), label);
  }

  const writingMap = [
    [1, 'write_sentence', 'Viết câu theo tranh', 3],
    [2, 'write_sentence', 'Viết câu theo tranh', 3],
    [3, 'write_sentence', 'Viết câu theo tranh', 3],
    [4, 'write_sentence', 'Viết câu theo tranh', 3],
    [5, 'write_sentence', 'Viết câu theo tranh', 3],
    [6, 'respond_email', 'Trả lời email', 4],
    [7, 'respond_email', 'Trả lời email', 4],
    [8, 'opinion_essay', 'Bài luận nêu ý kiến', 5],
  ];
  for (const [q, id, label, maxScore] of writingMap) {
    const t = taskForQuestion('writing', q);
    assert.ok(t, `Writing Q${q} phải có dạng câu`);
    assert.equal(t.id, id);
    assert.equal(t.maxScore, maxScore);
    assert.equal(taskInfo(id).id, id);
    assert.equal(taskLabel(id), label);
  }

  assert.equal(taskForQuestion('speaking', 0), null);
  assert.equal(taskForQuestion('speaking', 12), null);
  assert.equal(taskForQuestion('writing', 0), null);
  assert.equal(taskForQuestion('writing', 9), null);
  assert.equal(taskInfo('unknown_task'), null);
});

// ============================================================================
// 3. js/core/icons.js
// ============================================================================

test("core/icons: TA.icon('mic') trả SVG hợp lệ và 'mic' có trong TA.icon.names", () => {
  const { TA } = loadVm(['js/core/namespace.js', 'js/core/html.js', 'js/core/icons.js']);
  assert.ok(TA.icon.names.includes('mic'), "TA.icon.names phải chứa 'mic'");
  const svg = String(TA.icon('mic'));
  assert.match(svg, /^<svg\b[^>]*viewBox="0 0 24 24"[^>]*>.*<\/svg>$/);
  assert.notEqual(svg, String(TA.icon('__khong_ton_tai__')), "'mic' không được rơi về biểu tượng mặc định");
});

// ============================================================================
// 4. js/features/sw.js
// ============================================================================

test("features/sw: đăng ký trang id 'sw' (path '/sw', nav.order 55, nav.icon 'mic') và lệnh 'open-sw'", () => {
  const { TA } = loadVm(FEATURE_SW_FILES, { hasServerMeta: false });

  const page = TA.registry.pages().find((p) => p.id === 'sw');
  assert.ok(page, "phải đăng ký page id 'sw'");
  assert.equal(page.path, '/sw');
  assert.equal(page.nav?.order, 55);
  assert.equal(page.nav?.icon, 'mic');
  assert.equal(typeof page.render, 'function');
  assert.equal(typeof page.mount, 'function');

  const cmd = TA.registry.commands().find((c) => c.id === 'open-sw');
  assert.ok(cmd, "phải đăng ký command id 'open-sw'");
  assert.equal(cmd.icon, 'mic');
  assert.equal(typeof cmd.run, 'function');
});

test('features/sw: hướng dẫn cài bộ máy Nói & Viết gồm Cai-dat-Noi-Viet.cmd và lệnh PowerShell chạy đúng trình cài (uv ghim, kiểm SHA-256)', () => {
  const { TA } = loadVm(FEATURE_SW_FILES, { hasServerMeta: true });
  const src = fs.readFileSync(path.join(ROOT, 'js/features/sw.js'), 'utf8');
  assert.match(src, /TA\.sw\.ENGINE_INSTALL/);
  assert.equal(TA.sw.ENGINE_INSTALL.win.cmd, '.\\Cai-dat-Noi-Viet.cmd --yes');
  assert.equal(TA.sw.ENGINE_INSTALL.mac.cmd, 'bash ~/Nhip/Cai-dat-Noi-Viet.command');
  assert.ok(TA.registry.pages().some((p) => p.id === 'sw'));
});

