/**
 * Lỗi mức vừa của đợt thử người học mới (docs/thu-nghiem/2026-12-23-nguoi-hoc-moi/ket-qua.md, M7–M26): phần chạy được không cần
 * trình duyệt. Phần giao diện (tiêu điểm, menu, phòng thi) thử trong tools/features-e2e.py.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** Mảng tạo trong vm thuộc realm khác: chép ra mới so được bằng deepEqual. */
const plain = (o) => JSON.parse(JSON.stringify(o));

function load(files, globals = {}) {
  const window = { TA_CONTENT: null, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, Promise, Map, Set, WeakMap, Proxy, Reflect, TextDecoder, TextEncoder,
    setTimeout, clearTimeout, setInterval, clearInterval, requestIdleCallback: () => 0,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' }, ...globals,
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  return window.TA;
}
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js'];

// ---------- M7 ----------
test('M7: lọc Part 5 ra ghi chú Cornell của buổi đã chọn Part 5, kể cả khi chữ không nhắc "Part 5"', () => {
  const TA = load([...CORE, 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/sessions.js', 'js/domain/notes.js']);
  const state = {
    notes: [],
    sessions: [
      { id: 'a', title: 'Giới từ chỉ thời gian', date: '2026-12-01', parts: [5], notes: { main: 'in, on, at. Khác với Part 7.' } },
      { id: 'b', title: 'Buổi cũ', date: '2026-12-02', parts: [], notes: { main: 'Mẹo Part 7' } },
    ],
  };
  const list = TA.notes.unifiedEntries(state);
  const ids = (part) => plain(TA.notes.filterNotes(list, { part }).map((x) => x.sessionId));
  assert.deepEqual(ids('p5'), ['a']);
  assert.deepEqual(ids('p7'), ['b'], 'buổi đã chọn Part thì theo Part đã chọn; chưa chọn thì đoán từ chữ như trước');
});

// ---------- M8 ----------
test('M8: flowchart hỏng thì nói dòng nào sai và không cho lưu; mã đúng vẫn hợp lệ', () => {
  const M = load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/mermaid-lite.js']).mermaidLite;
  const bad = {
    'flowchart TD\n A[x] --> B[y': /Dòng 2 .*thiếu dấu \]/,
    'flowchart TD\n A[x] --> B[[[': /Dòng 2 .*thiếu dấu \]/,
    'flowchart TD\n\n A[x] -->': /Dòng 3 .*thiếu ô ở một đầu/,
    'flowchart TD\n A[x --> B[y]': /Dòng 2 .*thiếu dấu \]/,
    'flowchart TD\n A[Đọc (nhanh] --> B[x]': /Dòng 2 .*thiếu dấu \)/,
    'flowchart TD\n A[x] -->|Có B[y]': /Dòng 2 .*thiếu dấu \|/,
    '\nflowchart TD\n A --> B\n C["chưa đóng nháy]': /Dòng 4 .*thiếu dấu "/,
  };
  for (const [code, re] of Object.entries(bad)) {
    const r = M.analyze(code);
    assert.equal(r.valid, false, code);
    assert.match(r.message, re, code);
  }
  for (const code of [
    M.PRESETS.flowchart.code, 'graph LR\n A --> B --> C', 'flowchart TD\n A[1) Đọc] --> B{Có?}\n B -->|Có| C([Xong])\n subgraph x\n end',
    "flowchart TD\n A[Don't rush] --> B[I'm ready]", 'flowchart TD\n A["f(x] ok"] --> B', 'flowchart TD\n A -- có --> B;',
  ]) {
    const r = M.analyze(code);
    assert.equal(r.valid, true, `${code}: ${r.message}`);
    assert.match(r.message, /^Hợp lệ/, code);
  }
  assert.equal(M.parseFlowchartGraph("flowchart TD\n A[Don't rush] --> B[I'm ready]").edges.length, 1, 'dấu lược trong nhãn không nuốt mũi tên');
  // Cú pháp chưa hỗ trợ: vẫn chèn được, nhưng nói rõ dòng bị bỏ
  const part = M.analyze('flowchart TD\n A --> B\n B -> C');
  assert.equal(part.valid, true);
  assert.match(part.message, /bỏ qua 1 dòng chưa đọc được: dòng 3 “B -> C”/);
});

test('M8: thẻ sơ đồ trong ghi chép báo dòng sai thay vì lặng lẽ vẽ thiếu', () => {
  const TA = load([...CORE, 'js/domain/mermaid-lite.js']);
  const out = String(TA.markdown.render('```mermaid\nflowchart TD\n A[x] --> B[y\n```'));
  assert.match(out, /md-mermaid__error[^<]*Dòng 2 chưa đúng: thiếu dấu \]|Dòng 2 chưa đúng: thiếu dấu \]/);
  assert.doesNotMatch(String(TA.markdown.render('```mermaid\nflowchart TD\n A[x] --> B[y]\n```')), /md-mermaid__error/);
});

// ---------- M10 ----------
/** Mở trang ở chế độ máy chủ với hộp thư đi có sẵn; trả lời của máy chủ và thông báo đã hiện. */
async function reopen({ box, rev, state }) {
  const ls = new Map([['nhip-toeic:outbox', JSON.stringify(box)]]);
  const sent = [];
  const res = (body, extra = {}) => ({ ok: true, status: 200, headers: { get: (k) => (k === 'X-Rev' ? String(rev) : '') }, json: async () => body, text: async () => JSON.stringify(body), ...extra });
  const document = { querySelector: () => ({}), addEventListener() {}, visibilityState: 'visible' };
  const TA = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js'], {
    document,
    localStorage: { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) },
    console: { ...console, warn() {} },
    fetch: async (url, o = {}) => {
      if (url === '/api/health') return res({ ok: true, rev, empty: false });
      if (url === '/api/state') return res(state);
      if (url === '/api/tx') { sent.push(JSON.parse(o.body)); return res({ rev: rev + 1 }); }
      return res({});
    },
  });
  const toasts = [];
  TA.ui = { toast: (m) => toasts.push(m) };
  await TA.storage.main.load();
  await new Promise((r) => setTimeout(r, 5));
  return { sent: plain(sent), toasts, ls };
}
const put = (id, title) => ({ op: 'put', coll: 'notes', id, value: { id, title } });
const metaOp = (t) => ({ op: 'put', coll: 'meta', id: 'meta', value: { updatedAt: t } });

test('M10: tải lại ngay sau khi lưu, máy chủ đã nhận đủ: không báo mất, không cất, không gửi lại', async () => {
  const r = await reopen({ box: { baseRev: 10, ops: [put('n1', 'Bản mới'), metaOp('a')] }, rev: 12, state: { notes: [{ id: 'n1', title: 'Bản mới' }], meta: { updatedAt: 'a' } } });
  assert.deepEqual(r.toasts, []);
  assert.deepEqual(r.sent, []);
  assert.equal(r.ls.has('nhip-toeic:outbox-bo-qua'), false);
  assert.equal(r.ls.has('nhip-toeic:outbox'), false);
});

test('M10: máy chủ mới nhận phần đầu, không ai ghi xen: gửi nốt phần sau, không bỏ', async () => {
  const r = await reopen({ box: { baseRev: 10, ops: [put('n1', 'v1'), metaOp('a'), put('n1', 'v2'), metaOp('b')] }, rev: 12, state: { notes: [{ id: 'n1', title: 'v1' }], meta: { updatedAt: 'a' } } });
  assert.deepEqual(r.toasts, []);
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0].ops.map((o) => o.value.title || o.id), ['v2', 'meta']);
  assert.equal(r.sent[0].baseRev, 12);
});

test('M10: cửa sổ khác đã sửa mới hơn: giữ bản mới, báo đúng số mục, lời báo không có mã nội bộ', async () => {
  const r = await reopen({ box: { baseRev: 10, ops: [put('n1', 'cũ'), put('n2', 'đã có'), metaOp('a')] }, rev: 20, state: { notes: [{ id: 'n1', title: 'mới hơn' }, { id: 'n2', title: 'đã có' }], meta: { updatedAt: 'z' } } });
  assert.equal(r.toasts.length, 1);
  assert.match(r.toasts[0], /^Có 1 thay đổi/);
  assert.doesNotMatch(r.toasts[0], /outbox|nhip-toeic/);
  assert.deepEqual(r.sent, []);
  assert.ok(r.ls.has('nhip-toeic:outbox-bo-qua'));
});

// ---------- M11 ----------
const DICT = ['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictation-engine.js', 'js/domain/subtitles.js'];
const SRT = ['Could you send it to me by 3?', '30 p.m. is fine.', 'The meeting starts at four.', 'Bring your badge please.']
  .map((t, k) => `${k + 1}\n00:00:0${k * 2},000 --> 00:00:0${k * 2 + 1},800\n${t}\n`).join('\n');

test('M11: gộp câu bị cắt đôi, bỏ câu thừa; đổi tuỳ chọn vẫn giữ, bước không còn khớp thì bỏ qua', () => {
  const S = load(DICT).subtitles;
  const cues = S.load(new TextEncoder().encode(SRT), 'a.srt').cues;
  const base = S.analyze(cues, {});
  assert.equal(base.segments.length, 4);
  const fixes = [{ op: 'join', key: S.segKey(base.segments[0]) }, { op: 'drop', key: S.segKey(base.segments[3]) }];
  const a = S.analyze(cues, { fixes });
  assert.deepEqual(plain(a.segments.map((s) => s.text)), ['Could you send it to me by 3? 30 p.m. is fine.', 'The meeting starts at four.']);
  assert.deepEqual(plain(a.segments.map((s) => s.i)), [0, 1]);
  assert.deepEqual([a.segments[0].start, a.segments[0].end], [0, 3.8], 'câu gộp phủ từ đầu câu trước tới cuối câu sau');
  assert.equal(a.sets.reduce((n, s) => n + s.count, 0), 2);
  // Dịch mốc cả tệp: khoá theo cue và chữ nên vẫn áp được
  assert.equal(S.analyze(S.shift(cues, 1), { fixes }).segments.length, 2);
  assert.equal(S.analyze(cues, { fixes: [{ op: 'drop', key: 'không có' }] }).segments.length, 4);
  // Gộp câu cuối: không có câu sau thì giữ nguyên
  assert.equal(S.analyze(cues, { fixes: [{ op: 'join', key: S.segKey(base.segments[3]) }] }).segments.length, 4);
});

test('M11: trang tạo bài gộp, bỏ, hoàn tác; chữ đã sửa đi theo câu gộp và bài tạo ra đúng danh sách mới', () => {
  const TA = load([...CORE, 'js/core/registry.js', 'js/core/router.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/sessions.js', 'js/domain/dictations.js',
    'js/domain/dictation-engine.js', 'js/domain/subtitles.js', 'js/features/shared/views.js', 'js/features/dictation-new.js']);
  const N = TA.dictationNew;
  N.state().media = { kind: 'audio', name: 'a.wav', duration: 10 };
  N.setSubtitleText(SRT);
  const texts = () => plain(N.state().analysis.segments.map((s) => s.text));
  assert.equal(texts().length, 4);
  N.editText('30 p.m. is fine.', '30 p.m.?');
  assert.equal(N.joinNext(0), true);
  assert.equal(N.dropSentence(2), true);
  assert.equal(texts().length, 2);
  const [bai] = plain(N.plan());
  assert.deepEqual(bai.segments.map((s) => s.i), [0, 1]);
  assert.equal(bai.overrides[0].text, 'Could you send it to me by 3? 30 p.m.?');
  assert.equal(N.undoFix(), true);
  assert.equal(N.undoFix(), true);
  assert.equal(N.undoFix(), false);
  assert.equal(texts().length, 4);
  for (let k = 0; k < 6; k++) N.dropSentence(0);
  assert.equal(texts().length, 1, 'câu cuối cùng còn lại không bỏ được');
  N.setSubtitleText(SRT);
  assert.equal(texts().length, 4, 'nạp phụ đề khác thì bỏ các bước sửa cũ');
});

// ---------- M12 ----------
test('M12: từ gõ thừa tính như từ sai; gõ lặp cả câu không còn 100%', () => {
  const E = load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictation-engine.js']).dictation;
  const ratio = (text, typed, o) => E.compare(text, typed, o).score.ratio;
  const s = 'Send the report today.';
  assert.equal(ratio(s, 'send the report today'), 1);
  assert.equal(ratio(s, 'send the report today now'), 4 / 5);
  assert.equal(ratio(s, 'send the report today send the report today'), 0.5);
  assert.ok(ratio(s, `send the report today ${'very '.repeat(11)}`) < E.PARAMS.PASS);
  assert.equal(ratio('It is ready.', "it's ready"), 1, 'co rút không phải từ thừa');
  // Điền khuyết: chỉ gõ từ bị che, hoặc gõ luôn cả câu, đều đúng; gõ từ lạ thì trừ
  const full = 'The quarterly report shows that our regional sales increased by twelve percent';
  const blanks = E.maskForMode(full, 'cloze', 0.25, 3).blanks.map((k) => E.words(full)[k]).join(' ');
  const o = { mode: 'cloze', ratio: 0.25, seed: 3 };
  assert.equal(ratio(full, blanks, o), 1);
  assert.equal(ratio(full, full, o), 1);
  assert.ok(ratio(full, `${blanks} banana`, o) < 1);
});

// ---------- M13, M14 ----------
test('M13: lời báo mô hình nghe: chưa có, đang tải, đã có; lỗi thiếu mô hình không hiện chữ kỹ thuật', () => {
  const sw = load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js']).sw;
  assert.equal(sw.asrText(null), '');
  assert.equal(sw.asrText({ ready: true, total_mb: 484 }), '');
  assert.match(sw.asrText({ ready: false, downloading: false, total_mb: 484, done_mb: 0 }), /484 MB.*Internet/);
  assert.match(sw.asrText({ ready: false, downloading: true, total_mb: 484, done_mb: 120 }), /120\/484 MB/);
  const e = sw.analysisErrorInfo('ModelUnavailable: Chưa tải được mô hình nghe (khoảng 484 MB).');
  assert.match(e.message, /mô hình nhận dạng giọng nói.*mạng/);
  assert.doesNotMatch(e.message, /ModelUnavailable|kỹ thuật/);
});

test('M14: bộ máy trả 502 kèm lý do thì hiện đúng lý do đó, không báo "không trả lời"', async () => {
  let body = { detail: 'Không kết nối được tới YouTube. Kiểm tra Internet rồi thử lại' };
  const TA = load(['js/core/namespace.js', 'js/core/utils.js', 'js/core/sw.js'], {
    document: { querySelector: () => ({}) },
    fetch: async () => ({ ok: false, status: 502, text: async () => JSON.stringify(body) }),
  });
  await assert.rejects(TA.sw.api.post('/dictation/youtube-subtitles', {}), (e) => /Không kết nối được tới YouTube/.test(e.userMessage));
  body = { ok: false, error: 'bộ máy Nói & Viết không trả lời: ECONNREFUSED' };
  await assert.rejects(TA.sw.api.post('/dictation/youtube-subtitles', {}), (e) => /không trả lời/.test(e.userMessage) && !/ECONN/.test(e.userMessage));
});

// ---------- M16, M20 ----------
const EXAM = [...CORE, 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/sample-exam.js', 'js/domain/exam.js'];

test('M16: cùng một đề, menu Luyện theo Part và phòng thi nói cùng số phút', () => {
  const X = load(EXAM).exam;
  const q = (no) => ({ id: `q${no}`, no, choices: 4 });
  const full = { kind: 'mock', exam: {}, questions: Array.from({ length: 200 }, (_, i) => q(i + 1)) };
  const all = X.practiceTime(null, 0, full);
  assert.deepEqual([all.standard, all.listen], [75, 45], 'đề đủ 200 câu: 45 phút nghe, 75 phút đọc như đề thật');
  assert.equal(X.practiceTime(['5', '6', '7'], 0, full).standard, 75);
  // Đề 10 câu (6 nghe, 4 đọc), giờ đọc theo tỉ lệ như trang Tạo đề ghi vào đề
  const small = { kind: 'mock', exam: { timing: { reading: 3 } }, questions: [1, 7, 8, 32, 33, 71, 101, 102, 131, 147].map(q) };
  assert.equal(X.readingMinutes(small), 3);
  const t = X.practiceTime(null, 0, small);
  assert.deepEqual([t.standard, t.listen], [3, 3]);
  assert.equal(X.practiceTime(['5', '6', '7'], 0, small).standard, X.readingMinutes(small));
  // Đề tự ghi giờ (mini 35 phút): mọi chỗ theo giờ của đề
  const mini = { ...small, exam: { timing: { reading: 35 } } };
  assert.deepEqual([X.readingMinutes(mini), X.practiceTime(null, 0, mini).standard, X.practiceTime(['5', '6', '7'], 0, mini).standard], [35, 35, 35]);
  assert.ok(X.practiceTime(['5'], 0, mini).standard < 35, 'một Part vẫn tính riêng');
});

test('M20: đề mẫu đủ đáp án, lời giải, thi được ngay; bấm hai lần không thêm hai đề', () => {
  const TA = load(EXAM);
  const state = { exercises: [], sessions: [], vocab: [], notes: [] };
  const ex = TA.sampleExam.add(state);
  assert.equal(TA.sampleExam.add(state), ex);
  assert.equal(state.exercises.length, 1);
  assert.equal(ex.questions.length, TA.sampleExam.COUNT);
  assert.equal(new Set(ex.questions.map((x) => x.id)).size, ex.questions.length);
  for (const q of ex.questions) {
    assert.equal(q.options.length, 4, q.id);
    assert.match(q.answer, /^[A-D]$/, q.id);
    assert.ok(q.explain.length > 20, q.id);
    assert.ok(q.prompt || q.passage, q.id);
    if (q.passage) assert.ok(ex.passages.some((p) => p.id === q.passage), q.id);
  }
  assert.equal(TA.exam.examFirst(ex), true, 'hiện ở tab Đề thi');
  assert.deepEqual(plain(TA.exam.counts(ex, null).parts), { 5: 8, 6: 4, 7: 3 });
  assert.equal(TA.exam.readingMinutes(ex), 12);
  const run = TA.exam.begin(ex, { mode: 'that' });
  assert.equal(run.section, 'reading');
  // Câu lấy từ bài mẫu của dự án: chữ đề không được lệch
  const src = ['2026-09-25-vi-du-part5-gioi-tu-lien-tu', '2026-10-05-vi-du-doc-part6-7'].map((d) => read(`content/examples/${d}/session.json`)).join('\n');
  for (const q of ex.questions) for (const s of [q.prompt, ...q.options].filter(Boolean)) assert.ok(src.includes(JSON.stringify(s)), `${q.id}: ${s}`);
});

// ---------- M21, M22, M24 ----------
const UA = {
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0',
  other: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36',
};

test('M21: lời chỉ cài bộ máy theo máy đang dùng', () => {
  const hint = (ua) => load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js'], { navigator: { userAgent: ua } }).sw.engineInstallHint('Chưa cài bộ máy Nói & Viết (engine/.venv).');
  assert.match(hint(UA.win), /Cai-dat-Noi-Viet\.cmd/);
  assert.doesNotMatch(hint(UA.win), /\.command|macOS/);
  assert.match(hint(UA.mac), /Cai-dat-Noi-Viet\.command/);
  assert.doesNotMatch(hint(UA.mac), /\.cmd|Windows/);
  assert.match(hint(UA.other), /\.cmd \(Windows\) hoặc .*\.command \(macOS\)/);
});

test('M22: mic bị chặn: cửa sổ Nhịp không có thanh địa chỉ thì chỉ sang thẻ trình duyệt thường', () => {
  const rec = (mode) => load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js', 'js/features/sw-recorder.js'], {
    navigator: { userAgent: UA.win }, document: { addEventListener() {}, visibilityState: 'visible' }, performance: { now: () => 0 },
    location: { hash: '', protocol: 'http:', origin: 'http://127.0.0.1:5180' }, matchMedia: (q) => ({ matches: q === `(display-mode: ${mode})` }),
  }).swRecorder;
  const app = rec('standalone').micError({ name: 'NotAllowedError' }).message;
  assert.match(app, /cửa sổ này không có thanh địa chỉ/);
  assert.match(app, /Chrome hoặc Edge bình thường, vào http:\/\/127\.0\.0\.1:5180,/);
  const tab = rec('browser').micError({ name: 'NotAllowedError' }).message;
  assert.match(tab, /bên trái thanh địa chỉ/i);
  assert.doesNotMatch(tab, /cửa sổ này/);
});

test('M24: thời gian tự đọc khi máy không có giọng tiếng Anh: khoảng 150 từ/phút, có chặn dưới và trên', () => {
  const { sw } = load(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/sw.js']);
  assert.equal(sw.readAloneMs('Hello.'), 2500);
  assert.equal(sw.readAloneMs(Array(60).fill('word').join(' ')), 25000);
  assert.equal(sw.readAloneMs(Array(900).fill('word').join(' ')), 60000);
});
