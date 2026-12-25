/**
 * Bài luyện lẻ và ngày học Nói & Viết (docs/ke-hoach.md, lỗi 16 và C5-01):
 *   1. Bài luyện lẻ (ít câu hơn đề đủ) không quy ra thang 0–200 và không đè điểm đề đủ gần nhất;
 *   2. Ngày có làm Nói & Viết (kể cả bài luyện lẻ) tính vào chuỗi ngày và số ngày có học,
 *      qua tham số swDays; không có swDays thì số liệu y như cũ;
 *   3. TA.sw.activityDays(): ngày học từ bản tóm tắt gần nhất, rỗng khi chưa có.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const clone = (v) => JSON.parse(JSON.stringify(v));

const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/sw.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js', 'js/domain/stats.js', 'js/domain/sw.js',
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


const TODAY = '2026-10-10';
const FULL = {
  id: 'full', kind: 'speaking', examTitle: 'Đề đủ', status: 'graded', item_count: 11, recorded_count: 11,
  created_at: '2026-10-01T09:00:00', graded_at: '2026-10-01T10:00:00',
  summary: { score: { scaled_range: [140, 160], ets_levels: [6, 7], raw_total: 31, raw_max: 41 } },
};
// Bài luyện 2 câu: bộ máy trả khoảng điểm rỗng (chỉ có điểm thô), mới hơn đề đủ.
const PRACTICE = {
  id: 'luyen', kind: 'speaking', examTitle: 'Luyện Q3 và Q11', status: 'graded', item_count: 2, recorded_count: 2,
  created_at: '2026-10-09T09:00:00', graded_at: '2026-10-09T10:00:00',
  summary: { score: { scaled_range: null, raw_total: 5, raw_max: 8 } },
};

// 1. Bài luyện lẻ ---------------------------------------------------------------------------

test('Bài luyện lẻ mới hơn không đè điểm đề đủ gần nhất', () => {
  const { TA } = loadCtx();
  const sum = TA.sw.summarizeAttempts([FULL, PRACTICE], { today: TODAY });
  assert.equal(sum.speaking.graded, 2);
  assert.equal(sum.speaking.latest.id, 'full');
  assert.equal(sum.speaking.latest.midpoint, 150);
  assert.equal(sum.speaking.latest.rangeText, '140–160');
});

test('Bài luyện lẻ đứng một mình: không có điểm 0–200', () => {
  const { TA } = loadCtx();
  const sum = TA.sw.summarizeAttempts([PRACTICE], { today: TODAY });
  assert.equal(sum.speaking.latest, null);
  assert.equal(sum.speaking.graded, 1);
  const sk = TA.stats.fourSkills(TA.store.defaults(), { swSummary: sum, today: TODAY });
  const sp = sk.skills.find((s) => s.id === 'speaking');
  assert.equal(sp.score, null);
  assert.match(sp.detail, /Chưa có đề đủ/);
  assert.equal(sk.hasSW, false);
});

test('extractScoreInfo: bài luyện lẻ chỉ có điểm thô, không quy đổi 0–200', () => {
  const { TA } = loadCtx();
  const info = TA.sw.extractScoreInfo(TA.sw.normalizeAttempt(PRACTICE, 'speaking'));
  assert.equal(info.midpoint, null);
  assert.equal(info.range, null);
  assert.equal(info.rangeText, '5/8 điểm thô');
  // Đề đủ chỉ có điểm thô thì vẫn quy đổi như trước
  const full = TA.sw.extractScoreInfo({ kind: 'speaking', practice: false, raw_total: 31, raw_max: 41 });
  assert.equal(full.midpoint, 150);
});

test('attemptsOverview: đường điểm theo thời gian bỏ bài luyện lẻ', () => {
  const { TA } = loadCtx();
  const attempts = [FULL, PRACTICE].map((a) => TA.sw.normalizeAttempt(a, 'speaking'));
  const scores = new Map([
    ['speaking:full', { scaled_range: [140, 160], raw_total: 31, raw_max: 41 }],
    ['speaking:luyen', { scaled_range: null, raw_total: 5, raw_max: 8 }],
  ]);
  const ov = TA.sw.attemptsOverview(attempts, new Map(), scores);
  assert.deepEqual(clone(ov.timeline.speaking.map((p) => p.mid)), [150]);
});

// 2. Ngày học Nói & Viết trong chuỗi ngày ------------------------------------------------------

test('Chuỗi ngày: có ngày Nói & Viết hôm qua và hôm nay thì chuỗi là 2 dù không ôn thẻ', () => {
  const { TA } = loadCtx();
  const s = TA.store.defaults();
  const yesterday = TA.util.addDays(TODAY, -1);
  assert.equal(TA.stats.streak(s, TODAY), 0);
  assert.equal(TA.stats.streak(s, TODAY, [yesterday, TODAY]), 2);
  assert.equal(TA.stats.streak(s, TODAY, [yesterday]), 1); // hôm nay chưa học vẫn giữ chuỗi
  assert.equal(TA.stats.streak(s, TODAY, [TA.util.addDays(TODAY, -3)]), 0);
  assert.equal(TA.stats.activeDays(s, 30, TODAY, [yesterday, TODAY, yesterday]), 2);
  assert.equal(clone(TA.stats.activityByDay(s, [TODAY]))[TODAY], 1);
});

test('Không có ngày Nói & Viết thì số liệu y như cũ', () => {
  const { TA } = loadCtx();
  const s = TA.store.defaults();
  TA.vocab.add(s, { word: 'run', meaning: 'chạy', date: TODAY });
  const base = clone(TA.stats.activityByDay(s));
  assert.deepEqual(clone(TA.stats.activityByDay(s, [])), base);
  assert.deepEqual(clone(TA.stats.activityByDay(s, null)), base);
  assert.equal(TA.stats.streak(s, TODAY, []), TA.stats.streak(s, TODAY));
  assert.equal(TA.stats.activeDays(s, 30, TODAY, undefined), TA.stats.activeDays(s, 30, TODAY));
  // Ngày sai định dạng bị bỏ qua
  assert.equal(TA.stats.streak(s, TODAY, ['hôm qua', 5, null]), TA.stats.streak(s, TODAY));
});

test('summarizeAttempts trả activityDays tới 120 ngày, bài luyện lẻ cũng tính; recentDays vẫn là 7 ngày', () => {
  const { TA } = loadCtx();
  const old = { ...FULL, id: 'old', created_at: '2026-08-20T09:00:00', graded_at: '2026-08-20T10:00:00' };
  const tooOld = { ...FULL, id: 'older', created_at: '2026-05-01T09:00:00' };
  const sum = TA.sw.summarizeAttempts([FULL, PRACTICE, old, tooOld], { today: TODAY });
  assert.deepEqual(clone(sum.activityDays).sort(), ['2026-08-20', '2026-10-01', '2026-10-09']);
  assert.deepEqual(clone(sum.recentDays).sort(), ['2026-10-09']);
});

test('TA.sw.activityDays: rỗng khi chưa có bản tóm tắt; có ngày sau khi tải được', async () => {
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('/api/sw-status')) return makeResponse({ body: { state: 'ready' } });
    if (u.includes('/writing/sessions')) return makeResponse({ body: [] });
    if (u.includes('/sessions')) return makeResponse({ body: [FULL, PRACTICE] });
    return makeResponse({ body: {} });
  };
  const { TA } = loadCtx({ hasServerMeta: true, fetchFn });
  assert.deepEqual(clone(TA.sw.activityDays()), []);
  const sum = await TA.sw.fetchSummary({ days: 7, today: TODAY });
  assert.equal(sum.available, true);
  assert.deepEqual(clone(TA.sw.activityDays()).sort(), ['2026-10-01', '2026-10-09']);
});

test('activityDays bỏ phiên vừa mở chưa ghi âm hay viết gì (recorded_count/answered_count = 0)', () => {
  const { TA } = loadCtx();
  const emptySp = { id: 'sp0', kind: 'speaking', item_count: 11, recorded_count: 0, status: 'created', created_at: '2026-10-10T08:00:00' };
  const emptyWr = { id: 'wr0', kind: 'writing', item_count: 8, answered_count: 0, created_at: '2026-10-09T08:00:00' };
  const sum = TA.sw.summarizeAttempts([emptySp, emptyWr, PRACTICE], { today: TODAY });
  assert.deepEqual(clone(sum.activityDays), ['2026-10-09']);
  const only = TA.sw.summarizeAttempts([emptySp, emptyWr], { today: TODAY });
  assert.deepEqual(clone(only.activityDays), []);
});

test('TA.sw.activityDays: lần vẽ đầu dùng ngày đã lưu lần trước, không tụt về rỗng', async () => {
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('/api/sw-status')) return makeResponse({ body: { state: 'ready' } });
    if (u.includes('/writing/sessions')) return makeResponse({ body: [] });
    if (u.includes('/sessions')) return makeResponse({ body: [FULL] });
    return makeResponse({ body: {} });
  };
  const first = loadCtx({ hasServerMeta: true, fetchFn });
  await first.TA.sw.fetchSummary({ days: 7, today: TODAY });
  assert.ok(first.storage.size > 0, 'phải lưu ngày học vào localStorage');
  // Tải lại trang: cùng localStorage, chưa gọi bộ máy.
  const second = loadCtx({ hasServerMeta: false });
  for (const [k, v] of first.storage) second.storage.set(k, v);
  assert.deepEqual(clone(second.TA.sw.activityDays()), ['2026-10-01']);
  // Hỏng dữ liệu đã lưu thì rỗng, không ném lỗi.
  const third = loadCtx();
  third.storage.set('nhip.sw.activityDays', '{không phải json');
  assert.deepEqual(clone(third.TA.sw.activityDays()), []);
});
