/**
 * Lá chắn phụ đề và tiện ích khi chép chính tả: track nhúng của tệp, thuộc tính ô gõ, CSS, mẹo tập trung,
 * lần tắt phụ đề YouTube sau khi phát (phần còn lại của YouTube: dictation-youtube.test.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../lib/content.mjs';
import { loadPage, text, mount, fakeEl } from './dictation-khung.mjs';

const lesson = (T, st, extra = {}) => T.dictations.add(st, {
  title: 'Video', source: { kind: 'file' }, media: { kind: 'video', path: 'tai-lieu/s/a.mp4' },
  segments: [{ i: 0, start: 0, end: 2, text: 'Hello there, everyone.' }, { i: 1, start: 2, end: 4, text: 'Good morning.' }], ...extra,
});
/** textTracks giả: danh sách + addtrack/change. */
function trackList(...modes) {
  const on = {}, list = modes.map((mode) => ({ mode }));
  return Object.assign(list, { addEventListener(e, fn) { (on[e] = on[e] || []).push(fn); }, emit(e) { for (const fn of on[e] || []) fn(); } });
}

test('Tệp nghe: mọi track nhúng bị tắt khi có siêu dữ liệu, khi thêm track, khi bị bật lại; phụ đề của Nhịp được chừa ra', () => {
  const app = loadPage({ clock: true });
  const { T, doc } = app;
  const rec = lesson(T, app.st());
  const tracks = trackList('showing', 'hidden');
  const make = doc.createElement;
  doc.createElement = (t) => (t === 'video' ? fakeEl('video', { textTracks: tracks }) : make(t));
  const P = T.dictationPage.player;
  P.ensure(rec);
  const el = P.el;
  assert.equal(el.attrs.controlslist, 'nodownload noplaybackrate');
  assert.deepEqual([el.disablePictureInPicture, el.disableRemotePlayback], [true, true]);
  el.emit('loadedmetadata');
  assert.deepEqual(tracks.map((t) => t.mode), ['disabled', 'disabled']);
  tracks.push({ mode: 'showing' });
  tracks.emit('addtrack');
  assert.equal(tracks[2].mode, 'disabled');
  tracks[0].mode = 'showing';
  tracks.emit('change');
  assert.equal(tracks[0].mode, 'disabled', 'bật lại bằng nút CC của trình duyệt');
  // Sau khi kiểm tra: chỉ phụ đề của Nhịp được hiện
  const own = { mode: 'showing' };
  tracks.push(own);
  P.track = { track: own }; P.captions = true;
  tracks[1].mode = 'showing';
  P.hideAllTracks(el);
  assert.deepEqual([own.mode, tracks[1].mode], ['showing', 'disabled']);
  P.captions = false;
  P.hideAllTracks(el);
  assert.equal(own.mode, 'disabled', 'sang câu mới: phụ đề của Nhịp cũng tắt');
  assert.doesNotThrow(() => { P.hideAllTracks(null); P.hideAllTracks({}); });
});

test('Màn chép: ô gõ và khung câu báo tiện ích đừng dịch, đừng sửa; chưa kiểm tra thì không có lớp is-checked', () => {
  const app = loadPage({ clock: true });
  const { T } = app, st = app.st(), rec = lesson(T, st);
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const P = T.dictationPage;
  P.begin(rec, 'all');
  const m = mount(T, page, st, { params: { id: rec.id }, query: { i: '0' } });
  const input = /<textarea[^>]*data-typed[^>]*>/.exec(m.out())[0];
  for (const a of ['translate="no"', 'spellcheck="false"', 'autocomplete="off"', 'autocorrect="off"', 'autocapitalize="off"', 'aria-autocomplete="none"', 'data-gramm="false"',
    'data-gramm_editor="false"', 'data-enable-grammarly="false"', 'data-lt-active="false"', 'data-lpignore="true"', 'data-1p-ignore', 'data-bwignore="true"', 'data-form-type="other"']) {
    assert.equal(input.split(a).length, 2, `${a} đúng một lần`);
  }
  assert.match(input, /class="[^"]*\bnotranslate\b/);
  const box = () => /<section class="card dict-card notranslate[^>]*>/.exec(m.out())[0];
  assert.match(box(), /translate="no"/);
  assert.doesNotMatch(box(), /is-checked/);
  P.setTyped('Hello there everyone');
  P.check(rec);
  m.out();
  const again = mount(T, page, st, { params: { id: rec.id }, query: { i: '0' } }).out();
  assert.match(again, /class="card dict-card notranslate is-checked"/, 'kiểm tra xong thì bôi đen, tra từ được');
  assert.doesNotMatch(again, /<meta/);
});

test('CSS: ::cue ẩn tới khi có is-captioned; mặt nạ và gợi ý không bôi đen được trước khi kiểm tra', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/dictation.css'), 'utf8');
  assert.match(css, /\.dict-media:not\(\.is-captioned\)::cue \{ opacity: 0; \}/);
  assert.match(css, /\.dict-card:not\(\.is-checked\) :is\(\.dict-mask, \.dict-hint\) \{[^}]*user-select: none/);
});

test('Mẹo tập trung: nói rõ trang web không tắt được tiện ích, có việc làm được; ẩn thì nhớ; localStorage bị chặn vẫn chạy', () => {
  const app = loadPage({ clock: true });
  const { T, storage } = app, st = app.st(), rec = lesson(T, st);
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const m = mount(T, page, st, { params: { id: rec.id } });
  assert.match(text(m.out()), /không cho trang web tắt tiện ích \(eJOY, Language Reactor…\).*Quyền truy cập trang web.*Live Caption.*Cửa sổ ẩn danh/);
  assert.match(text(m.out()), /cửa sổ ẩn danh không thấy bài và tiến độ/, 'mở bằng index.html: dữ liệu nằm trong trình duyệt thường');
  m.fire('click', '[data-tip-off]', {});
  assert.doesNotMatch(m.out(), /dict-focus/);
  assert.equal(storage.get('nhip-toeic:dictation-focus-tip'), '1');

  const blocked = loadPage({ globals: { localStorage: { getItem() { throw new Error('chặn'); }, setItem() { throw new Error('chặn'); }, removeItem() {} } } });
  const r2 = lesson(blocked.T, blocked.st());
  const m2 = mount(blocked.T, blocked.T.registry.pages().find((p) => p.id === 'dictation'), blocked.st(), { params: { id: r2.id } });
  assert.match(m2.out(), /dict-focus/);
  assert.doesNotThrow(() => m2.fire('click', '[data-tip-off]', {}));
});

// ---------- Dải che phụ đề YouTube ----------
const MASK_KEY = 'nhip-toeic:dictation-cc-mask';
/** Trang chép một bài YouTube với trình phát giả ghi lại setMask(). */
function youtubeLesson(opts = {}) {
  const app = loadPage({ clock: true, ...opts });
  const { T } = app, st = app.st();
  const masks = [];
  T.dictationYoutube = {
    canEmbed: () => ({ ok: true, reason: '' }), gate: () => '',
    create: (videoId) => ({ videoId, destroyed: () => false, setRange() {}, setMask(on) { masks.push(on); }, attach() {}, park() {}, destroy() {}, halt() {}, play: async () => true }),
  };
  const rec = lesson(T, st, { source: { kind: 'youtube' }, media: { kind: 'video', videoId: 'abcDEF12345' } });
  T.dictationPage.begin(rec, 'all');
  const open = () => mount(T, T.registry.pages().find((p) => p.id === 'dictation'), st, { params: { id: rec.id }, query: { i: '0' } });
  return { ...app, rec, masks, open, P: T.dictationPage };
}
/** mount() của khung dùng root giả không tìm được gì: cho nó trả về vài phần tử rồi vẽ lại. */
function withEls(m, els) { m.root.querySelector = (s) => els[s] || null; return m; }
const maskButton = (out) => /<button[^>]*data-action="cc-mask"[^>]*>/.exec(out)?.[0] || '';

test('Che dải phụ đề: mặc định tắt, bấm thì bật, nhớ ở localStorage; kiểm tra xong thì hết che, câu sau che lại', () => {
  const A = youtubeLesson();
  const m = withEls(A.open(), { '[data-player]': fakeEl() });
  assert.match(maskButton(m.out()), /aria-pressed="false"/);
  assert.match(text(m.out()), /Che dải phụ đề/);
  const again = () => { const x = A.open(); withEls(x, { '[data-player]': fakeEl() }); return x; };
  A.P.player.ensure(A.rec);
  const b = fakeEl('button');
  m.fire('click', '[data-action="cc-mask"]', {}, { setAttribute: (k, v) => b.setAttribute(k, v) });
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(A.storage.get(MASK_KEY), '1');
  assert.equal(A.masks.at(-1), true, 'che ngay, không đợi vẽ lại');
  A.P.setTyped('hello there everyone');
  m.fire('click', '[data-action="reveal"]');
  assert.equal(A.P.run.checked, true);
  assert.equal(A.masks.at(-1), false, 'kiểm tra xong: bỏ che');
  m.fire('click', '[data-action="next"]');
  m.fire('click', '[data-action="cc-mask"]');
  assert.deepEqual([A.masks.at(-1), A.storage.get(MASK_KEY)], [false, '0']);
  m.fire('click', '[data-action="cc-mask"]');
  assert.equal(A.masks.at(-1), true, 'câu mới chưa kiểm tra: che lại');
  assert.match(maskButton(again().out()), /aria-pressed="true"/);
});

test('Che dải phụ đề: đọc lựa chọn đã lưu; localStorage bị chặn thì vẫn bật, tắt được trong phiên; bài tệp không có nút', () => {
  const saved = youtubeLesson({ storage: new Map([[MASK_KEY, '1']]) });
  assert.match(maskButton(saved.open().out()), /aria-pressed="true"/);

  const no = () => { throw new Error('chặn'); };
  const A = youtubeLesson({ globals: { localStorage: { getItem: no, setItem: no, removeItem: no } } });
  const m = A.open();
  assert.match(maskButton(m.out()), /aria-pressed="false"/);
  assert.doesNotThrow(() => m.fire('click', '[data-action="cc-mask"]'));
  assert.match(maskButton(A.open().out()), /aria-pressed="true"/);

  const file = loadPage({ clock: true }), rec = lesson(file.T, file.st());
  file.T.dictationPage.begin(rec, 'all');
  const f = mount(file.T, file.T.registry.pages().find((p) => p.id === 'dictation'), file.st(), { params: { id: rec.id }, query: { i: '0' } });
  assert.equal(maskButton(f.out()), '');
});

test('CSS: dải che nằm ở đáy khung, không chặn bấm, chừa nút phát ở giữa khung thấp nhất (200px)', () => {
  const css = fs.readFileSync(path.join(ROOT, 'css/dictation.css'), 'utf8');
  const rule = /\.dict-yt-cc-mask \{([^}]*)\}/.exec(css)[1];
  assert.match(rule, /inset: auto 0 0;/);
  assert.match(rule, /pointer-events: none/);
  assert.match(rule, /background: var\(--surface-2\)/);
  const [, pc, px] = /height: max\((\d+)%, (\d+)px\)/.exec(rule);
  assert.ok(Math.max(200 * pc / 100, Number(px)) <= 76, 'nút phát YouTube cao 48px ở giữa khung 200px');
  assert.match(css, /\.dict-yt__frame \{ position: relative;/);
  assert.match(css, /\.dict-shield__btn \{[^}]*min-width: 24px; min-height: 24px/);
  assert.match(css, /@media \(pointer: coarse\) \{ \.dict-shield__btn \{ min-width: 44px; min-height: 44px; \} \}/);
});

// ---------- Dò tiện ích ----------
/** Tài liệu giả chỉ có các phần tử khớp những bộ chọn đơn trong `present`; gọi gì ngoài querySelector là lỗi (chỉ được đọc). */
const docWith = (...present) => new Proxy({}, { get(_, k) {
  if (k !== 'querySelector') throw new Error(`không được đụng document.${String(k)}`);
  return (sel) => (sel.split(',').some((s) => present.includes(s.trim())) ? {} : null);
} });

test('detectInterference: nhận từng dấu vết, nhiều tiện ích cùng lúc; trang sạch hoặc tài liệu hỏng thì rỗng; chỉ đọc', () => {
  const { T } = loadPage();
  const find = (...x) => [...T.dictationPage.detectInterference(docWith(...x))];
  const cases = {
    Grammarly: ['grammarly-desktop-integration', '[data-grammarly-shadow-root]'],
    LanguageTool: ['lt-mirror', 'lt-highlighter'],
    'Google Dịch': ['.translated-ltr', '.translated-rtl', '.goog-te-banner-frame', '#google_translate_element'],
    eJOY: ['[id^="ejoy" i]', '[class^="ejoy" i]', '[class*=" ejoy" i]'],
    'Language Reactor': ['.lln-subs-wrap'],
    'Immersive Translate': ['[data-immersive-translate-walked]'],
  };
  for (const [name, sels] of Object.entries(cases)) for (const s of sels) assert.deepEqual(find(s), [name], s);
  assert.deepEqual(find('lt-mirror', '.lln-subs-wrap', '[data-grammarly-shadow-root]'), ['Grammarly', 'LanguageTool', 'Language Reactor']);
  assert.deepEqual(find(), []);
  assert.deepEqual([...T.dictationPage.detectInterference(null)], []);
  assert.deepEqual([...T.dictationPage.detectInterference({ querySelector() { throw new Error('bộ chọn lạ'); } })], []);
});

test('Thông báo tiện ích: hiện tên khi tiện ích chèn muộn, "Cách tắt" mở mẹo đã ẩn, bấm ẩn thì thôi; tiện ích mới thì báo lại', () => {
  const A = loadPage({ clock: true, storage: new Map([['nhip-toeic:dictation-focus-tip', '1']]) });
  const { T, doc } = A, rec = lesson(T, A.st());
  T.dictationPage.begin(rec, 'all');
  let present = [];
  doc.querySelector = (sel) => (sel.split(',').some((s) => present.includes(s.trim())) ? fakeEl() : null);
  const m = mount(T, T.registry.pages().find((p) => p.id === 'dictation'), A.st(), { params: { id: rec.id }, query: { i: '0' } });
  assert.match(m.out(), /<details class="dict-offset dict-focus" hidden>/, 'mẹo đã ẩn vẫn có sẵn để mở lại');
  assert.ok(m.out().indexOf('data-shield') > m.out().indexOf('data-action="skip"'), 'nằm dưới khung phát, ô gõ và các nút: hiện muộn không đẩy chúng xuống');
  const shield = fakeEl('div', { innerHTML: '' }), calls = [];
  const tip = fakeEl('details', { hidden: true, open: false, scrollIntoView() { calls.push('cuộn'); }, querySelector: () => ({ focus: () => calls.push('tiêu điểm') }) });
  withEls(m, { '[data-shield]': shield, '.dict-focus': tip });
  m.fire('click', '[data-tip-off]');   // vẽ lại với các phần tử trên
  assert.equal(shield.innerHTML, '');
  present = ['lt-mirror'];
  A.clock.advance(1600);
  assert.match(text(shield.innerHTML), /Tiện ích đang chạy: LanguageTool Cách tắt/);
  m.fire('click', '[data-shield-tip]');
  assert.deepEqual([tip.hidden, tip.open, ...calls], [false, true, 'cuộn', 'tiêu điểm']);
  m.fire('click', '[data-shield-off]');
  assert.equal(shield.innerHTML, '');
  m.fire('click', '[data-tip-off]');
  A.clock.advance(1600);
  assert.equal(shield.innerHTML, '', 'vẽ lại không hiện lại tiện ích đã ẩn');
  present.push('.lln-subs-wrap');
  m.fire('click', '[data-tip-off]');
  assert.match(text(shield.innerHTML), /Tiện ích đang chạy: Language Reactor Cách tắt/);
});

test('Mẹo tập trung ở Nhip.cmd: trang quản lý tiện ích, không thêm 127.0.0.1, hồ sơ riêng kèm lệnh cửa sổ --app đúng địa chỉ', () => {
  const A = loadPage({ globals: { location: { hash: '', protocol: 'http:', origin: 'http://127.0.0.1:5180' } } });
  A.T.storage.mode = 'server';
  const rec = lesson(A.T, A.st());
  const out = mount(A.T, A.T.registry.pages().find((p) => p.id === 'dictation'), A.st(), { params: { id: rec.id } }).out();
  assert.match(text(out), /chrome:\/\/extensions.*edge:\/\/extensions.*Trên các trang web cụ thể.*127\.0\.0\.1.*Cửa sổ ẩn danh.*Hồ sơ trình duyệt riêng.*\(Windows\): nhấn Win R/);
  assert.match(text(out).replace(/&quot;/g, '"'), /msedge --user-data-dir="%LOCALAPPDATA%\\Nhip-tap-trung" --app=http:\/\/127\.0\.0\.1:5180/);
});
