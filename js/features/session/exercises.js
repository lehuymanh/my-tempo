/**
 * Tab “Bài tập” của buổi học — bài được giao, kết quả, nút làm bài trực tiếp (nếu có câu hỏi).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  TA.registry.sessionSection({
    id: 'exercises', label: 'Bài tập', icon: 'clipboard', order: 40,
    count: (state, s) => state.exercises.filter((e) => e.sessionId === s.id).length,
    render({ state, session: s, today }) {
      const list = U.sortBy(state.exercises.filter((e) => e.sessionId === s.id), (e) => `${e.status === 'done' ? 1 : 0}|${e.dueDate || e.date}`);
      return html`<div class="stack" style="gap:16px">
        <div class="row-wrap" style="justify-content:space-between">
          <p class="small muted" style="max-width:54ch">Trước khi làm, ghi dự đoán % đúng. Sau khi làm, ghi từng câu sai kèm lý do. Đây là nguồn phản hồi quý nhất của bạn.</p>
          <button type="button" class="btn btn--primary" data-action="new-ex">${TA.icon('plus')}Thêm bài tập</button>
        </div>
        ${list.length ? html`<div class="stack-sm">${list.map((e) => {
          const nq = (e.questions || []).length;
          const exam = !!nq && TA.exam.applicable(e); // phòng thi trên máy (#/exam): đề thi thử, bài L, R, cả đề
          const examFirst = TA.exam.examFirst(e);     // đề thi thử: "Vào phòng thi" là nút chính (như mọi nơi mở bài)
          return html`<article class="card card--flat card--pad-sm">
            <div class="row" style="align-items:flex-start">
              ${V.scopeChip(e.scope)}
              <div style="flex:1;min-width:0">
                <div style="font-weight:600">${e.title}</div>
                <div class="row-wrap xs muted" style="margin-top:4px">
                  ${V.originChip(e)}
                  <span>${TA.toeic.kind(e.kind)?.label || ''}</span>
                  ${nq ? html`<span>· ${nq} câu trong ứng dụng</span>` : ''}
                  ${TA.exercises.mistakeCount(e) ? html`<span>· ${TA.exercises.mistakeCount(e)} lỗi đã ghi</span>` : ''}
                  ${e.minutes ? html`<span>· ${e.minutes} phút</span>` : ''}
                </div>
                ${e.instructions ? html`<div class="prose small" style="margin-top:8px;color:var(--ink-2)">${TA.markdown.render(e.instructions)}</div>` : ''}
              </div>
              <div style="text-align:right" class="stack-sm">
                ${V.exerciseStatus(e, today)}
                <div class="small">${V.scoreText(e)}</div>
              </div>
            </div>
            <div class="row-wrap" style="margin-top:12px;justify-content:flex-end">
              ${exam ? html`<a class="btn btn--sm${examFirst ? ' btn--primary' : ''}" href="#/exam/${e.id}">${TA.icon('clock')}Vào phòng thi</a>` : ''}
              ${nq ? html`<a class="btn btn--sm ${e.status !== 'done' && !examFirst ? 'btn--primary' : ''}" href="#/quiz/${e.id}">${TA.icon('play')}${e.status === 'done' ? 'Làm lại' : 'Làm bài'}</a>` : ''}
              <button type="button" class="btn btn--sm" data-action="edit-ex" data-id="${e.id}">${TA.icon('pen')}${e.status === 'done' ? 'Kết quả & lỗi sai' : 'Ghi kết quả'}</button>
            </div>
          </article>`;
        })}</div>` : V.empty({ icon: 'clipboard', title: 'Chưa có bài tập', text: 'Ghi lại bài tập về nhà hoặc bài luyện trên lớp để theo dõi độ chính xác theo từng Part.' })}
      </div>`;
    },
    mount(root, ctx, s) {
      ctx.on('click', '[data-action="new-ex"]', () => TA.forms.exercise({ sessionId: s.id, date: s.date }));
      ctx.on('click', '[data-action="edit-ex"]', (e, b) => {
        const ex = TA.exercises.get(TA.store.get(), b.dataset.id);
        if (ex) TA.forms.exercise({ ex });
      });
    },
  });
})(window.TA);
