/**
 * Rà giao diện 2.10.0, vòng sửa tiếp:
 *  - phòng luyện Speaking: đổi pha trong cùng một câu (Nghe đề, Chuẩn bị, Đang ghi âm, Hết giờ) không kéo trang về đầu;
 *  - trang đánh dấu: bấm "Bắt đầu ở đây" / "Kết thúc ở đây" xong, tiêu điểm ở nút thế chỗ;
 *  - Sổ lỗi sai trống: thẻ "Lỗi chưa sửa theo loại" có một dòng, không để thân thẻ trắng;
 *  - Chromium thật, nạp đủ CSS của ứng dụng: html không cuộn mượt, toast trong phòng luyện không có chuyển động.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, open } from './khung-chung-trinh-duyet.mjs';

test('phòng luyện Speaking: chỉ đổi câu hoặc đổi sang màn khác pha trong câu mới cuộn về đầu trang', () => {
  const js = read('js/features/sw-speaking-practice.js');
  const a = js.indexOf('const SAME_STEP');
  const b = js.indexOf('currentPhaseKind = kind;', a);
  assert.ok(a > 0 && b > a, 'tìm được đoạn setPhase');
  const calls = [];
  const make = new Function('window', `let currentQ = 0; ${js.slice(a, b)} }; return { setPhase, setQ: (q) => { currentQ = q; } };`);
  const { setPhase, setQ } = make({ scrollTo: (x, y) => calls.push([x, y]) });
  const scrolls = () => { const n = calls.length; calls.length = 0; return n; };
  setPhase('Hướng dẫn');
  assert.equal(scrolls(), 1, 'màn Hướng dẫn: về đầu');
  setQ(1); setPhase('Nghe đề');
  assert.equal(scrolls(), 1, 'sang câu 1: về đầu');
  for (const l of ['Chuẩn bị', 'Đang ghi âm', 'Hết giờ', 'Nghe đề', 'Đã dừng ghi']) { setPhase(l); assert.equal(scrolls(), 0, `${l}: giữa thi, trang đứng yên`); }
  setPhase('Tạm dừng'); setPhase('Chuẩn bị');
  assert.equal(scrolls(), 0, 'tạm dừng rồi tiếp tục: không cuộn');
  setQ(2); setPhase('Nghe đề');
  assert.equal(scrolls(), 1, 'sang câu 2: về đầu');
  setPhase('Đã nộp');
  assert.equal(scrolls(), 1, 'xong bài: về đầu');
});

test('trang đánh dấu: sau Bắt đầu ở đây / Kết thúc ở đây, tiêu điểm chuyển sang nút thế chỗ', () => {
  const js = read('js/features/sw-marker.js');
  const i = js.indexOf('function markSegment');
  const body = js.slice(i, js.indexOf('function markCountdown', i));
  assert.match(body, /renderEditor\(\);\s*focusSeg\(`\[data-mk-seg-end="\$\{kind\}"\]`\)/);
  assert.match(body, /applyDraftChange\(res\.draft\);\s*focusSeg\(`\[data-mk-seg-start="\$\{kind\}"\]`\)/);
  assert.match(js, /const focusSeg = \(sel\) => \{ const el = \$\(sel\); if \(el && typeof el\.focus === 'function'\) el\.focus\(\{ preventScroll: true \}\); \};/);
});

test('Sổ lỗi sai trống: thẻ "Lỗi chưa sửa theo loại" có dòng giải thích', () => {
  const js = read('js/features/mistakes.js');
  assert.match(js, /Chưa có gì để phân loại\./);
  assert.doesNotMatch(js, /: !all\.length \? '' :/, 'không còn nhánh để trống');
});

test('trình duyệt, đủ CSS ứng dụng: html không cuộn mượt; toast trong phòng luyện không có animation', async (t) => {
  const b = await open();
  if (!b) { t.skip('không có Chromium'); return; }
  try {
    const p = await b.page({ width: 854, height: 700 });
    await p.setContent('<body><div class="sw-room"></div><div class="toasts"></div><main></main></body>');
    for (const f of ['tokens', 'base', 'components', 'pages', 'dict', 'mw', 'exam', 'sw', 'dictation']) await p.addStyleTag({ content: read(`css/${f}.css`) });
    const r = await p.evaluate(async () => {
      const el = document.createElement('div');
      el.className = 'toast toast--ok'; el.textContent = 'x';
      document.querySelector('.toasts').appendChild(el);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const cs = getComputedStyle(el);
      return { html: getComputedStyle(document.documentElement).scrollBehavior, body: getComputedStyle(document.body).scrollBehavior, anim: cs.animationName, trans: cs.transitionDuration, n: el.getAnimations().length };
    });
    assert.equal(r.html, 'auto');
    assert.equal(r.body, 'auto');
    assert.equal(r.anim, 'none');
    assert.match(r.trans, /^0s$/);
    assert.equal(r.n, 0);
  } finally { await b.close(); }
});
