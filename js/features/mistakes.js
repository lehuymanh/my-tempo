/** Sổ lỗi sai (#/mistakes): lọc, ôn xoáy 5/10 lỗi, chuyển thành thẻ ôn; vẽ theo trang (n) để giữ mượt. */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const T = TA.toeic;
  const PAGE = 30;
  const LETTERS = ['A', 'B', 'C', 'D'];

  let drill = null;

  const announce = (text) => TA.ui && TA.ui.announce && TA.ui.announce(text);

  function isMcq(q) {
    return !!q && TA.exercises.keyIdx(q) >= 0 && ((Array.isArray(q.options) && q.options.length > 0) || Number(q.choices) > 0);
  }

  function optionCount(q) {
    if (Array.isArray(q.options) && q.options.length) return q.options.length;
    return Number(q.choices) || 4;
  }

  function resolveItem(state, ref) {
    if (!ref) return null;
    const ex = TA.exercises.get(state, ref.exId);
    const m = ex && (ex.mistakes || []).find((x) => x.id === ref.mId);
    if (!ex || !m) return null;
    const q = m.qid ? (TA.exercises.qById(ex, m.qid) || null) : null;
    const scope = String(q && q.part != null ? q.part : ex.scope);
    return { ex, m, q, scope };
  }

  /** Lời giải của lỗi: bản người học sửa ở Xem lại (markdown, kèm chip) hoặc bản chép lúc ghi lỗi (chữ thường). */
  function whyOfMistake(ex, m) { return TA.exam ? TA.exam.mistakeExplain(ex, m) : { text: m.explain || '', mine: false }; }
  const mineChip = html` <span class="chip" data-explain-mine>Bạn sửa</span>`;

  function streakStatus(res, correct) {
    if (!correct) return { tone: 'bad', text: 'Chưa đúng — đặt lại 0/2' };
    if (res && res.mastered) return { tone: 'ok', text: 'Đã vững 2/2 ngày!' };
    if (res && res.sameDay) return { tone: 'info', text: 'Đã đúng hôm nay — quay lại ngày khác để chốt 2/2' };
    return { tone: 'ok', text: 'Đúng 1/2 ngày — ôn lại vào ngày khác để chốt vững' };
  }

  function nextRightHint(m, today) {
    const streak = Number(m.drillStreak) || 0;
    if (m.drillLastAt && m.drillLastAt >= today && streak >= 1) return 'đã đúng hôm nay';
    if (streak >= 1) return 'chốt vững 2/2 ngày';
    return 'đạt 1/2 ngày';
  }

  function startDrill(ctx, limit, overrideFilter) {
    const q = ctx.query || {};
    const filter = overrideFilter || {
      type: q.type || '',
      scope: q.scope || '',
      exId: q.ex || '',
      confident: !!q.confident,
      undrilled: q.undrilled === '1',
    };
    const queue = TA.exercises.mistakeDrillQueue(ctx.state, { ...filter, limit });
    if (!queue.length) {
      if (TA.ui && TA.ui.toast) TA.ui.toast('Không có lỗi chưa sửa phù hợp bộ lọc', { type: 'info' });
      return false;
    }
    drill = {
      items: queue.map((m) => ({ exId: m.exercise.id, mId: m.id })),
      idx: 0,
      phase: 'q',
      limit,
      filter,
      chosen: null,
      confident: false,
      revealed: false,
      checked: false,
      lastOutcome: null,
      results: [],
      byIdx: {},
      startedAt: Date.now(),
      seconds: 0,
      keep: null,
      noAnim: false,
    };
    ctx.rerender();
    return true;
  }

  function resetQuestionState() {
    if (!drill) return;
    drill.chosen = null;
    drill.confident = false;
    drill.revealed = false;
    drill.checked = false;
    drill.lastOutcome = null;
  }

  function drillDots() {
    return html`<div class="q-nav" style="margin-top:18px" aria-label="Tiến độ các câu trong lượt ôn">${drill.items.map((_, i) => {
      const r = drill.byIdx[i];
      const cls = i === drill.idx ? ' is-current' : r ? (r.correct ? ' is-ok' : ' is-bad') : '';
      return html`<span class="q-dot${cls}" style="display:inline-grid;place-items:center">${i + 1}</span>`;
    })}</div>`;
  }

  function drillMcq(item) {
    const { ex, m, q, scope } = item;
    const et = T.errorType(m.errorType);
    const passage = q.passage ? (ex.passages || []).find((p) => p.id === q.passage) : null;
    const n = optionCount(q);
    const ansIdx = TA.exercises.keyIdx(q);
    const outcome = drill.lastOutcome;
    const whyQ = TA.exam ? TA.exam.explainOf(ex, q) : { text: q.explain || '', mine: false };
    const st = outcome ? streakStatus(outcome, outcome.correct) : null;
    const qLabel = q.no != null ? `Câu ${q.no}` : `Câu ${drill.idx + 1}`;
    const audioEl = (src, key, label) => (src ? html`<audio controls preload="none" src="${src}" data-keep="${key}" aria-label="${label}" style="width:100%;margin:10px 0"></audio>` : '');
    const imgEl = (src, alt) => (src ? html`<img src="${src}" alt="${alt}" style="max-width:100%;border-radius:var(--r-md);margin:10px 0">` : '');

    return html`
      <h1 class="sr-only">Ôn xoáy lỗi sai: câu ${drill.idx + 1}/${drill.items.length}</h1>
      <div class="review-top">
        <button type="button" class="btn btn--ghost btn--icon" data-drill-exit aria-label="Thoát phiên ôn xoáy">${TA.icon('x')}</button>
        ${V.meter(drill.idx + (drill.checked ? 1 : 0), drill.items.length, { label: 'Tiến độ ôn xoáy lỗi sai' })}
        <div class="review-counts"><span>Câu <b>${drill.idx + 1}</b>/${drill.items.length}</span></div>
      </div>

      <div class="quiz${passage ? ' has-passage' : ''}">
        ${passage ? html`<section class="card quiz__passage" data-keep="passage-${passage.id}">
          ${passage.title ? html`<h2 class="section-title" style="margin-bottom:10px">${passage.title}</h2>` : ''}
          ${audioEl(passage.audio, `passage-audio-${passage.id}`, 'Âm thanh đoạn văn')}${imgEl(passage.image, passage.title || 'Hình minh hoạ')}
          <div class="prose" lang="en">${TA.markdown.render(passage.text || '')}</div>
        </section>` : ''}

        <section class="card card--roomy">
          <div class="row-wrap xs muted" style="margin-bottom:10px">
            ${V.scopeChip(scope)}
            <span class="chip">${et?.label || 'Khác'}</span>
            ${m.confident ? html`<span class="chip chip--warn" title="Lúc làm trước đây bạn rất chắc chắn">${TA.icon('flag')}Rất chắc mà sai</span>` : ''}
            ${!drill.checked && !m.fixed && (Number(m.drillStreak) || 0) === 1 ? html`<span class="chip chip--info">Đúng 1/2 ngày</span>` : ''}
            ${q.answerSource === 'tro-ly' ? html`<span class="chip chip--warn" title="Không phải đáp án của giáo viên. Hãy đối chiếu khi chữa bài.">Đáp án do trợ lý đề xuất</span>` : ''}
            <span class="spacer"></span>
            <span class="mistake__source">${qLabel} · ${ex.title}</span>
          </div>
          ${audioEl(q.audio, `q-audio-${q.id}`, 'Âm thanh câu hỏi')}${imgEl(q.image, `Tranh ${qLabel.toLowerCase()}`)}
          ${q.prompt ? html`<div class="q-prompt prose" lang="en">${TA.markdown.render(q.prompt)}</div>`
            : (!q.audio && !q.image && m.q ? html`<div class="q-prompt" lang="en">${m.q}</div>` : '')}
          <div class="options" role="radiogroup" aria-label="Đáp án">
            ${Array.from({ length: n }, (_, i) => {
              const cls = drill.checked ? (i === ansIdx ? ' is-correct' : i === drill.chosen ? ' is-wrong' : '') : '';
              return html`<button type="button" class="option${cls}" role="radio" data-drill-opt="${i}" aria-checked="${String(drill.chosen === i)}"${attr('disabled', drill.checked)}>
                <span class="option__key">${LETTERS[i]}</span><span lang="en">${(q.options || [])[i] || ''}</span>
                ${drill.checked && i === ansIdx ? html`<span class="option__mark">${TA.icon('check')}</span>` : ''}
              </button>`;
            })}
          </div>

          ${!drill.checked ? html`
            <div class="row-wrap" style="margin-top:18px;justify-content:space-between">
              <label class="check"><input type="checkbox" data-drill-confident${attr('checked', !!drill.confident)}> Mình chắc chắn <kbd>S</kbd></label>
              <button type="button" class="btn btn--primary" data-drill-check${attr('disabled', drill.chosen == null)}>Kiểm tra <kbd style="margin-left:6px">Enter</kbd></button>
            </div>` : html`
            <div class="feedback ${outcome.correct ? 'feedback--ok' : 'feedback--bad'}${drill.noAnim ? ' is-instant' : ''}"${drill.noAnim ? html` style="animation:none"` : ''}>
              <div class="feedback__title">${outcome.correct
                ? html`${TA.icon('check')}Chính xác`
                : html`${TA.icon('x')}Chưa đúng: đáp án là ${TA.exercises.optLabel(q, ansIdx)}${drill.confident ? ' · bạn rất chắc nhưng vẫn nhầm' : ''}`}</div>
              <div class="drill-streak drill-streak--${st.tone} small">${st.text}</div>
              ${whyQ.text ? html`<div class="prose small" style="margin-top:8px">${TA.markdown.render(whyQ.text)}${whyQ.mine ? mineChip : ''}</div>` : ''}
              ${(m.why || '').trim() ? html`<div class="mistake__why drill-old-why" style="margin-top:10px"><b>Lý do sai cũ của bạn:</b> ${m.why}</div>` : ''}
              ${q.transcript ? html`<details style="margin-top:10px"><summary class="link-btn" style="cursor:pointer">Xem lời thoại</summary><div class="prose small" lang="en" style="margin-top:8px">${TA.markdown.render(q.transcript)}</div></details>` : ''}
            </div>
            <div class="row-wrap" style="margin-top:18px;justify-content:flex-end">
              <button type="button" class="btn btn--primary" data-drill-next data-autofocus>${drill.idx + 1 < drill.items.length ? 'Câu tiếp' : 'Xem tổng kết'} <kbd style="margin-left:6px">Enter</kbd></button>
            </div>`}
        </section>
      </div>
      ${drillDots()}`;
  }

  function drillRecall(item) {
    const { ex, m, scope } = item;
    const et = T.errorType(m.errorType);
    const today = U.todayISO();
    const streak = Number(m.drillStreak) || 0;
    const whyR = whyOfMistake(ex, m);

    return html`<div class="review-shell">
      <h1 class="sr-only">Ôn xoáy lỗi sai: câu ${drill.idx + 1}/${drill.items.length}</h1>
      <div class="review-top">
        <button type="button" class="btn btn--ghost btn--icon" data-drill-exit aria-label="Thoát phiên ôn xoáy">${TA.icon('x')}</button>
        ${V.meter(drill.idx, drill.items.length, { label: 'Tiến độ ôn xoáy lỗi sai' })}
        <div class="review-counts"><span>Câu <b>${drill.idx + 1}</b>/${drill.items.length}</span></div>
      </div>

      <section class="card card--roomy drill-card${drill.noAnim ? ' is-instant' : ''}">
        <div class="row-wrap xs muted" style="margin-bottom:12px">
          ${V.scopeChip(scope)}
          <span class="chip">${et?.label || 'Khác'}</span>
          ${m.confident ? html`<span class="chip chip--warn" title="Lúc làm trước đây bạn rất chắc chắn">${TA.icon('flag')}Rất chắc mà sai</span>` : ''}
          ${!m.fixed && streak === 1 ? html`<span class="chip chip--info">Đúng 1/2 ngày</span>` : ''}
          <span class="spacer"></span>
          <span class="mistake__source">${ex.title} · ${U.fmtDate(TA.exercises.doneDay(ex), 'short')}</span>
        </div>

        <div class="q-prompt" lang="en">${m.q || `Câu sai — ${ex.title}`}</div>

        ${!drill.revealed
          ? html`<p class="small muted" style="margin-top:12px">Tự nhớ đáp án đúng và lý do trước khi xem.</p>`
          : html`<div class="drill-reveal${drill.noAnim ? ' is-instant' : ''}" style="margin-top:16px${drill.noAnim ? ';animation:none' : ''}">
            <hr style="margin:0 0 16px">
            <dl class="mistake__ans">
              ${m.chosen ? html`<dt>Trước đây bạn chọn</dt><dd class="${m.chosen === m.answer ? 'right' : 'wrong'}" lang="en">${m.chosen}</dd>` : ''}
              <dt>Đáp án đúng</dt><dd class="right" lang="en">${m.answer || '—'}</dd>
            </dl>
            ${whyR.text ? html`<div class="mistake__why" style="margin-top:12px"><b>Giải thích:</b> ${whyR.mine ? TA.markdown.render(whyR.text) : whyR.text}${whyR.mine ? mineChip : ''}</div>` : ''}
            ${(m.why || '').trim() ? html`<div class="mistake__why drill-old-why" style="margin-top:10px"><b>Lý do sai cũ của bạn:</b> ${m.why}</div>` : ''}
          </div>`}
      </section>

      ${!drill.revealed
        ? html`<button type="button" class="btn btn--primary btn--lg btn--block" style="margin-top:18px" data-drill-reveal data-autofocus>Hiện đáp án <kbd style="margin-left:8px">Space</kbd></button>`
        : html`<div class="grades grades--2">
            <button type="button" class="grade grade--danger" data-drill-grade="0"><b>Vẫn sai</b><small>đặt lại 0/2 ngày</small><kbd>1</kbd></button>
            <button type="button" class="grade grade--good" data-drill-grade="1" data-autofocus><b>Tôi làm đúng</b><small>${nextRightHint(m, today)}</small><kbd>2</kbd></button>
          </div>`}
      ${drillDots()}
    </div>`;
  }

  function drillDone(ctx) {
    const total = drill.results.length;
    const right = drill.results.filter((r) => r.correct).length;
    const mastered = drill.results.filter((r) => r.correct && r.mastered).length;
    const dayOne = drill.results.filter((r) => r.correct && !r.mastered).length;
    const sameDay = drill.results.filter((r) => r.correct && r.sameDay && !r.mastered).length;
    const needMore = total - right;
    const remaining = TA.exercises.mistakeDrillQueue(ctx.state, { ...drill.filter, limit: drill.limit });
    const notes = [];
    if (mastered) notes.push(`${mastered} câu vừa chốt Đã vững (2/2 ngày) và rời khỏi hàng đợi nóng.`);
    if (sameDay) notes.push(`${sameDay} câu đã đúng trước đó trong hôm nay — quay lại ngày khác để chốt 2/2.`);
    if (!remaining.length) notes.push('Không còn lỗi chưa sửa nào trong bộ lọc hiện tại.');

    return html`<div class="review-shell">
      <section class="flash${drill.noAnim ? ' flash--static is-instant' : ''} drill-summary" style="gap:18px${drill.noAnim ? ';animation:none' : ''}">
        <div class="empty__icon" style="width:56px;height:56px">${TA.icon('check')}</div>
        <h1 class="flash__prompt" style="font-family:var(--font-serif);font-size:2rem">Tổng kết lượt ôn xoáy</h1>
        <div class="stat-row" style="width:100%;max-width:560px;text-align:left">
          <div class="stat"><span class="stat__label">Đúng</span><span class="stat__value">${right}/${total}</span></div>
          <div class="stat"><span class="stat__label">Đã vững (2/2 ngày)</span><span class="stat__value">${mastered}</span></div>
          <div class="stat"><span class="stat__label">Đạt 1/2 ngày</span><span class="stat__value">${dayOne}</span></div>
          <div class="stat"><span class="stat__label">Cần ôn tiếp</span><span class="stat__value">${needMore}</span></div>
        </div>
        ${notes.length ? html`<p class="small subtle" style="max-width:50ch">${notes.join(' ')}</p>` : ''}
        <div class="row-wrap" style="justify-content:center">
          ${remaining.length ? html`<button type="button" class="btn btn--primary" data-drill-again data-autofocus>${TA.icon('repeat')}Ôn tiếp lượt mới (${remaining.length} lỗi)</button>` : ''}
          <button type="button" class="btn${remaining.length ? '' : ' btn--primary'}" data-drill-back${attr('data-autofocus', !remaining.length)}>Về Sổ lỗi sai</button>
        </div>
      </section>
    </div>`;
  }

  /**
   * Đường mở một lỗi: đề làm trong phòng thi (TA.exam.routeFor ra /exam/) có lần thi thì tới màn xem lại của lần câu đó sai, cuộn tới
   * đúng câu (#q-<id câu>); còn lại như TA.exam.routeFor.
   */
  function openRoute(m) {
    const route = TA.exam.routeFor(m.exercise);
    if (!route || !m.qid || !route.startsWith('/exam/')) return route;
    const at = TA.exam.attemptOfQuestion(m.exercise, m.qid);
    if (at < 0) return route;
    // Mã câu chỉ chữ, số, gạch: dùng làm neo cuộn (#q-…, id của thẻ câu ở màn xem lại); mã lạ thì chỉ mở màn xem lại
    return `${route}?view=review&at=${at}${/^[\w-]+$/.test(String(m.qid)) ? `#q-${m.qid}` : ''}`;
  }

  function listView(ctx) {
    const state = ctx.state;
    const { view = 'open', type = '', scope = '', ex: exId = '', confident = '', undrilled = '', n = '' } = ctx.query || {};
    const exOnly = exId ? TA.exercises.get(state, exId) : null;
    const isUndrilled = undrilled === '1';
    const shown = Math.max(PAGE, Number(n) || PAGE);
    const all = TA.exercises.allMistakes(state);
    // Lỗi đã huỷ vì đáp án đổi (voided) không tính vào số lỗi, chỉ hiện ở “Tất cả”
    let list = view === 'all' ? TA.exercises.allMistakes(state, { voided: true }) : all;
    if (view === 'open') list = list.filter((m) => !m.fixed);
    if (view === 'fixed') list = list.filter((m) => m.fixed);
    if (type) list = list.filter((m) => m.errorType === type);
    // m.scope = Part của câu hỏi; lọc theo phạm vi của bài (L, R, mix…) vẫn được
    if (scope) list = list.filter((m) => m.scope === scope || String(m.exercise.scope) === scope);
    if (exId) list = list.filter((m) => m.exercise.id === exId);
    if (confident) list = list.filter((m) => m.confident);
    if (isUndrilled) list = list.filter((m) => !(Number(m.drillCount) > 0));
    // Lỗi “rất chắc mà sai” chưa sửa lên đầu, sau đó mới nhất trước
    const rank = (m) => (m.confident && !m.fixed ? 0 : 1);
    list = [...list].sort((a, b) => rank(a) - rank(b) || TA.exercises.doneKey(b.exercise).localeCompare(TA.exercises.doneKey(a.exercise)));

    const open = all.filter((m) => !m.fixed);
    const drillAvail = TA.exercises.mistakeDrillQueue(state, {
      type, scope, exId, confident: !!confident, undrilled: isUndrilled, limit: null,
    }).length;
    const byType = T.ERROR_TYPES.map((t) => ({ t, n: open.filter((m) => m.errorType === t.id).length }));
    const noType = open.length - byType.reduce((a, x) => a + x.n, 0);   // lỗi chưa chọn loại: có dòng riêng để tổng khớp số trên đầu thẻ
    const maxN = Math.max(1, noType, ...byType.map((x) => x.n));
    const confOpen = open.filter((m) => m.confident).length;
    const cardIds = new Set(state.vocab.map((v) => v.id));
    const staleOf = new Map(); // staleCount theo bài, tính một lần
    const stale = (ex) => { if (!staleOf.has(ex.id)) staleOf.set(ex.id, TA.exercises.staleCount(ex) > 0); return staleOf.get(ex.id); };
    const page = list.slice(0, shown);

    return html`
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Sổ lỗi sai</h1>
          <p class="page-lede">Làm lại từng lỗi cho đến khi đúng, hoặc chuyển thành thẻ ôn.</p>
        </div>
        <div class="page-actions">
          <button type="button" class="btn btn--primary" data-drill="5"${attr('disabled', !drillAvail)} title="${drillAvail ? `Ôn xoáy theo bộ lọc hiện tại (${drillAvail} lỗi chưa sửa)` : 'Không có lỗi chưa sửa phù hợp bộ lọc'}">
            ${TA.icon('bolt')}${drillAvail === 0 ? 'Ôn xoáy lỗi' : drillAvail < 5 ? `Ôn xoáy ${drillAvail} lỗi` : 'Ôn xoáy 5 lỗi'}
          </button>
          ${drillAvail > 5 ? html`<button type="button" class="btn" data-drill="10" title="Ôn xoáy theo bộ lọc hiện tại (${drillAvail} lỗi chưa sửa)">
            ${TA.icon('repeat')}Ôn ${Math.min(10, drillAvail)} lỗi
          </button>` : ''}
        </div>
      </header>

      <div class="grid-12" style="margin-bottom:26px">
        <section class="span-7 card">
          <div class="card__head"><h2 class="card__title">Lỗi chưa sửa theo loại</h2><span class="card__hint">${open.length} lỗi</span></div>
          ${open.length ? html`<div class="bars">${byType.map(({ t, n }) => html`
            <button type="button" class="bar-row" data-type="${t.id}" title="${t.hint}" aria-pressed="${type === t.id}">
              <span class="bar-row__label">${t.label}</span>
              <span class="bar-row__track"><span class="bar-row__fill" style="--pct:${(n / maxN).toFixed(4)};background:var(--accent)"></span></span>
              <span class="bar-row__value">${n}</span>
            </button>`)}${noType ? html`
            <div class="bar-row" title="Lỗi chưa chọn loại. Bấm Sửa ở từng lỗi để chọn, Nhịp sẽ gợi ý đúng chỗ yếu hơn.">
              <span class="bar-row__label">Khác, chưa chọn loại</span>
              <span class="bar-row__track"><span class="bar-row__fill" style="--pct:${(noType / maxN).toFixed(4)};background:var(--ink-3)"></span></span>
              <span class="bar-row__value">${noType}</span>
            </div>` : ''}</div>` : html`<p class="small muted">${all.length ? 'Không còn lỗi nào chưa sửa.' : 'Chưa có gì để phân loại. Lỗi ghi lại từ bài làm sẽ hiện ở đây.'}</p>`}
        </section>
        <section class="span-5 card stack">
          <div class="stat-row">
            <div class="stat"><span class="stat__label">Tổng số lỗi đã ghi</span><span class="stat__value">${all.length}</span></div>
            <div class="stat"><span class="stat__label">Đã sửa</span><span class="stat__value">${all.length - open.length}</span></div>
          </div>
          ${confOpen ? html`<a class="callout callout--warn" href="#/mistakes?confident=1" style="text-decoration:none">${TA.icon('flag')}<div><strong>${confOpen} lỗi “rất chắc mà vẫn sai”.</strong> Sửa những lỗi này đem lại hiệu quả cao nhất: bạn sẽ nhớ đáp án đúng rất lâu.</div></a>` : ''}
        </section>
      </div>

      <div class="toolbar">
        <div class="segmented" role="group" aria-label="Hiển thị">
          ${[['open', 'Chưa sửa'], ['all', 'Tất cả'], ['fixed', 'Đã sửa']].map(([id, lb]) => html`<button type="button" data-view="${id}" aria-pressed="${view === id}">${lb}</button>`)}
        </div>
        <label class="sr-only" for="m-type">Loại lỗi</label>
        <select id="m-type" class="input input--sm" style="width:auto" data-filter="type"><option value="">Mọi loại lỗi</option>${T.ERROR_TYPES.map((t) => html`<option value="${t.id}"${attr('selected', type === t.id)}>${t.label}</option>`)}</select>
        <label class="sr-only" for="m-scope">Part</label>
        <select id="m-scope" class="input input--sm" style="width:auto" data-filter="scope"><option value="">Mọi Part</option>${T.SCOPES.map((s) => html`<option value="${s.id}"${attr('selected', scope === s.id)}>${s.label}</option>`)}</select>
        <label class="check"><input type="checkbox" data-confident${attr('checked', !!confident)}> Chỉ lỗi rất chắc mà sai</label>
        <label class="check"><input type="checkbox" data-undrilled${attr('checked', isUndrilled)}> Chưa ôn lại</label>
        ${exId ? html`<span class="chip chip--accent" data-ex-filter>${TA.icon('clipboard')}Chỉ lỗi của đề: ${exOnly ? exOnly.title : 'đề đã xoá'}
          <button type="button" class="link-btn" data-clear-ex aria-label="Bỏ lọc theo đề, xem lỗi của mọi bài">${TA.icon('x')}</button></span>` : ''}
      </div>

      ${!all.length ? V.empty({ icon: 'flag', title: 'Chưa có lỗi nào', text: 'Làm một bài tập hoặc đề thi, câu sai sẽ tự vào đây kèm đáp án đúng.', actions: html`<a class="btn btn--primary" href="#/de-sach">Đến Đề & sách</a>` })
        : !list.length ? V.empty({ icon: 'check', title: 'Không có lỗi phù hợp bộ lọc' })
        : html`<div class="stack">${page.map((m) => {
          const et = T.errorType(m.errorType);
          // Đáp án của bài đã đổi mà chưa chấm lại: lỗi này có thể không còn là lỗi
          const isStale = !m.fixed && !!m.qid && stale(m.exercise);
          // "Mở bài": đề thi thử mở đúng câu đó ở màn xem lại của lần thi câu ấy sai, bài khác làm từng câu (TA.exam.routeFor)
          const route = openRoute(m);
          const whyL = whyOfMistake(m.exercise, m);
          const streak = Number(m.drillStreak) || 0;
          const drillCount = Number(m.drillCount) || 0;
          return html`<article class="mistake${m.fixed ? ' is-fixed' : ''}">
            <div class="mistake__head">
              ${V.scopeChip(m.scope)}
              <span class="chip">${et?.label || 'Khác'}</span>
              ${m.voided ? html`<span class="chip" title="Theo đáp án hiện tại, lựa chọn của bạn không bị tính là sai">${TA.icon('info')}Đáp án đã đổi</span>`
                : html`${m.confident ? html`<span class="chip chip--warn" title="Lúc làm bạn rất chắc chắn">${TA.icon('flag')}Rất chắc mà sai</span>` : ''}
              ${!m.fixed && streak === 1 ? html`<span class="chip chip--info" title="Đúng thêm 1 ngày khác để tự chốt đã vững">${TA.icon('repeat')}Đúng 1/2 ngày</span>` : ''}
              ${m.fixed ? html`<span class="chip chip--accent" title="${m.fixedAt ? `Đã sửa ngày ${new Date(m.fixedAt).toLocaleDateString('vi-VN')}` : 'Đã đánh dấu đã sửa'}">${TA.icon('check')}Đã sửa</span>` : ''}`}
              <span class="spacer"></span>
              <span class="mistake__source" style="min-width:0;overflow-wrap:anywhere">${m.exercise.title} · ${U.fmtDate(TA.exercises.doneDay(m.exercise), 'short')}${!m.fixed && drillCount > 0 && streak !== 1 ? ` · Đã ôn ${drillCount} lần` : ''}</span>
            </div>
            ${m.q ? html`<div class="mistake__q" lang="en">${m.q}</div>` : ''}
            <dl class="mistake__ans">
              ${m.chosen ? html`<dt>Bạn chọn</dt><dd class="${m.chosen === m.answer ? 'right' : 'wrong'}" lang="en">${m.chosen}</dd>` : ''}
              <dt>Đáp án đúng</dt><dd class="right" lang="en">${m.answer || '—'}</dd>
            </dl>
            ${isStale ? html`<div class="mistake__why muted">Đáp án của bài đã đổi. Mở bài và bấm “Chấm lại theo đáp án mới” để cập nhật lỗi này.</div>` : ''}
            ${whyL.text ? html`<div class="mistake__why"><b>${whyL.mine ? 'Giải thích:' : 'Giải thích của đề:'}</b> ${whyL.mine ? TA.markdown.render(whyL.text) : whyL.text}${whyL.mine ? mineChip : ''}</div>` : ''}
            ${m.why ? html`<div class="mistake__why"><b>${whyL.text ? 'Lý do của bạn:' : 'Vì sao:'}</b> ${m.why}</div>`
              : m.voided ? '' : html`<div class="mistake__why muted">Chưa có lý do của bạn. Tự viết vì sao sai bằng lời của mình giúp nhớ lâu hơn. <button type="button" class="link-btn" data-edit="${m.exercise.id}">Viết lý do</button></div>`}
            <div class="mistake__actions">
              ${m.voided ? '' : html`<button type="button" class="btn btn--sm" data-fix="${m.exercise.id}|${m.id}">${TA.icon(m.fixed ? 'undo' : 'check')}${m.fixed ? 'Đánh dấu chưa sửa' : 'Đã làm lại đúng'}</button>`}
              ${m.cardId && cardIds.has(m.cardId)
                ? html`<span class="chip chip--accent">${TA.icon('cards')}Đã có thẻ ôn</span>`
                : m.voided ? '' : html`<button type="button" class="btn btn--sm" data-card="${m.exercise.id}|${m.id}">${TA.icon('cards')}Tạo thẻ ôn</button>`}
              ${route ? html`<a class="btn btn--sm btn--ghost" href="#${route}">${TA.icon('play')}Mở bài</a>` : ''}
              <button type="button" class="btn btn--sm btn--ghost" data-edit="${m.exercise.id}">${TA.icon('pen')}Sửa</button>
            </div>
          </article>`;
        })}</div>
        ${list.length > page.length ? html`<div class="row-wrap" style="justify-content:center;margin-top:18px">
          <button type="button" class="btn" data-more>Xem thêm ${Math.min(PAGE, list.length - page.length)} lỗi</button>
          <span class="small muted">Đang hiện ${page.length}/${list.length}</span></div>` : ''}`}`;
  }

  TA.registry.page({
    id: 'mistakes', path: '/mistakes', title: 'Sổ lỗi sai',
    nav: { section: 'luyen', label: 'Sổ lỗi sai', icon: 'flag', order: 60, keywords: 'loi sai on xoay',
      badge: (state) => TA.exercises.allMistakes(state).filter((m) => !m.fixed).length },
    focus: () => !!drill && drill.phase === 'q',
    render(ctx) {
      if (drill && drill.phase === 'q') {
        while (drill.idx < drill.items.length && !resolveItem(ctx.state, drill.items[drill.idx])) {
          drill.idx += 1;
          resetQuestionState();
        }
        if (drill.idx >= drill.items.length) {
          if (drill.results.length) {
            drill.phase = 'done';
            drill.seconds = Math.round((Date.now() - drill.startedAt) / 1000);
          } else {
            drill = null;
          }
        }
      }
      if (!drill) return listView(ctx);
      if (drill.phase === 'done') return drillDone(ctx);
      const item = resolveItem(ctx.state, drill.items[drill.idx]);
      if (!item) { drill = null; return listView(ctx); }
      return isMcq(item.q) ? drillMcq(item) : drillRecall(item);
    },
    mount(root, ctx) {
      // ---------- Sự kiện màn hình Sổ lỗi sai ----------
      ctx.on('click', '[data-view]', (e, b) => ctx.setQuery({ view: b.dataset.view, n: '' }));
      ctx.on('click', '[data-more]', () => ctx.setQuery({ n: String(Math.max(PAGE, Number(ctx.query.n) || PAGE) + PAGE) }));
      ctx.on('click', '[data-type]', (e, b) => ctx.setQuery({ type: ctx.query.type === b.dataset.type ? '' : b.dataset.type, view: 'open', n: '' }));
      ctx.on('change', '[data-filter]', (e, el) => ctx.setQuery({ [el.dataset.filter]: el.value, n: '' }));
      ctx.on('change', '[data-confident]', (e, el) => ctx.setQuery({ confident: el.checked ? '1' : '', n: '' }));
      ctx.on('click', '[data-clear-ex]', () => ctx.setQuery({ ex: '', n: '' }));
      ctx.on('change', '[data-undrilled]', (e, el) => ctx.setQuery({ undrilled: el.checked ? '1' : '', n: '' }));
      ctx.on('click', '[data-drill]', (e, b) => startDrill(ctx, Number(b.dataset.drill) || 5));
      ctx.on('click', '[data-fix]', (e, b) => {
        const [exId, mId] = b.dataset.fix.split('|');
        TA.store.update((s) => {
          const m = TA.exercises.get(s, exId)?.mistakes.find((x) => x.id === mId);
          if (m) {
            m.fixed = !m.fixed;
            m.fixedAt = m.fixed ? new Date().toISOString() : null;
            if (!m.fixed && (Number(m.drillStreak) || 0) >= 2) m.drillStreak = 0;
          }
        });
      });
      ctx.on('click', '[data-card]', (e, b) => {
        const [exId, mId] = b.dataset.card.split('|');
        let card;
        TA.store.update((s) => { card = TA.exercises.mistakeToCard(s, exId, mId); });
        // Lỗi chưa ghi đáp án đúng: mặt sau trống nên thẻ chưa vào lịch ôn, đừng báo như đã xong
        if (card && !String(card.meaning || '').trim()) {
          TA.ui.toast('Đã tạo thẻ, nhưng lỗi này chưa có đáp án đúng nên thẻ chưa vào lịch ôn.', { type: 'info', timeout: 9000, action: { label: 'Điền đáp án', run: () => TA.forms.vocab({ card }) } });
          return;
        }
        if (TA.ui && TA.ui.toast) TA.ui.toast(card ? 'Đã tạo thẻ ôn từ lỗi này' : 'Lỗi này đã có thẻ ôn', { type: card ? 'ok' : 'info' });
      });
      ctx.on('click', '[data-edit]', (e, b) => {
        const ex = TA.exercises.get(ctx.state, b.dataset.edit);
        if (ex) TA.forms.exercise({ ex });
      });

      // Báo rõ lỗi audio thay vì để nút nghe im lặng
      root.querySelectorAll('audio[data-keep]').forEach((a) => {
        const onErr = () => {
          if (!a.parentElement || a.parentElement.querySelector('.audio-err')) return;
          const p = document.createElement('p');
          p.className = 'small audio-err';
          p.setAttribute('role', 'alert');
          p.textContent = 'Không tải được tệp âm thanh. Kiểm tra tệp đính kèm của bài hoặc thử lại sau.';
          a.insertAdjacentElement('afterend', p);
        };
        a.addEventListener('error', onErr);
        ctx.cleanup(() => a.removeEventListener('error', onErr));
      });

      // ---------- Sự kiện Mistake Drill ----------
      const exitDrill = () => {
        if (drill && drill.results.length) {
          drill.phase = 'done';
          drill.seconds = Math.round((Date.now() - drill.startedAt) / 1000);
        } else {
          drill = null;
        }
        ctx.rerender();
      };
      ctx.guard(() => (drill && drill.phase === 'q' ? {
        title: 'Rời phiên ôn xoáy?',
        message: 'Bạn đang ôn xoáy lỗi sai. Các câu đã trả lời đã được lưu; rời trang sẽ kết thúc lượt này.',
        confirmLabel: 'Rời trang', danger: false,
      } : false));
      ctx.on('click', '[data-drill-exit]', () => exitDrill());
      ctx.on('click', '[data-drill-back]', () => { drill = null; ctx.rerender(); });
      ctx.on('click', '[data-drill-again]', () => {
        if (!drill) return;
        startDrill(ctx, drill.limit, drill.filter);
      });

      if (!drill || drill.phase !== 'q') return;

      const keepMedia = () => {
        const keep = {};
        root.querySelectorAll('[data-keep]').forEach((el) => {
          keep[el.dataset.keep] = el.tagName === 'AUDIO' ? { t: el.currentTime, playing: !el.paused && !el.ended } : { top: el.scrollTop };
        });
        drill.keep = keep;
      };

      // Khôi phục audio & cuộn đoạn văn sau khi chấm câu MCQ
      if (drill.keep) {
        const keep = drill.keep;
        drill.keep = null;
        root.querySelectorAll('[data-keep]').forEach((el) => {
          const k = keep[el.dataset.keep];
          if (!k) return;
          if (el.tagName !== 'AUDIO') { el.scrollTop = k.top; return; }
          if (k.t) {
            if (el.readyState >= 1) el.currentTime = k.t;
            else el.addEventListener('loadedmetadata', () => { try { el.currentTime = k.t; } catch { /* bỏ qua */ } }, { once: true });
          }
          if (k.playing) el.play().catch(() => {});
        });
      }

      const pick = (i) => {
        if (!drill || drill.checked || drill.phase !== 'q') return;
        drill.chosen = i;
        root.querySelectorAll('[data-drill-opt]').forEach((b) => {
          b.setAttribute('aria-checked', String(Number(b.dataset.drillOpt) === i));
        });
        const btn = root.querySelector('[data-drill-check]');
        if (btn) btn.disabled = false;
      };

      const setConf = (on) => {
        if (!drill || drill.checked || drill.phase !== 'q') return;
        drill.confident = !!on;
        const cb = root.querySelector('[data-drill-confident]');
        if (cb) cb.checked = !!on;
      };

      const recordAnswer = (ref, correct) => {
        let res = null;
        TA.store.update((s) => {
          res = TA.exercises.recordMistakeDrill(s, ref.exId, ref.mId, { correct });
        }, { quiet: true });
        const entry = {
          exId: ref.exId,
          mId: ref.mId,
          correct: !!correct,
          sameDay: !!(res && res.sameDay),
          mastered: !!(res && res.mastered),
          streak: res ? res.streak : 0,
        };
        drill.results.push(entry);
        drill.byIdx[drill.idx] = entry;
        return { res, entry };
      };

      const checkMcq = (fromKey = false) => {
        if (!drill || drill.checked || drill.phase !== 'q' || drill.chosen == null) return;
        const ref = drill.items[drill.idx];
        const item = resolveItem(ctx.state, ref);
        if (!item || !isMcq(item.q)) return;
        const ansIdx = TA.exercises.keyIdx(item.q);
        const correct = drill.chosen === ansIdx;
        const { res, entry } = recordAnswer(ref, correct);
        drill.checked = true;
        drill.lastOutcome = entry;
        drill.noAnim = !!fromKey;
        keepMedia();
        if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-drill-opt]')) {
          document.activeElement.blur();
        }
        ctx.rerender();
        const st = streakStatus(res, correct);
        announce(`${correct ? 'Chính xác' : `Chưa đúng, đáp án là ${TA.exercises.optLabel(item.q, ansIdx)}`}. ${st.text}`);
      };

      const advance = (fromKey = false) => {
        if (!drill || drill.phase !== 'q') return;
        drill.noAnim = !!fromKey;
        resetQuestionState();
        if (drill.idx + 1 >= drill.items.length) {
          drill.phase = 'done';
          drill.seconds = Math.round((Date.now() - drill.startedAt) / 1000);
          ctx.rerender();
          const right = drill.results.filter((r) => r.correct).length;
          announce(`Tổng kết lượt ôn xoáy: đúng ${right}/${drill.results.length} câu`);
          return;
        }
        drill.idx += 1;
        keepMedia();
        ctx.rerender();
      };

      const reveal = (fromKey = false) => {
        if (!drill || drill.phase !== 'q' || drill.revealed) return;
        drill.revealed = true;
        drill.noAnim = !!fromKey;
        ctx.rerender();
        const item = resolveItem(ctx.state, drill.items[drill.idx]);
        if (item) announce(`Đáp án đúng: ${item.m.answer || 'chưa có'}`);
      };

      const gradeSelf = (correct, fromKey = false) => {
        if (!drill || drill.phase !== 'q' || !drill.revealed) return;
        const ref = drill.items[drill.idx];
        const { res } = recordAnswer(ref, correct);
        const st = streakStatus(res, correct);
        if (res && res.mastered && TA.ui && TA.ui.toast) TA.ui.toast('Đã vững 2/2 ngày!', { type: 'ok' });
        announce(st.text);
        advance(fromKey);
      };

      const repeatClick = (e) => !!e && e.detail > 1;
      ctx.on('click', '[data-drill-opt]', (e, b) => pick(Number(b.dataset.drillOpt)));
      ctx.on('change', '[data-drill-confident]', (e, cb) => setConf(cb.checked));
      ctx.on('click', '[data-drill-check]', (e) => { if (!repeatClick(e)) checkMcq(!e.detail); });
      ctx.on('click', '[data-drill-next]', (e) => { if (!repeatClick(e)) advance(!e.detail); });
      ctx.on('click', '[data-drill-reveal]', (e) => { if (!repeatClick(e)) reveal(!e.detail); });
      ctx.on('click', '[data-drill-grade]', (e, b) => { if (!repeatClick(e)) gradeSelf(b.dataset.drillGrade === '1', !e.detail); });

      const onKey = (e) => {
        if (!drill || drill.phase !== 'q') return;
        if (!e.target || typeof e.target.closest !== 'function') return;
        if (e.target.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector('.panel, .dialog[open], .palette')) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          exitDrill();
          return;
        }
        const item = resolveItem(ctx.state, drill.items[drill.idx]);
        if (!item) return;

        if (e.repeat && (e.key === 'Enter' || e.key === '1' || e.key === '2')) { e.preventDefault(); return; }
        if (isMcq(item.q)) {
          if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('a, button, summary')) {
            const opt = e.target.closest('[data-drill-opt]');
            if (!(e.key === 'Enter' && opt && !drill.checked && drill.chosen === Number(opt.dataset.drillOpt))) return;
          }
          if (e.key === ' ' && e.target.closest('input[type="checkbox"]')) return;
          const k = e.key.toUpperCase();
          const n = optionCount(item.q);
          let i = LETTERS.indexOf(k);
          if (i < 0 && /^[1-4]$/.test(k)) i = Number(k) - 1;
          if (k === 'S' && !drill.checked) { e.preventDefault(); setConf(!drill.confident); return; }
          if (!drill.checked && i >= 0 && i < n) { e.preventDefault(); pick(i); return; }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (drill.checked) advance(true);
            else checkMcq(true);
          }
          return;
        }

        // Chế độ Thẻ tự nhớ (lỗi ghi tay)
        if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('a, button, summary')) return;
        if (!drill.revealed) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); reveal(true); }
          return;
        }
        if (e.key === '1') { e.preventDefault(); gradeSelf(false, true); return; }
        if (e.key === '2') { e.preventDefault(); gradeSelf(true, true); }
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    },
    unmount() {
      drill = null;
    },
  });
})(window.TA);
