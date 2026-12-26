/**
 * Chép chính tả, đợt 4 (nhãn chep-chinh-ta): nguồn tạo bài chép theo từng kiểu băng của đề (luyen-chep-2), chấm giờ và số
 * (luyen-chep-10), màn kết quả sau khi quay lại bài (luyen-chep-9), bản ghi Đọc theo (luyen-chep-11), danh sách gom theo
 * đề (luyen-chep-15). Lõi chạy trong vm như tools/tests/dictation.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const TA = loadDomain();
const E = TA.dictation;

const PAGE_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/first-session.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
];
const text = (x) => String(x).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
function loadPage(globals = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, Float32Array,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' },
    fetch: () => Promise.reject(new Error('không fetch')), ...globals,
  });
  for (const f of PAGE_FILES) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  const T = window.TA;
  T.ui = { toast() {}, announce() {}, canSpeak: () => true, confirm: async () => true };
  const st = T.store.defaults();
  T.store.get = () => st;
  T.store.update = (fn) => fn(st);
  return { T, st };
}

const CONV = 'W: Hello, thank you for coming today.\nM: Glad to be here.\nW: Shall we start the tour?';
const QTEXT = 'What event does the woman mention?';

/** Đề có đủ các kiểu băng: tệp riêng câu (Part 1-2), đoạn + tệp đọc câu hỏi (Part 3), chỉ băng đoạn. */
function deck(extra = {}) {
  return {
    id: 'ex', title: 'Đề X', scope: 'full',
    passages: [
      { id: 'directions-3', audio: 'tai-lieu/s/dir3.mp3' },
      { id: 'p3-32-34', audio: 'tai-lieu/s/p3-032-034.mp3' },
      { id: 'p4-71-73' },
    ],
    questions: [
      { id: 'q7', no: 7, part: '2', audio: 'tai-lieu/s/q007.mp3', transcript: 'Where is the lobby?\n(A) Downstairs.' },
      { id: 'q32', no: 32, part: '3', passage: 'p3-32-34', audio: 'tai-lieu/s/q032.mp3', transcript: CONV },
      { id: 'q33', no: 33, part: '3', passage: 'p3-32-34', audio: 'tai-lieu/s/q033.mp3', transcript: CONV },
      { id: 'q34', no: 34, part: '3', passage: 'p3-32-34', audio: 'tai-lieu/s/q034.mp3', transcript: CONV },
      { id: 'q71', no: 71, part: '4', passage: 'p4-71-73', audio: 'tai-lieu/s/q071.mp3', transcript: 'M: Welcome to the plant tour.' },
    ],
    ...extra,
  };
}

test('luyen-chep-2: câu có băng của đoạn thì lấy băng của đoạn, mỗi đoạn một dòng', () => {
  const src = plain(E.sourcesFromExercise(deck()));
  assert.deepEqual(src.map((s) => [s.audio.split('/').pop(), s.nos]), [
    ['q007.mp3', [7]],
    ['p3-032-034.mp3', [32, 33, 34]],
    ['q071.mp3', [71]], // đoạn không có băng: chỉ còn tệp của câu
  ]);
  assert.equal(src[1].transcripts.length, 1);
  assert.equal(src[1].passage, 'p3-32-34');
});

test('luyen-chep-2: băng hướng dẫn của Part không bao giờ thành băng lời thoại', () => {
  const ex = deck();
  ex.questions[1].passage = 'directions-3';
  const src = plain(E.sourcesFromExercise(ex));
  assert.ok(src.every((s) => !/dir3/.test(s.audio)), 'không lấy băng hướng dẫn');
});

test('luyen-chep-2: đề có băng theo Part (tapes) cũng tạo được bài, đoạn theo mốc câu trong băng của Part', () => {
  const ex = {
    id: 'ex', title: 'Đề T', scope: 'full',
    exam: { listening: { tapes: [
      { part: '3', audio: 'tai-lieu/s/part3.mp3', cues: [{ no: 32, start: 10 }, { no: 33, start: 10 }, { no: 35, start: 50 }] },
      { part: '4', audio: 'tai-lieu/s/part4.mp3', cues: [{ no: 71, start: 5 }] },
    ] } },
    questions: [
      { id: 'a', no: 32, part: '3', transcript: CONV },
      { id: 'b', no: 33, part: '3', transcript: CONV },
      { id: 'c', no: 35, part: '3', transcript: 'M: Hi.\nW: Hello.' },
      { id: 'd', no: 71, part: '4', transcript: 'M: Welcome to the plant tour.' },
    ],
  };
  const src = plain(E.sourcesFromExercise(ex));
  assert.deepEqual(src.map((s) => [s.audio.split('/').pop(), s.nos, s.range]), [
    ['part3.mp3', [32, 33], [10, 50]],
    ['part3.mp3', [35], [50, null]],
    ['part4.mp3', [71], [5, null]],
  ]);
});

test('luyen-chep-2: một tệp cả đề có mốc vẫn theo mốc; câu có băng riêng không bị kéo sang tệp cả đề', () => {
  const ex = {
    id: 'ex', title: 'Đề M', scope: 'full',
    exam: { listening: { audio: 'tai-lieu/s/full.mp3', cues: [{ no: 7, start: 30 }, { no: 8, start: 45 }, { no: 32, start: 300 }] } },
    questions: [
      { id: 'a', no: 7, part: '2', transcript: 'Where is the lobby?\n(A) Downstairs.' },
      { id: 'b', no: 8, part: '2', transcript: 'Who called?\n(A) Mr. Lee did.' },
      { id: 'c', no: 32, part: '3', transcript: CONV },
      { id: 'd', no: 33, part: '3', transcript: CONV },
    ],
  };
  const src = plain(E.sourcesFromExercise(ex));
  assert.deepEqual(src.map((s) => [s.key, s.range, s.nos]), [['x:7', [30, 45], [7]], ['x:8', [45, 300], [8]], ['x:32', [300, null], [32]]]);
});

test('luyen-chep-2: nhận ra bài chép cũ ghép nhầm băng (staleSources) mà không đụng tới bài đúng', () => {
  const stale = plain(E.staleSources(deck()));
  assert.deepEqual(stale.map((x) => [x.audio.split('/').pop(), x.passageAudio.split('/').pop()]), [
    ['q032.mp3', 'p3-032-034.mp3'], ['q033.mp3', 'p3-032-034.mp3'], ['q034.mp3', 'p3-032-034.mp3'],
  ]);
  const old = E.signature('tai-lieu/s/q032.mp3', stale[0].texts);
  assert.equal(old, E.signature('tai-lieu/s/q032.mp3', plain(E.segmentsFromTranscript([CONV])).map((x) => x.text)));
  // Part 2 (không đoạn) và đoạn không có băng: không phải bài nhầm
  assert.ok(!stale.some((x) => /q007|q071/.test(x.audio)));
});

test('luyen-chep-2: tab buổi học nhận ra bài chép cũ ghép nhầm băng, giữ nguyên bản ghi, và mời tạo lại bài đúng', () => {
  const { T, st } = loadPage();
  const ses = T.sessions.create(st, { date: '2026-12-19', title: 'Đề X' });
  st.exercises.push({ ...JSON.parse(JSON.stringify(deck())), id: 'e1', sessionId: ses.id });
  const texts = plain(T.dictation.segmentsFromTranscript([CONV])).map((x) => x.text);
  // Bài do bản cũ tạo: tệp là băng đọc câu hỏi của câu 32
  const old = T.dictations.add(st, { title: 'Câu 32 · Đề X', sessionId: ses.id, source: { kind: 'file' }, media: { kind: 'audio', path: 'tai-lieu/s/q032.mp3' }, segments: texts.map((t, i) => ({ i, start: i, end: i + 1, text: t })) });
  const snapshot = JSON.stringify(old);
  const S = T.dictationSession;
  assert.deepEqual([...S.staleIds(st, ses)], [old.id]);
  const cands = S.candidates(st, ses);
  const p3 = cands.find((c) => c.src.nos.includes(32));
  assert.equal(p3.src.audio, 'tai-lieu/s/p3-032-034.mp3');
  assert.equal(p3.exists, false, 'bài đúng chưa có: vẫn cho tạo');
  const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
  const out = text(tab.render({ state: st, session: ses }));
  assert.match(out, /Nghe nhầm băng/);
  assert.match(out, /Tạo lại bài ở dưới rồi xoá bài này/);
  assert.equal(JSON.stringify(st.dictations[0]), snapshot, 'không sửa bản ghi của người học');
});

test('luyen-chep-15: danh sách tạo bài gom theo đề (thu gọn) rồi theo Part', () => {
  const { T, st } = loadPage();
  const ses = T.sessions.create(st, { date: '2026-12-19', title: 'Hai đề' });
  for (const n of [1, 2]) st.exercises.push({ ...JSON.parse(JSON.stringify(deck())), id: `e${n}`, title: `Đề ${n}`, sessionId: ses.id });
  const tab = T.registry.sessionSections().find((x) => x.id === 'dictation');
  const html = String(tab.render({ state: st, session: ses }));
  const groups = html.match(/<details class="dict-group"[^>]*>/g) || [];
  assert.equal(groups.length, 2, 'một nhóm cho mỗi đề');
  assert.ok(groups.every((g) => !/\sopen/.test(g)), 'nhiều đề: thu gọn sẵn');
  assert.match(text(html), /Đề 1 3 bài/);
  assert.match(text(html), /Part 2 · 1 bài/);
  assert.match(text(html), /Part 3 · 1 bài/);
  // Một đề duy nhất: mở sẵn
  st.exercises.pop();
  const one = String(tab.render({ state: st, session: ses }));
  assert.match(one.match(/<details class="dict-group"[^>]*>/)[0], /\sopen/);
});

const pct = (ref, typed) => Math.round(E.compare(ref, typed).score.ratio * 100);
const PASS = Math.round(E.PARAMS.PASS * 100);

test('luyen-chep-10: giờ chẵn có hay không o\'clock, có hay không :00 đều đúng', () => {
  for (const [ref, typed] of [
    ['The meeting is at 6:00 p.m.', 'The meeting is at 6 pm'],
    ['The meeting is at 6:00 p.m.', 'The meeting is at six pm'],
    ['The meeting is at 6 p.m.', 'The meeting is at 6:00 pm'],
    ['It starts at ten A.M.', 'It starts at 10:00 am'],
    ["It ends at six o'clock.", 'It ends at 6:00.'],
    ['It ends at 6:00.', "It ends at six o'clock."],
    ["It ends at six o'clock sharp.", 'It ends at six sharp.'],
    ['It ends at nine thirty.', 'It ends at 9:30.'],
  ]) assert.ok(pct(ref, typed) >= PASS, `${ref} / ${typed}: ${pct(ref, typed)}%`);
});

test('luyen-chep-10: năm đọc hai nửa, tiền lẻ đủ chữ, số đọc từng chữ số', () => {
  for (const [ref, typed] of [
    ['It opened in 2026.', 'It opened in twenty twenty-six.'],
    ['It opened in twenty twenty-six.', 'It opened in 2026.'],
    ['It opened in 1999.', 'It opened in nineteen ninety-nine.'],
    ['It opened in 2010.', 'It opened in twenty ten.'],
    ['It opened in 2005.', 'It opened in twenty oh five.'],
    ['The fee is $3.50.', 'The fee is three dollars and fifty cents.'],
    ['The fee is three dollars and fifty cents.', 'The fee is $3.50.'],
    ['The fee is $12.05.', 'The fee is twelve dollars and five cents.'],
    ['The fee is $1.05.', 'The fee is one dollar and five cents.'],
    ['Go to room 204.', 'Go to room two oh four.'],
    ['Go to room two oh four.', 'Go to room 204.'],
    ['Go to room 204.', 'Go to room two zero four.'],
    ['Call 555-1234 today.', 'Call five five five one two three four today.'],
    ['Call five five five one two three four today.', 'Call 555-1234 today.'],
    ['Call 555-1234 today.', 'Call 555 1234 today.'],
  ]) assert.ok(pct(ref, typed) >= PASS, `${ref} / ${typed}: ${pct(ref, typed)}%`);
});

test('luyen-chep-10: gần đúng thì vẫn sai (không nâng điểm cho đáp án sai)', () => {
  for (const [ref, typed] of [
    ['The meeting is at 6:00 p.m.', 'The meeting is at 6 am'],
    ['The meeting is at 6:00 p.m.', 'The meeting is at 5 pm'],
    ['The meeting is at 6 p.m.', 'The meeting is at 6:30 pm'],
    ['It opened in 2026.', 'It opened in twenty twenty-five.'],
    ['It opened in 2026.', 'It opened in twenty twenty-six six.'],
    ['It opened in 2026.', 'It opened in twenty six.'],
    ['It opened in 2026.', 'It opened in twenty sixty-two.'],
    ['It opened in 2005.', 'It opened in twenty five.'],
    ['The fee is $3.50.', 'The fee is three dollars and forty cents.'],
    ['The fee is $3.50.', 'The fee is three dollars.'],
    ['The fee is $3.50.', 'The fee is two dollars and fifty cents.'],
    ['The fee is $3.05.', 'The fee is three dollars and fifty cents.'],
    ['Go to room 204.', 'Go to room two oh five.'],
    ['Go to room 204.', 'Go to room two four.'],
    ['Go to room 204.', 'Go to room four oh two.'],
    ['Call 555-1234 today.', 'Call five five five one two three today.'],
    ['Call 555-1234 today.', 'Call five five five one two four three today.'],
    ['We hired 25 people.', 'We hired 2 5 people.'],
    ['We hired 105 people.', 'We hired 10 5 people.'],
    ['The fee is 250 dollars.', 'The fee is two fifty dollars.'],
  ]) assert.ok(pct(ref, typed) < PASS, `${ref} / ${typed}: ${pct(ref, typed)}%`);
});

test('luyen-chep-10: o\'clock bỏ đi vẫn không che lỗi khác; từ khác vẫn bị trừ', () => {
  const c = E.compare('The meeting is at 6:00 p.m. sharp.', 'The meeting is at 6 pm.');
  assert.equal(c.score.missing, 1, 'thiếu từ sharp vẫn bị tính');
  assert.ok(c.score.ratio < 1);
  assert.deepEqual(plain(E.normalize('3:00p.m.')), ['3', 'oclock', 'pm'], 'chuẩn hoá giữ nguyên, chỉ việc chấm bỏ qua oclock');
});

// ---------- Trình duyệt thật (Chromium + Playwright): bỏ qua khi máy không có ----------
import os from 'node:os';
import { open as openBrowser } from './khung-chung-trinh-duyet.mjs';
import { createStaticServer } from '../serve.mjs';

const browserHandle = await openBrowser();
const skipBrowser = browserHandle ? false : 'không có Chromium hoặc Playwright';
let staticSrv = null;
let base = '';
async function baseUrl() {
  if (base) return base;
  staticSrv = createStaticServer({ port: 0 });
  await new Promise((r) => staticSrv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${staticSrv.address().port}`;
  return base;
}
import { after } from 'node:test';
after(async () => {
  try { if (browserHandle) await browserHandle.close(); } catch { /* bỏ qua */ }
  try { if (staticSrv) await new Promise((r) => staticSrv.close(r)); } catch { /* bỏ qua */ }
});

/** Trang Nhịp sạch (localStorage mới) kèm bài chép giọng máy `n` câu; trả { page, id, errors }. */
async function pageWithDictation(sentences) {
  const page = await browserHandle.page({ width: 1100, height: 800 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message || e)));
  await page.goto(`${await baseUrl()}/index.html#/dictation`);
  await page.waitForFunction(() => window.TA && TA.store && TA.dictations);
  const id = await page.evaluate((sents) => {
    let rec;
    TA.store.update((s) => { rec = TA.dictations.add(s, { title: 'Bài thử', segments: sents.map((t) => ({ text: t })) }); });
    return rec.id;
  }, sentences);
  return { page, id, errors };
}
const typeAndCheck = async (page, value) => {
  await page.fill('[data-typed]', value);
  await page.click('[data-action="check"]');
};

test('luyen-chep-9: rời trang giữa lượt rồi quay lại từ danh sách, làm tới câu cuối, vẫn thấy màn kết quả và không báo lỗi ngầm', { skip: skipBrowser }, async () => {
  const { page, id, errors } = await pageWithDictation(['The shipment was delayed.', 'Please call the caterer.']);
  try {
    await page.goto(`${await baseUrl()}/index.html#/dictation/${id}`);
    await page.click('[data-start] button[type="submit"], [data-start] .btn--primary');
    await typeAndCheck(page, 'The shipment was delayed.');
    await page.click('[data-action="next"]');
    await page.waitForSelector('[data-typed]');
    // Rời sang danh sách rồi bấm lại bài (địa chỉ không có ?i=)
    await page.goto(`${await baseUrl()}/index.html#/dictation`);
    await page.waitForSelector('a[href="#/dictation/' + id + '"]');
    await page.click('a[href="#/dictation/' + id + '"]');
    await page.waitForSelector('[data-typed]');
    await typeAndCheck(page, 'Please call the caterer.');
    await page.click('[data-action="next"]');
    await page.waitForSelector('a[data-action="leave"]');
    const body = await page.innerText('main');
    assert.match(body, /Về bài chép/);
    assert.match(body, /100%|Xong/);
    assert.deepEqual(errors, [], 'không có lỗi ngầm');
  } finally { await page.close(); }
});

test('luyen-chep-9: quay lại từ danh sách rồi bấm Thoát (có câu đã chép) vẫn hiện kết quả lượt', { skip: skipBrowser }, async () => {
  const { page, id, errors } = await pageWithDictation(['The shipment was delayed.', 'Please call the caterer.']);
  try {
    await page.goto(`${await baseUrl()}/index.html#/dictation/${id}`);
    await page.click('[data-start] button[type="submit"], [data-start] .btn--primary');
    await typeAndCheck(page, 'The shipment was delayed');
    await page.goto(`${await baseUrl()}/index.html#/dictation`);
    await page.click('a[href="#/dictation/' + id + '"]');
    await page.waitForSelector('[data-action="quit"]');
    await page.click('[data-action="quit"]');
    await page.click('.modal button:has-text("Thoát"), [role="dialog"] button:has-text("Thoát"), dialog button:has-text("Thoát")');
    await page.waitForSelector('a[data-action="leave"]');
    assert.match(await page.innerText('main'), /Về bài chép/);
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('luyen-chep-11: đang nghe bản ghi cũ mà bấm Nghe câu hoặc Ghi âm thì bản ghi dừng', { skip: skipBrowser }, async () => {
  const { page, id, errors } = await (async () => {
    const page = await browserHandle.page({ width: 1100, height: 800 });
    // Mic và trình ghi giả; Audio giả đếm số bản đang phát
    await page.addInitScript(() => {
      window.__playing = new Set();
      window.Audio = class { constructor(u) { this.u = u; this.paused = true; } play() { this.paused = false; window.__playing.add(this); return Promise.resolve(); } pause() { this.paused = true; window.__playing.delete(this); } };
      const tracks = [{ stop() {} }];
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({ getTracks: () => tracks }) }, configurable: true });
      window.MediaRecorder = class { constructor() { this.mimeType = 'audio/webm'; } start() {} stop() { this.ondataavailable({ data: new Blob(['x'], { type: 'audio/webm' }), }); this.onstop(); } };
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e.message || e)));
    await page.goto(`${await baseUrl()}/index.html#/dictation`);
    await page.waitForFunction(() => window.TA && TA.store && TA.dictations);
    const id = await page.evaluate(() => { let r; TA.store.update((s) => { r = TA.dictations.add(s, { title: 'Bài thử', segments: [{ text: 'The shipment was delayed.' }, { text: 'Please call the caterer.' }] }); }); return r.id; });
    return { page, id, errors };
  })();
  try {
    await page.goto(`${await baseUrl()}/index.html#/dictation/${id}`);
    await page.click('[data-start] button[type="submit"]');
    await typeAndCheck(page, 'The shipment was delayed.');
    await page.click('[data-action="shadow-one"]');
    // Ghi một bản rồi nghe lại
    const record = async () => {
      await page.click('[data-shadow-rec]');
      await page.waitForFunction(() => document.querySelector('[data-shadow-rec]').textContent.includes('Dừng ghi'));
      await page.click('[data-shadow-rec]');
      await page.waitForSelector('[data-shadow-listen]');
    };
    await record();
    const playing = () => page.evaluate(() => window.__playing.size);
    await page.click('[data-shadow-listen]');
    assert.equal(await playing(), 1, 'đang nghe bản ghi');
    await page.click('[data-shadow-play]');
    assert.equal(await playing(), 0, 'bấm Nghe câu: bản ghi dừng');
    await page.click('[data-shadow-listen]');
    assert.equal(await playing(), 1);
    await page.click('[data-shadow-rec]');
    assert.equal(await playing(), 0, 'bấm Ghi âm: bản ghi dừng');
    assert.deepEqual(errors, []);
  } finally { await page.close(); }
});

test('luyen-chep-15: buổi có 10 đề (1000 câu nghe) thì tab Chép chính tả ngắn gọn, mỗi đề một nhóm thu gọn, mở ra thấy theo Part; không tràn ngang ở 375 px', { skip: skipBrowser }, async () => {
  const page = await browserHandle.page({ width: 1100, height: 800 });
  try {
    await page.goto(`${await baseUrl()}/index.html#/dictation`);
    await page.waitForFunction(() => window.TA && TA.store && TA.dictations);
    const sid = await page.evaluate(() => {
      const mk = (t) => {
        const qs = []; const ps = [];
        for (let n = 1; n <= 100; n++) {
          const part = n <= 6 ? '1' : n <= 31 ? '2' : n <= 70 ? '3' : '4';
          const q = { id: `q${n}`, no: n, part, audio: `tai-lieu/x/t${t}-q${n}.mp3`, transcript: `Line ${n} of test ${t}. Something is said here.` };
          if (part === '3' || part === '4') {
            const g = Math.floor((n - (part === '3' ? 32 : 71)) / 3);
            q.passage = `p${part}-${g}`;
            q.transcript = `W: Conversation ${part}-${g} in test ${t}. M: Yes, I agree with that.`;
            if (!ps.find((p) => p.id === q.passage)) ps.push({ id: q.passage, audio: `tai-lieu/x/t${t}-${q.passage}.mp3` });
          }
          qs.push(q);
        }
        return { id: `ex${t}`, title: `ETS Test ${t}`, kind: 'self', scope: 'L', passages: ps, questions: qs };
      };
      let sid;
      TA.store.update((s) => {
        const ses = TA.sessions.create(s, { date: '2026-12-19', title: 'Đề ETS' });
        sid = ses.id;
        for (let t = 1; t <= 10; t++) s.exercises.push({ ...mk(t), sessionId: ses.id });
      });
      return sid;
    });
    await page.goto(`${await baseUrl()}/index.html#/session/${sid}?tab=dictation`);
    await page.waitForSelector('details.dict-group');
    const info = await page.evaluate(() => ({
      groups: document.querySelectorAll('details.dict-group').length,
      open: document.querySelectorAll('details.dict-group[open]').length,
      h: document.documentElement.scrollHeight,
      rows: document.querySelectorAll('.dict-cand').length,
    }));
    assert.equal(info.groups, 10);
    assert.equal(info.open, 0);
    assert.ok(info.h < 2500, `trang cao ${info.h}px`);
    // Mở một đề: thấy Part 1–4 và các dòng của đề đó; đề khác vẫn gọn
    await page.click('details.dict-group >> nth=2 >> summary');
    const after = await page.evaluate(() => ({
      heads: [...document.querySelectorAll('details.dict-group[open] .dict-group__head')].map((e) => e.textContent.trim()),
      rows: document.querySelectorAll('details.dict-group[open] .dict-cand').length,
    }));
    assert.equal(after.heads.length, 4);
    assert.match(after.heads[0], /^Part 1/);
    assert.ok(after.rows > 0 && after.rows < 100);
    // Điện thoại: không cuộn ngang
    await page.setViewportSize({ width: 375, height: 800 });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 0, `tràn ngang ${over}px`);
  } finally { await page.close(); }
});
