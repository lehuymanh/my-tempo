/**
 * Hôm nay — “Hôm nay làm gì?” + bản đồ chặng/cột mốc + 4 mạch Nation + Nếu–Thì.
 * Các khối là widget đăng ký qua TA.registry.widget → thêm khối mới không cần sửa tệp này.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  /** Ngày làm Nói & Viết (bản tóm tắt tải gần nhất): tính vào chuỗi ngày, ô Tuần này và chặng hành trình. */
  const swDays = () => (TA.sw && TA.sw.activityDays ? TA.sw.activityDays() : []);

  // ---------- Khối “Hôm nay” ----------
  TA.registry.widget({
    id: 'hero', order: 10, span: 12,
    render({ state, today }) {
      const st = state.settings;
      const q = TA.srs.buildQueue(state, { today });
      const reviewCount = q.due.length + q.fresh.length;
      // Thẻ chọn câu, gõ từ mới mở không phải từ mới
      const newTier = q.fresh.filter((c) => TA.srs.TIER_KINDS.includes(c.kind)).length;
      const newWords = q.fresh.length - newTier;
      const title = !newTier ? (q.due.length ? `Ôn ${q.due.length} thẻ đến hạn${q.fresh.length ? ` + ${q.fresh.length} từ mới` : ''}` : `Học ${q.fresh.length} từ mới`)
        : [q.due.length ? `Ôn ${q.due.length} thẻ đến hạn` : '', newWords ? `${newWords} từ mới` : '', `${newTier} thẻ luyện câu mới`].filter(Boolean).join(' + ');
      const upcoming = TA.sessions.sorted(state).find((s) => s.date >= today && s.status !== 'off');
      const todays = TA.sessions.byDate(state, today);
      const pend = TA.exercises.pending(state, today);
      const recall = TA.sessions.recallDue(state, today);
      const exam = TA.stats.examCountdown(state, today);
      const latest = TA.stats.latestScore(state);
      const base = st.baselineScore;
      const target = st.targetScore;
      const j = TA.stats.journey(state, today, swDays());
      const tp = TA.stats.todayProgress(state, today);
      const hb = st.habit || {};

      const items = [];
      if (reviewCount) {
        items.push(html`<li class="today-item today-item--primary">
          <span class="today-item__icon">${TA.icon('repeat')}</span>
          <div class="today-item__text"><div class="today-item__title">${title}</div>
          <div class="today-item__sub">Khoảng ${Math.max(1, Math.round((reviewCount * 9) / 60))} phút · tự nhớ trước khi lật thẻ</div></div>
          ${reviewCount > tp.quickCards
            ? html`<div class="today-item__actions"><a class="btn btn--sm" href="#/review?quick=1">Ôn ${tp.minMinutes} phút</a><a class="btn btn--primary btn--sm" href="#/review">Bắt đầu</a></div>`
            : html`<a class="btn btn--primary btn--sm" href="#/review">Bắt đầu</a>`}</li>`);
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
      // Bài tập đang làm dở: nhắc trước bài chưa làm
      const half = state.exercises.filter((e) => e.quizRun && Array.isArray(e.quizRun.order) && e.quizRun.order.length)
        .sort((a, b) => String(b.quizRun.savedAt || '').localeCompare(String(a.quizRun.savedAt || '')))[0];
      if (half) {
        items.push(html`<li class="today-item" data-quiz-shortcut><span class="today-item__icon">${TA.icon('clipboard')}</span>
          <div class="today-item__text"><div class="today-item__title truncate">Bài đang làm dở: ${half.title}</div>
          <div class="today-item__sub">đã làm ${Object.keys(half.quizRun.answers || {}).length}/${half.quizRun.order.length} câu</div></div>
          <a class="btn btn--sm" href="#${TA.exam.routeFor(half)}">Làm tiếp</a></li>`);
      }
      if (pend.length) {
        const first = pend.find((e) => !e.examRun && !e.quizRun) || pend[0];
        // Đề thi thử vào phòng thi, bài có câu hỏi làm từng câu, bài ghi tay mở danh sách (TA.exam.routeFor)
        const open = TA.exam.routeFor(first);
        items.push(html`<li class="today-item"><span class="today-item__icon">${TA.icon('clipboard')}</span>
          <div class="today-item__text"><div class="today-item__title truncate">${pend.length} bài tập chưa làm</div>
          <div class="today-item__sub truncate">${first.title}${first.dueDate ? ` · hạn ${U.relativeDay(first.dueDate, today).toLowerCase()}` : ''}</div></div>
          <a class="btn btn--sm" href="${open ? `#${open}` : '#/de-sach?tab=bai&status=todo'}">${!open ? 'Xem' : TA.exam.examFirst(first) ? 'Vào phòng thi' : 'Làm bài'}</a></li>`);
      }
      // Lối tắt vào đề: đề đang thi dở, nếu không thì đề chưa thi lần nào (bỏ qua khi dòng trên đã là đề đó)
      const exams = state.exercises.filter((e) => TA.exam.examFirst(e));
      const examNext = exams.find((e) => e.examRun) || exams.find((e) => !TA.exam.examAttempts(e).length);
      if (examNext && (examNext.examRun || !(pend[0] && pend[0].id === examNext.id))) {
        const run = !!examNext.examRun;
        // Thi thật quá hạn thì mở trang đề là tự nộp ngay: mời xem kết quả, không mời thi tiếp
        const over = run && TA.exam.tick(examNext.examRun).autoSubmit;
        items.push(html`<li class="today-item" data-exam-shortcut><span class="today-item__icon">${TA.icon('clipboard')}</span>
          <div class="today-item__text"><div class="today-item__title truncate">${run ? (over ? 'Đề đã hết giờ' : 'Đề đang thi dở') : 'Đề chưa thi'}: ${examNext.title}</div>
          <div class="today-item__sub">${run ? (over ? 'Đã hết giờ, mở để xem kết quả' : 'Thi tiếp từ chỗ đã dừng') : 'Thi trọn đề như thi thật, có bấm giờ'}</div></div>
          <a class="btn btn--sm" href="#/exam/${examNext.id}${run ? '' : '?mode=that'}">${run ? (over ? 'Xem kết quả' : 'Thi tiếp') : 'Thi thật'}</a></li>`);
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
          <div class="hero__top">
            <span class="hero__date">${U.fmtDate(today)}</span>
            <span class="chip chip--accent" title="${j.stage.summary}">Chặng ${j.stage.index}/5 · ${j.stage.label}</span>
          </div>
          <h1 class="hero__title" id="hero-title">${U.greeting()}${st.name ? `, ${st.name}` : ''}.</h1>
          ${hb.reason ? html`<p class="hero__reason">${hb.reason}</p>` : ''}
          <div class="hero__meta">
            ${exam ? html`<span>${TA.icon('cap')}${exam.days > 0 ? `Còn ${exam.days} ngày đến kỳ thi` : exam.days === 0 ? 'Hôm nay là ngày thi' : 'Kỳ thi đã qua'}</span>` : html`<a href="#/settings">${TA.icon('cap')}Đặt ngày thi</a>`}
            <span>${TA.icon('target')}Mục tiêu ${target} điểm</span>
            <span data-hero-streak>${TA.icon('flame')}${TA.stats.streak(state, today, swDays())} ngày liên tục</span>
            <span class="hero__rhythm${tp.done ? ' is-done' : ''}">${TA.icon(tp.done ? 'check' : 'clock')}${tp.done ? `Đã giữ nhịp hôm nay (khoảng ${tp.minutes} phút)` : `Mỗi ngày ít nhất ${tp.minMinutes} phút`}</span>
          </div>
          <div class="habit-bar">
            <span class="habit-bar__text">${hb.cue && hb.action
              ? html`<b>Lời hẹn:</b> Khi ${hb.cue}, tôi sẽ ${hb.action} (${hb.minMinutes} phút).`
              : 'Hẹn trước một việc quen thuộc để nhớ học, ví dụ: sau bữa tối thì ôn thẻ 5 phút.'}</span>
            <button type="button" class="btn btn--sm${hb.cue && hb.action ? ' btn--ghost' : ''}" data-action="edit-habit">${hb.cue && hb.action ? 'Sửa' : html`${TA.icon('clock')}Đặt lời hẹn`}</button>
          </div>
          <ol class="today-list">${items}</ol>
        </div>
        <aside class="score-card" aria-label="Điểm số và cột mốc">
          <div class="row"><span class="stat__label">${latest?.date ? `Thi thử gần nhất · ${U.fmtDate(latest.date, 'short')}` : 'Điểm lúc bắt đầu'}</span></div>
          <div class="score-card__value">${latest ? html`<span data-count-score="${latest.value}">${latest.value}</span>` : '—'}<small>/ 990${latest?.date ? ' · ước tính' : ''}</small></div>
          ${latest ? html`
            <div class="score-track">
              <span class="score-track__pin" style="left:${pos(target)}%;${pos(target) > 80 ? 'transform:translateX(-100%)' : pos(target) < 20 ? 'transform:none' : ''}">Mục tiêu ${target}</span>
              ${V.meter(latest.value - lo, hi - lo, { label: 'Tiến độ đến mục tiêu' })}
              <div class="score-track__labels"><span>${base ? `Đầu vào ${base}` : lo}</span><span>${hi}</span></div>
            </div>
            <p class="small subtle">${latest.value >= target ? 'Đã đạt mục tiêu. Hãy cân nhắc đặt mục tiêu cao hơn.' : html`Còn <b>${target - latest.value}</b> điểm${base && latest.value > base ? html` · đã tăng <b>${latest.value - base}</b> từ đầu vào` : ''}.`}</p>
          ` : html`<p class="small muted">Ghi điểm thi thử để theo dõi khoảng cách đến mục tiêu.</p>`}
          ${latest?.date ? html`<p class="xs muted">ETS không công bố bảng quy đổi, nên điểm thi thật có thể lệch vài chục điểm.</p>` : ''}
          <a class="link-btn" href="#/progress">Xem tiến độ ${TA.icon('arrow-right')}</a>
          <div class="journey-steps" aria-label="Các cột mốc hành trình">
            ${j.milestones.map((m) => html`<div class="journey-step${m.done ? ' is-done' : ''}">
              <span class="journey-step__dot">${m.done ? TA.icon('check', { size: 12, stroke: 2.5 }) : ''}</span>
              <span class="journey-step__label">${m.label}</span>
              <span class="journey-step__detail num">${m.detail}</span>
            </div>`)}
          </div>
        </aside>
      </section>`;
    },
  });

  // ---------- ROI Coach & 4 kỹ năng ----------
  function swSummaryEnabled() {
    return !!(TA.sw && typeof TA.sw.fetchSummary === 'function' && (TA.sw.enabled || (TA.sw.api && TA.sw.api.enabled)));
  }

  function renderRoiSlot(items) {
    if (!items || !items.length) {
      return html`<p class="small muted">Chưa có gợi ý ưu tiên mới — hãy giữ nhịp ôn thẻ hoặc làm một bài luyện ngắn.</p>`;
    }
    return html`<div class="roi-list">${items.slice(0, 2).map((it, idx) => {
      const tone = it.tone ? ` roi-item--${it.tone}` : '';
      const mins = it.minutes != null && Number(it.minutes) > 0 ? `khoảng ${Math.round(Number(it.minutes))} phút` : '';
      const btnCls = idx === 0 || it.tone === 'accent' ? 'btn btn--sm btn--primary' : 'btn btn--sm';
      return html`<div class="roi-item${tone}">
        <span class="roi-item__icon">${TA.icon(it.icon || 'bolt')}</span>
        <div class="roi-item__body">
          <div class="roi-item__title">${it.title}</div>
          ${it.reason ? html`<div class="roi-item__reason">${it.reason}</div>` : ''}
          ${mins ? html`<div class="roi-item__meta"><span class="chip chip--outline">${TA.icon('clock')}${mins}</span></div>` : ''}
        </div>
        <a class="${btnCls} roi-item__cta" href="${U.safeUrl(it.href || '#/')}">${it.cta || 'Bắt đầu'}</a>
      </div>`;
    })}</div>`;
  }

  function skillValueText(sk) {
    const suffix = `/${sk.scaleMax}`;
    let raw = '';
    if (sk.rangeText) raw = String(sk.rangeText);
    else if (sk.score != null && Number.isFinite(Number(sk.score))) raw = String(sk.score);
    if (!raw) return '—';
    return raw.endsWith(suffix) ? raw.slice(0, -suffix.length) : raw;
  }

  function skillDetailText(sk, swOnline) {
    if (!sk.available && !swOnline && (sk.id === 'speaking' || sk.id === 'writing' || sk.scaleMax === 200)) {
      return sk.detail && sk.detail.includes('Nhịp TOEIC') ? sk.detail : 'Mở bằng biểu tượng Nhịp TOEIC';
    }
    return sk.detail || '';
  }

  function renderCompactSkillsSlot(data, swOnline) {
    const skills = data && Array.isArray(data.skills) ? data.skills : [];
    if (!skills.length) {
      return html`<p class="small muted">Chưa có dữ liệu 4 kỹ năng.</p>`;
    }
    return html`<div class="skills-compact">${skills.map((sk) => {
      const val = skillValueText(sk);
      const pct = U.clamp(Number(sk.pct) || 0, 0, 100);
      const detail = skillDetailText(sk, swOnline);
      return html`<div class="skill-row${sk.available === false ? ' is-unavailable' : ''}">
        <div class="skill-row__head">
          <a class="skill-row__label" href="${U.safeUrl(sk.href || '#/progress')}">${sk.label}</a>
          <span class="skill-row__score num">${val}<small> / ${sk.scaleMax}</small>${sk.target != null ? html` <small>· mục tiêu ${sk.target}</small>` : ''}</span>
        </div>
        ${V.meter(pct, 100, { thin: true, label: `${sk.label}: ${val} trên ${sk.scaleMax}` })}
        ${detail ? html`<div class="skill-row__detail truncate">${detail}</div>` : ''}
      </div>`;
    })}</div>`;
  }

  TA.registry.widget({
    id: 'roi-coach', order: 15, span: 12,
    render({ state, today }) {
      const swOnline = swSummaryEnabled();
      const roiItems = TA.stats && typeof TA.stats.roiCoach === 'function'
        ? TA.stats.roiCoach(state, { swSummary: null, today, limit: 2 })
        : [];
      const skillsData = TA.stats && typeof TA.stats.fourSkills === 'function'
        ? TA.stats.fourSkills(state, { swSummary: null, today })
        : null;
      return html`<section class="card" aria-labelledby="roi-title">
        <div class="roi-grid">
          <div class="roi-col">
            <div class="roi-col__head">
              <h2 class="roi-col__title" id="roi-title">Gợi ý hôm nay</h2>
              <span class="card__hint">Việc nên làm trước</span>
            </div>
            <div data-roi-slot>${renderRoiSlot(roiItems)}</div>
          </div>
          <div class="roi-col">
            <div class="roi-col__head">
              <h2 class="roi-col__title">4 kỹ năng TOEIC</h2>
              <span class="card__hint">L · R · S · W</span>
            </div>
            <div data-skills-slot>${renderCompactSkillsSlot(skillsData, swOnline)}</div>
            <div class="roi-links">
              <a class="link-btn" href="#/progress">Xem tiến độ 4 kỹ năng ${TA.icon('arrow-right')}</a>
              <a class="link-btn" href="#/progress#weekly-digest">Tổng kết tuần ${TA.icon('arrow-right')}</a>
            </div>
          </div>
        </div>
      </section>`;
    },
    mount(el, { state, today }) {
      if (!swSummaryEnabled()) return;
      TA.sw.fetchSummary({ days: 7, today }).then((swSummary) => {
        if (!el.isConnected) return;
        // Ngày làm Nói & Viết vừa tải về: cập nhật chuỗi ngày ở đầu trang và ô Tuần này
        const heroStreak = document.querySelector('[data-hero-streak]');
        if (heroStreak) heroStreak.innerHTML = `${TA.icon('flame')}${TA.stats.streak(state, today, swDays())} ngày liên tục`;
        const weekDots = document.querySelector('[data-week-dots]');
        if (weekDots) weekDots.innerHTML = String(weekDotsView(state, today));
        const weekCount = document.querySelector('[data-week-count]');
        if (weekCount) weekCount.textContent = TA.stats.journey(state, today, swDays()).activeWeek;
        if (redrawRhythm) redrawRhythm();
        const roiSlot = el.querySelector('[data-roi-slot]');
        const skillsSlot = el.querySelector('[data-skills-slot]');
        if (roiSlot && TA.stats && typeof TA.stats.roiCoach === 'function') {
          roiSlot.innerHTML = String(renderRoiSlot(TA.stats.roiCoach(state, { swSummary, today, limit: 2 })));
        }
        if (skillsSlot && TA.stats && typeof TA.stats.fourSkills === 'function') {
          skillsSlot.innerHTML = String(renderCompactSkillsSlot(TA.stats.fourSkills(state, { swSummary, today }), true));
        }
      }).catch(() => { /* giữ nguyên dữ liệu cục bộ nếu Nói & Viết chưa sẵn sàng */ });
    },
  });

  // ---------- Mục tiêu tuần ----------
  /** Bảy chấm của tuần này; ngày có học (kể cả Nói & Viết) có dấu tích. */
  function weekDotsView(state, today) {
    const start = TA.stats.week(state, today).start;
    const act = TA.stats.activityByDay(state, swDays());
    return html`${Array.from({ length: 7 }, (_, i) => U.addDays(start, i)).map((d) => html`
          <div class="week-dot${act[d] ? ' is-active' : ''}${d === today ? ' is-today' : ''}${d > today ? ' is-future' : ''}" title="${U.fmtDate(d, 'dow-short')}${act[d] ? ' · có học' : ''}">
            <i>${act[d] ? TA.icon('check', { stroke: 2.4 }) : ''}</i><span>${U.dowShort(d)}</span></div>`)}`;
  }
  TA.registry.widget({
    id: 'week', order: 20, span: 5,
    render({ state, today }) {
      const w = TA.stats.week(state, today);
      const j = TA.stats.journey(state, today, swDays());
      return html`<section class="card" aria-labelledby="w-title">
        <div class="card__head"><h2 class="card__title" id="w-title">Tuần này</h2><span class="card__hint">${U.fmtDate(w.start, 'short')} – ${U.fmtDate(w.end, 'short')}</span></div>
        <div class="week-dots" style="margin-bottom:20px" data-week-dots>${weekDotsView(state, today)}</div>
        <div class="stack">${w.items.map((it) => html`
          <div class="goal-row">
            <span class="goal-row__label">${it.label}</span>
            <span class="goal-row__value num">${it.value}<small> / ${it.goal}</small></span>
            ${V.meter(it.value, it.goal, { thin: true, label: it.label })}
          </div>`)}</div>
        <p class="xs muted" style="margin-top:14px"><span data-week-count>${j.activeWeek}</span>/7 ngày tuần này · lỡ 1 ngày không sao, đừng bỏ 2 ngày liên tiếp.</p>
      </section>`;
    },
  });

  // ---------- Cân bằng 4 mạch học (Nation, 2007) ----------
  TA.registry.widget({
    id: 'strands', order: 25, span: 7,
    render({ state, today }) {
      const fs = TA.stats.fourStrands(state, { days: 14, today });
      return html`<section class="card" aria-labelledby="st-title">
        <div class="card__head"><h2 class="card__title" id="st-title">Cân bằng 4 mạch học</h2><a class="card__hint" href="#/method#p-strands">14 ngày · mỗi mạch 25%</a></div>
        <div class="strand-list">${fs.strands.map((x) => html`<div class="strand-row">
          <div class="strand-row__head">
            <span class="strand-row__label">${x.label}</span>
            <span class="strand-row__hint truncate">${x.hint}</span>
            <span class="strand-row__pct num">${x.pct}%</span>
          </div>
          <div class="strand-track" role="img" aria-label="${x.label}: ${x.pct}% (mục tiêu 25%)">
            <div class="strand-track__fill${x.status === 'low' ? ' strand-track__fill--low' : ''}" style="--pct:${U.clamp(x.pct / 100, 0, 1).toFixed(4)}"></div>
            <span class="strand-track__mark" title="Mốc cân bằng 25%"></span>
          </div>
        </div>`)}</div>
        ${fs.suggestion
          ? html`<div class="focus-item" style="margin-top:14px;padding-bottom:0;border-bottom:0">
              <span class="focus-item__icon">${TA.icon('bulb')}</span>
              <span class="focus-item__text">${fs.suggestion.text}</span>
              <a class="btn btn--sm btn--ghost" href="${fs.suggestion.href}">${fs.suggestion.cta}</a>
            </div>`
          : html`<p class="xs muted" style="margin-top:14px">4 mạch tự động cập nhật khi bạn ôn thẻ, làm bài, nghe chép, tự đánh giá buổi học hoặc luyện Nói &amp; Viết.</p>`}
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

  // ---------- Từ mới gần đây ----------
  TA.registry.widget({
    id: 'recent-vocab', order: 35, span: 5,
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
          <div class="row-wrap" style="margin-top:14px;justify-content:space-between">
            <a class="link-btn" href="#/vocab">Mở Từ vựng ${TA.icon('arrow-right')}</a>
            <a class="link-btn" href="#/notes?new=journal">Viết với từ vừa học ${TA.icon('arrow-right')}</a>
          </div>`
          : html`<p class="small muted">Chưa có từ nào. Thêm từ mới ngay sau mỗi buổi học để bắt đầu lịch ôn.</p>`}
      </section>`;
    },
  });

  // ---------- Buổi học ----------
  TA.registry.widget({
    id: 'sessions', order: 40, span: 12,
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
        <div class="card__head"><h2 class="card__title" id="s-title">Buổi học</h2><div class="row"><a class="link-btn" href="#/tai-len">Gửi tài liệu</a><a class="link-btn" href="#/calendar">Mở Lịch &amp; buổi học ${TA.icon('arrow-right')}</a></div></div>
        ${rows.length ? html`<div class="list list--grid">${rows.map(row)}</div>` : V.empty({ icon: 'calendar', title: 'Chưa có buổi học', text: 'Tạo buổi học đầu tiên, hoặc đặt lịch lớp trong Cài đặt để tạo cả khoá một lần.', actions: html`<button class="btn btn--primary btn--sm" data-action="new-session">${TA.icon('plus')}Tạo buổi học</button><a class="btn btn--sm" href="#/settings#lich-lop">Đặt lịch lớp</a>` })}
      </section>`;
    },
  });

  // ---------- Đều đặn ----------
  let redrawRhythm = null;   // vẽ lại bản đồ và tóm tắt khi ngày làm Nói & Viết vừa tải về
  TA.registry.widget({
    id: 'consistency', order: 60, span: 12,
    render({ state, today }) {
      return html`<section class="card" aria-labelledby="c-title">
        <div class="card__head"><h2 class="card__title" id="c-title">Nhịp học 17 tuần</h2>
          <span class="card__hint" data-rhythm-hint>${TA.stats.activeDays(state, 30, today, swDays())}/30 ngày gần nhất có học</span></div>
        <div class="rhythm"><div class="rhythm__row">
          <div class="rhythm__map" data-heatmap></div>
          <div class="rhythm__sum" data-rhythm-sum>${TA.views.rhythm(TA.stats.rhythm(state, { weeks: 17, today, swDays: swDays() }))}</div>
        </div></div>
        <div class="legend" style="margin-top:10px"><span>Ít</span><span class="legend__scale">${[0, 1, 2, 3, 4].map((i) => html`<i style="background:var(--heat-${i})"></i>`)}</span><span>Nhiều</span><span class="muted" style="margin-left:auto">Học ngắn mà đều đặn nhớ lâu hơn học dồn</span></div>
      </section>`;
    },
    mount(el, { state, today, ctx }) {
      const box = el.querySelector('[data-heatmap]');
      if (!box) return;
      const draw = () => TA.viz.heatmap(box, { counts: TA.stats.activityByDay(state, swDays()), weeks: 17, end: today, unit: 'hoạt động' });
      let off = draw();
      const redraw = () => {
        off();   // gỡ bộ theo dõi cũ để khỏi vẽ chồng
        off = draw();
        const sum = el.querySelector('[data-rhythm-sum]');
        if (sum) sum.innerHTML = String(TA.views.rhythm(TA.stats.rhythm(state, { weeks: 17, today, swDays: swDays() })));
        const hint = el.querySelector('[data-rhythm-hint]');
        if (hint) hint.textContent = `${TA.stats.activeDays(state, 30, today, swDays())}/30 ngày gần nhất có học`;
      };
      redrawRhythm = redraw;
      ctx.cleanup(() => { off(); if (redrawRhythm === redraw) redrawRhythm = null; });
    },
  });

  // ---------- Đặt nhanh Kế hoạch Nếu–Thì ----------
  function openHabitPanel() {
    const hb = TA.store.get().settings.habit || {};
    let mins = [5, 10, 15].includes(Number(hb.minMinutes)) ? Number(hb.minMinutes) : 5;
    const body = html`<form class="stack" id="habit-form" novalidate>
      <p class="small subtle">Gắn việc học vào một thói quen sẵn có (Gollwitzer, 1999) để tự bắt đầu mà không phải đắn đo.</p>
      <label class="field">
        <span class="field__label">Khi nào / sau việc gì</span>
        <input class="input" name="cue" maxlength="160" value="${hb.cue || ''}" placeholder="vd. Sau bữa tối lúc 20:00" data-autofocus>
        <div class="row-wrap" style="margin-top:6px">
          ${['Sau bữa sáng', '20:00 sau bữa tối', 'Trước khi đi ngủ'].map((p) => html`<button type="button" class="chip chip--outline" data-pick-cue="${p}">${p}</button>`)}
        </div>
      </label>
      <label class="field">
        <span class="field__label">Tôi sẽ làm</span>
        <input class="input" name="action" maxlength="160" value="${hb.action || ''}" placeholder="vd. Ôn 15 thẻ từ vựng hoặc chép 1 đoạn ngắn">
        <div class="row-wrap" style="margin-top:6px">
          ${['Ôn 15 thẻ từ vựng', 'Nghe chép 1 đoạn ngắn'].map((p) => html`<button type="button" class="chip chip--outline" data-pick-action="${p}">${p}</button>`)}
        </div>
      </label>
      <div class="field">
        <span class="field__label" id="hb-min-lbl">Mức tối thiểu mỗi ngày</span>
        <div class="segmented" role="group" aria-labelledby="hb-min-lbl">
          ${[5, 10, 15].map((m) => html`<button type="button" data-pick-min="${m}" aria-pressed="${mins === m}">${m} phút</button>`)}
        </div>
        <span class="field__hint">Ngày bận chỉ cần giữ đúng mức tối thiểu này là chuỗi không đứt.</span>
      </div>
      <label class="field">
        <span class="field__label">Lý do học của bạn (tuỳ chọn)</span>
        <input class="input" name="reason" maxlength="200" value="${hb.reason || ''}" placeholder="vd. Tự tin đọc tài liệu và giao tiếp công việc">
      </label>
      <div class="callout callout--quiet small" data-habit-preview></div>
    </form>`;
    const foot = html`<button type="button" class="btn btn--ghost" data-close>Huỷ</button><button type="submit" form="habit-form" class="btn btn--primary">Lưu lời hẹn</button>`;
    let offClose = null;
    TA.ui.panel({
      title: 'Lời hẹn học mỗi ngày',
      body,
      foot,
      onClose() { if (offClose) offClose(); },
      onMount(el, api) {
        const form = el.querySelector('#habit-form');
        const snap = () => [form.elements.cue.value, form.elements.action.value, form.elements.reason.value, mins].join('\u0001');
        const initial = snap();
        offClose = TA.forms.askClose(el, api, { dirty: () => snap() !== initial, message: 'Lời hẹn chưa được lưu.' });
        const preview = el.querySelector('[data-habit-preview]');
        const cueIn = form.elements.cue;
        const actIn = form.elements.action;
        const sync = () => {
          const c = cueIn.value.trim() || '…';
          const a = actIn.value.trim() || '…';
          preview.textContent = `“Khi ${c}, tôi sẽ ${a} tối thiểu ${mins} phút.”`;
        };
        el.addEventListener('click', (e) => {
          const pc = e.target.closest('[data-pick-cue]');
          if (pc) { cueIn.value = pc.dataset.pickCue; sync(); }
          const pa = e.target.closest('[data-pick-action]');
          if (pa) { actIn.value = pa.dataset.pickAction; sync(); }
          const pm = e.target.closest('[data-pick-min]');
          if (pm) {
            mins = Number(pm.dataset.pickMin);
            el.querySelectorAll('[data-pick-min]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.pickMin) === mins)));
            sync();
          }
        });
        cueIn.addEventListener('input', sync);
        actIn.addEventListener('input', sync);
        sync();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          TA.store.update((s) => {
            s.settings.habit = {
              cue: cueIn.value.trim().slice(0, 160),
              action: actIn.value.trim().slice(0, 160),
              minMinutes: mins,
              reason: form.elements.reason.value.trim().slice(0, 200),
            };
            s.settings.onboarded = true;
          });
          api.close();
          TA.ui.toast('Đã lưu lời hẹn');
        });
      },
    });
  }

  // ---------- Trang ----------
  const isBlank = (state) => !state.sessions.length && !state.vocab.length && !state.exercises.length && !(state.dictations || []).length && !(state.notes || []).length;
  const firstStage = (state) => (TA.firstSession ? TA.firstSession.stage(state) : 'chua');

  /** Lời chào lần đầu. full = true: trang trống (có nút dữ liệu mẫu); false: đã có nội dung lớp nên ẩn nút dữ liệu mẫu. */
  function welcome(full = true) {
    const title = 'Học đều, ôn đúng lúc, sửa từng lỗi.';
    const stage = firstStage(TA.store.get());
    return html`<section class="welcome">
      <div>
        <div class="eyebrow">Sổ học TOEIC dựa trên khoa học về trí nhớ</div>
        ${full ? html`<h1 style="margin:8px 0 16px">${title}</h1>` : html`<h2 style="margin:8px 0 16px">${title}</h2>`}
        <p class="subtle" style="max-width:52ch">Nhịp lưu mọi buổi học, từ vựng, bài tập và lỗi sai ngay trên máy của bạn, rồi nhắc bạn ôn đúng thời điểm sắp quên.</p>
        <div class="row-wrap" style="margin-top:24px">
          <a class="btn btn--primary btn--lg" href="#/bat-dau">${TA.icon('play')}${stage === 'chua' ? 'Bắt đầu (khoảng 5 phút)' : 'Học tiếp phiên đầu'}</a>
          ${full ? html`<button type="button" class="btn btn--lg btn--ghost" data-action="load-sample">${TA.icon('spark')}Xem thử với dữ liệu mẫu</button>`
            : html`<button type="button" class="btn btn--lg btn--ghost" data-action="dismiss-welcome">Để sau</button>`}
        </div>
        <p style="margin-top:16px"><strong>Bạn đã có tài liệu chưa?</strong> <a href="#/tai-len">Có, gửi tệp cho AI soạn bài</a> · <a href="#/tai-len?tim=1">Chưa, nhờ AI tìm đề</a></p>
        ${full ? html`<p class="xs muted" style="margin-top:12px">Dữ liệu mẫu có thể xoá bất cứ lúc nào trong Cài đặt.</p>` : ''}
        ${full && !(TA.storage && TA.storage.mode === 'server') ? html`<p class="xs muted" style="margin-top:8px"><strong>Sổ này nằm riêng trong trình duyệt.</strong> Khi mở thẳng tệp index.html, Nhịp dùng một bộ dữ liệu khác với khi mở bằng biểu tượng Nhịp TOEIC. Nếu bạn đã học bằng biểu tượng đó, hãy mở lại bằng biểu tượng: từ vựng và bài học vẫn còn nguyên ở đó. <a href="#/settings#du-lieu">Xem Cài đặt → Dữ liệu</a></p>` : ''}
      </div>
      <ol class="welcome__steps">
        <li><div><b>Làm thử 8 câu</b><p class="small muted">Biết ngay đúng sai và vì sao. Câu sai được giữ lại để luyện.</p></div></li>
        <li><div><b>Học 5 từ trong bài</b><p class="small muted">Nhịp hỏi lại từng từ vào lúc bạn sắp quên.</p></div></li>
        <li><div><b>Mỗi ngày 5 phút</b><p class="small muted">Ôn thẻ đến hạn, rồi học tiếp bằng tài liệu của bạn hoặc đề AI tìm giúp.</p></div></li>
      </ol>
    </section>`;
  }

  function backupReminder(state, today) {
    if (TA.storage && TA.storage.mode === 'server') return '';
    const n = state.sessions.length + state.vocab.length + state.exercises.length + (state.dictations || []).length + (state.notes || []).length;
    if (n < 10) return '';
    const days = TA.backup.daysSinceBackup(state, today);
    if (days != null && days < 7) return '';
    return html`<div class="span-12">${V.callout(html`<strong>${days == null ? 'Bạn chưa sao lưu lần nào.' : `Đã ${days} ngày chưa sao lưu.`}</strong> Dữ liệu nằm trong trình duyệt và có thể mất khi xoá lịch sử duyệt web. <button class="link-btn" data-action="backup">Xuất sao lưu ngay</button>`, { icon: 'download', tone: 'warn' })}</div>`;
  }

  TA.registry.page({
    id: 'home', path: '/', title: 'Hôm nay',
    nav: { section: 'hom-nay', label: 'Hôm nay', icon: 'home', order: 10, keywords: 'trang chu hanh trinh viec hom nay' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      // Người chỉ làm Nói & Viết (sổ không có buổi, từ, bài tập…) vẫn đã có hoạt động: không chào như người mới
      if (isBlank(state) && !swDays().length) return html`${welcome()}`;
      // Nội dung lớp có thể đã được đồng bộ trước lần mở đầu tiên → vẫn chào và mời đặt mục tiêu.
      // reviewLog/classDays: người học cũ (onboarded vẫn là false) không bị hiện lại lời chào.
      // Đang dở phiên học đầu (có thể đã chọn lịch lớp ở đó) thì vẫn mời học tiếp cho tới khi xong hoặc bấm “Để sau”.
      const midFirst = ['lam', 'tu'].includes(firstStage(state));
      const intro = !state.settings.onboarded && !state.reviewLog.length && !swDays().length && (midFirst || !state.settings.classDays.length);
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
      // Màn chào đang hiện vì chưa biết ngày làm Nói & Viết (chưa tải bản tóm tắt): hỏi bộ máy một lần, có bài thì vẽ lại trang
      if (isBlank(state) && !swDays().length && TA.sw && TA.sw.enabled && typeof TA.sw.fetchSummary === 'function') {
        TA.sw.fetchSummary({ days: 7, today }).then(() => { if (root.isConnected && swDays().length) ctx.rerender(); }).catch(() => {});
      }
      TA.registry.widgets().forEach((w) => {
        const el = root.querySelector(`[data-widget="${w.id}"]`);
        if (el && w.mount) w.mount(el, { state, today, ctx });
      });
      if (ctx.animate && TA.motion && (typeof TA.motion.isFull === 'function' ? TA.motion.isFull() : !TA.motion.reduced())) {
        const scoreEl = root.querySelector('[data-count-score]');
        if (scoreEl) TA.motion.countUp(scoreEl, Number(scoreEl.dataset.countScore), { duration: 240 });
        // Trang đang mờ vào cả khối (View Transition, page--static) thì thôi: hai lớp chồng nhau trông như nháy hai lần
        const faded = !!(root.classList && root.classList.contains('page--static'));
        if (!faded && typeof TA.motion.stagger === 'function') TA.motion.stagger(root, '[data-widget]');
      }
      ctx.on('click', '[data-action="new-session"]', () => TA.forms.session());
      ctx.on('click', '[data-action="new-word"]', () => TA.forms.vocab());
      ctx.on('click', '[data-action="edit-habit"]', () => openHabitPanel());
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
