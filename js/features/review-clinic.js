/** Khám từ hay quên (#/kham-tu): mỗi lần một từ; sửa nghĩa, chọn câu, ghi mẹo, tách nghĩa, cho nghỉ hoặc quay lại ôn. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const UNDO_MS = 8000;

  let currentId = null;

  const waiting = (state) => U.sortBy((state.vocab || []).filter((c) => !c.suspended && c.leech && c.leech.paused),
    (c) => `${c.leech.flaggedAt || ''}|${c.word}`);
  const lapsesOf = (c) => Math.max(0, ...[c.srs, ...Object.values(c.cards || {})].map((s) => (s && s.lapses) || 0));
  const same = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();
  const sentencesOf = (c) => [c.example, ...(c.contexts || []).map((x) => x.sentence)].filter(Boolean)
    .filter((t, i, all) => all.findIndex((o) => same(o, t)) === i);
  const sensesOf = (c) => {
    const parts = String(c.meaning || '').split(';').map((t) => t.trim()).filter(Boolean);
    return !TA.vocab.isMistake(c) && parts.length > 1 ? parts : [];
  };

  function wordView(state, card, left) {
    const pos = TA.toeic.pos(card.pos);
    const wrong = card.wrongChoices || [];
    const key = TA.vocab.accentKey(card.word);
    const twins = state.vocab.filter((c) => c.id !== card.id && TA.vocab.accentKey(c.word) === key);
    const sentences = sentencesOf(card);
    const senses = sensesOf(card);
    return html`<section class="card clinic" data-speak-scope data-clinic-id="${card.id}">
      <div>
        <h2 class="clinic__word" lang="en">${card.word}</h2>
        <div class="row-wrap">${pos ? html`<span class="muted">${pos.full}</span>` : ''}${V.ipaText(card)}${V.speakButtons(card)}<span class="speak-note" data-speak-note hidden></span></div>
        <p class="small">Đã quên <b>${lapsesOf(card)}</b> lần.${left > 1 ? ` Còn ${left - 1} từ nữa chờ khám.` : ''}</p>
      </div>
      ${wrong.length ? html`<div><h3 class="section-title">Từ đã chọn nhầm</h3><ul class="clinic__list">${wrong.map((w) => html`<li><span lang="en">${w.word}</span>
        <span class="xs muted">${[w.part && `Part ${w.part}`, w.at && U.fmtDate(w.at, 'numeric')].filter(Boolean).join(' · ')}</span></li>`)}</ul></div>` : ''}
      ${twins.length ? html`<div><h3 class="section-title">Cùng chữ trong sổ</h3><ul class="clinic__list">${twins.map((c) => html`<li>
        <span><b lang="en">${c.word}</b>${TA.toeic.pos(c.pos) ? html` <span class="muted">${TA.toeic.pos(c.pos).label}</span>` : ''}</span><span class="small">${c.meaning}</span></li>`)}</ul></div>` : ''}
      <form class="stack" data-clinic novalidate>
        <label class="field"><span class="field__label">Nghĩa (viết gọn để dễ nhớ)</span><textarea class="input" name="meaning" rows="2">${card.meaning}</textarea></label>
        ${sentences.length ? html`<fieldset class="stack"><legend class="field__label">Câu ví dụ trên thẻ (các câu bạn đã gặp)</legend>
          ${sentences.map((t) => html`<label class="check"><input type="radio" name="example" value="${t}"${card.example && same(card.example, t) ? TA.h.raw(' checked') : ''}><span lang="en">${t}</span></label>`)}</fieldset>` : ''}
        <label class="field"><span class="field__label">Mẹo nhớ của bạn</span><textarea class="input" name="note" rows="2" maxlength="300">${card.leech.note || ''}</textarea></label>
      </form>
      ${senses.length ? html`<div><h3 class="section-title">Thẻ đang gộp nhiều nghĩa</h3><ul class="split-senses">${senses.map((p, i) => html`<li><span>${p}</span>
        <button type="button" class="btn btn--sm" data-clinic-split="${i}" aria-label="Tách nghĩa “${p}” thành thẻ riêng">Tách nghĩa này thành thẻ riêng</button></li>`)}</ul></div>` : ''}
      <div class="clinic__actions">
        <button type="button" class="btn btn--primary" data-clinic-action="back">${TA.icon('repeat')}Quay lại ôn</button>
        <button type="button" class="btn" data-clinic-action="save">Lưu sửa đổi</button>
        <button type="button" class="btn btn--ghost" data-clinic-action="rest">${TA.icon('clock')}Cho nghỉ</button>
      </div>
      <p class="xs muted">Quay lại ôn giữ nguyên lịch của thẻ. Cho nghỉ thì thẻ thôi vào lượt ôn, từ vẫn còn trong sổ.</p>
    </section>`;
  }

  TA.registry.page({
    id: 'kham-tu', path: '/kham-tu', title: 'Khám từ hay quên',
    render(ctx) {
      const list = waiting(ctx.state);
      const card = list.find((c) => c.id === currentId) || list[0] || null;
      currentId = card ? card.id : null;
      return html`<header class="page-head"><div class="page-head__text">
          <h1 class="page-title">Khám từ hay quên</h1>
          <p class="page-lede">Quên nhiều lần thường do thẻ khó nhớ. Sửa thẻ rồi mới ôn tiếp.</p>
        </div><div class="page-actions"><a class="btn" href="#/review">Về Ôn tập</a></div></header>
        ${card ? wordView(ctx.state, card, list.length) : html`<section class="card clinic">${V.empty({ icon: 'check', title: 'Không có từ nào chờ khám', text: 'Từ quên nhiều lần sẽ hiện ở đây.' })}</section>`}`;
    },
    mount(root, ctx) {
      let dirty = false;
      ctx.on('input', '[data-clinic] textarea, [data-clinic] input', () => { dirty = true; });
      ctx.on('change', '[data-clinic] input', () => { dirty = true; });
      if (ctx.guard) {
        ctx.guard(() => (dirty ? { title: 'Chưa lưu nội dung', message: 'Phần bạn vừa sửa cho từ này chưa được lưu. Rời trang?', confirmLabel: 'Rời trang' } : false), { keepDom: true });
      }

      /** Ghi nghĩa, câu ví dụ, mẹo nhớ đang gõ; false khi ô Nghĩa trống. */
      const save = () => {
        const form = root.querySelector('[data-clinic]');
        if (!form || !currentId) return false;
        const meaning = String(form.elements.meaning.value || '').trim();
        if (!meaning) { TA.ui.toast('Ô Nghĩa không được để trống', { type: 'error' }); form.elements.meaning.focus(); return false; }
        const picked = form.querySelector('input[name="example"]:checked');
        const note = String(form.elements.note.value || '').trim().slice(0, 300);
        TA.store.update((s) => {
          const c = s.vocab.find((x) => x.id === currentId);
          if (!c) return;
          const patch = {};
          if (meaning !== c.meaning) patch.meaning = meaning;
          if (picked && picked.value && !same(picked.value, c.example)) patch.example = picked.value;
          if (Object.keys(patch).length) TA.vocab.update(s, c.id, patch);
          if (c.leech && note !== (c.leech.note || '')) { c.leech = { ...c.leech, note }; TA.vocab.update(s, c.id, {}); }
        }, { quiet: true });
        dirty = false;
        return true;
      };
      const next = () => { currentId = null; dirty = false; ctx.rerender(); };

      ctx.on('click', '[data-action="speak"]', (e, b) => TA.ui.speakFrom(b));
      ctx.on('click', '[data-clinic-split]', (e, b) => {
        if (e.detail > 1 || !save()) return;
        const card = TA.store.get().vocab.find((x) => x.id === currentId);
        const meaning = card && sensesOf(card)[Number(b.dataset.clinicSplit)];
        if (!meaning) return;
        TA.store.update((s) => { TA.vocab.splitSense(s, currentId, { meaning }); });
        TA.ui.toast(`Đã tách “${meaning}” thành thẻ riêng`);
        ctx.rerender();
      });
      ctx.on('click', '[data-clinic-action]', (e, b) => {
        if (e.detail > 1) return;
        const id = currentId;
        const card = TA.store.get().vocab.find((x) => x.id === id);
        if (!card || !save()) return;
        const act = b.dataset.clinicAction;
        if (act === 'save') { TA.ui.toast('Đã lưu'); ctx.rerender(); return; }
        if (act === 'back') {
          TA.store.update((s) => { TA.srs.endClinic(s, id); });
          TA.ui.toast(`“${card.word}” đã vào lại hàng ôn`);
          next();
          return;
        }
        TA.store.update((s) => { const c = s.vocab.find((x) => x.id === id); if (c) c.suspended = true; });
        next();
        TA.ui.toast(`Đã cho “${card.word}” nghỉ`, { timeout: UNDO_MS, action: { label: 'Hoàn tác', run: () => {
          TA.store.update((s) => { const c = s.vocab.find((x) => x.id === id); if (c) delete c.suspended; });
          const cur = TA.router && TA.router.current;
          if (cur && cur.page && cur.page.id === 'kham-tu') { currentId = id; ctx.rerender(); }
        } } });
      });
    },
  });
})(window.TA);
