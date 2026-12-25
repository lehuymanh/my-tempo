/**
 * Thành phần dùng chung cho Chặng P1b (G6) — Tự học Nói & Viết không cần chờ AI:
 *   - renderPracticeGuide(): khung gợi ý cấu trúc, cụm từ ăn điểm & bài mẫu (đóng sẵn trong <details>)
 *     hiển thị trong phòng luyện Speaking/Writing khi người học bật Chế độ tự luyện (?self=1).
 *   - renderSelfCheckCard(): bảng tự rà rubric ETS (checklist tiêu chí, tự chấm điểm, đánh dấu cần luyện lại,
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

  /** Bảng tự rà rubric + bài mẫu đối chiếu + nút Luyện lại câu này trong màn xem lại. */
  function renderSelfCheckCard({ kind, item, timingItem = null, record = null, aiGrade = null, retryHref = '#/sw' }) {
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
    const scoreRange = Array.from({ length: g.maxScore + 1 }, (_, i) => i);
    const activeDesc = selfScore !== null && g.scaleDesc[selfScore] ? g.scaleDesc[selfScore] : g.goal;

    return html`
      <div class="sw-selfcheck" data-sw-sc-box="${q}" data-sw-sc-task="${item.task}">
        <div class="sw-selfcheck__head">
          <div>
            <h4 class="sw-rev-subhead">Tự rà theo tiêu chí chấm (không cần AI)</h4>
            <p class="xs muted">
              Tự kiểm tra câu trả lời theo đúng tiêu chí chấm và lưu vào máy để theo dõi tiến bộ
              ${record && record.updated_at ? ` · Lưu lúc ${TA.sw.formatDateTime(record.updated_at)}` : ''}.
            </p>
          </div>
          <div class="row-wrap">
            ${aiNum !== null && selfScore !== null ? html`
              <span class="chip chip--outline">Tự rà ${selfScore}/${g.maxScore} · AI ${aiNum}/${g.maxScore}</span>` : ''}
            <a class="btn btn--sm" href="${retryHref}" data-sw-retry-q="${q}">${TA.icon('repeat')}Luyện lại câu này</a>
          </div>
        </div>

        <ul class="sw-sc-list">
          ${g.checklist.map((c) => html`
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

    const updateDesc = (box, score) => {
      const task = box.dataset.swScTask || '';
      const g = TA.swGuide && TA.swGuide.guideForTask(task);
      const descEl = box.querySelector('[data-sw-sc-desc]');
      if (!descEl || !g) return;
      descEl.textContent = score !== null && g.scaleDesc[score] ? g.scaleDesc[score] : g.goal;
    };

    container.addEventListener('change', (e) => {
      const chk = e.target.closest('[data-sw-sc-check]');
      if (!chk) return;
      const box = chk.closest('[data-sw-sc-box]');
      if (!box || !TA.swGuide) return;
      // Nếu người học chưa tự chọn mức điểm, gợi ý tự động mức điểm khớp checklist
      const hasScore = Boolean(box.querySelector('[data-sw-sc-score][aria-pressed="true"]'));
      const task = box.dataset.swScTask || '';
      const checkedIds = [...box.querySelectorAll('[data-sw-sc-check]:checked')].map((el) => el.dataset.swScCheck);
      if (!hasScore && checkedIds.length) {
        const sug = TA.swGuide.suggestScore(task, checkedIds);
        const btn = box.querySelector(`[data-sw-sc-score="${sug}"]`);
        if (btn) {
          btn.setAttribute('aria-pressed', 'true');
          updateDesc(box, sug);
        }
      }
      const st = box.querySelector('[data-sw-sc-status]');
      if (st) st.textContent = 'Chưa lưu thay đổi.';
    });

    container.addEventListener('input', (e) => {
      if (!e.target.closest('[data-sw-sc-note]')) return;
      const box = e.target.closest('[data-sw-sc-box]');
      const st = box && box.querySelector('[data-sw-sc-status]');
      if (st) st.textContent = 'Chưa lưu thay đổi.';
    });

    container.addEventListener('click', async (e) => {
      const scoreBtn = e.target.closest('[data-sw-sc-score]');
      if (scoreBtn) {
        const box = scoreBtn.closest('[data-sw-sc-box]');
        if (!box) return;
        const wasOn = scoreBtn.getAttribute('aria-pressed') === 'true';
        for (const b of box.querySelectorAll('[data-sw-sc-score]')) {
          b.setAttribute('aria-pressed', 'false');
        }
        const nextScore = wasOn ? null : Number(scoreBtn.dataset.swScScore);
        if (!wasOn) scoreBtn.setAttribute('aria-pressed', 'true');
        updateDesc(box, nextScore);
        // Nếu tự chấm thấp hơn 70%, gợi ý tự động tick "Cần luyện lại" nếu người học chưa chạm
        const task = box.dataset.swScTask || '';
        const maxS = TA.swGuide ? TA.swGuide.maxScoreForTask(task) : 3;
        const retryEl = box.querySelector('[data-sw-sc-retry]');
        if (retryEl && nextScore !== null && maxS > 0 && nextScore / maxS < 0.7) {
          retryEl.checked = true;
        }
        const st = box.querySelector('[data-sw-sc-status]');
        if (st) st.textContent = 'Chưa lưu thay đổi.';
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
          if (TA.ui) TA.ui.toast(`Đã lưu tự đánh giá câu ${q}.`, { type: 'ok' });
          if (typeof onChange === 'function') onChange();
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
          if (TA.ui) TA.ui.toast(`Đã xoá tự đánh giá câu ${q}.`);
          if (typeof onChange === 'function') onChange();
        } catch (err) {
          delBtn.disabled = false;
          if (TA.ui) TA.ui.toast(err && err.message ? err.message : 'Không xoá được tự đánh giá.', { type: 'error' });
        }
      }
    });
  }

  TA.swSelfCheck = {
    endpointFor,
    renderPracticeGuide,
    renderSelfCheckChip,
    renderSelfCheckCard,
    readBoxPayload,
    bindSelfCheckEvents,
  };
})(window.TA);
