/**
 * Báo thức học (docs/ADR-009-bao-thuc.md): mục Cài đặt "Báo thức học" (#/settings#bao-thuc), tin trạng thái gửi cho máy chủ
 * (/api/alarm/today: đang bận, đang học, học đủ) và hai dòng nhắc ở trang Hôm nay.
 *
 *   TA.alarm.section()              → HTML mục Cài đặt (settings.js gọi khi vẽ trang)
 *   TA.alarm.mount(root, ctx)       → gắn sự kiện, đọc cấu hình từ máy chủ (settings.js gọi trong mount)
 *   TA.alarm.h                      → hàm thuần để kiểm thử (whenText, logText, suggestTime, pairTune, …)
 *
 * Đổi là lưu ngay, gom các lần đổi trong 0,8 giây (không dùng saveForm). Lịch Windows là của từng máy nên cấu hình nằm ở
 * du-lieu/.alarm.json do máy chủ giữ, không vào state.settings. Mở bằng file:// hoặc không phải Windows thì mục chỉ có một câu.
 * Trang chỉ gửi tin cho máy chủ khi báo thức đang bật: không bật thì không có gì rời trang.
 */
(function (TA) {
  'use strict';

  const { html, attr, raw } = TA.h;
  const U = TA.util;

  const SAVE_MS = 800;
  const BUSY_REPEAT_MS = 60_000;
  const ACTIVE_GAP_MS = 20_000;
  const ROOM_BUSY_MS = 10 * 60_000;
  const TICK_MS = 5000;
  const PREVIEW_MAX_MS = 45_000;
  const DAYS = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
  const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const MOTIONS = [['theo-nhip', 'Theo nhạc'], ['full', 'Đầy đủ'], ['subtle', 'Nhẹ'], ['off', 'Đứng yên']];
  const SNOOZES = [5, 10, 15];
  const NO_TUNE = 'khong';
  const DEFAULT_TIME = '20:00';

  // Dự phòng khi js/domain/linh-vat.js chưa nạp: mã, tên, loài, nhạc cặp. Danh sách thật là TA.linhVat.CON, TA.linhVat.NHAC.
  const FALLBACK_CON = [
    ['ket', 'Két', 'vịt mòng két', 'lonton'], ['mun', 'Mun', 'mèo mun', 'phodem'], ['corgi', 'Bơ', 'chó corgi', 'dieuhanh'], ['tho', 'Bông', 'thỏ', 'vuon'],
    ['canhcut', 'Tuyết', 'cánh cụt', 'chuongtuyet'], ['capy', 'Bưởi', 'capybara', 'suoiquyt'], ['ech', 'Cốm', 'ếch', 'daomua'], ['gautruc', 'Măng', 'gấu trúc', 'rungtre'],
  ].map(([ma, ten, loai, nhac]) => ({ ma, ten, loai, nhac }));
  const FALLBACK_NHAC = [
    ['lonton', 'Lon ton', 14.545, 132, 1], ['phodem', 'Phố đêm', 15.238, 126, 1], ['dieuhanh', 'Diễu hành', 15.484, 124, 1], ['vuon', 'Vườn cà rốt', 12.973, 148, 1],
    ['chuongtuyet', 'Chuông tuyết', 17.778, 162, 1.5], ['suoiquyt', 'Suối quýt', 20.87, 92, 1], ['daomua', 'Đảo mưa', 16.271, 118, 1], ['rungtre', 'Rừng tre', 17.778, 108, 1],
  ].map(([ma, ten, giay, bpm, nhun]) => ({ ma, ten, giay, bpm, nhun }));
  const cons = () => (TA.linhVat && Array.isArray(TA.linhVat.CON) && TA.linhVat.CON.length ? TA.linhVat.CON : FALLBACK_CON);
  const tunes = () => (TA.linhVat && Array.isArray(TA.linhVat.NHAC) && TA.linhVat.NHAC.length ? TA.linhVat.NHAC : FALLBACK_NHAC);
  const conOf = (ma) => cons().find((c) => c.ma === ma) || cons()[0];
  const tuneOf = (ma) => tunes().find((n) => n.ma === ma) || null;

  // ---------- Hàm thuần ----------
  const pad = (n) => String(n).padStart(2, '0');
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const dm = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;

  /** "tối nay lúc 20:00", "mai lúc 20:00", "T2 28/12 lúc 20:00" (theo giờ máy). */
  function whenText(iso, now = Date.now()) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const n = new Date(now);
    const tomorrow = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    if (ymd(d) === ymd(n)) return `${d.getHours() >= 17 ? 'tối nay' : 'hôm nay'} lúc ${hm(d)}`;
    if (ymd(d) === ymd(tomorrow)) return `mai lúc ${hm(d)}`;
    return `${DOW[d.getDay()]} ${dm(d)} lúc ${hm(d)}`;
  }

  const RESULT_TEXT = {
    hoc: 'Bạn bấm Học ngay',
    thoi: 'Bạn chọn Hôm nay thôi',
    'khong-bam': 'Linh vật hiện nhưng chưa ai bấm',
    'het-bao-lai': 'Báo lại hết lượt, để mai',
    'im-dang-ban': 'Không reo: bạn đang thi, ghi âm hoặc nghe băng',
    'im-dang-hoc': 'Không reo: bạn đang học',
    'im-hoc-du': 'Không reo: hôm nay bạn học đủ rồi',
    'im-bo-qua': 'Không reo: bạn chọn bỏ qua hôm nay',
    'qua-muon': 'Không reo: máy bật lại quá muộn',
    loi: 'Báo thức không hiện được',
    'mo-cai-dat': 'Bạn mở Cài đặt báo thức',
    'bi-tat': 'Không reo: báo thức bị tắt trong lúc chờ',
    nhuong: 'Nhường chỗ cho lượt báo thức khác',
    'dong-cua-so': 'Bạn đóng báo thức bằng cách khác',
    'bo-qua-dang-reo': 'Không reo: lượt trước còn đang reo',
  };
  /** Một dòng "Gần đây": { when: '25/12 20:00', text }. Ghi chép lạ thì nói trung thực là không rõ, không đoán nguyên nhân. */
  function logText(row) {
    const d = new Date((row && (row.due || row.at)) || '');
    const when = Number.isNaN(d.getTime()) ? '' : `${dm(d)} ${hm(d)}`;
    const base = RESULT_TEXT[row && row.result] || 'Có ghi chép nhưng không rõ kết quả';
    return { when, text: row && row.kind === 'thu' ? `Thử: ${base[0].toLowerCase()}${base.slice(1)}` : base };
  }

  /** Giờ gợi ý từ lời hẹn ("Sau bữa tối lúc 20:00", "lúc 7h30"); '' khi không có dạng giờ. */
  function suggestTime(cue) {
    const m = /(?:^|[^\d])([01]?\d|2[0-3])\s*(?::|h|giờ)\s*([0-5]\d)?(?!\d)/i.exec(String(cue || ''));
    return m ? `${pad(Number(m[1]))}:${m[2] || '00'}` : '';
  }

  /** Bản nhạc cặp với con vật; '' khi không có. */
  const pairTune = (ma) => (cons().find((c) => c.ma === ma) || {}).nhac || '';

  /** Giây một phách để đặt --b của hình (60 / bpm × số phách mỗi nhịp nhún). */
  function beatSeconds(tuneMa) {
    const n = tuneOf(tuneMa);
    return n && n.bpm ? Number(((60 / n.bpm) * (n.nhun || 1)).toFixed(3)) : 0.46;
  }

  /** Hệ số khuếch đại theo dB, cùng công thức tools/lib/alarm.mjs (gainOf). */
  const gainOf = (v) => 10 ** (((Math.max(0, Math.min(100, Number(v) || 55))) - 100) * 0.36 / 20);

  /**
   * Phòng thi có đang "bận" không: Thi thật chưa nộp (isExamLocked) thì bận tới khi nộp; phòng luyện Nói, Viết chỉ bận tối đa
   * 10 phút kể từ lúc vào (ngồi quên ở đó cả buổi tối thì báo thức vẫn reo).
   */
  function roomBusy(pageId, roomSince, now, locked) {
    if (pageId === 'sw-speaking-practice' || pageId === 'sw-writing-practice') return !!roomSince && now - roomSince < ROOM_BUSY_MS;
    return !!locked;
  }

  // ---------- Trạng thái ----------
  const isServer = () => !!(TA.storage && TA.storage.mode === 'server') && typeof fetch === 'function';
  const S = {
    info: null, patch: {}, timer: 0, inflight: null, again: false, taskBusy: false, netError: '',
    el: null, ctx: null, loading: null, testing: false, testNote: '', ask: false, heard: '', askTimer: 0,
    audio: null, audioTimer: 0, playing: false, armed: false,
  };
  const subs = new Set();
  const notify = () => subs.forEach((fn) => { try { fn(S.info); } catch (e) { console.error(e); } });

  async function call(path, body, { keepalive = false } = {}) {
    const init = { credentials: 'same-origin', keepalive };
    if (body !== undefined) Object.assign(init, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify(body) });
    const r = await fetch(path, init);
    let j = null;
    try { j = await r.json(); } catch { /* không phải JSON */ }
    if (!r.ok || !j || j.ok === false) throw Object.assign(new Error((j && j.error) || `Máy chủ trả lỗi ${r.status}`), { status: r.status });
    return j;
  }

  function setInfo(j) {
    S.info = j;
    Reporter.sync();
    notify();
  }
  function load({ check = false } = {}) {
    if (S.loading) return S.loading;
    S.loading = call(`/api/alarm${check ? '?check=1' : ''}`)
      .then((j) => { S.netError = ''; setInfo(j); return j; })
      .catch((e) => { S.netError = e.message; return null; })
      .finally(() => { S.loading = null; });
    return S.loading;
  }

  /** Cấu hình hiệu lực: bản của máy chủ, chồng phần người học vừa đổi mà chưa gửi. */
  function eff() {
    const base = (S.info && S.info.config) || {};
    return { ...base, ...S.patch };
  }

  const TASK_KEYS = ['on', 'times', 'days'];
  function queue(patch, { now = false } = {}) {
    Object.assign(S.patch, patch);
    if (S.timer) clearTimeout(S.timer);
    S.timer = 0;
    if (TASK_KEYS.some((k) => k in patch)) S.taskBusy = true;
    if (now) flush(); else S.timer = setTimeout(flush, SAVE_MS);
    paintStatus();
  }
  async function flush() {
    if (S.timer) { clearTimeout(S.timer); S.timer = 0; }
    if (S.inflight) { S.again = true; return; }
    if (!Object.keys(S.patch).length) { S.taskBusy = false; return; }
    const sent = S.patch;
    S.patch = {};
    S.again = false;
    S.inflight = call('/api/alarm', sent);
    try {
      const j = await S.inflight;
      S.netError = '';
      const keep = { ...S.patch };
      setInfo(j);
      S.patch = keep;
    } catch (e) {
      S.netError = e.message;
      S.patch = { ...sent, ...S.patch };
      S.taskBusy = false;
    } finally {
      S.inflight = null;
    }
    if (S.again || Object.keys(S.patch).length) { S.again = false; if (!S.timer) S.timer = setTimeout(flush, 50); } else S.taskBusy = false;
    if (S.el && S.el.isConnected) { syncControls(); paintStatus(); paintRecent(); }
  }

  // ---------- Vẽ ----------
  const reducedMotion = () => !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) || (TA.motion && TA.motion.level && TA.motion.level() === 'off');

  function artBadge(c) {
    return html`<span class="bt-pet__badge" aria-hidden="true">${(c.ten || '?')[0]}</span>`;
  }

  function petsHtml(cfg) {
    const still = cfg.motion === 'off' || reducedMotion();
    return html`<div class="bt-pets" role="radiogroup" aria-label="Ai gọi bạn" data-al-pets${attr('data-still', still)} style="--b:${beatSeconds(cfg.tune === NO_TUNE ? pairTune(cfg.mascot) : cfg.tune)}s">
      ${cons().map((c) => {
    const on = c.ma === cfg.mascot;
    return html`<button type="button" class="bt-pet" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" data-al-mascot="${c.ma}">
          <span class="bt-pet__art" data-al-art="${c.ma}">${artBadge(c)}</span>
          <span class="bt-pet__name">${c.ten}</span><span class="bt-pet__sub">${c.loai}</span>
        </button>`;
  })}
    </div>`;
  }

  const SAMPLE_LINE = 'Vài phút thôi cũng được, mình ôn nhé?';
  /** Xem trước đúng hình dáng khi reo: không khung cửa sổ, linh vật ở góc phải dưới màn hình, bóng lời bên trên. */
  // Khung đầu của tấm hình thật mà cửa sổ báo thức dùng (assets/bao-thuc/khung, dáng "ring"): xem trước giống hệt lúc reo
  // (url() trong biến CSS tính theo tệp .css, không theo trang: dùng địa chỉ đầy đủ)
  const stageSheet = (ma) => {
    const rel = `assets/bao-thuc/khung/${ma}-ring.png`;
    try { return new URL(rel, document.baseURI).href; } catch { return `/${rel}`; }
  };
  function stageHtml(cfg) {
    const c = conOf(cfg.mascot);
    return html`<figure class="al-stage-wrap">
      <div class="al-stage" data-al-stage aria-hidden="true">
        <div class="al-stage__pet">
          <div class="al-stage__bubble"><span data-al-stage-line>${(cfg.lines || [])[0] || SAMPLE_LINE}</span><span class="al-stage__go">Học ngay</span></div>
          <span class="al-stage__art" data-al-stage-art="${c.ma}" style="--khung: url('${stageSheet(c.ma)}')"></span>
        </div>
      </div>
      <figcaption class="field__hint">Xem trước: tới giờ, linh vật hiện ở góc phải dưới màn hình, kèm bóng lời và nhạc.</figcaption>
    </figure>`;
  }
  function paintStage(cfg) {
    const el = S.el;
    const art = el && el.querySelector('[data-al-stage-art]');
    if (!art) return;
    if (art.dataset.alStageArt !== cfg.mascot) {
      art.dataset.alStageArt = cfg.mascot;
      art.style.setProperty('--khung', `url('${stageSheet(cfg.mascot)}')`);
    }
    const line = el.querySelector('[data-al-stage-line]');
    if (line) line.textContent = (cfg.lines || [])[0] || SAMPLE_LINE;
  }

  function controlsHtml(cfg, info) {
    const field = TA.forms.field;
    const time = (cfg.times && cfg.times[0]) || DEFAULT_TIME;
    const lines = (cfg.lines || []).join('\n');
    const tuneOptions = [...tunes().map((n) => [n.ma, n.ten]), [NO_TUNE, 'Không nhạc']];
    const noTune = cfg.tune === NO_TUNE;
    const still = reducedMotion();
    return html`
      <div class="form-grid">
        ${field('Giờ', html`<input class="input" type="time" step="60" value="${time}" data-al-time required>`, { hint: 'Mỗi ngày một lần, theo giờ máy.' })}
        <div class="field"><span class="field__label" id="al-days-label">Ngày</span>
          <div class="toggle-set" role="group" aria-labelledby="al-days-label">
            ${DAYS.map(([n, label]) => html`<button type="button" class="toggle" data-al-day="${n}" aria-pressed="${(cfg.days || []).includes(n)}">${label}</button>`)}
          </div>
        </div>
      </div>
      <div class="field"><span class="field__label" id="al-pet-label">Ai gọi bạn</span>${petsHtml(cfg)}</div>
      ${stageHtml(cfg)}
      <div class="field"><span class="field__label" id="al-motion-label">Hình</span>
        <div class="segmented" role="group" aria-labelledby="al-motion-label">
          ${MOTIONS.map(([v, l]) => html`<button type="button" data-al-motion="${v}" aria-pressed="${cfg.motion === v}">${l}</button>`)}
        </div>
        ${still ? html`<span class="field__hint">Máy đang tắt hiệu ứng nên hình đứng yên, dù chọn kiểu nào.</span>` : ''}
      </div>
      <div class="form-grid">
        <div class="field"><label class="field__label" for="al-tune">Nhạc</label>
          <div class="row-wrap al-tune-row">
            <select class="input" id="al-tune" data-al-tune>${tuneOptions.map(([v, l]) => html`<option value="${v}"${attr('selected', cfg.tune === v)}>${l}</option>`)}</select>
            <button type="button" class="btn btn--sm" data-al-preview${attr('disabled', noTune)}>${TA.icon(S.playing ? 'x' : 'volume')}<span data-al-preview-text>${S.playing ? 'Dừng' : 'Nghe thử'}</span></button>
          </div>
          <span class="field__hint" data-al-tune-hint></span>
        </div>
        <div class="field"><label class="field__label" for="al-volume">Âm lượng <span class="num" data-al-volume-text>${cfg.volume}</span></label>
          <input type="range" id="al-volume" min="10" max="100" step="1" value="${cfg.volume}" data-al-volume${attr('disabled', noTune)} aria-valuetext="${cfg.volume} trên 100">
          <span class="field__hint">Nhịp không tự tăng âm lượng máy.</span>
        </div>
        ${field('Báo lại sau', html`<select class="input" data-al-snooze>${SNOOZES.map((m) => html`<option value="${m}"${attr('selected', cfg.snoozeMin === m)}>${m} phút</option>`)}</select>`, { hint: 'Tối đa 3 lần mỗi lượt.' })}
      </div>
      <div class="field"><label class="field__label" for="al-lines">Câu nhắc</label>
        <textarea class="input" id="al-lines" rows="5" data-al-lines placeholder="Mỗi dòng một câu, tối đa 5 câu.&#10;Bỏ trống thì dùng câu có sẵn, mỗi ngày một câu.">${lines}</textarea>
        <span class="field__hint" data-al-lines-hint></span>
      </div>
      <div class="stack-sm">
        <label class="check"><input type="checkbox" data-al-opt="skipWhenDone"${attr('checked', cfg.skipWhenDone !== false)}> Hôm nay học đủ rồi thì không reo</label>
        <label class="check"><input type="checkbox" data-al-opt="ringFullscreen"${attr('checked', cfg.ringFullscreen === true)}> Vẫn reo khi đang toàn màn hình hoặc trình chiếu</label>
      </div>
      <div class="row-wrap">
        <button type="button" class="btn btn--primary" data-al-test>${TA.icon('play')}Reo thử ngay</button>
        <button type="button" class="btn" data-al-skip></button>
      </div>
      <div class="al-test" data-al-test-note role="status" aria-live="polite"></div>
      <div class="al-recent" data-al-recent></div>`;
  }

  function sectionInner(info) {
    const title = html`<h2>Báo thức học</h2>`;
    const lone = (text) => html`<div>${title}</div><p class="muted">${text}</p>`;
    if (!isServer()) return lone('Chỉ có khi mở bằng biểu tượng Nhịp TOEIC.');
    if (!info) return lone(S.netError ? `Chưa đọc được báo thức: ${S.netError}` : 'Đang đọc báo thức…');
    if (!info.supported) return lone(info.reason || 'Báo thức hiện chỉ có trên Windows.');
    const cfg = eff();
    return html`<div>${title}<p class="muted">Tới giờ, linh vật hiện ở góc phải dưới màn hình, có bóng lời và nhạc, kể cả khi bạn đã đóng Nhịp. Máy tắt hay đang ngủ thì không reo đúng giờ. Mở máy lại trong khoảng 75 phút, linh vật vẫn hiện, không kèm nhạc.</p></div>
      <div class="stack al-body">
        <div class="al-head">
          <button type="button" class="al-switch" role="switch" aria-checked="${cfg.on === true}" data-al-switch><span class="al-switch__knob" aria-hidden="true"></span><span class="al-switch__text">Bật báo thức</span></button>
        </div>
        <div class="al-status" data-al-status role="status" aria-live="polite"></div>
        ${controlsHtml(cfg, info)}
      </div>`;
  }

  /** Vẽ HTML của mục vào thẻ <section data-alarm>. */
  function paintAll() {
    const el = S.el;
    if (!el || !el.isConnected) return;
    el.innerHTML = String(sectionInner(S.info));
    if (S.info && S.info.supported && isServer()) {
      syncControls();
      paintStatus();
      paintRecent();
      paintTest();
      ensureArt();
    }
  }

  function syncControls() {
    const el = S.el;
    if (!el || !el.isConnected) return;
    const cfg = eff();
    const sw = el.querySelector('[data-al-switch]');
    if (sw) sw.setAttribute('aria-checked', String(cfg.on === true));
    const skip = el.querySelector('[data-al-skip]');
    if (skip) {
      const skipped = cfg.skipDay === U.todayISO();
      skip.textContent = skipped ? 'Hôm nay vẫn reo' : 'Bỏ qua hôm nay';
      skip.disabled = cfg.on !== true;
      skip.title = cfg.on === true ? (skipped ? 'Bỏ lời bỏ qua, hôm nay vẫn reo' : 'Hôm nay không reo, mai tự bật lại') : 'Bật báo thức trước';
    }
    const hint = el.querySelector('[data-al-lines-hint]');
    const ta = el.querySelector('[data-al-lines]');
    if (hint && ta) {
      const n = ta.value.split('\n').map((x) => x.trim()).filter(Boolean).length;
      hint.textContent = n > 5 ? 'Chỉ lấy 5 câu đầu.' : n ? `${n}/5 câu. Mỗi câu tối đa 120 ký tự.` : 'Chưa có câu nào: dùng câu có sẵn.';
    }
    paintStage(cfg);
    const th = el.querySelector('[data-al-tune-hint]');
    if (th) {
      const paired = pairTune(cfg.mascot);
      th.textContent = cfg.tune !== paired && cfg.tune !== NO_TUNE && paired ? `Nhạc cặp với ${conOf(cfg.mascot).ten}: ${(tuneOf(paired) || {}).ten || paired}.` : '';
    }
  }

  const nextText = (info) => (info && info.next ? whenText(info.next) : '');

  /** Dòng trạng thái: đủ các trường hợp, không bao giờ báo "Đã đặt" khi Windows chưa nhận lịch. */
  function statusModel(info, cfg) {
    const t = cfg.task || {};
    if (S.taskBusy) return { tone: 'info', text: cfg.on === false ? 'Đang gỡ lịch khỏi Windows…' : 'Đang đặt lịch với Windows…' };
    if (S.netError) return { tone: 'warn', text: `Chưa lưu được: ${S.netError}`, act: ['Thử lại', 'save'] };
    if (t.state === 'error' && cfg.on === false && t.name) return { tone: 'warn', text: String(t.error || 'Chưa gỡ được lịch trong Windows.') };
    if (t.state === 'error') {
      const err = String(t.error || 'không rõ nguyên nhân').replace(/[.。\s]+$/, '');
      return { tone: 'warn', text: `Chưa đặt được nên báo thức sẽ không reo. ${/^Windows/.test(err) ? '' : 'Windows báo: '}${err}.`, act: ['Thử lại', 'redo'] };
    }
    if (t.state === 'disabled') return { tone: 'warn', text: 'Báo thức đang bị tắt trong Windows.', act: ['Bật lại', 'redo'] };
    if (t.state === 'copy') return { tone: 'warn', text: `Đây là bản sao của Nhịp. Báo thức vẫn thuộc bản ở ${t.root || 'thư mục khác'}.`, act: ['Chuyển về bản này', 'redo'] };
    if (t.state === 'other-machine') return { tone: 'warn', text: 'Báo thức này được đặt trên máy khác. Bật báo thức trên máy này?', act: ['Bật trên máy này', 'adopt'] };
    if (cfg.on === true && t.state === 'ok') {
      const nx = nextText(info);
      const skipped = cfg.skipDay === U.todayISO();
      return { tone: 'ok', text: `Đã đặt với Windows.${skipped ? ' Hôm nay được bỏ qua.' : ''}${nx ? ` Lần reo tới: ${nx}.` : ''}` };
    }
    if (cfg.on === true) return { tone: 'info', text: 'Đang chờ Windows nhận lịch…' };
    return { tone: 'muted', text: 'Báo thức đang tắt.' };
  }

  function paintStatus() {
    const el = S.el;
    if (!el || !el.isConnected) return;
    const box = el.querySelector('[data-al-status]');
    if (!box || !S.info || !S.info.supported) return;
    const m = statusModel(S.info, eff());
    box.className = `al-status al-status--${m.tone}`;
    box.innerHTML = String(html`<span>${m.text}</span>${m.act ? html` <button type="button" class="btn btn--sm" data-al-act="${m.act[1]}">${m.act[0]}</button>` : ''}`);
  }

  function paintRecent() {
    const el = S.el;
    const box = el && el.querySelector('[data-al-recent]');
    if (!box || !S.info) return;
    const rows = (S.info.recent || []).map((r) => logText(r));
    const missed = S.info.missed ? new Date(S.info.missed) : null;
    const lines = [];
    if (missed && !Number.isNaN(missed.getTime())) lines.push({ when: `${dm(missed)} ${hm(missed)}`, text: 'Không có ghi chép: có thể máy tắt, đang ngủ, hoặc báo thức không chạy được', soft: true });
    lines.push(...rows);
    if (!lines.length) { box.innerHTML = ''; return; }
    box.innerHTML = String(html`<h3 class="al-recent__title">Gần đây</h3><ul class="al-recent__list">${lines.map((l) => html`<li><span class="num al-recent__when">${l.when}</span><span class="${l.soft ? 'muted' : ''}">${l.text}</span></li>`)}</ul>`);
  }

  function paintTest() {
    const el = S.el;
    const box = el && el.querySelector('[data-al-test-note]');
    if (!box) return;
    const btn = el.querySelector('[data-al-test]');
    if (btn) btn.disabled = S.testing;
    let body = '';
    if (S.testNote) body += String(html`<p>${S.testNote}</p>`);
    if (S.ask && !S.heard) {
      body += String(html`<div class="row-wrap"><strong>Bạn có nghe nhạc không?</strong>
        <button type="button" class="btn btn--sm" data-al-heard="yes">Có</button><button type="button" class="btn btn--sm" data-al-heard="no">Không nghe</button></div>`);
    }
    if (S.heard === 'yes') body += String(html`<p>Tốt, vậy là xong.</p>`);
    if (S.heard === 'no') body += String(html`<p>Thử kiểm tra loa hoặc tai nghe, nút tắt tiếng của Windows và âm lượng máy. Nút Nghe thử ở trên cho biết trình duyệt có ra tiếng không. Hoặc chọn Không nhạc: cửa sổ vẫn hiện.</p>`);
    box.innerHTML = body;
  }

  // ---------- Hình linh vật (nạp theo nhu cầu, chỉ khi mục hiện ra) ----------
  const artLoaded = new Set();
  function ensureArt() {
    const el = S.el;
    if (!el || !el.isConnected) return;
    const fill = () => {
      el.querySelectorAll('[data-al-art]').forEach((slot) => {
        const svg = TA.hinhLinhVat && TA.hinhLinhVat[slot.dataset.alArt];
        if (svg && !slot.dataset.filled) { slot.innerHTML = String(raw(svg)); slot.dataset.filled = '1'; }
      });
    };
    fill();
    if (typeof document === 'undefined') return;
    for (const c of cons()) {
      if (artLoaded.has(c.ma)) continue;
      artLoaded.add(c.ma);
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = `assets/linh-vat/hinh/${c.ma}.css`;
      document.head.appendChild(css);
      const js = document.createElement('script');
      js.src = `assets/linh-vat/hinh/${c.ma}.js`;
      js.async = true;
      js.onload = () => { if (S.el && S.el.isConnected) fill(); };
      js.onerror = () => { artLoaded.delete(c.ma); };
      document.head.appendChild(js);
    }
  }

  // ---------- Nghe thử ----------
  function stopPreview() {
    if (S.audioTimer) { clearTimeout(S.audioTimer); S.audioTimer = 0; }
    if (S.audio) { try { S.audio.pause(); } catch { /* bỏ */ } S.audio = null; }
    if (S.playing) {
      S.playing = false;
      const b = S.el && S.el.querySelector('[data-al-preview]');
      if (b) { const t = b.querySelector('[data-al-preview-text]'); if (t) t.textContent = 'Nghe thử'; }
    }
  }
  function startPreview() {
    const cfg = eff();
    const tune = tuneOf(cfg.tune);
    if (!tune || typeof Audio !== 'function') return;
    stopPreview();
    const a = new Audio(new URL(`assets/linh-vat/nhac/${tune.ma}.mp3`, document.baseURI).href);
    a.preload = 'auto';
    a.dataset.alarmPreview = '1';
    a.volume = Math.min(1, gainOf(cfg.volume));
    a.addEventListener('timeupdate', () => { if (tune.giay && a.currentTime >= tune.giay - 0.03) a.currentTime = 0; });
    a.addEventListener('ended', () => { a.currentTime = 0; a.play().catch(() => {}); });
    S.audio = a;
    S.playing = true;
    const b = S.el && S.el.querySelector('[data-al-preview]');
    if (b) { const t = b.querySelector('[data-al-preview-text]'); if (t) t.textContent = 'Dừng'; }
    const p = a.play();
    if (p && p.catch) p.catch(() => { stopPreview(); TA.ui.toast('Chưa phát được nhạc. Kiểm tra loa hoặc tai nghe, rồi thử lại.', { type: 'info', timeout: 5000 }); });
    S.audioTimer = setTimeout(stopPreview, PREVIEW_MAX_MS);
  }

  // ---------- Mục Cài đặt ----------
  function mount(root, ctx) {
    const el = root.querySelector('[data-alarm]');
    if (!el) return;
    S.el = el;
    S.ctx = ctx;
    ctx.cleanup(() => {
      stopPreview();
      if (S.askTimer) { clearTimeout(S.askTimer); S.askTimer = 0; }
      if (Object.keys(S.patch).length) flush();
      if (S.el === el) S.el = null;
    });
    if (!isServer()) { paintAll(); return; }
    paintAll();
    load({ check: true }).then(() => { if (el.isConnected && S.el === el) paintAll(); });

    const cfgNow = () => eff();
    const patchTimeDefault = (cfg) => {
      // Chưa từng đặt giờ: lấy giờ từ lời hẹn ("Sau bữa tối lúc 20:00") nếu có
      const pristine = !cfg.changedAt && (cfg.times || []).join() === DEFAULT_TIME;
      const cue = suggestTime((TA.store.get().settings.habit || {}).cue);
      return pristine && cue && cue !== DEFAULT_TIME ? { times: [cue] } : {};
    };

    ctx.on('click', '[data-al-switch]', () => {
      const cfg = cfgNow();
      const on = !(cfg.on === true);
      const first = on ? patchTimeDefault(cfg) : {};
      queue({ on, ...first }, { now: true });
      if (!on) stopPreview();
      syncControls();
      // queue(now) đã gửi và làm trống S.patch: lấy giờ từ phần vừa tính, không đọc lại S.patch
      const t = el.querySelector('[data-al-time]');
      if (t && first.times) t.value = first.times[0];
    });
    ctx.on('click', '[data-al-act]', (e, b) => {
      const k = b.dataset.alAct;
      S.netError = '';
      if (k === 'save') { flush(); return; }
      queue({ on: true, redo: true }, { now: true });
    });
    const onTime = (e, input) => {
      const v = String(input.value || '');
      if (/^\d{2}:\d{2}$/.test(v)) queue({ times: [v] });
    };
    ctx.on('input', '[data-al-time]', onTime);
    ctx.on('change', '[data-al-time]', onTime);
    ctx.on('click', '[data-al-day]', (e, b) => {
      const n = Number(b.dataset.alDay);
      const cur = new Set(cfgNow().days || []);
      if (cur.has(n)) {
        if (cur.size <= 1) { TA.ui.toast('Cần ít nhất một ngày trong tuần.', { type: 'info' }); return; }
        cur.delete(n);
      } else cur.add(n);
      b.setAttribute('aria-pressed', String(cur.has(n)));
      queue({ days: [...cur].sort((a, c) => a - c) });
    });
    const pickMascot = (ma) => {
      const cfg = cfgNow();
      if (ma === cfg.mascot) return;
      // Nhạc cặp với con: chỉ tự đổi khi người học chưa tự chọn nhạc (đang là nhạc cặp của con cũ, mặc định ban đầu)
      const follow = cfg.tune === pairTune(cfg.mascot);
      const patch = { mascot: ma };
      if (follow && pairTune(ma)) patch.tune = pairTune(ma);
      queue(patch);
      el.querySelectorAll('[data-al-mascot]').forEach((x) => { const on = x.dataset.alMascot === ma; x.setAttribute('aria-checked', String(on)); x.tabIndex = on ? 0 : -1; });
      const tuneSel = el.querySelector('[data-al-tune]');
      if (tuneSel && patch.tune) tuneSel.value = patch.tune;
      const pets = el.querySelector('[data-al-pets]');
      if (pets) pets.style.setProperty('--b', `${beatSeconds(eff().tune === NO_TUNE ? pairTune(eff().mascot) : eff().tune)}s`);
      syncControls();
      if (S.playing) startPreview();
    };
    ctx.on('click', '[data-al-mascot]', (e, b) => pickMascot(b.dataset.alMascot));
    ctx.on('keydown', '[data-al-mascot]', (e, b) => {
      const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
      if (!(e.key in keys)) return;
      e.preventDefault();
      const list = [...el.querySelectorAll('[data-al-mascot]')];
      const next = list[(list.indexOf(b) + keys[e.key] + list.length) % list.length];
      pickMascot(next.dataset.alMascot);
      next.focus();
    });
    ctx.on('click', '[data-al-motion]', (e, b) => {
      queue({ motion: b.dataset.alMotion });
      el.querySelectorAll('[data-al-motion]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const pets = el.querySelector('[data-al-pets]');
      if (pets) { if (b.dataset.alMotion === 'off' || reducedMotion()) pets.setAttribute('data-still', ''); else pets.removeAttribute('data-still'); }
    });
    ctx.on('change', '[data-al-tune]', (e, sel) => {
      queue({ tune: sel.value });
      const none = sel.value === NO_TUNE;
      const prev = el.querySelector('[data-al-preview]');
      const vol = el.querySelector('[data-al-volume]');
      if (prev) prev.disabled = none;
      if (vol) vol.disabled = none;
      if (none) stopPreview(); else if (S.playing) startPreview();
      const pets = el.querySelector('[data-al-pets]');
      if (pets) pets.style.setProperty('--b', `${beatSeconds(none ? pairTune(eff().mascot) : sel.value)}s`);
      syncControls();
    });
    ctx.on('click', '[data-al-preview]', () => { if (S.playing) stopPreview(); else startPreview(); });
    ctx.on('input', '[data-al-volume]', (e, r) => {
      const v = Math.max(10, Math.min(100, Number(r.value) || 55));
      const t = el.querySelector('[data-al-volume-text]');
      if (t) t.textContent = String(v);
      r.setAttribute('aria-valuetext', `${v} trên 100`);
      if (S.audio) S.audio.volume = Math.min(1, gainOf(v));
      queue({ volume: v });
    });
    ctx.on('change', '[data-al-snooze]', (e, s) => queue({ snoozeMin: Number(s.value) }));
    ctx.on('input', '[data-al-lines]', (e, ta) => {
      queue({ lines: ta.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 5) });
      syncControls();
    });
    ctx.on('change', '[data-al-opt]', (e, c) => queue({ [c.dataset.alOpt]: c.checked }));
    ctx.on('click', '[data-al-skip]', async (e, b) => {
      const skipped = eff().skipDay === U.todayISO();
      b.disabled = true;
      try {
        await flush();
        const j = await call('/api/alarm/skip', { day: skipped ? null : U.todayISO() });
        setInfo(j);
        S.patch = {};
      } catch (err) { TA.ui.toast(`Chưa đổi được: ${err.message}`, { type: 'error' }); }
      syncControls(); paintStatus();
    });
    ctx.on('click', '[data-al-test]', async () => {
      if (S.testing) return;
      S.testing = true; S.testNote = ''; S.ask = false; S.heard = '';
      paintTest();
      try {
        await flush();
        await call('/api/alarm/test', {});
        S.testNote = 'Đã gọi báo thức thử. Linh vật hiện sau vài giây.';
        if (S.askTimer) clearTimeout(S.askTimer);
        S.askTimer = setTimeout(() => { S.askTimer = 0; if (eff().tune !== NO_TUNE) { S.ask = true; paintTest(); } }, 8000);
      } catch (err) {
        S.testNote = err.status === 429 ? err.message : `Chưa reo thử được: ${err.message}`;
      }
      setTimeout(() => { S.testing = false; paintTest(); }, 4000);
      paintTest();
      load().then(() => { paintRecent(); });
    });
    ctx.on('click', '[data-al-heard]', (e, b) => { S.heard = b.dataset.alHeard; paintTest(); });
  }

  function section() {
    return html`<section class="settings-section" id="bao-thuc" data-alarm>${sectionInner(S.info)}</section>`;
  }

  // ---------- Tin gửi cho máy chủ: đang bận, đang học, học đủ ----------
  const Reporter = (() => {
    const R = { on: false, started: false, pageId: '', path: '', roomSince: 0, busy: false, busySentAt: 0, lastActiveSent: 0, doneDay: '', media: new Set(), streams: new Set(), timer: 0, wrapped: false, halted: false, dead: false };

    const theme = () => {
      const t = document.documentElement.getAttribute('data-theme');
      if (t === 'dark' || t === 'light') return t;
      return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    };
    const motion = () => { const l = TA.motion && TA.motion.level ? TA.motion.level() : 'full'; return l === 'off' || l === 'subtle' ? l : 'full'; };
    const base = () => ({ day: U.todayISO(), theme: theme(), motion: motion() });
    const send = (extra, keepalive = false) => {
      if (!R.on || R.halted || R.dead) return;   // đang thoát hay đã thoát: không gửi gì nữa (tin cũ làm báo thức của phiên mới bị im oan)
      call('/api/alarm/today', { ...base(), ...extra }, { keepalive }).catch(() => { /* máy chủ tắt: bỏ qua */ });
    };

    // ----- Nhận biết đang phát băng/video và đang ghi âm -----
    const playingNow = () => {
      for (const m of [...R.media]) {
        if (m.paused || m.ended) R.media.delete(m);
      }
      return [...R.media].some((m) => !m.dataset.alarmPreview);
    };
    const micNow = () => {
      for (const s of [...R.streams]) {
        const live = s.getAudioTracks && s.getAudioTracks().some((t) => t.readyState === 'live');
        if (!live) R.streams.delete(s);
      }
      return R.streams.size > 0;
    };
    const onMediaEvent = (e) => {
      const m = e.target;
      if (!m || !m.tagName || !/^(AUDIO|VIDEO)$/.test(m.tagName)) return;
      if (e.type === 'play' || e.type === 'playing') R.media.add(m); else R.media.delete(m);
      evaluate();
    };
    function wrapGlobals() {
      if (R.wrapped || typeof HTMLMediaElement === 'undefined') return;
      R.wrapped = true;
      // Âm thanh tạo bằng new Audio() không nằm trong trang nên không có sự kiện nổi lên document: bắt ở play()
      const orig = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function play(...args) {
        try {
          if (!R.media.has(this)) {
            R.media.add(this);
            const done = () => { R.media.delete(this); evaluate(); };
            this.addEventListener('pause', done);
            this.addEventListener('ended', done);
            this.addEventListener('emptied', done);
          }
        } catch { /* bỏ */ }
        const ret = orig.apply(this, args);
        evaluate();
        if (ret && typeof ret.catch === 'function') ret.catch(() => { R.media.delete(this); evaluate(); });
        return ret;
      };
      const md = navigator.mediaDevices;
      if (md && typeof md.getUserMedia === 'function') {
        const gum = md.getUserMedia.bind(md);
        md.getUserMedia = (...args) => gum(...args).then((s) => { try { if (s.getAudioTracks().length) { R.streams.add(s); evaluate(); } } catch { /* bỏ */ } return s; });
      }
    }

    function busyNow() {
      const locked = !!(TA.router && typeof TA.router.isExamLocked === 'function' && TA.router.isExamLocked());
      return roomBusy(R.pageId, R.roomSince, Date.now(), locked) || playingNow() || micNow();
    }
    /** Gửi ngay khi bắt đầu bận, nhắc lại mỗi 60 giây, xoá ngay khi xong. */
    function evaluate() {
      if (!R.on) return;
      const b = busyNow();
      const now = Date.now();
      if (b && (!R.busy || now - R.busySentAt >= BUSY_REPEAT_MS)) { R.busy = true; R.busySentAt = now; send({ busy: true }); }
      else if (!b && R.busy) { R.busy = false; R.busySentAt = 0; send({ busy: false }); }
    }

    const todayDone = () => {
      try {
        const state = TA.store.get();
        const today = U.todayISO();
        if (TA.stats.todayProgress(state, today).hitMin) return true;
        return !!(TA.sw && typeof TA.sw.activityDays === 'function' && TA.sw.activityDays().includes(today));
      } catch { return false; }
    };
    function checkDone() {
      if (!R.on) return;
      const day = U.todayISO();
      if (R.doneDay === day) return;
      if (todayDone()) { R.doneDay = day; send({ done: true }); }
    }

    /** Có thao tác trên trang học (không tính Cài đặt, Hôm nay). */
    function noteActive() {
      if (!R.on || R.halted || R.dead || R.path === '/' || R.path === '/settings' || !R.path) return;
      const now = Date.now();
      if (now - R.lastActiveSent < ACTIVE_GAP_MS) return;
      R.lastActiveSent = now;
      send({ active: true });
    }

    function leaving() {
      if (!R.on) return;
      const extra = { done: todayDone() };
      if (R.busy) { extra.busy = false; R.busy = false; }
      send(extra, true);
    }

    function start(first) {
      if (R.started) return;
      R.started = true;
      const onRoute = (p) => {
        R.pageId = (p && p.page && p.page.id) || '';
        R.path = (p && p.path) || '';
        R.roomSince = R.pageId === 'sw-speaking-practice' || R.pageId === 'sw-writing-practice' ? Date.now() : 0;
        evaluate();
      };
      onRoute(first);
      wrapGlobals();
      ['play', 'playing', 'pause', 'ended', 'emptied', 'abort'].forEach((t) => document.addEventListener(t, onMediaEvent, true));
      ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach((t) => document.addEventListener(t, noteActive, { capture: true, passive: true }));
      window.addEventListener('pagehide', leaving);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') leaving(); });
      TA.bus.on('route:change', onRoute);
      TA.bus.on('store:change', () => { if (R.on) setTimeout(checkDone, 400); });
      // Thoát Nhịp: 'exiting' tạm dừng, 'exit-failed' (sao lưu hỏng, Nhịp còn mở) gửi lại, 'bye' dừng hẳn và tắt vòng 5 giây
      TA.bus.on('server:exit', (d) => {
        const phase = d && d.phase;
        if (R.dead) return;
        if (phase === 'exiting') R.halted = true;
        else if (phase === 'exit-failed') { R.halted = false; evaluate(); }
        else if (phase === 'bye') { R.dead = true; R.halted = true; if (R.timer) { clearInterval(R.timer); R.timer = 0; } }
      });
      R.timer = setInterval(() => { evaluate(); if (R.on) checkDone(); }, TICK_MS);
      if (R.timer.unref) R.timer.unref();
    }

    /** Cấu hình vừa đổi: bật thì bắt đầu báo, tắt thì thôi (không còn gì rời trang). */
    function sync() {
      if (R.dead) return;
      const on = !!(S.info && S.info.supported && S.info.config && S.info.config.on);
      if (on === R.on) return;
      R.on = on;
      if (on) {
        const d = todayDone();
        R.doneDay = d ? U.todayISO() : '';
        R.busy = false;
        send({ done: d });
        evaluate();
      }
    }

    return { start, sync, state: R };
  })();

  // ---------- Trang Hôm nay: một dòng nhắc nhẹ ----------
  /**
   * Một dòng ở trang Hôm nay: lần gần nhất lỗi thì nói; hôm nay báo thức reo mà không ai bấm (và chưa học đủ) thì nhắc nhẹ.
   * { tone, text, href, cta } hoặc null.
   */
  function todayNote(info, { hitMin = false, now = Date.now() } = {}) {
    if (!info || !info.supported) return null;
    const rows = (info.recent || []).filter((r) => r && r.kind !== 'thu');
    const last = rows[0];
    if (!last) return null;
    const due = new Date(last.due || last.at);
    if (Number.isNaN(due.getTime())) return null;
    const n = new Date(now);
    const sameDay = ymd(due) === ymd(n);
    const yesterday = ymd(due) === ymd(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1));
    if (!sameDay && !yesterday) return null;
    if (last.result === 'loi') {
      return { tone: 'warn', text: `Báo thức ${sameDay ? 'hôm nay' : 'hôm qua'} lúc ${hm(due)} không hiện được.`, href: '#/settings#bao-thuc', cta: 'Mở Cài đặt' };
    }
    if (sameDay && (last.result === 'khong-bam' || last.result === 'het-bao-lai') && !hitMin) {
      return { tone: '', text: `Báo thức lúc ${hm(due)} có gọi mà chưa ai bấm. Còn muốn ôn vài thẻ nhẹ nhàng không?`, href: '#/review?quick=1', cta: 'Ôn nhanh' };
    }
    return null;
  }

  function noteHtml(note) {
    return note ? TA.views.callout(html`${note.text} <a class="link-btn" href="${note.href}">${note.cta}</a>`, { icon: note.tone === 'warn' ? 'alert' : 'clock', tone: note.tone }) : '';
  }
  let noteAt = 0;
  TA.registry.widget({
    id: 'alarm-note', order: 11, span: 12,
    render({ state, today }) {
      if (!isServer() || !S.info) return '';
      return noteHtml(todayNote(S.info, { hitMin: TA.stats.todayProgress(state, today).hitMin }));
    },
    mount(el, { state, today }) {
      if (!isServer()) { el.hidden = true; return; }
      const paint = () => {
        if (!el.isConnected) return;
        const note = todayNote(S.info, { hitMin: TA.stats.todayProgress(state, today).hitMin });
        el.innerHTML = String(noteHtml(note));
        el.hidden = !note;
      };
      el.hidden = !el.innerHTML.trim();
      if (!S.info || Date.now() - noteAt > 60_000) { noteAt = Date.now(); load().then(paint); } else paint();
    },
  });

  TA.registry.command({
    id: 'alarm-settings', label: 'Báo thức học', icon: 'clock', group: 'Đi tới', keywords: 'bao thuc nhac gio reo linh vat hen gio',
    hidden: () => !isServer(),
    run() { location.hash = '#/settings#bao-thuc'; },
  });

  TA.alarm = { section, mount, isOn: () => !!(S.info && S.info.supported && S.info.config && S.info.config.on === true), h: { roomBusy, whenText, logText, suggestTime, pairTune, beatSeconds, gainOf, todayNote, statusModel: (info, cfg) => statusModel(info, cfg) }, load, onInfo: (fn) => { subs.add(fn); return () => subs.delete(fn); } };

  // Bắt đầu báo cáo trạng thái khi ứng dụng đã dựng xong (route đầu tiên); cấu hình đọc một lần, không chặn việc mở trang
  if (typeof document !== 'undefined' && TA.bus) {
    const off = TA.bus.on('route:change', (p) => {
      off();
      if (!isServer()) return;
      Reporter.start(p);
      load();
    });
  }
})(window.TA);
