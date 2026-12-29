/** Phòng luyện TOEIC Writing (#/sw/writing/:id/practice): đồng hồ ETS, lưu nháp cục bộ + máy chủ mỗi 5 s và bảo vệ rời trang. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const AUTOSAVE_MS = 5000;
  const DRAFT_PREFIX = 'nhip-sw-writing-draft:';
  // Giới hạn một câu của bộ máy (writing_sessions.MAX_ANSWER_CHARS, tính theo ký tự Unicode).
  const MAX_ANSWER_CHARS = 20000;
  // Sau khi màn hình tự đổi (hết giờ): ô viết chưa nhận chữ trong ngần này mili giây, chữ đang gõ dở không rơi sang câu sau.
  const INPUT_PAUSE_MS = 1000;
  // Bấm đúp Tiếp tục: cú bấm thứ hai rơi vào nút mới hiện đúng chỗ cũ, nên bỏ qua cú bấm ngay sau khi vào phần.
  const CLICK_GUARD_MS = 600;

  const charCount = (text) => Array.from(String(text || '')).length;

  // Theo ký tự Unicode như bộ máy: không cắt đôi một emoji
  const trimToLimit = (text) => Array.from(String(text || '')).slice(0, MAX_ANSWER_CHARS).join('');

  /** Phân loại lỗi lưu ('gone'|'submitted'|'too-long'|'invalid'|'retry'); chỉ 'retry' nên thử lại. */
  function saveProblem(err, text) {
    if (charCount(text) > MAX_ANSWER_CHARS) return 'too-long';
    const status = Number(err && err.status) || 0;
    const msg = String((err && (err.userMessage || err.message)) || '');
    if (status === 404) return 'gone';
    if (status === 409) {
      if (/quá dài/i.test(msg)) return 'too-long';
      if (/nộp/i.test(msg)) return 'submitted';
      return 'invalid';
    }
    if (status === 422 || status === 400) return 'invalid';
    return 'retry';
  }

  const formatCount = (n) => TA.util.fmtNum(Number(n) || 0);

  const WRITING_PARTS = {
    1: {
      title: 'Questions 1-5: Write a Sentence Based on a Picture',
      paras: [
        'In this part of the test, you will write ONE sentence about each picture. Under each picture are TWO words or phrases that your sentence must include. You may change the forms of the words and use them in any order.',
        'Your sentences will be scored on grammar and on how well they match the picture.',
        'You have 8 minutes for Questions 1-5. You can move between these five questions.',
      ],

      example: ['man / table', 'A man is cleaning the table after lunch.'],
      vi: [
        'Ở phần này, bạn viết MỘT câu cho mỗi bức tranh. Dưới mỗi tranh có HAI từ hoặc cụm từ mà câu của bạn phải dùng. Bạn được đổi dạng của từ và dùng theo thứ tự nào cũng được.',
        'Câu của bạn được chấm về ngữ pháp và về việc có khớp với tranh không.',
        null,
      ],
    },
    2: {
      title: 'Questions 6-7: Respond to a Written Request',
      paras: [
        'In this part of the test, you will show how well you can write a reply to an e-mail.',
        'Your reply will be scored on the quality and variety of your sentences, your vocabulary, and your organization.',
        'You have 10 minutes to read and answer each e-mail.',
      ],
      vi: [
        'Ở phần này, bạn viết thư trả lời một email.',
        'Thư của bạn được chấm về chất lượng và sự đa dạng của câu, từ vựng và cách sắp xếp ý.',
        'Bạn có 10 phút để đọc và trả lời mỗi email.',
      ],
    },
    3: {
      title: 'Question 8: Write an Opinion Essay',
      paras: [
        'In this part of the test, you will write an essay that states, explains, and supports your opinion on an issue. Typically, an effective essay will contain a minimum of 300 words.',
        'Your essay will be scored on how well you support your opinion with reasons and/or examples, and on your grammar, vocabulary, and organization.',
        'You have 30 minutes to plan, write, and revise your essay.',
      ],
      vi: [
        'Ở phần này, bạn viết một bài nêu ý kiến: nói rõ ý kiến, giải thích và bảo vệ ý kiến về một vấn đề. Một bài tốt thường có ít nhất 300 từ.',
        'Bài được chấm về việc bạn bảo vệ ý kiến bằng lý do và ví dụ tốt đến đâu, cùng ngữ pháp, từ vựng và cách sắp xếp ý.',
        'Bạn có 30 phút để lên ý, viết và sửa bài.',
      ],
    },
  };

  function draftKey(examId) {
    return DRAFT_PREFIX + String(examId || '');
  }

  function loadLocalDraft(examId) {
    try {
      const raw = localStorage.getItem(draftKey(examId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  // Nháp khoá theo đề nhưng gộp theo từng câu: luyện Câu 1 không được xoá nháp Câu 8 của lượt trước.
  // clock: { key: 'các câu của phần', left: giây còn lại } để làm tiếp đúng giờ.
  // attempt: { id, qs } là lượt làm trên bộ máy đang giữ các câu này, để "Khôi phục nháp" dùng lại đúng lượt đó.
  // undefined: giữ mã lượt đã lưu; null: bỏ mã lượt (lượt đã xoá).
  // Hai cửa sổ cùng mở một đề dùng chung một nháp: chỉ ghi câu mà cửa sổ này đã đổi (entry.draftSeen: chữ cửa sổ này biết đang nằm trong
  // nháp); cửa sổ kia vừa viết đúng câu đó thì cất bản của nó vào `other` để chọn lại được, không đè mất.
  function saveLocalDraft(examId, answersMap, clock, attempt) {
    try {
      const prev = loadLocalDraft(examId);
      const kept = prev && prev.answers && typeof prev.answers === 'object' ? prev.answers : {};
      const payload = { updatedAt: new Date().toISOString(), answers: { ...kept }, left: { ...((prev && prev.left) || {}) } };
      const other = { ...((prev && prev.other) || {}) };
      if (clock && clock.key) payload.left[clock.key] = Math.max(0, Math.round(clock.left));
      const keepAttempt = attempt === undefined ? (prev && prev.attempt) : attempt;
      if (keepAttempt && keepAttempt.id) payload.attempt = { id: String(keepAttempt.id), qs: (keepAttempt.qs || []).map(Number) };
      for (const [q, entry] of Object.entries(answersMap || {})) {
        const text = String((entry && entry.text) || '');
        const seen = String((entry && entry.draftSeen) || ''), was = String(kept[q] || '');
        if (text === seen && q in kept) continue;
        if (was.trim() && was !== seen && was !== text) other[q] = was;
        payload.answers[q] = text;
        if (entry) entry.draftSeen = text;
      }
      if (Object.keys(other).length) payload.other = other;
      localStorage.setItem(draftKey(examId), JSON.stringify(payload));
    } catch { /* localStorage đầy hoặc bị chặn */ }
  }

  /** Các câu có chữ trong nháp: [{ q, words }] theo thứ tự câu. */
  function draftQuestions(draft) {
    return Object.entries((draft && draft.answers) || {})
      .filter(([, v]) => String(v || '').trim())
      .map(([q, v]) => ({ q: Number(q), words: TA.sw.countWords(v) }))
      .sort((a, b) => a.q - b.q);
  }

  /**
   * Giờ còn lại đã lưu của một phần; null: tính giờ từ đầu. Dưới 1 phút thì cho đủ 1 phút để kịp nộp.
   * Giờ được lưu theo khoá các câu lúc làm ('1,2,3,4,5'); làm tiếp riêng một vài câu của khối đó ('1') vẫn dùng giờ ấy.
   */
  function draftClock(draft, qs, full) {
    if (!draftQuestions(draft).some((x) => qs.includes(x.q))) return null;
    let best = NaN;
    for (const [key, val] of Object.entries((draft && draft.left) || {})) {
      const kq = key.split(',').map(Number);
      if (!qs.every((q) => kq.includes(q))) continue;
      const s = Number(val);
      const keyFull = kq.length === qs.length ? full : TA.sw.writingSectionsFor(kq).reduce((sum, sec) => sum + sec.seconds, 0);
      if (!Number.isFinite(s) || !(s < keyFull)) continue;
      best = Number.isNaN(best) ? s : Math.min(best, s);
    }
    return Number.isNaN(best) ? null : Math.max(60, best);
  }

  /** Đổi chỗ bản đang dùng và bản viết ở cửa sổ khác của một câu (bấm lại là đổi về). */
  function swapOther(examId, q) {
    const d = loadLocalDraft(examId);
    if (!d || !d.other || typeof d.other[q] !== 'string') return;
    const now = String((d.answers || {})[q] || '');
    d.answers = { ...d.answers, [q]: d.other[q] };
    if (now.trim()) d.other = { ...d.other, [q]: now }; else { d.other = { ...d.other }; delete d.other[q]; }
    if (!Object.keys(d.other).length) delete d.other;
    try { localStorage.setItem(draftKey(examId), JSON.stringify(d)); } catch { /* đầy: giữ như cũ */ }
  }

  /** Xoá nháp của đề; truyền `qs` thì chỉ xoá các câu đó (câu vừa nộp), giữ nháp các câu khác. */
  function clearLocalDraft(examId, qs) {
    try {
      if (Array.isArray(qs)) {
        const prev = loadLocalDraft(examId);
        const left = { ...((prev && prev.answers) || {}) };
        const other = { ...((prev && prev.other) || {}) };
        for (const q of qs) { delete left[String(q)]; delete other[String(q)]; }
        const clocks = Object.fromEntries(Object.entries((prev && prev.left) || {}).filter(([k]) => !k.split(',').some((q) => qs.includes(Number(q)))));
        if (Object.values(left).some((v) => String(v || '').trim())) {
          localStorage.setItem(draftKey(examId), JSON.stringify({ ...prev, answers: left, left: clocks, other: Object.keys(other).length ? other : undefined }));
          return;
        }
      }
      localStorage.removeItem(draftKey(examId));
    } catch { /* ignore */ }
  }

  /**
   * TA.ui.confirm tự huỷ khi `signal` dừng (hết giờ phần thi, rời trang): hộp "Chuyển phần / Nộp bài"
   * không được đè lên câu kế hay trang xem lại. Trả về true chỉ khi người học bấm đồng ý trước lúc dừng.
   */
  function confirmUntil(opts, signal) {
    if (signal && signal.aborted) return Promise.resolve(false);
    const doc = typeof document !== 'undefined' ? document : null;
    const before = new Set(doc && doc.querySelectorAll ? doc.querySelectorAll('dialog') : []);
    const pending = Promise.resolve(TA.ui.confirm(opts));
    if (!signal) return pending.then(Boolean);
    const dlg = doc && doc.querySelectorAll ? [...doc.querySelectorAll('dialog')].find((d) => !before.has(d)) : null;
    const onAbort = () => {
      const btn = dlg && dlg.isConnected !== false && dlg.querySelector ? dlg.querySelector('button[value=cancel]') : null;
      if (btn) btn.click();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    return pending.then((ok) => {
      signal.removeEventListener('abort', onAbort);
      return Boolean(ok) && !signal.aborted;
    });
  }

  /** "8 minutes", "1 minute 36 seconds": giờ của phần, đọc như Directions của bài thi. */
  function englishDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    const parts = [];
    if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
    if (s) parts.push(`${s} second${s === 1 ? '' : 's'}`);
    return parts.join(' ') || '0 seconds';
  }

  /** Dòng giờ của Part 1 theo số tranh thật sự luyện (luyện lẻ thì không còn "8 phút cho năm câu"). */
  function part1TimeLine(sec) {
    const qs = (sec && sec.qs) || [1, 2, 3, 4, 5];
    const time = englishDuration(sec && sec.seconds);
    if (qs.length === 5) {
      // Đủ năm câu: nói đúng đề thi. Chỉ khi đồng hồ chạy tiếp từ nháp (giờ còn lại ít hơn) mới nói giờ còn lại
      return sec && sec.seconds && sec.seconds < 480 ? `You have ${time} for Questions 1-5. You can move between these five questions.` : WRITING_PARTS[1].paras[2];
    }
    if (qs.length === 1) return `You have ${time} for Question ${qs[0]}.`;
    return `You have ${time} for Questions ${qs.join(', ')}. You can move between these questions.`;
  }

  /** "8 phút", "1 phút 36 giây": giờ của phần cho bản tiếng Việt của Directions. */
  function viDuration(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return [m ? `${m} phút` : '', s ? `${s} giây` : ''].filter(Boolean).join(' ') || '0 giây';
  }

  /** Bản tiếng Việt của dòng giờ Part 1, cùng ý với part1TimeLine. */
  function part1TimeLineVi(sec) {
    const qs = (sec && sec.qs) || [1, 2, 3, 4, 5];
    const time = viDuration(sec && sec.seconds);
    if (qs.length === 1) return `Bạn có ${time} cho Câu ${qs[0]}.`;
    return `Bạn có ${time} cho ${questionsLabel(qs)}. Bạn chuyển qua lại giữa các câu bằng nút Câu trước / Câu tiếp.`;
  }

  function questionsLabel(qs) {
    if (!Array.isArray(qs) || !qs.length) return '';
    if (qs.length === 1) return `Câu ${qs[0]}`;
    return qs.join(',') === '1,2,3,4,5' ? 'Câu 1–5' : `Câu ${qs.join(', ')}`;
  }

  function mediaUrl(examId, name) {
    return TA.sw.api.url('/exam/media', { id: examId, name });
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Phòng luyện Writing</span>
      </nav>
      <section class="card card--roomy stack sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để luyện Writing</h1>
        <p class="small muted">Phòng luyện Writing cần máy chủ cục bộ của Nhịp để tải đề và lưu bài viết vào bộ máy Nói &amp; Viết (phần mềm chạy trên máy bạn để nghe và chấm).</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <div class="sw-room sw-room--writing" data-sw-wr-room>
        <h1 class="sr-only" data-sw-wr-sr-title>Phòng luyện TOEIC Writing</h1>
        <div class="sw-room__bar">
          <div class="sw-room__bar-left">
            <a class="btn btn--ghost btn--sm" href="#/sw" data-sw-wr-exit>${TA.icon('chevron-left')}Thoát</a>
            <div class="sw-room__heading">
              <span class="xs sw-queue-pos" data-sw-queue-pos hidden></span>
              <strong class="sw-room__title" data-sw-wr-heading>TOEIC Writing</strong>
              <span class="xs muted" data-sw-wr-sub>Đang tải đề…</span>
            </div>
          </div>
          <div class="sw-room__bar-right">
            <span class="chip chip--outline" data-sw-wr-phase>Đang tải</span>
            <span class="xs muted" data-sw-wr-save-state></span>
            <div class="sw-clock" data-sw-wr-clock-box hidden>
              <span class="sw-clock__time" data-sw-wr-timer>08:00</span>
              <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-time-toggle>Ẩn giờ</button>
            </div>
            <div class="row-wrap" data-sw-wr-nav></div>
          </div>
        </div>

        <p class="small sw-room__note" role="status" aria-live="polite" data-sw-wr-note hidden></p>
        <div data-sw-wr-targets hidden></div>

        <div class="sw-room__stage" data-sw-wr-stage>
          <section class="card card--roomy stack">
            <p class="small muted">Đang tải đề Writing…</p>
          </section>
        </div>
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
    return '[data-sw-wr-begin]';
  }

  function renderQuestionPicker(items, selectedSet, openPicker) {
    const groups = (TA.sw.TASKS || []).filter((t) => t.kind === 'writing');
    return html`
      <details class="sw-picker" data-sw-wr-picker ${openPicker ? 'open' : ''}>
        <summary>Chọn câu để luyện (đang chọn <strong>${selectedSet.size}</strong>/${items.length} câu)</summary>
        <div class="sw-picker__body stack-sm">
          <div class="row-wrap">
            <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-pick-all>Chọn cả 8 câu</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-pick-clear>Bỏ chọn hết</button>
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
                        data-sw-wr-q="${q}"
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
    id: 'sw-writing-practice',
    path: '/sw/writing/:id/practice',
    title: 'Phòng luyện Writing',
    focus: () => true,
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const examId = ctx.params.id || '';
      const speed = Math.max(1, Number(ctx.query && ctx.query.speed) || 1);
      const directionsOff = ctx.query && ctx.query.directions === '0';
      const selfParam = ctx.query && ctx.query.self === '1';
      const $ = (sel) => root.querySelector(sel);
      const inQueue = Boolean(TA.swQueueUi && TA.swQueueUi.join(examId, ctx.query, root)); // luyện nối tiếp: "Đề 2 trên 5"

      let alive = true;
      let runState = 'loading'; // loading | ready | starting | running | saving | done | error
      let exam = null;
      let byQ = {};
      let sessionId = null;
      let attemptQs = []; // các câu của lượt đang làm (ghi cùng mã lượt vào nháp)
      let attemptReused = false; // lượt dùng lại từ nháp: có thể đã giữ chữ, không bao giờ xoá như lượt trống
      let selectedQs = new Set();
      let strictMode = !selfParam;
      let selfStudy = selfParam;
      let withDirections = !directionsOff;
      let restoreDraft = false;
      let pickerTouched = false; // đã bấm trong khung chọn câu: giữ khung mở sau mỗi lần vẽ lại
      let keepClock = true;   // làm tiếp nháp thì đồng hồ chạy tiếp
      let clockNow = null;    // { key, left } của phần đang làm
      let startDraft = null;  // bản nháp lúc bấm Bắt đầu (nháp trên máy bị ghi đè dần khi làm)
      let hideTime = false;
      let currentQ = null;
      let autosaveTimer = null;
      let sectionAbort = null;
      let saveChain = Promise.resolve();
      let sessionLost = null; // null | 'gone' | 'submitted': bài làm không còn nhận lưu trên bộ máy
      let pendingAction = null; // resolve của thẻ "Lưu lại / Nộp lại / Cắt bớt" đang chờ người học bấm
      let pendingNotice = ''; // lời báo "Hết giờ…" hiện ở màn đầu tiên của phần kế
      let timedOutFinal = false; // phần cuối hết giờ nên bài được nộp tự động
      let navReadyAt = 0; // nút Câu trước/tiếp, Hoàn thành chỉ nhận cú bấm sau mốc này
      // Tự luyện: một bộ nhớ chung cho nút Copy/Cut/Paste và phím Ctrl (mọi câu). clipInSync: clipboard thật đang giữ đúng đoạn này.
      let sharedClip = '';
      let clipInSync = true;
      const answers = {}; // q -> { text, dirty, activeS, shownAt, clip, undo, redo, lastSnap, lastTyped }
      let targetSeed = 0;
      let targetsCollapsed = false;
      let targets = TA.activeVocab
        ? TA.activeVocab.pick(TA.store && TA.store.get ? TA.store.get() : ctx.state, { limit: 3, seed: targetSeed })
        : [];

      const headingEl = $('[data-sw-wr-heading]');
      const subEl = $('[data-sw-wr-sub]');
      const phaseEl = $('[data-sw-wr-phase]');
      const saveStateEl = $('[data-sw-wr-save-state]');
      const clockBox = $('[data-sw-wr-clock-box]');
      const timerEl = $('[data-sw-wr-timer]');
      const timeToggle = $('[data-sw-wr-time-toggle]');
      const navEl = $('[data-sw-wr-nav]');
      const noteEl = $('[data-sw-wr-note]');
      const targetsEl = $('[data-sw-wr-targets]');
      const stageEl = $('[data-sw-wr-stage]');

      // Dòng báo ở đầu trang có thể nằm sau thanh đồng hồ sau khi trình duyệt cuộn tới ô viết: báo thêm bằng thông báo nổi
      const takeNotice = () => {
        const n = pendingNotice;
        pendingNotice = '';
        if (n && TA.ui && typeof TA.ui.toast === 'function') TA.ui.toast(n, { type: 'info', timeout: 7000 });
        return n;
      };

      const allAnswersText = () => Object.values(answers)
        .map((entry) => String((entry && entry.text) || ''))
        .filter(Boolean)
        .join('\n');

      const renderTargetsBar = () => {
        if (!targetsEl) return;
        if (!TA.activeVocab || !targets.length || runState === 'saving' || runState === 'done' || runState === 'error') {
          targetsEl.innerHTML = '';
          targetsEl.hidden = true;
          return;
        }
        const started = Boolean(sessionId) || runState === 'running';
        const used = TA.activeVocab.match(allAnswersText(), targets);
        targetsEl.innerHTML = String(TA.activeVocab.renderBar(targets, {
          used,
          collapsed: targetsCollapsed,
          canShuffle: !started,
        }));
        targetsEl.hidden = !targetsEl.innerHTML;
      };

      // Nháp trên máy kèm mã lượt: lượt đã bị bỏ (sessionId rỗng) thì xoá mã khỏi nháp
      const saveDraft = (clock) => saveLocalDraft(examId, answers, clock, sessionId ? { id: sessionId, qs: attemptQs } : null);

      const hasDirtyOrRunning = () => runState === 'running' || runState === 'saving' || Object.values(answers).some((a) => a.dirty);

      const onBeforeUnload = (e) => {
        if (hasDirtyOrRunning()) e.preventDefault();
      };
      const onPageHide = () => {
        if (runState !== 'running' || !sessionId) return;
        if (emptyAttemptPending()) { dropEmptyAttempt(true); return; }
        leaveQuestion(currentQ);
        saveDraft(clockNow);
        for (const q of Object.keys(answers)) saveOne(Number(q), true);
      };
      window.addEventListener('beforeunload', onBeforeUnload);
      window.addEventListener('pagehide', onPageHide);

      // Cảnh báo khi tab khác vừa ghi nháp cùng đề để tránh ghi đè im lặng.
      let draftWarnAt = 0;
      const onDraftStorage = (e) => {
        if (!alive || !e || e.key !== draftKey(examId)) return;
        if (!hasDirtyOrRunning()) return;
        const now = Date.now();
        if (now - draftWarnAt < 10000) return; // không spam mỗi lần tab kia gõ
        draftWarnAt = now;
        TA.ui.toast('Đề này cũng đang được viết ở một cửa sổ khác. Câu nào chỉ viết ở một cửa sổ thì được giữ; cùng viết một câu thì Nhịp dùng bản gõ sau và cất bản kia, chọn lại được ở màn bắt đầu của đề.', { type: 'info', timeout: 9000 });
      };
      window.addEventListener('storage', onDraftStorage);
      // Rời tab rồi quay lại: clipboard thật có thể đã đổi, để phím Ctrl V dùng lại clipboard thật.
      const onBlur = () => { clipInSync = true; };
      window.addEventListener('blur', onBlur);

      if (typeof ctx.guard === 'function') {
        // keepDom: nháp chỉ nằm trong trang đang mở, nên dữ liệu đổi (thêm từ, đồng bộ…) không được vẽ đè
        ctx.guard(() => (
          hasDirtyOrRunning()
            ? {
              title: 'Rời phòng luyện Writing?',
              message: runState === 'running'
                ? 'Đồng hồ vẫn chạy và bài viết chưa nộp. Bản nháp vẫn được giữ cục bộ, nhưng phiên làm bài hiện tại sẽ dừng.'
                : 'Còn câu chưa lưu. Bài viết vẫn nằm trong bản nháp trên máy này: lần sau mở đề, chọn “Khôi phục nháp” để lấy lại.',
              confirmLabel: 'Rời phòng luyện',
              cancelLabel: 'Ở lại',
              danger: true,
            }
            : null
        ), { keepDom: true });
      }

      ctx.cleanup(() => {
        alive = false;
        if (autosaveTimer) { clearInterval(autosaveTimer); autosaveTimer = null; }
        if (sectionAbort) { try { sectionAbort.abort(); } catch { /* ignore */ } sectionAbort = null; }
        window.removeEventListener('beforeunload', onBeforeUnload);
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('storage', onDraftStorage);
        window.removeEventListener('blur', onBlur);
        dropEmptyAttempt();
      });

      // Báo cho trình đọc màn hình qua vùng thông báo chung: câu mới, phần mới, còn 5 phút, còn 1 phút (không báo từng giây).
      let lastSaid = '';
      const sayLive = (text) => {
        if (!text || text === lastSaid) return;
        lastSaid = text;
        if (TA.ui && typeof TA.ui.announce === 'function') TA.ui.announce(text);
      };

      const setHeading = (title, sub = '') => {
        if (headingEl) headingEl.textContent = title;
        if (subEl) subEl.textContent = sub;
      };

      // Bước mới (hướng dẫn, câu khác) mở ở đầu trang: giữ vị trí cuộn cũ thì tranh và từ gợi ý trôi lên dưới thanh dính ở cửa sổ thấp.
      // Vẽ lại cùng một bước (chọn câu ở màn bắt đầu) không cuộn.
      let lastStepKey = '';
      const setPhase = (label, tone = 'outline', stepKey = '') => {
        const key = stepKey || `${label}|${currentQ || 0}`;
        if (key !== lastStepKey) {
          lastStepKey = key;
          if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
        }
        if (!phaseEl) return;
        phaseEl.textContent = label;
        phaseEl.className = `chip chip--${tone}`;
      };

      const setNote = (text) => {
        if (!noteEl) return;
        noteEl.textContent = text || '';
        noteEl.hidden = !text;
      };

      const setSaveLabel = (text) => {
        if (saveStateEl) saveStateEl.textContent = runState === 'done' ? '' : (text || '');
      };

      function activeSeconds(q) {
        const a = answers[q];
        if (!a) return 0;
        return a.activeS + (a.shownAt !== null ? (performance.now() - a.shownAt) / 1000 : 0);
      }

      function leaveQuestion(q) {
        if (q == null || !answers[q]) return;
        const a = answers[q];
        a.activeS = activeSeconds(q);
        a.shownAt = null;
        a.dirty = true;
      }

      function tooLongNote(q) {
        return `Câu ${q} dài ${formatCount(charCount(answers[q] && answers[q].text))} ký tự, quá giới hạn ${formatCount(MAX_ANSWER_CHARS)} ký tự (khoảng 3.000 từ) mà bộ máy nhận. Hãy cắt bớt; bản nháp trên máy này vẫn giữ đủ.`;
      }

      // Bài làm không còn trên bộ máy (bị xoá ở tab khác…): dừng phần thi ngay, khỏi viết tiếp vô ích.
      function noteSessionGone(kind) {
        if (sessionLost) return;
        sessionLost = kind;
        if (sectionAbort) { try { sectionAbort.abort(); } catch { /* ignore */ } }
      }

      async function saveOne(q, keepalive = false) {
        const a = answers[q];
        if (!a || !a.dirty || !sessionId || sessionLost) return;
        if (charCount(a.text) > MAX_ANSWER_CHARS) {
          // Bộ máy chắc chắn từ chối (422): không gửi, báo đúng lý do thay vì "lỗi kết nối".
          a.problem = 'too-long';
          if (alive) {
            setSaveLabel('Chưa lưu được');
            setNote(tooLongNote(q));
          }
          return;
        }
        a.dirty = false;
        const body = { answer: a.text, active_s: activeSeconds(q) };
        // Trình duyệt bỏ qua yêu cầu keepalive quá 64 KB mà không báo: bài dài thì gửi thường, nháp trên máy vẫn giữ đủ
        const light = keepalive && new TextEncoder().encode(JSON.stringify(body)).length < 60000;
        try {
          await TA.sw.api.put(`/writing/sessions/${encodeURIComponent(sessionId)}/answers/${q}`, body, { keepalive: light });
          a.problem = null;
          a.error = '';
          if (alive) {
            setSaveLabel('Đã lưu nháp');
            setNote('');
          }
        } catch (err) {
          a.dirty = true;
          a.problem = saveProblem(err, a.text);
          a.error = (err && (err.userMessage || err.message)) || 'lỗi kết nối';
          if (a.problem === 'gone' || a.problem === 'submitted') noteSessionGone(a.problem);
          if (alive) {
            setSaveLabel('Chưa lưu được');
            setNote(a.problem === 'too-long' ? tooLongNote(q) : `Chưa lưu được câu ${q}: ${a.error}`);
          }
        }
      }

      // Thoát giữa chừng mà chưa viết chữ nào: xoá lượt trống để "Bài đã làm" không có dòng "Đang làm 0 từ".
      function emptyAttemptPending() {
        return Boolean(sessionId) && !attemptReused && !sessionLost && runState === 'running'
          && Object.values(answers).every((a) => !String((a && a.text) || '').trim());
      }
      function dropEmptyAttempt(keepalive = false) {
        if (!emptyAttemptPending()) return;
        const id = sessionId;
        sessionId = null;
        try {
          Promise.resolve(TA.sw.api.del(`/writing/sessions/${encodeURIComponent(id)}`, { keepalive })).catch(() => {});
        } catch { /* bộ máy tắt: lượt trống còn lại, xoá tay được ở Bài đã làm */ }
      }

      function saveDirty() {
        saveDraft(clockNow);
        saveChain = saveChain.then(() => Promise.all(Object.keys(answers).map((q) => saveOne(Number(q), false))));
        return saveChain;
      }

      function countdown(seconds, signal) {
        const dur = Math.max(0, Number(seconds) || 0) / speed;
        if (clockBox) clockBox.hidden = false;
        // Chỉ báo mốc mà đồng hồ đi qua: làm tiếp từ nháp còn ít giờ thì không báo mốc đã qua rồi
        let say5 = seconds > 300;
        let say1 = seconds > 60;
        const paintClock = (remReal) => {
          if (say5 && remReal <= 300) { say5 = false; sayLive('Còn 5 phút.'); }
          if (say1 && remReal <= 60) { say1 = false; sayLive('Còn 1 phút.'); }
          if (!timerEl) return;
          timerEl.textContent = TA.sw.formatTimer(remReal);
          if (clockNow) clockNow.left = remReal;
          timerEl.classList.toggle('is-low', remReal <= 60);
        };
        paintClock(seconds);
        if (dur <= 0) return Promise.resolve('time');
        return new Promise((resolve) => {
          const t0 = performance.now();
          let done = false;
          let iv = null;
          const finish = (why) => {
            if (done) return;
            done = true;
            if (iv) clearInterval(iv);
            resolve(why);
          };
          iv = setInterval(() => {
            const elapsed = (performance.now() - t0) / 1000;
            const rem = Math.max(0, dur - elapsed);
            paintClock(rem * speed);
            if (rem <= 0) finish('time');
          }, 200);
          if (signal) {
            const onAbort = () => finish('stopped');
            if (signal.aborted) { onAbort(); return; }
            signal.addEventListener('abort', onAbort, { once: true });
          }
        });
      }

      // ---- Start screen ----
      function renderStartScreen() {
        if (!stageEl || !exam) return;
        const items = exam.data.items || [];
        const localDraft = loadLocalDraft(examId);
        const drafted = draftQuestions(localDraft);
        const draftQs = drafted.map((x) => x.q);
        const onlyDraft = drafted.length > 0 && drafted.length < items.length && !(selectedQs.size === draftQs.length && draftQs.every((q) => selectedQs.has(q)));
        const openPicker = (ctx.query && ctx.query.pick === '1') || pickerTouched || selectedQs.size < items.length;
        const sections = TA.sw.writingSectionsFor([...selectedQs]);
        const clocks = sections.map((sec) => ({ sec, left: draftClock(localDraft, sec.qs, sec.seconds) })).filter((x) => x.left != null);
        const totalMin = Math.round(sections.reduce((s, sec) => s + sec.seconds, 0) / 60);
        const srTitle = $('[data-sw-wr-sr-title]');
        if (srTitle) srTitle.textContent = `${exam.title} · Phòng luyện Writing`;

        if (clockBox) clockBox.hidden = true;
        if (navEl) navEl.innerHTML = '';
        setHeading(exam.title, 'Writing · 8 câu chuẩn TOEIC');
        setPhase('Sẵn sàng', 'outline');
        setSaveLabel('');

        const focusSel = focusSelectorWithin(stageEl);
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack sw-start-card">
            <div class="card__head">
              <h2 class="card__title">${TA.icon('pen')}${exam.title}</h2>
              <span class="chip chip--info">Tổng ${totalMin} phút · ${selectedQs.size} câu</span>
            </div>

            <ul class="sw-start-bullets small">
              <li>Thời gian chuẩn TOEIC: <strong>Câu 1–5</strong> chung 8 phút (tự chia 96 giây/tranh khi luyện câu lẻ), <strong>Câu 6</strong> 10 phút, <strong>Câu 7</strong> 10 phút, <strong>Câu 8</strong> 30 phút.</li>
              <li>Câu 1–5 qua lại tự do bằng <strong>Câu trước / Câu tiếp</strong>. Từ câu 6 trở đi, rời phần là không quay lại được.</li>
              <li>Tự đếm từ theo thời gian thực, tự lưu nháp cục bộ trên máy và lưu về bộ máy Nói &amp; Viết (phần mềm chạy trên máy bạn để nghe và chấm) mỗi 5 giây.</li>
            </ul>

            ${drafted.length ? html`
              <div class="sw-draft-banner">
                <div class="stack-sm">
                  <label class="check small">
                    <input type="checkbox" data-sw-wr-restore ${restoreDraft ? 'checked' : ''}>
                    <span>Khôi phục nháp ${drafted.map((x) => `Câu ${x.q} (${x.words} từ)`).join(', ')}, lưu lúc ${TA.sw.formatDateTime(localDraft.updatedAt)}</span>
                  </label>
                  ${clocks.length ? html`
                    <label class="check small">
                      <input type="checkbox" data-sw-wr-keep-clock ${keepClock ? 'checked' : ''}>
                      <span>Đồng hồ chạy tiếp: ${clocks.map((x) => `${questionsLabel(x.sec.qs)} còn ${TA.sw.formatTimer(x.left)}`).join(', ')}</span>
                    </label>` : ''}
                  ${Object.entries((localDraft && localDraft.other) || {}).map(([q, t]) => html`<details class="small"><summary>Câu ${q} còn một bản khác (${TA.sw.countWords(t)} từ), viết ở cửa sổ khác</summary>
                    <p lang="en" style="white-space:pre-wrap;margin:6px 0">${t}</p>
                    <button type="button" class="btn btn--sm" data-sw-wr-use-other="${q}">Dùng bản này</button></details>`)}
                </div>
                <div class="row-wrap">
                  ${onlyDraft ? html`<button type="button" class="btn btn--sm" data-sw-wr-draft-only>Chỉ làm tiếp Câu ${draftQs.join(', ')}</button>` : ''}
                  <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-clear-draft>Xoá nháp cũ</button>
                </div>
              </div>` : ''}

            ${renderQuestionPicker(items, selectedQs, openPicker)}

            <div class="stack-sm">
              <label class="check small">
                <input type="checkbox" data-sw-wr-self ${selfStudy ? 'checked' : ''}>
                Chế độ tự luyện (không cần AI): hiện khung trả lời, cụm từ ăn điểm &amp; bài mẫu tham khảo theo câu
              </label>
              <label class="check small">
                <input type="checkbox" data-sw-wr-strict ${strictMode ? 'checked' : ''}>
                Chế độ Thi thật (tắt phím Ctrl C, X, V, Z, Y và tắt kiểm chính tả, dùng thanh Copy/Cut/Paste/Undo/Redo như bài thi trên máy)
              </label>
              <label class="check small">
                <input type="checkbox" data-sw-wr-directions ${withDirections ? 'checked' : ''}>
                Hiển thị màn hướng dẫn (Directions) trước mỗi Part
              </label>
            </div>

            <div class="row-wrap sw-start-actions">
              <button type="button" class="btn btn--primary" data-sw-wr-begin ${selectedQs.size ? '' : html` disabled aria-describedby="sw-wr-begin-why"`}>
                ${TA.icon('play')}${!selectedQs.size ? 'Chọn câu để bắt đầu' : selectedQs.size === items.length ? 'Bắt đầu làm đủ 8 câu' : `Bắt đầu luyện ${selectedQs.size} câu`}
              </button>
              ${inQueue
                ? html`<a class="btn btn--ghost" href="#/sw/practice">${TA.icon('chevron-left')}Về danh sách nối tiếp</a>`
                : html`<a class="btn btn--ghost" href="#/sw">${TA.icon('chevron-left')}Quay lại thư viện</a>`}
            </div>
            ${selectedQs.size ? '' : html`<p class="xs muted" id="sw-wr-begin-why" data-sw-wr-begin-why>Chưa chọn câu nào. Chọn ít nhất một câu ở khung chọn câu.</p>`}
          </section>`);
        if (focusSel) {
          const again = stageEl.querySelector(focusSel) || stageEl.querySelector('[data-sw-wr-begin]');
          if (again && !again.disabled) again.focus({ preventScroll: true });
        }
      }

      // ---- Directions screen ----
      // auto: đổi phần vì hết giờ. Khi đó không đặt focus vào nút Tiếp tục (chữ đang gõ không được bấm nhầm nút)
      // và nút chỉ nhận cú bấm sau khoảng nghỉ ngắn.
      function showDirections(part, sec, auto) {
        const d = WRITING_PARTS[part];
        if (!d || !stageEl) return Promise.resolve();
        // Đồng hồ chạy tiếp từ nháp thì dòng giờ nói đúng số giây còn lại, khớp với đồng hồ sắp chạy
        const left = part === 1 && sec && restoreDraft && keepClock ? draftClock(startDraft, sec.qs, sec.seconds) : null;
        const lineSec = left != null ? { ...sec, seconds: left } : sec;
        const paras = part === 1 && sec ? d.paras.map((p, i) => (i === 2 ? part1TimeLine(lineSec) : p)) : d.paras;
        const viParas = (d.vi || []).map((p, i) => (p == null ? (part === 1 && sec ? part1TimeLineVi(lineSec) : '') : p)).filter(Boolean);
        const notice = takeNotice();
        const readyAt = performance.now() + (auto ? INPUT_PAUSE_MS : CLICK_GUARD_MS) / speed;
        setHeading('TOEIC Writing', `Part ${part}`);
        setPhase('Hướng dẫn', 'info', `huong-dan-${part}`);
        sayLive(`Phần ${part}: hướng dẫn. Bấm Tiếp tục để bắt đầu tính giờ.`);
        if (clockBox) clockBox.hidden = true;
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack sw-directions" lang="en">
            ${notice ? html`<p class="small sw-room__note sw-wr-timeup" role="status" lang="vi">${notice}</p>` : ''}
            <h2>${d.title}</h2>
            ${paras.map((p, i) => html`<p>${i === 0 ? html`<strong>Directions: </strong>` : ''}${p}</p>`)}
            ${d.example ? html`
              <div class="sw-w-example">
                <p><strong>Example.</strong> Words: <strong>${d.example[0]}</strong></p>
                <p>Sample response: ${d.example[1]}</p>
              </div>` : ''}
            ${viParas.length ? html`<details lang="vi" class="sw-directions__vi"><summary>Xem bản tiếng Việt</summary>${viParas.map((p) => html`<p>${p}</p>`)}</details>` : ''}
            <p class="small muted" lang="vi">Bấm <strong>Tiếp tục</strong> để bắt đầu tính giờ cho phần này.${part === 1 && (!sec || sec.qs.length > 1) ? ' Chuyển câu bằng nút Câu trước / Câu tiếp.' : ''}</p>
          </section>`);
        return new Promise((resolve) => {
          if (navEl) {
            navEl.innerHTML = String(html`<button type="button" class="btn btn--primary btn--sm" data-sw-wr-continue>Tiếp tục ${TA.icon('chevron-right')}</button>`);
            const btn = navEl.querySelector('[data-sw-wr-continue]');
            if (btn) {
              // Bấm đúp: cú thứ hai rơi vào nút mới hiện đúng chỗ này, nên bỏ qua cú bấm quá sớm.
              btn.addEventListener('click', () => {
                if (performance.now() < readyAt) return;
                resolve();
              });
              if (!auto) btn.focus();
            } else {
              resolve();
            }
          } else {
            resolve();
          }
        });
      }

      // ---- Question editor ----
      function renderQuestionView(q, sec, view = {}) {
        const item = byQ[q];
        const a = answers[q];
        if (!item || !a || !stageEl) return;

        const wc = TA.sw.countWords(a.text);
        let promptHtml;
        if (item.task === 'write_sentence') {
          const words = Array.isArray(item.words) ? item.words : [];
          promptHtml = html`
            <div class="sw-wr-prompt">
              <p class="small" lang="en"><strong>Directions:</strong> Write ONE sentence based on the picture, using the TWO words or phrases under it. You may change the forms of the words and use them in any order.</p>
              <div class="sw-wr-pic-wrap">
                <img class="sw-wr-picture" src="${mediaUrl(examId, item.image)}" alt="Tranh câu ${q}">
              </div>
              <p class="sw-wr-words" lang="en">${words.join(' / ')}</p>
            </div>`;
        } else if (item.task === 'respond_email') {
          const m = item.email || {};
          const head = [['Subject', m.subject], ['Sent', m.sent]].filter(([, v]) => v);
          promptHtml = html`
            <div class="sw-wr-prompt">
              <p class="small" lang="en"><strong>Directions:</strong> Read the e-mail below.</p>
              <article class="sw-wr-email" lang="en" aria-label="E-mail">
                ${head.length ? html`<dl class="sw-wr-email__head">${head.map(([k, v]) => html`<dt>${k}:</dt><dd>${v}</dd>`)}</dl>` : ''}
                ${String(m.body || '').split(/\n+/).map((p) => html`<p>${p}</p>`)}
              </article>
              <p class="small" lang="en"><strong>Directions:</strong> ${item.directions || ''}</p>
            </div>`;
        } else {
          promptHtml = html`
            <div class="sw-wr-prompt">
              <p class="small" lang="en"><strong>Directions:</strong> Read the question below. You have 30 minutes to plan, write, and revise your essay. Typically, an effective essay will contain a minimum of 300 words.</p>
              <p class="sw-wr-question" lang="en">${item.question || ''}</p>
            </div>`;
        }

        const isEssay = item.task === 'opinion_essay';
        const qPills = sec.qs.length > 1
          ? html`
            <div class="sw-wr-pills" role="navigation" aria-label="Chuyển nhanh câu 1–5">
              ${sec.qs.map((num, idx) => html`
                <button
                  type="button"
                  class="toggle sw-wr-pill"
                  data-sw-wr-jump="${idx}"
                  aria-pressed="${num === q ? 'true' : 'false'}"
                >Câu ${num}${answers[num] && answers[num].text.trim() ? ' ✓' : ''}</button>`)}
            </div>`
          : '';

        const guideHtml = selfStudy && TA.swSelfCheck
          ? TA.swSelfCheck.renderPracticeGuide(item, { open: false }) : '';

        stageEl.innerHTML = String(html`
          <section class="card sw-wr-card${isEssay || item.task === 'respond_email' ? ' sw-wr-card--split' : ''}">
            ${view.notice ? html`<p class="small sw-room__note sw-wr-timeup" role="status" lang="vi">${view.notice}</p>` : ''}
            ${qPills}
            <div class="sw-wr-layout${isEssay || item.task === 'respond_email' ? ' sw-wr-layout--split' : item.task === 'write_sentence' ? ' sw-wr-layout--pic' : ''}">
              ${promptHtml}
              <div class="sw-wr-editor">
                <div class="sw-wr-toolbar" role="toolbar" aria-label="Công cụ soạn thảo" aria-controls="sw-wr-area-${q}">
                  <div class="row-wrap">
                    <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-tool="copy">Copy</button>
                    <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-tool="cut">Cut</button>
                    <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-tool="paste">Paste</button>
                    <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-tool="undo">Undo</button>
                    <button type="button" class="btn btn--ghost btn--sm" data-sw-wr-tool="redo">Redo</button>
                  </div>
                  <span class="chip ${isEssay && wc >= 300 ? 'chip--accent' : 'chip--outline'} sw-wr-count" data-sw-wr-count>
                    ${isEssay ? `Số từ: ${wc} / 300+` : `Số từ: ${wc}`}
                  </span>
                </div>
                <label class="sr-only" for="sw-wr-area-${q}">Bài viết câu ${q}</label>
                <textarea
                  id="sw-wr-area-${q}"
                  class="input sw-wr-textarea"
                  lang="en"
                  rows="${isEssay ? '16' : item.task === 'respond_email' ? '12' : '5'}"
                  spellcheck="${strictMode ? 'false' : 'true'}"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  placeholder="${item.task === 'write_sentence' ? 'Viết một câu tiếng Anh dùng đủ 2 từ cho sẵn…' : 'Nhập bài viết tiếng Anh tại đây…'}"
                  maxlength="${MAX_ANSWER_CHARS}"
                  data-sw-wr-textarea
                >${a.text}</textarea>
              </div>
            </div>
            ${guideHtml}
          </section>`);

        const area = stageEl.querySelector('[data-sw-wr-textarea]');
        const countEl = stageEl.querySelector('[data-sw-wr-count]');
        if (!area) return;

        const snap = () => ({ v: area.value, s: area.selectionStart, e: area.selectionEnd });
        // Con trỏ ở cuối bài: quay lại câu hay khôi phục nháp rồi gõ tiếp thì chữ nối vào sau, không chèn lên đầu.
        const caretToEnd = () => {
          const end = area.value.length;
          area.setSelectionRange(end, end);
          area.scrollTop = area.scrollHeight;
        };
        caretToEnd();
        a.lastSnap = snap();

        const syncText = () => {
          a.text = area.value;
          a.dirty = true;
          const n = TA.sw.countWords(area.value);
          if (countEl) {
            countEl.textContent = isEssay ? `Số từ: ${n} / 300+` : `Số từ: ${n}`;
            countEl.className = `chip ${isEssay && n >= 300 ? 'chip--accent' : 'chip--outline'} sw-wr-count`;
          }
          setSaveLabel('Chưa lưu…');
          if (charCount(area.value) >= MAX_ANSWER_CHARS) {
            setNote(charCount(area.value) > MAX_ANSWER_CHARS
              ? tooLongNote(q)
              : `Câu ${q} đã chạm giới hạn ${formatCount(MAX_ANSWER_CHARS)} ký tự (khoảng 3.000 từ); phần dán thêm bị cắt bớt.`);
          }
          saveDraft(clockNow);
          if (TA.activeVocab && targets.length && targetsEl) {
            TA.activeVocab.updateBar(targetsEl, targets, allAnswersText());
          }
        };

        const remember = () => {
          a.undo.push(a.lastSnap);
          if (a.undo.length > 500) a.undo.shift();
          a.redo.length = 0;
        };

        const restore = (to) => {
          area.value = to.v;
          area.setSelectionRange(to.s, to.e);
          a.lastSnap = to;
          a.lastTyped = 0;
          syncText();
        };

        const doUndo = () => {
          if (!a.undo.length) return;
          a.redo.push(snap());
          restore(a.undo.pop());
        };
        const doRedo = () => {
          if (!a.redo.length) return;
          a.undo.push(snap());
          restore(a.redo.pop());
        };

        const replaceSelection = (raw) => {
          // setRangeText bỏ qua maxlength: tự cắt theo ký tự Unicode (Array.from) để không cắt đôi emoji/surrogate pair.
          const kept = area.value.slice(0, area.selectionStart) + area.value.slice(area.selectionEnd);
          const room = Math.max(0, MAX_ANSWER_CHARS - Array.from(kept).length);
          const chars = Array.from(String(raw ?? ''));
          const txt = chars.length > room ? chars.slice(0, room).join('') : String(raw ?? '');
          remember();
          area.setRangeText(txt, area.selectionStart, area.selectionEnd, 'end');
          a.lastSnap = snap();
          a.lastTyped = 0;
          syncText();
        };

        area.addEventListener('input', (ev) => {
          const now = performance.now();
          // Bộ gõ tiếng Việt của Windows gửi insertCompositionText cho từng dấu: tính là đang gõ, để Hoàn tác lùi theo từ chứ không theo dấu
          const typing = ev.inputType === 'insertText' || ev.inputType === 'insertCompositionText';
          if (!typing || ev.data === ' ' || now - a.lastTyped > 1000) remember();
          a.lastTyped = typing ? now : 0;
          a.lastSnap = snap();
          syncText();
        });

        const selectedText = () => area.value.slice(area.selectionStart, area.selectionEnd);

        if (!strictMode) {
          // Tự luyện: nút và phím Ctrl là một. Hoàn tác do Nhịp giữ (sửa ô bằng mã làm lịch sử của trình duyệt lệch),
          // còn copy/cut/paste đi qua clipboard thật, rơi về bộ nhớ chung của Nhịp khi trình duyệt từ chối.
          area.addEventListener('copy', () => { const t = selectedText(); if (t) { sharedClip = t; clipInSync = true; } });
          area.addEventListener('cut', () => { const t = selectedText(); if (t) { sharedClip = t; clipInSync = true; } });
          area.addEventListener('paste', (ev) => {
            if (!sharedClip || clipInSync) return;
            ev.preventDefault();
            replaceSelection(sharedClip);
          });
          area.addEventListener('keydown', (ev) => {
            if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
            const key = String(ev.key || '').toLowerCase();
            if (key === 'z' && !ev.shiftKey) { ev.preventDefault(); doUndo(); }
            else if (key === 'y' || (key === 'z' && ev.shiftKey)) { ev.preventDefault(); doRedo(); }
          });
          area.addEventListener('beforeinput', (ev) => {
            if (ev.inputType === 'historyUndo') { ev.preventDefault(); doUndo(); }
            else if (ev.inputType === 'historyRedo') { ev.preventDefault(); doRedo(); }
          });
        }

        if (strictMode) {
          area.addEventListener('keydown', (ev) => {
            const key = String(ev.key || '').toLowerCase();
            // Chỉ chặn cắt/dán/hoàn tác như máy thi; để yên Ctrl +/-/0 (thu phóng), Ctrl F...
            const combo = (ev.ctrlKey || ev.metaKey) && !ev.altKey && ['c', 'x', 'v', 'z', 'y'].includes(key);
            const legacy = (key === 'insert' && (ev.ctrlKey || ev.shiftKey)) || (key === 'delete' && ev.shiftKey);
            if (combo || legacy) ev.preventDefault();
          });
          for (const t of ['copy', 'cut', 'paste', 'drop', 'dragstart', 'contextmenu']) {
            area.addEventListener(t, (ev) => ev.preventDefault());
          }
          area.addEventListener('beforeinput', (ev) => {
            if (/^history|^insertFrom(Paste|Drop|Yank)|^deleteByCut/.test(ev.inputType || '')) ev.preventDefault();
          });
        }

        const copyOut = (cut) => {
          const sel = selectedText();
          if (!sel) return;
          sharedClip = sel;
          clipInSync = false;
          let ok = false;
          try { ok = Boolean(document.execCommand(cut ? 'cut' : 'copy')); } catch { ok = false; }
          if (ok) { clipInSync = true; return; } // cut thật đã xoá chữ, sự kiện input lo phần hoàn tác
          try {
            navigator.clipboard.writeText(sel).then(() => { if (sharedClip === sel) clipInSync = true; }, () => {});
          } catch { /* không có clipboard: dùng bộ nhớ của Nhịp */ }
          if (cut) replaceSelection('');
        };

        const pasteIn = async () => {
          let text = !clipInSync && sharedClip ? sharedClip : '';
          if (!text) {
            try { text = String(await navigator.clipboard.readText()); } catch { text = ''; }
          }
          if (!text) text = sharedClip;
          if (text && area.isConnected !== false) replaceSelection(text);
          area.focus({ preventScroll: true });
        };

        for (const btn of stageEl.querySelectorAll('[data-sw-wr-tool]')) {
          btn.addEventListener('mousedown', (ev) => ev.preventDefault());
          btn.addEventListener('click', () => {
            const action = btn.dataset.swWrTool;
            if (!strictMode) {
              if (action === 'copy') copyOut(false);
              else if (action === 'cut') copyOut(true);
              else if (action === 'paste') { pasteIn(); return; }
              else if (action === 'undo') doUndo();
              else if (action === 'redo') doRedo();
              area.focus({ preventScroll: true });
              return;
            }
            const sel = selectedText();
            if (action === 'copy') {
              if (sel) a.clip = sel;
            } else if (action === 'cut') {
              if (sel) { a.clip = sel; replaceSelection(''); }
            } else if (action === 'paste') {
              if (a.clip) replaceSelection(a.clip);
            } else if (action === 'undo') {
              doUndo();
            } else if (action === 'redo') {
              doRedo();
            }
            area.focus({ preventScroll: true });
          });
        }

        if (view.auto) {
          // Màn hình tự đổi vì hết giờ: chữ người học đang gõ dở không được rơi vào ô mới.
          area.readOnly = true;
          area.setAttribute('aria-busy', 'true');
          setTimeout(() => {
            area.readOnly = false;
            area.removeAttribute('aria-busy');
            const act = document.activeElement;
            if (alive && area.isConnected !== false && (!act || act === document.body || act === area)) area.focus({ preventScroll: true });
          }, INPUT_PAUSE_MS / speed);
        }

        area.focus({ preventScroll: true });
      }

      async function runSection(sec, finalQ, entry = {}) {
        let resolveDone;
        const completed = new Promise((r) => { resolveDone = r; });
        const many = sec.qs.length > 1;
        // Tạo trước khi vẽ câu đầu: hộp xác nhận chuyển phần dùng signal này để tự đóng khi hết giờ.
        const ctrl = new AbortController();
        sectionAbort = ctrl;
        let confirming = false;
        // Vào phần mới (kể cả bấm đúp Tiếp tục ở Directions): bỏ qua cú bấm nút điều hướng ngay lúc đầu.
        navReadyAt = performance.now() + (entry.auto ? INPUT_PAUSE_MS : CLICK_GUARD_MS) / speed;

        const showIdx = (idx, view = {}) => {
          leaveQuestion(currentQ);
          saveDirty();
          const q = sec.qs[idx];
          currentQ = q;
          answers[q].shownAt = performance.now();
          setHeading(`Câu ${q} / 8`, TA.sw.taskLabel(byQ[q].task));
          setPhase(`Part ${sec.part} · Câu ${q}`, 'info');
          sayLive(`Câu ${q}. ${TA.sw.taskLabel(byQ[q].task)}`);
          renderQuestionView(q, sec, view);

          for (const pill of stageEl.querySelectorAll('[data-sw-wr-jump]')) {
            pill.addEventListener('click', () => {
              const target = Number(pill.dataset.swWrJump);
              if (Number.isInteger(target) && target !== idx) showIdx(target);
            });
          }

          const isLast = idx === sec.qs.length - 1;
          const finishLabel = q === finalQ ? 'Nộp bài Writing' : 'Hoàn thành & sang phần tiếp';
          if (navEl) {
            navEl.innerHTML = String(html`
              ${many ? html`<button type="button" class="btn btn--sm" data-sw-wr-back ${idx === 0 ? 'disabled' : ''}>${TA.icon('chevron-left')}Câu trước</button>` : ''}
              ${isLast
                ? html`<button type="button" class="btn btn--primary btn--sm" data-sw-wr-complete>${finishLabel}${TA.icon('chevron-right')}</button>`
                : html`<button type="button" class="btn btn--primary btn--sm" data-sw-wr-next>Câu tiếp${TA.icon('chevron-right')}</button>`}`);
            const backBtn = navEl.querySelector('[data-sw-wr-back]');
            const nextBtn = navEl.querySelector('[data-sw-wr-next]');
            const compBtn = navEl.querySelector('[data-sw-wr-complete]');
            const ready = () => performance.now() >= navReadyAt;
            if (backBtn) backBtn.addEventListener('click', () => { if (ready()) showIdx(idx - 1); });
            if (nextBtn) nextBtn.addEventListener('click', () => { if (ready()) showIdx(idx + 1); });
            if (compBtn) {
              compBtn.addEventListener('click', async () => {
                if (confirming || ctrl.signal.aborted || !ready()) return;
                confirming = true;
                const isEnd = sec.qs.includes(finalQ);
                const blank = sec.qs.filter((n) => !String((answers[n] && answers[n].text) || '').trim());
                const blankNote = blank.length ? ` Chưa viết: ${questionsLabel(blank)}.` : '';
                const ok = await confirmUntil({
                  title: isEnd ? 'Nộp bài Writing?' : 'Chuyển sang phần tiếp theo?',
                  message: (isEnd
                    ? `Bài Writing sẽ được nộp và không thể quay lại sửa ${questionsLabel(sec.qs)}.`
                    : `Bạn sẽ không thể quay lại ${questionsLabel(sec.qs)} sau khi chuyển phần.`) + blankNote,
                  confirmLabel: isEnd ? 'Nộp bài' : 'Tiếp tục',
                  cancelLabel: 'Ở lại làm tiếp',
                  danger: false,
                }, ctrl.signal);
                confirming = false;
                if (ok) resolveDone('complete');
              });
            }
          }
        };

        showIdx(0, { notice: takeNotice(), auto: entry.auto });
        const saved = restoreDraft && keepClock ? draftClock(startDraft, sec.qs, sec.seconds) : null;
        clockNow = { key: sec.qs.join(','), left: saved ?? sec.seconds };
        const timeUp = countdown(clockNow.left, ctrl.signal);
        const why = await Promise.race([completed, timeUp]);
        ctrl.abort();
        sectionAbort = null;
        leaveQuestion(currentQ);
        currentQ = null;
        await saveDirty();
        return why === 'time' ? 'time' : 'complete';
      }

      /** Lượt dở trong nháp còn dùng được: còn trên bộ máy, chưa nộp, đúng các câu đang chọn. Không thì null. */
      async function reusableAttempt(draft, qs) {
        const at = draft && draft.attempt;
        if (!at || !at.id) return null;
        const same = (list) => Array.isArray(list) && list.length === qs.length && [...list].map(Number).sort((a, b) => a - b).every((x, i) => x === qs[i]);
        if (!same(at.qs)) return null;
        try {
          const ses = await TA.sw.api.get(`/writing/sessions/${encodeURIComponent(at.id)}`);
          if (!ses || ses.completed_at || !same(ses.questions)) return null;
          const byQ = {};
          for (const a of ses.answers || []) byQ[a.q] = { text: String(a.answer || ''), activeS: Math.max(0, Number(a.active_s) || 0) };
          return { id: String(at.id), byQ };
        } catch {
          return null; // đã xoá hoặc không hỏi được: làm như trước, tạo lượt mới
        }
      }

      async function beginExam() {
        if (runState !== 'ready' || !exam) return;
        const qs = [...selectedQs].sort((a, b) => a - b);
        if (!qs.length) return;
        // Chặn lần bấm thứ hai trong lúc chờ POST /writing/sessions: bấm đúp từng tạo hai lượt làm
        // và hai vòng tự lưu chạy song song.
        runState = 'starting';
        const beginBtn = $('[data-sw-wr-begin]');
        if (beginBtn) beginBtn.disabled = true;
        const allQs = (exam.data.items || []).map((i) => i.q);
        const isPractice = qs.length < allQs.length;
        const sections = TA.sw.writingSectionsFor(qs);
        const finalQ = qs[qs.length - 1];
        const localDraft = restoreDraft ? loadLocalDraft(examId) : null;
        startDraft = localDraft;

        try {
          // Khôi phục nháp: lượt dở cũ còn nhận bài, cùng bộ câu thì làm tiếp lượt đó, không để thêm một lượt "Đang làm"
          const old = localDraft ? await reusableAttempt(localDraft, qs) : null;
          if (!alive) return;
          let created;
          if (old) created = { session_id: old.id };
          else {
            created = await TA.sw.api.post('/writing/sessions', {
              exam_id: examId,
              questions: isPractice ? qs : null,
            });
          }
          if (!alive) return;
          sessionId = created.session_id;
          attemptQs = qs;
          attemptReused = Boolean(old);
          if (TA.activeVocab && targets.length) {
            TA.activeVocab.saveForSession('writing', sessionId, targets);
          }
          for (const q of qs) {
            const kept = old && old.byQ[q];
            // Chữ trong nháp trước; câu nháp bỏ trống mà lượt cũ có chữ thì giữ chữ của lượt cũ
            const initial = (localDraft && localDraft.answers && localDraft.answers[q]) || (kept && kept.text) || '';
            answers[q] = {
              text: initial,
              draftSeen: String((localDraft && localDraft.answers && localDraft.answers[q]) || ''),
              dirty: Boolean(initial),
              activeS: (kept && kept.activeS) || 0,
              shownAt: null,
              clip: '',
              undo: [],
              redo: [],
              lastSnap: { v: initial, s: initial.length, e: initial.length },
              lastTyped: 0,
            };
          }

          runState = 'running';
          renderTargetsBar();
          autosaveTimer = setInterval(() => { saveDirty(); }, AUTOSAVE_MS);

          let lastPart = 0;
          let auto = false; // phần này mở ra do hết giờ phần trước
          for (let i = 0; i < sections.length; i++) {
            const sec = sections[i];
            if (!alive) return;
            if (sessionLost) break;
            if (withDirections && sec.part !== lastPart) {
              await showDirections(sec.part, sec, auto);
              if (!alive) return;
              if (sessionLost) break;
            }
            lastPart = sec.part;
            const why = await runSection(sec, finalQ, { auto });
            if (!alive) return;
            auto = why === 'time' && i < sections.length - 1 && !sessionLost;
            if (why === 'time' && !sessionLost) {
              if (i < sections.length - 1) {
                const nextQs = sections[i + 1].qs;
                pendingNotice = `Hết giờ ${questionsLabel(sec.qs)}. Nhịp đã lưu bài và chuyển sang ${questionsLabel(nextQs.slice(0, 1))}${nextQs.length > 1 ? ' (cùng phần)' : ''}.`;
              } else {
                timedOutFinal = true;
              }
            }
          }
          if (sessionLost) { showSessionLost(); return; }

          if (autosaveTimer) { clearInterval(autosaveTimer); autosaveTimer = null; }
          runState = 'saving';
          renderTargetsBar();
          if (clockBox) clockBox.hidden = true;
          if (navEl) navEl.innerHTML = '';
          setHeading(exam.title, 'Đang lưu và nộp bài Writing…');
          setPhase('Đang nộp', 'info');
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack">
              ${timedOutFinal ? html`<p class="small sw-room__note sw-wr-timeup" role="status">Hết giờ. Nhịp đang nộp bài của bạn.</p>` : ''}
              <h2 class="card__title">Đang lưu bài viết…</h2>
              <p class="small muted">Đừng đóng trang cho tới khi hoàn tất nộp bài.</p>
            </section>`);

          await saveDirty();
          while (alive && !sessionLost && Object.values(answers).some((a) => a.dirty)) {
            setPhase('Chưa lưu được', 'danger');
            renderUnsavedCard();
            const act = await waitAction();
            if (!alive) return;
            if (act === 'trim') {
              for (const a of Object.values(answers)) {
                if (a.dirty && charCount(a.text) > MAX_ANSWER_CHARS) {
                  a.text = trimToLimit(a.text);
                  a.problem = null;
                }
              }
            }
            setPhase('Đang nộp', 'info');
            await saveDirty();
          }
          if (!alive) return;
          if (sessionLost) { showSessionLost(); return; }

          // Nộp lỗi (bộ máy khởi động lại, mất kết nối…): mọi câu đã lưu, cho nộp lại tại chỗ
          // hoặc nộp sau ở trang xem lại, thay vì thẻ cụt.
          for (;;) {
            try {
              await TA.sw.api.post(`/writing/sessions/${encodeURIComponent(sessionId)}/finish`, {});
              break;
            } catch (err) {
              if (!alive) return;
              if (Number(err && err.status) === 404) { sessionLost = 'gone'; showSessionLost(); return; }
              runState = 'error'; // bài đã lưu hết: rời trang không mất gì, không cần hỏi chặn
              setHeading(exam.title, 'Bài viết đã lưu, chưa nộp');
              setPhase('Chưa nộp', 'danger');
              stageEl.innerHTML = String(html`
                <section class="card card--roomy stack" role="alert" data-sw-wr-finish-failed>
                  <h2 class="card__title sw-error-text">${TA.icon('alert')}Chưa nộp được bài Writing</h2>
                  <p class="small">${(err && (err.userMessage || err.message)) || 'Lỗi kết nối.'}</p>
                  <p class="small muted">Bài viết đã được lưu, không mất gì. Bấm <strong>Nộp lại</strong> khi bộ máy Nói &amp; Viết (phần mềm chạy trên máy bạn để nghe và chấm) sẵn sàng, hoặc mở <strong>Bài đã làm</strong> → bài này → <strong>Nộp bài với phần đã lưu</strong> để nộp sau.</p>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--primary btn--sm" data-sw-wr-retry-finish>${TA.icon('repeat')}Nộp lại</button>
                    <a class="btn btn--sm" href="#/sw/writing-review/${encodeURIComponent(sessionId)}">Xem bài đã lưu</a>
                    <a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>
                  </div>
                </section>`);
              await waitAction();
              if (!alive) return;
              runState = 'saving';
              setHeading(exam.title, 'Đang nộp bài Writing…');
              setPhase('Đang nộp', 'info');
            }
          }
          if (!alive) return;
          clearLocalDraft(examId, qs);
          runState = 'done';
          const reviewPath = `/sw/writing-review/${encodeURIComponent(sessionId)}`;
          if (inQueue && TA.swQueueUi.finish({ examId, sessionId, stageEl, reviewHref: reviewPath })) {
            setHeading(exam.title, 'Đã nộp bài viết');
            setPhase('Đã nộp', 'outline');
            setSaveLabel('');
            TA.ui.toast(timedOutFinal ? 'Hết giờ. Đã nộp bài Writing.' : 'Đã nộp bài Writing.');
            return;
          }
          TA.ui.toast(timedOutFinal ? 'Hết giờ. Đã nộp bài Writing.' : 'Đã nộp bài Writing.');
          TA.router.navigate(reviewPath, { replace: true });
        } catch (err) {
          if (!alive) return;
          runState = 'error';
          if (autosaveTimer) { clearInterval(autosaveTimer); autosaveTimer = null; }
          if (sessionId) {
            saveDraft();
            for (const a of Object.values(answers)) a.dirty = false;
          }
          renderTargetsBar();
          if (clockBox) clockBox.hidden = true;
          if (navEl) navEl.innerHTML = '';
          setPhase('Lỗi', 'danger');
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Không tiếp tục được phiên Writing</h2>
              <p class="small">${(err && (err.userMessage || err.message)) || String(err)}</p>
              ${TA.sw.engineInstallHint(err && (err.userMessage || err.message)) ? html`<p class="small muted">${TA.sw.engineInstallHint(err && (err.userMessage || err.message))}</p>` : ''}
              ${sessionId ? html`<p class="small muted">Bài viết vẫn còn trong bản nháp trên máy này: mở lại đề và chọn “Khôi phục nháp” để làm tiếp.</p>` : ''}
              <div class="row-wrap">
                ${exam ? html`<button type="button" class="btn btn--primary btn--sm" data-sw-wr-restart>${TA.icon('repeat')}Thử lại</button>` : ''}
                <a class="btn ${exam ? 'btn--ghost' : 'btn--primary'} btn--sm" href="#/sw">Về Nói &amp; Viết</a>
              </div>
            </section>`);
        }
      }

      // Chờ người học bấm một nút trên thẻ lỗi (Lưu lại / Cắt bớt / Nộp lại); các nút gắn qua ctx.on.
      function waitAction() {
        return new Promise((resolve) => { pendingAction = resolve; });
      }
      function resolveAction(kind) {
        const done = pendingAction;
        pendingAction = null;
        if (done) done(kind);
      }

      function renderUnsavedCard() {
        const pending = Object.entries(answers).filter(([, a]) => a.dirty);
        const long = pending.filter(([, a]) => a.problem === 'too-long');
        const other = pending.filter(([, a]) => a.problem !== 'too-long');
        const offline = other.some(([, a]) => !a.problem || a.problem === 'retry');
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack" role="alert" data-sw-wr-unsaved>
            <h2 class="card__title sw-error-text">${TA.icon('alert')}Có câu chưa lưu được</h2>
            ${long.map(([q]) => html`<p class="small">${tooLongNote(q)}</p>`)}
            ${other.map(([q, a]) => html`<p class="small">Câu ${q}: ${a.error || 'lỗi kết nối'}</p>`)}
            <p class="small muted">Bài viết vẫn giữ nguyên trong trình duyệt và trong bản nháp trên máy này.${offline ? html` Nếu Nhịp đã tắt, bấm biểu tượng <strong>Nhịp TOEIC</strong> để mở lại rồi bấm Lưu lại.` : ''}</p>
            <div class="row-wrap">
              ${long.length ? html`<button type="button" class="btn btn--primary btn--sm" data-sw-wr-trim>Cắt phần vượt ${formatCount(MAX_ANSWER_CHARS)} ký tự rồi lưu</button>` : ''}
              ${other.length ? html`<button type="button" class="btn ${long.length ? '' : 'btn--primary'} btn--sm" data-sw-wr-retry-save>${TA.icon('repeat')}Lưu lại</button>` : ''}
              <a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>
            </div>
          </section>`);
      }

      // Bài làm đã bị xoá / đã nộp ở nơi khác: thử lại vô ích. Báo rõ, giữ bản nháp, cho lối ra.
      function showSessionLost() {
        if (autosaveTimer) { clearInterval(autosaveTimer); autosaveTimer = null; }
        saveDraft();
        for (const a of Object.values(answers)) a.dirty = false;
        runState = 'error';
        renderTargetsBar();
        if (clockBox) clockBox.hidden = true;
        if (navEl) navEl.innerHTML = '';
        setSaveLabel('');
        setNote('');
        const submitted = sessionLost === 'submitted';
        setHeading(exam.title, submitted ? 'Bài này đã được nộp' : 'Bài làm không còn trên máy');
        setPhase(submitted ? 'Đã nộp ở nơi khác' : 'Bài đã bị xoá', 'danger');
        stageEl.innerHTML = String(html`
          <section class="card card--roomy stack" role="alert" data-sw-wr-lost="${submitted ? 'submitted' : 'gone'}">
            <h2 class="card__title sw-error-text">${TA.icon('alert')}${submitted ? 'Bài này đã được nộp ở nơi khác' : 'Bài làm này đã bị xoá'}</h2>
            <p class="small">${submitted
              ? 'Lượt làm bài đã được nộp (có thể ở tab khác) nên không sửa thêm được.'
              : html`Lượt làm bài không còn trên máy (có thể vừa bị xoá ở tab khác hoặc trong <strong>Bài đã làm</strong>), nên không lưu tiếp được.`}</p>
            <p class="small muted">Bài viết của bạn vẫn còn trong bản nháp trên máy này. Bấm <strong>Làm lại với bản nháp</strong> để mở lượt mới có sẵn chữ đã viết.</p>
            <div class="row-wrap">
              ${submitted ? html`<a class="btn btn--primary btn--sm" href="#/sw/writing-review/${encodeURIComponent(sessionId)}">Xem bài đã nộp</a>` : ''}
              <button type="button" class="btn ${submitted ? '' : 'btn--primary'} btn--sm" data-sw-wr-restart>${TA.icon('repeat')}Làm lại với bản nháp</button>
              <a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>
            </div>
          </section>`);
      }

      // ---- Events ----
      ctx.on('click', '[data-sw-wr-begin]', () => beginExam());
      ctx.on('click', '[data-sw-wr-retry-save]', () => resolveAction('retry'));
      ctx.on('click', '[data-sw-wr-trim]', () => resolveAction('trim'));
      ctx.on('click', '[data-sw-wr-retry-finish]', () => resolveAction('retry'));
      ctx.on('click', '[data-sw-wr-restart]', () => {
        if (runState !== 'error' || !exam) return;
        sessionId = null;
        attemptReused = false;
        sessionLost = null;
        currentQ = null;
        for (const k of Object.keys(answers)) delete answers[k];
        const localDraft = loadLocalDraft(examId);
        restoreDraft = Boolean(localDraft && localDraft.answers && Object.values(localDraft.answers).some((v) => String(v || '').trim()));
        runState = 'ready';
        setNote('');
        setSaveLabel('');
        renderTargetsBar();
        renderStartScreen();
      });
      ctx.on('change', '[data-sw-wr-self]', (e, el) => { selfStudy = Boolean(el.checked); });
      ctx.on('change', '[data-sw-wr-strict]', (e, el) => { strictMode = Boolean(el.checked); });
      ctx.on('change', '[data-sw-wr-directions]', (e, el) => { withDirections = Boolean(el.checked); });
      ctx.on('change', '[data-sw-wr-keep-clock]', (e, el) => { keepClock = Boolean(el.checked); });
      ctx.on('click', '[data-sw-wr-draft-only]', () => {
        selectedQs = new Set(draftQuestions(loadLocalDraft(examId)).map((x) => x.q));
        restoreDraft = true;
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-wr-use-other]', (e, b) => {
        swapOther(examId, b.dataset.swWrUseOther);
        TA.ui.toast(`Câu ${b.dataset.swWrUseOther} dùng bản vừa chọn. Bản kia vẫn được cất, bấm lại để đổi về.`);
        renderStartScreen();
      });
      ctx.on('change', '[data-sw-wr-restore]', (e, el) => { restoreDraft = Boolean(el.checked); });
      ctx.on('click', '[data-sw-wr-clear-draft]', async () => {
        const ok = await confirmUntil({ title: 'Xoá nháp cũ?', message: `${draftQuestions(loadLocalDraft(examId)).map((x) => `Câu ${x.q} (${x.words} từ)`).join(', ')}: phần này chỉ lưu trên máy bạn, xoá rồi không lấy lại được.`, confirmLabel: 'Xoá nháp', cancelLabel: 'Giữ lại', danger: true });
        if (!ok) return;
        clearLocalDraft(examId);
        restoreDraft = false;
        TA.ui.toast('Đã xoá bản nháp cục bộ.');
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-wr-q]', (e, btn) => {
        const q = Number(btn.dataset.swWrQ);
        if (!Number.isInteger(q)) return;
        pickerTouched = true;
        if (selectedQs.has(q)) selectedQs.delete(q);
        else selectedQs.add(q);
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-wr-pick-all]', () => {
        pickerTouched = true;
        selectedQs = new Set((exam && exam.data && exam.data.items ? exam.data.items : []).map((i) => i.q));
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-wr-pick-clear]', () => {
        pickerTouched = true;
        selectedQs = new Set();
        renderStartScreen();
      });
      ctx.on('click', '[data-sw-wr-time-toggle]', () => {
        hideTime = !hideTime;
        if (timerEl) { timerEl.style.visibility = hideTime ? 'hidden' : ''; timerEl.setAttribute('aria-hidden', String(hideTime)); }
        if (timeToggle) timeToggle.textContent = hideTime ? 'Hiện giờ' : 'Ẩn giờ';
      });
      ctx.on('click', '[data-sw-targets-shuffle]', () => {
        if (sessionId || runState !== 'ready' || !TA.activeVocab) return;
        targetSeed += 1;
        const st = TA.store && TA.store.get ? TA.store.get() : ctx.state;
        targets = TA.activeVocab.pick(st, { limit: 3, seed: targetSeed });
        renderTargetsBar();
      });
      ctx.on('click', '[data-sw-targets-toggle]', () => {
        targetsCollapsed = !targetsCollapsed;
        renderTargetsBar();
      });

      // ---- Load exam ----
      function loadExam() {
      TA.sw.api.get('/exam', { query: { id: examId } }).then((examData) => {
        if (!alive) return;
        if (!examData || examData.kind !== 'writing') {
          throw new Error('Đề này không phải đề Writing.');
        }
        exam = examData;
        const items = exam.data.items || [];
        byQ = Object.fromEntries(items.map((i) => [i.q, i]));
        const allQs = items.map((i) => i.q);
        const picked = TA.sw.parseQuestionsParam(ctx.query && ctx.query.q, allQs);
        // Vào bằng "Luyện câu" (?pick=1, không kèm ?q=): người học muốn tập vài câu, nên bắt đầu từ tập trống, không phải cả đề
        const pickFirst = Boolean(ctx.query && ctx.query.pick === '1');
        selectedQs = new Set(picked || (pickFirst ? [] : allQs));
        const localDraft = loadLocalDraft(examId);
        restoreDraft = Boolean(localDraft && localDraft.answers && Object.values(localDraft.answers).some((v) => String(v || '').trim()));
        document.title = `${exam.title} · Phòng luyện Writing · Nhịp TOEIC`;
        runState = 'ready';
        renderTargetsBar();
        renderStartScreen();
      }).catch((err) => {
        if (!alive) return;
        runState = 'error';
        setPhase('Lỗi', 'danger');
        if (stageEl) {
          stageEl.innerHTML = String(html`
            <section class="card card--roomy stack" role="alert">
              <h2 class="card__title sw-error-text">${TA.icon('alert')}Không tải được đề Writing</h2>
              <p class="small">${(err && (err.userMessage || err.message)) || 'Không tìm thấy đề.'}</p>
              ${TA.sw.engineInstallHint(err && (err.userMessage || err.message)) ? html`<p class="small muted">${TA.sw.engineInstallHint(err && (err.userMessage || err.message))}</p>` : ''}
              <div class="row-wrap">
                <button type="button" class="btn btn--primary btn--sm" data-sw-wr-reload>${TA.icon('repeat')}Thử lại</button>
                ${inQueue ? TA.swQueueUi.errorActions() : html`<a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>`}
              </div>
            </section>`);
        }
      });
      }
      ctx.on('click', '[data-sw-queue-skip]', () => { if (inQueue) TA.swQueueUi.skip(examId, 'Không tải được đề'); });
      ctx.on('click', '[data-sw-wr-reload]', () => {
        if (runState !== 'error' || exam) return;
        runState = 'ready';
        loadExam();
      });
      loadExam();
    },
  });

  TA.swWritingPractice = {
    WRITING_PARTS,
    MAX_ANSWER_CHARS,
    saveProblem,
    trimToLimit,
    draftKey,
    loadLocalDraft,
    saveLocalDraft,
    clearLocalDraft,
    confirmUntil,
    questionsLabel,
    draftQuestions,
    draftClock,
  };
})(window.TA);
