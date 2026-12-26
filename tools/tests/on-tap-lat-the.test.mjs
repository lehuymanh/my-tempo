/**
 * Ôn tập và làm quiz (Chromium thật, mở index.html trực tiếp; không có trình duyệt thì tự bỏ qua):
 * - lật thẻ không làm từ nhảy chỗ (mọi loại thẻ, 3 cỡ cửa sổ), nút chấm vẫn trong màn hình;
 * - sau khi lật, tiêu điểm nằm ở thẻ đáp án; Enter/Space thừa không chấm thay người học;
 * - vào quiz và sang câu mới, tiêu điểm nằm ở vùng câu hỏi, không rơi về <main>;
 * - không còn dấu ~ đứng trước số phút/giây (phông mới đọc ra dấu trừ); nút tự kiểm tra là lời mệnh lệnh.
 */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, open, read } from './khung-chung-trinh-duyet.mjs';

let b = null;
before(async () => { b = await open(); });
after(async () => { if (b) await b.close(); });

const SIZES = [{ width: 1707, height: 960 }, { width: 1366, height: 768 }, { width: 854, height: 960 }];

async function openApp(size, kind) {
  const p = await b.page(size);
  await p.route('**/tai-lieu/**', (r) => r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="260"><rect width="340" height="260" fill="#9bd"/></svg>' }));
  await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await p.waitForSelector('#app-main .page');
  await p.evaluate((k) => {
    TA.speech.env = () => ({ localVoice: true });
    TA.store.update((s) => {
      s.vocab = [];
      s.settings.extraCard = k;
      const base = { pos: 'n', example: 'We must discuss the agenda carefully.', collocations: '', note: '', tags: [], date: '2026-01-01', sessionId: null, source: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', srs: { due: '2000-01-01', interval: 5, ease: 2.5, reps: 2, lapses: 0, last: '2026-01-01', seen: 3, introduced: '2026-01-01', stability: 10, difficulty: 3 } };
      const add = (id, o) => s.vocab.push({ ...base, id, word: 'host', meaning: 'chủ nhà', ...o });
      add('a1', { word: 'agenda', meaning: 'chương trình họp', example: 'Let us move on to the next item on the agenda.' });
      add('a2', { word: 'responsibilities', meaning: 'trách nhiệm, nhiệm vụ, bổn phận được giao cho một người hoặc một tổ chức trong công việc hằng ngày', note: 'Luôn ở dạng số nhiều khi nói về nhiều đầu việc, rất hay gặp trong Part 7. Ghi nhớ thêm cụm have responsibility for.', example: 'The responsibilities of the department include training new staff.' });
      add('a3', { word: 'venue', meaning: 'địa điểm', image: 'tai-lieu/x/pic.png', example: 'The venue was booked a month ago.' });
      add('a4', { word: 'host', meaning: 'người dẫn chương trình', example: 'The host welcomed the guests warmly.' });
    });
  }, kind);
  await p.evaluate(() => { location.hash = '#/review'; });
  await p.waitForSelector('[data-action="start"]');
  await p.click('[data-action="start"]');
  await p.waitForSelector('[data-action="flip"]');
  return p;
}
const front = (p) => p.evaluate(() => {
  const f = document.querySelector('.flash');
  const el = [...f.children].find((c) => !c.classList.contains('flash__tag') && !c.classList.contains('flash__speak'));
  const g = document.querySelector('.grades');
  return { top: Math.round(el.getBoundingClientRect().top), cardTop: Math.round(f.getBoundingClientRect().top), gradeBottom: g ? Math.round(g.getBoundingClientRect().bottom) : null, gradeTop: g ? Math.round(g.getBoundingClientRect().top) : null, cardBottom: Math.round(f.getBoundingClientRect().bottom), vh: innerHeight };
});

for (const kind of ['none', 'rev', 'cloze', 'listen', 'forms']) {
  test(`lật thẻ ${kind}: từ giữ nguyên chỗ ở mọi cỡ cửa sổ, nút chấm trong màn hình`, async (t) => {
    if (!b) return t.skip('không có Chromium');
    for (const size of SIZES) {
      const p = await openApp(size, kind);
      try {
        for (let i = 0; i < 4; i++) {
          if (!await p.$('[data-action="flip"]')) break;
          await p.waitForTimeout(260); // chờ thẻ vào xong
          const a = await front(p);
          await p.keyboard.press('Space');
          await p.waitForSelector('[data-grade]');
          await p.waitForTimeout(80);
          const c = await front(p);
          assert.ok(Math.abs(a.top - c.top) <= 1, `${kind} ${size.width}px thẻ ${i}: từ nhảy ${a.top} → ${c.top}`);
          assert.ok(c.gradeBottom <= c.vh, `${kind} ${size.width}px thẻ ${i}: nút chấm tụt khỏi màn hình (${c.gradeBottom} > ${c.vh})`);
          if (i === 0) assert.ok(c.cardBottom <= c.gradeTop + 1, `${kind} ${size.width}x${size.height} thẻ ${i}: thanh chấm đè lên đáy thẻ (${c.cardBottom} > ${c.gradeTop})`);
          await p.keyboard.press('2');
          await p.waitForTimeout(120);
        }
      } finally { await p.close(); }
    }
  });
}

test('sau lật tiêu điểm ở thẻ đáp án; Enter/Space thừa (giữ, dội, hay bấm thêm lúc sau) không chấm, chỉ phím 1 đến 4 hoặc bấm nút', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const p = await openApp(SIZES[0], 'none');
  try {
    const logLen = () => p.evaluate(() => TA.store.get().reviewLog.length);
    const n0 = await logLen();
    await p.focus('[data-action="flip"]');
    await p.keyboard.down('Enter');  // lật
    await p.keyboard.down('Enter');  // lặp phím (giữ)
    await p.keyboard.down('Enter');
    await p.keyboard.up('Enter');
    await p.waitForSelector('[data-grade]');
    assert.equal(await p.evaluate(() => document.activeElement?.classList.contains('flash')), true, 'tiêu điểm ở thẻ đáp án, không ở nút chấm');
    assert.equal(await logLen(), n0, 'giữ Enter không chấm');
    await p.keyboard.press('Enter'); // bấm dội ngay sau lật
    await p.waitForTimeout(500);
    await p.keyboard.press(' ');     // cú Space thừa lúc sau
    await p.waitForTimeout(150);
    assert.equal(await logLen(), n0, 'Enter và Space thừa không chấm thay người học');
    await p.keyboard.press('2');     // chủ ý
    await p.waitForTimeout(150);
    assert.equal(await logLen(), n0 + 1, 'phím 2 chấm một thẻ');
    // Tab vào nút chấm rồi Enter vẫn chấm được (bàn phím không mất đường)
    await p.waitForSelector('[data-action="flip"]');
    await p.waitForTimeout(300);
    await p.keyboard.press(' ');
    await p.waitForSelector('[data-grade]');
    for (let k = 0; k < 14 && !await p.evaluate(() => document.activeElement?.hasAttribute('data-grade')); k++) await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-grade')), true, 'Tab tới được nút chấm');
    await p.waitForTimeout(450);
    await p.keyboard.press('Enter');
    await p.waitForTimeout(150);
    assert.equal(await logLen(), n0 + 2, 'Tab rồi Enter chấm');
    // Space giữ trên nút lật cũng không tràn sang nút chấm
    await p.waitForSelector('[data-action="flip"]');
    await p.waitForTimeout(300);
    await p.keyboard.down(' ');
    await p.keyboard.down(' ');
    await p.keyboard.up(' ');
    await p.waitForTimeout(150);
    assert.equal(await logLen(), n0 + 2, 'giữ Space không chấm');
  } finally { await p.close(); }
});

test('quiz: vào bài và sang câu mới thì tiêu điểm ở vùng câu hỏi, không về <main>', async (t) => {
  if (!b) return t.skip('không có Chromium');
  const p = await b.page(SIZES[0]);
  try {
    await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
    await p.waitForSelector('#app-main .page');
    const id = await p.evaluate(() => {
      const ex = { id: 'ex_quiz_focus', title: 'Thử tiêu điểm', kind: 'practice', scope: '5', sessionId: null, createdAt: '2026-01-01T00:00:00Z', attempts: [],
        questions: [1, 2].map((n) => ({ id: `q${n}`, no: n, prompt: `Câu ${n} ___`, options: ['a', 'b', 'c', 'd'], answer: 'A' })) };
      TA.store.update((s) => { s.exercises = [...(s.exercises || []), ex]; });
      return ex.id;
    });
    await p.evaluate((x) => { location.hash = `#/quiz/${x}`; }, id);
    await p.waitForSelector('[data-start]');
    await p.click('[data-start] button[type="submit"]');
    await p.waitForSelector('[data-quiz-main]');
    assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-quiz-main')), true, 'vào bài');
    await p.keyboard.press('a');
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-action="next"]');
    await p.keyboard.press('Tab'); // đang ở nút Câu tiếp
    await p.focus('[data-action="next"]');
    await p.keyboard.press('Enter');
    await p.waitForSelector('[data-opt]:not([disabled])');
    assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-quiz-main')), true, 'sang câu tiếp');
    await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(() => document.activeElement?.hasAttribute('data-opt')), true, 'Tab một lần vào đáp án');
  } finally { await p.close(); }
});

test('chữ: không còn ~ đứng trước số, nút tự kiểm tra là lời mệnh lệnh', () => {
  for (const f of ['js/features/review.js', 'js/features/quiz.js']) {
    assert.doesNotMatch(read(f), /~\$\{|~\d/, `${f} còn dấu ~ trước số`);
  }
  const notes = read('js/features/session/notes.js');
  assert.match(notes, /Đánh dấu đã tự kiểm tra/);
  assert.doesNotMatch(notes, /Đã tự kiểm tra hôm nay/);
});
