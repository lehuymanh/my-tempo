/**
 * Hash router — chạy được qua file://.
 *   #/                     → page path '/'
 *   #/session/abc?tab=notes → path '/session/:id', params {id:'abc'}, query {tab:'notes'}
 *
 * Mỗi lần vẽ, trang nhận `ctx`:
 *   ctx.params, ctx.query, ctx.state (dữ liệu hiện tại)
 *   ctx.on(event, selector, handler)   — uỷ quyền sự kiện, tự gỡ khi rời trang
 *   ctx.cleanup(fn)                    — đăng ký hàm dọn dẹp
 *   ctx.rerender()                     — vẽ lại trang hiện tại
 *   ctx.navigate(path, {replace})      — chuyển trang
 *   ctx.setQuery(obj)                  — đổi query, giữ nguyên trang
 *   ctx.guard(fn, { keepDom })         — hỏi trước khi rời trang khi fn() trả về lời nhắn. keepDom: nội dung chưa lưu nằm
 *                                        trong ô gõ, nên đổi query (vẽ lại cùng trang) cũng hỏi, và dữ liệu đổi không vẽ đè
 *
 * Trang có thể khai báo `focus(ctx) → boolean`: true thì bật chế độ tập trung
 * (body.is-focus ẩn điều hướng, chân trang, tab bar).
 *
 * TA.router.setPageTop(fn(page, ctx) → SafeHTML|''): phần chung đặt đầu mọi trang (app.js: thanh các trang cùng nhóm
 * điều hướng). Không gọi khi trang ở chế độ tập trung.
 */
(function (TA) {
  'use strict';

  let root = null;
  let current = null;       // { page, params, query, path }
  let cleanups = [];
  let leaveGuard = null;
  let guardKeepDom = false; // ctx.guard(fn, { keepDom: true }): chữ chưa lưu nằm trong DOM, vẽ lại cùng trang cũng làm mất
  let bypassGuard = false;
  let syncNotified = false;
  let lastHash = typeof location !== 'undefined' ? (location.hash || '#/') : '#/';
  // Vị trí của mục lịch sử đang xem, ghi vào history.state.nhipIdx của từng mục. Back/Forward bị trang chặn (ctx.guard) thì
  // quay về đúng mục cũ bằng history.go(±n): không ghi đè mục nào, chuỗi Back giữ nguyên (W3-V9).
  let navIdx = null;
  let reverting = null;   // hash đang quay về sau khi chặn Back/Forward: hashchange của lần quay về không vẽ lại trang
  let prompt = null;      // hộp hỏi rời trang đang mở: { go }. Lần rời mới trong lúc hỏi chỉ đổi đích, không mở hộp thứ hai
  const VT_WAIT_MS = 250; // chờ hiệu ứng chuyển trang bắt đầu tối đa chừng này rồi đổi trang luôn
  let renderSeq = 0;      // chống callback startViewTransition cũ ghi đè lần chuyển trang mới hơn
  let currentFocusMode = false;
  let pageTop = null;
  const compiled = new Map();
  // Phòng thi & phòng luyện Speaking/Writing/đánh mốc giữ tĩnh tuyệt đối (Q4): tuyệt đối không chạy View Transitions
  const STATIC_PAGE_IDS = new Set(['exam', 'sw-speaking-practice', 'sw-writing-practice', 'sw-marker']);
  function isStaticRoute(path, page) {
    if (page && STATIC_PAGE_IDS.has(page.id)) return true;
    const p = String(path || '');
    return /^\/(?:exam|sw\/speaking|sw\/writing|sw\/marker)(?:\/|$)/.test(p);
  }
  // Giải mã URL an toàn: '%' lẻ (vd. #/vocab?q=50%) giữ nguyên thay vì làm sập router
  const safe = (fn, s) => { try { return fn(s); } catch { return s; } };
  // Cuộn do người học bấm trong trang: trượt khi được phép; đổi trang, Back và vẽ lại về chỗ ngay (không dùng cái này)
  const scrollBehavior = () => (TA.motion && TA.motion.scrollBehavior ? TA.motion.scrollBehavior() : 'auto');

  async function confirmLeave(msg) {
    const opts = (msg && typeof msg === 'object')
      ? { title: 'Rời trang này?', confirmLabel: 'Rời đi', cancelLabel: 'Ở lại', danger: true, ...msg }
      : { title: 'Rời trang này?', message: String(msg), confirmLabel: 'Rời đi', cancelLabel: 'Ở lại', danger: true };
    if (TA.ui && typeof TA.ui.confirm === 'function') return !!(await TA.ui.confirm(opts));
    return typeof confirm === 'function' ? confirm(opts.message || opts.title) : true;
  }

  /** Hỏi rời trang một lần; đồng ý thì chạy go của lần rời mới nhất (W3-V8: Back nhiều lần không chồng hộp hỏi). */
  function ask(msg, go) {
    if (prompt) { prompt.go = go; return; }
    prompt = { go };
    confirmLeave(msg).then((ok) => {
      const p = prompt;
      prompt = null;
      if (ok && p) { bypassGuard = true; p.go(); }
    }, () => { prompt = null; });
  }

  const hist = () => (typeof history !== 'undefined' && history ? history : null);
  const here = () => (typeof location === 'undefined' ? '#/' : (location.href || location.hash || '#/'));
  function entryIdx() {
    const h = hist();
    const st = h && h.state;
    return st && typeof st === 'object' && Number.isInteger(st.nhipIdx) ? st.nhipIdx : null;
  }
  /** Sau mỗi lần vẽ: mục đã có vị trí thì nhận lại; mục mới (đổi hash) đứng ngay sau mục trước. */
  function stampEntry() {
    const h = hist();
    if (!h || typeof h.replaceState !== 'function') return;
    const i = entryIdx();
    if (i != null) { navIdx = i; return; }
    navIdx = navIdx == null ? Math.max(0, (Number(h.length) || 1) - 1) : navIdx + 1;
    const st = h.state && typeof h.state === 'object' ? h.state : {};
    try { h.replaceState({ ...st, nhipIdx: navIdx }, '', here()); } catch { /* bỏ qua */ }
  }

  function compile(pattern) {
    if (compiled.has(pattern)) return compiled.get(pattern);
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/\/:([\w]+)/g, (_, k) => { keys.push(k); return '/([^/]+)'; }) + '/?$');
    const c = { re, keys };
    compiled.set(pattern, c);
    return c;
  }

  function parseHash() {
    const h = safe(decodeURI, location.hash.replace(/^#/, '')) || '/';
    if (h[0] !== '/') return { path: '/', query: {}, anchor: h };   // #app-main… không phải trang
    const [main, anchor = ''] = h.split('#');      // #/settings#lich-lop → cuộn tới #lich-lop
    const [path, qs = ''] = main.split('?');
    const query = Object.fromEntries(new URLSearchParams(qs));
    return { path: path || '/', query, anchor };
  }

  /**
   * Đích `dest` ('/notes?id=a') có cần hỏi trang đang mở (ctx.guard) không. Khác đường dẫn: luôn hỏi. Cùng đường dẫn
   * nhưng khác query: chỉ hỏi khi trang khai báo keepDom, vì lần vẽ lại sẽ xoá chữ đang gõ trong ô.
   */
  function leavesPage(dest) {
    if (!current) return true;
    const [main] = String(dest || '/').split('#');
    const [p, qs = ''] = main.split('?');
    if ((p || '/') !== current.path) return true;
    if (!guardKeepDom) return false;
    const a = Object.fromEntries(new URLSearchParams(safe(decodeURI, qs)));
    const b = current.query || {};
    const ka = Object.keys(a);
    return ka.length !== Object.keys(b).length || ka.some((k) => a[k] !== b[k]);
  }

  function match(path) {
    for (const page of TA.registry.pages()) {
      if (!page.path) continue;
      const { re, keys } = compile(page.path);
      const m = path.match(re);
      if (m) {
        const params = {};
        keys.forEach((k, i) => { params[k] = safe(decodeURIComponent, m[i + 1]); });
        return { page, params };
      }
    }
    const nf = TA.registry.pages().find((p) => p.id === 'not-found');
    return { page: nf, params: {} };
  }

  function runCleanups() {
    leaveGuard = null;
    guardKeepDom = false;
    syncNotified = false;
    for (const fn of cleanups) { try { fn(); } catch (e) { console.error(e); } }
    cleanups = [];
  }

  function buildCtx(page, params, query, path, animate = true) {
    const ctx = {
      page, params, query, path, animate,
      get state() { return TA.store.get(); },
      on(event, selector, handler, opts) {
        const listener = (e) => {
          const el = e.target.closest(selector);
          if (el && root.contains(el)) handler(e, el);
        };
        root.addEventListener(event, listener, opts);
        cleanups.push(() => root.removeEventListener(event, listener, opts));
      },
      cleanup(fn) { cleanups.push(fn); },
      guard(fn, { keepDom = false } = {}) {
        leaveGuard = typeof fn === 'function' ? fn : null;
        guardKeepDom = !!(leaveGuard && keepDom);
      },
      rerender: () => render({ keepScroll: true }),
      navigate,
      setQuery(patch, { replace = true } = {}) {
        const q = { ...query, ...patch };
        Object.keys(q).forEach((k) => (q[k] == null || q[k] === '') && delete q[k]);
        const qs = new URLSearchParams(q).toString();
        navigate(path + (qs ? `?${qs}` : ''), { replace });
      },
    };
    return ctx;
  }

  // ---------- Giữ tiêu điểm bàn phím qua các lần vẽ lại ----------
  const cssStr = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));

  /**
   * Khoá nhận diện một điều khiển trong `scope` (thẻ + id/name/href/data-*),
   * để tìm lại "cùng nút" sau khi trang vẽ lại. Không có thuộc tính nào → null.
   */
  function focusKey(el, scope) {
    if (!el || !scope || el === scope || !el.attributes || !scope.contains(el)) return null;
    const attrs = [...el.attributes].filter((a) => a.name === 'id' || a.name === 'name' || a.name === 'href' || (a.name.startsWith('data-') && a.name !== 'data-autofocus'));
    if (!attrs.length) return null;
    const sel = el.localName + attrs.map((a) => `[${a.name}="${cssStr(a.value)}"]`).join('');
    let start = null, end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch { /* input không hỗ trợ */ }
    try { return { sel, i: Math.max(0, [...scope.querySelectorAll(sel)].indexOf(el)), start, end }; } catch { return null; }
  }
  function findByKey(key, scope) {
    if (!key || !scope) return null;
    try { return scope.querySelectorAll(key.sel)[key.i] || null; } catch { return null; }
  }

  function render({ keepScroll = false } = {}) {
    const { path, query, anchor } = parseHash();
    const { page, params } = match(path);
    if (!page) return;
    const seq = ++renderSeq;
    const scrollY = window.scrollY;
    const prevPage = current ? current.page : null;
    const prevPath = current ? current.path : '';
    const sameRoute = current && current.path === path && current.page === page;
    const navigated = !!current && !keepScroll && !sameRoute;     // tính trước khi `current` đổi
    const animate = !(keepScroll || sameRoute);
    if (TA.focusKeep) TA.focusKeep.settle();
    const a = document.activeElement;
    const inPage = !!a && root.contains(a);                         // gồm cả chính #app-main
    const inLayer = !!a && !!a.closest && !!a.closest('.panel, dialog, .palette'); // không giành tiêu điểm của panel/hộp thoại
    const focus = (keepScroll || sameRoute) ? focusKey(a, root) : null;
    const prevFocusMode = currentFocusMode || !!(document.body && document.body.classList && typeof document.body.classList.contains === 'function' && document.body.classList.contains('is-focus'));

    runCleanups();
    const leaving = current && current.page !== page;
    if (leaving && current.page.unmount) { try { current.page.unmount(); } catch (e) { console.error(e); } }

    const ctx = buildCtx(page, params, query, path, animate);
    current = { page, params, query, path, ctx };

    let view;
    try {
      view = page.render(ctx);
    } catch (err) {
      console.error(`[router] render ${page.id}`, err);
      view = TA.h.html`<div class="empty"><div class="empty__title">Không hiển thị được trang này</div><p class="empty__text">${err.message}</p><a class="btn" href="#/">Về Hôm nay</a></div>`;
    }

    // Chế độ tập trung (ôn thẻ, làm bài, phòng thi/luyện): tính SAU render, vì render có thể đổi trạng thái trang
    // (vd. ôn tập bỏ lượt dở khi đổi buổi) mà focus() đọc
    let focusMode = false;
    try { focusMode = !!(page.focus && page.focus(ctx)); } catch (err) { console.error(err); }

    let top = '';
    if (pageTop && !focusMode) {
      try { top = pageTop(page, ctx) || ''; } catch (err) { console.error('[router] pageTop', err); }
    }

    if (typeof location !== 'undefined') lastHash = location.hash || '#/';
    stampEntry();
    bypassGuard = false;

    const commitDom = (viaVT) => {
      const staticPage = !animate || viaVT || isStaticRoute(path, page);
      root.innerHTML = `<div class="page${staticPage ? ' page--static' : ''}" data-page="${page.id}">${top}${view}</div>`;
      root.firstElementChild.style.animation = staticPage ? 'none' : '';

      try { page.mount && page.mount(root.firstElementChild, ctx); } catch (err) { console.error(`[router] mount ${page.id}`, err); }

      const title = typeof page.title === 'function' ? page.title(ctx) : page.title;
      document.title = title ? `${title} · Nhịp TOEIC` : 'Nhịp — Sổ học TOEIC';

      if (keepScroll || sameRoute) window.scrollTo(0, scrollY);
      else window.scrollTo(0, 0);
      if (anchor && !keepScroll) {
        requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ behavior: sameRoute ? scrollBehavior() : 'auto', block: 'start' }));   // liên kết mục lục cùng trang trượt; đổi trang tới ngay
      }

      // Tiêu điểm: cùng điều khiển cũ → [data-autofocus] → chính vùng nội dung (tabindex=-1).
      // Không để rơi về <body> khi vẽ lại hay chuyển trang. mount() đã tự đặt tiêu điểm thì giữ nguyên.
      const now = document.activeElement;
      const mountFocused = !!now && now !== root && root.contains(now);
      if (!inLayer && !mountFocused) {
        const hit = findByKey(focus, root);
        const same = hit && !hit.disabled ? hit : null;   // nút vừa bị khoá (vd. đáp án sau Kiểm tra) không nhận tiêu điểm
        const af = root.querySelector('[data-autofocus]');
        let el = null;
        if (inPage) el = same || af || root;
        else if (navigated) el = af || root;
        else if (!a || a === document.body) el = af;
        if (el) {
          el.focus({ preventScroll: true });
          if (el === same && focus.start != null && el.setSelectionRange) {
            try { el.setSelectionRange(focus.start, focus.end); } catch { /* input không hỗ trợ */ }
          }
        }
      }

      currentFocusMode = focusMode;
      document.body && document.body.classList && typeof document.body.classList.toggle === 'function' && document.body.classList.toggle('is-focus', focusMode);
      TA.bus.emit('route:change', { page, params, query, path });
    };

    const reduced = !!(TA.motion && typeof TA.motion.reduced === 'function' && TA.motion.reduced());
    const useVT = !!(
      navigated && animate && !reduced
      && !isStaticRoute(prevPath, prevPage) && !isStaticRoute(path, page)
      && !prevFocusMode && !focusMode
      && typeof document !== 'undefined' && typeof document.startViewTransition === 'function'
      && document.visibilityState !== 'hidden'
    );

    if (useVT) {
      let called = false;
      try {
        const vt = document.startViewTransition(() => {
          if (called) return;   // đã đổi trang vì chờ quá lâu
          called = true;
          if (seq === renderSeq) commitDom(true);
        });
        // Trình duyệt chỉ gọi hàm trên sau khi chụp xong khung hình cũ. Máy chậm (vừa mở máy, card màn hình yếu) có thể mất hơn
        // nửa giây, và trong lúc đó trang cũ đứng im như bị treo: quá hạn thì đổi trang luôn, bỏ hiệu ứng.
        setTimeout(() => {
          if (called) return;
          called = true;
          if (seq === renderSeq) commitDom(false);
          try { if (vt && typeof vt.skipTransition === 'function') vt.skipTransition(); } catch { /* đã xong */ }
        }, VT_WAIT_MS);
        if (vt) {
          if (vt.ready && typeof vt.ready.catch === 'function') vt.ready.catch(() => {});
          if (vt.updateCallbackDone && typeof vt.updateCallbackDone.catch === 'function') vt.updateCallbackDone.catch(() => {});
          if (vt.finished && typeof vt.finished.catch === 'function') vt.finished.catch(() => {});
        }
        return;
      } catch {
        if (!called && seq === renderSeq) commitDom(false);
        return;
      }
    }
    commitDom(false);
  }

  function navigate(path, { replace = false } = {}) {
    const target = `#${path}`;
    const nextPath = String(path || '/').split('?')[0].split('#')[0] || '/';
    // Thay mục lịch sử (setQuery) vẫn vẽ lại trang: trang keepDom có chữ chưa lưu thì cũng hỏi
    const risky = replace ? (guardKeepDom && leavesPage(path)) : (!current || nextPath !== current.path || leavesPage(path));
    if (!bypassGuard && leaveGuard && risky) {
      const msg = leaveGuard(path);
      if (msg) {
        ask(msg, () => navigate(path, { replace }));
        return;
      }
    }
    if (replace) {
      if (typeof history !== 'undefined' && history.replaceState) history.replaceState(navIdx == null ? null : { nhipIdx: navIdx }, '', target);
      bypassGuard = false;
      render({ keepScroll: true });
    } else if (typeof location !== 'undefined' && location.hash === target) {
      bypassGuard = false;
      render();
    } else if (typeof location !== 'undefined') {
      location.hash = path;
    }
  }

  /** Liên kết trong trang (#app-main, #muc-2…) không phải route: tự chuyển tiêu điểm, không đổi hash. */
  function onAnchorClick(e) {
    if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    const href = a && a.getAttribute('href');
    if (!href) return;
    if (href.startsWith('#/')) {
      if (!bypassGuard && leaveGuard && leavesPage(href.slice(1))) {
        const msg = leaveGuard(href.slice(1));
        if (msg) {
          e.preventDefault();
          ask(msg, () => navigate(href.slice(1)));
        }
      }
      return;
    }
    e.preventDefault();
    if (href === '#') return;
    const t = document.getElementById(safe(decodeURIComponent, href.slice(1)));
    if (!t) return;
    if (!t.matches('a[href], button, input, select, textarea, [tabindex]')) t.setAttribute('tabindex', '-1');
    t.focus({ preventScroll: true });
    t.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
  }

  function start(el) {
    root = el;
    if (typeof location !== 'undefined') lastHash = location.hash || '#/';
    window.addEventListener('hashchange', () => {
      if (reverting != null) {
        const back = reverting;
        reverting = null;
        if (location.hash === back) return;   // chính lần quay về sau khi chặn: trang đang mở giữ nguyên, không vẽ lại
      }
      if (!bypassGuard && leaveGuard) {
        const { path, query } = parseHash();
        const qs = new URLSearchParams(query).toString();
        if (leavesPage(path + (qs ? `?${qs}` : ''))) {
          const msg = leaveGuard(path);
          if (msg) {
            const nextHash = location.hash;
            const h = hist();
            const i = entryIdx();
            let go;
            // Mục mới (gán location.hash, gõ địa chỉ) nằm ngay sau mục đang xem và là mục cuối
            const fresh = i == null && navIdx != null && Number(h && h.length) === navIdx + 2;
            if (h && typeof h.go === 'function' && navIdx != null && ((i != null && i !== navIdx) || fresh)) {
              // Back/Forward (hoặc mục mới): về lại đúng mục đang xem; đồng ý rời thì đi lại đúng số bước đó
              const delta = fresh ? -1 : navIdx - i;
              reverting = lastHash;
              h.go(delta);
              go = () => h.go(-delta);
            } else {
              // Không rõ vị trí (mục cũ chưa đánh số): mục này mang lại địa chỉ trang đang mở
              if (h && h.replaceState) {
                if (navIdx != null) navIdx += 1;
                h.replaceState(navIdx == null ? null : { nhipIdx: navIdx }, '', lastHash || '#/');
              }
              go = () => { if (location.hash === nextHash) render(); else location.hash = nextHash; };
            }
            ask(msg, go);
            return;
          }
        }
      }
      bypassGuard = false;
      render();
    });
    document.addEventListener('click', onAnchorClick);
    TA.bus.on('store:change', (p) => {
      if (p && p.quiet) return;
      const reason = p && p.reason;
      // Đồng bộ từ tab khác, hoặc trang keepDom đang có chữ chưa lưu: không vẽ đè, chỉ cập nhật điều hướng.
      // Thay hoặc xoá cả dữ liệu (khôi phục sao lưu, Xoá dữ liệu) thì luôn vẽ lại: nội dung cũ không còn nữa.
      const external = reason === 'external';
      const keepDom = guardKeepDom && reason !== 'replace' && reason !== 'reset';
      if ((external || keepDom) && leaveGuard && leaveGuard(current ? current.path : '/')) {
        TA.bus.emit('nav:sync');
        if (!syncNotified) {
          syncNotified = true;
          TA.ui && TA.ui.toast && TA.ui.toast(external
            ? 'Tab khác vừa cập nhật dữ liệu — lưu nội dung đang soạn để đồng bộ.'
            : 'Dữ liệu vừa cập nhật — lưu nội dung đang soạn để trang hiện bản mới.', { type: 'info', timeout: 5000 });
        }
        return;
      }
      render({ keepScroll: true });
    });
    render();
  }

  /**
   * Vẽ lại trang đang mở vì dữ liệu "theo ngày" đổi (qua nửa đêm): trang đang soạn dở (ctx.guard) hoặc đang ở chế độ tập
   * trung (ôn thẻ, làm bài) thì chỉ cập nhật điều hướng, không vẽ đè.
   */
  function refresh() {
    if (!root || !current) return;
    const busy = (leaveGuard && leaveGuard(current.path)) || (document.body && document.body.classList && document.body.classList.contains('is-focus'));
    if (busy) { TA.bus.emit('nav:sync'); return; }
    render({ keepScroll: true });
  }

  /** Đang ở phòng thi chế độ Thi thật hoặc phòng luyện Speaking/Writing (giữ yên tĩnh). */
  function isExamLocked() {
    try {
      if (!current || !current.page) return false;
      if (current.page.id === 'sw-speaking-practice' || current.page.id === 'sw-writing-practice') return true;
      if (current.page.id !== 'exam') return false;
      const st = TA.store && TA.store.get ? TA.store.get() : null;
      const ex = st && TA.exercises && TA.exercises.get(st, current.params && current.params.id);
      const run = ex && ex.examRun;
      return !!run && run.mode !== 'luyen';
    } catch { return false; }
  }

  /**
   * Trang đang mở có phần soạn dở (ctx.guard trả lời nhắn) không: trả lời nhắn đó, hoặc null. Nút "Thoát Nhịp" (js/features/thoat.js)
   * dùng để nói rõ trong câu hỏi; không đổi trạng thái nào.
   */
  function pendingGuard() {
    if (!leaveGuard) return null;
    try { return leaveGuard('/') || null; } catch { return null; }
  }

  TA.router = {
    start, navigate, render, refresh, isExamLocked, pendingGuard,
    setPageTop(fn) { pageTop = typeof fn === 'function' ? fn : null; },
    get current() { return current; },
    parseHash, focusKey, findByKey,
  };
})(window.TA);
