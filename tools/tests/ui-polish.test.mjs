/**
 * Giao diện: các quy ước chung của lượt tinh chỉnh (css/tokens.css, css/components.css, css/pages.css, js/core/charts.js).
 * Chỉ đọc tệp trong dự án, không cần trình duyệt: màu và tỉ lệ tính từ chính các token, hình học biểu đồ tính trong vm.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = (f) => strip(read(`css/${f}.css`));

// ---------- Màu từ token ----------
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
const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (x, y) => { const a = lum(x), b = lum(y); return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05); };

test('Chữ ngữ nghĩa đạt 4,5:1 trên mọi bề mặt, kể cả chip nhuốm chồng lên bề mặt xám sâu nhất (--surface-3), ở cả hai chế độ', () => {
  const SURFACES = ['--bg', '--surface', '--surface-2', '--surface-3'];
  for (const theme of ['light', 'dark']) {
    const tk = tokens(theme);
    for (const s of SURFACES) {
      const bg = rgbOf(tk[s], tk);
      for (const fg of ['--ink-3', '--accent-text', '--danger', '--warn', '--info', '--good']) {
        const r = ratio(rgbOf(tk[fg], tk), bg);
        assert.ok(r >= 4.5, `${theme}: ${fg} trên ${s} ${r.toFixed(2)}:1`);
      }
      // chip nhuốm (nền *-soft trong suốt ở chế độ tối) nằm trên bề mặt đó
      for (const [fg, soft] of [['--accent-text', '--accent-soft'], ['--danger', '--danger-soft'], ['--warn', '--warn-soft'], ['--info', '--info-soft']]) {
        const r = ratio(rgbOf(tk[fg], tk), over(rgbOf(tk[soft], tk), bg));
        assert.ok(r >= 4.5, `${theme}: chip ${fg} (${soft}) trên ${s} ${r.toFixed(2)}:1`);
      }
    }
  }
});

test('Lịch nhiệt: bậc 1 thấy rõ so với nền thẻ (≥ 2:1) và bốn bậc đổi độ sáng một chiều, ở cả hai chế độ', () => {
  for (const theme of ['light', 'dark']) {
    const tk = tokens(theme);
    const steps = [1, 2, 3, 4].map((i) => rgbOf(tk[`--heat-${i}`], tk));
    const surface = rgbOf(tk['--surface'], tk);
    assert.ok(ratio(steps[0], surface) >= 2, `${theme}: bậc 1 chỉ ${ratio(steps[0], surface).toFixed(2)}:1 so với --surface`);
    const L = steps.map(lum);
    for (let i = 1; i < 4; i++) {
      // sáng → tối ở chế độ sáng, tối → sáng ở chế độ tối: nhiều hoạt động thì nổi hơn nền
      assert.ok(theme === 'light' ? L[i] < L[i - 1] : L[i] > L[i - 1], `${theme}: bậc ${i + 1} không ${theme === 'light' ? 'tối' : 'sáng'} hơn bậc ${i}`);
    }
    // ô trống (bậc 0) khác hẳn ô có hoạt động
    assert.ok(ratio(rgbOf(tk['--heat-0'], tk), steps[0]) >= 1.3, `${theme}: bậc 0 và bậc 1 quá giống nhau`);
  }
});

test('Màu chỉ khai ở css/tokens.css: các tệp css khác không viết cứng mã màu (#hex, rgb(), hsl(), %23 trong ảnh nhúng)', () => {
  for (const f of fs.readdirSync(path.join(ROOT, 'css')).filter((x) => x.endsWith('.css') && x !== 'tokens.css')) {
    const src = strip(read(`css/${f}`));
    assert.deepEqual(src.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|%23[0-9a-f]{3,8}/gi) || [], [], `css/${f} viết cứng màu`);
  }
  // Mũi tên ô chọn đổi theo chế độ: khai ở token, cả hai khối tối giống nhau (test khối tối ở e2e-fixes so toàn bộ)
  assert.match(css('components'), /select\.input \{[^}]*background-image: var\(--chevron\);/);
  assert.notEqual(tokens('light')['--chevron'], tokens('dark')['--chevron'], 'mũi tên ô chọn phải khác màu ở chế độ tối');
});

// ---------- Vùng bấm và quy ước chung ----------
const px = (src, re) => { const m = re.exec(src); return m ? Number(m[1]) : NaN; };

test('Vùng bấm ≥ 24 px: đường dẫn, liên kết chân trang, liên kết buổi ở Sổ từ vựng, ô tick, hàng bấm được của Lỗi sai', () => {
  const comp = css('components');
  const pages = css('pages');
  const base = css('base');
  assert.ok(px(pages, /\.crumbs a \{[^}]*min-height: (\d+)px/) >= 24, '.crumbs a');
  assert.ok(px(pages, /\.day-group__head a \{[^}]*min-height: (\d+)px/) >= 24, '.day-group__head a');
  assert.ok(px(pages, /button\.bar-row \{[^}]*min-height: (\d+)px/) >= 24, 'button.bar-row');
  assert.ok(px(comp, /\.check input \{[^}]*width: (\d+)px/) >= 24 && px(comp, /\.check input \{[^}]*height: (\d+)px/) >= 24, '.check input');
  assert.ok(px(comp, /\.check \{[^}]*min-height: (\d+)px/) >= 24, '.check');
  // Chữ 12 px cao 15 px: đệm 5 px mỗi phía đưa liên kết chân trang lên 25 px
  assert.match(base, /\.app-footer a \{[^}]*display: inline-block;[^}]*padding-block: 5px/);
  // Chip dạng nút không còn viền mặc định của trình duyệt, và không tràn khỏi thẻ
  assert.match(comp, /button\.chip \{[^}]*border: 0;/);
  assert.match(comp, /button\.chip \{[^}]*max-width: 100%;/);
});

test('Quy ước chung: nút cao bằng ô nhập (40 và 32 px), đường dẫn có khoảng cách dưới, nhóm phân đoạn ôm vừa chữ, trạng thái trống ở giữa khung', () => {
  const comp = css('components');
  assert.equal(px(comp, /\.btn \{[^}]*min-height: (\d+)px/), px(comp, /\.input \{[^}]*min-height: (\d+)px/), '.btn và .input cùng chiều cao');
  assert.equal(px(comp, /\.btn--sm \{[^}]*min-height: (\d+)px/), px(comp, /\.input--sm \{[^}]*min-height: (\d+)px/), '.btn--sm và .input--sm cùng chiều cao');
  assert.match(css('pages'), /\.crumbs \{[^}]*margin-bottom: var\(--sp-5\)/);
  assert.match(comp, /\.segmented \{[^}]*width: fit-content;[^}]*max-width: 100%/);
  assert.match(comp, /\.empty \{[^}]*align-items: center;[^}]*text-align: center/);
  // Thanh bước dùng chung cho Tạo đề thi thử và Tạo bài chép: không còn bản riêng trong exam.css, dictation.css
  assert.match(comp, /\.mock-step, \.dict-new__step button \{/);
  assert.doesNotMatch(css('exam'), /\.mock-step\b/);
  assert.doesNotMatch(css('dictation'), /\.dict-new__step\b|\.dict-new__num\b/);
});

test('Danh sách tệp (.resource): chỉ tên chính cắt bằng dấu …, dòng phụ (ghi chú, hướng dẫn) và tên liên kết trên điện thoại xuống dòng đủ chữ', () => {
  const pages = css('pages');
  assert.match(pages, /\.resource a, \.resource \.resource__name \{[^}]*white-space: nowrap/, 'tên chính vẫn một dòng');
  // Bản cũ: dòng phụ thừa kế nowrap nên "Không cần cài: mở thư mục Nhịp trong…" bị cắt giữa câu ở 375 px
  assert.match(pages, /\.resource__name > \.muted, \.resource__name > code \{[^}]*white-space: normal/);
  assert.match(pages, /@media \(max-width: 560px\) \{ \.resource a \{[^}]*white-space: normal/);
});

test('Bảng thành thẻ trên điện thoại: bảng có table--cards phải có ô chính td-main, nhãn data-label cho số liệu và ô nút td-act ở bài tập', () => {
  for (const f of ['js/features/practice.js', 'js/features/progress.js']) {
    const src = read(f);
    assert.match(src, /<table class="table table--cards">/, `${f}: bảng có table--cards`);
    assert.match(src, /<td class="td-main"/, `${f}: có ô chính td-main`);
    assert.match(src, /data-label="/, `${f}: có data-label`);
  }
  assert.match(read('js/features/practice.js'), /<td class="r td-act">/);
  const comp = css('components');
  assert.match(comp, /@media \(max-width: 1040px\) \{[^@]*\.table\.table--cards, \.table--cards tbody \{ display: block; \}/);
  assert.match(comp, /\.table--cards td\[data-empty\] \{ display: none; \}/);
});

// ---------- Biểu đồ: hình học trong vm ----------
function loadCharts() {
  const window = { addEventListener() {}, innerWidth: 1280, TA_CONTENT: null };
  const fakeSvg = () => ({ querySelector: () => ({ addEventListener() {}, setAttribute() {} }), getBoundingClientRect: () => ({ left: 0, top: 0 }) });
  const document = { createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), body: { appendChild() {} } };
  const ctx = vm.createContext({
    window, document, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {},
    localStorage: { getItem: () => null, setItem() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/charts.js']) vm.runInContext(read(f), ctx, { filename: f });
  const el = (width) => ({ clientWidth: width, innerHTML: '', __tipsBound: false, addEventListener() {}, removeEventListener() {}, get firstElementChild() { return fakeSvg(); } });
  return { viz: window.TA.viz, el };
}

test('Biểu đường: nhãn đường mục tiêu nằm trong vùng vẽ, không bao giờ bị cắt ở lề phải (bản cũ đặt ngoài lề 68 px, "Mục tiêu 750" dài hơn)', () => {
  const { viz, el } = loadCharts();
  for (const W of [280, 295, 520, 1000]) {
    const box = el(W);
    viz.line(box, { labels: ['16/09', '30/09'], series: [{ name: 'Tổng', color: 'var(--viz-1)', values: [485, 560] }], target: { value: 750, label: 'Mục tiêu 750' }, height: 220 });
    const m = /<text x="([\d.]+)" y="([\d.]+)" font-size="12" fill="var\(--ink-2\)">Mục tiêu 750<\/text>/.exec(box.innerHTML);
    assert.ok(m, `W=${W}: có nhãn mục tiêu`);
    const x = Number(m[1]);
    assert.ok(x >= 40, `W=${W}: nhãn bắt đầu trong vùng vẽ (x=${x})`);
    assert.ok(x + 'Mục tiêu 750'.length * 7.2 <= W, `W=${W}: nhãn vừa trong bề rộng (x=${x})`);
    assert.ok(Number(m[2]) >= 12, `W=${W}: nhãn không tràn lên trên`);
  }
  // Mục tiêu nằm ở mép trên của trục: nhãn xuống dưới đường thay vì tràn ra ngoài khung
  const box = el(500);
  viz.line(box, { labels: ['a', 'b'], series: [{ name: 'S', color: 'var(--viz-1)', values: [10, 20] }], target: { value: 20, label: 'Mục tiêu' }, yMax: 20, height: 220 });
  const m = /<text x="[\d.]+" y="([\d.]+)" font-size="12" fill="var\(--ink-2\)">Mục tiêu<\/text>/.exec(box.innerHTML);
  assert.ok(m && Number(m[1]) >= 12, 'nhãn ở mép trên vẫn trong khung');
});

test('Lịch nhiệt: ô lớn dần theo bề rộng tới 22 px, và cả 17 hay 26 tuần luôn nằm trong khung ở bề rộng điện thoại', () => {
  const { viz, el } = loadCharts();
  const geom = (W, weeks) => {
    const box = el(W);
    viz.heatmap(box, { counts: {}, weeks, end: '2026-10-03' });
    const svgW = Number(/<svg [^>]*width="(\d+)"/.exec(box.innerHTML)[1]);
    const cells = [...box.innerHTML.matchAll(/<rect x="[\d.]+" y="[\d.]+" width="(\d+)" height="\d+"/g)].map((m) => Number(m[1]));
    return { svgW, cell: Math.max(...cells) };
  };
  for (const [W, weeks] of [[295, 17], [295, 26], [303, 26], [343, 26], [520, 17], [1100, 17], [1100, 26]]) {
    const g = geom(W, weeks);
    assert.ok(g.svgW <= W, `W=${W}, ${weeks} tuần: lịch rộng ${g.svgW} px, vượt khung`);
    assert.ok(g.cell <= 22, `W=${W}: ô ${g.cell} px lớn hơn 22`);
  }
  assert.equal(geom(1100, 17).cell, 22, 'khung rộng thì ô đạt 22 px (bản cũ dừng ở 15)');
  assert.ok(geom(295, 17).cell >= 10, 'điện thoại vẫn đủ lớn để thấy');
});
