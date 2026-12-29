/**
 * Bộ kiểm thử hồi quy Chặng P3 (HLV ROI, Bức tranh 4 kỹ năng, Tổng kết tuần & Passive → Active):
 *   1. store.js (SCHEMA === 4, targetSpeaking/targetWriting mặc định 140, cleanSettings kẹp 0..200 bước 10);
 *   2. TA.sw.summarizeAttempts & TA.sw.fetchSummary (offline không gọi mạng, online tổng hợp Speaking + Writing);
 *   3. TA.stats.fourSkills (4 kỹ năng L/R/S/W khi online và fallback an toàn khi offline / file://);
 *   4. TA.stats.roiCoach (thứ tự ưu tiên chuẩn, sw-practice chỉ khi available, fallback, limit);
 *   5. TA.stats.weeklyDigest & TA.stats.formatWeeklyDigestText (cửa sổ 7 ngày, Markdown NFC ≤ 25 dòng);
 *   6. Passive → Active: TA.notes.activeTargets (ưu tiên & seed) + TA.activeVocab (localStorage, match, renderBar, renderReviewSummary);
 *   7. G7 MCP swInsights (tools/lib/db.mjs): đọc toeic.sqlite3 tạm & trả { available: false } khi thiếu tệp.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

let sqliteMod = null;
try { sqliteMod = await import('node:sqlite'); } catch { sqliteMod = null; }
const skipSqlite = sqliteMod ? false : `Node ${process.version} chưa có node:sqlite (cần Node ≥ 22.13)`;
const dbMod = sqliteMod ? await import('../lib/db.mjs') : null;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const clone = (v) => JSON.parse(JSON.stringify(v));
const deepEq = (actual, expected, msg) => assert.deepEqual(clone(actual), expected, msg);

const FILES = [
  'js/core/namespace.js',
  'js/core/utils.js',
  'js/core/html.js',
  'js/core/markdown.js',
  'js/core/icons.js',
  'js/core/events.js',
  'js/core/storage.js',
  'js/core/store.js',
  'js/core/registry.js',
  'js/core/router.js',
  'js/core/sw.js',
  'js/domain/toeic.js',
  'js/domain/srs.js',
  'js/domain/fsrs.js',
  'js/domain/sessions.js',
  'js/domain/vocab.js',
  'js/domain/exercises.js',
  'js/domain/dictations.js',
  'js/domain/notes.js',
  'js/domain/stats.js',
  'js/domain/sw.js',
  'js/features/shared/active-vocab.js',
];

function makeResponse({ status = 200, body = {}, headers = {} } = {}) {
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

function loadCtx({ hasServerMeta = false, fetchFn = null } = {}) {
  const storage = new Map();
  const fetchCalls = [];
  const fetchImpl = async (url, init = {}) => {
    fetchCalls.push({ url, init });
    if (fetchFn) return fetchFn(url, init);
    return makeResponse({ status: 200, body: {} });
  };
  const win = {
    location: {
      protocol: hasServerMeta ? 'http:' : 'file:',
      host: hasServerMeta ? '127.0.0.1:5180' : '',
      origin: hasServerMeta ? 'http://127.0.0.1:5180' : 'null',
      hash: '#/today',
    },
    document: {
      documentElement: {},
      body: null,
      querySelector(sel) {
        if (hasServerMeta && sel === 'meta[name="nhip-server"]') return { content: '1' };
        return null;
      },
      getElementById: () => null,
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
      setItem: (k, v) => storage.set(String(k), String(v)),
      removeItem: (k) => storage.delete(String(k)),
      clear: () => storage.clear(),
    },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    TA_CONTENT: null,
    fetch: fetchImpl,
    AbortController,
    URL,
    URLSearchParams,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RegExp,
    JSON,
    Intl,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};

  const ctx = vm.createContext(win);
  for (const rel of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return { TA: win.TA, win, ctx, fetchCalls, storage };
}

function makeState(TA, overrides = {}) {
  const s = TA.store.defaults();
  return Object.assign(s, overrides);
}

// ============================================================================
// 1. store.js: không tăng SCHEMA, targetSpeaking/targetWriting & cleanSettings
// ============================================================================

test('P3.1 store.js: giữ nguyên SCHEMA === 4, mặc định targetSpeaking/targetWriting = 140', () => {
  const { TA } = loadCtx();
  assert.equal(TA.store.SCHEMA, 4);
  const st = TA.store.defaultSettings();
  assert.equal(st.targetSpeaking, 140);
  assert.equal(st.targetWriting, 140);

  const d = TA.store.defaults();
  assert.equal(d.version, 4);
  assert.equal(d.settings.targetSpeaking, 140);
  assert.equal(d.settings.targetWriting, 140);
});

test('P3.1 store.js: cleanSettings qua migrate kẹp hợp lệ 0..200 và chuẩn hoá giá trị lạ', () => {
  const { TA } = loadCtx();
  const s1 = TA.store.migrate({
    version: 4,
    settings: {
      targetSpeaking: -30,
      targetWriting: 260,
    },
  });
  assert.equal(s1.settings.targetSpeaking, 0);
  assert.equal(s1.settings.targetWriting, 200);

  const s2 = TA.store.migrate({
    version: 4,
    settings: {
      targetSpeaking: 156,
      targetWriting: '124',
    },
  });
  assert.equal(s2.settings.targetSpeaking, 160);
  assert.equal(s2.settings.targetWriting, 120);

  const s3 = TA.store.migrate({
    version: 3,
    settings: {
      targetSpeaking: 'abc',
      targetWriting: null,
    },
  });
  assert.equal(s3.version, 4);
  assert.equal(s3.settings.targetSpeaking, 140);
  assert.equal(s3.settings.targetWriting, 140);
});

// ============================================================================
// 2. TA.sw.summarizeAttempts & TA.sw.fetchSummary
// ============================================================================

test('P3.2 TA.sw.fetchSummary: offline trả ngay { available: false, reason: "offline" } không gọi mạng', async () => {
  const { TA, fetchCalls } = loadCtx({ hasServerMeta: false });
  assert.equal(TA.sw.enabled, false);
  assert.equal(Boolean(TA.sw.api.enabled), false);
  const res = await TA.sw.fetchSummary({ days: 7, today: '2026-10-10' });
  deepEq(res, {
    available: false,
    reason: 'offline',
    speaking: null,
    writing: null,
    totalAttempts: 0,
    graded7d: 0,
    recent7dCount: 0,
    recentItems: [],
  });
  assert.equal(fetchCalls.length, 0);
});

test('P3.2 TA.sw.summarizeAttempts: gộp Speaking & Writing (graded + pending), tính đúng midpoint/rangeText/recent7d/graded7d/daysSinceLast', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10';
  const attempts = [
    // Speaking đã chấm trong 7 ngày (2026-10-08)
    {
      id: 'sp1',
      kind: 'speaking',
      examTitle: 'Speaking Test 02',
      status: 'graded',
      created_at: '2026-10-08T09:00:00',
      graded_at: '2026-10-08T10:00:00',
      summary: { score: { scaled_range: [140, 160], ets_levels: [6, 7], raw_total: 31, raw_max: 41 } },
    },
    // Speaking chờ chấm gần hơn (2026-10-09)
    {
      id: 'sp2',
      kind: 'speaking',
      examTitle: 'Speaking Test 03',
      status: 'pending_grade',
      created_at: '2026-10-09T11:00:00',
    },
    // Speaking cũ ngoài cửa sổ 7 ngày (2026-10-01)
    {
      id: 'sp0',
      kind: 'speaking',
      examTitle: 'Speaking Test 01',
      status: 'graded',
      created_at: '2026-10-01T08:00:00',
      graded_at: '2026-10-01T09:00:00',
      summary: { score: { scaled_range: [110, 130], raw_total: 24, raw_max: 41 } },
    },
    // Writing đã chấm trong 7 ngày (2026-10-06), dùng scaled_low/scaled_high
    {
      id: 'wr1',
      kind: 'writing',
      examTitle: 'Writing Test 01',
      status: 'graded',
      created_at: '2026-10-06T14:00:00',
      graded_at: '2026-10-06T15:00:00',
      scaled_low: 120,
      scaled_high: 140,
      raw_total: 18,
    },
    // Writing đang làm / chờ chấm (completed_at có, chưa graded) ngoài 7 ngày (2026-10-02)
    {
      id: 'wr0',
      kind: 'writing',
      examTitle: 'Writing Test 00',
      created_at: '2026-10-02T14:00:00',
      completed_at: '2026-10-02T15:00:00',
    },
  ];

  const sum = TA.sw.summarizeAttempts(attempts, { days: 7, today });
  assert.equal(sum.available, true);
  assert.equal(sum.totalAttempts, 5);
  assert.equal(sum.recent7dCount, 3);
  assert.equal(sum.graded7d, 2);

  assert.equal(sum.speaking.total, 3);
  assert.equal(sum.speaking.graded, 2);
  assert.equal(sum.speaking.pending, 1);
  assert.equal(sum.speaking.recent7d, 2);
  assert.equal(sum.speaking.daysSinceLast, 1); // 2026-10-09 -> 2026-10-10
  assert.equal(sum.speaking.latest.id, 'sp1');
  assert.equal(sum.speaking.latest.midpoint, 150);
  assert.equal(sum.speaking.latest.rangeText, '140–160');

  assert.equal(sum.writing.total, 2);
  assert.equal(sum.writing.graded, 1);
  assert.equal(sum.writing.pending, 1);
  assert.equal(sum.writing.recent7d, 1);
  assert.equal(sum.writing.daysSinceLast, 4); // 2026-10-06 -> 2026-10-10
  assert.equal(sum.writing.latest.id, 'wr1');
  assert.equal(sum.writing.latest.midpoint, 130);
  assert.equal(sum.writing.latest.rangeText, '120–140');
});

test('P3.2 TA.sw.fetchSummary: online tải từ /sessions, /writing/sessions và bổ sung chi tiết khi thiếu summary', async () => {
  const { TA, fetchCalls } = loadCtx({
    hasServerMeta: true,
    fetchFn: async (url) => {
      if (url === '/api/sw-status') {
        return makeResponse({ body: { state: 'ready', version: '0.1.0' } });
      }
      if (url === '/api/sw/sessions') {
        return makeResponse({
          body: [{ id: 'sp-a', test_id: 'T1', status: 'graded', created_at: '2026-10-09T10:00:00', graded_at: '2026-10-09T10:30:00' }],
        });
      }
      if (url === '/api/sw/writing/sessions') {
        return makeResponse({
          body: [{ id: 'wr-a', exam_title: 'W1', created_at: '2026-10-10T08:00:00', graded_at: '2026-10-10T08:40:00' }],
        });
      }
      if (url === '/api/sw/sessions/sp-a/grades') {
        return makeResponse({ body: { summary: { scaled_range: [150, 170], ets_levels: [6, 7] } } });
      }
      if (url === '/api/sw/writing/sessions/wr-a') {
        return makeResponse({ body: { summary: { scaled_range: [130, 150] } } });
      }
      return makeResponse({ status: 404, body: { detail: 'not found' } });
    },
  });

  const res = await TA.sw.fetchSummary({ days: 7, today: '2026-10-10' });
  assert.equal(res.available, true);
  assert.equal(res.speaking.latest.midpoint, 160);
  assert.equal(res.speaking.latest.rangeText, '150–170');
  assert.equal(res.writing.latest.midpoint, 140);
  assert.equal(res.writing.latest.rangeText, '130–150');
  assert.equal(fetchCalls.length, 5);
});

test('P3.2 TA.sw.fetchSummary: dừng êm khi /api/sw-status chưa ready (không gây 503 ở console)', async () => {
  const { TA, fetchCalls } = loadCtx({
    hasServerMeta: true,
    fetchFn: async (url) => {
      if (url === '/api/sw-status') {
        return makeResponse({ body: { state: 'stopped', message: 'Bộ máy chưa chạy' } });
      }
      throw new Error(`Không được gọi ${url} khi engine chưa ready`);
    },
  });

  const res = await TA.sw.fetchSummary({ days: 7, today: '2026-10-10' });
  assert.equal(res.available, false);
  assert.equal(res.reason, 'stopped');
  assert.deepEqual(fetchCalls.map((c) => c.url), ['/api/sw-status']);
});

// ============================================================================
// 3. TA.stats.fourSkills (G7)
// ============================================================================

test('P3.3 TA.stats.fourSkills: đủ 4 kỹ năng khi có mock L/R và swSummary.available === true', () => {
  const { TA } = loadCtx();
  const state = makeState(TA);
  state.settings.targetScore = 800;
  state.settings.targetSpeaking = 160;
  state.settings.targetWriting = 150;
  TA.exercises.add(state, {
    title: 'ETS Test 01',
    kind: 'mock',
    scope: 'full',
    date: '2026-10-05',
    status: 'done',
    doneAt: '2026-10-05',
    listening: 410,
    reading: 370,
  });

  const swSummary = {
    available: true,
    speaking: {
      total: 2, graded: 1, pending: 0, recent7d: 1, daysSinceLast: 2,
      latest: { id: 's1', midpoint: 150, rangeText: '140–160', levels: 'Cấp 6–7 ETS' },
    },
    writing: {
      total: 1, graded: 1, pending: 0, recent7d: 1, daysSinceLast: 3,
      latest: { id: 'w1', midpoint: 130, rangeText: '120–140', levels: '' },
    },
  };

  const out = TA.stats.fourSkills(state, { swSummary, today: '2026-10-10' });
  assert.equal(out.hasLR, true);
  assert.equal(out.hasSW, true);
  assert.equal(out.lrTotal, 780);
  assert.equal(out.swTotal, 280);
  assert.equal(out.skills.length, 4);

  const byId = Object.fromEntries(out.skills.map((x) => [x.id, x]));
  assert.equal(byId.listening.scaleMax, 495);
  assert.equal(byId.listening.score, 410);
  assert.equal(byId.listening.target, 400);
  assert.equal(byId.listening.available, true);

  assert.equal(byId.reading.scaleMax, 495);
  assert.equal(byId.reading.score, 370);
  assert.equal(byId.reading.target, 400);
  assert.equal(byId.reading.available, true);

  assert.equal(byId.speaking.scaleMax, 200);
  assert.equal(byId.speaking.score, 150);
  assert.equal(byId.speaking.target, 160);
  assert.equal(byId.speaking.available, true);

  assert.equal(byId.writing.scaleMax, 200);
  assert.equal(byId.writing.score, 130);
  assert.equal(byId.writing.target, 150);
  assert.equal(byId.writing.available, true);
});

test('P3.3 TA.stats.fourSkills: khi swSummary null hoặc available: false (file://), L/R vẫn hiện, S/W available: false không lỗi', () => {
  const { TA } = loadCtx();
  const state = makeState(TA);
  state.settings.targetScore = 750;
  // Chưa có mock, dùng fallback độ chính xác Part 1–4 & Part 5–7 trong 90 ngày
  TA.exercises.add(state, { title: 'P2', scope: '2', date: '2026-10-08', status: 'done', doneAt: '2026-10-08', correct: 20, total: 25 });
  TA.exercises.add(state, { title: 'P5', scope: '5', date: '2026-10-09', status: 'done', doneAt: '2026-10-09', correct: 15, total: 30 });

  for (const swSummary of [null, { available: false, reason: 'offline' }]) {
    const out = TA.stats.fourSkills(state, { swSummary, today: '2026-10-10' });
    assert.equal(out.hasLR, false);
    assert.equal(out.hasSW, false);
    assert.equal(out.lrTotal, null);
    assert.equal(out.swTotal, null);
    assert.equal(out.skills.length, 4);

    const byId = Object.fromEntries(out.skills.map((x) => [x.id, x]));
    assert.equal(byId.listening.available, true);
    assert.equal(byId.listening.pct, 80);
    assert.equal(byId.reading.available, true);
    assert.equal(byId.reading.pct, 50);

    assert.equal(byId.speaking.available, false);
    assert.equal(byId.speaking.score, null);
    assert.match(byId.speaking.detail, /biểu tượng Nhịp TOEIC/);

    assert.equal(byId.writing.available, false);
    assert.equal(byId.writing.score, null);
    assert.match(byId.writing.detail, /biểu tượng Nhịp TOEIC/);
  }
});

// ============================================================================
// 4. TA.stats.roiCoach
// ============================================================================

test('P3.4 TA.stats.roiCoach: đúng thứ tự ưu tiên, limit mặc định 2, đủ trường và sw-practice chỉ hiện khi available', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10';
  const state = makeState(TA);

  // 1. Mistake sẵn sàng chốt vững 2/2 ngày (drillStreak === 1 && drillLastAt < today) -> score 96
  TA.exercises.add(state, {
    title: 'Part 5 Drill',
    scope: '5',
    date: '2026-10-04',
    status: 'done',
    doneAt: '2026-10-04',
    correct: 4,
    total: 10,
    mistakes: [
      { id: 'm1', q: 'Q101', errorType: 'grammar', chosen: 'A', answer: 'B', fixed: false, drillStreak: 1, drillLastAt: '2026-10-08', drillCount: 1 },
    ],
  });

  // 2. Thẻ FSRS đến hạn -> score 72..94 (5 thẻ -> score 77)
  for (let i = 0; i < 5; i++) {
    const c = TA.vocab.add(state, { word: `term${i}`, meaning: `nghĩa ${i}`, date: '2026-10-01' });
    c.srs.reps = 2;
    c.srs.last = '2026-10-05';
    c.srs.due = '2026-10-09';
    c.srs.interval = 4;
  }

  // 3. Bài tập quá hạn -> score 88
  TA.exercises.add(state, {
    title: 'BTVN Part 6',
    scope: '6',
    date: '2026-10-02',
    dueDate: '2026-10-07',
    status: 'todo',
  });

  // 4. Chép chính tả đến hạn -> score 76
  const d = TA.dictations.add(state, {
    title: 'Dict 1',
    segments: [{ i: 0, start: 0, end: 3, text: 'Please review the attached invoice.' }],
  });
  TA.dictations.setProgress(state, d.id, 0, { score: 0.5, at: '2026-10-08T10:00:00' });

  const swSummaryOnline = {
    available: true,
    speaking: { pending: 1, daysSinceLast: 1 },
    writing: { pending: 0, daysSinceLast: 6 },
  };

  // Mặc định limit = 2: đứng đầu phải là mistake-drill
  const top2 = TA.stats.roiCoach(state, { swSummary: swSummaryOnline, today });
  assert.equal(top2.length, 2);
  assert.equal(top2[0].id, 'mistake-drill');
  assert.equal(top2[1].id, 'overdue-ex');

  for (const item of top2) {
    for (const k of ['id', 'title', 'reason', 'minutes', 'score', 'href', 'cta']) {
      assert.ok(k in item && item[k] !== undefined && item[k] !== '', `thiếu trường ${k}`);
    }
  }

  // Với limit lớn hơn: đủ tất cả ứng viên theo điểm ROI giảm dần
  const allOn = TA.stats.roiCoach(state, { swSummary: swSummaryOnline, today, limit: 10 });
  const idsOn = allOn.map((x) => x.id);
  deepEq(idsOn, ['mistake-drill', 'overdue-ex', 'sw-practice', 'srs-due', 'dictation-due', 'weak-part']);

  // Khi swSummary null hoặc available: false -> không có sw-practice
  const allOff = TA.stats.roiCoach(state, { swSummary: { available: false }, today, limit: 10 });
  assert.ok(!allOff.some((x) => x.id === 'sw-practice'));
});

test('P3.4 TA.stats.roiCoach: fallback khi không còn việc tồn đọng (rỗng vocab vs có vocab)', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10';

  const emptyState = makeState(TA);
  const fbEmpty = TA.stats.roiCoach(emptyState, { today });
  assert.equal(fbEmpty.length, 1);
  assert.equal(fbEmpty[0].id, 'vocab-seed');

  const withVocab = makeState(TA);
  const c = TA.vocab.add(withVocab, { word: 'invoice', meaning: 'hoá đơn', date: '2026-10-01' });
  c.srs.reps = 3;
  c.srs.last = '2026-10-09';
  c.srs.due = '2026-10-20';
  c.srs.interval = 11;
  const fbJournal = TA.stats.roiCoach(withVocab, { today });
  assert.equal(fbJournal.length, 1);
  assert.equal(fbJournal[0].id, 'journal-write');
});

// ============================================================================
// 5. TA.stats.weeklyDigest & formatWeeklyDigestText
// ============================================================================

test('P3.5 TA.stats.weeklyDigest & formatWeeklyDigestText: tính đúng cửa sổ 7 ngày [today-6 .. today] và xuất Markdown NFC <= 25 dòng', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10'; // Cửa sổ 7 ngày: 2026-10-04 .. 2026-10-10
  const state = makeState(TA);

  // Hoạt động trong cửa sổ (ngày 04, 06, 08, 09) + ngoài cửa sổ (ngày 02)
  state.daily = {
    '2026-10-02': { rv: 40, ag: 5, nw: 5, sec: 600 }, // ngoài cửa sổ
    '2026-10-06': { rv: 10, ag: 1, nw: 2, sec: 300 }, // 5 phút
    '2026-10-08': { rv: 10, ag: 1, nw: 0, sec: 300 }, // 5 phút
  };

  // reviewLog: 6 lượt hợp lệ trong cửa sổ (p > 0, !r; dưới 5 thì chưa báo tỉ lệ): 4 nhớ (g > 1), 2 quên (g === 1) -> 66.7%
  // + 1 lượt học lại (r: true) bị bỏ qua, + 1 lượt ngoài cửa sổ bị bỏ qua
  const ts = (iso) => Date.parse(`${iso}T09:00:00`);
  state.reviewLog = [
    { t: ts('2026-10-02'), c: 'v1', g: 3, p: 2, r: false }, // ngoài cửa sổ
    { t: ts('2026-10-06'), c: 'v1', g: 3, p: 2, r: false }, // nhớ
    { t: ts('2026-10-06'), c: 'v2', g: 1, p: 2, r: false }, // quên
    { t: ts('2026-10-08'), c: 'v2', g: 2, p: 1, r: true },  // relearn -> bỏ qua
    { t: ts('2026-10-09'), c: 'v3', g: 4, p: 3, r: false }, // nhớ
    { t: ts('2026-10-09') + 1, c: 'v1', g: 3, p: 3, r: false }, // nhớ
    { t: ts('2026-10-09') + 2, c: 'v2', g: 1, p: 3, r: false }, // quên
    { t: ts('2026-10-09') + 3, c: 'v4', g: 3, p: 3, r: false }, // nhớ
  ];

  // Từ mới: 2 trong cửa sổ (05, 09), 1 ngoài cửa sổ (01)
  TA.vocab.add(state, { word: 'alpha', meaning: 'một', date: '2026-10-01' });
  TA.vocab.add(state, { word: 'beta', meaning: 'hai', date: '2026-10-05' });
  TA.vocab.add(state, { word: 'gamma', meaning: 'ba', date: '2026-10-09' });

  // Bài tập trong 7 ngày: Part 2 (9/10 = 90%), Part 5 (5/10 = 50%), kèm lỗi mở & lỗi mastered7d
  TA.exercises.add(state, {
    title: 'Listening P2',
    scope: '2',
    date: '2026-10-05',
    status: 'done',
    doneAt: '2026-10-05',
    correct: 9,
    total: 10,
    mistakes: [
      { id: 'm_done7d', q: 'Q7', errorType: 'nghe_nham', fixed: true, drillStreak: 2, drillLastAt: '2026-10-09' },
    ],
  });
  TA.exercises.add(state, {
    title: 'Reading P5',
    scope: '5',
    date: '2026-10-08',
    status: 'done',
    doneAt: '2026-10-08',
    correct: 5,
    total: 10,
    mistakes: [
      { id: 'm_g1', q: 'Q101', errorType: 'grammar', fixed: false, confident: true, drillStreak: 1, drillLastAt: '2026-10-07' },
      { id: 'm_g2', q: 'Q102', errorType: 'grammar', fixed: false },
      { id: 'm_v1', q: 'Q103', errorType: 'vocab', fixed: false },
    ],
  });

  // Buổi học xong trong cửa sổ -> +30 phút, active day 2026-10-04
  TA.sessions.create(state, { date: '2026-10-04', title: 'Buổi 1', status: 'done' });

  const swSummary = {
    available: true,
    graded7d: 1,
    recent7dCount: 2,
    speaking: {
      recent7d: 1, pending: 0, daysSinceLast: 0,
      latest: { id: 'sp1', rangeText: '140–160', midpoint: 150 },
    },
    writing: {
      recent7d: 1, pending: 1, daysSinceLast: 3,
      latest: null,
    },
    recentItems: [
      { id: 'sp1', kind: 'speaking', date: '2026-10-10', status: 'graded' }, // ngày active thứ 5 (10/10)
      { id: 'wr1', kind: 'writing', date: '2026-10-07', status: 'pending_grade' }, // ngày active thứ 6 (07/10)
    ],
  };

  const dg = TA.stats.weeklyDigest(state, { swSummary, today });
  assert.equal(dg.start, '2026-10-04');
  assert.equal(dg.end, '2026-10-10');
  // Ngày có hoạt động trong [04..10]: 04 (session), 05 (vocab/ex), 06 (daily), 07 (sw), 08 (daily/ex), 09 (vocab), 10 (sw) = 7
  assert.equal(dg.activeDays, 7);
  // Phút: 600s/60 (10) + 2 exercises*10 (20) + 1 session*30 (30) + 2 newWords*0.5 (1) = 61,
  // cộng Nói & Viết: bản tóm tắt giả này chỉ có số bài (không có recentMin) nên dùng số dự phòng 10 (Speaking) + 15 (Writing) = 86
  assert.equal(dg.totalMinutes, 86);
  assert.equal(dg.vocabReviews, 20);
  assert.equal(dg.vocabRetentionPct, 66.7);
  assert.equal(dg.newWords, 2);
  assert.equal(dg.exercisesDone, 2);
  assert.equal(dg.sessionsDone, 1);

  assert.equal(dg.strongestPart.part, 2);
  assert.equal(dg.strongestPart.pct, 90);
  assert.equal(dg.weakestPart.part, 5);
  assert.equal(dg.weakestPart.pct, 50);

  assert.equal(dg.mistakes.mastered7d, 1);
  assert.equal(dg.mistakes.openTotal, 3);
  assert.equal(dg.mistakes.confidentOpen, 1);
  assert.equal(dg.mistakes.topErrorTypes[0].type, 'grammar');
  assert.equal(dg.mistakes.topErrorTypes[0].count, 2);

  assert.equal(dg.sw.available, true);
  assert.equal(dg.sw.speakingCount, 1);
  assert.equal(dg.sw.writingCount, 1);
  assert.equal(dg.sw.gradedCount, 1);
  assert.ok(Array.isArray(dg.roiNext) && dg.roiNext.length >= 1);

  const md = TA.stats.formatWeeklyDigestText(dg);
  assert.equal(md, md.normalize('NFC'));
  const lines = md.split('\n');
  assert.ok(lines.length <= 25, `Markdown quá dài: ${lines.length} dòng`);
  assert.match(md, /04\/10/);
  assert.match(md, /10\/10/);
  assert.match(md, /86 phút \(ước tính\)/);
  assert.match(md, /Part 5/);
  assert.match(md, /Ngữ pháp/);
  assert.match(md, /Nên làm tuần tới/);
  assert.ok(md.includes(dg.roiNext[0].title));
});

// ============================================================================
// 6. Passive -> Active (TA.notes.activeTargets & TA.activeVocab)
// ============================================================================

test('P3.6 TA.notes.activeTargets: ưu tiên thẻ đang học / stability trung bình / lapses > 0 và xoay theo seed', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10';
  const state = makeState(TA);

  // Thẻ đã vững hoàn toàn (tier 2)
  const mature = TA.vocab.add(state, { word: 'matureword', meaning: 'từ đã vững', date: '2026-08-01' });
  mature.srs = { reps: 10, last: '2026-10-01', due: '2026-12-01', interval: 60, stability: 55, lapses: 0 };

  // Thẻ mới chưa học (tier 1)
  TA.vocab.add(state, { word: 'newword', meaning: 'từ mới', date: '2026-10-09' });

  // 6 thẻ tier 0 (đang học / stability 1..30 / lapses > 0)
  const tier0Words = ['allocate', 'budget', 'comply', 'delegate', 'expedite', 'facilitate'];
  tier0Words.forEach((w, idx) => {
    const c = TA.vocab.add(state, { word: w, meaning: `nghĩa ${w}`, date: `2026-10-0${idx + 1}` });
    c.srs = {
      reps: 3,
      last: '2026-10-07',
      due: '2026-10-11',
      interval: 5,
      stability: 8,
      lapses: idx === 0 ? 3 : (idx === 1 ? 2 : 0),
    };
  });

  // Thẻ bị đình chỉ -> phải bị bỏ qua
  const susp = TA.vocab.add(state, { word: 'suspendedword', meaning: 'tạm dừng', date: '2026-10-10' });
  susp.suspended = true;

  const t0 = TA.notes.activeTargets(state, { today, limit: 3, seed: 0 });
  assert.equal(t0.length, 3);
  assert.ok(t0.every((x) => x.tier === 0));
  assert.equal(t0[0].word, 'allocate'); // lapses = 3 lên đầu
  assert.equal(t0[1].word, 'budget');   // lapses = 2 kế tiếp

  const t1 = TA.notes.activeTargets(state, { today, limit: 3, seed: 1 });
  assert.equal(t1.length, 3);
  assert.notDeepEqual(
    t1.map((x) => x.word),
    t0.map((x) => x.word),
    'tăng seed phải xoay sang nhóm từ khác'
  );
  assert.ok(!t1.some((x) => x.word === 'suspendedword'));
});

test('P3.6 TA.activeVocab: lưu/đọc localStorage theo sessionId, match chia đuôi và render HTML sạch', () => {
  const { TA } = loadCtx();
  const sampleWords = [
    { word: 'reimburse', meaning: 'hoàn tiền', pos: 'v' },
    { word: 'submit', meaning: 'nộp', pos: 'v' },
    { word: 'apply', meaning: 'nộp đơn', pos: 'v' },
    { word: 'plan', meaning: 'kế hoạch', pos: 'n' },
  ];

  // Lưu và đọc lại theo kind + sessionId
  assert.equal(TA.activeVocab.saveForSession('writing', 'wr-99', sampleWords), true);
  const loaded = TA.activeVocab.loadForSession('writing', 'wr-99');
  deepEq(loaded, sampleWords);
  deepEq(TA.activeVocab.loadForSession('speaking', 'wr-99'), []);

  // Kiểm tra match chia đuôi cơ bản (reimburse -> reimbursed, submit -> submits, apply -> applied; plan không dính planets)
  const matched = TA.activeVocab.match(
    'We reimbursed the travel fee, submits the form on time, and applied yesterday for planets.',
    loaded
  );
  deepEq(matched, ['reimburse', 'submit', 'apply']);

  // renderBar & renderReviewSummary sinh HTML sạch không lỗi
  const barHtml = String(TA.activeVocab.renderBar(loaded, {
    used: ['reimburse'],
    collapsed: false,
    canShuffle: true,
    note: 'Thử dùng 2–3 từ.',
  }));
  assert.match(barHtml, /sw-targets/);
  assert.match(barHtml, /data-sw-target-word="reimburse"/);
  assert.match(barHtml, /is-used/);
  assert.match(barHtml, /1\/4/);
  assert.match(barHtml, /Đổi từ/);

  const reviewHtml = String(TA.activeVocab.renderReviewSummary(
    loaded,
    'The manager reimbursed the expense and applied the new rule.'
  ));
  assert.match(reviewHtml, /sw-targets-review/);
  assert.match(reviewHtml, /Từ đang học đã dùng/);
  assert.match(reviewHtml, /2\/4/);
  assert.match(reviewHtml, /reimburse/);
  assert.match(reviewHtml, /apply/);
});

// ============================================================================
// 7. G7 MCP swInsights (tools/lib/db.mjs)
// ============================================================================

test('P3.7 swInsights (tools/lib/db.mjs): đọc toeic.sqlite3 tạm & trả { available: false } khi không tồn tại', { skip: skipSqlite }, () => {
  const missingPath = path.join(os.tmpdir(), `nhip-missing-sw-${Date.now()}`, 'toeic.sqlite3');
  deepEq(dbMod.swInsights(missingPath, { today: '2026-10-10' }), { available: false });

  const tmpDir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-sw-insights-'));
  const tmpDbPath = path.join(tmpDir, 'toeic.sqlite3');
  const { DatabaseSync } = sqliteMod;
  let db = null;
  try {
    db = new DatabaseSync(tmpDbPath);
    db.exec(`
      CREATE TABLE learners (id TEXT PRIMARY KEY, display_name TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        learner_id TEXT NOT NULL,
        test_id TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE session_summaries (
        session_id TEXT PRIMARY KEY,
        summary_json TEXT NOT NULL,
        raw_total INTEGER NOT NULL,
        scaled_low INTEGER NOT NULL,
        scaled_high INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE writing_sessions (
        id TEXT PRIMARY KEY,
        learner_id TEXT NOT NULL,
        exam_id TEXT NOT NULL,
        test_id TEXT NOT NULL,
        exam_title TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        graded_at TEXT
      );
      CREATE TABLE writing_summaries (
        session_id TEXT PRIMARY KEY,
        summary_json TEXT NOT NULL,
        raw_total INTEGER NOT NULL,
        scaled_low INTEGER NOT NULL,
        scaled_high INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    db.prepare('INSERT INTO learners (id, display_name, created_at) VALUES (?, ?, ?)').run('l1', 'Lan', '2026-10-01T00:00:00');
    db.prepare('INSERT INTO sessions (id, learner_id, test_id, mode, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      'sp1', 'l1', 'ETS-S1', 'pack', 'graded', '2026-10-08T09:00:00', '2026-10-08T09:30:00'
    );
    db.prepare('INSERT INTO sessions (id, learner_id, test_id, mode, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      'sp2', 'l1', 'ETS-S2', 'pack', 'analyzed', '2026-10-01T09:00:00', '2026-10-01T09:20:00'
    );
    db.prepare('INSERT INTO session_summaries (session_id, summary_json, raw_total, scaled_low, scaled_high, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'sp1', '{}', 30, 140, 160, '2026-10-08T09:35:00'
    );

    db.prepare('INSERT INTO writing_sessions (id, learner_id, exam_id, test_id, exam_title, created_at, updated_at, completed_at, graded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'wr1', 'l1', 'ex-w1', 'ETS-W1', 'Writing Set 01', '2026-10-09T10:00:00', '2026-10-09T10:40:00', '2026-10-09T10:40:00', '2026-10-09T11:00:00'
    );
    db.prepare('INSERT INTO writing_summaries (session_id, summary_json, raw_total, scaled_low, scaled_high, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
      'wr1', '{}', 20, 130, 150, '2026-10-09T11:00:00'
    );

    db.close();
    db = null;

    const ins = dbMod.swInsights(tmpDbPath, { today: '2026-10-10' });
    assert.equal(ins.available, true);
    assert.equal(ins.speaking.total, 2);
    assert.equal(ins.speaking.graded, 1);
    assert.equal(ins.speaking.recent7d, 1); // sp1 (10-08) trong 7d, sp2 (10-01) ngoài 7d
    deepEq(ins.speaking.latest, {
      id: 'sp1',
      examTitle: 'ETS-S1',
      raw_total: 30,
      scaled_low: 140,
      scaled_high: 160,
      created_at: '2026-10-08T09:35:00',
    });

    assert.equal(ins.writing.total, 1);
    assert.equal(ins.writing.graded, 1);
    assert.equal(ins.writing.recent7d, 1);
    deepEq(ins.writing.latest, {
      id: 'wr1',
      examTitle: 'Writing Set 01',
      raw_total: 20,
      scaled_low: 130,
      scaled_high: 150,
      created_at: '2026-10-09T11:00:00',
    });
  } finally {
    if (db) { try { db.close(); } catch { /* đã đóng */ } }
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
