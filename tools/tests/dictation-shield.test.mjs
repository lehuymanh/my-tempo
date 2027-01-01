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
