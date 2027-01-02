/**
 * YouTube nhúng cho bài chép chính tả: youtubeId, bảng "Show transcript", trình phát postMessage giả, trang #/dictation/:id và lệnh CLI.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { ROOT, PATHS, readJSON, loadAll, check, compile } from '../lib/content.mjs';
import { loadDomain, plain, SUBTITLE_FILES } from '../lib/domain-loader.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const clone = (o) => JSON.parse(JSON.stringify(o));
const stripTags = (s) => String(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const ORIGIN = 'https://www.youtube-nocookie.com';
const VID = 'abcDEF12345';   // mã giả (ký tự cuối "5" không thể là mã video thật của YouTube)

// ---------- Mã video từ địa chỉ ----------
test('youtubeId: nhận mã từ watch?v=, youtu.be/, /shorts/, /embed/, /live/, /v/, m., music., youtube-nocookie, không https://, mã dán thẳng; từ chối địa chỉ lạ', () => {
  const T = loadDomain(['js/core/namespace.js', 'js/core/utils.js', 'js/domain/dictations.js']);
  const id = T.dictations.youtubeId;
  const good = [
    'abcDEF12345', ' abcDEF12345 ', 'a-b_c-D_e12',
    'https://www.youtube.com/watch?v=abcDEF12345', 'https://www.youtube.com/watch?v=abcDEF12345&t=30s', 'https://youtube.com/watch?feature=share&v=abcDEF12345',
    'http://youtu.be/abcDEF12345', 'https://youtu.be/abcDEF12345?si=XyZ-123', 'youtu.be/abcDEF12345', 'www.youtube.com/watch?v=abcDEF12345#comments',
    'https://www.youtube.com/shorts/abcDEF12345?feature=share', 'https://www.youtube.com/embed/abcDEF12345?start=10', 'https://www.youtube.com/live/abcDEF12345?si=a',
    'https://www.youtube.com/v/abcDEF12345', 'https://m.youtube.com/watch?v=abcDEF12345', 'https://music.youtube.com/watch?v=abcDEF12345&list=RD',
    'https://www.youtube-nocookie.com/embed/abcDEF12345', 'HTTPS://WWW.YOUTUBE.COM/watch?v=abcDEF12345',
  ];
  for (const x of good) assert.equal(id(x), x.trim() === 'a-b_c-D_e12' ? 'a-b_c-D_e12' : 'abcDEF12345', x);
  const bad = [
    '', null, undefined, 42, 'javascript:alert(1)', 'javascript://youtube.com/watch?v=abcDEF12345', 'data:text/html,abcDEF12345',
    'abcDEF1234', 'abcDEF123456', 'abcDEF1234!', 'abc DEF12345', 'xin chào', '<script>abcDEF12345',
    'https://evil.com/watch?v=abcDEF12345', 'https://www.youtube.com.evil.com/watch?v=abcDEF12345', 'https://notyoutube.com/watch?v=abcDEF12345',
    'https://user@youtube.com/watch?v=abcDEF12345', 'https://youtube.com:8080/watch?v=abcDEF12345', 'ftp://youtube.com/watch?v=abcDEF12345',
    'https://www.youtube.com/watch?v=abcDEF1234', 'https://www.youtube.com/watch?v=abcDEF12345X', 'https://www.youtube.com/watch?list=abcDEF12345',
    'https://www.youtube.com/channel/abcDEF12345', 'https://youtu.be/', 'https://youtu.be/abcDEF12345/extra', `https://youtu.be/${'a'.repeat(3000)}`,
  ];
  for (const x of bad) assert.equal(id(x), '', String(x));
  // Bản ghi chỉ nhận mã đúng dạng; nguồn suy ra là youtube
  const s = { dictations: [] };
  const rec = T.dictations.add(s, { media: { kind: 'video', videoId: 'abcDEF12345' }, segments: [{ start: 1, end: 2, text: 'Hi there you.' }] });
  assert.deepEqual([clone(rec.media), rec.source.kind], [{ kind: 'video', videoId: 'abcDEF12345' }, 'youtube']);
  assert.equal(T.dictations.add(s, { media: { videoId: 'javascript:x' }, segments: [{ text: 'a b c' }] }).media.videoId, undefined);
});

// ---------- Bảng "Show transcript" ----------
test('fromPaste: "Show transcript" của YouTube: m:ss và h:mm:ss, mốc dòng riêng hoặc cùng dòng, chữ có dấu, dòng đọc mốc ("3 seconds", "3 giây") bị bỏ', () => {
  const S = loadDomain(SUBTITLE_FILES).subtitles;
  const cues = (x) => plain(S.fromPaste(x)).cues.map((c) => [c.start, c.end, c.text]);
  // Mốc trên dòng riêng (bố cục khi bôi đen bảng), có giờ, dòng đọc mốc cho trình đọc màn hình
  const a = '0:00\n0 seconds\nGood morning, everyone.\n0:03\n3 seconds\nToday we review\nthe travel policy.\n59:58\n59 minutes, 58 seconds\nWe are almost done.\n1:00:02\n1 hour, 0 minutes, 2 seconds\nThank you all for coming.\n';
  assert.equal(S.fromPaste(a).format, 'ytpaste');
  assert.deepEqual(cues(a), [[0, 3, 'Good morning, everyone.'], [3, 3598, 'Today we review the travel policy.'], [3598, 3602, 'We are almost done.'], [3602, 3604, 'Thank you all for coming.']]);
  // Mốc cùng dòng, giao diện tiếng Việt, chữ có dấu (NFC giữ nguyên), CRLF, dòng trống
  const b = '0:05 Xin chào các bạn, hôm nay học tiếng Anh.\r\n\r\n0:09 Chúng ta nói về “lịch họp”.\r\n1:02:03 Hết giờ rồi.\r\n';
  assert.deepEqual(cues(b), [[5, 9, 'Xin chào các bạn, hôm nay học tiếng Anh.'], [9, 3723, 'Chúng ta nói về “lịch họp”.'], [3723, 3725, 'Hết giờ rồi.']]);
  const c = '0:01\n1 giây\nWelcome back.\n0:04\n4 giây\nLet us begin the meeting now.\n1:05\n1 phút, 5 giây\nAny questions?\n';
  assert.deepEqual(cues(c), [[1, 4, 'Welcome back.'], [4, 65, 'Let us begin the meeting now.'], [65, 67, 'Any questions?']]);
  // Dòng giống mốc đọc nhưng không khớp mốc thì là lời thoại; giây ≥ 60 không phải mốc
  const d = '0:10\n5 seconds\nis all it takes.\n0:14\nThe end of 0:75 is here.\n';
  assert.deepEqual(cues(d), [[10, 14, '5 seconds is all it takes.'], [14, 16, 'The end of 0:75 is here.']]);
  // Một mốc không đủ là bảng; SRT dán thẳng vẫn là SRT
  assert.equal(S.fromPaste('0:05 only one stamp').format, 'text');
  assert.equal(S.fromPaste('1\n00:00:01,000 --> 00:00:02,000\nHi there.\n').format, 'srt');
  // Bảng đã lưu thành tệp .txt (lời thoại dán, gói "Nhờ trợ lý làm giàu") được nhận là bảng có mốc, không phải chữ thường
  const det = S.detect(new TextEncoder().encode(b), 'phu-de-dan.txt');
  assert.deepEqual([det.format, det.reason], ['ytpaste', undefined]);
  assert.deepEqual(plain(S.load(new TextEncoder().encode(b), 'phu-de-dan.txt').cues).map((x) => x.start), [5, 9, 3723]);
  assert.deepEqual(plain(S.parse(a, 'ytpaste')).map((x) => x.text)[0], 'Good morning, everyone.');
  assert.equal(plain(S.parse(a)).length, 4, 'parse không chỉ định định dạng cũng nhận bảng có mốc');
  assert.equal(plain(S.parse('Hello there.\nGood day.', 'ytpaste')).length, 2, 'không có mốc thì đọc như chữ thường');
  assert.equal(S.detect(new TextEncoder().encode('Hello there.\nGood day to you.\n'), 'x.txt').format, 'text');
  // Cả đường ống: câu có mốc tăng dần, chữ nguyên văn
  const an = plain(S.analyze(S.fromPaste(a).cues));
  assert.deepEqual(an.segments.map((x) => x.text), ['Good morning, everyone.', 'Today we review the travel policy.', 'We are almost done.', 'Thank you all for coming.']);
  assert.ok(an.segments.every((x, k) => x.start < x.end && (!k || x.start >= an.segments[k - 1].start)), 'mốc tăng dần');
});

// ---------- Môi trường giả: cửa sổ, tài liệu (có hoặc không có moveBefore), đồng hồ ----------
function fakeWindow() {
  const listeners = new Map();
  return {
    addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
    removeEventListener(t, f) { if (listeners.has(t)) listeners.get(t).delete(f); },
    emit(t, e) { for (const f of [...(listeners.get(t) || [])]) f(e); },
    count: (t) => (listeners.get(t) || new Set()).size,
  };
}
function fakeDom({ moveBefore = true } = {}) {
  const made = [];
  const doc = { made, addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  class El {
    constructor(tag) {
      Object.assign(this, { tagName: String(tag).toUpperCase(), children: [], parentNode: null, attrs: {}, listeners: {}, className: '', hidden: false, innerHTML: '', style: {}, dataset: {} });
      const set = new Set();
      this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, on) => { if (on === undefined ? !set.has(c) : on) set.add(c); else set.delete(c); } };
      if (this.tagName === 'IFRAME') this.contentWindow = { posted: [], postMessage(data, origin) { this.posted.push({ data, origin }); } };
      made.push(this);
    }
    get isConnected() { for (let n = this; n; n = n.parentNode) if (n === doc.body) return true; return false; }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; c.appended = (c.appended || 0) + 1; return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); }
    dispatch(t) { for (const f of [...(this.listeners[t] || [])]) f({ type: t, target: this }); }
    querySelector() { return null; }
    load() {}
  }
  if (moveBefore) {
    El.prototype.moveBefore = function moveBefore(node) {
      if (!node.isConnected || !this.isConnected) throw new Error('HierarchyRequestError');
      const p = node.parentNode;
      if (p) p.children.splice(p.children.indexOf(node), 1);
      this.children.push(node);
      node.parentNode = this;
      node.moved = (node.moved || 0) + 1;
    };
  }
  doc.createElement = (t) => new El(t);
  doc.body = new El('body');
  /** Hộp của trang (đã gắn vào tài liệu) như [data-player], [data-preview]. */
  doc.box = () => doc.body.appendChild(new El('div'));
  return doc;
}
function fakeClock() {
  let now = 1_000_000, seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { fn, at: now + Math.max(0, Number(ms) || 0), ms: Math.max(1, Number(ms) || 0), every }); return id; };
  return {
    now: () => now,
    setTimeout: (fn, ms) => add(fn, ms, false),
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: (fn, ms) => add(fn, ms, true),
    clearInterval: (id) => { timers.delete(id); },
    /** Chạy đồng hồ tới trước `ms` mili giây, gọi các hẹn giờ đến hạn theo thứ tự. */
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
        if (!next) break;
        const [id, t] = next;
        now = t.at;
        if (t.every) t.at += t.ms; else timers.delete(id);
        t.fn();
      }
      now = end;
    },
    get pending() { return timers.size; },
  };
}

// ---------- Nạp ứng dụng trong vm ----------
const PAGE_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js', 'js/core/router.js', 'js/core/upload.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js', 'js/domain/content-sync.js',
  'js/domain/seed.js', 'js/domain/dictation-engine.js', 'js/domain/subtitles.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js', 'js/features/dictation-new.js',
  'js/features/dictation-youtube.js',
];
/**
 * Ứng dụng trong vm với tài liệu, cửa sổ, đồng hồ giả cho trình phát YouTube. server: mở bằng Nhip.cmd; consent: đã đồng ý.
 * Trả về { T, Y, state, doc, win, clock, toasts, fetched, player(): iframe đang có, say(msg): tin từ trình phát }.
 */
function loadApp({ server = true, consent = false, moveBefore = true, files = PAGE_FILES } = {}) {
  const doc = fakeDom({ moveBefore });
  const win = fakeWindow();
  const clock = fakeClock();
  const fetched = [];
  const window = { addEventListener() {}, removeEventListener() {}, TA_CONTENT: null };
  const ctx = vm.createContext({
    window, console, Intl, Date, Math, JSON, URL, URLSearchParams, setTimeout, clearTimeout, Blob: class {}, document: doc, Uint8Array, Float32Array, TextEncoder,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { hash: '', protocol: server ? 'http:' : 'file:', origin: server ? 'http://127.0.0.1:5180' : 'null' },
    fetch: (u) => { fetched.push(String(u)); return Promise.reject(new Error('không được fetch')); },
  });
  for (const f of files) vm.runInContext(read(f), ctx, { filename: f });
  const T = window.TA;
  const toasts = [];
  T.ui = { toast: (m) => toasts.push(m), announce() {}, confirm: async () => true, formValues: () => ({}) };
  const state = T.store.defaults();
  if (consent) state.settings.dictation.youtubeConsent = true;
  T.store.get = () => state;
  T.store.update = (fn) => fn(state);
  if (server) T.storage.mode = 'server'; else delete T.storage.mode;
  const Y = T.dictationYoutube;
  if (Y) {
    Object.assign(Y.env, {
      win: () => win, doc: () => doc, now: clock.now, origin: () => 'http://127.0.0.1:5180',
      setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    });
  }
  const iframes = () => doc.made.filter((e) => e.tagName === 'IFRAME');
  const player = () => iframes().at(-1) || null;
  /** Tin từ trình phát (nguồn gốc, nguồn mặc định đúng). */
  const say = (msg, { origin = ORIGIN, source } = {}) => {
    const fr = player();
    win.emit('message', { origin, source: source === undefined ? fr && fr.contentWindow : source, data: typeof msg === 'string' ? msg : JSON.stringify({ id: 1, channel: 'widget', ...msg }) });
  };
  /** Lệnh Nhịp đã gửi tới iframe: [{ event, func, args, id, channel }] (kèm targetOrigin). */
  const sent = (fr = player()) => (fr ? fr.contentWindow.posted.map((p) => ({ ...JSON.parse(p.data), targetOrigin: p.origin })) : []);
  return { T, Y, state, doc, win, clock, toasts, fetched, iframes, player, say, sent };
}
const funcs = (list) => list.filter((m) => m.event === 'command').map((m) => [m.func, ...(m.args || [])]);

// ---------- Trình phát nhúng: bộ điều khiển ----------
test('Trình phát YouTube: không tạo iframe khi mở bằng index.html hoặc chưa đồng ý; đồng ý thì iframe youtube-nocookie đúng tham số, không sandbox, không script ngoài', () => {
  // index.html (file://)
  let A = loadApp({ server: false, consent: true });
  assert.deepEqual(clone(A.Y.canEmbed(A.state)), { ok: false, reason: 'file' });
  assert.equal(A.Y.create(VID), null);
  assert.match(stripTags(A.Y.gate(A.state)), /chỉ phát được khi mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  assert.equal(A.iframes().length, 0);
  // Nhip.cmd, chưa đồng ý: dòng xin phép đúng câu, nút đồng ý
  A = loadApp({ server: true, consent: false });
  assert.deepEqual(clone(A.Y.canEmbed(A.state)), { ok: false, reason: 'consent' });
  assert.equal(A.Y.create(VID), null);
  const g = String(A.Y.gate(A.state));
  assert.match(g, /Trang này sẽ tải trình phát của YouTube; Google thấy địa chỉ IP của bạn\./);
  assert.match(g, /data-yt-consent/);
  assert.equal(A.iframes().length, 0);
  A.Y.setConsent(true);
  assert.equal(A.state.settings.dictation.youtubeConsent, true);
  assert.deepEqual(clone(A.Y.canEmbed(A.state)), { ok: true, reason: '' });
  assert.equal(A.Y.gate(A.state), '');
  // Mã sai: không có bộ điều khiển
  assert.equal(A.Y.create('javascript:x'), null);
  assert.equal(A.Y.create('abc'), null);
  // Đồng ý: iframe chỉ được tạo khi gắn vào trang
  const y = A.Y.create(VID);
  assert.ok(y);
  assert.equal(A.iframes().length, 0, 'chưa gắn thì chưa có iframe');
  const box = A.doc.box();
  assert.equal(y.attach(box), true);
  const fr = A.player();
  const src = new URL(fr.attrs.src);
  assert.equal(src.origin, ORIGIN);
  assert.equal(src.pathname, `/embed/${VID}`);
  assert.deepEqual(Object.fromEntries(src.searchParams), { enablejsapi: '1', origin: 'http://127.0.0.1:5180', controls: '1', rel: '0', playsinline: '1', modestbranding: '1', cc_load_policy: '0', cc_lang_pref: 'xx', iv_load_policy: '3' });
  assert.equal(fr.attrs.allow, 'autoplay; encrypted-media; picture-in-picture');
  assert.equal(fr.attrs.referrerpolicy, 'strict-origin-when-cross-origin');
  assert.equal(fr.attrs.sandbox, undefined, 'không sandbox: trình phát cần script của chính nó');
  assert.ok(box.children.includes(y.wrap) && y.wrap.children[0].children[0] === fr, 'iframe nằm trong khung của trang');
  assert.equal(A.win.count('message'), 1);
  assert.equal(A.Y.watchUrl(VID), `https://www.youtube.com/watch?v=${VID}`);
  // Không nạp script bên thứ ba, không gọi mạng nào khác; postMessage chỉ tới đúng nguồn gốc của trình phát
  const code = read('js/features/dictation-youtube.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /iframe_api|createElement\(['"]script|\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|\beval\s*\(|new Function/);
  assert.doesNotMatch(code, /postMessage\([^)]*['"]\*['"]/, 'không gửi tin tới mọi nguồn gốc');
  assert.ok(A.sent().every((m) => m.targetOrigin === ORIGIN));
  y.destroy();
});

test('Trình phát YouTube: bắt tay "listening" tới khi có onReady; bỏ tin sai nguồn gốc, sai iframe, không phải JSON; infoDelivery; dừng ở cuối câu theo currentTime và hẹn giờ', () => {
  const A = loadApp({ consent: true });
  const events = [];
  const y = A.Y.create(VID, { onEvent: (k) => events.push(k) });
  y.attach(A.doc.box());
  const listening = () => A.sent().filter((m) => m.event === 'listening');
  assert.equal(listening().length, 1, 'gửi "listening" ngay');
  assert.deepEqual(Object.keys(listening()[0]).sort(), ['channel', 'event', 'id', 'targetOrigin']);
  assert.deepEqual([listening()[0].channel, typeof listening()[0].id], ['widget', 'number']);
  A.clock.advance(1000);
  assert.equal(listening().length, 5, 'lặp lại mỗi 250 ms khi onReady chưa về');
  assert.equal(y.status, 'loading');
  assert.match(stripTags(y.wrap.children[1].innerHTML), /Đang tải trình phát YouTube/);
  // Tin sai nguồn gốc, sai cửa sổ, không phải chuỗi, JSON hỏng, thiếu event: bỏ qua
  A.say({ event: 'onReady' }, { origin: 'https://www.youtube.com' });
  A.say({ event: 'onReady' }, { origin: 'https://evil.example' });
  A.say({ event: 'onReady' }, { source: { postMessage() {} } });
  A.say({ event: 'onReady' }, { source: null });
  A.win.emit('message', { origin: ORIGIN, source: A.player().contentWindow, data: { event: 'onReady' } });
  A.say('{"event":"onReady"');
  A.say('alert(1)');
  A.say(JSON.stringify(['onReady']));
  A.say(JSON.stringify({ info: 1 }));
  assert.equal(y.status, 'loading');
  // onReady: thôi gửi "listening", đăng ký sự kiện như iframe_api
  A.say({ event: 'onReady' });
  assert.equal(y.status, 'ready');
  const readyCmds = funcs(A.sent());
  assert.ok(readyCmds.some((c) => c[0] === 'addEventListener' && c[1] === 'onStateChange'));
  assert.ok(readyCmds.some((c) => c[0] === 'addEventListener' && c[1] === 'onError'));
  assert.ok(readyCmds.some((c) => c[0] === 'addEventListener' && c[1] === 'onPlaybackRateChange'));
  assert.ok(readyCmds.some((c) => c[0] === 'addEventListener' && c[1] === 'onApiChange'));
  assert.ok(readyCmds.some((c) => c[0] === 'getAvailablePlaybackRates'));
  assert.ok(readyCmds.some((c) => c[0] === 'unloadModule' && c[1] === 'captions'));
  assert.ok(readyCmds.some((c) => c[0] === 'unloadModule' && c[1] === 'cc'));
  assert.ok(readyCmds.some((c) => c[0] === 'setOption' && c[1] === 'captions' && c[2] === 'track' && JSON.stringify(c[3]) === '{}'));
  assert.ok(readyCmds.some((c) => c[0] === 'setOption' && c[1] === 'cc' && c[2] === 'track' && JSON.stringify(c[3]) === '{}'));
  const n = listening().length;
  A.clock.advance(2000);
  assert.equal(listening().length, n, 'đã bắt tay: không gửi lại');
  assert.ok(events.includes('ready'));
  // infoDelivery: tốc độ trình phát cho phép, thời lượng; trường sai kiểu bị bỏ
  A.say({ event: 'infoDelivery', info: { availablePlaybackRates: [2, 0.25, 0.5, 'x', -1, 1, 0.75, 1.25, 1.5, 1.75, 1, 99], duration: 212.4, playerState: 'playing', currentTime: 'x' } });
  assert.deepEqual(clone(y.rates), [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  assert.equal(y.duration, 212.4);
  assert.equal(y.state, null, 'playerState không phải số: bỏ');
  // Phát câu [4,8; 7,95) ở 0,8×: tốc độ gần nhất 0,75×, tua rồi phát
  A.sent().length = 0;
  A.player().contentWindow.posted.length = 0;
  let ok;
  y.play(4.8, 7.95, 0.8).then((v) => { ok = v; });
  const playCmds = funcs(A.sent());
  const nonCc = playCmds.filter((c) => c[0] !== 'unloadModule' && c[0] !== 'setOption');
  assert.deepEqual(nonCc, [['setPlaybackRate', 0.75], ['seekTo', 4.8, true], ['playVideo']]);
  assert.ok(playCmds.some((c) => c[0] === 'unloadModule' && c[1] === 'captions'));
  assert.equal(y.playing, true);
  // Tin cũ (vị trí trước lệnh tua) không làm dừng
  A.say({ event: 'infoDelivery', info: { currentTime: 12.3, playerState: 1 } });
  assert.equal(y.playing, true, 'tin cũ bị bỏ');
  assert.ok(!funcs(A.sent()).some((f) => f[0] === 'pauseVideo'));
  // Đang phát từ 4,9: hẹn dừng sau (7,95 − 4,9) / 0,75 giây
  A.say({ event: 'infoDelivery', info: { currentTime: 4.9 } });
  A.clock.advance(Math.floor(((7.95 - 4.9) / 0.75) * 1000) - 50);
  assert.equal(y.playing, true);
  A.clock.advance(100);
  assert.equal(y.playing, false, 'hẹn giờ dự phòng dừng ở cuối câu');
  assert.deepEqual(funcs(A.sent()).at(-1), ['pauseVideo']);
  assert.ok(events.includes('play') && events.includes('stop'));
  // currentTime tới cuối câu thì dừng ngay (không chờ hẹn giờ)
  y.play(10, 12, 1);
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'infoDelivery', info: { currentTime: 10.2 } });
  assert.equal(y.playing, true);
  A.say({ event: 'infoDelivery', info: { currentTime: 11.996 } });
  assert.equal(y.playing, false);
  // Người học bấm dừng trên khung: thôi phát, không gửi lệnh nào thêm; tin dừng cũ ngay sau lệnh phát mới bị bỏ
  y.play(20, 24, 1);
  A.say({ event: 'onStateChange', info: 2 });
  assert.equal(y.playing, true, 'tin dừng cũ (trước khi phát) không cắt câu mới');
  A.say({ event: 'onStateChange', info: 1 });
  const before = funcs(A.sent()).length;
  A.say({ event: 'onStateChange', info: 2 });
  assert.equal(y.playing, false);
  assert.equal(funcs(A.sent()).length, before);
  // Đang tải (3): hẹn giờ dừng chờ tới khi phát tiếp
  y.play(30, 31, 1);
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'onStateChange', info: 3 });
  A.clock.advance(3000);
  assert.equal(y.playing, true, 'đang tải: thời gian chưa trôi');
  A.say({ event: 'infoDelivery', info: { playerState: 1, currentTime: 30.5 } });
  A.clock.advance(520);
  assert.equal(y.playing, false);
  // Tin "đang phát" lặp lại (trình phát vẫn đang phát) không lùi hẹn giờ dừng
  y.play(50, 52, 1);
  A.say({ event: 'infoDelivery', info: { playerState: 1, currentTime: 50.1 } });
  A.clock.advance(1000);
  A.say({ event: 'onStateChange', info: 1 });
  A.clock.advance(950);
  assert.equal(y.playing, false, 'dừng đúng 1,9 giây sau vị trí 50,1');
  // halt(): dừng, gửi pauseVideo khi đang phát
  y.play(40, 45, 1.2);
  assert.deepEqual(funcs(A.sent()).filter((f) => f[0] === 'setPlaybackRate').at(-1), ['setPlaybackRate', 1.25]);
  y.halt();
  assert.equal(y.playing, false);
  assert.deepEqual(funcs(A.sent()).at(-1), ['pauseVideo']);
  return settle().then(() => { assert.equal(ok, true); y.destroy(); });
});

test('Trình phát YouTube: không có onReady sau 10 giây, onError (cấm nhúng, không có video) báo lỗi tiếng Việt kèm Thử lại, Mở trên YouTube; lệnh phát đang chờ trả false, trang không treo', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  let res = 'chưa';
  y.play(1, 3, 1).then((v) => { res = v; });   // chờ onReady
  await settle();
  assert.equal(res, 'chưa');
  A.clock.advance(9999);
  assert.equal(y.status, 'loading');
  A.clock.advance(2);
  await settle();
  assert.equal(res, false, 'lệnh đang chờ trả false');
  assert.deepEqual([y.status, y.error.code], ['error', 'timeout']);
  const st = y.wrap.children[1].innerHTML;
  assert.match(stripTags(st), /chưa sẵn sàng sau 10 giây/);
  assert.match(st, /data-yt-retry/);
  assert.match(st, new RegExp(`href="https://www\\.youtube\\.com/watch\\?v=${VID}" target="_blank" rel="noopener noreferrer"`));
  const n = A.sent().filter((m) => m.event === 'listening').length;
  A.clock.advance(5000);
  const them = A.sent().filter((m) => m.event === 'listening').length - n;
  assert.ok(them >= 1 && them <= 4, `đã báo lỗi vẫn hỏi tiếp nhưng thưa hơn, để mạng chậm tự khỏi (${them} lần trong 5 giây)`);
  // onReady muộn (mạng chậm) gỡ lỗi chờ quá lâu
  A.say({ event: 'onReady' });
  assert.equal(y.status, 'ready');
  // Cấm nhúng (150): tự tải lại một lần (YouTube có lúc từ chối tạm), vẫn bị từ chối thì báo. Lỗi giữ nguyên cả khi có onReady sau đó;
  // Thử lại tải lại iframe, bắt tay lại
  A.say({ event: 'onError', info: 150 });
  assert.deepEqual([y.status, y.error], ['loading', null]);
  A.say({ event: 'onReady' });
  A.say({ event: 'onError', info: 150 });
  assert.deepEqual([y.status, y.error.code], ['error', 150]);
  assert.match(stripTags(y.wrap.children[1].innerHTML), /cấm nhúng/);
  A.say({ event: 'onReady' });
  assert.equal(y.status, 'error');
  assert.equal(await y.play(1, 3, 1), false, 'đang lỗi thì không phát');
  const fr = A.player();
  fr.attrs.src = 'about:blank';
  assert.equal(y.retry(), true);
  assert.equal(new URL(fr.attrs.src).pathname, `/embed/${VID}`);
  assert.deepEqual([y.status, y.error], ['loading', null]);
  A.say({ event: 'onReady' });
  assert.equal(y.status, 'ready');
  // Mã lỗi khác: câu tương ứng; mã lạ vẫn có câu
  for (const [code, re] of [[2, /không hợp lệ/], [5, /HTML5/], [100, /không tồn tại/], [101, /cấm nhúng/], [153, /153/], [999, /lỗi 999/]]) assert.match(A.Y.errorText(code), re, String(code));
  A.say({ event: 'onError', info: 100 });
  assert.match(stripTags(y.wrap.children[1].innerHTML), /đã bị xoá, để riêng tư hoặc không tồn tại/);
  y.destroy();
});

// Thứ tự thật của YouTube (đo bằng video thật, 26/12/2026): onReady về trước, vài chục đến hai trăm mili giây sau iframe mới bắn "load";
// từ đó mọi "listening" chỉ được trả lời "alreadyInitialized", không có onReady lần hai.
test('Trình phát YouTube: "load" bắn sau onReady là của cùng một trang, không được bắt tay lại rồi báo mất mạng', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  A.say({ event: 'initialDelivery', info: { playerState: 5, currentTime: 0 } });
  A.say({ event: 'onReady' });
  await y.play(1, 5, 1);
  A.say({ event: 'onStateChange', info: 1 });
  A.player().dispatch('load');
  assert.deepEqual([y.status, y.playing], ['ready', true], 'câu đang phát không bị bỏ');
  A.say({ event: 'alreadyInitialized' });
  const n = A.sent().filter((m) => m.event === 'listening').length;
  A.clock.advance(1000);
  assert.equal(A.sent().filter((m) => m.event === 'listening').length, n, 'đã có câu trả lời thì thôi hỏi');
  A.clock.advance(20000);
  assert.deepEqual([y.status, y.error], ['ready', null]);
  assert.equal(await y.play(6, 8, 1), true, 'phát tiếp được');
  // Bấm Thử lại: trang nhúng cũ còn kịp trả lời "alreadyInitialized" thì chưa tính; trang mới theo đúng thứ tự trên
  assert.equal(y.retry(), true);
  A.say({ event: 'alreadyInitialized' });
  assert.equal(y.status, 'loading');
  A.say({ event: 'onReady' });
  A.player().dispatch('load');
  A.say({ event: 'alreadyInitialized' });
  A.clock.advance(20000);
  assert.equal(y.status, 'ready');
  y.destroy();
  assert.equal(A.clock.pending, 0);
});

test('Trình phát YouTube: video bị cấm nhúng báo lỗi trước "load" thì giữ đúng lý do, không đổi thành lỗi mạng', () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  for (let k = 0; k < 2; k++) {   // lần đầu tự tải lại
    A.say({ event: 'onReady' });
    A.say({ event: 'onError', info: 150 });
  }
  A.player().dispatch('load');
  A.say({ event: 'alreadyInitialized' });
  A.clock.advance(20000);
  assert.deepEqual([y.status, y.error.code], ['error', 150]);
  y.destroy();
  assert.equal(A.clock.pending, 0);
});

// Đo bằng video thật: cùng một video, có lần mở YouTube trả lỗi 150 rồi tải lại thì phát bình thường.
test('Trình phát YouTube: YouTube tạm từ chối (150) thì tự tải lại một lần và phát tiếp câu đang chờ, người học không thấy lỗi', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  const kinds = [];
  y.on((k) => kinds.push(k));
  y.attach(A.doc.box());
  A.say({ event: 'onReady' });
  y.play(5, 8, 1);
  const n = A.sent().length;
  A.say({ event: 'onError', info: 150 });
  assert.equal(y.status, 'loading');
  A.say({ event: 'onReady' });
  await settle();
  assert.deepEqual(funcs(A.sent().slice(n)).filter((c) => ['seekTo', 'playVideo'].includes(c[0])), [['seekTo', 5, true], ['playVideo']]);
  A.say({ event: 'onStateChange', info: 1 });
  assert.ok(!kinds.includes('error'));
  // Đã phát được rồi thì lần từ chối sau lại được tự tải lại một lần nữa, không lặp mãi
  A.say({ event: 'onError', info: 150 });
  assert.equal(y.status, 'loading');
  A.say({ event: 'onReady' });
  A.say({ event: 'onError', info: 150 });
  assert.deepEqual([y.status, y.error.code], ['error', 150]);
  y.destroy();
  assert.equal(A.clock.pending, 0);
});

test('Trình phát YouTube: mạng chậm, quá 10 giây mới tải xong thì lỗi tự gỡ, kể cả khi chỉ còn "alreadyInitialized"', () => {
  for (const answer of ['onReady', 'alreadyInitialized']) {
    const A = loadApp({ consent: true });
    const y = A.Y.create(VID);
    y.attach(A.doc.box());
    A.clock.advance(10001);
    assert.deepEqual([y.status, y.error.code], ['error', 'timeout']);
    A.player().dispatch('load');
    A.say({ event: answer });
    assert.deepEqual([y.status, y.error], ['ready', null], answer);
    y.destroy();
    assert.equal(A.clock.pending, 0);
  }
});

// Đo bằng video thật: rớt mạng giữa bài thì trình phát kẹt ở "đang tải" (3), không báo onError, và có mạng lại vẫn kẹt. Chỉ tải lại mới hết.
test('Trình phát YouTube: rớt mạng giữa bài (kẹt ở "đang tải") thì nói rõ kèm nút Thử lại; Thử lại hoặc có mạng lại thì phát tiếp đúng câu đó', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  const line = () => String(y.wrap.children[1].innerHTML);
  const last = () => funcs(A.sent()).filter((c) => ['seekTo', 'playVideo', 'setPlaybackRate'].includes(c[0])).slice(-3);
  A.say({ event: 'onReady' });
  A.player().dispatch('load');
  A.say({ event: 'alreadyInitialized' });
  A.say({ event: 'infoDelivery', info: { availablePlaybackRates: [0.5, 0.75, 1] } });
  // Tải lâu vừa phải rồi phát được: không nói gì
  y.play(1, 5, 1);
  A.say({ event: 'onStateChange', info: 3 });
  A.clock.advance(6000);
  assert.equal(line(), '');
  A.say({ event: 'onStateChange', info: 1 });
  A.clock.advance(60000);
  assert.equal(line(), '');
  // Kẹt ở "đang tải"
  y.play(20, 23, 0.75);
  A.say({ event: 'onStateChange', info: 3 });
  A.clock.advance(8001);
  assert.equal(y.slow, true);
  assert.match(stripTags(line()), /tải lâu|mạng/);
  assert.match(line(), /data-yt-retry/);
  assert.equal(y.status, 'ready', 'chưa phải lỗi: tải xong vẫn phát');
  A.say({ event: 'onStateChange', info: 1 });
  assert.deepEqual([y.slow, line()], [false, ''], 'tải xong thì dòng báo tự mất');
  // Đang phát giữa câu mới kẹt
  A.say({ event: 'onStateChange', info: 3 });
  A.clock.advance(8001);
  assert.equal(y.slow, true);
  // Thử lại: tải lại trình phát rồi phát đúng câu đang nghe dở
  assert.equal(y.retry(), true);
  assert.deepEqual([y.status, y.slow], ['loading', false]);
  A.say({ event: 'onReady' });
  A.player().dispatch('load');
  A.say({ event: 'alreadyInitialized' });
  await settle();
  assert.deepEqual(last(), [['setPlaybackRate', 0.75], ['seekTo', 20, true], ['playVideo']]);
  assert.equal(y.playing, true);
  // Kẹt lần nữa, lần này có mạng lại: tự tải lại, không cần bấm. Đang phát bình thường thì có mạng lại không đụng gì
  A.say({ event: 'onStateChange', info: 1 });
  const src = A.player().attrs.src;
  A.player().attrs.src = 'giu';
  A.win.emit('online', {});
  assert.equal(A.player().attrs.src, 'giu');
  A.say({ event: 'onStateChange', info: 3 });
  A.clock.advance(8001);
  A.win.emit('online', {});
  assert.deepEqual([A.player().attrs.src, y.status], [src, 'loading']);
  // Ra lệnh phát mà không chạy (bị chặn tự phát, mạng chậm): cũng có Thử lại; bấm phát trên khung thì chạy đúng câu
  A.say({ event: 'onReady' });
  await settle();
  A.clock.advance(5001);
  assert.equal(y.stalled, true);
  assert.match(line(), /data-yt-retry/);
  A.say({ event: 'onStateChange', info: 1 });
  assert.deepEqual([y.stalled, line(), y.playing], [false, '', true]);
  y.destroy();
  assert.deepEqual([A.clock.pending, A.win.count('online'), A.win.count('message')], [0, 0, 0]);
});

test('Trình phát YouTube: bấm phát ngay trên khung video thì chỉ chạy đúng câu đang chép: nghe tiếp chỗ dừng, tự dừng ở cuối câu, hết câu thì nghe lại từ đầu câu', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  const cmds = (n) => funcs(A.sent().slice(n)).filter((c) => ['seekTo', 'playVideo', 'pauseVideo'].includes(c[0]));
  const state = (v) => A.say({ event: 'onStateChange', info: v });
  const at = (t) => A.say({ event: 'infoDelivery', info: { currentTime: t } });
  A.say({ event: 'onReady' });
  state(5);
  y.setRange({ from: 10, stopAt: 14, rate: 1 });
  // Chưa nghe lần nào, bấm phát trên khung (video đang ở 0:00): vào đúng câu
  let n = A.sent().length;
  state(3); state(1);
  await settle();
  assert.deepEqual(cmds(n), [['seekTo', 10, true], ['playVideo']]);
  state(3); state(1); at(10.1);
  assert.equal(y.playing, true);
  // Đang nghe thì bấm dừng trên khung, rồi bấm phát tiếp: chạy tiếp từ chỗ đó, không tua, và vẫn tự dừng ở cuối câu
  at(12); state(2);
  assert.equal(y.playing, false);
  A.clock.advance(5000);
  n = A.sent().length;
  state(1);
  await settle();
  assert.equal(y.playing, true, 'Nhịp biết video đang chạy lại');
  assert.deepEqual(cmds(n), [], 'nghe tiếp, không nhảy về đầu câu');
  A.clock.advance(1900);
  assert.deepEqual(cmds(n), []);
  A.clock.advance(200);
  assert.deepEqual(cmds(n), [['pauseVideo']], 'tự dừng ở cuối câu dù người học bấm phát trên khung');
  // Tin "đang phát" gửi trước khi lệnh dừng tới nơi: không được hiểu là người học bấm phát
  n = A.sent().length;
  state(1); at(14.05);
  await settle();
  assert.deepEqual([cmds(n), y.playing], [[], false]);
  state(2);
  // Đã hết câu, bấm phát trên khung: nghe lại câu này từ đầu, không chạy sang câu sau
  n = A.sent().length;
  state(1);
  await settle();
  assert.deepEqual(cmds(n), [['seekTo', 10, true], ['playVideo']]);
  // Sang câu khác: khoảng đổi theo. Bỏ khoảng (màn giới thiệu, Đánh dấu câu) thì khung chạy tự do
  y.halt(); state(2);
  y.setRange({ from: 20, stopAt: 22, rate: 1 });
  n = A.sent().length;
  state(1);
  await settle();
  assert.deepEqual(cmds(n), [['seekTo', 20, true], ['playVideo']]);
  y.halt(); state(2);
  y.setRange(null);
  n = A.sent().length;
  state(1); at(21); A.clock.advance(10000);
  assert.deepEqual([cmds(n), y.playing], [[], false]);
  y.destroy();
  assert.equal(A.clock.pending, 0);
});

test('Trình phát YouTube: onReady lặp lại sau "load" lúc đang nghe câu: video bị dừng, không để chạy tự do qua cuối câu', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  const cmds = (n) => funcs(A.sent().slice(n)).filter((c) => ['seekTo', 'playVideo', 'pauseVideo'].includes(c[0]));
  A.say({ event: 'onReady' });
  A.say({ event: 'onStateChange', info: 5 });
  y.play(10, 12, 1);
  await settle();
  A.say({ event: 'onStateChange', info: 1 });
  assert.equal(y.playing, true);
  const n = A.sent().length;
  A.player().dispatch('load');   // "load" tới lúc đang nghe: Nhịp hỏi lại xem còn là trang cũ không
  A.say({ event: 'onReady' });   // và nhận onReady (thay vì alreadyInitialized)
  A.clock.advance(5000);
  assert.deepEqual([y.playing, cmds(n)], [false, [['pauseVideo']]], 'đã quên câu thì phải dừng video, không để nó chạy qua cuối câu');
  y.destroy();
});

test('Trình phát YouTube: báo lỗi 150 giả (trình phát vẫn phát được) rồi người học bấm phát trên khung: vẫn chỉ chạy trong câu và tự dừng', async () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  const cmds = (n) => funcs(A.sent().slice(n)).filter((c) => ['seekTo', 'playVideo', 'pauseVideo'].includes(c[0]));
  const state = (v) => A.say({ event: 'onStateChange', info: v });
  A.say({ event: 'onReady' });
  state(5);
  y.setRange({ from: 10, stopAt: 14, rate: 1 });
  A.say({ event: 'onError', info: 150 });   // lần một: tự tải lại
  A.say({ event: 'onReady' });
  state(5);
  A.say({ event: 'onError', info: 150 });   // lần hai: báo lỗi
  assert.deepEqual([y.status, y.error.code], ['error', 150]);
  const n = A.sent().length;
  state(1);                                  // nhưng trình phát chạy thật
  await settle();
  assert.deepEqual([y.status, y.error], ['ready', null], 'tin "đang phát" là bằng chứng trang dùng được: lỗi giả được gỡ');
  assert.deepEqual(cmds(n), [['seekTo', 10, true], ['playVideo']], 'vào đúng câu');
  A.say({ event: 'infoDelivery', info: { currentTime: 10.2 } });
  A.say({ event: 'infoDelivery', info: { currentTime: 11 } });
  A.clock.advance(4000);
  assert.deepEqual(cmds(n).at(-1), ['pauseVideo'], 'tự dừng ở cuối câu');
  y.destroy();
});

test('Trình phát YouTube: huỷ gỡ listener message, mọi hẹn giờ, iframe; tin đến sau khi huỷ không làm gì', () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  const box = A.doc.box();
  y.attach(box);
  A.say({ event: 'onReady' });
  y.play(1, 5, 1);
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'infoDelivery', info: { currentTime: 1.2 } });
  assert.ok(A.clock.pending > 0, 'đang có hẹn giờ dừng');
  assert.equal(A.win.count('message'), 1);
  y.destroy();
  assert.equal(A.win.count('message'), 0, 'gỡ listener message');
  assert.equal(A.clock.pending, 0, 'không còn hẹn giờ nào');
  assert.ok(!box.children.length, 'iframe bị gỡ khỏi trang');
  assert.deepEqual([y.playing, y.status, y.destroyed()], [false, 'idle', true]);
  assert.doesNotThrow(() => A.say({ event: 'onReady' }));
  assert.equal(y.attach(box), false);
  y.destroy();   // gọi lại không lỗi
  // Huỷ khi đang chờ onReady: hẹn giờ bắt tay cũng bị gỡ
  const z = A.Y.create(VID);
  z.attach(A.doc.box());
  assert.ok(A.clock.pending >= 2);
  z.destroy();
  assert.equal(A.clock.pending, 0);
  assert.equal(A.win.count('message'), 0);
});

test('Trình phát YouTube: qua lần vẽ lại trang, iframe được đỗ ngoài vùng trang bằng moveBefore (không tải lại); không có moveBefore thì bắt tay lại', () => {
  // Có moveBefore (Chrome, Edge 133+)
  let A = loadApp({ consent: true });
  let y = A.Y.create(VID);
  const b1 = A.doc.box();
  y.attach(b1);
  A.say({ event: 'onReady' });
  assert.equal(y.park(), true);
  assert.equal(y.wrap.parentNode.className, 'dict-yt-park');
  assert.equal(y.wrap.parentNode.hidden, true);
  assert.equal(y.shown(), false, 'đang đỗ: không phát (hình phải hiện)');
  b1.remove();   // trang vẽ lại: khung cũ bị bỏ
  const b2 = A.doc.box();
  y.attach(b2);
  assert.equal(y.wrap.parentNode, b2);
  assert.equal(y.wrap.moved, 2);
  assert.equal(y.status, 'ready', 'không tải lại: vẫn sẵn sàng, không bắt tay lại');
  assert.equal(y.shown(), true);
  // Không có moveBefore: khung bị gỡ theo trang cũ, gắn lại thì iframe tải lại → bắt tay lại, lệnh phát chờ onReady
  y.destroy();
  A = loadApp({ consent: true, moveBefore: false });
  y = A.Y.create(VID);
  const c1 = A.doc.box();
  y.attach(c1);
  A.say({ event: 'onReady' });
  assert.equal(y.park(), false);
  c1.remove();
  const c2 = A.doc.box();
  y.attach(c2);
  assert.equal(y.status, 'loading');
  let played = null;
  y.play(2, 4, 1).then((v) => { played = v; });
  assert.ok(!funcs(A.sent()).some((f) => f[0] === 'playVideo'), 'chờ trình phát mới sẵn sàng');
  A.player().dispatch('load');
  A.say({ event: 'onReady' });
  assert.deepEqual(funcs(A.sent()).filter((c) => c[0] !== 'unloadModule' && c[0] !== 'setOption').slice(-3), [['setPlaybackRate', 1], ['seekTo', 2, true], ['playVideo']]);
  // iframe tự tải lại (load khi đang sẵn sàng, trang nhúng mới trả lời onReady): câu đang phát bỏ, đăng ký sự kiện lại
  assert.equal(y.playing, true);
  const truoc = A.sent().length;
  A.player().dispatch('load');
  A.say({ event: 'onReady' });
  assert.deepEqual([y.status, y.playing], ['ready', false]);
  assert.ok(funcs(A.sent().slice(truoc)).some((f) => f[0] === 'addEventListener' && f[1] === 'onStateChange'), 'trang nhúng mới phải được đăng ký sự kiện');
  y.destroy();
  return settle().then(() => assert.equal(played, true));
});

test('Trình phát YouTube: giao diện như <video> cho Đánh dấu câu (currentTime ước tính, đặt = tua, paused, duration, timeupdate), phát liền, tốc độ gần nhất', () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.attach(A.doc.box());
  A.say({ event: 'onReady' });
  A.say({ event: 'infoDelivery', info: { duration: 95.5, availablePlaybackRates: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] } });
  const m = y.media;
  assert.deepEqual([m.paused, m.duration, m.currentTime], [true, 95.5, 0]);
  const ticks = [];
  const fn = (e) => ticks.push(e.currentTime);
  m.addEventListener('timeupdate', fn);
  y.playAll(0);
  assert.deepEqual(funcs(A.sent()).filter((c) => c[0] !== 'unloadModule' && c[0] !== 'setOption').slice(-2), [['seekTo', 0, true], ['playVideo']]);
  assert.equal(m.paused, false);
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'infoDelivery', info: { currentTime: 3 } });
  A.clock.advance(600);
  assert.ok(Math.abs(m.currentTime - 3.6) < 0.01, `ước tính ${m.currentTime}`);
  assert.ok(ticks.length >= 3, 'báo thời gian khi đang phát');
  A.clock.advance(5000);
  assert.ok(Math.abs(m.currentTime - 4.5) < 0.01, 'ước tính không vượt quá 1,5 giây từ lần nhận gần nhất');
  m.currentTime = 10;
  assert.deepEqual(funcs(A.sent()).at(-1), ['seekTo', 10, true]);
  y.halt();
  assert.equal(m.paused, true);
  const k = ticks.length;
  A.clock.advance(2000);
  assert.equal(ticks.length, k, 'dừng thì thôi báo');
  m.removeEventListener('timeupdate', fn);
  // nearestRate: mức gần nhất, cách đều lấy mức chậm hơn, chưa có danh sách thì 1
  const R = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  assert.deepEqual([0.6, 0.8, 1, 1.2, 0.625, 3, -1, 'x'].map((x) => A.Y.nearestRate(x, R)), [0.5, 0.75, 1, 1.25, 0.5, 2, 1, 1]);
  assert.equal(A.Y.nearestRate(0.6, []), 1);
  assert.equal(A.Y.nearestRate(0.6, [1]), 1);
  y.destroy();
});

// ---------- Trang #/dictation/:id với bài YouTube ----------
function fakeCtx(state, { params = {}, query = {} } = {}) {
  const handlers = [], cleanups = [];
  const ctx = {
    params, query, get state() { return state; }, rerenders: 0, navigated: null, handlers, cleanups,
    on(ev, sel, fn, opts) { handlers.push({ ev, sel, fn, opts }); },
    cleanup(fn) { cleanups.push(fn); },
    rerender() { ctx.rerenders += 1; },
    navigate(p) { ctx.navigated = p; },
    setQuery(o) { ctx.q = o; },
    fire(ev, sel, el = {}) {
      const hs = handlers.filter((x) => x.ev === ev && x.sel === sel);
      assert.ok(hs.length, `có xử lý ${ev} ${sel}`);
      for (const h of hs) h.fn({ target: el, preventDefault() {}, key: el.key }, el);
    },
    /** Như router trước khi vẽ lại: chạy các hàm dọn. */
    clean() { for (const f of cleanups.splice(0)) f(); },
  };
  return ctx;
}
const fakeRoot = (map = {}) => ({ querySelector: (s) => map[s] || null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {}, contains: () => true });
const SEGS = [{ start: 1, end: 3.5, text: 'Welcome back to our weekly team update.' }, { start: 4, end: 7, text: 'Today we will review the new travel policy.' }, { start: 7.5, end: 10, text: 'Please submit your receipts by Friday.' }];

test('Trang #/dictation/:id với bài YouTube: index.html báo cần Nhip.cmd; chưa đồng ý có dòng xin phép; đồng ý thì khung nhúng, chép, nhích mốc, Đánh dấu câu như bài có tệp; rời trang gỡ hết', async () => {
  // Mở bằng index.html: không chép được, không tạo iframe
  let A = loadApp({ server: false, consent: true });
  let P = A.T.dictationPage;
  let rec = A.T.dictations.add(A.state, { title: 'Họp tuần (YouTube)', source: { kind: 'youtube' }, media: { kind: 'video', videoId: VID }, segments: SEGS });
  let page = A.T.registry.pages().find((p) => p.id === 'dictation');
  let out = String(page.render({ params: { id: rec.id }, query: {}, state: A.state }));
  assert.match(stripTags(out), /Video YouTube chỉ phát được khi mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  assert.match(out, /type="submit" data-which="all" disabled/);
  assert.equal(P.playable(rec), false);
  page.mount(fakeRoot(), fakeCtx(A.state, { params: { id: rec.id } }));
  assert.equal(A.iframes().length, 0);
  // Nhip.cmd, chưa đồng ý: dòng xin phép, bấm Đồng ý thì lưu và vẽ lại
  A = loadApp({ server: true, consent: false });
  P = A.T.dictationPage;
  rec = A.T.dictations.add(A.state, { title: 'Họp tuần (YouTube)', source: { kind: 'youtube' }, media: { kind: 'video', videoId: VID }, segments: SEGS });
  page = A.T.registry.pages().find((p) => p.id === 'dictation');
  out = String(page.render({ params: { id: rec.id }, query: {}, state: A.state }));
  assert.match(stripTags(out), /Trang này sẽ tải trình phát của YouTube; Google thấy địa chỉ IP của bạn\./);
  assert.doesNotMatch(out, /data-player/);
  assert.match(out, /chip">.*YouTube/s);
  let c = fakeCtx(A.state, { params: { id: rec.id } });
  page.mount(fakeRoot(), c);
  c.fire('click', '[data-yt-consent]');
  assert.equal(A.state.settings.dictation.youtubeConsent, true);
  assert.equal(c.rerenders, 1);
  assert.equal(A.iframes().length, 0, 'đồng ý xong mới vẽ lại rồi mới tạo iframe');
  // Đã đồng ý: màn giới thiệu có khung nhúng; không có "Hiện hình" (hình YouTube luôn hiện); có Đánh dấu câu, dịch mốc
  c.clean();
  out = String(page.render({ params: { id: rec.id }, query: {}, state: A.state }));
  assert.match(out, /class="dict-player dict-player--yt" data-player/);
  assert.doesNotMatch(out, /name="showVideo"/);
  assert.match(out, /data-action="mark"/);
  assert.match(out, /data-shift-all="-0\.5"/);
  assert.match(stripTags(out), /luôn hiện hình.*tắt đi để không lộ đáp án.*0,8× thành 0,75×/);
  assert.equal(P.playable(rec), true);
  const box1 = A.doc.box();
  c = fakeCtx(A.state, { params: { id: rec.id } });
  page.mount(fakeRoot({ '[data-player]': box1 }), c);
  assert.equal(A.iframes().length, 1);
  assert.ok(box1.children.length === 1 && box1.children[0].className === 'dict-yt');
  A.say({ event: 'onReady' });
  A.say({ event: 'infoDelivery', info: { availablePlaybackRates: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2], duration: 60 } });
  // Bắt đầu chép: màn một câu
  assert.ok(P.begin(rec, 'all'));
  c.clean();   // router: dọn trước khi vẽ lại → khung đỗ ngoài vùng trang
  assert.equal(P.player.yt.shown(), false);
  box1.remove();
  out = String(page.render({ params: { id: rec.id }, query: { i: '0' }, state: A.state }));
  assert.match(out, /class="dict-player dict-player--yt" data-player/);
  assert.doesNotMatch(out, /data-action="toggle-video"/);
  assert.match(out, /data-action="replay"/);
  assert.match(out, /data-action="back"/);
  assert.match(out, /class="dict-nudge"/, 'nhích mốc từng câu như bài có tệp');
  const box2 = A.doc.box();
  const input = { value: '', addEventListener() {} };
  c = fakeCtx(A.state, { params: { id: rec.id }, query: { i: '0' } });
  page.mount(fakeRoot({ '[data-player]': box2, '[data-typed]': input }), c);
  assert.equal(A.iframes().length, 1, 'cùng một iframe (không tạo lại)');
  assert.equal(box2.children[0], P.player.yt.wrap);
  await new Promise((r) => setTimeout(r, 90));   // câu mới tự phát một lần
  assert.deepEqual(funcs(A.sent()).filter((c) => c[0] !== 'unloadModule' && c[0] !== 'setOption').slice(-3), [['setPlaybackRate', 1], ['seekTo', 0.8, true], ['playVideo']]);
  assert.deepEqual(clone(P.player.yt.range), { from: 0.8, stopAt: 3.45, rate: 1 }, 'khung video chỉ được chạy trong câu đang chép');
  // Nghe lại, nghe chậm (0,8× → 0,75×), lùi 2 giây
  c.fire('click', '[data-action="replay"]');
  await settle();
  assert.deepEqual(funcs(A.sent()).at(-1), ['playVideo']);
  c.fire('click', '[data-action="slow"]', { });
  await settle();
  assert.ok(funcs(A.sent()).some((f) => f[0] === 'setPlaybackRate' && f[1] === 0.75));
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'infoDelivery', info: { currentTime: 1 } });
  A.say({ event: 'infoDelivery', info: { currentTime: 3 } });
  c.fire('click', '[data-action="back"]');
  await settle();
  assert.deepEqual(funcs(A.sent()).filter((f) => f[0] === 'seekTo').at(-1), ['seekTo', 1, true], 'lùi 2 giây từ vị trí trình phát báo');
  // Kiểm tra: chấm như cũ, không có "Nghe lại, hiện phụ đề" (không có <track> cho iframe)
  P.setTyped('welcome back to our weekly team update');
  P.check(rec);
  out = String(page.render({ params: { id: rec.id }, query: { i: '0' }, state: A.state }));
  assert.match(stripTags(out), /100% từ đúng/);
  assert.doesNotMatch(out, /Nghe lại, hiện phụ đề/);
  assert.equal(A.state.dictations[0].progress[0].tries, 1);
  // Nhích mốc: ghi vào overrides như bài có tệp
  c.fire('click', '[data-nudge]', { dataset: { nudge: 'end:0.2' } });
  assert.equal(A.state.dictations[0].overrides[0].end, 3.7);
  // Đánh dấu câu: thời gian từ trình phát YouTube, Space đánh dấu
  P.run = null;
  c.clean();
  c = fakeCtx(A.state, { params: { id: rec.id } });
  page.mount(fakeRoot({ '[data-player]': A.doc.box() }), c);
  c.fire('click', '[data-action="mark"]');
  out = String(page.render({ params: { id: rec.id }, query: {}, state: A.state }));
  assert.match(out, /Đánh dấu câu/);
  assert.match(out, /class="dict-player dict-player--yt" data-player/);
  c.clean();
  const timeEl = { textContent: '' };
  c = fakeCtx(A.state, { params: { id: rec.id } });
  page.mount(fakeRoot({ '[data-player]': A.doc.box(), '[data-time]': timeEl }), c);
  assert.equal(P.player.yt.range, null, 'màn Đánh dấu câu: video chạy tự do');
  c.fire('click', '[data-action="mark-start"]');
  await settle();
  assert.deepEqual(funcs(A.sent()).filter((c) => c[0] !== 'unloadModule' && c[0] !== 'setOption').slice(-2), [['seekTo', 0, true], ['playVideo']]);
  A.say({ event: 'onStateChange', info: 1 });
  A.say({ event: 'infoDelivery', info: { currentTime: 1.05 } });
  assert.equal(timeEl.textContent, '0:01,1', 'đồng hồ của màn Đánh dấu câu theo trình phát YouTube');
  c.fire('click', '[data-action="mark-toggle"]');
  assert.equal(P.player.yt.playing, false);
  // Rời trang: gỡ listener message, hẹn giờ, iframe
  c.clean();
  page.unmount();
  assert.equal(A.win.count('message'), 0);
  assert.equal(P.player.yt, null);
  assert.ok(!A.player().parentNode || !A.player().isConnected, 'iframe không còn trong tài liệu');
  assert.equal(A.fetched.length, 0, 'không fetch');
});

// ---------- Trang #/dictation/new: nguồn "Từ YouTube" ----------
const TRANSCRIPT = '0:01\nGood morning, everyone, and welcome to the quarterly planning meeting.\n0:06\nToday I want to talk about three things.\n0:09\nFirst, our sales numbers for the last quarter.\n0:13\nSecond, the new office layout that starts next month.\n0:17\nAnd third, how we will train the new team.\n';

test('Trang #/dictation/new: "Từ YouTube" (index.html: cần Nhip.cmd); dán địa chỉ, xin phép, xem trước, dán "Show transcript", nghe thử, tạo bài source youtube; nhờ trợ lý chỉ gửi mã + lời thoại', async () => {
  // index.html: thẻ YouTube chỉ báo cần Nhip.cmd
  let A = loadApp({ server: false });
  let N = A.T.dictationNew;
  let page = A.T.registry.pages().find((p) => p.id === 'dictation-new');
  N.reset();
  let out = String(page.render({ params: {}, query: {}, state: A.state }));
  assert.match(out, /data-src="youtube" aria-pressed="false"/);
  N.setSource('youtube');
  out = String(page.render({ params: {}, query: {}, state: A.state }));
  assert.match(stripTags(out), /Video YouTube chỉ dùng được khi mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  assert.doesNotMatch(out, /data-yt-input/);
  // Nhip.cmd
  A = loadApp({ server: true, consent: false });
  N = A.T.dictationNew;
  page = A.T.registry.pages().find((p) => p.id === 'dictation-new');
  N.reset();
  N.deps.server = () => true;
  const uploads = [];
  N.deps.upload = async (f, o) => { uploads.push({ name: f.name, text: f.text, size: f.size, ...o }); return { ok: true, id: o.id || null }; };
  N.deps.putFile = async () => { throw new Error('YouTube: không lưu tệp nào'); };
  const c = fakeCtx(A.state);
  const st = () => N.state();
  page.mount(fakeRoot(), c);
  c.fire('click', '[data-src]', { dataset: { src: 'youtube' } });
  assert.equal(st().source, 'youtube');
  out = String(page.render(c));
  assert.match(out, /data-yt-input/);
  assert.match(stripTags(out), /chỉ lưu mã video và lời thoại bạn dán; không tải video hay phụ đề/);
  assert.doesNotMatch(out, /data-media-input/, 'thẻ YouTube không có ô chọn tệp');
  // Địa chỉ sai rồi đúng
  assert.equal(N.setYoutube('https://vimeo.com/123'), false);
  assert.match(st().ytError, /Không nhận ra mã video/);
  c.fire('click', '[data-yt-use]');   // ô trống (root giả): báo lỗi, không tạo gì
  assert.equal(st().media, null);
  const field = { value: `https://www.youtube.com/watch?v=${VID}&t=42s` };
  c.handlers.length = 0;
  page.mount(fakeRoot({ '[data-yt-input]': field }), c);
  c.fire('click', '[data-yt-use]');
  assert.deepEqual(clone(st().media).videoId, VID);
  assert.equal(st().media.kind, 'youtube');
  assert.equal(st().ytError, '');
  out = String(page.render(c));
  assert.match(stripTags(out), new RegExp(`YouTube ${VID}`));
  assert.match(out, /Trang này sẽ tải trình phát của YouTube; Google thấy địa chỉ IP của bạn\./);
  assert.match(out, new RegExp(`href="https://www\\.youtube\\.com/watch\\?v=${VID}" target="_blank" rel="noopener noreferrer"`));
  assert.equal(A.iframes().length, 0, 'chưa đồng ý: chưa có iframe');
  c.fire('click', '[data-yt-consent]');
  assert.equal(A.state.settings.dictation.youtubeConsent, true);
  out = String(page.render(c));
  assert.match(out, /class="dict-new__preview is-youtube" data-preview/);
  const prev = A.doc.box();
  c.clean();
  c.handlers.length = 0;
  page.mount(fakeRoot({ '[data-preview]': prev }), c);
  assert.equal(A.iframes().length, 1);
  assert.equal(prev.children[0].className, 'dict-yt');
  A.say({ event: 'onReady' });
  // Bước 2: hướng dẫn lấy "Show transcript"; lời thoại có mốc
  assert.equal(N.go(2), true);
  out = String(page.render(c));
  assert.match(stripTags(out), /Hiện bản chép lời \(Show transcript\)/);
  assert.equal(N.setSubtitleText(TRANSCRIPT), true);
  assert.equal(st().sub.loaded.format, 'ytpaste');
  assert.equal(st().analysis.segments.length, 5);
  // Lời thoại không mốc: cần thời lượng video, trình phát báo thì phân tích được
  assert.equal(N.setSubtitleText('Good morning everyone.\nToday I want to talk about three things.'), false);
  assert.match(st().subError, /Show transcript/);
  A.say({ event: 'infoDelivery', info: { duration: 40 } });
  assert.equal(st().media.duration, 40);
  assert.ok(st().analysis && st().analysis.segments.length === 2, 'có thời lượng thì chia theo độ dài chữ');
  assert.equal(N.setSubtitleText(TRANSCRIPT), true);
  // Bước 3: nghe thử một câu bằng trình phát nhúng
  assert.equal(N.go(3), true);
  out = String(page.render(c));
  assert.match(out, /class="dict-new__preview is-youtube" data-preview/);
  st().open.add(1);
  c.clean();
  c.handlers.length = 0;
  page.mount(fakeRoot({ '[data-preview]': A.doc.box() }), c);
  c.fire('click', '[data-play-sent]', { dataset: { playSent: '1:1' } });
  await settle();
  assert.deepEqual(funcs(A.sent()).slice(-3), [['setPlaybackRate', 1], ['seekTo', 5.8, true], ['playVideo']]);
  // Bước 4: tên, tạo bài YouTube (không lưu tệp nào)
  assert.equal(N.go(4), true);
  st().title = 'Họp quý (YouTube)';
  out = stripTags(String(page.render(c)));
  assert.match(out, /Gửi mã video, lời thoại cho trợ lý/);
  assert.match(out, /mã video, lời thoại bạn dán \(không có video\)/);
  // Nhờ trợ lý: chỉ lời thoại + câu đã tách (mã video trong .json), không có video
  const inbox = await N.sendToAssistant();
  assert.deepEqual(uploads.map((u) => u.name), ['phu-de-dan.txt', 'hop-quy-youtube-cau.json']);
  for (const u of uploads) assert.deepEqual([u.target, u.kind, u.title], ['inbox', 'dictation', 'Họp quý (YouTube)']);
  assert.match(uploads[0].note, new RegExp(`mã video ${VID}, không có video`));
  const manifest = JSON.parse(uploads[1].text);
  assert.deepEqual(manifest.youtube, { videoId: VID, url: `https://www.youtube.com/watch?v=${VID}` });
  assert.equal(manifest.media, undefined);
  assert.equal(manifest.groups[0].sentences[0].text, 'Good morning, everyone, and welcome to the quarterly planning meeting.');
  assert.equal(uploads[0].text, TRANSCRIPT);
  assert.match(inbox.prompt, new RegExp(`dictation import --youtube ${VID}`));
  assert.match(inbox.prompt, /Không tải video hay phụ đề từ YouTube/);
  uploads.length = 0;
  const made = await N.create();
  assert.equal(made.length, 1);
  assert.deepEqual(uploads, [], 'tạo bài YouTube không gửi tệp nào');
  const d = A.state.dictations[0];
  assert.deepEqual([d.title, d.source.kind, clone(d.media)], ['Họp quý (YouTube)', 'youtube', { kind: 'video', videoId: VID }]);
  assert.deepEqual(clone(d.segments.map((x) => x.text)), TRANSCRIPT.split('\n').filter((l) => l && !/^\d/.test(l)));
  assert.ok(d.segments.every((x) => x.start < x.end));
  assert.equal(c.navigated, `/dictation/${d.id}`);
  assert.equal(st().media, null, 'tạo xong thì trang về trạng thái đầu');
  page.unmount();
  assert.equal(A.win.count('message'), 0, 'rời trang gỡ trình phát xem trước');
  assert.equal(A.fetched.length, 0);
});

// ---------- Cài đặt, dữ liệu ----------
test('Cài đặt → Chép chính tả: công tắc "Cho phép nhúng YouTube" (Nhip.cmd); youtubeConsent chỉ lưu khi bật, giá trị hỏng bị bỏ', () => {
  const A = loadApp({ server: true, files: [...PAGE_FILES.slice(0, -5), 'js/features/shared/views.js', 'js/features/shared/forms.js', 'js/features/settings.js', 'js/features/dictation-youtube.js'] });
  A.T.ui.canSpeak = () => false;
  const page = A.T.registry.pages().find((p) => p.id === 'settings');
  const part = () => { const o = String(page.render({ state: A.state, query: {} })); const i = o.indexOf('id="chep-chinh-ta"'); return o.slice(i, o.indexOf('</section>', i)); };
  assert.match(part(), /<input type="checkbox" data-dictation-opt="youtubeConsent" aria-describedby="dc-yt-note"> Cho phép nhúng YouTube/);
  assert.match(stripTags(part()), /Google thấy địa chỉ IP của bạn/);
  A.state.settings.dictation.youtubeConsent = true;
  assert.match(part(), /data-dictation-opt="youtubeConsent" aria-describedby="dc-yt-note" checked>/);
  delete A.T.storage.mode;
  assert.match(stripTags(part()), /chỉ có khi mở Nhịp bằng biểu tượng Nhịp TOEIC/);
  assert.doesNotMatch(part(), /data-dictation-opt/);
  // Kho dữ liệu: chỉ giữ true; mặc định không có trường (cài đặt cũ giữ nguyên hình)
  const S = A.T.store;
  assert.equal('youtubeConsent' in S.defaults().settings.dictation, false);
  assert.equal(S.migrate({ version: 4, settings: { dictation: { youtubeConsent: true } } }).settings.dictation.youtubeConsent, true);
  for (const v of [false, 'true', 1, null]) assert.equal('youtubeConsent' in S.migrate({ version: 4, settings: { dictation: { youtubeConsent: v } } }).settings.dictation, false, String(v));
  A.Y.setConsent(true);
  assert.equal(A.state.settings.dictation.youtubeConsent, true);
  A.Y.setConsent(false);
  assert.equal('youtubeConsent' in A.state.settings.dictation, false);
  // index.html nạp tệp mới đúng một lần, ở cuối nhóm features sau các tệp chép chính tả (trước app.js); tính năng thêm sau
  // (vd. js/features/mw.js) có thể đứng giữa tệp này và app.js nên không đòi nó là tệp áp chót
  const html = read('index.html');
  const srcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(srcs.filter((s) => s === 'js/features/dictation-youtube.js').length, 1);
  const at = srcs.indexOf('js/features/dictation-youtube.js');
  assert.ok(at > srcs.indexOf('js/features/dictation-new.js') && at > srcs.indexOf('js/features/mock-new.js') && at < srcs.indexOf('js/app.js'));
  assert.ok(srcs.slice(at + 1, -1).every((s) => s.startsWith('js/features/')), 'sau tệp này chỉ còn tệp của nhóm features rồi tới app.js');
});

// ---------- SQLite (Nhip.cmd): bài YouTube và lựa chọn đồng ý lưu nguyên khối JSON ----------
let sqliteOk = true;
try { await import('node:sqlite'); } catch { sqliteOk = false; }
test('SQLite: bài YouTube (source youtube, media.videoId, mốc sửa, tiến độ) và settings.dictation.youtubeConsent lưu, dựng lại đúng', { skip: sqliteOk ? false : 'Node chưa có node:sqlite' }, async () => {
  const db = await import('../lib/db.mjs');
  const A = loadApp({ consent: true, files: PAGE_FILES.slice(0, 25) });
  const s = A.state;
  const rec = A.T.dictations.add(s, { title: 'Họp tuần (YouTube)', source: { kind: 'youtube' }, media: { kind: 'video', videoId: VID }, segments: SEGS });
  A.T.dictations.setOverride(s, rec.id, 0, { end: 3.7 });
  A.T.dictations.setProgress(s, rec.id, 1, { score: 0.8, wrong: ['policy'], at: '2026-10-02T10:00:00.000Z' });
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-yt-db-'));
  let h = null;
  try {
    h = await db.openDb(path.join(dir, 'nhip.db'));
    db.importState(h, clone(s));
    const back = JSON.parse(db.assembleState(h).body);
    assert.deepEqual(back.dictations, clone(s.dictations));
    assert.deepEqual([back.dictations[0].source.kind, back.dictations[0].media, back.settings.dictation.youtubeConsent], ['youtube', { kind: 'video', videoId: VID }, true]);
    // Ghi từng bản ghi (như trang gửi khi sửa): put một bài YouTube mới
    const more = clone(rec);
    more.id = 'd_moi';
    more.title = 'Bài YouTube thứ hai';
    db.applyOps(h, [{ op: 'put', coll: 'dictations', id: more.id, value: more }]);
    assert.deepEqual(JSON.parse(db.assembleState(h).body).dictations.map((d) => [d.id, d.media.videoId]), [[rec.id, VID], ['d_moi', VID]]);
  } finally {
    try { if (h) h.db.close(); } catch { /* đã đóng */ }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

// ---------- Nội dung lớp: schema, validator, đồng bộ ----------
function checkTmp(sessions) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nhip-yt-check-'));
  try {
    for (const [id, x] of Object.entries(sessions)) {
      fs.mkdirSync(path.join(base, id));
      fs.writeFileSync(path.join(base, id, 'session.json'), JSON.stringify(x.json));
      fs.writeFileSync(path.join(base, id, 'lesson.md'), x.lesson ?? 'x');
    }
    return check(loadAll(base));
  } finally { fs.rmSync(base, { recursive: true, force: true }); }
}

test('Validator, đồng bộ: "source": "youtube" với "media": { "videoId" } (không tệp) hoặc "youtubeId" cũ; mã sai, hai mã khác nhau, kèm tệp là lỗi; videoId mà nguồn khác là lưu ý', () => {
  const seg = (start, end, text = 'Welcome back to the show.') => ({ start, end, text });
  const run = (...dictations) => checkTmp({ '2026-10-09-yt': { json: { date: '2026-10-09', title: 'Chép YouTube', dictations } } })[0];
  const at = (list, i) => list.filter((x) => x.msg.startsWith(`/dictations/${i}`)).map((x) => x.msg).join(' | ');
  const ok = { id: 'ct-yt', title: 'Video YouTube', source: 'youtube', media: { videoId: VID }, segments: [seg(0.5, 2.9), seg(3.1, 5.6)] };
  let e = run(ok, { ...ok, id: 'ct-yt-cu', media: undefined, youtubeId: VID });
  assert.deepEqual([e.errors, e.warnings].map((l) => l.map((x) => x.msg)), [[], []]);
  e = run({ ...ok, media: { videoId: 'abc' } }, { ...ok, id: 'ct-2', media: { videoId: 'javascript:al' } });
  assert.match(at(e.errors, 0), /media\/videoId: phải là mã video YouTube 11 ký tự/);
  assert.match(at(e.errors, 1), /media\/videoId: phải là mã video YouTube 11 ký tự/);
  e = run({ ...ok, media: {} }, { ...ok, id: 'ct-2', youtubeId: 'zzzzzzzzzzz' }, { ...ok, id: 'ct-3', media: { videoId: VID, path: 'tai-lieu/x/a.mp3' } },
    { ...ok, id: 'ct-4', media: { videoId: VID, tts: true } }, { ...ok, id: 'ct-5', segments: [{ text: 'Thiếu mốc.' }] });
  assert.match(at(e.errors, 0), /nguồn "youtube" cần "youtubeId" hoặc "media": \{ "videoId"/);
  assert.match(at(e.errors, 1), /hai mã video khác nhau/);
  assert.match(at(e.errors, 2), /nguồn "youtube" không dùng tệp hay giọng máy/);
  assert.match(at(e.errors, 3), /nguồn "youtube" không dùng tệp hay giọng máy/);
  assert.match(at(e.errors, 4), /segments\/0: cần "start" và "end"/);
  e = run({ id: 'ct-tts', title: 'Câu ví dụ', source: 'tts', media: { tts: true, videoId: VID }, segments: [{ text: 'The shipment was delayed.' }] });
  assert.deepEqual(e.errors.map((x) => x.msg), []);
  assert.match(at(e.warnings, 0), /có "media\.videoId" nhưng "source" không phải "youtube"/);
  // Đồng bộ vào ứng dụng: media.videoId (và youtubeId cũ) → bản ghi YouTube
  const T = loadApp({ files: PAGE_FILES.slice(0, 25) }).T;
  const s = T.store.defaults();
  const legacy = { ...ok, id: 'ct-yt-cu', youtubeId: VID };
  delete legacy.media;
  T.content.sync(s, { version: 1, hash: 'h1', sessions: [{ id: '2026-10-09-yt', date: '2026-10-09', time: '', title: 'Chép YouTube', parts: [], goal: '', source: '', resources: [], material: '', vocab: [], exercises: [], dictations: [{ ...ok, hash: 'd1' }, { ...legacy, hash: 'd2' }], hash: 's1' }] });
  assert.deepEqual(clone(s.dictations.map((d) => [d.media, d.source.kind, d.segments.length])), [[{ kind: 'video', videoId: VID }, 'content', 2], [{ kind: 'video', videoId: VID }, 'content', 2]]);
  const out = compile(check(loadAll(PATHS.examples)));
  const s2 = T.store.defaults();
  T.content.sync(s2, out);
  assert.deepEqual(clone(s2.dictations.find((d) => d.media.videoId).media), { kind: 'video', videoId: 'VIDUMAU0001' }, 'bài mẫu YouTube');
});

// ---------- Lệnh dictation import --youtube, check, verify ----------
const made = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
function tmpProject() {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), 'nhip-yt-'));
  made.push(dir);
  const root = path.join(dir, 'app');
  fs.cpSync(path.join(ROOT, 'tools'), path.join(root, 'tools'), { recursive: true, filter: (p) => !/(^|[\\/])(evals|tests)([\\/]|$)/.test(path.relative(ROOT, p)) });
  fs.cpSync(path.join(ROOT, 'js'), path.join(root, 'js'), { recursive: true });
  fs.mkdirSync(path.join(root, 'content', 'schema'), { recursive: true });
  fs.copyFileSync(PATHS.schema, path.join(root, 'content', 'schema', 'session.schema.json'));
  fs.mkdirSync(path.join(root, 'content', 'sessions'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs', 'agent'), { recursive: true });
  const cli = (args, { input } = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'content.mjs'), ...args], {
    cwd: root, encoding: 'utf8', input, env: { ...process.env, NHIP_TODAY: '2026-10-02', NHIP_NO_SPELL: '1', NO_COLOR: '1' },
  });
  return { root, cli };
}

test('dictation import --youtube: chỉ lưu mã video ("source": "youtube", "media": { "videoId" }), lời thoại dán vào phu-de/; check, validate, verify sạch; chạy lại không trùng; mã sai, chữ không mốc bị từ chối rõ', () => {
  const { root, cli } = tmpProject();
  let r = cli(['new', '--date', '2026-10-02', '--title', 'Chép YouTube', '--parts', 'L']);
  assert.equal(r.status, 0, r.stderr);
  const id = '2026-10-02-chep-youtube';
  const inbox = path.join(root, 'content', '_inbox', '2026-10-02');
  fs.mkdirSync(inbox, { recursive: true });
  fs.writeFileSync(path.join(inbox, 'phu-de-dan.txt'), `0:01\n1 second\n${TRANSCRIPT.slice(5)}`);
  const sub = 'content/_inbox/2026-10-02/phu-de-dan.txt';
  const file = path.join(root, 'content', 'sessions', id, 'session.json');
  // Xem trước: không ghi gì
  r = cli(['dictation', 'import', id, '--youtube', `https://youtu.be/${VID}?si=abc`, sub, '--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Xem trước \(chưa ghi gì\): 1\/1 bài chép chính tả từ YouTube abcDEF12345 \+ phu-de-dan\.txt/);
  assert.match(r.stdout, /Bảng "Show transcript" của YouTube/);
  assert.match(r.stdout, /chỉ lưu mã video, không tải gì/);
  assert.equal(readJSON(file).dictations, undefined);
  assert.ok(!fs.existsSync(path.join(root, 'tai-lieu')));
  // Ghi
  r = cli(['dictation', 'import', id, '--youtube', `https://www.youtube.com/watch?v=${VID}`, sub, '--json']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const res = JSON.parse(r.stdout);
  assert.deepEqual(res.added, [`ct-yt-${VID.toLowerCase()}-1`]);
  assert.deepEqual(res.media, { youtube: VID, kind: 'video', seconds: null, copied: false, original: null });
  const d = readJSON(file).dictations[0];
  assert.deepEqual([d.source, d.media, d.title], ['youtube', { videoId: VID }, `Video YouTube ${VID}`]);
  assert.deepEqual(d.segments.map((x) => x.text), TRANSCRIPT.split('\n').filter((l) => l && !/^\d/.test(l)));
  assert.deepEqual(d.segments.map((x) => x.start), [1, 6, 9, 13, 17]);
  assert.ok(fs.existsSync(path.join(root, 'tai-lieu', id, 'phu-de', 'phu-de-dan.txt')), 'lời thoại gốc chép vào phu-de/ cho verify');
  assert.deepEqual(fs.readdirSync(path.join(root, 'tai-lieu', id)), ['phu-de'], 'không có tệp video nào');
  r = cli(['dictation', 'check', id]);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, new RegExp(`✔ ct-yt-${VID.toLowerCase()}-1 · 5 câu · 0:01–0:\\d\\d · YouTube ${VID}`));
  r = cli(['validate']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /0 lỗi · 0 lưu ý/);
  r = cli(['verify', id]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /khớp nguyên văn 5/);
  // Chạy lại (mã dán thẳng): không trùng
  r = cli(['dictation', 'import', id, '--youtube', VID, sub]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /Thêm 0 bài/);
  assert.equal(readJSON(file).dictations.length, 1);
  // Mã sai, thiếu giá trị, sai số đối số
  for (const bad of ['https://evil.com/watch?v=abcDEF12345', 'javascript:alert(1)', 'abc']) {
    r = cli(['dictation', 'import', id, '--youtube', bad, sub]);
    assert.equal(r.status, 1, bad);
    assert.match(r.stderr, /không nhận ra mã video YouTube/);
  }
  r = cli(['dictation', 'import', id, `--youtube=${VID}`, 'content/_inbox/2026-10-02/video.mp4', sub]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /--youtube <địa chỉ hoặc mã video>/);
  // Lời thoại không mốc (stdin): cần --duration
  r = cli(['dictation', 'import', id, '--youtube', VID, '-', '--slug', 'yt-khong-moc', '--dry-run'], { input: 'Hello and welcome everyone.\nToday we talk about travel plans for the summer.\n' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cần biết thời lượng video.*--duration/);
  r = cli(['dictation', 'import', id, '--youtube', VID, '-', '--slug', 'yt-khong-moc', '--duration', '30'], { input: 'Hello and welcome everyone.\nToday we talk about travel plans for the summer.\n' });
  assert.equal(r.status, 0, r.stderr);
  const all = readJSON(file).dictations;
  assert.deepEqual([all.length, all[1].id, all[1].segments[0].confidence], [2, 'ct-yt-khong-moc-1', 0.3]);
  r = cli(['dictation', 'check', id]);
  assert.equal(r.status, 0, r.stdout);
  // Bài YouTube thiếu mã (sửa tay sai): check báo lỗi
  const j = readJSON(file);
  delete j.dictations[0].media;
  fs.writeFileSync(file, JSON.stringify(j, null, 2));
  r = cli(['dictation', 'check', id]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /nguồn "youtube" mà không có mã video/);
});

test('Phụ đề YouTube: tắt thêm một lần 1,5 giây sau lần phát đầu, kể cả khi đang đệm; gỡ trình phát thì không gửi nữa', () => {
  const A = loadApp({ consent: true });
  const off = () => A.sent().filter((m) => m.func === 'setOption' && m.args[1] === 'reload').length;
  const y = A.Y.create('abcDEF12345');
  y.attach(A.doc.box());
  A.say({ event: 'onReady' });
  assert.ok(off() > 0, 'sẵn sàng là tắt, kèm reload=false');
  A.say({ event: 'onStateChange', info: 3 });
  const buffering = off();
  A.say({ event: 'onStateChange', info: 1 });
  const playing = off();
  assert.ok(playing > buffering);
  A.clock.advance(1499);
  assert.equal(off(), playing);
  A.clock.advance(1);
  assert.equal(off(), playing + 1);
  A.say({ event: 'onStateChange', info: 2 });
  A.say({ event: 'onStateChange', info: 1 });
  const second = off();
  A.clock.advance(3000);
  assert.equal(off(), second, 'chỉ kiểm lại một lần mỗi trang nhúng');
  y.destroy();
});

test('Trình phát YouTube: setMask phủ dải che lên khung, không tải lại iframe; giữ qua park/attach và Thử lại; tắt thì gỡ; huỷ rồi gọi không lỗi', () => {
  const A = loadApp({ consent: true });
  const y = A.Y.create(VID);
  y.setMask(true);   // trước khi có khung
  y.attach(A.doc.box());
  const frame = y.wrap.children[0], fr = A.player();
  const masks = () => frame.children.filter((e) => e.className === 'dict-yt-cc-mask');
  assert.equal(frame.children[0], fr);
  assert.equal(masks().length, 1);
  assert.equal(masks()[0].attrs['aria-hidden'], 'true');
  y.setMask(true);
  y.park();
  y.attach(A.doc.box());
  y.retry();
  assert.equal(masks().length, 1, 'không nhân đôi');
  y.setMask(false);
  assert.equal(masks().length, 0);
  assert.equal(A.iframes().length, 1);
  assert.equal(fr.parentNode, frame);
  y.destroy();
  assert.doesNotThrow(() => y.setMask(true));
});
