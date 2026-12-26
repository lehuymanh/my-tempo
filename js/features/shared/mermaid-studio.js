/**
 * Studio Sơ đồ Mermaid 2 cột (Mẫu 2) — dùng chung cho Ghi chép & Cornell buổi học.
 * Dùng native <dialog closedby="any"> + showModal() (không gắn role="dialog"/aria-modal, không khoá overflow body).
 *
 *   TA.mermaidStudio.open({ mode: 'create'|'edit', code, title, onCommit })
 *   TA.mermaidStudio.openLightbox({ code, title })
 *   TA.mermaidStudio.copyCode(code)
 *   TA.mermaidStudio.bindEditable({ container, getMarkdown, setMarkdown, onMutated })
 */
(function (TA) {
  'use strict';

  const { html, toElement, raw } = TA.h;
  const M = () => TA.mermaidLite;
  const MAX_FILE_BYTES = 262144;

  function uid(prefix) {
    return TA.util && TA.util.uid ? TA.util.uid(prefix) : `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function supportsClosedBy() {
    return typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
  }

  // Fallback light-dismiss cho trình duyệt chưa hỗ trợ closedby="any" (kiểm pointerdown+pointerup tránh đóng nhầm khi bôi đen)
  function attachLightDismissFallback(dlg, onOutside) {
    if (!dlg || supportsClosedBy() || typeof dlg.addEventListener !== 'function') return;
    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dlg.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) onOutside();
      pressedOutside = false;
    });
    dlg.addEventListener('pointercancel', () => { pressedOutside = false; });
  }

  function closeExistingModals() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    document.querySelectorAll('dialog.mm-studio-dialog[open], dialog.mm-lightbox-dialog[open]').forEach((el) => {
      if (typeof el.close === 'function') el.close();
      else el.remove();
    });
  }

  function applySvgZoom(stage, zoom) {
    if (!stage) return;
    stage.style.transform = '';
    const svg = stage.querySelector('svg');
    if (!svg) return;
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
    const natW = Number(svg.getAttribute('width')) || vb[2] || 0;
    const natH = Number(svg.getAttribute('height')) || vb[3] || 0;
    if (natW > 0 && natH > 0) {
      const scale = zoom / 100;
      svg.style.width = `${Math.round(natW * scale)}px`;
      svg.style.height = `${Math.round(natH * scale)}px`;
      svg.style.maxWidth = 'none';
    }
  }

  /** `beforeClose()` trả true thì Esc, bấm ra ngoài không đóng ngay (nơi gọi tự hỏi). */
  function mountModal(dlg, { beforeClose = () => false } = {}) {
    if (typeof document === 'undefined' || !document.body) return () => {};
    attachLightDismissFallback(dlg, () => { if (!beforeClose()) close(); });
    // Chỉ sự kiện của chính hộp: ô chọn tệp cũng bắn 'cancel' và nổi lên tới đây
    dlg.addEventListener('cancel', (e) => { if (e.target === dlg && beforeClose()) e.preventDefault(); });
    document.body.appendChild(dlg);
    let closed = false;
    let offRoute = null;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (offRoute) { offRoute(); offRoute = null; }
      if (!dlg.isConnected) return;
      if (TA.ui && TA.ui.dismiss) TA.ui.dismiss(dlg); else dlg.remove();
    };
    const close = () => {
      if (closed) return;
      if (typeof dlg.close === 'function' && dlg.open) dlg.close();
      else cleanup();
    };
    dlg.addEventListener('close', cleanup, { once: true });
    if (TA.bus && typeof TA.bus.on === 'function') {
      offRoute = TA.bus.on('route:change', () => close());
    }
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    return close;
  }

  function copyCode(code) {
    const text = String(code || '');
    if (!text) return;
    const okToast = () => TA.ui && TA.ui.toast && TA.ui.toast('Đã sao chép mã Mermaid');
    const fallback = () => {
      if (typeof document === 'undefined' || !document.body) return;
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        okToast();
      } catch {
        TA.ui && TA.ui.toast && TA.ui.toast('Trình duyệt không cho sao chép tự động', { type: 'info' });
      }
      ta.remove();
    };
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(okToast, fallback);
    } else {
      fallback();
    }
  }

  function renderDiagHtml(code) {
    const info = M().analyze(code);
    const tone = info.valid && !info.partial ? 'is-valid' : 'is-invalid';
    return html`
      <div class="mm-studio__diag ${tone}">
        <span class="mm-studio__dot" aria-hidden="true"></span>
        <span>${info.message}</span>
        ${info.sanitizedCount > 0 ? html`<span class="mm-studio__warn">· Đã lọc ${info.sanitizedCount} mẫu không an toàn XSS</span>` : ''}
      </div>`;
  }

  function renderPresetPillsHtml(code) {
    const ml = M();
    const curType = ml.detectType(code);
    const curTrim = String(code || '').trim();
    return Object.values(ml.PRESETS).map((p) => {
      const active = curType === p.key && curTrim === p.code.trim();
      return html`<button type="button" class="chip mm-studio__preset${active ? ' is-active' : ''}" data-mm-preset="${p.key}" aria-pressed="${active}">${p.shortLabel}</button>`;
    });
  }

  function renderQuickFormHtml(q) {
    if (!q) return '';
    if (q.type === 'mindmap') {
      return html`
        <div class="mm-quick">
          <label class="field">
            <span class="field__label">Gốc Mindmap</span>
            <input type="text" class="input input--sm" data-mm-quick="mm-root" value="${q.root || ''}" placeholder="vd. Part 5 Ngữ pháp">
          </label>
          <div class="mm-quick__list">
            ${(q.branches || []).map((b, bi) => html`
              <div class="mm-quick__group">
                <div class="mm-quick__row">
                  <input type="text" class="input input--sm" data-mm-quick="mm-branch" data-bi="${bi}" value="${b.label || ''}" placeholder="Tên nhánh chính" aria-label="Tên nhánh chính ${bi + 1}">
                  <button type="button" class="btn btn--sm" data-mm-qact="mm-add-kid" data-bi="${bi}">+ Ý con</button>
                  <button type="button" class="btn btn--sm btn--icon btn--danger" data-mm-qact="mm-del-branch" data-bi="${bi}" aria-label="Xoá nhánh" title="Xoá nhánh">${TA.icon('x', { size: 14 })}</button>
                </div>
                ${(b.kids || []).map((k, ki) => {
                  const kd = b.kidDepths && Number.isFinite(b.kidDepths[ki]) ? Math.max(0, b.kidDepths[ki]) : 0;
                  return html`
                  <div class="mm-quick__kid"${kd > 0 ? raw(` style="padding-left:calc(var(--sp-4) + ${kd * 14}px)"`) : ''}>
                    <span class="xs muted" aria-hidden="true">↳</span>
                    <input type="text" class="input input--sm" data-mm-quick="mm-kid" data-bi="${bi}" data-ki="${ki}" value="${k}" placeholder="Ý con…" aria-label="Ý con ${ki + 1} của nhánh ${bi + 1}">
                    <button type="button" class="btn btn--sm btn--icon btn--ghost" data-mm-qact="mm-del-kid" data-bi="${bi}" data-ki="${ki}" aria-label="Xoá ý con" title="Xoá ý con">${TA.icon('x', { size: 13 })}</button>
                  </div>`;
                })}
              </div>`)}
          </div>
          <button type="button" class="btn btn--sm mm-quick__add" data-mm-qact="mm-add-branch">${TA.icon('plus', { size: 14 })}Thêm nhánh chính</button>
        </div>`;
    }

    if (q.type === 'flowchart') {
      const dir = q.dir || 'TD';
      const isTD = dir === 'TD' || dir === 'TB';
      return html`
        <div class="mm-quick">
          <div class="mm-quick__dir">
            <span class="small muted">Hướng sơ đồ</span>
            <div class="segmented segmented--sm" role="group" aria-label="Hướng sơ đồ">
              <button type="button" data-mm-qact="fc-dir" data-dir="TD" aria-pressed="${isTD}">Dọc (TD)</button>
              <button type="button" data-mm-qact="fc-dir" data-dir="LR" aria-pressed="${!isTD}">Ngang (LR)</button>
            </div>
          </div>
          <div class="mm-quick__list">
            ${(q.nodes || []).map((n, ni) => html`
              <div class="mm-quick__row">
                <span class="mm-quick__id">${n.id}</span>
                <input type="text" class="input input--sm" data-mm-quick="fc-node" data-ni="${ni}" value="${n.label || ''}" placeholder="Nội dung bước" aria-label="Nội dung bước ${n.id}">
                <select class="input input--sm mm-quick__shape" data-mm-quick="fc-shape" data-ni="${ni}" aria-label="Hình dạng bước ${n.id}">
                  <option value="rect"${n.shape === 'rect' ? raw(' selected') : ''}>Hộp</option>
                  <option value="round"${n.shape === 'round' ? raw(' selected') : ''}>Bo tròn</option>
                  <option value="circle"${n.shape === 'circle' ? raw(' selected') : ''}>Tròn</option>
                  <option value="diamond"${n.shape === 'diamond' ? raw(' selected') : ''}>Điều kiện</option>
                </select>
                <button type="button" class="btn btn--sm btn--icon btn--danger" data-mm-qact="fc-del-node" data-ni="${ni}" aria-label="Xoá bước ${n.id}" title="Xoá bước">${TA.icon('x', { size: 14 })}</button>
              </div>`)}
          </div>
          <button type="button" class="btn btn--sm mm-quick__add" data-mm-qact="fc-add-node">${TA.icon('plus', { size: 14 })}Thêm bước nối tiếp</button>
        </div>`;
    }

    return html`
      <div class="mm-quick">
        <label class="field">
          <span class="field__label">Tiêu đề Timeline</span>
          <input type="text" class="input input--sm" data-mm-quick="tl-title" value="${q.title || ''}" placeholder="vd. Lộ trình 30 ngày về đích">
        </label>
        <div class="mm-quick__list">
          ${(q.events || []).map((ev, ei) => html`
            <div class="mm-quick__group">
              <div class="mm-quick__row">
                <input type="text" class="input input--sm mm-quick__period" data-mm-quick="tl-period" data-ei="${ei}" value="${ev.period || ''}" placeholder="Mốc (vd. Tuần 1)" aria-label="Mốc thời gian ${ei + 1}">
                <input type="text" class="input input--sm" data-mm-quick="tl-section" data-ei="${ei}" value="${ev.section || ''}" placeholder="Nhóm (tuỳ chọn)" aria-label="Nhóm mốc ${ei + 1}">
                <button type="button" class="btn btn--sm btn--icon btn--danger" data-mm-qact="tl-del-ev" data-ei="${ei}" aria-label="Xoá mốc" title="Xoá mốc">${TA.icon('x', { size: 14 })}</button>
              </div>
              <input type="text" class="input input--sm" data-mm-quick="tl-detail" data-ei="${ei}" value="${ev.detail || ''}" placeholder="Nội dung ngắn…" aria-label="Nội dung mốc ${ei + 1}">
            </div>`)}
        </div>
        <button type="button" class="btn btn--sm mm-quick__add" data-mm-qact="tl-add-ev">${TA.icon('plus', { size: 14 })}Thêm mốc thời gian</button>
      </div>`;
  }

  function open({ mode = 'create', code = '', title = '', onCommit } = {}) {
    const ml = M();
    if (!ml || typeof document === 'undefined') return null;
    closeExistingModals();

    const isEdit = mode === 'edit';
    const defPreset = ml.PRESETS.flowchart;
    const rawIn = String(code || '').trim();
    const state = {
      title: String(title || (rawIn ? ml.extractTitle(rawIn) : defPreset.title)).slice(0, 80),
      code: rawIn ? ml.stripTitleComment(rawIn) : defPreset.code,
      sampleCode: rawIn ? '' : defPreset.code,   // tiêu đề đang là của mẫu này: sửa mã thì tiêu đề đi theo sơ đồ
      leftMode: 'code',
      zoom: 100,
      quick: null,
      importedFileName: '',
      importNotice: '',
      importedCandidates: [],
      pickedIdx: 0,
    };
    state.quick = ml.getQuickModel(state.code);

    const headingId = uid('mm-studio-title');
    const dlg = toElement(html`
      <dialog class="mm-studio-dialog" closedby="any" aria-labelledby="${headingId}">
        <div class="mm-studio__head">
          <div class="mm-studio__head-text">
            <h2 class="mm-studio__title" id="${headingId}">${isEdit ? 'Sửa sơ đồ' : 'Vẽ sơ đồ'}</h2>
            <p class="xs muted">Sửa mindmap ngay trên sơ đồ, hoặc soạn mã, dùng Nhánh nhanh, nhập tệp .mmd/.md.</p>
          </div>
          <button type="button" class="btn btn--sm btn--ghost" data-mm-close="ask" aria-label="Đóng">${TA.icon('x', { size: 16 })}Đóng</button>
        </div>

        <div class="mm-studio__body">
          <div class="mm-studio__left">
            <label class="field">
              <span class="field__label">Tiêu đề sơ đồ trong ghi chép</span>
              <input type="text" class="input input--sm" data-mm-title maxlength="80" value="${state.title}" placeholder="vd. Flowchart Part 7 — Quy trình đọc hiểu">
            </label>

            <div class="mm-studio__bar">
              <label class="btn btn--sm mm-studio__import">
                ${TA.icon('upload', { size: 14 })}
                <span>Nhập tệp .mmd / .md</span>
                <input type="file" accept=".mmd,.txt,.md,text/plain,text/markdown" class="sr-only" data-mm-file>
              </label>
              <div class="segmented segmented--sm" role="group" aria-label="Chế độ soạn">
                <button type="button" data-mm-left-mode="code" aria-pressed="true">Mã Mermaid</button>
                <button type="button" data-mm-left-mode="quick" aria-pressed="false">Nhánh nhanh</button>
              </div>
            </div>

            <div data-mm-import-slot></div>

            <div class="mm-studio__presets-wrap">
              <span class="xs muted">Mẫu TOEIC 1 chạm:</span>
              <div class="mm-studio__presets" data-mm-presets>${renderPresetPillsHtml(state.code)}</div>
            </div>

            <div class="mm-studio__editor" data-mm-left-slot></div>
          </div>

          <div class="mm-studio__right">
            <div class="mm-studio__preview-bar">
              <span class="small" style="font-weight:600" data-mm-caption>Xem trước trực tiếp</span>
              <div class="mm-studio__preview-tools">
                <button type="button" class="btn btn--sm" data-mm-dir-toggle>TD ↔ LR (Flowchart)</button>
                <div class="mm-zoom-ctrl" role="group" aria-label="Thu phóng xem trước">
                  <button type="button" class="btn btn--sm btn--ghost mm-zoom-btn" data-mm-zoom="-15" aria-label="Thu nhỏ">−</button>
                  <button type="button" class="btn btn--sm btn--ghost mm-zoom-val num" data-mm-zoom-reset title="Đặt lại 100%">100%</button>
                  <button type="button" class="btn btn--sm btn--ghost mm-zoom-btn" data-mm-zoom="15" aria-label="Phóng to">+</button>
                </div>
              </div>
            </div>

            <div class="mm-tools" role="group" aria-label="Sửa ô đang chọn trên mindmap" data-mm-tools hidden>${TA.mindmapCanvas ? TA.mindmapCanvas.toolsHtml() : ''}</div>
            <div class="mm-studio__canvas">
              <div class="mm-studio__stage" data-mm-preview-slot></div>
            </div>
            <p class="sr-only" aria-live="polite" data-mm-live></p>
          </div>
        </div>

        <div class="mm-studio__foot">
          <button type="button" class="btn btn--sm" data-mm-copy-draft>${TA.icon('copy', { size: 14 })}Sao chép mã</button>
          <div class="row-wrap" style="gap:8px">
            <button type="button" class="btn btn--sm" data-mm-close>Huỷ</button>
            <button type="button" class="btn btn--primary btn--sm" data-mm-commit>${TA.icon('check', { size: 14 })}${isEdit ? 'Lưu vào ghi chép' : 'Nhúng vào ghi chép'}</button>
          </div>
        </div>
      </dialog>`);

    const titleEl = dlg.querySelector('[data-mm-title]');
    const leftSlot = dlg.querySelector('[data-mm-left-slot]');
    const importSlot = dlg.querySelector('[data-mm-import-slot]');
    const presetsSlot = dlg.querySelector('[data-mm-presets]');
    const previewSlot = dlg.querySelector('[data-mm-preview-slot]');
    const dirBtn = dlg.querySelector('[data-mm-dir-toggle]');
    const zoomVal = dlg.querySelector('[data-mm-zoom-reset]');

    const byTouch = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    // Mindmap sửa được ngay trên hình (mindmap-canvas.js); loại khác chỉ xem
    const canvas = TA.mindmapCanvas && previewSlot ? TA.mindmapCanvas.attach({
      dlg, stage: previewSlot, tools: dlg.querySelector('[data-mm-tools]'), live: dlg.querySelector('[data-mm-live]'), sample: state.sampleCode,
      scrollers: [dlg.querySelector('.mm-studio__canvas'), dlg.querySelector('.mm-studio__body')],
      onCode(code) {
        state.code = code;
        state.quick = ml.getQuickModel(code);
        renderLeftEditor();
        refreshPreview();
      },
    }) : null;

    const sampleTitle = state.title;
    let titledFor = state.code;   // mã mà tiêu đề hiện tại đã đi theo
    const syncTitle = () => {
      if (!state.sampleCode || state.code === titledFor) return;
      const wasSample = state.code === state.sampleCode;
      titledFor = state.code;
      if (wasSample) {   // hoàn tác về đúng mẫu: tiêu đề về theo mẫu
        state.title = sampleTitle;
        if (titleEl) titleEl.value = state.title;
        return;
      }
      const own = ml.extractTitle(state.code);
      state.title = own === 'Sơ đồ Mermaid' ? '' : own.slice(0, 80);
      if (titleEl) titleEl.value = state.title;
    };

    const refreshPreview = () => {
      syncTitle();
      if (previewSlot) {
        const editable = !!canvas && canvas.draw(state.code);
        const caption = dlg.querySelector('[data-mm-caption]');
        if (caption) caption.textContent = !editable ? 'Xem trước trực tiếp'
          : byTouch ? 'Chạm để chọn, giữ rồi kéo để chuyển chỗ' : 'Bấm để chọn, bấm đúp để sửa chữ, kéo để chuyển chỗ';
        if (!editable) {
          const svg = ml.render(state.code);
          previewSlot.innerHTML = svg
            ? String(raw(svg))
            : String(html`<span class="small muted">Chưa có sơ đồ hợp lệ để hiển thị.</span>`);
        }
        applySvgZoom(previewSlot, state.zoom);
      }
      const diagSlot = leftSlot && leftSlot.querySelector('[data-mm-diag]');
      if (diagSlot) diagSlot.innerHTML = String(renderDiagHtml(state.code));
      if (presetsSlot) presetsSlot.innerHTML = String(html`${renderPresetPillsHtml(state.code)}`);
      if (dirBtn) {
        const type = ml.detectType(state.code);
        const dir = ml.detectDirection(state.code);
        const isHoriz = dir === 'LR' || dir === 'RL';
        dirBtn.disabled = type !== 'flowchart';
        dirBtn.hidden = type === 'mindmap';
        dirBtn.textContent = type === 'flowchart'
          ? (isHoriz ? 'Hướng: LR → TD' : 'Hướng: TD → LR')
          : 'TD ↔ LR (Flowchart)';
      }
      if (zoomVal) zoomVal.textContent = `${state.zoom}%`;
    };

    const renderImportStatus = () => {
      if (!importSlot) return;
      importSlot.innerHTML = String(html`
        ${state.importedFileName ? html`<p class="xs mm-studio__msg is-ok">Đã nạp tệp: ${state.importedFileName}</p>` : ''}
        ${state.importNotice ? html`<p class="xs mm-studio__msg is-warn">${state.importNotice}</p>` : ''}
        ${state.importedCandidates.length > 1 ? html`
          <div class="mm-studio__cands">
            ${state.importedCandidates.map((c, idx) => html`
              <button type="button" class="chip mm-studio__preset${state.pickedIdx === idx ? ' is-active' : ''}" data-mm-pick-imported="${idx}" aria-pressed="${state.pickedIdx === idx}">Khối ${idx + 1} (${(ml.TYPE_LABELS && ml.TYPE_LABELS[ml.detectType(c)]) || 'khác'})</button>`)}
          </div>` : ''}`);
    };

    const renderLeftEditor = () => {
      if (!leftSlot) return;
      dlg.querySelectorAll('[data-mm-left-mode]').forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.mmLeftMode === state.leftMode));
      });
      if (state.leftMode === 'code') {
        leftSlot.innerHTML = String(html`
          <textarea class="input mm-studio__code" data-mm-code rows="9" spellcheck="false" aria-label="Mã Mermaid">${state.code}</textarea>
          <div data-mm-diag>${renderDiagHtml(state.code)}</div>`);
      } else {
        leftSlot.innerHTML = String(renderQuickFormHtml(state.quick));
      }
    };

    // Đã sửa mà đóng nhầm (Esc, bấm ra ngoài, nút Đóng) thì hỏi trước; nút Huỷ đóng ngay
    const opened = { code: state.code, title: state.title };
    const askClose = () => {
      if (state.code === opened.code && state.title === opened.title) return false;
      TA.ui.confirm({
        title: 'Đóng mà không lưu sơ đồ?', message: 'Phần vừa sửa chưa được lưu vào ghi chép.',
        confirmLabel: 'Đóng, không lưu', cancelLabel: 'Ở lại', danger: true,
      }).then((ok) => { if (ok) close(); });
      return true;
    };
    const close = mountModal(dlg, { beforeClose: askClose });
    let committing = false;
    let isClosed = false;
    dlg.addEventListener('close', () => { isClosed = true; }, { once: true });

    const doCommit = () => {
      if (committing || isClosed) return;
      const info = ml.analyze(state.code);
      if (!info.valid) {
        TA.ui && TA.ui.toast && TA.ui.toast(`Chưa thể lưu: ${info.message}`, { type: 'info' });
        return;
      }
      committing = true;
      const commitBtn = dlg.querySelector('[data-mm-commit]');
      if (commitBtn) commitBtn.disabled = true;
      const cleanTitle = ml.sanitizeText(state.title).slice(0, 80)
        || `${(ml.TYPE_LABELS && ml.TYPE_LABELS[info.type]) || 'Sơ đồ'} TOEIC`;
      const fullCode = ml.applyTitle(state.code, cleanTitle);
      // Đóng hộp trước rồi mới ghi vào ghi chép: khi hộp còn mở, trang phía sau bị khoá nên ô viết không nhận tiêu điểm
      // và Ctrl Z không lùi được phần vừa chèn
      isClosed = true;
      close();
      if (typeof onCommit === 'function') onCommit(fullCode, { title: cleanTitle, type: info.type });
    };

    // Không vẽ lại textarea/input đang focus khi gõ
    dlg.addEventListener('input', (e) => {
      const el = e.target;
      if (!el) return;
      if (el.hasAttribute && el.hasAttribute('data-mm-title')) {
        state.title = el.value;
        state.sampleCode = '';
        return;
      }
      if (el.hasAttribute && el.hasAttribute('data-mm-code')) {
        state.code = el.value;
        refreshPreview();
        return;
      }
      if (el.hasAttribute && el.hasAttribute('data-mm-quick')) {
        const key = el.getAttribute('data-mm-quick');
        const q = state.quick;
        if (!q) return;
        if (key === 'mm-root') q.root = el.value;
        else if (key === 'mm-branch' && q.branches[+el.dataset.bi]) q.branches[+el.dataset.bi].label = el.value;
        else if (key === 'mm-kid' && q.branches[+el.dataset.bi]) q.branches[+el.dataset.bi].kids[+el.dataset.ki] = el.value;
        else if (key === 'fc-node' && q.nodes[+el.dataset.ni]) q.nodes[+el.dataset.ni].label = el.value;
        else if (key === 'tl-title') q.title = el.value;
        else if (key === 'tl-period' && q.events[+el.dataset.ei]) q.events[+el.dataset.ei].period = el.value;
        else if (key === 'tl-section' && q.events[+el.dataset.ei]) q.events[+el.dataset.ei].section = el.value;
        else if (key === 'tl-detail' && q.events[+el.dataset.ei]) q.events[+el.dataset.ei].detail = el.value;
        state.code = ml.buildCodeFromQuickModel(q);
        refreshPreview();
      }
    });

    dlg.addEventListener('change', (e) => {
      const el = e.target;
      if (!el) return;
      if (el.getAttribute && el.getAttribute('data-mm-quick') === 'fc-shape' && state.quick && state.quick.nodes[+el.dataset.ni]) {
        state.quick.nodes[+el.dataset.ni].shape = el.value;
        state.code = ml.buildCodeFromQuickModel(state.quick);
        refreshPreview();
        return;
      }
      if (el.hasAttribute && el.hasAttribute('data-mm-file')) {
        const file = el.files && el.files[0];
        el.value = '';
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          state.importedFileName = '';
          state.importedCandidates = [];
          state.importNotice = 'Tệp quá lớn (tối đa 256 KB).';
          renderImportStatus();
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const text = String(reader.result || '');
          const found = ml.extractMermaidBlocks(text, file.name);
          state.importedFileName = file.name;
          if (!found.length) {
            state.importedCandidates = [];
            state.importNotice = 'Không tìm thấy khối ```mermaid hoặc cú pháp mindmap/flowchart/timeline trong tệp này.';
            renderImportStatus();
            return;
          }
          state.importedCandidates = found;
          state.pickedIdx = 0;
          state.importNotice = found.length > 1 ? `Đã tách ${found.length} khối Mermaid từ ${file.name}.` : '';
          state.code = ml.stripTitleComment(found[0]);
          const nextTitle = ml.extractTitle(found[0]);
          state.title = (nextTitle && nextTitle !== 'Sơ đồ Mermaid' ? nextTitle : file.name.replace(/\.(mmd|txt|md)$/i, '')).slice(0, 80);
          if (titleEl) titleEl.value = state.title;
          state.quick = ml.getQuickModel(state.code);
          renderImportStatus();
          renderLeftEditor();
          refreshPreview();
          TA.ui && TA.ui.toast && TA.ui.toast(`Đã nạp sơ đồ từ ${file.name}`);
        };
        reader.onerror = () => TA.ui && TA.ui.toast && TA.ui.toast('Không đọc được tệp đã chọn', { type: 'error' });
        reader.readAsText(file, 'utf-8');
      }
    });

    dlg.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        doCommit();
      }
    });

    dlg.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      if (btn.hasAttribute('data-mm-close')) { if (btn.dataset.mmClose !== 'ask' || !askClose()) close(); return; }
      if (btn.hasAttribute('data-mm-commit')) { doCommit(); return; }
      if (btn.hasAttribute('data-mm-copy-draft')) { copyCode(ml.applyTitle(state.code, state.title)); return; }

      if (btn.hasAttribute('data-mm-left-mode')) {
        const nextMode = btn.dataset.mmLeftMode;
        if (nextMode === 'quick') {
          const trimmed = String(state.code || '').trim();
          if (trimmed && !ml.detectType(trimmed)) {
            TA.ui && TA.ui.toast && TA.ui.toast('Chưa nhận diện được cú pháp (mindmap, flowchart, timeline) để chuyển sang Nhánh nhanh.', { type: 'info' });
            state.leftMode = 'code';
            renderLeftEditor();
            return;
          }
          state.quick = ml.getQuickModel(state.code);
        }
        state.leftMode = nextMode;
        renderLeftEditor();
        refreshPreview();
        return;
      }

      if (btn.hasAttribute('data-mm-preset')) {
        const p = ml.PRESETS[btn.dataset.mmPreset];
        if (!p) return;
        state.title = p.title;
        state.code = p.code;
        state.sampleCode = p.code;
        state.quick = ml.getQuickModel(p.code);
        state.importedFileName = '';
        state.importedCandidates = [];
        state.pickedIdx = 0;
        state.importNotice = '';
        if (titleEl) titleEl.value = state.title;
        renderImportStatus();
        renderLeftEditor();
        refreshPreview();
        return;
      }

      if (btn.hasAttribute('data-mm-pick-imported')) {
        const idx = Number(btn.dataset.mmPickImported || 0);
        const picked = state.importedCandidates[idx];
        if (!picked) return;
        state.pickedIdx = idx;
        state.code = ml.stripTitleComment(picked);
        state.sampleCode = '';
        const nextTitle = ml.extractTitle(picked);
        state.title = (nextTitle && nextTitle !== 'Sơ đồ Mermaid' ? nextTitle : `Khối ${idx + 1}`).slice(0, 80);
        if (titleEl) titleEl.value = state.title;
        state.quick = ml.getQuickModel(state.code);
        renderImportStatus();
        renderLeftEditor();
        refreshPreview();
        return;
      }

      if (btn.hasAttribute('data-mm-dir-toggle')) {
        const cur = ml.detectDirection(state.code);
        const next = (cur === 'LR' || cur === 'RL') ? 'TD' : 'LR';
        state.code = ml.setFlowchartDirection(state.code, next);
        state.quick = ml.getQuickModel(state.code);
        renderLeftEditor();
        refreshPreview();
        return;
      }

      if (btn.hasAttribute('data-mm-zoom')) {
        state.zoom = Math.max(55, Math.min(180, state.zoom + Number(btn.dataset.mmZoom || 0)));
        refreshPreview();
        return;
      }
      if (btn.hasAttribute('data-mm-zoom-reset')) {
        state.zoom = 100;
        refreshPreview();
        return;
      }

      if (btn.hasAttribute('data-mm-qact')) {
        const act = btn.dataset.mmQact;
        const q = state.quick;
        if (!q) return;
        let changed = false;
        if (act === 'mm-add-branch' && q.type === 'mindmap') {
          q.branches.push({ label: `Nhánh mới ${q.branches.length + 1}`, kids: [], kidDepths: [] });
          changed = true;
        } else if (act === 'mm-del-branch' && q.type === 'mindmap') {
          q.branches.splice(+btn.dataset.bi, 1);
          changed = true;
        } else if (act === 'mm-add-kid' && q.type === 'mindmap') {
          const b = q.branches[+btn.dataset.bi];
          if (b) {
            b.kids.push('Ý con mới');
            if (Array.isArray(b.kidDepths)) b.kidDepths.push(0);
            changed = true;
          }
        } else if (act === 'mm-del-kid' && q.type === 'mindmap') {
          const b = q.branches[+btn.dataset.bi];
          if (b) {
            const ki = +btn.dataset.ki;
            b.kids.splice(ki, 1);
            if (Array.isArray(b.kidDepths)) b.kidDepths.splice(ki, 1);
            changed = true;
          }
        } else if (act === 'fc-dir' && q.type === 'flowchart') {
          q.dir = btn.dataset.dir;
          changed = true;
        } else if (act === 'fc-add-node' && q.type === 'flowchart') {
          const usedIds = new Set(q.nodes.map((n) => n.id));
          let k = 1;
          while (usedIds.has(`S${k}`)) k++;
          const newId = `S${k}`;
          const prev = q.nodes[q.nodes.length - 1];
          q.nodes.push({ id: newId, label: `Bước ${k}`, shape: 'rect' });
          if (prev) q.edges.push({ from: prev.id, to: newId, label: '' });
          changed = true;
        } else if (act === 'fc-del-node' && q.type === 'flowchart') {
          const idx = +btn.dataset.ni;
          const removed = q.nodes[idx];
          if (removed && q.nodes.length > 1) {
            q.nodes.splice(idx, 1);
            q.edges = q.edges.filter((ed) => ed.from !== removed.id && ed.to !== removed.id);
            changed = true;
          }
        } else if (act === 'tl-add-ev' && q.type === 'timeline') {
          q.events.push({ section: '', period: `Tuần ${q.events.length + 1}`, detail: 'Mục tiêu luyện tập mới' });
          changed = true;
        } else if (act === 'tl-del-ev' && q.type === 'timeline') {
          if (q.events.length > 1) {
            q.events.splice(+btn.dataset.ei, 1);
            changed = true;
          }
        }
        if (changed) {
          state.code = ml.buildCodeFromQuickModel(q);
          renderLeftEditor();
          refreshPreview();
        }
      }
    });

    renderLeftEditor();
    refreshPreview();
    if (titleEl && typeof titleEl.focus === 'function') {
      const firstInput = dlg.querySelector('[data-mm-code]') || titleEl;
      firstInput.focus();
    }
    return { dlg, close };
  }

  function openLightbox({ code = '', title = '' } = {}) {
    const ml = M();
    if (!ml || typeof document === 'undefined') return null;
    const svg = ml.render(code);
    if (!svg) return null;
    closeExistingModals();
    let zoom = 100;
    const headingId = uid('mm-lb-title');
    const cleanTitle = title || ml.extractTitle(code);
    const dlg = toElement(html`
      <dialog class="mm-lightbox-dialog" closedby="any" aria-labelledby="${headingId}">
        <div class="mm-studio__head mm-studio__head--lb">
          <h2 class="mm-studio__title" id="${headingId}">${cleanTitle}</h2>
          <div class="mm-studio__preview-tools">
            <div class="mm-zoom-ctrl" role="group" aria-label="Thu phóng sơ đồ">
              <button type="button" class="btn btn--sm btn--ghost mm-zoom-btn" data-lb-zoom="-20" aria-label="Thu nhỏ">−</button>
              <button type="button" class="btn btn--sm btn--ghost mm-zoom-val num" data-lb-zoom-reset title="Đặt lại 100%">100%</button>
              <button type="button" class="btn btn--sm btn--ghost mm-zoom-btn" data-lb-zoom="20" aria-label="Phóng to">+</button>
            </div>
            <button type="button" class="btn btn--sm" data-lb-copy>${TA.icon('copy', { size: 14 })}Sao chép mã</button>
            <button type="button" class="btn btn--sm btn--ghost" data-lb-close aria-label="Đóng">${TA.icon('x', { size: 16 })}Đóng</button>
          </div>
        </div>
        <div class="mm-lightbox__canvas">
          <div class="mm-studio__stage" data-lb-stage>${raw(svg)}</div>
        </div>
      </dialog>`);

    const stage = dlg.querySelector('[data-lb-stage]');
    const zoomVal = dlg.querySelector('[data-lb-zoom-reset]');
    const applyZoom = () => {
      applySvgZoom(stage, zoom);
      if (zoomVal) zoomVal.textContent = `${zoom}%`;
    };
    const close = mountModal(dlg);
    applyZoom();

    dlg.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!btn) return;
      if (btn.hasAttribute('data-lb-close')) { close(); return; }
      if (btn.hasAttribute('data-lb-copy')) { copyCode(code); return; }
      if (btn.hasAttribute('data-lb-zoom')) {
        zoom = Math.max(60, Math.min(200, zoom + Number(btn.dataset.lbZoom || 0)));
        applyZoom();
        return;
      }
      if (btn.hasAttribute('data-lb-zoom-reset')) {
        zoom = 100;
        applyZoom();
      }
    });
    return { dlg, close };
  }

  function bindEditable({ container, getMarkdown, setMarkdown, onMutated } = {}) {
    if (!container || typeof container.addEventListener !== 'function') return () => {};
    let deleting = false;
    const focusAfterMutate = (targetIdx, action) => {
      const focusEl = (el) => {
        if (el && el.isConnected && !el.hidden && (!el.closest || !el.closest('[hidden]')) && typeof el.focus === 'function') {
          el.focus({ preventScroll: true });
          return true;
        }
        return false;
      };
      const run = () => {
        if (action === 'edit') {
          if (focusEl(container.querySelector(`[data-mm-action="edit"][data-mm-idx="${targetIdx}"]`))) return;
        } else {
          const nextBtn = container.querySelector(`[data-mm-action="edit"][data-mm-idx="${targetIdx}"]`)
            || container.querySelector(`[data-mm-action="edit"][data-mm-idx="${Math.max(0, targetIdx - 1)}"]`)
            || container.querySelector('[data-mm-action="edit"]');
          if (focusEl(nextBtn)) return;
        }
        if (typeof document !== 'undefined') {
          const fallbacks = [
            document.querySelector('[data-mm-toggle]'),
            document.querySelector('[data-session-mm]'),
            document.querySelector('[data-view-mode="read"]'),
            document.querySelector('[data-view-mode="write"]'),
          ];
          for (const el of fallbacks) {
            if (focusEl(el)) return;
          }
        }
        if (container && container.isConnected) {
          if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
          focusEl(container);
        }
      };
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
      else setTimeout(run, 0);
    };
    const onClick = async (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-mm-action="edit"], [data-mm-action="delete"]') : null;
      if (!btn || !container.contains(btn)) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = Number(btn.dataset.mmIdx);
      if (!Number.isInteger(idx) || idx < 0) return;
      const ml = M();
      const md = String((typeof getMarkdown === 'function' ? getMarkdown() : '') || '');
      const blocks = ml.listMarkdownBlocks(md);
      const blk = blocks[idx];
      if (!blk) return;
      const expectedTitle = blk.title;
      const expectedCode = blk.bodyCode;
      const matchesBlock = (candidate) => !!candidate && candidate.title === expectedTitle && candidate.bodyCode === expectedCode;
      const action = btn.dataset.mmAction;
      if (action === 'edit') {
        let committedEdit = false;
        const opened = open({
          mode: 'edit',
          code: blk.bodyCode,
          title: blk.title,
          onCommit: (fullCode) => {
            const curMd = String((typeof getMarkdown === 'function' ? getMarkdown() : md) || '');
            const curBlocks = ml.listMarkdownBlocks(curMd);
            if (!matchesBlock(curBlocks[idx])) {
              TA.ui && TA.ui.toast && TA.ui.toast('Sơ đồ đã thay đổi hoặc bị xoá trước đó', { type: 'info' });
              return;
            }
            const nextMd = ml.replaceMarkdownBlock(curMd, idx, fullCode);
            if (typeof setMarkdown === 'function') setMarkdown(nextMd, 'edit');
            if (typeof onMutated === 'function') onMutated(nextMd, 'edit');
            committedEdit = true;
            TA.ui && TA.ui.toast && TA.ui.toast('Đã cập nhật sơ đồ trong ghi chép');
          },
        });
        if (opened && opened.dlg && typeof opened.dlg.addEventListener === 'function') {
          opened.dlg.addEventListener('close', () => {
            if (committedEdit) focusAfterMutate(idx, 'edit');
          }, { once: true });
        }
      } else if (action === 'delete') {
        if (deleting) return;
        deleting = true;
        try {
          const ok = TA.ui && TA.ui.confirm
            ? await TA.ui.confirm({
              title: 'Xoá sơ đồ này?',
              message: `Sơ đồ "${blk.title}" sẽ bị gỡ khỏi ghi chép.`,
              confirmLabel: 'Xoá',
              danger: true,
            })
            : true;
          if (!ok) return;
          const curMd = String((typeof getMarkdown === 'function' ? getMarkdown() : md) || '');
          const curBlocks = ml.listMarkdownBlocks(curMd);
          if (!matchesBlock(curBlocks[idx])) {
            TA.ui && TA.ui.toast && TA.ui.toast('Sơ đồ đã thay đổi hoặc bị xoá trước đó', { type: 'info' });
            return;
          }
          const nextMd = ml.removeMarkdownBlock(curMd, idx);
          if (typeof setMarkdown === 'function') setMarkdown(nextMd, 'delete');
          if (typeof onMutated === 'function') onMutated(nextMd, 'delete');
          TA.ui && TA.ui.toast && TA.ui.toast('Đã xoá sơ đồ khỏi ghi chép');
          focusAfterMutate(idx, 'delete');
        } finally {
          deleting = false;
        }
      }
    };
    container.addEventListener('click', onClick);
    return () => container.removeEventListener('click', onClick);
  }

  // Ủy quyền toàn cục cho nút Phóng to / Sao chép trên mọi thẻ .md-mermaid (kể cả chế độ đọc)
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-mm-action="zoom"], [data-mm-action="copy"]') : null;
      if (!btn) return;
      const card = btn.closest('.md-mermaid');
      if (!card) return;
      const codeEl = card.querySelector('.md-mermaid__src code');
      const titleEl = card.querySelector('.md-mermaid__title');
      const code = codeEl ? codeEl.textContent : '';
      const title = titleEl ? titleEl.textContent : '';
      if (!code) return;
      e.preventDefault();
      e.stopPropagation();
      if (btn.dataset.mmAction === 'zoom') openLightbox({ code, title });
      else if (btn.dataset.mmAction === 'copy') copyCode(code);
    });
  }

  TA.mermaidStudio = { open, openLightbox, copyCode, bindEditable };
})(window.TA);
