/**
 * Phát âm tự nhiên v7-3 (Tầng 1 Web Speech xếp hạng giọng Natural + Tầng 2 Kokoro-82M ONNX offline qua sw.js & settings.js).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT } from '../lib/content.mjs';

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createHarness({ voices = [], swReady = true, ttsState = 'ready', ttsFailSpeak = false, mode = 'server' } = {}) {
  const calls = { ttsStatus: 0, ttsSpeak: [], played: [], spoken: [], revoked: [], swStatus: 0 };
  const storeData = {
    version: 4,
    settings: {
      speech: {
        accent: 'us',
        speed: 1,
        allowOnline: false,
        allowOnlineSentences: false,
        preferRecordings: true,
        neural: true,
        neuralVoices: { us: 'af_heart', uk: 'bf_emma' },
        voices: { us: null, uk: null, au: null, ca: null },
      },
    },
  };
  let blobSeq = 0;
  class FakeAudio {
    constructor(src) { this.src = src; calls.played.push(this); }
    addEventListener() {}
    play() { return Promise.resolve(); }
    pause() {}
  }
  class Utterance { constructor(t) { this.text = t; } }
  const synth = {
    getVoices: () => voices,
    addEventListener() {},
    cancel() {},
    paused: false,
    speak(u) { calls.spoken.push(u); setTimeout(() => u.onstart && u.onstart(), 0); },
  };
  class MockURL extends URL {
    static createObjectURL() { return `blob:nhip/${++blobSeq}`; }
    static revokeObjectURL(u) { calls.revoked.push(u); }
  }
  const windowObj = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: Utterance,
    Audio: FakeAudio,
    URL: MockURL,
    addEventListener() {},
  };
  const ctx = vm.createContext({
    window: windowObj,
    document: { querySelector: () => (mode === 'server' ? {} : null), createElement: () => ({}) },
    console,
    Date,
    Math,
    JSON,
    Map,
    Set,
    URL: windowObj.URL,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    fetch: async (url) => {
      if (url === '/api/sw-status') {
        calls.swStatus += 1;
        return { ok: true, status: 200, text: async () => JSON.stringify({ state: swReady ? 'ready' : 'stopped', message: '', version: '0.7.1' }) };
      }
      if (url === '/api/sw/tts/status') {
        calls.ttsStatus += 1;
        return { ok: true, status: 200, text: async () => JSON.stringify({ state: ttsState, variant: 'int8', message: 'Sẵn sàng' }) };
      }
      if (url === '/api/sw/tts') {
        if (ttsFailSpeak) return { ok: false, status: 503, text: async () => JSON.stringify({ detail: 'Chưa tải model' }) };
        return { ok: true, status: 200, blob: async () => ({ size: 128, type: 'audio/wav' }) };
      }
      throw new Error(`Unexpected fetch: ${url}`);
    },
  });
  for (const f of ['js/core/namespace.js', 'js/core/utils.js', 'js/core/html.js', 'js/core/events.js', 'js/core/sw.js', 'js/core/speech.js']) {
    vm.runInContext(read(f), ctx, { filename: f });
  }
  const TA = windowObj.TA;
  TA.storage = { mode };
  TA.store = { get: () => storeData, update(fn) { fn(storeData); } };
  if (ttsFailSpeak === 'spy') {
    TA.sw.ttsSpeak = async (payload) => { calls.ttsSpeak.push(payload); throw new Error('network'); };
  } else {
    const origSpeak = TA.sw.ttsSpeak;
    TA.sw.ttsSpeak = async (payload, opts) => { calls.ttsSpeak.push(payload); return origSpeak(payload, opts); };
  }
  return { TA, calls, storeData };
}

test('v7-3 Tầng 1: voiceScore/voiceTier ưu tiên Natural cục bộ & Edge Natural hơn SAPI5 cũ (David/Zira)', () => {
  const { TA } = createHarness();
  const S = TA.speech;
  const david = { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, voiceURI: 'david' };
  const win11Natural = { name: 'Microsoft Andrew Online (Natural) - English (United States)', lang: 'en-US', localService: true, voiceURI: 'andrew' };
  const edgeNatural = { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US', localService: false, voiceURI: 'aria' };
  const google = { name: 'Google US English', lang: 'en-US', localService: false, voiceURI: 'gus' };

  assert.equal(S.voiceTier(david), 'legacy');
  assert.equal(S.voiceTier(edgeNatural), 'natural');
  assert.equal(S.voiceTier(win11Natural), 'natural');
  assert.equal(S.isSapi(win11Natural), false, 'giọng Windows Natural không bị ép nấc SAPI5');

  assert.ok(S.voiceScore(win11Natural) > S.voiceScore(edgeNatural));
  assert.ok(S.voiceScore(edgeNatural) > S.voiceScore(google));
  assert.ok(S.voiceScore(google) > S.voiceScore(david));

  // Offline: Natural cục bộ thắng David
  assert.equal(S.pickVoice([david, win11Natural, edgeNatural], 'us', { allowOnline: false, word: true }).voice, win11Natural);
  // Bật online: Edge Natural thắng David khi chỉ có David local
  assert.equal(S.pickVoice([david, google, edgeNatural], 'us', { allowOnline: true, word: true }).voice, edgeNatural);
  // Sắp xếp voicesFor đưa giọng tự nhiên nhất lên đầu
  assert.deepEqual(S.voicesFor([david, google, edgeNatural], 'us', { allowOnline: true }).map((v) => v.voiceURI), ['aria', 'gus', 'david']);
});

test('v7-3 Tầng 2: say() dùng Kokoro neural khi ready, cache Blob URL, và rơi êm về Web Speech khi engine tắt hoặc lỗi', async () => {
  const david = { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, voiceURI: 'david' };
  const h = createHarness({ voices: [david], swReady: true, ttsState: 'ready' });
  const r1 = await h.TA.speech.say('Please confirm the itinerary.', { kind: 'sentence', accent: 'us', speed: 0.8 });
  assert.deepEqual([r1.ok, r1.source, r1.voice], [true, 'neural', 'af_heart']);
  assert.equal(h.calls.ttsSpeak.length, 1);
  assert.equal(h.calls.played[0].src, 'blob:nhip/1');

  // Lần đọc thứ 2 cùng câu & tốc độ dùng cache Blob URL, không gọi lại POST /api/sw/tts
  const r2 = await h.TA.speech.say('Please confirm the itinerary.', { kind: 'sentence', accent: 'us', speed: 0.8 });
  assert.equal(r2.source, 'neural');
  assert.equal(h.calls.ttsSpeak.length, 1);
  assert.equal(h.calls.played[1].src, 'blob:nhip/1');

  // Engine stopped: không gọi /api/sw/tts/status (tránh lỗi 503 console), rơi êm về Web Speech
  const hOff = createHarness({ voices: [david], swReady: false, ttsState: 'missing' });
  const rOff = await hOff.TA.speech.say('Hello world.', { kind: 'sentence' });
  assert.equal(rOff.source, 'tts');
  assert.equal(hOff.calls.ttsStatus, 0);
  assert.equal(hOff.calls.spoken.length, 1);

  // Lỗi từ /api/sw/tts: rơi êm về Web Speech không văng lỗi
  const hErr = createHarness({ voices: [david], swReady: true, ttsState: 'ready', ttsFailSpeak: true });
  const rErr = await hErr.TA.speech.say('Fallback works.', { kind: 'sentence' });
  assert.equal(rErr.source, 'tts');
  assert.equal(hErr.calls.spoken.length, 1);
});

test('v7-3 Giao diện Cài đặt #phat-am: có khối Kokoro-82M, chọn giọng Mỹ/Anh, nút tải/huỷ/xoá và tuỳ chọn đọc câu ví dụ', () => {
  const settings = read('js/features/settings.js');
  const sw = read('js/core/sw.js');
  assert.match(settings, /data-tts-neural/);
  assert.match(settings, /data-tts-variant/);
  assert.match(settings, /data-tts-download/);
  assert.match(settings, /data-tts-cancel/);
  assert.match(settings, /data-tts-delete/);
  assert.match(settings, /data-tts-sample/);
  assert.match(settings, /data-neural-voice/);
  assert.match(settings, /allowOnlineSentences/);
  assert.match(settings, /variant:\s*'fp16'/);
  assert.match(sw, /ttsSpeak/);
  assert.match(sw, /ttsDownload\s*=\s*\(variant\s*=\s*'fp16'/);
  assert.match(sw, /ttsDeleteModel/);
});
