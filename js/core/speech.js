/**
 * Phát âm tự nhiên cho từ vựng & câu ví dụ:
 *   1. Bản ghi giọng người thật (tệp trong tai-lieu/, trường vocab.audio) khi preferRecordings bật (mặc định).
 *   2. Giọng Neural Kokoro-82M offline qua engine/ (khi mở bằng Nhip.cmd và người học đã tải model).
 *   3. Giọng đọc của trình duyệt (Web Speech) với xếp hạng ưu tiên giọng Natural/Neural → Google → giọng hệ thống.
 *
 *   TA.speech.say(itemOrText, { speed, kind, accent }) → Promise<{ ok, source, accent, requested, note }>
 *   TA.ui.speak(...) gọi hàm này rồi hiện nhãn nhỏ khi phải đổi giọng ("giọng Mỹ thay cho giọng Úc").
 */
(function (TA) {
  'use strict';

  const ACCENTS = ['us', 'uk', 'au', 'ca'];
  const LANG = { us: 'en-US', uk: 'en-GB', au: 'en-AU', ca: 'en-CA' };
  const NAME = { us: 'Mỹ', uk: 'Anh', au: 'Úc', ca: 'Canada' };
  const SPEEDS = [0.6, 0.8, 1, 1.2];
  const SLOW = 0.85;                  // nút "Nghe chậm" mặc định; tệp ghi âm vẫn giữ sàn 0,6×
  const SLOW_RATES = [0.75, 0.85, 0.9];
  const slowRate = (st) => {
    const s = st || (TA.store && typeof TA.store.get === 'function' ? TA.store.get() : null);
    const r = Number(s && s.settings && s.settings.speechSlowRate);
    return SLOW_RATES.includes(r) ? r : SLOW;
  };
  const slowLabel = (rate) => {
    const r = rate != null ? Number(rate) : slowRate();
    return `${String(Number.isFinite(r) ? r : SLOW).replace('.', ',')}×`;
  };
  const STEP = Math.log(3) / 10;      // một nấc SAPI: tốc độ × 3^(1/10) ≈ 1,116
  const VOICE_WAIT = 1500;            // chờ danh sách giọng (voiceschanged) tối đa 1,5 s
  const NEURAL_PROBE_TTL = 15000;
  const BLOB_CACHE_MAX = 40;

  const NEURAL_VOICES = [
    { id: 'af_heart', label: 'Heart (Nữ Mỹ, tự nhiên nhất)', accent: 'us', gender: 'female' },
    { id: 'af_bella', label: 'Bella (Nữ Mỹ, ấm)', accent: 'us', gender: 'female' },
    { id: 'am_michael', label: 'Michael (Nam Mỹ)', accent: 'us', gender: 'male' },
    { id: 'bf_emma', label: 'Emma (Nữ Anh)', accent: 'uk', gender: 'female' },
    { id: 'bm_george', label: 'George (Nam Anh)', accent: 'uk', gender: 'male' },
  ];

  const win = typeof window !== 'undefined' ? window : {};
  const synth = () => (win.speechSynthesis && typeof win.SpeechSynthesisUtterance === 'function' ? win.speechSynthesis : null);
  const hasAudio = () => typeof win.Audio === 'function';

  // ---------- Quy đổi tốc độ & xếp hạng chất lượng giọng ----------
  const isNaturalName = (name) => /\b(natural|neural|multilingual|premium|enhanced|siri)\b/i.test(String(name || ''));

  /** Giọng Windows SAPI5 / OneCore cũ (David, Zira, Hazel…): Chromium đổi rate theo nấc nguyên. */
  function isSapi(voice) {
    return !!voice && voice.localService === true && /^Microsoft\s/i.test(String(voice.name || '')) && !isNaturalName(voice.name);
  }

  /** rate gửi cho SpeechSynthesisUtterance để nghe đúng tốc độ `speed` với giọng `voice`. */
  function rateFor(voice, speed) {
    const sp = Number(speed) > 0 ? Number(speed) : 1;
    if (isSapi(voice)) {
      const k = Math.round(Math.log(sp) / STEP);
      return k === 0 ? 1 : Math.pow(10, (k + Math.sign(k) * 0.5) / 10);
    }
    return Math.min(2, Math.max(0.5, sp));
  }

  const langOf = (v) => String((v && v.lang) || '').replace('_', '-').toLowerCase();
  /** Vùng của giọng ('us' | 'uk' | 'au' | 'ca') theo lang; giọng tiếng Anh vùng khác (en-IN…) → null. */
  function accentOf(voice) {
    const l = langOf(voice);
    return ACCENTS.find((a) => LANG[a].toLowerCase() === l) || null;
  }
  const isEnglish = (v) => langOf(v).startsWith('en');
  const isLocal = (v) => !!v && v.localService !== false;
  /** Giọng Microsoft cục bộ cũ (SAPI5): giữ API để tương thích ngược, nhưng không còn được ưu tiên trên giọng Natural. */
  const isMicrosoftLocal = (v) => isSapi(v);

  /** Mức độ tự nhiên của giọng Web Speech: 'natural' | 'standard' | 'legacy'. */
  const isRoboticSynth = (name) => /\b(espeak|festival|flite|pico|speechd)\b/i.test(String(name || ''));
  function voiceTier(voice) {
    if (!voice) return 'legacy';
    const name = String(voice.name || '');
    if (isNaturalName(name)) return 'natural';
    if (isSapi(voice) || isRoboticSynth(name)) return 'legacy';
    return 'standard';
  }

  /** Điểm xếp hạng giọng: Natural cục bộ (320) > Natural trực tuyến (300) > Google/Hệ thống mới (200/150) > SAPI5 cũ (50) > eSpeak (40). */
  function voiceScore(voice) {
    if (!voice) return 0;
    const tier = voiceTier(voice);
    const localBonus = isLocal(voice) ? 20 : 0;
    if (tier === 'natural') return 300 + localBonus;
    if (tier === 'standard') return (/^Google\s/i.test(String(voice.name || '')) ? 200 : 150) + localBonus;
    return isSapi(voice) ? 50 : 40;
  }

  /** Một từ tiếng Anh (không phải cụm, không phải câu). */
  function isSingleWord(text) {
    return /^\p{L}[\p{L}'’.-]{0,31}$/u.test(String(text ?? '').trim());
  }

  function bestOf(list) {
    if (!list.length) return null;
    let best = list[0];
    let bestS = voiceScore(best);
    for (let i = 1; i < list.length; i++) {
      const s = voiceScore(list[i]);
      if (s > bestS) {
        best = list[i];
        bestS = s;
      }
    }
    return best;
  }

  /**
   * Chọn giọng Web Speech tốt nhất cho vùng `accent`:
   * opts: { allowOnline, allowOnlineSentences, word, uri }.
   * Khi bật allowOnline (và word=true hoặc allowOnlineSentences=true), giọng Edge Natural / Google thắng SAPI5 cũ.
   */
  function pickVoice(voices, accent, opts = {}) {
    const want = ACCENTS.includes(accent) ? accent : 'us';
    const list = (voices || []).filter((v) => v && isEnglish(v));
    const online = !!opts.allowOnline && (!!opts.word || !!opts.allowOnlineSentences);
    const allowed = (v) => isLocal(v) || online;
    if (opts.uri) {
      const v = list.find((x) => x.voiceURI === opts.uri && allowed(x) && accentOf(x) === want);
      if (v) return { voice: v, accent: want, fallback: false };
    }
    for (const a of [want, ...ACCENTS.filter((x) => x !== want)]) {
      const same = list.filter((x) => accentOf(x) === a && allowed(x));
      const v = bestOf(same);
      if (v) return { voice: v, accent: a, fallback: a !== want };
    }
    const any = bestOf(list.filter(allowed));
    return any ? { voice: any, accent: accentOf(any), fallback: true } : { voice: null, accent: want, fallback: false };
  }

  /** Giọng của một vùng để chọn trong Cài đặt, sắp giọng tự nhiên nhất lên đầu. */
  function voicesFor(voices, accent, { allowOnline = false } = {}) {
    return (voices || [])
      .filter((v) => v && accentOf(v) === accent && (isLocal(v) || allowOnline))
      .sort((a, b) => voiceScore(b) - voiceScore(a));
  }

  /** Mỗi vùng có giọng không: { us: { local, online, natural, label } … }. */
  function availability(voices, { allowOnline = false } = {}) {
    const out = {};
    for (const a of ACCENTS) {
      const same = (voices || []).filter((v) => v && accentOf(v) === a);
      const local = same.filter(isLocal).length;
      const online = same.length - local;
      const natural = same.some((v) => (isLocal(v) || allowOnline) && voiceTier(v) === 'natural');
      out[a] = { local, online, natural, label: local ? 'Có sẵn' : online && allowOnline ? 'Chỉ trực tuyến' : 'Chưa cài' };
    }
    return out;
  }

  // ---------- Bản ghi người thật ----------
  function recordings(item) {
    const out = {};
    const a = item && item.audio;
    if (!a || typeof a !== 'object') return out;
    for (const k of ACCENTS) {
      const p = TA.util.mediaPath(a[k], 'audio');
      if (p) out[k] = p;
    }
    return out;
  }

  function audioChoice(item, accent, { preferRecordings = true } = {}) {
    if (preferRecordings === false) return null;
    const files = recordings(item);
    const want = ACCENTS.includes(accent) ? accent : 'us';
    if (files[want]) return { path: files[want], accent: want, fallback: false };
    const other = ACCENTS.find((a) => files[a]);
    return other ? { path: files[other], accent: other, fallback: true } : null;
  }

  // ---------- Xoay vòng giọng ----------
  let turn = 0;
  function accentsAvailable(item, voices, cfg = {}, word = true) {
    const files = cfg.preferRecordings !== false ? recordings(item) : {};
    const online = !!cfg.allowOnline && (word || !!cfg.allowOnlineSentences);
    const neuralOk = cfg.neural !== false && neuralProbe.info && neuralProbe.info.state === 'ready';
    return ACCENTS.filter((a) => files[a] || (neuralOk && (a === 'us' || a === 'uk')) || (voices || []).some((v) => accentOf(v) === a && (isLocal(v) || online)));
  }
  function nextAccent(available) {
    const list = available && available.length ? available : ['us'];
    const a = list[turn % list.length];
    turn += 1;
    return a;
  }
  const resetTurn = () => { turn = 0; };

  // ---------- Danh sách giọng ----------
  let cache = [];
  const listeners = new Set();
  function refresh() {
    const s = synth();
    cache = s ? Array.from(s.getVoices() || []) : [];
    return cache;
  }
  function onVoices(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  if (synth()) {
    refresh();
    const changed = () => {
      refresh();
      for (const fn of [...listeners]) { try { fn(cache); } catch (err) { console.error('[speech]', err); } }
      if (TA.bus) TA.bus.emit('speech:voices', cache);
    };
    const s = synth();
    if (typeof s.addEventListener === 'function') s.addEventListener('voiceschanged', changed);
    else s.onvoiceschanged = changed;
  }
  const voices = () => (cache.length ? cache : refresh());

  function loadVoices(timeout = VOICE_WAIT) {
    if (!synth()) return Promise.resolve([]);
    if (voices().length) return Promise.resolve(cache);
    return new Promise((resolve) => {
      let t = null;
      const off = onVoices(() => done());
      function done() { clearTimeout(t); off(); resolve(refresh()); }
      t = setTimeout(done, timeout);
    });
  }

  const hasLocalEnglish = () => voices().some((v) => isEnglish(v) && isLocal(v));
  const env = () => ({ localVoice: hasLocalEnglish(), neuralReady: !!(neuralProbe.info && neuralProbe.info.state === 'ready') });
  const canSpeak = () => !!synth() || hasAudio();

  // ---------- Cài đặt ----------
  const DEFAULTS = {
    accent: 'us',
    speed: 1,
    allowOnline: false,
    allowOnlineSentences: false,
    preferRecordings: true,
    neural: true,
    neuralVoices: { us: 'af_heart', uk: 'bf_emma' },
    voices: { us: null, uk: null, au: null, ca: null },
  };
  function cfg() {
    const st = TA.store && typeof TA.store.get === 'function' ? TA.store.get() : null;
    const sp = (st && st.settings && st.settings.speech) || {};
    return {
      ...DEFAULTS,
      ...sp,
      neuralVoices: { ...DEFAULTS.neuralVoices, ...(sp.neuralVoices || {}) },
      voices: { ...DEFAULTS.voices, ...(sp.voices || {}) },
    };
  }
  const noteText = (actual, requested) => `giọng ${NAME[actual] || actual} thay cho giọng ${NAME[requested] || requested}`;

  // ---------- Bộ đệm trạng thái & Blob URL cho Kokoro-82M ----------
  let neuralProbe = { at: 0, info: null, inflight: null };
  let neuralGen = 0;
  const blobCache = new Map();

  function resetNeuralCache() {
    neuralGen += 1;
    neuralProbe = { at: 0, info: null, inflight: null };
    for (const url of blobCache.values()) {
      try { if (win.URL && typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(url); } catch { /* bỏ qua */ }
    }
    blobCache.clear();
  }

  async function neuralStatus({ force = false } = {}) {
    if (!TA.sw || !TA.sw.enabled || typeof TA.sw.ttsStatus !== 'function') {
      return { state: 'offline', message: 'Cần mở bằng biểu tượng Nhịp TOEIC để dùng giọng offline.' };
    }
    const now = Date.now();
    if (!force && neuralProbe.info && now - neuralProbe.at < NEURAL_PROBE_TTL) {
      return neuralProbe.info;
    }
    if (!force && neuralProbe.inflight) return neuralProbe.inflight;
    const gen = neuralGen;
    neuralProbe.inflight = (async () => {
      try {
        // Kiểm tra /api/sw-status trước (luôn HTTP 200) để không sinh lỗi đỏ 503 khi engine chưa chạy.
        const eng = await TA.sw.status();
        if (!eng || eng.state !== 'ready') {
          const info = { state: eng ? eng.state : 'stopped', message: (eng && eng.message) || '' };
          if (gen === neuralGen) neuralProbe = { at: Date.now(), info, inflight: null };
          return info;
        }
        const info = await TA.sw.ttsStatus();
        if (gen === neuralGen) neuralProbe = { at: Date.now(), info, inflight: null };
        return info;
      } catch {
        const info = { state: 'error', message: '' };
        if (gen === neuralGen) neuralProbe = { at: Date.now(), info, inflight: null };
        return info;
      }
    })();
    return neuralProbe.inflight;
  }

  function rememberBlobUrl(key, url) {
    if (blobCache.has(key)) blobCache.delete(key);
    blobCache.set(key, url);
    while (blobCache.size > BLOB_CACHE_MAX) {
      const oldest = blobCache.keys().next().value;
      const oldUrl = blobCache.get(oldest);
      blobCache.delete(oldest);
      try { if (win.URL && typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(oldUrl); } catch { /* bỏ qua */ }
    }
  }

  // ---------- Phát ----------
  let current = null;   // Audio đang phát
  let utter = null;     // utterance đang đọc: giữ tham chiếu để Chrome không GC mất
  let seq = 0;          // lần phát mới nhất: lần cũ còn đang chờ thì bỏ

  function stop() {
    seq += 1;
    if (current) { try { current.pause(); } catch { /* bỏ qua */ } current = null; }
    const s = synth();
    if (s) { try { s.cancel(); } catch { /* bỏ qua */ } }
  }

  /** Phát tệp hoặc Blob URL; true khi bắt đầu phát, false khi lỗi. */
  function playFile(path, speed) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      try {
        const a = new win.Audio(path);
        const rate = Math.max(0.6, Number(speed) || 1);
        a.preservesPitch = true;
        a.mozPreservesPitch = true;
        a.webkitPreservesPitch = true;
        a.defaultPlaybackRate = rate;
        a.playbackRate = rate;
        if (typeof a.addEventListener === 'function') a.addEventListener('error', () => finish(false), { once: true });
        current = a;
        const p = a.play();
        if (p && typeof p.then === 'function') p.then(() => finish(true), () => finish(false));
        else finish(true);
      } catch {
        finish(false);
      }
    });
  }

  async function tryNeural(text, requested, speed, c, my, opts = {}) {
    if (c.neural === false && !opts.forceNeural) return null;
    if (!TA.sw || !TA.sw.enabled || typeof TA.sw.ttsSpeak !== 'function' || !hasAudio()) return null;
    if (!win.URL || typeof win.URL.createObjectURL !== 'function') return null;

    const info = await neuralStatus({ force: !!opts.forceNeural });
    if (my !== seq) return { ok: false, cancelled: true };
    if (!info || info.state !== 'ready') return null;

    const actualAccent = (requested === 'uk' || requested === 'au') ? 'uk' : 'us';
    const voiceId = opts.neuralVoice || (actualAccent === 'uk' ? c.neuralVoices?.uk : c.neuralVoices?.us) || (actualAccent === 'uk' ? 'bf_emma' : 'af_heart');
    const sp = Math.min(1.5, Math.max(0.6, Number(speed) || 1));
    const cacheKey = `${info.variant || 'v'}:${voiceId}:${sp.toFixed(2)}:${text}`;
    let blobUrl = blobCache.get(cacheKey);
    if (!blobUrl) {
      try {
        const blob = await TA.sw.ttsSpeak({ text, accent: actualAccent, voice: voiceId, speed: sp });
        if (my !== seq) return { ok: false, cancelled: true };
        blobUrl = win.URL.createObjectURL(blob);
        rememberBlobUrl(cacheKey, blobUrl);
      } catch {
        return null;
      }
    } else {
      rememberBlobUrl(cacheKey, blobUrl);
    }

    const ok = await playFile(blobUrl, 1);
    if (my !== seq || !ok) {
      blobCache.delete(cacheKey);
      try { if (win.URL && typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(blobUrl); } catch { /* bỏ qua */ }
      return my !== seq ? { ok: false, cancelled: true } : null;
    }
    const note = actualAccent !== requested ? noteText(actualAccent, requested) : '';
    return { ok: true, source: 'neural', accent: actualAccent, requested, note, voice: voiceId };
  }

  /** Đọc bằng giọng máy; luôn đặt lang, rate và voice (nếu có). true khi bắt đầu đọc. */
  function speakTTS(text, voice, speed, lang) {
    const s = synth();
    if (!s) return Promise.resolve(false);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      const u = new win.SpeechSynthesisUtterance(text);
      utter = u;
      u.lang = (voice && voice.lang) || lang || 'en-US';
      if (voice) u.voice = voice;
      u.rate = rateFor(voice, speed);
      u.onstart = () => finish(true);
      u.onerror = (e) => finish(!!e && (e.error === 'interrupted' || e.error === 'canceled'));
      try {
        if (s.paused) s.resume();
        s.speak(u);
      } catch {
        finish(false);
        return;
      }
      setTimeout(() => finish(true), VOICE_WAIT);
    });
  }

  /**
   * Đọc một thẻ hoặc một chuỗi theo thứ tự ưu tiên:
   *   1. Bản ghi người thật (vocab.audio, khi preferRecordings !== false)
   *   2. Giọng neural offline Kokoro-82M (khi mở bằng Nhip.cmd và đã tải model)
   *   3. Giọng trình duyệt (Web Speech) ưu tiên Natural/Neural trước SAPI5 cũ.
   */
  async function say(input, opts = {}) {
    stop();
    const my = seq;
    const c = cfg();
    const item = input && typeof input === 'object' ? input : null;
    const text = String(item ? item.word : input ?? '').trim();
    if (!text) return { ok: false, source: null, reason: 'empty' };
    const kind = opts.kind || 'word';
    const word = kind === 'word' && isSingleWord(text);
    const speed = Number(opts.speed) > 0 ? Number(opts.speed) : (Number(c.speed) || 1);
    let requested = opts.accent || c.accent;
    if (requested === 'rotate') {
      let list = voices();
      if (!list.length) {
        list = await loadVoices();
        if (my !== seq) return { ok: false, cancelled: true };
      }
      requested = nextAccent(accentsAvailable(item, list, c, word));
    }
    if (!ACCENTS.includes(requested)) requested = 'us';

    let fileNote = '';
    const file = item && kind === 'word' && hasAudio() ? audioChoice(item, requested, c) : null;
    if (file) {
      const ok = await playFile(file.path, speed);
      if (my !== seq) return { ok: false, cancelled: true };
      if (ok) return { ok: true, source: 'file', accent: file.accent, requested, note: file.fallback ? noteText(file.accent, requested) : '' };
      fileNote = 'giọng máy thay cho bản ghi (không mở được tệp)';
    }

    // Giữ giọng Natural đúng vùng Úc/Canada nếu người học đã tự cài; các trường hợp còn lại ưu tiên Kokoro neural offline.
    const cachedVoices = voices();
    const cachedPick = (requested === 'au' || requested === 'ca') && cachedVoices.length
      ? pickVoice(cachedVoices, requested, { allowOnline: c.allowOnline, allowOnlineSentences: c.allowOnlineSentences, word, uri: c.voices[requested] })
      : null;
    const exactNaturalWeb = cachedPick && !cachedPick.fallback && cachedPick.voice && voiceTier(cachedPick.voice) === 'natural';
    if (!exactNaturalWeb) {
      const nr = await tryNeural(text, requested, speed, c, my, opts);
      if (nr) {
        if (nr.cancelled) return nr;
        if (nr.ok) {
          if (fileNote && !nr.note) nr.note = fileNote;
          return nr;
        }
      }
    }

    const list = await loadVoices();
    if (my !== seq) return { ok: false, cancelled: true };
    const pick = pickVoice(list, requested, {
      allowOnline: c.allowOnline,
      allowOnlineSentences: c.allowOnlineSentences,
      word,
      uri: c.voices[requested],
    });

    const ok = await speakTTS(text, pick.voice, speed, LANG[requested]);
    if (my !== seq) return { ok: false, cancelled: true };
    const note = fileNote || (pick.voice && pick.fallback && pick.accent ? noteText(pick.accent, requested) : '');
    return {
      ok,
      source: ok ? 'tts' : null,
      accent: pick.accent || requested,
      requested,
      note,
      voice: pick.voice ? pick.voice.name : '',
      tier: pick.voice ? voiceTier(pick.voice) : 'legacy',
      reason: ok ? '' : 'blocked',
    };
  }

  /** Tải đệm Kokoro Blob URL nền cho từ/câu sắp dùng; không dừng âm đang phát, không phát tiếng. */
  async function prefetchWord(input, opts = {}) {
    const c = cfg();
    if (c.neural === false && !opts.forceNeural) return null;
    if (!TA.sw || !TA.sw.enabled || typeof TA.sw.ttsSpeak !== 'function') return null;
    if (!win.URL || typeof win.URL.createObjectURL !== 'function') return null;
    const item = input && typeof input === 'object' ? input : null;
    const text = String(item ? item.word : input ?? '').trim();
    if (!text) return null;
    const info = await neuralStatus({ force: !!opts.forceNeural });
    if (!info || info.state !== 'ready') return null;
    const requested = opts.accent || c.accent || 'us';
    const actualAccent = (requested === 'uk' || requested === 'au') ? 'uk' : 'us';
    const voiceId = opts.neuralVoice || (actualAccent === 'uk' ? c.neuralVoices?.uk : c.neuralVoices?.us) || (actualAccent === 'uk' ? 'bf_emma' : 'af_heart');
    const speed = Number(opts.speed) > 0 ? Number(opts.speed) : (Number(c.speed) || 1);
    const sp = Math.min(1.5, Math.max(0.6, speed));
    const cacheKey = `${info.variant || 'v'}:${voiceId}:${sp.toFixed(2)}:${text}`;
    if (blobCache.has(cacheKey)) return blobCache.get(cacheKey);
    try {
      const blob = await TA.sw.ttsSpeak({ text, accent: actualAccent, voice: voiceId, speed: sp });
      const blobUrl = win.URL.createObjectURL(blob);
      rememberBlobUrl(cacheKey, blobUrl);
      return blobUrl;
    } catch {
      return null;
    }
  }

  const playWord = (w, o = {}) => say(w, { kind: 'word', ...o });

  TA.speech = {
    ACCENTS, LANG, NAME, SPEEDS, SLOW, SLOW_RATES, NEURAL_VOICES,
    slowRate, slowLabel,
    isSapi, isMicrosoftLocal, voiceTier, voiceScore, rateFor, accentOf, isSingleWord,
    pickVoice, voicesFor, availability,
    recordings, audioChoice, accentsAvailable, nextAccent, resetTurn,
    voices, loadVoices, onVoices, hasLocalEnglish, env, canSpeak, cfg,
    neuralStatus, resetNeuralCache,
    say, play: say, playWord, prefetchWord, stop, playFile, speakTTS,
  };
})(window.TA);
