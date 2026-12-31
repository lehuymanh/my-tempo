/** Ôn tập thẻ (#/review, ?session=ID): FSRS-6/SM-2, thẻ chính + thẻ thêm + thẻ tầng (chọn 4, gõ từ), màn làm quen; ảnh/emoji chỉ hiện ở mặt sau. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  let run = null;
  let loading = false;
  const MAX_BACK = 3; // một thẻ quay lại tối đa 3 lần trong lượt
  const EASIER = { produce: 'mc', context: 'cloze', main: 'flip' }; // vừa quên ở tầng nào thì hỏi lại dễ hơn một nấc
  /** Mục này còn được chèn lại trong lượt không. */
  const canReturn = (item) => run.items.filter((x) => x.back && x.id === item.id && x.kind === item.kind).length < MAX_BACK;

  // Ngày của lượt ôn đang dở, còn lại sau khi tải lại trang
  const OPEN_KEY = 'nhip:luot-on-do';
  const setOpen = (on) => { try { if (on) sessionStorage.setItem(OPEN_KEY, U.todayISO()); else sessionStorage.removeItem(OPEN_KEY); } catch { /* bỏ qua */ } };
  const wasOpen = () => { try { return sessionStorage.getItem(OPEN_KEY) === U.todayISO(); } catch { return false; } };

  const announce = (text) => TA.ui.announce && TA.ui.announce(text);
  const quickLimit = (state) => Math.max(10, (state.settings?.habit?.minMinutes || 5) * 3);

  function filterFor(ctx) {
    const sid = ctx.query.session;
    if (!sid) return null;
    const s = TA.sessions.get(ctx.state, sid);
    return s ? (c) => c.sessionId === sid || (!c.sessionId && c.date === s.date) : null;
  }

  const itemOf = (state, it) => state.vocab.find((c) => c.id === it.id);
  // Số thẻ đã ôn của lượt: lượt "Luyện thêm" mọi thẻ đều là học lại (stats.first = 0), đếm thẻ khác nhau,
  // không đếm bản chèn lại của thẻ vừa quên
  const reviewedCount = (r) => (r.practice ? new Set(r.items.map((it) => it.id)).size : r.stats.first);
  /** Lượt đã làm được gì (chấm, làm quen hoặc cho thẻ nghỉ) nên còn màn "Xong". */
  const worked = (r) => r.stats.first > 0 || r.stats.intro > 0 || !!r.dropped;
  const clamp60 = (ms) => U.clamp(Math.round(ms), 0, 60000);

  /** Chữ và số thẻ mới còn chờ vì giới hạn mỗi ngày ({ wait: 0 } khi không có). */
  const NEW_MORE = 5;
  const isTier = (c) => TA.srs.TIER_KINDS.includes(c.kind);
  const waitingNew = (q) => Math.max(0, q.totalNew - q.fresh.filter((c) => !isTier(c)).length);
  const moreNewBtn = (wait, primary = false) => html`<button type="button" class="btn${primary ? ' btn--primary' : ''}" data-action="more-new">${TA.icon('spark')}Học thêm ${Math.min(NEW_MORE, wait)} thẻ mới</button>`;

  /** Tầng và thẻ điền từ cần lõi từ điển để nhận dạng bất quy tắc (go → went) và từ có thật (affect/effect). */
  const needsDict = (state) => TA.srs.extraKind(state) === 'cloze' || (TA.srs.up(state).tiersEnabled
    && (state.vocab || []).some((c) => !c.suspended && ((c.cards && (c.cards.context || c.cards.produce)) || (c.srs && c.srs.reps > 0 && c.srs.interval >= 7))));
  /** Nạp lõi và kho học tập (lý do tiếng Việt); thiếu tệp thì vẫn ôn, chỉ nhận dạng theo quy tắc. */
  const loadDict = () => Promise.all([TA.dict.ensureCore().catch(() => null), TA.dict.ensureLearner ? TA.dict.ensureLearner().catch(() => null) : null]);
  const canLoad = () => !!TA.dict && !TA.dict.isLoaded() && typeof document !== 'undefined' && typeof document.createElement === 'function';

  function start(ctx, opts = {}) {
    if (loading) return;
    if (canLoad() && needsDict(ctx.state)) {
      loading = true;
      const done = () => { loading = false; const cur = TA.router && TA.router.current; if (!cur || !cur.page || cur.page.id === 'review') startNow(ctx, opts); };
      loadDict().then(done, done);
      return;
    }
    startNow(ctx, opts);
  }

  function startNow(ctx, { practice = false, limit = 0, moreNew = 0, filtered = null, force = false } = {}) {
    const state = ctx.state;
    const filter = filterFor(ctx);
    let items, deferred = [];
    // planRun chèn màn làm quen; phải đọc .deferredIntro trước khi chép mảng
    const plan = (q) => { const p = TA.srs.planRun(q, state); deferred = p.deferredIntro; return [...p]; };
    if (practice) {
      items = U.shuffle(TA.srs.buildFilteredQueue(state, { sessionId: ctx.query.session || null, limit: 20, ...filtered }));
    } else if (moreNew) {
      // Học thêm: lấy thẻ mới kế tiếp, vượt giới hạn mỗi ngày
      items = plan({ due: [], fresh: TA.srs.buildQueue(state, { ignoreLimits: true, env: TA.speech.env() }).fresh.filter((c) => !isTier(c)).slice(0, moreNew) });
    } else {
      const q = TA.srs.buildQueue(state, { filter, ignoreLimits: !!filter, env: TA.speech.env(), force });
      const due = limit > 0 ? q.due.slice(0, limit) : q.due;
      const fresh = limit > 0 ? q.fresh.slice(0, Math.max(0, limit - due.length)) : q.fresh;
      items = plan({ due, fresh });
    }
    if (!items.length) { TA.ui.toast(filtered ? 'Không có thẻ nào khớp bộ lọc' : 'Không có thẻ nào để ôn', { type: 'info' }); return; }
    run = {
      items, idx: 0, flipped: false, flipAnim: false, practice, quick: limit > 0, force, deferred,
      cardStart: Date.now(), seconds: 0, ms: null,
      stats: { first: 0, remembered: 0, again: 0, relearned: 0, fresh: 0, intro: 0 },
      done: false, sessionFilter: ctx.query.session || null, played: -1, past: [],
    };
    ctx.rerender();
  }

  /** Sang mục kế tiếp; hết mục thì hiện màn "Xong lượt ôn". */
  function advance(ctx) {
    run.idx += 1;
    run.flipped = false;
    run.flipAnim = false;
    run.ms = null;
    run.cardStart = Date.now();
    if (run.idx >= run.items.length) run.done = true;
    ctx.rerender();
    if (run && run.done) announce(`Xong lượt ôn: ${reviewedCount(run)} thẻ`);
  }

  /** "Đã rõ, tiếp": chỉ đánh dấu đã làm quen, không ghi lịch hay nhật ký. */
  function introOk(ctx) {
    const item = run && !run.done && run.items[run.idx];
    if (!item || !item.intro) return;
    TA.store.update((s) => { const c = itemOf(s, item); if (c) c.introDone = true; }, { quiet: true });
    run.stats.intro += 1;
    advance(ctx);
  }

  /** Bỏ mọi mục còn lại của từ khỏi lượt; trả hàm đưa chúng về. */
  function dropFromRun(id) {
    const r = run;
    const snap = { items: r.items, idx: r.idx, done: r.done, dropped: r.dropped };
    const removed = r.items.slice(r.idx).filter((x) => x.id === id);
    const after = [...r.items.slice(0, r.idx), ...r.items.slice(r.idx).filter((x) => x.id !== id)];
    Object.assign(r, { items: after, cur: null, dropped: true, flipped: false, flipAnim: false, ms: null, cardStart: Date.now(), done: r.idx >= after.length });
    return () => {
      if (run !== r) return;
      // Chưa đi tiếp thì về đúng chỗ cũ; đã đi tiếp thì xếp ngay sau thẻ đang xem
      if (r.items === after && r.idx === snap.idx) Object.assign(r, snap);
      else {
        const items = r.items.slice();
        items.splice(Math.min(r.idx + 1, items.length), 0, ...removed);
        Object.assign(r, { items, done: false });
      }
      Object.assign(r, { cur: null, flipped: false, flipAnim: false, ms: null, cardStart: Date.now() });
    };
  }

  /** Cho thẻ của mục đang xem nghỉ (N, hoặc "Tôi biết từ này"), có Hoàn tác 8 giây. */
  function retire(ctx, { known = false } = {}) {
    if (!run || run.done) return;
    const item = run.items[run.idx];
    const card = itemOf(ctx.state, item);
    if (!card) return;
    const { id, word, suspended } = card;
    const wasKnown = !!TA.known && TA.known.has(ctx.state, word);
    TA.store.update((s) => {
      const c = s.vocab.find((x) => x.id === id);
      if (c) c.suspended = true;
      if (known && TA.known) TA.known.add(s, word, 'review');
    });
    const back = dropFromRun(id);
    ctx.rerender();
    const msg = known ? `Đã ghi “${word}” là từ bạn biết, thẻ được cho nghỉ` : `Đã cho “${word}” nghỉ`;
    announce(msg);
    TA.ui.toast(msg, { timeout: 8000, action: { label: 'Hoàn tác', run: () => {
      TA.store.update((s) => {
        const c = s.vocab.find((x) => x.id === id);
        if (c) { if (suspended === undefined) delete c.suspended; else c.suspended = suspended; }
        if (known && TA.known && !wasKnown) TA.known.remove(s, word);
      });
      back();
      const cur = TA.router && TA.router.current;
      if (!cur || !cur.page || cur.page.id === 'review') ctx.rerender();
    } } });
  }

  /** H: bật/tắt "Từ khó", không đổi lịch. */
  function toggleHard(ctx) {
    if (!run || run.done) return;
    const item = run.items[run.idx];
    let on = false;
    TA.store.update((s) => {
      const c = itemOf(s, item);
      if (!c) return;
      on = !c.hardFlag;
      if (on) c.hardFlag = true; else delete c.hardFlag;
    }, { quiet: true });
    run.flipAnim = false;
    ctx.rerender();
    announce(on ? 'Đã đánh dấu từ khó' : 'Đã bỏ dấu từ khó');
  }

  function grade(ctx, g) {
    if (!run || !run.flipped || run.done || run.items[run.idx].intro) return;
    const item = run.items[run.idx];
    const state = ctx.state;
    const card = itemOf(state, item);
    // Thời gian học của thẻ: tối đa 60 s (bỏ khoảng nghỉ), không âm khi đồng hồ máy bị chỉnh lùi
    const seconds = U.clamp((Date.now() - run.cardStart) / 1000, 0, 60);
    run.seconds += seconds;
    if (card) {
      const wasNew = TA.srs.isNew({ srs: TA.srs.srsOf(card, item.kind) });
      run.past.push({ mark: TA.srs.mark(state, item.id), idx: run.idx, items: run.items.slice(), stats: { ...run.stats }, seconds: run.seconds - seconds, ms: run.ms, cur: { ...curOf(item) } });
      const cur = curOf(item);
      const face = cur.face || { mode: 'main' };
      const m = face.mode === 'mc' ? 'mc' : face.mode === 'type' ? (cur.hint ? 'teach' : 'type') : item.kind === 'listen' ? 'listen' : 'flip';
      const wrong = face.mode === 'mc' && cur.choice !== face.quiz.answerIndex ? face.quiz.options[cur.choice] : null;
      TA.store.update((s) => {
        if (wrong) TA.vocabQuiz.recordWrong(s, item.id, wrong, U.todayISO()); // sau mark() nên Hoàn tác gỡ được
        TA.srs.answer(s, item.id, g, { relearn: item.relearn, seconds, kind: item.kind, practice: !!item.practice, ms: run.ms, m });
      }, { quiet: true });
      if (!item.relearn) {
        run.stats.first += 1;
        if (g > 1) run.stats.remembered += 1; else run.stats.again += 1;
        if (wasNew && !isTier(item)) run.stats.fresh += 1;
      } else if (g > 1) run.stats.relearned += 1;
      if (g === 1 && canReturn(item)) {
        // Gặp lại sau 5–10 thẻ khác: đủ xa để phải nhớ lại thật, vẫn trong lượt này. `as` chỉ đổi cách hỏi, lịch theo `kind`
        const at = TA.srs.reinsertAt(run.idx, run.items.length);
        const as = EASIER[item.kind || 'main'];
        run.items.splice(at, 0, { id: item.id, kind: item.kind, relearn: true, back: true, practice: !!item.practice, ...(as ? { as } : {}) });
      }
    }
    advance(ctx);
  }

  /** Bỏ lượt chấm vừa rồi, về lại mặt sau của thẻ đó. */
  function undo(ctx) {
    const last = run && run.past.pop();
    if (!last) return;
    let ok = false;
    TA.store.update((s) => { ok = TA.srs.undo(s, last.mark); }, { quiet: true });
    if (!ok) {
      run.past = [];
      TA.ui.toast('Không hoàn tác được: sổ vừa có lượt ôn khác (có thể từ một cửa sổ Nhịp khác).', { type: 'info' });
      ctx.rerender();
      return;
    }
    Object.assign(run, { idx: last.idx, items: last.items, stats: last.stats, seconds: last.seconds, ms: last.ms, cur: last.cur, done: false, flipped: true, flipAnim: false, frontTop: null, flippedAt: Date.now(), cardStart: Date.now() });
    ctx.rerender();
    announce('Đã hoàn tác. Chấm lại thẻ này.');
  }
  const undoBtn = () => (run && run.past.length
    ? html`<button type="button" class="btn btn--ghost btn--sm" data-action="undo">${TA.icon('undo')}Hoàn tác lượt vừa chấm <kbd>Z</kbd></button>` : '');

  // ---------- Cách hỏi của mục đang xem ----------
  /** Trạng thái riêng của mục đang xem (câu hỏi, lựa chọn, chữ đã gõ); mục mới thì làm mới. */
  function curOf(item) {
    if (!run.cur || run.cur.item !== item) run.cur = { item, face: null, choice: null, typed: '', fails: 0, hint: 0, msg: '', diff: null, matched: '', result: null, score: null };
    return run.cur;
  }

  const plainWord = (card) => String(card.word || '').replace(/[★*]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  /** Đáp án của ô gõ và các cách viết cũng đúng ("lofty / towering", bỏ sb/sth). */
  function typeAnswer(card) {
    const word = plainWord(card);
    const bare = (w) => w.replace(/\b(sb|sth|somebody|something|someone)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const list = word.split(/[/;]/).map((w) => w.trim()).filter(Boolean);
    const all = [...list, ...list.map(bare)].filter(Boolean);
    return { answer: all[0] || word, variants: all.slice(1) };
  }

  /** Câu để hỏi: xoay theo số lần đã hỏi tầng này, để thuộc từ chứ không thuộc câu. */
  const sentenceAt = (state, card, extra = 0) => TA.vocabQuiz.pickSentence(card, state, { today: U.todayISO(), offset: (card.cards?.context?.seen || 0) + extra });

  function quizFor(state, card) {
    const core = TA.dict && TA.dict.current && TA.dict.current();
    if (!core) return null;
    for (let i = 0; i < 4; i++) {
      const sentence = sentenceAt(state, card, i);
      if (!sentence) return null;
      const quiz = TA.vocabQuiz.make({ card, sentence, state, core, today: U.todayISO() });
      if (quiz) return { quiz, sentence: sentence.sentence };
    }
    return null;
  }

  /** { mode: 'main' | 'rev' | 'listen' | 'cloze' | 'forms' | 'mc' | 'type' | 'wait', quiz?, sentence? } của mục đang xem. */
  function faceOf(state, item, card) {
    const cur = curOf(item);
    if (cur.face) return cur.face;
    const kind = TA.vocab.isMistake(card) ? 'main' : item.kind || 'main';
    const up = TA.srs.up(state);
    let face;
    if (kind === 'context' || kind === 'produce') {
      const as = item.as || (kind === 'context' ? 'mc' : up.typingInTier3 ? 'type' : 'rev');
      if (as === 'type') face = { mode: 'type' };
      else if (as === 'rev') face = { mode: 'rev' };
      else {
        if (as === 'mc' && !cur.noCore && canLoad()) return { mode: 'wait' };
        const mc = as === 'mc' ? quizFor(state, card) : null;
        const s = mc ? null : sentenceAt(state, card);
        face = mc ? { mode: 'mc', ...mc } : s ? { mode: 'cloze', sentence: s.sentence } : { mode: 'rev' };
      }
    } else face = { mode: kind, sentence: kind === 'cloze' ? card.example : undefined };
    cur.face = face;
    return face;
  }

  /** Câu ví dụ thêm ở mặt trước khi học lại thẻ lật; rỗng nếu câu lộ nghĩa. */
  function frontExample(item, card) {
    if (!item.relearn || item.as !== 'flip' || !card.example || TA.vocab.isMistake(card)) return '';
    const low = card.example.toLowerCase();
    const leak = String(card.meaning || '').toLowerCase().split(/[;,]/).map((x) => x.trim()).filter(Boolean).some((m) => low.includes(m));
    return leak ? '' : card.example;
  }

  // ---------- Thông báo một lần: chuyển sang FSRS ----------
  function fsrsNotice(state) {
    if (!(state.settings.notices || []).includes('fsrs')) return '';
    const rev = state.settings.extraCard === 'rev';
    return V.callout(html`<strong>Lịch ôn đã chuyển sang FSRS-6.</strong> Ngày đến hạn của mọi thẻ giữ nguyên. Từ nay mỗi thẻ có ước lượng “khả năng nhớ”, lịch ôn nhắm mức nhớ 90% và chỉ còn 2 nút chấm: <b>Quên</b> / <b>Nhớ</b>.${rev ? html` Chiều Việt → Anh giờ là một thẻ riêng, có lịch riêng, mở sau lần đầu bạn nhớ được từ.` : ''}
      Muốn quay lại SM-2, dùng 4 nút hoặc tắt thẻ Việt → Anh: <a href="#/settings#on-tap">Cài đặt → Ôn tập</a>.
      <div style="margin-top:10px"><button type="button" class="btn btn--sm" data-dismiss-notice="fsrs">Đã hiểu</button></div>`, { icon: 'info' });
  }
  function dismissNotice(id) {
    TA.store.update((s) => { s.settings.notices = (s.settings.notices || []).filter((x) => x !== id); });
  }

  // ---------- Màn hình ----------
  function setupLine(state) {
    const st = state.settings;
    const a = TA.srs.algo(state);
    const kind = TA.srs.extraKind(state);
    return html`<p class="xs muted review-setup">Lịch ${a.id === 'fsrs' ? `FSRS-6, mục tiêu nhớ ${Math.round((st.fsrs?.retention || 0.9) * 100)}%` : 'SM-2'}
      · ${TA.srs.gradeButtons(st).length} nút chấm · Thẻ thêm: ${kind ? TA.srs.EXTRA_LABELS[kind] : 'không'}
      · <a href="#/settings#on-tap">Đổi</a></p>`;
  }

  // ---------- Lý do tạm dừng, hai giỏ trễ, từ hay quên, ôn lọc tạm ----------
  const clinicCount = (state) => (state.vocab || []).filter((c) => !c.suspended && c.leech && c.leech.paused).length;
  const clinicBanner = (state) => {
    const n = clinicCount(state);
    return n ? V.callout(html`<strong>${n} từ hay quên cần khám.</strong> Các từ này tạm không vào lượt ôn. <a href="#/kham-tu">Khám ngay</a>`, { icon: 'alert' }) : '';
  };
  function holdBanner(state, q) {
    const u = TA.srs.up(state);
    if (q.hold === 'vacation') {
      return html`<div class="review-hold"><p>Đang nghỉ tới hết ngày <b>${U.fmtDate(u.vacationUntil, 'numeric')}</b>. Lịch ôn giữ nguyên, hết nghỉ thì thẻ trễ được xếp dần.</p>
        <button type="button" class="btn btn--primary" data-action="force" data-autofocus>Vẫn ôn hôm nay</button></div>`;
    }
    if (q.hold === 'backlog') return V.callout(`Đang tạm dừng thẻ mới vì còn ${q.overdue} thẻ trễ. Còn ${u.autoPauseNewAt} thẻ trở xuống thì mở lại.`, { icon: 'info' });
    if (q.hold === 'easy') return V.callout('Ngày nhẹ: hôm nay không thêm thẻ mới và chỉ ôn một nửa.', { icon: 'info' });
    return '';
  }
  /** Giải thích ngân sách thẻ mới đang theo ngày thi, nút tắt và (7 ngày cuối) mẫu lọc lỗi hay gặp. */
  function examNote(q) {
    const e = q.exam;
    if (!e) return '';
    const left = e.days === 0 ? 'Hôm nay là ngày thi' : `Còn ${e.days} ngày tới ngày thi`;
    const cap = e.cap === 0 ? 'không thêm từ mới' : `thẻ mới tối đa ${e.cap} mỗi ngày (bình thường ${e.dailyNewLimit})`;
    return html`<div class="review-hold" data-exam-note><p class="small">${left}: ${cap}${e.prioritize ? ', từ hay chọn nhầm và từ khó được ôn trước' : ''}.</p>
      <div class="row-wrap">
        ${e.wrongFilter ? html`<button type="button" class="btn btn--sm" data-action="exam-wrong">${TA.icon('flag')}Lỗi hay gặp</button>` : ''}
        <button type="button" class="btn btn--sm btn--ghost" data-action="exam-off">Tắt điều chỉnh</button>
      </div></div>`;
  }
  function lateBuckets(state, q, limited) {
    if (!q.overdue) return '';
    return html`<div class="row-wrap small">
      <span class="chip chip--outline">Mới trễ (1–7 ngày): ${q.late7}</span>
      <span class="chip chip--outline">Trễ lâu (hơn 7 ngày): ${q.late8}</span>
      ${q.late8 && limited && TA.srs.up(state).autoPauseNewAt > 0 ? html`<span class="muted">Thẻ trễ lâu ôn tối đa 20 thẻ mỗi ngày.</span>` : ''}
    </div>`;
  }
  /** Vì sao số thẻ đến hạn hiện ra ít hơn số đang chờ. */
  function dueNote(state, q, today) {
    const hidden = q.totalDue - q.due.length;
    if (hidden <= 0) return '';
    const limit = state.settings.dailyReviewLimit;
    return TA.srs.reviewsToday(state, today) + q.due.length >= limit ? ` (giới hạn ${limit}/ngày)` : ` (còn ${hidden} thẻ để hôm khác)`;
  }
  const newLimit = (state, q) => (q.exam ? q.exam.cap : state.settings.dailyNewLimit);
  function freshNote(state, q) {
    const wait = waitingNew(q);
    if (!wait) return '';
    if (q.hold === 'exam') return ` (còn ${wait} thẻ chờ, tạm không thêm vì sắp thi)`;
    return q.hold ? ` (còn ${wait} thẻ chờ, đang tạm dừng)` : ` (còn ${wait} thẻ chờ, mỗi ngày ${newLimit(state, q)} thẻ)`;
  }
  /** Câu giải thích ở màn "đã ôn xong" khi vẫn còn thẻ bị giữ lại. */
  function leftNotes(state, q, today) {
    const st = state.settings;
    const out = [];
    if (q.totalDue > 0) {
      out.push(TA.srs.reviewsToday(state, today) >= st.dailyReviewLimit
        ? `Đã đạt giới hạn ${st.dailyReviewLimit} lượt ôn/ngày (${q.totalDue} thẻ đến hạn chờ ôn từ ngày mai).`
        : `Còn ${q.totalDue} thẻ đến hạn để hôm khác${q.late8 ? ' (thẻ trễ lâu ôn tối đa 20 thẻ mỗi ngày)' : ''}.`);
    }
    if (q.totalNew > 0 && q.hold !== 'backlog') {
      const limit = newLimit(state, q);
      if (q.hold === 'exam') out.push(`${q.totalNew} thẻ mới đang chờ, tạm không thêm vì sắp thi.`);
      else out.push(!q.hold && TA.srs.introducedToday(state, today) >= limit
        ? `Đã đạt giới hạn ${limit} thẻ mới/ngày (${q.totalNew} thẻ đang chờ).`
        : `${q.totalNew} thẻ mới đang chờ.`);
    }
    return out.map((t) => html`<span class="small muted">${t}</span>`);
  }
  function filterBox(state) {
    const learned = state.vocab.filter((c) => !c.suspended && !TA.srs.isNew(c));
    if (!learned.length) return '';
    const uniq = (xs) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const sids = new Set(learned.map((c) => c.sessionId).filter(Boolean));
    const sessions = (state.sessions || []).filter((s) => sids.has(s.id));
    const posList = uniq(learned.map((c) => c.pos));
    const tags = uniq(learned.flatMap((c) => c.tags || []));
    const box = (name, label) => html`<label class="check"><input type="checkbox" name="${name}"><span>${label}</span></label>`;
    const select = (name, label, options) => html`<label class="field"><span class="field__label">${label}</span><select class="input" name="${name}"><option value="">Tất cả</option>${options}</select></label>`;
    return html`<details class="review-filter"><summary class="link-btn">Ôn lọc tạm (không đổi lịch ôn)</summary>
      <form class="review-filter__body" data-review-filter>
        <div class="review-filter__row">${box('hard', 'Từ khó')}${box('leech', 'Từ hay quên')}${box('wrong', 'Từ đã chọn nhầm')}${box('overdue', 'Đang trễ')}</div>
        <div class="review-filter__row">
          ${sessions.length ? select('sessionId', 'Buổi học', sessions.map((s) => html`<option value="${s.id}">${TA.sessions.label(state, s)}</option>`)) : ''}
          ${posList.length ? select('pos', 'Từ loại', posList.map((p) => html`<option value="${p}">${TA.toeic.pos(p) ? TA.toeic.pos(p).full : p}</option>`)) : ''}
          ${tags.length ? select('tag', 'Nhãn', tags.map((t) => html`<option value="${t}">${t}</option>`)) : ''}
        </div>
        <p class="small muted">Tối đa 20 thẻ đã học. Chấm ở lượt này không làm đổi ngày đến hạn.</p>
        <div><button type="button" class="btn" data-action="filtered">${TA.icon('play')}Ôn lọc</button></div>
      </form>
    </details>`;
  }
  /** Bộ lọc đang chọn trong form. */
  function readFilter(form) {
    const out = {};
    for (const el of form.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') out[el.name] = el.checked;
      else if (el.value) out[el.name] = el.value;
    }
    return out;
  }

  function startScreen(ctx) {
    const state = ctx.state;
    const today = U.todayISO();
    const filter = filterFor(ctx);
    const sid = ctx.query.session;
    const ses = sid ? TA.sessions.get(state, sid) : null;
    const q = TA.srs.buildQueue(state, { today, filter, ignoreLimits: !!filter, env: TA.speech.env() });
    const total = q.due.length + q.fresh.length;
    const minutes = Math.max(1, Math.round((total * 9) / 60));
    const ret = TA.srs.retention(state);
    const extras = [...q.due, ...q.fresh].filter((c) => c.kind && !isTier(c)).length;
    const tiers = [...q.due, ...q.fresh].filter(isTier).length;
    const newCount = q.fresh.filter((c) => !isTier(c)).length;
    const minM = state.settings?.habit?.minMinutes || 5;
    const cap = quickLimit(state);
    const canQuick = !ses && total > cap;
    const preferQuick = canQuick && ctx.query.quick === '1';
    const again = !ses && total > 0 && wasOpen();
    const startLabel = again ? 'Ôn tiếp' : 'Bắt đầu ôn';

    return html`
      <header class="page-head">
        <div class="page-head__text">
          ${ses ? html`<div class="eyebrow">Từ vựng của <a href="#/session/${ses.id}?tab=vocab">${TA.sessions.label(state, ses)}</a></div>` : ''}
          <h1 class="page-title">Ôn tập</h1>
          <p class="page-lede">Tự nhớ ra câu trả lời <strong>trước</strong> rồi mới lật thẻ.</p>
        </div>
        ${ses ? html`<div class="page-actions"><a class="btn" href="#/review">Ôn tất cả thẻ đến hạn</a></div>` : ''}
      </header>

      ${fsrsNotice(state) ? html`<div class="review-notice">${fsrsNotice(state)}</div>` : ''}

      <div class="review-start">
        <section class="card" style="display:flex;flex-direction:column;gap:18px">
          ${holdBanner(state, q)}
          ${!ses ? examNote(q) : ''}
          ${clinicBanner(state)}
          ${total ? html`
            <div><div class="stat__label">Cần ôn bây giờ</div><div class="big-number">${total}</div></div>
            <div class="row-wrap small">
              <span class="chip">${TA.icon('repeat')}${q.due.length} đến hạn${dueNote(state, q, today)}</span>
              <span class="chip chip--info">${TA.icon('spark')}${newCount} thẻ mới${!ses ? freshNote(state, q) : ''}</span>
              ${extras ? html`<span class="chip chip--outline">${TA.icon('layers')}${extras} thẻ thêm</span>` : ''}
              ${tiers ? html`<span class="chip chip--outline">${TA.icon('layers')}${tiers} thẻ chọn câu, gõ từ</span>` : ''}
              <span class="chip chip--outline">${TA.icon('clock')}khoảng ${minutes} phút</span>
            </div>
            ${lateBuckets(state, q, !filter)}
            ${again ? html`<p class="small muted">Lượt ôn trước dừng giữa chừng. Các thẻ đã chấm đã lưu, còn ${total} thẻ.</p>` : ''}
            ${setupLine(state)}
            ${canQuick
              ? html`<div class="row-wrap">${preferQuick
                  ? html`<button type="button" class="btn btn--primary btn--lg" data-action="quick" data-autofocus>${TA.icon('clock')}Nhịp nhanh ${minM} phút (${cap} thẻ) <kbd style="margin-left:6px">Enter</kbd></button>
                    <button type="button" class="btn btn--lg" data-action="start">${TA.icon('play')}Ôn hết (${total} thẻ)</button>`
                  : html`<button type="button" class="btn btn--primary btn--lg" data-action="start" data-autofocus>${TA.icon('play')}${startLabel} <kbd style="margin-left:6px">Enter</kbd></button>
                    <button type="button" class="btn btn--lg" data-action="quick">${TA.icon('clock')}Nhịp nhanh ${minM} phút (${cap} thẻ)</button>`}</div>`
              : html`<button type="button" class="btn btn--primary btn--lg" data-action="start" data-autofocus>${TA.icon('play')}${startLabel} <kbd style="margin-left:6px">Enter</kbd></button>`}
          ` : !ses && !(state.vocab || []).length ? html`
            <div class="empty__icon">${TA.icon('book')}</div>
            <div><div class="section-title">Chưa có từ nào để ôn</div>
            <p class="small subtle" style="margin-top:6px">Thêm từ vào sổ (gõ tay, chọn bộ từ có sẵn, hoặc bấm từ trong Từ điển Hình ảnh) rồi quay lại đây: Nhịp sẽ xếp lịch ôn cho bạn.</p></div>
            <div class="row-wrap">
              <a class="btn btn--primary" href="#/vocab">${TA.icon('plus')}Thêm từ vào sổ</a>
              <a class="btn" href="#/visual-dict">${TA.icon('book')}Mở Từ điển Hình ảnh</a>
            </div>
            ${setupLine(state)}
          ` : html`
            <div class="empty__icon">${TA.icon('check')}</div>
            <div><div class="section-title">${q.hold === 'vacation' ? 'Đang trong kỳ nghỉ' : ses ? 'Các từ của buổi này chưa đến hạn' : 'Hôm nay đã ôn xong'}</div>
            <p class="small subtle" style="margin-top:6px">Thẻ tiếp theo sẽ đến hạn theo lịch bên cạnh. Ôn thêm lúc này không làm thay đổi lịch.</p></div>
            ${!ses ? lateBuckets(state, q, true) : ''}
            <div class="row-wrap">
              ${q.totalNew > 0 && !ses ? moreNewBtn(q.totalNew) : ''}
              <button type="button" class="btn" data-action="practice">${TA.icon('repeat')}Luyện thêm 20 thẻ gần đây</button>
              ${!ses && q.hold !== 'vacation' ? leftNotes(state, q, today) : ''}
            </div>
            ${setupLine(state)}
          `}
          ${filterBox(state)}
        </section>

        <section class="card">
          <div class="card__head"><h2 class="card__title">14 ngày tới</h2>${ret ? html`<span class="card__hint">Nhớ đúng ${U.fmtPct(ret.pct)} (30 ngày)</span>` : ''}</div>
          <div data-forecast></div>
          <p class="xs muted" style="margin-top:8px">Số thẻ đến hạn mỗi ngày. Ôn đều mỗi ngày giúp khối lượng không dồn lại.</p>
        </section>
      </div>`;
  }

  /** Nút nghe câu ví dụ (giọng trên máy, không gửi câu ra ngoài). */
  const sentenceSpeak = (text) => (TA.ui.canSpeak()
    ? html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-action="speak" data-kind="sentence" data-text="${text}" aria-label="Nghe câu ví dụ" title="Nghe câu ví dụ">${TA.icon('volume')}</button>` : '');

  const langOf = (card) => (card.meaningLang === 'en' ? TA.h.raw(' lang="en"') : '');

  function frontFace(card, kind, isMistake, sentence = card.example, example = '') {
    const pos = TA.toeic.pos(card.pos);
    if (isMistake) return html`<div class="flash__prompt" lang="en">${card.word}</div><div class="flash__sub">Đáp án đúng là gì, và vì sao?</div>`;
    // Nghĩa (nhất là nghĩa tiếng Anh) hay chứa chính từ đích: che trước khi hỏi
    const hint = TA.vocab.maskWord(card.meaning, card.word);
    if (kind === 'rev') {
      return html`<div class="flash__prompt"${langOf(card)}>${hint}</div><div class="flash__sub">${pos ? html`<span>${pos.full}</span>` : ''}<span>Từ tiếng Anh là gì?</span></div>`;
    }
    if (kind === 'listen') {
      const slowTxt = TA.speech.slowLabel();
      return html`<div class="flash__listen">
          <button type="button" class="btn btn--primary btn--lg listen-btn" data-action="speak" data-id="${card.id}" aria-label="Nghe từ" title="Nghe · R">${TA.icon('volume')}Nghe</button>
          <button type="button" class="btn btn--lg speak-accent" data-action="speak" data-id="${card.id}" data-accent="us" aria-label="Nghe giọng Mỹ" title="Giọng Mỹ">US</button>
          <button type="button" class="btn btn--lg speak-accent" data-action="speak" data-id="${card.id}" data-accent="uk" aria-label="Nghe giọng Anh" title="Giọng Anh">UK</button>
          <button type="button" class="btn btn--lg speak-slow" data-action="speak" data-id="${card.id}" data-slow="1" aria-label="Nghe chậm ${slowTxt}" title="Nghe chậm · Shift R">${slowTxt}</button>
        </div>
        <div class="flash__sub"><span>Nghe rồi nhớ nghĩa</span>${pos ? html`<span>${pos.full}</span>` : ''}</div>`;
    }
    if (kind === 'cloze') {
      // Che mọi lần từ xuất hiện trong câu (lần sau không được để lộ đáp án)
      const parts = TA.vocab.clozeParts(sentence, card.word);
      if (parts) {
        return html`<div class="flash__cloze" lang="en">${parts.map((p, i) => (i % 2 ? html`<span class="cloze-blank"><span class="sr-only">chỗ trống</span></span>` : p))}</div>
          <div class="flash__sub"><span>Điền từ còn thiếu</span>${pos ? html`<span>${pos.full}</span>` : ''}</div>
          <div class="flash__hint-line">Nghĩa: <span${langOf(card)}>${hint}</span></div>`;
      }
    }
    if (kind === 'forms') {
      const others = TA.vocab.familyFor(card).filter((f) => U.fold(f.word) !== U.fold(card.word));
      const slots = [...new Set(others.map((f) => TA.toeic.pos(f.pos)?.full || f.pos || 'dạng khác'))];
      return html`<div class="flash__term" lang="en">${card.word}</div>
        <div class="flash__sub">${pos ? html`<span>${pos.full}</span>` : ''}<span>Các dạng cùng họ: ${slots.join(' · ')}</span></div>`;
    }
    return html`<div class="flash__term" lang="en">${card.word}</div><div class="flash__sub">${pos ? html`<span>${pos.label}</span>` : ''}${TA.views.ipaText(card, 'flash__ipa')}</div>
      ${example ? html`<p class="flash__example" lang="en">${TA.vocab.highlight(example, card.word)}</p>` : ''}`;
  }

  function backFace(state, card, kind, isMistake, { sentence = card.example, srsKind = kind } = {}) {
    const emoji = !isMistake ? TA.vocab.emojiOf(card) : '';
    const meaning = html`<div class="flash__answer"${langOf(card)}>${emoji ? html`<span class="flash__emoji" aria-hidden="true">${emoji}</span>` : ''}${card.meaning || '—'}</div>`;
    const term = html`<div class="flash__term flash__term--back" lang="en">${card.word}</div>${card.ipa ? html`<div class="flash__sub">${TA.views.ipaText(card, 'flash__ipa')}</div>` : ''}`;
    let main;
    if (isMistake) main = html`<div class="flash__answer">${card.meaning || '—'}</div>`;
    else if (kind === 'rev') main = html`${term}${emoji ? html`<div class="flash__emoji flash__emoji--solo" aria-hidden="true">${emoji}</div>` : ''}`;
    else if (kind === 'listen') main = html`${term}${meaning}`;
    else if (kind === 'cloze' && TA.vocab.cloze(sentence, card.word)) {
      const parts = TA.vocab.clozeParts(sentence, card.word);
      main = html`<div class="flash__cloze" lang="en">${parts.map((p, i) => (i % 2 ? html`<mark>${p}</mark>` : p))} ${sentenceSpeak(sentence)}</div>${term}${meaning}`;
    } else if (kind === 'forms') main = html`${V.familyTable(card)}${meaning}`;
    else main = meaning;
    const showExample = card.example && !(kind === 'cloze' && sentence === card.example && TA.vocab.cloze(card.example, card.word));
    const recall = !isMistake ? V.recallText(state, card, srsKind) : '';
    // Có ảnh thì chữ một cột, ảnh một cột (máy rộng): lật xong vẫn thấy cả ảnh lẫn các nút chấm
    const pic = !isMistake ? V.cardImage(card) : '';
    return html`<div class="flash__back"${pic ? TA.h.raw(' data-pic') : ''}>
      <div class="flash__back-text">
        <div class="flash__divider"></div>
        ${main}
        ${showExample ? html`<div class="flash__example" lang="en">${isMistake ? card.example : TA.vocab.highlight(card.example, card.word)} ${isMistake ? '' : sentenceSpeak(card.example)}</div>` : ''}
        ${card.collocations ? html`<div class="small muted"><span>Cụm từ:</span> <span lang="en">${card.collocations}</span></div>` : ''}
        ${!isMistake ? V.examContexts(state, card.word) : ''}
        ${card.note ? html`<div class="small subtle">${card.note}</div>` : ''}
        ${!isMistake && TA.wordPronounce ? TA.wordPronounce.render(card.word, { ipa: card.ipa2 || card.ipa }) : ''}
        ${!isMistake && kind !== 'forms' ? V.familyTable(card) : ''}
        <div class="flash__meta xs muted">${recall}${V.encounters(TA.srs.encounters(card) + 1)}</div>
      </div>
      ${pic}
    </div>`;
  }

  const cardKey = (item) => `${run.idx}:${item.id}:${item.kind || 'main'}`;

  function mcFace(item, card, face) {
    const cur = curOf(item);
    const q = face.quiz;
    const done = run.flipped;
    const right = done && cur.choice === q.answerIndex;
    const need = q.meaningLang === 'en' ? TA.h.raw(' lang="en"') : '';
    return html`<div class="flash__cloze mc__sentence" lang="en">${q.parts.map((p, i) => (i % 2 ? (done ? html`<mark>${p}</mark>` : html`<span class="cloze-blank"><span class="sr-only">chỗ trống</span></span>`) : p))}${done ? sentenceSpeak(q.sentence) : ''}</div>
      <p class="mc__need">Ý cần: <span${need}>${q.meaning}</span></p>
      ${done
        ? html`<p class="mc__verdict">${right ? 'Đúng.' : html`Chưa đúng. Đáp án: <b lang="en">${q.answer}</b>.`}</p>
          <ol class="mc__opts mc__opts--done">${q.options.map((o, i) => html`<li class="mc__row${i === q.answerIndex ? ' is-right' : ''}${i === cur.choice ? ' is-picked' : ''}">
            <span class="mc__word"><b lang="en">${o}</b>${i === q.answerIndex ? html` <span class="chip chip--accent">${TA.icon('check')}Đáp án</span>` : ''}${i === cur.choice ? html` <span class="chip chip--outline">Bạn chọn</span>` : ''}</span>
            <span class="mc__reason">${q.reasons[i]}</span></li>`)}</ol>`
        : html`<div class="mc__opts" role="group" aria-label="Chọn một trong bốn từ">${q.options.map((o, i) => html`<button type="button" class="mc__opt" data-choice="${i}" data-card="${cardKey(item)}"><kbd>${i + 1}</kbd><span lang="en">${o}</span></button>`)}</div>`}
      <button type="button" class="link-btn mc__dual" data-action="dual">Câu này có hai đáp án đúng</button>`;
  }

  const diffHtml = (ops) => html`<span class="diff" lang="en" aria-hidden="true">${ops.map((o) => (o.op === 'del' ? html`<del class="diff-del">${o.text}</del>` : o.op === 'ins' ? html`<ins class="diff-ins">${o.text}</ins>` : o.text))}</span>`;
  /** Câu đọc cho trình đọc màn hình: thiếu, thừa chữ gì (chữ bị che chỉ nói số chữ). */
  function diffSpeech(typed, answer, ops) {
    const pick = (op) => ops.filter((o) => o.op === op).map((o) => o.text).join('');
    const ins = pick('ins'), del = pick('del');
    const masked = ins.includes('·');
    return [`Bạn gõ ${typed}`, masked ? '' : `đáp án ${answer}`, ins ? (masked ? `thiếu ${ins.length} chữ` : `thiếu chữ ${ins}`) : '', del ? `thừa chữ ${del}` : ''].filter(Boolean).join(', ');
  }

  function typeFace(state, item, card) {
    const cur = curOf(item);
    const pos = TA.toeic.pos(card.pos);
    const { answer } = typeAnswer(card);
    const prompt = html`<div class="flash__prompt"${langOf(card)}>${TA.vocab.maskWord(card.meaning, card.word)}</div>
      <div class="flash__sub">${pos ? html`<span>${pos.full}</span>` : ''}<span>Gõ từ tiếng Anh</span></div>`;
    const msg = cur.msg ? html`<p class="type__msg">${cur.msg}</p>` : '';
    const diff = cur.diff ? html`<p class="type__diff">${diffHtml(cur.diff)}<span class="sr-only">${diffSpeech(cur.typed, cur.matched || answer, cur.diff)}</span></p>` : '';
    if (run.flipped) return html`${prompt}<p class="type__verdict">${cur.result === 'dung' ? 'Đúng.' : 'Chưa đúng.'}</p>${diff}`;
    return html`${prompt}
      <form class="type" data-type-form novalidate>
        <input class="input type__box" type="text" data-type-input data-card="${cardKey(item)}" data-autofocus value="${cur.typed}" aria-label="Gõ từ tiếng Anh" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" lang="en">
        <div class="type__acts">
          <button type="submit" class="btn btn--primary">Kiểm tra</button>
          <button type="button" class="btn" data-action="type-skip">Không nhớ</button>
          ${TA.srs.up(state).teachMeHint && cur.hint < 2 ? html`<button type="button" class="btn btn--ghost" data-action="teach">Gợi ý ${cur.hint + 1}/2 (Teach Me)</button>` : ''}
        </div>
      </form>
      ${cur.hint ? html`<p class="type__hint">Gợi ý: <span lang="en">${TA.typing.teachHint(answer, cur.hint)}</span></p>` : ''}
      <div role="status">${msg}${diff}</div>`;
  }

  /** Nút của mặt chọn/gõ sau khi trả lời: điểm đã định sẵn; chọn đúng có thêm "Tôi đoán". */
  function autoButtons(item, face, pv) {
    const cur = curOf(item);
    const right = face.mode === 'mc' && cur.choice === face.quiz.answerIndex;
    const g = face.mode === 'mc' ? (right ? 3 : 1) : cur.score;
    cur.score = g;
    const note = g === 1 ? (canReturn(item) ? 'gặp lại trong lượt này' : 'tính là quên')
      : pv ? U.fmtInterval(pv[g]) : 'tiếp tục';
    return html`<div class="grades grades--${right ? 2 : 1}">
      ${right ? html`<button type="button" class="grade grade--warn" data-grade="1"><b>Tôi đoán</b><small>tính là quên</small></button>` : ''}
      <button type="button" class="grade grade--${g === 1 ? 'danger' : 'good'}" data-grade="${g}"><b>Tiếp tục</b><small>${note}</small><kbd>Enter</kbd></button></div>`;
  }

  const reviewTop = () => {
    const remaining = run.items.length - run.idx;
    const relearnLeft = run.items.slice(run.idx).filter((x) => x.relearn).length;
    return html`<h1 class="sr-only">Ôn tập: thẻ ${run.idx + 1}/${run.items.length}</h1>
      <div class="review-top">
        <button type="button" class="btn btn--ghost btn--icon" data-action="exit" aria-label="Kết thúc lượt ôn">${TA.icon('x')}</button>
        ${V.meter(run.idx, run.items.length, { label: 'Tiến độ lượt ôn' })}
        <div class="review-counts"><span>Còn <b>${remaining}</b></span>${relearnLeft ? html`<span>Học lại <b>${relearnLeft}</b></span>` : ''}</div>
      </div>`;
  };
  const cardTools = (card) => html`<div class="review-tools">
    <button type="button" class="btn btn--ghost btn--sm" data-action="hard" aria-pressed="${!!card.hardFlag}">${TA.icon('flag')}Từ khó <kbd>H</kbd></button>
    <button type="button" class="btn btn--ghost btn--sm" data-action="rest">${TA.icon('clock')}Cho nghỉ <kbd>N</kbd></button>
  </div>`;

  /** Màn Làm quen: xem trước từ mới, không đồng hồ, không ghi lịch. */
  function introScreen(card) {
    const pos = TA.toeic.pos(card.pos);
    return html`<div class="review-shell">
      ${reviewTop()}
      <article class="flash flash--static" data-speak-scope data-intro>
        <span class="flash__tag"><span class="chip chip--info">Làm quen</span></span>
        ${TA.ui.canSpeak() ? html`<span class="flash__speak">${V.speakButtons(card, { size: 'md' })}</span>` : ''}
        <div class="flash__term" lang="en">${card.word}</div>
        <div class="flash__sub">${pos ? html`<span>${pos.label} ${pos.full}</span>` : ''}${V.ipaText(card, 'flash__ipa')}</div>
        <p class="intro__meaning"${langOf(card)}>${card.meaning || '—'}</p>
        ${card.example ? html`<p class="intro__example" lang="en">${TA.vocab.highlight(card.example, card.word)}</p>` : ''}
        <span class="speak-note speak-note--flash" data-speak-note hidden></span>
      </article>
      <div class="intro__actions">
        <button type="button" class="btn btn--primary btn--lg" data-action="intro-ok" data-autofocus>Đã rõ, tiếp <kbd style="margin-left:8px">Enter</kbd></button>
        <button type="button" class="btn btn--lg" data-action="intro-known">Tôi biết từ này</button>
      </div>
      ${cardTools(card)}
      <div class="review-undo">${undoBtn()}</div>
    </div>`;
  }

  function cardScreen(ctx) {
    const state = ctx.state;
    const item = run.items[run.idx];
    const card = itemOf(state, item);
    if (!card) return startScreen(ctx); // render() đã bỏ qua thẻ bị xoá; nhánh này chỉ để an toàn
    if (item.intro) return introScreen(card);
    const isMistake = TA.vocab.isMistake(card);
    const kind = isMistake ? 'main' : item.kind;
    const ref = kind === 'main' ? card : { ...card, kind, srs: TA.srs.srsOf(card, kind) || TA.srs.newSrs() };
    const pv = item.relearn ? null : TA.srs.preview(ref, state);
    const isNew = TA.srs.isNew(ref);
    // Nút nghe ở góc: thẻ chính và dạng từ nghe được ngay; thẻ Việt → Anh, điền từ thì chỉ sau khi lật (tránh lộ đáp án)
    const face = faceOf(state, item, card);
    const auto = face.mode === 'mc' || face.mode === 'type';
    const speakTop = (run.flipped || ['main', 'forms'].includes(face.mode)) && !(kind === 'listen' && !run.flipped);
    const shown = { mc: 'context', type: 'produce', cloze: 'cloze', rev: 'rev' }[face.mode] || kind; // cách hỏi, không phải lịch
    const label = TA.srs.EXTRA_LABELS[shown];
    const tag = item.relearn ? html`<span class="chip chip--warn">Học lại</span>${kind !== 'main' ? html`<span class="chip chip--outline">${label}</span>` : ''}`
      : isMistake ? html`<span class="chip chip--warn">${TA.icon('flag')}Lỗi sai</span>`
        : html`${isNew ? html`<span class="chip chip--info">${kind === 'main' ? 'Từ mới' : 'Thẻ mới'}</span>` : ''}${kind !== 'main' ? html`<span class="chip chip--outline">${label}</span>` : ''}`;
    const set = item.relearn ? null : TA.srs.gradeButtons(state.settings);

    return html`<div class="review-shell">
      ${reviewTop()}

      <article class="flash${run.flipped ? (run.flipAnim ? ' flash--flip' : ' flash--static') : ''}${run.flipped && run.frontTop != null ? ' flash--anchored' : ''}" data-speak-scope${run.flipped || face.mode === 'mc' ? TA.h.raw(' tabindex="-1" data-autofocus') : ''}${run.flipped && run.frontTop != null ? TA.h.raw(` style="--flash-top:${run.frontTop}px"`) : ''}>
        <span class="flash__tag">${tag}</span>
        ${speakTop ? html`<span class="flash__speak">${V.speakButtons(card, { size: 'md' })}</span>` : ''}
        ${face.mode === 'wait' ? html`<p class="flash__hint" data-wait>Đang chuẩn bị câu hỏi…</p>`
          : face.mode === 'mc' ? mcFace(item, card, face)
            : face.mode === 'type' ? html`${typeFace(state, item, card)}${run.flipped ? backFace(state, card, 'rev', false, { srsKind: kind }) : ''}`
              : html`${frontFace(card, face.mode, isMistake, face.sentence, face.mode === 'main' ? frontExample(item, card) : '')}
                ${run.flipped ? backFace(state, card, face.mode, isMistake, { sentence: face.sentence, srsKind: kind }) : html`<div class="flash__hint">Nhớ ra rồi mới lật thẻ</div>`}`}
        <span class="speak-note speak-note--flash" data-speak-note hidden></span>
      </article>

      ${auto ? (run.flipped ? autoButtons(item, face, pv) : '')
        : face.mode === 'wait' ? ''
        : !run.flipped
        ? html`<button type="button" class="btn btn--primary btn--lg btn--block" style="margin-top:20px" data-action="flip" data-autofocus>Hiện đáp án <kbd style="margin-left:8px">Space</kbd></button>`
        : item.relearn
          ? html`<div class="grades grades--2">
              <button type="button" class="grade grade--danger" data-grade="1"><b>Vẫn chưa nhớ</b><small>${canReturn(item) ? 'gặp lại sau vài thẻ' : 'tính là quên'}</small><kbd>1</kbd></button>
              <button type="button" class="grade grade--good" data-grade="3"><b>Nhớ rồi</b><small>tiếp tục</small><kbd>2</kbd></button></div>`
          : html`<div class="grades grades--${set.length}">${set.map((g) => html`
              <button type="button" class="grade grade--${g.tone}" data-grade="${g.id}">
                <b>${g.label}</b><small>${g.id === 1 ? 'gặp lại trong lượt này' : U.fmtInterval(pv[g.id])}</small><kbd>${g.key}</kbd>
              </button>`)}</div>
            <p class="small muted" style="text-align:center;margin-top:10px">Chấm trung thực. Chọn “Quên” khi không nhớ ra trước lúc lật, kể cả khi nhìn đáp án thấy quen.</p>`}
      ${cardTools(card)}
      <div class="review-undo">${undoBtn()}</div>
      ${TA.ui.canSpeak() ? html`<p class="xs muted review-keys"><kbd>R</kbd> nghe · <kbd>Shift</kbd> <kbd>R</kbd> nghe chậm</p>` : ''}
    </div>`;
  }

  function doneScreen(ctx) {
    const state = ctx.state;
    const s = run.stats;
    const pct = s.first ? Math.round((s.remembered / s.first) * 100) : null;
    const leftQ = TA.srs.buildQueue(state, { env: TA.speech.env(), force: run.force });
    const left = leftQ.due.length + leftQ.fresh.length;
    // Còn thẻ trong giới hạn hôm nay (dừng sớm, nhịp nhanh): mời ôn tiếp; lượt theo buổi học thì không
    const more = !run.practice && !run.sessionFilter && left > 0;
    const wait = !run.practice && !run.sessionFilter && !more ? leftQ.totalNew : 0;
    // Ngày mai: thẻ quá hạn còn lại cộng thẻ đến hạn ngày mai, trong giới hạn lượt ôn mỗi ngày
    const fc = TA.srs.forecast(state, 2);
    const byTomorrow = (fc[0]?.count || 0) + (fc[1]?.count || 0);
    const limit = state.settings.dailyReviewLimit;
    const tomorrow = `Ngày mai có khoảng ${Math.min(limit, byTomorrow)} thẻ đến hạn${byTomorrow > limit ? ` (còn ${byTomorrow} thẻ tồn đọng, mỗi ngày ôn tối đa ${limit} lượt)` : ''}.`;
    return html`<div class="review-shell">
      <section class="flash" style="gap:18px">
        <div class="empty__icon" style="width:56px;height:56px">${TA.icon('check')}</div>
        <h1 class="flash__prompt" style="font-family:var(--font-serif);font-size:2rem">${run.quick ? 'Đã giữ nhịp hôm nay' : 'Xong lượt ôn'}</h1>
        <div class="stat-row" style="width:100%;max-width:520px;text-align:left">
          <div class="stat"><span class="stat__label">Thẻ đã ôn</span><span class="stat__value">${reviewedCount(run)}</span></div>
          <div class="stat"><span class="stat__label">Nhớ ngay lần đầu</span><span class="stat__value">${pct == null ? '—' : `${pct}%`}</span></div>
          <div class="stat"><span class="stat__label">Thời gian</span><span class="stat__value">${Math.max(1, Math.round(run.seconds / 60))}<small> phút</small></span></div>
          <div class="stat"><span class="stat__label">Thẻ mới đã học</span><span class="stat__value">${s.fresh}</span></div>
        </div>
        <p class="small subtle" style="max-width:48ch">${more
          ? (run.quick ? `Bạn đã hoàn thành nhịp ngắn hôm nay. Còn ${left} thẻ đến hạn — ôn tiếp hay dừng ở đây đều tốt.`
            : `Còn ${left} thẻ cần ôn hôm nay — ôn tiếp hay để mai đều được.`)
          : run.practice ? 'Lượt luyện thêm không thay đổi lịch ôn.' : `${tomorrow}${wait ? (leftQ.hold === 'exam' ? ` Còn ${wait} thẻ mới đang chờ, tạm không thêm vì sắp thi.` : ` Còn ${wait} thẻ mới đang chờ, mỗi ngày Nhịp cho học ${newLimit(state, leftQ)} thẻ mới.`) : ''}`}${s.again ? ` ${s.again} thẻ bạn quên sẽ quay lại sớm, đó là điều bình thường khi học.` : ''}</p>
        ${run.stats.intro && run.deferred.length ? html`<p class="small subtle">${run.deferred.length} từ vừa làm quen sẽ được hỏi ở lượt sau.</p>` : ''}
        ${clinicBanner(state)}
        <div class="row-wrap" style="justify-content:center">
          ${more ? html`<button type="button" class="btn btn--primary" data-action="continue">Ôn tiếp (${left} thẻ)</button>` : ''}
          ${wait ? moreNewBtn(wait) : ''}
          <a class="btn${more ? '' : ' btn--primary'}" href="#/" data-action="finish">Về Hôm nay</a>
          <a class="btn" href="#/vocab" data-action="finish">Từ vựng</a>
        </div>
        ${undoBtn()}
      </section>
    </div>`;
  }

  TA.registry.page({
    id: 'review', path: '/review', title: 'Ôn tập',
    nav: { section: 'luyen', label: 'Ôn tập', icon: 'repeat', order: 20, keywords: 'on the flashcard fsrs', badge: (state) => {
      const q = TA.srs.buildQueue(state);
      return q.due.length + q.fresh.length;
    } },
    // Chế độ tập trung: ẩn điều hướng khi đang ôn thẻ
    focus: () => !!run && !run.done,
    render(ctx) {
      if (run && run.sessionFilter !== (ctx.query.session || null) && !run.done) run = null;
      // Thẻ trong lượt có thể đã bị xoá (xoá từ, khôi phục, xoá dữ liệu mẫu…): bỏ qua các thẻ đó
      if (run && !run.done) {
        const ids = new Set(ctx.state.vocab.filter((c) => !c.suspended).map((c) => c.id));
        const from = run.idx;
        while (run.idx < run.items.length && !ids.has(run.items[run.idx].id)) run.idx += 1;
        if (run.idx >= run.items.length) {
          if (worked(run)) run.done = true;
          else run = null;
        } else if (run.idx !== from) {
          run.flipped = false;
          run.flipAnim = false;
          run.cardStart = Date.now();
        }
      }
      // Màn "Xong lượt ôn" để qua nửa đêm thì về lượt của ngày mới
      if (run && run.done) {
        run.doneDay = run.doneDay || U.todayISO();
        if (run.doneDay !== U.todayISO()) run = null;
      }
      if (run) setOpen(!run.done && run.stats.first > 0 && !run.sessionFilter && !run.practice);
      if (!run) return startScreen(ctx);
      if (run.done) return doneScreen(ctx);
      return cardScreen(ctx);
    },
    mount(root, ctx) {
      const today = U.todayISO();
      const fc = root.querySelector('[data-forecast]');
      if (fc) {
        const data = TA.srs.forecast(ctx.state, 14, today);
        ctx.cleanup(TA.viz.columns(fc, {
          items: data.map((d, i) => ({ label: i === 0 ? 'Nay' : U.fmtDate(d.date, 'short').slice(0, 2), value: d.count, highlight: i === 0, tip: `${U.fmtDate(d.date, 'dow-short')}: ${d.count} thẻ` })),
          height: 150, aria: 'Dự báo số thẻ đến hạn 14 ngày tới',
        }));
      }
      TA.media.hydrate(root);
      if (TA.wordPronounce) TA.wordPronounce.mount(root, ctx);
      // Thẻ "Điền từ vào câu" và thẻ tầng cần từ điển để nhận dạng bất quy tắc (go → went)
      if (!run && canLoad() && needsDict(ctx.state)) {
        loadDict().then(() => { if (!run && root.isConnected && TA.dict.isLoaded()) ctx.rerender(); });
      }
      if (run && !run.done && root.querySelector('[data-wait]') && canLoad()) {
        const cur = run.cur;
        loadDict().then(() => { if (!TA.dict.isLoaded()) cur.noCore = true; if (run && run.cur === cur && root.isConnected) ctx.rerender(); });
      }
      // Nạp lười Từ điển Hình ảnh cục bộ ở chế độ máy chủ để mặt sau thẻ FSRS có tranh minh hoạ (mặt trước không bao giờ hiện ảnh)
      if (TA.storage.mode === 'server' && TA.visualDict && !TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) TA.visualDict.ensure();
      if (run && run.flipAnim) run.flipAnim = false;
      ctx.cleanup(TA.bus.on('visual-dict:ready', () => { if (run && run.flipped) { run.flipAnim = false; ctx.rerender(); } }));
      // Tải trước giọng Kokoro của thẻ này và thẻ kế tiếp, để bấm nghe (hay lật sang thẻ sau) phát ngay
      if (run && !run.done && TA.speech && typeof TA.speech.prefetch === 'function') {
        const vocab = TA.store.get().vocab;
        for (const it of [run.items[run.idx], run.items[run.idx + 1]]) {
          const card = it && vocab.find((x) => x.id === it.id);
          if (card) TA.speech.prefetch(card, { kind: 'word' });
        }
      }
      // Thẻ nghe: tự phát một lần khi thẻ hiện ra (người học đã bấm "Bắt đầu" nên trình duyệt cho phát)
      // Màn làm quen cũng tự phát một lần
      if (run && !run.done && !run.flipped && run.played !== run.idx) {
        const item = run.items[run.idx];
        const b = item?.intro ? root.querySelector('[data-intro] [data-action="speak"]') : item?.kind === 'listen' ? root.querySelector('.listen-btn') : null;
        if (b) { run.played = run.idx; TA.ui.speakFrom(b); }
      }
      ctx.on('click', '[data-action="start"]', () => start(ctx));
      ctx.on('click', '[data-action="quick"]', () => start(ctx, { limit: quickLimit(ctx.state) }));
      ctx.on('click', '[data-action="continue"]', () => { run = null; TA.router.navigate('/review'); });
      ctx.on('click', '[data-action="practice"]', () => start(ctx, { practice: true }));
      ctx.on('click', '[data-action="more-new"]', () => { run = null; start(ctx, { moreNew: NEW_MORE }); });
      ctx.on('click', '[data-action="undo"]', () => undo(ctx));
      ctx.on('click', '[data-action="force"]', () => start(ctx, { force: true }));
      ctx.on('click', '[data-action="exam-wrong"]', () => start(ctx, { practice: true, filtered: { wrong: true } }));
      ctx.on('click', '[data-action="exam-off"]', () => {
        TA.store.update((s) => { s.settings.vocabUpgrade = { ...TA.srs.up(s), examBudgetMode: 'off' }; }, { quiet: true });
        ctx.rerender();
        announce('Đã tắt điều chỉnh theo ngày thi. Bật lại trong Cài đặt.');
      });
      ctx.on('click', '[data-action="filtered"]', () => {
        const form = root.querySelector('[data-review-filter]');
        if (form) start(ctx, { practice: true, filtered: readFilter(form) });
      });
      ctx.on('click', '[data-dismiss-notice]', (e, b) => dismissNotice(b.dataset.dismissNotice));
      // Lật thẻ rồi đọc đáp án cho trình đọc màn hình (nút “Hiện đáp án” đã bị thay nên tiêu điểm mất)
      // Chỉ gắn .flash--flip khi người học bấm chuột/chạm đơn (fromPointer); phím tắt lặp giữ tĩnh.
      // Đo chỗ mặt trước đang đứng để mặt sau giữ từ ở đúng đó (thẻ dài ra phía dưới, không đẩy chữ lên)
      const reveal = (fromPointer) => {
        const fl = root.querySelector('.flash');
        const first = fl && [...fl.children].find((c) => !c.classList.contains('flash__tag') && !c.classList.contains('flash__speak'));
        run.frontTop = first ? Math.max(0, Math.round(first.getBoundingClientRect().top - fl.getBoundingClientRect().top)) : null;
        run.flippedAt = Date.now();
        run.flipped = true;
        run.flipAnim = Boolean(fromPointer);
      };
      const current = () => {
        if (!run || run.done) return null;
        const item = run.items[run.idx];
        return item && !item.intro ? { item, cur: curOf(item), face: curOf(item).face } : null;
      };
      const choose = (i, fromPointer = false) => {
        const c = current();
        if (!c || run.flipped || c.face?.mode !== 'mc' || !(i >= 0 && i < 4)) return;
        run.ms = clamp60(Date.now() - run.cardStart);
        c.cur.choice = i;
        reveal(fromPointer);
        ctx.rerender();
        const q = c.face.quiz;
        announce(i === q.answerIndex ? q.reasons[i] : `Chưa đúng. Đáp án ${q.answer}. ${q.reasons[i]}`); // lý do đúng đã mở đầu bằng “Đúng:”
      };
      /** Chốt kết quả ô gõ: hiện đáp án, điểm sẽ ghi khi bấm Tiếp tục. */
      const settle = (c, result, score, diff, said) => {
        Object.assign(c.cur, { result, score, diff, msg: '' });
        if (run.ms == null) run.ms = clamp60(Date.now() - run.cardStart);
        reveal(false);
        ctx.rerender();
        announce(said);
      };
      const submitType = () => {
        const c = current();
        if (!c || run.flipped || c.face?.mode !== 'type' || c.cur.composing) return;
        const card = itemOf(TA.store.get(), c.item);
        const input = root.querySelector('[data-type-input]');
        if (!card || !input) return;
        c.cur.typed = input.value;
        if (canLoad() && !c.cur.noCore) { // lõi chưa có thì "affect" thay "effect" bị tính là gần đúng
          loadDict().then(() => { if (!TA.dict.isLoaded()) c.cur.noCore = true; if (run && run.cur === c.cur && root.isConnected) submitType(); });
          return;
        }
        const { answer, variants } = typeAnswer(card);
        const r = TA.typing.judge(c.cur.typed, answer, { variants, tries: c.cur.fails });
        c.cur.matched = r.matched || '';
        const target = r.matched || answer; // nhiều cách viết thì so với cách gần nhất
        const say = (msg, diff = null) => {
          Object.assign(c.cur, { msg, diff });
          run.flipAnim = false;
          ctx.rerender();
          root.querySelector('[data-type-input]')?.focus();
          announce(diff ? `${msg} ${diffSpeech(c.cur.typed, target, diff)}` : msg);
        };
        if (r.result === 'trong') { say('Gõ từ, hoặc bấm Không nhớ.'); return; }
        if (r.result === 'bo-go') { say('Bộ gõ tiếng Việt đang bật. Tắt rồi gõ lại nhé.'); return; }
        if (run.ms == null) run.ms = clamp60(Date.now() - run.cardStart);
        const helped = c.cur.hint > 0;
        if (r.result === 'dung') { settle(c, 'dung', helped || c.cur.fails ? 2 : 3, null, `Đúng: ${answer}`); return; }
        // Một lần thử lại: gần đúng, sai dạng; đã xem gợi ý nấc 1 thì mọi lần sai đầu đều được gõ lại
        const again = c.cur.fails === 0 && (helped ? c.cur.hint < 2 : r.result !== 'sai');
        if (again) {
          c.cur.fails += 1;
          const msg = r.result === 'sai-dang' ? 'Đúng từ rồi, nhưng cần dạng khác. Thử lại một lần.'
            : r.result === 'gan' ? 'Gần đúng: xem chỗ lệch rồi thử lại một lần.'
              : 'Chưa đúng. Xem gợi ý tiếp hoặc thử lại một lần.';
          say(msg, r.result === 'gan' ? r.diff : null);
          root.querySelector('[data-type-input]')?.select();
          return;
        }
        const diff = TA.typing.diff(c.cur.typed, target);
        settle(c, r.result, 1, diff, `Chưa đúng. ${diffSpeech(c.cur.typed, target, diff)}`);
      };
      const skipType = () => {
        const c = current();
        const card = c && itemOf(TA.store.get(), c.item);
        if (!card || run.flipped || c.face?.mode !== 'type') return;
        settle(c, 'sai', 1, null, `Đáp án: ${typeAnswer(card).answer}`);
      };
      const teach = () => {
        const c = current();
        const card = c && itemOf(TA.store.get(), c.item);
        if (!card || run.flipped || c.face?.mode !== 'type' || c.cur.hint >= 2) return;
        c.cur.hint += 1;
        c.cur.msg = '';
        c.cur.diff = null;
        run.flipAnim = false;
        ctx.rerender();
        root.querySelector('[data-type-input]')?.focus();
        announce(`Gợi ý: ${TA.typing.teachHint(typeAnswer(card).answer, c.cur.hint)}`);
      };
      /** Câu có hai đáp án đúng: không ghi lượt. Chưa trả lời thì hỏi câu khác, trả lời rồi thì sang thẻ kế. */
      const dual = () => {
        const c = current();
        if (!c || c.face?.mode !== 'mc') return;
        const { sentence } = c.face;
        TA.store.update((s) => { TA.vocabQuiz.reportDualAnswer(s, c.item.id, sentence); }, { quiet: true });
        if (run.flipped) { run.dropped = true; advance(ctx); }
        else {
          run.cur = null;
          run.cardStart = Date.now();
          ctx.rerender();
        }
        TA.ui.toast('Đã ghi nhận, câu này không dùng nữa. Lượt này không tính.', { type: 'info' });
      };
      const flip = (fromPointer = false) => {
        const c = current();
        if (!c || run.flipped || ['mc', 'type', 'wait'].includes(c.face?.mode)) return;
        run.ms = clamp60(Date.now() - run.cardStart);
        reveal(fromPointer);
        ctx.rerender();
        const shown = run && TA.store.get().vocab.find((x) => x.id === run.items[run.idx]?.id);
        if (shown) announce(`${shown.word}: ${shown.meaning || ''}`);
      };
      // Bấm chuột vào nút phụ xong thì trả tiêu điểm về nút chính để Space/Enter vẫn chạy tiếp
      const backToMain = (e) => { if (e && e.detail) root.querySelector('[data-action="flip"], [data-action="intro-ok"]')?.focus(); };
      // Nút lật và nút chấm cùng chỗ: cú bấm thứ 2, 3 của một lần bấm đúp/bấm ba (e.detail > 1) rơi vào thẻ kế tiếp
      // người học chưa thấy, nên bỏ qua. Bàn phím (e.detail = 0) và bấm đơn vẫn chạy.
      const repeatClick = (e) => !!e && e.detail > 1;
      ctx.on('click', '[data-action="flip"]', (e) => { if (!repeatClick(e)) flip(Boolean(e && e.detail === 1)); });
      // Tiêu điểm vừa chuyển sang nút chấm sau khi lật: Enter/Space còn đang nhấn hoặc bấm dội ngay sau lật không được chấm thay người học
      const justFlipped = (e) => !!e && e.detail === 0 && run && Date.now() - (run.flippedAt || 0) < 350;
      ctx.on('click', '[data-grade]', (e, b) => { if (!repeatClick(e) && !justFlipped(e)) grade(ctx, Number(b.dataset.grade)); });
      ctx.on('click', '[data-choice]', (e, b) => { if (!repeatClick(e)) choose(Number(b.dataset.choice), Boolean(e && e.detail === 1)); });
      ctx.on('click', '[data-action="dual"]', (e) => { if (!repeatClick(e)) dual(); });
      ctx.on('submit', '[data-type-form]', (e) => { e.preventDefault(); submitType(); });
      ctx.on('click', '[data-action="type-skip"]', (e) => { if (!repeatClick(e)) skipType(); });
      ctx.on('click', '[data-action="teach"]', (e) => { if (!repeatClick(e)) teach(); });
      ctx.on('input', '[data-type-input]', (e, el) => { const c = current(); if (c) c.cur.typed = el.value; });
      // Telex: Enter lúc đang ghép chữ chỉ chốt chữ, không nộp
      ctx.on('compositionstart', '[data-type-input]', () => { const c = current(); if (c) c.cur.composing = true; });
      ctx.on('compositionend', '[data-type-input]', () => { const c = current(); if (c) c.cur.composing = false; });
      ctx.on('keydown', '[data-type-input]', (e) => { if (e.key === 'Enter' && (e.isComposing || e.keyCode === 229 || e.repeat)) e.preventDefault(); });
      ctx.on('click', '[data-action="speak"]', (e, b) => {
        TA.ui.speakFrom(b);
        backToMain(e);
      });
      ctx.on('click', '[data-action="intro-ok"]', (e) => { if (!repeatClick(e)) introOk(ctx); });
      ctx.on('click', '[data-action="intro-known"]', (e) => { if (!repeatClick(e)) retire(ctx, { known: true }); });
      ctx.on('click', '[data-action="hard"]', (e) => { toggleHard(ctx); backToMain(e); });
      ctx.on('click', '[data-action="rest"]', (e) => { if (!repeatClick(e)) { retire(ctx); backToMain(e); } });
      ctx.on('click', '[data-action="finish"]', () => { run = null; });
      ctx.on('click', '[data-action="exit"]', () => {
        if (run && worked(run)) run.done = true;
        else run = null;
        setOpen(false);
        ctx.rerender();
      });

      const onKey = (e) => {
        if (!e.target || typeof e.target.closest !== 'function') return;
        if (e.target.closest('input, textarea, select, [contenteditable]') || e.altKey) return;
        if (document.querySelector('.panel, .dialog[open], .palette')) return;
        // Z hoặc Ctrl Z: hoàn tác lượt vừa chấm (cả ở màn "Xong lượt ôn")
        if ((e.key === 'z' || e.key === 'Z') && !e.shiftKey && !e.repeat && run && run.past.length) { e.preventDefault(); undo(ctx); return; }
        if (e.ctrlKey || e.metaKey) return;
        // Giữ phím: chỉ lần nhấn đầu có tác dụng (nút Enter lặp sẽ lật rồi chấm cả chồng thẻ)
        if (run && !run.done && e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; }
        // Liên kết và nút đang có tiêu điểm giữ hành vi Enter/Space gốc
        if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('a, button, summary')) return;
        if (!run) {
          if (e.key === 'Enter') {
            const prim = root.querySelector('[data-action="quick"].btn--primary, [data-action="start"].btn--primary, [data-action="force"].btn--primary');
            if (prim) {
              e.preventDefault();
              if (prim.dataset.action === 'quick') start(ctx, { limit: quickLimit(ctx.state) });
              else start(ctx, { force: prim.dataset.action === 'force' });
            }
          }
          return;
        }
        if (run.done) return;
        if (!e.repeat && /^[hn]$/i.test(e.key)) { e.preventDefault(); if (e.key.toLowerCase() === 'h') toggleHard(ctx); else retire(ctx); return; }
        const intro = !!run.items[run.idx].intro;
        if (intro && e.key === 'Enter') { e.preventDefault(); introOk(ctx); return; }
        const mode = intro ? '' : run.cur?.face?.mode;
        // Mặt chọn và gõ: Space/Enter không lật; 1–4 chọn phương án thay vì chấm
        if (mode === 'mc' || mode === 'type') {
          if (!run.flipped && mode === 'mc' && /^[1-4]$/.test(e.key)) { e.preventDefault(); if (!e.repeat) choose(Number(e.key) - 1); return; }
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            if (run.flipped && e.key === 'Enter' && !e.repeat && Date.now() - (run.flippedAt || 0) >= 350) grade(ctx, run.cur.score);
            return;
          }
          if (e.key === 'Escape') root.querySelector('[data-action="exit"]')?.click();
          if (e.key !== 'r' && e.key !== 'R') return;
        }
        if ((e.key === ' ' || e.key === 'Enter') && !run.flipped && !intro) { e.preventDefault(); flip(); return; }
        // R nghe, Shift R nghe chậm (chỉ khi nút nghe đang hiện: thẻ Việt → Anh, điền từ chưa lật thì không)
        if (e.key === 'r' || e.key === 'R') {
          const b = root.querySelector(e.shiftKey ? '[data-action="speak"][data-slow]' : '[data-action="speak"]:not([data-slow])');
          if (b) { e.preventDefault(); b.click(); }
          return;
        }
        if (run.flipped) {
          const g = TA.srs.gradeForKey(e.key, ctx.state.settings, run.items[run.idx].relearn);
          if (g) { e.preventDefault(); grade(ctx, g); return; }
        }
        if (e.key === 'Escape') root.querySelector('[data-action="exit"]')?.click();
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    },
    unmount() {
      if (run && run.done) run = null;
    },
  });

  // Trang chủ: thông báo một lần về FSRS (ẩn khi không có gì để báo)
  TA.registry.widget({
    id: 'notice-fsrs', order: 11, span: 12,
    render: ({ state }) => fsrsNotice(state),
    mount(el) {
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-dismiss-notice]');
        if (b) dismissNotice(b.dataset.dismissNotice);
      });
    },
  });
})(window.TA);
