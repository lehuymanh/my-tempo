/**
 * Sổ lỗi sai — học từ lỗi có phản hồi sửa sai (Metcalfe, 2017).
 * Lọc theo loại lỗi, Part, “rất chắc mà vẫn sai”; chuyển lỗi thành thẻ ôn.
 * URL: #/mistakes?view=open|all|fixed&type=grammar&scope=5&confident=1&n=60
 * Vẽ PAGE lỗi mỗi lần ("Xem thêm" tăng n): sổ lỗi lớn dần theo số buổi, vẽ hết một lúc thì chậm (ADR-003).
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const T = TA.toeic;
  const PAGE = 30;

  TA.registry.page({
    id: 'mistakes', path: '/mistakes', title: 'Sổ lỗi sai',
    nav: { label: 'Lỗi sai', icon: 'flag', order: 60, secondary: true },
    render(ctx) {
      const state = ctx.state;
      const { view = 'open', type = '', scope = '', confident = '', n = '' } = ctx.query;
      const shown = Math.max(PAGE, Number(n) || PAGE);
      const all = TA.exercises.allMistakes(state);
      // Lỗi đã huỷ vì đáp án đổi (voided) không tính vào số lỗi, chỉ hiện ở “Tất cả”
      let list = view === 'all' ? TA.exercises.allMistakes(state, { voided: true }) : all;
      if (view === 'open') list = list.filter((m) => !m.fixed);
      if (view === 'fixed') list = list.filter((m) => m.fixed);
      if (type) list = list.filter((m) => m.errorType === type);
      // m.scope = Part của câu hỏi; lọc theo phạm vi của bài (L, R, mix…) vẫn được
      if (scope) list = list.filter((m) => m.scope === scope || String(m.exercise.scope) === scope);
      if (confident) list = list.filter((m) => m.confident);
      // Lỗi “rất chắc mà sai” chưa sửa lên đầu, sau đó mới nhất trước
      const rank = (m) => (m.confident && !m.fixed ? 0 : 1);
      list = [...list].sort((a, b) => rank(a) - rank(b) || b.exercise.date.localeCompare(a.exercise.date));

      const open = all.filter((m) => !m.fixed);
      const byType = T.ERROR_TYPES.map((t) => ({ t, n: open.filter((m) => m.errorType === t.id).length }));
      const maxN = Math.max(1, ...byType.map((x) => x.n));
      const confOpen = open.filter((m) => m.confident).length;
      const cardIds = new Set(state.vocab.map((v) => v.id));
      const staleOf = new Map(); // staleCount theo bài, tính một lần
      const stale = (ex) => { if (!staleOf.has(ex.id)) staleOf.set(ex.id, TA.exercises.staleCount(ex) > 0); return staleOf.get(ex.id); };
      const page = list.slice(0, shown);

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Sổ lỗi sai</h1>
            <p class="page-lede">Làm lại từng lỗi cho đến khi đúng, hoặc chuyển thành thẻ ôn.</p>
          </div>
        </header>

        <nav class="subnav" aria-label="Phân mục luyện tập">
          <a class="subnav__link" href="#/practice">${TA.icon('clipboard')}Bài tập</a>
          <a class="subnav__link" href="#/mistakes" aria-current="page">${TA.icon('flag')}Sổ lỗi sai${open.length ? html`<span class="subnav__badge">${open.length}</span>` : ''}</a>
        </nav>

        <div class="grid-12" style="margin-bottom:26px">
          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Lỗi chưa sửa theo loại</h2><span class="card__hint">${open.length} lỗi</span></div>
            ${open.length ? html`<div class="bars">${byType.map(({ t, n }) => html`
              <button type="button" class="bar-row" data-type="${t.id}" title="${t.hint}" aria-pressed="${type === t.id}">
                <span class="bar-row__label">${t.label}</span>
                <span class="bar-row__track"><span class="bar-row__fill" style="width:${(n / maxN) * 100}%;background:var(--accent)"></span></span>
                <span class="bar-row__value">${n}</span>
              </button>`)}</div>` : html`<p class="small muted">Không còn lỗi nào chưa sửa.</p>`}
          </section>
          <section class="span-5 card stack">
            <div class="stat-row">
              <div class="stat"><span class="stat__label">Tổng số lỗi đã ghi</span><span class="stat__value">${all.length}</span></div>
              <div class="stat"><span class="stat__label">Đã sửa</span><span class="stat__value">${all.length - open.length}</span></div>
            </div>
            ${confOpen ? html`<a class="callout callout--warn" href="#/mistakes?confident=1" style="text-decoration:none">${TA.icon('flag')}<div><strong>${confOpen} lỗi “rất chắc mà vẫn sai”.</strong> Sửa những lỗi này đem lại hiệu quả cao nhất: bạn sẽ nhớ đáp án đúng rất lâu.</div></a>` : ''}
          </section>
        </div>

        <div class="toolbar">
          <div class="segmented" role="group" aria-label="Hiển thị">
            ${[['open', 'Chưa sửa'], ['all', 'Tất cả'], ['fixed', 'Đã sửa']].map(([id, lb]) => html`<button type="button" data-view="${id}" aria-pressed="${view === id}">${lb}</button>`)}
          </div>
          <label class="sr-only" for="m-type">Loại lỗi</label>
          <select id="m-type" class="input input--sm" style="width:auto" data-filter="type"><option value="">Mọi loại lỗi</option>${T.ERROR_TYPES.map((t) => html`<option value="${t.id}"${attr('selected', type === t.id)}>${t.label}</option>`)}</select>
          <label class="sr-only" for="m-scope">Part</label>
          <select id="m-scope" class="input input--sm" style="width:auto" data-filter="scope"><option value="">Mọi Part</option>${T.SCOPES.map((s) => html`<option value="${s.id}"${attr('selected', scope === s.id)}>${s.label}</option>`)}</select>
          <label class="check"><input type="checkbox" data-confident${attr('checked', !!confident)}> Chỉ lỗi rất chắc mà sai</label>
        </div>

        ${!all.length ? V.empty({ icon: 'flag', title: 'Chưa có lỗi nào được ghi', text: 'Khi ghi kết quả bài tập, thêm từng câu sai kèm đáp án đúng và lý do. Bài làm trong ứng dụng tự thêm câu sai vào đây.', actions: html`<a class="btn btn--primary" href="#/practice">Đến bài tập</a>` })
          : !list.length ? V.empty({ icon: 'check', title: 'Không có lỗi phù hợp bộ lọc' })
          : html`<div class="stack">${page.map((m) => {
            const et = T.errorType(m.errorType);
            // Đáp án của bài đã đổi mà chưa chấm lại: lỗi này có thể không còn là lỗi
            const isStale = !m.fixed && !!m.qid && stale(m.exercise);
            // "Mở bài": đề thi thử vào phòng thi (xem lại, thi lại), bài khác làm từng câu (TA.exam.routeFor)
            const open = TA.exam.routeFor(m.exercise);
            return html`<article class="mistake${m.fixed ? ' is-fixed' : ''}">
              <div class="mistake__head">
                ${V.scopeChip(m.scope)}
                <span class="chip">${et?.label || 'Khác'}</span>
                ${m.voided ? html`<span class="chip" title="Theo đáp án hiện tại, lựa chọn của bạn không bị tính là sai">${TA.icon('info')}Đáp án đã đổi</span>`
                  : html`${m.confident ? html`<span class="chip chip--warn" title="Lúc làm bạn rất chắc chắn">${TA.icon('flag')}Rất chắc mà sai</span>` : ''}
                ${m.fixed ? html`<span class="chip chip--accent">${TA.icon('check')}Đã sửa</span>` : ''}`}
                <span class="spacer"></span>
                <span>${m.exercise.title} · ${U.fmtDate(m.exercise.date, 'short')}</span>
              </div>
              ${m.q ? html`<div class="mistake__q" lang="en">${m.q}</div>` : ''}
              <dl class="mistake__ans">
                ${m.chosen ? html`<dt>Bạn chọn</dt><dd class="${m.chosen === m.answer ? 'right' : 'wrong'}" lang="en">${m.chosen}</dd>` : ''}
                <dt>Đáp án đúng</dt><dd class="right" lang="en">${m.answer || '—'}</dd>
              </dl>
              ${isStale ? html`<div class="mistake__why muted">Đáp án của bài đã đổi. Mở bài và bấm “Chấm lại theo đáp án mới” để cập nhật lỗi này.</div>` : ''}
              ${m.explain ? html`<div class="mistake__why"><b>Giải thích của đề:</b> ${m.explain}</div>` : ''}
              ${m.why ? html`<div class="mistake__why"><b>${m.explain ? 'Lý do của bạn:' : 'Vì sao:'}</b> ${m.why}</div>`
                : m.voided ? '' : html`<div class="mistake__why muted">Chưa có lý do của bạn. Tự viết vì sao sai bằng lời của mình giúp nhớ lâu hơn. <button type="button" class="link-btn" data-edit="${m.exercise.id}">Viết lý do</button></div>`}
              <div class="mistake__actions">
                ${m.voided ? '' : html`<button type="button" class="btn btn--sm" data-fix="${m.exercise.id}|${m.id}">${TA.icon(m.fixed ? 'undo' : 'check')}${m.fixed ? 'Đánh dấu chưa sửa' : 'Đã làm lại đúng'}</button>`}
                ${m.cardId && cardIds.has(m.cardId)
                  ? html`<span class="chip chip--accent">${TA.icon('cards')}Đã có thẻ ôn</span>`
                  : m.voided ? '' : html`<button type="button" class="btn btn--sm" data-card="${m.exercise.id}|${m.id}">${TA.icon('cards')}Tạo thẻ ôn</button>`}
                ${open ? html`<a class="btn btn--sm btn--ghost" href="#${open}">${TA.icon('play')}Mở bài</a>` : ''}
                <button type="button" class="btn btn--sm btn--ghost" data-edit="${m.exercise.id}">${TA.icon('pen')}Sửa</button>
              </div>
            </article>`;
          })}</div>
          ${list.length > page.length ? html`<div class="row-wrap" style="justify-content:center;margin-top:18px">
            <button type="button" class="btn" data-more>Xem thêm ${Math.min(PAGE, list.length - page.length)} lỗi</button>
            <span class="small muted">Đang hiện ${page.length}/${list.length}</span></div>` : ''}`}`;
    },
    mount(root, ctx) {
      ctx.on('click', '[data-view]', (e, b) => ctx.setQuery({ view: b.dataset.view, n: '' }));
      ctx.on('click', '[data-more]', () => ctx.setQuery({ n: String(Math.max(PAGE, Number(ctx.query.n) || PAGE) + PAGE) }));
      ctx.on('click', '[data-type]', (e, b) => ctx.setQuery({ type: ctx.query.type === b.dataset.type ? '' : b.dataset.type, view: 'open', n: '' }));
      ctx.on('change', '[data-filter]', (e, el) => ctx.setQuery({ [el.dataset.filter]: el.value, n: '' }));
      ctx.on('change', '[data-confident]', (e, el) => ctx.setQuery({ confident: el.checked ? '1' : '', n: '' }));
      ctx.on('click', '[data-fix]', (e, b) => {
        const [exId, mId] = b.dataset.fix.split('|');
        TA.store.update((s) => {
          const m = TA.exercises.get(s, exId)?.mistakes.find((x) => x.id === mId);
          if (m) m.fixed = !m.fixed;
        });
      });
      ctx.on('click', '[data-card]', (e, b) => {
        const [exId, mId] = b.dataset.card.split('|');
        let card;
        TA.store.update((s) => { card = TA.exercises.mistakeToCard(s, exId, mId); });
        TA.ui.toast(card ? 'Đã tạo thẻ ôn từ lỗi này' : 'Lỗi này đã có thẻ ôn', { type: card ? 'ok' : 'info' });
      });
      ctx.on('click', '[data-edit]', (e, b) => {
        const ex = TA.exercises.get(ctx.state, b.dataset.edit);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
