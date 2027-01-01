/**
 * Mảnh giao diện dùng lại giữa các trang (chỉ trả về SafeHTML, không gắn sự kiện).
 */
(function (TA) {
  'use strict';

  const { html, raw } = TA.h;
  const U = TA.util;
  const T = TA.toeic;

  function partChips(parts = []) {
    return html`${parts.map((p) => {
      const part = T.part(p);
      return part ? html`<span class="part part--${part.sec}" title="Part ${p} · ${part.name}">P${p}</span>` : '';
    })}`;
  }

  function scopeChip(scope) {
    const c = T.scopeChip(scope);
    return html`<span class="part ${c.cls}" title="${c.title || ''}">${c.text}</span>`;
  }

  function statusChip(status) {
    const s = T.sessionStatus(status);
    return html`<span class="chip ${s.chip}">${s.label}</span>`;
  }

  function dateBlock(iso, today = U.todayISO()) {
    const d = U.parseISO(iso);
    return html`<div class="date-block${iso === today ? ' date-block--today' : ''}" aria-hidden="true">
      <div class="date-block__dow">${U.dowShort(iso)}</div>
      <div class="date-block__day">${d.getDate()}</div>
    </div>`;
  }

  function empty({ icon = 'inbox', title, text, actions = '', center = false }) {
    return html`<div class="empty${center ? ' empty--center' : ''}">
      <div class="empty__icon">${TA.icon(icon)}</div>
      <div class="empty__title">${title}</div>
      ${text ? html`<p class="empty__text">${text}</p>` : ''}
      ${actions ? html`<div class="row-wrap">${actions}</div>` : ''}
    </div>`;
  }

  function callout(text, { icon = 'bulb', tone = '' } = {}) {
    return html`<div class="callout${tone ? ` callout--${tone}` : ''}">${TA.icon(icon)}<div>${text}</div></div>`;
  }

  function meter(value, max, { tone = '', thin = false, label = '' } = {}) {
    const ratio = max ? U.clamp(value / max, 0, 1) : 0;
    return html`<div class="meter${tone ? ` meter--${tone}` : ''}${thin ? ' meter--thin' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}" aria-label="${label}"><span style="--pct:${ratio.toFixed(4)}"></span></div>`;
  }

  /** Tóm tắt bên phải bản đồ ngày học, từ TA.stats.rhythm(). Khung chưa có ngày nào học thì rỗng (CSS ẩn luôn vạch ngăn). */
  function rhythm(r) {
    if (!r || !r.active) return '';
    const sameYear = (iso) => iso.slice(0, 4) === r.today.slice(0, 4);
    const { longest: l, best: b } = r;
    const style = sameYear(l.from) && sameYear(l.to) ? 'short' : 'numeric';
    const span = l.from === l.to ? U.fmtDate(l.from, style) : `${U.fmtDate(l.from, style)} – ${U.fmtDate(l.to, style)}`;
    const item = (label, n, unit, note) => html`<div class="stat"><span class="stat__label">${label}</span>
      <span class="stat__value">${n} <small>${unit}</small></span><span class="stat__delta">${note}</span></div>`;
    return html`${item('Đã học', r.active, 'ngày', `trong ${r.weeks} tuần`)}
      ${item('Chuỗi dài nhất', l.n, 'ngày', span)}
      ${item('Học nhiều nhất', b.n, 'hoạt động', U.fmtDate(b.date, 'dow-short'))}`;
  }

  function encounters(n, target = TA.srs.ENCOUNTER_TARGET) {
    const on = Math.min(n, target);
    return html`<span class="encounters" title="Đã gặp ${n}/${target} lần">${Array.from({ length: target }, (_, i) => raw(`<i${i < on ? ' class="on"' : ''}></i>`))}<span style="margin-left:5px">${n}/${target}</span></span>`;
  }

  /**
   * "Gặp trong đề": câu thật chứa từ trong bài đã làm xong (TA.contexts), từ được đánh dấu. Chưa có câu nào thì rỗng,
   * trừ khi emptyHint (vd. Từ điển Hình ảnh) và chưa làm bài nào.
   */
  function examContexts(state, word, { limit = 2, emptyHint = false } = {}) {
    if (!TA.contexts || !word) return '';
    const r = TA.contexts.find(state, word, { limit });
    if (!r.items.length) {
      return emptyHint && !r.exercises
        ? html`<p class="ctx-ets__hint xs muted">Làm xong một đề hay bài tập, câu thật có từ này trong bài sẽ hiện ở đây.</p>`
        : '';
    }
    return html`<div class="ctx-ets">
      <div class="xs muted">Gặp trong bài đã làm · ${r.total} câu${r.total > r.items.length ? ` (hiện ${r.items.length})` : ''}</div>
      <ul class="ctx-ets__list">
        ${r.items.map((it) => html`<li><span class="ctx-ets__text" lang="en">${TA.contexts.parts(it.text, word).map((p, i) => (i % 2 ? html`<mark>${p}</mark>` : p))}</span>
          <span class="ctx-ets__src xs muted">${it.label}</span></li>`)}
      </ul>
    </div>`;
  }

  /** Thẻ đang ngoài lượt ôn: 'Đang nghỉ', 'Chờ khám', hoặc ''. */
  const pausedText = (card) => (card.suspended ? 'Đang nghỉ' : card.leech && card.leech.paused ? 'Chờ khám' : '');

  function nextReviewText(card, today = U.todayISO()) {
    if (pausedText(card)) return pausedText(card);
    if (TA.srs.isNew(card)) return 'Chưa ôn';
    const n = U.diffDays(today, card.srs.due);
    if (n <= 0) return 'Đến hạn ôn';
    if (n === 1) return 'Ôn ngày mai';
    return `Ôn sau ${n} ngày`;
  }

  /**
   * Nút nghe cho một từ: phát âm (tệp ghi âm nếu có, không thì giọng máy) và "Nghe chậm" (tốc độ chọn trong Cài đặt → Phát âm).
   * Trang gắn sự kiện: ctx.on('click', '[data-action="speak"]', (e, b) => TA.ui.speakFrom(b)).
   */
  function speakButtons(card, { size = 'sm' } = {}) {
    if (!TA.ui.canSpeak()) return '';
    const sm = size === 'sm' ? ' btn--sm' : '';
    const slowTxt = TA.speech && TA.speech.slowLabel ? TA.speech.slowLabel() : '0,9×';
    return html`<span class="speak-group">
      <button type="button" class="btn btn--ghost btn--icon${sm}" data-action="speak" data-id="${card.id}" aria-label="Phát âm “${card.word}”" title="Phát âm">${TA.icon('volume')}</button>
      <button type="button" class="btn btn--ghost${sm} speak-accent" data-action="speak" data-id="${card.id}" data-accent="us" aria-label="Nghe giọng Mỹ “${card.word}”" title="Giọng Mỹ">US</button>
      <button type="button" class="btn btn--ghost${sm} speak-accent" data-action="speak" data-id="${card.id}" data-accent="uk" aria-label="Nghe giọng Anh “${card.word}”" title="Giọng Anh">UK</button>
      <button type="button" class="btn btn--ghost${sm} speak-slow" data-action="speak" data-id="${card.id}" data-slow="1" aria-label="Nghe chậm ${slowTxt} “${card.word}”" title="Nghe chậm (${slowTxt})">${slowTxt}</button>
    </span>`;
  }

  /** Bảng họ từ (vocab.family; không có thì họ từ của khối tra từ điển): dạng từ và từ loại; từ đang học được đánh dấu. */
  function familyTable(card) {
    const fam = TA.vocab.familyFor(card);
    if (!fam.length) return '';
    const cur = U.fold(card.word);
    return html`<table class="family" aria-label="Họ từ của ${card.word}">
      <caption class="sr-only">Họ từ của ${card.word}</caption>
      <tbody>${fam.map((f) => {
        const pos = T.pos(f.pos);
        return html`<tr${U.fold(f.word) === cur ? raw(' class="is-current"') : ''}><th scope="row" lang="en">${f.word}</th><td>${pos ? pos.full : f.pos}</td></tr>`;
      })}</tbody>
    </table>`;
  }

  /**
   * Ảnh ở mặt sau thẻ: ảnh người học tự thêm (IndexedDB, hiện qua TA.media.hydrate) trước, rồi ảnh của nội dung
   * lớp kèm ghi công. Không có ảnh thì rỗng. Ảnh chỉ hiện sau khi đã tự nhớ (mặt sau, chi tiết từ).
   */
  function cardImage(card) {
    if (card.imageFile) {
      return html`<figure class="card-img"><img data-file="${card.imageFile}" alt="Ảnh bạn thêm cho “${card.word}”" decoding="async"><figcaption>Ảnh của bạn</figcaption></figure>`;
    }
    const src = TA.vocab.imageOf(card);
    if (src) {
      // Không dùng loading="lazy": trong panel cuộn, ảnh lười có thể không bao giờ tải (và không báo lỗi tệp thiếu)
      return html`<figure class="card-img"><img data-media src="${src}" alt="Ảnh minh hoạ cho “${card.word}”" decoding="async">${card.imageCredit ? html`<figcaption>${card.imageCredit}</figcaption>` : ''}</figure>`;
    }
    // Mục sách đúng nguồn của thẻ (vdRefs, nhãn sách, nghĩa), không phải mục đầu tiên trùng chính tả
    const VD = TA.visualDict;
    const vd = VD && VD.isLoaded() && card && card.word ? (VD.entryForCard ? VD.entryForCard(card) : VD.findWord(card.word)) : null;
    if (!vd) return '';
    const book = VD.bookOf(vd);
    const href = VD.pageHref(vd);
    const where = html`<span>${VD.sourceLine(vd) || book.title}</span> · <a href="${href}">Mở trang sách, tô sáng từ này</a>`;
    if (vd.crop) {
      return html`<figure class="card-img card-img--visual"><a href="${href}" class="vd-thumb__link" aria-label="Mở trang sách, tô sáng “${card.word}”"><img data-media src="${vd.crop.src}" alt="Minh hoạ ${book.title} cho “${card.word}”" decoding="async"></a><figcaption>${where}</figcaption></figure>`;
    }
    // Ảnh trang gốc thu nhỏ quanh chủ thể của từ: vùng hình + vòng quanh số in (Oxford), hoặc khung chữ đã đo trên trang
    // (từ đầu mục 4800, nhãn chưa có chấm số); bấm khung là mở trang sách và tô sáng từ đó. Chưa có toạ độ thì không có ảnh.
    const view = VD.focusView ? VD.focusView(vd, { label: true }) : null;
    if (!view) return '';
    const alt = view.kind === 'label' ? `Chỗ in “${card.word}” trên trang ${book.title}` : `Vùng tranh của “${card.word}” trong ${book.title}`;
    return focusThumb(view, { alt, caption: where, cls: 'card-img', href, label: `Mở trang sách, tô sáng “${card.word}”` });
  }

  /**
   * Khung nhỏ cắt ảnh trang bằng CSS theo TA.visualDict.focusView (không tạo tệp ảnh): ảnh phóng sao cho phần `view`
   * lấp đầy khung, viền quanh vùng `box`, vòng quanh chấm số `ring`. img[data-media]: ảnh hỏng thì cả khung ẩn.
   */
  function focusThumb(view, { alt = '', caption = '', cls = '', href = '', label = '' } = {}) {
    if (!view || !view.src) return '';
    const pc = (n) => `${(n * 100).toFixed(2)}%`;
    const v = view.view;
    const imgStyle = `width:${pc(1 / v.w)};height:${pc(1 / v.h)};left:${pc(-v.x / v.w)};top:${pc(-v.y / v.h)}`;
    const frame = html`<div class="vd-thumb__frame" style="--ar:${view.aspect}">
        <img data-media src="${view.src}" alt="${alt}" decoding="async" draggable="false" style="${imgStyle}">
        ${view.box ? html`<span class="vd-thumb__box" aria-hidden="true" style="left:${pc(view.box.x)};top:${pc(view.box.y)};width:${pc(view.box.w)};height:${pc(view.box.h)}"></span>` : ''}
        ${view.ring ? html`<span class="vd-thumb__ring" aria-hidden="true" style="left:${pc(view.ring.x)};top:${pc(view.ring.y)}"></span>` : ''}
      </div>`;
    // href: bấm khung để mở trang sách và tô sáng từ (phần từ vựng); không có thì khung tĩnh như cũ
    return html`<figure class="vd-thumb${cls ? ` ${cls}` : ''}">
      ${href ? html`<a class="vd-thumb__link" href="${href}" aria-label="${label || alt}">${frame}</a>` : frame}
      ${caption ? html`<figcaption>${caption}</figcaption>` : ''}
    </figure>`;
  }

  /** "Khả năng nhớ bây giờ: 87%" (FSRS) cho thẻ đã ôn; thẻ mới thì rỗng. */
  function recallText(state, card, kind = 'main', today = U.todayISO()) {
    const r = TA.srs.recall(state, card, kind, today);
    if (r == null) return '';
    if (r > 0.99 && TA.srs.justForgot(state, card.id, kind)) return html`<span class="recall">Vừa quên · đang học lại</span>`;
    const pct = Math.round(r * 100);
    return html`<span class="recall" title="Ước lượng: xác suất bạn nhớ được thẻ này vào hôm nay">Khả năng nhớ bây giờ: <b>${pct}%</b></span>`;
  }

  /** Nhãn cho bài do trợ lý soạn thêm (exercise.origin = 'tro-ly'). */
  function originChip(ex) {
    return ex && ex.origin === 'tro-ly'
      ? html`<span class="chip chip--warn" title="Bài do trợ lý AI soạn thêm (vd. luyện từ lỗi sai), không phải bài của giáo viên">${TA.icon('spark')}Trợ lý soạn</span>`
      : '';
  }

  const IPA_FROM = { wiktionary: 'Wiktionary (CC BY-SA 4.0)', cmudict: 'CMUdict', britfone: 'Britfone' };
  /** Phiên âm của thẻ; phiên âm tự lấy có gạch chấm và chú thích đúng nguồn khi rê chuột. */
  function ipaText(card, cls = 'word__ipa') {
    if (!card.ipa) return '';
    const from = IPA_FROM[card.ipaSource];
    return from
      ? html`<span class="${cls} ipa--auto" lang="en" title="Phiên âm tự lấy từ ${from}, không phải của giáo viên">${card.ipa}</span>`
      : html`<span class="${cls}" lang="en">${card.ipa}</span>`;
  }

  /**
   * Mức độ của từ: đọc từ card.dict.level; chưa có thì lấy ở TA.dict nếu lõi đã nạp.
   * (TA.dict). → { cefr?, gb?, tsl?, ngsl?, bsl?, nawl? } | null.
   */
  function levelOf(card) {
    const d = TA.vocab.dictOf(card);
    if (d && d.level) return d.level;
    return TA.dict && TA.dict.isLoaded() && card && card.word ? TA.dict.levelOf(card.word) : null;
  }

  /** Chữ ngắn của nhãn mức độ: "B1", "B1 · TSL #412", hoặc "#1090" (hạng Google Books) khi không có CEFR, TSL. */
  function levelText(level) {
    if (!level) return '';
    const parts = [level.cefr || '', level.tsl ? `TSL #${level.tsl}` : ''].filter(Boolean);
    if (!parts.length && level.gb) parts.push(`#${level.gb}`);
    return parts.join(' · ');
  }

  /** Lời giải thích đầy đủ của nhãn mức độ (title). */
  function levelTitle(level) {
    if (!level) return '';
    return [
      level.cefr && `Mức CEFR ${level.cefr} (CEFR-J, Octanove)`,
      level.tsl && `hạng ${level.tsl} trong TOEIC Service List`,
      level.bsl && `hạng ${level.bsl} trong Business Service List`,
      level.ngsl && `hạng ${level.ngsl} trong New General Service List`,
      level.nawl && `hạng ${level.nawl} trong New Academic Word List`,
      level.gb && `hạng tần suất ${level.gb} trong tiếng Anh viết (Google Books)`,
    ].filter(Boolean).join(' · ');
  }

  /** Nhãn mức độ nhỏ trên thẻ từ (sổ từ vựng, tab Từ vựng của buổi học); không có mức độ thì rỗng. */
  function levelChip(card) {
    const level = levelOf(card);
    const t = levelText(level);
    return t ? html`<span class="chip chip--outline level-chip" title="${levelTitle(level)}"><span class="sr-only">Mức độ: </span>${t}</span>` : '';
  }

  function wordCard(card, { actions = true, today = U.todayISO(), hasNote = false } = {}) {
    const st = TA.srs.status(card);
    const pos = T.pos(card.pos);
    const fam = TA.vocab.familyFor(card).slice(0, 4);
    const noteText = String(card.note || '').trim();
    const isTrap = /bẫy|nhầm|dễ sai|phân biệt|cẩn thận/i.test(noteText);
    return html`<article class="word" data-word="${card.id}" data-speak-scope>
      <div class="word__top">
        <div class="word__head">
          <span class="word__term" lang="en">${card.word}</span>
          ${ipaText(card)}
          ${pos ? html`<span class="word__pos" title="${pos.full}">${pos.label}</span>` : ''}
        </div>
        ${actions ? html`<div class="word__actions">
          ${speakButtons(card)}
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-action="word-note" data-id="${card.id}" aria-label="${hasNote ? 'Mở ghi chú từ vựng' : 'Tạo ghi chú từ vựng'} cho “${card.word}”" title="${hasNote ? 'Mở ghi chú trong vở' : 'Ghi chú từ vựng trong vở'}">${TA.icon(hasNote ? 'book' : 'file')}</button>
          <button type="button" class="btn btn--ghost btn--icon btn--sm" data-action="edit-word" data-id="${card.id}" aria-label="Chi tiết và sửa “${card.word}”" title="Chi tiết, sửa">${TA.icon('pen')}</button>
        </div>` : ''}
      </div>
      <div class="word__meaning">${card.meaning || html`<span class="muted">Chưa có nghĩa</span>`}</div>
      ${card.example ? html`<div class="word__example" lang="en">${TA.vocab.highlight(card.example, card.word)}</div>` : ''}
      ${card.collocations ? html`<div class="word__meta-line small muted"><span class="word__meta-lbl">Cụm từ:</span> <span lang="en">${card.collocations}</span></div>` : ''}
      ${fam.length > 1 ? html`<div class="word__meta-line small muted"><span class="word__meta-lbl">Họ từ:</span> <span lang="en">${fam.map((f, i) => html`${i ? ' · ' : ''}${f.word}${f.pos ? ` (${f.pos})` : ''}`)}</span></div>` : ''}
      ${noteText ? html`<div class="word__note${isTrap ? ' is-trap' : ''}">${isTrap ? html`<span class="word__trap-lbl">${TA.icon('alert', { size: 12 })}Bẫy/Mẹo:</span> ` : html`<span class="word__meta-lbl">Ghi chú:</span> `}${noteText}</div>` : ''}
      <div class="word__foot">
        <span class="chip ${st.chip}">${st.label}</span>
        ${levelChip(card)}
        ${encounters(TA.srs.encounters(card))}
        ${pausedText(card) ? html`<span class="chip chip--warn">${pausedText(card)}</span>` : html`<span>${nextReviewText(card, today)}</span>`}
        ${(card.tags || []).includes('lỗi sai') ? html`<span class="chip chip--warn">${TA.icon('flag')}Lỗi sai</span>` : ''}
        <span class="speak-note" data-speak-note hidden></span>
      </div>
    </article>`;
  }

  function scoreText(src) {
    // Điểm đang hiện: điểm của lần Luyện vài Part hay làm bỏ dở (bản 2.8.0 ghi đè lên bài) không tính
    const ex = src.kind === 'mock' && TA.exam && TA.exam.scoreView ? TA.exam.scoreView(src) : src;
    if (ex.kind === 'mock' && (ex.listening != null || ex.reading != null)) {
      const total = TA.exercises.mockTotal(ex);
      // Chỉ có một phần (L hoặc R): không có tổng 10–990, hiện điểm phần đó
      if (total == null) return html`<b class="num">${ex.listening ?? ex.reading}</b> <span class="muted xs">${ex.listening != null ? 'chỉ Listening' : 'chỉ Reading'} · ước tính</span>`;
      return html`<b class="num">${total}</b> <span class="muted xs">L ${ex.listening ?? '–'} · R ${ex.reading ?? '–'} · ước tính</span>`;
    }
    if (ex.status !== 'done') return html`<span class="muted">—</span>`;
    // correct == null: đã làm nhưng chưa chấm (chưa có đáp án hoặc chưa ghi số câu đúng), không tính là 0
    if (ex.correct == null || ex.correct === '') {
      if (ex.total == null && !(ex.questions || []).length) return html`<span class="muted">—</span>`;
      return html`<span class="muted">${ex.total != null ? `–/${ex.total} · ` : ''}chưa chấm</span>`;
    }
    if (ex.total == null) return html`<span class="muted">—</span>`;
    const p = TA.exercises.accuracy(ex);
    return html`<b class="num">${ex.correct}/${ex.total}</b> <span class="muted xs">${U.fmtPct(p)}</span>`;
  }

  function exerciseStatus(ex, today = U.todayISO()) {
    // Đáp án đổi sau khi làm: điểm đang hiện là điểm cũ cho tới khi chấm lại
    if (ex.status === 'done' && (ex.questions || []).length && TA.exercises.staleCount(ex)) {
      return html`<span class="chip chip--warn" title="Mở bài và bấm “Chấm lại theo đáp án mới”">${TA.icon('info')}Có đáp án mới</span>`;
    }
    if (ex.status === 'done') return html`<span class="chip chip--accent">${TA.icon('check')}Đã làm</span>`;
    if (ex.dueDate && ex.dueDate < today) return html`<span class="chip chip--danger">${TA.icon('alert')}Quá hạn</span>`;
    if (ex.dueDate) return html`<span class="chip chip--outline">Hạn ${U.relativeDay(ex.dueDate, today).toLowerCase()}</span>`;
    return html`<span class="chip chip--outline">Chưa làm</span>`;
  }

  /** Thanh ngang theo Part: rows = partStats(). */
  function partBars(rows) {
    const groups = [['L', 'Listening', 'headphones'], ['R', 'Reading', 'reading']];
    return html`<div class="bars">${groups.map(([sec, name, icon]) => html`
      <div class="bars__group">${TA.icon(icon)}${name}</div>
      ${rows.filter((r) => r.part.sec === sec).map((r) => html`
        <div class="bar-row bar-row--part" data-tip="${r.total ? `Part ${r.part.id}: ${r.correct}/${r.total} câu đúng qua ${r.n} bài` : `Part ${r.part.id}: chưa có bài`}">
          <span class="bar-row__label">P${r.part.id} · ${r.part.name}</span>
          <span class="bar-row__track"><span class="bar-row__fill" style="--pct:${U.clamp((r.pct ?? 0) / 100, 0, 1).toFixed(4)};background:var(--viz-${sec === 'L' ? 1 : 2})"></span></span>
          <span class="bar-row__value">${r.pct == null ? html`<small>chưa có</small>` : html`${U.fmtPct(r.pct)} <small>· ${r.total} câu</small>`}</span>
        </div>`)}
    `)}</div>`;
  }

  /**
   * Đường xu hướng nhỏ của tỉ lệ đúng/điểm % (0–100), cũ → mới; vạch đứt là mức 80%, chấm ở lượt mới nhất. Màu theo
   * currentColor (đặt màu ở phần tử bao). Dùng ở Tiến độ (lịch sử làm bài) và Nói & Viết (tổng quan theo dạng câu).
   */
  function sparkline(trend, { w = 132, h = 36 } = {}) {
    if (!trend || !trend.length) return html`<span class="xs muted">Chưa có lượt chấm điểm</span>`;
    const W = w, H = h, pad = 4;
    const x = (i) => (trend.length === 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (trend.length - 1));
    const y = (p) => pad + (1 - Math.max(0, Math.min(100, Number(p) || 0)) / 100) * (H - 2 * pad);
    const pts = trend.map((t, i) => `${x(i).toFixed(1)},${y(t.pct).toFixed(1)}`).join(' ');
    const last = trend[trend.length - 1];
    return html`<svg class="hist-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Tỉ lệ đúng ${trend.length} lượt gần nhất: ${trend.map((t) => (t.pct == null ? '–' : `${Math.round(t.pct)}%`)).join(', ')}">
      <line class="hist-spark__goal" x1="0" x2="${W}" y1="${y(80).toFixed(1)}" y2="${y(80).toFixed(1)}"></line>
      ${trend.length > 1 ? html`<polyline points="${pts}"></polyline>` : ''}
      <circle cx="${x(trend.length - 1).toFixed(1)}" cy="${y(last.pct).toFixed(1)}" r="3.5"></circle>
    </svg>`;
  }

  TA.views = {
    sparkline,
    partChips, scopeChip, statusChip, dateBlock, empty, callout, meter, rhythm, encounters, examContexts,
    nextReviewText, wordCard, ipaText, speakButtons, familyTable, cardImage, focusThumb, recallText, originChip, levelOf, levelText, levelTitle, levelChip,
    scoreText, exerciseStatus, partBars,
  };
})(window.TA);
