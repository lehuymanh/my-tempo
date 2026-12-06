/**
 * Bôi đen chữ tiếng Anh → nút nổi "+ Thẻ" mở form thêm từ điền sẵn từ & câu ví dụ.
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
    btn.innerHTML = String(html`${TA.icon('plus', { size: 14 })}<span>Thẻ</span>`);
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const picked = { ...current };
      hide();
      if (!picked.word || !TA.forms || !TA.forms.vocab) return;
      TA.forms.vocab({
        preset: { word: picked.word, example: picked.sentence },
        sessionId: picked.sessionId || undefined,
      });
    });
    document.body.appendChild(btn);
  }

  function selForbidden(sel) {
    const a = document.activeElement;
    if (a && a !== document.body && ((a.closest && a.closest('input, textarea, select')) || a.isContentEditable === true)) return true;
    const n = sel.anchorNode;
    const e = n && (n.nodeType === 1 ? n : n.parentElement);
    return !!(e && e.closest && e.closest('.sel-card-btn, .mw-ui, .panel, dialog[open], .palette, input, textarea, select, [contenteditable]'));
  }

  function contextText(range, word) {
    const n = range.startContainer;
    const el = n && (n.nodeType === 1 ? n : n.parentElement);
    const blk = el && el.closest ? el.closest('p, li, td, th, blockquote, div, section, article, main') : el;
    const text = blk ? blk.textContent || '' : '';
    return TA.notes && TA.notes.extractSentence ? TA.notes.extractSentence(text, word) : '';
  }

  function update() {
    if (typeof document === 'undefined' || !document.body) { hide(); return; }
    if (TA.mw && TA.mw.locked && TA.mw.locked()) { hide(); return; }
    const sel = typeof window !== 'undefined' && window.getSelection && window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount || selForbidden(sel)) { hide(); return; }
    const word = TA.notes && TA.notes.cleanSelection ? TA.notes.cleanSelection(sel.toString()) : '';
    if (!word) { hide(); return; }
    const range = sel.getRangeAt(0);
    const rects = range.getClientRects ? range.getClientRects() : [];
    const rect = (rects && rects.length ? rects[rects.length - 1] : null) || range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { hide(); return; }
    ensureBtn();
    if (!btn) return;
    const touch = coarse();
    const pillW = touch ? 80 : 68;
    const pillH = touch ? 44 : 32;
    const mwOn = !!(TA.mw && TA.mw.settings && TA.mw.settings().selection);
    const at = placePill(rect, mwOn, pillW, pillH, num(window.innerWidth, 1024), num(window.innerHeight, 768), touch);
    const cur = TA.router && TA.router.current;
    const sessionId = cur && cur.page && cur.page.id === 'session' ? (cur.params && cur.params.id) || null : null;
    current = { word, sentence: contextText(range, word), sessionId };
    btn.style.left = `${at.x}px`;
    btn.style.top = `${at.y}px`;
    btn.setAttribute('aria-label', `Tạo thẻ từ vựng cho “${word}”`);
    btn.title = `Tạo thẻ từ vựng cho “${word}”`;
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

  TA.selCard = { placePill, hide };
})(window.TA);
