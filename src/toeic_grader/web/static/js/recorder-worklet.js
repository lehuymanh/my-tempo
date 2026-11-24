// AudioWorklet processor: mixes the mic to mono and forwards samples only while a
// recording window is open. Outside the window every sample is dropped, so nothing that
// plays during the prompt can end up in a recording. Window length is counted in samples,
// which makes file durations exact regardless of JavaScript timer jitter.
class GateRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.remaining = 0;
    this.levelSum = 0;
    this.levelCount = 0;
    this.port.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === "start") {
        this.remaining = msg.samples;
      } else if (msg.type === "cancel") {
        this.remaining = 0;
      }
    };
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
      this.port.postMessage({ type: "level", rms: Math.sqrt(this.levelSum / this.levelCount) });
      this.levelSum = 0;
      this.levelCount = 0;
    }
    if (this.remaining > 0) {
      const take = Math.min(n, this.remaining);
      const chunk = mono.slice(0, take);
      this.port.postMessage({ type: "chunk", data: chunk }, [chunk.buffer]);
      this.remaining -= take;
      if (this.remaining === 0) this.port.postMessage({ type: "done" });
    }
    return true;
  }
}

registerProcessor("gate-recorder", GateRecorder);
