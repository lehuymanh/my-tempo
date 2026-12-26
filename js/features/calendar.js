/**
 * Lịch & buổi học — lưới tháng (Thứ Hai đầu tuần) + bảng chi tiết ngày.
 * URL: #/calendar?m=2026-09&d=2026-09-24
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  function dayData(state) {
    const sessions = U.groupBy(TA.sessions.sorted(state), (s) => s.date);
    const vocab = U.groupBy(state.vocab, (v) => v.date);
    const exercises = U.groupBy(state.exercises, (e) => e.date);
    // Bài đã làm vào một ngày khác ngày giao (gói đề: ngày giao là ngày của gói): hiện thêm ở ngày làm
    const doneOn = U.groupBy(state.exercises.filter((e) => e.status === 'done' && TA.exercises.doneDay(e) && TA.exercises.doneDay(e) !== e.date), (e) => TA.exercises.doneDay(e));
    const due = U.groupBy(state.exercises.filter((e) => e.dueDate && e.status !== 'done'), (e) => e.dueDate);
    return { sessions, vocab, exercises, due, doneOn };
  }

  /** Một ô ngày. Chỉ ô `tabDay` nằm trong thứ tự Tab (roving tabindex); phím mũi tên di chuyển giữa các ô. */
  function cell(iso, month, sel, today, tabDay, data, forecast, state) {
    const d = U.parseISO(iso);
    const out = d.getMonth() !== month;
    const dow = d.getDay();
    const ss = data.sessions.get(iso) || [];
    const vc = (data.vocab.get(iso) || []).length;
    const ex = (data.exercises.get(iso) || []).length;
    const exDone = (data.doneOn.get(iso) || []).length;
    const dueEx = (data.due.get(iso) || []).length;
    const rv = state.daily[iso]?.rv || 0;
    const fc = forecast[iso];
    const cls = ['cal__cell', out && 'is-out', iso === today && 'is-today', iso === sel && 'is-selected', (dow === 0 || dow === 6) && 'is-weekend'].filter(Boolean).join(' ');
    const label = `${U.fmtDate(iso)}${ss.length ? `, ${ss.length} buổi học` : ''}${vc ? `, ${vc} từ mới` : ''}`;
    return html`<button type="button" class="${cls}" id="day-${iso}" tabindex="${iso === tabDay ? 0 : -1}" data-day="${iso}" aria-label="${label}" aria-pressed="${iso === sel}"${iso === today ? TA.h.raw(' aria-current="date"') : ''}>
      <span class="cal__num">${d.getDate()}</span>
      ${ss.slice(0, 2).map((s) => html`<span class="cal__event cal__event--${s.status}" title="${TA.sessions.label(state, s)}"><span>${TA.sessions.label(state, s)}</span></span>`)}
      ${ss.length > 2 ? html`<span class="xs muted">+${ss.length - 2} buổi</span>` : ''}
      <span class="cal__marks">
        ${vc ? html`<span title="${vc} từ mới">${TA.icon('cards')}${vc}</span>` : ''}
        ${ex ? html`<span title="${ex} bài tập">${TA.icon('clipboard')}${ex}</span>` : ''}
        ${exDone ? html`<span title="${exDone} bài đã làm ngày này">${TA.icon('check')}${exDone}</span>` : ''}
        ${dueEx ? html`<span title="${dueEx} bài đến hạn nộp" style="color:var(--danger)">${TA.icon('clock')}${dueEx}</span>` : ''}
        ${rv && iso <= today ? html`<span title="Đã ôn ${rv} lượt">${TA.icon('repeat')}${rv}</span>` : ''}
        ${fc && iso > today ? html`<span class="due" title="Dự kiến ${fc} thẻ đến hạn">${TA.icon('repeat')}${fc}</span>` : ''}
      </span>
    </button>`;
  }

  function dayPanel(state, iso, today, data) {
    const ss = data.sessions.get(iso) || [];
    const words = data.vocab.get(iso) || [];
    const doneHere = data.doneOn.get(iso) || [];
    const exs = [...(data.exercises.get(iso) || []), ...(data.due.get(iso) || []).filter((e) => e.date !== iso), ...doneHere];
    const rv = state.daily[iso];
    return html`<aside class="card day-panel" aria-label="Chi tiết ngày">
      <div class="eyebrow">${U.relativeDay(iso, today)}</div>
      <h2 class="day-panel__date">${U.dowLong(iso)}, ${U.parseISO(iso).getDate()} tháng ${U.parseISO(iso).getMonth() + 1}</h2>

      <div class="stack" style="margin-top:20px">
        ${ss.length ? ss.map((s) => {
          const c = TA.sessions.completeness(state, s);
          return html`<a class="card card--flat card--pad-sm card--lift" href="#/session/${s.id}" style="text-decoration:none;color:inherit;display:block">
            <div class="row-wrap" style="margin-bottom:6px">${V.statusChip(s.status)}${V.partChips(s.parts)}${s.contentId ? html`<span class="chip chip--info" title="Có tài liệu từ thư mục nội dung lớp">${TA.icon('book')}Tài liệu lớp</span>` : ''}</div>
            <div style="font-weight:600">${TA.sessions.label(state, s)}</div>
            <div class="xs muted" style="margin:2px 0 10px">${s.time || 'Chưa đặt giờ'} · ${c.done}/${c.total} bước của chu trình học</div>
            ${V.meter(c.done, c.total, { thin: true, label: 'Hoàn thiện buổi học' })}
          </a>`;
        }) : html`<p class="small muted">Không có buổi học trong ngày này.</p>`}
        <button type="button" class="btn" data-action="new-session" data-date="${iso}">${TA.icon('plus')}Tạo buổi học ngày này</button>
      </div>

      <hr>
      <div class="section-head" style="margin-bottom:10px"><h3 class="small" style="font-weight:600">Từ vựng (${words.length})</h3>
        <button type="button" class="btn btn--ghost btn--sm" data-action="new-word" data-date="${iso}">${TA.icon('plus')}Thêm</button></div>
      ${words.length ? html`<div class="row-wrap">${words.slice(0, 24).map((w) => html`<button type="button" class="chip chip--outline" style="border:0;cursor:pointer" data-action="edit-word" data-id="${w.id}" lang="en">${w.word}</button>`)}</div>` : html`<p class="small muted">Chưa có từ mới.</p>`}

      <hr>
      <h3 class="small" style="font-weight:600;margin-bottom:10px">Bài tập (${exs.length})</h3>
      ${exs.length ? html`<div class="list">${exs.map((e) => html`<div class="list-item" style="padding:8px 0">
        ${V.scopeChip(e.scope)}
        <div class="list-item__main"><div class="small truncate">${e.title}</div><div class="list-item__meta">${doneHere.includes(e) ? html`Đã làm ngày này · giao ${U.fmtDate(e.date, 'short')} · ${V.scoreText(e)}` : e.date !== iso ? `Hạn nộp ${iso === today ? 'hôm nay' : U.fmtDate(iso, 'short')}${iso < today ? ' (quá hạn)' : ''}${e.date ? ` · giao ${U.fmtDate(e.date, 'short')}` : ''}` : V.scoreText(e)}</div></div>
        <button type="button" class="btn btn--ghost btn--sm" data-action="edit-exercise" data-id="${e.id}">Mở</button></div>`)}</div>` : html`<p class="small muted">Không có bài tập.</p>`}

      ${rv && iso <= today ? html`<hr><p class="small subtle">${TA.icon('repeat', { size: 15 })} Đã ôn <b>${rv.rv}</b> lượt thẻ${rv.sec ? ` trong khoảng ${Math.max(1, Math.round(rv.sec / 60))} phút` : ''}.</p>` : ''}
    </aside>`;
  }

  TA.registry.page({
    id: 'calendar', path: '/calendar', title: 'Lịch & buổi học',
    nav: { section: 'hom-nay', label: 'Lịch & buổi học', icon: 'calendar', order: 15, also: ['session'], keywords: 'lich hoc buoi hoc thang ngay' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const sel = U.isISODate(ctx.query.d) ? ctx.query.d : today;
      const [y, m] = (ctx.query.m && /^\d{4}-\d{2}$/.test(ctx.query.m) ? ctx.query.m : sel.slice(0, 7)).split('-').map(Number);
      const month = m - 1;
      const weeks = U.monthMatrix(y, month);
      const cells = weeks.flat();
      // Ô nhận Tab: ngày đang chọn, nếu không có trong lưới thì hôm nay, rồi ngày 1 của tháng
      const tabDay = cells.includes(sel) ? sel : cells.includes(today) ? today : `${y}-${String(m).padStart(2, '0')}-01`;
      const data = dayData(state);
      const forecast = Object.fromEntries(TA.srs.forecast(state, 21, today).map((f) => [f.date, f.count]));
      const inMonth = TA.sessions.sorted(state).filter((s) => U.parseISO(s.date).getMonth() === month && U.parseISO(s.date).getFullYear() === y);
      const studiedIds = new Set(TA.sessions.studied(state).map((s) => s.id));
      const doneN = inMonth.filter((s) => studiedIds.has(s.id)).length;

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <div class="cal-toolbar" style="margin-top:4px">
              <h1 class="cal-month">${U.monthLabel(y, month)}</h1>
              <button type="button" class="btn btn--icon" id="cal-prev" data-nav="-1" aria-label="Tháng trước">${TA.icon('chevron-left')}</button>
              <button type="button" class="btn" id="cal-today" data-nav="0" title="Về tháng này, chọn ngày hôm nay">Tháng này</button>
              <button type="button" class="btn btn--icon" id="cal-next" data-nav="1" aria-label="Tháng sau">${TA.icon('chevron-right')}</button>
            </div>
            <p class="page-lede small">${inMonth.length ? `${inMonth.length} buổi trong tháng · đã học ${doneN}` : 'Chưa có buổi học trong tháng này.'}</p>
          </div>
          <div class="page-actions">
            <a class="btn" href="#/settings#lich-lop">${TA.icon('calendar')}Tạo lịch cả khoá</a>
            <button type="button" class="btn btn--primary" data-action="new-session" data-date="${sel}">${TA.icon('plus')}Tạo buổi học</button>
          </div>
        </header>

        <div class="grid-12">
          <div class="span-8">
            <div class="cal" role="group" aria-label="${U.monthLabel(y, month)}">
              ${U.DOW_SHORT.slice(1).concat('CN').map((d) => html`<div class="cal__dow" aria-hidden="true">${d}</div>`)}
              ${cells.map((iso) => cell(iso, month, sel, today, tabDay, data, forecast, state))}
            </div>
            <div class="cal-legend">
              <span><i style="background:var(--accent)"></i>Đã học</span>
              <span><i style="background:var(--accent-soft);box-shadow:inset 0 0 0 1px var(--accent)"></i>Sắp học</span>
              <span><i style="background:var(--warn-soft)"></i>Vắng</span>
              <span>${TA.icon('cards', { size: 13 })} từ mới</span>
              <span>${TA.icon('repeat', { size: 13 })} lượt ôn · dự kiến thẻ đến hạn</span>
            </div>
          </div>
          <div class="span-4">${dayPanel(state, sel, today, data)}</div>
        </div>`;
    },
    mount(root, ctx) {
      const today = U.todayISO();
      const sel = U.isISODate(ctx.query.d) ? ctx.query.d : today;
      const cur = ctx.query.m && /^\d{4}-\d{2}$/.test(ctx.query.m) ? ctx.query.m : sel.slice(0, 7);
      ctx.on('click', '[data-nav]', (e, b) => {
        const n = Number(b.dataset.nav);
        if (n === 0) return ctx.setQuery({ m: today.slice(0, 7), d: today });
        const [y, m] = cur.split('-').map(Number);
        // Ngày đang chọn đi theo tháng: hôm nay nếu là tháng này, nếu không thì ngày 1
        const first = U.toISO(new Date(y, m - 1 + n, 1));
        ctx.setQuery({ m: first.slice(0, 7), d: first.slice(0, 7) === today.slice(0, 7) ? today : first });
      });
      // Chọn ngày trong tháng đang xem: chỉ đổi ô được chọn và bảng chi tiết ngày, không vẽ lại cả trang (phím mũi tên
      // giữ được nhịp nhanh). Địa chỉ vẫn ghi ?d= (thay mục lịch sử, không thêm) để tải lại hay chia sẻ mở đúng ngày.
      let selDay = sel;
      let data = null;
      function selectInPlace(iso) {
        const grid = root.querySelector('.cal');
        const next = grid && grid.querySelector(`[data-day="${iso}"]`);
        const panel = root.querySelector('.day-panel');
        if (!next || !panel) return false;
        if (iso === selDay) return true;
        const prev = grid.querySelector(`[data-day="${selDay}"]`) || grid.querySelector('.is-selected');
        if (prev) {
          prev.classList.remove('is-selected');
          prev.setAttribute('aria-pressed', 'false');
          prev.setAttribute('tabindex', '-1');
        }
        next.classList.add('is-selected');
        next.setAttribute('aria-pressed', 'true');
        next.setAttribute('tabindex', '0');
        if (!data) data = dayData(ctx.state);
        panel.outerHTML = String(dayPanel(ctx.state, iso, today, data));
        const create = root.querySelector('.page-actions [data-action="new-session"]');
        if (create) create.dataset.date = iso;
        selDay = iso;
        if (typeof history !== 'undefined' && history.replaceState) {
          const qs = new URLSearchParams({ ...ctx.query, m: cur, d: iso }).toString();
          try { history.replaceState(history.state, '', `#${ctx.path}?${qs}`); } catch { /* bỏ qua */ }
        }
        return true;
      }
      ctx.on('click', '[data-day]', (e, b) => { if (!selectInPlace(b.dataset.day)) ctx.setQuery({ d: b.dataset.day }); });
      ctx.on('dblclick', '[data-day]', (e, b) => {
        const s = TA.sessions.byDate(ctx.state, b.dataset.day)[0];
        if (s) ctx.navigate(`/session/${s.id}`);
        else TA.forms.session({ date: b.dataset.day });
      });
      ctx.on('keydown', '[data-day]', (e, b) => {
        const map = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        if (!(e.key in map)) return;
        e.preventDefault();
        const next = U.addDays(b.dataset.day, map[e.key]);
        if (next.slice(0, 7) === cur && selectInPlace(next)) {
          root.querySelector(`[data-day="${next}"]`)?.focus();
          return;
        }
        // Sang tháng khác: lưới đổi nên vẽ lại trang (đồng bộ)
        ctx.setQuery({ d: next, m: next.slice(0, 7) });
        const focusNext = () => document.getElementById(`day-${next}`)?.focus();
        focusNext();
        requestAnimationFrame(focusNext);   // phòng khi router trả focus về ô cũ sau khi vẽ
      });
      ctx.on('click', '[data-action="new-session"]', (e, b) => TA.forms.session({ date: b.dataset.date }));
      ctx.on('click', '[data-action="new-word"]', (e, b) => TA.forms.vocab({ date: b.dataset.date, sessionId: TA.sessions.byDate(ctx.state, b.dataset.date)[0]?.id }));
      ctx.on('click', '[data-action="edit-word"]', (e, b) => {
        const card = ctx.state.vocab.find((v) => v.id === b.dataset.id);
        if (card) TA.forms.vocab({ card });
      });
      ctx.on('click', '[data-action="edit-exercise"]', (e, b) => {
        const ex = TA.exercises.get(ctx.state, b.dataset.id);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
