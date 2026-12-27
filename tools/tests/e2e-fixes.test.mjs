/**
 * Lỗi tìm được khi chạy thử đầu cuối trong trình duyệt thật (Chromium; Nhip.cmd và index.html) cho chép chính tả từ video,
 * từ điển, phòng thi và trang Tạo đề thi thử (docs/luu-tru/ke-hoach-v3.md mục 0.2, việc 1b). Mỗi test dưới đây tái hiện đúng một lỗi đã sửa:
 *   - Phòng thi, Luyện, phiếu trả lời: Next, Back, bấm số câu trong phần nghe không tua băng (js/features/exam.js withAudio, nay theo
 *     quy tắc chung TA.exam.navAudio cho cả ba kiểu băng: tools/tests/exam-nav-audio.test.mjs).
 *   - Chép chính tả: bấm X ở lượt ôn mở từ "Ôn ngay" (?on=1) khi chưa kiểm tra câu nào không thoát được (js/features/dictation.js).
 *   - Cài đặt ở 375 px cuộn ngang vì cột lưới 1fr co không nổi (css/pages.css).
 *   - Tên lớp dict-card, dict-note trùng giữa css/dict.css và css/dictation.css: thẻ từ điển và thẻ chép chính tả mang kiểu của nhau.
 *   - Chế độ tối: từ sai, chữ đã gõ trong kết quả chép chính tả thiếu tương phản (css/dictation.css).
 *   - Chế độ tối: nút "Finish test" của phòng thi khi rê chuột thiếu tương phản (css/exam.css).
 *   - Rê chuột: nút "Xoá" của chi tiết từ (tối, 4,48:1) và nút "Xoá buổi học" (sáng, 4,41:1) thiếu tương phản (css/tokens.css, --danger).
 *   - Chế độ máy chủ: lưới an toàn của js/core/remote.js báo nhầm "đổi ngoài store.update" khi thay đổi hợp lệ còn chờ gửi.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadAll, check, compile, PATHS } from '../lib/content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));

const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

// ---------- Phòng thi: Next, Back, bấm số câu (Luyện, phiếu trả lời) tua băng ----------
/** Phần tử <audio> giả đủ cho trình phát của phòng thi: nguồn, currentTime (ghi lại mọi lần đặt), play, pause, sự kiện. */
class FakeAudio {
  static all = [];
  constructor() {
    this.attrs = {}; this.on = {}; this._t = 0; this.paused = true; this.volume = 1; this.history = [];
    FakeAudio.all.push(this);
  }
  addEventListener(ev, fn) { (this.on[ev] ||= []).push(fn); }
  fire(ev) { for (const fn of this.on[ev] || []) fn(); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src || ''; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; this.history.push(v); }
}

/** Nạp core + domain + tệp tính năng vào vm có Audio giả; inject: đoạn chèn cuối tệp (lộ biến riêng của IIFE cho test). */
function load(extra, inject) {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, removeEventListener() {} },
    Audio: FakeAudio,
  });
  for (const f of [...CORE, ...DOMAIN, ...extra]) {
    let src = read(f);
    if (inject && inject[f]) {
      const tail = src.lastIndexOf('})(window.TA);');
      assert.ok(tail > 0, `${f} phải kết thúc bằng })(window.TA);`);
      src = `${src.slice(0, tail)}${inject[f]}\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctx, { filename: f });
  }
  return window.TA;
}

const EXAMPLES = compile(check(loadAll(PATHS.examples)));

test('Phòng thi, Luyện, phiếu trả lời, băng có mốc: Next, Back và bấm số câu tua băng tới mốc của màn mới (trước đây con trỏ nhảy rồi bị băng kéo về)', () => {
  FakeAudio.all.length = 0;
  const T = load(['js/features/shared/views.js', 'js/features/exam.js'], {
    'js/features/exam.js': '  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };',
  });
  const s = T.store.defaults();
  T.content.sync(s, clone(EXAMPLES));
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  const X = T.exam;
  const ex = s.exercises.find((e) => e.exam);
  assert.ok(X.isAnswerSheet(ex), 'đề mẫu là phiếu trả lời (đề in bên trái)');
  const plan = X.listeningPlan(ex);
  assert.equal(plan.kind, 'track');
  const starts = plan.cues.map((c) => c.start);
  assert.deepEqual(clone(starts), [0, 0.8, 1.4, 2, 2.9], 'mốc của băng mẫu: câu 1, 7, 8, 32 (cả đoạn 32–33), 71');

  // Vào phòng thi ở chế độ Luyện, mount trang (không cần DOM thật: root rỗng, ctx ghi lại các trình xử lý)
  ex.examRun = X.begin(ex, { mode: 'luyen', now: Date.now() });
  T.__exam.attach(ex.id);
  const handlers = {};
  let rerenders = 0;
  const ctx = {
    state: s, params: { id: ex.id }, query: {},
    on: (ev, sel, fn) => { handlers[`${ev} ${sel}`] = fn; }, cleanup() {}, rerender: () => { rerenders += 1; }, navigate() {}, setQuery() {},
  };
  const page = T.registry.pages().find((p) => p.id === 'exam');
  page.mount({ querySelector: () => null, querySelectorAll: () => [] }, ctx);
  const audio = FakeAudio.all[0];
  assert.ok(audio, 'trình phát tạo phần tử âm thanh khi vào phần nghe');
  assert.equal(audio.paused, false);

  // Băng chạy tới câu 7 (Part 2, mốc 0,8 s): màn hiện câu 7
  audio._t = 0.9;
  audio.fire('timeupdate');
  assert.equal(ex.examRun.phase, 'listening');
  const click = (cmd) => handlers['click [data-cmd]']({}, { dataset: { cmd } });
  const goto = (no) => handlers['click [data-goto]']({}, { dataset: { goto: String(X.items(ex).find((x) => x.no === no && x.section === 'listening').idx) } });
  const noNow = () => X.items(ex)[ex.examRun.idx].no;
  assert.equal(noNow(), 7);
  audio.history.length = 0;

  click('next');
  assert.equal(noNow(), 8, 'Next: sang câu 8');
  assert.deepEqual(clone(audio.history), [1.4], 'Next: băng tua tới mốc câu 8 (giây 1,4)');
  assert.equal(audio.currentTime, 1.4);
  // Sau khi tua, nhịp timeupdate kế (đúng mốc) giữ nguyên câu 8: con trỏ không bị băng kéo về câu 7
  audio.fire('timeupdate');
  assert.equal(noNow(), 8, 'timeupdate sau khi tua vẫn ở câu 8');
  click('prev');
  assert.equal(noNow(), 7, 'Back: về câu 7');
  assert.equal(audio.currentTime, 0.8, 'Back: băng về mốc câu 7');
  audio.fire('timeupdate');
  assert.equal(noNow(), 7, 'timeupdate sau khi tua vẫn ở câu 7');
  // Bấm số câu 71 trên phiếu: con trỏ sang câu 71 và băng tua tới mốc của câu đó (giây 2,9)
  goto(71);
  assert.equal(noNow(), 71, 'bấm số câu: con trỏ sang câu 71');
  assert.equal(audio.currentTime, 2.9, 'bấm số câu: băng tua tới mốc câu 71');
  audio._t = 2.95;
  audio.fire('timeupdate');
  assert.equal(noNow(), 71, 'timeupdate sau khi tua vẫn ở câu 71');

  // Thi thật: Next, bấm số câu chỉ chuyển con trỏ trên phiếu, không tua băng (băng chạy một lần)
  ex.examRun = X.begin(ex, { mode: 'that', now: Date.now() });
  T.__exam.attach(ex.id);
  Object.keys(handlers).forEach((k) => delete handlers[k]);
  page.mount({ querySelector: () => null, querySelectorAll: () => [] }, ctx);
  const a2 = audio;   // trình phát còn giữ phần tử âm thanh của lần mount trước (cùng bài)
  a2._t = 0.9;
  a2.fire('timeupdate');
  assert.equal(noNow(), 7);
  const before = a2.history.length;
  click('next');
  assert.equal(a2.history.length, before, 'Thi thật: Next không đặt lại currentTime');
  goto(71);
  assert.equal(a2.history.length, before, 'Thi thật: bấm số câu không đặt lại currentTime');
});

// ---------- Chép chính tả: thoát lượt ôn mở từ "Ôn ngay" (?on=1) ----------
const DICT_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dictation-engine.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
];

test('Chép chính tả: "Ôn ngay" (?on=1) rồi bấm X khi chưa kiểm tra câu nào thì về màn giới thiệu; trước đây `on` còn trong địa chỉ nên lượt ôn tự bắt đầu lại, X không có tác dụng', async () => {
  const window = { addEventListener() {}, TA_CONTENT: null };
  const vmctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, Float32Array,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: 'file:' },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] },
  });
  for (const f of DICT_FILES) vm.runInContext(read(f), vmctx, { filename: f });
  const T = window.TA;
  T.ui = { toast() {}, announce() {}, canSpeak: () => true, confirm: async () => true };
  T.speech = { canSpeak: () => true, say: async () => ({ ok: true }), stop() {} };
  const st = T.store.defaults();
  T.store.get = () => st;
  T.store.update = (fn) => fn(st);
  // Bài giọng máy (không cần tệp), hai câu: câu 1 đã chép dở cách đây 3 ngày (đến hạn ôn), câu 2 chưa chép
  const rec = T.dictations.add(st, { title: 'Bài đến hạn ôn', source: { kind: 'tts' }, media: { kind: 'tts', tts: true },
    segments: [{ text: 'The shipment was delayed by two days.' }, { text: 'Please send me the revised budget.' }] });
  T.dictations.setProgress(st, rec.id, 0, { score: 0.5, at: new Date(Date.now() - 3 * 86400000).toISOString(), wrong: ['delayed'] });
  assert.deepEqual(clone(T.dictations.dueSegments(st).map((x) => x.i)), [0], 'câu 1 đến hạn');

  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const handlers = [];
  const ctx = {
    params: { id: rec.id }, query: { on: '1' }, get state() { return st; }, q: null, rerenders: 0,
    on(ev, sel, fn) { handlers.push({ ev, sel, fn }); }, cleanup() {}, rerender() { ctx.rerenders += 1; }, navigate() {}, setQuery(o) { ctx.q = o; },
  };
  // Vẽ lần đầu: ?on=1 bắt đầu lượt ôn các câu đến hạn (màn chép, chế độ tập trung)
  const out = String(page.render(ctx));
  assert.match(out, /data-action="quit"/, 'đang ở màn chép');
  assert.equal(page.focus(ctx), true);
  page.mount({ querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} }, ctx);
  const quit = handlers.find((h) => h.ev === 'click' && h.sel === '[data-action="quit"]');
  assert.ok(quit, 'có xử lý nút thoát lượt');
  await quit.fn({ target: {}, preventDefault() {} }, {});
  assert.ok(ctx.q, 'thoát lượt đổi địa chỉ');
  assert.ok('on' in ctx.q && ctx.q.on == null, 'bỏ `on` khỏi địa chỉ (setQuery { i: null, on: null })');
  assert.ok('i' in ctx.q && ctx.q.i == null);
  // Địa chỉ mới không còn on=1: màn giới thiệu, không tự bắt đầu lại
  ctx.query = {};
  assert.match(String(page.render(ctx)), /data-start/, 'về màn giới thiệu');
  assert.doesNotMatch(String(page.render(ctx)), /data-typed/);
});

// ---------- CSS ----------
const css = (f) => read(`css/${f}.css`);

test('Cài đặt ở ≤ 860 px: cột lưới là minmax(0, 1fr) (1fr thường cuộn ngang ở 375 px vì dòng nowrap dài của mục Trợ lý AI)', () => {
  const pages = css('pages');
  const m = /@media \(max-width: 860px\) \{ \.settings-section \{([^}]*)\}/.exec(pages);
  assert.ok(m, 'có luật .settings-section trong @media (max-width: 860px)');
  assert.match(m[1], /grid-template-columns:\s*minmax\(0,\s*1fr\)/, 'một cột nhưng cỡ tối thiểu 0, không theo nội dung nowrap');
  assert.doesNotMatch(m[1], /grid-template-columns:\s*1fr\s*[;}]/);
});

test('CSS: css/dict.css và css/dictation.css không định nghĩa chung tên lớp dict-* (dict-card, dict-note từng trùng: thẻ từ điển mang đệm 24 px của thẻ chép chính tả, thẻ chép chính tả mang nền thẻ từ điển)', () => {
  const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
  const classes = (src) => new Set([...strip(src).matchAll(/\.(dict-[a-z0-9_-]+)/gi)].map((m) => m[1]));
  const used = (f) => new Set([...read(f).matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => /^dict-/.test(c)));
  const dictionary = classes(css('dict'));
  const dictation = classes(css('dictation'));
  assert.ok(dictionary.size >= 8 && dictation.size >= 30, 'đọc được cả hai tệp');
  assert.deepEqual([...dictionary].filter((c) => dictation.has(c)), [], 'tên lớp dict-* định nghĩa ở cả dict.css và dictation.css');
  // Mã của mỗi bên chỉ dùng lớp của bên mình
  const dictView = used('js/features/shared/dict-view.js');
  assert.ok(dictView.has('dict-entry'), 'thẻ từ điển dùng dict-entry');
  assert.deepEqual([...dictView].filter((c) => dictation.has(c)), [], 'dict-view.js dùng lớp của màn chép chính tả');
  const dictationJs = used('js/features/dictation.js');
  assert.ok(dictationJs.has('dict-card'), 'thẻ chép chính tả vẫn là .card dict-card');
  assert.deepEqual([...dictationJs].filter((c) => dictionary.has(c)), [], 'dictation.js dùng lớp của thẻ từ điển');
});

// Độ tương phản WCAG từ chính các token (css/tokens.css), tính theo đúng công thức của luật CSS
function tokens(theme) {
  const t = read('css/tokens.css');
  const blocks = (re) => [...t.matchAll(re)].map((m) => m[1]).join('\n');
  const light = blocks(/^:root \{([\s\S]*?)\n\}/gm);
  const dark = blocks(/^:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/gm);
  const out = {};
  for (const src of theme === 'dark' ? [light, dark] : [light]) for (const [, k, v] of src.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[k] = v.trim();
  return out;
}
function rgbOf(v, tk) {
  v = String(v).trim();
  let m = /^var\((--[\w-]+)\)$/.exec(v);
  if (m) return rgbOf(tk[m[1]], tk);
  m = /^#([0-9a-f]{6})$/i.exec(v);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: 1 };
  m = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/.exec(v);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
  throw new Error(`không đọc được màu: ${v}`);
}
const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
const mix = (a, pa, b) => ({ r: a.r * pa + b.r * (1 - pa), g: a.g * pa + b.g * (1 - pa), b: a.b * pa + b.b * (1 - pa), a: 1 });
const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };

test('Chế độ tối: từ sai và chữ đã gõ trong kết quả chép chính tả đạt 4,5:1 trên nền câu sai (hai lớp --danger-soft chồng nhau)', () => {
  const dict = css('dictation');
  const wrong = /:root\[data-theme="dark"\] \.dw--wrong \{ color: color-mix\(in srgb, var\(--danger\) (\d+)%, var\(--ink\)\); \}/.exec(dict);
  assert.ok(wrong, 'luật chế độ tối cho .dw--wrong (bộ chọn data-theme="dark")');
  assert.match(dict, /@media \(prefers-color-scheme: dark\) \{ :root:not\(\[data-theme="light"\]\) \.dw--wrong \{ color: color-mix\(in srgb, var\(--danger\) \d+%, var\(--ink\)\); \} \}/, 'và bộ chọn theo hệ thống');
  const typed = /\.dw__typed \{[^}]*color: var\((--ink-[\w]+)\)/.exec(dict);
  assert.ok(typed, '.dw__typed có màu từ token');
  // Nền của khối kết quả tính ở dưới là --surface (.card): không luật nào đặt nền khác cho thẻ chép chính tả
  for (const f of fs.readdirSync(path.join(ROOT, 'css'))) assert.doesNotMatch(read(`css/${f}`), /\.dict-card\s*\{[^}]*background/, `${f}: .dict-card không được đặt nền riêng`);
  for (const theme of ['light', 'dark']) {
    const tk = tokens(theme);
    const surface = rgbOf(tk['--surface'], tk);
    const soft = rgbOf(tk['--danger-soft'], tk);
    const card = over(soft, surface);                 // .feedback--bad trên .card
    const word = over(soft, card);                    // .dw--wrong trên khối đó
    const danger = rgbOf(tk['--danger'], tk), ink = rgbOf(tk['--ink'], tk);
    const wrongColor = theme === 'dark' ? mix(danger, Number(wrong[1]) / 100, ink) : danger;
    assert.ok(ratio(wrongColor, word) >= 4.5, `${theme}: từ sai ${ratio(wrongColor, word).toFixed(2)}:1`);
    assert.ok(ratio(rgbOf(tk[typed[1]], tk), word) >= 4.5, `${theme}: chữ đã gõ ${ratio(rgbOf(tk[typed[1]], tk), word).toFixed(2)}:1`);
  }
});

test('Phòng thi, chế độ tối: nút "Finish test" khi rê chuột vẫn đọc được (nền hover không trong suốt)', () => {
  const exam = css('exam');
  const hv = /\.exam-btn--finish:hover \{ background: color-mix\(in srgb, var\(--exam-bar-ink\) (\d+)%, var\(--exam-select\)\); \}/.exec(exam);
  assert.ok(hv, 'luật hover của nút Finish test pha token, không dùng --exam-select-soft (trong suốt ở chế độ tối)');
  assert.doesNotMatch(exam, /\.exam-btn--finish:hover \{ background: var\(--exam-select-soft\)/);
  // Next cũng là .exam-btn--nav (nền nhạt khi rê): quy tắc rê của Next phải đứng sau và đặt lại nền đậm cho chữ trắng
  const navHover = exam.indexOf('.exam-btn--nav:hover { background: var(--exam-select-soft)');
  const nextHover = exam.indexOf('.exam-btn--next:hover { background: var(--exam-bar-btn);');
  assert.ok(navHover > 0 && nextHover > navHover, 'nút Next giữ nền đậm khi rê chuột');
  for (const theme of ['light', 'dark']) {
    const tk = tokens(theme);
    const bg = mix(rgbOf(tk['--exam-bar-ink'], tk), Number(hv[1]) / 100, rgbOf(tk['--exam-select'], tk));
    const fg = rgbOf(tk['--exam-bar'], tk);   // .exam-btn--finish { color: var(--exam-bar) }
    assert.ok(ratio(fg, bg) >= 4.5, `${theme}: Finish test khi hover ${ratio(fg, bg).toFixed(2)}:1`);
  }
});

test('Rê chuột: nút "Xoá" (btn--danger, nằm ở chân panel) và nút ghost "Xoá buổi học" có chữ --danger đạt 4,5:1 trên nền hover, cả sáng lẫn tối', () => {
  const comp = css('components');
  // Luật đọc từ CSS thật: đổi luật hover hay nền chân panel thì test tính lại theo luật mới
  assert.match(comp, /\.btn--danger \{ --btn-fg: var\(--danger\); \}/, 'nút Xoá có chữ --danger');
  const dangerHover = /\.btn--danger:hover \{ background: var\((--[\w-]+)\);/.exec(comp);
  const ghostHover = /\.btn--ghost:hover \{ background: var\((--[\w-]+)\);/.exec(comp);
  const foot = /\.panel__foot \{[^}]*background: var\((--[\w-]+)\);/.exec(comp);
  assert.ok(dangerHover && ghostHover && foot, 'đọc được nền hover của btn--danger, btn--ghost và nền chân panel');
  // "Xoá buổi học": btn--ghost mà chữ ghim --danger bằng style nội tuyến nên rê chuột chữ không đổi sang --ink
  assert.match(read('js/features/session/page.js'), /class="btn btn--ghost btn--sm" data-action="delete-session" style="[^"]*color:var\(--danger\)"/);
  // Nút Xoá của chi tiết từ và bài tập nằm ở chân panel
  assert.equal((read('js/features/shared/forms.js').match(/class="btn btn--danger" data-delete>/g) || []).length, 2);
  const seen = {};
  for (const theme of ['light', 'dark']) {
    const tk = tokens(theme);
    const danger = rgbOf(tk['--danger'], tk);
    const xoa = over(rgbOf(tk[dangerHover[1]], tk), rgbOf(tk[foot[1]], tk));       // --danger-soft (trong suốt ở chế độ tối) trên chân panel
    const xoaBuoi = rgbOf(tk[ghostHover[1]], tk);                                  // --surface-3 (đặc)
    seen[theme] = [ratio(danger, xoa), ratio(danger, xoaBuoi)];
    assert.ok(seen[theme][0] >= 4.5, `${theme}: "Xoá" khi rê chuột ${seen[theme][0].toFixed(2)}:1`);
    assert.ok(seen[theme][1] >= 4.5, `${theme}: "Xoá buổi học" khi rê chuột ${seen[theme][1].toFixed(2)}:1`);
    // Các cặp cùng token không được tụt: chữ --danger trên mọi nền thường gặp, chữ --on-danger trên nền --danger đặc
    for (const bg of ['--bg', '--surface', '--surface-2']) assert.ok(ratio(danger, rgbOf(tk[bg], tk)) >= 4.5, `${theme}: --danger trên ${bg}`);
    assert.ok(ratio(danger, over(rgbOf(tk['--danger-soft'], tk), rgbOf(tk['--surface'], tk))) >= 4.5, `${theme}: --danger trên --danger-soft`);
    assert.ok(ratio(rgbOf(tk['--on-danger'], tk), danger) >= 4.5, `${theme}: --on-danger trên --danger`);
    assert.ok(ratio(rgbOf(tk['--on-danger'], tk), mix(danger, 0.88, { r: 0, g: 0, b: 0, a: 1 })) >= 4.5, `${theme}: --on-danger trên nút danger-solid khi rê chuột`);
  }
  // Hai khối chế độ tối của tokens.css (theo hệ thống và data-theme="dark") phải giống hệt nhau: sửa một khối quên khối kia thì người dùng
  // chọn "Theo hệ thống" thấy màu cũ
  const t = read('css/tokens.css');
  const parse = (s) => Object.fromEntries([...s.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const bySystem = parse(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n  \}\n\}/.exec(t)[1]);
  const byTheme = parse(/^:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/m.exec(t)[1]);
  assert.ok(Object.keys(byTheme).length > 30, 'đọc được khối tối');
  assert.deepEqual(bySystem, byTheme, 'khối prefers-color-scheme: dark lệch khối data-theme="dark"');
});

test('Vùng bấm ≥ 24 × 24 px (WCAG 2.2 AA, 2.5.8): nút dạng chữ, thanh tóm tắt của <details> và thanh trượt âm lượng có luật chung ở css/components.css; không luật nào thu nhỏ lại', () => {
  const comp = css('components');
  const px = (re) => { const m = re.exec(comp); return m ? Number(m[1]) : 0; };
  assert.ok(px(/\.link-btn \{ min-height: (\d+)px; \}/) >= 24, '.link-btn cao ít nhất 24 px');
  assert.ok(px(/^summary \{ min-height: (\d+)px; padding-block: \d+px; \}/m) >= 24, 'summary cao ít nhất 24 px');
  assert.ok(px(/input\[type="range"\] \{ height: (\d+)px; \}/) >= 24, 'thanh trượt cao ít nhất 24 px (chỉ có thanh Âm lượng của phòng thi, css/exam.css không phải sửa)');
  // Luật chung đứng trước css/exam.css trong index.html và không bị luật riêng nào đặt lại chiều cao nhỏ hơn
  const index = read('index.html');
  assert.ok(index.indexOf('css/components.css') < index.indexOf('css/exam.css'));
  for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter((x) => x.endsWith('.css'))) {
    const src = read(`css/${f}`).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of src.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      // Chỉ bộ chọn mà phần tử đích là chính nút, thanh tóm tắt hay thanh trượt (không tính ".link-btn svg": biểu tượng bên trong)
      const targets = m[1].split(',').map((x) => x.trim()).filter((x) => /(summary|\.link-btn|type="range"\]|\.exam-volume input)(:[\w-]+(\([^)]*\))?)*$/.test(x));
      if (!targets.length) continue;
      for (const d of m[2].matchAll(/(?:^|;)\s*(min-height|height|max-height)\s*:\s*(\d+(?:\.\d+)?)px/g)) {
        assert.ok(Number(d[2]) >= 24, `css/${f}: "${targets.join(', ')}" đặt ${d[1]} ${d[2]}px (< 24 px)`);
      }
    }
  }
});

// ---------- Chế độ máy chủ: lưới an toàn của js/core/remote.js ----------
const REMOTE_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js', 'js/domain/seed.js',
];

test('Lưới an toàn của remote.js: thay đổi hợp lệ còn chờ gửi (debounce 350 ms) không bị báo nhầm là "đổi ngoài store.update"; đổi thật ngoài update vẫn bị bắt và gửi bổ sung', async () => {
  // Đồng hồ giả: setTimeout chỉ chạy khi test gọi advance(ms)
  const timers = new Map();
  let clock = 0, seq = 0;
  const settle = () => new Promise((r) => setImmediate(r));
  async function advance(ms) {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      timers.delete(due[0]);
      clock = Math.max(clock, due[1].at);
      due[1].fn();
      await settle();
    }
    clock = end;
    await settle();
  }
  const posts = [], warns = [];
  const window = { addEventListener() {}, TA_CONTENT: null };
  const vmctx = vm.createContext({
    window, Intl, Date, Math, JSON, URL, URLSearchParams, Proxy, WeakMap, Blob: class {},
    console: { log() {}, info() {}, error() {}, warn: (...a) => warns.push(a.join(' ')) },
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '' },
    document: { querySelector: (sel) => (/nhip-server/.test(sel) ? {} : null), addEventListener() {}, removeEventListener() {} },
    setTimeout: (fn, ms = 0) => { const id = ++seq; timers.set(id, { at: clock + ms, fn }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    fetch: async (url, opts = {}) => {
      if (opts.method === 'POST') { posts.push({ url, body: JSON.parse(opts.body) }); return { ok: true, status: 200, json: async () => ({ rev: posts.length + 1 }) }; }
      return { ok: true, status: 200, headers: { get: (h) => (h === 'X-Rev' ? '1' : null) }, text: async () => JSON.stringify({ empty: true }) };
    },
  });
  for (const f of REMOTE_FILES) vm.runInContext(read(f), vmctx, { filename: f });
  const T = window.TA;
  assert.equal(T.remote.enabled, true, 'chế độ máy chủ bật khi trang có <meta name="nhip-server">');
  await T.store.init();
  const sent = () => posts.filter((p) => p.url === '/api/tx').flatMap((p) => p.body.ops);

  T.store.update((s) => { s.vocab.push({ id: 'w_test', word: 'budget', meaning: 'ngân sách' }); });
  await advance(400);                                         // hết debounce 350 ms: bản ghi mới được gửi
  assert.ok(sent().some((o) => o.op === 'put' && o.coll === 'vocab' && o.id === 'w_test'), 'bản ghi mới đã được gửi');
  await advance(3200);                                        // lượt quét đầu (sau 3 s) ghi dấu vân tay
  assert.equal(timers.size, 1, 'chỉ còn hẹn giờ của lượt quét kế');
  const nextPass = [...timers.values()][0].at;

  // Sửa hợp lệ (qua update) ngay trước lượt quét kế: bản ghi đã đổi nhưng chưa tới hạn gửi (debounce)
  await advance(nextPass - clock - 100);
  T.store.update((s) => { s.vocab.find((w) => w.id === 'w_test').meaning = 'ngân sách (sửa hợp lệ)'; });
  await advance(150);                                         // lượt quét chạy khi bản ghi còn chờ gửi
  assert.deepEqual(warns, [], 'đổi hợp lệ còn chờ gửi không bị báo là đổi ngoài update');
  await advance(1000);                                        // hết debounce: bản ghi được gửi
  assert.ok(sent().some((o) => o.op === 'put' && o.coll === 'vocab' && o.value.meaning === 'ngân sách (sửa hợp lệ)'), 'bản sửa hợp lệ đã được gửi');

  // Lỡ sửa trực tiếp ngoài update (không có gì chờ gửi): lưới an toàn vẫn bắt và gửi bổ sung
  T.store.get().vocab.find((w) => w.id === 'w_test').meaning = 'sửa ngoài update';
  const before = posts.length;
  await advance(62000);
  assert.equal(warns.length, 1, 'báo một bản ghi đổi ngoài update');
  assert.match(warns[0], /1 bản ghi đổi ngoài store\.update/);
  await advance(1000);
  assert.ok(posts.slice(before).flatMap((p) => p.body.ops || []).some((o) => o.op === 'put' && o.coll === 'vocab' && o.value.meaning === 'sửa ngoài update'), 'bản ghi đổi ngoài update được gửi bổ sung');
});
