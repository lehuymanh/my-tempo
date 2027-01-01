/**
 * Tiến độ — điểm thi thử so với mục tiêu, Listening/Reading, từ vựng tích luỹ,
 * nhịp học, độ chính xác theo Part.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;

  /** Đề thi thử có điểm đang hiện (TA.exam.mocks bỏ điểm do lần luyện vài Part, làm từng câu bỏ dở ghi). */
  const mocksOf = (state) => (TA.exam && TA.exam.mocks ? TA.exam.mocks(state) : TA.exercises.mocks(state));

  /** Ngày có làm Nói & Viết từ bản tóm tắt tải gần nhất; rỗng khi chưa có (file://, bộ máy chưa chạy). */
  function swActivityDays() {
    return TA.sw && typeof TA.sw.activityDays === 'function' ? TA.sw.activityDays() : [];
  }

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
          <span class="stat__label" title="Ước tính: thời gian ôn thẻ tính theo đồng hồ, các phần còn lại (bài tập, buổi lớp, Nói và Viết) tính theo số bài hoặc số câu đã làm.">Thời gian học (ước tính)</span>
          <span class="stat__value num">${U.fmtNum(d.totalMinutes ?? 0)}<small> phút</small></span>
          ${d.journalEntries ? html`<span class="stat__delta">${U.fmtNum(d.journalEntries)} nhật ký tiếng Anh</span>` : ''}
        </div>
        <div class="stat">
          <span class="stat__label" title="Gồm cả thẻ học lại trong lượt và lượt Luyện thêm.">Lượt ôn thẻ</span>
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
            <span>${U.fmtNum(m.openTotal ?? 0)} lỗi chưa sửa xong${m.confidentOpen ? ` (${U.fmtNum(m.confidentOpen)} lỗi từng rất chắc)` : ''} · 7 ngày qua sửa xong ${U.fmtNum(m.mastered7d ?? 0)}</span>
          </div>
          ${topErrors.length ? html`<div class="row-wrap">${topErrors.slice(0, 4).map((e) => html`<span class="chip chip--warn">${e.label}: ${e.count}</span>`)}</div>` : ''}
        </div>
        <div class="digest-box">
          <div class="digest-box__title">Việc nên làm tiếp</div>
          ${roiList.length ? html`<div class="digest-roi">${roiList.slice(0, 2).map((roi, idx) => html`
            <div class="digest-roi__item">
              <div class="roi-item__title">${roi.title}</div>
              ${roi.reason ? html`<p class="small muted">${roi.reason}</p>` : ''}
              <div class="digest-roi__foot">
                ${roi.minutes ? html`<span class="chip chip--outline">${TA.icon('clock')}khoảng ${Math.round(Number(roi.minutes))} phút</span>` : html`<span></span>`}
                <a class="btn btn--sm${idx === 0 ? ' btn--primary' : ''}" href="${U.safeUrl(roi.href || '#/')}">${roi.cta || 'Bắt đầu'}</a>
              </div>
            </div>`)}</div>`
          : html`<p class="small muted">Bạn đang theo sát kế hoạch — tiếp tục ôn thẻ đến hạn hoặc mở một bài luyện ngắn.</p>`}
        </div>
      </div>`;
  }

  /** Thay nội dung khối khi số liệu về mà khối không co lại rồi giãn ra (giữ chiều cao cũ làm mức tối thiểu). */
  // ---------- Lịch sử làm bài: gần nhất, theo Part, theo bộ đề (TA.exam.history) ----------
  const HIST_TABS = [
    { id: 'recent', label: 'Gần nhất' },
    { id: 'part', label: 'Theo Part' },
    { id: 'test', label: 'Theo bộ đề' },
    { id: 'hot', label: 'Hay sai' },
  ];
  const HIST_MODE = { that: 'Thi thật', luyen: 'Luyện', quiz: 'Làm từng câu', retry: 'Làm lại câu sai', paper: 'Trên giấy' };
  const HIST_DAYS = 90;
  const TEST_SHOW = 12;
  /** "45 phút", "3 giờ 10 phút", "dưới 1 phút"; không có → ''. */
  function durText(s) {
    if (s == null || !(Number(s) > 0)) return ''; // không đo được (ghi trên giấy): để trống, không phải "dưới 1 phút"
    const m = Math.round(Number(s) / 60);
    if (m < 1) return 'dưới 1 phút';
    if (m < 60) return `${m} phút`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} giờ ${r} phút` : `${h} giờ`;
  }
  /** Ô số liệu lớn: chữ "giờ", "phút" thu nhỏ để không xuống dòng. */
  const durStat = (s) => durText(s).split(/( giờ| phút)/).map((x) => (x === ' giờ' || x === ' phút' ? html`<small>${x}</small>` : x));
  const pctText = (p) => (p == null ? '–' : `${Math.round(p)}%`);
  /** Mức của tỉ lệ đúng (tô huy hiệu, ô Part): từ 80% tốt, từ 60% khá, dưới 60% cần luyện; chưa chấm thì xám. */
  const bandOf = (p) => (p == null ? 'none' : p >= 80 ? 'good' : p >= 60 ? 'mid' : 'low');
  const BAND_LABEL = { good: 'tốt', mid: 'khá', low: 'cần luyện', none: 'chưa chấm' };
  /** Tên bài (dài thì cắt 2 dòng, rê chuột xem đủ): liên kết khi mở được. */
  const titleLink = (href, t) => {
    const title = t || 'Bài không tên';
    return href ? html`<a href="${href}" title="${title}">${title}</a>` : html`<span title="${title}">${title}</span>`;
  };

  function historyRecent(h, showEst, today) {
    const days = [];
    for (const r of h.recent) {
      const g = days[days.length - 1];
      if (g && g.day === r.day) g.rows.push(r);
      else days.push({ day: r.day, rows: [r] });
    }
    const dayName = (d) => {
      const rel = U.relativeDay(d, today);
      return rel === 'Hôm nay' || rel === 'Hôm qua' ? `${rel} · ${U.fmtDate(d, 'dow-short')}` : U.fmtDate(d, 'long');
    };
    return html`<div class="hist-days">${days.map((g) => html`<section class="hist-day">
        <h3 class="hist-label">${dayName(g.day)} <span class="muted">· ${g.rows.length} lượt</span></h3>
        <ol class="hist-runs">${g.rows.map((r) => {
          const band = bandOf(r.pct);
          const at = r.mode === 'paper' ? '' : new Date(r.at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
          return html`<li class="hist-run">
            <span class="hist-badge hist-band--${band}" title="${r.pct == null ? 'Chưa chấm' : `Đúng ${pctText(r.pct)}: ${BAND_LABEL[band]}`}">${pctText(r.pct)}</span>
            <div class="hist-run__main">
              <div class="hist-title">${titleLink(r.href, r.title)}</div>
              <div class="hist-run__chips"><span class="chip chip--outline">${HIST_MODE[r.mode] || r.mode}</span>${r.scope ? html`<span class="chip">${r.scope}</span>` : ''}${at ? html`<span class="xs muted">${at}</span>` : ''}</div>
            </div>
            <dl class="hist-stats">
              <div><dt>Đúng</dt><dd class="num">${r.correct != null && r.total ? `${r.correct}/${r.total}` : '–'}</dd></div>
              ${showEst && r.score != null ? html`<div><dt>Điểm</dt><dd class="num">${r.score}</dd></div>` : ''}
              <div><dt>Thời gian</dt><dd class="num">${durText(r.seconds) || '–'}</dd></div>
            </dl>
          </li>`;
        })}</ol></section>`)}</div>
      <p class="xs muted hist-note">${h.total > h.recent.length ? `${h.recent.length} trong ${h.total} lượt, mới nhất trước. ` : ''}Bấm tên bài để mở lượt đó: lần thi trong phòng thi mở kết quả và xem lại từng câu.</p>`;
  }

  function historyByPart(h) {
    const P = TA.toeic.PARTS;
    const metaOf = (p) => P.find((x) => String(x.id) === p) || {};
    const done = h.byPart.filter((p) => p.pct != null && p.answered >= 5);
    const low = done.length > 1 ? done.reduce((a, b) => (b.pct < a.pct ? b : a)) : null;
    const weakest = low && low.pct < 80 ? low : null; // đã tốt cả (từ 80%) thì không gắn "Nên luyện"
    const tile = (p) => {
      const meta = metaOf(p.part);
      const head = html`<div class="hist-part__head"><b>Part ${p.part}</b> <span class="muted small">${meta.name || ''}</span></div>`;
      if (!p.runs) return html`<li class="hist-part is-empty">${head}<p class="small muted">Chưa làm trong ${HIST_DAYS} ngày</p></li>`;
      const band = bandOf(p.pct);
      const d = p.last && p.last.pct != null && p.prev != null ? Math.round(p.last.pct - p.prev) : null;
      const w = Math.max(0, Math.min(100, Number(p.pct) || 0));
      return html`<li class="hist-part hist-band-${band}${weakest === p ? ' is-weakest' : ''}">
        ${head}
        <div class="hist-part__pct num">${pctText(p.pct)}</div>
        <div class="hist-part__bar" role="img" aria-label="Đúng ${pctText(p.pct)} trên ${p.answered} câu"><span style="width:${w}%"></span></div>
        ${p.trend && p.trend.length > 1 ? html`<div class="hist-part__spark">${sparkline(p.trend, { w: 148, h: 30 })}</div>` : ''}
        <div class="hist-part__meta xs">
          <span>${p.runs} lượt · ${p.answered} câu</span>
          ${d != null ? html`<span class="hist-trend hist-trend--${d > 0 ? 'up' : d < 0 ? 'down' : 'flat'}" title="Lượt gần nhất so với lượt trước, điểm phần trăm">${d > 0 ? `▲ +${d}` : d < 0 ? `▼ −${-d}` : '= 0'}</span>` : ''}
          ${p.avg != null ? html`<span title="Thời gian trung bình mỗi câu (phòng thi)">${TA.exam.clock(p.avg)}/câu</span>` : ''}
        </div>
        ${p.last ? html`<div class="xs muted">Gần nhất ${p.last.href ? html`<a href="${p.last.href}">${pctText(p.last.pct)} · ${U.fmtDate(p.last.day, 'short')}</a>` : `${pctText(p.last.pct)} · ${U.fmtDate(p.last.day, 'short')}`}</div>` : ''}
        ${weakest === p ? html`<span class="chip chip--warn hist-part__flag">Nên luyện</span>` : ''}
      </li>`;
    };
    const group = (sec, label) => html`<section class="hist-sec hist-sec--${sec}"><h3 class="hist-label">${label}</h3>
      <ol class="hist-parts">${h.byPart.filter((p) => metaOf(p.part).sec === sec).map(tile)}</ol></section>`;
    const anyWeek = (h.weekly || []).some((x) => x.L != null || x.R != null);
    return html`${anyWeek ? html`<section class="hist-sec hist-weeks"><h3 class="hist-label">Tiến bộ 12 tuần: tỉ lệ đúng mỗi tuần</h3>
        <div class="legend" style="margin-bottom:6px"><span><i class="line" style="background:var(--viz-1)"></i>Listening</span><span><i class="line" style="background:var(--viz-2)"></i>Reading</span></div>
        <div class="chart-slot" style="--chart-h:200px" data-chart="hist-weeks"></div></section>` : ''}
      ${group('L', 'Listening · Part 1–4')}${group('R', 'Reading · Part 5–7')}
      <p class="xs muted hist-note">Cộng mọi lượt làm trong ${HIST_DAYS} ngày, theo từng câu; không tính làm lại câu sai và điểm ghi trên giấy. Màu: từ 80% tốt, từ 60% khá, dưới 60% cần luyện. Thời gian mỗi câu chỉ có ở Part 5–7 khi làm trong phòng thi (phần nghe chạy theo băng).</p>`;
  }

  const sparkline = (trend, opts) => V.sparkline(trend, opts);

  function historyByTest(h, showEst) {
    const card = (t) => html`<li class="hist-test">
        <div class="hist-test__head">
          <div class="hist-title">${titleLink(t.href, t.title)}</div>
          <span class="hist-badge hist-badge--sm hist-band--${bandOf(t.last.pct)}" title="Lượt gần nhất">${pctText(t.last.pct)}</span>
        </div>
        <div class="hist-test__body">${sparkline(t.trend)}
          <dl class="hist-stats">
            <div><dt>Lượt</dt><dd class="num">${t.runs}</dd></div>
            <div><dt>Tốt nhất</dt><dd class="num">${pctText(t.best.pct)}${showEst && t.best.score != null ? html`<span class="muted"> · ${t.best.score}</span>` : ''}</dd></div>
            <div><dt>Thời gian</dt><dd class="num">${durText(t.seconds) || '–'}</dd></div>
          </dl>
        </div>
        <div class="xs muted">Gần nhất ${t.last.href ? html`<a href="${t.last.href}">${U.fmtDate(t.last.day, 'short')}</a>` : U.fmtDate(t.last.day, 'short')} · ${HIST_MODE[t.last.mode] || ''}${t.last.scope ? ` · ${t.last.scope}` : ''}</div>
      </li>`;
    const head = h.byTest.slice(0, TEST_SHOW), rest = h.byTest.slice(TEST_SHOW);
    return html`<ol class="hist-tests">${head.map(card)}</ol>
      ${rest.length ? html`<details class="hist-more"><summary>Xem thêm ${rest.length} bộ đề, bài</summary><ol class="hist-tests">${rest.map(card)}</ol></details>` : ''}
      <p class="xs muted hist-note">Bộ làm gần nhất trước. Đường xu hướng: tỉ lệ đúng của tối đa 12 lượt gần nhất, vạch đứt là mức 80%. Thời gian cộng mọi lượt, mỗi lượt tính tối đa 3 giờ. Bấm tên để mở phòng thi (hoặc trang bài), bấm ngày để mở lượt gần nhất.</p>`;
  }

  const partName = (p) => (TA.toeic.PARTS.find((x) => String(x.id) === String(p)) || {}).name || '';

  function historyHot(h) {
    const parts = h.byPart.filter((p) => p.answered)
      .map((p) => ({ ...p, wrong: p.answered - p.correct, rate: U.pct(p.answered - p.correct, p.answered) }))
      .sort((a, b) => b.rate - a.rate || b.wrong - a.wrong);
    return html`<section class="hist-sec"><h3 class="hist-label">Part sai nhiều nhất (${HIST_DAYS} ngày)</h3>
        ${parts.length ? html`<ol class="hist-errbars">${parts.map((p) => html`<li>
          <span class="hist-errbars__name"><b>Part ${p.part}</b> <span class="muted small">${partName(p.part)}</span></span>
          <span class="hist-errbars__bar" role="img" aria-label="Sai ${pctText(p.rate)}"><span style="width:${Math.max(0, Math.min(100, p.rate || 0))}%"></span></span>
          <span class="hist-errbars__val num">${p.wrong}/${p.answered} câu sai · ${pctText(p.rate)}</span></li>`)}</ol>`
          : html`<p class="small muted">Chưa có câu nào được chấm trong ${HIST_DAYS} ngày.</p>`}
      </section>
      <section class="hist-sec"><h3 class="hist-label">Câu sai từ 2 lượt trở lên</h3>
        ${h.hot && h.hot.length ? html`<ol class="hist-runs">${h.hot.map((w) => html`<li class="hist-run">
            <span class="hist-badge hist-badge--sm hist-band--low" title="Số lượt sai / số lượt làm câu này">${w.wrong}/${w.done}</span>
            <div class="hist-run__main">
              <div class="hist-title">${titleLink(w.href, `Câu ${w.no ?? '?'}`)}</div>
              <div class="hist-sub small muted" title="${w.title || 'Bài không tên'}">${w.title || 'Bài không tên'}</div>
              <div class="hist-run__chips">${w.part ? html`<span class="chip">Part ${w.part}</span>` : ''}${w.lastWrong
                ? html`<span class="chip chip--warn">Lần gần nhất vẫn sai</span>` : html`<span class="chip chip--accent">Lần gần nhất đã đúng</span>`}<span class="xs muted">${U.fmtDate(w.day, 'short')}</span></div>
            </div>
          </li>`)}</ol>`
          : html`<p class="small muted">Chưa có câu nào sai từ 2 lượt trở lên. Câu sai lần đầu nằm trong <a href="#/mistakes">Sổ lỗi sai</a>.</p>`}
      </section>
      <p class="xs muted hist-note">Câu sai gom theo bài và số câu, kể cả lượt làm lại câu sai. Bấm tên câu để xem lại đúng lượt gần nhất; ôn từng câu trong <a href="#/mistakes">Sổ lỗi sai</a>.</p>`;
  }

  /** Bản tóm tắt để dán cho AI (Claude, ChatGPT…): số liệu theo Part, theo tuần, câu hay sai (không chép chữ của đề). */
  function historyAiText(h, today) {
    const s = h.summary;
    const L = [];
    L.push(`Lịch sử luyện TOEIC Listening & Reading của tôi (${s.days} ngày gần nhất, xuất từ ứng dụng Nhịp ngày ${U.fmtDate(today, 'numeric')}):`);
    L.push(`- ${s.runs} lượt làm, ${s.answered} câu, đúng ${pctText(s.pct)}, thời gian luyện ${durText(s.seconds) || 'không rõ'}.`);
    L.push('', 'Theo Part (tỉ lệ đúng, số câu, lượt gần nhất so với lượt trước, thời gian mỗi câu):');
    for (const p of h.byPart) {
      if (!p.runs) { L.push(`- Part ${p.part} (${partName(p.part)}): chưa làm`); continue; }
      const d = p.last && p.last.pct != null && p.prev != null ? Math.round(p.last.pct - p.prev) : null;
      L.push(`- Part ${p.part} (${partName(p.part)}): ${pctText(p.pct)} trên ${p.answered} câu, ${p.runs} lượt${d != null ? `, lượt gần nhất ${d >= 0 ? '+' : '−'}${Math.abs(d)} điểm %` : ''}${p.avg != null ? `, ${TA.exam.clock(p.avg)} mỗi câu` : ''}`);
    }
    const weeks = (h.weekly || []).filter((w) => w.L != null || w.R != null);
    if (weeks.length) {
      L.push('', 'Tỉ lệ đúng theo tuần (Listening / Reading):');
      for (const w of weeks) L.push(`- Tuần từ ${U.fmtDate(w.start, 'numeric')}: ${pctText(w.L)} / ${pctText(w.R)} (${w.runs} lượt)`);
    }
    if (h.hot && h.hot.length) {
      L.push('', 'Câu tôi hay sai (sai từ 2 lượt trở lên):');
      for (const w of h.hot.slice(0, 12)) L.push(`- ${w.title || 'Bài không tên'}, câu ${w.no ?? '?'}${w.part ? ` (Part ${w.part})` : ''}: sai ${w.wrong}/${w.done} lượt, lần gần nhất ${w.lastWrong ? 'vẫn sai' : 'đã đúng'}`);
    }
    L.push('', 'Nhờ bạn: 1) chỉ ra 3 điểm yếu chính và nguyên nhân có thể (kỹ năng, dạng câu, quản lý thời gian); 2) lập kế hoạch luyện 2 tuần, mỗi ngày 30–45 phút, ưu tiên các Part yếu; 3) gợi ý cách ôn những câu hay sai ở trên. Trả lời bằng tiếng Việt.');
    return L.join('\n');
  }

  /** Khung "Lịch sử làm bài": tóm tắt 90 ngày + ba tab đổi bằng ?ls= (giữ vị trí cuộn); chưa có lượt nào thì trạng thái rỗng. */
  function historyCard(state, query, today) {
    const tab = HIST_TABS.some((t) => t.id === query.ls) ? query.ls : 'recent';
    const h = TA.exam && TA.exam.history ? TA.exam.history(state, { today, days: HIST_DAYS, limit: 15 }) : { total: 0 };
    const showEst = ((state.settings && state.settings.exam) || {}).showEstimate !== false;
    if (!h.total) {
      return html`<section class="span-12 card" id="lich-su-lam-bai" aria-labelledby="ls-title">
        <div class="card__head"><h2 class="card__title" id="ls-title">Lịch sử làm bài</h2></div>
        ${V.empty({ icon: 'chart', title: 'Chưa có lượt làm nào', text: 'Làm một đề trong phòng thi hoặc một bài tập: mỗi lượt làm hiện ở đây, xem được theo Part và theo bộ đề.' })}
      </section>`;
    }
    const s = h.summary;
    const body = tab === 'part' ? historyByPart(h) : tab === 'test' ? historyByTest(h, showEst) : tab === 'hot' ? historyHot(h) : historyRecent(h, showEst, today);
    return html`<section class="span-12 card" id="lich-su-lam-bai" aria-labelledby="ls-title">
      <div class="card__head"><div><h2 class="card__title" id="ls-title">Lịch sử làm bài</h2><span class="card__hint">${h.total} lượt từ trước tới nay</span></div>
        <button type="button" class="btn btn--sm" data-action="copy-history-ai" title="Sao chép số liệu theo Part, theo tuần và các câu hay sai (không chép chữ của đề) để dán cho Claude, ChatGPT… nhờ phân tích. Claude Desktop có cài Nhịp (MCP) thì đọc thẳng được, không cần dán.">${TA.icon('spark')}Nhờ AI phân tích</button></div>
      <div class="stat-row hist-summary">
        <div class="stat"><span class="stat__label">Lượt làm (${s.days} ngày)</span><span class="stat__value">${s.runs}</span></div>
        <div class="stat"><span class="stat__label">Câu đã làm</span><span class="stat__value">${s.answered}</span></div>
        <div class="stat"><span class="stat__label">Tỉ lệ đúng</span><span class="stat__value hist-band-text--${bandOf(s.pct)}">${pctText(s.pct)}</span></div>
        <div class="stat"><span class="stat__label" title="Mỗi lượt tính tối đa 3 giờ (lượt bỏ quên không nộp không làm phình số giờ)">Thời gian luyện</span><span class="stat__value">${durText(s.seconds) ? durStat(s.seconds) : '–'}</span></div>
      </div>
      <div class="tabs hist-tabs" role="tablist" aria-label="Cách xem lịch sử làm bài">${HIST_TABS.map((t) => html`<button type="button" class="tab" role="tab" id="ls-tab-${t.id}" data-ls="${t.id}" aria-selected="${t.id === tab ? 'true' : 'false'}" aria-controls="ls-panel">${t.label}</button>`)}</div>
      <div id="ls-panel" role="tabpanel" aria-labelledby="ls-tab-${tab}">${body}</div>
    </section>`;
  }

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

  const REFLEX_LABELS = [['flip', 'Lật thẻ'], ['mc', 'Chọn từ'], ['type', 'Gõ từ'], ['listen', 'Nghe'], ['teach', 'Gợi ý']];
  /** Thẻ "Tốc độ phản xạ": lượt nhớ đúng theo cách hỏi, chỉ để theo dõi. */
  function reflexCard(state) {
    const data = TA.stats.reflex(state);
    const rows = REFLEX_LABELS.filter(([m]) => data[m].count);
    return html`<section class="span-12 card reflex" data-reflex>
      <div class="card__head"><h2 class="card__title">Tốc độ phản xạ</h2><span class="card__hint">lượt nhớ đúng, không tính học lại</span></div>
      ${rows.length ? html`<div class="table-wrap"><table class="table table--cards">
        <thead><tr><th>Cách hỏi</th><th class="r">Lượt</th><th class="r">Nhanh &lt; 2,5 s</th><th class="r">Vừa 2,5–6 s</th><th class="r">Chậm &gt; 6 s</th></tr></thead>
        <tbody>${rows.map(([m, label]) => {
          const g = data[m];
          return html`<tr data-reflex-mode="${m}"><td class="td-main">${label}</td><td class="r num" data-label="Lượt">${g.count}</td>${g.ready
            ? html`<td class="r num" data-label="Nhanh < 2,5 s">${g.fast}</td><td class="r num" data-label="Vừa 2,5–6 s">${g.mid}</td><td class="r num" data-label="Chậm > 6 s">${g.slow}</td>`
            : html`<td class="r muted" colspan="3">${g.note}</td>`}</tr>`;
        })}</tbody></table></div>`
        : html`<p class="small muted">Chưa có dữ liệu. Ôn vài thẻ rồi quay lại.</p>`}
      <p class="xs muted" style="margin-top:8px">Chỉ để theo dõi, không ảnh hưởng lịch ôn. Mỗi cách hỏi cần ít nhất 20 lượt mới chia nhóm.</p>
    </section>`;
  }

  TA.registry.page({
    id: 'progress', path: '/progress', title: 'Tiến độ',
    nav: { section: 'tien-do', label: 'Tiến độ', icon: 'chart', order: 70, keywords: 'diem thi thu thong ke' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const st = state.settings;
      const mocks = mocksOf(state);
      const latest = TA.stats.latestScore(state);
      const ret = TA.srs.retention(state);
      const gain = latest && st.baselineScore ? latest.value - st.baselineScore : null;
      const swOnline = swSummaryEnabled();
      const swDays = swActivityDays(); // ngày làm Nói & Viết (bản tóm tắt tải gần nhất) tính vào chuỗi ngày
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
            <div class="stat"><span class="stat__label">Ngày có học (30 ngày)</span><span class="stat__value"><span data-stat-active-days>${TA.stats.activeDays(state, 30, today, swDays)}</span><small>/30</small></span></div>
            <div class="stat"><span class="stat__label">Chuỗi ngày liên tục</span><span class="stat__value" data-stat-streak>${TA.stats.streak(state, today, swDays)}</span></div>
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

          ${historyCard(state, ctx.query || {}, today)}

          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Tổng điểm thi thử</h2><span class="card__hint">ước tính · thang 10–990</span></div>
            ${mocks.length ? html`<div class="chart-slot" style="--chart-h:240px" data-chart="total"></div>` : V.empty({ icon: 'chart', title: 'Chưa có đề thi thử', text: 'Ghi điểm Listening và Reading của mỗi đề thi thử để thấy đường tiến bộ.', actions: html`<button class="btn btn--sm btn--primary" data-action="new-mock">${TA.icon('plus')}Ghi đề thi thử</button>` })}
          </section>
          <section class="span-5 card">
            <div class="card__head"><h2 class="card__title">Listening và Reading</h2><span class="card__hint">ước tính · thang 5–495</span></div>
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

          ${reflexCard(state)}

          <section class="span-12 card">
            <div class="card__head"><h2 class="card__title">Nhịp học 26 tuần</h2><span class="card__hint">lượt ôn, từ mới, bài tập, buổi học</span></div>
            <div class="rhythm rhythm--wide"><div class="rhythm__row">
              <div class="rhythm__map chart-slot chart-slot--heat" data-chart="heat"></div>
              <div class="rhythm__sum" data-rhythm-sum>${TA.views.rhythm(TA.stats.rhythm(state, { weeks: 26, today, swDays }))}</div>
            </div></div>
          </section>

          ${mocks.length ? html`<section class="span-12 card">
            <div class="card__head"><h2 class="card__title">Bảng điểm thi thử</h2><span class="card__hint">điểm ước tính</span></div>
            <div class="table-wrap"><table class="table table--cards">
              <thead><tr><th>Ngày</th><th>Đề</th><th class="r">Listening</th><th class="r">Reading</th><th class="r">Tổng</th><th class="r">So với lần trước</th></tr></thead>
              <tbody>${mocks.map((m, i) => {
                const t = TA.exercises.mockTotal(m);
                const prev = i ? TA.exercises.mockTotal(mocks[i - 1]) : null;
                return html`<tr data-edit="${m.id}" data-action="edit"><td>${U.fmtDate(TA.exercises.mockTime(m).day, 'numeric')}</td>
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
      const mocks = mocksOf(state);
      const labels = mocks.map((m) => U.fmtDate(TA.exercises.mockTime(m).day, 'short'));
      const tip = (i) => `${mocks[i].title} · ${U.fmtDate(TA.exercises.mockTime(mocks[i]).day, 'numeric')}`;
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
      let heatOff = null;
      const drawHeat = () => { // vẽ lại khi vừa có ngày Nói & Viết: gỡ bộ theo dõi cũ để khỏi vẽ chồng
        if (!el('heat')) return;
        if (heatOff) heatOff();
        heatOff = TA.viz.heatmap(el('heat'), { counts: TA.stats.activityByDay(state, swActivityDays()), weeks: 26, end: today, unit: 'hoạt động' });
        const sum = root.querySelector('[data-rhythm-sum]');
        if (sum) sum.innerHTML = String(TA.views.rhythm(TA.stats.rhythm(state, { weeks: 26, today, swDays: swActivityDays() })));
      };
      ctx.cleanup(() => { if (heatOff) heatOff(); });
      drawHeat();
      TA.viz.bindTips(root);

      let currentDigest = TA.stats && typeof TA.stats.weeklyDigest === 'function'
        ? TA.stats.weeklyDigest(state, { swSummary: null, today })
        : null;

      if (swSummaryEnabled()) {
        TA.sw.fetchSummary({ days: 7, today }).then((swSummary) => {
          if (!root.isConnected) return;
          // Ngày làm Nói & Viết vừa tải về: cập nhật chuỗi ngày, ngày có học và bản đồ nhiệt
          const days = swActivityDays();
          const activeEl = root.querySelector('[data-stat-active-days]');
          if (activeEl) activeEl.textContent = String(TA.stats.activeDays(state, 30, today, days));
          const streakEl = root.querySelector('[data-stat-streak]');
          if (streakEl) streakEl.textContent = String(TA.stats.streak(state, today, days));
          drawHeat();   // cả khi danh sách về rỗng (vừa xoá hết lượt Nói & Viết): bản đồ và tóm tắt không giữ ngày cũ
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
          : `Tổng kết 7 ngày gần nhất (${currentDigest.start} – ${currentDigest.end}): ${currentDigest.activeDays}/7 ngày, khoảng ${currentDigest.totalMinutes} phút.`;
        const ok = await copyText(text);
        if (ok) TA.ui.toast('Đã sao chép tóm tắt tuần — bạn có thể dán hỏi trợ lý AI', { type: 'ok' });
        else TA.ui.toast('Không sao chép được tự động', { type: 'error' });
      });

      ctx.on('click', '[data-action="new-mock"]', () => TA.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } }));
      // Lịch sử làm bài: biểu đồ tỉ lệ đúng theo tuần (tab Theo Part), nút sao chép cho AI
      const hw = root.querySelector('[data-chart="hist-weeks"]');
      if (hw) {
        const hist = TA.exam.history(state, { today, days: HIST_DAYS, limit: 0 });
        const wk = hist.weekly;
        ctx.cleanup(TA.viz.line(hw, {
          labels: wk.map((w) => U.fmtDate(w.start, 'short')),
          tipLabel: (i) => `Tuần từ ${U.fmtDate(wk[i].start, 'numeric')} · ${wk[i].runs} lượt`,
          aria: 'Tỉ lệ đúng Listening và Reading theo tuần, 12 tuần gần nhất',
          series: [
            { name: 'L', color: 'var(--viz-1)', values: wk.map((w) => w.L) },
            { name: 'R', color: 'var(--viz-2)', values: wk.map((w) => w.R) },
          ],
          yMin: 0, yMax: 100, height: 200,
        }));
      }
      ctx.on('click', '[data-action="copy-history-ai"]', async () => {
        const hist = TA.exam.history(state, { today, days: HIST_DAYS, limit: 0 });
        const ok = await copyText(historyAiText(hist, today));
        TA.ui.toast(ok ? 'Đã sao chép tóm tắt. Dán vào Claude, ChatGPT… để nhờ phân tích và lập kế hoạch luyện.' : 'Không sao chép được, thử lại.', { type: ok ? 'ok' : 'error', timeout: 7000 });
      });
      // Lịch sử làm bài: đổi tab bằng query (giữ vị trí cuộn vì cùng trang), mũi tên trái/phải chuyển tab
      if (TA.nav && TA.nav.reveal && root.querySelector) TA.nav.reveal(root.querySelector('.hist-tabs'));   // điện thoại: tab đang chọn vào giữa
      ctx.on('click', '[data-ls]', (e, b) => ctx.setQuery({ ls: b.dataset.ls === 'recent' ? null : b.dataset.ls }));
      ctx.on('keydown', '[data-ls]', (e, b) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const ids = HIST_TABS.map((t) => t.id);
        const i = ids.indexOf(b.dataset.ls);
        const next = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
        e.preventDefault();
        ctx.setQuery({ ls: next === 'recent' ? null : next });
      });
      // Nút tên đề trong hàng cho phép mở bằng bàn phím; cú click của nút nổi lên tới hàng này
      ctx.on('click', 'tr[data-action="edit"]', (e, tr) => {
        const ex = TA.exercises.get(ctx.state, tr.dataset.edit);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
