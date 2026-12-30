/**
 * Ghi chép — Mục Ghi chép (kiểu Notion, nhóm theo ngày) & Trang Ghi chép (đọc/sửa, giấy vở, checklist tương tác).
 * URL: #/notes?id=&new=journal|note|1&kind=all|lesson|journal|vocab|pinned&part=&topic=&sort=&q=&word=&tags=&paper=
 */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;
  const U = TA.util;
  const V = TA.views;
  const N = () => TA.notes;

  TA.registry.command({ id: 'new-journal', label: 'Nhật ký tiếng Anh', icon: 'pen', group: 'Tạo mới', keywords: 'viet nhat ky tieng anh writing journal', run: () => TA.router.navigate('/notes?new=journal') });
  TA.registry.command({ id: 'new-note', label: 'Ghi chú nhanh', icon: 'file', group: 'Tạo mới', keywords: 'ghi chu ghi chep note', run: () => TA.router.navigate('/notes?new=note') });

  const TABS = [
    { id: 'all', label: 'Tất cả', icon: 'book' },
    { id: 'lesson', label: 'Bài học', icon: 'file' },
    { id: 'journal', label: 'Nhật ký', icon: 'pen' },
    { id: 'vocab', label: 'Từ vựng', icon: 'cards' },
    { id: 'pinned', label: 'Đã ghim', icon: 'flag' },
  ];

  const PAPERS = [
    { id: 'lined', label: 'Kẻ ngang' },
    { id: 'dot', label: 'Chấm bi' },
    { id: 'cornell', label: 'Cornell' },
    { id: 'plain', label: 'Trơn' },
  ];

  const SORTS = [
    { id: 'date-desc', label: 'Mới nhất' },
    { id: 'date-asc', label: 'Cũ nhất' },
    { id: 'updated-desc', label: 'Vừa sửa' },
    { id: 'title-asc', label: 'Tên A–Z' },
  ];

  const partOptions = () => (N().PART_OPTIONS || []);
  const partMap = () => Object.fromEntries(partOptions().map((p) => [p.id, p]));
  const paperLabel = (id) => (PAPERS.find((p) => p.id === id) || PAPERS[0]).label;

  function previewSnippet(text) {
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' [Sơ đồ] ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [Ảnh] ')
      .replace(/^\s*[-*+]\s+\[[ xX]\]\s+/gm, '☐ ')
      .replace(/[#*`>=_~]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return clean.length > 110 ? `${clean.slice(0, 107)}…` : clean;
  }

  function sourceBadge(item) {
    if (item.source === 'session') return { cls: 'chip--warn', label: 'Ghi chú buổi học', icon: 'book' };
    if (item.kind === 'journal') return { cls: 'chip--accent', label: 'Nhật ký', icon: 'pen' };
    if (N().isVocabNote && N().isVocabNote(item)) return { cls: 'chip--info', label: 'Từ vựng', icon: 'cards' };
    return { cls: 'chip--outline', label: 'Bài học', icon: 'file' };
  }

  function normalizeTab(raw) {
    const k = String(raw || '').toLowerCase();
    if (k === 'note') return 'lesson';
    if (['all', 'lesson', 'journal', 'vocab', 'pinned'].includes(k)) return k;
    return 'all';
  }

  function normalizeSort(raw) {
    const k = String(raw || '').toLowerCase();
    return SORTS.some((s) => s.id === k) ? k : 'date-desc';
  }

  function countTabs(entries) {
    const counts = { all: entries.length, lesson: 0, journal: 0, vocab: 0, pinned: 0 };
    for (const n of entries) {
      if (n.pinned) counts.pinned += 1;
      if (n.kind === 'journal') counts.journal += 1;
      else if (N().isVocabNote && N().isVocabNote(n)) counts.vocab += 1;
      else counts.lesson += 1;
    }
    return counts;
  }

  function filterQS(qState, extra = {}) {
    const merged = {
      kind: qState.kind && qState.kind !== 'all' ? qState.kind : '',
      part: qState.part && qState.part !== 'all' ? qState.part : '',
      topic: qState.topic && qState.topic !== 'all' ? qState.topic : '',
      sort: qState.sort && qState.sort !== 'date-desc' ? qState.sort : '',
      q: qState.q || '',
      ...extra,
    };
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) {
      if (v) sp.set(k, String(v));
    }
    const s = sp.toString();
    return s ? `?${s}` : '';
  }

  function groupHeading(iso, today) {
    if (!U.isISODate(iso)) return 'Chưa rõ ngày';
    const rel = U.relativeDay(iso, today);
    const full = U.fmtDate(iso, 'numeric');
    if (rel === 'Hôm nay' || rel === 'Hôm qua' || rel === 'Ngày mai') return `${rel} · ${full}`;
    return U.fmtDate(iso, 'long');
  }

  /** Ghi vào ô viết qua TA.textEdit để Ctrl Z còn lùi được; chưa có thì ghi thẳng. */
  function writeRange(el, start, end, text, opts) {
    if (TA.textEdit && TA.textEdit.replaceRange) return TA.textEdit.replaceRange(el, start, end, text, opts);
    el.value = el.value.slice(0, start) + text + el.value.slice(end);
    el.focus();
    const a = opts && opts.selStart != null ? opts.selStart : start + text.length;
    if (typeof el.setSelectionRange === 'function') el.setSelectionRange(a, opts && opts.selEnd != null ? opts.selEnd : a);
    return true;
  }

  /**
   * Chữ, ảnh, sơ đồ chèn vào: bọc (đậm, nghiêng, tô sáng) giữ chữ đang chọn;
   * không bọc thì chèn SAU đoạn đang chọn, không thay nó.
   */
  function insertAtCursor(el, text, { wrapBefore = '', wrapAfter = '', placeholder = '' } = {}) {
    if (!el) return;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    if (wrapBefore || wrapAfter) {
      const inner = el.value.slice(start, end) || placeholder;
      const selStart = start + wrapBefore.length;
      writeRange(el, start, end, `${wrapBefore}${inner}${wrapAfter}`, { selStart, selEnd: selStart + inner.length });
      return;
    }
    writeRange(el, end, end, text);
  }

  /**
   * H2, Danh sách, Checklist: thêm dấu đầu dòng vào từng dòng đang chọn (hoặc dòng có con trỏ), giữ nguyên chữ.
   * Dòng đã có dấu đó thì bấm lần nữa là bỏ dấu. Dòng trống thì chèn chữ mẫu và chọn sẵn để gõ đè.
   */
  function formatLines(el, prefix, placeholder) {
    if (!el) return;
    const v = el.value;
    const start = el.selectionStart ?? v.length;
    let end = el.selectionEnd ?? v.length;
    if (end > start && v[end - 1] === '\n') end -= 1;   // chọn trọn dòng kể cả dấu xuống dòng: không tính dòng kế tiếp
    const from = v.lastIndexOf('\n', start - 1) + 1;
    const nl = v.indexOf('\n', end);
    const to = nl === -1 ? v.length : nl;
    const lines = v.slice(from, to).split('\n');
    const filled = lines.filter((l) => l.trim());
    if (!filled.length) {
      const ph = `${prefix}${placeholder}`;
      writeRange(el, from, from + lines[0].length, ph, { selStart: from + prefix.length, selEnd: from + ph.length });
      return;
    }
    const removing = filled.every((l) => l.startsWith(prefix));
    const out = lines.map((l) => {
      if (!l.trim()) return l;
      return removing ? l.slice(prefix.length) : prefix + l;
    }).join('\n');
    if (start === end) {
      const caret = Math.max(from, start + (removing ? -1 : 1) * prefix.length);
      writeRange(el, from, to, out, { selStart: caret, selEnd: caret });
    } else {
      writeRange(el, from, to, out, { selStart: from, selEnd: from + out.length });
    }
  }

  function autoSizeTextarea(el) {
    if (!el || !el.style) return;
    el.style.height = 'auto';
    if (el.scrollHeight) el.style.height = `${el.scrollHeight}px`;
  }

  function renderNoteRow(item, qState, today) {
    const badge = sourceBadge(item);
    const pm = partMap();
    const parts = Array.isArray(item.parts) ? item.parts : [];
    const chk = item.checklist || { done: 0, total: 0 };
    const tgtN = (item.targetWords || []).length;
    const hitN = (item.usedWords || []).length;
    const href = item.source === 'session'
      ? `#/session/${item.sessionId}?tab=notes`
      : `#/notes${filterQS(qState, { id: item.id })}`;
    const title = item.title || (item.kind === 'journal' ? `Nhật ký ${U.fmtDate(item.date, 'short')}` : 'Chưa đặt tiêu đề');
    const snip = previewSnippet(item.body);

    return html`<a class="note-row${item.pinned ? ' is-pinned' : ''}" href="${href}">
      <span class="note-row__icon" aria-hidden="true">${TA.icon(item.pinned ? 'flag' : badge.icon, { size: 15 })}</span>
      <div class="note-row__main">
        <div class="note-row__head">
          <span class="note-row__title">${title}</span>
        </div>
        ${snip ? html`<div class="note-row__snip">${snip}</div>` : ''}
      </div>
      <div class="note-row__meta">
        ${parts.map((id) => {
          const info = pm[id];
          return info ? html`<span class="note-part-badge" title="${info.label}">${info.short || info.label}</span>` : '';
        })}
        ${item.topic ? html`<span class="note-topic-badge">${item.topic}</span>` : ''}
        ${chk.total > 0 ? html`<span class="note-check-badge num${chk.done === chk.total ? ' is-complete' : ''}" title="Tiến độ checklist">${TA.icon('check', { size: 12 })}${chk.done}/${chk.total}</span>` : ''}
        ${item.kind === 'journal' && tgtN ? html`<span class="xs muted num">đã dùng ${hitN}/${tgtN} từ đang học</span>` : ''}
        <span class="note-row__wc xs muted num">${item.wordCount || 0} từ</span>
        <span class="chip ${badge.cls}">${badge.label}</span>
        ${item.source === 'session' ? html`<span class="xs muted" aria-hidden="true">${TA.icon('arrow-right', { size: 13 })}</span>` : ''}
      </div>
    </a>`;
  }

  function renderIndex(ctx) {
    const state = ctx.state;
    const today = U.todayISO();
    const tab = normalizeTab(ctx.query.kind);
    const part = String(ctx.query.part || '').trim();
    const topic = String(ctx.query.topic || '').trim();
    const sort = normalizeSort(ctx.query.sort);
    const q = String(ctx.query.q || '').trim();
    const qState = { kind: tab, part, topic, sort, q };

    const allEntries = N().unifiedEntries ? N().unifiedEntries(state) : N().sorted(state);
    const tabCounts = countTabs(allEntries);
    const allTopics = N().collectTopics ? N().collectTopics(allEntries) : [];
    const filtered = N().filterNotes
      ? N().filterNotes(allEntries, { tab, part, topic, q })
      : N().filterByTab(N().search(allEntries, q), tab);
    const sorted = N().sortNotes ? N().sortNotes(filtered, sort) : filtered;
    const hasFilters = tab !== 'all' || !!part || !!topic || !!q;

    const groups = [];
    if (sort === 'date-desc' || sort === 'date-asc') {
      const pinned = sorted.filter((e) => e.pinned);
      const rest = sorted.filter((e) => !e.pinned);
      if (pinned.length) groups.push({ key: 'pinned', label: 'Đã ghim', items: pinned });
      const byDate = new Map();
      for (const item of rest) {
        const key = item.date || 'unknown';
        if (!byDate.has(key)) byDate.set(key, []);
        byDate.get(key).push(item);
      }
      for (const [dateKey, items] of byDate.entries()) {
        groups.push({ key: dateKey, label: groupHeading(dateKey, today), items });
      }
    }

    // Chưa có ghi chép nào thì chỉ hiện khung trống với hai nút; có ghi chép rồi thì giữ tab ổn định.
    const isEmpty = allEntries.length === 0;
    if (isEmpty) {
      return html`
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Ghi chép</h1>
          <p class="page-lede">Mục ghi chép cá nhân, nhật ký tiếng Anh và ghi chú từ buổi học ở cùng một nơi.</p>
        </div>
      </header>
      <div class="notes-index">
        ${V.empty({
          icon: 'pen',
          title: 'Chưa có ghi chép nào',
          text: 'Viết ghi chép đầu tiên, hoặc một đoạn nhật ký tiếng Anh ngắn.',
          actions: html`<button type="button" class="btn" data-new="note">${TA.icon('plus')}Ghi chép mới</button>
            <button type="button" class="btn btn--primary" data-new="journal">${TA.icon('pen')}Nhật ký</button>`,
        })}
      </div>
    `;
    }

    return html`
      <header class="page-head">
        <div class="page-head__text">
          <h1 class="page-title">Ghi chép</h1>
          <p class="page-lede">Mục ghi chép cá nhân, nhật ký tiếng Anh và ghi chú từ buổi học ở cùng một nơi.</p>
        </div>
        <div class="page-actions">
          <span class="xs note-save-hint" data-note-dirty hidden>Chưa lưu</span>
          <button type="button" class="btn" data-new="note">${TA.icon('plus')}Ghi chép mới</button>
          <button type="button" class="btn btn--primary" data-new="journal">${TA.icon('pen')}Nhật ký</button>
        </div>
      </header>

      <div class="notes-index">
        <div class="notes-tabs" role="tablist" aria-label="Phân loại ghi chép">
          ${TABS.map((t) => html`
            <button type="button" role="tab" class="notes-tab${tab === t.id ? ' is-active' : ''}" data-filter="${t.id}" aria-selected="${tab === t.id}" aria-pressed="${tab === t.id}">
              ${TA.icon(t.icon, { size: 14 })}
              <span>${t.label}</span>
              <span class="notes-tab__count num">${tabCounts[t.id] || 0}</span>
            </button>
          `)}
        </div>

        <div class="notes-filter-bar">
          <label class="input-group notes-filter-bar__search">
            <span class="sr-only">Tìm ghi chép</span>
            ${TA.icon('search')}
            <input id="notes-search" class="input input--sm" type="search" value="${q}" placeholder="Tìm tiêu đề, nội dung, chủ đề…" autocomplete="off">
          </label>
          <div class="notes-filter-bar__selects">
            <label class="sr-only" for="notes-part-filter">Lọc theo Part</label>
            <select id="notes-part-filter" class="input input--sm" data-part-filter aria-label="Lọc theo Part">
              <option value="">Tất cả Part</option>
              ${partOptions().map((p) => html`<option value="${p.id}"${part === p.id ? TA.h.raw(' selected') : ''}>${p.label}</option>`)}
            </select>

            ${allTopics.length || topic ? html`<label class="sr-only" for="notes-topic-filter">Lọc theo chủ đề</label>
            <select id="notes-topic-filter" class="input input--sm" data-topic-filter aria-label="Lọc theo chủ đề">
              <option value="">Tất cả chủ đề</option>
              ${allTopics.map((t) => html`<option value="${t}"${topic && U.fold(topic) === U.fold(t) ? TA.h.raw(' selected') : ''}>${t}</option>`)}
            </select>` : ''}

            <label class="sr-only" for="notes-sort">Sắp xếp</label>
            <select id="notes-sort" class="input input--sm" data-sort aria-label="Sắp xếp">
              ${SORTS.map((s) => html`<option value="${s.id}"${sort === s.id ? TA.h.raw(' selected') : ''}>${s.label}</option>`)}
            </select>
          </div>
          ${hasFilters ? html`<button type="button" class="btn btn--ghost btn--sm" data-clear-filters>${TA.icon('x', { size: 13 })}Xoá lọc</button>` : ''}
        </div>

        ${sorted.length ? (groups.length ? html`
          <div class="notes-groups">
            ${groups.map((g) => html`
              <section class="notes-group">
                <h2 class="notes-group__head">
                  <span>${g.label}</span>
                  <span class="xs muted num">${g.items.length}</span>
                </h2>
                <div class="notes-group__list">
                  ${g.items.map((item) => renderNoteRow(item, qState, today))}
                </div>
              </section>
            `)}
          </div>
        ` : html`
          <div class="notes-group__list">
            ${sorted.map((item) => renderNoteRow(item, qState, today))}
          </div>
        `) : V.empty({
          icon: 'pen',
          title: allEntries.length ? 'Không tìm thấy ghi chép phù hợp' : 'Chưa có ghi chép nào',
          text: allEntries.length ? 'Thử đổi bộ lọc Part, chủ đề hoặc từ khoá tìm kiếm.' : 'Tạo trang ghi chép đầu tiên hoặc viết nhật ký tiếng Anh ngắn mỗi ngày.',
        })}
      </div>
    `;
  }

  let lastMode = null;   // { id, mode }: chế độ của ghi chép đang mở, giữ qua các lần vẽ lại; rời ghi chép thì quên

  function renderDetail(ctx) {
    const state = ctx.state;
    const today = U.todayISO();
    const tab = normalizeTab(ctx.query.kind);
    const qState = {
      kind: tab,
      part: String(ctx.query.part || '').trim(),
      topic: String(ctx.query.topic || '').trim(),
      sort: normalizeSort(ctx.query.sort),
      q: String(ctx.query.q || '').trim(),
    };
    const presetWord = String(ctx.query.word || '').trim();
    const modeNew = ctx.query.new === 'journal' ? 'journal' : (ctx.query.new === 'note' || ctx.query.new === '1') ? 'note' : '';
    const all = N().sorted(state);
    const sel = !modeNew && ctx.query.id ? all.find((x) => x.id === ctx.query.id) : null;

    if (!modeNew && ctx.query.id && !sel) {
      return html`
        <div class="note-detail-shell">
          <div class="note-detail-bar">
            <a class="btn btn--ghost btn--sm" href="#/notes${filterQS(qState)}" data-back-index>← Mục Ghi chép</a>
          </div>
          ${V.empty({ icon: 'file', title: 'Không tìm thấy trang ghi chép này', text: 'Ghi chép có thể đã bị xoá hoặc liên kết không còn hợp lệ.' })}
        </div>
      `;
    }

    const isNew = !!modeNew || !sel;
    const kind = modeNew || (sel ? sel.kind : (tab === 'journal' ? 'journal' : 'note'));
    const paper = N().cleanPaper
      ? N().cleanPaper(sel ? sel.paper : (ctx.query.paper || (tab === 'vocab' ? 'cornell' : 'lined')))
      : 'lined';
    const initialMode = isNew ? 'write' : lastMode && lastMode.id === sel.id ? lastMode.mode : 'read';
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

    const defaultTitle = sel ? sel.title : (presetWord || '');
    const defaultTags = sel
      ? (sel.tags || []).join(', ')
      : (ctx.query.tags || (tab === 'vocab' || presetWord ? 'từ vựng' : ''));
    const defaultParts = sel
      ? (N().cleanParts ? N().cleanParts(sel.parts) : [])
      : (qState.part && N().cleanParts ? N().cleanParts(qState.part) : []);
    const defaultTopic = sel ? (sel.topic || '') : (qState.topic || '');
    const matchedVocab = presetWord
      ? state.vocab.find((v) => U.fold(v.word) === U.fold(presetWord))
      : null;
    const defaultBody = sel
      ? sel.body
      : (matchedVocab
        ? `## ${matchedVocab.word}${matchedVocab.ipa ? ` ${matchedVocab.ipa}` : ''}\n- **Nghĩa:** ${matchedVocab.meaning || ''}\n${matchedVocab.collocations ? `- **Cụm từ:** ${matchedVocab.collocations}\n` : ''}${matchedVocab.example ? `- **Ví dụ:** ${matchedVocab.example}\n` : ''}${matchedVocab.note ? `- **Mẹo nhớ / Bẫy:** ${matchedVocab.note}\n` : ''}\n- [ ] Tự đặt 1 câu mới với "${matchedVocab.word}"`
        : '');

    const allEntries = N().unifiedEntries ? N().unifiedEntries(state) : all;
    const topicSuggestions = [...new Set([
      ...(N().TOPIC_SUGGESTIONS || []),
      ...(N().collectTopics ? N().collectTopics(allEntries) : []),
    ])];
    const chkStats = N().checklistStats ? N().checklistStats(defaultBody) : { done: 0, total: 0 };
    const pm = partMap();
    const backHref = `#/notes${filterQS(qState)}`;

    return html`
      <div class="note-detail-shell">
        <div class="note-detail-bar">
          <a class="btn btn--ghost btn--sm note-back-link" href="${backHref}" data-back-index>← Mục Ghi chép</a>
          <div class="note-detail-bar__right">
            <span class="xs note-save-hint" data-note-dirty hidden>Chưa lưu</span>
            <div class="segmented note-view-modes" role="group" aria-label="Chế độ xem">
              <button type="button" data-view-mode="read" aria-pressed="${initialMode === 'read'}">Đọc</button>
              <button type="button" data-view-mode="split" aria-pressed="${initialMode === 'split'}">Song song</button>
              <button type="button" data-view-mode="write" aria-pressed="${initialMode === 'write'}">Viết</button>
            </div>
            <details class="note-paper-menu">
              <summary class="btn btn--sm btn--ghost" aria-label="Chọn kiểu giấy">
                ${TA.icon('layers', { size: 14 })}
                <span data-paper-label>${paperLabel(paper)}</span>
                ${TA.icon('chevron-down', { size: 13 })}
              </summary>
              <div class="note-paper-menu__pop" role="group" aria-label="Kiểu giấy vở">
                ${PAPERS.map((p) => html`
                  <button type="button" class="note-paper-btn${paper === p.id ? ' is-active' : ''}" data-set-paper="${p.id}" aria-pressed="${paper === p.id}">
                    <span>${p.label}</span>
                    ${paper === p.id ? TA.icon('check', { size: 13 }) : ''}
                  </button>
                `)}
              </div>
            </details>
            ${!isNew ? html`<button type="button" class="btn btn--sm btn--ghost" data-pin aria-pressed="${!!sel.pinned}" title="${sel.pinned ? 'Bỏ ghim' : 'Ghim'}" aria-label="${sel.pinned ? 'Bỏ ghim' : 'Ghim'}">${TA.icon('flag', { size: 15 })}</button>` : ''}
            ${!isNew ? html`<button type="button" class="btn btn--sm btn--ghost note-del-btn" data-note-delete title="Xoá ghi chép" aria-label="Xoá ghi chép">${TA.icon('trash', { size: 15 })}</button>` : ''}
          </div>
        </div>

        <section class="note-page" data-paper="${paper}" aria-label="${isNew ? 'Tạo ghi chép mới' : 'Trang ghi chép'}">
          <form id="note-form" class="note-form" novalidate data-note-id="${sel ? sel.id : ''}" data-note-kind="${kind}" data-note-paper="${paper}" data-note-parts="${defaultParts.join(',')}" data-initial-mode="${initialMode}">
            ${!isNew && sel && sel.ref && sel.ref.href ? html`
              <div class="note-source">
                <span class="xs muted">Nguồn:</span>
                <a class="chip chip--info note-source__link" href="${U.safeUrl(sel.ref.href)}">${TA.icon('arrow-up-right', { size: 12 })}${sel.ref.label || 'Mở nguồn'}</a>
              </div>` : ''}
            <div data-note-draft-slot></div>

            <label class="sr-only" for="note-title">Tiêu đề</label>
            <textarea id="note-title" class="note-title-input" name="title" rows="1"${attr('data-autofocus', isNew)} placeholder="${kind === 'journal' ? 'vd. A busy day at the office' : 'Tiêu đề ghi chép…'}">${defaultTitle}</textarea>

            <div class="note-props" aria-label="Thuộc tính ghi chép">
              <div class="note-props__item">
                <div class="segmented segmented--sm" role="group" aria-label="Loại trang">
                  <button type="button" data-set-kind="note" aria-pressed="${kind !== 'journal'}">${TA.icon('file', { size: 13 })}Ghi chép</button>
                  <button type="button" data-set-kind="journal" aria-pressed="${kind === 'journal'}">${TA.icon('pen', { size: 13 })}Nhật ký</button>
                </div>
              </div>

              <label class="note-props__item note-props__date">
                <span class="sr-only">Ngày ghi</span>
                <input class="note-prop-input" type="date" name="date" value="${date}">
              </label>

              <div class="note-props__item">
                <details class="note-part-menu">
                  <summary class="note-prop-btn" aria-label="Chọn Part TOEIC">
                    ${TA.icon('target', { size: 13 })}
                    <span data-parts-summary>${defaultParts.length ? defaultParts.map((id) => pm[id]?.short || id).join(', ') : 'Chọn Part'}</span>
                  </summary>
                  <div class="note-part-menu__pop" role="group" aria-label="Danh sách Part">
                    ${partOptions().map((p) => html`
                      <label class="note-part-opt">
                        <input type="checkbox" value="${p.id}" data-part-opt${defaultParts.includes(p.id) ? TA.h.raw(' checked') : ''}>
                        <span>${p.label}</span>
                      </label>
                    `)}
                  </div>
                </details>
                <input type="hidden" name="parts" value="${defaultParts.join(',')}">
              </div>

              <label class="note-props__item note-props__topic">
                ${TA.icon('book', { size: 13 })}
                <span class="note-props__lbl xs muted">Chủ đề</span>
                <input class="note-prop-input" type="text" name="topic" list="note-topic-list" value="${defaultTopic}" placeholder="vd. Giới từ">
                <datalist id="note-topic-list">
                  ${topicSuggestions.map((t) => html`<option value="${t}"></option>`)}
                </datalist>
              </label>

              <label class="note-props__item note-props__tags">
                ${TA.icon('clip', { size: 13 })}
                <span class="note-props__lbl xs muted">Thẻ</span>
                <input class="note-prop-input" type="text" name="tags" value="${defaultTags}" placeholder="vd. lỗi hay gặp, từ mới">
              </label>
            </div>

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
                  <span class="small" style="font-weight:500">Từ đang học nên dùng thử <span class="muted num" data-note-hit-count>(Đã dùng ${usedSet.size}/${targets.length})</span></span>
                  <button type="button" class="btn btn--ghost btn--sm" data-refresh-targets>${TA.icon('spark', { size: 14 })}Đổi từ gợi ý</button>
                </div>
                <div class="note-targets" data-targets-box>
                  ${targets.length ? targets.map((t) => html`<button type="button" class="chip note-target${usedSet.has(t.word.toLowerCase()) ? ' is-used' : ''}" data-note-target="${t.word}" title="${t.meaning ? `${t.word}: ${t.meaning} (bấm để chèn)` : 'Bấm để chèn vào bài viết'}" lang="en">${TA.icon(usedSet.has(t.word.toLowerCase()) ? 'check' : 'plus', { size: 12 })}${t.word}</button>`)
                    : html`<span class="xs muted">Thêm vài từ vào <a href="#/vocab">Từ vựng</a> để nhận gợi ý từ cần ôn khi viết.</span>`}
                </div>
              </div>
            ` : ''}

            <div class="note-toolbar" role="toolbar" aria-label="Công cụ định dạng" data-note-toolbar${initialMode === 'read' ? TA.h.raw(' hidden') : ''}>
              <div class="note-toolbar__tools">
                <button type="button" class="note-tool" data-md-fmt="bold" title="Đậm (**chữ**)" aria-label="Đậm"><b>B</b></button>
                <button type="button" class="note-tool" data-md-fmt="italic" title="Nghiêng (*chữ*)" aria-label="Nghiêng"><i>I</i></button>
                <button type="button" class="note-tool" data-md-fmt="mark" title="Highlight (==chữ==)" aria-label="Tô sáng"><mark>H</mark></button>
                <span class="note-toolbar__sep" aria-hidden="true"></span>
                <button type="button" class="note-tool" data-md-fmt="h2" title="Tiêu đề mục (##)" aria-label="Tiêu đề mục">H2</button>
                <button type="button" class="note-tool" data-md-fmt="list" title="Danh sách gạch đầu dòng" aria-label="Danh sách">${TA.icon('list', { size: 15 })}</button>
                <button type="button" class="note-tool" data-md-fmt="check" title="Checklist (- [ ])" aria-label="Checklist">${TA.icon('check', { size: 15 })}</button>
                <span class="note-toolbar__sep" aria-hidden="true"></span>
                <label class="note-tool" title="Chèn ảnh (cũng có thể Ctrl+V hoặc kéo thả)" aria-label="Chèn ảnh">
                  ${TA.icon('image', { size: 15 })}
                  <span class="note-tool__lbl">Ảnh</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-note-img-input>
                </label>
                <button type="button" class="note-tool" data-mm-toggle title="Vẽ sơ đồ (nhập .mmd/.md, Mindmap, Flowchart, Timeline)" aria-label="Sơ đồ Mermaid">
                  ${TA.icon('layers', { size: 15 })}
                  <span class="note-tool__lbl">Sơ đồ Mermaid</span>
                </button>
              </div>
            </div>

            <div class="note-workspace" data-workspace-mode="${initialMode}" data-note-drop>
              <div class="note-pane note-pane--write"${initialMode === 'read' ? TA.h.raw(' hidden') : ''}>
                <textarea id="note-body" name="body" class="writing note-body" rows="14"${kind === 'journal' ? TA.h.raw(' lang="en"') : ''} placeholder="${kind === 'journal' ? 'Write 3–6 English sentences here. Try weaving in the words above…' : 'Viết ghi chép bằng chữ thường hoặc Markdown (**đậm**, ==tô sáng==, - [ ] checklist, ```mermaid…)…'}">${defaultBody}</textarea>
              </div>
              <div class="note-pane note-pane--read" data-note-preview-wrap${initialMode === 'write' ? TA.h.raw(' hidden') : ''}>
                <div class="prose note-preview" data-note-preview>${defaultBody.trim() ? TA.markdown.render(defaultBody, { interactive: true, mermaidEdit: true }) : html`<p class="muted">Trang chưa có nội dung. Bấm <b>Viết</b> (hoặc nhấp đúp) để bắt đầu.</p>`}</div>
              </div>
            </div>

            <div class="note-foot">
              <div class="row-wrap" style="gap:8px">
                <button type="button" class="btn btn--sm btn--ghost" data-note-to-card>${TA.icon('plus', { size: 14 })}Lưu chữ đang chọn thành thẻ</button>
                <span class="note-check-badge num" data-note-check-stats${chkStats.total ? '' : TA.h.raw(' hidden')}>${TA.icon('check', { size: 12 })}${chkStats.done}/${chkStats.total}</span>
                <span class="xs muted num" data-note-wc>${sel ? sel.wordCount || 0 : 0} từ</span>
              </div>
              <button type="submit" class="btn ${initialMode === 'read' ? 'btn--ghost' : 'btn--primary'} btn--sm" data-note-save>${TA.icon('check', { size: 14 })}Lưu <kbd style="margin-left:4px">Ctrl S</kbd></button>
            </div>
          </form>
        </section>
      </div>
    `;
  }

  TA.registry.page({
    id: 'notes', path: '/notes', title: 'Ghi chép',
    nav: { section: 'kho', label: 'Ghi chép', icon: 'file', order: 35, keywords: 'ghi chep ghi chu nhat ky tieng anh journal markdown cuon vo mermaid notion',
      badge: (state) => (state.notes || []).length, badgeTone: 'neutral' },
    render(ctx) {
      const hasDetail = !!(ctx.query.id || ctx.query.new);
      if (!hasDetail) lastMode = null;
      return hasDetail ? renderDetail(ctx) : renderIndex(ctx);
    },
    mount(root, ctx) {
      const form = root.querySelector('#note-form');

      // --- Màn 1: Mục Ghi chép ---
      if (!form) {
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
        ctx.on('click', '[data-new]', (e, b) => {
          ctx.setQuery({ new: b.dataset.new, id: '', word: '' });
        });
        ctx.on('change', '[data-part-filter]', (e, el) => {
          ctx.setQuery({ part: el.value || '', id: '', new: '' });
        });
        ctx.on('change', '[data-topic-filter]', (e, el) => {
          ctx.setQuery({ topic: el.value || '', id: '', new: '' });
        });
        ctx.on('change', '[data-sort]', (e, el) => {
          ctx.setQuery({ sort: el.value && el.value !== 'date-desc' ? el.value : '', id: '', new: '' });
        });
        ctx.on('click', '[data-clear-filters]', () => {
          ctx.setQuery({ kind: '', part: '', topic: '', q: '', sort: '' });
        });
        return;
      }

      // --- Màn 2: Trang Ghi chép ---
      const pageEl = root.querySelector('.note-page');
      const wsEl = root.querySelector('.note-workspace');
      const toolbarEl = form.querySelector('[data-note-toolbar]');
      const titleEl = form.elements.title;
      const bodyEl = form.elements.body;
      const partsHidden = form.elements.parts;
      const partsSummary = form.querySelector('[data-parts-summary]');
      const previewWrap = form.querySelector('[data-note-preview-wrap]');
      const previewEl = form.querySelector('[data-note-preview]');
      const dirtyEl = root.querySelector('[data-note-dirty]');
      const wcEl = form.querySelector('[data-note-wc]');
      const chkEl = form.querySelector('[data-note-check-stats]');
      const hitEl = form.querySelector('[data-note-hit-count]');
      const paperMenu = root.querySelector('.note-paper-menu');
      const paperLbl = root.querySelector('[data-paper-label]');
      // Cửa sổ hẹp: khung chọn thò ra ngoài mép phải thì dịch vào trong
      for (const menu of root.querySelectorAll('.note-paper-menu, .note-part-menu')) {
        menu.addEventListener('toggle', () => {
          const pop = menu.querySelector('.note-paper-menu__pop, .note-part-menu__pop');
          if (!pop || !menu.open) return;
          pop.style.left = '';
          const over = menu.getBoundingClientRect().left + pop.offsetLeft + pop.offsetWidth + 8 - document.body.getBoundingClientRect().right;
          if (over > 0) pop.style.left = `${pop.offsetLeft - Math.ceil(over)}px`;
        });
      }

      let dirty = false;
      let viewMode = form.dataset.initialMode || (form.dataset.noteId ? 'read' : 'write');
      let promptOffset = 0;
      const curId = form.dataset.noteId || '';
      lastMode = { id: curId, mode: viewMode };
      let currentTargets = [...root.querySelectorAll('[data-note-target]')].map((b) => b.dataset.noteTarget);

      autoSizeTextarea(titleEl);
      if (titleEl && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        let titleRaf = 0;
        const onTitleResize = () => {
          if (typeof window.requestAnimationFrame === 'function') {
            if (titleRaf) return;
            titleRaf = window.requestAnimationFrame(() => {
              titleRaf = 0;
              autoSizeTextarea(titleEl);
            });
          } else {
            autoSizeTextarea(titleEl);
          }
        };
        window.addEventListener('resize', onTitleResize);
        ctx.cleanup(() => {
          window.removeEventListener('resize', onTitleResize);
          if (titleRaf && typeof window.cancelAnimationFrame === 'function') {
            window.cancelAnimationFrame(titleRaf);
            titleRaf = 0;
          }
        });
      }

      const saveBtn = form.querySelector('[data-note-save]');
      const syncSaveBtn = () => {
        if (!saveBtn) return;
        const subtle = viewMode === 'read' && !dirty;
        saveBtn.classList.toggle('btn--primary', !subtle);
        saveBtn.classList.toggle('btn--ghost', subtle);
      };
      const setDirty = (v) => { dirty = !!v; if (dirtyEl) dirtyEl.hidden = !dirty; syncSaveBtn(); if (dirty) keepDraft(); else dropDraft(); };

      // --- Bản viết dở, giữ trên máy khi chưa bấm Lưu
      const DRAFT_KEYS = ['title', 'body', 'tags', 'topic', 'date'];
      const draftKey = `nhip-toeic:note-draft:${curId || `moi-${form.dataset.noteKind === 'journal' ? 'journal' : 'note'}`}`;
      const hash0 = typeof location !== 'undefined' ? location.hash : '';
      const draftNow = () => Object.fromEntries(DRAFT_KEYS.map((k) => [k, form.elements[k] ? form.elements[k].value : '']));
      const writeDraft = () => {
        const v = draftNow();
        try {
          if (v.body.trim() || v.title.trim()) localStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), ...v }));
          else localStorage.removeItem(draftKey);
        } catch { /* đầy hoặc bị chặn: vẫn còn hộp hỏi của trình duyệt khi rời trang */ }
      };
      const keepDraft = U.debounce(writeDraft, 400);
      function dropDraft() { keepDraft.cancel(); try { localStorage.removeItem(draftKey); } catch { /* bỏ qua */ } }
      const draftBox = form.querySelector('[data-note-draft-slot]');
      let draftOld = null;
      try { draftOld = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { draftOld = null; }
      if (draftOld && typeof draftOld === 'object' && draftBox) {
        const cur = draftNow();
        const same = DRAFT_KEYS.every((k) => k === 'date' || String(draftOld[k] || '') === cur[k]);
        if (same) dropDraft();
        else {
          const at = new Date(Number(draftOld.at) || Date.now());
          draftBox.innerHTML = String(html`<div class="callout callout--quiet" data-note-draft role="status"><div>
            <p class="small">Có chữ viết dở lúc ${at.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ngày ${U.fmtDate(U.toISO(at), 'short')} chưa được lưu (${N().wordCount(draftOld.body || '')} từ).</p>
            <div class="row-wrap" style="margin-top:8px"><button type="button" class="btn btn--sm btn--primary" data-note-draft-take>Lấy lại</button>
            <button type="button" class="btn btn--sm btn--ghost" data-note-draft-drop>Bỏ bản dở</button></div></div></div>`);
        }
      }
      ctx.on('click', '[data-note-draft-take]', () => {
        for (const k of DRAFT_KEYS) if (form.elements[k] && typeof draftOld[k] === 'string') form.elements[k].value = draftOld[k];
        draftBox.innerHTML = '';
        if (viewMode === 'read') applyViewMode('write');
        autoSizeTextarea(titleEl);
        syncLive({ animate: false });
        setDirty(true);
        bodyEl?.focus();
      });
      ctx.on('click', '[data-note-draft-drop]', async () => {
        const ok = await TA.ui.confirm({ title: 'Bỏ chữ viết dở?', message: `${N().wordCount(draftOld.body || '')} từ chưa lưu sẽ mất, không lấy lại được.`, confirmLabel: 'Bỏ bản dở', cancelLabel: 'Giữ lại', danger: true });
        if (!ok) return;
        draftBox.innerHTML = '';
        dropDraft();
      });
      // Đóng cửa sổ: ghi nốt. Rời sang trang khác: người học đã chọn bỏ
      const onHide = () => { if (dirty) writeDraft(); };
      window.addEventListener('pagehide', onHide);
      ctx.cleanup(() => {
        window.removeEventListener('pagehide', onHide);
        keepDraft.cancel();
        if (dirty && location.hash !== hash0) dropDraft(); else if (dirty) writeDraft();
      });

      const updateCheckStats = () => {
        if (!chkEl || !bodyEl || !N().checklistStats) return;
        const st = N().checklistStats(bodyEl.value);
        chkEl.hidden = !st.total;
        chkEl.textContent = `${st.done}/${st.total}`;
      };

      const refreshPreview = () => {
        if (!previewEl || !bodyEl) return;
        const raw = bodyEl.value;
        previewEl.innerHTML = String(raw.trim()
          ? TA.markdown.render(raw, { interactive: true, mermaidEdit: true })
          : html`<p class="muted">Trang chưa có nội dung. Bấm <b>Viết</b> (hoặc nhấp đúp) để bắt đầu.</p>`);
        if (TA.media && TA.media.hydrate) TA.media.hydrate(previewEl);
        updateCheckStats();
      };

      const applyViewMode = (mode) => {
        viewMode = ['write', 'split', 'read'].includes(mode) ? mode : 'write';
        lastMode = { id: curId, mode: viewMode };
        if (wsEl) wsEl.dataset.workspaceMode = viewMode;
        if (toolbarEl) toolbarEl.hidden = viewMode === 'read';
        root.querySelectorAll('[data-view-mode]').forEach((x) => {
          x.setAttribute('aria-pressed', String(x.dataset.viewMode === viewMode));
        });
        const writePane = wsEl?.querySelector('.note-pane--write');
        if (writePane) writePane.hidden = viewMode === 'read';
        if (previewWrap) previewWrap.hidden = viewMode === 'write';
        if (viewMode !== 'write') refreshPreview();
        syncSaveBtn();
        if (viewMode === 'write' && bodyEl) bodyEl.focus();
      };

      // keepDom: chữ đang gõ chỉ nằm trong ô, nên đổi ghi chú, lọc, tìm (cùng trang, khác query) cũng hỏi trước
      ctx.guard(() => (dirty ? {
        exitSaves: true, // "Thoát Nhịp" (js/features/thoat.js) lưu nốt chữ đang viết qua 'exit:flush' bên dưới
        title: 'Chưa lưu nội dung',
        message: 'Bạn có thay đổi chưa lưu trong ghi chép. Rời trang mà không lưu?',
        confirmLabel: 'Rời trang',
      } : false), { keepDom: true });
      // ctx.guard chỉ chặn chuyển trang trong ứng dụng; tải lại hoặc đóng cửa sổ thì trình duyệt hỏi
      const onBeforeUnload = (e) => { if (dirty) e.preventDefault(); };
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('beforeunload', onBeforeUnload);
        ctx.cleanup(() => window.removeEventListener('beforeunload', onBeforeUnload));
      }

      // Nội dung ghi chép lúc cửa sổ này bắt đầu sửa: tới lúc lưu mà bản trong kho đã khác thì cửa sổ khác vừa lưu.
      // Ghim và kiểu giấy lưu ngay cả khi đang có chữ chưa lưu, nên không tính.
      const contentOf = (n) => (n ? JSON.stringify(['kind', 'date', 'title', 'body', 'prompt', 'tags', 'parts', 'topic', 'targetWords'].map((k) => n[k] ?? '')) : '');
      const stored = () => (curId ? N().get(TA.store.get(), curId) : null);
      let base = contentOf(stored());
      /** Lưu ngay phần thân (tích checklist, sửa sơ đồ) khi không có chữ chưa lưu. */
      const saveBodyNow = (body) => {
        TA.store.update((s) => N().update(s, curId, { body }), { quiet: true });
        base = contentOf(stored());
      };

      const saveFirst = () => {
        if (!dirty) return false;
        TA.ui.toast('Lưu nội dung đang viết trước đã', { type: 'info' });
        return true;
      };

      ctx.on('click', '[data-set-kind]', (e, b) => {
        const nextKind = b.dataset.setKind;
        if (!curId) { ctx.setQuery({ new: nextKind }); return; }
        if (saveFirst()) return;
        TA.store.update((s) => N().update(s, curId, { kind: nextKind }));
        TA.ui.toast(nextKind === 'journal' ? 'Đã chuyển sang Nhật ký tiếng Anh' : 'Đã chuyển sang Ghi chép');
      });

      ctx.on('click', '[data-set-paper]', (e, b) => {
        const nextPaper = N().cleanPaper ? N().cleanPaper(b.dataset.setPaper) : b.dataset.setPaper;
        form.dataset.notePaper = nextPaper;
        if (pageEl) pageEl.dataset.paper = nextPaper;
        if (paperLbl) paperLbl.textContent = paperLabel(nextPaper);
        root.querySelectorAll('[data-set-paper]').forEach((x) => {
          const on = x.dataset.setPaper === nextPaper;
          x.classList.toggle('is-active', on);
          x.setAttribute('aria-pressed', String(on));
        });
        if (paperMenu) paperMenu.open = false;
        if (curId) {
          TA.store.update((s) => N().update(s, curId, { paper: nextPaper }), { quiet: true });
        } else {
          setDirty(true);
        }
      });

      // Chọn nhiều Part trong popover
      ctx.on('change', '[data-part-opt]', () => {
        const boxes = [...form.querySelectorAll('[data-part-opt]')];
        const picked = N().cleanParts(boxes.filter((c) => c.checked).map((c) => c.value));
        form.dataset.noteParts = picked.join(',');
        if (partsHidden) partsHidden.value = picked.join(',');
        if (partsSummary) {
          const pm = partMap();
          partsSummary.textContent = picked.length ? picked.map((id) => pm[id]?.short || id).join(', ') : 'Chọn Part';
        }
        setDirty(true);
      });

      // Đóng popover giấy/part khi bấm ra ngoài hoặc nhấn Esc
      const onDocClick = (e) => {
        if (!e.target || !e.target.closest) return;
        if (paperMenu && paperMenu.open && !e.target.closest('.note-paper-menu')) paperMenu.open = false;
        const partMenu = form.querySelector('.note-part-menu');
        if (partMenu && partMenu.open && !e.target.closest('.note-part-menu')) partMenu.open = false;
      };
      const onMenuEsc = (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        if (document.querySelector('dialog[open], .panel')) return;
        const partMenu = form.querySelector('.note-part-menu');
        if (partMenu && partMenu.open) {
          e.preventDefault();
          partMenu.open = false;
          partMenu.querySelector('summary')?.focus();
          return;
        }
        if (paperMenu && paperMenu.open) {
          e.preventDefault();
          paperMenu.open = false;
          paperMenu.querySelector('summary')?.focus();
        }
      };
      document.addEventListener('click', onDocClick);
      document.addEventListener('keydown', onMenuEsc);
      ctx.cleanup(() => {
        document.removeEventListener('click', onDocClick);
        document.removeEventListener('keydown', onMenuEsc);
      });

      const syncPreviewDebounced = U.debounce(() => {
        if (viewMode === 'split') refreshPreview();
      }, 140);
      ctx.cleanup(() => syncPreviewDebounced.cancel());

      const syncLive = ({ animate = true } = {}) => {
        if (!bodyEl) return;
        const text = bodyEl.value;
        if (wcEl) wcEl.textContent = `${N().wordCount(text)} từ`;
        updateCheckStats();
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
        const isPartOpt = !!(e.target && e.target.dataset && 'partOpt' in e.target.dataset);
        const isCheckToggle = !!(e.target && e.target.closest && e.target.closest('[data-check-toggle]'));
        if (e.target && e.target.closest && e.target.closest('input, textarea') && !isPartOpt && !isCheckToggle) setDirty(true);
        if (e.target === titleEl) autoSizeTextarea(titleEl);
        if (e.target === bodyEl) syncLive({ animate: true });
      });

      // Checklist tương tác ở chế độ Đọc / Song song
      if (previewEl) {
        previewEl.addEventListener('change', (e) => {
          const inp = e.target && e.target.closest ? e.target.closest('[data-check-toggle]') : null;
          if (!inp || !bodyEl || !N().toggleChecklistLine) return;
          const idx = Number(inp.dataset.checkIdx);
          if (!Number.isInteger(idx) || idx < 0) return;
          bodyEl.value = N().toggleChecklistLine(bodyEl.value, idx);
          if (wcEl) wcEl.textContent = `${N().wordCount(bodyEl.value)} từ`;
          if (curId && !dirty) {
            saveBodyNow(bodyEl.value);
          } else {
            setDirty(true);
          }
          refreshPreview();
        });
        previewEl.addEventListener('dblclick', (e) => {
          // Nhấp đúp vào chữ là để chọn từ (tạo thẻ, tra từ); chỉ nhấp đúp vào chỗ trống mới sang Viết
          if (pickedInPreview().word) return;
          if (e.target && e.target.closest('.note-img, .md-mermaid__head, .md-mermaid__actions, details, summary, a, button, input, label')) return;
          applyViewMode('write');
        });
        if (TA.mermaidStudio && TA.mermaidStudio.bindEditable) {
          const offMm = TA.mermaidStudio.bindEditable({
            container: previewEl,
            getMarkdown: () => (bodyEl ? bodyEl.value : ''),
            setMarkdown: (nextMd) => {
              if (!bodyEl) return;
              bodyEl.value = nextMd;
              if (wcEl) wcEl.textContent = `${N().wordCount(nextMd)} từ`;
              if (curId && !dirty) {
                saveBodyNow(nextMd);
              } else {
                setDirty(true);
              }
              syncLive({ animate: false });
              refreshPreview();
            },
          });
          ctx.cleanup(() => offMm && offMm());
        }
      }

      ctx.on('click', '[data-view-mode]', (e, b) => applyViewMode(b.dataset.viewMode));

      // Thanh công cụ Markdown
      ctx.on('click', '[data-md-fmt]', (e, b) => {
        const fmt = b.dataset.mdFmt;
        if (!bodyEl) return;
        if (fmt === 'bold') insertAtCursor(bodyEl, '', { wrapBefore: '**', wrapAfter: '**', placeholder: 'chữ đậm' });
        else if (fmt === 'italic') insertAtCursor(bodyEl, '', { wrapBefore: '*', wrapAfter: '*', placeholder: 'chữ nghiêng' });
        else if (fmt === 'mark') insertAtCursor(bodyEl, '', { wrapBefore: '==', wrapAfter: '==', placeholder: 'ý quan trọng' });
        else if (fmt === 'h2') formatLines(bodyEl, '## ', 'Tiêu đề mục');
        else if (fmt === 'list') formatLines(bodyEl, '- ', 'Ý chính');
        else if (fmt === 'check') formatLines(bodyEl, '- [ ] ', 'Việc cần ôn');
        setDirty(true);
        syncLive({ animate: false });
      });

      // Dán ảnh Ctrl+V, kéo thả hoặc bấm nút Ảnh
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
          const prefix = bodyEl.value && !/\n$/.test(bodyEl.value.slice(0, bodyEl.selectionEnd ?? bodyEl.value.length)) ? '\n' : '';
          insertAtCursor(bodyEl, `${prefix}![ảnh ghi chú](nhip-file://${meta.id})\n`);
          setDirty(true);
          syncLive({ animate: false });
          if (viewMode === 'split' || viewMode === 'read') refreshPreview();
          TA.ui.toast('Đã chèn ảnh vào ghi chép');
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

      // Studio Sơ đồ Mermaid 2 cột (Mẫu 2)
      ctx.on('click', '[data-mm-toggle]', () => {
        if (!TA.mermaidStudio || !TA.mermaidStudio.open || !TA.mermaidLite || !bodyEl) return;
        TA.mermaidStudio.open({
          mode: 'create',
          title: '',
          onCommit(fullCode) {
            const pos = bodyEl.selectionEnd ?? bodyEl.value.length;
            const before = bodyEl.value.slice(0, pos);
            const prefix = before && !/\n\n$/.test(before) ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
            insertAtCursor(bodyEl, `${prefix}${TA.mermaidLite.wrapFence(fullCode)}\n`);
            setDirty(true);
            syncLive({ animate: false });
            if (viewMode === 'write') applyViewMode('split');
            else refreshPreview();
            TA.ui.toast('Đã nhúng sơ đồ vào ghi chép');
          },
        });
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
        if (viewMode === 'read') applyViewMode('write');
        const start = bodyEl.selectionStart ?? bodyEl.value.length;
        const end = bodyEl.selectionEnd ?? bodyEl.value.length;
        const before = bodyEl.value.slice(0, start);
        const after = bodyEl.value.slice(end);
        const lead = before && !/\s$/.test(before) ? ' ' : '';
        const trail = after && !/^\s/.test(after) ? ' ' : '';
        writeRange(bodyEl, start, end, `${lead}${w}${trail}`, { selStart: start + lead.length + w.length });
        setDirty(true);
        syncLive({ animate: true });
      });

      /** Chữ đang bôi đen ở khung Đọc: { word, sentence }. */
      function pickedInPreview() {
        const sel = window.getSelection && window.getSelection();
        if (!previewEl || !sel || !sel.rangeCount || sel.isCollapsed || !previewEl.contains(sel.anchorNode)) return { word: '', sentence: '' };
        const word = N().cleanSelection(sel.toString());
        return { word, sentence: word && TA.selCard ? TA.selCard.contextText(sel.getRangeAt(0), word) : '' };
      }
      const toCardBtn = form.querySelector('[data-note-to-card]');
      if (toCardBtn && toCardBtn.addEventListener) toCardBtn.addEventListener('mousedown', (e) => e.preventDefault());   // giữ chữ đang bôi đen
      ctx.on('click', '[data-note-to-card]', () => {
        if (viewMode === 'read') {
          const p = pickedInPreview();
          if (!p.word) { TA.ui.toast('Bôi đen 1–4 từ tiếng Anh trong bài trước đã', { type: 'info' }); return; }
          TA.forms.vocab({ preset: { word: p.word, example: p.sentence }, date: form.elements.date.value || U.todayISO() });
          return;
        }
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
        // quiet: không vẽ lại trang nên ghim được cả khi đang có chữ chưa lưu; chỉ cập nhật nút
        TA.store.update((s) => N().update(s, curId, { pinned: nextPinned }), { quiet: true });
        if (b && b.setAttribute) {
          b.setAttribute('aria-pressed', String(nextPinned));
          b.setAttribute('title', nextPinned ? 'Bỏ ghim' : 'Ghim');
          b.setAttribute('aria-label', nextPinned ? 'Bỏ ghim' : 'Ghim');
        }
        TA.ui.toast(nextPinned ? 'Đã ghim lên đầu' : 'Đã bỏ ghim');
      });

      ctx.on('click', '[data-note-delete]', async () => {
        if (!curId) return;
        const n = stored();
        const ok = await TA.ui.confirm({
          title: `Xoá “${(n && n.title) || 'Ghi chép'}”?`,
          message: `${N().wordCount((n && n.body) || '')} từ đã viết sẽ bị xoá, không lấy lại được.${dirty ? ' Chữ đang gõ chưa lưu cũng mất.' : ''}`,
          confirmLabel: 'Xoá ghi chép', danger: true,
        });
        if (!ok) return;
        setDirty(false);
        TA.store.update((s) => N().remove(s, curId));
        TA.ui.toast('Đã xoá');
        ctx.setQuery({ id: '', new: '', word: '' });
      });

      const save = ({ silent = false } = {}) => {
        const curNote = stored();
        const rawParts = partsHidden
          ? partsHidden.value
          : (form.dataset.noteParts || (curNote && curNote.parts) || '');
        const data = {
          kind: form.dataset.noteKind === 'journal' ? 'journal' : 'note',
          paper: N().cleanPaper ? N().cleanPaper(form.dataset.notePaper) : 'lined',
          date: form.elements.date.value || U.todayISO(),
          title: titleEl ? titleEl.value : '',
          tags: form.elements.tags ? form.elements.tags.value : '',
          parts: N().cleanParts ? N().cleanParts(rawParts) : [],
          topic: form.elements.topic ? form.elements.topic.value : (curNote ? curNote.topic || '' : ''),
          body: bodyEl ? bodyEl.value : '',
          prompt: form.elements.prompt ? form.elements.prompt.value : '',
          targetWords: currentTargets,
        };
        if (!data.body.trim() && !data.title.trim()) {
          TA.ui.toast('Viết vài chữ trước khi lưu', { type: 'info' });
          bodyEl?.focus();
          return;
        }
        const write = (patch, msg, { asNew = !curId } = {}) => {
          let saved = null;
          setDirty(false);
          // quiet: không vẽ lại trang, chế độ Viết và con trỏ giữ nguyên để gõ tiếp
          TA.store.update((s) => { saved = asNew ? N().add(s, patch) : N().update(s, curId, patch); }, { quiet: true });
          base = contentOf(stored());
          TA.ui.toast(msg);
          if (asNew && saved) { lastMode = { id: saved.id, mode: viewMode }; ctx.setQuery({ id: saved.id, new: '', word: '' }); }
        };
        if (curId && !curNote) {
          write(data, 'Ghi chép này đã bị xoá ở cửa sổ khác. Chữ của bạn được lưu thành ghi chép mới.', { asNew: true });
          return;
        }
        if (curId && contentOf(curNote) !== base) {
          const rieng = () => write({ ...data, title: `${data.title.trim() || 'Ghi chép'} (bản thứ hai)`, sessionId: curNote.sessionId }, 'Đã lưu thành ghi chép riêng. Bản sửa ở cửa sổ kia vẫn còn.', { asNew: true });
          // "Thoát Nhịp": máy chủ sắp tắt, không ai bấm được hộp hỏi, nên lưu thẳng thành bản riêng (không mất chữ nào)
          if (silent) { rieng(); return; }
          TA.ui.confirm({
            title: 'Ghi chép này vừa được sửa ở cửa sổ khác',
            message: 'Bản sửa ở cửa sổ kia đã lưu. Lưu chữ bạn đang viết thành một ghi chép riêng để giữ cả hai bản?',
            confirmLabel: 'Lưu thành bản riêng', cancelLabel: 'Để sau',
          }).then((ok) => { if (ok) rieng(); });
          return;
        }
        write(data, data.kind === 'journal' ? 'Đã lưu nhật ký' : 'Đã lưu ghi chép');
      };

      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      // "Thoát Nhịp": lưu nốt chữ đang viết (cùng đường Lưu); chưa có chữ nào thì không làm gì
      if (TA.bus) ctx.cleanup(TA.bus.on('exit:flush', () => { if (dirty) save({ silent: true }); }));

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
    unmount() { lastMode = null; },
  });
})(window.TA);
