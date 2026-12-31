/** Phòng làm bài câu hỏi (#/quiz/:exerciseId): tự lưu lượt dở vào e.quizRun, chấm lại và đồng bộ sổ lỗi sai. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const LETTERS = ['A', 'B', 'C', 'D'];

  let quiz = null;

  const announce = (text) => TA.ui.announce && TA.ui.announce(text);

  function optionCount(q) {
    if (Array.isArray(q.options) && q.options.length) return q.options.length;
    return q.choices || 4;
  }

  // Chấm theo đáp án hiện tại và sổ lỗi sai: dùng chung với danh sách bài, màn thi và thông báo khi khởi động (TA.exercises)
  const { qById, keyIdx, gradeOf, staleCount, optLabel, mistakeLabel, applyMistakes, scoreOf } = TA.exercises;
  const qNo = (ex, q) => q.no ?? ex.questions.indexOf(q) + 1;

  // Id các câu mà lần chấm gần nhất vẫn sai (tính cả các lần làm lại)
  function wrongIds(ex) {
    const st = {};
    for (const a of ex.attempts || []) for (const [id, r] of Object.entries(a.answers || {})) if (r.correct != null) st[id] = r.correct;
    return ex.questions.filter((q) => st[q.id] === false).map((q) => q.id);
  }

  function begin(ex, { retry = false, predicted = null } = {}) {
    const order = retry ? wrongIds(ex) : ex.questions.map((q) => q.id);
    if (retry && !order.length) { TA.ui.toast('Không có câu sai để làm lại', { type: 'info' }); return false; }
    quiz = { exId: ex.id, order, idx: 0, answers: {}, checked: false, startedAt: Date.now(), predicted, retry, phase: 'q' };
    saveRun(true);
    return true;
  }

  // ---------- Lượt làm dở: lưu vào bài (e.quizRun, cùng mẫu examRun của phòng thi) sau mỗi thao tác ----------
  function saveRun(fresh = false) {
    if (!quiz || quiz.phase !== 'q') return;
    // Nhận các câu cửa sổ khác đã trả lời mà cửa sổ này chưa làm
    const old = fresh ? null : (TA.exercises.get(TA.store.get(), quiz.exId) || {}).quizRun;
    if (old && !!old.retry === !!quiz.retry) for (const [id, a] of Object.entries(old.answers || {})) if (!(id in quiz.answers) && quiz.order.includes(id)) quiz.answers[id] = a;
    const snapshot = {
      v: 1, order: quiz.order, idx: quiz.idx, answers: quiz.answers, checked: !!quiz.checked,
      pending: quiz.pending || null, startedAt: quiz.startedAt, predicted: quiz.predicted ?? null,
      retry: !!quiz.retry, savedAt: new Date().toISOString(),
    };
    TA.store.update((s) => {
      const e = TA.exercises.get(s, quiz.exId);
      if (e) e.quizRun = snapshot;
    }, { quiet: true });
  }

  // Bản của cửa sổ khác thiếu câu mình đã trả lời thì gửi bù
  if (TA.bus) TA.bus.on('store:change', (p) => {
    if (!p || p.reason !== 'external' || !quiz || quiz.phase !== 'q') return;
    const r = (TA.exercises.get(TA.store.get(), quiz.exId) || {}).quizRun;
    if (r && !!r.retry === !!quiz.retry && Object.keys(quiz.answers).some((id) => !(id in (r.answers || {})))) saveRun();
  });

  function clearRun(exId) {
    TA.store.update((s) => {
      const e = TA.exercises.get(s, exId);
      if (e && e.quizRun) delete e.quizRun;
    }, { quiet: true });
  }

  function finish() {
    const secs = Math.round((Date.now() - quiz.startedAt) / 1000);
    const sc = scoreOf(quiz.answers);
    const attempt = { at: new Date().toISOString(), answers: quiz.answers, correct: sc.correct, total: sc.total, seconds: secs, retry: quiz.retry, predicted: quiz.predicted };

    TA.store.update((s) => {
      const e = TA.exercises.get(s, quiz.exId);
      if (!e) return;
      if (e.quizRun) delete e.quizRun; // lượt dở đã thành lượt chính thức
      e.attempts = [...(e.attempts || []), attempt];
      if (!quiz.retry) {
        Object.assign(e, {
          status: 'done', correct: sc.correct, total: sc.total || null,
          minutes: Math.max(1, Math.round(secs / 60)),
          predicted: quiz.predicted ?? e.predicted,
          date: e.date > U.todayISO() ? U.todayISO() : e.date,
          doneAt: U.todayISO(),
        });
        // Đề thi thử: điểm ước tính như khi nộp trong phòng thi (tắt ước tính, đề một phần: không ghi)
        if (e.kind === 'mock' && TA.exam) TA.exam.recordEstimate(s, e, attempt);
      }
      applyMistakes(s, e, quiz.answers);
    }, { quiet: true });
    quiz.phase = 'done';
    quiz.result = attempt;
  }

  /**
   * Chấm lại lần làm chính gần nhất (và các lần làm lại sau nó) theo đáp án hiện tại (TA.exercises.regrade);
   * lần làm chính là lần thi trong phòng thi thì điểm quy đổi ước tính được tính lại theo số câu đúng mới.
   */
  function regrade(exId) {
    let main = null;
    TA.store.update((s) => {
      main = TA.exercises.regrade(s, exId);
      const e = main && TA.exercises.get(s, exId);
      if (e && TA.exam) TA.exam.rescore(s, e);
    }, { quiet: true });
    return main;
  }

  // ---------- Màn hình ----------
  /** Giải thích và lời thoại của câu đã có đáp án (lịch sử, tổng kết câu sai): lời giải theo bản sửa của người học nếu có (TA.exam.explainOf), lời thoại mở sẵn. */
  function whyBlocks(ex, q, cls) {
    const why = TA.exam ? TA.exam.explainOf(ex, q) : { text: q.explain || '', mine: false };
    return html`${why.text ? html`<div class="${cls} prose small" data-sel-ctx>${TA.markdown.render(why.text)}${why.mine ? html` <span class="chip" data-explain-mine>Bạn sửa</span>` : ''}</div>` : ''}
      ${q.transcript ? html`<details class="quiz-script" open><summary class="link-btn" style="cursor:pointer">Lời thoại</summary><div class="prose small" lang="en" data-sel-ctx style="margin-top:8px">${TA.markdown.render(q.transcript)}</div></details>` : ''}`;
  }

  function attemptRow(ex, a) {
    const rows = Object.entries(a.answers || {}).map(([qid, x]) => ({ q: qById(ex, qid), x })).filter((r) => r.q);
    const wrong = rows.filter((r) => r.x.correct === false);
    const open = rows.filter((r) => r.x.correct == null).length;
    const meta = [
      a.seconds ? `${Math.max(1, Math.round(a.seconds / 60))} phút` : '',
      a.predicted != null ? `dự đoán ${a.predicted}%` : '',
      open ? `${open} câu chưa chấm` : '',
    ].filter(Boolean).join(' · ');
    return html`<div class="list-item" style="display:block;padding:9px 0">
      <div style="display:flex;align-items:center;gap:var(--sp-3)">
        <div class="list-item__main"><div class="small">${a.paper ? `${U.fmtDate(a.at, 'numeric')} · trên giấy` : U.fmtDateTime(a.at)}${a.retry ? ' · làm lại câu sai' : ''}</div>
        ${meta ? html`<div class="list-item__meta">${meta}</div>` : ''}</div>
        <b class="num">${a.total ? `${a.correct}/${a.total}` : '–'}</b>
      </div>
      ${wrong.length && ex.examRun ? html`<p class="xs muted" style="margin-top:6px" data-sealed>Nộp bài thi đang làm dở trước khi xem lại các câu sai.</p>`
      : wrong.length ? html`<details style="margin-top:6px">
        <summary class="link-btn" style="cursor:pointer">Xem ${wrong.length} câu sai</summary>
        <dl class="mistake__ans" style="margin-top:8px">${wrong.map(({ q, x }) => html`<dt>Câu ${qNo(ex, q)}</dt>
          <dd>chọn <span class="wrong">${optLabel(q, x.chosen)}</span> · đúng <span class="right">${optLabel(q, keyIdx(q)) || 'chưa có đáp án'}</span>${keyIdx(q) >= 0 ? whyBlocks(ex, q, 'mistake__why') : ''}</dd>`)}</dl>
      </details>` : ''}
    </div>`;
  }

  /** Bài của phiên học đầu (TA.firstSession), chưa làm xong lần nào: bỏ màn giới thiệu, vào thẳng câu hỏi hay câu đang dở. */
  const firstRun = (ex) => ex.firstSession === true && !(ex.attempts || []).length && (!quiz || quiz.exId !== ex.id);

  function intro(ex, state, run) {
    const n = ex.questions.length;
    const keyed = ex.questions.filter((q) => q.answer).length;
    const suggested = ex.questions.filter((q) => q.answer && q.answerSource === 'tro-ly').length;
    const attempts = ex.attempts || [];
    const wrongLast = wrongIds(ex).length;
    const stale = staleCount(ex);
    const ses = ex.sessionId ? TA.sessions.get(state, ex.sessionId) : null;
    return html`
      <nav class="crumbs">${ses ? html`<a href="#/session/${ses.id}?tab=exercises">${TA.sessions.label(state, ses)}</a>${TA.icon('chevron-right')}` : html`<a href="#/de-sach">Đề & sách</a>${TA.icon('chevron-right')}`}<span>Làm bài</span></nav>
      <div class="grid-12" style="margin-top:18px">
        <section class="span-7 card card--roomy">
          <div class="row-wrap">${V.scopeChip(ex.scope)}<span class="chip">${TA.toeic.kind(ex.kind)?.label || ''}</span>${V.originChip ? V.originChip(ex) : ''}${ex.dueDate ? html`<span class="chip chip--outline">Hạn ${U.fmtDate(ex.dueDate, 'dow-short')}</span>` : ''}</div>
          <h1 class="page-title" style="margin:14px 0 10px">${ex.title}</h1>
          <p class="subtle">${n} câu${keyed < n ? ` · ${n - keyed} câu chưa có đáp án (sẽ không chấm)` : ''}</p>
          ${suggested ? html`<div style="margin-top:12px">${V.callout(html`<strong>${suggested} câu có đáp án do trợ lý đề xuất</strong>, không phải đáp án của giáo viên. Hãy đối chiếu khi chữa bài.`, { icon: 'info', tone: 'warn' })}</div>` : ''}
          ${stale ? html`<div style="margin-top:16px">${V.callout(html`Đáp án đã thay đổi ở ${stale} câu bạn làm lần trước.
            <div style="margin-top:10px"><button class="btn btn--sm" type="button" data-action="regrade">${TA.icon('check')}Chấm lại theo đáp án mới</button></div>`, { icon: 'info' })}</div>` : ''}
          ${ex.instructions ? html`<div class="prose" style="margin-top:18px">${TA.markdown.render(ex.instructions)}</div>` : ''}
          ${run ? html`<div style="margin-top:16px">${V.callout(html`<strong>Bạn có lượt làm dở</strong> từ ${U.fmtDateTime(run.savedAt || run.startedAt || Date.now())} — đã trả lời ${Object.keys(run.answers || {}).length}/${(run.order || []).length} câu.
            <div class="row-wrap" style="margin-top:10px">
              <button class="btn btn--sm btn--primary" type="button" data-action="resume">${TA.icon('play')}Tiếp tục lượt dở</button>
              <button class="btn btn--sm" type="button" data-action="discard-run">Bỏ lượt dở</button>
            </div>`, { icon: 'info' })}</div>` : ''}
          <hr>
          <form class="stack" data-start novalidate>
            <label class="field" style="max-width:320px">
              <span class="field__label">Trước khi làm: bạn dự đoán mình đúng bao nhiêu %?</span>
              <input class="input" type="number" name="predicted" min="0" max="100" step="5" placeholder="vd. 75" data-autofocus>
              <span class="field__hint">Không bắt buộc. So sánh với kết quả thật giúp bạn tự đánh giá sát hơn.</span>
            </label>
            <div class="row-wrap">
              <button class="btn btn--primary btn--lg" type="submit">${TA.icon('play')}${attempts.length ? 'Làm lại từ đầu' : 'Bắt đầu'}</button>
              ${wrongLast ? html`<button class="btn btn--lg" type="button" data-action="retry">${TA.icon('undo')}Chỉ làm lại ${wrongLast} câu sai</button>` : ''}
            </div>
          </form>
        </section>
        <aside class="span-5 stack">
          <section class="card">
            <div class="card__head"><h2 class="card__title">Các lần làm</h2>${attempts.length ? html`<span class="card__hint">${attempts.length} lần</span>` : ''}</div>
            ${attempts.length ? html`<div class="list">${[...attempts].reverse().map((a) => attemptRow(ex, a))}</div>` : html`<p class="small muted">Chưa làm lần nào.</p>`}
          </section>
          ${V.callout(html`Mẹo: nếu phân vân giữa hai đáp án, đừng bật “Mình chắc chắn”. Câu sai khi bạn <strong>rất chắc chắn</strong> sẽ được gắn cờ; sửa những lỗi này mang lại hiệu quả học cao (Metcalfe, 2017).`, { icon: 'flag' })}
        </aside>
      </div>`;
  }

  function quizNoteBlock(ex, q, state) {
    if (!TA.quickNote) return '';
    const partTag = q.part ? `part-${q.part}` : (/^[1-7]$/.test(String(ex.scope || '')) ? `part-${ex.scope}` : 'quiz');
    return TA.quickNote.render(state, {
      ref: {
        kind: 'quiz',
        targetId: ex.id,
        subId: q.id,
        label: `${ex.title} · Câu ${qNo(ex, q)}`,
        href: `#/quiz/${encodeURIComponent(ex.id)}`,
      },
      sessionId: ex.sessionId || null,
      tags: [partTag],
      placeholder: 'Ghi chú 1 dòng cho câu này (mẹo nhận diện bẫy, cụm từ cần nhớ)…',
    });
  }

  /** Câu chỉ có số và đáp án (đề phiếu trả lời): chữ của câu nằm trên đề in hoặc trong sách. */
  const bareQ = (q) => !q.prompt && !(Array.isArray(q.options) && q.options.length) && !q.image && !q.audio && !q.passage;

  /** Dòng nhắc cho câu trống: không để người học nhìn bốn nút A–D mà không biết câu ở đâu. */
  function sheetHint(ex, q, idx) {
    const paper = TA.exam && TA.exam.paperOf ? TA.exam.paperOf(ex) : null;
    const no = q.no ?? idx + 1;
    return html`<p class="small muted quiz-sheet-hint" data-sheet-hint>${paper
      ? html`Câu ${no} nằm trên đề in. <a href="${TA.util.safeUrl(paper.src)}" target="_blank" rel="noopener">Mở đề in</a>, đọc câu rồi chọn đáp án bên dưới.`
      : html`Câu ${no} nằm trong sách hoặc đề của bạn. Đọc câu ở đó rồi chọn đáp án bên dưới.`}</p>`;
  }

  function question(ex, state) {
    const qid = quiz.order[quiz.idx];
    const q = qById(ex, qid);
    const passage = q.passage ? (ex.passages || []).find((p) => p.id === q.passage) : null;
    const a = quiz.answers[qid] || {};
    const chosen = quiz.checked ? a.chosen : quiz.pending?.chosen;
    const confident = quiz.checked ? a.confident : quiz.pending?.confident;
    const n = optionCount(q);
    const ansIdx = keyIdx(q);
    // Câu chưa có đáp án không hiện explain: lời giải lúc đó là một đáp án không ai kiểm (chờ "Chấm lại theo đáp án mới")
    const graded = ansIdx >= 0;
    const whyOf = TA.exam ? TA.exam.explainOf(ex, q) : { text: q.explain || '', mine: false };
    // Chọn thẻ theo trường (audio/image), không theo đuôi tệp; data-keep giữ vị trí nghe khi vẽ lại
    const audioEl = (src, key, label) => src ? html`<div class="quiz-audio" data-quiz-audio="${key}">
      <audio controls preload="none" src="${src}" data-keep="${key}" aria-label="${label}" style="width:100%;margin:10px 0 4px"></audio>
      ${TA.audioLoop ? TA.audioLoop.render({ id: key, compact: true }) : ''}
    </div>` : '';
    const imgEl = (src, alt) => src ? html`<img src="${src}" alt="${alt}" style="max-width:100%;border-radius:var(--r-md);margin:10px 0">` : '';

    return html`
      <h1 class="sr-only">${ex.title}: câu ${quiz.idx + 1}/${quiz.order.length}</h1>
      <div class="review-top">
        <a class="btn btn--ghost btn--icon" href="#/quiz/${ex.id}" data-action="quit" aria-label="Thoát bài">${TA.icon('x')}</a>
        ${V.meter(quiz.idx + (quiz.checked ? 1 : 0), quiz.order.length, { label: 'Tiến độ làm bài' })}
        <div class="review-counts"><span>Câu <b>${quiz.idx + 1}</b>/${quiz.order.length}</span><span data-timer>0:00</span></div>
      </div>
      <div class="quiz${passage ? ' has-passage' : ''}">
        ${passage ? html`<section class="card quiz__passage" data-keep="passage-${passage.id}">
          ${passage.title ? html`<h2 class="section-title" style="margin-bottom:10px">${passage.title}</h2>` : ''}
          ${audioEl(passage.audio, `passage-audio-${passage.id}`, 'Âm thanh đoạn văn')}${imgEl(passage.image, passage.title || 'Hình minh hoạ')}
          <div class="prose" lang="en" data-sel-ctx>${TA.exam.proseHtml(passage.text || '')}</div>
        </section>` : ''}
        <section class="card card--roomy" tabindex="-1" data-quiz-main${quiz.checked ? '' : TA.h.raw(' data-autofocus')} style="outline:none">
          <div class="row-wrap xs muted" style="margin-bottom:10px">${V.scopeChip(q.part ?? ex.scope)}<span>Câu ${q.no ?? quiz.idx + 1}</span>${graded && q.answerSource === 'tro-ly' ? html`<span class="chip chip--warn" title="Không phải đáp án của giáo viên. Hãy đối chiếu khi chữa bài.">Đáp án do trợ lý đề xuất</span>` : ''}</div>
          ${audioEl(q.audio, `q-audio-${q.id}`, 'Âm thanh câu hỏi')}${imgEl(q.image, `Tranh câu ${q.no ?? quiz.idx + 1}`)}
          ${q.prompt ? html`<div class="q-prompt prose" lang="en" data-sel-ctx>${TA.exam.proseHtml(q.prompt)}</div>` : ''}
          ${bareQ(q) ? sheetHint(ex, q, quiz.idx) : ''}
          <div class="options" role="radiogroup" aria-label="Đáp án">
            ${Array.from({ length: n }, (_, i) => {
              const cls = quiz.checked && graded ? (i === ansIdx ? ' is-correct' : i === chosen ? ' is-wrong' : '') : '';
              return html`<button type="button" class="option${cls}" role="radio" data-opt="${i}" aria-checked="${String(chosen === i)}" ${quiz.checked ? 'disabled' : ''}>
                <span class="option__key">${LETTERS[i]}</span><span lang="en">${(q.options || [])[i] || ''}</span>
                ${quiz.checked && graded && i === ansIdx ? html`<span class="option__mark">${TA.icon('check')}</span>` : ''}
              </button>`;
            })}
          </div>
          ${!quiz.checked ? html`
            <div class="row-wrap" style="margin-top:18px;justify-content:space-between">
              <label class="check"><input type="checkbox" data-confident ${confident ? 'checked' : ''}> Mình chắc chắn <kbd>S</kbd></label>
              <button type="button" class="btn btn--primary" data-action="check" ${chosen == null ? 'disabled' : ''}>Kiểm tra <kbd style="margin-left:6px">Enter</kbd></button>
            </div>` : html`
            <div class="feedback ${!graded ? '' : a.correct ? 'feedback--ok' : 'feedback--bad'}${quiz.noAnim ? ' is-instant' : ''}" style="${[!graded ? 'background:var(--surface-2)' : '', quiz.noAnim ? 'animation:none' : ''].filter(Boolean).join(';')}">
              <div class="feedback__title">${!graded ? html`${TA.icon('info')}Câu này chưa có đáp án để chấm` : a.correct ? html`${TA.icon('check')}Chính xác` : html`${TA.icon('x')}Chưa đúng: đáp án là ${LETTERS[ansIdx]}${a.confident ? ' · bạn đã rất chắc chắn, câu này được gắn cờ' : ''}`}</div>
              ${!graded ? '' : whyOf.text ? html`<div class="prose small" data-sel-ctx>${TA.markdown.render(whyOf.text)}${whyOf.mine ? html` <span class="chip" data-explain-mine>Bạn sửa</span>` : ''}</div>` : html`<p class="small muted">Chưa có giải thích. Hãy tự viết lý do trong Sổ lỗi sai.</p>`}
              ${q.transcript ? html`<details style="margin-top:10px"><summary class="link-btn" style="cursor:pointer">Xem lời thoại</summary><div class="prose small" lang="en" data-sel-ctx style="margin-top:8px">${TA.markdown.render(q.transcript)}</div></details>` : ''}
              ${quizNoteBlock(ex, q, state)}
            </div>
            <div class="row-wrap" style="margin-top:18px;justify-content:flex-end">
              <button type="button" class="btn btn--primary" data-action="next" data-autofocus>${quiz.idx + 1 < quiz.order.length ? 'Câu tiếp' : 'Xem kết quả'} <kbd style="margin-left:6px">Enter</kbd></button>
            </div>`}
        </section>
      </div>
      <div class="q-nav" style="margin-top:18px" aria-label="Danh sách câu">${quiz.order.map((id, i) => {
        const ans = quiz.answers[id];
        const cls = i === quiz.idx ? ' is-current' : ans ? (ans.correct === true ? ' is-ok' : ans.correct === false ? ' is-bad' : ' is-answered') : '';
        const stateText = ans ? (ans.correct === true ? 'đúng' : ans.correct === false ? 'sai' : 'đã chọn, chưa chấm') : 'chưa làm';
        // Nút bấm được để nhảy tới câu; aria-current cho câu đang mở
        return html`<button type="button" class="q-dot${cls}" data-goto="${i}" style="display:inline-grid;place-items:center" aria-current="${i === quiz.idx ? 'true' : 'false'}" aria-label="Câu ${i + 1}: ${stateText}">${i + 1}</button>`;
      })}</div>`;
  }

  const trayKey = (ex) => `quiz|${ex.id}|${quiz.result.at}`;

  function done(ex, state) {
    const r = quiz.result;
    const pct = r.total ? Math.round((r.correct / r.total) * 100) : null;
    const answered = Object.keys(r.answers).length;
    const open = answered - r.total;
    const wrong = quiz.order.map((id) => qById(ex, id)).filter((q) => q && quiz.answers[q.id]?.correct === false);
    const confidentWrong = wrong.filter((q) => quiz.answers[q.id].confident).length;
    const ses = ex.sessionId ? TA.sessions.get(state, ex.sessionId) : null;
    const first = !!TA.firstSession && TA.firstSession.find(state) === ex && TA.firstSession.stage(state) === 'tu';
    return html`<div class="grid-12">
      <section class="span-12 hero" style="grid-template-columns:1fr">
        <div style="position:relative;z-index:1">
          <div class="hero__date">${quiz.retry ? 'Làm lại câu sai' : 'Kết quả'} · ${ex.title}</div>
          <h1 class="hero__title">${r.total ? html`${r.correct}/${r.total} câu đúng${pct != null ? html` <span class="muted" style="font-size:.5em">${pct}%</span>` : ''}` : 'Đã lưu bài làm'}</h1>
          <div class="hero__meta">
            <span>${TA.icon('clock')}${Math.floor(r.seconds / 60)} phút ${r.seconds % 60} giây · khoảng ${answered ? Math.round(r.seconds / answered) : 0} giây/câu</span>
            ${r.predicted != null && pct != null ? html`<span>${TA.icon('target')}Dự đoán ${r.predicted}% → thực tế ${pct}% (${pct - r.predicted >= 0 ? '+' : ''}${pct - r.predicted})</span>` : ''}
            ${r.estimate ? html`<span>${TA.icon('chart')}Điểm quy đổi ước tính ${r.estimate.listening + r.estimate.reading}: Listening ${r.estimate.listening} · Reading ${r.estimate.reading}</span>` : ''}
            ${ex.kind === 'mock' && !quiz.retry && !r.estimate && TA.exam && TA.exam.partialAttempt(ex, r) ? html`<span>${TA.icon('info')}Chưa làm hết đề nên chưa quy ra điểm cả đề, chỉ ghi số câu đúng.</span>` : ''}
            ${confidentWrong ? html`<span>${TA.icon('flag')}${confidentWrong} câu sai dù rất chắc chắn</span>` : ''}
            ${open ? html`<span>${TA.icon('info')}${open} câu chưa có đáp án nên chưa chấm. Khi có đáp án, mở lại bài và bấm “Chấm lại theo đáp án mới”.</span>` : ''}
          </div>
          <div class="row-wrap" style="margin-top:22px">
            ${first ? html`<a class="btn btn--primary" href="#/bat-dau" data-action="leave">Học 5 từ trong bài ${TA.icon('arrow-right')}</a>` : ''}
            ${wrong.length ? html`<button class="btn${first ? '' : ' btn--primary'}" data-action="retry">${TA.icon('undo')}Làm lại ${wrong.length} câu sai</button>` : ''}
            <a class="btn" href="#/mistakes">${TA.icon('flag')}Sổ lỗi sai</a>
            ${ses ? html`<a class="btn" href="#/session/${ses.id}?tab=exercises" data-action="leave">Về buổi học</a>` : html`<a class="btn" href="#/de-sach" data-action="leave">Về Đề & sách</a>`}
          </div>
        </div>
      </section>
      ${first ? TA.firstSessionView.result(ex) : ''}
      ${wrong.length ? html`<section class="span-12">
        <h2 class="section-title" style="margin:8px 0 14px">Câu sai: đọc lại giải thích, rồi tự giải thích lại bằng lời của bạn</h2>
        <div class="stack">${wrong.map((q) => {
          const a = quiz.answers[q.id];
          return html`<article class="mistake">
            <div class="mistake__head">Câu ${qNo(ex, q)}${a.confident ? html`<span class="chip chip--warn">${TA.icon('flag')}Rất chắc mà sai</span>` : ''}</div>
            ${q.prompt ? html`<div class="mistake__q prose" lang="en" data-sel-ctx>${TA.exam.proseHtml(q.prompt)}</div>` : ''}
            <dl class="mistake__ans"><dt>Bạn chọn</dt><dd class="wrong">${optLabel(q, a.chosen)}</dd>
              <dt>Đáp án</dt><dd class="right">${optLabel(q, keyIdx(q))}</dd></dl>
            ${keyIdx(q) >= 0 ? whyBlocks(ex, q, 'mistake__why') : ''}
            ${quizNoteBlock(ex, q, state)}
          </article>`;
        })}</div>
      </section>` : ''}
      ${TA.harvestTray ? html`<section class="span-12 hv-slot">${TA.harvestTray.render({ key: trayKey(ex) })}</section>` : ''}
    </div>`;
  }

  TA.registry.page({
    id: 'quiz', path: '/quiz/:id',
    title: (ctx) => TA.exercises.get(ctx.state, ctx.params.id)?.title || 'Làm bài',
    // Chế độ tập trung: ẩn điều hướng khi đang làm câu hỏi
    focus: (ctx) => !!quiz && quiz.phase === 'q' && quiz.exId === ctx.params.id,
    render(ctx) {
      const ex = TA.exercises.get(ctx.state, ctx.params.id);
      if (!ex || !(ex.questions || []).length) {
        return V.empty({ icon: 'clipboard', title: 'Bài này chưa có câu hỏi trong ứng dụng', text: 'Bạn vẫn có thể ghi kết quả làm trên giấy.', actions: html`<a class="btn btn--primary" href="#/de-sach">Về Đề & sách</a>` });
      }
      if (firstRun(ex)) return html`<p class="muted" role="status">Đang mở bài…</p>`;
      if (!quiz || quiz.exId !== ex.id || quiz.phase === 'intro') {
        const run = (!quiz || quiz.exId !== ex.id) && ex.quizRun && Array.isArray(ex.quizRun.order) && ex.quizRun.order.length ? ex.quizRun : null;
        return intro(ex, ctx.state, run);
      }
      if (quiz.phase === 'done') return done(ex, ctx.state);
      return question(ex, ctx.state);
    },
    mount(root, ctx) {
      const ex = TA.exercises.get(ctx.state, ctx.params.id);
      if (!ex || !(ex.questions || []).length) return;

      // Lượt làm dở được lưu vào bài sau mỗi thao tác (e.quizRun): rời trang/tải lại không mất bài
      ctx.guard(() => (quiz && quiz.phase === 'q' && quiz.exId === ex.id ? {
        title: 'Rời bài đang làm?',
        message: 'Lượt làm dở được giữ lại trên máy — mở lại bài này để tiếp tục từ câu đang làm.',
        confirmLabel: 'Rời trang', danger: false,
      } : false));

      /** Bắt đầu, làm tiếp, xem kết quả: vẽ lại rồi về đầu trang (router giữ vị trí cuộn của màn trước). */
      const rerenderTop = () => { ctx.rerender(); window.scrollTo(0, 0); };
      /** Sang câu khác: đầu thẻ câu nằm trên hoặc sau thanh đầu trang thì kéo về ngay dưới thanh đó. */
      const rerenderQuestion = () => {
        ctx.rerender();
        const card = document.querySelector('[data-quiz-main]'), bar = document.querySelector('.app-header');
        if (!card || !bar) return;
        const gap = card.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
        if (gap < 0) window.scrollBy(0, gap - 16);
      };

      const form = root.querySelector('[data-start]');
      if (form) {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const v = form.predicted.value;
          const predicted = v === '' ? null : U.clamp(Number(v), 0, 100);
          if (begin(ex, { predicted })) rerenderTop();
        });
      }
      ctx.on('click', '[data-action="retry"]', () => { if (begin(ex, { retry: true })) rerenderTop(); });
      const resume = () => {
        const run = ex.quizRun;
        if (!run || !Array.isArray(run.order) || !run.order.length) return false;
        quiz = {
          exId: ex.id, order: run.order, idx: U.clamp(Number(run.idx) || 0, 0, run.order.length - 1),
          answers: run.answers || {}, checked: !!run.checked, pending: run.pending || null,
          startedAt: Number(run.startedAt) || Date.now(), predicted: run.predicted ?? null,
          retry: !!run.retry, phase: 'q', noAnim: true,
        };
        rerenderTop();
        return true;
      };
      ctx.on('click', '[data-action="resume"]', resume);
      if (firstRun(ex)) {
        if (!resume() && begin(ex)) ctx.rerender();
        return;
      }
      ctx.on('click', '[data-action="discard-run"]', async () => {
        const ok = await TA.ui.confirm({ title: 'Bỏ lượt làm dở?', message: `${Object.keys((ex.quizRun && ex.quizRun.answers) || {}).length} câu đã trả lời trong lượt dở sẽ bị xoá, không khôi phục được.`, confirmLabel: 'Bỏ lượt dở', danger: true });
        if (!ok) return;
        clearRun(ex.id);
        ctx.rerender();
      });
      ctx.on('click', '[data-action="leave"]', () => { quiz = null; });
      ctx.on('click', '[data-action="regrade"]', () => {
        const r = regrade(ex.id);
        if (!r) return;
        ctx.rerender();
        // Vùng toast là vùng thông báo (role=status) nên trình đọc màn hình sẽ đọc điểm mới
        TA.ui.toast(r.total ? `Đã chấm lại: ${r.correct}/${r.total} câu đúng` : 'Chưa có câu nào để chấm', { type: r.total ? 'ok' : 'info' });
      });
      ctx.on('click', '[data-action="quit"]', async (e) => {
        e.preventDefault();
        if (quiz && quiz.phase === 'q') {
          const ok = await TA.ui.confirm({ title: 'Thoát bài đang làm?', message: 'Lượt làm dở được giữ lại trên máy — mở lại bài này để tiếp tục.', confirmLabel: 'Thoát' });
          if (!ok) return;
        }
        quiz = null;
        if (firstRun(ex)) { ctx.navigate('/bat-dau'); return; }
        ctx.rerender();
      });

      // Chọn đáp án và “chắc chắn” sửa DOM tại chỗ: không vẽ lại nên audio vẫn phát, đoạn văn giữ vị trí cuộn
      const pick = (i) => {
        if (!quiz || quiz.checked || quiz.phase !== 'q') return;
        announce(`Đã chọn ${LETTERS[i] || i + 1}`);
        quiz.pending = { ...(quiz.pending || {}), chosen: i };
        root.querySelectorAll('[data-opt]').forEach((b) => {
          const on = String(Number(b.dataset.opt) === i);
          b.setAttribute('aria-checked', on);
        });
        const btn = root.querySelector('[data-action="check"]');
        if (btn) btn.disabled = false;
        saveRun();
      };
      const setConf = (on) => {
        if (!quiz || quiz.checked || quiz.phase !== 'q') return;
        quiz.pending = { ...(quiz.pending || {}), confident: on };
        const cb = root.querySelector('[data-confident]');
        if (cb) cb.checked = on;
        saveRun();
      };
      // Ghi lại vị trí nghe / cuộn trước khi vẽ lại; mount() khôi phục bên dưới
      const keepMedia = () => {
        const keep = {};
        root.querySelectorAll('[data-keep]').forEach((el) => {
          keep[el.dataset.keep] = el.tagName === 'AUDIO' ? { t: el.currentTime, playing: !el.paused && !el.ended, rate: el.playbackRate } : { top: el.scrollTop };
        });
        quiz.keep = keep;
      };
      const check = (opts = {}) => {
        if (!quiz || quiz.checked || quiz.pending?.chosen == null) return;
        const qid = quiz.order[quiz.idx];
        const q = qById(ex, qid);
        const correct = gradeOf(q, quiz.pending.chosen);
        quiz.answers[qid] = { chosen: quiz.pending.chosen, confident: !!quiz.pending.confident, correct };
        quiz.checked = true;
        quiz.noAnim = !!(opts && opts.noAnim);
        quiz.pending = null;
        saveRun();
        keepMedia();
        // Đáp án sẽ bị khoá (disabled): bỏ tiêu điểm khỏi nó để router chuyển sang nút “Câu tiếp”
        if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-opt]')) document.activeElement.blur();
        ctx.rerender();
        announce(correct == null ? 'Câu này chưa có đáp án để chấm' : correct ? 'Chính xác' : `Chưa đúng: đáp án là ${optLabel(q, keyIdx(q))}`);
      };
      let asking = false;
      const next = async () => {
        if (!quiz || !quiz.checked || asking) return;
        const last = quiz.idx + 1 >= quiz.order.length;
        // Câu cuối mà còn câu chưa làm (nhảy cóc bằng lưới số câu): hỏi trước khi kết thúc
        const left = last ? quiz.order.filter((id) => !quiz.answers[id]) : [];
        if (left.length) {
          asking = true;
          const stop = await TA.ui.confirm({
            title: `Còn ${left.length} câu chưa làm`,
            message: ex.kind === 'mock' ? 'Kết thúc lúc này thì chỉ ghi số câu đúng, chưa quy ra điểm cả đề.' : 'Kết thúc lúc này thì các câu chưa làm không được tính.',
            confirmLabel: 'Kết thúc', cancelLabel: 'Làm tiếp', danger: false, focusCancel: true, // Enter liên tiếp không kết thúc đề
          });
          asking = false;
          if (!quiz || quiz.phase !== 'q' || quiz.exId !== ex.id) return;
          if (!stop) {
            keepMedia();
            quiz.idx = Math.max(0, quiz.order.indexOf(left[0]));
            quiz.checked = !!quiz.answers[quiz.order[quiz.idx]];
            quiz.pending = null;
            quiz.noAnim = true;
            saveRun();
            rerenderQuestion();
            return;
          }
        }
        quiz.checked = false;
        quiz.noAnim = false;
        if (last) { finish(); rerenderTop(); }
        else { quiz.idx += 1; keepMedia(); saveRun(); rerenderQuestion(); }
        if (last && quiz && quiz.result) {
          const r = quiz.result;
          announce(r.total ? `Kết quả: ${r.correct}/${r.total} câu đúng` : 'Đã lưu bài làm. Chưa có đáp án để chấm');
        }
      };

      if (quiz && quiz.focusMain) {
        quiz.focusMain = false;
        const main = root.querySelector('[data-quiz-main]');
        if (main && main.focus) main.focus({ preventScroll: true });
      }
      const repeatClick = (e) => !!e && e.detail > 1;
      ctx.on('click', '[data-opt]', (e, b) => pick(Number(b.dataset.opt)));
      ctx.on('change', '[data-confident]', (e, cb) => setConf(cb.checked));
      ctx.on('click', '[data-action="check"]', (e) => { if (!repeatClick(e)) check(); });
      ctx.on('click', '[data-action="next"]', (e) => { if (!repeatClick(e)) next(); });
      // Nhảy tới một câu bất kỳ qua q-nav
      ctx.on('click', '[data-goto]', (e, b) => {
        if (!quiz || quiz.phase !== 'q' || quiz.exId !== ex.id) return;
        const i = Number(b.dataset.goto);
        if (!Number.isInteger(i) || i < 0 || i >= quiz.order.length || i === quiz.idx) return;
        keepMedia();
        quiz.idx = i;
        quiz.checked = !!quiz.answers[quiz.order[i]];
        quiz.pending = null;
        quiz.noAnim = true;
        saveRun();
        quiz.focusMain = true; // mount() đưa tiêu điểm về vùng câu hỏi: Enter kiểm tra như chữ trên nút, không dừng ở ô số câu
        rerenderQuestion();
      });

      // Khôi phục audio và vị trí cuộn của cùng đoạn văn / câu hỏi sau khi vẽ lại
      const keptRates = {};
      if (quiz && quiz.keep) {
        const keep = quiz.keep;
        quiz.keep = null;
        root.querySelectorAll('[data-keep]').forEach((el) => {
          const k = keep[el.dataset.keep];
          if (!k) return;
          if (el.tagName !== 'AUDIO') { el.scrollTop = k.top; return; }
          if (k.rate) keptRates[el.dataset.keep] = k.rate;
          if (k.t) {
            if (el.readyState >= 1) el.currentTime = k.t;
            else el.addEventListener('loadedmetadata', () => { try { el.currentTime = k.t; } catch { /* bỏ qua */ } }, { once: true });
          }
          if (k.playing) el.play().catch(() => {});
        });
      }

      if (TA.audioLoop) {
        root.querySelectorAll('[data-quiz-audio]').forEach((wrap) => {
          const audio = wrap.querySelector('audio');
          const bar = wrap.querySelector('[data-ab-loop]');
          if (audio && bar) {
            ctx.cleanup(TA.audioLoop.attach(bar, () => audio, { speed: keptRates[audio.dataset.keep] }));
          }
        });
      }
      // Báo rõ lỗi audio thay vì để nút nghe im lặng
      root.querySelectorAll('[data-quiz-audio] audio').forEach((a) => {
        const onErr = () => {
          const wrap = a.closest('[data-quiz-audio]');
          if (!wrap || wrap.querySelector('.audio-err')) return;
          const p = document.createElement('p');
          p.className = 'small audio-err';
          p.setAttribute('role', 'alert');
          p.textContent = 'Không tải được tệp âm thanh. Kiểm tra tệp đính kèm của bài hoặc thử lại sau.';
          wrap.appendChild(p);
        };
        a.addEventListener('error', onErr);
        ctx.cleanup(() => a.removeEventListener('error', onErr));
      });
      if (TA.quickNote) TA.quickNote.bind(root, ctx);
      if (TA.harvestTray && quiz && quiz.phase === 'done' && quiz.exId === ex.id) {
        const attempt = quiz.result;
        TA.harvestTray.mount(root, ctx, { key: trayKey(ex), build: (core, learner) => TA.harvest.fromAttempt(TA.store.get(), ex, attempt, { core, learner }) });
      }

      const timer = root.querySelector('[data-timer]');
      if (timer && quiz) {
        const tick = () => {
          const s = Math.round((Date.now() - quiz.startedAt) / 1000);
          timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        };
        tick();
        const t = setInterval(tick, 1000);
        ctx.cleanup(() => clearInterval(t));
      }

      const onKey = (e) => {
        // Chỉ xử lý khi bài đang làm là bài của trang này
        if (!quiz || quiz.exId !== ex.id || quiz.phase !== 'q') return;
        if (e.target.closest('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
        if (document.querySelector('.panel, .dialog[open], .palette')) return;
        // Giữ phím: chỉ lần nhấn đầu có tác dụng (Enter lặp không được kiểm tra rồi sang câu rồi chọn cả chồng câu)
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return; }
        if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('a, button, summary')) {
          // Nút và liên kết giữ hành vi gốc; riêng Enter trên đáp án đang chọn thì kiểm tra
          const opt = e.target.closest('[data-opt]');
          if (!(e.key === 'Enter' && opt && !quiz.checked && quiz.pending?.chosen === Number(opt.dataset.opt))) return;
        }
        const k = e.key.toUpperCase();
        const q = qById(ex, quiz.order[quiz.idx]);
        if (!q) return;
        const n = optionCount(q);
        let i = LETTERS.indexOf(k);
        if (i < 0 && /^[1-4]$/.test(k)) i = Number(k) - 1;
        if (k === 'S' && !quiz.checked) { e.preventDefault(); setConf(!quiz.pending?.confident); return; }
        if (i >= 0 && i < n) { e.preventDefault(); pick(i); return; }
        if (e.key === 'Enter') { e.preventDefault(); quiz.checked ? next() : check({ noAnim: true }); }
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    },
    unmount() {
      if (quiz && quiz.phase === 'done') quiz = null;
    },
  });
})(window.TA);
