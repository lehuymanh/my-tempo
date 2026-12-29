/** Bộ ghi âm 16 kHz mono (AudioWorklet qua Blob URL) có chặn đuôi bíp Goertzel 1000 Hz và mã hoá WAV 16-bit PCM. */
(function (TA) {
  'use strict';

  const TARGET_RATE = 16000;
  const CAPTURE_MODES = ['context16k', 'native'];

  // Mã AudioWorklet GateRecorder (khớp engine/src/toeic_grader/web/static/js/recorder-worklet.js)
  const WORKLET_SOURCE = `
class GateRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.state = "idle";
    this.remaining = 0;
    this.recorded = 0;
    this.marks = [];
    this.guard = null;
    this.levelSum = 0;
    this.levelCount = 0;
    this.progressEvery = Math.round(sampleRate / 10);
    this.nextProgress = this.progressEvery;
    this.port.onmessage = (event) => this.handle(event.data);
    const initial = options && options.processorOptions && options.processorOptions.start;
    if (initial) this.handle({ type: "start", ...initial });
  }
  handle(msg) {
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
  toneRatio(block, freq) {
    const n = block.length;
    let energy = 0;
    for (let i = 0; i < n; i++) energy += block[i] * block[i];
    if (energy < 1e-9) return { ratio: 0, rms: 0 };
    const k = 2 * Math.cos((2 * Math.PI * freq) / sampleRate);
    let s1 = 0, s2 = 0;
    for (let i = 0; i < n; i++) {
      const s0 = block[i] + k * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    const power = s1 * s1 + s2 * s2 - k * s1 * s2;
    return { ratio: power / ((energy * n) / 2), rms: Math.sqrt(energy / n) };
  }
  guardStep(block) {
    const g = this.guard;
    const { ratio, rms } = this.toneRatio(block, g.freq);
    const tone = rms > 0.001 && ratio > 0.3;
    if (tone) g.toneSeen = true;
    const open = g.waited >= g.maxSamples || (!tone && g.toneSeen) || (!tone && !g.toneSeen && g.waited >= g.noToneSamples);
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
      this.port.postMessage({ type: "level", rms: Math.sqrt(this.levelSum / this.levelCount), time: currentTime, frame: currentFrame });
      this.levelSum = 0;
      this.levelCount = 0;
    }
    if (this.state === "guard" && this.guardStep(mono)) {
      this.state = "recording";
      this.port.postMessage({ type: "opened", waited: this.guard.waited, toneSeen: this.guard.toneSeen, frame: currentFrame });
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
`;

  function preferredCaptureMode() {
    try {
      const mode = localStorage.getItem('nhip-sw-capture-mode');
      return CAPTURE_MODES.includes(mode) ? mode : 'context16k';
    } catch {
      return 'context16k';
    }
  }

  const perfNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

  const diag = { hiddenMs: 0, hiddenSince: null, longTaskMs: 0, hiddenEvents: 0 };
  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      const now = perfNow();
      if (document.hidden) {
        diag.hiddenSince = now;
        diag.hiddenEvents += 1;
      } else if (diag.hiddenSince !== null) {
        diag.hiddenMs += now - diag.hiddenSince;
        diag.hiddenSince = null;
      }
    });
    if (document.hidden) diag.hiddenSince = perfNow();
  }
  if (typeof PerformanceObserver === 'function') {
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) diag.longTaskMs += entry.duration;
      }).observe({ type: 'longtask', buffered: false });
    } catch { /* trình duyệt không hỗ trợ longtask */ }
  }

  function hiddenMsNow() {
    return diag.hiddenMs + (diag.hiddenSince !== null ? perfNow() - diag.hiddenSince : 0);
  }

  function pageDiagnostics() {
    return { hiddenMs: hiddenMsNow(), longTaskMs: diag.longTaskMs, hiddenEvents: diag.hiddenEvents };
  }

  /** Nhịp mở bằng biểu tượng là cửa sổ riêng (`--app`): không có thanh địa chỉ, không có nút menu của trình duyệt. */
  function isAppWindow() {
    return typeof matchMedia === 'function' && ['standalone', 'minimal-ui', 'window-controls-overlay'].some((m) => {
      const q = matchMedia(`(display-mode: ${m})`);
      return !!(q && q.matches);
    });
  }

  function soundSettingsText(os = TA.sw.osName()) {
    return {
      mac: 'Cài đặt hệ thống → Âm thanh → Đầu vào',
      win: 'Cài đặt âm thanh của Windows',
    }[os] || 'cài đặt âm thanh của máy';
  }

  // Lời báo theo hệ điều hành (P6, kiểm thử đa góc nhìn): macOS, Windows còn chặn micro ở cài đặt quyền riêng tư của máy.
  function micError(err, os = TA.sw.osName(), appWindow = isAppWindow()) {
    const allow = 'bấm biểu tượng ở bên trái thanh địa chỉ, chọn cho phép Micrô';
    const address = (typeof location !== 'undefined' && location && location.origin && location.origin !== 'null' && location.origin) || 'http://127.0.0.1:5180';
    // Cùng một trình duyệt nên quyền cho phép ở thẻ thường dùng được ngay cho cửa sổ Nhịp
    const blocked = appWindow
      ? `Trình duyệt đang chặn mic, mà cửa sổ này không có thanh địa chỉ để mở lại. Mở một cửa sổ Chrome hoặc Edge bình thường, vào ${address}, ${allow}. Xong quay lại đây thử lại.`
      : `Trình duyệt đang chặn mic. ${allow[0].toUpperCase()}${allow.slice(1)}, rồi thử lại.`;
    const osPrivacy = {
      mac: ' Vẫn bị chặn thì mở Cài đặt hệ thống → Quyền riêng tư & Bảo mật → Micrô, bật cho trình duyệt.',
      win: ' Vẫn bị chặn thì mở Cài đặt → Quyền riêng tư & bảo mật → Micrô, bật cho trình duyệt.',
      other: '',
    }[os] || '';
    const soundSettings = soundSettingsText(os);
    const texts = {
      NotAllowedError: blocked + osPrivacy,
      SecurityError: blocked + osPrivacy,
      NotFoundError: `Không tìm thấy mic. Cắm mic hoặc chọn đúng mic trong ${soundSettings} rồi thử lại.`,
      NotReadableError: 'Mic đang bị ứng dụng khác dùng (Zoom, Teams…). Tắt ứng dụng đó rồi thử lại.',
    };
    const name = err && err.name;
    const out = new Error(texts[name] || `Không mở được mic (${name || err}).`);
    out.mic = true;
    return out;
  }

  // Kiểm tra micro: mức RMS lớn nhất trong lúc kiểm dưới khoảng −66 dBFS nghĩa là micro không thu được tiếng nào
  // (tắt tiếng, chọn nhầm thiết bị, mic hỏng); tiếng ồn phòng yên tĩnh vẫn cao hơn mức này.
  const MIC_QUIET_RMS = 0.0005;
  function micCheckVerdict(levels) {
    const peak = Math.max(0, ...(levels || []).map((x) => Number(x) || 0));
    return peak < MIC_QUIET_RMS ? 'quiet' : 'ok';
  }

  // Mức "tiếng nhỏ" (micro-that-1): mic nghe được nhưng giọng quá nhỏ thì chữ chép sai nhiều. Đo trên phần đang nói, không
  // phải tiếng nền: lấy các khung gần mức lớn nhất (trong 15 dB so với khung ở phân vị 90, khung to hơn bị chặn ở +3 dB nên một tiếng
  // gõ không đánh lừa được) rồi tính mức trung bình của chúng. Dưới -42 dBFS thì báo nhỏ. Không đổi tệp ghi, không bật tự chỉnh âm lượng.
  const MIC_LOW_DBFS = -42;
  // Giọng nói thường không bao giờ có mức trung bình trên -8 dBFS; trên mức này tiếng gần như chắc chắn bị cắt đỉnh (mic khuếch đại quá to).
  const MIC_HOT_DBFS = -8;
  // Giọng nói lên xuống theo âm tiết (thường trên 10 dB); quạt, máy lạnh, phòng yên thì mức gần như không đổi.
  const MIC_STEADY_DB = 5;
  const MIC_STEADY_MIN = 20;   // đủ khung mới kết luận (khoảng 1 giây)
  function micLevelCheck(levels) {
    if (micCheckVerdict(levels) === 'quiet') return { state: 'quiet', dbfs: null };
    const powers = (levels || []).map((x) => (Number(x) || 0) ** 2).filter((p) => p > 0).sort((a, b) => a - b);
    if (!powers.length) return { state: 'quiet', dbfs: null };
    const ref = powers[Math.min(powers.length - 1, Math.floor(powers.length * 0.9))];
    const active = powers.filter((p) => p >= ref / 31.62);
    const mean = active.reduce((a, b) => a + Math.min(b, ref * 2), 0) / active.length; // khung quá to bị chặn ở +3 dB
    const dbfs = Math.round(10 * Math.log10(mean) * 10) / 10;
    const at = (p) => powers[Math.min(powers.length - 1, Math.floor(powers.length * p))];
    if (powers.length >= MIC_STEADY_MIN && 10 * Math.log10(at(0.95) / at(0.1)) < MIC_STEADY_DB) return { state: 'noise', dbfs };
    return { state: dbfs < MIC_LOW_DBFS ? 'low' : dbfs > MIC_HOT_DBFS ? 'hot' : 'ok', dbfs };
  }

  // Bản ghi cả lượt không có khung 20 ms nào vượt ngưỡng "mic không thu được tiếng" của bước kiểm tra mic:
  // mic đã ngắt, tắt tiếng hoặc thiết bị ngủ (tiếng ồn phòng yên tĩnh vẫn cao hơn).
  function isSilent(samples, frame = 320) {
    if (!samples || !samples.length) return true;
    const limit = MIC_QUIET_RMS * MIC_QUIET_RMS * frame;
    for (let i = 0; i < samples.length; i += frame) {
      const end = Math.min(samples.length, i + frame);
      let e = 0;
      for (let j = i; j < end; j++) e += samples[j] * samples[j];
      if (e * (frame / (end - i)) >= limit) return false;
    }
    return true;
  }

  // AudioContext bị tạm dừng giữa lượt ghi (tai nghe Bluetooth ngủ, đổi thiết bị âm thanh): thử chạy lại,
  // quá thời gian này vẫn chưa chạy thì kết thúc lượt ghi để phòng luyện báo người học thay vì treo.
  const RESUME_WAIT_MS = 1500;

  function round3(x) {
    return Math.round(x * 1000) / 1000;
  }

  function outputStamp(ctx) {
    try {
      const s = ctx && ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
      return s && s.performanceTime ? { contextTime: s.contextTime, performanceTime: s.performanceTime } : null;
    } catch {
      return null;
    }
  }

  function concatChunks(chunks) {
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const out = new Float32Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.length;
    }
    return out;
  }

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

  function resampleTo16k(samples, fromRate, seconds) {
    if (fromRate === TARGET_RATE && seconds == null) return samples;
    const dur = seconds != null ? seconds : (fromRate > 0 ? samples.length / fromRate : 0);
    const outLength = Math.round(dur * TARGET_RATE);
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

  function countCaptureGlitches(x, period = 160) {
    if (!x || x.length < 2 * period) return 0;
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
          counts[(b * win + i + 1) % period] += 1;
          hits += 1;
        }
      }
    }
    if (hits < 5) return 0;
    const top = Math.max(...counts);
    return top >= 5 ? Math.max(0, Math.round(top - (hits / period) * 3)) : 0;
  }

  function encodeWavBuffer(samples, rate = TARGET_RATE) {
    const len = samples ? samples.length : 0;
    const buffer = new ArrayBuffer(44 + len * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + len * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, len * 2, true);
    let offset = 44;
    for (let i = 0; i < len; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buffer;
  }

  function encodeWav(samples, rate = TARGET_RATE) {
    return new Blob([encodeWavBuffer(samples, rate)], { type: 'audio/wav' });
  }

  function speechLevelDbfs(samples, frame = 320) {
    if (!samples || samples.length < frame) return null;
    const power = [];
    for (let i = 0; i + frame <= samples.length; i += frame) {
      let e = 0;
      for (let j = i; j < i + frame; j++) e += samples[j] * samples[j];
      power.push(e / frame);
    }
    if (!power.length) return null;
    const floor = [...power].sort((a, b) => a - b)[Math.floor(power.length * 0.2)];
    const voiced = power.filter((p) => p > floor * 10 && p > 1e-7);
    if (!voiced.length) return null;
    return 10 * Math.log10(voiced.reduce((a, b) => a + b, 0) / voiced.length);
  }

  function beep(ctx, { frequency = 1000, duration = 0.4, level = 0.4 } = {}) {
    if (!ctx || typeof ctx.createOscillator !== 'function') return Promise.resolve();
    return new Promise((resolve) => {
      // C4-07: AudioContext tạm dừng (tab nền, chính sách tự phát) thì onended không bao giờ tới; hẹn giờ thật để luồng ghi âm không kẹt
      const timer = setTimeout(resolve, Math.round(duration * 1000) + 1500);
      const done = () => { clearTimeout(timer); resolve(); };
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency;
      const t0 = ctx.currentTime + 0.02;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(level, t0 + 0.01);
      gain.gain.setValueAtTime(level, t0 + duration - 0.03);
      gain.gain.linearRampToValueAtTime(0, t0 + duration);
      osc.connect(gain).connect(ctx.destination);
      osc.onended = done;
      osc.start(t0);
      osc.stop(t0 + duration);
    });
  }

  // Hai cửa sổ Nhịp cùng mở micro thì hai bài lẫn tiếng nhau: báo ở cả hai
  let mics = null;
  try { mics = typeof window.BroadcastChannel === 'function' ? new window.BroadcastChannel('nhip-mic') : null; } catch { /* bỏ qua */ }
  if (mics) {
    mics.onmessage = ({ data }) => {
      if (!live.size) return;
      if (data === 'mo') mics.postMessage('dang-mo');
      if (TA.ui) TA.ui.toast('Một cửa sổ Nhịp khác cũng đang mở micro, hai bài sẽ lẫn tiếng nhau. Bạn nên đóng bớt một cửa sổ.', { type: 'info', timeout: 8000 });
    };
  }
  const live = new Set(); // bộ ghi chưa đóng: recording() cho "Thoát Nhịp" biết có đang ghi âm không
  class Recorder {
    constructor({ mode = preferredCaptureMode() } = {}) {
      live.add(this);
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
      this._closed = false;
      this._resumeTimer = null;
    }

    async init() {
      if (!navigator || !navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        throw micError({ name: 'NotFoundError' });
      }
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (err) {
        throw micError(err);
      }
      this.track = this.stream.getAudioTracks()[0] || null;
      this.announce();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (this.mode === 'native') {
        this.ctx = new AudioCtx();
      } else {
        try {
          this.ctx = new AudioCtx({ sampleRate: TARGET_RATE });
        } catch {
          this.ctx = new AudioCtx();
        }
      }
      const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      try {
        await this.ctx.audioWorklet.addModule(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(this.ctx, 'gate-recorder');
      const sink = this.ctx.createGain();
      sink.gain.value = 0;
      source.connect(this.node).connect(sink).connect(this.ctx.destination);
      this.node.port.onmessage = (event) => this._onMessage(event.data);
      // Theo dõi sức khoẻ trong lúc ghi: mic rút / hỏng ('ended') và AudioContext bị tạm dừng ('statechange').
      if (typeof this.ctx.addEventListener === 'function') {
        this.ctx.addEventListener('statechange', () => this._watchState());
      }
      if (this.track && typeof this.track.addEventListener === 'function') {
        this.track.addEventListener('ended', () => this._interrupt('mic_ended'));
      }
      this.setMic(false);
    }

    get rate() {
      return this.ctx ? this.ctx.sampleRate : TARGET_RATE;
    }

    async resume() {
      if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
    }

    /** Lý do bộ ghi không dùng được ('' nếu ổn): mic đã ngắt, AudioContext đã đóng hoặc không chạy lại được. */
    async ready(timeoutMs = RESUME_WAIT_MS) {
      if (this._closed || !this.ctx) return 'closed';
      if (this.track && this.track.readyState === 'ended') return 'mic_ended';
      if (this.ctx.state === 'closed') return 'audio_closed';
      if (this.ctx.state !== 'running') {
        let timer = null;
        await Promise.race([
          Promise.resolve().then(() => this.ctx.resume()).catch(() => {}),
          new Promise((r) => { timer = setTimeout(r, timeoutMs); }),
        ]);
        clearTimeout(timer);
        if (this.ctx.state !== 'running') return 'audio_suspended';
      }
      return '';
    }

    _watchState() {
      if (this._closed || !this.ctx) return;
      const p = this._pending;
      if (this.ctx.state === 'running') {
        if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
        if (p && p.suspendedAt !== null) {
          p.suspendedMs += perfNow() - p.suspendedAt;
          p.suspendedAt = null;
        }
        return;
      }
      if (!p) return;
      if (this.ctx.state === 'closed') { this._interrupt('audio_closed'); return; }
      if (p.suspendedAt === null) p.suspendedAt = perfNow();
      try {
        const r = this.ctx.resume();
        if (r && typeof r.catch === 'function') r.catch(() => {});
      } catch { /* ignore */ }
      if (!this._resumeTimer) {
        this._resumeTimer = setTimeout(() => {
          this._resumeTimer = null;
          if (this._pending === p && this.ctx && this.ctx.state !== 'running') this._interrupt('audio_suspended');
        }, RESUME_WAIT_MS);
      }
    }

    // Kết thúc lượt ghi đang chạy sớm, giữ phần đã ghi được; diag.interrupted cho phòng luyện biết lý do.
    _interrupt(reason) {
      const p = this._pending;
      if (!p) return;
      this._pending = null;
      if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
      try { this.node && this.node.port.postMessage({ type: 'cancel' }); } catch { /* ignore */ }
      if (p.suspendedAt !== null) {
        p.suspendedMs += perfNow() - p.suspendedAt;
        p.suspendedAt = null;
      }
      const out = this._finish(p);
      out.diag.interrupted = reason;
      p.resolve(out);
    }

    setMic(on) {
      if (this.track) this.track.enabled = Boolean(on);
      this.micOn = Boolean(on);
      if (this.onMicChange) this.onMicChange(this.micOn);
    }

    onTick(fn) {
      this._tickListeners.add(fn);
      return () => this._tickListeners.delete(fn);
    }

    _onMessage(msg) {
      const p = this._pending;
      if (msg.type === 'level') {
        const now = perfNow();
        if (p && p.opened && this.lastTick) p.maxTickGapMs = Math.max(p.maxTickGapMs, now - this.lastTick);
        this.lastTick = now;
        if (this.onLevel) this.onLevel(msg.rms);
        for (const fn of this._tickListeners) fn(msg);
      } else if (!p) {
        return;
      } else if (msg.type === 'opened') {
        p.opened = { perf: perfNow(), stamp: outputStamp(this.ctx), waited: msg.waited / this.rate, toneSeen: msg.toneSeen };
        p.hiddenAtOpen = hiddenMsNow();
        p.longAtOpen = diag.longTaskMs;
        if (p.onOpen) p.onOpen(p.opened);
      } else if (msg.type === 'progress') {
        if (p.onProgress) p.onProgress(msg.recorded / this.rate);
      } else if (msg.type === 'mark') {
        if (p.onMark) p.onMark(msg.samples / this.rate);
      } else if (msg.type === 'chunk') {
        p.chunks.push(msg.data);
      } else if (msg.type === 'done') {
        this._pending = null;
        p.resolve(this._finish(p));
      }
    }

    _finish(p) {
      const raw = concatChunks(p.chunks);
      const nativeSeconds = raw.length / this.rate;
      const samples = this.rate === TARGET_RATE ? raw : resampleTo16k(raw, this.rate, p.seconds);
      const end = { perf: perfNow(), stamp: outputStamp(this.ctx) };
      const wallS = p.opened ? (end.perf - p.opened.perf) / 1000 : null;
      let clockDriftS = null;
      if (p.opened && p.opened.stamp && end.stamp) {
        const ctxS = end.stamp.contextTime - p.opened.stamp.contextTime;
        const perfS = (end.stamp.performanceTime - p.opened.stamp.performanceTime) / 1000;
        clockDriftS = round3(perfS - ctxS);
      }
      return {
        samples,
        diag: {
          capture_mode: this.mode,
          context_rate: this.rate,
          beep_guard_waited_s: p.opened ? round3(p.opened.waited) : null,
          beep_tone_seen: p.opened ? p.opened.toneSeen : null,
          recorded_s: round3(nativeSeconds),
          wall_s: wallS !== null ? round3(wallS) : null,
          shortfall_s: wallS !== null ? round3(wallS - nativeSeconds) : null,
          clock_drift_s: clockDriftS,
          max_tick_gap_ms: Math.round(p.maxTickGapMs),
          hidden_ms: p.hiddenAtOpen !== undefined ? Math.round(hiddenMsNow() - p.hiddenAtOpen) : null,
          long_task_ms: p.longAtOpen !== undefined ? Math.round(diag.longTaskMs - p.longAtOpen) : null,
          audio_suspended_ms: Math.round(p.suspendedMs || 0),
        },
      };
    }

    recordWindow(seconds, { signal, guard = false, marks = [], onOpen, onProgress, onMark } = {}) {
      if (this._pending) return Promise.reject(new Error('Đang ghi âm câu khác.'));
      const rate = this.rate;
      return new Promise((resolve, reject) => {
        this._pending = {
          chunks: [], resolve, seconds, opened: null, maxTickGapMs: 0, onOpen, onProgress, onMark,
          suspendedAt: null, suspendedMs: 0,
        };
        if (signal) {
          const onAbort = () => {
            if (!this._pending) return;
            this._pending = null;
            try { this.node.port.postMessage({ type: 'cancel' }); } catch { /* ignore */ }
            reject(new DOMException('aborted', 'AbortError'));
          };
          if (signal.aborted) { onAbort(); return; }
          signal.addEventListener('abort', onAbort, { once: true });
        }
        const msg = {
          type: 'start',
          samples: Math.round(seconds * rate),
          marks: marks.map((s) => Math.round(s * rate)),
        };
        if (guard) {
          msg.guard = {
            freq: 1000,
            noToneSamples: Math.round(0.15 * rate),
            maxSamples: Math.round(0.6 * rate),
          };
        }
        this.node.port.postMessage(msg);
        // Mic đã ngắt từ trước: kết thúc ngay thay vì ghi cả lượt im lặng. AudioContext đang dừng: thử chạy lại.
        if (this.track && this.track.readyState === 'ended') this._interrupt('mic_ended');
        else if (this.ctx && this.ctx.state !== 'running') this._watchState();
      });
    }

    /** Hỏi các cửa sổ Nhịp khác có đang mở micro không. */
    announce() { if (mics) mics.postMessage('mo'); }

    close() {
      live.delete(this);
      if (this._closed) return;
      this._closed = true;
      if (this._resumeTimer) { clearTimeout(this._resumeTimer); this._resumeTimer = null; }
      if (this._pending) {
        try { this.node && this.node.port.postMessage({ type: 'cancel' }); } catch { /* ignore */ }
        this._pending = null;
      }
      if (this.stream) {
        try { this.stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      }
      if (this.ctx) {
        try { this.ctx.close(); } catch { /* ignore */ }
      }
    }
  }

  TA.swRecorder = {
    TARGET_RATE,
    CAPTURE_MODES,
    Recorder,
    beep,
    encodeWavBuffer,
    encodeWav,
    resampleTo16k,
    countCaptureGlitches,
    speechLevelDbfs,
    isSilent,
    micError,
    isAppWindow,
    micCheckVerdict,
    micLevelCheck,
    soundSettingsText,
    pageDiagnostics,
    /** Có bộ ghi nào đang thu một câu (recordWindow chưa xong) không. */
    recording: () => [...live].some((r) => !!r._pending),
  };
})(window.TA);
