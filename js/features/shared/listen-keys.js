/** Phím nghe một tay A/S/D/Q (TA.listenKeys): câu trước, nghe lại, câu sau, xem chữ 2 giây. Không dùng khi thi. */
(function (TA) {
  'use strict';

  const { html, attr } = TA.h;

  const PEEK_MS = 2000;
  const ACTIONS = [['a', 'prev', 'Câu trước'], ['s', 'replay', 'Nghe lại'], ['d', 'next', 'Câu sau'], ['q', 'peek', 'Xem chữ 2 giây']];
  const LAYERS = '.panel, .dialog[open], dialog[open], .palette, .lk';
  const FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

  const locked = () => !!(TA.router && TA.router.isExamLocked && TA.router.isExamLocked());
  const inField = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '') || !!t.isContentEditable || !!(t.closest && t.closest(FIELDS)));

  /** Gắn phím và nút [data-listen] của bar(); tự gỡ khi ctx.cleanup. */
  function bind(ctx, opts = {}) {
    const off = new Set((opts.disable || []).map((k) => String(k).toLowerCase()));
    const allowed = () => !locked() && !(typeof opts.when === 'function' && !opts.when());
    const run = (key, name, e) => {
      if (off.has(key) || typeof opts[name] !== 'function') return;
      if (e.preventDefault) e.preventDefault();
      opts[name](e);
    };
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.keyCode === 229) return;
      const key = String(e.key || '').toLowerCase();
      const action = ACTIONS.find((x) => x[0] === key);
      if (!action || inField(e.target) || document.querySelector(LAYERS) || !allowed()) return;
      run(key, action[1], e);
    };
    document.addEventListener('keydown', onKey);
    ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    ctx.on('click', '[data-listen]', (e, b) => {
      const action = ACTIONS.find((x) => x[1] === b.dataset.listen);
      if (action && allowed()) run(action[0], action[1], e);
    });
  }

  /** Bốn nút nghe; prev/replay/next/peek = false thì khoá nút, phím trong disable thì không vẽ. */
  function bar(opts = {}) {
    if (locked()) return '';
    const off = new Set((opts.disable || []).map((k) => String(k).toLowerCase()));
    return html`<div class="row-wrap listen-bar" role="group" aria-label="Phím nghe">
      ${ACTIONS.filter(([key]) => !off.has(key)).map(([key, name, label]) => html`<button type="button" class="btn btn--sm btn--ghost listen-bar__btn" data-listen="${name}" aria-keyshortcuts="${key.toUpperCase()}"${attr('disabled', opts[name] === false)}${name === 'peek' ? attr('data-peeking', !!opts.peeking) : ''}>${label} <kbd>${key.toUpperCase()}</kbd></button>`)}
    </div>`;
  }

  /** Xem chữ rồi tự che: show(khoá, mở, đóng) trả true khi là lần xem mới; đang mở cùng khoá thì chỉ gia hạn. */
  function peekController(ctx, ms = PEEK_MS) {
    let timer = 0;
    let shown = null;
    const stop = () => { if (timer) clearTimeout(timer); timer = 0; };
    const hide = () => {
      stop();
      const prev = shown;
      shown = null;
      if (prev) prev.close();
    };
    const arm = () => { stop(); timer = setTimeout(hide, ms); };
    ctx.cleanup(() => { stop(); shown = null; });
    return {
      show(key, open, close) {
        if (shown && shown.key === key) { arm(); return false; }
        hide();
        shown = { key, close };
        open();
        arm();
        return true;
      },
      isShowing: (key) => !!shown && shown.key === key,
      hide,
    };
  }

  TA.listenKeys = { bind, bar, peekController, PEEK_MS };
})(window.TA);
