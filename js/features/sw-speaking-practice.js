/**
 * Phòng luyện TOEIC Speaking (#/sw/speaking/:id):
 * - Hỗ trợ cả Gói đề (pack) và Video có mốc thời gian (video), cùng chế độ Xem thử (?preview=1) và Luyện chọn câu (?q=1,3,5 hoặc ?pick=1).
 * - Thời gian chuẩn bị & trả lời lấy từ /api/sw/config và /api/sw/exam (nguồn duy nhất của bộ máy ETS).
 * - Ghi âm 16 kHz mono qua TA.swRecorder (AudioWorklet), phát tiếng bíp, nộp từng câu qua POST /sessions/:id/items/:q và POST /sessions/:id/finish.
 * - Màn thi giữ tĩnh (không hoạt ảnh theo Q4), bảo vệ rời trang qua ctx.guard và beforeunload.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const MAX_SHORTFALL_S = 0.2;
  const MAX_GLITCHES = 5;
  const TARGET_DBFS = -24;
  const CLOCK_RECT = { x: 0.408, y: 0.819, w: 0.184, h: 0.097 };
  const SEEK_TIMEOUT_MS = 20000; // video trên máy tua chỉ mất vài trăm ms; quá 20 giây coi như video hỏng

  const PART_TITLES = {
    read_aloud: 'Read a Text Aloud',
    describe_picture: 'Describe a Picture',
    respond_questions: 'Respond to Questions',
    respond_info: 'Respond to Questions Using Information Provided',
    express_opinion: 'Express an Opinion',
  };

  function shouldMuteVideo({ phase, task, q, muteVisualTasks = true, userMuted = false } = {}) {
    if (userMuted) return true;
    if (phase === 'reading' || phase === 'prep' || phase === 'response') return true;
    const nq = Number(q);
    const isVisual = task === 'read_aloud' || task === 'describe_picture' || (nq >= 1 && nq <= 4);
    return Boolean(muteVisualTasks && isVisual);
  }

  function muteButtonState({ phase, task, q, muteVisualTasks = true, userMuted = false } = {}) {
    const autoMuted = shouldMuteVideo({ phase, task, q, muteVisualTasks, userMuted: false });
    const muted = Boolean(autoMuted || userMuted);
    let title = 'Bấm để tắt tiếng video.';
    if (autoMuted && userMuted) {
      title = 'Đang tắt tiếng (tự động chống lọt tiếng và tắt thủ công). Bấm để bỏ tắt thủ công.';
    } else if (autoMuted) {
      const reason = phase === 'reading' || phase === 'prep' || phase === 'response'
        ? 'tự động tắt tiếng ở pha đọc, chuẩn bị và trả lời để chống lọt tiếng'
        : 'tự động tắt tiếng ở câu nhìn đề (Q1–4) để chống lọt tiếng';
      title = `Đang ${reason}. Bấm để tắt tiếng cả ở câu nghe đề.`;
    } else if (userMuted) {
      title = 'Đang tắt tiếng thủ công. Bấm để bật tiếng.';
    }
    return {
      muted,
      autoMuted,
      userMuted: Boolean(userMuted),
      ariaPressed: muted ? 'true' : 'false',
      label: muted ? 'Đang tắt tiếng' : 'Tắt tiếng',
      title,
    };
  }

  function mergeRanges(ranges) {
    const valid = (Array.isArray(ranges) ? ranges : [])
      .filter((r) => Array.isArray(r) && r.length >= 2)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const out = [];
    for (const [s, e] of valid) {
      if (out.length && s <= out[out.length - 1][1]) {
        out[out.length - 1][1] = Math.max(out[out.length - 1][1], e);
      } else {
        out.push([s, e]);
      }
    }
    return out;
  }

  function sanitizePlaySegments(item) {
    if (!item || !Array.isArray(item.play)) return [];
    const play = item.play
      .filter((r) => Array.isArray(r) && r.length >= 2)
      .map((r) => [Number(r[0]), Number(r[1])])
      .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s);
    const forbidden = mergeRanges([
      ...(Array.isArray(item.sample_answer) ? item.sample_answer : []),
      ...(Array.isArray(item.teacher_review) ? item.teacher_review : []),
    ]);
    if (!forbidden.length) return play;
    let current = play;
    for (const [fs, fe] of forbidden) {
      const next = [];
      for (const [s, e] of current) {
        if (fe <= s || fs >= e) {
          next.push([s, e]);
        } else {
          if (fs > s) next.push([s, fs]);
          if (fe < e) next.push([fe, e]);
        }
      }
      current = next;
    }
    return current.filter(([s, e]) => e - s > 1e-6);
  }

  function singleQuestionReadingPlan(items, qs, readingS = 45) {
    const list = Array.isArray(items) ? items : [];
    const picked = Array.isArray(qs) ? qs.map(Number) : [];
    if (!picked.length || picked.includes(8)) return null;
    const hasInfoQ = picked.some((q) => q === 9 || q === 10);
    if (!hasInfoQ) return null;
    const q8 = list.find((it) => it && Number(it.q) === 8);
    const firstPicked = list.find((it) => it && picked.includes(Number(it.q)) && (Number(it.q) === 9 || Number(it.q) === 10));
    let frameAt = null;
    if (q8 && Number.isFinite(Number(q8.reading_video_start))) {
      frameAt = Number(q8.reading_video_start);
    } else if (q8 && Array.isArray(q8.play) && q8.play.length) {
      frameAt = Number(q8.play[0][0]);
    } else if (firstPicked && Array.isArray(firstPicked.play) && firstPicked.play.length) {
      frameAt = Number(firstPicked.play[0][0]);
    }
    return {
      targetQ: firstPicked ? Number(firstPicked.q) : picked[0],
      frameAt: Number.isFinite(frameAt) ? frameAt : null,
      readingS: Math.max(0, Number(readingS) || 0),
      skipQuestionAudio: true,
    };
  }

  function directionsFor(task, items, readingS) {
    const qs = items.map((i) => i.q);
    const range = qs.length > 1 ? `Questions ${qs[0]}-${qs[qs.length - 1]}` : `Question ${qs[0]}`;
    const a = items[0] || { prep_s: 45, resp_s: 45 };
    const c = items[items.length - 1] || a;
    let text = '';
    let vi = '';
    if (task === 'read_aloud') {
      text = `In this part of the test, you will read aloud the text on the screen. You will have ${Number(a.prep_s)} seconds to prepare. Then you will have ${Number(a.resp_s)} seconds to read the text aloud.`;
      vi = `Ở phần này, bạn đọc to đoạn văn trên màn hình. Bạn có ${Number(a.prep_s)} giây để chuẩn bị, rồi ${Number(a.resp_s)} giây để đọc to.`;
    } else if (task === 'describe_picture') {
      text = `In this part of the test, you will describe the picture on your screen in as much detail as you can. You will have ${Number(a.prep_s)} seconds to prepare your response. Then you will have ${Number(a.resp_s)} seconds to speak about the picture.`;
      vi = `Ở phần này, bạn tả bức tranh trên màn hình càng chi tiết càng tốt. Bạn có ${Number(a.prep_s)} giây chuẩn bị, rồi ${Number(a.resp_s)} giây để nói về bức tranh.`;
    } else if (task === 'respond_questions') {
      text = `In this part of the test, you will answer three questions. You will have ${Number(a.prep_s)} seconds to prepare after you hear each question. You will have ${Number(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1] || qs[0]}, and ${Number(c.resp_s)} seconds to respond to Question ${qs[qs.length - 1]}.`;
      vi = `Ở phần này, bạn trả lời ba câu hỏi. Sau mỗi câu hỏi bạn có ${Number(a.prep_s)} giây chuẩn bị. Câu ${qs[0]} và ${qs[1] || qs[0]} có ${Number(a.resp_s)} giây để trả lời; câu ${qs[qs.length - 1]} có ${Number(c.resp_s)} giây.`;
    } else if (task === 'respond_info') {
      text = `In this part of the test, you will answer three questions based on the information provided. You will have ${Number(readingS)} seconds to read the information before the questions begin. You will have ${Number(a.prep_s)} seconds to prepare and ${Number(a.resp_s)} seconds to respond to Questions ${qs[0]} and ${qs[1] || qs[0]}. You will hear Question ${qs[qs.length - 1]} two times. You will have ${Number(c.prep_s)} seconds to prepare and ${Number(c.resp_s)} seconds to respond to Question ${qs[qs.length - 1]}.`;
      vi = `Ở phần này, bạn trả lời ba câu hỏi dựa trên thông tin được cho. Bạn có ${Number(readingS)} giây đọc thông tin trước khi các câu hỏi bắt đầu. Câu ${qs[0]} và ${qs[1] || qs[0]} có ${Number(a.prep_s)} giây chuẩn bị và ${Number(a.resp_s)} giây trả lời. Câu ${qs[qs.length - 1]} được đọc hai lần, có ${Number(c.prep_s)} giây chuẩn bị và ${Number(c.resp_s)} giây trả lời.`;
    } else {
      text = `In this part of the test, you will give your opinion about a specific topic. Be sure to say as much as you can in the time allowed. You will have ${Number(a.prep_s)} seconds to prepare. Then you will have ${Number(a.resp_s)} seconds to speak.`;
      vi = `Ở phần này, bạn nêu ý kiến về một chủ đề. Hãy nói được càng nhiều càng tốt trong thời gian cho phép. Bạn có ${Number(a.prep_s)} giây chuẩn bị, rồi ${Number(a.resp_s)} giây để nói.`;
    }
    return { title: `${range}: ${PART_TITLES[task] || task}`, text, vi };
  }

  function mediaUrl(examId, name) {
    return TA.sw.api.url('/exam/media', { id: examId, name });
  }

  function videoUrl(examId) {
    return TA.sw.api.url('/exam/video', { id: examId });
  }

  function placeOverVideo(el, video, rect) {
    if (!el || !video || !rect) return;
    const box = video.getBoundingClientRect();
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    const scale = Math.min(box.width / vw, box.height / vh);
    const w = vw * scale;
    const h = vh * scale;
    const left = (box.width - w) / 2;
    const top = (box.height - h) / 2;
    el.style.left = `${video.offsetLeft + left + rect.x * w}px`;
    el.style.top = `${video.offsetTop + top + rect.y * h}px`;
    el.style.width = `${rect.w * w}px`;
    el.style.height = `${rect.h * h}px`;
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Phòng luyện Speaking</span>
      </nav>
      <section class="card card--roomy stack sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để luyện Speaking</h1>
        <p class="small muted">Phòng luyện Speaking cần máy chủ cục bộ của Nhịp để ghi âm và phân tích bài nói trên máy của bạn.</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <div class="sw-room sw-room--speaking" data-sw-sp-room>
        <h1 class="sr-only" data-sw-sp-sr-title>Phòng luyện TOEIC Speaking</h1>
        <div class="sw-room__bar">
          <div class="sw-room__bar-left">
            <a class="btn btn--ghost btn--sm" href="#/sw" data-sw-sp-exit>${TA.icon('chevron-left')}Thoát</a>
            <div class="sw-room__heading">
              <span class="xs sw-queue-pos" data-sw-queue-pos hidden></span>
              <strong class="sw-room__title" data-sw-sp-heading>TOEIC Speaking</strong>
              <span class="xs muted" data-sw-sp-sub>Đang tải đề…</span>
            </div>
          </div>
          <div class="sw-room__bar-right">
            <span class="chip chip--outline" data-sw-sp-phase>Đang tải</span>
            <span class="sw-mic-pill" data-sw-sp-mic>
              <span class="sw-mic-pill__dot" aria-hidden="true"></span>
              <span class="xs" role="status" data-sw-sp-mic-label>Mic tắt</span>
              <span class="sw-mic-meter" aria-hidden="true"><span class="sw-mic-meter__fill" data-sw-sp-meter></span></span>
            </span>
            <div class="sw-clock" data-sw-sp-clock-box hidden>
              <span class="xs sw-clock__label" data-sw-sp-clock-label>Thời gian</span>
              <span class="sw-clock__time" data-sw-sp-timer>00:00</span>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-mute-toggle aria-pressed="false" hidden>${TA.icon('volume')}<span data-sw-sp-mute-label>Tắt tiếng</span></button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-redo-current hidden>${TA.icon('repeat')}Làm lại câu này</button>
          </div>
        </div>

        <p class="small sw-room__note" role="status" aria-live="polite" data-sw-sp-note hidden></p>
        <div data-sw-sp-recovery hidden></div>
        <div data-sw-sp-targets hidden></div>

        <div class="sw-room__stage" data-sw-sp-stage>
          <section class="card card--roomy stack">
            <p class="small muted">Đang tải đề Speaking và cấu hình thời gian…</p>
          </section>
        </div>

        <div class="sw-video-stage" data-sw-sp-video-wrap hidden>
          <video class="sw-video" playsinline preload="auto" data-sw-sp-video></video>
          <div class="sw-video-clock" data-sw-sp-video-clock hidden>
            <span class="sw-video-clock__label" data-sw-sp-video-clock-label>PREPARATION TIME</span>
            <span class="sw-video-clock__time" data-sw-sp-video-clock-time>00:00</span>
          </div>
          <div class="sw-timer-mask" data-sw-sp-timer-mask hidden></div>
        </div>
      </div>`;
  }

  async function uploadWithRetry(fn, attempts = 3) {
    let lastErr;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        if (err && err.status && err.status < 500) break;
        await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
      }
    }
    throw lastErr;
  }

  function uploadSpeakingItem(sessionId, q, mainBlob, tailBlob, meta) {
    const form = new FormData();
    form.append('main', mainBlob, `q${q}.wav`);
    if (tailBlob) form.append('tail', tailBlob, `q${q}_tail.wav`);
    form.append('meta', JSON.stringify(meta));
    return TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/items/${q}`, form);
  }

  // ---------- Khôi phục bản ghi dở (P0-3) ----------
  // Mỗi câu ghi xong được lưu blob vào IndexedDB TRƯỚC khi tải lên; tải lên thành công thì xoá bản lưu.
  // Tải lại/đóng tab giữa chừng không còn mất bản ghi: mở lại phòng luyện thấy banner khôi phục.
  const RECOVERY_DB = 'nhip-sw-recovery';
  const RECOVERY_STORE = 'recordings';
  let recoveryDbPromise = null;
  function recoveryDb() {
    if (recoveryDbPromise) return recoveryDbPromise;
    recoveryDbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') return reject(new Error('Trình duyệt không hỗ trợ IndexedDB'));
      const req = indexedDB.open(RECOVERY_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RECOVERY_STORE)) db.createObjectStore(RECOVERY_STORE, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    recoveryDbPromise.catch(() => { recoveryDbPromise = null; });
    return recoveryDbPromise;
  }
  function recoveryTx(mode, fn) {
    return recoveryDb().then((db) => new Promise((resolve, reject) => {
      const t = db.transaction(RECOVERY_STORE, mode);
      const store = t.objectStore(RECOVERY_STORE);
      let result;
      Promise.resolve(fn(store)).then((r) => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }
  const recoveryReq = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const recoveryKey = (sessionId, q) => `${sessionId}:${q}`;
  const recovery = {
    /** Lưu bản ghi dở; lỗi IndexedDB (chế độ riêng tư, đầy bộ nhớ) thì bỏ qua, không chặn luồng ghi. */
    async put(sessionId, q, examId, meta, mainBlob, tailBlob) {
      const rec = { key: recoveryKey(sessionId, q), sessionId, q, examId: examId || '', meta: meta || {}, mainBlob, tailBlob: tailBlob || null, at: new Date().toISOString() };
      await recoveryTx('readwrite', (s) => recoveryReq(s.put(rec)));
    },
    async del(sessionId, q) {
      await recoveryTx('readwrite', (s) => recoveryReq(s.delete(recoveryKey(sessionId, q))));
    },
    async all() {
      const list = await recoveryTx('readonly', (s) => recoveryReq(s.getAll()));
      return (Array.isArray(list) ? list : []).sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
    },
    async clear() {
      await recoveryTx('readwrite', (s) => recoveryReq(s.clear()));
    },
  };

  function renderDocumentHtml(examId, items) {
    const withDoc = (items || []).find((i) => i && (i.document_image || i.document_data));
    if (!withDoc) return html`<p class="small muted">(Đề không có tài liệu đính kèm)</p>`;
    if (withDoc.document_image) {
      return html`<img class="sw-sp-doc-img" src="${mediaUrl(examId, withDoc.document_image)}" alt="Tài liệu tham khảo câu 8–10">`;
    }
    const entries = Object.entries(withDoc.document_data || {});
    return html`
      <div class="table-wrap">
        <table class="table sw-sp-doc-table">
          <tbody>
            ${entries.map(([k, v]) => html`
              <tr>
                <th>${k}</th>
                <td>${typeof v === 'string' ? v : JSON.stringify(v)}</td>
              </tr>`)}
          </tbody>
        </table>
      </div>`;
  }

  // Selector (theo thuộc tính data-sw-*) của phần tử đang focus trong `box`, để đặt lại focus sau khi vẽ lại.
  function focusSelectorWithin(box) {
    const el = document.activeElement;
    if (!box || !el || el === document.body || !box.contains(el)) return '';
    for (const a of Array.from(el.attributes)) {
      if (!a.name.startsWith('data-sw-')) continue;
      return a.value && /^[\w-]+$/.test(a.value) ? `[${a.name}="${a.value}"]` : `[${a.name}]`;
    }
    return '[data-sw-sp-begin]';
  }

  function renderQuestionPicker(items, selectedSet, openPicker) {
    const groups = (TA.sw.TASKS || []).filter((t) => t.kind === 'speaking');
    return html`
      <details class="sw-picker" data-sw-sp-picker ${openPicker ? 'open' : ''}>
        <summary>Chọn câu để luyện (đang chọn <strong data-sw-sp-picked-count>${selectedSet.size}</strong>/${items.length} câu)</summary>
        <div class="sw-picker__body stack-sm">
          <div class="row-wrap">
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-pick-all>Chọn cả 11 câu</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-sp-pick-clear>Bỏ chọn hết</button>
          </div>
          <div class="sw-picker__groups">
            ${groups.map((g) => html`
              <div class="sw-picker__group">
                <span class="xs muted">${g.qRange} · ${g.label}</span>
                <div class="row-wrap">
                  ${g.questions.map((q) => {
                    const checked = selectedSet.has(q);
                    return html`
                      <button
                        type="button"
                        class="toggle"
                        data-sw-sp-q="${q}"
                        aria-pressed="${checked ? 'true' : 'false'}"
                      >Câu ${q}</button>`;
                  })}
                </div>
              </div>`)}
          </div>
        </div>
      </details>`;
  }

  TA.registry.page({
    id: 'sw-speaking-practice',
    path: '/sw/speaking/:id',
    title: 'Phòng luyện Speaking',
    focus: () => true,
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const examId = ctx.params.id || '';
      const preview = ctx.query && ctx.query.preview === '1';
      const speed = Math.max(1, Number(ctx.query && ctx.query.speed) || 1);
      const directionsOff = ctx.query && ctx.query.directions === '0';
      const noRedo = ctx.query && ctx.query.noredo === '1';
      const selfParam = ctx.query && ctx.query.self === '1';
      const $ = (sel) => root.querySelector(sel);
      const inQueue = Boolean(TA.swQueueUi && !preview && TA.swQueueUi.join(examId, ctx.query, root)); // luyện nối tiếp: "Đề 2 trên 5"

      let alive = true;
      let runState = 'loading'; // loading | ready | starting | running | saving | done | error
      let recorder = null;
      let exam = null;
      let cfg = null;
      let activeAbort = null;
      let currentAudio = null;
      let beepLevel;
      let overlayClock = true;
      let muteVisualTasks = true;
      let userMuted = false;
      let currentPhaseKind = 'idle';
      let currentTask = '';
      let currentQ = 0;
      let selectedQs = new Set();
      let withDirections = !directionsOff;
      let selfStudy = selfParam;
      let micReady = false;
      let micErrorMsg = '';
      let micChecking = false; // đang đo mức tiếng (khoảng 2,5 giây)
      let micQuiet = false; // lần kiểm gần nhất không thu được tiếng nào
      const cleanups = [];
      let targetSeed = 0;
      let targetsCollapsed = false;
      let targets = TA.activeVocab
        ? TA.activeVocab.pick(TA.store && TA.store.get ? TA.store.get() : ctx.state, { limit: 3, seed: targetSeed })
        : [];

      // Phiên đã tạo ở bộ máy và số câu đã bắt đầu tải lên: rời phòng khi chưa ghi câu nào thì xoá phiên rỗng,
      // không để "Đang làm · Đã ghi 0/11 câu" nằm mãi trong Bài đã làm.
      let activeSessionId = null;
      let uploadsStarted = 0;
      const dropEmptySession = (opts) => {
        if (!activeSessionId || uploadsStarted > 0 || runState === 'done') return;
        const id = activeSessionId;
        activeSessionId = null;
        try {
          Promise.resolve(TA.sw.api.del(`/sessions/${encodeURIComponent(id)}`, opts)).catch(() => {});
        } catch { /* ignore */ }
      };
      const onPageHide = () => dropEmptySession({ keepalive: true });
      window.addEventListener('pagehide', onPageHide);

      // Câu đã ghi nhưng bộ máy chưa nhận: bản ghi chỉ còn trong trang (kể cả ở màn "chưa tải lên được", runState 'error').
      const unsent = new Set();
      const leaveRisky = () => runState === 'running' || runState === 'saving' || unsent.size > 0;
      const onBeforeUnload = (e) => {
        if (leaveRisky()) e.preventDefault();
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      if (typeof ctx.guard === 'function') {
        // keepDom: nháp chỉ nằm trong trang đang mở, nên dữ liệu đổi (thêm từ, đồng bộ…) không được vẽ đè
        ctx.guard(() => (
          leaveRisky()
            ? {
              title: 'Rời phòng luyện Speaking?',
              message: runState === 'running' || runState === 'saving'
                ? 'Phiên Speaking đang chạy. Nếu rời bây giờ, bài làm sẽ chưa được nộp.'
                : `Còn ${unsent.size} câu chưa tải lên được. Bản ghi đã lưu tạm trên máy — mở lại phòng luyện để tải lên lại.`,
              confirmLabel: 'Rời phòng luyện',
              cancelLabel: 'Ở lại',
              danger: true,
            }
            : null
        ), { keepDom: true });
      }

      // ---- Banner khôi phục bản ghi dở từ lượt trước (P0-3) ----
      const renderRecoveryBanner = (list) => {
        const box = $('[data-sw-sp-recovery]');
        if (!box) return;
        if (!list.length) { box.hidden = true; box.innerHTML = ''; return; }
        box.hidden = false;
        box.innerHTML = String(html`
          <section class="card card--roomy stack" role="status">
            <h2 class="card__title">${TA.icon('alert')}Có ${list.length} bản ghi nói chưa tải lên</h2>
            <p class="small">Các bản ghi này được lưu tạm trên máy từ lượt trước (có thể do tải lại trang giữa chừng). Tải lên lại để ghép vào bài làm, hoặc xoá nếu không cần.</p>
            <p class="xs muted">${list.map((r) => `Câu ${r.q} · ${new Date(r.at || Date.now()).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })}`).join(' · ')}</p>
            <div class="row-wrap">
              <button type="button" class="btn btn--primary btn--sm" data-sw-sp-recovery-upload>${TA.icon('repeat')}Tải lên lại ${list.length} bản ghi</button>
              <button type="button" class="btn btn--sm" data-sw-sp-recovery-clear>Xoá các bản ghi này</button>
            </div>
          </section>`);
      };
      recovery.all().then((list) => { if (alive) renderRecoveryBanner(list); }).catch(() => {});
      ctx.on('click', '[data-sw-sp-recovery-upload]', async (e, btn) => {
        btn.disabled = true;
        const list = await recovery.all().catch(() => []);
        let okCount = 0;
        const failed = [];
        for (const r of list) {
          try {
            await uploadWithRetry(() => uploadSpeakingItem(r.sessionId, r.q, r.mainBlob, r.tailBlob, r.meta || {}));
            await recovery.del(r.sessionId, r.q).catch(() => {});
            okCount += 1;
          } catch { failed.push(r); }
        }
        if (!alive) return;
        btn.disabled = false;
        if (failed.length) {
          TA.ui.toast(`Đã tải lên ${okCount}/${list.length} bản ghi; ${failed.length} câu vẫn lỗi — kiểm tra Nhịp còn mở không rồi thử lại.`, { type: 'error', timeout: 8000 });
          renderRecoveryBanner(failed);
        } else {
          TA.ui.toast(`Đã tải lên lại ${okCount} bản ghi nói. Mở bài làm để xem.`, { type: 'ok' });
          renderRecoveryBanner([]);
        }
      });
      ctx.on('click', '[data-sw-sp-recovery-clear]', async () => {
        const ok = await TA.ui.confirm({ title: 'Xoá các bản ghi dở?', message: 'Các bản ghi chưa tải lên sẽ bị xoá khỏi máy, không khôi phục được.', confirmLabel: 'Xoá', danger: true });
        if (!ok) return;
        await recovery.clear().catch(() => {});
        renderRecoveryBanner([]);
        TA.ui.toast('Đã xoá các bản ghi dở.', { type: 'info' });
      });

      const stopAudio = () => {
        if (currentAudio) {
          try { currentAudio.pause(); currentAudio.src = ''; } catch { /* ignore */ }
          currentAudio = null;
        }
        try {
          if (typeof window.speechSynthesis !== 'undefined') window.speechSynthesis.cancel();
        } catch { /* ignore */ }
      };

      const cancelActive = () => {
        if (activeAbort) {
          try { activeAbort.abort(); } catch { /* ignore */ }
          activeAbort = null;
        }
        stopAudio();
      };

      ctx.cleanup(() => {
        alive = false;
        cancelActive();
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pagehide', onPageHide);
        dropEmptySession();
        for (const fn of cleanups) { try { fn(); } catch { /* ignore */ } }
        if (recorder) {
          try { recorder.close(); } catch { /* ignore */ }
          recorder = null;
        }
        const vid = $('[data-sw-sp-video]');
        if (vid) {
          try { vid.pause(); vid.removeAttribute('src'); vid.load(); } catch { /* ignore */ }
        }
      });

      const headingEl = $('[data-sw-sp-heading]');
      const subEl = $('[data-sw-sp-sub]');
      const phaseEl = $('[data-sw-sp-phase]');
      const micPill = $('[data-sw-sp-mic]');
      const micLabel = $('[data-sw-sp-mic-label]');
      const meterFill = $('[data-sw-sp-meter]');
      const clockBox = $('[data-sw-sp-clock-box]');
      const clockLabel = $('[data-sw-sp-clock-label]');
      const timerEl = $('[data-sw-sp-timer]');
      const noteEl = $('[data-sw-sp-note]');
      const targetsEl = $('[data-sw-sp-targets]');
      const stageEl = $('[data-sw-sp-stage]');

      const renderTargetsBar = () => {
        if (!targetsEl) return;
        if (!TA.activeVocab || !targets.length || runState === 'saving' || runState === 'done' || runState === 'error') {
          targetsEl.innerHTML = '';
          targetsEl.hidden = true;
          return;
        }
        targetsEl.innerHTML = String(TA.activeVocab.renderBar(targets, {
          used: [],
          collapsed: targetsCollapsed,
          canShuffle: runState === 'ready' || runState === 'loading',
        }));
        targetsEl.hidden = !targetsEl.innerHTML;
      };
      renderTargetsBar();
      const redoBtn = $('[data-sw-sp-redo-current]');
      const muteToggleBtn = $('[data-sw-sp-mute-toggle]');
      const videoWrap = $('[data-sw-sp-video-wrap]');
      const videoEl = $('[data-sw-sp-video]');
      const videoClock = $('[data-sw-sp-video-clock]');
      const videoClockLabel = $('[data-sw-sp-video-clock-label]');
      const videoClockTime = $('[data-sw-sp-video-clock-time]');
      const timerMask = $('[data-sw-sp-timer-mask]');

      const syncVideoMute = () => {
        const ms = muteButtonState({
          phase: currentPhaseKind,
          task: currentTask,
          q: currentQ,
          muteVisualTasks,
          userMuted,
        });
        if (videoEl) {
          videoEl.muted = ms.muted;
        }
        if (muteToggleBtn) {
          muteToggleBtn.setAttribute('aria-pressed', ms.ariaPressed);
          muteToggleBtn.setAttribute('title', ms.title);
          const lbl = muteToggleBtn.querySelector('[data-sw-sp-mute-label]');
          if (lbl) lbl.textContent = ms.label;
        }
      };

      const setHeading = (title, sub = '') => {
        if (headingEl) {
          headingEl.textContent = title;
          headingEl.title = title || '';
        }
        if (subEl) subEl.textContent = sub;
      };

      const setPhase = (label, kind = 'idle') => {
        currentPhaseKind = kind;
        syncVideoMute();
        if (phaseEl) {
          phaseEl.textContent = label;
          phaseEl.className = 'chip ' + (
            kind === 'response' ? 'chip--danger'
              : (kind === 'prep' || kind === 'reading') ? 'chip--warn'
                : kind === 'prompt' ? 'chip--info'
                  : kind === 'timeup' ? 'chip--danger'
                    : 'chip--outline'
          );
        }
        if (clockLabel) {
          clockLabel.textContent = kind === 'response' ? 'RESPONSE TIME'
            : (kind === 'prep' || kind === 'reading') ? 'PREPARATION TIME'
              : kind === 'timeup' ? 'TIME UP'
                : 'Thời gian';
        }
        if (videoClockLabel) {
          videoClockLabel.textContent = kind === 'response' ? 'RESPONSE TIME'
            : kind === 'timeup' ? 'TIME UP'
              : 'PREPARATION TIME';
        }
        if (videoClock) videoClock.dataset.phase = kind;
      };

      const showClockTime = (sec) => {
        const txt = TA.sw.formatTimer(sec);
        if (timerEl) timerEl.textContent = txt;
        if (videoClockTime) videoClockTime.textContent = txt;
        if (timerMask && !timerMask.hidden) timerMask.textContent = txt;
      };

      const setNote = (text) => {
        if (!noteEl) return;
        noteEl.textContent = text || '';
        noteEl.hidden = !text;
      };

      const setVideoClockVisible = (on) => {
        if (!videoClock) return;
        const show = Boolean(overlayClock && on);
        videoClock.hidden = !show;
        if (show && videoEl) placeOverVideo(videoClock, videoEl, CLOCK_RECT);
      };

      const bindMic = (rec) => {
        rec.onMicChange = (on) => {
          if (micPill) micPill.classList.toggle('is-live', on);
          if (micLabel) micLabel.textContent = on ? 'Đang thu âm' : 'Mic sẵn sàng';
        };
        rec.onLevel = (rms) => {
          if (!meterFill) return;
          const pct = Math.min(100, Math.round(Math.sqrt(Math.max(0, rms)) * 220));
          meterFill.style.transform = `scaleX(${pct / 100})`;
        };
        rec.onMicChange(false);
      };

      /**
       * Chờ người học bấm nút thử lại, hoặc bộ máy chạy lại thì tự thử (Nhịp vừa được mở lại). Lỗi do chính yêu cầu (4xx) thì
       * chỉ chờ bấm. Mỗi lần tự thử không xong, lần sau chờ lâu gấp đôi (tối đa 1 phút).
       */
      let autoRetryMs = 5000;
      function waitRetry(btn, err) {
        return new Promise((resolve) => {
          if (!btn) { resolve(); return; }
          let timer = null;
          const done = (auto) => {
            clearTimeout(timer);
            autoRetryMs = auto ? Math.min(60000, autoRetryMs * 2) : 5000;
            resolve();
          };
          btn.addEventListener('click', () => done(false), { once: true });
          if (err && err.status && err.status < 500) return;
          const look = async () => {
            if (!alive || !btn.isConnected) return;
            let st = null;
            try { st = await TA.sw.status(); } catch { /* Nhịp vẫn đang tắt */ }
            if (!alive || !btn.isConnected) return;
            if (st && st.state === 'ready') { done(true); return; }
            timer = setTimeout(look, autoRetryMs);
          };
          timer = setTimeout(look, autoRetryMs);
        });
      }

      // ---- Timers & Media helpers ----
      function countdown(seconds, signal) {
        const dur = Math.max(0, Number(seconds) || 0) / speed;
        if (clockBox) clockBox.hidden = false;
        showClockTime(seconds);
        if (dur <= 0) return Promise.resolve();
        return new Promise((resolve, reject) => {
          const t0 = performance.now();
          let done = false;
          let unsub = null;
          let iv = null;
          const finish = (err) => {
            if (done) return;
            done = true;
            if (iv) clearInterval(iv);
            if (unsub) unsub();
            if (err) reject(err);
            else { showClockTime(0); resolve(); }
          };
          const tick = () => {
            const elapsed = (performance.now() - t0) / 1000;
            const rem = Math.max(0, dur - elapsed);
            showClockTime(rem * speed);
            if (rem <= 0) finish(null);
          };
          iv = setInterval(tick, 100);
          if (recorder) unsub = recorder.onTick(tick);
          if (signal) {
            const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
          }
        });
      }

      function playAudioFile(src, signal) {
        return new Promise((resolve, reject) => {
          const audio = new Audio(src);
          currentAudio = audio;
          let settled = false;
          const finish = (err) => {
            if (settled) return;
            settled = true;
            if (currentAudio === audio) currentAudio = null;
            try { audio.pause(); } catch { /* ignore */ }
            if (err) reject(err);
            else resolve();
          };
          audio.addEventListener('ended', () => finish(null), { once: true });
          audio.addEventListener('error', () => finish(null), { once: true });
          if (signal) {
            const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
          }
          const p = audio.play();
          if (p && typeof p.catch === 'function') p.catch(() => finish(null));
        });
      }

      // Máy không đọc được tiếng Anh: báo một dòng dưới đề, hiện chữ (nếu màn chưa có) và chờ theo tốc độ đọc.
      function readAlone(text, signal) {
        return new Promise((resolve, reject) => {
          const shown = (stageEl.textContent || '').replace(/\s+/g, ' ').includes(text.trim().replace(/\s+/g, ' ').slice(-60));
          const box = document.createElement('div');
          box.className = 'callout stack-sm sw-no-voice';
          box.setAttribute('role', 'status');
          box.dataset.swNoVoice = '';
          box.innerHTML = String(html`
            <p class="small">Máy này chưa có giọng đọc tiếng Anh, hãy tự đọc ${shown ? 'phần chữ ở trên' : 'câu dưới đây'}.</p>
            ${shown ? '' : html`<p class="sw-question" lang="en">${text}</p>`}
            ${stageEl.querySelector('[data-sw-sp-skip-dir]') ? '' : html`<div data-sw-read-row><button type="button" class="btn btn--sm" data-sw-read-done>Đọc xong, tiếp tục</button></div>`}`);
          // Câu hỏi chưa có trên màn (câu 8–10 chỉ nghe): đặt trên cùng, trước tài liệu, để thấy ngay
          const card = stageEl.firstElementChild || stageEl;
          if (!shown && card.prepend) card.prepend(box); else card.appendChild(box);
          if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' });
          let timer = null;
          const finish = (err) => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            const row = box.querySelector('[data-sw-read-row]');
            if (row) row.hidden = true;
            if (err) reject(err); else resolve();
          };
          const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
          if (signal && signal.aborted) { onAbort(); return; }
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          const done = box.querySelector('[data-sw-read-done]');
          if (done) done.addEventListener('click', () => finish(null), { once: true });
          timer = setTimeout(() => finish(null), TA.sw.readAloneMs(text));
        });
      }

      function speakText(text, signal) {
        if (!text) return Promise.resolve();
        if (speed <= 1 && (typeof window.speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined')) return readAlone(text, signal);
        if (speed > 1) {
          return new Promise((resolve, reject) => {
            const ms = Math.max(150, Math.min(4000, text.length * 35)) / speed;
            const t = setTimeout(resolve, ms);
            if (signal) {
              signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
            }
          });
        }
        return new Promise((resolve, reject) => {
          let settled = false;
          let watchdog = null;
          let startTimer = null;
          const finish = (err, next) => {
            if (settled) return;
            settled = true;
            if (watchdog) { clearTimeout(watchdog); watchdog = null; }
            clearTimeout(startTimer);
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
            if (err) reject(err);
            else resolve(next);
          };
          const onAbort = () => {
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
            finish(new DOMException('aborted', 'AbortError'));
          };
          if (signal && signal.aborted) { onAbort(); return; }
          const u = new SpeechSynthesisUtterance(text);
          u.lang = 'en-US';
          const voices = window.speechSynthesis.getVoices() || [];
          const en = voices.find((v) => /^en[-_]/i.test(v.lang));
          // Không đọc được (máy không có giọng tiếng Anh, giọng lỗi, bấm đọc mà im): hiện chữ đủ lâu để tự đọc
          const noVoice = () => {
            if (settled) return;
            finish(null, readAlone(text, signal));
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
          };
          if (voices.length && !en) { noVoice(); return; }
          if (en) u.voice = en;
          let started = false;
          u.onstart = () => { started = true; clearTimeout(startTimer); };
          u.onend = () => { if (started) finish(null); else noVoice(); };
          u.onerror = (e) => { if (e && /^(interrupted|canceled)$/.test(e.error)) finish(null); else noVoice(); };
          startTimer = setTimeout(() => { if (!started) noVoice(); }, 4000);
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          // Watchdog chống treo vô hạn khi Web Speech của trình duyệt không bắn onend/onerror
          const maxMs = Math.max(8000, Math.min(60000, text.length * 140 + 5000));
          watchdog = setTimeout(() => {
            try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
            finish(null);
          }, maxMs);
          try {
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(u);
          } catch {
            noVoice();
          }
        });
      }

      // Tua video tới mốc: video hỏng hoặc không phản hồi thì báo lỗi thay vì treo; "Làm lại câu này" huỷ được (signal).
      // Chỉ chờ trước khi đồng hồ ETS chạy, nên giới hạn chờ không đổi thời gian chuẩn bị / trả lời.
      function seekVideo(time, signal) {
        return new Promise((resolve, reject) => {
          if (!videoEl || Math.abs(videoEl.currentTime - time) < 0.01) { resolve(); return; }
          let timer = null;
          const videoErr = (why) => new Error(`Không phát được video đề (${why}). Kiểm tra tệp video của đề rồi mở lại phòng luyện.`);
          const finish = (err) => {
            if (timer) clearTimeout(timer);
            videoEl.removeEventListener('seeked', onSeeked);
            videoEl.removeEventListener('error', onError);
            if (signal) signal.removeEventListener('abort', onAbort);
            if (err) reject(err);
            else resolve();
          };
          const onSeeked = () => finish(null);
          const onError = () => finish(videoErr('tệp video bị lỗi hoặc không đọc được'));
          const onAbort = () => finish(new DOMException('aborted', 'AbortError'));
          if (signal && signal.aborted) { onAbort(); return; }
          if (videoEl.error) { onError(); return; }
          videoEl.addEventListener('seeked', onSeeked);
          videoEl.addEventListener('error', onError);
          if (signal) signal.addEventListener('abort', onAbort);
          timer = setTimeout(() => finish(videoErr('video không phản hồi khi tua tới chỗ bắt đầu câu')), SEEK_TIMEOUT_MS);
          videoEl.currentTime = time;
        });
      }

      async function playVideoSegment(start, end, signal, onTime) {
        if (!videoEl) return;
        await seekVideo(start, signal);
        await videoEl.play();
        await new Promise((resolve, reject) => {
          let finished = false;
          let vfcId = 0;
          const cleanupListeners = () => {
            videoEl.pause();
            videoEl.removeEventListener('timeupdate', onTimeUpdate);
            videoEl.removeEventListener('ended', stop);
            videoEl.removeEventListener('error', onError);
            if (vfcId && typeof videoEl.cancelVideoFrameCallback === 'function') {
              try { videoEl.cancelVideoFrameCallback(vfcId); } catch { /* ignore */ }
              vfcId = 0;
            }
            if (signal && onAbort) signal.removeEventListener('abort', onAbort);
          };
          const stop = () => {
            if (finished) return;
            finished = true;
            cleanupListeners();
            resolve();
          };
          const fail = (err) => {
            if (finished) return;
            finished = true;
            cleanupListeners();
            reject(err);
          };
          const onTimeUpdate = () => {
            if (onTime) onTime(videoEl.currentTime);
            if (videoEl.currentTime >= end - 0.02 || videoEl.ended) stop();
          };
          const onError = () => fail(new Error('Không phát được video đề (tệp video bị lỗi hoặc bị gián đoạn khi đang phát). Kiểm tra tệp video của đề rồi mở lại phòng luyện.'));
          const onAbort = () => fail(new DOMException('aborted', 'AbortError'));
          const onFrame = (_now, meta) => {
            if (finished) return;
            if (onTime) onTime(meta.mediaTime);
            if (meta.mediaTime >= end - (1 / 30) || videoEl.ended) stop();
            else if (typeof videoEl.requestVideoFrameCallback === 'function') {
              vfcId = videoEl.requestVideoFrameCallback(onFrame);
            }
          };
          if (signal && signal.aborted) { onAbort(); return; }
          if (videoEl.error) { onError(); return; }
          videoEl.addEventListener('timeupdate', onTimeUpdate);
          videoEl.addEventListener('ended', stop);
          videoEl.addEventListener('error', onError);
          if (signal) signal.addEventListener('abort', onAbort, { once: true });
          if (typeof videoEl.requestVideoFrameCallback === 'function') {
            vfcId = videoEl.requestVideoFrameCallback(onFrame);
          }
        });
      }

      async function playVideoWithCountdown(seg, mark, targetS, phase, signal) {
        const plan = TA.sw.countdownPlan([seg], mark, targetS);
        if (!plan) {
          await playVideoSegment(seg[0], seg[1], signal);
          return;
        }
        let started = false;
        let lastT = mark;
        const begin = () => {
          started = true;
          setPhase(phase.label, phase.kind);
          if (clockBox) clockBox.hidden = false;
          setVideoClockVisible(true);
        };
        await playVideoSegment(seg[0], plan.cutAt ?? seg[1], signal, (t) => {
          if (t < mark) return;
          if (t > lastT) lastT = t;
          if (!started) begin();
          showClockTime(Math.max(0, targetS - (t - mark)));
        });
        if (!started) begin();
        const endedEarly = Boolean(videoEl && videoEl.ended) || (plan.cutAt == null && lastT < seg[1] - 0.1);
        const topupS = Math.max(plan.topupS || 0, endedEarly ? Math.max(0, targetS - Math.max(0, lastT - mark)) : 0);
        if (topupS > 0) {
          if (videoEl) {
            videoEl.pause();
            videoEl.muted = true;
          }
          await countdown(topupS, signal);
        }
      }

      // Mic rút / hỏng hoặc AudioContext không chạy lại được (câu trước bị ngắt): mở lại mic trước khi bật
      // RESPONSE TIME, để lượt ghi lại không ghi tiếp vào mic đã chết. Không mở lại được thì báo lỗi.
      async function ensureRecorder() {
        if (!recorder || typeof recorder.ready !== 'function') return;
        if (!(await recorder.ready())) return;
        setNote('Đang mở lại mic…');
        const old = recorder;
        recorder = null;
        try { old.close(); } catch { /* ignore */ }
        const rec = new TA.swRecorder.Recorder();
        try {
          await rec.init();
        } catch (err) {
          try { rec.close(); } catch { /* ignore */ }
          throw err;
        }
        if (!alive) { rec.close(); throw new DOMException('aborted', 'AbortError'); }
        recorder = rec;
        bindMic(rec);
        await rec.resume();
        setNote('');
        if (await rec.ready()) {
          throw new Error('Không mở lại được mic hoặc âm thanh của máy. Kiểm tra tai nghe / mic đã cắm và bật, rồi bắt đầu lại.');
        }
      }

      function recordingProblem(diag, mainSamples, glitches) {
        const gotS = Math.floor(mainSamples.length / TA.swRecorder.TARGET_RATE);
        if (diag.interrupted === 'mic_ended') {
          return `mic bị ngắt giữa lúc trả lời (tai nghe hoặc mic bị rút, hết pin hay bị tắt), chỉ ghi được ${gotS} giây`;
        }
        if (diag.interrupted) {
          return `âm thanh của máy bị tạm dừng giữa lúc trả lời (tai nghe Bluetooth ngủ hoặc đổi thiết bị âm thanh), chỉ ghi được ${gotS} giây`;
        }
        if (speed !== 1) return null;
        if (diag.shortfall_s !== null && diag.shortfall_s > MAX_SHORTFALL_S) {
          if (Number(diag.audio_suspended_ms) > MAX_SHORTFALL_S * 1000) {
            return `âm thanh của máy bị tạm dừng khoảng ${(diag.audio_suspended_ms / 1000).toFixed(1)} giây giữa lúc trả lời (tai nghe Bluetooth ngủ hoặc đổi thiết bị âm thanh)`;
          }
          return `trình duyệt thu thiếu khoảng ${diag.shortfall_s.toFixed(1)} giây âm thanh (máy đang bận)`;
        }
        if (glitches >= MAX_GLITCHES) return `bản ghi bị giật ${glitches} chỗ (trình duyệt rớt âm thanh)`;
        if (typeof TA.swRecorder.isSilent === 'function' && TA.swRecorder.isSilent(mainSamples)) {
          return 'bản ghi hoàn toàn không có tiếng (mic có thể đã bị ngắt, tắt tiếng hoặc chọn nhầm thiết bị)';
        }
        return null;
      }

      async function runResponseWindow({ q, respS, graceS, sessionId, signal }) {
        if (videoEl) {
          try { videoEl.pause(); } catch { /* ignore */ }
          videoEl.muted = true;
        }
        if (preview) {
          setPhase('Trả lời (xem thử)', 'response');
          setVideoClockVisible(true);
          await countdown(respS, signal);
          return { upload: Promise.resolve(null), problem: null };
        }
        await ensureRecorder();
        recorder.setMic(true);
        await TA.swRecorder.beep(recorder.ctx, beepLevel ? { level: beepLevel } : {});
        const beepEnd = performance.now();
        setPhase('Đang ghi âm', 'response');
        if (clockBox) clockBox.hidden = false;
        showClockTime(respS);
        setVideoClockVisible(true);
        let timeUp = false;

        const actualResp = respS / speed;
        const actualGrace = graceS / speed;
        const { samples, diag } = await recorder.recordWindow(actualResp + actualGrace, {
          signal,
          guard: speed === 1,
          marks: [actualResp],
          onProgress: (recorded) => {
            if (!timeUp) showClockTime((actualResp - recorded) * speed);
          },
          onMark: () => {
            timeUp = true;
            showClockTime(0);
            if (graceS > 0) {
              setPhase('Hết giờ', 'timeup');
              setNote(`Đang ghi thêm ${graceS} giây kiểm tra nói quá giờ (không tính điểm).`);
            }
          },
        });
        recorder.setMic(false);
        setNote('');

        const split = Math.round(actualResp * TA.swRecorder.TARGET_RATE);
        const mainSamples = samples.subarray(0, split);
        const glitches = TA.swRecorder.countCaptureGlitches(mainSamples);
        const mainBlob = TA.swRecorder.encodeWav(mainSamples);
        const tailBlob = graceS > 0 && samples.length > split ? TA.swRecorder.encodeWav(samples.subarray(split)) : null;
        const pageDiag = TA.swRecorder.pageDiagnostics();
        const meta = {
          resp_s: respS,
          grace_s: graceS,
          beep_end_ms: beepEnd,
          user_agent: navigator.userAgent,
          ...diag,
          capture_glitches_client: glitches,
          page_hidden_total_ms: Math.round(pageDiag.hiddenMs),
          page_long_task_total_ms: Math.round(pageDiag.longTaskMs),
        };
        const problem = recordingProblem(diag, mainSamples, glitches);
        uploadsStarted += 1; // phiên đã có bản ghi: rời phòng không xoá phiên
        const send = () => uploadWithRetry(() => uploadSpeakingItem(sessionId, q, mainBlob, tailBlob, meta));
        const upload = send();
        upload.retry = send; // màn "chưa tải lên được" gửi lại đúng bản ghi này
        upload.q = q;
        // P0-3: lưu bản ghi vào IndexedDB ngay khi ghi xong; tải lên thành công thì xoá bản lưu
        recovery.put(sessionId, q, examId, meta, mainBlob, tailBlob).catch(() => {});
        upload.then(() => recovery.del(sessionId, q).catch(() => {}), () => {});
        unsent.add(q); // bảo vệ rời trang cho tới khi bộ máy nhận bản ghi
        upload.then(() => unsent.delete(q), () => {});
        return { upload, problem, meta };
      }

      function askRedo(q, problem) {
        return new Promise((resolve) => {
          if (!stageEl) { resolve(false); return; }
          if (videoWrap) videoWrap.hidden = true;
          // Đã thôi ghi: thanh trên cùng không được còn "Đang ghi âm", đồng hồ đứng hay "Mic sẵn sàng"
          setPhase('Đã dừng ghi', 'timeup');
          setNote('');
          setVideoClockVisible(false);
          if (clockBox) clockBox.hidden = true;
          if (micPill) micPill.classList.remove('is-live');
          if (micLabel) micLabel.textContent = 'Mic đang tắt';
          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack sw-redo-card" role="alertdialog" aria-modal="true" aria-labelledby="sw-redo-title" aria-describedby="sw-redo-desc">
              <h2 class="card__title" id="sw-redo-title">${TA.icon('alert')}Bản ghi câu ${q} có vấn đề</h2>
              <p class="small" id="sw-redo-desc">Câu ${q} ghi âm bị lỗi: ${problem}. Bạn có muốn làm lại câu này không?</p>
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-redo-yes>${TA.icon('repeat')}Làm lại câu này</button>
                <button type="button" class="btn btn--sm" data-sw-redo-no>Giữ bản ghi, làm tiếp</button>
              </div>
            </section>`);
          const yes = stageEl.querySelector('[data-sw-redo-yes]');
          const no = stageEl.querySelector('[data-sw-redo-no]');
          // P1-1: hộp thoại đúng chuẩn — aria-modal, bẫy Tab giữa hai nút, Esc = giữ bản ghi (không mất dữ liệu)
          const done = (v) => {
            document.removeEventListener('keydown', onKey, true);
            resolve(v);
          };
          const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); return; }
            if (e.key !== 'Tab') return;
            const f = [yes, no].filter(Boolean);
            if (!f.length) return;
            const i = f.indexOf(document.activeElement);
            if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
            else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
          };
          document.addEventListener('keydown', onKey, true);
          if (yes) yes.addEventListener('click', () => done(true), { once: true });
          if (no) no.addEventListener('click', () => done(false), { once: true });
          if (yes) yes.focus();
        });
      }

      // ---- Start screen ----
      function renderStartScreen() {
        if (!stageEl || !exam) return;
        const items = exam.data.items || [];
        const isVideo = exam.kind === 'video';
        // Khung chọn câu người học đang mở thì giữ mở qua lần vẽ lại ("Bỏ chọn hết", "Chọn cả 11 câu").
        const pickerEl = stageEl.querySelector('[data-sw-sp-picker]');
        const openPicker = Boolean(pickerEl && pickerEl.open) || (ctx.query && ctx.query.pick === '1')
          || (selectedQs.size > 0 && selectedQs.size < items.length);
        const canStart = (preview || micReady) && selectedQs.size > 0;
        const startWhy = startBlockReason({ preview, micReady, micChecking, micErrorMsg, selected: selectedQs.size });
        const srTitle = $('[data-sw-sp-sr-title]');
        if (srTitle) srTitle.textContent = `${exam.title} · Phòng luyện Speaking`;

        stageEl.hidden = false;
        if (videoWrap) videoWrap.hidden = true;
        if (clockBox) clockBox.hidden = true;
        if (redoBtn) redoBtn.hidden = true;
        if (muteToggleBtn) muteToggleBtn.hidden = true;
        setHeading(exam.title, isVideo ? 'Speaking · Video có chỗ bắt đầu từng câu' : 'Speaking · Gói đề chuẩn TOEIC');
        setPhase(preview ? 'Xem thử' : 'Sẵn sàng', 'idle');

        // Vẽ lại làm mất focus: ghi lại nút đang focus để đặt lại sau khi vẽ.
        const focusSel = focusSelectorWithin(stageEl);
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack sw-start-card">
            <div class="card__head">
              <h2 class="card__title">${TA.icon('mic')}${exam.title}${preview ? ' (Xem thử)' : ''}</h2>
              <span class="chip chip--outline">${isVideo ? 'Video có chỗ bắt đầu câu' : 'Gói đề chuẩn TOEIC'}</span>
            </div>

            <ul class="sw-start-bullets small">
              ${preview
                ? html`<li>Chế độ xem thử chạy đúng chỗ bắt đầu từng câu và đồng hồ nhưng không ghi âm và không tạo bài làm.</li>`
                : html`
                  <li>Mỗi câu gồm thời gian chuẩn bị và trả lời theo đúng cấu trúc bài thi TOEIC; nghe tiếng bíp thì bắt đầu nói.</li>
                  <li>Mic chỉ bật khi đồng hồ chuyển sang <strong>RESPONSE TIME</strong>. Âm thanh chỉ lưu cục bộ trên máy.</li>
                  ${isVideo
                    ? html`<li>Video chỉ phát các đoạn đề đã đánh dấu chỗ bắt đầu câu; phần đáp án mẫu và chữa bài chỉ xem được sau khi nộp.</li>`
                    : html`<li>Trước mỗi dạng câu có màn hướng dẫn như bài thi trên máy; câu 8–10 có thời gian đọc tài liệu, câu 10 nghe 2 lần.</li>`}
                  <li>Đừng đóng hay tải lại trang trong lúc đang thi.</li>`}
            </ul>

            ${!preview ? html`
              <div class="sw-mic-setup">
                <div class="row-wrap">
                  <span class="chip ${micChecking ? 'chip--warn' : micReady && !micQuiet ? 'chip--accent' : micErrorMsg ? 'chip--danger' : 'chip--warn'}" role="status">
                    ${TA.icon(micReady && !micQuiet && !micChecking ? 'check' : 'mic')}${micChecking ? 'Đang kiểm tra mic: nói thử vài từ…' : micReady ? (micQuiet ? 'Mic không nghe thấy tiếng' : 'Mic đã sẵn sàng') : micErrorMsg ? 'Chưa mở được mic' : 'Chưa bật mic'}
                  </span>
                  <button type="button" class="btn btn--sm" data-sw-sp-init-mic ${micChecking ? 'disabled' : ''}>${TA.icon('mic')}${micReady ? 'Thử lại mic' : 'Cho phép & kiểm tra mic'}</button>
                </div>
                ${micErrorMsg ? html`<p class="xs sw-error-text">${micErrorMsg}</p>` : micReady && micQuiet && !micChecking ? html`
                  <p class="xs sw-warn-text">Mic không thu được tiếng nào trong lúc kiểm tra. Xem mic có bị tắt tiếng hay chọn nhầm thiết bị, rồi nói thử vài từ và bấm Thử lại mic. Vẫn bắt đầu được, nhưng bài có thể không có tiếng.</p>` : html`
                  <p class="xs muted">Bấm nút trên, nói thử vài từ và nhìn thanh mức âm ở góc trên để chắc mic đang nhận tiếng. Kiểm xong mic tắt, chỉ bật lại khi tới lượt trả lời.</p>`}
              </div>` : ''}

            ${renderQuestionPicker(items, selectedQs, openPicker)}

            <div class="stack-sm">
              <label class="check small">
                <input type="checkbox" data-sw-sp-self ${selfStudy ? 'checked' : ''}>
                Chế độ tự luyện (không cần AI): hiện khung trả lời &amp; cụm từ ăn điểm theo từng câu
              </label>
              ${isVideo ? html`
                <label class="check small">
                  <input type="checkbox" data-sw-sp-mute-visual ${muteVisualTasks ? 'checked' : ''}>
                  Tắt tiếng video ở câu nhìn đề (Q1–4) &amp; pha chuẩn bị
                </label>` : html`
                <label class="check small">
                  <input type="checkbox" data-sw-sp-directions ${withDirections ? 'checked' : ''}>
                  Hiển thị màn hướng dẫn (Directions) trước mỗi dạng câu
                </label>`}
            </div>

            <div class="row-wrap sw-start-actions">
              <button type="button" class="btn btn--primary" data-sw-sp-begin ${canStart ? '' : 'disabled'}${startWhy ? html` aria-describedby="sw-sp-begin-why"` : ''}>
                ${TA.icon('play')}${preview ? 'Bắt đầu xem thử' : selectedQs.size === items.length ? 'Bắt đầu làm đủ 11 câu' : `Bắt đầu luyện ${selectedQs.size} câu`}
              </button>
              ${!preview && micErrorMsg ? html`<a class="btn btn--ghost" href="#/sw/speaking/${encodeURIComponent(examId)}?preview=1">${TA.icon('eye')}Xem thử đề, không ghi âm</a>` : ''}
              ${inQueue
                ? html`<a class="btn btn--ghost" href="#/sw/practice">${TA.icon('chevron-left')}Về danh sách nối tiếp</a>`
                : html`<a class="btn btn--ghost" href="#/sw">${TA.icon('chevron-left')}Quay lại thư viện</a>`}
            </div>
            ${startWhy ? html`<p class="xs muted" id="sw-sp-begin-why" data-sw-sp-begin-why>${startWhy}</p>` : ''}
          </section>`);
        if (focusSel) {
          const again = stageEl.querySelector(focusSel) || stageEl.querySelector('[data-sw-sp-begin]');
          if (again && !again.disabled) again.focus({ preventScroll: true });
        }
      }

      // Bấm lại trong lúc trình duyệt còn hỏi quyền mic (hoặc đang kiểm tra) thì dùng chung lượt đang chạy:
      // mở Recorder thứ hai sẽ để Recorder đầu không bao giờ được đóng, mic sáng mãi.
      let micInit = null;
      async function initMic() {
        if (preview) return true;
        if (micInit) return micInit;
        let ok = false;
        let settle = () => {};
        micInit = new Promise((r) => { settle = r; });
        micErrorMsg = '';
        if (recorder) {
          try { recorder.close(); } catch { /* ignore */ }
          recorder = null;
        }
        let rec = null;
        try {
          rec = new TA.swRecorder.Recorder();
          await rec.init();
          if (!alive) { rec.close(); return false; }
          recorder = rec;
          bindMic(rec);
          // Đo mức tiếng trong lúc người học nói thử, rồi tắt micro: micro chỉ bật lại khi tới RESPONSE TIME.
          const levels = [];
          const stopTick = rec.onTick((msg) => { if (msg && typeof msg.rms === 'number') levels.push(msg.rms); });
          rec.setMic(true);
          await rec.resume();
          micChecking = true;
          renderStartScreen();
          await new Promise((r) => setTimeout(r, 2500));
          stopTick();
          micChecking = false;
          if (!alive) return false;
          if (recorder === rec) rec.setMic(false);
          micQuiet = TA.swRecorder.micCheckVerdict(levels) === 'quiet';
          micReady = true;
          renderStartScreen();
          ok = true;
          return true;
        } catch (err) {
          // init() có thể hỏng sau khi đã xin được mic (AudioWorklet, AudioContext): đóng để tắt luồng mic
          if (rec) {
            try { rec.close(); } catch { /* ignore */ }
            if (recorder === rec) recorder = null;
          }
          if (!alive) return false;
          micChecking = false;
          micQuiet = false;
          micReady = false;
          micErrorMsg = (err && err.message) || 'Không mở được mic.';
          renderStartScreen();
          return false;
        } finally {
          micInit = null;
          settle(ok);
        }
      }

      // ---- Run Pack exam ----
      async function runPackExam(qs, sessionId) {
        const items = exam.data.items || [];
        const byQ = Object.fromEntries(items.map((i) => [i.q, i]));
        const firstOfTask = {};
        for (const q of qs) {
          if (!(byQ[q].task in firstOfTask)) firstOfTask[byQ[q].task] = q;
        }
        const graceS = Number(cfg.recording && cfg.recording.grace_s) || 0;
        const readingS = exam.data.custom_timing && exam.data.info_reading_s !== undefined
          ? Number(exam.data.info_reading_s)
          : Number(cfg.structure && cfg.structure.info_reading_s) || 45;
        const repeatedQ = Number(cfg.structure && cfg.structure.repeated_question) || 10;

        const playQuestionPrompt = async (item, signal) => {
          if (item.question_audio) {
            await playAudioFile(mediaUrl(examId, item.question_audio), signal);
            return;
          }
          if (item.question_text) {
            await speakText(item.question_text, signal);
          }
        };

        const runOnePackQ = async (q, signal, { skipReading = false } = {}) => {
          const item = byQ[q];
          setHeading(`Câu ${q} / 11`, TA.sw.taskLabel(item.task));
          if (clockBox) clockBox.hidden = true;
          stageEl.hidden = false;

          const guideHtml = selfStudy && TA.swSelfCheck
            ? TA.swSelfCheck.renderPracticeGuide(item, { open: true }) : '';

          if (item.task === 'read_aloud') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Read the text aloud</p>
                <div class="sw-passage" lang="en">${item.reference_text || ''}</div>
                ${guideHtml}
              </section>`);
          } else if (item.task === 'describe_picture') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card sw-prompt-card--center">
                <p class="xs muted">Describe the picture</p>
                <img class="sw-sp-picture" src="${mediaUrl(examId, item.image)}" alt="Tranh câu ${q}">
                ${guideHtml}
              </section>`);
          } else if (item.task === 'respond_questions') {
            const context = item.context || (byQ[5] && byQ[5].context) || '';
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                ${context ? html`<p class="sw-context" lang="en">${context}</p>` : ''}
                <p class="sw-question" lang="en" data-sw-sp-qtext>${q === firstOfTask.respond_questions && context && !item.intro_media && !skipReading ? '' : (item.question_text || '')}</p>
                ${guideHtml}
              </section>`);
            if (q === firstOfTask.respond_questions && context && !item.intro_media && !skipReading) {
              setPhase('Nghe tình huống', 'prompt');
              await speakText(context, signal);
              const qEl = stageEl.querySelector('[data-sw-sp-qtext]');
              if (qEl) qEl.textContent = item.question_text || '';
            }
          } else if (item.task === 'respond_info') {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Respond using the information provided</p>
                <div class="sw-sp-doc">${renderDocumentHtml(examId, [byQ[8], byQ[9], byQ[10]])}</div>
                ${item.question_text ? html`<p class="xs muted sw-sp-q-hint">Nghe câu hỏi (câu ${q}${q === repeatedQ ? ', nghe 2 lần' : ''}).</p>` : ''}
                ${guideHtml}
              </section>`);
            if (q === firstOfTask.respond_info && !skipReading) {
              setPhase('Đọc tài liệu', 'prep');
              await countdown(readingS, signal);
            }
          } else {
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-prompt-card">
                <p class="xs muted">Express an opinion</p>
                <p class="sw-question" lang="en">${item.question_text || ''}</p>
                ${guideHtml}
              </section>`);
          }

          setPhase('Nghe đề', 'prompt');
          if (item.intro_media) await playAudioFile(mediaUrl(examId, item.intro_media), signal);
          if (['respond_questions', 'respond_info', 'express_opinion'].includes(item.task)) {
            await playQuestionPrompt(item, signal);
            if (q === repeatedQ) await playQuestionPrompt(item, signal);
          }

          if (Number(item.prep_s) > 0) {
            setPhase('Chuẩn bị', 'prep');
            await countdown(item.prep_s, signal);
          }
          return runResponseWindow({ q, respS: Number(item.resp_s), graceS, sessionId, signal });
        };

        const uploads = [];
        let lastTask = null;
        for (const q of qs) {
          if (!alive) return null;
          const task = byQ[q].task;
          if (withDirections && task !== lastTask) {
            const ctrl = new AbortController();
            activeAbort = ctrl;
            const d = directionsFor(task, items.filter((i) => i.task === task), readingS);
            setHeading('TOEIC Speaking', TA.sw.taskLabel(task));
            setPhase('Hướng dẫn', 'idle');
            if (clockBox) clockBox.hidden = true;
            stageEl.hidden = false;
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack sw-directions" lang="en">
                <h2>${d.title}</h2>
                <p><strong>Directions:</strong> ${d.text}</p>
                ${d.vi ? html`<details lang="vi" class="sw-directions__vi"><summary>Xem bản tiếng Việt</summary><p>${d.vi}</p></details>` : ''}
                <div class="row-wrap" lang="vi">
                  <button type="button" class="btn btn--sm" data-sw-sp-skip-dir>Bỏ qua hướng dẫn</button>
                </div>
              </section>`);
            const skipBtn = stageEl.querySelector('[data-sw-sp-skip-dir]');
            if (skipBtn) skipBtn.addEventListener('click', () => ctrl.abort(), { once: true });
            try {
              await speakText(`${d.title}. Directions: ${d.text}`, ctrl.signal);
            } catch (err) {
              if (!err || err.name !== 'AbortError') throw err;
              if (!alive) return null;
            } finally {
              activeAbort = null;
            }
          }
          lastTask = task;

          let skipReading = false;
          for (;;) {
            if (!alive) return null;
            const ctrl = new AbortController();
            activeAbort = ctrl;
            if (redoBtn) redoBtn.hidden = false;
            try {
              const res = await runOnePackQ(q, ctrl.signal, { skipReading });
              activeAbort = null;
              if (res.problem && !noRedo) {
                res.upload.catch(() => {});
                const again = await askRedo(q, res.problem);
                if (again) {
                  await res.upload.catch(() => {});
                  skipReading = true;
                  continue;
                }
              }
              uploads.push(res.upload);
              break;
            } catch (err) {
              activeAbort = null;
              if (!alive) return null;
              if (!err || err.name !== 'AbortError') throw err;
              if (recorder) recorder.setMic(false);
              stopAudio();
              skipReading = true;
              setPhase('Tạm dừng', 'idle');
              setNote(`Đã huỷ câu ${q}. Bấm "Làm lại câu ${q}" để ghi lại từ đầu.`);
              stageEl.hidden = false;
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack sw-redo-card">
                  <h2 class="card__title">Đã tạm dừng ở câu ${q}</h2>
                  <p class="small muted">Bấm nút dưới để làm lại câu ${q}.</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-resume>${TA.icon('play')}Làm lại câu ${q}</button>
                  </div>
                </section>`);
              await new Promise((resolve) => {
                const btn = stageEl.querySelector('[data-sw-sp-resume]');
                if (btn) btn.addEventListener('click', resolve, { once: true });
                else resolve();
              });
              setNote('');
            }
          }
        }
        return uploads;
      }

      // ---- Run Video exam ----
      async function runVideoExam(qs, sessionId) {
        const allItems = exam.data.items || [];
        const items = allItems.filter((i) => qs.includes(i.q));
        const graceS = Number(cfg.recording && cfg.recording.grace_s) || 0;
        const readingS = Number(cfg.structure && cfg.structure.info_reading_s) || 45;
        const readingPlan = singleQuestionReadingPlan(allItems, qs, readingS);

        if (videoWrap) videoWrap.hidden = false;
        if (stageEl) stageEl.hidden = true;
        if (muteToggleBtn) muteToggleBtn.hidden = false;
        if (videoEl) {
          videoEl.controls = false;
          if (!videoEl.getAttribute('src')) videoEl.src = videoUrl(examId);
        }

        const mask = exam.data.timer_mask || null;
        overlayClock = !mask;
        if (mask && timerMask) {
          timerMask.hidden = false;
          const placeMask = () => placeOverVideo(timerMask, videoEl, mask);
          placeMask();
          window.addEventListener('resize', placeMask);
          cleanups.push(() => window.removeEventListener('resize', placeMask));
        }

        const uploads = [];
        for (const item of items) {
          if (!alive) return null;
          const readFirst = Boolean(readingPlan && item.q === readingPlan.targetQ);
          // Luyện lẻ câu 9–10: đọc tài liệu một lần từ khung Q8 (tắt tiếng); làm lại câu thì không chờ lại 45 giây.
          let readDone = false;
          for (;;) {
            if (!alive) return null;
            const ctrl = new AbortController();
            activeAbort = ctrl;
            if (redoBtn) redoBtn.hidden = false;
            try {
              const q = item.q;
              currentTask = item.task;
              currentQ = q;
              setHeading(`Câu ${q} / 11`, TA.sw.taskLabel(item.task));
              setPhase('Xem đề', 'prompt');
              setVideoClockVisible(false);
              if (videoWrap) videoWrap.hidden = false;
              if (stageEl) {
                if (selfStudy && TA.swSelfCheck) {
                  stageEl.hidden = false;
                  stageEl.innerHTML = String(TA.swSelfCheck.renderPracticeGuide(item, { timingItem: item, open: false }));
                } else {
                  stageEl.hidden = true;
                }
              }

              if (readFirst && !readDone && readingPlan && readingPlan.frameAt != null) {
                await seekVideo(readingPlan.frameAt, ctrl.signal);
                if (videoEl) {
                  videoEl.pause();
                  videoEl.muted = true;
                }
                setPhase('Đọc tài liệu', 'reading');
                setVideoClockVisible(true);
                await countdown(readingPlan.readingS, ctrl.signal);
                setVideoClockVisible(false);
                readDone = true;
                setPhase('Xem đề', 'prompt');
              }

              const playSegs = sanitizePlaySegments(item);
              const lastIdx = playSegs.length - 1;
              let prepDone = false;
              for (let i = 0; i <= lastIdx; i++) {
                const seg = playSegs[i];
                const inSeg = (m) => typeof m === 'number' && m >= seg[0] - 1e-6 && m < seg[1];
                if (q === 8 && inSeg(item.reading_video_start)) {
                  await playVideoWithCountdown(seg, item.reading_video_start, readingS,
                    { label: 'Đọc tài liệu', kind: 'reading' }, ctrl.signal);
                  setPhase('Xem đề', 'prompt');
                  setVideoClockVisible(false);
                } else if (i === lastIdx && Number(item.prep_s) > 0 && inSeg(item.prep_video_start)) {
                  await playVideoWithCountdown(seg, item.prep_video_start, Number(item.prep_s),
                    { label: 'Chuẩn bị', kind: 'prep' }, ctrl.signal);
                  prepDone = true;
                } else {
                  syncVideoMute();
                  await playVideoSegment(seg[0], seg[1], ctrl.signal);
                }
              }

              if (Number(item.prep_s) > 0 && !prepDone) {
                if (videoEl) {
                  videoEl.pause();
                  videoEl.muted = true;
                }
                setPhase('Chuẩn bị', 'prep');
                setVideoClockVisible(true);
                await countdown(Number(item.prep_s), ctrl.signal);
              }

              const res = await runResponseWindow({ q, respS: Number(item.resp_s), graceS, sessionId, signal: ctrl.signal });
              activeAbort = null;
              if (res.problem && !noRedo) {
                res.upload.catch(() => {});
                const again = await askRedo(q, res.problem);
                if (again) {
                  await res.upload.catch(() => {});
                  continue;
                }
              }
              uploads.push(res.upload);
              break;
            } catch (err) {
              activeAbort = null;
              if (!alive) return null;
              if (!err || err.name !== 'AbortError') throw err;
              if (recorder) recorder.setMic(false);
              if (videoEl) videoEl.pause();
              setVideoClockVisible(false);
              setPhase('Tạm dừng', 'idle');
              if (videoWrap) videoWrap.hidden = true;
              stageEl.hidden = false;
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack sw-redo-card">
                  <h2 class="card__title">Đã tạm dừng ở câu ${item.q}</h2>
                  <p class="small muted">Bấm nút dưới để phát lại đề và ghi lại câu ${item.q} từ đầu.</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-resume>${TA.icon('play')}Làm lại câu ${item.q}</button>
                  </div>
                </section>`);
              await new Promise((resolve) => {
                const btn = stageEl.querySelector('[data-sw-sp-resume]');
                if (btn) btn.addEventListener('click', resolve, { once: true });
                else resolve();
              });
            }
          }
        }
        return uploads;
      }

      // ---- Begin Flow ----
      async function startExam() {
        if (runState !== 'ready' || !exam || !cfg) return;
        const qs = [...selectedQs].sort((a, b) => a - b);
        if (!qs.length) return;
        const allQs = (exam.data.items || []).map((i) => i.q);
        const isPractice = qs.length < allQs.length;
        // Chặn lần bấm thứ hai trong lúc chờ mic và tạo phiên (bấm đúp từng có thể chạy hai lượt).
        runState = 'starting';

        if (!preview) {
          if (!recorder) {
            const ok = await initMic();
            if (!ok) {
              if (alive && runState === 'starting') runState = 'ready';
              return;
            }
          }
          recorder.setMic(false);
          await recorder.resume();
        }

        runState = 'running';
        renderTargetsBar();
        let sessionId = null;
        try {
          if (!preview) {
            const created = await TA.sw.api.post('/sessions', {
              exam_id: examId,
              questions: isPractice ? qs : null,
            });
            if (!alive) return;
            sessionId = created.session_id;
            activeSessionId = sessionId;
            uploadsStarted = 0;
            if (TA.activeVocab && targets.length) {
              TA.activeVocab.saveForSession('speaking', sessionId, targets);
            }
          }

          const uploads = exam.kind === 'video'
            ? await runVideoExam(qs, sessionId)
            : await runPackExam(qs, sessionId);
          if (!alive || !uploads) return;

          runState = 'saving';
          renderTargetsBar();
          if (redoBtn) redoBtn.hidden = true;
          if (muteToggleBtn) muteToggleBtn.hidden = true;
          if (videoWrap) videoWrap.hidden = true;
          if (clockBox) clockBox.hidden = true;
          setVideoClockVisible(false);
          setHeading(exam.title, preview ? 'Xem thử hoàn tất' : 'Đang lưu bài nói…');
          setPhase(preview ? 'Xong' : 'Đang lưu', 'idle');

          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack">
              <h2 class="card__title">${preview ? 'Đã xem thử xong' : 'Đang lưu các bản ghi âm…'}</h2>
              <p class="small muted">${preview ? 'Chỗ bắt đầu từng câu và đồng hồ đã chạy trọn vòng.' : 'Đừng đóng trang cho tới khi các câu tải lên xong.'}</p>
              ${preview ? html`<div class="row-wrap"><a class="btn btn--primary btn--sm" href="#/sw">Về Nói &amp; Viết</a></div>` : ''}
            </section>`);

          const settled = await Promise.allSettled(uploads);
          if (!alive) return;
          if (preview) {
            runState = 'done';
            return;
          }

          // Câu tải lên lỗi: bản ghi đã lưu tạm vào IndexedDB (P0-3) nên tải lại trang không mất; cho thử tải lại ngay tại đây.
          let pending = uploads.filter((_, i) => settled[i].status === 'rejected');
          let lastErr = (settled.find((r) => r.status === 'rejected') || {}).reason;
          if (pending.length && recorder) {
            try { recorder.close(); } catch { /* ignore */ }
            recorder = null; // đã ghi xong: tắt mic trong lúc chờ tải lại
          }
          while (pending.length) {
            runState = 'error';
            renderTargetsBar();
            const why = lastErr && (lastErr.userMessage || lastErr.message);
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack" role="alert">
                <h2 class="card__title sw-error-text">${TA.icon('alert')}Có ${pending.length} câu chưa tải lên được</h2>
                <p class="small">Bản ghi đã được <strong>lưu tạm trên máy</strong> — tải lại trang cũng không mất. Nhịp chạy lại thì các câu này tự tải lên; muốn làm sau thì rời phòng, mở lại và khôi phục từ khung ở đầu trang.</p>
                <p class="small muted">Kiểm tra Nhịp còn mở không (bấm biểu tượng <strong>Nhịp TOEIC</strong> để mở lại).${why ? ` Lỗi: ${why}` : ''}</p>
                <div class="row-wrap">
                  <button type="button" class="btn btn--primary btn--sm" data-sw-sp-retry-upload>${TA.icon('repeat')}Thử tải lại</button>
                  <a class="btn btn--ghost btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>
                </div>
              </section>`);
            await waitRetry(stageEl.querySelector('[data-sw-sp-retry-upload]'), lastErr);
            if (!alive) return;
            runState = 'saving';
            renderTargetsBar();
            stageEl.innerHTML = String(html`
              <section class="card card--roomy stack">
                <h2 class="card__title">Đang tải lại ${pending.length} câu…</h2>
                <p class="small muted">Đừng đóng trang cho tới khi các câu tải lên xong.</p>
              </section>`);
            const again = await Promise.allSettled(pending.map((p) => (
              typeof p.retry === 'function' ? p.retry() : Promise.reject(new Error('Không còn bản ghi để tải lại.'))
            )));
            if (!alive) return;
            again.forEach((r, i) => { if (r.status === 'fulfilled') unsent.delete(pending[i].q); });
            lastErr = (again.find((r) => r.status === 'rejected') || {}).reason;
            pending = pending.filter((_, i) => again[i].status === 'rejected');
          }

          // Nộp lỗi thoáng qua (bộ máy khởi động lại, 5xx, mất kết nối): bản ghi đã nằm trên máy, cho nộp lại.
          if (recorder) { recorder.close(); recorder = null; }
          for (;;) {
            try {
              await TA.sw.api.post(`/sessions/${encodeURIComponent(sessionId)}/finish`, {});
              break;
            } catch (err) {
              if (!alive) return;
              if (err && err.status && err.status < 500) throw err;
              runState = 'error';
              setHeading(exam.title, 'Chưa nộp được bài nói');
              setPhase('Chưa nộp', 'timeup');
              const why = err && (err.userMessage || err.message);
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack" role="alert">
                  <h2 class="card__title sw-error-text">${TA.icon('alert')}Chưa nộp được bài Speaking</h2>
                  <p class="small">Các câu đã tải lên đủ và đang lưu trên máy. Kiểm tra Nhịp còn mở không (bấm biểu tượng <strong>Nhịp TOEIC</strong> để mở lại): Nhịp chạy lại thì bài tự nộp.${why ? ` Lỗi: ${why}` : ''}</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-sp-retry-finish>${TA.icon('repeat')}Thử nộp lại</button>
                    <a class="btn btn--ghost btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>
                  </div>
                </section>`);
              await waitRetry(stageEl.querySelector('[data-sw-sp-retry-finish]'), err);
              if (!alive) return;
              runState = 'saving';
              setHeading(exam.title, 'Đang nộp bài nói…');
              setPhase('Đang lưu', 'idle');
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack">
                  <h2 class="card__title">Đang nộp bài…</h2>
                </section>`);
            }
          }
          if (!alive) return;
          runState = 'done';
          if (recorder) { recorder.close(); recorder = null; }
          const reviewPath = `/sw/review/${encodeURIComponent(sessionId)}`;
          if (inQueue && TA.swQueueUi.finish({ examId, sessionId, stageEl, reviewHref: reviewPath })) {
            setHeading(exam.title, 'Đã nộp bài nói');
            setPhase('Đã nộp', 'idle');
            if (micLabel) micLabel.textContent = 'Mic đã tắt';
            TA.ui.toast('Đã nộp bài Speaking.');
            return;
          }
          TA.ui.toast('Đã nộp bài Speaking. Đang chuyển sang màn xem lại và phân tích.');
          TA.router.navigate(reviewPath, { replace: true });
        } catch (err) {
          if (!alive) return;
          runState = 'error';
          // Phiên dừng hẳn: tắt mic (không để đèn ghi âm của trình duyệt sáng mãi ở màn lỗi).
          if (recorder) {
            try { recorder.close(); } catch { /* ignore */ }
            recorder = null;
          }
          renderTargetsBar();
          if (videoWrap) videoWrap.hidden = true;
          if (clockBox) clockBox.hidden = true;
          if (redoBtn) redoBtn.hidden = true;
          if (muteToggleBtn) muteToggleBtn.hidden = true;
          setVideoClockVisible(false);
          setNote('');
          setPhase('Lỗi', 'timeup');
          if (subEl) subEl.textContent = 'Phiên Speaking đã dừng';
          // Chưa tạo được phiên: cho thử lại từ màn bắt đầu. Đã có câu tải lên: mở bài làm để xem các bản ghi đó.
          const canRestart = !sessionId && !preview;
          const hasRecordings = Boolean(sessionId) && uploadsStarted > 0;
          stageEl.hidden = false;
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Không tiếp tục được phiên Speaking</h2>
              <p class="small">${(err && (err.userMessage || err.message)) || String(err)}</p>
              ${TA.sw.engineInstallHint(err && (err.userMessage || err.message)) ? html`<p class="small muted">${TA.sw.engineInstallHint(err && (err.userMessage || err.message))}</p>` : ''}
              <div class="row-wrap">
                ${canRestart ? html`<button type="button" class="btn btn--primary btn--sm" data-sw-sp-restart>${TA.icon('repeat')}Thử lại</button>` : ''}
                ${hasRecordings ? html`<a class="btn btn--sm" href="#/sw/review/${encodeURIComponent(sessionId)}">Mở bài làm</a>` : ''}
                <a class="btn ${canRestart ? 'btn--ghost' : 'btn--primary'} btn--sm" href="#/sw">Về Nói &amp; Viết</a>
              </div>
            </section>`);
        }
      }

      // ---- Events ----
      ctx.on('click', '[data-sw-sp-init-mic]', () => initMic());
      ctx.on('click', '[data-sw-queue-skip]', () => { if (inQueue) TA.swQueueUi.skip(examId, 'Không tải được đề'); });
      ctx.on('click', '[data-sw-sp-begin]', () => startExam());
      ctx.on('click', '[data-sw-sp-restart]', () => {
        if (runState !== 'error' || !exam || !cfg) return;
        runState = 'ready';
        renderTargetsBar();
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-sp-redo-current]', async () => {
        if (!activeAbort) return;
        const ok = await TA.ui.confirm({ title: 'Làm lại câu này?', message: 'Phần đang ghi của câu này sẽ bị bỏ.', confirmLabel: 'Làm lại', danger: true });
        if (ok && activeAbort) activeAbort.abort();
      });

      ctx.on('change', '[data-sw-sp-self]', (e, input) => {
        selfStudy = Boolean(input.checked);
      });

      ctx.on('change', '[data-sw-sp-directions]', (e, input) => {
        withDirections = Boolean(input.checked);
      });

      ctx.on('change', '[data-sw-sp-mute-visual]', (e, input) => {
        muteVisualTasks = Boolean(input.checked);
        syncVideoMute();
      });

      ctx.on('click', '[data-sw-sp-mute-toggle]', () => {
        userMuted = !userMuted;
        syncVideoMute();
      });

      ctx.on('click', '[data-sw-sp-q]', (e, btn) => {
        const q = Number(btn.dataset.swSpQ);
        if (!Number.isInteger(q)) return;
        if (selectedQs.has(q)) selectedQs.delete(q);
        else selectedQs.add(q);
        renderStartScreen();
      });

      ctx.on('click', '[data-sw-sp-pick-all]', () => {
        selectedQs = new Set((exam && exam.data && exam.data.items ? exam.data.items : []).map((i) => i.q));
        renderStartScreen();
      });

      ctx.on('click', '[data-sw-sp-pick-clear]', () => {
        selectedQs = new Set();
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-targets-shuffle]', () => {
        if (runState !== 'ready' || !TA.activeVocab) return;
        targetSeed += 1;
        const st = TA.store && TA.store.get ? TA.store.get() : ctx.state;
        targets = TA.activeVocab.pick(st, { limit: 3, seed: targetSeed });
        renderTargetsBar();
      });
      ctx.on('click', '[data-sw-targets-toggle]', () => {
        targetsCollapsed = !targetsCollapsed;
        renderTargetsBar();
      });

      // ---- Load exam & config ----
      Promise.all([
        TA.sw.api.get('/exam', { query: { id: examId } }),
        TA.sw.api.get('/config'),
      ]).then(([examData, configData]) => {
        if (!alive) return;
        if (!examData || examData.kind === 'writing') {
          throw new Error('Đề này là đề Writing, hãy mở ở phòng luyện Writing.');
        }
        exam = examData;
        cfg = configData || { structure: { info_reading_s: 45, repeated_question: 10 }, recording: { grace_s: 0.5 } };
        const allQs = (exam.data.items || []).map((i) => i.q);
        const picked = TA.sw.parseQuestionsParam(ctx.query && ctx.query.q, allQs);
        selectedQs = new Set(picked || allQs);

        if (exam.kind === 'video') {
          if (videoEl) {
            videoEl.src = videoUrl(examId);
            const onResize = () => {
              if (videoClock && !videoClock.hidden) placeOverVideo(videoClock, videoEl, CLOCK_RECT);
              const mask = exam && exam.data && exam.data.timer_mask;
              if (mask && timerMask && !timerMask.hidden) placeOverVideo(timerMask, videoEl, mask);
            };
            videoEl.addEventListener('loadedmetadata', onResize);
            window.addEventListener('resize', onResize);
            let ro = null;
            if (typeof ResizeObserver === 'function' && videoWrap) {
              ro = new ResizeObserver(onResize);
              ro.observe(videoWrap);
            }
            cleanups.push(() => {
              videoEl.removeEventListener('loadedmetadata', onResize);
              window.removeEventListener('resize', onResize);
              if (ro) ro.disconnect();
            });
          }
          // Cân bằng âm lượng video nền (không chặn màn sẵn sàng)
          TA.sw.api.get('/exam/loudness', { query: { id: examId } }).then((res) => {
            if (!alive || !res || res.prompt_dbfs == null || !videoEl) return;
            const level = Number(res.prompt_dbfs);
            if (!Number.isFinite(level)) return;
            videoEl.volume = Math.min(1, 10 ** ((TARGET_DBFS - level) / 20));
            const heard = Math.min(level, TARGET_DBFS);
            beepLevel = Math.max(0.05, Math.min(0.4, Math.SQRT2 * 10 ** ((heard + 3) / 20)));
          }).catch(() => {});
        }

        document.title = `${exam.title} · Phòng luyện Speaking · Nhịp TOEIC`;
        runState = 'ready';
        if (preview) {
          if (micLabel) micLabel.textContent = 'Xem thử (không ghi âm)';
        }
        renderTargetsBar();
        renderStartScreen();
      }).catch((err) => {
        if (!alive) return;
        runState = 'error';
        renderTargetsBar();
        setPhase('Lỗi', 'timeup');
        if (subEl) subEl.textContent = 'Không tải được đề';
        if (stageEl) {
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Không tải được đề Speaking</h2>
              <p class="small">${(err && (err.userMessage || err.message)) || 'Không tìm thấy đề.'}</p>
              <div class="row-wrap">
                ${inQueue ? TA.swQueueUi.errorActions() : html`<a class="btn btn--primary btn--sm" href="#/sw">Về Nói &amp; Viết</a>`}
              </div>
            </section>`);
        }
      });
    },
  });

  /**
   * GY-NV-5: lý do nút Bắt đầu đang mờ ('' = bấm được). Hiện ngay dưới nút để người học khỏi phải tìm ở khối khác.
   */
  function startBlockReason({ preview = false, micReady = false, micChecking = false, micErrorMsg = '', selected = 0 } = {}) {
    if (!selected) return 'Chưa chọn câu nào. Chọn ít nhất một câu ở khung chọn câu.';
    if (preview || micReady) return '';
    if (micChecking) return 'Đang kiểm tra mic, chờ một chút.';
    if (micErrorMsg) return 'Chưa mở được mic. Bạn vẫn xem được đề bằng nút “Xem thử đề, không ghi âm”.';
    return 'Chưa bật mic. Bấm “Cho phép & kiểm tra mic” ở trên.';
  }

  TA.swSpeaking = {
    shouldMuteVideo,
    muteButtonState,
    sanitizePlaySegments,
    singleQuestionReadingPlan,
  };

  TA.swSpeakingPractice = {
    startBlockReason,
    directionsFor,
    mediaUrl,
    videoUrl,
    uploadSpeakingItem,
  };
})(window.TA);
