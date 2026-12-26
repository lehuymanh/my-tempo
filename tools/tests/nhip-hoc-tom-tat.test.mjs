/**
 * Bản đồ ngày học (Hôm nay 17 tuần, Tiến độ 26 tuần) có tóm tắt bên phải: Đã học, Chuỗi dài nhất, Học nhiều nhất.
 *  - TA.stats.rhythm: số liệu; TA.views.rhythm / TA.viz không tự tính gì thêm.
 *  - "Đã học" và "Học nhiều nhất" nằm trong đúng khung đang vẽ; "Chuỗi dài nhất" tính trên mọi ngày đã ghi,
 *    để không bao giờ nhỏ hơn "N ngày liên tục" ở đầu trang.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { open } from './khung-chung-trinh-duyet.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js',
  'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js',
  'js/domain/exam.js', 'js/features/shared/views.js'];

const window = { addEventListener() {}, TA_CONTENT: null };
const ctx = vm.createContext({
  window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, Blob: class {},
  localStorage: { getItem: () => null, setItem() {} }, location: { hash: '', protocol: 'file:', pathname: '/nhip/index.html' },
  document: { querySelector: () => null, querySelectorAll: () => [], body: null, addEventListener() {} },
});
for (const f of FILES) vm.runInContext(read(f), ctx, { filename: f });
const TA = window.TA;
const U = TA.util;
const TODAY = '2026-12-26'; // Thứ Bảy

/** Trạng thái chỉ có lượt ôn theo ngày: { 'YYYY-MM-DD': số lượt }. */
const withDays = (days) => {
  const s = TA.store.defaults();
  s.daily = Object.fromEntries(Object.entries(days).map(([d, rv]) => [d, { rv }]));
  return s;
};
const run = (from, n, rv = 1) => Object.fromEntries(Array.from({ length: n }, (_, i) => [U.addDays(from, i), rv]));
const text = (h) => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

test('Đã học và Học nhiều nhất chỉ đếm trong khung đang vẽ, không đếm ngày sau hôm nay', () => {
  const start17 = U.addDays(U.startOfWeek(TODAY), -16 * 7); // cột đầu của bản đồ 17 tuần
  const s = withDays({ [U.addDays(start17, -1)]: 99, [start17]: 5, '2026-12-08': 49, '2026-12-26': 3, '2026-12-27': 200 });
  const r = clone(TA.stats.rhythm(s, { weeks: 17, today: TODAY }));
  assert.equal(r.active, 3);
  assert.deepEqual(r.best, { date: '2026-12-08', n: 49 });
  // Khung 26 tuần rộng hơn nên thấy cả ngày 99 hoạt động
  assert.deepEqual(clone(TA.stats.rhythm(s, { weeks: 26, today: TODAY })).best, { date: U.addDays(start17, -1), n: 99 });
});

test('Chuỗi dài nhất tính trên mọi ngày đã ghi, có ngày đầu và ngày cuối; bằng nhau thì lấy chuỗi gần nhất', () => {
  const s = withDays({ ...run('2025-11-10', 40), ...run('2026-12-01', 6), ...run('2026-12-20', 6) });
  const r = clone(TA.stats.rhythm(s, { weeks: 17, today: TODAY }));
  assert.deepEqual(r.longest, { n: 40, from: '2025-11-10', to: '2025-12-19' }, 'qua cuối tháng, ngoài khung đang vẽ');
  const t = withDays({ ...run('2026-12-01', 6), ...run('2026-12-20', 6) });
  assert.deepEqual(clone(TA.stats.rhythm(t, { weeks: 17, today: TODAY })).longest, { n: 6, from: '2026-12-20', to: '2026-12-25' });
});

test('Chuỗi dài nhất không bao giờ nhỏ hơn "ngày liên tục" ở đầu trang, kể cả chuỗi dài hơn khung và có ngày Nói & Viết', () => {
  const s = withDays(run(U.addDays(TODAY, -200), 200)); // tới hôm qua, dài hơn 17 và 26 tuần
  const sw = [TODAY];
  assert.equal(TA.stats.streak(s, TODAY, sw), 201);
  for (const weeks of [17, 26]) assert.equal(TA.stats.rhythm(s, { weeks, today: TODAY, swDays: sw }).longest.n, 201);
  assert.equal(TA.stats.rhythm(s, { weeks: 17, today: TODAY }).longest.n, 200);
});

test('Chuỗi vắt qua hai năm và ngày nhuận không bị đứt', () => {
  const s = withDays({ ...run('2023-12-25', 70) }); // 25/12/2023 → 03/03/2024, có 29/02
  assert.deepEqual(clone(TA.stats.rhythm(s, { weeks: 17, today: '2024-03-05' })).longest, { n: 70, from: '2023-12-25', to: '2024-03-03' });
});

test('Ngày không có thật trong dữ liệu (2026-11-31, gõ nhầm hay tệp nhập sửa tay) không cắt chuỗi, không được đếm', () => {
  const s = withDays({ ...run('2026-11-30', 27), '2026-11-31': 500, '2026-13-01': 9 });
  const r = clone(TA.stats.rhythm(s, { weeks: 17, today: TODAY }));
  assert.equal(TA.stats.streak(s, TODAY), 27);
  assert.deepEqual(r.longest, { n: 27, from: '2026-11-30', to: '2026-12-26' });
  assert.equal(r.active, 27);
  assert.equal(r.best.n, 1);
});

test('Khung chưa có ngày nào học thì không hiện tóm tắt (không khoe số 0)', () => {
  const r = TA.stats.rhythm(withDays({}), { weeks: 17, today: TODAY });
  assert.deepEqual(clone(r), { weeks: 17, today: TODAY, active: 0, longest: null, best: null });
  assert.equal(String(TA.views.rhythm(r)), '');
  // Chỉ học từ lâu, ngoài khung: cũng không hiện
  assert.equal(String(TA.views.rhythm(TA.stats.rhythm(withDays({ '2025-01-02': 4 }), { weeks: 17, today: TODAY }))), '');
});

test('Chữ hiện ra: ba số có đơn vị, khung thời gian và ngày; khác năm thì ghi cả năm', () => {
  const s = withDays({ ...run('2026-12-01', 6), '2026-12-08': 49 });
  assert.equal(text(TA.views.rhythm(TA.stats.rhythm(s, { weeks: 17, today: TODAY }))),
    'Đã học 7 ngày trong 17 tuần Chuỗi dài nhất 6 ngày 01/12 – 06/12 Học nhiều nhất 49 hoạt động T3, 08/12');
  const old = withDays({ ...run('2025-12-30', 9), '2026-12-26': 1 });
  assert.match(text(TA.views.rhythm(TA.stats.rhythm(old, { weeks: 26, today: TODAY }))), /Chuỗi dài nhất 9 ngày 30\/12\/2025 – 07\/01\/2026/);
  const one = withDays({ '2026-12-26': 2 });
  assert.match(text(TA.views.rhythm(TA.stats.rhythm(one, { weeks: 17, today: TODAY }))), /Chuỗi dài nhất 1 ngày 26\/12 Học/, 'chuỗi một ngày chỉ ghi một ngày');
});

test('Hai trang dùng chung một khối, và tóm tắt đổi cùng lúc với bản đồ khi ngày Nói & Viết vừa tải về', () => {
  const dash = read('js/features/dashboard.js');
  const prog = read('js/features/progress.js');
  for (const [name, js] of [['dashboard', dash], ['progress', prog]]) {
    assert.match(js, /data-rhythm-sum/, name);
    // Vẽ bản đồ và điền tóm tắt nằm trong cùng một hàm vẽ lại
    assert.match(js, /TA\.viz\.heatmap\([\s\S]{0,400}?TA\.views\.rhythm\(TA\.stats\.rhythm\(|TA\.views\.rhythm\(TA\.stats\.rhythm\([\s\S]{0,400}?TA\.viz\.heatmap\(/, `${name}: vẽ lại cùng nhau`);
  }
  assert.doesNotMatch(prog, /days\.length\) drawHeat/, 'Tiến độ: danh sách ngày Nói & Viết về rỗng (vừa xoá hết) cũng phải vẽ lại');
  assert.match(dash, /data-hero-streak[\s\S]{0,900}redrawRhythm/, 'Hôm nay: tải xong ngày Nói & Viết thì vẽ lại cả bản đồ, không để chuỗi đầu trang lớn hơn chuỗi dài nhất');
});

test('Tên tháng cuối không bị cắt ở mép phải (điện thoại, 26 tuần: "Th12" từng còn "Th1")', () => {
  const w = {}; w.window = w;
  const c = vm.createContext({ window: w, document: { querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {} }), body: { appendChild() {} } }, getComputedStyle: () => ({ paddingLeft: '0', paddingRight: '0' }), setTimeout, clearTimeout, URL, location: { href: 'http://x/' }, console, ResizeObserver: class { observe() {} disconnect() {} } });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/charts.js']) vm.runInContext(read(f), c, { filename: f });
  for (const [W, weeks] of [[233, 26], [247, 26], [260, 26], [303, 26], [303, 17], [520, 26], [1100, 26], [1100, 17]]) {
    for (let i = 0; i < 366; i += 3) {
      const box = { clientWidth: W, innerHTML: '', addEventListener() {}, removeEventListener() {}, get firstElementChild() { return { setAttribute() {} }; } };
      const end = U.addDays('2026-01-01', i);
      w.TA.viz.heatmap(box, { counts: {}, weeks, end });
      const width = Number(/<svg [^>]*width="(\d+)"/.exec(box.innerHTML)[1]);
      assert.ok(width <= W, `W=${W}, ${weeks} tuần: bản đồ rộng ${width}, mất các tuần cuối`);
      const at = [...box.innerHTML.matchAll(/<text x="(\d+)" y="12" font-size="12"( text-anchor="end")?[^>]*>Th(\d+)</g)]
        .map((m) => { const rong = m[3].length > 1 ? 28 : 24; return { x: m[2] ? Number(m[1]) - rong : Number(m[1]), rong }; });
      at.forEach(({ x, rong }, k) => {
        assert.ok(x + rong <= width, `${end}, W=${W}, ${weeks} tuần: nhãn ở ${x} tràn khỏi ${width}`);
        if (k) assert.ok(x >= at[k - 1].x + at[k - 1].rong, `${end}, W=${W}, ${weeks} tuần: hai nhãn chồng nhau (${at[k - 1].x}, ${x})`);
      });
    }
  }
});

test('trình duyệt: rộng thì tóm tắt đứng bên phải bản đồ, hẹp thì xuống dưới; không tràn, số không gãy dòng', async (t) => {
  const b = await open();
  if (!b) { t.skip('không có Chromium'); return; }
  try {
    for (const [width, hash, side] of [[1366, '', 'phai'], [854, '', 'phai'], [390, '', 'duoi'], [320, '', 'duoi'], [1366, 'progress', 'phai'], [854, 'progress', 'duoi'], [320, 'progress', 'duoi']]) {
      const p = await b.page({ width, height: 800 });
      await p.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
      await p.waitForSelector('#app-main .page');
      await p.evaluate((h) => {
        const today = TA.util.todayISO();
        TA.store.update((s) => { TA.vocab.add(s, { word: 'agenda', meaning: 'chương trình họp', date: today }); for (let i = 0; i < 12; i++) s.daily[TA.util.addDays(today, -i)] = { rv: 1000 + i, ok: 900, sec: 60 }; });
        location.hash = `#/${h}`; TA.router.refresh();
      }, hash);
      await p.waitForSelector('.rhythm__sum .stat', { timeout: 8000 });
      await p.waitForSelector('.rhythm__map svg', { timeout: 8000 });
      const r = await p.evaluate(() => {
        const q = (x) => document.querySelector(x).getBoundingClientRect();
        const map = q('.rhythm__map svg'), sum = q('.rhythm__sum'), m = document.querySelector('.rhythm__map');
        const values = [...document.querySelectorAll('.rhythm__sum .stat__value')];
        return { mapRight: map.right, mapBottom: map.bottom, mapTop: map.top, sumLeft: sum.left, sumTop: sum.top, scroll: m.scrollWidth - m.clientWidth, cat: document.querySelector('.rhythm__map svg').getAttribute('width') - map.width,
          page: document.documentElement.scrollWidth - innerWidth, n: values.length, lines: values.map((v) => Math.round(v.getBoundingClientRect().height / parseFloat(getComputedStyle(v).lineHeight))) };
      });
      const where = `${width}px ${hash || 'hôm nay'}: ${JSON.stringify(r)}`;
      assert.equal(r.n, 3, where);
      if (side === 'phai') assert.ok(r.sumLeft >= r.mapRight && Math.abs(r.sumTop - r.mapTop) <= 2, where);
      else assert.ok(r.sumTop >= r.mapBottom, where);
      assert.ok(r.cat <= 0, `bản đồ bị cắt ${where}`);
      assert.ok(r.scroll <= 0 && r.page <= 0, `tràn ngang ${where}`);
      assert.deepEqual(r.lines, [1, 1, 1], `số gãy dòng ${where}`);
      await p.close();
    }
  } finally { await b.close(); }
});
