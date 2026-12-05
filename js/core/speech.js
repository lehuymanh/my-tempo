/**
 * Phát âm: bản ghi người thật (tệp trong tai-lieu/, trường vocab.audio) hoặc giọng đọc của trình duyệt (Web Speech).
 *
 *   TA.speech.say(itemOrText, { speed, kind, accent }) → Promise<{ ok, source, accent, requested, note }>
 *     itemOrText: thẻ từ vựng { word, audio? } hoặc chuỗi; kind: 'word' (từ) | 'sentence' (câu, ví dụ)
 *   TA.ui.speak(...) gọi hàm này rồi hiện nhãn nhỏ khi phải đổi giọng ("giọng Mỹ thay cho giọng Úc").
 *
 * Tốc độ 0,6 / 0,8 / 1 / 1,2 được quy đổi theo nguồn (đo trên Chrome, Edge 153):
 *  - tệp: playbackRate = max(0,6; tốc độ), giữ cao độ;
 *  - giọng Windows trên máy ("Microsoft …", localService): Chromium chỉ đổi theo nấc SAPI nguyên
 *    int(10·log10 rate), mỗi nấc ≈ ×1,116, nên rate 0,8–1,25 đều đọc 1,0×. rateFor() gửi rate nằm giữa nấc
 *    gần tốc độ muốn nhất: 0,6 → 0,28 (nấc −5), 0,8 → 0,56 (−2), 1 → 1, 1,2 → 1,78 (+2);
 *  - giọng khác (Google, Edge "Online (Natural)", macOS…): đổi liên tục, kẹp trong [0,5; 2].
 * Nguồn mặc định: giọng Microsoft có sẵn của Windows (trên máy, offline; Chrome và Edge đều thấy). Chọn giọng theo
 * lang (en-US, en-GB, en-AU, en-CA) và localService; trong giọng trên máy đúng vùng, giọng "Microsoft …" trước.
 * Bản ghi người thật (vocab.audio) chỉ dùng khi người học bật speech.preferRecordings.
 * Giọng trực tuyến gửi chữ cần đọc tới Google hoặc Microsoft: chỉ dùng khi người học bật (speech.allowOnline)
 * và chỉ cho từ đơn, không bao giờ cho câu hay câu ví dụ. Trình duyệt chỉ cho đọc sau khi người học đã bấm
 * hoặc gõ phím trên trang.
 */
(function (TA) {
  'use strict';

  const ACCENTS = ['us', 'uk', 'au', 'ca'];
  const LANG = { us: 'en-US', uk: 'en-GB', au: 'en-AU', ca: 'en-CA' };
  const NAME = { us: 'Mỹ', uk: 'Anh', au: 'Úc', ca: 'Canada' };
  const SPEEDS = [0.6, 0.8, 1, 1.2];
  const SLOW = 0.6;                   // nút "Nghe chậm"; tệp ghi âm không chậm hơn mức này (dưới 0,6× giọng méo)
  const STEP = Math.log(3) / 10;      // một nấc SAPI: tốc độ × 3^(1/10) ≈ 1,116
  const VOICE_WAIT = 1500;            // chờ danh sách giọng (voiceschanged) tối đa 1,5 s

  const win = typeof window !== 'undefined' ? window : {};
  const synth = () => (win.speechSynthesis && typeof win.SpeechSynthesisUtterance === 'function' ? win.speechSynthesis : null);
  const hasAudio = () => typeof win.Audio === 'function';

  // ---------- Quy đổi tốc độ ----------
  /** Giọng Windows trên máy (SAPI, OneCore): Chromium quy đổi rate thành nấc nguyên. */
  function isSapi(voice) {
    return !!voice && voice.localService === true && /^Microsoft\s/i.test(String(voice.name || ''));
  }

  /** rate gửi cho SpeechSynthesisUtterance để nghe đúng tốc độ `speed` với giọng `voice`. */
  function rateFor(voice, speed) {
    const sp = Number(speed) > 0 ? Number(speed) : 1;
    if (isSapi(voice)) {
      const k = Math.round(Math.log(sp) / STEP);
      // Giữa nấc k: int(10·log10 rate) = k dù trình duyệt làm tròn về 0
      return k === 0 ? 1 : Math.pow(10, (k + Math.sign(k) * 0.5) / 10);
    }
    return Math.min(2, Math.max(0.5, sp));
  }

  // ---------- Chọn giọng ----------
  const langOf = (v) => String((v && v.lang) || '').replace('_', '-').toLowerCase();
  /** Vùng của giọng ('us' | 'uk' | 'au' | 'ca') theo lang; giọng tiếng Anh vùng khác (en-IN…) → null. */
  function accentOf(voice) {
    const l = langOf(voice);
    return ACCENTS.find((a) => LANG[a].toLowerCase() === l) || null;
  }
  const isEnglish = (v) => langOf(v).startsWith('en');
  const isLocal = (v) => !!v && v.localService !== false;
  /** Giọng Microsoft có sẵn của Windows (David, Zira, Mark, Hazel…): nguồn mặc định, chạy offline trên Chrome và Edge. */
  const isMicrosoftLocal = (v) => isLocal(v) && /^Microsoft\s/i.test(String(v.name || '')) && !/online/i.test(String(v.name || ''));

  /** Một từ tiếng Anh (không phải cụm, không phải câu): chỉ loại này được đọc bằng giọng trực tuyến khi người học bật. */
  function isSingleWord(text) {
    return /^\p{L}[\p{L}'’.-]{0,31}$/u.test(String(text ?? '').trim());
  }

  /**
   * Chọn giọng cho vùng `accent` từ danh sách `voices`.
   * opts: { allowOnline, word (true nếu là từ đơn), uri (voiceURI người học chọn cho vùng này) }.
   * Thứ tự: giọng người học chọn (nếu còn và được phép) → giọng trên máy đúng vùng → giọng trực tuyến đúng vùng
   * (chỉ khi allowOnline và word) → vùng khác theo thứ tự Mỹ, Anh, Úc, Canada → giọng tiếng Anh khác.
   * Trả về { voice, accent, fallback }; fallback = true khi không phải vùng được hỏi.
   */
  function pickVoice(voices, accent, opts = {}) {
    const want = ACCENTS.includes(accent) ? accent : 'us';
    const list = (voices || []).filter((v) => v && isEnglish(v));
    const online = !!opts.allowOnline && !!opts.word;
    const allowed = (v) => isLocal(v) || online;
    if (opts.uri) {
      const v = list.find((x) => x.voiceURI === opts.uri && allowed(x) && accentOf(x) === want);
      if (v) return { voice: v, accent: want, fallback: false };
    }
    for (const a of [want, ...ACCENTS.filter((x) => x !== want)]) {
      const same = list.filter((x) => accentOf(x) === a);
      const v = same.find(isMicrosoftLocal) || same.find(isLocal) || same.find(allowed);
      if (v) return { voice: v, accent: a, fallback: a !== want };
    }
    const any = list.find(isMicrosoftLocal) || list.find(isLocal) || list.find(allowed);
    return any ? { voice: any, accent: accentOf(any), fallback: true } : { voice: null, accent: want, fallback: false };
  }

  /** Giọng của một vùng để chọn trong Cài đặt: giọng trên máy, và giọng trực tuyến khi người học cho phép. */
  function voicesFor(voices, accent, { allowOnline = false } = {}) {
    return (voices || []).filter((v) => v && accentOf(v) === accent && (isLocal(v) || allowOnline));
  }

  /** Mỗi vùng có giọng không: { us: { local, online, label } … } (label: "Có sẵn" | "Chỉ trực tuyến" | "Chưa cài"). */
  function availability(voices, { allowOnline = false } = {}) {
    const out = {};
    for (const a of ACCENTS) {
      const same = (voices || []).filter((v) => v && accentOf(v) === a);
      const local = same.filter(isLocal).length;
      const online = same.length - local;
      out[a] = { local, online, label: local ? 'Có sẵn' : online && allowOnline ? 'Chỉ trực tuyến' : 'Chưa cài' };
    }
    return out;
  }

  // ---------- Bản ghi người thật ----------
  /** Tệp âm thanh hợp lệ của thẻ: { us: 'tai-lieu/…', … } (bỏ khoá lạ và đường dẫn sai). */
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

  /**
   * Tệp nên phát cho vùng `accent`: tệp đúng vùng, không có thì tệp vùng khác (fallback: true, hiện nhãn).
   * null khi thẻ không có tệp hoặc người học tắt "Ưu tiên bản ghi".
   */
  function audioChoice(item, accent, { preferRecordings = false } = {}) {
    if (preferRecordings !== true) return null;
    const files = recordings(item);
    const want = ACCENTS.includes(accent) ? accent : 'us';
    if (files[want]) return { path: files[want], accent: want, fallback: false };
    const other = ACCENTS.find((a) => files[a]);
    return other ? { path: files[other], accent: other, fallback: true } : null;
  }

  // ---------- Xoay vòng giọng ----------
  let turn = 0;
  /** Các vùng nghe được cho thẻ này: có tệp (nếu ưu tiên bản ghi) hoặc có giọng đọc được phép. */
  function accentsAvailable(item, voices, cfg = {}, word = true) {
    const files = cfg.preferRecordings === true ? recordings(item) : {};
    const online = !!cfg.allowOnline && word;
    return ACCENTS.filter((a) => files[a] || (voices || []).some((v) => accentOf(v) === a && (isLocal(v) || online)));
  }
  /** Vùng kế tiếp khi chọn "Xoay vòng": lần lượt qua các vùng nghe được. */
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

  /** Chờ danh sách giọng: Chrome trả về [] ở lần gọi đầu và báo voiceschanged khi nạp xong. */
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

  /** Máy có giọng tiếng Anh trên máy không (thẻ nghe dùng được khi từ chưa có bản ghi). */
  const hasLocalEnglish = () => voices().some((v) => isEnglish(v) && isLocal(v));
  const env = () => ({ localVoice: hasLocalEnglish() });
  const canSpeak = () => !!synth() || hasAudio();

  // ---------- Cài đặt ----------
  const DEFAULTS = { accent: 'us', speed: 1, allowOnline: false, preferRecordings: false, voices: { us: null, uk: null, au: null, ca: null } };
  function cfg() {
    const st = TA.store && typeof TA.store.get === 'function' ? TA.store.get() : null;
    const sp = (st && st.settings && st.settings.speech) || {};
    return { ...DEFAULTS, ...sp, voices: { ...DEFAULTS.voices, ...(sp.voices || {}) } };
  }
  const noteText = (actual, requested) => `giọng ${NAME[actual] || actual} thay cho giọng ${NAME[requested] || requested}`;

  // ---------- Phát ----------
  let current = null;   // Audio đang phát
  let utter = null;     // utterance đang đọc: Chrome có thể thu gom utterance không còn tham chiếu và bỏ sự kiện
  let seq = 0;          // lần phát mới nhất: lần cũ còn đang chờ thì bỏ

  function stop() {
    seq += 1;
    if (current) { try { current.pause(); } catch { /* bỏ qua */ } current = null; }
    const s = synth();
    if (s) { try { s.cancel(); } catch { /* bỏ qua */ } }
  }

  /** Phát tệp; true khi bắt đầu phát, false khi lỗi (tệp thiếu, định dạng không hỗ trợ, bị chặn). */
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
      // 'interrupted'/'canceled': người học bấm nghe lại, không phải lỗi; 'not-allowed': chưa bấm vào trang
      u.onerror = (e) => finish(!!e && (e.error === 'interrupted' || e.error === 'canceled'));
      try {
        if (s.paused) s.resume();
        s.speak(u);
      } catch {
        finish(false);
        return;
      }
      setTimeout(() => finish(true), VOICE_WAIT); // vài trình duyệt không báo 'start'
    });
  }

  /**
   * Đọc một thẻ hoặc một chuỗi. Thẻ có tệp và người học ưu tiên bản ghi: phát tệp đúng vùng, không có thì
   * tệp vùng khác (kèm nhãn), tệp lỗi thì dùng giọng máy. Câu (kind 'sentence') luôn dùng giọng trên máy.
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
    const list = await loadVoices();
    if (my !== seq) return { ok: false, cancelled: true };
    let requested = opts.accent || c.accent;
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
    const pick = pickVoice(list, requested, { allowOnline: c.allowOnline, word, uri: c.voices[requested] });
    const ok = await speakTTS(text, pick.voice, speed, LANG[requested]);
    if (my !== seq) return { ok: false, cancelled: true };
    const note = fileNote || (pick.voice && pick.fallback && pick.accent ? noteText(pick.accent, requested) : '');
    return { ok, source: ok ? 'tts' : null, accent: pick.accent || requested, requested, note, voice: pick.voice ? pick.voice.name : '', reason: ok ? '' : 'blocked' };
  }

  TA.speech = {
    ACCENTS, LANG, NAME, SPEEDS, SLOW,
    isSapi, isMicrosoftLocal, rateFor, accentOf, isSingleWord, pickVoice, voicesFor, availability,
    recordings, audioChoice, accentsAvailable, nextAccent, resetTurn,
    voices, loadVoices, onVoices, hasLocalEnglish, env, canSpeak, cfg,
    say, stop, playFile, speakTTS,
  };
})(window.TA);
