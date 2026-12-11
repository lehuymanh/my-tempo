/**
 * Bài tập & kết quả — độ chính xác theo Part, bảng mọi bài tập, lọc theo trạng thái/phạm vi/loại.
 * URL: #/practice?status=todo|done&scope=5&kind=homework
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const T = TA.toeic;

  /**
   * Nút làm bài: "Vào phòng thi" (TA.exam; nút chính với đề thi thử, TA.exam.examFirst như mọi nơi mở bài) cạnh "Làm"
   * (từng câu, có giải thích ngay).
   */
  function actions(e) {
    const exam = TA.exam.applicable(e);
    const examFirst = TA.exam.examFirst(e);
    return html`<span class="row-wrap" style="justify-content:flex-end;flex-wrap:nowrap">
      ${exam ? html`<a class="btn btn--sm${examFirst ? ' btn--primary' : ''}" href="#/exam/${e.id}" data-stop>${TA.icon('clock')}Vào phòng thi</a>` : ''}
      <a class="btn btn--sm ${e.status !== 'done' && !examFirst ? 'btn--primary' : ''}" href="#/quiz/${e.id}" data-stop>${TA.icon('play')}${e.status === 'done' ? 'Làm lại' : 'Làm'}</a>
    </span>`;
  }

  function importExamPack() {
    const say = (t) => {
      const el = document.querySelector('[data-exam-import-status]');
      if (!el) return;
      el.hidden = !t;
      el.textContent = t;
    };
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const ok = await TA.ui.confirm({
        title: 'Nhập gói đề vào sổ?',
        message: 'Đề trong gói sẽ vào buổi học trên máy này. Nếu đã có buổi cùng mã, bản cũ không bị xoá: nó được giữ cạnh đó trong thư mục bắt đầu bằng _cu- để bạn tự xoá khi không cần.',
        confirmLabel: 'Nhập gói này',
      });
      if (!ok) return;
      say(`Đang gửi ${file.name}… 0%`);
      try {
        const r = await new Promise((resolve, reject) => {
          const x = new window.XMLHttpRequest();
          x.open('POST', '/api/exam-pack/import', true);
          x.setRequestHeader('X-Nhip', '1');
          x.setRequestHeader('Content-Type', 'application/zip');
          if (x.upload) x.upload.onprogress = (e) => say(`Đang gửi ${file.name}… ${e.lengthComputable ? Math.round((e.loaded / e.total) * 100) : 0}%`);
          x.onload = () => {
            let j = null;
            try { j = JSON.parse(x.responseText); } catch { /* không phải JSON */ }
            if (x.status >= 200 && x.status < 300 && j && j.ok) resolve(j);
            else reject(new Error(x.status === 401 ? 'Máy chủ Nhịp vừa khởi động lại: hãy tải lại trang (F5).' : (j && j.error) || `Lỗi máy chủ (HTTP ${x.status})`));
          };
          x.onerror = () => reject(new Error('Mất kết nối với máy chủ Nhịp. Bấm biểu tượng Nhịp TOEIC để mở lại.'));
          x.send(file);
        });
        say('Đang nạp đề vào sổ…');
        TA.bus.emit('content:changed', { via: 'exam-pack' });
        say('');
        TA.ui.toast(`Đã nhập ${r.title}: ${r.exercises} bài, ${r.questions} câu.${r.backup ? ` Bản cũ giữ ở ${r.backup}.` : ''}`, { type: 'ok', timeout: 9000 });
      } catch (e) {
        say('');
        TA.ui.toast(`Không nhập được gói đề: ${e.message}`, { type: 'error', timeout: 9000 });
      }
    });
    input.click();
  }

  TA.registry.page({
    id: 'practice', path: '/practice', title: 'Bài tập & kết quả',
    nav: { label: 'Bài tập', icon: 'clipboard', order: 40, mobile: true, group: ['mistakes'] },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const { status = '', scope = '', kind = '' } = ctx.query;
      let list = U.sortBy(state.exercises, (e) => `${e.date}|${e.createdAt}`, -1);
      if (status) list = list.filter((e) => (status === 'done' ? e.status === 'done' : e.status !== 'done'));
      if (scope) list = list.filter((e) => String(e.scope) === scope);
      if (kind) list = list.filter((e) => e.kind === kind);
      const parts = TA.exercises.partStats(state, { today, days: 90 });
      // Bỏ bài chưa chấm (correct == null); tính 30 ngày theo ngày làm thật (doneAt), không theo ngày giao
      const done = state.exercises.filter((e) => e.status === 'done' && e.total && e.correct != null && e.kind !== 'mock');
      const last30 = done.filter((e) => TA.exercises.doneDay(e) >= U.addDays(today, -30));
      const acc30 = U.pct(U.sum(last30, (e) => e.correct), U.sum(last30, (e) => e.total));
      const pend = TA.exercises.pending(state, today);
      const cal = TA.exercises.calibration(state);
      const sessionsById = new Map(state.sessions.map((s) => [s.id, s]));
      const openMistakes = TA.exercises.allMistakes(state).filter((m) => !m.fixed).length;

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Bài tập & kết quả</h1>
            <p class="page-lede">Ghi kết quả và lỗi sai để biết Part nào cần luyện tiếp.</p>
          </div>
          <div class="page-actions">
            ${TA.storage && TA.storage.mode === 'server' ? html`<button type="button" class="btn" data-action="import-exam">${TA.icon('upload')}Nhập gói đề…</button><span class="small muted" data-exam-import-status hidden></span>` : ''}
            <a class="btn" href="#/mock/new">${TA.icon('clock')}Tạo đề thi thử</a>
            <button type="button" class="btn btn--primary" data-action="new">${TA.icon('plus')}Ghi bài tập</button>
          </div>
        </header>

        <nav class="subnav" aria-label="Phân mục luyện tập">
          <a class="subnav__link" href="#/practice" aria-current="page">${TA.icon('clipboard')}Bài tập</a>
          <a class="subnav__link" href="#/mistakes">${TA.icon('flag')}Sổ lỗi sai${openMistakes ? html`<span class="subnav__badge">${openMistakes}</span>` : ''}</a>
        </nav>

        <div class="grid-12" style="margin-bottom:28px">
          <section class="span-7 card">
            <div class="card__head"><h2 class="card__title">Độ chính xác theo Part</h2><span class="card__hint">90 ngày</span></div>
            ${V.partBars(parts)}
          </section>
          <section class="span-5 card stack">
            <div class="stat-row">
              <div class="stat"><span class="stat__label">Đúng trung bình 30 ngày</span><span class="stat__value">${acc30 == null ? '—' : U.fmtPct(acc30)}</span><span class="stat__delta">${last30.length} bài</span></div>
              <div class="stat"><span class="stat__label">Chưa làm</span><span class="stat__value">${pend.length}</span>${pend.some((e) => e.overdue) ? html`<span class="stat__delta down">${pend.filter((e) => e.overdue).length} quá hạn</span>` : ''}</div>
            </div>
            ${cal ? V.callout(cal.bias > 3
              ? html`Dự đoán của bạn <strong>cao hơn thực tế ${U.fmtNum(cal.bias)} điểm %</strong> (trung bình ${cal.n} bài). Hãy tự kiểm tra thay vì dựa vào cảm giác “đã hiểu”.`
              : cal.bias < -3 ? html`Dự đoán của bạn <strong>thấp hơn thực tế ${U.fmtNum(-cal.bias)} điểm %</strong>. Bạn làm tốt hơn bạn nghĩ.`
              : html`Dự đoán của bạn khá sát thực tế (lệch ${U.fmtNum(cal.bias)} điểm %). Bạn tự đánh giá tốt.`, { icon: 'target', tone: cal.bias > 3 ? 'warn' : '' })
              : V.callout('Ghi “dự đoán % đúng” trước khi làm bài để xem bạn tự đánh giá sát đến đâu.', { icon: 'target', tone: 'quiet' })}
          </section>
        </div>

        <div class="toolbar">
          <div class="segmented" role="group" aria-label="Trạng thái">
            ${[['', 'Tất cả'], ['todo', 'Chưa làm'], ['done', 'Đã làm']].map(([id, lb]) => html`<button type="button" data-status="${id}" aria-pressed="${status === id}">${lb}</button>`)}
          </div>
          <label class="sr-only" for="f-scope">Phạm vi</label>
          <select id="f-scope" class="input input--sm" style="width:auto" data-filter="scope"><option value="">Mọi phạm vi</option>${T.SCOPES.map((s) => html`<option value="${s.id}"${attr('selected', scope === s.id)}>${s.label}</option>`)}</select>
          <label class="sr-only" for="f-kind">Loại</label>
          <select id="f-kind" class="input input--sm" style="width:auto" data-filter="kind"><option value="">Mọi loại</option>${T.EXERCISE_KINDS.map((k) => html`<option value="${k.id}"${attr('selected', kind === k.id)}>${k.label}</option>`)}</select>
          <span class="small muted">${list.length} bài</span>
        </div>

        ${!state.exercises.length ? V.empty({ icon: 'clipboard', title: 'Chưa có bài tập nào', text: 'Ghi bài tập về nhà, bài luyện trên lớp hoặc đề thi thử. Điểm thi thử sẽ hiện trên biểu đồ tiến độ.', actions: html`<button class="btn btn--primary" data-action="new">${TA.icon('plus')}Ghi bài tập đầu tiên</button>` })
          : !list.length ? V.empty({ icon: 'search', title: 'Không có bài phù hợp bộ lọc' })
          : html`<div class="card" style="padding-top:8px;padding-bottom:8px"><div class="table-wrap"><table class="table table--cards">
            <thead><tr><th>Ngày</th><th>Bài</th><th>Phạm vi</th><th class="r">Kết quả</th><th class="r">Dự đoán</th><th class="r">Thời gian</th><th>Trạng thái</th><th><span class="sr-only">Thao tác</span></th></tr></thead>
            <tbody>${list.map((e) => {
              const s = e.sessionId ? sessionsById.get(e.sessionId) : null;
              const acc = TA.exercises.accuracy(e);
              return html`<tr data-action="edit" data-id="${e.id}">
                <td class="nowrap">${U.fmtDate(e.date, 'dow-short')}</td>
                <td class="td-main"><button type="button" class="link-btn" id="ex-${e.id}" style="color:inherit;font-size:inherit;text-align:left">${e.title}</button><div class="xs muted">${e.origin === 'tro-ly' ? html`${V.originChip(e)} ` : ''}${T.kind(e.kind)?.label || ''}${s ? ` · ${TA.sessions.label(state, s)}` : ''}${TA.exercises.mistakeCount(e) ? ` · ${TA.exercises.mistakeCount(e)} lỗi` : ''}</div></td>
                <td>${V.scopeChip(e.scope)}</td>
                <td class="r nowrap" data-label="Kết quả"${attr('data-empty', e.status !== 'done' && !(e.kind === 'mock' && (e.listening != null || e.reading != null)))}>${V.scoreText(e)}</td>
                <td class="r nowrap" data-label="Dự đoán"${attr('data-empty', e.predicted == null)}>${e.predicted != null ? html`<span class="${acc != null && e.predicted - acc > 10 ? '' : 'muted'}">${e.predicted}%</span>` : html`<span class="muted">—</span>`}</td>
                <td class="r nowrap muted" data-label="Thời gian"${attr('data-empty', !e.minutes)}>${e.minutes ? `${e.minutes}′` : '—'}</td>
                <td>${V.exerciseStatus(e, today)}</td>
                <td class="r td-act">${(e.questions || []).length ? actions(e) : ''}</td>
              </tr>`;
            })}</tbody></table></div></div>`}`;
    },
    mount(root, ctx) {
      TA.viz.bindTips(root);
      ctx.on('click', '[data-status]', (e, b) => ctx.setQuery({ status: b.dataset.status }));
      ctx.on('change', '[data-filter]', (e, el) => ctx.setQuery({ [el.dataset.filter]: el.value }));
      ctx.on('click', '[data-action="new"]', () => TA.forms.exercise());
      ctx.on('click', '[data-action="import-exam"]', () => importExamPack());
      // Nút tên bài trong hàng cho phép mở bằng bàn phím; cú click của nút nổi lên tới hàng này
      ctx.on('click', 'tr[data-action="edit"]', (e, tr) => {
        if (e.target.closest('[data-stop]')) return;
        const ex = TA.exercises.get(ctx.state, tr.dataset.id);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
