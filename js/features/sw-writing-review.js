/**
 * Màn xem lại & chấm điểm rubric Writing (#/sw/writing-review/:id):
 * - Tổng kết bài viết, nút nộp bổ sung nếu bài đóng dở giữa chừng, khoảng điểm 0–200,
 *   việc nên luyện nhất, điểm mạnh, kế hoạch 7 ngày.
 * - Khối chấm điểm TA.swGrade (Claude Code tự động, MCP toeic-speaking, Claude API nếu bật).
 * - Chi tiết từng câu 1–8: đề bài (tranh + 2 từ / email / câu luận), bài viết có tô sáng các đoạn trích lỗi an toàn qua TA.sw.highlightQuotes,
 *   số đo khách quan (số từ, số câu, từ cho sẵn, mục tiêu 300 từ), điểm rubric, nhận xét, bài đã sửa lỗi và bài mẫu.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const MAX_WRITING_SCORE = { write_sentence: 3, respond_email: 4, opinion_essay: 5 };

  function writingMediaUrl(sessionId, name) {
    const file = String(name || '').split('/').pop();
    return TA.sw.api.url(`/writing/sessions/${encodeURIComponent(sessionId)}/media/${encodeURIComponent(file)}`);
  }

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Xem lại Writing</span>
      </nav>
      <section class="card card--roomy sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để xem bài Writing</h1>
        <p class="small muted">Trang này đọc bài viết và điểm chấm từ bộ máy Nói &amp; Viết (phần mềm chạy trên máy bạn để nghe và chấm).</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<a href="#/sw?tab=attempts">Bài đã làm</a>${TA.icon('chevron-right')}<span>Xem lại Writing</span>
      </nav>

      <header class="page-head sw-rev-head">
        <div class="page-head__text">
          <h1 class="page-title" data-sw-wr-rev-title>Xem lại Writing</h1>
          <p class="page-lede" data-sw-wr-rev-sub>Đang tải chi tiết bài viết…</p>
        </div>
        <div class="row-wrap">
          <a class="btn btn--ghost btn--sm" href="#/sw?tab=attempts">${TA.icon('chevron-left')}Bài đã làm</a>
          <a class="btn btn--primary btn--sm" href="#/sw" data-sw-retry-weak hidden>${TA.icon('repeat')}Luyện lại câu chưa tốt</a>
          <a class="btn btn--sm" href="#/sw" data-sw-wr-rev-retake hidden>${TA.icon('play')}Làm lại đề này</a>
          <button type="button" class="btn btn--sm" data-sw-wr-rev-toggle-all>Mở tất cả</button>
        </div>
      </header>

      <div class="stack sw-rev-body">
        <section class="card card--roomy" data-sw-wr-rev-summary>
          <p class="small muted">Đang tải dữ liệu bài Writing…</p>
        </section>
        <div data-sw-wr-rev-targets hidden></div>

        <section class="stack-sm" data-sw-wr-rev-items></section>
      </div>`;
  }

  function renderMarkedAnswer(text, issues) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return html`<p class="small muted">(Chưa viết câu trả lời)</p>`;
    const parts = TA.sw.highlightQuotes(text, issues);
    return html`<div class="sw-w-answer" lang="en" data-sel-ctx>${parts.map((p) => (p.issue
      ? html`<mark class="sw-w-err" title="${p.issue.problem}">${p.text}</mark>`
      : p.text))}</div>`;
  }

  function renderPrompt(sessionId, item) {
    if (!item) return '';
    if (item.task === 'write_sentence') {
      const words = Array.isArray(item.words) ? item.words : [];
      return html`
        <div class="sw-rev-prompt" data-sel-ctx>
          <h4 class="sw-rev-subhead">Đề bài</h4>
          ${item.image ? html`<img class="sw-rev-img" src="${writingMediaUrl(sessionId, item.image)}" alt="Tranh câu ${item.q}" loading="lazy">` : ''}
          <p class="small" lang="en" data-sel-ctx>Từ cho sẵn: <strong>${words.join(' / ')}</strong></p>
        </div>`;
    }
    if (item.task === 'respond_email') {
      const m = item.email || {};
      const head = [['Subject', m.subject], ['Sent', m.sent]].filter(([, v]) => v);
      return html`
        <details class="sw-rev-prompt">
          <summary class="small">Đề bài · Email: ${m.subject || '(không tiêu đề)'}</summary>
          <article class="sw-wr-email" lang="en" data-sel-ctx>
            ${head.length ? html`<dl class="sw-wr-email__head">${head.map(([k, v]) => html`<dt>${k}:</dt><dd>${v}</dd>`)}</dl>` : ''}
            ${String(m.body || '').split(/\n+/).map((p) => html`<p>${p}</p>`)}
          </article>
          <p class="small" lang="en" data-sel-ctx><strong>Directions:</strong> ${item.directions || ''}</p>
        </details>`;
    }
    return html`
      <div class="sw-rev-prompt" data-sel-ctx>
        <h4 class="sw-rev-subhead">Đề bài</h4>
        <p class="small" lang="en" data-sel-ctx>${item.question || ''}</p>
      </div>`;
  }

  function renderEvidence(a) {
    const ev = a.evidence || {};
    const chips = [
      html`<span class="chip chip--outline">${ev.words ?? 0} từ</span>`,
      html`<span class="chip chip--outline">${ev.sentences ?? 0} câu</span>`,
      html`<span class="chip chip--outline">Thời gian ${TA.sw.formatDuration(a.active_s || 0)}</span>`,
    ];
    if (Array.isArray(ev.given_words)) {
      for (const gw of ev.given_words) {
        chips.push(gw.used_as
          ? html`<span class="chip chip--accent">Có “${gw.word}”${gw.used_as !== String(gw.word).toLowerCase() ? ` (${gw.used_as})` : ''}</span>`
          : html`<span class="chip chip--warn">Thiếu “${gw.word}”</span>`);
      }
      if ((ev.sentences || 0) > 1) {
        chips.push(html`<span class="chip chip--warn">Viết ${ev.sentences} câu (đề yêu cầu 1 câu)</span>`);
      }
    }
    if (ev.min_words) {
      chips.push(html`<span class="chip ${ev.meets_min_words ? 'chip--accent' : 'chip--warn'}">${ev.words}/${ev.min_words} từ</span>`);
    }
    if (ev.question_marks !== undefined) {
      chips.push(html`<span class="chip chip--outline">${ev.question_marks} dấu hỏi</span>`);
    }
    return html`<div class="row-wrap sw-metric-chips">${chips}</div>`;
  }

  function renderGradeCard(g, top) {
    if (!g) return '';
    const fb = g.feedback_vi || { strengths: [], issues: [], practice: [] };
    const strengths = Array.isArray(fb.strengths) ? fb.strengths : [];
    const issues = Array.isArray(fb.issues) ? fb.issues : [];
    const practice = Array.isArray(fb.practice) ? fb.practice : [];
    const limitations = Array.isArray(g.limitations) ? g.limitations : [];

    return html`
      <div class="sw-rubric-card">
        <div class="row-wrap sw-rubric-card__scores">
          <span class="chip chip--accent">Điểm theo tiêu chí chấm: ${g.score}/${top}</span>
          <span class="xs muted">Độ tin cậy: ${TA.sw.CONFIDENCE_LABELS[g.confidence] || g.confidence || '—'}</span>
          ${g.needs_review ? html`<span class="chip chip--warn">Cần giáo viên xem lại</span>` : ''}
        </div>

        <details class="sw-feedback-details" open>
          <summary>Nhận xét chi tiết theo tiêu chí chấm</summary>
          <div class="stack-sm sw-feedback-body">
            ${strengths.length ? html`<p class="small"><strong>Điểm tốt:</strong> ${strengths.join('; ')}</p>` : ''}
            ${issues.length ? html`
              <ul class="sw-issue-list small">
                ${issues.map((i) => html`
                  <li>
                    ${i.quote ? html`<q lang="en">${i.quote}</q>: ` : ''}
                    <span>${TA.sw.endSentence(i.problem)}</span>
                    ${i.fix ? html` <span class="sw-good-text">Cách sửa: ${i.fix}</span>` : ''}
                  </li>`)}
              </ul>` : ''}
            ${practice.length ? html`<p class="small"><strong>Gợi ý luyện tập:</strong> ${practice.join('; ')}</p>` : ''}
            ${g.corrected_en ? html`
              <details>
                <summary class="small">Bài của bạn đã sửa lỗi</summary>
                <p class="sw-sample-text sw-pre" lang="en" data-sel-ctx>${g.corrected_en}</p>
              </details>` : ''}
            ${g.sample_en ? html`
              <details>
                <summary class="small">Bài mẫu đối chiếu</summary>
                <p class="sw-sample-text sw-pre" lang="en" data-sel-ctx>${g.sample_en}</p>
              </details>` : ''}
            ${limitations.length ? html`<p class="xs muted">Giới hạn bằng chứng: ${limitations.join('; ')}</p>` : ''}
          </div>
        </details>
      </div>`;
  }

  function renderScoreSummary(sum) {
    const sc = sum.score || {};
    const s = sum.summary || {};
    const top = Array.isArray(s.top_priorities) ? s.top_priorities.slice(0, 3) : [];
    const strengths = Array.isArray(s.overall_strengths) ? s.overall_strengths : [];
    const plan = Array.isArray(s.study_plan_7_days) ? s.study_plan_7_days : [];
    const lo = Array.isArray(sc.scaled_range) ? sc.scaled_range[0] : null;
    const hi = Array.isArray(sc.scaled_range) ? sc.scaled_range[1] : null;

    return html`
      <div class="sw-score-summary">
        <div class="sw-score-hero">
          ${lo != null && hi != null ? html`
            <div class="sw-score-hero__big">
              <span data-sw-count-lo="${lo}">${lo}</span>–<span data-sw-count-hi="${hi}">${hi}</span>
            </div>
            <span class="small muted">Tổng thô ${sc.raw_total}/${sc.raw_max}</span>` : html`
            <div class="sw-score-hero__big">${sc.raw_total}/${sc.raw_max}</div>
            <span class="small muted">điểm thô (bài luyện câu lẻ)</span>`}
        </div>
        ${sc.label ? html`<p class="xs sw-warn-text">${sc.label}</p>` : ''}
        ${top.length ? html`
          <div class="sw-priorities">
            <h3 class="sw-rev-subhead">${top.length > 1 ? `${top.length} việc nên luyện nhất` : 'Việc nên luyện nhất'}</h3>
            <ol class="small">${top.map((p) => html`<li>${p}</li>`)}</ol>
          </div>` : ''}
        ${strengths.length ? html`
          <details>
            <summary class="small">Điểm mạnh tổng thể</summary>
            <ul class="small">${strengths.map((p) => html`<li>${p}</li>`)}</ul>
          </details>` : ''}
        ${plan.length ? html`
          <details>
            <summary class="small">Kế hoạch luyện 7 ngày</summary>
            <ul class="small">${plan.map((p) => html`<li>${p}</li>`)}</ul>
          </details>` : ''}
        ${s.confidence_note ? html`<p class="xs muted">${s.confidence_note}</p>` : ''}
      </div>`;
  }

  TA.registry.page({
    id: 'sw-writing-review',
    path: '/sw/writing-review/:id',
    title: 'Xem lại Writing',
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;

      const sessionId = ctx.params.id || '';
      const $ = (sel) => root.querySelector(sel);

      let alive = true;
      let session = null;
      let countedScore = false;
      const selfChecksMap = {};
      let gradeHost = null;   // khối chấm điểm: mount một lần, giữ qua các lần vẽ lại
      let gradeHandle = null;

      const rowsKey = `writing:${sessionId}`;
      let remembered = TA.sw.takeReviewRows ? TA.sw.takeReviewRows(rowsKey) : null;
      ctx.cleanup(() => {
        alive = false;
        if (TA.sw.saveReviewRows) TA.sw.saveReviewRows(rowsKey, root);
      });

      function updateRetryWeakButton() {
        const btn = $('[data-sw-retry-weak]');
        if (!btn || !session || !TA.swGuide || !session.exam_id) return;
        const weak = TA.swGuide.weakQuestions({
          kind: 'writing',
          items: session.answers || [],
          gradesMap: session.grades || {},
          selfChecksMap,
        });
        if (!weak.length) {
          btn.hidden = true;
          return;
        }
        btn.href = TA.swGuide.retryRoute('writing', session.exam_id, weak, { selfStudy: true });
        btn.innerHTML = String(html`${TA.icon('repeat')}Luyện lại ${weak.length} câu chưa tốt`);
        btn.hidden = false;
      }

      function renderSummary() {
        const box = $('[data-sw-wr-rev-summary]');
        if (!box || !session) return;
        const answers = Array.isArray(session.answers) ? session.answers : [];
        const written = answers.filter((a) => String(a.answer || '').trim());
        const essay = answers.find((a) => a.q === 8);
        const spent = answers.reduce((sum, a) => sum + (Number(a.active_s) || 0), 0);
        const done = Boolean(session.completed_at);
        const st = TA.sw.attemptStatus({ ...session, kind: 'writing' });
        const scSum = TA.swGuide ? TA.swGuide.summarizeSelfChecks(answers, selfChecksMap) : null;

        const markup = String(html`
          <div class="stack">
            <div class="row-wrap sw-rev-meta">
              <span class="chip ${st.chip}">${st.label}</span>
              ${session.practice ? html`<span class="chip chip--outline">Bài luyện: câu ${(session.questions || []).join(', ')}</span>` : ''}
              <span class="xs muted">${TA.sw.formatDateTime(session.created_at)}</span>
              <span class="xs muted sw-mono">Mã ${session.id}</span>
            </div>
            <div class="row-wrap sw-metric-chips">
              <span class="chip chip--outline">Đã viết ${written.length}/${answers.length} câu</span>
              ${essay ? html`<span class="chip chip--outline">Bài luận ${essay.evidence ? essay.evidence.words : 0} từ</span>` : ''}
              <span class="chip chip--outline">Thời gian làm ${TA.sw.formatDuration(spent)}</span>
              ${scSum && scSum.checkedCount ? html`<span class="chip chip--info" data-sw-sc-summary>Tự rà ${scSum.checkedCount}/${scSum.total} câu${scSum.scoredCount ? ` · ${scSum.rawScore}/${scSum.rawMax} điểm` : ''}</span>` : ''}
            </div>
            ${!done ? html`
              <div class="sw-draft-banner">
                <span class="small">Bài chưa nộp (có thể trình duyệt bị đóng giữa chừng). Phần đã viết vẫn được giữ lại.</span>
                <button type="button" class="btn btn--primary btn--sm" data-sw-wr-submit-now>${TA.icon('check')}Nộp bài với phần đã lưu</button>
              </div>` : ''}
            <div data-sw-wr-score-slot>
              ${session.summary ? renderScoreSummary(session.summary) : ''}
            </div>
          </div>`);
        // Không có gì đổi thì để nguyên khối tổng kết (giữ tiêu điểm, khối chấm điểm đang chạy)
        const summaryChanged = box.__swMarkup !== markup;
        if (summaryChanged) {
          box.innerHTML = markup;
          box.__swMarkup = markup;
        }

        if (summaryChanged && session.summary && !countedScore && ctx.animate && TA.motion && (typeof TA.motion.isFull === 'function' ? TA.motion.isFull() : !TA.motion.reduced())) {
          countedScore = true;
          const loEl = box.querySelector('[data-sw-count-lo]');
          const hiEl = box.querySelector('[data-sw-count-hi]');
          if (loEl) TA.motion.countUp(loEl, Number(loEl.dataset.swCountLo), { duration: 240 });
          if (hiEl) TA.motion.countUp(hiEl, Number(hiEl.dataset.swCountHi), { duration: 240 });
        }

        const scoreSlot = box.querySelector('[data-sw-wr-score-slot]');
        if (!session.summary && done && scoreSlot && TA.swGrade) {
          // Vẽ lại chỉ chuyển khối chấm sang ô mới: dựng lại sẽ xoá lượt chấm tự động đang chạy và lỗi của nó.
          const graded = Object.keys(session.grades || {}).length;
          if (!gradeHost) {
            gradeHost = document.createElement('div');
            gradeHandle = TA.swGrade.mountGradeBlock(gradeHost, {
              kind: 'writing',
              sessionId: session.id,
              totalCount: answers.length,
              gradedCount: graded,
              ctx,
              onDone: () => load(),
            });
          } else if (gradeHandle) {
            gradeHandle.update({ gradedCount: graded });
          }
          if (gradeHost.parentNode !== scoreSlot) scoreSlot.appendChild(gradeHost);
        }
        if (session.summary && gradeHost) {
          if (gradeHandle) gradeHandle.destroy();
          gradeHost = null;
          gradeHandle = null;
        }

        const targetsBox = $('[data-sw-wr-rev-targets]');
        if (targetsBox && TA.activeVocab) {
          const targets = TA.activeVocab.loadForSession('writing', sessionId);
          if (targets.length) {
            const allAnswers = answers.map((a) => String((a && a.answer) || '')).filter(Boolean).join('\n');
            const targetsMarkup = String(TA.activeVocab.renderReviewSummary(targets, allAnswers));
            if (targetsBox.__swMarkup !== targetsMarkup) {
              targetsBox.innerHTML = targetsMarkup;
              targetsBox.__swMarkup = targetsMarkup;
            }
            targetsBox.hidden = !targetsBox.innerHTML;
          } else {
            targetsBox.innerHTML = '';
            targetsBox.__swMarkup = '';
            targetsBox.hidden = true;
          }
        }
      }

      function renderItems() {
        const listEl = $('[data-sw-wr-rev-items]');
        if (!listEl || !session) return;
        const hadRows = listEl.querySelector('[data-sw-qrow]');
        const prevOpen = hadRows
          ? new Set([...listEl.querySelectorAll('[data-sw-qrow][open]')].map((el) => Number(el.dataset.swQrow)))
          : new Set(remembered ? remembered.open : []);
        const restoreY = !hadRows && remembered ? remembered.scrollY : null;
        remembered = null;
        const itemsByQ = Object.fromEntries(((session.exam && session.exam.items) || []).map((i) => [i.q, i]));
        const grades = session.grades || {};

        const markup = String(html`
          ${(session.answers || []).map((a) => {
            const item = itemsByQ[a.q];
            const g = grades[a.q] || grades[String(a.q)] || null;
            const top = MAX_WRITING_SCORE[a.task] || 3;
            const ev = a.evidence || {};
            const hasAns = Boolean(String(a.answer || '').trim());
            const missingGiven = Array.isArray(ev.given_words) && ev.given_words.some((w) => !w.used_as);

            let wordChip;
            if (!hasAns) wordChip = html`<span class="chip chip--warn">Chưa viết</span>`;
            else if (missingGiven) wordChip = html`<span class="chip chip--warn">Thiếu từ cho sẵn</span>`;
            else if (ev.min_words && !ev.meets_min_words) wordChip = html`<span class="chip chip--warn">${ev.words}/${ev.min_words} từ</span>`;
            else wordChip = html`<span class="chip chip--outline">${ev.words ?? 0} từ</span>`;

            const scRecord = selfChecksMap[a.q] || selfChecksMap[String(a.q)] || null;
            const selfChip = TA.swSelfCheck ? TA.swSelfCheck.renderSelfCheckChip(a.task, scRecord) : '';
            const retryOneHref = TA.swGuide && session && session.exam_id
              ? TA.swGuide.retryRoute('writing', session.exam_id, [a.q], { selfStudy: true })
              : '#/sw';

            return html`
              <details class="card sw-qrow" data-sw-qrow="${a.q}" ${prevOpen.has(a.q) ? 'open' : ''}>
                <summary class="sw-qrow__summary">
                  <span class="sw-qrow__name">
                    <strong>Câu ${a.q}</strong>
                    <span class="xs muted">${TA.sw.taskLabel(a.task)}</span>
                  </span>
                  <span class="row-wrap sw-qrow__chips">
                    ${g ? html`<span class="chip chip--accent">${g.score}/${top}</span>` : ''}
                    ${selfChip}
                    ${wordChip}
                  </span>
                </summary>
                <div class="stack sw-qrow__body">
                  <div data-sw-part="main">
                  ${renderPrompt(session.id, item)}
                  <div>
                    <h4 class="sw-rev-subhead">Bài viết của bạn</h4>
                    ${renderMarkedAnswer(a.answer, g && g.feedback_vi ? g.feedback_vi.issues : [])}
                  </div>
                  ${renderEvidence(a)}
                  ${renderGradeCard(g, top)}
                  </div>
                  <div data-sw-part="self">
                  ${TA.swSelfCheck ? TA.swSelfCheck.renderSelfCheckCard({
                    kind: 'writing',
                    item: item ? { ...item, ...a } : a,
                    record: scRecord,
                    aiGrade: g,
                    retryHref: retryOneHref,
                  }) : ''}
                  </div>
                  <div data-sw-part="note">
                  ${TA.quickNote ? TA.quickNote.render((TA.store && TA.store.get ? TA.store.get() : null) || ctx.state, {
                    ref: {
                      kind: 'sw-writing',
                      targetId: String(sessionId),
                      subId: `q${a.q}`,
                      label: `Writing #${sessionId} · Câu ${a.q}`,
                      href: `#/sw/writing-review/${sessionId}`,
                    },
                    tags: ['sw', 'writing'],
                  }) : ''}
                  </div>
                </div>
              </details>`;
          })}`);
        // Chỉ vẽ lại phần đổi: chữ đang gõ, dấu tích, tiêu điểm, hàng đang mở và vị trí cuộn được giữ nguyên
        if (TA.swSelfCheck && TA.swSelfCheck.patchRows) TA.swSelfCheck.patchRows(listEl, markup, { open: prevOpen });
        else listEl.innerHTML = markup;
        const toggleBtn = $('[data-sw-wr-rev-toggle-all]');
        const rows = [...listEl.querySelectorAll('[data-sw-qrow]')];
        if (toggleBtn && rows.length) toggleBtn.textContent = rows.every((r) => r.open) ? 'Đóng tất cả' : 'Mở tất cả';
        if (restoreY != null && typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, restoreY);
      }

      async function load() {
        try {
          const [ses, sc] = await Promise.all([
            TA.sw.api.get(`/writing/sessions/${encodeURIComponent(sessionId)}`),
            TA.sw.api.get(`/writing/sessions/${encodeURIComponent(sessionId)}/self-checks`).catch(() => ({ items: {} })),
          ]);
          if (!alive) return;
          session = ses;
          for (const k of Object.keys(selfChecksMap)) delete selfChecksMap[k];
          for (const [k, v] of Object.entries((sc && sc.items) || {})) selfChecksMap[Number(k)] = v;

          const titleEl = $('[data-sw-wr-rev-title]');
          const subEl = $('[data-sw-wr-rev-sub]');
          const retake = $('[data-sw-wr-rev-retake]');
          const name = session.exam_title || session.test_id || 'Bài Writing';
          if (titleEl) titleEl.textContent = name;
          if (subEl) subEl.textContent = 'Xem lại bài viết, số từ và số câu, tự rà theo tiêu chí chấm và điểm TOEIC Writing.';
          document.title = `${name} · Xem lại Writing · Nhịp TOEIC`;
          if (retake && session.exam_id) {
            retake.href = `#/sw/writing/${encodeURIComponent(session.exam_id)}/practice`;
            retake.hidden = false;
          }
          updateRetryWeakButton();
          renderSummary();
          renderItems();
        } catch (err) {
          if (!alive) return;
          // Lời báo + nút Thử lại; bộ máy đang khởi động thì tự tải lại khi sẵn sàng (giao-dien-5)
          loadFailure.fail(err);
        }
      }
      const loadFailure = TA.swSelfCheck && TA.swSelfCheck.loadGuard
        ? TA.swSelfCheck.loadGuard(ctx, {
          box: $('[data-sw-wr-rev-summary]'),
          lede: $('[data-sw-wr-rev-sub]'),
          reload: () => load(),
          fallback: 'Không tải được bài Writing.',
        })
        : { fail() {} };

      ctx.on('click', '[data-sw-wr-rev-toggle-all]', (e, btn) => {
        const rows = [...root.querySelectorAll('[data-sw-qrow]')];
        const openAll = rows.some((r) => !r.open);
        for (const r of rows) r.open = openAll;
        btn.textContent = openAll ? 'Đóng tất cả' : 'Mở tất cả';
      });

      ctx.on('click', '[data-sw-wr-submit-now]', async (e, btn) => {
        const ok = await TA.ui.confirm({
          title: 'Nộp bài Writing?',
          message: 'Nộp xong bạn không viết thêm được nữa. Bài sẽ được nộp với phần đã lưu.',
          confirmLabel: 'Nộp bài',
        });
        if (!ok || !alive) return;
        btn.disabled = true;
        try {
          await TA.sw.api.post(`/writing/sessions/${encodeURIComponent(sessionId)}/finish`, {});
          TA.ui.toast('Đã nộp bài Writing.');
          await load();
        } catch (err) {
          btn.disabled = false;
          TA.ui.toast((err && (err.userMessage || err.message)) || 'Không nộp được bài.', { type: 'error' });
        }
      });

      const itemsContainer = $('[data-sw-wr-rev-items]');
      if (itemsContainer && TA.swSelfCheck) {
        TA.swSelfCheck.bindSelfCheckEvents(itemsContainer, {
          kind: 'writing',
          sessionId,
          selfChecksMap,
          onChange: () => {
            if (!alive) return;
            updateRetryWeakButton();
            renderSummary();
            renderItems();
          },
        });
        TA.swSelfCheck.guardUnsaved(ctx, root);
      }

      if (TA.quickNote) TA.quickNote.bind(root, ctx);

      load();
    },
  });

  TA.swWritingReview = {
    writingMediaUrl,
    MAX_WRITING_SCORE,
  };
})(window.TA);
