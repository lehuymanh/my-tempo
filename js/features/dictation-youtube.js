/**
 * YouTube nhúng cho bài chép chính tả (docs/luu-tru/ke-hoach-v3.md §B3, §9): chỉ khi mở Nhịp bằng Nhip.cmd (http://127.0.0.1).
 *
 * An toàn và riêng tư:
 *   - Không nạp script của bên thứ ba (không có iframe_api). Một <iframe> tới www.youtube-nocookie.com/embed/<id>?enablejsapi=1&origin=…
 *     được điều khiển bằng postMessage theo giao thức của trình phát nhúng (chính iframe_api cũng dùng): gửi
 *     {"event":"listening","id":n,"channel":"widget"} (lặp lại tới khi có onReady) để nhận initialDelivery, infoDelivery (currentTime,
 *     playerState, playbackRate, availablePlaybackRates, duration), onReady, onStateChange, onError; lệnh
 *     {"event":"command","func":"seekTo"|"playVideo"|"pauseVideo"|"setPlaybackRate"|…,"args":[…]} chỉ gửi tới đúng nguồn gốc của trình phát.
 *   - Chỉ nhận message có origin https://www.youtube-nocookie.com và source là chính iframe đó; chỉ JSON.parse trong try/catch, không
 *     eval, kiểm kiểu từng trường (giá trị lạ bị bỏ).
 *   - Trước iframe đầu tiên người học phải đồng ý (settings.dictation.youtubeConsent; tắt ở Cài đặt → Chép chính tả). Mở bằng
 *     index.html (file://) thì không bao giờ tạo iframe: trình phát YouTube không chạy ở đó (lỗi 153, sai origin).
 *   - Bài chỉ lưu mã video (media.videoId) và lời thoại người học dán; không tải video hay phụ đề, không gọi API nào khác của YouTube.
 *   - Khung co theo chiều rộng, giữ 16:9 (≥ 480×270 khi đủ chỗ), không phủ gì lên khung; hình luôn hiện (điều khoản của YouTube:
 *     không tách tiếng khỏi hình), nên bài YouTube không có nút "Ẩn hình".
 *
 * Phát một câu: setPlaybackRate (mức gần nhất trong availablePlaybackRates: YouTube không có 0,6×, 0,8×) → seekTo(start) → playVideo;
 * dừng ở end theo currentTime của infoDelivery cộng một hẹn giờ tính từ lần nhận currentTime gần nhất (tin cũ từ trước lệnh tua bị bỏ).
 * Đang chép một câu (setRange) mà người học bấm phát trên khung video: cũng chỉ chạy trong câu đó rồi tự dừng.
 * Lỗi: onError (2, 5, 100, 101/150 cấm nhúng, 153) hoặc không có onReady sau 10 giây → dòng báo lỗi tiếng Việt dưới khung, nút
 * "Thử lại" (data-yt-retry, trang gắn vào retry()) và liên kết "Mở trên YouTube"; trang không treo. Kẹt ở "đang tải" quá 8 giây
 * (rớt mạng giữa bài: trình phát không báo lỗi và không tự chạy lại) → dòng nhắc kèm "Thử lại"; có mạng lại thì tự tải lại.
 *
 * Giữ iframe qua các lần vẽ lại trang: trước khi vẽ lại (ctx.cleanup) trang gọi park(): khung được chuyển vào một phần tử ẩn ngoài
 * vùng trang bằng moveBefore (Chrome, Edge 133+: di chuyển mà không tải lại iframe), rồi attach(box) đưa về chỗ mới. Trình duyệt chưa
 * có moveBefore thì iframe tải lại và bắt tay lại từ đầu (lệnh phát chờ onReady).
 *
 *   TA.dictationYoutube.create(videoId, { onEvent }) → bộ điều khiển { attach(box), park(), play(from, stopAt, rate), playAll(from),
 *     halt(), seek(t), retry(), destroy(), on(fn), media (currentTime, paused, duration, addEventListener('timeupdate')), … }
 *   canEmbed(state) → { ok, reason: '' | 'file' | 'consent' } · gate(state) → dòng xin phép hoặc "cần Nhip.cmd" · setConsent(bật)
 *   embedUrl(id, origin) · watchUrl(id) · nearestRate(muốn, danh sách) · errorText(mã) · env (thay được trong kiểm thử)
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;

  const ORIGIN = 'https://www.youtube-nocookie.com';
  const READY_TIMEOUT = 10000;        // ms: không có onReady sau mức này thì báo lỗi, không treo trang
  const LISTEN_EVERY = 250;           // ms: gửi lại "listening" tới khi có onReady (như iframe_api)
  const LISTEN_SLOW = 2000;           // ms: đã báo chờ quá lâu thì vẫn hỏi, thưa hơn: mạng chậm tải xong là lỗi tự gỡ
  const START_TIMEOUT = 5000;         // ms: đã ra lệnh phát mà chưa thấy phát (cũng không đang tải) thì nhắc bấm vào khung
  const SLOW_TIMEOUT = 8000;          // ms: kẹt ở "đang tải" lâu mức này thì báo kèm Thử lại (rớt mạng: trình phát kẹt mãi, không báo lỗi)
  const TICK = 200;                   // ms: báo thời gian ước tính khi đang phát (màn Đánh dấu câu)
  const MAX_MESSAGE = 2 * 1024 * 1024;   // ký tự: tin dài hơn bị bỏ (initialDelivery thường vài chục KB)
  const MAX_EXTRAPOLATE = 1.5;        // giây: thời gian ước tính không vượt quá mức này tính từ lần nhận currentTime gần nhất
  const CONSENT_TEXT = 'Trang này sẽ tải trình phát của YouTube; Google thấy địa chỉ IP của bạn.';
  const ID_RE = /^[A-Za-z0-9_-]{11}$/;

  const ERRORS = {
    2: 'Mã video không hợp lệ: kiểm tra lại địa chỉ đã dán.',
    5: 'Trình phát YouTube không phát được video này trên trình duyệt (lỗi HTML5). Bấm Thử lại, hoặc tải lại trang.',
    100: 'Không tìm thấy video: video đã bị xoá, để riêng tư hoặc không tồn tại.',
    101: 'YouTube không cho phát video này ở đây: chủ video cấm nhúng, video không còn, hoặc YouTube tạm từ chối. Bấm Thử lại; vẫn vậy thì video này chỉ xem được trên YouTube.',
    150: 'YouTube không cho phát video này ở đây: chủ video cấm nhúng, video không còn, hoặc YouTube tạm từ chối. Bấm Thử lại; vẫn vậy thì video này chỉ xem được trên YouTube.',
    153: 'YouTube từ chối trình phát nhúng (lỗi 153: thiếu địa chỉ trang nhúng). Mở Nhịp bằng biểu tượng Nhịp TOEIC (http://127.0.0.1), không mở index.html.',
    timeout: `Trình phát YouTube chưa sẵn sàng sau ${READY_TIMEOUT / 1000} giây: máy có thể đang không có mạng, mạng chặn YouTube, hoặc video không còn.`,
  };
  /** Câu báo lỗi tiếng Việt cho mã lỗi của trình phát (số) hoặc 'timeout'. */
  const errorText = (code) => ERRORS[code] || `Trình phát YouTube báo lỗi${code != null && code !== '' ? ` ${code}` : ''}. Bấm Thử lại, hoặc mở video trên YouTube.`;

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const isState = (x) => Number.isInteger(x) && x >= -1 && x <= 5;
  const isRate = (x) => isNum(x) && x > 0 && x <= 16;
  const fmt = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

  /** Môi trường của trình duyệt; kiểm thử thay bằng cửa sổ, tài liệu, đồng hồ, hẹn giờ giả. */
  const env = {
    win: () => (typeof window !== 'undefined' ? window : null),
    doc: () => (typeof document !== 'undefined' ? document : null),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (t) => clearTimeout(t),
    setInterval: (fn, ms) => (typeof setInterval === 'function' ? setInterval(fn, ms) : 0),
    clearInterval: (t) => { if (typeof clearInterval === 'function') clearInterval(t); },
    now: () => Date.now(),
    origin: () => (typeof location !== 'undefined' && location && typeof location.origin === 'string' ? location.origin : ''),
    server: () => !!(TA.storage && TA.storage.mode === 'server'),
  };

  // ---------- Đồng ý, khả dụng ----------
  const consented = (state) => !!(state && state.settings && state.settings.dictation && state.settings.dictation.youtubeConsent === true);
  /** Tạo được iframe không: mở bằng Nhip.cmd (máy chủ cục bộ) và người học đã đồng ý. reason: 'file' | 'consent' khi không. */
  function canEmbed(state) {
    if (!env.server()) return { ok: false, reason: 'file' };
    if (!consented(state === undefined && TA.store ? TA.store.get() : state)) return { ok: false, reason: 'consent' };
    return { ok: true, reason: '' };
  }
  /** Lưu lựa chọn của người học (Cài đặt → Chép chính tả cũng đổi được); không vẽ lại trang: nơi gọi tự vẽ lại. */
  function setConsent(on) {
    TA.store.update((s) => {
      const dc = { ...((s.settings && s.settings.dictation) || {}) };
      if (on) dc.youtubeConsent = true; else delete dc.youtubeConsent;
      s.settings.dictation = dc;
    }, { quiet: true });
  }
  /** Dòng thay cho khung video khi chưa tạo được iframe ('' khi tạo được): cần Nhip.cmd, hoặc xin phép (nút data-yt-consent). */
  function gate(state) {
    const c = canEmbed(state);
    if (c.ok) return '';
    if (c.reason === 'file') {
      return html`<div class="dict-yt-gate" role="note">${TA.icon('info')}<p class="small">Video YouTube chỉ phát được khi mở Nhịp bằng biểu tượng <strong>Nhịp TOEIC</strong>: mở bằng <code>index.html</code> thì trình phát YouTube không chạy.</p></div>`;
    }
    return html`<div class="dict-yt-gate" role="group" aria-label="Xin phép tải trình phát YouTube">${TA.icon('info')}<p class="small">${CONSENT_TEXT}</p>
      <button type="button" class="btn btn--sm btn--primary" data-yt-consent>Đồng ý, tải trình phát</button></div>`;
  }

  // ---------- Địa chỉ, tốc độ ----------
  /** Địa chỉ nhúng (chế độ không cookie): enablejsapi=1 để điều khiển bằng postMessage, origin là trang này (Nhip.cmd). */
  const embedUrl = (videoId, origin) => `${ORIGIN}/embed/${encodeURIComponent(videoId)}?enablejsapi=1&origin=${encodeURIComponent(origin || '')}&controls=1&rel=0&playsinline=1&modestbranding=1&cc_load_policy=0&iv_load_policy=3`;
  /** Liên kết thường để mở video trên YouTube (khi không nhúng được). */
  const watchUrl = (videoId) => `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  /** Danh sách tốc độ trình phát trả về: số dương ≤ 16, không trùng, tăng dần (tối đa 20 mức). */
  const cleanRates = (list) => [...new Set((Array.isArray(list) ? list : []).filter(isRate))].sort((a, b) => a - b).slice(0, 20);
  /** Mức gần `want` nhất trong `rates` (cách đều thì lấy mức chậm hơn); chưa có danh sách thì 1 (mức luôn có). */
  function nearestRate(want, rates) {
    const list = cleanRates(rates);
    const w = isRate(Number(want)) ? Number(want) : 1;
    if (!list.length) return 1;
    let best = list[0];
    for (const r of list) {
      const d = Math.abs(r - w), bd = Math.abs(best - w);
      if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && r < best)) best = r;
    }
    return best;
  }

  // ---------- Bãi đỗ: phần tử ẩn ngoài vùng trang, giữ iframe trong lúc trang vẽ lại ----------
  let lot = null;
  function parkingLot(doc) {
    if (lot && lot.isConnected) return lot;
    if (!doc || !doc.body) return null;
    lot = doc.createElement('div');
    lot.className = 'dict-yt-park';
    lot.hidden = true;
    lot.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(lot);
    return lot;
  }
  function dropLot() {
    if (lot && !lot.firstChild && lot.parentNode) lot.parentNode.removeChild(lot);
    if (lot && !lot.firstChild) lot = null;
  }
  /** Chuyển node vào cuối parent; true khi giữ được trạng thái (moveBefore, hoặc đã ở đó), false khi iframe sẽ tải lại. */
  function moveInto(parent, node) {
    if (node.parentNode === parent) return true;
    if (typeof parent.moveBefore === 'function' && node.isConnected && parent.isConnected) {
      try { parent.moveBefore(node, null); return true; } catch { /* khác cây tài liệu: chuyển thường */ }
    }
    parent.appendChild(node);
    return false;
  }

  // ---------- Bộ điều khiển ----------
  let channel = 0;

  /**
   * Bộ điều khiển một trình phát nhúng cho video `videoId` (null khi mã sai hoặc chưa được phép tạo iframe). opts.onEvent(kind, ctl):
   * 'ready' | 'play' | 'stop' | 'error' | 'stalled' | 'slow' | 'state' | 'info'; thời gian: media.addEventListener('timeupdate').
   * Iframe chỉ được tạo ở lần attach(box) đầu tiên.
   */
  function create(videoId, opts = {}) {
    if (!ID_RE.test(String(videoId || '')) || !canEmbed().ok) return null;
    const win = env.win();
    if (!win || typeof win.addEventListener !== 'function') return null;
    const listeners = new Set();
    const timeFns = new Set();
    if (typeof opts.onEvent === 'function') listeners.add(opts.onEvent);
    let wrap = null, frame = null, iframe = null, statusEl = null;
    let listenTimer = 0, readyTimer = 0, stopTimer = 0, startTimer = 0, slowTimer = 0, ticker = 0;
    let seg = null, started = false, pending = null, destroyed = false, fresh = true;
    let last = null;           // lệnh phát gần nhất: Thử lại lúc đang kẹt thì phát tiếp lệnh này
    let retried = false;       // đã tự tải lại một lần vì YouTube từ chối (phát được thì tính lại từ đầu)
    let rested = false;        // trình phát đã thật sự dừng kể từ lần Nhịp phát gần nhất
    let loaded = false;        // trang nhúng hiện tại đã bắn "load"
    let asking = false;        // vừa có "load" lúc trình phát đã sẵn sàng: đang hỏi xem vẫn trang cũ hay trang mới

    const ctl = {
      videoId, id: ++channel,
      status: 'idle',          // 'idle' (chưa có iframe) | 'loading' | 'ready' | 'error'
      error: null,             // { code, text }
      playing: false,          // đang phát theo lệnh của Nhịp (một câu, hoặc liền khi đánh dấu câu)
      stalled: false,
      slow: false,             // đang phát mà kẹt ở "đang tải" quá SLOW_TIMEOUT
      state: null,             // playerState gần nhất: -1 chưa phát, 0 hết, 1 đang phát, 2 dừng, 3 đang tải, 5 đã nạp
      time: 0, timeAt: 0,      // currentTime gần nhất (giây) và lúc nhận (env.now(), ms)
      rate: 1, wanted: 1, rates: [], duration: null,
      range: null,             // { from, stopAt, rate }: câu đang chép; bấm phát trên khung thì chỉ chạy trong khoảng này
      get iframe() { return iframe; },
      get wrap() { return wrap; },
    };

    const emit = (kind) => { for (const fn of [...listeners]) { try { fn(kind, ctl); } catch (err) { console.error('[youtube]', err); } } };
    const clear = (t, interval) => { if (t) (interval ? env.clearInterval : env.clearTimeout)(t); return 0; };

    function post(msg) {
      const w = iframe && iframe.contentWindow;
      if (!w || typeof w.postMessage !== 'function') return false;
      try { w.postMessage(JSON.stringify({ ...msg, id: ctl.id, channel: 'widget' }), ORIGIN); return true; } catch { return false; }
    }
    const command = (func, args = []) => post({ event: 'command', func, args });
    function disableCaptions() {
      for (const mod of ['captions', 'cc']) {
        command('unloadModule', [mod]);
        command('setOption', [mod, 'track', {}]);
      }
    }

    // ----- Dòng trạng thái dưới khung (không phủ lên khung) -----
    function statusView() {
      if (ctl.status === 'loading') return html`<p class="xs muted">Đang tải trình phát YouTube…</p>`;
      if (ctl.status === 'error' && ctl.error) {
        return html`<div class="dict-yt__error"><p class="small">${TA.icon('alert')}<span>${ctl.error.text}</span></p>
          <div class="row-wrap"><button type="button" class="btn btn--sm" data-yt-retry>${TA.icon('repeat')}Thử lại</button>
          <a class="btn btn--sm btn--ghost" href="${U.safeUrl(watchUrl(videoId))}" target="_blank" rel="noopener noreferrer">${TA.icon('arrow-up-right')}Mở trên YouTube</a></div></div>`;
      }
      if (ctl.stalled || ctl.slow) {
        return html`<div class="dict-yt__error"><p class="small">${TA.icon('alert')}<span>${ctl.stalled
          ? 'Video chưa phát: trình duyệt có thể chặn tự phát, hoặc mạng chậm. Bấm nút phát ngay trên khung video, hoặc bấm Thử lại để tải lại video.'
          : 'Video tải lâu quá, có thể mạng vừa bị đứt. Đợi thêm một chút, hoặc bấm Thử lại để tải lại video và nghe lại câu này.'}</span></p>
          <div class="row-wrap"><button type="button" class="btn btn--sm" data-yt-retry>${TA.icon('repeat')}Thử lại</button></div></div>`;
      }
      if (ctl.status === 'ready' && ctl.playing && Math.abs(ctl.rate - ctl.wanted) > 0.001) {
        return html`<p class="xs muted">Tốc độ ${fmt(ctl.rate)}×: YouTube không có ${fmt(ctl.wanted)}×, dùng mức gần nhất.</p>`;
      }
      return '';
    }
    function paint() {
      if (!statusEl) return;
      const out = String(statusView());
      if (statusEl.innerHTML !== out) statusEl.innerHTML = out;
    }
    function setStatus(s) { ctl.status = s; paint(); }

    // ----- Bắt tay: "listening" tới khi có onReady; không có thì báo lỗi sau READY_TIMEOUT -----
    // Mỗi trang nhúng chỉ gửi onReady một lần, thường TRƯỚC khi iframe bắn "load"; hỏi thêm thì trả lời "alreadyInitialized".
    function stopHandshake() { listenTimer = clear(listenTimer, true); readyTimer = clear(readyTimer); asking = false; }
    const listen = (every) => { post({ event: 'listening' }); listenTimer = env.setInterval(() => post({ event: 'listening' }), every); };
    function startHandshake() {
      stopHandshake();
      ctl.error = null;
      setStatus('loading');
      listen(LISTEN_EVERY);
      readyTimer = env.setTimeout(() => { readyTimer = 0; if (ctl.status !== 'ready') fail('timeout'); }, READY_TIMEOUT);
    }
    /** iframe vừa (hoặc sắp) tải lại: trạng thái cũ của trình phát không còn, câu đang phát bỏ, bắt tay lại. */
    function restart() {
      loaded = false;
      forget();
      startHandshake();
    }
    /** Quên trạng thái của trang nhúng cũ; câu đang phát coi như dừng. */
    function forget() {
      reset();
      if (ctl.playing) { ctl.playing = false; emit('stop'); }
      ctl.state = null;
    }
    const waiting = () => ctl.status === 'loading' || !!(ctl.error && ctl.error.code === 'timeout');
    function ready() {
      const again = asking;
      stopHandshake();
      if (!waiting()) {
        // Đã bắt tay, hoặc lỗi trình phát đã báo (cấm nhúng, không có video…; giữ nguyên tới khi Thử lại): onReady lặp lại thì bỏ qua.
        // Riêng onReady trả lời lần hỏi sau "load" là của trang mới (iframe tự tải lại): trạng thái cũ không còn, nhận lại từ đầu.
        if (!again) return;
        // Chưa chắc trang cũ hay mới: câu đang nghe bị quên thì video (nếu thật sự còn chạy) phải dừng, không để chạy qua cuối câu
        if (ctl.playing) command('pauseVideo');
        forget();
      }
      ctl.error = null;
      setStatus('ready');
      for (const ev of ['onStateChange', 'onError', 'onPlaybackRateChange', 'onApiChange']) command('addEventListener', [ev]);
      command('getAvailablePlaybackRates');
      disableCaptions();
      emit('ready');
      if (pending) { const p = pending; pending = null; p.run(); }
    }
    /** "alreadyInitialized": trang nhúng này đã bắt tay rồi. Lúc đang đổi trang (chưa có "load") thì đó là lời của trang cũ, bỏ qua. */
    function already() {
      if (!loaded) return;
      if (waiting()) ready(); else stopHandshake();
    }
    function fail(code) {
      // YouTube có lúc từ chối tạm (150) rồi tải lại thì phát được: tự tải lại một lần trước khi báo
      if ((code === 101 || code === 150) && !retried) { retried = true; ctl.retry(); return; }
      stopHandshake();
      if (code === 'timeout') listen(LISTEN_SLOW);
      ctl.error = { code, text: errorText(code) };
      if (pending) { const p = pending; pending = null; p.resolve(false); }
      reset();
      if (ctl.playing) { ctl.playing = false; emit('stop'); }
      setStatus('error');
      emit('error');
    }

    // ----- Phát, dừng ở cuối câu -----
    function stopTicker() { ticker = clear(ticker, true); }
    function startTicker() {
      if (ticker || !timeFns.size) return;
      ticker = env.setInterval(() => { if (!ctl.playing) { stopTicker(); return; } emitTime(); }, TICK);
    }
    function emitTime() {
      const t = estimate();
      for (const fn of [...timeFns]) { try { fn({ type: 'timeupdate', currentTime: t }); } catch (err) { console.error('[youtube]', err); } }
    }
    function reset() {
      stopTimer = clear(stopTimer);
      startTimer = clear(startTimer);
      stopTicker();
      seg = null;
      started = false;
      flowing();
      if (ctl.stalled) { ctl.stalled = false; paint(); }
      if (pending) { const p = pending; pending = null; p.resolve(true); }   // lệnh cũ bị lệnh mới thay
    }
    /** Hết câu (hoặc người học tự dừng trên khung): sendPause khi Nhịp tự dừng. */
    function finish(sendPause) {
      last = null;
      if (sendPause) command('pauseVideo');
      stopTimer = clear(stopTimer);
      startTimer = clear(startTimer);
      stopTicker();
      seg = null;
      started = false;
      flowing();
      if (ctl.playing) { ctl.playing = false; paint(); emit('stop'); }
    }
    /** Video đang chạy (hoặc đã dừng): thôi canh, gỡ dòng "tải lâu". */
    function flowing() {
      slowTimer = clear(slowTimer);
      if (ctl.slow) { ctl.slow = false; paint(); }
    }
    /** Đang phát mà trình phát chuyển sang "đang tải": kẹt quá lâu thì báo. */
    function watchSlow() {
      if (slowTimer || ctl.slow || !ctl.playing) return;
      slowTimer = env.setTimeout(() => {
        slowTimer = 0;
        if (ctl.playing && ctl.state === 3 && ctl.status === 'ready') { ctl.slow = true; paint(); emit('slow'); }
      }, SLOW_TIMEOUT);
    }
    /** Có mạng lại lúc đang kẹt: trình phát không tự chạy tiếp, nên tải lại. */
    function onOnline() { if (!destroyed && (ctl.slow || ctl.stalled)) ctl.retry(); }
    /** Hẹn giờ dừng tính từ vị trí t (giây) vừa biết, theo tốc độ đang phát. */
    function scheduleStop(t) {
      stopTimer = clear(stopTimer);
      if (!seg) return;
      const remain = (seg.stopAt - t) / (ctl.rate || 1);
      if (remain <= 0.01) { finish(true); return; }
      const mine = seg;
      stopTimer = env.setTimeout(() => { stopTimer = 0; if (seg === mine) finish(true); }, Math.max(10, remain * 1000));
    }
    function armStart() {
      startTimer = clear(startTimer);
      startTimer = env.setTimeout(() => {
        startTimer = 0;
        if (ctl.playing && !started && ctl.state !== 3 && ctl.status === 'ready') { ctl.stalled = true; paint(); emit('stalled'); }
      }, START_TIMEOUT);
    }
    /** Vị trí ước tính lúc này: currentTime gần nhất + thời gian đã trôi khi đang phát (tối đa MAX_EXTRAPOLATE giây). */
    function estimate() {
      let t = ctl.time;
      if (ctl.playing && (ctl.state === 1 || started) && ctl.timeAt) t += Math.min(MAX_EXTRAPOLATE, Math.max(0, (env.now() - ctl.timeAt) / 1000) * (ctl.rate || 1));
      return Math.round(t * 1000) / 1000;
    }

    /**
     * Người học bấm phát ngay trên khung video (không qua nút của Nhịp) lúc đang chép một câu: đang ở giữa câu thì nghe tiếp từ đó,
     * còn ở cuối câu hoặc ngoài câu thì nghe từ đầu câu. Cách nào cũng tự dừng ở cuối câu, không chạy sang câu sau (lộ câu sau).
     * Chỉ nhận khi trình phát đã thật sự dừng (rested): tin "đang phát" còn trên đường lúc Nhịp vừa cho dừng thì không tính.
     */
    function adopt() {
      const { from, stopAt, rate } = ctl.range;
      if (!shown() || ctl.status !== 'ready') return;
      if (ctl.time < from - 0.3 || ctl.time >= stopAt - 0.3) { ctl.play(from, stopAt, rate); return; }
      reset();
      seg = { from: ctl.time, stopAt, window: Infinity, confirmed: true };
      started = true;
      rested = false;
      ctl.playing = true;
      ctl.timeAt = env.now();
      last = () => ctl.play(from, stopAt, rate);
      scheduleStop(ctl.time);
      startTicker();
      emit('play');
    }

    function setState(v) {
      const was = ctl.state;
      ctl.state = v;
      if (v === 1 || v === 5) disableCaptions();
      if (v === 1 && ctl.status === 'error' && ctl.error && (ctl.error.code === 101 || ctl.error.code === 150)) {
        // Báo "cấm nhúng" nhưng trình phát đang phát thật (YouTube từ chối giả): tin "đang phát" là bằng chứng trang dùng được, gỡ lỗi để Nhịp còn giữ khoảng của câu
        ctl.error = null;
        setStatus('ready');
        for (const ev of ['onStateChange', 'onError', 'onPlaybackRateChange', 'onApiChange']) command('addEventListener', [ev]);
        command('getAvailablePlaybackRates');
        emit('ready');
      }
      if (v === 1) {
        retried = false;
        flowing();
        if (!ctl.playing && ctl.range && rested) adopt();
        else if (ctl.playing) {
          started = true;
          startTimer = clear(startTimer);
          if (ctl.stalled) { ctl.stalled = false; paint(); }
          // Vừa bắt đầu (hoặc phát tiếp sau khi tải): thời gian trôi từ lúc này; tin "đang phát" lặp lại thì giữ hẹn giờ của currentTime
          if (was !== 1) {
            ctl.timeAt = env.now();
            if (seg) scheduleStop(seg.confirmed ? ctl.time : seg.from);
          }
          startTicker();
        }
      } else if (v === 3) {
        stopTimer = clear(stopTimer);   // đang tải: thời gian không trôi, hẹn lại khi phát tiếp
        watchSlow();
      } else if ((v === 0 || v === 2) && ctl.playing && started) {
        finish(false);   // hết video, hoặc người học bấm dừng trên khung (tin dừng cũ trước lệnh phát mới bị bỏ: started còn false)
      }
      if (!ctl.playing && v !== 1 && v !== 3) rested = true;
      emit('state');
    }
    function onTime(t) {
      if (seg && !seg.confirmed) {
        if (Math.abs(t - seg.from) > seg.window) return;   // tin cũ, gửi trước khi lệnh tua tới nơi: bỏ
        seg.confirmed = true;
      }
      ctl.time = t;
      ctl.timeAt = env.now();
      emitTime();
      if (!seg) return;
      if (t >= seg.stopAt - 0.005) { finish(true); return; }
      if (t > seg.from + 0.05 && ctl.playing) { started = true; startTimer = clear(startTimer); }
      if (started && ctl.state !== 3) scheduleStop(t);
    }
    function info(x) {
      if (!isObj(x)) return;
      if (Array.isArray(x.availablePlaybackRates)) { const r = cleanRates(x.availablePlaybackRates); if (r.length) ctl.rates = r; }
      if (isRate(x.playbackRate)) ctl.rate = x.playbackRate;
      if (isNum(x.duration) && x.duration > 0 && x.duration < 1e6) ctl.duration = x.duration;
      if (!ctl.playing && isNum(x.currentTime) && x.currentTime >= 0) ctl.time = x.currentTime;   // tua trên khung rồi mới phát: biết chỗ mới trước
      if (isState(x.playerState)) setState(x.playerState);
      if (isNum(x.currentTime) && x.currentTime >= 0 && x.currentTime < 1e6) onTime(x.currentTime);
      emit('info');
    }

    /** Tin từ trình phát: chỉ đúng nguồn gốc và đúng iframe; JSON.parse trong try/catch; kiểm kiểu từng trường. */
    function onMessage(e) {
      if (destroyed || !iframe || !e || e.origin !== ORIGIN) return;
      const src = iframe.contentWindow;
      if (!src || e.source !== src) return;
      if (typeof e.data !== 'string' || !e.data || e.data.length > MAX_MESSAGE) return;
      let d;
      try { d = JSON.parse(e.data); } catch { return; }
      if (!isObj(d) || typeof d.event !== 'string') return;
      switch (d.event) {
        case 'onReady': ready(); break;
        case 'alreadyInitialized': already(); break;
        case 'initialDelivery': case 'infoDelivery': info(d.info); break;
        case 'onStateChange': if (isState(d.info)) setState(d.info); break;
        case 'onError': if (d.info == null || isNum(d.info) || typeof d.info === 'string') fail(isNum(d.info) ? d.info : String(d.info ?? '').slice(0, 20)); break;
        case 'onPlaybackRateChange': if (isRate(d.info)) ctl.rate = d.info; break;
        case 'onApiChange': disableCaptions(); break;
        default: break;
      }
    }
    function onLoad() {
      if (destroyed) return;
      loaded = true;
      if (waiting()) { post({ event: 'listening' }); return; }
      // Đã sẵn sàng (hoặc đã báo lỗi của video) rồi mới tới "load": thường vẫn là trang đó, nên giữ nguyên và hỏi lại một câu.
      // Bắt tay lại từ đầu ở đây sẽ chờ một onReady không bao giờ tới, rồi báo nhầm là mất mạng.
      stopHandshake();
      listen(LISTEN_EVERY);
      asking = true;
      readyTimer = env.setTimeout(stopHandshake, READY_TIMEOUT);
    }

    function build(doc) {
      wrap = doc.createElement('div');
      wrap.className = 'dict-yt';
      frame = doc.createElement('div');
      frame.className = 'dict-yt__frame';
      iframe = doc.createElement('iframe');
      iframe.setAttribute('title', 'Trình phát YouTube (video của bài chép chính tả)');
      iframe.setAttribute('width', '480');
      iframe.setAttribute('height', '270');
      iframe.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
      iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      iframe.setAttribute('src', embedUrl(videoId, env.origin()));
      iframe.addEventListener('load', onLoad);
      frame.appendChild(iframe);
      statusEl = doc.createElement('div');
      statusEl.className = 'dict-yt__status';
      statusEl.setAttribute('role', 'status');
      statusEl.setAttribute('aria-live', 'polite');
      wrap.appendChild(frame);
      wrap.appendChild(statusEl);
      win.addEventListener('message', onMessage);
      win.addEventListener('online', onOnline);
    }

    /** Gắn khung vào box của trang (tạo iframe ở lần đầu, khi vẫn được phép). Trả về true khi khung đã nằm trong box. */
    ctl.attach = function attach(box) {
      if (destroyed || !box || typeof box.appendChild !== 'function') return false;
      if (!wrap) {
        if (!canEmbed().ok) return false;
        const doc = env.doc();
        if (!doc || typeof doc.createElement !== 'function') return false;
        build(doc);
      }
      const kept = moveInto(box, wrap);
      if (fresh) { fresh = false; startHandshake(); } else if (!kept) restart();
      return true;
    };
    /** Trước khi trang vẽ lại: chuyển khung sang bãi đỗ ẩn bằng moveBefore (giữ trạng thái); không có moveBefore thì để nguyên. */
    ctl.park = function park() {
      if (destroyed || !wrap || !wrap.isConnected) return false;
      const doc = env.doc();
      const l = parkingLot(doc);
      if (!l || typeof l.moveBefore !== 'function') return false;
      if (wrap.parentNode === l) return true;
      try { l.moveBefore(wrap, null); return true; } catch { return false; }
    };
    /** Khung đang nằm trong trang (không ở bãi đỗ, không bị gỡ): chỉ khi đó mới phát (điều khoản: hình phải hiện). */
    const shown = () => !!(wrap && wrap.isConnected && (!lot || wrap.parentNode !== lot));
    ctl.shown = shown;

    function whenReady(run) {
      return new Promise((resolve) => {
        const go = () => { run(); resolve(true); };
        if (ctl.status === 'ready') go();
        else if (ctl.status === 'loading') pending = { run: go, resolve };
        else resolve(false);
      });
    }
    /** Tốc độ gần `want` nhất trong danh sách trình phát cho; luôn gửi (người học có thể đã đổi tốc độ ngay trên khung). */
    function setRate(want) {
      const r = nearestRate(want, ctl.rates);
      ctl.wanted = isRate(Number(want)) ? Number(want) : 1;
      command('setPlaybackRate', [r]);
      ctl.rate = r;
      return r;
    }
    /** Phát [from, stopAt) với tốc độ gần rate nhất; chờ onReady nếu trình phát đang tải. Promise<boolean> (lệnh đã gửi). */
    ctl.play = function play(from, stopAt, rate = 1) {
      if (destroyed || !shown() || !isNum(from) || !isNum(stopAt) || !(stopAt > from)) return Promise.resolve(false);
      reset();
      last = () => ctl.play(from, stopAt, rate);
      return whenReady(() => {
        disableCaptions();
        setRate(rate);
        const start = Math.max(0, from);
        seg = { from: start, stopAt, window: Math.min(1, Math.max(0.25, (stopAt - start) / 2)), confirmed: false };
        started = false;
        command('seekTo', [start, true]);
        command('playVideo');
        ctl.time = start;
        ctl.timeAt = env.now();
        ctl.playing = true;
        rested = false;
        if (ctl.state === 3) watchSlow();   // còn kẹt từ câu trước: trạng thái không đổi nên không có tin mới
        armStart();
        paint();
        emit('play');
      });
    };
    /** Phát liền từ `from` (null: từ chỗ đang dừng) tới khi halt(): màn Đánh dấu câu. Tốc độ 1×. */
    ctl.playAll = function playAll(from) {
      if (destroyed || !shown()) return Promise.resolve(false);
      reset();
      last = () => ctl.playAll(estimate());
      return whenReady(() => {
        disableCaptions();
        setRate(1);
        if (isNum(from)) { const t = Math.max(0, from); command('seekTo', [t, true]); ctl.time = t; ctl.timeAt = env.now(); }
        command('playVideo');
        ctl.playing = true;
        rested = false;
        if (ctl.state === 3) watchSlow();
        armStart();
        startTicker();
        paint();
        emit('play');
      });
    };
    /** Dừng (câu đang phát, lệnh đang chờ); gửi pauseVideo khi trình phát có thể đang phát. */
    ctl.halt = function halt() {
      const was = ctl.playing;
      reset();
      last = null;
      if (destroyed) return;
      if (was || ctl.state === 1 || ctl.state === 3) command('pauseVideo');
      if (was) { ctl.playing = false; paint(); emit('stop'); }
    };
    /** Tua tới t giây (giữ trạng thái phát, dừng). */
    ctl.seek = function seek(t) {
      if (destroyed || !isNum(Number(t))) return false;
      const v = Math.max(0, Number(t));
      if (seg) seg = null;   // tua tay khi đang phát một câu: thôi hẹn dừng theo câu
      stopTimer = clear(stopTimer);
      command('seekTo', [v, true]);
      ctl.time = v;
      ctl.timeAt = env.now();
      emitTime();
      return true;
    };
    ctl.currentTime = estimate;
    /** Khoảng của câu đang chép ({ from, stopAt, rate }; null: khung chạy tự do, như màn giới thiệu và Đánh dấu câu). */
    ctl.setRange = function setRange(x) {
      ctl.range = x && isNum(x.from) && isNum(x.stopAt) && x.stopAt > x.from ? { from: Math.max(0, x.from), stopAt: x.stopAt, rate: isRate(x.rate) ? x.rate : 1 } : null;
    };
    /** Tải lại trình phát (nút Thử lại, có mạng lại lúc đang kẹt). Lệnh phát chưa xong (kẹt, lỗi, chờ quá lâu) thì tải xong phát lại. */
    ctl.retry = function retry() {
      if (destroyed || !iframe) return false;
      const again = last;
      iframe.setAttribute('src', embedUrl(videoId, env.origin()));
      restart();
      if (again) again();
      return true;
    };
    ctl.on = function on(fn) { if (typeof fn === 'function') listeners.add(fn); return () => listeners.delete(fn); };
    /** Gỡ hết: listener message của window, hẹn giờ, iframe; dùng khi rời trang hoặc đổi bài. */
    ctl.destroy = function destroy() {
      if (destroyed) return;
      ctl.halt();
      destroyed = true;
      stopHandshake();
      stopTimer = clear(stopTimer);
      startTimer = clear(startTimer);
      stopTicker();
      if (pending) { const p = pending; pending = null; p.resolve(false); }
      win.removeEventListener('message', onMessage);
      win.removeEventListener('online', onOnline);
      if (iframe) iframe.removeEventListener('load', onLoad);
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
      wrap = frame = iframe = statusEl = null;
      listeners.clear();
      timeFns.clear();
      ctl.playing = false;
      ctl.status = 'idle';
      dropLot();
    };
    ctl.destroyed = () => destroyed;
    /** Giao diện giống phần tử <video> cho màn Đánh dấu câu: currentTime (đặt = tua), paused, duration, sự kiện timeupdate. */
    ctl.media = {
      tagName: 'IFRAME',
      get currentTime() { return estimate(); },
      set currentTime(v) { ctl.seek(v); },
      get paused() { return !ctl.playing; },
      get duration() { return ctl.duration || NaN; },
      addEventListener(type, fn) { if (type === 'timeupdate' && typeof fn === 'function') { timeFns.add(fn); if (ctl.playing) startTicker(); } },
      removeEventListener(type, fn) { if (type === 'timeupdate') timeFns.delete(fn); },
    };
    return ctl;
  }

  TA.dictationYoutube = {
    ORIGIN, READY_TIMEOUT, LISTEN_EVERY, START_TIMEOUT, SLOW_TIMEOUT, CONSENT_TEXT, ERRORS,
    env, create, canEmbed, gate, setConsent, embedUrl, watchUrl, nearestRate, errorText, moveInto,
  };
})(window.TA);
