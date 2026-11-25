// AudioWorklet processor: mixes the mic to mono and forwards samples only while a
// recording window is open. Outside the window every sample is dropped, so nothing that
// plays during the prompt can end up in a recording. Window length is counted in samples,
// which makes file durations exact regardless of JavaScript timer jitter.
//
// Messages to the page:
//   level    every 50 ms of audio: mic RMS plus the audio clock (also used as a heartbeat
//            that keeps phase timers running when the browser throttles setTimeout)
//   opened   the window opened (after the beep guard), with how long the guard waited
//   progress every 100 ms of recorded audio: samples recorded so far
//   mark     a requested sample count was reached (e.g. end of the response window)
//   chunk    recorded samples
//   done     the requested number of samples has been recorded
//
// Beep guard (PLAN_PHASE_2 §7A): the beep leaves the speakers some time after the page
// stops it, so its tail can reach the mic. While guarding, the window stays closed as long
// as the input is dominated by the beep frequency; it opens on the first block without it.
class GateRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.state = "idle"; // idle | guard | recording
    this.remaining = 0;
    this.recorded = 0;
    this.marks = [];
    this.guard = null;
    this.levelSum = 0;
    this.levelCount = 0;
    this.progressEvery = Math.round(sampleRate / 10);
    this.nextProgress = this.progressEvery;
    this.port.onmessage = (event) => this.handle(event.data);
    // A start message can also come with the constructor (used by OfflineAudioContext tests,
    // where rendering may finish before any port message reaches the audio thread).
    const initial = options && options.processorOptions && options.processorOptions.start;
    if (initial) this.handle({ type: "start", ...initial });
  }

  handle(msg) {
    {
      if (msg.type === "start") {
        this.remaining = msg.samples;
        this.recorded = 0;
        this.nextProgress = this.progressEvery;
        this.marks = (msg.marks || []).slice().sort((a, b) => a - b);
        if (msg.guard) {
          this.state = "guard";
          this.guard = { ...msg.guard, waited: 0, toneSeen: false };
        } else {
          this.state = "recording";
          this.port.postMessage({ type: "opened", waited: 0, toneSeen: false, frame: currentFrame });
        }
      } else if (msg.type === "cancel") {
        this.state = "idle";
        this.remaining = 0;
      }
    }
  }

  // Share of the block's energy at `freq` (Goertzel); about 1.0 for a pure tone.
  toneRatio(block, freq) {
    const n = block.length;
    let energy = 0;
    for (let i = 0; i < n; i++) energy += block[i] * block[i];
    if (energy < 1e-9) return { ratio: 0, rms: 0 };
    const k = 2 * Math.cos((2 * Math.PI * freq) / sampleRate);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = block[i] + k * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = s1 * s1 + s2 * s2 - k * s1 * s2;
    return { ratio: power / ((energy * n) / 2), rms: Math.sqrt(energy / n) };
  }

  // Returns true when the window should open on this block.
  guardStep(block) {
    const g = this.guard;
    const { ratio, rms } = this.toneRatio(block, g.freq);
    const tone = rms > 0.001 && ratio > 0.3;
    if (tone) g.toneSeen = true;
    const open =
      g.waited >= g.maxSamples ||
      (!tone && g.toneSeen) ||
      (!tone && !g.toneSeen && g.waited >= g.noToneSamples);
    if (!open) g.waited += block.length;
    return open;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0 || !input[0]) return true;
    const n = input[0].length;
    const mono = new Float32Array(n);
    for (let c = 0; c < input.length; c++) {
      const channel = input[c];
      for (let i = 0; i < n; i++) mono[i] += channel[i] / input.length;
    }
    let sum = 0;
    for (let i = 0; i < n; i++) sum += mono[i] * mono[i];
    this.levelSum += sum;
    this.levelCount += n;
    if (this.levelCount >= sampleRate / 20) {
      this.port.postMessage({
        type: "level",
        rms: Math.sqrt(this.levelSum / this.levelCount),
        time: currentTime,
        frame: currentFrame,
      });
      this.levelSum = 0;
      this.levelCount = 0;
    }
    if (this.state === "guard" && this.guardStep(mono)) {
      this.state = "recording";
      this.port.postMessage({
        type: "opened",
        waited: this.guard.waited,
        toneSeen: this.guard.toneSeen,
        frame: currentFrame,
      });
    }
    if (this.state === "recording" && this.remaining > 0) {
      const take = Math.min(n, this.remaining);
      const chunk = mono.slice(0, take);
      this.port.postMessage({ type: "chunk", data: chunk }, [chunk.buffer]);
      this.remaining -= take;
      this.recorded += take;
      while (this.marks.length && this.recorded >= this.marks[0]) {
        this.port.postMessage({ type: "mark", samples: this.marks.shift() });
      }
      if (this.recorded >= this.nextProgress) {
        this.port.postMessage({ type: "progress", recorded: this.recorded });
        this.nextProgress += this.progressEvery;
      }
      if (this.remaining === 0) {
        this.state = "idle";
        this.port.postMessage({ type: "done", recorded: this.recorded });
      }
    }
    return true;
  }
}

registerProcessor("gate-recorder", GateRecorder);
