/** Phòng thi trên máy (#/exam/:exerciseId, TA.exam): Thi thật / Luyện, phiếu trả lời, kết quả và Xem lại. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const X = TA.exam;
  const LETTERS = ['A', 'B', 'C', 'D'];
  const NO_AUDIO = { kind: 'none', src: '', cues: [], entries: [] };
  const VOLUME_KEY = 'nhip-toeic:exam-volume';
  const MINUTES_KEY = 'nhip-toeic:exam-minutes'; // phút luyện tự đặt của từng đề: [[id đề, { Part: phút }], …], mới nhất ở cuối
  const MINUTES_KEEP = 50;

  const PART_EN = { 1: 'Photographs', 2: 'Question-Response', 3: 'Conversations', 4: 'Talks', 5: 'Incomplete Sentences', 6: 'Text Completion', 7: 'Reading Comprehension' };
  // Hướng dẫn từng Part: diễn đạt lại theo cấu trúc đề (không chép nguyên văn sách đề ETS)
  const DIRECTIONS = {
    1: 'Look at the picture and listen to four statements about it. Choose the statement that best describes the picture. You will hear the statements only once; they are not written on the screen.',
    2: 'Listen to a question or statement followed by three responses. Choose the best response. You will hear them only once; they are not written on the screen.',
    3: 'Listen to conversations between two or more people. Each conversation is followed by three questions. Choose the best answer to each question. The conversations are spoken only once.',
    4: 'Listen to short talks given by one speaker. Each talk is followed by three questions. Choose the best answer to each question. The talks are spoken only once.',
    5: 'Each sentence is missing a word or phrase. Choose the answer that best completes the sentence.',
    6: 'Read the texts. In each text, a word, phrase, or sentence is missing. Choose the answer that best completes the text.',
    7: 'Read a range of texts, such as e-mails, notices, articles, and text messages. Each text or group of texts is followed by several questions. Choose the best answer to each question.',
  };
  const DIRECTIONS_VI = {
    1: 'Nghe bốn câu mô tả bức tranh, chọn câu đúng nhất. Các câu chỉ đọc một lần, không in ra.',
    2: 'Nghe một câu hỏi hoặc câu nói rồi ba câu đáp, chọn câu đáp phù hợp nhất.',
    3: 'Nghe các đoạn hội thoại; mỗi đoạn có ba câu hỏi.',
    4: 'Nghe các bài nói ngắn của một người; mỗi bài có ba câu hỏi.',
    5: 'Chọn từ hoặc cụm từ điền vào chỗ trống trong câu.',
    6: 'Chọn từ, cụm từ hoặc câu điền vào chỗ trống trong đoạn văn.',
    7: 'Đọc các văn bản (e-mail, thông báo, bài báo, tin nhắn…) rồi trả lời các câu hỏi theo sau.',
  };
  // Một dòng chỉ dẫn trên khung trái của phần nghe, như màn thi thật (diễn đạt lại ngắn gọn)
  const LISTEN_DIR = {
    1: 'Select the one statement that best describes what you see in the picture.',
    2: 'Select the best response to the question or statement.',
    3: 'Select the best response to each question.',
    4: 'Select the best response to each question.',
  };
  const FILTERS = [['all', 'Tất cả'], ['wrong', 'Sai'], ['blank', 'Bỏ trống'], ['marked', 'Đã đánh dấu']];

  // ---------- Trạng thái giao diện (không lưu): bài nào đang mở, đã bấm Bắt đầu / Tiếp tục chưa ----------
  // attached: người học đã bấm trong phiên này (trình duyệt cần một lần bấm để phát âm thanh sau khi tải lại trang)
  // hold: vùng băng (TA.exam.audioRegion) mà băng chưa được đổi màn, sau một thao tác tay ở Luyện (TA.exam.navAudio)
  let ui = fresh(null);
  function fresh(exId) {
    return { exId, attached: false, lastKey: '', runKey: '', warned: {}, warnedIn: '', keep: null, hideTime: false, sheetOpen: false,
      paused: false, needsTap: false, audioError: '', savedAt: -1, gapSaved: -1, page: 1, playing: null, playingLabel: '', hold: null, rate: 1 };
  }

  const announce = (t) => TA.ui && TA.ui.announce && TA.ui.announce(t);
  /** Nhóm đáp án là một điểm dừng Tab (đáp án đã chọn, chưa chọn thì A); trong nhóm đi bằng mũi tên. */
  const rove = (chosen, i) => (i === (chosen ?? 0) ? '0' : '-1');
  /** Lời báo cho trình đọc màn hình sau một lệnh; chọn bằng phím A–D thì màn có thể đã sang câu khác nên phải nói câu nào. */
  function saidOf(ex, run, cmd) {
    const it = X.items(ex).find((x) => x.id === cmd.qid) || X.items(ex)[run.idx];
    if (!it) return '';
    if (cmd.type === 'answer') { const a = (run.answers || {})[it.id]; return a ? `Đã chọn ${LETTERS[a.chosen]} cho câu ${it.no}` : `Đã bỏ chọn câu ${it.no}`; }
    if (cmd.type === 'mark') return (run.marked || []).includes(it.id) ? `Đã đánh dấu câu ${it.no}` : `Đã bỏ đánh dấu câu ${it.no}`;
    if (cmd.type === 'confident') return (run.confident || []).includes(it.id) ? `Câu ${it.no}: mình chắc chắn` : `Câu ${it.no}: bỏ chắc chắn`;
    if (cmd.type === 'strike') return ((run.struck || {})[it.id] || []).includes(cmd.opt) ? `Câu ${it.no}: đã loại đáp án ${LETTERS[cmd.opt]}` : `Câu ${it.no}: bỏ loại đáp án ${LETTERS[cmd.opt]}`;
    return '';
  }
  const passageOf = (ex, id) => (ex.passages || []).find((p) => p && p.id === id) || null;
  const range = (n) => Array.from({ length: n }, (_, i) => i);
  const keyIdx = (q) => TA.exercises.keyIdx(q);
  const hasTable = (name) => TA.toeic.estimateScaled('L', 0, name) != null;

  function volume() {
    try { const v = Number(localStorage.getItem(VOLUME_KEY)); return Number.isFinite(v) && v >= 0 && v <= 1 && localStorage.getItem(VOLUME_KEY) !== null ? v : 1; } catch { return 1; }
  }
  function setVolume(v) {
    try { localStorage.setItem(VOLUME_KEY, String(v)); } catch { /* chỉ là tiện ích */ }
    player.setVolume(v);
  }

  // Phút luyện tự đặt: nhớ trên máy này cho từng đề (như âm lượng), không thuộc dữ liệu học
  function minutesStore() {
    try { const v = JSON.parse(localStorage.getItem(MINUTES_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => Array.isArray(x)) : []; } catch { return []; }
  }
  const savedMinutes = (exId) => X.cleanMinutes((minutesStore().find((x) => x[0] === exId) || [])[1]);
  function saveMinutes(exId, map) {
    const rest = minutesStore().filter((x) => x[0] !== exId);
    const own = X.cleanMinutes(map);
    if (Object.keys(own).length) rest.push([exId, own]);
    try { localStorage.setItem(MINUTES_KEY, JSON.stringify(rest.slice(-MINUTES_KEEP))); } catch { /* chỉ là tiện ích */ }
  }

  // ---------- Trình phát phần nghe: new Audio() ngoài vùng vẽ lại, sống qua các lần vẽ lại của trang ----------
  const player = (() => {
    let el = null, exId = null, plan = null, i = 0, mode = 'idle', on = {}, gapTimer = null, gapLeft = 0, gapEnd = 0, rate = 1;
    const entry = () => (plan && plan.entries[i]) || null;
    function audio() {
      if (el) return el;
      el = new Audio();
      el.preload = 'auto';
      applyRate();
      el.addEventListener('timeupdate', () => { if (mode === 'play' && on.time) on.time(i, el.currentTime); });
      el.addEventListener('ended', () => { if (mode === 'play') ended(); });
      el.addEventListener('error', () => {
        if (mode === 'idle' || !el.getAttribute('src')) return;
        mode = 'error';
        if (on.error) on.error(entry() && entry().src);
      });
      return el;
    }
    function clearGap() { if (gapTimer) clearInterval(gapTimer); gapTimer = null; }
    function ended() {
      if (!plan || plan.kind === 'track') { mode = 'done'; if (on.end) on.end(); return; }
      startGap();
    }
    // Khoảng nghỉ tính theo đồng hồ thật (tab chạy nền bị trình duyệt giãn nhịp hẹn giờ, nghỉ vẫn đúng 5, 8 giây)
    function startGap() {
      const e = entry();
      gapLeft = e ? e.gapAfter || 0 : 0;
      if (gapLeft <= 0) { advance(); return; }
      gapEnd = Date.now() + gapLeft * 1000;
      mode = 'gap';
      if (on.gap) on.gap(i, gapLeft);
      clearGap();
      gapTimer = setInterval(() => {
        if (mode !== 'gap') return; // dừng (Luyện) trong lúc nghỉ: giữ nguyên số giây còn lại
        gapLeft = Math.max(0, (gapEnd - Date.now()) / 1000);
        if (on.gap) on.gap(i, gapLeft);
        if (gapLeft <= 0) { clearGap(); advance(); }
      }, 250);
    }
    function advance() {
      i += 1;
      if (!entry()) { mode = 'done'; if (on.end) on.end(); return; }
      playEntry(0);
    }
    /** Tốc độ phát (Luyện: 0,75 / 1 / 1,15). Đặt cả mặc định: đổi tệp (src mới) thì trình duyệt đặt lại về mặc định. */
    function applyRate() {
      if (!el) return;
      try { el.defaultPlaybackRate = rate; el.playbackRate = rate; } catch { /* bỏ qua */ }
    }
    function tryPlay() {
      applyRate();
      const p = el.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          if (err && err.name === 'NotAllowedError') { mode = 'blocked'; if (on.blocked) on.blocked(); }
        });
      }
    }
    function playEntry(t) {
      const e = entry();
      if (!e) return;
      if (e.src) mode = 'play';   // trước on.clip: màn mới ghi trạng thái theo mode, để sau thì kẹt ở "Nghỉ 0 giây" của câu trước
      if (on.clip) on.clip(i, e, t || 0);
      // Màn đáp án Part (Luyện): giao diện đã dừng băng khi báo clip. Chuẩn bị tệp tại đầu, không phát, không đếm nghỉ: chờ Tiếp tục
      if (mode === 'paused' || mode === 'gapPaused') {
        if (e.src) {
          const a = audio();
          if (a.getAttribute('src') !== e.src) a.src = e.src;
          try { a.currentTime = t || 0; } catch { /* chưa có siêu dữ liệu: vị trí đầu */ }
          a.pause();
          mode = 'paused';
        } else { gapLeft = e.gapAfter || 0; mode = 'gapPaused'; }
        return;
      }
      if (!e.src) { startGap(); return; } // câu không có tệp: chỉ nghỉ
      const a = audio();
      if (a.getAttribute('src') !== e.src) a.src = e.src;
      try { a.currentTime = t || 0; } catch { /* chưa có siêu dữ liệu: vị trí đầu */ }
      mode = 'play';
      tryPlay();
    }
    function stop() {
      clearGap();
      mode = 'idle';
      if (el) { el.pause(); el.removeAttribute('src'); try { el.load(); } catch { /* bỏ qua */ } }
    }
    return {
      handlers(h) { on = h || {}; },
      active: (id) => !!plan && exId === id && mode !== 'idle',
      load(id, p) { stop(); exId = id; plan = p; i = 0; },
      /** Bắt đầu tại { i, t, gap? } (vị trí đã lưu). */
      start(at) {
        if (!plan) return;
        i = Math.min(Math.max(0, at && at.i ? at.i : 0), plan.entries.length - 1);
        if (at && at.gap) { mode = 'play'; startGap(); return; }
        playEntry(at && at.t ? at.t : 0);
      },
      pause() {
        if (mode === 'play' || mode === 'blocked') { if (el) el.pause(); mode = 'paused'; }
        else if (mode === 'gap') { gapLeft = Math.max(0, (gapEnd - Date.now()) / 1000); mode = 'gapPaused'; }
      },
      resume() {
        if (mode === 'paused' || mode === 'blocked') { mode = 'play'; tryPlay(); }
        else if (mode === 'gapPaused') { gapEnd = Date.now() + gapLeft * 1000; mode = 'gap'; }
      },
      /** Tua tới giây t trong tệp đang phát (một tệp liền, băng của Part, hoặc tệp của một câu). Đang nghỉ giữa hai tệp: không làm gì. */
      seek(t) {
        if (!el || !plan || plan.kind === 'none' || mode === 'gap' || mode === 'gapPaused' || mode === 'idle' || mode === 'done') return;
        try { el.currentTime = Math.max(0, t); } catch { /* bỏ qua */ }
      },
      /**
       * Đặt băng tại { i, t } (Luyện: thao tác tay, "Nghe lại màn này"; TA.exam.navAudio): đang phát hoặc đang nghỉ giữa hai câu thì
       * phát từ đó; đang dừng, trình duyệt đang chặn tự phát thì chỉ đặt chỗ, giữ dừng. Không báo clip: nơi gọi đã tính màn.
       */
      place(at) {
        if (!plan || !at || !plan.entries[at.i]) return;
        const keep = mode === 'paused' || mode === 'gapPaused' || mode === 'blocked';
        const was = mode;
        clearGap();
        i = at.i;
        const e = entry();
        if (!e.src) { // câu không có tệp: chỉ nghỉ
          if (el) el.pause();
          startGap();
          if (keep && mode === 'gap') { gapLeft = Math.max(0, (gapEnd - Date.now()) / 1000); mode = 'gapPaused'; }
          return;
        }
        const a = audio();
        if (a.getAttribute('src') !== e.src) a.src = e.src;
        try { a.currentTime = Math.max(0, Number(at.t) || 0); } catch { /* chưa có siêu dữ liệu: vị trí đầu */ }
        if (keep) { a.pause(); mode = was === 'blocked' ? 'blocked' : 'paused'; return; }
        mode = 'play';
        tryPlay();
      },
      position() {
        return { i, t: el ? el.currentTime || 0 : 0, ...(mode === 'gap' || mode === 'gapPaused' ? { gap: true } : {}) };
      },
      setRate(r) { rate = Number(r) > 0 ? Number(r) : 1; applyRate(); },
      /** Độ dài tệp đang phát (giây); chưa biết thì 0. */
      duration: () => (el && Number.isFinite(el.duration) ? el.duration : 0),
      state: () => ({ mode, i, gapLeft }),
      setVolume(v) { audio().volume = Math.min(1, Math.max(0, v)); },
      destroy() { stop(); exId = null; plan = null; on = {}; },
    };
  })();

  /** Lưu vị trí nghe của bài exId (trước khi dừng băng: rời trang, sang bài khác). */
  function savePosition(exId) {
    const ex = exId && TA.exercises.get(TA.store.get(), exId);
    if (!ex || !ex.examRun || ex.examRun.section !== 'listening' || !player.active(exId)) return;
    const at = player.position();
    TA.store.update((s) => { const e = TA.exercises.get(s, exId); if (e && e.examRun) e.examRun = X.setAudioAt(e.examRun, at); }, { quiet: true });
  }

  // Nghe lại một đoạn khi xem lại (không gắn vào trang)
  let replayEl = null;
  function stopReplay() { if (replayEl) { replayEl.pause(); replayEl = null; } }
  function replay(seg) {
    stopReplay();
    if (!seg || typeof Audio !== 'function') return;
    const a = new Audio(seg.src);
    replayEl = a;
    try { a.currentTime = seg.start || 0; } catch { /* bỏ qua */ }
    if (seg.end != null) a.addEventListener('timeupdate', () => { if (a.currentTime >= seg.end) a.pause(); });
    a.volume = volume();
    const p = a.play();
    if (p && p.catch) p.catch(() => TA.ui.toast('Không phát được đoạn này', { type: 'error' }));
  }

  // ---------- Mảnh giao diện ----------
  function statusText() {
    const s = player.state();
    const at = ui.playingLabel ? ` · câu ${ui.playingLabel}` : '';
    if (s.mode === 'gap') return `Nghỉ ${Math.ceil(s.gapLeft)} giây${at}`;
    if (s.mode === 'gapPaused' || s.mode === 'paused') return 'Đã dừng';
    if (s.mode === 'done') return 'Hết phần nghe';
    if (s.mode === 'play') return `Đang phát${at}`;
    return 'Băng nghe sẽ phát khi bạn vào phòng thi';
  }

  /** Câu băng đang đọc theo vị trí nghe đã lưu (vẽ trang); khi băng chạy, mount cập nhật tại chỗ theo trình phát. */
  function playingSet(ex, run, its, plan) {
    if (!plan || plan.kind === 'none' || ui.audioError || run.listeningDone || !['listening', 'directions'].includes(run.phase)) return new Set();
    return new Set(X.playingIdxs(ex, plan, X.audioPoint(run, plan), its));
  }

  /** Trạng thái băng, nút phát lại khi trình duyệt chặn, lỗi tệp (điều khiển băng của Luyện nằm trên thanh công cụ: transportView). */
  function listenControls(ex, run, plan) {
    if (!plan || plan.kind === 'none') return html`<p class="exam-status">Đề không có tệp nghe: dùng đĩa, băng của bạn, trả lời rồi bấm Next.</p>`;
    if (ui.audioError) {
      return html`<div class="exam-alert" role="alert">Không phát được tệp nghe <code>${ui.audioError}</code>. Kiểm tra tệp trong thư mục tai-lieu/, hoặc làm tiếp bằng nút Next.</div>`;
    }
    if (ui.needsTap) {
      return html`<div class="exam-actions"><button type="button" class="btn btn--primary btn--lg" data-action="tap-play">${TA.icon('play')}Bấm để phát tiếp phần nghe</button></div>`;
    }
    return '';
  }

  /** Dòng trạng thái băng "Đang phát · câu N": ở thanh dưới, góc trái (phần nghe không có Mark item for review), không chen vào khung câu hỏi. */
  function statusView(run, plan) {
    if (run.section !== 'listening' || !plan || plan.kind === 'none' || ui.audioError || ui.needsTap) return '';
    return html`<span class="exam-status" data-exam-status>${TA.icon('headphones')}<span data-exam-status-text>${statusText()}</span></span>`;
  }

  /** Luyện nghe: tốc độ băng (X.RATES); không dùng thanh tốc độ chung vì lịch phát theo câu có hẹn giờ. */
  function rateView() {
    const speeds = X.RATES;
    return html`<span class="exam-rates" role="group" aria-label="Tốc độ băng">${speeds.map((r) => html`<button type="button" class="exam-btn exam-btn--audio exam-rate" data-audio-rate="${r}" aria-pressed="${String(ui.rate === r)}">${String(r).replace('.', ',')}×</button>`)}</span>`;
  }
  function transportView(ex, run, plan) {
    if (!plan || plan.kind === 'none' || ui.audioError || ui.needsTap || run.listeningDone) return '';
    if (!X.rules(ex, run.mode).pauseAudio || !['listening', 'directions'].includes(run.phase)) return '';
    return html`<span class="exam-transport" role="group" aria-label="Điều khiển băng">
      <button type="button" class="exam-btn exam-btn--audio" data-action="audio-toggle">${ui.paused ? 'Phát tiếp' : 'Dừng'}</button>
      <button type="button" class="exam-btn exam-btn--audio" data-action="audio-replay" aria-label="Nghe lại màn này" title="Nghe lại màn này">Nghe lại</button>
      <button type="button" class="exam-btn exam-btn--audio" data-action="audio-back">Lùi 5 giây</button>
      ${run.mode === 'luyen' ? html`<button type="button" class="exam-btn exam-btn--audio" data-action="audio-fwd">Tiến 5 giây</button>` : ''}
      ${run.mode === 'luyen' ? rateView() : ''}
    </span>`;
  }

  function clockView(run, t) {
    const what = run.section === 'listening' ? 'phần nghe' : 'phần Reading';
    if (t.remaining == null) {
      return html`<span class="exam-clock" role="timer" aria-label="Thời gian đã làm ${what}"><span class="exam-clock__label">Đã làm</span> <b data-exam-clock data-mode="up">${X.clock(t.elapsed || 0)}</b></span>`;
    }
    return html`<span class="exam-clock${t.warn && !ui.hideTime ? ' is-warn' : ''}" data-exam-clockbox>
      <span role="timer" aria-label="Thời gian còn lại ${what}"${ui.hideTime ? TA.h.raw(' style="visibility:hidden" aria-hidden="true"') : ''}><b data-exam-clock data-mode="down">${X.clock(t.remaining)}</b></span>
      <button type="button" class="exam-clock__toggle" data-action="toggle-time" aria-pressed="${ui.hideTime}">${ui.hideTime ? 'Hiện giờ' : 'Ẩn giờ'}</button>
    </span>`;
  }

  /** Nút điều hướng của màn hiện tại (Back chỉ có khi lùi được, Review chỉ ở Reading): dùng cho thanh dưới. */
  function navState(ex, run, plan) {
    const R = X.rules(ex, run.mode);
    return {
      nextOk: X.canNext(run, ex, ui.audioError ? NO_AUDIO : plan),
      prevOk: X.canPrev(run, ex),
      reviewOk: run.section === 'reading' && R.readingReview && ['reading', 'directions'].includes(run.phase),
    };
  }

  /**
   * Thanh trên một hàng như màn thi thật: trái Thoát (nhỏ) và Part; giữa "Listening · Question k of n" (cụm: "Questions a–b of n");
   * phải âm lượng (phần nghe), số câu đã trả lời, đồng hồ, Finish test. Back, Next, Review ở thanh dưới (footView).
   */
  function barView(ex, run, its, plan, sheet, now) {
    const it = its[run.idx];
    const reading = run.section === 'reading';
    const tickNow = X.tick(run, now);
    const showPos = ['listening', 'reading'].includes(run.phase) || (sheet && run.phase === 'directions');
    const where = run.phase === 'review' ? 'Review' : run.phase === 'partcheck' ? `Part ${run.part}: đáp án` : `Part ${run.part || (it && it.part) || '–'}`;
    const finishOk = run.phase !== 'confirm' && X.requestFinish(run, ex) !== run;
    const span = !sheet && !reading && run.phase === 'listening' ? X.screenIdxs(its, run.idx) : [run.idx];
    // Đếm trên cả đề như máy thật ("Reading · Question 147 of 200"), không đếm lại từ 1 khi sang Reading
    const label = span.length === 1 ? `Question ${span[0] + 1} of ${its.length}` : `Questions ${span[0] + 1}–${span[span.length - 1] + 1} of ${its.length}`;
    const answered = its.filter((x) => (run.answers || {})[x.id]).length;
    return html`<header class="exam-bar">
      <div class="exam-bar__lead">
        <button type="button" class="exam-btn exam-btn--quiet exam-btn--exit" data-action="exit" title="Rời phòng thi; lần thi được giữ để làm tiếp">Thoát</button>
        <span class="exam-bar__part">${where}</span>
        ${run.mode === 'luyen' ? html`<span class="exam-bar__mode">Luyện</span>` : ''}
        ${run.mode === 'luyen' && run.parts ? html`<span class="exam-bar__mode">${X.scopeLabel(run.parts)}</span>` : ''}
      </div>
      <div class="exam-bar__where">
        <span class="exam-bar__section">${reading ? 'Reading' : 'Listening'}</span>
        ${showPos ? html`<span class="exam-bar__count" data-exam-position>${label}</span>` : ''}
      </div>
      <div class="exam-bar__tools">
        ${reading ? '' : html`<span class="exam-bar__audio">
          <label class="exam-volume"><span class="exam-volume__label">Volume</span><input type="range" min="0" max="1" step="0.1" value="${volume()}" data-exam-volume aria-label="Âm lượng"></label>
        </span>`}
        <span class="exam-bar__answered"><span class="exam-bar__answered-label">Đã trả lời </span><b data-answered-total>${answered}</b>/${its.length}</span>
        ${reading || tickNow.remaining != null ? clockView(run, tickNow) : ''}
        ${finishOk ? html`<button type="button" class="exam-btn exam-btn--finish" data-cmd="ask">Finish test</button>` : ''}
      </div>
    </header>`;
  }

  function directionsView(ex, run, its, plan) {
    const p = run.part;
    const listening = run.section === 'listening';
    const first = its.find((x) => x.section === run.section);
    const firstPart = !!first && first.part === p;
    const minutes = X.runReadingMinutes(run, ex);
    const goal = !run.untimed && (run.partMinutes || {})[p]; // phút tự đặt cho Part này (Luyện)
    const audio = listening && plan && plan.kind !== 'none' && !ui.audioError;
    // Hướng dẫn có trong băng: tệp liền mạch (băng ETS có sẵn), hoặc đoạn directions-N của lịch phát theo câu
    const dirAudio = audio && (plan.kind === 'track' || plan.entries.some((e) => (e.kind === 'directions' || e.kind === 'tape') && e.part === p));
    const nextOk = X.canNext(run, ex, ui.audioError ? NO_AUDIO : plan);
    return html`<section class="exam-directions" aria-labelledby="exam-dir-h">
      <h2 class="exam-directions__title" id="exam-dir-h" data-exam-heading tabindex="-1">Part ${p || '–'}${PART_EN[p] ? `: ${PART_EN[p]}` : ''}</h2>
      ${!listening && firstPart ? html`<p class="exam-directions__lead" lang="en">${run.untimed ? 'Reading test' : html`Reading test · ${minutes} minutes`}</p>` : ''}
      <p class="exam-directions__label" lang="en">Directions</p>
      <p class="exam-directions__text" lang="en">${DIRECTIONS[p] || ''}</p>
      <p class="exam-directions__vi">${DIRECTIONS_VI[p] || ''}</p>
      ${!listening && firstPart && run.deadlines && run.deadlines.reading ? html`<p class="exam-note">Đồng hồ ${minutes} phút đã bắt đầu chạy (góc trên bên phải).</p>` : ''}
      ${listening && run.deadlines && run.deadlines.listening ? html`<p class="exam-note">Đồng hồ ${run.listenMinutes ?? run.minutes} phút đã bắt đầu chạy. Hết giờ đồng hồ về 0, bạn vẫn ${run.listenMinutes != null ? 'nghe tiếp được' : 'nộp khi xong'}.</p>` : ''}
      ${goal ? html`<p class="exam-note">Bạn đặt ${goal} phút cho Part ${p}.</p>` : ''}
      ${listening ? listenControls(ex, run, plan) : ''}
      ${listening && audio && !nextOk && run.phase === 'directions' ? html`<p class="exam-note">${dirAudio ? 'Hướng dẫn đang phát trong băng; câu hỏi tự hiện khi băng tới.' : 'Câu hỏi tự hiện khi băng tới câu đầu của Part này.'}</p>` : ''}
      ${nextOk ? html`<div class="exam-actions"><button type="button" class="btn btn--primary btn--lg" data-cmd="next">${dirAudio ? 'Bỏ qua hướng dẫn' : 'Next'} <kbd>Enter</kbd></button></div>` : ''}
    </section>`;
  }

  /** Luyện nghe: lời thoại thu gọn, chỉ hiện sau khi câu (hoặc cả cụm Part 3–4) đã chọn đáp án. */
  function liveScript(q, no) { return scriptBlock(q, no, null, { open: false }); }
  /**
   * mates: các câu cùng màn với câu it (Part 3–4: ba câu một đoạn hội thoại). Lời thoại của cả đoạn chỉ mở khi mọi câu của màn đã có đáp án,
   * không thì câu đầu lộ vị trí đáp án của hai câu sau; trước đó câu cuối của cụm ghi một dòng báo.
   */
  function scriptSlot(run, it, chosen, locked, mates = null) {
    if (run.mode !== 'luyen' || locked || it.section !== 'listening' || !it.q.transcript) return '';
    const ans = run.answers || {};
    const group = mates && mates.length > 1 ? mates : null;
    const done = chosen != null && (!group || group.every((x) => ans[x.id] && ans[x.id].chosen >= 0));
    const wait = !done && !!group && group[group.length - 1].id === it.id;
    if (wait) return html`<div class="exam-script-slot" data-script-slot="${it.q.id}" data-script-wait><p class="xs muted exam-script-wait">Trả lời đủ ${group.length === 3 ? 'ba' : group.length} câu của cụm này để mở lời thoại.</p></div>`;
    return html`<div class="exam-script-slot" data-script-slot="${it.q.id}"${done ? '' : TA.h.raw(' hidden')}>${done ? liveScript(it.q, it.no) : ''}</div>`;
  }

  /** Luyện: hàng nút "Loại" A–D để gạch bỏ đáp án đã loại (chỉ để nhìn, không đổi điểm; phím X khi đang ở một ô đáp án). */
  function strikeRow(q, n, chosen, struck) {
    return html`<div class="exam-strike" role="group" aria-label="Loại đáp án, chỉ để nhìn, không đổi điểm" title="Gạch bỏ đáp án bạn đã loại. Chỉ để nhìn, không đổi điểm. Phím X khi đang ở một đáp án.">
      <span class="exam-strike__label" aria-hidden="true">Loại</span>
      ${range(n).map((i) => html`<button type="button" class="exam-strike__btn" data-strike="${q.id}" data-opt="${i}" aria-pressed="${String(struck.includes(i))}" aria-label="Loại đáp án ${LETTERS[i]}" ${chosen === i ? 'disabled' : ''}>${LETTERS[i]}</button>`)}
    </div>`;
  }

  /** Một câu: số câu, ảnh, đề, nhóm lựa chọn (Part 1–2 và câu chỉ có số lựa chọn: chỉ chữ cái, như đề thật). */
  function questionView(ex, run, it, { multi = false, locked = false, playing = false, withImg = true, mates = null } = {}) {
    const q = it.q;
    const n = X.optionCount(q);
    const a = (run.answers || {})[q.id];
    const chosen = a ? a.chosen : null;
    const spoken = it.section === 'listening' && (it.part === '1' || it.part === '2');
    const letters = spoken || !(Array.isArray(q.options) && q.options.length);
    const img = X.mediaSrc(q.image);
    const hid = `exam-q-${q.id}`;
    const hint = `exam-hint-${q.id}`;
    const luyen = run.mode === 'luyen' && !locked;
    const struck = luyen ? (run.struck && run.struck[q.id]) || [] : [];
    return html`<section class="exam-q" data-qgroup="${q.id}" aria-labelledby="${hid}" ${playing ? 'data-playing' : ''}>
      ${multi ? html`<h3 class="exam-q__no" id="${hid}">Câu ${it.no}</h3>` : html`<h2 class="exam-q__no" id="${hid}" data-exam-heading tabindex="-1">Câu ${it.no}</h2>`}
      ${img && withImg ? html`<img class="exam-q__img" src="${img}" alt="Tranh câu ${it.no}">` : ''}
      ${q.prompt && !spoken ? html`<div class="exam-q__prompt prose" lang="en">${X.proseHtml(q.prompt)}</div>` : ''}
      ${spoken ? html`<p class="exam-q__hint xs muted" id="${hint}">${X.spokenHint(n)}</p>` : ''}
      <div class="options exam-options${letters ? ' exam-options--letters' : ''}" role="radiogroup" aria-labelledby="${hid}"${spoken ? TA.h.raw(` aria-describedby="${hint}"`) : ''}>
        ${range(n).map((i) => html`<button type="button" class="option exam-option" role="radio" data-answer="${q.id}" data-opt="${i}" aria-checked="${String(chosen === i)}" tabindex="${rove(chosen, i)}" ${struck.includes(i) ? 'data-struck' : ''} ${locked ? 'disabled' : ''}>
          <span class="option__key">${LETTERS[i]}</span>${letters ? '' : html`<span lang="en">${q.options[i] || ''}</span>`}${luyen ? html`<span class="sr-only" data-struck-note>${struck.includes(i) ? ' (đã loại)' : ''}</span>` : ''}
        </button>`)}
      </div>
      ${luyen ? html`<div class="exam-extras">
        ${strikeRow(q, n, chosen, struck)}
        <label class="check exam-confident"><input type="checkbox" data-confident="${q.id}" ${(run.confident || []).includes(q.id) ? 'checked' : ''}> Mình chắc chắn <kbd>S</kbd></label>
      </div>` : ''}
      ${scriptSlot(run, it, chosen, locked, mates)}
      ${locked ? html`<p class="exam-note">Đã xem đáp án Part ${it.part}: câu này đã khoá.</p>` : ''}
    </section>`;
  }

  /** Phần nghe: khung trái hiển thị hình Part 1 hoặc hình cụm Part 3–4; không có hình thì dùng một cột giữa. */
  function listeningView(ex, run, its, plan, playing = new Set()) {
    const group = X.screenIdxs(its, run.idx).map((i) => its[i]);
    const first = group[0];
    const last = group[group.length - 1];
    const psg = first.q.passage ? passageOf(ex, first.q.passage) : null;
    const graphic = psg ? X.mediaSrc(psg.image) : '';
    const multi = group.length > 1;
    const locked = (run.checked || []).includes(first.part);
    // Part 1: ảnh của câu nằm ở khung trái (questionView không vẽ lại ở khung phải)
    const photo = !multi ? X.mediaSrc(first.q.image) : '';
    const pic = graphic || photo;
    const altText = graphic ? (psg.title || 'Hình đi kèm đoạn nghe') : `Tranh câu ${first.no}`;
    const solo = !pic && (multi || String(first.part) === '1');   // Part 1 thiếu ảnh cũng gom một cột, không để nửa trái trống
    // Băng tự chuyển màn: hướng dẫn của Part mới (đang phát trong băng) hiện gọn ở đầu màn đầu tiên của Part
    const startsPart = !!its[first.idx - 1] && its[first.idx - 1].part !== first.part;
    const dir = html`<p class="exam-split__dir" lang="en">${LISTEN_DIR[first.part] || ''}</p>`;
    const note = startsPart && X.audioDriven(plan) && DIRECTIONS[first.part]
      ? html`<details class="exam-dir-note"><summary>Part ${first.part}: ${PART_EN[first.part]} · Directions</summary><p lang="en">${DIRECTIONS[first.part]}</p></details>` : '';
    const questions = html`${multi ? html`<h2 class="sr-only" data-exam-heading tabindex="-1">Câu ${first.no}–${last.no}</h2>` : ''}
      <div class="exam-group${multi ? ' exam-group--multi' : ''}">${group.map((it) => questionView(ex, run, it, { multi, locked, playing: playing.has(it.idx), withImg: false, mates: group }))}</div>`;
    if (solo) {
      return html`<div class="exam-split exam-split--solo">${dir}${note}${listenControls(ex, run, plan)}${questions}</div>`;
    }
    return html`<div class="exam-split">
      <section class="exam-split__left" aria-label="Chỉ dẫn và hình">
        ${dir}${note}${listenControls(ex, run, plan)}
        ${pic ? html`<figure class="exam-split__figure">${graphic ? html`<img src="${pic}" alt="${altText}">` : html`<img class="exam-q__img" src="${pic}" alt="${altText}">`}</figure>` : ''}
      </section>
      <section class="exam-split__right" aria-label="Câu hỏi">${questions}</section>
    </div>`;
  }

  function readingView(ex, run, its) {
    const it = its[run.idx];
    const psg = it.q.passage ? passageOf(ex, it.q.passage) : null;
    const img = psg ? X.mediaSrc(psg.image) : '';
    const locked = (run.checked || []).includes(it.part);
    return html`<div class="quiz${psg ? ' has-passage' : ''} exam-reading">
      ${psg ? html`<section class="card quiz__passage exam-passage" data-keep="passage-${psg.id}" tabindex="0" aria-label="Đoạn văn${psg.title ? `: ${psg.title}` : ''}">
        ${psg.title ? html`<h3 class="exam-passage__title">${psg.title}</h3>` : ''}
        ${img ? html`<img src="${img}" alt="${psg.title || 'Hình của đoạn văn'}">` : ''}
        <div class="prose" lang="en">${X.proseHtml(psg.text || '')}</div>
      </section>` : ''}
      <div class="card exam-pane">${questionView(ex, run, it, { locked })}</div>
    </div>`;
  }

  function paperView(paper) {
    if (paper.kind === 'image') {
      return html`<section class="exam-sheet__paper" data-keep="paper" tabindex="0" aria-label="Đề in"><img src="${paper.src}" alt="Đề thi (ảnh trang đề)"></section>`;
    }
    return html`<section class="exam-sheet__paper exam-sheet__paper--pdf" aria-label="Đề in (PDF)">
      <div class="exam-sheet__pdfbar">
        <label>Trang <input class="input input--sm" type="number" min="1" step="1" value="${ui.page}" data-pdf-page></label>
        <button type="button" class="btn btn--sm" data-action="pdf-go">Mở trang</button>
        <a class="btn btn--sm btn--ghost" href="${U.safeUrl(paper.src)}" target="_blank" rel="noopener">Mở đề ở thẻ mới</a>
      </div>
      <iframe class="exam-sheet__pdf" src="${paper.src}#page=${ui.page}" title="Đề thi (PDF)" data-pdf></iframe>
    </section>`;
  }

  function rowView(run, it, curIdx, marked, playing = new Set(), mates = null) {
    const a = (run.answers || {})[it.id];
    const locked = (run.checked || []).includes(it.part);
    const luyen = run.mode === 'luyen' && !locked;
    const struck = luyen ? (run.struck && run.struck[it.id]) || [] : [];
    // Luyện: ô đã loại có data-struck (như màn từng câu); lời thoại của câu mở ở chỗ riêng dưới hàng sau khi chọn đáp án
    return html`<div class="exam-row${it.idx === curIdx ? ' is-current' : ''}" data-row="${it.id}" data-qgroup="${it.id}" ${playing.has(it.idx) ? 'data-playing' : ''}>
      <button type="button" class="exam-row__no" data-goto="${it.idx}" aria-label="Câu ${it.no}: chọn làm câu hiện tại">${it.no}</button>
      <span class="exam-row__opts" role="radiogroup" aria-label="Câu ${it.no}">${range(X.optionCount(it.q)).map((i) => html`<button type="button" class="exam-bubble" role="radio" data-answer="${it.id}" data-opt="${i}" aria-checked="${String(!!a && a.chosen === i)}" tabindex="${rove(a ? a.chosen : null, i)}" aria-label="Câu ${it.no}: ${LETTERS[i]}" ${struck.includes(i) ? 'data-struck' : ''} ${locked ? 'disabled' : ''}>${LETTERS[i]}${luyen ? html`<span class="sr-only" data-struck-note>${struck.includes(i) ? ' (đã loại)' : ''}</span>` : ''}</button>`)}</span>
      <span class="exam-row__mark" data-mark-flag="${it.id}" title="Đã đánh dấu" ${marked.has(it.id) ? '' : 'hidden'}>${TA.icon('flag')}</span>
    </div>${scriptSlot(run, it, a ? a.chosen : null, locked, mates)}`;
  }

  /** Phiếu trả lời, Luyện: hàng nút Loại cho câu đang làm (đi theo câu hiện tại); các câu khác gạch bằng phím X khi đang ở một ô. */
  function sheetTools(run, cur) {
    if (run.mode !== 'luyen' || !cur || (run.checked || []).includes(cur.part)) return '';
    const a = (run.answers || {})[cur.id];
    return strikeRow(cur.q, X.optionCount(cur.q), a ? a.chosen : null, (run.struck && run.struck[cur.id]) || []);
  }

  /** Phiếu trả lời: đề in bên trái (PDF/ảnh), lưới tô đáp án của phần đang thi bên phải (375 px: ngăn kéo). */
  function sheetView(ex, run, its, plan, playing = new Set()) {
    const paper = X.paperOf(ex);
    const rows = its.filter((x) => x.section === run.section);
    const answered = rows.filter((x) => (run.answers || {})[x.id]).length;
    const cur = its[run.idx];
    const marked = new Set(run.marked || []);
    const parts = [];
    for (const it of rows) {
      const g = parts[parts.length - 1];
      if (g && g.part === it.part) g.list.push(it); else parts.push({ part: it.part, list: [it] });
    }
    const listening = run.section === 'listening';
    return html`
      ${run.phase === 'directions' ? html`<div class="exam-banner">
        <p><b>Part ${run.part}${PART_EN[run.part] ? `: ${PART_EN[run.part]}` : ''}</b> · <span lang="en">${DIRECTIONS[run.part] || ''}</span></p>
        ${DIRECTIONS_VI[run.part] ? html`<p class="exam-banner__vi">${DIRECTIONS_VI[run.part]}</p>` : ''}
        ${!listening && run.deadlines && run.deadlines.reading ? html`<p class="exam-banner__vi">Đồng hồ ${X.runReadingMinutes(run, ex)} phút đã chạy.</p>` : ''}
        ${!run.untimed && (run.partMinutes || {})[run.part] ? html`<p class="exam-banner__vi">Bạn đặt ${run.partMinutes[run.part]} phút cho Part ${run.part}.</p>` : ''}
      </div>` : ''}
      <div class="exam-sheet${paper ? '' : ' exam-sheet--nopaper'}">
        ${paper ? paperView(paper) : html`<section class="exam-sheet__paper exam-sheet__paper--none"><p>Đề nằm trong sách hoặc tệp của bạn. Tô đáp án ở phiếu bên cạnh.</p></section>`}
        <section class="exam-sheet__grid" data-open="${String(ui.sheetOpen)}" data-keep="sheet-grid" aria-label="Phiếu trả lời ${listening ? 'Listening' : 'Reading'}">
          <button type="button" class="exam-sheet__toggle" data-action="sheet-toggle" aria-expanded="${String(ui.sheetOpen)}">Phiếu trả lời · <span data-answered-count>${answered}</span>/${rows.length}</button>
          <div class="exam-sheet__body">
            <h2 class="exam-sheet__current" data-exam-heading tabindex="-1" data-exam-current>Câu ${cur ? cur.no : '–'} · Part ${(cur && cur.part) || '–'}</h2>
            <div class="exam-sheet__tools" data-sheet-tools>${sheetTools(run, cur)}</div>
            ${listening ? listenControls(ex, run, plan) : ''}
            ${parts.map((g) => html`<div class="exam-sheet__part"><h3 class="exam-sheet__part-title">Part ${g.part || '–'}</h3>${g.list.map((it) => rowView(run, it, run.idx, marked, playing, X.screenIdxs(its, it.idx).map((i) => its[i])))}</div>`)}
          </div>
        </section>
      </div>`;
  }

  function reviewView(ex, run, its) {
    const rows = its.filter((x) => x.section === 'reading');
    const ans = run.answers || {};
    const marked = new Set(run.marked || []);
    const done = rows.filter((x) => ans[x.id]).length;
    return html`<section class="exam-review" aria-labelledby="exam-review-h">
      <h2 class="exam-review__title" id="exam-review-h" data-exam-heading tabindex="-1">Review</h2>
      <p>Bấm số câu để quay lại câu đó. Dấu ${TA.icon('check')} là <b>đã trả lời</b> (không phải đúng hay sai), cờ là câu đã đánh dấu.</p>
      <p class="exam-review__counts">Đã trả lời <b>${done}</b> · Chưa trả lời <b>${rows.length - done}</b> · Đánh dấu <b>${rows.filter((x) => marked.has(x.id)).length}</b></p>
      <div class="exam-grid">${rows.map((it) => {
        const a = !!ans[it.id], m = marked.has(it.id);
        const state = `${a ? 'đã trả lời' : 'chưa trả lời'}${m ? ', đã đánh dấu' : ''}`;
        return html`<button type="button" class="exam-cell${a ? ' is-answered' : ''}${m ? ' is-marked' : ''}${it.idx === run.idx ? ' is-current' : ''}" data-jump="${it.idx}" data-cell="${it.id}" aria-label="Câu ${it.no}: ${state}">
          <span class="exam-cell__no">${it.no}</span><span class="exam-cell__state" aria-hidden="true">${a ? TA.icon('check') : ''}${m ? TA.icon('flag') : ''}</span>
        </button>`;
      })}</div>
      <div class="exam-actions">
        <button type="button" class="btn" data-cmd="leaveReview">Quay lại câu đang làm <kbd>Esc</kbd></button>
        <button type="button" class="btn btn--primary" data-cmd="ask">Finish test</button>
      </div>
    </section>`;
  }

  /** Một câu đã chấm (màn đáp án sau mỗi Part, Xem lại): lựa chọn của bạn, đáp án, giải thích, lời thoại, nghe lại. */
  /**
   * Lời thoại bài nghe trong phần đáp án: mở sẵn; câu sau trong cùng đoạn Part 3–4 (prevNo) thì thu gọn, ghi "giống câu N".
   * Dấu **[n]** của sách (chỗ chứa đáp án câu n) được tô riêng cho câu đang xem.
   */
  function scriptBlock(q, no, prevNo, { open = prevNo == null } = {}) {
    if (!q.transcript) return '';
    const body = String(TA.markdown.render(q.transcript))
      .replace(/<strong>\[(\d{1,3})\]<\/strong>/g, (m, n) => `<mark class="exam-script__mark${Number(n) === Number(no) ? ' is-this' : ''}" title="Chỗ chứa đáp án câu ${n}">${n}</mark>`);
    return html`<details class="exam-answer__more exam-script"${open ? TA.h.raw(' open') : ''}>
      <summary>${TA.icon('headphones', { size: 15 })}Lời thoại bài nghe${prevNo != null ? ` (giống câu ${prevNo})` : ''}</summary>
      <div class="prose small" lang="en" data-sel-ctx>${TA.h.raw(body)}</div>
    </details>`;
  }
  /** Câu đầu của chuỗi câu liền nhau có cùng lời thoại (cùng đoạn Part 3–4) đứng trước câu i: trả số câu đó, không thì null. */
  const sameScriptAs = (list, i) => {
    const t = list[i].q.transcript;
    let j = i;
    while (t && j > 0 && list[j - 1].q.transcript === t) j -= 1;
    return j < i ? list[j].no : null;
  };

  /** Số câu đầu của chuỗi câu liền nhau dùng chung đoạn văn (Part 6–7), không thì null. */
  const samePassageAs = (list, i) => {
    const p = list[i].q.passage;
    let j = i;
    while (p && j > 0 && list[j - 1].q.passage === p) j -= 1;
    return j < i ? list[j].no : null;
  };

  /** Khối giải thích sau khi có đáp án: bản của người học (ex.explainEdits) ưu tiên hơn lời gốc; chỉ sửa được ở Xem lại. */
  function explainBlock(ex, q, review) {
    const why = X.explainOf(ex, q);
    return html`${why.text ? html`<div class="prose small exam-answer__why" data-sel-ctx>${TA.markdown.render(why.text)}</div>` : ''}
      ${review && why.mine && q.explain ? html`<details class="xs exam-answer__orig" data-explain-orig><summary class="link-btn" style="cursor:pointer">Lời gốc của lớp</summary><div class="prose small" data-sel-ctx>${TA.markdown.render(q.explain)}</div></details>` : ''}
      ${review ? html`<p class="xs exam-answer__why-meta">${why.mine ? html`<span class="chip" data-explain-mine>Bạn sửa</span> ` : why.text ? '' : html`<span class="muted">Chưa có giải thích. </span>`}<button type="button" class="link-btn" data-explain-edit="${q.id}">${why.text ? 'Sửa giải thích' : 'Viết giải thích'}</button></p>` : ''}`;
  }
  /** Ô sửa giải thích: lưu ở máy bạn, không đổi nội dung lớp; có bản sửa thì có nút dùng lại lời gốc. */
  function explainForm(ex, q, no) {
    const why = X.explainOf(ex, q);
    return html`<form class="exam-explain-form" data-explain-form="${q.id}" novalidate>
      <label class="field"><span class="field__label">Giải thích của bạn cho câu ${no}</span>
        <textarea class="input" name="text" rows="5" maxlength="${X.EXPLAIN_MAX}" data-explain-text>${why.text}</textarea>
        <span class="field__hint">Chỉ lưu trên máy bạn, không đổi nội dung lớp.${why.mine && q.explain ? ' Có thể dùng lại lời gốc của lớp.' : ''}</span></label>
      <div class="row-wrap"><button type="submit" class="btn btn--sm btn--primary">Lưu</button>
        <button type="button" class="btn btn--sm btn--ghost" data-explain-cancel>Huỷ</button>
        ${why.mine ? html`<button type="button" class="btn btn--sm btn--ghost" data-explain-reset>Dùng lại lời gốc</button>` : ''}</div>
    </form>`;
  }

  /** Câu theo chỉ số của cả đề (id → mục của TA.exam.items(ex, null)): Nghe lại tìm băng theo cả đề, không theo số thứ tự trong các Part đã luyện. */
  const wholeItems = (ex) => new Map(X.items(ex, null).map((x) => [x.id, x]));

  function answerCard(ex, it0, a, { marked = false, plan = null, passage = true, state = null, review = false, prevNo = null, passageNo = null, whole = null } = {}) {
    const it = plan && it0.section === 'listening' ? ((whole || wholeItems(ex)).get(it0.id) || it0) : it0; // plan là lịch của cả đề
    const q = it.q;
    const k = keyIdx(q);
    const chosen = a && a.chosen >= 0 ? a.chosen : -1;
    const status = k < 0 ? 'Chưa có đáp án' : chosen < 0 ? 'Bỏ trống' : chosen === k ? 'Đúng' : 'Sai';
    const tone = k < 0 ? 'chip--outline' : chosen === k ? 'chip--accent' : 'chip--danger';
    const psg = q.passage ? passageOf(ex, q.passage) : null;
    const seg = plan && it.section === 'listening' ? X.replaySegment(ex, it.idx, plan, null) : null;
    const img = X.mediaSrc(q.image);
    return html`<article class="exam-answer" data-qid="${q.id}"${review ? html` id="q-${q.id}" tabindex="-1"` : ''}>
      <div class="exam-answer__head">
        <b>Câu ${it.no}</b>${V.scopeChip(it.part || ex.scope)}<span class="chip ${tone}">${status}</span>
        ${marked ? html`<span class="chip">${TA.icon('flag')}Đã đánh dấu</span>` : ''}
        ${a && a.confident ? html`<span class="chip chip--warn">Rất chắc chắn</span>` : ''}
        ${k >= 0 && q.answerSource === 'tro-ly' ? html`<span class="chip chip--warn" title="Không phải đáp án của giáo viên. Hãy đối chiếu khi chữa bài.">Đáp án do trợ lý đề xuất</span>` : ''}
        ${seg ? html`<button type="button" class="btn btn--sm btn--ghost" data-replay="${it.idx}">${TA.icon('volume')}Nghe lại</button>` : ''}
      </div>
      ${review && seg ? html`<div class="exam-review-replay" data-review-replay="${it.idx}" hidden></div>` : ''}
      ${img ? html`<img class="exam-answer__img" src="${img}" alt="Tranh câu ${it.no}">` : ''}
      ${q.prompt ? html`<div class="prose" lang="en" data-sel-ctx>${X.proseHtml(q.prompt)}</div>` : ''}
      ${passage && psg && psg.text ? (passageNo != null
        ? html`<p class="xs muted exam-answer__same">Cùng đoạn văn với câu ${passageNo}</p>`
        : html`<details class="exam-answer__more exam-passage" open><summary>Đoạn văn${psg.title ? `: ${psg.title}` : ''}</summary><div class="prose small" lang="en" data-sel-ctx${review && isAidItem(it) ? TA.h.raw(' data-aid') : ''}>${X.proseHtml(psg.text)}</div></details>`) : ''}
      <div class="options exam-answer__opts${Array.isArray(q.options) && q.options.length ? '' : ' exam-options--letters'}">${range(X.optionCount(q)).map((i) => html`<div class="option${i === k ? ' is-correct' : i === chosen ? ' is-wrong' : ''}">
        <span class="option__key">${LETTERS[i]}</span><span lang="en">${(q.options || [])[i] || ''}</span>${i === k ? html`<span class="option__mark">${TA.icon('check')}</span>` : ''}
      </div>`)}</div>
      <p class="exam-answer__line">Bạn chọn <b>${chosen >= 0 ? LETTERS[chosen] : '(bỏ trống)'}</b> · đáp án <b>${k >= 0 ? LETTERS[k] : 'chưa có'}</b></p>
      ${k >= 0 ? html`<div data-explain="${q.id}">${explainBlock(ex, q, review)}</div>` : ''}
      ${scriptBlock(q, it.no, prevNo)}
      ${review && TA.examTranscribe ? TA.examTranscribe.slot(ex, it, { plan }) : ''}
      ${review && state && TA.quickNote ? TA.quickNote.render(state, {
        ref: {
          kind: 'exam',
          targetId: ex.id,
          subId: q.id,
          label: `${ex.title} · Câu ${it.no}`,
          href: `#/exam/${ex.id}?view=review`,
        },
        sessionId: ex.sessionId || null,
        tags: ['exam', `part-${it.part || ex.scope}`],
      }) : ''}
    </article>`;
  }

  function partcheckView(ex, run, its) {
    const list = its.filter((x) => x.part === run.part && x.section === run.section);
    const ans = run.answers || {};
    const keyed = list.filter((x) => keyIdx(x.q) >= 0);
    const right = keyed.filter((x) => ans[x.id] && ans[x.id].chosen === keyIdx(x.q)).length;
    const plan = run.section === 'listening' ? X.listeningPlan(ex, null) : null;
    const whole = plan ? wholeItems(ex) : null;
    return html`<section class="exam-check" aria-labelledby="exam-check-h">
      <h2 class="exam-check__title" id="exam-check-h" data-exam-heading tabindex="-1">Đáp án Part ${run.part}${PART_EN[run.part] ? `: ${PART_EN[run.part]}` : ''}</h2>
      <p>Đúng <b>${right}/${keyed.length}</b> câu có đáp án. Câu của Part này đã khoá; phần tiếp theo bắt đầu khi bạn bấm Tiếp tục.</p>
      <div class="stack">${list.map((it, i) => answerCard(ex, it, ans[it.id], { plan, whole, prevNo: sameScriptAs(list, i), passageNo: samePassageAs(list, i) }))}</div>
      <div class="exam-actions"><button type="button" class="btn btn--primary btn--lg" data-cmd="next">Tiếp tục <kbd>Enter</kbd></button></div>
    </section>`;
  }

  function confirmView(run, its, now) {
    const pool = run.section === 'reading' ? its.filter((x) => x.section === 'reading') : its;
    const left = pool.filter((x) => !(run.answers || {})[x.id]).length;
    const t = X.tick(run, now);
    return html`<div class="exam-dialog" role="alertdialog" aria-modal="true" aria-labelledby="exam-confirm-t" aria-describedby="exam-confirm-d" data-exam-dialog>
      <div class="exam-dialog__box">
        <h2 class="exam-dialog__title" id="exam-confirm-t">Nộp bài?</h2>
        <p class="exam-dialog__text" id="exam-confirm-d">${left} câu chưa trả lời${t.remaining != null ? html` · còn <b data-exam-clock data-mode="down">${X.clock(t.remaining)}</b>` : ''}. Nộp xong không làm tiếp được; câu bỏ trống tính là sai.</p>
        <div class="exam-dialog__foot">
          <button type="button" class="btn" data-cmd="cancel">Quay lại <kbd>Esc</kbd></button>
          <button type="button" class="btn btn--primary" data-action="finish" data-dialog-ok>Nộp bài <kbd>Enter</kbd></button>
        </div>
      </div>
    </div>`;
  }

  /** Dòng phím tắt ở chân trang: chỉ ghi phím có tác dụng ở màn đang hiện (Review, Directions, hộp nộp bài, câu hỏi). */
  function keysHint(run, nextOk) {
    if (run.phase === 'review') return html`<kbd>R</kbd> hoặc <kbd>Esc</kbd> quay lại câu`;
    if (run.phase === 'confirm') return html`<kbd>Enter</kbd> nộp bài · <kbd>Esc</kbd> làm tiếp`;
    if (run.phase === 'directions' || run.phase === 'partcheck') return nextOk ? html`<kbd>Enter</kbd> hoặc <kbd>N</kbd> sang câu` : '';
    return html`<kbd>A</kbd>–<kbd>D</kbd> chọn${nextOk || run.section === 'reading' ? html` · <kbd>N</kbd> câu sau` : ''}${run.section === 'reading' ? html` · <kbd>P</kbd> câu trước · <kbd>M</kbd> đánh dấu · <kbd>R</kbd> Review` : ''}`;
  }

  /**
   * Thanh dưới như màn thi thật: trái "Mark item for review" (Reading), phải Review, Back, Next (chỉ hiện khi được phép); giữa là nút
   * băng của Luyện (gom gọn ở đây, không có ở Thi thật) hoặc dòng phím tắt.
   */
  function footView(ex, run, its, plan) {
    const it = its[run.idx];
    const markOk = run.section === 'reading' && run.phase === 'reading';
    const marked = !!it && (run.marked || []).includes(it.id);
    const { nextOk, prevOk, reviewOk } = navState(ex, run, plan);
    const transport = run.section === 'listening' ? transportView(ex, run, plan) : '';
    return html`<footer class="exam-foot">
      <div class="exam-foot__start">${markOk ? html`<button type="button" class="exam-mark" role="checkbox" aria-checked="${marked}" data-cmd="mark" aria-keyshortcuts="M">
        <span class="exam-mark__box" aria-hidden="true" data-mark-box>${marked ? TA.icon('check') : ''}</span>Mark item for review</button>` : statusView(run, plan)}</div>
      <div class="exam-foot__mid">${transport || html`<span class="exam-foot__keys" aria-hidden="true">${keysHint(run, nextOk)}</span>`}</div>
      <div class="exam-foot__nav">
        ${reviewOk ? html`<button type="button" class="exam-btn exam-btn--nav" data-cmd="review" aria-keyshortcuts="R">Review</button>` : ''}
        ${prevOk ? html`<button type="button" class="exam-btn exam-btn--nav" data-cmd="prev" aria-keyshortcuts="P ArrowLeft">Back</button>` : ''}
        ${nextOk ? html`<button type="button" class="exam-btn exam-btn--nav exam-btn--next" data-cmd="next" aria-keyshortcuts="N ArrowRight">Next</button>` : ''}
      </div>
    </footer>`;
  }

  function runView(ex, state, run, now) {
    const its = X.items(ex);
    const plan = run.section === 'listening' ? X.listeningPlan(ex) : null;
    const sheet = X.isAnswerSheet(ex, its);
    const playing = playingSet(ex, run, its, plan);
    const base = run.phase === 'confirm' ? (run.confirmFrom || run.section) : run.phase;
    const body = base === 'partcheck' ? partcheckView(ex, run, its)
      : base === 'review' ? reviewView(ex, run, its)
      : sheet ? sheetView(ex, run, its, plan, playing)
      : base === 'directions' ? directionsView(ex, run, its, plan)
      : run.section === 'listening' ? listeningView(ex, run, its, plan, playing) : readingView(ex, run, its);
    const confirm = run.phase === 'confirm';
    return html`<div class="exam is-running${sheet ? ' exam--sheet' : ''}" data-exam="${run.mode}">
      <h1 class="sr-only">${ex.title}: phòng thi</h1>
      <div class="exam-frame"${confirm ? ' inert' : ''}>
        ${barView(ex, run, its, plan, sheet, now)}
        <div class="exam-body">${body}</div>
        ${footView(ex, run, its, plan)}
      </div>
      ${confirm ? confirmView(run, its, now) : ''}
    </div>`;
  }

  // ---------- Giới thiệu, kết quả, xem lại ----------
  /** Điểm ngắn của một lần thi: tổng ước tính L + R, hoặc số câu đúng. */
  function attemptScore(a, ex = null) {
    const est = a && a.exam ? X.estimateOf(a, ex) : null; // lần Luyện vài Part từ bản cũ đã ghi điểm: chỉ hiện số câu đúng
    if (est) return String(est.listening + est.reading);
    return a && a.total ? `${a.correct}/${a.total}` : '–';
  }

  /** Lần thi đang xem ở màn kết quả, xem lại: `?at=<chỉ số trong TA.exam.examAttempts>`, không có (hoặc sai) thì lần gần nhất. */
  function pickAttempt(ex, at) {
    const list = X.examAttempts(ex);
    if (!list.length) return { attempt: null, at: -1, latest: true };
    const n = at === undefined || at === '' ? NaN : Number(at);
    const i = Number.isInteger(n) && n >= 0 && n < list.length ? n : list.length - 1;
    return { attempt: list[i], at: i, latest: i === list.length - 1 };
  }
  /** Đề thi nằm ở trang Đề & sách (buổi học chỉ là nơi cất của đề, không bắt buộc): đường dẫn luôn về đó. */
  function crumbs(ex, state, tail) {
    return html`<nav class="crumbs"><a href="#/de-sach">Đề & sách</a>${TA.icon('chevron-right')}${tail}</nav>`;
  }

  function resumeNotice(ex, run, now) {
    const its = X.items(ex);
    const it = its[run.idx];
    const t = X.tick(run, now);
    const done = Object.keys(run.answers || {}).length;
    const time = t.remaining == null
      ? (run.section !== 'reading' ? 'băng nghe phát tiếp từ chỗ đã dừng' : 'không giới hạn thời gian')
      : t.expired ? 'đã hết giờ' : `còn ${X.clock(t.remaining)}, đồng hồ vẫn chạy khi bạn rời trang`;
    return V.callout(html`<strong>Bạn đang thi dở</strong> (${run.mode === 'luyen' ? 'Luyện' : 'Thi thật'}): ${run.section === 'reading' ? 'Reading' : 'Listening'}${it ? `, câu ${it.no}` : ''} · ${done}/${its.length} câu đã trả lời · ${time}.
      <div class="row-wrap" style="margin-top:12px">
        <button type="button" class="btn btn--primary" data-action="resume" data-autofocus>${TA.icon('play')}Tiếp tục</button>
        <button type="button" class="btn" data-action="submit-now">Nộp bài với các câu đã làm</button>
        <button type="button" class="btn btn--ghost" data-action="abandon">Bỏ lần thi này</button>
      </div>`, { icon: 'clock' });
  }

  function openScopes(counts) {
    return X.PRACTICE_SCOPES.filter((s) => !s.parts || s.parts.every((p) => counts.parts[p]));
  }

  function scopeMeta(scope, ex) {
    const n = X.items(ex, scope.parts || null).length;
    const t = X.practiceTime(scope.parts, 0, ex);
    // Cả đề: đồng hồ chỉ chạy cho phần đọc, phần nghe theo độ dài băng (~45 phút)
    if (t.listen && !t.tape) return `${n} câu · nghe khoảng ${t.listen} phút + đọc ${t.standard} phút`;
    return t.tape ? `${n} câu · nghe theo băng + đọc ${t.standard} phút` : `${n} câu · ${t.standard} phút`;
  }

  /** Phạm vi luyện: Đề/Cụm chọn một, từng Part chọn nhiều; đổi nhóm này thì bỏ chọn nhóm kia. */
  function practiceScope(ex, counts, picked = 'all') {
    const open = openScopes(counts);
    const hit = open.find((s) => s.id === picked);
    const byPart = !!hit && hit.group === 'part';
    const sel = hit && !byPart ? picked : 'all';
    const groups = [['de', 'Đề'], ['cum', 'Cụm']];
    const parts = open.filter((s) => s.group === 'part');
    return html`<fieldset class="exam-scopes">
      <legend class="field__label">Phạm vi luyện</legend>
      ${groups.map(([id, label]) => {
        const list = open.filter((s) => s.group === id);
        if (!list.length) return '';
        return html`<div class="exam-scopes__group">
          <span class="exam-scopes__name">${label}</span>
          <div class="exam-scopes__row" role="radiogroup" aria-label="${label}">
            ${list.map((s) => html`<label class="exam-scope">
              <input type="radio" name="scope" value="${s.id}" ${!byPart && s.id === sel ? 'checked' : ''}>
              <span><b>${s.label}</b><span class="exam-scope__meta">${scopeMeta(s, ex)}</span></span>
            </label>`)}
          </div>
        </div>`;
      })}
      ${parts.length ? html`<div class="exam-scopes__group">
        <span class="exam-scopes__name" id="exam-scope-parts">Từng Part (chọn một hoặc nhiều)</span>
        <div class="exam-scopes__row" role="group" aria-labelledby="exam-scope-parts">
          ${parts.map((s) => html`<label class="exam-scope">
            <input type="checkbox" name="part" value="${s.parts[0]}" ${byPart && s.id === picked ? 'checked' : ''}>
            <span><b>${s.label}</b><span class="exam-scope__meta">${scopeMeta(s, ex)}</span></span>
          </label>`)}
        </div>
      </div>` : ''}
    </fieldset>`;
  }

  function timeHint(t) {
    if (t.listenMinutes != null) return `Chuẩn thi thật: đọc ${t.standard} phút. Phần nghe và phần đọc có đồng hồ riêng; băng vẫn phát khi hết giờ.`;
    if (t.tape) return `Chuẩn thi thật: phần đọc ${t.standard} phút. Phần nghe theo băng; đổi phút nghe thì phần nghe cũng bấm giờ.`;
    if (t.listen) return `Chuẩn thi thật: nghe khoảng ${t.listen} phút, đọc ${t.standard} phút. Đồng hồ chỉ chạy cho phần đọc; đổi phút nghe thì phần nghe cũng bấm giờ.`;
    if (t.clock === 'listening') return `Chuẩn thi thật: ${t.standard} phút. Băng vẫn phát; hết giờ đồng hồ về 0.`;
    return `Chuẩn thi thật: ${t.standard} phút.`;
  }

  const SECTIONS = [['listening', 'Listening'], ['reading', 'Reading']];
  const minutesLabel = (key) => (key === 'L' ? 'Listening' : key === 'R' ? 'Reading' : `Part ${key}`);
  /** Dòng đặt phút cho phần thi `section`: một Part thì là chính Part đó, nhiều Part thì là tổng của cụm. */
  const totalLabel = (section, rows) => (rows.length === 1 ? minutesLabel(rows[0].key) : `Tổng ${section === 'listening' ? 'Listening' : 'Reading'}`);
  /** Chữ số phút của phạm vi: có đồng hồ riêng cho phần nghe thì ghi cả hai. */
  const minutesNow = (t) => (t.listenMinutes != null ? `Nghe ${t.listenMinutes} + đọc ${t.minutes} phút` : `${t.minutes} phút`);

  /** Tên nút ±1 cho trình đọc màn hình: kèm Part hoặc cụm, vì một màn có nhiều dòng giống nhau. */
  const stepLabel = (step, label) => `${step < 0 ? 'Bớt' : 'Thêm'} 1 phút – ${label}`;

  /** Một dòng: −1, ô gõ số phút, +1. `key`: Part, hoặc tên phần thi (dòng tổng). Ô không có name: biểu mẫu chỉ nhận ô ẩn `minutes`. */
  function minuteRow(key, label) {
    return html`<div class="exam-minute" data-minute-row="${key}" role="group" aria-label="Thời gian ${label}">
      <span class="exam-minute__name"><b data-minute-name>${label}</b><span class="exam-minute__std" data-minute-std></span></span>
      <span class="exam-stepper">
        <button type="button" class="exam-step" data-minute-step="-1" aria-label="${stepLabel(-1, label)}">−1</button>
        <input class="input exam-minute__input" type="number" inputmode="numeric" min="${X.MINUTES_MIN}" max="${X.MINUTES_MAX}" step="1" data-minute-input aria-label="Số phút, ${label}">
        <button type="button" class="exam-step" data-minute-step="1" aria-label="${stepLabel(1, label)}">+1</button>
      </span>
    </div>`;
  }

  function practiceTime(ex, counts) {
    const own = savedMinutes(ex.id);
    const t = X.practiceTime(null, 0, ex, own);
    const keys = [...new Set([...t.rows.map((r) => r.key).filter((k) => /[LR]/.test(k)), ...Object.keys(counts.parts).filter((p) => /^[1-7]$/.test(p)).sort()])];
    return html`<div class="exam-timepick">
      <div class="exam-timepick__head">
        <div>
          <p class="exam-timepick__label">Thời gian</p>
          <p class="exam-timepick__now" data-time-now aria-live="polite">${minutesNow(t)}</p>
        </div>
        <button type="button" class="btn btn--sm" data-minute-reset ${t.custom ? '' : 'disabled'}>Về giờ chuẩn</button>
      </div>
      <p class="exam-timepick__hint" data-time-hint>${timeHint(t)}</p>
      <div class="exam-minutes" data-minute-box>
        ${SECTIONS.map(([id, label]) => minuteRow(id, label))}
        <details class="exam-minutes__parts" data-minute-parts ${t.custom ? 'open' : ''}>
          <summary>Đặt phút cho từng Part</summary>
          <div class="exam-minutes__grid">${keys.map((k) => minuteRow(k, minutesLabel(k)))}</div>
        </details>
      </div>
      <input type="hidden" name="minutes" value="${JSON.stringify(own)}">
    </div>`;
  }

  /** Phút tự đặt đang nằm trong biểu mẫu (ô ẩn `minutes`). */
  function formMinutes(form) {
    try { return X.cleanMinutes(JSON.parse(form.minutes.value || '{}')); } catch { return {}; }
  }

  /** Phạm vi và giờ luyện theo các lựa chọn hiện tại của biểu mẫu. */
  function formTime(form, ex) {
    const picked = [...form.querySelectorAll('[name="part"]:checked')].map((c) => c.value);
    return X.practiceTime(X.scopeParts(form.scope && form.scope.value, picked), 0, ex || null, formMinutes(form));
  }

  /** Đổi phút của một dòng: Part thì ghi thẳng, dòng tổng thì chia lại cho các Part của cụm. Giá trị hỏng: false, không đổi gì. */
  function setRowMinutes(form, ex, key, value) {
    const rows = formTime(form, ex).rows;
    const group = rows.filter((r) => r.section === key);
    const next = group.length ? X.spreadMinutes(group, value) : X.cleanMinutes({ [key]: value });
    if (!Object.keys(next).length) return false;
    form.minutes.value = JSON.stringify({ ...formMinutes(form), ...next });
    return true;
  }

  /** Khoá, mở một nút. Nút đang giữ tiêu điểm mà bị khoá thì trình duyệt bỏ tiêu điểm về body: chuyển sang `to` trước. */
  function lockButton(btn, off, to) {
    if (off && to && !to.disabled && btn === document.activeElement) to.focus({ preventScroll: true });
    btn.disabled = off;
  }

  /** Ghi số phút vào các dòng; ô đang gõ (`typing`) giữ nguyên chữ người học đang gõ. */
  function paintMinutes(form, time, untimed, typing = null) {
    const paint = (el, rows, label) => {
      el.hidden = !rows.length;
      if (!rows.length) return;
      const minutes = U.sum(rows, (r) => r.minutes), standard = U.sum(rows, (r) => r.standard);
      const max = rows.length * X.MINUTES_MAX;
      // Đề rất ngắn: chuẩn của một Part có thể làm tròn về 0 phút
      const min = Math.min(standard, rows.length * X.MINUTES_MIN);
      const input = el.querySelector('[data-minute-input]');
      if (input !== typing) input.value = String(minutes);
      input.min = String(min);
      input.max = String(max);
      input.disabled = untimed;
      if (label) {
        el.querySelector('[data-minute-name]').textContent = label;
        el.setAttribute('aria-label', `Thời gian ${label}`);
        input.setAttribute('aria-label', `Số phút, ${label}`);
        for (const n of [-1, 1]) el.querySelector(`[data-minute-step="${n}"]`).setAttribute('aria-label', stepLabel(n, label));
      }
      el.querySelector('[data-minute-std]').textContent = `chuẩn ${standard}`;
      lockButton(el.querySelector('[data-minute-step="-1"]'), untimed || minutes <= rows.length * X.MINUTES_MIN, input);
      lockButton(el.querySelector('[data-minute-step="1"]'), untimed || minutes >= max, input);
    };
    let several = false;
    for (const [id] of SECTIONS) {
      const rows = time.rows.filter((r) => r.section === id);
      several = several || rows.length > 1;
      const el = form.querySelector(`[data-minute-row="${id}"]`);
      if (el) paint(el, rows, rows.length ? totalLabel(id, rows) : '');
    }
    form.querySelectorAll('[data-minute-parts] [data-minute-row]').forEach((el) => {
      const row = time.rows.find((r) => r.key === el.dataset.minuteRow);
      // Phần chỉ có một Part: dòng phía trên đã là Part đó
      const alone = row && time.rows.filter((r) => r.section === row.section).length === 1;
      paint(el, row && !alone ? [row] : [], '');
    });
    const box = form.querySelector('[data-minute-parts]');
    if (box) box.hidden = !several;
    const reset = form.querySelector('[data-minute-reset]');
    const first = SECTIONS.map(([id]) => form.querySelector(`[data-minute-row="${id}"]`)).find((el) => el && !el.hidden);
    if (reset) lockButton(reset, untimed || !time.custom, first && first.querySelector('[data-minute-input]'));
  }

  function paintPractice(form, ex, typing = null) {
    const box = form.querySelector('[data-practice]');
    if (!box) return;
    const luyen = form.querySelector('[name="mode"]:checked').value === 'luyen';
    // "Có giải thích ngay": làm từng câu của cả đề (trang Làm bài), nên phạm vi, giờ không dùng
    const explain = luyen && !!(form.explain && form.explain.checked);
    box.hidden = !luyen;
    form.untimed.disabled = !luyen || explain;
    const opts = form.querySelector('[data-practice-opts]');
    if (opts) opts.hidden = explain;
    const go = form.querySelector('[data-start-label]');
    if (go) go.textContent = explain ? 'Làm từng câu' : 'Vào phòng thi';
    if (!luyen || explain) return;
    const time = formTime(form, ex);
    const untimed = form.untimed.checked;
    const now = form.querySelector('[data-time-now]');
    const hint = form.querySelector('[data-time-hint]');
    if (now) now.textContent = untimed ? 'Không giới hạn' : minutesNow(time);
    if (hint) hint.textContent = untimed ? 'Đồng hồ không đếm. Bạn nộp khi làm xong.' : timeHint(time);
    paintMinutes(form, time, untimed, typing);
  }

  /** Màn giới thiệu. `query.mode` (that | luyen) và `query.scope` (Luyện: mã phạm vi) chọn sẵn từ nút trên thẻ đề ở trang Đề & sách. */
  function intro(ex, state, now, query = {}) {
    const c = X.counts(ex);
    const st = state.settings.exam || {};
    const sheet = X.isAnswerSheet(ex);
    const paper = X.paperOf(ex);
    const plan = X.listeningPlan(ex);
    const run = ex.examRun;
    const both = c.listening > 0 && c.reading > 0;
    const scoreMode = both && st.showEstimate !== false && hasTable(st.scaleTable || 'pltmax-2024');
    const stale = TA.exercises.staleCount(ex);
    const atts = (ex.attempts || []).filter((a) => a && a.exam);
    const last = X.lastAttempt(ex);
    const mode = ['that', 'luyen'].includes(query.mode) ? query.mode : st.strict === false ? 'luyen' : 'that';
    // Đề có chữ (không phải phiếu trả lời) thì Luyện có thêm cách làm từng câu, xem giải thích ngay sau mỗi câu
    const canExplain = !sheet;
    const howListen = plan.kind === 'track' ? (plan.cues.length ? 'một tệp nghe liền mạch, câu tự hiện theo băng' : 'một tệp nghe liền mạch, bấm Next để sang câu')
      : plan.kind === 'tapes' ? `${plan.entries.length} băng theo Part (${plan.entries.map((e) => e.part).join(', ')}), phát nối tiếp${X.audioDriven(plan) ? ', câu tự hiện theo băng' : ', bấm Next để sang câu'}`
      : plan.kind === 'clips' ? 'tệp theo câu, nghỉ 5–8 giây giữa các câu như băng thật' : 'không có tệp nghe: dùng đĩa, băng của bạn và bấm Next';
    return html`
      ${crumbs(ex, state, html`<span>Phòng thi</span>`)}
      <div class="grid-12" style="margin-top:18px">
        <section class="span-7 card exam-intro">
          <div class="row-wrap">${V.scopeChip(ex.scope)}<span class="chip">${(TA.toeic.kind(ex.kind) || {}).label || ''}</span>${V.originChip(ex)}</div>
          <h1 class="page-title" style="margin:14px 0 6px">${ex.title}</h1>
          <p class="subtle">Phòng thi trên máy: giao diện và luật như bài thi TOEIC trên máy tính.</p>
          <dl class="exam-facts">
            ${c.listening ? html`<div><dt>Listening</dt><dd>${c.listening} câu · ${howListen}</dd></div>` : ''}
            ${c.reading ? html`<div><dt>Reading</dt><dd>${c.reading} câu · ${X.readingMinutes(ex)} phút, đếm ngược</dd></div>` : ''}
            ${sheet ? html`<div><dt>Cách làm</dt><dd>Phiếu trả lời: ${paper ? 'đề in hiện bên trái' : 'đề trong sách hoặc tệp của bạn'}, tô đáp án ở lưới bên phải</dd></div>` : ''}
          </dl>
          ${c.keyed < c.total ? html`<p class="small muted">${c.total - c.keyed} câu chưa có đáp án: sẽ không được chấm.</p>` : ''}
          ${stale && !run ? html`<div style="margin-top:12px">${V.callout(html`Đáp án đã thay đổi ở ${stale} câu bạn làm lần trước.
            <div style="margin-top:10px"><button class="btn btn--sm" type="button" data-action="regrade">${TA.icon('check')}Chấm lại theo đáp án mới</button></div>`, { icon: 'info' })}</div>` : ''}
          <hr>
          ${run ? resumeNotice(ex, run, now) : html`<form class="stack" data-exam-start novalidate>
            <fieldset class="exam-modes">
              <legend class="field__label">Chế độ</legend>
              <label class="exam-mode"><input type="radio" name="mode" value="that" ${mode === 'that' ? 'checked' : ''}>
                <span><b>Thi thật</b><span class="exam-mode__hint">Theo luật phòng thi: băng nghe phát một lần, không dừng, không tua, không quay lại câu nghe; không xem đáp án giữa chừng; Reading đếm ngược, hết giờ tự nộp.</span></span></label>
              <label class="exam-mode"><input type="radio" name="mode" value="luyen" ${mode === 'luyen' ? 'checked' : ''}>
                <span><b>Luyện</b><span class="exam-mode__hint">Chọn cả đề, một cụm Part hoặc vài Part tuỳ ý. Được dừng băng, nghe lại, quay lại câu trước; xem đáp án sau mỗi Part.</span></span></label>
            </fieldset>
            <div data-practice ${mode === 'luyen' ? '' : 'hidden'}>
              ${canExplain ? html`<label class="check" style="margin-bottom:12px"><input type="checkbox" name="explain"> Có giải thích ngay: làm từng câu của cả đề, xem đáp án và giải thích sau mỗi câu, không bấm giờ. Kết quả được lưu khi làm tới câu cuối. Lượt làm dở tự lưu trên máy, mở lại đề để làm tiếp.</label>` : ''}
              <div data-practice-opts>
                ${practiceScope(ex, c, query.scope)}
                ${practiceTime(ex, c)}
              </div>
            </div>
            <label class="check"><input type="checkbox" name="untimed" ${mode === 'luyen' ? '' : 'disabled'}> Luyện không giới hạn thời gian</label>
            <label class="field" style="max-width:340px">
              <span class="field__label">${scoreMode ? 'Trước khi thi: bạn dự đoán được bao nhiêu điểm (10–990)?' : 'Trước khi thi: bạn dự đoán đúng bao nhiêu %?'}</span>
              <input class="input" type="number" name="predicted" min="${scoreMode ? 10 : 0}" max="${scoreMode ? 990 : 100}" step="1" placeholder="${scoreMode ? 'vd. 650' : 'vd. 70'}" data-score="${scoreMode ? '1' : ''}">
              <span class="field__hint">Không bắt buộc. So dự đoán với kết quả giúp bạn tự đánh giá sát hơn.</span>
              <span class="field__error"></span>
            </label>
            <div class="row-wrap"><button class="btn btn--primary btn--lg" type="submit" data-autofocus>${TA.icon('play')}<span data-start-label>Vào phòng thi</span></button>
              ${sheet ? html`<a class="btn btn--lg btn--ghost" href="#/quiz/${ex.id}">Chấm từng câu (đọc câu trong sách)</a>` : ''}</div>
          </form>`}
        </section>
        <aside class="span-5 stack">
          <section class="card">
            <div class="card__head"><h2 class="card__title">Các lần thi</h2>${atts.length ? html`<span class="card__hint">${atts.length} lần</span>` : ''}</div>
            ${atts.length ? html`<p class="small muted" style="margin:0 0 4px">Bấm một lần thi để xem kết quả và xem lại từng câu của lần đó.</p>
              <div class="list exam-attempts">${atts.map((a, i) => ({ a, i })).reverse().map(({ a, i }) => html`<a class="list-item exam-attempt" href="#/exam/${ex.id}?view=result&at=${i}">
                <div class="list-item__main"><div class="small">${U.fmtDateTime(a.at)}${a.exam.mode === 'luyen' ? ` · Luyện${a.exam.parts ? ` ${X.scopeLabel(a.exam.parts)}` : ''}` : ' · Thi thật'}${a.exam.auto ? ' · tự nộp' : ''}</div>
                ${a.seconds != null ? html`<div class="list-item__meta">${minutesText(a.seconds)} làm bài${a.exam.readingSeconds != null && a.exam.readingSeconds < a.seconds ? ` · phần đọc ${minutesText(a.exam.readingSeconds)}` : ''}</div>` : ''}</div>
                <b class="num">${attemptScore(a, ex)}</b>${TA.icon('chevron-right')}
              </a>`)}</div>
              ${last ? html`<div class="row-wrap" style="margin-top:10px"><a class="btn btn--sm" href="#/exam/${ex.id}?view=review&at=${atts.length - 1}">Xem lại lần cuối</a></div>` : ''}`
              : html`<p class="small muted">Chưa thi lần nào trong phòng thi.</p>`}
          </section>
          ${V.callout(html`Dự đoán trước, thi đúng giờ, rồi so với kết quả: luyện tự đánh giá. Câu sai và câu bỏ trống tự vào <a href="#/mistakes">Sổ lỗi sai</a> theo Part; hãy tự giải thích lại từng câu bằng lời của bạn.`, { icon: 'target' })}
        </aside>
      </div>`;
  }

  // ---------- Thống kê màn kết quả (C3): thời gian từng câu, so với các lần thi trước ----------
  // Tính một lần cho mỗi lần thi rồi ghi nhớ tới khi dữ liệu đổi: vẽ lại trang (quay lại kết quả, biểu đồ) không tính lại 200 câu
  let statsMemo = null;
  function resultStats(state, ex, attempt) {
    const key = [ex.id, attempt.at, (ex.attempts || []).length, state.exercises.length, (state.meta && state.meta.updatedAt) || ''].join('|');
    if (statsMemo && statsMemo.state === state && statsMemo.key === key) return statsMemo.value;
    const value = { timing: X.timing(ex, attempt), compare: X.compare(state, ex, attempt) };
    statsMemo = { state, key, value };
    return value;
  }

  const MODE_LABEL = { that: 'Thi thật', luyen: 'Luyện', quiz: 'Làm từng câu', tay: 'Ghi điểm tay' };
  /** Thời lượng bằng lời: "45 giây", "3 phút 05 giây", "75 phút". */
  function dur(s) {
    const n = Math.max(0, Math.round(Number(s) || 0));
    if (n < 60) return `${n} giây`;
    const m = Math.floor(n / 60), r = n % 60;
    return r ? `${m} phút ${String(r).padStart(2, '0')} giây` : `${m} phút`;
  }
  const signed = (n) => `${n >= 0 ? '+' : ''}${n}`;
  const dayOf = (at) => U.fmtDate(U.toISO(new Date(at)), 'numeric');
  /** Số câu gọn: 12 số đầu, phần còn lại ghi "+N câu". */
  const nosText = (nos, max = 12) => `${nos.slice(0, max).join(', ')}${nos.length > max ? ` (+${nos.length - max} câu)` : ''}`;
  const pctOf = (part, total) => (total ? `${Math.round((part * 100) / total)}%` : '–');

  /** Thời gian: phần đọc so với giới hạn, câu trả lời phút cuối, câu bỏ trống, thời gian từng câu theo Part (phần đọc). */
  function timingCard(ex, t, at) {
    if (!t) return '';
    const r = t.reading, lm = t.lastMinute, bl = t.blank;
    const parts = t.parts.filter((p) => p.section === 'reading');
    const readTotal = U.sum(parts, (p) => p.seconds);
    const heavy = readTotal && parts.length > 1 ? [...parts].sort((a, b) => b.seconds - a.seconds)[0] : null;
    const readLine = !r ? '' : r.seconds == null ? html`<li>Chưa vào phần đọc.</li>`
      : r.limit == null ? html`<li>Phần đọc: <b class="num">${X.clock(r.seconds)}</b> (không giới hạn thời gian).</li>`
      : html`<li>Phần đọc: <b class="num">${X.clock(r.seconds)}</b> / ${X.clock(r.limit)}${r.auto ? ' · hết giờ, bài tự nộp' : r.over ? ` · quá giờ ${dur(r.over)} (Luyện)` : r.left ? ` · còn dư ${dur(r.left)}` : ''}.</li>`;
    return html`<section class="span-7 card exam-time" aria-labelledby="exam-time-h">
      <div class="card__head"><h2 class="card__title" id="exam-time-h">Thời gian</h2><span class="card__hint">theo lúc chọn đáp án</span></div>
      <ul class="exam-time__facts">
        ${readLine}
        ${t.listening ? html`<li>Phần nghe: <span class="num">${X.clock(t.listening.seconds)}</span>${t.listening.limit != null ? html` / ${X.clock(t.listening.limit)}` : ''} (tính cả lúc rời phòng thi).</li>` : ''}
        ${lm ? html`<li>Câu trả lời phút cuối (chọn hoặc đổi trong ${lm.window / 60} phút cuối phần đọc): <b class="num">${lm.count}</b>${lm.count ? ` · ${lm.correct} đúng, ${lm.wrong} sai${lm.late ? `, ${lm.late} câu sau khi hết giờ` : ''} · câu ${nosText(lm.nos)}` : ''}.</li>` : ''}
        <li>Câu bỏ trống: <b class="num">${bl.count}</b>${bl.count ? html` (Listening ${bl.listening}, Reading ${bl.reading}) · câu ${nosText(bl.nos)} · <a href="#/exam/${ex.id}?view=review&at=${at}&filter=blank">xem lại</a>` : ''}.</li>
        ${heavy ? html`<li>Part ${heavy.part} chiếm <b class="num">${pctOf(heavy.seconds, readTotal)}</b> thời gian phần đọc (trung bình ${dur(heavy.avg)} mỗi câu).</li>` : ''}
      </ul>
      ${parts.length ? html`<div class="table-wrap"><table class="table exam-time__table">
        <thead><tr><th>Part</th><th class="r">Câu</th><th class="r">TB/câu</th><th class="r">Lâu nhất</th><th class="r">% giờ</th></tr></thead>
        <tbody>${parts.map((p) => html`<tr><td class="nowrap">Part ${p.part}${p.goal ? html`<span class="exam-time__goal">${X.clock(p.seconds)} / ${X.clock(p.goal)}</span>` : ''}</td><td class="r num">${p.answered}</td><td class="r num">${X.clock(p.avg)}</td>
          <td class="r num">câu ${p.longest.no} · ${X.clock(p.longest.seconds)}</td><td class="r num">${pctOf(p.seconds, readTotal)}</td></tr>`)}</tbody>
      </table></div>` : ''}
      <p class="small muted exam-time__note">Mỗi câu chỉ lưu lúc chọn đáp án lần cuối: thời gian một câu tính từ lần chọn liền trước tới lần chọn câu đó, nên là số gần đúng.${t.listening ? ' Phần nghe chạy theo băng nên không chia theo câu.' : ''}</p>
    </section>`;
  }

  /** "47 phút", "dưới 1 phút" từ số giây. */
  function minutesText(secs) {
    const m = Math.round(Number(secs) / 60);
    return m >= 1 ? `${m} phút` : 'dưới 1 phút';
  }
  /** Ngày của một lần làm trong bảng "Mọi lần làm đề này": lần khác thì là liên kết mở lần đó (phòng thi: màn kết quả ?at=; làm từng câu: trang bài). */
  function attemptLink(ex, x) {
    const day = U.fmtDate(U.toISO(new Date(x.at)), 'short');
    if (x.current) return day;
    const href = x.examAt != null ? `#/exam/${ex.id}?view=result&at=${x.examAt}` : `#/quiz/${encodeURIComponent(ex.id)}`;
    return html`<a href="${href}">${day}</a>`;
  }

  /** So với lần làm trước của cùng đề: số câu đúng, điểm (khi bật ước tính), từng Part; bảng mọi lần làm. */
  function sameExamCard(ex, cmp, showEst) {
    const cur = cmp.same.find((x) => x.current);
    if (!cur) return '';
    const prev = cmp.prevSame, d = cmp.deltaSame;
    const rows = prev ? TA.toeic.PARTS.map((p) => String(p.id)).filter((p) => cur.parts[p] && cur.parts[p].total) : [];
    const score = (x) => `${x.correct ?? '–'}/${x.total || '–'}`;
    return html`<section class="span-5 card exam-compare" aria-labelledby="exam-same-h">
      <div class="card__head"><h2 class="card__title" id="exam-same-h">So với lần trước</h2>${cmp.same.length > 1 ? html`<span class="card__hint">${cmp.same.length} lần làm đề này</span>` : ''}</div>
      ${prev ? html`
        <p>Lần trước (${dayOf(prev.at)}, ${MODE_LABEL[prev.mode]}): <b class="num">${score(prev)}</b> câu đúng → lần này <b class="num">${score(cur)}</b>${d.correct != null ? ` (${signed(d.correct)} câu)` : ''}.</p>
        ${showEst && d.score != null ? html`<p>Điểm ước tính ${prev.score} → ${cur.score} (${signed(d.score)}): Listening ${signed(d.listening)}, Reading ${signed(d.reading)}.</p>` : ''}
        ${rows.length ? html`<div class="table-wrap"><table class="table">
          <thead><tr><th>Part</th><th class="r">Lần trước</th><th class="r">Lần này</th><th class="r">Chênh</th></tr></thead>
          <tbody>${rows.map((p) => {
            const q = prev.parts[p], c = cur.parts[p];
            return html`<tr><td class="nowrap">Part ${p}</td><td class="r num">${q && q.total ? `${q.correct}/${q.total}` : '–'}</td><td class="r num">${c.correct}/${c.total}</td><td class="r num">${d.parts[p] != null ? signed(d.parts[p]) : '–'}</td></tr>`;
          })}</tbody>
        </table></div>` : ''}`
        : cmp.same.length > 1
          ? html`<p class="small muted">Đây là lần đầu bạn làm đề này. Các lần sau ở bảng "Mọi lần làm đề này" bên dưới; mở lần sau để so từng Part.</p>`
          : html`<p class="small muted">Đây là lần đầu bạn làm đề này. Làm lại sau vài ngày, khi không còn nhớ đáp án, để so từng Part.</p>`}
      ${cmp.same.length > 1 ? html`<details class="exam-compare__all"><summary>Mọi lần làm đề này</summary>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Ngày</th><th>Cách làm</th><th class="r">Đúng</th>${showEst ? html`<th class="r">Điểm</th>` : ''}<th class="r">Phút</th></tr></thead>
          <tbody>${[...cmp.same].reverse().map((x) => html`<tr class="${x.current ? 'is-current' : ''}" aria-current="${x.current}">
            <td class="nowrap">${attemptLink(ex, x)}</td><td>${MODE_LABEL[x.mode]}${x.current ? ' (lần này)' : ''}</td><td class="r num">${score(x)}</td>
            ${showEst ? html`<td class="r num">${x.score ?? '–'}</td>` : ''}<td class="r num">${x.seconds != null ? Math.max(1, Math.round(x.seconds / 60)) : '–'}</td></tr>`)}</tbody>
        </table></div><p class="xs muted" style="margin:6px 0 0">Bấm ngày để mở lần làm đó (lần thi trong phòng thi: kết quả và xem lại từng câu).</p></details>` : ''}
    </section>`;
  }

  /** Điểm thi thử theo thời gian (mọi đề): chênh so với lần gần nhất trước đó, biểu đồ L/R (vẽ ở mount), bảng các lần gần nhất. */
  function timelineCard(cmp) {
    const list = cmp.timeline;
    const ci = list.findIndex((x) => x.current);
    if (list.length < 2 || ci < 0) return '';
    const from = Math.max(0, Math.min(ci - 3, list.length - 8));
    const shown = list.slice(from, from + 8);
    const manual = list.some((x) => x.mode === 'tay');
    return html`<section class="span-12 card exam-history" aria-labelledby="exam-hist-h">
      <div class="card__head"><h2 class="card__title" id="exam-hist-h">Điểm thi thử theo thời gian</h2><span class="card__hint">${manual ? 'điểm ước tính và điểm ghi tay' : 'điểm ước tính'} · ${list.length} lần</span></div>
      ${cmp.delta && cmp.prev ? html`<p>So với lần thi thử gần nhất trước đó (${cmp.prev.title}, ${U.fmtDate(cmp.prev.day, 'numeric')}): tổng <b class="num">${signed(cmp.delta.total)}</b> · Listening ${signed(cmp.delta.listening)} · Reading ${signed(cmp.delta.reading)}.</p>` : ''}
      <div class="legend exam-history__legend"><span><i class="line" style="background:var(--viz-1)"></i>Listening</span><span><i class="line" style="background:var(--viz-2)"></i>Reading</span></div>
      <div data-chart="exam-history"></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Ngày</th><th>Đề</th><th class="r exam-lr">L</th><th class="r exam-lr">R</th><th class="r">Tổng</th><th class="r">Chênh</th></tr></thead>
        <tbody>${shown.map((x) => {
          const k = list.indexOf(x);
          const p = k > 0 ? list[k - 1] : null;
          return html`<tr class="${x.current ? 'is-current' : ''}" aria-current="${x.current}">
            <td class="nowrap">${U.fmtDate(x.day, 'short')}</td>
            <td>${x.title}${x.current ? html` <span class="chip chip--accent">lần này</span>` : x.mode === 'tay' ? html` <span class="muted xs">(ghi tay)</span>` : x.mode === 'quiz' ? html` <span class="muted xs">(làm từng câu)</span>` : ''}</td>
            <td class="r num exam-lr">${x.listening}</td><td class="r num exam-lr">${x.reading}</td>
            <td class="r num"><b>${x.total}</b><span class="exam-lr-inline">L ${x.listening} · R ${x.reading}</span></td><td class="r num">${p ? signed(x.total - p.total) : '–'}</td></tr>`;
        })}</tbody>
      </table></div>
    </section>`;
  }

  function resultView(ex, state, attempt, at = X.examAttempts(ex).length - 1) {
    const latest = at === X.examAttempts(ex).length - 1;
    const b = X.breakdown(ex, attempt, state.settings);
    const est = b.estimate;
    const pct = attempt.total ? Math.round((attempt.correct / attempt.total) * 100) : null;
    const blank = b.listening.blank + b.reading.blank;
    const rows = TA.toeic.PARTS.map((p) => {
      const r = b.parts[String(p.id)];
      return { part: p, correct: r ? r.correct : 0, total: r ? r.total : 0, n: r && r.total ? 1 : 0, pct: r && r.total ? U.pct(r.correct, r.total) : null };
    });
    const used = TA.toeic.PARTS.filter((p) => b.parts[String(p.id)]);
    const wrongParts = used.filter((p) => b.parts[String(p.id)].total > b.parts[String(p.id)].correct);
    const its = X.items(ex, (attempt.exam && attempt.exam.parts) || null);
    const ses = ex.sessionId ? TA.sessions.get(state, ex.sessionId) : null;
    const diff = (a, b2) => `${a - b2 >= 0 ? '+' : ''}${a - b2}`;
    const predicted = attempt.predictedScore != null && est ? `Dự đoán ${attempt.predictedScore} → ước tính ${est.total} (${diff(est.total, attempt.predictedScore)})`
      : attempt.predicted != null && pct != null ? `Dự đoán ${attempt.predicted}% → thực tế ${pct}% (${diff(pct, attempt.predicted)})` : '';
    const minutes = Math.max(1, Math.round((attempt.seconds || 0) / 60));
    const st = resultStats(state, ex, attempt);
    return html`<div class="exam-result">
      ${crumbs(ex, state, html`<a href="#/exam/${ex.id}">Phòng thi</a>${TA.icon('chevron-right')}<span>Kết quả</span>`)}
      <section class="hero exam-result__hero" style="grid-template-columns:1fr;margin-top:14px">
        <div style="position:relative;z-index:1">
          <div class="hero__date">${latest ? 'Kết quả thi thử' : `Kết quả lần thi ${U.fmtDateTime(attempt.at)}`} · ${ex.title}${attempt.exam.mode === 'luyen' ? ' · Luyện' : ''}${attempt.exam.parts ? ` · ${X.scopeLabel(attempt.exam.parts)}` : ''}${attempt.exam.minutes != null && !attempt.exam.untimed ? ` · ${attempt.exam.listenMinutes != null ? `nghe ${attempt.exam.listenMinutes} + đọc ` : ''}${attempt.exam.minutes} phút` : ''}${attempt.exam.auto ? ' · tự nộp khi hết giờ' : ''}</div>
          <h1 class="hero__title">${est ? html`${est.total} <span class="exam-est">điểm ước tính</span>` : attempt.total ? html`${attempt.correct}/${attempt.total} câu đúng` : 'Đã lưu bài thi'}</h1>
          <div class="hero__meta">
            ${est ? html`<span>${TA.icon('headphones')}Listening ${est.listening} · ${TA.icon('reading')}Reading ${est.reading} (ước tính)</span>` : ''}
            ${attempt.total ? html`<span>${TA.icon('check')}${attempt.correct}/${attempt.total} câu đúng${pct != null ? ` (${pct}%)` : ''}</span>` : ''}
            <span>${TA.icon('clock')}${minutes} phút${b.readingSecondsPerQuestion != null ? ` · Reading trung bình ${b.readingSecondsPerQuestion} giây mỗi câu đã trả lời` : ''}</span>
            ${predicted ? html`<span>${TA.icon('target')}${predicted}</span>` : ''}
            ${blank ? html`<span>${TA.icon('info')}${blank} câu bỏ trống (tính là sai)</span>` : ''}
          </div>
          <div class="row-wrap" style="margin-top:22px">
            <a class="btn btn--primary" href="#/exam/${ex.id}?view=review&at=${at}">${TA.icon('eye')}Xem lại từng câu</a>
            <a class="btn" href="#/mistakes?ex=${ex.id}">${TA.icon('flag')}Lỗi của đề này</a>
            <a class="btn" href="#/exam/${ex.id}">${TA.icon('repeat')}Thi lại</a>
            <a class="btn btn--ghost" href="#/de-sach">Về Đề & sách</a>
          </div>
        </div>
      </section>
      ${est ? html`<div style="margin:16px 0">${V.callout(html`<strong>Điểm quy đổi chỉ là ước tính.</strong> ETS không công bố bảng quy đổi của từng đề; điểm trên tính theo <a href="${U.safeUrl(est.source)}" target="_blank" rel="noopener">${est.label}</a>${est.proportional ? '; đề ngắn hơn 100 câu mỗi phần nên được quy theo tỉ lệ, càng kém chính xác' : ''}. Tắt trong Cài đặt → Thi thử.`, { icon: 'info', tone: 'quiet' })}</div>` : ''}
      <div class="grid-12" style="margin-top:16px">
        <section class="span-7 card">
          <div class="card__head"><h2 class="card__title">Đúng theo Part</h2><span class="card__hint">lần thi này</span></div>
          ${V.partBars(rows)}
          <div class="table-wrap" style="margin-top:14px"><table class="table">
            <thead><tr><th>Part</th><th class="r">Đúng</th><th class="r">Đã chấm</th><th class="r">Bỏ trống</th></tr></thead>
            <tbody>${used.map((p) => { const r = b.parts[String(p.id)]; return html`<tr><td>Part ${p.id} · ${p.name}</td><td class="r num">${r.correct}</td><td class="r num">${r.total}</td><td class="r num">${r.blank}</td></tr>`; })}</tbody>
          </table></div>
        </section>
        <section class="span-5 card stack">
          <div class="card__head"><h2 class="card__title">Ghi lỗi sai theo Part</h2></div>
          ${wrongParts.length ? html`<p class="small">Câu sai và câu bỏ trống đã vào Sổ lỗi sai, chia theo Part:</p>
          <ul class="exam-mistakes">${wrongParts.map((p) => {
            const r = b.parts[String(p.id)];
            return html`<li><a href="#/mistakes?scope=${p.id}&ex=${ex.id}">Part ${p.id} · ${p.name}: ${r.total - r.correct} lỗi</a></li>`;
          })}</ul>` : html`<p class="small muted">Không có câu sai nào trong lần thi này.</p>`}
          ${b.markedWrong.length ? html`<div><h3 class="section-title" style="font-size:var(--fs-md)">Câu đánh dấu mà sai</h3>
            <p class="small">${b.markedWrong.map((i) => its[i].no).join(', ')} · <a href="#/exam/${ex.id}?view=review&at=${at}&filter=marked">xem lại</a></p></div>` : ''}
        </section>
        ${timingCard(ex, st.timing, at)}
        ${sameExamCard(ex, st.compare, !!est)}
        ${est ? timelineCard(st.compare) : ''}
        ${TA.harvestTray ? html`<div class="span-12 hv-slot">${TA.harvestTray.render({ key: `exam|${ex.id}|${at}`, locked: !!ex.examRun })}</div>` : ''}
      </div>
    </div>`;
  }

  /** Hộp dán lời thoại/chữ đề ở cuối Xem lại (chỉ máy chủ, đề nội dung lớp còn thiếu); không ghi đè hay đụng đáp án. */
  const FILL_MAX = 1900000; // máy chủ nhận tối đa 2 MB cả thân yêu cầu
  function fillBox(ex) {
    if (!(TA.remote && TA.remote.enabled) || !X.contentRef(ex)) return '';
    const g = X.fillGaps(ex);
    if (!g.transcript.length && !g.text.length) return '';
    const miss = [g.transcript.length ? `thiếu lời thoại cho ${g.transcript.length} câu nghe` : '', g.text.length ? `thiếu chữ cho ${g.text.length} câu` : ''].filter(Boolean).join(', ');
    return html`<section class="card card--roomy exam-fill" aria-labelledby="exam-fill-h">
      <h2 class="h3" id="exam-fill-h">Dán lời thoại hoặc chữ của đề</h2>
      <p class="small muted">Đề này ${miss}. Dán chữ từ sách hoặc tệp của bạn: mỗi câu bắt đầu bằng số câu, lời thoại ghi nguyên văn. Nhịp điền vào đúng câu, giữ nguyên chỗ đã có chữ và không đổi đáp án.</p>
      <form class="stack" data-fill-form novalidate>
        <label class="field"><span class="field__label">Chữ cần dán</span>
          <textarea class="input" rows="8" data-fill-text spellcheck="false" placeholder="7. Where is the meeting?&#10;(A) In the lobby.&#10;(B) At nine.&#10;(C) Yes, I did."></textarea></label>
        <div class="row-wrap">
          <button type="button" class="btn" data-fill-preview>Xem trước</button>
          <button type="submit" class="btn btn--primary">Điền vào đề</button>
        </div>
        <div data-fill-out aria-live="polite" hidden></div>
      </form>
    </section>`;
  }

  async function postFill(body) {
    let r;
    try {
      r = await fetch('/api/mock/fill', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Nhip': '1' }, body: JSON.stringify(body) });
    } catch { return { ok: false, error: 'Mất kết nối với máy chủ Nhịp (Nhịp đã tắt? Bấm biểu tượng Nhịp TOEIC để mở lại)' }; }
    let j = null;
    try { j = await r.json(); } catch { /* không phải JSON */ }
    const error = r.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || (r.ok ? '' : `Máy chủ báo lỗi (${r.status})`);
    return { ...(j || {}), ok: r.ok && !!(j && j.ok), error };
  }

  function answersView(ex, state, attempt, filter, at = X.examAttempts(ex).length - 1, partQ = '') {
    const latest = at === X.examAttempts(ex).length - 1;
    const its = X.items(ex, (attempt.exam && attempt.exam.parts) || null);
    const ans = attempt.answers || {};
    const marked = new Set(attempt.exam.marked || []);
    const plan = X.listeningPlan(ex, null); // cả đề: câu của lần luyện vài Part tìm băng theo chỉ số trong cả đề
    const whole = wholeItems(ex);
    const keep = X.reviewKeep(ans, marked);
    const f = keep[filter] ? filter : 'all';
    const parts = X.reviewParts(its);
    const part = parts.includes(String(partQ)) ? String(partQ) : '';
    const inPart = part ? its.filter((it) => String(it.part) === part) : its;
    const list = X.reviewList(its, ans, marked, { filter: f, part });
    const cells = X.reviewCells(list, ans, marked);
    const STATE_TEXT = { right: 'đúng', wrong: 'sai', blank: 'bỏ trống', nokey: 'chưa có đáp án' };
    return html`<div class="exam-answers">
      ${crumbs(ex, state, html`<a href="#/exam/${ex.id}">Phòng thi</a>${TA.icon('chevron-right')}<a href="#/exam/${ex.id}?view=result&at=${at}">Kết quả</a>${TA.icon('chevron-right')}<span>Xem lại</span>`)}
      <header class="page-head" style="margin-top:14px">
        <div class="page-head__text"><h1 class="page-title">Xem lại: ${ex.title}</h1>
          ${latest ? '' : html`<p class="small muted">Lần thi ${U.fmtDateTime(attempt.at)}${attempt.exam.mode === 'luyen' ? ' · Luyện' : ' · Thi thật'}</p>`}
          <p class="page-lede">Đọc giải thích, nghe lại đoạn băng, rồi tự giải thích lại câu sai bằng lời của bạn trong Sổ lỗi sai.</p></div>
      </header>
      ${TA.listenKeys && list.some((it) => it.section === 'listening' && X.replaySegment(ex, (whole.get(it.id) || it).idx, plan, null)) ? TA.listenKeys.bar() : ''}
      ${TA.readingAid && list.some(isAidItem) ? html`<div class="row-wrap reading-aid-bar" data-aid-bar hidden><span class="small muted" data-aid-label></span><button type="button" class="btn btn--sm btn--ghost" data-aid-slash aria-pressed="false">Ngắt cụm /</button></div>` : ''}
      <div class="toolbar"><div class="segmented" role="group" aria-label="Lọc câu">${FILTERS.map(([id, lb]) => html`<button type="button" data-filter="${id}" aria-pressed="${f === id}">${lb} (${inPart.filter(keep[id]).length})</button>`)}</div>
        ${parts.length > 1 ? html`<div class="segmented segmented--sm" role="group" aria-label="Lọc theo Part"><button type="button" data-review-part="" aria-pressed="${part === ''}">Mọi Part</button>${parts.map((p) => html`<button type="button" data-review-part="${p}" aria-pressed="${part === p}">Part ${p}</button>`)}</div>` : ''}</div>
      ${list.length ? html`<div class="xl">
        <div class="stack xl__list">${list.map((it, i) => answerCard(ex, it, ans[it.id], { marked: marked.has(it.id), plan, whole, state, review: true, prevNo: sameScriptAs(list, i), passageNo: samePassageAs(list, i) }))}</div>
        <nav class="xl__nav" aria-label="Lưới câu">
          <p class="xs muted xl__legend"><span class="xl-key is-right">Đúng</span><span class="xl-key is-wrong">Sai</span><span class="xl-key is-blank">Bỏ trống</span><span class="xl-key is-marked">${TA.icon('flag', { size: 12 })}Đánh dấu</span></p>
          <div class="xl__grid">${cells.map((c) => html`<button type="button" class="xl-cell is-${c.state}${c.marked ? ' is-marked' : ''}" data-goto-q="${c.id}" aria-label="Câu ${c.no}: ${STATE_TEXT[c.state]}${c.marked ? ', đã đánh dấu' : ''}"><span>${c.no}</span>${c.marked ? html`<i aria-hidden="true"></i>` : ''}</button>`)}</div>
        </nav>
      </div>` : V.empty({ icon: 'check', title: 'Không có câu nào trong mục này' })}
      ${fillBox(ex)}
    </div>`;
  }

  /** Đoạn văn Reading Part 6, 7 được hỗ trợ đọc khi xem lại. */
  const isAidItem = (it) => String(it.part) === '6' || String(it.part) === '7';

  /** Phím nghe một tay ở màn xem lại: A/D sang câu nghe khác, S phát lại, Q xem lời thoại đang đóng. */
  function bindReviewKeys(root, ctx, get) {
    const buttons = () => [...root.querySelectorAll('.exam-answer [data-replay]')];
    let cur = null;
    const mark = (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.exam-answer') : null;
      const b = card && card.querySelector('[data-replay]');
      if (b) cur = b;
    };
    ctx.on('click', '.exam-answer', mark);
    ctx.on('focusin', '.exam-answer', mark);
    const at = () => Math.max(0, buttons().indexOf(cur));
    const play = (i) => {
      const b = buttons()[i];
      if (!b) return;
      cur = b;
      const card = b.closest('.exam-answer');
      if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start', behavior: 'instant' });
      b.click();
    };
    const peek = TA.listenKeys.peekController(ctx);
    TA.listenKeys.bind(ctx, {
      when: () => { const ex = get(); return !!ex && !ex.examRun; },
      prev: () => play(cur ? Math.max(0, at() - 1) : 0),
      replay: () => play(at()),
      next: () => play(cur ? Math.min(buttons().length - 1, at() + 1) : 0),
      peek: () => {
        const b = buttons()[at()];
        const card = b && b.closest('.exam-answer');
        const script = card && card.querySelector('details.exam-script');
        if (!script || (script.open && !peek.isShowing(script))) return;
        peek.show(script, () => { script.open = true; }, () => { script.open = false; });
      },
    });
  }

  /** Gắn TA.readingAid vào đoạn văn Part 6, 7 khi xem lại (sau khi nạp lõi từ điển). */
  function mountReadingAid(root, ctx, ex) {
    const boxes = () => [...root.querySelectorAll('[data-aid]:not([data-no-aid])')];
    if (!boxes().length || !TA.dict) return;
    let alive = true;
    ctx.cleanup(() => { alive = false; });
    const slashOn = (state) => !!(state.settings && state.settings.vocabUpgrade && state.settings.vocabUpgrade.slashReading);
    const paint = () => {
      const state = TA.store.get();
      if (TA.router && TA.router.isExamLocked && TA.router.isExamLocked()) return;
      const slash = slashOn(state);
      const list = boxes();
      list.forEach((el) => TA.readingAid.decorate(el, state, { slash }));
      const bar = root.querySelector('[data-aid-bar]');
      if (!bar) return;
      const sum = TA.readingAid.analyze(list.map((el) => el.textContent).join('\n'), state);
      if (!sum.enabled) return;
      bar.hidden = false;
      const label = bar.querySelector('[data-aid-label]');
      label.textContent = sum.label;
      label.title = sum.note;
      bar.querySelector('[data-aid-slash]').setAttribute('aria-pressed', String(slash));
    };
    TA.dict.ensureCore().then(() => { if (alive) paint(); }).catch(() => { /* chưa có lõi: để nguyên đoạn văn */ });
    ctx.on('click', '[data-aid-slash]', () => {
      const on = !slashOn(TA.store.get());
      TA.store.update((s) => { s.settings.vocabUpgrade = { ...(s.settings.vocabUpgrade || {}), slashReading: on }; }, { quiet: true });
      paint();
    });
    ctx.on('click', '[data-ra-word]', (e) => {
      const p = TA.readingAid.pickedFrom(e.target);
      if (p && TA.lookup) TA.lookup.open({ ...p, sessionId: ex.sessionId });
    });
  }

  // ---------- Trang ----------
  TA.registry.page({
    id: 'exam', path: '/exam/:id',
    title: (ctx) => { const ex = TA.exercises.get(ctx.state, ctx.params.id); return ex ? `${ex.title} · Phòng thi` : 'Phòng thi'; },
    // Chế độ tập trung khi đang ở trong phòng thi
    focus: (ctx) => { const ex = TA.exercises.get(ctx.state, ctx.params.id); return !!(ex && ex.examRun && ui.exId === ex.id && ui.attached); },
    render(ctx) {
      const ex = TA.exercises.get(ctx.state, ctx.params.id);
      if (!ex || !X.applicable(ex)) {
        return html`<h1 class="sr-only">Phòng thi</h1>${V.empty({ icon: 'clipboard', title: 'Bài này không làm được trong phòng thi', text: 'Phòng thi dùng cho đề thi thử và bài Listening, Reading có câu hỏi trong ứng dụng.', actions: html`<a class="btn btn--primary" href="#/de-sach">Về Đề & sách</a>` })}`;
      }
      const now = Date.now();
      if (ex.examRun && ui.exId === ex.id && ui.attached) return runView(ex, ctx.state, ex.examRun, now);
      const pick = pickAttempt(ex, ctx.query.at);
      if (!ex.examRun && pick.attempt && ctx.query.view === 'result') return resultView(ex, ctx.state, pick.attempt, pick.at);
      if (!ex.examRun && pick.attempt && ctx.query.view === 'review') return answersView(ex, ctx.state, pick.attempt, ctx.query.filter || 'all', pick.at, ctx.query.part || '');
      return intro(ex, ctx.state, now, ctx.query);
    },
    mount(root, ctx) {
      const exId = ctx.params.id;
      const get = () => TA.exercises.get(TA.store.get(), exId);
      // Số liệu cho hộp hỏi: đã trả lời bao nhiêu câu, còn trống bao nhiêu
      const doneCount = () => Object.keys(((get() || {}).examRun || {}).answers || {}).length;
      const leftText = () => {
        const ex = get() || {}, run = ex.examRun;
        const left = run ? X.items(ex, run.parts || null).length - doneCount() : 0;
        return left > 0 ? `Còn ${left} câu chưa trả lời, sẽ được tính là sai.` : 'Bạn đã trả lời hết các câu.';
      };
      const ex0 = get();
      if (!ex0 || !X.applicable(ex0)) return;
      if (ui.exId !== exId) { savePosition(ui.exId); player.destroy(); ui = fresh(exId); }

      // Ghi vị trí cuộn của đoạn văn, đề in trước khi vẽ lại; khôi phục bên dưới (như quiz.js)
      const keepScroll = () => {
        const keep = {};
        root.querySelectorAll('[data-keep]').forEach((el) => { keep[el.dataset.keep] = el.scrollTop; });
        ui.keep = keep;
      };
      const rerender = () => { keepScroll(); ctx.rerender(); };
      const save = (next) => TA.store.update((s) => { const e = TA.exercises.get(s, exId); if (e) e.examRun = next; }, { quiet: true });
      const saveAudio = () => {
        const ex = get();
        if (ex && ex.examRun && ex.examRun.section === 'listening' && player.active(exId)) save(X.setAudioAt(ex.examRun, player.position()));
      };

      function doFinish({ auto = false, away = false } = {}) {
        const ex = get();
        if (!ex || !ex.examRun) return;
        saveAudio();
        player.destroy();
        let res = null;
        TA.store.update((s) => { const e = TA.exercises.get(s, exId); if (e && e.examRun) res = X.finish(s, e, Date.now(), { auto }); }, { quiet: true });
        ui.attached = false;
        ui.lastKey = '';
        if (!res) return;
        ctx.navigate(`/exam/${exId}?view=result`, { replace: true });
        const est = res.estimate;
        announce(est ? `Đã nộp bài. Điểm ước tính ${est.total}: Listening ${est.listening}, Reading ${est.reading}`
          : res.attempt.total ? `Đã nộp bài: ${res.attempt.correct}/${res.attempt.total} câu đúng` : 'Đã nộp bài');
        if (auto) TA.ui.toast(away ? 'Hết giờ trong lúc bạn rời trang hoặc máy ngủ: bài đã được nộp tự động' : 'Hết giờ: bài đã được nộp tự động', { type: 'info', timeout: 8000 });
      }

      // ----- Kết quả, xem lại -----
      let activeReviewSlot = null;
      let reviewLoopDestroy = null;
      const closeReviewReplay = () => {
        if (reviewLoopDestroy) { try { reviewLoopDestroy(); } catch { /* bỏ qua */ } reviewLoopDestroy = null; }
        if (activeReviewSlot) {
          const prevAudio = activeReviewSlot.querySelector('audio');
          if (prevAudio) { try { prevAudio.pause(); prevAudio.removeAttribute('src'); prevAudio.load(); } catch { /* bỏ qua */ } }
          activeReviewSlot.hidden = true;
          activeReviewSlot.innerHTML = '';
          activeReviewSlot = null;
        }
      };
      ctx.cleanup(closeReviewReplay);
      ctx.on('click', '[data-filter]', (e, b) => ctx.setQuery({ filter: b.dataset.filter === 'all' ? '' : b.dataset.filter }));
      // Sửa giải thích tại chỗ: lưu lặng lẽ và chỉ vẽ lại khối của câu đó.
      const qOf = (id) => (get().questions || []).find((x) => x.id === id);
      const noOf = (id) => { const it = X.items(get(), null).find((x) => x.id === id); return it ? it.no : ''; };
      const slotOf = (el) => el.closest('[data-explain]');
      const paintExplain = (slot, form) => {
        const q = qOf(slot.dataset.explain);
        slot.innerHTML = String(form ? explainForm(get(), q, noOf(q.id)) : explainBlock(get(), q, true));
      };
      const dirtyExplain = () => [...root.querySelectorAll('[data-explain-form]')].some((f) => {
        const t = f.querySelector('[data-explain-text]');
        const q = qOf(f.dataset.explainForm);
        return t && q && t.value.trim() !== X.explainOf(get(), q).text.trim();
      });
      if (root.querySelector('.exam-answers')) {
        const dirtyFill = () => [...root.querySelectorAll('[data-fill-text]')].some((t) => String(t.value || '').trim());
        // Tải lại, đóng tab khi còn giải thích hay chữ dán chưa lưu: trình duyệt hỏi (ctx.guard chỉ chặn đi trang trong ứng dụng)
        if (typeof window.addEventListener === 'function') {
          const onUnload = (e) => { if (dirtyExplain() || (TA.examTranscribe && TA.examTranscribe.dirty(root)) || dirtyFill()) { e.preventDefault(); e.returnValue = ''; } };
          window.addEventListener('beforeunload', onUnload);
          ctx.cleanup(() => window.removeEventListener('beforeunload', onUnload));
        }
        ctx.guard(() => (dirtyExplain() ? { title: 'Chưa lưu giải thích', message: 'Bạn đang sửa một giải thích chưa lưu. Rời trang mà không lưu?', confirmLabel: 'Rời trang' }
          : TA.examTranscribe && TA.examTranscribe.dirty(root) ? TA.examTranscribe.guardMessage
          : dirtyFill() ? { title: 'Chữ dán chưa điền', message: 'Bạn đã dán chữ nhưng chưa bấm Điền vào đề. Rời trang mà không điền?', confirmLabel: 'Rời trang' } : false), { keepDom: true });
      }
      ctx.on('click', '[data-explain-edit]', (e, b) => {
        const slot = slotOf(b);
        if (!slot) return;
        paintExplain(slot, true);
        const t = slot.querySelector('[data-explain-text]');
        if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
      });
      const closeExplain = (el, ok) => {
        const slot = slotOf(el);
        if (!slot) return;
        paintExplain(slot, false);
        const btn = slot.querySelector('[data-explain-edit]');
        if (btn) btn.focus();
        return ok;
      };
      ctx.on('click', '[data-explain-cancel]', (e, b) => closeExplain(b));
      ctx.on('click', '[data-explain-reset]', (e, b) => {
        const slot = slotOf(b), qid = slot.dataset.explain;
        const note = resetNote(qid), action = undoExplain(qid);
        TA.store.update((st) => { X.setExplain(TA.exercises.get(st, exId), qid, ''); }, { quiet: true });
        closeExplain(b);
        TA.ui.toast(note[0], { type: note[1], action });
      });
      /** Nút "Hoàn tác" của lời báo: trả lại đúng giải thích người học đã viết (null khi chưa có gì để trả). */
      const undoExplain = (qid) => {
        const cur = get(), old = cur && cur.explainEdits && cur.explainEdits[qid] && cur.explainEdits[qid].text;
        return old ? { label: 'Hoàn tác', run: () => {
          TA.store.update((st) => { X.setExplain(TA.exercises.get(st, exId), qid, old); }, { quiet: true });
          const slot = [...root.querySelectorAll('[data-explain]')].find((x) => x.dataset.explain === qid);
          if (slot) paintExplain(slot, false);
        } } : null;
      };
      // Lời báo sau khi bỏ bản sửa: chỉ nói "dùng lại lời gốc" khi có bản sửa để bỏ và có lời gốc để quay về
      const resetNote = (qid) => {
        const cur = get(), q = qOf(qid);
        if (!(cur && cur.explainEdits && cur.explainEdits[qid])) return ['Chưa lưu gì (giải thích trống)', 'info'];
        return [q && q.explain ? 'Đã dùng lại lời giải gốc của lớp' : 'Đã xoá giải thích của bạn', 'info'];
      };
      ctx.on('submit', '[data-explain-form]', (e, f) => {
        e.preventDefault();
        const text = f.querySelector('[data-explain-text]').value;
        const note = text.trim() ? ['Đã lưu giải thích của bạn', 'success'] : resetNote(f.dataset.explainForm);
        const action = text.trim() ? null : undoExplain(f.dataset.explainForm);
        TA.store.update((st) => { X.setExplain(TA.exercises.get(st, exId), f.dataset.explainForm, text); }, { quiet: true });
        closeExplain(f);
        TA.ui.toast(note[0], { type: note[1], action });
      });
      ctx.on('keydown', '[data-explain-text]', (e, t) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeExplain(t); }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) { e.preventDefault(); t.form.requestSubmit(); }
      });
      if (TA.examTranscribe && root.querySelector('.exam-answers')) TA.examTranscribe.bind(ctx, { root, get, exId });
      // Dán lời thoại, chữ đề: xem trước (dryRun) và điền vào đề qua /api/mock/fill.
      const runFill = async (form, dryRun) => {
        const out = form.querySelector('[data-fill-out]');
        const say = (lines) => { out.hidden = false; out.innerHTML = String(html`${lines.map((l) => html`<p class="small${String(l).startsWith('▲') ? '' : ' muted'}">${l}</p>`)}`); };
        const text = String(form.querySelector('[data-fill-text]').value || '');
        const ref = X.contentRef(get());
        if (!text.trim()) return say(['Hãy dán chữ của đề trước.']);
        if (!ref) return say(['Đề này không nằm trong nội dung lớp nên không điền được ở đây.']);
        if (text.length > FILL_MAX) return say(['Chữ dán quá dài (hơn 1,9 triệu ký tự). Chia làm nhiều lần dán.']);
        const btns = [...form.querySelectorAll('button')];
        btns.forEach((b) => { b.disabled = true; });
        try {
          const r = await postFill({ sessionId: ref.sessionId, exerciseId: ref.exerciseId, text, ...(dryRun ? { dryRun: true } : {}) });
          say(r.ok ? X.fillReport(r) : [r.error || 'Không điền được.']);
          // Đã ghi vào đề thì bỏ chữ đã dán: không còn là "chữ chưa điền" khi rời trang
          if (r.ok && !dryRun && ['filled', 'transcribed', 'scripted', 'assigned'].some((k) => (r[k] || []).length)) form.querySelector('[data-fill-text]').value = '';
        } finally { btns.forEach((b) => { b.disabled = false; }); }
      };
      ctx.on('click', '[data-fill-preview]', (e, b) => runFill(b.closest('[data-fill-form]'), true));
      ctx.on('submit', '[data-fill-form]', (e, f) => { e.preventDefault(); return runFill(f, false); });
      ctx.on('click', '[data-review-part]', (e, b) => ctx.setQuery({ part: b.dataset.reviewPart }));
      // Lưới câu của Xem lại: nhảy tới thẻ câu (id q-<id>) ngay, không cuộn mượt: đề 200 câu dài hàng chục nghìn px nên cuộn mượt mất hơn một giây
      // (thao tác lặp, chuẩn chuyển động cho phép bỏ), và người chọn giảm chuyển động cũng được như vậy. Thẻ nhận tiêu điểm để bàn phím đi tiếp từ đó
      ctx.on('click', '[data-goto-q]', (e, b) => {
        const card = [...root.querySelectorAll('.exam-answer[data-qid]')].find((el) => el.dataset.qid === b.dataset.gotoQ);
        if (!card) return;
        card.scrollIntoView({ block: 'start', behavior: 'instant' });
        card.focus({ preventScroll: true });
      });
      ctx.on('click', '[data-replay]', (e, b) => {
        const ex = get();
        const seg = ex && X.replaySegment(ex, Number(b.dataset.replay), undefined, null);
        if (!seg) return;
        const card = b.closest && b.closest('.exam-answer');
        const slot = (card && card.querySelector('[data-review-replay]')) || root.querySelector('[data-review-replay]');
        if (!slot) {
          replay(seg);
          return;
        }
        stopReplay();
        const startAt = Math.max(0, Number(seg.start) || 0);
        if (activeReviewSlot === slot) {
          const existingAudio = slot.querySelector('audio');
          if (existingAudio) {
            try { existingAudio.currentTime = startAt; } catch { /* bỏ qua */ }
            const p = existingAudio.play();
            if (p && p.catch) p.catch(() => {});
            return;
          }
        }
        closeReviewReplay();
        slot.hidden = false;
        slot.innerHTML = String(html`
          <div class="exam-review-replay__bar" style="display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-2);margin:var(--sp-2) 0 var(--sp-3);padding:var(--sp-2) var(--sp-3);border-radius:var(--r-sm);background:var(--surface-2);border:1px solid var(--line)">
            <audio controls preload="auto" src="${seg.src}" aria-label="Nghe lại đoạn băng" style="flex:1;min-width:220px;max-width:100%"></audio>
            ${TA.audioLoop ? TA.audioLoop.render({ id: 'exam-review', compact: true }) : ''}
          </div>
        `);
        activeReviewSlot = slot;
        const audioEl = slot.querySelector('audio');
        const barEl = slot.querySelector('[data-ab-loop]');
        let loopOn = false;
        let lastT = startAt;
        if (audioEl) {
          audioEl.volume = volume();
          const seekStart = () => { try { audioEl.currentTime = startAt; } catch { /* bỏ qua */ } };
          if (audioEl.readyState >= 1) seekStart();
          else audioEl.addEventListener('loadedmetadata', seekStart, { once: true });
          if (seg.end != null) {
            audioEl.addEventListener('timeupdate', () => {
              const t = audioEl.currentTime;
              if (!loopOn && lastT < seg.end && t >= seg.end) audioEl.pause();
              lastT = t;
            });
          }
          const p = audioEl.play();
          if (p && p.catch) p.catch(() => TA.ui.toast('Không phát được đoạn này', { type: 'error' }));
        }
        if (barEl && audioEl && TA.audioLoop) {
          reviewLoopDestroy = TA.audioLoop.attach(barEl, () => audioEl, {
            bounds: seg.end != null ? { start: startAt, end: seg.end } : undefined,
            onLoopChange: (st) => { loopOn = !!(st && st.active); },
          });
        }
      });
      ctx.cleanup(stopReplay);
      if (root.querySelector('.exam-answers') && TA.quickNote) TA.quickNote.bind(root, ctx);
      // Chỉ ở Xem lại (đã nộp, không thi): đang làm bài giữ nguyên phím A–D, S và trang tĩnh
      if (root.querySelector('.exam-answers') && get() && !get().examRun && !(TA.router && TA.router.isExamLocked && TA.router.isExamLocked())) {
        if (TA.listenKeys) bindReviewKeys(root, ctx, get);
        if (TA.readingAid) mountReadingAid(root, ctx, get());
      }
      if (root.querySelector('.exam-result') && TA.harvestTray) {
        const ex = get();
        const pick = ex && pickAttempt(ex, ctx.query.at);
        if (pick && pick.attempt) {
          TA.harvestTray.mount(root, ctx, {
            key: `exam|${ex.id}|${pick.at}`,
            locked: !!ex.examRun,
            build: (core, learner) => TA.harvest.fromAttempt(TA.store.get(), ex, pick.attempt, { core, learner }),
          });
        }
      }
      // Biểu đồ điểm thi thử theo thời gian (TA.viz, không thư viện): số liệu đã tính lúc vẽ màn kết quả (ghi nhớ)
      const histEl = root.querySelector('[data-chart="exam-history"]');
      if (histEl && TA.viz) {
        const ex = get();
        const last = ex && pickAttempt(ex, ctx.query.at).attempt;
        const list = last ? resultStats(ctx.state, ex, last).compare.timeline : [];
        if (list.length >= 2) {
          ctx.cleanup(TA.viz.line(histEl, {
            labels: list.map((x) => U.fmtDate(x.day, 'short')),
            tipLabel: (i) => `${list[i].title} · ${U.fmtDate(list[i].day, 'numeric')}${list[i].current ? ' · lần này' : ''}`,
            aria: 'Điểm Listening và Reading của các lần thi thử theo thời gian',
            series: [
              { name: 'L', color: 'var(--viz-1)', values: list.map((x) => x.listening) },
              { name: 'R', color: 'var(--viz-2)', values: list.map((x) => x.reading) },
            ],
            height: 200,
          }));
        }
      }

      // ----- Giới thiệu -----
      const form = root.querySelector('[data-exam-start]');
      if (form) {
        const sync = (typing = null) => paintPractice(form, get(), typing);
        const rowKey = (el) => el.closest('[data-minute-row]').dataset.minuteRow;
        // Rời ô (hoặc Enter): số ngoài khoảng về biên, ô trống hoặc chữ lạ thì trở lại số phút đang có (sync vẽ lại ô)
        const commitMinutes = (input) => {
          if (setRowMinutes(form, get(), rowKey(input), input.value)) saveMinutes(exId, formMinutes(form));
        };
        form.addEventListener('input', (e) => {
          const t = e.target;
          if (!t || !t.matches('[data-minute-input]')) return;
          // Đang gõ số phút của một Part: số nguyên trong khoảng thì cập nhật tổng ngay. Dòng tổng của cụm chờ gõ xong (change):
          // chia theo "3" rồi "35" sẽ làm mất tỉ lệ giữa các Part
          if (formTime(form, get()).rows.filter((r) => r.section === rowKey(t)).length > 1) return;
          const n = Number(t.value);
          if (t.value !== '' && Number.isInteger(n) && n >= Math.max(1, Number(t.min)) && n <= Number(t.max) && setRowMinutes(form, get(), rowKey(t), n)) sync(t);
        });
        form.addEventListener('keydown', (e) => {
          const t = e.target;
          if (e.key !== 'Enter' || e.isComposing || !t || !t.matches('[data-minute-input]')) return;
          const typed = t.value;
          commitMinutes(t);
          sync();
          // Số gõ vào bị chỉnh (ngoài khoảng, trống, số lẻ): ở lại để người học thấy số đúng, Enter lần nữa mới vào phòng thi
          if (typed === '' || Number(typed) !== Number(t.value)) { e.preventDefault(); t.select(); }
        });
        form.addEventListener('change', (e) => {
          // Đề, Cụm (chọn một) và ô Part loại trừ nhau; bỏ hết ô Part thì về "Cả đề"
          const t = e.target;
          if (t && t.matches('[data-minute-input]')) commitMinutes(t);
          else if (t && t.name === 'part') {
            const any = form.querySelector('[name="part"]:checked');
            form.querySelectorAll('[name="scope"]').forEach((r) => { r.checked = !any && r.value === 'all'; });
          } else if (t && t.name === 'scope') form.querySelectorAll('[name="part"]').forEach((c) => { c.checked = false; });
          sync();
        });
        form.addEventListener('click', (e) => {
          if (e.target.closest('[data-minute-reset]')) {
            const own = formMinutes(form);
            for (const r of formTime(form, get()).rows) delete own[r.key];
            form.minutes.value = JSON.stringify(own);
          } else {
            const step = e.target.closest('[data-minute-step]');
            if (!step || step.disabled) return;
            const key = rowKey(step);
            const now = U.sum(formTime(form, get()).rows.filter((r) => r.key === key || r.section === key), (r) => r.minutes);
            setRowMinutes(form, get(), key, now + Number(step.dataset.minuteStep));
          }
          saveMinutes(exId, formMinutes(form));
          sync();
        });
        sync();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (!TA.ui.validate(form)) return;
          const v = TA.ui.formValues(form);
          const score = form.predicted.dataset.score === '1';
          const luyen = v.mode === 'luyen';
          // Luyện "Có giải thích ngay": làm từng câu ở trang Làm bài (đáp án, giải thích sau mỗi câu)
          if (luyen && v.explain) { ctx.navigate(`/quiz/${exId}`); return; }
          const picked = [...form.querySelectorAll('[name="part"]:checked')].map((c) => c.value);
          const run = X.begin(get(), {
            mode: v.mode, now: Date.now(), untimed: luyen && !!v.untimed,
            parts: luyen ? X.scopeParts(v.scope, picked) : null, minutes: luyen ? formMinutes(form) : null,
            ...(score ? { predictedScore: v.predicted } : { predicted: v.predicted }),
          });
          if (!run) return;
          save(run);
          Object.assign(ui, fresh(exId), { attached: true });
          ctx.navigate(`/exam/${exId}`, { replace: true });
          window.scrollTo(0, 0); // cùng trang nên router giữ vị trí cuộn của màn thiết lập: về đầu để thấy câu đầu tiên
        });
      }
      ctx.on('click', '[data-action="resume"]', () => {
        // Luyện: băng còn đứng ở vùng của màn trước màn đang lưu (thao tác tay chưa kịp lưu vị trí nghe) thì băng tới chỗ của màn
        // (TA.exam.resume, navAudio) trước khi phát tiếp; Thi thật phát tiếp đúng chỗ đã lưu như cũ
        const ex = get();
        const r = ex && ex.examRun && ex.examRun.mode === 'luyen' ? X.resume(ex, Date.now()) : null;
        if (r && r.run.section === 'listening' && r.audioAt) save(X.setAudioAt(r.run, r.audioAt));
        Object.assign(ui, { attached: true, lastKey: '', needsTap: false, paused: false, audioError: '', hold: r ? r.hold : null });
        ctx.navigate(`/exam/${exId}`, { replace: true });
        window.scrollTo(0, 0);
      });
      ctx.on('click', '[data-action="submit-now"]', async () => {
        const ok = await TA.ui.confirm({ title: 'Nộp bài ngay?', message: leftText(), confirmLabel: 'Nộp bài' });
        if (ok) doFinish();
      });
      ctx.on('click', '[data-action="abandon"]', async () => {
        const ok = await TA.ui.confirm({ title: 'Bỏ lần thi này?', message: `${doneCount()} câu đã trả lời trong lần thi này sẽ bị bỏ, không lưu kết quả.`, confirmLabel: 'Bỏ lần thi này', cancelLabel: 'Tiếp tục làm bài', danger: true });
        if (!ok) return;
        player.destroy();
        TA.store.update((s) => { const e = TA.exercises.get(s, exId); if (e) delete e.examRun; });
        TA.ui.toast('Đã bỏ lần thi');
      });
      ctx.on('click', '[data-action="regrade"]', () => {
        let main = null;
        TA.store.update((s) => {
          main = TA.exercises.regrade(s, exId);
          const e = TA.exercises.get(s, exId);
          if (main && e) X.rescore(s, e);
        }, { quiet: true });
        ctx.rerender();
        if (main) TA.ui.toast(main.total ? `Đã chấm lại: ${main.correct}/${main.total} câu đúng` : 'Chưa có câu nào để chấm', { type: main.total ? 'ok' : 'info' });
      });

      const run0 = ex0.examRun;
      if (run0 && !ui.attached) {
        // Hết giờ khi vắng mặt (Thi thật): nộp ngay (sau lần vẽ này)
        const r = X.resume(ex0, Date.now());
        if (r && r.autoSubmit) {
          const autoTimer = setTimeout(() => { if (get() && get().examRun) doFinish({ auto: true, away: true }); }, 0);
          ctx.cleanup(() => clearTimeout(autoTimer));
        }
        return;
      }
      if (!run0) { if (player.active(exId)) player.destroy(); return; }

      // ----- Đang thi -----
      const run = run0;
      const its = X.items(ex0);
      const sheet = X.isAnswerSheet(ex0, its);
      const plan = run.section === 'listening' ? X.listeningPlan(ex0) : null;
      if (ui.runKey !== run.startedAt) { ui.runKey = run.startedAt; ui.warned = {}; ui.savedAt = -1; }

      /** Sửa DOM tại chỗ sau khi trả lời, đánh dấu ("chắc chắn"): không vẽ lại nên băng, cuộn, tiêu điểm giữ nguyên. */
      const patchRun = (r) => {
        const ans = r.answers || {};
        root.querySelectorAll('[data-answer]').forEach((b) => {
          const a = ans[b.dataset.answer];
          b.setAttribute('aria-checked', String(!!a && a.chosen === Number(b.dataset.opt)));
          b.setAttribute('tabindex', rove(a ? a.chosen : null, Number(b.dataset.opt)));
        });
        root.querySelectorAll('[data-cell]').forEach((c) => c.classList.toggle('is-answered', !!ans[c.dataset.cell]));
        const rows = its.filter((x) => x.section === r.section);
        root.querySelectorAll('[data-answered-count]').forEach((el) => { el.textContent = String(rows.filter((x) => ans[x.id]).length); });
        root.querySelectorAll('[data-answered-total]').forEach((el) => { el.textContent = String(its.filter((x) => ans[x.id]).length); });
        const marked = new Set(r.marked || []);
        root.querySelectorAll('[data-mark-flag]').forEach((el) => { el.hidden = !marked.has(el.dataset.markFlag); });
        const cur = its[r.idx];
        const mk = root.querySelector('[data-cmd="mark"]');
        if (mk && cur) {
          mk.setAttribute('aria-checked', String(marked.has(cur.id)));
          const box = mk.querySelector('[data-mark-box]');
          if (box) box.innerHTML = marked.has(cur.id) ? String(TA.icon('check')) : '';
        }
        root.querySelectorAll('[data-confident]').forEach((cb) => { cb.checked = (r.confident || []).includes(cb.dataset.confident); });
        // Luyện: gạch loại (ô đáp án, nút Loại) và lời thoại mở sau khi chọn đáp án
        const struck = r.struck || {};
        root.querySelectorAll('[data-answer]').forEach((b) => {
          const on = (struck[b.dataset.answer] || []).includes(Number(b.dataset.opt));
          if (on) b.setAttribute('data-struck', ''); else b.removeAttribute('data-struck');
          const note = b.querySelector && b.querySelector('[data-struck-note]');
          if (note) note.textContent = on ? ' (đã loại)' : '';
        });
        root.querySelectorAll('[data-strike]').forEach((b) => {
          const o = Number(b.dataset.opt);
          const a = ans[b.dataset.strike];
          b.setAttribute('aria-pressed', String((struck[b.dataset.strike] || []).includes(o)));
          b.disabled = !!a && a.chosen === o;
        });
        root.querySelectorAll('[data-script-slot]').forEach((slot) => {
          const it = its.find((x) => x.id === slot.dataset.scriptSlot);
          const waiting = slot.dataset.scriptWait !== undefined;
          if (!it || !ans[it.id] || !X.screenAnswered(r, its, it) || (String(slot.innerHTML || '').trim() && !waiting)) return;
          slot.innerHTML = String(liveScript(it.q, it.no));
          slot.hidden = false;
          if (waiting) delete slot.dataset.scriptWait;
        });
      };
      /** Phiếu trả lời: chuyển câu hiện tại (con trỏ) tại chỗ. */
      function patchCurrent(r) {
        const cur = its[r.idx];
        if (!cur) return;
        root.querySelectorAll('.exam-row.is-current').forEach((el) => el.classList.remove('is-current'));
        const row = [...root.querySelectorAll('[data-row]')].find((el) => el.dataset.row === cur.id);
        if (row) { row.classList.add('is-current'); row.scrollIntoView({ block: 'nearest' }); }
        const tools = root.querySelector('[data-sheet-tools]');
        if (tools) tools.innerHTML = String(sheetTools(r, cur));
        const h = root.querySelector('[data-exam-current]');
        const draggingVolume = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('.exam-volume'));
        if (h) {
          h.textContent = `Câu ${cur.no} · Part ${cur.part || '–'}`;
          if (!draggingVolume) h.focus({ preventScroll: true });
        }
        // Thanh trên và thanh dưới đi theo câu hiện tại (tô đáp án tự sang câu sau, bấm số câu, băng chuyển câu): Part, "Question k of n",
        // Finish test, và Back, Next, Review (Back chỉ có khi lùi được) vá tại chỗ, GIỮ NGUYÊN DOM thanh âm lượng (.exam-volume) đang kéo
        const bar = root.querySelector('.exam-bar');
        if (bar) {
          const nextHtml = String(barView(get(), r, its, plan, sheet, Date.now()));
          if (typeof bar.querySelector === 'function' && typeof document.createElement === 'function' && bar.querySelector('.exam-volume, [data-exam-volume]')) {
            const tpl = document.createElement('div');
            tpl.innerHTML = nextHtml;
            const nextBar = tpl.firstElementChild;
            if (nextBar) {
              for (const cls of ['.exam-bar__lead', '.exam-bar__where']) {
                const c = bar.querySelector(cls);
                const n = nextBar.querySelector(cls);
                if (c && n) c.innerHTML = n.innerHTML;
              }
              const curTools = bar.querySelector('.exam-bar__tools');
              const nextTools = nextBar.querySelector('.exam-bar__tools');
              if (curTools && nextTools) {
                const curAudio = curTools.querySelector('.exam-bar__audio');
                const nextAudio = nextTools.querySelector('.exam-bar__audio');
                if (curAudio && nextAudio) {
                  while (curAudio.previousSibling) curAudio.previousSibling.remove();
                  while (curAudio.nextSibling) curAudio.nextSibling.remove();
                  let before = true;
                  for (const node of [...nextTools.childNodes]) {
                    if (node === nextAudio) { before = false; continue; }
                    if (before) curTools.insertBefore(node, curAudio);
                    else curTools.appendChild(node);
                  }
                } else {
                  curTools.innerHTML = nextTools.innerHTML;
                }
              }
            }
          } else {
            bar.outerHTML = nextHtml;
          }
        }
        const foot = root.querySelector('.exam-foot');
        if (foot) foot.outerHTML = String(footView(get(), r, its, plan));
        patchRun(r);
        ui.lastKey = `${r.phase}|${r.section}|${cur.screen}|${r.part}`;
      }
      /**
       * Tô câu băng đang đọc tại chỗ (thuộc tính data-playing; chỉ để nhìn, không đổi câu đang làm nên luật Thi thật giữ
       * nguyên); dòng trạng thái ghi số câu; scroll: phiếu trả lời cuộn tới câu đó (khi mốc đổi).
       */
      const showPlaying = (at, { scroll = false } = {}) => {
        const ex = get();
        const r = ex && ex.examRun;
        if (!r || !plan) return;
        // Như lúc vẽ (playingSet): chỉ khi đang nghe; băng hết, lỗi tệp, màn đáp án Part, hộp xác nhận: không tô
        const live = !r.listeningDone && !ui.audioError && ['listening', 'directions'].includes(r.phase);
        const idxs = live ? X.playingIdxs(ex, plan, at, its).filter((i) => its[i]) : [];
        const key = idxs.join(',');
        if (key === ui.playing) return;
        ui.playing = key;
        const a = its[idxs[0]], z = its[idxs[idxs.length - 1]];
        ui.playingLabel = a ? (a === z ? String(a.no) : `${a.no}–${z.no}`) : '';
        const ids = new Set(idxs.map((i) => its[i].id));
        let first = null;
        root.querySelectorAll('[data-qgroup]').forEach((el) => {
          const on = ids.has(el.dataset.qgroup);
          el.toggleAttribute('data-playing', on);
          if (on && !first) first = el;
        });
        const status = root.querySelector('[data-exam-status-text]');
        if (status) status.textContent = statusText();
        if (scroll && sheet && first) first.scrollIntoView({ block: 'nearest' });
      };
      /** Luyện: đồng bộ vị trí băng theo thao tác chuyển màn thủ công (TA.exam.navAudio) và giữ vùng ui.hold. */
      const withAudio = (prev, next, opts) => {
        if (!plan || ui.audioError || !player.active(exId)) return next;
        const nav = X.navAudio(prev, next, get(), plan, player.position(), opts);
        if (!nav) return next;
        ui.hold = nav.hold;
        if (nav.at) player.place(nav.at);
        const at = nav.at || player.position();
        ui.savedAt = at.t;
        return X.setAudioAt(nav.run, at);
      };
      const after = (prev, next, cmd) => {
        if (['answer', 'confident', 'mark', 'strike'].includes(cmd.type)) {
          patchRun(next);
          if (prev.idx === next.idx && prev.phase === next.phase) return;
        }
        // Phiếu trả lời, cùng màn của cùng phần: chuyển con trỏ tại chỗ (không vẽ lại nên băng, cuộn, tiêu điểm giữ nguyên)
        if (sheet && prev.phase === next.phase && prev.section === next.section && ['listening', 'reading', 'directions'].includes(next.phase)) {
          patchCurrent(next);
          return;
        }
        rerender();
      };
      const NAV = ['next', 'prev', 'jump'];
      const dispatch = (cmd) => {
        const ex = get();
        const r = ex && ex.examRun;
        if (!r || !cmd) return;
        if (cmd.type === 'finish') { doFinish(); return; }
        let next = X.apply(r, ex, cmd, Date.now());
        if (next === r) return;
        const moved = NAV.includes(cmd.type) ? withAudio(r, next) : next;
        const seeked = moved !== next;
        next = moved;
        save(next);
        const said = saidOf(ex, next, cmd);
        if (said) announce(said);
        // Câu băng đang đọc theo chỗ mới ngay (băng đang dừng thì không có timeupdate); vẽ lại trang thì mount tự tô lại
        if (seeked) showPlaying(player.position(), { scroll: true });
        after(r, next, cmd);
      };

      ctx.on('click', '[data-cmd]', (e, b) => dispatch({ type: b.dataset.cmd }));
      ctx.on('click', '[data-answer]', (e, b) => dispatch({ type: 'answer', qid: b.dataset.answer, chosen: Number(b.dataset.opt) }));
      ctx.on('click', '[data-goto]', (e, b) => dispatch({ type: 'jump', idx: Number(b.dataset.goto) }));
      ctx.on('click', '[data-jump]', (e, b) => dispatch({ type: 'jump', idx: Number(b.dataset.jump) }));
      ctx.on('change', '[data-confident]', (e, el) => dispatch({ type: 'confident', qid: el.dataset.confident }));
      ctx.on('click', '[data-strike]', (e, b) => dispatch({ type: 'strike', qid: b.dataset.strike, opt: Number(b.dataset.opt) }));
      ctx.on('click', '[data-action="finish"]', () => doFinish());
      ctx.on('click', '[data-action="exit"]', () => {
        saveAudio();
        player.destroy();
        Object.assign(ui, { attached: false, lastKey: '' });
        ctx.rerender();
      });
      ctx.on('click', '[data-action="toggle-time"]', () => { ui.hideTime = !ui.hideTime; rerender(); });
      ctx.on('click', '[data-action="sheet-toggle"]', (e, b) => {
        ui.sheetOpen = !ui.sheetOpen;
        b.setAttribute('aria-expanded', String(ui.sheetOpen));
        const g = b.closest('.exam-sheet__grid');
        if (g) g.dataset.open = String(ui.sheetOpen);
      });
      ctx.on('input', '[data-exam-volume]', (e, el) => setVolume(Number(el.value)));
      ctx.on('click', '[data-action="pdf-go"]', () => {
        const inp = root.querySelector('[data-pdf-page]');
        const frame = root.querySelector('[data-pdf]');
        const paper = X.paperOf(get());
        const n = Math.max(1, Math.floor(Number(inp && inp.value) || 1));
        if (!frame || !paper) return;
        ui.page = n;
        // Thay iframe mới: đổi riêng phần #page của cùng tệp không làm trình xem PDF chuyển trang
        const fresh2 = frame.cloneNode(false);
        fresh2.src = `${paper.src}#page=${n}`;
        frame.replaceWith(fresh2);
      });
      ctx.on('click', '[data-action="tap-play"]', () => {
        ui.needsTap = false;
        if (player.active(exId)) player.resume();
        rerender();
      });
      ctx.on('click', '[data-action="audio-toggle"]', () => {
        ui.paused = !ui.paused;
        if (ui.paused) { player.pause(); saveAudio(); } else player.resume();
        rerender();
      });
      // Tua (Luyện): giới hạn trong tệp (TA.exam.seekTarget); tốc độ áp ngay lên trình phát, nhớ trong phiên làm bài này
      ctx.on('click', '[data-action="audio-back"]', () => { const p = player.position(); player.seek(X.seekTarget(p.t, -5, player.duration())); });
      ctx.on('click', '[data-action="audio-fwd"]', () => { const p = player.position(); player.seek(X.seekTarget(p.t, 5, player.duration())); });
      ctx.on('click', '[data-audio-rate]', (e, b) => {
        ui.rate = Number(b.dataset.audioRate) || 1;
        player.setRate(ui.rate);
        root.querySelectorAll('[data-audio-rate]').forEach((x) => x.setAttribute('aria-pressed', String(Number(x.dataset.audioRate) === ui.rate)));
      });
      ctx.on('click', '[data-action="audio-replay"]', () => {
        // Nghe lại màn này: băng về chỗ của màn đang hiện (như vào màn bằng thao tác tay), đang dừng thì phát tiếp
        const r = get().examRun;
        if (!r) return;
        const next = withAudio(r, r, { replay: true });
        if (next !== r) save(next);
        const changed = next.phase !== r.phase || next.idx !== r.idx || next.part !== r.part;
        if (ui.paused) { ui.paused = false; player.resume(); rerender(); return; }
        if (changed) after(r, next, { type: 'follow' });
        else showPlaying(player.position(), { scroll: true });
      });

      // Bàn phím (TA.exam.keyCommand): cùng đường với các nút
      const onKey = (e) => {
        const ex = get();
        const r = ex && ex.examRun;
        if (!r || !ui.attached || ui.exId !== exId) return;
        if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
        if (document.querySelector('.panel, .palette, dialog[open]')) return;
        const t = e.target;
        if (e.key === 'Tab') ui.byMouse = false;
        if (r.phase === 'confirm' && e.key === 'Tab') {
          // Giữ tiêu điểm trong hộp xác nhận
          const btns = [...root.querySelectorAll('[data-exam-dialog] button')];
          const i = btns.indexOf(document.activeElement);
          e.preventDefault();
          btns[(i + (e.shiftKey ? btns.length - 1 : 1)) % btns.length].focus();
          return;
        }
        // Ô gõ chữ không nhận phím tắt. Ô tích ("Mình chắc chắn") và thanh âm lượng vẫn nhận A–D, N, S…: ô tích chỉ giữ
        // Space, thanh âm lượng giữ phím mũi tên, Home/End, PageUp/PageDown để chỉnh âm lượng
        const field = t && t.closest ? t.closest('input, textarea, select') : null;
        if (field && e.key !== 'Escape') {
          const type = field.tagName === 'INPUT' ? String(field.type || '').toLowerCase() : '';
          const toggle = type === 'checkbox' || type === 'radio';
          const range = type === 'range' && !/^(Arrow|Home$|End$|Page)/.test(e.key);
          if (!toggle && !range) return;
        }
        if (e.repeat && e.key === 'Enter') return; // giữ Enter: không để phím lặp rơi vào nút Nộp bài vừa nhận tiêu điểm
        if ((e.key === 'Enter' || e.key === ' ') && t && t.closest && t.closest('a, button, summary, label')) return;
        const group = t && t.closest ? t.closest('[data-qgroup]') : null;
        // Tới đáp án bằng bàn phím thì mũi tên đi giữa A–D (Enter, Space để chọn). Vừa bấm chuột vào đáp án thì ← → vẫn là
        // câu trước, câu sau: không bao giờ đổi đáp án vì một phím mũi tên
        if (/^Arrow/.test(e.key) && !ui.byMouse && t && t.matches && t.matches('[data-answer]:focus-visible')) {
          const opts = [...t.closest('[role="radiogroup"]').querySelectorAll('[data-answer]:not([disabled])')];
          const to = opts[(opts.indexOf(t) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : opts.length - 1)) % opts.length];
          e.preventDefault();
          opts.forEach((b) => b.setAttribute('tabindex', b === to ? '0' : '-1'));
          to.focus();
          return;
        }
        // Luyện: X khi tiêu điểm ở một ô đáp án gạch loại ô đó
        const opt = t && t.closest ? t.closest('[data-answer]') : null;
        if (opt && r.mode === 'luyen' && (e.key === 'x' || e.key === 'X')) {
          e.preventDefault();
          dispatch({ type: 'strike', qid: opt.dataset.answer, opt: Number(opt.dataset.opt) });
          return;
        }
        const cmd = X.keyCommand(r, ex, e.key, { target: group ? group.dataset.qgroup : null, plan: ui.audioError ? NO_AUDIO : plan });
        if (!cmd) return;
        e.preventDefault();
        dispatch(cmd);
      };
      document.addEventListener('keydown', onKey);
      const onPointer = () => { ui.byMouse = true; };   // trình duyệt coi phím đầu tiên sau cú bấm chuột là đang dùng bàn phím
      document.addEventListener('pointerdown', onPointer, true);
      ctx.cleanup(() => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer, true); });

      // Đồng hồ Reading, và đồng hồ Luyện phần nghe (Part 1–4, cụm nghe): cập nhật tại chỗ mỗi giây; cảnh báo 5 phút,
      // 1 phút (vùng thông báo); hết giờ tự nộp chỉ ở Reading Thi thật (X.tick không bao giờ tự nộp phần nghe)
      if (run.section === 'reading' || (run.deadlines && run.deadlines.listening)) {
        // Phần nghe và phần đọc có đồng hồ riêng: sang Reading thì cảnh báo lại từ đầu
        if (ui.warnedIn !== run.section) { ui.warnedIn = run.section; ui.warned = {}; }
        let timer = null;
        let autoTimer = 0;
        const tickUI = () => {
          const ex = get();
          const r = ex && ex.examRun;
          if (!r) return;
          const t = X.tick(r, Date.now());
          root.querySelectorAll('[data-exam-clock]').forEach((el) => { el.textContent = X.clock(el.dataset.mode === 'up' ? t.elapsed || 0 : t.remaining || 0); });
          const box = root.querySelector('[data-exam-clockbox]');
          if (box) box.classList.toggle('is-warn', !!t.warn);
          if (t.remaining != null && t.remaining > 60 && t.remaining <= 300 && !ui.warned[5]) { ui.warned[5] = true; announce(`Còn ${Math.ceil(t.remaining / 60)} phút`); }
          if (t.remaining != null && t.remaining > 0 && t.remaining <= 60 && !ui.warned[1]) { ui.warned[1] = true; announce('Còn 1 phút'); }
          if (t.autoSubmit) {
            if (timer) { clearInterval(timer); timer = null; }
            if (!autoTimer) autoTimer = setTimeout(() => { autoTimer = 0; if (get() && get().examRun) doFinish({ auto: true }); }, 0);
          } else if (t.expired && !ui.warned[0]) { ui.warned[0] = true; announce('Hết giờ. Chế độ Luyện: bạn vẫn làm tiếp được rồi nộp bài.'); }
        };
        tickUI();
        if (!autoTimer) timer = setInterval(tickUI, 1000);
        ctx.cleanup(() => { if (timer) clearInterval(timer); if (autoTimer) clearTimeout(autoTimer); });
      }

      // Băng nghe: một trình phát cho cả phần Listening, sống qua các lần vẽ lại
      if (run.section === 'listening' && plan && plan.kind !== 'none') {
        const setStatus = () => { const el = root.querySelector('[data-exam-status-text]'); if (el) el.textContent = statusText(); };
        // Luyện, sau thao tác tay (withAudio): băng còn ở vùng đã giữ thì không đổi màn; sang vùng khác thì theo băng như thường
        const held = (at) => {
          if (ui.hold == null) return false;
          if (X.audioRegion(plan, at) === ui.hold) return true;
          ui.hold = null;
          return false;
        };
        player.handlers({
          time(i, t) {
            const ex = get();
            const r = ex && ex.examRun;
            if (!r || r.section !== 'listening') return;
            if (held({ i, t })) {
              if (Math.abs(t - ui.savedAt) >= 5) { ui.savedAt = t; save(X.setAudioAt(r, { i, t })); }
              showPlaying({ i, t }, { scroll: true });
              return;
            }
            if (plan.kind === 'track' && plan.cues.length) {
              const k = X.cueIndexAt(plan, t);
              const nx = k >= 0 ? X.follow(r, ex, plan.cues[k].idx) : r;
              if (nx !== r) {
                const withAt = X.setAudioAt(nx, { i: 0, t });
                ui.savedAt = t;
                save(withAt);
                showPlaying({ i: 0, t }, { scroll: true });
                after(r, withAt, { type: 'follow' });
                return;
              }
            }
            if (plan.kind === 'tapes') {
              const nx = X.tapeFollow(r, ex, plan, i, t);
              if (nx !== r) {
                const withAt = X.setAudioAt(nx, { i, t });
                ui.savedAt = t;
                save(withAt);
                showPlaying({ i, t }, { scroll: true });
                after(r, withAt, { type: 'follow' });
                return;
              }
            }
            if (Math.abs(t - ui.savedAt) >= 5) { ui.savedAt = t; save(X.setAudioAt(r, { i, t })); }
            showPlaying({ i, t }, { scroll: true });
          },
          clip(i, e, t0) {
            if (e.kind === 'track') return;
            const ex = get();
            const r = ex && ex.examRun;
            if (!r) return;
            if (held({ i, t: t0 })) { showPlaying({ i, t: t0 }); setStatus(); return; }
            // Băng theo Part: bắt đầu từ đầu thì hiện Directions (hoặc câu đầu) của Part; tiếp tục giữa băng (tải lại trang): giữ màn
            if (e.kind === 'tape') {
              if (t0 > X.TAPE_START) { showPlaying({ i, t: t0 }); return; }
              const nx = X.setAudioAt(X.tapeFollow(r, ex, plan, i, 0, { start: true }), { i, t: 0 });
              save(nx);
              showPlaying({ i, t: 0 }, { scroll: true });
              if (nx.phase !== r.phase || nx.idx !== r.idx || nx.part !== r.part) after(r, nx, { type: 'follow' });
              else setStatus();
              return;
            }
            const nx = X.setAudioAt(X.follow(r, ex, e.idx, { directions: e.kind === 'directions' }), { i, t: 0 });
            save(nx);
            showPlaying({ i, t: 0 }, { scroll: true });
            if (nx.phase !== r.phase || nx.idx !== r.idx || nx.part !== r.part) after(r, nx, { type: 'follow' });
            else setStatus();
          },
          gap(i, left) {
            setStatus();
            if (ui.gapSaved !== i) {
              ui.gapSaved = i;
              const r = get().examRun;
              if (r) save(X.setAudioAt(r, { i, t: 0, gap: true }));
            }
          },
          end() {
            const ex = get();
            const r = ex && ex.examRun;
            player.destroy();
            if (!r) return;
            const nx = X.endListening(r, ex, Date.now());
            if (nx !== r) { save(nx); rerender(); }
          },
          error(src) { ui.audioError = src || 'tệp nghe'; rerender(); },
          blocked() { ui.needsTap = true; rerender(); },
        });
        // Băng đã hết (đề chỉ có Listening, đóng hộp xác nhận): không phát lại đoạn cuối
        const playing = ['listening', 'directions'].includes(run.phase) && !run.listeningDone && !ui.paused && !ui.needsTap && !ui.audioError;
        if (playing) {
          if (!player.active(exId)) {
            player.load(exId, plan);
            player.setVolume(volume());
            player.setRate(run.mode === 'luyen' ? ui.rate : 1); // Thi thật: băng luôn tốc độ thường
            player.start(X.audioPoint(run, plan));
          } else player.resume();
          setStatus();
        } else player.pause();
        // Trang vừa vẽ lại: đồng bộ câu đang tô với vị trí băng thật (lúc vẽ chỉ biết vị trí đã lưu)
        ui.playing = null;
        showPlaying(player.active(exId) ? player.position() : X.audioPoint(run, plan));
        ctx.cleanup(TA.bus.on('store:flush', saveAudio));
      } else if (player.active(exId)) player.destroy();

      // Khôi phục vị trí cuộn của cùng đoạn văn, đề in sau khi vẽ lại
      if (ui.keep) {
        const keep = ui.keep;
        ui.keep = null;
        root.querySelectorAll('[data-keep]').forEach((el) => { if (keep[el.dataset.keep] != null) el.scrollTop = keep[el.dataset.keep]; });
      }

      // Tiêu điểm: đổi màn (câu, Part, Directions, Review…) thì về tiêu đề câu; hộp xác nhận: nút Nộp bài; đóng hộp: nút Finish test
      const cur = its[run.idx];
      const key = `${run.phase}|${run.section}|${cur ? cur.screen : ''}|${run.part}`;
      if (key !== ui.lastKey) {
        const back = String(ui.lastKey || '').startsWith('confirm|');   // vừa đóng hộp "Nộp bài?": về nút Finish test đã mở nó
        ui.lastKey = key;
        const el = run.phase === 'confirm' ? root.querySelector('[data-dialog-ok]')
          : (back && root.querySelector('[data-cmd="ask"]')) || root.querySelector('[data-exam-heading]');
        if (el) el.focus({ preventScroll: true });
      }
    },
    unmount() {
      // Rời trang khi đang thi: lưu vị trí nghe, dừng băng; quay lại thì Tiếp tục (đồng hồ Reading vẫn chạy)
      savePosition(ui.exId);
      player.destroy();
      stopReplay();
      ui.attached = false;
      ui.lastKey = '';
    },
  });
})(window.TA);
