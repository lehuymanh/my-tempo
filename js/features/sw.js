/**
 * Trang Nói & Viết (#/sw): kiểm tra trạng thái bộ máy Python cục bộ và hiển thị tổng quan
 * cấu trúc đề TOEIC Speaking (11 câu) & Writing (8 câu).
 */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const POLL_MS = 2000;
  const MAX_POLL_MS = 120000;
  const _sections = [];

  function registerSection(def) {
    if (!def || !def.id) return;
    const idx = _sections.findIndex((s) => s.id === def.id);
    if (idx >= 0) _sections.splice(idx, 1);
    _sections.push({ order: 50, ...def });
    _sections.sort((a, b) => (a.order ?? 50) - (b.order ?? 50));
  }

  function sections() {
    return _sections.slice();
  }

  // Trang xem lại bị router vẽ lại cả trang mỗi khi store đổi (thêm thẻ từ từ pill "+ Thẻ", ghi chú nhanh):
  // nhớ các câu đang mở và vị trí cuộn theo phiên để lần vẽ lại (nạp bất đồng bộ) không đóng hết và nhảy lên đầu.
  const reviewRows = new Map();
  const REVIEW_ROWS_MAX = 20;
  const REVIEW_SCROLL_MS = 5000;

  function saveReviewRows(key, root) {
    if (!key || !root || !root.querySelectorAll) return;
    const rows = [...root.querySelectorAll('[data-sw-qrow]')];
    if (!rows.length) return;   // chưa nạp xong: giữ bản nhớ cũ
    const open = rows.filter((el) => el.open).map((el) => Number(el.dataset.swQrow));
    reviewRows.delete(key);
    reviewRows.set(key, { open, scrollY: typeof window !== 'undefined' ? window.scrollY || 0 : 0, at: Date.now() });
    while (reviewRows.size > REVIEW_ROWS_MAX) reviewRows.delete(reviewRows.keys().next().value);
  }

  /** Lấy (và xoá) bản nhớ: { open: Set<number>, scrollY } — scrollY chỉ còn khi vừa vẽ lại (≤ 5 s). */
  function takeReviewRows(key) {
    const rec = reviewRows.get(key);
    reviewRows.delete(key);
    if (!rec) return null;
    return { open: new Set(rec.open), scrollY: Date.now() - rec.at <= REVIEW_SCROLL_MS ? rec.scrollY : null };
  }

  TA.sw = Object.assign(TA.sw || {}, {
    registerSection,
    sections,
    saveReviewRows,
    takeReviewRows,
  });

  /** Cách cài bộ máy: chỉ hiện bước của máy đang dùng; không nhận ra máy (Linux…) thì hiện cả hai. */
  function installSteps(os) {
    const { win, mac } = TA.sw.ENGINE_INSTALL;
    const back = html`xong quay lại bấm <strong>Kiểm tra lại</strong>.`;
    const winStep = html`Nhấn <kbd>Windows</kbd> + <kbd>R</kbd>, dán <code>%LOCALAPPDATA%\\Programs\\Nhip</code> rồi nhấn Enter để mở thư mục cài Nhịp, nhấp đúp <code>${win.file}</code>`;
    const macStep = html`Mở Terminal, dán lệnh <code>${mac.cmd}</code>`;
    const tools = 'tự cài uv và Python 3.12 nếu máy chưa có';
    if (os === 'win') return html`
          <p class="small muted">${winStep} (${tools}), ${back}</p>
          <p class="small muted">Hoặc mở <strong>Windows PowerShell</strong> tại thư mục Nhịp và dán lệnh:</p>
          <pre class="prompt-box sw-cmd-box">${win.cmd}</pre>`;
    if (os === 'mac') return html`
          <p class="small muted">Mở <strong>Terminal</strong> và dán lệnh sau (${tools}), ${back}</p>
          <pre class="prompt-box sw-cmd-box">${mac.cmd}</pre>`;
    return html`
          <p class="small muted">Windows: ${winStep} (${tools}).</p>
          <p class="small muted">macOS: ${macStep} (${tools}).</p>
          <p class="small muted">Cài ${back}</p>`;
  }

  function renderTaskList(kind) {
    const list = (TA.sw.TASKS || []).filter((t) => t.kind === kind);
    return html`<ul class="sw-task-list">${list.map((t) => html`
      <li class="sw-task-item">
        <div class="sw-task-item__main">
          <span class="chip chip--outline sw-task-item__q">${String(t.qRange).replace(/Q(\d)/g, 'Câu $1')}</span>
          <span class="sw-task-item__name">${t.label}</span>
        </div>
        <span class="xs muted nowrap">Tối đa ${t.maxScore} điểm/câu</span>
      </li>`)}</ul>`;
  }

  function renderOverview() {
    return html`
      <div class="grid-12 sw-structure">
        <section class="span-6 card">
          <div class="card__head">
            <h2 class="card__title">${TA.icon('mic')}TOEIC Speaking</h2>
            <span class="chip chip--accent">11 câu · tối đa ${TA.sw.RAW_MAX.speaking} điểm thô</span>
          </div>
          <p class="small muted sw-overview__desc">Thang điểm quy đổi 0–200 (8 cấp). Gồm 5 dạng bài nói theo đúng cấu trúc và thời gian chuẩn TOEIC.</p>
          ${renderTaskList('speaking')}
        </section>
        <section class="span-6 card">
          <div class="card__head">
            <h2 class="card__title">${TA.icon('pen')}TOEIC Writing</h2>
            <span class="chip chip--info">8 câu · tối đa ${TA.sw.RAW_MAX.writing} điểm thô</span>
          </div>
          <p class="small muted sw-overview__desc">Thang điểm quy đổi 0–200. Gồm 3 dạng bài viết từ đặt câu theo tranh, trả lời email đến bài luận nêu ý kiến.</p>
          ${renderTaskList('writing')}
        </section>
      </div>`;
  }

  function allTabs() {
    const regs = sections();
    if (!regs.length) return [];
    return [
      ...regs,
      {
        id: 'overview',
        label: 'Cấu trúc chuẩn TOEIC',
        icon: 'list',
        order: 999,
        render: () => renderOverview(),
      },
    ];
  }

  // Giải thích ngắn bằng chữ thường cho "bộ máy Nói & Viết"
  const ENGINE_GLOSS = 'Bộ máy Nói & Viết là phần mềm chạy trên máy bạn để nghe và chấm.';

  function renderReadyShell(st, tabs, activeId) {
    const statusBar = html`
      <section class="card card--pad-sm sw-status sw-status--ready" aria-live="polite">
        <div class="card__head sw-status__ready-head">
          <div class="row-wrap">
            <span class="chip chip--accent" title="${ENGINE_GLOSS}">${TA.icon('check')}Bộ máy Nói &amp; Viết sẵn sàng</span>
            ${st.version ? html`<span class="xs muted sw-version">Phiên bản ${st.version}</span>` : ''}
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn--ghost btn--sm" data-sw-retry>${TA.icon('repeat')}Kiểm tra lại</button>
            <button type="button" class="btn btn--ghost btn--sm" data-sw-restart>${TA.icon('bolt')}Khởi động lại bộ máy</button>
          </div>
        </div>
        ${st.message ? html`<p class="small muted sw-status__msg">${st.message}</p>` : ''}
      </section>`;

    if (!tabs.length) {
      return html`${statusBar}${renderOverview()}`;
    }

    return html`
      ${statusBar}
      <div class="sw-shell" data-sw-shell>
        <div class="tabs sw-tabs" role="tablist" aria-label="Mục Nói &amp; Viết" data-sw-tabs>
          ${tabs.map((t) => {
            const selected = t.id === activeId;
            return html`<button
              type="button"
              class="tab sw-tab"
              role="tab"
              id="sw-tab-${t.id}"
              data-sw-tab="${t.id}"
              aria-selected="${selected ? 'true' : 'false'}"
              aria-controls="sw-panel"
              tabindex="${selected ? '0' : '-1'}"
            >${t.icon ? TA.icon(t.icon) : ''}${t.label}</button>`;
          })}
        </div>
        <div class="sw-panel" id="sw-panel" role="tabpanel" aria-labelledby="sw-tab-${activeId}" data-sw-panel></div>
      </div>`;
  }

  function renderStatusCard(st) {
    if (st.state === 'loading') {
      return html`
        <section class="card sw-status" aria-live="polite" aria-busy="true">
          <div class="sw-status__head">
            <span class="sw-dot sw-dot--pulse" aria-hidden="true"></span>
            <h2 class="card__title">Đang kiểm tra bộ máy Nói &amp; Viết…</h2>
          </div>
          <p class="small muted">${ENGINE_GLOSS} Đang kết nối tới máy chủ cục bộ Nhịp để kiểm tra.</p>
        </section>`;
    }

    if (st.state === 'offline') {
      return html`
        <section class="card card--roomy sw-status sw-status--offline" aria-live="polite">
          <div class="sw-status__head">
            <span class="chip chip--outline">${TA.icon('info')}Chế độ tệp tĩnh</span>
          </div>
          <h2 class="sw-status__title">Mở Nhịp bằng biểu tượng Nhịp TOEIC để dùng Nói &amp; Viết</h2>
          <p class="small muted">Tính năng Nói &amp; Viết cần máy chủ cục bộ của Nhịp để ghi âm, phân tích phát âm và lưu bài làm trên máy của bạn. Hãy đóng tab này và bấm biểu tượng <strong>Nhịp TOEIC</strong> (lối tắt trên Desktop, Start Menu; trên Mac trong Launchpad). Chạy từ mã nguồn thì nhấp đúp <code>Nhip.cmd</code>.</p>
        </section>`;
    }

    if (st.state === 'starting') {
      return html`
        <section class="card card--roomy sw-status sw-status--starting" aria-live="polite">
          <div class="sw-status__head">
            <span class="chip chip--info"><span class="sw-dot sw-dot--pulse" aria-hidden="true"></span>Đang khởi động</span>
          </div>
          <h2 class="sw-status__title">Bộ máy Nói &amp; Viết đang khởi động…</h2>
          <p class="small muted">${ENGINE_GLOSS}</p>
          <p class="small muted">${st.message || 'Bộ máy đang nạp mô hình nhận dạng giọng nói và chấm bài. Trang sẽ tự cập nhật mỗi 2 giây (tối đa 2 phút).'}</p>
          <div class="row-wrap sw-status__actions">
            <button type="button" class="btn btn--sm" data-sw-retry>${TA.icon('repeat')}Kiểm tra lại</button>
          </div>
        </section>`;
    }

    if (st.state === 'missing') {
      return html`
        <section class="card card--roomy sw-status sw-status--missing" aria-live="polite">
          <div class="sw-status__head">
            <span class="chip chip--warn">${TA.icon('alert')}Chưa cài bộ máy</span>
          </div>
          <h2 class="sw-status__title">Chưa cài bộ máy Nói &amp; Viết</h2>
          <p class="small muted">${ENGINE_GLOSS}</p>
          ${st.message && !/^Chưa cài bộ máy/.test(st.message) ? html`<p class="small muted">${st.message}</p>` : ''}
          ${installSteps(TA.sw.osName())}
          <div class="row-wrap sw-status__actions">
            ${TA.sw.osName() === 'other' ? '' : html`<button type="button" class="btn btn--primary btn--sm" data-sw-copy-cmd>${TA.icon('copy')}Sao chép lệnh</button>`}
            <button type="button" class="btn btn--sm" data-sw-retry>${TA.icon('repeat')}Kiểm tra lại</button>
          </div>
        </section>`;
    }

    if (st.state === 'stopped') {
      return html`
        <section class="card card--roomy sw-status sw-status--stopped" aria-live="polite">
          <div class="sw-status__head">
            <span class="chip chip--warn">${TA.icon('info')}Đang dừng</span>
          </div>
          <h2 class="sw-status__title">Bộ máy Nói &amp; Viết đang dừng</h2>
          <p class="small muted">${ENGINE_GLOSS}</p>
          <p class="small muted">${st.message || 'Bộ máy Nói & Viết hiện không chạy. Đóng mọi trang Nhịp, chờ khoảng 2 phút để Nhịp tự tắt, rồi bấm biểu tượng Nhịp TOEIC để mở lại và bấm Kiểm tra lại.'}</p>
          <div class="row-wrap sw-status__actions">
            <button type="button" class="btn btn--primary btn--sm" data-sw-restart>${TA.icon('bolt')}Khởi động lại bộ máy</button>
            <button type="button" class="btn btn--sm" data-sw-retry>${TA.icon('repeat')}Kiểm tra lại</button>
          </div>
        </section>`;
    }

    if (st.state === 'ready') {
      return renderReadyShell(st, [], '');
    }

    return html`
      <section class="card card--roomy sw-status sw-status--error" aria-live="polite">
        <div class="sw-status__head">
          <span class="chip chip--danger">${TA.icon('alert')}Gặp lỗi</span>
        </div>
        <h2 class="sw-status__title">Không kết nối được bộ máy Nói &amp; Viết</h2>
        <p class="small muted">${ENGINE_GLOSS}</p>
        <p class="small muted">${st.message || 'Bộ máy Nói & Viết gặp lỗi. Đóng mọi trang Nhịp, chờ khoảng 2 phút để Nhịp tự tắt, rồi bấm biểu tượng Nhịp TOEIC để mở lại.'}</p>
        ${st.detail ? html`<details class="sw-status__detail"><summary class="xs muted">Xem chi tiết kỹ thuật</summary><pre class="prompt-box xs">${st.detail}</pre></details>` : ''}
        <p class="xs muted">Gợi ý: xem nhật ký máy chủ trong tệp <code>du-lieu/nhat-ky/may-chu.log</code> ở thư mục Nhịp.</p>
        <div class="row-wrap sw-status__actions">
          <button type="button" class="btn btn--primary btn--sm" data-sw-restart>${TA.icon('bolt')}Khởi động lại bộ máy</button>
          <button type="button" class="btn btn--sm" data-sw-retry>${TA.icon('repeat')}Kiểm tra lại</button>
        </div>
      </section>`;
  }

  TA.registry.page({
    id: 'sw',
    path: '/sw',
    title: 'Nói & Viết',
    nav: {
      section: 'luyen', label: 'Nói & Viết', icon: 'mic', order: 55, keywords: 'speaking writing luyen noi luyen viet',
      also: ['sw-practice-queue', 'sw-review', 'sw-writing-review', 'sw-writing-edit', 'sw-writing-practice', 'sw-speaking-practice', 'sw-marker'],
    },
    render() {
      const initial = TA.sw && TA.sw.enabled
        ? { state: 'loading', message: '', version: '' }
        : { state: 'offline', message: 'Mở Nhịp bằng biểu tượng Nhịp TOEIC để dùng Nói & Viết.', version: '' };
      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Nói &amp; Viết</h1>
            <p class="page-lede">Luyện TOEIC Speaking &amp; Writing ngay trên máy của bạn: thư viện đề, phòng luyện bấm giờ, lịch sử bài làm và chấm điểm theo tiêu chí chuẩn TOEIC.</p>
          </div>
        </header>
        <div class="stack sw-body" data-sw-body>
          ${renderStatusCard(initial)}
        </div>`;
    },
    mount(root, ctx) {
      const body = root.querySelector('[data-sw-body]');
      if (!body) return;

      let alive = true;
      let timer = null;
      let ctrl = null;
      let startingSince = null;
      let activeTabId = (ctx.query && ctx.query.tab) || '';
      let sectionCleanups = [];

      const runSectionCleanups = () => {
        for (const fn of sectionCleanups) {
          try { fn(); } catch (err) { console.error(err); }
        }
        sectionCleanups = [];
      };

      const clearPending = () => {
        if (timer) { clearTimeout(timer); timer = null; }
        if (ctrl) { ctrl.abort(); ctrl = null; }
      };

      ctx.cleanup(() => {
        alive = false;
        clearPending();
        runSectionCleanups();
      });

      const makeSectionCtx = (panelEl, tabId) => ({
        page: ctx.page,
        params: ctx.params,
        query: { ...(ctx.query || {}), tab: tabId },
        path: ctx.path,
        animate: ctx.animate,
        get state() { return ctx.state; },
        on(event, selector, handler, opts) {
          const listener = (e) => {
            const hit = e.target && e.target.closest ? e.target.closest(selector) : null;
            if (hit && panelEl.contains(hit)) handler(e, hit);
          };
          panelEl.addEventListener(event, listener, opts);
          sectionCleanups.push(() => panelEl.removeEventListener(event, listener, opts));
        },
        cleanup(fn) {
          if (typeof fn === 'function') sectionCleanups.push(fn);
        },
        guard: typeof ctx.guard === 'function' ? ctx.guard : () => {},
        navigate: ctx.navigate,
        setQuery: ctx.setQuery,
        rerender: ctx.rerender,
      });

      const mountTab = (tabId, { syncUrl = false } = {}) => {
        const tabs = allTabs();
        if (!tabs.length) return;
        const sec = tabs.find((t) => t.id === tabId) || tabs[0];
        activeTabId = sec.id;

        const panelEl = body.querySelector('[data-sw-panel]');
        if (!panelEl) return;

        runSectionCleanups();

        for (const btn of body.querySelectorAll('[data-sw-tab]')) {
          const isCur = btn.dataset.swTab === sec.id;
          btn.setAttribute('aria-selected', isCur ? 'true' : 'false');
          btn.setAttribute('tabindex', isCur ? '0' : '-1');
        }
        panelEl.setAttribute('aria-labelledby', `sw-tab-${sec.id}`);

        const sCtx = makeSectionCtx(panelEl, sec.id);
        panelEl.innerHTML = String(sec.render ? sec.render(sCtx) : '');
        if (sec.mount) {
          try {
            sec.mount(panelEl, sCtx);
          } catch (err) {
            console.error(`[sw] mount section ${sec.id}`, err);
          }
        }

        if (syncUrl && typeof history !== 'undefined' && history.replaceState) {
          const q = { ...(ctx.query || {}), tab: sec.id };
          const qs = new URLSearchParams(q).toString();
          try {
            history.replaceState(history.state, '', `#/sw${qs ? `?${qs}` : ''}`); // giữ nhipIdx của router.js
          } catch { /* ignore */ }
        }
      };

      const paint = (st) => {
        if (!alive) return;
        runSectionCleanups();
        if (st.state === 'ready') {
          const tabs = allTabs();
          if (tabs.length) {
            const chosen = tabs.some((t) => t.id === activeTabId) ? activeTabId : tabs[0].id;
            activeTabId = chosen;
            body.innerHTML = String(renderReadyShell(st, tabs, chosen));
            mountTab(chosen);
            return;
          }
        }
        body.innerHTML = String(renderStatusCard(st));
      };

      const check = async ({ polling = false } = {}) => {
        if (!alive) return;
        if (!TA.sw || !TA.sw.enabled) {
          paint({ state: 'offline', message: 'Mở Nhịp bằng biểu tượng Nhịp TOEIC để dùng Nói & Viết.', version: '' });
          return;
        }
        clearPending();
        if (!polling) {
          startingSince = null;
          paint({ state: 'loading', message: '', version: '' });
        }

        const c = new AbortController();
        ctrl = c;
        try {
          const st = await TA.sw.status({ signal: c.signal });
          if (!alive || ctrl !== c) return;
          if (st.state === 'starting') {
            if (startingSince == null) startingSince = Date.now();
            if (Date.now() - startingSince >= MAX_POLL_MS) {
              startingSince = null;
              paint({
                state: 'error',
                message: 'Bộ máy Nói & Viết khởi động quá 2 phút mà chưa sẵn sàng. Đóng mọi trang Nhịp, chờ khoảng 2 phút rồi bấm biểu tượng Nhịp TOEIC để mở lại.',
                version: '',
              });
              return;
            }
            paint(st);
            timer = setTimeout(() => check({ polling: true }), POLL_MS);
            return;
          }
          startingSince = null;
          paint(st);
        } catch (err) {
          if (!alive || (err && err.name === 'AbortError')) return;
          startingSince = null;
          paint({
            state: 'error',
            message: (err && (err.userMessage || err.message)) || 'Bộ máy Nói & Viết gặp lỗi. Hãy mở lại Nhịp.',
            version: '',
          });
        }
      };

      let restarting = false;
      const restartEngine = async (btn) => {
        if (!alive || restarting) return;
        if (!TA.sw || typeof TA.sw.restart !== 'function') {
          check();
          return;
        }
        restarting = true;
        if (btn) btn.disabled = true;
        clearPending();
        startingSince = Date.now();
        paint({
          state: 'starting',
          message: 'Đang khởi động lại bộ máy Nói & Viết… Trang sẽ tự cập nhật khi sẵn sàng.',
          version: '',
        });
        const c = new AbortController();
        ctrl = c;
        try {
          const st = await TA.sw.restart({ signal: c.signal });
          if (!alive || ctrl !== c) return;
          if (st && st.state === 'ready') {
            startingSince = null;
            restarting = false;
            paint(st);
            if (TA.ui && TA.ui.toast) TA.ui.toast('Bộ máy Nói & Viết đã khởi động lại và sẵn sàng.', { type: 'ok' });
            return;
          }
          if (st && (st.state === 'error' || st.state === 'missing' || st.state === 'offline')) {
            startingSince = null;
            restarting = false;
            paint(st);
            return;
          }
          paint({
            state: 'starting',
            message: (st && st.message) || 'Bộ máy Nói & Viết đang khởi động lại… Trang sẽ tự cập nhật mỗi 2 giây.',
            version: (st && st.version) || '',
          });
          restarting = false;
          timer = setTimeout(() => check({ polling: true }), POLL_MS);
        } catch (err) {
          restarting = false;
          if (!alive || (err && err.name === 'AbortError')) return;
          startingSince = null;
          const msg = (err && (err.userMessage || err.message)) || 'Không khởi động lại được bộ máy Nói & Viết.';
          if (TA.ui && TA.ui.toast) TA.ui.toast(msg, { type: 'error', timeout: 7000 });
          if (err && err.status === 409) {
            check({ polling: true });
            return;
          }
          paint({ state: 'error', message: msg, version: '' });
        }
      };

      ctx.on('click', '[data-sw-retry]', () => check());
      ctx.on('click', '[data-sw-restart]', (e, btn) => restartEngine(btn));
      ctx.on('click', '[data-sw-tab]', (e, btn) => {
        const id = btn.dataset.swTab;
        if (id && id !== activeTabId) mountTab(id, { syncUrl: true });
      });
      ctx.on('keydown', '[data-sw-tabs]', (e) => {
        // Hỗ trợ ArrowLeft/Right và Home/End theo chuẩn tablist.
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
        const btns = [...body.querySelectorAll('[data-sw-tab]')];
        if (!btns.length) return;
        const cur = btns.findIndex((b) => b.dataset.swTab === activeTabId);
        let next;
        if (e.key === 'Home') next = btns[0];
        else if (e.key === 'End') next = btns[btns.length - 1];
        else {
          const step = e.key === 'ArrowRight' ? 1 : -1;
          next = btns[((cur < 0 ? 0 : cur) + step + btns.length) % btns.length];
        }
        e.preventDefault();
        mountTab(next.dataset.swTab, { syncUrl: true });
        next.focus();
      });
      ctx.on('click', '[data-sw-copy-cmd]', async () => {
        try {
          await navigator.clipboard.writeText(TA.sw.ENGINE_INSTALL[TA.sw.osName()].cmd);
          TA.ui.toast('Đã sao chép lệnh cài đặt');
        } catch {
          TA.ui.toast('Không sao chép được: hãy bôi đen lệnh và nhấn Ctrl C', { type: 'error' });
        }
      });

      if (TA.sw && TA.sw.enabled) check();
    },
  });

  TA.registry.command({
    id: 'open-sw',
    label: 'Nói & Viết',
    page: 'sw',
    icon: 'mic',
    group: 'Đi tới',
    keywords: 'noi viet speaking writing sw luyen noi luyen viet',
    order: 55,
    run: () => TA.router.navigate('/sw'),
  });
})(window.TA);
