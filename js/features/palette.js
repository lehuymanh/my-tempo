/**
 * Bảng lệnh (Ctrl/⌘ K hoặc phím /): tìm trang, buổi học, từ vựng, bài tập; chạy lệnh nhanh.
 * Lệnh tĩnh đăng ký qua TA.registry.command — tính năng mới có thể tự thêm lệnh. Lệnh có thể kèm hidden(): trả về true thì
 * bảng lệnh không liệt kê lúc đó (vd. "Tra Merriam-Webster" khi đang thi ở chế độ Thi thật).
 *
 * Trang: lấy từ mục điều hướng (nhãn = tên trang, kèm tên nhóm Hôm nay · Luyện · Kho · Tiến độ · Khác). Lệnh chỉ mở một
 * trang đã có mục điều hướng khai `page: '<id>'`: bảng lệnh không liệt kê lệnh đó lần nữa, chỉ gộp từ khoá vào mục trang,
 * để mỗi trang có đúng một dòng và một tên.
 */
(function (TA) {
  'use strict';

  const { html, esc } = TA.h;
  const U = TA.util;

  // ---------- Lệnh mặc định ----------
  const go = (path) => () => TA.router.navigate(path);
  [
    { id: 'add-word', label: 'Thêm từ vựng', icon: 'plus', group: 'Tạo mới', keywords: 'tu moi vocab', run: () => TA.forms.vocab() },
    { id: 'bulk-words', label: 'Nhập nhiều từ', icon: 'list', group: 'Tạo mới', keywords: 'dan danh sach', run: () => TA.forms.bulkVocab() },
    { id: 'add-session', label: 'Tạo buổi học', icon: 'calendar', group: 'Tạo mới', keywords: 'buoi hoc lop', run: () => TA.forms.session() },
    { id: 'add-exercise', label: 'Ghi bài tập', icon: 'clipboard', group: 'Tạo mới', keywords: 'bai tap diem ket qua', run: () => TA.forms.exercise() },
    { id: 'add-mock', label: 'Ghi điểm bài làm trên giấy', icon: 'cap', group: 'Tạo mới', keywords: 'de thi thu mock diem giay', run: () => TA.forms.exercise({ preset: { kind: 'mock', scope: 'full', title: 'Đề thi thử' } }) },
    { id: 'start-review', label: 'Bắt đầu ôn tập', icon: 'repeat', group: 'Đi tới', keywords: 'on the flashcard', run: go('/review') },
    { id: 'backup', label: 'Xuất sao lưu', icon: 'download', group: 'Dữ liệu', keywords: 'backup export', run: async () => { await TA.backup.exportData(); TA.ui.toast('Đã xuất tệp sao lưu'); } },
    { id: 'guide', label: 'Hướng dẫn sử dụng', icon: 'book', group: 'Đi tới', keywords: 'huong dan tro giup cach dung help', run: () => { location.href = 'huong-dan.html'; } },
  ].forEach((c, i) => TA.registry.command({ order: i, ...c }));

  function dynamicItems(q) {
    const state = TA.store.get();
    const k = U.fold(q);
    const out = [];
    for (const p of pageItems()) out.push(p);
    if (k.length >= 1 && state) {
      for (const s of U.sortBy(state.sessions, (x) => x.date, -1)) {
        const label = TA.sessions.label(state, s);
        out.push({ group: 'Buổi học', label, hint: U.fmtDate(s.date, 'dow-short'), icon: 'book', run: go(`/session/${s.id}`), key: U.fold(`${label} ${U.fmtDate(s.date, 'numeric')} ${s.date}`) });
      }
      for (const v of state.vocab) {
        out.push({ group: 'Từ vựng', label: v.word, hint: v.meaning, icon: 'cards', run: () => TA.forms.vocab({ card: v }), key: U.fold(`${v.word} ${v.meaning}`) });
      }
      // Đề thi thử vào phòng thi, bài có câu hỏi làm từng câu (TA.exam.routeFor); bài ghi tay mở bảng kết quả
      for (const e of state.exercises) {
        out.push({ group: 'Bài tập', label: e.title, hint: U.fmtDate(e.date, 'short'), icon: TA.exam.examFirst(e) ? 'clock' : 'clipboard', run: () => {
          const to = TA.exam.routeFor(e);
          if (to) TA.router.navigate(to); else TA.forms.exercise({ ex: e });
        }, key: U.fold(e.title) });
      }
    }
    return out;
  }

  /** Một dòng cho mỗi trang có mục điều hướng; gợi ý bên phải là tên nhóm. */
  function pageItems() {
    const sections = new Map((TA.registry.sections ? TA.registry.sections() : []).map((s) => [s.id, s]));
    const extra = new Map();
    for (const c of TA.registry.commands()) if (c.page) extra.set(c.page, `${extra.get(c.page) || ''} ${c.label} ${c.keywords || ''}`);
    return TA.registry.navItems().map((p) => {
      const sec = sections.get(p.nav.section);
      return {
        group: 'Trang', label: p.nav.label, hint: sec ? sec.label : '', icon: p.nav.icon, run: go(p.path), pageId: p.id,
        key: U.fold(`${p.nav.label} ${sec ? sec.label : ''} ${p.nav.keywords || ''} ${extra.get(p.id) || ''}`),
      };
    });
  }

  /** Mọi mục của bảng lệnh cho chuỗi tìm q (đã lọc): lệnh trước, rồi trang, buổi học, từ vựng, bài tập. */
  function entries(q) {
    const k = U.fold(String(q || '').trim());
    const navIds = new Set(TA.registry.navItems().map((p) => p.id));
    const cmds = TA.registry.commands()
      .filter((c) => (typeof c.hidden !== 'function' || !c.hidden()) && !(c.page && navIds.has(c.page)))
      .map((c) => ({ ...c, key: U.fold(`${c.label} ${c.keywords || ''}`) }));
    let all = [...cmds, ...dynamicItems(String(q || '').trim())];
    if (k) all = all.filter((x) => k.split(/\s+/).every((t) => x.key.includes(t)));
    else all = all.filter((x) => x.group !== 'Buổi học' && x.group !== 'Từ vựng' && x.group !== 'Bài tập');
    return all;
  }

  function isLocked() {
    // Dữ liệu chưa nạp xong (vừa F5): lệnh "Tạo buổi học", "Thêm từ"… cần trạng thái nên chưa mở bảng lệnh
    if (!TA.store || !TA.store.get || !TA.store.get()) return true;
    if (TA.mw && TA.mw.locked && TA.mw.locked()) return true;
    try {
      const cur = TA.router && TA.router.current;
      if (!cur || !cur.page) return false;
      if (cur.page.id === 'sw-speaking-practice' || cur.page.id === 'sw-writing-practice') return true;
      if (cur.page.id !== 'exam') return false;
      const st = TA.store && TA.store.get ? TA.store.get() : null;
      const ex = st && TA.exercises && TA.exercises.get(st, cur.params && cur.params.id);
      const run = ex && ex.examRun;
      return !!run && run.mode !== 'luyen';
    } catch { return false; }
  }

  let open = null;

  function openPalette() {
    if (isLocked() || open) return;
    const overlay = document.createElement('div');
    overlay.className = 'overlay overlay--instant';
    const el = document.createElement('div');
    el.className = 'palette';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', 'Bảng lệnh');
    // Mẫu combobox: focus luôn ở ô tìm; mục đang chọn báo qua aria-activedescendant
    el.innerHTML = `<input class="palette__input" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" placeholder="Tìm buổi học, từ vựng, bài tập hoặc gõ lệnh…" aria-label="Tìm kiếm" autocomplete="off" spellcheck="false">
      <div class="palette__list" id="pal-list" role="listbox" aria-label="Kết quả"></div>
      <div class="palette__foot"><span><kbd>↑</kbd> <kbd>↓</kbd> chọn</span><span><kbd>Enter</kbd> mở</span><span><kbd>Esc</kbd> đóng</span></div>`;
    document.body.append(overlay, el);
    const input = el.querySelector('input');
    const list = el.querySelector('.palette__list');
    let items = [];
    let sel = 0;
    const prevFocus = document.activeElement;

    const close = () => {
      overlay.remove(); el.remove(); open = null;
      document.removeEventListener('keydown', onKey, true);
      prevFocus?.focus?.({ preventScroll: true });
    };

    function updateSelection() {
      if (!items.length) {
        input.removeAttribute('aria-activedescendant');
        return;
      }
      const opts = list.querySelectorAll('.palette__item');
      opts.forEach((b, i) => b.setAttribute('aria-selected', String(i === sel)));
      input.setAttribute('aria-activedescendant', `pal-opt-${sel}`);
      opts[sel]?.scrollIntoView({ block: 'nearest' });
    }

    function draw() {
      const q = input.value.trim();
      items = entries(q).slice(0, 40);
      sel = Math.min(sel, Math.max(0, items.length - 1));
      if (!items.length) {
        list.innerHTML = `<div class="palette__empty">Không tìm thấy “${esc(q)}”</div>`;
        input.removeAttribute('aria-activedescendant');
        return;
      }
      let lastGroup = null;
      list.innerHTML = items.map((it, i) => {
        const head = it.group !== lastGroup ? `<div class="palette__group" aria-hidden="true">${esc(it.group)}</div>` : '';
        lastGroup = it.group;
        return `${head}<button type="button" class="palette__item" role="option" id="pal-opt-${i}" tabindex="-1" data-i="${i}" aria-selected="${i === sel}">${TA.icon(it.icon || 'arrow-right')}<span class="truncate">${esc(it.label)}</span>${it.hint ? `<small class="truncate" style="max-width:45%">${esc(it.hint)}</small>` : ''}</button>`;
      }).join('');
      input.setAttribute('aria-activedescendant', `pal-opt-${sel}`);
      list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    }

    const runSel = (i) => { const it = items[i]; if (!it) return; close(); setTimeout(() => it.run(), 0); };
    // Nghe ở pha capture trên document: stopPropagation để phím không tới lớp bên dưới (panel, bài làm)
    function onKey(e) {
      // Đang gõ dở bằng bộ gõ (Telex/VNI qua IME): Enter, Esc, mũi tên thuộc về bộ gõ (chốt hoặc huỷ chữ), không chạy lệnh
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); if (!items.length) return; sel = Math.max(0, Math.min(items.length - 1, sel + 1)); updateSelection(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); if (!items.length) return; sel = Math.max(0, sel - 1); updateSelection(); }
      else if (e.key === 'Enter') {
        e.preventDefault(); e.stopPropagation();
        const b = e.target.closest?.('[data-i]');   // focus nằm trên một mục (sau khi nhấn chuột) → chạy đúng mục đó
        runSel(b ? Number(b.dataset.i) : sel);
      } else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); input.focus(); }   // ô tìm là điểm Tab duy nhất
    }
    document.addEventListener('keydown', onKey, true);
    input.addEventListener('input', () => { sel = 0; draw(); });
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) runSel(Number(b.dataset.i)); });
    overlay.addEventListener('click', close);
    open = { close };
    draw();
    input.focus();
  }

  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (open) { e.preventDefault(); open.close(); return; }
      if (isLocked()) return;
      e.preventDefault();
      openPalette();
    } else if (e.key === '/' && !typing && !document.querySelector('.panel, .dialog[open]')) {
      if (isLocked()) return;
      e.preventDefault();
      openPalette();
    }
  });

  TA.palette = { open: openPalette, entries };
})(window.TA);
