/**
 * Lưới giữ tiêu điểm (focus-keep.js) và bố cục chung trên trình duyệt thật (Tab cuối trang, không nhảy tiêu điểm khi bấm chuột).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { open, keepPage } from './khung-chung-trinh-duyet.mjs';

const b = await open();
const t = (name, fn) => test(name, { skip: b ? false : 'không có Chromium/Playwright', timeout: 30000 }, fn);
const active = (p) => p.evaluate(() => { const a = document.activeElement; return a.id || a.getAttribute('data-k') || a.tagName; });
const sleep = (p, ms) => p.waitForTimeout(ms);

t('giao-dien-9: Tab đi hết vòng, không bị kéo ngược vào khung đề', async () => {
  const p = await keepPage(b, '<a href="#x" id="exit">Thoát</a><button id="redo">Làm lại</button><div id="stage"><button data-k="begin">Bắt đầu</button></div>');
  await p.evaluate(() => { setInterval(() => { document.getElementById('stage').textContent = `giờ ${Date.now()}`; }, 150); });
  await p.focus('[data-k=begin]');
  await p.evaluate(() => { document.getElementById('stage').innerHTML = '<p>Đề</p>'; });   // nút Bắt đầu biến mất
  await sleep(p, 60);
  assert.equal(await active(p), 'stage', 'tiêu điểm rơi về khung đề');
  const seen = [];
  for (let i = 0; i < 6; i++) { await p.keyboard.press('Tab'); await sleep(p, 250); seen.push(await active(p)); }
  console.log('seen', seen.join(','));
  assert.ok(seen.slice(0, 3).includes('exit') && seen.slice(0, 4).includes('redo'), `Tab phải tới Thoát rồi Làm lại ngay, thấy: ${seen.join(', ')}`);
  await p.close();
});

t('ca cũ: nút bàn phím vừa bấm bị vẽ lại thì tiêu điểm về đúng nút đó', async () => {
  const p = await keepPage(b, '<div id="box"><button data-k="a">A</button><button data-k="b">B</button></div>');
  await p.focus('[data-k=b]');
  await p.keyboard.press('Enter');
  await p.evaluate(() => { document.getElementById('box').innerHTML = '<button data-k="a">A</button><button data-k="b">B</button>'; });
  await sleep(p, 60);
  assert.equal(await active(p), 'b');
  await p.close();
});

t('ca cũ: nút bị xoá hẳn thì tiêu điểm về khung gần nhất, rồi Tab đi tiếp từ đó', async () => {
  const p = await keepPage(b, '<div id="box"><button data-k="a">A</button></div><button data-k="z">Z</button>');
  await p.focus('[data-k=a]');
  await p.evaluate(() => { document.getElementById('box').innerHTML = '<p>xong</p>'; });
  await sleep(p, 60);
  assert.equal(await active(p), 'box');
  await p.keyboard.press('Tab');
  assert.equal(await active(p), 'z');
  await p.close();
});

t('ca cũ: nút bị khoá rồi mở lại thì lấy lại tiêu điểm', async () => {
  const p = await keepPage(b, '<button data-k="go">Go</button><button data-k="other">O</button>');
  await p.focus('[data-k=go]');
  await p.evaluate(() => { document.querySelector('[data-k=go]').disabled = true; });
  await sleep(p, 60);
  await p.evaluate(() => { document.querySelector('[data-k=go]').disabled = false; });
  await sleep(p, 60);
  assert.equal(await active(p), 'go');
  await p.close();
});

t('danh-moc-6: bấm chuột vào Xoá, nút mất đi, thì tiêu điểm không nhảy sang nút Xoá kế tiếp', async () => {
  const p = await keepPage(b, '<div id="segs"><button data-seg-del="loai:0">Xoá 1</button><button data-seg-del="loai:0">Xoá 2</button></div>');
  await p.evaluate(() => {
    window.pressed = 0;
    document.getElementById('segs').addEventListener('click', (e) => { window.pressed += 1; e.target.remove(); });
  });
  await p.click('#segs button');                       // chuột: Chromium cho nút nhận tiêu điểm
  await sleep(p, 60);
  assert.equal(await p.evaluate(() => window.pressed), 1);
  assert.notEqual(await active(p), 'BUTTON', 'tiêu điểm không được nằm trên nút Xoá còn lại');
  await p.keyboard.press('Space');
  assert.equal(await p.evaluate(() => window.pressed), 1, 'Space không bấm nút Xoá kế tiếp');
  await p.close();
});

t('danh-moc-6 (đối chứng): bàn phím Enter vào Xoá thì tiêu điểm vẫn được giữ ở nút cùng khoá', async () => {
  const p = await keepPage(b, '<div id="segs"><button data-seg-del="loai:0">Xoá 1</button><button data-seg-del="loai:0">Xoá 2</button></div>');
  await p.evaluate(() => { document.getElementById('segs').addEventListener('click', (e) => e.target.remove()); });
  await p.focus('#segs button');
  await p.keyboard.press('Enter');
  await sleep(p, 60);
  assert.equal(await active(p), 'BUTTON');
  await p.close();
});

test.after(async () => { if (b) await b.close(); });

// ---------------------------------------------------------------------------
// giao-dien-1: hiệu ứng vào trang không để lại transform (position: fixed bên trong neo theo viewport)
// ---------------------------------------------------------------------------
import { read } from './khung-chung-trinh-duyet.mjs';
const baseCss = () => `${read('css/tokens.css')}\n${read('css/base.css')}`;

for (const cls of ['page', 'motion-in']) {
  t(`giao-dien-1: .${cls} xong hiệu ứng vẫn để phần tử fixed neo theo cửa sổ`, async () => {
    const p = await b.page({ width: 900, height: 600 });
    await p.setContent(`<style>${baseCss()}</style><body><div class="${cls}"><div style="height:3000px">dài</div><div id="bar" style="position:fixed;bottom:0;left:0;right:0;height:40px">thanh</div></div></body>`);
    await p.waitForTimeout(700);                                // hiệu ứng ≤ 300 ms
    const top = await p.evaluate(() => document.getElementById('bar').getBoundingClientRect().top);
    assert.equal(Math.round(top), 560, 'thanh fixed phải dính đáy cửa sổ (600 - 40), không nằm cuối trang 3000 px');
    await p.close();
  });
}

t('giao-dien-1: hiệu ứng vào trang vẫn chạy (bắt đầu mờ, dịch 4 px)', async () => {
  const p = await b.page({ width: 900, height: 600 });
  await p.setContent(`<style>${baseCss()}</style><body><div class="page" id="pg">x</div></body>`);
  const at0 = await p.evaluate(() => { const c = getComputedStyle(document.getElementById('pg')); return { name: c.animationName, op: c.opacity }; });
  assert.equal(at0.name, 'page-in');
  assert.ok(Number(at0.op) < 1, 'trang bắt đầu mờ');
  await p.close();
});

// ---------------------------------------------------------------------------
// giao-dien-8: scroll-padding-bottom = chiều cao thanh điều hướng dưới, chỉ khi thanh đó đang hiện
// ---------------------------------------------------------------------------
const tabPage = async (width, focusMode = false) => {
  const p = await b.page({ width, height: 700 });
  const links = ['Hôm nay', 'Ôn', 'Nói', 'Học', 'Thêm'].map((x) => `<a class="tab-link" href="#"><svg viewBox="0 0 10 10"></svg><span>${x}</span></a>`).join('');
  const rows = Array.from({ length: 30 }, (_, i) => `<div style="height:90px"><button id="r${i}" class="btn">Làm bài ${i}</button></div>`).join('');
  await p.setContent(`<style>${baseCss()}</style><body class="${focusMode ? 'is-focus' : ''}"><header class="app-header"></header><main class="app-main">${rows}</main><nav class="tabbar" id="tabbar"><div class="tabbar__inner">${links}</div></nav></body>`);
  return p;
};
const padBottom = (p) => p.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0);
const tabbarH = (p) => p.evaluate(() => document.getElementById('tabbar').getBoundingClientRect().height);

t('giao-dien-8: ≤ 860 px, tab bar hiện: chừa đủ chỗ dưới cho tab bar', async () => {
  const p = await tabPage(854);
  const h = await tabbarH(p);
  assert.ok(h > 40);
  assert.ok(await padBottom(p) >= h, `scroll-padding-bottom ${await padBottom(p)} < ${h}`);
  // Tab tới nút ở xa: nút đang chọn không nằm dưới tab bar
  for (let i = 0; i < 12; i++) await p.keyboard.press('Tab');
  await p.waitForTimeout(400);
  const r = await p.evaluate(() => { const a = document.activeElement.getBoundingClientRect(); return { bottom: a.bottom, tab: document.getElementById('tabbar').getBoundingClientRect().top, id: document.activeElement.id }; });
  assert.ok(r.bottom <= r.tab, `${r.id}: đáy ${r.bottom} nằm dưới đỉnh tab bar ${r.tab}`);
  await p.close();
});

t('giao-dien-8: rộng hơn 860 px (không có tab bar) thì không chừa', async () => {
  const p = await tabPage(1200);
  assert.equal(await padBottom(p), 0);
  await p.close();
});

t('giao-dien-8: chế độ tập trung (tab bar ẩn) thì không chừa', async () => {
  const p = await tabPage(854, true);
  assert.equal(await padBottom(p), 0);
  await p.close();
});

// ---------------------------------------------------------------------------
// giao-dien-4: nút nổi tra từ chừa chỗ cho thanh nghe của trang xem lại
// ---------------------------------------------------------------------------
const MW_FILES = ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js', 'js/core/events.js',
  'js/core/storage.js', 'js/core/store.js', 'js/core/registry.js', 'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js',
  'js/domain/sessions.js', 'js/domain/vocab.js', 'js/domain/exercises.js', 'js/features/shared/views.js', 'js/features/shared/dict-view.js', 'js/features/mw.js'];

async function mwPage(width, height = 960) {
  const p = await b.page({ width, height });
  const links = ['Hôm nay', 'Ôn', 'Nói', 'Học', 'Thêm'].map((x) => `<a class="tab-link" href="#"><svg viewBox="0 0 10 10"></svg><span>${x}</span></a>`).join('');
  await p.setContent(`<style>${read('css/tokens.css')}\n${read('css/base.css')}\n${read('css/mw.css')}\n${read('css/sw.css')}</style><body>
    <header class="app-header"></header><main class="app-main" id="app-main"><div style="height:2500px">dài</div></main>
    <div class="sw-audio-bar" id="bar" hidden><div class="sw-audio-bar__inner"><strong class="small">Bản ghi của bạn</strong><audio class="sw-audio-bar__player" controls></audio><button type="button" class="btn btn--ghost btn--sm btn--icon" id="x" aria-label="Đóng">×</button></div></div>
    <nav class="tabbar" id="tabbar"><div class="tabbar__inner">${links}</div></nav></body>`);
  for (const f of MW_FILES) await p.addScriptTag({ content: read(f) });
  await p.evaluate(() => {
    const TA = window.TA;
    const state = TA.store.defaults();
    TA.store.get = () => state;
    TA.store.update = (fn) => { fn(state); TA.bus.emit('store:change', {}); };
    TA.router = { get current() { return null; } };
    TA.ui = { toast() {}, announce() {} };
    TA.bus.emit('store:change', {});
  });
  await p.evaluate(() => window.TA.bus.emit('route:change', {}));
  await p.waitForTimeout(200);
  return p;
}
const overlap = (p) => p.evaluate(() => {
  const f = document.querySelector('.mw-fab').getBoundingClientRect();
  const x = document.getElementById('x').getBoundingClientRect();
  const w = Math.min(f.right, x.right) - Math.max(f.left, x.left);
  const h = Math.min(f.bottom, x.bottom) - Math.max(f.top, x.top);
  return { w, h, fab: f.toJSON(), x: x.toJSON() };
});

for (const width of [390, 854]) {
  t(`giao-dien-4: ${width} px, thanh nghe hiện thì nút nổi không đè nút ×`, async () => {
    const p = await mwPage(width);
    await p.evaluate(() => { document.getElementById('bar').hidden = false; });
    await p.waitForTimeout(500);
    const o = await overlap(p);
    assert.ok(!(o.w > 0 && o.h > 0), `nút nổi đè nút ×: ${JSON.stringify(o)}`);
    await p.evaluate(() => { document.getElementById('bar').hidden = true; });
    await p.waitForTimeout(500);
    const back = await p.evaluate(() => ({ fab: document.querySelector('.mw-fab').getBoundingClientRect().bottom, tab: document.getElementById('tabbar').getBoundingClientRect().top }));
    assert.ok(back.fab <= back.tab, 'thanh nghe ẩn thì nút nổi trở về sát tab bar');
    await p.close();
  });
}

// ---------------------------------------------------------------------------
// giao-dien-11: thẻ Cấu trúc chuẩn TOEIC, hai khung cạnh nhau và rộng bằng nhau
// ---------------------------------------------------------------------------
const allCss = () => ['tokens', 'base', 'components', 'pages', 'dict', 'mw', 'exam', 'sw', 'dictation'].map((n) => read(`css/${n}.css`)).join('\n');

for (const width of [854, 1366]) {
  t(`giao-dien-11: ${width} px, hai khung Speaking và Writing nằm cạnh nhau, rộng bằng nhau`, async () => {
    const src = read('js/features/sw.js');
    const fn = src.slice(src.indexOf('function renderOverview()'));
    const wrapperClass = /<div class="(grid-12[^"]*)">/.exec(fn)[1];
    const p = await b.page({ width, height: 900 });
    await p.setContent(`<style>${allCss()}</style><body><main class="app-main"><div class="${wrapperClass}">
      <section class="span-6 card" id="a"><p>Speaking</p></section><section class="span-6 card" id="b"><p>Writing</p></section></div></main></body>`);
    const r = await p.evaluate(() => ['a', 'b'].map((i) => document.getElementById(i).getBoundingClientRect().toJSON()));
    assert.ok(Math.abs(r[0].width - r[1].width) < 2, `rộng ${r[0].width} và ${r[1].width}`);
    assert.ok(Math.abs(r[0].top - r[1].top) < 2, 'hai khung cùng hàng');
    await p.close();
  });
}

t('giao-dien-11: khung Tổng quan theo dạng câu (.sw-overview của trang Bài đã làm) vẫn xếp dọc', async () => {
  const p = await b.page({ width: 1000, height: 700 });
  await p.setContent(`<style>${allCss()}</style><body><section class="card sw-overview"><div>1</div><div>2</div></section></body>`);
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('.sw-overview')).flexDirection), 'column');
  await p.close();
});

// ---------------------------------------------------------------------------
// giao-dien-19 e: ô chọn bản giọng đọc (Cài đặt → Phát âm) hiện đủ chữ
// ---------------------------------------------------------------------------
for (const width of [390, 854, 1366]) {
  t(`giao-dien-19 e: ${width} px, ô chọn bản giọng đọc không cắt chữ của mục đang chọn`, async () => {
    const src = read('js/features/settings.js');
    const sel = /<select class="input input--sm" data-tts-variant style="([^"]*)"/.exec(src);
    const first = /<option value="q8f16"\$\{attr\('selected', neuralState\.variant === 'q8f16'\)\}>([^<]*)<\/option>/.exec(src);
    assert.ok(sel && first, 'tìm thấy ô chọn trong settings.js');
    const label = first[1].replace(/&amp;/g, '&');
    const p = await b.page({ width, height: 800 });
    await p.setContent(`<style>${allCss()}</style><body><main class="app-main"><section class="card"><div class="row-wrap" id="row">
      <select class="input input--sm" id="s" style="${sel[1]}"><option>${label}</option></select><button class="btn btn--sm btn--primary" id="b">Tải giọng đọc</button></div></section></main></body>`);
    const r = await p.evaluate((txt) => {
      const s = document.getElementById('s');
      const cs = getComputedStyle(s);
      const span = document.createElement('span');
      span.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${cs.font}`;
      span.textContent = txt;
      document.body.appendChild(span);
      return { select: s.getBoundingClientRect().width, text: span.getBoundingClientRect().width, pad: parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) };
    }, label);
    // 390 px: ô co theo cỡ màn hình thì cho phép chữ dài xuống hàng ở danh sách; yêu cầu: không hẹp hơn chữ khi màn đủ rộng
    if (width >= 854) assert.ok(r.select >= r.text + r.pad, `ô ${r.select} px hẹp hơn chữ ${r.text + r.pad} px`);
    else assert.ok(r.select >= Math.min(r.text + r.pad, width - 2 * 16 - 32), `ô ${r.select} px quá hẹp ở ${width} px`);
    await p.close();
  });
}

// ---------------------------------------------------------------------------
// giao-dien-19 a: thanh lọc (.sw-toolbar) không lệch giữa hai dòng
// ---------------------------------------------------------------------------
import vm from 'node:vm';
function attemptsShell() {
  const win = { addEventListener() {}, TA_CONTENT: null, matchMedia: () => ({ matches: false }), location: { hash: '' }, document: { querySelector: () => null, getElementById: () => null, addEventListener() {} },
    localStorage: { getItem: () => null, setItem() {} }, navigator: {}, URL, URLSearchParams, Date, Math, JSON, Intl, console, setTimeout, clearTimeout };
  win.window = win; win.TA = {};
  const ctx = vm.createContext(win);
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/icons.js', 'js/core/events.js', 'js/core/registry.js', 'js/core/sw.js', 'js/domain/sw.js', 'js/features/shared/views.js', 'js/features/sw.js', 'js/features/sw-attempts.js']) vm.runInContext(read(f), ctx, { filename: f });
  return String(win.TA.sw.sections().find((s) => s.id === 'attempts').render());
}

for (const width of [854, 1000, 1100, 1200, 1280, 1366]) {
  t(`giao-dien-19 a: ${width} px, các hàng của thanh lọc bắt đầu cùng một mép trái (hoặc chỉ có một hàng)`, async () => {
    const p = await b.page({ width, height: 800 });
    await p.setContent(`<style>${allCss()}</style><body><main class="app-main">${attemptsShell()}</main></body>`);
    const rows = await p.evaluate(() => {
      const cluster = [...document.querySelectorAll('.sw-toolbar__right > :not(.sr-only)')];
      const boxes = cluster.map((e) => e.getBoundingClientRect()).sort((x, y) => x.top - y.top || x.left - y.left);
      const rowsList = [];
      for (const r of boxes) {
        const last = rowsList[rowsList.length - 1];
        if (last && r.top < last.top + 20) last.lefts.push(Math.round(r.left)); else rowsList.push({ top: r.top, lefts: [Math.round(r.left)] });
      }
      const rowsLeft = rowsList.map((row) => Math.min(...row.lefts));
      const grp = document.querySelector('.sw-filter-group').getBoundingClientRect();
      const toolbar = document.querySelector('.sw-toolbar').getBoundingClientRect();
      return { rowsLeft, groupTop: Math.round(grp.top), toolbarTop: Math.round(toolbar.top), clusterTop: Math.round(document.querySelector('.sw-toolbar__right').getBoundingClientRect().top) };
    });
    if (rows.rowsLeft.length > 1) assert.ok(Math.max(...rows.rowsLeft) - Math.min(...rows.rowsLeft) <= 2, `các hàng lệch nhau: ${rows.rowsLeft.join(', ')}`);
    await p.close();
  });
}

t('B-01: tên đề dài 100 ký tự ở 375 px không làm trang Bài đã làm tràn ngang', async () => {
  const p = await b.page({ width: 375, height: 800 });
  await p.setContent(`<style>${allCss()}</style><body><main class="app-main">${attemptsShell()}</main></body>`);
  const over = await p.evaluate(() => {
    const s = document.querySelector('[data-sw-att-exam]');
    s.add(new Option('Đề thi thử TOEIC Speaking rất dài '.repeat(3).slice(0, 100), 'x', true, true));
    return document.documentElement.scrollWidth - innerWidth;
  });
  assert.ok(over <= 0, `tràn ngang ${over} px`);
  await p.close();
});

// ---------------------------------------------------------------------------
// giao-dien-19 b, c: nhãn trên thanh thời gian của trang đánh dấu
// ---------------------------------------------------------------------------
const lum = ([r, g, bl]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl); };
const contrast = (a, c) => { const [x, y] = [lum(a), lum(c)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const rgbOf = (s) => {
  const m = /^(rgba?|color)\((?:srgb\s+)?([^)]+)\)/.exec(s);
  const nums = m[2].split(/[ ,\/]+/).filter(Boolean).slice(0, 3).map(Number);
  return m[1] === 'color' ? nums.map((v) => v * 255) : nums;
};

async function timelinePage(width, theme) {
  const p = await b.page({ width, height: 700 });
  const segs = [[1, 0, 9], [2, 9, 18], [3, 18, 27], [4, 27, 35], [5, 35, 44], [6, 44, 46], [7, 46, 48], [8, 48, 70], [9, 70, 72], [10, 72, 74], [11, 74, 100]]
    .map(([q, s, e]) => `<div class="sw-mk-tl-seg sw-mk-tl-seg--play" style="left:${s}%;width:${e - s}%"><span class="sw-mk-tl-q">${q}</span></div>`).join('');
  await p.setContent(`<style>${allCss()}</style><body><main class="app-main" style="padding:16px"><div class="sw-mk-tl" id="ov" style="width:100%">${segs}</div>
    <div class="sw-mk-tl sw-mk-tl--detail" id="dt"><span class="sw-mk-tl-tick is-start num">8:38.6</span><span class="sw-mk-tl-tick is-end num">9:12.0</span>
      <div class="sw-mk-tl-flag" id="fl" style="left:0%"><span>R</span></div><div class="sw-mk-tl-flag" id="fr" style="left:99%"><span>P</span></div></div></main></body>`);
  if (theme === 'dark') await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  return p;
}

for (const width of [390, 854]) {
  t(`giao-dien-19 c: ${width} px, nhãn số câu không đè sang đoạn bên cạnh`, async () => {
    const p = await timelinePage(width, 'light');
    const bad = await p.evaluate(() => {
      const shown = [...document.querySelectorAll('#ov .sw-mk-tl-seg')].map((seg) => ({ seg, q: seg.querySelector('.sw-mk-tl-q') }))
        .filter((x) => getComputedStyle(x.q).display !== 'none');
      const out = [];
      shown.forEach((x, i) => {
        const q = x.q.getBoundingClientRect();
        const r = x.seg.getBoundingClientRect();
        if (q.right > r.right + 0.5) out.push(`${x.q.textContent} tràn khỏi đoạn của nó`);
        shown.slice(i + 1).forEach((y) => {
          const o = y.q.getBoundingClientRect();
          if (Math.min(q.right, o.right) - Math.max(q.left, o.left) > -2 && Math.min(q.bottom, o.bottom) - Math.max(q.top, o.top) > 0) out.push(`${x.q.textContent} dính ${y.q.textContent}`);
        });
      });
      return out;
    });
    assert.deepEqual(bad, [], `nhãn số câu: ${bad.join('; ')}`);
    await p.close();
  });
}

for (const theme of ['light', 'dark']) {
  t(`giao-dien-19 c: nền ${theme}, chữ số câu đạt tương phản 4,5:1 (kể cả độ mờ của đoạn)`, async () => {
    const p = await timelinePage(854, theme);
    const r = await p.evaluate(() => {
      const q = document.querySelector('#ov .sw-mk-tl-q');
      const seg = q.parentElement;
      const cs = getComputedStyle(q);
      const own = cs.backgroundColor;
      const hasOwn = !/rgba\(.*,\s*0\)$|transparent/.test(own);
      return { color: cs.color, own: hasOwn ? own : null, seg: getComputedStyle(seg).backgroundColor, under: getComputedStyle(document.getElementById('ov')).backgroundColor, opacity: Number(getComputedStyle(seg).opacity) };
    });
    const mix = (a, c, k) => a.map((v, i) => v * k + c[i] * (1 - k));
    const under = rgbOf(r.under);
    // Cả đoạn (nền và chữ) bị làm mờ theo opacity trên nền thanh; nhãn có nền riêng thì nền đó cũng bị làm mờ cùng
    const segBg = mix(rgbOf(r.seg), under, r.opacity);
    const bg = r.own ? mix(rgbOf(r.own), under, r.opacity) : segBg;
    const fg = mix(rgbOf(r.color), under, r.opacity);
    const ratio = contrast(fg, bg);
    assert.ok(ratio >= 4.5, `tương phản ${ratio.toFixed(2)} (chữ ${r.color}, nền ${r.own || r.seg}, mờ ${r.opacity})`);
    await p.close();
  });
}

t('giao-dien-19 b: cờ R/P không che mốc giờ ở hai đầu thanh chi tiết', async () => {
  const p = await timelinePage(854, 'light');
  const hits = await p.evaluate(() => {
    const boxes = (sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect());
    const ticks = boxes('#dt .sw-mk-tl-tick');
    const flags = boxes('#dt .sw-mk-tl-flag > span');
    const out = [];
    for (const t of ticks) for (const f of flags) {
      const w = Math.min(t.right, f.right) - Math.max(t.left, f.left);
      const h = Math.min(t.bottom, f.bottom) - Math.max(t.top, f.top);
      if (w > 0 && h > 0) out.push([Math.round(w), Math.round(h)]);
    }
    return out;
  });
  assert.deepEqual(hits, [], 'nhãn cờ đè lên mốc giờ');
  await p.close();
});
