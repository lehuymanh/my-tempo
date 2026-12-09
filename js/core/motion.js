/**
 * Chuyển động tinh tế, luôn tôn trọng prefers-reduced-motion: reduce.
 *   TA.motion.reduced()
 *   TA.motion.pulse(el, 'is-pop', 260)
 *   TA.motion.stagger(root, '[data-widget]')
 *   TA.motion.countUp(el, to, { duration: 220, suffix: '' })
 */
(function (TA) {
  'use strict';

  function reduced() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    try { return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch { return true; }
  }

  function pulse(el, cls = 'is-pop', ms = 260) {
    if (!el || !el.classList || reduced()) return;
    if (el._pulseT) clearTimeout(el._pulseT);
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    el._pulseT = setTimeout(() => {
      el._pulseT = 0;
      if (el.isConnected) el.classList.remove(cls);
    }, ms);
  }

  function stagger(root, selector, { step = 28, cap = 6 } = {}) {
    if (!root || typeof root.querySelectorAll !== 'function' || reduced()) return;
    const list = [...root.querySelectorAll(selector)].slice(0, cap);
    list.forEach((el, i) => {
      if (el.style && typeof el.style.setProperty === 'function') el.style.setProperty('--stagger', `${i * step}ms`);
      el.classList && el.classList.add('motion-in');
    });
  }

  function countUp(el, to, { duration = 220, suffix = '' } = {}) {
    if (!el) return;
    const target = Number(to);
    if (!Number.isFinite(target)) { el.textContent = `${to ?? ''}${suffix}`; return; }
    const end = Math.round(target);
    if (reduced() || typeof requestAnimationFrame !== 'function' || duration <= 0 || end === 0) {
      el.textContent = `${end}${suffix}`;
      return;
    }
    const nowFn = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
    const t0 = nowFn();
    const step = (now) => {
      const p = Math.min(1, ((now || nowFn()) - t0) / duration);
      const eased = 1 - ((1 - p) ** 3);
      el.textContent = `${Math.round(end * eased)}${suffix}`;
      if (p < 1 && el.isConnected !== false) requestAnimationFrame(step);
      else el.textContent = `${end}${suffix}`;
    };
    requestAnimationFrame(step);
  }

  TA.motion = { reduced, pulse, stagger, countUp };
})(window.TA);
