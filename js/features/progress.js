/**
 * Tiến độ — điểm thi thử so với mục tiêu, Listening/Reading, từ vựng tích luỹ,
 * nhịp học, độ chính xác theo Part.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;

  function swSummaryEnabled() {
    return !!(TA.sw && typeof TA.sw.fetchSummary === 'function' && (TA.sw.enabled || (TA.sw.api && TA.sw.api.enabled)));
  }

  function skillValueText(sk) {
    const suffix = `/${sk.scaleMax}`;
    let raw = '';
    if (sk.rangeText) raw = String(sk.rangeText);
    else if (sk.score != null && Number.isFinite(Number(sk.score))) raw = U.fmtNum(Number(sk.score));
    if (!raw) return '—';
    return raw.endsWith(suffix) ? raw.slice(0, -suffix.length) : raw;
  }

  function skillDetailText(sk, swOnline) {
    if (!sk.available && !swOnline && (sk.id === 'speaking' || sk.id === 'writing' || sk.scaleMax === 200)) {
      return sk.detail && sk.detail.includes('Nhịp TOEIC') ? sk.detail : 'Mở bằng biểu tượng Nhịp TOEIC';
    }
    return sk.detail || (sk.available ? 'Chưa có bài chấm' : 'Mở bằng biểu tượng Nhịp TOEIC');
  }

  function renderFourSkillsGrid(data, swOnline) {
    const skills = data && Array.isArray(data.skills) ? data.skills : [];
    if (!skills.length) {
      return html`<p class="small muted">Chưa có dữ liệu 4 kỹ năng.</p>`;
    }
    return html`<div class="skills-grid">${skills.map((sk) => {
      const val = skillValueText(sk);
      const pct = U.clamp(Number(sk.pct) || 0, 0, 100);
      const detail = skillDetailText(sk, swOnline);
      const unavail = sk.available === false;
      const href = U.safeUrl(sk.href || '#/progress');
      return html`<div class="skill-tile${unavail ? ' is-unavailable' : ''}">
        <div class="skill-tile__head">
          <span class="skill-tile__label">${sk.label}</span>
          <a class="link-btn" href="${href}">${unavail && !swOnline ? 'Nói & Viết' : 'Mở'} ${TA.icon('arrow-right')}</a>
        </div>
        <div class="skill-tile__score num">${val}<small> / ${sk.scaleMax}</small></div>
        ${sk.target != null ? html`<div class="skill-tile__target">Mục tiêu ${sk.target}</div>` : ''}
        ${V.meter(pct, 100, { label: `${sk.label}: ${val} trên ${sk.scaleMax}` })}
        <div class="skill-tile__detail">${detail}</div>
      </div>`;
    })}</div>`;
  }

  function formatPartLine(p) {
    if (!p) return 'Chưa đủ dữ liệu';
    const id = p.part && typeof p.part === 'object' ? p.part.id : (p.part ?? p.id);
    const name = p.part && typeof p.part === 'object' ? p.part.name : p.name;
    const pct = p.pct != null ? U.fmtPct(p.pct) : '–';
    const frac = p.total ? ` (${p.correct}/${p.total})` : '';
    return `Part ${id}${name ? ` · ${name}` : ''} — ${pct}${frac}`;
  }

  function formatErrorType(it) {
    if (Array.isArray(it)) {
      const def = TA.toeic && TA.toeic.errorType ? TA.toeic.errorType(it[0]) : null;
      return { label: (def && def.label) || String(it[0] || ''), count: Number(it[1]) || 0 };
    }
    const code = it.type || it.id || '';
    const def = TA.toeic && TA.toeic.errorType ? TA.toeic.errorType(code) : null;
    return { label: it.label || (def && def.label) || String(code), count: Number(it.count ?? it.n) || 0 };
  }

  /**
   * swPending: đang chờ số liệu Nói & Viết từ máy chủ. Giữ sẵn ô của nó (khung chờ) để khi số về, hàng số liệu không
   * đổi bố cục (không xô các khối bên dưới).
   */
  function renderWeeklyDigestBody(d, { swPending = false } = {}) {
    if (!d) return html`<p class="small muted">Chưa có dữ liệu tổng kết tuần.</p>`;
    const m = d.mistakes || {};
    const topErrors = Array.isArray(m.topErrorTypes) ? m.topErrorTypes.map(formatErrorType).filter((x) => x.label) : [];
    const swTotal7d = d.sw ? ((d.sw.speakingCount || 0) + (d.sw.writingCount || 0) || (d.sw.recent7dCount || 0)) : 0;
    const swGraded7d = d.sw ? (d.sw.gradedCount ?? d.sw.graded7d ?? 0) : 0;
    const hasSw = !!(d.sw && (d.sw.available || swTotal7d > 0 || swGraded7d > 0));
    const roiList = Array.isArray(d.roiNext) ? d.roiNext : (d.roiNext ? [d.roiNext] : []);
    const retDelta = d.vocabRetentionPct != null
      ? `nhớ ${U.fmtPct(d.vocabRetentionPct)}${d.newWords ? ` · +${U.fmtNum(d.newWords)} từ mới` : ''}`
      : (d.newWords ? `+${U.fmtNum(d.newWords)} từ mới` : 'chưa có lượt ôn');

    return html`
      <div class="stat-row">
        <div class="stat">
          <span class="stat__label">Ngày có học</span>
          <span class="stat__value num">${d.activeDays ?? 0}<small>/7</small></span>
          ${d.sessionsDone ? html`<span class="stat__delta">${U.fmtNum(d.sessionsDone)} buổi học xong</span>` : ''}
        </div>
        <div class="stat">
          <span class="stat__label">Thời gian học</span>
          <span class="stat__value num">~${U.fmtNum(d.totalMinutes ?? 0)}<small> phút</small></span>
          ${d.journalEntries ? html`<span class="stat__delta">${U.fmtNum(d.journalEntries)} nhật ký tiếng Anh</span>` : ''}
        </div>
        <div class="stat">
          <span class="stat__label">Lượt ôn thẻ</span>
          <span class="stat__value num">${U.fmtNum(d.vocabReviews ?? 0)}</span>
          <span class="stat__delta">${retDelta}</span>
        </div>
        <div class="stat">
          <span class="stat__label">Bài tập &amp; chép chính tả</span>
          <span class="stat__value num">${U.fmtNum(d.exercisesDone ?? 0)}<small> bài</small></span>
          <span class="stat__delta">${U.fmtNum(d.dictationSegments ?? 0)} đoạn chép chính tả</span>
        </div>
        ${!hasSw && swPending ? html`<div class="stat" aria-busy="true">
          <span class="stat__label">Nói &amp; Viết (7 ngày)</span>
          <span class="stat__value num"><span class="skeleton stat__skeleton" aria-hidden="true"></span><span class="sr-only">Đang tải</span></span>
          <span class="stat__delta">&nbsp;</span>
        </div>` : ''}
        ${hasSw ? html`<div class="stat">
          <span class="stat__label">Nói &amp; Viết (7 ngày)</span>
          <span class="stat__value num">${U.fmtNum(swTotal7d)}<small> bài</small></span>
          <span class="stat__delta">${U.fmtNum(swGraded7d)} bài đã chấm</span>
        </div>` : ''}
      </div>

      <div class="digest-highlights">
        <div class="digest-box">
          <div class="digest-box__title">Điểm mạnh, cần cải thiện &amp; lỗi sai${d.partWindowDays ? html` <span class="xs muted">(${d.partWindowDays} ngày)</span>` : ''}</div>
          <div class="digest-kv"><span class="muted">Part mạnh nhất</span><span>${formatPartLine(d.strongestPart)}</span></div>
          <div class="digest-kv"><span class="muted">Part cần cải thiện</span><span>${formatPartLine(d.weakestPart)}</span></div>
          <div class="digest-kv">
            <span class="muted">Lỗi sai</span>
            <span>${U.fmtNum(m.openTotal ?? 0)} chưa vững${m.confidentOpen ? ` (${U.fmtNum(m.confidentOpen)} chắc mà sai)` : ''} · ${U.fmtNum(m.mastered7d ?? 0)} chốt vững 7 ngày</span>
          </div>
          ${topErrors.length ? html`<div class="row-wrap">${topErrors.slice(0, 4).map((e) => html`<span class="chip chip--warn">${e.label}: ${e.count}</span>`)}</div>` : ''}
        </div>
        <div class="digest-box">
          <div class="digest-box__title">Việc ROI cao nhất tiếp theo</div>
          ${roiList.length ? html`<div class="digest-roi">${roiList.slice(0, 2).map((roi, idx) => html`
            <div class="digest-roi__item">
              <div class="roi-item__title">${roi.title}</div>
              ${roi.reason ? html`<p class="small muted">${roi.reason}</p>` : ''}
              <div class="digest-roi__foot">
                ${roi.minutes ? html`<span class="chip chip--outline">${TA.icon('clock')}~${Math.round(Number(roi.minutes))} phút</span>` : html`<span></span>`}
                <a class="btn btn--sm${idx === 0 ? ' btn--primary' : ''}" href="${U.safeUrl(roi.href || '#/')}">${roi.cta || 'Bắt đầu'}</a>
              </div>
            </div>`)}</div>`
          : html`<p class="small muted">Bạn đang theo sát kế hoạch — tiếp tục ôn thẻ đến hạn hoặc mở một bài luyện ngắn.</p>`}
        </div>
      </div>`;
  }

  /** Thay nội dung khối khi số liệu về mà khối không co lại rồi giãn ra (giữ chiều cao cũ làm mức tối thiểu). */
  function swap(el, view) {
    const h = el.offsetHeight;
    if (h) el.style.minHeight = `${h}px`;
    el.innerHTML = String(view);
  }

  async function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch { /* thử fallback execCommand */ }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  TA.registry.page({
    id: 'progress', path: '/progress', title: 'Tiến độ',
    nav: { section: 'tien-do', label: 'Tiến độ', icon: 'chart', order: 70, keywords: 'diem thi thu thong ke' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const st = state.settings;
      const mocks = TA.exercises.mocks(state);
      const latest = TA.stats.latestScore(state);
      const ret = TA.srs.retention(state);
      const gain = latest && st.baselineScore ? latest.value - st.baselineScore : null;
      const swOnline = swSummaryEnabled();
      const skillsData = TA.stats && typeof TA.stats.fourSkills === 'function'
        ? TA.stats.fourSkills(state, { swSummary: null, today })
        : null;
      const digest = TA.stats && typeof TA.stats.weeklyDigest === 'function'
        ? TA.stats.weeklyDigest(state, { swSummary: null, today })
        : null;
      const digestRange = digest && digest.start && digest.end
        ? `${U.fmtDate(digest.start, 'short')} – ${U.fmtDate(digest.end, 'short')}`
        : '7 ngày gần nhất';

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Tiến độ</h1>
          </div>
        </header>

        <section class="card" style="margin-bottom:20px">
          <div class="stat-row">
            <div class="stat"><span class="stat__label">Điểm gần nhất</span><span class="stat__value">${latest ? latest.value : '—'}</span>${gain != null ? html`<span class="stat__delta ${gain >= 0 ? 'up' : 'down'}">${gain >= 0 ? '+' : ''}${gain} từ đầu vào</span>` : ''}</div>
            <div class="stat"><span class="stat__label">Mục tiêu</span><span class="stat__value">${st.targetScore}</span>${latest ? html`<span class="stat__delta">${latest.value >= st.targetScore ? 'Đã đạt' : `còn ${st.targetScore - latest.value} điểm`}</span>` : ''}</div>
            <div class="stat"><span class="stat__label">Ngày có học (30 ngày)</span><span class="stat__value">${TA.stats.activeDays(state, 30, today)}<small>/30</small></span></div>
            <div class="stat"><span class="stat__label">Chuỗi ngày liên tục</span><span class="stat__value">${TA.stats.streak(state, today)}</span></div>
            <div class="stat"><span class="stat__label">Tỉ lệ nhớ đúng</span><span class="stat__value">${ret ? U.fmtPct(ret.pct) : '—'}</span><span class="stat__delta">${ret ? `${ret.n} lượt, 30 ngày` : 'cần thêm lượt ôn'}</span></div>
          </div>
        </section>

        <div class="grid-12">
          <section class="span-12 card" aria-labelledby="g7-title">
            <div class="card__head">
              <h2 class="card__title" id="g7-title">Tiến độ 4 kỹ năng TOEIC</h2>
              <span class="card__hint">${skillsData && skillsData.hasLR ? `L + R: ${skillsData.lrTotal}/990` : 'L · R (/495) · S · W (/200)'}</span>
            </div>
            <div data-progress-skills>${renderFourSkillsGrid(skillsData, swOnline)}</div>
          </section>

          <section class="span-12 card" id="weekly-digest" aria-labelledby="wd-title">
            <div class="card__head">
              <div>
                <h2 class="card__title" id="wd-title">Tổng kết 7 ngày gần nhất</h2>
                <span class="card__hint">${digestRange}</span>
              </div>
              <button type="button" class="btn btn--sm" data-action="copy-digest">${TA.icon('copy')}Sao chép tóm tắt tuần</button>
            </div>
            <div data-weekly-digest>${renderWeeklyDigestBody(digest, { swPending: swOnline })}</div>
          </section>

          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Tổng điểm thi thử</h2><span class="card__hint">thang 10–990</span></div>
            ${mocks.length ? html`<div class="chart-slot" style="--chart-h:240px" data-chart="total"></div>` : V.empty({ icon: 'chart', title: 'Chưa có đề thi thử', text: 'Ghi điểm Listening và Reading của mỗi đề thi thử để thấy đường tiến bộ.', actions: html`<button class="btn btn--sm btn--primary" data-action="new-mock">${TA.icon('plus')}Ghi đề thi thử</button>` })}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">Listening và Reading</h2><span class="card__hint">thang 5–495</span></div>
            ${mocks.length ? html`<div class="legend" style="margin-bottom:8px"><span><i class="line" style="background:var(--viz-1)"></i>Listening</span><span><i class="line" style="background:var(--viz-2)"></i>Reading</span></div><div class="chart-slot" style="--chart-h:212px" data-chart="lr"></div>` : html`<p class="small muted">Chưa có dữ liệu.</p>`}
          </section>

          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Độ chính xác theo Part</h2><span class="card__hint">90 ngày</span></div>
            ${V.partBars(TA.exercises.partStats(state, { today, days: 90 }))}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">Từ vựng tích luỹ</h2><span class="card__hint">60 ngày</span></div>
            <div class="chart-slot" style="--chart-h:200px" data-chart="vocab"></div>
          </section>

          <section class="span-12 card">
            <div class="card__head"><h2 class="card__title">Nhịp học 26 tuần</h2><span class="card__hint">lượt ôn, từ mới, bài tập, buổi học</span></div>
            <div class="chart-slot chart-slot--heat" data-chart="heat" style="overflow-x:auto"></div>
          </section>

          ${mocks.length ? html`<section class="span-12 card">
            <div class="card__head"><h2 class="card__title">Bảng điểm thi thử</h2></div>
            <div class="table-wrap"><table class="table table--cards">
              <thead><tr><th>Ngày</th><th>Đề</th><th class="r">Listening</th><th class="r">Reading</th><th class="r">Tổng</th><th class="r">So với lần trước</th></tr></thead>
              <tbody>${mocks.map((m, i) => {
                const t = TA.exercises.mockTotal(m);
                const prev = i ? TA.exercises.mockTotal(mocks[i - 1]) : null;
                return html`<tr data-edit="${m.id}" data-action="edit"><td>${U.fmtDate(m.date, 'numeric')}</td>
                  <td class="td-main"><button type="button" class="link-btn" id="mock-${m.id}" style="color:inherit;font-size:inherit;font-weight:inherit;text-align:left">${m.title}</button></td>
                  <td class="r num" data-label="Listening"${attr('data-empty', m.listening == null)}>${m.listening ?? '—'}</td><td class="r num" data-label="Reading"${attr('data-empty', m.reading == null)}>${m.reading ?? '—'}</td><td class="r num" data-label="Tổng"><b>${t}</b></td>
                  <td class="r num" data-label="So với lần trước"${attr('data-empty', prev == null)}>${prev != null ? `${t - prev >= 0 ? '+' : ''}${t - prev}` : '—'}</td></tr>`;
              })}</tbody></table></div>
          </section>` : ''}
        </div>`;
    },
    mount(root, ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const mocks = TA.exercises.mocks(state);
      const labels = mocks.map((m) => U.fmtDate(m.date, 'short'));
      const tip = (i) => `${mocks[i].title} · ${U.fmtDate(mocks[i].date, 'numeric')}`;
      const el = (k) => root.querySelector(`[data-chart="${k}"]`);
      if (el('total')) {
        ctx.cleanup(TA.viz.line(el('total'), {
          labels, tipLabel: tip, aria: 'Tổng điểm thi thử theo thời gian',
          series: [{ name: 'Tổng', color: 'var(--viz-1)', values: mocks.map(TA.exercises.mockTotal) }],
          target: { value: state.settings.targetScore, label: `Mục tiêu ${state.settings.targetScore}` },
          yMin: Math.max(10, Math.min(...mocks.map(TA.exercises.mockTotal), state.settings.baselineScore || 990) - 60),
          yMax: Math.min(990, Math.max(state.settings.targetScore, ...mocks.map(TA.exercises.mockTotal)) + 40),
          height: 240,
        }));
      }
      if (el('lr')) {
        ctx.cleanup(TA.viz.line(el('lr'), {
          labels, tipLabel: tip, aria: 'Điểm Listening và Reading',
          series: [
            { name: 'L', color: 'var(--viz-1)', values: mocks.map((m) => m.listening) },
            { name: 'R', color: 'var(--viz-2)', values: mocks.map((m) => m.reading) },
          ],
          height: 212,
        }));
      }
      if (el('vocab')) {
        const g = TA.stats.vocabGrowth(state, 60, today);
        ctx.cleanup(TA.viz.line(el('vocab'), {
          labels: g.map((d) => U.fmtDate(d.date, 'short')), aria: 'Số từ vựng tích luỹ',
          series: [{ name: 'Tổng', color: 'var(--viz-1)', values: g.map((d) => d.total) }],
          yMin: 0, height: 200,
        }));
      }
      if (el('heat')) ctx.cleanup(TA.viz.heatmap(el('heat'), { counts: TA.stats.activityByDay(state), weeks: 26, end: today, unit: 'hoạt động' }));
      TA.viz.bindTips(root);

      let currentDigest = TA.stats && typeof TA.stats.weeklyDigest === 'function'
        ? TA.stats.weeklyDigest(state, { swSummary: null, today })
        : null;

      if (swSummaryEnabled()) {
        TA.sw.fetchSummary({ days: 7, today }).then((swSummary) => {
          if (!root.isConnected) return;
          const skillsEl = root.querySelector('[data-progress-skills]');
          if (skillsEl && TA.stats && typeof TA.stats.fourSkills === 'function') {
            swap(skillsEl, renderFourSkillsGrid(TA.stats.fourSkills(state, { swSummary, today }), true));
          }
          const digestEl = root.querySelector('[data-weekly-digest]');
          if (digestEl && TA.stats && typeof TA.stats.weeklyDigest === 'function') {
            currentDigest = TA.stats.weeklyDigest(state, { swSummary, today });
            swap(digestEl, renderWeeklyDigestBody(currentDigest));
          }
        }).catch(() => {
          // Bộ máy Nói & Viết chưa sẵn sàng: giữ dữ liệu cục bộ, bỏ ô chờ
          const digestEl = root.isConnected && root.querySelector('[data-weekly-digest]');
          if (digestEl && currentDigest) swap(digestEl, renderWeeklyDigestBody(currentDigest));
        });
      }

      ctx.on('click', '[data-action="copy-digest"]', async () => {
        if (!currentDigest) {
          TA.ui.toast('Chưa có dữ liệu tổng kết tuần để sao chép', { type: 'info' });
          return;
        }
        const text = TA.stats && typeof TA.stats.formatWeeklyDigestText === 'function'
          ? TA.stats.formatWeeklyDigestText(currentDigest)
          : `Tổng kết 7 ngày gần nhất (${currentDigest.start} – ${currentDigest.end}): ${currentDigest.activeDays}/7 ngày, ~${currentDigest.totalMinutes} phút.`;
        const ok = await copyText(text);
        if (ok) TA.ui.toast('Đã sao chép tóm tắt tuần — bạn có thể dán hỏi trợ lý AI', { type: 'ok' });
        else TA.ui.toast('Không sao chép được tự động', { type: 'error' });
      });

      ctx.on('click', '[data-action="new-mock"]', () => TA.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } }));
      // Nút tên đề trong hàng cho phép mở bằng bàn phím; cú click của nút nổi lên tới hàng này
      ctx.on('click', 'tr[data-action="edit"]', (e, tr) => {
        const ex = TA.exercises.get(ctx.state, tr.dataset.edit);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
