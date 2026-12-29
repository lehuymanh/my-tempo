/** Trang đánh mốc video trực quan (#/sw/marker/:id): timeline, khung che đồng hồ, tách đề, hoàn tác/làm lại và tự lưu. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const SAVE_DELAY_MS = 700;
  const SAVE_RETRY_MS = 5000;
  const DRAFT_PREFIX = 'nhip-sw-marker-draft:';
  const NEED_ALL_TEXT = 'Nhịp cần một video có đủ 11 câu mới lưu được vào đề. Video chỉ có một phần của đề thì chưa luyện riêng được.';
  const SPLIT_POLL_MS = 1000;
  const NUDGE_S = 0.5;
  const SEEK_STEPS = [-5, -1, -0.5, -0.1, 0.1, 0.5, 1, 5];

  const CODE_TO_Q = {
    Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4, Digit5: 5,
    Digit6: 6, Digit7: 7, Digit8: 8, Digit9: 9, Digit0: 10, Minus: 11,
  };
  const KEY_TO_Q = {
    1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 0: 10, '-': 11,
  };
  const PLAY_START_KEYS = new Set(['[', '{', 'ư', 'Ư']);
  const PLAY_END_KEYS = new Set([']', '}', 'ơ', 'Ơ']);
  const CONTROL_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit']);

  const TEXT_LABELS = {
    reference_text: 'Đoạn văn cần đọc (câu 1–2)',
    question_text: 'Nội dung câu hỏi (chữ)',
    context: 'Tình huống (câu 5–7)',
    document_text: 'Chữ trong tài liệu (câu 8–10)',
    sample_answer_text: 'Trả lời mẫu (chữ)',
  };

  function pct(t, t0, span) {
    if (!span || span <= 0) return '0%';
    const v = Math.max(0, Math.min(100, ((t - t0) / span) * 100));
    return `${v.toFixed(3)}%`;
  }

  function fmtStep(v) {
    const abs = Math.abs(v);
    const num = abs < 1 ? abs.toFixed(1).replace('.', ',') : String(abs);
    return `${v < 0 ? '−' : '+'}${num}s`;
  }

  function contentRect(video) {
    const box = video.getBoundingClientRect();
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    if (!box.width || !box.height) return { left: 0, top: 0, width: 0, height: 0 };
    const scale = Math.min(box.width / vw, box.height / vh);
    const w = vw * scale;
    const h = vh * scale;
    return {
      left: (box.width - w) / 2,
      top: (box.height - h) / 2,
      width: w,
      height: h,
    };
  }

  function placeOverVideo(el, video, mask) {
    if (!el || !video || !mask) return;
    const r = contentRect(video);
    if (!r.width || !r.height) return;
    el.style.left = `${video.offsetLeft + r.left + mask.x * r.width}px`;
    el.style.top = `${video.offsetTop + r.top + mask.y * r.height}px`;
    el.style.width = `${mask.w * r.width}px`;
    el.style.height = `${mask.h * r.height}px`;
  }

  function isTextField(target) {
    if (!target || !target.tagName) return false;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
    return target.tagName === 'INPUT' && !CONTROL_INPUTS.has(target.type);
  }

  function isControl(t) {
    return Boolean(t && t.tagName && (t.tagName === 'BUTTON' || t.tagName === 'A' || t.tagName === 'SUMMARY' ||
      (t.tagName === 'INPUT' && CONTROL_INPUTS.has(t.type))));
  }

  // Enter trên nút luôn là bấm nút. Space chỉ là bấm nút khi người học đang đi bằng bàn phím (đã Tab tới nút);
  // nút chỉ còn con trỏ sau cú bấm chuột (hoặc do trang đưa con trỏ về sau khi vẽ lại) thì Space là phím tắt phát/dừng video.
  function isControlActivation(ev, keyboardNav) {
    if (!isControl(ev.target)) return false;
    if (ev.key === 'Enter' || ev.code === 'Enter') return true;
    return (ev.code === 'Space' || ev.key === ' ') && Boolean(keyboardNav);
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Đánh dấu chỗ bắt đầu câu</span>
      </nav>
      <section class="card card--roomy sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để đánh dấu chỗ bắt đầu câu</h1>
        <p class="small muted">Trang này cần máy chủ cục bộ của Nhịp để phát video, gợi ý chỗ bắt đầu từng câu và lưu lại.</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell(examId) {
    const encId = encodeURIComponent(examId || '');
    return html`
      <div class="sw-mk-page" data-mk-page>
        <nav class="crumbs" aria-label="Đường dẫn">
          <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Đánh dấu chỗ bắt đầu câu</span>
        </nav>

        <header class="card card--pad-sm sw-mk-head">
          <div class="sw-mk-head__main">
            <div class="sw-mk-head__title-row">
              <h1 class="sw-mk-head__title" data-mk-heading>Đánh dấu chỗ bắt đầu câu</h1>
              <span class="chip chip--outline" data-mk-save-status role="status" aria-live="polite">Đang tải…</span>
            </div>
            <div class="sw-mk-head__fields">
              <div class="sw-mk-title-field">
                <label class="sr-only" for="mk-exam-title">Tên đề video</label>
                <input id="mk-exam-title" type="text" class="input input--sm" maxlength="120" autocomplete="off" placeholder="Tên đề…" data-mk-title>
              </div>
              <label class="check sw-mk-custom-check">
                <input type="checkbox" data-mk-custom>
                <span class="small">Tuỳ chỉnh thời gian chuẩn bị/trả lời</span>
              </label>
            </div>
            <p class="xs muted sw-mk-need" data-mk-need>${NEED_ALL_TEXT}</p>
            <div class="xs sw-mk-restore" data-mk-restore role="status" aria-live="polite"></div>
          </div>
          <div class="row-wrap sw-mk-head__actions">
            <button type="button" class="btn btn--ghost btn--sm" data-mk-undo disabled title="Hoàn tác (Ctrl+Z)">${TA.icon('undo')}Hoàn tác</button>
            <button type="button" class="btn btn--ghost btn--sm" data-mk-redo disabled title="Làm lại (Ctrl+Y)">${TA.icon('repeat')}Làm lại</button>
            <button type="button" class="btn btn--primary btn--sm" data-mk-save disabled>${TA.icon('check')}Lưu ngay</button>
            <a class="btn btn--sm" tabindex="-1" data-mk-preview aria-disabled="true">${TA.icon('eye')}Xem thử</a>
            <a class="btn btn--sm" tabindex="-1" data-mk-take aria-disabled="true">${TA.icon('play')}Làm bài</a>
            <button type="button" class="btn btn--sm" data-mk-export>${TA.icon('download')}Xuất gói đề</button>
            <a class="btn btn--ghost btn--sm" href="#/sw">${TA.icon('chevron-left')}Về thư viện</a>
          </div>
        </header>

        <div class="sw-mk-layout">
          <section class="sw-mk-media">
            <div class="card card--pad-sm sw-mk-stage">
              <div class="sw-mk-video-wrap" data-mk-video-wrap>
                <video class="sw-mk-video" controls playsinline preload="metadata" data-mk-video></video>
                <div class="sw-mk-mask-rect" data-mk-mask-rect hidden></div>
                <div class="sw-mk-mask-draw" data-mk-mask-draw hidden></div>
              </div>

              <div class="sw-mk-transport">
                <span class="sw-mk-clock num" data-mk-clock>0:00.0</span>
                <div class="row-wrap sw-mk-seek-row">
                  ${SEEK_STEPS.slice(0, 4).map((d) => html`
                    <button type="button" class="btn btn--ghost btn--sm" data-mk-seek="${d}">${fmtStep(d)}</button>`)}
                  <button type="button" class="btn btn--primary btn--sm" data-mk-playpause>${TA.icon('play')}Phát</button>
                  ${SEEK_STEPS.slice(4).map((d) => html`
                    <button type="button" class="btn btn--ghost btn--sm" data-mk-seek="${d}">${fmtStep(d)}</button>`)}
                </div>
              </div>
            </div>

            <div class="card card--pad-sm sw-mk-video-card">
              <div class="row-wrap sw-mk-mask-bar">
                <span class="xs muted" data-mk-mask-status>Chưa che đồng hồ video.</span>
                <div class="row-wrap">
                  <button type="button" class="btn btn--sm" data-mk-mask-draw-btn>${TA.icon('sliders')}Vẽ khung che đồng hồ</button>
                  <button type="button" class="btn btn--ghost btn--danger btn--sm" data-mk-mask-clear hidden>${TA.icon('x')}Xoá khung che</button>
                </div>
              </div>

              <div class="sw-mk-timelines">
                <div class="sw-mk-tl-block">
                  <div class="xs muted sw-mk-tl-label">Toàn bộ video (bấm để tua &amp; chọn câu)</div>
                  <div class="sw-mk-tl sw-mk-tl--overview" data-mk-tl-overview></div>
                </div>
                <div class="sw-mk-tl-block">
                  <div class="xs muted sw-mk-tl-label">Phóng to câu đang chọn (kéo đầu đoạn hoặc cờ P/R để chỉnh)</div>
                  <div class="sw-mk-tl sw-mk-tl--detail" data-mk-tl-detail></div>
                </div>
              </div>

              <div class="row-wrap sw-mk-auto-bar">
                <button type="button" class="btn btn--sm" data-mk-suggest>${TA.icon('spark')}Gợi ý chỗ bắt đầu từng câu</button>
                <button type="button" class="btn btn--sm" data-mk-split>${TA.icon('layers')}Tách đề (ảnh &amp; chữ)</button>
              </div>

              <div class="sw-mk-split-progress" data-mk-split-progress hidden>
                <progress class="sw-progress" max="1" value="0" data-mk-split-bar></progress>
                <p class="xs muted" data-mk-split-step>Đang chuẩn bị tách đề…</p>
                <p class="xs muted" data-mk-split-asr role="status" hidden></p>
              </div>

              <div class="sw-mk-notes" data-mk-notes role="status" aria-live="polite"></div>

              <details class="sw-mk-help" data-mk-help>
                <summary>${TA.icon('keyboard')}Phím tắt (<kbd>?</kbd>)</summary>
                <ul class="sw-mk-shortcut-list small">
                  <li><kbd>Space</kbd> Phát / Dừng video · <kbd>←</kbd> <kbd>→</kbd> Tua ±1s · <kbd>,</kbd> <kbd>.</kbd> Tua ±0,1s</li>
                  <li><kbd>1</kbd>–<kbd>9</kbd>, <kbd>0</kbd> (Q10), <kbd>-</kbd> (Q11): Chọn câu</li>
                  <li><kbd>[</kbd> / <kbd>]</kbd> (hoặc <kbd>ư</kbd> / <kbd>ơ</kbd>): Đặt đầu / cuối Đoạn đề</li>
                  <li><kbd>A</kbd> / <kbd>Shift</kbd>+<kbd>A</kbd>: Đặt đầu / cuối Trả lời mẫu</li>
                  <li><kbd>T</kbd> / <kbd>Shift</kbd>+<kbd>T</kbd>: Đặt đầu / cuối Giáo viên chữa</li>
                  <li><kbd>P</kbd>: Đặt lúc bắt đầu đếm giờ Chuẩn bị · <kbd>R</kbd>: Đặt lúc bắt đầu đếm giờ Đọc tài liệu (Q8)</li>
                  <li><kbd>Ctrl</kbd>+<kbd>Z</kbd>: Hoàn tác · <kbd>Ctrl</kbd>+<kbd>Y</kbd>: Làm lại · <kbd>?</kbd>: Bật/tắt bảng phím tắt</li>
                </ul>
              </details>
            </div>
          </section>

          <section class="card card--pad-sm sw-mk-editor">
            <div class="sw-mk-qgrid" role="group" aria-label="Chọn câu 1 đến 11" data-mk-qgrid></div>
            <div class="sw-mk-editor-body" data-mk-editor>
              <p class="small muted">Đang tải chỗ bắt đầu từng câu…</p>
            </div>
            <div class="sw-mk-errors" data-mk-errors role="status" aria-live="polite" hidden></div>
          </section>
        </div>
      </div>`;
  }

  TA.registry.page({
    id: 'sw-marker',
    path: '/sw/marker/:id',
    title: 'Đánh dấu chỗ bắt đầu câu',
    render(ctx) {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell(ctx.params.id || '');
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const M = TA.swMarker;
      const examId = ctx.params.id || '';
      const $ = (sel) => root.querySelector(sel);

      const video = $('[data-mk-video]');
      const titleInput = $('[data-mk-title]');
      const customCheck = $('[data-mk-custom]');
      const saveStatusEl = $('[data-mk-save-status]');
      const undoBtn = $('[data-mk-undo]');
      const redoBtn = $('[data-mk-redo]');
      const saveBtn = $('[data-mk-save]');
      const previewLink = $('[data-mk-preview]');
      const takeLink = $('[data-mk-take]');
      const maskRect = $('[data-mk-mask-rect]');
      const maskDraw = $('[data-mk-mask-draw]');
      const maskStatus = $('[data-mk-mask-status]');
      const maskClearBtn = $('[data-mk-mask-clear]');
      const clockEl = $('[data-mk-clock]');
      const playPauseBtn = $('[data-mk-playpause]');
      const overviewBox = $('[data-mk-tl-overview]');
      const detailBox = $('[data-mk-tl-detail]');
      const suggestBtn = $('[data-mk-suggest]');
      const splitBtn = $('[data-mk-split]');
      const splitProgBox = $('[data-mk-split-progress]');
      const splitBar = $('[data-mk-split-bar]');
      const splitStep = $('[data-mk-split-step]');
      const splitAsrEl = $('[data-mk-split-asr]');
      const notesBox = $('[data-mk-notes]');
      const helpDetails = $('[data-mk-help]');
      const qGridEl = $('[data-mk-qgrid]');
      const editorEl = $('[data-mk-editor]');
      const errorsBox = $('[data-mk-errors]');
      const headingEl = $('[data-mk-heading]');
      const needEl = $('[data-mk-need]');
      const restoreEl = $('[data-mk-restore]');
      const takeHref = `#/sw/speaking/${encodeURIComponent(examId)}`;

      let alive = true;
      let structure = M.DEFAULT_STRUCTURE;
      let draft = M.createDraft(structure, null, examId);
      let videoName = '';
      let currentQ = 1;
      let dirty = false;
      let savedExists = false;
      let base = {};   // ảnh, chữ, tên ở lần cuối trang đọc hoặc ghi tệp (để nhận phần tệp có thêm khi tự lưu)
      let saveTimer = null;
      let saveSeq = 0;
      let keyboardNav = false;   // người học đang đi bằng bàn phím (đã Tab) hay bằng chuột
      let notesOwner = '';       // dòng trong khung ghi chú đang thuộc việc nào ('audition', 'mask')
      let savedSig = '';         // chữ ký của bản đang nằm trong tệp (hoặc bản trống khi chưa có tệp)
      let savedSnapshot = null;  // bản đã lưu, để "Bỏ bản dở, lấy lại bản đã lưu"
      let keptEdit = -1;         // lần sửa mà bản dở trên máy đã giữ được
      let lastAt = 0;            // dấu thời gian của bản dở mà trang này đã đọc hoặc ghi lần cuối
      let otherTabNewer = false;
      let pendingDraft = null;   // bản dở cũ chưa lấy lại vì tệp đã đổi ở nơi khác từ lúc giữ: { rec, restored }
      let existingData = null;   // tệp đã lưu lúc mở trang
      let restoreHtml = '';      // dòng "Đã lấy lại bản dở" đang hiện (để làm lại hiện lại)
      const tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      let splitTimer = null;
      let splitRunning = false;
      let suggestRunning = false;
      let detailSpan = [0, 30];
      let textBefore = null;
      let titleBefore = null;
      let activePlayAbort = null;
      let activePlayMode = null; // 'audition' | 'segment' | null
      let frameCheckSeq = 0;
      let fullFrameCache = {}; // q -> boolean
      const frameStamp = {};
      const pending = {}; // kind -> startTime
      const history = M.createHistory(200);

      const currentVideoTime = () => M.roundTime(video ? video.currentTime : 0);

      // ---- Lifecycle, guard & cleanup ----
      // Bản dở đã nằm an toàn trên máy thì rời trang hay tải lại không mất mốc nào: không cần doạ
      const onBeforeUnload = (e) => {
        if (dirty && keptEdit !== editSeq) e.preventDefault();
      };
      window.addEventListener('beforeunload', onBeforeUnload);

      if (typeof ctx.guard === 'function') {
        // keepDom: nháp chỉ nằm trong trang đang mở, nên dữ liệu đổi (thêm từ, đồng bộ…) không được vẽ đè
        ctx.guard(() => (dirty && keptEdit !== editSeq ? 'Các thay đổi chỗ bắt đầu câu chưa được lưu. Bạn có chắc muốn rời trang?' : null), { keepDom: true });
      }

      // Dòng hướng dẫn chỉ sống khi việc của nó còn đang chạy: xong hay huỷ là dọn, không để dòng cũ nằm lại
      function setNote(owner, node) {
        notesOwner = owner;
        if (notesBox) notesBox.innerHTML = String(node);
      }
      function clearNote(owner) {
        if (notesOwner !== owner) return;
        notesOwner = '';
        if (notesBox) notesBox.innerHTML = '';
      }

      function stopPlayback() {
        if (activePlayAbort) {
          activePlayAbort.abort();
          activePlayAbort = null;
          activePlayMode = null;
        }
      }

      // ---- Save status & validation UI ----
      function setSaveStatus(text, tone = '') {
        if (!saveStatusEl) return;
        saveStatusEl.textContent = text;
        saveStatusEl.className = 'chip ' + (
          tone === 'ok' ? 'chip--accent'
            : tone === 'warn' ? 'chip--warn'
              : tone === 'error' ? 'chip--danger'
                : 'chip--outline'
        );
      }

      function syncActionLinks() {
        const v = M.validateDraft(draft, structure);
        const ready = savedExists && v.ok;
        for (const [el, href] of [[previewLink, `${takeHref}?preview=1`], [takeLink, takeHref]]) {
          if (!el) continue;
          // Chưa dùng được thì không có đích đến: Tab/Enter không mở được phòng luyện
          if (ready) {
            el.removeAttribute('aria-disabled');
            el.removeAttribute('tabindex');
            el.setAttribute('href', href);
          } else {
            el.setAttribute('aria-disabled', 'true');
            el.setAttribute('tabindex', '-1');
            el.removeAttribute('href');
          }
        }
      }

      function updateNeed(v) {
        if (!needEl) return;
        needEl.textContent = NEED_ALL_TEXT;
        needEl.hidden = !v || v.readyCount >= 11;
      }

      function renderProblems(errors = [], warnings = [], { errorTitle = 'Cần sửa trước khi lưu' } = {}) {
        if (!errorsBox) return;
        const errs = Array.isArray(errors) ? errors : [];
        const warns = Array.isArray(warnings) ? warnings : [];
        if (!errs.length && !warns.length) {
          errorsBox.hidden = true;
          errorsBox.innerHTML = '';
          return;
        }
        errorsBox.hidden = false;
        const ep = M.problemPreview(errs, 8);
        const wp = M.problemPreview(warns, 6);
        errorsBox.innerHTML = String(html`
          ${errs.length ? html`
            <div class="sw-mk-problem-group sw-error-text">
              <p class="xs"><strong>${errorTitle} (${errs.length}):</strong></p>
              <ul class="xs">${ep.shown.map((m) => html`<li>${m}</li>`)}${ep.more ? html`<li class="muted">và ${ep.more} mục khác (sửa các mục trên rồi kiểm lại).</li>` : ''}</ul>
            </div>` : ''}
          ${warns.length ? html`
            <div class="sw-mk-problem-group sw-warn-text">
              <p class="xs"><strong>Lưu ý (${warns.length}):</strong></p>
              <ul class="xs">${wp.shown.map((m) => html`<li>${m}</li>`)}${wp.more ? html`<li class="muted">và ${wp.more} mục khác.</li>` : ''}</ul>
            </div>` : ''}`);
      }

      function updateHistoryButtons() {
        if (undoBtn) undoBtn.disabled = !history.canUndo();
        if (redoBtn) redoBtn.disabled = !history.canRedo();
      }

      // Đếm lần sửa: một lần lưu chỉ xoá cờ "chưa lưu" khi không có bản sửa nào xen vào trong lúc yêu cầu còn chạy
      let editSeq = 0;
      function scheduleSave() {
        dirty = true;
        editSeq += 1;
        keepLocal();   // giữ ngay trên máy, không chờ lần lưu: F5 hay sập trang cũng không mất mốc
        clearTimeout(saveTimer);
        setSaveStatus('Có thay đổi…');
        saveTimer = setTimeout(() => { saveNow(); }, SAVE_DELAY_MS);
      }

      // ---- Bản dở trên máy (như phòng Writing): chưa đủ 11 câu thì không lưu được vào đề, nên giữ trong trình duyệt ----
      const localKey = () => DRAFT_PREFIX + String(examId || '');
      const draftSig = () => M.draftSignature(draft);

      function readLocal() {
        try {
          const raw = localStorage.getItem(localKey());
          if (!raw) return null;
          const rec = JSON.parse(raw);
          return rec && typeof rec === 'object' && rec.draft && typeof rec.draft === 'object' && rec.draft.items ? rec : null;
        } catch { return null; }
      }

      // Chỉ xoá bản dở do trang này ghi hoặc đã lấy về; bản mới hơn của cửa sổ khác thì để nguyên
      function dropLocal() {
        try {
          const rec = readLocal();
          if (!rec || Number(rec.at) <= lastAt) localStorage.removeItem(localKey());
        } catch { /* trình duyệt chặn: bỏ qua */ }
      }

      function storeLocalDraft() {
        try {
          if (draftSig() === savedSig) { dropLocal(); return true; }   // không có gì chưa lưu để giữ
          const prev = readLocal();
          if (prev && prev.tab !== tabId && Number(prev.at) > lastAt) {
            otherTabNewer = true;   // cửa sổ khác vừa giữ bản mới hơn: không ghi đè lặng lẽ
            return false;
          }
          const at = Math.max(Date.now(), lastAt + 1);
          localStorage.setItem(localKey(), JSON.stringify({ v: 1, tab: tabId, at, from: savedSig, base, draft }));
          lastAt = at;
          otherTabNewer = false;
          return true;
        } catch { return false; }
      }

      function keepLocal() {
        const ok = storeLocalDraft();
        keptEdit = ok ? editSeq : -1;
        return ok;
      }

      async function saveNow({ manual = false } = {}) {
        clearTimeout(saveTimer);
        saveTimer = null;
        if (!alive) return false;
        draft.title = titleInput ? titleInput.value : draft.title;
        // Ô tick là nguồn sự thật về "tuỳ chỉnh thời gian"; đổi qua setCustomTiming để số giây luôn khớp luật của bộ máy
        if (customCheck && customCheck.checked !== Boolean(draft.custom_timing)) {
          draft = M.setCustomTiming(draft, customCheck.checked, structure);
        }
        draft.video = videoName;

        const refuse = (v) => {
          const kept = keepLocal();
          if (!kept && otherTabNewer) {
            setSaveStatus('Một cửa sổ khác đang giữ bản dở mới hơn; bản ở đây chưa được giữ', 'warn');
          } else if (v.readyCount >= 11) {
            // Đủ 11 câu nhưng còn lỗi khác (vd. điểm đồng hồ sai chỗ): đừng ghi "11/11" như đã xong
            setSaveStatus(kept ? `Đang giữ bản dở trên máy (còn ${v.errors.length} lỗi)…` : `Chưa lưu: còn ${v.errors.length} lỗi cần sửa`, 'warn');
          } else {
            setSaveStatus(kept ? `Đang giữ bản dở trên máy (${v.readyCount}/11 câu)…` : `Chưa lưu (${v.readyCount}/11 câu)`, 'warn');
          }
          renderProblems(v.errors, v.warnings);
          updateNeed(v);
          syncActionLinks();
          if (manual && TA.ui) TA.ui.toast(v.errors[0] || 'Chỗ bắt đầu câu chưa hợp lệ để lưu.', { type: 'error' });
          return false;
        };
        // Bản trống như lúc mở (chưa có tệp, người học bỏ bản dở): không có gì để lưu, cũng không phải lỗi
        if (!manual && !savedExists && draftSig() === savedSig) {
          dirty = false;
          keepLocal();
          setSaveStatus('Chưa có chỗ bắt đầu câu', 'warn');
          renderProblems([], []);
          updateNeed(M.validateDraft(draft, structure));
          return false;
        }
        let v = M.validateDraft(draft, structure);
        if (!v.ok) return refuse(v);

        const seq = ++saveSeq;
        const editsAtStart = editSeq;
        let sentBase = null;
        let prevBase = base;
        setSaveStatus('Đang lưu…');
        try {
          await adoptLatest();
          if (!alive || seq !== saveSeq) return false;
          if (editSeq !== editsAtStart) {
            v = M.validateDraft(draft, structure);   // người học sửa tiếp trong lúc đọc lại tệp
            if (!v.ok) return refuse(v);
          }
          const payload = M.buildTimingPayload(draft);
          // Tệp sắp chứa đúng bản này kể cả khi lần lưu sau vượt qua lần này: ghi nhận ngay, kẻo chữ vừa xoá bị coi là chữ mới của tệp
          prevBase = base;
          sentBase = M.fieldMap(payload);
          base = sentBase;
          const res = await TA.sw.api.put('/exam/timing', payload, { query: { id: examId } });
          if (!alive || seq !== saveSeq) return false;
          savedExists = true;
          savedSig = JSON.stringify(payload);
          if (editSeq === editsAtStart) {
            dirty = false;
            dropLocal();   // đã nằm trong đề, bản dở trên máy hết việc
            keptEdit = -1;
            const timeStr = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
            setSaveStatus(`Đã tự lưu lúc ${timeStr}`, 'ok');
          } else {
            setSaveStatus('Có thay đổi…');   // bản sửa sau đó đã hẹn lần lưu kế tiếp
          }
          const serverWarns = (res && Array.isArray(res.warnings)) ? res.warnings : [];
          renderProblems([], M.mergeWarnings(v.warnings, serverWarns));
          updateNeed(v);
          syncActionLinks();
          if (manual && TA.ui) TA.ui.toast('Đã lưu chỗ bắt đầu từng câu.');
          return true;
        } catch (err) {
          if (!alive || seq !== saveSeq) return false;
          if (base === sentBase) base = prevBase;   // ghi hỏng thì tệp vẫn như cũ
          // Mất kết nối hoặc máy chủ trục trặc: thử lại sau ít giây. Máy chủ từ chối nội dung (4xx) thì thử lại cũng vô ích.
          const status = Number(err && err.status);
          const transient = status === 0 || status >= 500 || Boolean(err && (err.code === 'network' || err.code === 'offline'));
          const kept = keepLocal();
          if (transient) {
            setSaveStatus(kept ? 'Chưa nối được máy chủ, đang giữ bản dở trên máy và thử lại…' : 'Chưa nối được máy chủ, sẽ thử lại…', 'warn');
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => { saveNow(); }, SAVE_RETRY_MS);
          } else {
            setSaveStatus('Chưa lưu: máy chủ không nhận bản này', 'error');
          }
          const errs = (err && Array.isArray(err.errors) && err.errors.length)
            ? err.errors
            : [(err && (err.userMessage || err.message)) || 'Không lưu được chỗ bắt đầu từng câu.'];
          renderProblems(errs, v.warnings);
          syncActionLinks();
          if (manual && TA.ui) TA.ui.toast(errs[0], { type: 'error' });
          return false;
        }
      }

      /** Trước khi ghi: đọc lại tệp và gộp ảnh/chữ/tên mới mà không đè ô người học đã sửa hoặc xoá. */
      async function adoptLatest() {
        let res;
        try {
          res = await TA.sw.api.get('/exam/timing', { query: { id: examId } });
        } catch { return; }
        if (!alive) return;
        const data = res && res.exists !== false && res.data && Array.isArray(res.data.items) ? res.data : null;
        if (!data) return;
        const { draft: merged, adopted } = M.mergeLatest(base, data, draft);
        if (!adopted.length) return;
        draft = merged;
        // Bản chụp hoàn tác/làm lại cũng nhận ô mới, kẻo hoàn tác làm mất nó ở lần lưu sau
        history.mapAll((snap) => M.applyAdopted(snap, adopted));
        if (textBefore) textBefore = M.applyAdopted(textBefore, adopted);
        if (titleBefore) titleBefore = M.applyAdopted(titleBefore, adopted);
        showAdopted(adopted);
      }

      // Cập nhật giao diện cho ô vừa nhận mà không vẽ lại khung soạn khi người học đang gõ trong đó (mất con trỏ, chữ dở)
      function showAdopted(adopted) {
        let redraw = false;
        const ae = document.activeElement;
        const typing = Boolean(ae && typeof ae.matches === 'function' && ae.matches('textarea, input'));
        for (const a of adopted) {
          const mImg = /^(\d+)\.image$/.exec(a.path);
          if (mImg) {
            frameStamp[mImg[1]] = Date.now();
            if (Number(mImg[1]) === currentQ) redraw = true;
            continue;
          }
          const prefix = `${currentQ}.text.`;
          if (a.path.startsWith(prefix)) {
            const area = editorEl && editorEl.querySelector(`[data-mk-text="${a.path.slice(prefix.length)}"]`);
            if (area) area.value = a.to;
            else redraw = true;
          }
        }
        syncHeaderInputs();
        if (adopted.some((a) => a.path === 'title')) {
          document.title = `${draft.title || 'Đánh dấu chỗ bắt đầu câu'} · Nhịp TOEIC`;
        }
        if (redraw && !typing) renderEditor();
        updateHistoryButtons();
      }

      // ---- Draft mutation helpers ----
      function applyDraftChange(nextDraft, { keepEditor = false } = {}) {
        if (!nextDraft) return;
        history.push(draft);
        draft = nextDraft;
        updateHistoryButtons();
        renderAll({ keepEditor });
        scheduleSave();
      }

      /** Đổi số giây sau blur: trì hoãn render để trình duyệt đặt con trỏ sang ô kế trước khi focus-keep chạy. */
      function applyDraftChangeAfterBlur(nextDraft) {
        if (!nextDraft) return;
        history.push(draft);
        draft = nextDraft;
        dirty = true;
        setTimeout(() => {
          if (!alive) return;
          updateHistoryButtons();
          renderAll({ keepEditor: true });
          scheduleSave();
        }, 0);
      }

      function undo() {
        const prev = history.undo(draft);
        if (!prev) return;
        draft = prev;
        syncHeaderInputs();
        updateHistoryButtons();
        renderAll();
        scheduleSave();
        // Về bản trước khi lấy lại bản dở thì dòng "Đã lấy lại…" không còn đúng
        if (restoreHtml && restoreEl && !history.canUndo()) restoreEl.innerHTML = '';
        if (TA.ui) TA.ui.toast('Đã hoàn tác.');
      }

      function redo() {
        const next = history.redo(draft);
        if (!next) return;
        draft = next;
        syncHeaderInputs();
        updateHistoryButtons();
        renderAll();
        scheduleSave();
        if (restoreHtml && restoreEl && !restoreEl.innerHTML) restoreEl.innerHTML = restoreHtml;
        if (TA.ui) TA.ui.toast('Đã làm lại.');
      }

      function syncHeaderInputs() {
        if (titleInput && titleInput.value !== (draft.title || '')) {
          titleInput.value = draft.title || '';
        }
        if (customCheck) {
          customCheck.checked = Boolean(draft.custom_timing);
        }
        if (headingEl) {
          headingEl.textContent = draft.title ? `Chỗ bắt đầu câu: ${draft.title}` : 'Đánh dấu chỗ bắt đầu câu';
        }
      }

      // ---- Mask rendering & drawing ----
      function renderMask() {
        if (!maskRect || !maskStatus || !maskClearBtn) return;
        const mask = draft.timer_mask;
        maskRect.hidden = !mask;
        if (mask) placeOverVideo(maskRect, video, mask);
        maskStatus.textContent = mask ? 'Đã có khung che đồng hồ video.' : 'Chưa che đồng hồ video.';
        maskClearBtn.hidden = !mask;
      }

      // Gỡ lượt vẽ khung đang mở (trình nghe Esc ở pha capture trên document): gọi khi vẽ lại lần nữa và khi rời trang,
      // nếu không phím Esc đầu tiên ở trang sau bị nuốt.
      let stopMaskDrawing = null;

      function startMaskDrawing() {
        if (!maskDraw || !video) return;
        if (stopMaskDrawing) stopMaskDrawing();
        maskDraw.hidden = false;
        setNote('mask', html`<p class="small muted">Kéo chuột vẽ khung lên vùng đồng hồ trong video. Nhấn <kbd>Esc</kbd> để huỷ.</p>`);
        const before = M.cloneDraft(draft);
        let origin = null;

        const toUnit = (ev) => {
          const box = video.getBoundingClientRect();
          const r = contentRect(video);
          if (!r.width || !r.height) return { x: 0, y: 0 };
          return {
            x: Math.min(1, Math.max(0, (ev.clientX - box.left - r.left) / r.width)),
            y: Math.min(1, Math.max(0, (ev.clientY - box.top - r.top) / r.height)),
          };
        };

        const finish = () => {
          maskDraw.hidden = true;
          maskDraw.onpointerdown = null;
          maskDraw.onpointermove = null;
          maskDraw.onpointerup = null;
          maskDraw.onpointercancel = null;
          document.removeEventListener('keydown', onEsc, true);
          if (stopMaskDrawing === cancel) stopMaskDrawing = null;
          clearNote('mask');
        };

        const onEsc = (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault();
            ev.stopPropagation();
            draft = before;
            finish();
            renderMask();
          }
        };
        // Huỷ như Esc (giữ khung cũ); khi rời trang `alive` đã là false nên không vẽ lại
        const cancel = () => {
          draft = before;
          finish();
          if (alive) renderMask();
        };
        document.addEventListener('keydown', onEsc, true);
        stopMaskDrawing = cancel;

        maskDraw.onpointerdown = (ev) => {
          ev.preventDefault();
          origin = toUnit(ev);
          if (typeof maskDraw.setPointerCapture === 'function') {
            maskDraw.setPointerCapture(ev.pointerId);
          }
        };
        maskDraw.onpointermove = (ev) => {
          if (!origin) return;
          const p = toUnit(ev);
          draft.timer_mask = {
            x: Math.min(origin.x, p.x),
            y: Math.min(origin.y, p.y),
            w: Math.abs(p.x - origin.x),
            h: Math.abs(p.y - origin.y),
          };
          renderMask();
        };
        maskDraw.onpointerup = () => {
          let m = draft.timer_mask;
          if (m && (m.w < 0.01 || m.h < 0.01)) m = null;
          if (m) {
            m = {
              x: Math.round(m.x * 1000) / 1000,
              y: Math.round(m.y * 1000) / 1000,
              w: Math.round(m.w * 1000) / 1000,
              h: Math.round(m.h * 1000) / 1000,
            };
          }
          draft.timer_mask = m;
          finish();
          history.push(before);
          updateHistoryButtons();
          renderMask();
          syncActionLinks();
          scheduleSave();
          if (TA.ui) TA.ui.toast(m ? 'Đã vẽ khung che đồng hồ.' : 'Khung quá nhỏ, đã bỏ.');
        };
        maskDraw.onpointercancel = () => {
          draft = before;
          finish();
          renderMask();
        };
      }

      // ---- Timelines ----
      function renderOverview() {
        if (!overviewBox) return;
        const dur = video ? video.duration : 0;
        if (!Number.isFinite(dur) || dur <= 0) {
          overviewBox.innerHTML = '<span class="xs muted">Đang đọc độ dài video…</span>';
          return;
        }
        const segNodes = [];
        for (let q = 1; q <= 11; q++) {
          const item = draft.items[String(q)];
          if (!item) continue;
          for (const [kind, meta] of Object.entries(M.KINDS)) {
            const list = item[kind] || [];
            list.forEach(([s, e], i) => {
              segNodes.push(html`
                <div
                  class="sw-mk-tl-seg sw-mk-tl-seg--${meta.css}${q === currentQ ? ' is-selected' : ''}"
                  data-mk-ov-q="${q}"
                  style="left:${pct(s, 0, dur)};width:${pct(e, s, dur)}"
                  title="Câu ${q}: ${meta.label} ${M.fmtTime(s)} → ${M.fmtTime(e)}"
                >${kind === 'play' && i === 0 ? html`<span class="sw-mk-tl-q">${q}</span>` : ''}</div>`);
            });
          }
        }
        const cur = video ? video.currentTime || 0 : 0;
        overviewBox.innerHTML = String(html`
          ${segNodes}
          <div class="sw-mk-tl-head" data-mk-head-o style="left:${pct(cur, 0, dur)}"></div>`);
      }

      function renderDetail() {
        if (!detailBox) return;
        const item = draft.items[String(currentQ)];
        const dur = video && Number.isFinite(video.duration) ? video.duration : 0;
        const cur = video ? video.currentTime || 0 : 0;
        const [t0, t1] = (detailSpan = M.detailWindow(item, cur, dur));
        const span = Math.max(0.1, t1 - t0);

        const segNodes = [];
        if (item) {
          for (const [kind, meta] of Object.entries(M.KINDS)) {
            (item[kind] || []).forEach(([s, e], idx) => {
              segNodes.push(html`
                <div
                  class="sw-mk-tl-seg sw-mk-tl-seg--${meta.css} is-selected"
                  data-mk-dt-seg="${kind}:${idx}"
                  style="left:${pct(s, t0, span)};width:${pct(e, s, span)}"
                >
                  <div
                    class="sw-mk-tl-handle is-start"
                    data-mk-drag-edge="${kind}:${idx}:0"
                    title="Kéo để chỉnh đầu ${meta.label.toLowerCase()} ${idx + 1}"
                  ></div>
                  <div
                    class="sw-mk-tl-handle is-end"
                    data-mk-drag-edge="${kind}:${idx}:1"
                    title="Kéo để chỉnh cuối ${meta.label.toLowerCase()} ${idx + 1}"
                  ></div>
                </div>`);
            });
          }
          for (const [ck, cmeta] of Object.entries(M.COUNTDOWNS)) {
            if (item[ck] == null) continue;
            segNodes.push(html`
              <div
                class="sw-mk-tl-flag"
                data-mk-drag-cd="${ck}"
                style="left:${pct(item[ck], t0, span)}"
                title="Kéo để chỉnh chỗ bắt đầu ${cmeta.label.toLowerCase()} (${M.fmtTime(item[ck])})"
              ><span>${cmeta.flag}</span></div>`);
          }
        }

        detailBox.innerHTML = String(html`
          <span class="sw-mk-tl-tick is-start num">${M.fmtTime(t0)}</span>
          <span class="sw-mk-tl-tick is-end num">${M.fmtTime(t1)}</span>
          ${segNodes}
          <div class="sw-mk-tl-head" data-mk-head-d style="left:${pct(cur, t0, span)}"></div>`);
      }

      function renderDetailFixed(t0, t1) {
        if (!detailBox) return;
        const span = Math.max(0.1, t1 - t0);
        const item = draft.items[String(currentQ)];
        if (!item) return;
        for (const kind of Object.keys(M.KINDS)) {
          (item[kind] || []).forEach(([s, e], idx) => {
            const el = detailBox.querySelector(`[data-mk-dt-seg="${kind}:${idx}"]`);
            if (el) {
              el.style.left = pct(s, t0, span);
              el.style.width = pct(e, s, span);
            }
          });
        }
        for (const ck of Object.keys(M.COUNTDOWNS)) {
          if (item[ck] == null) continue;
          const el = detailBox.querySelector(`[data-mk-drag-cd="${ck}"]`);
          if (el) el.style.left = pct(item[ck], t0, span);
        }
        movePlayheads();
      }

      function movePlayheads() {
        if (!video) return;
        const cur = video.currentTime || 0;
        const oHead = overviewBox && overviewBox.querySelector('[data-mk-head-o]');
        if (oHead && Number.isFinite(video.duration) && video.duration > 0) {
          oHead.style.left = pct(cur, 0, video.duration);
        }
        const dHead = detailBox && detailBox.querySelector('[data-mk-head-d]');
        if (dHead) {
          dHead.style.left = pct(cur, detailSpan[0], detailSpan[1] - detailSpan[0]);
        }
      }

      function renderTimelines() {
        renderOverview();
        renderDetail();
      }

      function timeAt(box, clientX, t0, span) {
        const r = box.getBoundingClientRect();
        if (!r.width) return t0;
        const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
        return M.roundTime(t0 + ratio * span);
      }

      // ---- Question Grid & Editor ----
      function qStatusLabel(st) {
        return st === 'ok' ? 'đã đủ chỗ bắt đầu' : st === 'warn' ? 'cần xem lại' : 'chưa có chỗ bắt đầu';
      }

      function renderQGrid() {
        if (!qGridEl) return;
        // Đã có đủ 11 nút thì chỉ đổi thuộc tính: thay nút mới giữa lúc người học nhấn chuột (sau khi gõ số giây, ô mất con trỏ)
        // làm cú bấm đầu bị nuốt
        const have = typeof qGridEl.querySelectorAll === 'function' ? Array.from(qGridEl.querySelectorAll('[data-mk-q]')) : [];
        if (have.length === 11) {
          for (const b of have) {
            const q = Number(b.dataset.mkQ);
            const st = M.questionStatus(draft.items[String(q)]);
            const pressed = q === currentQ;
            b.className = `sw-mk-qbtn is-${st}${pressed ? ' is-active' : ''}`;
            b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
            b.title = `Câu ${q} (${qStatusLabel(st)})`;
          }
          return;
        }
        const btns = [];
        for (let q = 1; q <= 11; q++) {
          const item = draft.items[String(q)];
          const st = M.questionStatus(item);
          const pressed = q === currentQ;
          const stLabel = qStatusLabel(st);
          btns.push(html`
            <button
              type="button"
              class="sw-mk-qbtn is-${st}${pressed ? ' is-active' : ''}"
              data-mk-q="${q}"
              aria-pressed="${pressed ? 'true' : 'false'}"
              title="Câu ${q} (${stLabel})"
            >
              <span class="sw-mk-qbtn__dot" aria-hidden="true"></span>
              <span class="sw-mk-qbtn__num">Q${q}</span>
            </button>`);
        }
        qGridEl.innerHTML = String(html`${btns}`);
      }

      function countdownInfoText(item, kind, targetS, label) {
        const at = item[kind];
        if (at == null) {
          return kind === 'prep_video_start'
            ? `Nếu video có đồng hồ chuẩn bị, tua tới lúc đồng hồ bắt đầu chạy rồi bấm nút trên; nếu không, Nhịp tự đếm ${targetS}s sau đoạn đề.`
            : 'Nếu video có đoạn đọc tài liệu riêng (câu 8), đặt lúc bắt đầu đếm giờ đọc tài liệu.';
        }
        const play = kind === 'prep_video_start' ? (item.play || []).slice(-1) : (item.play || []);
        const plan = M.countdownPlan(play, at, targetS);
        if (!plan) {
          const where = kind === 'prep_video_start' ? 'đoạn đề cuối' : 'một đoạn đề';
          return `Điểm ${label.toLowerCase()} ở ${M.fmtTime(at)} chưa nằm trong ${where}.`;
        }
        if (plan.cutAt !== null) {
          return `Video có hơn ${targetS}s ${label.toLowerCase()} → Nhịp sẽ dừng video ở ${M.fmtTime(plan.cutAt)}.`;
        }
        if (plan.topupS > 0.05) {
          return `Video có ${plan.shownS.toFixed(1)}s ${label.toLowerCase()} (chuẩn ${targetS}s) → Nhịp tự đếm bù ${plan.topupS.toFixed(1)}s.`;
        }
        return `Video có đủ ${targetS}s ${label.toLowerCase()} → Nhịp không cần đếm bù.`;
      }

      function renderSegmentSection(item, kind) {
        const meta = M.KINDS[kind];
        const segs = item[kind] || [];
        const pend = pending[kind];
        const shortcutHint = kind === 'play' ? ' ([ / ])' : kind === 'sample_answer' ? ' (A / Shift+A)' : ' (T / Shift+T)';

        return html`
          <div class="sw-mk-seg-group sw-mk-seg-group--${meta.css}">
            <div class="sw-mk-seg-group__head">
              <h3 class="sw-mk-seg-group__title">
                ${meta.label}
                ${kind === 'play' ? html`<span class="xs muted"> · phát khi thi</span>` : ''}
              </h3>
              <span class="xs muted">${shortcutHint}</span>
            </div>

            ${segs.length ? html`
              <ul class="sw-mk-seg-list">
                ${segs.map(([s, e], idx) => html`
                  <li class="sw-mk-seg-item">
                    <div class="sw-mk-seg-item__top">
                      <div class="row-wrap sw-mk-seg-item__times">
                        <span class="xs muted">#${idx + 1}</span>
                        <button type="button" class="link-btn num" data-mk-seek-to="${s}" title="Tua tới ${M.fmtTime(s)}">${M.fmtTime(s)}</button>
                        <span class="xs muted">→</span>
                        <button type="button" class="link-btn num" data-mk-seek-to="${e}" title="Tua tới ${M.fmtTime(e)}">${M.fmtTime(e)}</button>
                      </div>
                      <div class="row-wrap">
                        <button type="button" class="btn btn--ghost btn--sm" data-mk-play-seg="${kind}:${idx}">${TA.icon('play')}Nghe thử đoạn</button>
                        <button type="button" class="btn btn--ghost btn--danger btn--sm" data-mk-seg-remove="${kind}:${idx}" aria-label="Xoá ${meta.label.toLowerCase()} ${idx + 1}">${TA.icon('trash')}Xoá</button>
                      </div>
                    </div>
                    <div class="sw-mk-seg-item__edges">
                      <div class="sw-mk-edge-ctrl">
                        <span class="xs muted">Đầu:</span>
                        <button type="button" class="btn btn--ghost btn--sm" data-mk-nudge="${kind}:${idx}:0:-0.5">−0,5s</button>
                        <button type="button" class="btn btn--ghost btn--sm" data-mk-nudge="${kind}:${idx}:0:0.5">+0,5s</button>
                      </div>
                      <div class="sw-mk-edge-ctrl">
                        <span class="xs muted">Cuối:</span>
                        <button type="button" class="btn btn--ghost btn--sm" data-mk-nudge="${kind}:${idx}:1:-0.5">−0,5s</button>
                        <button type="button" class="btn btn--ghost btn--sm" data-mk-nudge="${kind}:${idx}:1:0.5">+0,5s</button>
                      </div>
                    </div>
                  </li>`)}
              </ul>` : html`
              <p class="xs muted">${kind === 'play' ? 'Chưa có đoạn đề (bắt buộc ít nhất 1 đoạn).' : 'Chưa có đoạn nào.'}</p>`}

            <div class="row-wrap sw-mk-seg-group__actions">
              ${pend == null ? html`
                <button type="button" class="btn btn--sm" data-mk-seg-start="${kind}">${TA.icon('plus')}Bắt đầu ở đây</button>` : html`
                <button type="button" class="btn btn--primary btn--sm" data-mk-seg-end="${kind}">${TA.icon('check')}Kết thúc ở đây (${M.fmtTime(pend)})</button>
                <button type="button" class="btn btn--ghost btn--sm" data-mk-seg-cancel="${kind}">${TA.icon('x')}Huỷ</button>`}
            </div>
          </div>`;
      }

      function renderCountdownRow(item, kind, targetS) {
        const meta = M.COUNTDOWNS[kind];
        const at = item[kind];
        const keyHint = kind === 'prep_video_start' ? 'P' : 'R';
        const info = countdownInfoText(item, kind, targetS, meta.label);
        const playList = kind === 'prep_video_start' ? (item.play || []).slice(-1) : (item.play || []);
        const plan = at != null ? M.countdownPlan(playList, at, targetS) : null;
        const warnTone = at != null && (!plan || plan.cutAt !== null);

        return html`
          <div class="sw-mk-cd-row">
            <div class="row-wrap sw-mk-cd-row__top">
              <span class="small"><strong>${meta.label} (${meta.flag})</strong></span>
              ${at != null ? html`
                <button type="button" class="link-btn num" data-mk-seek-to="${at}" title="Tua tới ${M.fmtTime(at)}">${M.fmtTime(at)}</button>
                <button type="button" class="btn btn--ghost btn--sm" data-mk-cd-nudge="${kind}:-0.5">−0,5s</button>
                <button type="button" class="btn btn--ghost btn--sm" data-mk-cd-nudge="${kind}:0.5">+0,5s</button>
                <button type="button" class="btn btn--ghost btn--danger btn--sm" data-mk-cd-clear="${kind}">${TA.icon('x')}Xoá</button>` : ''}
              <button type="button" class="btn btn--sm" data-mk-cd-set="${kind}">${TA.icon('flag')}Đặt lúc bắt đầu ${meta.label} (${keyHint}) ở đây</button>
            </div>
            <p class="xs ${warnTone ? 'sw-warn-text' : 'muted'} sw-mk-cd-info">${info}</p>
          </div>`;
      }

      function checkFullFrame(q) {
        if (!M.FRAME_QS.includes(q)) return;
        const seq = ++frameCheckSeq;
        const item = draft.items[String(q)];
        if (!item || !item.image) {
          fullFrameCache[q] = false;
          return;
        }
        const url = TA.sw.api.url('/exam/frame', { id: examId, q, full: 1, v: frameStamp[q] || 0 });
        fetch(url, { credentials: 'same-origin', cache: 'no-store' })
          .then((res) => {
            if (!alive || seq !== frameCheckSeq || q !== currentQ) return;
            const has = res.status === 200;   // 204: ảnh này không có bản nguyên khung
            fullFrameCache[q] = has;
            const btn = editorEl && editorEl.querySelector('[data-mk-full-frame]');
            if (btn) btn.hidden = !has;
          })
          .catch(() => {
            if (!alive || seq !== frameCheckSeq || q !== currentQ) return;
            fullFrameCache[q] = false;
          });
      }

      function renderEditor() {
        if (!editorEl) return;
        const item = draft.items[String(currentQ)];
        if (!item) return;

        const taskLabel = M.TASK_LABELS[item.task] || item.task;
        const infoReadingS = (structure && structure.info_reading_s) || 45;
        const isFrameQ = M.FRAME_QS.includes(currentQ);
        const frameUrl = isFrameQ && item.image
          ? TA.sw.api.url('/exam/frame', { id: examId, q: currentQ, image: item.image, v: frameStamp[currentQ] || 0 })
          : '';

        const primaryTextKey = item.task === 'read_aloud' ? 'reference_text' : 'question_text';
        const textKeys = [primaryTextKey, 'sample_answer_text'];
        if (item.task === 'respond_questions' || (item.text && item.text.context)) textKeys.splice(1, 0, 'context');
        if (item.task === 'respond_info' || (item.text && item.text.document_text)) textKeys.splice(1, 0, 'document_text');
        const uniqTextKeys = [...new Set(textKeys)];
        const hasAnyText = uniqTextKeys.some((k) => item.text && String(item.text[k] || '').trim());

        editorEl.innerHTML = String(html`
          <div class="sw-mk-qhead">
            <div>
              <h2 class="sw-mk-qhead__title">Câu ${currentQ} · ${taskLabel}</h2>
              <p class="xs muted sw-mk-qhead__sub" data-mk-qsub>Chuẩn bị ${item.prep_s}s · Trả lời ${item.resp_s}s</p>
            </div>
            <button type="button" class="btn btn--sm ${activePlayMode === 'audition' ? 'btn--primary' : ''}" data-mk-audition>
              ${TA.icon(activePlayMode === 'audition' ? 'x' : 'volume')}${activePlayMode === 'audition' ? 'Dừng nghe thử' : 'Nghe thử câu này'}
            </button>
          </div>

          ${draft.custom_timing ? html`
            <div class="form-grid sw-mk-timing-inputs">
              <div class="field">
                <label class="field__label" for="mk-prep-s">Chuẩn bị (giây)</label>
                <input id="mk-prep-s" type="number" class="input input--sm" min="0" max="120" step="1" value="${item.prep_s}" data-mk-prep-s>
              </div>
              <div class="field">
                <label class="field__label" for="mk-resp-s">Trả lời (giây)</label>
                <input id="mk-resp-s" type="number" class="input input--sm" min="1" max="120" step="1" value="${item.resp_s}" data-mk-resp-s>
              </div>
            </div>` : ''}

          <div class="sw-mk-segs">
            ${renderSegmentSection(item, 'play')}
            ${renderSegmentSection(item, 'sample_answer')}
            ${renderSegmentSection(item, 'teacher_review')}
          </div>

          <div class="sw-mk-countdowns">
            <h3 class="sw-mk-sub-title">Điểm đồng hồ trên video</h3>
            ${currentQ === 8 ? renderCountdownRow(item, 'reading_video_start', infoReadingS) : ''}
            ${item.prep_s > 0 ? renderCountdownRow(item, 'prep_video_start', item.prep_s) : html`
              <div class="sw-mk-cd-row">
                <p class="xs muted">Câu này đang đặt chuẩn bị 0s (video tự chạy phần chuẩn bị). Bấm nút bên dưới để chuyển sang đếm bù tự động:</p>
                <button type="button" class="btn btn--sm" data-mk-cd-set="prep_video_start">${TA.icon('flag')}Đặt lúc bắt đầu Chuẩn bị (P) ở đây</button>
              </div>`}
          </div>

          ${isFrameQ ? html`
            <div class="sw-mk-frame-box">
              <div class="sw-mk-frame-box__head">
                <h3 class="sw-mk-sub-title">${TA.icon('image', { size: 16 })}Ảnh khung hình (${currentQ === 8 ? 'tài liệu Q8–10' : `tranh Q${currentQ}`})</h3>
              </div>
              ${frameUrl ? html`
                <img class="sw-mk-frame-img" src="${frameUrl}" alt="Khung hình câu ${currentQ}">` : html`
                <p class="xs muted">Chưa có ảnh chụp cho câu ${currentQ}.</p>`}
              <div class="row-wrap">
                <button type="button" class="btn btn--sm" data-mk-capture>${TA.icon('image')}Chụp khung hình hiện tại</button>
                <button type="button" class="btn btn--sm" data-mk-full-frame ${fullFrameCache[currentQ] ? '' : 'hidden'}>Dùng nguyên khung</button>
              </div>
            </div>` : ''}

          <details class="sw-mk-text-details"${hasAnyText ? ' open' : ''}>
            <summary>Nội dung chữ tuỳ chọn (hỗ trợ chấm bài)</summary>
            <div class="stack-sm sw-mk-text-body">
              <div class="row-wrap">
                <button type="button" class="btn btn--sm" data-mk-transcribe="prompt">${TA.icon('spark')}Chép lời bằng Whisper</button>
                ${(item.sample_answer || []).length ? html`
                  <button type="button" class="btn btn--ghost btn--sm" data-mk-transcribe="sample">${TA.icon('spark')}Chép lời trả lời mẫu</button>` : ''}
              </div>
              ${uniqTextKeys.map((key) => html`
                <div class="field">
                  <label class="field__label" for="mk-text-${key}">${TEXT_LABELS[key] || key}</label>
                  <textarea id="mk-text-${key}" class="input" rows="3" lang="en" spellcheck="false" data-mk-text="${key}">${(item.text && item.text[key]) || ''}</textarea>
                </div>`)}
            </div>
          </details>`);

        if (isFrameQ) checkFullFrame(currentQ);
      }

      function renderAll({ keepEditor = false } = {}) {
        syncHeaderInputs();
        renderQGrid();
        if (!keepEditor) renderEditor();
        else {
          // Khung soạn giữ nguyên (người học đang gõ giây): chỉ sửa dòng "Chuẩn bị … · Trả lời …"
          const sub = editorEl && editorEl.querySelector('[data-mk-qsub]');
          const item = draft.items[String(currentQ)];
          if (sub && item) sub.textContent = `Chuẩn bị ${item.prep_s}s · Trả lời ${item.resp_s}s`;
        }
        renderTimelines();
        renderMask();
        const v = M.validateDraft(draft, structure);
        renderProblems(v.errors, v.warnings);
        updateNeed(v);
        syncActionLinks();
        updateHistoryButtons();
      }

      function selectQ(q) {
        const nq = Number(q);
        if (!Number.isInteger(nq) || nq < 1 || nq > 11) return;
        currentQ = nq;
        for (const k of Object.keys(pending)) delete pending[k];
        renderQGrid();
        renderEditor();
        renderTimelines();
      }

      // ---- Segment & Countdown actions ----
      // Danh sách dựng lại làm nút vừa bấm biến mất: giữ tiêu điểm ở nút thế chỗ nó (người dùng bàn phím không mất vị trí)
      const focusSeg = (sel) => { const el = $(sel); if (el && typeof el.focus === 'function') el.focus({ preventScroll: true }); };
      function markSegment(kind, isEnd) {
        const t = currentVideoTime();
        if (!isEnd) {
          pending[kind] = t;
          renderEditor();
          focusSeg(`[data-mk-seg-end="${kind}"]`);
          return;
        }
        const start = pending[kind];
        if (start == null) {
          if (TA.ui) TA.ui.toast(`Chưa đặt chỗ bắt đầu cho "${M.KINDS[kind].label}".`, { type: 'error' });
          return;
        }
        const res = M.addSegment(draft, currentQ, kind, start, t);
        if (!res.ok) {
          if (TA.ui) TA.ui.toast(res.error, { type: 'error' });
          return;
        }
        delete pending[kind];
        applyDraftChange(res.draft);
        focusSeg(`[data-mk-seg-start="${kind}"]`);
      }

      function markCountdown(kind, t = currentVideoTime()) {
        const res = M.setCountdown(draft, currentQ, kind, t, structure);
        if (!res.ok) {
          if (TA.ui) TA.ui.toast(res.error, { type: 'error' });
          return;
        }
        applyDraftChange(res.draft);
      }

      // ---- Video playback helpers ----
      function seekTo(t) {
        if (!video) return;
        const maxDur = Number.isFinite(video.duration) ? video.duration : Infinity;
        video.currentTime = Math.max(0, Math.min(maxDur, Number(t) || 0));
      }

      function seekBy(delta) {
        if (!video) return;
        seekTo((video.currentTime || 0) + delta);
      }

      function togglePlay() {
        if (!video) return;
        if (video.paused) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      }

      function syncPlayButton() {
        if (!playPauseBtn || !video) return;
        const paused = video.paused;
        playPauseBtn.innerHTML = String(html`${TA.icon(paused ? 'play' : 'x')}${paused ? 'Phát' : 'Dừng'}`);
      }

      function playRange(start, end, signal) {
        return new Promise((resolve, reject) => {
          if (!video) { resolve(); return; }
          const cleanupPlay = () => {
            video.removeEventListener('timeupdate', onTime);
            video.removeEventListener('seeked', onSeeked);
          };
          const stop = () => {
            video.pause();
            cleanupPlay();
            resolve();
          };
          const onTime = () => {
            if (video.currentTime >= end - 0.03 || video.ended) stop();
          };
          const begin = () => {
            if (signal.aborted) return;
            video.addEventListener('timeupdate', onTime);
            video.play().catch((err) => {
              cleanupPlay();
              reject(err);
            });
          };
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            begin();
          };
          signal.addEventListener('abort', () => {
            video.pause();
            cleanupPlay();
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          }, { once: true });

          if (Math.abs((video.currentTime || 0) - start) < 0.05) {
            begin();
          } else {
            video.addEventListener('seeked', onSeeked, { once: true });
            seekTo(start);
          }
        });
      }

      async function playSingleSegment(kind, idx) {
        const item = draft.items[String(currentQ)];
        const seg = item && item[kind] && item[kind][idx];
        if (!seg) return;
        stopPlayback();
        const ac = new AbortController();
        activePlayAbort = ac;
        activePlayMode = 'segment';
        try {
          await playRange(seg[0], seg[1], ac.signal);
        } catch (err) {
          if (err && err.name !== 'AbortError' && TA.ui) {
            TA.ui.toast('Không phát được đoạn video.', { type: 'error' });
          }
        } finally {
          if (activePlayAbort === ac) {
            activePlayAbort = null;
            activePlayMode = null;
          }
        }
      }

      async function toggleAudition() {
        if (activePlayMode === 'audition') {
          stopPlayback();
          clearNote('audition');
          renderEditor();
          return;
        }
        const item = draft.items[String(currentQ)];
        if (!item || !item.play || !item.play.length) {
          if (TA.ui) TA.ui.toast('Câu này chưa có đoạn đề để nghe thử.', { type: 'error' });
          return;
        }
        stopPlayback();
        const ac = new AbortController();
        activePlayAbort = ac;
        activePlayMode = 'audition';
        renderEditor();

        const plan = item.prep_s > 0 && item.prep_video_start != null
          ? M.countdownPlan(item.play.slice(-1), item.prep_video_start, item.prep_s)
          : null;
        try {
          const segs = item.play.map((s) => s.slice());
          if (plan && plan.cutAt !== null) segs[segs.length - 1][1] = plan.cutAt;
          for (let i = 0; i < segs.length; i++) {
            setNote('audition', html`<p class="small muted">Đang nghe thử đoạn đề ${i + 1}/${segs.length} của câu ${item.q}…</p>`);
            await playRange(segs[i][0], segs[i][1], ac.signal);
          }
          setNote('', html`<p class="small sw-good-text">Đã phát xong phần đề câu ${item.q} (khi thi tiếp theo bíp và ghi âm ${item.resp_s}s).</p>`);
        } catch (err) {
          clearNote('audition');
          if (err && err.name !== 'AbortError' && TA.ui) {
            TA.ui.toast('Không nghe thử được video.', { type: 'error' });
          }
        } finally {
          if (activePlayAbort === ac) {
            activePlayAbort = null;
            activePlayMode = null;
            if (alive) renderEditor();
          }
        }
      }

      // ---- Frame capture & full-frame ----
      async function captureFrame() {
        if (!video || !video.videoWidth) {
          if (TA.ui) TA.ui.toast('Video chưa tải xong khung hình để chụp.', { type: 'error' });
          return;
        }
        const q = currentQ;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) {
          if (TA.ui) TA.ui.toast('Không tạo được ảnh từ khung hình.', { type: 'error' });
          return;
        }
        try {
          const res = await TA.sw.api.post('/exam/frame', blob, {
            query: { id: examId, q },
            headers: { 'Content-Type': 'image/png' },
          });
          if (!alive) return;
          frameStamp[q] = Date.now();
          fullFrameCache[q] = false;
          const next = M.cloneDraft(draft);
          next.items[String(q)].image = (res && res.image) || '';
          applyDraftChange(next);
          if (TA.ui) TA.ui.toast(`Đã chụp ảnh cho câu ${q}.`);
        } catch (err) {
          if (!alive) return;
          if (TA.ui) TA.ui.toast((err && (err.userMessage || err.message)) || 'Không lưu được ảnh.', { type: 'error' });
        }
      }

      async function useFullFrame() {
        const q = currentQ;
        try {
          const r = await fetch(TA.sw.api.url('/exam/frame', { id: examId, q, full: 1, v: frameStamp[q] || 0 }), {
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (!r.ok) {
            if (TA.ui) TA.ui.toast('Không còn bản ảnh nguyên khung.', { type: 'error' });
            return;
          }
          const blob = await r.blob();
          const res = await TA.sw.api.post('/exam/frame', blob, {
            query: { id: examId, q },
            headers: { 'Content-Type': 'image/png' },
          });
          if (!alive) return;
          frameStamp[q] = Date.now();
          fullFrameCache[q] = false;
          const next = M.cloneDraft(draft);
          next.items[String(q)].image = (res && res.image) || '';
          applyDraftChange(next);
          if (TA.ui) TA.ui.toast(`Câu ${q} đã dùng lại nguyên khung hình.`);
        } catch (err) {
          if (!alive) return;
          if (TA.ui) TA.ui.toast((err && (err.userMessage || err.message)) || 'Không đổi được sang nguyên khung.', { type: 'error' });
        }
      }

      // ---- Whisper transcribe ----
      async function runTranscribe(mode) {
        const q = currentQ;
        const item = draft.items[String(q)];
        if (!item) return;
        const segments = mode === 'sample' ? (item.sample_answer || []) : M.questionSegments(item);
        if (!segments.length) {
          if (TA.ui) {
            TA.ui.toast(mode === 'sample' ? 'Chưa có đoạn trả lời mẫu để chép lời.' : 'Chưa có đoạn đề để chép lời.', { type: 'error' });
          }
          return;
        }
        const key = mode === 'sample'
          ? 'sample_answer_text'
          : (item.task === 'read_aloud' ? 'reference_text' : 'question_text');
        if (notesBox) {
          notesBox.innerHTML = String(html`<p class="small muted">Đang chép lời câu ${q} bằng Whisper trên máy…</p>`);
        }
        // Lần đầu chép lời, bộ máy tải mô hình nghe (hơn 400 MB): nói rõ trong lúc chờ để khỏi tưởng đứng máy
        let watching = true;
        const asrNote = M.splitAsrNoter(() => TA.sw.api.get('/asr'));
        (async () => {
          while (watching && alive) {
            const note = await asrNote('chép lời');
            if (!watching || !alive || !note) return;   // sẵn sàng hoặc không hỏi được: không nói thêm
            if (notesBox) {
              notesBox.innerHTML = String(html`<p class="small muted">Đang chép lời câu ${q} bằng Whisper trên máy…</p><p class="small muted" data-mk-transcribe-asr>${note}</p>`);
            }
            await new Promise((resolve) => { setTimeout(resolve, SPLIT_POLL_MS); });
          }
        })();
        try {
          const res = await TA.sw.api.post('/exam/transcribe', { segments }, { query: { id: examId } });
          watching = false;
          if (!alive) return;
          const next = M.cloneDraft(draft);
          if (!next.items[String(q)].text) next.items[String(q)].text = {};
          next.items[String(q)].text[key] = (res && res.text) || '';
          applyDraftChange(next);
          if (notesBox) {
            notesBox.innerHTML = String(html`<p class="small sw-good-text">Đã chép lời câu ${q}. Hãy kiểm tra và chỉnh sửa lại chữ nếu cần.</p>`);
          }
        } catch (err) {
          watching = false;
          if (!alive) return;
          const msg = (err && (err.userMessage || err.message)) || 'Không chép lời được.';
          if (notesBox) notesBox.innerHTML = String(html`<p class="small sw-error-text">${msg}</p>`);
          if (TA.ui) TA.ui.toast(msg, { type: 'error' });
        }
      }

      // ---- Suggest marks & Split exam ----
      function renderSuggestionNotes(res) {
        if (!notesBox || !res) return;
        const tones = res.end_beep_hz
          ? `bíp bắt đầu khoảng ${res.beep_hz} Hz, bíp hết giờ khoảng ${res.end_beep_hz} Hz`
          : `khoảng ${res.beep_hz} Hz`;
        const head = res.beep_hz
          ? `Tìm thấy ${res.beeps_found} tiếng bíp (${tones}). Đã điền chỗ bắt đầu cho ${(res.items || []).length}/11 câu.`
          : '';
        const noteEntries = Object.entries(res.notes || {}).filter(([, list]) => Array.isArray(list) && list.length);
        const found = (res.items || []).length;
        // Lời của bộ máy hứa "đánh dấu tay như bình thường", nhưng thiếu câu thì đề không lưu được: nói đúng sự thật
        const unsure = M.unsureQuestions(res);
        let message = String(res.message || '').replace(/\s*Bạn đánh dấu tay như bình thường\.?/, '').trim();
        if (unsure.length) message = M.withoutUnsureSentence(message);
        notesOwner = '';
        notesBox.innerHTML = String(html`
          ${head ? html`<p class="small">${head}</p>` : ''}
          ${message ? html`<p class="small ${found ? 'sw-warn-text' : 'muted'}">${message}</p>` : ''}
          ${unsure.length ? html`
            <p class="small sw-warn-text" data-mk-unsure>Nhịp chưa chắc chỗ bắt đầu của ${unsure.length > 1 ? 'các câu' : 'câu'} này, xem lại trước: ${unsure.map((q, i) => html`${i ? ', ' : ''}<button type="button" class="link-btn" data-mk-jump-q="${q}">Câu ${q}</button>`)}.</p>` : ''}
          ${found < 11 ? html`<p class="small sw-warn-text" data-mk-need-all>${NEED_ALL_TEXT}</p>` : ''}
          ${noteEntries.length ? html`
            <details>
              <summary class="xs muted">Ghi chú gợi ý từng câu (${noteEntries.length})</summary>
              <ul class="xs sw-mk-note-list">
                ${noteEntries.map(([q, list]) => html`
                  <li><button type="button" class="link-btn" data-mk-jump-q="${q}">Câu ${q}</button>: ${list.join('; ')}</li>`)}
              </ul>
            </details>` : ''}`);
      }

      async function runSuggest() {
        if (suggestRunning) return;
        suggestRunning = true;
        if (suggestBtn) suggestBtn.disabled = true;
        if (notesBox) {
          notesBox.innerHTML = String(html`<p class="small muted">Đang nghe tiếng video để tìm tiếng bíp, thường mất 10–30 giây. Nếu bíp chưa đủ, máy nghe thêm lời dẫn (“Begin speaking now”), có thể mất vài phút…</p>`);
        }
        try {
          const res = await TA.sw.api.post('/exam/suggest-marks', {}, { query: { id: examId } });
          if (!alive) return;
          renderSuggestionNotes(res);
          if (res && Array.isArray(res.items) && res.items.length) {
            const { draft: next, count } = M.applySuggestion(draft, res, structure);
            applyDraftChange(next);
            // Có câu chưa chắc thì nhảy tới câu tệ nhất để xem trước, không phải câu đầu tiên
            const unsure = M.unsureQuestions(res);
            selectQ(unsure.length ? unsure[0] : res.items[0].q);
            if (TA.ui) {
              TA.ui.toast(`Đã điền chỗ bắt đầu gợi ý cho ${count} câu (có thể Hoàn tác).${unsure.length ? ` Xem lại trước câu ${unsure.join(', ')}.` : ''}`);
            }
          } else if (TA.ui) {
            TA.ui.toast('Không tìm thấy tiếng bíp hay lời dẫn đủ rõ để gợi ý.', { type: 'info' });
          }
        } catch (err) {
          if (!alive) return;
          const msg = (err && (err.userMessage || err.message)) || 'Gợi ý chỗ bắt đầu không thành công.';
          if (notesBox) notesBox.innerHTML = String(html`<p class="small sw-error-text">${msg}</p>`);
          if (TA.ui) TA.ui.toast(msg, { type: 'error' });
        } finally {
          suggestRunning = false;
          if (alive && suggestBtn) suggestBtn.disabled = false;
        }
      }

      async function runSplit() {
        if (splitRunning) return;
        const wanted = M.buildTimingPayload(draft).items.filter((i) => i.play.length > 0);
        if (!wanted.length) {
          if (TA.ui) TA.ui.toast('Cần đánh dấu ít nhất một đoạn đề trước khi tách đề.', { type: 'error' });
          return;
        }
        splitRunning = true;
        if (splitBtn) splitBtn.disabled = true;
        if (splitProgBox) splitProgBox.hidden = false;
        if (splitBar) { splitBar.max = 1; splitBar.value = 0; }
        if (splitStep) splitStep.textContent = 'Đang bắt đầu tách đề…';
        if (splitAsrEl) { splitAsrEl.textContent = ''; splitAsrEl.hidden = true; }

        // Lần đầu chép lời, bộ máy tải mô hình nghe (hơn 400 MB): nói rõ để khỏi tưởng đứng máy
        const asrNote = M.splitAsrNoter(() => TA.sw.api.get('/asr'));
        try {
          let job = await TA.sw.api.post('/exam/split', { items: wanted }, { query: { id: examId } });
          while (alive && job && job.state === 'running') {
            const done = Number(job.done) || 0;
            const total = Math.max(1, Number(job.total) || 1);
            if (splitBar) { splitBar.max = total; splitBar.value = done; }
            if (splitStep) splitStep.textContent = `${job.step || 'Đang tách đề'} (${done}/${job.total || 0})`;
            const note = await asrNote(job.step);
            if (!alive) return;
            if (splitAsrEl) { splitAsrEl.textContent = note; splitAsrEl.hidden = !note; }
            await new Promise((resolve) => {
              splitTimer = setTimeout(resolve, SPLIT_POLL_MS);
            });
            splitTimer = null;
            if (!alive) return;
            job = await TA.sw.api.get(`/exam/split/${encodeURIComponent(job.job_id)}`);
          }
          if (!alive) return;
          if (!job || job.state === 'failed') {
            throw new Error((job && job.error) || 'Tách đề thất bại.');
          }
          for (const r of job.items || []) {
            if (r && r.image) frameStamp[r.q] = Date.now();
          }
          const { draft: merged, filled } = M.mergeSplit(draft, job.items || []);
          if (filled > 0) {
            applyDraftChange(merged);
          } else {
            renderAll();
          }
          const probs = Array.isArray(job.problems) && job.problems.length ? ` (${job.problems.join('; ')})` : '';
          const msg = job.total === 0
            ? 'Không còn mục nào cần tách: các câu đã đủ ảnh và chữ.'
            : `Đã tách đề, điền thêm ${filled} mục.${probs}`;
          if (notesBox) {
            notesBox.innerHTML = String(html`<p class="small ${probs ? 'sw-warn-text' : 'sw-good-text'}">${msg}</p>`);
          }
          if (TA.ui) TA.ui.toast(msg);
        } catch (err) {
          if (!alive) return;
          const msg = (err && (err.userMessage || err.message)) || 'Tách đề không thành công.';
          if (notesBox) notesBox.innerHTML = String(html`<p class="small sw-error-text">${msg}</p>`);
          if (TA.ui) TA.ui.toast(msg, { type: 'error' });
        } finally {
          splitRunning = false;
          if (alive) {
            if (splitBtn) splitBtn.disabled = false;
            if (splitProgBox) splitProgBox.hidden = true;
          }
        }
      }

      async function runExport() {
        const ok = await saveNow({ manual: false });
        if (!ok || !alive) {
          if (TA.ui) TA.ui.toast('Cần hoàn thiện và lưu đủ 11 câu trước khi xuất gói đề.', { type: 'error' });
          return;
        }
        try {
          const res = await TA.sw.api.post('/exam/export', {}, { query: { id: examId } });
          if (!alive) return;
          const msg = `Đã xuất gói đề ${(res && res.pack_id) || ''}. Gói đề đã có trong thư viện.`;
          if (notesBox) notesBox.innerHTML = String(html`<p class="small sw-good-text">${msg}</p>`);
          if (TA.ui) TA.ui.toast(msg);
        } catch (err) {
          if (!alive) return;
          const msg = (err && (err.userMessage || err.message)) || 'Không xuất được gói đề.';
          const errs = ((err && Array.isArray(err.errors) && err.errors.length) ? err.errors : [msg]).map(M.plainExportError);
          // Mốc đã lưu rồi; đây là phần ảnh và chữ còn thiếu cho gói đề, không phải lỗi lưu
          renderProblems(errs, [], { errorTitle: 'Chưa xuất được gói đề' });
          if (TA.ui) TA.ui.toast(msg, { type: 'error' });
        }
      }

      // ---- Zoomed timeline drag ----
      function startDrag(ev, targetEl, info) {
        if (!detailBox) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof targetEl.setPointerCapture === 'function') {
          targetEl.setPointerCapture(ev.pointerId);
        }
        const [t0, t1] = detailSpan;
        const span = Math.max(0.1, t1 - t0);
        const before = M.cloneDraft(draft);
        let moved = false;
        let activeIdx = info.idx;

        const onMove = (e) => {
          const t = timeAt(detailBox, e.clientX, t0, span);
          if (info.countdown) {
            const res = M.setCountdown(draft, currentQ, info.countdown, t, structure);
            if (!res.ok) return;
            draft = res.draft;
          } else {
            const oldSeg = draft.items[String(currentQ)][info.kind][activeIdx];
            if (!oldSeg) return;
            const otherVal = oldSeg[1 - info.edge];
            const res = M.setSegmentEdge(draft, currentQ, info.kind, activeIdx, info.edge, t, { linked: true });
            if (!res.ok) return;
            draft = res.draft;
            const list = draft.items[String(currentQ)][info.kind];
            if (!list[activeIdx] || Math.abs(list[activeIdx][1 - info.edge] - otherVal) > 1e-4) {
              const foundIdx = list.findIndex((seg) => Math.abs(seg[1 - info.edge] - otherVal) < 1e-4);
              if (foundIdx >= 0) activeIdx = foundIdx;
            }
          }
          moved = true;
          seekTo(t);
          renderOverview();
          renderDetailFixed(t0, t1);
        };

        const onUp = () => {
          targetEl.removeEventListener('pointermove', onMove);
          targetEl.removeEventListener('pointerup', onUp);
          targetEl.removeEventListener('pointercancel', onUp);
          if (!moved) return;
          history.push(before);
          updateHistoryButtons();
          renderAll();
          scheduleSave();
        };

        targetEl.addEventListener('pointermove', onMove);
        targetEl.addEventListener('pointerup', onUp);
        targetEl.addEventListener('pointercancel', onUp);
      }

      // ---- Keyboard shortcuts (0 animation) ----
      function keyAction(ev) {
        const { code, key, shiftKey } = ev;
        const lower = key && key.length === 1 ? key.toLowerCase() : key;
        if (key === '?') {
          return () => {
            if (helpDetails) helpDetails.open = !helpDetails.open;
          };
        }
        if (code in CODE_TO_Q) return () => selectQ(CODE_TO_Q[code]);
        if (key in KEY_TO_Q) return () => selectQ(KEY_TO_Q[key]);
        if (code === 'BracketLeft' || PLAY_START_KEYS.has(key)) return () => markSegment('play', false);
        if (code === 'BracketRight' || PLAY_END_KEYS.has(key)) return () => markSegment('play', true);
        if (code === 'KeyA' || lower === 'a') return () => markSegment('sample_answer', shiftKey);
        if (code === 'KeyT' || lower === 't') return () => markSegment('teacher_review', shiftKey);
        if (code === 'KeyP' || lower === 'p') return () => markCountdown('prep_video_start');
        if (code === 'KeyR' || lower === 'r') return () => markCountdown('reading_video_start');
        if (code === 'Space' || key === ' ') return togglePlay;
        if (key === 'ArrowLeft') return () => seekBy(-1);
        if (key === 'ArrowRight') return () => seekBy(1);
        if (code === 'Comma' || key === ',') return () => seekBy(-0.1);
        if (code === 'Period' || key === '.') return () => seekBy(0.1);
        return null;
      }

      const onKeyDown = (ev) => {
        if (typeof document.querySelector === 'function' && document.querySelector('.panel, .dialog[open], .palette')) return;
        if (ev.key === 'Tab') keyboardNav = true;
        if ((ev.ctrlKey || ev.metaKey) && !ev.altKey) {
          const k = String(ev.key || '').toLowerCase();
          if (k === 's') {
            ev.preventDefault();
            saveNow({ manual: true });
            return;
          }
          if (!isTextField(ev.target)) {
            if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); undo(); return; }
            if (k === 'y' || (k === 'z' && ev.shiftKey)) { ev.preventDefault(); redo(); return; }
          }
        }
        if (isTextField(ev.target) || isControlActivation(ev, keyboardNav)) return;
        if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
        const action = keyAction(ev);
        if (!action) return;
        ev.preventDefault();
        // Nút chỉ còn con trỏ sau cú bấm chuột: nhả ra để Space không bấm nó khi thả phím
        if (isControl(ev.target) && typeof ev.target.blur === 'function') ev.target.blur();
        action();
      };
      const onPointerDown = () => { keyboardNav = false; };
      document.addEventListener('keydown', onKeyDown);
      document.addEventListener('pointerdown', onPointerDown, true);

      // ---- DOM Event bindings ----
      if (video) {
        const onTimeUpdate = () => {
          if (clockEl) clockEl.textContent = M.fmtTime(video.currentTime || 0);
          movePlayheads();
        };
        const onMeta = () => {
          renderMask();
          renderTimelines();
        };
        video.addEventListener('timeupdate', onTimeUpdate);
        video.addEventListener('seeked', movePlayheads);
        video.addEventListener('play', syncPlayButton);
        video.addEventListener('pause', syncPlayButton);
        video.addEventListener('loadedmetadata', onMeta);
        ctx.cleanup(() => {
          video.removeEventListener('timeupdate', onTimeUpdate);
          video.removeEventListener('seeked', movePlayheads);
          video.removeEventListener('play', syncPlayButton);
          video.removeEventListener('pause', syncPlayButton);
          video.removeEventListener('loadedmetadata', onMeta);
        });
      }

      const onResize = () => renderMask();
      window.addEventListener('resize', onResize);

      // Khối video + thanh tua dính ở đầu trang: báo chiều cao cho CSS để nút/ô đang focus không chui xuống dưới nó
      const stageEl = $('.sw-mk-stage');
      const layoutEl = $('.sw-mk-layout');
      let stageObserver = null;
      if (stageEl && layoutEl && typeof ResizeObserver === 'function') {
        stageObserver = new ResizeObserver(() => {
          layoutEl.style.setProperty('--mk-stage-h', Math.ceil(stageEl.getBoundingClientRect().height) + 'px');
        });
        stageObserver.observe(stageEl);
      }

      ctx.cleanup(() => {
        alive = false;
        if (stageObserver) stageObserver.disconnect();
        clearTimeout(saveTimer);
        clearTimeout(splitTimer);
        stopPlayback();
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('pointerdown', onPointerDown, true);
        if (stopMaskDrawing) stopMaskDrawing();
      });

      ctx.on('click', '[data-mk-undo]', () => undo());
      ctx.on('click', '[data-mk-redo]', () => redo());
      ctx.on('click', '[data-mk-save]', () => saveNow({ manual: true }));
      ctx.on('click', '[data-mk-export]', () => runExport());
      ctx.on('click', '[data-mk-mask-draw-btn]', () => startMaskDrawing());
      ctx.on('click', '[data-mk-mask-clear]', () => {
        const next = M.cloneDraft(draft);
        next.timer_mask = null;
        applyDraftChange(next);
      });
      ctx.on('click', '[data-mk-playpause]', () => togglePlay());
      ctx.on('click', '[data-mk-seek]', (e, btn) => seekBy(Number(btn.dataset.mkSeek) || 0));
      ctx.on('click', '[data-mk-suggest]', () => runSuggest());
      ctx.on('click', '[data-mk-split]', () => runSplit());
      ctx.on('click', '[data-mk-q]', (e, btn) => selectQ(btn.dataset.mkQ));
      ctx.on('click', '[data-mk-jump-q]', (e, btn) => selectQ(btn.dataset.mkJumpQ));
      ctx.on('click', '[data-mk-audition]', () => toggleAudition());
      ctx.on('click', '[data-mk-seek-to]', (e, btn) => seekTo(Number(btn.dataset.mkSeekTo) || 0));
      ctx.on('click', '[data-mk-capture]', () => captureFrame());
      ctx.on('click', '[data-mk-full-frame]', () => useFullFrame());
      ctx.on('click', '[data-mk-transcribe]', (e, btn) => runTranscribe(btn.dataset.mkTranscribe));

      ctx.on('click', '[data-mk-seg-start]', (e, btn) => markSegment(btn.dataset.mkSegStart, false));
      ctx.on('click', '[data-mk-seg-end]', (e, btn) => markSegment(btn.dataset.mkSegEnd, true));
      ctx.on('click', '[data-mk-seg-cancel]', (e, btn) => {
        delete pending[btn.dataset.mkSegCancel];
        renderEditor();
      });

      ctx.on('click', '[data-mk-play-seg]', (e, btn) => {
        const [kind, idxStr] = String(btn.dataset.mkPlaySeg || '').split(':');
        playSingleSegment(kind, Number(idxStr));
      });

      ctx.on('click', '[data-mk-seg-remove]', (e, btn) => {
        const [kind, idxStr] = String(btn.dataset.mkSegRemove || '').split(':');
        const res = M.removeSegment(draft, currentQ, kind, Number(idxStr));
        if (res.ok) applyDraftChange(res.draft);
      });

      ctx.on('click', '[data-mk-nudge]', (e, btn) => {
        const [kind, idxStr, edgeStr, deltaStr] = String(btn.dataset.mkNudge || '').split(':');
        const res = M.nudgeSegment(draft, currentQ, kind, Number(idxStr), Number(edgeStr), Number(deltaStr), { linked: true });
        if (!res.ok) {
          if (TA.ui) TA.ui.toast(res.error, { type: 'error' });
          return;
        }
        applyDraftChange(res.draft);
      });

      ctx.on('click', '[data-mk-cd-set]', (e, btn) => markCountdown(btn.dataset.mkCdSet));
      ctx.on('click', '[data-mk-cd-clear]', (e, btn) => {
        const res = M.setCountdown(draft, currentQ, btn.dataset.mkCdClear, null, structure);
        if (res.ok) applyDraftChange(res.draft);
      });
      ctx.on('click', '[data-mk-cd-nudge]', (e, btn) => {
        const [kind, deltaStr] = String(btn.dataset.mkCdNudge || '').split(':');
        const item = draft.items[String(currentQ)];
        if (!item || item[kind] == null) return;
        const nextT = Math.max(0, Number(item[kind]) + Number(deltaStr));
        const res = M.setCountdown(draft, currentQ, kind, nextT, structure);
        if (res.ok) applyDraftChange(res.draft);
      });

      ctx.on('click', '[data-mk-tl-overview]', (e) => {
        if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
        const seg = e.target.closest('[data-mk-ov-q]');
        if (seg) selectQ(Number(seg.dataset.mkOvQ));
        seekTo(timeAt(overviewBox, e.clientX, 0, video.duration));
      });

      ctx.on('click', '[data-mk-tl-detail]', (e) => {
        if (e.target.closest('[data-mk-drag-edge], [data-mk-drag-cd]')) return;
        seekTo(timeAt(detailBox, e.clientX, detailSpan[0], detailSpan[1] - detailSpan[0]));
      });

      ctx.on('pointerdown', '[data-mk-drag-edge]', (e, handle) => {
        const [kind, idxStr, edgeStr] = String(handle.dataset.mkDragEdge || '').split(':');
        startDrag(e, handle, { kind, idx: Number(idxStr), edge: Number(edgeStr) });
      });

      ctx.on('pointerdown', '[data-mk-drag-cd]', (e, flagEl) => {
        startDrag(e, flagEl, { countdown: flagEl.dataset.mkDragCd });
      });

      // Header inputs
      ctx.on('focusin', '[data-mk-title]', () => {
        titleBefore = M.cloneDraft(draft);
      });
      ctx.on('input', '[data-mk-title]', () => {
        if (titleBefore) {
          history.push(titleBefore);
          titleBefore = null;
          updateHistoryButtons();
        }
        draft.title = titleInput ? titleInput.value : '';
        if (headingEl) headingEl.textContent = draft.title ? `Chỗ bắt đầu câu: ${draft.title}` : 'Đánh dấu chỗ bắt đầu câu';
        scheduleSave();
      });

      ctx.on('change', '[data-mk-custom]', () => {
        // Một bước hoàn tác: dấu tick và số giây (tắt thì số giây về giá trị bộ máy chấp nhận)
        applyDraftChange(M.setCustomTiming(draft, Boolean(customCheck && customCheck.checked), structure));
      });

      ctx.on('change', '[data-mk-prep-s]', (e, input) => {
        const val = Math.max(0, Math.min(120, Number(input.value) || 0));
        const next = M.cloneDraft(draft);
        next.items[String(currentQ)].prep_s = val;
        input.value = String(val);
        // Không vẽ lại khung soạn: vẽ lại làm phím Tab mất chỗ nhảy sang ô kế tiếp
        applyDraftChangeAfterBlur(next);
      });

      ctx.on('change', '[data-mk-resp-s]', (e, input) => {
        const val = Math.max(1, Math.min(120, Number(input.value) || 1));
        const next = M.cloneDraft(draft);
        next.items[String(currentQ)].resp_s = val;
        input.value = String(val);
        applyDraftChangeAfterBlur(next);
      });

      ctx.on('focusin', '[data-mk-text]', () => {
        textBefore = M.cloneDraft(draft);
      });
      ctx.on('input', '[data-mk-text]', (e, area) => {
        const key = area.dataset.mkText;
        if (!key) return;
        if (textBefore) {
          history.push(textBefore);
          textBefore = null;
          updateHistoryButtons();
        }
        const item = draft.items[String(currentQ)];
        if (!item.text) item.text = {};
        if (area.value.trim()) item.text[key] = area.value;
        else delete item.text[key];
        scheduleSave();
      });

      // ---- Lấy lại bản dở của lần trước ----
      // Bản dở còn lại trên máy là phần chưa lưu được vào đề (lưu được thì đã xoá). Khác bản đã lưu thì lấy lại, nói một dòng.
      function restoreLocalDraft(fallbackTitle) {
        const rec = readLocal();
        if (!rec) return false;
        let restored = null;
        try {
          restored = M.createDraft(structure, M.buildTimingPayload(rec.draft), (rec.draft && rec.draft.title) || fallbackTitle);
          restored.video = videoName;
        } catch { restored = null; }
        if (!restored || M.draftSignature(restored) === savedSig) {
          try { localStorage.removeItem(localKey()); } catch { /* bỏ qua */ }
          return false;
        }
        lastAt = Number(rec.at) || 0;
        // Tệp đã đổi từ lúc giữ bản dở (tách đề, đổi tên, sửa ở nơi khác): lấy lại ngay sẽ đè lên phần mới, nên hỏi
        if (typeof rec.from === 'string' && rec.from !== savedSig) {
          pendingDraft = { rec, restored };
          showRestoreLine(String(html`<span>Có bản đánh dấu dở của lần trước, nhưng đề đã được sửa ở nơi khác từ lúc đó. Chưa tự lấy lại để khỏi đè lên phần mới.</span> <button type="button" class="btn btn--ghost btn--sm" data-mk-take-draft>Lấy lại bản dở</button> <button type="button" class="btn btn--ghost btn--sm" data-mk-discard-draft>Bỏ bản dở</button>`), false);
          return true;
        }
        history.push(draft);   // hoàn tác trở về bản đã lưu
        draft = restored;
        syncHeaderInputs();
        renderAll();
        announceRestored();
        scheduleSave();   // giữ lại dưới tên cửa sổ này
        saveNow();        // đủ 11 câu thì lưu luôn; chưa đủ thì nói đang giữ trên máy
        return true;
      }

      function showRestoreLine(markup, remember) {
        restoreHtml = remember ? markup : '';
        if (restoreEl) restoreEl.innerHTML = markup;
      }

      function announceRestored() {
        const v = M.validateDraft(draft, structure);
        const label = savedExists ? 'Bỏ bản dở, lấy lại bản đã lưu' : 'Bỏ bản dở';
        showRestoreLine(String(html`<span>Đã lấy lại bản đánh dấu dở của lần trước (${v.readyCount}/11 câu).</span> <button type="button" class="btn btn--ghost btn--sm" data-mk-discard-draft>${label}</button>`), true);
      }

      // Người học chọn lấy lại bản dở cũ: phần tên, ảnh, chữ mà tệp có thêm kể từ lúc đó vẫn được giữ
      function takePendingDraft() {
        if (!pendingDraft) return;
        const { rec, restored } = pendingDraft;
        pendingDraft = null;
        const merged = M.mergeLatest(rec.base && typeof rec.base === 'object' ? rec.base : {}, existingData, restored).draft;
        merged.video = videoName;
        applyDraftChange(merged);
        syncHeaderInputs();
        announceRestored();
        saveNow();
      }

      async function discardLocalDraft() {
        if (pendingDraft) {   // chưa vào lịch sử hoàn tác: bỏ là mất hẳn, nên hỏi
          const n = M.validateDraft(pendingDraft.restored, structure).readyCount;
          const ok = await TA.ui.confirm({
            title: 'Bỏ bản đánh dấu dở?',
            message: `Bản dở của lần trước đã đánh dấu ${n}/11 câu. Bỏ rồi thì không lấy lại được; đề đang mở giữ nguyên.`,
            confirmLabel: 'Bỏ bản dở', cancelLabel: 'Giữ lại', danger: true,
          });
          if (!ok || !alive) return;
        }
        if (restoreEl) restoreEl.innerHTML = '';
        restoreHtml = '';
        if (pendingDraft) {   // chưa lấy lại gì: xoá bản dở cũ, tệp mới giữ nguyên
          pendingDraft = null;
          try { localStorage.removeItem(localKey()); } catch { /* bỏ qua */ }
          return;
        }
        if (savedSnapshot) applyDraftChange(M.cloneDraft(savedSnapshot));
        saveNow();
      }

      ctx.on('click', '[data-mk-discard-draft]', () => discardLocalDraft());
      ctx.on('click', '[data-mk-take-draft]', () => takePendingDraft());

      // ---- Initial load ----
      Promise.all([
        TA.sw.api.get('/config'),
        TA.sw.api.get('/exam/timing', { query: { id: examId } }),
        TA.sw.api.get('/exams'),
      ]).then(([cfg, existing, exams]) => {
        if (!alive) return;
        if (cfg && cfg.structure) structure = cfg.structure;
        const entry = Array.isArray(exams) ? exams.find((x) => x && x.id === examId) : null;
        const fallbackTitle = (entry && entry.title) || examId;
        videoName = (existing && existing.video) || (entry && entry.video) || '';
        savedExists = Boolean(existing && existing.exists && existing.data && Array.isArray(existing.data.items));
        existingData = savedExists ? existing.data : null;
        draft = M.createDraft(structure, existing && existing.data, fallbackTitle);
        draft.video = videoName;
        base = savedExists ? M.fieldMap(existing.data) : {};
        // Tệp chưa có tên: tên dự phòng lấy từ danh sách đề không phải do người học sửa, nên tên đổi sau ở thư viện vẫn được nhận
        if (savedExists && !base.title) base.title = draft.title;
        savedSnapshot = M.cloneDraft(draft);
        savedSig = draftSig();

        if (video) {
          video.src = TA.sw.api.url('/exam/video', { id: examId });
        }
        if (saveBtn) saveBtn.disabled = false;
        document.title = `${draft.title || 'Đánh dấu chỗ bắt đầu câu'} · Nhịp TOEIC`;

        const askedQ = Number(ctx.query && ctx.query.q);
        if (Number.isInteger(askedQ) && askedQ >= 1 && askedQ <= 11) {
          currentQ = askedQ;
        }

        renderAll();
        if (savedExists) {
          setSaveStatus('Đã lưu', 'ok');
        } else {
          setSaveStatus('Chưa có chỗ bắt đầu câu', 'warn');
        }

        const restoredLocal = restoreLocalDraft(fallbackTitle);
        updateNeed(M.validateDraft(draft, structure));

        if (ctx.query && ctx.query.suggest === '1' && !(existing && existing.exists) && !restoredLocal) {
          runSuggest();
        }
      }).catch((err) => {
        if (!alive) return;
        const msg = (err && (err.userMessage || err.message)) || 'Không tải được chỗ bắt đầu từng câu của video.';
        setSaveStatus('Lỗi tải dữ liệu', 'error');
        if (editorEl) editorEl.innerHTML = String(html`<p class="small sw-error-text">${msg}</p>`);
        renderProblems([msg], []);
      });
    },
  });
})(window.TA);
