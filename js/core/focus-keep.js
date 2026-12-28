/** Lưới giữ tiêu điểm bàn phím khi vẽ lại/xoá/khoá nút; buông tay khi nhấn Tab đi ra hoặc thao tác bằng chuột. */
(function (TA) {
  'use strict';

  const noop = { settle() {} };
  if (typeof document === 'undefined' || typeof MutationObserver !== 'function' || !document.addEventListener) { TA.focusKeep = noop; return; }

  const WAIT_MS = 15000;
  const LAYER = 'dialog, .panel, .palette';
  let last = null;      // { el, layer, scope, key, chain, path, hold, until }
  let outer = null;     // nút ngoài hộp thoại, trước khi hộp thoại mở
  let moving = false;
  let tabAt = 0;        // lúc nhấn Tab gần nhất
  let pointerAt = 0;    // lúc bấm chuột/chạm gần nhất

  const root = () => document.getElementById('app-main');
  const shown = (n) => !!n && n.isConnected && n.getClientRects().length > 0;
  const usable = (n) => shown(n) && !n.disabled;
  const path = () => (TA.router && TA.router.current ? TA.router.current.path : '');

  function record(el) {
    const layer = el.closest(LAYER);
    const scope = layer || root();
    const chain = [];
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { chain.push(n); if (n === scope) break; }
    return { el, layer, scope, key: scope && TA.router ? TA.router.focusKey(el, scope) : null, chain, path: path(), hold: null, until: 0, pointer: false };
  }

  function move(el, caret) {
    moving = true;
    try {
      el.focus({ preventScroll: true });
      if (caret && caret.start != null && el.setSelectionRange) { try { el.setSelectionRange(caret.start, caret.end); } catch { /* input không hỗ trợ */ } }
    } finally { moving = false; }
  }

  /** Tạm đặt tiêu điểm ở một khung: khung chỉ nhận tiêu điểm trong lúc đó. */
  function rest(box) {
    if (!box.hasAttribute('tabindex')) {
      box.setAttribute('tabindex', '-1');
      box.setAttribute('data-focus-rest', '');
      box.addEventListener('blur', () => { box.removeAttribute('tabindex'); box.removeAttribute('data-focus-rest'); }, { once: true });
    }
    last.hold = box;
    move(box);
  }

  function check() {
    if (!last || moving) return;
    const a = document.activeElement;
    if (a && a !== document.body && a !== last.hold && a !== root()) return;
    if (last.path !== path() || (last.until && Date.now() > last.until)) { last = null; return; }
    if (usable(last.el)) { if (a !== last.el) move(last.el); return; }
    if (last.pointer) { last = null; return; }   // chuột bấm nút rồi nút mất đi: để tiêu điểm ở <body>
    const hit = last.scope && last.scope.isConnected && TA.router ? TA.router.findByKey(last.key, last.scope) : null;
    if (usable(hit)) { const caret = last.key; last = record(hit); move(hit, caret); return; }
    if (!last.until) last.until = Date.now() + WAIT_MS;
    if (last.hold && a === last.hold && shown(a)) return;
    const box = last.chain.find(shown);
    if (box) { if (a !== box) rest(box); return; }
    if (last.layer && outer) { last = outer; outer = null; check(); }   // hộp thoại đã đóng mà nút mở nó cũng không còn
  }

  document.addEventListener('focusin', (e) => {
    const el = e.target;
    if (moving || !el || el === document.body || el === root() || (el.closest && el.closest('.toasts'))) return;
    const next = record(el);
    next.pointer = Date.now() - pointerAt < 400;   // tiêu điểm đến do bấm chuột, không phải do bàn phím
    if (next.layer && last && last.layer !== next.layer) outer = last;
    else if (!next.layer) outer = null;
    last = next;
  });
  document.addEventListener('focusout', (e) => {
    const el = e.target;
    // Tab đi quá nút cuối: tiêu điểm ra khỏi trang (không sang phần tử nào), đó là ý người học
    if (!moving && last && !e.relatedTarget && Date.now() - tabAt < 300) { last = null; return; }
    if (moving || !last || last.el !== el) return;
    // Nút vẫn còn, vẫn bấm được mà tiêu điểm về <body>: người học (hoặc trang) chủ động bỏ
    queueMicrotask(() => { if (last && last.el === el && document.activeElement === document.body && usable(el)) last = null; });
  });
  document.addEventListener('pointerdown', () => { pointerAt = Date.now(); if (last && last.until) last = null; }, true);
  document.addEventListener('keydown', (e) => {
    pointerAt = 0;   // đã chuyển sang bàn phím
    if (e.key === 'Tab') tabAt = Date.now();
    else if (last && last.pointer && document.activeElement === last.el) last.pointer = false;   // bàn phím tác động lên nút đó
  }, true);

  const start = () => new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'open'] });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });

  TA.focusKeep = {
    settle() { if (last && document.activeElement === document.body && usable(last.el)) last = null; },
  };
})(window.TA);
