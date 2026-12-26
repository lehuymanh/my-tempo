/**
 * Trang #/sw/practice: danh sách đề đã chọn ở thư viện để luyện lần lượt (xem js/domain/sw-queue.js).
 * Hiện thứ tự, đề đang làm, đề đã nộp; đổi thứ tự và bỏ đề được. Phòng luyện Speaking / Writing đọc cùng danh sách
 * (qua TA.swQueue) để hiện "Đề 2 trên 5" và nút "Sang đề tiếp theo" sau khi nộp.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const Q = TA.swQueue;

  const KIND_LABEL = { pack: 'Speaking', video: 'Speaking', writing: 'Writing' };
  const STATUS = {
    wait: { chip: 'chip--outline', label: 'Chờ làm' },
    doing: { chip: 'chip--info', label: 'Đang làm' },
    done: { chip: 'chip--accent', label: 'Đã nộp' },
    skipped: { chip: 'chip--warn', label: 'Bỏ qua' },
  };

  function renderOffline() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span>Luyện nối tiếp</span>
      </nav>
      <section class="card card--roomy stack sw-status sw-status--offline">
        <h1 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để luyện nối tiếp</h1>
        <p class="small muted">Luyện nối tiếp cần máy chủ cục bộ của Nhịp để tải đề và lưu từng bài làm.</p>
        <div class="row-wrap sw-status__actions">
          <a class="btn btn--sm" href="#/sw">${TA.icon('chevron-left')}Về Nói &amp; Viết</a>
        </div>
      </section>`;
  }

  function renderShell() {
    return html`
      <nav class="crumbs" aria-label="Đường dẫn">
        <a href="#/sw">Nói &amp; Viết</a>${TA.icon('chevron-right')}<span aria-current="page">Luyện nối tiếp</span>
      </nav>
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Luyện nối tiếp</h1>
          <p class="page-lede">Làm lần lượt từng đề, không phải quay lại thư viện sau mỗi đề. Mỗi đề vẫn lưu thành một bài làm riêng.</p>
        </div>
      </header>
      <div class="stack sw-queue" data-sw-queue-body>
        <p class="small muted">Đang kiểm tra các đề…</p>
      </div>`;
  }

  function renderEmpty() {
    return html`
      <div class="card empty" data-sw-queue-empty>
        <div class="empty__title">Chưa chọn đề nào</div>
        <p class="empty__text">Ở thư viện đề, bấm “Luyện nối tiếp”, đánh dấu từ 2 đến 10 đề rồi bấm “Bắt đầu”.</p>
        <div class="row-wrap"><a class="btn btn--primary btn--sm" href="#/sw">${TA.icon('chevron-left')}Về thư viện đề</a></div>
      </div>`;
  }

  function renderSummary(q) {
    const s = Q.summary(q);
    const next = Q.nextPending(q);
    const pct = s.total ? Math.round(((s.done + s.skipped) / s.total) * 100) : 0;
    let line;
    if (!next) line = s.done ? `Đã xong cả danh sách: nộp ${s.done} trên ${s.total} đề.` : 'Không còn đề nào làm được trong danh sách.';
    else line = `Đã nộp ${s.done} trên ${s.total} đề.`;
    const label = s.done || s.skipped ? 'Làm tiếp' : 'Bắt đầu';
    return html`
      <section class="card stack" aria-labelledby="sw-queue-sum">
        <h2 class="card__title" id="sw-queue-sum" data-sw-queue-line>${line}</h2>
        <div class="sw-progress-row">
          <progress class="sw-progress" max="${Math.max(1, s.total)}" value="${s.done + s.skipped}" aria-label="Tiến độ cả danh sách"></progress>
          <span class="xs muted nowrap">${pct}%</span>
        </div>
        <div class="row-wrap">
          ${next ? html`<a class="btn btn--primary sw-queue-go" href="#${Q.practicePath(next)}" data-sw-queue-go>${TA.icon('play')}${label}: ${next.title}</a>` : ''}
          <a class="btn btn--sm" href="#/sw" title="Chọn một danh sách mới ở thư viện đề">${TA.icon('layers')}Chọn đề khác</a>
          <button type="button" class="btn btn--ghost btn--sm" data-sw-queue-clear>${TA.icon('trash')}Xoá danh sách</button>
        </div>
      </section>`;
  }

  function renderRow(q, it, i) {
    const st = Q.statusOf(q, it.id);
    const meta = STATUS[st] || STATUS.wait;
    const result = q.results[it.id] || {};
    const done = st === 'done';
    return html`
      <li class="card card--pad-sm sw-queue-item sw-queue-item--${st}" data-sw-queue-item="${it.id}" data-status="${st}">
        <span class="sw-queue-item__num" aria-hidden="true">${i + 1}</span>
        <div class="sw-queue-item__info">
          <h3 class="sw-queue-item__title">${it.title}</h3>
          <div class="row-wrap">
            <span class="chip ${meta.chip}">${meta.label}</span>
            <span class="chip chip--outline">${KIND_LABEL[it.kind] || it.kind}</span>
          </div>
          ${st === 'skipped' && result.why ? html`<p class="xs sw-warn-text">${result.why}</p>` : ''}
        </div>
        <div class="row-wrap sw-queue-item__actions">
          ${done && result.sessionId ? html`<a class="btn btn--sm" href="#${Q.reviewPath(it, result.sessionId)}">Xem bài đã làm</a>` : ''}
          ${done ? '' : html`
            <button type="button" class="btn btn--ghost btn--sm btn--icon sw-queue-up" data-sw-queue-up="${it.id}" aria-label="Đưa lên trước: ${it.title}" title="Đưa lên trước"${attr('disabled', !Q.canMove(q, it.id, -1))}>${TA.icon('chevron-down')}</button>
            <button type="button" class="btn btn--ghost btn--sm btn--icon" data-sw-queue-down="${it.id}" aria-label="Đưa xuống sau: ${it.title}" title="Đưa xuống sau"${attr('disabled', !Q.canMove(q, it.id, 1))}>${TA.icon('chevron-down')}</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-queue-remove="${it.id}" aria-label="Bỏ đề ${it.title} khỏi danh sách">${TA.icon('x')}Bỏ đề</button>`}
        </div>
      </li>`;
  }

  function renderQueue(q, notes) {
    return html`
      ${notes.length ? html`
        <div class="card card--pad-sm sw-queue-notes" role="status" aria-live="polite" data-sw-queue-notes>
          <ul class="small">${notes.map((n) => html`<li>${n}</li>`)}</ul>
        </div>` : ''}
      ${renderSummary(q)}
      <ol class="sw-queue-list" aria-label="Các đề theo thứ tự làm">
        ${q.items.map((it, i) => renderRow(q, it, i))}
      </ol>`;
  }


  // ---------- Dùng trong phòng luyện Speaking / Writing ----------

  /**
   * Phòng luyện gọi khi mở: lượt này thuộc danh sách nối tiếp thì (đường vào có ?queue=1 và đề còn chờ trong danh sách)
   * đánh dấu "đang làm", hiện nhãn "Đề 2 trên 5" và đưa nút Thoát về danh sách. Không thì trả null: phòng chạy y như làm lẻ.
   */
  function join(examId, query, root) {
    if (!query || query.queue !== '1' || !root) return null;
    let q = Q.load();
    if (!q || !Q.positionOf(q, examId)) return null;
    const st = Q.statusOf(q, examId);
    if (st === 'done') {
      // Tải lại hoặc bấm Tiến vào đề đã nộp: đưa về danh sách, ở đó có đề kế tiếp.
      TA.router.navigate('/sw/practice', { replace: true });
      return null;
    }
    if (st !== 'wait' && st !== 'doing') return null;
    q = Q.setActive(q, examId);
    Q.save(q);
    const label = Q.label(q, examId);
    const pos = root.querySelector('[data-sw-queue-pos]');
    if (pos) { pos.textContent = label; pos.hidden = false; }
    const exit = root.querySelector('[data-sw-sp-exit], [data-sw-wr-exit]');
    if (exit) {
      exit.setAttribute('href', '#/sw/practice');
      exit.setAttribute('title', 'Về danh sách luyện nối tiếp');
    }
    return { label };
  }

  /** Đề lỗi tải giữa chừng: thẻ lỗi thêm lối "Bỏ qua đề này" và về danh sách (chỉ khi đang trong danh sách). */
  function errorActions() {
    return html`
      <button type="button" class="btn btn--sm" data-sw-queue-skip>${TA.icon('arrow-right')}Bỏ qua đề này</button>
      <a class="btn btn--ghost btn--sm" href="#/sw/practice">Về danh sách nối tiếp</a>`;
  }

  /** Ghi đề này là bỏ qua (kèm lý do) rồi sang đề kế; hết đề thì về danh sách. */
  function skip(examId, why) {
    let q = Q.load();
    if (!q || !Q.positionOf(q, examId)) { TA.router.navigate('/sw/practice', { replace: true }); return; }
    q = Q.markSkipped(q, examId, why || 'Không tải được đề', true);
    Q.save(q);
    const next = Q.nextPending(q);
    TA.router.navigate(next ? Q.practicePath(next) : '/sw/practice', { replace: true });
  }

  function renderAfterSubmit(q, examId, reviewHref, notes) {
    const next = Q.nextPending(q);
    const s = Q.summary(q);
    const label = Q.label(q, examId);
    const title = next ? `Đã nộp bài. ${label} xong.` : 'Đã xong cả danh sách';
    return html`
      <section class="card card--roomy stack sw-queue-next" data-sw-queue-after aria-labelledby="sw-queue-after-t">
        <h2 class="card__title" id="sw-queue-after-t" tabindex="-1" data-sw-queue-after-title>${title}</h2>
        ${next
          ? html`<p class="small">Đề tiếp theo: <strong>${next.title}</strong> (${KIND_LABEL[next.kind] || next.kind}). Đề đó mở ở màn chuẩn bị; micro và đồng hồ chỉ chạy khi bạn bấm bắt đầu.</p>`
          : html`<p class="small">Bạn đã nộp ${s.done} trên ${s.total} đề${s.skipped ? `, bỏ qua ${s.skipped} đề` : ''}.</p>`}
        ${notes && notes.length ? html`
          <div class="sw-queue-notes card card--pad-sm" role="status" aria-live="polite">
            <ul class="small">${notes.map((n) => html`<li>${n}</li>`)}</ul>
          </div>` : ''}
        <div class="row-wrap">
          ${next ? html`<button type="button" class="btn btn--primary" data-sw-queue-next>${TA.icon('arrow-right')}Sang đề tiếp theo</button>` : ''}
          <a class="btn btn--sm" href="#${reviewHref}" data-sw-queue-review>Xem bài vừa làm</a>
          ${next
            ? html`<button type="button" class="btn btn--ghost btn--sm" data-sw-queue-stop>Dừng ở đây</button>`
            : html`<a class="btn btn--sm" href="#/sw/practice">Xem danh sách</a><a class="btn btn--ghost btn--sm" href="#/sw">Về Nói &amp; Viết</a>`}
        </div>
        ${next ? html`<p class="xs muted">Dừng ở đây thì danh sách vẫn giữ, bạn làm tiếp được từ trang Luyện nối tiếp.</p>` : ''}
      </section>`;
  }

  /**
   * Vừa nộp xong một đề trong danh sách: ghi "đã nộp" và thay màn hình bằng thẻ "Sang đề tiếp theo" / "Dừng ở đây".
   * Không tự chuyển đề (micro và đồng hồ chạy ngay khi vào phòng); người học bấm mới sang.
   * Trước khi sang, đối chiếu thư viện: đề đã xoá hoặc chưa sẵn sàng thì bỏ qua và báo ngay trên thẻ.
   */
  function finish({ examId, sessionId, stageEl, reviewHref }) {
    let q = Q.load();
    if (!q || !Q.positionOf(q, examId) || !stageEl) return false;
    q = Q.markDone(q, examId, sessionId);
    Q.save(q);
    let notes = [];
    const paint = (focus) => {
      stageEl.hidden = false;
      stageEl.innerHTML = String(renderAfterSubmit(q, examId, reviewHref, notes));
      if (focus) {
        const h = stageEl.querySelector('[data-sw-queue-after-title]');
        if (h) h.focus();
      }
    };
    paint(true);

    let busy = false;
    stageEl.addEventListener('click', async (e) => {
      const hit = e.target && e.target.closest ? e.target.closest('[data-sw-queue-next], [data-sw-queue-stop]') : null;
      if (!hit || !stageEl.contains(hit)) return;
      if (hit.hasAttribute('data-sw-queue-stop')) {
        TA.router.navigate('/sw/practice');
        return;
      }
      if (busy) return;
      busy = true;
      hit.disabled = true;
      try {
        const list = await TA.sw.api.get('/exams');
        if (Array.isArray(list)) {
          const r = Q.reconcile(q, list);
          q = r.queue;
          notes = r.notes;
          Q.save(q);
        }
      } catch { /* không kiểm được thư viện: cứ sang, phòng luyện tự báo nếu đề lỗi */ }
      busy = false;
      if (!stageEl.isConnected) return;
      const next = Q.nextPending(q);
      if (next && !notes.length) {
        TA.router.navigate(Q.practicePath(next), { replace: true });
        return;
      }
      paint(true); // có đề bị bỏ qua (hoặc hết đề): cho người học đọc lời báo rồi tự bấm tiếp
    });
    return true;
  }

  TA.swQueueUi = { join, finish, errorActions, skip };

  TA.registry.page({
    id: 'sw-practice-queue',
    path: '/sw/practice',
    title: 'Luyện nối tiếp',
    render() {
      if (!TA.sw || !TA.sw.enabled) return renderOffline();
      return renderShell();
    },
    mount(root, ctx) {
      if (!TA.sw || !TA.sw.enabled) return;
      const body = root.querySelector('[data-sw-queue-body]');
      if (!body) return;

      let alive = true;
      let q = Q.load();
      let notes = [];
      ctx.cleanup(() => { alive = false; });

      const paint = (focusSel) => {
        if (!alive) return;
        if (!q || !q.items.length) {
          body.innerHTML = String(renderEmpty());
          return;
        }
        body.innerHTML = String(renderQueue(q, notes));
        if (focusSel) {
          // Nhiều ứng viên: nút vừa bấm bị khoá (đề đã tới cuối/đầu) thì tiêu điểm ở lại đề đó, sang nút đổi chỗ còn lại của nó
          const cands = (Array.isArray(focusSel) ? focusSel : [focusSel]).map((sel) => body.querySelector(sel));
          const el = cands.find((c) => c && !c.disabled);
          if (el) el.focus();
          else {
            const alt = body.querySelector('[data-sw-queue-go]') || body.querySelector('[data-sw-queue-line]');
            if (alt) { if (!alt.hasAttribute('tabindex') && alt.tagName !== 'A') alt.setAttribute('tabindex', '-1'); alt.focus(); }
          }
        }
      };

      const update = (next, focusSel) => {
        q = next && next.items.length ? next : null;
        if (q) Q.save(q); else Q.clear();
        paint(focusSel);
      };

      const moveSel = (id) => [`[data-sw-queue-up="${CSS.escape(id)}"]`, `[data-sw-queue-down="${CSS.escape(id)}"]`];
      ctx.on('click', '[data-sw-queue-up]', (e, el) => update(Q.move(q, el.dataset.swQueueUp, -1), moveSel(el.dataset.swQueueUp)));
      ctx.on('click', '[data-sw-queue-down]', (e, el) => update(Q.move(q, el.dataset.swQueueDown, 1), moveSel(el.dataset.swQueueDown).reverse()));
      ctx.on('click', '[data-sw-queue-remove]', (e, el) => {
        const id = el.dataset.swQueueRemove;
        const left = Q.remove(q, id);
        notes = [];
        update(left, '[data-sw-queue-go]');
      });
      ctx.on('click', '[data-sw-queue-clear]', async () => {
        const ok = await TA.ui.confirm({
          title: 'Xoá danh sách này?',
          message: 'Các bài đã nộp vẫn còn trong Bài đã làm. Chỉ danh sách chờ luyện bị xoá.',
          confirmLabel: 'Xoá danh sách',
          cancelLabel: 'Giữ lại',
          danger: true,
        });
        if (!ok || !alive) return;
        notes = [];
        update(null);
        TA.ui.toast('Đã xoá danh sách.');
      });

      paint();
      if (!q) return;
      // Đối chiếu với thư viện hiện tại: đề đã xoá hoặc chưa sẵn sàng thì bỏ qua kèm lời báo.
      Promise.resolve(TA.sw.api.get('/exams')).then((list) => {
        if (!alive || !q || !Array.isArray(list)) return;
        const r = Q.reconcile(q, list);
        notes = r.notes;
        update(r.queue);
      }).catch(() => {
        if (!alive) return;
        notes = ['Chưa kiểm được thư viện đề lúc này; đề nào lỗi sẽ được báo khi mở.'];
        paint();
      });
    },
  });
})(window.TA);
