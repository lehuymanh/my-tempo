/** Trang buổi học (#/session/:id?tab=lesson): nạp các tab qua TA.registry.sessionSection, tự lưu ô [data-field]. */
(function (TA) {
  'use strict';

  const { html, raw } = TA.h;
  const U = TA.util;
  const V = TA.views;

  /** Tự lưu mọi [data-field] trong root vào buổi học sessionId. onSaved (tuỳ chọn) chạy sau mỗi lần lưu. */
  function bindAutosave(root, ctx, sessionId, onSaved) {
    const pending = new Map();
    const flush = U.debounce(() => {
      if (!pending.size) return;
      const patch = {};
      for (const [path, value] of pending) {
        const [a, b] = path.split('.');
        if (b) { patch[a] = patch[a] || {}; patch[a][b] = value; } else patch[a] = value;
      }
      pending.clear();
      TA.store.update((s) => TA.sessions.update(s, sessionId, patch), { quiet: true });
      if (onSaved) onSaved();
    }, 450);
    // Tên buổi là một dòng chữ nhưng hiện nhiều dòng khi dài (màn hẹp): Enter không xuống dòng, chữ dán có xuống dòng thì nối lại
    ctx.on('keydown', 'textarea[data-field="title"]', (e) => { if (e.key === 'Enter' && !e.isComposing) e.preventDefault(); });
    ctx.on('input', '[data-field]', (e, el) => {
      if (el.tagName === 'TEXTAREA' && el.dataset.field === 'title' && /[\r\n]/.test(el.value)) el.value = el.value.replace(/\s*[\r\n]+\s*/g, ' ');
      pending.set(el.dataset.field, el.value);
      flush();
    });
    ctx.cleanup(() => flush.flush());
    ctx.cleanup(TA.bus.on('store:flush', () => flush.flush()));   // F5 / đóng tab: ghi ngay phần đang gõ
    return flush;
  }

  function header(state, s, today) {
    const n = TA.sessions.number(state, s.id);
    const { prev, next } = TA.sessions.neighbors(state, s.id);
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/calendar?d=${s.date}">Lịch &amp; buổi học</a>${TA.icon('chevron-right')}<span>${n ? `Buổi ${n}` : 'Buổi học'}</span>
        <span class="spacer"></span>
        <a class="btn btn--ghost btn--sm" ${prev ? html`href="#/session/${prev.id}"` : raw('aria-disabled="true"')} title="${prev ? TA.sessions.label(state, prev) : ''}">${TA.icon('chevron-left')}Buổi trước</a>
        <a class="btn btn--ghost btn--sm" ${next ? html`href="#/session/${next.id}"` : raw('aria-disabled="true"')} title="${next ? TA.sessions.label(state, next) : ''}">Buổi sau${TA.icon('chevron-right')}</a>
      </nav>
      <header style="margin:14px 0 26px">
        <h1 class="sr-only">${TA.sessions.label(state, s)} · ${U.fmtDate(s.date)}</h1>
        <div class="row-wrap" style="gap:10px">
          <span class="eyebrow" data-rel-day>${U.relativeDay(s.date, today)} ·</span>
          <label class="sr-only" for="s-date">Ngày học</label>
          <input id="s-date" class="input input--sm" type="date" value="${s.date}" data-meta="date" style="width:auto">
          <label class="sr-only" for="s-time">Giờ học</label>
          <input id="s-time" class="input input--sm" type="time" value="${s.time || ''}" data-meta="time" style="width:auto">
          ${s.contentId ? html`<span class="chip chip--info" title="Buổi này có tài liệu từ thư mục content/sessions/${s.contentId}">${TA.icon('book')}Tài liệu lớp</span>` : ''}
        </div>
        <label class="sr-only" for="s-title">Chủ đề buổi học</label>
        <textarea id="s-title" class="title-input" rows="1" data-autosize data-field="title" placeholder="${n ? `Buổi ${n} — ` : ''}Đặt chủ đề buổi học…" autocomplete="off">${s.title}</textarea>
        <div class="session-meta">
          <div class="segmented" role="group" aria-label="Trạng thái buổi học">
            ${TA.toeic.SESSION_STATUS.map((st) => html`<button type="button" data-status="${st.id}" aria-pressed="${s.status === st.id}">${st.label}</button>`)}
          </div>
          <div class="toggle-set" role="group" aria-label="Part trọng tâm">
            ${TA.toeic.PARTS.map((p) => html`<button type="button" class="toggle" data-part="${p.id}" aria-pressed="${(s.parts || []).includes(p.id)}" title="Part ${p.id} · ${p.name}">P${p.id}</button>`)}
          </div>
        </div>
        ${flagsBox(s)}
      </header>`;
  }

  /** "Cần kiểm tra: N mục": chỗ trợ lý chưa chắc khi soạn bài từ tài liệu (session.flags, nội dung lớp sở hữu). */
  function flagsBox(s) {
    const flags = (s.flags || []).filter((f) => f && (f.where || f.why));
    if (!flags.length) return '';
    return html`<details class="flags">
      <summary>${TA.icon('flag')}Cần kiểm tra: ${flags.length} mục</summary>
      <ul>${flags.map((f) => html`<li>${f.where ? html`<b>${f.where}</b>` : ''}${f.where && f.why ? ': ' : ''}${f.why || ''}</li>`)}</ul>
      <p class="xs muted">Trợ lý ghi lại những chỗ đọc chưa chắc khi soạn bài (ảnh mờ, chữ khó đọc, đáp án chưa rõ). Hãy đối chiếu với tài liệu gốc; sai thì nhờ trợ lý sửa.</p>
    </details>`;
  }

  function aside(state, s, tab) {
    const c = TA.sessions.completeness(state, s);
    const recall = TA.sessions.recallDue(state).find((r) => r.session.id === s.id);
    const recalls = s.recalls || [];
    return html`<aside class="stack" style="position:sticky;top:calc(var(--header-h) + 20px)">
      <section class="card">
        <div class="card__head"><h2 class="card__title">Chu trình buổi học</h2><span class="card__hint">${c.done}/${c.total}</span></div>
        <ol class="cycle">${c.steps.map((st) => html`<li class="${st.done ? 'is-done' : ''}">
          <a href="#/session/${s.id}?tab=${st.tab}"${st.tab === tab ? raw(' aria-current="true"') : ''}><span class="cycle__mark">${st.done ? TA.icon('check', { stroke: 2.4 }) : ''}</span>${st.label}</a></li>`)}</ol>
        <p class="xs muted" style="margin-top:10px">Lập mục tiêu → học → ghi chép → luyện → tự đánh giá (Zimmerman, 2002).</p>
      </section>
      <section class="card card--tint">
        <div class="card__head" style="margin-bottom:8px"><h2 class="card__title">Tự kiểm tra ghi chú</h2><span class="card__hint">${recalls.length}/${TA.sessions.RECALL_STEPS.length} lần</span></div>
        <p class="small subtle">${recall ? html`<b>Đến lượt tự kiểm tra lần ${recall.step}.</b> Nhớ lại nội dung từ câu hỏi gợi ý trước khi xem ghi chú.`
          : recalls.length >= TA.sessions.RECALL_STEPS.length ? 'Đã hoàn tất các lần tự kiểm tra theo lịch giãn dần.'
          : s.status !== 'done' ? 'Lịch tự kiểm tra (1 → 3 → 7 → 21 ngày) bắt đầu khi buổi học được đánh dấu “Đã học”.'
          : 'Lần tiếp theo sẽ hiện trên trang chủ khi đến hạn.'}</p>
        ${recall ? html`<a class="btn btn--primary btn--sm" style="margin-top:12px" href="#/session/${s.id}?tab=notes&quiz=1">${TA.icon('brain')}Bắt đầu tự kiểm tra</a>` : ''}
      </section>
      <button type="button" class="btn btn--ghost btn--sm" data-action="delete-session" style="align-self:flex-start;color:var(--danger)">${TA.icon('trash')}Xoá buổi học</button>
    </aside>`;
  }

  TA.registry.page({
    id: 'session', path: '/session/:id',
    title: (ctx) => {
      const s = TA.sessions.get(ctx.state, ctx.params.id);
      return s ? TA.sessions.label(ctx.state, s) : 'Buổi học';
    },
    render(ctx) {
      const state = ctx.state;
      const s = TA.sessions.get(state, ctx.params.id);
      if (!s) {
        return V.empty({ icon: 'calendar', title: 'Không tìm thấy buổi học', text: 'Buổi học này có thể đã bị xoá.', actions: html`<a class="btn btn--primary" href="#/calendar">Về Lịch &amp; buổi học</a>` });
      }
      const today = U.todayISO();
      const sections = TA.registry.sessionSections();
      const tab = sections.some((x) => x.id === ctx.query.tab) ? ctx.query.tab : sections[0].id;
      const cur = sections.find((x) => x.id === tab);

      return html`
        ${header(state, s, today)}
        <div class="grid-12">
          <div class="span-8">
            <nav class="tabs" aria-label="Nội dung buổi học">
              ${sections.map((sec) => {
                const n = sec.count ? sec.count(state, s) : null;
                return html`<a class="tab" href="#/session/${s.id}?tab=${sec.id}"${sec.id === tab ? raw(' aria-current="page"') : ''}>${TA.icon(sec.icon)}${sec.label}${n ? html`<span class="tab__count">${n}</span>` : ''}</a>`;
              })}
            </nav>
            <div data-section="${cur.id}"><h2 class="sr-only">${cur.label}</h2>${cur.render({ state, session: s, query: ctx.query, today })}</div>
          </div>
          <div class="span-4" data-aside>${aside(state, s, tab)}</div>
        </div>`;
    },
    mount(root, ctx) {
      const s = TA.sessions.get(ctx.state, ctx.params.id);
      if (!s) return;
      const id = s.id;
      const sections = TA.registry.sessionSections();
      const tab = sections.some((x) => x.id === ctx.query.tab) ? ctx.query.tab : sections[0].id;
      const cur = sections.find((x) => x.id === tab);

      // Tự lưu không vẽ lại trang, nên chỉ vẽ lại khung “Chu trình buổi học” để dấu tích cập nhật ngay
      const refreshAside = () => {
        const box = root.querySelector('[data-aside]');
        const st = TA.store.get();
        const ses = TA.sessions.get(st, id);
        if (box && box.isConnected && ses) box.innerHTML = String(aside(st, ses, tab));
      };
      bindAutosave(root, ctx, id, refreshAside);
      TA.ui.autosize(root);

      // Chrome phát “change” sau từng ô ngày/giờ đang gõ: lưu lặng lẽ để ô nhập không bị thay giữa chừng.
      // Chỉ sửa tại chỗ nhãn “Ngày mai…”; phần còn lại (Buổi n, trước/sau) cập nhật ở lần vẽ lại kế tiếp.
      // Không vẽ lại khi focusout: vẽ lại lúc nhấn chuột sẽ nuốt mất cú bấm vào nút kế tiếp.
      ctx.on('change', '[data-meta]', (e, el) => {
        if (!el.value && el.dataset.meta === 'date') return;
        TA.store.update((st) => TA.sessions.update(st, id, { [el.dataset.meta]: el.value }), { quiet: true });
        if (el.dataset.meta === 'date' && U.isISODate(el.value)) {
          const eyebrow = root.querySelector('[data-rel-day]');
          if (eyebrow) eyebrow.textContent = `${U.relativeDay(el.value, U.todayISO())} ·`;
          refreshAside();
        }
      });
      ctx.on('click', '[data-status]', (e, b) => {
        TA.store.update((st) => TA.sessions.update(st, id, { status: b.dataset.status }));
      });
      ctx.on('click', '[data-part]', (e, b) => {
        const p = Number(b.dataset.part);
        TA.store.update((st) => {
          const parts = TA.sessions.get(st, id).parts || [];
          TA.sessions.update(st, id, { parts: parts.includes(p) ? parts.filter((x) => x !== p) : [...parts, p].sort() });
        });
      });
      ctx.on('click', '[data-action="delete-session"]', async () => {
        const ok = await TA.ui.confirm({
          title: `Xoá buổi “${TA.sessions.label(ctx.state, s)}”?`,
          message: (() => {
            const words = TA.notes.wordCount(Object.values(s.notes || {}).filter((x) => typeof x === 'string').join(' '));
            const files = (s.attachments || []).length, links = ((s.lesson && s.lesson.resources) || []).length;
            const parts = [words ? `ghi chú ${words} từ` : '', files ? `${files} tệp đính kèm` : '', links ? `${links} liên kết` : '', 'phần tự đánh giá'].filter(Boolean).join(', ');
            return `${parts[0].toUpperCase()}${parts.slice(1)} của buổi sẽ bị xoá, không lấy lại được. Từ vựng và bài tập của buổi được giữ lại trong sổ.`;
          })(),
          confirmLabel: 'Xoá buổi học', danger: true,
        });
        if (!ok) return;
        const date = s.date;
        let fileIds = [];
        TA.store.update((st) => {
          const ses = TA.sessions.get(st, id);
          fileIds = (ses?.attachments || []).map((f) => f.id);
          if (ses?.contentId) TA.content.ignore(st, `s:${ses.contentId}`);
          TA.sessions.remove(st, id);
        }, { quiet: true });
        // Tệp đính kèm chỉ được buổi này trỏ tới: xoá khỏi IndexedDB để không nằm lại và không vào bản sao lưu
        fileIds.forEach((fid) => TA.storage.files.remove(fid).catch(() => {}));
        ctx.navigate(`/calendar?d=${date}`);
        TA.ui.toast('Đã xoá buổi học');
      });

      const panel = root.querySelector('[data-section]');
      if (cur.mount) cur.mount(panel, ctx, s);
    },
  });

  TA.sessionPage = { bindAutosave };
})(window.TA);
