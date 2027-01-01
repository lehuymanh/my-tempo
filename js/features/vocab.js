/** Trang Từ vựng (#/vocab): nhóm theo ngày, tìm không dấu, lọc trạng thái; vẽ phân trang theo `n` để giữ mượt. */
(function (TA) {
  'use strict';

  const { html } = TA.h;
  const U = TA.util;
  const V = TA.views;

  const FILTERS = [
    { id: '', label: 'Tất cả' },
    { id: 'due', label: 'Đến hạn' },
    { id: 'new', label: 'Mới' },
    { id: 'learning', label: 'Đang nhớ' },
    { id: 'relearn', label: 'Học lại' },
    { id: 'mature', label: 'Vững' },
    { id: 'rest', label: 'Đang nghỉ' },
  ];
  const PAGE = 200;   // số thẻ vẽ mỗi lần; “Xem thêm” tăng thêm PAGE

  TA.registry.page({
    id: 'vocab', path: '/vocab', title: 'Từ vựng',
    nav: { section: 'kho', label: 'Từ vựng', icon: 'cards', order: 30, keywords: 'so tu vung the tu moi' },
    render(ctx) {
      const state = ctx.state;
      const today = U.todayISO();
      const f = ctx.query.status || '';
      const q = ctx.query.q || '';
      const all = state.vocab;
      // Cùng luật với hàng ôn (TA.srs.buildQueue): thẻ đang nghỉ, từ chờ khám không tính là đến hạn
      const dueNow = (c) => !c.suspended && !(c.leech && c.leech.paused) && TA.srs.isDue(c, today);
      const vocabNoteWords = new Set(
        (state.notes || [])
          .filter((n) => TA.notes && TA.notes.isVocabNote && TA.notes.isVocabNote(n))
          .map((n) => U.fold(n.title || '')),
      );
      const counts = {
        total: all.length,
        new: all.filter(TA.srs.isNew).length,
        // Thẻ mới chưa có nghĩa chưa vào hàng ôn (TA.srs.buildQueue), nên Ôn tập/Hôm nay đếm ít hơn: ghi rõ
        newNoMeaning: all.filter((c) => TA.srs.isNew(c) && !String(c.meaning || '').trim()).length,
        mature: all.filter(TA.srs.isMature).length,
        due: all.filter(dueNow).length,
      };
      let list = TA.vocab.search(all, q);
      if (f === 'due') list = list.filter(dueNow);
      else if (f === 'rest') list = list.filter((c) => c.suspended);
      else if (f) list = list.filter((c) => TA.srs.status(c).id === f);
      const limit = Math.max(PAGE, Number(ctx.query.n) || PAGE);
      const sorted = U.sortBy(list, (v) => `${v.date}|${v.createdAt}`, -1);
      const perDay = U.groupBy(list, (v) => v.date);   // số từ thật của mỗi ngày, kể cả phần chưa vẽ
      const groups = [...U.groupBy(sorted.slice(0, limit), (v) => v.date).entries()];
      const sessionsById = new Map(state.sessions.map((s) => [s.id, s]));

      return html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Từ vựng</h1>
            <p class="page-lede">Mỗi từ là một thẻ ôn; lịch ôn tự giãn dần theo mức bạn nhớ.</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn" data-action="packs">${TA.icon('layers')}Bộ từ theo sách</button>
            <button type="button" class="btn" data-action="bulk">${TA.icon('list')}Nhập nhiều từ / CSV</button>
            <button type="button" class="btn btn--primary" data-action="new">${TA.icon('plus')}Thêm từ</button>
          </div>
        </header>

        <div class="card" style="margin-bottom:24px">
          <div class="stat-row">
            <div class="stat"><span class="stat__label">Tổng số từ</span><span class="stat__value">${counts.total}</span></div>
            <div class="stat"><span class="stat__label">Chưa học</span><span class="stat__value">${counts.new}</span>
              ${counts.newNoMeaning ? html`<span class="xs muted">${counts.newNoMeaning} từ chưa có nghĩa, chưa vào ôn</span>` : ''}</div>
            <div class="stat"><span class="stat__label">Đã vững (≥ 21 ngày)</span><span class="stat__value">${counts.mature}</span></div>
            <div class="stat"><span class="stat__label">Từ đến hạn hôm nay</span><span class="stat__value">${counts.due}</span>
              ${counts.due ? html`<a class="link-btn" href="#/review">Mở Ôn tập ${TA.icon('arrow-right')}</a>` : ''}</div>
          </div>
        </div>

        ${TA.vocabMap ? TA.vocabMap.render(state) : ''}

        <div class="toolbar">
          <label class="input-group"><span class="sr-only">Tìm từ</span>${TA.icon('search')}
            <input id="vocab-search" class="input" type="search" value="${q}" placeholder="Tìm từ, nghĩa, ví dụ…" title="Tìm theo từ, nghĩa, ví dụ; gõ không dấu cũng được" autocomplete="off"></label>
          <div class="segmented" role="group" aria-label="Lọc theo trạng thái">
            ${FILTERS.map((x) => html`<button type="button" data-filter="${x.id}" aria-pressed="${f === x.id}">${x.label}</button>`)}
          </div>
        </div>

        ${!all.length ? V.empty({ icon: 'cards', title: 'Chưa có từ vựng', text: 'Thêm từ ngay sau buổi học, hoặc dán danh sách CSV/Anki bằng “Nhập nhiều từ / CSV”.', actions: html`<button class="btn btn--primary" data-action="new">${TA.icon('plus')}Thêm từ đầu tiên</button><button class="btn" data-action="bulk">Nhập nhiều từ / CSV</button>` })
          : !list.length ? V.empty({ icon: 'search', title: 'Không có từ phù hợp', text: 'Thử từ khoá khác hoặc bỏ bộ lọc.' })
          : groups.map(([day, words]) => {
            const ses = words.find((w) => w.sessionId) ? sessionsById.get(words.find((w) => w.sessionId).sessionId) : null;
            return html`<section class="day-group">
              <div class="day-group__head">
                <h2 class="day-group__date">${U.fmtDate(day)}</h2>
                <span class="small muted">${perDay.get(day).length} từ · ${U.relativeDay(day, today)}</span>
                ${ses ? html`<a class="small" href="#/session/${ses.id}?tab=vocab">${TA.sessions.label(state, ses)}</a>` : ''}
              </div>
              <div class="word-grid">${words.map((w) => V.wordCard(w, { today, hasNote: vocabNoteWords.has(U.fold(w.word)) }))}</div>
            </section>`;
          })}
        ${list.length > limit ? html`<div class="row-wrap" style="justify-content:center;margin-top:var(--sp-6)">
          <button type="button" id="vocab-more" class="btn" data-action="more">Xem thêm · đang hiện ${limit}/${list.length} từ</button></div>` : ''}`;
    },
    mount(root, ctx) {
      const search = root.querySelector('#vocab-search');
      // n: null → mỗi lần tìm/lọc lại bắt đầu từ trang đầu
      // Gõ IME (Telex) dở dang: vẽ lại sẽ thay ô tìm và làm hỏng chữ đang gõ, nên chỉ tìm sau compositionend
      let composing = false;
      const onSearch = U.debounce(() => { if (!composing) ctx.setQuery({ q: search.value, n: null }); }, 220);
      ctx.on('compositionstart', '#vocab-search', () => { composing = true; onSearch.cancel(); });
      ctx.on('compositionend', '#vocab-search', () => { composing = false; onSearch(); });
      ctx.on('input', '#vocab-search', () => onSearch());
      ctx.cleanup(() => onSearch.cancel());   // rời trang trong 220 ms thì không kéo người học quay lại #/vocab
      ctx.on('click', '[data-filter]', (e, b) => ctx.setQuery({ status: b.dataset.filter, q: search.value, n: null }));
      if (TA.nav && TA.nav.reveal) TA.nav.reveal(root.querySelector('.toolbar .segmented'));   // điện thoại: cuộn nút đang chọn vào giữa
      ctx.on('click', '[data-action="more"]', () => ctx.setQuery({ q: search.value, n: Math.max(PAGE, Number(ctx.query.n) || PAGE) + PAGE }));
      ctx.on('click', '[data-action="new"]', () => TA.forms.vocab());
      ctx.on('click', '[data-action="bulk"]', () => TA.forms.bulkVocab());
      ctx.on('click', '[data-action="packs"]', () => TA.forms.vocabPacks());
      ctx.on('click', '[data-action="speak"]', (e, b) => TA.ui.speakFrom(b)); // data-slow: "Nghe chậm" theo Cài đặt
      if (TA.wordPronounce) TA.wordPronounce.mount(root, ctx);
      if (TA.vocabMap) TA.vocabMap.mount(root, ctx);
      // Lõi từ điển và chỉ mục Từ điển Hình ảnh cục bộ (chỉ tự nạp ngầm ở chế độ máy chủ để không sinh lỗi tệp thiếu trên file://)
      if (TA.storage.mode === 'server' && TA.visualDict && !TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) TA.visualDict.ensure();
      ctx.cleanup(TA.bus.on('dict:core', () => ctx.rerender()));
      ctx.cleanup(TA.bus.on('dict:learner', () => ctx.rerender()));
      ctx.cleanup(TA.bus.on('visual-dict:ready', () => ctx.rerender()));
      ctx.on('click', '[data-action="word-note"]', (e, b) => {
        const card = ctx.state.vocab.find((v) => v.id === b.dataset.id);
        if (!card) return;
        const targetFold = U.fold(card.word);
        const existing = (ctx.state.notes || []).find((n) => TA.notes && TA.notes.isVocabNote && TA.notes.isVocabNote(n) && U.fold(n.title || '') === targetFold);
        if (existing) TA.router.navigate(`/notes?id=${encodeURIComponent(existing.id)}&kind=vocab`);
        else TA.router.navigate(`/notes?new=note&kind=vocab&word=${encodeURIComponent(card.word)}`);
      });
      ctx.on('click', '[data-action="edit-word"]', (e, b) => {
        const card = ctx.state.vocab.find((v) => v.id === b.dataset.id);
        if (card) TA.forms.vocab({ card });
      });
    },
  });
})(window.TA);
