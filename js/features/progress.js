/**
 * Tiến độ — điểm thi thử so với mục tiêu, Listening/Reading, từ vựng tích luỹ,
 * nhịp học, độ chính xác theo Part.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;

  TA.registry.page({
    id: 'progress', path: '/progress', title: 'Tiến độ',
    nav: { label: 'Tiến độ', icon: 'chart', order: 70 },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const st = state.settings;
      const mocks = TA.exercises.mocks(state);
      const latest = TA.stats.latestScore(state);
      const ret = TA.srs.retention(state);
      const gain = latest && st.baselineScore ? latest.value - st.baselineScore : null;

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
          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Tổng điểm thi thử</h2><span class="card__hint">thang 10–990</span></div>
            ${mocks.length ? html`<div data-chart="total"></div>` : V.empty({ icon: 'chart', title: 'Chưa có đề thi thử', text: 'Ghi điểm Listening và Reading của mỗi đề thi thử để thấy đường tiến bộ.', actions: html`<button class="btn btn--sm btn--primary" data-action="new-mock">${TA.icon('plus')}Ghi đề thi thử</button>` })}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">Listening và Reading</h2><span class="card__hint">thang 5–495</span></div>
            ${mocks.length ? html`<div class="legend" style="margin-bottom:8px"><span><i class="line" style="background:var(--viz-1)"></i>Listening</span><span><i class="line" style="background:var(--viz-2)"></i>Reading</span></div><div data-chart="lr"></div>` : html`<p class="small muted">Chưa có dữ liệu.</p>`}
          </section>

          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Độ chính xác theo Part</h2><span class="card__hint">90 ngày</span></div>
            ${V.partBars(TA.exercises.partStats(state, { today, days: 90 }))}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">Từ vựng tích luỹ</h2><span class="card__hint">60 ngày</span></div>
            <div data-chart="vocab"></div>
          </section>

          <section class="span-12 card">
            <div class="card__head"><h2 class="card__title">Nhịp học 26 tuần</h2><span class="card__hint">lượt ôn, từ mới, bài tập, buổi học</span></div>
            <div data-chart="heat" style="overflow-x:auto"></div>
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
      if (ctx.animate && TA.motion) TA.motion.stagger(root, '.card');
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
      ctx.on('click', '[data-action="new-mock"]', () => TA.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } }));
      // Nút tên đề trong hàng cho phép mở bằng bàn phím; cú click của nút nổi lên tới hàng này
      ctx.on('click', 'tr[data-action="edit"]', (e, tr) => {
        const ex = TA.exercises.get(ctx.state, tr.dataset.edit);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
