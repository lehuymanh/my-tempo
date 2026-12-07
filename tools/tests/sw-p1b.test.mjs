/**
 * Bộ kiểm thử Chặng P1b (G6) — Tự học Nói & Viết không cần chờ AI:
 *   - js/domain/sw-guide.js: đủ 8 khung trả lời, cụm từ ăn điểm, bài mẫu và checklist rubric ETS;
 *     itemHints, suggestScore, weakQuestions (không cần AI và kết hợp AI), summarizeSelfChecks, retryRoute;
 *   - js/features/sw-self-check.js: endpointFor, renderPracticeGuide (bài mẫu đóng sẵn),
 *     renderSelfCheckChip, renderSelfCheckCard (an toàn XSS, không raw());
 *   - Kiểm tra tĩnh tích hợp trên 2 phòng luyện, 2 màn xem lại, chuẩn NFC, Q4/Q6.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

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
  'js/domain/sw-guide.js',
  'js/features/sw-self-check.js',
];

function loadCtx() {
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/sw' },
    document: {
      documentElement: {},
      querySelector(sel) { return sel === 'meta[name="nhip-server"]' ? { content: '1' } : null; },
      getElementById() { return null; },
      addEventListener() {},
      removeEventListener() {},
    },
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
    RegExp,
    JSON,
    Intl,
    console,
  };
  win.window = win;
  win.globalThis = win;
  win.TA = {};
  const ctx = vm.createContext(win);
  for (const rel of FILES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
  }
  return win.TA;
}

// ============================================================================
// 1. Dữ liệu hướng dẫn & rubric chuẩn ETS (8 dạng câu Speaking + Writing)
// ============================================================================

test('domain/sw-guide.js: đủ 8 dạng câu ETS với khung, cụm từ, bài mẫu và checklist hợp lệ', () => {
  const TA = loadCtx();
  const guide = TA.swGuide;
  const expectedTasks = [
    ['read_aloud', 'speaking', 6],
    ['describe_picture', 'speaking', 3],
    ['respond_questions', 'speaking', 3],
    ['respond_info', 'speaking', 3],
    ['express_opinion', 'speaking', 5],
    ['write_sentence', 'writing', 3],
    ['respond_email', 'writing', 4],
    ['opinion_essay', 'writing', 5],
  ];

  for (const [task, kind, maxScore] of expectedTasks) {
    const g = guide.guideForTask(task);
    assert.ok(g, `Thiếu guide cho task ${task}`);
    assert.equal(g.kind, kind);
    assert.equal(g.maxScore, maxScore);
    assert.equal(guide.maxScoreForTask(task), maxScore);
    assert.ok(g.outline.length >= 3, `${task} cần >= 3 bước khung trả lời`);
    assert.ok(g.phrases.length >= 3, `${task} cần >= 3 cụm từ ăn điểm`);
    assert.ok(g.sample.length > 40, `${task} cần bài mẫu đối chiếu`);
    assert.ok(g.checklist.length >= 4, `${task} cần >= 4 tiêu chí tự rà rubric`);
    for (const c of g.checklist) {
      assert.match(c.id, /^[a-z0-9_-]{1,40}$/, `Mã tiêu chí ${c.id} phải khớp pattern API`);
      assert.equal(c.label, c.label.normalize('NFC'));
    }
    for (let s = 0; s <= maxScore; s++) {
      assert.ok(g.scaleDesc[s], `${task} thiếu mô tả mức điểm ${s}`);
    }
  }
  assert.equal(guide.guideForTask('unknown_task'), null);
});

// ============================================================================
// 2. Gợi ý sát đề (itemHints), suggestScore, weakQuestions, summarize & retryRoute
// ============================================================================

test('domain/sw-guide.js: itemHints trích đúng metadata đề và ưu tiên bài mẫu của đề', () => {
  const TA = loadCtx();
  const g = TA.swGuide;

  const hRa = g.itemHints({
    task: 'read_aloud',
    annotations: { list_items: ['study', 'borrow books'], question_sentences: ['Ready?'] },
  });
  assert.equal(hRa.bullets.length, 2);
  assert.match(hRa.bullets[0], /study · borrow books/);

  const hPic = g.itemHints({
    task: 'describe_picture',
    scene_notes: { main_features: ['a vendor'], must_not_claim: ['it is raining'] },
  });
  assert.equal(hPic.bullets.length, 2);
  assert.match(hPic.bullets[1], /it is raining/);

  const hInfo = g.itemHints(
    {
      task: 'respond_info',
      false_premise: true,
      expected_facts: [{ label: 'lunch', values: ['included'] }],
    },
    { text: { sample_answer_text: 'Actually, lunch is included in the fee.' } },
  );
  assert.match(hInfo.bullets[0], /false premise/i);
  assert.match(hInfo.bullets[1], /lunch \(included\)/);
  assert.equal(hInfo.sampleText, 'Actually, lunch is included in the fee.');

  const hWr = g.itemHints({
    task: 'write_sentence',
    words: ['bench', 'read'],
    scene_notes: ['person on bench'],
  });
  assert.match(hWr.bullets[0], /bench \/ read/);
  assert.match(hWr.bullets[1], /person on bench/);
});

test('domain/sw-guide.js: suggestScore, weakQuestions (không cần AI + có AI), summarizeSelfChecks & retryRoute', () => {
  const TA = loadCtx();
  const g = TA.swGuide;

  assert.equal(g.suggestScore('describe_picture', []), 0);
  assert.equal(g.suggestScore('describe_picture', ['overview', 'main_action', 'accuracy', 'delivery']), 3);
  assert.equal(g.suggestScore('read_aloud', ['clear_words', 'chunking']), 3);

  // Speaking KHÔNG có điểm AI (tắt MCP): câu 1 tự chấm 3/6 (<70%), câu 3 ổn 3/3, câu 5 đánh dấu needs_retry, câu 7 chưa ghi
  const spItems = [
    { q: 1, task: 'read_aloud', has_audio: true, status: 'analyzed' },
    { q: 3, task: 'describe_picture', has_audio: true, status: 'analyzed' },
    { q: 5, task: 'respond_questions', has_audio: true, status: 'analyzed' },
    { q: 7, task: 'respond_questions', has_audio: false, status: 'pending' },
  ];
  const spSelf = {
    1: { q: 1, checks: ['clear_words'], self_score: 3, needs_retry: false },
    3: { q: 3, checks: ['overview', 'main_action', 'accuracy', 'delivery'], self_score: 3, needs_retry: false },
    5: { q: 5, checks: ['direct_answer'], self_score: 3, needs_retry: true },
  };
  deepEq(g.weakQuestions({ kind: 'speaking', items: spItems, gradesMap: {}, selfChecksMap: spSelf }), [1, 5, 7]);

  // Writing có điểm AI: câu 1 đạt 2/3 (<70%), câu 6 đạt 4/4 (ổn), câu 8 bỏ trống
  const wrItems = [
    { q: 1, task: 'write_sentence', answer: 'He read bench.' },
    { q: 6, task: 'respond_email', answer: 'Dear Ms. Park, thank you...' },
    { q: 8, task: 'opinion_essay', answer: '   ' },
  ];
  const wrGrades = {
    1: { score: 2 },
    6: { score: 4 },
  };
  deepEq(g.weakQuestions({ kind: 'writing', items: wrItems, gradesMap: wrGrades, selfChecksMap: {} }), [1, 8]);

  // Tổng hợp tiến độ tự rà
  deepEq(g.summarizeSelfChecks(spItems, spSelf), {
    total: 4,
    checkedCount: 3,
    scoredCount: 3,
    rawScore: 9,
    rawMax: 12,
    retryCount: 1,
  });

  // retryRoute giữ nguyên ngữ cảnh đề & bật tự luyện ?self=1
  assert.equal(
    g.retryRoute('speaking', 'pack:mock-001', [5, 1, 5]),
    '#/sw/speaking/pack%3Amock-001?q=1%2C5&self=1',
  );
  assert.equal(
    g.retryRoute('writing', 'writing:writing-001', [8, 1]),
    '#/sw/writing/writing%3Awriting-001/practice?q=1%2C8&self=1',
  );
});

// ============================================================================
// 3. Giao diện tự luyện & tự rà rubric (js/features/sw-self-check.js)
// ============================================================================

test('sw-self-check.js: renderPracticeGuide, renderSelfCheckChip và renderSelfCheckCard an toàn XSS', () => {
  const TA = loadCtx();
  const sc = TA.swSelfCheck;

  assert.equal(sc.endpointFor('speaking', 's 1', 3), '/sessions/s%201/self-checks/3');
  assert.equal(sc.endpointFor('writing', 'w1'), '/writing/sessions/w1/self-checks');

  const guideHtml = String(sc.renderPracticeGuide({
    q: 3,
    task: 'describe_picture',
    scene_notes: { main_features: ['<img src=x onerror=alert(1)>'] },
  }));
  assert.match(guideHtml, /data-sw-practice-guide/);
  assert.match(guideHtml, /class="sw-sample-disclosure"/);
  assert.doesNotMatch(guideHtml, /<img src=x/, 'Gợi ý đề phải được escape an toàn');

  const chipHtml = String(sc.renderSelfCheckChip('write_sentence', {
    checks: ['both_words'],
    self_score: 2,
    needs_retry: true,
  }));
  assert.match(chipHtml, /Tự rà 2\/3 · Cần luyện lại/);
  assert.match(chipHtml, /chip--warn/);

  const cardHtml = String(sc.renderSelfCheckCard({
    kind: 'writing',
    item: { q: 1, task: 'write_sentence', words: ['bench', 'read'] },
    record: {
      q: 1,
      checks: ['both_words', 'one_sentence'],
      self_score: 2,
      note: 'Nhớ kiểm tra <script>bad()</script>',
      needs_retry: true,
      updated_at: '2026-12-07T03:00:00Z',
    },
    aiGrade: { score: 3 },
    retryHref: '#/sw/writing/writing%3Awriting-001/practice?q=1&self=1',
  }));
  assert.match(cardHtml, /data-sw-sc-box="1"/);
  assert.match(cardHtml, /Tự rà 2\/3 · AI 3\/3/);
  assert.match(cardHtml, /data-sw-retry-q="1"/);
  assert.match(cardHtml, /Luyện lại câu này/);
  assert.match(cardHtml, /data-sw-sc-save="1"/);
  assert.match(cardHtml, /data-sw-sc-del="1"/);
  assert.doesNotMatch(cardHtml, /<script>bad\(\)<\/script>/, 'Ghi chú người học phải được escape');
});

// ============================================================================
// 4. Kiểm tra tĩnh tích hợp P1b (NFC, Q6 không YouTube, không raw())
// ============================================================================

test('tĩnh (P1b / G6): kiểm chuẩn NFC, bảo mật và móc tích hợp trên phòng luyện + xem lại', () => {
  for (const rel of ['js/domain/sw-guide.js', 'js/features/sw-self-check.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(src, src.normalize('NFC'), `${rel} phải ở dạng Unicode NFC`);
    assert.doesNotMatch(src, /import-youtube|youtube\.com/i, `${rel} không được chứa YouTube (Q6)`);
    assert.doesNotMatch(src, /\bTA\.raw\s*\(|\braw\s*\(/, `${rel} không được dùng raw()`);
  }

  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-speaking-practice.js'), 'utf8'), /data-sw-sp-self/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-practice.js'), 'utf8'), /data-sw-wr-self/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-review.js'), 'utf8'), /\/self-checks/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-review.js'), 'utf8'), /data-sw-retry-weak/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-review.js'), 'utf8'), /\/self-checks/);
  assert.match(fs.readFileSync(path.join(ROOT, 'js/features/sw-writing-review.js'), 'utf8'), /data-sw-retry-weak/);
});
