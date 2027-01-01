/** Tạo bài chép chính tả từ video/âm thanh + phụ đề hoặc YouTube (#/dictation/new), dùng chung TA.subtitles. */
(function (TA) {
  'use strict';

  const { html, raw, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const S = TA.subtitles;
  const D = TA.dictations;
  const E = TA.dictation;
  const YT = () => TA.dictationYoutube || null;   // js/features/dictation-youtube.js (nạp sau tệp này)

  const toast = (m, o) => TA.ui && TA.ui.toast && TA.ui.toast(m, o);
  const announce = (t) => TA.ui && TA.ui.announce && TA.ui.announce(t);
  const MB = 1024 * 1024;
  const BIG_FILE = 300 * MB;            // mở bằng index.html: tệp lớn hơn mức này thì cảnh báo (IndexedDB, dung lượng trình duyệt)
  const MAX_SUB_BYTES = 32 * MB;
  const MEDIA_EXT = ['mp4', 'webm', 'mkv', 'mov', 'm4v', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac'];
  const VIDEO_EXT = ['mp4', 'webm', 'mkv', 'mov', 'm4v'];
  const MEDIA_ACCEPT = 'video/*,audio/*,.mp4,.webm,.mkv,.mov,.m4v,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac';
  const SUB_ACCEPT = '.srt,.vtt,.ass,.ssa,.ttml,.dfxp,.xml,.sbv,.json,.json3,.srv1,.srv2,.srv3,.lrc,.smi,.sami,.sub,.txt,text/*';
  const MIME = {
    mp4: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska', mov: 'video/quicktime', m4v: 'video/x-m4v',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg; codecs=opus', flac: 'audio/flac',
  };
  const GROUP_SIZES = [5, 8, 10, 12, 15, 20];
  const MAX_WORDS_OPTIONS = [15, 20, 25, 30];
  const LEVEL = { de: 'Dễ', vua: 'Vừa', kho: 'Khó' };
  const WHISPER_QUALITIES = [
    ['fast', 'Nhanh'],
    ['standard', 'Cân bằng'],
    ['accurate', 'Chính xác nhất'],
  ];
  const normQuality = (q) => (WHISPER_QUALITIES.some(([k]) => k === q) ? q : 'standard');
  const DEFAULTS = { merge: true, dropSound: true, speakers: true, dropShort: true, group: 10, maxWords: 25, offset: 0, fps: '', encoding: '' };

  const extOf = (name) => ((/\.([A-Za-z0-9]+)$/.exec(String(name || '')) || [])[1] || '').toLowerCase();
  const clock = (t) => {
    if (!Number.isFinite(t)) return '–';
    const m = Math.floor(t / 60), x = Math.floor(t - m * 60);
    return `${m}:${String(x).padStart(2, '0')}`;
  };
  const dur = (s) => (Number.isFinite(s) ? (s >= 3600 ? `${Math.floor(s / 3600)} giờ ${Math.floor((s % 3600) / 60)} phút` : s >= 60 ? `${Math.floor(s / 60)} phút ${Math.round(s % 60)} giây` : `${Math.round(s)} giây`) : '?');
  const vi = (x) => String(x).replace('.', ',');
  const stem = (name) => String(name || '').replace(/\.[^.]+$/, '');
  /** Tiêu đề gợi ý từ tên tệp: "ted-talk_habits.srt" → "Ted talk habits". */
  function titleFromName(name) {
    const t = stem(name).replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim();
    return t ? t[0].toUpperCase() + t.slice(1) : 'Bài chép chính tả';
  }
  /** Thuộc tính lá chắn tiện ích cho ô chữ tiếng Anh (js/features/dictation.js nạp sau tệp này nên đọc lúc vẽ). */
  const quiet = () => (TA.dictationPage && TA.dictationPage.shield ? TA.dictationPage.shield.input : TA.h.raw('translate="no" spellcheck="false" autocomplete="off"'));
  const slugOf = (s) => U.fold(String(s || '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'chep-chinh-ta';

  // ---------- Trạng thái (giữ qua các lần vẽ lại và khi rời trang rồi quay lại) ----------
  /** Trạng thái 4 bước; edits khoá theo S.segKey(s) để không ghi đè các câu trùng chữ. */
  const fresh = () => ({
    step: 1, source: 'file', media: null, mediaError: '', ytInput: '', ytError: '', sub: null, subError: '', pasteText: '', opts: { ...DEFAULTS },
    analysis: null, setCount: 0, selected: new Set(), open: new Set(), edits: new Map(), fixes: [], editing: null, asr: undefined, title: '', autoTitle: '', sessionId: '', busy: null,
    cluster: true, oneLesson: false,   // từ 2 nhóm: tạo cụm (mặc định) hoặc cả video trong 1 bài
    ytTracks: [], ytSelectedTrack: null, ytSubBusy: false, ytSubError: '', ytNeedSetup: false, ytSetupBusy: false, ytSetupMsg: '',
    extractBusy: false, extractError: '', extractSource: '', extractQuality: 'standard', subFallbackOpen: false,
    assist: null, error: '',
  });
  let W = null;
  const st = () => (W ||= fresh());
  let mediaSeq = 0;                      // chống race khi đổi tệp/YouTube/reset lúc probeMedia đang chạy
  let subSeq = 0;                        // chống race khi đổi URL/track/tệp lúc tự lấy phụ đề đang chạy
  let live = null;                       // { root, ctx } của lần vẽ đang hiện; null khi đã rời trang
  const refresh = () => { if (live) live.ctx.rerender(); };
  /** Video đã chọn là video YouTube (không có tệp). */
  const isYt = () => { const w = st(); return !!(w.media && w.media.kind === 'youtube'); };

  /** Phần chạy ngoài trình duyệt thật (đo tệp, gửi tệp, lưu tệp, tự lấy phụ đề) để kiểm thử thay được. */
  const deps = {
    probe: probeMedia,
    server: () => !!(TA.storage && TA.storage.mode === 'server'),
    upload: (file, o) => TA.upload.send(file, o),
    putFile: (file) => TA.storage.files.put(file),
    filesAvailable: () => TA.storage.files.available(),
    removeFile: (id) => TA.storage.files.remove(id),
    fetchYoutubeSubtitles: (payload) => TA.sw.api.post('/dictation/youtube-subtitles', payload),
    extractSubtitles: (file, opts) => {
      const fd = new FormData();
      fd.append('file', file);
      if (opts && opts.mode) fd.append('mode', opts.mode);
      fd.append('quality', normQuality(opts && opts.quality));
      return TA.sw.api.post('/dictation/extract-subtitles', fd);
    },
    // Chưa cài bộ máy thì không gọi /asr
    asrStatus: async () => {
      const eng = TA.sw.status ? await TA.sw.status() : null;
      if (eng && eng.state !== 'ready') throw Object.assign(new Error('Bộ máy Nói & Viết chưa sẵn sàng'), { status: 503 });
      return TA.sw.api.get('/asr');
    },
    installYoutube: async () => {
      const res = await fetch('/api/sw-youtube-setup', {
        method: 'POST',
        headers: { 'X-Nhip': '1' },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const err = new Error((body && body.error) || `Lỗi ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return body || { ok: true };
    },
  };

  // ---------- Bước 1: tệp phương tiện ----------
  /** Mở tệp bằng phần tử <video>/<audio> tạm: thời lượng, kích thước hình, canPlayType. Không đọc cả tệp, không fetch. */
  function probeMedia(file, { ext = extOf(file.name), timeout = 20000 } = {}) {
    return new Promise((resolve) => {
      let el, url = '';
      try { el = document.createElement(VIDEO_EXT.includes(ext) ? 'video' : 'audio'); url = URL.createObjectURL(file); } catch { resolve({ error: 'không đo được trong môi trường này' }); return; }
      const type = file.type || MIME[ext] || '';
      let canPlay = '';
      try { canPlay = type ? el.canPlayType(type) : ''; } catch { canPlay = ''; }
      let t = 0;
      const done = (r) => {
        clearTimeout(t);
        try { el.removeAttribute('src'); el.load(); } catch { /* bỏ qua */ }
        try { URL.revokeObjectURL(url); } catch { /* bỏ qua */ }
        resolve({ canPlay, ...r });
      };
      t = setTimeout(() => done({ error: 'quá lâu không đọc được tệp' }), timeout);
      el.preload = 'metadata';
      el.addEventListener('loadedmetadata', () => done({ duration: Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null, width: el.videoWidth || 0, height: el.videoHeight || 0 }), { once: true });
      el.addEventListener('error', () => done({ error: 'trình duyệt không mở được tệp này' }), { once: true });
      el.src = url;
    });
  }

  /** Cách chuyển tệp sang định dạng trình duyệt phát được (không cần mạng): HandBrake hoặc ffmpeg. */
  function convertAdvice(ext, kind, why) {
    const video = kind === 'video';
    return html`${why} ${video ? html`Chuyển sang MP4 (H.264 + AAC) bằng HandBrake hoặc lệnh <code>ffmpeg -i vao.${ext} -c:v libx264 -c:a aac ra.mp4</code>; chỉ cần tiếng thì <code>ffmpeg -i vao.${ext} -vn -c:a aac ra.m4a</code>.`
      : html`Chuyển sang MP3 hoặc M4A bằng lệnh <code>ffmpeg -i vao.${ext} -c:a aac ra.m4a</code>.`}`;
  }

  /** Chọn tệp phương tiện (File); trả về true khi nhận. */
  async function setMedia(file) {
    const w = st();
    w.mediaError = '';
    if (!file || typeof file.size !== 'number') return false;
    const ext = extOf(file.name);
    if (!MEDIA_EXT.includes(ext)) {
      w.mediaError = `Chưa hỗ trợ tệp .${ext || '(không có đuôi)'}. Dùng MP4, WebM, MKV, MOV, M4V hoặc MP3, M4A, WAV, OGG, FLAC; video khác (AVI, WMV, HEVC…) nên chuyển sang MP4 (H.264 + AAC) trước.`;
      refresh();
      return false;
    }
    if (!(file.size > 0)) { w.mediaError = 'Tệp trống.'; refresh(); return false; }
    dropPreview();
    w.source = 'file';
    subSeq += 1;
    w.ytTracks = []; w.ytSelectedTrack = null; w.ytSubBusy = false; w.ytSubError = ''; w.ytNeedSetup = false; w.ytSetupMsg = '';
    w.extractBusy = false; w.extractError = ''; w.extractSource = '';
    const seq = ++mediaSeq;
    const p = (await deps.probe(file, { ext })) || {};
    if (seq !== mediaSeq || w !== st()) return false;
    const guessVideo = VIDEO_EXT.includes(ext);
    const kind = p.error || p.width == null ? (guessVideo ? 'video' : 'audio') : p.width > 0 ? 'video' : 'audio';
    w.media = {
      file, name: file.name, size: file.size, type: file.type || MIME[ext] || '', ext, kind,
      duration: p.duration > 0 ? p.duration : null, width: p.width || 0, canPlay: p.canPlay || '', error: p.error || '',
    };
    if (w.sub) { parseSub(); analyze(); }
    announce(`Đã chọn ${file.name}`);
    refresh();
    return true;
  }

  // ---------- Bước 1: video YouTube (chỉ mã video; không tải gì) ----------
  /** Đổi thẻ nguồn ở bước 1: 'file' | 'youtube' (video đã chọn giữ nguyên tới khi chọn video khác). */
  function setSource(kind) {
    const w = st();
    w.source = kind === 'youtube' ? 'youtube' : 'file';
    refresh();
  }

  /** Địa chỉ (hoặc mã) video YouTube người học dán; trả về true khi nhận ra mã 11 ký tự. */
  function setYoutube(input) {
    const w = st();
    w.source = 'youtube';
    w.ytInput = String(input ?? '').trim().slice(0, 2048);
    w.ytError = '';
    const id = D.youtubeId(w.ytInput);
    if (!id) {
      w.ytError = w.ytInput
        ? 'Không nhận ra mã video. Dán địa chỉ dạng https://www.youtube.com/watch?v=… hoặc https://youtu.be/… (cũng nhận /shorts/, /live/, /embed/), hoặc mã video 11 ký tự.'
        : 'Dán địa chỉ video YouTube vào ô trên.';
      refresh();
      return false;
    }
    if (!(w.media && w.media.kind === 'youtube' && w.media.videoId === id)) {
      mediaSeq += 1;
      subSeq += 1;
      dropPreview();
      w.media = { kind: 'youtube', videoId: id, name: `YouTube ${id}`, size: 0, type: '', ext: '', duration: null, width: 0, canPlay: '', error: '' };
      w.mediaError = '';
      w.ytTracks = [];
      w.ytSelectedTrack = null;
      w.ytSubBusy = false;
      w.ytSubError = '';
      w.ytNeedSetup = false;
      w.ytSetupMsg = '';
      w.extractBusy = false;
      w.extractError = '';
      w.extractSource = '';
      if (w.title && w.title === w.autoTitle) { w.title = ''; w.autoTitle = ''; }
      if (w.sub) { parseSub(); analyze(); }
      announce(`Đã chọn video YouTube ${id}`);
      if (deps.server() && typeof deps.fetchYoutubeSubtitles === 'function') {
        fetchYoutubeSubtitles().catch(() => {});
      }
    }
    refresh();
    return true;
  }

  // ---------- Tự lấy phụ đề (YouTube / offline Whisper) ----------
  const trackKey = (t) => (t ? `${t.lang || ''}:${t.kind || ''}` : '');
  function trackDisplayLabel(t) {
    if (!t) return '';
    const lang = String(t.lang || '').toLowerCase();
    if (t.kind === 'auto') return `Phụ đề tự động (${t.label || t.lang || 'auto'})`;
    if (lang === 'en-us') return `Anh-Mỹ (${t.label || 'English (US)'})`;
    if (lang === 'en-gb') return `Anh-Anh (${t.label || 'English (UK)'})`;
    return String(t.label || t.lang || 'Track');
  }

  function applyAutoSubtitle(res, { nameFallback } = {}) {
    const w = st();
    if (!res || typeof res !== 'object') return false;
    if (res.title && (!w.title || w.title === w.autoTitle)) {
      w.title = String(res.title).trim().slice(0, 120);
      w.autoTitle = w.title;
    }
    if (Number(res.duration_s) > 0 && w.media) {
      w.media.duration = Number(res.duration_s);
    }
    if (Array.isArray(res.tracks)) w.ytTracks = res.tracks;
    if (res.selected_track) w.ytSelectedTrack = res.selected_track;
    if (!res.content) return false;
    const fmt = String(res.format || '').toLowerCase();
    const ext = fmt === 'whisper-json' || fmt === 'whisper' ? 'json' : fmt === 'json3' ? 'json3' : fmt === 'srv3' ? 'srv3' : fmt === 'srt' ? 'srt' : 'vtt';
    const subName = nameFallback || `phu-de.${ext}`;
    w.fixes = [];
    w.sub = { src: { text: String(res.content), name: subName, fromAuto: true, rawFormat: fmt }, loaded: null, needFps: false };
    w.opts.encoding = '';
    parseSub();
    analyze();
    if (w.analysis && w.analysis.segments.length) w.subFallbackOpen = false;
    return !!w.analysis;
  }

  async function fetchYoutubeSubtitles(opts = {}) {
    const w = st();
    if (!deps.server() || !isYt() || !w.media) return null;
    const seq = ++subSeq;
    const url = w.ytInput || (YT() ? YT().watchUrl(w.media.videoId) : `https://www.youtube.com/watch?v=${w.media.videoId}`);
    const payload = { url };
    if (opts.accent) payload.accent = opts.accent;
    if (opts.lang) payload.lang = opts.lang;
    if (opts.kind) payload.kind = opts.kind;
    w.ytSubBusy = true;
    w.ytSubError = '';
    w.ytNeedSetup = false;
    refresh();
    try {
      const res = await deps.fetchYoutubeSubtitles(payload);
      if (seq !== subSeq || w !== st()) return null;
      applyAutoSubtitle(res, { nameFallback: `${w.media.videoId}.${res && res.format === 'srt' ? 'srt' : res && res.format === 'json3' ? 'json3' : 'vtt'}` });
      if (res && res.content && w.analysis && w.analysis.segments.length) {
        announce(`Đã lấy phụ đề YouTube (${w.analysis.segments.length} câu)`);
      } else if (!w.subError) {
        w.ytSubError = 'Video này chưa có phụ đề phù hợp. Bạn có thể dán lời thoại thủ công ở bước 2.';
        w.subFallbackOpen = true;
      }
      return res;
    } catch (err) {
      if (seq !== subSeq || w !== st()) return null;
      const status = err && Number(err.status);
      w.ytNeedSetup = status === 503;
      w.ytSubError = (err && (err.userMessage || err.message)) || 'Không lấy được phụ đề tự động từ YouTube.';
      w.subFallbackOpen = true;
      return null;
    } finally {
      if (seq === subSeq && w === st()) {
        w.ytSubBusy = false;
        refresh();
      }
    }
  }

  async function installYoutube() {
    const w = st();
    if (w.ytSetupBusy) return null;
    w.ytSetupBusy = true;
    w.ytSetupMsg = 'Đang cài trình tải phụ đề YouTube…';
    refresh();
    try {
      const res = await deps.installYoutube();
      w.ytNeedSetup = false;
      w.ytSubError = '';
      w.ytSetupMsg = (res && res.message) || 'Đã cài xong trình tải phụ đề YouTube.';
      if (isYt() && deps.server()) {
        w.ytSetupBusy = false;
        refresh();
        await fetchYoutubeSubtitles();
        if (w.analysis && w.analysis.segments.length) w.subFallbackOpen = false;
      }
      return res;
    } catch (err) {
      w.ytSetupMsg = (err && (err.userMessage || err.message)) || 'Cài đặt chưa thành công.';
      return null;
    } finally {
      w.ytSetupBusy = false;
      refresh();
    }
  }

  // ---------- Mô hình nghe: lần đầu phải tải về, nói trước và cho xem tiến độ ----------
  const asrNote = () => (TA.sw && TA.sw.asrText ? TA.sw.asrText(st().asr) : '');
  function paintAsr() {
    const el = live && live.root.querySelector('[data-asr-note]');
    if (!el) return;
    el.textContent = asrNote();
    el.hidden = !el.textContent;
  }
  async function checkAsr() {
    const w = st();
    // Bộ máy chưa sẵn sàng: không nói gì. Bộ máy bản cũ không có đường này (404): thôi hỏi
    try { w.asr = await deps.asrStatus(); } catch (e) { w.asr = e && e.status === 404 ? { ready: true } : w.asr || null; }
    if (w === st()) paintAsr();
    return w.asr;
  }

  async function extractSubtitles(opts = {}) {
    const w = st();
    if (!deps.server() || !w.media || w.media.kind === 'youtube' || !w.media.file || w.extractBusy) return null;
    const seq = ++subSeq;
    w.extractBusy = true;
    w.extractError = '';
    refresh();
    let asrTimer = 0, asrOn = !(w.asr && w.asr.ready);   // hỏi tiến độ tải mô hình cho tới khi có trên máy
    const askAsr = async () => { const a = await checkAsr(); if (asrOn && !(a && a.ready)) asrTimer = setTimeout(askAsr, 1500); };
    if (asrOn) askAsr();
    try {
      const quality = normQuality(opts.quality || w.extractQuality);
      const res = await deps.extractSubtitles(w.media.file, { mode: opts.mode || 'auto', quality });
      if (seq !== subSeq || w !== st()) return null;
      w.extractSource = (res && res.source) || 'whisper';
      applyAutoSubtitle(res, { nameFallback: `${stem(w.media.name)}.json` });
      if (w.analysis && w.analysis.segments.length) {
        announce(`Đã tách phụ đề (${w.analysis.segments.length} câu)`);
      } else if (!w.subError) {
        w.extractError = 'Không nhận được câu nào từ video. Hãy thử nạp tệp phụ đề thủ công.';
        w.subFallbackOpen = true;
      }
      return res;
    } catch (err) {
      if (seq !== subSeq || w !== st()) return null;
      w.extractError = (err && (err.userMessage || err.message)) || 'Không tách được phụ đề từ video.';
      w.subFallbackOpen = true;
      return null;
    } finally {
      if (asrOn) { asrOn = false; clearTimeout(asrTimer); checkAsr(); }
      if (seq === subSeq && w === st()) {
        w.extractBusy = false;
        refresh();
      }
    }
  }

  // ---------- Bước 2: phụ đề ----------
  /** Đọc lại nguồn phụ đề (byte hoặc chữ dán) với bảng mã, fps hiện tại; đặt sub.loaded hoặc subError. */
  function parseSub() {
    const w = st();
    const src = w.sub && w.sub.src;
    if (!src) return false;
    try {
      let loaded;
      if (src.bytes) loaded = S.load(src.bytes, src.name, { encoding: w.opts.encoding || undefined, fps: Number(w.opts.fps) || undefined });
      else if (src.fromAuto) loaded = S.load(src.text, src.name, { encoding: w.opts.encoding || undefined, fps: Number(w.opts.fps) || undefined });
      else {
        const r = S.fromPaste(src.text);
        if (r.error) throw Object.assign(new Error(r.error), { code: r.code });
        if (!r.cues.length) throw Object.assign(new Error(r.reason || 'không tách được cue nào'), { code: 'EMPTY' });
        loaded = { ...r, encoding: 'utf-8', encodingLabel: 'UTF-8', bom: false, fps: null };
      }
      delete loaded.text;   // chữ đã giải mã có thể hàng MB: chỉ giữ cue
      w.sub.loaded = loaded;
      w.sub.needFps = false;
      w.subError = '';
      return true;
    } catch (e) {
      w.sub.loaded = null;
      w.analysis = null;
      w.sub.needFps = e.code === 'NEED_FPS';
      w.subError = e.code === 'NEED_FPS' ? `${e.message}. Nhập số khung hình/giây ở dưới.` : `${src.name}: ${e.message}`;
      return false;
    }
  }

  async function setSubtitleFile(file) {
    const w = st();
    w.subError = '';
    if (!file || typeof file.size !== 'number') return false;
    if (file.size > MAX_SUB_BYTES) { w.subError = `${file.name} lớn ${U.fmtBytes(file.size)}: không phải tệp phụ đề?`; refresh(); return false; }
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { w.subError = `Không đọc được ${file.name}.`; refresh(); return false; }
    w.fixes = [];
    w.sub = { src: { bytes, name: file.name, file }, loaded: null, needFps: false };
    w.extractSource = '';
    w.opts.encoding = '';
    if (!w.title) w.title = titleFromName(file.name);
    parseSub();
    analyze();
    refresh();
    return !!w.analysis;
  }

  function setSubtitleText(text) {
    const w = st();
    w.subError = '';
    w.pasteText = String(text ?? '');
    if (!w.pasteText.trim()) { w.subError = 'Chưa có chữ nào để dùng. Dán phụ đề hoặc lời thoại vào ô trên.'; refresh(); return false; }
    w.fixes = [];
    w.sub = { src: { text: w.pasteText, name: 'lời thoại dán' }, loaded: null, needFps: false };
    w.extractSource = '';
    w.opts.encoding = '';
    parseSub();
    analyze();
    refresh();
    return !!w.analysis;
  }

  /** Phân tích lại theo tuỳ chọn hiện tại; chọn lại hết nhóm khi số nhóm đổi. */
  function analyze() {
    const w = st();
    const L = w.sub && w.sub.loaded;
    if (!L) { w.analysis = null; return null; }
    const o = w.opts;
    const untimed = L.format === 'text';
    const secs = w.media && w.media.duration > 0 ? w.media.duration : null;
    if (untimed && !secs) {
      w.analysis = null;
      w.subError = isYt()
        ? 'Lời thoại không có mốc thời gian: dán bảng "Show transcript" kèm mốc (0:12 …), hoặc chờ khung video ở bước 1 tải xong để Nhịp biết thời lượng video rồi bấm lại "Dùng chữ đã dán".'
        : 'Lời thoại không có mốc thời gian nên cần biết thời lượng của tệp phương tiện, mà tệp này không đọc được thời lượng. Chọn lại tệp ở bước 1 (hoặc chuyển sang MP4, M4A).';
      return null;
    }
    const cues = o.offset && !untimed ? S.shift(L.cues, Number(o.offset) || 0) : L.cues;
    try {
      w.analysis = S.analyze(cues, {
        size: Number(o.group) || 10,
        maxWords: Number(o.maxWords) || 25,
        minWords: o.dropShort ? 3 : 0,
        dropSound: !!o.dropSound,
        speakers: !!o.speakers,
        byCue: !o.merge,
        fixes: w.fixes,
        ...(untimed ? { duration: secs } : {}),
      });
    } catch (e) {
      w.analysis = null;
      w.subError = `Không phân tích được phụ đề: ${e.message}`;
      return null;
    }
    const a = w.analysis;
    if (!a.segments.length) w.subError = `Không tách được câu nào (${a.dropped.length} câu bị bỏ vì dưới 3 từ): bỏ chọn "Bỏ câu dưới 3 từ", hoặc kiểm tra tệp phụ đề.`;
    else if (w.subError && !w.sub.needFps) w.subError = '';
    if (a.sets.length !== w.setCount) { w.selected = new Set(a.sets.map((s) => s.k)); w.setCount = a.sets.length; w.open = new Set(); }
    else w.selected = new Set([...w.selected].filter((k) => k <= a.sets.length));
    return a;
  }

  /** Đổi tuỳ chọn (merge, dropSound, speakers, dropShort, group, offset, fps, encoding) rồi phân tích lại. */
  function setOptions(patch) {
    const w = st();
    const o = w.opts;
    const p = patch || {};
    for (const [k, v] of Object.entries(p)) {
      if (!(k in DEFAULTS)) continue;
      if (k === 'group') o.group = GROUP_SIZES.includes(Number(v)) ? Number(v) : Math.max(5, Math.min(20, Math.round(Number(v)) || 10));
      else if (k === 'maxWords') { const n = Math.round(Number(v)); o.maxWords = MAX_WORDS_OPTIONS.includes(n) ? n : Math.max(10, Math.min(40, n || 25)); }
      else if (k === 'offset') { const n = Number(String(v).replace(',', '.')); o.offset = Number.isFinite(n) ? Math.max(-600, Math.min(600, Math.round(n * 1000) / 1000)) : 0; }
      else if (k === 'fps') o.fps = v === '' || v == null ? '' : String(v).replace(',', '.');
      else if (k === 'encoding') o.encoding = String(v || '');
      else o[k] = !!v;
    }
    if ('encoding' in p || 'fps' in p) parseSub();
    analyze();
    refresh();
  }

  // ---------- Bước 3: chọn nhóm, sửa chữ ----------
  const selectedSets = () => { const w = st(); return w.analysis ? w.analysis.sets.filter((s) => w.selected.has(s.k)) : []; };
  function pickGroup(k, on) {
    const w = st();
    if (on === undefined) on = !w.selected.has(k);
    if (on) w.selected.add(k); else w.selected.delete(k);
    refresh();
  }
  function pickAll(on) {
    const w = st();
    w.selected = new Set(on && w.analysis ? w.analysis.sets.map((s) => s.k) : []);
    refresh();
  }
  /** Chữ sửa cho câu `target` (đối tượng câu hoặc chuỗi chữ gốc cũ); rỗng hoặc trùng gốc thì bỏ sửa. */
  function editText(target, text) {
    const w = st();
    const isSeg = target && typeof target === 'object';
    const seg = isSeg ? target : (w.analysis && w.analysis.segments.find((x) => x.text === target || S.segKey(x) === target));
    const orig = isSeg ? target.text : (seg ? seg.text : String(target ?? ''));
    const key = seg ? S.segKey(seg) : String(target ?? '');
    const t = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!t || t === orig) w.edits.delete(key); else w.edits.set(key, t.slice(0, 400));
    w.editing = null;
    refresh();
  }
  const editOf = (w, s) => w.edits.get(S.segKey(s));
  const shownText = (s) => { const w = st(); return editOf(w, s) || s.text; };

  /** Phân tích lại sau khi gộp, bỏ câu; nhóm đang xem vẫn mở. at: thứ tự câu trong cả tệp. */
  function refit(at) {
    const w = st();
    w.editing = null;
    const picked = new Set(w.selected), before = w.setCount;
    analyze();
    if (!w.analysis) { refresh(); return; }
    if (w.setCount === before - 1 && picked.size < before) w.selected = new Set([...picked].filter((k) => k <= w.setCount));
    const set = w.analysis.sets.find((x) => at >= x.from && at < x.to) || w.analysis.sets[w.analysis.sets.length - 1];
    if (set) w.open.add(set.k);
    refresh();
  }
  /** Gộp câu thứ `at` (tính trong cả tệp) với câu sau; chữ đã sửa của hai câu đi theo. */
  function joinNext(at) {
    const w = st();
    const segs = w.analysis ? w.analysis.segments : [];
    const a = segs[at], b = segs[at + 1];
    if (!a || !b) return false;
    const ka = S.segKey(a), kb = S.segKey(b);
    if (w.edits.has(ka) || w.edits.has(kb)) {
      const merged = { ...a, text: `${a.text} ${b.text}`, ...(b.cueTo != null ? { cueTo: b.cueTo } : {}) };
      w.edits.set(S.segKey(merged), `${shownText(a)} ${shownText(b)}`.slice(0, 400));
    }
    w.fixes.push({ op: 'join', key: S.segKey(a) });
    refit(at);
    announce(`Đã gộp câu ${at + 1} với câu sau`);
    return true;
  }
  /** Bỏ câu thứ `at`: không thành câu chép. Câu cuối cùng còn lại thì giữ. */
  function dropSentence(at) {
    const w = st();
    const segs = w.analysis ? w.analysis.segments : [];
    if (!segs[at] || segs.length < 2) return false;
    w.fixes.push({ op: 'drop', key: S.segKey(segs[at]) });
    refit(at);
    announce(`Đã bỏ câu ${at + 1}`);
    return true;
  }
  function undoFix() {
    const w = st();
    if (!w.fixes.pop()) return false;
    refit(0);
    announce('Đã hoàn tác');
    return true;
  }

  // ---------- Nghe thử một câu (phần tử <video>/<audio> dùng lại, nguồn là URL của tệp đã chọn) ----------
  const hasDom = () => typeof document !== 'undefined' && typeof document.createElement === 'function';
  const pv = { el: null, seq: 0, timer: 0, onTU: null, vfc: 0, yt: null };
  function previewEl() {
    const w = st();
    if (!w.media || !hasDom() || w.media.kind === 'youtube') return null;
    if (pv.el) return pv.el;
    const el = document.createElement(w.media.kind === 'video' ? 'video' : 'audio');
    el.preload = 'metadata';
    el.controls = true;
    el.className = 'dict-media';
    el.setAttribute('playsinline', '');
    el.disablePictureInPicture = true; el.disableRemotePlayback = true;
    el.setAttribute('controlslist', 'nodownload noplaybackrate');
    el.src = URL.createObjectURL(w.media.file);
    pv.el = el;
    return el;
  }
  /** Trình phát YouTube nhúng để xem trước, nghe thử (null khi mở bằng index.html hoặc chưa đồng ý). */
  function ytPreview() {
    const w = st();
    const Y = YT();
    if (!isYt() || !Y || !Y.canEmbed(TA.store.get()).ok) { dropYt(); return null; }
    if (pv.yt && pv.yt.videoId === w.media.videoId && !pv.yt.destroyed()) return pv.yt;
    dropYt();
    pv.yt = Y.create(w.media.videoId, { onEvent: onYtEvent });
    return pv.yt;
  }
  /** Thời lượng video do trình phát báo (không lưu vào bài): cần khi lời thoại dán không có mốc. */
  function onYtEvent(kind, ctl) {
    const w = st();
    if (kind !== 'info' || !(ctl.duration > 0) || !isYt() || w.media.videoId !== ctl.videoId || w.media.duration > 0) return;
    w.media.duration = ctl.duration;
    if (w.sub && w.sub.loaded && w.sub.loaded.format === 'text' && !w.analysis) { analyze(); refresh(); }
  }
  function dropYt() {
    const y = pv.yt;
    pv.yt = null;
    if (y) y.destroy();
  }
  function haltPreview() {
    pv.seq += 1;
    clearTimeout(pv.timer);
    if (pv.yt) pv.yt.halt();
    const el = pv.el;
    if (!el) return;
    if (pv.onTU) el.removeEventListener('timeupdate', pv.onTU);
    if (pv.vfc && typeof el.cancelVideoFrameCallback === 'function') el.cancelVideoFrameCallback(pv.vfc);
    pv.onTU = null; pv.vfc = 0;
    if (!el.paused) { try { el.pause(); } catch { /* bỏ qua */ } }
  }
  /** Phát [start − 0,2 s, end − 50 ms]; không bao giờ dùng #t=a,b (một số trình duyệt bỏ qua, và mất mốc dừng). */
  async function playRange(start, end, rate = 1) {
    if (isYt()) {
      const y = ytPreview();
      if (!y || !y.shown()) { toast('Chưa nghe thử được: cần khung video YouTube (mở bằng biểu tượng Nhịp TOEIC, bấm Đồng ý ở bước 1).', { type: 'info' }); return false; }
      return y.play(Math.max(0, start - ((E && E.PARAMS && E.PARAMS.PAD) || 0.2)), end - ((E && E.PARAMS && E.PARAMS.STOP_EARLY) || 0.05), rate);
    }
    const el = previewEl();
    if (!el) return false;
    haltPreview();
    const my = pv.seq;
    const stopAt = end - ((E && E.PARAMS && E.PARAMS.STOP_EARLY) || 0.05);
    el.playbackRate = rate;
    try { el.currentTime = Math.max(0, start - ((E && E.PARAMS && E.PARAMS.PAD) || 0.2)); } catch { /* chưa có siêu dữ liệu */ }
    try { await el.play(); } catch { toast('Chưa phát được tệp. Bấm vào trang một lần rồi thử lại.', { type: 'info' }); return false; }
    if (my !== pv.seq) return true;
    const stop = () => { if (my === pv.seq) haltPreview(); };
    pv.onTU = () => { if (el.currentTime >= stopAt - 0.005) stop(); };
    el.addEventListener('timeupdate', pv.onTU);
    const guard = () => {
      if (my !== pv.seq) return;
      if (el.paused || el.ended) { stop(); return; }
      const remain = (stopAt - el.currentTime) / (el.playbackRate || 1);
      if (remain <= 0.01) { stop(); return; }
      pv.timer = setTimeout(guard, Math.max(10, remain * 1000));
    };
    guard();
    if (typeof el.requestVideoFrameCallback === 'function' && el.tagName === 'VIDEO') {
      const tick = (now, meta) => { if (my !== pv.seq) return; if (meta && meta.mediaTime >= stopAt) { stop(); return; } pv.vfc = el.requestVideoFrameCallback(tick); };
      pv.vfc = el.requestVideoFrameCallback(tick);
    }
    return true;
  }
  /** Bỏ phần tử nghe thử và URL của tệp (trả bộ nhớ), trình phát YouTube; gọi khi rời trang, đổi tệp, tạo xong. */
  function dropPreview() {
    haltPreview();
    dropYt();
    const el = pv.el;
    pv.el = null;
    if (!el) return;
    const url = el.src;
    try { el.removeAttribute('src'); el.load(); } catch { /* bỏ qua */ }
    if (el.remove) el.remove();
    try { if (url) URL.revokeObjectURL(url); } catch { /* bỏ qua */ }
  }

  // ---------- Bước 4: tạo bài ----------
  const baseTitle = () => {
    const w = st();
    const typed = (w.title || '').replace(/\s+/g, ' ').trim();
    if (typed) return typed;
    if (w.sub && w.sub.src && w.sub.src.file) return titleFromName(w.sub.src.name);
    if (isYt()) return `Video YouTube ${w.media.videoId}`;
    return titleFromName(w.media ? w.media.name : '');
  };
  /** Các bài sẽ tạo: [{ k, title, set, segments, overrides }]. */
  function plan() {
    const w = st();
    const a = w.analysis;
    if (!a) return [];
    const base = baseTitle();
    return selectedSets().map((set) => {
      const segments = set.segments.map((s) => ({
        i: s.i, start: s.start, end: s.end, text: s.text,
        ...(s.speaker ? { speaker: s.speaker } : {}), ...(typeof s.confidence === 'number' ? { confidence: s.confidence } : {}),
      }));
      const overrides = {};
      for (const s of set.segments) { const ed = editOf(w, s); if (ed) overrides[s.i] = { text: ed }; }
      return { k: set.k, title: (a.sets.length > 1 ? `${base} · phần ${set.k}/${a.sets.length}` : base).slice(0, 120), set, segments, overrides };
    });
  }

  /** Từ 2 nhóm: 'one' (một bài, mỗi nhóm một phần), 'cluster' (mỗi nhóm một bài, chung một cụm) hoặc 'each' (các bài rời). */
  const MAX_ONE = 2000;   // số câu tối đa của một bài (js/domain/dictations.js)
  function packing(items) {
    const w = st();
    if (items.length < 2) return 'each';
    if (w.oneLesson && items.reduce((n, it) => n + it.segments.length, 0) <= MAX_ONE) return 'one';
    return w.cluster ? 'cluster' : 'each';
  }

  /** Lưu tệp phương tiện: kho tệp của máy chủ (có tiến độ, huỷ được) hoặc IndexedDB. Trả về { fileId, via }. */
  async function storeMedia(file, { onProgress, onResume, signal } = {}) {
    const id = U.uid('file');
    if (deps.server()) {
      // Phiên gửi dở còn trên máy chủ (tải lại trang giữa chừng) thì gửi tiếp và giữ id đã khai lúc tạo phiên: dùng id trong kết quả
      const r = await deps.upload(file, { target: 'files', id, onProgress, onResume, signal });
      return { fileId: String((r && r.id) || id), via: 'server' };
    }
    if (!(await deps.filesAvailable())) throw new Error('Trình duyệt không cho lưu tệp (IndexedDB bị tắt). Mở Nhịp bằng biểu tượng Nhịp TOEIC để lưu ra đĩa.');
    const meta = await deps.putFile(file);
    return { fileId: meta.id, via: 'browser' };
  }

  function paintProgress() {
    const w = st();
    const box = live && live.root.querySelector('[data-progress]');
    if (!box || !w.busy) return;
    const total = w.busy.total || 1;
    const bar = box.querySelector('.meter');
    if (bar) {
      bar.setAttribute('aria-valuenow', String(w.busy.loaded));
      if (bar.firstElementChild) {
        const ratio = Math.min(1, Math.max(0, w.busy.loaded / total));
        bar.firstElementChild.style.setProperty('--pct', ratio.toFixed(4));
      }
    }
    const t = box.querySelector('[data-progress-text]');
    if (t) t.textContent = `${Math.floor(Math.min(100, (w.busy.loaded / total) * 100))}% · ${U.fmtBytes(w.busy.loaded)} / ${U.fmtBytes(total)}`;
  }

  function goTo(path, fromLive = live) {
    if (fromLive) { if (live === fromLive) live.ctx.navigate(path); return; }
    if (live) live.ctx.navigate(path);
    else if (TA.router && TA.router.navigate) TA.router.navigate(path);
  }

  /** Tạo bài chép cho các nhóm đã chọn; trả về mảng bản ghi (hoặc null khi lỗi, huỷ). */
  async function create() {
    const w = st();
    if (w.busy) return null;
    const items = plan();
    if (!w.media || !items.length) { toast('Chọn ít nhất một nhóm câu', { type: 'info' }); return null; }
    const yt = isYt();
    const ctrl = !yt && typeof AbortController === 'function' ? new AbortController() : null;
    const startedLive = live;
    w.busy = { what: 'save', loaded: 0, total: w.media.size, ctrl };
    w.error = '';
    haltPreview();
    refresh();
    let stored = null;
    try {
      // YouTube: không có tệp nào để lưu, bài chỉ giữ mã video; tệp: vào kho tệp (máy chủ) hoặc IndexedDB
      if (!yt) {
        const mediaName = w.media.name;
        stored = await storeMedia(w.media.file, {
          onProgress: (n) => { if (w.busy) { w.busy.loaded = n; paintProgress(); } },
          onResume: (n, total) => toast(`Tiếp tục gửi "${mediaName}" từ ${Math.floor((n / total) * 100)}%: phần đã gửi lần trước được giữ lại`, { type: 'info', timeout: 6000 }),
          signal: ctrl ? ctrl.signal : undefined,
        });
      }
      const media = yt ? { kind: 'video', videoId: w.media.videoId } : { kind: w.media.kind, fileId: stored.fileId };
      let made = [];
      const how = packing(items), name = baseTitle();
      TA.store.update((s) => {
        // Một bài: dựng các phần ở trạng thái nháp rồi gộp, sổ chỉ nhận bài cuối cùng
        const to = how === 'one' ? { dictations: [], sessions: s.sessions } : s;
        for (const it of items) {
          made.push(D.add(to, {
            title: it.title, sessionId: w.sessionId || undefined, source: { kind: yt ? 'youtube' : 'file' }, media,
            segments: it.segments, overrides: it.overrides, level: it.set.difficulty.label,
          }));
        }
        if (how === 'one') {
          const rec = D.merge(to, made.map((d) => d.id), { title: name });
          if (!rec) throw new Error('không gộp được các nhóm thành một bài');
          s.dictations.push(rec);
          made = [D.get(s, rec.id)];
        } else if (how === 'cluster') D.setCluster(s, made.map((d) => d.id), { title: name });
      });
      const first = made[0];
      reset();
      toast(how === 'cluster' ? `Đã tạo ${made.length} bài chép chính tả trong cụm “${name}”` : `Đã tạo ${made.length} bài chép chính tả`, { type: 'ok', timeout: 5000 });
      if (first) goTo(`/dictation/${first.id}`, startedLive);
      return made;
    } catch (err) {
      if (stored && stored.fileId) { try { await deps.removeFile(stored.fileId); } catch { /* bỏ qua: không có tệp mồ côi nào cần dọn thủ công */ } }
      w.busy = null;
      w.error = err && err.name === 'AbortError' ? 'Đã huỷ, chưa tạo bài nào.' : `Không tạo được bài: ${err && err.message ? err.message : err}`;
      refresh();
      return null;
    }
  }

  /** File từ các phần chữ (trình duyệt: File thật; ngoài trình duyệt: đối tượng giả đủ name, size, type cho kiểm thử). */
  function makeFile(parts, name, type) {
    if (typeof File === 'function') return new File(parts, name, { type });
    const text = parts.join('');
    return { name, type, size: text.length, text };
  }

  const PROMPT = (date, title) => `Xử lý gói chép chính tả "${title}" trong content/_inbox/${date}/ của Nhịp (video, phụ đề gốc, câu đã tách .json) theo quy trình docs/agent/chep-chinh-ta.md: tạo hoặc dùng buổi học ngày ${date}, chạy dictation import (text là nguyên văn phụ đề, không sửa), làm giàu (tóm tắt, câu trọng tâm, chú giải, từ vựng từ chính phụ đề), kiểm tra bằng dictation check và verify, rồi đóng gói. Video không gửi đi đâu.`;
  const PROMPT_YT = (date, title, id) => `Xử lý gói chép chính tả YouTube "${title}" trong content/_inbox/${date}/ của Nhịp (mã video ${id}, lời thoại tôi dán, câu đã tách .json; không có video) theo docs/agent/chep-chinh-ta.md mục "Từ YouTube": tạo hoặc dùng buổi học ngày ${date}, chạy dictation import --youtube ${id} với lời thoại (text là nguyên văn, không sửa), làm giàu (tóm tắt, câu trọng tâm, chú giải, từ vựng từ chính lời thoại), kiểm tra bằng dictation check và verify, rồi đóng gói. Không tải video hay phụ đề từ YouTube.`;

  /** Gửi video, phụ đề gốc, câu đã tách vào content/_inbox/<ngày>/ (chỉ khi mở bằng Nhip.cmd). */
  async function sendToAssistant() {
    const w = st();
    if (w.busy || !deps.server() || !w.media || !w.analysis) return null;
    const items = plan();
    if (!items.length) { toast('Chọn ít nhất một nhóm câu', { type: 'info' }); return null; }
    const ses = w.sessionId ? TA.sessions.get(TA.store.get(), w.sessionId) : null;
    const date = ses ? ses.date : U.todayISO();
    const title = baseTitle();
    const yt = isYt();
    const payload = {
      title, ...(yt ? { youtube: { videoId: w.media.videoId, url: YT() ? YT().watchUrl(w.media.videoId) : `https://www.youtube.com/watch?v=${w.media.videoId}` } }
        : { media: { name: w.media.name, kind: w.media.kind, seconds: w.media.duration } }),
      subtitle: { name: w.sub.src.name, format: w.sub.loaded ? w.sub.loaded.format : null, encoding: w.sub.loaded ? w.sub.loaded.encoding : null },
      options: { ...w.opts }, groups: items.map((it) => ({ k: it.k, title: it.title, level: it.set.difficulty.label, sentences: it.set.segments.map((s) => { const ed = editOf(w, s); return { ...s, ...(ed ? { learnerEdit: ed } : {}) }; }) })),
    };
    const subFile = w.sub.src.file || makeFile([w.sub.src.text], w.sub.src.fromAuto ? w.sub.src.name : 'phu-de-dan.txt', 'text/plain');
    const jsonFile = makeFile([JSON.stringify(payload, null, 2)], `${slugOf(title)}-cau.json`, 'application/json');
    // YouTube: chỉ mã video (trong .json), lời thoại và câu đã tách; không có video
    const list = yt ? [subFile, jsonFile] : [w.media.file, subFile, jsonFile];
    const total = list.reduce((n, f) => n + (f.size || 0), 0) || 1;
    const count = `${items.length} nhóm (${items.reduce((n, it) => n + it.segments.length, 0)} câu)`;
    const note = (yt ? `Bài chép chính tả YouTube "${title}" (mã video ${w.media.videoId}, không có video): ${count} đã chọn từ ${w.sub.src.name}.`
      : `Bài chép chính tả "${title}": ${count} đã chọn từ ${w.media.name} và ${w.sub.src.name}.`).slice(0, 500);
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    w.busy = { what: 'assist', loaded: 0, total, ctrl };
    w.error = '';
    refresh();
    let done = 0;
    try {
      for (const f of list) {
        await deps.upload(f, { target: 'inbox', date, note, kind: 'dictation', title, signal: ctrl ? ctrl.signal : undefined, onProgress: (n) => { if (w.busy) { w.busy.loaded = done + n; paintProgress(); } } });
        done += f.size || 0;
      }
      w.busy = null;
      w.assist = { date, names: list.map((f) => f.name), prompt: yt ? PROMPT_YT(date, title, w.media.videoId) : PROMPT(date, title) };
      toast('Đã gửi vào hộp thư. Giờ nhờ trợ lý theo lời nhắn bên dưới.', { type: 'ok', timeout: 6000 });
      refresh();
      return w.assist;
    } catch (err) {
      w.busy = null;
      w.error = err && err.name === 'AbortError' ? 'Đã huỷ gửi (tệp đã gửi xong vẫn nằm trong hộp thư).' : `Không gửi được: ${err && err.message ? err.message : err}`;
      refresh();
      return null;
    }
  }

  /** Bỏ trạng thái, giải phóng tệp đang giữ (URL, phần tử) và quay về bước 1. */
  function reset() {
    mediaSeq += 1;
    subSeq += 1;
    dropPreview();
    W = fresh();
    refresh();
  }

  // ---------- Giao diện ----------
  const steps = [[1, 'Video'], [2, 'Phụ đề'], [3, 'Chọn đoạn'], [4, 'Tạo bài']];
  const hasSegments = () => { const w = st(); return !!(w.analysis && w.analysis.segments.length); };
  const canGo = (n) => { const w = st(); return n === 1 || (n === 2 && !!w.media) || (n === 3 && !!w.media && hasSegments()) || (n === 4 && !!w.media && hasSegments()); };
  /** Bước đang hiện: bước đã chọn, hoặc bước cao nhất còn hợp lệ (vd. đổi tuỳ chọn khiến không còn câu nào thì lùi về bước 2). */
  function effStep() {
    const w = st();
    for (let n = w.step; n > 1; n--) if (canGo(n)) return n;
    return 1;
  }
  function go(n) {
    const w = st();
    if (!canGo(n)) return false;
    haltPreview();
    w.step = n;
    refresh();
    return true;
  }

  function stepper() {
    const cur = effStep();
    return html`<ol class="dict-new__steps" aria-label="Các bước">${steps.map(([n, label]) => html`<li class="dict-new__step${n === cur ? ' is-current' : ''}${n < cur ? ' is-done' : ''}"${n === cur ? raw(' aria-current="step"') : ''}>
      <button type="button" data-step="${n}"${attr('disabled', !canGo(n))}><span class="dict-new__num">${n < cur ? TA.icon('check') : n}</span>${label}</button></li>`)}</ol>`;
  }

  const nav = (back, next) => html`<div class="row-wrap dict-new__nav">
    ${back ? html`<button type="button" class="btn btn--ghost" data-step="${back}">${TA.icon('chevron-left')}Quay lại</button>` : ''}
    <span class="spacer"></span>
    ${next ? html`<button type="button" class="btn btn--primary" data-step="${next.n}"${attr('disabled', !next.ok)} data-autofocus>${next.label}${TA.icon('arrow-right')}</button>` : ''}
  </div>`;

  function mediaStatus(m) {
    if (m.error) return html`<span class="chip chip--warn">${TA.icon('alert')}Chưa mở được</span>`;
    if (m.canPlay === 'probably') return html`<span class="chip chip--accent">${TA.icon('check')}Phát được</span>`;
    if (m.canPlay === 'maybe') return html`<span class="chip chip--info">${TA.icon('check')}Có thể phát được</span>`;
    return html`<span class="chip chip--warn">${TA.icon('info')}Trình duyệt không báo phát được</span>`;
  }

  function mediaInfo(m) {
    const server = deps.server();
    const cannot = !!m.error;
    const unsure = !m.error && !m.canPlay;
    return html`<div class="dict-new__file">
      <div class="row-wrap">
        <span class="chip">${TA.icon(m.kind === 'video' ? 'play' : 'headphones')}${m.kind === 'video' ? 'Video' : 'Âm thanh'}</span>
        <strong class="truncate dict-new__name" title="${m.name}">${m.name}</strong>
        <span class="xs muted">${U.fmtBytes(m.size)}${m.duration ? ` · ${dur(m.duration)}` : ''}</span>
        ${mediaStatus(m)}
      </div>
      ${cannot ? V.callout(convertAdvice(m.ext, m.kind, `Trình duyệt này không mở được tệp (${m.error}).`), { icon: 'alert', tone: 'warn' })
        : unsure ? V.callout(convertAdvice(m.ext, m.kind, 'Trình duyệt không báo phát được định dạng này; vẫn đọc được thời lượng nên thử nghe ở bước 3. Nếu không có tiếng hoặc hình:'), { icon: 'info' }) : ''}
      ${!cannot && m.kind === 'video' && m.ext !== 'mp4' && m.ext !== 'webm' && !unsure ? V.callout(html`Video ${m.ext.toUpperCase()}: nếu có tiếng mà không hiện hình, tệp dùng codec hình mà trình duyệt không giải được (như HEVC). Vẫn chép được vì chỉ cần tiếng.`, { icon: 'info' }) : ''}
      ${!server && m.size > BIG_FILE ? V.callout(html`Tệp lớn (${U.fmtBytes(m.size)}). Mở bằng <code>index.html</code>, tệp được lưu trong trình duyệt (IndexedDB): tốn dung lượng và có thể bị xoá khi máy thiếu chỗ. Mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong> để lưu ra đĩa (du-lieu/tep/).`, { icon: 'alert', tone: 'warn' }) : ''}
      <div class="dict-new__preview${m.kind === 'video' ? ' is-video' : ''}" data-preview></div>
    </div>`;
  }

  /** Khung xem trước video YouTube ([data-preview], mount gắn trình phát nhúng), hoặc dòng xin phép / "cần Nhip.cmd". */
  function ytPreviewBox() {
    const gate = YT() ? YT().gate(TA.store.get()) : html`<p class="small muted">Thiếu trình phát YouTube (js/features/dictation-youtube.js).</p>`;
    return gate || html`<div class="dict-new__preview is-youtube" data-preview></div>`;
  }

  function filePanel() {
    const w = st();
    const m = w.media && w.media.kind !== 'youtube' ? w.media : null;
    return html`<label class="dropzone" data-drop="media">${TA.icon('upload')}
        <span><b>Kéo thả tệp vào đây</b> hoặc bấm để chọn · MP4, WebM, MKV, MOV, M4V · MP3, M4A, WAV, OGG, FLAC</span>
        <input type="file" class="sr-only" accept="${MEDIA_ACCEPT}" data-media-input></label>
      ${w.mediaError ? V.callout(w.mediaError, { icon: 'alert', tone: 'warn' }) : ''}
      ${m ? mediaInfo(m) : ''}
      <p class="xs muted">${deps.server()
        ? 'Tệp chỉ nằm trên máy này, không gửi lên mạng.'
        : 'Khi bạn bấm Tạo bài, tệp được lưu trong trình duyệt (IndexedDB) của máy này. Không gửi lên mạng.'}</p>`;
  }

  function ytAutoStatus() {
    const w = st();
    if (!deps.server() || !isYt()) return '';
    return html`<div class="dict-new__auto">
      ${w.ytSubBusy ? html`<p class="small muted" role="status">${TA.icon('spark')}Đang tự lấy phụ đề từ YouTube…</p>` : ''}
      ${w.ytSubError ? V.callout(html`${w.ytSubError}${w.ytNeedSetup ? html` <button type="button" class="btn btn--primary btn--sm" data-yt-sub-install${attr('disabled', !!w.ytSetupBusy)}>${w.ytSetupBusy ? 'Đang cài…' : 'Cài yt-dlp (1 chạm)'}</button>` : ''}`, { icon: 'alert', tone: 'warn' }) : ''}
      ${w.ytSetupMsg ? html`<p class="xs muted" role="status">${w.ytSetupMsg}</p>` : ''}
    </div>`;
  }

  function ytTrackSelector() {
    const w = st();
    if (!deps.server() || !isYt() || !w.ytTracks.length) return '';
    const cur = trackKey(w.ytSelectedTrack);
    return html`<div class="dict-new__tracks" role="group" aria-label="Chọn bản phụ đề YouTube">
      <span class="field__label">Bản phụ đề</span>
      <div class="row-wrap">
        ${w.ytTracks.map((t) => {
          const on = trackKey(t) === cur;
          return html`<button type="button" class="btn btn--sm${on ? ' btn--primary' : ''}" data-yt-track data-yt-track-lang="${t.lang || ''}" data-yt-track-kind="${t.kind || ''}" aria-pressed="${on}"${attr('disabled', !!w.ytSubBusy)}>${trackDisplayLabel(t)}</button>`;
        })}
      </div>
    </div>`;
  }

  function ytQualityNotice() {
    const w = st();
    if (!deps.server() || !isYt() || !w.ytSelectedTrack) return '';
    if (w.ytSelectedTrack.kind === 'manual') {
      return html`<p class="dict-new__quality-note is-manual xs" data-yt-quality-badge="manual">${TA.icon('check')}<span>Phụ đề gốc (thủ công) — độ chính xác cao.</span></p>`;
    }
    if (w.ytSelectedTrack.kind !== 'auto') return '';
    const lowConfCount = w.analysis && Array.isArray(w.analysis.segments)
      ? w.analysis.segments.filter((s) => Array.isArray(s.flags) && s.flags.includes('lowconf')).length
      : 0;
    const manualTrack = (w.ytTracks || []).find((t) => t && t.kind === 'manual');
    return html`<div class="dict-new__quality-note is-auto" data-yt-quality-badge="auto">
      ${V.callout(html`Phụ đề tự động của YouTube thường thiếu dấu câu và có thể nghe nhầm từ đồng âm hoặc tên riêng. Nhịp đã tự tách câu theo khoảng nghỉ giữa các từ${lowConfCount ? ` (có ${lowConfCount} câu độ tin cậy thấp)` : ''} để bạn rà nhanh ở bước 3.${manualTrack ? html` <button type="button" class="btn btn--sm btn--primary" data-yt-use-manual${attr('disabled', !!w.ytSubBusy)}>Chuyển sang phụ đề gốc (thủ công)</button>` : ''}`, { icon: 'alert', tone: 'warn' })}
    </div>`;
  }

  const extractSourceLabel = (src) => (src === 'embedded' ? 'phụ đề nhúng sẵn trong video' : src === 'whisper' ? 'Whisper offline' : src);

  /** Thẻ "Từ YouTube": ô dán địa chỉ, khung xem trước (chỉ khi mở bằng Nhip.cmd). */
  function youtubePanel() {
    const w = st();
    const m = w.media && w.media.kind === 'youtube' ? w.media : null;
    if (!deps.server()) {
      return V.callout(html`Video YouTube chỉ dùng được khi mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong>: mở bằng <code>index.html</code> thì trình phát YouTube không chạy, bài tạo ra cũng không chép được. Mở bằng biểu tượng Nhịp TOEIC rồi quay lại trang này.`, { icon: 'info', tone: 'warn' });
    }
    const Y = YT();
    return html`<div class="field">
        <label class="field__label" for="dn-yt">Địa chỉ video YouTube</label>
        <div class="dict-new__yt-row">
          <input class="input" id="dn-yt" type="text" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2048" data-yt-input
            placeholder="https://www.youtube.com/watch?v=… hoặc https://youtu.be/…" value="${w.ytInput}">
          <button type="button" class="btn" data-yt-use>Dùng video này</button>
        </div>
        <p class="field__hint">Nhịp chỉ lưu mã video và lời thoại bạn dán; không tải video hay phụ đề về máy (khi dán link ở chế độ máy chủ, Nhịp tự lấy phụ đề rời để bạn chọn nhanh). Video bị chủ kênh cấm nhúng thì không chép được trong Nhịp.</p>
      </div>
      ${w.ytError ? V.callout(w.ytError, { icon: 'alert', tone: 'warn' }) : ''}
      ${ytAutoStatus()}
      ${m ? html`<div class="dict-new__file">
        <div class="row-wrap">
          <span class="chip">${TA.icon('play')}YouTube</span>
          <strong class="truncate dict-new__name" title="${m.videoId}">${w.title || m.videoId}</strong>
          ${m.duration ? html`<span class="xs muted">${dur(m.duration)}</span>` : ''}
          ${Y ? html`<a class="xs" href="${U.safeUrl(Y.watchUrl(m.videoId))}" target="_blank" rel="noopener noreferrer">Mở trên YouTube ${TA.icon('arrow-up-right', { size: 12 })}</a>` : ''}
        </div>
        ${ytPreviewBox()}
      </div>` : ''}`;
  }

  function mediaStep() {
    const w = st();
    const yt = w.source === 'youtube';
    const m = w.media && (w.media.kind === 'youtube') === yt ? w.media : null;
    return html`<section class="card dict-new__card" aria-labelledby="dn-h1">
      <div class="card__head"><h2 class="card__title" id="dn-h1">${TA.icon('play')}1. Chọn video hoặc âm thanh</h2></div>
      <div class="segmented" role="group" aria-label="Nguồn video">
        <button type="button" data-src="file" aria-pressed="${!yt}">Tệp trên máy</button>
        <button type="button" data-src="youtube" aria-pressed="${yt}">Từ YouTube</button>
      </div>
      ${yt ? youtubePanel() : filePanel()}
      ${nav(0, { n: 2, ok: !!m, label: 'Tiếp: phụ đề ' })}
    </section>`;
  }

  const encodingOptions = (cur) => html`<option value=""${attr('selected', !cur)}>Tự nhận</option>${Object.entries(S.ENCODINGS).map(([k, label]) => html`<option value="${k}"${attr('selected', cur === k)}>${label}</option>`)}`;

  function optsForm() {
    const w = st();
    const o = w.opts;
    const L = w.sub && w.sub.loaded;
    const frames = !!(w.sub && (w.sub.needFps || (L && (L.format === 'microdvd' || L.fps))));
    return html`<form class="dict-new__opts" data-opts novalidate>
      <label class="check"><input type="checkbox" name="merge"${attr('checked', o.merge)}> Ghép các dòng phụ đề thành câu hoàn chỉnh</label>
      <label class="check"><input type="checkbox" name="dropSound"${attr('checked', o.dropSound)}> Bỏ thẻ âm thanh ([Music], (laughs), ♪)</label>
      <label class="check"><input type="checkbox" name="speakers"${attr('checked', o.speakers)}> Tách theo lượt nói (JOHN:, gạch đầu dòng, &gt;&gt;)</label>
      <label class="check"><input type="checkbox" name="dropShort"${attr('checked', o.dropShort)}> Bỏ câu dưới 3 từ</label>
      <label class="field dict-new__inline"><span class="field__label">Số câu mỗi bài</span><select class="input input--sm" name="group">${GROUP_SIZES.map((n) => html`<option value="${n}"${attr('selected', Number(o.group) === n)}>${n}</option>`)}</select></label>
      <label class="field dict-new__inline"><span class="field__label">Cỡ câu mục tiêu (từ)</span><select class="input input--sm" name="maxWords">${MAX_WORDS_OPTIONS.map((n) => html`<option value="${n}"${attr('selected', Number(o.maxWords) === n)}>${n}</option>`)}</select></label>
      <label class="field dict-new__inline"><span class="field__label">Phụ đề lệch (giây, ±)</span><input class="input input--sm" type="number" name="offset" step="0.1" min="-600" max="600" value="${o.offset}"></label>
      ${frames ? html`<label class="field dict-new__inline"><span class="field__label">Khung hình/giây</span><input class="input input--sm" type="number" name="fps" step="0.001" min="1" max="240" value="${o.fps}" placeholder="23.976"></label>` : ''}
      <label class="field dict-new__inline"><span class="field__label">Bảng mã chữ</span><select class="input input--sm" name="encoding">${encodingOptions(o.encoding)}</select></label>
      <p class="xs muted dict-new__opts-note">Cỡ câu tự nới mềm khoảng +20% (${o.maxWords} → ${E && E.softWordLimit ? E.softWordLimit(o.maxWords) : o.maxWords} từ) khi câu sắp kết thúc hoặc có khoảng nghỉ tự nhiên.</p>
    </form>`;
  }

  function cuePreview(L) {
    const rows = (L.cues || []).slice(0, 10);
    if (!rows.length) return '';
    const lag = Number(st().opts.offset) || 0;   // mốc đã chỉnh lệch, như câu sẽ được tạo
    const timed = L.format !== 'text';
    return html`<div class="dict-new__cues" role="region" aria-label="10 dòng đầu của phụ đề" tabindex="0">
      <table class="table"><caption class="sr-only">10 dòng đầu của phụ đề</caption>
        <thead><tr><th scope="col">Lúc</th><th scope="col">Chữ</th></tr></thead>
        <tbody>${rows.map((c) => html`<tr><td class="num nowrap">${timed ? clock(Math.max(0, c.start + lag)) : '–'}</td><td lang="en">${String(c.text).replace(/\s+/g, ' ')}</td></tr>`)}</tbody></table>
    </div>`;
  }

  function subInfo() {
    const w = st();
    const L = w.sub && w.sub.loaded;
    const a = w.analysis;
    if (!L) return '';
    const notes = [];
    if (a) {
      const s = a.stats || {};
      if (s.rolling) notes.push(`Phụ đề tự động của YouTube (cue "cuộn"): đã khử ${s.rollingDropped} cue lặp. Loại này không có dấu câu nên câu tách theo khoảng nghỉ; có tệp json3 hoặc srv3 (mốc từng từ) thì chính xác hơn.`);
      if (s.unsorted) notes.push('Cue trong tệp không theo thứ tự thời gian: đã xếp lại.');
      if (s.overlaps) notes.push(`${s.overlaps} chỗ cue chồng lấn nhau: đã cắt mốc kết thúc của cue trước (cờ "chồng lấn" ở bước 3).`);
      if (a.dropped.length) notes.push(`${a.dropped.length} câu dưới 3 từ bị bỏ.`);
    }
    if (L.repaired) notes.push(`Tệp bị lưu sai mã chữ (“${L.repaired.from}”): Nhịp đã sửa ${L.repaired.count} chỗ thành dạng đúng (“${L.repaired.to}”). Xem lại 10 dòng đầu.`);
    if (L.encoding !== 'utf-8') notes.push(`Bảng mã ${L.encodingLabel}${L.bom ? ' (có BOM)' : ''}: kiểm tra dấu nháy cong, dấu ba chấm, chữ có dấu trong 10 dòng đầu; sai thì chọn lại bảng mã ở dưới.`);
    if (L.format === 'text') notes.push('Lời thoại không có mốc thời gian: chia theo độ dài chữ trên thời lượng tệp (độ tin cậy 0,3). Nghe thử ở bước 3; lệch thì chỉnh bằng "Đánh dấu câu" sau khi tạo bài.');
    return html`<div class="dict-new__found" role="status">
      <p class="small"><strong>Đã nhận:</strong> ${L.label} · ${L.encodingLabel}${L.bom ? ' có BOM' : ''}${L.fps ? ` · ${vi(L.fps)} khung/giây` : ''} · ${(L.cues || []).length} cue${a ? html` → <strong>${a.segments.length} câu</strong> trong ${a.sets.length} nhóm` : ''}</p>
      ${notes.map((n) => html`<p class="xs muted">${TA.icon('info')} ${n}</p>`)}
    </div>`;
  }

  function subtitleStep() {
    const w = st();
    const L = w.sub && w.sub.loaded;
    const server = deps.server();
    const yt = isYt();
    const openFallback = !server || !!w.subFallbackOpen || !!w.ytSubError || !!w.extractError || (!yt && !L);
    return html`<section class="card dict-new__card" aria-labelledby="dn-h2">
      <div class="card__head"><h2 class="card__title" id="dn-h2">${TA.icon('message')}2. Phụ đề hoặc lời thoại</h2></div>
      ${server && yt ? html`
        ${ytAutoStatus()}
        ${ytTrackSelector()}
        ${ytQualityNotice()}
        ${!w.ytSubBusy && !w.ytTracks.length ? html`<div class="row-wrap"><button type="button" class="btn btn--sm" data-yt-sub-refetch>${TA.icon('repeat')}Tự lấy lại phụ đề từ YouTube</button></div>` : ''}
      ` : ''}
      ${server && !yt ? html`<div class="dict-new__auto">
        <div class="row-wrap dict-new__extract-row">
          <label class="field dict-new__inline dict-new__quality"><span class="field__label">Chất lượng Whisper</span><select class="input input--sm" data-sub-quality${attr('disabled', !!w.extractBusy)}>${WHISPER_QUALITIES.map(([v, label]) => html`<option value="${v}"${attr('selected', (w.extractQuality || 'standard') === v)}>${label}</option>`)}</select></label>
          <button type="button" class="btn btn--primary" data-sub-extract${attr('disabled', !!w.extractBusy)}>${TA.icon('spark')}${w.extractBusy ? 'Đang tách phụ đề offline…' : 'Tự tách phụ đề từ video (offline)'}</button>
          ${w.extractSource ? html`<span class="xs muted">Nguồn: ${extractSourceLabel(w.extractSource)}</span>` : ''}
        </div>
        ${w.extractSource === 'embedded' ? html`<div class="row-wrap"><button type="button" class="btn btn--sm" data-sub-extract-whisper${attr('disabled', !!w.extractBusy)}>${TA.icon('spark')}Phụ đề nhúng chưa chuẩn? Tách lại bằng Whisper</button></div>` : ''}
        <p class="small muted" data-asr-note role="status"${attr('hidden', !asrNote())}>${asrNote()}</p>
        ${w.extractError ? V.callout(w.extractError, { icon: 'alert', tone: 'warn' }) : ''}
      </div>` : ''}
      <details class="dict-new__fallback" data-sub-fallback${attr('open', openFallback)}>
        <summary>Nạp tệp phụ đề hoặc dán lời thoại thủ công (dự phòng)</summary>
        <div class="stack-sm dict-new__fallback-body">
          <label class="dropzone" data-drop="sub">${TA.icon('upload')}
            <span><b>Kéo thả tệp phụ đề vào đây</b> hoặc bấm để chọn · SRT, VTT, ASS, TTML, SBV, json3, srv3, Whisper JSON, LRC, SAMI, MicroDVD</span>
            <input type="file" class="sr-only" accept="${SUB_ACCEPT}" data-sub-input></label>
          ${yt ? html`<p class="small muted dict-new__yt-howto">${TA.icon('info')}<span>Lời thoại của video YouTube: trên trang video, mở phần mô tả, bấm <b>Hiện bản chép lời</b> (Show transcript), bôi đen cả bảng (mốc và chữ), <kbd>Ctrl</kbd> <kbd>C</kbd> rồi dán vào ô dưới. Tiêu đề chương lẫn trong bảng thì xoá đi trước khi dán. Có tệp SRT, VTT thì kéo thả vào ô trên.</span></p>` : ''}
          <div class="field">
            <label class="field__label" for="dn-paste">Hoặc dán phụ đề, lời thoại</label>
            <textarea class="input notranslate" id="dn-paste" rows="5" data-paste lang="en" ${quiet()} placeholder="Dán nội dung tệp SRT, VTT…, bảng &quot;Show transcript&quot; của YouTube (0:12 chữ), hoặc lời thoại thường (chia theo độ dài chữ trên thời lượng tệp)">${w.pasteText}</textarea>
            <div class="row-wrap" style="margin-top:6px"><button type="button" class="btn btn--sm" data-use-paste>Dùng chữ đã dán</button></div>
          </div>
        </div>
      </details>
      ${w.subError ? V.callout(w.subError, { icon: 'alert', tone: 'warn' }) : ''}
      ${subInfo()}
      ${w.sub ? optsForm() : ''}
      ${L ? cuePreview(L) : ''}
      ${nav(1, { n: 3, ok: hasSegments(), label: 'Tiếp: chọn đoạn ' })}
    </section>`;
  }

  const flagText = (code) => (S.FLAG_TEXT && S.FLAG_TEXT[code]) || code;
  function sentenceRow(set, s, j) {
    const w = st();
    const key = `${set.k}:${j}`;
    const edited = w.edits.has(S.segKey(s));
    const editing = w.editing === key;
    const flags = (s.flags || []).filter((f) => f !== 'gap');
    return html`<li class="dict-new__sent">
      <span class="dict-time num">${clock(s.start)}</span>
      <div class="dict-new__sent-text">
        ${editing ? html`<label class="sr-only" for="dn-edit-${set.k}-${j}">Sửa chữ câu ${j + 1}</label>
          <textarea id="dn-edit-${set.k}-${j}" class="input notranslate" rows="2" lang="en" ${quiet()} data-edit-input="${key}">${shownText(s)}</textarea>
          <div class="row-wrap" style="margin-top:6px">
            <button type="button" class="btn btn--sm btn--primary" data-edit-save="${key}">Lưu chữ sửa</button>
            <button type="button" class="btn btn--sm btn--ghost" data-edit-cancel>Huỷ</button>
            ${edited ? html`<button type="button" class="btn btn--sm btn--ghost" data-edit-reset="${key}">Dùng lại bản gốc</button>` : ''}
          </div>
          <p class="xs muted">Bản gốc giữ nguyên: <span lang="en">${s.text}</span></p>`
      : html`<span lang="en">${s.speaker ? html`<span class="dict-speaker">${s.speaker}</span> ` : ''}${shownText(s)}</span>
          ${edited ? html` <span class="chip chip--outline xs">đã sửa chữ</span>` : ''}
          ${flags.map((f) => html` <span class="chip chip--warn xs dict-new__flag">${flagText(f)}</span>`)}`}
      </div>
      ${editing ? '' : html`<div class="dict-new__sent-actions">
        <button type="button" class="btn btn--sm btn--ghost" data-play-sent="${key}" aria-label="Nghe câu ${j + 1}">${TA.icon('play')}Nghe</button>
        <button type="button" class="btn btn--sm btn--ghost" data-edit-sent="${key}" aria-label="Sửa chữ câu ${j + 1}">${TA.icon('pen')}Sửa</button>
        ${set.from + j + 1 < w.analysis.segments.length ? html`<button type="button" class="btn btn--sm btn--ghost" data-join-sent="${key}" title="Gộp với câu sau" aria-label="Gộp câu ${j + 1} với câu sau">${TA.icon('chevron-down')}Gộp</button>` : ''}
        ${w.analysis.segments.length > 1 ? html`<button type="button" class="btn btn--sm btn--ghost" data-drop-sent="${key}" title="Bỏ câu này" aria-label="Bỏ câu ${j + 1}">${TA.icon('trash')}Bỏ</button>` : ''}
      </div>`}
    </li>`;
  }

  function groupCard(set) {
    const w = st();
    const on = w.selected.has(set.k);
    const open = w.open.has(set.k);
    const flags = set.segments.reduce((n, s) => n + (s.flags || []).filter((f) => f !== 'gap').length, 0);
    const d = set.difficulty || {};
    return html`<article class="dict-new__group${on ? ' is-on' : ''}">
      <div class="dict-new__group-head">
        <label class="check"><input type="checkbox" data-pick="${set.k}"${attr('checked', on)}> <b>${set.title}</b></label>
        <span class="row-wrap xs muted">
          <span>${set.count} câu</span>${Number.isFinite(set.seconds) ? html`<span>· ${dur(set.seconds)}</span>` : ''}
          ${d.label ? html`<span class="chip chip--outline xs" title="${d.wps != null ? `${vi(d.wps)} từ/giây` : ''}">${LEVEL[d.label]}</span>` : ''}
          ${flags ? html`<span class="chip chip--warn xs">${flags} cờ</span>` : ''}
        </span>
        <button type="button" class="btn btn--ghost btn--sm" data-toggle-group="${set.k}" aria-expanded="${open}">${open ? 'Ẩn câu' : 'Xem câu'}</button>
      </div>
      ${open ? html`<ol class="dict-new__sents" aria-label="Các câu của ${set.title}">${set.segments.map((s, j) => sentenceRow(set, s, j))}</ol>` : ''}
    </article>`;
  }

  function chooseStep() {
    const w = st();
    const a = w.analysis;
    const total = a ? a.segments.length : 0;
    const m = w.media;
    const flagged = a ? a.flags.filter((f) => f.code !== 'gap').length : 0;
    return html`<section class="card dict-new__card" aria-labelledby="dn-h3">
      <div class="card__head"><h2 class="card__title" id="dn-h3">${TA.icon('list')}3. Chọn đoạn muốn chép</h2></div>
      ${a ? html`<p class="small">${total} câu trong ${a.sets.length} nhóm${a.dropped.length ? ` · bỏ ${a.dropped.length} câu dưới 3 từ` : ''}${m && m.duration ? ` · tệp dài ${dur(m.duration)}` : ''}${flagged ? ` · ${flagged} cờ cần xem` : ''}. Chọn nhóm cần chép; bấm "Xem câu" để nghe thử, sửa chữ, gộp câu bị cắt đôi hoặc bỏ câu thừa.</p>` : ''}
      <div class="row-wrap dict-new__tools">
        <button type="button" class="btn btn--sm" data-pick-all="1">Chọn hết</button>
        <button type="button" class="btn btn--sm btn--ghost" data-pick-all="0">Bỏ chọn</button>
        ${w.fixes.length ? html`<button type="button" class="btn btn--sm btn--ghost" data-fix-undo>${TA.icon('undo')}Hoàn tác gộp, bỏ câu (${w.fixes.length})</button>` : ''}
        <span class="spacer"></span>
        <span class="xs muted" id="dn-shift-label">Phụ đề lệch so với tiếng?</span>
        <span class="row-wrap" role="group" aria-labelledby="dn-shift-label">
          ${[-0.5, -0.1, 0.1, 0.5].map((d) => html`<button type="button" class="btn btn--sm btn--ghost" data-nudge="${d}" title="Dịch mọi mốc ${d < 0 ? 'sớm hơn' : 'muộn hơn'} ${vi(Math.abs(d))} giây">${d > 0 ? '+' : '−'}${vi(Math.abs(d))} s</button>`)}
        </span>
        <span class="xs muted num">${w.opts.offset ? `lệch ${w.opts.offset > 0 ? '+' : '−'}${vi(Math.abs(w.opts.offset))} s` : 'chưa lệch'}</span>
      </div>
      ${isYt() ? ytPreviewBox() : html`<div class="dict-new__preview${m && m.kind === 'video' ? ' is-video' : ''}" data-preview></div>`}
      <div class="stack-sm">${a ? a.sets.map(groupCard) : ''}</div>
      ${nav(2, { n: 4, ok: w.selected.size > 0, label: `Tiếp: đặt tên (${w.selected.size} nhóm) ` })}
    </section>`;
  }

  function sessionOptions(state) {
    const w = st();
    const list = U.sortBy(TA.sessions.sorted(state), (s) => s.date, -1).slice(0, 40);
    return html`<option value=""${attr('selected', !w.sessionId)}>Không gắn buổi học</option>${list.map((s) => html`<option value="${s.id}"${attr('selected', w.sessionId === s.id)}>${U.fmtDate(s.date, 'short')} · ${TA.sessions.label(state, s)}</option>`)}`;
  }

  /** Chọn cách xếp khi có từ 2 nhóm. */
  function packFields(items, how) {
    const w = st();
    if (items.length < 2) return '';
    const total = items.reduce((n, it) => n + it.segments.length, 0);
    return html`<fieldset class="dict-new__pack"><legend class="field__label">Xếp ${items.length} nhóm đã chọn</legend>
      <label class="check"><input type="checkbox" data-pack="cluster"${attr('checked', how === 'cluster')}${attr('disabled', how === 'one' || !!w.busy)}><span>Tạo cụm cho các nhóm đã chọn<span class="xs muted">Mỗi nhóm một bài, chép xong bài này có nút sang bài sau.</span></span></label>
      <label class="check"><input type="checkbox" data-pack="one"${attr('checked', how === 'one')}${attr('disabled', total > MAX_ONE || !!w.busy)}><span>Cả video trong 1 bài<span class="xs muted">${total > MAX_ONE ? `Một bài chứa tối đa ${MAX_ONE} câu, bạn đang chọn ${total} câu.` : 'Các nhóm đã chọn thành các phần của một bài, tách lại được sau này.'}</span></span></label>
    </fieldset>`;
  }

  function createStep(ctx) {
    const w = st();
    const items = plan();
    const how = packing(items);
    const n = how === 'one' ? 1 : items.length;
    const sentences = items.reduce((x, it) => x + it.segments.length, 0);
    const server = deps.server();
    const busy = w.busy;
    return html`<section class="card dict-new__card" aria-labelledby="dn-h4">
      <div class="card__head"><h2 class="card__title" id="dn-h4">${TA.icon('check')}4. Đặt tên và tạo bài</h2></div>
      <div class="field">
        <label class="field__label" for="dn-title">Tên bài</label>
        <input class="input" id="dn-title" type="text" maxlength="100" data-title value="${baseTitle()}" autocomplete="off">
        <p class="xs muted">${how === 'one' ? `Một bài gồm ${items.length} phần.` : n > 1 ? `Mỗi nhóm một bài: “${baseTitle()} · phần 1/${w.analysis.sets.length}”…` : 'Một bài chép.'}</p>
      </div>
      <div class="field">
        <label class="field__label" for="dn-session">Gắn vào buổi học (tuỳ chọn)</label>
        <select class="input" id="dn-session" data-session>${sessionOptions(ctx.state)}</select>
      </div>
      ${packFields(items, how)}
      <p class="small">Sẽ tạo <strong>${n} bài chép</strong> (${sentences} câu) từ <span class="truncate">${w.media.name}</span>${items.reduce((x, it) => x + Object.keys(it.overrides).length, 0) ? `, ${items.reduce((x, it) => x + Object.keys(it.overrides).length, 0)} câu có chữ bạn sửa (bản gốc vẫn giữ)` : ''}.</p>
      ${w.error ? V.callout(w.error, { icon: 'alert', tone: 'warn' }) : ''}
      ${busy ? html`<div data-progress>${V.meter(busy.loaded, busy.total || 1, { thin: true, label: busy.what === 'assist' ? 'Tiến độ gửi cho trợ lý' : 'Tiến độ lưu tệp' })}
        <p class="xs muted" style="margin-top:6px"><span data-progress-text>${busy.what === 'assist' ? 'Đang gửi cho trợ lý…' : 'Đang lưu tệp…'}</span>
        ${busy.ctrl ? html` <button type="button" class="btn btn--ghost btn--sm" data-action="cancel">Huỷ</button>` : ''}</p></div>` : ''}
      <div class="row-wrap" style="margin-top:6px">
        <button type="button" class="btn btn--primary btn--lg" data-action="create"${attr('disabled', !!busy || !items.length)} data-autofocus>${TA.icon('check')}Tạo ${n} bài chép</button>
        <button type="button" class="btn btn--ghost" data-step="3"${attr('disabled', !!busy)}>${TA.icon('chevron-left')}Quay lại</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn--ghost btn--sm" data-action="reset"${attr('disabled', !!busy)}>Bắt đầu lại</button>
      </div>
      ${server ? html`<div class="dict-new__assist">
        <h3 class="section-title">${TA.icon('spark')}Nhờ trợ lý làm giàu</h3>
        <p class="small muted">Trợ lý AI thêm tóm tắt, câu trọng tâm, chú giải và từ vựng từ chính phụ đề. Nhịp chép ${isYt() ? 'mã video, lời thoại bạn dán (không có video)' : 'video, phụ đề gốc'} và các câu đã tách vào <code>content/_inbox/&lt;ngày&gt;/</code> trên máy này (không gửi lên mạng); trợ lý tạo bài trong buổi học, nên không cần bấm Tạo bài ở trên (sẽ trùng).</p>
        ${w.assist ? html`<div role="status">${V.callout(html`Đã gửi ${w.assist.names.length} tệp vào <code>content/_inbox/${w.assist.date}/</code>. Mở trợ lý AI trong thư mục Nhịp rồi gửi lời nhắn này:`, { icon: 'check' })}
          <pre class="prompt-box" data-prompt>${w.assist.prompt}</pre>
          <div class="row-wrap"><button type="button" class="btn btn--primary btn--sm" data-copy>${TA.icon('copy')}Sao chép lời nhắn</button></div>
          <p class="xs muted">Claude Code: gõ <code>/them-bai-hoc</code> là đủ (hộp thư có gói chép chính tả).</p></div>`
          : html`<button type="button" class="btn" data-action="assist"${attr('disabled', !!busy || !items.length)}>${TA.icon('upload')}${isYt() ? 'Gửi mã video, lời thoại cho trợ lý' : 'Gửi video, phụ đề cho trợ lý'}</button>`}
      </div>` : ''}
    </section>`;
  }

  function page(ctx) {
    const w = st();
    const step = effStep();
    const body = step === 4 ? createStep(ctx) : step === 3 ? chooseStep() : step === 2 ? subtitleStep() : mediaStep();
    return html`
      <nav class="crumbs"><a href="#/dictation">Chép chính tả</a>${TA.icon('chevron-right')}<span>Từ video và phụ đề</span></nav>
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Chép chính tả từ video</h1>
          <p class="page-lede">Chọn video hoặc âm thanh, rồi phụ đề. Nhịp tách câu, bạn chọn đoạn muốn chép.</p>
        </div>
      </header>
      ${stepper()}
      <div class="dict-new">${body}</div>`;
  }

  // ---------- Gắn sự kiện ----------
  function formPatch(form) {
    const v = TA.ui && TA.ui.formValues ? TA.ui.formValues(form) : {};
    return {
      merge: !!v.merge, dropSound: !!v.dropSound, speakers: !!v.speakers, dropShort: !!v.dropShort,
      group: v.group, ...('maxWords' in v ? { maxWords: v.maxWords } : {}), offset: v.offset,
      ...('fps' in v ? { fps: v.fps } : {}), encoding: v.encoding || '',
    };
  }

  function wireDrop(root, kind, onFiles) {
    const zone = root.querySelector(`[data-drop="${kind}"]`);
    if (!zone) return;
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('is-over'); onFiles([...(e.dataTransfer ? e.dataTransfer.files : [])]); });
  }

  const find = (key) => {
    const [k, j] = String(key).split(':').map(Number);
    const set = st().analysis && st().analysis.sets.find((s) => s.k === k);
    return set ? { set, s: set.segments[j] } : { set: null, s: null };
  };

  TA.registry.page({
    id: 'dictation-new', path: '/dictation/new', order: 90,
    title: 'Chép chính tả từ video',
    render: page,
    mount(root, ctx) {
      live = { root, ctx };
      ctx.cleanup(() => { if (live && live.root === root) live = null; });
      const w = st();
      if (w.asr === undefined && effStep() === 2 && deps.server() && !isYt()) { w.asr = null; checkAsr(); }
      if (ctx.query && ctx.query.session && !w.sessionId && TA.sessions.get(ctx.state, ctx.query.session)) w.sessionId = ctx.query.session;
      // Phần tử nghe thử gắn vào khung của lần vẽ này (tạo lại URL khi quay lại trang); YouTube: trình phát nhúng, đỗ ngoài vùng
      // trang trước lần vẽ sau để iframe không tải lại
      const box = root.querySelector('[data-preview]');
      if (box && w.media) {
        if (isYt()) { const y = ytPreview(); if (y) y.attach(box); } else { const el = previewEl(); if (el && el.parentNode !== box) box.appendChild(el); }
      }
      ctx.cleanup(() => { if (pv.yt) pv.yt.park(); });
      ctx.on('click', '[data-src]', (e, b) => setSource(b.dataset.src));
      ctx.on('input', '[data-yt-input]', (e, el) => {
        st().ytInput = el.value;
        const id = D.youtubeId(el.value);
        const cur = st().media;
        if (id && !(cur && cur.kind === 'youtube' && cur.videoId === id)) setYoutube(el.value);
      });
      ctx.on('keydown', '[data-yt-input]', (e, el) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); setYoutube(el.value); } });
      ctx.on('click', '[data-yt-use]', () => { const t = root.querySelector('[data-yt-input]'); setYoutube(t ? t.value : st().ytInput); });
      ctx.on('click', '[data-yt-sub-install]', () => installYoutube());
      ctx.on('click', '[data-yt-sub-refetch]', () => fetchYoutubeSubtitles());
      ctx.on('click', '[data-yt-track]', (e, b) => fetchYoutubeSubtitles({ lang: b.dataset.ytTrackLang || '', kind: b.dataset.ytTrackKind || '' }));
      ctx.on('click', '[data-yt-use-manual]', () => {
        const manual = (st().ytTracks || []).find((t) => t && t.kind === 'manual');
        if (manual) fetchYoutubeSubtitles({ lang: manual.lang || '', kind: 'manual' });
      });
      ctx.on('change', '[data-sub-quality]', (e, el) => {
        st().extractQuality = normQuality(el && el.value);
      });
      ctx.on('click', '[data-sub-extract]', () => {
        const q = root.querySelector('[data-sub-quality]');
        extractSubtitles({ quality: normQuality((q && q.value) || st().extractQuality) });
      });
      ctx.on('click', '[data-sub-extract-whisper]', () => {
        const q = root.querySelector('[data-sub-quality]');
        extractSubtitles({ mode: 'whisper', quality: normQuality((q && q.value) || st().extractQuality) });
      });
      ctx.on('toggle', '[data-sub-fallback]', (e, el) => { st().subFallbackOpen = !!el.open; }, true);
      ctx.on('click', '[data-yt-consent]', () => { if (YT()) YT().setConsent(true); refresh(); });
      ctx.on('click', '[data-yt-retry]', () => { if (pv.yt) pv.yt.retry(); });

      ctx.on('click', '[data-step]', (e, b) => go(Number(b.dataset.step)));
      ctx.on('change', '[data-media-input]', (e, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) setMedia(f); });
      ctx.on('change', '[data-sub-input]', (e, el) => { const f = el.files && el.files[0]; el.value = ''; if (f) setSubtitleFile(f); });
      wireDrop(root, 'media', (files) => { if (files[0]) setMedia(files[0]); });
      wireDrop(root, 'sub', (files) => { if (files[0]) setSubtitleFile(files[0]); });
      ctx.on('input', '[data-paste]', (e, el) => { st().pasteText = el.value; });
      ctx.on('click', '[data-use-paste]', () => { const t = root.querySelector('[data-paste]'); setSubtitleText(t ? t.value : st().pasteText); });
      ctx.on('change', '[data-opts]', (e, form) => setOptions(formPatch(form)));
      ctx.on('click', '[data-nudge]', (e, b) => setOptions({ offset: Math.round(((Number(st().opts.offset) || 0) + Number(b.dataset.nudge)) * 1000) / 1000 }));
      ctx.on('change', '[data-pick]', (e, el) => pickGroup(Number(el.dataset.pick), el.checked));
      ctx.on('click', '[data-pick-all]', (e, b) => pickAll(b.dataset.pickAll === '1'));
      ctx.on('click', '[data-toggle-group]', (e, b) => { const k = Number(b.dataset.toggleGroup); const o = st().open; if (o.has(k)) o.delete(k); else o.add(k); refresh(); });
      ctx.on('click', '[data-play-sent]', (e, b) => { const { s } = find(b.dataset.playSent); if (s) playRange(s.start, s.end, 1); });
      ctx.on('click', '[data-edit-sent]', (e, b) => {
        st().editing = b.dataset.editSent;
        refresh();
        const t = live && live.root && live.root.querySelector(`[data-edit-input="${st().editing}"]`);
        if (t) t.focus();
      });
      ctx.on('click', '[data-join-sent]', (e, b) => { const { set, s } = find(b.dataset.joinSent); if (s) joinNext(set.from + s.i); });
      ctx.on('click', '[data-drop-sent]', (e, b) => { const { set, s } = find(b.dataset.dropSent); if (s) dropSentence(set.from + s.i); });
      ctx.on('click', '[data-fix-undo]', () => undoFix());
      ctx.on('click', '[data-edit-cancel]', () => { st().editing = null; refresh(); });
      ctx.on('click', '[data-edit-save]', (e, b) => {
        const { s } = find(b.dataset.editSave);
        const t = root.querySelector(`[data-edit-input="${b.dataset.editSave}"]`);
        if (s && t) editText(s, t.value);
      });
      ctx.on('click', '[data-edit-reset]', (e, b) => {
        const { s } = find(b.dataset.editReset);
        if (!s) return;
        const old = st().edits.get(S.segKey(s));
        editText(s, '');
        if (old) TA.ui.toast('Đã dùng lại chữ gốc', { type: 'info', action: { label: 'Hoàn tác', run: () => editText(s, old) } });
      });
      ctx.on('input', '[data-title]', (e, el) => { st().title = el.value; });
      ctx.on('change', '[data-session]', (e, el) => { st().sessionId = el.value; });
      ctx.on('change', '[data-pack]', (e, el) => { st()[el.dataset.pack === 'one' ? 'oneLesson' : 'cluster'] = el.checked; refresh(); });
      ctx.on('click', '[data-action="create"]', () => create());
      ctx.on('click', '[data-action="assist"]', () => sendToAssistant());
      ctx.on('click', '[data-action="cancel"]', () => { const b = st().busy; if (b && b.ctrl) b.ctrl.abort(); });
      ctx.on('click', '[data-action="reset"]', async () => {
        const ok = TA.ui && TA.ui.confirm ? await TA.ui.confirm({ title: 'Bắt đầu lại?', message: 'Tệp và lựa chọn đang giữ trên trang này sẽ bỏ (tệp gốc của bạn không bị xoá).', confirmLabel: 'Bắt đầu lại' }) : true;
        if (ok) reset();
      });
      ctx.on('click', '[data-copy]', async () => {
        const p = root.querySelector('[data-prompt]');
        try { await navigator.clipboard.writeText(p ? p.textContent : ''); toast('Đã sao chép lời nhắn'); } catch { toast('Không sao chép được: hãy bôi đen lời nhắn và nhấn Ctrl C', { type: 'error' }); }
      });
    },
    unmount() {
      dropPreview();   // trả URL của tệp đã chọn; File vẫn giữ trong trạng thái, quay lại trang thì tạo lại
    },
  });

  TA.registry.command({
    id: 'dictation-new', label: 'Chép chính tả từ video và phụ đề', icon: 'headphones', group: 'Đi tới', order: 22,
    keywords: 'chep chinh ta video phu de srt vtt tao bai youtube subtitle dictation',
    run() { goTo('/dictation/new'); },
  });

  /** Cho kiểm thử (tools/tests/dictation-import.test.mjs) và các trang khác. */
  TA.dictationNew = {
    deps, state: st, reset, setMedia, setSource, setYoutube, fetchYoutubeSubtitles, extractSubtitles, installYoutube,
    setSubtitleFile, setSubtitleText, setOptions, analyze, pickGroup, pickAll, editText, joinNext, dropSentence, undoFix, checkAsr,
    plan, create, sendToAssistant, go, canGo, playRange, preview: pv, titleFromName, convertAdvice, MEDIA_EXT, GROUP_SIZES, MAX_WORDS_OPTIONS,
  };
})(window.TA);
