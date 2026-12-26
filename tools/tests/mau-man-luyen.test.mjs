/**
 * Màu màn Luyện (ADR-005 §3.3, đổi ngày 2026-12-26): Luyện giữ bố cục phòng thi nhưng lấy màu của ứng dụng (nền kem, thanh xanh mòng két),
 * Thi thật giữ nền trắng và thanh xanh đậm. Quyết định giữ nguyên ở đây:
 *  - Khối `body:has(.exam[data-exam="luyen"])` trong css/tokens.css ghi đè cả nhóm --exam-*; Thi thật không có khối nào nên không đổi.
 *  - Tương phản tính từ chính css/tokens.css, cả sáng và tối (khối ghi đè được tính lại theo token của từng chế độ).
 *  - Mọi token màu --exam-* của :root phải có trong khối Luyện (thêm token mới mà quên thì màu cũ rò lại).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const TOKENS = read('css/tokens.css');
const EXAM_CSS = read('css/exam.css');

// ---------- đọc token ----------
/** Mọi thân khối có phần đầu đúng `header` (ghép lại), ghép theo ngoặc nhọn. */
function blocks(css, header) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = css.indexOf(header, from);
    if (at < 0) break;
    const open = css.indexOf('{', at);
    let depth = 0, i = open;
    for (; i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}') { depth -= 1; if (depth === 0) break; }
    }
    out.push(css.slice(open + 1, i));
    from = i;
  }
  return out;
}
function decls(body) {
  const m = {};
  const clean = body.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const d of clean.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) m[d[1]] = d[2].trim();
  return m;
}
const merge = (list) => Object.assign({}, ...list.map(decls));
const LIGHT = merge(blocks(TOKENS, '\n:root {'));
const DARK = { ...LIGHT, ...merge(blocks(TOKENS, ':root[data-theme="dark"] {')) };
const LUYEN_HEAD = 'body:has(.exam[data-exam="luyen"])';
const LUYEN = merge(blocks(TOKENS, `${LUYEN_HEAD} {`));

/** Token của một chế độ khi Luyện: khối Luyện đè lên :root, var() tính theo token của chính chế độ đó. */
function effective(mode, luyen) {
  const base = { ...mode };
  if (!luyen) return base;
  return { ...base, ...LUYEN };
}
function resolve(v, T, depth = 0) {
  if (depth > 12) throw new Error(`vòng var(): ${v}`);
  const m = /^var\((--[\w-]+)\)$/.exec(v.trim());
  if (!m) return v.trim();
  assert.ok(T[m[1]] != null, `thiếu token ${m[1]}`);
  return resolve(T[m[1]], T, depth + 1);
}

// ---------- tính tương phản ----------
function parse(c) {
  c = c.trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (m) {
    const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join('') : m[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+))?\s*\)$/.exec(c);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
  throw new Error(`không đọc được màu: ${c}`);
}
const over = (fg, bg, a = fg.a) => ({ r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 });
const lum = ({ r, g, b }) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

function palette(modeName, luyen) {
  const T = effective(modeName === 'sang' ? LIGHT : DARK, luyen);
  const get = (name) => parse(resolve(T[name], T));
  const bg = get('--exam-bg');
  return {
    get, bg,
    /** Màu đặc: màu trong suốt phủ lên nền (mặc định --exam-bg). */
    solid: (name, on = bg) => { const c = get(name); return over(c, on); },
  };
}

// ---------- 1. đủ token ----------
const EXAM_COLOR_TOKENS = Object.keys(decls(blocks(TOKENS, '\n:root {').find((b) => b.includes('--exam-bg')))).filter((k) => k.startsWith('--exam-') && !['--exam-fs', '--exam-bar-h'].includes(k));

test('MAU-LUYEN-1: khối Luyện ghi đè mọi token màu --exam-* của :root, và chỉ dùng token của ứng dụng', () => {
  assert.ok(EXAM_COLOR_TOKENS.length >= 18, `đọc được ${EXAM_COLOR_TOKENS.length} token --exam-*`);
  for (const t of EXAM_COLOR_TOKENS) assert.ok(LUYEN[t], `khối Luyện thiếu ${t}`);
  assert.ok(LUYEN['--exam-page'], 'thiếu --exam-page trong khối Luyện');
  for (const [k, v] of Object.entries(LUYEN)) {
    assert.match(v, /^var\(--[\w-]+\)$/, `${k} phải trỏ tới một token của ứng dụng, không viết cứng màu`);
    assert.doesNotMatch(v, /--exam-/, `${k} không trỏ vòng vào --exam-*`);
  }
});

test('MAU-LUYEN-2: Thi thật không có khối ghi đè riêng; --exam-page mặc định bằng --exam-bg (nền trắng như cũ)', () => {
  assert.equal(LIGHT['--exam-page'], 'var(--exam-bg)');
  assert.equal(blocks(TOKENS, LUYEN_HEAD + ' {').length, 1, 'đúng một khối Luyện');
  assert.doesNotMatch(TOKENS, /data-exam="that"/, 'Thi thật không có luật riêng');
  assert.equal(LIGHT['--exam-bg'], '#ffffff');
  assert.equal(LIGHT['--exam-bar'], '#1d3461');
});

// ---------- 2. tương phản, cả hai chế độ ----------
const PAIRS = [
  // [tên, chữ/viền, nền, tối thiểu, (độ mờ)]
  ['chữ trên nền trang', '--exam-ink', '--exam-page', 4.5],
  ['chữ phụ trên nền trang', '--exam-ink-2', '--exam-page', 4.5],
  ['chữ trên khung', '--exam-ink', '--exam-bg', 4.5],
  ['chữ phụ trên khung', '--exam-ink-2', '--exam-bg', 4.5],
  ['vòng radio, viền ô tô (so với khung)', '--exam-ink-2', '--exam-bg', 3],
  ['chữ trên thanh', '--exam-bar-ink', '--exam-bar', 4.5],
  ['chữ Finish test (nền bar-ink)', '--exam-bar', '--exam-bar-ink', 4.5],
  ['chữ trên nút Next', '--exam-bar-ink', '--exam-bar-btn', 4.5],
  ['viền nút trên thanh', '--exam-bar-btn-line', '--exam-bar', 3],
  ['chữ chỉ dẫn Listening (select trên khung)', '--exam-select', '--exam-bg', 4.5],
  ['vòng tiêu điểm trên nền trang', '--exam-select', '--exam-page', 3],
  ['vòng tiêu điểm trên thanh (bar-ink)', '--exam-bar-ink', '--exam-bar', 3],
  ['chữ trong ô tô đã chọn', '--exam-select-ink', '--exam-select', 4.5],
  ['dấu tích trên khung', '--exam-mark', '--exam-bg', 4.5],
  ['viền báo lỗi tệp nghe trên nền trang', '--exam-warn', '--exam-page', 3],
  ['chữ số đồng hồ sắp hết giờ', '--exam-warn-ink', '--exam-warn', 4.5],
];
for (const mode of ['sang', 'toi']) {
  test(`MAU-LUYEN-3 (${mode}): tương phản của Luyện đủ chuẩn WCAG, tính từ tokens.css`, () => {
    const P = palette(mode, true);
    const page = P.solid('--exam-page', P.bg);
    const at = (n) => (n === '--exam-page' ? page : P.solid(n));
    for (const [what, fg, bgName, min] of PAIRS) {
      const r = ratio(at(fg), at(bgName));
      assert.ok(r >= min, `${what}: ${fg} trên ${bgName} chỉ ${r.toFixed(2)}:1 (cần ${min})`);
    }
    // nền trong suốt phủ lên khung
    for (const soft of ['--exam-select-soft', '--exam-current', '--exam-playing-soft']) {
      const r = ratio(P.solid('--exam-ink'), P.solid(soft, P.bg));
      assert.ok(r >= 4.5, `chữ trên ${soft}: ${r.toFixed(2)}`);
    }
    const cur = P.solid('--exam-current', P.bg);
    assert.ok(ratio(P.solid('--exam-mark'), cur) >= 4.5, 'dấu tích trên hàng hiện tại');
    assert.ok(ratio(P.solid('--exam-playing'), P.solid('--exam-playing-soft', P.bg)) >= 4.5, 'vạch câu đang đọc');
    // Finish test khi rê chuột: color-mix(90% bar-ink, 10% select), chữ --exam-bar
    const ink = P.solid('--exam-bar-ink'), sel = P.solid('--exam-select');
    const mix = { r: ink.r * 0.9 + sel.r * 0.1, g: ink.g * 0.9 + sel.g * 0.1, b: ink.b * 0.9 + sel.b * 0.1 };
    assert.ok(ratio(P.solid('--exam-bar'), mix) >= 4.5, 'Finish test khi rê chuột');
    // Next khi rê chuột: brightness(1.15) lên nền nút, chữ bar-ink
    const btn = P.solid('--exam-bar-btn');
    const bright = { r: Math.min(255, btn.r * 1.15), g: Math.min(255, btn.g * 1.15), b: Math.min(255, btn.b * 1.15) };
    assert.ok(ratio(ink, bright) >= 4.5, 'Next khi rê chuột');
    // đáp án đã gạch loại: chữ ink mờ 0,65 trên khung (Luyện còn bấm chọn được nên không được miễn chuẩn)
    const struck = over(P.solid('--exam-ink'), P.bg, 0.65);
    assert.ok(ratio(struck, P.bg) >= 4.5, `đáp án đã gạch: ${ratio(struck, P.bg).toFixed(2)}`);
  });
}

test('MAU-LUYEN-4: Luyện thực sự nền kem và thanh mòng két của Nhịp (không còn xanh navy), cả hai chế độ', () => {
  for (const [mode, T] of [['sang', LIGHT], ['toi', DARK]]) {
    const L = effective(T, true);
    const res = (n) => resolve(L[n], L);
    assert.equal(res('--exam-page'), T['--bg'], `${mode}: nền trang = --bg`);
    assert.equal(res('--exam-bg'), resolve(T['--surface'], T));
    assert.equal(res('--exam-bar'), resolve(T['--accent-800'], T));
    assert.notEqual(res('--exam-bar'), '#1d3461');
    const that = effective(T, false);
    // màu nhấn (thanh, nút, màu chọn) phải đổi sang jade của Nhịp; khung/chữ trung tính có thể trùng Thi thật
    for (const t of ['--exam-bar', '--exam-bar-btn', '--exam-bar-btn-line', '--exam-select', '--exam-select-soft', '--exam-mark', '--exam-playing', '--exam-playing-soft']) {
      assert.notEqual(res(t), resolve(that[t], that), `${mode}: ${t} của Luyện phải khác Thi thật`);
    }
  }
});

// ---------- 3. CSS ----------
test('MAU-LUYEN-5: css/exam.css dùng --exam-page cho nền trang, đáp án gạch mờ 0,65, vòng tiêu điểm trên thanh đủ độ ưu tiên, đồng hồ sắp hết giờ có viền sáng', () => {
  assert.match(EXAM_CSS, /body:has\(\.exam\.is-running\) \{ background: var\(--exam-page\)/);
  assert.match(EXAM_CSS, /\n\.exam \{[^}]*background: var\(--exam-page\)/);
  assert.match(EXAM_CSS, /\.exam-split--solo \{[^}]*background: var\(--exam-bg\)/);
  assert.match(EXAM_CSS, /\.exam \.option\[data-struck\] \{ opacity: 0\.65; \}/);
  assert.match(EXAM_CSS, /\.exam-bubble\[data-struck\] \{ opacity: 0\.65;/);
  assert.doesNotMatch(EXAM_CSS, /\[data-struck\][^{]*\{[^}]*opacity: 0\.6;/);
  // vòng trên thanh phải mạnh hơn `.exam :is(...)` (0,3,0): thêm `.exam` đầu để thành (0,3,1)
  assert.match(EXAM_CSS, /\n\.exam \.exam-bar :is\(button, input\):focus-visible \{ outline-color: var\(--exam-bar-ink\); \}/);
  assert.match(EXAM_CSS, /\.exam\[data-exam="luyen"\] \.exam-clock\.is-warn b \{[^}]*box-shadow: 0 0 0 2px var\(--exam-bar-ink\)/);
});

// ---------- 4. data-exam đúng chế độ (vm, dựng phòng thật) ----------
class FakeAudio {
  constructor() { this.attrs = {}; this.paused = true; this.volume = 1; this.duration = 100; this.playbackRate = 1; this._t = 0; }
  addEventListener() {}
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src || ''; }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
  load() {}
  get currentTime() { return this._t; }
  set currentTime(v) { this._t = v; }
}
const CORE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js'];
const DOMAIN = ['js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/exam.js'];

function room(mode) {
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctxVm = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Blob: class {}, Audio: FakeAudio,
    localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
    document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {}, removeEventListener() {} },
  });
  for (const f of [...CORE, ...DOMAIN, 'js/features/shared/views.js', 'js/features/shared/audio-loop.js', 'js/features/exam.js']) {
    let src = read(f);
    if (f === 'js/features/exam.js') {
      const tail = src.lastIndexOf('})(window.TA);');
      src = `${src.slice(0, tail)}  TA.__exam = { attach(id) { ui = fresh(id); ui.attached = true; } };\n${src.slice(tail)}`;
    }
    vm.runInContext(src, ctxVm, { filename: f });
  }
  const T = window.TA;
  const q = (no, extra = {}) => ({ id: `q${no}`, no, part: T.toeic.partOfNo(no), choices: 4, answer: 'A', answerSource: 'tai-lieu', ...extra });
  const ex = { id: 'mau', title: 'Đề mẫu', kind: 'mock', scope: 'full', exam: { layout: 'cbt' }, questions: [q(101, { prompt: 'The report ___ ready.', options: ['is', 'are', 'be', 'been'] }), q(102, { prompt: 'Please ___.', options: ['sign', 'signs', 'signed', 'signing'] })] };
  const s = T.store.defaults();
  s.exercises.push(ex);
  T.store.get = () => s;
  T.store.update = (fn) => { fn(s); };
  ex.examRun = T.exam.begin(ex, { mode, now: Date.parse('2026-10-12T12:00:00.000Z') });
  ex.examRun = { ...ex.examRun, phase: 'reading', section: 'reading', idx: 0, part: '5' };
  T.__exam.attach(ex.id);
  const page = T.registry.pages().find((p) => p.id === 'exam');
  return String(page.render({ state: s, params: { id: ex.id }, query: {} }));
}

test('MAU-LUYEN-6: thẻ .exam mang data-exam đúng chế độ; class của thẻ không đổi (test khác khớp nguyên chuỗi)', () => {
  const luyen = room('luyen');
  const that = room('that');
  assert.match(luyen, /<div class="exam is-running" data-exam="luyen">/);
  assert.match(that, /<div class="exam is-running" data-exam="that">/);
});

// ---------- 8. màn Đáp án Part / Review: câu đúng, câu sai có nền và viền riêng ----------
const TINT = 12; // % màu nhấn pha vào nền khung (khớp color-mix trong css/exam.css)

test('MAU-LUYEN-8a: css/exam.css có luật riêng .option.is-correct / .is-wrong đứng SAU .exam .option, bằng token --exam-*', () => {
  const base = EXAM_CSS.indexOf('\n.exam .option { padding');
  const good = EXAM_CSS.indexOf('.exam .exam-answer__opts .option.is-correct {');
  const bad = EXAM_CSS.indexOf('.exam .exam-answer__opts .option.is-wrong {');
  assert.ok(base > 0 && good > base && bad > base, 'luật câu đúng/sai phải đứng sau .exam .option (cùng độ ưu tiên thì luật sau thắng)');
  const rule = (at) => EXAM_CSS.slice(at, EXAM_CSS.indexOf('}', at));
  assert.match(rule(good), /border-color:\s*var\(--exam-mark\)/);
  assert.match(rule(good), /background:[^;]*var\(--exam-mark\)[^;]*var\(--exam-bg\)/);
  assert.match(rule(bad), /border-color:\s*var\(--exam-warn\)/);
  assert.match(rule(bad), /background:[^;]*var\(--exam-warn\)[^;]*var\(--exam-bg\)/);
  // di chuột không được đè mất viền màu của câu đúng/sai (luật hover của .exam .option có độ ưu tiên 0,4,0)
  assert.doesNotMatch(rule(good) + rule(bad), /:hover/);
});

for (const mode of ['sang', 'toi']) for (const luyen of [true, false]) {
  test(`MAU-LUYEN-8b (${mode}, ${luyen ? 'Luyện' : 'Thi thật'}): chữ trên nền câu đúng/sai đủ 4,5:1 và viền đủ 3:1 so với khung`, () => {
    const P = palette(mode, luyen);
    const ink = P.solid('--exam-ink');
    const mixOn = (name) => { const c = P.solid(name); const a = TINT / 100; return over(c, P.bg, a); };
    for (const name of ['--exam-mark', '--exam-warn']) {
      const bg = mixOn(name);
      assert.ok(ratio(ink, bg) >= 4.5, `${name}: chữ ${ratio(ink, bg).toFixed(2)}:1 trên nền pha`);
      assert.ok(ratio(P.solid(name), P.bg) >= 3, `${name}: viền ${ratio(P.solid(name), P.bg).toFixed(2)}:1 so với khung`);
      assert.ok(ratio(bg, P.bg) > 1.03, `${name}: nền pha phải khác nền khung (nhìn thấy được)`);
    }
  });
}
