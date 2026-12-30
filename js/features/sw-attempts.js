/** Tab Lịch sử bài làm Nói & Viết (#/sw?tab=attempts): gộp Speaking/Writing, lọc, nhóm theo ngày/đề và nạp điểm nền. */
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

  // Lựa chọn lọc, kiểu nhóm và ô tìm: giữ lại khi mở một bài rồi quay về (trang vẽ lại từ đầu mỗi lần vào). Chỉ trong phiên này.
  const remembered = { kind: '', status: '', exam: '', groupBy: 'day', query: '' };

  // ---------- Tổng quan theo dạng câu (TA.sw.attemptsOverview): ô từng dạng, đường xu hướng, điểm theo thời gian ----------
  const dec = (v) => (v == null ? '–' : String(v).replace('.', ','));
  const qLabel = (s) => String(s == null ? '' : s).replace(/Q(\d)/g, 'Câu $1');   // "Q1–2" → "Câu 1–2"
  const bandOf = (p) => (p == null ? 'none' : p >= 80 ? 'good' : p >= 60 ? 'mid' : 'low');

  function overviewTile(t, weakest) {
    const head = html`<div class="hist-part__head"><b>${qLabel(t.qRange)}</b> <span class="muted small">${t.label}</span></div>`;
    if (!t.n) return html`<li class="hist-part is-empty">${head}<p class="small muted">Chưa có câu được chấm</p></li>`;
    const d = t.last && t.prev ? Math.round((t.last.avg - t.prev.avg) * 10) / 10 : null;
    return html`<li class="hist-part hist-band-${bandOf(t.pct)}${weakest ? ' is-weakest' : ''}">
      ${head}${weakest ? html`<span class="chip chip--warn hist-part__flag">Nên luyện</span>` : ''}
      <div class="hist-part__pct num">${dec(t.avg)}<span class="hist-part__max">/${t.maxScore}</span></div>
      <div class="hist-part__bar" role="img" aria-label="Điểm trung bình một câu ${dec(t.avg)} trên ${t.maxScore}"><span style="width:${Math.max(0, Math.min(100, t.pct || 0))}%"></span></div>
      ${t.trend.length > 1 ? html`<div class="hist-part__spark">${TA.views.sparkline(t.trend, { w: 148, h: 30 })}</div>` : ''}
      <div class="hist-part__meta xs">
        <span>${t.runs} lượt · ${t.n} câu</span>
        ${d != null ? html`<span class="hist-trend hist-trend--${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}" title="Lượt gần nhất so với lượt trước, điểm trung bình một câu">${d > 0 ? `▲ +${dec(d)}` : d < 0 ? `▼ −${dec(-d)}` : '= 0'}</span>` : ''}
      </div>
    </li>`;
  }

  function overviewHtml(ov) {
    const group = (kind, label) => {
      const ts = ov.tasks.filter((t) => t.kind === kind);
      // Dạng điểm thấp nhất được gắn nhãn, kể cả khi mới có 1 câu (trước đây bỏ qua dạng ít câu nên nhãn rơi vào dạng khác điểm cao hơn)
      const done = ts.filter((t) => t.n >= 1 && t.pct != null);
      const low = done.length > 1 ? done.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;
      const weakest = low && low.pct < 80 ? low : null; // đã tốt cả (từ 80% thang) thì không gắn "Nên luyện"
      return html`<section class="hist-sec hist-sec--${kind}"><h3 class="hist-label">${label}</h3><ol class="hist-parts">${ts.map((t) => overviewTile(t, t === weakest))}</ol></section>`;
    };
    const chart = (kind, label) => (ov.timeline[kind].length
      ? html`<div class="sw-ov-chart"><div class="hist-label">${label} theo thời gian <span class="muted">(điểm quy đổi 0–200)</span></div><div class="chart-slot" style="--chart-h:170px" data-chart="sw-${kind}"></div></div>`
      : '');
    return html`<div class="card__head"><div><h2 class="card__title">Tổng quan theo dạng câu</h2><span class="card__hint">từ ${ov.graded} lượt đã chấm</span></div>
        <button type="button" class="btn btn--sm" data-sw-ov-ai title="Sao chép điểm theo dạng câu và điểm quy đổi gần đây (không chép bài nói, bài viết) để dán cho Claude, ChatGPT… nhờ phân tích.">${TA.icon('spark')}Nhờ AI phân tích</button></div>
      ${ov.timeline.speaking.length || ov.timeline.writing.length ? html`<div class="sw-ov-charts">${chart('speaking', 'Speaking')}${chart('writing', 'Writing')}</div>` : ''}
      ${group('speaking', 'Speaking · 11 câu')}${group('writing', 'Writing · 8 câu')}
      <p class="xs muted hist-note">Điểm trung bình một câu theo thang chấm của dạng đó (Speaking câu 1–10: 0–3, câu 11: 0–5; Writing câu 1–5: 0–3, câu 6–7: 0–4, câu 8: 0–5). Màu: từ 80% thang tốt, từ 60% khá, dưới 60% nên luyện thêm. Đường nhỏ: điểm từng lượt, cũ → mới.</p>`;
  }

  function overviewAiText(ov) {
    const L = [`Kết quả luyện TOEIC Speaking & Writing của tôi (xuất từ ứng dụng Nhịp ngày ${TA.util.fmtDate(TA.util.todayISO(), 'numeric')}): ${ov.graded} lượt đã chấm.`];
    for (const [kind, label] of [['speaking', 'Speaking'], ['writing', 'Writing']]) {
      L.push('', `${label} theo dạng câu (điểm trung bình một câu / tối đa, lượt gần nhất so với lượt trước):`);
      for (const t of ov.tasks.filter((x) => x.kind === kind)) {
        if (!t.n) { L.push(`- ${t.qRange} ${t.label}: chưa có câu được chấm`); continue; }
        const d = t.last && t.prev ? Math.round((t.last.avg - t.prev.avg) * 10) / 10 : null;
        L.push(`- ${t.qRange} ${t.label}: ${dec(t.avg)}/${t.maxScore} (${t.n} câu, ${t.runs} lượt)${d != null ? `, lượt gần nhất ${d >= 0 ? '+' : '−'}${dec(Math.abs(d))}` : ''}`);
      }
      const tl = ov.timeline[kind].slice(-6);
      if (tl.length) L.push(`Điểm quy đổi ${label} gần đây: ${tl.map((x) => `${x.mid} (${TA.util.fmtDate(x.day, 'short')})`).join(', ')}`);
    }
    L.push('', 'Nhờ bạn: 1) chỉ ra dạng câu tôi yếu nhất và nguyên nhân có thể (phát âm, ngữ pháp, ý, tổ chức bài); 2) lập kế hoạch luyện 2 tuần cho Speaking và Writing, mỗi ngày 30 phút; 3) với mỗi dạng yếu, cho một khung trả lời mẫu và lỗi hay gặp cần tránh. Trả lời bằng tiếng Việt.');
    return L.join('\n');
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* thử cách cũ */ }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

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
          <a class="btn btn--primary btn--sm" href="${href}" data-sw-open-review>${TA.icon('eye')}${st.id === 'graded' ? 'Xem điểm' : 'Xem & chấm'}</a>
          <button type="button" class="btn btn--ghost btn--danger btn--sm" data-sw-del-attempt="${a.id}" data-sw-del-kind="${a.kind}">${TA.icon('trash')}Xoá</button>
        </div>
      </li>`;
  }

  function renderAttemptsShell() {
    return html`
      <div class="stack sw-attempts-wrap" data-sw-attempts>
        <div class="stat-row sw-attempts-kpis" data-sw-attempts-kpis>
          <div class="stat"><span class="stat__label">Tổng lượt làm</span><span class="stat__value num" data-sw-kpi-total>0</span></div>
          <div class="stat"><span class="stat__label">Đã chấm <button type="button" class="link-btn" data-sw-ov-jump hidden>xem theo dạng câu</button></span><span class="stat__value num" data-sw-kpi-graded>0</span></div>
          <div class="stat"><span class="stat__label">Chờ chấm / Phân tích</span><span class="stat__value num" data-sw-kpi-pending>0</span></div>
        </div>

        <div class="sw-toolbar sw-attempts-toolbar">
          <div class="sw-filter-group" role="group" aria-label="Lọc kỹ năng">
            ${KIND_FILTERS.map((f) => html`
              <button type="button" class="toggle" data-sw-att-kind="${f.id}" aria-pressed="${f.id === remembered.kind ? 'true' : 'false'}">${f.label}</button>`)}
          </div>
          <div class="sw-toolbar__right">
            <label class="sr-only" for="sw-att-status">Lọc trạng thái</label>
            <select id="sw-att-status" class="input input--sm sw-att-select" data-sw-att-status>
              ${STATUS_FILTERS.map((f) => html`<option value="${f.id}" ${f.id === remembered.status ? 'selected' : ''}>${f.label}</option>`)}
            </select>
            <label class="sr-only" for="sw-att-exam">Lọc theo đề</label>
            <select id="sw-att-exam" class="input input--sm sw-att-select" data-sw-att-exam>
              <option value="">Tất cả đề</option>
            </select>
            <div class="segmented" role="group" aria-label="Cách gom nhóm">
              <button type="button" data-sw-att-group="day" aria-pressed="${remembered.groupBy === 'day' ? 'true' : 'false'}">Theo ngày</button>
              <button type="button" data-sw-att-group="exam" aria-pressed="${remembered.groupBy === 'exam' ? 'true' : 'false'}">Theo đề</button>
            </div>
            <div class="input-group sw-search">
              ${TA.icon('search')}
              <label class="sr-only" for="sw-att-search">Tìm bài làm</label>
              <input id="sw-att-search" type="search" class="input input--sm" placeholder="Tìm theo tên đề hoặc mã bài…" autocomplete="off" value="${remembered.query}" data-sw-att-search>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-att-refresh>${TA.icon('repeat')}Làm mới</button>
          </div>
        </div>

        <div data-sw-att-list-slot>
          <p class="small muted">Đang tải lịch sử bài làm…</p>
        </div>

        <section class="card sw-overview" data-sw-overview hidden aria-label="Tổng quan theo dạng câu"></section>
      </div>`;
  }

  function mountAttempts(root, ctx) {
    let alive = true;
    let pollTimer = null;
    const scoreCache = new Map();
    const gradeCache = new Map(); // `${kind}:${id}` → { [số câu]: bản chấm } cho tổng quan theo dạng câu
    let ovCleanups = [];

    const state = {
      attempts: [],
      loaded: false,
      error: '',
      ...remembered, // kind, status, exam, groupBy (day | exam), query: lấy lại lựa chọn của lần vào trước
    };
    const keep = () => { Object.assign(remembered, { kind: state.kind, status: state.status, exam: state.exam, groupBy: state.groupBy, query: state.query }); };

    const $ = (sel) => root.querySelector(sel);

    ctx.cleanup(() => {
      alive = false;
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    });

    function updateExamSelect() {
      const sel = $('[data-sw-att-exam]');
      if (!sel) return;
      const opts = examFilterOptions(state.attempts);
      if (state.exam && !opts.some((o) => o.id === state.exam)) { state.exam = ''; keep(); }   // đề đã nhớ không còn: về "Tất cả đề"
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
      const jump = $('[data-sw-ov-jump]');
      if (jump) jump.hidden = !graded;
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
    let scoreWarnShown = false; // báo lỗi nạp điểm một lần mỗi lần gắn trang, không lặp.
    async function hydrateScores(list) {
      const graded = list.filter((a) => a.statusInfo.id === 'graded'
        && !scoreCache.has(scoreKey(a)) && !scoreInflight.has(scoreKey(a)));
      // Giữ chỗ cả danh sách ngay từ đầu: lời gọi khác chen vào giữa các đợt (danh sách vẽ lại, khung tổng quan nạp
      // 40 lượt gần nhất) không nạp lại những lượt của đợt sau
      for (const a of graded) scoreInflight.add(scoreKey(a));
      let failedCount = 0;
      for (let i = 0; i < graded.length && alive; i += SCORE_BATCH) {
        const batch = graded.slice(i, i + SCORE_BATCH);
        await Promise.all(batch.map(async (a) => {
          const key = scoreKey(a);
          try {
            let scoreObj = null;
            if (a.kind === 'writing') {
              const detail = await TA.sw.api.get(`/writing/sessions/${encodeURIComponent(a.id)}`);
              scoreObj = detail && detail.summary && detail.summary.score ? detail.summary.score : null;
              if (detail && detail.grades && typeof detail.grades === 'object') gradeCache.set(key, detail.grades);
            } else {
              const gr = await TA.sw.api.get(`/sessions/${encodeURIComponent(a.id)}/grades`);
              scoreObj = gr && gr.summary && gr.summary.score ? gr.summary.score : null;
              if (gr && Array.isArray(gr.grades)) gradeCache.set(key, Object.fromEntries(gr.grades.filter((g) => g && g.q != null).map((g) => [g.q, g])));
            }
            if (!alive) return;
            if (scoreObj) {
              scoreCache.set(key, scoreObj);
              const badgeSlot = [...root.querySelectorAll('[data-sw-attempt-score]')].find((el) => el.dataset.swAttemptScore === key);
              if (badgeSlot) badgeSlot.innerHTML = String(renderScoreBadge(a, scoreObj));
            }
          } catch { failedCount += 1; } finally { // đếm lỗi thay vì bỏ qua im lặng.
            scoreInflight.delete(key);
          }
        }));
      }
      if (alive && failedCount > 0 && !scoreWarnShown) {
        scoreWarnShown = true;
        TA.ui.toast(`Không đọc được điểm của ${failedCount} lượt (mất kết nối tới bộ máy?). Tải lại trang để thử lại.`, { type: 'error', timeout: 8000 });
      }
      if (alive) renderOverview();
    }

    /** Tổng quan theo dạng câu: nạp điểm 40 lượt đã chấm gần nhất (dùng chung bộ đệm điểm của danh sách) rồi vẽ. */
    function hydrateForOverview() {
      hydrateScores(state.attempts.filter((a) => a.statusInfo.id === 'graded').slice(0, 40));
    }

    let ovDrawn = '';
    function renderOverview() {
      const box = $('[data-sw-overview]');
      if (!box) return;
      const ov = TA.sw.attemptsOverview(state.attempts, gradeCache, scoreCache);
      const sig = JSON.stringify(ov);
      if (sig === ovDrawn) return;   // làm mới ngầm mỗi 4 giây: điểm không đổi thì để yên
      ovDrawn = sig;
      for (const c of ovCleanups) c();
      ovCleanups = [];
      if (!ov.tasks.some((t) => t.n) && !ov.timeline.speaking.length && !ov.timeline.writing.length) {
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      box.hidden = false;
      box.innerHTML = String(overviewHtml(ov));
      for (const kind of ['speaking', 'writing']) {
        const slot = box.querySelector(`[data-chart="sw-${kind}"]`);
        const tl = ov.timeline[kind];
        if (!slot || !tl.length) continue;
        ovCleanups.push(TA.viz.line(slot, {
          labels: tl.map((x) => TA.util.fmtDate(x.day, 'short')),
          tipLabel: (i) => `${tl[i].title} · ${TA.util.fmtDate(tl[i].day, 'numeric')}`,
          aria: `Điểm quy đổi ${kind === 'writing' ? 'Writing' : 'Speaking'} theo thời gian`,
          series: [{ name: kind === 'writing' ? 'W' : 'S', color: kind === 'writing' ? 'var(--info)' : 'var(--accent)', values: tl.map((x) => x.mid) }],
          yMin: 0, yMax: 200, height: 170,
        }));
      }
    }
    ctx.cleanup(() => { for (const c of ovCleanups) c(); ovCleanups = []; });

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
        hydrateForOverview();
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
    ctx.on('click', '[data-sw-ov-jump]', () => { const box = $('[data-sw-overview]'); if (box) box.scrollIntoView({ behavior: TA.motion && TA.motion.reduced() ? 'auto' : 'smooth', block: 'start' }); });
    ctx.on('click', '[data-sw-att-kind]', (e, btn) => {
      state.kind = btn.dataset.swAttKind || '';
      keep();
      for (const b of root.querySelectorAll('[data-sw-att-kind]')) {
        b.setAttribute('aria-pressed', b.dataset.swAttKind === state.kind ? 'true' : 'false');
      }
      renderList();
    });

    ctx.on('change', '[data-sw-att-status]', (e, sel) => {
      state.status = sel.value || '';
      keep();
      renderList();
    });

    ctx.on('change', '[data-sw-att-exam]', (e, sel) => {
      state.exam = sel.value || '';
      keep();
      renderList();
    });

    ctx.on('click', '[data-sw-att-group]', (e, btn) => {
      state.groupBy = btn.dataset.swAttGroup === 'exam' ? 'exam' : 'day';
      keep();
      for (const b of root.querySelectorAll('[data-sw-att-group]')) {
        b.setAttribute('aria-pressed', b.dataset.swAttGroup === state.groupBy ? 'true' : 'false');
      }
      renderList();
    });

    ctx.on('input', '[data-sw-att-search]', (e, input) => {
      state.query = input.value || '';
      keep();
      renderList();
    });

    ctx.on('click', '[data-sw-ov-ai]', async () => {
      const ok = await copyText(overviewAiText(TA.sw.attemptsOverview(state.attempts, gradeCache, scoreCache)));
      TA.ui.toast(ok ? 'Đã sao chép tóm tắt. Dán vào Claude, ChatGPT… để nhờ phân tích và lập kế hoạch luyện.' : 'Không sao chép được, thử lại.', { type: ok ? 'ok' : 'error', timeout: 7000 });
    });

    ctx.on('click', '[data-sw-att-refresh]', () => {
      scoreCache.clear();
      gradeCache.clear();
      loadAttempts();
    });

    ctx.on('click', '[data-sw-del-attempt]', async (e, btn) => {
      const id = btn.dataset.swDelAttempt;
      const kind = btn.dataset.swDelKind;
      const item = state.attempts.find((x) => x.id === id && x.kind === kind);
      const ok = await TA.ui.confirm({
        title: 'Xoá bài làm này?',
        message: `Xoá lượt làm "${(item && item.examTitle) || id}" (${kind === 'writing' ? 'Writing' : 'Speaking'}) cùng ${kind === 'writing' ? 'bài viết' : 'bản ghi âm'} và kết quả chấm? Không thể hoàn tác.`,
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
    overviewHtml,
    overviewAiText,
    mergeAttempts,
    filterAttempts,
    examFilterOptions,
    groupAttemptsByExam,
    attemptRoute,
  };
})(window.TA);
