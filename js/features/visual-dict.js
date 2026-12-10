/**
 * Từ điển Hình ảnh "4800 Visual TOEIC Words" (#/visual-dict).
 * Giữ nguyên cốt lõi tranh minh hoạ sinh động & thiết kế sách gốc:
 *  - Hiển thị trang sách đã Việt hoá phần chữ Hàn (chuyển nhanh Bản Việt hoá / Bản gốc).
 *  - Công tắc "Tấm lọc đỏ": Hiện / Ẩn nghĩa tiếng Việt trong chính khoảng trắng từng ô từ để tự nhớ.
 *  - Bấm trực tiếp vào bất kỳ từ tiếng Anh nào trên trang → nghe phát âm Mỹ/Anh/0,6×, xem tranh cắt phóng to,
 *    ghi chú ngữ pháp/dễ nhầm và thêm 1 chạm vào sổ ôn tập FSRS.
 * URL: #/visual-dict?stage=1&page=3&word=p003_w01&q=...
 */
(function (TA) {
  'use strict';

  const { html, raw } = TA.h;
  const U = TA.util;
  const V = TA.views;

  // Trạng thái đọc trong phiên (giữ mượt khi lật trang, không cần tăng SCHEMA)
  const uiState = {
    mode: 'vi',          // 'vi' (Bản Việt hoá) | 'orig' (Bản gốc tiếng Hàn)
    showMeanings: true,  // true = hiện nghĩa Việt trong ô từ; false = chế độ Tấm lọc đỏ (ẩn để tự nhớ)
    wide: false,         // true = phóng to trang sách tối đa tới cỡ gốc 1165px (đưa cột chi tiết xuống dưới)
    peekId: '',          // từ đang hé lộ tạm khi ở chế độ ẩn nghĩa
  };

  function inVocabMap(state) {
    const m = new Map();
    for (const v of state.vocab || []) {
      const k = TA.visualDict.normKey(v.word);
      if (k && !m.has(k)) m.set(k, v);
    }
    return m;
  }

  function findVocabCard(vmap, entry) {
    if (!entry) return null;
    for (const k of TA.visualDict.expandKeys(entry.word, entry.aliases)) {
      if (vmap.has(k)) return vmap.get(k);
    }
    return null;
  }

  /** Thêm một từ từ trang sách vào sổ FSRS (từ đã có thì không nhân đôi). */
  function addWordToFsrs(entry) {
    if (!entry) return { added: false, card: null };
    const state = TA.store.get();
    const existing = findVocabCard(inVocabMap(state), entry);
    if (existing) return { added: false, card: existing };
    const cleanWord = String(entry.word || '').replace(/[★*]/g, '').trim();
    const today = U.todayISO();
    const noteParts = [];
    if (entry.exampleVi) noteParts.push(`Dịch VD: ${entry.exampleVi}`);
    if (entry.note) noteParts.push(entry.note);
    if (entry.unit) noteParts.push(`4800 Visual TOEIC · Unit ${entry.unit}${entry.unitTitle ? ` (${entry.unitTitle})` : ''}`);
    let created = null;
    TA.store.update((s) => {
      created = TA.vocab.add(s, {
        word: cleanWord,
        meaning: entry.vi || '',
        ipa: entry.ipa || '',
        pos: entry.pos || '',
        example: entry.example || '',
        collocations: entry.collocation || '',
        note: noteParts.join(' · '),
        date: today,
        tags: ['4800-toeic', `stage-${String(entry.stage || 1).padStart(2, '0')}`],
      });
    });
    return { added: true, card: created };
  }

  function addPageToFsrs(pageData) {
    if (!pageData || !pageData.words.length) return { added: 0, skipped: 0 };
    const state = TA.store.get();
    const vmap = inVocabMap(state);
    const today = U.todayISO();
    let added = 0;
    let skipped = 0;
    TA.store.update((s) => {
      for (const entry of pageData.words) {
        if (findVocabCard(vmap, entry)) { skipped += 1; continue; }
        const cleanWord = String(entry.word || '').replace(/[★*]/g, '').trim();
        if (!cleanWord) continue;
        const noteParts = [];
        if (entry.exampleVi) noteParts.push(`Dịch VD: ${entry.exampleVi}`);
        if (entry.note) noteParts.push(entry.note);
        if (entry.unit) noteParts.push(`4800 Visual TOEIC · Unit ${entry.unit}${entry.unitTitle ? ` (${entry.unitTitle})` : ''}`);
        const c = TA.vocab.add(s, {
          word: cleanWord,
          meaning: entry.vi || '',
          ipa: entry.ipa || '',
          pos: entry.pos || '',
          example: entry.example || '',
          collocations: entry.collocation || '',
          note: noteParts.join(' · '),
          date: today,
          tags: ['4800-toeic', `stage-${String(entry.stage || 1).padStart(2, '0')}`],
        });
        vmap.set(TA.visualDict.normKey(cleanWord), c);
        added += 1;
      }
    });
    return { added, skipped };
  }

  function unavailableView() {
    return html`<section class="card vd-empty">
      <div class="empty">
        <div class="empty__icon">${TA.icon('image')}</div>
        <h2 class="empty__title">Chưa nạp dữ liệu ảnh sách cục bộ trên máy này</h2>
        <p class="empty__text">Để tôn trọng bản quyền và giữ gói Nhịp nhẹ, các trang minh hoạ của <b>4800 Visual TOEIC Words</b> chỉ lưu cục bộ trong thư mục <code>tai-lieu/visual-toeic/</code> trên máy bạn (không đưa lên GitHub hay bản phát hành).</p>
        <div class="callout" style="text-align:left;max-width:640px;margin-top:var(--sp-3)">
          ${TA.icon('info')}
          <div>
            <strong>Cách tạo bộ Từ điển Hình ảnh ngay trên máy của bạn:</strong>
            <ol class="small" style="margin:6px 0 0 18px;padding:0;display:flex;flex-direction:column;gap:4px">
              <li>Mở thư mục Nhịp trong terminal (PowerShell) và chạy: <code>node tools/visual-dict.mjs build "Đường\\dẫn\\4800 VISUAL TOEIC WORDS.pdf"</code></li>
              <li>Tải lại trang này hoặc bấm nút <b>Kiểm tra lại</b> bên dưới.</li>
            </ol>
          </div>
        </div>
        <div class="row-wrap" style="margin-top:var(--sp-4)">
          <button type="button" class="btn btn--primary" data-vd-retry>${TA.icon('repeat')}Kiểm tra lại</button>
          <a class="btn" href="#/vocab">${TA.icon('cards')}Về Sổ từ vựng</a>
        </div>
      </div>
    </section>`;
  }

  function renderInspector(selected, vmap) {
    if (!selected) {
      return html`<div class="vd-inspector vd-inspector--hint card">
        <div class="vd-inspector__head">
          <h2 class="card__title">${TA.icon('bulb')}Chạm vào bất kỳ từ nào trên trang</h2>
        </div>
        <p class="small muted">Bấm thẳng vào thẻ từ tiếng Anh trên trang sách bên trái (hoặc chọn từ danh sách bên dưới) để nghe phát âm Mỹ/Anh, xem tranh minh hoạ phóng to và thêm 1 chạm vào lịch ôn FSRS.</p>
        <p class="xs muted" style="margin-top:var(--sp-2)">Mẹo tự học: bấm <b>Ẩn nghĩa (Tấm lọc đỏ)</b> hoặc phím <kbd>H</kbd> để nhìn tranh tự nhớ trước rồi mới bấm vào ô từ kiểm tra đáp án.</p>
      </div>`;
    }
    const existing = findVocabCard(vmap, selected);
    const pos = TA.toeic.pos(selected.pos);
    const cleanWord = String(selected.word || '').replace(/[★*]/g, '').trim();
    const canSpeak = TA.ui.canSpeak();
    return html`<section class="vd-inspector card" aria-label="Chi tiết từ “${cleanWord}”">
      <div class="vd-inspector__top">
        <div class="vd-inspector__title-wrap">
          <div class="vd-inspector__term" lang="en">${cleanWord}</div>
          <div class="vd-inspector__sub">
            ${selected.ipa ? html`<span class="word__ipa" lang="en">${selected.ipa}</span>` : ''}
            ${pos ? html`<span class="word__pos" title="${pos.full}">${pos.label}</span>` : ''}
            ${selected.unit ? html`<span class="chip chip--outline">Unit ${selected.unit}</span>` : ''}
          </div>
        </div>
        ${canSpeak ? html`<span class="speak-group">
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-speak="${cleanWord}" aria-label="Phát âm “${cleanWord}”" title="Phát âm">${TA.icon('volume')}</button>
          <button type="button" class="btn btn--ghost btn--sm speak-slow" data-vd-speak="${cleanWord}" data-slow="1" aria-label="Nghe chậm 0,6×" title="Nghe chậm 0,6×">0,6×</button>
        </span>` : ''}
      </div>

      <div class="vd-inspector__vi">${selected.vi || html`<span class="muted">Đang cập nhật nghĩa</span>`}</div>

      ${selected.crop ? html`<figure class="vd-crop">
        <button type="button" class="vd-crop__btn" data-vd-zoom-src="${selected.crop.src}" data-vd-zoom-cap="${selected.crop.caption || cleanWord}" aria-label="Phóng to tranh minh hoạ">
          <img src="${selected.crop.src}" alt="${selected.crop.caption || `Minh hoạ cho ${cleanWord}`}" decoding="async">
        </button>
        <figcaption>${selected.crop.caption || 'Tranh minh hoạ trong sách'} · <span class="muted">bấm ảnh để phóng to</span></figcaption>
      </figure>` : ''}

      ${selected.collocation ? html`<div class="small muted"><span>Cụm từ sách:</span> <b lang="en">${selected.collocation}</b></div>` : ''}

      ${selected.example ? html`<div class="vd-inspector__ex">
        <div class="vd-inspector__ex-head">
          <span class="xs muted">Ví dụ thực tế (TOEIC)</span>
          ${canSpeak ? html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-speak="${selected.example}" aria-label="Nghe câu ví dụ" title="Nghe câu ví dụ">${TA.icon('volume', { size: 15 })}</button>` : ''}
        </div>
        <p lang="en">${selected.example}</p>
        ${selected.exampleVi ? html`<p class="vd-inspector__ex-vi xs muted">${selected.exampleVi}</p>` : ''}
      </div>` : ''}

      ${selected.note ? html`<div class="vd-inspector__note small">
        ${TA.icon('info', { size: 16 })}<span>${selected.note}</span>
      </div>` : ''}

      <div class="vd-inspector__actions">
        ${existing
          ? html`<span class="chip chip--accent">${TA.icon('check')}Đã có trong sổ FSRS</span>
                 <button type="button" class="btn btn--sm" data-vd-open-card="${existing.id}">${TA.icon('pen')}Mở thẻ</button>`
          : html`<button type="button" class="btn btn--primary btn--sm" data-vd-add="${selected.id}">${TA.icon('plus')}Thêm vào FSRS</button>`}
        ${TA.mw ? TA.mw.button(cleanWord) : ''}
      </div>
    </section>`;
  }

  function renderSearchHits(hits, vmap, query) {
    if (!hits.length) {
      return html`<div class="vd-search-panel card">
        <p class="small muted">Không tìm thấy từ nào khớp “${query}” trong các Stage đã Việt hoá.</p>
      </div>`;
    }
    return html`<div class="vd-search-panel card" role="region" aria-label="Kết quả tìm kiếm trong sách">
      <div class="vd-search-panel__head">
        <span class="small"><b>${hits.length}</b> kết quả khớp “${query}”</span>
        <button type="button" class="btn btn--ghost btn--sm" data-vd-clear-q>${TA.icon('x')}Đóng tìm kiếm</button>
      </div>
      <div class="vd-search-grid">
        ${hits.map((w) => {
          const has = !!findVocabCard(vmap, w);
          return html`<button type="button" class="vd-hit" data-vd-jump-page="${w.page}" data-vd-jump-word="${w.id}">
            ${w.crop ? html`<img class="vd-hit__thumb" src="${w.crop.src}" alt="" decoding="async">` : html`<span class="vd-hit__thumb vd-hit__thumb--empty">${TA.icon('image', { size: 18 })}</span>`}
            <span class="vd-hit__body">
              <span class="vd-hit__word" lang="en">${w.word.replace(/[★*]/g, '').trim()}</span>
              <span class="vd-hit__vi">${w.vi}</span>
              <span class="vd-hit__meta xs muted">Stage ${String(w.stage).padStart(2, '0')} · Unit ${w.unit || '—'} · tr.${w.bookPage}${has ? ' · đã trong FSRS' : ''}</span>
            </span>
          </button>`;
        })}
      </div>
    </div>`;
  }

  TA.registry.page({
    id: 'visual-dict',
    path: '/visual-dict',
    title: 'Từ điển Hình ảnh 4800 TOEIC',
    render(ctx) {
      const state = ctx.state;
      const noteCount = (state.notes || []).length;
      const loaded = TA.visualDict.isLoaded();
      const unavail = TA.visualDict.isUnavailable();
      const sum = loaded ? TA.visualDict.summary() : null;

      const header = html`
        <header class="page-head">
          <div class="page-head__text">
            <h1 class="page-title">Từ điển Hình ảnh</h1>
            <p class="page-lede">Giữ nguyên tranh minh hoạ sinh động của <em>4800 Visual TOEIC Words</em> · Việt hoá tiếng Hàn theo ngữ cảnh và nối trực tiếp vào FSRS.</p>
          </div>
          ${sum ? html`<div class="page-actions">
            <span class="chip chip--outline">${TA.icon('book')}${sum.localizedPages} trang đã Việt hoá · ${sum.wordsCount} từ · ${sum.cropsCount} tranh cắt</span>
          </div>` : ''}
        </header>

        <nav class="subnav" aria-label="Phân mục từ vựng &amp; viết">
          <a class="subnav__link" href="#/vocab">${TA.icon('cards')}Sổ từ vựng</a>
          <a class="subnav__link" href="#/visual-dict" aria-current="page">${TA.icon('image')}Từ điển Hình ảnh</a>
          <a class="subnav__link" href="#/notes">${TA.icon('pen')}Ghi chú &amp; Viết${noteCount ? html`<span class="subnav__badge subnav__badge--neutral">${noteCount}</span>` : ''}</a>
        </nav>`;

      if (!loaded) {
        if (unavail) return html`${header}${unavailableView()}`;
        return html`${header}<div class="card"><p class="small muted">Đang tải chỉ mục Từ điển Hình ảnh cục bộ…</p></div>`;
      }

      const stages = TA.visualDict.stages();
      const reqStage = Number(ctx.query.stage) || 0;
      const reqPage = Number(ctx.query.page) || 0;
      const curPageNum = reqPage && TA.visualDict.page(reqPage)
        ? reqPage
        : (TA.visualDict.firstPage(reqStage) || TA.visualDict.firstPage(0));
      const pageData = curPageNum ? TA.visualDict.page(curPageNum) : null;
      if (!pageData) return html`${header}${unavailableView()}`;

      const activeStage = pageData.stage || (stages[0] && stages[0].stage) || 1;
      const stageUnits = TA.visualDict.units(activeStage);
      const nav = TA.visualDict.neighbors(pageData.page);
      const q = (ctx.query.q || '').trim();
      const vmap = inVocabMap(state);
      const selectedWord = (ctx.query.word && pageData.words.find((w) => w.id === ctx.query.word))
        || (ctx.query.word && TA.visualDict.wordById(ctx.query.word))
        || null;
      const activeSel = selectedWord && selectedWord.page === pageData.page ? selectedWord : null;
      const searchHits = q ? TA.visualDict.search(q, { limit: 36 }) : [];
      const imgSrc = uiState.mode === 'orig' ? pageData.origSrc : pageData.viSrc;
      const pageInFsrs = pageData.words.filter((w) => !!findVocabCard(vmap, w)).length;
      const showOverlayMeanings = uiState.mode === 'vi';

      return html`
        ${header}

        <section class="vd-bar card" aria-label="Điều hướng sách tranh">
          <div class="vd-bar__row">
            <label class="vd-select">
              <span class="sr-only">Chọn Stage</span>
              <select class="input" data-vd-stage aria-label="Chọn Stage">
                ${stages.map((st) => html`<option value="${st.stage}"${st.stage === activeStage ? raw(' selected') : ''}>Stage ${String(st.stage).padStart(2, '0')} · ${st.title} (${st.localizedPages} tr.)</option>`)}
              </select>
            </label>

            <label class="vd-select vd-select--unit">
              <span class="sr-only">Chọn Unit</span>
              <select class="input" data-vd-unit aria-label="Nhảy tới Unit">
                ${stageUnits.map((u) => html`<option value="${u.pageStart}"${pageData.page >= u.pageStart && pageData.page <= u.pageEnd ? raw(' selected') : ''}>${u.code ? `${u.code} · ` : ''}${u.title} (tr.${u.pageStart - 1})</option>`)}
              </select>
            </label>

            <label class="input-group vd-search-box">
              <span class="sr-only">Tìm từ trong sách</span>
              ${TA.icon('search')}
              <input id="vd-search" class="input" type="search" value="${q}" placeholder="Tìm từ tiếng Anh hoặc nghĩa Việt trong sách…" autocomplete="off">
            </label>
          </div>

          <div class="vd-bar__row vd-bar__row--tools">
            <div class="vd-pager" role="group" aria-label="Chuyển trang">
              <button type="button" class="btn btn--sm" data-vd-go="${nav.prev || ''}"${!nav.prev ? raw(' disabled') : ''} title="Trang trước · phím ←">${TA.icon('chevron-left')}Trước</button>
              <span class="vd-pager__info tabular-nums">
                <b>${pageData.unit ? `Unit ${pageData.unit}` : `Stage ${String(activeStage).padStart(2, '0')}`}</b>
                ${pageData.unitTitle ? html`<span>· ${pageData.unitTitle}</span>` : ''}
                <span class="muted">· Tr. ${pageData.bookPage}</span>
              </span>
              <button type="button" class="btn btn--sm" data-vd-go="${nav.next || ''}"${!nav.next ? raw(' disabled') : ''} title="Trang sau · phím →">Sau${TA.icon('chevron-right')}</button>
            </div>

            <div class="vd-toggles">
              <div class="segmented" role="group" aria-label="Phiên bản trang sách">
                <button type="button" data-vd-mode="vi" aria-pressed="${uiState.mode === 'vi'}">Bản Việt hoá</button>
                <button type="button" data-vd-mode="orig" aria-pressed="${uiState.mode === 'orig'}">Bản gốc</button>
              </div>
              <button type="button" class="btn btn--sm${uiState.wide ? ' btn--primary' : ''}" data-vd-toggle-wide aria-pressed="${uiState.wide}" title="Phóng to trang sách tối đa (phím Z)">
                ${TA.icon('grid', { size: 15 })}
                ${uiState.wide ? 'Thu gọn cột' : 'Phóng to trang'}
              </button>
              <button type="button" class="btn btn--sm${uiState.showMeanings ? '' : ' btn--primary'}" data-vd-toggle-meanings aria-pressed="${!uiState.showMeanings}" title="Bật/tắt chế độ Tấm lọc đỏ (phím H)">
                ${TA.icon(uiState.showMeanings ? 'eye-off' : 'eye')}
                ${uiState.showMeanings ? 'Ẩn nghĩa (Tự nhớ)' : 'Hiện lại nghĩa Việt'}
              </button>
            </div>
          </div>
        </section>

        ${q ? renderSearchHits(searchHits, vmap, q) : ''}

        <div class="vd-layout${uiState.wide ? ' is-wide' : ''}">
          <div class="vd-stage-wrap">
            <div class="vd-canvas${!uiState.showMeanings ? ' is-masked' : ''}" style="aspect-ratio:${pageData.w || 1165}/${pageData.h || 1654}">
              <img class="vd-page-img" src="${imgSrc}" alt="4800 Visual TOEIC — Stage ${String(activeStage).padStart(2, '0')} ${pageData.unit ? `Unit ${pageData.unit} ${pageData.unitTitle}` : ''} (trang ${pageData.bookPage})" decoding="async">
              <div class="vd-overlay" aria-label="Các từ tương tác trên trang">
                ${pageData.words.map((w) => {
                  const isSel = activeSel && activeSel.id === w.id;
                  const isSaved = !!findVocabCard(vmap, w);
                  const cleanW = String(w.word || '').replace(/[★*]/g, '').trim();
                  const hotspot = w.bbox ? html`<button type="button"
                    class="vd-hotspot${isSel ? ' is-selected' : ''}${isSaved ? ' is-saved' : ''}"
                    style="left:${(w.bbox[0] * 100).toFixed(2)}%;top:${(w.bbox[1] * 100).toFixed(2)}%;width:${(w.bbox[2] * 100).toFixed(2)}%;height:${(w.bbox[3] * 100).toFixed(2)}%"
                    data-vd-select="${w.id}"
                    aria-pressed="${!!isSel}"
                    aria-label="${cleanW}: ${w.vi || 'xem chi tiết'}"
                    title="${cleanW}${uiState.showMeanings && w.vi ? ` — ${w.vi}` : ' (bấm để xem nghĩa & nghe)'}">${isSaved ? html`<span class="vd-hotspot__dot" aria-hidden="true"></span>` : ''}</button>` : '';

                  const revealed = uiState.showMeanings || isSel || uiState.peekId === w.id;
                  const meaning = showOverlayMeanings && w.meaningBbox && w.vi ? html`<span
                    class="vd-meaning${revealed ? '' : ' is-hidden'}${isSel ? ' is-selected' : ''}"
                    style="left:${(w.meaningBbox[0] * 100).toFixed(2)}%;top:${(w.meaningBbox[1] * 100).toFixed(2)}%;width:${(w.meaningBbox[2] * 100).toFixed(2)}%;height:${(w.meaningBbox[3] * 100).toFixed(2)}%"
                    aria-hidden="true">${revealed ? w.vi : '?'}</span>` : '';

                  return html`${meaning}${hotspot}`;
                })}
              </div>
            </div>
            <p class="xs muted vd-caption">
              Trang ${pageData.bookPage} · Phím tắt: <kbd>←</kbd> <kbd>→</kbd> chuyển trang · <kbd>H</kbd> ẩn/hiện nghĩa Việt · <kbd>Z</kbd> phóng to trang · Bấm vào ô từ để nghe &amp; thêm FSRS.
            </p>
          </div>

          <aside class="vd-side" aria-label="Chi tiết từ và danh sách trang">
            ${renderInspector(activeSel, vmap)}

            <section class="card vd-list-card">
              <div class="vd-list-card__head">
                <div>
                  <h2 class="card__title">Từ trên trang này</h2>
                  <p class="xs muted tabular-nums">${pageData.words.length} mục từ · ${pageInFsrs} đã trong sổ FSRS</p>
                </div>
                ${pageData.words.length && pageInFsrs < pageData.words.length
                  ? html`<button type="button" class="btn btn--sm" data-vd-add-page>${TA.icon('plus')}Thêm cả trang</button>`
                  : ''}
              </div>

              ${!pageData.words.length
                ? html`<p class="small muted">${pageData.kind === 'divider' ? 'Đây là trang mục lục đầu Stage. Dùng nút Sau hoặc chọn Unit phía trên để bắt đầu học.' : 'Trang ôn tập / kiểm tra tổng hợp.'}</p>`
                : html`<ul class="vd-wordlist">
                  ${pageData.words.map((w) => {
                    const isSel = activeSel && activeSel.id === w.id;
                    const saved = findVocabCard(vmap, w);
                    const cleanW = String(w.word || '').replace(/[★*]/g, '').trim();
                    const revealed = uiState.showMeanings || isSel;
                    return html`<li class="vd-wordrow${isSel ? ' is-selected' : ''}">
                      <button type="button" class="vd-wordrow__main" data-vd-select="${w.id}" aria-pressed="${!!isSel}">
                        <span class="vd-wordrow__term" lang="en">${cleanW}</span>
                        <span class="vd-wordrow__vi${revealed ? '' : ' is-masked'}">${revealed ? w.vi : 'Bấm để hiện nghĩa'}</span>
                      </button>
                      ${saved
                        ? html`<span class="vd-wordrow__badge" title="Đã có trong sổ FSRS" aria-label="Đã có trong sổ FSRS">${TA.icon('check', { size: 15 })}</span>`
                        : html`<button type="button" class="btn btn--ghost btn--icon btn--sm" data-vd-quick-add="${w.id}" aria-label="Thêm “${cleanW}” vào FSRS" title="Thêm vào FSRS">${TA.icon('plus', { size: 15 })}</button>`}
                    </li>`;
                  })}
                </ul>`}
            </section>
          </aside>
        </div>
      `;
    },
    mount(root, ctx) {
      if (!TA.visualDict.isLoaded() && !TA.visualDict.isUnavailable()) {
        TA.visualDict.ensure().then(() => {
          if (TA.router.current && TA.router.current.page.id === 'visual-dict') ctx.rerender();
        });
      }
      ctx.cleanup(TA.bus.on('visual-dict:ready', () => ctx.rerender()));

      ctx.on('click', '[data-vd-retry]', () => {
        TA.visualDict.ensure({ force: true }).then((cat) => {
          if (!cat) TA.ui.toast('Chưa thấy tệp tai-lieu/visual-toeic/catalog.js trên máy', { type: 'info' });
          ctx.rerender();
        });
      });

      const search = root.querySelector('#vd-search');
      if (search) {
        const onSearch = U.debounce(() => ctx.setQuery({ q: search.value.trim() || null }), 200);
        search.addEventListener('input', onSearch);
        ctx.cleanup(() => onSearch.cancel());
      }
      ctx.on('click', '[data-vd-clear-q]', () => ctx.setQuery({ q: null }));

      const stSel = root.querySelector('[data-vd-stage]');
      if (stSel) {
        stSel.addEventListener('change', () => {
          const st = Number(stSel.value) || 1;
          const p = TA.visualDict.firstPage(st);
          ctx.setQuery({ stage: String(st), page: p ? String(p) : null, word: null, q: null });
        });
      }
      const uSel = root.querySelector('[data-vd-unit]');
      if (uSel) {
        uSel.addEventListener('change', () => {
          const p = Number(uSel.value);
          if (p) ctx.setQuery({ page: String(p), word: null, q: null });
        });
      }

      ctx.on('click', '[data-vd-go]', (e, b) => {
        const p = Number(b.dataset.vdGo);
        if (p) { uiState.peekId = ''; ctx.setQuery({ page: String(p), word: null }); }
      });

      ctx.on('click', '[data-vd-jump-page]', (e, b) => {
        const p = Number(b.dataset.vdJumpPage);
        const w = b.dataset.vdJumpWord || null;
        if (p) ctx.setQuery({ page: String(p), word: w, q: null });
      });

      ctx.on('click', '[data-vd-mode]', (e, b) => {
        const m = b.dataset.vdMode === 'orig' ? 'orig' : 'vi';
        if (uiState.mode !== m) { uiState.mode = m; ctx.rerender(); }
      });

      ctx.on('click', '[data-vd-toggle-meanings]', () => {
        uiState.showMeanings = !uiState.showMeanings;
        uiState.peekId = '';
        ctx.rerender();
      });

      ctx.on('click', '[data-vd-toggle-wide]', () => {
        uiState.wide = !uiState.wide;
        ctx.rerender();
      });

      ctx.on('click', '[data-vd-zoom-src]', (e, b) => {
        const src = b.dataset.vdZoomSrc;
        if (!src) return;
        const cap = b.dataset.vdZoomCap || '';
        const dlg = document.createElement('dialog');
        dlg.className = 'dialog vd-zoom-dialog';
        dlg.setAttribute('aria-label', cap || 'Phóng to hình minh hoạ');
        dlg.innerHTML = String(html`
          <div class="vd-zoom-dialog__head">
            <strong>${cap || 'Tranh minh hoạ'}</strong>
            <button type="button" class="btn btn--ghost btn--icon btn--sm" data-zoom-close aria-label="Đóng">${TA.icon('x')}</button>
          </div>
          <div class="vd-zoom-dialog__body"><img src="${src}" alt="${cap}" decoding="async"></div>
        `);
        document.body.appendChild(dlg);
        const close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
        dlg.addEventListener('click', (ev) => { if (ev.target === dlg || ev.target.closest('[data-zoom-close]')) close(); });
        dlg.addEventListener('cancel', close);
        if (typeof dlg.showModal === 'function') dlg.showModal();
      });

      ctx.on('click', '[data-vd-select]', (e, b) => {
        const wid = b.dataset.vdSelect;
        if (!wid) return;
        uiState.peekId = wid;
        ctx.setQuery({ word: wid });
      });

      ctx.on('click', '[data-vd-speak]', (e, b) => {
        const w = b.dataset.vdSpeak;
        if (w && TA.speech) TA.speech.speak(w, { rate: b.dataset.slow ? 0.6 : 1 });
      });

      ctx.on('click', '[data-vd-add], [data-vd-quick-add]', (e, b) => {
        const wid = b.dataset.vdAdd || b.dataset.vdQuickAdd;
        const entry = TA.visualDict.wordById(wid);
        if (!entry) return;
        const r = addWordToFsrs(entry);
        if (r.added) TA.ui.toast(`Đã thêm “${r.card.word}” vào sổ ôn FSRS`);
        else TA.ui.toast(`“${r.card.word}” đã có trong sổ từ vựng`, { type: 'info' });
        ctx.rerender();
      });

      ctx.on('click', '[data-vd-open-card]', (e, b) => {
        const card = ctx.state.vocab.find((v) => v.id === b.dataset.vdOpenCard);
        if (card) TA.forms.vocab({ card });
      });

      ctx.on('click', '[data-vd-add-page]', () => {
        const reqPage = Number(ctx.query.page) || TA.visualDict.firstPage(Number(ctx.query.stage) || 0);
        const pageData = reqPage ? TA.visualDict.page(reqPage) : null;
        if (!pageData) return;
        const { added, skipped } = addPageToFsrs(pageData);
        if (added) TA.ui.toast(`Đã thêm ${added} từ vào sổ FSRS${skipped ? ` (bỏ qua ${skipped} từ đã có)` : ''}`);
        else TA.ui.toast('Toàn bộ từ của trang này đã có trong sổ FSRS', { type: 'info' });
        ctx.rerender();
      });

      // Phím tắt ← / → lật trang và H ẩn/hiện nghĩa Việt khi không gõ vào ô nhập
      const onKey = (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
        if (document.querySelector('.panel, .palette, .dialog[open]')) return;
        if (!TA.visualDict.isLoaded()) return;
        const curP = Number(ctx.query.page) || TA.visualDict.firstPage(Number(ctx.query.stage) || 0);
        if (!curP) return;
        const nav = TA.visualDict.neighbors(curP);
        if (e.key === 'ArrowLeft' && nav.prev) {
          e.preventDefault();
          ctx.setQuery({ page: String(nav.prev), word: null });
        } else if (e.key === 'ArrowRight' && nav.next) {
          e.preventDefault();
          ctx.setQuery({ page: String(nav.next), word: null });
        } else if (e.key.toLowerCase() === 'h') {
          e.preventDefault();
          uiState.showMeanings = !uiState.showMeanings;
          uiState.peekId = '';
          ctx.rerender();
        } else if (e.key.toLowerCase() === 'z') {
          e.preventDefault();
          uiState.wide = !uiState.wide;
          ctx.rerender();
        }
      };
      document.addEventListener('keydown', onKey);
      ctx.cleanup(() => document.removeEventListener('keydown', onKey));
    },
  });
})(window.TA);
