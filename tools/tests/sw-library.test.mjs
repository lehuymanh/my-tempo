/**
 * Bộ kiểm thử G5b — Thư viện đề, thêm đề (video/Writing) và sửa đề Writing:
 *   - js/features/sw.js: TA.sw.registerSection / TA.sw.sections() và trang 'sw' (nav.order 55);
 *   - js/features/sw-library.js: TA.swLibrary (filterExams, examMeta, markVideoPrompt,
 *     mergeSplitResult, validateVideoFile, filterWritingFiles, uploadVideo);
 *   - js/features/sw-writing-edit.js: đăng ký trang 'sw-writing-edit' và TA.swWritingEdit
 *     (missingFields, fillWritingPrompt, sourceImageUrl);
 *   - Kiểm tra tĩnh Q6: không có 'import-youtube' hay 'youtube.com'.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

class FakeEventTarget {
  constructor() {
    this._listeners = new Map();
  }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  _emit(type, evt = {}) {
    const prop = this['on' + type];
    if (typeof prop === 'function') prop.call(this, evt);
    const arr = this._listeners.get(type) || [];
    for (const fn of [...arr]) fn.call(this, evt);
  }
}

function createFakeXhrClass(instances) {
  return class FakeXMLHttpRequest extends FakeEventTarget {
    constructor() {
      super();
      this.method = null;
      this.url = null;
      this.headers = {};
      this.body = null;
      this.status = 0;
      this.responseText = '';
      this.withCredentials = false;
      this.aborted = false;
      this.upload = new FakeEventTarget();
      instances.push(this);
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(k, v) {
      this.headers[String(k)] = String(v);
    }
    send(body) {
      this.body = body;
    }
    abort() {
      this.aborted = true;
      this._emit('abort', { type: 'abort' });
    }
    _progress(loaded, total) {
      this.upload._emit('progress', { lengthComputable: true, loaded, total });
    }
    _sent() {
      this.upload._emit('load', { type: 'load' });
    }
    _respond(status, body) {
      this.status = status;
      this.responseText = typeof body === 'string' ? body : JSON.stringify(body);
      this._emit('load', { type: 'load' });
    }
    _networkError() {
      this._emit('error', { type: 'error' });
    }
  };
}

function getHeader(headers, name) {
  const target = name.toLowerCase();
  const entry = Object.entries(headers || {}).find(([k]) => k.toLowerCase() === target);
  return entry ? entry[1] : undefined;
}

function makeDoc(hasServerMeta) {
  return {
    documentElement: {},
    querySelector(sel) {
      if (hasServerMeta && sel === 'meta[name="nhip-server"]') return { content: '1' };
      return null;
    },
    getElementById() { return null; },
    addEventListener() {},
    removeEventListener() {},
  };
}

const FEATURE_FILES = [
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
  'js/features/sw-library.js',
  'js/features/sw-writing-edit.js',
];

function loadSwVm({ hasServerMeta = true, globals = {}, window: win = {} } = {}) {
  const xhrInstances = [];
  const FakeXHR = createFakeXhrClass(xhrInstances);
  const window = {
    addEventListener() {},
    removeEventListener() {},
    TA_CONTENT: null,
    XMLHttpRequest: FakeXHR,
    ...win,
  };
  const document = makeDoc(hasServerMeta);
  const ctx = vm.createContext({
    window,
    document,
    XMLHttpRequest: FakeXHR,
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      async text() { return '{}'; },
      async json() { return {}; },
    }),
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
    ArrayBuffer,
    Uint8Array,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '' },
    ...globals,
  });
  for (const f of FEATURE_FILES) {
    const abs = path.join(ROOT, f);
    vm.runInContext(fs.readFileSync(abs, 'utf8'), ctx, { filename: f });
  }
  return { TA: window.TA, xhrInstances, ctx };
}

// ============================================================================
// 1. TA.sw.registerSection / TA.sw.sections() và đăng ký trang
// ============================================================================

test("sw: registerSection/sections() sắp theo order, giữ page 'sw' (nav.order 55) và đăng ký 'sw-writing-edit'", () => {
  const { TA } = loadSwVm();

  assert.equal(typeof TA.sw.registerSection, 'function', 'TA.sw.registerSection phải là hàm');
  assert.equal(typeof TA.sw.sections, 'function', 'TA.sw.sections phải là hàm');

  // Section 'library' (order 10) đã tự đăng ký từ sw-library.js
  const initial = TA.sw.sections();
  assert.ok(initial.some((s) => s.id === 'library'), "phải đăng ký sẵn section 'library'");

  TA.sw.registerSection({ id: 'z-late', label: 'Muộn', order: 40, render: () => '', mount: () => {} });
  TA.sw.registerSection({ id: 'a-early', label: 'Sớm', order: 5, render: () => '', mount: () => {} });
  TA.sw.registerSection({ id: 'm-mid', label: 'Giữa', order: 20, render: () => '', mount: () => {} });

  const ordered = TA.sw.sections();
  const ids = ordered.map((s) => s.id);
  assert.ok(ids.indexOf('a-early') < ids.indexOf('library'), 'order 5 phải đứng trước library (10)');
  assert.ok(ids.indexOf('library') < ids.indexOf('m-mid'), 'library (10) phải đứng trước order 20');
  assert.ok(ids.indexOf('m-mid') < ids.indexOf('z-late'), 'order 20 phải đứng trước order 40');

  const swPage = TA.registry.pages().find((p) => p.id === 'sw');
  assert.ok(swPage, "phải giữ page id 'sw'");
  assert.equal(swPage.path, '/sw');
  assert.equal(swPage.nav?.order, 55);
  assert.equal(swPage.nav?.icon, 'mic');

  const editPage = TA.registry.pages().find((p) => p.id === 'sw-writing-edit');
  assert.ok(editPage, "phải đăng ký page id 'sw-writing-edit'");
  assert.equal(editPage.path, '/sw/writing/:id/edit');
  assert.equal(typeof editPage.render, 'function');
  assert.equal(typeof editPage.mount, 'function');
});

// ============================================================================
// 2. TA.swLibrary — các hàm thuần
// ============================================================================

test('swLibrary.filterExams: lọc theo loại, tìm bỏ dấu tiếng Việt, không mutate mảng gốc', () => {
  const { TA } = loadSwVm();
  const { filterExams } = TA.swLibrary;

  const exams = [
    { id: 'pack:mau-01', kind: 'pack', title: 'Đề Speaking mẫu số 1' },
    { id: 'video:phong-hop/clip.mp4', kind: 'video', title: 'Video đề Phòng họp công ty' },
    { id: 'writing:thuong-mai', kind: 'writing', title: 'Đề Writing Thương mại Quốc tế' },
  ];
  const snapshot = JSON.stringify(exams);

  deepEq(filterExams(exams, { kind: '' }).map((e) => e.id), [
    'pack:mau-01',
    'video:phong-hop/clip.mp4',
    'writing:thuong-mai',
  ]);
  deepEq(filterExams(exams, { kind: 'speaking' }).map((e) => e.id), [
    'pack:mau-01',
    'video:phong-hop/clip.mp4',
  ]);
  deepEq(filterExams(exams, { kind: 'pack' }).map((e) => e.id), ['pack:mau-01']);
  deepEq(filterExams(exams, { kind: 'video' }).map((e) => e.id), ['video:phong-hop/clip.mp4']);
  deepEq(filterExams(exams, { kind: 'writing' }).map((e) => e.id), ['writing:thuong-mai']);

  // Tìm bỏ dấu tiếng Việt trên tiêu đề và trên id
  deepEq(filterExams(exams, { kind: '', query: 'phong hop' }).map((e) => e.id), [
    'video:phong-hop/clip.mp4',
  ]);
  deepEq(filterExams(exams, { kind: '', query: 'THUONG MAI' }).map((e) => e.id), [
    'writing:thuong-mai',
  ]);
  deepEq(filterExams(exams, { kind: 'speaking', query: 'mau-01' }).map((e) => e.id), [
    'pack:mau-01',
  ]);
  deepEq(filterExams(exams, { kind: 'writing', query: 'phong hop' }), []);

  assert.equal(JSON.stringify(exams), snapshot, 'filterExams không được mutate mảng gốc');
});

test('swLibrary.examMeta: đủ 3 loại và các trạng thái ready, video thiếu mốc, đang tách, cần xem', () => {
  const { TA } = loadSwVm();
  const { examMeta } = TA.swLibrary;

  // 1. Pack sẵn sàng
  const packReady = examMeta({ id: 'pack:s1', kind: 'pack', ready: true, builtin: true });
  assert.equal(packReady.kindLabel, 'Speaking · Gói đề');
  assert.match(packReady.questionSummary, /11/);
  assert.equal(packReady.statusChip, 'chip--accent');
  assert.equal(packReady.needsMarks, false);
  assert.equal(packReady.isSplitting, false);

  // 2. Writing sẵn sàng & chưa đủ câu
  const wrReady = examMeta({ id: 'writing:w1', kind: 'writing', ready: true });
  assert.equal(wrReady.kindLabel, 'Writing');
  assert.match(wrReady.questionSummary, /8/);
  assert.equal(wrReady.statusChip, 'chip--accent');
  assert.equal(wrReady.needsMarks, false);
  assert.equal(wrReady.isSplitting, false);

  const wrIncomplete = examMeta({ id: 'writing:w2', kind: 'writing', ready: false });
  assert.equal(wrIncomplete.statusChip, 'chip--warn');
  assert.match(wrIncomplete.questionSummary, /8/);

  // 3. Video sẵn sàng
  const vidReady = examMeta({
    id: 'video:v1/v1.mp4',
    kind: 'video',
    ready: true,
    counts: { ok: 11, review: 0, missing: 0 },
  });
  assert.equal(vidReady.kindLabel, 'Speaking · Video');
  assert.equal(vidReady.statusChip, 'chip--accent');
  assert.equal(vidReady.needsMarks, false);
  assert.equal(vidReady.isSplitting, false);

  // 4. Video !ready → needsMarks
  const vidNoMarks = examMeta({
    id: 'video:v2/v2.mp4',
    kind: 'video',
    ready: false,
    counts: { ok: 0, review: 0, missing: 11 },
  });
  assert.equal(vidNoMarks.needsMarks, true);
  assert.equal(vidNoMarks.statusChip, 'chip--warn');

  // 5. Video đang tách đề (split.running / split.state === 'running')
  const vidSplitting = examMeta({
    id: 'video:v3/v3.mp4',
    kind: 'video',
    ready: true,
    split: { running: true, state: 'running', done: 3, total: 11 },
    counts: { ok: 3, review: 0, missing: 0 },
  });
  assert.equal(vidSplitting.isSplitting, true);
  assert.equal(vidSplitting.statusChip, 'chip--info');

  // 6. Video sẵn sàng nhưng có counts.review > 0
  const vidReview = examMeta({
    id: 'video:v4/v4.mp4',
    kind: 'video',
    ready: true,
    counts: { ok: 9, review: 2, missing: 0 },
  });
  assert.equal(vidReview.needsMarks, false);
  assert.equal(vidReview.isSplitting, false);
  assert.equal(vidReview.statusChip, 'chip--warn');
  assert.match(vidReview.statusLabel, /2/);
});

test('swLibrary.markVideoPrompt: chứa toeic-speaking, mark_video_exam và exam_id', () => {
  const { TA } = loadSwVm();
  const examId = 'video:de-so-1/de-so-1.mp4';
  const prompt = TA.swLibrary.markVideoPrompt(examId);
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt.includes('toeic-speaking'), 'phải nhắc MCP toeic-speaking');
  assert.ok(prompt.includes('mark_video_exam'), 'phải gọi prompt mark_video_exam');
  assert.ok(prompt.includes(examId), 'phải chứa exam_id');
});

test('swLibrary.mergeSplitResult: điền trường trống, không ghi đè chữ/ảnh đã có, không mutate đầu vào', () => {
  const { TA } = loadSwVm();
  const { mergeSplitResult } = TA.swLibrary;

  const timingData = {
    title: 'Đề video 1',
    video: 'de1.mp4',
    items: [
      { q: 1, task: 'read_aloud', play: [[0, 5]], text: { reference_text: 'Chữ đã có sẵn' } },
      { q: 2, task: 'read_aloud', play: [[6, 10]], text: { reference_text: '' } },
      { q: 3, task: 'describe_picture', play: [[11, 15]], image: 'anh-cu.png', text: {} },
      { q: 4, task: 'describe_picture', play: [[16, 20]], image: '', text: {} },
    ],
  };
  const jobItems = [
    { q: 1, text: { reference_text: 'Chữ tách mới không được ghi đè' } },
    { q: 2, text: { reference_text: 'Đoạn văn mới tách' } },
    { q: 3, image: 'anh-moi-khong-ghi-de.png' },
    { q: 4, image: 'q4.png', text: { reference_text: 'Mô tả tranh câu 4' } },
  ];

  const timingSnap = JSON.stringify(timingData);
  const jobSnap = JSON.stringify(jobItems);

  const res = mergeSplitResult(timingData, jobItems);
  assert.equal(JSON.stringify(timingData), timingSnap, 'không được mutate timingData');
  assert.equal(JSON.stringify(jobItems), jobSnap, 'không được mutate jobItems');

  assert.equal(res.data.items[0].text.reference_text, 'Chữ đã có sẵn', 'không ghi đè chữ đã có');
  assert.equal(res.data.items[1].text.reference_text, 'Đoạn văn mới tách', 'điền chữ còn trống');
  assert.equal(res.data.items[2].image, 'anh-cu.png', 'không ghi đè ảnh đã có');
  assert.equal(res.data.items[3].image, 'q4.png', 'điền ảnh còn trống');
  assert.equal(res.data.items[3].text.reference_text, 'Mô tả tranh câu 4', 'điền text mới còn trống');
  assert.ok(typeof res.filled === 'number' && res.filled > 0, 'filled phải > 0 khi có trường được điền');

  // Chạy lại với dữ liệu đã đầy đủ: không điền thêm
  const res2 = mergeSplitResult(res.data, jobItems);
  assert.equal(res2.filled, 0);
});

test('swLibrary.validateVideoFile: nhận .mp4/.webm/.mkv, chặn 0 byte, sai đuôi, vượt maxUploadMb', () => {
  const { TA } = loadSwVm();
  const { validateVideoFile } = TA.swLibrary;

  for (const name of ['de1.mp4', 'clip.webm', 'bai-thi.mkv', 'TEST.MP4']) {
    const r = validateVideoFile({ name, size: 1024 * 1024 }, 500);
    assert.equal(r.ok, true, `phải chấp nhận ${name}`);
  }

  // 0 byte
  const zero = validateVideoFile({ name: 'empty.mp4', size: 0 }, 500);
  assert.equal(zero.ok, false);
  assert.ok(zero.error && zero.error.length > 0);

  // Sai đuôi
  const badExt = validateVideoFile({ name: 'notes.txt', size: 1024 }, 500);
  assert.equal(badExt.ok, false);
  assert.ok(badExt.error && badExt.error.length > 0);

  // Vượt maxUploadMb
  const tooBig = validateVideoFile({ name: 'big.mp4', size: 501 * 1024 * 1024 }, 500);
  assert.equal(tooBig.ok, false);
  assert.ok(tooBig.error && tooBig.error.length > 0);
});

test('swLibrary.filterWritingFiles: tách đúng .docx/.pdf/.png/.jpg/.webp và tệp sai', () => {
  const { TA } = loadSwVm();
  const { filterWritingFiles } = TA.swLibrary;

  const files = [
    { name: 'de-writing.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    { name: 'scan.pdf', type: 'application/pdf' },
    { name: 'tranh1.png', type: 'image/png' },
    { name: 'tranh2.jpg', type: 'image/jpeg' },
    { name: 'tranh3.webp', type: 'image/webp' },
    { name: 'video.mp4', type: 'video/mp4' },
    { name: 'ghi-chu.txt', type: 'text/plain' },
  ];

  const { accepted, rejected } = filterWritingFiles(files);
  deepEq(accepted.map((f) => f.name), [
    'de-writing.docx',
    'scan.pdf',
    'tranh1.png',
    'tranh2.jpg',
    'tranh3.webp',
  ]);
  deepEq(rejected.map((f) => f.name), ['video.mp4', 'ghi-chu.txt']);
});

test('swLibrary.uploadVideo: XHR đúng URL, X-Nhip, onProgress, onSent, dịch lỗi JSON và abort()', async () => {
  const { TA, xhrInstances } = loadSwVm({ hasServerMeta: true });
  const { uploadVideo } = TA.swLibrary;

  const getPromise = (h) => (h && typeof h.then === 'function' ? h : h.promise);

  // 1. Thành công kèm onProgress & onSent
  const progressEvents = [];
  let sentCount = 0;
  const file = { name: 'de 01.webm', size: 1000 };
  const h1 = uploadVideo(file, {
    onProgress: (loaded, total) => progressEvents.push([loaded, total]),
    onSent: () => { sentCount += 1; },
  });
  const xhr1 = xhrInstances[0];
  assert.ok(xhr1, 'phải khởi tạo XMLHttpRequest');
  assert.equal(xhr1.method, 'POST');
  const u1 = new URL(xhr1.url, 'http://localhost');
  assert.equal(u1.pathname, '/api/sw/videos/upload');
  assert.equal(u1.searchParams.get('filename'), 'de 01.webm');
  assert.equal(getHeader(xhr1.headers, 'X-Nhip'), '1');
  assert.equal(getHeader(xhr1.headers, 'Content-Type'), 'application/octet-stream');

  xhr1._progress(400, 1000);
  xhr1._progress(1000, 1000);
  xhr1._sent();
  xhr1._respond(200, { exam_id: 'video:de-01/de-01.webm', title: 'Đề 01' });

  const res1 = await getPromise(h1);
  deepEq(res1, { exam_id: 'video:de-01/de-01.webm', title: 'Đề 01' });
  deepEq(progressEvents, [[400, 1000], [1000, 1000]]);
  assert.equal(sentCount, 1);

  // 2. Dịch lỗi JSON từ bộ máy qua TA.sw.translateError
  const h2 = uploadVideo({ name: 'bad.mp4', size: 100 });
  const xhr2 = xhrInstances[1];
  xhr2._respond(413, { detail: 'Payload Too Large' });
  await assert.rejects(
    () => getPromise(h2),
    (err) => err && /quá lớn/i.test(err.userMessage || err.message),
  );

  // 3. abort() reject với err.aborted === true
  const h3 = uploadVideo({ name: 'cancel.mp4', size: 500 });
  assert.equal(typeof h3.abort, 'function', 'uploadVideo phải hỗ trợ abort()');
  const p3 = getPromise(h3);
  h3.abort();
  await assert.rejects(
    () => p3,
    (err) => err && err.aborted === true,
  );
});

// ============================================================================
// 3. TA.swWritingEdit — hàm thuần
// ============================================================================

test('swWritingEdit: missingFields (Q1–5, Q6–7, Q8), fillWritingPrompt và sourceImageUrl', () => {
  const { TA } = loadSwVm({ hasServerMeta: true });
  const { missingFields, fillWritingPrompt, sourceImageUrl } = TA.swWritingEdit;

  // Q1–5: write_sentence
  const m1 = missingFields({ q: 1, task: 'write_sentence', image: '', words: ['', ''] });
  assert.equal(m1.length, 3, 'Q1–5 thiếu tranh và 2 từ phải báo 3 lỗi');
  deepEq(
    missingFields({ q: 1, task: 'write_sentence', image: 'q1.png', words: ['woman', 'bicycle'] }),
    [],
  );

  // Q6–7: respond_email
  const m6 = missingFields({ q: 6, task: 'respond_email', email: { body: '' }, directions: '' });
  assert.equal(m6.length, 2, 'Q6–7 thiếu nội dung email và directions phải báo 2 lỗi');
  deepEq(
    missingFields({
      q: 6,
      task: 'respond_email',
      email: { subject: 'Sub', sent: 'May 1', body: 'Hello team' },
      directions: 'Ask two questions.',
    }),
    [],
  );

  // Q8: opinion_essay
  const m8 = missingFields({ q: 8, task: 'opinion_essay', question: '   ' });
  assert.equal(m8.length, 1, 'Q8 thiếu câu hỏi phải báo 1 lỗi');
  deepEq(
    missingFields({ q: 8, task: 'opinion_essay', question: 'Do you agree or disagree?' }),
    [],
  );

  // fillWritingPrompt
  const examId = 'writing:de-mau-01';
  const prompt = fillWritingPrompt(examId);
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt.includes('fill_writing_exam'), 'fillWritingPrompt phải chứa fill_writing_exam');
  assert.ok(prompt.includes(examId), 'fillWritingPrompt phải chứa examId');

  // sourceImageUrl
  const url = sourceImageUrl(examId, 'sources/img-01.png', 12345);
  assert.ok(url.startsWith('/api/sw/writing/source?'), `sourceImageUrl phải đi qua /api/sw/writing/source, nhận: ${url}`);
  const parsed = new URL(url, 'http://localhost');
  assert.equal(parsed.pathname, '/api/sw/writing/source');
  assert.equal(parsed.searchParams.get('id'), examId);
  assert.equal(parsed.searchParams.get('name'), 'sources/img-01.png');
  assert.equal(parsed.searchParams.get('t'), '12345');
});

// ============================================================================
// 4. Kiểm tra tĩnh Q6 — không có YouTube
// ============================================================================

test('tĩnh (Q6, đổi ở P6.1): chỉ thẻ đề video Speaking nhập link YouTube; trang sửa đề Writing thì không', () => {
  // Luật ngày 2026-12-08: người học tự dán link thì bộ máy được tải video đề Speaking (agent không tự tải).
  const lib = fs.readFileSync(path.join(ROOT, 'js/features/sw-library.js'), 'utf8');
  assert.match(lib, /\/videos\/import-youtube/);
  assert.doesNotMatch(lib, /cookie/i, 'không đọc dữ liệu đăng nhập trình duyệt');
  const edit = fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-edit.js'), 'utf8');
  assert.doesNotMatch(edit, /import-youtube/i);
  assert.doesNotMatch(edit, /youtube\.com/i);
});

// ============================================================================
// 5. Router guard + Ctrl+S (Mục #3) và Thùng rác nhiều mục / Tách đề tại chỗ (#6, #10)
// ============================================================================

function makeDomNode(dataset = {}) {
  return {
    innerHTML: '',
    textContent: '',
    value: '',
    hidden: false,
    disabled: false,
    style: {},
    dataset: { ...dataset },
    attributes: [],
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) {
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = String(v);
      }
    },
    getAttribute() { return null; },
    contains() { return true; },
    focus() {},
    select() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
}

test('router.guard & sw-writing-edit: chặn chuyển trang khi chưa lưu và cho rời sau Ctrl+S', async () => {
  const docListeners = new Map();
  const winListeners = new Map();
  let confirmCalls = 0;
  let confirmResult = false;
  let savedCount = 0;

  const titleInput = makeDomNode();
  const saveBtn = makeDomNode();
  const statusBox = makeDomNode();
  const tabsBox = makeDomNode();
  const panelBox = makeDomNode();
  const sourcesBox = makeDomNode();

  const pageEl = {
    ...makeDomNode(),
    addEventListener(type, fn) {
      if (!pageEl._ev) pageEl._ev = new Map();
      if (!pageEl._ev.has(type)) pageEl._ev.set(type, []);
      pageEl._ev.get(type).push(fn);
    },
    removeEventListener() {},
    querySelector(sel) {
      if (sel === '[data-we-title]') return titleInput;
      if (sel === '[data-we-save]') return saveBtn;
      if (sel === '[data-we-status]') return statusBox;
      if (sel === '[data-we-tabs]') return tabsBox;
      if (sel === '[data-we-panel]') return panelBox;
      if (sel === '[data-we-sources]') return sourcesBox;
      return null;
    },
    _trigger(type, targetSelector, targetEl) {
      for (const fn of (pageEl._ev && pageEl._ev.get(type)) || []) {
        fn({ target: { closest: (s) => (s === targetSelector ? targetEl : null) } });
      }
    },
  };

  const rootEl = {
    innerHTML: '',
    get firstElementChild() { return pageEl; },
    addEventListener(type, fn) { pageEl.addEventListener(type, fn); },
    removeEventListener() {},
    contains() { return true; },
    querySelector: (s) => pageEl.querySelector(s),
    querySelectorAll: () => [],
  };

  const ctx = vm.createContext({
    window: {
      addEventListener(type, fn) { winListeners.set(type, fn); },
      removeEventListener(type) { winListeners.delete(type); },
      scrollY: 0,
      scrollTo() {},
      TA_CONTENT: null,
    },
    document: {
      documentElement: {},
      title: '',
      activeElement: null,
      body: { classList: { toggle() {} } },
      querySelector: (sel) => (sel === 'meta[name="nhip-server"]' ? { content: '1' } : null),
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener(type, fn) {
        if (!docListeners.has(type)) docListeners.set(type, []);
        docListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = docListeners.get(type) || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
    },
    history: { replaceState() {} },
    location: { hash: '#/sw/writing/w1/edit' },
    console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, AbortController, ArrayBuffer, Uint8Array,
    localStorage: { getItem: () => null, setItem() {} },
    requestAnimationFrame: () => {},
  });
  ctx.window.document = ctx.document;
  ctx.window.location = ctx.location;
  for (const f of FEATURE_FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  }
  const TA = ctx.window.TA;
  TA.store = { get: () => ({ settings: {} }) };
  TA.ui = {
    toast() {},
    async confirm() { confirmCalls += 1; return confirmResult; },
  };
  TA.registry.page({ id: 'other', path: '/other', title: 'Other', render: () => 'ok' });
  TA.sw.api.get = async (p) => {
    if (p === '/writing/draft') {
      return {
        data: { title: 'Đề 1', items: [{ q: 8, task: 'opinion_essay', question: 'Test question?' }] },
        sources: { files: [], blocks: [] },
        errors: [],
      };
    }
    return {};
  };
  TA.sw.api.put = async (p) => {
    if (p === '/writing/draft') { savedCount += 1; return { ok: true, errors: [] }; }
    return {};
  };

  TA.router.start(rootEl);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(titleInput.value, 'Đề 1');

  // Đánh dấu có thay đổi chưa lưu
  pageEl._trigger('input', '[data-we-title]', titleInput);

  // Thử chuyển route khi chưa lưu & người dùng từ chối rời
  confirmResult = false;
  TA.router.navigate('/other');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(confirmCalls, 1);
  assert.equal(TA.router.current.path, '/sw/writing/w1/edit', 'phải giữ nguyên trang khi từ chối rời');
  assert.equal(TA.router.current.page.id, 'sw-writing-edit');

  // Nhấn Ctrl+S để lưu -> dirty về false
  let prevented = false;
  for (const fn of docListeners.get('keydown') || []) {
    fn({ ctrlKey: true, metaKey: false, altKey: false, key: 's', preventDefault() { prevented = true; } });
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(prevented, true);
  assert.equal(savedCount, 1);

  // Sau khi lưu thì chuyển trang không bị hỏi nữa
  TA.router.navigate('/other');
  assert.equal(confirmCalls, 1, 'không được hỏi xác nhận khi dirty đã sạch');
});

test('swLibrary: xoá nhiều đề giữ đủ nút khôi phục và tách đề cập nhật DOM tại chỗ', async () => {
  const { TA } = loadSwVm({ hasServerMeta: true });
  // P0-2 (2026-12-20): xoá đề nay hỏi xác nhận trước (TA.ui.confirm) — test stub confirm = đồng ý và đếm số lần hỏi
  let deleteConfirms = 0;
  TA.ui = { toast() {}, async confirm() { deleteConfirms += 1; return true; } };

  const restoredTokens = [];
  let exams = [
    { id: 'writing:a', kind: 'writing', title: 'Đề A', ready: true, renamable: true },
    { id: 'writing:b', kind: 'writing', title: 'Đề B', ready: true, renamable: true },
    { id: 'video:v1/clip.mp4', kind: 'video', title: 'Video V1', ready: true, renamable: true },
  ];
  let splitPolls = 0;

  TA.sw.api.get = async (p, opts) => {
    if (p === '/videos/capabilities') return { max_upload_mb: 500 };
    if (p === '/exams') return exams;
    if (p === '/exam/timing') return { data: { items: [{ q: 1, play: [1, 2] }] } };
    if (p.startsWith('/exam/split/')) {
      splitPolls += 1;
      if (splitPolls === 1) return { job_id: 'j1', state: 'running', done: 1, total: 2, step: 'Đang cắt ảnh' };
      return { job_id: 'j1', state: 'done', done: 2, total: 2, items: [{ q: 1, text: { prompt: 'Hello' } }] };
    }
    return {};
  };
  TA.sw.api.del = async (p, opts) => {
    const id = opts && opts.query && opts.query.id;
    exams = exams.filter((e) => e.id !== id);
    return { token: `tok-${id}` };
  };
  TA.sw.api.post = async (p, body) => {
    if (p === '/exam/restore') { restoredTokens.push(body.token); return { ok: true }; }
    if (p === '/exam/split') return { job_id: 'j1', state: 'running', done: 0, total: 2, step: 'Đang tách' };
    return {};
  };
  TA.sw.api.put = async () => ({ saved: true });

  const trashBanner = makeDomNode();
  const listSlot = makeDomNode();
  const countEl = makeDomNode();
  const splitBox = makeDomNode({ swSplitStatus: 'video:v1/clip.mp4' });
  const splitBtn = makeDomNode({ swSplit: 'video:v1/clip.mp4' });
  const siblingDetails = { id: 'sibling-sentinel' };
  let listRenderCalls = 0;

  const handlers = new Map();
  const root = {
    querySelector(sel) {
      if (sel === '[data-sw-trash-banner]') return trashBanner;
      if (sel === '[data-sw-list-slot]') { listRenderCalls += 1; return listSlot; }
      if (sel === '[data-sw-count]') return countEl;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-sw-split-status]') return [splitBox];
      if (sel === '[data-sw-split]') return [splitBtn];
      return [];
    },
    siblingDetails,
  };
  const ctx = {
    query: {},
    cleanup() {},
    on(event, selector, fn) { handlers.set(`${event}:${selector}`, fn); },
  };

  const libSec = TA.sw.sections().find((s) => s.id === 'library');
  libSec.mount(root, ctx);
  await new Promise((r) => setTimeout(r, 20));
  const rendersAfterInitialLoad = listRenderCalls;

  // 1. Xoá 2 đề liên tiếp -> cả 2 token khôi phục vẫn còn trong banner
  await handlers.get('click:[data-sw-delete]')({}, makeDomNode({ swDelete: 'writing:a' }));
  await handlers.get('click:[data-sw-delete]')({}, makeDomNode({ swDelete: 'writing:b' }));
  assert.equal(deleteConfirms, 2, 'P0-2: mỗi lần xoá đề phải hỏi xác nhận trước');
  assert.equal(trashBanner.hidden, false);
  assert.ok(String(trashBanner.innerHTML).includes('data-sw-restore="tok-writing:a"'));
  assert.ok(String(trashBanner.innerHTML).includes('data-sw-restore="tok-writing:b"'));

  // Khôi phục riêng đề A -> đề B vẫn còn trong banner
  await handlers.get('click:[data-sw-restore]')({}, makeDomNode({ swRestore: 'tok-writing:a' }));
  deepEq(restoredTokens, ['tok-writing:a']);
  assert.ok(!String(trashBanner.innerHTML).includes('data-sw-restore="tok-writing:a"'));
  assert.ok(String(trashBanner.innerHTML).includes('data-sw-restore="tok-writing:b"'));

  // 2. Tách đề: polling cập nhật splitBox tại chỗ mà KHÔNG gọi renderList thêm trong lúc chạy
  const beforeSplitListRenders = listRenderCalls;
  await handlers.get('click:[data-sw-split]')({}, splitBtn);
  assert.equal(splitBox.hidden, false);
  assert.ok(String(splitBox.innerHTML).includes('Đã tách đề'));
  // Chỉ tăng 1 lần duy nhất ở loadExams() sau khi xong, không vẽ lại mỗi nhịp poll!
  assert.equal(listRenderCalls - beforeSplitListRenders, 1, 'không được vẽ lại toàn danh sách khi polling tách đề');
  assert.equal(rendersAfterInitialLoad > 0, true);
});
