/**
 * Từ điển Hình ảnh: viền từ đang chọn và đường nối vuông góc (elbow connector) từ ô từ tới vùng hình.
 *   1. labelFrames: một viền ôm cả từ lẫn nghĩa; chỉ tách hai viền khi viền chung sẽ chạm từ khác; không viền nào chồng nhau hay đè từ khác;
 *   2. connectorOf: chỉ đoạn ngang/dọc, có khúc gập, bắt đầu ở viền từ, dừng ở mép vùng hình; không cắt chữ, nghĩa hay hình của từ khác;
 *      không có lối sạch thì không vẽ;
 *   3. trang sách: nét mảnh, đúng một lớp viền, đường nối có mũi tên ở phía hình.
 * Dữ liệu là trang giả tự đặt, không có chữ hay toạ độ của sách thật.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const plain = (x) => JSON.parse(JSON.stringify(x));
const BASE = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/vocab.js', 'js/domain/vocab-packs.js', 'js/domain/visual-dict.js',
  'js/features/shared/views.js', 'js/features/shared/dict-view.js', 'js/features/visual-dict.js'];
const W = 1000, H = 1000;

function catalog(words, crops = {}) {
  const full = words.map((w) => ({ word: w.id, key: w.id, ipa: '', pos: 'n', vi: `nghĩa ${w.id}`, collocation: '', example: '', exampleVi: '', note: '',
    stage: 1, unit: '001', unitTitle: 'Khu phố', page: 3, bookPage: 2, bbox: null, meaningBbox: null, cropId: '', ...w }));
  return {
    version: 1, source: 'fixture', totalPages: 1,
    stages: [{ stage: 1, title: 'Đô thị', subtitle: '', pageStart: 3, pageEnd: 3, localizedPages: 1, wordCount: full.length }],
    units: [{ stage: 1, code: '001', title: 'Khu phố', pageStart: 3, pageEnd: 3 }],
    pages: { 3: { page: 3, bookPage: 2, stage: 1, unit: '001', unitTitle: 'Khu phố', kind: 'content', sections: [], w: W, h: H,
      origSrc: 'tai-lieu/visual-toeic/pages/p003.webp', viSrc: 'tai-lieu/visual-toeic/vi/p003.webp', localized: true, wordIds: full.map((w) => w.id), cropIds: Object.keys(crops) } },
    crops: Object.fromEntries(Object.entries(crops).map(([id, box]) => [id, { id, page: 3, unit: '001', unitTitle: 'Khu phố', caption: '', src: `tai-lieu/visual-toeic/crops/${id}.webp`, box }])),
    words: full,
  };
}
function load(cat) {
  const window = { addEventListener() {}, TA_VISUAL_DICT: cat };
  const ctx = vm.createContext({ window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, localStorage: { getItem: () => null, setItem() {} } });
  for (const f of BASE) vm.runInContext(read(f), ctx, { filename: f });
  const TA = window.TA;
  TA.ui = TA.ui || { canSpeak: () => false, toast() {} };
  const V = TA.visualDict;
  const page = V.page(3);
  const by = (id) => page.words.find((w) => w.id === id);
  return {
    V, page, by,
    frames: (id) => plain(V.labelFrames(by(id), page)),
    link: (id) => plain(V.connectorOf(V.spotOf(by(id), 3), by(id), page)),
    render: (query) => String(TA.registry.pages().find((p) => p.id === 'visual-dict').render({ state: { notes: [], vocab: [] }, query })),
  };
}
const R = (b) => ({ x: b[0], y: b[1], w: b[2], h: b[3] });
const hit = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1e-6;
const segs = (pts) => pts.slice(1).map((p, i) => ({ x: Math.min(p.x, pts[i].x), y: Math.min(p.y, pts[i].y), w: Math.max(1e-5, Math.abs(p.x - pts[i].x)), h: Math.max(1e-5, Math.abs(p.y - pts[i].y)) }));

test('labelFrames: từ và nghĩa ngay dưới nằm trong MỘT viền; không có nghĩa thì viền ôm từ', () => {
  const t = load(catalog([
    { id: 'a', bbox: [0.1, 0.1, 0.2, 0.03], meaningBbox: [0.12, 0.128, 0.22, 0.02] },
    { id: 'b', bbox: [0.6, 0.6, 0.1, 0.03] },
  ]));
  const f = t.frames('a');
  assert.equal(f.length, 1);
  assert.ok(f[0].x <= 0.1 && f[0].y <= 0.1 && f[0].x + f[0].w >= 0.34 && f[0].y + f[0].h >= 0.148);
  assert.equal(t.frames('b').length, 1);
  assert.deepEqual(plain(t.V.labelFrames({ id: 'z', bbox: null }, t.page)), []);
});

test('labelFrames: viền chung chạm từ khác thì tách hai viền rời nhau, không viền nào đè từ khác', () => {
  // Bảng: cột từ, cột nghĩa ở xa; giữa hai cột là phiên âm của một từ khác
  const words = [
    { id: 'a', bbox: [0.1, 0.1, 0.2, 0.03], meaningBbox: [0.6, 0.1, 0.2, 0.03] },
    { id: 'b', bbox: [0.35, 0.1, 0.2, 0.03] },
    { id: 'c', bbox: [0.1, 0.132, 0.2, 0.03], meaningBbox: [0.1, 0.155, 0.2, 0.02] },   // sát ngay dưới a, nghĩa lấn vào ô từ
  ];
  const t = load(catalog(words));
  const f = t.frames('a');
  assert.equal(f.length, 2);
  assert.ok(!hit(f[0], f[1]));
  for (const id of ['a', 'b', 'c']) for (const r of t.frames(id)) {
    for (const o of words) if (o.id !== id) for (const b of [o.bbox, o.meaningBbox]) if (b) assert.ok(!hit(r, R(b)), `viền ${id} đè ${o.id}`);
  }
});

test('meaningRoom: ô nghĩa dài chỉ được nới tới sát từ, nghĩa bên cạnh cùng hàng; trang sách ghi giới hạn này cho bước căn cỡ chữ', () => {
  const t = load(catalog([
    { id: 'a', bbox: [0.4, 0.1, 0.1, 0.03], meaningBbox: [0.4, 0.13, 0.1, 0.02] },
    { id: 'b', bbox: [0.2, 0.12, 0.1, 0.03] },                                            // trái, cùng hàng
    { id: 'c', bbox: [0.6, 0.1, 0.1, 0.03], meaningBbox: [0.58, 0.13, 0.14, 0.02] },       // phải, nghĩa gần hơn từ
    { id: 'd', bbox: [0.35, 0.5, 0.3, 0.03] },                                             // khác hàng
  ]));
  const r = t.V.meaningRoom(t.by('a'), t.page);
  assert.ok(r.l >= 0.3 && r.l < 0.31 && r.r <= 0.58 && r.r > 0.57, JSON.stringify(r));
  assert.match(t.render({ page: '3' }), /class="vd-meaning"[^>]*data-room="0\.30\d+,0\.57\d+"/);
});

test('labelFrames: nghĩa sát ngay cạnh từ thì hai viền vẫn cách nhau, không dính mép', () => {
  const t = load(catalog([
    { id: 'a', bbox: [0.2, 0.3, 0.1, 0.02], meaningBbox: [0.303, 0.301, 0.1, 0.018] },
    { id: 'b', bbox: [0.2, 0.3215, 0.15, 0.02], meaningBbox: [0.5, 0.3215, 0.1, 0.02] },   // chạm viền chung nên phải tách
    { id: 'c', bbox: [0.36, 0.285, 0.1, 0.0155] },
  ]));
  const f = t.V.labelFrames(t.by('a'), t.page);
  if (f.length === 2) assert.ok(f[1].x - f[0].x - f[0].w >= 0.0015, JSON.stringify(f)); else assert.equal(f.length, 1);
  const g = load(catalog([
    { id: 'a', bbox: [0.2, 0.3, 0.1, 0.03], meaningBbox: [0.303, 0.302, 0.1, 0.012] },
    { id: 'd', bbox: [0.31, 0.317, 0.09, 0.012] },                                          // nằm lọt trong viền chung
  ]));
  const h = g.V.labelFrames(g.by('a'), g.page);
  assert.equal(h.length, 2);
  assert.ok(h[1].x - h[0].x - h[0].w >= 0.0015, JSON.stringify(h));
});

test('meaningRoom: nghĩa nằm cạnh từ (cùng hàng) không nới đè lên chính từ của nó, chừa chỗ cho hai viền rời nhau', () => {
  const t = load(catalog([
    { id: 'a', bbox: [0.2, 0.3, 0.1, 0.02], meaningBbox: [0.32, 0.301, 0.1, 0.015] },
    { id: 'b', bbox: [0.6, 0.5, 0.1, 0.02], meaningBbox: [0.45, 0.501, 0.1, 0.015] },
    { id: 'c', bbox: [0.2, 0.7, 0.1, 0.02], meaningBbox: [0.302, 0.701, 0.1, 0.015] },
  ]));
  const { W } = { W: 1000 };
  assert.ok(t.V.meaningRoom(t.by('a'), t.page).l >= 0.3 + 6 / W, 'từ ở bên trái');
  assert.ok(t.V.meaningRoom(t.by('b'), t.page).r <= 0.6 - 6 / W, 'từ ở bên phải');
  assert.equal(t.V.meaningRoom(t.by('c'), t.page).l, 0.302, 'ô nghĩa sẵn sát từ thì giữ nguyên mép, không thu ô');
});

test('meaningRoom: nghĩa ngay dưới nhãn nằm chung viền với nhãn, nên cũng không nới quá nhãn bên cạnh ở hàng trên', () => {
  const t = load(catalog([
    { id: 'a', bbox: [0.1, 0.1, 0.1, 0.02], meaningBbox: [0.12, 0.12, 0.1, 0.02] },
    { id: 'b', bbox: [0.4, 0.1, 0.1, 0.02], meaningBbox: [0.43, 0.12, 0.1, 0.02] },   // nhãn bắt đầu trước nghĩa (có số thứ tự)
  ]));
  assert.ok(t.V.meaningRoom(t.by('a'), t.page).r <= 0.398);
});

test('connectorOf: đường vuông góc từ viền từ tới mép vùng hình, có khúc gập, né chữ, nghĩa và hình của từ khác', () => {
  const words = [
    { id: 'a', bbox: [0.05, 0.1, 0.15, 0.03], meaningBbox: [0.05, 0.13, 0.15, 0.02], cropId: 'c1' },
    { id: 'b', bbox: [0.3, 0.05, 0.15, 0.2], meaningBbox: [0.3, 0.25, 0.15, 0.02] },    // chắn ngang giữa từ và hình
    { id: 'c', bbox: [0.05, 0.5, 0.15, 0.03], cropId: 'c2' },
  ];
  const crops = { c1: [0.6, 0.1, 0.3, 0.3], c2: [0.3, 0.6, 0.2, 0.2] };
  const t = load(catalog(words, crops));
  const c = t.link('a');
  assert.ok(c && c.points.length >= 3, 'có đường nối, ít nhất một khúc gập');
  for (const [i, p] of c.points.slice(1).entries()) assert.ok(Math.abs(p.x - c.points[i].x) < 1e-6 || Math.abs(p.y - c.points[i].y) < 1e-6, 'chỉ đoạn ngang hoặc dọc');
  const near = (p, r, d = 0.012) => p.x > r.x - d && p.x < r.x + r.w + d && p.y > r.y - d && p.y < r.y + r.h + d;
  assert.ok(near(c.points[0], t.frames('a')[0]), 'bắt đầu ở viền từ');
  const end = c.points[c.points.length - 1];
  assert.ok(near(end, R(crops.c1)) && !hit({ x: end.x, y: end.y, w: 1e-5, h: 1e-5 }, R(crops.c1)), 'dừng ở mép vùng hình, không vào trong');
  const block = [words[1].bbox, words[1].meaningBbox, words[2].bbox, crops.c2, crops.c1].map(R);
  for (const s of segs(c.points)) for (const b of block) assert.ok(!hit(s, b), 'không cắt chữ, nghĩa, hình');
});

test('connectorOf: hình thẳng hàng vẫn nối được bằng đường thẳng; không có lối sạch, không có hình, hoặc hình chứa ô từ thì không vẽ', () => {
  const straight = load(catalog([{ id: 'a', bbox: [0.1, 0.2, 0.15, 0.03], cropId: 'c1' }], { c1: [0.5, 0.1, 0.3, 0.25] })).link('a');
  assert.ok(straight && straight.points.length === 2, 'thẳng hàng: không bẻ góc vô cớ');
  const ring = [[0.05, 0.05, 0.4, 0.05], [0.05, 0.35, 0.4, 0.05], [0.05, 0.05, 0.04, 0.35], [0.41, 0.05, 0.04, 0.35]];   // bị chữ vây kín
  const words = [{ id: 'a', bbox: [0.2, 0.2, 0.1, 0.03], cropId: 'c1' }, ...ring.map((b, i) => ({ id: `r${i}`, bbox: b }))];
  assert.equal(load(catalog(words, { c1: [0.6, 0.6, 0.2, 0.2] })).link('a'), null, 'không có lối');
  assert.equal(load(catalog([{ id: 'a', bbox: [0.2, 0.2, 0.1, 0.03] }])).link('a'), null, 'không có hình');
  assert.equal(load(catalog([{ id: 'a', bbox: [0.2, 0.2, 0.1, 0.03], cropId: 'c1' }], { c1: [0.1, 0.1, 0.5, 0.5] })).link('a'), null, 'ô từ nằm trong hình');
});

test('connectorOf: đi qua hình (đang tối) của từ khác khi đường vòng quá xa, nhưng tránh nếu vòng gần; không bao giờ qua số in trên tranh', () => {
  const oxford = (id, bbox, focus, mark) => ({ id, no: id, bbox, focus: { x: focus[0], y: focus[1], w: focus[2], h: focus[3] }, marks: [{ x: mark[0], y: mark[1] }] });
  const crosses = (c, r) => segs(c.points).some((s) => hit(s, R(r)));
  const len = (c) => c.points.slice(1).reduce((n, p, i) => n + Math.abs(p.x - c.points[i].x) + Math.abs(p.y - c.points[i].y), 0);
  // Hình của b chắn gần hết trang giữa nhãn a và hình a: đi thẳng qua, né con số của b
  const wall = [0.3, 0.02, 0.2, 0.96];
  const far = load(catalog([oxford('a', [0.05, 0.5, 0.1, 0.03], [0.6, 0.45, 0.2, 0.13], [0.7, 0.5]), oxford('b', [0.05, 0.9, 0.1, 0.03], wall, [0.4, 0.515])])).link('a');
  assert.ok(far && crosses(far, wall) && len(far) < 0.75, 'đi qua thay vì vòng cả trang');
  assert.ok(!crosses(far, [0.387, 0.502, 0.026, 0.026]), 'không đi qua con số của từ khác');
  // Hai lối dài như nhau, một lối đi qua hình của b: chọn lối kia
  const low = [0.3, 0.42, 0.2, 0.2];
  const near = load(catalog([oxford('a', [0.05, 0.5, 0.1, 0.03], [0.6, 0.1, 0.2, 0.13], [0.7, 0.15]), oxford('b', [0.05, 0.9, 0.1, 0.03], low, [0.4, 0.45])])).link('a');
  assert.ok(near && !crosses(near, low), 'vòng gần thì né');
});

test('target (4800): cảnh có nhiều từ, đường nối đi thẳng tới đúng vật của từ kể cả khi vật nằm trong tranh; sai khuôn thì bỏ, về mép tranh', () => {
  const words = [
    { id: 'a', bbox: [0.05, 0.1, 0.12, 0.04], cropId: 'c1', target: { x: 0.5, y: 0.5, w: 0.08, h: 0.06 } },
    { id: 'b', bbox: [0.3, 0.42, 0.1, 0.04], cropId: 'c1', target: { x: 0.7, y: 0.6, w: 0.05, h: 0.05 } },   // nhãn in ngay trong tranh
    { id: 'c', bbox: [0.05, 0.9, 0.12, 0.04], cropId: 'c1', target: { x: 0.9, y: 0.5, w: 0.5, h: 0.1 } },     // ra ngoài trang
  ];
  const t = load(catalog(words, { c1: [0.25, 0.3, 0.6, 0.5] }));
  const end = (c) => c.points[c.points.length - 1];
  const touches = (p, r) => p.x > r.x - 0.01 && p.x < r.x + r.w + 0.01 && p.y > r.y - 0.01 && p.y < r.y + r.h + 0.01;
  for (const i of [0, 1]) {
    const c = t.link(words[i].id);
    assert.ok(c && touches(end(c), words[i].target), words[i].id);
    for (const s of segs(c.points)) for (const o of words) if (o.id !== words[i].id) assert.ok(!hit(s, R(o.bbox)), 'không cắt nhãn khác');
  }
  assert.deepEqual(plain(t.V.spotOf(t.by('a'), 3)).picture, { x: 0.25, y: 0.3, w: 0.6, h: 0.5 }, 'vẫn sáng cả cảnh, không cắt còn mỗi vật');
  assert.ok(touches(end(t.link('c')), R([0.25, 0.3, 0.6, 0.5])));
});

test('buildCatalog chép target của từ 4800 vào catalog, bỏ khung sai khuôn', async () => {
  const { buildCatalog } = await import('../lib/visual-dict-words.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-target-'));
  try {
    for (const d of ['data', 'pages']) fs.mkdirSync(path.join(dir, d));
    fs.writeFileSync(path.join(dir, 'pages', 'manifest.json'), JSON.stringify({ pages: [{ page: 3, width: 1000, height: 1000, file: 'p003.webp' }] }));
    fs.writeFileSync(path.join(dir, 'pages', 'p003.webp'), 'x');
    const w = (word, target) => ({ word, pos: 'n', vi: 'x', bbox: [0.1, 0.1, 0.1, 0.1], cropId: 'c1', target });
    fs.writeFileSync(path.join(dir, 'data', 'stage-01.json'), JSON.stringify({ stage: 1, title: 'T', subtitle: '', units: [], pages: [{ page: 3, bookPage: 2, unit: '001', unitTitle: 'U', kind: 'content', sections: [], patches: [],
      crops: [{ id: 'c1', bbox: [0.2, 0.2, 0.5, 0.5], caption: '' }], words: [w('a', { x: 0.3, y: 0.3, w: 0.1, h: 0.1 }), w('b', { x: 0.95, y: 0.3, w: 0.1, h: 0.1 })] }] }));
    const r = await buildCatalog(dir);
    const words = (r.catalog || r).words;
    assert.deepEqual(plain(words.find((x) => x.word === 'a').target), { x: 0.3, y: 0.3, w: 0.1, h: 0.1 });
    assert.equal(words.find((x) => x.word === 'b').target, undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Trang sách: từ đang chọn có đúng một lớp viền mảnh, ô bấm và ô nghĩa không tự vẽ viền; đường nối có mũi tên phía hình', () => {
  const t = load(catalog([{ id: 'a', bbox: [0.05, 0.1, 0.15, 0.03], meaningBbox: [0.05, 0.13, 0.15, 0.02], cropId: 'c1' }], { c1: [0.5, 0.4, 0.3, 0.3] }));
  const h = t.render({ page: '3', word: 'a' });
  assert.equal((h.match(/class="vd-frame"/g) || []).length, 1);
  assert.match(h, /<path class="vd-link__line" d="M[^"]+" marker-end="url\(#vd-link-arrow\)"/);
  assert.doesNotMatch(t.render({ page: '3' }), /vd-frame|vd-link/, 'chưa chọn từ thì không vẽ gì');
  const css = read('css/pages.css');
  const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.\\]/g, '\\$&')} \\{([^}]*)\\}`)) || [])[1] || '';
  assert.match(rule('.vd-frame'), /border: 1\.5px solid var\(--accent\)/);
  assert.match(rule('.vd-spot-box'), /border: 1\.5px solid/);
  assert.match(rule('.vd-hotspot.is-selected'), /border-color: transparent/);
  assert.doesNotMatch(rule('.vd-meaning.is-selected'), /box-shadow: inset|border/);
  assert.doesNotMatch(css, /vd-sel-pulse|0 0 0 5\.5px/);
  // fitMeanings đổi cỡ chữ rồi đo ngay: luật giảm chuyển động đặt transition cho mọi phần tử sẽ làm số đo bị cũ
  assert.match(css, /\.vd-meaning,\n\.vd-frame \{ transition-property: none; \}/);
});

test('Nghĩa gọn (viGon) chỉ dùng để viết lên trang; danh sách, thẻ học và chi tiết vẫn dùng nghĩa đầy đủ', async () => {
  const { buildCatalog } = await import('../lib/visual-dict-words.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vd-gon-'));
  try {
    for (const d of ['data', 'pages']) fs.mkdirSync(path.join(dir, d));
    fs.writeFileSync(path.join(dir, 'pages', 'manifest.json'), JSON.stringify({ pages: [{ page: 3, width: 1000, height: 1000, file: 'p003.webp' }] }));
    fs.writeFileSync(path.join(dir, 'pages', 'p003.webp'), 'x');
    const w = (word, viGon) => ({ word, pos: 'n', vi: 'tài liệu tham khảo; thư giới thiệu', viGon, bbox: [0.1, 0.1, 0.1, 0.1] });
    fs.writeFileSync(path.join(dir, 'data', 'stage-01.json'), JSON.stringify({ stage: 1, title: 'T', subtitle: '', units: [], pages: [{ page: 3, bookPage: 2, unit: '001', unitTitle: 'U', kind: 'content', sections: [], patches: [], crops: [],
      words: [w('a', ' tài liệu tham khảo '), w('b', ''), w('c', { x: 1 }), w('d', 'tài liệu tham khảo; thư giới thiệu')] }] }));
    const r = await buildCatalog(dir);
    const words = (r.catalog || r).words;
    assert.deepEqual(['a', 'b', 'c', 'd'].map((k) => words.find((x) => x.word === k).viGon), ['tài liệu tham khảo', undefined, undefined, undefined]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const t = load(catalog([{ id: 'a', vi: 'NGHIA DAY DU', viGon: 'NGHIA GON', bbox: [0.05, 0.1, 0.15, 0.03], meaningBbox: [0.05, 0.13, 0.15, 0.02] }], {}));
  const h = t.render({ page: '3', word: 'a' });
  const overlay = h.match(/<span\s+class="vd-meaning[^>]*>([^<]*)<\/span>/);
  assert.equal(overlay && overlay[1].trim(), 'NGHIA GON');
  assert.match(h, /vd-inspector__vi">NGHIA DAY DU/);
  assert.match(h, /vd-wordrow__vi">NGHIA DAY DU/);
});
