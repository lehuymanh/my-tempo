/**
 * Ghi chú 1 dòng gắn câu (Chặng P2.2) — liên kết trực tiếp với TA.notes (state.notes[].ref).
 *   TA.quickNote.render(state, { ref, sessionId, tags, placeholder })
 *   TA.quickNote.bind(root, ctx)
 * Lưu bằng TA.store.update(..., { quiet: true }) và cập nhật trạng thái tại chỗ để không ngắt audio/cuộn.
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const boundRoots = new WeakSet();

  function readMeta(form) {
    if (!form || !form.dataset || !TA.notes || !TA.notes.cleanRef) return null;
    const ref = TA.notes.cleanRef({
      kind: form.dataset.qnKind || '',
      targetId: form.dataset.qnTarget || '',
      subId: form.dataset.qnSub || '',
      label: form.dataset.qnLabel || '',
      href: form.dataset.qnHref || '',
    });
    if (!ref) return null;
    const sessionId = form.dataset.qnSession || null;
    const tags = form.dataset.qnTags ? form.dataset.qnTags.split(',').filter(Boolean) : [];
    return { ref, sessionId, tags };
  }

  function renderStatus(saved) {
    if (!saved) return '';
    return html`${TA.icon('check', { size: 12 })}Đã lưu vào <a class="quick-note__link" href="#/notes?id=${encodeURIComponent(saved.id)}">Ghi chú</a>`;
  }

  function saveForm(form) {
    if (!form || !TA.notes || !TA.notes.upsertByRef || !TA.store) return null;
    const meta = readMeta(form);
    if (!meta) return null;
    const input = form.querySelector('[data-qn-input]');
    const status = form.querySelector('[data-qn-status]');
    const value = input ? String(input.value || '').trim() : '';
    let saved = null;
    TA.store.update((s) => {
      saved = TA.notes.upsertByRef(s, meta.ref, value, { sessionId: meta.sessionId, tags: meta.tags });
    }, { quiet: true });
    if (input) input.value = saved ? saved.body : '';
    form.classList.toggle('is-saved', !!saved);
    if (status) {
      status.hidden = !saved;
      status.innerHTML = saved ? String(renderStatus(saved)) : '';
    }
    if (TA.ui && TA.ui.toast) {
      TA.ui.toast(saved ? 'Đã lưu ghi chú vào sổ Ghi chú' : 'Đã xoá ghi chú của câu này', { type: saved ? 'ok' : 'info' });
    }
    return saved;
  }

  function render(state, { ref, sessionId = null, tags = [], placeholder = '' } = {}) {
    if (!TA.notes || !TA.notes.cleanRef || !TA.notes.findByRef) return '';
    const clean = TA.notes.cleanRef(ref);
    if (!clean) return '';
    const existing = state ? TA.notes.findByRef(state, clean) : null;
    const cleanTags = TA.notes.cleanTags ? TA.notes.cleanTags(tags).join(',') : '';
    const ph = placeholder || 'Ghi chú 1 dòng (mẹo nhận diện bẫy, cụm từ cần nhớ)…';

    return html`
      <form
        class="quick-note${existing ? ' is-saved' : ''}"
        data-qn-form
        data-qn-kind="${clean.kind}"
        data-qn-target="${clean.targetId}"
        data-qn-sub="${clean.subId}"
        data-qn-label="${clean.label}"
        data-qn-href="${clean.href}"
        data-qn-session="${sessionId || ''}"
        data-qn-tags="${cleanTags}"
        novalidate
      >
        <div class="quick-note__row">
          <span class="quick-note__icon" aria-hidden="true">${TA.icon('pen', { size: 14 })}</span>
          <input
            type="text"
            class="input input--sm quick-note__input"
            maxlength="240"
            value="${existing ? existing.body : ''}"
            placeholder="${ph}"
            aria-label="Ghi chú 1 dòng cho câu này"
            autocomplete="off"
            data-qn-input
          >
          <button type="submit" class="btn btn--sm quick-note__save" data-qn-save>Lưu</button>
        </div>
        <div class="quick-note__status xs muted" data-qn-status aria-live="polite"${attr('hidden', !existing)}>${renderStatus(existing)}</div>
      </form>`;
  }

  function bind(root, ctx) {
    if (!root) return () => {};
    const onSubmit = (e, form) => {
      e.preventDefault();
      saveForm(form);
    };
    const onClick = (e, btn) => {
      const form = btn.closest ? btn.closest('[data-qn-form]') : null;
      if (!form) return;
      e.preventDefault();
      saveForm(form);
    };
    const onKeydown = (e, input) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      const form = input.closest ? input.closest('[data-qn-form]') : null;
      if (!form) return;
      e.preventDefault();
      e.stopPropagation();
      saveForm(form);
    };

    if (ctx && typeof ctx.on === 'function') {
      ctx.on('submit', '[data-qn-form]', onSubmit);
      ctx.on('click', '[data-qn-save]', onClick);
      ctx.on('keydown', '[data-qn-input]', onKeydown);
      return () => {};
    }

    if (boundRoots.has(root)) return () => {};
    boundRoots.add(root);
    const submitL = (e) => { const f = e.target && e.target.closest && e.target.closest('[data-qn-form]'); if (f && root.contains(f)) onSubmit(e, f); };
    const clickL = (e) => { const b = e.target && e.target.closest && e.target.closest('[data-qn-save]'); if (b && root.contains(b)) onClick(e, b); };
    const keyL = (e) => { const i = e.target && e.target.closest && e.target.closest('[data-qn-input]'); if (i && root.contains(i)) onKeydown(e, i); };
    root.addEventListener('submit', submitL);
    root.addEventListener('click', clickL);
    root.addEventListener('keydown', keyL);
    return () => {
      boundRoots.delete(root);
      root.removeEventListener('submit', submitL);
      root.removeEventListener('click', clickL);
      root.removeEventListener('keydown', keyL);
    };
  }

  /**
   * Ghi chữ vào ô nhập lớn (textarea) mà Ctrl Z vẫn lùi được một bước.
   * Gán el.value hay setRangeText làm trình duyệt xoá lịch sử hoàn tác, nên chọn đoạn rồi chèn bằng
   * execCommand('insertText'); không chạy được thì mới ghi thẳng và tự bắn sự kiện input.
   * replaceRange(el, start, end, text, { selStart, selEnd }): thay [start, end) bằng text, chọn lại [selStart, selEnd]
   * (vị trí tính trong chuỗi mới; mặc định con trỏ nằm sau chữ vừa chèn).
   */
  function replaceRange(el, start, end, text, opts = {}) {
    if (!el) return false;
    const before = String(el.value);
    const s = Math.max(0, Math.min(start, before.length));
    const e = Math.max(s, Math.min(end, before.length));
    const want = before.slice(0, s) + text + before.slice(e);
    const selStart = opts.selStart == null ? s + text.length : opts.selStart;
    const selEnd = opts.selEnd == null ? selStart : opts.selEnd;
    let done = false;
    try {
      if (typeof el.focus === 'function') el.focus();
      if (typeof el.setSelectionRange === 'function' && typeof document !== 'undefined' && typeof document.execCommand === 'function'
        && document.activeElement === el) {
        el.setSelectionRange(s, e);
        done = document.execCommand('insertText', false, text) && el.value === want;
      }
    } catch { done = false; }
    if (!done && el.value !== want) {
      el.value = want;
      if (typeof el.dispatchEvent === 'function' && typeof Event === 'function') el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (typeof el.setSelectionRange === 'function') el.setSelectionRange(selStart, selEnd);
    return true;
  }

  TA.quickNote = { render, bind };
  TA.textEdit = { replaceRange };
})(window.TA);
