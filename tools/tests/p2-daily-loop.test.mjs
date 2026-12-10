/**
 * Bộ kiểm thử hồi quy Chặng P2 (Nhịp học hằng ngày):
 *   1. P2.1 Mistake Drill (TA.exercises): mistakeDrillEligible, mistakeDrillQueue,
 *      recordMistakeDrill (đúng 2 ngày khác nhau -> fixed, cùng ngày không cộng đúp, sai -> reset), applyMistakes;
 *   2. P2.2 TA.notes (ref) & TA.selCard / TA.quickNote: cleanRef, upsertByRef, findByRef,
 *      kiểm tra nguồn selection-card.js (TA.mw.locked(), TA.selCard.placePill, không chạy khi Thi thật);
 *   3. P2.3 Nhập CSV/TSV/Anki (TA.vocab: parseDelimited, mapDelimitedRows, importRows skip/fill)
 *      & Bộ từ gốc TOEIC (400 từ) (TA.vocabPacks: 10 Stage × 40 từ, NFC, làm giàu offline từ data/tu-dien-loi.js);
 *   4. P2.4 Audio Loop A–B (TA.audioLoop) & Bất biến phòng thi Thi thật (Q4) trên js/features/exam.js;
 *   5. Tương thích SQLite (tools/lib/db.mjs, không tăng SCHEMA): giữ nguyên drillStreak/drillLastAt/drillCount và notes.ref.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { openDb, importState, applyOps, assembleState, exportState } from '../lib/db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const deepEq = (actual, expected, msg) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected, msg);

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
  'js/domain/toeic.js',
  'js/domain/srs.js',
  'js/domain/fsrs.js',
  'js/domain/sessions.js',
  'js/domain/vocab.js',
  'js/domain/exercises.js',
  'js/domain/notes.js',
  'js/domain/dict.js',
  'js/domain/vocab-packs.js',
  'js/features/shared/audio-loop.js',
  'js/features/shared/quick-note.js',
  'js/features/shared/selection-card.js',
];

function loadCtx({ withDictCore = false } = {}) {
  const storage = new Map();
  const win = {
    location: { protocol: 'http:', host: '127.0.0.1:5180', origin: 'http://127.0.0.1:5180', hash: '#/today' },
    document: {
      documentElement: {},
      body: null,
      querySelector: () => null,
      getElementById: () => null,
      addEventListener() {},
      removeEventListener() {},
    },
    localStorage: {
      getItem: (k) => (storage.has(String(k)) ? storage.get(String(k)) : null),
      setItem: (k, v) => storage.set(String(k), String(v)),
      removeItem: (k) => storage.delete(String(k)),
    },
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    TA_CONTENT: null,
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
  if (withDictCore) {
    const corePath = path.join(ROOT, 'data/tu-dien-loi.js');
    vm.runInContext(fs.readFileSync(corePath, 'utf8'), ctx, { filename: 'data/tu-dien-loi.js' });
  }
  return { TA: win.TA, win, ctx };
}

// ============================================================================
// 1. P2.1 Mistake Drill (TA.exercises)
// ============================================================================

test('P2.1 mistakeDrillEligible: loại bỏ lỗi đã fixed hoặc voided', () => {
  const { TA } = loadCtx();
  const { mistakeDrillEligible } = TA.exercises;

  assert.equal(mistakeDrillEligible(null), false);
  assert.equal(mistakeDrillEligible(undefined), false);
  assert.equal(mistakeDrillEligible({ id: 'm1', fixed: false, voided: false }), true);
  assert.equal(mistakeDrillEligible({ id: 'm2', fixed: true, voided: false }), false);
  assert.equal(mistakeDrillEligible({ id: 'm3', fixed: false, voided: true }), false);
  assert.equal(mistakeDrillEligible({ id: 'm4', fixed: true, voided: true }), false);
});

test('P2.1 mistakeDrillQueue: thứ tự ưu tiên & bộ lọc type, scope, confident, undrilled, limit', () => {
  const { TA } = loadCtx();
  const today = '2026-10-10';
  const state = {
    vocab: [],
    exercises: [
      {
        id: 'ex1',
        title: 'Part 5 Test',
        date: '2026-10-01',
        scope: '5',
        questions: [
          { id: 'q_conf', no: 101, part: 5, prompt: 'Q conf', options: ['A', 'B', 'C', 'D'], answer: 0 },
          { id: 'q_zero', no: 102, part: 5, prompt: 'Q zero', options: ['A', 'B', 'C', 'D'], answer: 1 },
          { id: 'q_ready', no: 103, part: 5, prompt: 'Q ready', options: ['A', 'B', 'C', 'D'], answer: 2 },
          { id: 'q_same', no: 104, part: 5, prompt: 'Q same', options: ['A', 'B', 'C', 'D'], answer: 3 },
          { id: 'q_fixed', no: 105, part: 5, prompt: 'Q fixed', options: ['A', 'B', 'C', 'D'], answer: 0 },
          { id: 'q_voided', no: 106, part: 5, prompt: 'Q voided', options: ['A', 'B', 'C', 'D'], answer: 0 },
        ],
        mistakes: [
          // Hạng 3 (còn lại): đã ôn hôm nay (drillLastAt === today), dù confident vẫn không xếp hạng 0
          { id: 'm_same', qid: 'q_same', errorType: 'vocab', confident: true, fixed: false, drillStreak: 1, drillLastAt: today, drillCount: 1 },
          // Hạng 2: drillStreak === 1 && drillLastAt < today
          { id: 'm_ready', qid: 'q_ready', errorType: 'grammar', confident: false, fixed: false, drillStreak: 1, drillLastAt: '2026-10-08', drillCount: 1 },
          // Hạng 1: drillStreak === 0
          { id: 'm_zero', qid: 'q_zero', errorType: 'grammar', confident: false, fixed: false, drillStreak: 0, drillCount: 0 },
          // Hạng 0: confident chưa ôn hôm nay
          { id: 'm_conf', qid: 'q_conf', errorType: 'vocab', confident: true, fixed: false, drillStreak: 1, drillLastAt: '2026-10-05', drillCount: 1 },
          // Đã sửa / đã huỷ: bị loại
          { id: 'm_fixed', qid: 'q_fixed', errorType: 'grammar', confident: true, fixed: true, drillStreak: 2, drillCount: 2 },
          { id: 'm_voided', qid: 'q_voided', errorType: 'grammar', confident: true, fixed: false, voided: true },
        ],
      },
      {
        id: 'ex2',
        title: 'Part 2 Newer',
        date: '2026-10-09',
        scope: '2',
        questions: [
          { id: 'q_p2', no: 7, part: 2, prompt: 'Q p2', options: ['A', 'B', 'C'], answer: 0 },
        ],
        mistakes: [
          { id: 'm_p2_zero', qid: 'q_p2', errorType: 'listening', confident: false, fixed: false, drillStreak: 0, drillCount: 0 },
        ],
      },
    ],
  };

  const fullQ = TA.exercises.mistakeDrillQueue(state, { today, limit: 10 });
  deepEq(fullQ.map((x) => x.id), ['m_conf', 'm_p2_zero', 'm_zero', 'm_ready', 'm_same']);
  assert.equal(fullQ[0].question.id, 'q_conf');

  // Bộ lọc type
  deepEq(TA.exercises.mistakeDrillQueue(state, { today, type: 'grammar' }).map((x) => x.id), ['m_zero', 'm_ready']);
  // Bộ lọc scope
  deepEq(TA.exercises.mistakeDrillQueue(state, { today, scope: '2' }).map((x) => x.id), ['m_p2_zero']);
  // Bộ lọc confident
  deepEq(TA.exercises.mistakeDrillQueue(state, { today, confident: true }).map((x) => x.id), ['m_conf', 'm_same']);
  // Bộ lọc undrilled
  deepEq(TA.exercises.mistakeDrillQueue(state, { today, undrilled: true }).map((x) => x.id), ['m_p2_zero', 'm_zero']);
  // Bộ lọc limit
  deepEq(TA.exercises.mistakeDrillQueue(state, { today, limit: 2 }).map((x) => x.id), ['m_conf', 'm_p2_zero']);
  assert.equal(TA.exercises.mistakeDrillQueue(state, { today, limit: 0 }).length, 0);
});

test('P2.1 recordMistakeDrill: chu kỳ 2 ngày khác nhau, lặp cùng ngày, trả lời sai & applyMistakes reset streak', () => {
  const { TA } = loadCtx();
  const state = {
    vocab: [],
    exercises: [
      {
        id: 'ex1',
        title: 'Part 5',
        date: '2026-10-01',
        scope: '5',
        questions: [
          { id: 'q1', no: 101, part: 5, prompt: 'He ___ late.', options: ['arrive', 'arrives'], answer: 1, explain: 'Số ít' },
        ],
        mistakes: [
          { id: 'm1', qid: 'q1', errorType: 'grammar', chosen: '(A) arrive', answer: '(B) arrives', fixed: false },
        ],
      },
    ],
  };

  // Ngày 1 đúng
  const r1 = TA.exercises.recordMistakeDrill(state, 'ex1', 'm1', { correct: true, today: '2026-10-02' });
  assert.equal(r1.sameDay, false);
  assert.equal(r1.mastered, false);
  assert.equal(r1.m.drillStreak, 1);
  assert.equal(r1.m.drillCount, 1);
  assert.equal(r1.m.drillLastAt, '2026-10-02');
  assert.equal(r1.m.fixed, false);

  // Lặp lại đúng CÙNG ngày 1 -> không cộng đúp streak
  const r1Again = TA.exercises.recordMistakeDrill(state, 'ex1', 'm1', { correct: true, today: '2026-10-02' });
  assert.equal(r1Again.sameDay, true);
  assert.equal(r1Again.mastered, false);
  assert.equal(r1Again.m.drillStreak, 1);
  assert.equal(r1Again.m.drillCount, 2);
  assert.equal(r1Again.m.fixed, false);

  // Đúng vào ngày 2 khác ngày 1 -> drillStreak === 2, fixed === true, mastered === true
  const r2 = TA.exercises.recordMistakeDrill(state, 'ex1', 'm1', { correct: true, today: '2026-10-03' });
  assert.equal(r2.sameDay, false);
  assert.equal(r2.mastered, true);
  assert.equal(r2.m.drillStreak, 2);
  assert.equal(r2.m.drillCount, 3);
  assert.equal(r2.m.drillLastAt, '2026-10-03');
  assert.equal(r2.m.fixed, true);

  // Trả lời sai -> reset drillStreak === 0, fixed === false
  const rWrong = TA.exercises.recordMistakeDrill(state, 'ex1', 'm1', { correct: false, today: '2026-10-04' });
  assert.equal(rWrong.sameDay, false);
  assert.equal(rWrong.mastered, false);
  assert.equal(rWrong.m.drillStreak, 0);
  assert.equal(rWrong.m.drillCount, 4);
  assert.equal(rWrong.m.fixed, false);

  // Đạt lại 1 ngày rồi làm sai ở lượt làm bài mới -> applyMistakes reset drillStreak === 0
  TA.exercises.recordMistakeDrill(state, 'ex1', 'm1', { correct: true, today: '2026-10-05' });
  assert.equal(state.exercises[0].mistakes[0].drillStreak, 1);
  TA.exercises.applyMistakes(state, state.exercises[0], {
    q1: { chosen: 0, correct: false, confident: true },
  });
  assert.equal(state.exercises[0].mistakes[0].drillStreak, 0);
  assert.equal(state.exercises[0].mistakes[0].fixed, false);
  assert.equal(state.exercises[0].mistakes[0].confident, true);

  // Trường hợp thiếu id
  assert.equal(TA.exercises.recordMistakeDrill(state, 'missing', 'm1', { correct: true }), null);
});

// ============================================================================
// 2. P2.2 TA.notes (ref) & TA.selCard / TA.quickNote
// ============================================================================

test('P2.2 TA.notes.cleanRef: 6 kind hợp lệ, chuẩn hoá hash #/..., chặn URL nguy hiểm', () => {
  const { TA } = loadCtx();
  const kinds = ['quiz', 'exam', 'dictation', 'sw-speaking', 'sw-writing', 'mistake'];

  for (const kind of kinds) {
    const c = TA.notes.cleanRef({
      kind,
      targetId: 't-1',
      subId: 'q-1',
      label: '  Bài  1 · Câu 101  ',
      href: `#/${kind}/t-1`,
    });
    deepEq(c, {
      kind,
      targetId: 't-1',
      subId: 'q-1',
      label: 'Bài 1 · Câu 101',
      href: `#/${kind}/t-1`,
    });
  }

  // Từ chối kind lạ hoặc thiếu targetId
  assert.equal(TA.notes.cleanRef(null), null);
  assert.equal(TA.notes.cleanRef({ kind: 'unknown', targetId: 't1' }), null);
  assert.equal(TA.notes.cleanRef({ kind: 'quiz', targetId: '' }), null);

  // Chặn javascript:, http://, https:// và chuỗi có khoảng trắng/dấu ngoặc nhọn
  for (const badHref of [
    'javascript:alert(1)',
    'http://evil.example/x',
    'https://evil.example/x',
    '#/quiz/1" onclick="alert(1)',
    '#/quiz/1 <script>',
    'data:text/html,<script>alert(1)</script>',
  ]) {
    const c = TA.notes.cleanRef({ kind: 'quiz', targetId: 'ex1', href: badHref });
    assert.ok(c, `cleanRef phải giữ object hợp lệ khi href xấu: ${badHref}`);
    assert.equal(c.href, '', `href không an toàn phải thành rỗng: ${badHref}`);
  }
});

test('P2.2 TA.notes.upsertByRef & findByRef: tạo mới, cập nhật tại chỗ không nhân đôi, xoá khi rỗng', () => {
  const { TA } = loadCtx();
  const state = { notes: [] };
  const ref = {
    kind: 'exam',
    targetId: 'ex-mock-1',
    subId: 'q-105',
    label: 'Đề 1 · Câu 105',
    href: '#/exam/ex-mock-1?view=review',
  };

  // Tạo mới
  const created = TA.notes.upsertByRef(state, ref, 'Cẩn thận bẫy thì quá khứ', {
    sessionId: 'ses-1',
    tags: ['exam', 'part-5'],
  });
  assert.ok(created && created.id);
  assert.equal(state.notes.length, 1);
  assert.equal(created.body, 'Cẩn thận bẫy thì quá khứ');
  assert.equal(created.title, 'Đề 1 · Câu 105');
  assert.equal(created.sessionId, 'ses-1');
  deepEq(created.tags, ['exam', 'part-5']);

  const found = TA.notes.findByRef(state, { kind: 'exam', targetId: 'ex-mock-1', subId: 'q-105' });
  assert.equal(found && found.id, created.id);

  // Cập nhật tại chỗ không nhân đôi
  const updated = TA.notes.upsertByRef(state, ref, 'Nhớ cấu trúc despite + N', {
    tags: ['part-5', 'grammar'],
  });
  assert.equal(state.notes.length, 1);
  assert.equal(updated.id, created.id);
  assert.equal(updated.body, 'Nhớ cấu trúc despite + N');
  deepEq(updated.tags, ['exam', 'part-5', 'grammar']);

  // Xoá gọn khi truyền chuỗi rỗng / toàn khoảng trắng
  const removed = TA.notes.upsertByRef(state, ref, '   ');
  assert.equal(removed, null);
  assert.equal(state.notes.length, 0);
  assert.equal(TA.notes.findByRef(state, ref), null);
});

test('P2.2 TA.selCard & TA.quickNote: selection-card.js gọi TA.mw.locked(), TA.selCard.placePill và khoá khi Thi thật', () => {
  const { TA } = loadCtx();
  const src = fs.readFileSync(path.join(ROOT, 'js/features/shared/selection-card.js'), 'utf8');

  assert.match(src, /TA\.mw\s*&&\s*TA\.mw\.locked\s*&&\s*TA\.mw\.locked\(\)/, 'selection-card.js phải kiểm tra TA.mw.locked()');
  assert.match(src, /TA\.selCard\s*=\s*\{[^}]*\bplacePill\b/, 'selection-card.js phải xuất TA.selCard.placePill');
  assert.match(src, /pid\s*!==\s*'exam'|page\.id\s*!==\s*'exam'/, 'selection-card.js phải kiểm tra trang exam');
  assert.match(src, /run\.mode\s*!==\s*'luyen'/, 'selection-card.js phải khoá khi không ở chế độ luyện (tức Thi thật)');

  // Kiểm thử đơn vị hàm placePill: tránh đè biểu tượng MW khi mwOn = true và kẹp trong khung nhìn
  const pWithMw = TA.selCard.placePill({ top: 120, bottom: 140, left: 200, right: 300 }, true, 68, 32, 1024, 768, false);
  const pNoMw = TA.selCard.placePill({ top: 120, bottom: 140, left: 200, right: 300 }, false, 68, 32, 1024, 768, false);
  assert.ok(pWithMw.x < pNoMw.x, 'Khi mwOn = true, nút + Thẻ dịch sang trái để không đè .mw-sel');
  assert.ok(pWithMw.x >= 8 && pWithMw.y >= 8);

  // QuickNote render gắn đúng metadata data-qn-* và thoát HTML an toàn
  const qnHtml = String(TA.quickNote.render(
    { notes: [] },
    {
      ref: { kind: 'quiz', targetId: 'ex1', subId: 'q1', label: 'Bài 1 · Câu 1', href: '#/quiz/ex1' },
      tags: ['part-5'],
    },
  ));
  assert.match(qnHtml, /data-qn-kind="quiz"/);
  assert.match(qnHtml, /data-qn-target="ex1"/);
  assert.match(qnHtml, /data-qn-sub="q1"/);
});

// ============================================================================
// 3. P2.3 Nhập CSV/TSV/Anki (TA.vocab) & Bộ từ gốc TOEIC (400 từ) (TA.vocabPacks)
// ============================================================================

test('P2.3 TA.vocab.parseDelimited: CSV RFC-4180 (ngoặc kép thoát, dấu phẩy, xuống dòng) & Anki HTML', () => {
  const { TA } = loadCtx();

  // CSV RFC-4180 có dấu phẩy trong ngoặc kép, "" thoát và xuống dòng trong ô
  const csv = [
    'Word,Meaning,Example',
    '"reimburse","hoàn tiền, bồi hoàn","""We will reimburse you,"" she said.\nPlease keep the receipt."',
    '"agenda","chương trình nghị sự","Check today\'s agenda."',
  ].join('\n');

  const parsedCsv = TA.vocab.parseDelimited(csv);
  assert.equal(parsedCsv.delimiter, ',');
  assert.equal(parsedCsv.hasHeader, true);
  assert.equal(parsedCsv.rows.length, 3);
  deepEq(parsedCsv.rows[1], [
    'reimburse',
    'hoàn tiền, bồi hoàn',
    '"We will reimburse you," she said.\nPlease keep the receipt.',
  ]);
  deepEq(parsedCsv.mapping, ['word', 'meaning', 'example']);

  // Anki .txt có chỉ thị #separator:tab, #html:true, #columns:Front\tBack, thẻ HTML & thực thể
  const anki = [
    '#separator:tab',
    '#html:true',
    '#columns:Front\tBack',
    '<b>invoice</b>\thóa đơn &amp; chứng từ<br><i>hàng hóa</i>&nbsp;mới',
    '<div>shipment</div>\tlô hàng',
  ].join('\n');

  const parsedAnki = TA.vocab.parseDelimited(anki);
  assert.equal(parsedAnki.delimiter, '\t');
  assert.equal(parsedAnki.ankiHtml, true);
  assert.equal(parsedAnki.hasHeader, false);
  assert.equal(parsedAnki.rows.length, 2);
  deepEq(parsedAnki.rows[0], ['invoice', 'hóa đơn & chứng từ hàng hóa mới']);
  deepEq(parsedAnki.rows[1], ['shipment', 'lô hàng']);
  deepEq(parsedAnki.mapping, ['word', 'meaning']);
});

test('P2.3 TA.vocab.mapDelimitedRows & importRows: skipHeader và duplicateMode skip / fill bảo toàn FSRS', () => {
  const { TA } = loadCtx();

  const rows = [
    ['Từ vựng', 'Nghĩa', 'Loại từ', 'IPA', 'Ví dụ', 'Ghi chú', 'Nhãn', 'Bỏ qua'],
    ['allocate', 'phân bổ', 'v.', 'ˈæləkeɪt', 'Allocate funds wisely.', 'Part 5 hay gặp', 'finance; business', '99'],
    ['  ', 'rỗng từ bị bỏ', 'n', '', '', '', '', ''],
  ];
  const mapping = ['word', 'meaning', 'pos', 'ipa', 'example', 'note', 'tags', 'ignore'];

  const withSkipHeader = TA.vocab.mapDelimitedRows(rows, mapping, { skipHeader: true });
  assert.equal(withSkipHeader.length, 1);
  deepEq(withSkipHeader[0], {
    word: 'allocate',
    meaning: 'phân bổ',
    ipa: '/ˈæləkeɪt/',
    pos: 'v',
    example: 'Allocate funds wisely.',
    note: 'Part 5 hay gặp',
    tags: ['finance', 'business'],
  });

  const withoutSkip = TA.vocab.mapDelimitedRows(rows, mapping, { skipHeader: false });
  assert.equal(withoutSkip.length, 2);
  assert.equal(withoutSkip[0].word, 'Từ vựng');

  // Kiểm tra importRows với skip và fill
  const protectedSrs = {
    due: '2026-10-20',
    interval: 14,
    ease: 2.5,
    reps: 4,
    lapses: 1,
    last: '2026-10-06',
    fsrs: { s: 14.2, d: 4.8, state: 2 },
  };
  const protectedCards = {
    rev: { due: '2026-10-21', interval: 10, reps: 3, lapses: 0, last: '2026-10-11' },
  };
  const makeInitialState = () => ({
    vocab: [
      {
        id: 'w_old',
        word: 'allocate',
        meaning: 'nghĩa người học tự ghi',
        ipa: '',
        pos: '',
        example: 'Ví dụ người học tự viết.',
        collocations: '',
        note: '',
        tags: ['lớp-1'],
        date: '2026-09-01',
        createdAt: '2026-09-01T10:00:00.000Z',
        updatedAt: '2026-09-01T10:00:00.000Z',
        contentKey: 'ck-allocate',
        srs: structuredClone(protectedSrs),
        cards: structuredClone(protectedCards),
      },
    ],
  });

  const incoming = [
    {
      word: 'allocate',
      meaning: 'phân bổ (mới từ CSV không được ghi đè)',
      ipa: '/ˈæləkeɪt/',
      pos: 'v',
      example: 'Ví dụ CSV không được ghi đè.',
      note: 'Ghi chú bổ sung',
      tags: ['4800-toeic'],
    },
    {
      word: 'revenue',
      meaning: 'doanh thu',
      pos: 'n',
      tags: ['4800-toeic'],
    },
  ];

  // Mode skip
  const stSkip = makeInitialState();
  const resSkip = TA.vocab.importRows(stSkip, incoming, { date: '2026-10-10', duplicateMode: 'skip' });
  deepEq(resSkip, { added: 1, updated: 0, skipped: 1, total: 2 });
  assert.equal(stSkip.vocab[0].ipa, '');
  assert.equal(stSkip.vocab[0].note, '');
  deepEq(stSkip.vocab[0].srs, protectedSrs);
  deepEq(stSkip.vocab[0].cards, protectedCards);

  // Mode fill: chỉ điền trường đang rỗng, tuyệt đối giữ nguyên srs, cards, createdAt, date, contentKey, meaning & example cũ
  const stFill = makeInitialState();
  const resFill = TA.vocab.importRows(stFill, incoming, { date: '2026-10-10', duplicateMode: 'fill' });
  deepEq(resFill, { added: 1, updated: 1, skipped: 0, total: 2 });
  const filled = stFill.vocab[0];
  assert.equal(filled.meaning, 'nghĩa người học tự ghi');
  assert.equal(filled.example, 'Ví dụ người học tự viết.');
  assert.equal(filled.ipa, '/ˈæləkeɪt/');
  assert.equal(filled.pos, 'v');
  assert.equal(filled.note, 'Ghi chú bổ sung');
  deepEq(filled.tags, ['lớp-1', '4800-toeic']);
  deepEq(filled.srs, protectedSrs);
  deepEq(filled.cards, protectedCards);
  assert.equal(filled.createdAt, '2026-09-01T10:00:00.000Z');
  assert.equal(filled.date, '2026-09-01');
  assert.equal(filled.contentKey, 'ck-allocate');
});

test('P2.3 TA.vocabPacks: 10 Stage (400 từ), sạch dữ liệu NFC & làm giàu >= 280/400 từ từ data/tu-dien-loi.js offline', () => {
  const { TA } = loadCtx({ withDictCore: true });
  const packs = TA.vocabPacks.PACKS;

  assert.equal(packs.length, 10);
  deepEq(packs.map((p) => p.id), [
    'vt-s01', 'vt-s02', 'vt-s03', 'vt-s04', 'vt-s05',
    'vt-s06', 'vt-s07', 'vt-s08', 'vt-s09', 'vt-s10',
  ]);

  const seenWords = new Set();
  let totalWords = 0;
  let enrichedBoth = 0;

  for (let i = 0; i < packs.length; i++) {
    const p = packs[i];
    assert.equal(p.stage, i + 1);
    assert.equal(p.words.length, 40, `${p.id} phải có đúng 40 từ`);
    assert.equal(p.title, p.title.normalize('NFC'));
    assert.equal(p.topics, p.topics.normalize('NFC'));

    for (const [word, pos, meaning] of p.words) {
      totalWords += 1;
      assert.ok(word && word.trim().length > 0, `${p.id} có từ rỗng`);
      assert.ok(meaning && meaning.trim().length > 0, `${p.id} (${word}) có nghĩa rỗng`);
      assert.ok(!word.includes('~') && !meaning.includes('~'), `${p.id} (${word}) chứa ký tự ~`);
      assert.equal(word, word.normalize('NFC'), `${word} không chuẩn NFC`);
      assert.equal(meaning, meaning.normalize('NFC'), `Nghĩa của ${word} không chuẩn NFC`);
      const k = TA.util.fold(word);
      assert.ok(!seenWords.has(k), `Trùng từ giữa các Stage: ${word}`);
      seenWords.add(k);
    }

    const items = TA.vocabPacks.materialize(p.id, { accent: 'us', today: '2026-10-10' });
    assert.equal(items.length, 40);
    for (const item of items) {
      if (item.ipa && item.dict) enrichedBoth += 1;
    }
  }

  assert.equal(totalWords, 400);
  assert.ok(enrichedBoth >= 280, `Kỳ vọng làm giàu >= 280/400 từ có cả ipa và dict offline, thực tế ${enrichedBoth}/400`);
});

// ============================================================================
// 4. P2.4 Audio Loop A–B (TA.audioLoop) & Bất biến phòng thi Thi thật (Q4)
// ============================================================================

test('P2.4 TA.audioLoop: SPEEDS, normalizeRate, clampAB, shouldWrap & fmtTime', () => {
  const { TA } = loadCtx();
  const L = TA.audioLoop;

  deepEq(L.SPEEDS, [0.75, 1, 1.15]);

  // normalizeRate
  assert.equal(L.normalizeRate(null), 1);
  assert.equal(L.normalizeRate(''), 1);
  assert.equal(L.normalizeRate(true), 1);
  assert.equal(L.normalizeRate(0.2), 1);
  assert.equal(L.normalizeRate(2.5), 1);
  assert.equal(L.normalizeRate('0.75'), 0.75);
  assert.equal(L.normalizeRate(1.154), 1.15);

  // clampAB: kẹp trong bounds, hoán đổi b < a, khoảng tối thiểu 0.25 s
  deepEq(L.clampAB(10, 4, 30, { start: 2, end: 20 }), { a: 4, b: 10 });
  deepEq(L.clampAB(0, 25, 30, { start: 3, end: 18 }), { a: 3, b: 18 });
  // Khoảng < 0.25s -> mở rộng B lên tối thiểu A + 0.25
  deepEq(L.clampAB(5, 5.1, 20), { a: 5, b: 5.25 });
  // Sát cuối bounds -> lùi A lại để giữ khoảng 0.25s
  deepEq(L.clampAB(9.9, 10, 10), { a: 9.75, b: 10 });
  // Bounds ngắn hơn 0.25s nhưng vẫn > 0 -> kẹp đúng trong bounds; khi min === max thì B <= A trả b: null
  deepEq(L.clampAB(1, 1.1, 10, { start: 1, end: 1.1 }), { a: 1, b: 1.1 });
  deepEq(L.clampAB(1, 1, 0.1), { a: 0, b: 0.1 });
  deepEq(L.clampAB(1, 1, 0.1, { start: 0.1, end: 0.2 }), { a: 0.1, b: null });

  // shouldWrap
  assert.equal(L.shouldWrap(5, { active: false, a: 2, b: 5 }), false);
  assert.equal(L.shouldWrap(5, { active: true, a: 2, b: null }), false);
  assert.equal(L.shouldWrap(5, { active: true, a: 2, b: 2.05 }), false); // nhỏ hơn WRAP_MIN_SPAN (0.1)
  assert.equal(L.shouldWrap(4.9, { active: true, a: 2, b: 5 }), false);
  assert.equal(L.shouldWrap(4.96, { active: true, a: 2, b: 5 }), true);  // >= 5 - 0.04
  assert.equal(L.shouldWrap(5.1, { active: true, a: 2, b: 5 }), true);

  // fmtTime
  assert.equal(L.fmtTime(null), '–');
  assert.equal(L.fmtTime(''), '–');
  assert.equal(L.fmtTime(false), '–');
  assert.equal(L.fmtTime(NaN), '–');
  assert.equal(L.fmtTime(-1), '0:00.0');
  assert.equal(L.fmtTime(0), '0:00.0');
  assert.equal(L.fmtTime(65.24), '1:05.2');
});

test('P2.4 Bất biến phòng thi Thi thật (Q4): audioLoop và quickNote chỉ nằm ở luồng xem lại exam.js', () => {
  const examSrc = fs.readFileSync(path.join(ROOT, 'js/features/exam.js'), 'utf8');

  // Lấy thân các hàm trong phòng thi đang chạy để chắc chắn không chứa audioLoop / quickNote
  const sliceFn = (name) => {
    const idx = examSrc.indexOf(`function ${name}(`);
    assert.ok(idx >= 0, `Không tìm thấy hàm ${name} trong exam.js`);
    const nextIdx = examSrc.indexOf('\n  function ', idx + 10);
    return nextIdx > idx ? examSrc.slice(idx, nextIdx) : examSrc.slice(idx);
  };

  for (const liveFn of ['listenControls', 'transportView', 'listeningView', 'readingView', 'sheetView', 'partcheckView']) {
    const body = sliceFn(liveFn);
    assert.ok(!/audioLoop/.test(body), `${liveFn} không được chứa audioLoop (vi phạm Q4 Thi thật)`);
    assert.ok(!/quickNote/.test(body), `${liveFn} không được chứa quickNote (vi phạm Q4 Thi thật)`);
  }

  // quickNote trong answerCard chỉ bật khi review === true (partcheckView gọi không truyền review)
  const answerCardBody = sliceFn('answerCard');
  assert.match(answerCardBody, /\$\{review\s*&&\s*state\s*&&\s*TA\.quickNote\s*\?\s*TA\.quickNote\.render\(/);

  const partcheckBody = sliceFn('partcheckView');
  assert.ok(!/review\s*:\s*true/.test(partcheckBody), 'partcheckView không được bật review: true');

  const answersViewBody = sliceFn('answersView');
  assert.match(answersViewBody, /answerCard\([^\n]*review:\s*true/);

  // Toàn tệp exam.js chỉ gọi audioLoop ở luồng xem lại (exam-review)
  const audioLoopHits = examSrc.match(/TA\.audioLoop\./g) || [];
  assert.equal(audioLoopHits.length, 2, 'exam.js chỉ được dùng TA.audioLoop.render và .attach đúng 1 nơi trong xem lại');
  assert.match(examSrc, /TA\.audioLoop\.render\(\{\s*id:\s*'exam-review'/);
});

// ============================================================================
// 5. Tương thích SQLite (tools/lib/db.mjs, không tăng SCHEMA)
// ============================================================================

test('P2 SQLite (tools/lib/db.mjs): lưu và đọc lại đầy đủ mistakes.drill* và notes.ref mà không tăng SCHEMA', async () => {
  const { TA } = loadCtx();
  assert.equal(TA.store.SCHEMA, 4, 'SCHEMA phải giữ nguyên ở bản 4');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-p2-db-'));
  const tmpDb = path.join(tmpDir, 'nhip.db');
  let h = null;

  try {
    h = await openDb(tmpDb);

    const exerciseRec = {
      id: 'ex-drill-1',
      sessionId: 'ses-1',
      title: 'Part 5 luyện tập',
      date: '2026-10-10',
      kind: 'quiz',
      scope: '5',
      status: 'done',
      questions: [],
      mistakes: [
        {
          id: 'm-drill-1',
          qid: 'q101',
          errorType: 'grammar',
          chosen: '(A) go',
          answer: '(B) goes',
          confident: true,
          fixed: false,
          drillStreak: 1,
          drillLastAt: '2026-10-09',
          drillCount: 3,
        },
      ],
    };

    const noteRec = {
      id: 'nt-ref-1',
      kind: 'note',
      date: '2026-10-10',
      title: 'Part 5 luyện tập · Câu 101',
      body: 'Chủ ngữ số ít đi với động từ thêm s/es',
      tags: ['part-5'],
      targetWords: [],
      usedWords: [],
      wordCount: 9,
      sessionId: 'ses-1',
      pinned: false,
      ref: {
        kind: 'quiz',
        targetId: 'ex-drill-1',
        subId: 'q101',
        label: 'Part 5 luyện tập · Câu 101',
        href: '#/quiz/ex-drill-1',
      },
      createdAt: '2026-10-10T08:00:00.000Z',
      updatedAt: '2026-10-10T08:00:00.000Z',
    };

    importState(h, {
      version: 4,
      meta: { createdAt: '2026-10-10T00:00:00.000Z', updatedAt: '2026-10-10T00:00:00.000Z' },
      settings: {},
      sessions: [{ id: 'ses-1', date: '2026-10-10', status: 'planned', title: 'Buổi 1' }],
      vocab: [],
      exercises: [exerciseRec],
      dictations: [],
      notes: [noteRec],
      reviewLog: [],
      daily: {},
      contentSync: null,
      contentIgnore: [],
    });

    // Cập nhật thêm qua applyOps để kiểm luôn đường dẫn ghi tăng dần
    applyOps(h, [
      {
        op: 'put',
        coll: 'exercises',
        id: exerciseRec.id,
        value: {
          ...exerciseRec,
          mistakes: [{ ...exerciseRec.mistakes[0], drillStreak: 2, drillLastAt: '2026-10-10', drillCount: 4, fixed: true }],
        },
      },
    ], 'test-p2');

    const assembled = JSON.parse(assembleState(h).body);
    const exOut = assembled.exercises.find((e) => e.id === 'ex-drill-1');
    const mOut = exOut.mistakes[0];
    assert.equal(mOut.drillStreak, 2);
    assert.equal(mOut.drillLastAt, '2026-10-10');
    assert.equal(mOut.drillCount, 4);
    assert.equal(mOut.fixed, true);

    const nOut = assembled.notes.find((n) => n.id === 'nt-ref-1');
    deepEq(nOut.ref, noteRec.ref);

    // Đọc từ exportState cũng phải giữ nguyên
    const exported = exportState(h);
    assert.equal(exported.data.exercises[0].mistakes[0].drillLastAt, '2026-10-10');
    deepEq(exported.data.notes[0].ref, noteRec.ref);
  } finally {
    h?.db?.close();
    fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
