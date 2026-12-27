/**
 * Khởi động ứng dụng:
 *   1. nạp dữ liệu (TA.store.init)
 *   2. áp giao diện sáng/tối
 *   3. đồng bộ nội dung lớp (data/content.js) nếu có
 *   4. dựng khung: điều hướng, menu nhanh, chỉ báo lưu, tab bar di động
 *   5. khởi động router
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const $ = (sel) => document.querySelector(sel);

  function patchBadge(el, txt, animate) {
    let b = el.querySelector('.nav-link__badge');
    if (!txt) {
      if (b) { b.textContent = ''; b.hidden = true; }
      return;
    }
    if (!b) {
      b = document.createElement('span');
      b.className = 'nav-link__badge';
      el.appendChild(b);
    }
    const prev = b.hidden ? '' : b.textContent;
    b.hidden = false;
    b.setAttribute('aria-label', `${txt} mục`);
    if (prev !== txt) {
      b.textContent = txt;
      if (animate && TA.motion) TA.motion.pulse(b);
    }
  }

  /** Số trên thanh các trang cùng nhóm (đầu trang): vá tại chỗ khi dữ liệu đổi mà trang không vẽ lại. */
  function patchSubnav(state) {
    const main = $('#app-main');
    const bar = main && main.querySelector ? main.querySelector('.section-nav') : null;
    if (!bar) return;
    bar.querySelectorAll('[data-nav-id]').forEach((a) => {
      const b = a.querySelector('.subnav__badge');
      if (!b) return;
      const page = TA.registry.pages().find((p) => p.id === a.dataset.navId);
      const txt = TA.nav.badgeText(TA.nav.badge(page, state));
      b.hidden = !txt;
      if (b.textContent !== txt) b.textContent = txt;
    });
  }

  function khacMenu() {
    return html`${TA.nav.khacItems().map((i) => (i.sep ? html`<div class="menu__sep"></div>`
      : i.cmd ? html`<button type="button" class="menu__item" data-cmd="${i.cmd}">${TA.icon(i.icon)}${i.label}</button>`
        : html`<a class="menu__item" href="${i.href}">${TA.icon(i.icon)}${i.label}</a>`))}`;
  }

  /**
   * Thanh điều hướng theo nhóm (TA.nav): Hôm nay · Luyện · Kho · Tiến độ · Khác. Bấm tên nhóm mở trang đầu của nhóm; các
   * trang khác trong nhóm nằm ở thanh đầu trang. Khác là menu thả (máy tính) hoặc bảng trượt (điện thoại).
   */
  function renderNav() {
    const state = TA.store.get();
    const cur = TA.router.current?.page?.id;
    const curSection = TA.nav.sectionOf(cur);
    const sections = TA.nav.sections();
    const sig = sections.map((s) => `${s.id}:${s.menu ? '' : TA.nav.entry(s.id)}`).join(',')
      + `|${TA.nav.khacItems().map((i) => i.label || '-').join(',')}`;
    const badgeOf = (s) => TA.nav.badgeText(TA.nav.sectionBadge(s, state));
    const mark = (el, on) => { if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); };

    // Vá tại chỗ aria-current & badge để giữ nguyên nút <a> và tránh nhấp nháy khi chuyển trang/đồng bộ
    const mainEl = $('#main-nav');
    if (mainEl) {
      const initial = mainEl.dataset.navSig !== sig;
      if (initial) {
        mainEl.dataset.navSig = sig;
        mainEl.innerHTML = String(html`${sections.map((s) => (s.menu
          ? html`<div class="menu-wrap"><button type="button" class="nav-link" data-nav-id="${s.id}" data-menu-toggle aria-controls="menu-khac" aria-expanded="false" title="${s.label}">${TA.icon(s.icon)}<span class="nav-label">${s.label}</span></button>
            <div class="menu menu--start" id="menu-khac" hidden>${khacMenu()}</div></div>`
          : html`<a class="nav-link" data-nav-id="${s.id}" href="#${TA.nav.entry(s.id)}" title="${s.label}">${TA.icon(s.icon)}<span class="nav-label">${s.label}</span></a>`))}`);
      }
      sections.forEach((s) => {
        const a = mainEl.querySelector(`[data-nav-id="${s.id}"]`);
        if (!a) return;
        mark(a, curSection === s.id);
        if (!s.menu) patchBadge(a, badgeOf(s), !initial);
      });
    }

    const tabEl = $('#tabbar');
    if (tabEl) {
      const initialM = tabEl.dataset.navSig !== sig;
      if (initialM) {
        tabEl.dataset.navSig = sig;
        tabEl.innerHTML = String(html`<div class="tabbar__inner">
          ${sections.map((s) => (s.menu
            ? html`<button type="button" class="tab-link" data-nav-id="${s.id}" data-khac-sheet>${TA.icon(s.icon)}<span>${s.label}</span></button>`
            : html`<a class="tab-link" data-nav-id="${s.id}" href="#${TA.nav.entry(s.id)}">${TA.icon(s.icon)}<span>${s.label}</span></a>`))}
        </div>`);
      }
      sections.forEach((s) => {
        const a = tabEl.querySelector(`[data-nav-id="${s.id}"]`);
        if (!a) return;
        mark(a, curSection === s.id);
        if (!s.menu) patchBadge(a, badgeOf(s), !initialM);
      });
    }

    patchSubnav(state);
  }

  function khacSheet() {
    // "Thoát Nhịp" (vạch + nút) luôn là mục cuối: Tìm kiếm của bảng trượt đứng trước nó
    const all = TA.nav.khacItems();
    const tail = all.length > 1 && all[all.length - 1].cmd === 'exit' ? all.slice(-2) : [];
    const row = (i) => (i.sep ? html`<div class="menu__sep"></div>`
      : i.cmd ? html`<button type="button" class="menu__item" data-close data-sheet-cmd="${i.cmd}" style="padding:12px">${TA.icon(i.icon)}${i.label}</button>`
        : html`<a class="menu__item" href="${i.href}" data-close style="padding:12px">${TA.icon(i.icon)}${i.label}</a>`);
    TA.ui.panel({
      title: 'Khác',
      body: html`<nav class="stack-sm" aria-label="Khác">${all.slice(0, all.length - tail.length).map(row)}
        <div class="menu__sep"></div>
        <button type="button" class="menu__item" data-close data-sheet-cmd="search" style="padding:12px">${TA.icon('search')}Tìm kiếm</button>${tail.map(row)}</nav>`,
      onMount(el) {
        el.querySelectorAll('[data-sheet-cmd]').forEach((b) => b.addEventListener('click', () => {
          const id = b.dataset.sheetCmd;
          if (id === 'search') { setTimeout(TA.palette.open, 50); return; }
          const c = TA.registry.commands().find((x) => x.id === id);
          if (c) setTimeout(() => c.run(), 50);
        }));
      },
    });
  }

  // Dữ liệu đổi khi đang gõ (lưu lặng lẽ từng phím): gom lại, chỉ tính lại số trên thanh điều hướng sau khi ngừng gõ
  const NAV_QUIET_MS = 400;
  let navTimer = 0;
  function navAfterChange(quiet) {
    clearTimeout(navTimer);
    navTimer = 0;
    if (!quiet) { renderNav(); return; }
    navTimer = setTimeout(() => { navTimer = 0; TA.nav.invalidate(); renderNav(); }, NAV_QUIET_MS);
  }

  // Ô ngày (type=date) hiện theo định dạng của trình duyệt: máy đặt tiếng Anh thấy tháng/ngày/năm (UX-03). Không đổi kiểu ô
  // (lịch chọn ngày, bàn phím vẫn như cũ), chỉ đọc lại ngày đã chọn bằng tiếng Việt ngay dưới ô để không nhầm 03/12 với 12/03.
  function bindDateHints() {
    const update = (el) => {
      if (!el || el.tagName !== 'INPUT' || el.type !== 'date') return;
      const text = el.value ? `Đã chọn: ${TA.util.fmtDate(el.value)}` : '';
      el.title = text;
      const field = el.closest('.field');
      if (!field) return;
      let hint = field.querySelector('.date-hint');
      if (!hint) {
        if (!text) return;
        hint = document.createElement('span');
        hint.className = 'field__hint date-hint';
        el.insertAdjacentElement('afterend', hint);
      }
      hint.textContent = text;
    };
    for (const ev of ['focusin', 'input', 'change']) document.addEventListener(ev, (e) => update(e.target));
  }

  function bindMenus() {
    document.addEventListener('click', (e) => {
      const toggle = e.target.closest('[data-menu-toggle]');
      // Menu chuột phải của linh vật tự đóng (Esc, bấm ngoài, tiêu điểm đi nơi khác); chạm giữ trên cảm ứng sinh click giả ngay
      // lúc nhấc ngón nên ở đây không được ẩn nó.
      document.querySelectorAll('.menu:not(.linh-vat__menu)').forEach((m) => {
        if (!toggle || m.id !== toggle.getAttribute('aria-controls')) { m.hidden = true; }
      });
      document.querySelectorAll('[data-menu-toggle]').forEach((t) => {
        if (t !== toggle) t.setAttribute('aria-expanded', 'false');
      });
      if (toggle) {
        const m = document.getElementById(toggle.getAttribute('aria-controls'));
        if (m) {
          m.hidden = !m.hidden;
          toggle.setAttribute('aria-expanded', String(!m.hidden));
          if (!m.hidden) m.querySelector('.menu__item')?.focus();
        }
      }
      const cmd = e.target.closest('[data-cmd]');
      if (cmd && cmd.closest('.menu')) {
        // Trả focus về nút mở menu trước: panel mở ra sẽ nhớ nút này để trả focus khi đóng
        document.querySelector(`[aria-controls="${cmd.closest('.menu').id}"]`)?.focus();
        const c = TA.registry.commands().find((x) => x.id === cmd.dataset.cmd);
        if (c) c.run();
      }
      if (e.target.closest('[data-khac-sheet]')) khacSheet();
      if (e.target.closest('[data-open-palette]')) TA.palette.open();
    });
    // Mũi tên, Home, End chuyển giữa các mục của menu đang mở
    document.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const menu = e.target.closest && e.target.closest('.menu:not([hidden])');
      if (!menu) return;
      const items = Array.from(menu.querySelectorAll('.menu__item')).filter((i) => !i.disabled);
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement);
      let next = 0;
      if (e.key === 'ArrowDown') next = (at + 1) % items.length;
      else if (e.key === 'ArrowUp') next = at <= 0 ? items.length - 1 : at - 1;
      else if (e.key === 'End') next = items.length - 1;
      items[next].focus();
    });
    // Tab hoặc click ra ngoài thì đóng menu (focus rời cả nút mở lẫn menu)
    document.addEventListener('focusin', (e) => {
      document.querySelectorAll('[data-menu-toggle][aria-expanded="true"]').forEach((t) => {
        const m = document.getElementById(t.getAttribute('aria-controls'));
        if (m && !m.contains(e.target) && e.target !== t) {
          m.hidden = true;
          t.setAttribute('aria-expanded', 'false');
        }
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      // Đóng menu đang mở, đặt lại aria-expanded và trả focus về nút mở nếu focus đang ở trong menu
      document.querySelectorAll('[data-menu-toggle][aria-expanded="true"]').forEach((t) => {
        const m = document.getElementById(t.getAttribute('aria-controls'));
        const inside = m && m.contains(document.activeElement);
        t.setAttribute('aria-expanded', 'false');
        if (inside) t.focus();
      });
      document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
    });
  }

  function bindSaveState() {
    const el = $('#save-state');
    if (!el) return;
    const label = el.querySelector('.save-state__label');
    let t;
    const settle = (ms = 1800) => {
      clearTimeout(t);
      t = setTimeout(() => {
        el.dataset.state = 'idle';
        if (label) label.textContent = 'Lưu trên máy';
      }, ms);
    };
    // Một đợt lỗi giống hệt chỉ toast một lần (máy chủ tự thử lại liên tục)
    let shownError = '';
    TA.bus.on('store:save', ({ state, error, retry }) => {
      el.dataset.state = state;
      clearTimeout(t);
      if (state === 'saving') { if (label) label.textContent = 'Đang lưu…'; }
      else if (state === 'saved') { shownError = ''; el.removeAttribute('title'); if (label) label.textContent = 'Đã lưu'; settle(1800); }
      else if (state === 'error') {
        if (label) label.textContent = retry ? 'Chưa lưu, đang thử lại' : 'Lỗi lưu';
        if (error) el.setAttribute('title', error);
        if (error !== shownError) { shownError = error; TA.ui.toast(error, { type: 'error', timeout: 8000 }); }
      }
    });
    TA.bus.on('sync:state', ({ state }) => {
      clearTimeout(t);
      if (state === 'offline') {
        el.dataset.state = 'offline';
        if (label) label.textContent = 'Đang kết nối lại…';
      } else if (state === 'synced' || state === 'online') {
        el.dataset.state = 'synced';
        if (label) label.textContent = 'Đã đồng bộ';
        settle(2000);
      }
    });
  }

  function syncContent() {
    if (!TA.content.available()) return null;
    // track: chế độ máy chủ ghi lại bản ghi nào đồng bộ đổi; chỉ lưu khi có đổi
    const report = TA.store.track((s) => TA.content.sync(s, window.TA_CONTENT));
    if (report.changed) TA.store.update(() => {}, { quiet: true, reason: 'content-sync' });
    return report;
  }

  /** Báo nội dung lớp mới vừa đồng bộ (toast kèm nút mở buổi hoặc bài có đáp án mới). */
  function announceContent(report) {
    const msg = report && TA.content.summarize(report);
    if (!msg) return;
    // Đang thi: không chen thông báo vào phòng thi. Thoát hay nộp bài không đổi địa chỉ trang, nên hỏi lại định kỳ tới khi rời phòng thi
    if (document.querySelector('.exam.is-running')) {
      setTimeout(() => announceContent(report), 1500);
      return;
    }
    const state = TA.store.get();
    // Bài đã làm vừa có đáp án mới: chỉ thẳng tới bài để chấm lại (nút ở màn hình giới thiệu bài)
    const ex = (report.exercisesUpdatedIds || []).map((id) => TA.exercises.get(state, id))
      .find((e) => e && e.status === 'done' && TA.exercises.staleCount(e) > 0);
    const first = report.sessionsAdded[0] || report.sessionsUpdated[0] || report.sessionsLinked[0];
    const s = first && state.sessions.find((x) => x.contentId === first);
    // Đề thi thử mở phòng thi (cũng có nút chấm lại), bài khác mở màn làm bài (TA.exam.routeFor)
    const action = ex ? { label: 'Mở bài', run: () => TA.router.navigate(TA.exam.routeFor(ex) || `/quiz/${ex.id}`) }
      : s ? { label: 'Mở', run: () => TA.router.navigate(`/session/${s.id}`) } : null;
    const extra = ex ? `. “${ex.title}” có đáp án mới: mở bài để chấm lại` : '';
    TA.ui.toast(`Nội dung lớp: ${msg}${extra}`, { type: 'info', timeout: ex ? 12000 : 7000, action });
  }

  /**
   * Nạp lại data/content.js (sau npm run build hoặc khi AI vừa thêm bài) mà không tải lại trang: chèn lại thẻ script
   * (chạy được cả trên file://, fetch thì không), đồng bộ nếu hash đổi. Máy chủ báo qua SSE; file:// thì kiểm tra khi
   * người học quay lại tab.
   */
  let reloading = false;
  function reloadContent() {
    if (reloading || typeof document === 'undefined') return;
    reloading = true;
    const before = window.TA_CONTENT && window.TA_CONTENT.hash;
    const el = document.createElement('script');
    el.src = `data/content.js?t=${Date.now()}`;
    const done = () => {
      reloading = false;
      el.remove();
      const now = window.TA_CONTENT && window.TA_CONTENT.hash;
      if (!now || now === before) return;
      const report = syncContent();
      if (report && report.changed) announceContent(report);
    };
    el.onload = done;
    el.onerror = done;
    document.head.appendChild(el);
  }

  async function boot() {
    const ver = $('[data-app-version]');
    if (ver) ver.textContent = TA.version;
    await TA.store.init();
    // Buổi “Sắp học” đã qua ngày → coi như đã học (người học vẫn đổi được sang Vắng/Nghỉ)
    if (TA.store.track((s) => TA.sessions.settlePast(s))) TA.store.update(() => {}, { quiet: true, reason: 'settle-past' });
    let appliedTheme = TA.store.get().settings.theme;
    TA.theme.apply(appliedTheme);
    let appliedMotion = TA.store.get().settings.motion;
    TA.motion && TA.motion.apply(appliedMotion);

    const report = syncContent();

    $('#brand-mark').innerHTML = String(TA.logo(32)); // đúng khung 32 của SVG: không co lẻ điểm ảnh (vỡ nét ở màn tỉ lệ 100%)
    bindMenus();
    bindDateHints();
    bindSaveState();
    // Router luôn phát route:change sau mỗi lần vẽ; thêm nav:sync & store:change để badge và giao diện đồng bộ tức thì
    TA.bus.on('route:change', renderNav);
    TA.bus.on('route:change', () => TA.nav.reveal($('#app-main .section-nav')));
    TA.bus.on('nav:sync', renderNav);
    TA.router.setPageTop((page) => TA.nav.subnav(page, TA.store.get()));
    TA.bus.on('store:change', (p) => {
      const st = TA.store.get()?.settings;
      const nextTheme = st?.theme;
      if (nextTheme && nextTheme !== appliedTheme) {
        appliedTheme = nextTheme;
        TA.theme.apply(appliedTheme);
      }
      const nextMotion = st?.motion;
      if (nextMotion && nextMotion !== appliedMotion) {
        appliedMotion = nextMotion;
        TA.motion && TA.motion.apply(appliedMotion);
      }
      navAfterChange(!!(p && p.quiet));
    });

    TA.router.start($('#app-main'));
    document.documentElement.classList.remove('is-loading');

    // Lời báo để lại trước khi tải lại trang (Cài đặt → Xoá dữ liệu có xoá sách, bài học: nội dung trong trang đã cũ)
    let flash = null;
    try { flash = sessionStorage.getItem('nhip:flash'); sessionStorage.removeItem('nhip:flash'); } catch { /* chế độ riêng tư */ }
    if (flash) TA.ui.toast(flash, { timeout: 9000 });

    // Đã có dữ liệu tự nhập (không tính dữ liệu mẫu): xin trình duyệt giữ lâu dài, để không bị xoá khi máy
    // thiếu dung lượng. Chrome, Edge tự quyết không hỏi; không hỗ trợ (vd. file:// ở vài trình duyệt) thì bỏ qua.
    const cur = TA.store.get();
    if ([cur.sessions, cur.vocab, cur.exercises].some((list) => list.some((x) => !x.sample))) TA.storage.persistence({ ask: true });

    // Dữ liệu trong trình duyệt hỏng (không đọc được JSON): store đã cất bản hỏng và bắt đầu trống.
    // Hỏi sau init vì sự kiện 'store:corrupt' phát ra trước khi app kịp nghe.
    const bad = TA.store.corrupted();
    if (bad) {
      TA.ui.toast(`Dữ liệu cũ bị lỗi định dạng${bad.key ? ` và đã được cất riêng (${bad.key})` : ''}. Ứng dụng bắt đầu với dữ liệu trống. Có bản sao lưu thì vào Cài đặt → Dữ liệu → Khôi phục từ tệp.`,
        { type: 'error', timeout: 15000, action: { label: 'Mở Cài đặt', run: () => TA.router.navigate('/settings') } });
    }

    announceContent(report);

    // Qua nửa đêm khi trang vẫn mở: số liệu "theo ngày" và buổi vừa qua ngày phải tính lại như lúc mở ứng dụng
    let today = TA.util.todayISO();
    const checkDay = () => {
      const d = TA.util.todayISO();
      if (d === today) return;
      today = d;
      if (TA.store.track((s) => TA.sessions.settlePast(s))) TA.store.update(() => {}, { quiet: true, reason: 'settle-past' });
      TA.router.refresh();
    };
    setInterval(checkDay, 30000).unref?.(); // Node (test vm): không giữ tiến trình
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkDay(); });
    window.addEventListener('focus', checkDay);

    // Nội dung lớp mới (build, AI thêm bài): máy chủ báo qua SSE; file:// thì xem lại khi người học quay lại tab
    TA.bus.on('content:changed', reloadContent);
    if (TA.storage.mode !== 'server') {
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reloadContent(); });
    }
  }

  boot().catch((err) => {
    console.error(err);
    const main = $('#app-main');
    main.innerHTML = `<div class="empty"><div class="empty__title">Không khởi động được ứng dụng</div><p class="empty__text">${TA.h.esc(err.message)}</p></div>`;
  });
})(window.TA);
