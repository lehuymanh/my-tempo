/**
 * Nghe chép chính tả (docs/luu-tru/ke-hoach-v3.md §B1; ADR-005 §2.3):
 *   #/dictation          danh sách mọi bài chép, câu đến lượt ôn
 *   #/dictation/:id?i=   màn giới thiệu → chép từng câu (chế độ tập trung) → kết quả; "Đánh dấu câu" sửa mốc
 * Lõi chấm, tách câu, gợi ý, lịch trong lượt: TA.dictation (js/domain/dictation-engine.js); bản ghi, tiến độ: TA.dictations.
 *
 * Một câu: nghe (tệp nghe hoặc video: currentTime = start − 0,2 s, dừng trước end 50 ms; giọng máy: TA.speech) → gõ →
 * Kiểm tra: câu gốc tô từng từ (đúng, sai kèm chữ đã gõ, thiếu, thừa, lỗi chính tả) → câu tiếp. Mỗi câu lưu ngay vào
 * progress (TA.dictations.setProgress, không vẽ lại trang); câu chưa đạt quay lại sau 3–5 câu (học lại nối tiếp) và vào
 * hàng ôn theo ngày (TA.dictations.dueSegments). Chữ gốc (`text`) không bao giờ bị sửa: mốc và chữ tự sửa vào overrides.
 *
 * Phím khi con trỏ ở ô gõ: Tab nghe lại · Shift Tab nghe chậm 0,8× rồi 0,6× · Ctrl ← lùi 2 giây · Enter kiểm tra / câu tiếp
 * · Shift Enter xuống dòng · F1 gợi ý · Ctrl → hiện đáp án · Esc ra khỏi ô gõ (để Tab đi qua các nút như thường).
 * Đánh dấu câu: Space đánh dấu đầu câu kế tiếp · Backspace bỏ mốc vừa đánh · ← / → lùi, tới 5 giây.
 * Mở bằng index.html (file://): phát tệp bằng <audio>/<video>, không fetch; chỉ tách khoảng lặng (tab buổi học) cần máy chủ.
 *
 * B2 (video + phụ đề, tạo ở #/dictation/new: js/features/dictation-new.js):
 *   - Nguồn phát: media.path (tai-lieu/…) hoặc media.fileId (kho tệp): /api/files/<id> khi mở bằng Nhip.cmd (có Range), URL blob của
 *     IndexedDB khi mở bằng index.html (không đặt type; URL được revoke khi rời trang). <video preload="metadata">, tua bằng currentTime,
 *     không bao giờ #t=a,b.
 *   - Hình ẩn mặc định (settings.dictation.showVideo; hình có thể mang phụ đề cứng); nút "Hiện hình" đổi ngay không vẽ lại.
 *     Sau khi kiểm tra một câu, "Nghe lại, hiện phụ đề" bật <track> WebVTT dựng bằng TA.subtitles.toVtt (chữ đã sửa, mốc đã chỉnh).
 *   - Mốc lệch: nút dịch mọi mốc ±0,1/±0,5 s ở màn giới thiệu, nhích đầu hoặc cuối từng câu ±0,2 s khi đang chép; đều ghi vào
 *     overrides (mốc gốc và lời thoại gốc không đổi). Xoá bài dọn luôn tệp trong kho tệp khi không còn bài nào dùng.
 *
 * B3 (YouTube nhúng, chỉ khi mở bằng Nhip.cmd; js/features/dictation-youtube.js): bài có media.videoId (người học tạo:
 * source.kind 'youtube'; tài liệu lớp: "source": "youtube") phát bằng iframe youtube-nocookie điều khiển qua postMessage, sau khi
 * người học đồng ý (settings.dictation.youtubeConsent). Hình luôn hiện (không có "Ẩn hình", không có <track>); mọi phím, chế độ
 * chép, gợi ý, chấm, lịch ôn, nhích mốc, Đánh dấu câu như bài có tệp. Khung được giữ qua các lần vẽ lại (player.park → attach).
 */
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

  /** Lượt chép đang mở (một bài một lúc); null ở màn giới thiệu. */
  let run = null;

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
    ready: null, blobUrl: '', track: null, trackUrl: '', yt: null,
    range: null, own: false,   // range: { from, stopAt, rate } của câu đang chép; own: tệp đang phát theo lệnh của Nhịp
    ensure(rec) {
      if (rec && isYoutube(rec)) return this.ensureYoutube(rec);
      if (this.yt) this.dropYoutube();
      if (!rec || !hasFile(rec) || typeof document === 'undefined') return null;
      const tag = isVideo(rec) ? 'video' : 'audio';
      const key = `${tag}|${rec.media.path || `file:${rec.media.fileId}`}`;
      if (this.el && this.key === key) return this.el;
      this.dispose();
      const el = document.createElement(tag);
      el.preload = tag === 'video' ? 'metadata' : 'auto';   // video: chỉ siêu dữ liệu, tua tới câu bằng Range (không tải cả phim)
      el.className = 'dict-media';
      el.setAttribute('playsinline', '');
      el.preservesPitch = true; el.mozPreservesPitch = true; el.webkitPreservesPitch = true;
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
    /**
     * Nguồn từ kho tệp: mở bằng Nhip.cmd thì /api/files/<id> (máy chủ hỗ trợ Range); mở bằng index.html thì URL của blob trong
     * IndexedDB. Không đặt type: trình duyệt tự nhận từ nội dung (video/x-matroska, video/quicktime không có trong canPlayType).
     * Trả về true khi đã có nguồn; play() chờ kết quả này.
     */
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
    /** Phụ đề WebVTT dựng từ các câu (chữ đã sửa, mốc đã chỉnh): bật khi người học đã kiểm tra câu, không lộ đáp án trước khi gõ. */
    setTrack(rec, show) {
      const el = this.el;
      if (!show) { if (this.track && this.track.track) this.track.track.mode = 'disabled'; return true; }
      if (!el || el.tagName !== 'VIDEO' || !TA.subtitles || typeof Blob !== 'function' || !URL.createObjectURL) return false;
      this.dropTrack();
      const vtt = TA.subtitles.toVtt(segList(rec).map((s) => E.effective(rec, s)));
      this.trackUrl = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      const tr = document.createElement('track');
      tr.kind = 'subtitles'; tr.label = 'Phụ đề'; tr.srclang = 'en'; tr.src = this.trackUrl;
      el.appendChild(tr);
      if (tr.track) tr.track.mode = 'showing';
      this.track = tr;
      return true;
    },
    dropTrack() {
      if (this.track) { try { this.track.remove(); } catch { /* bỏ qua */ } }
      if (this.trackUrl) { try { URL.revokeObjectURL(this.trackUrl); } catch { /* bỏ qua */ } }
      this.track = null; this.trackUrl = '';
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
      if (this.el !== el || el.paused || this.own || !this.range) return;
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
    run = {
      id: rec.id, phase: 'seg', which,
      mode: opts.mode || st.mode, ratio: opts.ratio || clozeRatio(), hints: opts.hints ?? st.hints, speed: opts.speed || st.speed,
      queue: ids.map((i) => ({ i })), pos: 0,
      typed: '', checked: false, result: null, revealed: false, hint: 0, slow: 0, slowUsed: false, seed: null,
      tries: {}, first: {}, best: {}, lastTyped: {}, requeues: {}, missed: {}, classes: {},
      startedAt: Date.now(), autoplay: true, shadow: false, shadowOne: null, recordings: {},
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

  function resetSeg() {
    Object.assign(run, { typed: '', checked: false, result: null, revealed: false, hint: 0, slow: 0, slowUsed: false, autoplay: true, seed: null, shadowOne: null });
  }

  /** Chấm câu hiện tại, lưu tiến độ, xếp học lại; revealed: người học xem đáp án (tính 0 điểm). */
  function check(rec, { revealed = false } = {}) {
    if (!run || run.checked) return null;
    const item = run.queue[run.pos];
    const seg = eff(rec, item.i);
    if (!seg) return null;
    const res = E.compare(seg.text, run.typed, { mode: run.mode, ratio: run.ratio, seed: seedOf(rec, item.i) });
    const ratio = revealed ? 0 : res.score.ratio;
    const hints = Math.min(9, run.hint + (run.slowUsed ? 1 : 0));
    run.checked = true;
    run.revealed = revealed;
    run.result = res;
    run.tries[item.i] = (run.tries[item.i] || 0) + 1;
    const wrong = E.wrongWords(res);
    TA.store.update((s) => { D.setProgress(s, rec.id, item.i, { score: ratio, hints: hints + (revealed ? 1 : 0), wrong }); }, { quiet: true });
    if (!(item.i in run.first)) run.first[item.i] = { ratio, hinted: hints > 0, revealed };
    run.best[item.i] = Math.max(run.best[item.i] ?? 0, ratio);
    if (ratio < E.PARAMS.PASS) run.lastTyped[item.i] = run.typed.trim();
    for (const w of wrong) run.missed[w] = (run.missed[w] || 0) + 1;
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
    if (skip) run.skipped = (run.skipped || 0) + 1;
    run.pos += 1;
    if (run.pos >= run.queue.length) finish();
    else resetSeg();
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
              ${timed ? html`<button class="btn btn--ghost" type="button" data-action="mark"${attr('disabled', !canPlay)}>${TA.icon('pen')}Đánh dấu câu</button>` : ''}
              <button class="btn btn--ghost" type="button" data-action="delete">${TA.icon('trash')}Xoá bài</button>
            </div>
            ${timed && canPlay ? offsetPanel(rec) : ''}
          </form>
        </section>
        <aside class="span-5 stack">
          <section class="card">
            <div class="card__head"><h2 class="card__title">Các câu</h2><span class="card__hint">bấm số để bắt đầu từ câu đó</span></div>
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
        <section class="card dict-card">
          <div class="dict-head row-wrap">
            ${seg.speaker ? html`<span class="dict-speaker" title="Người nói">${seg.speaker}</span>` : ''}
            <span class="xs muted">${run.mode === 'first' ? 'Chữ cái đầu' : run.mode === 'cloze' ? `Điền khuyết ${pct(run.ratio)}%` : 'Gõ hết'} · <span data-dict-speed>${fmtSpeed(run.speed)}</span></span>
            ${seg.retimed ? html`<span class="chip chip--outline xs">mốc bạn sửa</span>` : ''}
          </div>
          ${isYoutube(rec) ? youtubeBox(ctx.state) : html`<div class="dict-player${isVideo(rec) && st.showVideo ? ' is-visible' : ''}" data-player>
            <span class="dict-player__icon" aria-hidden="true">${TA.icon(isTts(rec) ? 'volume' : 'headphones')}</span>
          </div>`}
          <div class="row-wrap dict-controls">
            <button type="button" class="btn" data-action="replay">${TA.icon('play')}Nghe lại <kbd>Tab</kbd></button>
            <button type="button" class="btn" data-action="slow">Chậm ${fmtSpeed(slowNext)} <kbd>Shift Tab</kbd></button>
            ${isTts(rec) ? '' : html`<button type="button" class="btn btn--ghost" data-action="back">${TA.icon('undo')}Lùi 2 giây <kbd>Ctrl ←</kbd></button>`}
            ${isFileVideo(rec) ? html`<button type="button" class="btn btn--ghost" data-action="toggle-video" aria-pressed="${!!st.showVideo}">${TA.icon(st.showVideo ? 'eye-off' : 'eye')}${st.showVideo ? 'Ẩn hình' : 'Hiện hình'}</button>` : ''}
          </div>
          ${hasFile(rec) && !isYoutube(rec) && TA.audioLoop ? TA.audioLoop.render({ id: 'dict-ab', speed: run.speed ?? st.speed, compact: true }) : ''}
          ${timedMedia(rec) ? nudgePanel(rec, seg) : ''}
          ${mask ? html`<p class="dict-mask" lang="en" aria-label="Câu có từ bị che">${mask.display}</p>` : ''}
          ${hint && !run.checked ? html`<div class="dict-hint" data-hint aria-live="polite"><span class="xs muted">Gợi ý ${hint.level}/4 · ${hint.words} từ${hint.slow ? ' · vừa phát chậm 0,6×' : ''}</span><p lang="en">${hint.mask}</p></div>` : ''}
          <label class="sr-only" for="dict-input">${placeholder}</label>
          <textarea id="dict-input" class="input dict-input" data-typed data-autosize rows="2" lang="en" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" placeholder="${placeholder}"${run.checked ? raw(' readonly') : ''} data-autofocus>${run.typed}</textarea>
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
        <p class="dict-keys xs muted">Con trỏ ở ô gõ: <kbd>Tab</kbd> nghe lại · <kbd>Shift</kbd> <kbd>Tab</kbd> nghe chậm · <kbd>Enter</kbd> ${run.checked ? 'câu tiếp' : 'kiểm tra'} · <kbd>Shift</kbd> <kbd>Enter</kbd> xuống dòng · <kbd>Esc</kbd> ra khỏi ô gõ</p>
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
      ${run.shadow ? shadowView(rec, done) : ''}
    </div>`;
  }

  /** Đọc theo (shadowing): nghe câu gốc, ghi âm giọng mình, nghe lại để so; không chấm, không lưu bản ghi. */
  function shadowView(rec, ids, { inline = false } = {}) {
    // inline: khung nhỏ ngay dưới kết quả một câu đã chấm (câu gốc đã hiện ở trên nên không in lại); chỉ dựng khi đã chấm
    if (inline && !run.checked) return '';
    if (inline) {
      const i = ids[0];
      const recd = run.recordings[i];
      return html`<div class="dict-shadow dict-shadow--inline" data-shadow>
        <p class="xs muted">Nói theo câu trên rồi nghe lại để so. Bản ghi chỉ nằm trong trang này, không lưu.</p>
        <div class="row-wrap">
          <button type="button" class="btn btn--sm" data-shadow-play="${i}">${TA.icon('play')}Nghe câu</button>
          <button type="button" class="btn btn--sm" data-shadow-rec="${i}" aria-pressed="${run.recording === i}">${run.recording === i ? 'Dừng ghi' : 'Ghi âm'}</button>
          ${recd ? html`<button type="button" class="btn btn--sm btn--ghost" data-shadow-listen="${i}">${TA.icon('volume')}Nghe bản ghi</button>` : ''}
        </div>
      </div>`;
    }
    return html`<section class="span-12 card dict-shadow" data-shadow>
      <div class="card__head"><h2 class="card__title">Đọc theo</h2><span class="card__hint">bản ghi chỉ nằm trong trang này, không lưu</span></div>
      ${isYoutube(rec) ? html`<div class="dict-shadow__player">${youtubeBox(TA.store.get())}</div>` : ''}
      <ol class="dict-shadow__list">${ids.map((i) => {
        const seg = eff(rec, i);
        if (!seg) return '';
        const recd = run.recordings[i];
        return html`<li class="dict-shadow__row">
          <p class="small" lang="en">${seg.speaker ? html`<span class="dict-speaker">${seg.speaker}</span> ` : ''}${seg.text}</p>
          <div class="row-wrap">
            <button type="button" class="btn btn--sm" data-shadow-play="${i}">${TA.icon('play')}Nghe câu</button>
            <button type="button" class="btn btn--sm" data-shadow-rec="${i}" aria-pressed="${run.recording === i}">${run.recording === i ? 'Dừng ghi' : 'Ghi âm'}</button>
            ${recd ? html`<button type="button" class="btn btn--sm btn--ghost" data-shadow-listen="${i}">${TA.icon('volume')}Nghe bản ghi</button>` : ''}
          </div>
        </li>`;
      })}</ol>
    </section>`;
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
            <textarea id="dict-edit-${s.i}" class="input" rows="2" lang="en" spellcheck="false" data-edit-input="${s.i}">${e.text}</textarea>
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
        <section class="card dict-card">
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

  // ---------- Danh sách mọi bài ----------
  function hubPage(ctx) {
    const state = ctx.state;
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
      ${list.length ? html`<div class="stack-sm">${list.map((d) => listItem(state, d, due))}</div>`
        : V.empty({
          icon: 'headphones',
          title: 'Chưa có bài chép chính tả',
          text: 'Nghe từng câu rồi gõ lại. Chép xong thì đọc theo để luyện nói.',
          // gy-chep-3: hai lối vào ngay trong khung; "Lấy từ buổi học" chỉ khi đã có buổi (tab Chép chính tả của buổi tạo bài từ bài nghe)
          actions: html`<a class="btn btn--primary" href="#/dictation/new">${TA.icon('plus')}Có video hoặc âm thanh</a>${(state.sessions || []).length ? html`<a class="btn" href="#/calendar">${TA.icon('book')}Lấy từ buổi học</a>` : ''}`,
        })}`;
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
          <div class="row-wrap xs muted" style="margin-top:4px"><span>${segList(d).length} câu</span><span>· ${mediaLabel(d)}</span>${ses ? html`<span>· ${TA.sessions.label(state, ses)}</span>` : ''}${nDue ? html`<span class="chip chip--warn">${nDue} câu đến hạn</span>` : ''}</div>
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
  });

  TA.registry.page({
    id: 'dictation', path: '/dictation/:id',
    title: (ctx) => (D.get(ctx.state, ctx.params.id) || {}).title || 'Chép chính tả',
    focus: (ctx) => !!run && run.id === ctx.params.id && (run.phase === 'seg' || run.phase === 'mark'),
    render(ctx) {
      const rec = D.get(ctx.state, ctx.params.id);
      if (!rec || !segList(rec).length) {
        if (run && run.id === ctx.params.id) run = null;
        return V.empty({ icon: 'headphones', title: rec ? 'Bài chép này chưa có câu nào' : 'Không tìm thấy bài chép', text: rec ? '' : 'Bài này có thể đã bị xoá.', actions: html`<a class="btn btn--primary" href="#/dictation">Danh sách bài chép</a>` });
      }
      // Kết quả lượt chỉ hiện khi địa chỉ còn ?i= của lượt; mở lại #/dictation/:id (không ?i) là về màn giới thiệu
      if (run && run.id === rec.id && run.phase === 'done' && !(ctx.query && ctx.query.i != null && ctx.query.i !== '')) { revokeRecordings(); run = null; }
      if (!run && ctx.query && ctx.query.on === '1' && dueOf(ctx.state, rec).length) begin(rec, 'due');
      if (!run || run.id !== rec.id) return intro(rec, ctx);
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
      ctx.on('click', '[data-start-at]', (e, b) => { if (playable(rec)) start(b.dataset.startAt); });
      ctx.on('click', '[data-action="mark"]', () => {
        run = { id: rec.id, phase: 'mark', marks: [], endMark: null, editing: null, startedAt: Date.now() };
        rerender();
      });
      // Phụ đề lệch cả bài: dịch mọi mốc (overrides); bỏ mốc đã sửa thì dùng lại mốc gốc
      ctx.on('click', '[data-shift-all]', (e, b) => {
        const bad = shiftAll(rec, Number(b.dataset.shiftAll));
        toast(bad ? `Đã dịch mốc, ${bad} câu không lưu được` : `Đã dịch mọi mốc ${sgn(Number(b.dataset.shiftAll))}`, { type: bad ? 'info' : 'ok' });
        rerender();
      });
      ctx.on('toggle', '.dict-offset', (e, d) => { offsetOpen = d.open ? rec.id : ''; }, true);
      ctx.on('click', '[data-shift-reset]', () => {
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
      if (box && !isTts(rec)) { player.ensure(rec); player.attach(box); }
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
      else if (!(inRun() && run.phase === 'done' && run.shadow)) player.setRange(null);   // Đọc theo: khoảng theo câu vừa bấm nghe

      if (inRun() && run.phase === 'seg') mountSeg(root, ctx, rec, rerender);
      else if (inRun() && run.phase === 'done') mountDone(root, ctx, rec, rerender);
      else if (inRun() && run.phase === 'mark') mountMark(root, ctx, rec, rerender);
    },
    unmount() {
      player.dispose();
      stopShadow();
      if (run && (run.phase === 'done' || run.phase === 'mark')) { revokeRecordings(); run = null; }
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
      input.addEventListener('input', () => { run.typed = input.value; });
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
      if (run.checked) setTimeout(replay, 30);
    });
    ctx.on('click', '[data-nudge-reset]', () => {
      const item = run.queue[run.pos];
      TA.store.update((s) => { D.setOverride(s, rec.id, item.i, { start: null, end: null }); }, { quiet: true });
      run.autoplay = !run.checked;
      rerender();
      if (run.checked) setTimeout(replay, 30);
    });
    ctx.on('toggle', '.dict-nudge', (e, d) => { if (run) run.nudgeOpen = d.open; }, true);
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
      if (Object.keys(run.first).length) showDone();   // có câu đã chép: hiện kết quả lượt
      // Bỏ cả `on`: lượt ôn mở từ "Ôn ngay" (?on=1) tự bắt đầu lại khi không có lượt nào, nên giữ `on` thì thoát rồi vào lại lượt cũ
      else { run = null; ctx.setQuery({ i: null, on: null }); }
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

    // Câu mới: tự phát một lần (người học vừa bấm hoặc gõ phím nên trình duyệt cho phát)
    if (run.autoplay && !run.checked) { run.autoplay = false; setTimeout(replay, 60); }

    const onKey = (e) => {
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
  }

  // ---------- Gắn sự kiện: kết quả, đọc theo ----------
  let recorder = null;
  /** Lượt xin mic đang chờ trình duyệt cho phép (token): bấm lại thì bỏ qua; rời trang thì huỷ (gán null). */
  let micPending = null;
  /** Bản ghi đọc theo đang phát lại: dừng khi phát bản khác hoặc rời trang. */
  let shadowAudio = null;
  function stopRecording() {
    if (recorder) { try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* bỏ qua */ } }
  }
  function stopShadowAudio() {
    if (shadowAudio) { try { shadowAudio.pause(); } catch { /* bỏ qua */ } shadowAudio = null; }
  }
  function revokeRecordings() {
    if (run && run.recordings) for (const u of Object.values(run.recordings)) { try { URL.revokeObjectURL(u); } catch { /* bỏ qua */ } }
  }

  /** Tắt mic, bản ghi và bản đang phát lại. */
  function stopShadow() {
    micPending = null;
    stopRecording();
    stopShadowAudio();
  }

  /**
   * Màn Đọc theo đang mở (cả bài ở màn kết quả, hoặc một câu đã chấm giữa lượt chép): vẽ lại để đổi nút Ghi âm/Dừng ghi
   * không được tắt mic. Sang câu khác, thoát hay bài khác thì không còn mở và mount sẽ tắt mic.
   */
  function shadowOpen(id) {
    if (!run || run.id !== id) return false;
    if (run.phase === 'done') return !!run.shadow;
    const q = run.queue && run.queue[run.pos];
    return run.phase === 'seg' && !!run.checked && !!q && run.shadowOne === q.i;
  }

  function mountDone(root, ctx, rec, rerender) {
    ctx.on('click', '[data-action="retry-wrong"]', () => {
      const wrong = runStats().wrong;
      const o = { mode: run.mode, ratio: run.ratio, hints: run.hints, speed: run.speed };
      revokeRecordings();
      run = null;
      if (begin(D.get(TA.store.get(), rec.id) || rec, 'all', o)) {
        run.queue = run.queue.filter((x) => wrong.includes(x.i));
        if (!run.queue.length) { run = null; rerender(); return; }
        ctx.setQuery({ i: run.queue[0].i });
      }
    });
    ctx.on('click', '[data-action="log-mistakes"]', () => logMistakes(D.get(TA.store.get(), rec.id) || rec));
    ctx.on('click', '[data-action="leave"]', () => { revokeRecordings(); run = null; });
    ctx.on('click', '[data-add-word]', (e, b) => {
      const w = b.dataset.addWord;
      const seg = segList(rec).map((s) => E.effective(rec, s)).find((s) => E.normalize(s.text).includes(E.normalize(w)[0]));
      addWord(rec, w, seg ? seg.text : '');
    });
    ctx.on('click', '[data-action="shadow"]', () => { run.shadow = !run.shadow; rerender(); });
    mountShadow(ctx, rec, rerender);
  }

  /** Nghe câu, ghi âm, nghe bản ghi: dùng chung cho Đọc theo cả bài (màn kết quả) và Đọc theo câu này (giữa lượt chép). */
  function mountShadow(ctx, rec, rerender) {
    ctx.on('click', '[data-shadow-play]', (e, b) => { stopShadowAudio(); playSeg(rec, eff(rec, Number(b.dataset.shadowPlay)), { rate: run.speed }); });
    ctx.on('click', '[data-shadow-listen]', (e, b) => {
      const u = run.recordings[Number(b.dataset.shadowListen)];
      if (!u) return;
      player.halt();
      stopShadowAudio();
      const a = new Audio(u);
      shadowAudio = a;
      a.play().catch(() => {});
    });
    ctx.on('click', '[data-shadow-rec]', async (e, b) => {
      const i = Number(b.dataset.shadowRec);
      if (micPending) return;   // đang chờ trình duyệt cho phép mic: bấm đúp không tạo MediaRecorder thứ hai
      stopShadowAudio();   // bản ghi cũ đang phát thì dừng, khỏi lọt vào bản ghi mới
      if (run.recording === i) { stopRecording(); return; }
      stopRecording();
      player.halt();
      const token = {};
      micPending = token;
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (err) {
        if (micPending === token) micPending = null;
        toast(TA.swRecorder ? TA.swRecorder.micError(err).message : 'Không mở được mic.', { type: 'error', timeout: 6000 });
        return;
      }
      // Rời trang (unmount huỷ token) hoặc lượt đã đổi trong lúc chờ quyền mic: tắt mic vừa được cấp, không ghi
      const stale = micPending !== token || !run || run.id !== rec.id || !(run.phase === 'done' || run.phase === 'seg');
      if (micPending === token) micPending = null;
      if (stale) { stream.getTracks().forEach((t) => t.stop()); return; }
      const chunks = [];
      const r = new MediaRecorder(stream);
      const mine = run;
      recorder = r;
      r.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorder === r) recorder = null;
        if (!run || run !== mine) return;
        if (run.recordings[i]) URL.revokeObjectURL(run.recordings[i]);
        if (chunks.length) run.recordings[i] = URL.createObjectURL(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
        if (run.recording === i) run.recording = null;   // đã chuyển sang ghi câu khác thì giữ trạng thái của câu đó
        rerender();
      };
      r.start();
      run.recording = i;
      rerender();
    });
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
    ctx.on('click', '[data-action="mark-start"]', () => { run.marks = []; run.endMark = null; redraw(); player.playAll(0); });
    ctx.on('click', '[data-action="mark-toggle"]', () => { if (!el) return; if (el.paused) player.playAll(null); else player.halt(); });
    ctx.on('click', '[data-action="mark-exit"]', () => { player.halt(); run = null; rerender(); });
    ctx.on('click', '[data-action="mark-reset"]', () => {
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
      if (!run || run.id !== rec.id || run.phase !== 'mark' || !el) return;
      if (document.querySelector('.panel, .dialog[open], .palette')) return;
      if (e.target.closest('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === ' ' || e.code === 'Space') {
        if (e.target.closest('button, a')) e.target.blur();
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

  /**
   * gy-chep-3: chưa có bài chép nhưng đã có buổi học với bài nghe (âm thanh kèm lời thoại): một dòng mời thử, dẫn tới tab Chép chính tả
   * của buổi đó. Không chen vào phiên đầu (đang làm 8 câu hay học 5 từ); không có buổi nào thì không hiện gì.
   */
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
    begin, check, advance, runStats, logMistakes, marksToTimes, unfinished, playable, player, removeRecord, shiftAll, nudge,
    shadowOpen,
    get run() { return run; }, set run(v) { run = v; },
    setTyped(t) { if (run) run.typed = String(t); },
  };
})(window.TA);
