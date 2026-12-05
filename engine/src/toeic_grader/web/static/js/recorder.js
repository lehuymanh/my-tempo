// Microphone capture to 16 kHz mono with a hard gate (see recorder-worklet.js).
export const TARGET_RATE = 16000;

// Capture modes (PLAN_PHASE_2 §13.3.3):
//   "context16k": AudioContext at 16 kHz; the browser resamples the mic (default, Phase 1)
//   "native":     AudioContext at the device rate; we low-pass and resample to 16 kHz here
export const CAPTURE_MODES = ["context16k", "native"];

export function preferredCaptureMode() {
  try {
    const mode = window.localStorage.getItem("captureMode");
    return CAPTURE_MODES.includes(mode) ? mode : "context16k";
  } catch {
    return "context16k";
  }
}

// --- page-level diagnostics: hidden time and long tasks ----------------------------------

const diag = { hiddenMs: 0, hiddenSince: null, longTaskMs: 0, hiddenEvents: 0 };
document.addEventListener("visibilitychange", () => {
  const now = performance.now();
  if (document.hidden) {
    diag.hiddenSince = now;
    diag.hiddenEvents++;
  } else if (diag.hiddenSince !== null) {
    diag.hiddenMs += now - diag.hiddenSince;
    diag.hiddenSince = null;
  }
});
if (document.hidden) diag.hiddenSince = performance.now();
try {
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) diag.longTaskMs += entry.duration;
  }).observe({ type: "longtask", buffered: false });
} catch {
  /* longtask entries are not supported in every browser */
}

function hiddenMsNow() {
  return diag.hiddenMs + (diag.hiddenSince !== null ? performance.now() - diag.hiddenSince : 0);
}

export function pageDiagnostics() {
  return { hiddenMs: hiddenMsNow(), longTaskMs: diag.longTaskMs, hiddenEvents: diag.hiddenEvents };
}

/** getUserMedia's failure as a Vietnamese message that says how to fix it (`err.mic` is true). */
export function micError(err) {
  const texts = {
    NotAllowedError: "Trình duyệt đang chặn mic. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép Micrô, rồi tải lại trang.",
    SecurityError: "Trình duyệt đang chặn mic. Bấm biểu tượng ổ khóa cạnh địa chỉ trang, cho phép Micrô, rồi tải lại trang.",
    NotFoundError: "Không tìm thấy mic. Cắm mic, hoặc chọn đúng mic trong Cài đặt âm thanh của Windows, rồi tải lại trang.",
    NotReadableError: "Mic đang bị ứng dụng khác dùng (Zoom, Teams…). Tắt ứng dụng đó rồi tải lại trang.",
  };
  const out = new Error(texts[err && err.name] || `Không mở được mic (${(err && err.name) || err}).`);
  out.mic = true;
  return out;
}

export class Recorder {
  constructor({ mode = preferredCaptureMode() } = {}) {
    this.mode = mode;
    this.ctx = null;
    this.stream = null;
    this.track = null;
    this.node = null;
    this.micOn = false;
    this.onLevel = null;
    this.onMicChange = null;
    this._pending = null;
    this._tickListeners = new Set();
    this.lastTick = null;
  }

  async init() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          // SPEC 7.1: no processing on the signal used for pronunciation and pitch measures.
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (err) {
      throw micError(err);
    }
    this.track = this.stream.getAudioTracks()[0];
    if (this.mode === "native") {
      this.ctx = new AudioContext();
    } else {
      try {
        // Chrome/Edge resample the mic to the context rate.
        this.ctx = new AudioContext({ sampleRate: TARGET_RATE });
      } catch {
        this.ctx = new AudioContext();
      }
    }
    const workletUrl = new URL("./recorder-worklet.js", import.meta.url);
    await this.ctx.audioWorklet.addModule(workletUrl);
    const source = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "gate-recorder");
    const sink = this.ctx.createGain();
    sink.gain.value = 0;
    source.connect(this.node).connect(sink).connect(this.ctx.destination);
    this.node.port.onmessage = (event) => this._onMessage(event.data);
    this.setMic(false);
  }

  get rate() {
    return this.ctx ? this.ctx.sampleRate : TARGET_RATE;
  }

  async resume() {
    if (this.ctx && this.ctx.state !== "running") await this.ctx.resume();
  }

  /** Enable or disable the mic track. A disabled track only delivers silence. */
  setMic(on) {
    if (this.track) this.track.enabled = on;
    this.micOn = on;
    if (this.onMicChange) this.onMicChange(on);
  }

  /** Subscribe to the audio heartbeat (every 50 ms of audio). Returns an unsubscribe function. */
  onTick(fn) {
    this._tickListeners.add(fn);
    return () => this._tickListeners.delete(fn);
  }

  _onMessage(msg) {
    const p = this._pending;
    if (msg.type === "level") {
      const now = performance.now();
      if (p && p.opened && this.lastTick) p.maxTickGapMs = Math.max(p.maxTickGapMs, now - this.lastTick);
      this.lastTick = now;
      if (this.onLevel) this.onLevel(msg.rms);
      for (const fn of this._tickListeners) fn(msg);
    } else if (!p) {
      return;
    } else if (msg.type === "opened") {
      p.opened = { perf: performance.now(), stamp: outputStamp(this.ctx), waited: msg.waited / this.rate, toneSeen: msg.toneSeen };
      p.hiddenAtOpen = hiddenMsNow();
      p.longAtOpen = diag.longTaskMs;
      if (p.onOpen) p.onOpen(p.opened);
    } else if (msg.type === "progress") {
      if (p.onProgress) p.onProgress(msg.recorded / this.rate);
    } else if (msg.type === "mark") {
      if (p.onMark) p.onMark(msg.samples / this.rate);
    } else if (msg.type === "chunk") {
      p.chunks.push(msg.data);
    } else if (msg.type === "done") {
      this._pending = null;
      p.resolve(this._finish(p));
    }
  }

  _finish(p) {
    const raw = concat(p.chunks);
    const nativeSeconds = raw.length / this.rate;
    const samples = this.rate === TARGET_RATE ? raw : resampleTo16k(raw, this.rate, p.seconds);
    const end = { perf: performance.now(), stamp: outputStamp(this.ctx) };
    const wallS = p.opened ? (end.perf - p.opened.perf) / 1000 : null;
    let clockDriftS = null;
    if (p.opened && p.opened.stamp && end.stamp) {
      const ctxS = end.stamp.contextTime - p.opened.stamp.contextTime;
      const perfS = (end.stamp.performanceTime - p.opened.stamp.performanceTime) / 1000;
      clockDriftS = round3(perfS - ctxS);
    }
    const stats = this.ctx.playbackStats ? snapshotStats(this.ctx.playbackStats) : null;
    return {
      samples,
      diag: {
        capture_mode: this.mode,
        context_rate: this.rate,
        beep_guard_waited_s: p.opened ? round3(p.opened.waited) : null,
        beep_tone_seen: p.opened ? p.opened.toneSeen : null,
        recorded_s: round3(nativeSeconds),
        wall_s: wallS !== null ? round3(wallS) : null,
        // Positive: the audio clock delivered fewer samples than real time elapsed.
        shortfall_s: wallS !== null ? round3(wallS - nativeSeconds) : null,
        clock_drift_s: clockDriftS,
        max_tick_gap_ms: Math.round(p.maxTickGapMs),
        hidden_ms: p.hiddenAtOpen !== undefined ? Math.round(hiddenMsNow() - p.hiddenAtOpen) : null,
        long_task_ms: p.longAtOpen !== undefined ? Math.round(diag.longTaskMs - p.longAtOpen) : null,
        playback_stats: stats,
      },
    };
  }

  /**
   * Record one window. Resolves with `{samples, diag}` (16 kHz samples and diagnostics).
   * `guard`: keep the window closed while the beep tail is still reaching the mic.
   * `marks`: seconds at which `onMark` fires (counted in recorded samples).
   */
  recordWindow(seconds, { signal, guard = false, marks = [], onOpen, onProgress, onMark } = {}) {
    if (this._pending) return Promise.reject(new Error("recording already in progress"));
    const rate = this.rate;
    return new Promise((resolve, reject) => {
      this._pending = { chunks: [], resolve, seconds, opened: null, maxTickGapMs: 0, onOpen, onProgress, onMark };
      if (signal) {
        signal.addEventListener(
          "abort",
          () => {
            if (!this._pending) return;
            this._pending = null;
            this.node.port.postMessage({ type: "cancel" });
            reject(new DOMException("aborted", "AbortError"));
          },
          { once: true },
        );
      }
      const msg = {
        type: "start",
        samples: Math.round(seconds * rate),
        marks: marks.map((s) => Math.round(s * rate)),
      };
      if (guard) {
        msg.guard = {
          freq: 1000,
          // Wait this long for the tail to show up before assuming there is none
          // (headphones), and never longer than maxSamples in total.
          noToneSamples: Math.round(0.15 * rate),
          maxSamples: Math.round(0.6 * rate),
        };
      }
      this.node.port.postMessage(msg);
    });
  }

  /** Record exactly `seconds` of audio; resolves with 16 kHz samples (used by the mic check). */
  async record(seconds, signal) {
    const { samples } = await this.recordWindow(seconds, { signal });
    return samples;
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) this.ctx.close();
  }
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

function outputStamp(ctx) {
  try {
    const s = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
    return s && s.performanceTime ? { contextTime: s.contextTime, performanceTime: s.performanceTime } : null;
  } catch {
    return null;
  }
}

function snapshotStats(stats) {
  const out = {};
  for (const key in stats) {
    const v = stats[key];
    if (typeof v === "number") out[key] = v;
  }
  return out;
}

function concat(chunks) {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/** Windowed-sinc low-pass FIR (Blackman window). `cutoff` is a fraction of the input rate. */
function lowpassTaps(cutoff, numTaps) {
  const taps = new Float32Array(numTaps);
  const m = numTaps - 1;
  let sum = 0;
  for (let i = 0; i < numTaps; i++) {
    const x = i - m / 2;
    const sinc = x === 0 ? 2 * cutoff : Math.sin(2 * Math.PI * cutoff * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / m) + 0.08 * Math.cos((4 * Math.PI * i) / m);
    taps[i] = sinc * w;
    sum += taps[i];
  }
  for (let i = 0; i < numTaps; i++) taps[i] /= sum;
  return taps;
}

/**
 * Resample to 16 kHz with an anti-aliasing low-pass at 7.2 kHz, then linear interpolation.
 * The output always has exactly `seconds` * 16000 samples.
 */
export function resampleTo16k(samples, fromRate, seconds) {
  const outLength = Math.round(seconds * TARGET_RATE);
  let src = samples;
  if (fromRate > TARGET_RATE) {
    const taps = lowpassTaps(7200 / fromRate, 63);
    const half = (taps.length - 1) / 2;
    const filtered = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      let acc = 0;
      for (let k = 0; k < taps.length; k++) {
        const j = i + k - half;
        if (j >= 0 && j < samples.length) acc += taps[k] * samples[j];
      }
      filtered[i] = acc;
    }
    src = filtered;
  }
  const out = new Float32Array(outLength);
  const ratio = fromRate / TARGET_RATE;
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, src.length - 1);
    const frac = pos - i0;
    out[i] = (src[i0] || 0) * (1 - frac) + (src[i1] || 0) * frac;
  }
  return out;
}

/**
 * Count sample jumps aligned on one phase of the 10 ms capture grid (160 samples at
 * 16 kHz): the signature of a browser input FIFO dropping or repeating frames. Same method
 * as `count_capture_glitches` in pipeline/signal.py.
 */
export function countCaptureGlitches(x, period = 160) {
  if (x.length < 2 * period) return 0;
  const win = 256;
  const n = Math.floor((x.length - 1) / win);
  const counts = new Int32Array(period);
  let hits = 0;
  const block = new Float64Array(win);
  for (let b = 0; b < n; b++) {
    for (let i = 0; i < win; i++) block[i] = Math.abs(x[b * win + i + 1] - x[b * win + i]);
    const sorted = Float64Array.from(block).sort();
    const scale = (sorted[win / 2 - 1] + sorted[win / 2]) / 2 + 1 / 32768;
    for (let i = 0; i < win; i++) {
      if (block[i] > 12 * scale && block[i] > 400 / 32768) {
        counts[(b * win + i + 1) % period]++;
        hits++;
      }
    }
  }
  if (hits < 5) return 0;
  const top = Math.max(...counts);
  return top >= 5 ? Math.max(0, Math.round(top - (hits / period) * 3)) : 0;
}

/** Encode mono float samples as a 16-bit PCM WAV blob. */
export function encodeWav(samples, rate = TARGET_RATE) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** Basic level statistics used by the mic check. */
export function levelStats(samples) {
  let sum = 0;
  let clipped = 0;
  let peak = 0;
  for (const s of samples) {
    const a = Math.abs(s);
    sum += s * s;
    if (a >= 0.99) clipped++;
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return {
    rmsDbfs: rms > 0 ? 20 * Math.log10(rms) : -120,
    speechDbfs: speechLevelDbfs(samples),
    peak,
    clippedRatio: clipped / Math.max(1, samples.length),
  };
}

/**
 * Level of the voiced part only (null when nothing was said): 20 ms frames more than 10 dB above
 * the quietest fifth of the recording, as the analysis's speech_level_dbfs uses VAD frames.
 */
export function speechLevelDbfs(samples, frame = 320) {
  const power = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let e = 0;
    for (let j = i; j < i + frame; j++) e += samples[j] * samples[j];
    power.push(e / frame);
  }
  if (!power.length) return null;
  const floor = [...power].sort((a, b) => a - b)[Math.floor(power.length * 0.2)];
  const voiced = power.filter((p) => p > floor * 10 && p > 1e-7); // +10 dB, above -70 dBFS
  if (!voiced.length) return null;
  return 10 * Math.log10(voiced.reduce((a, b) => a + b, 0) / voiced.length);
}
