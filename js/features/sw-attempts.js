/**
 * Tab Lịch sử bài làm Nói & Viết (#/sw?tab=attempts):
 * - Hợp nhất danh sách Speaking (GET /sessions) và Writing (GET /writing/sessions).
 * - Lọc theo loại (Speaking/Writing), trạng thái (Đã chấm / Chờ chấm / Đang phân tích / Đang làm), theo đề, tìm kiếm;
 *   hỗ trợ xem nhóm theo ngày (TA.sw.groupAttemptsByDay) hoặc nhóm theo đề.
 * - Nạp điểm rubric nền cho các lượt đã chấm mà không chặn vẽ lần đầu; xoá có xác nhận TA.ui.confirm.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const KIND_FILTERS = [
    { id: '', label: 'Tất cả' },
    { id: 'speaking', label: 'Speaking' },
    { id: 'writing', label: 'Writing' },
  ];

  const STATUS_FILTERS = [
    { id: '', label: 'Mọi trạng thái' },
    { id: 'graded', label: 'Đã chấm' },
    { id: 'pending_grade', label: 'Chờ chấm' },
    { id: 'analyzing', label: 'Đang phân tích' },
    { id: 'failed', label: 'Lỗi phân tích' },
    { id: 'in_progress', label: 'Đang làm' },
  ];

  const fold = (s) => TA.util.fold(s);

  function mergeAttempts(speakingList, writingList) {
    const out = [];
    for (const r of Array.isArray(speakingList) ? speakingList : []) {
      out.push(TA.sw.normalizeAttempt(r, 'speaking'));
    }
    for (const r of Array.isArray(writingList) ? writingList : []) {
      out.push(TA.sw.normalizeAttempt(r, 'writing'));
    }
    out.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || String(b.id).localeCompare(String(a.id)));
    return out;
  }

  function filterAttempts(attempts, { kind = '', status = '', exam = '', query = '' } = {}) {
    if (!Array.isArray(attempts)) return [];
    const k = String(kind || '').trim();
    const st = String(status || '').trim();
    const ex = String(exam || '').trim();
    const q = fold(String(query || '').trim());
    return attempts.filter((a) => {
      if (!a || typeof a !== 'object') return false;
      if (k && a.kind !== k) return false;
      if (st && (a.statusInfo ? a.statusInfo.id : TA.sw.attemptStatus(a).id) !== st) return false;
      if (ex && examKey(a) !== ex) return false;
      if (q) {
        const hay = `${fold(a.examTitle || '')} ${fold(a.id || '')} ${fold(a.examId || '')}`;
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  // Mỗi lượt lưu tên đề lúc làm bài: đổi tên đề rồi làm tiếp thì cùng một đề mang nhiều tên.
  // Gom theo mã đề (examId), lấy tên của lượt mới nhất (danh sách đã xếp mới → cũ) làm nhãn.
  const examKey = (a) => a.examId || a.examTitle || '';

  function examFilterOptions(attempts) {
    const map = new Map();
    for (const a of Array.isArray(attempts) ? attempts : []) {
      const id = examKey(a);
      if (!id) continue;
      if (!map.has(id)) map.set(id, { id, title: a.examTitle || a.examId, count: 0 });
      map.get(id).count += 1;
    }
    return [...map.values()];
  }

  function groupAttemptsByExam(attempts) {
    const map = new Map();
    for (const a of Array.isArray(attempts) ? attempts : []) {
      const key = `${a.kind}|${examKey(a)}`;
      if (!map.has(key)) map.set(key, { key, label: a.examTitle, kind: a.kind, items: [] });
      map.get(key).items.push(a);
    }
    return [...map.values()];
  }

  function attemptRoute(attempt) {
    if (!attempt || !attempt.id) return '#/sw';
    const enc = encodeURIComponent(attempt.id);
    return attempt.kind === 'writing' ? `#/sw/writing-review/${enc}` : `#/sw/review/${enc}`;
  }

  function scoreKey(attempt) {
    return `${attempt.kind}:${attempt.id}`;
  }

  function renderScoreBadge(attempt, scoreObj) {
    if (!scoreObj) return '';
    const formatted = TA.sw.formatScoreRange(scoreObj, { kind: attempt.kind });
    if (!formatted.text || formatted.text === '—') return '';
    return html`<span class="chip chip--accent sw-attempt-score">${formatted.text}</span>`;
  }

  function renderAttemptCard(a, scoreMap) {
    const st = a.statusInfo || TA.sw.attemptStatus(a);
    const kindLabel = a.kind === 'writing'
      ? 'Writing'
      : a.mode === 'video' ? 'Speaking · Video' : 'Speaking · Gói đề';
    const progressText = a.kind === 'writing'
      ? `Đã viết ${a.doneCount}/${a.itemCount} câu`
      : `Đã ghi ${a.doneCount}/${a.itemCount} câu`;
    const href = attemptRoute(a);
    const scoreObj = scoreMap.get(scoreKey(a)) || null;

    return html`
      <li class="card sw-attempt-card" data-sw-attempt-id="${a.id}" data-sw-attempt-kind="${a.kind}">
        <div class="sw-attempt-card__main">
          <div class="sw-attempt-card__head">
            <a class="sw-attempt-card__title" href="${href}">${a.examTitle}</a>
            <span class="chip ${st.chip}">${st.label}</span>
            <span class="chip chip--outline">${kindLabel}</span>
            ${a.practice ? html`<span class="chip">Luyện ${a.itemCount} câu</span>` : ''}
            <span data-sw-attempt-score="${scoreKey(a)}">${renderScoreBadge(a, scoreObj)}</span>
          </div>
          <div class="row-wrap sw-attempt-card__meta xs muted">
            <span>${TA.sw.formatDateTime(a.created_at)}</span>
            <span>·</span>
            <span>${progressText}</span>
            ${a.kind === 'speaking' && a.status === 'recorded' && a.analyzed_count != null
              ? html`<span>· Đã phân tích ${a.analyzed_count}/${a.itemCount}</span>` : ''}
            <span>·</span>
            <span class="sw-mono">Mã ${a.id}</span>
          </div>
        </div>
        <div class="row-wrap sw-attempt-card__actions">
          <a class="btn btn--primary btn--sm" href="${href}" data-sw-open-review>${TA.icon('eye')}${st.id === 'graded' ? 'Xem điểm rubric' : 'Xem & chấm'}</a>
          <button type="button" class="btn btn--ghost btn--danger btn--sm" data-sw-del-attempt="${a.id}" data-sw-del-kind="${a.kind}">${TA.icon('trash')}Xoá</button>
        </div>
      </li>`;
  }

  function renderAttemptsShell() {
    return html`
      <div class="stack sw-attempts-wrap" data-sw-attempts>
        <div class="stat-row sw-attempts-kpis" data-sw-attempts-kpis>
          <div class="stat"><span class="stat__label">Tổng lượt làm</span><span class="stat__value num" data-sw-kpi-total>0</span></div>
          <div class="stat"><span class="stat__label">Đã chấm rubric</span><span class="stat__value num" data-sw-kpi-graded>0</span></div>
          <div class="stat"><span class="stat__label">Chờ chấm / Phân tích</span><span class="stat__value num" data-sw-kpi-pending>0</span></div>
        </div>

        <div class="sw-toolbar sw-attempts-toolbar">
          <div class="sw-filter-group" role="group" aria-label="Lọc kỹ năng">
            ${KIND_FILTERS.map((f) => html`
              <button type="button" class="toggle" data-sw-att-kind="${f.id}" aria-pressed="${f.id === '' ? 'true' : 'false'}">${f.label}</button>`)}
          </div>
          <div class="sw-toolbar__right">
            <label class="sr-only" for="sw-att-status">Lọc trạng thái</label>
            <select id="sw-att-status" class="input input--sm sw-att-select" data-sw-att-status>
              ${STATUS_FILTERS.map((f) => html`<option value="${f.id}">${f.label}</option>`)}
            </select>
            <label class="sr-only" for="sw-att-exam">Lọc theo đề</label>
            <select id="sw-att-exam" class="input input--sm sw-att-select" data-sw-att-exam>
              <option value="">Tất cả đề</option>
            </select>
            <div class="segmented" role="group" aria-label="Cách gom nhóm">
              <button type="button" data-sw-att-group="day" aria-pressed="true">Theo ngày</button>
              <button type="button" data-sw-att-group="exam" aria-pressed="false">Theo đề</button>
            </div>
            <div class="input-group sw-search">
              ${TA.icon('search')}
              <label class="sr-only" for="sw-att-search">Tìm bài làm</label>
              <input id="sw-att-search" type="search" class="input input--sm" placeholder="Tìm theo tên đề hoặc mã bài…" autocomplete="off" data-sw-att-search>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-att-refresh>${TA.icon('repeat')}Làm mới</button>
          </div>
        </div>

        <div data-sw-att-list-slot>
          <p class="small muted">Đang tải lịch sử bài làm…</p>
        </div>
      </div>`;
  }

  function mountAttempts(root, ctx) {
    let alive = true;
    let pollTimer = null;
    const scoreCache = new Map();

    const state = {
      attempts: [],
      loaded: false,
      error: '',
      kind: '',
      status: '',
      exam: '',
      groupBy: 'day', // day | exam
      query: '',
    };

    const $ = (sel) => root.querySelector(sel);

    ctx.cleanup(() => {
      alive = false;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    });

    function updateExamSelect() {
      const sel = $('[data-sw-att-exam]');
      if (!sel) return;
      const opts = examFilterOptions(state.attempts);
      const cur = state.exam;
      sel.innerHTML = String(html`
        <option value="">Tất cả đề (${state.attempts.length})</option>
        ${opts.map((o) => html`<option value="${o.id}" ${o.id === cur ? 'selected' : ''}>${o.title} (${o.count})</option>`)}`);
    }

    function updateKpis() {
      const total = state.attempts.length;
      const graded = state.attempts.filter((a) => a.statusInfo.id === 'graded').length;
      const pending = state.attempts.filter((a) => a.statusInfo.id === 'pending_grade' || a.statusInfo.id === 'analyzing').length;
      const elT = $('[data-sw-kpi-total]');
      const elG = $('[data-sw-kpi-graded]');
      const elP = $('[data-sw-kpi-pending]');
      if (elT) elT.textContent = String(total);
      if (elG) elG.textContent = String(graded);
      if (elP) elP.textContent = String(pending);
    }

    function renderList() {
      const slot = $('[data-sw-att-list-slot]');
      if (!slot) return;
      updateKpis();

      if (state.error) {
        slot.innerHTML = String(html`<p class="small sw-error-text">${state.error}</p>`);
        return;
      }
      if (!state.loaded) {
        slot.innerHTML = String(html`<p class="small muted">Đang tải lịch sử bài làm…</p>`);
        return;
      }
      if (!state.attempts.length) {
        slot.innerHTML = String(html`
          <div class="card empty">
            <div class="empty__title">Chưa có bài Nói &amp; Viết nào</div>
            <p class="empty__text">Mở tab <strong>Thư viện &amp; Thêm đề</strong> rồi bấm <strong>Làm bài</strong> trên một đề sẵn sàng để bắt đầu.</p>
          </div>`);
        return;
      }

      const shown = filterAttempts(state.attempts, state);
      if (!shown.length) {
        slot.innerHTML = String(html`
          <div class="card empty">
            <div class="empty__title">Không có lượt làm nào khớp bộ lọc</div>
            <p class="empty__text">Thử đổi kỹ năng, trạng thái hoặc xoá từ khoá tìm kiếm.</p>
          </div>`);
        return;
      }

      const groups = state.groupBy === 'exam'
        ? groupAttemptsByExam(shown)
        : TA.sw.groupAttemptsByDay(shown);

      slot.innerHTML = String(html`
        <div class="stack sw-attempt-groups">
          ${groups.map((g) => html`
            <section class="stack-sm sw-attempt-group">
              <h3 class="sw-attempt-group__title">
                <span>${g.label}</span>
                <span class="xs muted">${g.items.length} lượt</span>
              </h3>
              <ul class="sw-attempt-list">
                ${g.items.map((a) => renderAttemptCard(a, scoreCache))}
              </ul>
            </section>`)}
        </div>`);

      hydrateScores(shown);
    }

    // Nạp điểm theo từng đợt 15 lượt cho tới hết danh sách đang hiện (không dừng ở 15 lượt đầu);
    // lượt đang nạp dở không gọi lại khi danh sách vẽ lại giữa chừng.
    const SCORE_BATCH = 15;
    const scoreInflight = new Set();
    async function hydrateScores(list) {
      const graded = list.filter((a) => a.statusInfo.id === 'graded'
        && !scoreCache.has(scoreKey(a)) && !scoreInflight.has(scoreKey(a)));
      for (let i = 0; i < graded.length && alive; i += SCORE_BATCH) {
        const batch = graded.slice(i, i + SCORE_BATCH);
        for (const a of batch) scoreInflight.add(scoreKey(a));
        await Promise.all(batch.map(async (a) => {
          const key = scoreKey(a);
          try {
            let scoreObj = null;
            if (a.kind === 'writing') {
              const detail = await TA.sw.api.get(`/writing/sessions/${encodeURIComponent(a.id)}`);
              scoreObj = detail && detail.summary && detail.summary.score ? detail.summary.score : null;
            } else {
              const gr = await TA.sw.api.get(`/sessions/${encodeURIComponent(a.id)}/grades`);
              scoreObj = gr && gr.summary && gr.summary.score ? gr.summary.score : null;
            }
            if (!alive) return;
            if (scoreObj) {
              scoreCache.set(key, scoreObj);
              const badgeSlot = [...root.querySelectorAll('[data-sw-attempt-score]')].find((el) => el.dataset.swAttemptScore === key);
              if (badgeSlot) badgeSlot.innerHTML = String(renderScoreBadge(a, scoreObj));
            }
          } catch { /* giữ trống nếu không đọc được */ } finally {
            scoreInflight.delete(key);
          }
        }));
      }
    }

    async function loadAttempts({ silent = false } = {}) {
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (!silent && !state.loaded) renderList();
      try {
        const [speaking, writing] = await Promise.all([
          TA.sw.api.get('/sessions'),
          TA.sw.api.get('/writing/sessions'),
        ]);
        if (!alive) return;
        state.attempts = mergeAttempts(speaking, writing);
        state.loaded = true;
        state.error = '';
        updateExamSelect();
        renderList();
        if (state.attempts.some((a) => a.statusInfo.id === 'analyzing')) {
          pollTimer = setTimeout(() => loadAttempts({ silent: true }), 4000);
        }
      } catch (err) {
        if (!alive) return;
        // Lần làm mới ngầm lỗi (bộ máy khởi động lại, 502 thoáng qua): giữ danh sách đang có và thử lại sau,
        // không thay cả danh sách bằng thông báo lỗi.
        if (silent && state.loaded && !state.error) {
          pollTimer = setTimeout(() => loadAttempts({ silent: true }), 8000);
          return;
        }
        state.loaded = true;
        state.error = (err && (err.userMessage || err.message)) || 'Không tải được danh sách bài đã làm.';
        renderList();
      }
    }

    // ---- Events ----
    ctx.on('click', '[data-sw-att-kind]', (e, btn) => {
      state.kind = btn.dataset.swAttKind || '';
      for (const b of root.querySelectorAll('[data-sw-att-kind]')) {
        b.setAttribute('aria-pressed', b.dataset.swAttKind === state.kind ? 'true' : 'false');
      }
      renderList();
    });

    ctx.on('change', '[data-sw-att-status]', (e, sel) => {
      state.status = sel.value || '';
      renderList();
    });

    ctx.on('change', '[data-sw-att-exam]', (e, sel) => {
      state.exam = sel.value || '';
      renderList();
    });

    ctx.on('click', '[data-sw-att-group]', (e, btn) => {
      state.groupBy = btn.dataset.swAttGroup === 'exam' ? 'exam' : 'day';
      for (const b of root.querySelectorAll('[data-sw-att-group]')) {
        b.setAttribute('aria-pressed', b.dataset.swAttGroup === state.groupBy ? 'true' : 'false');
      }
      renderList();
    });

    ctx.on('input', '[data-sw-att-search]', (e, input) => {
      state.query = input.value || '';
      renderList();
    });

    ctx.on('click', '[data-sw-att-refresh]', () => {
      scoreCache.clear();
      loadAttempts();
    });

    ctx.on('click', '[data-sw-del-attempt]', async (e, btn) => {
      const id = btn.dataset.swDelAttempt;
      const kind = btn.dataset.swDelKind;
      const item = state.attempts.find((x) => x.id === id && x.kind === kind);
      const ok = await TA.ui.confirm({
        title: 'Xoá bài làm này?',
        message: `Xoá lượt làm "${(item && item.examTitle) || id}" (${kind === 'writing' ? 'Writing' : 'Speaking'}) cùng toàn bộ bản ghi và kết quả chấm? Không thể hoàn tác.`,
        confirmLabel: 'Xoá bài làm',
        cancelLabel: 'Huỷ',
        danger: true,
      });
      if (!ok) return;
      btn.disabled = true;
      try {
        const path = kind === 'writing'
          ? `/writing/sessions/${encodeURIComponent(id)}`
          : `/sessions/${encodeURIComponent(id)}`;
        await TA.sw.api.del(path);
        if (!alive) return;
        scoreCache.delete(`${kind}:${id}`);
        TA.ui.toast('Đã xoá bài làm.');
        await loadAttempts({ silent: true });
      } catch (err) {
        if (!alive) return;
        if (err && err.status === 404) {
          // Thẻ cũ: bài đã bị xoá ở tab khác. Làm mới để thẻ biến mất thay vì báo lỗi mãi.
          scoreCache.delete(`${kind}:${id}`);
          TA.ui.toast('Bài làm này đã được xoá trước đó. Đã làm mới danh sách.');
          await loadAttempts({ silent: true });
          return;
        }
        btn.disabled = false;
        TA.ui.toast((err && (err.userMessage || err.message)) || 'Không xoá được bài làm.', { type: 'error' });
      }
    });

    loadAttempts();
  }

  if (TA.sw && typeof TA.sw.registerSection === 'function') {
    TA.sw.registerSection({
      id: 'attempts',
      label: 'Bài đã làm',
      icon: 'clipboard',
      order: 20,
      render: renderAttemptsShell,
      mount: mountAttempts,
    });
  }

  TA.swAttempts = {
    mergeAttempts,
    filterAttempts,
    examFilterOptions,
    groupAttemptsByExam,
    attemptRoute,
  };
})(window.TA);
