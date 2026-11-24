// Microphone capture at 16 kHz mono with a hard gate (see recorder-worklet.js).
export const TARGET_RATE = 16000;

export class Recorder {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.track = null;
    this.node = null;
    this.micOn = false;
    this.onLevel = null;
    this.onMicChange = null;
    this._pending = null;
  }

  async init() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        // SPEC 7.1: no processing on the signal used for pronunciation and pitch measures.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.track = this.stream.getAudioTracks()[0];
    try {
      // Chrome/Edge resample the mic to the context rate.
      this.ctx = new AudioContext({ sampleRate: TARGET_RATE });
    } catch {
      this.ctx = new AudioContext();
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

  _onMessage(msg) {
    if (msg.type === "level") {
      if (this.onLevel) this.onLevel(msg.rms);
    } else if (msg.type === "chunk" && this._pending) {
      this._pending.chunks.push(msg.data);
    } else if (msg.type === "done" && this._pending) {
      const { chunks, resolve } = this._pending;
      this._pending = null;
      resolve(concat(chunks));
    }
  }

  /** Record exactly `seconds` of audio (resampled to 16 kHz if the context runs at another rate). */
  record(seconds, signal) {
    if (this._pending) return Promise.reject(new Error("recording already in progress"));
    const nativeSamples = Math.round(seconds * this.rate);
    return new Promise((resolve, reject) => {
      const finish = (samples) => {
        resolve(this.rate === TARGET_RATE ? samples : resample(samples, this.rate, seconds));
      };
      this._pending = { chunks: [], resolve: finish };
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
      this.node.port.postMessage({ type: "start", samples: nativeSamples });
    });
  }

  close() {
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.ctx) this.ctx.close();
  }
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

function resample(samples, fromRate, seconds) {
  const outLength = Math.round(seconds * TARGET_RATE);
  const out = new Float32Array(outLength);
  const ratio = fromRate / TARGET_RATE;
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const frac = pos - i0;
    out[i] = (samples[i0] || 0) * (1 - frac) + (samples[i1] || 0) * frac;
  }
  return out;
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
    peak,
    clippedRatio: clipped / Math.max(1, samples.length),
  };
}
