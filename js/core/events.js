/**
 * Bus sự kiện tối giản — giao tiếp lỏng giữa các mô-đun.
 *   TA.bus.on('store:change', fn) → hàm huỷ
 *   TA.bus.emit('store:change', payload)
 */
(function (TA) {
  'use strict';

  const handlers = new Map();

  function on(event, fn) {
    if (!handlers.has(event)) handlers.set(event, new Set());
    handlers.get(event).add(fn);
    return () => off(event, fn);
  }
  function off(event, fn) {
    const set = handlers.get(event);
    if (set) set.delete(fn);
  }
  function emit(event, payload) {
    const set = handlers.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try { fn(payload); } catch (err) { console.error(`[bus] ${event}`, err); }
    }
  }

  TA.bus = { on, off, emit };
})(window.TA);
