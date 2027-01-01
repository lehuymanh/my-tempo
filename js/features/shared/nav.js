/** Nhóm điều hướng (Hôm nay · Luyện · Kho · Tiến độ · Khác, TA.nav); cache số trên mục theo phiên bản store và ngày. */
(function (TA) {
  'use strict';

  const { html } = TA.h;

  [
    { id: 'hom-nay', label: 'Hôm nay', icon: 'home', order: 10 },
    { id: 'luyen', label: 'Luyện', icon: 'target', order: 20, badgeFrom: 'review' },
    { id: 'kho', label: 'Kho', icon: 'layers', order: 30 },
    { id: 'tien-do', label: 'Tiến độ', icon: 'chart', order: 40 },
    { id: 'khac', label: 'Khác', icon: 'more', order: 50, menu: true },
  ].forEach((s) => TA.registry.section(s));

  const pageById = (id) => TA.registry.pages().find((p) => p.id === id) || null;

  function sections() {
    return [...TA.registry.sections()].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
  }

  function pagesOf(sectionId) {
    return TA.registry.navItems().filter((p) => p.nav.section === sectionId);
  }

  function ownerOf(pageId) {
    if (!pageId) return null;
    const page = pageById(pageId);
    if (page && page.nav) return page;
    if (page && page.aliasOf) {
      const root = pageById(page.aliasOf);
      if (root && root.nav) return root;
    }
    return TA.registry.navItems().find((p) => Array.isArray(p.nav.also) && p.nav.also.includes(pageId)) || null;
  }

  function sectionOf(pageId) {
    const owner = ownerOf(pageId);
    return owner ? owner.nav.section || null : null;
  }

  function entry(sectionId) {
    const first = pagesOf(sectionId)[0];
    return first ? first.path : '/';
  }

  // ---------- Số trên mục, nhớ đệm ----------
  let version = 0;
  const cache = new Map();   // page.id → { v, day, state, n }

  function invalidate() { version += 1; }
  // Đổi dữ liệu thật (không phải lưu lặng lẽ khi gõ): tính lại ngay. Nghe từ lúc nạp tệp, trước router, nên trang vẽ lại
  // cùng lượt đã thấy số mới.
  if (TA.bus) TA.bus.on('store:change', (p) => { if (!p || !p.quiet) invalidate(); });

  function badge(page, state) {
    if (!page || !page.nav || typeof page.nav.badge !== 'function' || !state) return 0;
    const day = TA.util.todayISO();
    const hit = cache.get(page.id);
    if (hit && hit.v === version && hit.day === day && hit.state === state) return hit.n;
    let n = 0;
    try { n = Number(page.nav.badge(state)) || 0; } catch (err) { console.error(`[nav] badge ${page.id}`, err); }
    cache.set(page.id, { v: version, day, state, n });
    return n;
  }

  const badgeText = (n) => (n ? (n > 99 ? '99+' : String(n)) : '');

  /** Số của cả nhóm: chỉ lấy từ trang khai ở badgeFrom (thẻ cần ôn), để thanh trên cùng không rối. */
  function sectionBadge(section, state) {
    if (!section || !section.badgeFrom) return 0;
    const p = pageById(section.badgeFrom);
    return p && p.nav && p.nav.section === section.id ? badge(p, state) : 0;
  }

  // ---------- Thanh các trang cùng nhóm ----------
  function subnav(page, state) {
    if (!page) return '';
    const own = page.nav ? page : (page.aliasOf ? ownerOf(page.id) : null);
    if (!own) return '';
    const section = sections().find((s) => s.id === own.nav.section);
    if (!section || section.menu) return '';
    const list = pagesOf(section.id);
    if (list.length < 2) return '';
    return html`<nav class="subnav section-nav" data-section="${section.id}" aria-label="Các trang trong mục ${section.label}">
      ${list.map((p) => {
        const n = badge(p, state);
        const tone = p.nav.badgeTone === 'neutral' ? ' subnav__badge--neutral' : '';
        return html`<a class="subnav__link" data-nav-id="${p.id}" href="#${p.path}"${p === own ? TA.h.raw(' aria-current="page"') : ''}>${TA.icon(p.nav.icon)}${p.nav.label}<span class="subnav__badge${tone}"${n ? '' : TA.h.raw(' hidden')}>${badgeText(n)}</span></a>`;
      })}
    </nav>`;
  }

  /** Màn hẹp: thanh cuộn ngang và về đầu mỗi lần vẽ trang. Đưa trang đang mở vào giữa để thấy nó và các mục hai bên. */
  function reveal(bar) {
    const cur = bar && (bar.querySelector('[aria-current="page"]') || bar.querySelector('[aria-selected="true"], [aria-pressed="true"]'));
    if (!cur || bar.scrollWidth <= bar.clientWidth) return;
    const a = cur.getBoundingClientRect();
    const left = a.left - bar.getBoundingClientRect().left + bar.scrollLeft;
    bar.scrollLeft = Math.max(0, left - (bar.clientWidth - a.width) / 2);
  }

  // ---------- Menu Khác ----------
  const EXTRAS = [
    { href: 'huong-dan.html', icon: 'book', label: 'Hướng dẫn sử dụng' },
    { sep: true },
    { cmd: 'backup', icon: 'download', label: 'Xuất sao lưu' },
  ];
  // Cuối menu, tách bằng một vạch; chỉ có khi mở bằng máy chủ nhận lệnh tắt (js/features/thoat.js)
  const EXIT_ITEMS = [{ sep: true }, { cmd: 'exit', icon: 'power', label: 'Thoát Nhịp' }];

  function khacItems() {
    return [
      ...pagesOf('khac').map((p) => ({ href: `#${p.path}`, icon: p.nav.icon, label: p.nav.label, id: p.id })),
      ...EXTRAS,
      ...(TA.exit && TA.exit.available() ? EXIT_ITEMS : []),
    ];
  }

  TA.nav = { sections, pagesOf, ownerOf, sectionOf, entry, badge, badgeText, sectionBadge, invalidate, subnav, reveal, khacItems };
})(window.TA);
