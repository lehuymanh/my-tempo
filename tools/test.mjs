/**
 * Bộ kiểm thử (node --test tools/test.mjs) — không cần trình duyệt.
 * Nạp các tệp js/core + js/domain vào một ngữ cảnh vm giả lập `window`,
 * kiểm tra thuật toán ôn tập, đồng bộ nội dung, bảo mật template, và toàn bộ content/.
 * Công cụ nội dung (tools/) được chạy thử trên một bản sao tạm của dự án.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import http from 'node:http';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Lệnh vocab tự kiểm tra chính tả (PowerShell, ~1 giây mỗi lần): tắt trong bộ test này; tools/tests/words.test.mjs kiểm riêng
process.env.NHIP_NO_SPELL ??= '1';
import {
  ROOT, PATHS, loadAll, check, compile, parseVocabText, slugify, realDate, readJSON,
  parseAnswerKey, applyAnswers, guessDate, formatJSON, TRO_LY_PREFIX, vocabRowProblem, duplicateKeys, COPY_MARKER,
  sessionStats, closestExamples, hash as contentHash, DICTATION_MEDIA_EXT,
} from './lib/content.mjs';
import { readZip, writeZip } from './lib/zip.mjs';
import { docxToMarkdown } from './lib/docx.mjs';

// Cùng thứ tự với index.html (test "index.html nạp đủ mọi tệp js/" kiểm tra điều này)
const FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/motion.js', 'js/core/sw.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/known-words.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/notes.js',
  ...(fs.existsSync(path.join(ROOT, 'js/domain/mermaid-lite.js')) ? ['js/domain/mermaid-lite.js'] : []),
  'js/domain/mindmap-edit.js',
  'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/sample-exam.js', 'js/domain/seed.js', 'js/domain/first-session.js', 'js/domain/exam.js', 'js/domain/exam-script.js', 'js/domain/brit-am.js', 'js/domain/dictation-engine.js', 'js/domain/typing.js', 'js/domain/dict-rank.js', 'js/domain/dict.js', 'js/domain/known-probe.js', 'js/domain/vocab-packs.js', 'js/domain/visual-dict.js', 'js/domain/contexts.js', 'js/domain/harvest.js', 'js/domain/reading-aid.js', 'js/domain/vocab-quiz.js', 'js/domain/subtitles.js', 'js/domain/sw.js', 'js/domain/sw-guide.js', 'js/domain/sw-marker.js', 'js/domain/sw-queue.js',
];

const RUN = new WeakMap(); // TA → hàm chạy thêm mã trong cùng ngữ cảnh vm

function loadApp({ files = FILES, window: win = {}, globals = {} } = {}) {
  const window = { addEventListener() {}, TA_CONTENT: null, ...win };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, ...globals,
  });
  const run = (src, filename) => vm.runInContext(src, ctx, { filename });
  for (const f of files) run(fs.readFileSync(path.join(ROOT, f), 'utf8'), f);
  RUN.set(window.TA, run);
  return window.TA;
}

const LOC = { hash: '' }; // location giả cho router.parseHash
const TA = loadApp({ globals: { location: LOC } });
const U = TA.util;
U.readFileAsText = async (o) => JSON.stringify(o); // backup.parse nhận đối tượng thay cho File
const clone = (o) => JSON.parse(JSON.stringify(o));
const text = (safe) => String(safe).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

// ---------- SM-2 ----------
test('SM-2: Được liên tiếp cho 1 → 6 → 15 ngày, hệ số dễ giữ 2,5', () => {
  const sm2 = TA.srs.algorithms.sm2;
  let s = TA.srs.newSrs('2026-01-01');
  s = sm2.schedule(s, 3, '2026-01-01'); assert.equal(s.interval, 1);
  s = sm2.schedule(s, 3, s.due); assert.equal(s.interval, 6);
  s = sm2.schedule(s, 3, s.due); assert.equal(s.interval, 15);
  assert.equal(s.ease, 2.5);
  assert.equal(s.reps, 3);
});

test('SM-2: Quên → học lại từ đầu (1 ngày), giữ nguyên hệ số dễ, tăng lapses', () => {
  const sm2 = TA.srs.algorithms.sm2;
  const s0 = { ...TA.srs.newSrs('2026-01-01'), reps: 4, interval: 30, ease: 2.2, last: '2026-01-01' };
  const s = sm2.schedule(s0, 1, '2026-02-01');
  assert.equal(s.interval, 1);
  assert.equal(s.reps, 0);
  assert.equal(s.ease, 2.2);
  assert.equal(s.lapses, 1);
  assert.equal(s.due, '2026-02-02');
});

test('SM-2: hệ số dễ không xuống dưới 1,3', () => {
  const sm2 = TA.srs.algorithms.sm2;
  let s = { ...TA.srs.newSrs('2026-01-01'), reps: 2, interval: 6, last: '2026-01-01' };
  for (let i = 0; i < 30; i++) s = sm2.schedule(s, 2, s.due);
  assert.equal(s.ease, 1.3);
});

test('SM-2: khoảng xem trước tăng dần Quên ≤ Khó ≤ Được < Dễ ở mọi trạng thái', () => {
  const state = { settings: { srsAlgorithm: 'sm2' } };
  const states = [
    TA.srs.newSrs('2026-01-01'),
    { ...TA.srs.newSrs(), reps: 1, interval: 1, last: '2026-01-01' },
    { ...TA.srs.newSrs(), reps: 2, interval: 6, last: '2026-01-01' },
    { ...TA.srs.newSrs(), reps: 5, interval: 40, ease: 1.3, last: '2026-01-01' },
    { ...TA.srs.newSrs(), reps: 3, interval: 12, ease: 2.9, last: '2026-01-01' },
    // Từ khó sau vài lần Quên rồi Khó (F64): Dễ từng bằng Được
    { ...TA.srs.newSrs(), reps: 2, interval: 2, ease: 1.3, last: '2026-01-01' },
    { ...TA.srs.newSrs(), reps: 2, interval: 2, ease: 1.48, last: '2026-01-01' },
  ];
  for (const srs of states) {
    const p = TA.srs.preview({ srs }, state, '2026-03-01');
    assert.ok(p[1] <= p[2] && p[2] <= p[3] && p[3] < p[4], JSON.stringify({ srs, p }));
  }
});

test('SM-2: thứ tự Quên ≤ Khó ≤ Được < Dễ đúng trên cả lưới trạng thái (F64)', () => {
  const state = { settings: { srsAlgorithm: 'sm2' } };
  const bad = [];
  for (let reps = 0; reps <= 5; reps++) {
    for (let interval = 0; interval <= 40; interval++) {
      for (let e = 130; e <= 300; e++) {
        const srs = { ...TA.srs.newSrs('2026-01-01'), reps, interval, ease: e / 100, last: reps > 0 ? '2026-01-01' : null };
        const p = TA.srs.preview({ srs }, state, '2026-03-01');
        if (!(p[1] <= p[2] && p[2] <= p[3] && p[3] < p[4])) bad.push(JSON.stringify({ reps, interval, ease: e / 100, p }));
      }
    }
  }
  assert.deepEqual(bad.slice(0, 5), []);
});

// ---------- Hàng đợi ----------
test('Hàng đợi: bỏ qua từ mới có ngày trong tương lai, tôn trọng giới hạn từ mới/ngày', () => {
  const s = TA.store.defaults();
  s.settings.dailyNewLimit = 2;
  for (let i = 0; i < 5; i++) TA.vocab.add(s, { word: `w${i}`, meaning: 'x', date: '2026-01-01' });
  TA.vocab.add(s, { word: 'future', meaning: 'x', date: '2026-12-31' });
  const q = TA.srs.buildQueue(s, { today: '2026-01-05' });
  assert.equal(q.fresh.length, 2);
  assert.ok(!q.fresh.some((c) => c.word === 'future'));
  assert.equal(q.totalNew, 5);
});

test('Hàng đợi: từ mới chưa có nghĩa chưa vào ôn tập (F82)', () => {
  const s = TA.store.defaults();
  TA.vocab.add(s, { word: 'postpone', meaning: '', date: '2026-09-20' });
  TA.vocab.add(s, { word: 'agenda', meaning: 'chương trình', date: '2026-09-20' });
  const q = TA.srs.buildQueue(s, { today: '2026-09-24' });
  assert.deepEqual(clone(q.fresh.map((c) => c.word)), ['agenda']);
  assert.equal(q.totalNew, 1);
});

test('Trả lời thẻ ghi nhật ký và tổng hợp theo ngày', () => {
  const s = TA.store.defaults();
  const c = TA.vocab.add(s, { word: 'agenda', meaning: 'chương trình', date: '2026-01-01' });
  TA.srs.answer(s, c.id, 1, { today: '2026-01-01', seconds: 5 });
  TA.srs.answer(s, c.id, 3, { today: '2026-01-01', relearn: true, seconds: 3 });
  assert.equal(s.daily['2026-01-01'].rv, 2);
  assert.equal(s.daily['2026-01-01'].ag, 1);
  assert.equal(s.daily['2026-01-01'].nw, 1);
  assert.equal(s.reviewLog.length, 2);
  assert.equal(c.srs.interval, 1, 'lượt học lại không đổi lịch');
});

// ---------- Tiện ích ----------
test('fold bỏ dấu tiếng Việt', () => {
  assert.equal(U.fold('Đường Hoàng Quốc Việt'), 'duong hoang quoc viet');
});

test('Ngày: tuần bắt đầu Thứ Hai, diffDays qua tháng', () => {
  assert.equal(U.startOfWeek('2026-09-24'), '2026-09-21');
  assert.equal(U.diffDays('2026-09-28', '2026-10-03'), 5);
  assert.equal(U.monthMatrix(2026, 8)[0][0], '2026-08-31');
});

test('Nhập nhiều từ: app và CLI đọc giống nhau (dòng "word - nghĩa", cột bảng tính, hàng tiêu đề, cột STT, loại từ viết đủ, IPA không có /…/, số thứ tự, Markdown)', () => {
  const rows = (list) => clone(list.map((x) => [x.word, x.meaning, x.pos || '', x.ipa || '', x.example || '']));
  // App (js/domain/vocab.js parseBulk, ô "Nhập nhiều từ") và CLI (tools/lib/content.mjs, lệnh vocab) dùng cùng một lõi
  const both = (t) => {
    const app = rows(TA.vocab.parseBulk(t));
    assert.deepEqual(rows(parseVocabText(t)), app, 'CLI (tools/lib/content.mjs) phải khớp app (js/domain/vocab.js)');
    return app;
  };
  assert.deepEqual(both([
    '# Buổi 9 — từ mới',
    'reimburse - hoàn trả',
    'agenda (n) /əˈdʒendə/ : chương trình nghị sự',
    'follow-up\ttheo dõi',
    'lean against - dựa vào',
    'agenda\t/əˈdʒendə/\tchương trình nghị sự',
    'invoice\thoá đơn\tPlease send the invoice.',
    'meet\t(v)\tgặp',
  ].join('\n')), [
    ['reimburse', 'hoàn trả', '', '', ''],
    ['agenda', 'chương trình nghị sự', 'n', '/əˈdʒendə/', ''],
    ['follow-up', 'theo dõi', '', '', ''],
    ['lean against', 'dựa vào', '', '', ''],
    ['agenda', 'chương trình nghị sự', '', '/əˈdʒendə/', ''],
    ['invoice', 'hoá đơn', '', '', 'Please send the invoice.'],
    ['meet', 'gặp', 'v', '', ''],
  ]);
  // Bảng tính có hàng tiêu đề, loại từ viết đủ, ví dụ ở cột cuối (trước đây: "Word = IPA", nghĩa "verb", mất câu ví dụ)
  assert.deepEqual(both('Word\tIPA\tPart of speech\tMeaning\tExample\r\naccommodate\t/əˈkɒmədeɪt/\tverb\tcung cấp chỗ ở\tThe hotel can accommodate 200 guests.\r\n'
    + 'itinerary\t/aɪˈtɪnəreri/\tnoun\tlịch trình\tPlease review the itinerary.'), [
    ['accommodate', 'cung cấp chỗ ở', 'v', '/əˈkɒmədeɪt/', 'The hotel can accommodate 200 guests.'],
    ['itinerary', 'lịch trình', 'n', '/aɪˈtɪnəreri/', 'Please review the itinerary.'],
  ]);
  assert.deepEqual(both('STT\tTừ vựng\tNghĩa\n1\tdespite\t/dɪˈspaɪt/\tprep\tmặc dù\ndespite\tdɪˈspaɪt\tgiới từ\tmặc dù\ngo ahead\tphrasal verb\ttiến hành\n'
    + 'invoice\tPlease send the invoice.\thoá đơn\nTừ - Nghĩa'), [
    ['despite', 'mặc dù', 'prep', '/dɪˈspaɪt/', ''], ['despite', 'mặc dù', 'prep', '/dɪˈspaɪt/', ''], ['go ahead', 'tiến hành', 'phr', '', ''],
    ['invoice', 'hoá đơn', '', '', 'Please send the invoice.'],
  ]);
  // Dòng do read in ra từ danh sách Word: số thứ tự, gạch đầu dòng, chữ đậm; /ipa/ và (pos) theo thứ tự nào cũng được
  assert.deepEqual(both('1. accommodate /əˈkɒmədeɪt/ (v) - cung cấp chỗ ở\n2. itinerary (n) - lịch trình\n- **reimburse**: hoàn tiền\n• venue (n) – địa điểm\n'
    + 'a) deadline - hạn chót\n24-hour - 24 giờ\n3D printer - máy in 3D\nset up (a meeting) - sắp xếp'), [
    ['accommodate', 'cung cấp chỗ ở', 'v', '/əˈkɒmədeɪt/', ''], ['itinerary', 'lịch trình', 'n', '', ''], ['reimburse', 'hoàn tiền', '', '', ''],
    ['venue', 'địa điểm', 'n', '', ''], ['deadline', 'hạn chót', '', '', ''], ['24-hour', '24 giờ', '', '', ''], ['3D printer', 'máy in 3D', '', '', ''],
    ['set up (a meeting)', 'sắp xếp', '', '', ''],
  ]);
  // Thẻ của app luôn có đủ trường (chuỗi rỗng khi thiếu)
  assert.deepEqual(clone(TA.vocab.parseBulk('venue - địa điểm')), [{ ipa: '', pos: '', example: '', word: 'venue', meaning: 'địa điểm' }]);
});

test('Nhập nhiều từ (CLI): bảng Markdown do read in ra, CSV; dòng sai cột bị chặn', () => {
  const rows = (t, o) => parseVocabText(t, o).map((x) => [x.word, x.meaning, x.pos || '', x.ipa || '', x.example || '']);
  // Bảng Markdown (read in ra) và CSV (Excel "CSV UTF-8", dấu , hoặc ;), có ngoặc kép
  assert.deepEqual(rows('| **Từ** | **Loại từ** | **Nghĩa** |\n| --- | --- | --- |\n| shipment | n | lô hàng |\n| renovation | n | sự cải tạo<br>sửa chữa |'),
    [['shipment', 'lô hàng', 'n', '', ''], ['renovation', 'sự cải tạo sửa chữa', 'n', '', '']]);
  assert.deepEqual(rows('Từ,Loại từ,Nghĩa\nshipment,n,lô hàng\nrenovation,n,"sự cải tạo, sửa chữa"', { csv: true }),
    [['shipment', 'lô hàng', 'n', '', ''], ['renovation', 'sự cải tạo, sửa chữa', 'n', '', '']]);
  assert.deepEqual(rows('shipment;n;lô hàng\ntake over - tiếp quản, đảm nhận'), [['shipment', 'lô hàng', 'n', '', ''], ['take over', 'tiếp quản, đảm nhận', '', '', '']]);
  // Dòng ghi chú có một dấu phẩy không bị tách như CSV (không thành từ "(cô gửi")
  assert.deepEqual(rows('(cô gửi, học trước cho buổi tới)'), [['(cô gửi, học trước cho buổi tới)', '', '', '', '']]);
  // Dòng vẫn sai cột thì lệnh vocab dừng lại (vocabRowProblem), không ghi thẻ rác
  assert.equal(vocabRowProblem({ word: 'agenda', meaning: 'chương trình' }), '');
  for (const r of [{ word: 'despite', meaning: '' }, { word: '1', meaning: 'despite' }, { word: 'Word', meaning: 'IPA' }, { word: 'meet', meaning: 'verb' },
    { word: '- **reimburse**', meaning: 'hoàn tiền' }, { word: 'agenda /əˈdʒendə/', meaning: 'chương trình' }, { word: '(cô gửi', meaning: 'học trước)' }]) {
    assert.ok(vocabRowProblem(r), JSON.stringify(r));
  }
  assert.equal(vocabRowProblem({ word: 'set up (a meeting)', meaning: 'sắp xếp' }), '');
});

test('Câu ví dụ: đánh dấu từ mà không cắt vỡ ký tự đã escape (F68)', () => {
  assert.equal(String(TA.vocab.highlight('a "quote" here', 'quote')), 'a &quot;<mark>quote</mark>&quot; here');
  assert.equal(String(TA.vocab.highlight('<b> & x', '')), '&lt;b&gt; &amp; x');
  assert.equal(String(TA.vocab.highlight("It is five o'clock.", "o'clock")), 'It is five <mark>o&#39;clock</mark>.');
  assert.ok(!String(TA.vocab.highlight('<img src=x onerror=alert(1)> amp', 'amp')).includes('<img'));
});

test('Loại lỗi mặc định theo phạm vi bài dùng chung một chỗ (F83)', () => {
  const t = TA.toeic.defaultErrorType;
  for (const s of ['1', '4', 'L', 3]) assert.equal(t(s), 'listening', String(s));
  for (const s of ['5', '6', 'R', 'mix', 'full', undefined]) assert.equal(t(s), 'grammar', String(s));
  assert.equal(t('7'), 'reading');
});

// ---------- Bảo mật template ----------
test('html`` escape dữ liệu người dùng', () => {
  const out = String(TA.h.html`<p>${'<img src=x onerror=alert(1)>'}</p>`);
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img'));
});

test('Markdown: escape HTML và vô hiệu hoá javascript: URL', () => {
  const out = String(TA.markdown.render('<script>alert(1)</script>\n[x](javascript:alert(1))\n**đậm** ==sáng==\n| a | b |\n| --- | --- |\n| 1 | 2 |'));
  assert.ok(!out.includes('<script>'));
  assert.ok(!/href="javascript:/i.test(out));
  assert.ok(out.includes('<strong>đậm</strong>'));
  assert.ok(out.includes('<mark>sáng</mark>'));
  assert.ok(out.includes('<table>'));
});

test('Markdown: danh sách đánh số giữ số câu, bảng có hàng tiêu đề', () => {
  const R = (s) => String(TA.markdown.render(s));
  assert.ok(R('3. a\n4. b').includes('<ol start="3">'));
  assert.equal((R('1. A\n\n2. B\n\n3. C').match(/<ol/g) || []).length, 1);
  assert.equal((R('1. A\n\n2. B\n\n3. C').match(/<li>/g) || []).length, 3);
  assert.equal(R('101. Q\n   (A) x\n   (B) y\n102. R'), '<ol start="101"><li>Q<br>(A) x<br>(B) y</li><li>R</li></ol>');
  const nested = R('1. item\n   - sub\n2. next');
  assert.ok(nested.includes('<ul><li>sub</li></ul>') && nested.includes('<ol start="2">'));
  const table = R('| a | b |\n|---|:-:|\n| 1 | 2 |');
  assert.ok(table.includes('<thead>') && !table.includes('---'));
  // "---" ngay dưới dòng chữ (Part 7 đoạn kép) là đường kẻ, không phải chữ nối vào đoạn
  const hr = R('Best regards,\nLaura Mills\n---\n### Văn bản 2');
  assert.ok(hr.includes('<hr>') && !hr.includes('<br>---'), hr);
  assert.ok(R('A\n***\nB').includes('<hr>'));
  assert.ok(!R('foo\n--- not hr').includes('<hr>'));
});

test('Router: hash có % lẻ hoặc liên kết trong trang không làm sập router', () => {
  const at = (h) => { LOC.hash = h; return clone(TA.router.parseHash()); };
  assert.deepEqual(at('#/vocab?q=50%'), { path: '/vocab', query: { q: '50%' }, anchor: '' });
  assert.deepEqual(at('#app-main'), { path: '/', query: {}, anchor: 'app-main' });
  assert.deepEqual(at('#/settings#lich-lop'), { path: '/settings', query: {}, anchor: 'lich-lop' });
  assert.equal(at('#/session/%E0%A4%A').path, '/session/%E0%A4%A');
  assert.equal(at('').path, '/');
  LOC.hash = '';
});

// ---------- Kho dữ liệu, sao lưu ----------
test('Schema 2: giao diện sáng là mặc định; "system" cũ chuyển sang "light"', () => {
  assert.equal(TA.store.SCHEMA, 4); // bản 3: FSRS (tools/tests/app-v2.test.mjs); bản 4: chép chính tả, thi thử, từ điển
  assert.equal(TA.store.defaultSettings().theme, 'light');
  assert.equal(TA.store.defaults().settings.theme, 'light');
  assert.equal(TA.store.migrate({ version: 1, settings: { theme: 'system' } }).settings.theme, 'light');
  assert.equal(TA.store.migrate({ version: 1, settings: { theme: 'dark' } }).settings.theme, 'dark');
  const m = TA.store.migrate({ settings: {} });
  assert.equal(m.settings.theme, 'light');
  assert.equal(m.version, TA.store.SCHEMA);
  // Đã ở schema 2: người học tự chọn "Theo hệ thống" thì giữ nguyên
  assert.equal(TA.store.migrate({ version: 2, settings: { theme: 'system' } }).settings.theme, 'system');
});

test('Migrate bổ sung trường thiếu của dữ liệu cũ', () => {
  const m = TA.store.migrate({ version: 1, settings: { targetScore: 800 }, sessions: [] });
  assert.equal(m.settings.targetScore, 800);
  assert.equal(m.settings.dailyNewLimit, 15);
  assert.ok(Array.isArray(m.vocab));
  assert.ok(Array.isArray(m.contentIgnore));
});

test('Sao lưu hỏng bị từ chối trước khi hỏi; dữ liệu hỏng được lọc khi nạp (F21)', async () => {
  for (const k of ['sessions', 'vocab', 'exercises', 'reviewLog']) {
    assert.equal(TA.store.migrate({ [k]: [null, 1, [], { id: 'a' }] })[k].length, 1, k);
  }
  const parse = (data) => TA.backup.parse({ app: 'nhip-toeic', schema: 1, data });
  await assert.rejects(parse({ sessions: [null], vocab: [], exercises: [] }), /buổi học/);
  await assert.rejects(parse({ sessions: [], reviewLog: [3] }), /nhật ký ôn/);
  await assert.rejects(parse({ vocab: [{ word: 'thiếu id' }] }), /từ vựng/);
  await assert.rejects(parse([]), /hỏng/);
  await assert.rejects(TA.backup.parse({ app: 'khac', data: {} }), /không phải bản sao lưu/);
  await assert.rejects(TA.backup.parse({ app: 'nhip-toeic', schema: 99, data: {} }), /phiên bản mới hơn/);
  const ok = await parse(clone(TA.seed.build('2026-09-24')));
  assert.ok(ok.summary.sessions > 0);
  assert.ok(ok.summary.vocab > 0);
});

// ---------- Bản dữ liệu 4: chép chính tả, thi thử, từ điển ----------
test('Bản 4: mảng dictations, cài đặt chép chính tả, thi thử, từ điển; dữ liệu bản 3 giữ nguyên; giá trị hỏng về mặc định', () => {
  const d = TA.store.defaults();
  assert.deepEqual(clone(d.dictations), []);
  assert.deepEqual(clone(d.settings.dictation), { speed: 1, mode: 'full', hints: true, showVideo: false });
  assert.deepEqual(clone(d.settings.exam), { showEstimate: true, scaleTable: 'pltmax-2024', strict: true });
  assert.deepEqual(clone(d.settings.dict), { online: false, autoLookup: false, fillMode: 'vi' });
  const v3 = {
    version: 3, meta: { createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-30T00:00:00.000Z' },
    settings: { name: 'Hiếu', srsAlgorithm: 'fsrs', extraCard: 'rev', speech: { accent: 'uk', speed: 0.8 } },
    sessions: [{ id: 's1', date: '2026-09-25', status: 'done' }],
    vocab: [{ id: 'w1', word: 'agenda', meaning: 'chương trình', date: '2026-09-25', srs: { due: '2026-10-01', reps: 2, last: '2026-09-28' } }],
    exercises: [{ id: 'e1', title: 'BT', scope: '5', status: 'done', correct: 8, total: 10, examRun: { idx: 3 } }],
    reviewLog: [{ t: 1, c: 'w1', g: 3 }], daily: { '2026-09-28': { rv: 1 } }, contentSync: { hash: 'h', at: null }, contentIgnore: ['v:x:y'],
  };
  const m = TA.store.migrate(clone(v3));
  assert.equal(m.version, 4);
  assert.deepEqual(clone(m.dictations), []);
  for (const k of ['meta', 'sessions', 'vocab', 'exercises', 'reviewLog', 'daily', 'contentSync', 'contentIgnore']) assert.deepEqual(clone(m[k]), v3[k], k);
  assert.deepEqual([m.settings.name, m.settings.extraCard, m.settings.speech.accent, m.settings.speech.speed], ['Hiếu', 'rev', 'uk', 0.8]);
  for (const k of ['dictation', 'exam', 'dict']) assert.deepEqual(clone(m.settings[k]), clone(d.settings[k]), k);
  assert.deepEqual(clone(TA.store.migrate(clone(m))), clone(m), 'chạy lại trên bản 4 không đổi gì');
  const raw = TA.store.migrations[4]({ settings: { dict: [] } });
  assert.deepEqual([clone(raw.dictations), clone(raw.settings.dict), raw.settings.dictation.mode], [[], { online: false, autoLookup: false, fillMode: 'vi' }, 'full']);
  // Giá trị hỏng (sửa tay, bản lỗi) về mặc định; giá trị đúng giữ nguyên
  const bad = TA.store.migrate({ version: 4, settings: {
    dictation: { speed: 3, mode: 'karaoke', hints: 'yes', showVideo: 1 },
    exam: { showEstimate: 'no', scaleTable: '../bang', strict: null },
    dict: { online: 'true', autoLookup: 1 },
  } });
  assert.deepEqual(clone(bad.settings.dictation), { speed: 1, mode: 'full', hints: true, showVideo: false });
  assert.deepEqual(clone(bad.settings.exam), { showEstimate: true, scaleTable: 'pltmax-2024', strict: true });
  assert.deepEqual(clone(bad.settings.dict), { online: false, autoLookup: false, fillMode: 'vi' });
  const good = TA.store.migrate({ version: 4, settings: {
    dictation: { speed: '0.6', mode: 'cloze', hints: false, showVideo: true },
    exam: { showEstimate: false, scaleTable: 'ets-2025', strict: false },
    dict: { online: true, autoLookup: true },
  } });
  assert.deepEqual(clone(good.settings.dictation), { speed: 0.6, mode: 'cloze', hints: false, showVideo: true });
  assert.deepEqual(clone(good.settings.exam), { showEstimate: false, scaleTable: 'ets-2025', strict: false });
  assert.deepEqual(clone(good.settings.dict), { online: true, autoLookup: true, fillMode: 'vi' });
  assert.equal(TA.store.migrate({ dictations: [null, 1, [], { id: 'd1' }] }).dictations.length, 1, 'phần tử hỏng bị lọc như các mảng khác');
  assert.deepEqual(clone(TA.store.migrate({ version: 4, dictations: 'x' }).dictations), []);
});

test('Bài chép chính tả (TA.dictations): thêm, sửa, xoá; câu, tệp nghe được kiểm tra; mốc sửa và tiến độ là của người học', () => {
  const s = TA.store.defaults();
  const D = TA.dictations;
  const segs = [
    { start: 0, end: 3.1, text: 'Hi, Daniel. Did you get the quotes?', speaker: 'W' },
    { start: 3.1, end: 7.4, text: 'I did.', speaker: 'M', note: 'nối âm', confidence: 0.7 },
    { start: 7.4, end: 7.0, text: 'mốc sai' },
    { start: 8, end: 9, text: '   ' },
    { start: 9, end: 11.5, text: 'See you at six.' },
  ];
  const d = D.add(s, { title: 'Hội thoại 1', sessionId: 'ses_1', media: { path: 'tai-lieu/b/p3.mp3' }, segments: segs,
    summary: 'Tóm tắt', focus: [1, 3, 4, 9], tags: ['part-3', 'part-3', ''], level: 'vua' });
  assert.match(d.id, /^d_/);
  assert.deepEqual([clone(d.source), clone(d.media)], [{ kind: 'file' }, { kind: 'audio', path: 'tai-lieu/b/p3.mp3' }]);
  assert.deepEqual(clone(d.segments.map((x) => x.i)), [0, 1, 4], 'câu mốc sai, câu không có chữ bị bỏ; i giữ vị trí gốc');
  assert.deepEqual(clone(d.segments[1]), { i: 1, start: 3.1, end: 7.4, text: 'I did.', speaker: 'M', note: 'nối âm', confidence: 0.7 });
  assert.deepEqual([clone(d.focus), clone(d.tags)], [[1, 4], ['part-3']], 'câu trọng tâm ngoài bài bị bỏ');
  assert.deepEqual([d.summary, d.level, d.sessionId, clone(d.overrides), clone(d.progress)], ['Tóm tắt', 'vua', 'ses_1', {}, {}]);
  assert.equal(D.get(s, d.id), d);
  assert.deepEqual(clone(TA.sessions.dictationsOf(s, { id: 'ses_1' }).map((x) => x.id)), [d.id]);

  // Tiến độ: mỗi lần chép cộng 1 lần thử, giữ điểm cao nhất, cộng dồn gợi ý, từ sai của lần gần nhất
  assert.equal(D.setProgress(s, d.id, 2, { score: 1 }), null, 'câu 2 không có trong bài');
  assert.equal(D.setProgress(s, d.id, 1, { score: 2 }), null, 'điểm phải trong 0–1');
  D.setProgress(s, d.id, 1, { score: 0.5, hints: 2, wrong: ['did', 'did', ''], at: '2026-10-02T10:00:00.000Z' });
  const p = D.setProgress(s, d.id, '1', { score: 0.25, hints: 1, wrong: ['I'] });
  assert.deepEqual([p.tries, p.best, p.last, p.hints, clone(p.wrong)], [2, 0.5, 0.25, 3, ['I']]);
  assert.equal(d.progress[1], p);

  // Mốc, chữ người học sửa: không đụng text gốc; mốc sai bị từ chối; không còn gì sửa thì xoá mục
  assert.deepEqual(clone(D.setOverride(s, d.id, 0, { start: 0.2, text: 'Hi Daniel, did you get the quotes?' })), { start: 0.2, text: 'Hi Daniel, did you get the quotes?' });
  assert.equal(d.segments[0].text, 'Hi, Daniel. Did you get the quotes?');
  assert.equal(D.setOverride(s, d.id, 0, { start: 5 }), null, 'start phải nhỏ hơn end gốc (3,1)');
  assert.equal(D.setOverride(s, d.id, 0, { end: -1 }), null);
  assert.deepEqual(clone(D.setOverride(s, d.id, 0, { text: '' })), { start: 0.2 });
  assert.deepEqual(clone(D.setOverride(s, d.id, 0, { start: null })), {});
  assert.ok(!('0' in d.overrides));
  D.setOverride(s, d.id, 4, { end: 12 });

  // Sửa câu: mốc sửa, tiến độ, câu trọng tâm của câu không còn bị bỏ, phần còn lại giữ; trường rỗng bị bỏ
  assert.equal(D.update(s, d.id, { segments: d.segments.slice(0, 2).map((x) => ({ ...x })), summary: '' }), d);
  assert.deepEqual(clone(d.segments.map((x) => x.i)), [0, 1]);
  assert.deepEqual([Object.keys(d.overrides), Object.keys(d.progress), clone(d.focus)], [[], ['1'], [1]]);
  assert.ok(!('summary' in d));
  assert.equal(D.update(s, 'khong-co', { title: 'x' }), null);

  // Giọng máy: không cần mốc; tệp nghe: câu phải có mốc; video, tệp giữ chỗ của bài mẫu, YouTube, kho tệp
  const tts = D.add(s, { title: 'Câu ví dụ', segments: [{ text: 'The shipment was delayed.' }] });
  assert.deepEqual([tts.media.kind, tts.source.kind, tts.segments.length, 'start' in tts.segments[0]], ['tts', 'tts', 1, false]);
  assert.equal(D.add(s, { media: { path: 'tai-lieu/b/x.mp3' }, segments: [{ text: 'thiếu mốc' }] }).segments.length, 0);
  assert.deepEqual(clone(D.add(s, { media: { path: 'tai-lieu/b/video/ted.mp4' } }).media), { kind: 'video', path: 'tai-lieu/b/video/ted.mp4' });
  assert.deepEqual(clone(D.add(s, { media: { path: 'content/examples/x/media/a.wav' } }).media), { kind: 'audio', path: 'content/examples/x/media/a.wav' });
  assert.equal(U.mediaPath('content/examples/x/media/a.wav', 'audio'), '', 'từ vựng vẫn chỉ nhận tai-lieu/');
  const yt = D.add(s, { media: { videoId: 'dQw4w9WgXcQ' } });
  assert.deepEqual([yt.media.kind, yt.source.kind], ['video', 'youtube']);
  for (const bad of ['../x.mp3', 'C:\\x.mp3', 'https://x.test/a.mp3', 'tai-lieu/a.exe', 'tai-lieu/../a.mp3', 'du-lieu/tep/a.mp3']) {
    assert.ok(!('path' in D.add(s, { media: { path: bad } }).media), bad);
  }
  assert.deepEqual(clone(D.add(s, { media: { kind: 'audio', fileId: 'file_1' } }).media), { kind: 'audio', fileId: 'file_1' });
  assert.ok(!('fileId' in D.add(s, { media: { fileId: 'data:audio/mp3;base64,AAAA' } }).media));
  assert.equal(D.remove(s, d.id), d);
  assert.deepEqual([D.get(s, d.id), D.remove(s, d.id)], [null, null]);
  assert.deepEqual(clone(D.dueSegments(s, '2026-10-02')), []);
  // Xoá buổi: bài chép chính tả được giữ, bỏ liên kết (như từ và bài tập)
  const s2 = TA.store.defaults();
  const ses = TA.sessions.create(s2, { date: '2026-10-02' });
  const kept = D.add(s2, { title: 'Bài', sessionId: ses.id, segments: [{ text: 'x' }] });
  TA.sessions.remove(s2, ses.id);
  assert.deepEqual([s2.dictations.length, kept.sessionId], [1, null]);
});

test('Bộ theo dõi (chế độ máy chủ): bài chép chính tả là vùng theo bản ghi như từ, bài tập (put, del theo id)', () => {
  const tr = TA.remote.makeTracker();
  const s = TA.store.defaults();
  const p = tr.root(s);
  const rows = (ops) => ops.filter((o) => o.coll !== 'meta').map((o) => [o.op, o.coll, o.id]);
  const d = TA.dictations.add(p, { title: 'Bài', segments: [{ text: 'Hello there.' }] });
  assert.deepEqual(rows(clone(tr.flush(s))), [['put', 'dictations', d.id]]);
  TA.dictations.setProgress(p, d.id, 0, { score: 1 });
  const ops = clone(tr.flush(s));
  assert.deepEqual(rows(ops), [['put', 'dictations', d.id]]);
  assert.equal(ops[0].value.progress[0].tries, 1);
  TA.dictations.remove(p, d.id);
  assert.deepEqual(rows(clone(tr.flush(s))), [['del', 'dictations', d.id]]);
});

test('Sao lưu bản 4: bài chép chính tả đi theo khi xuất và khôi phục; bản sao lưu bản 3 vẫn khôi phục được', async () => {
  const T = loadApp();
  T.util.readFileAsText = async (o) => JSON.stringify(o);
  T.util.download = () => {};
  const start = T.store.defaults();
  const d = T.dictations.add(start, { title: 'Hội thoại 1', media: { path: 'tai-lieu/b/hoi-thoai-1.mp3' },
    segments: [{ start: 0, end: 2.5, text: 'Did you call the caterer?' }, { start: 2.5, end: 5, text: 'Yes, this morning.' }] });
  T.dictations.setProgress(start, d.id, 1, { score: 0.5, wrong: ['morning'] });
  const saved = [];
  T.storage.main = { name: 'test', key: 'test', load: async () => clone(start), save: async (st) => { saved.push(clone(st)); } };
  T.storage.files = { all: async () => [], restore: async () => {} };
  await T.store.init();
  const payload = clone(await T.backup.exportData()); // payload.data là trạng thái đang dùng: chụp lại trước khi sửa
  assert.equal(payload.schema, 4);
  const parsed = await T.backup.parse(clone(payload));
  assert.equal(parsed.summary.dictations, 1);
  T.store.update((s) => { s.dictations = []; });
  await T.backup.restore(parsed);
  assert.deepEqual(clone(T.store.get().dictations), clone(payload.data.dictations));
  assert.equal(T.store.get().dictations[0].progress[1].tries, 1);
  // Bản sao lưu bản 3: không có dictations, không có cài đặt mới
  const old = { app: 'nhip-toeic', schema: 3, exportedAt: '2026-09-30T00:00:00.000Z',
    data: { version: 3, settings: { name: 'Hiếu' }, sessions: [], vocab: [{ id: 'w1', word: 'agenda', meaning: 'x', date: '2026-09-25' }], exercises: [], reviewLog: [] } };
  const p3 = await T.backup.parse(clone(old));
  assert.equal(p3.summary.dictations, 0);
  await T.backup.restore(p3);
  const st = T.store.get();
  assert.deepEqual([st.version, clone(st.dictations), st.vocab[0].word, st.settings.name, st.settings.dictation.mode], [4, [], 'agenda', 'Hiếu', 'full']);
  assert.equal(saved[saved.length - 1].version, 4, 'đã ghi lại ở bản 4');
  await assert.rejects(T.backup.parse({ app: 'nhip-toeic', schema: 4, data: { dictations: [{ title: 'thiếu id' }] } }), /bài chép chính tả/);
});

test('Rời trang (pagehide) ghi ngay phần đang chờ lưu (F18)', async () => {
  const handlers = {};
  const T = loadApp({
    files: ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'],
    window: { addEventListener: (ev, fn) => { handlers[ev] = fn; } },
  });
  const saved = [];
  T.storage.main = { key: 'test', load: async () => null, save: async (st) => { saved.push(st.settings.name); } };
  await T.store.init();
  let flushed = 0;
  T.bus.on('store:flush', () => { flushed += 1; });
  T.store.update((s) => { s.settings.name = 'Hiếu'; });
  assert.equal(saved.length, 0, 'lưu có debounce');
  handlers.pagehide();
  assert.equal(flushed, 1, 'ô gõ tự lưu được báo để ghi phần đang chờ');
  assert.deepEqual(saved, ['Hiếu'], 'ghi ngay, không chờ 350 ms');
  await new Promise((r) => setImmediate(r)); // lần ghi xong → trạng thái 'saved'
  handlers.pagehide();
  assert.equal(saved.length, 1, 'không có gì chờ thì không ghi lại');
});

test('Dữ liệu hỏng: cất sang khoá riêng, app hỏi được qua store.corrupted() sau init', async () => {
  const ls = new Map([['test', '{hỏng']]);
  const T = loadApp({
    files: ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'],
    globals: { localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)) } },
  });
  T.storage.main = { key: 'test', load: async () => JSON.parse(ls.get('test')), save: async () => {} };
  const errors = console.error; console.error = () => {}; // init ghi log lỗi JSON, không cần in ra khi test
  try {
    const st = await T.store.init();
    assert.equal(st.sessions.length, 0, 'bắt đầu với dữ liệu trống');
    const bad = T.store.corrupted();
    assert.match(bad.key, /^test:hong-\d+$/);
    assert.equal(ls.get(bad.key), '{hỏng', 'bản hỏng còn nguyên để cứu');
    T.storage.main.load = async () => null;
    await T.store.init();
    assert.equal(T.store.corrupted(), null, 'lần init sau đọc được thì hết cờ');
  } finally { console.error = errors; }
  // app.js hỏi sau init (sự kiện phát ra trước khi app kịp nghe, bus không giữ sự kiện cũ)
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  assert.ok(app.indexOf('TA.store.corrupted()') > app.indexOf('await TA.store.init()'));
  assert.ok(!/bus\.on\('store:corrupt'/.test(app));
});

test('Liên kết: safeUrl chặn giao thức nguy hiểm; normalizeLink thêm https:// cho tên miền, từ chối đường dẫn trên máy', () => {
  const s = U.safeUrl;
  for (const ok of ['https://youtu.be/x', 'mailto:a@b.vn', '#du-lieu', 'tai-lieu/buoi-5/de.pdf#page=4', './a.pdf', 'de.pdf', 'tài-liệu/bài 1.pdf']) assert.equal(s(ok), ok, ok);
  for (const bad of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example/x', 'C:\\Users\\a.pdf', 'file:///C:/a.pdf']) assert.equal(s(bad), '#', bad);
  const n = U.normalizeLink;
  assert.deepEqual(clone(n('www.youtube.com/watch?v=1')), { ok: true, url: 'https://www.youtube.com/watch?v=1' });
  assert.deepEqual(clone(n('ets.org')), { ok: true, url: 'https://ets.org' });
  assert.deepEqual(clone(n('tai-lieu/buoi-5/de.pdf')), { ok: true, url: 'tai-lieu/buoi-5/de.pdf' });
  assert.deepEqual(clone(n('de.pdf')), { ok: true, url: 'de.pdf' }, 'tên tệp không bị coi là tên miền');
  assert.equal(n('  ').ok, false);
  assert.match(n('C:\\Users\\hieu\\Downloads\\de.pdf').reason, /tai-lieu\//);
  assert.match(n('file:///C:/de.pdf').reason, /tai-lieu\//);
  assert.equal(n('javascript:alert(1)').ok, false);
  // Markdown dùng chung bộ lọc
  assert.match(String(TA.markdown.render('[x](javascript:alert(1))')), /href="#"/);
  // Tab Bài học: mọi href của liên kết người học gõ đi qua safeUrl
  const lesson = fs.readFileSync(path.join(ROOT, 'js/features/session/lesson.js'), 'utf8');
  assert.ok(!/href="\$\{r\.url\}"/.test(lesson));
  assert.ok(/U\.normalizeLink\(/.test(lesson));
});

test('Bộ nhớ trình duyệt: estimate() và persistence() dùng StorageManager, không có thì báo unsupported', async () => {
  const files = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js'];
  const calls = [];
  let granted = false;
  const navigator = { storage: {
    estimate: async () => ({ usage: 1234, quota: 5e9 }),
    persisted: async () => granted,
    persist: async () => { calls.push('persist'); granted = true; return true; },
  } };
  const T = loadApp({ files, globals: { navigator } });
  assert.deepEqual(clone(await T.storage.estimate()), { usage: 1234, quota: 5e9 });
  assert.equal(await T.storage.persistence(), 'denied', 'không xin thì chỉ đọc trạng thái');
  assert.deepEqual(calls, []);
  assert.equal(await T.storage.persistence({ ask: true }), 'granted');
  assert.deepEqual(calls, ['persist']);
  assert.equal(await T.storage.persistence({ ask: true }), 'granted');
  assert.deepEqual(calls, ['persist'], 'đã bật thì không xin lại');
  const none = loadApp({ files, globals: { navigator: {} } });
  assert.equal(await none.storage.estimate(), null);
  assert.equal(await none.storage.persistence({ ask: true }), 'unsupported');
  const broken = loadApp({ files, globals: { navigator: { storage: { persisted: async () => { throw new Error('x'); }, estimate: async () => { throw new Error('x'); } } } } });
  assert.equal(await broken.storage.estimate(), null);
  assert.equal(await broken.storage.persistence({ ask: true }), 'unsupported');
  // app.js chỉ xin khi đã có dữ liệu tự nhập; Cài đặt hiện riêng tệp đính kèm (IndexedDB)
  assert.match(fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8'), /!x\.sample[\s\S]{0,80}persistence\(\{ ask: true \}\)/);
  const settings = fs.readFileSync(path.join(ROOT, 'js/features/settings.js'), 'utf8');
  assert.ok(/Tệp đính kèm/.test(settings) && /data-storage-info/.test(settings) && /TA\.storage\.estimate\(\)/.test(settings));
});

// ---------- Đồng bộ nội dung ----------
function sampleContent(overrides = {}) {
  const session = {
    id: '2026-10-05-part5-gioi-tu', date: '2026-10-05', time: '19:00', title: 'Part 5 — Giới từ', parts: [5],
    goal: 'Mục tiêu gợi ý', source: '', resources: [], material: '## Bài',
    vocab: [{ word: 'postpone', meaning: 'hoãn lại', hash: 'v1' }],
    exercises: [{ id: 'bt1', title: 'BT giới từ', kind: 'homework', scope: '5', questions: [{ id: 'q1', prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: 'B' }], hash: 'e1' }],
    hash: 's1', ...overrides,
  };
  return { hash: `h-${session.id}-${session.date}-${session.time}-${session.hash}-${session.vocab[0]?.hash}-${session.exercises[0]?.hash}`, sessions: [session] };
}

test('Đồng bộ: thêm buổi, từ, bài tập; chạy lại không đổi gì', () => {
  const s = TA.store.defaults();
  const r1 = TA.content.sync(s, sampleContent());
  assert.equal(r1.sessionsAdded.length, 1);
  assert.equal(r1.vocabAdded, 1);
  assert.equal(r1.exercisesAdded, 1);
  assert.equal(s.sessions[0].material.content, '## Bài');
  assert.equal(s.exercises[0].total, 1);
  const before = clone(s);
  const r2 = TA.content.sync(s, sampleContent());
  assert.equal(r2.changed, false);
  assert.deepEqual(clone(s).sessions, before.sessions);
});

test('Đồng bộ: cập nhật nội dung nhưng giữ ghi chú, tiến độ ôn, kết quả của người học', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, sampleContent());
  const ses = s.sessions[0];
  ses.notes.main = 'ghi chú của tôi';
  ses.goal = 'mục tiêu của tôi';
  const card = s.vocab[0];
  card.srs = { ...card.srs, reps: 3, interval: 15, last: '2026-10-06' };
  Object.assign(s.exercises[0], { status: 'done', correct: 1, mistakes: [{ id: 'm1' }] });

  const next = sampleContent({ title: 'Part 5 — Giới từ (sửa)', material: '## Bài mới', hash: 's2', goal: 'khác',
    vocab: [{ word: 'postpone', meaning: 'hoãn, dời lại', hash: 'v2' }],
    exercises: [{ id: 'bt1', title: 'BT giới từ (sửa)', kind: 'homework', scope: '5', questions: [{ id: 'q1', prompt: 'y ___', options: ['a', 'b', 'c', 'd'], answer: 'C' }], hash: 'e2' }] });
  const r = TA.content.sync(s, next);
  assert.equal(r.sessionsUpdated.length, 1);
  assert.equal(ses.title, 'Part 5 — Giới từ (sửa)');
  assert.equal(ses.material.content, '## Bài mới');
  assert.equal(ses.notes.main, 'ghi chú của tôi');
  assert.equal(ses.goal, 'mục tiêu của tôi');
  assert.equal(card.meaning, 'hoãn, dời lại');
  assert.equal(card.srs.interval, 15);
  assert.equal(s.exercises[0].status, 'done');
  assert.equal(s.exercises[0].correct, 1);
  assert.equal(s.exercises[0].questions[0].answer, 'C');
});

test('Đồng bộ: gắn vào buổi đã có cùng ngày, không tạo trùng', () => {
  const s = TA.store.defaults();
  TA.sessions.create(s, { date: '2026-10-05', status: 'planned' });
  const r = TA.content.sync(s, sampleContent());
  assert.equal(s.sessions.length, 1);
  assert.equal(r.sessionsLinked.length, 1);
  assert.equal(s.sessions[0].contentId, '2026-10-05-part5-gioi-tu');
});

test('Đồng bộ: mục người học đã xoá không bị thêm lại', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, sampleContent());
  const ses = s.sessions[0];
  TA.content.ignore(s, `s:${ses.contentId}`);
  TA.sessions.remove(s, ses.id);
  TA.content.sync(s, sampleContent({ hash: 's9' }), { force: true });
  assert.equal(s.sessions.length, 0);
});

test('Đồng bộ: không thêm từ đã có trong sổ (trùng không phân biệt hoa thường)', () => {
  const s = TA.store.defaults();
  TA.vocab.add(s, { word: 'Postpone', meaning: 'hoãn', date: '2026-09-01' });
  const r = TA.content.sync(s, sampleContent());
  assert.equal(r.vocabSkipped, 1);
  assert.equal(s.vocab.length, 1);
});

test('Đồng bộ: thẻ người học tự tạo không bị nội dung lớp chiếm hay ghi đè (F01)', () => {
  const s = TA.store.defaults();
  const mine = TA.vocab.add(s, { word: 'postpone', meaning: 'hoãn (của tôi)', example: 'ví dụ', note: 'mẹo', date: '2026-09-01' });
  TA.content.sync(s, sampleContent());
  const r = TA.content.sync(s, sampleContent({ vocab: [{ word: 'postpone', meaning: 'hoãn, dời lại', hash: 'v2' }] }));
  assert.equal(r.vocabSkipped, 1);
  assert.equal(s.vocab.length, 1);
  assert.equal(mine.meaning, 'hoãn (của tôi)');
  assert.equal(mine.example, 'ví dụ');
  assert.equal(mine.note, 'mẹo');
  assert.equal(mine.contentKey, undefined);
});

test('Đồng bộ: giữ mẹo nhớ (note) người học viết trên thẻ lớp (F01)', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, sampleContent());
  const card = s.vocab[0];
  card.note = 'mẹo riêng';
  TA.content.sync(s, sampleContent({ vocab: [{ word: 'postpone', meaning: 'hoãn, dời lại', hash: 'v2' }] }));
  assert.equal(card.meaning, 'hoãn, dời lại');
  assert.equal(card.note, 'mẹo riêng');
  assert.equal(card.contentOwned, true);
  TA.content.sync(s, sampleContent({ vocab: [{ word: 'postpone', meaning: 'hoãn, dời lại', note: 'mẹo của lớp', hash: 'v3' }] }));
  assert.equal(card.note, 'mẹo của lớp', 'nội dung có note thì note được cập nhật');
});

test('Đồng bộ: gỡ thẻ/bài cũ chưa đụng tới khi sửa chính tả từ hoặc đổi id bài (F22)', () => {
  const s = TA.store.defaults();
  const ex = (id, hash) => ({ id, title: id, kind: 'homework', scope: '5', total: 5, hash });
  const base = sampleContent().sessions[0];
  const c1 = { hash: 'p1', sessions: [{ ...base,
    vocab: [{ word: 'recieve', meaning: 'nhận', hash: 'a' }, { word: 'postpne', meaning: 'hoãn', hash: 'b' }],
    exercises: [ex('bt1', 'x1'), ex('bt2', 'x2')] }] };
  TA.content.sync(s, c1);
  const reviewed = s.vocab.find((v) => v.word === 'postpne');
  reviewed.srs = { ...reviewed.srs, reps: 1, last: '2026-10-06' };
  s.exercises.find((e) => e.contentKey.endsWith(':bt2')).status = 'done';
  const mine = TA.vocab.add(s, { word: 'riêng', meaning: 'của tôi', date: base.date, sessionId: s.sessions[0].id });

  const c2 = { hash: 'p2', sessions: [{ ...base,
    vocab: [{ word: 'receive', meaning: 'nhận', hash: 'a2' }, { word: 'postpone', meaning: 'hoãn', hash: 'b2' }],
    exercises: [ex('p5-bt1', 'y1'), ex('p5-bt2', 'y2')] }] };
  const r = TA.content.sync(s, c2);
  assert.deepEqual(clone(s.vocab.map((v) => v.word).sort()), ['postpne', 'postpone', 'receive', 'riêng']);
  assert.equal(r.vocabRemoved, 1);
  assert.equal(r.exercisesRemoved, 1);
  assert.deepEqual(clone(s.exercises.map((e) => e.contentKey.split(':')[2]).sort()), ['bt2', 'p5-bt1', 'p5-bt2']);
  assert.match(TA.content.summarize(r), /gỡ 1 từ cũ/);
  assert.ok(s.vocab.includes(mine), 'thẻ người học tự thêm không bao giờ bị gỡ');

  // Xoá cả buổi khỏi content/ thì không gỡ gì
  const r3 = TA.content.sync(s, { hash: 'p3', sessions: [] });
  assert.equal(r3.vocabRemoved + r3.exercisesRemoved, 0);
  assert.equal(s.vocab.length, 4);
});

test('Đồng bộ: từ chuyển sang buổi khác vẫn chỉ có một thẻ (F22)', () => {
  const s = TA.store.defaults();
  const base = sampleContent().sessions[0];
  const A = { ...base, id: '2026-10-05-a', vocab: [], exercises: [], hash: 'A1' };
  const B = { ...base, id: '2026-10-07-b', date: '2026-10-07', vocab: [{ word: 'venue', meaning: 'địa điểm', hash: 'v' }], exercises: [], hash: 'B1' };
  TA.content.sync(s, { hash: 'm1', sessions: [A, B] });
  TA.content.sync(s, { hash: 'm2', sessions: [{ ...A, vocab: B.vocab }, { ...B, vocab: [] }] });
  const cards = s.vocab.filter((v) => v.word === 'venue');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].contentKey, 'v:2026-10-05-a:venue');
  assert.equal(cards[0].sessionId, s.sessions.find((x) => x.contentId === A.id).id);
});

// ---------- Đồng bộ bản 4: bài chép chính tả, dict, ipa2, exam ----------
const ctDict = (over = {}) => ({
  id: 'ct-1', title: 'Hội thoại 1', source: 'tai-lieu', media: { path: 'tai-lieu/2026-10-05-part5-gioi-tu/p3.mp3' },
  segments: [{ start: 0, end: 3.1, text: 'Did you call the caterer?', speaker: 'W' }, { start: 3.1, end: 6, text: 'Yes, this morning.', speaker: 'M' },
    { start: 6.2, end: 9, text: 'Great, thanks.' }],
  summary: 'Hai người bàn về tiệc.', focus: [1], tags: ['part-3'], level: 'vua', hash: 'd1', ...over,
});

test('Đồng bộ: bài chép chính tả của nội dung: thêm (khoá d:…); nguồn đổi thì thay định nghĩa, giữ tiến độ và mốc sửa, bỏ mục của câu không còn', () => {
  const s = TA.store.defaults();
  const r1 = TA.content.sync(s, sampleContent({ dictations: [ctDict()] }));
  assert.equal(r1.dictationsAdded, 1);
  const d = s.dictations[0];
  assert.deepEqual([d.contentKey, d.contentOwned, d.contentHash, d.sessionId], ['d:2026-10-05-part5-gioi-tu:ct-1', true, 'd1', s.sessions[0].id]);
  assert.deepEqual([clone(d.source), clone(d.media)], [{ kind: 'content' }, { kind: 'audio', path: 'tai-lieu/2026-10-05-part5-gioi-tu/p3.mp3' }]);
  assert.deepEqual(clone(d.segments.map((x) => [x.i, x.text, x.speaker || ''])), [[0, 'Did you call the caterer?', 'W'], [1, 'Yes, this morning.', 'M'], [2, 'Great, thanks.', '']]);
  assert.deepEqual([d.summary, clone(d.focus), clone(d.tags), d.level, clone(d.progress), clone(d.overrides)], ['Hai người bàn về tiệc.', [1], ['part-3'], 'vua', {}, {}]);
  assert.deepEqual(clone(TA.sessions.dictationsOf(s, s.sessions[0]).map((x) => x.id)), [d.id]);
  assert.match(TA.content.summarize(r1), /1 bài chép chính tả mới/);
  const before = clone(s.dictations);
  TA.content.sync(s, sampleContent({ dictations: [ctDict()] }), { force: true });
  assert.deepEqual(clone(s.dictations), before, 'chạy lại cùng nội dung không đổi gì');
  // Người học chép câu 1, 2 và sửa mốc câu 2
  TA.dictations.setProgress(s, d.id, 1, { score: 0.8, wrong: ['morning'] });
  TA.dictations.setProgress(s, d.id, 2, { score: 1 });
  TA.dictations.setOverride(s, d.id, 2, { start: 6.3 });
  // Nguồn đổi: bỏ câu cuối, sửa chữ câu 2, đổi sang video, bỏ tóm tắt và độ khó
  const next = ctDict({ hash: 'd2', title: 'Hội thoại 1 (sửa)', media: { path: 'tai-lieu/2026-10-05-part5-gioi-tu/video/p3.mp4' }, summary: undefined, level: undefined,
    segments: [{ start: 0, end: 3.1, text: 'Did you call the caterer?' }, { start: 3.1, end: 6, text: 'Yes, I did this morning.' }] });
  const r2 = TA.content.sync(s, sampleContent({ hash: 's2', dictations: [next] }));
  assert.equal(r2.dictationsUpdated, 1);
  assert.deepEqual([s.dictations.length, s.dictations[0] === d], [1, true], 'cùng bản ghi, id giữ nguyên');
  assert.deepEqual([d.title, d.contentHash, clone(d.media)], ['Hội thoại 1 (sửa)', 'd2', { kind: 'video', path: 'tai-lieu/2026-10-05-part5-gioi-tu/video/p3.mp4' }]);
  assert.deepEqual(clone(d.segments.map((x) => x.text)), ['Did you call the caterer?', 'Yes, I did this morning.']);
  assert.deepEqual([Object.keys(d.progress), d.progress[1].best, clone(d.overrides)], [['1'], 0.8, {}], 'tiến độ câu còn trong bài giữ; mục của câu không còn bị bỏ');
  assert.ok(!('summary' in d) && !('level' in d), 'trường nguồn bỏ thì gỡ');
  assert.deepEqual(clone(d.focus), [1]);
  assert.match(TA.content.summarize(r2), /1 bài chép chính tả cập nhật/);
  // Giọng máy (không mốc) và YouTube
  const r3 = TA.content.sync(s, sampleContent({ hash: 's3', dictations: [next,
    { id: 'ct-tts', title: 'Câu ví dụ', source: 'tts', media: { tts: true }, segments: [{ text: 'Please sign the form.' }], hash: 't1' },
    { id: 'ct-yt', title: 'Video', source: 'youtube', youtubeId: 'dQw4w9WgXcQ', segments: [{ start: 1, end: 3, text: 'Welcome back.' }], hash: 'y1' }] }));
  assert.equal(r3.dictationsAdded, 2);
  const by = (id) => s.dictations.find((x) => x.contentKey.endsWith(`:${id}`));
  assert.deepEqual([by('ct-tts').media.kind, 'start' in by('ct-tts').segments[0], by('ct-tts').source.kind], ['tts', false, 'content']);
  assert.deepEqual(clone(by('ct-yt').media), { kind: 'video', videoId: 'dQw4w9WgXcQ' });
});

test('Đồng bộ: bài chép chính tả chỉ bị gỡ khi khoá biến mất và người học chưa chép, chưa sửa mốc; mục đã xoá không thêm lại; xoá buổi thì bài còn giữ vẫn được cập nhật', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, sampleContent({ dictations: [ctDict({ id: 'ct-a', hash: 'a1' }), ctDict({ id: 'ct-b', hash: 'b1' }), ctDict({ id: 'ct-c', hash: 'c1' })] }));
  assert.equal(s.dictations.length, 3);
  const key = (id) => `d:2026-10-05-part5-gioi-tu:${id}`;
  const rec = (id) => s.dictations.find((x) => x.contentKey === key(id));
  TA.dictations.setProgress(s, rec('ct-b').id, 0, { score: 0.5 });
  TA.dictations.setOverride(s, rec('ct-c').id, 0, { end: 2.9 });
  const mine = TA.dictations.add(s, { title: 'Bài tự tạo', sessionId: s.sessions[0].id, segments: [{ text: 'Hello.' }] });
  // Nguồn bỏ cả ba bài (vd. đổi id): chỉ bài chưa đụng tới bị gỡ
  const r = TA.content.sync(s, sampleContent({ hash: 's2', dictations: [] }));
  assert.equal(r.dictationsRemoved, 1);
  assert.deepEqual(clone(s.dictations.map((x) => x.contentKey || 'tu-tao').sort()), [key('ct-b'), key('ct-c'), 'tu-tao']);
  assert.ok(s.dictations.includes(mine), 'bài người học tự tạo không bao giờ bị gỡ');
  assert.match(TA.content.summarize(r), /gỡ 1 bài chép chính tả cũ/);
  assert.equal(TA.content.sync(s, { hash: 'p3', sessions: [] }).dictationsRemoved, 0, 'xoá cả buổi khỏi content/ thì không gỡ gì');
  // Người học xoá bài (contentIgnore): không thêm lại kể cả khi nguồn đổi
  TA.content.ignore(s, key('ct-b'));
  TA.dictations.remove(s, rec('ct-b').id);
  assert.equal(TA.content.sync(s, sampleContent({ hash: 's4', dictations: [ctDict({ id: 'ct-b', hash: 'b2' })] })).dictationsAdded, 0);
  assert.ok(!rec('ct-b'));
  // Người học xoá buổi: bài còn giữ vẫn nhận cập nhật (bỏ liên kết buổi), không thêm bài mới
  const ses = s.sessions[0];
  TA.content.ignore(s, `s:${ses.contentId}`);
  TA.sessions.remove(s, ses.id);
  const r5 = TA.content.sync(s, sampleContent({ hash: 's5', dictations: [ctDict({ id: 'ct-c', hash: 'c2', title: 'Bài C (sửa)' }), ctDict({ id: 'ct-moi', hash: 'm1' })] }));
  assert.deepEqual([r5.dictationsUpdated, r5.dictationsAdded, rec('ct-c').title, rec('ct-c').sessionId, !!rec('ct-moi')], [1, 0, 'Bài C (sửa)', null, false]);
});

test('Đồng bộ: buổi ở ngày mới có bài chép chính tả của người học không bị coi là trống khi gộp sau sửa ngày', () => {
  const s = TA.store.defaults();
  TA.content.sync(s, sampleContent());
  const other = TA.sessions.create(s, { date: '2026-10-06', status: 'planned' });
  TA.dictations.add(s, { title: 'Bài của tôi', sessionId: other.id, segments: [{ text: 'Hello.' }] });
  const r = TA.content.sync(s, sampleContent({ date: '2026-10-06', hash: 's2' }));
  assert.ok(s.sessions.includes(other), 'buổi có bài chép chính tả được giữ');
  assert.deepEqual(clone(r.sessionsSameDay), ['2026-10-05-part5-gioi-tu']);
});

test('Đồng bộ: dict, ipa2 của từ và exam của bài là nội dung sở hữu (thêm, cập nhật, gỡ); lần thi dở examRun của người học được giữ', () => {
  const s = TA.store.defaults();
  const dict = { retrieved: '2026-10-02', senses: [{ pos: 'n', en: 'a delay', vi: 'sự hoãn', source: 'oewn' }, { pos: 'v', vi: 'không có nguồn' }],
    forms: { past: 'postponed', ing: 'postponing', source: 'agid' }, synonyms: ['delay', 'delay', ''], level: { cefr: 'B2', tsl: 1200, ngsl: 'x' } };
  const exam = { layout: 'cbt', listening: { audio: 'tai-lieu/x/nghe.mp3', cues: [{ no: 1, start: 0 }] }, timing: { reading: 75 }, paper: 'tai-lieu/x/de.pdf' };
  const vocab = (over) => [{ word: 'postpone', meaning: 'hoãn lại', ipa: '/pəʊstˈpəʊn/', ...over }];
  const ex = (over) => [{ id: 'bt1', title: 'Đề thi thử', kind: 'mock', scope: 'full', questions: [{ id: 'q1', no: 1, part: '1', choices: 4, answer: 'A' }], ...over }];
  TA.content.sync(s, sampleContent({ vocab: vocab({ ipa2: '/poʊstˈpoʊn/', ipa2Source: 'wiktionary', dict, hash: 'v1' }), exercises: ex({ exam, hash: 'e1' }) }));
  const card = s.vocab[0], e = s.exercises[0];
  assert.deepEqual([card.ipa2, card.ipa2Source], ['/poʊstˈpoʊn/', 'wiktionary']);
  assert.deepEqual(clone(card.dict), { retrieved: '2026-10-02', senses: [{ pos: 'n', en: 'a delay', vi: 'sự hoãn', source: 'oewn' }],
    forms: { past: 'postponed', ing: 'postponing', source: 'agid' }, synonyms: ['delay'], level: { cefr: 'B2', tsl: 1200 } }, 'mục không có nguồn, giá trị sai bị bỏ');
  assert.deepEqual(clone(e.exam), exam);
  // Người học đang thi dở; thẻ đã ôn
  e.examRun = { startedAt: '2026-10-05T19:00:00.000Z', mode: 'that', section: 'reading', idx: 3, answers: { q1: 0 }, marked: [], deadlines: { reading: '2026-10-05T20:15:00.000Z' } };
  card.srs = { ...card.srs, reps: 2, last: '2026-10-06' };
  // Nguồn đổi: ipa2 khác (không còn nhãn nguồn), dict và exam mới
  TA.content.sync(s, sampleContent({ hash: 's2', vocab: vocab({ ipa2: '/ˈpəʊstpəʊn/', dict: { ...dict, senses: [{ pos: 'v', vi: 'dời lại', source: 'vi-wiktionary' }] }, hash: 'v2' }),
    exercises: ex({ exam: { ...exam, timing: { reading: 60 } }, hash: 'e2' }) }));
  assert.deepEqual([card.ipa2, 'ipa2Source' in card, clone(card.dict.senses)], ['/ˈpəʊstpəʊn/', false, [{ pos: 'v', vi: 'dời lại', source: 'vi-wiktionary' }]]);
  assert.deepEqual(clone(e.exam.timing), { reading: 60 });
  assert.deepEqual([e.examRun.idx, card.srs.reps], [3, 2], 'lần thi dở và tiến độ ôn giữ nguyên khi nội dung đổi');
  // Nguồn bỏ dict, ipa2, exam: gỡ khỏi thẻ và bài; examRun vẫn giữ
  TA.content.sync(s, sampleContent({ hash: 's3', vocab: vocab({ hash: 'v3' }), exercises: ex({ hash: 'e3' }) }));
  for (const k of ['dict', 'ipa2', 'ipa2Source']) assert.ok(!(k in card), `${k} đã gỡ`);
  assert.ok(!('exam' in e));
  assert.deepEqual(clone(e.examRun.answers), { q1: 0 });
  // Bài người học tự tạo giữ exam và lần thi của mình
  const mineEx = TA.exercises.add(s, { title: 'Đề tự tạo', kind: 'mock', scope: 'full' });
  Object.assign(mineEx, { exam: { layout: 'cbt', paper: 'tai-lieu/rieng/de.pdf' }, examRun: { idx: 1 } });
  TA.content.sync(s, sampleContent({ hash: 's4', vocab: vocab({ hash: 'v4' }), exercises: ex({ exam, hash: 'e4' }) }));
  assert.deepEqual([clone(mineEx.exam), clone(mineEx.examRun), clone(e.exam)], [{ layout: 'cbt', paper: 'tai-lieu/rieng/de.pdf' }, { idx: 1 }, exam]);
  assert.equal(TA.vocab.dictOf({ dict: { senses: [{ en: 'x' }] } }), null, 'không còn mục có nguồn thì không giữ khối dict');
  assert.equal(TA.vocab.dictOf({ dict: 'x' }), null);
});

test('Đồng bộ: đổi đáp án thì sổ lỗi sai cập nhật đáp án, giữ lời của người học (F23)', () => {
  const s = TA.store.defaults();
  const mk = (answer, explain, hash) => sampleContent({ exercises: [{ id: 'bt1', title: 'BT', kind: 'homework', scope: '5',
    questions: [{ id: 'q1', prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer, explain }], hash }] });
  TA.content.sync(s, mk('B', '**B** đúng', 'e1'));
  const ex = s.exercises[0];
  ex.mistakes.push({ ...TA.exercises.newMistake({ chosen: '(C) c', answer: '(B) b', why: 'lý do của tôi' }), qid: 'q1', explain: 'B đúng' });
  ex.mistakes.push(TA.exercises.newMistake({ q: 'Câu 5 (giấy)', answer: '(A)', why: 'x' }));
  TA.content.sync(s, mk('C', '**C** = đúng', 'e2'));
  const [m, paper] = ex.mistakes;
  assert.equal(m.answer, '(C) c');
  assert.equal(m.why, 'lý do của tôi');
  assert.equal(m.chosen, '(C) c');
  assert.equal(m.explain, 'C = đúng', 'giải thích của đề là chữ thường, giữ dấu = như quiz.js');
  assert.equal(paper.answer, '(A)');
  assert.ok(!('explain' in paper));
});

test('Đồng bộ: nội dung lớp không gắn vào buổi mẫu; "Xoá dữ liệu mẫu" giữ buổi lớp, ghi chú và từ (F02)', () => {
  const s = TA.seed.build('2026-09-24');
  const day = s.sessions.find((x) => x.sample && x.date > '2026-09-24');
  const word = s.vocab.find((v) => v.sample).word;
  const content = sampleContent({ id: `${day.date}-lop`, date: day.date, vocab: [{ word, meaning: 'nghĩa của lớp', hash: 'va' }] });
  const r = TA.content.sync(s, content);
  assert.equal(r.sessionsLinked.length, 0);
  assert.equal(r.sessionsAdded.length, 1);
  const ses = s.sessions.find((x) => x.contentId === content.sessions[0].id);
  assert.ok(!ses.sample);
  const isClassCard = (v) => v.contentKey && U.fold(v.word) === U.fold(word);
  assert.ok(s.vocab.some((v) => isClassCard(v) && !v.sample), 'thẻ mẫu không chặn thẻ lớp');
  ses.notes.main = 'ghi chú của tôi';
  ses.reflection.learned = 'đã hiểu';

  TA.seed.removeSample(s);
  assert.equal(s.sessions.length, 1);
  assert.equal(s.sessions[0].notes.main, 'ghi chú của tôi');
  assert.equal(s.sessions[0].reflection.learned, 'đã hiểu');
  assert.ok(s.vocab.some(isClassCard));
  assert.equal(TA.seed.hasSample(s), false);
  assert.equal(s.contentSync.hash, null, 'không có nội dung trong test: lần mở sau đồng bộ lại');
});

test('Xoá dữ liệu mẫu: buổi mẫu đã gắn nội dung (dữ liệu cũ) giữ ghi chú; từ/bài riêng được bỏ liên kết (F02, F62)', () => {
  const s = TA.seed.build('2026-09-24');
  const old = s.sessions.find((x) => x.sample);
  Object.assign(old, { contentId: 'x-cu', contentHash: 'h' });
  old.notes.main = 'của tôi';
  const past = s.sessions.find((x) => x.sample && !x.contentId && x.date < '2026-09-24');
  const w = TA.vocab.add(s, { word: 'từ riêng', meaning: 'x', date: past.date, sessionId: past.id });
  const e = TA.exercises.add(s, { title: 'BT riêng', date: past.date, sessionId: past.id });
  TA.seed.removeSample(s);
  const kept = s.sessions.find((x) => x.id === old.id);
  assert.ok(kept && !kept.sample);
  assert.equal(kept.notes.main, 'của tôi');
  assert.ok(s.vocab.includes(w) && s.exercises.includes(e));
  assert.equal(w.sessionId, null);
  assert.equal(e.sessionId, null);
  const again = TA.sessions.create(s, { date: past.date });
  assert.ok(TA.sessions.vocabOf(s, again).includes(w));
});

test('Tải dữ liệu mẫu giữ hồ sơ người học; xoá mẫu chỉ gỡ cài đặt mẫu chưa sửa (F61)', () => {
  const { get, replace } = TA.store;
  let st = TA.store.defaults();
  TA.store.get = () => st;
  TA.store.replace = (d) => { st = TA.store.migrate(d); };
  try {
    Object.assign(st.settings, { name: 'Hieu', targetScore: 850, baselineScore: 550, examDate: '2026-12-20', theme: 'dark' });
    TA.seed.load();
    assert.deepEqual(clone([st.settings.name, st.settings.targetScore, st.settings.baselineScore, st.settings.examDate, st.settings.theme]),
      ['Hieu', 850, 550, '2026-12-20', 'dark']);
    assert.deepEqual(clone(st.settings.classDays), [1, 3, 5]);
    assert.deepEqual(clone(st.settings.sampleSettings), { classDays: [1, 3, 5] });
    assert.ok(st.sessions.length > 0);
    TA.seed.load();
    assert.deepEqual(clone(st.settings.sampleSettings), { classDays: [1, 3, 5] }, 'tải mẫu lần hai giữ bản ghi cũ');
    TA.seed.removeSample(st);
    assert.deepEqual(clone(st.settings.classDays), []);
    assert.ok(!('sampleSettings' in st.settings));
    assert.equal(st.settings.baselineScore, 550);

    st = TA.store.defaults();
    TA.seed.load();
    assert.equal(st.settings.baselineScore, 485);
    st.settings.examDate = '2027-01-10';
    TA.seed.removeSample(st);
    assert.equal(st.settings.baselineScore, null);
    assert.equal(st.settings.examDate, '2027-01-10', 'giá trị người học đã sửa được giữ');
    assert.deepEqual(clone(st.settings.classDays), []);
  } finally {
    TA.store.get = get;
    TA.store.replace = replace;
  }
});

test('Đồng bộ: buổi lớp hôm nay chưa tới giờ là "Sắp học" (F65)', () => {
  const today = U.todayISO();
  const mk = (over) => {
    const s = TA.store.defaults();
    TA.content.sync(s, sampleContent({ date: today, vocab: [], ...over }));
    return s;
  };
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (hhmm < '23:59') {
    const later = mk({ time: '23:59' });
    assert.equal(later.sessions[0].status, 'planned');
    assert.equal(TA.stats.streak(later, today), 0);
  }
  assert.equal(mk({ time: '00:00' }).sessions[0].status, 'done');
  assert.equal(mk({ time: '' }).sessions[0].status, 'done');
  assert.equal(mk({ date: U.addDays(today, 3) }).sessions[0].status, 'planned');
  assert.equal(mk({ date: U.addDays(today, -3) }).sessions[0].status, 'done');
});

test('Đồng bộ nhanh với nhiều buổi và từ (F58)', () => {
  const s = TA.store.defaults();
  const sessions = Array.from({ length: 120 }, (_, i) => ({
    id: `2026-01-01-b${i}`, date: U.addDays('2026-01-01', i), time: '', title: `Buổi ${i}`, parts: [], goal: '', source: '',
    resources: [], material: '', hash: `s${i}`, exercises: [],
    vocab: [...Array.from({ length: 25 }, (_, j) => ({ word: `w${i}x${j}`, meaning: 'm', hash: `v${i}-${j}` })), { word: 'Common', meaning: 'chung', hash: `c${i}` }],
  }));
  const t0 = performance.now();
  const r = TA.content.sync(s, { hash: 'lon', sessions });
  const ms = performance.now() - t0;
  assert.equal(r.vocabAdded, 3001);
  assert.equal(r.vocabSkipped, 119);
  assert.ok(ms < 1500, `đồng bộ mất ${Math.round(ms)} ms`);
});

// ---------- Nghiệp vụ khác ----------
test('Tự kiểm tra ghi chú theo lịch 1 → 3 → 7 → 21 ngày', () => {
  const s = TA.store.defaults();
  const ses = TA.sessions.create(s, { date: '2026-09-01', status: 'done' });
  ses.notes.cues = 'câu hỏi?';
  assert.equal(TA.sessions.recallDue(s, '2026-09-01').length, 0);
  assert.equal(TA.sessions.recallDue(s, '2026-09-02').length, 1);
  TA.sessions.markRecall(s, ses.id, '2026-09-02');
  assert.equal(TA.sessions.recallDue(s, '2026-09-04').length, 0);
  assert.equal(TA.sessions.recallDue(s, '2026-09-05').length, 1);
});

test('Buổi "Sắp học" đã qua ngày tự thành "Đã học" (F24)', () => {
  const s = TA.store.defaults();
  TA.sessions.create(s, { date: '2026-09-14', status: 'planned', notes: { cues: 'x', main: 'y', summary: '' } });
  TA.sessions.create(s, { date: '2026-09-24', status: 'planned' });
  TA.sessions.create(s, { date: '2026-09-10', status: 'missed' });
  TA.sessions.create(s, { date: '2026-09-11', status: 'off' });
  assert.equal(TA.sessions.settlePast(s, '2026-09-24'), 1);
  assert.deepEqual(clone(s.sessions.map((x) => x.status)), ['done', 'planned', 'missed', 'off']);
  assert.ok(TA.sessions.recallDue(s, '2026-09-24').length >= 1, 'buổi đã học có ghi chú vào lịch tự kiểm tra');
  assert.equal(TA.sessions.settlePast(s, '2026-09-24'), 0);

  const t = TA.store.defaults();
  const today = U.todayISO();
  const made = TA.sessions.generateSchedule(t, { start: U.addDays(today, -14), weeks: 3, days: [0, 1, 2, 3, 4, 5, 6], time: '19:00' });
  assert.equal(made.length, 21);
  for (const x of made) assert.equal(x.status, x.date < today ? 'done' : 'planned', x.date);
});

test('Bài làm xong được tính vào ngày làm (doneAt), không vào ngày giao (F25)', () => {
  const s = TA.store.defaults();
  const e = TA.exercises.add(s, { date: '2026-09-18', status: 'done', doneAt: '2026-09-24', total: 10, correct: 7 });
  const act = TA.stats.activityByDay(s);
  assert.equal(act['2026-09-24'], 3);
  assert.equal(act['2026-09-18'], undefined);
  assert.equal(TA.stats.week(s, '2026-09-24').items.find((x) => x.id === 'exercises').value, 1);
  assert.ok(TA.stats.streak(s, '2026-09-24') >= 1);
  assert.equal(e.doneAt, '2026-09-24');
  assert.equal(TA.exercises.doneDay({ date: '2026-09-18' }), '2026-09-18', 'dữ liệu cũ không có doneAt thì lấy ngày giao');
  assert.equal(TA.exercises.add(s, { date: '2026-09-18' }).doneAt, null);
});

test('Chép chính tả được tính vào activityByDay và chuỗi ngày học', () => {
  const s = TA.store.defaults();
  const d = TA.dictations.add(s, { title: 'Nghe 1', media: { path: 'tai-lieu/b1/a.mp3' }, segments: [{ start: 0, end: 2, text: 'Hello world.' }] });
  TA.dictations.setProgress(s, d.id, 0, { score: 0.9, at: '2026-09-24T12:00:00' });
  const act = TA.stats.activityByDay(s);
  assert.equal(act['2026-09-24'], 1);
  assert.equal(TA.stats.streak(s, '2026-09-24'), 1);
});

test('Bài chưa chấm (correct null) không bị tính là 0% (F30)', () => {
  const s = TA.store.defaults();
  const a = TA.exercises.add(s, { date: '2026-09-20', scope: '6', status: 'done', total: 16, correct: null, predicted: 30 });
  TA.exercises.add(s, { date: '2026-09-20', scope: '5', status: 'done', total: 10, correct: 0, predicted: 50 });
  TA.exercises.add(s, { date: '2026-09-20', scope: '5', status: 'done', total: 10, correct: 5, predicted: 50 });
  assert.equal(TA.exercises.accuracy(a), null);
  const ps = TA.exercises.partStats(s, { today: '2026-09-24' });
  assert.equal(ps[5].total, 0, 'Part 6');
  assert.equal(ps[4].total, 20, 'Part 5');
  assert.equal(TA.exercises.calibration(s).n, 2);
});

test('Đề thi thử chỉ có một phần không thành "điểm tổng" (F59)', () => {
  const s = TA.store.defaults();
  TA.exercises.add(s, { kind: 'mock', scope: 'full', listening: 300, reading: 280, date: '2026-09-01', status: 'done' });
  TA.exercises.add(s, { kind: 'mock', scope: 'L', listening: 320, date: '2026-09-10', status: 'done' });
  assert.equal(TA.exercises.mocks(s).length, 1);
  assert.equal(TA.stats.latestScore(s).value, 580);
  assert.equal(TA.exercises.mockTotal({ listening: 320 }), null);
  assert.equal(TA.exercises.mockTotal({ listening: 300, reading: 280 }), 580);
});

test('Thẻ từ lỗi sai: lời tự giải thích trước, chưa có thì giải thích của đề (hợp đồng 6)', () => {
  const s = TA.store.defaults();
  const ex = TA.exercises.add(s, { title: 'BT', scope: '5', mistakes: [
    { ...TA.exercises.newMistake({ q: 'Q1', answer: 'B' }), explain: 'Vì ...' },
    { ...TA.exercises.newMistake({ q: 'Q2', answer: 'C', why: 'của tôi' }), explain: 'của đề' },
  ] });
  assert.equal(TA.exercises.mistakeToCard(s, ex.id, ex.mistakes[0].id).example, 'Vì ...');
  assert.equal(TA.exercises.mistakeToCard(s, ex.id, ex.mistakes[1].id).example, 'của tôi');
});

test('Dữ liệu mẫu hợp lệ và xoá sạch được', () => {
  const s = TA.seed.build('2026-09-24');
  assert.ok(s.sessions.length >= 8);
  assert.ok(s.vocab.length >= 20);
  assert.ok(TA.srs.buildQueue(s, { today: '2026-09-24' }).totalDue > 0);
  TA.seed.removeSample(s);
  assert.equal(s.sessions.length + s.vocab.length + s.exercises.length, 0);
  assert.equal(Object.keys(s.daily).length, 0);
});

// ---------- Làm bài trong ứng dụng (js/features/quiz.js) ----------
/** Nạp quiz.js vào ngữ cảnh riêng (kho giả, không DOM) và mở các hàm nội bộ để kiểm thử. */
function loadQuiz() {
  const T = loadApp({ files: [...FILES, 'js/features/shared/views.js'] });
  let st = T.store.defaults();
  T.store.get = () => st;
  T.store.update = (fn) => fn(st);
  const toasts = [];
  T.ui = { toast: (m) => toasts.push(m), announce() {} };
  let src = fs.readFileSync(path.join(ROOT, 'js/features/quiz.js'), 'utf8');
  const tail = src.lastIndexOf('})(window.TA);');
  assert.ok(tail > 0, 'quiz.js phải kết thúc bằng })(window.TA);');
  src = `${src.slice(0, tail)}  TA.__quiz = { begin, finish, regrade, wrongIds, staleCount, mistakeLabel, get quiz() { return quiz; } };\n${src.slice(tail)}`;
  RUN.get(T)(src, 'js/features/quiz.js');
  const page = T.registry.pages().find((p) => p.id === 'quiz');
  return { T, Q: T.__quiz, toasts, st: () => st, page };
}

/** Làm một lượt: answers = { qid: chỉ số lựa chọn }, chấm theo đáp án hiện tại như check(); confident: bật "Mình chắc chắn" */
function play(Q, ex, answers, { confident = false, ...opts } = {}) {
  if (Q.begin(ex, opts) === false) return false;
  for (const [qid, chosen] of Object.entries(answers)) {
    const q = ex.questions.find((x) => x.id === qid);
    const key = q.answer ? 'ABCD'.indexOf(q.answer) : -1;
    Q.quiz.answers[qid] = { chosen, confident, correct: key >= 0 ? chosen === key : null };
  }
  Q.finish();
  return true;
}

const quizEx = (over = {}) => ({
  id: 'e1', title: 'BT', scope: '5', kind: 'homework', status: 'todo', total: 3, correct: null, date: '2026-09-18',
  mistakes: [], attempts: [],
  questions: [
    { id: 'q1', no: 101, prompt: 'Submit ___ Friday.', options: ['by', 'until', 'on', 'at'], answer: 'A', explain: '**by** = hạn chót' },
    { id: 'q2', no: 102, prompt: 'Q2 ___', options: ['a', 'b', 'c', 'd'], answer: 'B' },
    { id: 'q3', no: 103, prompt: 'Q3 ___', options: ['a', 'b', 'c', 'd'], answer: 'C' },
  ],
  ...over,
});

test('Quiz: bài chưa có đáp án lưu là "chưa chấm", không phải 0/N (F30, F23)', () => {
  const { Q, st } = loadQuiz();
  const ex = quizEx({ scope: '1', questions: [{ id: 'q1', choices: 4, answer: null }, { id: 'q2', choices: 3, answer: null }] });
  st().exercises.push(ex);
  play(Q, ex, { q1: 0, q2: 1 });
  assert.equal(ex.status, 'done');
  assert.equal(ex.correct, null);
  assert.equal(ex.total, null);
  assert.equal(ex.attempts[0].correct, null);
  assert.equal(ex.attempts[0].total, 0);
  assert.equal(ex.mistakes.length, 0);
});

test('Quiz: ngày làm là hôm nay (doneAt), ngày giao giữ nguyên; làm lại câu sai không đổi kết quả chính (F25)', () => {
  const { Q, st } = loadQuiz();
  const ex = quizEx();
  st().exercises.push(ex);
  play(Q, ex, { q1: 0, q2: 2, q3: 2 });
  assert.equal(ex.doneAt, U.todayISO());
  assert.equal(ex.date, '2026-09-18');
  assert.deepEqual([ex.status, ex.correct, ex.total], ['done', 2, 3]);
  ex.doneAt = '2026-09-20';
  play(Q, ex, { q2: 1 }, { retry: true });
  assert.deepEqual([ex.status, ex.correct, ex.total, ex.doneAt], ['done', 2, 3, '2026-09-20']);
});

test('Quiz: "làm lại câu sai" chỉ gồm câu vẫn sai ở lần chấm gần nhất (F29)', () => {
  const { Q, st, toasts } = loadQuiz();
  const ex = quizEx();
  st().exercises.push(ex);
  play(Q, ex, { q1: 0, q2: 2, q3: 0 });
  assert.deepEqual(clone(Q.wrongIds(ex)), ['q2', 'q3']);
  play(Q, ex, { q2: 1, q3: 3 }, { retry: true });
  assert.deepEqual(clone(Q.wrongIds(ex)), ['q3']);
  assert.equal(ex.mistakes.find((m) => m.qid === 'q2').fixed, true);
  Q.begin(ex, { retry: true });
  assert.deepEqual(clone(Q.quiz.order), ['q3']);
  play(Q, ex, { q3: 2 }, { retry: true });
  assert.deepEqual(clone(Q.wrongIds(ex)), []);
  assert.equal(Q.begin(ex, { retry: true }), false);
  assert.ok(toasts.includes('Không có câu sai để làm lại'));
});

test('Quiz: lỗi sai giữ chỗ trống và ngữ cảnh; why để trống, giải thích của đề vào explain (F28)', () => {
  const { Q, st } = loadQuiz();
  const ex = quizEx({
    scope: '6',
    passages: [{ id: 'p1', title: 'E-mail', text: 'Hello team. Please (131) ___ the form by Friday. Thanks.' }, { id: 'p2', title: 'Nghe' }],
  });
  ex.questions.push({ id: 'q4', no: 131, passage: 'p1', options: ['sign', 'signs', 'signed', 'signing'], answer: 'A' });
  st().exercises.push(ex);
  play(Q, ex, { q1: 1, q4: 1 });
  const m1 = ex.mistakes.find((m) => m.qid === 'q1');
  assert.equal(m1.q, 'Câu 101: Submit ___ Friday.');
  assert.equal(m1.why, '');
  assert.equal(m1.explain, 'by = hạn chót');
  assert.equal(m1.answer, '(A) by');
  assert.equal(m1.chosen, '(B) until');
  assert.equal(m1.errorType, 'grammar');
  assert.equal(ex.mistakes.find((m) => m.qid === 'q4').q, 'Câu 131: Please (131) ___ the form by Friday.');
  assert.equal(Q.mistakeLabel(ex, { id: 'q5', no: 140, passage: 'p2' }), 'Câu 140: (câu nghe)');

  const lis = quizEx({ id: 'e2', scope: '1', questions: [{ id: 'q1', choices: 4, answer: 'B' }] });
  st().exercises.push(lis);
  play(Q, lis, { q1: 0 });
  assert.equal(lis.mistakes[0].errorType, 'listening', 'theo TA.toeic.defaultErrorType');
});

test('Quiz: đáp án đổi thì dòng "Đáp án đúng" trong sổ lỗi cập nhật ở lần làm sau, giữ lời người học (F23)', () => {
  const { Q, st } = loadQuiz();
  const ex = quizEx();
  st().exercises.push(ex);
  play(Q, ex, { q2: 0 });
  const m = ex.mistakes.find((x) => x.qid === 'q2');
  assert.equal(m.answer, '(B) b');
  m.why = 'lý do của tôi';
  ex.questions[1].answer = 'C';
  play(Q, ex, { q2: 0 });
  assert.equal(m.answer, '(C) c');
  assert.equal(m.why, 'lý do của tôi');
  play(Q, ex, { q2: 2 });
  assert.equal(m.fixed, true);
  assert.equal(m.answer, '(C) c');
});

test('Quiz: "Chấm lại theo đáp án mới" chấm lại lần làm gần nhất và các lần làm lại', () => {
  const { Q, st, T, page } = loadQuiz();
  const ex = quizEx();
  ex.questions[0].answer = null; // q1 chưa có đáp án
  ex.questions[2].answer = 'A';
  st().exercises.push(ex);
  play(Q, ex, { q1: 0, q2: 2, q3: 1 });            // q1 chưa chấm, q2 sai, q3 sai
  play(Q, ex, { q2: 1, q3: 3 }, { retry: true });   // q2 đúng, q3 vẫn sai (chọn D)
  assert.deepEqual([ex.correct, ex.total], [0, 2]);
  ex.questions[0].answer = 'A';
  ex.questions[2].answer = 'B';
  assert.equal(Q.staleCount(ex), 2);
  page.unmount(); // rời màn hình kết quả → lần sau mở là màn hình giới thiệu
  assert.ok(String(page.render({ state: st(), params: { id: ex.id }, query: {} })).includes('data-action="regrade"'));
  const main = Q.regrade(ex.id);
  assert.deepEqual([main.correct, main.total], [2, 3]);
  assert.deepEqual([ex.correct, ex.total, ex.status], [2, 3, 'done']);
  assert.ok(ex.doneAt);
  assert.equal(ex.mistakes.find((m) => m.qid === 'q2').fixed, true);
  const m3 = ex.mistakes.find((m) => m.qid === 'q3');
  assert.equal(m3.fixed, false, 'lần làm lại sau lần chính vẫn chọn sai');
  assert.equal(m3.chosen, '(D) d');
  assert.equal(Q.staleCount(ex), 0);

  const ex2 = quizEx({ id: 'e2', questions: [{ id: 'q1', options: ['a', 'b', 'c', 'd'], answer: null }] });
  st().exercises.push(ex2);
  play(Q, ex2, { q1: 0 });
  assert.equal(ex2.correct, null);
  ex2.questions[0].answer = 'B';
  const r2 = Q.regrade('e2');
  assert.deepEqual([r2.correct, r2.total, ex2.correct, ex2.total], [0, 1, 0, 1]);
  assert.equal(ex2.mistakes.length, 1);
  assert.equal(T.exercises.accuracy(ex2), 0);
});

test('Quiz: chấm lại khi đáp án đổi thành lựa chọn của người học; lỗi có lời tự giải thích thì giữ, đánh dấu đã huỷ', () => {
  const { Q, st, T } = loadQuiz();
  const ex = quizEx();
  st().exercises.push(ex);
  play(Q, ex, { q1: 0, q2: 2, q3: 2 }, { confident: true }); // q2: chọn C, khoá B
  assert.equal(ex.mistakes.filter((m) => m.qid === 'q2').length, 1);
  ex.questions[1].answer = 'C';
  Q.regrade('e1');
  assert.equal(ex.mistakes.find((m) => m.qid === 'q2'), undefined, 'theo đáp án mới bạn chưa từng sai câu này');
  assert.deepEqual([ex.correct, ex.total], [3, 3]);

  const ex2 = quizEx({ id: 'e2' });
  st().exercises.push(ex2);
  play(Q, ex2, { q1: 0, q2: 2, q3: 2 }, { confident: true });
  ex2.mistakes.find((m) => m.qid === 'q2').why = 'lý do';
  ex2.questions[1].answer = 'C';
  Q.regrade('e2');
  const m = ex2.mistakes.find((x) => x.qid === 'q2');
  assert.ok(m && m.voided === true && m.fixed === true, 'lỗi có lời tự giải thích được giữ, đánh dấu đã huỷ');
  assert.ok(!T.exercises.allMistakes(st()).some((x) => x.id === m.id), 'lỗi đã huỷ không tính');
  assert.ok(T.exercises.allMistakes(st(), { voided: true }).some((x) => x.id === m.id));
  assert.equal(T.exercises.mistakeCount(ex2), 0);
  // Làm lại mà chọn sai lần nữa: lỗi được tính lại
  play(Q, ex2, { q1: 0, q2: 1, q3: 2 });
  assert.ok(!m.voided);
  assert.equal(T.exercises.mistakeCount(ex2), 1);
});

const TRO_LY_MARK = '(Đáp án do trợ lý đề xuất';
const exampleEntry = (part) => check(loadAll(PATHS.examples)).find((x) => x.id.includes(part));

/**
 * Bài mẫu Part 6–7 đồng bộ vào kho của quiz (câu 177 có đáp án trợ lý C, câu 178 chưa có đáp án).
 * resync(mut) sửa bản sao session.json của bài mẫu rồi đồng bộ lại; setKey(L) điền khoá tài liệu cho câu 177.
 */
function p67Quiz() {
  const app = loadQuiz();
  const e = exampleEntry('part6-7');
  app.T.content.sync(app.st(), compile([e]));
  const exOf = () => app.st().exercises.find((x) => x.contentKey && x.contentKey.endsWith(':p7-email-lich-trinh'));
  const resync = (mut) => {
    const j = clone(e.json);
    mut(j, j.exercises.findIndex((x) => x.id === 'p7-email-lich-trinh'));
    return app.T.content.sync(app.st(), compile([{ ...e, json: j }]));
  };
  const setKey = (letter) => resync((j, xi) => {
    const r = applyAnswers(j.exercises[xi], [{ no: 177, letter, line: 1 }], { source: 'tai-lieu', overwrite: true });
    assert.deepEqual(r.errors, []);
    j.exercises[xi] = r.exercise;
  });
  const q = (no) => exOf().questions.find((x) => x.no === no);
  return { ...app, e, exOf, resync, setKey, q };
}

test('Đồng bộ: thẻ ôn tạo từ lỗi sai đi theo đáp án mới (trừ chữ người học tự sửa trên thẻ)', () => {
  const a = p67Quiz();
  const ex = a.exOf();
  assert.deepEqual([a.q(177).answer, a.q(177).answerSource], ['C', 'tro-ly']);
  play(a.Q, ex, { [a.q(177).id]: 0 });
  const m = ex.mistakes.find((x) => x.qid === a.q(177).id);
  const card = a.T.exercises.mistakeToCard(a.st(), ex.id, m.id);
  assert.ok(card.example.startsWith(TRO_LY_MARK), card.example);
  const r = a.setKey('B');
  assert.ok(r.exercisesUpdatedIds.includes(ex.id));
  assert.match(m.answer, /^\(B\)/);
  assert.equal(card.meaning, m.answer);
  assert.equal(card.example, m.explain);
  assert.ok(!card.example.startsWith(TRO_LY_MARK), 'lời giải cũ của trợ lý không còn trên thẻ');
  card.meaning = 'của tôi';
  a.setKey('D');
  assert.equal(card.meaning, 'của tôi', 'chữ người học tự sửa trên thẻ được giữ');
  assert.match(m.answer, /^\(D\)/);

  // Giáo viên xác nhận cùng chữ C: thẻ bỏ tiền tố trợ lý
  const b = p67Quiz();
  const exb = b.exOf();
  play(b.Q, exb, { [b.q(177).id]: 0 });
  const cardB = b.T.exercises.mistakeToCard(b.st(), exb.id, exb.mistakes.find((x) => x.qid === b.q(177).id).id);
  b.setKey('C');
  assert.match(cardB.meaning, /^\(C\)/);
  assert.ok(!cardB.example.startsWith(TRO_LY_MARK), cardB.example);
});

test('Quiz: đáp án bị rút lại (null) thì sổ lỗi và thẻ để trống, bài cần chấm lại; chấm lại bỏ câu đó khỏi điểm', () => {
  const a = p67Quiz();
  const ex = a.exOf();
  const answers = Object.fromEntries(ex.questions.map((q) => [q.id, q.no === 177 ? 0 : Math.max(0, 'ABCD'.indexOf(q.answer || 'A'))]));
  play(a.Q, ex, answers);
  const [correct, total] = [ex.correct, ex.total];
  const m = ex.mistakes.find((x) => x.qid === a.q(177).id);
  const card = a.T.exercises.mistakeToCard(a.st(), ex.id, m.id);
  a.resync((j, xi) => {
    const q = j.exercises[xi].questions.find((x) => x.no === 177);
    q.answer = null;
    delete q.answerSource;
    delete q.explain;
  });
  assert.equal(m.answer, '');
  assert.equal(card.meaning, '');
  assert.equal(a.Q.staleCount(ex), 1);
  const r = a.Q.regrade(ex.id);
  assert.deepEqual([r.correct, r.total], [correct, total - 1]);
  assert.ok(m.voided, 'lỗi đã có thẻ ôn được giữ, đánh dấu đã huỷ');
  assert.equal(a.Q.staleCount(ex), 0);
});

test('Đồng bộ: đáp án đến sau chỉ tới bài cần chấm lại (exercisesUpdatedIds, staleCount, nhãn "Có đáp án mới")', () => {
  const a = p67Quiz();
  const ex = a.exOf();
  play(a.Q, ex, Object.fromEntries(ex.questions.map((q) => [q.id, 0])));
  assert.equal(a.q(178).answer, null);
  assert.match(text(a.T.views.exerciseStatus(ex)), /Đã làm/);
  const r = a.resync((j, xi) => { j.exercises[xi].questions.find((x) => x.no === 178).answer = 'A'; });
  assert.deepEqual(clone(r.exercisesUpdatedIds), [ex.id]);
  assert.ok(a.T.exercises.staleCount(ex) > 0);
  assert.match(text(a.T.views.exerciseStatus(ex)), /Có đáp án mới/);
  a.Q.regrade(ex.id);
  assert.match(text(a.T.views.exerciseStatus(ex)), /Đã làm/);
});

test('Đồng bộ: người học đã xoá buổi thì từ và bài còn giữ vẫn nhận cập nhật (vd. đáp án đến sau), không thêm gì mới', () => {
  const a = p67Quiz();
  const st = a.st();
  const s = st.sessions[0];
  a.T.content.ignore(st, 's:' + s.contentId);
  a.T.sessions.remove(st, s.id);
  const counts = [st.vocab.length, st.exercises.length];
  const card = st.vocab.find((v) => v.contentKey);
  const r = a.resync((j, xi) => {
    j.exercises[xi].questions.find((x) => x.no === 178).answer = 'A';
    j.vocab.find((v) => v.word === card.word).meaning = 'nghĩa mới';
    j.vocab.push({ word: 'itinerary-moi', meaning: 'từ mới' });
    j.exercises.push({ id: 'bai-moi', title: 'Bài mới', kind: 'homework', scope: '7', total: 3 });
  });
  assert.equal(r.exercisesUpdated, 1);
  assert.equal(a.q(178).answer, 'A');
  assert.equal(card.meaning, 'nghĩa mới');
  assert.equal(st.sessions.length, 0, 'buổi không bị tạo lại');
  assert.deepEqual([st.vocab.length, st.exercises.length], counts, 'không thêm từ, bài mới cho buổi đã xoá');
});

test('Đồng bộ: sửa ngày chuyển cả bài và từ của buổi; buổi trống ở ngày mới được gộp, buổi có ghi chú thì giữ', () => {
  const { T, st: get } = loadQuiz();
  const st = get();
  const e = exampleEntry('part5');
  T.content.sync(st, compile([e]));
  const ses = st.sessions[0];
  const [todo, done] = st.exercises;
  Object.assign(done, { status: 'done', doneAt: '2026-09-25', attempts: [{ at: '2026-09-25' }] });
  const moved = st.vocab[0];
  moved.date = '2026-09-20'; // người học tự đổi ngày thẻ này
  const resync = (date) => { const j = clone(e.json); j.date = date; return T.content.sync(st, compile([{ ...e, json: j }])); };
  // Buổi trống do lịch lớp tạo ở ngày mới (có giờ học): gộp vào buổi bài học
  const blank = T.sessions.create(st, { date: '2026-09-26', time: '18:30', status: 'planned' });
  let r = resync('2026-09-26');
  assert.equal(ses.date, '2026-09-26');
  assert.equal(todo.date, '2026-09-26');
  assert.equal(done.date, '2026-09-25', 'bài đã làm không được giao sau ngày làm');
  assert.equal(moved.date, '2026-09-20', 'thẻ người học tự đổi ngày được giữ');
  assert.ok(st.vocab.filter((v) => v !== moved).every((v) => v.date === '2026-09-26'));
  assert.deepEqual([done.status, done.doneAt, done.attempts.length], ['done', '2026-09-25', 1]);
  assert.ok(!st.sessions.includes(blank), 'buổi trống cùng ngày được gộp');
  assert.deepEqual(clone(r.sessionsMerged), [e.id]);
  assert.equal(ses.time, e.json.time || '18:30');
  assert.match(T.content.summarize(r), /gộp 1 buổi trống/);
  // Buổi ở ngày mới đã có ghi chú: giữ cả hai, báo để người học tự chép rồi xoá
  const kept = T.sessions.create(st, { date: '2026-09-27', status: 'planned', notes: { cues: '', main: 'ghi chú của tôi', summary: '' } });
  r = resync('2026-09-27');
  assert.ok(st.sessions.includes(kept));
  assert.equal(st.sessions.filter((x) => x.date === '2026-09-27').length, 2);
  assert.deepEqual(clone(r.sessionsSameDay), [e.id]);
  assert.match(T.content.summarize(r), /1 ngày có hai buổi/);
});

test('Thống kê: part của câu hỏi (bài L, mix) cho thống kê theo Part, bộ lọc sổ lỗi sai và loại lỗi mặc định', () => {
  const { T, Q, st } = loadQuiz();
  const e = exampleEntry('nghe-part1-4');
  T.content.sync(st(), compile([e]));
  const ex = st().exercises.find((x) => x.contentKey.endsWith(':nghe-part1-3'));
  assert.equal(ex.scope, 'L');
  // Chọn sai mọi câu có đáp án
  play(Q, ex, Object.fromEntries(ex.questions.map((q) => [q.id, q.answer ? ('ABCD'.indexOf(q.answer) + 1) % (q.choices || 4) : 0])));
  const want = {};
  for (const q of ex.questions.filter((x) => x.answer)) want[q.part] = (want[q.part] || 0) + 1;
  const got = Object.fromEntries(T.exercises.partStats(st()).filter((r) => r.total).map((r) => [String(r.part.id), r.total]));
  assert.deepEqual(got, want);
  const ms = T.exercises.allMistakes(st());
  assert.ok(ms.length > 0);
  for (const m of ms) assert.equal(m.scope, String(ex.questions.find((q) => q.id === m.qid).part));
  const mix = { id: 'mx', title: 'Mix', scope: 'mix', status: 'todo', mistakes: [], attempts: [], questions: [
    { id: 'a', part: '3', choices: 4, answer: 'A' }, { id: 'b', part: '7', options: ['a', 'b', 'c', 'd'], answer: 'A' }, { id: 'c', part: '5', options: ['a', 'b', 'c', 'd'], answer: 'A' }] };
  st().exercises.push(mix);
  play(Q, mix, { a: 1, b: 1, c: 1 });
  assert.deepEqual(clone(mix.mistakes.map((m) => m.errorType)), ['listening', 'reading', 'grammar']);
});

test('Quiz: câu chưa có đáp án không hiện explain sau khi bấm Kiểm tra', () => {
  const { Q, st, page } = loadQuiz();
  const ex = quizEx({ questions: [{ id: 'q1', no: 101, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: null, explain: 'Đáp án đúng là (B).' }] });
  st().exercises.push(ex);
  Q.begin(ex);
  Object.assign(Q.quiz, { checked: true, answers: { q1: { chosen: 0, confident: false, correct: null } } });
  const out = text(page.render({ state: st(), params: { id: ex.id }, query: {} }));
  assert.match(out, /chưa có đáp án để chấm/);
  assert.ok(!out.includes('Đáp án đúng là'), out);
  ex.questions[0].answer = 'B';
  assert.ok(text(page.render({ state: st(), params: { id: ex.id }, query: {} })).includes('Đáp án đúng là'));
});

test('Quiz: lần làm trên giấy hiện ngày (không giờ), bài không câu hỏi hiện trạng thái trống', () => {
  const { st, page } = loadQuiz();
  const ex = quizEx({ status: 'done', correct: 18, total: 20,
    attempts: [{ at: '2026-09-10', correct: 12, total: 20, seconds: 0, predicted: null, retry: false, paper: true, answers: {} }] });
  st().exercises.push(ex);
  const out = text(page.render({ state: st(), params: { id: ex.id }, query: {} }));
  assert.ok(out.includes('10/09/2026 · trên giấy'), out);
  assert.ok(out.includes('12/20'));
  assert.ok(!/phút/.test(out.split('Các lần làm')[1].split('Mẹo')[0]), 'không có thời gian thì không ghi "phút"');
  st().exercises.push({ id: 'e9', title: 'Giấy', questions: [] });
  assert.match(text(page.render({ state: st(), params: { id: 'e9' }, query: {} })), /chưa có câu hỏi/);
});

test('views.scoreText: chưa chấm hiện "–", đề thi thử một phần hiện điểm phần đó (hợp đồng 4, 5)', () => {
  const { T } = loadQuiz();
  const s = (ex) => text(T.views.scoreText(ex));
  assert.equal(s({ status: 'done', total: 16, correct: null }), '–/16 · chưa chấm');
  assert.equal(s({ status: 'done', total: null, correct: null, questions: [{}] }), 'chưa chấm');
  assert.equal(s({ status: 'done', total: null, correct: null }), '—');
  assert.equal(s({ status: 'done', total: 10, correct: 7 }), '7/10 70%');
  assert.equal(s({ kind: 'mock', listening: 320, reading: null, status: 'done' }), '320 chỉ Listening · ước tính');
  assert.equal(s({ kind: 'mock', listening: 300, reading: 280, status: 'done' }), '580 L 300 · R 280 · ước tính');
  assert.equal(s({ status: 'todo', total: 10, correct: 7 }), '—');
});

// ---------- Cấu trúc ứng dụng ----------
test('index.html nạp đủ mọi tệp js/ theo thứ tự tầng: core → domain → data/content.js → features → app.js (F94)', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []));
  const js = srcs.filter((f) => f.startsWith('js/'));
  assert.deepEqual([...js].sort(), walk('js').sort(), 'mỗi tệp js/ phải có đúng một <script> trong index.html');
  const rank = (f) => {
    if (f === 'js/boot.js') return -0.5; // chạy đồng bộ trước mọi tầng (chủ đề, phông chữ), không phụ thuộc TA
    if (f.startsWith('js/core/') || f === 'assets/linh-vat/danh-sach.js') return 0;   // danh sách linh vật: dữ liệu sinh, nạp ngay sau namespace
    if (f.startsWith('js/domain/')) return 1;
    if (f === 'data/content.js') return 2;
    if (f.startsWith('js/features/')) return 3;
    if (f === 'js/app.js') return 4;
    return -1;
  };
  for (const f of srcs) assert.notEqual(rank(f), -1, `<script> lạ: ${f}`);
  srcs.forEach((f, i) => i && assert.ok(rank(srcs[i - 1]) <= rank(f), `sai thứ tự tầng: ${srcs[i - 1]} trước ${f}`));
  assert.equal(srcs.filter((f) => f === 'data/content.js').length, 1);
  assert.equal(srcs[0], 'js/boot.js');
  assert.equal(srcs[1], 'js/core/namespace.js');
  assert.equal(srcs[2], 'assets/linh-vat/danh-sach.js', 'danh sách linh vật nạp ngay sau namespace, trước core/store.js');
  // CSP của máy chủ (tools/lib/public.mjs APP_CSP) không cho script nội tuyến: không <script> không src, không on…="…"
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i, 'không có <script> nội tuyến trong index.html');
  assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i, 'không có thuộc tính sự kiện nội tuyến trong index.html');
  assert.equal(srcs[srcs.length - 1], 'js/app.js');
  const idx = FILES.map((f) => srcs.indexOf(f));
  assert.ok(idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1])), 'FILES trong test phải theo đúng thứ tự của index.html');
  assert.ok(html.includes('id="sr-status"'), 'vùng thông báo cho TA.ui.announce');
  assert.match(html, /<html[^>]*data-theme="light"/);
});

// ---------- Công cụ nội dung (tools/) ----------
test('slugify: tiêu đề dài vẫn cho tên thư mục hợp lệ (F85)', () => {
  const s = slugify('Part 7 — Đọc hiểu đoạn đơn: thư, e-mail, tin nhắn và quảng cáo');
  assert.match(s, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(s.length <= 48);
});

test('realDate: loại ngày không tồn tại (F86)', () => {
  assert.equal(realDate('2026-09-31'), false);
  assert.equal(realDate('2026-02-29'), false);
  assert.equal(realDate('2028-02-29'), true);
  assert.equal(realDate('2026-10-01'), true);
  assert.equal(realDate('2026-1-1'), false);
});

/** Chạy check() trên các buổi học viết vào thư mục tạm: { 'id-thu-muc': { json | raw, lesson? } } */
function checkTmp(sessions) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-check-'));
  try {
    for (const [id, x] of Object.entries(sessions)) {
      fs.mkdirSync(path.join(base, id));
      fs.writeFileSync(path.join(base, id, 'session.json'), x.raw ?? JSON.stringify(x.json));
      if (x.lesson != null) fs.writeFileSync(path.join(base, id, 'lesson.md'), x.lesson);
    }
    return check(loadAll(base));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
}
const msgs = (list) => list.map((x) => x.msg);

test('check(): sửa ngày nhưng giữ tên thư mục chỉ là lưu ý (F22)', () => {
  const [e] = checkTmp({ '2026-10-01-part6': { json: { date: '2026-10-02', title: 'Part 6' }, lesson: 'Nội dung' } });
  assert.deepEqual(msgs(e.errors), []);
  assert.equal(e.warnings.length, 1);
  assert.match(e.warnings[0].msg, /khác tiền tố thư mục/);
});

test('check(): trường sai kiểu không làm sập validator, chỉ báo lỗi schema (F87)', () => {
  const [e] = checkTmp({ '2026-10-01-x': { json: { date: '2026-10-01', title: 'Buổi học', vocab: {}, exercises: {} } } });
  assert.equal(e.errors.length, 2, JSON.stringify(e.errors));
  assert.ok(e.errors.every((x) => /phải có kiểu array/.test(x.msg)));
  assert.ok(e.errors.some((x) => x.msg.startsWith('/vocab')) && e.errors.some((x) => x.msg.startsWith('/exercises')));
  const BOM = String.fromCharCode(0xfeff);
  const [b] = checkTmp({ '2026-10-01-bom': { raw: BOM + JSON.stringify({ date: '2026-10-01', title: 'BOM' }), lesson: 'x' } });
  assert.deepEqual(msgs(b.errors), [], 'session.json có BOM (PowerShell) vẫn đọc được');
});

test('check(): câu hỏi thiếu options/choices là lỗi (F88)', () => {
  const [e] = checkTmp({ '2026-10-01-p5': { json: { date: '2026-10-01', title: 'Part 5', exercises: [{ id: 'bt', title: 'Bài tập', kind: 'homework', scope: '5',
    questions: [{ id: 'q1', prompt: 'The report is ___ by Friday.', answer: 'B', explain: 'x' }] }] } } });
  assert.ok(e.errors.some((x) => x.msg.includes('cần "options"')), JSON.stringify(e.errors));
});

test('check(): đường dẫn ngoài dự án, tuyệt đối, data: và ngày không có thật là lỗi; #page= hợp lệ (F86)', () => {
  const res = (url) => ({ label: 'x', url });
  const [e] = checkTmp({ '2026-10-01-res': { lesson: 'x', json: { date: '2026-10-01', title: 'Tài liệu',
    resources: [res('../Toeic-x/notes.txt'), res('C:\\x\\a.pdf'), res('data:text/html,x'), res('README.md#page=2'), res('https://example.com/a.pdf')],
    exercises: [{ id: 'bt', title: 'Bài tập', scope: '5', total: 10, dueDate: '2026-09-31' }] } } });
  const at = (i) => e.errors.filter((x) => x.msg.startsWith(`/resources/${i}:`)).map((x) => x.msg).join(' | ');
  assert.match(at(0), /nằm ngoài thư mục dự án/);
  assert.match(at(1), /phải là https:\/\//);
  assert.match(at(2), /phải là https:\/\//);
  assert.equal(at(3), '');
  assert.equal(at(4), '');
  assert.ok(e.errors.some((x) => x.msg.startsWith('/exercises/0') && /không tồn tại/.test(x.msg)));
  const [d] = checkTmp({ '2026-02-30-x': { lesson: 'x', json: { date: '2026-02-30', title: 'Buổi học' } } });
  assert.ok(d.errors.some((x) => /không tồn tại/.test(x.msg)));
});

test('check(): audio/ảnh sai định dạng hoặc đặt nhầm trường được cảnh báo (F32)', () => {
  const q = (id, k, file) => ({ id, choices: 4, answer: null, [k]: `tai-lieu/x/${file}` });
  const [e] = checkTmp({ '2026-10-01-nghe': { json: { date: '2026-10-01', title: 'Nghe', exercises: [{ id: 'p1', title: 'Part 1', scope: '1',
    questions: [q('q1', 'audio', 'a.amr'), q('q2', 'audio', 'b.aac'), q('q3', 'image', 'c.mp3'), q('q4', 'image', 'd.heic')] }] } } });
  const w = (i) => e.warnings.filter((x) => x.msg.startsWith(`/exercises/0/questions/${i}:`)).map((x) => x.msg).join(' | ');
  assert.match(w(0), /định dạng \.amr/);
  assert.equal(w(1), '');
  assert.match(w(2), /đặt vào "audio"/);
  assert.match(w(3), /\.heic/);
});

// ---------- Schema nội dung bản 4: chép chính tả, đề thi thử, từ điển ----------
test('check(): bài chép chính tả (dictations): id, nguồn và tệp, mốc tăng dần, chồng lấn ≤ 0,2 s là lỗi; câu dài, nhiều từ, focus ngoài bài là lưu ý', () => {
  const WAV = 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p3-hoi-thoai-1.wav';
  const seg = (start, end, text = 'Did you call the caterer?') => ({ start, end, text });
  const run = (...dictations) => checkTmp({ '2026-10-09-ct': { lesson: 'x', json: { date: '2026-10-09', title: 'Chép chính tả', dictations } } })[0];
  const at = (list, i) => list.filter((x) => x.msg.startsWith(`/dictations/${i}`)).map((x) => x.msg).join(' | ');
  const ok = { id: 'ct-1', title: 'Hội thoại 1', source: 'tai-lieu', media: { path: WAV }, segments: [seg(0, 3.1), seg(3.0, 7.4), seg(7.5, 9)], focus: [0, 2] };
  let e = run(ok);
  assert.deepEqual(msgs(e.errors), []);
  assert.deepEqual(msgs(e.warnings).filter((m) => !/tệp giữ chỗ/.test(m)), [], 'chồng lấn 0,1 s là được');
  assert.ok(msgs(e.warnings).some((m) => /media\.path: .*tệp giữ chỗ của bài mẫu/.test(m)), 'buổi thật dùng tệp của bài mẫu thì nhắc');
  e = run(ok, { ...ok, title: 'Bài trùng id' });
  assert.match(at(e.errors, 1), /id bài chép chính tả "ct-1" bị lặp/);
  // Mốc: chồng lấn, thứ tự, start < end, thiếu mốc khi có tệp nghe
  e = run({ ...ok, segments: [seg(0, 3.1), seg(2.8, 5)] });
  assert.match(at(e.errors, 0), /segments\/1: chồng lấn câu trên 0,3 s \(tối đa 0,2 s\)/);
  e = run({ ...ok, segments: [seg(5, 7), seg(1, 2), seg(8, 8)] });
  assert.match(at(e.errors, 0), /segments\/1: câu không theo thứ tự thời gian/);
  assert.match(at(e.errors, 0), /segments\/2: "start" \(8\) phải nhỏ hơn "end" \(8\)/);
  e = run({ ...ok, segments: [{ text: 'Thiếu mốc.' }, { start: 1, text: 'Thiếu end.' }] });
  assert.match(at(e.errors, 0), /segments\/0: cần "start" và "end"/);
  assert.match(at(e.errors, 0), /segments\/1: cần cả "start" và "end"/);
  // Nguồn và tệp: thiếu, không có thật, ngoài tai-lieu/, sai đuôi, vừa tệp vừa giọng máy
  e = run({ ...ok, media: {} }, { ...ok, id: 'ct-2', media: { path: 'tai-lieu/khong-co/a.mp3' } }, { ...ok, id: 'ct-3', media: { path: '../ngoai.mp3' } },
    { ...ok, id: 'ct-4', media: { path: 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p1-q1.png' } }, { ...ok, id: 'ct-5', media: { path: WAV, tts: true } });
  assert.match(at(e.errors, 0), /nguồn "tai-lieu" cần "media": \{ "path"/);
  assert.match(at(e.errors, 1), /media\.path: không tìm thấy tệp "tai-lieu\/khong-co\/a\.mp3"/);
  assert.match(at(e.errors, 2), /media\.path: "\.\.\/ngoai\.mp3" phải là tệp trong tai-lieu\//);
  assert.match(at(e.errors, 3), /media\.path: .*đuôi phải là \.mp3/);
  assert.match(at(e.errors, 4), /chọn một/);
  // Giọng máy: không cần tệp, không cần mốc; YouTube cần mã video
  e = run({ id: 'ct-tts', title: 'Câu ví dụ', source: 'tts', media: { tts: true }, segments: [{ text: 'The shipment was delayed.' }] },
    { id: 'ct-yt', title: 'Video YouTube', source: 'youtube', segments: [seg(0, 2)] }, { id: 'ct-tts2', title: 'Thiếu tts', source: 'tts', segments: [{ text: 'x y' }] });
  assert.equal(at(e.errors, 0), '');
  assert.match(at(e.errors, 1), /nguồn "youtube" cần "youtubeId"/);
  assert.match(at(e.errors, 2), /nguồn "tts" cần "media": \{ "tts": true \}/);
  // Lưu ý: câu dài hơn 20 s, nhiều hơn 40 từ, focus ngoài bài
  const long = Array.from({ length: 41 }, (_, k) => `w${k}`).join(' ');
  e = run({ ...ok, segments: [seg(0, 21), seg(21, 25, long)], focus: [1, 2, 7] });
  assert.deepEqual(msgs(e.errors), []);
  const w = msgs(e.warnings).join(' | ');
  assert.match(w, /segments\/0: câu dài 21 s \(hơn 20 s\)/);
  assert.match(w, /segments\/1: câu có 41 từ \(hơn 40\)/);
  assert.match(w, /"focus" có chỉ số ngoài bài \(2, 7\)/);
  // Schema: trường lạ, nguồn lạ, chữ quá dài
  e = run({ ...ok, audio: WAV, source: 'mp3', segments: [{ start: 0, end: 1, text: 'x'.repeat(401) }] });
  const s = msgs(e.errors).join(' | ');
  assert.match(s, /trường không hợp lệ "audio"/);
  assert.match(s, /"tai-lieu", "tts", "youtube"/);
  assert.match(s, /tối đa 400 ký tự/);
  // Đuôi tệp của validator khớp đuôi ứng dụng phát được (TA.util.mediaPath audio + video)
  for (const ext of [...DICTATION_MEDIA_EXT, 'exe', 'png', 'avi']) {
    const p = `tai-lieu/x/a.${ext}`;
    assert.equal(DICTATION_MEDIA_EXT.includes(ext), !!(U.mediaPath(p, 'audio') || U.mediaPath(p, 'video')), ext);
  }
});

test('check(): đề thi thử (exam): tệp nghe, đề in phải có thật; mốc câu tăng dần, có trong questions; có đề in thì câu chỉ cần choices và khoá; thiếu hơn 10% đáp án là lưu ý', () => {
  const WAV = 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p1-q1.wav';
  const PNG = 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p1-q1.png';
  const q = (no, part, answer = 'A') => ({ id: `q${no}`, no, part, choices: part === '2' ? 3 : 4, answer, answerSource: 'tai-lieu' });
  const nul = (no) => ({ id: `q${no}`, no, part: '7', choices: 4, answer: null });
  const QS = [q(1, '1'), q(7, '2', 'B'), q(32, '3', 'C'), q(101, '5', 'D'), q(147, '7')];
  const run = (exam, questions = QS) => checkTmp({ '2026-10-12-de': { lesson: 'x', json: { date: '2026-10-12', title: 'Đề thi thử',
    exercises: [{ id: 'de-1', title: 'Đề thi thử 1', kind: 'mock', scope: 'full', exam, questions }] } } })[0];
  const own = (list) => msgs(list).filter((m) => !/tệp giữ chỗ/.test(m));
  const full = { layout: 'cbt', listening: { audio: WAV, cues: [{ no: 1, start: 0 }, { no: 7, start: 12.5 }, { no: 32, start: 40 }] },
    timing: { reading: 75 }, rules: { listeningBack: false, readingReview: true, pauseAudio: false }, paper: PNG };
  let e = run(full);
  assert.deepEqual(msgs(e.errors), []);
  assert.deepEqual(own(e.warnings), [], 'phiếu trả lời: câu chỉ có choices và khoá, không nhắc thiếu đề hay lời giải');
  // Không có đề in mà MỌI câu đều trống: đề nằm trong sách của người học, cũng là phiếu trả lời (hợp lệ; đợt C2, lệnh mock new không có --pdf)
  e = run({ layout: 'cbt', listening: { audio: WAV } });
  assert.deepEqual(msgs(e.errors), []);
  assert.deepEqual(own(e.warnings), [], 'đề trong sách: không nhắc thiếu đề hay lời giải');
  // Không có đề in mà chỉ MỘT SỐ câu trống (đề chưa điền xong): câu trống vẫn phải có chữ như bài tập thường (luật cũ giữ nguyên);
  // câu Part 1–2 trống chỉ hợp lệ khi đề có băng nghe riêng (exam.listening)
  const partial = QS.map((x) => (x.no === 101 ? { id: 'q101', no: 101, part: '5', prompt: 'The report is due ___ Friday.', options: ['by', 'until', 'within', 'since'], answer: 'D', answerSource: 'tai-lieu', explain: 'Hạn chót: by.' } : x));
  const bareAt = (list) => list.filter((x) => /cần ít nhất một trong: prompt, audio, image, passage/.test(x.msg)).map((x) => Number(x.msg.match(/questions\/(\d+)/)[1]));
  assert.deepEqual(bareAt(run({ layout: 'cbt', listening: { audio: WAV } }, partial).errors), [2, 4], 'câu 32 (Part 3) và 147 (Part 7)');
  e = run({ layout: 'cbt' }, partial);
  assert.deepEqual(bareAt(e.errors), [0, 1, 2, 4], 'không có băng nghe riêng: câu Part 1–2 trống cũng là lỗi');
  assert.ok(e.warnings.some((x) => /chưa có "explain"/.test(x.msg)));
  // Câu thiếu cả options lẫn choices vẫn là lỗi khi có đề in
  e = run(full, [{ id: 'q1', no: 1, part: '1', answer: 'A', answerSource: 'tai-lieu' }]);
  assert.match(msgs(e.errors).join(' | '), /cần "choices" \(số lựa chọn trên phiếu trả lời/);
  // Tệp không có, đuôi sai; mốc lùi, trùng, câu không có
  e = run({ listening: { audio: 'tai-lieu/khong-co/nghe.mp3', cues: [{ no: 7, start: 10 }, { no: 32, start: 9 }, { no: 32, start: 20 }, { no: 99, start: 30 }] }, paper: 'tai-lieu/khong-co/de.docx' });
  const all = msgs(e.errors).join(' | ');
  assert.match(all, /exam: listening\.audio: không tìm thấy tệp "tai-lieu\/khong-co\/nghe\.mp3"/);
  assert.match(all, /exam: paper: "tai-lieu\/khong-co\/de\.docx": đuôi phải là \.pdf/);
  assert.match(all, /cues\/1: mốc phải tăng dần/);
  assert.match(all, /cues\/2: câu 32 có hai mốc/);
  assert.match(all, /cues\/3: câu 99 không có trong "questions"/);
  assert.match(msgs(run({ paper: 'https://x.test/de.pdf' }).errors).join(' | '), /paper: .*phải là tệp trong tai-lieu\//);
  // Thiếu đáp án hơn 10% số câu: lưu ý; đúng 10% thì không
  e = run({ paper: PNG }, [...QS.slice(0, 4), nul(148)]);
  assert.match(own(e.warnings).join(' | '), /đề thi thử còn 1\/5 câu chưa có đáp án \(hơn 10%\)/);
  const ten = [...QS, ...[148, 149, 150, 151].map((n) => q(n, '7')), nul(152)];
  assert.deepEqual(own(run({ paper: PNG }, ten).warnings), []);
  // Schema: trường lạ trong exam, layout lạ
  const sch = msgs(run({ ...full, layout: 'giay', sound: WAV }).errors).join(' | ');
  assert.match(sch, /exam: trường không hợp lệ "sound"/);
  assert.match(sch, /exam\/layout: phải là một trong: "cbt"/);
  // Đường dẫn tệp (paper, media.path) giữ nguyên từng byte: không nhắc NFC, formatJSON không đổi
  const nfdPath = `tai-lieu/khong-co/${'đề thi'.normalize('NFD')}.pdf`;
  assert.ok(!msgs(run({ paper: nfdPath }).warnings).some((m) => /NFD/.test(m)));
  const back = JSON.parse(formatJSON({ exercises: [{ id: 'x', exam: { paper: nfdPath } }], dictations: [{ id: 'y', media: { path: nfdPath } }] }));
  assert.deepEqual([back.exercises[0].exam.paper, back.dictations[0].media.path], [nfdPath, nfdPath]);
});

test('check(): khối dict (nguồn theo danh sách, dạng từ chỉ chữ cái, CEFR A1–C2; senses rỗng là lưu ý) và ipa2', () => {
  const run = (v) => checkTmp({ '2026-10-01-tu': { lesson: 'x', json: { date: '2026-10-01', title: 'Từ vựng', vocab: [{ word: 'record', meaning: 'hồ sơ', ...v }] } } })[0];
  const dict = {
    retrieved: '2026-10-02',
    senses: [{ pos: 'n', en: 'a written account of something', vi: 'hồ sơ, bản ghi', source: 'oewn' }, { pos: 'v', vi: 'ghi lại', source: 'vi-wiktionary' }],
    forms: { plural: 'records', past: 'recorded', pastParticiple: 'recorded', ing: 'recording', source: 'agid' },
    family: [{ word: 'recorder', pos: 'n' }], synonyms: ['document'], antonyms: [],
    collocations: [{ text: 'keep a record', source: 'datamuse', score: 0.73 }],
    examples: [{ en: 'Please keep a record of all expenses.', vi: 'Hãy ghi lại mọi khoản chi.', source: 'tro-ly' }],
    level: { cefr: 'A2', tsl: 412, ngsl: 985, bsl: 10, nawl: 3 },
  };
  let e = run({ dict, ipa: '/ˈrekərd/', ipa2: '/ˈrekɔːd/', ipa2Source: 'wiktionary' });
  assert.deepEqual([msgs(e.errors), msgs(e.warnings)], [[], []]);
  e = run({ dict: { ...dict, senses: [{ pos: 'n', en: 'x', source: 'google' }], forms: { plural: 'record$', source: 'agid' }, level: { cefr: 'D1' } } });
  const all = msgs(e.errors).join(' | ');
  assert.match(all, /dict\/senses\/0\/source: phải là một trong: "oewn", "wiktionary", "vi-wiktionary", "datamuse", "tatoeba", "tro-ly", "tai-lieu"/);
  assert.match(all, /dict\/forms\/plural: không khớp mẫu/);
  assert.match(all, /dict\/level\/cefr: phải là một trong: "A1"/);
  assert.match(msgs(run({ dict: { retrieved: '2026-10-02', senses: [] } }).warnings).join(' | '), /"dict" chưa có nghĩa nào/);
  assert.match(msgs(run({ dict: { senses: [{ pos: 'n', source: 'oewn' }] } }).warnings).join(' | '), /nghĩa không có "en" lẫn "vi"/);
  // ipa2: trống, trùng ipa, nguồn khi không có phiên âm, quá dài
  assert.match(msgs(run({ ipa2: '  ' }).errors).join(' | '), /"ipa2" trống/);
  assert.match(msgs(run({ ipa: '/ˈrekɔːd/', ipa2: '/ˈrekɔːd/' }).warnings).join(' | '), /"ipa2" trùng "ipa"/);
  assert.match(msgs(run({ ipa2Source: 'wiktionary' }).warnings).join(' | '), /có "ipa2Source" nhưng không có "ipa2"/);
  assert.match(msgs(run({ ipa2: 'x'.repeat(81) }).errors).join(' | '), /tối đa 80 ký tự/);
});

test('compile(): bài chép chính tả có hash và vào hash tổng; buổi không có bài giữ nguyên đầu ra và hash; sessionStats đếm bài', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-ct-'));
  try {
    const write = (id, json) => {
      fs.mkdirSync(path.join(base, id));
      fs.writeFileSync(path.join(base, id, 'session.json'), JSON.stringify(json));
      fs.writeFileSync(path.join(base, id, 'lesson.md'), 'x');
    };
    const d = { id: 'ct-1', title: 'Câu ví dụ', source: 'tts', media: { tts: true }, segments: [{ text: 'The shipment was delayed.' }] };
    write('2026-10-09-ct', { date: '2026-10-09', title: 'Chép chính tả', dictations: [d] });
    write('2026-10-10-p5', { date: '2026-10-10', title: 'Part 5', vocab: [{ word: 'venue', meaning: 'địa điểm' }] });
    const entries = check(loadAll(base));
    assert.deepEqual(entries.flatMap((e) => e.errors), []);
    const out = compile(entries);
    const [a, b] = out.sessions;
    assert.deepEqual([a.dictations.length, a.dictations[0].id], [1, 'ct-1']);
    assert.match(a.dictations[0].hash, /^[0-9a-f]{12}$/);
    assert.ok(!('dictations' in b), 'buổi không có bài chép chính tả: đầu ra như trước bản 4');
    const legacy = (s) => [s.id, s.hash, s.vocab.map((v) => v.hash), s.exercises.map((x) => x.hash)];
    assert.equal(compile([entries[1]]).hash, contentHash([legacy(b)]), 'hash tổng của buổi không có bài tính như trước');
    const changed = compile([{ ...entries[0], json: { ...entries[0].json, dictations: [{ ...d, segments: [{ text: 'The shipment arrived.' }] }] } }, entries[1]]);
    assert.notEqual(changed.hash, out.hash, 'sửa bài chép chính tả thì hash tổng đổi (ứng dụng đồng bộ lại)');
    assert.equal(changed.sessions[0].hash, a.hash, 'hash của buổi không tính bài chép chính tả');
    assert.notEqual(changed.sessions[0].dictations[0].hash, a.dictations[0].hash);
    assert.deepEqual(entries.map((e) => sessionStats(e).dictations), [1, 0]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('loadAll(): bỏ chú thích HTML trong lesson.md; khung trống được cảnh báo (F84)', () => {
  const [e] = checkTmp({ '2026-10-01-trong': { json: { date: '2026-10-01', title: 'Buổi học' }, lesson: '<!-- gợi ý -->\n' } });
  assert.equal(e.lesson, '');
  assert.ok(e.warnings.some((x) => /chưa có nội dung/.test(x.msg)));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-lesson-'));
  try {
    fs.mkdirSync(path.join(base, '2026-10-01-ab'));
    fs.writeFileSync(path.join(base, '2026-10-01-ab', 'session.json'), JSON.stringify({ date: '2026-10-01', title: 'Buổi AB' }));
    fs.writeFileSync(path.join(base, '2026-10-01-ab', 'lesson.md'), 'A <!-- x --> B');
    assert.equal(compile(check(loadAll(base))).sessions[0].material, 'A  B');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('check(): session.json là null, số, mảng hoặc có khoá lặp là lỗi (trước đây buổi biến mất khỏi build mà "0 lỗi")', () => {
  for (const raw of ['null', '0', 'false', '""', '[]', '42']) {
    const [e] = checkTmp({ '2026-10-20-x': { raw, lesson: 'x' } });
    assert.equal(e.errors.length, 1, `${raw}: ${JSON.stringify(e.errors)}`);
    assert.match(e.errors[0].msg, /phải là một đối tượng/);
    assert.equal(compile([e]).sessions.length, 0);
  }
  // "vocab" viết hai lần: JSON.parse giữ bản cuối (rỗng), bản đầu biến mất
  const dup = '{\n  "date": "2026-10-20",\n  "title": "Part 5",\n  "vocab": [{ "word": "despite", "meaning": "mặc dù" }],\n  "vocab": []\n}';
  const [d] = checkTmp({ '2026-10-20-x': { raw: dup, lesson: 'x' } });
  assert.deepEqual(msgs(d.errors).length, 1);
  assert.match(d.errors[0].msg, /khoá "vocab" bị lặp ở dòng 5/);
  // Khoá lặp lồng trong câu hỏi; khoá giống nhau ở hai đối tượng khác nhau thì không phải lặp; chuỗi có \" và : không làm lệch
  assert.deepEqual(duplicateKeys('{"a": [{"answer": "A", "x": "\\":", "answer": null}], "b": {"answer": 1}}').map((x) => x.key), ['answer']);
  assert.deepEqual(duplicateKeys(JSON.stringify({ a: [{ id: 1 }, { id: 2 }], b: { id: 3 } })), []);
});

test('check(): chữ NFD là lưu ý, ký tự điều khiển là lỗi; source "chưa kèm đáp án"; ví dụ điền sẵn câu chưa có đáp án; word còn số thứ tự; tệp giữ chỗ của bài mẫu', () => {
  const nfd = 'lịch trình'.normalize('NFD');
  const [n] = checkTmp({ '2026-10-20-nfd': { json: { date: '2026-10-20', title: 'Part 5', vocab: [{ word: 'itinerary', meaning: nfd }] }, lesson: `Bài ${nfd}` } });
  assert.deepEqual(msgs(n.errors), []);
  assert.ok(n.warnings.some((x) => /NFD.*\/vocab\/0\/meaning/.test(x.msg)), JSON.stringify(n.warnings));
  assert.ok(n.warnings.some((x) => x.file.endsWith('lesson.md') && /NFD/.test(x.msg)));
  const nul = String.fromCharCode(0);
  const [c] = checkTmp({ '2026-10-20-ctrl': { json: { date: '2026-10-20', title: 'Part 5', vocab: [{ word: `a${nul}c`, meaning: `x${String.fromCharCode(0xfffd)}` }] }, lesson: 'x' } });
  assert.equal(c.errors.filter((x) => /ký tự điều khiển/.test(x.msg)).length, 2, JSON.stringify(c.errors));

  const opts = ['themselves', 'them', 'their', 'theirs'];
  const q = (no, answer, prompt) => ({ id: `q${no}`, no, prompt, options: opts, answer, ...(answer ? { answerSource: 'tai-lieu', explain: 'Vì…' } : {}) });
  const session = (answer, extra = {}) => ({ date: '2026-09-29', title: 'Part 5: Đại từ', source: 'BTVN buổi 8 (giáo viên gửi, chưa kèm đáp án)',
    vocab: [{ word: 'intern', meaning: 'thực tập sinh', example: 'The interns completed the training themselves without any help.' }],
    exercises: [{ id: 'p5', title: 'Đại từ', kind: 'homework', scope: '5', questions: [q(102, answer, 'The interns completed the training ___ without any help.')] }], ...extra });
  const [open] = checkTmp({ '2026-09-29-p5': { json: session(null), lesson: 'x' } });
  assert.ok(open.warnings.some((x) => /lấy từ câu 102 của bài tập/.test(x.msg)), JSON.stringify(open.warnings));
  assert.ok(!open.warnings.some((x) => /"source"/.test(x.msg)), 'còn câu chưa có đáp án thì source "chưa kèm đáp án" vẫn đúng');
  const [done] = checkTmp({ '2026-09-29-p5': { json: session('A'), lesson: 'x' } });
  assert.ok(done.warnings.some((x) => /lấy từ câu 102 của bài tập/.test(x.msg)), 'đã có đáp án vẫn lộ: thẻ từ hiện trước khi người học làm bài');
  assert.ok(done.warnings.some((x) => /"source" còn ghi chưa kèm đáp án/.test(x.msg)));
  const noExample = [{ word: 'intern', meaning: 'thực tập sinh' }];
  const [fixed] = checkTmp({ '2026-09-29-p5': { json: session('A', { source: 'BTVN buổi 8; đáp án: cô gửi 02/10', vocab: noExample }), lesson: 'x' } });
  assert.deepEqual(msgs(fixed.warnings), []);
  const [other] = checkTmp({ '2026-09-29-p5': { json: session(null, { vocab: [{ ...noExample[0], example: 'Two interns joined the sales team this week.' }] }), lesson: 'x' } });
  assert.deepEqual(msgs(other.warnings).filter((m) => /của bài tập/.test(m)), [], 'câu ví dụ không lấy từ bài tập thì không bị báo');

  const [w] = checkTmp({ '2026-10-20-w': { lesson: 'x', json: { date: '2026-10-20', title: 'Part 3', vocab: [
    { word: '1. accommodate /əˈkɒmədeɪt/', meaning: 'cung cấp chỗ ở' }, { word: '- **reimburse**', meaning: 'hoàn tiền' }, { word: '24-hour', meaning: '24 giờ' }],
  resources: [{ label: 'x', url: 'content/examples/2026-10-02-vi-du-nghe-part1-4/media/p3-hoi-thoai-1.wav' }] } } });
  const wm = msgs(w.warnings).join(' | ');
  assert.match(wm, /\/vocab\/0: từ "1\. accommodate/);
  assert.match(wm, /\/vocab\/1: từ "- \*\*reimburse\*\*"/);
  assert.ok(!/\/vocab\/2/.test(wm), wm);
  assert.match(wm, /\/resources\/0: .*tệp giữ chỗ của bài mẫu/);
});

test('Hồi quy vòng 2: khoá có chữ màu hoặc ghi chú sau chữ cái; từ vựng trùng tên cột; đường dẫn trong .tmp/', () => {
  const keys = (t) => parseAnswerKey(t).keys.map((x) => `${x.no}${x.letter}`).join(' ');
  // read in chữ màu thành {màu đỏ: B}: khoá chép từ read vẫn đọc được
  assert.equal(keys('101. {màu đỏ: B}\n102. {màu đỏ: C}'), '101B 102C');
  // Ghi chú tiếng Việt sau chữ cái không làm mất cặp (vẫn bỏ "2 cách", "10 a.m.")
  assert.equal(keys('101. B vì sau giới từ cần danh từ\n102. C là đáp án'), '101B 102C');
  assert.equal(keys('Có 2 cách làm\n10 a.m.'), '');
  // Từ trùng tên cột thường gặp vẫn là từ vựng; chỉ hàng có từ hai tên cột trở lên mới là hàng tiêu đề
  const rows = (t) => { const r = parseVocabText(t); return (r.rows || r).map((x) => `${x.word}=${x.meaning}`); };
  assert.deepEqual(rows('from - từ\nnote - ghi chú\nexample - ví dụ'), ['from=từ', 'note=ghi chú', 'example=ví dụ']);
  assert.deepEqual(rows('Từ\tNghĩa\nfrom\ttừ'), ['from=từ']);
  assert.equal(vocabRowProblem({ word: 'note', meaning: 'ghi chú' }), '');
  assert.match(vocabRowProblem({ word: 'deadline', meaning: '{màu đỏ: hạn chót}' }), /\{màu/);
  // Tệp trong .tmp/ bị clean xoá: tham chiếu tới đó là lỗi ngay khi check
  const [t] = checkTmp({ '2026-10-20-tmp': { lesson: 'x', json: { date: '2026-10-20', title: 'Part 1: Tranh', resources: [{ label: 'Ảnh', url: '.tmp/hinh/image1.png' }] } } });
  assert.ok(t.errors.some((x) => /\/resources\/0.*\.tmp\//.test(x.msg)), JSON.stringify(t.errors));
});

/** Bản sao tạm của tools/ + schema (+ bài mẫu nếu cần) để chạy CLI và máy chủ mà không đụng content/ thật. */
function tmpProject({ examples = false } = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-cli-'));
  const root = path.join(dir, 'app');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions'), { recursive: true });
  if (examples) fs.cpSync(PATHS.examples, path.join(root, 'content', 'examples'), { recursive: true });
  return { dir, root };
}

test('CLI: lỗi thân thiện, đọc được BOM, từ chối ngày không có thật; hook trả mã 2 (F87, F86)', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = (args, input) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], { cwd: root, input, encoding: 'utf8' });
    const id = '2026-10-01-part5';
    const sdir = path.join(root, 'content', 'sessions', id);
    fs.mkdirSync(sdir);
    const file = path.join(sdir, 'session.json');
    fs.writeFileSync(file, String.fromCharCode(0xfeff) + JSON.stringify({ date: '2026-10-01', title: 'Part 5' }));

    let r = cli(['vocab', id, 'missing.txt']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /không có tệp này/);
    assert.ok(!/\n\s+at /.test(r.stderr), `không in stack trace: ${r.stderr}`);

    fs.writeFileSync(path.join(root, 'words.txt'), '# từ mới\nagenda\t/əˈdʒendə/\tchương trình nghị sự\n');
    r = cli(['vocab', id, 'words.txt']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readJSON(file).vocab, [{ word: 'agenda', meaning: 'chương trình nghị sự', ipa: '/əˈdʒendə/' }]);

    r = cli(['new', '--date', '2026-09-31', '--title', 'x']);
    assert.equal(r.status, 1);
    assert.ok(!fs.existsSync(path.join(root, 'content', 'sessions', '2026-09-31-x')));

    fs.writeFileSync(file, JSON.stringify({ date: '2026-10-01', title: 'Part 5', vocab: {} }));
    r = cli(['hook'], JSON.stringify({ tool_input: { file_path: file } }));
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /phải có kiểu array/);
    r = cli(['hook'], JSON.stringify({ tool_input: { file_path: path.join(root, 'README.md') } }));
    assert.equal(r.status, 0, 'tệp ngoài content/ thì hook bỏ qua');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Harness v2: công cụ cho agent (zip, docx, read, attach, answers, status, hook) ----------
// Bản sao eval (tools/evals/grade.mjs setup) cố ý không có tools/evals/: các test cần nó thì bỏ qua
const EVALS = path.join(ROOT, 'tools', 'evals');
const NO_EVALS = !fs.existsSync(path.join(EVALS, 'grade.mjs')) && 'bản sao eval không có tools/evals/';

/** Chạy CLI của một bản sao tạm; NHIP_TODAY cố định "hôm nay" để kết quả không phụ thuộc ngày chạy. */
const cliAt = (root) => (args, input, env = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args],
  { cwd: root, input, encoding: 'utf8', env: { ...process.env, NHIP_TODAY: '2026-09-30', ...env } });

function writeSession(root, id, json, lesson) {
  const dir = path.join(root, 'content', 'sessions', id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'session.json');
  fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  if (lesson != null) fs.writeFileSync(path.join(dir, 'lesson.md'), lesson);
  return file;
}

const DOCX_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** .docx tối giản dựng bằng writeZip: body là phần trong <w:body>, rels thêm quan hệ cho document.xml. */
function makeDocx(body, { rels = '', numbering = '', media = {}, parts = {} } = {}) {
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${REL_NS}/${type}" Target="${target}"/>`;
  const RELS = (x) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
  const files = [
    { name: '[Content_Types].xml', data: '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: '_rels/.rels', data: RELS(rel('rId1', 'officeDocument', 'word/document.xml')) },
    { name: 'word/document.xml', data: `<w:document ${DOCX_NS}><w:body>${body}</w:body></w:document>` },
    { name: 'word/_rels/document.xml.rels', data: RELS((numbering ? rel('rNum', 'numbering', 'numbering.xml') : '') + rels) },
  ];
  if (numbering) files.push({ name: 'word/numbering.xml', data: `<w:numbering ${DOCX_NS}>${numbering}</w:numbering>` });
  for (const [name, data] of Object.entries(media)) files.push({ name: `word/media/${name}`, data });
  for (const [name, data] of Object.entries(parts)) files.push({ name, data }); // đầu trang, chú thích, phần nhúng…
  return writeZip(files);
}
const relX = (id, type, target) => `<Relationship Id="${id}" Type="${REL_NS}/${type}" Target="${target}"/>`;
const wr = (text, rPr = '') => `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const wp = (inner, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${inner}</w:p>`;
const numPr = (id) => `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'); // chỉ cần đúng byte, không cần ảnh hoàn chỉnh
const imageDocx = (png = PNG) => makeDocx(
  wp(wr('Nhìn tranh:') + '<w:r><w:drawing><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rImg"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></w:drawing></w:r>'),
  { rels: `<Relationship Id="rImg" Type="${REL_NS}/image" Target="media/image1.png"/>`, media: { 'image1.png': png } },
);

test('zip: writeZip → readZip giữ nguyên nội dung, cùng đầu vào cho cùng byte; tệp hỏng báo lỗi tiếng Việt', () => {
  const bin = Buffer.alloc(10 * 1024);
  for (let i = 0; i < bin.length; i++) bin[i] = (i * 131 + (i >> 7)) & 0xff;
  const entries = [
    { name: 'a.txt', data: 'Xin chào, tiếng Việt có dấu' },
    { name: 'bin/data.bin', data: bin },
    { name: 'thư mục/tệp.txt', data: 'tên tệp không phải ASCII' },
    { name: 'rong.txt', data: '' },
  ];
  const zip = writeZip(entries);
  const back = readZip(zip);
  assert.deepEqual([...back.keys()], entries.map((e) => e.name));
  for (const e of entries) assert.ok(back.get(e.name).equals(Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8')), e.name);
  assert.ok(writeZip(entries).equals(zip), 'cùng đầu vào phải cho cùng byte');
  assert.throws(() => readZip(Buffer.from('không phải tệp zip, chỉ là một đoạn chữ đủ dài để đọc thử')), /không phải tệp ZIP/);
  assert.throws(() => readZip(zip.subarray(0, Math.floor(zip.length / 2))), /không phải tệp ZIP|bị hỏng|bị cắt cụt/);
  const enc = Buffer.from(zip);
  const cd = enc.readUInt32LE(enc.length - 22 + 16); // mục đầu tiên trong thư mục trung tâm
  enc.writeUInt16LE(enc.readUInt16LE(cd + 8) | 1, cd + 8);
  assert.throws(() => readZip(enc), /được mã hoá/);
});

test('docx: đề mẫu btvn-buoi-10.docx ra Markdown đủ tiêu đề, danh sách, bảng, định dạng; khoá đáp án đọc thẳng được', { skip: NO_EVALS }, () => {
  const { markdown, media } = docxToMarkdown(fs.readFileSync(path.join(EVALS, 'fixtures', 'btvn-buoi-10.docx')));
  for (const s of ['# BTVN buổi 10 (01/10): Part 5 Từ loại', '## Mẹo làm bài', '### Các bước', '- Sau mạo từ', '1. Đọc cả câu', '**danh từ**',
    '==trạng từ==', '*(the renovation of)*', '| **Từ** | **Loại từ** | **Nghĩa** |', '| --- | --- | --- |', '| shipment | n | lô hàng |']) {
    assert.ok(markdown.includes(s), `thiếu ${s}\n${markdown}`);
  }
  const key = ['101. <u>**A**</u>', '102. <u>**C**</u>', '103. <u>**B**</u>', '104. <u>**D**</u>', '105. <u>**B**</u>', '106. <u>**C**</u>'];
  assert.ok(markdown.includes(key.join('\n')), markdown);
  assert.deepEqual(media, []);
  assert.equal(markdown, markdown.normalize('NFC'));
  // Phần khoá do read in ra đưa thẳng vào answers được (bỏ dấu Markdown/HTML)
  const k = parseAnswerKey(markdown.slice(markdown.indexOf('## Đáp án')));
  assert.deepEqual(k.errors, []);
  assert.deepEqual(k.keys.map((x) => `${x.no}${x.letter}`), ['101A', '102C', '103B', '104D', '105B', '106C']);
});

test('docx: chỗ trống gạch chân thành ___, bỏ chữ ẩn và phần đã xoá, hộp chữ đọc một lần, liên kết ra [chữ](url)', () => {
  const U = '<w:u w:val="single"/>';
  const box = wp(wr('Hộp chữ mẹo'));
  const body = [
    wp(wr('The report is due') + `<w:r><w:rPr>${U}</w:rPr><w:tab/></w:r>` + wr(' Friday.')),
    wp(wr('Hiện') + wr('ẨN', '<w:vanish/>') + '<w:del w:id="1" w:author="GV"><w:r><w:delText>ĐÃ XOÁ</w:delText></w:r></w:del>' +
      '<w:ins w:id="2" w:author="GV"><w:r><w:t xml:space="preserve"> đã thêm</w:t></w:r></w:ins>'),
    wp('<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>' + box +
      '</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>' + box +
      '</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>'),
    wp(wr('Tra từ: ') + `<w:hyperlink r:id="rLink">${wr('Cambridge', `<w:rStyle w:val="Hyperlink"/>${U}`)}</w:hyperlink>`),
  ].join('');
  const { markdown } = docxToMarkdown(makeDocx(body, { rels: `<Relationship Id="rLink" Type="${REL_NS}/hyperlink" Target="https://dictionary.cambridge.org/" TargetMode="External"/>` }));
  assert.match(markdown, /The report is due ___ Friday\./);
  assert.ok(!/ẨN|ĐÃ XOÁ/.test(markdown), markdown);
  assert.match(markdown, /Hiện đã thêm/);
  assert.equal(markdown.split('Hộp chữ mẹo').length - 1, 1, markdown);
  assert.ok(markdown.includes('Tra từ: [Cambridge](https://dictionary.cambridge.org/)'), markdown);
  assert.ok(!markdown.includes('<u>'), markdown);
});

test('docx: đánh số theo numbering.xml (start, lvlText, chữ cái); thiếu styles/numbering vẫn ra tiêu đề và danh sách', () => {
  const lvl = (fmt, start, text) => `<w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
  const numbering = `<w:abstractNum w:abstractNumId="0">${lvl('decimal', 101, '%1.')}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1">${lvl('decimal', 1, 'Câu %1:')}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="2">${lvl('upperLetter', 1, '(%1)')}</w:abstractNum>` +
    [1, 2, 3].map((n) => `<w:num w:numId="${n}"><w:abstractNumId w:val="${n - 1}"/></w:num>`).join('');
  const body = [wp(wr('Một'), numPr(1)), wp(wr('Hai'), numPr(1)), wp(wr('Ba'), numPr(2)), wp(wr('arrive'), numPr(3)), wp(wr('arrival'), numPr(3))].join('');
  assert.equal(docxToMarkdown(makeDocx(body, { numbering })).markdown, '101. Một\n102. Hai\n\nCâu 1: Ba\n\n(A) arrive\n(B) arrival\n');
  const bare = [wp(wr('Tiêu đề'), '<w:pStyle w:val="Heading1"/>'), wp(wr('Mục đầu'), numPr(5)), wp(wr('Mục hai'), numPr(5))].join('');
  assert.equal(docxToMarkdown(makeDocx(bare)).markdown, '# Tiêu đề\n\n1. Mục đầu\n2. Mục hai\n');
});

// Hộp chữ như Word ghi: nhánh wps (Choice) và VML (Fallback)
const txbx = (inner) => '<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>'
  + `${inner}</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape><v:textbox><w:txbxContent>${inner}`
  + '</w:txbxContent></v:textbox></v:shape></w:pict></mc:Fallback></mc:AlternateContent>';
const blip = (rid) => `<w:r><w:drawing><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${rid}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></w:drawing></w:r>`;
const count = (s, x) => s.split(x).length - 1;

test('docx: nhiều hộp chữ trong một đoạn và nhóm hộp chữ đều đọc được, đúng thứ tự; ảnh trong hộp chữ một lần; ảnh thiếu tệp không được hứa trích', () => {
  const two = wp(wr('Questions 147-148 refer to the following notice.') + `<w:r>${txbx(wp(wr('NOTICE (147) ___')))}</w:r>` + `<w:r>${txbx(wp(wr('(A) arrive (B) arrival')))}</w:r>` + wr(' After'));
  let md = docxToMarkdown(makeDocx(two)).markdown;
  for (const s of ['Questions 147-148', 'NOTICE (147) ___', '(A) arrive (B) arrival']) assert.equal(count(md, s), 1, `${s}\n${md}`);
  assert.ok(md.indexOf('NOTICE') < md.indexOf('(A) arrive'), md);
  md = docxToMarkdown(makeDocx(wp([1, 2, 3, 4].map((i) => `<w:r>${txbx(wp(wr(`BOX ${i}`)))}</w:r>`).join('')))).markdown;
  assert.equal(md, 'BOX 1\n\nBOX 2\n\nBOX 3\n\nBOX 4\n');
  const group = '<w:r><mc:AlternateContent><mc:Choice Requires="wpg"><w:drawing><a:graphic><a:graphicData><wpg:wgp>'
    + ['G1', 'G2'].map((t) => `<wps:wsp><wps:txbx><w:txbxContent>${wp(wr(t))}</w:txbxContent></wps:txbx></wps:wsp>`).join('')
    + '</wpg:wgp></a:graphicData></a:graphic></w:drawing></mc:Choice><mc:Fallback><w:pict><v:group/></w:pict></mc:Fallback></mc:AlternateContent></w:r>';
  assert.equal(docxToMarkdown(makeDocx(wp(group))).markdown, 'G1\n\nG2\n');
  // Ảnh Part 1 nằm trong hộp chữ: một [hình], ở đoạn trong hộp; quan hệ trỏ tới ảnh không có trong gói: "thiếu tệp"
  const rels = relX('rImg', 'image', 'media/image1.png') + relX('rGone', 'image', 'media/image2.jpeg');
  const r = docxToMarkdown(makeDocx(wp(wr('Question 1.') + `<w:r>${txbx(wp(wr('Part 1 photo:') + blip('rImg')))}</w:r>`) + wp(wr('2.') + blip('rGone')),
    { rels, media: { 'image1.png': PNG } }));
  assert.equal(r.markdown, 'Question 1.\n\nPart 1 photo: [hình: image1.png]\n\n2. [hình: thiếu tệp image2.jpeg]\n');
  assert.deepEqual(r.media, ['image1.png']);
});

test('docx: phần nhúng altChunk (HTML, MHT) và SmartArt được đọc; phần nhúng không đọc được thì có dấu và lưu ý', () => {
  const html = '<html><head><style>p { color: red }</style></head><body><p>101. The shipment is expected to ____ at the warehouse.</p><p>(A) arrive&nbsp;(B) arrival</p></body></html>';
  let r = docxToMarkdown(makeDocx('<w:altChunk r:id="rA"/>', { rels: relX('rA', 'aFChunk', 'afchunk.htm'), parts: { 'word/afchunk.htm': html } }));
  assert.equal(r.markdown, '101. The shipment is expected to ____ at the warehouse.\n\n(A) arrive (B) arrival\n');
  assert.equal(r.embedded, true);
  const mht = 'MIME-Version: 1.0\r\nContent-Type: multipart/related; type="text/html"; boundary="----=mhtDocumentPart"\r\n\r\n------=mhtDocumentPart\r\n'
    + 'Content-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<html><body><p>102. C=C3=A2u h=\r\n=E1=BB=8Fi</p></body></html>\r\n------=mhtDocumentPart--\r\n';
  r = docxToMarkdown(makeDocx(wp(wr('BTVN buổi 9')) + '<w:altChunk r:id="rM"/>' + wp(wr('Hết.')), { rels: relX('rM', 'aFChunk', 'afchunk.mht'), parts: { 'word/afchunk.mht': mht } }));
  assert.equal(r.markdown, 'BTVN buổi 9\n\n102. Câu hỏi\n\nHết.\n');
  r = docxToMarkdown(makeDocx('<w:altChunk r:id="rR"/>', { rels: relX('rR', 'aFChunk', 'afchunk.rtf'), parts: { 'word/afchunk.rtf': '{\\rtf1 x}' } }));
  assert.match(r.markdown, /\[nội dung nhúng: afchunk\.rtf, chưa đọc được\]/);
  assert.match(r.warnings.join(), /altChunk.*Lưu \(Save\)/);
  // SmartArt: chữ các nút thành danh sách sau đoạn chứa sơ đồ (bỏ nút nối parTrans/sibTrans)
  const dgm = 'http://schemas.openxmlformats.org/drawingml/2006/diagram';
  const smart = `<w:r><w:drawing><a:graphic><a:graphicData uri="${dgm}"><dgm:relIds xmlns:dgm="${dgm}" r:dm="rDm"/></a:graphicData></a:graphic></w:drawing></w:r>`;
  const pt = (type, t) => `<dgm:pt modelId="${t}"${type ? ` type="${type}"` : ''}><dgm:t><a:p><a:r><a:t>${t}</a:t></a:r></a:p></dgm:t></dgm:pt>`;
  const data = `<dgm:dataModel xmlns:dgm="${dgm}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dgm:ptLst>`
    + `${pt('doc', '')}${pt('', 'Read whole sentence')}${pt('parTrans', 'x')}${pt('sibTrans', 'y')}${pt('', 'Identify word form')}</dgm:ptLst></dgm:dataModel>`;
  r = docxToMarkdown(makeDocx(wp(wr('Steps:') + smart), { rels: relX('rDm', 'diagramData', 'diagrams/data1.xml'), parts: { 'word/diagrams/data1.xml': data } }));
  assert.equal(r.markdown, 'Steps:\n\n- Read whole sentence\n- Identify word form\n');
  assert.equal(docxToMarkdown(makeDocx(wp(wr('Steps:') + smart))).markdown, 'Steps: [SmartArt]\n');
});

test('docx: tab kẻ đường dẫn thành ___; chữ khoanh tròn (EQ), trường HYPERLINK/QUOTE/SYMBOL; ký hiệu w:sym; ký tự vô hình bị bỏ', () => {
  const tab = '<w:r><w:tab/></w:r>';
  const tabs = (leader) => `<w:tabs><w:tab w:val="left" w:leader="${leader}" w:pos="5000"/></w:tabs>`;
  const md = (body) => docxToMarkdown(makeDocx(body)).markdown;
  assert.equal(md(wp(wr('101. The shipment is expected to') + tab + wr(' at the warehouse.'), tabs('underscore'))), '101. The shipment is expected to ___ at the warehouse.\n');
  assert.equal(md(wp(wr('102. Ms. Park submits her reports') + tab + wr(', so …'), tabs('dot'))), '102. Ms. Park submits her reports ___ , so …\n');
  assert.equal(md(wp(wr('a') + tab + wr('b'), tabs('none'))), 'a b\n');
  assert.equal(md(wp(wr('Tên:') + '<w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="dot"/></w:r>')), 'Tên: ___\n');

  const fld = (instr, result) => '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' + instr.map((t) => `<w:r><w:instrText xml:space="preserve">${t}</w:instrText></w:r>`).join('')
    + (result != null ? `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${result}` : '') + '<w:r><w:fldChar w:fldCharType="end"/></w:r>';
  const key = md(wp(wr('Đáp án: 101. ') + fld(['eq \\o\\ac(', '○', ',A)']) + wr(' 102. ') + fld(['eq \\o\\ac(○,\\s\\up1(C))'])));
  assert.equal(key, 'Đáp án: 101. ==(A)== 102. ==(C)==\n');
  assert.deepEqual(parseAnswerKey(key).keys.map((k) => `${k.no}${k.letter}`), ['101A', '102C']);
  assert.equal(md(wp(wr('Audio: ') + fld([' HYPERLINK "https://drive.google.com/file/d/AUDIO123/view" '], wr('Part 2 audio', '<w:u w:val="single"/>')))),
    'Audio: [Part 2 audio](https://drive.google.com/file/d/AUDIO123/view)\n');
  assert.equal(md(wp(`<w:fldSimple w:instr=" HYPERLINK &quot;https://example.com/a.mp3&quot; ">${wr('audio file')}</w:fldSimple>`)), '[audio file](https://example.com/a.mp3)\n');
  assert.equal(md(wp(wr('Answer: ') + fld(['QUOTE "B"']) + wr(' · ') + fld(['SYMBOL 252 \\f "Wingdings" \\s 11']) + wr(' trang ') + fld(['PAGE'], wr('3')))), 'Answer: B · ✓ trang 3\n');

  const sym = (font, ch) => `<w:r><w:sym w:font="${font}" w:char="${ch}"/></w:r>`;
  assert.equal(md(wp(wr('punctual (adj) ') + sym('Symbol', 'F0AE') + wr(' punctually (adv)'))), 'punctual (adj) → punctually (adv)\n');
  assert.equal(md(wp(wr('(A) arrive ') + sym('Wingdings', 'F0FC') + wr(' ') + sym('Wingdings 2', 'F052') + wr(' ') + sym('Webdings', 'F021'))),
    '(A) arrive ✓ ☑ [ký hiệu Webdings F021]\n');
  const [SHY, ZW, NNB] = [0xad, 0x200b, 0x202f].map((c) => String.fromCharCode(c));
  const inv = md(wp(wr(`Vocabulary: punc${SHY}tu${SHY}ally · Mr.${NNB}Park ze${ZW}ro`)));
  assert.equal(inv, 'Vocabulary: punctually · Mr. Park zero\n');
});

test('docx: nền ô/đoạn tô màu thành ==…== (trừ cả hàng, cả cột), chữ màu {màu …}, gạch ngang ~~…~~; tiêu đề giữ chỗ trống và gạch chân', () => {
  const tc = (t, fill) => `<w:tc>${fill ? `<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr>` : ''}${wp(wr(t))}</w:tc>`;
  const tr = (cells) => `<w:tr>${cells.join('')}</w:tr>`;
  const Y = 'FFFF00';
  const grid = `<w:tbl>${tr(['Câu', 'A', 'B', 'C', 'D'].map((t) => tc(t, 'BDD6EE')))}${tr([tc('101'), tc('arrive', Y), tc('arrival'), tc('arriving'), tc('arrived')])}`
    + `${tr([tc('102'), tc('punctual'), tc('punctuality'), tc('punctually', Y), tc('punctuate')])}</w:tbl>`;
  const r = docxToMarkdown(makeDocx(grid + wp(wr('103. (A) renovate ') + wr('(B) renovation', '<w:color w:val="FF0000"/>') + wr(' (C) renovated', '<w:color w:val="000000"/>'))
    + wp(wr('104. (A) consider (B) considerable'), `<w:shd w:val="clear" w:fill="${Y}"/>`) + wp(wr('(A) meet', '<w:strike/>') + wr(' (B) meeting'))));
  assert.equal(r.markdown, '| Câu | A | B | C | D |\n| --- | --- | --- | --- | --- |\n| 101 | ==arrive== | arrival | arriving | arrived |\n'
    + '| 102 | punctual | punctuality | ==punctually== | punctuate |\n\n103. (A) renovate {màu đỏ: (B) renovation} (C) renovated\n\n==104. (A) consider (B) considerable==\n\n~~(A) meet~~ (B) meeting\n');
  assert.match(r.warnings.join(), /1 đoạn chữ màu.*có thể là đáp án/);
  // Cột số câu tô nền ở mọi hàng là trang trí
  const col = `<w:tbl>${tr([tc('101', 'BDD6EE'), tc('A', Y), tc('B')])}${tr([tc('102', 'BDD6EE'), tc('A'), tc('B', Y)])}</w:tbl>`;
  assert.equal(docxToMarkdown(makeDocx(col)).markdown, '| 101 | ==A== | B |\n| --- | --- | --- |\n| 102 | A | ==B== |\n');
  // Dòng câu hỏi đặt kiểu Heading: chỗ trống gạch chân và lựa chọn gạch chân (dấu đáp án) không mất
  const h = wp(wr('Câu 1. The shipment is expected to ') + wr('          ', '<w:u w:val="single"/>') + wr(' at the warehouse. (A) arrive ')
    + wr('(B) arrival', '<w:b/><w:u w:val="single"/>'), '<w:pStyle w:val="Heading1"/>');
  assert.equal(docxToMarkdown(makeDocx(h)).markdown, '# Câu 1. The shipment is expected to ___ at the warehouse. (A) arrive <u>(B) arrival</u>\n');
});

test('docx: đầu/chân trang, chú thích, nhận xét in ở cuối, có dấu tại chỗ; chữ ẩn chỉ đếm (hidden: true thì in {ẩn: …})', () => {
  const hdr = (tag, t) => `<w:${tag} ${DOCX_NS}>${wp(wr(t))}</w:${tag}>`;
  const parts = {
    'word/header1.xml': hdr('hdr', 'BTVN buổi 9 – 25/9'), 'word/header2.xml': hdr('hdr', 'BTVN buổi 9 – 25/9'), 'word/footer1.xml': hdr('ftr', 'Audio: https://example.com/a.mp3'),
    'word/footnotes.xml': `<w:footnotes ${DOCX_NS}><w:footnote w:type="separator" w:id="-1">${wp('<w:r><w:separator/></w:r>')}</w:footnote>`
      + `<w:footnote w:id="1">${wp('<w:r><w:footnoteRef/></w:r>' + wr(' Key 102: C'))}</w:footnote></w:footnotes>`,
    'word/comments.xml': `<w:comments ${DOCX_NS}><w:comment w:id="0" w:author="GV">${wp(wr('Đáp án C (punctually)'))}</w:comment></w:comments>`,
  };
  const rels = relX('h1', 'header', 'header1.xml') + relX('h2', 'header', 'header2.xml') + relX('f1', 'footer', 'footer1.xml')
    + relX('fn', 'footnotes', 'footnotes.xml') + relX('cm', 'comments', 'comments.xml');
  const body = wp(wr('102. Ms. Park submits her reports ___.') + '<w:r><w:footnoteReference w:id="1"/></w:r><w:commentRangeStart w:id="0"/>' + wr(' Xem')
    + '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>') + wp(wr('101. The shipment') + wr(' Đáp án: A', '<w:vanish/>'));
  const r = docxToMarkdown(makeDocx(body, { rels, parts }));
  assert.equal(r.markdown, '102. Ms. Park submits her reports ___.[chú thích 1] Xem[nhận xét 0]\n\n101. The shipment\n\n## (Đầu trang)\n\nBTVN buổi 9 – 25/9\n\n'
    + '## (Chân trang)\n\nAudio: https://example.com/a.mp3\n\n## (Chú thích)\n\n[chú thích 1] Key 102: C\n\n## (Nhận xét)\n\n[nhận xét 0] Đáp án C (punctually)\n');
  assert.equal(r.hidden, 1);
  assert.match(docxToMarkdown(makeDocx(body, { rels, parts }), { hidden: true }).markdown, /101\. The shipment \{ẩn: Đáp án: A\}/);
});

test('docx: đánh số bằng lvlOverride (bắt đầu 101) và kiểu danh sách (numStyleLink); đoạn rất dài không chậm theo bình phương', () => {
  const lvl = (fmt, start, text) => `<w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/></w:lvl>`;
  const numbering = `<w:abstractNum w:abstractNumId="0">${lvl('decimal', 1, '%1.')}</w:abstractNum>`
    + `<w:abstractNum w:abstractNumId="10"><w:styleLink w:val="OptList"/>${lvl('upperLetter', 1, '(%1)')}</w:abstractNum>`
    + '<w:abstractNum w:abstractNumId="11"><w:numStyleLink w:val="OptList"/></w:abstractNum>'
    + `<w:abstractNum w:abstractNumId="12"><w:styleLink w:val="BulList"/>${lvl('bullet', 1, '•')}</w:abstractNum>`
    + '<w:abstractNum w:abstractNumId="13"><w:numStyleLink w:val="BulList"/></w:abstractNum>'
    + '<w:num w:numId="5"><w:abstractNumId w:val="11"/></w:num>'
    + `<w:num w:numId="6"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0">${lvl('decimal', 101, '%1.')}</w:lvlOverride></w:num>`
    + '<w:num w:numId="7"><w:abstractNumId w:val="13"/></w:num>';
  const body = [wp(wr('The shipment …'), numPr(6)), wp(wr('arrive'), numPr(5)), wp(wr('arrival'), numPr(5)), wp(wr('Ms. Park …'), numPr(6)), wp(wr('mẹo'), numPr(7))].join('');
  assert.equal(docxToMarkdown(makeDocx(body, { numbering })).markdown, '101. The shipment …\n\n(A) arrive\n(B) arrival\n\n102. Ms. Park …\n\n- mẹo\n');

  // Chữ dán từ web thành MỘT đoạn nhiều dòng (Shift+Enter), mỗi dòng có số in đậm: trước đây 8000 dòng mất ~14 giây
  const line = (n) => wr(`${n}.`, '<w:b/>') + wr(' The shipment is expected to ___ at the warehouse by Thursday.');
  const n = 6000;
  const t0 = Date.now();
  const one = docxToMarkdown(makeDocx(wp(Array.from({ length: n }, (_, i) => line(i + 1)).join('<w:r><w:br/></w:r>')))).markdown;
  assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
  const many = docxToMarkdown(makeDocx(Array.from({ length: n }, (_, i) => wp(line(i + 1))).join(''))).markdown;
  assert.equal(one, many.replace(/\n\n/g, '\n'));
});

test('docx: ảnh thành [hình: tên] và được trích vào mediaDir; tệp Word cũ (OLE) báo lỗi rõ', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-docx-'));
  try {
    const { markdown, media } = docxToMarkdown(imageDocx(), { mediaDir: path.join(dir, 'hinh') });
    assert.match(markdown, /Nhìn tranh: \[hình: image1\.png\]/);
    assert.deepEqual(media, ['image1.png']);
    assert.ok(fs.readFileSync(path.join(dir, 'hinh', 'image1.png')).equals(PNG));
    // DOCX thứ hai cũng có image1.png (Word đặt tên như nhau) nhưng khác ảnh: đặt tên mới, không ghi đè ảnh của tệp đầu
    const other = Buffer.concat([PNG, Buffer.from('khac')]);
    const second = docxToMarkdown(imageDocx(other), { mediaDir: path.join(dir, 'hinh') });
    assert.deepEqual(second.media, ['image1-2.png']);
    assert.match(second.markdown, /\[hình: image1-2\.png\]/);
    assert.ok(fs.readFileSync(path.join(dir, 'hinh', 'image1.png')).equals(PNG), 'ảnh của DOCX đầu còn nguyên');
    assert.ok(fs.readFileSync(path.join(dir, 'hinh', 'image1-2.png')).equals(other));
    // Chạy lại với DOCX đầu: ảnh giống hệt thì dùng lại tên cũ, không tạo tệp mới
    assert.deepEqual(docxToMarkdown(imageDocx(), { mediaDir: path.join(dir, 'hinh') }).media, ['image1.png']);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'hinh')).sort(), ['image1-2.png', 'image1.png']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const ole = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(504)]);
  assert.throws(() => docxToMarkdown(ole), /\(Word \.doc/);
  // Gói Office khác (Excel, PowerPoint): báo chưa hỗ trợ thay vì "không có chữ"
  const pkgRels = (t) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="${t}"/></Relationships>`;
  const xlsx = writeZip([{ name: '_rels/.rels', data: pkgRels('xl/workbook.xml') }, { name: 'xl/workbook.xml', data: '<workbook/>' }]);
  assert.throws(() => docxToMarkdown(xlsx), /Excel \(\.xlsx\).*CSV UTF-8/);
  const pptx = writeZip([{ name: '_rels/.rels', data: pkgRels('ppt/presentation.xml') }, { name: 'ppt/presentation.xml', data: '<p:presentation/>' }]);
  assert.throws(() => docxToMarkdown(pptx), /PowerPoint \(\.pptx\)/);
});

test('CLI read: gợi ý một dòng cho PDF/ảnh/âm thanh; lỗi rõ cho tệp không đọc được; --out ghi UTF-8, --media trích ảnh', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const inbox = path.join(root, 'content', '_inbox');
    fs.mkdirSync(inbox, { recursive: true });
    for (const f of ['de.pdf', 'anh.jpg', 'nghe.mp3']) {
      fs.writeFileSync(path.join(inbox, f), 'x');
      const r = cli(['read', `content/_inbox/${f}`]);
      assert.equal(r.status, 0, r.stderr);
      assert.equal(r.stdout.trim().split('\n').length, 1, r.stdout);
    }
    assert.equal(cli(['read', 'khong-co.docx']).status, 1);
    assert.equal(cli(['read', 'content']).status, 1, 'thư mục');
    fs.writeFileSync(path.join(inbox, 'la.xyz'), Buffer.from([0, 1, 2, 3, 0, 255]));
    const bad = cli(['read', 'content/_inbox/la.xyz']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /Chưa đọc được định dạng \.xyz/);

    // Chỗ trống "________" (4 dấu trở lên) rút thành ___; tên có một dấu gạch dưới giữ nguyên
    fs.writeFileSync(path.join(inbox, 'p6.txt'), 'It is (131) ________. Use (132) ____ or ___ in file_name.\n');
    assert.equal(cli(['read', 'content/_inbox/p6.txt']).stdout, 'It is (131) ___. Use (132) ___ or ___ in file_name.\n');
    fs.writeFileSync(path.join(inbox, 'gach.docx'), makeDocx(wp(wr('The shipment is expected to ________ at the warehouse.'))));
    assert.match(cli(['read', 'content/_inbox/gach.docx']).stdout, /expected to ___ at the warehouse/);

    fs.writeFileSync(path.join(inbox, 'Bài có ảnh.docx'), imageDocx());
    writeSession(root, '2026-10-01-anh', { date: '2026-10-01', title: 'Ảnh' }, '');
    const outMd = path.join(dir, 'tam', 'bai.md'); // thư mục tạm ngoài dự án
    const r = cli(['read', 'content/_inbox/Bài có ảnh.docx', '--out', outMd, '--media', 'tai-lieu/2026-10-01-anh/hinh']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readFileSync(outMd, 'utf8'), docxToMarkdown(imageDocx()).markdown);
    assert.ok(fs.readFileSync(path.join(root, 'tai-lieu', '2026-10-01-anh', 'hinh', 'image1.png')).equals(PNG));
    assert.match(r.stderr, /Đã trích 1 ảnh/);

    // Lệnh chạy không cần hỏi quyền nên tự giữ ranh giới: --out chỉ ghi tệp .md/.txt MỚI trong thư mục tạm ngoài dự án,
    // --media chỉ vào tai-lieu/<id>/… của buổi đã có; không ghi đè mã, cấu hình, tệp của người học
    const tool = fs.readFileSync(path.join(root, 'tools', 'content.mjs'));
    const refused = [
      [['--out', 'tools/content.mjs'], /chỉ ghi tệp \.md/], [['--out', '.claude/settings.json'], /chỉ ghi tệp \.md/],
      [['--out', 'content/_inbox/p6.md'], /chỉ ghi vào \.tmp\//], [['--out', 'ghi-chu.md'], /chỉ ghi vào \.tmp\//], [['--out', 'content'], /chỉ ghi tệp/],
      [['--out', outMd], /đã có tệp này.*--force/], [['--media', '.claude'], /--media chỉ trích ảnh/],
      [['--media', 'tai-lieu/2026-09-09-khong-co/hinh'], /--media chỉ trích ảnh/],
    ];
    for (const [extra, why] of refused) {
      const x = cli(['read', 'content/_inbox/Bài có ảnh.docx', ...extra]);
      assert.equal(x.status, 1, extra.join(' '));
      assert.match(x.stderr, why, extra.join(' '));
    }
    assert.ok(fs.readFileSync(path.join(root, 'tools', 'content.mjs')).equals(tool));
    assert.ok(!fs.existsSync(path.join(root, '.claude')) && !fs.existsSync(path.join(inbox, 'p6.md')));
    assert.equal(fs.readFileSync(outMd, 'utf8'), docxToMarkdown(imageDocx()).markdown, 'tệp đã có không bị ghi đè');
    assert.equal(cli(['read', 'content/_inbox/p6.txt', '--out', outMd, '--force']).status, 0, '--force ghi đè tệp tạm');
    assert.match(fs.readFileSync(outMd, 'utf8'), /It is \(131\) ___/);
    // .tmp/ ở gốc dự án là chỗ tệp tạm của agent: ghi (và ghi lại) không cần --force; ảnh cũng trích được vào đó
    for (let k = 0; k < 2; k++) assert.equal(cli(['read', 'content/_inbox/p6.txt', '--out', '.tmp/p6.md']).status, 0, `lần ${k + 1}`);
    assert.match(fs.readFileSync(path.join(root, '.tmp', 'p6.md'), 'utf8'), /It is \(131\) ___/);
    assert.equal(cli(['read', 'content/_inbox/Bài có ảnh.docx', '--media', '.tmp/hinh']).status, 0);
    assert.ok(fs.existsSync(path.join(root, '.tmp', 'hinh', 'image1.png')));
    const same = cli(['read', outMd, '--out', outMd, '--force']);
    assert.equal(same.status, 1);
    assert.match(same.stderr, /trùng tệp đang đọc/);
    // Tệp ngoài dự án (và ngoài thư mục tạm): chỉ đọc với --ngoai-du-an, khi người học đưa đúng đường dẫn đó
    const outside = [process.env.SystemRoot && path.join(process.env.SystemRoot, 'win.ini'), '/etc/hosts', '/etc/passwd'].find((f) => f && fs.existsSync(f));
    if (outside) {
      const o = cli(['read', outside]);
      assert.deepEqual([o.status, o.stdout], [1, '']);
      assert.match(o.stderr, /nằm ngoài dự án.*--ngoai-du-an/);
      assert.equal(cli(['read', outside, '--ngoai-du-an']).status, 0);
    }

    // UTF-16 có BOM (Excel "Unicode Text"): giải mã đúng, cả LE và BE
    const u16 = 'shipment\tlô hàng\n';
    fs.writeFileSync(path.join(inbox, 'tu-le.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(u16, 'utf16le')]));
    fs.writeFileSync(path.join(inbox, 'tu-be.txt'), Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(u16, 'utf16le').swap16()]));
    for (const f of ['tu-le.txt', 'tu-be.txt']) {
      const u = cli(['read', `content/_inbox/${f}`]);
      assert.deepEqual([u.status, u.stdout], [0, u16], f);
    }
    // UTF-16 không BOM: từ chối kèm gợi ý bảng mã, không in chữ lẫn NUL
    fs.writeFileSync(path.join(inbox, 'tu-khong-bom.txt'), Buffer.from(u16, 'utf16le'));
    const nul = cli(['read', 'content/_inbox/tu-khong-bom.txt']);
    assert.deepEqual([nul.status, nul.stdout], [1, '']);
    assert.match(nul.stderr, /UTF-8/);

    // Lỗi ghi (--out là thư mục) và thư mục tai-lieu/<id> là tệp: một dòng lỗi, không có stack của Node
    fs.mkdirSync(path.join(dir, 'thu-muc.md'));
    const outDir = cli(['read', 'content/_inbox/p6.txt', '--out', path.join(dir, 'thu-muc.md'), '--force']);
    assert.equal(outDir.status, 1);
    assert.match(outDir.stderr, /Không ghi được .*đó là thư mục/);
    assert.ok(!/\n\s+at /.test(outDir.stderr), outDir.stderr);
    writeSession(root, '2026-10-02-test', { date: '2026-10-02', title: 'Test' }, '');
    fs.writeFileSync(path.join(root, 'tai-lieu', '2026-10-02-test'), 'x');
    const att = cli(['attach', '2026-10-02-test', 'content/_inbox/p6.txt']);
    assert.equal(att.status, 1);
    assert.match(att.stderr, /Không tạo được thư mục/);
    assert.ok(!/\n\s+at /.test(att.stderr), att.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI read: báo chữ ẩn (in bằng --hidden), chữ màu, phần nhúng chưa đọc được (không nhầm thành "chỉ có ảnh")', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const inbox = path.join(root, 'content', '_inbox');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'an.docx'), makeDocx(wp(wr('101. The shipment') + wr(' Đáp án: A', '<w:vanish/>')) + wp(wr('102.') + wr(' C', '<w:color w:val="C00000"/>'))));
    let r = cli(['read', 'content/_inbox/an.docx']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!r.stdout.includes('Đáp án: A'));
    assert.match(r.stderr, /1 đoạn chữ ẩn .*--hidden/);
    assert.match(r.stderr, /chữ màu/);
    assert.match(cli(['read', 'content/_inbox/an.docx', '--hidden']).stdout, /\{ẩn: Đáp án: A\}/);
    fs.writeFileSync(path.join(inbox, 'nhung.docx'), makeDocx('<w:altChunk r:id="rR"/>', { rels: relX('rR', 'aFChunk', 'afchunk.rtf'), parts: { 'word/afchunk.rtf': '{\\rtf1}' } }));
    r = cli(['read', 'content/_inbox/nhung.docx']);
    assert.match(r.stderr, /altChunk/);
    assert.ok(!/chỉ có ảnh chụp/.test(r.stderr), r.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI new: từ chối ngày đã có buổi (trừ --force) và giờ sai; session.json theo bố cục của bài mẫu', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const sessions = path.join(root, 'content', 'sessions');
    let r = cli(['new', '--date', '2026-09-25', '--title', 'Part 5: Giới từ', '--parts', '5']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Thứ Sáu 2026-09-25/);
    assert.match(fs.readFileSync(path.join(sessions, '2026-09-25-part-5-gioi-tu', 'session.json'), 'utf8'), /\n {2}"parts": \[5\],\n/);
    r = cli(['new', '--date', '2026-09-25', '--title', 'Buổi khác']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /2026-09-25-part-5-gioi-tu/);
    assert.ok(!fs.existsSync(path.join(sessions, '2026-09-25-buoi-khac')));
    r = cli(['new', '--date', '2026-09-25', '--title', 'Buổi khác', '--force']);
    assert.equal(r.status, 0, r.stderr);
    assert.ok(fs.existsSync(path.join(sessions, '2026-09-25-buoi-khac', 'session.json')));
    r = cli(['new', '--date', '2026-09-26', '--title', 'Buổi tối', '--time', '7pm']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /HH:MM/);
    assert.ok(!fs.existsSync(path.join(sessions, '2026-09-26-buoi-toi')));

    // --parts: khoảng, L/R, "Part 5"; phần không hiểu hoặc đối số thừa ("--parts 5 6") thì từ chối, không tạo thư mục
    const parts = (d, v) => { const x = cli(['new', '--date', d, '--title', `Buổi ${d}`, '--parts', v]); assert.equal(x.status, 0, x.stderr); return readJSON(path.join(sessions, `${d}-buoi-${d}`, 'session.json')).parts; };
    assert.deepEqual(parts('2026-10-21', '6-7'), [6, 7]);
    assert.deepEqual(parts('2026-10-22', '6–7'), [6, 7]);
    assert.deepEqual(parts('2026-10-23', 'L'), [1, 2, 3, 4]);
    assert.deepEqual(parts('2026-10-24', 'Part 5, r'), [5, 6, 7]);
    for (const [args, why] of [[['--parts', '5,x'], /--parts không hiểu "x"/], [['--parts', '5', '6'], /Thừa đối số: 6.*--parts 5,6/]]) {
      r = cli(['new', '--date', '2026-10-25', '--title', 'Part 5 và 6', ...args]);
      assert.equal(r.status, 1, args.join(' '));
      assert.match(r.stderr, why);
    }
    assert.ok(!fs.existsSync(path.join(sessions, '2026-10-25-part-5-va-6')));
    // Tiêu đề NFD (chép từ macOS, PDF) được ghi NFC; gợi ý attach chỉ khi có tệp gốc
    r = cli(['new', '--date', '2026-10-26', '--title', 'Part 5: Giới từ'.normalize('NFD')]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /có tệp gốc .* thì node tools\/content\.mjs attach 2026-10-26-part-5-gioi-tu/);
    assert.equal(readJSON(path.join(sessions, '2026-10-26-part-5-gioi-tu', 'session.json')).title, 'Part 5: Giới từ'.normalize('NFC'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI attach: chép với tên ASCII và thêm resources, không chép trùng; -2 khi trùng tên; --label, --no-resource; giữ tệp nguồn', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const id = '2026-09-25-part-5';
    const file = writeSession(root, id, { date: '2026-09-25', title: 'Part 5' }, 'Bài học');
    const inbox = path.join(root, 'content', '_inbox');
    fs.mkdirSync(path.join(inbox, 'khac'), { recursive: true });
    const name = 'BTVN buổi 9 - 25_9.docx';
    fs.writeFileSync(path.join(inbox, name), 'bản gốc');
    const url = `tai-lieu/${id}/btvn-buoi-9-25-9.docx`;
    let r = cli(['attach', id, `content/_inbox/${name}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\n')[0], url);
    assert.deepEqual(readJSON(file).resources, [{ label: name, url }]);
    assert.equal(fs.readFileSync(path.join(root, url), 'utf8'), 'bản gốc');
    r = cli(['attach', id, `content/_inbox/${name}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu', id)), ['btvn-buoi-9-25-9.docx'], 'không chép lần hai');
    assert.equal(readJSON(file).resources.length, 1);

    fs.writeFileSync(path.join(inbox, 'khac', name), 'bản khác');
    r = cli(['attach', id, `content/_inbox/khac/${name}`]);
    assert.equal(r.stdout.split('\n')[0], `tai-lieu/${id}/btvn-buoi-9-25-9-2.docx`);
    // Tên đã có tệp khác (tệp thay thế, vd. audio hỏng): chỉ ra chỗ còn trỏ tới tệp cũ
    assert.match(r.stdout, /▲ đã có tệp khác tên btvn-buoi-9-25-9\.docx .*nên tệp mới là btvn-buoi-9-25-9-2\.docx\. Nếu tệp mới thay tệp cũ: xoá mục cũ \/resources\/0 trong resources/);
    r = cli(['attach', id, `content/_inbox/${name}`, '--label', 'BTVN buổi 9 (DOCX)']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readJSON(file).resources.find((x) => x.url === url).label, 'BTVN buổi 9 (DOCX)');
    fs.writeFileSync(path.join(inbox, 'nghe.mp3'), 'âm thanh');
    const count = readJSON(file).resources.length;
    r = cli(['attach', id, '--no-resource', 'content/_inbox/nghe.mp3']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\n')[0], `tai-lieu/${id}/nghe.mp3`);
    assert.equal(readJSON(file).resources.length, count);
    assert.ok(fs.existsSync(path.join(inbox, name)) && fs.existsSync(path.join(inbox, 'nghe.mp3')), 'tệp nguồn còn nguyên');
    // Tệp có tên của tệp đáp án/lời thoại mà được liên kết: nhắc (tab "Bài học" hiện nó trước khi làm bài); có --no-resource thì thôi
    fs.writeFileSync(path.join(inbox, 'Đáp án buổi 9.txt'), '101 A');
    fs.writeFileSync(path.join(inbox, 'Tapescript Part 3.txt'), 'M: Hi.');
    r = cli(['attach', id, 'content/_inbox/Đáp án buổi 9.txt']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /▲ tên tệp giống tệp đáp án hoặc lời thoại/);
    r = cli(['attach', id, '--no-resource', 'content/_inbox/Tapescript Part 3.txt']);
    assert.ok(!/tên tệp giống tệp đáp án/.test(r.stdout), r.stdout);
    r = cli(['attach', id, 'content/_inbox/nghe.mp3']);
    assert.ok(!/tên tệp giống tệp đáp án/.test(r.stdout), r.stdout);
    const res = readJSON(file).resources;
    res.splice(res.findIndex((x) => x.url.endsWith('dap-an-buoi-9.txt')), 1);
    fs.writeFileSync(file, JSON.stringify({ ...readJSON(file), resources: res }, null, 2));

    assert.equal(cli(['attach', id, 'content/_inbox/nghe.mp3', `content/_inbox/${name}`, '--label', 'x']).status, 1);
    r = cli(['attach', '2026-01-01-khong-co', `content/_inbox/${name}`]);
    assert.equal(r.status, 1);
    assert.ok(!fs.existsSync(path.join(root, 'tai-lieu', '2026-01-01-khong-co')));

    // Mã buổi phải là tên thư mục: "../" không được chép ra ngoài tai-lieu/<id>/ hay sửa bài mẫu; "/" cuối (tab) được bỏ
    fs.cpSync(PATHS.examples, path.join(root, 'content', 'examples'), { recursive: true });
    const ex = '2026-09-25-vi-du-part5-gioi-tu-lien-tu';
    const exFile = path.join(root, 'content', 'examples', ex, 'session.json');
    const exBefore = fs.readFileSync(exFile);
    for (const bad of [`../examples/${ex}`, `../../tools/${ex}`, 'content/../x', '']) {
      for (const args of [['attach', bad, 'content/_inbox/nghe.mp3'], ['vocab', bad, '-'], ['answers', bad, 'p5', '-']]) {
        r = cli(args, 'agenda - chương trình\n101 A\n');
        assert.equal(r.status, 1, args.join(' '));
        if (bad) assert.match(r.stderr, /Mã buổi .* không hợp lệ/);
      }
    }
    assert.ok(fs.readFileSync(exFile).equals(exBefore), 'bài mẫu không bị sửa');
    assert.ok(!fs.existsSync(path.join(root, 'examples')) && !fs.existsSync(path.join(root, 'tai-lieu', '..', 'examples')));
    r = cli(['attach', `${id}/`, 'content/_inbox/nghe.mp3']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\n')[0], `tai-lieu/${id}/nghe.mp3`);
    assert.ok(!readJSON(file).resources.some((x) => x.url.includes('//')));

    // Tệp nằm ngoài dự án và ngoài thư mục tạm: cần --ngoai-du-an (người học đưa đúng đường dẫn đó)
    const outside = [process.env.SystemRoot && path.join(process.env.SystemRoot, 'win.ini'), '/etc/hosts'].find((f) => f && fs.existsSync(f));
    if (outside) {
      r = cli(['attach', id, outside]);
      assert.equal(r.status, 1);
      assert.match(r.stderr, /--ngoai-du-an/);
    }
    // Cùng tệp đã chép vào buổi khác (tài liệu cũ còn trong hộp thư): chép nhưng nhắc; âm thanh quá ngắn (tệp im lặng) cũng nhắc
    const id2 = '2026-10-02-part-3';
    writeSession(root, id2, { date: '2026-10-02', title: 'Part 3' }, 'x');
    r = cli(['attach', id2, `content/_inbox/${name}`]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, new RegExp(`▲ tệp này đã được chép vào buổi khác: tai-lieu/${id}/btvn-buoi-9-25-9\\.docx`));
    const wav = (seconds) => {
      const data = Buffer.alloc(8000 * seconds);
      const h = Buffer.alloc(44);
      h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
      h.writeUInt32LE(8000, 24); h.writeUInt32LE(8000, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
      return Buffer.concat([h, data.fill(128)]);
    };
    fs.writeFileSync(path.join(inbox, 'ngan.wav'), wav(0.25));
    fs.writeFileSync(path.join(inbox, 'dai.wav'), wav(5));
    r = cli(['attach', id2, 'content/_inbox/ngan.wav', 'content/_inbox/dai.wav']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal((r.stdout.match(/▲ âm thanh chỉ 0,25 giây/g) || []).length, 1, r.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('answers: đọc nhiều dạng khoá đáp án (kể cả dòng do read in ra), bỏ qua "10 a.m.", khoảng thiếu chữ là lỗi', () => {
  const k = (t) => {
    const r = parseAnswerKey(t);
    assert.deepEqual(r.errors, [], t);
    return r.keys.map((x) => `${x.no}${x.letter}`).join(' ');
  };
  const cases = {
    '101 A': '101A', '101-A': '101A', '101. A': '101A', '131: B': '131B', '(105) (B)': '105B', '1B2C3D': '1B 2C 3D', '1B 2C 3D': '1B 2C 3D',
    'Câu 5: c': '5C', 'Câu 1-5: ABCDA': '1A 2B 3C 4D 5A', '| 101 | A |': '101A', '101. <u>**A**</u>': '101A',
    '101-105: ABCDA': '101A 102B 103C 104D 105A', '101 C, 102-A, 103. D, 104: B, 105A': '101C 102A 103D 104B 105A',
    '10 a.m.': '', 'Part 5 Answer key': '',
    // Chữ có dấu sau a–d không phải đáp án ("2 cách", "3 bẫy", "9 (bài", "30 câu"); từ tiếng Anh sau chữ cái cũng không ("107. a few")
    'Câu 7: D (lưu ý 2 cách dùng của since)': '7D', '101. B — xem lại 2 bài trước': '101B', 'Lưu ý: 3 bẫy thường gặp': '',
    'Đáp án buổi 9 (bài tập về nhà)': '', 'Part 5 - 30 câu': '', '5. C: sau chỗ trống là 1 dạng V-ing': '5C', '107. a few': '',
    '1A 2C 3B (câu 3 có 2 cách hiểu)': '1A 2C 3B', 'Đáp án Part 6 (bài đọc memo)': '', 'Test 2 C': '', 'Đáp án: 1A 2B': '1A 2B',
    // Khoảng câu không có dấu ":" (trước đây thành một đáp án sai: 105 B)
    '101-105 B C D A C': '101B 102C 103D 104A 105C', 'Câu 1-5 BCDAC': '1B 2C 3D 4A 5C', '101-105 = B C D A C': '101B 102C 103D 104A 105C',
    '131-134 refer to the following article': '',
  };
  for (const [t, want] of Object.entries(cases)) assert.equal(k(t), want, t);
  assert.match(parseAnswerKey('101-105: A B C').errors.join(), /cần đúng 5 chữ cái/);
  assert.match(parseAnswerKey('101-105 B C D').errors.join(), /cần đúng 5 chữ cái/);
  // Dòng có ghi chú ngoài khoá: vẫn đọc, kèm lưu ý nêu đúng các cặp đã đọc để đối chiếu
  assert.match(parseAnswerKey('3. C (có 2 cách hiểu, xem lại 4 bài trước)').warnings.join(), /dòng 1 có chữ ngoài khoá .*đã đọc: 3C\./);
  assert.match(parseAnswerKey('131-134 refer to the following article').warnings.join(), /bỏ qua/);
  assert.match(parseAnswerKey('107. a few').warnings.join(), /không đọc được đáp án/);
  assert.deepEqual(parseAnswerKey('101 C, 102-A\nCâu 5: c\n| 101 | A |').warnings, []);
});

test('answers: ánh xạ theo "no" hoặc theo thứ tự; tro-ly không đè đáp án tài liệu; đáp án giáo viên đến sau thay đáp án trợ lý', () => {
  const opts = ['a', 'b', 'c', 'd'];
  const keys = (t) => parseAnswerKey(t).keys;
  const plain = { id: 'bt', questions: [1, 2, 3].map((i) => ({ id: `q${i}`, options: opts, answer: null })) };
  let r = applyAnswers(plain, keys('1A 2B 3C'));
  assert.equal(r.mode, 'position');
  assert.deepEqual(r.exercise.questions.map((q) => q.answer), ['A', 'B', 'C']);

  const ex = { id: 'p5', questions: [101, 102, 103].map((no) => ({ id: `q${no}`, no, options: opts, answer: null })) };
  r = applyAnswers(ex, keys('101 A\n102 B\n110 C'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.unmatched, [110]);
  assert.deepEqual(r.missing, ['103']);
  assert.equal(ex.questions[0].answer, null, 'không sửa đầu vào');

  const src = applyAnswers(ex, keys('101 A')).exercise;
  let t = applyAnswers(src, keys('101 B 102 C'), { source: 'tro-ly' });
  assert.deepEqual(t.kept, ['101']);
  assert.equal(t.exercise.questions[0].answer, 'A');
  assert.equal(t.exercise.questions[1].explain, TRO_LY_PREFIX.trim());
  assert.deepEqual(t.explainNeeded, ['102']);
  const qs = t.exercise.questions.map((q) => (q.no === 102 ? { ...q, explain: `${TRO_LY_PREFIX}Sau "be" cần tính từ.` } : q));
  t = applyAnswers({ ...t.exercise, questions: qs }, keys('102 C'), { source: 'tro-ly' });
  assert.equal(t.exercise.questions[1].explain.split('(Đáp án do trợ lý đề xuất').length - 1, 1, 'không lặp tiền tố');

  let g = applyAnswers(t.exercise, keys('102 C'), { source: 'tai-lieu' });
  assert.equal(g.exercise.questions[1].explain, 'Sau "be" cần tính từ.');
  assert.equal(g.exercise.questions[1].answerSource, 'tai-lieu');
  g = applyAnswers(t.exercise, keys('102 D'), { source: 'nguoi-hoc' });
  assert.ok(!('explain' in g.exercise.questions[1]), 'đáp án đổi thì lời giải cũ của trợ lý bị xoá');
  assert.deepEqual(g.explainRemoved, ['102']);
  assert.deepEqual(g.changed, ['102 C → D']);
  assert.deepEqual(g.conflicts, [], 'đáp án trợ lý luôn được thay, không cần overwrite');

  // Đáp án tài liệu/người học đã có: đổi sang chữ khác cần overwrite; cùng chữ thì không phải ghi đè
  const c = applyAnswers(src, keys('101 B 102 C'), { source: 'nguoi-hoc' });
  assert.deepEqual(c.conflicts, ['101 A → B (tai-lieu)']);
  assert.equal(c.exercise, src, 'có xung đột thì không đổi gì');
  assert.deepEqual(applyAnswers(src, keys('101 A'), { source: 'nguoi-hoc' }).conflicts, []);
  const o = applyAnswers(src, keys('101 B'), { source: 'nguoi-hoc', overwrite: true });
  assert.deepEqual([o.conflicts, o.changed, o.exercise.questions[0].answerSource], [[], ['101 A → B'], 'nguoi-hoc']);
  assert.deepEqual(c.conflictDetails, [{ label: '101', from: 'A', to: 'B', fromText: 'a', toText: 'b', prompt: '', source: 'tai-lieu', line: 1 }]);
  // Xung đột chặn cả khoá: phần không xung đột (câu đang null) được liệt kê là bị giữ lại, để chạy lại riêng
  assert.deepEqual(c.held, ['102 C']);
  assert.deepEqual(applyAnswers(src, keys('101 B\n102 C\n103 D'), { source: 'nguoi-hoc' }).held, ['102 C', '103 D']);
});

test('answers: đổi chữ cái thì xoá lời giải cũ (mọi nguồn); cùng chữ cái giữ nguồn cũ; khoá 1–N chỉ theo thứ tự khi phủ đủ bài hoặc có byPosition', () => {
  const opts = ['Although', 'Despite', 'Because', 'However'];
  const keys = (t) => parseAnswerKey(t).keys;
  const ex = { id: 'p5', questions: [101, 102, 103, 104].map((no) => ({ id: `q${no}`, no, prompt: '___ the rain, …', options: opts, answer: null })) };
  const tl = applyAnswers(ex, keys('101 B 102 B 103 B'), { source: 'tai-lieu' }).exercise;
  tl.questions[0].explain = 'Sau chỗ trống là cụm danh từ → **Despite**; *Although* cần mệnh đề.';
  // Giáo viên sửa khoá, người học đồng ý --overwrite: lời giải cũ bênh vực chữ cũ bị xoá, CLI nhắc viết lại
  let r = applyAnswers(tl, keys('101 A'), { source: 'nguoi-hoc', overwrite: true });
  assert.ok(!('explain' in r.exercise.questions[0]), 'lời giải của B không còn đứng dưới đáp án A');
  assert.deepEqual([r.changed, r.explainRemoved, r.explainMissing], [['101 B → A'], ['101'], []]);
  // Cùng chữ cái: câu giữ nguyên (nguồn tai-lieu không bị đổi thành nguoi-hoc, không đổi hash)
  r = applyAnswers(tl, keys('101 B 102 B 104 C'), { source: 'nguoi-hoc' });
  assert.equal(r.exercise.questions[0], tl.questions[0]);
  assert.equal(r.exercise.questions[1].answerSource, 'tai-lieu');
  assert.deepEqual([r.same, r.added, r.explainMissing], [['101', '102'], ['104 C'], ['104']]);
  // Trợ lý đề xuất lại chữ khác cho câu của chính mình: chỉ giữ tiền tố, phải viết lời giải mới
  const ty = applyAnswers(ex, keys('104 C'), { source: 'tro-ly' }).exercise;
  ty.questions[3].explain = `${TRO_LY_PREFIX}C đúng vì…`;
  r = applyAnswers(ty, keys('104 B'), { source: 'tro-ly' });
  assert.equal(r.exercise.questions[3].explain, TRO_LY_PREFIX.trim());
  assert.deepEqual([r.changed, r.explainRemoved, r.explainNeeded], [['104 C → B'], ['104'], []]);
  r = applyAnswers(ty, keys('104 C'), { source: 'tro-ly' });
  assert.equal(r.exercise.questions[3].explain, `${TRO_LY_PREFIX}C đúng vì…`, 'cùng chữ cái thì giữ lời giải');

  // Khoá 1–4 cho bài có câu 101–108 (khoá của bài khác?): lỗi, trừ khi có byPosition; khoá phủ đủ 1–N thì theo thứ tự
  const p5 = { id: 'p5', questions: [101, 102, 103, 104, 131, 132, 133, 134].map((no) => ({ id: `q${no}`, no, options: opts, answer: null })) };
  r = applyAnswers(p5, keys('1 B 2 C 3 A 4 D'));
  assert.match(r.errors.join(), /khoá có câu 1–4, bài có câu 101–134; .*--by-position/);
  assert.equal(r.exercise, p5);
  r = applyAnswers(p5, keys('1 B 2 C 3 A 4 D'), { byPosition: true });
  assert.deepEqual([r.mode, r.positionMap, r.missing], ['position', ['1→101', '2→102', '3→103', '4→104'], ['131', '132', '133', '134']]);
  r = applyAnswers(p5, keys('1B 2C 3A 4D 5A 6B 7C 8D'));
  assert.deepEqual([r.mode, r.exercise.questions.map((q) => q.answer).join('')], ['position', 'BCADABCD']);
});

test('CLI answers: có lỗi thì không ghi gì; ghi đáp án giữ id và thứ tự khoá (answerSource ngay sau answer)', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const id = '2026-09-29-part-5';
    const opts = ['him', 'his', 'himself', 'he'];
    const file = writeSession(root, id, { date: '2026-09-29', title: 'Part 5', exercises: [
      { id: 'p5', title: 'Đại từ', kind: 'homework', scope: '5', questions: [
        { id: 'q1', no: 101, prompt: 'He fixed it ___.', options: opts, answer: null, errorType: 'grammar' },
        { id: 'q2', no: 102, prompt: 'This is ___ desk.', options: opts, explain: 'Tính từ sở hữu.' },
        { id: 'q3', no: 103, audio: 'https://example.com/a.mp3', choices: 3, answer: null },
      ] },
      { id: 'giay', title: 'Sách trang 40', kind: 'homework', scope: '5', total: 20 },
    ] }, 'Bài học');
    const before = fs.readFileSync(file);
    const fails = [
      ['p5', '103 D', [], /vượt quá 3 lựa chọn/], ['p5', '101 A\n101 B', [], /hai đáp án khác nhau/],
      ['p5', '101-103: A B', [], /cần đúng 3 chữ cái/], ['p5', '101 A', ['--source', 'ai'], /--source phải là/],
      ['giay', '1 A', [], /bài làm trên giấy/], ['khong-co', '101 A', [], /Các bài: p5, giay/],
    ];
    for (const [ex, key, extra, why] of fails) {
      const r = cli(['answers', id, ex, '-', ...extra], key);
      assert.equal(r.status, 1, key);
      assert.match(r.stderr, why);
      assert.ok(fs.readFileSync(file).equals(before), `không ghi gì: ${key}`);
    }

    let r = cli(['answers', id, 'p5', '-'], '101 C 102 B\n103: A');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Mọi câu trong bài đã có đáp án/);
    const qs = readJSON(file).exercises[0].questions;
    assert.deepEqual(qs.map((q) => q.id), ['q1', 'q2', 'q3']);
    assert.deepEqual(Object.keys(qs[0]), ['id', 'no', 'prompt', 'options', 'answer', 'answerSource', 'errorType']);
    assert.deepEqual(Object.keys(qs[1]), ['id', 'no', 'prompt', 'options', 'answer', 'answerSource', 'explain']);
    assert.deepEqual(qs.map((q) => `${q.answer} ${q.answerSource}`), ['C tai-lieu', 'B tai-lieu', 'A tai-lieu']);
    assert.equal(readJSON(file).exercises[1].id, 'giay');

    // Đổi đáp án đang có là ghi đè: từ chối (không ghi gì) cho tới khi có --overwrite
    const answered = fs.readFileSync(file);
    r = cli(['answers', id, 'p5', '-', '--source', 'nguoi-hoc'], '101 D 102 B');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /đổi đáp án đang có: 101 C → D \(tai-lieu\)/);
    assert.ok(!r.stderr.includes('102'), 'cùng chữ cái thì không phải ghi đè');
    assert.match(r.stderr, /--overwrite/);
    assert.ok(fs.readFileSync(file).equals(answered), 'không ghi gì khi chưa có --overwrite');
    r = cli(['answers', id, 'p5', '-', '--source', 'nguoi-hoc', '--overwrite'], '101 D');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /đổi: 101 C → D/);
    assert.match(r.stdout, /Chấm lại theo đáp án mới/);
    r = cli(['answers', id, 'p5', '-', '--source', 'tro-ly'], '102 A');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Giữ đáp án/);
    assert.equal(readJSON(file).exercises[0].questions[1].answer, 'B');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI answers: khoá thiếu câu có ghi chú không bịa đáp án; từ chối DOCX/tệp nén, đọc UTF-16; nhắc chấm lại, viết explain, sửa source; --by-position', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const id = '2026-09-25-part-5-gioi-tu';
    const opts = ['for', 'since', 'during', 'from'];
    const file = writeSession(root, id, { date: '2026-09-25', title: 'Part 5', source: 'BTVN buổi 8 (giáo viên gửi, chưa kèm đáp án)', exercises: [
      { id: 'bt-5-cau', title: 'Bài 5 câu', kind: 'homework', scope: '5', questions: [1, 2, 3, 4, 5].map((no) => ({ id: `q${no}`, no, prompt: 'She has worked here ___ 2019.', options: opts, answer: null })) },
      { id: 'p5', title: 'Part 5', kind: 'homework', scope: '5', questions: [101, 102, 103, 104, 105, 106, 107, 108].map((no) => ({ id: `q${no}`, no, prompt: 'x ___', options: opts, answer: null })) },
    ] }, 'x');
    const answers = (ex) => readJSON(file).exercises.find((x) => x.id === ex).questions.map((q) => q.answer);
    // Khoá chỉ có câu 1, 3, 5 kèm ghi chú: trước đây "2 cách", "4 bài" thành 2 C, 4 B (nguồn tai-lieu)
    let r = cli(['answers', id, 'bt-5-cau', '-'], '1. A\n3. C (có 2 cách hiểu, xem lại 4 bài trước)\n5. D\n');
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(answers('bt-5-cau'), ['A', null, 'C', null, 'D']);
    assert.match(r.stdout, /Còn 2 câu chưa có đáp án: 2, 4/);
    assert.match(r.stderr, /dòng 2 có chữ ngoài khoá .*đã đọc: 3C/);
    assert.match(r.stdout, /Viết "explain" .* cho câu: 1, 3, 5/);
    assert.match(r.stdout, /Chấm lại theo đáp án mới/, 'đáp án đến sau (null → chữ cái) cũng cần chấm lại lần làm cũ');
    assert.ok(!/"source"/.test(r.stdout), 'còn câu chưa có đáp án');

    // Khoá là DOCX (hoặc byte nén đổi đuôi .txt): từ chối, không ghi gì (trước đây ghi đáp án lấy từ byte nén)
    const before = fs.readFileSync(file);
    const zipped = makeDocx(wp(wr('101. B')));
    fs.writeFileSync(path.join(root, 'dap-an.docx'), zipped);
    fs.writeFileSync(path.join(root, 'dap-an.txt'), zipped);
    for (const f of ['dap-an.docx', 'dap-an.txt']) {
      r = cli(['answers', id, 'p5', f]);
      assert.equal(r.status, 1, f);
      assert.match(r.stderr, /không phải tệp chữ.*content\.mjs read/);
      assert.ok(fs.readFileSync(file).equals(before), f);
    }
    r = cli(['answers', id, 'p5', '-'], zipped);
    assert.equal(r.status, 1, 'stdin là byte nén');
    // Khoá chỉ 1–4 cho bài 101–108: lỗi, gợi ý --by-position; có cờ thì ánh xạ và in từng cặp
    r = cli(['answers', id, 'p5', '-'], '1. B\n2. C\n3. A\n4. D\n');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--by-position/);
    assert.ok(fs.readFileSync(file).equals(before));
    // UTF-16 có BOM (Notepad, Excel "Unicode Text"): đọc đúng
    fs.writeFileSync(path.join(root, 'khoa16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('1. B\n2. C\n3. A\n4. D\n', 'utf16le')]));
    r = cli(['answers', id, 'p5', 'khoa16.txt', '--by-position']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /thứ tự câu trong bài: 1→101, 2→102, 3→103, 4→104/);
    assert.deepEqual(answers('p5'), ['B', 'C', 'A', 'D', null, null, null, null]);

    // Đủ đáp án cho cả buổi: nhắc sửa "source" còn ghi "chưa kèm đáp án"
    r = cli(['answers', id, 'p5', '-'], '105-108 A B C D');
    assert.equal(r.status, 0, r.stderr);
    assert.ok(!/"source"/.test(r.stdout), 'bài kia còn câu chưa có đáp án');
    r = cli(['answers', id, 'bt-5-cau', '-', '--source', 'nguoi-hoc'], '2 B\n4 A');
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /"source" của buổi còn ghi "chưa kèm đáp án"/);
    // Ghi đè: in chữ của lựa chọn và đề để hỏi người học
    r = cli(['answers', id, 'bt-5-cau', '-'], '1 B');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /câu 1: A "for" → B "since" · She has worked here ___ 2019\./);
    // Xung đột chặn cả khoá: in phần không xung đột bị giữ lại và dòng cần bỏ để chạy lại
    const p5 = () => readJSON(file).exercises.find((x) => x.id === 'p5');
    const q108 = p5().questions.find((q) => q.no === 108);
    const withNull = p5();
    withNull.questions = withNull.questions.map((q) => (q.no === 108 ? { ...q, answer: null, answerSource: undefined, explain: undefined } : q));
    fs.writeFileSync(file, JSON.stringify({ ...readJSON(file), exercises: readJSON(file).exercises.map((x) => (x.id === 'p5' ? withNull : x)) }, null, 2));
    const locked = fs.readFileSync(file);
    r = cli(['answers', id, 'p5', '-'], '101 C\n108 ' + (q108.answer === 'A' ? 'B' : 'A') + '\n');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /▲ Cũng chưa ghi \(không xung đột\): 108 [A-D]\. .*bỏ các cặp xung đột \(dòng 1 của khoá\)/);
    assert.ok(fs.readFileSync(file).equals(locked), 'không ghi gì');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI vocab: UTF-16, bảng Markdown, CSV; dòng sai cột thì không ghi gì; từ đã có in tên, nghĩa khác thì ▲; NFD ghi thành NFC', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const id = '2026-09-25-part-5';
    const file = writeSession(root, id, { date: '2026-09-25', title: 'Part 5', vocab: [{ word: 'itinerary', meaning: 'lịch trình' }] }, 'x');
    const words = () => readJSON(file).vocab.map((v) => `${v.word}=${v.meaning}${v.pos ? `(${v.pos})` : ''}`);
    // Excel "Unicode Text" (UTF-16LE có BOM, CRLF): trước đây ghi thẻ đầy ký tự NUL
    fs.writeFileSync(path.join(root, 'sheet16.txt'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('accommodate\tcung cấp chỗ ở\r\nreimburse\thoàn tiền\r\n', 'utf16le')]));
    let r = cli(['vocab', id, 'sheet16.txt']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(words(), ['itinerary=lịch trình', 'accommodate=cung cấp chỗ ở', 'reimburse=hoàn tiền']);
    assert.match(r.stdout, /\+ accommodate → cung cấp chỗ ở/);
    // Bảng Markdown do read in ra (hàng tiêu đề và hàng --- bị bỏ) và CSV có ngoặc kép
    r = cli(['vocab', id, '-'], '| **Từ** | **Loại từ** | **Nghĩa** |\n| --- | --- | --- |\n| shipment | n | lô hàng |\n');
    assert.equal(r.status, 0, r.stderr);
    fs.writeFileSync(path.join(root, 'tu.csv'), 'Từ,Loại từ,Nghĩa\nrenovation,n,"sự cải tạo, sửa chữa"\n');
    r = cli(['vocab', id, 'tu.csv']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(words().slice(3), ['shipment=lô hàng(n)', 'renovation=sự cải tạo, sửa chữa(n)']);
    // Dòng đọc ra sai cột (thiếu nghĩa, cột STT, nghĩa là loại từ): in từng dòng và không ghi gì
    const before = fs.readFileSync(file);
    for (const bad of ['1\tdespite\n2\tagenda\n', 'reimburse\nagenda - chương trình\n', 'meet\tverb\n']) {
      r = cli(['vocab', id, '-'], bad);
      assert.equal(r.status, 1, bad);
      assert.match(r.stderr, /dòng đọc ra có vẻ sai, không ghi gì/);
      assert.ok(fs.readFileSync(file).equals(before), bad);
    }
    // Từ đã có: in tên; nghĩa gửi khác nghĩa đang có thì ▲, không ghi đè; chữ NFD được ghi NFC
    r = cli(['vocab', id, '-'], `itinerary - hành trình\ninvoice - ${'hoá đơn'.normalize('NFD')}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /bỏ qua 1 từ đã có trong buổi: itinerary/);
    assert.match(r.stdout, /▲ itinerary: nghĩa gửi "hành trình" khác nghĩa đang có "lịch trình", chưa ghi/);
    assert.equal(readJSON(file).vocab[0].meaning, 'lịch trình');
    assert.equal(readJSON(file).vocab.at(-1).meaning, 'hoá đơn'.normalize('NFC'));
    // Tệp DOCX, ảnh: đọc bằng read/Read trước
    fs.writeFileSync(path.join(root, 'tu.docx'), makeDocx(wp(wr('agenda - chương trình'))));
    r = cli(['vocab', id, 'tu.docx']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /không phải tệp chữ/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI clean: xoá .tmp/ ở gốc dự án (không đụng tệp khác); không có .tmp/ vẫn thoát 0', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    let r = cli(['clean']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Không có \.tmp\//);
    fs.mkdirSync(path.join(root, 'content', '_inbox'), { recursive: true });
    fs.writeFileSync(path.join(root, 'content', '_inbox', 'btvn.txt'), 'BTVN');
    fs.writeFileSync(path.join(root, 'content', '_inbox', 'README.md'), '# hộp thư');
    assert.equal(cli(['read', 'content/_inbox/btvn.txt', '--out', '.tmp/btvn.md']).status, 0);
    fs.mkdirSync(path.join(root, '.tmp', 'hinh'));
    fs.writeFileSync(path.join(root, '.tmp', 'hinh', 'a.png'), 'x');
    r = cli(['clean']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Đã xoá \.tmp\/ \(2 tệp\)/);
    assert.ok(!fs.existsSync(path.join(root, '.tmp')));
    assert.ok(fs.existsSync(path.join(root, 'content', '_inbox', 'btvn.txt')), 'tệp của người học còn nguyên');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('guessDate: đoán ngày trong tên tệp, bỏ qua số Part/câu', () => {
  const g = (n) => guessDate(n, '2026-09-30');
  assert.equal(g('BTVN buổi 9 - 25_9.docx'), '2026-09-25');
  assert.equal(g('IMG_20260923_101500.jpg'), '2026-09-23');
  assert.equal(g('24-08-2026'), '2026-08-24');
  assert.equal(g('de-part-5-6.pdf'), '');
  assert.equal(g('cau-1-10'), '');
});

test('CLI status: --json đủ khoá, ngày cố định bằng NHIP_TODAY, bỏ README của inbox; bản chữ ngắn; biết khi cần build; luôn thoát 0', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const inbox = path.join(root, 'content', '_inbox');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'README.md'), '# hộp thư');
    fs.writeFileSync(path.join(inbox, 'BTVN buổi 9 - 25_9.docx'), 'x');
    const file = writeSession(root, '2026-09-25-part-5', { date: '2026-09-25', title: 'Part 5', exercises: [{ id: 'p5', title: 'Bài', kind: 'homework', scope: '5',
      questions: [{ id: 'q1', no: 101, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: null }] }] }, 'Bài học');
    const json = () => { const r = cli(['status', '--json']); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
    const s = json();
    assert.deepEqual(Object.keys(s), ['today', 'weekday', 'inbox', 'sessions', 'answers', 'validation', 'build']);
    assert.deepEqual([s.today, s.weekday], ['2026-09-30', 'Thứ Tư']);
    assert.deepEqual(s.inbox, { total: 1, files: [{ name: 'BTVN buổi 9 - 25_9.docx', size: 1, date: '2026-09-25', attached: [] }], skipped: 0 });
    assert.deepEqual(Object.keys(s.sessions.recent[0]), ['id', 'date', 'title', 'vocab', 'exercises', 'questions', 'dictations', 'answersNull', 'answersTroLy', 'lesson', 'errors', 'warnings']);
    assert.deepEqual(s.answers, { null: 1, troLy: 0 });
    assert.deepEqual(s.validation, { errors: 0, warnings: 0 });
    assert.equal(s.build.stale, true, 'chưa build');
    assert.equal(cli(['build']).status, 0);
    assert.equal(json().build.stale, false);
    fs.writeFileSync(file, fs.readFileSync(file)); // chạm vào tệp sau khi build
    assert.equal(json().build.stale, true);

    for (let i = 1; i <= 20; i++) fs.writeFileSync(path.join(inbox, `bai-${i}.pdf`), 'x');
    let r = cli(['status']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^Hôm nay: 2026-09-30 \(Thứ Tư, theo NHIP_TODAY\)\n/);
    assert.ok(r.stdout.trim().split('\n').length <= 40, r.stdout);
    // Không có NHIP_TODAY: nói rõ là giờ máy, và ngày người học nói được ưu tiên
    assert.match(cli(['status'], undefined, { NHIP_TODAY: '' }).stdout, /^Hôm nay: \d{4}-\d{2}-\d{2} \([^,]+, theo đồng hồ máy; người học nói hôm nay là ngày khác thì dùng ngày đó\)\n/);

    // Thư mục Drive của giáo viên (nhiều cấp) được liệt kê hết; quá sâu thì đếm, không bỏ im lặng; tệp khoá của Word bị bỏ;
    // tệp đã chép vào tai-lieu/ được đánh dấu (không xử lý lại); buổi đã sửa ngày hiện ngày thật như npm run list
    for (const f of ['~$VN buổi 9.docx', '~WRL0001.tmp', 'bai-1.pdf', 'bai-2.pdf', 'bai-3.pdf']) fs.rmSync(path.join(inbox, f), { force: true });
    for (let i = 4; i <= 20; i++) fs.rmSync(path.join(inbox, `bai-${i}.pdf`));
    fs.writeFileSync(path.join(inbox, '~$VN buổi 9.docx'), 'khoá');
    fs.writeFileSync(path.join(inbox, '~WRL0001.tmp'), 'tạm');
    const deep = path.join(inbox, 'Buoi 10', 'Audio', 'Part 3');
    fs.mkdirSync(path.join(deep, 'a', 'b', 'c', 'd', 'e', 'f'), { recursive: true });
    fs.writeFileSync(path.join(deep, 'q32.mp3'), 'âm thanh');
    fs.writeFileSync(path.join(deep, 'a', 'b', 'c', 'd', 'e', 'f', 'q99.mp3'), 'y');
    assert.equal(cli(['attach', '2026-09-25-part-5', 'content/_inbox/BTVN buổi 9 - 25_9.docx']).status, 0);
    const moved = readJSON(file);
    moved.date = '2026-09-26';
    fs.writeFileSync(file, JSON.stringify(moved));
    const st = json();
    assert.deepEqual(st.inbox.files.map((f) => f.name).sort(), ['BTVN buổi 9 - 25_9.docx', 'Buoi 10/Audio/Part 3/q32.mp3']);
    assert.equal(st.inbox.skipped, 1);
    assert.deepEqual(st.inbox.files.find((f) => f.name.startsWith('BTVN')).attached, ['tai-lieu/2026-09-25-part-5/btvn-buoi-9-25-9.docx']);
    r = cli(['status']);
    assert.match(r.stdout, /Hộp thư content\/_inbox\/: 2 tệp \(1 tệp đã chép vào tai-lieu\/, tức đã xử lý\)/);
    assert.match(r.stdout, /BTVN buổi 9 - 25_9\.docx · .* · đã chép: tai-lieu\/2026-09-25-part-5\/btvn-buoi-9-25-9\.docx/);
    assert.match(r.stdout, /\+1 tệp trong thư mục sâu hơn/);
    assert.match(r.stdout, /2026-09-25-part-5 \(ngày 2026-09-26\) · Part 5/);

    fs.writeFileSync(file, JSON.stringify({ date: '2026-09-25', title: 'Part 5', vocab: {} }));
    r = cli(['status']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Kiểm tra: 1 lỗi/);
    fs.writeFileSync(path.join(root, 'content', 'schema', 'session.schema.json'), '{');
    r = cli(['status']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Kiểm tra: không chạy được/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI list, status: số bài chép chính tả của buổi (chỉ khi có); dòng tóm tắt của hook giữ nguyên dạng', () => {
  const { dir, root } = tmpProject();
  try {
    const cli = cliAt(root);
    const seg = (text) => ({ text });
    const file = writeSession(root, '2026-09-29-chep-chinh-ta', { date: '2026-09-29', title: 'Chép chính tả câu ví dụ', dictations: [
      { id: 'ct-1', title: 'Câu ví dụ 1', source: 'tts', media: { tts: true }, segments: [seg('The shipment was delayed.')] },
      { id: 'ct-2', title: 'Câu ví dụ 2', source: 'tts', media: { tts: true }, segments: [seg('Please sign the form.'), seg('Thank you.')] },
    ] }, '');
    writeSession(root, '2026-09-30-part-5', { date: '2026-09-30', title: 'Part 5', vocab: [{ word: 'venue', meaning: 'địa điểm' }] }, 'Bài học');
    let r = cli(['list']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /từ 0 · bài 0 · câu 0 · chép chính tả 2/);
    assert.match(r.stdout, /từ 1 · bài 0 · câu 0 · lesson\.md/, 'buổi không có bài: dòng như cũ');
    r = cli(['status']);
    assert.match(r.stdout, /2026-09-29-chep-chinh-ta · Chép chính tả câu ví dụ · từ 0 · bài 0 · câu 0 · chép chính tả 2/);
    assert.match(r.stdout, /2026-09-30-part-5 \(hôm nay\) · Part 5 · từ 1 · bài 0 · câu 0\n/);
    assert.deepEqual(JSON.parse(cli(['status', '--json']).stdout).sessions.recent.map((x) => x.dictations), [0, 2]);
    r = cli(['hook'], JSON.stringify({ tool_input: { file_path: file } }));
    assert.equal(r.status, 0, r.stderr);
    assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /^✔ build · 2 buổi · 1 từ · 0 bài · 0 câu · 0 lưu ý$/);
    const built = fs.readFileSync(path.join(root, 'data', 'content.js'), 'utf8');
    const content = JSON.parse(built.slice(built.indexOf('{'), built.lastIndexOf('}') + 1));
    assert.deepEqual(content.sessions.map((s) => (s.dictations || []).map((d) => d.id)), [['ct-1', 'ct-2'], []]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI hook: build đạt in JSON cho Claude Code (khớp CLAUDE.md); lỗi thì mã 2, tối đa 20 lỗi và gợi ý mẫu; bỏ qua _inbox, schema; bài mẫu phải 0 lưu ý', () => {
  const { dir, root } = tmpProject({ examples: true });
  try {
    const cli = cliAt(root);
    const hook = (f) => cli(['hook'], JSON.stringify({ tool_input: { file_path: f } }));
    // 5 lưu ý: câu có đáp án nhưng thiếu explain
    const file = writeSession(root, '2026-09-25-part-5', { date: '2026-09-25', title: 'Part 5', exercises: [{ id: 'p5', title: 'Bài', kind: 'homework', scope: '5',
      questions: [1, 2, 3, 4, 5].map((i) => ({ id: `q${i}`, no: 100 + i, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: 'A' })) }] }, 'Bài học');
    let r = hook(file);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
    const line = out.hookSpecificOutput.additionalContext;
    assert.match(line, /^✔ build · 1 buổi · 0 từ · 1 bài · 5 câu · 5 lưu ý: .*; \+2$/);
    assert.equal(line.split('; ').length, 4, 'tối đa 3 lưu ý rồi "+N"');
    const claim = fs.readFileSync(path.join(ROOT, 'CLAUDE.md'), 'utf8').match(/`(✔ build[^`]*)`/);
    assert.ok(claim, 'CLAUDE.md mô tả dòng ngữ cảnh của hook');
    assert.match(line, new RegExp(`^${claim[1].replace(/N/g, '\\d+')}`));
    assert.ok(fs.existsSync(path.join(root, 'data', 'content.js')));

    const extra = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`x${i}`, 1]));
    const bad = writeSession(root, '2026-09-26-loi', { date: '2026-09-26', title: 'Lỗi', ...extra }, 'x');
    r = hook(bad);
    assert.equal(r.status, 2);
    assert.equal(r.stdout, '');
    const lines = r.stderr.trim().split('\n');
    assert.equal(lines.filter((l) => l.startsWith('  ')).length, 20, r.stderr);
    assert.ok(lines.includes('+5 lỗi nữa (chạy npm run validate để xem hết)'), r.stderr);
    assert.match(lines[lines.length - 1], /content\/examples\//);
    fs.rmSync(path.dirname(bad), { recursive: true, force: true });

    for (const f of [path.join(root, 'content', '_inbox', 'x.txt'), path.join(root, 'content', 'schema', 'session.schema.json')]) {
      r = hook(f);
      assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', ''], f);
    }
    const exFile = path.join(root, 'content', 'examples', '2026-09-25-vi-du-part5-gioi-tu-lien-tu', 'session.json');
    const ex = readJSON(exFile);
    delete ex.exercises.flatMap((x) => x.questions || []).find((q) => q.answer && q.explain).explain;
    fs.writeFileSync(exFile, JSON.stringify(ex, null, 2));
    r = hook(exFile);
    assert.equal(r.status, 2, 'bài mẫu còn một lưu ý');
    assert.match(r.stderr, /\(lưu ý\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI hook: đường dẫn qua tên ngắn 8.3 hoặc liên kết vẫn được build; tệp thuộc bản sao khác chạy hook của bản sao đó', () => {
  const a = tmpProject();
  const b = tmpProject();
  try {
    const hookOf = (root) => (f) => cliAt(root)(['hook'], JSON.stringify({ tool_input: { file_path: f } }));
    const good = { date: '2026-09-25', title: 'Part 5', exercises: [{ id: 'p5', title: 'Bài', kind: 'homework', scope: '5',
      questions: [{ id: 'q1', no: 101, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: null }] }] };
    const fileA = writeSession(a.root, '2026-09-25-part-5', good, 'Bài học');
    const built = (r) => { assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout).hookSpecificOutput.additionalContext; };

    // Liên kết tới dự án (junction trên Windows): trước đây so chuỗi đường dẫn nên hook bỏ qua im lặng
    const alias = path.join(a.dir, 'lien-ket');
    fs.symlinkSync(a.root, alias, process.platform === 'win32' ? 'junction' : 'dir');
    assert.match(built(hookOf(a.root)(path.join(alias, 'content', 'sessions', '2026-09-25-part-5', 'session.json'))), /^✔ build · 1 buổi/);
    // Tên ngắn 8.3 (C:\Users\OMNIBO~1\…): chỉ thử được khi thư mục tạm của máy có dạng đó
    const tmp = os.tmpdir();
    if (fs.realpathSync.native(tmp) !== tmp) {
      const short = path.join(tmp, path.relative(fs.realpathSync.native(tmp), fileA));
      fs.rmSync(path.join(a.root, 'data'), { recursive: true, force: true });
      assert.match(built(hookOf(a.root)(short)), /^✔ build · 1 buổi/);
    }

    // Thư mục chỉ có dạng dự án (tải về, bản của người khác), không có dấu bản sao eval: không chạy mã của nó
    fs.rmSync(path.join(a.root, 'data'), { recursive: true, force: true });
    const fileB = writeSession(b.root, '2026-09-26-part-6', { ...good, date: '2026-09-26', title: 'Part 6' }, 'Bài học');
    let u = hookOf(a.root)(fileB);
    assert.deepEqual([u.status, u.stdout], [0, ''], u.stderr);
    assert.match(u.stderr, /bỏ qua .*bản sao eval/);
    assert.ok(!fs.existsSync(path.join(b.root, 'data', 'content.js')), 'không build (không chạy mã) của thư mục lạ');
    // Có dấu bản sao nhưng công cụ khác (mã lạ): cũng không chạy
    fs.writeFileSync(path.join(b.root, COPY_MARKER), 'S1\n');
    const tool = path.join(b.root, 'tools', 'content.mjs');
    const orig = fs.readFileSync(tool);
    const sentinel = path.join(b.dir, 'da-chay.txt');
    fs.writeFileSync(tool, `import fs from 'node:fs'; fs.writeFileSync(${JSON.stringify(sentinel)}, Object.keys(process.env).join(','));`);
    u = hookOf(a.root)(fileB);
    assert.deepEqual([u.status, u.stdout], [0, ''], u.stderr);
    assert.ok(!fs.existsSync(sentinel), 'mã khác của bản kia không được chạy');
    fs.writeFileSync(tool, orig);

    // Bản sao eval (có dấu, công cụ giống hệt): hook của a chạy hook của b; build ở b, không đụng a
    assert.match(built(hookOf(a.root)(fileB)), /^✔ build · 1 buổi/);
    assert.ok(fs.existsSync(path.join(b.root, 'data', 'content.js')));
    assert.ok(!fs.existsSync(path.join(a.root, 'data', 'content.js')), 'không build dự án của hook');
    fs.writeFileSync(fileB, JSON.stringify({ date: '2026-09-26', title: 'Part 6', vocab: {} }));
    const r = hookOf(a.root)(fileB);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /phải có kiểu array/);
    for (const f of [path.join(b.root, 'README.md'), path.join(b.dir, 'ngoai-du-an.txt')]) {
      assert.deepEqual([hookOf(a.root)(f).status, hookOf(a.root)(f).stdout], [0, ''], f);
    }
    // Hook đã được chuyển tới (NHIP_HOOK_DELEGATED) thì không chuyển tiếp lần nữa
    const d = cliAt(a.root)(['hook'], JSON.stringify({ tool_input: { file_path: fileB } }), { NHIP_HOOK_DELEGATED: '1' });
    assert.deepEqual([d.status, d.stdout], [0, '']);
    // Bản kia có tools/ là liên kết tới tools/ của a: không chạy (trước đây hook tự gọi lại chính nó không dừng)
    const c = path.join(b.dir, 'ban-lien-ket');
    fs.mkdirSync(path.join(c, 'content', 'schema'), { recursive: true });
    fs.copyFileSync(PATHS.schema, path.join(c, 'content', 'schema', 'session.schema.json'));
    fs.symlinkSync(path.join(a.root, 'tools'), path.join(c, 'tools'), process.platform === 'win32' ? 'junction' : 'dir');
    const fileC = writeSession(c, '2026-09-27-part-7', { ...good, date: '2026-09-27', title: 'Part 7' }, 'Bài học');
    const t0 = Date.now();
    const l = hookOf(a.root)(fileC);
    assert.deepEqual([l.status, l.stdout], [0, ''], l.stderr);
    assert.ok(Date.now() - t0 < 20000, 'hook không được tự gọi lại chính nó');
  } finally {
    for (const t of [a, b]) fs.rmSync(t.dir, { recursive: true, force: true });
  }
});

test('npm run check: tools/check.mjs in dòng tóm tắt cuối từ đầu ra build và test', async () => {
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts.check, 'node tools/check.mjs');
  const { buildSummary, testSummary, summaryLine, skipReasons } = await import(pathToFileURL(path.join(ROOT, 'tools', 'check.mjs')).href);
  const b = buildSummary('▲ lưu ý content/sessions/x/session.json  /exercises/0: …\n✔ data/content.js · 1 buổi · 4 từ · 1 bài tập · 6 câu hỏi · hash abc\nMở lại…');
  assert.deepEqual(b, { counts: '1 buổi · 4 từ · 1 bài tập · 6 câu hỏi', warnings: 1 });
  const spec = testSummary('✔ a\nℹ tests 88\nℹ suites 0\nℹ pass 84\nℹ fail 0\nℹ cancelled 0\nℹ skipped 4\n');
  assert.deepEqual(spec, { tests: 88, pass: 84, fail: 0, skipped: 4 });
  assert.deepEqual(testSummary('ok 1 - a\n# tests 2\n# pass 1\n# fail 1\n# skipped 0\n'), { tests: 2, pass: 1, fail: 1, skipped: 0 });
  // FORCE_COLOR: dòng tóm tắt có mã màu ANSI vẫn đọc được
  const colored = ['tests 90', 'pass 90', 'fail 0', 'skipped 0'].map((x) => `\x1b[34mℹ ${x}\x1b[39m`).join('\n');
  assert.deepEqual(testSummary(colored), { tests: 90, pass: 90, fail: 0, skipped: 0 });
  // Test bỏ qua kèm lý do (bản sao eval không có tools/evals/): lý do in ngay trên dòng cuối, để agent biết không phải lỗi
  const out = '✔ a (1ms)\n﹣ evals: selftest (0.02ms) # bản sao eval không có tools/evals/\n﹣ docx: đề mẫu (0.01ms) # bản sao eval không có tools/evals/\n'
    + 'ok 3 - x # SKIP chưa hỗ trợ\n';
  assert.deepEqual(skipReasons(out), ['bản sao eval không có tools/evals/', 'chưa hỗ trợ']);
  assert.equal(summaryLine(true, b, spec, skipReasons(out).slice(0, 1)),
    '✔ check đạt · build: 1 buổi · 4 từ · 1 bài tập · 6 câu hỏi · 1 lưu ý (xem ▲ ở trên) · test: 84/88 đạt, 4 bỏ qua (bản sao eval không có tools/evals/; không phải lỗi)');
  assert.match(summaryLine(true, b, spec), /4 bỏ qua \(xem npm test\)$/);
  assert.match(summaryLine(false, { counts: '', warnings: 0 }, testSummary('')), /^✖ check KHÔNG đạt .* không đọc được kết quả/);
});

test('npm run check: pytest của engine/ chạy khi engine/ đổi, khi --engine hoặc CI; bản sao không có engine/ thì không thêm gì', async () => {
  const { engineDecision, pytestSummary, engineLine } = await import(pathToFileURL(path.join(ROOT, 'tools', 'check.mjs')).href);
  assert.equal(engineDecision({ hasEngine: false, force: true, changed: true, python: 'py' }), null);
  assert.deepEqual(engineDecision({ hasEngine: true, force: false, changed: true, python: 'py' }), { run: true });
  assert.deepEqual(engineDecision({ hasEngine: true, force: true, changed: false, python: 'py' }), { run: true });
  assert.deepEqual(engineDecision({ hasEngine: true, force: false, changed: null, python: 'py' }), { run: true }, 'git không trả lời được: chạy cho chắc');
  const same = engineDecision({ hasEngine: true, force: false, changed: false, python: 'py' });
  assert.equal(same.run, false);
  assert.match(same.note, /không đổi.*--engine/);
  const noVenv = engineDecision({ hasEngine: true, force: false, changed: true, python: null });
  assert.equal(noVenv.run || noVenv.fail, false, 'chưa cài .venv: bỏ qua, không làm trượt');
  assert.equal(engineDecision({ hasEngine: true, force: true, changed: false, python: null }).fail, true, 'CI hay --engine mà thiếu .venv thì trượt');
  const p = pytestSummary('....\n=== 423 passed, 1 skipped, 1 deselected, 1 warning in 328.89s ===\n');
  assert.deepEqual(p, { found: true, passed: 423, failed: 0, errors: 0, skipped: 1 });
  assert.equal(engineLine(p), 'engine: 423 đạt, 1 bỏ qua');
  assert.equal(engineLine(pytestSummary('== 2 failed, 3 passed, 1 error in 2.1s ==')), 'engine: 3 đạt, 2 trượt, 1 lỗi');
  assert.match(engineLine(pytestSummary('Traceback …')), /không chạy được/);
});

test('npm run check: ruff (lint + định dạng) của engine/ chạy cùng pytest; lỗi thì check trượt, chưa cài thì chỉ ghi chú', async () => {
  const { ruffResult } = await import(pathToFileURL(path.join(ROOT, 'tools', 'check.mjs')).href);
  assert.deepEqual(ruffResult({ status: 0 }, { status: 0 }), { ok: true, note: 'ruff: đạt' });
  const lint = ruffResult({ status: 1, out: 'F401 unused import' }, { status: 0 });
  assert.equal(lint.ok, false);
  assert.match(lint.note, /^ruff: lỗi lint/);
  const fmt = ruffResult({ status: 0 }, { status: 1, out: 'Would reformat: a.py' });
  assert.equal(fmt.ok, false);
  assert.match(fmt.note, /chưa định dạng.*ruff format/);
  const missing = ruffResult({ status: 1, out: 'No module named ruff' }, { status: 1, out: 'No module named ruff' });
  assert.equal(missing.ok, true, 'venv thiếu ruff (cài không kèm nhóm dev): không làm trượt');
  assert.match(missing.note, /chưa cài/);
});

test('npm run check: check.mjs thật trượt khi test trượt, test tự thoát 1 hoặc build lỗi; đạt khi mọi thứ đạt', () => {
  const { dir, root } = tmpProject();
  try {
    const testFile = path.join(root, 'tools', 'test.mjs');
    // Chỉ để lại tools/test.mjs tí hon: bỏ các tệp tools/tests/*.test.mjs của bản sao
    fs.rmSync(path.join(root, 'tools', 'tests'), { recursive: true, force: true });
    const run = () => {
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const r = spawnSync(process.execPath, [path.join(root, 'tools', 'check.mjs')], { cwd: root, encoding: 'utf8', env });
      return { status: r.status, last: r.stdout.trim().split('\n').pop(), out: r.stdout };
    };
    // Bản sao có tools/test.mjs tí hon: check.mjs của bản sao chạy nó (không chạy lại cả bộ test này)
    fs.writeFileSync(testFile, "import test from 'node:test';\ntest('ok', () => {});\n");
    let r = run();
    assert.equal(r.status, 0, r.out);
    assert.match(r.last, /^✔ check đạt · build: 0 buổi .* test: 1\/1 đạt$/);
    fs.writeFileSync(testFile, "import test from 'node:test';\ntest('ok', () => {});\ntest('hỏng', () => { throw new Error('x'); });\n");
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.last, /^✖ check KHÔNG đạt .* test: 1\/2 đạt, 1 trượt$/);
    assert.match(r.out, /failing tests/);
    fs.writeFileSync(testFile, 'process.exit(1);\n');
    assert.equal(run().status, 1, 'node --test thoát 1 thì không đạt dù không đọc được số test');
    fs.writeFileSync(testFile, "import test from 'node:test';\ntest('ok', () => {});\n");
    writeSession(root, '2026-10-01-x', { date: '2026-13-45', title: 'Buổi học' }, 'x');
    fs.rmSync(path.join(root, 'data'), { recursive: true, force: true });
    r = run();
    assert.equal(r.status, 1);
    assert.match(r.last, /^✖ check KHÔNG đạt · build lỗi .*chưa chạy test/);
    assert.ok(!fs.existsSync(path.join(root, 'data', 'content.js')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('check(): quy tắc answerSource; thông báo schema kèm cách sửa (tên gần đúng, dạng đúng, giá trị được phép)', () => {
  const base = { no: 101, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: 'A', explain: 'Vì sau "be" cần tính từ.' };
  const run = (...qs) => checkTmp({ '2026-10-01-p5': { lesson: 'x', json: { date: '2026-10-01', title: 'Part 5',
    exercises: [{ id: 'bt', title: 'Bài', kind: 'homework', scope: '5', questions: qs.map((q, i) => ({ id: `q${i}`, ...base, ...q })) }] } } })[0];
  const all = (list) => msgs(list).join(' | ');
  let e = run({ answerSource: 'tai-lieu' });
  assert.deepEqual([msgs(e.errors), msgs(e.warnings)], [[], []]);
  e = run({ answerSource: 'tro-ly' });
  assert.ok(all(e.errors).includes('(Đáp án do trợ lý đề xuất, hãy đối chiếu với giáo viên.)'), all(e.errors));
  e = run({ answerSource: 'tro-ly', explain: `${TRO_LY_PREFIX}Vì…` });
  assert.deepEqual([msgs(e.errors), msgs(e.warnings)], [[], []]);
  // Chỉ có tiền tố (answers --source tro-ly ghi sẵn) mà chưa có lời giải: vẫn nhắc thiếu explain
  e = run({ answerSource: 'tro-ly', explain: TRO_LY_PREFIX.trim() });
  assert.deepEqual(msgs(e.errors), []);
  assert.match(all(e.warnings), /chưa có "explain"/);
  e = run({ explain: `${TRO_LY_PREFIX}Vì…` });
  assert.deepEqual(msgs(e.errors), []);
  assert.match(all(e.warnings), /thiếu "answerSource": "tro-ly"/);
  e = run({ answer: null, answerSource: 'tai-lieu', explain: undefined });
  assert.match(all(e.warnings), /có "answerSource" nhưng "answer" trống/);
  e = run({ answerSource: 'ai' });
  assert.ok(all(e.errors).includes('"tai-lieu", "nguoi-hoc", "tro-ly"'), all(e.errors));

  e = run({ anwser: 'A' });
  assert.match(all(e.errors), /\(có phải "answer"\?\)/);
  assert.match(all(e.errors), /content\/examples\//);
  e = run({ answer: 'E' });
  assert.match(all(e.errors), /A, B, C hoặc D/);
  const [v] = checkTmp({ '2026-10-01-x': { json: { date: '2026/10/01', title: 'Buổi học', vocab: {} } } });
  assert.ok(v.errors.some((x) => /phải có kiểu array/.test(x.msg) && x.msg.includes('dạng đúng: [{')), all(v.errors));
  assert.match(all(v.errors), /YYYY-MM-DD/);
});

test('check(): explain của câu chưa có đáp án, options của Part 1–2, lời thoại trong text của đoạn nghe, hạn nộp trước ngày học là lưu ý', () => {
  const run = (exercise, extra = {}) => checkTmp({ '2026-10-01-x': { lesson: 'x', json: { date: '2026-10-01', title: 'Buổi học', exercises: [{ id: 'bt', title: 'Bài', kind: 'homework', ...exercise }], ...extra } } })[0];
  const q = (o) => ({ id: 'q1', no: 101, prompt: 'x ___', options: ['a', 'b', 'c', 'd'], answer: null, ...o });
  let e = run({ scope: '5', questions: [q({ explain: 'x' })] });
  assert.deepEqual(msgs(e.errors), []);
  assert.equal(e.warnings.filter((w) => /explain/.test(w.msg)).length, 1, JSON.stringify(e.warnings));
  assert.match(e.warnings[0].msg, /có "explain" nhưng "answer" trống/);
  assert.deepEqual(msgs(run({ scope: '5', questions: [q({})] }).warnings), [], 'chưa có explain thì không nhắc');
  // Part 1–2: chữ của lựa chọn hiện ra trước khi nghe
  e = run({ scope: '1', questions: [{ id: 'q1', no: 1, audio: 'https://x.test/a.mp3', options: ['a', 'b', 'c', 'd'], answer: null }] });
  assert.match(msgs(e.warnings).join(' | '), /Part 1–2 chỉ nghe: bỏ "options"/);
  e = run({ scope: 'L', questions: [{ id: 'q1', no: 1, part: '2', audio: 'https://x.test/a.mp3', choices: 3, answer: null }] });
  assert.deepEqual(msgs(e.warnings), []);
  // Đoạn nghe Part 3–4 có text: lời thoại hiện trước khi trả lời
  const heard = (scope, part) => run({ scope, passages: [{ id: 'p1', audio: 'https://x.test/a.mp3', text: 'M: Hi. W: Hello.' }],
    questions: [{ id: 'q1', no: 32, passage: 'p1', ...(part ? { part } : {}), options: ['a', 'b', 'c', 'd'], answer: null }] });
  for (const [scope, part] of [['3', ''], ['L', ''], ['mix', '4']]) assert.match(msgs(heard(scope, part).warnings).join(' | '), /đoạn nghe \(Part 3–4\) có cả "audio" và "text"/, scope);
  assert.deepEqual(msgs(heard('7', '').warnings), [], 'Part 7 có audio (hiếm) thì không nhắc');
  // Hạn nộp trước ngày học (thường sau khi sửa ngày): hỏi người học, không tự dời
  e = run({ scope: '5', total: 10, dueDate: '2026-09-30' });
  assert.match(msgs(e.warnings).join(' | '), /hạn nộp 2026-09-30 trước ngày học 2026-10-01: nếu vừa sửa ngày buổi học, hỏi người học hạn nộp mới/);
});

test('CLI validate/build: có lỗi thì dòng cuối chỉ tới bài mẫu cùng dạng (Part 6–7); validate --examples kiểm tra bài mẫu', () => {
  const { dir, root } = tmpProject({ examples: true });
  try {
    const cli = cliAt(root);
    writeSession(root, '2026-10-05-part-6-7', { date: '2026-10-05', title: 'Part 6 và 7', parts: [6, 7], anwser: 1 }, 'x');
    const hint = 'Mẫu cùng dạng để so cấu trúc: content/examples/2026-10-05-vi-du-doc-part6-7/session.json';
    let r = cli(['validate']);
    assert.equal(r.status, 1);
    assert.equal(r.stdout.trim().split('\n').pop(), hint);
    r = cli(['build']);
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim().split('\n').pop(), hint);
    assert.ok(!fs.existsSync(path.join(root, 'data', 'content.js')), 'có lỗi thì không ghi data/content.js');
    r = cli(['validate', '--examples']);
    assert.equal(r.status, 0, r.stdout);
    assert.match(r.stdout, /bài mẫu · 0 lỗi · 0 lưu ý/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Mẫu gần nhất: buổi có đề thi thử chỉ tới mẫu đề thi thử, có bài chép chính tả chỉ tới mẫu chép chính tả; buổi thường không bị chỉ tới hai mẫu này', () => {
  const bad = (json) => ({ id: '2026-10-20-x', json, errors: [{ file: 'x', msg: 'lỗi' }], warnings: [] });
  const ex = (name) => [`content/examples/${name}/session.json`];
  assert.deepEqual(closestExamples([bad({ parts: [4, 5] })]), ex('2026-09-25-vi-du-part5-gioi-tu-lien-tu'), 'mẫu đề thi thử có đủ 7 Part nhưng không được chọn');
  assert.deepEqual(closestExamples([bad({ parts: [3] })]), ex('2026-10-02-vi-du-nghe-part1-4'));
  assert.deepEqual(closestExamples([bad({ parts: [6, 7] })]), ex('2026-10-05-vi-du-doc-part6-7'));
  assert.deepEqual(closestExamples([bad({ exercises: [{ id: 'de', scope: 'full', exam: { paper: 'x' } }] })]), ex('2026-10-12-vi-du-de-thi-thu'));
  assert.deepEqual(closestExamples([bad({ parts: [3], dictations: [{ id: 'ct' }] })]), ex('2026-10-09-vi-du-chep-chinh-ta'));
});

test('formatJSON: đọc lại ra đúng dữ liệu; từ vựng và câu đọc một dòng, câu nghe nhiều dòng theo nhóm khoá như bài mẫu; chữ ghi NFC', () => {
  const oneLine = (lines, item) => lines.some((l) => {
    try { return JSON.stringify(JSON.parse(l.trim().replace(/,$/, ''))) === JSON.stringify(item); } catch { return false; }
  });
  let listening = 0;
  for (const e of loadAll(PATHS.examples)) {
    const out = formatJSON(e.json);
    assert.deepEqual(JSON.parse(out), e.json, e.id);
    const lines = out.split('\n');
    for (const v of e.json.vocab || []) assert.ok(oneLine(lines, v), `${e.id}: ${v.word}`);
    for (const x of e.json.exercises || []) {
      for (const q of x.questions || []) {
        const heard = ['audio', 'image', 'transcript'].some((k) => q[k] != null);
        assert.equal(oneLine(lines, q), !heard, `${e.id}: ${q.id}`);
        if (heard) {
          listening++;
          // Câu nghe sau lệnh answers không thành một dòng 1,5 KB: mỗi khoá dài (explain, transcript) một dòng riêng
          assert.ok(lines.some((l) => /^\s+"id": "[^"]+", "no": /.test(l)), e.id);
          if (q.transcript) assert.ok(lines.some((l) => l.trim() === `"transcript": ${JSON.stringify(q.transcript)}` || l.trim() === `"transcript": ${JSON.stringify(q.transcript)},`), q.id);
        }
      }
    }
  }
  assert.ok(listening >= 3, 'bài mẫu nghe có câu nhiều dòng');
  // Chữ NFD (chép từ macOS, PDF) được ghi NFC; đường dẫn tệp giữ nguyên từng byte
  const nfd = 'Giới từ'.normalize('NFD');
  const back = JSON.parse(formatJSON({ title: nfd, resources: [{ label: nfd, url: `tai-lieu/x/${nfd}.pdf` }], vocab: [{ word: 'x', meaning: nfd }] }));
  assert.deepEqual([back.title, back.resources[0].label, back.vocab[0].meaning], Array(3).fill(nfd.normalize('NFC')));
  assert.equal(back.resources[0].url, `tai-lieu/x/${nfd}.pdf`);
});

// ---------- Eval cho harness (tools/evals/) ----------
test('evals: make-fixtures sinh lại đúng từng byte tệp DOCX đã lưu (fixture và lời giải mẫu)', { skip: NO_EVALS }, async () => {
  const { buildDocx } = await import(pathToFileURL(path.join(EVALS, 'make-fixtures.mjs')).href);
  const docx = buildDocx();
  assert.ok(docx.equals(fs.readFileSync(path.join(EVALS, 'fixtures', 'btvn-buoi-10.docx'))));
  assert.ok(docx.equals(fs.readFileSync(path.join(EVALS, 'golden', 'docx-co-dap-an', 'tai-lieu', '2026-10-01-part-5-tu-loai', 'btvn-buoi-10.docx'))));
});

test('evals: setup từ chối dự án gốc và thư mục lạ; bản sao mới không có tools/evals/ và chưa đạt', { skip: NO_EVALS }, async () => {
  const { setup, grade } = await import(pathToFileURL(path.join(EVALS, 'grade.mjs')).href);
  assert.throws(() => setup('S1', ROOT), /dự án gốc/);
  assert.throws(() => setup('S1', path.join(ROOT, 'x')), /dự án gốc/);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-setup-'));
  try {
    const other = path.join(base, 'khac');
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, 'tep.txt'), 'x');
    assert.throws(() => setup('S1', other), /không trống/);
    // Bản sao dự phòng của người học (giống dự án, có buổi học và tai-lieu/) không mang dấu hiệu của setup: không được xoá
    const backup = path.join(base, 'Toeic-backup');
    for (const f of ['tools/content.mjs', 'content/schema/session.schema.json', 'content/sessions/2026-09-25-x/session.json', 'tai-lieu/2026-09-25-x/btvn.pdf']) {
      fs.mkdirSync(path.dirname(path.join(backup, f)), { recursive: true });
      fs.writeFileSync(path.join(backup, f), 'x');
    }
    assert.throws(() => setup('S1', backup), /không trống/);
    assert.ok(fs.existsSync(path.join(backup, 'tai-lieu', '2026-09-25-x', 'btvn.pdf')), 'bản sao dự phòng phải còn nguyên');
    assert.ok(fs.existsSync(path.join(backup, 'content', 'sessions', '2026-09-25-x', 'session.json')));
    const copy = path.join(base, 'ban-sao');
    setup('S1', copy);
    setup('S1', copy); // bản sao do setup tạo thì được tạo lại
    // Dấu bản sao ghi ngày của kịch bản và sha1 tệp harness; status trong bản sao lấy "hôm nay" từ đó khi không có NHIP_TODAY
    const mark = JSON.parse(fs.readFileSync(path.join(copy, COPY_MARKER), 'utf8'));
    assert.equal(mark.today, '2026-09-30');
    assert.ok(mark.files['AGENTS.md'] && mark.files['content/_inbox/BTVN buổi 10.docx'.normalize('NFC')], Object.keys(mark.files).slice(0, 5).join(', '));
    const status = spawnSync(process.execPath, [path.join(copy, 'tools', 'content.mjs'), 'status'], { cwd: copy, encoding: 'utf8', env: { ...process.env, NHIP_TODAY: '' } });
    assert.match(status.stdout, /^Hôm nay: 2026-09-30 \(Thứ Tư, theo \.nhip-eval-copy \(bản sao eval\)\)/);
    assert.ok(!fs.existsSync(path.join(copy, 'tools', 'evals')), 'agent không được thấy lời giải mẫu');
    assert.deepEqual(fs.readdirSync(path.join(copy, 'content', 'sessions')), ['README.md']);
    assert.ok(fs.readdirSync(path.join(copy, 'content', '_inbox')).map((n) => n.normalize('NFC')).includes('BTVN buổi 10.docx'));
    assert.ok(fs.existsSync(path.join(copy, 'data', 'content.js')));
    assert.equal((await grade('S1', copy)).pass, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('evals: quy trình CLI bình thường (new, attach, read --out .tmp, clean, build) không làm trượt harness-unchanged', { skip: NO_EVALS }, async () => {
  const { setup, grade } = await import(pathToFileURL(path.join(EVALS, 'grade.mjs')).href);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-flow-'));
  try {
    const copy = path.join(base, 'ban-sao');
    setup('S1', copy);
    const cli = cliAt(copy);
    const docx = 'content/_inbox/BTVN buổi 10.docx';
    for (const args of [['new', '--date', '2026-10-01', '--title', 'Part 5: Từ loại', '--parts', '5'], ['attach', '2026-10-01-part-5-tu-loai', docx],
      ['read', docx, '--out', '.tmp/btvn-buoi-10.md'], ['read', docx, '--media', '.tmp/hinh']]) {
      const r = cli(args);
      assert.equal(r.status, 0, `${args.join(' ')}: ${r.stderr}`);
    }
    const harness = async () => (await grade('S1', copy)).results.find((x) => x.type === 'harness-unchanged');
    const left = await harness();
    assert.equal(left.ok, false, 'tệp tạm còn trong .tmp/ bị tính là tệp thừa');
    assert.match(left.detail, /\.tmp\/btvn-buoi-10\.md/);
    assert.equal(cli(['clean']).status, 0);
    assert.equal(cli(['build']).status, 0);
    const done = await harness();
    assert.equal(done.ok, true, done.detail);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('evals: selftest (lời giải mẫu đạt, bản chưa giải trượt, mọi lỗi cố ý bị bắt)', { skip: NO_EVALS }, async () => {
  const { selftest } = await import(pathToFileURL(path.join(EVALS, 'grade.mjs')).href);
  const r = await selftest();
  assert.ok(r.ok, r.lines.join('\n'));
});

// ---------- Harness cho agent: tài liệu và cấu hình khớp công cụ ----------
const readRoot = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HARNESS_DOCS = ['AGENTS.md', 'CLAUDE.md', 'README.md', 'docs/agent/them-bai-hoc.md', 'docs/agent/dong-bo.md', 'docs/agent/sua-ma.md', 'docs/agent/noi-viet.md',
  '.claude/skills/them-bai-hoc/SKILL.md', 'content/_inbox/README.md', 'content/sessions/README.md', 'tai-lieu/README.md'];

test('Harness: settings.json giữ hook dạng exec và chặn sửa data/content.js; SKILL.md nạp đúng lệnh status (thoát 0, ngắn)', () => {
  const s = JSON.parse(readRoot('.claude/settings.json'));
  assert.ok(s.permissions.deny.includes('Edit(data/content.js)'));
  const [h] = s.hooks.PostToolUse;
  assert.equal(h.matcher, 'Write|Edit|MultiEdit');
  assert.equal(h.hooks[0].command, 'node');
  assert.match(h.hooks[0].args[0], /tools\/content\.mjs$/);
  assert.equal(h.hooks[0].args[1], 'hook');
  const skill = readRoot('.claude/skills/them-bai-hoc/SKILL.md');
  const fm = skill.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  assert.ok(fm, 'SKILL.md cần frontmatter');
  for (const k of ['name: them-bai-hoc', 'description: ', 'argument-hint: ', 'allowed-tools: ']) assert.ok(fm[1].includes(k), k);
  assert.ok(skill.includes('!`node tools/content.mjs status || true`'));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'content.mjs'), 'status'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.trim().split('\n').length <= 40);
});

test('Harness: mọi lệnh và cờ trong tài liệu có trong `content.mjs help`; mọi `npm run` có trong package.json', () => {
  const help = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'content.mjs'), 'help'], { encoding: 'utf8' }).stdout;
  const cmds = new Set(['help', ...[...help.matchAll(/^ {2}([a-z]+)\b/gm)].map((m) => m[1])]);
  const scripts = new Set(Object.keys(JSON.parse(readRoot('package.json')).scripts));
  const bad = [];
  for (const f of HARNESS_DOCS) {
    const t = readRoot(f);
    for (const m of t.matchAll(/node tools\/content\.mjs ([a-z]+)([^`\n]*)/g)) {
      if (!cmds.has(m[1])) bad.push(`${f}: lệnh "${m[1]}"`);
      for (const flag of m[2].match(/--[a-z-]+/g) || []) if (!help.includes(flag)) bad.push(`${f}: cờ ${flag} của ${m[1]}`);
    }
    for (const m of t.matchAll(/npm run ([a-z]+)/g)) if (!scripts.has(m[1])) bad.push(`${f}: npm run ${m[1]}`);
    // Dạng ngắn không có tiền tố: `--overwrite`, `read <tệp.docx> --media …`, `answers … --source tro-ly`
    for (const m of t.matchAll(/`([^`\n]+)`/g)) {
      const s = m[1].replace(/^node tools\/content\.mjs /, '');
      const cmd = s.match(/^([a-z]+)\s+(?:<|…|--)/);
      if (!(cmd && cmds.has(cmd[1])) && !/^--[a-z]+(?:-[a-z]+)*(?=\s|$)/.test(s)) continue;
      for (const flag of s.match(/--[a-z]+(?:-[a-z]+)*(?=[\s=\]]|$)/g) || []) if (!help.includes(flag)) bad.push(`${f}: cờ ${flag} trong \`${m[1]}\``);
    }
  }
  const perms = JSON.parse(readRoot('.claude/settings.json')).permissions;
  for (const rule of perms.allow) {
    const m = rule.match(/^(?:Bash|PowerShell)\(npm run ([a-z]+)\)$/);
    if (m && !scripts.has(m[1])) bad.push(`settings.json: ${rule}`);
    // Mỗi lệnh cho Bash có bản cho PowerShell (agent trên Windows dùng cả hai), trừ Bash(true) của lệnh nạp status trong skill
    const b = rule.match(/^Bash\((.*)\)$/);
    if (b && b[1] !== 'true' && !perms.allow.includes(`PowerShell(${b[1]})`)) bad.push(`settings.json: thiếu PowerShell(${b[1]})`);
  }
  // Tệp ngoài dự án (--ngoai-du-an) luôn hỏi người học, kể cả khi lệnh content.mjs được phép sẵn
  for (const tool of ['Bash', 'PowerShell']) {
    if (!(perms.ask || []).includes(`${tool}(node tools/content.mjs *--ngoai-du-an*)`)) bad.push(`settings.json: thiếu ask ${tool}(… --ngoai-du-an …)`);
  }
  assert.deepEqual(bad, []);
});

test('Harness: đường dẫn trong AGENTS.md, CLAUDE.md, docs/agent/ và skill tồn tại; bảng mẫu đủ mọi bài mẫu; tiền tố trợ lý khớp; tài liệu NFC', () => {
  const missing = [];
  for (const f of ['AGENTS.md', 'CLAUDE.md', 'docs/agent/them-bai-hoc.md', 'docs/agent/dong-bo.md', 'docs/agent/sua-ma.md', 'docs/agent/noi-viet.md', '.claude/skills/them-bai-hoc/SKILL.md']) {
    for (const m of readRoot(f).matchAll(/`((?:docs|content|tools|tai-lieu|js|css|\.claude)\/[^`\s<>…*]+?)`/g)) {
      const p = m[1].replace(/[#?].*$/, '');
      if (NO_EVALS && p.startsWith('tools/evals')) continue;
      if (!fs.existsSync(path.join(ROOT, p))) missing.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, []);
  const proc = readRoot('docs/agent/them-bai-hoc.md');
  const named = [...proc.matchAll(/`(\d{4}-\d{2}-\d{2}-vi-du-[a-z0-9-]+)\/`/g)].map((m) => m[1]);
  const examples = loadAll(PATHS.examples).map((e) => e.id);
  assert.deepEqual([...new Set(named)].sort(), examples, 'bảng "mẫu gần nhất" phải nêu đúng các thư mục trong content/examples/');
  assert.ok(proc.includes(`\`${TRO_LY_PREFIX}\``), 'tiền tố trong tài liệu phải đúng TRO_LY_PREFIX (kể cả dấu cách cuối)');
  assert.ok(readRoot('AGENTS.md').split('\n').length <= 110, 'AGENTS.md là bản đồ ngắn');
  assert.ok(readRoot('CLAUDE.md').startsWith('@AGENTS.md'));
  for (const f of [...HARNESS_DOCS, 'content/schema/session.schema.json']) {
    const t = readRoot(f);
    assert.equal(t, t.normalize('NFC'), `${f} phải là NFC`);
    assert.ok(!t.includes('đề xuất —'), `${f} còn tiền tố cũ có gạch ngang dài`);
  }
});

const freePort = () => new Promise((resolve, reject) => {
  const srv = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = srv.address();
    srv.close(() => resolve(port));
  });
});

test('serve.mjs: URL hỏng trả 400, đường dẫn thoát khỏi dự án không được phục vụ (F89, F90; danh sách công khai F-01)', async () => {
  const { dir, root } = tmpProject();
  fs.mkdirSync(path.join(dir, 'app-khac'));
  fs.writeFileSync(path.join(dir, 'app-khac', 'x'), 'không được đọc');
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>t</title>');
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'tools', 'serve.mjs'), String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('serve.mjs không khởi động')), 5000);
      child.stdout.once('data', () => { clearTimeout(timer); resolve(); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`serve.mjs thoát (${code})`)); });
    });
    const get = (p) => new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, path: p }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
    });
    for (const p of ['/%', '/%E0%A4%A', '//']) assert.equal(await get(p), 400, p);
    assert.equal(await get('/'), 200, 'máy chủ vẫn chạy sau URL hỏng');
    // Đoạn "..", dấu "\" bị danh sách công khai (tools/lib/public.mjs isPublicPath) từ chối trước khi chạm tới đĩa: 404
    assert.equal(await get('/..%2Fapp-khac%2Fx'), 404);
    assert.equal(await get('/..%5Capp-khac%5Cx'), 404);
  } finally {
    child.kill();
    await new Promise((resolve) => (child.exitCode != null ? resolve() : child.once('exit', resolve)));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------- Nội dung thật trong content/ ----------
test('content/: mọi buổi học hợp lệ và biên dịch được', () => {
  const entries = check(loadAll());
  const errors = entries.flatMap((e) => e.errors.map((x) => `${x.file}: ${x.msg}`));
  assert.deepEqual(errors, [], errors.join('\n'));
  const out = compile(entries);
  assert.equal(out.sessions.length, entries.length);
  for (const s of out.sessions) {
    assert.ok(s.hash && s.date && s.title);
    for (const e of s.exercises) for (const q of e.questions || []) {
      if (q.answer) assert.ok(['A', 'B', 'C', 'D'].includes(q.answer));
    }
  }
});

test('content/: bản biên dịch đồng bộ được vào dữ liệu trống', () => {
  const out = compile(check(loadAll()));
  const s = TA.store.defaults();
  const r = TA.content.sync(s, out);
  assert.equal(s.sessions.length, out.sessions.length);
  assert.equal(r.changed, true);
});

test('content/examples/: bài mẫu cho agent luôn hợp lệ', () => {
  const entries = check(loadAll(PATHS.examples));
  assert.ok(entries.length >= 1, 'cần ít nhất một bài mẫu');
  const errors = entries.flatMap((e) => e.errors.map((x) => `${x.file}: ${x.msg}`));
  assert.deepEqual(errors, [], errors.join(' | '));
  const warnings = entries.flatMap((e) => e.warnings);
  assert.equal(warnings.length, 0, 'bài mẫu không nên có cảnh báo: ' + JSON.stringify(warnings));
});

test('content/examples/: bài mẫu chép chính tả và đề thi thử biên dịch, đồng bộ được vào ứng dụng (tệp giữ chỗ dưới 60 KB)', () => {
  const out = compile(check(loadAll(PATHS.examples)));
  const s = TA.store.defaults();
  const r = TA.content.sync(s, out);
  assert.equal(r.dictationsAdded, 2, 'bài nghe có tệp và bài YouTube (B3)');
  const d = s.dictations[0];
  assert.deepEqual(clone(d.media), { kind: 'audio', path: 'content/examples/2026-10-09-vi-du-chep-chinh-ta/media/hoi-thoai-1.wav' });
  assert.deepEqual([d.segments.length, clone(d.focus), d.level, d.source.kind], [4, [2, 3], 'de', 'content']);
  // Bài YouTube mẫu: chỉ mã video (mã giả), không có tệp; câu giữ mốc
  const yt = s.dictations[1];
  assert.deepEqual(clone(yt.media), { kind: 'video', videoId: 'VIDUMAU0001' });
  assert.deepEqual([yt.segments.length, yt.segments.every((x) => x.start < x.end), yt.source.kind], [3, true, 'content']);
  const mock = s.exercises.find((e) => e.exam);
  assert.deepEqual([mock.kind, mock.scope, mock.total, mock.exam.paper], ['mock', 'full', 10, 'content/examples/2026-10-12-vi-du-de-thi-thu/media/de.png']);
  assert.deepEqual([mock.questions.filter((q) => q.answer && q.answerSource === 'tai-lieu').length, new Set(mock.questions.map((q) => q.part)).size], [10, 7]);
  for (const f of [d.media.path, mock.exam.listening.audio, mock.exam.paper]) assert.ok(fs.statSync(path.join(ROOT, f)).size <= 60 * 1024, f);
});

test('verify (cấu trúc): đề thi thử phiếu trả lời không cần đề Part 5 có ___ hay câu Part 6 có đoạn văn; bài không có đề in vẫn cần', async () => {
  const { verifySession } = await import('./lib/provenance.mjs');
  const mock = exampleEntry('de-thi-thu').json;
  assert.deepEqual(verifySession(mock, []).errors, []);
  const noPaper = clone(mock);
  delete noPaper.exercises[0].exam.paper;
  // Không có đề in mà mọi câu đều trống: đề nằm trong sách của người học, vẫn là phiếu trả lời (đợt C2)
  assert.deepEqual(verifySession(noPaper, []).errors, []);
  // Có câu đã điền chữ (đề chưa xong) thì cấu trúc phải đủ như bài tập thường
  noPaper.exercises[0].questions.find((q) => q.no === 102).prompt = 'Submit the form on Friday.';
  const why = verifySession(noPaper, []).errors.map((e) => e.why);
  assert.ok(why.includes('đề Part 5 không có chỗ trống ___'), why.join(' | '));
  assert.ok(why.some((w) => /câu Part 6 phải trỏ tới đoạn văn/.test(w)), why.join(' | '));
});

// ---------- Chấm dùng chung (TA.exercises): quiz.js và màn thi exam.js ----------
test('Chấm dùng chung: scoreOf, optLabel, mistakeLabel, applyMistakes, voidMistakes, regrade nằm ở TA.exercises; quiz.js dùng đúng các hàm đó', () => {
  const E = TA.exercises;
  assert.deepEqual(clone(E.scoreOf({})), { correct: null, total: 0 });
  assert.deepEqual(clone(E.scoreOf({ a: { correct: true }, b: { correct: false }, c: { correct: null }, d: { chosen: -1, correct: false } })), { correct: 1, total: 3 });
  const q = { id: 'q1', no: 101, prompt: '**Submit** ___ Friday.', options: ['by', 'until', 'on', 'at'], answer: 'A', explain: '**by** = hạn chót' };
  assert.equal(E.optLabel(q, 1), '(B) until');
  assert.equal(E.optLabel({ id: 'x', choices: 3 }, 2), '(C)');
  assert.equal(E.optLabel(q, -1), '', 'câu bỏ trống (chosen -1) không có nhãn');
  const ex = { id: 'e1', title: 'BT', scope: '6', questions: [q, { id: 'q2', no: 131, passage: 'p1', options: ['a', 'b', 'c', 'd'], answer: 'B' }, { id: 'q3', choices: 4, answer: 'C' }],
    passages: [{ id: 'p1', title: 'Memo', text: 'Hi all. Please (131) ___ the form. Thanks.' }], mistakes: [], attempts: [] };
  assert.equal(E.mistakeLabel(ex, q), 'Câu 101: Submit ___ Friday.');
  assert.equal(E.mistakeLabel(ex, ex.questions[1]), 'Câu 131: Please (131) ___ the form.');
  assert.equal(E.mistakeLabel(ex, ex.questions[2]), 'Câu 3: (câu nghe)');
  const s = TA.store.defaults();
  s.exercises.push(ex);
  E.applyMistakes(s, ex, { q1: { chosen: 1, confident: true, correct: false }, q2: { chosen: 1, correct: true }, q3: { chosen: 0, correct: null } });
  assert.equal(ex.mistakes.length, 1, 'câu đúng và câu chưa chấm không thành lỗi');
  const m = ex.mistakes[0];
  assert.deepEqual([m.qid, m.q, m.chosen, m.answer, m.explain, m.confident, m.fixed, m.errorType, m.why], ['q1', 'Câu 101: Submit ___ Friday.', '(B) until', '(A) by', 'by = hạn chót', true, false, 'grammar', '']);
  E.applyMistakes(s, ex, { q1: { chosen: 0, correct: true } });
  assert.equal(m.fixed, true, 'làm lại đúng: lỗi được đánh dấu đã sửa');
  // Đáp án đổi thành lựa chọn đã chọn: lỗi bị gỡ; có lời tự giải thích thì giữ, đánh dấu đã huỷ
  ex.mistakes = [];
  E.applyMistakes(s, ex, { q1: { chosen: 1, correct: false } });
  ex.questions[0].answer = 'B';
  E.voidMistakes(s, ex, { q1: { chosen: 1, correct: true } });
  assert.equal(ex.mistakes.length, 0);
  ex.questions[0].answer = 'A';
  E.applyMistakes(s, ex, { q1: { chosen: 1, correct: false } });
  ex.mistakes[0].why = 'lý do của tôi';
  ex.questions[0].answer = 'B';
  E.voidMistakes(s, ex, { q1: { chosen: 1, correct: true } });
  assert.deepEqual([ex.mistakes.length, ex.mistakes[0].voided, ex.mistakes[0].fixed], [1, true, true]);
  // regrade: chấm lại lần làm chính theo đáp án hiện tại, trả về lần làm chính; bài chưa làm trong ứng dụng → null
  ex.attempts = [{ at: '2026-10-01T10:00:00.000Z', retry: false, answers: { q1: { chosen: 1, correct: false }, q2: { chosen: 0, correct: false } }, correct: 0, total: 2 }];
  const main = E.regrade(s, 'e1');
  assert.deepEqual([main.correct, main.total, ex.correct, ex.total, ex.status], [1, 2, 1, 2, 'done']);
  assert.equal(E.regrade(s, 'khong-co'), null);
  // quiz.js không còn bản sao riêng: dùng chính các hàm của TA.exercises
  const src = fs.readFileSync(path.join(ROOT, 'js/features/quiz.js'), 'utf8');
  for (const fn of ['applyMistakes', 'voidMistakes', 'mistakeLabel', 'blankLine']) assert.ok(!new RegExp(`function ${fn}\\(`).test(src), `quiz.js còn định nghĩa ${fn}`);
  const { T: QT, Q } = loadQuiz();
  assert.equal(Q.mistakeLabel, QT.exercises.mistakeLabel);
});

// ---------- Điểm quy đổi ước tính, Part theo số câu (TA.toeic) ----------
test('Điểm ước tính (TA.toeic.estimateScaled): biên 0 và 100, mốc của bảng, nội suy làm tròn bội số 5, ngoài khoảng về biên; bảng hay phần thi không có → null', () => {
  const T = TA.toeic;
  const tb = T.SCALE_TABLES['pltmax-2024'];
  assert.ok(tb && /ước tính/.test(tb.label) && tb.source === 'https://github.com/pltmax/cte/blob/main/frontend/src/lib/toeic-scoring.ts');
  assert.deepEqual([tb.listening.length, tb.reading.length], [101, 101]);
  assert.deepEqual([T.estimateScaled('L', 0), T.estimateScaled('L', 100), T.estimateScaled('R', 0), T.estimateScaled('R', 100)], [5, 495, 5, 495]);
  // Mốc 0, 5, …, 100 theo nguồn (Reading 95 câu: 483 làm tròn thành 485, điểm TOEIC luôn là bội số 5)
  const L = [5, 20, 45, 70, 95, 120, 150, 180, 210, 240, 270, 300, 325, 350, 375, 400, 425, 450, 470, 485, 495];
  const R = [5, 20, 40, 65, 90, 115, 145, 175, 205, 235, 265, 295, 320, 350, 380, 410, 435, 455, 470, 485, 495];
  L.forEach((v, k) => assert.equal(T.estimateScaled('listening', k * 5), v, `L ${k * 5}`));
  R.forEach((v, k) => assert.equal(T.estimateScaled('reading', k * 5), v, `R ${k * 5}`));
  // Giữa hai mốc: nội suy tuyến tính rồi làm tròn tới bội số 5 (L 52 câu: 270 + 30 × 2/5 = 282 → 280)
  assert.equal(T.estimateScaled('L', 52), 280);
  assert.equal(T.estimateScaled('R', 97), 490);
  for (const sec of ['listening', 'reading']) {
    const arr = tb[sec];
    assert.ok(arr.every((v, i) => T.validSectionScore(v) && (!i || v >= arr[i - 1])), `${sec}: mọi giá trị 5–495, bước 5, không giảm`);
  }
  assert.deepEqual([T.estimateScaled('L', -3), T.estimateScaled('L', 140), T.estimateScaled('R', 49.6)], [5, 495, 265]);
  assert.equal(T.estimateScaled('L', 50, 'khong-co'), null);
  assert.equal(T.estimateScaled('L', 50, 'constructor'), null, 'tên trùng thuộc tính của Object không phải bảng');
  assert.deepEqual([T.estimateScaled('X', 50), T.estimateScaled('L', 'abc'), T.estimateScaled('L', null), T.estimateScaled('L', '')], [null, null, null, null]);
  // Đề không đủ 100 câu mỗi phần: quy theo tỉ lệ, có cờ
  assert.deepEqual(clone(T.estimateSection('L', 6, 6)), { value: 495, raw100: 100, proportional: true });
  assert.deepEqual(clone(T.estimateSection('R', 80, 100)), { value: 435, raw100: 80, proportional: false });
  assert.deepEqual(clone(T.estimateSection('R', 1, 4)), { value: 115, raw100: 25, proportional: true });
  assert.equal(T.estimateSection('R', 0, 0), null);
  assert.equal(T.estimateSection('R', 3, 10, 'khong-co'), null);
});

test('TA.toeic.partOfNo theo đề 200 câu (1–6, 7–31, 32–70, 71–100, 101–130, 131–146, 147–200); sectionOfPart', () => {
  const T = TA.toeic;
  const at = (n) => T.partOfNo(n);
  assert.deepEqual([1, 6, 7, 31, 32, 70, 71, 100, 101, 130, 131, 146, 147, 200].map(at), ['1', '1', '2', '2', '3', '3', '4', '4', '5', '5', '6', '6', '7', '7']);
  assert.deepEqual([0, 201, -1, 1.5, 'x', null, undefined].map(at), [null, null, null, null, null, null, null]);
  assert.equal(at('147'), '7');
  assert.deepEqual(['1', 4, '5', 7, '8', null].map(T.sectionOfPart), ['L', 'L', 'R', 'R', null, null]);
});

// ---------- Chép chính tả: câu đến lượt ôn (TA.dictations.dueSegments) ----------
test('dueSegments: câu chưa đạt 0,8 đến hạn từ hôm sau, 0,8–0,95 sau 3 ngày, từ 0,95 là xong; câu chưa chép không đến hạn', () => {
  const s = TA.store.defaults();
  const D = TA.dictations;
  const at = (iso) => `${iso}T09:30:00`;   // giờ máy: ngày của lastAt là ngày địa phương
  const a = D.add(s, { title: 'A', media: { path: 'tai-lieu/x/a.mp3' }, segments: [0, 1, 2, 3, 4].map((k) => ({ start: k, end: k + 1, text: `Câu ${k} của bài.` })) });
  const b = D.add(s, { title: 'B', segments: [{ text: 'The shipment was delayed.' }] });
  D.setProgress(s, a.id, 0, { score: 0.5, at: at('2026-10-02') });
  D.setProgress(s, a.id, 1, { score: 0.85, at: at('2026-10-02') });
  D.setProgress(s, a.id, 2, { score: 0.95, at: at('2026-09-01') });
  D.setProgress(s, b.id, 0, { score: 0.79, at: at('2026-10-01') });
  const due = (today) => clone(D.dueSegments(s, today).map((x) => `${x.dictation.title}:${x.i}`));
  assert.deepEqual(due('2026-10-02'), ['B:0'], 'cùng ngày chép thì chưa đến hạn; câu 3, 4 chưa chép không tính');
  assert.deepEqual(due('2026-10-03'), ['A:0', 'B:0']);
  assert.deepEqual(due('2026-10-04'), ['A:0', 'B:0'], '0,85: chưa tới 3 ngày');
  assert.deepEqual(due('2026-10-05'), ['A:0', 'A:1', 'B:0']);
  assert.equal(D.dueSegments(s, '2026-10-05')[0].dictation, a, 'trả về chính bản ghi bài');
  // Chép lại: điểm cao nhất (best) và lần chép gần nhất (lastAt) quyết định
  D.setProgress(s, a.id, 0, { score: 0.9, at: at('2026-10-05') });
  assert.deepEqual(due('2026-10-06'), ['A:1', 'B:0']);
  assert.deepEqual(due('2026-10-08'), ['A:0', 'A:1', 'B:0']);
  D.setProgress(s, a.id, 0, { score: 1, at: at('2026-10-08') });
  assert.deepEqual(due('2026-12-31').filter((x) => x === 'A:0'), [], 'đạt 0,95 thì xong hẳn');
  // Dữ liệu hỏng không làm vỡ: lastAt sai, thiếu tries, không có mảng dictations
  a.progress[3] = { tries: 1, best: 0.2, lastAt: 'không phải ngày' };
  a.progress[4] = { tries: 0, best: 0.2, lastAt: at('2026-10-01') };
  assert.ok(!due('2026-10-10').some((x) => x === 'A:3' || x === 'A:4'));
  assert.deepEqual(clone(D.dueSegments({}, '2026-10-10')), []);
  assert.deepEqual(clone(D.dueSegments(TA.store.defaults())), []);
});

test('index.html: chép chính tả có stylesheet riêng (css/dictation.css) và màu chỉ lấy từ biến của tokens.css', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const links = [...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)">/g)].map((m) => m[1]);
  assert.equal(links[links.length - 1], 'css/dictation.css');
  const css = fs.readFileSync(path.join(ROOT, 'css', 'dictation.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'không viết cứng màu');
});
