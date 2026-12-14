/**
 * Sổ Ghi chú & Nhật ký Viết tiếng Anh liên kết từ vựng FSRS (Chặng O1b).
 * URL: #/notes?id=&new=journal|note&kind=journal|note|pinned&q=
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const N = () => TA.notes;

  TA.registry.command({ id: 'new-journal', label: 'Nhật ký viết tiếng Anh', icon: 'pen', group: 'Tạo mới', keywords: 'viet nhat ky tieng anh writing journal', run: () => TA.router.navigate('/notes?new=journal') });
  TA.registry.command({ id: 'new-note', label: 'Ghi chú nhanh', icon: 'file', group: 'Tạo mới', keywords: 'ghi chu note', run: () => TA.router.navigate('/notes?new=note') });

  function previewSnippet(text) {
    const clean = String(text || '').replace(/[#*`>=_~-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return clean.length > 100 ? `${clean.slice(0, 97)}…` : clean;
  }

  TA.registry.page({
    id: 'notes', path: '/notes', title: 'Ghi chú & Viết',
    nav: { label: 'Ghi chú & Viết', icon: 'pen', order: 35, secondary: true },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const q = ctx.query.q || '';
      const f = ctx.query.kind || '';
      const modeNew = ctx.query.new === 'journal' ? 'journal' : ctx.query.new === 'note' ? 'note' : '';
      const all = N().sorted(state);
      let list = N().search(all, q);
      if (f === 'journal') list = list.filter((x) => x.kind === 'journal');
      else if (f === 'note') list = list.filter((x) => x.kind !== 'journal');
      else if (f === 'pinned') list = list.filter((x) => x.pinned);

      const sel = !modeNew && ctx.query.id ? all.find((x) => x.id === ctx.query.id) : (!modeNew ? list[0] || null : null);
      const isNew = !!modeNew || !sel;
      const kind = modeNew || (sel ? sel.kind : 'journal');
      const date = sel ? sel.date : today;
      const promptObj = kind === 'journal' ? N().dailyPrompt(date) : null;
      const promptText = sel ? (sel.prompt || '') : (promptObj ? promptObj.prompt : '');
      const targets = sel && Array.isArray(sel.targetWords) && sel.targetWords.length
        ? sel.targetWords.map((w) => {
            const card = state.vocab.find((v) => v.word.toLowerCase() === String(w).toLowerCase());
            return { word: w, meaning: card?.meaning || '' };
          })
        : (kind === 'journal' ? N().suggestWords(state, { today, limit: 5 }) : []);
      const usedSet = new Set(N().matchUsedWords(sel ? sel.body : '', targets).map((w) => w.toLowerCase()));
      const cornell = state.sessions
        .filter((s) => ((s.notes?.main || '') + (s.notes?.cues || '') + (s.notes?.summary || '')).trim())
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))
        .slice(0, 8);

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Ghi chú &amp; Nhật ký Viết</h1>
            <p class="page-lede">Ghi chép ngắn gọn bằng Markdown, hoặc luyện viết tiếng Anh mỗi ngày dùng chính từ vựng FSRS đang học.</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn" data-new="note">${TA.icon('plus')}Ghi chú mới</button>
            <button type="button" class="btn btn--primary" data-new="journal">${TA.icon('pen')}Viết nhật ký</button>
          </div>
        </header>

        <nav class="subnav" aria-label="Phân mục từ vựng &amp; viết">
          <a class="subnav__link" href="#/vocab">${TA.icon('cards')}Sổ từ vựng</a>
          <a class="subnav__link" href="#/visual-dict">${TA.icon('image')}Từ điển Hình ảnh</a>
          <a class="subnav__link" href="#/notes" aria-current="page">${TA.icon('pen')}Ghi chú &amp; Viết${all.length ? html`<span class="subnav__badge subnav__badge--neutral">${all.length}</span>` : ''}</a>
        </nav>

        <div class="toolbar">
          <label class="input-group"><span class="sr-only">Tìm ghi chú</span>${TA.icon('search')}
            <input id="notes-search" class="input" type="search" value="${q}" placeholder="Tìm tiêu đề, nội dung, thẻ… (không dấu)" autocomplete="off"></label>
          <div class="segmented" role="group" aria-label="Lọc ghi chú">
            ${[['', 'Tất cả'], ['journal', 'Nhật ký viết'], ['note', 'Ghi chú'], ['pinned', 'Đã ghim']].map(([id, lb]) => html`<button type="button" data-filter="${id}" aria-pressed="${f === id}">${lb}</button>`)}
          </div>
        </div>

        <div class="notes-layout">
          <aside class="stack notes-side" aria-label="Danh sách ghi chú">
            <section class="card card--pad-sm">
              <div class="card__head" style="margin-bottom:10px">
                <h2 class="small" style="font-weight:600">Danh sách (${list.length})</h2>
              </div>
              ${list.length ? html`<div class="notes-list">${list.map((item) => {
                const active = !isNew && sel && sel.id === item.id;
                const tgtN = (item.targetWords || []).length;
                const hitN = (item.usedWords || []).length;
                return html`<a class="note-item${active ? ' is-active' : ''}" href="#/notes?id=${item.id}${q ? `&q=${encodeURIComponent(q)}` : ''}${f ? `&kind=${f}` : ''}"${active ? TA.h.raw(' aria-current="page"') : ''}>
                  <div class="note-item__top">
                    <span class="chip ${item.kind === 'journal' ? 'chip--accent' : 'chip--outline'}">${item.kind === 'journal' ? 'Nhật ký' : 'Ghi chú'}</span>
                    <span class="xs muted">${U.relativeDay(item.date, today)}</span>
                    ${item.pinned ? html`<span class="xs muted" title="Đã ghim">${TA.icon('flag', { size: 12 })}</span>` : ''}
                  </div>
                  <div class="note-item__title">${item.title || (item.kind === 'journal' ? `Nhật ký ${U.fmtDate(item.date, 'short')}` : 'Ghi chú không tiêu đề')}</div>
                  ${item.body ? html`<div class="note-item__snip">${previewSnippet(item.body)}</div>` : ''}
                  <div class="note-item__meta xs muted">
                    <span>${item.wordCount || 0} từ</span>
                    ${item.kind === 'journal' && tgtN ? html`<span>· ${hitN}/${tgtN} từ FSRS</span>` : ''}
                    ${item.ref && item.ref.label ? html`<span class="note-item__ref truncate">· ${TA.icon('link', { size: 11 })}${item.ref.label}</span>` : ''}
                  </div>
                </a>`;
              })}</div>` : V.empty({ icon: 'pen', title: all.length ? 'Không thấy ghi chú phù hợp' : 'Chưa có ghi chú hay nhật ký', text: all.length ? 'Thử bỏ bộ lọc hoặc tìm từ khác.' : 'Hãy viết một đoạn nhật ký 5 phút bên cạnh — mỗi bài được tính vào mạch Đầu ra của Nation.' })}
            </section>

            ${cornell.length ? html`<details class="card card--pad-sm note-cornell"${!all.length ? ' open' : ''}>
              <summary class="small" style="font-weight:600;cursor:pointer">Ghi chú Cornell từ buổi học (${cornell.length})</summary>
              <div class="stack-sm" style="margin-top:10px">${cornell.map((s) => html`
                <a class="list-item" href="#/session/${s.id}?tab=notes" style="padding:8px 4px">
                  <div class="list-item__main">
                    <div class="small truncate" style="font-weight:500">${TA.sessions.label(state, s)}</div>
                    <div class="xs muted">${U.fmtDate(s.date, 'short')}</div>
                  </div>
                  ${TA.icon('arrow-right', { size: 15 })}
                </a>`)}</div>
            </details>` : ''}
          </aside>

          <section class="card note-editor" aria-label="${isNew ? 'Tạo mới' : 'Chỉnh sửa'}">
            <form id="note-form" class="stack" novalidate data-note-id="${sel ? sel.id : ''}" data-note-kind="${kind}">
              <div class="row-wrap" style="justify-content:space-between">
                <div class="segmented" role="group" aria-label="Loại bài">
                  <button type="button" data-set-kind="journal" aria-pressed="${kind === 'journal'}">${TA.icon('pen', { size: 14 })}Nhật ký viết</button>
                  <button type="button" data-set-kind="note" aria-pressed="${kind !== 'journal'}">${TA.icon('file', { size: 14 })}Ghi chú</button>
                </div>
                <div class="row-wrap">
                  <div class="segmented" role="group" aria-label="Chế độ xem">
                    <button type="button" data-view-mode="write" aria-pressed="true">Viết</button>
                    <button type="button" data-view-mode="read" aria-pressed="false">Xem</button>
                  </div>
                  ${!isNew ? html`<button type="button" class="btn btn--sm btn--ghost" data-pin aria-pressed="${!!sel.pinned}">${TA.icon('flag', { size: 15 })}${sel.pinned ? 'Bỏ ghim' : 'Ghim'}</button>` : ''}
                </div>
              </div>

              ${!isNew && sel && sel.ref && sel.ref.href ? html`
                <div class="note-source">
                  <span class="xs muted">Gắn với nguồn:</span>
                  <a class="chip chip--info note-source__link" href="${U.safeUrl(sel.ref.href)}">${TA.icon('arrow-up-right', { size: 12 })}${sel.ref.label || 'Mở nguồn'}</a>
                </div>` : ''}

              ${kind === 'journal' ? html`
                <div class="note-prompt">
                  <div class="note-prompt__head">
                    <span class="eyebrow">${promptObj ? promptObj.topic : 'Gợi ý viết hôm nay'}</span>
                    <button type="button" class="btn btn--ghost btn--sm" data-next-prompt>${TA.icon('repeat', { size: 14 })}Đổi gợi ý</button>
                  </div>
                  <p class="note-prompt__q" lang="en" data-prompt-text>${promptText || (promptObj && promptObj.prompt) || ''}</p>
                  ${promptObj ? html`<p class="xs muted" data-prompt-tip>${promptObj.tip}</p>` : ''}
                  <input type="hidden" name="prompt" value="${promptText || (promptObj && promptObj.prompt) || ''}">
                </div>

                <div class="note-targets-wrap">
                  <div class="note-targets__head">
                    <span class="small" style="font-weight:500">Từ FSRS nên dùng thử <span class="muted num" data-note-hit-count>(Đã dùng ${usedSet.size}/${targets.length})</span></span>
                    <button type="button" class="btn btn--ghost btn--sm" data-refresh-targets>${TA.icon('spark', { size: 14 })}Đổi từ gợi ý</button>
                  </div>
                  <div class="note-targets" data-targets-box>
                    ${targets.length ? targets.map((t) => html`<button type="button" class="chip note-target${usedSet.has(t.word.toLowerCase()) ? ' is-used' : ''}" data-note-target="${t.word}" title="${t.meaning ? `${t.word}: ${t.meaning} (bấm để chèn)` : 'Bấm để chèn vào bài viết'}" lang="en">${TA.icon(usedSet.has(t.word.toLowerCase()) ? 'check' : 'plus', { size: 12 })}${t.word}</button>`)
                      : html`<span class="xs muted">Thêm vài từ vào <a href="#/vocab">Sổ từ vựng</a> để nhận gợi ý từ cần ôn khi viết.</span>`}
                  </div>
                </div>
              ` : ''}

              <div class="form-grid">
                <label class="field">
                  <span class="field__label">Tiêu đề</span>
                  <input class="input" name="title" value="${sel ? sel.title : ''}" placeholder="${kind === 'journal' ? 'vd. A busy day at the office' : 'vd. Mẹo phân biệt Although / Despite'}">
                </label>
                <label class="field">
                  <span class="field__label">Ngày · Thẻ (cách nhau dấu phẩy)</span>
                  <div class="row" style="gap:8px">
                    <input class="input" type="date" name="date" value="${date}" style="flex:0 0 148px">
                    <input class="input" name="tags" value="${sel ? (sel.tags || []).join(', ') : ''}" placeholder="vd. email, part5">
                  </div>
                </label>
              </div>

              <div class="field">
                <div class="row-wrap" style="justify-content:space-between;margin-bottom:6px">
                  <label class="field__label" for="note-body">${kind === 'journal' ? 'Bài viết tiếng Anh của bạn' : 'Nội dung (hỗ trợ Markdown)'}</label>
                  <div class="row-wrap" style="gap:10px">
                    <span class="xs note-save-hint" data-note-dirty hidden>Chưa lưu</span>
                    <span class="xs muted num" data-note-wc>${sel ? sel.wordCount || 0 : 0} từ</span>
                  </div>
                </div>
                <textarea id="note-body" name="body" class="writing note-body" rows="10"${kind === 'journal' ? TA.h.raw(' lang="en"') : ''} placeholder="${kind === 'journal' ? 'Write 3–6 English sentences here. Try weaving in your FSRS target words above…' : 'Viết ghi chú bằng chữ thường hoặc Markdown (**đậm**, - danh sách, ==tô sáng==)…'}">${sel ? sel.body : ''}</textarea>
                <div class="editor__preview prose note-preview" hidden data-note-preview>${TA.markdown.render(sel ? sel.body : '')}</div>
              </div>

              <div class="row-wrap" style="justify-content:space-between">
                <div class="row-wrap">
                  <button type="button" class="btn btn--sm" data-note-to-card>${TA.icon('plus')}Lưu chữ đang chọn thành thẻ</button>
                  ${!isNew ? html`<button type="button" class="btn btn--danger btn--sm" data-note-delete>${TA.icon('trash')}Xoá</button>` : ''}
                </div>
                <button type="submit" class="btn btn--primary" data-note-save>${TA.icon('check')}Lưu <kbd style="margin-left:6px">Ctrl S</kbd></button>
              </div>
            </form>
          </section>
        </div>
      `;
    },
    mount(root, ctx) {
      const form = root.querySelector('#note-form');
      if (!form) return;
      const dirtyEl = root.querySelector('[data-note-dirty]');
      let dirty = false;
      const setDirty = (v) => { dirty = !!v; if (dirtyEl) dirtyEl.hidden = !dirty; };
      let promptOffset = 0;
      const curId = form.dataset.noteId || '';
      let currentTargets = [...root.querySelectorAll('[data-note-target]')].map((b) => b.dataset.noteTarget);

      ctx.guard(() => (dirty ? {
        title: 'Chưa lưu nội dung',
        message: 'Bạn có thay đổi chưa lưu trong ghi chú/nhật ký. Rời trang mà không lưu?',
        confirmLabel: 'Rời trang',
      } : false));

      const confirmDiscard = async () => {
        if (!dirty) return true;
        const ok = await TA.ui.confirm({
          title: 'Chưa lưu nội dung',
          message: 'Bạn có thay đổi chưa lưu trong ghi chú/nhật ký. Bỏ nháp này?',
          confirmLabel: 'Bỏ nháp',
        });
        if (!ok) return false;
        setDirty(false);
        return true;
      };

      const searchEl = root.querySelector('#notes-search');
      if (searchEl) {
        const applySearch = U.debounce(async () => {
          if (!(await confirmDiscard())) return;
          ctx.setQuery({ q: searchEl.value.trim(), id: '', new: '' });
        }, 220);
        ctx.cleanup(() => applySearch.cancel());
        searchEl.addEventListener('input', applySearch);
      }

      ctx.on('click', '[data-filter]', (e, b) => { ctx.setQuery({ kind: b.dataset.filter, id: '', new: '' }); });
      ctx.on('click', '[data-new]', (e, b) => { ctx.setQuery({ new: b.dataset.new, id: '' }); });
      ctx.on('click', '[data-set-kind]', async (e, b) => {
        const nextKind = b.dataset.setKind;
        if (!curId) {
          if (!(await confirmDiscard())) return;
          ctx.setQuery({ new: nextKind });
          return;
        }
        TA.store.update((s) => N().update(s, curId, { kind: nextKind }));
        TA.ui.toast(nextKind === 'journal' ? 'Đã chuyển sang Nhật ký viết' : 'Đã chuyển sang Ghi chú');
      });

      const bodyEl = form.elements.body;
      const previewEl = form.querySelector('[data-note-preview]');
      const wcEl = form.querySelector('[data-note-wc]');
      const hitEl = form.querySelector('[data-note-hit-count]');

      const syncLive = ({ animate = true } = {}) => {
        if (!bodyEl) return;
        const text = bodyEl.value;
        if (wcEl) wcEl.textContent = `${N().wordCount(text)} từ`;
        const used = new Set(N().matchUsedWords(text, currentTargets).map((w) => w.toLowerCase()));
        form.querySelectorAll('[data-note-target]').forEach((chip) => {
          const w = (chip.dataset.noteTarget || '').toLowerCase();
          const wasUsed = chip.classList.contains('is-used');
          const nowUsed = used.has(w);
          chip.classList.toggle('is-used', nowUsed);
          const svg = chip.querySelector('svg');
          if (svg && wasUsed !== nowUsed) svg.outerHTML = String(TA.icon(nowUsed ? 'check' : 'plus', { size: 12 }));
          if (!wasUsed && nowUsed && animate && TA.motion) TA.motion.pulse(chip);
        });
        if (hitEl) hitEl.textContent = `(Đã dùng ${used.size}/${currentTargets.length})`;
      };

      form.addEventListener('input', (e) => {
        if (e.target && e.target.closest('input, textarea')) setDirty(true);
        if (e.target === bodyEl) syncLive({ animate: true });
      });

      ctx.on('click', '[data-view-mode]', (e, b) => {
        const read = b.dataset.viewMode === 'read';
        form.querySelectorAll('[data-view-mode]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        if (read && previewEl) previewEl.innerHTML = String(TA.markdown.render(bodyEl.value));
        bodyEl.hidden = read;
        if (previewEl) previewEl.hidden = !read;
        if (!read) bodyEl.focus();
      });
      if (previewEl) previewEl.addEventListener('dblclick', () => form.querySelector('[data-view-mode="write"]')?.click());

      ctx.on('click', '[data-next-prompt]', () => {
        promptOffset += 1;
        const next = N().dailyPrompt(form.elements.date.value || U.todayISO(), promptOffset);
        const qEl = form.querySelector('[data-prompt-text]');
        const tipEl = form.querySelector('[data-prompt-tip]');
        if (qEl) qEl.textContent = next.prompt;
        if (tipEl) tipEl.textContent = next.tip;
        if (form.elements.prompt) form.elements.prompt.value = next.prompt;
        setDirty(true);
      });

      ctx.on('click', '[data-refresh-targets]', () => {
        const box = form.querySelector('[data-targets-box]');
        if (!box) return;
        const state = TA.store.get();
        let next = N().suggestWords(state, { today: U.todayISO(), limit: 5, exclude: currentTargets });
        if (!next.length) next = N().suggestWords(state, { today: U.todayISO(), limit: 5 });
        currentTargets = next.map((x) => x.word);
        box.innerHTML = String(next.length
          ? html`${next.map((t) => html`<button type="button" class="chip note-target" data-note-target="${t.word}" title="${t.meaning ? `${t.word}: ${t.meaning} (bấm để chèn)` : 'Bấm để chèn vào bài viết'}" lang="en">${TA.icon('plus', { size: 12 })}${t.word}</button>`)}`
          : html`<span class="xs muted">Thêm vài từ vào <a href="#/vocab">Sổ từ vựng</a> để nhận gợi ý từ cần ôn khi viết.</span>`);
        syncLive({ animate: false });
        setDirty(true);
      });

      ctx.on('click', '[data-note-target]', (e, b) => {
        const w = b.dataset.noteTarget;
        if (!w || !bodyEl) return;
        const start = bodyEl.selectionStart ?? bodyEl.value.length;
        const end = bodyEl.selectionEnd ?? bodyEl.value.length;
        const before = bodyEl.value.slice(0, start);
        const after = bodyEl.value.slice(end);
        const lead = before && !/\s$/.test(before) ? ' ' : '';
        const trail = after && !/^\s/.test(after) ? ' ' : '';
        bodyEl.value = `${before}${lead}${w}${trail}${after}`;
        const caret = start + lead.length + w.length;
        bodyEl.focus();
        if (typeof bodyEl.setSelectionRange === 'function') bodyEl.setSelectionRange(caret, caret);
        setDirty(true);
        syncLive({ animate: true });
      });

      ctx.on('click', '[data-note-to-card]', () => {
        const start = bodyEl ? bodyEl.selectionStart : 0;
        const end = bodyEl ? bodyEl.selectionEnd : 0;
        const selected = bodyEl && end > start ? bodyEl.value.slice(start, end) : '';
        const word = N().cleanSelection(selected);
        if (!word) {
          TA.ui.toast('Bôi đen 1–4 từ tiếng Anh trong khung viết trước đã', { type: 'info' });
          bodyEl?.focus();
          return;
        }
        const sentence = N().extractSentence(bodyEl.value, word);
        TA.forms.vocab({ preset: { word, example: sentence }, date: form.elements.date.value || U.todayISO() });
      });

      ctx.on('click', '[data-pin]', (e, b) => {
        if (!curId) return;
        const cur = N().get(TA.store.get(), curId);
        if (!cur) return;
        const nextPinned = !cur.pinned;
        TA.store.update((s) => N().update(s, curId, { pinned: nextPinned }), { quiet: true });
        if (b && b.setAttribute) {
          b.setAttribute('aria-pressed', String(nextPinned));
          b.innerHTML = String(html`${TA.icon('flag', { size: 15 })}${nextPinned ? 'Bỏ ghim' : 'Ghim'}`);
        }
        TA.ui.toast(nextPinned ? 'Đã ghim lên đầu' : 'Đã bỏ ghim');
      });

      ctx.on('click', '[data-note-delete]', async () => {
        if (!curId) return;
        const ok = await TA.ui.confirm({ title: 'Xoá ghi chú này?', message: 'Nội dung đã viết sẽ bị xoá vĩnh viễn.', confirmLabel: 'Xoá', danger: true });
        if (!ok) return;
        setDirty(false);
        TA.store.update((s) => N().remove(s, curId));
        TA.ui.toast('Đã xoá');
        ctx.setQuery({ id: '', new: '' });
      });

      const save = () => {
        const data = {
          kind: form.dataset.noteKind === 'journal' ? 'journal' : 'note',
          date: form.elements.date.value || U.todayISO(),
          title: form.elements.title.value,
          tags: form.elements.tags.value,
          body: bodyEl.value,
          prompt: form.elements.prompt ? form.elements.prompt.value : '',
          targetWords: currentTargets,
        };
        if (!data.body.trim() && !data.title.trim()) {
          TA.ui.toast('Viết vài chữ trước khi lưu', { type: 'info' });
          bodyEl.focus();
          return;
        }
        let saved = null;
        setDirty(false);
        TA.store.update((s) => {
          saved = curId ? N().update(s, curId, data) : N().add(s, data);
        });
        TA.ui.toast(data.kind === 'journal' ? 'Đã lưu nhật ký' : 'Đã lưu ghi chú');
        if (!curId && saved) ctx.setQuery({ id: saved.id, new: '' });
      };

      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });

      const onKey = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          if (document.querySelector('.panel, dialog[open], .palette')) return;
          e.preventDefault();
          save();
        }
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    },
  });
})(window.TA);
