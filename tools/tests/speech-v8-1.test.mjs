/**
 * v8-1 Giọng đọc nhanh (js/core/speech.js): Kokoro không chờ danh sách giọng hệ điều hành, đoạn dài phát theo câu,
 * bấm sang thẻ khác thì bỏ lượt cũ, tải trước thẻ kế tiếp, nhờ bộ máy nạp sẵn mô hình khi chưa nạp.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function harness({ voices = [], warm = true, speakDelay = 0 } = {}) {
  const calls = { speak: [], played: [], warmup: [], aborted: 0 };
  const storeData = {
    version: 4,
    settings: {
      speech: {
        accent: 'us', speed: 1, allowOnline: false, allowOnlineSentences: false, preferRecordings: true, neural: true,
        neuralVoices: { us: 'af_heart', uk: 'bf_emma' }, voices: { us: null, uk: null, au: null, ca: null },
      },
    },
  };
  let blobSeq = 0;
  class FakeAudio {
    constructor(src) { this.src = src; this.listeners = {}; calls.played.push(this); }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    emit(type) { const fns = this.listeners[type] || []; this.listeners[type] = []; for (const fn of fns) fn(); }
    play() { return Promise.resolve(); }
    pause() { this.emit('pause'); }
  }
  const synth = {
    getVoices: () => voices,
    addEventListener() {},
    cancel() {},
    paused: false,
    speak(u) { setTimeout(() => u.onstart && u.onstart(), 0); },
  };
  class MockURL extends URL {
    static createObjectURL() { return `blob:nhip/${++blobSeq}`; }
    static revokeObjectURL() {}
  }
  const windowObj = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: class { constructor(t) { this.text = t; } },
    Audio: FakeAudio,
    URL: MockURL,
    AbortController,
    addEventListener() {},
  };
  const ctx = vm.createContext({
    window: windowObj,
    document: { querySelector: () => ({}), createElement: () => ({}) },
    console, Date, Math, JSON, Map, Set, URL: MockURL, URLSearchParams, setTimeout, clearTimeout, AbortController,
    fetch: async (url, opts = {}) => {
      if (url === '/api/sw-status') return { ok: true, status: 200, text: async () => JSON.stringify({ state: 'ready', version: '0.7.1' }) };
      if (url === '/api/sw/tts/status') return { ok: true, status: 200, text: async () => JSON.stringify({ state: 'ready', variant: 'fp16', warm }) };
      if (url === '/api/sw/tts/warmup') { calls.warmup.push(JSON.parse(opts.body || '{}')); return { ok: true, status: 200, text: async () => '{"started":true}' }; }
      if (url === '/api/sw/tts') {
        const body = JSON.parse(opts.body);
        calls.speak.push(body);
        await new Promise((resolve, reject) => {
          const t = setTimeout(resolve, speakDelay);
          if (opts.signal) {
            opts.signal.addEventListener('abort', () => {
              clearTimeout(t);
              calls.aborted += 1;
              const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
            });
          }
        });
        return { ok: true, status: 200, blob: async () => ({ size: 128, type: 'audio/wav', text: body.text }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/sw.js', 'js/core/speech.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = windowObj.TA;
  TA.storage = { mode: 'server' };
  TA.store = { get: () => storeData, update(fn) { fn(storeData); } };
  return { TA, calls, storeData };
}

test('v8-1: tách đoạn theo câu, câu quá dài cắt ở dấu phẩy, không mẩu nào vượt giới hạn', () => {
  const { TA } = harness();
  const S = { splitSentences: (...a) => Array.from(TA.speech.splitSentences(...a)) };
  assert.deepEqual(S.splitSentences('The meeting starts at nine. Please bring the quarterly report.'),
    ['The meeting starts at nine.', 'Please bring the quarterly report.']);
  assert.deepEqual(S.splitSentences('One sentence with no stop'), ['One sentence with no stop']);
  assert.deepEqual(S.splitSentences('OK. The shipment arrives on Friday.'), ['OK. The shipment arrives on Friday.'], 'mẩu rất ngắn gộp vào câu kế');
  const long = Array.from({ length: 80 }, (_, i) => `item ${i}`).join(', ') + '.';
  const parts = S.splitSentences(long, 120);
  assert.ok(parts.length > 3);
  assert.ok(parts.every((p) => p.length <= 120), 'mỗi mẩu ≤ giới hạn');
  assert.equal(parts.join(' '), long, 'không mất chữ');
  assert.deepEqual(S.splitSentences('   '), []);
});

test('v8-1: giọng Mỹ đi thẳng Kokoro, không chờ danh sách giọng hệ điều hành (máy không có giọng)', async () => {
  const h = harness({ voices: [] });
  const t0 = Date.now();
  const r = await h.TA.speech.say('itinerary', { kind: 'word', accent: 'us' });
  assert.equal(r.source, 'neural');
  assert.ok(Date.now() - t0 < 800, `phát sau ${Date.now() - t0} ms, không chờ 1,5 s danh sách giọng`);
});

test('v8-1: đoạn nhiều câu phát câu đầu ngay rồi nối các câu sau; đoạn dài hơn 800 ký tự vẫn đi Kokoro', async () => {
  const h = harness();
  const passage = Array.from({ length: 30 }, (_, i) => `This is sentence number ${i} about the quarterly budget review.`).join(' ');
  assert.ok(passage.length > 800);
  const r = await h.TA.speech.say(passage, { kind: 'sentence', accent: 'us' });
  assert.equal(r.source, 'neural', 'đoạn dài không còn rơi về giọng hệ điều hành');
  assert.equal(h.calls.played.length, 1, 'say() trả về khi câu đầu cất tiếng');
  await tick(5);
  assert.equal(h.calls.speak.length, 2, 'câu 2 được tải sẵn trong lúc câu 1 phát');
  assert.ok(h.calls.speak.every((b) => b.text.length <= 800));
  h.calls.played[0].emit('ended');
  await tick(5);
  assert.equal(h.calls.played.length, 2, 'câu 2 phát sau khi câu 1 xong');
  // Bấm phát cái khác: chuỗi cũ dừng
  await h.TA.speech.say('stop', { kind: 'word', accent: 'us' });
  const playedBefore = h.calls.played.length;
  h.calls.played[1].emit('ended');
  await tick(5);
  assert.equal(h.calls.played.length, playedBefore, 'chuỗi cũ không phát tiếp sau khi người học bấm cái khác');
});

test('v8-1: bấm nhanh sang thẻ khác thì lượt tải cũ bị huỷ và chỉ thẻ mới phát', async () => {
  const h = harness({ speakDelay: 50 });
  await h.TA.speech.neuralStatus({ force: true });
  const first = h.TA.speech.say('alpha', { kind: 'word', accent: 'us' });
  await tick(5);
  const second = h.TA.speech.say('bravo', { kind: 'word', accent: 'us' });
  const [r1, r2] = await Promise.all([first, second]);
  assert.equal(r1.cancelled, true);
  assert.equal(r2.source, 'neural');
  assert.equal(h.calls.aborted, 1, 'lượt tải "alpha" bị huỷ để bộ máy rảnh');
  assert.equal(h.calls.played.length, 1);
});

test('v8-1: tải trước thẻ kế tiếp, lần bấm sau dùng lại không gọi bộ máy lần nữa; thẻ có bản ghi thì bỏ qua', async () => {
  const h = harness({ speakDelay: 20 });
  assert.equal(await h.TA.speech.prefetch({ word: 'budget' }), false, 'chưa biết trạng thái bộ máy thì không gọi mạng');
  await h.TA.speech.neuralStatus({ force: true });
  const pf = h.TA.speech.prefetch({ word: 'budget' });
  // Người học bấm nghe khi bản tải trước còn đang chạy: chờ chung, không tải lần hai
  const r = await h.TA.speech.say({ word: 'budget' }, { kind: 'word', accent: 'us' });
  assert.equal(await pf, true);
  assert.equal(r.source, 'neural');
  assert.equal(h.calls.speak.length, 1);
  await h.TA.speech.say({ word: 'budget' }, { kind: 'word', accent: 'us' });
  assert.equal(h.calls.speak.length, 1, 'lần sau lấy từ bộ đệm');
  assert.equal(await h.TA.speech.prefetch({ word: 'audit', audio: { us: 'tai-lieu/audit.mp3' } }), false, 'có bản ghi người thật thì không tải giọng máy');
  assert.equal(await h.TA.speech.prefetch('anything', { accent: 'rotate' }), false);
  assert.equal(h.calls.speak.length, 1);
});

test('v8-1: bộ máy sẵn sàng nhưng chưa nạp mô hình thì nhờ nạp sẵn đúng một lần, theo giọng đang chọn', async () => {
  const h = harness({ warm: false });
  h.storeData.settings.speech.accent = 'uk';
  await h.TA.speech.neuralStatus({ force: true });
  await h.TA.speech.neuralStatus({ force: true });
  await tick(5);
  assert.deepEqual(h.calls.warmup, [{ accent: 'uk', voice: 'bf_emma' }]);
  const hw = harness({ warm: true });
  await hw.TA.speech.neuralStatus({ force: true });
  await tick(5);
  assert.equal(hw.calls.warmup.length, 0);
});

test('v8-1: thẻ ôn tải trước giọng của thẻ hiện tại và thẻ kế tiếp', () => {
  const src = read('js/features/review.js');
  assert.match(src, /TA\.speech\.prefetch\(/);
});
