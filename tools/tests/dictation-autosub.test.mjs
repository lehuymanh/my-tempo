/**
 * Test đỏ (Nhịp 1) — Hợp đồng 1 (Frontend): Chép chính tả tự lấy phụ đề ở #/dictation/new.
 * Kiểm tra:
 *   - Hook mockable trên TA.dictationNew.deps: fetchYoutubeSubtitles, extractSubtitles, installYoutube.
 *   - Chế độ server + YouTube URL: tự nạp phụ đề mặc định, tự điền title + duration, phân tích qua TA.subtitles,
 *     cho phép đổi nhanh track Anh-Mỹ / Anh-Anh / Phụ đề tự động, và nút cài 1 chạm khi HTTP 503.
 *   - Chế độ server + video cục bộ: nút "Tự tách phụ đề từ video (offline)" gọi deps.extractSubtitles.
 *   - Fallback dán/tải tệp phụ đề thu gọn trong <details> và hoạt động tốt trên file://.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const CORE = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js',
  'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js',
  'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/ui.js',
];
const DOMAIN = [
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js',
  'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
  'js/domain/exam.js', 'js/domain/dictation-engine.js', 'js/domain/dict.js',
  'js/domain/subtitles.js',
];
const FEATURES = [
  'js/features/shared/views.js',
  'js/features/dictation-new.js',
];

const SAMPLE_VTT = `WEBVTT

00:00:01.000 --> 00:00:04.000
Welcome to the quarterly planning meeting.

00:00:04.500 --> 00:00:08.000
Please open the sales report on page three.
`;

function loadDictationNew({ server = true } = {}) {
  let lastRender = '';
  const listeners = [];
  const doc = {
    createElement: () => ({
      style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {},
      removeAttribute() {}, load() {}, canPlayType: () => 'probably', appendChild() {},
    }),
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    body: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    addEventListener() {},
    removeEventListener() {},
    TA_CONTENT: null,
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, AbortController,
    TextEncoder, TextDecoder, Uint8Array, ArrayBuffer,
    Blob: class { constructor(parts = [], opts = {}) { this.parts = parts; this.type = opts.type || ''; } },
    FormData: class { constructor() { this.entries = []; } append(k, v) { this.entries.push([k, v]); } },
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/dictation/new', protocol: server ? 'http:' : 'file:', pathname: '/' },
    fetch: async () => { throw new Error('unexpected real fetch'); },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = win.TA;
  const state = TA.store.defaults();
  TA.storage.mode = server ? 'server' : 'browser';
  TA.dictationNew.deps.server = () => server;
  TA.dictationNew.deps.probe = async () => ({ duration: 120, width: 1280, height: 720, canPlay: 'probably' });
  const pageDef = TA.registry.pages().find((p) => p.id === 'dictation-new');
  const rerender = () => {
    lastRender = String(pageDef.render({ state, query: {}, params: {} }));
    return lastRender;
  };
  const root = {
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(ev, fn) { listeners.push([ev, fn]); },
  };
  pageDef.mount(root, {
    state,
    query: {},
    params: {},
    rerender,
    cleanup() {},
    on() {},
  });
  rerender();
  return { TA, state, rerender, getHtml: () => lastRender, pageDef };
}

test('dictationNew.deps khai báo 3 hook mockable: fetchYoutubeSubtitles, extractSubtitles, installYoutube', () => {
  const { TA } = loadDictationNew({ server: true });
  const deps = TA.dictationNew.deps;
  assert.equal(typeof deps.fetchYoutubeSubtitles, 'function', 'Thiếu deps.fetchYoutubeSubtitles');
  assert.equal(typeof deps.extractSubtitles, 'function', 'Thiếu deps.extractSubtitles');
  assert.equal(typeof deps.installYoutube, 'function', 'Thiếu deps.installYoutube');
});

test('server + YouTube URL: tự nạp phụ đề mặc định, tự điền title/duration và phân tích câu', async () => {
  const { TA, rerender } = loadDictationNew({ server: true });
  const calls = [];
  TA.dictationNew.deps.fetchYoutubeSubtitles = async (payload) => {
    calls.push(payload);
    return {
      video_id: 'dQw4w9WgXcQ',
      title: 'Quarterly Business Talk',
      duration_s: 185,
      tracks: [
        { lang: 'en-US', kind: 'manual', label: 'English (US)', formats: ['json3', 'vtt'] },
        { lang: 'en-GB', kind: 'manual', label: 'English (UK)', formats: ['vtt'] },
        { lang: 'en', kind: 'auto', label: 'English (Auto)', formats: ['vtt'] },
      ],
      selected_track: { lang: 'en-US', kind: 'manual', label: 'English (US)' },
      format: 'vtt',
      content: SAMPLE_VTT,
    };
  };

  TA.dictationNew.reset();
  const ok = TA.dictationNew.setYoutube('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ok, true);
  // Chờ promise tự nạp phụ đề hoàn tất
  await new Promise((r) => setTimeout(r, 20));
  const w = TA.dictationNew.state();
  assert.equal(calls.length, 1, 'Phải tự gọi fetchYoutubeSubtitles khi dán link YouTube ở chế độ server');
  assert.equal(calls[0].url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(w.title, 'Quarterly Business Talk', 'Phải tự điền title từ kết quả phụ đề');
  assert.equal(w.media.duration, 185, 'Phải tự điền duration từ kết quả phụ đề');
  assert.ok(w.analysis && w.analysis.sets.length > 0, 'Phải phân tích phụ đề qua TA.subtitles.load');

  // Bước 2 hiện tuỳ chọn đổi nhanh track Anh-Mỹ / Anh-Anh / Phụ đề tự động
  TA.dictationNew.go(2);
  const html2 = rerender();
  assert.match(html2, /Anh-Mỹ|English \(US\)|en-US/, 'Thiếu lựa chọn track Anh-Mỹ ở bước 2');
  assert.match(html2, /Anh-Anh|English \(UK\)|en-GB/, 'Thiếu lựa chọn track Anh-Anh ở bước 2');
  assert.match(html2, /tự động|Auto/i, 'Thiếu lựa chọn track phụ đề tự động ở bước 2');
});

test('server + YouTube 503 thiếu yt-dlp: hiện nút cài 1 chạm gọi installYoutube (POST /api/sw-youtube-setup)', async () => {
  const { TA, rerender } = loadDictationNew({ server: true });
  const src = read('js/features/dictation-new.js');
  assert.match(src, /\/api\/sw-youtube-setup/, 'dictation-new.js phải gọi /api/sw-youtube-setup khi cài 1 chạm');

  TA.dictationNew.deps.fetchYoutubeSubtitles = async () => {
    const err = new Error('Chưa cài yt-dlp trên máy này.');
    err.status = 503;
    throw err;
  };
  let installed = false;
  TA.dictationNew.deps.installYoutube = async () => {
    installed = true;
    return { ok: true };
  };

  TA.dictationNew.reset();
  TA.dictationNew.setYoutube('https://youtu.be/dQw4w9WgXcQ');
  await new Promise((r) => setTimeout(r, 20));
  const htmlOut = rerender();
  assert.match(htmlOut, /data-yt-sub-install|data-sub-install|Cài.*yt-dlp|Cài.*1 chạm/i, 'Khi 503 phải hiện nút cài 1 chạm');
  assert.equal(typeof TA.dictationNew.installYoutube, 'function', 'Thiếu action installYoutube trên TA.dictationNew');
  await TA.dictationNew.installYoutube();
  assert.equal(installed, true);
});

test('server + video cục bộ: bước 2 hiện nút tự tách phụ đề offline và nạp qua extractSubtitles', async () => {
  const { TA, rerender } = loadDictationNew({ server: true });
  let seenFile = null;
  TA.dictationNew.deps.extractSubtitles = async (file) => {
    seenFile = file;
    return {
      source: 'whisper',
      format: 'whisper-json',
      duration_s: 120,
      content: JSON.stringify({
        segments: [
          { start: 0.5, end: 3.5, text: 'Hello everyone and welcome back.', words: [] },
        ],
      }),
    };
  };

  TA.dictationNew.reset();
  const fakeFile = { name: 'meeting.mp4', size: 1024, type: 'video/mp4' };
  await TA.dictationNew.setMedia(fakeFile);
  TA.dictationNew.go(2);
  const html2 = rerender();
  assert.match(html2, /Tự tách phụ đề từ video/i, 'Thiếu nút "Tự tách phụ đề từ video (offline)"');
  assert.equal(typeof TA.dictationNew.extractSubtitles, 'function', 'Thiếu action extractSubtitles trên TA.dictationNew');
  await TA.dictationNew.extractSubtitles();
  assert.equal(seenFile, fakeFile);
  assert.ok(TA.dictationNew.state().analysis?.sets?.length > 0, 'Phải nạp Whisper JSON vào analysis');
});

test('fallback dán/tải tệp phụ đề nằm trong <details> và chạy tốt trên file://', async () => {
  const { TA, rerender } = loadDictationNew({ server: false });
  TA.dictationNew.reset();
  await TA.dictationNew.setMedia({ name: 'lesson.mp4', size: 1024, type: 'video/mp4' });
  TA.dictationNew.go(2);
  const html2 = rerender();
  assert.match(html2, /<details[^>]*>[\s\S]*?(?:data-sub-input|data-paste)/, 'Fallback dán/tải tệp phụ đề phải thu gọn trong <details>');
  const ok = TA.dictationNew.setSubtitleText('0:01\nWelcome to the class.\n0:04\nLet us begin.');
  assert.equal(ok, true, 'Dán lời thoại thủ công vẫn phải hoạt động trên file://');
});

test('nhãn chất lượng phụ đề YouTube (manual/auto + nút chuyển sang gốc) và tách lại bằng Whisper từ embedded', async () => {
  const { TA, state, rerender, pageDef } = loadDictationNew({ server: true });
  const handlers = [];
  const root = { querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  pageDef.mount(root, {
    state, query: {}, params: {}, rerender, cleanup() {},
    on(ev, sel, fn) { handlers.push({ ev, sel, fn }); },
  });

  // 1) Track thủ công: hiện data-yt-quality-badge="manual"
  const ytCalls = [];
  TA.dictationNew.deps.fetchYoutubeSubtitles = async (payload) => {
    ytCalls.push(payload);
    const pickManual = payload.kind === 'manual';
    return {
      video_id: 'dQw4w9WgXcQ',
      title: 'Quality Badge Talk',
      duration_s: 60,
      tracks: [
        { lang: 'en-US', kind: 'manual', label: 'English (US)', formats: ['vtt'] },
        { lang: 'en', kind: 'auto', label: 'English (Auto)', formats: ['vtt'] },
      ],
      selected_track: pickManual
        ? { lang: 'en-US', kind: 'manual', label: 'English (US)' }
        : { lang: 'en', kind: 'auto', label: 'English (Auto)' },
      format: 'vtt',
      content: SAMPLE_VTT,
    };
  };
  TA.dictationNew.reset();
  TA.dictationNew.setYoutube('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await new Promise((r) => setTimeout(r, 20));
  TA.dictationNew.go(2);
  let html2 = rerender();
  assert.match(html2, /data-yt-quality-badge="auto"/, 'Khi selected_track là auto phải hiện badge auto');
  assert.match(html2, /data-yt-use-manual/, 'Khi có sẵn track manual phải hiện nút chuyển sang phụ đề gốc');

  const useManualH = handlers.find((h) => h.ev === 'click' && h.sel === '[data-yt-use-manual]');
  assert.ok(useManualH, 'Phải có listener click [data-yt-use-manual]');
  useManualH.fn({ preventDefault() {} }, {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(ytCalls.at(-1).kind, 'manual');
  html2 = rerender();
  assert.match(html2, /data-yt-quality-badge="manual"/, 'Sau khi chuyển sang gốc phải hiện badge manual');

  // 2) Tệp cục bộ có extractSource === 'embedded': hiện nút data-sub-extract-whisper gọi mode: 'whisper'
  const extractCalls = [];
  TA.dictationNew.deps.extractSubtitles = async (_file, opts) => {
    extractCalls.push(opts);
    return {
      source: extractCalls.length === 1 ? 'embedded' : 'whisper',
      format: 'vtt',
      duration_s: 60,
      content: SAMPLE_VTT,
    };
  };
  TA.dictationNew.reset();
  await TA.dictationNew.setMedia({ name: 'clip.mp4', size: 1024, type: 'video/mp4' });
  TA.dictationNew.go(2);
  await TA.dictationNew.extractSubtitles();
  html2 = rerender();
  assert.match(html2, /data-sub-extract-whisper/, 'Nguồn embedded phải hiện nút tách lại bằng Whisper');

  const reExtractH = handlers.find((h) => h.ev === 'click' && h.sel === '[data-sub-extract-whisper]');
  assert.ok(reExtractH, 'Phải có listener click [data-sub-extract-whisper]');
  reExtractH.fn({ preventDefault() {} }, {});
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(extractCalls.length, 2);
  assert.equal(extractCalls[1].mode, 'whisper', 'Nút tách lại phải truyền mode: "whisper"');
});
