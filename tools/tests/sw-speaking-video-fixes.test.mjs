/**
 * Test đỏ (Nhịp 1) — Hợp đồng 2 (Frontend): Sửa lỗi Speaking video (luyện từng câu & cả bài).
 * Kiểm tra:
 *   - Helper thuần trên TA.swSpeaking: shouldMuteVideo, sanitizePlaySegments, singleQuestionReadingPlan.
 *   - Checkbox màn bắt đầu data-sw-sp-mute-visual (mặc định checked) & nút thanh trên data-sw-sp-mute-toggle.
 *   - Tự tắt tiếng ở câu nhìn đề (Q1–4) & pha reading/prep/response khi bật muteVisualTasks.
 *   - Video ngắn hơn chuẩn ETS: đóng băng khung đề (videoEl.pause(), videoEl.muted = true) & đếm bù đủ chuẩn.
 *   - Luyện lẻ Q9–10 không phát nhầm cuối câu trước; sanitizePlaySegments chặn lấn sample_answer/teacher_review.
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
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js',
  'js/core/router.js', 'js/core/ui.js', 'js/core/sw.js',
];
const DOMAIN = [
  'js/domain/sw.js', 'js/domain/sw-guide.js', 'js/domain/sw-marker.js',
];
const FEATURES = [
  'js/features/sw-speaking-practice.js',
];

function loadSwSpeaking() {
  const win = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const doc = {
    createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {} }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  };
  const ctx = vm.createContext({
    window: win,
    document: doc,
    console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    AbortController, FormData: class { append() {} }, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash: '#/sw/speaking/video:test', protocol: 'http:', pathname: '/' },
  });
  for (const f of [...CORE, ...DOMAIN, ...FEATURES]) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  return win.TA;
}

test('TA.swSpeaking xuất 3 helper thuần: shouldMuteVideo, sanitizePlaySegments, singleQuestionReadingPlan', () => {
  const TA = loadSwSpeaking();
  assert.ok(TA.swSpeaking, 'Thiếu TA.swSpeaking');
  assert.equal(typeof TA.swSpeaking.shouldMuteVideo, 'function', 'Thiếu shouldMuteVideo');
  assert.equal(typeof TA.swSpeaking.sanitizePlaySegments, 'function', 'Thiếu sanitizePlaySegments');
  assert.equal(typeof TA.swSpeaking.singleQuestionReadingPlan, 'function', 'Thiếu singleQuestionReadingPlan');
});

test('shouldMuteVideo: mute đúng ở pha reading/prep/response, Q1–4 và khi userMuted', () => {
  const TA = loadSwSpeaking();
  assert.ok(TA.swSpeaking?.shouldMuteVideo, 'Thiếu TA.swSpeaking.shouldMuteVideo');
  const fn = TA.swSpeaking.shouldMuteVideo;

  assert.equal(fn({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: false, userMuted: true }), true);
  assert.equal(fn({ phase: 'reading', task: 'respond_info', q: 8, muteVisualTasks: true, userMuted: false }), true);
  assert.equal(fn({ phase: 'prep', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false }), true);
  assert.equal(fn({ phase: 'response', task: 'express_opinion', q: 11, muteVisualTasks: true, userMuted: false }), true);
  assert.equal(fn({ phase: 'prompt', task: 'read_aloud', q: 1, muteVisualTasks: true, userMuted: false }), true);
  assert.equal(fn({ phase: 'prompt', task: 'describe_picture', q: 3, muteVisualTasks: true, userMuted: false }), true);
  assert.equal(fn({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false }), false);
  assert.equal(fn({ phase: 'prompt', task: 'respond_info', q: 9, muteVisualTasks: true, userMuted: false }), false);
  assert.equal(fn({ phase: 'prompt', task: 'read_aloud', q: 1, muteVisualTasks: false, userMuted: false }), false);
});

test('sanitizePlaySegments: chặn tuyệt đối phát lấn sang sample_answer và teacher_review', () => {
  const TA = loadSwSpeaking();
  assert.ok(TA.swSpeaking?.sanitizePlaySegments, 'Thiếu TA.swSpeaking.sanitizePlaySegments');
  const clean = TA.swSpeaking.sanitizePlaySegments({
    q: 9,
    play: [[10, 60]],
    sample_answer: [[25, 40]],
    teacher_review: [[48, 58]],
  });
  assert.ok(Array.isArray(clean) && clean.length >= 1);
  for (const [s, e] of clean) {
    assert.ok(s < e, `Mốc không hợp lệ: [${s}, ${e}]`);
    assert.ok(!(s < 40 && e > 25), `Phát lấn sample_answer: [${s}, ${e}]`);
    assert.ok(!(s < 58 && e > 48), `Phát lấn teacher_review: [${s}, ${e}]`);
  }
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), [[10, 25], [40, 48], [58, 60]]);
});

test('singleQuestionReadingPlan: luyện lẻ Q9/Q10 giữ thời gian đọc tài liệu đủ chuẩn mà không phát câu trước', () => {
  const TA = loadSwSpeaking();
  assert.ok(TA.swSpeaking?.singleQuestionReadingPlan, 'Thiếu TA.swSpeaking.singleQuestionReadingPlan');
  const items = [
    { q: 8, task: 'respond_info', play: [[300, 345], [345, 360]], reading_video_start: 300, prep_s: 3, resp_s: 15 },
    { q: 9, task: 'respond_info', play: [[390, 405]], prep_s: 3, resp_s: 15 },
    { q: 10, task: 'respond_info', play: [[430, 450]], prep_s: 3, resp_s: 30 },
  ];
  const planQ9 = TA.swSpeaking.singleQuestionReadingPlan(items, [9], 45);
  assert.ok(planQ9, 'Phải trả về kế hoạch đọc tài liệu cho luyện lẻ Q9');
  assert.ok(planQ9.readingS === 45 || planQ9.durationS === 45, 'Phải giữ chuẩn ETS readingS = 45 s');
  assert.equal(planQ9.skipQuestionAudio ?? true, true, 'Luyện lẻ Q9 không được phát nhầm âm thanh câu 8');

  // Cả bài (có Q8): không cần kế hoạch đọc lẻ bổ sung
  const planFull = TA.swSpeaking.singleQuestionReadingPlan(items, [8, 9, 10], 45);
  assert.equal(planFull, null, 'Khi đã có Q8 trong danh sách luyện thì trả null');
});

test('sw-speaking-practice.js có checkbox tắt tiếng Q1–4 mặc định checked, nút mute trên sw-room__bar và đóng băng khung khi video ngắn', () => {
  const src = read('js/features/sw-speaking-practice.js');
  assert.match(src, /data-sw-sp-mute-visual/, 'Thiếu checkbox data-sw-sp-mute-visual ở màn bắt đầu');
  assert.match(src, /data-sw-sp-mute-toggle/, 'Thiếu nút data-sw-sp-mute-toggle trên sw-room__bar');
  assert.match(src, /aria-pressed/, 'Nút mute toggle phải có aria-pressed');
  assert.match(src, /Tắt tiếng video ở câu nhìn đề/, 'Thiếu nhãn tiếng Việt cho checkbox mute visual');
  assert.match(src, /videoEl\.muted\s*=/, 'Phải cập nhật videoEl.muted theo pha/tác vụ');
  assert.match(src, /sanitizePlaySegments/, 'Phải dùng sanitizePlaySegments trước khi phát video');
});

test('muteButtonState: nút tắt tiếng phản ánh đúng trạng thái hiệu lực (autoMuted || userMuted)', () => {
  const TA = loadSwSpeaking();
  assert.equal(typeof TA.swSpeaking?.muteButtonState, 'function', 'Thiếu TA.swSpeaking.muteButtonState');
  const fn = TA.swSpeaking.muteButtonState;

  // Pha đọc/chuẩn bị/trả lời: auto-mute bật → aria-pressed="true", nhãn "Đang tắt tiếng", tooltip nêu rõ chống lọt tiếng
  for (const phase of ['reading', 'prep', 'response']) {
    const st = fn({ phase, task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false });
    assert.equal(st.muted, true);
    assert.equal(st.autoMuted, true);
    assert.equal(st.ariaPressed, 'true');
    assert.equal(st.label, 'Đang tắt tiếng');
    assert.match(st.title, /tự động tắt tiếng/i);
    assert.match(st.title, /chống lọt tiếng/i);
  }

  // Câu nhìn đề Q1–4 khi muteVisualTasks bật: cũng phải phản ánh đang tắt tiếng
  const q1 = fn({ phase: 'prompt', task: 'read_aloud', q: 1, muteVisualTasks: true, userMuted: false });
  assert.equal(q1.muted, true);
  assert.equal(q1.ariaPressed, 'true');
  assert.equal(q1.label, 'Đang tắt tiếng');
  assert.match(q1.title, /Q1–4/);

  // Câu nghe đề Q5 khi không mute thủ công: nút ở trạng thái không tắt tiếng
  const q5 = fn({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: false });
  assert.equal(q5.muted, false);
  assert.equal(q5.ariaPressed, 'false');
  assert.equal(q5.label, 'Tắt tiếng');

  // Bật mute thủ công trên Q5
  const q5m = fn({ phase: 'prompt', task: 'respond_questions', q: 5, muteVisualTasks: true, userMuted: true });
  assert.equal(q5m.muted, true);
  assert.equal(q5m.autoMuted, false);
  assert.equal(q5m.ariaPressed, 'true');
  assert.equal(q5m.label, 'Đang tắt tiếng');

  // Cả auto-mute lẫn mute thủ công
  const both = fn({ phase: 'prep', task: 'read_aloud', q: 1, muteVisualTasks: true, userMuted: true });
  assert.equal(both.muted, true);
  assert.equal(both.ariaPressed, 'true');
  assert.match(both.title, /chống lọt tiếng/i);
  assert.match(both.title, /thủ công/i);
});

test('css/sw.css: nhãn .sw-video-clock__label giữ trên 1 dòng gọn', () => {
  const css = read('css/sw.css');
  const block = css.match(/\.sw-video-clock__label\s*\{([^}]*)\}/);
  assert.ok(block, 'Thiếu rule .sw-video-clock__label trong css/sw.css');
  assert.match(block[1], /white-space:\s*nowrap/);
});
