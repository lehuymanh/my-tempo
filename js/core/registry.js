/**
 * Registry — điểm mở rộng của ứng dụng. Mỗi tính năng tự đăng ký tại đây.
 *
 *   TA.registry.section({ id: 'kho', label: 'Kho', icon: 'cards', order: 30 })   // một nhóm của thanh điều hướng
 *
 *   TA.registry.page({
 *     id: 'vocab', path: '/vocab', title: 'Từ vựng',
 *     nav: { section: 'kho', label: 'Từ vựng', icon: 'cards', order: 40,  // label trùng title: một trang một tên
 *            also: ['visual-dict'],              // trang con: vẫn sáng mục này trên thanh điều hướng
 *            badge(state) → number, badgeTone: 'neutral', keywords: 'tu khoa khong dau' },
 *     render(ctx) { return html`...` },      // trả về SafeHTML
 *     mount(root, ctx) { ... },              // gắn sự kiện (tuỳ chọn)
 *     focus(ctx) { return true },            // chế độ tập trung: ẩn điều hướng khi trả về true (tuỳ chọn)
 *   })
 *
 *   TA.registry.sessionSection({ id, label, icon, order,
 *     count?(state, session) → number,                     // số nhỏ cạnh tên tab
 *     render({ state, session, query, today }) → SafeHTML,
 *     mount?(panelEl, routerCtx, session) })
 *   TA.registry.widget({ id, order, span, render({ state, today, ctx }), mount?(el, { state, today, ctx }) })  // trang chủ
 *   TA.registry.command({ id, label, icon, group, keywords, run() })          // bảng lệnh Ctrl K
 */
(function (TA) {
  'use strict';

  const buckets = { page: [], sessionSection: [], widget: [], command: [], section: [] };

  function add(kind, def) {
    if (!def || !def.id) throw new Error(`[registry] ${kind} thiếu id`);
    const list = buckets[kind];
    const i = list.findIndex((d) => d.id === def.id);
    if (i >= 0) list[i] = def; else list.push(def);
    list.sort((a, b) => (a.order ?? a.nav?.order ?? 100) - (b.order ?? b.nav?.order ?? 100));
    TA.bus && TA.bus.emit('registry:change', { kind, id: def.id });
    return def;
  }

  TA.registry = {
    page: (def) => add('page', def),
    sessionSection: (def) => add('sessionSection', def),
    widget: (def) => add('widget', def),
    command: (def) => add('command', def),
    section: (def) => add('section', def),
    pages: () => buckets.page,
    sessionSections: () => buckets.sessionSection,
    widgets: () => buckets.widget,
    commands: () => buckets.command,
    sections: () => buckets.section,
    // Mọi trang có mục điều hướng (mỗi trang thuộc một nhóm, nav.section). allNavItems giữ tên cũ cho mã đã gọi nó.
    navItems: () => buckets.page.filter((p) => p.nav).sort((a, b) => a.nav.order - b.nav.order),
    allNavItems: () => buckets.page.filter((p) => p.nav).sort((a, b) => a.nav.order - b.nav.order),
  };
})(window.TA);
