/**
 * Chuyển động 3 mức ('full' | 'subtle' | 'off'), luôn tôn trọng prefers-reduced-motion: reduce.
 *   TA.motion.LEVELS
 *   TA.motion.apply('full' | 'subtle' | 'off')
 *   TA.motion.level() / isFull() / reduced()
 *   TA.motion.scrollBehavior()   // 'smooth' | 'auto' cho cuộn do người học bấm trong trang
 *   TA.motion.pulse(el, 'is-pop', 260)
 *   TA.motion.stagger(root, '[data-widget]')
 *   TA.motion.countUp(el, to, { duration: 220, suffix: '' })
 */
(function (TA) {
  'use strict';

  const LEVELS = Object.freeze(['full', 'subtle', 'off']);
  const STORAGE_KEY = 'nhip-toeic:motion';
  const normalize = (m) => (LEVELS.includes(m) ? m : 'full');

  let mode = 'full';
  try {
    const attr = typeof document !== 'undefined' && document.documentElement && document.documentElement.getAttribute
      ? document.documentElement.getAttribute('data-motion') : null;
    if (LEVELS.includes(attr)) mode = attr;
    else if (typeof localStorage !== 'undefined' && typeof localStorage.getItem === 'function') {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (LEVELS.includes(saved)) mode = saved;
    }
  } catch { /* localStorage bị chặn */ }

  function osReduced() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
    try { return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches; }
    catch { return true; }
  }

  function apply(next) {
    mode = normalize(next);
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.setAttribute) {
      document.documentElement.setAttribute('data-motion', mode);
    }
    try {
      if (typeof localStorage !== 'undefined' && typeof localStorage.setItem === 'function') {
        localStorage.setItem(STORAGE_KEY, mode);
      }
    } catch { /* localStorage bị chặn */ }
    return mode;
  }

  function level() {
    if (osReduced() || mode === 'off') return 'off';
    return mode;
  }

  function isFull() {
    return level() === 'full';
  }

  function reduced() {
    return level() === 'off';
  }

  /** Cho `scrollIntoView`/`scrollTo` do người học bấm trong trang: 'smooth' khi chuyển động Đầy đủ hoặc Nhẹ, 'auto' khi Tắt hoặc hệ điều hành giảm chuyển động. Đổi trang, Back, vẽ lại không dùng: về chỗ ngay. */
  function scrollBehavior() {
    return level() === 'off' ? 'auto' : 'smooth';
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
    if (!root || typeof root.querySelectorAll !== 'function' || !isFull()) return;
    const list = [...root.querySelectorAll(selector)].slice(0, cap);
    list.forEach((el, i) => {
      if (el.style && typeof el.style.setProperty === 'function') el.style.setProperty('--stagger', `${i * step}ms`);
      el.classList && el.classList.add('motion-in');
    });
  }

  function countUp(el, to, { duration = 220, suffix = '' } = {}) {
    if (!el) return;
    if (el._countRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(el._countRaf);
    }
    el._countRaf = 0;
    const target = Number(to);
    if (!Number.isFinite(target)) { el.textContent = `${to ?? ''}${suffix}`; return; }
    const end = Math.round(target);
    if (!isFull() || typeof requestAnimationFrame !== 'function' || duration <= 0 || end === 0) {
      el.textContent = `${end}${suffix}`;
      return;
    }
    const nowFn = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
    const t0 = nowFn();
    const step = (now) => {
      const p = Math.min(1, ((now || nowFn()) - t0) / duration);
      const eased = 1 - ((1 - p) ** 3);
      el.textContent = `${Math.round(end * eased)}${suffix}`;
      if (p < 1 && el.isConnected !== false) el._countRaf = requestAnimationFrame(step);
      else {
        el._countRaf = 0;
        el.textContent = `${end}${suffix}`;
      }
    };
    el._countRaf = requestAnimationFrame(step);
  }

  TA.motion = { LEVELS, apply, level, isFull, reduced, scrollBehavior, pulse, stagger, countUp };
})(window.TA);
