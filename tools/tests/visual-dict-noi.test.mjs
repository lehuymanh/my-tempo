/**
 * Từ điển Hình ảnh: viền từ đang chọn và đường nối cong mềm (Bézier) từ ô từ tới vùng hình.
 *   1. labelFrames: một viền ôm cả từ lẫn nghĩa; chỉ tách hai viền khi viền chung sẽ chạm từ khác; không viền nào chồng nhau hay đè từ khác;
 *   2. connectorOf: ra khỏi viền từ vuông góc với cạnh, dừng cách mép hình vài px, không cắt chữ, nghĩa, số hay hình đích; sát hình,
 *      cảnh đã in sẵn mũi tên hoặc không có lối sạch thì không vẽ;
 *   3. spotOf: cảnh 4800 nhiều vật (khung tranh dùng chung) là cảnh có mũi tên in sẵn: chỉ sáng ô chữ và vật, không vẽ đường;
 *   4. trang sách: nét mảnh, đúng một lớp viền, đường cong có đầu mũi tên chữ V, nhãn tên chỉ khi ô chữ ở trang khác.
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

test('labelFrames: nghĩa ngay dưới từ, viền chung chỉ lấn một góc sang từ dòng dưới thì cắt góc, vẫn một viền ôm trọn dòng nghĩa', () => {
  const words = [
    { id: 'a', bbox: [0.1, 0.1, 0.3, 0.02], meaningBbox: [0.25, 0.121, 0.14, 0.02] },
    { id: 'b', bbox: [0.1, 0.1395, 0.12, 0.02], meaningBbox: [0.25, 0.1605, 0.14, 0.02] },   // dòng dưới, lùi trái: nằm trong góc trống của viền chung
  ];
  const t = load(catalog(words));
  const f = t.frames('a');
  assert.equal(f.length, 1, 'không tách hai viền chồng khít');
  assert.ok(f[0].y <= 0.1 && f[0].y + f[0].h >= 0.139, 'ôm cả từ và nghĩa');
  assert.ok(!hit(f[0], R(words[1].bbox)), 'không đè từ dòng dưới');
});

test('connectorOf: đường cong mềm ở mọi thế đặt chữ và hình: không khúc quặt gắt, không dài quá 360 px', () => {
  let drawn = 0;
  for (let i = 0; i < 160; i++) {
    const x = 0.05 + ((i * 37) % 80) / 100, y = 0.05 + ((i * 53) % 80) / 100;
    const link = load(catalog([
      { id: 'a', no: '1', marks: [{ x: 0.45, y: 0.45 }], bbox: [x, y, 0.08, 0.02], focus: R([0.4, 0.4, 0.16, 0.12]) },
      { id: 'b', bbox: [0.05 + ((i * 29) % 80) / 100, 0.05 + ((i * 61) % 80) / 100, 0.1, 0.03] },
    ])).link('a');
    if (!link) continue;
    drawn += 1;
    const P = [link.from, link.c1, link.c2, link.to].map((q) => [q.x * W, q.y * H]);
    const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * P[0][k] + 3 * (1 - t) ** 2 * t * P[1][k] + 3 * (1 - t) * t * t * P[2][k] + t ** 3 * P[3][k]);
    const n = Math.max(12, Math.ceil(Math.hypot(P[3][0] - P[0][0], P[3][1] - P[0][1]) * 1.25 / 8));
    let h = null, prev = at(0), len = 0;
    for (let j = 1; j <= n; j++) {
      const q = at(j / n), v = [q[0] - prev[0], q[1] - prev[1]], l = Math.hypot(...v) || 1;
      len += l;
      if (h) assert.ok(Math.abs(h[0] * v[1] - h[1] * v[0]) / l <= 0.41, `thế ${i}: khúc quặt gắt`);
      h = [v[0] / l, v[1] / l]; prev = q;
    }
    assert.ok(len <= 361, `thế ${i}: dài ${Math.round(len)} px`);
  }
  assert.ok(drawn >= 40, `chỉ vẽ được ${drawn} đường`);
});

test('labelFrames (Oxford): ô nghĩa đặt sẵn rộng hơn chữ thì viền ôm đúng chữ, ô rộng của từ bên cạnh không làm tách viền', () => {
  const words = [
    { id: 'a', no: '4', vi: 'ngô', bbox: [0.5, 0.1, 0.06, 0.02], meaningBbox: [0.51, 0.121, 0.14, 0.02] },
    { id: 'b', no: '3', vi: 'đậu nành', bbox: [0.36, 0.1, 0.1, 0.02], meaningBbox: [0.37, 0.1215, 0.14, 0.02] },   // ô đặt sẵn lấn sang ô của a, chữ thì không
  ];
  const f = load(catalog(words)).frames('a');
  assert.equal(f.length, 1);
  assert.ok(f[0].x + f[0].w < 0.58, 'viền không kéo dài theo ô đặt sẵn');
  assert.ok(f[0].y + f[0].h >= 0.141, 'ôm trọn dòng nghĩa');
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

/** Điểm trên đường cong (px trang) và độ dài mẫu. */
const curve = (c, W_ = W, H_ = H, n = 240) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, a = (1 - t) ** 3, b = 3 * (1 - t) ** 2 * t, d = 3 * (1 - t) * t * t, e = t ** 3;
  return { x: a * c.from.x + b * c.c1.x + d * c.c2.x + e * c.to.x, y: a * c.from.y + b * c.c1.y + d * c.c2.y + e * c.to.y };
});
const hitsPoint = (pts, r) => pts.some((p) => p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h);

// Mục kiểu Oxford: nối từ với tranh bằng con số in trên tranh (marks) và vùng hình (focus)
const ox = (id, bbox, focus, mark = [focus[0] + focus[2] / 2, focus[1] + focus[3] / 2]) => ({ id, no: id, bbox, focus: { x: focus[0], y: focus[1], w: focus[2], h: focus[3] }, marks: [{ x: mark[0], y: mark[1] }] });

test('connectorOf: đường cong mềm từ viền từ, ra vuông góc cạnh viền, dừng cách mép hình vài px, né chữ, nghĩa và hình của từ khác', () => {
  const words = [
    { ...ox('a', [0.05, 0.1, 0.15, 0.03], [0.5, 0.1, 0.3, 0.3]), meaningBbox: [0.05, 0.13, 0.15, 0.02] },
    { id: 'b', bbox: [0.28, 0.02, 0.1, 0.1], meaningBbox: [0.28, 0.125, 0.1, 0.02] },    // chắn ngang giữa từ và hình
    ox('c', [0.05, 0.5, 0.15, 0.03], [0.3, 0.6, 0.2, 0.2]),
  ];
  const crops = { c1: [0.5, 0.1, 0.3, 0.3], c2: [0.3, 0.6, 0.2, 0.2] };
  const t = load(catalog(words));
  const c = t.link('a');
  assert.ok(c, 'có đường nối');
  const f = t.frames('a')[0];
  // điểm đầu nằm đúng trên một cạnh viền; tiếp tuyến đầu vuông góc cạnh đó
  const onEdge = (p, r) => [Math.abs(p.x - r.x), Math.abs(p.x - r.x - r.w), Math.abs(p.y - r.y), Math.abs(p.y - r.y - r.h)].some((d) => d < 1e-6);
  assert.ok(onEdge(c.from, f), 'bắt đầu ở viền từ');
  const dx = c.c1.x - c.from.x, dy = c.c1.y - c.from.y;
  assert.ok(Math.min(Math.abs(dx), Math.abs(dy)) < 1e-9, 'ra khỏi viền vuông góc với cạnh');
  // điểm cuối cách mép hình 5-7 px, hướng cuối đơn vị, trỏ vào hình
  const pic = R(crops.c1);
  const gap = Math.min(Math.abs(c.to.x - pic.x), Math.abs(c.to.x - pic.x - pic.w), Math.abs(c.to.y - pic.y), Math.abs(c.to.y - pic.y - pic.h)) * W;
  assert.ok(gap >= 5 && gap <= 7, `cách mép hình ${gap}px`);
  assert.ok(Math.abs(Math.hypot(c.dir.x, c.dir.y) - 1) < 1e-9);
  assert.ok((c.to.x - c.c2.x) * c.dir.x + (c.to.y - c.c2.y) * c.dir.y > 0, 'tiếp tuyến cuối cùng hướng với dir');
  const pts = curve(c);
  let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot((pts[i].x - pts[i - 1].x) * W, (pts[i].y - pts[i - 1].y) * H);
  assert.ok(len <= 361, `đường ngắn: ${len}px`);
  for (const b of [words[1].bbox, words[1].meaningBbox, words[2].bbox, crops.c2, crops.c1]) assert.ok(!hitsPoint(pts, R(b)), 'không cắt chữ, nghĩa, hình');
});

test('connectorOf: không vẽ khi từ sát hình (dưới 24px), không có hình, hình chứa ô từ, bị chữ vây kín, hoặc sách 4800 (không nối bằng số)', () => {
  const link = (words, crops) => load(catalog(words, crops)).link('a');
  assert.equal(link([ox('a', [0.1, 0.2, 0.15, 0.03], [0.26, 0.15, 0.3, 0.25])]), null, 'sát hình (10px) thì không cần đường');
  assert.ok(link([ox('a', [0.1, 0.2, 0.15, 0.03], [0.5, 0.1, 0.3, 0.25])]), 'cách xa thì có đường');
  const ring = [[0.05, 0.05, 0.4, 0.05], [0.05, 0.35, 0.4, 0.05], [0.05, 0.05, 0.04, 0.35], [0.41, 0.05, 0.04, 0.35]];   // bị chữ vây kín
  assert.equal(link([ox('a', [0.2, 0.2, 0.1, 0.03], [0.6, 0.6, 0.2, 0.2]), ...ring.map((b, i) => ({ id: `r${i}`, bbox: b }))]), null, 'không có lối');
  assert.equal(link([{ id: 'a', bbox: [0.2, 0.2, 0.1, 0.03] }]), null, 'không có hình');
  assert.equal(link([ox('a', [0.2, 0.2, 0.1, 0.03], [0.1, 0.1, 0.5, 0.5])]), null, 'ô từ nằm trong hình');
  assert.equal(link([{ id: 'a', bbox: [0.1, 0.2, 0.15, 0.03], cropId: 'c1' }], { c1: [0.5, 0.1, 0.3, 0.25] }), null, '4800: sách in sẵn mũi tên hoặc đặt tranh cạnh chữ');
});

test('connectorOf: chỉ vẽ đường ngắn và sạch: hình của từ khác chắn hết lối, hoặc hình ở xa thì không vẽ; né được trong tầm ngắn thì né', () => {
  const link = (list) => load(catalog(list)).link('a');
  const wall = [0.24, 0.02, 0.08, 0.96];
  assert.equal(link([ox('a', [0.05, 0.5, 0.1, 0.03], [0.4, 0.45, 0.2, 0.13]), ox('b', [0.05, 0.9, 0.1, 0.03], wall, [0.28, 0.1])]), null, 'phải băng qua hình khác: thôi');
  assert.ok(link([ox('a', [0.05, 0.5, 0.1, 0.03], [0.4, 0.45, 0.2, 0.13])]), 'không có gì chắn thì vẽ');
  assert.equal(link([ox('a', [0.05, 0.05, 0.1, 0.03], [0.6, 0.8, 0.2, 0.13])]), null, 'quá xa: ô chữ, hình và số cùng sáng là đủ');
  const low = [0.24, 0.5, 0.08, 0.2];
  const near = link([ox('a', [0.05, 0.5, 0.1, 0.03], [0.4, 0.4, 0.2, 0.2]), ox('b', [0.05, 0.9, 0.1, 0.03], low, [0.28, 0.6])]);
  assert.ok(near && !hitsPoint(curve(near), R(low)), 'né hình bên cạnh');
});

test('spotOf (4800): vật nhỏ hơn khung tranh thì sáng đúng vật, khung chỉ tối nhẹ; vật gần bằng tranh thì sáng cả tranh; không bao giờ vẽ thêm đường', () => {
  const scene = { x: 0.25, y: 0.3, w: 0.6, h: 0.5 };
  const words = [
    { id: 'a', bbox: [0.05, 0.1, 0.12, 0.04], cropId: 'c1', target: { x: 0.5, y: 0.5, w: 0.08, h: 0.06 } },
    { id: 'b', bbox: [0.3, 0.42, 0.1, 0.04], cropId: 'c1', target: { x: 0.7, y: 0.6, w: 0.05, h: 0.05 } },
    { id: 'c', bbox: [0.05, 0.7, 0.12, 0.04], cropId: 'c2', target: { x: 0.105, y: 0.605, w: 0.13, h: 0.13 } },   // vật ≈ cả tranh
    { id: 'd', bbox: [0.05, 0.9, 0.12, 0.04], cropId: 'c3', target: { x: 0.8, y: 0.88, w: 0.04, h: 0.04 } },     // tranh một từ, vật nhỏ
  ];
  const t = load(catalog(words, { c1: [scene.x, scene.y, scene.w, scene.h], c2: [0.1, 0.6, 0.14, 0.14], c3: [0.7, 0.85, 0.2, 0.12] }));
  const spot = (id) => plain(t.V.spotOf(t.by(id), 3));
  assert.deepEqual(spot('a').picture, scene, 'cả cảnh vẫn là vùng hình (tối nhẹ)');
  assert.deepEqual(spot('a').target, words[0].target, 'vật sáng hẳn');
  assert.equal(spot('c').target, undefined, 'vật gần bằng tranh: sáng cả tranh');
  assert.deepEqual(spot('d').target, words[3].target);
  for (const w of words) assert.equal(t.link(w.id), null, `${w.id}: không vẽ đường`);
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

test('Trang sách: từ đang chọn có đúng một lớp viền mảnh; đường cong có đầu mũi tên chữ V, vẽ dần được ở mọi cỡ màn; tranh 4800 không vẽ đường; nhãn tên chỉ khi ô chữ ở trang khác', () => {
  const t = load(catalog([{ ...ox('a', [0.05, 0.1, 0.15, 0.03], [0.4, 0.25, 0.3, 0.3]), meaningBbox: [0.05, 0.13, 0.15, 0.02] }]));
  const h = t.render({ page: '3', word: 'a' });
  assert.equal((h.match(/class="vd-frame"/g) || []).length, 1);
  assert.match(h, /<path class="vd-link__line" d="M[^"]+C[^"]+"><\/path>/, 'đường Bézier');
  assert.match(h, /<g class="vd-link__head">.*<path class="vd-link__line" d="M[^"]+L[^"]+L[^"]+"><\/path><\/g>/, 'đầu mũi tên chữ V');
  // nét vẽ dần nhờ nét mặt nạ (pathLength 1): dash đặt thẳng lên nét không co giãn thì trình duyệt tính sai độ dài, đường hiện ngay cả nét
  assert.match(h, /<g mask="url\(#vd-link-mask\)"><path class="vd-link__halo"/);
  assert.match(h, /<path class="vd-link__wipe" [^>]*pathLength="1"/);
  assert.doesNotMatch(h, /marker-end|vd-link-arrow/, 'không dùng đầu mũi tên đặc');
  assert.doesNotMatch(h, /vd-spot-box__tag/, 'ô chữ có trên trang thì không lặp tên trên khung hình');
  assert.match(h, /feGaussianBlur/, 'mép sáng mềm');
  assert.doesNotMatch(t.render({ page: '3' }), /vd-frame|vd-link/, 'chưa chọn từ thì không vẽ gì');
  // Cảnh nhiều vật: không đường, cảnh tối nhẹ (xám trung gian trong mặt nạ), vật có khung
  const sc = load(catalog([
    { id: 'a', bbox: [0.05, 0.1, 0.15, 0.03], cropId: 'c1', target: { x: 0.5, y: 0.5, w: 0.08, h: 0.06 } },
    { id: 'b', bbox: [0.05, 0.2, 0.15, 0.03], cropId: 'c1', target: { x: 0.7, y: 0.6, w: 0.05, h: 0.05 } },
  ], { c1: [0.4, 0.4, 0.5, 0.4] })).render({ page: '3', word: 'a' });
  assert.doesNotMatch(sc, /vd-link/);
  assert.match(sc, /fill="#545454"/);
  const css = read('css/pages.css');
  const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.\\]/g, '\\$&')} \\{([^}]*)\\}`)) || [])[1] || '';
  assert.match(rule('.vd-frame'), /border: 1\.5px solid var\(--accent\)/);
  assert.match(rule('.vd-spot-box'), /border: 1\.5px solid var\(--accent\)/, 'khung hình cùng màu nhấn với viền từ');
  assert.match(rule('.vd-hotspot.is-selected'), /border-color: transparent/);
  assert.doesNotMatch(rule('.vd-meaning.is-selected'), /box-shadow: inset|border/);
  assert.doesNotMatch(css, /vd-sel-pulse|0 0 0 5\.5px/);
  assert.match(css, /\.vd-meaning,\n\.vd-frame \{ transition-property: none; \}/);
  // chuyển động: vẽ dần ≤ 300ms, nhẹ chỉ mờ, tắt/giảm thì hiện ngay (hoạt hình chỉ nằm trong no-preference)
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{[^@]*\.vd-link__wipe \{ stroke-dasharray: 1; animation: vd-link-draw 260ms/);
  assert.match(css, /:root\[data-motion="subtle"\] :is\(\.vd-link__wipe, \.vd-link__head\) \{ animation: none/);
  assert.doesNotMatch(rule('.vd-link__halo, .vd-link__line'), /dash/);
  assert.match(css, /vd-mark-pop/);
});

test('Đổi từ trên cùng trang: vùng sáng cũ tắt dần, vùng mới sáng dần, trang không chớp; vẽ lại vẫn từ đó thì đứng yên', () => {
  const t = load(catalog([ox('a', [0.05, 0.1, 0.15, 0.03], [0.5, 0.4, 0.3, 0.3]), ox('b', [0.05, 0.2, 0.15, 0.03], [0.1, 0.6, 0.2, 0.2])]));
  const first = t.render({ page: '3', word: 'a' });
  assert.doesNotMatch(first, /is-switch|vd-spot__out|is-still/, 'lần đầu: lớp tối mờ vào');
  const second = t.render({ page: '3', word: 'b' });
  assert.match(second, /class="vd-spot is-switch"/);
  const out = second.slice(second.indexOf('class="vd-spot__out"'), second.indexOf('class="vd-spot__in"'));
  const holeOf = (h) => /class="vd-spot__in">[\s\S]*?(<rect[^>]*>)/.exec(h)[1];
  assert.ok(out.includes(holeOf(first)), 'chỗ vừa rời còn đó để tắt dần');
  const again = t.render({ page: '3', word: 'b' });
  assert.match(again, /class="vd-canvas[^"]* is-still/);
  assert.doesNotMatch(again, /is-switch|vd-spot__out/);
  const css = read('css/pages.css');
  assert.match(css, /\.vd-spot__out \{ opacity: 0; \}/, 'tắt hiệu ứng thì vùng cũ không còn sáng');
  assert.match(css, /:root\[data-motion="off"\] :is\([^)]*\.vd-spot\.is-switch \.vd-spot__in/);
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
