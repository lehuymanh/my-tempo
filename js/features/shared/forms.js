/**
 * Các panel nhập liệu dùng chung: từ vựng, nhập nhiều từ, buổi học, bài tập (kèm lỗi sai).
 * Mọi panel ghi dữ liệu qua TA.store.update → trang đang mở tự vẽ lại.
 */
(function (TA) {
  'use strict';

  const { html, attr, raw } = TA.h;
  const U = TA.util;
  const T = TA.toeic;

  function sessionOptions(state, selected) {
    const list = [...TA.sessions.sorted(state)].reverse();
    return html`<option value="">— Không gắn buổi học —</option>${list.map((s) => html`
      <option value="${s.id}"${attr('selected', s.id === selected)}>${U.fmtDate(s.date, 'short')} · ${TA.sessions.label(state, s)}</option>`)}`;
  }

  function field(label, control, { hint = '', full = false, required = false } = {}) {
    return html`<label class="field${full ? ' full' : ''}">
      <span class="field__label">${label}${required ? html`<span class="req">*</span>` : ''}</span>
      ${control}
      ${hint ? html`<span class="field__hint">${hint}</span>` : ''}
      <span class="field__error"></span>
    </label>`;
  }

  /** Chỉ ghi các ô người học đã đổi; conflicts liệt kê ô cũng bị đổi ở nơi khác so với base. */
  function editPatch(v, init, live, base = init) {
    const norm = (x) => JSON.stringify(x === undefined || x === null ? '' : x);
    const patch = {}, conflicts = [];
    for (const k of Object.keys(v)) {
      const known = Object.prototype.hasOwnProperty.call(init, k);
      if (known ? norm(v[k]) === norm(init[k]) : norm(v[k]) === norm(live[k])) continue;
      patch[k] = v[k];
      if (known && norm(live[k]) !== norm(base[k]) && norm(live[k]) !== norm(v[k])) conflicts.push(k);
    }
    return { patch, conflicts };
  }
  /** Hỏi khi cùng một ô đã được sửa ở nơi khác, chọn từng ô: trả các ô người học giữ bản của mình. */
  async function askConflicts(conflicts, labels, live, v, subject) {
    if (!conflicts.length) return [];
    const show = (x) => (x === undefined || x === null || x === '' ? '(trống)' : Array.isArray(x) ? `${x.length} mục` : String(x).slice(0, 60));
    const lines = conflicts.map((k) => `${labels[k] || k}: nơi khác đã đổi thành “${show(live[k])}”, bạn đang sửa thành “${show(v[k])}”.`);
    const mine = await TA.ui.confirm({
      title: `${subject} vừa được sửa ở nơi khác`,
      message: `${lines.join(' ')} Đánh dấu những ô dùng bản của bạn. Các ô khác bạn đã sửa vẫn được lưu.`,
      choices: conflicts.map((k) => ({ name: k, label: `Dùng bản của tôi: ${labels[k] || k}`, checked: true })),
      confirmLabel: 'Lưu theo lựa chọn', cancelLabel: 'Giữ bản kia',
    });
    return mine ? conflicts.filter((k) => mine === true || mine[k]) : [];
  }
  /** Giá trị các ô lúc mở hộp (không đọc được thì {}: mọi ô được coi là chưa biết, chỉ ghi ô khác bản đang lưu). */
  function openValues(form) {
    try { return TA.ui.formValues(form) || {}; } catch { return {}; }
  }
  const VOCAB_LABELS = { word: 'Từ', meaning: 'Nghĩa', ipa: 'Phiên âm', pos: 'Từ loại', example: 'Câu ví dụ', collocations: 'Cụm từ đi kèm', note: 'Ghi chú', date: 'Ngày học', sessionId: 'Buổi học' };
  const EXERCISE_LABELS = { title: 'Tên bài', kind: 'Loại', scope: 'Phạm vi', status: 'Trạng thái', dueDate: 'Hạn nộp', date: 'Ngày làm', sessionId: 'Buổi học', predicted: 'Dự đoán', minutes: 'Thời gian', total: 'Số câu', correct: 'Số câu đúng', listening: 'Điểm Listening', reading: 'Điểm Reading', note: 'Ghi chú', mistakes: 'Sổ lỗi sai', doneAt: 'Ngày làm' };

  /**
   * Lời báo lỗi khi tìm ảnh, tra trực tuyến: tiếng Việt, kèm gợi ý thử lại, thay cho err.message trần (thường là tiếng Anh
   * của trình duyệt như "Failed to fetch"). Lời máy chủ đã viết tiếng Việt (vd. quá thời gian chờ) thì giữ làm nguyên nhân.
   */
  function netErrorText(what, err) {
    const m = String((err && err.message) || '').trim();
    const offline = typeof navigator !== 'undefined' && navigator && navigator.onLine === false;
    let cause = 'dịch vụ trực tuyến chưa trả lời';
    if (offline || (err && err.name === 'TypeError') || /failed to fetch|networkerror|load failed|fetch failed|network|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|socket/i.test(m)) {
      cause = 'không kết nối được mạng (hoặc Nhịp đã tắt)';
    } else if (/^HTTP 5\d\d$/.test(m)) cause = 'dịch vụ trực tuyến đang bận hoặc lỗi';
    else if (/[À-ỹĐđ]/.test(m)) cause = m.replace(/[.\s]+$/, '');
    return `${what}: ${cause}. Kiểm tra kết nối mạng rồi thử lại sau ít phút.`;
  }

  /** Câu báo phạm vi từ điển học tập (nghĩa Việt + ví dụ song ngữ chuẩn) khi từ đang tra chưa có trong kho; số từ lấy từ dữ liệu. */
  function learnerScopeText() {
    const c = TA.dict && TA.dict.currentLearner ? TA.dict.currentLearner() : null;
    const n = c ? (Number(c.count) || Object.keys(c.w).length) : 0;
    return n
      ? `Từ này chưa có nghĩa tiếng Việt và ví dụ chuẩn TOEIC; ${n} từ đã có, đang mở rộng. Phần dưới là tra cứu tham khảo.`
      : 'Từ này chưa có nghĩa tiếng Việt và ví dụ chuẩn TOEIC (kho ví dụ chuẩn chưa nạp được). Phần dưới là tra cứu tham khảo.';
  }

  /** Hỏi xác nhận trước khi Esc, bấm nền, nút X đóng panel còn chữ gõ dở (nút Huỷ đóng ngay); trả hàm gỡ trình nghe. */
  function askClose(el, api, { dirty, message }) {
    const prev = el.previousElementSibling;
    const overlay = prev && prev.classList.contains('overlay') ? prev : null;
    const doc = el.ownerDocument;
    if (!doc) return () => {};
    let asking = false;
    const ask = async () => {
      if (asking) return;
      asking = true;
      let ok = false;
      try {
        ok = await TA.ui.confirm({
          title: 'Bỏ nội dung đang nhập?', message,
          confirmLabel: 'Bỏ', cancelLabel: 'Tiếp tục nhập', danger: true,
        });
      } finally {
        asking = false;
      }
      if (ok && el.isConnected) api.close();
    };
    const onKeyCap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !el.isConnected) return;
      if (doc.querySelector('.dialog[open], dialog[open]')) return;
      if (!asking && !dirty()) return;
      e.preventDefault();
      ask();
    };
    const onClickCap = (e) => {
      const x = e.target.closest && e.target.closest('.panel__head [data-close]');
      if (!(overlay && e.target === overlay) && !(x && el.contains(x))) return;
      if (!el.isConnected || (!asking && !dirty())) return;
      e.stopPropagation();
      ask();
    };
    // Đổi trang thì router hỏi, đóng cửa sổ thì trình duyệt hỏi
    const onUnload = (e) => { if (el.isConnected && dirty()) e.preventDefault(); };
    const offLayer = TA.router && TA.router.guardLayer ? TA.router.guardLayer(() => (el.isConnected && dirty()
      ? { title: 'Bỏ nội dung đang nhập?', message, confirmLabel: 'Bỏ', cancelLabel: 'Tiếp tục nhập', danger: true } : null)) : () => {};
    doc.addEventListener('keydown', onKeyCap, true);
    doc.addEventListener('click', onClickCap, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      offLayer();
      doc.removeEventListener('keydown', onKeyCap, true);
      doc.removeEventListener('click', onClickCap, true);
      window.removeEventListener('beforeunload', onUnload);
    };
  }

  // ---------- Từ vựng ----------
  /** Trạng thái thẻ thêm của từ (loại đang bật trong Cài đặt) cho khối chi tiết. */
  function extraStatus(state, item, kind, today) {
    if (item.suspended || (item.leech && item.leech.paused)) return 'tạm dừng cùng thẻ chính';
    if (!TA.vocab.extraOk(item, kind, TA.speech.env())) {
      return kind === 'cloze' ? 'câu ví dụ chưa chứa từ này' : kind === 'forms' ? 'từ chưa có họ từ' : 'chưa dùng được cho từ này';
    }
    const ex = TA.srs.srsOf(item, kind);
    if (!(ex && ex.last) && item.srs && item.srs.last >= today) return 'mở từ ngày mai (hôm nay đã ôn thẻ chính)';
    if (ex && ex.last) {
      const r = TA.srs.recall(state, item, kind, today);
      return `${TA.views.nextReviewText({ srs: ex }, today)}${r == null ? '' : ` · nhớ ${Math.round(r * 100)}%`}`;
    }
    if (ex || (item.srs && item.srs.reps > 0)) return 'vào hàng ôn như thẻ mới';
    return 'mở sau lần đầu bạn nhớ được thẻ chính';
  }

  /** Các nghĩa (tách bởi ";") tách được thành thẻ riêng; thẻ một nghĩa hoặc thẻ lỗi sai thì rỗng. */
  function senseParts(item) {
    if (TA.vocab.isMistake(item)) return [];
    const parts = String(item.meaning || '').split(';').map((t) => t.trim()).filter(Boolean);
    return parts.length > 1 ? parts : [];
  }
  function splitBlock(item) {
    const parts = senseParts(item);
    return parts.length ? html`<ul class="split-senses" aria-label="Tách nghĩa thành thẻ riêng">${parts.map((p, i) => html`<li><span>${p}</span>
      <button type="button" class="btn btn--sm" data-split-sense="${i}" aria-label="Tách nghĩa “${p}” thành thẻ riêng">Tách thành thẻ</button></li>`)}</ul>` : '';
  }

  const USE_TAG = 'nói-viết';
  /** Nhãn "cần dùng khi Nói/Viết": mở thẻ gõ từ sớm, không đợi tầng chọn câu. */
  function useTagBlock(item) {
    if (TA.vocab.isMistake(item)) return '';
    const on = (item.tags || []).includes(USE_TAG);
    const noVi = item.meaningLang === 'en' || !String(item.meaning || '').trim();
    return html`<div class="word-detail__use">
      <button type="button" class="btn btn--sm" data-use-tag aria-pressed="${on}">${TA.icon(on ? 'check' : 'flag')}Tôi cần dùng từ này khi Nói/Viết</button>
      <p class="xs muted">${noVi ? 'Cần ghi nghĩa tiếng Việt vào ô Nghĩa thì thẻ gõ từ mới mở.' : 'Bật thì sau khi bạn nhớ được từ, Nhịp sẽ hỏi gõ lại từ này sớm hơn (cần nghĩa tiếng Việt).'}</p>
    </div>`;
  }

  /** Khối chi tiết của một từ đã có: phát âm, khả năng nhớ, lịch ôn, thẻ thêm, họ từ, từ điển, ảnh (thêm, đổi, bỏ), ghi công. */
  function wordDetail(state, item, today = U.todayISO()) {
    const V = TA.views;
    const kind = TA.srs.extraKind(state);
    const emoji = TA.vocab.emojiOf(item);
    const rec = Object.keys(TA.vocab.audioOf(item));
    const credits = [item.audioCredit && `Âm thanh: ${item.audioCredit}`, item.imageCredit && `Ảnh: ${item.imageCredit}`].filter(Boolean);
    const recall = V.recallText(state, item, 'main', today);
    return html`<section class="word-detail" data-speak-scope tabindex="-1" data-autofocus aria-label="Chi tiết ôn tập của “${item.word}”">
      <div class="word-detail__head">
        ${emoji ? html`<span class="word-detail__emoji" aria-hidden="true">${emoji}</span>` : ''}
        <span class="word-detail__term" lang="en">${item.word}</span>
        ${V.speakButtons(item)}
        <span class="speak-note" data-speak-note hidden></span>
      </div>
      <ul class="word-detail__stats">
        <li>${recall || html`<span class="recall">Chưa ôn lần nào</span>`}</li>
        <li>${V.nextReviewText(item, today)}</li>
      </ul>
      ${item.suspended ? html`<button type="button" class="btn btn--sm" data-resume-card title="Đưa thẻ trở lại lượt ôn, giữ nguyên lịch">${TA.icon('repeat')}Ôn lại</button>` : ''}
      ${splitBlock(item)}
      ${useTagBlock(item)}
      <details class="word-detail__more"><summary>Ảnh, họ từ, từ điển, thẻ thêm</summary>
        ${kind ? html`<p class="small muted">Thẻ thêm (${TA.srs.EXTRA_LABELS[kind]}): ${extraStatus(state, item, kind, today)}</p>` : ''}
        ${rec.length ? html`<p class="xs muted">Bản ghi giọng người thật: giọng ${rec.map((a) => TA.speech.NAME[a]).join(', ')}.</p>` : ''}
        ${V.familyTable(item)}
        ${TA.dictView.block(item)}
        <div class="word-detail__image">
          ${V.cardImage(item)}
          <label class="dropzone dropzone--sm" data-image-drop>
            ${TA.icon('image')}
            <span><b>${item.imageFile ? 'Đổi ảnh' : 'Thêm ảnh'}</b>: bấm để chọn<span class="kb-only">, kéo thả hoặc dán (<kbd>Ctrl V</kbd>)</span></span>
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-image-input>
          </label>
          ${item.imageFile ? html`<button type="button" class="btn btn--ghost btn--sm" data-image-remove>${TA.icon('trash')}Bỏ ảnh của bạn</button>` : ''}
          <p class="xs muted">Ảnh chỉ hiện ở mặt sau thẻ, sau khi bạn đã tự nhớ. Ảnh được thu nhỏ còn khoảng 320 px và chỉ lưu trong trình duyệt này.</p>
        </div>
        ${credits.length ? html`<p class="xs muted">${credits.join(' · ')} · <a href="#/nguon" data-go-credits>Nguồn và giấy phép</a></p>` : ''}
      </details>
    </section>`;
  }

  /** Bản nháp của hộp Thêm/Sửa: chữ máy vừa điền, nguồn, kết quả tra, câu dán chờ lưu. */
  function newDraft(card) {
    const auto = card && ['wiktionary', 'cmudict', 'britfone'].includes(card.ipaSource) ? card.ipa : '';
    return {
      auto: auto ? { ipa: auto } : {}, ipaSource: auto ? card.ipaSource : '', ipa2: null, meaningLang: '',
      looked: null, sense: null, other: null, serverCheck: null, contexts: [],
    };
  }
  const FILL_NAMES = { meaning: 'nghĩa', pos: 'từ loại', example: 'câu ví dụ', ipa: 'phiên âm' };

  function vocab({ card = null, preset = null, date, sessionId, onSaved } = {}) {
    const state = TA.store.get();
    const isEdit = !!card;
    const p = !card && preset ? preset : {};
    const c = card || { word: p.word || '', meaning: p.meaning || '', ipa: p.ipa || '', pos: p.pos || '', example: p.example || '', collocations: p.collocations || '', note: p.note || '', date: p.date || date || U.todayISO(), sessionId: p.sessionId ?? (sessionId || null) };
    const showMore = !!p.exampleNote && !!c.ipa;

    const body = html`${isEdit ? html`<div data-detail-box>${wordDetail(state, card)}</div>` : ''}<form class="stack vf" id="vocab-form" novalidate>
      ${isEdit ? html`<h3 class="section-title">Sửa từ</h3>` : ''}
      <div class="vf__word stack">
        ${field('Từ / cụm từ', html`<div class="input-row input-row--tools"><input class="input" name="word" value="${c.word}" required autocomplete="off" lang="en"${isEdit ? '' : raw(' data-autofocus')} placeholder="vd. reimburse"><span class="input-row__btns"><button type="button" class="btn btn--sm" data-dict-lookup title="Tra từ điển trên máy: nghĩa theo từ loại, dạng từ, họ từ, mức độ (không cần mạng)">Tra từ điển</button>${TA.wordTools.available() ? html`<button type="button" class="btn btn--sm" data-find-image title="Tìm ảnh minh hoạ khớp cả từ tiếng Anh và nghĩa tiếng Việt (Wikidata / Commons / Openverse, gửi từ ra mạng; tự bỏ qua từ trừu tượng). Ảnh chỉ hiện ở mặt sau thẻ.">${TA.icon('image', { size: 15 })}Tìm ảnh</button>` : ''}<button type="button" class="btn btn--sm" data-dict-paste-clip title="Dán đoạn chữ vừa chép từ Cambridge / Oxford / MW để tự điền loại từ, IPA, nghĩa, ví dụ (nguồn: người học)">${TA.icon('clipboard', { size: 15 })}Dán nhanh</button></span></div>`, { required: true })}
        <p class="field__hint" data-dup hidden></p>
        <p class="field__hint spell-line" data-spell hidden aria-live="polite"></p>
        <p class="field__hint" data-mw-note hidden>Đang xem Merriam-Webster: chỉ hiện ô Từ và Từ loại. Chữ bạn đã gõ ở ô khác vẫn giữ nguyên.</p>
      </div>
      <div data-dict-box tabindex="-1" hidden></div>
      <div class="vf__rest stack">
        <div class="vf__sense">
          ${field('Từ loại', html`<select class="input" name="pos"><option value="">—</option>${T.POS.map((x) => html`<option value="${x.id}"${attr('selected', c.pos === x.id)}>${x.label} ${x.full}</option>`)}</select>`)}
          <div data-vf-open>${field('Nghĩa', html`<input class="input" name="meaning" value="${c.meaning}" required autocomplete="off" placeholder="vd. hoàn trả chi phí">`, { required: true })}</div>
        </div>
        <div class="stack" data-vf-open>
          <p class="field__hint" data-meaning-note hidden aria-live="polite"></p>
          ${field('Câu ví dụ', html`<textarea class="input" name="example" rows="2" lang="en" placeholder="Tự đặt một câu có dùng từ này">${c.example}</textarea>${p.exampleNote ? html`<span class="field__hint" data-example-note>${p.exampleNote}</span>` : ''}<span class="field__hint" data-example-source hidden></span>`, { full: true, hint: 'Tự viết câu giúp nhớ lâu hơn chép lại.' })}
          <div class="form-grid">
            ${field('Cụm từ đi kèm', html`<input class="input" name="collocations" value="${c.collocations}" placeholder="vd. reimburse sb for sth" lang="en">`)}
            ${field('Ghi chú', html`<input class="input" name="note" value="${c.note}" placeholder="vd. mẹo nhớ, bẫy">`)}
          </div>
          ${TA.wordTools.available() ? html`<p class="xs muted word-img-status" data-img-status aria-live="polite"></p>
          <div class="word-img-picker" data-img-picker hidden></div>` : ''}
          ${!isEdit ? html`<div class="vocab-quick-img__preview" data-new-image-preview hidden></div>` : ''}
          <details data-more${attr('open', showMore)}>
            <summary class="link-btn" style="cursor:pointer">Tuỳ chọn khác: phiên âm, ngày học, buổi học${isEdit ? '' : ', ảnh'}</summary>
            <div class="form-grid" style="margin-top:14px">
              ${field('Phiên âm', html`<div class="input-row"><input class="input" name="ipa" value="${c.ipa}" placeholder="/ˌriːɪmˈbɜːrs/" lang="en">${TA.wordTools.available() ? html`<button type="button" class="btn btn--sm" data-find-ipa title="Tìm trên Wiktionary (gửi từ tiếng Anh ra mạng)">Tìm phiên âm</button>` : ''}</div><div data-ipa-check hidden aria-live="polite"></div><span class="field__hint" data-ipa-note hidden aria-live="polite"></span>`, { full: true, hint: TA.wordTools.available() ? 'Phiên âm tự tìm lấy từ Wiktionary, theo từ loại và giọng trong Cài đặt → Phát âm; huy hiệu cho biết đã đối chiếu với CMUdict (giọng Mỹ), Britfone (giọng Anh) chưa.' : 'Huy hiệu cho biết phiên âm đã đối chiếu với CMUdict (giọng Mỹ), Britfone (giọng Anh) chưa.' })}
              ${field('Ngày học', html`<input class="input" type="date" name="date" value="${c.date}" required>`)}
              ${field('Buổi học', html`<select class="input" name="sessionId">${sessionOptions(state, c.sessionId)}</select>`)}
              ${!isEdit ? html`<div class="vocab-quick-img full" data-new-image-wrap>
                <label class="dropzone dropzone--sm" data-new-image-drop>
                  ${TA.icon('image')}
                  <span><b>Ảnh nhanh (tuỳ chọn)</b>: bấm chọn<span class="kb-only">, kéo thả hoặc dán ảnh (<kbd>Ctrl V</kbd>)</span></span>
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only" data-new-image-input>
                </label>
              </div>` : ''}
            </div>
          </details>
        </div>
      </div>
    </form>`;

    const foot = html`
      ${isEdit ? html`<button type="button" class="btn btn--danger" data-delete>${TA.icon('trash')}Xoá</button>` : ''}
      <span class="spacer"></span>
      ${!isEdit ? html`<button type="button" class="btn" data-save-next>Lưu & thêm từ khác</button>` : ''}
      <button type="button" class="btn btn--primary" data-save>${isEdit ? 'Lưu thay đổi' : 'Thêm từ'}</button>`;

    let offClose = null;   // gỡ trình nghe chặn đóng khi form còn chữ (đặt trong onMount)
    let offSpell = null;
    TA.ui.panel({
      title: isEdit ? 'Chi tiết từ vựng' : 'Thêm từ vựng',
      body, foot, width: 920,
      onClose() { if (offClose) offClose(); },
      onMount(el, api) {
        const form = el.querySelector('form');
        const dupHint = el.querySelector('[data-dup]');
        // Khối chi tiết: nghe, ảnh riêng (IndexedDB); vẽ lại tại chỗ sau khi thêm hoặc bỏ ảnh
        const box = el.querySelector('[data-detail-box]');
        let onDetailFile = null;
        if (box) {
          let busy = false;
          const onFile = async (file) => {
            if (busy) return;
            busy = true;
            box.querySelector('[data-image-drop]')?.classList.add('is-busy');
            try {
              await TA.media.setImage(card.id, file);
              TA.ui.toast('Đã thêm ảnh. Ảnh hiện ở mặt sau thẻ.');
            } catch (err) {
              TA.ui.toast(err.message || 'Không thêm được ảnh', { type: 'error' });
            }
            busy = false;
            draw();
          };
          onDetailFile = onFile;
          const draw = () => {
            const it = TA.store.get().vocab.find((v) => v.id === card.id);
            if (!it || !box.isConnected) return;
            const key = TA.router.focusKey(document.activeElement, box);
            box.innerHTML = String(wordDetail(TA.store.get(), it));
            TA.media.bindPicker({ zone: box.querySelector('[data-image-drop]'), input: box.querySelector('[data-image-input]'), onFile });
            TA.media.hydrate(box);
            const back = TA.router.findByKey(key, box);
            if (back) back.focus({ preventScroll: true });
          };
          TA.media.bindPicker({ scope: el, zone: box.querySelector('[data-image-drop]'), input: box.querySelector('[data-image-input]'), onFile });
          TA.media.hydrate(box);
          // Ô Nghĩa và mốc so sánh đi theo thẻ, không mất phần người học đang gõ dở
          const syncMeaning = (before) => {
            const live = TA.store.get().vocab.find((v) => v.id === card.id);
            if (!live) return;
            const clean = !dirty();
            if (form.meaning.value.trim() === before) form.meaning.value = live.meaning;
            initVals.meaning = live.meaning;
            card0.meaning = live.meaning;
            if (clean) resetDirty();
            draw();
          };
          const splitSense = (i) => {
            const it = TA.store.get().vocab.find((v) => v.id === card.id);
            const meaning = it && senseParts(it)[i];
            if (!meaning) return;
            const before = { meaning: it.meaning, meaningLang: it.meaningLang || '' };
            let fresh = null;
            TA.store.update((s) => { fresh = TA.vocab.splitSense(s, card.id, { meaning }); });
            if (!fresh) return;
            syncMeaning(before.meaning);
            form.word.focus();
            TA.ui.toast(`Đã tách “${meaning}” thành thẻ riêng`, { timeout: 8000, action: { label: 'Hoàn tác', run: () => {
              const now = TA.store.get().vocab.find((v) => v.id === card.id);
              const was = now ? now.meaning : '';
              TA.store.update((s) => { TA.vocab.remove(s, fresh.id); TA.vocab.update(s, card.id, before); });
              if (box.isConnected) syncMeaning(was);
            } } });
          };
          box.addEventListener('click', async (e) => {
            const sp = e.target.closest('[data-action="speak"]');
            if (sp) { TA.ui.speakFrom(sp); return; }
            const tg = e.target.closest('[data-dict-toggle-ex]');
            if (tg) {
              const wrap = tg.closest('[data-dict-learner-box]');
              if (wrap) {
                const hide = !wrap.classList.toggle('is-ex-hidden') ? false : true;
                tg.setAttribute('aria-pressed', String(hide));
                tg.textContent = hide ? 'Hiện ví dụ' : 'Ẩn ví dụ';
              }
              return;
            }
            if (e.target.closest('[data-go-credits]')) { api.close(); return; }
            if (e.target.closest('[data-use-tag]')) {
              TA.store.update((s) => {
                const it = s.vocab.find((v) => v.id === card.id);
                if (!it) return;
                const tags = it.tags || [];
                TA.vocab.update(s, card.id, { tags: tags.includes(USE_TAG) ? tags.filter((t) => t !== USE_TAG) : [...tags, USE_TAG] });
              });
              draw();
              return;
            }
            if (e.target.closest('[data-resume-card]')) {
              let back = null;
              TA.store.update((s) => { back = TA.vocab.update(s, card.id, { suspended: false }); });
              if (!back) return;
              draw();
              box.querySelector('.word-detail')?.focus({ preventScroll: true }); // nút vừa bấm không còn
              TA.ui.toast(back.leech && back.leech.paused ? `Đã bật lại “${back.word}”. Từ này còn chờ khám mới vào lượt ôn.` : `Đã bật lại “${back.word}”`);
              return;
            }
            const split = e.target.closest('[data-split-sense]');
            if (split) { splitSense(Number(split.dataset.splitSense)); return; }
            if (e.target.closest('[data-image-remove]')) {
              const ok = await TA.ui.confirm({ title: 'Bỏ ảnh của bạn?', message: 'Ảnh bạn đã thêm cho từ này bị xoá khỏi Nhịp. Tệp ảnh gốc của bạn không bị đụng tới.', confirmLabel: 'Bỏ ảnh', danger: true });
              if (!ok) return;
              await TA.media.clearImage(card.id);
              TA.ui.toast('Đã bỏ ảnh của bạn');
              draw();
              box.querySelector('[data-image-input]')?.focus();
            }
          });
        }
        // Chính tả (Windows, offline) và phiên âm (Wiktionary) khi mở bằng Nhip.cmd
        const W = TA.wordTools;
        const ipaNote = el.querySelector('[data-ipa-note]');
        const ipaCheck = el.querySelector('[data-ipa-check]');
        let draft = newDraft(isEdit ? c : null);
        /** Xoá bản nháp khi lưu rồi thêm từ khác. */
        const resetDraft = () => { draft = newDraft(null); };
        offSpell = W.bindSpell(form.word, el.querySelector('[data-spell]'));
        // Huy hiệu cạnh ô "Phiên âm": kiểm chéo của máy chủ (phiên âm vừa tìm), không thì đối chiếu với lõi từ điển trên máy
        const showIpaCheck = () => {
          if (!form.isConnected) return; // panel đã đóng
          const ipa = form.ipa.value.trim(), word = form.word.value.trim();
          const sc = draft.serverCheck;
          const check = sc && sc.ipa === ipa && sc.word === word ? sc.check
            : TA.dict.checkIpa(ipa, { word, pos: form.pos.value, accent: W.accent() });
          ipaCheck.innerHTML = String(TA.dictView.ipaBadge(check));
          ipaCheck.hidden = !check;
        };
        const findIpa = async ({ quiet = false } = {}) => {
          const word = form.word.value.trim();
          if (!word) { if (!quiet) { TA.ui.toast('Gõ từ trước đã', { type: 'error' }); form.word.focus(); } return; }
          const btn = el.querySelector('[data-find-ipa]');
          if (btn) { btn.disabled = true; btn.textContent = 'Đang tìm…'; }
          try {
            const r = await W.ipa(word, form.pos.value);
            if (form.word.value.trim() !== word) return;
            // Từ đọc khác hẳn giữa hai giọng mà Wiktionary thiếu giọng cần: máy chủ không mượn giọng kia, báo lý do
            if (!r.ipa) { if (!quiet) TA.ui.toast((r.check && r.check.notes && r.check.notes[0]) || `Wiktionary chưa có phiên âm cho “${word}”`, { type: 'info' }); return; }
            if (form.ipa.value.trim() && form.ipa.value.trim() !== draft.auto.ipa && quiet) return; // không đè phiên âm người học tự gõ
            form.ipa.value = r.ipa;
            draft.auto.ipa = r.ipa;
            draft.ipaSource = 'wiktionary';
            draft.other = r.ipa2 ? { word, ipa2: r.ipa2 } : null;
            draft.serverCheck = r.check ? { word, ipa: r.ipa, check: r.check } : null;
            // Mỹ trước, Anh sau (mỗi giọng một trường: ipa theo Cài đặt → Phát âm, ipa2 giọng còn lại)
            const both = [[r.accent, r.ipa], [r.accent2, r.ipa2]].filter(([, x]) => x).sort((a, b) => (a[0] === 'uk') - (b[0] === 'uk'));
            const shown = both.length > 1 ? both.map(([a, x]) => `${a === 'uk' ? 'Anh' : 'Mỹ'} ${x}`).join(' · ') : r.ipa;
            ipaNote.hidden = false;
            ipaNote.textContent = `Phiên âm: ${shown} · Wiktionary${r.fallbackAccent ? (r.accent === 'uk' ? ' (giọng Anh, chưa có giọng Mỹ)' : ' (giọng Mỹ, chưa có giọng Anh)') : ''}${r.exact ? '' : ' · từ này có nhiều cách đọc, kiểm tra lại theo nghĩa'}`;
            showIpaCheck();
          } catch (err) {
            if (!quiet) TA.ui.toast(`Không tìm được phiên âm: ${err.message}`, { type: 'error' });
          } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Tìm phiên âm'; }
          }
        };
        el.querySelector('[data-find-ipa]')?.addEventListener('click', () => findIpa());
        const recheck = U.debounce(showIpaCheck, 350);
        form.ipa.addEventListener('input', () => { if (form.ipa.value.trim() !== draft.auto.ipa) ipaNote.hidden = true; recheck(); });
        const checkDup = () => {
          const d = TA.vocab.findDuplicate(TA.store.get(), form.word.value, card?.id, form.pos && form.pos.value);
          dupHint.hidden = !d;
          if (d) dupHint.textContent = `“${d.word}” đã có trong sổ (thêm ngày ${U.fmtDate(d.date, 'numeric')}).`;
        };
        form.pos.addEventListener('change', () => { checkDup(); showIpaCheck(); });

        // Từ điển: lõi trên máy (nạp lười khi mở panel lần đầu, chạy cả khi mở bằng index.html); tra trực tuyến qua máy chủ khi
        // người học bấm "Tra trực tuyến" hoặc bật trong Cài đặt → Từ điển. Chỉ điền ô khi người học chọn; ô đã có chữ thì hỏi.
        const dictBox = el.querySelector('[data-dict-box]');
        const E = TA.dictEngine;
        let net = null;                       // lượt tra trực tuyến: { word, ctl } đang chờ (có nút Huỷ) hoặc { word, error } (có nút Thử lại)
        const same = (a, b) => !!a && !!b && U.fold(a) === U.fold(b);
        const panel = E.panel({ mode: 'dialog', redraw: () => drawDict() });
        const openParts = () => (el.querySelectorAll ? el.querySelectorAll('[data-vf-open]') : []);
        /** Thẻ MW đang mở thì cất mọi ô nghĩa, ví dụ, ghi chú (chỉ ẩn, không xoá). */
        const applyMwMode = () => {
          const on = panel.ui.source === 'mw' && !dictBox.hidden;
          openParts().forEach((x) => { x.hidden = on; });
          if (box) box.hidden = on; // hộp Sửa: cả nghĩa trong sổ và khối từ điển ở chi tiết
          const note = el.querySelector('[data-mw-note]');
          if (note) note.hidden = !on;
        };
        const closeDict = () => { dictBox.hidden = true; if (panel.ui.source === 'mw') panel.ui.source = 'open'; applyMwMode(); };
        // Gợi ý dưới ô Nghĩa khi trong ô là nghĩa tiếng Anh vừa điền từ từ điển; người học sửa ô thì gợi ý biến mất
        const meaningNote = el.querySelector('[data-meaning-note]');
        const showMeaningNote = () => {
          const on = draft.meaningLang === 'en' && !!draft.auto.meaning && form.meaning.value.trim() === draft.auto.meaning;
          meaningNote.hidden = !on;
          meaningNote.textContent = on ? 'Đây là nghĩa tiếng Anh. Bạn có thể ghi thêm nghĩa tiếng Việt vào ô Nghĩa.' : '';
        };
        // Mang từ ô tra sang ("Sửa chi tiết"): câu chờ lưu của đúng từ đó, nghĩa tiếng Anh vẫn là chữ máy điền
        if (p.contexts) draft.contexts.push(...p.contexts.map((x) => ({ ...x, word: p.word })));
        if (p.meaningLang === 'en' && p.meaning) {
          draft.meaningLang = 'en';
          draft.auto.meaning = p.meaning;
          showMeaningNote();
        }
        form.meaning.addEventListener('input', () => { if (form.meaning.value.trim() !== draft.auto.meaning) draft.meaningLang = ''; showMeaningNote(); });
        const drawDict = () => {
          const looked = draft.looked;
          if (!looked) return;
          // Từ chưa có trong từ điển học tập (nghĩa Việt + ví dụ chuẩn): nói rõ phạm vi, để không tưởng từ điển hỏng
          const scope = !looked.learner && panel.ui.source === 'open' ? html`<p class="small muted dict-scope" data-dict-scope>${TA.icon('info', { size: 15 })} ${learnerScopeText()}</p>` : '';
          const status = !net ? '' : html`<p class="small dict-net${net.error ? ' is-error' : ''}" data-dict-net="${net.error ? 'error' : 'wait'}" role="status">
              ${TA.icon(net.error ? 'alert' : 'search', { size: 15 })}<span>${net.error ? `${net.error} Bên dưới là phần tra trên máy.` : html`Đang tra trực tuyến “<span lang="en">${net.word}</span>”… Bạn vẫn chọn được phần tra trên máy bên dưới, hoặc tự gõ nghĩa.`}</span>
              ${net.error ? html`<button type="button" class="btn btn--sm" data-dict-net-retry>Thử lại</button>` : html`<button type="button" class="btn btn--sm" data-dict-net-cancel>Huỷ</button>`}</p>`;
          const active = typeof document !== 'undefined' ? document.activeElement : null;
          const mark = active && dictBox.contains && dictBox.contains(active) && TA.router && TA.router.focusKey ? TA.router.focusKey(active, dictBox) : null;
          dictBox.innerHTML = String(status) + String(scope) + String(E.entry(panel, { canOnline: W.available() && !net, onlineDone: !!looked.online }));
          dictBox.hidden = false;
          const back = mark ? TA.router.findByKey(mark, dictBox) : null;
          if (back) back.focus({ preventScroll: true });
          else if (mark) dictBox.focus({ preventScroll: true });
          applyMwMode();
        };
        const lookup = async ({ online = false, quiet = false, offlineOnly = false } = {}) => {
          const word = form.word.value.trim();
          if (!word) { if (!quiet) { TA.ui.toast('Gõ từ trước đã', { type: 'error' }); form.word.focus(); } return; }
          const wantOnline = !offlineOnly && (online || W.onlineAllowed()) && W.available();
          const btn = el.querySelector('[data-dict-lookup]');
          if (btn) { btn.disabled = true; btn.textContent = 'Đang tra…'; }
          if (net && net.ctl) net.ctl.abort();   // lượt trước còn chờ mạng: thôi chờ
          net = null;
          const modelFor = (r) => E.build(isEdit ? null : TA.store.get(), word, {
            pos: form.pos.value, core: r.core || (TA.dict.lookupCore ? TA.dict.lookupCore(word, form.pos.value) : null), view: r.view || null,
            learner: r.learner, sessionEx: r.sessionEx || [], sessionId: form.sessionId ? form.sessionId.value || null : null,
            vd: TA.visualDict && TA.visualDict.isLoaded() ? TA.visualDict.findWord(word) : null, content: typeof window !== 'undefined' ? window.TA_CONTENT : null,
          });
          const show = (r) => {
            if (form.word.value.trim() !== word) return false; // đã gõ từ khác
            const model = modelFor(r);
            const found = model.senses.length || model.rest.length || model.loose.length || model.examples.length;
            if (quiet && !found && !net) return false;         // tự tra mà từ điển không có: không hiện thẻ trống
            draft.looked = r;
            if (!draft.looked.word) draft.looked.word = word;
            panel.set(model);
            drawDict();
            showIpaCheck();
            panel.loadKeys();
            if (online || W.onlineAllowed()) panel.loadPress();
            return true;
          };
          try {
            if (!wantOnline) { show(await W.dict(word, form.pos.value)); return; }
            // Hiện ngay phần tra trên máy, phần trên mạng về sau thì thay
            const mine = { word, ctl: typeof AbortController === 'function' ? new AbortController() : null };
            net = mine;
            let here = null;
            const local = W.dict(word, form.pos.value).then((r) => { here = r; if (net === mine && !mine.error) show(r); }, () => {});
            try {
              const r = await W.dict(word, form.pos.value, { online: true, signal: mine.ctl ? mine.ctl.signal : undefined });
              if (net !== mine) return;
              net = null;
              show(r);
            } catch (err) {
              await local;
              if (net !== mine) return;                        // người học bấm Huỷ, hoặc đã tra từ khác
              if (quiet) { net = null; if (here) show(here); return; }
              delete mine.ctl;
              mine.error = netErrorText('Không tra trực tuyến được', err);
              show(here || { word, core: null, view: null, online: false });
            }
          } catch (err) {
            if (!quiet) TA.ui.toast(`Không tra được từ điển: ${err.message}`, { type: 'error' });
          } finally {
            if (btn) { btn.disabled = false; btn.textContent = 'Tra từ điển'; }
          }
        };
        /** Thêm vào cuối ô cụm từ; đã có thì thôi. */
        const appendColloc = (value) => {
          const cur = form.collocations.value.trim();
          if (U.fold(cur).includes(U.fold(value))) { TA.ui.toast(`Ô Cụm từ đi kèm đã có “${value}”`, { type: 'info' }); return; }
          form.collocations.value = cur ? `${cur.replace(/[\s.;,]+$/, '')}; ${value}` : value;
          TA.ui.toast('Đã thêm vào ô Cụm từ đi kèm');
        };
        let sourced = null; // { sentence, text }: dòng nguồn chỉ đi với đúng câu đó
        const showExampleSource = () => {
          const x = el.querySelector('[data-example-source]');
          if (!x) return;
          const on = !!sourced && form.example.value.trim() === sourced.sentence;
          x.hidden = !on;
          x.textContent = on ? sourced.text : '';
        };
        const exampleSource = (text) => {
          sourced = text ? { sentence: form.example.value.trim(), text } : null;
          showExampleSource();
        };
        form.example.addEventListener('input', showExampleSource);
        // Điền theo đặc tả mục 2.2: ô trống hay chữ máy vừa điền thì điền, ô người học gõ thì hỏi một lần; Hoàn tác 8 giây
        const useSense = async (s) => {
          if (!s) return;
          const read = () => Object.fromEntries(['meaning', 'pos', 'example', 'ipa'].map((k) => [k, form[k].value]));
          const plan = E.planFill(s, read(), draft.auto, panel.fillMode());
          if (!plan.fill.length && !plan.ask.length) { TA.ui.toast('Các ô đã đúng nghĩa này rồi', { type: 'info' }); return; }
          let choice = 'all';
          if (plan.ask.length) {
            const lines = plan.ask.map((k) => `${FILL_NAMES[k]} “${read()[k].trim()}” bằng “${plan.values[k]}”`);
            const ok = await TA.ui.confirm({ title: 'Dùng nghĩa này?', message: `Ô bạn đã gõ sẽ đổi: ${lines.join('; ')}.`, confirmLabel: 'Thay hết', altLabel: 'Chỉ điền ô trống', cancelLabel: 'Huỷ' });
            choice = ok === 'alt' ? 'empty' : ok ? 'all' : false;
          }
          const { values, meaningLang } = E.applyFill(plan, choice);
          const keys = Object.keys(values);
          if (!keys.length) return;
          const before = { values: read(), auto: { ...draft.auto }, meaningLang: draft.meaningLang, sense: draft.sense, ipaSource: draft.ipaSource, ipa2: draft.ipa2 };
          for (const k of keys) { form[k].value = values[k]; draft.auto[k] = values[k]; }
          if (values.meaning) draft.meaningLang = meaningLang;
          if (values.meaning || values.example) draft.sense = s.enSource || s.viSource ? s : draft.sense;
          if (values.ipa) {
            const both = draft.looked ? E.ipaFor(panel.model(), s.pos) : {};
            draft.ipaSource = s.ipaSource || '';
            draft.ipa2 = both.ipa === values.ipa && both.ipa2 ? { word: form.word.value.trim(), ipa2: both.ipa2, source: both.ipa2Source } : null;
          }
          showMeaningNote();
          showExampleSource();
          showIpaCheck();
          checkDup();
          const done = keys.map((k) => (k === 'meaning' && meaningLang ? 'nghĩa tiếng Anh' : FILL_NAMES[k]));
          TA.ui.toast(`Đã điền ${done.join(', ')}`, { timeout: 8000, action: { label: 'Hoàn tác', run: () => {
            const back = E.undoFill(before.values, values, read());
            for (const [k, value] of Object.entries(back)) {
              form[k].value = value;
              if (before.auto[k]) draft.auto[k] = before.auto[k]; else delete draft.auto[k];
            }
            if ('meaning' in back) { draft.meaningLang = before.meaningLang; draft.sense = before.sense; }
            if ('ipa' in back) { draft.ipaSource = before.ipaSource; draft.ipa2 = before.ipa2; }
            showMeaningNote();
            showExampleSource();
            showIpaCheck();
          } } });
        };
        const useQuote = async (q) => {
          await useSense({ example: { en: q.sentence } });
          if (form.example.value.trim() !== q.sentence) return;
          if (q.source && !draft.contexts.some((x) => x.sentence === q.sentence)) draft.contexts.push({ sentence: q.sentence, confirmed: true, source: q.source });
          exampleSource(q.kind === 'gov' ? `Nguồn: ${E.GOV_LABEL}. ${E.GOV_CREDIT}` : q.kind === 'lesson' ? `Nguồn: bài học của bạn${q.from ? ` · ${q.from}` : ''}` : q.source.outlet ? `Nguồn: ${q.source.outlet}` : '');
        };
        const act = async (got) => {
          if (got.type === 'choose' || got.type === 'loose') await useSense(got.sense);
          else if (got.type === 'colloc') appendColloc(got.text);
          else if (got.type === 'quote') await useQuote(got.quote);
          else if (got.type === 'paste') {
            draft.contexts.push(got.context);
            await useSense({ example: { en: got.context.sentence } });
            if (form.example.value.trim() === got.context.sentence) exampleSource(got.context.source.outlet ? `Nguồn: ${got.context.source.outlet}` : '');
          } else if (got.type === 'mw-add') {
            if (got.pos) { form.pos.value = got.pos; checkDup(); }
            panel.ui.source = 'open';
            drawDict();
            TA.ui.toast(got.pos ? 'Đã điền từ và từ loại' : 'Đã giữ từ; chọn từ loại nếu cần');
            form.meaning.focus();
          } else if (got.type === 'source') applyMwMode();
        };
        el.querySelector('[data-dict-lookup]').addEventListener('click', () => lookup());
        const pasteBtn = el.querySelector('[data-dict-paste-clip]');
        if (pasteBtn && TA.vocab.parseDictPaste) {
          pasteBtn.addEventListener('click', async () => {
            let txt = '';
            try { if (navigator.clipboard && navigator.clipboard.readText) txt = await navigator.clipboard.readText(); } catch { txt = ''; }
            if (!String(txt || '').trim()) {
              TA.ui.toast('Chưa đọc được bảng nhớ tạm — hãy bấm Ctrl+C từ Cambridge/Oxford/MW rồi thử lại.', { type: 'info' });
              return;
            }
            const parsed = TA.vocab.parseDictPaste(txt, form.word.value);
            if (!parsed.fields.length) {
              TA.ui.toast('Chưa tách được trường nào từ nội dung đã chép.', { type: 'info' });
              return;
            }
            const filled = [];
            if (!form.word.value.trim() && parsed.word) { form.word.value = parsed.word; filled.push('từ'); }
            if (!form.pos.value && parsed.pos) { form.pos.value = parsed.pos; filled.push('từ loại'); }
            if (!form.ipa.value.trim() && parsed.ipa) { form.ipa.value = parsed.ipa; filled.push('IPA'); }
            if (!form.meaning.value.trim() && (parsed.meaning || parsed.enDef)) {
              form.meaning.value = parsed.meaning || parsed.enDef;
              filled.push(parsed.meaning ? 'nghĩa' : 'định nghĩa Anh');
            }
            if (!form.example.value.trim() && parsed.example) { form.example.value = parsed.example; filled.push('ví dụ'); }
            if (filled.length) { checkDup(); TA.ui.toast(`Đã dán (${filled.join(', ')}) — nguồn: người học dán`); }
            else TA.ui.toast('Các ô tương ứng đều đã có chữ (giữ nguyên chữ của bạn).', { type: 'info' });
          });
        }
        dictBox.addEventListener('input', (e) => panel.input(e.target));
        dictBox.addEventListener('toggle', (e) => { if (e.target.classList && e.target.classList.contains('de-more')) panel.toggled(e.target.open); }, true);
        dictBox.addEventListener('keydown', (e) => {
          if (panel.tabKey(e)) { e.preventDefault(); return; }
          if (e.key !== 'Enter' || !e.target.dataset || !e.target.dataset.deField || e.target.tagName !== 'INPUT') return;
          e.preventDefault();
          e.stopPropagation();
          if (!e.isComposing && e.keyCode !== 229 && !e.repeat) dictBox.querySelector('[data-de-paste-save]')?.click();
        });
        dictBox.addEventListener('click', async (e) => {
          const t = e.target;
          if (t.closest('[data-dict-close]')) { closeDict(); form.word.focus(); return; }
          if (t.closest('[data-dict-online]') || t.closest('[data-dict-net-retry]')) { lookup({ online: true }); return; }
          if (t.closest('[data-dict-net-cancel]')) {
            if (net && net.ctl) net.ctl.abort();
            net = null;
            drawDict();
            const again = dictBox.querySelector('[data-dict-online]');
            if (again) again.focus();
            return;
          }
          if (t.closest('[data-go-credits]')) { api.close(); return; }
          const speak = t.closest('[data-action="speak"]');
          if (speak) { e.stopPropagation(); TA.ui.speakFrom(speak); return; }
          const alsoBtn = t.closest('[data-dict-also]');
          if (alsoBtn) {
            form.word.value = alsoBtn.dataset.dictAlso;
            form.word.dispatchEvent(new Event('input', { bubbles: true }));
            form.word.focus();
            lookup();
            return;
          }
          const got = e.detail > 1 ? null : panel.click(t);
          if (got) await act(got);
        });

        // Bộ tìm ảnh khớp nghĩa song ngữ Anh–Việt (Wikidata/Commons qua Nhip.cmd; tự bỏ qua từ trừu tượng)
        let pendingImg = null; // { file, credit } cho từ đang tạo mới
        let pendingUrl = '';
        const newImgDrop = el.querySelector('[data-new-image-drop]');
        const newImgInput = el.querySelector('[data-new-image-input]');
        const newImgPrev = el.querySelector('[data-new-image-preview]');
        const clearNewImg = () => {
          pendingImg = null;
          if (pendingUrl && typeof URL !== 'undefined' && URL.revokeObjectURL) { URL.revokeObjectURL(pendingUrl); pendingUrl = ''; }
          if (newImgPrev) { newImgPrev.innerHTML = ''; newImgPrev.hidden = true; }
        };
        const setNewImg = (file, credit = '') => {
          clearNewImg();
          pendingImg = { file, credit };
          if (newImgPrev && typeof URL !== 'undefined' && URL.createObjectURL) {
            pendingUrl = URL.createObjectURL(file);
            newImgPrev.innerHTML = String(html`
              <div class="row-wrap" style="align-items:center;gap:10px">
                <img src="${pendingUrl}" alt="Ảnh xem trước" style="width:72px;height:54px;object-fit:cover;border-radius:var(--r-sm);border:1px solid var(--line)">
                <span class="xs muted">Đã chọn ảnh nhanh — sẽ lưu cùng từ khi bấm <b>Thêm từ</b>.</span>
                <button type="button" class="btn btn--ghost btn--sm" data-new-image-clear>${TA.icon('trash', { size: 14 })}Bỏ ảnh</button>
              </div>
            `);
            newImgPrev.hidden = false;
          }
        };
        let offNewImg = null;
        if (!isEdit && (newImgDrop || newImgInput) && TA.media && typeof TA.media.bindPicker === 'function') {
          offNewImg = TA.media.bindPicker({ scope: el, zone: newImgDrop, input: newImgInput, onFile: (f) => setNewImg(f) });
          newImgPrev?.addEventListener('click', (ev) => { if (ev.target.closest('[data-new-image-clear]')) clearNewImg(); });
        }
        const imgBtn = el.querySelector('[data-find-image]');
        const imgStatus = el.querySelector('[data-img-status]');
        const imgPicker = el.querySelector('[data-img-picker]');
        const dataUrlToFile = (dataUrl, mime, name) => {
          const b64 = String(dataUrl || '').split(',')[1] || '';
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new File([bytes], name, { type: mime || 'image/jpeg' });
        };
        if (imgBtn && imgPicker) {
          let lastCands = [];
          const runImgSearch = async ({ force = false } = {}) => {
            const w = form.word.value.trim();
            const m = form.meaning.value.trim();
            const posVal = form.pos.value;
            if (!w) { TA.ui.toast('Nhập từ tiếng Anh trước khi tìm ảnh', { type: 'info' }); form.word.focus(); return; }
            if (!force && TA.visualDict && TA.visualDict.isLoaded()) {
              const vd = TA.visualDict.findWord(w);
              if (vd && vd.crop) {
                imgPicker.hidden = false;
                imgPicker.innerHTML = String(html`
                  <div class="small"><b>Đã có tranh minh hoạ sẵn từ 4800 Visual TOEIC</b> (Unit ${vd.unit || '—'} · tự hiện ở mặt sau thẻ ôn, không cần tải ảnh mạng).</div>
                  <div class="row-wrap"><button type="button" class="btn btn--sm" data-img-force>Vẫn tìm thêm ảnh chụp thật</button><button type="button" class="btn btn--ghost btn--sm" data-img-close>Đóng</button></div>
                `);
                return;
              }
            }
            imgBtn.disabled = true;
            if (imgStatus) imgStatus.textContent = 'Đang đối chiếu khái niệm Anh–Việt…';
            try {
              const r = await W.wordImage(w, { meaning: m, pos: posVal, force });
              if (imgStatus) imgStatus.textContent = '';
              imgPicker.hidden = false;
              if (r.skip) {
                imgPicker.innerHTML = String(html`
                  <p class="small">${TA.icon('info', { size: 15 })} ${r.reason || 'Từ này trừu tượng hoặc khó minh hoạ — không cần gắn ảnh.'}</p>
                  <div class="row-wrap"><button type="button" class="btn btn--sm" data-img-force>Vẫn thử tìm ảnh</button><button type="button" class="btn btn--ghost btn--sm" data-img-close>Bỏ qua (Khuyên dùng)</button></div>
                `);
                return;
              }
              lastCands = r.candidates || [];
              if (!lastCands.length) {
                imgPicker.innerHTML = String(html`
                  <p class="small muted">Không tìm được ảnh an toàn, khớp nghĩa cho “<span lang="en">${w}</span>”. Nên học từ này bằng câu ví dụ hoặc dán ảnh riêng (Ctrl V).</p>
                  <button type="button" class="btn btn--ghost btn--sm" data-img-close>Đóng</button>
                `);
                return;
              }
              const headMsg = r.concept
                ? `Khớp khái niệm Wikidata: ${r.concept.vi || r.concept.en}${r.concept.desc ? ` (${r.concept.desc})` : ''}`
                : 'Ảnh tham khảo từ Wikimedia Commons / Openverse — chỉ bấm chọn nếu đúng nghĩa bạn học:';
              imgPicker.innerHTML = String(html`
                <div class="row-wrap" style="justify-content:space-between"><span class="xs muted">${headMsg}</span><button type="button" class="btn btn--ghost btn--sm" data-img-close>Đóng</button></div>
                <div class="word-img-picker__grid">${lastCands.map((it, idx) => html`
                  <button type="button" class="word-img-opt" data-img-choose="${idx}">
                    <img src="${it.thumbUrl}" alt="${it.title}" decoding="async">
                    <span class="word-img-opt__meta">${it.pick === r.autoPick || it.fromP18 ? html`<b style="color:var(--good)">Khớp chính xác</b>` : 'Tham khảo'} · ${it.license || 'CC'}</span>
                  </button>`)}</div>
              `);
            } catch (err) {
              if (imgStatus) imgStatus.textContent = '';
              TA.ui.toast(netErrorText('Không tìm được ảnh', err), { type: 'error', timeout: 8000 });
            } finally {
              imgBtn.disabled = false;
            }
          };
          imgBtn.addEventListener('click', () => runImgSearch());
          imgPicker.addEventListener('click', async (ev) => {
            if (ev.target.closest('[data-img-close]')) { imgPicker.hidden = true; return; }
            if (ev.target.closest('[data-img-force]')) { runImgSearch({ force: true }); return; }
            const btn = ev.target.closest('[data-img-choose]');
            if (!btn) return;
            const cnd = lastCands[Number(btn.dataset.imgChoose)];
            if (!cnd) return;
            btn.disabled = true;
            if (imgStatus) imgStatus.textContent = 'Đang tải & làm sạch ảnh…';
            try {
              const res = await W.pickWordImage({ word: form.word.value.trim(), source: cnd.source, pick: cnd.pick });
              const file = dataUrlToFile(res.dataUrl, res.mime, `${form.word.value.trim().slice(0, 30) || 'word'}.${res.mime === 'image/png' ? 'png' : 'jpg'}`);
              if (isEdit && card) {
                await TA.media.setImage(card.id, file);
                if (res.credit) TA.store.update((s) => TA.vocab.update(s, card.id, { imageCredit: res.credit }), { quiet: true });
                imgPicker.hidden = true;
                if (imgStatus) imgStatus.textContent = 'Đã gắn ảnh (xoá siêu dữ liệu EXIF).';
                TA.ui.toast('Đã gắn ảnh khớp nghĩa cho mặt sau thẻ.');
                box?.querySelector('[data-image-drop]') && (() => {
                  const cur = TA.store.get().vocab.find((x) => x.id === card.id);
                  if (cur) {
                    box.innerHTML = String(wordDetail(TA.store.get(), cur));
                    if (onDetailFile) TA.media.bindPicker({ zone: box.querySelector('[data-image-drop]'), input: box.querySelector('[data-image-input]'), onFile: onDetailFile });
                    TA.media.hydrate(box);
                  }
                })();
              } else {
                pendingImg = { file, credit: res.credit || '' };
                imgPicker.innerHTML = String(html`
                  <div class="row-wrap" style="align-items:center">
                    <img src="${res.dataUrl}" alt="Ảnh đã chọn" style="width:96px;height:72px;object-fit:contain;border-radius:var(--r-sm);background:var(--paper);border:1px solid var(--line)">
                    <div class="stack" style="gap:4px"><span class="small"><b>Đã chọn ảnh</b> (sẽ lưu cùng từ khi bấm Thêm từ)</span><span class="xs muted">${res.credit || ''}</span></div>
                  </div>
                `);
                if (imgStatus) imgStatus.textContent = '';
              }
            } catch (err) {
              btn.disabled = false;
              if (imgStatus) imgStatus.textContent = '';
              TA.ui.toast(netErrorText('Không tải được ảnh này', err), { type: 'error', timeout: 8000 });
            }
          });
        }
        // Mở panel là nạp lõi và kho học tập (một lần, nền); xong thì có huy hiệu phiên âm và từ điển cấu trúc TOEIC
        if (TA.dict.ensureLearner) TA.dict.ensureLearner().catch(() => null);
        TA.dict.ensureCore().then(() => {
          showIpaCheck();
          if (!isEdit && p.word && !form.meaning.value.trim()) lookup({ quiet: true, offlineOnly: true });
        }).catch(() => { /* thiếu tệp lõi: không có huy hiệu */ });

        // Tự tìm (Cài đặt → Phát âm, mặc định tắt) khi rời ô "Từ" mà chưa có phiên âm; tự tra từ điển (Cài đặt → Từ điển)
        form.word.addEventListener('blur', () => {
          if (!isEdit && W.available() && TA.store.get().settings.speech?.autoIpa && !form.ipa.value.trim()) findIpa({ quiet: true });
          const st = TA.store.get().settings.dict || {};
          if (!isEdit && st.autoLookup && form.word.value.trim() && !(draft.looked && same(draft.looked.word, form.word.value.trim()))) lookup({ quiet: true });
        });
        form.word.addEventListener('input', () => {
          checkDup();
          // Kết quả tra của từ khác: ẩn đi (không lưu nhầm sang từ mới)
          if (draft.looked && !same(draft.looked.word, form.word.value.trim())) closeDict();
          recheck();
        });
        // Chỉ ghi các ô đổi so với lúc mở hộp
        const card0 = isEdit ? JSON.parse(JSON.stringify(card)) : null;   // bản ghi lúc mở hộp
        const initVals = openValues(form);
        initVals.date = initVals.date || c.date;
        initVals.sessionId = initVals.sessionId || null;
        let asking = false;   // chặn bấm Lưu hai lần
        const save = async (again) => {
          if (asking) return;
          // Đang xem MW thì các ô bị cất: về Nguồn mở trước để lỗi thiếu nghĩa còn thấy được
          if (panel.ui.source === 'mw') {
            panel.ui.source = 'open';
            drawDict();
            if (!form.meaning.value.trim()) { form.meaning.focus(); return; }
          }
          if (!TA.ui.validate(form)) return;
          const v = TA.ui.formValues(form);
          // Từ đã có trong sổ (không phân biệt hoa thường, dấu): hỏi trước, để Enter không lặng lẽ tạo thẻ trùng có lịch ôn
          // riêng (Nhập nhiều từ thì bỏ qua từ trùng). Vẫn cho thêm: cùng chữ có thể là nghĩa khác (book n. / v.)
          const posChanged = isEdit && ((card.pos || '') !== (v.pos || ''));
          const dup = !isEdit || !same(card.word, v.word) || posChanged
            ? TA.vocab.findDuplicate(TA.store.get(), v.word, card?.id, v.pos)
            : null;
          if (dup) {
            asking = true;
            const ok = await TA.ui.confirm({
              title: `“${dup.word}” đã có trong sổ`,
              message: `Thêm ngày ${U.fmtDate(dup.date, 'numeric')}${dup.meaning ? `, nghĩa “${dup.meaning}”` : ''}. Lưu thêm thì hai thẻ có lịch ôn riêng; muốn bổ sung nghĩa, hãy sửa thẻ đã có.`,
              confirmLabel: isEdit ? 'Vẫn lưu' : 'Vẫn thêm', cancelLabel: 'Quay lại',
            });
            asking = false;
            if (!ok || !form.isConnected) { if (form.isConnected) form.word.focus(); return; }
          }
          // Nguồn phiên âm: chỉ ghi khi ô đúng là bản tự lấy (người học sửa tay thì thành của người học)
          v.ipaSource = draft.auto.ipa && v.ipa.trim() === draft.auto.ipa ? draft.ipaSource || undefined : undefined;
          if (isEdit && !v.ipaSource) delete v.ipaSource;
          // Giọng còn lại và kết quả tra từ điển: chỉ lưu khi đúng là của từ đang lưu (đổi từ sau khi tra thì bỏ)
          const { other, looked } = draft;
          if (other && same(other.word, v.word)) { v.ipa2 = other.ipa2; v.ipa2Source = 'wiktionary'; }
          else if (draft.ipa2 && same(draft.ipa2.word, v.word) && v.ipaSource) { v.ipa2 = draft.ipa2.ipa2; v.ipa2Source = draft.ipa2.source; }
          const sense = draft.sense;
          const dict = looked && same(looked.word, v.word) ? TA.vocab.dictOf({ dict: E.cardDict(panel.model(), sense) }) : null;
          // Sửa mà không chọn nghĩa mới: giữ nguyên khối từ điển đã có trên thẻ
          if (dict && (!isEdit || !card.dict || sense)) v.dict = isEdit ? { ...card.dict, ...dict } : dict;
          const contexts = draft.contexts.filter((x) => same(x.word || (looked ? looked.word : v.word), v.word) && x.sentence);
          v.date = v.date || c.date;
          v.sessionId = v.sessionId || null;
          // Ô Nghĩa vẫn là nghĩa tiếng Anh vừa điền từ từ điển: đánh dấu để thẻ ôn hiện đúng tiếng
          const enMeaning = draft.meaningLang === 'en' && !!draft.auto.meaning && v.meaning === draft.auto.meaning;
          let saved;
          let patch = v;
          const live0 = isEdit ? TA.store.get().vocab.find((x) => x.id === card.id) || null : null;
          if (live0) {
            const r = editPatch(v, initVals, live0, card0);
            patch = r.patch;
            if (r.conflicts.length) {
              asking = true;
              const mine = await askConflicts(r.conflicts, VOCAB_LABELS, live0, v, `“${live0.word}”`);
              asking = false;
              if (!form.isConnected) return;
              for (const k of r.conflicts) if (!mine.includes(k)) delete patch[k];
            }
          }
          if (enMeaning && 'meaning' in patch) patch.meaningLang = 'en';
          TA.store.update((s) => {
            if (isEdit) {
              // ipaSource bỏ đi khi người học sửa phiên âm tay (không còn là bản tự lấy)
              const dropSrc = live0 ? 'ipa' in patch && !v.ipaSource : !v.ipaSource;
              saved = Object.keys(patch).length || !live0 ? TA.vocab.update(s, card.id, patch) : s.vocab.find((x) => x.id === card.id);
              if (saved && dropSrc) delete saved.ipaSource;
            } else saved = TA.vocab.add(s, v);
            if (saved) for (const x of contexts) TA.vocab.addContext(saved, x);
          });
          if (isEdit && !saved) {
            // Từ đã bị xoá ở thẻ hoặc cửa sổ khác trong lúc đang sửa: không báo "Đã lưu"; hỏi có thêm lại thành từ mới không
            asking = true;
            const re = await TA.ui.confirm({
              title: 'Từ này đã bị xoá ở nơi khác',
              message: `“${card.word}” đã bị xoá (ở thẻ hoặc cửa sổ khác) trong lúc bạn đang sửa, nên chưa lưu được. Thêm lại thành từ mới với nội dung đang sửa? Lịch ôn của từ sẽ bắt đầu lại.`,
              confirmLabel: 'Thêm lại', cancelLabel: 'Quay lại',
            });
            asking = false;
            if (!re || !form.isConnected) return;
            TA.store.update((s) => { saved = TA.vocab.add(s, v); });
            TA.ui.toast(`Đã thêm lại “${v.word}”`);
            onSaved && onSaved(saved);
            api.close();
            return;
          }
          if (!isEdit && saved && pendingImg && pendingImg.file) {
            const pImg = pendingImg;
            pendingImg = null;
            TA.media.setImage(saved.id, pImg.file).then(() => {
              if (pImg.credit) TA.store.update((s) => TA.vocab.update(s, saved.id, { imageCredit: pImg.credit }), { quiet: true });
            }).catch(() => { /* giữ nguyên từ đã lưu */ });
          }
          TA.ui.toast(isEdit ? 'Đã lưu từ vựng' : `Đã thêm “${v.word}”`);
          onSaved && onSaved(saved);
          if (again) {
            form.word.value = ''; form.meaning.value = ''; form.example.value = ''; form.ipa.value = ''; form.collocations.value = ''; form.note.value = ''; form.pos.value = '';
            dupHint.hidden = true;
            resetDraft();
            ipaNote.hidden = true;
            exampleSource('');
            pendingImg = null;
            clearNewImg();
            if (imgPicker) imgPicker.hidden = true;
            if (imgStatus) imgStatus.textContent = '';
            showMeaningNote();
            closeDict();
            ipaCheck.hidden = true;
            el.querySelector('[data-spell]').hidden = true;
            resetDirty();
            form.word.focus();
          } else { asking = true; api.close(); }
        };
        el.querySelector('[data-save]').addEventListener('click', () => save(false));
        el.querySelector('[data-save-next]')?.addEventListener('click', () => save(true));
        // Enter lúc đang gõ bộ gõ IME (Telex của Windows, macOS: isComposing, keyCode 229) chỉ chốt chữ, không lưu nghĩa gõ dở
        // Enter: Thêm / Lưu; Ctrl+Enter: lưu rồi thêm từ khác; 1–3 chọn nghĩa, R nghe khi không đứng trong ô nhập
        form.addEventListener('keydown', (e) => {
          if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
          const tag = e.target.tagName;
          if (e.key === 'Enter') {
            if (e.ctrlKey || e.metaKey) { e.preventDefault(); if (!e.repeat) save(!isEdit); return; }
            if (tag === 'INPUT') { e.preventDefault(); if (!e.repeat) save(false); }
            return;
          }
          if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || dictBox.hidden || panel.ui.source === 'mw') return;
          if (/^[1-3]$/.test(e.key)) {
            if (!panel.chooseNth(Number(e.key) - 1)) return;
            e.preventDefault();
            drawDict();
            useSense(panel.sense());
          } else if (e.key === 'r' || e.key === 'R') {
            const b = dictBox.querySelector('[data-action="speak"]');
            if (b) { e.preventDefault(); TA.ui.speakFrom(b); }
          }
        });
        // Esc, bấm nền mờ hoặc nút X khi đã gõ dở: hỏi trước khi bỏ (nút Huỷ vẫn đóng ngay)
        const FIELDS = ['word', 'meaning', 'ipa', 'pos', 'example', 'collocations', 'note', 'date', 'sessionId'];
        const snapshot = () => FIELDS.map((k) => (form[k] && form[k].value) || '').join('\u0001');
        let initial = snapshot();
        let typed = false;   // chỉ sự kiện input của người học (điền tự động bằng mã không bắn input)
        form.addEventListener('input', () => { typed = true; });
        // Cụm hoặc câu dán mang sang từ ô tra chưa nằm ở đâu khác: đóng là mất, nên cũng phải hỏi
        let carried = !!p.collocations || (p.contexts || []).some((x) => x.source?.origin === 'pasted');
        const dirty = () => carried || (typed && snapshot() !== initial);
        offClose = askClose(el, api, { dirty, message: isEdit ? 'Thay đổi chưa được lưu.' : 'Từ này chưa được lưu vào sổ.' });
        const rawOffClose = offClose;
        offClose = () => { rawOffClose(); if (offSpell) offSpell(); if (offNewImg) offNewImg(); clearNewImg(); };
        const resetDirty = () => { carried = false; typed = false; initial = snapshot(); };
        el.querySelector('[data-delete]')?.addEventListener('click', async () => {
          // Nhật ký chỉ giữ các lượt gần đây, số lần gặp ở thẻ mới đủ
          const n = Math.max(TA.store.get().reviewLog.filter((r) => r.c === card.id).length, TA.srs.encounters(card) - 1);
          const ok = await TA.ui.confirm({ title: `Xoá “${card.word}”?`, message: n ? `Tiến độ ôn của từ này (đã ôn ${n} lượt) cũng bị xoá, không lấy lại được.` : 'Từ này chưa ôn lần nào. Xoá rồi thì không lấy lại được.', confirmLabel: 'Xoá từ', danger: true });
          if (!ok) return;
          let removed = null;
          TA.store.update((s) => {
            if (card.contentKey) TA.content.ignore(s, card.contentKey);
            removed = TA.vocab.remove(s, card.id);
          });
          // Ảnh riêng của từ nằm trong IndexedDB: xoá theo, để không nằm lại và không vào bản sao lưu
          if (removed && removed.imageFile) TA.media.removeFile(removed.imageFile);
          api.close();
          TA.ui.toast('Đã xoá từ vựng');
        });
      },
    });
  }

  // ---------- Nhập nhiều từ & CSV / TSV / Anki ----------
  const CSV_COL_LABELS = [
    { id: 'word', label: 'Từ' },
    { id: 'meaning', label: 'Nghĩa' },
    { id: 'ipa', label: 'Phiên âm' },
    { id: 'pos', label: 'Từ loại' },
    { id: 'example', label: 'Ví dụ' },
    { id: 'note', label: 'Ghi chú' },
    { id: 'tags', label: 'Nhãn (tags)' },
    { id: 'ignore', label: 'Bỏ qua' },
  ];

  function bulkVocab({ date, sessionId, tab } = {}) {
    const state = TA.store.get();
    let activeTab = tab === 'csv' ? 'csv' : 'paste';
    let parsed = { delimiter: ',', hasHeader: false, ankiHtml: false, headers: [], rows: [], mapping: [] };
    let mapping = [];

    const body = html`<form class="stack" novalidate>
      <div class="tabs" role="tablist" aria-label="Cách nhập nhiều từ">
        <button type="button" class="tab" role="tab" id="bulk-tab-paste" aria-controls="bulk-panel-paste" aria-selected="${activeTab === 'paste'}" data-bulk-tab="paste">${TA.icon('list')}Dán danh sách</button>
        <button type="button" class="tab" role="tab" id="bulk-tab-csv" aria-controls="bulk-panel-csv" aria-selected="${activeTab === 'csv'}" data-bulk-tab="csv">${TA.icon('file')}CSV / TSV / Anki</button>
      </div>

      <div class="stack" role="tabpanel" id="bulk-panel-paste" aria-labelledby="bulk-tab-paste" data-tab-panel="paste"${activeTab === 'paste' ? '' : raw(' hidden')}>
        ${TA.views.callout(html`Mỗi dòng một từ. Ví dụ: <code>reimburse - hoàn trả chi phí</code>, <code>1. agenda (n) /əˈdʒendə/ : chương trình nghị sự</code>, hoặc dán từ bảng tính (cột cách nhau bằng Tab). Số thứ tự, dấu đầu dòng và dòng bắt đầu bằng # được bỏ qua. Khi dán từ bảng tính: hàng tiêu đề và cột STT được bỏ qua; cột đầu là từ; phiên âm (có hoặc không có /…/) và loại từ (n, noun, danh từ…) được nhận ra tự động; cột tiếng Anh chứa từ là câu ví dụ, cột còn lại là nghĩa.`, { icon: 'info', tone: 'quiet' })}
        ${field('Danh sách từ', html`<textarea class="input" name="bulk" rows="10" lang="en" data-autofocus placeholder="postpone - hoãn lại&#10;mandatory (adj) - bắt buộc&#10;venue /ˈvenjuː/ : địa điểm tổ chức"${activeTab === 'paste' ? raw(' required') : ''}></textarea>`, { required: true })}
        <p class="small muted" data-preview>Chưa có dòng nào.</p>
      </div>

      <div class="stack" role="tabpanel" id="bulk-panel-csv" aria-labelledby="bulk-tab-csv" data-tab-panel="csv"${activeTab === 'csv' ? '' : raw(' hidden')}>
        <label class="dropzone dropzone--sm" data-csv-drop>
          ${TA.icon('upload')}
          <span><b>Chọn tệp .csv, .tsv hoặc .txt (Anki)</b>: bấm để chọn hoặc kéo thả vào đây</span>
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" class="sr-only" data-csv-file>
        </label>
        <p class="xs muted" data-csv-file-name hidden></p>
        ${field('Hoặc dán trực tiếp nội dung CSV / TSV / Anki', html`<textarea class="input" name="csvText" rows="5" lang="en" placeholder="#separator:tab&#10;Front&#9;Back&#9;IPA&#9;POS&#10;reimburse&#9;hoàn trả chi phí&#9;/ˌriːɪmˈbɜːrs/&#9;v"></textarea>`)}
        <div class="row-wrap">
          <label class="check"><input type="checkbox" name="hasHeader" data-csv-header> Dòng đầu là tiêu đề cột</label>
        </div>
        <div class="table-wrap csv-preview" data-csv-preview hidden></div>
        <div class="csv-dups stack-sm">
          <span class="field__label">Khi gặp từ đã có trong sổ</span>
          <label class="check"><input type="radio" name="dupMode" value="skip" checked> Bỏ qua từ đã có (giữ nguyên lịch ôn)</label>
          <label class="check"><input type="radio" name="dupMode" value="fill"> Chỉ bổ sung ô còn trống (giữ nguyên lịch ôn)</label>
        </div>
        <p class="small muted" data-csv-summary>Chưa có dữ liệu bảng.</p>
        <p class="small sw-warn-text" data-csv-warn role="status" hidden>Có dấu ngoặc kép (") mở ra mà không đóng, nên các dòng sau nó bị gộp vào một ô. Sửa dòng đó trong tệp hoặc trong ô bên trên rồi xem lại bảng.</p>
      </div>

      <div class="form-grid">
        ${field('Ngày học', html`<input class="input" type="date" name="date" value="${date || U.todayISO()}">`)}
        ${field('Buổi học', html`<select class="input" name="sessionId">${sessionOptions(state, sessionId)}</select>`)}
      </div>
    </form>`;

    let offClose = null;   // gỡ trình nghe chặn đóng khi còn chữ dán dở (đặt trong onMount)
    TA.ui.panel({
      title: 'Nhập nhiều từ',
      body, width: 720,
      foot: html`<span class="spacer"></span><button type="button" class="btn btn--ghost" data-close>Huỷ</button><button type="button" class="btn btn--primary" data-save>Thêm vào sổ</button>`,
      onClose() { if (offClose) offClose(); },
      onMount(el, api) {
        const form = el.querySelector('form');
        // Esc, bấm nền hoặc nút X khi đã dán danh sách hay nội dung CSV (gõ, dán, chọn tệp): hỏi trước khi bỏ, như panel Thêm từ
        offClose = askClose(el, api, {
          dirty: () => !!(form.bulk.value.trim() || form.csvText.value.trim()),
          message: 'Danh sách từ chưa được thêm vào sổ.',
        });
        const prev = el.querySelector('[data-preview]');
        const pastePanel = el.querySelector('[data-tab-panel="paste"]');
        const csvPanel = el.querySelector('[data-tab-panel="csv"]');
        const csvDrop = el.querySelector('[data-csv-drop]');
        const csvFile = el.querySelector('[data-csv-file]');
        const csvFileName = el.querySelector('[data-csv-file-name]');
        const headerCb = el.querySelector('[data-csv-header]');
        const csvPreview = el.querySelector('[data-csv-preview]');
        const csvSummary = el.querySelector('[data-csv-summary]');
        const csvWarn = el.querySelector('[data-csv-warn]');

        const updatePaste = () => {
          const rows = TA.vocab.parseBulk(form.bulk.value);
          // Một chỉ mục cho cả lô: sổ hàng nghìn từ không phải quét lại cho từng dòng
          const have = TA.vocab.wordIndex(TA.store.get().vocab);
          const dups = rows.filter((r) => have.has(r.word, r.pos)).length;
          const noMeaning = rows.filter((r) => !r.meaning).length;
          prev.textContent = rows.length
            ? `${rows.length} từ${dups ? ` · ${dups} từ đã có (sẽ bỏ qua)` : ''}${noMeaning ? ` · ${noMeaning} từ chưa có nghĩa (chưa vào ôn tập)` : ''}`
            : 'Chưa có dòng nào.';
        };
        form.bulk.addEventListener('input', U.debounce(updatePaste, 150));

        const dupModeOf = () => (form.querySelector('input[name="dupMode"]:checked')?.value === 'fill' ? 'fill' : 'skip');

        const renderCsvPreview = () => {
          const hasHdr = !!headerCb.checked;
          if (!parsed.rows.length) {
            csvPreview.hidden = true;
            csvPreview.innerHTML = '';
            csvSummary.textContent = 'Chưa có dữ liệu bảng.';
            return;
          }
          const colCount = Math.max(mapping.length, ...parsed.rows.map((r) => r.length));
          while (mapping.length < colCount) mapping.push('ignore');
          const sampleRows = hasHdr ? parsed.rows.slice(1, 6) : parsed.rows.slice(0, 5);
          const hdrRow = parsed.rows[0] || [];

          csvPreview.hidden = false;
          csvPreview.innerHTML = String(html`
            <table class="table csv-preview__table">
              <thead>
                <tr>
                  ${Array.from({ length: colCount }, (_, i) => html`
                    <th class="csv-preview__col">
                      <div class="xs muted">${hasHdr && hdrRow[i] ? hdrRow[i] : `Cột ${i + 1}`}</div>
                      <select class="input input--sm csv-preview__select" data-col-map="${i}" aria-label="Ánh xạ cột ${i + 1}">
                        ${CSV_COL_LABELS.map((opt) => html`<option value="${opt.id}"${attr('selected', mapping[i] === opt.id)}>${opt.label}</option>`)}
                      </select>
                    </th>`)}
                </tr>
              </thead>
              <tbody>
                ${sampleRows.length ? sampleRows.map((r) => html`
                  <tr>
                    ${Array.from({ length: colCount }, (_, i) => html`<td>${r[i] || ''}</td>`)}
                  </tr>`) : html`<tr><td colspan="${colCount}" class="small muted">Không có dòng dữ liệu nào sau hàng tiêu đề.</td></tr>`}
              </tbody>
            </table>
          `);

          const mapped = TA.vocab.mapDelimitedRows(parsed.rows, mapping, { skipHeader: hasHdr });
          const have = TA.vocab.wordIndex(TA.store.get().vocab);
          let newCount = 0, dupCount = 0, noMeaning = 0;
          for (const r of mapped) {
            if (!r.meaning) noMeaning += 1;
            if (have.has(r.word, r.pos)) dupCount += 1;
            else newCount += 1;
            have.add(r);   // từ trùng trong cùng lô cũng là trùng
          }
          const delimName = { '\t': 'Tab', ';': 'Chấm phẩy (;)', '|': 'Gạch đứng (|)', ' ': 'Dấu cách' }[parsed.delimiter] || 'Phẩy (,)';
          const modeNote = dupModeOf() === 'fill' ? 'bổ sung ô trống' : 'bỏ qua';
          const totalRows = hasHdr ? Math.max(0, parsed.rows.length - 1) : parsed.rows.length;
          csvWarn.hidden = !parsed.unclosedQuote;
          csvSummary.textContent = mapped.length
            ? `Phân cách: ${delimName}${parsed.ankiHtml ? ' · Đã lọc HTML Anki' : ''} · Xem trước ${sampleRows.length}/${totalRows} dòng · ${mapped.length} từ hợp lệ (${newCount} từ mới${dupCount ? `, ${dupCount} từ trùng: ${modeNote}` : ''})${noMeaning ? ` · ${noMeaning} từ chưa có nghĩa` : ''}.`
            : `Phân cách: ${delimName} · Chưa có cột “Từ” hợp lệ (hãy chọn ánh xạ cột “Từ”).`;
        };

        const reparseCsv = () => {
          parsed = TA.vocab.parseDelimited(form.csvText.value);
          headerCb.checked = parsed.hasHeader;
          mapping = [...parsed.mapping];
          renderCsvPreview();
        };

        form.csvText.addEventListener('input', U.debounce(reparseCsv, 150));
        headerCb.addEventListener('change', renderCsvPreview);
        csvPreview.addEventListener('change', (e) => {
          const sel = e.target.closest('[data-col-map]');
          if (!sel) return;
          mapping[Number(sel.dataset.colMap)] = sel.value;
          renderCsvPreview();
        });
        csvPanel.addEventListener('change', (e) => {
          if (e.target.name === 'dupMode') renderCsvPreview();
        });

        const loadCsvFile = async (file) => {
          if (!file) return;
          try {
            const { text, encoding } = await U.readTextFile(file);
            form.csvText.value = text;
            csvFileName.hidden = false;
            csvFileName.textContent = `Đã đọc tệp: ${file.name} (${U.fmtBytes(file.size)})${encoding === 'windows-1258' ? '. Tệp không phải UTF-8 nên Nhịp đã tự đổi mã chữ: xem lại dấu tiếng Việt ở bảng dưới trước khi thêm. Nếu sai dấu, mở tệp bằng Excel rồi lưu lại kiểu "CSV UTF-8".' : ''}`;
            reparseCsv();
          } catch (err) {
            TA.ui.toast(`Không đọc được tệp: ${err?.message || 'lỗi tệp'}`, { type: 'error' });
          }
        };
        csvFile.addEventListener('change', () => {
          if (csvFile.files && csvFile.files[0]) loadCsvFile(csvFile.files[0]);
        });
        csvDrop.addEventListener('dragover', e => { csvDrop.classList.add('is-over'); e.preventDefault(); });
        csvDrop.addEventListener('dragleave', e => csvDrop.classList.remove('is-over'));
        csvDrop.addEventListener('drop', (e) => {
          e.preventDefault();
          csvDrop.classList.remove('is-over');
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f) loadCsvFile(f);
        });

        const switchTab = (next) => {
          activeTab = next === 'csv' ? 'csv' : 'paste';
          el.querySelectorAll('[data-bulk-tab]').forEach((b) => {
            b.setAttribute('aria-selected', String(b.dataset.bulkTab === activeTab));
          });
          pastePanel.hidden = activeTab !== 'paste';
          csvPanel.hidden = activeTab !== 'csv';
          form.bulk.required = activeTab === 'paste';
          if (activeTab === 'csv') form.querySelector('.field.is-invalid')?.classList.remove('is-invalid');
        };
        el.querySelectorAll('[data-bulk-tab]').forEach((b) => {
          b.addEventListener('click', () => switchTab(b.dataset.bulkTab));
          b.addEventListener('keydown', (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            const other = el.querySelector(`[data-bulk-tab="${b.dataset.bulkTab === 'csv' ? 'paste' : 'csv'}"]`);
            switchTab(other.dataset.bulkTab);
            other.focus();
          });
        });

        el.querySelector('[data-save]').addEventListener('click', () => {
          if (activeTab === 'paste') {
            if (!TA.ui.validate(form)) return;
            const v = TA.ui.formValues(form);
            const rows = TA.vocab.parseBulk(v.bulk);
            let added = 0;
            TA.store.update((s) => {
              const have = TA.vocab.wordIndex(s.vocab);   // từ trong sổ và từ vừa thêm của lô (bỏ trùng trong cùng lô), cùng luật sameWord
              for (const r of rows) {
                if (have.has(r.word, r.pos)) continue;
                have.add(TA.vocab.add(s, { ...r, date: v.date || U.todayISO(), sessionId: v.sessionId || null }));
                added += 1;
              }
            });
            api.close();
            TA.ui.toast(added ? `Đã thêm ${added} từ` : 'Không có từ mới nào được thêm', { type: added ? 'ok' : 'info' });
            return;
          }
          if (!mapping.includes('word')) {
            TA.ui.toast('Hãy chọn ít nhất một cột là “Từ”', { type: 'error' });
            return;
          }
          const mapped = TA.vocab.mapDelimitedRows(parsed.rows, mapping, { skipHeader: !!headerCb.checked });
          if (!mapped.length) {
            TA.ui.toast('Chưa có dòng từ vựng hợp lệ để nhập', { type: 'error' });
            return;
          }
          const d = form.elements.date.value || U.todayISO();
          const sid = form.elements.sessionId.value || null;
          const dupMode = dupModeOf();
          let res = { added: 0, updated: 0, skipped: 0, total: 0 };
          TA.store.update((s) => {
            res = TA.vocab.importRows(s, mapped, { date: d, sessionId: sid, duplicateMode: dupMode });
          });
          api.close();
          const msgParts = [];
          if (res.added) msgParts.push(`thêm ${res.added}`);
          if (res.updated) msgParts.push(`bổ sung ${res.updated}`);
          if (res.skipped) msgParts.push(`bỏ qua ${res.skipped}`);
          TA.ui.toast(
            res.added || res.updated ? `Đã ${msgParts.join(', ')} từ` : 'Không có từ mới hoặc ô trống nào được cập nhật',
            { type: res.added || res.updated ? 'ok' : 'info' },
          );
        });
      },
    });
  }

  // ---------- Bộ từ theo sách của người học (từ TA.visualDict, nếu máy có) ----------
  function vocabPacks({ date, sessionId } = {}) {
    const state = TA.store.get();
    const P = TA.vocabPacks;
    const fmtN = (n) => Number(n).toLocaleString('vi-VN');
    const bookCat = () => (TA.visualDict && TA.visualDict.current ? TA.visualDict.current() : null);
    const bookTotal = () => P.bookList(bookCat()).reduce((n, p) => n + p.count, 0);
    const headingNow = () => {
      const n = bookTotal();
      return `Bộ từ theo sách của bạn${n ? ` · ${fmtN(n)} từ` : ''}`;
    };

    // Một thẻ bộ từ: chip "x/N đã có", Nhập Stage, và Gỡ bộ này khi sổ đang có thẻ do chính bộ này tạo
    const packActions = (st, p, s) => {
      const plan = P.removalPlan(st, p.id);
      const doneAll = s.remaining === 0;
      return html`
        <span class="chip ${doneAll ? 'chip--accent' : ''}">${s.existing}/${s.total} đã có</span>
        <button type="button" class="btn btn--sm ${doneAll ? '' : 'btn--primary'}" data-pack-import="${p.id}" data-label="${p.importLabel || 'Nhập Stage'}">${p.importLabel || 'Nhập Stage'}</button>
        ${plan.total ? html`<button type="button" class="btn btn--sm btn--ghost" data-pack-remove="${p.id}" title="Gỡ các thẻ do bộ này tạo mà bạn chưa ôn và chưa sửa">Gỡ bộ này</button>` : ''}`;
    };

    const renderBook = (st) => {
      const cat = bookCat();
      const packs = P.bookList(cat);
      if (!packs.length) {
        return html`<div class="callout callout--quiet" data-book-empty><div>
          <p class="small">Máy này chưa có sách tranh nào. Mở Từ điển Hình ảnh và nhập gói sách của bạn (vd. <i>4800 Visual TOEIC Words</i>, <i>The Oxford Picture Dictionary</i>), từ trong sách sẽ hiện ở đây theo từng phần. Sách chỉ nằm trên máy bạn, không gửi đi đâu.</p>
          <p class="small"><a href="#/visual-dict">Mở Từ điển Hình ảnh ${TA.icon('arrow-right')}</a></p>
        </div></div>`;
      }
      return packs.map((p) => html`
        <article class="card card--pad-sm pack-card" data-pack-id="${p.id}">
          <div class="pack-card__head">
            <div class="pack-card__meta">
              <h4 class="pack-card__title">${p.title}</h4>
              <p class="xs muted">${p.subtitle ? `${p.subtitle} · ` : ''}${fmtN(p.count)} từ, đủ nghĩa, IPA, ví dụ của sách</p>
            </div>
            <div class="pack-card__actions">${packActions(st, p, P.stats(st, p.id, cat))}</div>
          </div>
        </article>`);
    };

    const renderList = (st) => html`
      <section class="stack-sm" aria-label="Bộ từ theo sách của bạn">
        <p class="xs muted">${P.BOOK_SOURCE_LABEL}.</p>
        ${renderBook(st)}
      </section>`;

    const body = html`<form class="stack" novalidate>
      ${TA.views.callout(html`Mỗi phần của sách trong <b>Từ điển Hình ảnh</b> là một bộ từ. Nhịp không kèm sẵn bộ từ nào: sách là tài liệu riêng của bạn. Nhập không cần mạng và không đặt lại lịch ôn của từ đã có.`, { icon: 'info', tone: 'quiet' })}
      <div class="form-grid">
        ${field('Ngày học', html`<input class="input" type="date" name="date" value="${date || U.todayISO()}">`)}
        ${field('Buổi học', html`<select class="input" name="sessionId">${sessionOptions(state, sessionId)}</select>`)}
      </div>
      <label class="check"><input type="checkbox" name="fillExisting"> Bổ sung ô còn trống (IPA, nghĩa, ví dụ…) cho từ đã có (giữ nguyên lịch ôn)</label>
      <div class="packs-list stack" data-packs-list>${renderList(state)}</div>
    </form>`;

    TA.ui.panel({
      title: headingNow(),
      body, width: 720,
      foot: html`<span class="spacer"></span><button type="button" class="btn btn--ghost" data-close>Đóng</button>`,
      onMount(el, api) {
        const form = el.querySelector('form');
        const listEl = el.querySelector('[data-packs-list]');
        const titleEl = el.querySelector('.panel__title');
        let busy = false;
        const redraw = () => { listEl.innerHTML = String(renderList(TA.store.get())); };

        // Dữ liệu sách nạp lười: có rồi thì vẽ lại danh sách và cập nhật tiêu đề
        if (TA.visualDict && typeof TA.visualDict.ensure === 'function' && !bookCat()) {
          TA.visualDict.ensure().then(() => {
            if (!el.isConnected) return;
            if (titleEl) titleEl.textContent = headingNow();
            redraw();
          }, () => null);
        }

        el.addEventListener('click', (e) => { if (e.target.closest('a[href^="#/"]')) api.close(); });
        const titleOf = (id) => {
          const p = P.bookList(bookCat()).find((x) => x.id === id);
          return p ? (p.label || String(p.title).split(' · ')[0]) : 'bộ này';
        };

        const importPack = async (btn, packId) => {
          busy = true;
          btn.disabled = true;
          btn.textContent = 'Đang nhập…';
          try {
            // Lõi từ điển chỉ để bổ sung IPA, ví dụ: không nạp được thì vẫn nhập, nhưng báo rõ phần chưa bổ sung
            let coreOk = true;
            if (TA.dict && typeof TA.dict.ensureCore === 'function') {
              try { await TA.dict.ensureCore(); } catch { coreOk = false; }
              if (coreOk && typeof TA.dict.current === 'function' && !TA.dict.current()) coreOk = false;
            }
            const curState = TA.store.get();
            const accent = P.accentOf(curState.settings?.speech?.accent);
            const d = form.elements.date.value || U.todayISO();
            const sid = form.elements.sessionId.value || null;
            const fillExisting = !!form.elements.fillExisting.checked;
            const items = P.materialize(packId, { accent, cat: bookCat() });
            const noMeaning = Number(items.skippedNoMeaning) || 0;   // từ sách chưa có nghĩa và lõi cũng không có: không nhập
            let res = { added: 0, updated: 0, skipped: 0, total: items.length };
            let made = { count: 0, withIpa: 0, withExample: 0 };
            let brk = { existing: 0, duplicates: 0 };
            let mergedSenses = { merged: 0, senses: 0 };
            // Một lần store.update cho cả Stage (Stage sách có thể vài trăm từ)
            TA.store.update((s) => {
              made = P.summarize(P.newItems(s, items));
              brk = P.skipBreakdown(s, items);   // trước importRows: sau khi nhập mọi từ của lô đều thành "đã có"
              const before = new Set((s.vocab || []).map((v) => v.id));
              res = TA.vocab.importRows(s, items, { date: d, sessionId: sid, duplicateMode: fillExisting ? 'fill' : 'skip' });
              // Bộ theo sách: từ đã có (sách kia, Stage khác) nhận nghĩa của bộ này như một nghĩa riêng, không bị bỏ qua
              mergedSenses = P.mergeSenses(s, items, before, bookCat());
              // Thẻ vừa nhận nghĩa mới không còn là "bỏ qua"
              res = { ...res, skipped: Math.max(0, res.skipped - mergedSenses.merged) };
            });
            const parts = [];
            if (res.added) parts.push(`Đã thêm ${res.added} từ · ${made.withIpa} có IPA · ${made.withExample} có ví dụ`);
            if (res.updated) parts.push(`${res.added ? '' : 'Đã '}bổ sung ô trống cho ${res.updated} từ đã có`);
            if (mergedSenses.merged) parts.push(`${parts.length ? '' : 'Đã '}gộp nghĩa mới vào ${mergedSenses.merged} thẻ đã có (lịch ôn giữ nguyên)`);
            if (res.added && res.skipped) {
              const sk = P.skipNotes(res.skipped, brk);
              if (sk.already) parts.push(sk.already);
              if (sk.merged) parts.push(sk.merged);
            }
            // Mục trùng trong Stage đã được gộp nghĩa ngay khi dựng thẻ (materialize)
            if (res.added && Number(items.mergedDuplicates) > 0) parts.push(`gộp ${items.mergedDuplicates} mục trùng trong Stage (giữ đủ nghĩa)`);
            const uniq = P.stats(TA.store.get(), packId, bookCat()).total;
            let msg = parts.length ? parts.join(' · ') : `Tất cả ${uniq} từ trong ${titleOf(packId)} đã có trong sổ`;
            if (noMeaning) msg += ` · bỏ qua ${noMeaning} từ chưa có nghĩa`;
            if (!coreOk) msg += '. Lõi từ điển không nạp được nên chưa bổ sung IPA, ví dụ từ lõi';
            TA.ui.toast(msg, { type: (res.added || res.updated || mergedSenses.merged) && coreOk ? 'ok' : 'info' });
            redraw();
          } catch (err) {
            TA.ui.toast(`Không nhập được bộ từ: ${err?.message || 'lỗi'}`, { type: 'error' });
            btn.disabled = false;
            btn.textContent = btn.dataset.label || 'Nhập Stage';
          } finally {
            busy = false;
          }
        };

        // Gỡ bộ này: chỉ thẻ do chính bộ tạo (packId), chưa ôn, chưa sửa; xoá qua TA.store.update để máy chủ đồng bộ
        const removePack = async (btn, packId) => {
          const plan = P.removalPlan(TA.store.get(), packId);
          const name = titleOf(packId);
          if (!plan.removable) {
            TA.ui.toast(`Không có thẻ nào của ${name} có thể gỡ: ${plan.kept} thẻ đã ôn hoặc đã sửa được giữ lại`, { type: 'info' });
            return;
          }
          busy = true;
          try {
            const ok = await TA.ui.confirm({
              title: `Gỡ ${name}?`,
              message: `Gỡ ${plan.removable} thẻ chưa ôn của ${name}${plan.kept ? `; ${plan.kept} thẻ đã ôn hoặc đã sửa được giữ lại` : ''}. Thẻ bạn tự thêm không bị đụng tới. Thao tác này không hoàn tác được (nhập lại Stage để có thẻ mới).`,
              confirmLabel: 'Gỡ',
              danger: true,
            });
            if (!ok) return;
            let out = { removed: 0, kept: 0 };
            TA.store.update((s) => { out = P.remove(s, packId); });
            TA.ui.toast(`Đã gỡ ${out.removed} thẻ của ${name}${out.kept ? `; giữ lại ${out.kept} thẻ đã ôn hoặc đã sửa` : ''}`);
            redraw();
          } finally {
            busy = false;
          }
        };

        listEl.addEventListener('click', (e) => {
          if (busy) return;
          const imp = e.target.closest('[data-pack-import]');
          if (imp) { importPack(imp, imp.dataset.packImport); return; }
          const rem = e.target.closest('[data-pack-remove]');
          if (rem) removePack(rem, rem.dataset.packRemove);
        });
      },
    });
  }

  // ---------- Buổi học ----------
  function session({ date } = {}) {
    const body = html`<form class="stack" novalidate>
      <div class="form-grid">
        ${field('Ngày', html`<input class="input" type="date" name="date" value="${date || U.todayISO()}" required>`, { required: true })}
        ${field('Giờ', html`<input class="input" type="time" name="time" value="${TA.store.get().settings.classTime || ''}">`)}
        ${field('Chủ đề buổi học', html`<input class="input" name="title" data-autofocus placeholder="vd. Part 5 — Giới từ chỉ thời gian">`, { full: true, hint: 'Có thể để trống và điền sau.' })}
      </div>
      <div class="field"><span class="field__label">Part trọng tâm</span>
        <div class="toggle-set" data-parts>${T.PARTS.map((p) => html`<button type="button" class="toggle" aria-pressed="false" data-part="${p.id}">P${p.id} · ${p.name}</button>`)}</div>
      </div>
    </form>`;
    let offClose = null;
    TA.ui.panel({
      title: 'Tạo buổi học',
      body,
      foot: html`<span class="spacer"></span><button type="button" class="btn btn--ghost" data-close>Huỷ</button><button type="button" class="btn btn--primary" data-save>Tạo buổi học</button>`,
      onClose() { if (offClose) offClose(); },
      onMount(el, api) {
        const form = el.querySelector('form');
        const snap = () => [form.date.value, form.time.value, form.title.value, ...[...el.querySelectorAll('[data-part][aria-pressed="true"]')].map((b) => b.dataset.part)].join('\u0001');
        const initial = snap();
        offClose = askClose(el, api, { dirty: () => snap() !== initial, message: 'Buổi học chưa được tạo.' });
        el.querySelector('[data-parts]').addEventListener('click', (e) => {
          const b = e.target.closest('[data-part]');
          if (b) b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        });
        el.querySelector('[data-save]').addEventListener('click', () => {
          if (!TA.ui.validate(form)) return;
          const v = TA.ui.formValues(form);
          const parts = [...el.querySelectorAll('[data-part][aria-pressed="true"]')].map((b) => Number(b.dataset.part));
          let created;
          TA.store.update((s) => { created = TA.sessions.create(s, { date: v.date, time: v.time, title: v.title, parts }); }, { quiet: true });
          api.close();
          TA.router.navigate(`/session/${created.id}?tab=lesson`);
          TA.ui.toast('Đã tạo buổi học');
        });
      },
    });
  }

  // ---------- Bài tập ----------
  function mistakeRow(m, i) {
    return html`<div class="mistake-edit stack-sm" data-mistake="${m.id}">
      <div class="row"><b class="small">Lỗi ${i + 1}</b><span class="spacer"></span>
        <button type="button" class="btn btn--ghost btn--icon btn--sm" data-remove-mistake aria-label="Xoá lỗi này">${TA.icon('x')}</button></div>
      <div class="form-grid">
        ${field('Câu hỏi / câu số', html`<textarea class="input" name="m_q" rows="2" lang="en" placeholder="vd. Câu 112 — The report must be submitted ___ Friday.">${m.q}</textarea>`, { full: true })}
        ${field('Loại lỗi', html`<select class="input" name="m_type">${T.ERROR_TYPES.map((t) => html`<option value="${t.id}"${attr('selected', m.errorType === t.id)} title="${t.hint}">${t.label}</option>`)}</select>`)}
        ${field('Bạn đã chọn', html`<input class="input" name="m_chosen" value="${m.chosen}" lang="en">`)}
        ${field('Đáp án đúng', html`<input class="input" name="m_answer" value="${m.answer}" lang="en">`)}
        ${field('Vì sao đáp án đúng?', html`<textarea class="input" name="m_why" rows="2" placeholder="Tự giải thích bằng lời của bạn">${m.why}</textarea>`, { full: true, hint: m.explain ? `Giải thích của đề: ${m.explain}` : '' })}
      </div>
      <div class="row-wrap">
        <label class="check"><input type="checkbox" name="m_confident"${attr('checked', m.confident)}> Lúc làm mình rất chắc chắn</label>
        <label class="check"><input type="checkbox" name="m_fixed"${attr('checked', m.fixed)}> Đã làm lại đúng</label>
      </div>
    </div>`;
  }

  /** Ngày của một lần làm: quiz lưu thời điểm ISO đầy đủ, kết quả trên giấy lưu 'YYYY-MM-DD'. */
  const attemptDay = (a) => (U.isISODate(a.at) ? a.at : a.at ? U.toISO(new Date(a.at)) : '');

  function attemptList(attempts) {
    return html`<div>
      <h3 class="section-title" style="margin-bottom:6px">Các lần trước <span class="muted small">(${attempts.length})</span></h3>
      <div class="list">${[...attempts].reverse().map((a) => html`<div class="list-item" style="padding:7px 0">
        <div class="list-item__main"><div class="small">${U.fmtDate(attemptDay(a), 'numeric') || '–'}${a.retry ? ' · làm lại câu sai' : a.paper ? ' · trên giấy' : ''}</div></div>
        ${a.correct != null && a.total ? html`<b class="num">${a.correct}/${a.total}</b> <span class="muted xs">${U.fmtPct(U.pct(a.correct, a.total))}</span>` : html`<span class="muted small">chưa chấm</span>`}
      </div>`)}</div>
    </div>`;
  }

  function exercise({ ex = null, date, sessionId, preset = {} } = {}) {
    const state = TA.store.get();
    const isEdit = !!ex;
    // Bài mới mặc định “Chưa làm” (để hiện hạn nộp, quá hạn); riêng thi thử thường được ghi sau khi làm xong
    const e = ex || { title: '', kind: 'homework', scope: '5', total: null, correct: null, predicted: null, minutes: null, listening: null, reading: null, status: preset.kind === 'mock' ? 'done' : 'todo', dueDate: '', note: '', date: date || U.todayISO(), sessionId: sessionId || null, mistakes: [], ...preset };
    let mistakes = (e.mistakes || []).map((m) => ({ ...m }));
    const attempts = isEdit ? ex.attempts || [] : [];
    // Bài làm trên giấy đã có điểm: khi đổi điểm, lưu điểm cũ thành một lần làm (quiz tự ghi lần làm của nó)
    const canArchive = isEdit && !(ex.questions || []).length && ex.status === 'done' && ex.correct != null && ex.total != null;
    // Đề chấm tự động trong phòng thi (TA.exam.examFirst): điểm do lần thi ghi, ô điểm chỉ để xem (muốn đổi thì thi lại)
    const autoGraded = isEdit && TA.exam.examFirst(ex);
    const ro = autoGraded ? raw(' readonly aria-readonly="true"') : '';
    // Bài đã làm: ô Ngày làm hiện ngày làm thật (doneAt); `date` của bài là ngày giao, ngày thêm gói đề
    const shownDay = isEdit && e.status === 'done' ? TA.exercises.doneDay(e) : e.date;
    const body = html`<form class="stack" novalidate>
      <div class="form-grid">
        ${field('Tên bài', html`<input class="input" name="title" value="${e.title}" required data-autofocus placeholder="vd. Part 5 — 30 câu giới từ">`, { full: true, required: true })}
        ${field('Loại', html`<select class="input" name="kind">${T.EXERCISE_KINDS.map((k) => html`<option value="${k.id}"${attr('selected', e.kind === k.id)}>${k.label}</option>`)}</select>`)}
        ${field('Phạm vi', html`<select class="input" name="scope">${T.SCOPES.map((s) => html`<option value="${s.id}"${attr('selected', String(e.scope) === s.id)}>${s.label}</option>`)}</select>`)}
        ${field('Trạng thái', html`<select class="input" name="status"><option value="todo"${attr('selected', e.status !== 'done')}>Chưa làm</option><option value="done"${attr('selected', e.status === 'done')}>Đã làm</option></select>`)}
        ${field('Hạn nộp', html`<input class="input" type="date" name="dueDate" value="${e.dueDate}">`)}
        ${field('Ngày làm', html`<input class="input" type="date" name="date" value="${shownDay}" required>`)}
        ${field('Buổi học', html`<select class="input" name="sessionId">${sessionOptions(state, e.sessionId)}</select>`)}
      </div>

      <fieldset class="card card--tint card--pad-sm stack-sm" style="border:0;margin:0">
        <legend class="small" style="font-weight:600;padding:0;float:left;margin-bottom:8px">Kết quả</legend>
        <div class="form-grid" style="clear:both">
          ${field('Dự đoán % đúng (trước khi làm)', html`<input class="input" type="number" name="predicted" min="0" max="100" value="${e.predicted ?? ''}" placeholder="vd. 80">`, { hint: 'So sánh dự đoán với kết quả giúp tự đánh giá chính xác hơn.' })}
          ${field('Thời gian (phút)', html`<input class="input" type="number" name="minutes" min="0" value="${e.minutes ?? ''}">`)}
          ${field('Số câu', html`<input class="input" type="number" name="total" min="1" value="${e.total ?? ''}"${ro}>`)}
          ${field('Số câu đúng', html`<input class="input" type="number" name="correct" min="0" value="${e.correct ?? ''}"${ro}>`)}
        </div>
        <div class="form-grid" data-mock ${e.kind === 'mock' ? '' : 'hidden'}>
          ${field('Điểm Listening', html`<input class="input" type="number" name="listening" min="5" max="495" step="5" value="${e.listening ?? ''}"${ro}>`, { hint: '5–495, bước 5' })}
          ${field('Điểm Reading', html`<input class="input" type="number" name="reading" min="5" max="495" step="5" value="${e.reading ?? ''}"${ro}>`, { hint: '5–495, bước 5' })}
        </div>
        ${autoGraded ? html`<p class="small muted" data-auto-graded style="margin:0">${TA.icon('info')}Điểm của đề này do phòng thi tự chấm nên không sửa tay được. Muốn có điểm mới, hãy thi lại.</p>` : ''}
        ${canArchive ? html`<label class="check"><input type="checkbox" name="keepPrev" checked> Khi đổi điểm, giữ kết quả cũ (${ex.correct}/${ex.total}) trong “Các lần trước”</label>` : ''}
      </fieldset>

      ${attempts.length ? attemptList(attempts) : ''}

      ${field('Ghi chú', html`<textarea class="input" name="note" rows="2">${e.note}</textarea>`)}

      <div>
        <div class="section-head" style="margin-bottom:10px">
          <h3 class="section-title">Sổ lỗi sai <span class="muted small" data-mcount>(${mistakes.length})</span></h3>
          <button type="button" class="btn btn--sm" data-add-mistake>${TA.icon('plus')}Thêm lỗi</button>
        </div>
        <p class="small muted" style="margin-bottom:10px">Ghi lại câu sai, đáp án đúng và tự giải thích vì sao. Lỗi “rất chắc mà vẫn sai” sẽ được ưu tiên ôn lại.</p>
        <div data-mistakes>${mistakes.map(mistakeRow)}</div>
      </div>
    </form>`;

    // Đề thi thử mở phòng thi, bài có câu hỏi làm từng câu (TA.exam.routeFor, như mọi nơi mở bài)
    const open = isEdit ? TA.exam.routeFor(ex) : null;
    const foot = html`
      ${isEdit ? html`<button type="button" class="btn btn--danger" data-delete>${TA.icon('trash')}Xoá</button>` : ''}
      ${open ? html`<a class="btn" href="#${open}" data-close>${TA.icon(TA.exam.examFirst(ex) ? 'clock' : 'play')}${TA.exam.examFirst(ex) ? 'Vào phòng thi' : 'Làm bài'}</a>` : ''}
      <span class="spacer"></span>
      <button type="button" class="btn btn--ghost" data-close>Huỷ</button>
      <button type="button" class="btn btn--primary" data-save>Lưu</button>`;

    let offClose = null;
    TA.ui.panel({
      title: isEdit ? 'Bài tập & kết quả' : 'Ghi bài tập',
      body, foot, width: 640,
      onClose() { if (offClose) offClose(); },
      onMount(el, api) {
        const form = el.querySelector('form');
        const list = el.querySelector('[data-mistakes]');
        const count = el.querySelector('[data-mcount]');
        const snap = () => JSON.stringify([openValues(form), [...list.querySelectorAll('[data-mistake]')].map((r) => [
          r.dataset.mistake,
          ...['m_q', 'm_type', 'm_chosen', 'm_answer', 'm_why'].map((n) => r.querySelector(`[name="${n}"]`).value),
          r.querySelector('[name="m_confident"]').checked,
          r.querySelector('[name="m_fixed"]').checked,
        ])]);
        const initial = snap();
        offClose = askClose(el, api, { dirty: () => snap() !== initial, message: isEdit ? 'Thay đổi chưa được lưu.' : 'Bài tập này chưa được lưu.' });

        const readMistakes = () => {
          mistakes = [...list.querySelectorAll('[data-mistake]')].map((row) => {
            const old = mistakes.find((m) => m.id === row.dataset.mistake) || {};
            const q = (n) => row.querySelector(`[name="${n}"]`);
            return {
              ...old,
              id: row.dataset.mistake,
              q: q('m_q').value.trim(),
              errorType: q('m_type').value,
              chosen: q('m_chosen').value.trim(),
              answer: q('m_answer').value.trim(),
              why: q('m_why').value.trim(),
              confident: q('m_confident').checked,
              fixed: q('m_fixed').checked,
              fixedAt: q('m_fixed').checked ? ((old && old.fixed && old.fixedAt) || new Date().toISOString()) : null,
            };
          });
          return mistakes;
        };
        const redraw = () => {
          list.innerHTML = String(html`${mistakes.map(mistakeRow)}`);
          count.textContent = `(${mistakes.length})`;
        };

        form.kind.addEventListener('change', () => { el.querySelector('[data-mock]').hidden = form.kind.value !== 'mock'; });
        // Gõ kết quả → tự chuyển sang “Đã làm”, trừ khi người học đã tự chọn trạng thái
        const status = form.elements.status;
        let statusTouched = false;
        status.addEventListener('change', () => { statusTouched = true; });
        form.addEventListener('input', (ev) => {
          if (!statusTouched && ['correct', 'listening', 'reading'].includes(ev.target.name) && ev.target.value !== '') status.value = 'done';
        });
        el.querySelector('[data-add-mistake]').addEventListener('click', () => {
          readMistakes();
          mistakes.push(TA.exercises.newMistake({ errorType: T.defaultErrorType(form.elements.scope.value) }));
          redraw();
          const last = list.lastElementChild;
          last.scrollIntoView({ behavior: TA.motion ? TA.motion.scrollBehavior() : 'auto', block: 'nearest' });
          last.querySelector('textarea').focus();
        });
        list.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-remove-mistake]');
          if (!b) return;
          readMistakes();
          const key = TA.router.focusKey(b, list);
          const id = b.closest('[data-mistake]').dataset.mistake;
          const at = mistakes.findIndex((m) => m.id === id), gone = mistakes[at];
          mistakes = mistakes.filter((m) => m.id !== id);
          redraw();
          if (gone && (gone.question || gone.why || gone.correct || gone.wrong)) {
            TA.ui.toast('Đã bỏ một lỗi sai khỏi bài', { action: { label: 'Hoàn tác', run() { if (!list.isConnected) return; readMistakes(); mistakes.splice(at, 0, gone); redraw(); } } });
          }
          // Nút vừa bấm đã bị vẽ lại: đưa focus sang nút xoá ở cùng vị trí, hoặc nút “Thêm lỗi”
          (TA.router.findByKey(key, list) || el.querySelector('[data-add-mistake]')).focus();
        });

        // Từ các ô của hộp ra giá trị định lưu (doneAt, ngày của bài…); redo: làm lại bài trên giấy với điểm khác
        const build = (vals, mlist) => {
          const v = { ...vals };
          const keepPrev = !!v.keepPrev;
          ['m_q', 'm_type', 'm_chosen', 'm_answer', 'm_why', 'm_confident', 'm_fixed', 'keepPrev'].forEach((k) => delete v[k]);
          v.sessionId = v.sessionId || null;
          v.mistakes = mlist.filter((m) => m.q || m.answer || m.why);
          if (v.kind !== 'mock') { v.listening = null; v.reading = null; }
          // Đề chấm tự động: giữ đúng điểm của phòng thi dù ô bị sửa bằng cách khác (ô chỉ đọc)
          if (autoGraded) for (const k of ['total', 'correct', 'listening', 'reading']) v[k] = ex[k] ?? null;
          const redo = canArchive && keepPrev && v.status === 'done'
            && (String(ex.correct) !== String(v.correct) || String(ex.total) !== String(v.total));
          // doneAt = ngày thật sự làm (chuỗi ngày, mục tiêu tuần tính theo ngày này); date vẫn là ngày của bài
          if (v.status !== 'done') v.doneAt = null;
          else if (!isEdit || v.date !== shownDay) v.doneAt = v.date;          // bài mới, hoặc người học tự sửa “Ngày làm”
          else if (ex.status !== 'done' || redo) v.doneAt = U.todayISO();       // vừa làm xong hoặc vừa làm lại
          if (isEdit && v.date === shownDay) v.date = ex.date;                  // không sửa ô ngày: ngày của bài giữ nguyên
          return { v, redo };
        };
        // Chỉ ghi các ô đổi so với lúc mở hộp
        const ex0 = isEdit ? JSON.parse(JSON.stringify(ex)) : null;
        const initV = isEdit ? build(openValues(form), readMistakes()).v : null;
        let askingGone = false;
        el.querySelector('[data-save]').addEventListener('click', async () => {
          if (askingGone) return;
          const ok = TA.ui.validate(form, {
            correct: (val, all) => (val !== '' && all.total != null && Number(val) > all.total ? 'Số câu đúng không thể lớn hơn số câu.' : ''),
          });
          if (!ok) return;
          const { v, redo } = build(TA.ui.formValues(form), readMistakes());
          // Bài đã bị xoá ở thẻ hoặc cửa sổ khác trong lúc đang sửa: không báo "Đã lưu"; hỏi có thêm lại thành bài mới không
          if (isEdit && !TA.exercises.get(TA.store.get(), ex.id)) {
            askingGone = true;
            const re = await TA.ui.confirm({
              title: 'Bài tập này đã bị xoá ở nơi khác',
              message: 'Bài đã bị xoá (ở thẻ hoặc cửa sổ khác) trong lúc bạn đang sửa, nên chưa lưu được. Thêm lại thành bài mới với nội dung đang sửa?',
              confirmLabel: 'Thêm lại', cancelLabel: 'Quay lại',
            });
            askingGone = false;
            if (!re || !form.isConnected) return;
            TA.store.update((s) => { TA.exercises.add(s, v); });
            api.close();
            TA.ui.toast('Đã thêm lại bài tập');
            return;
          }
          // Chỉ ghi ô người học đã đổi; ô cùng đổi ở nơi khác thì hỏi
          let patch = v;
          const live0 = isEdit ? TA.exercises.get(TA.store.get(), ex.id) : null;
          if (live0) {
            const r = editPatch(v, initV, live0, ex0);
            patch = r.patch;
            if (r.conflicts.length) {
              askingGone = true;
              const mine = await askConflicts(r.conflicts, EXERCISE_LABELS, live0, v, 'Bài tập này');
              askingGone = false;
              if (!form.isConnected) return;
              for (const k of r.conflicts) if (!mine.includes(k)) delete patch[k];
            }
          }
          TA.store.update((s) => {
            if (isEdit) {
              const cur = TA.exercises.get(s, ex.id);
              if (cur && redo) {
                cur.attempts = [...(cur.attempts || []), {
                  at: ex.doneAt || ex.date, correct: ex.correct, total: ex.total, seconds: (Number(ex.minutes) || 0) * 60,
                  predicted: ex.predicted ?? null, retry: false, paper: true, answers: {},
                }];
              }
              if (Object.keys(patch).length || redo) TA.exercises.update(s, ex.id, patch);
            } else TA.exercises.add(s, v);
          });
          api.close();
          TA.ui.toast(isEdit ? 'Đã lưu bài tập' : 'Đã thêm bài tập');
        });

        el.querySelector('[data-delete]')?.addEventListener('click', async () => {
          const okDel = await TA.ui.confirm({ title: `Xoá “${ex.title}”?`, message: `${TA.exercises.lossText(TA.exercises.get(TA.store.get(), ex.id) || ex)} Xoá rồi thì không lấy lại được.`, confirmLabel: 'Xoá bài tập', danger: true });
          if (!okDel) return;
          TA.store.update((s) => {
            if (ex.contentKey) TA.content.ignore(s, ex.contentKey);
            TA.exercises.remove(s, ex.id);
          });
          api.close();
          TA.ui.toast('Đã xoá bài tập');
        });
      },
    });
  }

  TA.forms = { vocab, bulkVocab, vocabPacks, session, exercise, sessionOptions, field, editPatch, askClose };
})(window.TA);
