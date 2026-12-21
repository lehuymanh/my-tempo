/**
 * Cuốn vở Ghi chú & Nhật ký tiếng Anh liên kết từ vựng FSRS.
 * URL: #/notes?id=&new=journal|note&kind=all|lesson|journal|vocab|pinned&q=&word=&tags=&paper=
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const N = () => TA.notes;

  TA.registry.command({ id: 'new-journal', label: 'Nhật ký tiếng Anh', icon: 'pen', group: 'Tạo mới', keywords: 'viet nhat ky tieng anh writing journal', run: () => TA.router.navigate('/notes?new=journal') });
  TA.registry.command({ id: 'new-note', label: 'Ghi chú nhanh', icon: 'file', group: 'Tạo mới', keywords: 'ghi chu note', run: () => TA.router.navigate('/notes?new=note') });

  const TABS = [
    { id: 'all', label: 'Tất cả', icon: 'book' },
    { id: 'lesson', label: 'Ghi chú bài học', icon: 'file' },
    { id: 'journal', label: 'Nhật ký viết', icon: 'pen' },
    { id: 'vocab', label: 'Ghi chú từ vựng', icon: 'cards' },
    { id: 'pinned', label: 'Đã ghim', icon: 'flag' },
  ];

  const PAPERS = [
    { id: 'lined', label: 'Kẻ ngang' },
    { id: 'dot', label: 'Chấm bi' },
    { id: 'cornell', label: 'Cornell' },
    { id: 'plain', label: 'Trơn' },
  ];

  function previewSnippet(text) {
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' [Sơ đồ] ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [Ảnh] ')
      .replace(/[#*`>=_~-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return clean.length > 100 ? `${clean.slice(0, 97)}…` : clean;
  }

  function noteBadge(item) {
    if (item.kind === 'journal') return { cls: 'chip--accent', label: 'Nhật ký' };
    if (N().isVocabNote && N().isVocabNote(item)) return { cls: 'chip--info', label: 'Từ vựng' };
    return { cls: 'chip--outline', label: 'Bài học' };
  }

  function normalizeTab(raw) {
    const k = String(raw || '').toLowerCase();
    if (k === 'note') return 'lesson';
    if (['all', 'lesson', 'journal', 'vocab', 'pinned'].includes(k)) return k;
    return 'all';
  }

  function countTabs(all) {
    const counts = { all: all.length, lesson: 0, journal: 0, vocab: 0, pinned: 0 };
    for (const n of all) {
      if (n.pinned) counts.pinned += 1;
      if (n.kind === 'journal') counts.journal += 1;
      else if (N().isVocabNote && N().isVocabNote(n)) counts.vocab += 1;
      else counts.lesson += 1;
    }
    return counts;
  }

  function buildMindmapTemplate(rootText, branches) {
    const root = String(rootText || '').replace(/[()[\]{}]/g, '').trim() || 'Chủ đề TOEIC';
    const items = (branches || []).map((b) => String(b || '').trim()).filter(Boolean);
    const lines = ['```mermaid', 'mindmap', `  root((${root}))`];
    for (const br of (items.length ? items : ['Ý chính 1', 'Ý chính 2', 'Mẹo nhớ'])) {
      lines.push(`    ${br}`);
    }
    lines.push('```');
    return lines.join('\n');
  }

  function insertAtCursor(el, text, { wrapBefore = '', wrapAfter = '', placeholder = '' } = {}) {
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const selected = el.value.slice(start, end);
    let ins;
    let selStart;
    let selEnd;
    if (wrapBefore || wrapAfter) {
      const inner = selected || placeholder;
      ins = `${wrapBefore}${inner}${wrapAfter}`;
      selStart = start + wrapBefore.length;
      selEnd = selStart + inner.length;
    } else {
      const before = el.value.slice(0, start);
      const lead = before && text.startsWith('\n') && before.endsWith('\n') ? '' : '';
      ins = `${lead}${text}`;
      selStart = start + ins.length;
      selEnd = selStart;
    }
    el.value = el.value.slice(0, start) + ins + el.value.slice(end);
    el.focus();
    if (typeof el.setSelectionRange === 'function') el.setSelectionRange(selStart, selEnd);
  }

  TA.registry.page({
    id: 'notes', path: '/notes', title: 'Ghi chú',
    nav: { section: 'kho', label: 'Ghi chú', icon: 'file', order: 35, keywords: 'ghi chu nhat ky tieng anh journal markdown cuon vo mermaid',
      badge: (state) => (state.notes || []).length, badgeTone: 'neutral' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const q = ctx.query.q || '';
      const tab = normalizeTab(ctx.query.kind);
      const presetWord = String(ctx.query.word || '').trim();
      const modeNew = ctx.query.new === 'journal' ? 'journal' : ctx.query.new === 'note' ? 'note' : '';
      const all = N().sorted(state);
      const tabCounts = countTabs(all);
      const searched = N().search(all, q);
      const list = N().filterByTab ? N().filterByTab(searched, tab) : searched;

      const sel = !modeNew && ctx.query.id ? all.find((x) => x.id === ctx.query.id) : (!modeNew ? list[0] || null : null);
      const isNew = !!modeNew || !sel;
      const kind = modeNew || (sel ? sel.kind : (tab === 'journal' ? 'journal' : 'note'));
      const paper = N().cleanPaper
        ? N().cleanPaper(sel ? sel.paper : (ctx.query.paper || (tab === 'vocab' ? 'cornell' : 'lined')))
        : 'lined';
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

      const defaultTitle = sel ? sel.title : (presetWord || '');
      const defaultTags = sel
        ? (sel.tags || []).join(', ')
        : (ctx.query.tags || (tab === 'vocab' || presetWord ? 'từ vựng' : ''));
      const matchedVocab = presetWord
        ? state.vocab.find((v) => U.fold(v.word) === U.fold(presetWord))
        : null;
      const defaultBody = sel
        ? sel.body
        : (matchedVocab
          ? `## ${matchedVocab.word}${matchedVocab.ipa ? ` ${matchedVocab.ipa}` : ''}\n- **Nghĩa:** ${matchedVocab.meaning || ''}\n${matchedVocab.collocations ? `- **Cụm từ:** ${matchedVocab.collocations}\n` : ''}${matchedVocab.example ? `- **Ví dụ:** ${matchedVocab.example}\n` : ''}${matchedVocab.note ? `- **Mẹo nhớ / Bẫy:** ${matchedVocab.note}\n` : ''}\n- [ ] Tự đặt 1 câu mới với "${matchedVocab.word}"`
          : '');

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Ghi chú</h1>
            <p class="page-lede">Cuốn vở cá nhân hỗ trợ 4 kiểu giấy, dán ảnh bài giảng nhanh, sơ đồ Mermaid offline và nhật ký từ vựng FSRS.</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn" data-new="note">${TA.icon('plus')}Trang mới</button>
            <button type="button" class="btn btn--primary" data-new="journal">${TA.icon('pen')}Viết nhật ký</button>
          </div>
        </header>

        <div class="notebook-tabs" role="tablist" aria-label="Phân loại cuốn vở">
          ${TABS.map((t) => html`
            <button type="button" role="tab" class="notebook-tab${tab === t.id ? ' is-active' : ''}" data-filter="${t.id}" aria-selected="${tab === t.id}" aria-pressed="${tab === t.id}">
              ${TA.icon(t.icon, { size: 14 })}
              <span>${t.label}</span>
              <span class="notebook-tab__count num">${tabCounts[t.id] || 0}</span>
            </button>
          `)}
        </div>

        <div class="notebook">
          <div class="notebook__spine" aria-hidden="true">
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
            <span class="notebook__ring"></span>
          </div>

          <div class="notes-layout notebook__spread">
            <aside class="stack notes-side" aria-label="Mục lục cuốn vở">
              <label class="input-group"><span class="sr-only">Tìm ghi chú</span>${TA.icon('search')}
                <input id="notes-search" class="input input--sm" type="search" value="${q}" placeholder="Tìm tiêu đề, nội dung, thẻ…" autocomplete="off"></label>

              <div class="notes-toc">
                <div class="notes-toc__head">
                  <h2 class="xs muted" style="font-weight:600;text-transform:uppercase;letter-spacing:0.04em">Mục lục (${list.length})</h2>
                </div>
                ${list.length ? html`<div class="notes-list">${list.map((item) => {
                  const active = !isNew && sel && sel.id === item.id;
                  const tgtN = (item.targetWords || []).length;
                  const hitN = (item.usedWords || []).length;
                  const badge = noteBadge(item);
                  return html`<a class="note-item${active ? ' is-active' : ''}" href="#/notes?id=${item.id}${q ? `&q=${encodeURIComponent(q)}` : ''}${tab !== 'all' ? `&kind=${tab}` : ''}"${active ? TA.h.raw(' aria-current="page"') : ''}>
                    <div class="note-item__top">
                      <span class="chip ${badge.cls}">${badge.label}</span>
                      <span class="xs muted">${U.relativeDay(item.date, today)}</span>
                      ${item.pinned ? html`<span class="xs muted" title="Đã ghim">${TA.icon('flag', { size: 12 })}</span>` : ''}
                    </div>
                    <div class="note-item__title">${item.title || (item.kind === 'journal' ? `Nhật ký ${U.fmtDate(item.date, 'short')}` : 'Trang chưa đặt tiêu đề')}</div>
                    ${item.body ? html`<div class="note-item__snip">${previewSnippet(item.body)}</div>` : ''}
                    <div class="note-item__meta xs muted">
                      <span>${item.wordCount || 0} từ</span>
                      ${item.kind === 'journal' && tgtN ? html`<span>· ${hitN}/${tgtN} từ FSRS</span>` : ''}
                      ${item.ref && item.ref.label ? html`<span class="note-item__ref truncate">· ${TA.icon('link', { size: 11 })}${item.ref.label}</span>` : ''}
                    </div>
                  </a>`;
                })}</div>` : V.empty({ icon: 'pen', title: all.length ? 'Chưa có trang nào trong mục này' : 'Cuốn vở còn trống', text: all.length ? 'Thử chuyển thẻ phân loại hoặc xoá từ tìm kiếm.' : 'Hãy viết ghi chú bài học đầu tiên hoặc nhật ký 5 phút.' })}
              </div>

              ${cornell.length ? html`<details class="note-cornell"${!all.length ? ' open' : ''}>
                <summary class="small" style="font-weight:600;cursor:pointer">Ghi chú Cornell từ buổi học (${cornell.length})</summary>
                <div class="stack-sm" style="margin-top:8px">${cornell.map((s) => html`
                  <a class="list-item" href="#/session/${s.id}?tab=notes" style="padding:8px 4px">
                    <div class="list-item__main">
                      <div class="small truncate" style="font-weight:500">${TA.sessions.label(state, s)}</div>
                      <div class="xs muted">${U.fmtDate(s.date, 'short')}</div>
                    </div>
                    ${TA.icon('arrow-right', { size: 15 })}
                  </a>`)}</div>
              </details>` : ''}
            </aside>

            <section class="note-editor note-page" data-paper="${paper}" aria-label="${isNew ? 'Tạo trang mới' : 'Chỉnh sửa trang'}">
              <form id="note-form" class="stack" novalidate data-note-id="${sel ? sel.id : ''}" data-note-kind="${kind}" data-note-paper="${paper}">
                <div class="note-head-bar">
                  <div class="segmented" role="group" aria-label="Loại trang">
                    <button type="button" data-set-kind="note" aria-pressed="${kind !== 'journal'}">${TA.icon('file', { size: 14 })}Ghi chú</button>
                    <button type="button" data-set-kind="journal" aria-pressed="${kind === 'journal'}">${TA.icon('pen', { size: 14 })}Nhật ký</button>
                  </div>

                  <div class="note-paper-pick" role="group" aria-label="Kiểu giấy vở">
                    ${PAPERS.map((p) => html`<button type="button" class="note-paper-btn${paper === p.id ? ' is-active' : ''}" data-set-paper="${p.id}" aria-pressed="${paper === p.id}" title="Giấy ${p.label}">${p.label}</button>`)}
                  </div>

                  ${!isNew ? html`<button type="button" class="btn btn--sm btn--ghost" data-pin aria-pressed="${!!sel.pinned}">${TA.icon('flag', { size: 15 })}${sel.pinned ? 'Bỏ ghim' : 'Ghim'}</button>` : ''}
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

                <div class="note-title-block">
                  <label class="sr-only" for="note-title">Tiêu đề</label>
                  <input id="note-title" class="note-title-input" name="title" value="${defaultTitle}" placeholder="${kind === 'journal' ? 'vd. A busy day at the office' : 'Tiêu đề trang vở…'}">
                  <div class="note-meta-grid">
                    <label class="field">
                      <span class="field__label">Ngày ghi</span>
                      <input class="input input--sm" type="date" name="date" value="${date}">
                    </label>
                    <label class="field">
                      <span class="field__label">Thẻ (cách nhau dấu phẩy)</span>
                      <input class="input input--sm" name="tags" value="${defaultTags}" placeholder="vd. part5, ngữ pháp, từ vựng">
                    </label>
                  </div>
                </div>

                <div class="note-toolbar" role="toolbar" aria-label="Công cụ định dạng trang vở">
                  <div class="note-toolbar__tools">
                    <button type="button" class="note-tool" data-md-fmt="bold" title="Đậm (**chữ**)" aria-label="Đậm"><b>B</b></button>
                    <button type="button" class="note-tool" data-md-fmt="italic" title="Nghiêng (*chữ*)" aria-label="Nghiêng"><i>I</i></button>
                    <button type="button" class="note-tool" data-md-fmt="mark" title="Highlight (==chữ==)" aria-label="Tô sáng"><mark>H</mark></button>
                    <span class="note-toolbar__sep" aria-hidden="true"></span>
                    <button type="button" class="note-tool" data-md-fmt="list" title="Danh sách gạch đầu dòng" aria-label="Danh sách">${TA.icon('list', { size: 15 })}</button>
                    <button type="button" class="note-tool" data-md-fmt="check" title="Checklist (- [ ])" aria-label="Checklist">${TA.icon('check', { size: 15 })}</button>
                    <span class="note-toolbar__sep" aria-hidden="true"></span>
                    <label class="note-tool" title="Chèn ảnh (cũng có thể Ctrl+V hoặc kéo thả)" aria-label="Chèn ảnh">
                      ${TA.icon('image', { size: 15 })}
                      <span class="note-tool__lbl">Chèn ảnh</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-note-img-input>
                    </label>
                    <button type="button" class="note-tool" data-mm-toggle aria-expanded="false" title="Chèn sơ đồ tư duy Mermaid" aria-label="Chèn Mind map">
                      ${TA.icon('layers', { size: 15 })}
                      <span class="note-tool__lbl">Mind map</span>
                    </button>
                  </div>

                  <div class="segmented note-toolbar__modes" role="group" aria-label="Chế độ xem">
                    <button type="button" data-view-mode="write" aria-pressed="true">Viết</button>
                    <button type="button" data-view-mode="split" aria-pressed="false">Song song</button>
                    <button type="button" data-view-mode="read" aria-pressed="false">Đọc</button>
                  </div>
                </div>

                <div class="note-mm-builder" data-mm-builder hidden>
                  <div class="note-mm-builder__head">
                    <span class="small" style="font-weight:600">Tạo nhanh sơ đồ tư duy (Mind map offline)</span>
                    <button type="button" class="btn btn--ghost btn--sm" data-mm-close aria-label="Đóng">${TA.icon('x', { size: 14 })}</button>
                  </div>
                  <div class="note-mm-grid">
                    <label class="field">
                      <span class="field__label">Chủ đề trung tâm</span>
                      <input class="input input--sm" type="text" data-mm-root placeholder="vd. Thì trong TOEIC">
                    </label>
                    <label class="field">
                      <span class="field__label">Các nhánh (mỗi dòng 1 nhánh)</span>
                      <textarea class="input input--sm" rows="3" data-mm-branches placeholder="Hiện tại đơn&#10;Quá khứ đơn&#10;Hiện tại hoàn thành"></textarea>
                    </label>
                  </div>
                  <div class="row-wrap" style="justify-content:flex-end;gap:8px">
                    <button type="button" class="btn btn--sm" data-mm-add-branch>${TA.icon('plus', { size: 14 })}Thêm nhánh</button>
                    <button type="button" class="btn btn--primary btn--sm" data-mm-insert>${TA.icon('check', { size: 14 })}Chèn sơ đồ vào trang</button>
                  </div>
                </div>

                <div class="note-workspace" data-workspace-mode="write" data-note-drop>
                  <div class="note-pane note-pane--write">
                    <div class="note-pane__meta">
                      <label class="xs muted" for="note-body">${kind === 'journal' ? 'Bài viết tiếng Anh (dán Ctrl+V hoặc kéo thả ảnh)' : 'Nội dung Markdown (dán Ctrl+V hoặc kéo thả ảnh slide)'}</label>
                      <div class="row-wrap" style="gap:10px">
                        <span class="xs note-save-hint" data-note-dirty hidden>Chưa lưu</span>
                        <span class="xs muted num" data-note-wc>${sel ? sel.wordCount || 0 : 0} từ</span>
                      </div>
                    </div>
                    <textarea id="note-body" name="body" class="writing note-body" rows="12"${kind === 'journal' ? TA.h.raw(' lang="en"') : ''} placeholder="${kind === 'journal' ? 'Write 3–6 English sentences here. Try weaving in your FSRS target words above…' : 'Viết ghi chú bằng chữ thường hoặc Markdown (**đậm**, ==tô sáng==, - [ ] checklist, ```mermaid…)…'}">${defaultBody}</textarea>
                  </div>
                  <div class="note-pane note-pane--read" data-note-preview-wrap hidden>
                    <div class="note-pane__meta"><span class="xs muted">Xem trước trang vở</span></div>
                    <div class="prose note-preview" data-note-preview>${TA.markdown.render(defaultBody)}</div>
                  </div>
                </div>

                <div class="note-foot row-wrap" style="justify-content:space-between">
                  <div class="row-wrap">
                    <button type="button" class="btn btn--sm" data-note-to-card>${TA.icon('plus')}Lưu chữ đang chọn thành thẻ</button>
                    ${!isNew ? html`<button type="button" class="btn btn--danger btn--sm" data-note-delete>${TA.icon('trash')}Xoá</button>` : ''}
                  </div>
                  <button type="submit" class="btn btn--primary" data-note-save>${TA.icon('check')}Lưu <kbd style="margin-left:6px">Ctrl S</kbd></button>
                </div>
              </form>
            </section>
          </div>
        </div>
      `;
    },
    mount(root, ctx) {
      const form = root.querySelector('#note-form');
      if (!form) return;
      const pageEl = root.querySelector('.note-page');
      const wsEl = root.querySelector('.note-workspace');
      const bodyEl = form.elements.body;
      const previewWrap = form.querySelector('[data-note-preview-wrap]');
      const previewEl = form.querySelector('[data-note-preview]');
      const dirtyEl = root.querySelector('[data-note-dirty]');
      const wcEl = form.querySelector('[data-note-wc]');
      const hitEl = form.querySelector('[data-note-hit-count]');
      const mmBox = form.querySelector('[data-mm-builder]');
      const mmToggle = form.querySelector('[data-mm-toggle]');

      let dirty = false;
      let viewMode = 'write';
      let promptOffset = 0;
      const curId = form.dataset.noteId || '';
      let currentTargets = [...root.querySelectorAll('[data-note-target]')].map((b) => b.dataset.noteTarget);

      const setDirty = (v) => { dirty = !!v; if (dirtyEl) dirtyEl.hidden = !dirty; };

      const refreshPreview = () => {
        if (!previewEl || !bodyEl) return;
        previewEl.innerHTML = String(TA.markdown.render(bodyEl.value));
        if (TA.media && TA.media.hydrate) TA.media.hydrate(previewEl);
      };

      const applyViewMode = (mode) => {
        viewMode = ['write', 'split', 'read'].includes(mode) ? mode : 'write';
        if (wsEl) wsEl.dataset.workspaceMode = viewMode;
        form.querySelectorAll('[data-view-mode]').forEach((x) => {
          x.setAttribute('aria-pressed', String(x.dataset.viewMode === viewMode));
        });
        const writePane = wsEl?.querySelector('.note-pane--write');
        if (writePane) writePane.hidden = viewMode === 'read';
        if (previewWrap) previewWrap.hidden = viewMode === 'write';
        if (viewMode !== 'write') refreshPreview();
        if (viewMode === 'write' && bodyEl) bodyEl.focus();
      };

      // keepDom: chữ đang gõ chỉ nằm trong ô, nên đổi ghi chú, lọc, tìm (cùng trang, khác query) cũng hỏi trước
      ctx.guard(() => (dirty ? {
        title: 'Chưa lưu nội dung',
        message: 'Bạn có thay đổi chưa lưu trong ghi chú/nhật ký. Rời trang mà không lưu?',
        confirmLabel: 'Rời trang',
      } : false), { keepDom: true });
      const saveFirst = () => {
        if (!dirty) return false;
        TA.ui.toast('Lưu nội dung đang viết trước đã', { type: 'info' });
        return true;
      };

      const searchEl = root.querySelector('#notes-search');
      if (searchEl) {
        const applySearch = U.debounce(() => { ctx.setQuery({ q: searchEl.value.trim(), id: '', new: '', word: '' }); }, 220);
        ctx.cleanup(() => applySearch.cancel());
        searchEl.addEventListener('input', applySearch);
      }

      ctx.on('click', '[data-filter]', (e, b) => {
        const nextTab = b.dataset.filter;
        ctx.setQuery({ kind: nextTab === 'all' ? '' : nextTab, id: '', new: '', word: '' });
      });
      ctx.on('click', '[data-new]', (e, b) => { ctx.setQuery({ new: b.dataset.new, id: '', word: '' }); });
      ctx.on('click', '[data-set-kind]', (e, b) => {
        const nextKind = b.dataset.setKind;
        if (!curId) { ctx.setQuery({ new: nextKind }); return; }
        if (saveFirst()) return;
        TA.store.update((s) => N().update(s, curId, { kind: nextKind }));
        TA.ui.toast(nextKind === 'journal' ? 'Đã chuyển sang Nhật ký tiếng Anh' : 'Đã chuyển sang Ghi chú');
      });

      ctx.on('click', '[data-set-paper]', (e, b) => {
        const nextPaper = N().cleanPaper ? N().cleanPaper(b.dataset.setPaper) : b.dataset.setPaper;
        form.dataset.notePaper = nextPaper;
        if (pageEl) pageEl.dataset.paper = nextPaper;
        form.querySelectorAll('[data-set-paper]').forEach((x) => {
          const on = x.dataset.setPaper === nextPaper;
          x.classList.toggle('is-active', on);
          x.setAttribute('aria-pressed', String(on));
        });
        if (curId) {
          TA.store.update((s) => N().update(s, curId, { paper: nextPaper }), { quiet: true });
        } else {
          setDirty(true);
        }
      });

      const syncPreviewDebounced = U.debounce(() => {
        if (viewMode === 'split') refreshPreview();
      }, 140);
      ctx.cleanup(() => syncPreviewDebounced.cancel());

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
        if (viewMode === 'split') syncPreviewDebounced();
      };

      form.addEventListener('input', (e) => {
        const inMm = !!(mmBox && typeof mmBox.contains === 'function' && e.target && mmBox.contains(e.target));
        if (e.target && e.target.closest && e.target.closest('input, textarea') && !inMm) setDirty(true);
        if (e.target === bodyEl) syncLive({ animate: true });
      });

      ctx.on('click', '[data-view-mode]', (e, b) => applyViewMode(b.dataset.viewMode));
      if (previewEl) {
        previewEl.addEventListener('dblclick', (e) => {
          if (e.target && e.target.closest('.note-img, details, summary, a, button')) return;
          applyViewMode('write');
        });
      }

      // Thanh công cụ Markdown
      ctx.on('click', '[data-md-fmt]', (e, b) => {
        const fmt = b.dataset.mdFmt;
        if (!bodyEl) return;
        if (fmt === 'bold') insertAtCursor(bodyEl, '', { wrapBefore: '**', wrapAfter: '**', placeholder: 'chữ đậm' });
        else if (fmt === 'italic') insertAtCursor(bodyEl, '', { wrapBefore: '*', wrapAfter: '*', placeholder: 'chữ nghiêng' });
        else if (fmt === 'mark') insertAtCursor(bodyEl, '', { wrapBefore: '==', wrapAfter: '==', placeholder: 'ý quan trọng' });
        else if (fmt === 'list') insertAtCursor(bodyEl, `${bodyEl.value && !bodyEl.value.endsWith('\n') ? '\n' : ''}- Ý chính`);
        else if (fmt === 'check') insertAtCursor(bodyEl, `${bodyEl.value && !bodyEl.value.endsWith('\n') ? '\n' : ''}- [ ] Việc cần ôn`);
        setDirty(true);
        syncLive({ animate: false });
      });

      // Dán ảnh Ctrl+V, kéo thả hoặc bấm nút Chèn ảnh
      let uploadingImg = false;
      const insertNoteImage = async (file) => {
        if (uploadingImg || !bodyEl) return;
        if (!TA.media || !TA.media.putNoteImage) {
          TA.ui.toast('Chưa sẵn sàng lưu ảnh.', { type: 'error' });
          return;
        }
        uploadingImg = true;
        try {
          const meta = await TA.media.putNoteImage(file);
          const prefix = bodyEl.value && !/\n$/.test(bodyEl.value.slice(0, bodyEl.selectionStart ?? bodyEl.value.length)) ? '\n' : '';
          insertAtCursor(bodyEl, `${prefix}![ảnh ghi chú](nhip-file://${meta.id})\n`);
          setDirty(true);
          syncLive({ animate: false });
          if (viewMode === 'split' || viewMode === 'read') refreshPreview();
          TA.ui.toast('Đã chèn ảnh vào trang vở');
        } catch (err) {
          TA.ui.toast(err.message || 'Không chèn được ảnh', { type: 'error' });
        } finally {
          uploadingImg = false;
        }
      };
      if (TA.media && TA.media.bindPicker) {
        const offPick = TA.media.bindPicker({
          scope: form,
          zone: form.querySelector('[data-note-drop]'),
          input: form.querySelector('[data-note-img-input]'),
          onFile: insertNoteImage,
        });
        ctx.cleanup(() => offPick && offPick());
      }

      // Trình tạo nhanh Mind map Mermaid
      const closeMm = () => {
        if (mmBox) mmBox.hidden = true;
        if (mmToggle) mmToggle.setAttribute('aria-expanded', 'false');
      };
      ctx.on('click', '[data-mm-toggle]', () => {
        if (!mmBox) return;
        const willOpen = mmBox.hidden;
        mmBox.hidden = !willOpen;
        if (mmToggle) mmToggle.setAttribute('aria-expanded', String(willOpen));
        if (willOpen) mmBox.querySelector('[data-mm-root]')?.focus();
      });
      ctx.on('click', '[data-mm-close]', closeMm);
      ctx.on('click', '[data-mm-add-branch]', () => {
        const brEl = mmBox?.querySelector('[data-mm-branches]');
        if (!brEl) return;
        const idx = brEl.value.split('\n').filter((x) => x.trim()).length + 1;
        brEl.value = `${brEl.value.trim() ? `${brEl.value.trim()}\n` : ''}Nhánh ${idx}`;
        brEl.focus();
      });
      ctx.on('click', '[data-mm-insert]', () => {
        const rootTxt = mmBox?.querySelector('[data-mm-root]')?.value || form.elements.title?.value || 'Chủ đề';
        const brLines = (mmBox?.querySelector('[data-mm-branches]')?.value || '').split('\n');
        const snippet = buildMindmapTemplate(rootTxt, brLines);
        const prefix = bodyEl.value && !/\n\n$/.test(bodyEl.value.slice(0, bodyEl.selectionStart ?? bodyEl.value.length)) ? '\n\n' : '';
        insertAtCursor(bodyEl, `${prefix}${snippet}\n`);
        closeMm();
        setDirty(true);
        syncLive({ animate: false });
        if (viewMode === 'write') applyViewMode('split');
        else refreshPreview();
      });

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
          : html`<span class="xs muted">Thêm vài từ vào <a href="#/vocab">Từ vựng</a> để nhận gợi ý từ cần ôn khi viết.</span>`);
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

      ctx.on('click', '[data-pin]', () => {
        if (!curId || saveFirst()) return;
        const cur = N().get(TA.store.get(), curId);
        if (!cur) return;
        TA.store.update((s) => N().update(s, curId, { pinned: !cur.pinned }));
        TA.ui.toast(cur.pinned ? 'Đã bỏ ghim' : 'Đã ghim lên đầu');
      });

      ctx.on('click', '[data-note-delete]', async () => {
        if (!curId) return;
        const ok = await TA.ui.confirm({ title: 'Xoá trang vở này?', message: 'Nội dung đã viết sẽ bị xoá vĩnh viễn.', confirmLabel: 'Xoá', danger: true });
        if (!ok) return;
        setDirty(false);
        TA.store.update((s) => N().remove(s, curId));
        TA.ui.toast('Đã xoá');
        ctx.setQuery({ id: '', new: '', word: '' });
      });

      const save = () => {
        const data = {
          kind: form.dataset.noteKind === 'journal' ? 'journal' : 'note',
          paper: N().cleanPaper ? N().cleanPaper(form.dataset.notePaper) : 'lined',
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
        TA.ui.toast(data.kind === 'journal' ? 'Đã lưu nhật ký' : 'Đã lưu trang vở');
        if (!curId && saved) ctx.setQuery({ id: saved.id, new: '', word: '' });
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

      // Nạp ảnh nhip-file:// trong vùng xem trước nếu có
      if (TA.media && TA.media.hydrate && previewEl) TA.media.hydrate(previewEl);
    },
  });
})(window.TA);
