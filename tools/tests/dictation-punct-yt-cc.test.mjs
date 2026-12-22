/**
 * Test đỏ (Nhịp 1) — Hợp đồng 2 (v2.7.1): chấm dictation bỏ dấu câu/tách dính/contraction an toàn,
 * hướng dẫn & wordsView trung tính dấu câu, YouTube tự tắt phụ đề (CC), chọn chất lượng Whisper.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadDomain, plain } from '../lib/domain-loader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const ENGINE_FILES = ['js/core/namespace.js', 'js/domain/dictation-engine.js'];

function loadEngine() {
  return loadDomain(ENGINE_FILES).dictation;
}

test('dictation-engine: bỏ dấu câu và viết hoa vẫn đạt 100%', () => {
  const E = loadEngine();
  const ref = 'Wait, really? Yes; we should go: "now" — before it rains! — okay.';
  const typed = 'wait really yes we should go now before it rains okay';
  const res = E.compare(ref, typed, { mode: 'full' });
  assert.equal(res.score.ratio, 1, `Kỳ vọng 100%, nhận ${res.score.ratio} (${JSON.stringify(res.ops)})`);
  assert.equal(res.score.wrong, 0);
  assert.equal(res.score.missing, 0);
  assert.equal(res.score.extra, 0);

  // Cũng kiểm en-dash
  const res2 = E.compare('Monday–Friday, 9–5.', 'monday friday 9 5', { mode: 'full' });
  assert.equal(res2.score.ratio, 1);
});

test('dictation-engine: tách dấu câu dính liền giữa 2 chữ cái, nhưng giữ số/giờ/tiền/%/viết tắt', () => {
  const E = loadEngine();
  const splitCases = [
    ['hello,world', ['hello', 'world']],
    ['wait...really', ['wait', 'really']],
    ['yes;no', ['yes', 'no']],
    ['a:b', ['a', 'b']],
    ['what?really', ['what', 'really']],
    ['hi!there', ['hi', 'there']],
    ['alpha—beta', ['alpha', 'beta']],
    ['one—two', ['1', '2']],
    ['a–b', ['a', 'b']],
  ];
  for (const [input, expected] of splitCases) {
    assert.deepEqual(plain(E.normalize(input)), expected, `Tách sai cho "${input}"`);
  }

  // Giữ nguyên số thập phân, hàng nghìn, giờ, tiền tệ, phần trăm, viết tắt thông dụng
  assert.deepEqual(plain(E.normalize('3.14')), ['3.14']);
  assert.deepEqual(plain(E.normalize('1,000')), ['1000']);
  assert.deepEqual(plain(E.normalize('9:30')), ['9', '30']);
  assert.deepEqual(plain(E.normalize('$50.00')), ['50.00', 'dollars']);
  assert.deepEqual(plain(E.normalize('25%')), ['25', 'percent']);
  assert.deepEqual(plain(E.normalize('Mr. Smith')), ['mister', 'smith']);
  assert.deepEqual(plain(E.normalize('U.S. office')), ['us', 'office']);
  assert.deepEqual(plain(E.normalize('e.g. apples')), ['eg', 'apples']);
});

test('dictation-engine: tha bỏ dấu nháy đơn ở dạng rút gọn không mơ hồ', () => {
  const E = loadEngine();
  const safePairs = [
    ["don't", 'dont'], ["can't", 'cant'], ["won't", 'wont'], ["I'm", 'im'],
    ["didn't", 'didnt'], ["doesn't", 'doesnt'], ["isn't", 'isnt'], ["aren't", 'arent'],
    ["wasn't", 'wasnt'], ["weren't", 'werent'], ["hasn't", 'hasnt'], ["haven't", 'havent'],
    ["hadn't", 'hadnt'], ["wouldn't", 'wouldnt'], ["couldn't", 'couldnt'], ["shouldn't", 'shouldnt'],
    ["that's", 'thats'], ["there's", 'theres'], ["what's", 'whats'],
    ["you're", 'youre'], ["you've", 'youve'], ["you'll", 'youll'],
    ["they're", 'theyre'], ["they've", 'theyve'], ["they'll", 'theyll'],
    ["we've", 'weve'], ["he's", 'hes'], ["she's", 'shes'], ["who's", 'whos'], ["let's", 'lets'],
  ];
  for (const [ref, typed] of safePairs) {
    const res = E.compare(ref, typed, { mode: 'full' });
    assert.equal(res.score.ratio, 1, `Phải tha bỏ dấu nháy: "${typed}" ↔ "${ref}"`);
  }
});

test('dictation-engine: KHÔNG tự sửa từ mơ hồ trùng từ thật tiếng Anh', () => {
  const E = loadEngine();
  const ambiguousPairs = [
    ["it's", 'its'],
    ["we'll", 'well'],
    ["I'll", 'ill'],
    ["we're", 'were'],
    ["he'll", 'hell'],
    ["she'd", 'shed'],
    ["she'll", 'shell'],
    ["we'd", 'wed'],
    ["I'd", 'id'],
  ];
  for (const [ref, typed] of ambiguousPairs) {
    const res = E.compare(ref, typed, { mode: 'full' });
    assert.ok(
      res.score.ratio < 1,
      `Không được tự sửa từ mơ hồ "${typed}" thành "${ref}" (đang chấm ${res.score.ratio})`
    );
  }
});

const APP_FILES = [
  'js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/markdown.js', 'js/core/icons.js',
  'js/core/events.js', 'js/core/storage.js', 'js/core/store.js', 'js/core/remote.js', 'js/core/registry.js',
  'js/core/router.js', 'js/core/upload.js',
  'js/domain/toeic.js', 'js/domain/srs.js', 'js/domain/fsrs.js', 'js/domain/sessions.js', 'js/domain/vocab.js',
  'js/domain/exercises.js', 'js/domain/dictations.js', 'js/domain/stats.js', 'js/domain/backup.js',
  'js/domain/content-sync.js', 'js/domain/seed.js', 'js/domain/dictation-engine.js', 'js/domain/subtitles.js',
  'js/features/shared/views.js', 'js/features/session/dictation.js', 'js/features/dictation.js',
  'js/features/dictation-new.js', 'js/features/dictation-youtube.js',
];

function loadApp({ consent = true } = {}) {
  const listeners = new Map();
  const win = {
    addEventListener(t, f) { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
    removeEventListener(t, f) { if (listeners.has(t)) listeners.get(t).delete(f); },
    emit(t, e) { for (const f of [...(listeners.get(t) || [])]) f(e); },
    TA_CONTENT: null,
  };
  const made = [];
  class El {
    constructor(tag) {
      Object.assign(this, {
        tagName: String(tag).toUpperCase(), children: [], parentNode: null, attrs: {},
        listeners: {}, className: '', hidden: false, innerHTML: '', style: {}, dataset: {},
      });
      if (this.tagName === 'IFRAME') {
        this.contentWindow = { posted: [], postMessage(data, origin) { this.posted.push({ data, origin }); } };
      }
      made.push(this);
    }
    get isConnected() { for (let n = this; n; n = n.parentNode) if (n === doc.body) return true; return false; }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.children.push(c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); }
    querySelector() { return null; }
    querySelectorAll() { return []; }
  }
  const doc = {
    createElement: (t) => new El(t),
    body: new El('body'),
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
  };
  const capturedFormDatas = [];
  class FakeFormData {
    constructor() { this.entries = []; capturedFormDatas.push(this); }
    append(k, v) { this.entries.push([k, v]); }
    get(k) { const hit = this.entries.find(([x]) => x === k); return hit ? hit[1] : null; }
  }
  const ctx = vm.createContext({
    window: win, console, Intl, Date, Math, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, setInterval, clearInterval,
    FormData: FakeFormData, Blob: class {}, document: doc,
    Uint8Array, Float32Array, TextEncoder,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: '', protocol: 'http:', origin: 'http://127.0.0.1:5180' },
    fetch: () => Promise.reject(new Error('no fetch')),
  });
  for (const f of APP_FILES) vm.runInContext(read(f), ctx, { filename: f });
  const T = win.TA;
  const state = T.store.defaults();
  if (consent) state.settings.dictation.youtubeConsent = true;
  T.store.get = () => state;
  T.store.update = (fn) => fn(state);
  T.storage.mode = 'server';
  T.ui = { toast() {}, announce() {}, confirm: async () => true, formValues: () => ({}) };
  Object.assign(T.dictationYoutube.env, {
    win: () => win, doc: () => doc, origin: () => 'http://127.0.0.1:5180',
    now: () => 1_000_000,
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 2, clearInterval() {},
  });
  const box = () => doc.body.appendChild(new El('div'));
  const iframe = () => made.find((e) => e.tagName === 'IFRAME') || null;
  const say = (msg) => {
    const fr = iframe();
    win.emit('message', {
      origin: 'https://www.youtube-nocookie.com',
      source: fr.contentWindow,
      data: JSON.stringify({ id: 1, channel: 'widget', ...msg }),
    });
  };
  const sentCmds = () => (iframe() ? iframe().contentWindow.posted.map((p) => JSON.parse(p.data)).filter((m) => m.event === 'command').map((m) => [m.func, ...(m.args || [])]) : []);
  const clearSent = () => { if (iframe()) iframe().contentWindow.posted.length = 0; };
  return { T, state, doc, win, box, iframe, say, sentCmds, clearSent, capturedFormDatas };
}

test('js/features/dictation.js: có hướng dẫn bỏ dấu câu và wordsView để dấu câu bên ngoài thẻ lỗi', () => {
  const { T, state } = loadApp();
  const rec = T.dictations.add(state, {
    title: 'Test punct',
    media: { kind: 'audio', path: 'tai-lieu/x.mp3' },
    segments: [{ start: 0, end: 2, text: '"Hello," she said!' }],
  });
  T.dictationPage.begin(rec, 'all');
  const page = T.registry.pages().find((p) => p.id === 'dictation');
  const typingHtml = String(page.render({ params: { id: rec.id }, query: { i: '0' }, state }));
  assert.ok(
    typingHtml.includes('Chấm theo từ — không cần gõ dấu phẩy, dấu chấm, dấu câu hay viết hoa.'),
    'Thiếu hướng dẫn bỏ dấu câu/viết hoa trên màn chép'
  );

  // Kiểm wordsView tách dấu câu ra ngoài .dw--wrong / .dw--typo
  T.dictationPage.setTyped('helo she said');
  T.dictationPage.check(rec);
  const resHtml = String(page.render({ params: { id: rec.id }, query: { i: '0' }, state }));
  const wrongOrTypo = [...resHtml.matchAll(/<span class="dw dw--(?:wrong|typo)">([^<]*)/g)].map((m) => m[1]);
  assert.ok(wrongOrTypo.length >= 1, 'Phải có ít nhất 1 từ sai/typo');
  for (const inner of wrongOrTypo) {
    assert.doesNotMatch(inner, /^["'“‘(]|["'”’).,!?;:)]$/, `Dấu câu phải nằm ngoài thẻ lỗi: "${inner}"`);
  }
});

test('js/features/dictation-youtube.js: tắt CC qua embedUrl, ready, onApiChange, play và onStateChange 1/5', () => {
  const A = loadApp({ consent: true });
  const url = new URL(A.T.dictationYoutube.embedUrl('abcDEF12345', 'http://127.0.0.1:5180'));
  assert.equal(url.searchParams.get('cc_load_policy'), '0');
  assert.equal(url.searchParams.get('iv_load_policy'), '3');

  const y = A.T.dictationYoutube.create('abcDEF12345');
  y.attach(A.box());
  A.say({ event: 'onReady' });

  const hasDisableCc = (cmds) => (
    cmds.some((c) => c[0] === 'unloadModule' && c[1] === 'captions')
    && cmds.some((c) => c[0] === 'unloadModule' && c[1] === 'cc')
    && cmds.some((c) => c[0] === 'setOption' && c[1] === 'captions' && c[2] === 'track' && JSON.stringify(c[3]) === '{}')
    && cmds.some((c) => c[0] === 'setOption' && c[1] === 'cc' && c[2] === 'track' && JSON.stringify(c[3]) === '{}')
  );

  const readyCmds = A.sentCmds();
  assert.ok(readyCmds.some((c) => c[0] === 'addEventListener' && c[1] === 'onApiChange'), 'Phải đăng ký onApiChange');
  assert.ok(readyCmds.some((c) => c[0] === 'getAvailablePlaybackRates'), 'Phải gọi getAvailablePlaybackRates');
  assert.ok(hasDisableCc(readyCmds), `ready() phải gọi tắt CC: ${JSON.stringify(readyCmds)}`);

  // onApiChange
  A.clearSent();
  A.say({ event: 'onApiChange' });
  assert.ok(hasDisableCc(A.sentCmds()), 'onApiChange phải gọi tắt CC lại');

  // play()
  A.clearSent();
  y.play(1, 3, 1);
  assert.ok(hasDisableCc(A.sentCmds()), 'play() phải gọi tắt CC lại');

  // onStateChange 1 (playing)
  A.clearSent();
  A.say({ event: 'onStateChange', info: 1 });
  assert.ok(hasDisableCc(A.sentCmds()), 'onStateChange(1) phải gọi tắt CC lại');

  // onStateChange 5 (cued)
  A.clearSent();
  A.say({ event: 'onStateChange', info: 5 });
  assert.ok(hasDisableCc(A.sentCmds()), 'onStateChange(5) phải gọi tắt CC lại');

  y.destroy();
});

test('js/features/dictation-new.js: có bộ chọn chất lượng Whisper (fast/standard/accurate) và gửi FormData', async () => {
  const A = loadApp({ consent: true });
  const N = A.T.dictationNew;
  const page = A.T.registry.pages().find((p) => p.id === 'dictation-new');
  N.reset();
  N.deps.server = () => true;
  N.deps.probe = async () => ({ duration: 10, width: 640, height: 360, canPlay: 'probably' });
  await N.setMedia({ name: 'clip.mp4', size: 1024, type: 'video/mp4' });
  N.go(2);

  const out = String(page.render({ params: {}, query: {}, state: A.state }));
  assert.match(out, /data-sub-quality/, 'Phải có bộ chọn chất lượng Whisper [data-sub-quality]');
  for (const q of ['fast', 'standard', 'accurate']) {
    assert.match(out, new RegExp(`value="${q}"`), `Bộ chọn chất lượng thiếu mức "${q}"`);
  }

  // Kiểm deps.extractSubtitles gửi quality trong FormData
  let postedPath = '';
  let postedBody = null;
  A.T.sw = {
    api: {
      post: (p, body) => { postedPath = p; postedBody = body; return Promise.resolve({ source: 'whisper', format: 'whisper-json', content: '{"segments":[]}' }); },
    },
  };
  await N.deps.extractSubtitles({ name: 'clip.mp4' }, { mode: 'whisper', quality: 'accurate' });
  assert.equal(postedPath, '/dictation/extract-subtitles');
  assert.equal(postedBody.get('quality'), 'accurate', 'FormData phải truyền quality');
});

test('dictation-engine: viết tắt nhiều cụm chữ (Ph.D., U.S., M.S., B.A., M.A., U.S.A., U.K., D.C.) và không phá từ thường', () => {
  const E = loadEngine();
  const pairs = [
    ['Ph.D.', 'PhD'],
    ['M.S.', 'MS'],
    ['B.A.', 'BA'],
    ['M.A.', 'MA'],
    ['U.S.', 'US'],
    ['U.S.A.', 'USA'],
    ['U.K.', 'UK'],
    ['D.C.', 'DC'],
    ['She earned a Ph.D. in the U.S.', 'She earned a PhD in the US'],
  ];
  for (const [ref, typed] of pairs) {
    const res = E.compare(ref, typed, { mode: 'full' });
    assert.equal(res.score.ratio, 1, `Phải khớp 100%: "${typed}" ↔ "${ref}" (got ${res.score.ratio}, ops=${JSON.stringify(res.ops)})`);
  }
  assert.deepEqual(plain(E.normalize('end.')), ['end']);
  assert.deepEqual(plain(E.normalize('word.')), ['word']);
  assert.deepEqual(plain(E.normalize('hello.world')), ['hello', 'world']);
  assert.deepEqual(plain(E.normalize('end.next')), ['end', 'next']);
  assert.deepEqual(plain(E.normalize('go.to')), ['go', 'to']);
  assert.deepEqual(plain(E.normalize('it.is')), ['it', 'is']);
});

test('dictation-engine: giờ dính hậu tố 3:30p.m./3:30am khớp với 3:30 pm / 3:30 p.m.', () => {
  const E = loadEngine();
  assert.deepEqual(plain(E.normalize('3:30p.m.')), ['3', '30', 'pm']);
  assert.deepEqual(plain(E.normalize('3:30a.m.')), ['3', '30', 'am']);
  assert.deepEqual(plain(E.normalize('3:30pm')), ['3', '30', 'pm']);
  assert.deepEqual(plain(E.normalize('3:00p.m.')), ['3', 'oclock', 'pm']);
  assert.equal(E.compare('Meet at 3:30p.m.', 'Meet at 3:30 pm', { mode: 'full' }).score.ratio, 1);
  assert.equal(E.compare('Meet at 3:30p.m.', 'Meet at 3:30 p.m.', { mode: 'full' }).score.ratio, 1);
  assert.equal(E.compare('Meet at 3:30 a.m.', 'Meet at 3:30a.m.', { mode: 'full' }).score.ratio, 1);
});

test('dictation-youtube.js: playAll() gọi tắt CC trước khi seekTo/playVideo', () => {
  const A = loadApp({ consent: true });
  const y = A.T.dictationYoutube.create('abcDEF12345');
  y.attach(A.box());
  A.say({ event: 'onReady' });
  A.clearSent();
  y.playAll(5);
  const cmds = A.sentCmds();
  const unloadIdx = cmds.findIndex((c) => c[0] === 'unloadModule' && c[1] === 'captions');
  const ccIdx = cmds.findIndex((c) => c[0] === 'setOption' && c[1] === 'cc' && c[2] === 'track');
  const seekIdx = cmds.findIndex((c) => c[0] === 'seekTo');
  const playIdx = cmds.findIndex((c) => c[0] === 'playVideo');
  assert.ok(unloadIdx >= 0 && ccIdx >= 0, `playAll() phải gọi tắt CC: ${JSON.stringify(cmds)}`);
  assert.ok(unloadIdx < seekIdx && unloadIdx < playIdx, `playAll() phải tắt CC trước seekTo/playVideo: ${JSON.stringify(cmds)}`);
  y.destroy();
});

test('dictation-new.js: reset subFallbackOpen khi nạp phụ đề tự động xong và xoá extractSource khi chuyển sang thủ công', async () => {
  const A = loadApp({ consent: true });
  const N = A.T.dictationNew;
  N.reset();
  N.deps.server = () => true;
  N.deps.probe = async () => ({ duration: 20, width: 640, height: 360, canPlay: 'probably' });
  const vtt = 'WEBVTT\n\n00:00:00.000 --> 00:00:03.000\nHello everyone welcome to the meeting today.\n';

  // YouTube: installYoutube + auto subtitle thành công phải đóng details dán tay
  N.deps.installYoutube = async () => ({ ok: true, message: 'Đã cài yt-dlp' });
  N.deps.fetchYoutubeSubtitles = async () => ({
    format: 'vtt',
    content: vtt,
    tracks: [{ lang: 'en', kind: 'manual', label: 'English' }],
    selected_track: { lang: 'en', kind: 'manual', label: 'English' },
  });
  N.setYoutube('https://www.youtube.com/watch?v=abcDEF12345');
  N.state().subFallbackOpen = true;
  await N.installYoutube();
  assert.equal(N.state().subFallbackOpen, false, 'Sau khi installYoutube + nạp phụ đề thành công phải đóng subFallbackOpen');

  // Local file: tách Whisper rồi chuyển sang dán/tải tệp thủ công phải xoá extractSource
  await N.setMedia({ name: 'clip.mp4', size: 1024, type: 'video/mp4' });
  N.state().extractSource = 'whisper';
  N.setSubtitleText(vtt);
  assert.equal(N.state().extractSource, '', 'setSubtitleText phải xoá extractSource cũ');

  N.state().extractSource = 'whisper';
  const bytes = new TextEncoder().encode(vtt);
  await N.setSubtitleFile({ name: 'manual.vtt', size: bytes.length, arrayBuffer: async () => bytes.buffer });
  assert.equal(N.state().extractSource, '', 'setSubtitleFile phải xoá extractSource cũ');
});
