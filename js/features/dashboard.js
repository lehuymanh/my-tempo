/**
 * Trang chủ — “Hôm nay làm gì?” + mục tiêu tuần + phản hồi cụ thể.
 * Các khối là widget đăng ký qua TA.registry.widget → thêm khối mới không cần sửa tệp này.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  // ---------- Khối “Hôm nay” ----------
  TA.registry.widget({
    id: 'hero', order: 10, span: 12,
    render({ state, today }) {
      const st = state.settings;
      const q = TA.srs.buildQueue(state, { today });
      const reviewCount = q.due.length + q.fresh.length;
      const upcoming = TA.sessions.sorted(state).find((s) => s.date >= today && s.status !== 'off');
      const todays = TA.sessions.byDate(state, today);
      const pend = TA.exercises.pending(state, today);
      const recall = TA.sessions.recallDue(state, today);
      const exam = TA.stats.examCountdown(state, today);
      const latest = TA.stats.latestScore(state);
      const base = st.baselineScore;
      const target = st.targetScore;

      const items = [];
      if (reviewCount) {
        items.push(html`<li class="today-item today-item--primary">
          <span class="today-item__icon">${TA.icon('repeat')}</span>
          <div class="today-item__text"><div class="today-item__title">Ôn ${q.due.length} thẻ đến hạn${q.fresh.length ? ` + ${q.fresh.length} từ mới` : ''}</div>
          <div class="today-item__sub">Khoảng ${Math.max(1, Math.round((reviewCount * 9) / 60))} phút · tự nhớ trước khi lật thẻ</div></div>
          <a class="btn btn--primary btn--sm" href="#/review">Bắt đầu</a></li>`);
      } else {
        items.push(html`<li class="today-item"><span class="today-item__icon">${TA.icon('check')}</span>
          <div class="today-item__text"><div class="today-item__title">Đã ôn xong thẻ hôm nay</div><div class="today-item__sub">Lịch ôn tiếp theo được tính tự động</div></div></li>`);
      }
      const s = todays[0] || upcoming;
      if (s) {
        const isToday = s.date === today;
        items.push(html`<li class="today-item"><span class="today-item__icon">${TA.icon('book')}</span>
          <div class="today-item__text"><div class="today-item__title">${isToday ? 'Buổi học hôm nay' : 'Buổi tiếp theo'}: ${TA.sessions.label(state, s)}</div>
          <div class="today-item__sub">${U.relativeDay(s.date, today)}${s.time ? ` · ${s.time}` : ''}${isToday && !s.goal ? ' · hãy viết mục tiêu trước giờ học' : ''}</div></div>
          <a class="btn btn--sm" href="#/session/${s.id}">Mở</a></li>`);
      }
      if (pend.length) {
        const first = pend[0];
        // Đề thi thử vào phòng thi, bài có câu hỏi làm từng câu, bài ghi tay mở danh sách (TA.exam.routeFor)
        const open = TA.exam.routeFor(first);
        items.push(html`<li class="today-item"><span class="today-item__icon">${TA.icon('clipboard')}</span>
          <div class="today-item__text"><div class="today-item__title truncate">${pend.length} bài tập chưa làm</div>
          <div class="today-item__sub truncate">${first.title}${first.dueDate ? ` · hạn ${U.relativeDay(first.dueDate, today).toLowerCase()}` : ''}</div></div>
          <a class="btn btn--sm" href="${open ? `#${open}` : '#/practice?status=todo'}">${!open ? 'Xem' : TA.exam.examFirst(first) ? 'Vào phòng thi' : 'Làm bài'}</a></li>`);
      }
      if (recall.length) {
        const r = recall[0];
        items.push(html`<li class="today-item"><span class="today-item__icon">${TA.icon('brain')}</span>
          <div class="today-item__text"><div class="today-item__title">Tự kiểm tra ghi chú: ${TA.sessions.label(state, r.session)}</div>
          <div class="today-item__sub">Lần ${r.step}/${r.of} · nhớ lại từ câu hỏi gợi ý, không đọc lại</div></div>
          <a class="btn btn--sm" href="#/session/${r.session.id}?tab=notes&quiz=1">Kiểm tra</a></li>`);
      }

      const lo = base || 10;
      const hi = Math.max(target, latest?.value || 0, lo + 5);
      const pos = (v) => U.clamp(((v - lo) / (hi - lo)) * 100, 0, 100);

      return html`<section class="hero" aria-labelledby="hero-title">
        <div style="position:relative;z-index:1">
          <div class="hero__date">${U.fmtDate(today)}</div>
          <h1 class="hero__title" id="hero-title">${U.greeting()}${st.name ? `, ${st.name}` : ''}.</h1>
          <div class="hero__meta">
            ${exam ? html`<span>${TA.icon('cap')}${exam.days > 0 ? `Còn ${exam.days} ngày đến kỳ thi` : exam.days === 0 ? 'Hôm nay là ngày thi' : 'Kỳ thi đã qua'}</span>` : html`<a href="#/settings">${TA.icon('cap')}Đặt ngày thi</a>`}
            <span>${TA.icon('target')}Mục tiêu ${target} điểm</span>
            <span>${TA.icon('flame')}${TA.stats.streak(state, today)} ngày liên tục</span>
          </div>
          <ol class="today-list">${items}</ol>
        </div>
        <aside class="score-card" aria-label="Điểm số">
          <div class="row"><span class="stat__label">${latest?.date ? `Thi thử gần nhất · ${U.fmtDate(latest.date, 'short')}` : 'Điểm đầu vào'}</span></div>
          <div class="score-card__value">${latest ? latest.value : '—'}<small>/ 990</small></div>
          ${latest ? html`
            <div class="score-track">
              <span class="score-track__pin" style="left:${pos(target)}%;${pos(target) > 80 ? 'transform:translateX(-100%)' : pos(target) < 20 ? 'transform:none' : ''}">Mục tiêu ${target}</span>
              ${V.meter(latest.value - lo, hi - lo, { label: 'Tiến độ đến mục tiêu' })}
              <div class="score-track__labels"><span>${base ? `Đầu vào ${base}` : lo}</span><span>${hi}</span></div>
            </div>
            <p class="small subtle">${latest.value >= target ? 'Đã đạt mục tiêu. Hãy cân nhắc đặt mục tiêu cao hơn.' : html`Còn <b>${target - latest.value}</b> điểm${base && latest.value > base ? html` · đã tăng <b>${latest.value - base}</b> từ đầu vào` : ''}.`}</p>
          ` : html`<p class="small muted">Ghi điểm thi thử để theo dõi khoảng cách đến mục tiêu.</p>`}
          <a class="link-btn" href="#/progress">Xem tiến độ ${TA.icon('arrow-right')}</a>
        </aside>
      </section>`;
    },
  });

  // ---------- Mục tiêu tuần ----------
  TA.registry.widget({
    id: 'week', order: 20, span: 5,
    render({ state, today }) {
      const w = TA.stats.week(state, today);
      const act = TA.stats.activityByDay(state);
      const days = Array.from({ length: 7 }, (_, i) => U.addDays(w.start, i));
      return html`<section class="card" aria-labelledby="w-title">
        <div class="card__head"><h2 class="card__title" id="w-title">Tuần này</h2><span class="card__hint">${U.fmtDate(w.start, 'short')} – ${U.fmtDate(w.end, 'short')}</span></div>
        <div class="week-dots" style="margin-bottom:20px">${days.map((d) => html`
          <div class="week-dot${act[d] ? ' is-active' : ''}${d === today ? ' is-today' : ''}${d > today ? ' is-future' : ''}" title="${U.fmtDate(d, 'dow-short')}${act[d] ? ' · có học' : ''}">
            <i>${act[d] ? TA.icon('check', { stroke: 2.4 }) : ''}</i><span>${U.dowShort(d)}</span></div>`)}</div>
        <div class="stack">${w.items.map((it) => html`
          <div class="goal-row">
            <span class="goal-row__label">${it.label}</span>
            <span class="goal-row__value num">${it.value}<small> / ${it.goal}</small></span>
            ${V.meter(it.value, it.goal, { thin: true, label: it.label })}
          </div>`)}</div>
      </section>`;
    },
  });

  // ---------- Nên tập trung ----------
  TA.registry.widget({
    id: 'focus', order: 30, span: 7,
    render({ state, today }) {
      const tips = TA.stats.focus(state, today);
      const ret = TA.srs.retention(state);
      const cal = TA.exercises.calibration(state);
      return html`<section class="card" aria-labelledby="f-title">
        <div class="card__head"><h2 class="card__title" id="f-title">Nên tập trung</h2>
          ${ret ? html`<span class="card__hint" title="Tỉ lệ thẻ nhớ đúng trong 30 ngày (không tính thẻ mới)">Nhớ đúng ${U.fmtPct(ret.pct)} · ${ret.n} lượt</span>` : ''}</div>
        ${tips.length ? html`<div class="focus-list">${tips.slice(0, 5).map((t) => html`
          <div class="focus-item${t.tone ? ` focus-item--${t.tone}` : ''}">
            <span class="focus-item__icon">${TA.icon(t.icon)}</span>
            <span class="focus-item__text">${t.text}</span>
            <a class="btn btn--sm btn--ghost" href="${t.href}">${t.cta}</a>
          </div>`)}</div>` : V.empty({ icon: 'check', title: 'Không có việc tồn đọng', text: 'Bạn đã theo kịp mọi thứ. Có thể luyện thêm một bài trộn nhiều Part để củng cố.' })}
        ${cal && Math.abs(cal.bias) >= 5 ? html`<div style="margin-top:14px">${V.callout(cal.bias > 0
          ? html`Bạn thường <strong>dự đoán cao hơn thực tế ${U.fmtNum(cal.bias)} điểm %</strong> (${cal.n} bài). Cảm giác “quen quen” dễ đánh lừa, hãy tự kiểm tra trước khi đánh giá mình đã nắm bài.`
          : html`Bạn thường <strong>dự đoán thấp hơn thực tế ${U.fmtNum(-cal.bias)} điểm %</strong>. Bạn làm tốt hơn bạn nghĩ.`, { icon: 'target', tone: cal.bias > 0 ? 'warn' : '' })}</div>` : ''}
      </section>`;
    },
  });

  // ---------- Buổi học ----------
  TA.registry.widget({
    id: 'sessions', order: 40, span: 7,
    render({ state, today }) {
      const list = TA.sessions.sorted(state);
      const past = list.filter((s) => s.date < today).slice(-3).reverse();
      const next = list.filter((s) => s.date >= today).slice(0, 2);
      const rows = [...next, ...past];
      const row = (s) => {
        const c = TA.sessions.completeness(state, s);
        return html`<a class="list-item" href="#/session/${s.id}">
          ${V.dateBlock(s.date, today)}
          <div class="list-item__main">
            <div class="list-item__title truncate">${TA.sessions.label(state, s)}</div>
            <div class="list-item__meta row-wrap">${V.statusChip(s.status)} ${V.partChips(s.parts)} ${s.date <= today ? html`<span>${c.done}/${c.total} bước</span>` : html`<span>${U.relativeDay(s.date, today)}</span>`}</div>
          </div>
          ${s.date <= today ? html`<div style="width:64px">${V.meter(c.done, c.total, { thin: true, label: 'Hoàn thiện buổi học' })}</div>` : ''}
        </a>`;
      };
      return html`<section class="card" aria-labelledby="s-title">
        <div class="card__head"><h2 class="card__title" id="s-title">Buổi học</h2><a class="link-btn" href="#/calendar">Mở lịch ${TA.icon('arrow-right')}</a></div>
        ${rows.length ? html`<div class="list">${rows.map(row)}</div>` : V.empty({ icon: 'calendar', title: 'Chưa có buổi học', text: 'Tạo buổi học đầu tiên, hoặc đặt lịch lớp trong Cài đặt để tạo cả khoá một lần.', actions: html`<button class="btn btn--primary btn--sm" data-action="new-session">${TA.icon('plus')}Tạo buổi học</button><a class="btn btn--sm" href="#/settings#lich-lop">Đặt lịch lớp</a>` })}
      </section>`;
    },
  });

  // ---------- Từ mới gần đây ----------
  TA.registry.widget({
    id: 'recent-vocab', order: 50, span: 5,
    render({ state, today }) {
      const byDay = U.groupBy(U.sortBy(state.vocab, (v) => v.date, -1), (v) => v.date);
      const [day, words] = [...byDay.entries()][0] || [];
      const total = state.vocab.length;
      const mature = state.vocab.filter(TA.srs.isMature).length;
      return html`<section class="card" aria-labelledby="v-title">
        <div class="card__head"><h2 class="card__title" id="v-title">Từ vựng</h2><button class="btn btn--sm" data-action="new-word">${TA.icon('plus')}Thêm từ</button></div>
        <div class="stat-row" style="margin-bottom:18px">
          <div class="stat"><span class="stat__label">Tổng số từ</span><span class="stat__value">${total}</span></div>
          <div class="stat"><span class="stat__label">Đã vững (≥ 21 ngày)</span><span class="stat__value">${mature}</span></div>
        </div>
        ${day ? html`<p class="small muted" style="margin-bottom:8px">Mới nhất · ${U.relativeDay(day, today)}</p>
          <div class="row-wrap">${words.slice(0, 12).map((w) => html`<button type="button" class="chip chip--outline" data-action="edit-word" data-id="${w.id}" lang="en" style="cursor:pointer;border:0">${w.word}</button>`)}${words.length > 12 ? html`<span class="small muted">+${words.length - 12}</span>` : ''}</div>
          <a class="link-btn" href="#/vocab" style="margin-top:14px">Mở sổ từ vựng ${TA.icon('arrow-right')}</a>`
          : html`<p class="small muted">Chưa có từ nào. Thêm từ mới ngay sau mỗi buổi học để bắt đầu lịch ôn.</p>`}
      </section>`;
    },
  });

  // ---------- Đều đặn ----------
  TA.registry.widget({
    id: 'consistency', order: 60, span: 12,
    render({ state, today }) {
      return html`<section class="card" aria-labelledby="c-title">
        <div class="card__head"><h2 class="card__title" id="c-title">Nhịp học 17 tuần</h2>
          <span class="card__hint">${TA.stats.activeDays(state, 30, today)}/30 ngày gần nhất có học</span></div>
        <div data-heatmap style="overflow-x:auto"></div>
        <div class="legend" style="margin-top:10px"><span>Ít</span><span class="legend__scale">${[0, 1, 2, 3, 4].map((i) => html`<i style="background:var(--heat-${i})"></i>`)}</span><span>Nhiều</span><span class="muted" style="margin-left:auto">Học ngắn mà đều đặn nhớ lâu hơn học dồn</span></div>
      </section>`;
    },
    mount(el, { state, today, ctx }) {
      const box = el.querySelector('[data-heatmap]');
      if (box) ctx.cleanup(TA.viz.heatmap(box, { counts: TA.stats.activityByDay(state), weeks: 17, end: today, unit: 'hoạt động' }));
    },
  });

  // ---------- Trang ----------
  /**
   * Lời chào lần đầu. full = true: trang trống (có nút dữ liệu mẫu).
   * full = false: đã có nội dung lớp nhưng chưa đặt mục tiêu → hiện phía trên các khối, có nút “Để sau”,
   * không có nút dữ liệu mẫu (tải mẫu sẽ thay dữ liệu thật).
   */
  function welcome(full = true) {
    const title = 'Học đều, ôn đúng lúc, sửa từng lỗi.';
    return html`<section class="welcome">
      <div>
        <div class="eyebrow">Sổ học TOEIC dựa trên khoa học về trí nhớ</div>
        ${full ? html`<h1 style="margin:8px 0 16px">${title}</h1>` : html`<h2 style="margin:8px 0 16px">${title}</h2>`}
        <p class="subtle" style="max-width:52ch">Nhịp lưu mọi buổi học, từ vựng, bài tập và lỗi sai ngay trên máy của bạn, rồi nhắc bạn ôn đúng thời điểm sắp quên.</p>
        <div class="row-wrap" style="margin-top:24px">
          <a class="btn btn--primary btn--lg" href="#/settings">${TA.icon('target')}Đặt mục tiêu & lịch lớp</a>
          ${full ? html`<button type="button" class="btn btn--lg" data-action="load-sample">${TA.icon('spark')}Xem thử với dữ liệu mẫu</button>`
            : html`<button type="button" class="btn btn--lg btn--ghost" data-action="dismiss-welcome">Để sau</button>`}
        </div>
        ${full ? html`<p class="xs muted" style="margin-top:12px">Dữ liệu mẫu có thể xoá bất cứ lúc nào trong Cài đặt.</p>` : ''}
      </div>
      <ol class="welcome__steps">
        <li><div><b>Đặt mục tiêu</b><p class="small muted">Điểm mục tiêu, ngày thi, lịch lớp. Ứng dụng tạo sẵn các buổi học trên lịch.</p></div></li>
        <li><div><b>Sau mỗi buổi</b><p class="small muted">Ghi chú kiểu Cornell, thêm từ mới, ghi kết quả bài tập và các lỗi sai.</p></div></li>
        <li><div><b>Mỗi ngày 10 phút</b><p class="small muted">Ôn thẻ đến hạn. Lịch ôn giãn dần theo mức bạn nhớ từng từ.</p></div></li>
      </ol>
    </section>`;
  }

  function backupReminder(state, today) {
    if (TA.storage && TA.storage.mode === 'server') return '';
    const n = state.sessions.length + state.vocab.length + state.exercises.length + (state.dictations || []).length;
    if (n < 10) return '';
    const days = TA.backup.daysSinceBackup(state, today);
    if (days != null && days < 7) return '';
    return html`<div class="span-12">${V.callout(html`<strong>${days == null ? 'Bạn chưa sao lưu lần nào.' : `Đã ${days} ngày chưa sao lưu.`}</strong> Dữ liệu nằm trong trình duyệt và có thể mất khi xoá lịch sử duyệt web. <button class="link-btn" data-action="backup">Xuất sao lưu ngay</button>`, { icon: 'download', tone: 'warn' })}</div>`;
  }

  TA.registry.page({
    id: 'home', path: '/', title: 'Trang chủ',
    nav: { label: 'Trang chủ', icon: 'home', order: 10, mobile: true },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const isEmpty = !state.sessions.length && !state.vocab.length && !state.exercises.length && !(state.dictations || []).length;
      if (isEmpty) return html`${welcome()}`;
      // Nội dung lớp có thể đã được đồng bộ trước lần mở đầu tiên → vẫn chào và mời đặt mục tiêu.
      // reviewLog/classDays: người học cũ (onboarded vẫn là false) không bị hiện lại lời chào.
      const intro = !state.settings.onboarded && !state.reviewLog.length && !state.settings.classDays.length;
      const wctx = { state, today, ctx };
      return html`<div class="grid-12">
        ${intro ? html`<div class="span-12">${welcome(false)}</div>` : ''}
        ${backupReminder(state, today)}
        ${TA.registry.widgets().map((w) => html`<div class="span-${w.span || 12}" data-widget="${w.id}">${w.render(wctx)}</div>`)}
      </div>`;
    },
    mount(root, ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      TA.registry.widgets().forEach((w) => {
        const el = root.querySelector(`[data-widget="${w.id}"]`);
        if (el && w.mount) w.mount(el, { state, today, ctx });
      });
      ctx.on('click', '[data-action="new-session"]', () => TA.forms.session());
      ctx.on('click', '[data-action="new-word"]', () => TA.forms.vocab());
      ctx.on('click', '[data-action="edit-word"]', (e, b) => {
        const card = TA.store.get().vocab.find((v) => v.id === b.dataset.id);
        if (card) TA.forms.vocab({ card });
      });
      ctx.on('click', '[data-action="load-sample"]', () => { TA.seed.load(); TA.ui.toast('Đã tải dữ liệu mẫu'); });
      ctx.on('click', '[data-action="dismiss-welcome"]', () => TA.store.update((s) => { s.settings.onboarded = true; }));
      ctx.on('click', '[data-action="backup"]', async () => {
        await TA.backup.exportData();
        ctx.rerender(); // ẩn nhắc sao lưu
        TA.ui.toast('Đã xuất tệp sao lưu');
      });
    },
  });
})(window.TA);
