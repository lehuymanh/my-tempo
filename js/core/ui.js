/** Thành phần giao diện dùng chung: toast, panel trượt, hộp xác nhận, đọc form, phát âm và announce. */
(function (TA) {
  'use strict';

  const { html, toElement, attr } = TA.h;

  // ---------- Toast ----------
  let toastHost = null;
  function host() {
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.className = 'toasts';
      toastHost.setAttribute('role', 'status');
      toastHost.setAttribute('aria-live', 'polite');
      document.body.appendChild(toastHost);
    }
    return toastHost;
  }
  // Tạo sẵn vùng toast khi nạp trang: vùng live có từ trước thì toast đầu tiên mới được đọc
  if (document.body) host();

  const TOAST_MAX = 3;
  let live = [];   // thông báo đang hiện, cũ trước
  /** Quá 3 thông báo thì bỏ cái cũ nhất, ưu tiên giữ lỗi và cái có nút Hoàn tác. */
  function trimToasts() {
    while (live.length > TOAST_MAX) (live.slice(0, -1).find((t) => !t.keep) || live[0]).remove();
  }

  function toast(message, opts = {}) {
    const type = opts.type || 'ok';
    const iconName = type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check';
    const duration = opts.timeout || (opts.action ? 6000 : 2800);
    // Thông báo lỗi hoặc hiện lâu luôn có nút đóng để không che vùng thao tác
    const closable = type === 'error' || duration > 4000;
    const el = toElement(html`<div class="toast toast--${type}">${TA.icon(iconName)}<span>${message}</span>${opts.action ? html`<button type="button" data-toast-action>${opts.action.label}</button>` : ''}${closable ? html`<button type="button" class="toast__close" aria-label="Đóng thông báo">${TA.icon('x')}</button>` : ''}</div>`);
    host().appendChild(el);
    const entry = { keep: type === 'error' || !!opts.action, remove: () => remove() };
    live.push(entry);
    let removed = false;
    let remaining = duration;
    let startedAt = 0;
    let hideTimer = 0;
    let hovered = false;
    let focused = false;
    let paused = false;
    const clearHide = () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; } };
    const remove = () => {
      if (removed) return;
      removed = true;
      live = live.filter((t) => t !== entry);
      clearHide();
      el.classList.add('is-leaving');
      el.classList.add('is-closing');
      const exitMs = TA.motion && typeof TA.motion.reduced === 'function' && TA.motion.reduced() ? 0 : 160;
      if (exitMs === 0) el.remove();
      else setTimeout(() => el.remove(), exitMs);
    };
    const schedule = () => {
      clearHide();
      if (removed || paused) return;
      startedAt = Date.now();
      hideTimer = setTimeout(remove, Math.max(0, remaining));
    };
    const pause = () => {
      if (removed || paused) return;
      paused = true;
      clearHide();
      if (startedAt) remaining = Math.max(0, remaining - Math.max(0, Date.now() - startedAt));
      startedAt = 0;
    };
    const resume = () => {
      if (removed || !paused) return;
      paused = false;
      schedule();
    };
    const syncPause = () => { if (hovered || focused) pause(); else resume(); };
    if (typeof el.addEventListener === 'function') {
      el.addEventListener('mouseenter', () => { hovered = true; syncPause(); });
      el.addEventListener('mouseleave', () => { hovered = false; syncPause(); });
      el.addEventListener('focusin', () => { focused = true; syncPause(); });
      el.addEventListener('focusout', (e) => {
        if (e && e.relatedTarget && typeof el.contains === 'function' && el.contains(e.relatedTarget)) return;
        focused = false;
        syncPause();
      });
    }
    if (opts.action) {
      el.querySelector('[data-toast-action]').addEventListener('click', () => { opts.action.run(); remove(); });
    }
    if (closable) el.querySelector('.toast__close').addEventListener('click', remove);
    trimToasts();
    schedule();
    return remove;
  }

  // ---------- Thông báo cho trình đọc màn hình ----------
  // Ghi vào #sr-status (index.html). Xoá trước rồi ghi ở nhịp sau để câu lặp lại vẫn được đọc.
  let annT = 0;
  function announce(text) {
    let el = document.getElementById('sr-status');
    if (!el) {
      el = document.createElement('div');
      el.id = 'sr-status';
      el.className = 'sr-only';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = '';
    clearTimeout(annT);
    annT = setTimeout(() => { el.textContent = String(text ?? ''); }, 60);
  }

  // ---------- Menu thả ----------
  /** Đặt menu vừa mở trong vùng nhìn thấy: dịch ngang, mở lên khi phía dưới chật, dài quá thì cuộn. */
  function placeMenu(m) {
    Object.assign(m.style, { left: '', right: '', top: '', bottom: '', maxHeight: '', transformOrigin: '' });
    const wrap = m.offsetParent;
    if (!wrap) return;
    const w = wrap.getBoundingClientRect();
    const header = document.querySelector('.app-header');
    const tabbar = document.querySelector('.tabbar');
    const roof = header && !header.contains(m) ? Math.max(0, header.getBoundingClientRect().bottom) : 0;
    const floor = tabbar && tabbar.offsetHeight ? tabbar.getBoundingClientRect().top : window.innerHeight;
    const below = floor - w.bottom - 14, above = w.top - roof - 14;   // 6 px cách nút, 8 px cách mép
    const up = m.offsetHeight > below && above > below;
    if (up) Object.assign(m.style, { top: 'auto', bottom: 'calc(100% + 6px)' });
    m.style.maxHeight = `${Math.max(120, Math.floor(up ? above : below))}px`;
    const x = w.left + m.offsetLeft;
    const fit = Math.max(8, Math.min(x, document.documentElement.clientWidth - m.offsetWidth - 8));
    if (fit !== x) Object.assign(m.style, { left: `${fit - w.left}px`, right: 'auto' });
    m.style.transformOrigin = `${w.left + w.width / 2 - fit}px ${up ? 'bottom' : 'top'}`;
  }

  // ---------- Panel trượt ----------
  let activePanel = null;
  let closingCleanup = null;
  /** Mở panel, thay panel đang mở (còn chữ chưa lưu thì hỏi trước, lúc đó trả null). */
  function panel(opts) {
    const msg = activePanel && TA.router && TA.router.pendingLayer ? TA.router.pendingLayer() : null;
    if (msg) {
      confirm(msg).then((ok) => { if (ok) { if (activePanel) activePanel.close(true); panel(opts); } });
      return null;
    }
    const { title, body, foot, width, onMount, onClose, label } = opts;
    if (activePanel) activePanel.close(true);
    if (closingCleanup) closingCleanup();
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    const el = toElement(html`
      <div class="panel" role="dialog" aria-modal="true" aria-label="${label || title}">
        <div class="panel__head">
          <h2 class="panel__title">${title}</h2>
          <button type="button" class="btn btn--ghost btn--icon" data-close aria-label="Đóng">${TA.icon('x')}</button>
        </div>
        <div class="panel__body">${body}</div>
        ${foot ? html`<div class="panel__foot">${foot}</div>` : ''}
      </div>`);
    if (width) el.style.width = `min(${width}px, 100vw)`;
    // Nhớ nơi trả tiêu điểm khi đóng. Trang có thể vẽ lại trong lúc panel mở (nút cũ bị thay),
    // nên nhớ thêm khoá để tìm nút tương đương; mục trong menu thả thì trả về nút mở menu.
    const prevFocus = document.activeElement;
    const main = document.getElementById('app-main');
    const prevKey = TA.router && main ? TA.router.focusKey(prevFocus, main) : null;
    const prevMenu = prevFocus && prevFocus.closest ? prevFocus.closest('.menu[id]') : null;
    const prevToggle = prevMenu ? document.querySelector(`[aria-controls="${prevMenu.id}"]`) : null;
    document.body.append(overlay, el);
    document.body.style.overflow = 'hidden';

    let closed = false;
    let focusTimer = 0;
    let closeTimer = 0;
    let offRoute = null;
    const finishDom = () => {
      if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
      if (closingCleanup === finishDom) closingCleanup = null;
      overlay.remove();
      el.remove();
    };
    const api = {
      el,
      close(immediate = false) {
        if (closed) {
          if (immediate) finishDom();
          return;
        }
        closed = true;
        if (focusTimer) { clearTimeout(focusTimer); focusTimer = 0; }
        if (offRoute) { offRoute(); offRoute = null; }
        document.removeEventListener('keydown', onKey);
        const exitMs = immediate || (TA.motion && typeof TA.motion.reduced === 'function' && TA.motion.reduced()) ? 0 : 160;
        if (exitMs === 0) finishDom();
        else {
          el.classList.add('is-closing');
          overlay.classList.add('is-closing');
          closingCleanup = finishDom;
          closeTimer = setTimeout(finishDom, exitMs);
        }
        document.body.style.overflow = '';
        activePanel = null;
        const shown = (n) => !!n && n.isConnected && typeof n.focus === 'function' && n.getClientRects().length > 0;
        const back = [prevFocus, TA.router && TA.router.findByKey(prevKey, main), prevToggle, main].find(shown);
        if (back) back.focus({ preventScroll: true });
        onClose && onClose();
      },
    };
    const onKey = (e) => {
      // Esc dành cho hộp xác nhận đang mở hoặc đã được lớp khác (bảng lệnh) xử lý thì bỏ qua,
      // để panel và nội dung đang sửa không bị đóng theo
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('dialog[open]')) { e.preventDefault(); api.close(); }
      if (e.key === 'Tab') trapFocus(e, el);
    };
    const path0 = TA.router && TA.router.current ? TA.router.current.path : null;
    document.addEventListener('keydown', onKey);
    if (TA.bus && typeof TA.bus.on === 'function') {
      offRoute = TA.bus.on('route:change', (p) => { if (!p || p.path !== path0) api.close(true); });
    }
    overlay.addEventListener('click', () => api.close());
    el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => api.close()));
    activePanel = api;
    onMount && onMount(el, api);
    const first = el.querySelector('[data-autofocus], input:not([type=hidden]), textarea, select');
    focusTimer = first ? setTimeout(() => { focusTimer = 0; if (!closed) first.focus(); }, 60) : 0;
    return api;
  }

  function trapFocus(e, container) {
    const f = [...container.querySelectorAll('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ---------- Đóng hộp <dialog> ----------
  const DISMISS_MS = 180; // dài hơn 160 ms mờ dần trong css/components.css (dialog:not([open]))
  /**
   * Đóng rồi gỡ một hộp <dialog>. close() chạy ngay: trang hết bị chặn, tiêu điểm trở về; chỉ phần hình còn lại để mờ dần rồi mới gỡ.
   * Mức chuyển động "tắt" thì gỡ ngay.
   */
  function dismiss(dlg) {
    if (dlg.open !== false && typeof dlg.close === 'function') dlg.close();
    if (!TA.motion || TA.motion.reduced()) { dlg.remove(); return; }
    setTimeout(() => dlg.remove(), DISMISS_MS);
  }

  // ---------- Hộp xác nhận ----------
  /**
   * → Promise<boolean>. choices (tuỳ chọn): [{ name, label, hint?, checked? }] hiện thành ô tick dưới lời nhắn; khi đó bấm
   * đồng ý trả về đối tượng { [name]: boolean } (truthy, nên `if (!ok) return` vẫn đúng), huỷ trả false. altLabel: nút giữa, trả 'alt'.
   */
  function confirm({ title, message, confirmLabel = 'Đồng ý', cancelLabel = 'Huỷ', altLabel = '', danger = false, choices = null, focusCancel = danger }) {
    return new Promise((resolve) => {
      // Tên và mô tả cho trình đọc màn hình: đọc câu hỏi và cảnh báo trước nút
      const id = TA.util.uid('dlg');
      const dlg = toElement(html`
        <dialog class="dialog" aria-labelledby="${id}-t"${message ? html` aria-describedby="${id}-d"` : ''}>
          <div class="dialog__body">
            <h2 class="dialog__title" id="${id}-t">${title}</h2>
            ${message ? html`<p class="dialog__text" id="${id}-d">${message}</p>` : ''}
            ${choices && choices.length ? html`<div class="dialog__choices">${choices.map((c) => html`
              <label class="check"><input type="checkbox" data-choice="${c.name}"${attr('checked', c.checked)}><span>${c.label}${c.hint ? html`<span class="dialog__hint">${c.hint}</span>` : ''}</span></label>`)}</div>` : ''}
          </div>
          <div class="dialog__foot">
            <button type="button" class="btn btn--ghost" value="cancel">${cancelLabel}</button>
            ${altLabel ? html`<button type="button" class="btn" value="alt">${altLabel}</button>` : ''}
            <button type="button" class="btn ${danger ? 'btn--danger-solid' : 'btn--primary'}" value="ok">${confirmLabel}</button>
          </div>
        </dialog>`);
      // Mở từ mục trong menu thả: trả tiêu điểm về nút mở menu
      const from = document.activeElement, menu = from && from.closest ? from.closest('.menu[id]') : null;
      document.body.appendChild(dlg);
      // Hộp hỏi tự đóng khi rời sang trang khác; vẽ lại cùng trang (query/sync) thì giữ nguyên.
      const path0 = TA.router && TA.router.current ? TA.router.current.path : null;
      let done = false, off = null;
      const finish = (v) => {
        if (done) return;
        done = true;
        if (off) off();
        dismiss(dlg);
        const back = menu && !v ? document.querySelector(`[aria-controls="${menu.id}"]`) : null;
        if (back) back.focus({ preventScroll: true });
        resolve(v);
      };
      if (TA.bus) off = TA.bus.on('route:change', (p) => { if (!p || p.path !== path0) finish(false); });
      dlg.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
      const picked = () => {
        const out = {};
        dlg.querySelectorAll('input[data-choice]').forEach((el) => { out[el.getAttribute('data-choice')] = !!el.checked; });
        return out;
      };
      dlg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => finish(b.value === 'alt' ? 'alt' : b.value === 'ok' && (choices && choices.length ? picked() : true))));
      dlg.showModal();
      dlg.querySelector(focusCancel ? 'button[value=cancel]' : 'button[value=ok]').focus();
    });
  }

  // ---------- Form ----------
  /** Đọc giá trị form: number → Number|null, checkbox → boolean, name[] → mảng. */
  function formValues(form) {
    const out = {};
    for (const el of form.elements) {
      if (!el.name || el.disabled) continue;
      const multi = el.name.endsWith('[]');
      const key = multi ? el.name.slice(0, -2) : el.name;
      let v;
      if (el.type === 'checkbox') {
        if (multi) { if (!el.checked) { out[key] = out[key] || []; continue; } v = el.value; }
        else v = el.checked;
      } else if (el.type === 'radio') {
        if (!el.checked) continue;
        v = el.value;
      } else if (el.type === 'number' || el.dataset.type === 'number') {
        v = el.value === '' ? null : Number(el.value);
      } else {
        v = el.value.trim();
      }
      if (multi) (out[key] = out[key] || []).push(v);
      else out[key] = v;
    }
    return out;
  }

  /** Kiểm tra hợp lệ, hiển thị lỗi ngay dưới trường. Trả về true nếu hợp lệ. */
  function validate(form, extra = {}) {
    let firstBad = null;
    form.querySelectorAll('.field').forEach((f) => f.classList.remove('is-invalid'));
    for (const el of form.elements) {
      if (!el.name) continue;
      const field = el.closest('.field');
      const label = field?.querySelector('.field__label')?.textContent.replace('*', '').trim() || 'trường này';
      let msg = '';
      const val = (el.value || '').trim();
      if (el.required && !val) msg = `Vui lòng nhập ${label.toLowerCase()}.`;
      else if (el.type === 'number' && val !== '') {
        const n = Number(val);
        if (Number.isNaN(n)) msg = 'Giá trị phải là số.';
        else if (el.min !== '' && n < Number(el.min)) msg = `Tối thiểu ${el.min}.`;
        else if (el.max !== '' && n > Number(el.max)) msg = `Tối đa ${el.max}.`;
        else if (el.step !== 'any') {
          // Ô số không ghi step thì mặc định là số nguyên (HTML); 'any' mới cho số lẻ
          const st = el.step ? Number(el.step) : 1;
          if (st >= 1 && n % st !== 0) msg = st === 1 ? 'Phải là số nguyên.' : `Phải là bội số của ${el.step}.`;
        }
      }
      if (!msg && extra[el.name]) msg = extra[el.name](val, formValues(form)) || '';
      if (msg && field) {
        field.classList.add('is-invalid');
        let err = field.querySelector('.field__error');
        if (!err) { err = document.createElement('p'); err.className = 'field__error'; field.appendChild(err); }
        err.textContent = msg;
        if (!firstBad) firstBad = el;
      }
    }
    if (firstBad) firstBad.focus();
    return !firstBad;
  }

  /** Tự giãn chiều cao textarea theo nội dung. */
  function autosize(root) {
    root.querySelectorAll('textarea[data-autosize]').forEach((t) => {
      // Đặt height:auto làm trang ngắn lại trong chốc lát → trình duyệt kéo cuộn lên.
      // Giữ nguyên vị trí cuộn (behavior 'instant' để bỏ qua scroll-behavior: smooth).
      const box = t.closest('.panel__body');   // trong panel thì vùng cuộn là thân panel
      const fit = () => {
        const y = window.scrollY, by = box ? box.scrollTop : 0;
        t.style.height = 'auto';
        t.style.height = `${t.scrollHeight + 2}px`;
        if (window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
        if (box && box.scrollTop !== by) box.scrollTop = by;
      };
      fit();
      t.addEventListener('input', fit);
    });
  }

  // ---------- Phát âm (bộ máy ở js/core/speech.js) ----------
  /** Nhãn nhỏ cạnh nút nghe khi phải đổi giọng hoặc nguồn ("giọng Mỹ thay cho giọng Úc"); tự ẩn sau vài giây. */
  function speakNote(anchor, text) {
    if (!anchor || !anchor.isConnected || !text) return;
    const scope = anchor.closest('[data-speak-scope]');
    let el = scope && scope.querySelector('[data-speak-note]');
    if (!el) {
      el = anchor.parentElement && anchor.parentElement.querySelector(':scope > .speak-note');
      if (!el) {
        el = document.createElement('span');
        el.className = 'speak-note';
        anchor.insertAdjacentElement('afterend', el);
      }
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.hidden = true; }, 5000);
  }

  /**
   * Đọc một thẻ từ vựng (dùng bản ghi nếu có) hoặc một chuỗi.
   * opts: { speed (TA.speech.slowSpeed() cho "Nghe chậm"), kind: 'word' | 'sentence', accent, anchor (nút vừa bấm, để hiện nhãn) }.
   */
  function speak(input, opts = {}) {
    if (!TA.speech || !TA.speech.canSpeak()) {
      toast('Trình duyệt không hỗ trợ đọc phát âm.', { type: 'info' });
      return Promise.resolve(null);
    }
    return TA.speech.say(input, opts).then((r) => {
      if (!r || r.cancelled) return r;
      if (r.note) {
        speakNote(opts.anchor, r.note);
        announce(r.note);
      }
      if (!r.ok && r.reason === 'blocked') toast('Chưa phát được âm thanh. Bấm vào trang một lần rồi thử lại; nếu vẫn im, kiểm tra loa và Cài đặt → Phát âm.', { type: 'info', timeout: 6000 });
      return r;
    }).catch((err) => { console.error('[speak]', err); return null; });
  }

  /** Nút nghe trong trang: data-id (thẻ từ vựng) hoặc data-text, data-slow (tốc độ Nghe chậm trong Cài đặt), data-kind ('sentence'). */
  function speakFrom(button) {
    if (!button) return Promise.resolve(null);
    const d = button.dataset;
    const st = TA.store && TA.store.get();
    const item = d.id && st ? st.vocab.find((v) => v.id === d.id) : null;
    const input = item || d.text || '';
    return speak(input, { speed: d.slow ? TA.speech.slowSpeed() : undefined, kind: d.kind || (item ? 'word' : 'sentence'), accent: d.accent || undefined, anchor: button });
  }

  const canSpeak = () => !!TA.speech && TA.speech.canSpeak();

  TA.ui = { toast, placeMenu, panel, confirm, dismiss, formValues, validate, autosize, speak, speakFrom, speakNote, canSpeak, announce };
})(window.TA);
