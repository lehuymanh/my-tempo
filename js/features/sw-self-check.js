/**
 * Thành phần dùng chung cho Chặng P1b (G6) — Tự học Nói & Viết không cần chờ AI:
 *   - renderPracticeGuide(): khung gợi ý cấu trúc, cụm từ ăn điểm & bài mẫu (đóng sẵn trong <details>)
 *     hiển thị trong phòng luyện Speaking/Writing khi người học bật Chế độ tự luyện (?self=1).
 *   - renderSelfCheckCard(): bảng tự rà theo tiêu chí chấm ETS (danh sách tiêu chí, tự chấm điểm, đánh dấu cần luyện lại,
 *     ghi chú tự sửa, đối chiếu khung & bài mẫu) trong trang xem lại Speaking/Writing.
 *   - bindSelfCheckEvents(): nối sự kiện lưu/xoá tự đánh giá xuống SQLite bộ máy qua /api/sw/.../self-checks/{q}.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  function endpointFor(kind, sessionId, q) {
    const enc = encodeURIComponent(String(sessionId || ''));
    const base = kind === 'writing'
      ? `/writing/sessions/${enc}/self-checks`
      : `/sessions/${enc}/self-checks`;
    return q != null ? `${base}/${Number(q)}` : base;
  }

  /** Khung gợi ý gọn nhẹ trong phòng luyện khi bật Chế độ tự luyện (giữ tĩnh hoàn toàn, Q4). */
  function renderPracticeGuide(item, { timingItem = null, open = false } = {}) {
    if (!item || !TA.swGuide) return '';
    const g = TA.swGuide.guideForTask(item.task);
    if (!g) return '';
    const hints = TA.swGuide.itemHints(item, timingItem);
    const sampleText = hints.sampleText || g.sample;
    const sampleTitle = hints.sampleTitle || g.sampleLabel || 'Bài mẫu tham khảo';

    return html`
      <details class="sw-guide-panel" data-sw-practice-guide ${open ? 'open' : ''}>
        <summary class="sw-guide-panel__summary">
          <span>${TA.icon('book')}Gợi ý tự luyện: khung trả lời &amp; cụm từ ăn điểm</span>
          <span class="chip chip--outline">${g.title}</span>
        </summary>
        <div class="sw-guide-panel__body stack-sm">
          <p class="xs muted"><strong>Mục tiêu:</strong> ${g.goal}</p>

          ${hints.bullets.length ? html`
            <div class="sw-guide-sub">
              <h4 class="sw-rev-subhead">Gợi ý riêng cho câu này</h4>
              <ul class="sw-guide-list small">
                ${hints.bullets.map((b) => html`<li>${b}</li>`)}
              </ul>
            </div>` : ''}

          <div class="sw-guide-grid">
            <div class="sw-guide-sub">
              <h4 class="sw-rev-subhead">Khung trả lời nhanh</h4>
              <ol class="sw-guide-list small">
                ${g.outline.map((step) => html`<li>${step}</li>`)}
              </ol>
            </div>
            <div class="sw-guide-sub">
              <h4 class="sw-rev-subhead">Cụm từ &amp; mẫu câu ăn điểm</h4>
              <ul class="sw-phrase-list">
                ${g.phrases.map((p) => html`
                  <li class="sw-phrase-item">
                    <span class="sw-phrase-item__en" lang="en" data-sel-ctx>${p.en}</span>
                    <span class="xs muted">${p.vi}</span>
                  </li>`)}
              </ul>
              ${g.phrasesNote ? html`<p class="xs muted">${g.phrasesNote}</p>` : ''}
            </div>
          </div>

          ${sampleText ? html`
            <details class="sw-sample-disclosure">
              <summary class="xs muted">${sampleTitle} (chỉ mở sau khi tự nghĩ ý)</summary>
              <div class="sw-sample-text" lang="en" data-sel-ctx>${sampleText}</div>
            </details>` : ''}
        </div>
      </details>`;
  }

  /** Chip tóm tắt trạng thái tự rà trên dòng tiêu đề từng câu ở màn xem lại. */
  function renderSelfCheckChip(task, record) {
    if (!record || !TA.swGuide) return '';
    const maxS = TA.swGuide.maxScoreForTask(task);
    const parts = [];
    if (record.self_score !== null && record.self_score !== undefined) {
      parts.push(`Tự rà ${record.self_score}/${maxS}`);
    } else if (Array.isArray(record.checks) && record.checks.length) {
      const g = TA.swGuide.guideForTask(task);
      parts.push(`Tự rà ${record.checks.length}/${g ? g.checklist.length : record.checks.length}`);
    }
    if (record.needs_retry) parts.push('Cần luyện lại');
    if (!parts.length) return '';
    const tone = record.needs_retry ? 'chip--warn' : 'chip--info';
    return html`<span class="chip ${tone}" data-sw-sc-chip>${parts.join(' · ')}</span>`;
  }

  /** Điểm AI tổng hợp của câu (để so sánh tự rà vs AI khi đã chấm). */
  function aiScoreNumber(kind, aiGrade) {
    if (!aiGrade || typeof aiGrade !== 'object') return null;
    if (kind === 'writing') return aiGrade.score != null ? Number(aiGrade.score) : null;
    if (Array.isArray(aiGrade.scores) && aiGrade.scores.length) {
      return aiGrade.scores.reduce((acc, s) => acc + (Number(s && s.score) || 0), 0);
    }
    return null;
  }

  /** Điểm tự chấm thấp hơn 70% mức tối đa (ngưỡng "cần luyện lại"). */
  function lowScore(score, max) {
    return score !== null && score !== undefined && max > 0 && Number(score) / max < 0.7;
  }

  /** Dạng chuỗi của phần đã lưu (hoặc đang gõ) để biết khung có thay đổi chưa lưu không. */
  function baseSnapshot(p) {
    return JSON.stringify({
      c: [...(p.checks || [])].map(String).sort(),
      s: p.self_score === null || p.self_score === undefined ? null : Number(p.self_score),
      n: String(p.note || '').trim(),
      r: Boolean(p.needs_retry),
    });
  }

  /** Khung tự rà có thay đổi chưa lưu không (so với lúc vẽ hoặc lần lưu gần nhất). */
  function isBoxDirty(box) {
    if (!box || !box.dataset) return false;
    const base = box.getAttribute ? box.getAttribute('data-sw-sc-base') : null;
    if (base === null || base === undefined) return false;
    return baseSnapshot(readBoxPayload(box)) !== base;
  }

  /** Ô ghi chú 1 dòng (quick-note) có chữ gõ dở chưa lưu không. */
  function isQuickNoteDirty(form) {
    const input = form && form.querySelector ? form.querySelector('[data-qn-input]') : null;
    if (!input || !TA.notes || !TA.notes.cleanRef || !TA.notes.findByRef) return false;
    try {
      const d = form.dataset || {};
      const ref = TA.notes.cleanRef({ kind: d.qnKind || '', targetId: d.qnTarget || '', subId: d.qnSub || '', label: d.qnLabel || '', href: d.qnHref || '' });
      if (!ref) return false;
      const state = TA.store && TA.store.get ? TA.store.get() : null;
      const existing = state ? TA.notes.findByRef(state, ref) : null;
      return String(input.value || '').trim() !== String((existing && existing.body) || '').trim();
    } catch { return false; }
  }

  /** Còn phần tự rà hoặc ghi chú nào chưa lưu trong `scope` không. */
  function hasUnsaved(scope) {
    if (!scope || !scope.querySelectorAll) return false;
    return [...scope.querySelectorAll('[data-sw-sc-box]')].some(isBoxDirty)
      || [...scope.querySelectorAll('[data-qn-form]')].some(isQuickNoteDirty);
  }

  /**
   * Trang xem lại hỏi trước khi rời đi hoặc khi trang muốn vẽ lại (thêm thẻ từ, đổi dữ liệu) mà còn chữ/dấu tích chưa lưu.
   * keepDom: router không vẽ đè trang, chỉ báo để người học lưu trước.
   */
  function guardUnsaved(ctx, scope) {
    if (!ctx || typeof ctx.guard !== 'function') return;
    ctx.guard(() => (hasUnsaved(scope) ? {
      title: 'Chưa lưu phần tự rà',
      message: 'Bạn có phần tự rà hoặc ghi chú chưa lưu. Rời trang mà không lưu?',
      confirmLabel: 'Rời trang',
    } : false), { keepDom: true });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const onBeforeUnload = (e) => { if (hasUnsaved(scope)) e.preventDefault(); };
      window.addEventListener('beforeunload', onBeforeUnload);
      ctx.cleanup(() => window.removeEventListener('beforeunload', onBeforeUnload));
    }
  }

  /** Bảng tự rà theo tiêu chí chấm + bài mẫu đối chiếu + nút Luyện lại câu này trong màn xem lại. */
  function renderSelfCheckCard({ kind, item, timingItem = null, record = null, aiGrade = null, retryHref = '#/sw', hasPicture }) {
    if (!item || !TA.swGuide) return '';
    const g = TA.swGuide.guideForTask(item.task);
    if (!g) return '';
    const q = Number(item.q);
    const checked = new Set(Array.isArray(record && record.checks) ? record.checks : []);
    const selfScore = record && record.self_score !== null && record.self_score !== undefined
      ? Number(record.self_score) : null;
    const note = (record && record.note) || '';
    const needsRetry = Boolean(record && record.needs_retry);
    const aiNum = aiScoreNumber(kind, aiGrade);
    const hints = TA.swGuide.itemHints(item, timingItem);
    const sampleText = hints.sampleText || g.sample;
    const sampleTitle = hints.sampleTitle || g.sampleLabel || 'Bài mẫu đối chiếu';
    const checklist = TA.swGuide.checklistFor(item.task, { hasPicture });
    const scoreRange = Array.from({ length: g.maxScore + 1 }, (_, i) => i);
    const activeDesc = selfScore !== null && g.scaleDesc[selfScore] ? g.scaleDesc[selfScore] : g.goal;
    const savedChecks = Array.isArray(record && record.checks) ? record.checks : [];
    // Mức điểm và dấu "Cần luyện lại" đã lưu mà khớp với gợi ý theo các dấu tích thì vẫn do app tự chọn: tích thêm thì đi theo.
    const manualScore = selfScore !== null && selfScore !== TA.swGuide.suggestScore(item.task, savedChecks);
    const manualRetry = needsRetry !== lowScore(selfScore, g.maxScore);
    const base = baseSnapshot({ checks: savedChecks, self_score: selfScore, note, needs_retry: needsRetry });

    return html`
      <div class="sw-selfcheck" data-sw-sc-box="${q}" data-sw-sc-task="${item.task}" data-sw-sc-base="${base}" data-sw-sc-manual-score="${manualScore ? '1' : '0'}" data-sw-sc-manual-retry="${manualRetry ? '1' : '0'}">
        <div class="sw-selfcheck__head">
          <div>
            <h4 class="sw-rev-subhead">Tự rà theo tiêu chí chấm (không cần AI)</h4>
            <p class="xs muted">Tự kiểm tra câu trả lời theo đúng tiêu chí chấm và lưu vào máy để theo dõi tiến bộ${record && record.updated_at ? ` · Lưu lúc ${TA.sw.formatDateTime(record.updated_at)}` : ''}.</p>
          </div>
          <div class="row-wrap">
            ${aiNum !== null && selfScore !== null ? html`
              <span class="chip chip--outline">Tự rà ${selfScore}/${g.maxScore} · AI ${aiNum}/${g.maxScore}</span>` : ''}
            <a class="btn btn--sm" href="${retryHref}" data-sw-retry-q="${q}">${TA.icon('repeat')}Luyện lại câu này</a>
          </div>
        </div>

        <ul class="sw-sc-list">
          ${checklist.map((c) => html`
            <li class="sw-sc-item">
              <label class="check small">
                <input type="checkbox" data-sw-sc-check="${c.id}" ${checked.has(c.id) ? 'checked' : ''}>
                <span>
                  <strong>${c.label}</strong>
                  ${c.hint ? html`<span class="xs muted sw-sc-hint">${c.hint}</span>` : ''}
                </span>
              </label>
            </li>`)}
        </ul>

        <div class="sw-sc-score-row">
          <span class="xs muted">Tự chấm mức điểm (0–${g.maxScore}):</span>
          <div class="row-wrap" role="group" aria-label="Tự chấm điểm câu ${q}">
            ${scoreRange.map((n) => html`
              <button
                type="button"
                class="toggle sw-sc-score-btn"
                data-sw-sc-score="${n}"
                aria-pressed="${selfScore === n ? 'true' : 'false'}"
              >${n}</button>`)}
          </div>
          <p class="xs muted sw-sc-desc" data-sw-sc-desc>${activeDesc}</p>
        </div>

        <label class="check small">
          <input type="checkbox" data-sw-sc-retry ${needsRetry ? 'checked' : ''}>
          <span>Đánh dấu câu này <strong>cần luyện lại</strong> (đưa vào nút "Luyện lại câu chưa tốt")</span>
        </label>

        <div class="field">
          <label class="field__label xs" for="sw-sc-note-${q}">Ghi chú tự rút kinh nghiệm (tuỳ chọn)</label>
          <textarea
            id="sw-sc-note-${q}"
            class="input sw-sc-note"
            rows="2"
            maxlength="2000"
            placeholder="Ví dụ: quên âm cuối -s, chưa đính chính câu 9, cần thêm ví dụ cụ thể…"
            data-sw-sc-note
          >${note}</textarea>
        </div>

        <div class="row-wrap sw-sc-actions">
          <button type="button" class="btn btn--primary btn--sm" data-sw-sc-save="${q}">${TA.icon('check')}Lưu tự đánh giá</button>
          ${record ? html`<button type="button" class="btn btn--ghost btn--sm" data-sw-sc-del="${q}">Xoá tự rà</button>` : ''}
          <span class="xs muted" data-sw-sc-status></span>
        </div>

        <details class="sw-sample-disclosure">
          <summary class="xs muted">Xem gợi ý khung, cụm từ ăn điểm &amp; bài mẫu đối chiếu</summary>
          <div class="sw-guide-panel__body stack-sm">
            ${hints.bullets.length ? html`
              <div class="sw-guide-sub">
                <h5 class="sw-rev-subhead">Gợi ý sát đề cho câu ${q}</h5>
                <ul class="sw-guide-list small">
                  ${hints.bullets.map((b) => html`<li>${b}</li>`)}
                </ul>
              </div>` : ''}
            <div class="sw-guide-grid">
              <div class="sw-guide-sub">
                <h5 class="sw-rev-subhead">Khung trả lời gợi ý</h5>
                <ol class="sw-guide-list small">
                  ${g.outline.map((step) => html`<li>${step}</li>`)}
                </ol>
              </div>
              <div class="sw-guide-sub">
                <h5 class="sw-rev-subhead">Cụm từ ăn điểm</h5>
                <ul class="sw-phrase-list">
                  ${g.phrases.map((p) => html`
                    <li class="sw-phrase-item">
                      <span class="sw-phrase-item__en" lang="en" data-sel-ctx>${p.en}</span>
                      <span class="xs muted">${p.vi}</span>
                    </li>`)}
                </ul>
                ${g.phrasesNote ? html`<p class="xs muted">${g.phrasesNote}</p>` : ''}
              </div>
            </div>
            ${sampleText ? html`
              <div class="sw-guide-sub">
                <h5 class="sw-rev-subhead">${sampleTitle}</h5>
                <div class="sw-sample-text" lang="en" data-sel-ctx>${sampleText}</div>
              </div>` : ''}
          </div>
        </details>
      </div>`;
  }

  /** Đọc trạng thái hiện tại trên DOM của 1 khung tự rà. */
  function readBoxPayload(box) {
    const checks = [...box.querySelectorAll('[data-sw-sc-check]:checked')]
      .map((el) => el.dataset.swScCheck)
      .filter(Boolean);
    const activeBtn = box.querySelector('[data-sw-sc-score][aria-pressed="true"]');
    const self_score = activeBtn ? Number(activeBtn.dataset.swScScore) : null;
    const noteEl = box.querySelector('[data-sw-sc-note]');
    const retryEl = box.querySelector('[data-sw-sc-retry]');
    return {
      checks,
      self_score,
      note: noteEl ? String(noteEl.value || '').trim() : '',
      needs_retry: Boolean(retryEl && retryEl.checked),
    };
  }

  /** Gắn ủy quyền sự kiện cho mọi khung tự rà trong container xem lại. */
  function bindSelfCheckEvents(container, { kind, sessionId, selfChecksMap, onChange }) {
    if (!container) return;

    const markUnsaved = (box) => {
      const st = box.querySelector('[data-sw-sc-status]');
      if (st) st.textContent = isBoxDirty(box) ? 'Chưa lưu thay đổi.' : '';
    };

    const updateDesc = (box, score) => {
      const task = box.dataset.swScTask || '';
      const g = TA.swGuide && TA.swGuide.guideForTask(task);
      const descEl = box.querySelector('[data-sw-sc-desc]');
      if (!descEl || !g) return;
      descEl.textContent = score !== null && g.scaleDesc[score] ? g.scaleDesc[score] : g.goal;
    };

    const setScore = (box, score) => {
      for (const b of box.querySelectorAll('[data-sw-sc-score]')) {
        b.setAttribute('aria-pressed', String(score !== null && Number(b.dataset.swScScore) === score));
      }
      updateDesc(box, score);
    };

    /** "Cần luyện lại" do app tự tích đi theo mức điểm (lên hay xuống) cho tới khi người học tự đổi ô này. */
    const followRetry = (box) => {
      if (box.dataset.swScManualRetry === '1') return;
      const retryEl = box.querySelector('[data-sw-sc-retry]');
      if (!retryEl) return;
      const pressed = box.querySelector('[data-sw-sc-score][aria-pressed="true"]');
      const maxS = TA.swGuide ? TA.swGuide.maxScoreForTask(box.dataset.swScTask || '') : 3;
      retryEl.checked = lowScore(pressed ? Number(pressed.dataset.swScScore) : null, maxS);
    };

    container.addEventListener('change', (e) => {
      const retry = e.target.closest('[data-sw-sc-retry]');
      if (retry) {
        const box = retry.closest('[data-sw-sc-box]');
        if (!box) return;
        box.dataset.swScManualRetry = '1';
        markUnsaved(box);
        return;
      }
      const chk = e.target.closest('[data-sw-sc-check]');
      if (!chk) return;
      const box = chk.closest('[data-sw-sc-box]');
      if (!box || !TA.swGuide) return;
      // Mức gợi ý đi theo các dấu tích cho tới khi người học tự chọn mức điểm
      if (box.dataset.swScManualScore !== '1') {
        const task = box.dataset.swScTask || '';
        const checkedIds = [...box.querySelectorAll('[data-sw-sc-check]:checked')].map((el) => el.dataset.swScCheck);
        setScore(box, checkedIds.length ? TA.swGuide.suggestScore(task, checkedIds) : null);
        followRetry(box);
      }
      markUnsaved(box);
    });

    container.addEventListener('input', (e) => {
      if (!e.target.closest('[data-sw-sc-note]')) return;
      const box = e.target.closest('[data-sw-sc-box]');
      if (box) markUnsaved(box);
    });

    container.addEventListener('click', async (e) => {
      const scoreBtn = e.target.closest('[data-sw-sc-score]');
      if (scoreBtn) {
        const box = scoreBtn.closest('[data-sw-sc-box]');
        if (!box) return;
        const wasOn = scoreBtn.getAttribute('aria-pressed') === 'true';
        if (wasOn) {
          // Bỏ chọn mức điểm: quay lại để mức gợi ý đi theo các dấu tích
          box.dataset.swScManualScore = '0';
          const task = box.dataset.swScTask || '';
          const checkedIds = [...box.querySelectorAll('[data-sw-sc-check]:checked')].map((el) => el.dataset.swScCheck);
          setScore(box, checkedIds.length && TA.swGuide ? TA.swGuide.suggestScore(task, checkedIds) : null);
        } else {
          box.dataset.swScManualScore = '1';
          setScore(box, Number(scoreBtn.dataset.swScScore));
        }
        followRetry(box);
        markUnsaved(box);
        return;
      }

      const saveBtn = e.target.closest('[data-sw-sc-save]');
      if (saveBtn) {
        const q = Number(saveBtn.dataset.swScSave);
        const box = saveBtn.closest('[data-sw-sc-box]');
        if (!box || !q) return;
        const payload = readBoxPayload(box);
        const st = box.querySelector('[data-sw-sc-status]');
        saveBtn.disabled = true;
        if (st) st.textContent = 'Đang lưu…';
        try {
          const saved = await TA.sw.api.put(endpointFor(kind, sessionId, q), payload);
          selfChecksMap[q] = saved;
          // Còn chữ gõ thêm trong lúc lưu thì khung vẫn tính là chưa lưu, trang không vẽ đè
          if (box.isConnected !== false) box.setAttribute('data-sw-sc-base', baseSnapshot(payload));
          saveBtn.disabled = false;
          if (TA.ui) TA.ui.toast(`Đã lưu tự đánh giá câu ${q}.`, { type: 'ok' });
          if (typeof onChange === 'function') onChange(q);
        } catch (err) {
          saveBtn.disabled = false;
          const msg = err && err.message ? err.message : 'Không lưu được tự đánh giá.';
          if (st) st.textContent = msg;
          if (TA.ui) TA.ui.toast(msg, { type: 'error' });
        }
        return;
      }

      const delBtn = e.target.closest('[data-sw-sc-del]');
      if (delBtn) {
        const q = Number(delBtn.dataset.swScDel);
        if (!q) return;
        const ok = await TA.ui.confirm({ title: `Xoá tự đánh giá câu ${q}?`, message: 'Mức tự chấm và ghi chú của câu này bị xoá, không lấy lại được.', confirmLabel: 'Xoá', danger: true });
        if (!ok) return;
        delBtn.disabled = true;
        try {
          await TA.sw.api.del(endpointFor(kind, sessionId, q));
          delete selfChecksMap[q];
          // Đã xoá thì khung vẽ lại từ đầu, kể cả phần đang gõ dở
          const box = delBtn.closest('[data-sw-sc-box]');
          if (box) box.removeAttribute('data-sw-sc-base');
          if (TA.ui) TA.ui.toast(`Đã xoá tự đánh giá câu ${q}.`);
          if (typeof onChange === 'function') onChange(q, { removed: true });
        } catch (err) {
          delBtn.disabled = false;
          if (TA.ui) TA.ui.toast(err && err.message ? err.message : 'Không xoá được tự đánh giá.', { type: 'error' });
        }
      }
    });
  }

  // ---- Cập nhật danh sách câu tại chỗ ----

  const sigs = new WeakMap();   // phần tử -> chuỗi HTML lần vẽ gần nhất
  const PART_ATTR = 'data-sw-part';

  function focusSelector(el) {
    if (!el || !el.attributes) return null;
    for (const a of [...el.attributes]) {
      if (a.name.startsWith('data-sw-sc-') && a.name !== 'data-sw-sc-base' && !a.name.startsWith('data-sw-sc-manual')) {
        return a.value === '' ? `[${a.name}]` : `[${a.name}="${String(a.value).replace(/["\\]/g, '\\$&')}"]`;
      }
    }
    return null;
  }

  /** Thay phần tử `oldEl` bằng nội dung của `newEl`, giữ tiêu điểm ở cùng ô nếu có. */
  function swapPart(oldEl, newEl) {
    const act = typeof document !== 'undefined' ? document.activeElement : null;
    const focused = act && oldEl.contains(act) ? act : null;
    const sel = focused ? focusSelector(focused) : null;
    oldEl.innerHTML = newEl.innerHTML;
    sigs.set(oldEl, newEl.innerHTML);
    if (sel) {
      const again = oldEl.querySelector(sel);
      if (again && typeof again.focus === 'function') again.focus({ preventScroll: true });
    }
  }

  /**
   * Cập nhật danh sách câu từ chuỗi HTML mới mà không dựng lại những gì không đổi:
   * mỗi hàng chia thành phần tiêu đề, phần đề/điểm (data-sw-part="main"), khung tự rà ("self") và ghi chú nhanh ("note").
   * Phần nào có HTML y như lần vẽ trước thì để nguyên; khung tự rà đang có thay đổi chưa lưu và ghi chú nhanh thì không bị vẽ đè.
   * Hàng đang mở giữ nguyên trạng thái mở. Lần đầu (danh sách trống) vẽ cả danh sách, hàng mở theo `open`.
   */
  function patchRows(listEl, htmlText, { open = null } = {}) {
    if (!listEl) return;
    const tpl = document.createElement('template');
    tpl.innerHTML = htmlText;
    const fresh = [...tpl.content.querySelectorAll('[data-sw-qrow]')];
    const oldRows = new Map([...listEl.querySelectorAll('[data-sw-qrow]')].map((el) => [el.dataset.swQrow, el]));
    if (!oldRows.size) {
      listEl.innerHTML = htmlText;
      for (const row of listEl.querySelectorAll('[data-sw-qrow]')) {
        if (open && open.has(Number(row.dataset.swQrow))) row.open = true;
        const sum = row.querySelector(':scope > summary');
        if (sum) sigs.set(sum, sum.innerHTML);
        for (const part of row.querySelectorAll(`[${PART_ATTR}]`)) sigs.set(part, part.innerHTML);
      }
      return;
    }
    let prev = null;
    for (const nr of fresh) {
      const key = nr.dataset.swQrow;
      const old = oldRows.get(key);
      oldRows.delete(key);
      if (!old) {
        const at = prev ? prev.nextSibling : listEl.firstChild;
        listEl.insertBefore(nr, at);
        prev = nr;
        continue;
      }
      prev = old;
      const nSum = nr.querySelector(':scope > summary');
      const oSum = old.querySelector(':scope > summary');
      if (nSum && oSum && sigs.get(oSum) !== nSum.innerHTML) { oSum.innerHTML = nSum.innerHTML; sigs.set(oSum, nSum.innerHTML); }
      const oldParts = new Map([...old.querySelectorAll(`[${PART_ATTR}]`)].map((el) => [el.getAttribute(PART_ATTR), el]));
      for (const np of nr.querySelectorAll(`[${PART_ATTR}]`)) {
        const name = np.getAttribute(PART_ATTR);
        const op = oldParts.get(name);
        oldParts.delete(name);
        if (!op) {
          const body = old.querySelector('.sw-qrow__body');
          if (body) { body.appendChild(np.cloneNode(true)); const added = body.lastElementChild; if (added) sigs.set(added, np.innerHTML); }
          continue;
        }
        if (sigs.get(op) === np.innerHTML) continue;
        if (name === 'self') {
          const box = op.querySelector('[data-sw-sc-box]');
          if (box && isBoxDirty(box)) continue;
        } else if (name === 'note') {
          if (op.querySelector('[data-qn-form]')) continue;
        }
        swapPart(op, np);
      }
      for (const gone of oldParts.values()) gone.remove();
    }
    for (const gone of oldRows.values()) gone.remove();
  }

  /**
   * Hai trang xem lại (Speaking, Writing) khi không tải được bài làm: lời báo + nút Thử lại, thay cho dòng "Đang tải…" cũ.
   * Bộ máy đang khởi động (vừa bấm Khởi động lại, vừa mở Nhịp) thì nói rõ và tự tải lại khi bộ máy sẵn sàng, tối đa 2 phút.
   *   box, lede: ô tổng kết và dòng phụ của trang; reload(): tải lại từ đầu; fallback: lời báo khi lỗi không có chữ.
   * Trả { fail(err) }: gọi khi tải lỗi.
   */
  function loadGuard(ctx, { box, lede, reload, fallback, pollMs = 2000, maxMs = 2 * 60 * 1000 }) {
    let alive = true;
    let timer = null;
    let since = null;
    ctx.cleanup(() => { alive = false; clearTimeout(timer); });

    const show = (message, starting) => {
      if (lede) lede.textContent = starting ? 'Chờ bộ máy khởi động…' : 'Không tải được bài làm';
      if (!box) return;
      box.innerHTML = String(html`
        <div class="stack-sm" role="${starting ? 'status' : 'alert'}" data-sw-rev-loadfail>
          <p class="small ${starting ? 'muted' : 'sw-error-text'}">${message}</p>
          <div class="row-wrap">
            <button type="button" class="btn ${starting ? '' : 'btn--primary'} btn--sm" data-sw-rev-reload>${TA.icon('repeat')}Thử lại</button>
            <a class="btn btn--ghost btn--sm" href="#/sw?tab=attempts">Về Bài đã làm</a>
          </div>
        </div>`);
    };
    const STARTING_MSG = 'Bộ máy Nói & Viết đang khởi động. Trang sẽ tự tải lại khi bộ máy sẵn sàng.';

    async function poll() {
      if (!alive) return;
      if (Date.now() - since >= maxMs) {
        show('Bộ máy Nói & Viết khởi động quá lâu. Bấm "Thử lại", hoặc đóng Nhịp rồi mở lại.', false);
        return;
      }
      let st = null;
      try { st = await TA.sw.status(); } catch { st = null; }
      if (!alive) return;
      if (st && st.state === 'ready') { reload(); return; }
      if (st && (st.state === 'error' || st.state === 'missing')) {
        show(st.message || 'Bộ máy Nói & Viết chưa chạy được. Hãy mở lại Nhịp.', false);
        return;
      }
      timer = setTimeout(poll, pollMs);
    }

    ctx.on('click', '[data-sw-rev-reload]', () => {
      clearTimeout(timer);
      since = null;
      if (lede) lede.textContent = 'Đang tải chi tiết bài làm…';
      if (box) box.innerHTML = String(html`<p class="small muted">Đang tải…</p>`);
      reload();
    });

    return {
      async fail(err) {
        let st = null;
        try { st = await TA.sw.status(); } catch { st = null; }
        if (!alive) return;
        if (st && st.state === 'starting') {
          show(STARTING_MSG, true);
          if (since == null) since = Date.now();
          clearTimeout(timer);
          timer = setTimeout(poll, pollMs);
          return;
        }
        show((err && (err.userMessage || err.message)) || fallback, false);
      },
    };
  }

  TA.swSelfCheck = {
    loadGuard,
    endpointFor,
    renderPracticeGuide,
    renderSelfCheckChip,
    renderSelfCheckCard,
    readBoxPayload,
    bindSelfCheckEvents,
    patchRows,
    guardUnsaved,
    hasUnsaved,
    isBoxDirty,
  };
})(window.TA);
