/**
 * Bôi đen chữ tiếng Anh → nút nổi "Tra" mở ô tra tại chỗ (tắt "Ô tra tại chỗ" thì là "+ Thẻ" mở form điền sẵn).
 * Tự tránh đè biểu tượng tra nhanh Merriam-Webster (.mw-sel) và ẩn khi thi ở chế độ Thi thật hoặc khi in.
 */
(function (TA) {
  'use strict';

  const U = TA.util;
  const { html } = TA.h;
  const SEL_DELAY = 290;
  let btn = null;
  let timer = 0;
  let ptrDown = false;
  let current = { word: '', sentence: '', sessionId: null };

  const inline = () => {
    try { return !!(TA.lookup && TA.srs.up(TA.store.get()).lookupInline); } catch { return false; }
  };
  const PILL_ADD = () => String(html`${TA.icon('plus', { size: 14 })}<span>Thẻ</span>`);
  const PILL_LOOK = () => String(html`${TA.icon('lookup', { size: 14 })}<span>Tra</span>`);

  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const coarse = () => typeof window !== 'undefined' && window.matchMedia
    && window.matchMedia('(pointer: coarse), (any-pointer: coarse)').matches;

  function placePill(rect, mwOn, pillW, pillH, vw, vh, touch) {
    const gap = touch ? 30 : 6;
    const mwSize = touch ? 44 : 32;
    let y = rect.bottom + gap;
    if (y + Math.max(pillH, mwSize) > vh - 8) y = rect.top - Math.max(pillH, mwSize) - gap;
    y = Math.round(U.clamp(y, 8, Math.max(8, vh - pillH - 8)));

    let x;
    if (mwOn) {
      const mwX = Math.round(U.clamp(rect.right - mwSize / 2, 8, Math.max(8, vw - mwSize - 8)));
      x = mwX - pillW - 6;
      if (x < 8) x = mwX + mwSize + 6;
    } else {
      x = Math.round(rect.right - pillW / 2);
    }
    x = Math.round(U.clamp(x, 8, Math.max(8, vw - pillW - 8)));
    return { x, y };
  }

  function hide() {
    clearTimeout(timer);
    current = { word: '', sentence: '', sessionId: null };
    if (btn) btn.hidden = true;
  }

  function ensureBtn() {
    if (btn || typeof document === 'undefined' || !document.body) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sel-card-btn';
    btn.hidden = true;
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const picked = { ...current };
      hide();
      if (!picked.word) return;
      if (inline()) { TA.lookup.open(picked); return; }
      if (!TA.forms || !TA.forms.vocab) return;
      TA.forms.vocab({
        preset: { word: picked.word, example: picked.sentence, exampleNote: picked.blank ? 'Câu này còn chỗ trống (___) nên Nhịp không lấy làm ví dụ. Bạn có thể tự gõ câu hoàn chỉnh vào đây.' : '' },
        sessionId: picked.sessionId || undefined,
      });
    });
    document.body.appendChild(btn);
  }

  const CTX_SEL = '[data-sel-ctx], .prose, .mistake__q, .dict-diff, .sw-guide-sample, .sw-sample-text, .sw-transcript, .sw-w-answer, p, li, blockquote, article, section';
  const FALLBACK_SEL = 'td, th, div, main';
  const FORBIDDEN_SEL = '.sel-card-btn, .lk, .mw-ui, .panel, dialog[open], .palette, input, textarea, select, [contenteditable]';

  function isLocked() {
    if (TA.mw && TA.mw.locked && TA.mw.locked()) return true;
    if (TA.router && typeof TA.router.isExamLocked === 'function') return TA.router.isExamLocked();
    try {
      const cur = TA.router && TA.router.current;
      if (!cur || !cur.page) return false;
      if (cur.page.id === 'sw-speaking-practice' || cur.page.id === 'sw-writing-practice') return true;
      if (cur.page.id !== 'exam') return false;
      const st = TA.store && TA.store.get ? TA.store.get() : null;
      const ex = st && TA.exercises && TA.exercises.get(st, cur.params && cur.params.id);
      const run = ex && ex.examRun;
      return !!run && run.mode !== 'luyen';
    } catch { return false; }
  }

  function resolveSessionId(cur, state) {
    if (!cur || !cur.page) return null;
    const pid = cur.page.id;
    const id = cur.params && cur.params.id;
    if (!id) return null;
    if (pid === 'session') return id;
    if ((pid === 'quiz' || pid === 'exam') && state && TA.exercises && TA.exercises.get) {
      return (TA.exercises.get(state, id) && TA.exercises.get(state, id).sessionId) || null;
    }
    if (pid === 'dictation' && state && TA.dictations && TA.dictations.get) {
      return (TA.dictations.get(state, id) && TA.dictations.get(state, id).sessionId) || null;
    }
    return null;
  }

  function nodeForbidden(n) {
    const e = n && (n.nodeType === 1 ? n : n.parentElement);
    return !!(e && e.closest && e.closest(FORBIDDEN_SEL));
  }

  function selForbidden(sel) {
    const a = document.activeElement;
    if (a && a !== document.body && ((a.closest && a.closest('input, textarea, select')) || a.isContentEditable === true)) return true;
    return nodeForbidden(sel.anchorNode) || nodeForbidden(sel.focusNode);
  }

  function cleanBlockText(el) {
    if (!el) return '';
    const explicit = el.getAttribute && el.getAttribute('data-sel-text');
    if (explicit) return String(explicit).replace(/\s+/g, ' ').trim();
    if (el.cloneNode && el.querySelector && el.querySelector('.sr-only, .dw__typed, .dw--extra')) {
      const copy = el.cloneNode(true);
      copy.querySelectorAll('.sr-only, .dw__typed, .dw--extra').forEach((node) => node.remove());
      return String(copy.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return String(el.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function contextText(range, word) {
    if (!range || !TA.notes || !TA.notes.extractSentence) return '';
    const n = range.startContainer;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (!el) return '';
    const blk = el.closest ? (el.closest(CTX_SEL) || el.closest(FALLBACK_SEL) || el) : el;
    let out = TA.notes.extractSentence(cleanBlockText(blk), word);
    if (!out && blk && blk.parentElement && blk.parentElement.closest) {
      const parent = blk.parentElement.closest(CTX_SEL);
      if (parent && parent !== blk) out = TA.notes.extractSentence(cleanBlockText(parent), word);
    }
    return out;
  }

  /** Đoạn đang bôi đen là câu đề còn chỗ trống (nên không có câu ví dụ). */
  function blankContext(range) {
    const n = range && range.startContainer;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    const blk = el && el.closest ? el.closest(CTX_SEL) : null;
    return !!blk && /_{2,}|-{4,}/.test(cleanBlockText(blk));
  }

  /** Từ, câu, buổi học và vị trí của đoạn đang bôi đen; không tra được thì null. */
  function selected() {
    if (typeof document === 'undefined' || !document.body || isLocked()) return null;
    const sel = typeof window !== 'undefined' && window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || selForbidden(sel)) return null;
    const word = TA.notes && TA.notes.cleanSelection ? TA.notes.cleanSelection(sel.toString()) : '';
    if (!word) return null;
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects ? range.getClientRects() : [];
    const rect = (rects && rects.length ? rects[rects.length - 1] : null) || range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return null;
    const st = TA.store && TA.store.get ? TA.store.get() : null;
    const sentence = contextText(range, word);
    return {
      word, sentence, sessionId: resolveSessionId(TA.router && TA.router.current, st), blank: !sentence && blankContext(range),
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
    };
  }

  function update() {
    const got = selected();
    if (!got) { hide(); return; }
    const { word, rect } = got;
    ensureBtn();
    if (!btn) return;
    const touch = coarse();
    const pillW = touch ? 80 : 68;
    const pillH = touch ? 44 : 32;
    const look = inline();
    const mwOn = !look && !!(TA.mw && TA.mw.settings && TA.mw.settings().selection);
    const at = placePill(rect, mwOn, pillW, pillH, num(window.innerWidth, 1024), num(window.innerHeight, 768), touch);
    current = got;
    btn.style.left = `${at.x}px`;
    btn.style.top = `${at.y}px`;
    const label = look ? `Tra “${word}”` : `Tạo thẻ từ vựng cho “${word}”`;
    btn.innerHTML = look ? PILL_LOOK() : PILL_ADD();
    btn.setAttribute('aria-label', label);
    btn.title = label;
    btn.hidden = false;
  }

  const sched = (ms) => { clearTimeout(timer); timer = setTimeout(update, ms); };

  if (typeof document !== 'undefined') {
    document.addEventListener('selectionchange', () => { hide(); if (!ptrDown) sched(SEL_DELAY); });
    document.addEventListener('pointerdown', (e) => {
      if (!btn || !btn.contains(e.target)) { ptrDown = true; hide(); }
    }, true);
    const up = () => { if (ptrDown) { ptrDown = false; sched(50); } };
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('blur', () => { ptrDown = false; hide(); });
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', () => { if (current.word) { hide(); sched(SEL_DELAY); } }, { capture: true, passive: true });
  }
  if (TA.bus && TA.bus.on) TA.bus.on('route:change', hide);

  TA.selCard = { placePill, hide, resolveSessionId, contextText, selected };
})(window.TA);
