/** Registry mở rộng cho section, page, sessionSection, widget và command (tự sắp xếp theo order). */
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
    navItems: () => buckets.page.filter((p) => p.nav).sort((a, b) => a.nav.order - b.nav.order),
  };
})(window.TA);
