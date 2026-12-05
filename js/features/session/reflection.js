/**
 * Tab “Tự đánh giá” — phiếu cuối buổi (exit ticket): đã học được gì, còn chưa rõ gì,
 * việc tiếp theo, mức tự tin 1–5. Pha “tự phản tư” trong chu trình tự điều chỉnh (Zimmerman, 2002).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  const PROMPTS = [
    { key: 'learned', label: 'Hôm nay mình học được gì?', ph: 'Một điều cụ thể bạn làm được mà trước buổi học chưa làm được' },
    { key: 'unclear', label: 'Điều gì còn chưa rõ?', ph: 'Câu hỏi còn vướng, dạng bài còn sai, từ còn nhầm…' },
    { key: 'next', label: 'Việc cụ thể tiếp theo', ph: 'vd. Làm lại 5 câu sai Part 5 vào thứ Bảy; hỏi cô về câu 12' },
  ];

  TA.registry.sessionSection({
    id: 'reflection', label: 'Tự đánh giá', icon: 'message', order: 50,
    render({ session: s }) {
      const r = s.reflection || {};
      return html`<div class="stack" style="gap:22px">
        ${TA.views.callout(html`Viết ngắn, 1–2 câu mỗi ô, ngay sau buổi học. Người học thường đánh giá mình “đã hiểu” vì bài nghe quen. Ghi rõ điều <strong>chưa rõ</strong> giúp bạn biết cần ôn gì (Bjork, Dunlosky & Kornell, 2013).`, { icon: 'bulb' })}
        ${PROMPTS.map((p) => html`<label class="field">
          <span class="field__label">${p.label}</span>
          <textarea id="f-r-${p.key}" class="writing" style="min-height:84px" data-field="reflection.${p.key}" data-autosize rows="2" placeholder="${p.ph}">${r[p.key] || ''}</textarea>
        </label>`)}
        <div class="field">
          <span class="field__label">Mức tự tin với nội dung buổi này</span>
          <div class="row-wrap">
            <div class="scale" role="group" aria-label="Mức tự tin từ 1 đến 5">
              ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-conf="${n}" aria-pressed="${r.confidence === n}">${n}</button>`)}
            </div>
            <span class="small muted">1 = chưa hiểu · 5 = có thể giảng lại cho người khác</span>
          </div>
        </div>
      </div>`;
    },
    mount(root, ctx, s) {
      root.addEventListener('click', (e) => {
        const b = e.target.closest('[data-conf]');
        if (!b) return;
        const n = Number(b.dataset.conf);
        root.querySelectorAll('[data-conf]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        TA.store.update((st) => TA.sessions.update(st, s.id, { reflection: { confidence: n } }), { quiet: true });
      });
    },
  });
})(window.TA);
