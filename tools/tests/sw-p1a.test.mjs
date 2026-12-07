/**
 * Bộ kiểm thử Chặng P1a (G5c + G5d) — Phòng luyện Speaking/Writing, Lịch sử,
 * Màn xem chấm điểm rubric, Chấm bài AI (Claude Code / MCP / API ẩn mặc định) & Cài đặt:
 *   - js/core/sw.js: keepalive + giữ nguyên lớp bảo mật (X-Nhip, same-origin, chặn header cấm);
 *   - js/domain/sw.js: countWords, writingSectionsFor, countdownPlan, parseQuestionsParam,
 *     formatTimer, formatDuration, highlightQuotes, normalizeAttempt, prompt chấm MCP;
 *   - js/features/sw-recorder.js: encodeWavBuffer/encodeWav (16 kHz mono 16-bit PCM),
 *     resampleTo16k, countCaptureGlitches, levelStats, speechLevelDbfs, micError;
 *   - Đăng ký trang & tab: sw-speaking-practice, sw-writing-practice (focus=true),
 *     sw-review, sw-writing-review, tab 'attempts' (order 20);
 *   - js/features/sw-attempts.js: mergeAttempts, filterAttempts, groupAttemptsByExam,
 *     examFilterOptions, attemptRoute;
 *   - js/features/sw-writing-practice.js: lưu/khôi phục/xoá nháp cục bộ + ctx.guard;
 *   - js/features/sw-grade.js + settings.js: API ẩn mặc định (Q7), bật/tắt lưu localStorage,
 *     giao diện cài đặt #noi-viet và #tro-ly;
 *   - Kiểm tra tĩnh bảo mật & Q4/Q6/Q7 trên toàn bộ tệp sw*.js và css/sw.css.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

function makeStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(String(k)) ? map.get(String(k)) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(String(k)); },
    clear() { map.clear(); },
    _map: map,
  };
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

const SW_ALL_FILES = [
  'js/core/namespace.js',
  'js/core/utils.js',
  'js/core/html.js',
  'js/core/icons.js',
  'js/core/events.js',
  'js/core/motion.js',
  'js/core/registry.js',
  'js/core/router.js',
  'js/core/sw.js',
  'js/domain/sw.js',
  'js/features/sw.js',
  'js/features/sw-recorder.js',
  'js/features/sw-grade.js',
  'js/features/sw-library.js',
  'js/features/sw-writing-edit.js',
  'js/features/sw-speaking-practice.js',
  'js/features/sw-writing-practice.js',
  'js/features/sw-attempts.js',
  'js/features/sw-review.js',
  'js/features/sw-writing-review.js',
];

function loadSwCtx({ hasServerMeta = true, fetchImpl = null, files = SW_ALL_FILES } = {}) {
  const fetchCalls = [];
  const storage = makeStorage();
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: makeDoc(hasServerMeta),
    localStorage: storage,
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    fetch: async (url, opts) => {
      fetchCalls.push({ url, opts });
      if (fetchImpl) return fetchImpl(url, opts);
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        text: async () => '{}',
      };
    },
    URL,
    URLSearchParams,
    Blob,
    DataView,
    ArrayBuffer,
    Float32Array,
    Int16Array,
    Uint8Array,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    Promise,
    Error,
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
  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return { TA: win.TA, win, storage, fetchCalls };
}

// ============================================================================
// 1. Core client: keepalive & ranh giới bảo mật header
// ============================================================================

test('core/sw.js: hỗ trợ keepalive và vẫn giữ X-Nhip, same-origin, chặn header cấm', async () => {
  const { TA, fetchCalls } = loadSwCtx();
  await TA.sw.api.put('/writing/sessions/w1/answers/1', { answer: 'Hello world', active_s: 12 }, {
    keepalive: true,
    headers: {
      'X-Engine-Key': 'should-be-stripped',
      Cookie: 'stolen=1',
      Origin: 'https://evil.example',
      Host: 'evil.example',
      'X-Custom': 'ok',
    },
  });
  assert.equal(fetchCalls.length, 1);
  const { url, opts } = fetchCalls[0];
  assert.equal(url, '/api/sw/writing/sessions/w1/answers/1');
  assert.equal(opts.method, 'PUT');
  assert.equal(opts.keepalive, true);
  assert.equal(opts.credentials, 'same-origin');
  assert.equal(opts.cache, 'no-store');
  assert.equal(opts.headers['X-Nhip'], '1');
  assert.equal(opts.headers['X-Custom'], 'ok');
  for (const banned of ['X-Engine-Key', 'x-engine-key', 'Cookie', 'cookie', 'Origin', 'origin', 'Host', 'host']) {
    assert.equal(opts.headers[banned], undefined, `Không được gửi header cấm ${banned}`);
  }
});

// ============================================================================
// 2. Domain helpers (js/domain/sw.js)
// ============================================================================

test('domain/sw.js: countWords, writingSectionsFor, countdownPlan, parseQuestionsParam', () => {
  const { TA } = loadSwCtx();
  const sw = TA.sw;

  assert.equal(sw.countWords(''), 0);
  assert.equal(sw.countWords('   \n\t  '), 0);
  assert.equal(sw.countWords('The woman is typing on a laptop.'), 7);
  assert.equal(sw.countWords('Line one\n\nLine two   three'), 5);

  // Full Writing 8 câu: 4 phần chuẩn ETS (8m, 10m, 10m, 30m)
  const fullSec = sw.writingSectionsFor([1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(fullSec.length, 4);
  deepEq(fullSec.map((s) => s.seconds), [480, 600, 600, 1800]);
  deepEq(fullSec[0].qs, [1, 2, 3, 4, 5]);

  // Luyện tập lẻ Q1, Q3 + Q8: Q1–5 tính tỉ lệ 96s/câu = 192s, Q8 giữ 1800s
  const subSec = sw.writingSectionsFor([1, 3, 8]);
  assert.equal(subSec.length, 2);
  deepEq(subSec[0].qs, [1, 3]);
  assert.equal(subSec[0].seconds, 192);
  deepEq(subSec[1].qs, [8]);
  assert.equal(subSec[1].seconds, 1800);

  // countdownPlan: cắt bớt khi đoạn video dài hơn targetS; bù topupS khi ngắn hơn
  deepEq(sw.countdownPlan([[10, 80]], 20, 45), { segment: 0, shownS: 45, topupS: 0, cutAt: 65 });
  deepEq(sw.countdownPlan([[10, 40]], 20, 45), { segment: 0, shownS: 20, topupS: 25, cutAt: null });
  assert.equal(sw.countdownPlan([[10, 40]], 50, 45), null);
  assert.equal(sw.countdownPlan([], 20, 45), null);

  // parseQuestionsParam
  const all11 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  assert.equal(sw.parseQuestionsParam('', all11), null);
  assert.equal(sw.parseQuestionsParam('1,2,3,4,5,6,7,8,9,10,11', all11), null);
  deepEq(sw.parseQuestionsParam('5, 1, 5, 99, abc, 3', all11), [1, 3, 5]);
  assert.equal(sw.parseQuestionsParam('99,0,-1', all11), null);
});

test('domain/sw.js: formatTimer, formatDuration, highlightQuotes (an toàn XSS), normalizeAttempt & prompt MCP', () => {
  const { TA } = loadSwCtx();
  const sw = TA.sw;

  assert.equal(sw.formatTimer(0), '00:00');
  assert.equal(sw.formatTimer(65), '01:05');
  assert.equal(sw.formatTimer(45.2), '00:46');
  assert.equal(sw.formatDuration(45), '45 giây');
  assert.equal(sw.formatDuration(120), '2 phút');
  assert.equal(sw.formatDuration(135), '2 phút 15 giây');

  // highlightQuotes tách an toàn, bỏ trùng vùng đè và giữ nguyên ký tự đặc biệt cho html`` thoát
  const parts = sw.highlightQuotes('He go to <script> yesterday and she go home.', [
    { quote: 'He go', problem: 'Sai chia động từ' },
    { quote: 'go to', problem: 'Đè lên vùng trước → phải bỏ qua' },
    { quote: 'SHE GO', problem: 'Không phân biệt hoa thường' },
  ]);
  assert.equal(parts.length, 4);
  assert.equal(parts[0].text, 'He go');
  assert.equal(parts[0].issue.problem, 'Sai chia động từ');
  assert.equal(parts[1].text, ' to <script> yesterday and ');
  assert.equal(parts[1].issue, null);
  assert.equal(parts[2].text, 'she go');
  assert.equal(parts[2].issue.problem, 'Không phân biệt hoa thường');
  assert.equal(parts[3].text, ' home.');
  assert.equal(parts[3].issue, null);

  // normalizeAttempt (khớp payload thật từ SessionStore.list & WritingStore.list)
  const sp = sw.normalizeAttempt({
    id: '20260410_100000_ab12',
    test_id: 'mock-001',
    exam_title: 'Đề nói 01',
    status: 'analyzed',
    recorded_count: 11,
    analyzed_count: 11,
    item_count: 11,
    completed_at: '2026-04-10T10:15:00Z',
  }, 'speaking');
  assert.equal(sp.kind, 'speaking');
  assert.equal(sp.practice, false);
  assert.equal(sp.statusInfo.id, 'pending_grade');

  const wr = sw.normalizeAttempt({
    id: '20260410_110000_cd34',
    exam_id: 'writing:writing-001',
    exam_title: 'Đề viết 01',
    answered_count: 3,
    item_count: 3,
    completed_at: '2026-04-10T11:20:00Z',
    graded_at: '2026-04-10T11:25:00Z',
  }, 'writing');
  assert.equal(wr.kind, 'writing');
  assert.equal(wr.practice, true);
  assert.equal(wr.statusInfo.id, 'graded');

  // Prompt MCP
  const pSp = sw.speakingGradePrompt('sess-sp-1');
  assert.match(pSp, /toeic-speaking/);
  assert.match(pSp, /sess-sp-1/);
  assert.match(pSp, /submit_session_summary/);

  const pWr = sw.writingGradePrompt('sess-wr-2');
  assert.match(pWr, /toeic-speaking/);
  assert.match(pWr, /sess-wr-2/);
  assert.match(pWr, /submit_writing_summary/);

  assert.match(sw.checkMcpPrompt(), /list_sessions/);
  assert.match(sw.checkMcpPrompt(), /list_writing_sessions/);
});

// ============================================================================
// 3. Recorder DSP & mã hoá WAV 16 kHz mono 16-bit PCM (js/features/sw-recorder.js)
// ============================================================================

test('sw-recorder.js: encodeWavBuffer tạo chuẩn RIFF/WAVE 16 kHz mono 16-bit PCM', () => {
  const { TA } = loadSwCtx();
  const rec = TA.swRecorder;
  assert.equal(rec.TARGET_RATE, 16000);

  const pcm = new Float32Array([0, 0.5, -0.5, 1.5, -1.5]);
  const buf = rec.encodeWavBuffer(pcm, 16000);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  const ascii = (o, n) => String.fromCharCode(...bytes.slice(o, o + n));

  assert.equal(buf.byteLength, 44 + pcm.length * 2);
  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(view.getUint32(4, true), 36 + pcm.length * 2);
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(12, 4), 'fmt ');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint32(28, true), 32000); // byteRate
  assert.equal(view.getUint16(32, true), 2); // blockAlign
  assert.equal(view.getUint16(34, true), 16); // bitsPerSample
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint32(40, true), pcm.length * 2);
  assert.equal(view.getInt16(44, true), 0);
  assert.equal(view.getInt16(50, true), 0x7fff); // clamped +1.5
  assert.equal(view.getInt16(52, true), -0x8000); // clamped -1.5

  const blob = rec.encodeWav(pcm, 16000);
  assert.equal(blob.type, 'audio/wav');
  assert.equal(blob.size, buf.byteLength);
});

test('sw-recorder.js: resampleTo16k, countCaptureGlitches, levelStats & micError', () => {
  const { TA } = loadSwCtx();
  const rec = TA.swRecorder;

  const same = new Float32Array([0.1, 0.2, 0.3]);
  assert.equal(rec.resampleTo16k(same, 16000), same);

  // 48 kHz -> 16 kHz giảm độ dài 3 lần
  const src48 = new Float32Array(480);
  for (let i = 0; i < src48.length; i++) src48[i] = Math.sin((2 * Math.PI * 440 * i) / 48000);
  const dst16 = rec.resampleTo16k(src48, 48000);
  assert.equal(dst16.length, 160);

  // Tín hiệu mượt không có glitch; tín hiệu rớt khung định kỳ mỗi 160 mẫu bị đếm glitch
  const smooth = new Float32Array(1600);
  for (let i = 0; i < smooth.length; i++) smooth[i] = 0.2 * Math.sin((2 * Math.PI * 220 * i) / 16000);
  assert.equal(rec.countCaptureGlitches(smooth), 0);
  const glitchy = new Float32Array(2560);
  for (let i = 0; i < glitchy.length; i++) glitchy[i] = 0.05 * Math.sin((2 * Math.PI * 220 * i) / 16000);
  for (let i = 40; i < glitchy.length - 1; i += 160) {
    glitchy[i] = 0.6;
    glitchy[i + 1] = -0.6;
  }
  assert.ok(rec.countCaptureGlitches(glitchy) >= 3);

  // levelStats & speechLevelDbfs (giọng nói có khoảng nghỉ để phân biệt nền tĩnh)
  const silent = new Float32Array(1600);
  const stSilent = rec.levelStats(silent);
  assert.equal(stSilent.peak, 0);
  assert.equal(stSilent.rmsDbfs, -120);
  assert.equal(rec.speechLevelDbfs(silent), null);

  const speech = new Float32Array(16000);
  for (let i = 4800; i < speech.length; i++) speech[i] = 0.25 * Math.sin((2 * Math.PI * 300 * i) / 16000);
  const dbfs = rec.speechLevelDbfs(speech);
  assert.ok(typeof dbfs === 'number' && dbfs > -25 && dbfs < -5, `speechLevelDbfs phải trong (-25, -5), nhận ${dbfs}`);

  const errDenied = rec.micError({ name: 'NotAllowedError' });
  assert.equal(errDenied.mic, true);
  assert.match(errDenied.message, /chặn mic/i);
  assert.match(rec.micError({ name: 'NotFoundError' }).message, /Không tìm thấy mic/i);
  assert.match(rec.micError({ name: 'NotReadableError' }).message, /đang dùng|khác/i);
});

// ============================================================================
// 4. Đăng ký route, tab & nút khởi chạy phòng luyện trên thư viện
// ============================================================================

test('đăng ký đủ 4 trang G5c/G5d, tab Bài đã làm và chế độ focus cho 2 phòng luyện', () => {
  const { TA } = loadSwCtx();
  const pages = TA.registry.pages();
  const byId = new Map(pages.map((p) => [p.id, p]));

  assert.ok(byId.has('sw-speaking-practice'));
  assert.equal(byId.get('sw-speaking-practice').path, '/sw/speaking/:id');
  assert.equal(byId.get('sw-speaking-practice').focus(), true);

  assert.ok(byId.has('sw-writing-practice'));
  assert.equal(byId.get('sw-writing-practice').path, '/sw/writing/:id/practice');
  assert.equal(byId.get('sw-writing-practice').focus(), true);

  assert.ok(byId.has('sw-review'));
  assert.equal(byId.get('sw-review').path, '/sw/review/:id');

  assert.ok(byId.has('sw-writing-review'));
  assert.equal(byId.get('sw-writing-review').path, '/sw/writing-review/:id');

  const sections = TA.sw.sections();
  deepEq(sections.map((s) => s.id), ['library', 'attempts']);
  assert.equal(sections.find((s) => s.id === 'attempts').order, 20);

  // Kiểm tra helper URL & nhãn của phòng luyện và màn xem lại
  assert.match(TA.swSpeakingPractice.mediaUrl('pack:mock-001', 'img/q3.png'), /^\/api\/sw\/exam\/media\?/);
  assert.match(TA.swSpeakingPractice.videoUrl('video:v1'), /^\/api\/sw\/exam\/video\?/);
  assert.ok(TA.swSpeakingPractice.directionsFor('read_aloud', [{ q: 1, prep_s: 45, resp_s: 45 }]).title.length > 0);
  assert.equal(TA.swReview.flagKey(1, { phone: 'θ', start: 1.234 }), '1|1.23|θ');
  assert.match(TA.swReview.audioUrl('s1', 3), /^\/api\/sw\/sessions\/s1\/audio\/3$/);
  assert.match(TA.swReview.audioUrl('s1', 3, true), /tail=true/);
  assert.equal(TA.swReview.speechLevelText(-18), 'vừa (-18 dBFS)');
  assert.equal(TA.swReview.speechLevelText(-38), 'nhỏ (-38 dBFS)');
  assert.equal(TA.swReview.speechLevelText(-5), 'to (-5 dBFS)');
  assert.match(TA.swWritingReview.writingMediaUrl('w1', 'img/q1.png'), /^\/api\/sw\/writing\/sessions\/w1\/media\//);
  assert.equal(TA.swWritingReview.MAX_WRITING_SCORE.write_sentence, 3);
  assert.equal(TA.swWritingReview.MAX_WRITING_SCORE.respond_email, 4);
  assert.equal(TA.swWritingReview.MAX_WRITING_SCORE.opinion_essay, 5);
});

// ============================================================================
// 5. Lịch sử bài làm (js/features/sw-attempts.js)
// ============================================================================

test('sw-attempts.js: mergeAttempts, filterAttempts, groupAttemptsByExam & attemptRoute', () => {
  const { TA } = loadSwCtx();
  const att = TA.swAttempts;

  const speaking = [
    {
      id: 'sp-1',
      test_id: 'mock-001',
      exam_title: 'Đề Nói 1',
      status: 'graded',
      recorded_count: 11,
      analyzed_count: 11,
      item_count: 11,
      created_at: '2026-04-10T09:00:00Z',
      completed_at: '2026-04-10T09:20:00Z',
    },
    {
      id: 'sp-2',
      test_id: 'mock-001',
      exam_title: 'Đề Nói 1',
      status: 'analyzed',
      recorded_count: 3,
      analyzed_count: 3,
      item_count: 3,
      created_at: '2026-04-11T08:00:00Z',
      completed_at: '2026-04-11T08:10:00Z',
    },
  ];
  const writing = [
    {
      id: 'wr-1',
      exam_id: 'writing:w-001',
      exam_title: 'Đề Viết 1',
      answered_count: 8,
      item_count: 8,
      created_at: '2026-04-12T14:00:00Z',
      completed_at: '2026-04-12T15:00:00Z',
      graded_at: null,
    },
  ];

  const merged = att.mergeAttempts(speaking, writing);
  deepEq(merged.map((a) => a.id), ['wr-1', 'sp-2', 'sp-1']);
  assert.equal(att.attemptRoute(merged[0]), '#/sw/writing-review/wr-1');
  assert.equal(att.attemptRoute(merged[1]), '#/sw/review/sp-2');

  // Lọc theo kỹ năng, trạng thái, đề và từ khoá
  deepEq(att.filterAttempts(merged, { kind: 'speaking' }).map((a) => a.id), ['sp-2', 'sp-1']);
  deepEq(att.filterAttempts(merged, { status: 'graded' }).map((a) => a.id), ['sp-1']);
  deepEq(att.filterAttempts(merged, { status: 'pending_grade' }).map((a) => a.id), ['wr-1', 'sp-2']);
  deepEq(att.filterAttempts(merged, { exam: 'writing:w-001' }).map((a) => a.id), ['wr-1']);
  deepEq(att.filterAttempts(merged, { query: 'nói 1' }).map((a) => a.id), ['sp-2', 'sp-1']);

  // Gom nhóm theo đề
  const byExam = att.groupAttemptsByExam(merged);
  assert.equal(byExam.length, 2);
  assert.equal(byExam.find((g) => g.label === 'Đề Nói 1').items.length, 2);

  // Tuỳ chọn lọc theo đề
  const opts = att.examFilterOptions(merged);
  assert.equal(opts.length, 2);
});

// ============================================================================
// 6. Lưu nháp cục bộ Writing (js/features/sw-writing-practice.js)
// ============================================================================

test('sw-writing-practice.js: lưu, khôi phục và xoá nháp Writing trong localStorage', () => {
  const { TA } = loadSwCtx();
  const wp = TA.swWritingPractice;

  assert.equal(wp.loadLocalDraft('writing:w-1'), null);
  wp.saveLocalDraft('writing:w-1', {
    1: { text: 'The man is reading a report.' },
    6: { text: 'Dear Manager,' },
  });

  const loaded = wp.loadLocalDraft('writing:w-1');
  assert.equal(loaded.answers['1'], 'The man is reading a report.');
  assert.equal(loaded.answers['6'], 'Dear Manager,');
  assert.ok(typeof loaded.updatedAt === 'string' && loaded.updatedAt.length > 0);

  wp.clearLocalDraft('writing:w-1');
  assert.equal(wp.loadLocalDraft('writing:w-1'), null);
  assert.equal(wp.questionsLabel([1, 2, 3, 4, 5]), 'Câu 1–5');
  assert.equal(wp.questionsLabel([6]), 'Câu 6');
  assert.equal(wp.questionsLabel([1, 6]), 'Câu 1, 6');
});

// ============================================================================
// 7. Chấm bài AI (Q7: API trả phí mặc định ẩn) & Cài đặt (#noi-viet, #tro-ly)
// ============================================================================

test('sw-grade.js (Q7): chấm bằng Claude API trả phí mặc định ẩn, bật lên mới hiện', () => {
  const { TA } = loadSwCtx();
  const g = TA.swGrade;

  assert.equal(g.isApiEnabled(), false, 'Mặc định phải ẩn tuỳ chọn Claude API trả phí (Q7)');
  const htmlDefault = String(g.renderGradeShell({
    kind: 'speaking', sessionId: 's1', totalCount: 11, gradedCount: 0, showApi: g.isApiEnabled(),
  }));
  assert.doesNotMatch(htmlDefault, /data-sw-grade-api-way/);
  assert.match(htmlDefault, /data-sw-grade-copy-mcp/);
  assert.match(htmlDefault, /toeic-speaking/);

  g.setApiEnabled(true);
  assert.equal(g.isApiEnabled(), true);
  const htmlEnabled = String(g.renderGradeShell({
    kind: 'writing', sessionId: 'w1', totalCount: 8, gradedCount: 0, showApi: g.isApiEnabled(),
  }));
  assert.match(htmlEnabled, /data-sw-grade-api-way/);
  assert.match(htmlEnabled, /Chấm qua Claude API/);

  g.setApiEnabled(false);
  assert.equal(g.isApiEnabled(), false);
});

test('settings.js: chứa khe MCP toeic-speaking trong #tro-ly và mục #noi-viet', () => {
  const settingsSrc = fs.readFileSync(path.join(ROOT, 'js/features/settings.js'), 'utf8');
  assert.match(settingsSrc, /data-sw-ai-slot/);
  assert.match(settingsSrc, /id="noi-viet"/);
  assert.match(settingsSrc, /data-sw-settings-slot/);
  assert.match(settingsSrc, /TA\.swGrade\.mountSwSettings/);
});

// ============================================================================
// 8. Kiểm tra tĩnh bảo mật & quy chuẩn (Q4, Q6, Q7, không raw HTML, không lộ khoá)
// ============================================================================

test('tĩnh (Q4, Q6, bảo mật): mọi tệp sw*.js không chứa YouTube, raw() hay khoá bí mật; phòng thi tĩnh', () => {
  const newSwFiles = [
    'js/features/sw-recorder.js',
    'js/features/sw-grade.js',
    'js/features/sw-speaking-practice.js',
    'js/features/sw-writing-practice.js',
    'js/features/sw-attempts.js',
    'js/features/sw-review.js',
    'js/features/sw-writing-review.js',
  ];
  for (const rel of newSwFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src, src.normalize('NFC'), `${rel} phải ở dạng Unicode NFC`);
    assert.doesNotMatch(src, /import-youtube/i, `${rel} không được chứa import-youtube (Q6)`);
    assert.doesNotMatch(src, /youtube\.com/i, `${rel} không được chứa youtube.com (Q6)`);
    assert.doesNotMatch(src, /\bTA\.raw\s*\(|\braw\s*\(/, `${rel} không được dùng raw() để chèn HTML thô`);
    assert.doesNotMatch(src, /sk-ant-[a-zA-Z0-9_-]{10,}/, `${rel} không được chứa khoá Anthropic`);
    assert.doesNotMatch(src, /X-Engine-Key/i, `${rel} không được tự gửi X-Engine-Key từ trình duyệt`);
  }

  // Q4: Phòng thi tĩnh không có animation entrance
  const swCss = fs.readFileSync(path.join(ROOT, 'css/sw.css'), 'utf8');
  assert.match(swCss, /\.sw-room\.page\s*\{[^}]*animation:\s*none;/);
});
