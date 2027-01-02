/** Nghe chép chính tả (#/dictation, #/dictation/:id): giữ nguyên chữ gốc, mọi chỉnh sửa mốc/chữ vào overrides. */
(function (TA) {
  'use strict';

  const { html, raw, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const E = TA.dictation;
  const D = TA.dictations;

  const announce = (t) => TA.ui && TA.ui.announce && TA.ui.announce(t);
  const toast = (m, o) => TA.ui && TA.ui.toast && TA.ui.toast(m, o);
  const SPEEDS = [0.6, 0.8, 1, 1.2];
  const fmtSpeed = (x) => `${String(x).replace('.', ',')}×`;
  const pct = (x) => Math.round((Number(x) || 0) * 100);
  const MAX_REQUEUE = 4;

  // Lá chắn tiện ích: báo trình duyệt, bộ dịch trang, trình quản lý mật khẩu và các tiện ích sửa lỗi đừng chen vào chỗ đang chép.
  // Chỉ là lời đề nghị: trang web không có quyền tắt tiện ích (màn giới thiệu nói rõ, focusTip).
  const QUIET = 'translate="no" spellcheck="false" autocorrect="off" autocapitalize="off" data-gramm="false" data-gramm_editor="false" data-enable-grammarly="false" data-lt-active="false" data-lpignore="true" data-1p-ignore data-bwignore="true" data-form-type="other"';
  const shield = { box: raw(QUIET), input: raw(`${QUIET} autocomplete="off" aria-autocomplete="none"`) };   // đi kèm class "notranslate"

  /** Lựa chọn nhỏ của máy này (localStorage có thể bị chặn). */
  const local = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* bộ nhớ trình duyệt bị chặn */ } },
  };
  const AUTO_KEY = 'nhip-toeic:dictation-auto-next', TIP_KEY = 'nhip-toeic:dictation-focus-tip', SUGGEST_KEY = 'nhip-toeic:dictation-suggest-off';
  const MASK_KEY = 'nhip-toeic:dictation-cc-mask';
  const AUTO_WAIT = 3000;   // ms: đếm ngược trước khi tự sang bài tiếp trong cụm

  /** Lượt chép đang mở (một bài một lúc); null ở màn giới thiệu. */
  let run = null;

  // ---------- Dải che phụ đề YouTube, dò tiện ích ----------
  let maskChoice = null;   // lựa chọn trong phiên: localStorage bị chặn thì nút vẫn bật, tắt được
  const maskWanted = () => maskChoice ?? local.get(MASK_KEY) === '1';
  /** Chỉ che khi đang chép một câu YouTube chưa kiểm tra. */
  const maskActive = (rec) => !!(run && run.id === rec.id && run.phase === 'seg' && !run.checked && isYoutube(rec) && maskWanted());
  const syncMask = (rec) => { if (player.yt) player.yt.setMask(maskActive(rec)); };

  /** Dấu vết các tiện ích hay gặp để lại trong trang. Tiện ích không để lại dấu vết thì không dò được. */
  const MARKERS = [
    ['Grammarly', 'grammarly-desktop-integration, [data-grammarly-shadow-root]'],
    ['LanguageTool', 'lt-mirror, lt-highlighter'],
    ['Google Dịch', '.translated-ltr, .translated-rtl, .goog-te-banner-frame, #goog-te-banner-frame, #google_translate_element'],
    ['eJOY', '[id^="ejoy" i], [class^="ejoy" i], [class*=" ejoy" i]'],   // tên bắt đầu bằng "ejoy", không nhận chuỗi con giữa từ
    ['Language Reactor', '.lln-subs-wrap'],
    ['Immersive Translate', '[data-immersive-translate-walked]'],
  ];
  /** Tên các tiện ích có dấu vết trong tài liệu. Chỉ đọc, không gỡ hay sửa gì của tiện ích. */
  function detectInterference(doc = document) {
    if (!doc || typeof doc.querySelector !== 'function') return [];
    return MARKERS.filter(([, sel]) => { try { return !!doc.querySelector(sel); } catch { return false; } }).map(([name]) => name);
  }
  const DETECT_LATE = 1500;      // ms: tiện ích thường chèn sau khi trang vẽ xong
  const quieted = new Set();     // tên đã bấm ẩn trong phiên này; tiện ích khác xuất hiện thì vẫn báo
  function interferenceBadge(names) {
    if (!names.length) return '';
    return html`<span class="dict-shield__text">${TA.icon('alert')}<span>Tiện ích đang chạy: ${names.join(', ')}</span></span>
      <button type="button" class="link-btn dict-shield__btn" data-shield-tip>Cách tắt</button>
      <button type="button" class="link-btn dict-shield__btn" data-shield-off aria-label="Ẩn thông báo tiện ích">${TA.icon('x')}</button>`;
  }

  // ---------- Cài đặt (settings.dictation) và tỉ lệ điền khuyết (máy này) ----------
  const RATIO_KEY = 'nhip-toeic:dictation-ratio';
  function clozeRatio() {
    try { return localStorage.getItem(RATIO_KEY) === '0.5' ? 0.5 : 0.25; } catch { return 0.25; }
  }
  function saveRatio(r) { try { localStorage.setItem(RATIO_KEY, String(r)); } catch { /* bộ nhớ trình duyệt bị chặn */ } }
  const settingsOf = (state) => ({ speed: 1, mode: 'full', hints: true, showVideo: false, ...((state && state.settings && state.settings.dictation) || {}) });
  function saveSettings(patch) {
    TA.store.update((s) => { s.settings.dictation = { ...settingsOf(s), ...patch }; }, { quiet: true });
  }

  // ---------- Bài, câu ----------
  const segList = (rec) => (rec && Array.isArray(rec.segments) ? rec.segments : []);
  const segOf = (rec, i) => segList(rec).find((s) => s.i === Number(i)) || null;
  const eff = (rec, i) => { const s = segOf(rec, i); return s ? E.effective(rec, s) : null; };
  const isTts = (rec) => rec.media && rec.media.kind === 'tts';
  const isVideo = (rec) => rec.media && rec.media.kind === 'video';
  /** Bài YouTube nhúng (media.videoId): người học tạo (source.kind 'youtube') hoặc tài liệu lớp ("source": "youtube"). */
  const isYoutube = (rec) => !!(rec && rec.media && rec.media.videoId);
  /** Video là tệp (tai-lieu/, kho tệp): hình ẩn được, có phụ đề <track>. Video YouTube luôn hiện hình. */
  const isFileVideo = (rec) => isVideo(rec) && !isYoutube(rec);
  const mediaLabel = (rec) => (isTts(rec) ? 'Giọng máy' : isYoutube(rec) ? 'YouTube' : isVideo(rec) ? 'Video' : 'Âm thanh');
  /** Nhúng YouTube được không: { ok, reason: 'file' (mở bằng index.html) | 'consent' (chưa đồng ý) }. */
  const youtubeCan = (state) => (TA.dictationYoutube ? TA.dictationYoutube.canEmbed(state || TA.store.get()) : { ok: false, reason: 'file' });
  /** Phát được: tệp trong tai-lieu/ (hoặc tệp mẫu), kho tệp, giọng máy; YouTube khi mở bằng Nhip.cmd và người học đã đồng ý. */
  function playable(rec) {
    if (isTts(rec)) return !!(TA.speech && TA.speech.canSpeak && TA.speech.canSpeak());
    if (isYoutube(rec)) return youtubeCan().ok;
    return !!(rec.media && (rec.media.path || rec.media.fileId));
  }
  /** Có tệp để phát (tai-lieu/, kho tệp). */
  const hasFile = (rec) => !isTts(rec) && !!(rec.media && (rec.media.path || rec.media.fileId));
  /** Có mốc thời gian theo tệp hoặc video YouTube: được "Đánh dấu câu", chỉnh mốc. */
  const timedMedia = (rec) => hasFile(rec) || isYoutube(rec);
  const lowConfidence = (rec) => !isTts(rec) && segList(rec).some((s) => typeof s.confidence === 'number' && s.confidence < 0.5 && !(rec.overrides && rec.overrides[s.i] && (rec.overrides[s.i].start != null || rec.overrides[s.i].end != null)));
  const dueOf = (state, rec) => D.dueSegments(state).filter((x) => x.dictation.id === rec.id).map((x) => x.i);
  const sessionOf = (state, rec) => (rec.sessionId ? TA.sessions.get(state, rec.sessionId) : null);
  const backHref = (state, rec) => { const s = sessionOf(state, rec); return s ? `#/session/${s.id}?tab=dictation` : '#/dictation'; };

  // ---------- Trình phát: một phần tử <audio>/<video> dùng lại qua các lần vẽ (mount gắn vào [data-player]) ----------
  // Bài YouTube: bộ điều khiển trình phát nhúng (yt, js/features/dictation-youtube.js) thay cho phần tử; cùng các hàm play, playAll,
  // halt, attach, dispose; media() cho thời gian hiện tại (màn Đánh dấu câu, lùi 2 giây) của cả hai loại.
  const player = {
    el: null, key: '', seq: 0, timer: 0, vfc: 0, onTU: null, playing: false, loopActive: false, listeners: new Set(),
    ready: null, blobUrl: '', track: null, trackUrl: '', captions: false, yt: null,
    range: null, own: false,   // range: { from, stopAt, rate } của câu đang chép; own: tệp đang phát theo lệnh của Nhịp
    ensure(rec) {
      if (rec && isYoutube(rec)) return this.ensureYoutube(rec);
      if (this.yt) this.dropYoutube();
      if (!rec || !hasFile(rec) || typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
      const tag = isVideo(rec) ? 'video' : 'audio';
      const key = `${tag}|${rec.media.path || `file:${rec.media.fileId}`}`;
      if (this.el && this.key === key) return this.el;
      this.dispose();
      const el = document.createElement(tag);
      el.preload = tag === 'video' ? 'metadata' : 'auto';   // video: chỉ siêu dữ liệu, tua tới câu bằng Range (không tải cả phim)
      el.className = 'dict-media';
      el.setAttribute('playsinline', '');
      el.preservesPitch = true; el.mozPreservesPitch = true; el.webkitPreservesPitch = true;
      for (const [k, v] of [['disablepictureinpicture', ''], ['disableremoteplayback', ''], ['controlslist', 'nodownload noplaybackrate']]) el.setAttribute(k, v);
      el.disablePictureInPicture = true; el.disableRemotePlayback = true;
      // Phụ đề nhúng trong tệp (MP4, MKV) lộ đáp án: tắt khi có siêu dữ liệu, khi trình duyệt thêm track, khi ai đó bật lại
      el.addEventListener('loadedmetadata', () => this.hideAllTracks(el));
      const tracks = el.textTracks;
      if (tracks) {
        const hide = () => this.hideAllTracks(el);
        if (typeof tracks.addEventListener === 'function') { tracks.addEventListener('addtrack', hide); tracks.addEventListener('change', hide); } else tracks.onaddtrack = hide;
      }
      el.addEventListener('error', () => this.emit('error'));
      el.addEventListener('play', () => this.adopt(el));
      this.el = el;
      this.key = key;
      this.ready = rec.media.path ? null : this.attachFile(rec, el);
      if (rec.media.path) el.src = rec.media.path;
      return el;
    },
    /**
     * Bài YouTube: bộ điều khiển trình phát nhúng của video (dùng lại khi cùng video); null khi không nhúng được (mở bằng index.html,
     * chưa đồng ý). Iframe chỉ được tạo khi attach(box) lần đầu.
     */
    ensureYoutube(rec) {
      if (this.el) { this.halt(); this.disposeFile(); }
      const Y = TA.dictationYoutube;
      if (!Y || !youtubeCan().ok) { this.dropYoutube(); return null; }
      if (this.yt && this.yt.videoId === rec.media.videoId && !this.yt.destroyed()) return this.yt;
      this.dropYoutube();
      this.yt = Y.create(rec.media.videoId, { onEvent: (kind) => this.youtubeEvent(kind) });
      if (this.yt) this.yt.setRange(this.range);
      return this.yt;
    },
    youtubeEvent(kind) {
      if (kind === 'play') { this.playing = true; this.emit('play'); } else if (kind === 'stop' && this.playing) { this.playing = false; this.emit('stop'); }
    },
    /** Gỡ trình phát YouTube (listener message, hẹn giờ, iframe). */
    dropYoutube() {
      const y = this.yt;
      this.yt = null;
      if (y) y.destroy();
    },
    /** Trước khi trang vẽ lại: giữ iframe YouTube ngoài vùng trang (không tải lại); tệp <audio>/<video> không cần. */
    park() { if (this.yt) this.yt.park(); },
    /** Nút "Thử lại" dưới khung YouTube. */
    retry() { return this.yt ? this.yt.retry() : false; },
    /** Thời gian hiện tại, tạm dừng, thời lượng, sự kiện timeupdate: phần tử <audio>/<video>, hoặc giao diện tương tự của YouTube. */
    media() { return this.el || (this.yt ? this.yt.media : null); },
    /** Gắn nguồn từ /api/files/<id> (máy chủ) hoặc IndexedDB (file://); không đặt type để trình duyệt tự nhận định dạng. */
    async attachFile(rec, el) {
      const id = rec.media.fileId;
      if (TA.storage && TA.storage.mode === 'server') { el.src = `/api/files/${encodeURIComponent(id)}`; return true; }
      let url = null;
      try { url = TA.storage && TA.storage.files ? await TA.storage.files.objectURL(id) : null; } catch { url = null; }
      if (this.el !== el) { if (url) { try { URL.revokeObjectURL(url); } catch { /* bỏ qua */ } } return false; }   // đã đổi bài trong lúc chờ
      if (!url) { this.emit('error'); return false; }
      this.blobUrl = url;
      el.src = url;
      return true;
    },
    /** Tắt mọi track phụ đề của tệp, trừ phụ đề của Nhịp đang được phép hiện (câu đã kiểm tra). */
    hideAllTracks(el) {
      const list = el && el.textTracks;
      if (!list) return;
      const own = this.captions && this.track ? this.track.track : null;
      for (let i = 0; i < list.length; i++) if (list[i] && list[i] !== own && list[i].mode !== 'disabled') list[i].mode = 'disabled';
    },
    /** Phụ đề WebVTT dựng từ các câu (chữ đã sửa, mốc đã chỉnh): bật khi người học đã kiểm tra câu, không lộ đáp án trước khi gõ. */
    setTrack(rec, show) {
      const el = this.el;
      this.captions = false;
      if (el && el.classList) el.classList.remove('is-captioned');
      if (!show) { if (this.track && this.track.track) this.track.track.mode = 'disabled'; return true; }
      if (!el || el.tagName !== 'VIDEO' || !TA.subtitles || typeof Blob !== 'function' || !URL.createObjectURL) return false;
      this.dropTrack();
      const vtt = TA.subtitles.toVtt(segList(rec).map((s) => E.effective(rec, s)));
      this.trackUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const tr = document.createElement('track');
      tr.kind = 'subtitles'; tr.label = 'Phụ đề'; tr.srclang = 'en'; tr.src = this.trackUrl;
      el.appendChild(tr);
      this.track = tr;
      this.captions = true;
      if (tr.track) tr.track.mode = 'showing';
      if (el.classList) el.classList.add('is-captioned');   // css/dictation.css ẩn ::cue khi chưa có lớp này
      return true;
    },
    dropTrack() {
      if (this.track) { try { this.track.remove(); } catch { /* bỏ qua */ } }
      if (this.trackUrl) { try { URL.revokeObjectURL(this.trackUrl); } catch { /* bỏ qua */ } }
      this.track = null; this.trackUrl = ''; this.captions = false;
    },
    attach(box) {
      if (this.yt) { if (box) this.yt.attach(box); return; }
      if (this.el && box && this.el.parentNode !== box) box.appendChild(this.el);
    },
    /** Câu đang chép: video, tệp nghe chỉ chạy trong câu này dù ai bấm phát (null: chạy tự do, như màn giới thiệu và Đánh dấu câu). */
    setRange(range) {
      this.range = range;
      if (this.yt) this.yt.setRange(range);
    },
    /** Tệp chạy mà không qua play() (phím phát trên bàn phím, tai nghe, thanh Lặp A–B): vẫn trong câu đang chép và tự dừng ở cuối câu. */
    adopt(el) {
      if (this.el !== el) return;
      this.hideAllTracks(el);
      if (el.paused || this.own || !this.range) return;
      const { from, stopAt } = this.range;
      if (!this.loopActive && (el.currentTime < from - 0.3 || el.currentTime >= stopAt - 0.3)) { try { el.currentTime = from; } catch { /* bỏ qua */ } }
      this.seq += 1;
      this.own = true;
      this.playing = true;
      this.emit('play');
      this.watchEnd(el, this.seq, stopAt);
    },
    emit(kind) { for (const fn of this.listeners) { try { fn(kind); } catch (err) { console.error('[dictation]', err); } } },
    halt() {
      this.seq += 1;
      clearTimeout(this.timer);
      if (this.el) {
        if (this.onTU) this.el.removeEventListener('timeupdate', this.onTU);
        if (this.vfc && typeof this.el.cancelVideoFrameCallback === 'function') this.el.cancelVideoFrameCallback(this.vfc);
        if (!this.el.paused) { try { this.el.pause(); } catch { /* bỏ qua */ } }
      }
      if (this.yt) this.yt.halt();
      this.onTU = null; this.vfc = 0; this.own = false;
      if (this.playing) { this.playing = false; this.emit('stop'); }
    },
    /** Phát [from, stopAt) với tốc độ rate; dừng bằng requestVideoFrameCallback (video), timeupdate và hẹn giờ dự phòng. */
    async play(from, stopAt, rate) {
      if (this.yt) return this.yt.play(from, stopAt, rate);   // YouTube: tua, phát, dừng ở cuối câu theo tin của trình phát
      const el = this.el;
      if (!el) return false;
      this.halt();
      const my = this.seq;
      if (this.ready) { if (!(await this.ready)) return false; if (my !== this.seq) return true; }   // nguồn từ kho tệp (IndexedDB) lấy bất đồng bộ
      el.preservesPitch = true;
      el.playbackRate = rate;
      try { el.currentTime = Math.max(0, from); } catch { /* chưa có siêu dữ liệu: phát từ đầu */ }
      this.hideAllTracks(el);
      this.own = true;
      try { await el.play(); } catch { if (my === this.seq) this.own = false; return false; }
      if (my !== this.seq) return true;
      el.playbackRate = rate;
      this.playing = true;
      this.emit('play');
      this.watchEnd(el, my, stopAt);
      return true;
    },
    /** Canh để dừng ở stopAt (lượt phát `my`): timeupdate, hẹn giờ dự phòng, requestVideoFrameCallback với video. */
    watchEnd(el, my, stopAt) {
      const stop = () => { if (my === this.seq) this.halt(); };
      const reached = () => !this.loopActive && el.currentTime >= stopAt - 0.005;
      this.onTU = () => { if (reached()) stop(); };
      el.addEventListener('timeupdate', this.onTU);
      const guard = () => {
        if (my !== this.seq) return;
        if (this.loopActive) { this.timer = setTimeout(guard, 200); return; }
        if (el.paused || el.ended) { stop(); return; }
        const remain = (stopAt - el.currentTime) / (el.playbackRate || 1);
        if (remain <= 0.01) { stop(); return; }
        this.timer = setTimeout(guard, Math.max(10, remain * 1000));
      };
      guard();
      if (typeof el.requestVideoFrameCallback === 'function' && el.tagName === 'VIDEO') {
        const tick = (now, meta) => { if (my !== this.seq) return; if (!this.loopActive && meta && meta.mediaTime >= stopAt) { stop(); return; } this.vfc = el.requestVideoFrameCallback(tick); };
        this.vfc = el.requestVideoFrameCallback(tick);
      }
    },
    /** Phát liền tới hết tệp (màn Đánh dấu câu). */
    async playAll(from) {
      if (this.yt) return this.yt.playAll(from);
      const el = this.el;
      if (!el) return false;
      this.halt();
      const my = this.seq;
      if (this.ready) { if (!(await this.ready)) return false; if (my !== this.seq) return true; }
      el.playbackRate = 1;
      try { if (from != null) el.currentTime = Math.max(0, from); } catch { /* bỏ qua */ }
      this.hideAllTracks(el);
      this.own = true;
      try { await el.play(); } catch { if (my === this.seq) this.own = false; return false; }
      this.playing = true;
      this.emit('play');
      return true;
    },
    /** Bỏ phần tử, trả URL của blob và của phụ đề (revoke) khi rời trang hoặc đổi bài; gỡ trình phát YouTube. */
    dispose() {
      this.halt();
      this.range = null;
      this.disposeFile();
      this.dropYoutube();
      if (TA.speech && TA.speech.stop) TA.speech.stop();
    },
    disposeFile() {
      this.dropTrack();
      if (this.el) { try { this.el.removeAttribute('src'); this.el.load(); } catch { /* bỏ qua */ } this.el.remove(); }
      if (this.blobUrl) { try { URL.revokeObjectURL(this.blobUrl); } catch { /* bỏ qua */ } }
      this.el = null; this.key = ''; this.ready = null; this.blobUrl = '';
    },
  };

  /** Khoảng phát của một câu: từ start − 0,2 s tới sát end. */
  const rangeOf = (seg, rate) => ({ from: Math.max(0, seg.start - E.PARAMS.PAD), stopAt: seg.end - E.PARAMS.STOP_EARLY, rate });

  /** Phát câu i của bài (rate: tốc độ; from: giây bắt đầu khác start − 0,2 s; captions: hiện phụ đề WebVTT của bài, video). */
  function playSeg(rec, seg, { rate, from, captions = false } = {}) {
    if (!seg) return Promise.resolve(false);
    const speed = rate || settingsOf(TA.store.get()).speed || 1;
    if (isTts(rec)) {
      if (!TA.speech) return Promise.resolve(false);
      return TA.speech.say(seg.text, { kind: 'sentence', speed }).then((r) => {
        if (r && !r.ok && r.reason === 'blocked') toast('Chưa đọc được câu. Bấm vào trang một lần rồi thử lại.', { type: 'info' });
        return !!(r && r.ok);
      });
    }
    if (!player.ensure(rec)) {
      if (isYoutube(rec)) toast(youtubeCan().reason === 'consent' ? 'Bấm “Đồng ý, tải trình phát” ở khung video trước đã.' : 'Bài YouTube chỉ phát được khi mở Nhịp bằng biểu tượng Nhịp TOEIC.', { type: 'info', timeout: 6000 });
      return Promise.resolve(false);
    }
    player.setTrack(rec, captions);   // chưa kiểm tra câu thì tắt phụ đề: không lộ đáp án
    const range = rangeOf(seg, speed);
    player.setRange(range);
    return player.play(from != null ? from : range.from, range.stopAt, speed).then((ok) => {
      // YouTube báo lỗi (cấm nhúng, chờ quá lâu…): dòng báo lỗi dưới khung đã nói rõ, kèm Thử lại; không nhắc thêm
      if (!ok && !(isYoutube(rec) && player.yt && player.yt.status === 'error')) {
        toast(isYoutube(rec) ? 'Trình phát YouTube chưa sẵn sàng: chờ khung video tải xong rồi bấm Nghe lại.'
          : rec.media.fileId ? 'Chưa phát được tệp. Bấm vào trang một lần rồi thử lại; nếu vẫn im, tệp có thể đã bị xoá khỏi kho tệp hoặc trình duyệt không phát được định dạng này.'
            : 'Chưa phát được tệp nghe. Bấm vào trang một lần rồi thử lại; nếu vẫn im, kiểm tra tệp còn trong thư mục tai-lieu/.', { type: 'info', timeout: 6000 });
      }
      return ok;
    });
  }

  /** Chỗ của trình phát YouTube ([data-player], mount gắn iframe vào), hoặc dòng xin phép, dòng "cần Nhip.cmd" khi chưa nhúng được. */
  function youtubeBox(state) {
    const gate = TA.dictationYoutube ? TA.dictationYoutube.gate(state) : html`<p class="small muted">Thiếu trình phát YouTube (js/features/dictation-youtube.js).</p>`;
    return gate || html`<div class="dict-player dict-player--yt" data-player></div>`;
  }

  // ---------- Bắt đầu lượt ----------
  /**
   * Mở lượt chép: which = 'all' | 'continue' (câu chưa chép) | 'wrong' (đã chép, chưa đạt) | 'due' (đến lượt ôn) | số i (từ câu i).
   * opts: { mode, ratio, hints, speed }. Trả về false khi không có câu nào.
   */
  function begin(rec, which = 'all', opts = {}) {
    const state = TA.store.get();
    const st = settingsOf(state);
    const prog = E.progressOf(rec);
    let ids = segList(rec).map((s) => s.i);
    if (which === 'continue') ids = prog.fresh.length ? ids.filter((i) => i >= prog.fresh[0]) : ids;
    else if (which === 'wrong') ids = prog.wrong;
    else if (which === 'due') ids = dueOf(state, rec);
    else if (Number.isInteger(which)) ids = ids.filter((i) => i >= which);
    if (!ids.length) { toast('Không có câu nào để chép', { type: 'info' }); return false; }
    stopShadow();
    revokeRecordings();
    run = {
      id: rec.id, phase: 'seg', which,
      mode: opts.mode || st.mode, ratio: opts.ratio || clozeRatio(), hints: opts.hints ?? st.hints, speed: opts.speed || st.speed,
      queue: ids.map((i) => ({ i })), pos: 0,
      typed: '', checked: false, result: null, revealed: false, hint: 0, slow: 0, slowUsed: false, seed: null, peeks: 0,
      tries: {}, first: {}, best: {}, lastTyped: {}, requeues: {}, missed: {}, missedBySeg: {}, classes: {},
      startedAt: Date.now(), autoplay: true, shadow: false, shadowOne: null, recordings: {},
      recording: null, recStartedAt: 0, recMode: 'solo', listening: null, comparing: null,
      playingShadow: null, shadowLoop: false, shadowLoopId: null, shadowBlind: false, shadowView: 'one', shadowPos: 0, playingTts: false,
    };
    run.typed = typedBefore();
    return true;
  }

  /** Mở thẳng màn Đọc theo (shadowing) tập trung cho toàn bộ câu của bài. */
  function beginShadow(rec, opts = {}) {
    const state = TA.store.get();
    const st = settingsOf(state);
    const ids = segList(rec).map((s) => s.i);
    if (!ids.length) return false;
    stopShadow();
    revokeRecordings();
    run = {
      id: rec.id, phase: 'shadow',
      speed: opts.speed || st.speed || 1,
      shadowIds: ids, shadowPos: 0, shadowView: 'one',
      shadowLoop: false, shadowLoopId: null, shadowBlind: false,
      recording: null, recStartedAt: 0, recMode: 'solo',
      listening: null, comparing: null, playingShadow: null, playingTts: false,
      recordings: {},
    };
    return true;
  }

  // run có thể là lượt khác (Đánh dấu câu, đã bỏ) khi hẹn giờ tự phát của màn trước chạy muộn: không có hàng câu thì null
  const current = (rec) => { const q = run && run.queue && run.queue[run.pos]; return q ? eff(rec, q.i) : null; };
  /** seed điền khuyết: theo số lần đã chép câu này trước lần này (lần sau che từ khác); giữ nguyên trong một lần chép. */
  function seedOf(rec, i) {
    if (run.seed == null) run.seed = Number((rec.progress && rec.progress[i] && rec.progress[i].tries) || 0);
    return run.seed;
  }

  // Chữ đang gõ của từng câu, giữ trong phiên trình duyệt
  const typedKey = () => (run && run.queue && run.queue[run.pos] ? `nhip:dict-typed:${run.id}:${run.queue[run.pos].i}` : '');
  const keepTyped = (text) => { try { const k = typedKey(); if (!k) return; if (String(text || '').trim()) sessionStorage.setItem(k, text); else sessionStorage.removeItem(k); } catch { /* bị chặn */ } };
  const typedBefore = () => { try { return sessionStorage.getItem(typedKey()) || ''; } catch { return ''; } };

  function resetSeg() {
    Object.assign(run, { typed: typedBefore(), checked: false, result: null, revealed: false, hint: 0, slow: 0, slowUsed: false, autoplay: true, seed: null, peeks: 0, shadowOne: null });
  }

  // Trạng thái từng câu giữ trên mục hàng đợi để lùi, tiến không chấm lại
  const VIEW_KEYS = ['typed', 'checked', 'result', 'revealed', 'hint', 'slow', 'slowUsed', 'seed', 'peeks'];
  function keepView() {
    const q = run.queue[run.pos];
    if (q) q.view = Object.fromEntries(VIEW_KEYS.map((k) => [k, run[k]]));
  }
  function openView() {
    resetSeg();
    const q = run.queue[run.pos];
    if (q.view) Object.assign(run, q.view);
  }

  /** Chấm câu hiện tại, lưu tiến độ, xếp học lại; revealed: người học xem đáp án (tính 0 điểm). */
  function check(rec, { revealed = false } = {}) {
    if (!run || run.checked) return null;
    const item = run.queue[run.pos];
    const seg = eff(rec, item.i);
    if (!seg) return null;
    const res = E.compare(seg.text, run.typed, { mode: run.mode, ratio: run.ratio, seed: seedOf(rec, item.i) });
    const ratio = revealed ? 0 : res.score.ratio;
    const hints = Math.min(9, run.hint + (run.slowUsed ? 1 : 0) + (run.peeks || 0));
    run.checked = true;
    keepTyped('');
    run.revealed = revealed;
    run.result = res;
    run.tries[item.i] = (run.tries[item.i] || 0) + 1;
    const wrong = E.wrongWords(res);
    TA.store.update((s) => { D.setProgress(s, rec.id, item.i, { score: ratio, hints: hints + (revealed ? 1 : 0), wrong }); }, { quiet: true });
    if (!(item.i in run.first)) run.first[item.i] = { ratio, hinted: hints > 0, revealed };
    run.best[item.i] = Math.max(run.best[item.i] ?? 0, ratio);
    if (ratio < E.PARAMS.PASS) run.lastTyped[item.i] = run.typed.trim();
    for (const w of wrong) {
      run.missed[w] = (run.missed[w] || 0) + 1;
      (run.missedBySeg[item.i] ||= new Set()).add(w);
    }
    const firstWord = res.marks.findIndex((m) => E.normalize(m.word).length > 0);   // từ đầu câu viết hoa không phải tên riêng
    res.marks.forEach((m, k) => { const c = E.errorClass(m, k === firstWord); if (c) run.classes[c] = (run.classes[c] || 0) + 1; });
    if ((run.requeues[item.i] || 0) < MAX_REQUEUE) {
      const next = E.schedule(run.queue, run.pos, ratio);
      if (next.requeued) { run.queue = next.queue; run.requeues[item.i] = (run.requeues[item.i] || 0) + 1; }
    }
    return res;
  }

  function finish() {
    run.phase = 'done';
    run.seconds = Math.round((Date.now() - run.startedAt) / 1000);
    player.halt();
  }

  /** Câu tiếp (hoặc kết quả khi hết hàng); bỏ qua: không chấm, không lưu. */
  function advance(skip = false) {
    if (!run) return;
    const item = run.queue[run.pos];
    if (skip && !(item && item.skipped)) {
      run.skipped = (run.skipped || 0) + 1;
      if (item) item.skipped = true;
    }
    keepView();
    run.pos += 1;
    if (run.pos >= run.queue.length) { run.completed = true; finish(); } else openView();
  }

  /** Về câu trước trong hàng đợi; trả false khi đang ở câu đầu. */
  function retreat() {
    if (!run || run.pos <= 0) return false;
    keepView();
    run.pos -= 1;
    openView();
    return true;
  }

  // ---------- Kết quả một câu ----------
  const STATUS_SR = { wrong: 'sai', missing: 'thiếu', typo: 'lỗi chính tả', ok: 'đúng' };
  /** Tách dấu câu đầu/cuối từ để hiển thị trung tính bên ngoài thẻ lỗi (.dw--wrong / .dw--typo). */
  function splitPunct(word) {
    const s = String(word ?? '');
    const lead = (s.match(/^["'“‘(\[]+/) || [''])[0];
    const rest = s.slice(lead.length);
    const trail = (rest.match(/["'”’)\],.!?;:…]+$/) || [''])[0];
    const core = trail ? rest.slice(0, rest.length - trail.length) : rest;
    return core ? { lead, core, trail } : { lead: '', core: s, trail: '' };
  }
  function wordsView(res) {
    const extrasAt = new Map();
    for (const x of res.extras) { if (!extrasAt.has(x.after)) extrasAt.set(x.after, []); extrasAt.get(x.after).push(x.typed); }
    const extra = (k) => (extrasAt.get(k) || []).map((t) => html` <span class="dw dw--extra"><s>${t}</s><span class="sr-only"> (thừa)</span></span>`);
    return html`${extra(-1)}${res.marks.map((m, k) => {
      const sp = splitPunct(m.word);
      return html`${k ? ' ' : ''}${sp.lead ? html`<span class="dw-punct">${sp.lead}</span>` : ''}<span class="dw dw--${m.status}">${sp.core}${(m.status === 'wrong' || m.status === 'typo') && m.typed.length
        ? html`<span class="dw__typed" lang="en"><span class="sr-only">, bạn gõ </span>${m.typed.join(' ')}</span>` : ''}${STATUS_SR[m.status] && m.status !== 'ok' ? html`<span class="sr-only"> (${STATUS_SR[m.status]})</span>` : ''}</span>${sp.trail ? html`<span class="dw-punct">${sp.trail}</span>` : ''}${extra(k)}`;
    })}`;
  }

  function resultView(rec, seg, state) {
    const res = run.result;
    const sc = res.score;
    const ok = !run.revealed && sc.ratio >= E.PARAMS.PASS;
    const wrongWords = [...new Set(res.marks.filter((m) => ['wrong', 'missing', 'typo'].includes(m.status)).map((m) => m.word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, '')).filter(Boolean))];
    const last = run.pos + 1 >= run.queue.length;
    return html`<div class="feedback dict-result ${ok ? 'feedback--ok' : 'feedback--bad'}">
      <div class="feedback__title">${ok ? TA.icon('check') : TA.icon(run.revealed ? 'eye' : 'x')}${run.revealed ? 'Đã hiện đáp án: câu này quay lại sau vài câu' : `${pct(sc.ratio)}% từ đúng`}${!run.revealed && sc.typo ? ` · ${sc.typo} lỗi chính tả` : ''}${!run.revealed && sc.extra ? ` · ${sc.extra} từ thừa${sc.ratio < 1 ? ' (tính như từ sai)' : ''}` : ''}</div>
      <p class="dict-answer" lang="en" data-sel-ctx>${seg.speaker ? html`<span class="dict-speaker">${seg.speaker}</span> ` : ''}${wordsView(res)}</p>
      ${run.mode !== 'full' ? html`<p class="xs muted">${run.mode === 'first' ? 'Chế độ chữ cái đầu: chấm chữ cái đầu của từng từ.' : 'Điền khuyết: chỉ chấm các từ bị che.'}</p>` : ''}
      <p class="dict-legend xs muted" aria-hidden="true"><span class="dw dw--ok">đúng</span> <span class="dw dw--wrong">sai</span> <span class="dw dw--missing">thiếu</span> <span class="dw dw--extra"><s>thừa</s></span> <span class="dw dw--typo">lỗi chính tả</span></p>
      ${seg.note ? html`<p class="small dict-note">${TA.icon('bulb')}${seg.note}</p>` : ''}
      ${seg.edited ? html`<p class="xs muted">Lời thoại bạn đã sửa. Bản gốc: <span lang="en" data-sel-ctx>${seg.original}</span></p>` : ''}
      ${wrongWords.length ? html`<div class="row-wrap dict-add" style="margin-top:10px"><span class="xs muted">Thêm vào sổ từ:</span>${wrongWords.slice(0, 6).map((w) => html`<button type="button" class="chip chip--outline dict-add__btn" data-add-word="${w}" lang="en" title="Thêm “${w}” vào sổ từ vựng (câu này làm ví dụ)">${TA.icon('plus')}${w}</button>`)}</div>` : ''}
      ${TA.quickNote ? TA.quickNote.render(state, {
        ref: {
          kind: 'dictation',
          targetId: rec.id,
          subId: String(seg.i),
          label: `${rec.title} · Câu ${seg.i + 1}`,
          href: `#/dictation/${rec.id}?i=${seg.i}`,
        },
        sessionId: rec.sessionId || null,
        tags: ['dictation'],
      }) : ''}
      <div class="row-wrap" style="margin-top:14px;justify-content:flex-end">
        ${isFileVideo(rec) && playable(rec) ? html`<button type="button" class="btn btn--ghost" data-action="replay-sub">${TA.icon('message')}Nghe lại, hiện phụ đề</button>` : ''}
        ${canRecord() && playable(rec) ? html`<button type="button" class="btn" data-action="shadow-one" aria-pressed="${run.shadowOne === seg.i}">${TA.icon('message')}Đọc theo câu này</button>` : ''}
        <button type="button" class="btn btn--primary" data-action="next">${last ? 'Xem kết quả' : 'Câu tiếp'} <kbd style="margin-left:6px">Enter</kbd></button>
      </div>
      ${run.shadowOne === seg.i ? shadowView(rec, [seg.i], { inline: true }) : ''}
    </div>`;
  }

  // ---------- Màn hình ----------
  function modeOptions(st, rec) {
    const ratio = clozeRatio();
    const cur = st.mode === 'cloze' ? (ratio === 0.5 ? 'cloze50' : 'cloze25') : st.mode;
    const opts = [['full', 'Gõ hết', 'gõ cả câu'], ['first', 'Chữ cái đầu', 'chỉ gõ chữ cái đầu mỗi từ'], ['cloze25', 'Điền khuyết 25%', 'gõ các từ bị che'], ['cloze50', 'Điền khuyết 50%', 'gõ các từ bị che']];
    return html`<fieldset class="dict-modes"><legend class="field__label">Chế độ</legend>
      <div class="dict-modes__list">${opts.map(([id, label, hint]) => html`<label class="dict-mode"><input type="radio" name="mode" value="${id}"${attr('checked', cur === id)}><span>${label}</span><small>${hint}</small></label>`)}</div>
    </fieldset>
    <div class="row-wrap dict-opts">
      <label class="check"><input type="checkbox" name="hints"${attr('checked', st.hints)}> Cho phép gợi ý <kbd>F1</kbd></label>
      <label class="field dict-speed"><span class="field__label">Tốc độ nghe</span><select class="input input--sm" name="speed">${SPEEDS.map((x) => html`<option value="${x}"${attr('selected', Number(st.speed) === x)}>${fmtSpeed(x)}</option>`)}</select></label>
      ${isFileVideo(rec) ? html`<label class="check"><input type="checkbox" name="showVideo"${attr('checked', st.showVideo)}> Hiện hình</label>` : ''}
    </div>`;
  }

  function dots(rec) {
    const p = rec.progress || {};
    return html`<div class="q-nav dict-dots" role="group" aria-label="Các câu">${segList(rec).map((s, k) => {
      const x = p[s.i];
      const cls = !x || !x.tries ? '' : (x.best >= E.PARAMS.PASS ? ' is-ok' : ' is-bad');
      const label = `Câu ${k + 1}${s.speaker ? ` (${s.speaker})` : ''}: ${!x || !x.tries ? 'chưa chép' : `cao nhất ${pct(x.best)}%`}`;
      return html`<button type="button" class="q-dot${cls}" data-start-at="${s.i}" title="${label}" aria-label="${label}">${k + 1}</button>`;
    })}</div>`;
  }

  // ---------- Chỉnh mốc: lệch cả bài, nhích từng câu (ghi vào overrides; mốc gốc và lời thoại không đổi) ----------
  const SHIFTS = [-0.5, -0.1, 0.1, 0.5];
  const NUDGE = 0.2;
  const sgn = (d) => `${d > 0 ? '+' : '−'}${String(Math.abs(d)).replace('.', ',')} s`;
  const retimed = (rec, i) => !!(rec.overrides && rec.overrides[i] && (rec.overrides[i].start != null || rec.overrides[i].end != null));

  let offsetOpen = '';   // bài đang mở khung lệch mốc: bấm nhích thì khung không đóng lại
  function offsetPanel(rec) {
    const edited = segList(rec).some((s) => retimed(rec, s.i));
    return html`<details class="dict-offset"${attr('open', offsetOpen === rec.id)}><summary>Câu nghe bị cắt hoặc lệch so với tiếng?</summary>
      <div class="dict-offset__body">
        <p class="xs muted">Dịch mọi mốc câu sớm hơn (−) hoặc muộn hơn (+). Mốc gốc và lời thoại giữ nguyên, chỉ mốc của riêng bạn thay đổi. Lệch một vài câu thì chỉnh từng câu ngay khi đang chép.</p>
        <div class="row-wrap">${SHIFTS.map((d) => html`<button type="button" class="btn btn--sm" data-shift-all="${d}" title="Dịch mọi mốc ${d < 0 ? 'sớm hơn' : 'muộn hơn'} ${String(Math.abs(d)).replace('.', ',')} giây">${sgn(d)}</button>`)}
          ${edited ? html`<button type="button" class="btn btn--sm btn--ghost" data-shift-reset>Bỏ mốc đã sửa</button>` : ''}</div>
      </div></details>`;
  }

  /** Hỏi trước khi bỏ các mốc đã sửa. */
  function askDropMarks(rec) {
    const n = segList(rec).filter((s) => retimed(rec, s.i)).length;
    return TA.ui.confirm({
      title: `Bỏ mốc bạn đã sửa ở ${n} câu?`,
      message: 'Các câu này quay về mốc ban đầu của bài. Mốc bạn sửa sẽ mất, muốn có lại phải đánh dấu lại.',
      confirmLabel: 'Bỏ mốc đã sửa', cancelLabel: 'Giữ lại', danger: true,
    });
  }

  /** Dịch mọi mốc câu `delta` giây (so với mốc đang dùng): ghi vào overrides, câu trùng mốc gốc thì bỏ phần sửa. Trả về số câu không lưu được. */
  function shiftAll(rec, delta) {
    let bad = 0;
    TA.store.update((s) => {
      const cur = D.get(s, rec.id);
      if (!cur) return;
      for (const seg of segList(cur)) {
        const e = E.effective(cur, seg);
        if (!Number.isFinite(e.start) || !Number.isFinite(e.end)) continue;
        const start = Math.max(0, Math.round((e.start + delta) * 1000) / 1000);
        const end = Math.max(start + 0.05, Math.round((e.end + delta) * 1000) / 1000);
        if (!D.setOverride(s, rec.id, seg.i, { start: start === seg.start ? null : start, end: end === seg.end ? null : end })) bad += 1;
      }
    }, { quiet: true });
    return bad;
  }

  /** Nhích đầu hoặc cuối câu i: which 'start' | 'end', delta giây. Trả về false khi mốc mới không hợp lệ (đầu phải trước cuối). */
  function nudge(rec, i, which, delta) {
    const cur = D.get(TA.store.get(), rec.id) || rec;
    const seg = segOf(cur, i);
    const e = eff(cur, i);
    if (!seg || !e) return false;
    const v = Math.max(0, Math.round(((which === 'start' ? e.start : e.end) + delta) * 1000) / 1000);
    const start = which === 'start' ? v : e.start, end = which === 'end' ? v : e.end;
    if (!(start < end)) return false;
    let ok = false;
    TA.store.update((s) => {
      ok = !!D.setOverride(s, rec.id, i, { start: start === seg.start ? null : start, end: end === seg.end ? null : end });
    }, { quiet: true });
    return ok;
  }

  function intro(rec, ctx) {
    const state = ctx.state;
    const st = settingsOf(state);
    const prog = E.progressOf(rec);
    const due = dueOf(state, rec);
    const ses = sessionOf(state, rec);
    const qi = ctx.query && ctx.query.i != null && ctx.query.i !== '' ? Number(ctx.query.i) : null;
    const at = Number.isInteger(qi) && segOf(rec, qi) ? qi : null;
    const canPlay = playable(rec);
    const timed = timedMedia(rec);
    const nextFresh = prog.fresh.length ? segList(rec).findIndex((s) => s.i === prog.fresh[0]) + 1 : 0;
    const primary = at != null ? { which: String(at), label: `Tiếp tục từ câu ${segList(rec).findIndex((s) => s.i === at) + 1}` }
      : prog.attempted && prog.fresh.length ? { which: 'continue', label: `Tiếp tục từ câu ${nextFresh}` }
        : { which: 'all', label: prog.attempted ? 'Chép lại từ đầu' : 'Bắt đầu' };
    return html`
      <nav class="crumbs">${ses ? html`<a href="#/session/${ses.id}?tab=dictation">${TA.sessions.label(state, ses)}</a>` : html`<a href="#/dictation">Chép chính tả</a>`}${TA.icon('chevron-right')}<span>Chép chính tả</span></nav>
      <div class="grid-12 dict-intro">
        <section class="span-7 card dict-intro__main">
          <div class="row-wrap">
            <span class="chip">${TA.icon(isTts(rec) ? 'volume' : 'headphones')}${mediaLabel(rec)}</span>
            ${rec.contentOwned ? html`<span class="chip chip--info">${TA.icon('book')}Tài liệu lớp</span>` : html`<span class="chip chip--outline">Bạn tạo</span>`}
            ${rec.level ? html`<span class="chip chip--outline">${{ de: 'Dễ', vua: 'Vừa', kho: 'Khó' }[rec.level] || ''}</span>` : ''}
          </div>
          <h1 class="page-title dict-title">${rec.title}</h1>
          <p class="subtle">${segList(rec).length} câu · ${prog.done}/${prog.total} câu đạt (≥ 95% từ đúng)${due.length ? ` · ${due.length} câu đến lượt ôn` : ''}</p>
          ${V.meter(prog.done, prog.total || 1, { label: 'Số câu đã chép đạt' })}
          ${clusterBar(state, rec)}
          ${rec.summary ? html`<p class="small dict-summary">${rec.summary}</p>` : ''}
          ${canRecord() && canPlay ? html`<p class="small muted">Chép xong một câu, bạn có thể đọc theo câu đó ngay: nói theo, ghi âm rồi nghe lại.</p>` : ''}
          ${isYoutube(rec) ? html`<div class="dict-yt-intro">${youtubeBox(state)}
            <p class="xs muted">Video YouTube luôn hiện hình (điều khoản của YouTube). Khung đang bật phụ đề (CC) thì tắt đi để không lộ đáp án. Tốc độ theo các mức YouTube có: 0,8× thành 0,75×, 0,6× thành 0,5×. Bấm vào khung video thì phím bấm thuộc về YouTube: bấm lại ô gõ để dùng phím tắt của Nhịp.</p></div>`
            : !canPlay ? html`<div style="margin-top:14px">${V.callout(isTts(rec) ? 'Trình duyệt này không đọc được câu bằng giọng máy.' : 'Bài này chưa có tệp nghe hoặc video để phát.', { icon: 'info', tone: 'warn' })}</div>` : ''}
          ${lowConfidence(rec) ? html`<div style="margin-top:14px">${V.callout(html`Mốc câu đang là <strong>ước lượng</strong> theo độ dài lời thoại. Nếu câu nghe bị cắt hoặc lẫn sang câu khác, bấm <strong>Đánh dấu câu</strong> để đặt lại mốc (chỉ mất khoảng một phút).`, { icon: 'info' })}</div>` : ''}
          <hr>
          <form class="stack dict-form" data-start novalidate>
            ${modeOptions(st, rec)}
            <div class="row-wrap">
              <button class="btn btn--primary btn--lg" type="submit" data-which="${primary.which}"${attr('disabled', !canPlay)} data-autofocus>${TA.icon('play')}${primary.label}</button>
              ${prog.wrong.length ? html`<button class="btn" type="button" data-begin="wrong"${attr('disabled', !canPlay)}>${TA.icon('undo')}Làm lại ${prog.wrong.length} câu chưa đạt</button>` : ''}
              ${due.length ? html`<button class="btn" type="button" data-begin="due"${attr('disabled', !canPlay)}>${TA.icon('repeat')}Ôn ${due.length} câu đến hạn</button>` : ''}
              ${primary.which !== 'all' ? html`<button class="btn btn--ghost" type="button" data-begin="all"${attr('disabled', !canPlay)}>Chép từ đầu</button>` : ''}
              ${canRecord() && canPlay ? html`<button class="btn" type="button" data-action="shadow-start">${TA.icon('mic')}Đọc theo</button>` : ''}
              ${timed ? html`<button class="btn btn--ghost" type="button" data-action="mark"${attr('disabled', !canPlay)}>${TA.icon('pen')}Đánh dấu câu</button>` : ''}
              <button class="btn btn--ghost" type="button" data-action="delete">${TA.icon('trash')}Xoá bài</button>
            </div>
            ${timed && canPlay ? offsetPanel(rec) : ''}
          </form>
          ${focusTip(rec)}
        </section>
        <aside class="span-5 stack">
          <section class="card">
            <div class="card__head"><h2 class="card__title">Các câu</h2><span class="card__hint">bấm số để bắt đầu từ câu đó</span></div>
            ${chapterList(rec)}
            ${dots(rec)}
          </section>
          <section class="card dict-keycard">
            <div class="card__head"><h2 class="card__title">Phím tắt</h2></div>
            <dl class="dict-keylist small">
              <dt><kbd>Tab</kbd></dt><dd>Nghe lại câu</dd>
              <dt><kbd>Shift</kbd> <kbd>Tab</kbd></dt><dd>Nghe chậm 0,8× rồi 0,6×</dd>
              ${isTts(rec) ? '' : html`<dt><kbd>Ctrl</kbd> <kbd>←</kbd></dt><dd>Lùi 2 giây</dd>`}
              <dt><kbd>Enter</kbd></dt><dd>Kiểm tra, rồi sang câu tiếp</dd>
              <dt><kbd>F1</kbd></dt><dd>Gợi ý (số từ → chữ cái đầu → nghe chậm → đáp án)</dd>
              <dt><kbd>Ctrl</kbd> <kbd>→</kbd></dt><dd>Hiện đáp án</dd>
              <dt><kbd>Esc</kbd></dt><dd>Ra khỏi ô gõ (Tab đi qua các nút)</dd>
            </dl>
          </section>
          ${V.callout(html`Chép chính tả luyện tách dòng âm thành từng từ, nghe dạng yếu và nối âm (Field, 2008). Nghe ở tốc độ thường trước; nghe chậm và gợi ý chỉ dùng khi cần. Câu chưa đạt sẽ quay lại sau vài câu và vào hàng ôn hôm sau.`, { icon: 'flask' })}
        </aside>
      </div>`;
  }

  /** Chỉnh mốc câu đang chép: nhích đầu hoặc cuối 0,2 s (ghi vào overrides, mốc gốc giữ nguyên). */
  function nudgePanel(rec, seg) {
    const btn = (which, d) => html`<button type="button" class="btn btn--sm" data-nudge="${which}:${d}" title="${which === 'start' ? 'Đầu câu' : 'Cuối câu'} ${d < 0 ? 'sớm hơn' : 'muộn hơn'} ${String(NUDGE).replace('.', ',')} giây">${sgn(d)}</button>`;
    return html`<details class="dict-nudge"${attr('open', !!(run && run.nudgeOpen))}><summary>Chỉnh mốc câu này (nghe bị cắt đầu hoặc cuối)</summary>
      <div class="dict-nudge__body">
        <div class="dict-nudge__row"><span class="xs muted">Đầu câu ${clock(seg.start)}</span>${btn('start', -NUDGE)}${btn('start', NUDGE)}</div>
        <div class="dict-nudge__row"><span class="xs muted">Cuối câu ${clock(seg.end)}</span>${btn('end', -NUDGE)}${btn('end', NUDGE)}</div>
        ${seg.retimed ? html`<div class="dict-nudge__row"><button type="button" class="btn btn--sm btn--ghost" data-nudge-reset>${TA.icon('undo')}Dùng lại mốc gốc của câu này</button></div>` : ''}
      </div></details>`;
  }

  function segScreen(rec, ctx) {
    const item = run.queue[run.pos];
    const seg = eff(rec, item.i);
    const n = segList(rec).length;
    const k = segList(rec).findIndex((s) => s.i === item.i) + 1;
    const st = settingsOf(ctx.state);
    const mask = run.mode === 'full' ? null : E.maskForMode(seg.text, run.mode, run.ratio, seedOf(rec, item.i));
    const hint = run.hint ? E.hintsFor(seg.text, run.hint) : null;
    const slowNext = run.slow === 1 ? 0.6 : 0.8;
    const placeholder = run.mode === 'first' ? 'Gõ chữ cái đầu của từng từ, vd. "i t v r"' : run.mode === 'cloze' ? 'Gõ các từ bị che, theo thứ tự, cách nhau bằng dấu cách' : 'Gõ câu bạn nghe được';
    return html`
      <h1 class="sr-only">${rec.title}: câu ${k}/${n}</h1>
      <div class="review-top">
        <a class="btn btn--ghost btn--icon" href="#/dictation/${rec.id}" data-action="quit" aria-label="Thoát lượt chép">${TA.icon('x')}</a>
        ${V.meter(run.pos + (run.checked ? 1 : 0), run.queue.length, { label: 'Tiến độ lượt chép' })}
        <div class="review-counts"><span>Câu <b>${k}</b>/${n}</span>${item.relearn ? html`<span class="chip chip--warn">Học lại</span>` : ''}<span data-timer>0:00</span></div>
      </div>
      <div class="dict-shell">
        <section class="card dict-card notranslate${run.checked ? ' is-checked' : ''}" ${shield.box}>
          <div class="dict-head row-wrap">
            ${chapterOf(rec, item.i) ? html`<span class="chip chip--outline dict-chapter-chip">${chapterLabel(chapterOf(rec, item.i))}</span>` : ''}
            ${seg.speaker ? html`<span class="dict-speaker" title="Người nói">${seg.speaker}</span>` : ''}
            <span class="xs muted">${run.mode === 'first' ? 'Chữ cái đầu' : run.mode === 'cloze' ? `Điền khuyết ${pct(run.ratio)}%` : 'Gõ hết'} · <span data-dict-speed>${fmtSpeed(run.speed)}</span></span>
            ${seg.retimed ? html`<span class="chip chip--outline xs">mốc bạn sửa</span>` : ''}
            <span class="dict-shield" data-shield role="status"></span>
          </div>
          ${isYoutube(rec) ? youtubeBox(ctx.state) : html`<div class="dict-player${isVideo(rec) && st.showVideo ? ' is-visible' : ''}" data-player>
            <span class="dict-player__icon" aria-hidden="true">${TA.icon(isTts(rec) ? 'volume' : 'headphones')}</span>
          </div>`}
          <div class="row-wrap dict-controls">
            <button type="button" class="btn" data-action="replay">${TA.icon('play')}Nghe lại <kbd>Tab</kbd>${TA.listenKeys ? html` <kbd>S</kbd>` : ''}</button>
            <button type="button" class="btn" data-action="slow">Chậm ${fmtSpeed(slowNext)} <kbd>Shift Tab</kbd></button>
            ${isTts(rec) ? '' : html`<button type="button" class="btn btn--ghost" data-action="back">${TA.icon('undo')}Lùi 2 giây <kbd>Ctrl ←</kbd></button>`}
            ${isFileVideo(rec) ? html`<button type="button" class="btn btn--ghost" data-action="toggle-video" aria-pressed="${!!st.showVideo}">${TA.icon(st.showVideo ? 'eye-off' : 'eye')}${st.showVideo ? 'Ẩn hình' : 'Hiện hình'}</button>` : ''}
            ${isYoutube(rec) && youtubeCan(ctx.state).ok ? html`<button type="button" class="btn btn--ghost" data-action="cc-mask" aria-pressed="${maskWanted()}" title="Che đáy khung video tới khi bạn kiểm tra câu. Thanh điều khiển của YouTube cũng bị che: dùng nút Nghe lại.">${TA.icon('eye-off')}Che dải phụ đề</button>` : ''}
          </div>
          ${TA.listenKeys ? TA.listenKeys.bar({ disable: ['s'], prev: run.pos > 0, next: run.checked, peek: !run.checked && !!run.hints }) : ''}
          <p class="listen-peek" data-peek lang="en" aria-live="polite" hidden></p>
          ${hasFile(rec) && !isYoutube(rec) && TA.audioLoop ? TA.audioLoop.render({ id: 'dict-ab', speed: run.speed ?? st.speed, compact: true }) : ''}
          ${timedMedia(rec) ? nudgePanel(rec, seg) : ''}
          ${chapterJump(rec, item.i)}
          ${mask ? html`<p class="dict-mask" lang="en" aria-label="Câu có từ bị che">${mask.display}</p>` : ''}
          ${hint && !run.checked ? html`<div class="dict-hint" data-hint aria-live="polite"><span class="xs muted">Gợi ý ${hint.level}/4 · ${hint.words} từ${hint.slow ? ' · vừa phát chậm 0,6×' : ''}</span><p lang="en">${hint.mask}</p></div>` : ''}
          <label class="sr-only" for="dict-input">${placeholder}</label>
          <textarea id="dict-input" class="input dict-input notranslate" data-typed data-autosize rows="2" lang="en" ${shield.input} placeholder="${placeholder}"${run.checked ? raw(' readonly') : ''} data-autofocus>${run.typed}</textarea>
          <p class="dict-punct-tip xs muted">Chấm theo từ — không cần gõ dấu phẩy, dấu chấm, dấu câu hay viết hoa.</p>
          ${run.checked ? resultView(rec, seg, ctx.state) : html`
            <div class="row-wrap dict-actions">
              <button type="button" class="btn btn--primary" data-action="check">Kiểm tra <kbd style="margin-left:6px">Enter</kbd></button>
              ${run.hints ? html`<button type="button" class="btn" data-action="hint">${TA.icon('bulb')}Gợi ý <kbd>F1</kbd></button>` : ''}
              <button type="button" class="btn btn--ghost" data-action="reveal">${TA.icon('eye')}Hiện đáp án <kbd>Ctrl →</kbd></button>
              <span class="spacer"></span>
              <button type="button" class="btn btn--ghost" data-action="skip">Bỏ qua</button>
            </div>`}
        </section>
        <p class="dict-keys xs muted">Con trỏ ở ô gõ: <kbd>Tab</kbd> nghe lại · <kbd>Shift</kbd> <kbd>Tab</kbd> nghe chậm · <kbd>Enter</kbd> ${run.checked ? 'câu tiếp' : 'kiểm tra'} · <kbd>Shift</kbd> <kbd>Enter</kbd> xuống dòng · <kbd>Esc</kbd> ra khỏi ô gõ · ngoài ô gõ: <kbd>A</kbd> câu trước, <kbd>S</kbd> nghe lại, <kbd>D</kbd> câu sau, <kbd>Q</kbd> xem chữ</p>
        ${focusTip(rec, { keep: true })}
      </div>`;
  }

  /**
   * Thống kê lượt (lần chép đầu của mỗi câu): { n, ratio, self (đúng ngay, không gợi ý), hinted (có gợi ý), revealed (xem đáp án),
   * wrong: [i chép lần đầu chưa đạt hoặc đã xem đáp án], missed: [[từ, lần]], classes: [[loại lỗi, lần]] }.
   */
  function runStats() {
    const firsts = Object.values(run.first);
    const n = firsts.length;
    return {
      n,
      ratio: n ? firsts.reduce((s, x) => s + x.ratio, 0) / n : null,
      self: firsts.filter((x) => !x.revealed && !x.hinted && x.ratio >= E.PARAMS.PASS).length,
      hinted: firsts.filter((x) => !x.revealed && x.hinted).length,
      revealed: firsts.filter((x) => x.revealed).length,
      wrong: Object.keys(run.first).map(Number).filter((i) => run.first[i].revealed || run.first[i].ratio < E.PARAMS.PASS),
      missed: Object.entries(run.missed).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10),
      classes: Object.entries(run.classes).sort((a, b) => b[1] - a[1]),
    };
  }

  const canRecord = () => typeof MediaRecorder === 'function' && typeof navigator !== 'undefined' && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

  const trayKey = (rec) => `dict|${rec.id}|${run.startedAt}`;

  function doneScreen(rec, ctx) {
    const s = runStats();
    const state = ctx.state;
    const mins = Math.floor((run.seconds || 0) / 60), secs = (run.seconds || 0) % 60;
    const done = [...new Set(run.queue.map((x) => x.i))];
    return html`<div class="grid-12 dict-done">
      <section class="span-12 hero" style="grid-template-columns:1fr">
        <div style="position:relative;z-index:1">
          <div class="hero__date">Kết quả · ${rec.title}</div>
          <h1 class="hero__title">${s.ratio == null ? 'Chưa chép câu nào' : html`${pct(s.ratio)}% từ đúng <span class="muted" style="font-size:.5em">${s.n} câu</span>`}</h1>
          <div class="hero__meta">
            <span>${TA.icon('clock')}${mins} phút ${secs} giây</span>
            <span>${TA.icon('check')}${s.self} câu tự chép đúng</span>
            <span>${TA.icon('bulb')}${s.hinted} câu có gợi ý</span>
            <span>${TA.icon('eye')}${s.revealed} câu đã xem đáp án</span>
            ${run.skipped ? html`<span>${run.skipped} câu bỏ qua</span>` : ''}
          </div>
          <div class="row-wrap" style="margin-top:22px">
            ${s.wrong.length ? html`<button type="button" class="btn btn--primary" data-action="retry-wrong">${TA.icon('undo')}Làm lại ${s.wrong.length} câu sai</button>` : ''}
            ${s.wrong.length ? html`<button type="button" class="btn" data-action="log-mistakes">${TA.icon('flag')}Ghi vào sổ lỗi sai</button>` : ''}
            ${canRecord() && done.length && playable(rec) ? html`<button type="button" class="btn" data-action="shadow" aria-pressed="${!!run.shadow}">${TA.icon('message')}Đọc theo</button>` : ''}
            <a class="btn" href="#/dictation/${rec.id}" data-action="leave">Về bài chép</a>
            <a class="btn btn--ghost" href="${backHref(state, rec)}" data-action="leave">${sessionOf(state, rec) ? 'Về buổi học' : 'Danh sách bài chép'}</a>
          </div>
          ${nextBox(state, rec)}
        </div>
      </section>
      <section class="span-6 card">
        <div class="card__head"><h2 class="card__title">Từ nghe sai nhiều nhất</h2></div>
        ${s.missed.length ? html`<div class="row-wrap">${s.missed.map(([w, c]) => html`<button type="button" class="chip chip--outline dict-add__btn" data-add-word="${w}" lang="en" title="Thêm “${w}” vào sổ từ vựng">${w}<small class="muted">×${c}</small></button>`)}</div>
          <p class="xs muted" style="margin-top:10px">Bấm một từ để thêm vào sổ từ vựng (kèm câu ví dụ).</p>` : html`<p class="small muted">Không có từ nào nghe sai.</p>`}
      </section>
      <section class="span-6 card">
        <div class="card__head"><h2 class="card__title">Loại lỗi</h2></div>
        ${s.classes.length ? html`<dl class="dict-classes">${s.classes.map(([c, k]) => html`<dt>${E.ERROR_LABELS[c] || c}</dt><dd class="num">${k}</dd>`)}</dl>
          <p class="xs muted" style="margin-top:10px">Âm cuối và từ chức năng thường do nối âm, dạng yếu: nghe lại đoạn đó ở 0,8× rồi đọc theo.</p>` : html`<p class="small muted">Chưa có lỗi để phân loại.</p>`}
      </section>
      ${TA.harvestTray ? html`<section class="span-12 hv-slot">${TA.harvestTray.render({ key: trayKey(rec) })}</section>` : ''}
      ${run.shadow ? shadowView(rec, done) : ''}
    </div>`;
  }

  const fmtRecTime = (ms) => {
    const s = Math.max(0, Math.floor((ms || 0) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  function shadowToolbar(rec, { showViewToggle = false, showBlind = true } = {}) {
    const speed = Number(run && run.speed) || 1;
    return html`<div class="dict-shadow__toolbar" role="toolbar" aria-label="Điều khiển đọc theo">
      <span class="dict-shadow__speeds" role="group" aria-label="Tốc độ nghe">
        ${SPEEDS.map((x) => html`<button type="button" class="btn btn--sm${speed === x ? ' btn--primary' : ' btn--ghost'}" data-shadow-speed="${x}" aria-pressed="${speed === x}">${fmtSpeed(x)}</button>`)}
      </span>
      <button type="button" class="btn btn--sm${run.shadowLoop ? ' btn--primary' : ''}" data-shadow-loop aria-pressed="${!!run.shadowLoop}">${TA.icon('repeat')}Lặp câu</button>
      ${showBlind ? html`<button type="button" class="btn btn--sm${run.shadowBlind ? ' btn--primary' : ''}" data-shadow-blind aria-pressed="${!!run.shadowBlind}">${TA.icon(run.shadowBlind ? 'eye' : 'eye-off')}${run.shadowBlind ? 'Hiện chữ' : 'Ẩn chữ'}</button>` : ''}
      ${showViewToggle ? html`<span class="spacer"></span>
        <span class="segmented" role="group" aria-label="Kiểu xem">
          <button type="button" data-shadow-view="one" aria-pressed="${run.shadowView !== 'list'}">Từng câu</button>
          <button type="button" data-shadow-view="list" aria-pressed="${run.shadowView === 'list'}">Danh sách</button>
        </span>` : ''}
    </div>`;
  }

  function shadowControls(i) {
    const recd = !!(run.recordings && run.recordings[i]);
    const isRec = run.recording === i;
    const isSync = isRec && run.recMode === 'sync';
    const isPlay = run.playingShadow === i && run.comparing !== i;
    const isListen = run.listening === i && run.comparing !== i;
    const isCompare = run.comparing === i;
    return html`<div class="row-wrap dict-shadow__controls">
      <button type="button" class="btn btn--sm" data-shadow-play="${i}" aria-pressed="${isPlay}">${TA.icon(isPlay ? 'x' : 'play')}${isPlay ? 'Dừng' : 'Nghe câu'}</button>
      <button type="button" class="btn btn--sm" data-shadow-sync="${i}" aria-pressed="${isSync}" title="Nghe mẫu và ghi âm cùng lúc (nên dùng tai nghe tránh vọng)">${TA.icon('headphones')}${isSync ? 'Dừng song song' : 'Nghe & ghi âm'}</button>
      <button type="button" class="btn btn--sm" data-shadow-rec="${i}" aria-pressed="${isRec}">${TA.icon('mic')}${isRec ? 'Dừng ghi' : 'Ghi âm'}</button>
      ${isRec ? html`<span class="dict-rec-time num" data-rec-timer aria-live="off">${fmtRecTime(Date.now() - (run.recStartedAt || Date.now()))}</span>` : ''}
      ${recd ? html`<button type="button" class="btn btn--sm btn--ghost" data-shadow-listen="${i}" aria-pressed="${isListen}">${TA.icon(isListen ? 'x' : 'volume')}${isListen ? 'Dừng nghe' : 'Nghe bản ghi'}</button>` : ''}
      ${recd ? html`<button type="button" class="btn btn--sm btn--ghost" data-shadow-compare="${i}" aria-pressed="${isCompare}">${TA.icon('repeat')}${isCompare ? 'Dừng so sánh' : 'So sánh'}</button>` : ''}
    </div>`;
  }

  function shadowTextBlock(seg) {
    if (run.shadowBlind) {
      return html`<p class="dict-shadow__blind xs muted">${TA.icon('eye-off')}Đang ẩn lời thoại (nhại mù) — bấm Hiện chữ hoặc <kbd>H</kbd> để xem.</p>`;
    }
    return html`<p class="small dict-shadow__text" lang="en">${seg.speaker ? html`<span class="dict-speaker">${seg.speaker}</span> ` : ''}${seg.text}</p>`;
  }

  /** Đọc theo (shadowing): nghe câu gốc, ghi âm giọng mình, nghe lại và so sánh; không chấm, không lưu bản ghi. */
  function shadowView(rec, ids, { inline = false } = {}) {
    // inline: khung nhỏ ngay dưới kết quả một câu đã chấm (câu gốc đã hiện ở trên nên không in lại)
    if (inline && !run.checked) return '';
    if (inline) {
      const i = ids[0];
      return html`<div class="dict-shadow dict-shadow--inline" data-shadow>
        <p class="xs muted dict-shadow__tip">Nói theo câu trên rồi nghe lại để so. Nói song song: nên dùng tai nghe tránh vọng. Bản ghi chỉ nằm trong trang này, không lưu.</p>
        ${shadowToolbar(rec, { showViewToggle: false, showBlind: false })}
        ${shadowControls(i)}
      </div>`;
    }
    return html`<section class="span-12 card dict-shadow" data-shadow>
      <div class="card__head"><h2 class="card__title">Đọc theo</h2><span class="card__hint">bản ghi chỉ nằm trong trang này, không lưu</span></div>
      ${isYoutube(rec) ? html`<div class="dict-shadow__player">${youtubeBox(TA.store.get())}</div>` : ''}
      ${shadowToolbar(rec, { showViewToggle: false, showBlind: true })}
      <p class="xs muted dict-shadow__tip">Nói song song (Nghe &amp; ghi âm): nên dùng tai nghe để tránh tiếng mẫu vọng vào mic.</p>
      <ol class="dict-shadow__list">${ids.map((i) => {
        const seg = eff(rec, i);
        if (!seg) return '';
        return html`<li class="dict-shadow__row${run.playingShadow === i || run.recording === i || run.comparing === i ? ' is-active' : ''}">
          ${shadowTextBlock(seg)}
          ${shadowControls(i)}
        </li>`;
      })}</ol>
    </section>`;
  }

  /** Màn tập trung Đọc theo cả bài (mở thẳng từ màn giới thiệu). */
  function shadowScreen(rec, ctx) {
    const ids = run.shadowIds && run.shadowIds.length ? run.shadowIds : segList(rec).map((s) => s.i);
    const pos = Math.max(0, Math.min(ids.length - 1, run.shadowPos || 0));
    run.shadowPos = pos;
    const curId = ids[pos];
    const seg = eff(rec, curId);
    const st = settingsOf(ctx.state);
    return html`
      <h1 class="sr-only">Đọc theo: ${rec.title}</h1>
      <div class="review-top">
        <button type="button" class="btn btn--ghost btn--icon" data-action="shadow-exit" aria-label="Thoát đọc theo">${TA.icon('x')}</button>
        ${V.meter(pos + 1, ids.length || 1, { label: 'Tiến độ đọc theo' })}
        <div class="review-counts"><span>Câu <b>${pos + 1}</b>/${ids.length}</span></div>
      </div>
      <div class="dict-shell">
        <section class="card dict-card dict-shadow" data-shadow>
          <div class="card__head"><h2 class="card__title">Đọc theo · ${rec.title}</h2><span class="card__hint">bản ghi không lưu</span></div>
          ${isYoutube(rec) ? youtubeBox(ctx.state) : html`<div class="dict-player${isFileVideo(rec) && st.showVideo ? ' is-visible' : ''}" data-player>
            <span class="dict-player__icon" aria-hidden="true">${TA.icon(isTts(rec) ? 'volume' : 'headphones')}</span>
          </div>`}
          ${shadowToolbar(rec, { showViewToggle: true, showBlind: true })}
          ${TA.listenKeys ? TA.listenKeys.bar({ disable: ['s'], prev: pos > 0, next: pos < ids.length - 1, peek: !!run.shadowBlind }) : ''}
          <p class="listen-peek" data-peek lang="en" aria-live="polite" hidden></p>
          <p class="xs muted dict-shadow__tip">Nói song song (Nghe &amp; ghi âm): nên dùng tai nghe để tránh tiếng mẫu vọng vào mic.</p>
          ${run.shadowView === 'list' ? html`<ol class="dict-shadow__list">${ids.map((i, idx) => {
            const s = eff(rec, i);
            if (!s) return '';
            return html`<li class="dict-shadow__row${idx === pos || run.playingShadow === i || run.recording === i || run.comparing === i ? ' is-active' : ''}">
              ${shadowTextBlock(s)}
              ${shadowControls(i)}
            </li>`;
          })}</ol>` : html`<div class="dict-shadow__one">
            ${seg ? shadowTextBlock(seg) : ''}
            ${seg ? shadowControls(curId) : ''}
            <div class="dict-shadow__nav">
              <button type="button" class="btn btn--sm btn--ghost" data-shadow-prev${attr('disabled', pos <= 0)}>${TA.icon('chevron-left')}Câu trước</button>
              <button type="button" class="btn btn--sm" data-shadow-next${attr('disabled', pos >= ids.length - 1)}>Câu tiếp${TA.icon('chevron-right')}</button>
            </div>
          </div>`}
        </section>
        <p class="dict-keys xs muted"><kbd>Tab</kbd> nghe/dừng · <kbd>Shift</kbd> <kbd>Tab</kbd> chậm 0,8× · <kbd>R</kbd> ghi/dừng · <kbd>S</kbd> nghe &amp; ghi song song · <kbd>P</kbd> nghe bản ghi · <kbd>L</kbd> lặp · <kbd>H</kbd> ẩn/hiện chữ · <kbd>←</kbd>/<kbd>→</kbd> chuyển câu</p>
      </div>`;
  }

  // ---------- Đánh dấu câu ----------
  const clock = (t) => {
    if (!Number.isFinite(t)) return '–';
    const m = Math.floor(t / 60), x = t - m * 60;
    return `${m}:${x < 10 ? '0' : ''}${x.toFixed(1).replace('.', ',')}`;
  };

  function markList(rec) {
    const segs = segList(rec);
    const next = run.marks.length;
    return html`${segs.map((s, k) => {
      const e = E.effective(rec, s);
      const marked = run.marks[k];
      const end = k + 1 < run.marks.length ? run.marks[k + 1] : k === segs.length - 1 && run.endMark != null ? run.endMark : null;
      const editing = run.editing === s.i;
      return html`<li class="dict-mark${k === next ? ' is-next' : ''}${marked != null ? ' is-done' : ''}">
        <span class="dict-time num">${marked != null ? `${clock(marked)} → ${end != null ? clock(end) : '…'}` : `${clock(e.start)}–${clock(e.end)}`}</span>
        <div class="dict-mark__text">
          ${editing ? html`<label class="sr-only" for="dict-edit-${s.i}">Sửa lời thoại câu ${k + 1}</label>
            <textarea id="dict-edit-${s.i}" class="input notranslate" rows="2" lang="en" ${shield.input} data-edit-input="${s.i}">${e.text}</textarea>
            <div class="row-wrap" style="margin-top:6px">
              <button type="button" class="btn btn--sm btn--primary" data-edit-save="${s.i}">Lưu lời thoại</button>
              <button type="button" class="btn btn--sm btn--ghost" data-edit-cancel>Huỷ</button>
              ${e.edited ? html`<button type="button" class="btn btn--sm btn--ghost" data-edit-reset="${s.i}">Dùng lại bản gốc</button>` : ''}
            </div>
            <p class="xs muted">Bản gốc giữ nguyên: <span lang="en">${s.text}</span></p>`
          : html`<span lang="en">${s.speaker ? html`<span class="dict-speaker">${s.speaker}</span> ` : ''}${e.text}</span>
            ${e.edited ? html`<span class="chip chip--outline xs">đã sửa chữ</span>` : ''}
            <button type="button" class="link-btn xs" data-edit-text="${s.i}">Sửa lời thoại</button>`}
        </div>
      </li>`;
    })}`;
  }

  function markScreen(rec) {
    const segs = segList(rec);
    const all = run.marks.length === segs.length;
    const hasOv = segs.some((s) => rec.overrides && rec.overrides[s.i] && (rec.overrides[s.i].start != null || rec.overrides[s.i].end != null));
    return html`
      <h1 class="sr-only">Đánh dấu câu: ${rec.title}</h1>
      <div class="review-top">
        <button type="button" class="btn btn--ghost btn--icon" data-action="mark-exit" aria-label="Thoát đánh dấu câu">${TA.icon('x')}</button>
        ${V.meter(run.marks.length, segs.length, { label: 'Số câu đã đánh dấu' })}
        <div class="review-counts"><span>Đã đánh dấu <b data-mark-count>${run.marks.length}</b>/${segs.length}</span></div>
      </div>
      <div class="dict-shell">
        <section class="card dict-card notranslate" ${shield.box}>
          <h2 class="section-title">Đánh dấu câu</h2>
          <p class="small subtle">Bấm <b>Phát từ đầu</b>, rồi nhấn <kbd>Space</kbd> đúng lúc mỗi câu <b>bắt đầu</b>. Nhấn sai thì <kbd>Backspace</kbd>;
            <kbd>←</kbd> / <kbd>→</kbd> lùi, tới 5 giây. Câu cuối: nhấn <kbd>Space</kbd> thêm một lần khi câu kết thúc (không nhấn thì lấy tới hết tệp).
            Mốc mới là của bạn, lời thoại gốc không đổi.${isYoutube(rec) ? ' Video YouTube: đừng bấm vào khung video khi đánh dấu (phím Space lúc đó thuộc về YouTube); lỡ bấm thì bấm ra ngoài khung.' : ''}</p>
          ${isYoutube(rec) ? youtubeBox(TA.store.get()) : html`<div class="dict-player${isVideo(rec) ? ' is-visible' : ''}" data-player>
            <span class="dict-player__icon" aria-hidden="true">${TA.icon('headphones')}</span>
          </div>`}
          <div class="row-wrap dict-controls">
            <button type="button" class="btn btn--primary" data-action="mark-start">${TA.icon('play')}Phát từ đầu</button>
            <button type="button" class="btn" data-action="mark-toggle">Tạm dừng / Phát tiếp</button>
            <span class="dict-time num" data-time aria-live="off">0:00,0</span>
          </div>
          <ol class="dict-marks" data-marks>${markList(rec)}</ol>
          <div class="row-wrap" style="margin-top:16px">
            <button type="button" class="btn btn--primary" data-action="mark-save"${attr('disabled', !all)}>${TA.icon('check')}Lưu mốc</button>
            ${hasOv ? html`<button type="button" class="btn" data-action="mark-reset">Bỏ mốc đã sửa</button>` : ''}
            <span class="spacer"></span>
            <button type="button" class="btn btn--ghost" data-action="mark-exit">Xong</button>
          </div>
        </section>
      </div>`;
  }

  /** Mốc mới từ các lần nhấn Space: [{ i, start, end }]; null khi chưa đủ hoặc không tăng dần. */
  function marksToTimes(rec, duration) {
    const segs = segList(rec);
    if (!run || !segs.length || run.marks.length !== segs.length) return null;
    const out = [];
    for (let k = 0; k < segs.length; k++) {
      const start = run.marks[k];
      const end = k + 1 < segs.length ? run.marks[k + 1] : run.endMark != null ? run.endMark : duration;
      if (!(Number.isFinite(start) && Number.isFinite(end) && end > start)) return null;
      out.push({ i: segs[k].i, start: Math.round(start * 1000) / 1000, end: Math.round(end * 1000) / 1000 });
    }
    return out;
  }

  // ---------- Mẹo chép tập trung ----------
  /**
   * Nói thật về giới hạn: Nhịp không tắt được tiện ích hay phụ đề của máy; kèm việc người học tự làm được.
   * keep: mẹo đã ẩn vẫn dựng (hidden) để nút "Cách tắt" của thông báo tiện ích mở lại được.
   */
  function focusTip(rec, { keep = false } = {}) {
    const off = local.get(TIP_KEY) === '1';
    if (off && !keep) return '';
    const server = !!(TA.storage && TA.storage.mode === 'server');
    return html`<details class="dict-offset dict-focus"${attr('hidden', off)}><summary>Phụ đề hoặc bản dịch vẫn hiện khi đang chép?</summary>
      <div class="dict-offset__body small">
        <p>Nhịp tắt phụ đề của ${isYoutube(rec) ? 'trình phát YouTube' : 'video'} và đề nghị các tiện ích đừng dịch, đừng sửa chữ bạn gõ. Nhưng trình duyệt <strong>không cho trang web tắt tiện ích</strong> (eJOY, Language Reactor…) hay Phụ đề trực tiếp (Live Caption) của máy. Nếu chúng còn hiện, bạn tự tắt bằng một trong các cách sau:</p>
        <ul>
          <li><strong>Chặn tiện ích ở trang Nhịp${isYoutube(rec) ? ' và YouTube' : ''}:</strong> gõ <code>chrome://extensions</code> (Edge: <code>edge://extensions</code>) vào thanh địa chỉ, vào Chi tiết của tiện ích, mục Quyền truy cập trang web, chọn “Khi nhấp vào”. Muốn tiện ích vẫn tự chạy ở trang khác thì chọn “Trên các trang web cụ thể” và đừng thêm ${server ? html`<code>127.0.0.1</code>` : 'trang Nhịp'}${isYoutube(rec) ? html`, <code>youtube-nocookie.com</code>` : ''}. Xong thì tải lại trang.</li>
          <li><strong>Tắt Live Caption:</strong> Chrome, Edge: Cài đặt → Hỗ trợ tiếp cận → Phụ đề trực tiếp. Windows 11: nhấn <kbd>Win</kbd> <kbd>Ctrl</kbd> <kbd>L</kbd>.</li>
          <li><strong>Cửa sổ ẩn danh:</strong> ${server ? 'dán địa chỉ trang này vào cửa sổ ẩn danh. Tiện ích mặc định không chạy ở đó, tiến độ vẫn lưu như thường.' : 'tiện ích mặc định không chạy ở đó, nhưng bạn đang mở bằng index.html nên cửa sổ ẩn danh không thấy bài và tiến độ. Hãy mở Nhịp bằng biểu tượng Nhịp TOEIC trước.'}</li>
          ${server ? html`<li><strong>Hồ sơ trình duyệt riêng để học:</strong> bấm ảnh hồ sơ ở góc trình duyệt, thêm hồ sơ mới, không cài tiện ích và không bật đồng bộ, rồi mở địa chỉ trang này ở đó. Muốn cửa sổ riêng như ứng dụng (Windows): nhấn <kbd>Win</kbd> <kbd>R</kbd>, dán lệnh sau (Chrome thì thay <code>msedge</code> bằng <code>chrome</code>):
            <code class="dict-focus__cmd">msedge --user-data-dir="%LOCALAPPDATA%\\Nhip-tap-trung" --app=${location.origin}</code></li>` : ''}
        </ul>
        <div class="row-wrap"><button type="button" class="btn btn--sm btn--ghost" data-tip-off>Đã hiểu, ẩn mẹo này</button></div>
      </div></details>`;
  }

  // ---------- Phần của bài đã gộp ----------
  /** "TED Talk · phần 2/4" → "Phần 2"; tên khác thì giữ nguyên. */
  const chapterLabel = (c) => { const m = /phần (\d+)(?:\s*\/\s*\d+)?\)?\s*$/iu.exec(c.title || ''); return m ? `Phần ${m[1]}` : c.title || 'Phần'; };
  const chapterOf = (rec, i) => D.chaptersOf(rec).find((c) => i >= c.from && i < c.from + c.count) || null;
  /** Vị trí trong hàng đợi của câu đầu tiên thuộc phần bắt đầu ở câu `from`; −1 khi lượt này không có câu nào của phần đó. */
  function chapterPos(from) {
    const rec = run && D.get(TA.store.get(), run.id);
    const c = rec && D.chaptersOf(rec).find((x) => x.from === from);
    return c ? run.queue.findIndex((q) => q.i >= c.from && q.i < c.from + c.count) : -1;
  }
  function chapterList(rec) {
    const ch = D.chaptersOf(rec);
    if (!ch.length) return '';
    const p = rec.progress || {};
    const can = playable(rec);
    return html`<ol class="dict-chapters" aria-label="Các phần của bài">${ch.map((c) => {
      const done = segList(rec).slice(c.from, c.from + c.count).filter((s) => p[s.i] && p[s.i].tries && p[s.i].best >= E.PARAMS.PASS).length;
      return html`<li><button type="button" class="dict-chapter" data-start-at="${c.from}"${attr('disabled', !can)} title="${c.title}">
        <span class="dict-chapter__name">${chapterLabel(c)}</span><span class="xs muted num">${done}/${c.count} câu đạt</span></button></li>`;
    })}</ol>
    <div class="row-wrap dict-chapters__foot"><button type="button" class="btn btn--sm btn--ghost" data-dict-split title="Các bài cũ trở lại, tiến độ giữ nguyên">${TA.icon('undo')}Tách lại thành ${ch.length} bài</button></div>`;
  }
  /** Chuyển phần ngay khi đang chép. */
  function chapterJump(rec, i) {
    const ch = D.chaptersOf(rec).filter((c) => chapterPos(c.from) >= 0);
    if (ch.length < 2) return '';
    return html`<details class="dict-nudge"><summary>Chuyển sang phần khác</summary>
      <div class="row-wrap dict-nudge__body dict-chapter-jump">${ch.map((c) => html`<button type="button" class="btn btn--sm${i >= c.from && i < c.from + c.count ? ' btn--primary' : ''}" data-chapter-jump="${c.from}"${i >= c.from && i < c.from + c.count ? raw(' aria-current="true"') : ''}>${chapterLabel(c)}</button>`)}</div></details>`;
  }
  /** Liên kết cũ tới bài đã gộp: chỉ sang đúng câu trong bài mới. */
  function mergedNotice({ rec, chapter }, query) {
    const q = query && /^\d+$/.test(String(query.i ?? '')) ? Number(query.i) : null;
    const idx = chapter.src && Array.isArray(chapter.src.idx) ? chapter.src.idx : null;
    const k = q == null ? 0 : idx ? Math.max(0, idx.indexOf(q)) : Math.min(q, chapter.count - 1);
    return V.empty({ icon: 'layers', title: 'Bài này đã được gộp', text: `Các câu và tiến độ nằm trong bài “${rec.title}”.`, actions: html`<a class="btn btn--primary" href="#/dictation/${rec.id}?i=${chapter.from + k}">Mở bài đã gộp</a>` });
  }

  // ---------- Cụm bài ----------
  const clusterHref = (id) => `#/dictation?cum=${encodeURIComponent(id)}`;
  const lessonsText = (p) => `${p.lessonsDone}/${p.lessons} bài xong · ${p.done}/${p.total} câu đạt`;

  function clusterCards(state, groups) {
    if (!groups.length) return '';
    return html`<section class="dict-clusters" aria-label="Các cụm bài"><div class="stack-sm">${groups.map((c) => {
      const p = D.clusterProgress(state, c);
      return html`<article class="card card--flat card--pad-sm dict-cluster">
        <span class="dict-item__icon" aria-hidden="true">${TA.icon('layers')}</span>
        <div class="dict-cluster__main">
          <a class="dict-cluster__title" href="${clusterHref(c.id)}">${c.title}</a>
          <div class="xs muted">${lessonsText(p)}</div>
          ${V.meter(p.done, p.total || 1, { thin: true, label: `Số câu đạt của cụm ${c.title}` })}
        </div>
        ${p.next ? html`<button type="button" class="btn btn--sm btn--primary" data-lesson-start="${p.next.id}" title="${p.next.title}">${TA.icon('play')}${p.attempted ? 'Chép tiếp' : 'Bắt đầu'}</button>` : html`<span class="chip">${TA.icon('check')}Xong cả cụm</span>`}
      </article>`;
    })}</div></section>`;
  }
  /** Nhãn "Tên cụm · bài 2/5" của một bài; c lấy từ D.clusterIndex (không thuộc cụm thì ''). */
  function clusterChip(c) {
    return c ? html`<a class="chip chip--outline dict-cluster-chip" href="${clusterHref(c.id)}">${TA.icon('layers')}<span class="truncate">${c.title}</span> · bài ${c.at}/${c.count}</a>` : '';
  }
  /** Màn giới thiệu: bài đang ở đâu trong cụm, sang bài trước, bài sau. */
  function clusterBar(state, rec) {
    const c = rec.cluster && D.getCluster(state, rec.cluster.id);
    if (!c) return '';
    const k = c.items.findIndex((x) => x.id === rec.id), prev = c.items[k - 1], next = c.items[k + 1];
    return html`<nav class="dict-cluster-bar" aria-label="Cụm bài">
      ${clusterChip({ id: c.id, title: c.title, at: k + 1, count: c.items.length })}<span class="spacer"></span>
      ${prev ? html`<a class="btn btn--sm btn--ghost" href="#/dictation/${prev.id}" title="${prev.title}">${TA.icon('chevron-left')}Bài trước</a>` : ''}
      ${next ? html`<a class="btn btn--sm btn--ghost" href="#/dictation/${next.id}" title="${next.title}">Bài sau${TA.icon('chevron-right')}</a>` : ''}
    </nav>`;
  }

  /** Gợi ý cụm cho các bài trong `list` cùng buổi, cùng video; bấm Ẩn thì không gợi ý nhóm đó nữa (máy này). */
  const hiddenSuggest = () => { try { const x = JSON.parse(local.get(SUGGEST_KEY) || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
  function suggestBox(state, list) {
    const ids = new Set(list.map((d) => d.id)), off = hiddenSuggest();
    const all = D.suggestClusters(state).filter((g) => !off.includes(g.key) && g.ids.every((x) => ids.has(x)));
    if (!all.length) return '';
    return html`<div class="stack-sm dict-suggest">${all.slice(0, 3).map((g) => html`<div class="callout callout--quiet">${TA.icon('layers')}<div>
      <p><strong>${g.title}</strong>: ${g.ids.length} bài cùng ${isVideo(D.get(state, g.ids[0])) ? 'một video' : 'một tệp nghe'}. Xếp thành cụm để chép lần lượt, khỏi tìm từng bài.</p>
      <div class="row-wrap"><button type="button" class="btn btn--sm btn--primary" data-suggest-make="${g.key}">Tạo cụm</button><button type="button" class="btn btn--sm btn--ghost" data-suggest-off="${g.key}">Ẩn gợi ý</button></div>
    </div></div>`)}</div>`;
  }

  // Chọn nhiều bài (trang danh sách, tab buổi học): scope là nơi đang chọn
  const pick = { scope: '', ids: new Set(), title: '', into: '' };
  const picking = (scope) => !!scope && pick.scope === scope;
  const resetPick = (scope = '') => Object.assign(pick, { scope, ids: new Set(), title: '', into: '' });
  const pickButton = (scope) => html`<button type="button" class="btn btn--sm" data-pick-open="${scope}">${TA.icon('check')}Chọn nhiều bài</button>`;
  const pickedIn = (state, list) => list.filter((d) => pick.ids.has(d.id) && D.get(state, d.id));
  function pickBar(state, list) {
    const on = pickedIn(state, list);
    const groups = D.clusters(state);
    return html`<form class="card card--flat card--pad-sm dict-pick" data-pick-form novalidate aria-label="Xếp các bài đã chọn">
      <p class="small">Đã chọn <strong>${on.length}</strong> bài. Cụm giữ từng bài riêng và chép lần lượt; gộp thì nhiều đoạn của một video thành một bài.</p>
      <div class="row-wrap dict-pick__row">
        ${groups.length ? html`<label class="field"><span class="field__label">Đưa vào</span><select class="input" name="into" data-pick-into><option value="">Cụm mới</option>${groups.map((c) => html`<option value="${c.id}"${attr('selected', pick.into === c.id)}>${c.title}</option>`)}</select></label>` : ''}
        ${pick.into ? '' : html`<label class="field dict-pick__name"><span class="field__label">Tên cụm</span><input class="input" type="text" name="title" maxlength="120" autocomplete="off" data-pick-title value="${pick.title}" placeholder="${on.length ? D.commonTitle(on) : 'Đặt tên cho cụm'}"></label>`}
      </div>
      <div class="row-wrap">
        <button type="submit" class="btn btn--primary"${attr('disabled', on.length < (pick.into ? 1 : 2))}>${pick.into ? 'Thêm vào cụm' : 'Tạo cụm'}</button>
        <button type="button" class="btn" data-pick-merge${attr('disabled', on.length < 2)}>Gộp thành 1 bài</button>
        <span class="spacer"></span>
        <button type="button" class="btn btn--ghost" data-pick-close>Thôi chọn</button>
      </div>
    </form>`;
  }
  /** Các dòng tick; cụm của mọi bài tra từ một bảng dựng một lần. */
  function pickRows(state, list) {
    const index = D.clusterIndex(state);
    return html`<div class="stack-sm">${list.map((d) => pickRow(d, index.get(d.id)))}</div>`;
  }
  function pickRow(d, c) {
    const p = E.progressOf(d);
    return html`<label class="card card--flat card--pad-sm dict-item dict-pick-row">
      <input type="checkbox" data-pick-id="${d.id}"${attr('checked', pick.ids.has(d.id))}>
      <span class="dict-pick-row__text"><span class="dict-pick-row__title">${d.title}</span>
        <span class="xs muted">${[`${segList(d).length} câu`, mediaLabel(d), `${p.done}/${p.total} câu đạt`, c ? `cụm ${c.title}` : '', d.contentOwned ? 'tài liệu lớp' : ''].filter(Boolean).join(' · ')}</span></span>
    </label>`;
  }

  let renaming = '';   // cụm đang đổi tên
  function clusterPage(state, id) {
    const c = D.getCluster(state, id);
    if (!c) return V.empty({ icon: 'layers', title: 'Không tìm thấy cụm bài', text: 'Cụm đã được bỏ, hoặc không còn bài nào. Các bài chép vẫn ở trong danh sách.', actions: html`<a class="btn btn--primary" href="#/dictation">Danh sách bài chép</a>` });
    const p = D.clusterProgress(state, c);
    const ids = c.items.map((d) => d.id);
    return html`
      <nav class="crumbs"><a href="#/dictation">Chép chính tả</a>${TA.icon('chevron-right')}<span>Cụm bài</span></nav>
      <header class="page-head">
        <div class="page-head__text">
          ${renaming === id ? html`<form class="row-wrap dict-rename" data-cluster-rename="${id}" novalidate><label class="sr-only" for="dict-cluster-name">Tên cụm</label>
            <input class="input" id="dict-cluster-name" name="title" type="text" maxlength="120" autocomplete="off" value="${c.title}"><button type="submit" class="btn btn--primary">Lưu tên</button><button type="button" class="btn btn--ghost" data-rename-cancel>Huỷ</button></form>`
            : html`<h1 class="page-title dict-cluster-name">${c.title}</h1>`}
          <p class="page-lede">${lessonsText(p)}</p>
        </div>
        <div class="row-wrap">${p.next ? html`<button type="button" class="btn btn--primary" data-lesson-start="${p.next.id}">${TA.icon('play')}${p.attempted ? 'Chép tiếp' : 'Bắt đầu'}: bài ${ids.indexOf(p.next.id) + 1}</button>` : html`<span class="chip">${TA.icon('check')}Xong cả cụm</span>`}</div>
      </header>
      ${V.meter(p.done, p.total || 1, { label: 'Số câu đạt của cả cụm' })}
      <ol class="dict-cluster-list">${c.items.map((d, k) => {
        const x = E.progressOf(d), ses = sessionOf(state, d);
        const move = (delta, icon, label, off) => html`<button type="button" class="btn btn--sm btn--ghost btn--icon${delta < 0 ? ' dict-up' : ''}" data-cluster-move="${d.id}:${delta}" aria-label="${label} “${d.title}”" title="${label}"${off ? raw(' aria-disabled="true"') : ''}>${TA.icon(icon)}</button>`;
        return html`<li class="card card--flat card--pad-sm dict-cluster-row">
          <span class="dict-cluster-row__n num" aria-hidden="true">${k + 1}</span>
          <div class="dict-cluster-row__text"><a href="#/dictation/${d.id}">${d.title}</a>
            <span class="xs muted">${[`${x.done}/${x.total} câu đạt`, mediaLabel(d), ses ? TA.sessions.label(state, ses) : ''].filter(Boolean).join(' · ')}</span></div>
          <div class="dict-cluster-row__act">${move(-1, 'chevron-down', 'Đưa lên', k === 0)}${move(1, 'chevron-down', 'Đưa xuống', k === c.items.length - 1)}
            <button type="button" class="btn btn--sm btn--ghost btn--icon" data-cluster-drop="${d.id}" aria-label="Bỏ “${d.title}” khỏi cụm" title="Bỏ khỏi cụm (bài vẫn còn)">${TA.icon('x')}</button></div>
        </li>`;
      })}</ol>
      <div class="row-wrap dict-cluster-foot">
        ${renaming === id ? '' : html`<button type="button" class="btn btn--sm" data-rename-open="${id}">${TA.icon('pen')}Đổi tên</button>`}
        ${D.mergeProblem(state, ids) ? '' : html`<button type="button" class="btn btn--sm" data-cluster-merge="${id}">${TA.icon('layers')}Gộp cả cụm thành 1 bài</button>`}
        <button type="button" class="btn btn--sm btn--ghost" data-cluster-clear="${id}">Bỏ cụm</button>
      </div>`;
  }

  /** Mở bài và chép ngay: câu chưa chép, không còn thì câu chưa đạt, đã đạt hết thì từ đầu. Chưa phát được thì mở màn giới thiệu. */
  function startLesson(ctx, id, opts = {}) {
    const rec = D.get(TA.store.get(), id);
    if (!rec) return false;
    const p = E.progressOf(rec);
    const ok = segList(rec).length && playable(rec) && begin(rec, p.fresh.length ? 'continue' : p.wrong.length ? 'wrong' : 'all', opts);
    ctx.navigate(ok ? `/dictation/${id}?i=${run.queue[0].i}` : `/dictation/${id}`);
    return !!ok;
  }
  const dropRun = (ids) => { if (run && ids.includes(run.id)) { player.halt(); stopShadow(); revokeRecordings(); run = null; } };

  /** Gộp các bài `ids` (hỏi trước, có Hoàn tác); trả về bài mới hoặc null. */
  async function mergeLessons(ctx, ids, title) {
    const why = D.mergeProblem(TA.store.get(), ids);
    if (why) { toast(why, { type: 'info', timeout: 6000 }); return null; }
    const ok = await TA.ui.confirm({ title: `Gộp ${ids.length} bài thành một?`, message: 'Các câu nối theo thứ tự trong video, mỗi bài cũ thành một phần. Tiến độ, mốc và chữ bạn đã sửa, ghi chú và lỗi sai đều giữ nguyên. Tách lại lúc nào cũng được.', confirmLabel: 'Gộp bài' });
    if (!ok) return null;
    let rec = null;
    TA.store.update((s) => { rec = D.merge(s, ids, { title }); });
    if (!rec) { toast('Chưa gộp được: các bài vừa thay đổi ở cửa sổ khác. Thử lại nhé.', { type: 'error' }); return null; }
    dropRun(ids);
    const id = rec.id;
    resetPick();
    ctx.navigate(`/dictation/${id}`);
    toast(`Đã gộp ${ids.length} bài thành “${rec.title}”`, { type: 'ok', timeout: 8000, action: { label: 'Hoàn tác', run: () => splitLesson(ctx, D.get(TA.store.get(), id)) } });
    return rec;
  }
  /** Tách bài đã gộp về các bài cũ rồi mở cụm của chúng, hoặc danh sách. */
  function splitLesson(ctx, rec) {
    if (!rec) return null;
    let made = null;
    const old = rec.id;
    dropRun([old]);
    TA.store.update((s) => { made = D.split(s, old); });
    if (!made) return null;
    const c = made[0].cluster;
    TA.router.navigate(c ? clusterHref(c.id).slice(1) : backHref(TA.store.get(), made[0]).slice(1));
    toast(`Đã tách lại thành ${made.length} bài, tiến độ giữ nguyên`, { type: 'ok' });
    return made;
  }

  /** Sự kiện của cụm, gợi ý, chọn nhiều; dùng chung cho danh sách, trang cụm, màn giới thiệu, tab buổi học. */
  function bindClusters(root, ctx, scope) {
    const draw = () => ctx.rerender();
    /** Nút vừa bấm mất sau khi vẽ lại: đưa tiêu điểm tới phần tử đầu tiên tìm thấy, không để rơi về đầu trang. */
    const focusOn = (...sels) => {
      const box = root.isConnected ? root : document;
      const el = sels.reduce((x, sel) => x || (sel && box.querySelector(sel)), null);
      if (!el) return;
      if (/^H\d$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
      el.focus();
    };
    const change = (fn) => { let r; TA.store.update((s) => { r = fn(s); }, { quiet: true }); return r; };
    const ids = () => [...pick.ids].filter((x) => D.get(TA.store.get(), x));
    ctx.on('click', '[data-lesson-start]', (e, b) => startLesson(ctx, b.dataset.lessonStart));
    ctx.on('click', '[data-suggest-make]', (e, b) => {
      const g = D.suggestClusters(TA.store.get()).find((x) => x.key === b.dataset.suggestMake);
      if (!g) { draw(); return; }
      const made = change((s) => D.setCluster(s, g.ids, { title: g.title }).id);
      toast(`Đã tạo cụm “${g.title}” (${g.ids.length} bài)`, { type: 'ok', action: { label: 'Hoàn tác', run: () => { change((s) => { D.clearCluster(s, g.ids); }); if (root.isConnected) draw(); } } });
      draw();
      focusOn(`.dict-cluster__title[href="${clusterHref(made)}"]`, '[data-pick-open]');
    });
    ctx.on('click', '[data-suggest-off]', (e, b) => {
      local.set(SUGGEST_KEY, JSON.stringify([...hiddenSuggest(), b.dataset.suggestOff].slice(-200)));
      draw();
      focusOn('[data-suggest-off]', '.dict-loose__head .section-title', '[data-pick-open]');
    });
    // Chọn nhiều
    ctx.on('click', '[data-pick-open]', (e, b) => { resetPick(b.dataset.pickOpen); draw(); focusOn('[data-pick-id]'); });
    ctx.on('click', '[data-pick-close]', () => { resetPick(); draw(); focusOn('[data-pick-open]'); });
    ctx.on('change', '[data-pick-id]', (e, el) => { if (el.checked) pick.ids.add(el.dataset.pickId); else pick.ids.delete(el.dataset.pickId); draw(); });
    ctx.on('input', '[data-pick-title]', (e, el) => { pick.title = el.value; });
    ctx.on('change', '[data-pick-into]', (e, el) => { pick.into = el.value; draw(); });
    ctx.on('submit', '[data-pick-form]', (e) => {
      e.preventDefault();
      const on = ids();
      if (on.length < (pick.into ? 1 : 2)) return;
      const title = pick.title.trim() || D.commonTitle(on.map((x) => D.get(TA.store.get(), x)));
      const c = change((s) => { const x = D.setCluster(s, on, pick.into ? { id: pick.into } : { title }); return x && { id: x.id, title: x.title, n: x.items.length }; });
      if (!c) return;
      resetPick();
      toast(`Cụm “${c.title}” có ${c.n} bài`, { type: 'ok' });
      ctx.navigate(clusterHref(c.id).slice(1));
    });
    ctx.on('click', '[data-pick-merge]', () => mergeLessons(ctx, ids(), pick.title.trim() || undefined));
    // Trang cụm
    ctx.on('click', '[data-cluster-move]', (e, b) => {
      const at = b.dataset.clusterMove.lastIndexOf(':'), id = b.dataset.clusterMove.slice(0, at);
      if (!change((s) => D.moveInCluster(s, id, Number(b.dataset.clusterMove.slice(at + 1))))) return;
      draw();
      const st = TA.store.get(), d = D.get(st, id), c = D.getCluster(st, d.cluster.id);
      announce(`${d.title}: vị trí ${c.items.findIndex((x) => x.id === id) + 1} trên ${c.items.length}`);
    });
    ctx.on('click', '[data-cluster-drop]', (e, b) => {
      const id = b.dataset.clusterDrop, st = TA.store.get(), d = D.get(st, id), c = d && d.cluster && D.getCluster(st, d.cluster.id);
      if (!c) return;
      const order = c.items.map((x) => x.id);
      change((s) => { D.clearCluster(s, id); });
      toast(`Đã bỏ “${d.title}” khỏi cụm, bài vẫn còn trong danh sách`, { action: { label: 'Hoàn tác', run: () => { change((s) => { D.clearCluster(s, order); D.setCluster(s, order, { id: c.id, title: c.title }); }); if (root.isConnected) draw(); } } });
      draw();
      // Bài kế lên đúng chỗ bài vừa bỏ; bỏ bài cuối thì về bài trước; hết cụm thì nút của trang trống
      const k = order.indexOf(id), near = order[k + 1] || order[k - 1];
      focusOn(near && `[data-cluster-drop="${near}"]`, '.dict-cluster-name', '.empty a');
    });
    ctx.on('click', '[data-rename-open]', (e, b) => { renaming = b.dataset.renameOpen; draw(); const t = root.querySelector('#dict-cluster-name'); if (t) { t.focus(); t.select(); } });
    const endRename = () => { renaming = ''; draw(); const b = root.querySelector('[data-rename-open]'); if (b) b.focus(); };
    ctx.on('click', '[data-rename-cancel]', endRename);
    ctx.on('keydown', '[data-cluster-rename]', (e) => { if (e.key === 'Escape') { e.preventDefault(); endRename(); } });
    ctx.on('submit', '[data-cluster-rename]', (e, form) => {
      e.preventDefault();
      const t = form.querySelector('input').value;
      if (!change((s) => D.renameCluster(s, form.dataset.clusterRename, t))) { toast('Tên cụm không được để trống', { type: 'info' }); return; }
      endRename();
    });
    ctx.on('click', '[data-cluster-merge]', (e, b) => { const c = D.getCluster(TA.store.get(), b.dataset.clusterMerge); if (c) mergeLessons(ctx, c.items.map((d) => d.id), c.title); });
    ctx.on('click', '[data-cluster-clear]', async (e, b) => {
      const c = D.getCluster(TA.store.get(), b.dataset.clusterClear);
      if (!c || !(await TA.ui.confirm({ title: `Bỏ cụm “${c.title}”?`, message: `${c.items.length} bài trong cụm vẫn còn, tiến độ giữ nguyên. Chỉ tên cụm và thứ tự bài bị bỏ.`, confirmLabel: 'Bỏ cụm' }))) return;
      change((s) => { D.clearCluster(s, c.items.map((d) => d.id)); });
      toast('Đã bỏ cụm');
      ctx.navigate('/dictation');
    });
    if (!scope) return;
    ctx.cleanup(() => { if (!root.isConnected) renaming = ''; });
  }

  // ---------- Màn kết quả: bài tiếp trong cụm ----------
  const nextLesson = (state, rec) => D.nextInCluster(state, rec.id, { unfinished: true });
  function nextBox(state, rec) {
    if (!rec.cluster) return '';
    const next = nextLesson(state, rec);
    if (!next) return html`<p class="small dict-next">${TA.icon('check')}Các bài khác trong cụm đã xong. <a href="${clusterHref(rec.cluster.id)}" data-action="leave">Xem cụm</a></p>`;
    return html`<div class="dict-next">
      <button type="button" class="btn" data-next-lesson="${next.id}"><span>Bài tiếp: ${next.title}</span>${TA.icon('arrow-right')}</button>
      <label class="check"><input type="checkbox" data-auto-next${attr('checked', local.get(AUTO_KEY) === '1')}> Tự sang bài tiếp</label>
      <p class="small dict-next__count" data-next-count hidden><span>Sang bài tiếp sau <b class="num" data-next-left>3</b> giây</span> <button type="button" class="btn btn--sm" data-next-stop>Ở lại <kbd>Esc</kbd></button>
        <span class="dict-next__bar" aria-hidden="true"><span></span></span></p>
    </div>`;
  }
  /** Đếm ngược chỉ chạy một lần mỗi lượt, khi chép hết hàng câu (không phải thoát giữa chừng, không phải lượt ôn); bấm chuột, nhấn phím hay chuyển tiêu điểm là dừng. */
  function mountNext(root, ctx, rec) {
    const box = root.querySelector('[data-next-count]');
    const next = nextLesson(TA.store.get(), rec);
    if (!next) return;
    const mine = run;
    let timer = 0;
    const stop = (say) => {
      clearTimeout(timer);
      timer = 0;
      if (typeof mine.autoAt === 'number') { mine.autoAt = 'off'; if (say) announce('Đã dừng, ở lại trang kết quả'); }
      if (box) box.hidden = true;
    };
    const go = () => { const o = { mode: mine.mode, ratio: mine.ratio, hints: mine.hints, speed: mine.speed }; stop(); startLesson(ctx, next.id, o); };
    const tick = () => {
      timer = 0;
      if (run !== mine || typeof mine.autoAt !== 'number') return;
      if (document.hidden || document.querySelector('.panel, .dialog[open], .palette')) { stop(); return; }
      const left = mine.autoAt - Date.now();
      if (left <= 0) { go(); return; }
      const n = root.querySelector('[data-next-left]');
      if (n) n.textContent = String(Math.ceil(left / 1000));
      timer = setTimeout(tick, Math.min(200, left));
    };
    if (mine.autoAt === undefined) {
      const ok = mine.completed && mine.which !== 'due' && mine.which !== 'wrong' && Object.keys(mine.first).length && local.get(AUTO_KEY) === '1';
      mine.autoAt = ok ? Date.now() + AUTO_WAIT : 'off';
      if (ok) announce(`Sang bài “${next.title}” sau 3 giây. Nhấn Esc để ở lại.`);
    }
    if (typeof mine.autoAt === 'number') {
      if (box) box.hidden = false;
      const bar = box && box.querySelector('.dict-next__bar');
      if (bar && TA.motion && TA.motion.reduced()) bar.hidden = true;
      else if (bar) bar.firstElementChild.style.animationDelay = `${mine.autoAt - AUTO_WAIT - Date.now()}ms`;   // vẽ lại giữa chừng: chạy tiếp
      tick();
    }
    ctx.on('click', '[data-next-lesson]', go);
    ctx.on('change', '[data-auto-next]', (e, el) => { local.set(AUTO_KEY, el.checked ? '1' : '0'); });
    ctx.on('click', '*', (e) => { if (timer && !e.target.closest('[data-next-lesson]')) stop(true); });
    if (!timer) return;
    // Phím nào cũng dừng (Tab, mũi tên…): người dùng bàn phím không bị kéo đi giữa chừng. Gắn sau một nhịp để phím Enter vừa kết thúc
    // lượt chép không tự dừng; giữ phím (repeat) không tính. Trình đọc màn hình chuyển tiêu điểm không qua phím: nghe focusin,
    // sau khi router đặt xong tiêu điểm đầu trang.
    const onKey = (e) => { if (!timer || e.repeat) return; if (e.key === 'Escape') e.preventDefault(); stop(true); };
    const onFocus = () => { if (timer) stop(true); };
    const arm = [setTimeout(() => document.addEventListener('keydown', onKey, true), 0), setTimeout(() => root.addEventListener('focusin', onFocus), 300)];
    ctx.cleanup(() => {
      clearTimeout(timer);
      timer = 0;
      arm.forEach(clearTimeout);
      document.removeEventListener('keydown', onKey, true);
      root.removeEventListener('focusin', onFocus);
    });
  }

  // ---------- Danh sách mọi bài ----------
  const HUB = 'hub';
  function hubPage(ctx) {
    const state = ctx.state;
    if (ctx.query && ctx.query.cum) return clusterPage(state, ctx.query.cum);
    const list = U.sortBy(state.dictations || [], (d) => d.updatedAt || d.createdAt || '', -1);
    const due = D.dueSegments(state);
    return html`
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Chép chính tả</h1>
          <p class="page-lede">Nghe từng câu, gõ lại, so từng từ. Câu chưa đạt quay lại hôm sau. Chép xong một bài có mục Đọc theo (shadowing): nói theo, ghi âm rồi nghe lại.</p>
        </div>
        ${list.length ? html`<div class="row-wrap"><a class="btn btn--primary" href="#/dictation/new">${TA.icon('plus')}Tạo từ video và phụ đề</a></div>` : ''}
      </header>
      ${due.length ? html`<div style="margin-bottom:18px">${V.callout(html`<strong>${due.length} câu đến lượt ôn</strong> trong ${new Set(due.map((x) => x.dictation.id)).size} bài. <a href="#/dictation/${due[0].dictation.id}?on=1">Ôn ngay</a>`, { icon: 'repeat' })}</div>` : ''}
      ${list.length ? hubLists(state, list, due)
        : V.empty({
          icon: 'headphones',
          title: 'Chưa có bài chép chính tả',
          text: 'Nghe từng câu rồi gõ lại. Chép xong thì đọc theo để luyện nói.',
          // Hai lối vào ngay trong khung; "Lấy từ buổi học" chỉ hiện khi đã có buổi
          actions: html`<a class="btn btn--primary" href="#/dictation/new">${TA.icon('plus')}Có video hoặc âm thanh</a>${(state.sessions || []).length ? html`<a class="btn" href="#/calendar">${TA.icon('book')}Lấy từ buổi học</a>` : ''}`,
        })}`;
  }

  /** Đang chọn nhiều: mọi bài thành ô tick. Không thì cụm ở trên, gợi ý cụm, rồi các bài chưa vào cụm nào. */
  function hubLists(state, list, due) {
    if (picking(HUB)) return html`${pickBar(state, list)}${pickRows(state, list)}`;
    const groups = D.clusters(state);
    const loose = list.filter((d) => !d.cluster);
    return html`
      ${clusterCards(state, groups)}
      ${suggestBox(state, list)}
      ${loose.length ? html`<section class="dict-loose">
        ${list.length > 1 ? html`<div class="row-wrap dict-loose__head"><h2 class="section-title">${groups.length ? 'Bài chưa vào cụm' : 'Các bài'}</h2><span class="spacer"></span>${pickButton(HUB)}</div>` : ''}
        <div class="stack-sm">${loose.map((d) => listItem(state, d, due))}</div>
      </section>` : html`<div class="row-wrap">${pickButton(HUB)}</div>`}`;
  }

  function listItem(state, d, due) {
    const p = E.progressOf(d);
    const ses = d.sessionId ? TA.sessions.get(state, d.sessionId) : null;
    const nDue = due.filter((x) => x.dictation.id === d.id).length;
    return html`<a class="card card--flat card--pad-sm dict-item" href="#/dictation/${d.id}">
      <div class="row" style="align-items:center">
        <span class="dict-item__icon" aria-hidden="true">${TA.icon(isTts(d) ? 'volume' : 'headphones')}</span>
        <div style="flex:1;min-width:0">
          <div class="truncate" style="font-weight:600">${d.title}</div>
          <div class="row-wrap xs muted" style="margin-top:4px"><span>${[`${segList(d).length} câu`, mediaLabel(d), ses ? TA.sessions.label(state, ses) : ''].filter(Boolean).join(' · ')}</span>${nDue ? html`<span class="chip chip--warn">${nDue} câu đến hạn</span>` : ''}</div>
        </div>
        <div style="width:96px;text-align:right" class="stack-sm"><span class="small num">${p.done}/${p.total}</span>${V.meter(p.done, p.total || 1, { thin: true, label: 'Số câu đạt' })}</div>
      </div>
    </a>`;
  }

  // ---------- Xoá bài ----------
  /**
   * Xoá bài khỏi ứng dụng. Bài của nội dung lớp không bị thêm lại khi đồng bộ (TA.content.ignore); tệp trong kho tệp (video, âm thanh
   * người học đưa vào) bị xoá khi không còn bài nào dùng, để không để lại tệp hàng GB mà không ai thấy.
   */
  function removeRecord(rec) {
    TA.store.update((s) => {
      if (rec.contentKey && TA.content && TA.content.ignore) TA.content.ignore(s, rec.contentKey);
      D.remove(s, rec.id);
    });
    const id = rec.media && rec.media.fileId;
    const used = (TA.store.get().dictations || []).some((d) => d.media && d.media.fileId === id);
    if (id && !used && TA.storage && TA.storage.files) {
      try { Promise.resolve(TA.storage.files.remove(id)).catch(() => {}); } catch { /* không có kho tệp */ }
    }
  }

  // ---------- Thêm từ, sổ lỗi sai ----------
  /** Mở panel "Thêm từ vựng" điền sẵn từ và câu ví dụ (câu đang chép), gắn buổi của bài. */
  function addWord(rec, word, example) {
    if (!TA.forms || !TA.forms.vocab) return;
    const ses = sessionOf(TA.store.get(), rec);
    TA.forms.vocab({ date: ses ? ses.date : U.todayISO(), sessionId: rec.sessionId || undefined });
    const form = typeof document !== 'undefined' && document.getElementById('vocab-form');
    if (!form) return;
    const set = (name, v) => { const el = form.elements[name]; if (el && v) { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); } };
    set('word', word);
    set('example', example);
    const det = form.querySelector('details');
    if (det && example) det.open = true;
    const meaning = form.elements.meaning;
    if (meaning) setTimeout(() => meaning.focus(), 80);
  }

  /**
   * Bài tự luyện "Chép chính tả: <tên>" trong sổ lỗi sai: một lỗi nghe cho mỗi câu chép lần đầu chưa đạt (q: câu, chosen: chữ gõ
   * sai gần nhất, answer: câu gốc); câu đã chép lại đạt trong lượt thì lỗi được đánh dấu đã sửa.
   */
  function logMistakes(rec) {
    const s = runStats();
    const today = U.todayISO();
    const title = `Chép chính tả: ${rec.title}`.slice(0, 200);
    const part = (rec.tags || []).map((t) => (String(t).match(/^part-([1-4])$/) || [])[1]).find(Boolean);
    let added = 0, updated = 0;
    TA.store.update((st) => {
      let ex = st.exercises.find((e) => e.kind === 'self' && e.title === title && (e.sessionId || null) === (rec.sessionId || null));
      if (!ex) {
        ex = TA.exercises.add(st, { title, kind: 'self', scope: part || 'L', sessionId: rec.sessionId, date: today, status: 'done', doneAt: today,
          note: 'Lỗi nghe từ bài chép chính tả (Nhịp ghi khi bạn bấm "Ghi vào sổ lỗi sai").' });
      }
      ex.mistakes = ex.mistakes || [];
      for (const i of s.wrong) {
        const seg = eff(rec, i);
        if (!seg) continue;
        const chosen = run.lastTyped[i] || '(không gõ)';
        const m = ex.mistakes.find((x) => x.dictation && x.dictation.id === rec.id && x.dictation.i === i);
        if (m) {
          const was = `${m.q}|${m.chosen}`;
          const reopened = m.fixed && (run.best[i] ?? 0) < E.PARAMS.PASS;
          Object.assign(m, { q: seg.text, chosen, answer: seg.text, fixed: false });
          if (reopened || was !== `${m.q}|${m.chosen}`) updated += 1;
        } else {
          ex.mistakes.push({ ...TA.exercises.newMistake({ q: seg.text, errorType: 'listening', chosen, answer: seg.text }), dictation: { id: rec.id, i } });
          added += 1;
        }
      }
      // Câu đã chép lại đạt trong lượt này: lỗi của câu đó là đã sửa
      for (const m of ex.mistakes) if (m.dictation && m.dictation.id === rec.id && (run.best[m.dictation.i] ?? 0) >= E.PARAMS.PASS) m.fixed = true;
      ex.doneAt = today;
      ex.updatedAt = new Date().toISOString();
    }, { quiet: true });
    toast(added + updated ? `Đã ghi ${added + updated} lỗi nghe vào Sổ lỗi sai` : 'Các lỗi của lượt này đã có trong Sổ lỗi sai', { action: { label: 'Mở sổ', run: () => TA.router.navigate('/mistakes') } });
    return { added, updated };
  }

  // ---------- Đăng ký trang ----------
  TA.registry.page({
    id: 'dictations', path: '/dictation', title: 'Chép chính tả',
    nav: {
      section: 'luyen', label: 'Chép chính tả', icon: 'headphones', order: 50, also: ['dictation', 'dictation-new'],
      keywords: 'nghe chep dictation listening shadowing doc theo noi theo nhai giong',
    },
    render: (ctx) => hubPage(ctx),
    mount(root, ctx) { bindClusters(root, ctx, HUB); },
    unmount() { resetPick(); },
  });

  TA.registry.page({
    id: 'dictation', path: '/dictation/:id',
    title: (ctx) => (D.get(ctx.state, ctx.params.id) || {}).title || 'Chép chính tả',
    focus: (ctx) => !!run && run.id === ctx.params.id && (run.phase === 'seg' || run.phase === 'mark' || run.phase === 'shadow'),
    render(ctx) {
      const rec = D.get(ctx.state, ctx.params.id);
      if (!rec || !segList(rec).length) {
        if (run && run.id === ctx.params.id) { stopShadow(); revokeRecordings(); run = null; }
        const into = rec ? null : D.findMerged(ctx.state, ctx.params.id);
        if (into) return mergedNotice(into, ctx.query);
        return V.empty({ icon: 'headphones', title: rec ? 'Bài chép này chưa có câu nào' : 'Không tìm thấy bài chép', text: rec ? '' : 'Bài này có thể đã bị xoá.', actions: html`<a class="btn btn--primary" href="#/dictation">Danh sách bài chép</a>` });
      }
      // Kết quả lượt chỉ hiện khi địa chỉ còn ?i= của lượt; mở lại #/dictation/:id (không ?i) là về màn giới thiệu
      if (run && run.id === rec.id && run.phase === 'done' && !(ctx.query && ctx.query.i != null && ctx.query.i !== '')) { stopShadow(); revokeRecordings(); run = null; }
      if (!run && ctx.query && ctx.query.on === '1' && playable(rec) && dueOf(ctx.state, rec).length) begin(rec, 'due');
      if (!run || run.id !== rec.id) return intro(rec, ctx);
      if (run.phase === 'shadow') return shadowScreen(rec, ctx);
      if (run.phase === 'mark') return markScreen(rec);
      if (run.phase === 'done') return doneScreen(rec, ctx);
      if (!run.queue[run.pos] || !segOf(rec, run.queue[run.pos].i)) { finish(); return doneScreen(rec, ctx); }
      return segScreen(rec, ctx);
    },
    mount(root, ctx) {
      // Vẽ lại màn Đọc theo (bắt đầu, dừng ghi; cửa sổ khác đồng bộ) không được tắt mic: chỉ dừng khi đã sang màn hay bài khác
      if (!shadowOpen(ctx.params.id)) stopShadow();
      const rec = D.get(ctx.state, ctx.params.id);
      if (!rec || !segList(rec).length) return;
      const rerender = () => ctx.rerender();
      const inRun = () => run && run.id === rec.id;
      const fresh = () => D.get(TA.store.get(), rec.id) || rec;

      // Màn giới thiệu: chế độ, gợi ý, tốc độ, hiện hình được nhớ trong Cài đặt
      const form = root.querySelector('[data-start]');
      const readForm = () => {
        if (!form) return {};
        const v = TA.ui && TA.ui.formValues ? TA.ui.formValues(form) : {};
        const m = v.mode || 'full';
        const mode = m.startsWith('cloze') ? 'cloze' : m;
        const ratio = m === 'cloze50' ? 0.5 : 0.25;
        const speed = SPEEDS.includes(Number(v.speed)) ? Number(v.speed) : 1;
        const patch = { mode, hints: !!v.hints, speed };
        if ('showVideo' in v) patch.showVideo = !!v.showVideo;
        saveSettings(patch);
        if (mode === 'cloze') saveRatio(ratio);
        return { mode, ratio, hints: !!v.hints, speed };
      };
      const start = (which) => {
        const o = readForm();
        const w = /^\d+$/.test(String(which)) ? Number(which) : which;
        if (begin(fresh(), w, o)) ctx.setQuery({ i: run.queue[0].i, on: null });
      };
      if (form) {
        form.addEventListener('submit', (e) => { e.preventDefault(); start(e.submitter && e.submitter.dataset.which ? e.submitter.dataset.which : form.querySelector('[data-which]').dataset.which); });
        form.addEventListener('change', () => readForm());
      }
      ctx.on('click', '[data-begin]', (e, b) => start(b.dataset.begin));
      bindClusters(root, ctx, '');
      ctx.on('click', '[data-tip-off]', () => { local.set(TIP_KEY, '1'); rerender(); });
      ctx.on('click', '[data-dict-split]', () => splitLesson(ctx, fresh()));
      ctx.on('click', '[data-start-at]', (e, b) => { if (playable(rec)) start(b.dataset.startAt); });
      ctx.on('click', '[data-action="shadow-start"]', () => {
        const o = readForm();
        if (beginShadow(fresh(), { speed: o.speed })) rerender();
      });
      ctx.on('click', '[data-action="mark"]', () => {
        stopShadow();
        revokeRecordings();
        run = { id: rec.id, phase: 'mark', marks: [], endMark: null, editing: null, startedAt: Date.now() };
        rerender();
      });
      // Phụ đề lệch cả bài: dịch mọi mốc (overrides); bỏ mốc đã sửa thì dùng lại mốc gốc
      ctx.on('click', '[data-shift-all]', (e, b) => {
        const bad = shiftAll(rec, Number(b.dataset.shiftAll));
        toast(bad ? `Đã dịch mốc, ${bad} câu không lưu được` : `Đã dịch mọi mốc ${sgn(Number(b.dataset.shiftAll))}`, { type: bad ? 'info' : 'ok' });
        rerender();
      });
      ctx.on('toggle', '.dict-offset:not(.dict-focus)', (e, d) => { offsetOpen = d.open ? rec.id : ''; }, true);
      ctx.on('click', '[data-shift-reset]', async () => {
        if (!(await askDropMarks(fresh()))) return;
        TA.store.update((s) => { for (const x of segList(rec)) D.setOverride(s, rec.id, x.i, { start: null, end: null }); }, { quiet: true });
        toast('Đã bỏ mốc bạn sửa: dùng lại mốc gốc');
        rerender();
      });
      ctx.on('click', '[data-action="delete"]', async () => {
        const ok = await TA.ui.confirm({
          title: `Xoá bài chép “${rec.title}”?`,
          message: rec.contentOwned ? 'Tiến độ chép của bài cũng bị xoá. Bài của tài liệu lớp sẽ không được thêm lại khi đồng bộ (khôi phục trong Cài đặt → Nội dung lớp).' : 'Tiến độ chép của bài cũng bị xoá.',
          confirmLabel: 'Xoá', danger: true,
        });
        if (!ok) return;
        const href = backHref(TA.store.get(), rec).replace(/^#/, '');
        player.dispose();
        removeRecord(rec);
        TA.ui.toast('Đã xoá bài chép');
        ctx.navigate(href);
      });

      // Trình phát dùng lại: gắn vào khung của lần vẽ này. YouTube: trước lần vẽ sau, iframe được đỗ ngoài vùng trang (không tải lại)
      const box = root.querySelector('[data-player]');
      if (box && !isTts(rec)) { player.ensure(rec); syncMask(rec); player.attach(box); }
      ctx.cleanup(() => player.park());
      // YouTube: đồng ý tải trình phát (lưu trong Cài đặt), thử lại khi trình phát báo lỗi
      ctx.on('click', '[data-yt-consent]', () => {
        if (TA.dictationYoutube) TA.dictationYoutube.setConsent(true);
        rerender();
      });
      ctx.on('click', '[data-yt-retry]', () => player.retry());
      const offState = (() => {
        const fn = (kind) => { if (box && box.isConnected) box.classList.toggle('is-playing', kind === 'play'); if (kind === 'error') toast('Không mở được tệp nghe của bài này (tệp thiếu hoặc định dạng trình duyệt không phát được).', { type: 'error', timeout: 6000 }); };
        player.listeners.add(fn);
        return () => player.listeners.delete(fn);
      })();
      ctx.cleanup(offState);

      const now = inRun() && run.phase === 'seg' && !isTts(rec) ? current(D.get(TA.store.get(), rec.id) || rec) : null;
      if (now) player.setRange(rangeOf(now, run.speed));
      else if (!(inRun() && ((run.phase === 'done' && run.shadow) || run.phase === 'shadow'))) player.setRange(null);

      if (inRun() && run.phase === 'seg') mountSeg(root, ctx, rec, rerender);
      else if (inRun() && run.phase === 'shadow') mountShadowPage(root, ctx, rec, rerender);
      else if (inRun() && run.phase === 'done') mountDone(root, ctx, rec, rerender);
      else if (inRun() && run.phase === 'mark') mountMark(root, ctx, rec, rerender);
    },
    unmount() {
      clearAutoplay();
      player.dispose();
      stopShadow();
      revokeRecordings();
      if (run && (run.phase === 'done' || run.phase === 'mark' || run.phase === 'shadow')) run = null;
    },
  });

  // ---------- Gắn sự kiện: một câu ----------
  function mountSeg(root, ctx, rec, rerender) {
    const input = root.querySelector('[data-typed]');
    const seg = () => current(D.get(TA.store.get(), rec.id) || rec);
    // run có thể đã bỏ hoặc đổi lượt (rời trang, sang Đánh dấu câu) khi hẹn giờ tự phát chạy: khi đó không phát gì
    const replay = () => { const s = run && seg(); return s ? playSeg(rec, s, { rate: run.speed }) : Promise.resolve(false); };
    const slow = () => {
      run.slow = run.slow === 1 ? 2 : 1;
      run.slowUsed = true;
      const rate = run.slow === 1 ? 0.8 : 0.6;
      playSeg(rec, seg(), { rate });
      const b = root.querySelector('[data-action="slow"]');
      if (b) b.firstChild.textContent = `Chậm ${fmtSpeed(run.slow === 1 ? 0.6 : 0.8)} `;
    };
    const back = () => {
      const m = player.media();
      if (isTts(rec) || !m) return;
      const s = seg();
      const t = Math.max(s.start - E.PARAMS.PAD, (player.playing ? m.currentTime : s.end) - 2);
      playSeg(rec, s, { rate: run.speed, from: t });
    };
    const doCheck = (revealed = false) => {
      if (run.checked) return;
      if (input) run.typed = input.value;
      if (!revealed && !run.typed.trim()) {
        toast('Gõ những gì bạn nghe được trước đã (chưa chắc thì gõ phần nghe được), hoặc bấm Gợi ý.', { type: 'info' });
        if (input) input.focus();
        return;
      }
      const res = check(D.get(TA.store.get(), rec.id) || rec, { revealed });
      if (!res) return;
      player.halt();
      rerender();
      announce(revealed ? `Đáp án: ${seg().text}` : `${pct(res.score.ratio)}% từ đúng${res.score.missing ? `, thiếu ${res.score.missing} từ` : ''}${res.score.wrong ? `, sai ${res.score.wrong} từ` : ''}`);
    };
    const hint = () => {
      if (run.checked) return;
      if (!run.hints) { toast('Gợi ý đang tắt (bật ở màn giới thiệu bài).', { type: 'info' }); return; }
      if (input) run.typed = input.value;
      if (run.hint >= 3) { doCheck(true); return; }
      run.hint += 1;
      const h = E.hintsFor(seg().text, run.hint);
      if (h.slow) { run.slowUsed = true; playSeg(rec, seg(), { rate: h.speed }); }
      rerender();
      announce(`Gợi ý ${h.level}: ${h.words} từ`);
    };
    const next = () => {
      if (!run.checked) return;
      advance(false);
      if (run && run.phase === 'done') { showDone(); const s = runStats(); announce(s.ratio == null ? 'Xong lượt chép' : `Xong lượt chép: ${pct(s.ratio)}% từ đúng`); return; }
      ctx.setQuery({ i: run.queue[run.pos].i });
    };
    // Hiện kết quả lượt. Địa chỉ phải còn ?i=: mở lại bài từ danh sách giữa lượt thì địa chỉ không có ?i=, mà vẽ kết quả không ?i=
    // bị coi là lượt cũ và xoá mất (màn kết quả biến mất, trang báo lỗi ngầm)
    const showDone = () => {
      const q = run.queue[Math.min(run.pos, run.queue.length - 1)];
      if (q && !(ctx.query && ctx.query.i != null && ctx.query.i !== '')) ctx.setQuery({ i: q.i }); else rerender();
    };
    const skip = () => { if (run.checked) return; player.halt(); advance(true); if (run.phase === 'done') showDone(); else ctx.setQuery({ i: run.queue[run.pos].i }); };

    if (input) {
      input.addEventListener('input', () => { run.typed = input.value; keepTyped(input.value); });
      if (TA.ui && TA.ui.autosize) TA.ui.autosize(root);
    }
    ctx.on('click', '[data-action="replay"]', replay);
    // Video: ẩn hình là mặc định (hình có thể mang phụ đề cứng, lộ đáp án); đổi ngay không vẽ lại để phần đang phát không bị ngắt
    ctx.on('click', '[data-action="toggle-video"]', (e, b) => {
      const on = !settingsOf(TA.store.get()).showVideo;
      saveSettings({ showVideo: on });
      const box = root.querySelector('[data-player]');
      if (box) box.classList.toggle('is-visible', on);
      b.setAttribute('aria-pressed', String(on));
      b.innerHTML = String(html`${TA.icon(on ? 'eye-off' : 'eye')}${on ? 'Ẩn hình' : 'Hiện hình'}`);
    });
    // Dải che phụ đề YouTube: đổi ngay trên khung, không vẽ lại để câu đang phát không bị ngắt
    ctx.on('click', '[data-action="cc-mask"]', (e, b) => {
      maskChoice = !maskWanted();
      local.set(MASK_KEY, maskChoice ? '1' : '0');
      b.setAttribute('aria-pressed', String(maskChoice));
      syncMask(rec);
    });
    // Dò tiện ích (chỉ đọc): lúc vẽ, sau đó một nhịp, và khi vào ô gõ (Grammarly, LanguageTool chèn lúc này)
    const shieldEl = root.querySelector('[data-shield]');
    if (shieldEl) {
      let shown = '';
      const scan = () => {
        const names = detectInterference().filter((n) => !quieted.has(n));
        if (names.join() === shown) return;
        shown = names.join();
        shieldEl.innerHTML = String(interferenceBadge(names));
      };
      let late = 0;
      const scanLate = () => { clearTimeout(late); late = setTimeout(scan, DETECT_LATE); };
      scan();
      scanLate();
      if (input) input.addEventListener('focus', scanLate);
      ctx.cleanup(() => clearTimeout(late));
      ctx.on('click', '[data-shield-off]', () => {
        for (const n of detectInterference()) quieted.add(n);
        scan();
        if (input) input.focus({ preventScroll: true });
      });
      ctx.on('click', '[data-shield-tip]', () => {
        const tip = root.querySelector('.dict-focus');
        if (!tip) return;
        tip.hidden = false;
        tip.open = true;
        tip.scrollIntoView({ block: 'start' });
        const head = tip.querySelector('summary');
        if (head) head.focus({ preventScroll: true });
      });
    }
    ctx.on('click', '[data-action="replay-sub"]', () => {
      const box = root.querySelector('[data-player]');
      if (box) box.classList.add('is-visible');
      playSeg(rec, seg(), { rate: run.speed, captions: true });
    });
    // Chỉnh mốc câu: nhích đầu, cuối 0,2 s rồi nghe lại ngay (chưa kiểm tra thì phát lại ở lần vẽ sau)
    ctx.on('click', '[data-nudge]', (e, b) => {
      const [which, d] = b.dataset.nudge.split(':');
      const item = run.queue[run.pos];
      if (!nudge(rec, item.i, which, Number(d))) { toast('Mốc đầu phải trước mốc cuối, và không âm.', { type: 'info' }); return; }
      run.autoplay = !run.checked;
      rerender();
      if (run.checked) { clearAutoplay(); autoplayTimer = setTimeout(() => { autoplayTimer = 0; replay(); }, 30); }
    });
    ctx.on('click', '[data-nudge-reset]', () => {
      const item = run.queue[run.pos];
      const cur = D.get(TA.store.get(), rec.id);
      const old = { start: null, end: null, ...((cur && cur.overrides && cur.overrides[item.i]) || {}) };
      TA.store.update((s) => { D.setOverride(s, rec.id, item.i, { start: null, end: null }); }, { quiet: true });
      toast('Đã về mốc gốc của câu', { action: { label: 'Hoàn tác', run: () => {
        TA.store.update((s) => { D.setOverride(s, rec.id, item.i, old); }, { quiet: true });
        if (run && root.isConnected) rerender();
      } } });
      run.autoplay = !run.checked;
      rerender();
      if (run.checked) { clearAutoplay(); autoplayTimer = setTimeout(() => { autoplayTimer = 0; replay(); }, 30); }
    });
    ctx.on('toggle', '.dict-nudge', (e, d) => { if (run) run.nudgeOpen = d.open; }, true);
    ctx.on('click', '[data-chapter-jump]', (e, b) => {
      const at = chapterPos(Number(b.dataset.chapterJump));
      if (at < 0 || at === run.pos) return;
      if (input && !run.checked) run.typed = input.value;
      player.halt();
      stopShadow();
      keepView();
      run.pos = at;
      openView();
      const i = run.queue[at].i;
      if (ctx.query && String(ctx.query.i) === String(i)) rerender(); else ctx.setQuery({ i });
    });
    ctx.on('click', '[data-action="slow"]', slow);
    ctx.on('click', '[data-action="back"]', back);
    ctx.on('click', '[data-action="check"]', () => doCheck(false));
    ctx.on('click', '[data-action="reveal"]', () => doCheck(true));
    ctx.on('click', '[data-action="hint"]', hint);
    ctx.on('click', '[data-action="skip"]', skip);
    ctx.on('click', '[data-action="next"]', next);
    // Đọc theo câu này: chỉ có sau khi chấm (nút chỉ dựng khi run.checked); bấm lần nữa thì đóng và tắt mic
    ctx.on('click', '[data-action="shadow-one"]', () => {
      if (!run.checked) return;
      const i = run.queue[run.pos].i;
      run.shadowOne = run.shadowOne === i ? null : i;
      if (run.shadowOne == null) stopShadow();
      rerender();
    });
    mountShadow(ctx, rec, rerender);
    ctx.on('click', '[data-add-word]', (e, b) => addWord(rec, b.dataset.addWord, seg().text));
    ctx.on('click', '[data-action="quit"]', async (e) => {
      e.preventDefault();
      if (Object.keys(run.first).length) {
        const ok = await TA.ui.confirm({ title: 'Thoát lượt chép?', message: 'Các câu đã kiểm tra đã được lưu. Câu đang gõ dở sẽ không lưu.', confirmLabel: 'Thoát' });
        if (!ok) return;
      }
      player.halt();
      finish();
      if (Object.keys(run.first).length) showDone();
      // Bỏ cả `on`: lượt ôn mở từ "Ôn ngay" (?on=1) tự bắt đầu lại khi không có lượt nào
      else { stopShadow(); revokeRecordings(); run = null; ctx.setQuery({ i: null, on: null }); }
    });

    if (TA.quickNote) TA.quickNote.bind(root, ctx);
    if (hasFile(rec) && !isYoutube(rec) && TA.audioLoop) {
      const barEl = root.querySelector('[data-ab-loop]');
      if (barEl) {
        const destroyLoop = TA.audioLoop.attach(barEl, () => player.el, {
          bounds: () => {
            const effSeg = seg();
            if (!effSeg) return null;
            const start = Math.max(0, effSeg.start);
            return { start, end: effSeg.end > start ? effSeg.end : undefined };
          },
          speed: run.speed ?? settingsOf(ctx.state).speed,
          onRateChange: (r) => {
            if (!run || run.id !== rec.id) return;
            run.speed = r;
            const sp = root.querySelector('[data-dict-speed]');
            if (sp) sp.textContent = fmtSpeed(r);
          },
          onLoopChange: (loopSt) => {
            player.loopActive = !!(loopSt && loopSt.active);
          },
        });
        ctx.cleanup(() => {
          player.loopActive = false;
          destroyLoop();
        });
      }
    }

    // Đồng hồ
    const timer = root.querySelector('[data-timer]');
    if (timer) {
      const tick = () => { const s = Math.round((Date.now() - run.startedAt) / 1000); timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      tick();
      const t = setInterval(() => { if (run) tick(); }, 1000);
      ctx.cleanup(() => clearInterval(t));
    }

    // Câu mới: tự phát một lần (dọn timer khi vẽ lại hoặc rời trang)
    if (run.autoplay) {
      run.autoplay = false;
      clearAutoplay();
      autoplayTimer = setTimeout(() => { autoplayTimer = 0; replay(); }, 60);
    }
    ctx.cleanup(clearAutoplay);

    const onKey = (e) => {
      if (e.repeat) return;
      if (!run || run.id !== rec.id || run.phase !== 'seg') return;
      if (document.querySelector('.panel, .dialog[open], .palette')) return;
      const inInput = e.target === input;
      if (e.key === 'F1') { e.preventDefault(); hint(); return; }
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'ArrowRight' && (inInput || !e.target.closest('input, textarea, select'))) { e.preventDefault(); doCheck(true); return; }
      if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'ArrowLeft' && (inInput || !e.target.closest('input, textarea, select'))) { e.preventDefault(); back(); return; }
      if (!inInput) return;
      if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); if (e.shiftKey) slow(); else replay(); return; }
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) { e.preventDefault(); if (run.checked) next(); else doCheck(false); return; }
      if (e.key === 'Escape') { e.preventDefault(); const b = root.querySelector('[data-action="replay"]'); if (b) b.focus(); }
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));

    if (TA.listenKeys) {
      // Đổi câu bằng phím nghe thì tiêu điểm ở ngoài ô gõ, để bấm tiếp được
      if (run.listenNav) {
        run.listenNav = false;
        const b = root.querySelector('[data-action="replay"]');
        if (b) b.focus({ preventScroll: true });
      }
      const peek = TA.listenKeys.peekController(ctx);
      TA.listenKeys.bind(ctx, {
        when: () => !!run && run.id === rec.id && run.phase === 'seg',
        prev: () => {
          if (input && !run.checked) run.typed = input.value;
          if (run.pos <= 0) return;
          player.halt();
          stopShadow();
          run.listenNav = true;
          retreat();
          const i = run.queue[run.pos].i;
          if (ctx.query && String(ctx.query.i) === String(i)) rerender(); else ctx.setQuery({ i });
        },
        replay: () => replay(),
        next: () => {
          if (!run.checked) return;
          run.listenNav = true;
          next();
        },
        peek: () => {
          if (run.checked) return;
          if (!run.hints) { toast('Gợi ý đang tắt (bật ở màn giới thiệu bài).', { type: 'info' }); return; }
          const el = root.querySelector('[data-peek]');
          const s = seg();
          if (!el || !s) return;
          if (peek.show(run.pos, () => { el.textContent = s.text; el.hidden = false; }, () => { el.textContent = ''; el.hidden = true; })) {
            run.peeks = (run.peeks || 0) + 1;
          }
        },
      });
    }
  }

  // ---------- Gắn sự kiện: kết quả, đọc theo ----------
  let recorder = null;
  let micPending = null;
  let shadowAudio = null;
  let autoplayTimer = 0;
  let compareTimer = 0;
  let loopTimer = 0;
  let recTickTimer = 0;
  let compareSeq = 0;
  let loopSeq = 0;
  let playerStopFn = null;

  function clearAutoplay() {
    if (autoplayTimer) { clearTimeout(autoplayTimer); autoplayTimer = 0; }
  }
  function stopRecTimer() {
    if (recTickTimer) { clearInterval(recTickTimer); recTickTimer = 0; }
  }
  function detachPlayerStop() {
    if (playerStopFn) { player.listeners.delete(playerStopFn); playerStopFn = null; }
  }
  function clearShadowTimers() {
    compareSeq += 1;
    loopSeq += 1;
    if (compareTimer) { clearTimeout(compareTimer); compareTimer = 0; }
    if (loopTimer) { clearTimeout(loopTimer); loopTimer = 0; }
    stopRecTimer();
    detachPlayerStop();
    if (run) {
      run.comparing = null;
      run.playingShadow = null;
      run.shadowLoopId = null;
      run.playingTts = false;
    }
  }
  function stopRecording() {
    stopRecTimer();
    if (recorder) { try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* bỏ qua */ } }
  }
  function stopShadowAudio() {
    if (shadowAudio) {
      const a = shadowAudio;
      shadowAudio = null;
      a.onended = null;
      a.onerror = null;
      try { a.pause(); } catch { /* bỏ qua */ }
    }
    if (run && run.listening != null) run.listening = null;
  }
  function revokeRecordings() {
    if (run && run.recordings) {
      for (const u of Object.values(run.recordings)) { try { URL.revokeObjectURL(u); } catch { /* bỏ qua */ } }
      run.recordings = {};
    }
  }

  /** Tắt mic, bản ghi, mọi hẹn giờ đọc theo và bản đang phát lại. */
  function stopShadow() {
    micPending = null;
    clearShadowTimers();
    stopRecording();
    stopShadowAudio();
  }

  /**
   * Màn Đọc theo đang mở (shadowScreen, cả bài ở màn kết quả, hoặc một câu đã chấm giữa lượt chép).
   * Khi mở, vẽ lại để cập nhật nút không được tắt mic.
   */
  function shadowOpen(id) {
    if (!run || run.id !== id) return false;
    if (run.phase === 'shadow') return true;
    if (run.phase === 'done') return !!run.shadow;
    const q = run.queue && run.queue[run.pos];
    return run.phase === 'seg' && !!run.checked && !!q && run.shadowOne === q.i;
  }

  function mountDone(root, ctx, rec, rerender) {
    mountNext(root, ctx, rec);
    ctx.on('click', '[data-action="retry-wrong"]', () => {
      const wrong = runStats().wrong;
      const o = { mode: run.mode, ratio: run.ratio, hints: run.hints, speed: run.speed };
      stopShadow();
      revokeRecordings();
      run = null;
      if (begin(D.get(TA.store.get(), rec.id) || rec, 'all', o)) {
        run.queue = run.queue.filter((x) => wrong.includes(x.i));
        if (!run.queue.length) { run = null; rerender(); return; }
        ctx.setQuery({ i: run.queue[0].i });
      }
    });
    ctx.on('click', '[data-action="log-mistakes"]', () => logMistakes(D.get(TA.store.get(), rec.id) || rec));
    ctx.on('click', '[data-action="leave"]', () => { stopShadow(); revokeRecordings(); run = null; });
    ctx.on('click', '[data-add-word]', (e, b) => {
      const w = b.dataset.addWord;
      const seg = segList(rec).map((s) => E.effective(rec, s)).find((s) => E.normalize(s.text).includes(E.normalize(w)[0]));
      addWord(rec, w, seg ? seg.text : '');
    });
    ctx.on('click', '[data-action="shadow"]', () => {
      run.shadow = !run.shadow;
      if (!run.shadow) stopShadow();
      rerender();
    });
    if (TA.harvestTray) {
      const only = [...new Set(run.queue.map((x) => x.i))];
      const extra = run.missedBySeg;
      TA.harvestTray.mount(root, ctx, {
        key: trayKey(rec),
        build: (core, learner) => TA.harvest.fromDictation(TA.store.get(), D.get(TA.store.get(), rec.id) || rec, { core, learner, only, extra }),
        onPlay: (c) => { const r = D.get(TA.store.get(), rec.id) || rec; playSeg(r, eff(r, c.source.seg)); },
      });
    }
    mountShadow(ctx, rec, rerender);
  }

  /** Điều khiển dùng chung cho màn Đọc theo, màn kết quả và khung Đọc theo inline sau khi chấm. */
  function mountShadow(ctx, rec, rerender, root = null) {
    const startRecTimer = (mine) => {
      stopRecTimer();
      if (typeof setInterval !== 'function') return;
      recTickTimer = setInterval(() => {
        if (!run || run !== mine || run.recording == null) { stopRecTimer(); return; }
        const el = typeof document !== 'undefined' ? document.querySelector('[data-rec-timer]') : null;
        if (el) el.textContent = fmtRecTime(Date.now() - (run.recStartedAt || Date.now()));
      }, 250);
    };

    const playRec = (i, { onDone } = {}) => {
      const u = run && run.recordings && run.recordings[i];
      if (!u) { if (onDone) onDone(); return false; }
      stopShadowAudio();
      const mine = run;
      const a = new Audio(u);
      shadowAudio = a;
      run.listening = i;
      const finishPlay = () => {
        if (shadowAudio === a) shadowAudio = null;
        if (run === mine && run.listening === i) run.listening = null;
        if (onDone) onDone();
        else if (shadowOpen(rec.id)) rerender();
      };
      a.onended = finishPlay;
      a.onerror = finishPlay;
      a.play().catch(finishPlay);
      return true;
    };

    const playSentence = (i, { rate, fromLoop = false } = {}) => {
      const seg = eff(rec, i);
      if (!seg || !run) return;
      if (!fromLoop) {
        stopShadowAudio();
        clearShadowTimers();
        player.halt();
      } else {
        detachPlayerStop();
      }
      const mine = run;
      const token = ++loopSeq;
      const useRate = rate || run.speed;
      run.playingShadow = i;
      run.shadowLoopId = run.shadowLoop ? i : null;
      run.playingTts = isTts(rec);
      const afterEnd = () => {
        if (token !== loopSeq || !run || run !== mine) return;
        detachPlayerStop();
        run.playingTts = false;
        if (run.shadowLoop && run.shadowLoopId === i && shadowOpen(rec.id)) {
          loopTimer = setTimeout(() => {
            loopTimer = 0;
            if (token === loopSeq && run === mine && run.shadowLoop && run.shadowLoopId === i && shadowOpen(rec.id)) {
              playSentence(i, { rate: useRate, fromLoop: true });
            }
          }, 1000);
        } else {
          run.playingShadow = null;
          run.shadowLoopId = null;
          if (shadowOpen(rec.id)) rerender();
        }
      };
      if (!isTts(rec)) {
        const fn = (kind) => { if (kind === 'stop') afterEnd(); };
        playerStopFn = fn;
        player.listeners.add(fn);
      }
      playSeg(rec, seg, { rate: useRate }).then((ok) => {
        if (token !== loopSeq || !run || run !== mine) return;
        if (!ok) {
          detachPlayerStop();
          run.playingShadow = null;
          run.shadowLoopId = null;
          run.playingTts = false;
          if (shadowOpen(rec.id)) rerender();
        } else if (isTts(rec)) {
          afterEnd();
        }
      });
      if (!fromLoop && shadowOpen(rec.id)) rerender();
    };

    const togglePlay = (i, rate) => {
      if (!run) return;
      if (run.playingShadow === i && run.comparing !== i && (player.playing || run.playingTts || loopTimer)) {
        clearShadowTimers();
        player.halt();
        rerender();
        return;
      }
      playSentence(i, { rate });
    };

    const toggleListen = (i) => {
      if (!run) return;
      if (run.listening === i && run.comparing !== i) {
        stopShadowAudio();
        rerender();
        return;
      }
      clearShadowTimers();
      player.halt();
      if (playRec(i)) rerender();
    };

    const toggleCompare = (i) => {
      if (!run) return;
      if (run.comparing === i) {
        clearShadowTimers();
        stopShadowAudio();
        player.halt();
        rerender();
        return;
      }
      if (!run.recordings || !run.recordings[i]) return;
      stopRecording();
      stopShadowAudio();
      clearShadowTimers();
      player.halt();
      const mine = run;
      const token = ++compareSeq;
      run.comparing = i;
      run.playingShadow = i;
      const startSampleDone = () => {
        if (token !== compareSeq || !run || run !== mine || !shadowOpen(rec.id)) return;
        detachPlayerStop();
        run.playingTts = false;
        compareTimer = setTimeout(() => {
          compareTimer = 0;
          if (token !== compareSeq || !run || run !== mine || !shadowOpen(rec.id)) return;
          if (!playRec(i, {
            onDone: () => {
              if (token === compareSeq && run === mine) {
                run.comparing = null;
                run.playingShadow = null;
                if (shadowOpen(rec.id)) rerender();
              }
            },
          })) {
            run.comparing = null;
            run.playingShadow = null;
            if (shadowOpen(rec.id)) rerender();
          } else if (shadowOpen(rec.id)) {
            rerender();
          }
        }, 400);
      };
      if (!isTts(rec)) {
        const fn = (kind) => { if (kind === 'stop') startSampleDone(); };
        playerStopFn = fn;
        player.listeners.add(fn);
      } else {
        run.playingTts = true;
      }
      playSeg(rec, eff(rec, i), { rate: run.speed }).then((ok) => {
        if (token !== compareSeq || !run || run !== mine) return;
        if (!ok) {
          detachPlayerStop();
          run.comparing = null;
          run.playingShadow = null;
          run.playingTts = false;
          if (shadowOpen(rec.id)) rerender();
        } else if (isTts(rec)) {
          startSampleDone();
        }
      });
      rerender();
    };

    const startRecording = async (i, { sync = false } = {}) => {
      if (micPending || !run) return;
      stopShadowAudio();
      clearShadowTimers();
      if (run.recording === i) {
        const wasSync = run.recMode === 'sync';
        stopRecording();
        if (wasSync) player.halt();
        return;
      }
      stopRecording();
      if (!sync) player.halt();
      const token = {};
      micPending = token;
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) {
        if (micPending === token) micPending = null;
        toast(TA.swRecorder ? TA.swRecorder.micError(err).message : 'Không mở được mic.', { type: 'error', timeout: 6000 });
        return;
      }
      const stale = micPending !== token || !run || run.id !== rec.id || !(run.phase === 'done' || run.phase === 'seg' || run.phase === 'shadow');
      if (micPending === token) micPending = null;
      if (stale) { stream.getTracks().forEach((t) => t.stop()); return; }
      const chunks = [];
      let r;
      try {
        r = new MediaRecorder(stream);
      } catch (err) {
        stream.getTracks().forEach((t) => t.stop());
        recorder = null;
        toast(TA.swRecorder ? TA.swRecorder.micError(err).message : 'Không khởi tạo được trình ghi âm.', { type: 'error', timeout: 6000 });
        return;
      }
      const mine = run;
      recorder = r;
      r.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorder === r) recorder = null;
        stopRecTimer();
        if (!run || run !== mine) return;
        if (run.recordings[i]) URL.revokeObjectURL(run.recordings[i]);
        if (chunks.length) run.recordings[i] = URL.createObjectURL(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
        if (run.recording === i) { run.recording = null; run.recStartedAt = 0; run.recMode = 'solo'; }
        if (shadowOpen(rec.id)) rerender();
      };
      try {
        r.start();
      } catch (err) {
        stream.getTracks().forEach((t) => t.stop());
        if (recorder === r) recorder = null;
        stopRecTimer();
        if (run === mine && run.recording === i) { run.recording = null; run.recStartedAt = 0; run.recMode = 'solo'; }
        toast(TA.swRecorder ? TA.swRecorder.micError(err).message : 'Không bắt đầu ghi âm được.', { type: 'error', timeout: 6000 });
        return;
      }
      run.recording = i;
      run.recStartedAt = Date.now();
      run.recMode = sync ? 'sync' : 'solo';
      startRecTimer(mine);
      if (sync) {
        // Nói song song: phát câu mẫu ngay trong khi ghi (không gọi player.halt())
        run.playingShadow = i;
        playSeg(rec, eff(rec, i), { rate: run.speed });
      }
      rerender();
    };

    ctx.on('click', '[data-shadow-play]', (e, b) => togglePlay(Number(b.dataset.shadowPlay)));
    ctx.on('click', '[data-shadow-sync]', (e, b) => startRecording(Number(b.dataset.shadowSync), { sync: true }));
    ctx.on('click', '[data-shadow-rec]', (e, b) => startRecording(Number(b.dataset.shadowRec), { sync: false }));
    ctx.on('click', '[data-shadow-listen]', (e, b) => toggleListen(Number(b.dataset.shadowListen)));
    ctx.on('click', '[data-shadow-compare]', (e, b) => toggleCompare(Number(b.dataset.shadowCompare)));
    ctx.on('click', '[data-shadow-speed]', (e, b) => {
      const sp = Number(b.dataset.shadowSpeed);
      if (!SPEEDS.includes(sp) || !run) return;
      run.speed = sp;
      saveSettings({ speed: sp });
      rerender();
    });
    ctx.on('click', '[data-shadow-loop]', () => {
      if (!run) return;
      run.shadowLoop = !run.shadowLoop;
      if (!run.shadowLoop) {
        loopSeq += 1;
        if (loopTimer) { clearTimeout(loopTimer); loopTimer = 0; }
        run.shadowLoopId = null;
      }
      rerender();
    });
    ctx.on('click', '[data-shadow-blind]', () => {
      if (!run) return;
      run.shadowBlind = !run.shadowBlind;
      rerender();
    });

    return { togglePlay, startRecording, toggleListen, toggleCompare };
  }

  /** Màn tập trung Đọc theo cả bài: phím tắt, chuyển câu, đổi kiểu xem Từng câu / Danh sách. */
  function mountShadowPage(root, ctx, rec, rerender) {
    const api = mountShadow(ctx, rec, rerender, root);
    const ids = () => (run && run.shadowIds && run.shadowIds.length ? run.shadowIds : segList(rec).map((s) => s.i));
    const curId = () => { const list = ids(); return list[Math.max(0, Math.min(list.length - 1, (run && run.shadowPos) || 0))]; };
    const move = (delta) => {
      if (!run) return;
      const list = ids();
      const next = Math.max(0, Math.min(list.length - 1, (run.shadowPos || 0) + delta));
      if (next === run.shadowPos) return;
      stopShadow();
      player.halt();
      run.shadowPos = next;
      rerender();
    };
    ctx.on('click', '[data-action="shadow-exit"]', () => {
      stopShadow();
      player.halt();
      revokeRecordings();
      run = null;
      rerender();
    });
    ctx.on('click', '[data-shadow-view]', (e, b) => {
      if (!run) return;
      run.shadowView = b.dataset.shadowView === 'list' ? 'list' : 'one';
      rerender();
    });
    ctx.on('click', '[data-shadow-prev]', () => move(-1));
    ctx.on('click', '[data-shadow-next]', () => move(1));

    const onKey = (e) => {
      if (e.repeat) return;
      if (!run || run.id !== rec.id || run.phase !== 'shadow') return;
      if (typeof document !== 'undefined' && document.querySelector && document.querySelector('.panel, .dialog[open], .palette')) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const i = curId();
      if (e.key === 'Tab') { e.preventDefault(); api.togglePlay(i, e.shiftKey ? 0.8 : undefined); return; }
      const k = String(e.key || '').toLowerCase();
      if (k === 'r') { e.preventDefault(); api.startRecording(i, { sync: false }); return; }
      if (k === 's') { e.preventDefault(); api.startRecording(i, { sync: true }); return; }
      if (k === 'p') { e.preventDefault(); api.toggleListen(i); return; }
      if (k === 'l') { e.preventDefault(); run.shadowLoop = !run.shadowLoop; if (!run.shadowLoop) { loopSeq += 1; if (loopTimer) { clearTimeout(loopTimer); loopTimer = 0; } run.shadowLoopId = null; } rerender(); return; }
      if (k === 'h') { e.preventDefault(); run.shadowBlind = !run.shadowBlind; rerender(); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));

    // S không gắn: đang là Nghe & ghi âm
    if (TA.listenKeys) {
      const peek = TA.listenKeys.peekController(ctx);
      TA.listenKeys.bind(ctx, {
        disable: ['s'],
        when: () => !!run && run.id === rec.id && run.phase === 'shadow',
        prev: () => move(-1),
        next: () => move(1),
        peek: () => {
          const el = root.querySelector('[data-peek]');
          const s = eff(rec, curId());
          if (!run.shadowBlind || !el || !s) return;
          peek.show(curId(), () => { el.textContent = s.text; el.hidden = false; }, () => { el.textContent = ''; el.hidden = true; });
        },
      });
    }
  }

  // ---------- Gắn sự kiện: đánh dấu câu ----------
  function mountMark(root, ctx, rec, rerender) {
    const segs = segList(rec);
    if (!run || !segs.length) return;
    const list = root.querySelector('[data-marks]');
    const time = root.querySelector('[data-time]');
    const count = root.querySelector('[data-mark-count]');
    const save = root.querySelector('[data-action="mark-save"]');
    const el = player.media();   // <audio>/<video>, hoặc giao diện tương tự của trình phát YouTube
    const meter = root.querySelector('.review-top .meter');
    const redraw = () => {
      if (list) list.innerHTML = String(markList(D.get(TA.store.get(), rec.id) || rec));
      if (count) count.textContent = String(run.marks.length);
      if (save) save.disabled = run.marks.length !== segs.length;
      if (meter) {
        meter.setAttribute('aria-valuenow', String(run.marks.length));
        // Thanh .meter vẽ bằng --pct (scaleX 0–1), không phải width
        if (meter.firstElementChild) meter.firstElementChild.style.setProperty('--pct', Math.min(1, run.marks.length / (segs.length || 1)).toFixed(4));
      }
    };
    if (el && time) {
      const upd = () => { time.textContent = clock(el.currentTime); };
      el.addEventListener('timeupdate', upd);
      ctx.cleanup(() => el.removeEventListener('timeupdate', upd));
      upd();
    }
    if (typeof ctx.guard === 'function') {
      ctx.guard(() => (run && run.id === rec.id && run.phase === 'mark' && run.marks.length > 0
        ? 'Bạn đang có mốc câu đã đánh dấu chưa lưu. Rời trang sẽ mất các mốc vừa đánh dấu.' : ''));
    }
    ctx.on('click', '[data-action="mark-start"]', () => { run.marks = []; run.endMark = null; redraw(); player.playAll(0); });
    ctx.on('click', '[data-action="mark-toggle"]', () => { if (!el) return; if (el.paused) player.playAll(null); else player.halt(); });
    ctx.on('click', '[data-action="mark-exit"]', async () => {
      if (run && run.marks && run.marks.length > 0) {
        const ok = await TA.ui.confirm({ title: 'Thoát đánh dấu câu?', message: 'Các mốc bạn vừa đánh dấu chưa được lưu sẽ bị bỏ.', confirmLabel: 'Thoát' });
        if (!ok) return;
      }
      player.halt();
      revokeRecordings();
      run = null;
      rerender();
    });
    ctx.on('click', '[data-action="mark-reset"]', async () => {
      if (!(await askDropMarks(D.get(TA.store.get(), rec.id) || rec))) return;
      TA.store.update((s) => { for (const x of segs) D.setOverride(s, rec.id, x.i, { start: null, end: null }); }, { quiet: true });
      toast('Đã bỏ mốc bạn sửa: dùng lại mốc gốc');
      rerender();
    });
    ctx.on('click', '[data-action="mark-save"]', () => {
      const lastSeg = segs[segs.length - 1];
      const fallbackEnd = lastSeg ? lastSeg.end : 0;
      const times = marksToTimes(rec, el && Number.isFinite(el.duration) ? el.duration : fallbackEnd);
      if (!times) { toast('Chưa đủ mốc, hoặc mốc không tăng dần. Phát từ đầu và đánh dấu lại.', { type: 'error' }); return; }
      let bad = 0;
      TA.store.update((s) => {
        // Bỏ mốc cũ trước để kiểm tra start < end theo mốc mới, không theo mốc gốc
        for (const t of times) D.setOverride(s, rec.id, t.i, { start: null, end: null });
        for (const t of times) if (!D.setOverride(s, rec.id, t.i, { start: t.start, end: t.end })) bad += 1;
      }, { quiet: true });
      player.halt();
      run = null;
      rerender();
      toast(bad ? `Đã lưu mốc, ${bad} câu không lưu được` : 'Đã lưu mốc câu của bạn', { type: bad ? 'info' : 'ok' });
    });
    ctx.on('click', '[data-edit-text]', (e, b) => { run.editing = Number(b.dataset.editText); redraw(); const t = root.querySelector(`[data-edit-input="${run.editing}"]`); if (t) t.focus(); });
    ctx.on('click', '[data-edit-cancel]', () => { run.editing = null; redraw(); });
    ctx.on('click', '[data-edit-save]', (e, b) => {
      const i = Number(b.dataset.editSave);
      const t = root.querySelector(`[data-edit-input="${i}"]`);
      if (!t) return;
      let ok = true;
      TA.store.update((s) => { ok = !!D.setOverride(s, rec.id, i, { text: t.value }); }, { quiet: true });
      run.editing = null;
      redraw();
      toast(ok ? 'Đã lưu lời thoại bạn sửa (bản gốc vẫn giữ)' : 'Không lưu được lời thoại này', { type: ok ? 'ok' : 'error' });
    });
    ctx.on('click', '[data-edit-reset]', (e, b) => {
      const i = Number(b.dataset.editReset);
      const cur = D.get(TA.store.get(), rec.id), ov = cur && cur.overrides && cur.overrides[i], old = ov && ov.text;
      const put = (text) => { TA.store.update((s) => { D.setOverride(s, rec.id, i, { text }); }, { quiet: true }); if (run) run.editing = null; redraw(); };
      put('');
      if (old) toast('Đã dùng lại lời thoại gốc', { type: 'info', action: { label: 'Hoàn tác', run: () => put(old) } });
    });

    const onKey = (e) => {
      if (e.repeat) return;
      if (!run || run.id !== rec.id || run.phase !== 'mark' || !el) return;
      if (document.querySelector('.panel, .dialog[open], .palette')) return;
      if ((e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.code === 'Space') {
        if (e.target && e.target.closest && e.target.closest('button, a, summary, [role="button"]')) return;
        e.preventDefault();
        const t = Math.round(el.currentTime * 1000) / 1000;
        if (run.marks.length < segs.length) {
          const prev = run.marks[run.marks.length - 1];
          if (prev != null && t <= prev) { toast('Mốc phải sau mốc trước', { type: 'info' }); return; }
          run.marks.push(t);
          announce(`Câu ${run.marks.length} bắt đầu ở ${clock(t)}`);
        } else if (run.endMark == null && t > run.marks[run.marks.length - 1]) {
          run.endMark = t;
          announce(`Câu cuối kết thúc ở ${clock(t)}`);
        }
        redraw();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        if (run.endMark != null) run.endMark = null; else run.marks.pop();
        redraw();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const d = Number.isFinite(el.duration) ? el.duration : Infinity;
        try { el.currentTime = Math.max(0, Math.min(d, el.currentTime + (e.key === 'ArrowLeft' ? -5 : 5))); } catch { /* bỏ qua */ }
      }
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));
  }

  // ---------- Trang chủ, bảng lệnh ----------
  /** Bài chép mới nhất còn câu chưa đạt (hoặc chưa chép). */
  function unfinished(state) {
    return U.sortBy((state.dictations || []).filter((d) => segList(d).length && E.progressOf(d).done < segList(d).length), (d) => d.updatedAt || d.createdAt || '', -1)[0] || null;
  }

  /** Chưa có bài chép nhưng có buổi học với bài nghe có lời thoại: mời thử ở trang chủ. */
  function starter(state) {
    const stage = TA.firstSession && TA.firstSession.stage ? TA.firstSession.stage(state) : 'xong';
    if (stage === 'lam' || stage === 'tu') return '';
    const cand = TA.dictationSession && TA.dictationSession.candidates;
    if (!cand) return '';
    const ses = U.sortBy(state.sessions || [], (x) => x.date || '', -1).find((x) => cand(state, x).length);
    if (!ses) return '';
    return html`<section class="card dict-widget" aria-labelledby="dw-title">
      <div class="card__head"><h2 class="card__title" id="dw-title">Chép chính tả</h2><a class="link-btn" href="#/dictation">Xem thêm ${TA.icon('arrow-right')}</a></div>
      <div class="dict-widget__rows"><div class="today-item"><span class="today-item__icon">${TA.icon('headphones')}</span>
        <div class="today-item__text"><div class="today-item__title">Thử chép chính tả</div><div class="today-item__sub">Nghe từng câu rồi gõ lại</div></div>
        <a class="btn btn--sm" href="#/session/${ses.id}?tab=dictation">Mở</a></div></div>
    </section>`;
  }

  TA.registry.widget({
    id: 'dictation-today', order: 55, span: 12,
    render({ state, today }) {
      if (!(state.dictations || []).length) return starter(state);
      const due = D.dueSegments(state, today);
      const open = unfinished(state);
      if (!due.length && !open) return '';
      const p = open ? E.progressOf(open) : null;
      return html`<section class="card dict-widget" aria-labelledby="dw-title">
        <div class="card__head"><h2 class="card__title" id="dw-title">Chép chính tả hôm nay</h2><a class="link-btn" href="#/dictation">Tất cả bài chép ${TA.icon('arrow-right')}</a></div>
        <div class="dict-widget__rows">
          ${due.length ? html`<div class="today-item"><span class="today-item__icon">${TA.icon('repeat')}</span>
            <div class="today-item__text"><div class="today-item__title">${due.length} câu đến lượt chép lại</div><div class="today-item__sub">Câu chưa đạt ở lần trước · vài phút</div></div>
            <a class="btn btn--primary btn--sm" href="#/dictation/${due[0].dictation.id}?on=1">Ôn ngay</a></div>` : ''}
          ${open ? html`<div class="today-item"><span class="today-item__icon">${TA.icon('headphones')}</span>
            <div class="today-item__text"><div class="today-item__title truncate">${open.title}</div><div class="today-item__sub">${p.done}/${p.total} câu đạt${p.attempted ? '' : ' · chưa chép câu nào'}</div></div>
            <a class="btn btn--sm" href="#/dictation/${open.id}">${p.attempted ? 'Tiếp tục' : 'Bắt đầu'}</a></div>` : ''}
        </div>
      </section>`;
    },
  });

  TA.registry.command({
    // Trang Chép chính tả đã có dòng riêng (mục điều hướng); lệnh này đi thẳng vào câu đến hạn hoặc bài dở, không có thì ẩn
    id: 'dictation', label: 'Chép tiếp bài đang dở', icon: 'headphones', group: 'Đi tới', order: 21,
    hidden: () => { const st = TA.store.get(); return !st || (!D.dueSegments(st).length && !unfinished(st)); },
    keywords: 'chep chinh ta nghe dictation listening go lai',
    run() {
      const state = TA.store.get();
      const due = D.dueSegments(state);
      if (due.length) { TA.router.navigate(`/dictation/${due[0].dictation.id}?on=1`); return; }
      const open = unfinished(state);
      TA.router.navigate(open ? `/dictation/${open.id}` : '/dictation');
    },
  });

  /** Cho kiểm thử (tools/tests/dictation.test.mjs) và tab buổi học. */
  TA.dictationPage = {
    startLesson, mergeLessons, splitLesson, begin, beginShadow, check, advance, runStats, logMistakes, marksToTimes, unfinished, playable, player, removeRecord, shiftAll, nudge,
    clusterUi: { cards: clusterCards, suggest: suggestBox, picking, pickButton, pickBar, pickRows, chip: clusterChip, bind: bindClusters, reset: resetPick }, shield, detectInterference,
    shadowOpen, revokeRecordings,
    get run() { return run; }, set run(v) { run = v; },
    setTyped(t) { if (run) run.typed = String(t); },
  };
})(window.TA);
