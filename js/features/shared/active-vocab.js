/**
 * Cầu nối Passive → Active (FSRS -> Speaking & Writing):
 * - Chọn 2–3 từ mục tiêu FSRS qua TA.notes.activeTargets (fallback TA.notes.suggestWords).
 * - Lưu / đọc từ mục tiêu theo phiên Speaking/Writing trong localStorage (tối đa 5 từ).
 * - Hiển thị thanh từ mục tiêu tĩnh (0 hoạt ảnh theo Q4) trong phòng luyện & khối tổng kết ở màn xem lại.
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const STORAGE_PREFIX = 'nhip-toeic:sw-targets:';
  const MAX_SAVED = 5;

  function normItem(item) {
    if (!item) return null;
    if (typeof item === 'string') {
      const w = item.trim();
      return w ? { id: null, word: w, meaning: '', pos: '' } : null;
    }
    const word = String(item.word || '').trim();
    if (!word) return null;
    return {
      id: item.id != null ? item.id : null,
      word,
      meaning: String(item.meaning || '').trim(),
      pos: String(item.pos || '').trim(),
    };
  }

  function pick(state, { limit = 3, seed = 0, today } = {}) {
    if (!state || !TA.notes) return [];
    const cap = Math.max(1, Number(limit) || 3);
    const d = today || (TA.util && TA.util.todayISO ? TA.util.todayISO() : '');
    let rawList = [];
    if (typeof TA.notes.activeTargets === 'function') {
      rawList = TA.notes.activeTargets(state, { today: d, limit: cap, seed: Number(seed) || 0 });
    } else if (typeof TA.notes.suggestWords === 'function') {
      const s = Math.max(0, Number(seed) || 0);
      if (s > 0) {
        const pool = TA.notes.suggestWords(state, { today: d, limit: Math.max(cap * 4, 12) }) || [];
        if (pool.length > cap) {
          const offset = (s * cap) % pool.length;
          rawList = [...pool.slice(offset), ...pool.slice(0, offset)].slice(0, cap);
        } else {
          rawList = pool;
        }
      } else {
        rawList = TA.notes.suggestWords(state, { today: d, limit: cap });
      }
    }
    if (!Array.isArray(rawList)) return [];
    return rawList.map(normItem).filter(Boolean).slice(0, cap);
  }

  function storageKey(kind, sessionId) {
    return STORAGE_PREFIX + String(kind || '') + ':' + String(sessionId || '');
  }

  function saveForSession(kind, sessionId, words) {
    if (!kind || !sessionId || !Array.isArray(words) || !words.length) return false;
    if (typeof localStorage === 'undefined') return false;
    const list = words
      .map(normItem)
      .filter(Boolean)
      .slice(0, MAX_SAVED)
      .map(({ word, meaning, pos }) => ({ word, meaning, pos }));
    if (!list.length) return false;
    try {
      localStorage.setItem(storageKey(kind, sessionId), JSON.stringify(list));
      return true;
    } catch {
      return false;
    }
  }

  function loadForSession(kind, sessionId) {
    if (!kind || !sessionId || typeof localStorage === 'undefined') return [];
    try {
      const raw = localStorage.getItem(storageKey(kind, sessionId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map(normItem)
        .filter(Boolean)
        .slice(0, MAX_SAVED)
        .map(({ word, meaning, pos }) => ({ word, meaning, pos }));
    } catch {
      return [];
    }
  }

  function match(text, words) {
    if (!TA.notes || typeof TA.notes.matchUsedWords !== 'function') return [];
    if (!Array.isArray(words) || !words.length) return [];
    return TA.notes.matchUsedWords(String(text || ''), words) || [];
  }

  function buildUsedSet(used) {
    return new Set(
      (Array.isArray(used) ? used : [])
        .map((w) => String(typeof w === 'string' ? w : (w && w.word) || '').trim().toLowerCase())
        .filter(Boolean)
    );
  }

  function tipFor(item) {
    const pos = String((item && item.pos) || '').trim();
    const meaning = String((item && item.meaning) || '').trim();
    return [pos ? `(${pos})` : '', meaning].filter(Boolean).join(' ');
  }

  function renderBar(words, { used = [], collapsed = false, canShuffle = true, note = '' } = {}) {
    if (!Array.isArray(words) || !words.length) return '';
    const items = words.map(normItem).filter(Boolean);
    if (!items.length) return '';

    const usedSet = buildUsedSet(used);
    const hitCount = items.filter((w) => usedSet.has(w.word.toLowerCase())).length;
    const hasHits = hitCount > 0;

    return html`
      <section class="sw-targets${collapsed ? ' is-collapsed' : ''}" aria-label="Từ mục tiêu FSRS">
        <div class="sw-targets__head">
          <div class="sw-targets__title">
            ${TA.icon('target', { size: 14 })}
            <span class="xs">Từ mục tiêu (FSRS)</span>
            <span
              class="chip ${hasHits ? 'chip--accent' : 'chip--outline'} sw-targets__count"
              data-sw-targets-count
              ${hasHits ? '' : 'hidden'}
            >${hitCount}/${items.length}</span>
          </div>
          <div class="row-wrap sw-targets__actions">
            ${canShuffle ? html`
              <button type="button" class="btn btn--ghost btn--sm" data-sw-targets-shuffle>
                ${TA.icon('repeat', { size: 14 })}<span>Đổi từ</span>
              </button>` : ''}
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              data-sw-targets-toggle
              aria-expanded="${!collapsed}"
            >${TA.icon(collapsed ? 'eye' : 'eye-off', { size: 14 })}<span>${collapsed ? 'Hiện' : 'Ẩn'}</span></button>
          </div>
        </div>
        <div class="sw-targets__list" data-sw-targets-list ${collapsed ? 'hidden' : ''}>
          ${items.map((item) => {
            const isUsed = usedSet.has(item.word.toLowerCase());
            const tip = tipFor(item);
            return html`
              <span
                class="chip sw-target-chip${isUsed ? ' is-used' : ''}"
                data-sw-target-word="${item.word}"
                ${tip ? html`title="${tip}"` : ''}
              >
                <span class="sw-target-chip__icon" data-sw-target-icon aria-hidden="true" ${isUsed ? '' : 'hidden'}>${TA.icon('check', { size: 12 })}</span>
                <strong class="sw-target-chip__word" lang="en">${item.word}</strong>
                ${item.meaning ? html`<span class="sw-target-chip__meaning">${item.meaning}</span>` : ''}
              </span>`;
          })}
        </div>
        ${!collapsed && note ? html`<p class="xs muted sw-targets__note">${note}</p>` : ''}
      </section>`;
  }

  /** Cập nhật trạng thái .is-used và bộ đếm tại chỗ khi đang gõ (không vẽ lại DOM). */
  function updateBar(container, words, text) {
    if (!container || !Array.isArray(words) || !words.length) return [];
    const items = words.map(normItem).filter(Boolean);
    const used = match(text, items);
    const usedSet = buildUsedSet(used);
    const hitCount = items.filter((w) => usedSet.has(w.word.toLowerCase())).length;

    container.querySelectorAll('[data-sw-target-word]').forEach((chip) => {
      const w = String(chip.dataset.swTargetWord || '').trim().toLowerCase();
      const isUsed = usedSet.has(w);
      chip.classList.toggle('is-used', isUsed);
      const ic = chip.querySelector('[data-sw-target-icon]');
      if (ic) ic.hidden = !isUsed;
    });

    const countEl = container.querySelector('[data-sw-targets-count]');
    if (countEl) {
      countEl.hidden = hitCount === 0;
      if (hitCount > 0) {
        countEl.textContent = `${hitCount}/${items.length}`;
        countEl.className = 'chip chip--accent sw-targets__count';
      }
    }
    return used;
  }

  function renderReviewSummary(words, text) {
    if (!Array.isArray(words) || !words.length) return '';
    const items = words.map(normItem).filter(Boolean);
    if (!items.length) return '';

    const used = match(text, items);
    const usedSet = buildUsedSet(used);
    const hitCount = items.filter((w) => usedSet.has(w.word.toLowerCase())).length;

    return html`
      <section class="card sw-targets-review" aria-label="Từ mục tiêu FSRS đã vận dụng">
        <div class="sw-targets-review__head">
          <span class="small sw-targets-review__label">
            ${TA.icon('target', { size: 14 })}
            <span>Từ mục tiêu FSRS đã vận dụng: <strong>${hitCount}/${items.length}</strong></span>
          </span>
        </div>
        <div class="row-wrap sw-targets-review__chips">
          ${items.map((item) => {
            const isUsed = usedSet.has(item.word.toLowerCase());
            const tip = tipFor(item);
            return html`
              <span
                class="chip ${isUsed ? 'sw-target-chip is-used' : 'chip--outline sw-target-chip'}"
                ${tip ? html`title="${tip}"` : ''}
              >
                ${isUsed ? TA.icon('check', { size: 12 }) : ''}
                <strong class="sw-target-chip__word" lang="en">${item.word}</strong>
                ${item.meaning ? html`<span class="sw-target-chip__meaning">${item.meaning}</span>` : ''}
              </span>`;
          })}
        </div>
      </section>`;
  }

  TA.activeVocab = {
    pick,
    storageKey,
    saveForSession,
    loadForSession,
    match,
    renderBar,
    updateBar,
    renderReviewSummary,
  };
})(window.TA);
