/** Phát âm theo thứ tự: bản ghi thật (vocab.audio) → Kokoro-82M offline → Web Speech API. */
(function (TA) {
  'use strict';

  const ACCENTS = ['us', 'uk', 'au', 'ca'];
  const LANG = { us: 'en-US', uk: 'en-GB', au: 'en-AU', ca: 'en-CA' };
  const NAME = { us: 'Mỹ', uk: 'Anh', au: 'Úc', ca: 'Canada' };
  const SPEEDS = [0.6, 0.8, 0.9, 1, 1.2];
  const SLOW = 0.6;                   // sàn tốc độ: tệp ghi âm không chậm hơn mức này (dưới 0,6× giọng méo)
  const SLOW_SPEEDS = [0.6, 0.7, 0.75, 0.8, 0.85, 0.9];   // nút "Nghe chậm", chọn trong Cài đặt → Phát âm
  const SLOW_DEFAULT = 0.9;
  const STEP = Math.log(3) / 10;      // một nấc SAPI: tốc độ × 3^(1/10) ≈ 1,116
  const VOICE_WAIT = 1500;            // chờ danh sách giọng (voiceschanged) tối đa 1,5 s
  const NEURAL_PROBE_TTL = 15000;       // hỏi lại trạng thái bộ máy khi chưa sẵn sàng
  const NEURAL_READY_TTL = 60000;       // đã sẵn sàng thì tin trạng thái lâu hơn (lỗi phát sẽ xoá sớm)
  const BLOB_CACHE_MAX = 40;
  const PIECE_MAX = 600;                // mỗi lượt gửi Kokoro (máy chủ nhận tối đa 800 ký tự)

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
    const neuralOk = cfg.neural !== false && neuralReady();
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
  const env = () => ({ localVoice: hasLocalEnglish(), neuralReady: neuralReady() });
  const canSpeak = () => !!synth() || hasAudio();

  // ---------- Cài đặt ----------
  const DEFAULTS = {
    accent: 'us',
    speed: 1,
    slowSpeed: SLOW_DEFAULT,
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
  /** Tốc độ nút "Nghe chậm" theo Cài đặt (một trong SLOW_SPEEDS). */
  function slowSpeed() {
    const v = Number(cfg().slowSpeed);
    return SLOW_SPEEDS.includes(v) ? v : SLOW_DEFAULT;
  }
  const speedText = (v) => `${String(v).replace('.', ',')}×`;
  const slowLabel = () => speedText(slowSpeed());
  const noteText = (actual, requested) => `giọng ${NAME[actual] || actual} thay cho giọng ${NAME[requested] || requested}`;

  // ---------- Bộ đệm trạng thái & Blob URL cho Kokoro-82M ----------
  let neuralProbe = { at: 0, info: null, inflight: null };
  let neuralGen = 0;                // tăng mỗi lần xoá đệm: lượt hỏi trạng thái cũ còn đang bay không ghi đè
  const neuralReady = () => !!(neuralProbe.info && neuralProbe.info.state === 'ready');
  const blobCache = new Map();
  const blobInflight = new Map();   // cacheKey → Promise<blob URL>: lần bấm dùng lại lượt tải trước đang chạy
  let warmAsked = false;

  const revokeUrl = (url) => {
    try { if (win.URL && typeof win.URL.revokeObjectURL === 'function') win.URL.revokeObjectURL(url); } catch { /* bỏ qua */ }
  };

  function resetNeuralCache() {
    neuralGen += 1;
    neuralProbe = { at: 0, info: null, inflight: null };
    blobInflight.clear();
    warmAsked = false;
    for (const url of blobCache.values()) revokeUrl(url);
    blobCache.clear();
  }

  async function neuralStatus({ force = false } = {}) {
    if (!TA.sw || !TA.sw.enabled || typeof TA.sw.ttsStatus !== 'function') {
      return { state: 'offline', message: 'Cần mở bằng biểu tượng Nhịp TOEIC để dùng giọng offline.' };
    }
    const now = Date.now();
    const ttl = neuralProbe.info && neuralProbe.info.state === 'ready' ? NEURAL_READY_TTL : NEURAL_PROBE_TTL;
    if (!force && neuralProbe.info && now - neuralProbe.at < ttl) {
      return neuralProbe.info;
    }
    if (!force && neuralProbe.inflight) return neuralProbe.inflight;
    const gen = neuralGen;
    neuralProbe.inflight = (async () => {
      try {
        // Kiểm tra /api/sw-status trước (luôn HTTP 200) để không sinh lỗi đỏ 503 khi engine chưa chạy.
        const eng = await TA.sw.status();
        if (!eng || eng.state !== 'ready') {
          // 'missing' của bộ máy (chưa cài Nói & Viết) khác 'missing' của giọng đọc (chưa tải): không cho bấm tải khi chưa có bộ máy
          const info = { state: !eng ? 'stopped' : eng.state === 'missing' ? 'no-engine' : eng.state, message: (eng && eng.message) || '' };
          if (gen === neuralGen) neuralProbe = { at: Date.now(), info, inflight: null };
          return info;
        }
        const info = await TA.sw.ttsStatus();
        if (gen === neuralGen) {
          neuralProbe = { at: Date.now(), info, inflight: null };
          maybeWarm(info);
        }
        return info;
      } catch {
        const info = { state: 'error', message: '' };
        if (gen === neuralGen) neuralProbe = { at: Date.now(), info, inflight: null };
        return info;
      }
    })();
    return neuralProbe.inflight;
  }

  /** Bộ máy có giọng nhưng chưa nạp (vừa tải xong, vừa nhả bộ nhớ): nhờ nạp sẵn, một lần, không chờ. */
  function maybeWarm(info) {
    if (warmAsked || !info || info.state !== 'ready' || info.warm !== false) return;
    if (!TA.sw || typeof TA.sw.ttsWarmup !== 'function') return;
    warmAsked = true;
    const c = cfg();
    const accent = c.accent === 'uk' || c.accent === 'au' ? 'uk' : 'us';
    const voice = accent === 'uk' ? c.neuralVoices?.uk : c.neuralVoices?.us;
    Promise.resolve().then(() => TA.sw.ttsWarmup({ accent, voice })).catch(() => { warmAsked = false; });
  }

  /** Trạng thái đã biết (không gọi mạng); null khi chưa hỏi hoặc đã cũ. */
  neuralStatus.peek = () => {
    const info = neuralProbe.info;
    if (!info) return null;
    const ttl = info.state === 'ready' ? NEURAL_READY_TTL : NEURAL_PROBE_TTL;
    return Date.now() - neuralProbe.at < ttl ? info : null;
  };

  function rememberBlobUrl(key, url) {
    if (blobCache.has(key)) blobCache.delete(key);
    blobCache.set(key, url);
    while (blobCache.size > BLOB_CACHE_MAX) {
      const oldest = blobCache.keys().next().value;
      const oldUrl = blobCache.get(oldest);
      blobCache.delete(oldest);
      revokeUrl(oldUrl);
    }
  }
  /** Tệp không phát được: bỏ khỏi bộ đệm và thu hồi URL để lần bấm sau tải lại. */
  function dropBlobUrl({ key, url }) {
    blobCache.delete(key);
    revokeUrl(url);
  }

  // ---------- Phát ----------
  let current = null;   // Audio đang phát
  let utter = null;     // utterance đang đọc: giữ tham chiếu để Chrome không GC mất
  let seq = 0;          // lần phát mới nhất: lần cũ còn đang chờ thì bỏ
  let pending = null;   // AbortController của lượt tải Kokoro mà lần phát hiện tại đang chờ
  let speaking = false; // giọng máy (Web Speech) đang đọc hoặc còn xếp hàng

  function stop() {
    seq += 1;
    if (pending) { try { pending.abort(); } catch { /* bỏ qua */ } pending = null; }
    if (current) { try { current.pause(); } catch { /* bỏ qua */ } current = null; }
    speaking = false;
    const s = synth();
    if (s) { try { s.cancel(); } catch { /* bỏ qua */ } }
  }

  // Mở nhiều cửa sổ Nhịp: cửa sổ vừa bấm nghe được đọc, cửa sổ khác đang đọc thì im (không có BroadcastChannel thì mỗi cửa sổ tự lo)
  let others = null;
  try { others = typeof win.BroadcastChannel === 'function' ? new win.BroadcastChannel('nhip-tieng') : null; } catch { /* bỏ qua */ }
  if (others) others.onmessage = () => { if (speaking || pending || (current && !current.ended)) stop(); };
  const hushOthers = () => { if (others) { try { others.postMessage('doc'); } catch { /* bỏ qua */ } } };

  /** Phát tệp hoặc Blob URL; true khi bắt đầu phát, false khi lỗi. */
  function playFile(path, speed) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (ok) => { if (!settled) { settled = true; resolve(ok); } };
      try {
        const a = new win.Audio(path);
        const rate = Math.max(SLOW, Number(speed) || 1);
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

  /**
   * Tách đoạn dài thành các câu (mỗi mẩu ≤ PIECE_MAX ký tự) để câu đầu phát ngay, các câu sau tổng hợp
   * trong lúc câu trước đang phát. Câu quá dài cắt ở dấu phẩy, chấm phẩy, rồi khoảng trắng.
   */
  function splitSentences(text, max = PIECE_MAX) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const raw = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) || [clean];
    const out = [];
    for (let part of raw.map((x) => x.trim()).filter(Boolean)) {
      while (part.length > max) {
        const head = part.slice(0, max);
        let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(': '));
        if (cut < max / 3) cut = head.lastIndexOf(' ');
        if (cut < max / 3) cut = max - 1;
        out.push(part.slice(0, cut + 1).trim());
        part = part.slice(cut + 1).trim();
      }
      if (!part) continue;
      // Gộp mẩu rất ngắn ("Mr." "OK.") vào câu trước để giọng không ngắt vụn
      const last = out[out.length - 1];
      if (last && (last.length < 12 || part.length < 12) && last.length + part.length + 1 <= max) out[out.length - 1] = `${last} ${part}`;
      else out.push(part);
    }
    return out;
  }

  function neuralVoiceFor(requested, c, opts = {}) {
    const accent = (requested === 'uk' || requested === 'au') ? 'uk' : 'us';
    const voice = opts.neuralVoice || (accent === 'uk' ? c.neuralVoices?.uk : c.neuralVoices?.us) || (accent === 'uk' ? 'bf_emma' : 'af_heart');
    return { accent, voice };
  }

  /** Blob URL của một mẩu: từ bộ đệm, từ lượt tải đang chạy (kể cả tải trước), hoặc tải mới. */
  function neuralBlob(info, piece, accent, voice, sp, signal) {
    const key = `${info.variant || 'v'}:${voice}:${sp.toFixed(2)}:${piece}`;
    const hit = blobCache.get(key);
    if (hit) { rememberBlobUrl(key, hit); return Promise.resolve({ key, url: hit }); }
    let p = blobInflight.get(key);
    if (!p) {
      // Lượt tải không gắn signal của lần bấm: bấm sang thẻ khác thì chỉ ngừng chờ, bản tải vẫn vào bộ đệm
      // nếu đã gửi; lần bấm sau dùng lại. Lượt huỷ thật nằm ở fetch riêng bên dưới khi chưa ai chờ.
      const ctrl = typeof win.AbortController === 'function' ? new win.AbortController() : null;
      p = TA.sw.ttsSpeak({ text: piece, accent, voice, speed: sp }, ctrl ? { signal: ctrl.signal } : {})
        .then((blob) => {
          const url = win.URL.createObjectURL(blob);
          rememberBlobUrl(key, url);
          return url;
        })
        .finally(() => { blobInflight.delete(key); });
      p.ctrl = ctrl;
      p.waiters = 0;
      blobInflight.set(key, p);
    }
    p.waiters += 1;
    const entry = p;
    const done = () => { entry.waiters -= 1; };
    if (!signal) return entry.then((url) => { done(); return { key, url }; }, (err) => { done(); throw err; });
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        done();
        // Không còn ai chờ (không phải tải trước): huỷ hẳn để bộ máy rảnh cho thẻ mới
        if (entry.waiters <= 0 && !entry.prefetch && entry.ctrl) { try { entry.ctrl.abort(); } catch { /* bỏ qua */ } }
        const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
      };
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
      entry.then((url) => { signal.removeEventListener('abort', onAbort); done(); resolve({ key, url }); },
        (err) => { signal.removeEventListener('abort', onAbort); done(); reject(err); });
    });
  }

  /** Chờ một Audio phát xong (hoặc bị dừng, lỗi). */
  function ended(audio) {
    return new Promise((resolve) => {
      if (!audio || typeof audio.addEventListener !== 'function') { resolve(); return; }
      const fin = () => resolve();
      audio.addEventListener('ended', fin, { once: true });
      audio.addEventListener('pause', fin, { once: true });
      audio.addEventListener('error', fin, { once: true });
    });
  }

  async function tryNeural(text, requested, speed, c, my, opts = {}) {
    if (c.neural === false && !opts.forceNeural) return null;
    if (!TA.sw || !TA.sw.enabled || typeof TA.sw.ttsSpeak !== 'function' || !hasAudio()) return null;
    if (!win.URL || typeof win.URL.createObjectURL !== 'function') return null;

    const info = await neuralStatus({ force: !!opts.forceNeural });
    if (my !== seq) return { ok: false, cancelled: true };
    if (!info || info.state !== 'ready') return null;

    const { accent: actualAccent, voice: voiceId } = neuralVoiceFor(requested, c, opts);
    const sp = Math.min(1.5, Math.max(0.6, Number(speed) || 1));
    const pieces = (opts.kind || 'word') === 'word' ? [String(text)] : splitSentences(text);
    if (!pieces.length) return null;

    const ctrl = typeof win.AbortController === 'function' ? new win.AbortController() : null;
    pending = ctrl;
    const signal = ctrl ? ctrl.signal : undefined;
    const fetchPiece = (i) => neuralBlob(info, pieces[i], actualAccent, voiceId, sp, signal);

    let first;
    try {
      first = await fetchPiece(0);
    } catch (err) {
      if (my !== seq || (err && err.name === 'AbortError')) return { ok: false, cancelled: true };
      neuralProbe.at = 0;   // lỗi: hỏi lại trạng thái ở lần sau thay vì tin bản cũ 60 giây
      return null;
    }
    if (my !== seq) return { ok: false, cancelled: true };

    // Tải câu thứ hai ngay khi câu đầu bắt đầu phát
    let next = pieces.length > 1 ? fetchPiece(1).catch(() => null) : null;
    const ok = await playFile(first.url, 1);
    if (my !== seq) return { ok: false, cancelled: true };
    if (!ok) {
      dropBlobUrl(first);
      return null;
    }
    if (pieces.length > 1) {
      // Phát nối các câu còn lại; say() đã trả kết quả khi câu đầu cất tiếng
      (async () => {
        for (let i = 1; i < pieces.length; i += 1) {
          await ended(current);
          if (my !== seq) return;
          const got = await next;
          if (my !== seq || !got) return;
          next = i + 1 < pieces.length ? fetchPiece(i + 1).catch(() => null) : null;
          const fine = await playFile(got.url, 1);
          if (my !== seq) return;
          if (!fine) { dropBlobUrl(got); return; }
        }
        if (pending === ctrl) pending = null;
      })();
    } else if (pending === ctrl) pending = null;
    const note = actualAccent !== requested ? noteText(actualAccent, requested) : '';
    return { ok: true, source: 'neural', accent: actualAccent, requested, note, voice: voiceId };
  }

  /**
   * Tải trước giọng Kokoro của một thẻ hoặc chuỗi (vd. thẻ ôn kế tiếp) để lần bấm sau phát ngay.
   * Không phát gì, không đổi lần phát đang chạy; bỏ qua khi thẻ có bản ghi người thật hoặc bộ máy chưa sẵn sàng.
   */
  async function prefetch(input, opts = {}) {
    try {
      const c = cfg();
      if (c.neural === false || !TA.sw || !TA.sw.enabled || typeof TA.sw.ttsSpeak !== 'function') return false;
      if (!win.URL || typeof win.URL.createObjectURL !== 'function') return false;
      const item = input && typeof input === 'object' ? input : null;
      const text = String(item ? item.word : input ?? '').trim();
      if (!text) return false;
      let requested = opts.accent || c.accent;
      if (!ACCENTS.includes(requested)) return false;   // 'rotate': chưa biết giọng nào
      const kind = opts.kind || 'word';
      if (item && kind === 'word' && audioChoice(item, requested, c)) return false;
      const info = neuralStatus.peek();
      if (!info || info.state !== 'ready') return false;
      const { accent, voice } = neuralVoiceFor(requested, c, opts);
      const speed = Number(opts.speed) > 0 ? Number(opts.speed) : (Number(c.speed) || 1);
      const sp = Math.min(1.5, Math.max(0.6, speed));
      const piece = kind === 'word' ? text : splitSentences(text)[0];
      if (!piece) return false;
      const before = blobInflight.size;
      const p = neuralBlob(info, piece, accent, voice, sp);
      const entry = blobInflight.get(`${info.variant || 'v'}:${voice}:${sp.toFixed(2)}:${piece}`);
      if (entry && blobInflight.size > before) entry.prefetch = true;
      await p;
      return true;
    } catch {
      return false;
    }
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
      u.onend = () => { if (utter === u) speaking = false; };
      u.onerror = (e) => { if (utter === u) speaking = false; finish(!!e && (e.error === 'interrupted' || e.error === 'canceled')); };
      try {
        if (s.paused) s.resume();
        speaking = true;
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
    hushOthers();
    const kind = opts.kind || 'word';
    const word = kind === 'word' && isSingleWord(text);
    const speed = Number(opts.speed) > 0 ? Number(opts.speed) : (Number(c.speed) || 1);
    // Danh sách giọng hệ điều hành có thể tới chậm (tới 1,5 s trên máy không có giọng). Giọng Mỹ/Anh đi Kokoro
    // không cần nó, nên chỉ chờ khi cần: xoay giọng, giọng Úc/Canada, hoặc khi phải rơi về giọng máy.
    const listP = loadVoices();
    let list = null;
    let requested = opts.accent || c.accent;
    if (requested !== 'us' && requested !== 'uk') {
      list = await listP;
      if (my !== seq) return { ok: false, cancelled: true };
    }
    if (requested === 'rotate') requested = nextAccent(accentsAvailable(item, list, c, word));
    if (!ACCENTS.includes(requested)) requested = 'us';

    let fileNote = '';
    const file = item && kind === 'word' && hasAudio() ? audioChoice(item, requested, c) : null;
    if (file) {
      const ok = await playFile(file.path, speed);
      if (my !== seq) return { ok: false, cancelled: true };
      if (ok) return { ok: true, source: 'file', accent: file.accent, requested, note: file.fallback ? noteText(file.accent, requested) : '' };
      fileNote = 'giọng máy thay cho bản ghi (không mở được tệp)';
    }

    const pickFrom = (voiceList) => pickVoice(voiceList, requested, {
      allowOnline: c.allowOnline,
      allowOnlineSentences: c.allowOnlineSentences,
      word,
      uri: c.voices[requested],
    });

    // Giữ giọng Natural đúng vùng Úc/Canada nếu người học đã tự cài; các trường hợp còn lại ưu tiên Kokoro neural offline.
    const early = list ? pickFrom(list) : null;
    const exactNaturalWeb = !!early && !early.fallback && early.voice && voiceTier(early.voice) === 'natural' && (requested === 'au' || requested === 'ca');
    if (!exactNaturalWeb) {
      const nr = await tryNeural(text, requested, speed, c, my, { ...opts, kind });
      if (nr) {
        if (nr.cancelled) return nr;
        if (nr.ok) {
          if (fileNote && !nr.note) nr.note = fileNote;
          return nr;
        }
      }
    }
    if (!list) {
      list = await listP;
      if (my !== seq) return { ok: false, cancelled: true };
    }
    const pick = early || pickFrom(list);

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

  const playWord = (w, o = {}) => say(w, { kind: 'word', ...o });

  TA.speech = {
    ACCENTS, LANG, NAME, SPEEDS, SLOW, SLOW_SPEEDS, NEURAL_VOICES, slowSpeed, slowLabel, speedText,
    isSapi, isMicrosoftLocal, voiceTier, voiceScore, rateFor, accentOf, isSingleWord,
    pickVoice, voicesFor, availability,
    recordings, audioChoice, accentsAvailable, nextAccent, resetTurn,
    voices, loadVoices, onVoices, hasLocalEnglish, env, canSpeak, cfg,
    neuralStatus, resetNeuralCache, splitSentences,
    say, play: say, playWord, stop, playFile, speakTTS, prefetch,
  };
})(window.TA);
